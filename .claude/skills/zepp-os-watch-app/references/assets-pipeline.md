# Pipeline des visuels

## Ce que la montre fait des PNG **[vérifié dans le code de `@zeppos/zpm`]**
- Conversion `png2tga` : PNG **avec transparence → TGA palette 8 bits (L8 + palette ARGB, 256 couleurs)** ;
  sans transparence → RGB565. Puce Bip Max « ZPS » → format VGLite.
- Un dégradé riche réduit naïvement à 256 couleurs fait des **paliers** visibles. Donc :
  - pré-réduire soi-même à ≤ 256 couleurs RGBA avec **tramage Floyd–Steinberg** (palette MEDIANCUT de
    l'intérieur opaque, bord semi-transparent ramené à quelques teintes × 3 niveaux d'alpha) —
    voir `quantize256()` dans `scripts/gen_assets.py` ;
  - halos d'une seule teinte : RGB constant + canal alpha seul (≤ 256 valeurs, aucun palier) ;
  - icônes blanches avec ombre : postériser gris × alpha sur 16 niveaux chacun.
- Vérifier : aucune image > 256 couleurs (`Image.getcolors`).
- Poids sur la montre ≈ 1 octet/pixel + 1 Ko ; 60 images 260² ≈ 4 Mo (installation plus longue).

## Animations
- **`IMG_ANIM`** (API 2.0) **[doc ; rendu observé sur captures]** : `anim_path` (dossier dans
  `assets/<target>.<st>/`), `anim_prefix`, `anim_ext: "png"`, `anim_fps`, `anim_size` (nb d'images),
  `repeat_count: 0` (infini), `anim_status`. Fichiers `prefix_0.png … prefix_{n-1}.png`.
  Démarrer/arrêter : `w.setProperty(prop.ANIM_STATUS, anim_status.START|STOP)` (`anim_status` importé
  de `@zos/ui`). `anim_path`, `anim_prefix`… ne sont pas modifiables ⇒ un widget par animation,
  masqué/arrêté quand inutile. Mettre une image fixe dessous en secours.
- Boucles parfaites : fréquences temporelles **entières** sur t ∈ [0,1).
- **Animation de propriétés** `setProperty(prop.ANIM, { anim_steps:[{anim_prop: prop.ALPHA|X|Y|W|H,
  anim_from, anim_to, anim_duration, anim_rate:"easeinout"}], anim_fps, anim_complete_func })` **[doc,
  exemple sur TEXT ; effet sur IMG à confirmer]**. Envelopper dans try/catch.
- **Mise à jour partielle `setProperty(prop.MORE, {y, h})` d'un FILL_RECT : sans effet observé**
  (barres figées) **[vérifié montre]** ⇒ passer toutes les propriétés (ex. ARC : x, y, w, h, radius,
  start_angle, end_angle, line_width, color) ou préférer IMG_ANIM. `MORE {src}` sur IMG fonctionne.
- Animer en JS : `setTimeout` en chaîne (fonctionne, chrono observé) ; une boucle ~70 ms max.

## Générateurs du dépôt
- `scripts/gen_assets.py` (Pillow + numpy) : orbes « aurore » (blobs gaussiens, tourbillon, filaments,
  profondeur, liseré, reflet), halos, icônes, pastille, icône d'app 248 px.
- `scripts/gen_metrics.py` (fontTools) : largeurs des glyphes Inter → `metrics.js` pour ajuster le texte.
- Toujours produire une **maquette / GIF** avec les vraies images avant de livrer (montrer à l'utilisateur).
