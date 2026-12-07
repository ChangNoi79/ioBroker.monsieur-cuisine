/*
 * ioBroker.monsieur-cuisine – live status of the Lidl Monsieur Cuisine Smart (MC3.0) and Compact (MC0.5).
 *
 * Unofficial. The cloud protocol was worked out by MrVain74 in ha-monsieur-cuisine
 * (MIT License, Copyright (c) 2026 MrVain74); this adapter is a TypeScript port.
 */
import * as utils from '@iobroker/adapter-core';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { type PkcePair, authorizeUrl, newPkce, parseRedirect } from './lib/auth';
import { type DeviceStatus, isConnected, openGrpcStream } from './lib/grpc';
import { LiveConnection } from './lib/live';
import { DIAG_MAX_MS, DiagnosisRecorder, diagnosisFileName } from './lib/diagnosis';
import { buildRecipePayload, previewRecipe } from './lib/ownRecipe';
import { RecipeClient } from './lib/recipes';
import { Session, type SessionData, newSessionData } from './lib/session';
import { type DeviceContext, deviceKey, isStale, newDeviceContext, updateFlags } from './lib/devices';
import { LIVE_MODELS, type LiveStatus, RUNNING_STATES, decodeStatus, formatDuration } from './lib/status';
import {
    ACCOUNT_STATE_DEFS,
    DEVICE_STATE_DEFS,
    LEGACY_CHANNELS,
    OFFLINE_RESET,
    deviceDisplayName,
    deviceObjectName,
} from './lib/states';
import { stepInfo } from './lib/steps';

/** A login link is valid for this long. */
const PENDING_LOGIN_MAX_AGE_MS = 30 * 60_000;
const SESSION_FILE = 'session.json';

interface StoredFile {
    session: SessionData;
    pendingLogin?: PkcePair & { created: number };
}

/** Error with an English message for the log and a localized text for the admin UI. */
class UserError extends Error {
    /**
     * @param en English text (log)
     * @param local text shown in the admin UI
     */
    constructor(
        en: string,
        public readonly local: string,
    ) {
        super(en);
    }
}

class MonsieurCuisine extends utils.Adapter {
    private stored: StoredFile = { session: newSessionData() };
    private session?: Session;
    private live?: LiveConnection;
    private recipes?: RecipeClient;
    /** per device id */
    private devices = new Map<string, DeviceContext>();
    private legacyChecked = false;
    private applyQueue: Promise<void> = Promise.resolve();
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
        await this.resetDevicesAtStart();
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
        this.recipes = new RecipeClient(
            fetchFn,
            force => this.session!.getJwt(force),
            this.config.language || 'de-DE',
            ms => this.delay(ms),
        );
        this.live = new LiveConnection({
            open: openGrpcStream,
            getJwt: force => this.session!.getJwt(force),
            userId: () => this.session?.userId,
            companionAppId: () => this.session!.companionAppId,
            onStatus: st => this.handleMessage(st),
            onConnection: c =>
                void this.setStateChangedAsync('info.connection', c, true).catch(e =>
                    this.log.debug(`info.connection: ${(e as Error).message}`),
                ),
            onLoginRequired: err =>
                void this.loginRequired(err).catch(e => this.log.warn(`Login state: ${(e as Error).message}`)),
            log: this.log,
            timers: {
                start: (cb, ms) => this.setTimeout(cb, ms),
                stop: h => this.clearTimeout(h as ioBroker.Timeout),
            },
        });

