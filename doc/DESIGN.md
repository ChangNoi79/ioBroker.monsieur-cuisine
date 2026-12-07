# ioBroker.monsieur-cuisine – design and starting point

As of 05.12.2026. Result of an analysis done before the implementation started. This file was the basis for the implementation; later changes (several devices per account, Compact support, state layout per device) are described in the README.

## Goal

An ioBroker adapter that reads the live status of the **Lidl Monsieur Cuisine Smart** (internally "MC3.0") from the manufacturer cloud (Tecpal) and provides it as states. It controls nothing and only reads. It is offered to the community through the ioBroker repository (first latest, then stable).

The adapter makes **no** voice announcements and sends **no** messages. That is left to user scripts (for example an Echo announcement or a messenger notification).

## Decisions

- Name: `monsieur-cuisine`, repository **ChangNoi79/ioBroker.monsieur-cuisine**.
- Author: `Christian Hofmann <nextgen.ai.advisory@gmail.com>` (public project address).
- License MIT. The logic is ported from **MrVain74/ha-monsieur-cuisine** (MIT, Copyright 2026 MrVain74). This is credited in the README and in the LICENSE.
- Development with `dev-server`, then installation via GitHub URL or npm.
- TypeScript, scaffold from `npx @iobroker/create-adapter` (jsonConfig admin, tests, GitHub Actions, ESLint, release script).

## Reference source code

`git clone --depth 1 https://github.com/MrVain74/ha-monsieur-cuisine` (commit 76cae30, 14.10.2026). Important files below `custom_components/monsieur_cuisine/`:

- `mcbridge/auth.py`: Lidl OIDC and Tecpal login
- `mcbridge/crypto.py`: AES/RSA for the app login
- `mcbridge/client.py`: REST client, token classes, recipe endpoints
- `mcbridge/grpcstatus.py` + `status.proto`: live stream
- `mcbridge/status.py`: status parsing (extraInfo JSON and hex frames)
- `mcbridge/steps.py`: recipe steps
- `coordinator.py`: reconnect, watchdog, recipe loading
- `browser-helper/`: Chrome extension that catches the login redirect
- `tests/`: test cases with sample frames, a good template for own tests

## Login (unofficial, the captcha is never bypassed)

Constants: `API_BASE=https://mc-api.tecpal.com`, `ACCOUNTS=https://accounts.lidl.com`, `CLIENT_ID=monsieurcuisineappcompanionclient`, `REDIRECT_URI=lidl-com.monsieur-cuisine.Companion://login/prod`, `SCOPE="openid profile offline_access"`, `KEY_ID=351756051523999`.

1. **Browser login by the user** (OIDC authorization code with PKCE S256):
    - The link points to `ACCOUNTS/connect/authorize?prompt=login&response_type=code&client_id…&redirect_uri…&scope…&code_challenge…&code_challenge_method=S256&state…&nonce…&CountryCode=DE&Language=de-DE`.
    - After login and captcha, Lidl redirects to `lidl-com.monsieur-cuisine.Companion://login/prod?code=…&state=…`. The browser cannot open this address. The user copies it (DevTools → Network, or from the "could not be opened" error).
2. **Redeem the code:** `POST API_BASE/sso/token` (form: `grant_type=authorization_code`, `code`, `code_verifier`, `redirect_uri`, `client_id`). This returns the Lidl tokens `access_token`, `id_token` and `refresh_token`.
3. **App login (encrypted):**
    - `GET API_BASE/api/v1/authkey/server/request-public-key` → `data.serverPublicKey` (Base64, DER).
    - Encrypt the body `{"accessToken","idToken","clientId","companionAppId"}` with AES-256-CBC/PKCS7 using a random key and a random IV. Encrypt the key with RSA PKCS1v15 using the server key.
    - `POST API_BASE/api/v2/users/login` with JSON `{payload, iv}` (Base64). Headers: `x-app-aes`=encrypted key, `x-key-id`, `x-encrypt-method: AES`, `x-request-id`=uuid, `device-type: iOS`, `appminorversion: 14204`, `accept-language: de-DE`.
    - The response `data.payload` / `data.iv` is decrypted with the same AES key. It contains `data.accessToken` (Tecpal JWT) and `data.user` (with the userId for the stream).
    - `companionAppId` is a UUID that is generated once and stored permanently.
