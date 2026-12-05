# ioBroker.monsieur-cuisine – Design und Ausgangslage

Stand: 05.12.2026. Ergebnis einer Analyse in der ioBroker-Sitzung auf dem Mac. Diese Datei ist die Grundlage für die Umsetzung.

## Ziel

Ein ioBroker-Adapter, der den Live-Status des **Lidl Monsieur Cuisine Smart** (intern „MC3.0“) aus der Hersteller-Cloud (Tecpal) liest und als Datenpunkte bereitstellt. Er steuert nichts und liest nur. Später soll er über das ioBroker-Repository (erst latest, dann stable) der Community angeboten werden.

Der Adapter macht **keine** Ansagen und verschickt **kein** WhatsApp. Das übernimmt ein eigenes Skript in Christians ioBroker (`~/Developer/iobroker/skripte/` am Mac): Echo Küche, WhatsApp an Anwesende.

## Festgelegt (mit Christian, 05.12.2026)

- Name: `monsieur-cuisine`, Repo **ChangNoi79/ioBroker.monsieur-cuisine**, zuerst **privat**.
- Autor: `Christian Hofmann <ChangNoi79@users.noreply.github.com>`. Die private E-Mail-Adresse nirgends eintragen.
- Lizenz MIT. Die Logik wird von **MrVain74/ha-monsieur-cuisine** portiert (MIT, Copyright 2026 MrVain74). Im README und in der LICENSE/NOTICE nennen. Später MrVain74 per Issue Bescheid geben (nur mit Christians Freigabe).
- Entwicklung auf der Dev-VM (`~/projects/ioBroker.monsieur-cuisine`), Test mit `dev-server`. Danach Installation auf dem echten ioBroker (`christian@192.168.178.59`) per GitHub-URL.
- Vorschlag: TypeScript, Gerüst mit `npx @iobroker/create-adapter` (jsonConfig-Admin, Tests, GitHub-Actions, ESLint, Release-Script). Abweichen nur mit Begründung.

## Referenz-Quellcode

`git clone --depth 1 https://github.com/MrVain74/ha-monsieur-cuisine /tmp/ha-mc` (Stand Commit 76cae30, 14.10.2026). Wichtige Dateien unter `custom_components/monsieur_cuisine/`:

- `mcbridge/auth.py`: Lidl-OIDC und Tecpal-Login
- `mcbridge/crypto.py`: AES/RSA für den App-Login
- `mcbridge/client.py`: REST-Client, Token-Klassen, Rezept-Endpunkte
- `mcbridge/grpcstatus.py` + `status.proto`: Live-Stream
- `mcbridge/status.py`: Statusauswertung (extraInfo-JSON und Hex-Rahmen)
- `mcbridge/steps.py`: Rezeptschritte
- `coordinator.py`: Reconnect, Watchdog, Rezept-Nachladen
- `browser-helper/`: Chrome-Erweiterung, die die Login-Umleitung abfängt
- `tests/`: Testfälle mit Beispiel-Frames, gut als Vorlage für eigene Tests

## Login (inoffiziell, Captcha wird nie umgangen)

Konstanten: `API_BASE=https://mc-api.tecpal.com`, `ACCOUNTS=https://accounts.lidl.com`, `CLIENT_ID=monsieurcuisineappcompanionclient`, `REDIRECT_URI=lidl-com.monsieur-cuisine.Companion://login/prod`, `SCOPE="openid profile offline_access"`, `KEY_ID=351756051523999`.

1. **Browser-Login durch den Nutzer** (OIDC Authorization Code mit PKCE S256):
   - Der Link geht auf `ACCOUNTS/connect/authorize?prompt=login&response_type=code&client_id…&redirect_uri…&scope…&code_challenge…&code_challenge_method=S256&state…&nonce…&CountryCode=DE&Language=de-DE`.
   - Nach Login und Captcha leitet Lidl auf `lidl-com.monsieur-cuisine.Companion://login/prod?code=…&state=…` um. Der Browser kann das nicht öffnen. Der Nutzer kopiert die Adresse (DevTools → Netzwerk, oder die Fehlermeldung „konnte nicht geöffnet werden“).
2. **Code einlösen:** `POST API_BASE/sso/token` (form: `grant_type=authorization_code`, `code`, `code_verifier`, `redirect_uri`, `client_id`). Das liefert die Lidl-Tokens `access_token`, `id_token` und `refresh_token`.
3. **App-Login (verschlüsselt):**
   - `GET API_BASE/api/v1/authkey/server/request-public-key` → `data.serverPublicKey` (Base64, DER).
   - Body `{"accessToken","idToken","clientId","companionAppId"}` mit AES-256-CBC/PKCS7 verschlüsseln, dazu einen zufälligen Schlüssel und eine zufällige IV erzeugen. Den Schlüssel per RSA PKCS1v15 mit dem Server-Key verschlüsseln.
   - `POST API_BASE/api/v2/users/login` mit JSON `{payload, iv}` (Base64). Header: `x-app-aes`=verschlüsselter Key, `x-key-id`, `x-encrypt-method: AES`, `x-request-id`=uuid, `device-type: iOS`, `appminorversion: 14204`, `accept-language: de-DE`.
   - Die Antwort `data.payload` / `data.iv` wird mit demselben AES-Key entschlüsselt. Sie enthält `data.accessToken` (Tecpal-JWT) und `data.user` (darin die userId für den Stream).
   - `companionAppId` ist eine einmal erzeugte UUID, die dauerhaft gespeichert wird.
