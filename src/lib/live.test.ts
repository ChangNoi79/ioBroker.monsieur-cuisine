import { expect } from 'chai';
import * as sinon from 'sinon';
import { McAuthError, McNetworkError, type FetchFn } from './auth';
import { emptyDeviceStatus, type StreamHandlers } from './grpc';
import { LiveConnection } from './live';
import { RecipeClient } from './recipes';
import { LoginRequiredError, Session, type SessionData } from './session';

const quiet = { debug: (): void => {}, info: (): void => {}, warn: (): void => {} };

function jwtWithExp(expSec: number): string {
    return `h.${Buffer.from(JSON.stringify({ exp: expSec })).toString('base64url')}.s`;
}

function respond(status: number, body: unknown): Promise<Response> {
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
}

describe('Session', () => {
    const now = 1_800_000_000_000;

    function make(data: SessionData, fetchFn: FetchFn): { s: Session; saved: SessionData[] } {
        const saved: SessionData[] = [];
        const s = new Session(
            fetchFn,
            data,
            d => {
                saved.push({ ...d });
                return Promise.resolve();
            },
            quiet,
            () => now,
        );
        return { s, saved };
    }

    it('returns a still valid JWT without network', async () => {
        const jwt = jwtWithExp(now / 1000 + 3600);
        const { s } = make({ companionAppId: 'A', jwt, userId: '1' }, () => {
            throw new Error('no network expected');
        });
        expect(await s.getJwt()).to.equal(jwt);
    });

    it('renews an expiring JWT and stores it', async () => {
        const { s, saved } = make({ companionAppId: 'A', jwt: jwtWithExp(now / 1000 + 60), userId: '1' }, url => {
            expect(url).to.contain('/api/v1/token/refresh');
            return respond(200, { data: { jwt: 'NEW' } });
        });
        expect(await s.getJwt()).to.equal('NEW');
        expect(saved.at(-1)?.jwt).to.equal('NEW');
    });

    it('falls back to the Lidl refresh token and stores the rotated token before the app login', async () => {
        const calls: string[] = [];
        const { s, saved } = make({ companionAppId: 'A', jwt: 'OLD', lidlRefreshToken: 'R1', userId: '1' }, url => {
            const path = new URL(url).pathname;
            calls.push(path);
            if (path === '/api/v1/token/refresh') {
                return respond(401, { code: 401 });
            }
            if (path === '/sso/token') {
                return respond(200, { access_token: 'a', id_token: 'i', refresh_token: 'R2' });
            }
            // public key request fails → network error after the refresh token was rotated
            return respond(503, {});
        });
        const err = await s.getJwt(true).catch(e => e);
        expect(err).to.be.instanceOf(McNetworkError);
        expect(calls).to.deep.equal([
            '/api/v1/token/refresh',
            '/sso/token',
            '/api/v1/authkey/server/request-public-key',
        ]);
        expect(saved.at(-1)?.lidlRefreshToken).to.equal('R2');
    });

    it('asks for a new login when the Lidl refresh token is rejected', async () => {
        const { s, saved } = make({ companionAppId: 'A', jwt: 'OLD', lidlRefreshToken: 'R1', userId: '1' }, url =>
            new URL(url).pathname === '/sso/token' ? respond(400, { error: 'invalid_grant' }) : respond(401, {}),
        );
        expect(await s.getJwt(true).catch(e => e)).to.be.instanceOf(LoginRequiredError);
        expect(saved.at(-1)?.lidlRefreshToken).to.equal(undefined);
    });

    it('keeps the tokens on network errors', async () => {
        const { s, saved } = make({ companionAppId: 'A', jwt: 'OLD', lidlRefreshToken: 'R1', userId: '1' }, () =>
            Promise.reject(new Error('ENETUNREACH')),
        );
        expect(await s.getJwt(true).catch(e => e)).to.be.instanceOf(McNetworkError);
        expect(saved).to.deep.equal([]);
    });

    it('without anything stored a login is required', async () => {
        const { s } = make({ companionAppId: 'A' }, () => respond(500, {}));
        expect(s.hasCredentials()).to.equal(false);
        expect(await s.getJwt().catch(e => e)).to.be.instanceOf(LoginRequiredError);
    });

    it('runs only one renewal at a time', async () => {
        let n = 0;
        const { s } = make({ companionAppId: 'A', jwt: 'OLD', userId: '1' }, () => {
            n++;
            return respond(200, { jwt: 'NEW' });
        });
        const [a, b] = await Promise.all([s.getJwt(true), s.getJwt(true)]);
        expect([a, b, n]).to.deep.equal(['NEW', 'NEW', 1]);
    });
});