4. **Renew the JWT:** the JWT is valid for about 1 h. `POST API_BASE/api/v1/token/refresh` with `{"jwt":…}` and `authorization: Bearer <jwt>` returns `jwt` or `data.jwt`. According to the original author this also works after expiry.
5. **Fallback without captcha:** `POST /sso/token` with `grant_type=refresh_token` renews the Lidl tokens. Then run step 3 again. **The Lidl refresh token is rotated on every renewal** and must be stored permanently right away.
6. If both fail: set `info.connection=false` and `info.loginRequired=true` and write a log message. Notifications are left to user scripts.

Token storage: the tokens change constantly, so they are not kept in `native` (a change there restarts the adapter). Options: an adapter state with encrypted content (`this.encrypt`) or a file via `writeFileAsync` in the adapter's own namespace. Tokens are never written to the log.

Admin flow (jsonConfig):

- Button "Create Lidl login link" (`sendTo` → the adapter creates PKCE, remembers the verifier and answers with the link).
- Text field "Paste redirect address".
- Button "Log in" (`sendTo` → steps 2 and 3).
- Short instructions in the panel, with a picture in the README.

## Live status (gRPC, server stream)

- Host `mc-grpc.tecpal.com:443` (TLS), method `/com.tecpal.grpc.status.server.StatusService/loginDeviceStatus`. Metadata: `authorization: Bearer <JWT>`, `x-request-id: <uuid>`.
- Request `InOutRequest { int64 userId=1; string companionAppId=2; string companionAppModel=3; string companionAppName=4; }`. Model and name are set honestly, e.g. "ioBroker" / "iobroker.monsieur-cuisine".
- Response stream `DeviceStatusResponse { int64 userId=1; string deviceId=2; string hexCommand=3; int64 eventTimestamp=4; string iotConnectionStatus=5; string appConnectingId=6; string extraInfo=7; string deviceCustomName=8; string deviceModel=9; int64 deviceType=10; }`.
    - `iotConnectionStatus == "CONNECT"` means the device is online.
    - While cooking, messages arrive about once per second.
- Node: `@grpc/grpc-js` with `makeServerStreamRequest`/`makeGenericClientConstructor` and its own protobuf encoding (as in `grpcstatus.py`), or `@grpc/proto-loader` with the `.proto`. No code generation.
- **Keepalive:** 60 s ping, 20 s timeout, `keepalive_permit_without_calls`. In addition a watchdog: if nothing arrives for too long, the adapter reconnects with a fresh JWT. On a clean end it reconnects immediately, on errors with a growing delay (backoff). The values are in `const.py` and `coordinator.py` (`LIVE_WATCHDOG`, `LIVE_RETRY_*`).
- Initially only the MC3.0 model was parsed. Other models are reported once in the log and their raw frame is only written to the debug log.

### Parsing

The preferred source is `extraInfo` (JSON). Time values there are in **milliseconds**:

- `commandType` (string): state such as prepare, pause, running, done, stop …
- `cookMode` in app numbering: 1 turbo, 3 manual, 4 steaming, 5 sautéing, 6 kneading, 17 scale
- `isPreHeat`, `isScaleState`, `isTurboRunningState`
- `temperature` / `temperatureValue`: target temperature. `temperatureUnit`.
- `speed` / `speedLevel`: speed level, **not** doubled here. `isMotorAnti`: reverse rotation.
- `isUpwardTimer`: stopwatch instead of countdown. Plus `remainingTime`, `runningTime`, `totalTime`.
- `recipeID`, `recipeName`, `recipeImage`, `currentServingSizeId`, `stepIndex` (1-based), `totalStepIndex`
- `command`: the app only evaluates `command == 1`.

