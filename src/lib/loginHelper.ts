/**
 * Bookmarklet "MC-Code holen" (fetch MC code).
 *
 * Problem: after the Lidl login, Lidl redirects to `lidl-com.monsieur-cuisine.Companion://…?code=…`.
 * Chrome drops this redirect silently, the code never shows up.
 *
 * Solution: the user logs in on accounts.lidl.com (password, SMS code – always by hand) and then
 * clicks this bookmarklet on that page. It repeats the authorize request with
 * `response_mode=form_post`: with a valid Lidl session, Lidl answers with an HTML form that contains
 * the code, readable from the same origin. The bookmarklet shows the redirect address to copy.
 * Nothing is sent anywhere else.
 *
 * The functions are self-contained (no imports, no outer references) because their source text is
 * concatenated into the bookmarklet (see {@link bookmarkletSource}).
 */

// Browser globals, only used inside the bookmarklet (no DOM lib in this Node project).
declare const document: any;
declare const location: { href: string; hostname: string; origin: string };

/**
 * Reads the parameters of our authorize request from the current Lidl page address
 * (/connect/authorize?… or /Account/Login?ReturnUrl=/connect/authorize/callback?…).
 *
 * @param href address of the current page
 */
export function mcExtractAuthParams(href: string): Record<string, string> | null {
    const CLIENT = 'monsieurcuisineappcompanionclient';
    const REDIRECT = 'lidl-com.monsieur-cuisine.Companion://login/prod';
    let url: URL;
    try {
        url = new URL(href);
    } catch {
        return null;
    }
    let query = url.searchParams;
    if (!/\/connect\/authorize/i.test(url.pathname)) {
        let ret: string | null = null;
        url.searchParams.forEach((v, k) => {
            if (k.toLowerCase() === 'returnurl') {
                ret = v;
            }
        });
        if (!ret) {
            return null;
        }
        try {
            query = new URL(ret, url.origin).searchParams;
        } catch {
            return null;
        }
    }
    const out: Record<string, string> = {};
    query.forEach((v, k) => {
        out[k] = v;
    });
    if (out.client_id !== CLIENT || out.redirect_uri !== REDIRECT || !out.code_challenge || !out.state) {
        return null;
    }
    return out;
}

/**
 * Authorize request that returns the code as readable form (no prompt, response_mode=form_post).
 *
 * @param origin origin of the Lidl page
 * @param params parameters from {@link mcExtractAuthParams}
 */
export function mcFormPostUrl(origin: string, params: Record<string, string>): string {
    const q = new URLSearchParams();
    for (const k of Object.keys(params)) {
        if (k !== 'prompt' && k !== 'response_mode' && k !== 'transaction_id') {
            q.set(k, params[k]);
        }
    }
    q.set('response_mode', 'form_post');
    return `${origin}/connect/authorize?${q.toString()}`;
}

/**
 * Reads code and state from Lidl's form_post page; null if it is not that page (e.g. login page).
 *
 * @param html page content
 */
