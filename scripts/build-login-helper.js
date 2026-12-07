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
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Monsieur Cuisine – Bookmark helper / Lesezeichen-Helfer</title>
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
<h1>Bookmark helper for the Lidl login</h1>
<p>Drag this button into your bookmarks bar with the mouse (once):</p>
<p><a class="bm" href="${href}" onclick="alert('Please do not click it, drag it into the bookmarks bar.');return false;">Get MC code</a></p>
<p class="note">Bookmarks bar not visible? Chrome: Cmd/Ctrl + Shift + B.</p>
<ol>
  <li>In ioBroker, in the adapter settings, click <b>"1. Create Lidl login link"</b>.</li>
  <li>Log in on the Lidl page yourself (e-mail, password, SMS code). Ending up on the login page again afterwards is normal.</li>
  <li>On the Lidl page click the bookmark <b>"Get MC code"</b>. The address is shown and copied.</li>
  <li>Paste it in ioBroker into <b>"2. Paste redirect address"</b> and click <b>"3. Log in"</b>.</li>
</ol>
<p>The helper only runs in your browser on the Lidl page. It reads the redirect the browser would otherwise drop and sends nothing anywhere. Only you enter your password and SMS code.</p>

<h2 lang="de">Lesezeichen-Helfer für die Lidl-Anmeldung (Deutsch)</h2>
<p lang="de">Den Knopf oben einmal in die Lesezeichenleiste ziehen. Dann: in den Adapter-Einstellungen auf „1. Lidl-Anmeldelink erzeugen“ klicken, auf der Lidl-Seite selbst anmelden (E-Mail, Passwort, SMS-Code; landest du danach wieder auf der Anmeldeseite, ist das normal), auf der Lidl-Seite das Lesezeichen „Get MC code“ anklicken, die Adresse in „2. Weiterleitungs-Adresse einfügen“ einfügen und „3. Anmelden“ klicken. Der Helfer läuft nur in deinem Browser auf der Lidl-Seite und schickt nichts weiter.</p>
</body>
</html>
`;
fs.writeFileSync(path.join(__dirname, '..', 'admin', 'login-helper.html'), html);
console.log('admin/login-helper.html written');
