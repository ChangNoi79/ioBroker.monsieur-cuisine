![Logo](admin/monsieur-cuisine.png)
# ioBroker.monsieur-cuisine

[![NPM version](https://img.shields.io/npm/v/iobroker.monsieur-cuisine.svg)](https://www.npmjs.com/package/iobroker.monsieur-cuisine)
[![Downloads](https://img.shields.io/npm/dm/iobroker.monsieur-cuisine.svg)](https://www.npmjs.com/package/iobroker.monsieur-cuisine)
![Number of Installations](https://iobroker.live/badges/monsieur-cuisine-installed.svg)
![Current version in stable repository](https://iobroker.live/badges/monsieur-cuisine-stable.svg)

[![NPM](https://nodei.co/npm/iobroker.monsieur-cuisine.png?downloads=true)](https://nodei.co/npm/iobroker.monsieur-cuisine/)

**Tests:** ![Test and Release](https://github.com/ChangNoi79/ioBroker.monsieur-cuisine/workflows/Test%20and%20Release/badge.svg)

## monsieur-cuisine adapter for ioBroker

Reads the live status of a **Lidl Monsieur Cuisine Smart** (model MC3.0) from the
manufacturer cloud (Tecpal) and provides it as ioBroker states: state (running,
paused, done …), remaining time, temperature, speed and – when cooking a guided
recipe – the current recipe step including its text.

The adapter only **reads**. It never controls the device.

> **Disclaimer:** This is an unofficial project. It is not affiliated with,
> endorsed by or connected to Lidl, Tecpal or the Monsieur Cuisine brand. The
> cloud interface used here is undocumented and may change at any time.
> "Monsieur Cuisine" and "Lidl" are trademarks of their respective owners.

### Credits

The cloud protocol (login, encryption, live stream, status decoding, recipe
steps) was worked out by **MrVain74** in the Home Assistant integration
[ha-monsieur-cuisine](https://github.com/MrVain74/ha-monsieur-cuisine)
(MIT License, Copyright (c) 2026 MrVain74). This adapter is a TypeScript port of
that logic. Thank you!

### Login

The Lidl login uses a captcha and an SMS code, so it cannot (and must not) be
automated. You log in once yourself in your browser. After the login Lidl
redirects to an address only the phone app can open
(`lidl-com.monsieur-cuisine.Companion://login/prod?code=…`); browsers drop this
redirect silently. A small **bookmark helper** reads it for you.

Once:

1. Open the adapter settings and click **Open bookmark helper (once)**.
2. Drag the button **MC-Code holen** into your browser's bookmarks bar.

Login:

1. Click **1. Create Lidl login link**. The Lidl login page opens.
2. Log in with your Lidl account (password, SMS code). Ending up on the login
   page again afterwards is normal.
3. On the Lidl page click the bookmark **MC-Code holen**. It shows the redirect
   address and copies it to the clipboard ("✓ Copied"). The button
   **Copy address** copies it again if needed.
4. Paste it into **2. Paste redirect address** and click **3. Log in**.
   The address is valid for a few minutes only.

The helper only runs in your browser on the Lidl page; it repeats the login
request and reads the answer Lidl would have sent to the app. It sends nothing
anywhere else. Without the bookmark you can find the address in the browser's
developer tools (Network tab, "Preserve log", request `callback` with status
302, response header `location`).

After that the adapter keeps the session alive on its own. If this ever fails,
`info.loginRequired` becomes `true` and you repeat the login steps.

### States

| State | Meaning |
|---|---|
| `info.connection` | Live stream to the cloud is connected |
| `info.loginRequired` | A new Lidl login is required |
| `device.online` | The device reports itself online |
| `device.model`, `device.name` | Model and name reported by the cloud |
| `status.state` | prepare / pause / running / done / stop / … |
| `status.running` | Device is cooking right now |
| `status.finished` | Becomes `true` when the device reports *done*, `false` on the next start |
| `status.mode` | Operating mode |
| `status.targetTemperature` | Target temperature in °C |
| `status.speed`, `status.direction` | Speed and direction |
| `status.remainingTime`, `status.elapsedTime`, `status.totalTime` | Times in seconds |
| `status.remainingTimeText` | Remaining time as mm:ss |
| `status.preheat`, `status.scaleActive`, `status.turbo` | Flags |
| `status.lastUpdate` | Time of the last message |
| `recipe.*` | Recipe id, name, image, serving size, step number, total steps, step text and name |

The device does **not** report the actual temperature, weight, lid state or
error codes.

### Own recipes
The adapter can create your own recipes in your Monsieur Cuisine account, with machine
settings per step (manual cooking with time, temperature, speed and reverse rotation, or
the scale). Send the recipe from a script:

```js
sendTo('monsieur-cuisine.0', 'createRecipe', { recipe: { /* see examples/kirschragout.json */ } }, res => log(res.result));
```

Commands: `previewRecipe` (readable check, uploads nothing), `createRecipe` (new draft, or
update with `recipeId`), `listRecipes`, `getRecipe` (`{ id, own }`).

New recipes are saved as **draft**. To see a recipe on the appliance, open it once on
[monsieur-cuisine.com](https://www.monsieur-cuisine.com) → My recipes, add a picture and a
category and save it as **private**. Later updates through the adapter keep picture,
category and status. Write format adopted from
[ha-monsieur-cuisine](https://github.com/MrVain74/ha-monsieur-cuisine).

### Help to support your model
Only the Monsieur Cuisine smart (MC3.0) is decoded so far. Owners of other models can help
without any technical knowledge: in the adapter settings click **Start diagnosis**, do the
step shown on the appliance (water only, about 10 minutes) and click **Step done – next**
after each step. At the end **Download diagnosis** opens a page to save the file and to
report it on GitHub. The file contains only cooking values: user id, device id, serial
number, device name and tokens are removed. The adapter never sends anything on its own.

## Changelog
<!--
    Placeholder for the next version (at the beginning of the line):
    ### **WORK IN PROGRESS**
-->
### **WORK IN PROGRESS**
* (Christian Hofmann) bookmark helper: button "Copy address" with a clear "✓ Copied" message. Drag the bookmark **MC-Code holen** into the bookmarks bar again to get it.

### 0.1.1 (2026-12-06)
* (Christian Hofmann) republished release of 0.1.0 without code changes

### 0.1.0 (2026-12-06)
* (Christian Hofmann) initial release
* (Christian Hofmann) live status of the Monsieur Cuisine smart (MC3.0): state, remaining time, temperature, speed, direction, mode (incl. cleaning program)
* (Christian Hofmann) guided recipes: step number, step text and name, also for own recipes
* (Christian Hofmann) Lidl login with the bookmark helper "MC-Code holen"
* (Christian Hofmann) create and update own recipes from scripts (sendTo)
* (Christian Hofmann) guided, anonymized diagnosis for owners of other models

## License
MIT License

Copyright (c) 2026 Christian Hofmann <ChangNoi79@users.noreply.github.com>

Parts of this software are ported from [ha-monsieur-cuisine](https://github.com/MrVain74/ha-monsieur-cuisine),
Copyright (c) 2026 MrVain74, MIT License.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.