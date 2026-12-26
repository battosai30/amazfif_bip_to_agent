# Canal « Montre Amazfit » pour Hermes Agent

Plugin Hermes : l'app Voix Agent de la montre devient un canal, comme Telegram. Sans n8n, et sans service
de transcription payant (Hermes transcrit lui-même).

```
Montre → téléphone → HTTPS → plugin (port 8690) → transcription Hermes → agent
Montre ← téléphone ← réponse d'une phrase, 140 caractères maximum
```

Écrit pour Hermes 1.0.6, avec son interface de plugins encore en bêta (`hermes_sdk`).

## Installation

Avec l'utilisateur qui fait tourner Hermes :

1. Copier le dossier `bipwatch/` dans `~/.hermes/plugins/bipwatch/`.
2. Dans `~/.hermes/.env` (jeton à générer avec `openssl rand -hex 32`) :
   ```
   BIPWATCH_TOKEN=<jeton>
   BIPWATCH_ALLOWED_USERS=montre
   ```
3. `hermes plugins enable bipwatch`
4. Dans `~/.hermes/config.yaml` :
   ```yaml
   platforms:
     bipwatch:
       enabled: true
       host: 0.0.0.0        # 127.0.0.1 par défaut ; à ouvrir si le reverse proxy est sur une autre machine
       # port: 8690
       # public_url: https://montre.exemple.fr   # sinon déduite de Host et X-Forwarded-Proto
   stt:
     language: fr           # Hermes transcrit en anglais par défaut
     local:
       model: small         # `base` (défaut) entend « 12 ou 12 » pour « 12 fois 12 » ; +3 s sur 2 cœurs, 800 Mo
   ```
5. Redémarrer la passerelle Hermes.

Le reverse proxy doit être en HTTPS et transmettre `Host`, `Authorization` et `X-Forwarded-Proto`.

## Réglages de l'app (téléphone)

| Réglage | Valeur |
|---|---|
| URL | `https://<domaine>/v1/voice` |
| Nom de l'en-tête | `Authorization` |
| Valeur | `Bearer <jeton>` |

## Comportement

- Réponse en moins de 2 s : rendue directement. Sinon le téléphone redemande, 10 min au maximum ; elle reste disponible 1 h.
- Le même message renvoyé (« Réessayer ») ne relance pas l'agent, sauf si la demande avait échoué.
- Toutes les phrases vont dans la même conversation Hermes.
- Si Hermes pose une question à choix, elle s'affiche ; la phrase suivante y répond.
- Une action à valider n'est jamais validable depuis la montre : elle le signale seulement.
- L'audio reçu par le plugin est effacé après la réponse. Hermes garde sa propre copie dans son cache.
- Un message spontané de Hermes (tâche planifiée) ne peut pas atteindre la montre.

Quiconque possède le jeton parle à l'agent avec ses droits : le traiter comme un mot de passe.

## Tests

Avec le Python de Hermes, `pytest` installé, depuis son dossier source : `python -m pytest <ce dossier>/tests`.
