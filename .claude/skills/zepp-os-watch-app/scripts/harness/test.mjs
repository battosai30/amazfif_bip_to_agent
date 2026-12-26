// Banc d'essai de la page montre : modules Zepp simulés (stricts), minuteries simulées.
// Usage : cd tools/harness && npm install && npm test
import { build } from "esbuild";
import path from "path";
import { fileURLToPath } from "url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
process.chdir(HERE);
const M = path.join(HERE, "mocks");
const APP = path.join(HERE, "..", "..", "app");
await build({
  entryPoints: [APP + "/page/gt/home/index.page.js"], bundle: true, format: "esm", outfile: "out/page.mjs", logLevel: "error",
  alias: { "@zos/ui": M + "/ui.js", "@zos/device": M + "/device.js", "@zos/fs": M + "/fs.js", "@zos/media": M + "/media.js", "@zos/app": M + "/app.js",
    "@zos/storage": M + "/storage.js", "@zos/sensor": M + "/sensor.js", "@zos/display": M + "/display.js", "@zos/interaction": M + "/interaction.js", "@zos/i18n": M + "/i18n.js", "@zeppos/zml/base-page": M + "/zml.js" },
  platform: "node",
});
globalThis.__appDir = APP;
// --- horloge et minuteries simulées ---
let now = 1_700_000_000_000, tid = 0; const timers = new Map();
Date.now = () => now;
globalThis.setTimeout = (fn, ms) => { const id = ++tid; timers.set(id, { at: now + (ms || 0), fn, every: 0 }); return id; };
globalThis.setInterval = (fn, ms) => { const id = ++tid; timers.set(id, { at: now + ms, fn, every: ms }); return id; };
globalThis.clearTimeout = globalThis.clearInterval = (id) => timers.delete(id);
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
async function advance(ms) {
  const end = now + ms;
  for (;;) {
    let next = null;
    for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
    if (!next) break;
    const [id, t] = next; now = t.at;
    if (t.every) t.at += t.every; else timers.delete(id);
    t.fn(); await flush();
  }
  now = end; await flush();
}
// --- réponses simulées du téléphone ---
let endResult = { state: "done", reply: "RDV ajouté jeudi à 14 h avec Marie." };
const cfg = { trigger: "screen", mode: "hold", maxSec: "30", agents: [{ id: "1", name: "Hermes" }] };
const calls = [];
let lastBegin = null;
let askResult = { state: "pending" };
globalThis.__responder = async (data) => {
  calls.push(data.method);
  if (data.method === "config.get") return cfg;
  if (data.method === "audio.end") return endResult;
  if (data.method === "result.get") return askResult;
  if (data.method === "audio.begin") lastBegin = data.params;
  return { ok: true };
};
globalThis.Page = (o) => (globalThis.__page = o);
const ui = await import("./mocks/ui.js");
const media = await import("./mocks/media.js");
const sensor = await import("./mocks/sensor.js");
const storage = await import("./mocks/storage.js");
const KEYS = await import("./mocks/interaction.js");
await import("./out/page.mjs");
const page = globalThis.__page;
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "OK   " : "FAIL ") + msg); if (!cond) fails++; };
const W = () => ui.widgets;
const byText = (t) => W().find((w) => w.props.text === t);
const vis = (w) => w && w.props.VISIBLE !== false;
// identification des widgets par ordre de création
page.onInit(); page.build(); await flush();
const [clock, glow, orb, animIdle, animRec, animThink, spinner, icon, primary, timer, secondary,
  lastPill, lastText, retryPill, retryText, agentPill, agentText, rBg, rDot, rTitle, rTime, rBody, rPill, rMic, rPillText] = W();
const fsMock = await import("./mocks/fs.js");
const anims = { idle: animIdle, rec: animRec, think: animThink };
const playing = () => Object.keys(anims).filter((k) => vis(anims[k]) && anims[k].props.running);
const centered = (w) => w.props.x + w.props.w / 2 === 216 && w.props.y + w.props.h / 2 === 200;

