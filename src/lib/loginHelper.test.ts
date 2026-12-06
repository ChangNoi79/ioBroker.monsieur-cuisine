import { expect } from 'chai';
import * as vm from 'node:vm';
import { authorizeUrl, newPkce, parseRedirect } from './auth';
import {
    bookmarkletSource,
    bookmarkletUrl,
    mcExtractAuthParams,
    mcFormPostUrl,
    mcParseFormPost,
    mcRedirectAddress,
} from './loginHelper';

const pkce = newPkce();
const authUrl = authorizeUrl(pkce, 'DE', 'de-DE', true);
/** What Lidl shows after redirecting to the login page (prompt is stripped, transaction_id added). */
function loginPageUrl(): string {
    const q = new URL(authUrl).searchParams;
    q.delete('prompt');
    q.set('transaction_id', 'ec721a75-7a4f-4af3-bcc1-76d9fc84415f');
    const ret = `/connect/authorize/callback?${q.toString()}`;
    return `https://accounts.lidl.com/Account/Login?ReturnUrl=${encodeURIComponent(ret)}#login`;
}

const FORM_POST = `<html><head><title>Submit this form</title></head><body>
<form method="post" action="lidl-com.monsieur-cuisine.Companion://login/prod">
<input type="hidden" name="code" value="ABC&#x2B;123&#x2F;x&#x3D;" />
<input type="hidden" name="scope" value="openid profile offline_access" />
<input type='hidden' name='state' value='${pkce.state}' />
<input type="hidden" name="session_state" value="zzz" />
</form><script>window.addEventListener('load', function(){document.forms[0].submit();});</script></body></html>`;

describe('login helper (bookmarklet)', () => {
    it('reads the parameters from the Lidl login page address', () => {
        const p = mcExtractAuthParams(loginPageUrl());
        expect(p).to.include({ state: pkce.state, code_challenge: pkce.challenge, nonce: pkce.nonce });
    });

    it('also from the MFA page (returnUrl in lower case) and the authorize address itself', () => {
        const mfa = loginPageUrl().replace('/Account/Login?ReturnUrl=', '/account/login/mfa/verify?returnUrl=');
        expect(mcExtractAuthParams(mfa)?.state).to.equal(pkce.state);
        expect(mcExtractAuthParams(authUrl)?.state).to.equal(pkce.state);
    });

    it('ignores foreign pages and foreign clients', () => {
        expect(mcExtractAuthParams('https://accounts.lidl.com/')).to.equal(null);
        expect(mcExtractAuthParams(authUrl.replace('monsieurcuisineappcompanionclient', 'other'))).to.equal(null);
        expect(mcExtractAuthParams('kein link')).to.equal(null);
    });

    it('builds the form_post request without prompt', () => {
        const u = new URL(mcFormPostUrl('https://accounts.lidl.com', mcExtractAuthParams(loginPageUrl())!));
        expect(u.pathname).to.equal('/connect/authorize');
        expect(u.searchParams.get('response_mode')).to.equal('form_post');
        expect(u.searchParams.has('prompt')).to.equal(false);
        expect(u.searchParams.has('transaction_id')).to.equal(false);
        expect(u.searchParams.get('code_challenge')).to.equal(pkce.challenge);
    });

    it('reads code and state from the form_post page, not from the login page', () => {
        expect(mcParseFormPost(FORM_POST)).to.deep.equal({ code: 'ABC+123/x=', state: pkce.state });
        expect(mcParseFormPost('<html><input name="Email" value="x"></html>')).to.equal(null);
    });

    it('the redirect address is accepted by the adapter', () => {
        const r = parseRedirect(mcRedirectAddress('ABC+123/x=', pkce.state));
        expect(r).to.deep.equal({ code: 'ABC+123/x=', state: pkce.state });
    });

    it('the assembled bookmarklet works on a simulated Lidl page', async () => {
        const fetched: string[] = [];
        let copied = '';
        const appended: any[] = [];
        const el = (): any => {
            const node: any = {
                children: [] as any[],
                setAttribute() {},
                append(...c: any[]) {
                    node.children.push(...c);
                },
                remove() {},
                select() {},
            };
            return node;
        };
        const sandbox: any = {
            URL,
            URLSearchParams,
            setTimeout,
            location: new URL(loginPageUrl()),
            navigator: {
                language: 'de-DE',
                clipboard: { writeText: (s: string) => ((copied = s), Promise.resolve()) },
            },
            fetch: (u: string) => {
                fetched.push(u);
                return Promise.resolve({ text: () => Promise.resolve(FORM_POST) });
            },
            document: {
                getElementById: () => null,
                createElement: el,
                body: { append: (n: any) => appended.push(n) },
            },
        };
        vm.runInNewContext(bookmarkletSource(), sandbox);
        await new Promise(r => setTimeout(r, 20));
        expect(fetched).to.have.length(1);
        expect(new URL(fetched[0]).searchParams.get('response_mode')).to.equal('form_post');
        expect(parseRedirect(copied)).to.deep.equal({ code: 'ABC+123/x=', state: pkce.state });
        const texts = appended[0].children.map((c: any) => c.textContent ?? c.value);
        expect(texts.join(' ')).to.contain('Adresse ist kopiert');
        expect(texts).to.include('✓ Kopiert');
    });

    it('copy button: falls back to execCommand when the clipboard is blocked', async () => {
        const appended: any[] = [];
        let execCalls = 0;
        const el = (): any => {
            const n: any = {
                children: [],
                setAttribute() {},
                append: (...c: any[]) => n.children.push(...c),
                remove() {},
                select() {},
            };
            return n;
        };
        vm.runInNewContext(bookmarkletSource(), {
            URL,
            URLSearchParams,
            setTimeout,
            location: new URL(loginPageUrl()),
            navigator: { language: 'en-US', clipboard: { writeText: () => Promise.reject(new Error('denied')) } },
            fetch: () => Promise.resolve({ text: () => Promise.resolve(FORM_POST) }),
            document: {
                getElementById: () => null,
                createElement: el,
                execCommand: () => (execCalls++, true),
                body: { append: (n: any) => appended.push(n) },
            },
        });
        await new Promise(r => setTimeout(r, 20));
        const btn = appended[0].children.find((c: any) => typeof c.onclick === 'function' && c.id === 'mc-helper-copy');
        expect(btn.textContent).to.equal('📋 Copy address');
        await btn.onclick();
        expect(execCalls).to.equal(1);
        expect(btn.textContent).to.equal('✓ Copied');
    });

    it('tells the user to log in first when Lidl shows the login page', async () => {
        const appended: any[] = [];
        const el = (): any => {
            const n: any = {
                children: [],
                setAttribute() {},
                append: (...c: any[]) => n.children.push(...c),
                remove() {},
            };
            return n;
        };
        vm.runInNewContext(bookmarkletSource(), {
            URL,
            URLSearchParams,
            setTimeout,
            location: new URL(loginPageUrl()),
            navigator: { language: 'de' },
            fetch: () => Promise.resolve({ text: () => Promise.resolve('<html><input name="Email"></html>') }),
            document: { getElementById: () => null, createElement: el, body: { append: (n: any) => appended.push(n) } },
        });
        await new Promise(r => setTimeout(r, 20));
        expect(appended[0].children[1].textContent).to.contain('noch nicht bei Lidl angemeldet');
    });

    it('is a javascript: URL without line breaks', () => {
        const u = bookmarkletUrl();
        expect(u.startsWith('javascript:')).to.equal(true);
        expect(u).to.not.match(/\s/);
    });
});
