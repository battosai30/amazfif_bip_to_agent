// Nœud Code n8n : traduit la ligne du message (et la tâche Paperclip) en réponse pour la montre.
const row = $('Chercher le message').first().json;
const poll = (ms) => ({ status: 'accepted', poll_url: $('Résultat demandé').first().json.webhookUrl.split('?')[0] + '?id=' + encodeURIComponent(row.message_id), retry_after_ms: ms });
const age = Date.now() - new Date(row.createdAt || 0).getTime();
const court = (t) => String(t || '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
const rendre = (r) => [{ json: r }];

if (!row.message_id) return rendre({ status: 'error', reply: 'Message inconnu' });
if (row.statut === 'termine') return rendre({ status: 'done', reply: court(row.reponse) });
if (row.statut === 'erreur') return rendre({ status: 'error', reply: court(row.reponse) });
if (row.statut !== 'paperclip') return rendre(age > 540000 ? { status: 'error', reply: 'n8n n’a pas terminé' } : poll(2500));

const tache = $('Lire la tâche').first().json;
const coms = $('Lire les commentaires').first().json;
if (tache.statusCode !== 200 || coms.statusCode !== 200) {
  return rendre(age > 300000 ? { status: 'error', reply: row.tache_ref + ' créée, suivi impossible' } : poll(10000));
}
const liste = (Array.isArray(coms.body) ? coms.body : coms.body.comments || []).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
for (const c of liste) {
  const m = /^\W*MONTRE\s*:\s*(.+)$/im.exec(c.body || '');
  if (m) return rendre({ status: 'done', reply: court(m[1]) });
}
const etats = { done: 'terminée', in_review: 'à relire', blocked: 'bloquée', cancelled: 'annulée' };
const fini = etats[(tache.body.issue || tache.body).status];
if (fini) return rendre({ status: 'done', reply: court(row.tache_ref + ' ' + fini + (liste[0] ? ' : ' + liste[0].body : '')) });
if (age > 300000) return rendre({ status: 'done', reply: row.tache_ref + ' : le CEO y travaille encore, la suite est dans Paperclip.' });
return rendre(poll(8000));
