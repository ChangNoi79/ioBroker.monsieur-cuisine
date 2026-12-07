/**
 * Loads recipes (for the step texts) – each recipe id only once, at most 1 request per second.
 *
 * Endpoint from ha-monsieur-cuisine (mcbridge/client.py get_recipe), MIT License,
 * Copyright (c) 2026 MrVain74. Must be api/v2 – v1 has no steps.
 */
import { randomUUID } from 'node:crypto';
import { API_BASE, type FetchFn, McAuthError, McNetworkError, USER_AGENT } from './auth';
import type { Recipe } from './steps';

const MIN_INTERVAL_MS = 1000;

export class RecipeClient {
    private lastCall = 0;
    private queue: Promise<unknown> = Promise.resolve();
    private readonly cache = new Map<number, Recipe>();
    private readonly loading = new Map<number, Promise<Recipe>>();

    constructor(
        private readonly fetchFn: FetchFn,
        private readonly getJwt: (force?: boolean) => Promise<string>,
        private readonly language = 'de-DE',
        /** wait between retries; the adapter passes `ms => adapter.delay(ms)` */
        private readonly sleep: (ms: number) => Promise<void>,
        private readonly now: () => number = Date.now,
    ) {}

    /**
     * Cached recipe or undefined.
     *
     * @param id recipe id
     */
    cached(id: number): Recipe | undefined {
        return this.cache.get(id);
    }