In addition there is the MC3.0 hex frame `hexCommand`. It starts with `AA 00 25 02`, is 38 bytes long and has fixed offsets. Only these are confirmed:

- Byte 10: target temperature index (0 off, 1 = 37 °C, from 2: 40 + (i−2)·5)
- Byte 16: speed ×2
- Byte 17: direction
- Byte 19: operating mode (device numbering, see `DEVICE_MODE`)
- Byte 26/27: remaining time minutes/seconds

Fields that already come from `extraInfo` are not overwritten. The TLV frame (`5A A5`) belongs to the MC0.5/Compact.

The MC3.0 does **not** report actual temperature, weight, lid or error code.

### Recipe steps

- `GET API_BASE/api/v2/recipes/{id}` (Bearer JWT) → `recipe.servingSizes[].steps[]`. **api/v2**, not v1.
- Choose the serving size via `currentServingSizeId`. The ID matches `servingSizes[].id`, **not** `amount`. Fallback: `defaultServingSizeId`, then the first size. The total number of steps depends on the serving size.
- Find the step via `step == stepIndex`, fallback `order == stepIndex−1`. The text comes from `description`, otherwise from `name`. Collapse whitespace and strip HTML if present.
- Load each recipe ID only **once** and keep it in memory. At most 1 request per second.

## States (initial proposal)

| ID                                                               | Type      | Content                                                                                                       |
| ---------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------- |
| `info.connection`                                                | boolean   | cloud stream connected                                                                                        |
| `info.loginRequired`                                             | boolean   | new Lidl login needed                                                                                         |
| `device.online`                                                  | boolean   | device reports CONNECT                                                                                        |
| `device.model`, `device.name`                                    | string    | from the stream (the deviceId is private and not shown in full)                                               |
| `status.state`                                                   | string    | prepare/pause/running/done/stop/turbo/scale                                                                   |
| `status.running`                                                 | boolean   | currently running                                                                                             |
| `status.finished`                                                | boolean   | "finished" event: set to true on the transition to done, false on the next start, so scripts can react easily |
| `status.mode`                                                    | string    | operating mode                                                                                                |
| `status.targetTemperature`                                       | number °C |                                                                                                               |
| `status.speed`                                                   | number    |                                                                                                               |
| `status.direction`                                               | string    | right/left                                                                                                    |
| `status.remainingTime`, `status.elapsedTime`, `status.totalTime` | number s  |                                                                                                               |
| `status.remainingTimeText`                                       | string    | mm:ss                                                                                                         |
| `status.preheat`, `status.scaleActive`, `status.turbo`           | boolean   |                                                                                                               |
| `recipe.id`, `recipe.name`, `recipe.image`, `recipe.servingSize` |           |                                                                                                               |
| `recipe.step`, `recipe.totalSteps`                               | number    |                                                                                                               |
| `recipe.stepText`, `recipe.stepName`                             | string    |                                                                                                               |
| `status.lastUpdate`                                              | number ts |                                                                                                               |
| `debug.lastFrame`                                                | string    | only when enabled in the config                                                                               |

The current layout (one channel per device) is documented in the README.

## Implementation steps

1. Create the scaffold and the repository.
2. Port crypto and login, with unit tests (crypto round trip, PKCE, response parsing).
3. gRPC stream with protobuf encoding, reconnect, watchdog. Tested with the sample frames from the original's `tests/`.
4. Status parsing, recipe steps, states.
5. Admin login flow. The user logs in personally; password and captcha are only entered in the browser.
6. Test with the real device: recipe with several steps, manual cooking, device off and on again, running overnight (token renewal).
7. Installation on a real ioBroker via GitHub URL.
8. Public repository, repochecker, request for the latest repository.

## Risks

- The interface is unofficial and may change with app updates. Errors are therefore caught cleanly, without crash loops.
- The original is alpha. Values such as speed (×2 in the hex frame) and operating modes are partly confirmed on one device only. Raw frames can be recorded in debug mode for comparison.
- Only the own account is queried, with gentle intervals.
