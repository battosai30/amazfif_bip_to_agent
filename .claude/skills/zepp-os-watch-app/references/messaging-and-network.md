# Montre ↔ téléphone ↔ réseau

## Architecture
- La Bip Max n'a pas de réseau pour les apps : le **Side Service** (dans l'app Zepp du téléphone) fait
  les requêtes. Montre ↔ téléphone par Bluetooth via **ZML** (`@zeppos/zml`).
- `app.json` : `targets.<t>.module["app-side"] = { path: "app-side/index" }`, permission `device:os.ble`.

## ZML **[vérifié montre]**
```js
// app.js
import { BaseApp } from "@zeppos/zml/base-app"; App(BaseApp({}));
// page
import { BasePage } from "@zeppos/zml/base-page";
Page(BasePage({ build() {…}, onCall(data) {…} }));         // this.request({method, params}, {timeout})
// app-side
import { BaseSideService, settingsLib } from "@zeppos/zml/base-side";
AppSideService(BaseSideService({ onRequest(req, res) { res(null, data); }, onSettingsChange({ key }) {…} }));
```
- Téléphone → montre : `this.call({ method, params })` → `onCall(data)` de la page.

## Transfert audio **[vérifié montre : 9698/9698 octets en ~4,2 s]**
- La doc ne dit pas comment lire côté téléphone un fichier reçu par TransferFile ⇒ **découper le fichier
  en morceaux base64 de 3000 octets** (multiple de 3 : les morceaux se concatènent) et les envoyer par
  `request` (`audio.begin` / `audio.chunk` / `audio.end`). Encodeur base64 maison sur la montre.

## Réseau côté téléphone
- `fetch({ url, method, headers, body })` global ; corps **texte** (JSON) ; `res.body` peut être une
  chaîne ou un objet ⇒ `typeof body === "string" ? JSON.parse(body) : body`.
- **Délai ~10 s** par requête (rapporté) ⇒ contrat asynchrone : `{status:"accepted", poll_url}` puis
  interrogation périodique ; sinon `{status:"done", reply}` en < 8 s.
- **Ne jamais faire attendre un `request` de la montre sur un appel réseau** : son délai expire et l'app affiche à tort
  « Téléphone injoignable » alors que la destination travaille. Accuser réception aussitôt (`res(null, {state:"pending"})`),
  puis pousser le résultat (`this.call`) **et** le laisser à disposition (`result.get`), que la montre redemande.
- Réessayer avec le **même `id`**, sinon l'agent travaille deux fois (voire s'interrompt lui-même).
- Écran éteint, le système ferme l'app après 10 s : mémoriser l'attente dans `localStorage`, la reprendre dans `build()`,
  et `setWakeUpRelaunch({ relaunch: true })` (`@zos/display`) pendant l'attente.
- Ne jamais envoyer de secrets à la montre (config publique sans jeton).

## Contrat v1 (`examples/voix-agent/ARCHITECTURE.md`)
- POST JSON `{ v, id, ts, source, device, lang, audio:{format, encoding, size, duration_ms, data} }`.
- Réponses : `done`+`reply` (≤ 140 car.), `accepted`+`poll_url`, `error`, tout autre 2xx = « Envoyé ».
- Erreurs du téléphone en **codes** (`no_url`, `network`, `http`+`status`, `incomplete`, `session`,
  `timeout`) traduits sur la montre.
- Tester un webhook n8n depuis l'environnement avec `curl` et un faux audio avant de demander un test montre.