ok(globalThis.__statusBar === false, "barre système masquée");
ok(clock.props.text === "09:05", "horloge 09:05");
ok(centered(glow) && centered(orb) && centered(icon), "halo, orbe et icône centrés sur le même point");
ok(animIdle.props.x + 130 === 216 && animIdle.props.y + 130 === 200, "animations centrées (taille déclarée = fichier source 260)");
ok(primary.props.text === "Maintiens pour parler" && vis(primary), "repos : « Maintiens pour parler »");
ok(secondary.props.text === "Hermes" && !vis(agentPill), "un seul agent : son nom, sans pastille à toucher");
ok(playing().join() === "idle", "repos : seule l'animation « repos » tourne");
ok(!vis(rBg) && !vis(rBody), "écran réponse masqué au départ");
ok(ui.anims.some((a) => a.w === glow && a.cfg.anim_steps[0].anim_prop === ui.prop.ALPHA), "halo : respiration lancée");

// --- maintien à l'écran ---
animIdle.fire(ui.event.CLICK_DOWN); await flush();
ok(playing().join() === "rec" && orb.props.src === "orb_rec.png", "enregistrement : animation « écoute »");
ok(!vis(icon), "enregistrement : micro masqué");
ok((globalThis.__fsRemoved || []).length === 1, "enregistrement : ancien fichier audio effacé avant");
// voix : le fichier grossit de 600 octets toutes les 200 ms (~3000 o/s)
for (let i = 0; i < 6; i++) { fsMock.fsState.size += 600; await advance(200); }
ok(glow.props.src === "glow_rec2.png", "halo au maximum quand on parle (" + glow.props.src + ")");
for (let i = 0; i < 8; i++) await advance(200);
ok(glow.props.src === "glow_rec0.png", "halo au calme dans le silence (" + glow.props.src + ")");
await advance(300);
ok(timer.props.text === "0:03" && vis(timer) && !vis(primary), "enregistrement : chrono 0:03");
animRec.fire(ui.event.CLICK_UP); await flush();
ok(playing().join() === "think" && vis(spinner) && primary.props.text === "Envoi…", "envoi : tourbillon + anneau");
const sp = spinner.props;
ok(["x", "y", "w", "h", "radius", "line_width", "color"].every((k) => sp[k] !== undefined), "anneau : propriétés complètes");
await advance(600);
ok(calls.filter((c) => c === "audio.chunk").length === Math.ceil(fsMock.fsState.size / 3000), "audio envoyé en morceaux");
ok(vis(rBg) && vis(rBody) && rBody.props.text === "RDV ajouté jeudi à 14 h avec Marie.", "réponse affichée en plein écran");
ok(rBody.props.text_size === 52, "réponse courte en 52 px (taille " + rBody.props.text_size + ")");
ok(ui.anims.some((a) => a.w === rBody), "réponse : apparition animée");
ok(sensor.vib.includes(2), "vibration à la réponse");
ok(!!storage.localStorage.getItem("lastReply"), "dernière réponse mémorisée");
rBg.fire(ui.event.CLICK_UP); await flush();
ok(!vis(rBg) && vis(lastPill) && vis(lastText) && playing().join() === "idle", "fermeture : repos + « Dernière réponse »");
lastText.fire(ui.event.CLICK_UP); await flush();
ok(vis(rBody), "réouverture de la dernière réponse");

// --- réponse longue + répondre depuis l'écran réponse (maintien) ---
endResult = { state: "done", reply: "C'est noté : relance du devis Dupont demain matin, et je préviens Julie que la livraison est décalée à vendredi." };
rPill.fire(ui.event.CLICK_DOWN); await flush();
await advance(2000);
ok(rPillText.props.text === "• 0:02" && vis(rBg), "réponse : la pastille affiche l'enregistrement");
rPill.fire(ui.event.CLICK_UP); await flush();
ok(!vis(rBg) && playing().join() === "think", "relâché : envoi depuis l'écran réponse");
await advance(600);
ok(vis(rBody) && rBody.props.text_size < 52 && rBody.props.text_size >= 31, "réponse longue ajustée (" + rBody.props.text_size + " px)");
rBg.fire(ui.event.CLICK_UP); await flush();

