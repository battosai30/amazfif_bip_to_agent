# Test Micro — Amazfit Bip Max (Zepp OS)

Mini-app qui vérifie si une app tierce peut enregistrer le micro de la montre.
Elle enregistre 5 s en Opus (`@zos/media` → Recorder), puis affiche la taille du fichier.

- Écran **« OK ! Fichier: N octets / LE MICRO MARCHE »** → on peut construire l'app vocale.
- Tout message **« ÉCHEC … »** → recopie-le, il dit où ça bloque.

## Prérequis
- Node.js ≥ 14
- `npm i -g @zeppos/zeus-cli`
- Un compte Zepp (le même que dans l'app Zepp du téléphone)

## Installer sur la montre
1. **Activer le mode développeur** dans l'app Zepp : Profil → Paramètres → À propos → tapoter 7 fois le logo Zepp.
2. Sur le PC :
   ```bash
   cd mic-test
   npm install
   zeus login
   zeus preview
   ```
   Choisis la cible proposée pour la Bip Max (écran carré 432×514).
   Un QR code s'affiche dans le terminal.
3. Dans l'app Zepp : Profil → ta montre → tout en bas **Mode développeur** → **Scanner** → scanne le QR code.
4. Ouvre « Test Micro » sur la montre, appuie sur **Enregistrer 5 s** et parle.

## Notes
- `appId` (1090001) est une valeur de test. Si `zeus preview` le refuse, crée une app sur la
  console développeur Zepp et remplace `appId` dans `app.json` par celui qu'elle te donne.
- Permissions : la doc Zepp ne liste aucune permission pour le Recorder ; on n'en déclare donc aucune.
  Si l'écran affiche une erreur de permission, c'est la piste à creuser.
