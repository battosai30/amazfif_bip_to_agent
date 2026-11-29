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
- **Pour parler, j'utilise…** : l'écran ou un bouton de la montre.
- **Comment ?** : je reste appuyé (push-to-talk) ou 1 appui démarre / 1 appui arrête.
- **Durée maximale** : 3 à 120 s (30 s par défaut).
- **URL du webhook** + en-tête d'authentification optionnel.

Destination d'exemple (n8n Opens, répond par un écho) :
`https://n8nprod.open-s.fr/webhook/voix-agent-echo-5d1b8e`

## Sur la montre
- Gros bouton micro : orange au repos, rouge avec anneau de progression pendant l'enregistrement,
  gris pendant l'envoi ; halo vert quand la réponse arrive.
- Le bouton à l'écran fonctionne dans tous les modes.
- **Bouton physique** : la première fois, l'app demande « Quel bouton ? » → appuie sur celui à utiliser,
  il est mémorisé. « Changer de bouton » (en bas de l'écran) pour recommencer.
- Vibration au début et à la fin de l'enregistrement, puis à la réception de la réponse.
- Affichage : « Réponse » + carte texte, « Envoyé ✓ », « L'agent réfléchit… » (attente `poll_url`), ou « Échec ».
