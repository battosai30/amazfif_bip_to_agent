// Voix Agent — page montre.
// Modes (réglés dans l'app Zepp) : bouton écran ou bouton physique, en maintien ou en bascule.
// L'audio (Opus) est envoyé au téléphone par morceaux, qui le poste à la destination.
import * as hmUI from "@zos/ui";
import { getDeviceInfo } from "@zos/device";
import { statSync, openSync, readSync, closeSync, O_RDONLY } from "@zos/fs";
import { create, id, codec } from "@zos/media";
import { queryPermission, requestPermission } from "@zos/app";
import { localStorage } from "@zos/storage";
import { Vibrator, VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_NOTIFICATION } from "@zos/sensor";
import {
  setPageBrightTime,
  resetPageBrightTime,
  pauseDropWristScreenOff,
  resetDropWristScreenOff,
} from "@zos/display";
import {
  onKey,
  offKey,
  KEY_UP,
  KEY_DOWN,
  KEY_SELECT,
  KEY_HOME,
  KEY_SHORTCUT,
  KEY_BACK,
  KEY_EVENT_CLICK,
  KEY_EVENT_LONG_PRESS,
  KEY_EVENT_DOUBLE_CLICK,
  KEY_EVENT_PRESS,
  KEY_EVENT_RELEASE,
} from "@zos/interaction";
import { BasePage } from "@zeppos/zml/base-page";
import { DEFAULTS } from "../../../shared/config";

const { width: W, height: H } = getDeviceInfo();
const FILE = "voice.opus";
const CHUNK_BYTES = 3000; // multiple de 3 : base64 concaténable
const MIN_MS = 600; // en dessous : enregistrement ignoré
const MIC_PERMISSION = "device:os.mic";

const KEY_CODES = { UP: KEY_UP, DOWN: KEY_DOWN, SELECT: KEY_SELECT, HOME: KEY_HOME, SHORTCUT: KEY_SHORTCUT };
const KEY_NAMES = {};
[["UP", KEY_UP], ["DOWN", KEY_DOWN], ["SELECT", KEY_SELECT], ["HOME", KEY_HOME], ["SHORTCUT", KEY_SHORTCUT], ["BACK", KEY_BACK]].forEach(
  ([n, c]) => (KEY_NAMES[c] = n)
);
const EVENT_NAMES = {};
[
  ["CLICK", KEY_EVENT_CLICK],
  ["LONG", KEY_EVENT_LONG_PRESS],
  ["DOUBLE", KEY_EVENT_DOUBLE_CLICK],
  ["PRESS", KEY_EVENT_PRESS],
  ["RELEASE", KEY_EVENT_RELEASE],
].forEach(([n, c]) => (EVENT_NAMES[c] = n));

const COLOR_IDLE = 0xfc6950;
const COLOR_REC = 0xe02020;
const COLOR_BUSY = 0x555555;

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

function readAudio() {
  const st = statSync({ path: FILE });
  if (!st || !st.size) throw new Error("fichier vide");
  const buffer = new ArrayBuffer(st.size);
  const fd = openSync({ path: FILE, flag: O_RDONLY });
  try {
    readSync({ fd, buffer });
  } finally {
    closeSync({ fd });
  }
  return new Uint8Array(buffer);
}

function loadCachedConfig() {
  try {
    const raw = localStorage.getItem("cfg", "");
    if (raw) return Object.assign({}, DEFAULTS, { hasUrl: false }, JSON.parse(raw));
  } catch (e) {}
  return Object.assign({}, DEFAULTS, { hasUrl: false });
}

const ui = {};
let vibrator = null;

function vibrate(mode) {
  try {
    if (!vibrator) vibrator = new Vibrator();
    vibrator.start({ mode });
  } catch (e) {}
}

