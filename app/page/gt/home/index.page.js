// Voix Agent — page montre.
// Modes (réglés dans l'app Zepp) : écran ou bouton physique, en maintien ou en bascule.
// Le bouton physique est appris sur la montre (premier appui), pas choisi dans une liste.
import * as hmUI from "@zos/ui";
import { getDeviceInfo } from "@zos/device";
import { statSync, openSync, readSync, closeSync, O_RDONLY } from "@zos/fs";
import { create, id, codec } from "@zos/media";
import { queryPermission, requestPermission } from "@zos/app";
import { localStorage } from "@zos/storage";
import { Vibrator, VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_NOTIFICATION } from "@zos/sensor";
import { setPageBrightTime, resetPageBrightTime, pauseDropWristScreenOff, resetDropWristScreenOff } from "@zos/display";
import { onKey, offKey, KEY_EVENT_CLICK, KEY_EVENT_PRESS, KEY_EVENT_RELEASE } from "@zos/interaction";
import { BasePage } from "@zeppos/zml/base-page";
import { DEFAULTS } from "../../../shared/config";

const { width: W, height: H } = getDeviceInfo();
const FILE = "voice.opus";
const CHUNK_BYTES = 3000; // multiple de 3 : base64 concaténable
const MIN_MS = 600;
const MIC_PERMISSION = "device:os.mic";

// ---------- Mise en page (sous la barre système : nom de l'app + heure) ----------
const TOP = Math.round(H * 0.15);
const R = Math.round(Math.min(W, H) * 0.185); // rayon du bouton
const CX = Math.round(W / 2);
const CY = TOP + R + Math.round(H * 0.045);
const RING = R + 12; // anneau de progression
const HALO = R + 16;
const HALO_REC = R + 24;
const STATUS_Y = CY + HALO_REC + 6;
const HINT_Y = STATUS_Y + 46;
const CARD_Y = HINT_Y + 38;
const FOOTER_H = 30;
const CARD_H = H - CARD_Y - FOOTER_H - 10;

const COL = {
  accent: 0xfc6950,
  accentHalo: 0x34180f,
  rec: 0xff3b30,
  recHalo: 0x4a1010,
  busy: 0x3a3a3c,
  busyHalo: 0x1c1c1e,
  ok: 0x34c759,
  okHalo: 0x12341c,
  err: 0xff453a,
  text: 0xffffff,
  muted: 0x8e8e93,
  card: 0x1c1c1e,
};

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

function storeGet(key, def) {
  try {
    const v = localStorage.getItem(key, def);
    return v == null ? def : v;
  } catch (e) {
    return def;
  }
}
function storeSet(key, val) {
  try {
    localStorage.setItem(key, val);
  } catch (e) {}
}

function loadCachedConfig() {
  const base = Object.assign({}, DEFAULTS, { hasUrl: false });
  try {
    const raw = storeGet("cfg", "");
    if (raw) return Object.assign(base, JSON.parse(raw));
  } catch (e) {}
  return base;
}

