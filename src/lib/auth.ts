/**
 * Login to the (unofficial) Monsieur Cuisine cloud.
 *
 * Ported from ha-monsieur-cuisine (mcbridge/auth.py), MIT License,
 * Copyright (c) 2026 MrVain74.
 *
 * Flow:
 *  1. Lidl login in the browser by the user (OIDC authorization code + PKCE, with captcha).
 *     NEVER automated. {@link authorizeUrl} builds the link, the user pastes the redirect back.
 *  2. {@link exchangeCode}: POST /sso/token (authorization_code) → Lidl tokens
 *  3. {@link appLogin}: POST /api/v2/users/login (encrypted) → Tecpal JWT + user
 *  4. {@link refreshJwt}: POST /api/v1/token/refresh → new JWT
 *  5. Fallback {@link refreshLidl}: POST /sso/token (refresh_token) → new Lidl tokens, then step 3 again.
 *
 * Error messages never contain tokens.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { decryptLoginResponse, encryptLoginPayload } from './crypto';

export const API_BASE = 'https://mc-api.tecpal.com';
export const ACCOUNTS = 'https://accounts.lidl.com';
export const CLIENT_ID = 'monsieurcuisineappcompanionclient';
export const REDIRECT_URI = 'lidl-com.monsieur-cuisine.Companion://login/prod';
export const SCOPE = 'openid profile offline_access';
export const KEY_ID = '351756051523999';
export const USER_AGENT = 'iobroker.monsieur-cuisine (unofficial)';

/** Minimal fetch signature, injectable for tests. */
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

/** Default request timeout for REST calls */
const TIMEOUT_MS = 30_000;

/**
 * The cloud rejected our credentials (a new login may be required).
 * `permanent` = true means retrying with the same token will not help.
 */
export class McAuthError extends Error {
    constructor(
        message: string,
        public readonly status?: number,
        public readonly permanent = true,
    ) {
        super(message);
        this.name = 'McAuthError';
    }
}

/** Network problem or unexpected server answer – worth retrying later. */
export class McNetworkError extends Error {
    constructor(
        message: string,
        public readonly status?: number,
    ) {
        super(message);
        this.name = 'McNetworkError';
    }
}

export interface PkcePair {
    verifier: string;
    challenge: string;
    state: string;
    nonce: string;
}

export interface LidlTokens {
    access_token: string;
    id_token: string;
    refresh_token?: string;
    expires_in?: number;
}

export interface McUser {
    id?: number | string;
    userId?: number | string;
    [key: string]: unknown;
}

export interface AppSession {
    jwt: string;
    user: McUser;
}

function b64url(buf: Buffer): string {
    return buf.toString('base64url');
}

/** Creates PKCE verifier + S256 challenge plus state and nonce. */
export function newPkce(): PkcePair {
    const verifier = b64url(randomBytes(32));
    const challenge = b64url(createHash('sha256').update(verifier).digest());
    return { verifier, challenge, state: b64url(randomBytes(32)), nonce: b64url(randomBytes(32)) };
}

/**
 * S256 challenge for a verifier (exported for tests).
 *
 * @param verifier
 */
export function pkceChallenge(verifier: string): string {
    return b64url(createHash('sha256').update(verifier).digest());
}

/**
 * Browser link for the Lidl login (the user solves the captcha there).
 * Without `forceLogin` an existing Lidl browser session is reused; `prompt=login`
 * made Lidl's SMS verification loop back to the login page (observed 05.12.2026).
 *
 * @param pkce PKCE pair
 * @param country country code
 * @param language language
 * @param forceLogin add prompt=login
 */
export function authorizeUrl(pkce: PkcePair, country = 'DE', language = 'de-DE', forceLogin = false): string {
    const q = new URLSearchParams({
        response_type: 'code',
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI,
        scope: SCOPE,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        state: pkce.state,
        nonce: pkce.nonce,
        CountryCode: country,
        Language: language,
    });
    if (forceLogin) {
        q.set('prompt', 'login');
    }
    return `${ACCOUNTS}/connect/authorize?${q.toString()}`;
}