export function mcParseFormPost(html: string): { code: string; state: string } | null {
    const field = (name: string): string | null => {
        const tags = html.match(/<input\b[^>]*>/gi) || [];
        for (const tag of tags) {
            if (new RegExp(`\\bname\\s*=\\s*["']${name}["']`, 'i').test(tag)) {
                const m = /\bvalue\s*=\s*"([^"]*)"|\bvalue\s*=\s*'([^']*)'/i.exec(tag);
                if (m) {
                    return (m[1] ?? m[2])
                        .replace(/&quot;/g, '"')
                        .replace(/&#x2B;/gi, '+')
                        .replace(/&#x2F;/gi, '/')
                        .replace(/&#x3D;/gi, '=')
                        .replace(/&amp;/g, '&');
                }
            }
        }
        return null;
    };
    const code = field('code');
    if (!code) {
        return null;
    }
    return { code, state: field('state') || '' };
}

/**
 * The address the user pastes into the adapter settings.
 *
 * @param code authorization code
 * @param state state
 */
export function mcRedirectAddress(code: string, state: string): string {
    return `lidl-com.monsieur-cuisine.Companion://login/prod?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`;
}

/** Browser part: runs on accounts.lidl.com, shows the result in a small box. */
export async function mcHelperMain(): Promise<void> {
    const de = (navigator.language || '').toLowerCase().startsWith('de');
    const t = (g: string, e: string): string => (de ? g : e);
    const show = (text: string, address?: string, copiedAlready = false): void => {
        document.getElementById('mc-helper-box')?.remove();
        const box = document.createElement('div');
        box.id = 'mc-helper-box';
        box.setAttribute(
            'style',
            'position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:640px;width:90%;' +
                'background:#fff;color:#222;border:2px solid #0050aa;border-radius:8px;padding:16px;' +
                'font:15px/1.4 sans-serif;box-shadow:0 4px 20px rgba(0,0,0,.3)',
        );
        const title = document.createElement('div');
        title.textContent = 'Monsieur Cuisine – ioBroker';
        title.setAttribute('style', 'font-weight:bold;margin-bottom:8px');
        const msg = document.createElement('div');
        msg.textContent = text;
        box.append(title, msg);
        if (address) {
            const area = document.createElement('textarea');
            area.value = address;
            area.readOnly = true;
            area.setAttribute('style', 'width:100%;height:70px;margin-top:10px;font:12px monospace');
            const copy = document.createElement('button');
            copy.id = 'mc-helper-copy';
            const label = (done: boolean): void => {
                copy.textContent = done ? t('✓ Kopiert', '✓ Copied') : t('📋 Adresse kopieren', '📋 Copy address');
            };
            label(copiedAlready);
            copy.setAttribute(
                'style',
                'display:block;margin-top:8px;padding:10px 18px;font:bold 15px sans-serif;' +
                    'background:#0050aa;color:#fff;border:0;border-radius:6px;cursor:pointer',
            );
            copy.onclick = async () => {
                let ok = false;
                try {
                    await (navigator as any).clipboard.writeText(address);
                    ok = true;
                } catch {
                    area.select();
                    try {
                        ok = document.execCommand('copy');
                    } catch {
                        ok = false;
                    }
                }
                if (ok) {
                    label(true);
                } else {
                    area.select();
                    copy.textContent = t('Bitte Cmd/Strg + C drücken', 'Please press Cmd/Ctrl + C');
                }
            };
            box.append(area, copy);
            // after the box is on the page (microtask, no timer needed)
            void Promise.resolve().then(() => area.select());
        }
        const close = document.createElement('button');
        close.textContent = t('Schließen', 'Close');
        close.setAttribute('style', 'margin-top:10px;padding:6px 14px');
        close.onclick = () => box.remove();
        box.append(close);
        document.body.append(box);
    };

    if (!/(^|\.)accounts\.lidl\.com$/i.test(location.hostname)) {
        show(
            t(
                'Bitte das Lesezeichen auf der Lidl-Anmeldeseite anklicken.',
                'Please click the bookmark on the Lidl login page.',
            ),
        );
        return;
    }
    const params = mcExtractAuthParams(location.href);
    if (!params) {
        show(
            t(
                'Diese Seite gehört nicht zu einem ioBroker-Anmeldelink. Bitte in ioBroker auf „1. Lidl-Anmeldelink erzeugen“ klicken und das Lesezeichen auf der Seite benutzen, die sich dann öffnet.',
                'This page does not belong to an ioBroker login link. Please click "1. Create Lidl login link" in ioBroker and use the bookmark on the page that opens.',
            ),
        );
        return;
    }
    let html = '';
    try {
        const resp = await fetch(mcFormPostUrl(location.origin, params), { credentials: 'include' });
        html = await resp.text();
    } catch (err) {
        show(t('Lidl hat nicht geantwortet: ', 'Lidl did not answer: ') + String(err));
        return;
    }
    const res = mcParseFormPost(html);
    if (!res) {
        show(
            t(
                'Du bist noch nicht bei Lidl angemeldet. Bitte erst anmelden (E-Mail, Passwort, SMS-Code) und danach das Lesezeichen noch einmal anklicken.',
                'You are not logged in with Lidl yet. Please log in first (e-mail, password, SMS code) and then click the bookmark again.',
            ),
        );
        return;
    }
    const address = mcRedirectAddress(res.code, res.state);
    let copied = false;
    try {
        await (navigator as any).clipboard.writeText(address);
        copied = true;
    } catch {
        // clipboard not allowed: the user copies from the box
    }
    show(
        copied
            ? t(
                  'Fertig. Die Adresse ist kopiert. In ioBroker ins Feld „2. Weiterleitungs-Adresse einfügen“ einfügen und „3. Anmelden“ klicken. Sie gilt nur wenige Minuten.',
                  'Done. The address has been copied. Paste it into "2. Paste redirect address" in ioBroker and click "3. Log in". It is valid for a few minutes only.',
              )
            : t(
                  'Fertig. Bitte die Adresse unten kopieren (Cmd/Strg + C), in ioBroker ins Feld „2. Weiterleitungs-Adresse einfügen“ einfügen und „3. Anmelden“ klicken.',
                  'Done. Please copy the address below (Cmd/Ctrl + C), paste it into "2. Paste redirect address" in ioBroker and click "3. Log in".',
              ),
        address,
        copied,
    );
}

/** JavaScript source of the bookmarklet (without the `javascript:` prefix). */
export function bookmarkletSource(): string {
    const parts = [mcExtractAuthParams, mcFormPostUrl, mcParseFormPost, mcRedirectAddress, mcHelperMain].map(f =>
        f.toString(),
    );
    return `(()=>{${parts.join('\n')}\nmcHelperMain();})()`;
}

/** Complete `javascript:` URL for the bookmark. */
export function bookmarkletUrl(): string {
    return `javascript:${encodeURIComponent(bookmarkletSource())}`;
}
