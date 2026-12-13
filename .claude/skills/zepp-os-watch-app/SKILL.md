---
name: zepp-os-watch-app
description: Développer une mini-app Zepp OS (montres Amazfit, en particulier Bip Max / écrans carrés) — page montre, Side Service téléphone, page Réglages, micro, transfert audio, webhooks, i18n, visuels et animations. À utiliser dès qu'on crée, modifie, débogue ou met en page une app Amazfit / Zepp OS, qu'on lit une capture d'écran de la montre, ou qu'on prépare des images pour elle.
---

# Coder une app Zepp OS (Amazfit Bip Max)

Ce skill condense ce qui a été appris en construisant « Voix Agent » (message vocal montre → agent IA).
Le code de référence est dans `examples/voix-agent/` (page montre, Side Service, Réglages, contrat HTTP). Chaque point indique s'il est **[vérifié montre]** (observé sur la vraie Bip Max),
**[doc]** (documentation officielle docs.zepp.com) ou **[à confirmer]**.

## Règles d'or

1. **Ne jamais affirmer qu'une montre/API convient sans vérifier.** Chercher l'`API_LEVEL` dans la liste
   officielle des appareils (`docs.zepp.com/docs/reference/related-resources/device-list/`) ou dans
   `https://upload-cdn.zepp.com/zeppos/devkit/zeus/v1/devices.json` (champ `voice` = micro présent).
   Bip 5 = API 2.1 (pas de micro pour les apps) ; Bip Max = API 4.4 / Zepp OS 6.0, `voice: true`.
2. **Les types `@zeppos/device-types` sont incomplets** (pas de `@zos/media`, `setStatusBarVisible`,
   `getTextLayout`, `anim_status`…). En cas d'absence, vérifier la doc avant de conclure qu'une API n'existe pas.
3. **On ne peut pas compiler ici** (lancer zeus/zpm a été refusé dans cet environnement) : vérifier
   par `node --check`, par le banc d'essai `scripts/harness` et par des maquettes Pillow, puis demander
   une **capture d'écran** (et non une photo) à l'utilisateur.
4. **Avant d'analyser une capture, vérifier que la bonne version tourne** : comparer pixel à pixel avec
   la capture précédente (`scripts/compare_screenshots.py`). Un écran identique = ancienne build installée
   (`git log -1 --oneline` dans `app`, `git pull`, relancer `zeus preview`).
5. **Toujours donner des commandes complètes et adaptées au dossier courant** (l'utilisateur est sous
   Windows : `&&` n'existe pas dans PowerShell 5.1 → lignes séparées ou `;`).

## Démarrage rapide

- Projet v3 : `app.json` (`configVersion: "v3"`), `app.js`, `page/…/index.page.js`, `app-side/index.js`,
  `setting/index.js`, `assets/<target>.<st>/…`, `page/i18n/*.po`, `setting/i18n/*.po`.
- Modèles officiels livrés avec `@zeppos/zeus-cli` (`npm pack @zeppos/zeus-cli`) :
  `private-modules/zeppos-app-utils/dist/public/template/os4.0/app/{hello-world,todo-list,fetch-api…}`.
  Exemples ZML (transfert, requêtes, réglages) : `npm pack @zeppos/zml` → `examples/helloworld3`.
- Installer sur la montre : mode développeur de l'app Zepp (Profil › Paramètres › À propos › 7 taps
  sur le logo), puis `zeus login`, `zeus preview -t "Amazfit Bip Max"` (le nom = nom produit), scanner
  le QR (Profil › montre › Mode développeur).

## Références (à lire selon le besoin)

| Fichier | Quand |
|---|---|
| `references/layout-and-images.md` | Toute mise en page, images, centrage, `designWidth`, plein écran, mesures de capture |
| `references/assets-pipeline.md` | Générer des images/animations : 256 couleurs, tramage, IMG_ANIM, poids |
| `references/device-apis.md` | Micro, fichiers, vibration, boutons, écran, stockage, temps, widgets |
| `references/messaging-and-network.md` | Montre ↔ téléphone (ZML), transfert audio, fetch, délais, webhooks |
| `references/settings-and-i18n.md` | Page Réglages (app Zepp), traductions `.po`, polices |
| `references/testing.md` | Banc d'essai Node (mocks stricts), maquettes, vérifications avant livraison |

## Fichiers embarqués

| Fichier | Rôle |
|---|---|
| `examples/voix-agent/` | App complète de référence : `page/index.page.js` (UI, enregistrement, envoi par morceaux), `page/fit.js` (ajustement du texte), `app-side/index.js` (webhook, polling), `setting/index.js`, `app.json`, `ARCHITECTURE.md` |
| `scripts/gen_assets.py <assets/gt.s>` | Génère orbes animées, halos, icônes, pastille (256 couleurs tramées) |
| `scripts/gen_metrics.py <fonts> <metrics.js>` | Table de largeurs d'une police pour `fit.js` |
| `scripts/harness/` | Banc d'essai Node : mocks stricts `@zos/*` + ZML, minuteries simulées (`APP_DIR=… npm test`) |
| `scripts/measure_screenshot.py` | Mesure orbe / icône / pastille / textes sur une capture |
| `scripts/compare_screenshots.py` | Vérifie qu'une nouvelle version est bien installée |
