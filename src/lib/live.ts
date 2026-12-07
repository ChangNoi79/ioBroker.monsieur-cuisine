/**
 * Keeps the gRPC live stream open: reconnect, watchdog, backoff.
 *
 * Logic ported from ha-monsieur-cuisine (coordinator.py McLiveCoordinator), MIT License,
 * Copyright (c) 2026 MrVain74.
 *
 * - The stream ends regularly (JWT expiry, after DONE, device off). A clean end
 *   reconnects after a short pause, errors back off (5 s doubling up to 5 min).
 * - Before every reconnect (not the very first connect) a fresh JWT is forced.
 * - Watchdog: no message for 15 minutes → rebuild with a fresh JWT.
 */
import type { DeviceStatus, OpenStreamFn, StreamHandle } from './grpc';
import { LoginRequiredError } from './session';
import type { Timers } from './timers';

export interface LiveOptions {
    open: OpenStreamFn;
    getJwt: (force: boolean) => Promise<string>;
    userId: () => string | undefined;
    companionAppId: () => string;
    onStatus: (status: DeviceStatus) => void;
    onConnection: (connected: boolean) => void;
    onLoginRequired: (err: Error) => void;
    log: { debug(msg: string): void; info(msg: string): void; warn(msg: string): void };
    /** adapter timers (cleared on unload) */
    timers: Timers;
    watchdogMs?: number;
    retryStartMs?: number;
    retryMaxMs?: number;
}

export const LIVE_WATCHDOG_MS = 15 * 60_000;
export const LIVE_RETRY_START_MS = 5_000;
export const LIVE_RETRY_MAX_MS = 300_000;
/** A connection that lasted at least this long counts as stable, the next wait starts short again. */
export const LIVE_STABLE_MS = 60_000;

export class LiveConnection {
    private stream?: StreamHandle;
    private retryTimer?: unknown;
    private watchdog?: unknown;
    private running = false;
    private first = true;
    private delay: number;
    private generation = 0;
    private readonly watchdogMs: number;
    private readonly retryStartMs: number;
    private readonly retryMaxMs: number;
    private errorsInRow = 0;
    private connectedAt: number | undefined;

    constructor(private readonly o: LiveOptions) {
        this.watchdogMs = o.watchdogMs ?? LIVE_WATCHDOG_MS;
        this.retryStartMs = o.retryStartMs ?? LIVE_RETRY_START_MS;
        this.retryMaxMs = o.retryMaxMs ?? LIVE_RETRY_MAX_MS;
        this.delay = this.retryStartMs;
    }

    get isRunning(): boolean {
        return this.running;
    }

    start(): void {
        if (this.running) {
            return;
        }
        this.running = true;
        this.first = true;
        this.delay = this.retryStartMs;
        void this.connect().catch(err => this.o.log.warn(`Live: ${(err as Error).message}`));
    }

    stop(): void {
        this.running = false;
        this.generation++;
        this.clearTimers();
        this.stream?.cancel();
        this.stream = undefined;
        this.o.onConnection(false);
    }

    private clearTimers(): void {
        if (this.retryTimer) {
            this.o.timers.stop(this.retryTimer);
            this.retryTimer = undefined;
        }
        if (this.watchdog) {
            this.o.timers.stop(this.watchdog);
            this.watchdog = undefined;
        }
    }

    private armWatchdog(gen: number): void {
        if (this.watchdog) {
            this.o.timers.stop(this.watchdog);
        }
        this.watchdog = this.o.timers.start(() => {
            if (gen !== this.generation) {
                return;
            }
            this.o.log.debug(
                `Live: no message for ${Math.round(this.watchdogMs / 60000)} min → reconnect with fresh token`,
            );
            this.stream?.cancel();
            this.ended(gen, true);
        }, this.watchdogMs);
    }

    private async connect(): Promise<void> {
        const gen = ++this.generation;
        let jwt: string;
        try {
            jwt = await this.o.getJwt(!this.first);
        } catch (err) {
            if (gen !== this.generation || !this.running) {
                return;
            }
            if (err instanceof LoginRequiredError) {
                this.running = false;
                this.o.onConnection(false);
                this.o.onLoginRequired(err);
                return;
            }
            this.o.log.debug(`Live: token not available: ${(err as Error).message}`);
            this.ended(gen, false, err as Error);
            return;
        }
        if (gen !== this.generation || !this.running) {
            return;
        }
        const userId = this.o.userId();
        if (!userId) {
            this.running = false;
            this.o.onLoginRequired(new LoginRequiredError('No user id stored, please log in again'));
            return;
        }
        this.first = false;
        this.o.log.debug('Live: connecting');
        this.connectedAt = Date.now();
        this.armWatchdog(gen);
        try {
            this.stream = this.o.open(
                jwt,
                userId,
                this.o.companionAppId(),
                {
                    onData: status => {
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
                    onEnd: err => {
                        if (gen !== this.generation) {
                            return;
                        }
                        this.ended(gen, !err, err);
                    },
                },
                this.o.timers,
            );
        } catch (err) {
            this.ended(gen, false, err as Error);
        }
    }

    private ended(gen: number, clean: boolean, err?: Error): void {
        if (gen !== this.generation) {
            return;
        }
        this.generation++;
        this.clearTimers();
        this.stream = undefined;
        this.o.onConnection(false);
        if (!this.running) {
            return;
        }
        // short connections (clean or not) wait longer and longer, so the cloud is not hammered
        if (this.connectedAt && Date.now() - this.connectedAt >= LIVE_STABLE_MS) {
            this.delay = this.retryStartMs;
        }
        this.connectedAt = undefined;
        const retryMs = this.delay;
        if (clean) {
            this.o.log.debug(`Live: stream ended, reconnecting in ${Math.round(retryMs / 1000)} s`);
        } else {
            this.errorsInRow++;
            const msg = `Live: stream error (${err?.message ?? 'unknown'}), retry in ${Math.round(retryMs / 1000)} s`;
            // a single error is normal (e.g. server closing the connection), repeated ones are worth a warning
            if (this.errorsInRow >= 3) {
                this.o.log.warn(msg);
            } else {
                this.o.log.debug(msg);
            }
        }
        this.delay = Math.min(this.delay * 2, this.retryMaxMs);
        this.retryTimer = this.o.timers.start(() => {
            this.retryTimer = undefined;
            if (this.running) {
                void this.connect().catch(err => this.o.log.warn(`Live: ${(err as Error).message}`));
            }
        }, retryMs);
    }
}
