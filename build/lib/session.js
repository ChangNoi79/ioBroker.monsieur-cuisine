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
var session_exports = {};
__export(session_exports, {
  LoginRequiredError: () => LoginRequiredError,
  Session: () => Session,
  newSessionData: () => newSessionData
});
module.exports = __toCommonJS(session_exports);
var import_node_crypto = require("node:crypto");
var import_auth = require("./auth");
class LoginRequiredError extends Error {
  constructor(message) {
    super(message);
    this.name = "LoginRequiredError";
  }
}
const EXPIRY_MARGIN_MS = 5 * 6e4;
function newSessionData() {
  return { companionAppId: (0, import_node_crypto.randomUUID)() };
}
class Session {
  constructor(fetchFn, data, save, log, now = Date.now) {
    this.fetchFn = fetchFn;
    this.data = data;
    this.save = save;
    this.log = log;
    this.now = now;
  }
  pending;
  get companionAppId() {
    return this.data.companionAppId;
  }
  get userId() {
    return this.data.userId;
  }
  /** Something is stored that might give us a session without a new login. */
  hasCredentials() {
    return !!(this.data.userId && (this.data.jwt || this.data.lidlRefreshToken));
  }
  /**
   * Steps 2+3 after the browser login.
   *
   * @param code authorization code from the redirect
   * @param verifier PKCE verifier of the login link
   */
  async loginWithCode(code, verifier) {
    const tokens = await (0, import_auth.exchangeCode)(this.fetchFn, code, verifier);
    if (tokens.refresh_token) {
      this.data = { ...this.data, lidlRefreshToken: tokens.refresh_token };
      await this.save(this.data);
    }
    const app = await (0, import_auth.appLogin)(this.fetchFn, tokens.access_token, tokens.id_token, this.data.companionAppId);
    const userId = (0, import_auth.userIdOf)(app.user);
    if (!userId) {
      throw new import_auth.McAuthError("Login answer contains no user id");
    }
    this.data = { ...this.data, jwt: app.jwt, userId };
    await this.save(this.data);
    this.log.info("Login successful");
  }
  /**
   * A valid JWT. Renews it when it is (about to be) expired or when `force` is set.
   * Throws LoginRequiredError if a new browser login is needed; network errors pass through.
   *
   * @param force renew even if the stored JWT looks valid
   */
  getJwt(force = false) {
    if (!force && this.data.jwt) {
      const exp = (0, import_auth.jwtExpiry)(this.data.jwt);
      if (exp === void 0 || exp - this.now() > EXPIRY_MARGIN_MS) {
        return Promise.resolve(this.data.jwt);
      }
    }
    if (!this.pending) {
      this.pending = this.renew().finally(() => this.pending = void 0);
    }
    return this.pending;
  }
  async renew() {
    if (this.data.jwt) {
      try {
        const jwt = await (0, import_auth.refreshJwt)(this.fetchFn, this.data.jwt);
        this.data = { ...this.data, jwt };
        await this.save(this.data);
        this.log.debug("JWT renewed");
        return jwt;
      } catch (err) {
        if (!(err instanceof import_auth.McAuthError)) {
          throw err;
        }
        this.log.debug(`JWT refresh rejected (${err.message}), trying Lidl refresh token`);
      }
    }
    if (!this.data.lidlRefreshToken) {
      throw new LoginRequiredError("No valid session stored, please log in again");
    }
    let tokens;
    try {
      tokens = await (0, import_auth.refreshLidl)(this.fetchFn, this.data.lidlRefreshToken);
    } catch (err) {
      if (err instanceof import_auth.McAuthError) {
        this.data = { ...this.data, lidlRefreshToken: void 0, jwt: void 0 };
        await this.save(this.data);
        throw new LoginRequiredError(`Lidl session expired (${err.message}), please log in again`);
      }
      throw err;
    }
    this.data = { ...this.data, lidlRefreshToken: tokens.refresh_token || this.data.lidlRefreshToken };
    await this.save(this.data);
    try {
      const app = await (0, import_auth.appLogin)(this.fetchFn, tokens.access_token, tokens.id_token, this.data.companionAppId);
      this.data = { ...this.data, jwt: app.jwt, userId: (0, import_auth.userIdOf)(app.user) || this.data.userId };
    } catch (err) {
      if (err instanceof import_auth.McAuthError) {
        throw new LoginRequiredError(`App login failed (${err.message}), please log in again`);
      }
      throw err;
    }
    await this.save(this.data);
    this.log.info("Session renewed via Lidl refresh token");
    return this.data.jwt;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  LoginRequiredError,
  Session,
  newSessionData
});
//# sourceMappingURL=session.js.map
