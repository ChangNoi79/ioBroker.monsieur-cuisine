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
        private readonly sleep: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms)),
        private readonly now: () => number = Date.now,
    ) {}

    /** Cached recipe or undefined. */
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
        const recipe = await this.request(id, true);
        // keep memory small: only the latest few recipes
        if (this.cache.size >= 5) {
            this.cache.delete(this.cache.keys().next().value!);
        }
        this.cache.set(id, recipe);
        return recipe;
    }

    private async throttle(): Promise<void> {
        const turn = this.queue.then(async () => {
            const wait = MIN_INTERVAL_MS - (this.now() - this.lastCall);
            if (wait > 0) {
                await this.sleep(wait);
            }
            this.lastCall = this.now();
        });
        this.queue = turn.catch(() => undefined);
        return turn;
    }

    private async request(id: number, retryAuth: boolean): Promise<Recipe> {
        await this.throttle();
        const jwt = await this.getJwt(!retryAuth);
        let resp: Response;
        try {
            resp = await this.fetchFn(`${API_BASE}/api/v2/recipes/${encodeURIComponent(String(id))}`, {
                method: 'GET',
                headers: {
                    authorization: `Bearer ${jwt}`,
                    'accept-language': this.language,
                    accept: 'application/json',
                    'x-request-id': randomUUID(),
                    'user-agent': USER_AGENT,
                },
                signal: AbortSignal.timeout(30_000),
            });
        } catch (err) {
            throw new McNetworkError(`Recipe ${id}: ${(err as Error).message}`);
        }
        if (resp.status === 401 && retryAuth) {
            return this.request(id, false);
        }
        let body: any;
        try {
            body = await resp.json();
        } catch {
            body = undefined;
        }
        if (resp.status === 401 || resp.status === 403) {
            throw new McAuthError(`Recipe ${id}: HTTP ${resp.status}`, resp.status);
        }
        const recipe = body?.data?.recipe ?? body?.recipe;
        if (resp.status !== 200 || !recipe || typeof recipe !== 'object') {
            throw new McNetworkError(`Recipe ${id}: HTTP ${resp.status} ${body?.message ?? ''}`.trim(), resp.status);
        }
        return recipe as Recipe;
    }
}
