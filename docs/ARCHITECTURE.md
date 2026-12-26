# Architecture — Amazfit Bip Max → agent IA

État : **v1 codée** dans [`app/`](../app) — à tester sur la montre.
Validé sur montre : enregistrement micro (`device:os.mic`) et transfert audio montre → téléphone → webhook n8n.

## Vue d'ensemble

```
MONTRE (Zepp OS 4.x)           TÉLÉPHONE (Side Service, app Zepp)        AGENTS (1 à 4)
- capture audio (Opus)  ─BLE─▶ - reçoit l'audio (morceaux base64)  ─HTTPS─▶ webhook : n8n, Paperclip,
- modes d'enregistrement       - envoie à l'agent choisi sur la montre       Hermes, autre…
- affiche la réponse    ◀───── - attend / interroge la réponse       ◀─────  transcrit + traite
  courte + vibration           - page Réglages (dans l'app Zepp)
```

## Décisions

| # | Sujet | Décision |
|---|---|---|
| D1 | Mode d'enregistrement | Choisi par l'utilisateur dans les Réglages : bouton écran ou bouton physique, en maintien (push-to-talk) ou bascule (1 appui démarre, 1 appui arrête). Durée max + vibration début/fin. |
| D2 | Agents | **Jusqu'à 4 agents** dans les Réglages (nom, URL, jeton). Sur la montre, toucher le nom affiché sous l'orbe passe au suivant ; le choix est mémorisé. L'écran réponse porte le nom de celui qui a parlé, et « Répondre » s'adresse à lui. La montre ne reçoit que les noms. |
| D3 | Transcription | **Faite par chaque destination.** L'app envoie uniquement l'audio. Une destination qui n'accepte que du texte (ex. Paperclip) a besoin d'un intermédiaire qui transcrit (ex. un workflow n8n devant). |
| D4 | Réponse | Optionnelle. Si la destination renvoie un texte court, il s'affiche sur la montre (avec vibration) ; sinon « Envoyé ✓ ». La concision est de la responsabilité de la destination. |
| D5 | Contrat | Un format JSON unique et versionné (ci-dessous), commun à toutes les destinations. |

APIs Zepp OS repérées (types officiels, à tester sur la montre) :
- écran maintenu : événements widget `CLICK_DOWN` / `CLICK_UP` (`@zos/ui`) ;
- bouton physique : `onKey` avec `KEY_EVENT_PRESS` / `KEY_EVENT_RELEASE` / `KEY_EVENT_CLICK` (`@zos/interaction`).
  À vérifier : quel bouton de la Bip Max est utilisable par l'app (l'un sert probablement de « retour »).
- À vérifier : lancer l'app directement depuis un bouton physique (raccourci système).

## Contrat HTTP v1

### Requête (téléphone → destination)

`POST <url configurée>` — `Content-Type: application/json` — en-tête d'authentification optionnel (nom + valeur configurés).

```json
{
  "v": 1,
  "id": "1764400000000-ab12",
  "ts": "2026-11-29T08:54:00.000Z",
  "source": "zepp",
  "device": "Amazfit Bip Max",
  "lang": "fr-FR",
  "audio": {
    "format": "opus",
    "encoding": "base64",
    "size": 9698,
    "duration_ms": 5000,
    "data": "<base64>"
  }
}
```

`lang` : langue de la montre (fr-FR, en-US, de-DE, es-ES, it-IT) — permet à l'agent de répondre dans la même langue.

### Réponses acceptées (destination → téléphone)

| Réponse | Effet sur la montre |
|---|---|
| `{"status":"done","reply":"Texte court"}` | affiche `reply` + vibration |
| `{"status":"accepted","poll_url":"https://…","retry_after_ms":2000}` | le téléphone interroge `poll_url` (GET) jusqu'à `done` / `error` ou 10 min |
| `{"status":"error","reply":"message"}` | affiche l'erreur |
| tout autre 2xx (y compris corps vide / non JSON) | « Envoyé ✓ » |
| non-2xx / réseau | « Échec » + code |

