# Destination n8n (et Paperclip)

Workflow « Voix Agent - montre vers n8n et Paperclip ». Il parle le contrat v1 (voir `docs/ARCHITECTURE.md`).

1. `POST` : vérifie le jeton, note l'`id` du message dans une table de données, répond aussitôt `accepted`.
2. Convertit l'audio de la montre en Ogg (`zepp-vers-ogg.js`) et le transcrit.
3. `?agent=n8n` : un agent lit et complète l'agenda et les tâches.
   `?agent=paperclip` : crée une tâche confiée au CEO, qui répond par un commentaire commençant par `MONTRE :`.
4. `GET ?id=…` : le téléphone y revient jusqu'à la réponse (`avancement-paperclip.js`).

Les deux fichiers `.js` sont le contenu des nœuds Code « Audio de la montre en Ogg » et « Composer la réponse ».

- Le jeton n'est pas dans le workflow : seule l'empreinte SHA-256 de `Bearer <jeton>` y est comparée.
- Un message déjà reçu n'est jamais retraité, sauf s'il avait échoué.
- Paperclip a besoin d'un accès n8n de type « Bearer Auth » contenant une clé API Paperclip, choisi dans les nœuds
  « Confier la tâche au CEO », « Lire la tâche » et « Lire les commentaires ».
