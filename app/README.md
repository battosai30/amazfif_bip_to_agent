# Voix Agent — Amazfit Bip Max (Zepp OS 4.x)

Envoie un message vocal depuis la montre vers **une** destination (webhook) qui transcrit et traite.
Contrat HTTP et décisions : [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md).

## Installer
```bash
npm i -g @zeppos/zeus-cli
cd app
npm install
zeus login
zeus preview          # puis scanner le QR code : app Zepp > ta montre > Mode développeur
```

## Configurer (app Zepp sur le téléphone)
App Zepp > Profil > ta montre > **Voix Agent** > **Réglages** :
- **Déclenchement** : bouton à l'écran ou bouton physique.
- **Mode** : rester appuyé (push-to-talk) ou 1 appui démarre / 1 appui arrête.
- **Bouton physique** : UP / DOWN / SELECT / HOME / SHORTCUT.
- **Durée maximale** : 3 à 120 s (30 s par défaut).
- **URL du webhook** + en-tête d'authentification optionnel.

Destination d'exemple (n8n Opens, répond par un écho) :
`https://n8nprod.open-s.fr/webhook/voix-agent-echo-5d1b8e`

## Sur la montre
- Le bouton à l'écran fonctionne toujours. Le bouton physique choisi n'est intercepté qu'en mode « Bouton physique ».
- Vibration au début et à la fin de l'enregistrement, puis à la réception de la réponse.
- Affichage : « Réponse » + texte court, « Envoyé ✓ », « L'agent réfléchit… » (attente `poll_url`), ou « Échec ».
- **Ligne grise en bas** : nom et événement de chaque bouton physique pressé
  (`Touche UP · PRESS`…). Sert à repérer quel bouton la montre laisse à l'app.