// --- erreur puis nouvel essai ---
endResult = { state: "error", reply: "HTTP 500" };
orb.fire(ui.event.CLICK_DOWN); await advance(1500); orb.fire(ui.event.CLICK_UP); await advance(600);
ok(orb.props.src === "orb_err.png" && playing().length === 0 && primary.props.text === "Échec de l'envoi" && secondary.props.text === "HTTP 500", "erreur : orbe fixe rouge");
ok(vis(retryPill) && vis(retryText) && !vis(lastPill), "pastille « Réessayer »");
ok(secondary.props.text_style === ui.text_style.ELLIPSIS && secondary.props.h <= 34, "détail d'erreur sur une ligne (pas de chevauchement)");
endResult = { state: "sent" };
askResult = { state: "error", reply: "HTTP 500" }; // le téléphone garde l'échec : il faut renvoyer
const failedId = lastBegin.id;
const chunksBefore = calls.filter((c) => c === "audio.chunk").length;
retryText.fire(ui.event.CLICK_UP); await flush(); await advance(10);
ok(calls.filter((c) => c === "audio.chunk").length > chunksBefore, "nouvel essai : audio renvoyé");
ok(lastBegin.id === failedId, "nouvel essai : même identifiant");
askResult = { state: "pending" };
ok(orb.props.src === "orb_done.png" && primary.props.text === "Envoyé", "« Envoyé » (orbe verte)");
await advance(2600);
ok(playing().join() === "idle" && primary.props.text === "Maintiens pour parler", "retour au repos après 2,5 s");

// --- téléphone injoignable ---
const savedResponder = globalThis.__responder;
globalThis.__responder = async (d) => { if (d.method === "audio.begin") throw new Error("timeout"); return savedResponder(d); };
orb.fire(ui.event.CLICK_DOWN); await advance(1500); orb.fire(ui.event.CLICK_UP); await advance(600);
ok(primary.props.text === "Téléphone injoignable" && secondary.props.text === "Ouvre l'app Zepp et réessaie", "téléphone injoignable : message court");
globalThis.__responder = savedResponder;

// --- trop court ---
orb.fire(ui.event.CLICK_DOWN); await advance(300); orb.fire(ui.event.CLICK_UP); await flush();
ok(primary.props.text === "Trop court", "enregistrement trop court ignoré");
await advance(1300);
ok(primary.props.text === "Maintiens pour parler", "puis retour au repos");

// --- agent lent : attente puis réponse poussée ---
endResult = { state: "pending" };
orb.fire(ui.event.CLICK_DOWN); await advance(1500); orb.fire(ui.event.CLICK_UP); await advance(600);
ok(playing().join() === "think" && !vis(spinner) && primary.props.text === "L'agent réfléchit…", "attente : tourbillon sans anneau");
await advance(500);
ok(globalThis.__relaunch === true, "attente : l'app se rouvrira au réveil de l'écran");
await advance(180000);
ok(primary.props.text === "L'agent réfléchit…", "3 min plus tard : toujours en attente, sans erreur");
page.onCall({ method: "reply", params: { id: "autre", state: "done", reply: "Ancienne." } }); await flush();
ok(!vis(rBody), "réponse d'une autre demande ignorée");
page.onCall({ method: "reply", params: { id: lastBegin.id, state: "done", reply: "Voilà." } }); await flush();
ok(vis(rBody) && rBody.props.text === "Voilà." && globalThis.__relaunch === false, "réponse tardive affichée");
rBg.fire(ui.event.CLICK_UP); await flush();
const asked = calls.length; await advance(20000);
ok(calls.length === asked, "réponse reçue : la montre ne redemande plus rien");

// --- accusé du téléphone perdu, réponse poussée manquée : la montre va la chercher ---
const okResponder = globalThis.__responder;
globalThis.__responder = async (d) => { if (d.method === "audio.end") throw new Error("timeout"); return okResponder(d); };
orb.fire(ui.event.CLICK_DOWN); await advance(1500); orb.fire(ui.event.CLICK_UP); await advance(600);
ok(primary.props.text === "L'agent réfléchit…", "accusé perdu : on attend au lieu d'afficher « Téléphone injoignable »");
globalThis.__responder = okResponder;
askResult = { state: "done", reply: "Récupérée." }; await advance(4100);
ok(vis(rBody) && rBody.props.text === "Récupérée.", "réponse récupérée auprès du téléphone");
rBg.fire(ui.event.CLICK_UP); await flush();

