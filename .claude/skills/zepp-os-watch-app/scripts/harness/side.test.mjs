// Banc d'essai du service téléphone : attente longue, reprise, erreurs passagères.
import { build } from "esbuild";
import path from "path";
import { fileURLToPath } from "url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
process.chdir(HERE);
await build({
  entryPoints: ["../../app/app-side/index.js"], bundle: true, format: "esm", outfile: "out/side.mjs", logLevel: "error",
  alias: { "@zeppos/zml/base-side": path.join(HERE, "mocks", "zml-side.js") },
});
let now = 1_700_000_000_000, tid = 0; const timers = new Map();
Date.now = () => now;
globalThis.setTimeout = (fn, ms) => { timers.set(++tid, { at: now + (ms || 0), fn }); return tid; };
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
async function advance(ms) {
  const end = now + ms;
  for (;;) {
    const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
    if (!next) break;
    timers.delete(next[0]); now = next[1].at; next[1].fn(); await flush();
  }
  now = end; await flush();
}
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "OK   " : "FAIL ") + msg); if (!cond) fails++; };
const store = (globalThis.__settings = new Map([["url", "https://h.test/v1/voice"], ["authName", "Authorization"], ["authValue", "Bearer x"]]));
let service, http, posts = 0;
const pushed = [];
globalThis.AppSideService = (o) => { service = o; o.call = (m) => pushed.push(m); };
globalThis.fetch = async (r) => { if (r.method === "POST") posts++; return http(r); };
const start = async (n) => { await import("./out/side.mjs?" + n); };
const ask = (method, params) => new Promise((resolve) => service.onRequest({ method, params }, (e, r) => resolve(r)));
const send = async (id) => {
  await ask("audio.begin", { id, size: 3, durationMs: 1000 });
  await ask("audio.chunk", { id, index: 0, data: "AAAA" });
  return ask("audio.end", { id });
};
const json = (status, body) => ({ status, body: JSON.stringify(body) });
const accepted = json(200, { status: "accepted", poll_url: "https://h.test/v1/voice/x", retry_after_ms: 1500 });

await start(1);
let release; http = () => new Promise((r) => (release = r));
ok((await send("a")).state === "pending", "accusé immédiat, avant toute réponse de la destination");
ok((await ask("result.get", { id: "a" })).state === "pending", "envoi en cours : « pending »");
release(accepted); await flush();
http = () => accepted; await advance(240000);
ok(!pushed.length && (await ask("result.get", { id: "a" })).state === "pending", "agent au travail depuis 4 min : on attend toujours");
http = () => json(502, {}); await advance(9000);
http = () => { throw new Error("réseau"); }; await advance(9000);
ok(!pushed.length, "502 et coupure réseau passagères ignorées");
http = (r) => (r.headers.Authorization === "Bearer x" ? json(200, { status: "done", reply: "Fini" }) : json(401, {})); await advance(3000);
ok(pushed.length === 1 && pushed[0].params.id === "a" && pushed[0].params.reply === "Fini", "réponse poussée à la montre");
ok((await ask("result.get", { id: "a" })).reply === "Fini" && posts === 1, "et toujours disponible, avec un seul envoi");
ok((await ask("result.get", { id: "zzz" })).state === "none", "demande inconnue : « none »");

http = () => accepted; await send("b"); await flush();
pushed.length = 0; timers.clear(); await start(2);
http = () => json(200, { status: "done", reply: "Reprise" });
ok((await ask("result.get", { id: "b" })).state === "pending", "service relancé par le téléphone : l'attente reprend");
await advance(2000);
ok(pushed[0]?.params.reply === "Reprise", "puis la réponse arrive");
ok((service.onSettingsChange({ key: "job" }), pushed.length === 1), "la sauvegarde interne ne renvoie pas la configuration");

http = () => { throw new Error("hors ligne"); }; pushed.length = 0; await send("c"); await flush();
ok(pushed[0].params.code === "network", "destination injoignable : erreur réseau");
http = () => json(200, { status: "done", reply: "ok" }); store.set("url", "");
ok((await send("d")).code === "no_url", "sans adresse : erreur immédiate");

// --- plusieurs agents ---
timers.clear(); pushed.length = 0;
store.set("url", "https://h.test/v1/voice"); store.set("url2", "https://n.test/w?agent=n8n"); store.set("name2", "n8n"); store.set("authValue2", "Bearer deux");
const conf = await ask("config.get");
ok(JSON.stringify(conf.agents) === '[{"id":"1","name":"h.test"},{"id":"2","name":"n8n"}]', "agent 1 = réglages existants ; noms transmis");
ok(!JSON.stringify(conf).includes("Bearer") && !JSON.stringify(conf).includes("https"), "ni jeton ni adresse envoyés à la montre");
const seen = []; http = (r) => { seen.push([r.method, r.url, r.headers.Authorization]); return r.method === "POST" ? json(200, { status: "accepted", poll_url: "https://n.test/w?id=e", retry_after_ms: 1000 }) : json(200, { status: "done", reply: "ok" }); };
const sendTo = async (id, agent) => { await ask("audio.begin", { id, size: 3, durationMs: 1000, agent }); await ask("audio.chunk", { id, index: 0, data: "AAAA" }); return ask("audio.end", { id }); };
await sendTo("e", "2"); await flush(); await advance(1500);
ok(seen[0][1] === "https://n.test/w?agent=n8n" && seen.every((x) => x[2] === "Bearer deux") && seen.length === 2, "envoi et attente avec l'adresse et le jeton de l'agent choisi");
ok((await sendTo("f", "3")).code === "no_url" && seen.length === 2, "agent absent des réglages : rien n'est envoyé à un autre");
console.log(fails ? "\n" + fails + " ÉCHEC(S)" : "\nTOUT EST OK");
process.exit(fails ? 1 : 0);
