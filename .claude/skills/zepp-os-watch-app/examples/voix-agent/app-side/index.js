// Side Service (téléphone, dans l'app Zepp).
// - fournit la configuration à la montre et la pousse quand elle change ;
// - reçoit l'audio par morceaux base64, l'envoie à l'agent choisi sur la montre (contrat v1) ;
// - interprète la réponse : done / accepted + poll_url / error / autre 2xx.
// La montre n'attend jamais la destination : `audio.end` répond aussitôt « pending », puis le résultat est
// poussé (`reply`) et reste disponible (`result.get`) si la montre l'a manqué ou a quitté l'app.
import { BaseSideService, settingsLib } from "@zeppos/zml/base-side";
import { KEYS, normalize } from "../shared/config";

const POLL_MAX_MS = 600000;
const JOB_KEY = "job"; // dernière demande, gardée si le téléphone relance ce service
const REPLY_MAX = 140;

let session = null;
let pollToken = 0;
let polling = false;
let job = null; // { id, agent, pollUrl, retryMs, result }

function getConfig() {
  const raw = {};
  for (const k of KEYS) raw[k] = settingsLib.getItem(k);
  return normalize(raw);
}

// Config transmise à la montre : sans adresses ni secrets.
function publicConfig(cfg) {
  return { trigger: cfg.trigger, mode: cfg.mode, maxSec: cfg.maxSec, agents: cfg.agents.map(({ id, name }) => ({ id, name })) };
}

// Un agent demandé mais supprimé des réglages n'est jamais remplacé par un autre.
function findAgent(id) {
  const { agents } = getConfig();
  return id ? agents.find((a) => a.id === String(id)) : agents[0];
}

function decodedLength(b64) {
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return (b64.length / 4) * 3 - pad;
}

function shortText(v) {
  if (v == null) return "";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > REPLY_MAX ? s.slice(0, REPLY_MAX - 1) + "…" : s;
}

function parseBody(body) {
  if (body == null || body === "") return null;
  if (typeof body === "object") return body;
  try {
    return JSON.parse(body);
  } catch (e) {
    return null;
  }
}

function headers(agent, json) {
  const h = {};
  if (json) h["Content-Type"] = "application/json";
  if (agent && agent.authValue) h[agent.authName] = agent.authValue;
  return h;
}

function saveJob() {
  try {
    settingsLib.setItem(JOB_KEY, JSON.stringify(job));
  } catch (e) {}
}

function loadJob() {
  if (!job) job = parseBody(settingsLib.getItem(JOB_KEY));
  return job;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Traduit une réponse HTTP en résultat pour la montre.
function interpret(status, body) {
  if (status < 200 || status >= 300) {
    return { state: "error", code: "http", status };
  }
  const data = parseBody(body);
  if (data && data.status === "done") return { state: "done", reply: shortText(data.reply) };
  if (data && data.status === "error") return { state: "error", reply: shortText(data.reply || "") };
  if (data && data.status === "accepted" && data.poll_url) {
    return { state: "pending", pollUrl: String(data.poll_url), retryMs: Number(data.retry_after_ms) || 2000 };
  }
  return { state: "sent" };
}

AppSideService(
  BaseSideService({
    onInit() {},
    onRun() {},
    onDestroy() {},

    onSettingsChange({ key } = {}) {
      if (key === JOB_KEY) return;
      if (key === "relearn") {
        this.call({ method: "relearn", params: {} });
        return;
      }
      this.call({ method: "config", params: publicConfig(getConfig()) });
    },

    finish(result) {
      job.result = result;
      saveJob();
      try {
        this.call({ method: "reply", params: Object.assign({ id: job.id }, result) });
      } catch (e) {
        // montre absente : elle demandera le résultat à son retour
      }
    },

    async post(token, agent, envelope) {
      let result;
      try {
        const r = await fetch({
          url: agent.url,
          method: "POST",
          headers: headers(agent, true),
          body: JSON.stringify(envelope),
        });
        result = interpret(r.status, r.body);
      } catch (e) {
        result = { state: "error", code: "network", detail: shortText(e && e.message ? e.message : e) };
      }
      if (token !== pollToken) return;
      if (result.state !== "pending") {
        this.finish(result);
        return;
      }
      job.pollUrl = result.pollUrl;
      job.retryMs = result.retryMs;
      saveJob();
      this.poll(token);
    },

    async poll(token) {
      const agent = findAgent(job.agent);
      const deadline = Date.now() + POLL_MAX_MS;
      const bounded = (ms) => Math.min(Math.max(ms || 2000, 1000), 10000);
      let wait = bounded(job.retryMs);
      polling = true;
      while (Date.now() < deadline) {
        await sleep(wait);
        if (token !== pollToken) return;
        try {
          const r = await fetch({ url: job.pollUrl, method: "GET", headers: headers(agent, false) });
          if (token !== pollToken) return;
          const res = interpret(r.status, r.body);
          if (res.state === "pending") {
            wait = bounded(res.retryMs);
          } else if (!(res.code === "http" && res.status >= 500)) {
            polling = false;
            this.finish(res);
            return;
          }
        } catch (e) {
          // erreur réseau passagère : on réessaie jusqu'à l'échéance
        }
      }
      if (token === pollToken) polling = false; // `result.get` relancera l'attente si la montre insiste
    },

    async onRequest(req, res) {
      const { method, params = {} } = req;
      try {
        switch (method) {
          case "config.get":
            res(null, publicConfig(getConfig()));
            return;

          case "audio.begin":
            pollToken++; // annule une éventuelle attente précédente
            polling = false;
            session = {
              id: params.id,
              size: params.size,
              durationMs: params.durationMs,
              format: params.format || "opus",
              lang: params.lang || "",
              agent: params.agent,
              chunks: [],
            };
            res(null, { ok: true });
            return;

          case "audio.chunk":
            if (!session || session.id !== params.id) {
              res(null, { ok: false, error: "session inconnue" });
              return;
            }
            session.chunks[params.index] = params.data;
            res(null, { ok: true });
            return;

          case "audio.end": {
            if (!session || session.id !== params.id) {
              res(null, { state: "error", code: "session" });
              return;
            }
            const s = session;
            session = null;
            const agent = findAgent(s.agent);
            if (!agent) {
              res(null, { state: "error", code: "no_url" });
              return;
            }
            const data = s.chunks.join("");
            if (decodedLength(data) !== s.size) {
              res(null, { state: "error", code: "incomplete" });
              return;
            }
            const envelope = {
              v: 1,
              id: s.id,
              ts: new Date().toISOString(),
              source: "zepp",
              device: "Amazfit Bip Max",
              lang: s.lang || undefined,
              audio: { format: s.format, encoding: "base64", size: s.size, duration_ms: s.durationMs, data },
            };
            job = { id: s.id, agent: agent.id };
            saveJob();
            const token = ++pollToken;
            polling = true;
            res(null, { state: "pending" });
            this.post(token, agent, envelope);
            return;
          }

          case "result.get": {
            const known = loadJob();
            if (!known || known.id !== params.id) {
              res(null, { state: "none" });
            } else if (known.result) {
              res(null, known.result);
            } else if (polling) {
              res(null, { state: "pending" });
            } else if (known.pollUrl) {
              res(null, { state: "pending" });
              this.poll(++pollToken);
            } else {
              res(null, { state: "error", code: "network" }); // service relancé pendant l'envoi
            }
            return;
          }

          default:
            res(null, { ok: false, error: "unknown method: " + method });
        }
      } catch (e) {
        res(null, { state: "error", reply: shortText(String(e)) });
      }
    },
  })
);
