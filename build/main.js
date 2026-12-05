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
var import_status = require("./lib/status");
var import_states = require("./lib/states");
var import_steps = require("./lib/steps");
const LIVE_MODEL = "MC3.0";
const PENDING_LOGIN_MAX_AGE_MS = 30 * 6e4;
const SESSION_FILE = "session.json";
class MonsieurCuisine extends utils.Adapter {
  stored = { session: (0, import_session.newSessionData)() };
  session;
  live;
  recipes;
  lastStatus;
  lastState = "";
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
    this.recipes = new import_recipes.RecipeClient(fetchFn, (force) => this.session.getJwt(force), this.config.language || "de-DE");
    this.live = new import_live.LiveConnection({
      open: import_grpc.openGrpcStream,
      getJwt: (force) => this.session.getJwt(force),
      userId: () => {
        var _a2;
        return (_a2 = this.session) == null ? void 0 : _a2.userId;
      },
      companionAppId: () => this.session.companionAppId,
      onStatus: (st) => this.handleMessage(st),
      onConnection: (c) => void this.setStateChangedAsync("info.connection", c, true),
      onLoginRequired: (err) => void this.loginRequired(err),
      log: this.log
    });
    if (this.session.hasCredentials()) {
      await this.setStateChangedAsync("info.loginRequired", false, true);
      this.live.start();
    } else {
      await this.setStateChangedAsync("info.loginRequired", true, true);
      this.log.info(
        this.german ? "Noch nicht angemeldet. Bitte in den Adapter-Einstellungen bei Lidl anmelden." : "Not logged in yet. Please log in with Lidl in the adapter settings."
      );
    }
  }
  onUnload(callback) {
    var _a;
    try {
      (_a = this.live) == null ? void 0 : _a.stop();
      void this.setState("info.connection", false, true);
    } finally {
      callback();
    }
  }
  // --- states --------------------------------------------------------------------
  async createStates() {
    for (const def of import_states.STATE_DEFS) {
      if (def.id.startsWith("debug") && !this.config.debugFrames) {
        continue;
      }
      await this.extendObjectAsync(def.id, {
        type: def.type,
        common: def.common,
        native: {}
      });
    }
    if (!this.config.debugFrames) {
      await this.delObjectAsync("debug", { recursive: true }).catch(() => void 0);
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
    this.log.warn(
      this.german ? `Neue Lidl-Anmeldung n\xF6tig (${err.message}). Bitte in den Adapter-Einstellungen neu anmelden.` : `New Lidl login required (${err.message}). Please log in again in the adapter settings.`
    );
    await this.setStateChangedAsync("info.loginRequired", true, true);
    await this.setStateChangedAsync("info.connection", false, true);
  }
  async onMessage(obj) {
    var _a, _b, _c;
    if (!(obj == null ? void 0 : obj.command)) {
      return;
    }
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
        reply({ result: await this.finishLogin(redirect) });
      } else if (obj.command === "previewRecipe") {
        reply({ result: (0, import_ownRecipe.previewRecipe)(this.recipeFromMessage(obj.message)) });
      } else if (obj.command === "createRecipe") {
        const msg = (_b = obj.message) != null ? _b : {};
        const res = await this.uploadRecipe(this.recipeFromMessage(obj.message), msg.recipeId);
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
        reply(await this.diagnosisCommand(obj.command));
      } else if (obj.command === "listRecipes") {
        reply({ result: await this.recipes.listOwnRecipes() });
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
  async diagnosisCommand(command) {
    var _a, _b;
    const de = this.german;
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
      await this.writeFileAsync(this.namespace, `diagnose/${name}`, JSON.stringify(res, null, 1));
      this.log.info(`Diagnosis saved: ${name} (${res.frames.length} messages)`);
      const url = `/adapter/monsieur-cuisine/diagnose.html?f=${encodeURIComponent(name)}`;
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
   */
  async uploadRecipe(recipe, recipeId) {
    const payload = (0, import_ownRecipe.buildRecipePayload)(recipe, this.config.language || "de-DE");
    const res = recipeId !== void 0 ? await this.recipes.updateOwnRecipe(Number(recipeId), payload) : await this.recipes.createOwnRecipe(payload);
    this.log.info(
      `Own recipe ${recipeId !== void 0 ? "updated" : "created"}: id ${res.id}, status ${res.status}`
    );
    const text = this.german ? res.status === "draft" ? `Rezept als Entwurf angelegt (ID ${res.id}). Damit es am Ger\xE4t erscheint: auf der Monsieur-Cuisine-Website ein Bild hochladen und auf \u201Eprivat\u201C stellen.` : `Rezept gespeichert (ID ${res.id}, Status ${res.status}).` : res.status === "draft" ? `Recipe created as draft (id ${res.id}). To show it on the appliance, add a picture on the Monsieur Cuisine website and set it to "private".` : `Recipe saved (id ${res.id}, status ${res.status}).`;
    return { ...res, text };
  }
  async finishLogin(redirect) {
    var _a, _b;
    const pending = this.stored.pendingLogin;
    if (!pending || Date.now() - pending.created > PENDING_LOGIN_MAX_AGE_MS) {
      throw new Error(
        this.german ? "Kein g\xFCltiger Anmeldelink offen. Bitte zuerst \u201ELidl-Anmeldelink erzeugen\u201C klicken." : 'No valid login link pending. Please click "Create Lidl login link" first.'
      );
    }
    const { code, state } = (0, import_auth.parseRedirect)(redirect);
    if (state && state !== pending.state) {
      throw new import_auth.McAuthError(
        this.german ? "Die Adresse geh\xF6rt zu einem \xE4lteren Anmeldelink. Bitte den neuesten Link verwenden." : "The address belongs to an older login link. Please use the latest link."
      );
    }
    if (this.loginBusy) {
      throw new Error(this.german ? "Anmeldung l\xE4uft bereits" : "Login already running");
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
    return this.german ? "Angemeldet. Der Adapter verbindet sich jetzt." : "Logged in. The adapter is connecting now.";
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
      );
    }
    if ((_a = this.diag) == null ? void 0 : _a.active) {
      this.diag.record(msg, (0, import_status.decodeStatus)(msg.hexCommand || void 0, msg.extraInfo || void 0));
    }
    void this.applyMessage(msg).catch((err) => this.log.warn(`Could not update states: ${err.message}`));
  }
  async applyMessage(msg) {
    var _a, _b, _c, _d;
    const online = (0, import_grpc.isConnected)(msg);
    await this.set("device.online", online);
    if (msg.deviceModel) {
      await this.set("device.model", msg.deviceModel);
    }
    if (msg.deviceCustomName) {
      await this.set("device.name", msg.deviceCustomName);
    }
    await this.set("status.lastUpdate", Date.now());
    const model = msg.deviceModel || "";
    if (model && !model.includes(LIVE_MODEL)) {
      if (!this.foreignModels.has(model)) {
        this.foreignModels.add(model);
        this.log.info(
          `Model ${model} is not decoded (only ${LIVE_MODEL}). Enable debug log to record raw frames.`
        );
      }
      return;
    }
    if (!msg.extraInfo && !msg.hexCommand) {
      if (!online) {
        await this.set("status.running", false);
      }
      return;
    }
    const st = (0, import_status.decodeStatus)(msg.hexCommand || void 0, msg.extraInfo || void 0);
    if (st.problems.length) {
      this.log.debug(`Decoding notes: ${st.problems.join("; ")}`);
    }
    this.lastStatus = st;
    const state = (_a = st.commandType) != null ? _a : "";
    await this.set("status.state", state);
    await this.set("status.running", online && import_status.RUNNING_STATES.has(state));
    if (state && state !== this.lastState) {
      if (import_status.DONE_STATES.has(state)) {
        await this.set("status.finished", true);
      } else if (import_status.RUNNING_STATES.has(state) || state === "prepare") {
        await this.set("status.finished", false);
      }
      if (state === "step_done") {
        await this.set("status.stepFinished", true);
      } else if (import_status.RUNNING_STATES.has(state) || state === "prepare" || import_status.DONE_STATES.has(state)) {
        await this.set("status.stepFinished", false);
      }
      this.lastState = state;
    }
    await this.set("status.mode", (_b = st.deviceMode) != null ? _b : st.cookMode);
    await this.set("status.targetTemperature", st.targetTemp);
    await this.set("status.speed", st.speed);
    await this.set("status.direction", st.direction);
    await this.set("status.remainingTime", st.remainingSeconds);
    await this.set("status.remainingTimeText", (0, import_status.formatDuration)(st.remainingSeconds));
    await this.set("status.elapsedTime", st.elapsedSeconds);
    await this.set("status.totalTime", st.totalSeconds);
    await this.set("status.countdown", st.isCountdown);
    await this.set("status.preheat", st.isPreheat);
    await this.set("status.scaleActive", (_c = st.scaleActive) != null ? _c : st.cookMode === "scale" || st.deviceMode === "scale");
    await this.set("status.turbo", (_d = st.turboActive) != null ? _d : st.cookMode === "turbo");
    await this.set("recipe.id", st.recipeId);
    await this.set("recipe.name", st.recipeName);
    await this.set("recipe.image", st.recipeImage);
    await this.set("recipe.step", st.stepIndex);
    await this.applyRecipe(st);
    if (st.recipeId !== void 0 && !this.recipes.cached(st.recipeId)) {
      const id = st.recipeId;
      this.recipes.get(id).then(
        () => {
          var _a2;
          this.log.debug(`Recipe ${id} loaded`);
          if (((_a2 = this.lastStatus) == null ? void 0 : _a2.recipeId) === id) {
            void this.applyRecipe(this.lastStatus);
          }
        },
        (err) => this.log.debug(`Recipe ${id} could not be loaded: ${err.message}`)
      );
    }
  }
  async applyRecipe(st) {
    var _a;
    const recipe = st.recipeId !== void 0 ? this.recipes.cached(st.recipeId) : void 0;
    const info = (0, import_steps.stepInfo)(recipe, st.servingSizeId, st.stepIndex);
    if (!recipe && st.recipeId !== void 0) {
      await this.set("recipe.totalSteps", st.totalStepIndex);
      return;
    }
    await this.set("recipe.servingSize", info.servingSize);
    await this.set("recipe.totalSteps", (_a = info.totalSteps) != null ? _a : st.totalStepIndex);
    await this.set("recipe.stepText", info.text);
    await this.set("recipe.stepName", info.name);
  }
}
if (require.main !== module) {
  module.exports = (options) => new MonsieurCuisine(options);
} else {
  (() => new MonsieurCuisine())();
}
//# sourceMappingURL=main.js.map
