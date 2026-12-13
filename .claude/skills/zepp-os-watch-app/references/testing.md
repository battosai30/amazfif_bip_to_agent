# Vérifier avant de livrer

Impossible de compiler ou d'exécuter sur la montre depuis l'environnement : multiplier les garde-fous.

1. **Syntaxe** : copier chaque fichier en `.mjs` et `node --check`.
2. **Banc d'essai** `scripts/harness` (`npm install && npm test`) : esbuild remplace `@zos/*` et ZML par des
   mocks **stricts** (exception si constante/option `undefined`, IMG_ANIM sans paramètre requis, mauvais
   type pour `ANIM_STATUS`), horloge et minuteries simulées. Scénarios : maintien/bascule, boutons,
   réponse, erreur, réessai, attente, durée max, trop court, langues, clés de traduction.
   ⚠ Partager l'état des mocks via `globalThis` (esbuild embarque une copie des mocks dans le bundle).
   ⚠ `setProperty(prop.TEXT)` doit écrire dans `props.text` dans le mock.
   Rejouer avec d'autres langues (`globalThis.__lang`) : aucun plantage attendu.
3. **Images** : ≤ 256 couleurs chacune, tailles multiples de 10, caractères présents dans la police.
4. **Maquette fidèle** (Pillow, vraies images et police, mêmes coordonnées) ; GIF pour les animations.
5. **Webhook** : `curl` avec une enveloppe factice.
6. **Après test utilisateur** : capture d'écran → `scripts/compare_screenshots.py` (bonne version ?) →
   `scripts/measure_screenshot.py` (positions mesurées vs attendues après réduction ×0,9).
7. Être honnête dans le compte rendu : ce qui est vérifié, ce qui ne l'est pas.