4. **JWT erneuern:** Der JWT gilt etwa 1 h. `POST API_BASE/api/v1/token/refresh` mit `{"jwt":…}` und `authorization: Bearer <jwt>` liefert `jwt` bzw. `data.jwt`. Das klappt laut Autor auch nach Ablauf.
5. **Rückfall ohne Captcha:** `POST /sso/token` mit `grant_type=refresh_token` erneuert die Lidl-Tokens. Danach Schritt 3 erneut ausführen. **Der Lidl-Refresh-Token wird bei jeder Erneuerung getauscht** und muss sofort dauerhaft gespeichert werden.
6. Klappt beides nicht: `info.connection=false`, einen Datenpunkt `info.loginRequired=true` setzen und ins Log schreiben. Die WhatsApp-Meldung macht das Skript bei Christian.

Speicherung der Tokens: Sie wechseln ständig, deshalb nicht in `native` (eine Änderung startet den Adapter neu). Vorschlag: ein Adapter-Datenpunkt mit verschlüsseltem Inhalt (`this.encrypt`) oder eine Datei über `writeFileAsync` im eigenen Namespace. In der Umsetzung entscheiden und begründen. Tokens nie ins Log schreiben.

Admin-Ablauf (jsonConfig):
- Knopf „Lidl-Anmeldelink erzeugen“ (`sendTo` → Adapter erzeugt PKCE und merkt sich den Verifier, Antwort öffnet den Link).
- Textfeld „Weiterleitungs-Adresse einfügen“.
- Knopf „Anmelden“ (`sendTo` → Schritte 2 und 3).
- Kurze Anleitung im Panel, mit Bild in der README.

## Live-Status (gRPC, Server-Stream)

- Host `mc-grpc.tecpal.com:443` (TLS), Methode `/com.tecpal.grpc.status.server.StatusService/loginDeviceStatus`. Metadaten: `authorization: Bearer <JWT>`, `x-request-id: <uuid>`.
- Request `InOutRequest { int64 userId=1; string companionAppId=2; string companionAppModel=3; string companionAppName=4; }`. Model und Name ehrlich setzen, z. B. „ioBroker“ / „iobroker.monsieur-cuisine“.
- Antwort-Stream `DeviceStatusResponse { int64 userId=1; string deviceId=2; string hexCommand=3; int64 eventTimestamp=4; string iotConnectionStatus=5; string appConnectingId=6; string extraInfo=7; string deviceCustomName=8; string deviceModel=9; int64 deviceType=10; }`.
  - `iotConnectionStatus == "CONNECT"` heißt: Das Gerät ist online.
  - Beim Kochen kommen Meldungen etwa im Sekundentakt.
- Node: `@grpc/grpc-js` mit `makeServerStreamRequest`/`makeGenericClientConstructor` und eigener Protobuf-Kodierung (wie in `grpcstatus.py`), oder `@grpc/proto-loader` mit der `.proto`. Ohne Codegenerierung.
- **Keepalive:** 60 s Ping, 20 s Timeout, `keepalive_permit_without_calls`. Dazu ein Watchdog: Kommt zu lange nichts, baut der Adapter neu auf, mit frischem JWT. Bei sauberem Ende sofort neu verbinden, bei Fehlern mit wachsender Wartezeit (Backoff). Die Werte stehen in `const.py` und `coordinator.py` (`LIVE_WATCHDOG`, `LIVE_RETRY_*`).
- Nur das Modell MC3.0 wird ausgewertet. Andere Modelle einmal im Log melden und ihren Rohframe nur im Debug-Log ausgeben.

### Auswertung

Bevorzugte Quelle ist `extraInfo` (JSON). Zeitwerte stehen dort in **Millisekunden**:

- `commandType` (String): Zustand wie prepare, pause, running, done, stop …
- `cookMode` in App-Nummerierung: 1 turbo, 3 manuell, 4 dämpfen, 5 braten, 6 kneten, 17 waage
- `isPreHeat`, `isScaleState`, `isTurboRunningState`
- `temperature` / `temperatureValue`: Zieltemperatur. `temperatureUnit`.
- `speed` / `speedLevel`: Stufe, hier **kein** Doppelwert. `isMotorAnti`: Linkslauf.
- `isUpwardTimer`: Stoppuhr statt Countdown. Dazu `remainingTime`, `runningTime`, `totalTime`.
- `recipeID`, `recipeName`, `recipeImage`, `currentServingSizeId`, `stepIndex` (1-basiert), `totalStepIndex`
- `command`: Die App wertet nur `command == 1` aus.