describe('LiveConnection', () => {
    let clock: sinon.SinonFakeTimers;
    beforeEach(() => (clock = sinon.useFakeTimers()));
    afterEach(() => clock.restore());

    function setup(getJwt: (force: boolean) => Promise<string> = () => Promise.resolve('JWT')): {
        live: LiveConnection;
        opens: { jwt: string; h: StreamHandlers; cancelled: boolean }[];
        forced: boolean[];
        conn: boolean[];
        loginRequired: Error[];
        statuses: number;
    } {
        const opens: { jwt: string; h: StreamHandlers; cancelled: boolean }[] = [];
        const forced: boolean[] = [];
        const conn: boolean[] = [];
        const loginRequired: Error[] = [];
        const ctx = { statuses: 0 };
        const live = new LiveConnection({
            open: (jwt, _u, _a, h) => {
                const entry = { jwt, h, cancelled: false };
                opens.push(entry);
                return { cancel: () => (entry.cancelled = true) };
            },
            getJwt: f => {
                forced.push(f);
                return getJwt(f);
            },
            userId: () => '42',
            companionAppId: () => 'APP',
            onStatus: () => ctx.statuses++,
            onConnection: c => conn.push(c),
            onLoginRequired: e => loginRequired.push(e),
            log: quiet,
            // like adapter.setTimeout; looked up at call time so sinon's fake clock is used
            timers: {
                start: (cb, ms) => setTimeout(cb, ms),
                stop: h => clearTimeout(h as NodeJS.Timeout),
            },
        });
        return {
            live,
            opens,
            forced,
            conn,
            loginRequired,
            get statuses() {
                return ctx.statuses;
            },
        };
    }

    it('connects, forwards messages and forces a fresh JWT on reconnect', async () => {
        const t = setup();
        t.live.start();
        await clock.tickAsync(0);
        expect(t.opens).to.have.length(1);
        t.opens[0].h.onData(emptyDeviceStatus());
        expect(t.statuses).to.equal(1);
        expect(t.conn.at(-1)).to.equal(true);
        t.opens[0].h.onEnd();
        expect(t.conn.at(-1)).to.equal(false);
        await clock.tickAsync(4_999);
        expect(t.opens).to.have.length(1);
        await clock.tickAsync(1);
        expect(t.opens).to.have.length(2);
        expect(t.forced).to.deep.equal([false, true]);
        t.live.stop();
    });

    it('backs off on errors: 5, 10, 20 s … max 300 s, and resets after a stable minute', async () => {
        const t = setup();
        t.live.start();
        await clock.tickAsync(0);
        const waits: number[] = [];
        for (let i = 0; i < 8; i++) {
            const before = t.opens.length;
            t.opens.at(-1)!.h.onEnd(new Error('boom'));
            let waited = 0;
            while (t.opens.length === before) {
                await clock.tickAsync(1000);
                waited += 1000;
            }
            waits.push(waited / 1000);
        }
        expect(waits).to.deep.equal([5, 10, 20, 40, 80, 160, 300, 300]);
        t.opens.at(-1)!.h.onData(emptyDeviceStatus());
        await clock.tickAsync(60_000);
        t.opens.at(-1)!.h.onEnd(new Error('boom'));
        await clock.tickAsync(5000);
        expect(t.opens).to.have.length(10);
        t.live.stop();
    });

    it('backs off when the cloud closes the stream cleanly right after connecting', async () => {
        const t = setup();
        t.live.start();
        await clock.tickAsync(0);
        const waits: number[] = [];
        for (let i = 0; i < 4; i++) {
            const before = t.opens.length;
            t.opens.at(-1)!.h.onData(emptyDeviceStatus());
            t.opens.at(-1)!.h.onEnd();
            let waited = 0;
            while (t.opens.length === before) {
                await clock.tickAsync(1000);
                waited += 1000;
            }
            waits.push(waited / 1000);
        }
        expect(waits).to.deep.equal([5, 10, 20, 40]);
        t.live.stop();
    });

    it('watchdog rebuilds a silent stream after 15 minutes', async () => {
        const t = setup();
        t.live.start();
        await clock.tickAsync(0);
        await clock.tickAsync(14 * 60_000);
        t.opens[0].h.onData(emptyDeviceStatus()); // resets the watchdog
        await clock.tickAsync(14 * 60_000);
        expect(t.opens[0].cancelled).to.equal(false);
        await clock.tickAsync(60_000);
        expect(t.opens[0].cancelled).to.equal(true);
        await clock.tickAsync(5_000);
        expect(t.opens).to.have.length(2);
        // late events of the old stream are ignored
        t.opens[0].h.onEnd(new Error('late'));
        await clock.tickAsync(60_000);
        expect(t.opens).to.have.length(2);
        t.live.stop();
    });

    it('stops and reports when a new login is required', async () => {
        let first = true;
        const t = setup(() => {
            if (first) {
                first = false;
                return Promise.resolve('JWT');
            }
            return Promise.reject(new LoginRequiredError('expired'));
        });
        t.live.start();
        await clock.tickAsync(0);
        t.opens[0].h.onEnd(Object.assign(new Error('unauthenticated'), { code: 16 }));
        await clock.tickAsync(5000);
        expect(t.loginRequired).to.have.length(1);
        expect(t.live.isRunning).to.equal(false);
        await clock.tickAsync(600_000);
        expect(t.opens).to.have.length(1);
    });

    it('retries with backoff when the token cannot be fetched (network)', async () => {
        let fail = true;
        const t = setup(() => (fail ? Promise.reject(new McNetworkError('down')) : Promise.resolve('JWT')));
        t.live.start();
        await clock.tickAsync(0);
        expect(t.opens).to.have.length(0);
        fail = false;
        await clock.tickAsync(5000);
        expect(t.opens).to.have.length(1);
        t.live.stop();
    });

    it('stop cancels the stream and timers', async () => {
        const t = setup();
        t.live.start();
        await clock.tickAsync(0);
        t.live.stop();
        expect(t.opens[0].cancelled).to.equal(true);
        await clock.tickAsync(3_600_000);
        expect(t.opens).to.have.length(1);
    });
});