        if (this.session.hasCredentials()) {
            await this.setStateChangedAsync('info.loginRequired', false, true);
            this.live.start();
        } else {
            await this.setStateChangedAsync('info.loginRequired', true, true);
            this.log.info('Not logged in yet. Please log in with Lidl in the adapter settings.');
        }
    }

    private onUnload(callback: () => void): void {
        try {
            this.live?.stop();
            void this.setState('info.connection', false, true).catch(() => undefined);
        } finally {
            callback();
        }
    }

    // --- states --------------------------------------------------------------------

    /**
     * At start nothing is known about the appliances: until the first message they count as
     * offline, so values of the last run (e.g. "running, 0:07") do not stay (issue #8).
     */
    private async resetDevicesAtStart(): Promise<void> {
        const devices = await this.getDevicesAsync();
        for (const dev of devices) {
            const key = dev._id.slice(this.namespace.length + 1);
            if (!key || key.includes('.')) {
                continue;
            }
            // after an update states may be new or changed, and the appliance may stay off for days
            await this.extendDeviceStates(key);
            await this.set(`${key}.info.online`, false);
            await this.set(`${key}.info.unreach`, true);
            for (const [id, val] of Object.entries(OFFLINE_RESET)) {
                await this.set(`${key}.${id}`, val);
            }
        }
    }

    /**
     * Creates or updates all channels and states of a device.
     *
     * @param key id of the device object relative to the instance
     */
    private async extendDeviceStates(key: string): Promise<void> {
        for (const def of DEVICE_STATE_DEFS) {
            await this.extendObjectAsync(`${key}.${def.id}`, {
                type: def.type,
                common: def.common as ioBroker.StateCommon,
                native: {},
            } as ioBroker.SettableObject);
        }
    }

    /**
     * js-controller never changes the names of existing instance objects (info.*), so languages
     * added in an update are missing there. A name set by the user (plain text) is kept.
     */
    private async addMissingInfoNames(): Promise<void> {
        for (const def of this.ioPack?.instanceObjects ?? []) {
            const id = def._id.startsWith(`${this.namespace}.`) ? def._id.slice(this.namespace.length + 1) : def._id;
            const name = def.common?.name;
            const current = (await this.getObjectAsync(id))?.common?.name;
            if (!name || typeof name !== 'object' || !current || typeof current !== 'object') {
                continue;
            }
            if (Object.keys(name).some(lang => !(lang in current))) {
                await this.extendObjectAsync(id, { common: { name: { ...name, ...current } } });
            }
        }
    }

    private async createStates(): Promise<void> {
        await this.addMissingInfoNames();
        for (const def of ACCOUNT_STATE_DEFS) {
            if (def.id.startsWith('debug') && !this.config.debugFrames) {
                continue;
            }
            await this.extendObjectAsync(def.id, {
                type: def.type,
                common: def.common as ioBroker.StateCommon,
                native: {},
            } as ioBroker.SettableObject);
        }
        if (!this.config.debugFrames && !(await this.hasCustomSettings('debug'))) {
            await this.delObjectAsync('debug', { recursive: true }).catch(() => undefined);
        }
    }

    /**
     * Context of a device; creates its object tree on the first message.
     *
     * @param msg live message
     */
    private async deviceFor(msg: DeviceStatus): Promise<DeviceContext> {
        const id = msg.deviceId || '';
        let ctx = this.devices.get(id);
        if (ctx) {
            if (!ctx.model && msg.deviceModel) {
                ctx.model = msg.deviceModel;
            }
            return ctx;
        }
        ctx = newDeviceContext(deviceKey(msg.deviceModel, id), msg.deviceModel || '');
        this.devices.set(id, ctx);
        const existing = await this.getObjectAsync(ctx.key).catch(() => null);
        const display = deviceDisplayName(ctx.model, msg.deviceCustomName, id);
        const name = existing ? deviceObjectName(existing.common?.name, display, id) : display;
        await this.extendObjectAsync(ctx.key, {
            type: 'device',
            common: name !== undefined ? { name } : {},
            native: {},
        });
        await this.extendDeviceStates(ctx.key);
        await this.removeLegacyObjects();
        return ctx;
    }

    /**
     * True if the object or one below it has `common.custom` (history, influxdb, …): such objects
     * are never deleted automatically, so the user's settings are not lost.
     *
     * @param id object id relative to the instance
     */
    private async hasCustomSettings(id: string): Promise<boolean> {
        const full = `${this.namespace}.${id}`;
        try {
            const objs = await this.getForeignObjectsAsync(`${full}*`);
            return Object.entries(objs).some(
                ([oid, o]) =>
                    (oid === full || oid.startsWith(`${full}.`)) &&
                    !!o?.common &&
                    Object.keys((o.common as { custom?: Record<string, unknown> }).custom ?? {}).length > 0,
            );
        } catch {
            // when in doubt keep the objects
            return true;
        }
    }

    /** 0.1.x had one device without a device object: remove exactly those own folders once. */
    private async removeLegacyObjects(): Promise<void> {
        if (this.legacyChecked) {
            return;
        }
        this.legacyChecked = true;
        for (const id of LEGACY_CHANNELS) {
            const obj = await this.getObjectAsync(id).catch(() => null);
            if (obj?.type === 'channel') {
                if (await this.hasCustomSettings(id)) {
                    this.log.warn(
                        `Old states "${id}.*" of version 0.1 are kept because history or other custom settings are configured on them. Please move these settings to the new device folder and delete "${id}" by hand.`,
                    );
                    continue;
                }
                this.log.info(`Removing old states "${id}.*" of version 0.1 (now below the device object)`);
                await this.delObjectAsync(id, { recursive: true }).catch(err =>
                    this.log.warn(`Could not remove ${id}: ${(err as Error).message}`),
                );
            }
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
        this.log.warn(`New Lidl login required (${err.message}). Please log in again in the adapter settings.`);
        await this.setStateChangedAsync('info.loginRequired', true, true);
        await this.setStateChangedAsync('info.connection', false, true);
    }

    private async onMessage(obj: ioBroker.Message): Promise<void> {
        if (!obj?.command) {
            return;
        }
        // without callback the answer goes to the log, which is always English
        const de = !!obj.callback && this.german;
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
                reply({ result: await this.finishLogin(redirect, de) });
            } else if (obj.command === 'previewRecipe') {
                reply({ result: previewRecipe(this.recipeFromMessage(obj.message)) });
            } else if (obj.command === 'createRecipe') {
                const msg = (obj.message ?? {}) as { recipeId?: number };
                const res = await this.uploadRecipe(this.recipeFromMessage(obj.message), msg.recipeId, de);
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
                reply(await this.diagnosisCommand(obj.command, de));
            } else if (obj.command === 'listRecipes') {
                reply({ result: await this.recipes!.listOwnRecipes() });
            } else {
                reply({ error: `Unknown command ${obj.command}` });
            }
        } catch (err) {
            const text = err instanceof Error ? err.message : String(err);
            this.log.warn(`${obj.command}: ${text}`);
            reply({ error: err instanceof UserError && de ? err.local : text });
        }
    }

    /**
     * Guided diagnosis for other models: diagStart, diagNext, diagSkip, diagStop, diagDownload.
     *
     * @param command message command
     * @param de answer in German
     */
    private async diagnosisCommand(command: string, de: boolean): Promise<Record<string, unknown>> {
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
            await this.writeFileAsync(this.namespace, `diagnosis/${name}`, JSON.stringify(res, null, 1));
            this.log.info(`Diagnosis saved: ${name} (${res.frames.length} messages)`);
            const url = `/adapter/monsieur-cuisine/diagnosis.html?f=${encodeURIComponent(name)}&ns=${encodeURIComponent(this.namespace)}`;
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
     * @param de answer in German
     */
    async uploadRecipe(
        recipe: unknown,
        recipeId?: number,
        de = false,
    ): Promise<{ id: number; status: string; text: string }> {
        const payload = buildRecipePayload(recipe, this.config.language || 'de-DE');
        const res =
            recipeId !== undefined
                ? await this.recipes!.updateOwnRecipe(Number(recipeId), payload)
                : await this.recipes!.createOwnRecipe(payload);
        this.log.info(
            `Own recipe ${recipeId !== undefined ? 'updated' : 'created'}: id ${res.id}, status ${res.status}`,
        );
        const text = de
            ? res.status === 'draft'
                ? `Rezept als Entwurf angelegt (ID ${res.id}). Damit es am Gerät erscheint: auf der Monsieur-Cuisine-Website ein Bild hochladen und auf „privat“ stellen.`
                : `Rezept gespeichert (ID ${res.id}, Status ${res.status}).`
            : res.status === 'draft'
              ? `Recipe created as draft (id ${res.id}). To show it on the appliance, add a picture on the Monsieur Cuisine website and set it to "private".`
              : `Recipe saved (id ${res.id}, status ${res.status}).`;
        return { ...res, text };
    }

    private async finishLogin(redirect: string, de: boolean): Promise<string> {
        const pending = this.stored.pendingLogin;
        if (!pending || Date.now() - pending.created > PENDING_LOGIN_MAX_AGE_MS) {
            throw new UserError(
                'No valid login link pending. Please click "Create Lidl login link" first.',
                'Kein gültiger Anmeldelink offen. Bitte zuerst „Lidl-Anmeldelink erzeugen“ klicken.',
            );
        }
        const { code, state } = parseRedirect(redirect);
        if (state && state !== pending.state) {
            throw new UserError(
                'The address belongs to an older login link. Please use the latest link.',
                'Die Adresse gehört zu einem älteren Anmeldelink. Bitte den neuesten Link verwenden.',
            );
        }
        if (this.loginBusy) {
            throw new UserError('Login already running', 'Anmeldung läuft bereits');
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
        return de ? 'Angemeldet. Der Adapter verbindet sich jetzt.' : 'Logged in. The adapter is connecting now.';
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
            ).catch(e => this.log.debug(`debug.lastFrame: ${(e as Error).message}`));
        }
        if (this.diag?.active) {
            // every model, also the ones not decoded yet: that is what the diagnosis is for
            this.diag.record(
                msg,
                decodeStatus(msg.hexCommand || undefined, msg.extraInfo || undefined, msg.deviceModel),
            );
        }
        // one after the other: a later message must never overtake an earlier one while writing
        this.applyQueue = this.applyQueue
            .then(() => this.applyMessage(msg))
            .catch(err => this.log.warn(`Could not update states: ${(err as Error).message}`));
    }

    private async applyMessage(msg: DeviceStatus): Promise<void> {
        const model = msg.deviceModel || '';
        if (model && !LIVE_MODELS.some(m => model.includes(m))) {
            if (!this.foreignModels.has(model)) {
                this.foreignModels.add(model);
                this.log.info(
                    `Model ${model} is not decoded (only ${LIVE_MODELS.join(', ')}). Please run the diagnosis in the adapter settings.`,
                );
            }
            return;
        }
        const ctx = await this.deviceFor(msg);
        const p = (id: string): string => `${ctx.key}.${id}`;
        const online = isConnected(msg);
        const st =
            msg.extraInfo || msg.hexCommand
                ? decodeStatus(msg.hexCommand || undefined, msg.extraInfo || undefined, model)
                : undefined;
        if (st && isStale(ctx, st)) {
            this.log.debug(`Late message dropped (${ctx.key}): ${st.commandType ?? '?'} after ${ctx.lastState}`);
            return;
        }
        await this.set(p('info.online'), online);
        await this.set(p('info.unreach'), !online);
        if (msg.deviceModel) {
            await this.set(p('info.model'), msg.deviceModel);
        }
        if (msg.deviceCustomName) {
            // factory names contain the serial number: show the model name instead
            await this.set(p('info.name'), deviceDisplayName(ctx.model, msg.deviceCustomName, msg.deviceId));
        }
        await this.set(p('status.lastUpdate'), Date.now());

        if (!st) {
            if (!online) {
                // offline: nothing runs any more; finished keeps its value
                for (const [id, val] of Object.entries(OFFLINE_RESET)) {
                    await this.set(p(id), val);
                }
                ctx.lastDeviceTime = undefined;
            }
            return;
        }

        if (st.problems.length) {
            this.log.debug(`Decoding notes (${ctx.key}): ${st.problems.join('; ')}`);
        }
        const state = st.commandType ?? '';
        const flags = updateFlags(ctx, st);
        await this.set(p('status.state'), state);
        await this.set(p('status.running'), online && RUNNING_STATES.has(state));
        // event-like flags for scripts
        if (flags.finished !== undefined) {
            await this.set(p('status.finished'), flags.finished);
        }
        if (flags.stepFinished !== undefined) {
            await this.set(p('status.stepFinished'), flags.stepFinished);
        }

        await this.set(p('status.mode'), st.deviceMode ?? st.cookMode);
        await this.set(p('status.targetTemperature'), st.targetTemp);
        await this.set(p('status.speed'), st.speed);
        await this.set(p('status.direction'), st.direction);
        await this.set(p('status.remainingTime'), st.remainingSeconds);
        await this.set(p('status.remainingTimeText'), formatDuration(st.remainingSeconds));
        await this.set(p('status.elapsedTime'), st.elapsedSeconds);
        await this.set(p('status.totalTime'), st.totalSeconds);
        await this.set(p('status.countdown'), st.isCountdown);
        await this.set(p('status.preheat'), st.isPreheat);
        await this.set(
            p('status.scaleActive'),
            st.scaleActive ?? (st.cookMode === 'scale' || st.deviceMode === 'scale'),
        );
        await this.set(p('status.turbo'), st.turboActive ?? st.cookMode === 'turbo');

        await this.set(p('recipe.id'), st.recipeId);
        await this.set(p('recipe.name'), st.recipeName);
        await this.set(p('recipe.image'), st.recipeImage);
        await this.set(p('recipe.step'), st.stepIndex);
        await this.applyRecipe(ctx, st);
        if (st.recipeId !== undefined && !this.recipes!.cached(st.recipeId)) {
            const id = st.recipeId;
            this.recipes!.get(id).then(
                () => {
                    this.log.debug(`Recipe ${id} loaded`);
                    for (const c of this.devices.values()) {
                        if (c.lastStatus?.recipeId === id) {
                            void this.applyRecipe(c, c.lastStatus).catch(e =>
                                this.log.debug(`Recipe states: ${(e as Error).message}`),
                            );
                        }
                    }
                },
                err => this.log.debug(`Recipe ${id} could not be loaded: ${(err as Error).message}`),
            );
        }
    }

    private async applyRecipe(ctx: DeviceContext, st: LiveStatus): Promise<void> {
        const p = (id: string): string => `${ctx.key}.${id}`;
        const recipe = st.recipeId !== undefined ? this.recipes!.cached(st.recipeId) : undefined;
        const info = stepInfo(recipe, st.servingSizeId, st.stepIndex);
        if (!recipe && st.recipeId !== undefined) {
            // still loading: keep the values from the stream
            await this.set(p('recipe.totalSteps'), st.totalStepIndex);
            return;
        }
        await this.set(p('recipe.servingSize'), info.servingSize);
        await this.set(p('recipe.totalSteps'), info.totalSteps ?? st.totalStepIndex);
        await this.set(p('recipe.stepText'), info.text);
        await this.set(p('recipe.stepName'), info.name);
    }
}

if (require.main !== module) {
    module.exports = (options: Partial<utils.AdapterOptions> | undefined) => new MonsieurCuisine(options);
} else {
    (() => new MonsieurCuisine())();
}