Ergänzend der Hex-Rahmen `hexCommand` des MC3.0. Er beginnt mit `AA 00 25 02`, ist 38 Byte lang und hat feste Offsets. Bestätigt sind nur diese:
- Byte 10: Zieltemperatur-Index (0 aus, 1 = 37 °C, ab 2: 40 + (i−2)·5)
- Byte 16: Stufe ×2
- Byte 17: Richtung
- Byte 19: Betriebsart (Gerätenummerierung, siehe `DEVICE_MODE`)
- Byte 26/27: Restzeit Minuten/Sekunden

Felder, die schon aus `extraInfo` kommen, nicht überschreiben. Der TLV-Rahmen (`5A A5`) gehört zum MC0.5/Compact und ist für später gedacht.

Ist-Temperatur, Gewicht, Deckel und Fehlercode liefert der MC3.0 **nicht**.

### Rezeptschritte

- `GET API_BASE/api/v2/recipes/{id}` (Bearer JWT) → `recipe.servingSizes[].steps[]`. **api/v2**, nicht v1.
- Die Portionsgröße über `currentServingSizeId` wählen. Die ID passt auf `servingSizes[].id`, **nicht** auf `amount`. Rückfall: `defaultServingSizeId`, dann die erste Größe. Die Gesamtzahl der Schritte hängt an der Portionsgröße.
- Den Schritt über `step == stepIndex` finden, Rückfall `order == stepIndex−1`. Der Text kommt aus `description`, sonst aus `name`. Leerraum zusammenfassen und HTML entfernen, falls vorhanden.
- Pro Rezept-ID nur **einmal** laden und im Speicher halten. Höchstens 1 Anfrage pro Sekunde.

## Datenpunkte (Vorschlag)

| ID | Typ | Inhalt |
|---|---|---|
| `info.connection` | boolean | Cloud-Stream verbunden |
| `info.loginRequired` | boolean | Neuer Lidl-Login nötig |
| `device.online` | boolean | Gerät meldet CONNECT |
| `device.model`, `device.name` | string | aus dem Stream (deviceId nur gekürzt oder gar nicht, sie ist privat) |
| `status.state` | string | prepare/pause/running/done/stop/turbo/scale |
| `status.running` | boolean | läuft gerade |
| `status.finished` | boolean | Ereignis „fertig“: beim Übergang auf done auf true setzen, beim nächsten Start auf false. So können Skripte einfach darauf reagieren. |
| `status.mode` | string | Betriebsart |
| `status.targetTemperature` | number °C | |
| `status.speed` | number | |
| `status.direction` | string | rechts/links |
| `status.remainingTime`, `status.elapsedTime`, `status.totalTime` | number s | |
| `status.remainingTimeText` | string | mm:ss |
| `status.preheat`, `status.scaleActive`, `status.turbo` | boolean | |
| `recipe.id`, `recipe.name`, `recipe.image`, `recipe.servingSize` | | |
| `recipe.step`, `recipe.totalSteps` | number | |
| `recipe.stepText`, `recipe.stepName` | string | |
| `status.lastUpdate` | number ts | |
| `debug.lastFrame` | json | nur wenn in der Config aktiviert |

Rollen und Einheiten sauber setzen (Repo-Checker). Texte (Objektnamen, Admin) mindestens auf de/en, die übrigen Sprachen per `translate-adapter`.

## Ablauf der Umsetzung

1. Gerüst erzeugen, privates Repo anlegen, ersten Commit pushen. Vorher sagen, was gepusht wird.
2. Krypto und Login portieren, mit Unit-Tests (Krypto-Rundlauf, PKCE, Auswertung der Antworten).
3. gRPC-Stream mit Protobuf-Kodierung, Reconnect, Watchdog. Testen mit den Beispiel-Frames aus `tests/` der Vorlage.
4. Statusauswertung, Rezeptschritte, Datenpunkte.
5. Admin-Login-Ablauf. Christian meldet sich selbst an, Passwort und Captcha gibt er im Browser ein.
6. Test mit dem echten Gerät im dev-server: Rezept mit mehreren Schritten, manuelles Kochen, Gerät aus und wieder an, Adapter über Nacht laufen lassen (Token-Erneuerung).
7. Installation auf .59 per GitHub-URL. Vorher die Befehle zeigen, Arbeitsweise siehe `~/Developer/iobroker` am Mac bzw. die Memory-Notizen.
8. Später: Repo öffentlich, `repochecker`, Antrag fürs latest-Repo, Issue an MrVain74. Jeweils nur mit Freigabe.

## Risiken

- Die Schnittstelle ist inoffiziell und kann sich mit App-Updates ändern. Fehler deshalb sauber abfangen, ohne Absturzschleifen.
- Die Vorlage ist Alpha. Werte wie Stufe (×2 im Hex-Rahmen) und Betriebsarten sind teils nur an einem Gerät bestätigt. Rohframes im Debug-Modus mitschneiden und vergleichen.
- Nur das eigene Konto abfragen, mit schonenden Abständen.
