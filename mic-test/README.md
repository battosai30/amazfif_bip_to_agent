# Test Audio — Amazfit Bip Max (Zepp OS)

Mini-app de validation :
1. enregistre 5 s au micro en Opus (`@zos/media` → Recorder, permission `device:os.mic`) — ✅ validé sur Bip Max ;
2. lit le fichier sur la montre et l'envoie au **téléphone** par morceaux base64 (messagerie BLE ZML) ;
3. le téléphone (`app-side/`) reconstitue l'audio et, si `WEBHOOK_URL` est renseigné, le poste en JSON
   (`{source, format, size, audio_base64}`) vers ce webhook (ex. n8n).

- **« TRANSFERT MONTRE->TÉL OK »** → l'audio arrive entier sur le téléphone.
- **« Webhook: HTTP 200 »** → il arrive aussi sur ton serveur.
- Tout message **« ÉCHEC … »** → recopie-le, il dit où ça bloque.

## Webhook (optionnel)
Dans `app-side/index.js`, renseigne `WEBHOOK_URL` (ex. un webhook n8n en POST), puis relance `zeus preview`.

## Prérequis
- Node.js ≥ 14
- `npm i -g @zeppos/zeus-cli`
- Un compte Zepp (le même que dans l'app Zepp du téléphone)

## Installer sur la montre
1. **Activer le mode développeur** dans l'app Zepp : Profil → Paramètres → À propos → tapoter 7 fois le logo Zepp.
2. Sur le PC :
   ```bash
   cd mic-test
   npm install        # installe aussi @zeppos/zml
   zeus login
   zeus preview
   ```
   Choisis la cible proposée pour la Bip Max (écran carré 432×514).
   Un QR code s'affiche dans le terminal.
3. Dans l'app Zepp : Profil → ta montre → tout en bas **Mode développeur** → **Scanner** → scanne le QR code.
4. Ouvre « Test Audio » sur la montre, appuie sur **Enregistrer + envoyer** et parle 5 s.
   Garde le téléphone à proximité, app Zepp ouverte en arrière-plan.

## Notes
- `appId` (1090001) est une valeur de test. Si `zeus preview` le refuse, crée une app sur la
  console développeur Zepp et remplace `appId` dans `app.json` par celui qu'elle te donne.
- Permission micro : `device:os.mic` (déclarée dans app.json et demandée au lancement du test).
