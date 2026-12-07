"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var live_exports = {};
__export(live_exports, {
  LIVE_RETRY_MAX_MS: () => LIVE_RETRY_MAX_MS,
  LIVE_RETRY_START_MS: () => LIVE_RETRY_START_MS,
  LIVE_STABLE_MS: () => LIVE_STABLE_MS,
  LIVE_WATCHDOG_MS: () => LIVE_WATCHDOG_MS,
  LiveConnection: () => LiveConnection
});
module.exports = __toCommonJS(live_exports);
var import_session = require("./session");
const LIVE_WATCHDOG_MS = 15 * 6e4;
const LIVE_RETRY_START_MS = 5e3;
const LIVE_RETRY_MAX_MS = 3e5;
const LIVE_STABLE_MS = 6e4;
class LiveConnection {
  constructor(o) {
    this.o = o;
    var _a, _b, _c;
    this.watchdogMs = (_a = o.watchdogMs) != null ? _a : LIVE_WATCHDOG_MS;
    this.retryStartMs = (_b = o.retryStartMs) != null ? _b : LIVE_RETRY_START_MS;
    this.retryMaxMs = (_c = o.retryMaxMs) != null ? _c : LIVE_RETRY_MAX_MS;
    this.delay = this.retryStartMs;
  }
  stream;
  retryTimer;
  watchdog;
  running = false;
  first = true;
  delay;
  generation = 0;
  watchdogMs;
  retryStartMs;
  retryMaxMs;
  errorsInRow = 0;
  connectedAt;
  get isRunning() {
    return this.running;
  }
  start() {
    if (this.running) {
      return;
    }
    this.running = true;
    this.first = true;
    this.delay = this.retryStartMs;
    void this.connect().catch((err) => this.o.log.warn(`Live: ${err.message}`));
  }
  stop() {
    var _a;
    this.running = false;
    this.generation++;
    this.clearTimers();
    (_a = this.stream) == null ? void 0 : _a.cancel();
    this.stream = void 0;
    this.o.onConnection(false);
  }
  clearTimers() {
    if (this.retryTimer) {
      this.o.timers.stop(this.retryTimer);
      this.retryTimer = void 0;
    }
    if (this.watchdog) {
      this.o.timers.stop(this.watchdog);
      this.watchdog = void 0;
    }
  }
  armWatchdog(gen) {
    if (this.watchdog) {
      this.o.timers.stop(this.watchdog);
    }
    this.watchdog = this.o.timers.start(() => {
      var _a;
      if (gen !== this.generation) {
        return;
      }
      this.o.log.debug(
        `Live: no message for ${Math.round(this.watchdogMs / 6e4)} min \u2192 reconnect with fresh token`
      );
      (_a = this.stream) == null ? void 0 : _a.cancel();
      this.ended(gen, true);
    }, this.watchdogMs);
  }
  async connect() {
    const gen = ++this.generation;
    let jwt;
    try {
      jwt = await this.o.getJwt(!this.first);
    } catch (err) {
      if (gen !== this.generation || !this.running) {
        return;
      }
      if (err instanceof import_session.LoginRequiredError) {
        this.running = false;
        this.o.onConnection(false);
        this.o.onLoginRequired(err);
        return;
      }
      this.o.log.debug(`Live: token not available: ${err.message}`);
      this.ended(gen, false, err);
      return;
    }
    if (gen !== this.generation || !this.running) {
      return;
    }
    const userId = this.o.userId();
    if (!userId) {
      this.running = false;
      this.o.onLoginRequired(new import_session.LoginRequiredError("No user id stored, please log in again"));
      return;
    }
    this.first = false;
    this.o.log.debug("Live: connecting");
    this.connectedAt = Date.now();
    this.armWatchdog(gen);
    try {
      this.stream = this.o.open(
        jwt,
        userId,
        this.o.companionAppId(),
        {
          onData: (status) => {
            if (gen !== this.generation) {
              return;
            }
            this.armWatchdog(gen);
            this.errorsInRow = 0;
            this.o.onConnection(true);
            this.o.onStatus(status);
          },
          onOpen: () => {
            if (gen === this.generation) {
              this.o.onConnection(true);
            }
          },
          onEnd: (err) => {
            if (gen !== this.generation) {
              return;
            }
            this.ended(gen, !err, err);
          }
        },
        this.o.timers
      );
    } catch (err) {
      this.ended(gen, false, err);
    }
  }
  ended(gen, clean, err) {
    var _a;
    if (gen !== this.generation) {
      return;
    }
    this.generation++;
    this.clearTimers();
    this.stream = void 0;
    this.o.onConnection(false);
    if (!this.running) {
      return;
    }
    if (this.connectedAt && Date.now() - this.connectedAt >= LIVE_STABLE_MS) {
      this.delay = this.retryStartMs;
    }
    this.connectedAt = void 0;
    const retryMs = this.delay;
    if (clean) {
      this.o.log.debug(`Live: stream ended, reconnecting in ${Math.round(retryMs / 1e3)} s`);
    } else {
      this.errorsInRow++;
      const msg = `Live: stream error (${(_a = err == null ? void 0 : err.message) != null ? _a : "unknown"}), retry in ${Math.round(retryMs / 1e3)} s`;
      if (this.errorsInRow >= 3) {
        this.o.log.warn(msg);
      } else {
        this.o.log.debug(msg);
      }
    }
    this.delay = Math.min(this.delay * 2, this.retryMaxMs);
    this.retryTimer = this.o.timers.start(() => {
      this.retryTimer = void 0;
      if (this.running) {
        void this.connect().catch((err2) => this.o.log.warn(`Live: ${err2.message}`));
      }
    }, retryMs);
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LIVE_RETRY_MAX_MS,
  LIVE_RETRY_START_MS,
  LIVE_STABLE_MS,
  LIVE_WATCHDOG_MS,
  LiveConnection
});
//# sourceMappingURL=live.js.map