/**
 * Extracts `code` and `state` from the redirect address the user pasted.
 * Accepts the full `lidl-com.monsieur-cuisine.Companion://login/prod?code=…&state=…`
 * address, only the query part, or text around it (e.g. a copied error message).
 *
 * @param input
 */
export function parseRedirect(input: string): { code: string; state?: string } {
    const text = (input || '').trim();
    if (!text) {
        throw new McAuthError('Redirect address is empty');
    }
    const match = /[?&#]?code=([^&\s"'<>]+)/.exec(text);
    if (!match) {
        throw new McAuthError('No "code" found in the redirect address');
    }
    const stateMatch = /[?&#]state=([^&\s"'<>]+)/.exec(text);
    const dec = (v: string): string => {
        try {
            return decodeURIComponent(v);
        } catch {
            return v;
        }
    };
    return { code: dec(match[1]), state: stateMatch ? dec(stateMatch[1]) : undefined };
}

async function readJson(resp: Response): Promise<any> {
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

async function doFetch(fetchFn: FetchFn, url: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    if (!headers.has('user-agent')) {
        headers.set('user-agent', USER_AGENT);
    }
    try {
        return await fetchFn(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
        throw new McNetworkError(`Request to ${new URL(url).pathname} failed: ${(err as Error).message}`);
    }
}

/**
 * Safe short description of an error body (never echoes tokens).
 *
 * @param body
 */
function describeError(body: any): string {
    if (!body || typeof body !== 'object') {
        return '';
    }
    const parts = [body.error, body.error_description, body.code, body.message]
        .filter(v => typeof v === 'string' || typeof v === 'number')
        .map(String);
    return parts.join(' ').slice(0, 200);
}

/**
 * Classifies a failed token response: 4xx = auth problem, else network/server problem.
 *
 * @param what
 * @param status
 * @param body
 */
function tokenFailure(what: string, status: number, body: any): Error {
    const msg = `${what} failed: HTTP ${status} ${describeError(body)}`.trim();
    if (status >= 400 && status < 500) {
        return new McAuthError(msg, status);
    }
    return new McNetworkError(msg, status);
}

async function postToken(fetchFn: FetchFn, form: Record<string, string>, what: string): Promise<LidlTokens> {
    const resp = await doFetch(fetchFn, `${API_BASE}/sso/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams(form).toString(),
    });
    const body = await readJson(resp);
    if (resp.status !== 200 || typeof body?.access_token !== 'string') {
        throw tokenFailure(what, resp.status, body);
    }
    return body as LidlTokens;
}

/**
 * Step 2: authorization code → Lidl tokens.
 *
 * @param fetchFn
 * @param code
 * @param verifier
 */
export function exchangeCode(fetchFn: FetchFn, code: string, verifier: string): Promise<LidlTokens> {
    return postToken(
        fetchFn,
        {
            grant_type: 'authorization_code',
            code,
            code_verifier: verifier,
            redirect_uri: REDIRECT_URI,
            client_id: CLIENT_ID,
        },
        'Code exchange',
    );
}

/**
 * Renews the Lidl tokens. The refresh token is rotated and must be stored at once.
 *
 * @param fetchFn
 * @param refreshToken
 */
export function refreshLidl(fetchFn: FetchFn, refreshToken: string): Promise<LidlTokens> {
    return postToken(
        fetchFn,
        { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: CLIENT_ID },
        'Lidl token refresh',
    );
}

/**
 * Fetches the server RSA public key (Base64 DER, no login needed).
 *
 * @param fetchFn
 */
export async function serverPublicKey(fetchFn: FetchFn): Promise<string> {
    const resp = await doFetch(fetchFn, `${API_BASE}/api/v1/authkey/server/request-public-key`, {
        method: 'GET',
        headers: { accept: 'application/json' },
    });
    const body = await readJson(resp);
    const key = body?.data?.serverPublicKey;
    if (resp.status !== 200 || typeof key !== 'string' || !key) {
        throw new McNetworkError(`No serverPublicKey received (HTTP ${resp.status})`, resp.status);
    }
    return key;
}

/**
 * Step 3: encrypted app login → Tecpal session (JWT + user).
 *
 * @param fetchFn
 * @param accessToken
 * @param idToken
 * @param companionAppId
 */
export async function appLogin(
    fetchFn: FetchFn,
    accessToken: string,
    idToken: string,
    companionAppId: string,
): Promise<AppSession> {
    const publicKey = await serverPublicKey(fetchFn);
    const clear = JSON.stringify({ accessToken, idToken, clientId: CLIENT_ID, companionAppId });
    const enc = encryptLoginPayload(Buffer.from(clear, 'utf8'), publicKey);
    const resp = await doFetch(fetchFn, `${API_BASE}/api/v2/users/login`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            accept: 'application/json',
            'x-app-aes': enc.xAppAes,
            'x-key-id': KEY_ID,
            'x-encrypt-method': 'AES',
            'x-request-id': randomUUID(),
            'device-type': 'iOS',
            appminorversion: '14204',
            'accept-language': 'de-DE',
        },
        body: JSON.stringify({ payload: enc.payload, iv: enc.iv }),
    });
    const body = await readJson(resp);
    return parseAppLoginResponse(resp.status, body, enc.key);
}

/**
 * Decrypts and checks the app login answer (separate for tests).
 *
 * @param status
 * @param body
 * @param key
 */
export function parseAppLoginResponse(status: number, body: any, key: Buffer): AppSession {
    const inner = body && typeof body === 'object' && body.data && typeof body.data === 'object' ? body.data : body;
    if (!inner || typeof inner.payload !== 'string' || typeof inner.iv !== 'string') {
        const msg = `App login failed: HTTP ${status} ${describeError(body)}`.trim();
        throw status >= 500 ? new McNetworkError(msg, status) : new McAuthError(msg, status);
    }
    let clear: any;
    try {
        clear = JSON.parse(decryptLoginResponse(inner.payload, inner.iv, key).toString('utf8'));
    } catch (err) {
        throw new McAuthError(`App login answer could not be decrypted: ${(err as Error).message}`, status);
    }
    const data =
        clear && typeof clear === 'object' && clear.data && typeof clear.data === 'object' ? clear.data : clear;
    if (!data || typeof data.accessToken !== 'string' || !data.accessToken) {
        throw new McAuthError(`Login answer without accessToken: ${describeError(clear)}`.trim(), status);
    }
    return { jwt: data.accessToken, user: (data.user as McUser) || {} };
}

/**
 * Step 4: renews the Tecpal JWT (also works after it expired).
 *
 * @param fetchFn
 * @param jwt
 */
export async function refreshJwt(fetchFn: FetchFn, jwt: string): Promise<string> {
    const resp = await doFetch(fetchFn, `${API_BASE}/api/v1/token/refresh`, {
        method: 'POST',
        headers: {
            authorization: `Bearer ${jwt}`,
            'content-type': 'application/json',
            accept: 'application/json',
            'x-request-id': randomUUID(),
        },
        body: JSON.stringify({ jwt }),
    });
    const body = await readJson(resp);
    const next = body?.jwt ?? body?.data?.jwt;
    if (resp.status !== 200 || typeof next !== 'string' || !next) {
        throw tokenFailure('JWT refresh', resp.status, body);
    }
    return next;
}

/**
 * User id for the gRPC stream from the login answer, as decimal string (int64-safe).
 *
 * @param user
 */
export function userIdOf(user: McUser): string | undefined {
    for (const v of [user?.id, user?.userId]) {
        if (typeof v === 'number' && Number.isInteger(v) && v > 0) {
            return String(v);
        }
        if (typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v.trim())) {
            return v.trim();
        }
    }
    return undefined;
}

/**
 * Expiry of a JWT in ms since epoch, or undefined if not readable. Does not verify the signature.
 *
 * @param jwt
 */
export function jwtExpiry(jwt: string): number | undefined {
    const part = jwt.split('.')[1];
    if (!part) {
        return undefined;
    }
    try {
        const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
        return typeof claims.exp === 'number' ? claims.exp * 1000 : undefined;
    } catch {
        return undefined;
    }
}