// --- rien au bout de 10 min, puis « Réessayer » reprend la même demande sans renvoyer l'audio ---
askResult = { state: "pending" };
orb.fire(ui.event.CLICK_DOWN); await advance(1500); orb.fire(ui.event.CLICK_UP); await advance(610000);
ok(primary.props.text === "Pas de réponse (10 min)" && vis(retryPill), "abandon après 10 min");
const begins = calls.filter((c) => c === "audio.begin").length;
retryText.fire(ui.event.CLICK_UP); await flush();
ok(primary.props.text === "L'agent réfléchit…" && calls.filter((c) => c === "audio.begin").length === begins, "« Réessayer » : même demande, audio non renvoyé");

// --- app fermée pendant l'attente, puis rouverte ---
ok(JSON.parse(storage.localStorage.getItem("waiting")).id === lastBegin.id, "attente mémorisée");
page.goIdle(); page.clearTimer("ask"); page.state.sid = null;
askResult = { state: "done", reply: "Pendant ton absence." };
page.resumeWaiting(); await flush();
ok(vis(rBody) && rBody.props.text === "Pendant ton absence." && !storage.localStorage.getItem("waiting"), "app rouverte : réponse affichée");
rBg.fire(ui.event.CLICK_UP); await flush();
askResult = { state: "pending" };

// --- durée maximale ---
endResult = { state: "sent" };
page.onCall({ method: "config", params: { ...cfg, maxSec: "5" } }); await flush();
orb.fire(ui.event.CLICK_DOWN); await advance(5100);
ok(playing().join() !== "rec", "arrêt automatique à la durée max");
orb.fire(ui.event.CLICK_UP); await advance(3000);

// --- bascule à l'écran ---
page.onCall({ method: "config", params: { ...cfg, mode: "toggle" } }); await flush();
ok(primary.props.text === "Touche pour parler", "bascule : « Touche pour parler »");
orb.fire(ui.event.CLICK_DOWN); orb.fire(ui.event.CLICK_UP); await flush();
ok(playing().join() === "rec", "bascule : 1er appui démarre");
await advance(2000);
animRec.fire(ui.event.CLICK_DOWN); animRec.fire(ui.event.CLICK_UP); await flush();
ok(playing().join() === "think", "bascule : 2e appui arrête et envoie");
await advance(3500);

// --- bouton physique ---
page.onCall({ method: "config", params: { ...cfg, trigger: "key", mode: "toggle" } }); await flush();
ok(primary.props.text === "Quel bouton ?", "bouton physique : apprentissage demandé");
let r = globalThis.__onKey(KEYS.KEY_SELECT, KEYS.KEY_EVENT_PRESS);
ok(r === true && primary.props.text === "Bouton enregistré", "bouton appris");
globalThis.__onKey(KEYS.KEY_SELECT, KEYS.KEY_EVENT_RELEASE); globalThis.__onKey(KEYS.KEY_SELECT, KEYS.KEY_EVENT_CLICK); await flush();
ok(playing().join() === "idle", "fin de l'appui d'apprentissage ignorée");
await advance(1600);
ok(primary.props.text === "Appuie sur le bouton" && secondary.props.text === "Hermes", "repos bouton : consigne + destination (plus de « Changer de bouton »)");
ok(globalThis.__onKey(KEYS.KEY_UP, KEYS.KEY_EVENT_CLICK) === false, "autre bouton : laissé au système");
globalThis.__onKey(KEYS.KEY_SELECT, KEYS.KEY_EVENT_CLICK); await flush();
ok(playing().join() === "rec", "bouton (bascule) : démarre");
await advance(1500);
globalThis.__onKey(KEYS.KEY_SELECT, KEYS.KEY_EVENT_CLICK); await flush();
ok(playing().join() === "think", "bouton (bascule) : arrête");
await advance(3500);
page.onCall({ method: "config", params: { ...cfg, trigger: "key", mode: "hold" } }); await flush();
globalThis.__onKey(KEYS.KEY_SELECT, KEYS.KEY_EVENT_PRESS); await flush();
ok(playing().join() === "rec", "bouton (maintien) : appui démarre");
await advance(1500);
globalThis.__onKey(KEYS.KEY_SELECT, KEYS.KEY_EVENT_RELEASE); await flush();
ok(playing().join() === "think", "bouton (maintien) : relâché envoie");
await advance(3500);
page.onCall({ method: "relearn", params: {} }); await flush();
ok(primary.props.text === "Quel bouton ?", "« Choisir un autre bouton » (réglages) relance l'apprentissage");
globalThis.__onKey(KEYS.KEY_DOWN, KEYS.KEY_EVENT_CLICK); await advance(1600);
ok(storage.localStorage.getItem("learnedKey") === String(KEYS.KEY_DOWN), "nouveau bouton mémorisé");