Page(
  BasePage({
    state: {
      cfg: null,
      phase: "idle", // idle | recording | sending | waiting
      recorder: null,
      t0: 0,
      tick: null,
      maxTimer: null,
    },

    onInit() {
      this.state.cfg = loadCachedConfig();
    },

    build() {
      const btnSize = Math.round(Math.min(W, H) * 0.46);
      const btnX = Math.round((W - btnSize) / 2);
      const btnY = Math.round(H * 0.14);

      ui.status = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 0,
        y: Math.round(H * 0.03),
        w: W,
        h: Math.round(H * 0.09),
        color: 0xffffff,
        text_size: 28,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: "Prêt",
      });

      ui.btn = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: btnX,
        y: btnY,
        w: btnSize,
        h: btnSize,
        radius: Math.round(btnSize / 2),
        color: COLOR_IDLE,
      });

      ui.btnLabel = hmUI.createWidget(hmUI.widget.TEXT, {
        x: btnX,
        y: btnY,
        w: btnSize,
        h: btnSize,
        color: 0xffffff,
        text_size: 30,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.WRAP,
        text: "",
      });

      ui.reply = hmUI.createWidget(hmUI.widget.TEXT, {
        x: Math.round(W * 0.07),
        y: btnY + btnSize + Math.round(H * 0.03),
        w: Math.round(W * 0.86),
        h: Math.round(H * 0.3),
        color: 0xffffff,
        text_size: 26,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP,
        text: "",
      });

      ui.footer = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 0,
        y: H - Math.round(H * 0.08),
        w: W,
        h: Math.round(H * 0.06),
        color: 0x888888,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: "",
      });

      // Bouton écran : appui / relâchement (sur le disque et sur son libellé).
      [ui.btn, ui.btnLabel].forEach((w) => {
        w.addEventListener(hmUI.event.CLICK_DOWN, () => this.onScreenDown());
        w.addEventListener(hmUI.event.CLICK_UP, () => this.onScreenUp());
      });

      onKey({ callback: (key, ev) => this.onPhysicalKey(key, ev) });

      setPageBrightTime({ brightTime: 120000 });
      this.applyConfig(this.state.cfg);
      this.refreshConfig();
    },

    onDestroy() {
      try {
        offKey();
      } catch (e) {}
      this.clearTimers();
      if (this.state.recorder) {
        try {
          this.state.recorder.stop();
        } catch (e) {}
      }
      resetPageBrightTime();
      resetDropWristScreenOff();
    },

    // ---------- Configuration ----------

    refreshConfig() {
      this.request({ method: "config.get", params: {} }, { timeout: 5000 })
        .then((cfg) => this.applyConfig(cfg, true))
        .catch(() => {});
    },

    applyConfig(cfg, save) {
      if (!cfg) return;
      this.state.cfg = Object.assign({}, DEFAULTS, cfg);
      if (save) {
        try {
          localStorage.setItem("cfg", JSON.stringify(this.state.cfg));
        } catch (e) {}
      }
      if (this.state.phase === "idle") this.showIdle();
    },

    onCall(data) {
      if (!data) return;
      if (data.method === "config") this.applyConfig(data.params, true);
      if (data.method === "reply" && this.state.phase === "waiting") this.showResult(data.params);
    },

    idleLabel() {
      const c = this.state.cfg;
      const hold = c.mode === "hold";
      if (c.trigger === "key") return (hold ? "Maintiens\n" : "Appuie sur\n") + "le bouton " + c.key;
      return hold ? "Maintiens\npour parler" : "Appuie\npour parler";
    },

    showIdle() {
      ui.btn.setProperty(hmUI.prop.MORE, { color: COLOR_IDLE });
      ui.btnLabel.setProperty(hmUI.prop.TEXT, this.idleLabel());
      ui.status.setProperty(hmUI.prop.TEXT, "Prêt");
      if (!this.state.cfg.hasUrl) {
        ui.reply.setProperty(hmUI.prop.TEXT, "Configure l'URL :\napp Zepp > Voix Agent > Réglages");
      }
    },

    // ---------- Entrées ----------

    onScreenDown() {
      if (this.state.cfg.mode === "hold") this.start();
    },

    onScreenUp() {
      if (this.state.cfg.mode === "hold") this.stop();
      else this.toggle();
    },

    onPhysicalKey(key, ev) {
      const c = this.state.cfg;
      ui.footer.setProperty(
        hmUI.prop.TEXT,
        "Touche " + (KEY_NAMES[key] || key) + " · " + (EVENT_NAMES[ev] || ev)
      );
      if (c.trigger !== "key" || key !== KEY_CODES[c.key]) return false;
      if (c.mode === "hold") {
        if (ev === KEY_EVENT_PRESS) this.start();
        if (ev === KEY_EVENT_RELEASE) this.stop();
      } else if (ev === KEY_EVENT_CLICK) {
        this.toggle();
      }
      return true; // le bouton choisi n'a plus son action système dans l'app
    },

    toggle() {
      if (this.state.phase === "recording") this.stop();
      else this.start();
    },

    // ---------- Enregistrement ----------

    start() {
      const phase = this.state.phase;
      if (phase === "recording" || phase === "sending") return;
      this.ensurePermission(() => this.startRecording());
    },

    ensurePermission(onGranted) {
      let st;
      try {
        st = queryPermission({ permissions: [MIC_PERMISSION] })[0];
      } catch (e) {}
      if (st === 2) return onGranted();
      try {
        const r = requestPermission({
          permissions: [MIC_PERMISSION],
          callback: (res) => {
            if (res && res[0] === 2) onGranted();
            else ui.reply.setProperty(hmUI.prop.TEXT, "Micro refusé");
          },
        });
        if (r === 1 || r === 2) onGranted();
      } catch (e) {
        onGranted();
      }
    },

    startRecording() {
      let rec;
      try {
        rec = create(id.RECORDER);
        rec.setFormat(codec.OPUS, { target_file: "data://" + FILE });
        rec.start();
      } catch (e) {
        ui.reply.setProperty(hmUI.prop.TEXT, "Échec micro : " + e);
        return;
      }
      const s = this.state;
      s.recorder = rec;
      s.phase = "recording";
      s.t0 = Date.now();
      vibrate(VIBRATOR_SCENE_SHORT_STRONG);
      pauseDropWristScreenOff({ duration: 0 });

      ui.btn.setProperty(hmUI.prop.MORE, { color: COLOR_REC });
      ui.btnLabel.setProperty(hmUI.prop.TEXT, s.cfg.mode === "hold" ? "Relâche\npour envoyer" : "Appuie\npour envoyer");
      ui.reply.setProperty(hmUI.prop.TEXT, "");
      const maxMs = parseInt(s.cfg.maxSec, 10) * 1000;
      const update = () => {
        const sec = Math.floor((Date.now() - s.t0) / 1000);
        ui.status.setProperty(hmUI.prop.TEXT, "● " + sec + " s / " + s.cfg.maxSec + " s");
      };
      update();
      s.tick = setInterval(update, 500);
      s.maxTimer = setTimeout(() => this.stop(), maxMs);
    },

    clearTimers() {
      const s = this.state;
      if (s.tick) clearInterval(s.tick);
      if (s.maxTimer) clearTimeout(s.maxTimer);
      s.tick = null;
      s.maxTimer = null;
    },

    stop() {
      const s = this.state;
      if (s.phase !== "recording") return;
      this.clearTimers();
      try {
        s.recorder.stop();
      } catch (e) {}
      s.recorder = null;
      resetDropWristScreenOff();
      vibrate(VIBRATOR_SCENE_SHORT_STRONG);

      const durationMs = Date.now() - s.t0;
      if (durationMs < MIN_MS) {
        s.phase = "idle";
        this.showIdle();
        ui.reply.setProperty(hmUI.prop.TEXT, "Trop court");
        return;
      }
      s.phase = "sending";
      ui.btn.setProperty(hmUI.prop.MORE, { color: COLOR_BUSY });
      ui.btnLabel.setProperty(hmUI.prop.TEXT, "Envoi…");
      ui.status.setProperty(hmUI.prop.TEXT, "Envoi au téléphone");
      setTimeout(() => this.send(durationMs), 600);
    },

    // ---------- Envoi ----------

    async send(durationMs) {
      let bytes;
      try {
        bytes = readAudio();
      } catch (e) {
        return this.showResult({ state: "error", reply: "Lecture audio : " + e });
      }
      const sid = Date.now() + "-" + Math.floor(Math.random() * 1e4);
      const total = Math.ceil(bytes.length / CHUNK_BYTES);
      try {
        await this.request(
          { method: "audio.begin", params: { id: sid, size: bytes.length, durationMs, format: "opus" } },
          { timeout: 8000 }
        );
        for (let i = 0; i < total; i++) {
          await this.request(
            {
              method: "audio.chunk",
              params: { id: sid, index: i, data: toBase64(bytes.subarray(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES)) },
            },
            { timeout: 8000 }
          );
          ui.status.setProperty(hmUI.prop.TEXT, "Envoi " + Math.round(((i + 1) * 100) / total) + " %");
        }
        ui.status.setProperty(hmUI.prop.TEXT, "Envoi à l'agent…");
        const res = await this.request({ method: "audio.end", params: { id: sid } }, { timeout: 15000 });
        this.showResult(res);
      } catch (e) {
        this.showResult({ state: "error", reply: "Téléphone injoignable" });
      }
    },

    showResult(res) {
      const s = this.state;
      res = res || { state: "error", reply: "Réponse vide" };
      if (res.state === "pending") {
        s.phase = "waiting";
        ui.btn.setProperty(hmUI.prop.MORE, { color: COLOR_IDLE });
        ui.btnLabel.setProperty(hmUI.prop.TEXT, this.idleLabel());
        ui.status.setProperty(hmUI.prop.TEXT, "L'agent réfléchit…");
        ui.reply.setProperty(hmUI.prop.TEXT, "");
        return;
      }
      s.phase = "idle";
      this.showIdle();
      if (res.state === "done") {
        ui.status.setProperty(hmUI.prop.TEXT, "Réponse");
        ui.reply.setProperty(hmUI.prop.TEXT, res.reply || "✓");
        vibrate(VIBRATOR_SCENE_NOTIFICATION);
      } else if (res.state === "sent") {
        ui.status.setProperty(hmUI.prop.TEXT, "Envoyé ✓");
        ui.reply.setProperty(hmUI.prop.TEXT, "");
        vibrate(VIBRATOR_SCENE_SHORT_STRONG);
      } else {
        ui.status.setProperty(hmUI.prop.TEXT, "Échec");
        ui.reply.setProperty(hmUI.prop.TEXT, res.reply || "Erreur");
        vibrate(VIBRATOR_SCENE_NOTIFICATION);
      }
    },
  })
);
