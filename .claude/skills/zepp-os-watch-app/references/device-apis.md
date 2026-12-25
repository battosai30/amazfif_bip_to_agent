# API côté montre

## Micro (enregistrement) **[vérifié montre]**
```js
import { create, id, codec } from "@zos/media";      // API_LEVEL ≥ 3.0
const rec = create(id.RECORDER);
rec.setFormat(codec.OPUS, { target_file: "data://voice.opus" });
rec.start(); /* … */ rec.stop();
```
- **Permission obligatoire dans `app.json` : `"device:os.mic"`** (absente de la doc ; trouvée via
  l'erreur `PERMISSION DENIED device:os.mic`). Sans elle, `create()` lève l'exception.
- **Ce n'est pas un fichier `.opus` standard** : suite de `[taille uint32 BE][4 octets][paquet Opus]`, 16 kHz mono
  (exemple officiel `docs.zepp.com/docs/guides/faq/opus-to-mp3`). À remettre en Ogg avant toute transcription :
  voir `hermes-plugin/bipwatch/zepp_opus.py` du dépôt Voix Agent.
- Effacer le fichier (`rmSync({ path })`) avant chaque enregistrement : le Recorder le réécrirait sans le raccourcir
  (rapporté par un projet tiers), et un message court garderait la fin du précédent.
- Opus ≈ 15 kbit/s : 5 s ≈ 9,7 Ko. Statut pendant l'enregistrement : `getStatus()` = 2.
- Halo « qui suit la voix » : mesurer la croissance du fichier (`statSync`) pendant l'enregistrement
  **[à confirmer : dépend de l'écriture progressive]**.
- Permission à l'exécution : `queryPermission` / `requestPermission` (`@zos/app`) — résultat 2 = accordé.

## Fichiers (`@zos/fs`) **[vérifié montre]**
- `statSync({ path })` → `{ size }` ; `openSync({ path, flag: O_RDONLY })`, `readSync({ fd, buffer })`,
  `closeSync({ fd })`. Chemins relatifs au dossier `data` de l'app.

## Entrées
- Tactile : `widget.addEventListener(event.CLICK_DOWN | CLICK_UP | MOVE_OUT, cb)` — maintien « push-to-talk ».
- Boutons physiques : `onKey({ callback: (key, ev) => boolean })` (`@zos/interaction`), événements
  `KEY_EVENT_PRESS / RELEASE / CLICK / LONG_PRESS / DOUBLE_CLICK`, retourner `true` pour bloquer l'action
  système. Les noms `KEY_UP/DOWN/SELECT/HOME/SHORTCUT` ne correspondent pas aux 2 boutons visibles :
  **faire apprendre le bouton** (premier appui mémorisé) plutôt qu'afficher une liste. `offKey()` au destroy.

## Divers
- Vibration : `new Vibrator().start({ mode: VIBRATOR_SCENE_SHORT_STRONG | VIBRATOR_SCENE_NOTIFICATION })`.
- Écran : `setPageBrightTime({ brightTime })`, `pauseDropWristScreenOff({ duration: 0 })`, `reset…`.
- Heure : `new Time()` (`@zos/sensor`) `.getHours() .getMinutes() .onPerMinute(cb)`.
- Stockage : `localStorage.setItem/getItem(key, défaut)` (`@zos/storage`).
- Mesure de texte système : `getTextLayout(text, { text_size, text_width, wrapped })` (ignore les polices
  personnalisées ⇒ table de largeurs maison, cf. `examples/voix-agent/page/fit.js`).
- Widgets utiles : TEXT (`font`, `line_space`, `text_style` WRAP/ELLIPSIS), IMG (`alpha`, `auto_scale`),
  CIRCLE (`alpha`), ARC (0° = 3 h), FILL_RECT (`radius`), IMG_ANIM.
- Caractères : vérifier que chaque caractère affiché existe dans la police embarquée (« ✓ », « ● »,
  « → » absents d'un sous-ensemble Latin).