Règles :
- `reply` : texte brut, **≤ 140 caractères conseillés** (tronqué au-delà sur la montre).
- La montre n'attend jamais la destination : le téléphone accuse réception aussitôt, puis pousse le résultat ; la montre le
  redemande toutes les 4 s (`result.get`), et à la réouverture si l'app s'est fermée entre-temps.
- « Réessayer » renvoie le **même `id`** : une destination qui connaît déjà cet `id` ne doit pas relancer le travail.
- Répondre en **moins de ~8 s** (limite d'environ 10 s des requêtes Zepp côté téléphone) ; au-delà, utiliser `accepted` + `poll_url`.

## Interface montre (v1.4)

- Plein écran (`setStatusBarVisible(false)`, écrans carrés), horloge discrète.
- Orbe « aurore » animée par `IMG_ANIM` (repos, écoute, réflexion ; 20 images, 10–16 i/s),
  orbe fixe dessous en secours, orbes fixes pour « envoyé » et « échec ».
- Halo : respiration (animation native `prop.ANIM` sur la transparence) ; pendant l'écoute,
  3 intensités choisies selon le débit du fichier Opus (voix ≈ débit plus élevé).
- Avec au moins 2 agents, le nom est une pastille à toucher. Pendant une attente, la toucher ramène à l'accueil sans perdre
  la réponse : elle s'affiche quand elle arrive. Mais envoyer un autre message abandonne l'attente en cours.
- Écran réponse dédié : police Inter embarquée, taille choisie par `fit.js` (table de largeurs
  générée par `tools/gen_metrics.py`) pour remplir l'écran sans déborder.
- Visuels générés par `tools/gen_assets.py` (réduction 256 couleurs tramée : la montre stocke les PNG
  transparents en TGA palette 8 bits). `designWidth: 480`. Mesuré sur captures d'écran : la montre affiche l'app réduite
  (x0,9 en largeur, ~x0,88 en hauteur ; boîtes, textes et formes), et l'outil Zepp réduit les images x0,9
  à la compilation. Le code déclare donc pour chaque image la taille du fichier source (orbe 260,
  halo 400…) : boîte et image sont réduites ensemble et restent centrées.
- Langues : fr, en, de, es, it (`page/i18n`, `setting/i18n`), anglais par défaut.
- Scénarios testés par `tools/harness` (modules Zepp simulés, 88 vérifications, plus le service téléphone).

## Destination Hermes

Plugin [`hermes-plugin/`](../hermes-plugin) : la montre devient un canal de Hermes Agent (comme Telegram), sans n8n.
Il parle le contrat v1, remet l'Opus de la montre en Ogg, et laisse Hermes transcrire.

## Destinations n8n et Paperclip

Un seul workflow n8n, deux adresses (voir [`n8n/`](../n8n)) : `?agent=n8n` répond avec un agent agenda et tâches,
`?agent=paperclip` confie la demande au CEO de Paperclip et attend son commentaire « MONTRE : … ».

## Contraintes connues

- L'enregistrement de la montre n'est **pas** un `.opus` standard : paquets précédés de 8 octets, 16 kHz mono.
  La destination doit le convertir avant de transcrire (`hermes-plugin/bipwatch/zepp_opus.py`).

- Transfert BLE montre → téléphone : ~4 s pour 5 s d'audio (~9,7 Ko).
- `fetch` côté téléphone : corps texte (JSON) ; pas d'envoi `multipart` documenté.
- Timeout des requêtes côté téléphone ~10 s (rapporté par d'autres développeurs).

## Plan v1

1. ✅ Page Réglages (app Zepp) : mode d'enregistrement, URL, en-tête d'auth. — `app/setting/`
2. ✅ Montre : 4 modes d'enregistrement, vibrations, écran réponse. — `app/page/`
3. ✅ Téléphone : envoi selon le contrat v1, gestion `done` / `accepted` + `poll_url` / « Envoyé ✓ ». — `app/app-side/`
4. ✅ Destination n8n : webhook → transcription → agent → `reply` court.
5. ✅ Plusieurs agents, choisis sur la montre.
6. ⏳ Paperclip : workflow prêt, il manque une clé API Paperclip dans n8n.

À tester sur la montre : rendu de la page Réglages, boutons physiques utilisables, maintien écran (CLICK_DOWN/UP).
