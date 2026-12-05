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
var auth_exports = {};
__export(auth_exports, {
  ACCOUNTS: () => ACCOUNTS,
  API_BASE: () => API_BASE,
  CLIENT_ID: () => CLIENT_ID,
  KEY_ID: () => KEY_ID,
  McAuthError: () => McAuthError,
  McNetworkError: () => McNetworkError,
  REDIRECT_URI: () => REDIRECT_URI,
  SCOPE: () => SCOPE,
  USER_AGENT: () => USER_AGENT,
  appLogin: () => appLogin,
  authorizeUrl: () => authorizeUrl,
  exchangeCode: () => exchangeCode,
  jwtExpiry: () => jwtExpiry,
  newPkce: () => newPkce,
  parseAppLoginResponse: () => parseAppLoginResponse,
  parseRedirect: () => parseRedirect,
  pkceChallenge: () => pkceChallenge,
  refreshJwt: () => refreshJwt,
  refreshLidl: () => refreshLidl,
  serverPublicKey: () => serverPublicKey,
  userIdOf: () => userIdOf
});
module.exports = __toCommonJS(auth_exports);
var import_node_crypto = require("node:crypto");
var import_crypto = require("./crypto");
const API_BASE = "https://mc-api.tecpal.com";
const ACCOUNTS = "https://accounts.lidl.com";
const CLIENT_ID = "monsieurcuisineappcompanionclient";
const REDIRECT_URI = "lidl-com.monsieur-cuisine.Companion://login/prod";
const SCOPE = "openid profile offline_access";
const KEY_ID = "351756051523999";
const USER_AGENT = "iobroker.monsieur-cuisine (unofficial)";
const TIMEOUT_MS = 3e4;
class McAuthError extends Error {
  constructor(message, status, permanent = true) {
    super(message);
    this.status = status;
    this.permanent = permanent;
    this.name = "McAuthError";
  }
}
class McNetworkError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
    this.name = "McNetworkError";
  }
}
function b64url(buf) {
  return buf.toString("base64url");
}
function newPkce() {
  const verifier = b64url((0, import_node_crypto.randomBytes)(32));
  const challenge = b64url((0, import_node_crypto.createHash)("sha256").update(verifier).digest());
  return { verifier, challenge, state: b64url((0, import_node_crypto.randomBytes)(32)), nonce: b64url((0, import_node_crypto.randomBytes)(32)) };
}
function pkceChallenge(verifier) {
  return b64url((0, import_node_crypto.createHash)("sha256").update(verifier).digest());
}
function authorizeUrl(pkce, country = "DE", language = "de-DE", forceLogin = false) {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: SCOPE,
    code_challenge: pkce.challenge,
    code_challenge_method: "S256",
    state: pkce.state,
    nonce: pkce.nonce,
    CountryCode: country,
    Language: language
  });
  if (forceLogin) {
    q.set("prompt", "login");
  }
  return `${ACCOUNTS}/connect/authorize?${q.toString()}`;
}
function parseRedirect(input) {
  const text = (input || "").trim();
  if (!text) {
    throw new McAuthError("Redirect address is empty");
  }
  const match = /[?&#]?code=([^&\s"'<>]+)/.exec(text);
  if (!match) {
    throw new McAuthError('No "code" found in the redirect address');
  }
  const stateMatch = /[?&#]state=([^&\s"'<>]+)/.exec(text);
  const dec = (v) => {
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };
  return { code: dec(match[1]), state: stateMatch ? dec(stateMatch[1]) : void 0 };
}
async function readJson(resp) {
  const text = await resp.text();
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    return { _raw: text.slice(0, 200) };
  }
}
async function doFetch(fetchFn, url, init) {
  const headers = new Headers(init.headers);
  if (!headers.has("user-agent")) {
    headers.set("user-agent", USER_AGENT);
  }
  try {
    return await fetchFn(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new McNetworkError(`Request to ${new URL(url).pathname} failed: ${err.message}`);
  }
}
function describeError(body) {
  if (!body || typeof body !== "object") {
    return "";
  }
  const parts = [body.error, body.error_description, body.code, body.message].filter((v) => typeof v === "string" || typeof v === "number").map(String);
  return parts.join(" ").slice(0, 200);
}
function tokenFailure(what, status, body) {
  const msg = `${what} failed: HTTP ${status} ${describeError(body)}`.trim();
  if (status >= 400 && status < 500) {
    return new McAuthError(msg, status);
  }
  return new McNetworkError(msg, status);
}
async function postToken(fetchFn, form, what) {
  const resp = await doFetch(fetchFn, `${API_BASE}/sso/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(form).toString()
  });
  const body = await readJson(resp);
  if (resp.status !== 200 || typeof (body == null ? void 0 : body.access_token) !== "string") {
    throw tokenFailure(what, resp.status, body);
  }
  return body;
}
function exchangeCode(fetchFn, code, verifier) {
  return postToken(
    fetchFn,
    {
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
      client_id: CLIENT_ID
    },
    "Code exchange"
  );
}
function refreshLidl(fetchFn, refreshToken) {
  return postToken(
    fetchFn,
    { grant_type: "refresh_token", refresh_token: refreshToken, client_id: CLIENT_ID },
    "Lidl token refresh"
  );
}
async function serverPublicKey(fetchFn) {
  var _a;
  const resp = await doFetch(fetchFn, `${API_BASE}/api/v1/authkey/server/request-public-key`, {
    method: "GET",
    headers: { accept: "application/json" }
  });
  const body = await readJson(resp);
  const key = (_a = body == null ? void 0 : body.data) == null ? void 0 : _a.serverPublicKey;
  if (resp.status !== 200 || typeof key !== "string" || !key) {
    throw new McNetworkError(`No serverPublicKey received (HTTP ${resp.status})`, resp.status);
  }
  return key;
}
async function appLogin(fetchFn, accessToken, idToken, companionAppId) {
  const publicKey = await serverPublicKey(fetchFn);
  const clear = JSON.stringify({ accessToken, idToken, clientId: CLIENT_ID, companionAppId });
  const enc = (0, import_crypto.encryptLoginPayload)(Buffer.from(clear, "utf8"), publicKey);
  const resp = await doFetch(fetchFn, `${API_BASE}/api/v2/users/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "x-app-aes": enc.xAppAes,
      "x-key-id": KEY_ID,
      "x-encrypt-method": "AES",
      "x-request-id": (0, import_node_crypto.randomUUID)(),
      "device-type": "iOS",
      appminorversion: "14204",
      "accept-language": "de-DE"
    },
    body: JSON.stringify({ payload: enc.payload, iv: enc.iv })
  });
  const body = await readJson(resp);
  return parseAppLoginResponse(resp.status, body, enc.key);
}
function parseAppLoginResponse(status, body, key) {
  const inner = body && typeof body === "object" && body.data && typeof body.data === "object" ? body.data : body;
  if (!inner || typeof inner.payload !== "string" || typeof inner.iv !== "string") {
    const msg = `App login failed: HTTP ${status} ${describeError(body)}`.trim();
    throw status >= 500 ? new McNetworkError(msg, status) : new McAuthError(msg, status);
  }
  let clear;
  try {
    clear = JSON.parse((0, import_crypto.decryptLoginResponse)(inner.payload, inner.iv, key).toString("utf8"));
  } catch (err) {
    throw new McAuthError(`App login answer could not be decrypted: ${err.message}`, status);
  }
  const data = clear && typeof clear === "object" && clear.data && typeof clear.data === "object" ? clear.data : clear;
  if (!data || typeof data.accessToken !== "string" || !data.accessToken) {
    throw new McAuthError(`Login answer without accessToken: ${describeError(clear)}`.trim(), status);
  }
  return { jwt: data.accessToken, user: data.user || {} };
}
async function refreshJwt(fetchFn, jwt) {
  var _a, _b;
  const resp = await doFetch(fetchFn, `${API_BASE}/api/v1/token/refresh`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${jwt}`,
      "content-type": "application/json",
      accept: "application/json",
      "x-request-id": (0, import_node_crypto.randomUUID)()
    },
    body: JSON.stringify({ jwt })
  });
  const body = await readJson(resp);
  const next = (_b = body == null ? void 0 : body.jwt) != null ? _b : (_a = body == null ? void 0 : body.data) == null ? void 0 : _a.jwt;
  if (resp.status !== 200 || typeof next !== "string" || !next) {
    throw tokenFailure("JWT refresh", resp.status, body);
  }
  return next;
}
function userIdOf(user) {
  for (const v of [user == null ? void 0 : user.id, user == null ? void 0 : user.userId]) {
    if (typeof v === "number" && Number.isInteger(v) && v > 0) {
      return String(v);
    }
    if (typeof v === "string" && /^[1-9]\d{0,18}$/.test(v.trim())) {
      return v.trim();
    }
  }
  return void 0;
}
function jwtExpiry(jwt) {
  const part = jwt.split(".")[1];
  if (!part) {
    return void 0;
  }
  try {
    const claims = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return typeof claims.exp === "number" ? claims.exp * 1e3 : void 0;
  } catch {
    return void 0;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  ACCOUNTS,
  API_BASE,
  CLIENT_ID,
  KEY_ID,
  McAuthError,
  McNetworkError,
  REDIRECT_URI,
  SCOPE,
  USER_AGENT,
  appLogin,
  authorizeUrl,
  exchangeCode,
  jwtExpiry,
  newPkce,
  parseAppLoginResponse,
  parseRedirect,
  pkceChallenge,
  refreshJwt,
  refreshLidl,
  serverPublicKey,
  userIdOf
});
//# sourceMappingURL=auth.js.map