// --- BACK ferme l'écran réponse ---
page.onCall({ method: "config", params: { ...cfg } }); await flush();
lastText.fire(ui.event.CLICK_UP); await flush();
ok(vis(rBody), "réponse ouverte");
ok(globalThis.__onKey(KEYS.KEY_BACK, KEYS.KEY_EVENT_CLICK) === true && !vis(rBody), "BACK ferme l'écran réponse");
ok(globalThis.__onKey(KEYS.KEY_BACK, KEYS.KEY_EVENT_CLICK) === false, "BACK sinon laissé au système (quitter)");

// --- sans destination ---
page.onCall({ method: "config", params: { ...cfg, agents: [] } }); await flush();
ok(secondary.props.text === "Destination à configurer (app Zepp)", "sans URL : invitation à configurer");

// --- choix de l'agent ---
{
  const three = [{ id: "1", name: "Hermes" }, { id: "2", name: "n8n" }, { id: "4", name: "Paperclip" }];
  const talk = async () => { orb.fire(ui.event.CLICK_DOWN); await advance(1500); orb.fire(ui.event.CLICK_UP); await advance(600); };
  const shown = () => vis(agentPill) && vis(agentText) && agentText.props.text.split(" ")[0];
  const push = async (c) => { page.onCall({ method: "config", params: { ...cfg, ...c } }); await flush(); };
  await push({ agents: three });
  ok(shown() === "Hermes" && secondary.props.text === "", "plusieurs agents : pastille avec le nom");
  const glyphs = (await import("fs")).readFileSync(APP + "/page/gt/home/metrics.js", "utf8");
  ok([...agentText.props.text].every((ch) => glyphs.includes(ch)), "pastille : caractères présents dans la police embarquée");
  ok(agentPill.props.y >= primary.props.y + 46 && agentPill.props.y + agentPill.props.h <= lastPill.props.y, "pastille entre la consigne et « Dernière réponse »");
  agentText.fire(ui.event.CLICK_UP); await flush();
  ok(shown() === "n8n" && storage.localStorage.getItem("agent") === "2", "toucher le nom : agent suivant, mémorisé");
  endResult = { state: "done", reply: "Rien demain." }; await talk();
  ok(lastBegin.agent === "2" && rTitle.props.text === "n8n", "message adressé à n8n, réponse signée n8n");
  rBg.fire(ui.event.CLICK_UP); await flush();
  agentPill.fire(ui.event.CLICK_UP); await flush();
  endResult = { state: "pending" }; askResult = { state: "pending" }; await talk();
  ok(lastBegin.agent === "4" && shown() === "Paperclip" && primary.props.text === "L'agent réfléchit…", "attente : on voit qui réfléchit");
  const waitingId = lastBegin.id;
  agentText.fire(ui.event.CLICK_UP); await flush();
  ok(shown() === "Hermes" && primary.props.text === "Maintiens pour parler", "toucher le nom pendant l'attente : accueil, agent suivant (retour au premier)");
  page.onCall({ method: "reply", params: { id: waitingId, state: "done", reply: "Tâche créée." } }); await flush();
  ok(vis(rBody) && rTitle.props.text === "Paperclip", "la réponse attendue s'affiche quand même, signée Paperclip");
  endResult = { state: "done", reply: "Oui." };
  rPill.fire(ui.event.CLICK_DOWN); await advance(1500); rPill.fire(ui.event.CLICK_UP); await advance(600);
  ok(lastBegin.agent === "4", "« Répondre » s'adresse à celui qui a parlé");
  rBg.fire(ui.event.CLICK_UP); await flush();
  endResult = { state: "pending" }; await talk();
  agentText.fire(ui.event.CLICK_UP); await flush();
  askResult = { state: "done", reply: "Trouvée." }; await advance(4100);
  ok(rBody.props.text === "Trouvée." && vis(rBody), "réponse mise de côté : récupérée même si la poussée est perdue");
  rBg.fire(ui.event.CLICK_UP); await flush(); askResult = { state: "pending" };
  await talk(); agentText.fire(ui.event.CLICK_UP); await flush();
  const dropped = lastBegin.id;
  orb.fire(ui.event.CLICK_DOWN); await advance(300);
  page.onCall({ method: "reply", params: { id: dropped, state: "done", reply: "Trop tard." } }); await flush();
  ok(!vis(rBody) && playing().join() === "rec", "nouveau message en cours : l'ancienne réponse ne l'interrompt pas");
  orb.fire(ui.event.CLICK_UP); await advance(3000);
  endResult = { state: "error", reply: "Refusé" }; await talk();
  const before = storage.localStorage.getItem("agent");
  secondary.fire(ui.event.CLICK_UP); await flush();
  ok(shown() && playing().join() === "idle" && storage.localStorage.getItem("agent") === before, "après un échec, toucher le message rend le choix de l'agent");
  await push({ agents: three.slice(0, 1) });
  ok(secondary.props.text === "Hermes" && !vis(agentPill), "agent supprimé des réglages : retour au premier");
}

