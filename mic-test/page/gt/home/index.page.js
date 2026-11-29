// Test audio Zepp OS :
//   1. enregistre 5 s en Opus (micro, permission device:os.mic)
//   2. lit le fichier sur la montre et l'envoie au téléphone par morceaux (messagerie BLE ZML)
//   3. le téléphone (app-side) reconstitue l'audio, le poste éventuellement vers un webhook,
//      et renvoie un compte rendu affiché ici.
import * as hmUI from "@zos/ui";
import { getDeviceInfo } from "@zos/device";
import { statSync, openSync, readSync, closeSync, O_RDONLY } from "@zos/fs";
import { create, id, codec } from "@zos/media";
import { queryPermission, requestPermission } from "@zos/app";
import { BasePage } from "@zeppos/zml/base-page";

const { width: W, height: H } = getDeviceInfo();
const MIC_PERMISSION = "device:os.mic";
const DURATION_MS = 5000;
const FILE = "mic_test.opus";
// Multiple de 3 : les morceaux base64 se concatènent sans padding intermédiaire.
const CHUNK_BYTES = 3000;

let statusText = null;
let lines = [];
let busy = false;

function log(msg) {
  console.log("[audio-test] " + msg);
  lines.push(msg);
  if (lines.length > 9) lines = lines.slice(-9);
  if (statusText) statusText.setProperty(hmUI.prop.TEXT, lines.join("\n"));
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function toBase64(bytes) {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + "==";
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + "=";
  }
  return out;
}

function ensureMicPermission(onGranted) {
  let state;
  try {
    state = queryPermission({ permissions: [MIC_PERMISSION] })[0];
  } catch (e) {
    log("queryPermission: " + e);
  }
  if (state === 2) return onGranted();
  try {
    const res = requestPermission({
      permissions: [MIC_PERMISSION],
      callback: (result) => {
        if (result && result[0] === 2) onGranted();
        else {
          log("Micro refusé.");
          busy = false;
        }
      },
    });
    if (res === 1 || res === 2) onGranted();
  } catch (e) {
    log("requestPermission: " + e);
    onGranted();
  }
}

function record(onDone) {
  let recorder;
  try {
    recorder = create(id.RECORDER);
    recorder.setFormat(codec.OPUS, { target_file: "data://" + FILE });
    recorder.start();
    log("Enregistrement 5 s... parle !");
  } catch (e) {
    log("ÉCHEC enregistrement: " + e);
    busy = false;
    return;
  }
  setTimeout(() => {
    try {
      recorder.stop();
    } catch (e) {
      log("ÉCHEC stop(): " + e);
    }
    setTimeout(onDone, 800);
  }, DURATION_MS);
}

function readAudio() {
  const st = statSync({ path: FILE });
  if (!st || !st.size) throw new Error("fichier absent ou vide");
  const buffer = new ArrayBuffer(st.size);
  const fd = openSync({ path: FILE, flag: O_RDONLY });
  try {
    readSync({ fd, buffer });
  } finally {
    closeSync({ fd });
  }
  return new Uint8Array(buffer);
}

Page(
  BasePage({
    build() {
      const page = this;

      hmUI.createWidget(hmUI.widget.BUTTON, {
        x: Math.round(W * 0.1),
        y: Math.round(H * 0.06),
        w: Math.round(W * 0.8),
        h: Math.round(H * 0.17),
        radius: 24,
        normal_color: 0xfc6950,
        press_color: 0xfeb4a8,
        text: "Enregistrer + envoyer",
        text_size: 30,
        click_func: () => page.runTest(),
      });

      statusText = hmUI.createWidget(hmUI.widget.TEXT, {
        x: Math.round(W * 0.06),
        y: Math.round(H * 0.26),
        w: Math.round(W * 0.88),
        h: Math.round(H * 0.72),
        color: 0xffffff,
        text_size: 22,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP,
        text: "Appuie, parle 5 s : l'audio part ensuite vers le téléphone.",
      });
    },

    runTest() {
      if (busy) return;
      busy = true;
      lines = [];
      ensureMicPermission(() => record(() => this.sendAudio()));
    },

    async sendAudio() {
      let bytes;
      try {
        bytes = readAudio();
        log("Audio: " + bytes.length + " octets");
      } catch (e) {
        log("ÉCHEC lecture: " + e);
        busy = false;
        return;
      }

      const sessionId = String(Date.now());
      const total = Math.ceil(bytes.length / CHUNK_BYTES);
      const t0 = Date.now();
      try {
        await this.request(
          { method: "audio.begin", params: { id: sessionId, size: bytes.length, format: "opus", chunks: total } },
          { timeout: 8000 }
        );
        for (let i = 0; i < total; i++) {
          const part = bytes.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES);
          await this.request(
            { method: "audio.chunk", params: { id: sessionId, index: i, data: toBase64(part) } },
            { timeout: 8000 }
          );
          log("Envoi " + (i + 1) + "/" + total);
        }
        log("BLE OK en " + (Date.now() - t0) + " ms");
        const res = await this.request({ method: "audio.end", params: { id: sessionId } }, { timeout: 15000 });
        this.showResult(res, bytes.length);
      } catch (e) {
        log("ÉCHEC envoi: " + (e && e.message ? e.message : JSON.stringify(e)));
      }
      busy = false;
    },

    showResult(res, sent) {
      if (!res || !res.ok) {
        log("Téléphone: erreur " + JSON.stringify(res));
        return;
      }
      log("Téléphone a reçu " + res.bytes + " / " + sent + " octets");
      if (res.bytes === sent) log("=> TRANSFERT MONTRE->TÉL OK");
      if (res.webhook === "off") log("(webhook non configuré)");
      else if (res.httpError) log("Webhook: ERREUR " + res.httpError);
      else log("Webhook: HTTP " + res.http + " en " + res.ms + " ms");
      if (res.reply) log("Réponse: " + res.reply);
    },
  })
);