function fmtTime(ms) {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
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
      learning: false,
      learnedKey: null,
      recorder: null,
      t0: 0,
      tick: null,
      maxTimer: null,
      anim: null,
      animStep: 0,
    },

    onInit() {
      this.state.cfg = loadCachedConfig();
      const k = storeGet("learnedKey", "");
      this.state.learnedKey = k === "" ? null : Number(k);
    },

    build() {
      // Halo, anneau de progression, bouton, icône micro.
      ui.halo = hmUI.createWidget(hmUI.widget.CIRCLE, { center_x: CX, center_y: CY, radius: HALO, color: COL.accentHalo });
      ui.ring = hmUI.createWidget(hmUI.widget.ARC, {
        x: CX - RING,
        y: CY - RING,
        w: RING * 2,
        h: RING * 2,
        start_angle: -90,
        end_angle: -90,
        color: COL.rec,
        line_width: 8,
      });
      ui.btn = hmUI.createWidget(hmUI.widget.CIRCLE, { center_x: CX, center_y: CY, radius: R, color: COL.accent });
      ui.mic = hmUI.createWidget(hmUI.widget.IMG, { x: CX - 48, y: CY - 48, w: 96, h: 96, src: "mic.png" });

      ui.status = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 0,
        y: STATUS_Y,
        w: W,
        h: 46,
        color: COL.text,
        text_size: 34,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: "Prêt",
      });
      ui.hint = hmUI.createWidget(hmUI.widget.TEXT, {
        x: Math.round(W * 0.05),
        y: HINT_Y,
        w: Math.round(W * 0.9),
        h: 34,
        color: COL.muted,
        text_size: 22,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: "",
      });

      ui.card = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: 20,
        y: CARD_Y,
        w: W - 40,
        h: CARD_H,
        radius: 20,
        color: COL.card,
      });
      ui.reply = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 38,
        y: CARD_Y + 12,
        w: W - 76,
        h: CARD_H - 24,
        color: COL.text,
        text_size: 24,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP,
        text: "",
      });

      ui.footer = hmUI.createWidget(hmUI.widget.TEXT, {
        x: 0,
        y: H - FOOTER_H - 4,
        w: W,
        h: FOOTER_H,
        color: COL.accent,
        text_size: 20,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text: "",
      });

      // Appui / relâchement sur tous les éléments du bouton.
      [ui.halo, ui.btn, ui.mic, ui.ring].forEach((w) => {
        w.addEventListener(hmUI.event.CLICK_DOWN, () => this.onScreenDown());
        w.addEventListener(hmUI.event.CLICK_UP, () => this.onScreenUp());
      });
      ui.footer.addEventListener(hmUI.event.CLICK_UP, () => this.startLearning());

      onKey({ callback: (key, ev) => this.onPhysicalKey(key, ev) });

      setPageBrightTime({ brightTime: 120000 });
      this.setReply("");
      this.applyConfig(this.state.cfg);
      this.refreshConfig();
    },

    onDestroy() {
      try {
        offKey();
      } catch (e) {}
      this.clearTimers();
      this.stopAnim();
      if (this.state.recorder) {
        try {
          this.state.recorder.stop();
        } catch (e) {}
      }
      resetPageBrightTime();
      resetDropWristScreenOff();
    },

    // ---------- Affichage ----------

    paint(main, halo, haloRadius) {
      ui.btn.setProperty(hmUI.prop.MORE, { color: main });
      ui.halo.setProperty(hmUI.prop.MORE, { color: halo, radius: haloRadius || HALO });
    },

    setRing(progress) {
      const end = -90 + Math.round(360 * Math.max(0, Math.min(1, progress)));
      ui.ring.setProperty(hmUI.prop.MORE, { start_angle: -90, end_angle: end });
    },

    setStatus(text, color) {
      ui.status.setProperty(hmUI.prop.TEXT, text);
      ui.status.setProperty(hmUI.prop.COLOR, color || COL.text);
    },

    setHint(text) {
      ui.hint.setProperty(hmUI.prop.TEXT, text || "");
    },

    setReply(text) {
      const show = !!text;
      ui.card.setProperty(hmUI.prop.VISIBLE, show);
      ui.reply.setProperty(hmUI.prop.VISIBLE, show);
      ui.reply.setProperty(hmUI.prop.TEXT, text || "");
    },

    setFooter() {
      const c = this.state.cfg;
      ui.footer.setProperty(hmUI.prop.TEXT, c.trigger === "key" && !this.state.learning ? "Changer de bouton" : "");
    },

    idleHint() {
      const c = this.state.cfg;
      const hold = c.mode === "hold";
      if (c.trigger === "key") {
        if (this.state.learnedKey == null) return "Appuie sur le bouton à utiliser";
        return hold ? "Maintiens le bouton pour parler" : "Appuie sur le bouton pour parler";
      }
      return hold ? "Maintiens pour parler" : "Touche pour parler";
    },

    showIdle(keepStatus) {
      this.stopAnim();
      this.paint(COL.accent, COL.accentHalo);
      this.setRing(0);
      if (!keepStatus) this.setStatus("Prêt");
      this.setHint(this.idleHint());
      this.setFooter();
      if (!this.state.cfg.hasUrl) this.setReply("Configure la destination :\napp Zepp › Voix Agent › Réglages");
    },

    startAnim(fn, period) {
      this.stopAnim();
      this.state.animStep = 0;
      this.state.anim = setInterval(() => fn(this.state.animStep++), period);
    },

    stopAnim() {
      if (this.state.anim) clearInterval(this.state.anim);
      this.state.anim = null;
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
      if (save) storeSet("cfg", JSON.stringify(this.state.cfg));
      if (this.state.cfg.trigger === "key" && this.state.learnedKey == null) this.state.learning = true;
      if (this.state.phase === "idle") this.showIdle(this.state.learning);
      if (this.state.learning) this.showLearning();
    },

    onCall(data) {
      if (!data) return;
      if (data.method === "config") this.applyConfig(data.params, true);
      if (data.method === "reply" && this.state.phase === "waiting") this.showResult(data.params);
    },

    // ---------- Apprentissage du bouton physique ----------

    startLearning() {
      if (this.state.cfg.trigger !== "key" || this.state.phase !== "idle") return;
      this.state.learning = true;
      this.showLearning();
    },

    showLearning() {
      this.setStatus("Quel bouton ?", COL.accent);
      this.setHint("Appuie sur le bouton à utiliser");
      this.setFooter();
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
      const s = this.state;
      if (s.cfg.trigger !== "key") return false;

      if (s.learning) {
        if (ev !== KEY_EVENT_RELEASE) return true; // on attend la fin de l'appui
        s.learning = false;
        s.learnedKey = key;
        storeSet("learnedKey", String(key));
        vibrate(VIBRATOR_SCENE_SHORT_STRONG);
        this.showIdle(true);
        this.setStatus("Bouton enregistré", COL.ok);
        return true;
      }

      if (key !== s.learnedKey) return false;
      if (s.cfg.mode === "hold") {
        if (ev === KEY_EVENT_PRESS) this.start();
        if (ev === KEY_EVENT_RELEASE) this.stop();
      } else if (ev === KEY_EVENT_CLICK) {
        this.toggle();
      }
      return true;
    },

    toggle() {
      if (this.state.phase === "recording") this.stop();
      else this.start();
    },

    // ---------- Enregistrement ----------

    start() {
      const s = this.state;
      if (s.learning || s.phase === "recording" || s.phase === "sending") return;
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
            else this.setReply("Micro refusé");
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
        this.setReply("Échec micro : " + e);
        return;
      }
      const s = this.state;
      s.recorder = rec;
      s.phase = "recording";
      s.t0 = Date.now();
      vibrate(VIBRATOR_SCENE_SHORT_STRONG);
      pauseDropWristScreenOff({ duration: 0 });

      this.setReply("");
      this.setFooter();
      this.paint(COL.rec, COL.recHalo, HALO_REC);
      this.setHint(s.cfg.mode === "hold" ? "Relâche pour envoyer" : "Touche pour envoyer");
      const maxMs = parseInt(s.cfg.maxSec, 10) * 1000;
      const update = () => {
        const el = Date.now() - s.t0;
        this.setStatus(fmtTime(el), COL.text);
        this.setRing(el / maxMs);
      };
      update();
      s.tick = setInterval(update, 250);
      // Halo qui « respire » pendant l'enregistrement.
      this.startAnim((i) => ui.halo.setProperty(hmUI.prop.MORE, { radius: i % 2 ? HALO_REC : HALO_REC - 6 }), 500);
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
      this.stopAnim();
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
        this.setStatus("Trop court", COL.muted);
        return;
      }
      s.phase = "sending";
      this.setRing(0);
      this.paint(COL.busy, COL.busyHalo);
      this.setStatus("Envoi…");
      this.setHint("");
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
          const p = (i + 1) / total;
          this.setStatus("Envoi " + Math.round(p * 100) + " %");
          this.setRing(p);
          ui.ring.setProperty(hmUI.prop.MORE, { color: COL.accent });
        }
        this.setStatus("Transmis à l'agent");
        const res = await this.request({ method: "audio.end", params: { id: sid } }, { timeout: 15000 });
        this.showResult(res);
      } catch (e) {
        this.showResult({ state: "error", reply: "Téléphone injoignable" });
      } finally {
        ui.ring.setProperty(hmUI.prop.MORE, { color: COL.rec });
      }
    },

    showResult(res) {
      const s = this.state;
      res = res || { state: "error", reply: "Réponse vide" };
      if (res.state === "pending") {
        s.phase = "waiting";
        this.paint(COL.accent, COL.accentHalo);
        this.setRing(0);
        this.setHint(this.idleHint());
        this.setReply("");
        this.startAnim((i) => this.setStatus("L'agent réfléchit" + ".".repeat((i % 3) + 1), COL.muted), 500);
        return;
      }
      s.phase = "idle";
      this.showIdle(true);
      if (res.state === "done") {
        this.paint(COL.accent, COL.okHalo);
        this.setStatus("Réponse", COL.ok);
        this.setReply(res.reply || "✓");
        vibrate(VIBRATOR_SCENE_NOTIFICATION);
      } else if (res.state === "sent") {
        this.paint(COL.accent, COL.okHalo);
        this.setStatus("Envoyé ✓", COL.ok);
        vibrate(VIBRATOR_SCENE_SHORT_STRONG);
      } else {
        this.setStatus("Échec", COL.err);
        this.setReply(res.reply || "Erreur");
        vibrate(VIBRATOR_SCENE_NOTIFICATION);
      }
    },
  })
);
