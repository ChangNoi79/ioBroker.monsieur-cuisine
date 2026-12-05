/**
 * Keeps the cloud session alive: JWT refresh, fallback via the Lidl refresh token.
 *
 * Logic ported from ha-monsieur-cuisine (mcbridge/client.py JwtAuth, auth.py), MIT License,
 * Copyright (c) 2026 MrVain74.
 */
import { randomUUID } from 'node:crypto';
import {
    type FetchFn,
    McAuthError,
    appLogin,
    exchangeCode,
    jwtExpiry,
    refreshJwt,
    refreshLidl,
    userIdOf,
} from './auth';

/** Persisted session (stored encrypted by the adapter, never logged). */
export interface SessionData {
    companionAppId: string;
    jwt?: string;
    lidlRefreshToken?: string;
    userId?: string;
}

/** No way to get a valid session without a new browser login. */
export class LoginRequiredError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'LoginRequiredError';
    }
}

export interface SessionLogger {
    debug(msg: string): void;
    info(msg: string): void;
    warn(msg: string): void;
}

/** Renew the JWT if it expires within this time. */
const EXPIRY_MARGIN_MS = 5 * 60_000;

export function newSessionData(): SessionData {
    return { companionAppId: randomUUID() };
}

export class Session {
    private pending?: Promise<string>;

    constructor(
        private readonly fetchFn: FetchFn,
        private data: SessionData,
        private readonly save: (data: SessionData) => Promise<void>,
        private readonly log: SessionLogger,
        private readonly now: () => number = Date.now,
    ) {}

    get companionAppId(): string {
        return this.data.companionAppId;
    }

    get userId(): string | undefined {
        return this.data.userId;
    }

    /** Something is stored that might give us a session without a new login. */
    hasCredentials(): boolean {
        return !!(this.data.userId && (this.data.jwt || this.data.lidlRefreshToken));
    }

    /**
     * Steps 2+3 after the browser login.
     *
     * @param code authorization code from the redirect
     * @param verifier PKCE verifier of the login link
     */
    async loginWithCode(code: string, verifier: string): Promise<void> {
        const tokens = await exchangeCode(this.fetchFn, code, verifier);
        // the Lidl refresh token is the fallback for later – store it at once
        if (tokens.refresh_token) {
            this.data = { ...this.data, lidlRefreshToken: tokens.refresh_token };
            await this.save(this.data);
        }
        const app = await appLogin(this.fetchFn, tokens.access_token, tokens.id_token, this.data.companionAppId);
        const userId = userIdOf(app.user);
        if (!userId) {
            throw new McAuthError('Login answer contains no user id');
        }
        this.data = { ...this.data, jwt: app.jwt, userId };
        await this.save(this.data);
        this.log.info('Login successful');
    }

    /**
     * A valid JWT. Renews it when it is (about to be) expired or when `force` is set.
     * Throws LoginRequiredError if a new browser login is needed; network errors pass through.
     *
     * @param force renew even if the stored JWT looks valid
     */
    getJwt(force = false): Promise<string> {
        if (!force && this.data.jwt) {
            const exp = jwtExpiry(this.data.jwt);
            if (exp === undefined || exp - this.now() > EXPIRY_MARGIN_MS) {
                return Promise.resolve(this.data.jwt);
            }
        }
        // only one renewal at a time
        if (!this.pending) {
            this.pending = this.renew().finally(() => (this.pending = undefined));
        }
        return this.pending;
    }

    private async renew(): Promise<string> {
        if (this.data.jwt) {
            try {
                const jwt = await refreshJwt(this.fetchFn, this.data.jwt);
                this.data = { ...this.data, jwt };
                await this.save(this.data);
                this.log.debug('JWT renewed');
                return jwt;
            } catch (err) {
                if (!(err instanceof McAuthError)) {
                    throw err;
                }
                this.log.debug(`JWT refresh rejected (${err.message}), trying Lidl refresh token`);
            }
        }
        if (!this.data.lidlRefreshToken) {
            throw new LoginRequiredError('No valid session stored, please log in again');
        }
        let tokens;
        try {
            tokens = await refreshLidl(this.fetchFn, this.data.lidlRefreshToken);
        } catch (err) {
            if (err instanceof McAuthError) {
                this.data = { ...this.data, lidlRefreshToken: undefined, jwt: undefined };
                await this.save(this.data);
                throw new LoginRequiredError(`Lidl session expired (${err.message}), please log in again`);
            }
            throw err;
        }
        // the refresh token is rotated – the old one is invalid now: store immediately
        this.data = { ...this.data, lidlRefreshToken: tokens.refresh_token || this.data.lidlRefreshToken };
        await this.save(this.data);
        try {
            const app = await appLogin(this.fetchFn, tokens.access_token, tokens.id_token, this.data.companionAppId);
            this.data = { ...this.data, jwt: app.jwt, userId: userIdOf(app.user) || this.data.userId };
        } catch (err) {
            if (err instanceof McAuthError) {
                throw new LoginRequiredError(`App login failed (${err.message}), please log in again`);
            }
            throw err;
        }
        await this.save(this.data);
        this.log.info('Session renewed via Lidl refresh token');
        return this.data.jwt!;
    }
}