describe('RecipeClient', () => {
    it('loads each recipe once and retries once with a fresh JWT on 401', async () => {
        const urls: string[] = [];
        const auths: string[] = [];
        let n = 0;
        const fetchFn: FetchFn = (url, init) => {
            urls.push(url);
            auths.push(new Headers(init?.headers).get('authorization') ?? '');
            n++;
            return n === 1 ? respond(401, {}) : respond(200, { code: 0, data: { recipe: { id: 7, name: 'X' } } });
        };
        const jwts = ['J1', 'J2'];
        const forced: boolean[] = [];
        const c = new RecipeClient(
            fetchFn,
            f => {
                forced.push(!!f);
                return Promise.resolve(jwts.shift()!);
            },
            'de-DE',
            () => Promise.resolve(),
        );
        const [a, b] = await Promise.all([c.get(7), c.get(7)]);
        expect(a.name).to.equal('X');
        expect(b).to.equal(a);
        expect(await c.get(7)).to.equal(a);
        expect(urls).to.deep.equal([
            'https://mc-api.tecpal.com/api/v2/recipes/7',
            'https://mc-api.tecpal.com/api/v2/recipes/7',
        ]);
        expect(auths).to.deep.equal(['Bearer J1', 'Bearer J2']);
        expect(forced).to.deep.equal([false, true]);
    });

    it('throttles to one request per second', async () => {
        let t = 0;
        const sleeps: number[] = [];
        const c = new RecipeClient(
            () => respond(200, { data: { recipe: { id: 1 } } }),
            () => Promise.resolve('J'),
            'de-DE',
            ms => {
                sleeps.push(ms);
                t += ms;
                return Promise.resolve();
            },
            () => t,
        );
        t = 5000;
        await Promise.all([c.get(1), c.get(2), c.get(3)]);
        expect(sleeps).to.deep.equal([1000, 1000]);
    });

    it('reports auth and server errors', async () => {
        const c = new RecipeClient(
            () => respond(403, {}),
            () => Promise.resolve('J'),
            'de-DE',
            () => Promise.resolve(),
        );
        expect(await c.get(1).catch(e => e)).to.be.instanceOf(McAuthError);
        const d = new RecipeClient(
            () => respond(500, { message: 'x' }),
            () => Promise.resolve('J'),
            'de-DE',
            () => Promise.resolve(),
        );
        expect(await d.get(1).catch(e => e)).to.be.instanceOf(McNetworkError);
    });
});
