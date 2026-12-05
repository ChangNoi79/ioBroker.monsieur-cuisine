import { expect } from 'chai';
import { constants, createCipheriv, generateKeyPairSync, privateDecrypt, randomBytes } from 'node:crypto';
import {
    API_BASE,
    CLIENT_ID,
    McAuthError,
    McNetworkError,
    REDIRECT_URI,
    type FetchFn,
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
    userIdOf,
} from './auth';
import { decryptLoginResponse, encryptLoginPayload } from './crypto';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicKeyB64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

/**
 * Node 20+ blocks PKCS1 v1.5 in privateDecrypt by default; allowed explicitly for this test only.
 *
 * @param b64
 */
function rsaDecrypt(b64: string): Buffer {
    try {
        return privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(b64, 'base64'));
    } catch {
        // fallback via --security-revert is not available in tests; decrypt raw and strip padding
        const raw = privateDecrypt({ key: privateKey, padding: constants.RSA_NO_PADDING }, Buffer.from(b64, 'base64'));
        // PKCS1 v1.5 type 2: 00 02 <non-zero padding> 00 <data>
        expect(raw[0]).to.equal(0);
        expect(raw[1]).to.equal(2);
        const sep = raw.indexOf(0, 2);
        return raw.subarray(sep + 1);
    }
}

function aesEncrypt(plain: string, key: Buffer, iv: Buffer): string {
    const c = createCipheriv('aes-256-cbc', key, iv);
    return Buffer.concat([c.update(plain, 'utf8'), c.final()]).toString('base64');
}

interface Call {
    url: string;
    init: RequestInit;
}

function fakeFetch(handler: (url: string, init: RequestInit) => { status: number; body: unknown }): {
    fetch: FetchFn;
    calls: Call[];
} {
    const calls: Call[] = [];
    const fetch: FetchFn = (url, init) => {
        calls.push({ url, init: init || {} });
        const r = handler(url, init || {});
        return Promise.resolve(
            new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status }),
        );
    };
    return { fetch, calls };
}

describe('crypto', () => {
    it('encrypts a payload that decrypts back (AES + RSA round trip)', () => {
        const enc = encryptLoginPayload(Buffer.from('{"hello":"wörld"}'), publicKeyB64);
        expect(enc.key).to.have.length(32);
        expect(Buffer.from(enc.iv, 'base64')).to.have.length(16);
        const key = rsaDecrypt(enc.xAppAes);
        expect(key.equals(enc.key)).to.equal(true);
        expect(decryptLoginResponse(enc.payload, enc.iv, key).toString()).to.equal('{"hello":"wörld"}');
    });

    it('uses a fresh key and IV each time', () => {
        const a = encryptLoginPayload(Buffer.from('x'), publicKeyB64);
        const b = encryptLoginPayload(Buffer.from('x'), publicKeyB64);
        expect(a.key.equals(b.key)).to.equal(false);
        expect(a.iv).to.not.equal(b.iv);
    });

    it('rejects a wrong key', () => {
        const enc = encryptLoginPayload(Buffer.from('secret data here'), publicKeyB64);
        expect(() => decryptLoginResponse(enc.payload, enc.iv, randomBytes(32))).to.throw();
    });
});

describe('PKCE and authorize URL', () => {
    it('builds an S256 challenge from the verifier', () => {
        const p = newPkce();
        expect(p.verifier).to.match(/^[A-Za-z0-9_-]{43}$/);
        expect(p.challenge).to.equal(pkceChallenge(p.verifier));
        // RFC 7636 appendix B
        expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).to.equal(
            'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
        );
    });

    it('contains all required parameters', () => {
        const p = newPkce();
        const u = new URL(authorizeUrl(p));
        expect(u.origin + u.pathname).to.equal('https://accounts.lidl.com/connect/authorize');
        const q = u.searchParams;
        expect(q.has('prompt')).to.equal(false);
        expect(new URL(authorizeUrl(p, 'DE', 'de-DE', true)).searchParams.get('prompt')).to.equal('login');
        expect(q.get('response_type')).to.equal('code');
        expect(q.get('client_id')).to.equal(CLIENT_ID);
        expect(q.get('redirect_uri')).to.equal(REDIRECT_URI);
        expect(q.get('scope')).to.equal('openid profile offline_access');
        expect(q.get('code_challenge')).to.equal(p.challenge);
        expect(q.get('code_challenge_method')).to.equal('S256');
        expect(q.get('state')).to.equal(p.state);
        expect(q.get('nonce')).to.equal(p.nonce);
        expect(q.get('CountryCode')).to.equal('DE');
        expect(q.get('Language')).to.equal('de-DE');
        expect(q.has('response_mode')).to.equal(false);
    });
});

describe('parseRedirect', () => {
    it('reads code and state from the full redirect address', () => {
        const r = parseRedirect(
            'lidl-com.monsieur-cuisine.Companion://login/prod?code=ABC%2D123&scope=openid&state=xyz',
        );
        expect(r).to.deep.equal({ code: 'ABC-123', state: 'xyz' });
    });

    it('finds the address inside a copied error message', () => {
        const r = parseRedirect(
            "Failed to launch 'lidl-com.monsieur-cuisine.Companion://login/prod?code=C0DE&state=S' because the scheme does not have a registered handler.",
        );
        expect(r).to.deep.equal({ code: 'C0DE', state: 'S' });
    });

    it('rejects input without code', () => {
        expect(() => parseRedirect('')).to.throw(McAuthError);
        expect(() => parseRedirect('https://example.com/?state=1')).to.throw(McAuthError);
    });
});

