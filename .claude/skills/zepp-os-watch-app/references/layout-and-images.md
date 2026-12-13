# Mise en page, images et centrage

## Écran Bip Max
- 432 × 514 px, carré à coins arrondis (rayon 106) **[doc / devices.json]**. Plateforme `st: "s"`.
- `getDeviceInfo()` (`@zos/device`) donne `width`, `height` **[doc]**.
- Barre système (nom de l'app + heure) en haut : ~70 px. `setStatusBarVisible(false)` (`@zos/ui`,
  écrans carrés seulement, API 2.0) la masque **[doc ; masquage observé sur captures]**.

## Le piège du redimensionnement (cause de 5 itérations ratées)
- **Compilation** **[vérifié dans le code de `@zeppos/zpm`]** : les images sont redimensionnées de
  `designWidth` vers la largeur de l'écran (`[RESIZE]`). `designWidth` absent ⇒ largeur de l'écran
  (pas de redimensionnement) ; 480 ⇒ ×0,9 sur la Bip Max. L'icône d'app n'est jamais redimensionnée.
- **Affichage** **[vérifié montre, 3 captures identiques avec designWidth 432 puis 480]** : la montre
  affiche l'app réduite autour du centre — horizontalement `x' = 0,9·x + 21,6`, verticalement
  ≈ `y' = 0,876·y + 30` — pour **les boîtes, textes et formes** (FILL_RECT, TEXT, ARC…).
  Une pastille déclarée 240 px s'affiche en 216.
- **Les images sont dessinées à leur taille réelle**, ancrées au coin haut-gauche de leur boîte
  (elle-même réduite). Si l'image est plus grande que la boîte réduite, elle déborde vers la droite et
  le bas ⇒ **décalage du centre proportionnel à la taille de l'image** (icônes presque centrées, grosse
  sphère décalée de 10–20 px).
- Conséquence pratique (cohérente avec le modèle Zepp `designWidth: 480`) : **dessiner les images à la
  taille utilisée dans le code** (unités de l'app) ; la compilation les réduit ×0,9 comme l'affichage
  réduit leur boîte ⇒ boîte et image restent alignées. Utiliser des tailles multiples de 10 (×0,9 entier).
  ⚠ Ne pas déclarer dans le code la taille finale d'une image dessinée plus grande. **[correctif
  appliqué, confirmation sur capture en attente]**
- Bilan de taille : un élément « 100 unités » fait ~90 px à l'écran ; l'app occupe en pratique
  ~389 × 450 px centrés.

## Mesurer une capture d'écran (indispensable)
- Demander une capture (432×514 exact), pas une photo.
- `scripts/measure_screenshot.py capture.png` : ajuste un cercle sur le bord de l'orbe (gradient),
  boîte des pixels blancs (icône), boîte de la pastille gris foncé, lignes de texte.
- Comparer à la position attendue **après** la transformation ci-dessus, pas aux coordonnées du code.
- Recaler le modèle sur des **bords nets** (FILL_RECT) plutôt que sur des textes (métriques de police).

## Autres règles de mise en page
- Centrer horizontalement par `CX = W/2` ; textes en pleine largeur `x:0, w:W, align_h: CENTER_H`.
- Garder ≥ 10 unités entre l'orbe (avec sa déformation animée) et le titre.
- Texte secondaire sur **une ligne** (`text_style: ELLIPSIS`) quand un bouton est en dessous, sinon il
  passe dessous (vu sur la montre).
- Bas d'écran : éviter les coins (rayon 106) ; une pastille de 270 px centrée tient jusqu'à ~8 px du bas.
