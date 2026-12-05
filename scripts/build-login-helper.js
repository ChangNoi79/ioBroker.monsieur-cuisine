/**
 * Writes admin/login-helper.html with the bookmarklet built from build/lib/loginHelper.js.
 * Run after `npm run build` (part of the build script).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { bookmarkletUrl } = require('../build/lib/loginHelper.js');

const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const href = esc(bookmarkletUrl());

const html = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Monsieur Cuisine – Lesezeichen-Helfer / Bookmark helper</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 760px; margin: 2rem auto; padding: 0 1rem; color: #222; }
  h1 { font-size: 1.4rem; }
  h2 { font-size: 1.1rem; margin-top: 2rem; }
  .bm { display: inline-block; padding: .6rem 1.2rem; background: #0050aa; color: #fff; border-radius: 6px;
        text-decoration: none; font-weight: bold; cursor: grab; }
  .note { background: #f3f6fa; border-left: 4px solid #0050aa; padding: .6rem 1rem; }
  ol li { margin-bottom: .4rem; }
</style>
</head>
<body>
<h1>Lesezeichen-Helfer für die Lidl-Anmeldung</h1>
<p>Ziehe diesen Knopf mit der Maus in deine Lesezeichenleiste (einmalig):</p>
<p><a class="bm" href="${href}" onclick="alert('Bitte nicht anklicken, sondern in die Lesezeichenleiste ziehen.');return false;">MC-Code holen</a></p>
<p class="note">Lesezeichenleiste nicht sichtbar? Chrome: Cmd/Strg + Umschalt + B.</p>
<ol>
  <li>In ioBroker bei den Einstellungen des Adapters auf <b>„1. Lidl-Anmeldelink erzeugen“</b> klicken.</li>
  <li>Auf der Lidl-Seite selbst anmelden (E-Mail, Passwort, SMS-Code). Landest du danach wieder auf der Anmeldeseite, ist das normal.</li>
  <li>Auf der Lidl-Seite das Lesezeichen <b>„MC-Code holen“</b> anklicken. Die Adresse wird angezeigt und kopiert.</li>
  <li>In ioBroker ins Feld <b>„2. Weiterleitungs-Adresse einfügen“</b> einfügen und <b>„3. Anmelden“</b> klicken.</li>
</ol>
<p>Der Helfer läuft nur in deinem Browser auf der Lidl-Seite. Er liest die Weiterleitung, die der Browser sonst verwirft, und schickt nichts weiter. Passwort und SMS-Code gibst nur du ein.</p>

<h2>Bookmark helper for the Lidl login (English)</h2>
<p>Drag the button above into your bookmarks bar once. Then: click "1. Create Lidl login link" in the adapter settings, log in on the Lidl page yourself (e-mail, password, SMS code; ending up on the login page again is normal), click the bookmark "MC-Code holen" on the Lidl page, paste the address into "2. Paste redirect address" and click "3. Log in". The helper only runs in your browser on the Lidl page and sends nothing anywhere.</p>
</body>
</html>
`;
fs.writeFileSync(path.join(__dirname, '..', 'admin', 'login-helper.html'), html);
console.log('admin/login-helper.html written');
