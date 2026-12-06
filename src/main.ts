/*
 * ioBroker.monsieur-cuisine – live status of the Lidl Monsieur Cuisine Smart (MC3.0).
 *
 * Unofficial. The cloud protocol was worked out by MrVain74 in ha-monsieur-cuisine
 * (MIT License, Copyright (c) 2026 MrVain74); this adapter is a TypeScript port.
 */
import * as utils from '@iobroker/adapter-core';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { McAuthError, type PkcePair, authorizeUrl, newPkce, parseRedirect } from './lib/auth';
import { type DeviceStatus, isConnected, openGrpcStream } from './lib/grpc';
import { LiveConnection } from './lib/live';
import { DIAG_MAX_MS, DiagnosisRecorder, diagnosisFileName } from './lib/diagnosis';
import { buildRecipePayload, previewRecipe } from './lib/ownRecipe';
import { RecipeClient } from './lib/recipes';
import { Session, type SessionData, newSessionData } from './lib/session';
import { DONE_STATES, type LiveStatus, RUNNING_STATES, decodeStatus, formatDuration } from './lib/status';
import { STATE_DEFS } from './lib/states';
import { stepInfo } from './lib/steps';

/** Only this model is decoded. */
const LIVE_MODEL = 'MC3.0';
/** A login link is valid for this long. */
const PENDING_LOGIN_MAX_AGE_MS = 30 * 60_000;
const SESSION_FILE = 'session.json';

interface StoredFile {
    session: SessionData;
    pendingLogin?: PkcePair & { created: number };
}

class MonsieurCuisine extends utils.Adapter {
    private stored: StoredFile = { session: newSessionData() };
    private session?: Session;
    private live?: LiveConnection;
    private recipes?: RecipeClient;
    private lastStatus?: LiveStatus;
    private lastState = '';
    private foreignModels = new Set<string>();
    private loginBusy = false;
    private german = true;
    private diag?: DiagnosisRecorder;
    private diagTimer?: ioBroker.Timeout;