// --- codes d'erreur du téléphone, traduits sur la montre ---
page.onCall({ method: "config", params: { ...cfg } }); await flush();
endResult = { state: "error", code: "http", status: 503 };
orb.fire(ui.event.CLICK_DOWN); await advance(1500); orb.fire(ui.event.CLICK_UP); await advance(600);
ok(primary.props.text === "Échec de l'envoi" && secondary.props.text === "HTTP 503", "code http -> « HTTP 503 »");
endResult = { state: "error", code: "no_url" };
orb.fire(ui.event.CLICK_DOWN); await advance(1500); orb.fire(ui.event.CLICK_UP); await advance(600);
ok(primary.props.text === "Pas de destination", "code no_url traduit");
ok(calls.length && lastBegin && lastBegin.lang === "fr-FR", "langue de la montre transmise au téléphone (" + (lastBegin && lastBegin.lang) + ")");

// --- toutes les clés utilisées existent dans les 5 langues, sans caractère hors police ---
{
  const fs = await import("fs");
  const code = fs.readFileSync(APP + "/page/gt/home/index.page.js", "utf8");
  const keys = [...new Set([...code.matchAll(/\bt\("([a-z_]+)"\)/g)].map((m) => m[1]))];
  const langs = fs.readdirSync(APP + "/page/i18n").filter((f) => f.endsWith(".po"));
  let missing = [];
  for (const f of langs) {
    const po = fs.readFileSync(APP + "/page/i18n/" + f, "utf8");
    for (const k of keys) if (!po.includes('msgid "' + k + '"')) missing.push(f + ":" + k);
  }
  ok(langs.length === 5 && missing.length === 0, keys.length + " textes × " + langs.length + " langues" + (missing.length ? " — manquants " + missing.join(", ") : ""));
  const sk = fs.readFileSync(APP + "/setting/index.js", "utf8");
  const skeys = [...new Set([...sk.matchAll(/gettext\("([a-z_]+)"\)/g)].map((m) => m[1]))];
  let smissing = [];
  for (const f of fs.readdirSync(APP + "/setting/i18n")) {
    const po = fs.readFileSync(APP + "/setting/i18n/" + f, "utf8");
    for (const k of skeys) if (!po.includes('msgid "' + k + '"')) smissing.push(f + ":" + k);
  }
  ok(smissing.length === 0, "réglages : " + skeys.length + " textes traduits" + (smissing.length ? " — manquants " + smissing.join(", ") : ""));
}

page.onDestroy();
ok(media.recLog.filter((x) => x[0] === "start").length === media.recLog.filter((x) => x[0] === "stop").length, "chaque enregistrement est arrêté");
console.log(fails ? "\n" + fails + " ÉCHEC(S)" : "\nTOUT EST OK");
process.exit(fails ? 1 : 0);