describe('token endpoints', () => {
    it('exchanges the code with the right form', async () => {
        const { fetch, calls } = fakeFetch(() => ({
            status: 200,
            body: { access_token: 'a', id_token: 'i', refresh_token: 'r' },
        }));
        const t = await exchangeCode(fetch, 'CODE', 'VERIFIER');
        expect(t.refresh_token).to.equal('r');
        expect(calls[0].url).to.equal(`${API_BASE}/sso/token`);
        const form = new URLSearchParams(calls[0].init.body as string);
        expect(Object.fromEntries(form)).to.deep.equal({
            grant_type: 'authorization_code',
            code: 'CODE',
            code_verifier: 'VERIFIER',
            redirect_uri: REDIRECT_URI,
            client_id: CLIENT_ID,
        });
    });

    it('classifies 4xx as auth error and 5xx as network error, without echoing tokens', async () => {
        const bad = fakeFetch(() => ({ status: 400, body: { error: 'invalid_grant', refresh_token: 'LEAK' } }));
        const err = await refreshLidl(bad.fetch, 'OLD').catch(e => e);
        expect(err).to.be.instanceOf(McAuthError);
        expect(err.message).to.contain('invalid_grant');
        expect(err.message).to.not.contain('LEAK');
        expect(err.message).to.not.contain('OLD');

        const down = fakeFetch(() => ({ status: 503, body: 'Service Unavailable' }));
        expect(await refreshLidl(down.fetch, 'OLD').catch(e => e)).to.be.instanceOf(McNetworkError);
    });

    it('turns fetch exceptions into network errors', async () => {
        const fetch: FetchFn = () => Promise.reject(new Error('ECONNRESET'));
        expect(await refreshJwt(fetch, 'J').catch(e => e)).to.be.instanceOf(McNetworkError);
    });

    it('refreshes the JWT from jwt or data.jwt', async () => {
        const a = fakeFetch(() => ({ status: 200, body: { jwt: 'NEW1' } }));
        expect(await refreshJwt(a.fetch, 'OLD')).to.equal('NEW1');
        const headers = new Headers(a.calls[0].init.headers);
        expect(headers.get('authorization')).to.equal('Bearer OLD');
        expect(JSON.parse(a.calls[0].init.body as string)).to.deep.equal({ jwt: 'OLD' });
        const b = fakeFetch(() => ({ status: 200, body: { code: 0, data: { jwt: 'NEW2' } } }));
        expect(await refreshJwt(b.fetch, 'OLD')).to.equal('NEW2');
        const c = fakeFetch(() => ({ status: 401, body: { code: 401, message: 'expired' } }));
        expect(await refreshJwt(c.fetch, 'OLD').catch(e => e)).to.be.instanceOf(McAuthError);
    });
});

describe('app login', () => {
    it('sends an encrypted body and decrypts the answer', async () => {
        let seenKey: Buffer | undefined;
        const { fetch, calls } = fakeFetch((url, init) => {
            if (url.endsWith('/request-public-key')) {
                return { status: 200, body: { code: 0, data: { serverPublicKey: publicKeyB64 } } };
            }
            const h = new Headers(init.headers);
            expect(h.get('x-key-id')).to.equal('351756051523999');
            expect(h.get('x-encrypt-method')).to.equal('AES');
            expect(h.get('device-type')).to.equal('iOS');
            seenKey = rsaDecrypt(h.get('x-app-aes')!);
            const req = JSON.parse(init.body as string);
            const clear = JSON.parse(decryptLoginResponse(req.payload, req.iv, seenKey).toString());
            expect(clear).to.deep.equal({
                accessToken: 'LA',
                idToken: 'LI',
                clientId: CLIENT_ID,
                companionAppId: 'APP-ID',
            });
            const iv = randomBytes(16);
            const answer = JSON.stringify({ code: 0, data: { accessToken: 'THE-JWT', user: { id: 4711 } } });
            return {
                status: 200,
                body: { code: 0, data: { payload: aesEncrypt(answer, seenKey, iv), iv: iv.toString('base64') } },
            };
        });
        const s = await appLogin(fetch, 'LA', 'LI', 'APP-ID');
        expect(s.jwt).to.equal('THE-JWT');
        expect(userIdOf(s.user)).to.equal('4711');
        expect(calls.map(c => new URL(c.url).pathname)).to.deep.equal([
            '/api/v1/authkey/server/request-public-key',
            '/api/v2/users/login',
        ]);
    });

    it('rejects answers without payload or accessToken', () => {
        const key = randomBytes(32);
        expect(() => parseAppLoginResponse(400, { code: 1001, message: 'bad' }, key)).to.throw(McAuthError);
        expect(() => parseAppLoginResponse(502, {}, key)).to.throw(McNetworkError);
        const iv = randomBytes(16);
        const body = {
            data: { payload: aesEncrypt('{"code":5,"message":"nope"}', key, iv), iv: iv.toString('base64') },
        };
        expect(() => parseAppLoginResponse(200, body, key)).to.throw(McAuthError, /nope/);
    });
});

describe('helpers', () => {
    it('reads the user id safely', () => {
        expect(userIdOf({ id: 12 })).to.equal('12');
        expect(userIdOf({ id: '9007199254740993' })).to.equal('9007199254740993');
        expect(userIdOf({ id: 'abc' })).to.equal(undefined);
        expect(userIdOf({})).to.equal(undefined);
    });

    it('reads the JWT expiry', () => {
        const payload = Buffer.from(JSON.stringify({ exp: 1800000000 })).toString('base64url');
        expect(jwtExpiry(`h.${payload}.s`)).to.equal(1800000000000);
        expect(jwtExpiry('not-a-jwt')).to.equal(undefined);
    });
});