    /**
     * Loads a recipe once; parallel calls for the same id share one request.
     *
     * @param id recipe id
     */
    get(id: number): Promise<Recipe> {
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

    private async load(id: number): Promise<Recipe> {
        const recipe = await this.request(id);
        // keep memory small: only the latest few recipes
        if (this.cache.size >= 5) {
            this.cache.delete(this.cache.keys().next().value!);
        }
        this.cache.set(id, recipe);
        return recipe;
    }

    private async throttle(): Promise<void> {
        const turn = this.queue.then(async () => {
            const pauseMs = MIN_INTERVAL_MS - (this.now() - this.lastCall);
            if (pauseMs > 0) {
                await this.sleep(pauseMs);
            }
            this.lastCall = this.now();
        });
        this.queue = turn.catch(() => undefined);
        return turn;
    }

    private async request(id: number): Promise<Recipe> {
        let recipe: unknown;
        try {
            const data = await this.call('GET', `api/v2/recipes/${encodeURIComponent(String(id))}`, `Recipe ${id}`);
            recipe = data?.recipe;
        } catch (err) {
            // own recipes ("private-publish") are not public: HTTP 409 "Recipe is not published"
            if (!(err instanceof McNetworkError) || err.status !== 409) {
                throw err;
            }
            recipe = await this.getOwnRecipe(id);
        }
        if (!recipe || typeof recipe !== 'object') {
            throw new McNetworkError(`Recipe ${id}: no recipe in answer`);
        }
        return recipe;
    }

    /**
     * Creates an own recipe (draft) in the account; returns id and status.
     *
     * @param payload body from buildRecipePayload
     */
    async createOwnRecipe(payload: Record<string, unknown>): Promise<{
        id: number;
        status: string;
    }> {
        const data = await this.call('POST', 'api/v3/auth/user/recipes/', 'Create recipe', payload);
        const r = data?.recipe ?? data;
        if (!r || typeof r !== 'object' || r.id === undefined) {
            throw new McNetworkError('Create recipe: no recipe id in answer');
        }
        return { id: r.id, status: String(r.status ?? '') };
    }

    /**
     * Updates an own recipe; ids of serving size and first ingredient group are taken over
     * from the stored recipe so the server does not duplicate them.
     *
     * @param id recipe id
     * @param payload body from buildRecipePayload
     */
    async updateOwnRecipe(
        id: number,
        payload: Record<string, any>,
    ): Promise<{
        id: number;
        status: string;
    }> {
        const path = `api/v3/auth/user/recipes/${encodeURIComponent(String(id))}`;
        const stored = await this.call('GET', path, `Recipe ${id}`);
        const existing = stored?.recipe ?? stored;
        const body = structuredClone(payload);
        const ss = existing?.servingSizes?.[0];
        if (ss && body.servingSizes?.[0]) {
            body.servingSizes[0].id = ss.id ?? null;
            const gid = ss.ingredientGroups?.[0]?.id ?? null;
            const g0 = body.servingSizes[0].ingredientGroups?.[0];
            if (g0) {
                g0.id = gid;
                for (const i of g0.ingredients) {
                    i.ingredientGroupId = gid;
                }
            }
        }
        // keep status (e.g. private) and image of the existing recipe
        if (existing?.status) {
            body.status = existing.status;
        }
        // images: read format {landscapeMedia: {id, isAiGenerated}} → write format of the website editor
        for (const key of ['detailsImage', 'thumbnail']) {
            const img = existing?.[key];
            if (img && typeof img === 'object') {
                body[key] = {
                    portraitMediaId: img.portraitMedia?.id ?? null,
                    landscapeMediaId: img.landscapeMedia?.id ?? null,
                    portraitIsAiGenerated: !!img.portraitMedia?.isAiGenerated,
                    landscapeIsAiGenerated: !!img.landscapeMedia?.isAiGenerated,
                };
            }
        }
        // categories are set on the website (needed for "private"): keep them unless given
        if (!body.categoryIds?.length && Array.isArray(existing?.categories)) {
            body.categoryIds = existing.categories.map((c: any) => c?.id).filter((x: unknown) => x !== undefined);
        }
        const data = await this.call('PUT', path, `Update recipe ${id}`, body);
        const r = data?.recipe ?? data;
        return { id: r?.id ?? id, status: String(r?.status ?? '') };
    }

    /**
     * Own recipe as stored in the account (write format).
     *
     * @param id recipe id
     */
    async getOwnRecipe(id: number): Promise<Recipe> {
        const data = await this.call(
            'GET',
            `api/v3/auth/user/recipes/${encodeURIComponent(String(id))}`,
            `Recipe ${id}`,
        );
        return data?.recipe ?? data;
    }

    /**
     * Own recipes of the account (id, title, status), newest first.
     *
     * @param size page size
     */
    async listOwnRecipes(size = 50): Promise<
        {
            id: number;
            title: string;
            status: string;
        }[]
    > {
        const q = new URLSearchParams({
            size: String(size),
            page: '1',
            'sortBy[0][field]': 'lastUpdated',
            'sortBy[0][direction]': 'DESC',
            q: '',
        });
        const data = await this.call('GET', `api/v3/auth/user/recipes?${q.toString()}`, 'Own recipes');
        const list: any[] = data?.recipes ?? data?.items ?? data?.data ?? (Array.isArray(data) ? data : []);
        return list
            .filter(r => r && typeof r === 'object')
            .map(r => ({ id: r.id, title: String(r.title ?? r.name ?? ''), status: String(r.status ?? '') }));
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
    private async call(method: string, path: string, what: string, json?: unknown, retryAuth = true): Promise<any> {
        await this.throttle();
        const jwt = await this.getJwt(!retryAuth);
        let resp: Response;
        try {
            resp = await this.fetchFn(`${API_BASE}/${path}`, {
                method,
                headers: {
                    authorization: `Bearer ${jwt}`,
                    'accept-language': this.language,
                    accept: 'application/json',
                    ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
                    'x-request-id': randomUUID(),
                    'user-agent': USER_AGENT,
                },
                body: json !== undefined ? JSON.stringify(json) : undefined,
                signal: AbortSignal.timeout(30_000),
            });
        } catch (err) {
            throw new McNetworkError(`${what}: ${(err as Error).message}`);
        }
        if (resp.status === 401 && retryAuth) {
            return this.call(method, path, what, json, false);
        }
        let body: any;
        try {
            body = await resp.json();
        } catch {
            body = undefined;
        }
        if (resp.status === 401 || resp.status === 403) {
            throw new McAuthError(`${what}: HTTP ${resp.status}`, resp.status);
        }
        const code = body && typeof body === 'object' ? body.code : undefined;
        if (resp.status < 200 || resp.status >= 300 || (code !== undefined && code !== 0 && code !== null)) {
            const details =
                body?.data && typeof body.data === 'object' ? ` ${JSON.stringify(body.data).slice(0, 300)}` : '';
            throw new McNetworkError(
                `${what}: HTTP ${resp.status} ${body?.message ?? ''}${details}`.trim(),
                resp.status,
            );
        }
        return body && typeof body === 'object' && 'data' in body ? body.data : body;
    }
}
