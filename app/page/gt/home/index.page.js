// Voix Agent — page montre (design « orbe »).
// Plein écran : orbe lumineuse dont la couleur suit l'état, halo qui respire, barres de voix,
// et écran de réponse dédié dont la taille de texte s'adapte à la longueur.
import * as hmUI from "@zos/ui";
import { getDeviceInfo } from "@zos/device";
import { statSync, openSync, readSync, closeSync, O_RDONLY } from "@zos/fs";
import { create, id, codec } from "@zos/media";
import { queryPermission, requestPermission } from "@zos/app";
import { localStorage } from "@zos/storage";
import { Vibrator, Time, VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_NOTIFICATION } from "@zos/sensor";
import { setPageBrightTime, resetPageBrightTime, pauseDropWristScreenOff, resetDropWristScreenOff } from "@zos/display";
import { onKey, offKey, KEY_BACK, KEY_EVENT_CLICK, KEY_EVENT_PRESS, KEY_EVENT_RELEASE } from "@zos/interaction";
import { BasePage } from "@zeppos/zml/base-page";
import { DEFAULTS } from "../../../shared/config";
import { fitBlock, fitLine } from "./fit";

const { width: W, height: H } = getDeviceInfo();
const FILE = "voice.opus";
const CHUNK_BYTES = 3000; // multiple de 3 : base64 concaténable
const MIN_MS = 600;
const MIC_PERMISSION = "device:os.mic";

const FONT_MED = "fonts/Inter-Medium.ttf";
const FONT_SEMI = "fonts/Inter-SemiBold.ttf";

// ---------- Géométrie (pensée pour 432×514, centrée pour les autres écrans carrés) ----------
const CX = Math.round(W / 2);
const CY = Math.round(H * 0.405);
const ORB = 230;
const GLOW = 400;
const SPIN_R = 131;
const BAR_W = 14;
const BAR_GAP = 12;
const BARS = 5;

const Y_PRIMARY = CY + 128;
const Y_TIMER = CY + 114;
const Y_SECONDARY = Y_PRIMARY + 56;
const Y_PILL = H - 70;

const COL = {
  white: 0xffffff,
  muted: 0x8e8e93,
  soft: 0xd1d1d6,
  pill: 0x1c1c1e,
  green: 0x30d158,
  amber: 0xffb340,
  red: 0xff6961,
  spinner: 0xa8d0ff,
};

// Apparence de l'orbe pour chaque état.
const LOOK = {
  idle: { img: "idle", icon: "mic", breathe: 2800 },
  rec: { img: "rec", icon: null, bars: true, breathe: 900 },
  send: { img: "send", icon: "mic", spinner: true },
  think: { img: "think", icon: null, dots: true, breathe: 1800 },
  done: { img: "done", icon: "check" },
  err: { img: "err", icon: "alert" },
};
const ICONS = { mic: 84, check: 96, alert: 96 };