    public constructor(options: Partial<utils.AdapterOptions> = {}) {
        super({ ...options, name: 'monsieur-cuisine' });
        this.on('ready', this.onReady.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    private async onReady(): Promise<void> {
        await this.setState('info.connection', false, true);
        await this.createStates();
        try {
            const sys = await this.getForeignObjectAsync('system.config');
            this.german = (sys?.common?.language ?? 'de') === 'de';
        } catch {
            // keep default
        }

        // file storage for diagnosis files (served by admin under /files/<namespace>/…)
        await this.setForeignObjectNotExistsAsync(this.namespace, {
            type: 'meta',
            common: { name: 'Monsieur Cuisine files', type: 'meta.user' },
            native: {},
        });
        await this.loadStored();
        const fetchFn = (url: string, init?: RequestInit): Promise<Response> => fetch(url, init);
        this.session = new Session(fetchFn, this.stored.session, data => this.saveSession(data), this.log);
        this.recipes = new RecipeClient(fetchFn, force => this.session!.getJwt(force), this.config.language || 'de-DE');
        this.live = new LiveConnection({
            open: openGrpcStream,
            getJwt: force => this.session!.getJwt(force),
            userId: () => this.session?.userId,
            companionAppId: () => this.session!.companionAppId,
            onStatus: st => this.handleMessage(st),
            onConnection: c => void this.setStateChangedAsync('info.connection', c, true),
            onLoginRequired: err => void this.loginRequired(err),
            log: this.log,
        });

        if (this.session.hasCredentials()) {
            await this.setStateChangedAsync('info.loginRequired', false, true);
            this.live.start();
        } else {
            await this.setStateChangedAsync('info.loginRequired', true, true);
            this.log.info(
                this.german
                    ? 'Noch nicht angemeldet. Bitte in den Adapter-Einstellungen bei Lidl anmelden.'
                    : 'Not logged in yet. Please log in with Lidl in the adapter settings.',
            );
        }
    }

    private onUnload(callback: () => void): void {
        try {
            this.live?.stop();
            void this.setState('info.connection', false, true);
        } finally {
            callback();
        }
    }

    // --- states --------------------------------------------------------------------

    private async createStates(): Promise<void> {
        for (const def of STATE_DEFS) {
            if (def.id.startsWith('debug') && !this.config.debugFrames) {
                continue;
            }
            await this.extendObjectAsync(def.id, {
                type: def.type,
                common: def.common as ioBroker.StateCommon,
                native: {},
            } as ioBroker.SettableObject);
        }
        if (!this.config.debugFrames) {
            await this.delObjectAsync('debug', { recursive: true }).catch(() => undefined);
        }
    }

    private async set(id: string, val: ioBroker.StateValue | undefined): Promise<void> {
        await this.setStateChangedAsync(id, val === undefined ? null : val, true);
    }

    // --- token storage -------------------------------------------------------------
    // Tokens change all the time, so they are not kept in `native` (a change would restart the
    // adapter). They are stored encrypted (system secret) in the instance data directory: not in
    // the states DB, not visible in the object browser, not picked up by history adapters.

    private sessionFile(): string {
        return path.join(utils.getAbsoluteInstanceDataDir(this), SESSION_FILE);
    }

    private async loadStored(): Promise<void> {
        try {
            const raw = await fs.readFile(this.sessionFile(), 'utf8');
            const parsed = JSON.parse(this.decrypt(raw)) as StoredFile;
            if (parsed?.session?.companionAppId) {
                this.stored = parsed;
            }
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
                this.log.warn(`Stored session could not be read, a new login is needed: ${(err as Error).message}`);
            }
        }
    }

    private async writeStored(): Promise<void> {
        const file = this.sessionFile();
        await fs.mkdir(path.dirname(file), { recursive: true });
        const tmp = `${file}.tmp`;
        await fs.writeFile(tmp, this.encrypt(JSON.stringify(this.stored)), { encoding: 'utf8', mode: 0o600 });
        await fs.rename(tmp, file);
    }

    private async saveSession(data: SessionData): Promise<void> {
        this.stored = { ...this.stored, session: data };
        await this.writeStored();
    }

    // --- login flow (admin) --------------------------------------------------------

    private async loginRequired(err: Error): Promise<void> {
        this.log.warn(
            this.german
                ? `Neue Lidl-Anmeldung nötig (${err.message}). Bitte in den Adapter-Einstellungen neu anmelden.`
                : `New Lidl login required (${err.message}). Please log in again in the adapter settings.`,
        );
        await this.setStateChangedAsync('info.loginRequired', true, true);
        await this.setStateChangedAsync('info.connection', false, true);
    }

    private async onMessage(obj: ioBroker.Message): Promise<void> {
        if (!obj?.command) {
            return;
        }
        // without callback (e.g. `iobroker message` on the command line) the answer goes to the log
        const reply = (res: Record<string, unknown>): void => {
            if (obj.callback) {
                this.sendTo(obj.from, obj.command, res, obj.callback);
            } else if (obj.command !== 'getLoginUrl') {
                const text = res.error ?? res.result;
                this.log.info(`${obj.command}: ${typeof text === 'string' ? text : JSON.stringify(text)}`);
            }
        };
        try {
            if (obj.command === 'getLoginUrl') {
                const pkce = newPkce();
                this.stored = { ...this.stored, pendingLogin: { ...pkce, created: Date.now() } };
                await this.writeStored();
                // prompt=login: always show the login page, its address carries what the bookmarklet needs
                const url = authorizeUrl(pkce, this.config.country || 'DE', this.config.language || 'de-DE', true);
                reply({ openUrl: url, window: '_blank', result: url });
            } else if (obj.command === 'login') {
                const msg = obj.message as { redirect?: string } | string | undefined;
                const redirect = typeof msg === 'string' ? msg : (msg?.redirect ?? '');
                reply({ result: await this.finishLogin(redirect) });
            } else if (obj.command === 'previewRecipe') {
                reply({ result: previewRecipe(this.recipeFromMessage(obj.message)) });
            } else if (obj.command === 'createRecipe') {
                const msg = (obj.message ?? {}) as { recipeId?: number };
                const res = await this.uploadRecipe(this.recipeFromMessage(obj.message), msg.recipeId);
                reply({ result: res.text, recipeId: res.id, status: res.status });
            } else if (obj.command === 'getRecipe') {
                const msg = (obj.message ?? {}) as { id?: number; own?: boolean };
                if (!msg.id) {
                    throw new Error('id missing');
                }
                reply({
                    result: msg.own
                        ? await this.recipes!.getOwnRecipe(Number(msg.id))
                        : await this.recipes!.get(Number(msg.id)),
                });
            } else if (obj.command.startsWith('diag')) {
                reply(await this.diagnosisCommand(obj.command));
            } else if (obj.command === 'listRecipes') {
                reply({ result: await this.recipes!.listOwnRecipes() });
            } else {
                reply({ error: `Unknown command ${obj.command}` });
            }
        } catch (err) {
            const text = err instanceof Error ? err.message : String(err);
            this.log.warn(`${obj.command}: ${text}`);
            reply({ error: text });
        }
    }

    /**
     * Guided diagnosis for other models: diagStart, diagNext, diagSkip, diagStop, diagDownload.
     *
     * @param command message command
     */
    private async diagnosisCommand(command: string): Promise<Record<string, unknown>> {
        const de = this.german;
        if (command === 'diagStart') {
            this.diag?.stop();
            this.diag = new DiagnosisRecorder(this.version ?? '', de);
            if (this.diagTimer) {
                this.clearTimeout(this.diagTimer);
            }
            this.diagTimer = this.setTimeout(() => {
                this.diagTimer = undefined;
                if (this.diag?.active) {
                    this.diag.stop();
                    this.log.info('Diagnosis stopped after 30 minutes, it can be downloaded now');
                }
            }, DIAG_MAX_MS);
            const first = this.diag.start();
            this.log.info('Diagnosis started');
            return { result: first };
        }
        if (!this.diag) {
            return { error: de ? 'Bitte zuerst „Diagnose starten“ klicken.' : 'Please click "Start diagnosis" first.' };
        }
        if (command === 'diagNext' || command === 'diagSkip') {
            return { result: this.diag.next(command === 'diagSkip') };
        }
        if (command === 'diagStop') {
            this.diag.stop();
            return {
                result: de
                    ? `Diagnose beendet (${this.diag.frameCount} Meldungen). Jetzt „Diagnose herunterladen“ klicken.`
                    : `Diagnosis stopped (${this.diag.frameCount} messages). Now click "Download diagnosis".`,
            };
        }
        if (command === 'diagDownload') {
            const res = this.diag.result()!;
            const name = diagnosisFileName(res);
            await this.writeFileAsync(this.namespace, `diagnose/${name}`, JSON.stringify(res, null, 1));
            this.log.info(`Diagnosis saved: ${name} (${res.frames.length} messages)`);
            const url = `/adapter/monsieur-cuisine/diagnose.html?f=${encodeURIComponent(name)}`;
            return { openUrl: url, window: '_blank', result: url };
        }
        return { error: `Unknown command ${command}` };
    }

    /**
     * Recipe from a message: `{recipe: {...}}`, `{recipe: "json"}` or the recipe itself.
     *
     * @param message message payload
     */
    private recipeFromMessage(message: unknown): unknown {
        let m: any = message;
        if (typeof m === 'string') {
            m = JSON.parse(m);
        }
        let r = m && typeof m === 'object' && 'recipe' in m ? m.recipe : m;
        if (typeof r === 'string') {
            r = JSON.parse(r);
        }
        return r;
    }

    /**
     * Uploads an own recipe as draft (or updates an existing one).
     *
     * @param recipe recipe in the simple format (validated)
     * @param recipeId id of an own recipe to update
     */
    async uploadRecipe(recipe: unknown, recipeId?: number): Promise<{ id: number; status: string; text: string }> {
        const payload = buildRecipePayload(recipe, this.config.language || 'de-DE');
        const res =
            recipeId !== undefined
                ? await this.recipes!.updateOwnRecipe(Number(recipeId), payload)
                : await this.recipes!.createOwnRecipe(payload);
        this.log.info(
            `Own recipe ${recipeId !== undefined ? 'updated' : 'created'}: id ${res.id}, status ${res.status}`,
        );
        const text = this.german
            ? res.status === 'draft'
                ? `Rezept als Entwurf angelegt (ID ${res.id}). Damit es am Gerät erscheint: auf der Monsieur-Cuisine-Website ein Bild hochladen und auf „privat“ stellen.`
                : `Rezept gespeichert (ID ${res.id}, Status ${res.status}).`
            : res.status === 'draft'
              ? `Recipe created as draft (id ${res.id}). To show it on the appliance, add a picture on the Monsieur Cuisine website and set it to "private".`
              : `Recipe saved (id ${res.id}, status ${res.status}).`;
        return { ...res, text };
    }

    private async finishLogin(redirect: string): Promise<string> {
        const pending = this.stored.pendingLogin;
        if (!pending || Date.now() - pending.created > PENDING_LOGIN_MAX_AGE_MS) {
            throw new Error(
                this.german
                    ? 'Kein gültiger Anmeldelink offen. Bitte zuerst „Lidl-Anmeldelink erzeugen“ klicken.'
                    : 'No valid login link pending. Please click "Create Lidl login link" first.',
            );
        }
        const { code, state } = parseRedirect(redirect);
        if (state && state !== pending.state) {
            throw new McAuthError(
                this.german
                    ? 'Die Adresse gehört zu einem älteren Anmeldelink. Bitte den neuesten Link verwenden.'
                    : 'The address belongs to an older login link. Please use the latest link.',
            );
        }
        if (this.loginBusy) {
            throw new Error(this.german ? 'Anmeldung läuft bereits' : 'Login already running');
        }
        this.loginBusy = true;
        try {
            this.live?.stop();
            await this.session!.loginWithCode(code, pending.verifier);
            // a code can be redeemed only once
            this.stored = { ...this.stored, pendingLogin: undefined };
            await this.writeStored();
        } finally {
            this.loginBusy = false;
        }
        await this.setStateChangedAsync('info.loginRequired', false, true);
        this.live?.start();
        return this.german
            ? 'Angemeldet. Der Adapter verbindet sich jetzt.'
            : 'Logged in. The adapter is connecting now.';
    }

    // --- live messages -------------------------------------------------------------

    private handleMessage(msg: DeviceStatus): void {
        // raw frame only at debug level; device and user ids are left out
        this.log.debug(
            `Raw frame: model=${msg.deviceModel} status=${msg.iotConnectionStatus} extraInfo=${msg.extraInfo} hexCommand=${msg.hexCommand}`,
        );
        if (this.config.debugFrames) {
            void this.set(
                'debug.lastFrame',
                JSON.stringify({
                    ts: Date.now(),
                    model: msg.deviceModel,
                    iotConnectionStatus: msg.iotConnectionStatus,
                    eventTimestamp: msg.eventTimestamp,
                    hexCommand: msg.hexCommand,
                    extraInfo: msg.extraInfo,
                }),
            );
        }
        if (this.diag?.active) {
            // every model, also the ones not decoded yet: that is what the diagnosis is for
            this.diag.record(msg, decodeStatus(msg.hexCommand || undefined, msg.extraInfo || undefined));
        }
        void this.applyMessage(msg).catch(err => this.log.warn(`Could not update states: ${(err as Error).message}`));
    }

    private async applyMessage(msg: DeviceStatus): Promise<void> {
        const online = isConnected(msg);
        await this.set('device.online', online);
        if (msg.deviceModel) {
            await this.set('device.model', msg.deviceModel);
        }
        if (msg.deviceCustomName) {
            await this.set('device.name', msg.deviceCustomName);
        }
        await this.set('status.lastUpdate', Date.now());

        const model = msg.deviceModel || '';
        if (model && !model.includes(LIVE_MODEL)) {
            if (!this.foreignModels.has(model)) {
                this.foreignModels.add(model);
                this.log.info(
                    `Model ${model} is not decoded (only ${LIVE_MODEL}). Enable debug log to record raw frames.`,
                );
            }
            return;
        }
        if (!msg.extraInfo && !msg.hexCommand) {
            if (!online) {
                await this.set('status.running', false);
            }
            return;
        }

        const st = decodeStatus(msg.hexCommand || undefined, msg.extraInfo || undefined);
        if (st.problems.length) {
            this.log.debug(`Decoding notes: ${st.problems.join('; ')}`);
        }
        this.lastStatus = st;
        const state = st.commandType ?? '';
        await this.set('status.state', state);
        await this.set('status.running', online && RUNNING_STATES.has(state));

        // event-like flags for scripts
        if (state && state !== this.lastState) {
            if (DONE_STATES.has(state)) {
                await this.set('status.finished', true);
            } else if (RUNNING_STATES.has(state)) {
                // not on 'prepare': the device sends it right after recipe_done when returning to the menu
                await this.set('status.finished', false);
            }
            if (state === 'step_done') {
                await this.set('status.stepFinished', true);
            } else if (RUNNING_STATES.has(state) || state === 'prepare' || DONE_STATES.has(state)) {
                await this.set('status.stepFinished', false);
            }
            this.lastState = state;
        }

        await this.set('status.mode', st.deviceMode ?? st.cookMode);
        await this.set('status.targetTemperature', st.targetTemp);
        await this.set('status.speed', st.speed);
        await this.set('status.direction', st.direction);
        await this.set('status.remainingTime', st.remainingSeconds);
        await this.set('status.remainingTimeText', formatDuration(st.remainingSeconds));
        await this.set('status.elapsedTime', st.elapsedSeconds);
        await this.set('status.totalTime', st.totalSeconds);
        await this.set('status.countdown', st.isCountdown);
        await this.set('status.preheat', st.isPreheat);
        await this.set('status.scaleActive', st.scaleActive ?? (st.cookMode === 'scale' || st.deviceMode === 'scale'));
        await this.set('status.turbo', st.turboActive ?? st.cookMode === 'turbo');

        await this.set('recipe.id', st.recipeId);
        await this.set('recipe.name', st.recipeName);
        await this.set('recipe.image', st.recipeImage);
        await this.set('recipe.step', st.stepIndex);
        await this.applyRecipe(st);
        if (st.recipeId !== undefined && !this.recipes!.cached(st.recipeId)) {
            const id = st.recipeId;
            this.recipes!.get(id).then(
                () => {
                    this.log.debug(`Recipe ${id} loaded`);
                    if (this.lastStatus?.recipeId === id) {
                        void this.applyRecipe(this.lastStatus);
                    }
                },
                err => this.log.debug(`Recipe ${id} could not be loaded: ${(err as Error).message}`),
            );
        }
    }

    private async applyRecipe(st: LiveStatus): Promise<void> {
        const recipe = st.recipeId !== undefined ? this.recipes!.cached(st.recipeId) : undefined;
        const info = stepInfo(recipe, st.servingSizeId, st.stepIndex);
        if (!recipe && st.recipeId !== undefined) {
            // still loading: keep the values from the stream
            await this.set('recipe.totalSteps', st.totalStepIndex);
            return;
        }
        await this.set('recipe.servingSize', info.servingSize);
        await this.set('recipe.totalSteps', info.totalSteps ?? st.totalStepIndex);
        await this.set('recipe.stepText', info.text);
        await this.set('recipe.stepName', info.name);
    }
}

if (require.main !== module) {
    module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new MonsieurCuisine(options);
} else {
    (() => new MonsieurCuisine())();
}
