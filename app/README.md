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
Design « orbe », plein écran (barre système masquée, horloge discrète en haut) :

| État | Orbe | Détails |
|---|---|---|
| Repos | corail, halo qui respire | micro, consigne, destination ; pastille « Dernière réponse » |
| Enregistrement | rouge, halo rapide | barres de voix animées, chrono |
| Envoi | bleue | anneau de progression puis rotation pendant la transmission |
| Attente (`accepted`) | violette | trois points qui pulsent |
| Envoyé | verte | coche, retour au repos après 2,5 s |
| Échec | rouge sombre | message + « Réessayer » (renvoie le même audio) |

**Écran réponse** : plein écran, police Inter, taille ajustée automatiquement à la longueur
(52 px pour une réponse courte, jusqu'à 28 px pour 140 caractères), apparition en fondu.
« Répondre » (maintien ou appui selon le mode) pour enchaîner ; toucher l'écran ou BACK pour fermer.

**Bouton physique** : la première fois, « Quel bouton ? » → appuie sur celui à utiliser.
« Changer de bouton » (sous la consigne) pour recommencer.

## Visuels et police
- Images générées par `tools/gen_assets.py` (orbes, halos, icônes, pastille, icône d'app) :
  `pip install pillow numpy && python3 tools/gen_assets.py`
- Police **Inter** (SIL Open Font License, voir `fonts-license/Inter-OFL.txt`), réduite aux
  caractères latins / français. Table de largeurs pour l'ajustement du texte :
  `pip install fonttools && python3 tools/gen_metrics.py`
