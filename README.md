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

The Lidl login uses a captcha, so it cannot (and must not) be automated. You log
in once yourself in your browser:

1. Open the adapter settings and click **Create Lidl login link**.
2. Log in with your Lidl account in the browser that opens (password and captcha).
3. After the login the browser tries to open an address starting with
   `lidl-com.monsieur-cuisine.Companion://login/prod?code=…`. Your browser cannot
   open it. Copy this address (from the error message, or from the developer tools
   → Network tab) and paste it into the field **Redirect address**.
4. Click **Log in**.

After that the adapter keeps the session alive on its own. If this ever fails,
`info.loginRequired` becomes `true` and you repeat the steps above.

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

## Changelog
<!--
    Placeholder for the next version (at the beginning of the line):
    ### **WORK IN PROGRESS**
-->

### **WORK IN PROGRESS**
* (Christian Hofmann) initial release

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