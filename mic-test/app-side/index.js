// Côté téléphone (Side Service, tourne dans l'app Zepp).
// Reçoit l'audio de la montre par morceaux base64, le reconstitue et,
// si WEBHOOK_URL est renseigné, le poste en JSON vers ce webhook (ex. n8n).
import { BaseSideService } from "@zeppos/zml/base-side";

// Colle ici l'URL de ton webhook (ex. https://n8n.example.com/webhook/xxxx). Vide = pas d'envoi.
const WEBHOOK_URL = "https://n8nprod.open-s.fr/webhook/bip-audio-test-7f3a9c2e";

let current = null;

function decodedLength(b64) {
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return (b64.length / 4) * 3 - pad;
}

AppSideService(
  BaseSideService({
    onInit() {
      console.log("[audio-side] onInit");
    },
    onRun() {},
    onDestroy() {},

    async onRequest(req, res) {
      const { method, params = {} } = req;
      try {
        switch (method) {
          case "audio.begin": {
            current = { id: params.id, size: params.size, format: params.format, chunks: [] };
            res(null, { ok: true });
            return;
          }
          case "audio.chunk": {
            if (!current || current.id !== params.id) {
              res(null, { ok: false, error: "session inconnue" });
              return;
            }
            current.chunks[params.index] = params.data;
            res(null, { ok: true });
            return;
          }
          case "audio.end": {
            if (!current || current.id !== params.id) {
              res(null, { ok: false, error: "session inconnue" });
              return;
            }
            const b64 = current.chunks.join("");
            const result = { ok: true, bytes: decodedLength(b64) };

            if (!WEBHOOK_URL) {
              result.webhook = "off";
            } else {
              const t0 = Date.now();
              try {
                const r = await fetch({
                  url: WEBHOOK_URL,
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    source: "amazfit-bip-max",
                    format: current.format,
                    size: current.size,
                    audio_base64: b64,
                  }),
                });
                result.http = r.status;
                result.ms = Date.now() - t0;
                const body = typeof r.body === "string" ? r.body : JSON.stringify(r.body);
                if (body) result.reply = body.slice(0, 120);
              } catch (e) {
                result.httpError = String(e && e.message ? e.message : e);
                result.ms = Date.now() - t0;
              }
            }
            current = null;
            res(null, result);
            return;
          }
          default:
            res(null, { ok: false, error: "méthode inconnue: " + method });
        }
      } catch (e) {
        res(null, { ok: false, error: String(e) });
      }
    },
  })
);