// ---------- Utilitaires ----------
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
function storeJson(key) {
  try {
    const raw = storeGet(key, "");
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function pad2(n) {
  return n < 10 ? "0" + n : String(n);
}
function fmtTimer(ms) {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + pad2(s % 60);
}

let vibrator = null;
function vibrate(mode) {
  try {
    if (!vibrator) vibrator = new Vibrator();
    vibrator.start({ mode });
  } catch (e) {}
}

let clock = null;
function nowHHMM() {
  try {
    if (!clock) clock = new Time();
    return pad2(clock.getHours()) + ":" + pad2(clock.getMinutes());
  } catch (e) {
    return "";
  }
}

const ui = {};

function text(opts) {
  return hmUI.createWidget(
    hmUI.widget.TEXT,
    Object.assign(
      {
        color: COL.white,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.ELLIPSIS,
        font: FONT_MED,
        text: "",
      },
      opts
    )
  );
}

function show(widgets, visible) {
  widgets.forEach((w) => w && w.setProperty(hmUI.prop.VISIBLE, !!visible));
}

Page(
  BasePage({
    state: {
      cfg: null,
      phase: "idle", // idle | recording | sending | waiting
      look: null,
      overlay: false,
      pressing: false,
      learning: false,
      learnedKey: null,
      keyHasPress: false,
      ignoreKeysUntil: 0,
      recorder: null,
      t0: 0,
      lastDuration: 0,
      timers: {},
      loop: null,
      loopMode: {},
      spinAngle: -90,
      progress: 0,
      breathToken: 0,
      breathAnim: null,
    },

    onInit() {
      const cfg = storeJson("cfg");
      this.state.cfg = Object.assign({}, DEFAULTS, { hasUrl: false, host: "" }, cfg || {});
      const k = storeGet("learnedKey", "");
      this.state.learnedKey = k === "" ? null : Number(k);
    },

    // ======================= Construction =======================

    build() {
      try {
        if (typeof hmUI.setStatusBarVisible === "function") hmUI.setStatusBarVisible(false);
      } catch (e) {}

      // --- Calque principal ---
      ui.clock = text({ x: 0, y: 12, w: W, h: 36, text_size: 26, color: COL.muted, text: nowHHMM() });

      ui.glow = hmUI.createWidget(hmUI.widget.IMG, {
        x: CX - GLOW / 2,
        y: CY - GLOW / 2,
        w: GLOW,
        h: GLOW,
        src: "glow_idle.png",
      });
      ui.spinner = hmUI.createWidget(hmUI.widget.ARC, {
        x: CX - SPIN_R,
        y: CY - SPIN_R,
        w: SPIN_R * 2,
        h: SPIN_R * 2,
        radius: SPIN_R,
        start_angle: -90,
        end_angle: -90,
        line_width: 6,
        color: COL.spinner,
      });
      ui.orb = hmUI.createWidget(hmUI.widget.IMG, {
        x: CX - ORB / 2,
        y: CY - ORB / 2,
        w: ORB,
        h: ORB,
        src: "orb_idle.png",
      });
      ui.icon = hmUI.createWidget(hmUI.widget.IMG, {
        x: CX - ICONS.mic / 2,
        y: CY - ICONS.mic / 2,
        w: ICONS.mic,
        h: ICONS.mic,
        src: "mic.png",
      });
      ui.bars = [];
      for (let i = 0; i < BARS; i++) {
        ui.bars.push(
          hmUI.createWidget(hmUI.widget.FILL_RECT, {
            x: CX - (BARS * BAR_W + (BARS - 1) * BAR_GAP) / 2 + i * (BAR_W + BAR_GAP),
            y: CY - 20,
            w: BAR_W,
            h: 40,
            radius: BAR_W / 2,
            color: COL.white,
          })
        );
      }
      ui.dots = [0, 1, 2].map((i) =>
        hmUI.createWidget(hmUI.widget.CIRCLE, { center_x: CX - 32 + i * 32, center_y: CY, radius: 10, color: COL.white, alpha: 255 })
      );

      ui.primary = text({ x: 16, y: Y_PRIMARY, w: W - 32, h: 56, text_size: 32, font: FONT_SEMI });
      ui.timer = text({ x: 0, y: Y_TIMER, w: W, h: 68, text_size: 56, font: FONT_SEMI });
      ui.secondary = text({
        x: 24,
        y: Y_SECONDARY,
        w: W - 48,
        h: 58,
        text_size: 23,
        color: COL.muted,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP,
      });

      ui.lastPill = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: CX - 120,
        y: Y_PILL + 6,
        w: 240,
        h: 50,
        radius: 25,
        color: COL.pill,
      });
      ui.lastText = text({ x: CX - 120, y: Y_PILL + 6, w: 240, h: 50, text_size: 22, color: COL.soft, text: "Dernière réponse" });
      ui.retryPill = hmUI.createWidget(hmUI.widget.IMG, { x: CX - 134, y: Y_PILL - 4, w: 268, h: 64, src: "pill_reply.png" });
      ui.retryText = text({ x: CX - 134, y: Y_PILL - 4, w: 268, h: 64, text_size: 28, font: FONT_SEMI, text: "Réessayer" });

      // --- Calque « réponse » (au-dessus de tout) ---
      ui.rBg = hmUI.createWidget(hmUI.widget.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: 0x000000 });
      ui.rDot = hmUI.createWidget(hmUI.widget.CIRCLE, { center_x: 34, center_y: 40, radius: 7, color: COL.green });
      ui.rTitle = text({ x: 50, y: 22, w: 220, h: 36, text_size: 26, font: FONT_SEMI, color: COL.green, align_h: hmUI.align.LEFT, text: "Réponse" });
      ui.rTime = text({ x: W - 150, y: 22, w: 126, h: 36, text_size: 26, color: COL.muted, align_h: hmUI.align.RIGHT });
      this.rBox = { x: 28, y: 76, w: W - 56, h: Y_PILL - 76 - 18 };
      ui.rBody = text({
        x: this.rBox.x,
        y: this.rBox.y,
        w: this.rBox.w,
        h: this.rBox.h,
        text_size: 40,
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP,
        line_space: 6,
      });
      ui.rPill = hmUI.createWidget(hmUI.widget.IMG, { x: CX - 134, y: Y_PILL - 4, w: 268, h: 64, src: "pill_reply.png" });
      ui.rMic = hmUI.createWidget(hmUI.widget.IMG, { x: CX - 78, y: Y_PILL + 13, w: 30, h: 30, src: "mic_s.png" });
      ui.rPillText = text({ x: CX - 40, y: Y_PILL - 4, w: 170, h: 64, text_size: 28, font: FONT_SEMI, align_h: hmUI.align.LEFT, text: "Répondre" });
      this.overlayWidgets = [ui.rBg, ui.rDot, ui.rTitle, ui.rTime, ui.rBody, ui.rPill, ui.rMic, ui.rPillText];

      // --- Interactions ---
      const orbTargets = [ui.glow, ui.orb, ui.icon, ui.spinner].concat(ui.bars, ui.dots);
      orbTargets.forEach((w) => {
        w.addEventListener(hmUI.event.CLICK_DOWN, () => this.onPressDown());
        w.addEventListener(hmUI.event.CLICK_UP, () => this.onPressUp());
      });
      ui.glow.addEventListener(hmUI.event.MOVE_OUT, () => this.onPressCancel());

      [ui.lastPill, ui.lastText].forEach((w) => w.addEventListener(hmUI.event.CLICK_UP, () => this.openLastReply()));
      [ui.retryPill, ui.retryText].forEach((w) => w.addEventListener(hmUI.event.CLICK_UP, () => this.retry()));
      ui.secondary.addEventListener(hmUI.event.CLICK_UP, () => this.onSecondaryTap());

      ui.rBg.addEventListener(hmUI.event.CLICK_UP, () => this.closeOverlay());
      ui.rBody.addEventListener(hmUI.event.CLICK_UP, () => this.closeOverlay());
      [ui.rPill, ui.rMic, ui.rPillText].forEach((w) => {
        w.addEventListener(hmUI.event.CLICK_DOWN, () => this.onReplyPillDown());
        w.addEventListener(hmUI.event.CLICK_UP, () => this.onReplyPillUp());
      });

      onKey({ callback: (key, ev) => this.onPhysicalKey(key, ev) });
      try {
        clock = clock || new Time();
        clock.onPerMinute(() => ui.clock.setProperty(hmUI.prop.TEXT, nowHHMM()));
      } catch (e) {}

      setPageBrightTime({ brightTime: 120000 });
      show(this.overlayWidgets, false);
      this.goIdle();
      this.refreshConfig();
    },

    onDestroy() {
      try {
        offKey();
      } catch (e) {}
      try {
        clock && clock.offPerMinute && clock.offPerMinute();
      } catch (e) {}
      Object.keys(this.state.timers).forEach((k) => this.clearTimer(k));
      this.stopLoop();
      this.stopBreath();
      if (this.state.recorder) {
        try {
          this.state.recorder.stop();
        } catch (e) {}
      }
      resetPageBrightTime();
      resetDropWristScreenOff();
    },

    // ======================= Minuteries & animations =======================

    setTimer(name, fn, ms) {
      this.clearTimer(name);
      this.state.timers[name] = setTimeout(() => {
        delete this.state.timers[name];
        fn();
      }, ms);
    },

    clearTimer(name) {
      const t = this.state.timers[name];
      if (t) clearTimeout(t);
      delete this.state.timers[name];
    },

    // Boucle unique (~14 i/s) pour les barres, les points et le spinner.
    startLoop() {
      if (this.state.loop) return;
      this.state.loop = setInterval(() => this.frame(), 70);
    },

    stopLoop() {
      if (this.state.loop) clearInterval(this.state.loop);
      this.state.loop = null;
    },

    frame() {
      const m = this.state.loopMode;
      const t = Date.now() / 1000;
      if (m.bars) {
        for (let i = 0; i < BARS; i++) {
          const a = Math.abs(Math.sin(t * (5.1 + i * 1.7) + i * 1.3));
          const b = Math.abs(Math.sin(t * (2.3 + i * 0.9) + i * 2.1));
          const env = i === 2 ? 1 : i === 1 || i === 3 ? 0.85 : 0.62;
          const h = Math.round(26 + 78 * env * (0.55 * a + 0.45 * b));
          ui.bars[i].setProperty(hmUI.prop.MORE, { y: CY - Math.round(h / 2), h });
        }
      }
      if (m.dots) {
        for (let i = 0; i < 3; i++) {
          const v = Math.max(0, Math.sin(t * 5 - i * 0.9));
          ui.dots[i].setProperty(hmUI.prop.MORE, { alpha: Math.round(70 + 185 * v) });
        }
      }
      if (m.spin) {
        this.state.spinAngle = (this.state.spinAngle + 21) % 360;
        const a = this.state.spinAngle;
        ui.spinner.setProperty(hmUI.prop.MORE, { start_angle: a, end_angle: a + 100 });
      }
    },

    // Respiration du halo : animation native de transparence, aller-retour.
    breathe(period) {
      this.stopBreath();
      if (!period) return;
      const token = this.state.breathToken;
      const half = (from, to) => {
        if (token !== this.state.breathToken) return;
        try {
          this.state.breathAnim = ui.glow.setProperty(hmUI.prop.ANIM, {
            anim_steps: [
              { anim_rate: "easeinout", anim_duration: Math.round(period / 2), anim_from: from, anim_to: to, anim_prop: hmUI.prop.ALPHA },
            ],
            anim_fps: 20,
            anim_complete_func: () => half(to, from),
          });
        } catch (e) {}
      };
      half(255, 120);
    },

    stopBreath() {
      this.state.breathToken++;
      const id = this.state.breathAnim;
      this.state.breathAnim = null;
      if (id != null) {
        try {
          ui.glow.setProperty(hmUI.prop.ANIM_STATUS, { anim_id: id, anim_status: hmUI.anim_status.STOP });
        } catch (e) {}
      }
      try {
        ui.glow.setProperty(hmUI.prop.MORE, { alpha: 255 });
      } catch (e) {}
    },

    // ======================= Apparence =======================

    setLook(name) {
      const look = LOOK[name];
      if (this.state.look !== name) {
        this.state.look = name;
        ui.glow.setProperty(hmUI.prop.MORE, { src: "glow_" + look.img + ".png" });
        ui.orb.setProperty(hmUI.prop.MORE, { src: "orb_" + look.img + ".png" });
        this.breathe(look.breathe);
      }
      if (look.icon) {
        const s = ICONS[look.icon];
        ui.icon.setProperty(hmUI.prop.MORE, { x: CX - s / 2, y: CY - s / 2, w: s, h: s, src: look.icon + ".png" });
      }
      show([ui.icon], !!look.icon);
      show(ui.bars, !!look.bars);
      show(ui.dots, !!look.dots);
      show([ui.spinner], !!look.spinner);
      this.state.loopMode = { bars: !!look.bars, dots: !!look.dots, spin: false };
      if (look.spinner) this.setProgress(0);
      if (look.bars || look.dots) this.startLoop();
      else this.stopLoop();
    },

    // Spinner en mode « progression » (0..1).
    setProgress(p) {
      this.state.loopMode.spin = false;
      const end = -90 + Math.round(360 * Math.max(0, Math.min(1, p)));
      ui.spinner.setProperty(hmUI.prop.MORE, { start_angle: -90, end_angle: Math.max(end, -89) });
    },

    // Spinner en mode « rotation » (attente).
    spin() {
      this.state.loopMode.spin = true;
      this.startLoop();
    },

    setPrimary(str, color) {
      show([ui.timer], false);
      show([ui.primary], true);
      const size = fitLine(str, W - 32, [36, 34, 32, 30, 28, 26], "semibold");
      ui.primary.setProperty(hmUI.prop.MORE, { text: str, text_size: size, color: color || COL.white });
    },

    setTimerText(str) {
      show([ui.primary], false);
      show([ui.timer], true);
      ui.timer.setProperty(hmUI.prop.TEXT, str);
    },

    setSecondary(str, color) {
      ui.secondary.setProperty(hmUI.prop.MORE, { text: str || "", color: color || COL.muted });
    },

    setPills(which) {
      show([ui.lastPill, ui.lastText], which === "last");
      show([ui.retryPill, ui.retryText], which === "retry");
    },

    // ======================= États =======================

    idlePrimary() {
      const c = this.state.cfg;
      const hold = c.mode === "hold";
      if (c.trigger === "key") return hold ? "Maintiens le bouton" : "Appuie sur le bouton";
      return hold ? "Maintiens pour parler" : "Touche pour parler";
    },

    idleSecondary() {
      const c = this.state.cfg;
      if (!c.hasUrl) return ["Destination à configurer dans l'app Zepp", COL.amber];
      if (c.trigger === "key") return ["Changer de bouton", COL.soft];
      return [c.host || "", COL.muted];
    },

    goIdle(primaryOverride, primaryColor) {
      const s = this.state;
      s.phase = "idle";
      this.clearTimer("flash");
      this.setLook("idle");
      if (s.cfg.trigger === "key" && s.learnedKey == null) s.learning = true;
      if (s.learning) {
        this.setPrimary("Quel bouton ?", COL.white);
        this.setSecondary("Appuie sur le bouton de la montre à utiliser", COL.soft);
        this.setPills(null);
        return;
      }
      this.setPrimary(primaryOverride || this.idlePrimary(), primaryColor);
      const [sec, col] = this.idleSecondary();
      this.setSecondary(sec, col);
      this.setPills(storeJson("lastReply") ? "last" : null);
    },

    // Message bref puis retour au repos.
    flash(primary, color, ms) {
      this.goIdle(primary, color);
      this.setTimer("flash", () => {
        if (this.state.phase === "idle" && !this.state.overlay) this.goIdle();
      }, ms || 1500);
    },

    // ======================= Configuration =======================

    refreshConfig() {
      this.request({ method: "config.get", params: {} }, { timeout: 5000 })
        .then((cfg) => this.applyConfig(cfg, true))
        .catch(() => {});
    },

    applyConfig(cfg, save) {
      if (!cfg) return;
      this.state.cfg = Object.assign({}, DEFAULTS, { hasUrl: false, host: "" }, cfg);
      if (save) storeSet("cfg", JSON.stringify(this.state.cfg));
      if (this.state.cfg.trigger !== "key") this.state.learning = false;
      if (this.state.phase === "idle" && this.state.look !== "done" && this.state.look !== "err") this.goIdle();
    },

    onCall(data) {
      if (!data) return;
      if (data.method === "config") this.applyConfig(data.params, true);
      if (data.method === "reply" && this.state.phase === "waiting") this.showResult(data.params);
    },

    // ======================= Entrées =======================

    onPressDown() {
      if (this.state.overlay) return;
      this.state.pressing = true;
      if (this.state.cfg.mode === "hold") this.start();
    },

    onPressUp() {
      if (!this.state.pressing) return;
      this.state.pressing = false;
      if (this.state.cfg.mode === "hold") this.stop();
      else this.toggle();
    },

    // Doigt sorti de la zone : en maintien on envoie, en bascule on annule le tap.
    onPressCancel() {
      if (!this.state.pressing) return;
      this.state.pressing = false;
      if (this.state.cfg.mode === "hold") this.stop();
    },

    onReplyPillDown() {
      this.state.pressing = true;
      if (this.state.cfg.mode === "hold") {
        // On reste sur l'écran réponse pendant l'appui : la pastille affiche l'enregistrement.
        this.start();
      }
    },

    onReplyPillUp() {
      if (!this.state.pressing) return;
      this.state.pressing = false;
      if (this.state.cfg.mode === "hold") {
        this.closeOverlay(true);
        this.stop();
      } else {
        this.closeOverlay(true);
        this.start();
      }
    },

    onSecondaryTap() {
      const s = this.state;
      if (s.phase !== "idle" || s.cfg.trigger !== "key" || s.learning) return;
      s.learning = true;
      this.goIdle();
    },

    onPhysicalKey(key, ev) {
      const s = this.state;
      if (Date.now() < s.ignoreKeysUntil && key === s.learnedKey) return true;

      if (s.cfg.trigger === "key" && s.learning) {
        s.learning = false;
        s.learnedKey = key;
        s.keyHasPress = ev === KEY_EVENT_PRESS;
        s.ignoreKeysUntil = Date.now() + 900; // ignore la fin de cet appui
        storeSet("learnedKey", String(key));
        vibrate(VIBRATOR_SCENE_SHORT_STRONG);
        this.flash("Bouton enregistré", COL.green, 1500);
        return true;
      }

      if (s.cfg.trigger === "key" && key === s.learnedKey) {
        if (ev === KEY_EVENT_PRESS) s.keyHasPress = true;
        if (s.overlay) this.closeOverlay(true);
        if (s.cfg.mode === "hold" && s.keyHasPress) {
          if (ev === KEY_EVENT_PRESS) this.start();
          if (ev === KEY_EVENT_RELEASE) this.stop();
        } else if (ev === KEY_EVENT_CLICK) {
          this.toggle();
        }
        return true;
      }

      if (key === KEY_BACK && s.overlay) {
        if (ev === KEY_EVENT_CLICK || ev === KEY_EVENT_RELEASE) this.closeOverlay();
        return true;
      }
      return false;
    },

    toggle() {
      if (this.state.phase === "recording") this.stop();
      else this.start();
    },

    // ======================= Enregistrement =======================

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
            else this.showError("Micro refusé", "Autorise le micro pour Voix Agent.");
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
        this.showError("Micro indisponible", String(e));
        return;
      }
      const s = this.state;
      s.recorder = rec;
      s.phase = "recording";
      s.t0 = Date.now();
      this.clearTimer("flash");
      vibrate(VIBRATOR_SCENE_SHORT_STRONG);
      pauseDropWristScreenOff({ duration: 0 });

      this.setLook("rec");
      this.setPills(null);
      this.setSecondary(s.cfg.mode === "hold" ? "Relâche pour envoyer" : "Touche pour envoyer", COL.soft);
      const maxMs = parseInt(s.cfg.maxSec, 10) * 1000;
      const tick = () => {
        if (s.phase !== "recording") return;
        const label = fmtTimer(Date.now() - s.t0);
        this.setTimerText(label);
        if (s.overlay) ui.rPillText.setProperty(hmUI.prop.TEXT, "• " + label);
        this.setTimer("tick", tick, 250);
      };
      tick();
      this.setTimer("max", () => this.stop(), maxMs);
    },

    stop() {
      const s = this.state;
      if (s.phase !== "recording") return;
      this.clearTimer("tick");
      this.clearTimer("max");
      try {
        s.recorder.stop();
      } catch (e) {}
      s.recorder = null;
      resetDropWristScreenOff();
      vibrate(VIBRATOR_SCENE_SHORT_STRONG);
      if (s.overlay) this.closeOverlay(true);

      const durationMs = Date.now() - s.t0;
      if (durationMs < MIN_MS) {
        this.flash("Trop court", COL.muted, 1200);
        return;
      }
      s.lastDuration = durationMs;
      this.setTimer("send", () => this.send(durationMs), 500);
      this.beginSending();
    },

    beginSending() {
      this.state.phase = "sending";
      this.setLook("send");
      this.setPills(null);
      this.setPrimary("Envoi…");
      this.setSecondary("0 %", COL.muted);
    },

    retry() {
      const s = this.state;
      if (s.phase !== "idle" || !s.lastDuration) return;
      this.beginSending();
      this.send(s.lastDuration);
    },

    // ======================= Envoi =======================

    async send(durationMs) {
      let bytes;
      try {
        bytes = readAudio();
      } catch (e) {
        return this.showResult({ state: "error", reply: "Lecture audio impossible" });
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
          this.setProgress(p);
          this.setSecondary(Math.round(p * 100) + " %", COL.muted);
        }
        this.setPrimary("Transmission…");
        this.setSecondary(this.state.cfg.host || "", COL.muted);
        this.spin();
        const res = await this.request({ method: "audio.end", params: { id: sid } }, { timeout: 15000 });
        this.showResult(res);
      } catch (e) {
        this.showResult({ state: "error", reply: "Téléphone injoignable. Ouvre l'app Zepp et réessaie." });
      }
    },

    showResult(res) {
      const s = this.state;
      res = res || { state: "error", reply: "Réponse vide" };
      if (res.state === "pending") {
        s.phase = "waiting";
        this.setLook("think");
        this.setPills(null);
        this.setPrimary("L'agent réfléchit…");
        this.setSecondary(s.cfg.host || "", COL.muted);
        return;
      }
      if (res.state === "done") {
        const reply = { text: res.reply || "C'est fait.", time: nowHHMM() };
        storeSet("lastReply", JSON.stringify(reply));
        this.goIdle();
        this.openOverlay(reply);
        vibrate(VIBRATOR_SCENE_NOTIFICATION);
        return;
      }
      if (res.state === "sent") {
        s.phase = "idle";
        this.setLook("done");
        this.setPills(null);
        this.setPrimary("Envoyé");
        this.setSecondary(s.cfg.host || "", COL.muted);
        vibrate(VIBRATOR_SCENE_SHORT_STRONG);
        this.setTimer("flash", () => {
          if (this.state.phase === "idle" && this.state.look === "done") this.goIdle();
        }, 2500);
        return;
      }
      this.showError("Échec de l'envoi", res.reply || "Erreur inconnue");
    },

    showError(title, detail) {
      const s = this.state;
      s.phase = "idle";
      this.setLook("err");
      this.setPrimary(title);
      this.setSecondary(detail, COL.soft);
      this.setPills(s.lastDuration ? "retry" : null);
      vibrate(VIBRATOR_SCENE_NOTIFICATION);
    },

    // ======================= Écran réponse =======================

    openOverlay(reply) {
      const s = this.state;
      s.overlay = true;
      const b = this.rBox;
      const size = fitBlock(reply.text, b.w, b.h, [52, 48, 44, 40, 37, 34, 31, 28], "medium", 6);
      ui.rTime.setProperty(hmUI.prop.TEXT, reply.time || "");
      ui.rPillText.setProperty(hmUI.prop.TEXT, "Répondre");
      ui.rBody.setProperty(hmUI.prop.MORE, { text: reply.text, text_size: size });
      show(this.overlayWidgets, true);
      // Apparition douce : fondu + léger glissement vers le haut.
      try {
        ui.rBody.setProperty(hmUI.prop.ANIM, {
          anim_steps: [
            { anim_rate: "easeout", anim_duration: 380, anim_from: 0, anim_to: 255, anim_prop: hmUI.prop.ALPHA },
            { anim_rate: "easeout", anim_duration: 380, anim_from: b.y + 26, anim_to: b.y, anim_prop: hmUI.prop.Y },
          ],
          anim_fps: 25,
        });
      } catch (e) {}
    },

    closeOverlay(keepPhase) {
      if (!this.state.overlay) return;
      this.state.overlay = false;
      show(this.overlayWidgets, false);
      if (!keepPhase && this.state.phase === "idle") this.goIdle();
    },

    openLastReply() {
      const s = this.state;
      if (s.phase !== "idle" || s.overlay) return;
      const last = storeJson("lastReply");
      if (last) this.openOverlay(last);
    },
  })
);
