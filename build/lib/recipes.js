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
var recipes_exports = {};
__export(recipes_exports, {
  RecipeClient: () => RecipeClient
});
module.exports = __toCommonJS(recipes_exports);
var import_node_crypto = require("node:crypto");
var import_auth = require("./auth");
const MIN_INTERVAL_MS = 1e3;
class RecipeClient {
  constructor(fetchFn, getJwt, language = "de-DE", sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now) {
    this.fetchFn = fetchFn;
    this.getJwt = getJwt;
    this.language = language;
    this.sleep = sleep;
    this.now = now;
  }
  lastCall = 0;
  queue = Promise.resolve();
  cache = /* @__PURE__ */ new Map();
  loading = /* @__PURE__ */ new Map();
  /** Cached recipe or undefined. */
  cached(id) {
    return this.cache.get(id);
  }
  /**
   * Loads a recipe once; parallel calls for the same id share one request.
   *
   * @param id recipe id
   */
  get(id) {
    const hit = this.cache.get(id);
    if (hit) {
      return Promise.resolve(hit);
    }
    let p = this.loading.get(id);
    if (!p) {
      p = this.load(id).finally(() => this.loading.delete(id));
      this.loading.set(id, p);
    }
    return p;
  }
  async load(id) {
    const recipe = await this.request(id, true);
    if (this.cache.size >= 5) {
      this.cache.delete(this.cache.keys().next().value);
    }
    this.cache.set(id, recipe);
    return recipe;
  }
  async throttle() {
    const turn = this.queue.then(async () => {
      const wait = MIN_INTERVAL_MS - (this.now() - this.lastCall);
      if (wait > 0) {
        await this.sleep(wait);
      }
      this.lastCall = this.now();
    });
    this.queue = turn.catch(() => void 0);
    return turn;
  }
  async request(id, retryAuth) {
    var _a, _b, _c;
    await this.throttle();
    const jwt = await this.getJwt(!retryAuth);
    let resp;
    try {
      resp = await this.fetchFn(`${import_auth.API_BASE}/api/v2/recipes/${encodeURIComponent(String(id))}`, {
        method: "GET",
        headers: {
          authorization: `Bearer ${jwt}`,
          "accept-language": this.language,
          accept: "application/json",
          "x-request-id": (0, import_node_crypto.randomUUID)(),
          "user-agent": import_auth.USER_AGENT
        },
        signal: AbortSignal.timeout(3e4)
      });
    } catch (err) {
      throw new import_auth.McNetworkError(`Recipe ${id}: ${err.message}`);
    }
    if (resp.status === 401 && retryAuth) {
      return this.request(id, false);
    }
    let body;
    try {
      body = await resp.json();
    } catch {
      body = void 0;
    }
    if (resp.status === 401 || resp.status === 403) {
      throw new import_auth.McAuthError(`Recipe ${id}: HTTP ${resp.status}`, resp.status);
    }
    const recipe = (_b = (_a = body == null ? void 0 : body.data) == null ? void 0 : _a.recipe) != null ? _b : body == null ? void 0 : body.recipe;
    if (resp.status !== 200 || !recipe || typeof recipe !== "object") {
      throw new import_auth.McNetworkError(`Recipe ${id}: HTTP ${resp.status} ${(_c = body == null ? void 0 : body.message) != null ? _c : ""}`.trim(), resp.status);
    }
    return recipe;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  RecipeClient
});
//# sourceMappingURL=recipes.js.map
