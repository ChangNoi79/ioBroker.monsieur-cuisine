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
var loginHelper_exports = {};
__export(loginHelper_exports, {
  bookmarkletSource: () => bookmarkletSource,
  bookmarkletUrl: () => bookmarkletUrl,
  mcExtractAuthParams: () => mcExtractAuthParams,
  mcFormPostUrl: () => mcFormPostUrl,
  mcHelperMain: () => mcHelperMain,
  mcParseFormPost: () => mcParseFormPost,
  mcRedirectAddress: () => mcRedirectAddress
});
module.exports = __toCommonJS(loginHelper_exports);
function mcExtractAuthParams(href) {
  const CLIENT = "monsieurcuisineappcompanionclient";
  const REDIRECT = "lidl-com.monsieur-cuisine.Companion://login/prod";
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  let query = url.searchParams;
  if (!/\/connect\/authorize/i.test(url.pathname)) {
    let ret = null;
    url.searchParams.forEach((v, k) => {
      if (k.toLowerCase() === "returnurl") {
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
  const out = {};
  query.forEach((v, k) => {
    out[k] = v;
  });
  if (out.client_id !== CLIENT || out.redirect_uri !== REDIRECT || !out.code_challenge || !out.state) {
    return null;
  }
  return out;
}
function mcFormPostUrl(origin, params) {
  const q = new URLSearchParams();
  for (const k of Object.keys(params)) {
    if (k !== "prompt" && k !== "response_mode" && k !== "transaction_id") {
      q.set(k, params[k]);
    }
  }
  q.set("response_mode", "form_post");
  return `${origin}/connect/authorize?${q.toString()}`;
}
function mcParseFormPost(html) {
  const field = (name) => {
    var _a;
    const tags = html.match(/<input\b[^>]*>/gi) || [];
    for (const tag of tags) {
      if (new RegExp(`\\bname\\s*=\\s*["']${name}["']`, "i").test(tag)) {
        const m = /\bvalue\s*=\s*"([^"]*)"|\bvalue\s*=\s*'([^']*)'/i.exec(tag);
        if (m) {
          return ((_a = m[1]) != null ? _a : m[2]).replace(/&quot;/g, '"').replace(/&#x2B;/gi, "+").replace(/&#x2F;/gi, "/").replace(/&#x3D;/gi, "=").replace(/&amp;/g, "&");
        }
      }
    }
    return null;
  };
  const code = field("code");
  if (!code) {
    return null;
  }
  return { code, state: field("state") || "" };
}
function mcRedirectAddress(code, state) {
  return `lidl-com.monsieur-cuisine.Companion://login/prod?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`;
}
async function mcHelperMain() {
  const de = (navigator.language || "").toLowerCase().startsWith("de");
  const t = (g, e) => de ? g : e;
  const show = (text, address2, copiedAlready = false) => {
    var _a;
    (_a = document.getElementById("mc-helper-box")) == null ? void 0 : _a.remove();
    const box = document.createElement("div");
    box.id = "mc-helper-box";
    box.setAttribute(
      "style",
      "position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:640px;width:90%;background:#fff;color:#222;border:2px solid #0050aa;border-radius:8px;padding:16px;font:15px/1.4 sans-serif;box-shadow:0 4px 20px rgba(0,0,0,.3)"
    );
    const title = document.createElement("div");
    title.textContent = "Monsieur Cuisine \u2013 ioBroker";
    title.setAttribute("style", "font-weight:bold;margin-bottom:8px");
    const msg = document.createElement("div");
    msg.textContent = text;
    box.append(title, msg);
    if (address2) {
      const area = document.createElement("textarea");
      area.value = address2;
      area.readOnly = true;
      area.setAttribute("style", "width:100%;height:70px;margin-top:10px;font:12px monospace");
      const copy = document.createElement("button");
      copy.id = "mc-helper-copy";
      const label = (done) => {
        copy.textContent = done ? t("\u2713 Kopiert", "\u2713 Copied") : t("\u{1F4CB} Adresse kopieren", "\u{1F4CB} Copy address");
      };
      label(copiedAlready);
      copy.setAttribute(
        "style",
        "display:block;margin-top:8px;padding:10px 18px;font:bold 15px sans-serif;background:#0050aa;color:#fff;border:0;border-radius:6px;cursor:pointer"
      );
      copy.onclick = async () => {
        let ok = false;
        try {
          await navigator.clipboard.writeText(address2);
          ok = true;
        } catch {
          area.select();
          try {
            ok = document.execCommand("copy");
          } catch {
            ok = false;
          }
        }
        if (ok) {
          label(true);
        } else {
          area.select();
          copy.textContent = t("Bitte Cmd/Strg + C dr\xFCcken", "Please press Cmd/Ctrl + C");
        }
      };
      box.append(area, copy);
      void Promise.resolve().then(() => area.select());
    }
    const close = document.createElement("button");
    close.textContent = t("Schlie\xDFen", "Close");
    close.setAttribute("style", "margin-top:10px;padding:6px 14px");
    close.onclick = () => box.remove();
    box.append(close);
    document.body.append(box);
  };
  if (!/(^|\.)accounts\.lidl\.com$/i.test(location.hostname)) {
    show(
      t(
        "Bitte das Lesezeichen auf der Lidl-Anmeldeseite anklicken.",
        "Please click the bookmark on the Lidl login page."
      )
    );
    return;
  }
  const params = mcExtractAuthParams(location.href);
  if (!params) {
    show(
      t(
        "Diese Seite geh\xF6rt nicht zu einem ioBroker-Anmeldelink. Bitte in ioBroker auf \u201E1. Lidl-Anmeldelink erzeugen\u201C klicken und das Lesezeichen auf der Seite benutzen, die sich dann \xF6ffnet.",
        'This page does not belong to an ioBroker login link. Please click "1. Create Lidl login link" in ioBroker and use the bookmark on the page that opens.'
      )
    );
    return;
  }
  let html = "";
  try {
    const resp = await fetch(mcFormPostUrl(location.origin, params), { credentials: "include" });
    html = await resp.text();
  } catch (err) {
    show(t("Lidl hat nicht geantwortet: ", "Lidl did not answer: ") + String(err));
    return;
  }
  const res = mcParseFormPost(html);
  if (!res) {
    show(
      t(
        "Du bist noch nicht bei Lidl angemeldet. Bitte erst anmelden (E-Mail, Passwort, SMS-Code) und danach das Lesezeichen noch einmal anklicken.",
        "You are not logged in with Lidl yet. Please log in first (e-mail, password, SMS code) and then click the bookmark again."
      )
    );
    return;
  }
  const address = mcRedirectAddress(res.code, res.state);
  let copied = false;
  try {
    await navigator.clipboard.writeText(address);
    copied = true;
  } catch {
  }
  show(
    copied ? t(
      "Fertig. Die Adresse ist kopiert. In ioBroker ins Feld \u201E2. Weiterleitungs-Adresse einf\xFCgen\u201C einf\xFCgen und \u201E3. Anmelden\u201C klicken. Sie gilt nur wenige Minuten.",
      'Done. The address has been copied. Paste it into "2. Paste redirect address" in ioBroker and click "3. Log in". It is valid for a few minutes only.'
    ) : t(
      "Fertig. Bitte die Adresse unten kopieren (Cmd/Strg + C), in ioBroker ins Feld \u201E2. Weiterleitungs-Adresse einf\xFCgen\u201C einf\xFCgen und \u201E3. Anmelden\u201C klicken.",
      'Done. Please copy the address below (Cmd/Ctrl + C), paste it into "2. Paste redirect address" in ioBroker and click "3. Log in".'
    ),
    address,
    copied
  );
}
function bookmarkletSource() {
  const parts = [mcExtractAuthParams, mcFormPostUrl, mcParseFormPost, mcRedirectAddress, mcHelperMain].map(
    (f) => f.toString()
  );
  return `(()=>{${parts.join("\n")}
mcHelperMain();})()`;
}
function bookmarkletUrl() {
  return `javascript:${encodeURIComponent(bookmarkletSource())}`;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  bookmarkletSource,
  bookmarkletUrl,
  mcExtractAuthParams,
  mcFormPostUrl,
  mcHelperMain,
  mcParseFormPost,
  mcRedirectAddress
});
//# sourceMappingURL=loginHelper.js.map
