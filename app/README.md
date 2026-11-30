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
Design « aurore », plein écran (barre système masquée, horloge discrète en haut).
L'orbe est **vivante** : animations natives image par image (`IMG_ANIM`, 20 images en boucle).

| État | Orbe | Détails |
|---|---|---|
| Repos | aurore corail / magenta / violet qui ondule, halo qui respire | micro, consigne, destination ; « Dernière réponse » |
| Enregistrement | forme liquide rouge-orangé qui se déforme | halo qui suit la voix (3 intensités), chrono |
| Envoi | tourbillon indigo / cyan | anneau de progression puis rotation pendant la transmission |
| Attente (`accepted`) | tourbillon indigo / cyan | « L'agent réfléchit… » |
| Envoyé | orbe verte fixe + coche | retour au repos après 2,5 s |
| Échec | orbe rouge fixe + « ! » | message court + « Réessayer » (renvoie le même audio) |

Le halo « suit la voix » en mesurant la croissance du fichier Opus pendant l'enregistrement
(débit plus élevé quand on parle). Si l'enregistreur n'écrit le fichier qu'à la fin, le halo reste calme.

**Écran réponse** : plein écran, police Inter, taille ajustée automatiquement à la longueur
(52 px pour une réponse courte, jusqu'à 28 px pour 140 caractères), apparition en fondu.
« Répondre » (maintien ou appui selon le mode) pour enchaîner ; toucher l'écran ou BACK pour fermer.

**Bouton physique** : la première fois, « Quel bouton ? » → appuie sur celui à utiliser.
Pour en changer : réglages dans l'app Zepp › « Choisir un autre bouton » (la montre repose la question).

**Langues** : français, anglais, allemand, espagnol, italien (montre et réglages), selon la langue
du système ; anglais par défaut. La langue est transmise à la destination (`lang`).

## Visuels et police
- Images générées par `tools/gen_assets.py` (orbes animées, halos, icônes, pastille, icône d'app) :
  `pip install pillow numpy && python3 tools/gen_assets.py`.
  La montre affiche les PNG transparents en **palette 256 couleurs** : le script réduit lui-même
  chaque image à 256 couleurs avec tramage (aucun palier visible).
- `designWidth` = 480. La montre affiche l'app réduite x0,9 et l'outil Zepp réduit les images x0,9 :
  le code déclare donc pour chaque image la taille de son fichier source (orbe 260, halo 400, etc.).
- Police **Inter** (SIL Open Font License, voir `fonts-license/Inter-OFL.txt`), réduite aux
  caractères latins / français. Table de largeurs pour l'ajustement du texte :
  `pip install fonttools && python3 tools/gen_metrics.py`
