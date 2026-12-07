"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var utils = __toESM(require("@iobroker/adapter-core"));
var import_node_fs = require("node:fs");
var path = __toESM(require("node:path"));
var import_auth = require("./lib/auth");
var import_grpc = require("./lib/grpc");
var import_live = require("./lib/live");
var import_diagnosis = require("./lib/diagnosis");
var import_ownRecipe = require("./lib/ownRecipe");
var import_recipes = require("./lib/recipes");
var import_session = require("./lib/session");
var import_devices = require("./lib/devices");
var import_status = require("./lib/status");
var import_states = require("./lib/states");
var import_steps = require("./lib/steps");
const PENDING_LOGIN_MAX_AGE_MS = 30 * 6e4;
const SESSION_FILE = "session.json";
class UserError extends Error {
  /**
   * @param en English text (log)
   * @param local text shown in the admin UI
   */
  constructor(en, local) {
    super(en);
    this.local = local;
  }
}
class MonsieurCuisine extends utils.Adapter {
  stored = { session: (0, import_session.newSessionData)() };
  session;
  live;
  recipes;
  /** per device id */
  devices = /* @__PURE__ */ new Map();
  legacyChecked = false;
  applyQueue = Promise.resolve();
  foreignModels = /* @__PURE__ */ new Set();
  loginBusy = false;
  german = true;
  diag;
  diagTimer;
  constructor(options = {}) {
    super({ ...options, name: "monsieur-cuisine" });
    this.on("ready", this.onReady.bind(this));
    this.on("message", this.onMessage.bind(this));
    this.on("unload", this.onUnload.bind(this));
  }
  async onReady() {
    var _a, _b;
    await this.setState("info.connection", false, true);
    await this.createStates();
    await this.resetDevicesAtStart();
    try {
      const sys = await this.getForeignObjectAsync("system.config");
      this.german = ((_b = (_a = sys == null ? void 0 : sys.common) == null ? void 0 : _a.language) != null ? _b : "de") === "de";
    } catch {
    }
    await this.setForeignObjectNotExistsAsync(this.namespace, {
      type: "meta",
      common: { name: "Monsieur Cuisine files", type: "meta.user" },
      native: {}
    });
    await this.loadStored();
    const fetchFn = (url, init) => fetch(url, init);
    this.session = new import_session.Session(fetchFn, this.stored.session, (data) => this.saveSession(data), this.log);
    this.recipes = new import_recipes.RecipeClient(
      fetchFn,
      (force) => this.session.getJwt(force),
      this.config.language || "de-DE",
      (ms) => this.delay(ms)
    );
    this.live = new import_live.LiveConnection({
      open: import_grpc.openGrpcStream,
      getJwt: (force) => this.session.getJwt(force),
      userId: () => {
        var _a2;
        return (_a2 = this.session) == null ? void 0 : _a2.userId;
      },
      companionAppId: () => this.session.companionAppId,
      onStatus: (st) => this.handleMessage(st),
      onConnection: (c) => void this.setStateChangedAsync("info.connection", c, true).catch(
        (e) => this.log.debug(`info.connection: ${e.message}`)
      ),
      onLoginRequired: (err) => void this.loginRequired(err).catch((e) => this.log.warn(`Login state: ${e.message}`)),
      log: this.log,
      timers: {
        start: (cb, ms) => this.setTimeout(cb, ms),
        stop: (h) => this.clearTimeout(h)
      }
    });
    if (this.session.hasCredentials()) {
      await this.setStateChangedAsync("info.loginRequired", false, true);
      this.live.start();
    } else {
      await this.setStateChangedAsync("info.loginRequired", true, true);
      this.log.info("Not logged in yet. Please log in with Lidl in the adapter settings.");
    }
  }
  onUnload(callback) {
    var _a;
    try {
      (_a = this.live) == null ? void 0 : _a.stop();
      void this.setState("info.connection", false, true).catch(() => void 0);
    } finally {
      callback();
    }
  }
  // --- states --------------------------------------------------------------------
  /**
   * At start nothing is known about the appliances: until the first message they count as
   * offline, so values of the last run (e.g. "running, 0:07") do not stay (issue #8).
   */
  async resetDevicesAtStart() {
    const devices = await this.getDevicesAsync();
    for (const dev of devices) {
      const key = dev._id.slice(this.namespace.length + 1);
      if (!key || key.includes(".")) {
        continue;
      }
      await this.extendDeviceStates(key);
      await this.set(`${key}.info.online`, false);
      await this.set(`${key}.info.unreach`, true);
      for (const [id, val] of Object.entries(import_states.OFFLINE_RESET)) {
        await this.set(`${key}.${id}`, val);
      }
    }
  }
  /**
   * Creates or updates all channels and states of a device.
   *
   * @param key id of the device object relative to the instance
   */
  async extendDeviceStates(key) {
    for (const def of import_states.DEVICE_STATE_DEFS) {
      await this.extendObjectAsync(`${key}.${def.id}`, {
        type: def.type,
        common: def.common,
        native: {}
      });
    }
  }
  /**
   * js-controller never changes the names of existing instance objects (info.*), so languages
   * added in an update are missing there. A name set by the user (plain text) is kept.
   */
  async addMissingInfoNames() {
    var _a, _b, _c, _d, _e;
    for (const def of (_b = (_a = this.ioPack) == null ? void 0 : _a.instanceObjects) != null ? _b : []) {
      const id = def._id.startsWith(`${this.namespace}.`) ? def._id.slice(this.namespace.length + 1) : def._id;
      const name = (_c = def.common) == null ? void 0 : _c.name;
      const current = (_e = (_d = await this.getObjectAsync(id)) == null ? void 0 : _d.common) == null ? void 0 : _e.name;
      if (!name || typeof name !== "object" || !current || typeof current !== "object") {
        continue;
      }
      if (Object.keys(name).some((lang) => !(lang in current))) {
        await this.extendObjectAsync(id, { common: { name: { ...name, ...current } } });
      }
    }
  }
  async createStates() {
    await this.addMissingInfoNames();
    for (const def of import_states.ACCOUNT_STATE_DEFS) {
      if (def.id.startsWith("debug") && !this.config.debugFrames) {
        continue;
      }
      await this.extendObjectAsync(def.id, {
        type: def.type,
        common: def.common,
        native: {}
      });
    }
    if (!this.config.debugFrames && !await this.hasCustomSettings("debug")) {
      await this.delObjectAsync("debug", { recursive: true }).catch(() => void 0);
    }
  }
  /**
   * Context of a device; creates its object tree on the first message.
   *
   * @param msg live message
   */
  async deviceFor(msg) {
    var _a;
    const id = msg.deviceId || "";
    let ctx = this.devices.get(id);
    if (ctx) {
      if (!ctx.model && msg.deviceModel) {
        ctx.model = msg.deviceModel;
      }
      return ctx;
    }
    ctx = (0, import_devices.newDeviceContext)((0, import_devices.deviceKey)(msg.deviceModel, id), msg.deviceModel || "");
    this.devices.set(id, ctx);
    const existing = await this.getObjectAsync(ctx.key).catch(() => null);
    const display = (0, import_states.deviceDisplayName)(ctx.model, msg.deviceCustomName, id);
    const name = existing ? (0, import_states.deviceObjectName)((_a = existing.common) == null ? void 0 : _a.name, display, id) : display;
    await this.extendObjectAsync(ctx.key, {
      type: "device",
      common: name !== void 0 ? { name } : {},
      native: {}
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
  async hasCustomSettings(id) {
    const full = `${this.namespace}.${id}`;
    try {
      const objs = await this.getForeignObjectsAsync(`${full}*`);
      return Object.entries(objs).some(
        ([oid, o]) => {
          var _a;
          return (oid === full || oid.startsWith(`${full}.`)) && !!(o == null ? void 0 : o.common) && Object.keys((_a = o.common.custom) != null ? _a : {}).length > 0;
        }
      );
    } catch {
      return true;
    }
  }
  /** 0.1.x had one device without a device object: remove exactly those own folders once. */
  async removeLegacyObjects() {
    if (this.legacyChecked) {
      return;
    }
    this.legacyChecked = true;
    for (const id of import_states.LEGACY_CHANNELS) {
      const obj = await this.getObjectAsync(id).catch(() => null);
      if ((obj == null ? void 0 : obj.type) === "channel") {
        if (await this.hasCustomSettings(id)) {
          this.log.warn(
            `Old states "${id}.*" of version 0.1 are kept because history or other custom settings are configured on them. Please move these settings to the new device folder and delete "${id}" by hand.`
          );
          continue;
        }
        this.log.info(`Removing old states "${id}.*" of version 0.1 (now below the device object)`);
        await this.delObjectAsync(id, { recursive: true }).catch(
          (err) => this.log.warn(`Could not remove ${id}: ${err.message}`)
        );
      }
    }
  }
  async set(id, val) {
    await this.setStateChangedAsync(id, val === void 0 ? null : val, true);
  }
  // --- token storage -------------------------------------------------------------
  // Tokens change all the time, so they are not kept in `native` (a change would restart the
  // adapter). They are stored encrypted (system secret) in the instance data directory: not in
  // the states DB, not visible in the object browser, not picked up by history adapters.
  sessionFile() {
    return path.join(utils.getAbsoluteInstanceDataDir(this), SESSION_FILE);
  }
  async loadStored() {
    var _a;
    try {
      const raw = await import_node_fs.promises.readFile(this.sessionFile(), "utf8");
      const parsed = JSON.parse(this.decrypt(raw));
      if ((_a = parsed == null ? void 0 : parsed.session) == null ? void 0 : _a.companionAppId) {
        this.stored = parsed;
      }
    } catch (err) {
      if (err.code !== "ENOENT") {
        this.log.warn(`Stored session could not be read, a new login is needed: ${err.message}`);
      }
    }
  }
  async writeStored() {
    const file = this.sessionFile();
    await import_node_fs.promises.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await import_node_fs.promises.writeFile(tmp, this.encrypt(JSON.stringify(this.stored)), { encoding: "utf8", mode: 384 });
    await import_node_fs.promises.rename(tmp, file);
  }
  async saveSession(data) {
    this.stored = { ...this.stored, session: data };
    await this.writeStored();
  }
  // --- login flow (admin) --------------------------------------------------------
  async loginRequired(err) {
    this.log.warn(`New Lidl login required (${err.message}). Please log in again in the adapter settings.`);
    await this.setStateChangedAsync("info.loginRequired", true, true);
    await this.setStateChangedAsync("info.connection", false, true);
  }
  async onMessage(obj) {
    var _a, _b, _c;
    if (!(obj == null ? void 0 : obj.command)) {
      return;
    }
    const de = !!obj.callback && this.german;
    const reply = (res) => {
      var _a2;
      if (obj.callback) {
        this.sendTo(obj.from, obj.command, res, obj.callback);
      } else if (obj.command !== "getLoginUrl") {
        const text = (_a2 = res.error) != null ? _a2 : res.result;
        this.log.info(`${obj.command}: ${typeof text === "string" ? text : JSON.stringify(text)}`);
      }
    };
    try {
      if (obj.command === "getLoginUrl") {
        const pkce = (0, import_auth.newPkce)();
        this.stored = { ...this.stored, pendingLogin: { ...pkce, created: Date.now() } };
        await this.writeStored();
        const url = (0, import_auth.authorizeUrl)(pkce, this.config.country || "DE", this.config.language || "de-DE", true);
        reply({ openUrl: url, window: "_blank", result: url });
      } else if (obj.command === "login") {
        const msg = obj.message;
        const redirect = typeof msg === "string" ? msg : (_a = msg == null ? void 0 : msg.redirect) != null ? _a : "";
        reply({ result: await this.finishLogin(redirect, de) });
      } else if (obj.command === "previewRecipe") {
        reply({ result: (0, import_ownRecipe.previewRecipe)(this.recipeFromMessage(obj.message)) });
      } else if (obj.command === "createRecipe") {
        const msg = (_b = obj.message) != null ? _b : {};
        const res = await this.uploadRecipe(this.recipeFromMessage(obj.message), msg.recipeId, de);
        reply({ result: res.text, recipeId: res.id, status: res.status });
      } else if (obj.command === "getRecipe") {
        const msg = (_c = obj.message) != null ? _c : {};
        if (!msg.id) {
          throw new Error("id missing");
        }
        reply({
          result: msg.own ? await this.recipes.getOwnRecipe(Number(msg.id)) : await this.recipes.get(Number(msg.id))
        });
      } else if (obj.command.startsWith("diag")) {
        reply(await this.diagnosisCommand(obj.command, de));
      } else if (obj.command === "listRecipes") {
        reply({ result: await this.recipes.listOwnRecipes() });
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
  async diagnosisCommand(command, de) {
    var _a, _b;
    if (command === "diagStart") {
      (_a = this.diag) == null ? void 0 : _a.stop();
      this.diag = new import_diagnosis.DiagnosisRecorder((_b = this.version) != null ? _b : "", de);
      if (this.diagTimer) {
        this.clearTimeout(this.diagTimer);
      }
      this.diagTimer = this.setTimeout(() => {
        var _a2;
        this.diagTimer = void 0;
        if ((_a2 = this.diag) == null ? void 0 : _a2.active) {
          this.diag.stop();
          this.log.info("Diagnosis stopped after 30 minutes, it can be downloaded now");
        }
      }, import_diagnosis.DIAG_MAX_MS);
      const first = this.diag.start();
      this.log.info("Diagnosis started");
      return { result: first };
    }
    if (!this.diag) {
      return { error: de ? "Bitte zuerst \u201EDiagnose starten\u201C klicken." : 'Please click "Start diagnosis" first.' };
    }
    if (command === "diagNext" || command === "diagSkip") {
      return { result: this.diag.next(command === "diagSkip") };
    }
    if (command === "diagStop") {
      this.diag.stop();
      return {
        result: de ? `Diagnose beendet (${this.diag.frameCount} Meldungen). Jetzt \u201EDiagnose herunterladen\u201C klicken.` : `Diagnosis stopped (${this.diag.frameCount} messages). Now click "Download diagnosis".`
      };
    }
    if (command === "diagDownload") {
      const res = this.diag.result();
      const name = (0, import_diagnosis.diagnosisFileName)(res);
      await this.writeFileAsync(this.namespace, `diagnosis/${name}`, JSON.stringify(res, null, 1));
      this.log.info(`Diagnosis saved: ${name} (${res.frames.length} messages)`);
      const url = `/adapter/monsieur-cuisine/diagnosis.html?f=${encodeURIComponent(name)}&ns=${encodeURIComponent(this.namespace)}`;
      return { openUrl: url, window: "_blank", result: url };
    }
    return { error: `Unknown command ${command}` };
  }
  /**
   * Recipe from a message: `{recipe: {...}}`, `{recipe: "json"}` or the recipe itself.
   *
   * @param message message payload
   */
  recipeFromMessage(message) {
    let m = message;
    if (typeof m === "string") {
      m = JSON.parse(m);
    }
    let r = m && typeof m === "object" && "recipe" in m ? m.recipe : m;
    if (typeof r === "string") {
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
  async uploadRecipe(recipe, recipeId, de = false) {
    const payload = (0, import_ownRecipe.buildRecipePayload)(recipe, this.config.language || "de-DE");
    const res = recipeId !== void 0 ? await this.recipes.updateOwnRecipe(Number(recipeId), payload) : await this.recipes.createOwnRecipe(payload);
    this.log.info(
      `Own recipe ${recipeId !== void 0 ? "updated" : "created"}: id ${res.id}, status ${res.status}`
    );
    const text = de ? res.status === "draft" ? `Rezept als Entwurf angelegt (ID ${res.id}). Damit es am Ger\xE4t erscheint: auf der Monsieur-Cuisine-Website ein Bild hochladen und auf \u201Eprivat\u201C stellen.` : `Rezept gespeichert (ID ${res.id}, Status ${res.status}).` : res.status === "draft" ? `Recipe created as draft (id ${res.id}). To show it on the appliance, add a picture on the Monsieur Cuisine website and set it to "private".` : `Recipe saved (id ${res.id}, status ${res.status}).`;
    return { ...res, text };
  }
  async finishLogin(redirect, de) {
    var _a, _b;
    const pending = this.stored.pendingLogin;
    if (!pending || Date.now() - pending.created > PENDING_LOGIN_MAX_AGE_MS) {
      throw new UserError(
        'No valid login link pending. Please click "Create Lidl login link" first.',
        "Kein g\xFCltiger Anmeldelink offen. Bitte zuerst \u201ELidl-Anmeldelink erzeugen\u201C klicken."
      );
    }
    const { code, state } = (0, import_auth.parseRedirect)(redirect);
    if (state && state !== pending.state) {
      throw new UserError(
        "The address belongs to an older login link. Please use the latest link.",
        "Die Adresse geh\xF6rt zu einem \xE4lteren Anmeldelink. Bitte den neuesten Link verwenden."
      );
    }
    if (this.loginBusy) {
      throw new UserError("Login already running", "Anmeldung l\xE4uft bereits");
    }
    this.loginBusy = true;
    try {
      (_a = this.live) == null ? void 0 : _a.stop();
      await this.session.loginWithCode(code, pending.verifier);
      this.stored = { ...this.stored, pendingLogin: void 0 };
      await this.writeStored();
    } finally {
      this.loginBusy = false;
    }
    await this.setStateChangedAsync("info.loginRequired", false, true);
    (_b = this.live) == null ? void 0 : _b.start();
    return de ? "Angemeldet. Der Adapter verbindet sich jetzt." : "Logged in. The adapter is connecting now.";
  }
  // --- live messages -------------------------------------------------------------
  handleMessage(msg) {
    var _a;
    this.log.debug(
      `Raw frame: model=${msg.deviceModel} status=${msg.iotConnectionStatus} extraInfo=${msg.extraInfo} hexCommand=${msg.hexCommand}`
    );
    if (this.config.debugFrames) {
      void this.set(
        "debug.lastFrame",
        JSON.stringify({
          ts: Date.now(),
          model: msg.deviceModel,
          iotConnectionStatus: msg.iotConnectionStatus,
          eventTimestamp: msg.eventTimestamp,
          hexCommand: msg.hexCommand,
          extraInfo: msg.extraInfo
        })
      ).catch((e) => this.log.debug(`debug.lastFrame: ${e.message}`));
    }
    if ((_a = this.diag) == null ? void 0 : _a.active) {
      this.diag.record(
        msg,
        (0, import_status.decodeStatus)(msg.hexCommand || void 0, msg.extraInfo || void 0, msg.deviceModel)
      );
    }
    this.applyQueue = this.applyQueue.then(() => this.applyMessage(msg)).catch((err) => this.log.warn(`Could not update states: ${err.message}`));
  }
  async applyMessage(msg) {
    var _a, _b, _c, _d, _e;
    const model = msg.deviceModel || "";
    if (model && !import_status.LIVE_MODELS.some((m) => model.includes(m))) {
      if (!this.foreignModels.has(model)) {
        this.foreignModels.add(model);
        this.log.info(
          `Model ${model} is not decoded (only ${import_status.LIVE_MODELS.join(", ")}). Please run the diagnosis in the adapter settings.`
        );
      }
      return;
    }
    const ctx = await this.deviceFor(msg);
    const p = (id) => `${ctx.key}.${id}`;
    const online = (0, import_grpc.isConnected)(msg);
    const st = msg.extraInfo || msg.hexCommand ? (0, import_status.decodeStatus)(msg.hexCommand || void 0, msg.extraInfo || void 0, model) : void 0;
    if (st && (0, import_devices.isStale)(ctx, st)) {
      this.log.debug(`Late message dropped (${ctx.key}): ${(_a = st.commandType) != null ? _a : "?"} after ${ctx.lastState}`);
      return;
    }
    await this.set(p("info.online"), online);
    await this.set(p("info.unreach"), !online);
    if (msg.deviceModel) {
      await this.set(p("info.model"), msg.deviceModel);
    }
    if (msg.deviceCustomName) {
      await this.set(p("info.name"), (0, import_states.deviceDisplayName)(ctx.model, msg.deviceCustomName, msg.deviceId));
    }
    await this.set(p("status.lastUpdate"), Date.now());
    if (!st) {
      if (!online) {
        for (const [id, val] of Object.entries(import_states.OFFLINE_RESET)) {
          await this.set(p(id), val);
        }
        ctx.lastDeviceTime = void 0;
      }
      return;
    }
    if (st.problems.length) {
      this.log.debug(`Decoding notes (${ctx.key}): ${st.problems.join("; ")}`);
    }
    const state = (_b = st.commandType) != null ? _b : "";
    const flags = (0, import_devices.updateFlags)(ctx, st);
    await this.set(p("status.state"), state);
    await this.set(p("status.running"), online && import_status.RUNNING_STATES.has(state));
    if (flags.finished !== void 0) {
      await this.set(p("status.finished"), flags.finished);
    }
    if (flags.stepFinished !== void 0) {
      await this.set(p("status.stepFinished"), flags.stepFinished);
    }
    await this.set(p("status.mode"), (_c = st.deviceMode) != null ? _c : st.cookMode);
    await this.set(p("status.targetTemperature"), st.targetTemp);
    await this.set(p("status.speed"), st.speed);
    await this.set(p("status.direction"), st.direction);
    await this.set(p("status.remainingTime"), st.remainingSeconds);
    await this.set(p("status.remainingTimeText"), (0, import_status.formatDuration)(st.remainingSeconds));
    await this.set(p("status.elapsedTime"), st.elapsedSeconds);
    await this.set(p("status.totalTime"), st.totalSeconds);
    await this.set(p("status.countdown"), st.isCountdown);
    await this.set(p("status.preheat"), st.isPreheat);
    await this.set(
      p("status.scaleActive"),
      (_d = st.scaleActive) != null ? _d : st.cookMode === "scale" || st.deviceMode === "scale"
    );
    await this.set(p("status.turbo"), (_e = st.turboActive) != null ? _e : st.cookMode === "turbo");
    await this.set(p("recipe.id"), st.recipeId);
    await this.set(p("recipe.name"), st.recipeName);
    await this.set(p("recipe.image"), st.recipeImage);
    await this.set(p("recipe.step"), st.stepIndex);
    await this.applyRecipe(ctx, st);
    if (st.recipeId !== void 0 && !this.recipes.cached(st.recipeId)) {
      const id = st.recipeId;
      this.recipes.get(id).then(
        () => {
          var _a2;
          this.log.debug(`Recipe ${id} loaded`);
          for (const c of this.devices.values()) {
            if (((_a2 = c.lastStatus) == null ? void 0 : _a2.recipeId) === id) {
              void this.applyRecipe(c, c.lastStatus).catch(
                (e) => this.log.debug(`Recipe states: ${e.message}`)
              );
            }
          }
        },
        (err) => this.log.debug(`Recipe ${id} could not be loaded: ${err.message}`)
      );
    }
  }
  async applyRecipe(ctx, st) {
    var _a;
    const p = (id) => `${ctx.key}.${id}`;
    const recipe = st.recipeId !== void 0 ? this.recipes.cached(st.recipeId) : void 0;
    const info = (0, import_steps.stepInfo)(recipe, st.servingSizeId, st.stepIndex);
    if (!recipe && st.recipeId !== void 0) {
      await this.set(p("recipe.totalSteps"), st.totalStepIndex);
      return;
    }
    await this.set(p("recipe.servingSize"), info.servingSize);
    await this.set(p("recipe.totalSteps"), (_a = info.totalSteps) != null ? _a : st.totalStepIndex);
    await this.set(p("recipe.stepText"), info.text);
    await this.set(p("recipe.stepName"), info.name);
  }
}
if (require.main !== module) {
  module.exports = (options) => new MonsieurCuisine(options);
} else {
  (() => new MonsieurCuisine())();
}
//# sourceMappingURL=main.js.map
