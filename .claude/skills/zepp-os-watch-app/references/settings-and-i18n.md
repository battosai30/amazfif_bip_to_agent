# Page Réglages, langues et polices

## Page Réglages (dans l'app Zepp)
- `app.json` : `module.setting = { path: "setting/index" }`.
- `AppSettingsPage({ build(props) { return View({...}, [ ... ]) } })` ; composants vus dans les modèles
  officiels : `View`, `Text`, `Button`, `TextInput` (`label`, `value`, `maxLength`, `subStyle`, `onChange`).
  Éviter les props non vues (ex. `placeholder`) et les enfants `null` (construire des tableaux).
- Stockage : `props.settingsStorage.getItem/setItem` ; côté téléphone `settingsLib.getItem` ;
  `onSettingsChange({ key })` déclenché à chaque `setItem` ⇒ pousser la config à la montre par `call`.
- Action ponctuelle depuis les réglages (ex. « Choisir un autre bouton ») : écrire une clé avec une
  valeur toujours différente (`Date.now()`) et la relayer à la montre.
- Choix exclusifs : rangée de `Button` colorés (pas de composant Select vérifié).

## Traductions
- Montre : `page/i18n/<langue>.po` (`msgid` / `msgstr`), `getText(key)` de `@zos/i18n`.
- Réglages : `setting/i18n/<langue>.po`, `gettext(key)` importé de `"i18n"`.
- `app.json` : `i18n` (nom de l'app par langue) + `defaultLanguage: "en-US"` (repli).
- Langues faites : fr-FR, en-US, de-DE, es-ES, it-IT. Astuce : clé `lang_code` dans chaque `.po` pour
  connaître la langue (envoyée à la destination dans `lang`).
- Vérifier automatiquement : chaque clé utilisée existe dans toutes les langues (cf. `scripts/harness`).
- Garder des phrases courtes (l'allemand est long) et ajuster la taille au lieu de couper.

## Polices
- TEXT `font: "fonts/Inter-Medium.ttf"` (chemin relatif au dossier d'assets de la cible) **[doc]**.
- Inter (OFL) via `npm pack @fontsource/inter` (WOFF) → TTF + sous-ensemble Latin avec fontTools
  (`pyftsubset`, ~45 Ko). Garder la licence dans le dépôt.
- Ajustement de taille : table de largeurs générée (`scripts/gen_metrics.py`), choisir la plus grande taille
  qui tient (`fit.js` : `fitBlock`, `fitLine`).
