// Side Service (téléphone, dans l'app Zepp).
// - fournit la configuration à la montre et la pousse quand elle change ;
// - reçoit l'audio par morceaux base64, l'envoie à LA destination (contrat v1) ;
// - interprète la réponse : done / accepted + poll_url / error / autre 2xx.
import { BaseSideService, settingsLib } from "@zeppos/zml/base-side";
import { KEYS, normalize } from "../shared/config";

const POLL_MAX_MS = 60000;
const REPLY_MAX = 140;

let session = null;
let pollToken = 0;

function getConfig() {
  const raw = {};
  for (const k of KEYS) raw[k] = settingsLib.getItem(k);
  return normalize(raw);
}

// Config transmise à la montre : sans secrets.
function publicConfig(cfg) {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(cfg.url || "");
  return { trigger: cfg.trigger, mode: cfg.mode, maxSec: cfg.maxSec, hasUrl: !!cfg.url, host: m ? m[1] : "" };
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

function headers(cfg, json) {
  const h = {};
  if (json) h["Content-Type"] = "application/json";
  if (cfg.authName && cfg.authValue) h[cfg.authName] = cfg.authValue;
  return h;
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
      if (key === "relearn") {
        this.call({ method: "relearn", params: {} });
        return;
      }
      this.call({ method: "config", params: publicConfig(getConfig()) });
    },

    async poll(token, url, retryMs) {
      const cfg = getConfig();
      const deadline = Date.now() + POLL_MAX_MS;
      let wait = Math.min(Math.max(retryMs, 1000), 10000);
      while (Date.now() < deadline && token === pollToken) {
        await sleep(wait);
        if (token !== pollToken) return;
        try {
          const r = await fetch({ url, method: "GET", headers: headers(cfg, false) });
          const res = interpret(r.status, r.body);
          if (res.state === "pending") {
            wait = Math.min(Math.max(res.retryMs, 1000), 10000);
            continue;
          }
          this.call({ method: "reply", params: res.state === "sent" ? { state: "sent" } : res });
          return;
        } catch (e) {
          // erreur réseau passagère : on réessaie jusqu'à l'échéance
        }
      }
      if (token === pollToken) this.call({ method: "reply", params: { state: "error", code: "timeout" } });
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
            session = {
              id: params.id,
              size: params.size,
              durationMs: params.durationMs,
              format: params.format || "opus",
              lang: params.lang || "",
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
            const cfg = getConfig();
            if (!cfg.url) {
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
            let result;
            try {
              const r = await fetch({
                url: cfg.url,
                method: "POST",
                headers: headers(cfg, true),
                body: JSON.stringify(envelope),
              });
              result = interpret(r.status, r.body);
            } catch (e) {
              result = { state: "error", code: "network", detail: shortText(e && e.message ? e.message : e) };
            }
            if (result.state === "pending") {
              const token = ++pollToken;
              res(null, { state: "pending" });
              this.poll(token, result.pollUrl, result.retryMs);
              return;
            }
            res(null, result);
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
