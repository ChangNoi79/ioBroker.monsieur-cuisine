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
  /**
   * Cached recipe or undefined.
   *
   * @param id recipe id
   */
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
    const recipe = await this.request(id);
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
  async request(id) {
    let recipe;
    try {
      const data = await this.call("GET", `api/v2/recipes/${encodeURIComponent(String(id))}`, `Recipe ${id}`);
      recipe = data == null ? void 0 : data.recipe;
    } catch (err) {
      if (!(err instanceof import_auth.McNetworkError) || err.status !== 409) {
        throw err;
      }
      recipe = await this.getOwnRecipe(id);
    }
    if (!recipe || typeof recipe !== "object") {
      throw new import_auth.McNetworkError(`Recipe ${id}: no recipe in answer`);
    }
    return recipe;
  }
  /**
   * Creates an own recipe (draft) in the account; returns id and status.
   *
   * @param payload body from buildRecipePayload
   */
  async createOwnRecipe(payload) {
    var _a, _b;
    const data = await this.call("POST", "api/v3/auth/user/recipes/", "Create recipe", payload);
    const r = (_a = data == null ? void 0 : data.recipe) != null ? _a : data;
    if (!r || typeof r !== "object" || r.id === void 0) {
      throw new import_auth.McNetworkError("Create recipe: no recipe id in answer");
    }
    return { id: r.id, status: String((_b = r.status) != null ? _b : "") };
  }
  /**
   * Updates an own recipe; ids of serving size and first ingredient group are taken over
   * from the stored recipe so the server does not duplicate them.
   *
   * @param id recipe id
   * @param payload body from buildRecipePayload
   */
  async updateOwnRecipe(id, payload) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i, _j, _k, _l, _m, _n, _o, _p, _q, _r;
    const path = `api/v3/auth/user/recipes/${encodeURIComponent(String(id))}`;
    const stored = await this.call("GET", path, `Recipe ${id}`);
    const existing = (_a = stored == null ? void 0 : stored.recipe) != null ? _a : stored;
    const body = structuredClone(payload);
    const ss = (_b = existing == null ? void 0 : existing.servingSizes) == null ? void 0 : _b[0];
    if (ss && ((_c = body.servingSizes) == null ? void 0 : _c[0])) {
      body.servingSizes[0].id = (_d = ss.id) != null ? _d : null;
      const gid = (_g = (_f = (_e = ss.ingredientGroups) == null ? void 0 : _e[0]) == null ? void 0 : _f.id) != null ? _g : null;
      const g0 = (_h = body.servingSizes[0].ingredientGroups) == null ? void 0 : _h[0];
      if (g0) {
        g0.id = gid;
        for (const i of g0.ingredients) {
          i.ingredientGroupId = gid;
        }
      }
    }
    if (existing == null ? void 0 : existing.status) {
      body.status = existing.status;
    }
    for (const key of ["detailsImage", "thumbnail"]) {
      const img = existing == null ? void 0 : existing[key];
      if (img && typeof img === "object") {
        body[key] = {
          portraitMediaId: (_j = (_i = img.portraitMedia) == null ? void 0 : _i.id) != null ? _j : null,
          landscapeMediaId: (_l = (_k = img.landscapeMedia) == null ? void 0 : _k.id) != null ? _l : null,
          portraitIsAiGenerated: !!((_m = img.portraitMedia) == null ? void 0 : _m.isAiGenerated),
          landscapeIsAiGenerated: !!((_n = img.landscapeMedia) == null ? void 0 : _n.isAiGenerated)
        };
      }
    }
    if (!((_o = body.categoryIds) == null ? void 0 : _o.length) && Array.isArray(existing == null ? void 0 : existing.categories)) {
      body.categoryIds = existing.categories.map((c) => c == null ? void 0 : c.id).filter((x) => x !== void 0);
    }
    const data = await this.call("PUT", path, `Update recipe ${id}`, body);
    const r = (_p = data == null ? void 0 : data.recipe) != null ? _p : data;
    return { id: (_q = r == null ? void 0 : r.id) != null ? _q : id, status: String((_r = r == null ? void 0 : r.status) != null ? _r : "") };
  }
  /**
   * Own recipe as stored in the account (write format).
   *
   * @param id recipe id
   */
  async getOwnRecipe(id) {
    var _a;
    const data = await this.call(
      "GET",
      `api/v3/auth/user/recipes/${encodeURIComponent(String(id))}`,
      `Recipe ${id}`
    );
    return (_a = data == null ? void 0 : data.recipe) != null ? _a : data;
  }
  /**
   * Own recipes of the account (id, title, status), newest first.
   *
   * @param size page size
   */
  async listOwnRecipes(size = 50) {
    var _a, _b, _c;
    const q = new URLSearchParams({
      size: String(size),
      page: "1",
      "sortBy[0][field]": "lastUpdated",
      "sortBy[0][direction]": "DESC",
      q: ""
    });
    const data = await this.call("GET", `api/v3/auth/user/recipes?${q.toString()}`, "Own recipes");
    const list = (_c = (_b = (_a = data == null ? void 0 : data.recipes) != null ? _a : data == null ? void 0 : data.items) != null ? _b : data == null ? void 0 : data.data) != null ? _c : Array.isArray(data) ? data : [];
    return list.filter((r) => r && typeof r === "object").map((r) => {
      var _a2, _b2, _c2;
      return { id: r.id, title: String((_b2 = (_a2 = r.title) != null ? _a2 : r.name) != null ? _b2 : ""), status: String((_c2 = r.status) != null ? _c2 : "") };
    });
  }
  /**
   * Throttled API call with one retry on 401; returns `data` of the answer. Never logs tokens.
   *
   * @param method HTTP method
   * @param path path below API_BASE
   * @param what short description for error messages
   * @param json request body
   * @param retryAuth retry once with a forced fresh token
   */
  async call(method, path, what, json, retryAuth = true) {
    var _a;
    await this.throttle();
    const jwt = await this.getJwt(!retryAuth);
    let resp;
    try {
      resp = await this.fetchFn(`${import_auth.API_BASE}/${path}`, {
        method,
        headers: {
          authorization: `Bearer ${jwt}`,
          "accept-language": this.language,
          accept: "application/json",
          ...json !== void 0 ? { "content-type": "application/json" } : {},
          "x-request-id": (0, import_node_crypto.randomUUID)(),
          "user-agent": import_auth.USER_AGENT
        },
        body: json !== void 0 ? JSON.stringify(json) : void 0,
        signal: AbortSignal.timeout(3e4)
      });
    } catch (err) {
      throw new import_auth.McNetworkError(`${what}: ${err.message}`);
    }
    if (resp.status === 401 && retryAuth) {
      return this.call(method, path, what, json, false);
    }
    let body;
    try {
      body = await resp.json();
    } catch {
      body = void 0;
    }
    if (resp.status === 401 || resp.status === 403) {
      throw new import_auth.McAuthError(`${what}: HTTP ${resp.status}`, resp.status);
    }
    const code = body && typeof body === "object" ? body.code : void 0;
    if (resp.status < 200 || resp.status >= 300 || code !== void 0 && code !== 0 && code !== null) {
      const details = (body == null ? void 0 : body.data) && typeof body.data === "object" ? ` ${JSON.stringify(body.data).slice(0, 300)}` : "";
      throw new import_auth.McNetworkError(
        `${what}: HTTP ${resp.status} ${(_a = body == null ? void 0 : body.message) != null ? _a : ""}${details}`.trim(),
        resp.status
      );
    }
    return body && typeof body === "object" && "data" in body ? body.data : body;
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  RecipeClient
});
//# sourceMappingURL=recipes.js.map
