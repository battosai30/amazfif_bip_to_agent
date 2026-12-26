// Voix Agent — page montre (design « aurore »).
// Plein écran : orbe vivante (animations natives image par image), halo qui réagit à la voix,
// anneau d'envoi, et écran de réponse dont la taille de texte s'adapte à la longueur.
import * as hmUI from "@zos/ui";
import { getDeviceInfo } from "@zos/device";
import { statSync, openSync, readSync, closeSync, rmSync, O_RDONLY } from "@zos/fs";
import { create, id, codec } from "@zos/media";
import { queryPermission, requestPermission } from "@zos/app";
import { localStorage } from "@zos/storage";
import { Vibrator, Time, VIBRATOR_SCENE_SHORT_STRONG, VIBRATOR_SCENE_NOTIFICATION } from "@zos/sensor";
import {
  setPageBrightTime,
  resetPageBrightTime,
  pauseDropWristScreenOff,
  resetDropWristScreenOff,
  setWakeUpRelaunch,
} from "@zos/display";
import { onKey, offKey, KEY_BACK, KEY_EVENT_CLICK, KEY_EVENT_PRESS, KEY_EVENT_RELEASE } from "@zos/interaction";
import { getText } from "@zos/i18n";
import { BasePage } from "@zeppos/zml/base-page";
import { DEFAULTS } from "../../../shared/config";
import { fitBlock, fitLine } from "./fit";

const { width: W, height: H } = getDeviceInfo();
const FILE = "voice.opus";
const CHUNK_BYTES = 3000; // multiple de 3 : base64 concaténable
const MIN_MS = 600;
const BRIGHT_MS = 120000;
const ASK_MS = 4000; // en attente : la réponse est poussée par le téléphone, et redemandée au cas où
const WAIT_MAX_MS = 600000;
const RESUME_MAX_MS = 3600000; // au-delà, une attente interrompue est oubliée au lancement
const MIC_PERMISSION = "device:os.mic";

const FONT_MED = "fonts/Inter-Medium.ttf";
const FONT_SEMI = "fonts/Inter-SemiBold.ttf";

// ---------- Géométrie (unités de l'app, 432 x 514) ----------
// Mesuré sur la montre : l'affichage de l'app est réduit x0,9 (boîtes, textes, formes), et l'outil Zepp
// réduit aussi les images x0,9 à la compilation (designWidth 480). Pour que tout reste aligné, le code
// déclare pour chaque image la TAILLE DU FICHIER SOURCE (voir tools/gen_assets.py).
const K = W / 432;
const S = (v) => Math.round(v * K);
const CX = Math.round(W / 2);
const CY = Math.round(H * 0.39);
const FRAME = S(260); // images d'orbe (fixes et animées)
const GLOW = S(400);
const SPIN_R = S(130);
const ICONS = { mic: S(80), check: S(100), alert: S(100) };
const PILL_W = S(300);
const PILL_H = S(70);
const MIC_S = S(30);
const t = (key) => getText(key);

const Y_PRIMARY = CY + S(134);
const Y_TIMER = CY + S(122);
const Y_SECONDARY = Y_PRIMARY + S(52);
const Y_PILL = H - S(72);
const AGENT_W = S(240);

const COL = {
  white: 0xffffff,
  muted: 0x8e8e93,
  soft: 0xd1d1d6,
  pill: 0x1c1c1e,
  agent: 0x4a2260,
  green: 0x30d158,
  amber: 0xffb340,
  spinner: 0xbfd4ff,
};

// Animations natives (dossier assets/gt.s/anim) : préfixe -> images/s.
const ANIM_FRAMES = 20;
const ANIM_FPS = { idle: 10, rec: 16, think: 14 };

// Apparence de chaque état.
const LOOK = {
  idle: { anim: "idle", orb: "idle", glow: "idle", icon: "mic", breathe: 3000 },
  rec: { anim: "rec", orb: "rec", glow: "rec0", icon: null, breathe: 0 },
  send: { anim: "think", orb: "think", glow: "think", icon: null, spinner: true, breathe: 0 },
  think: { anim: "think", orb: "think", glow: "think", icon: null, breathe: 1800 },
  done: { anim: null, orb: "done", glow: "done", icon: "check", breathe: 0 },
  err: { anim: null, orb: "err", glow: "err", icon: "alert", breathe: 0 },
};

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

function fileSize() {
  try {
    const st = statSync({ path: FILE });
    return st && st.size ? st.size : 0;
  } catch (e) {
    return 0;
  }
}

// L'enregistreur réécrit le fichier sans le raccourcir : sans cela, un message court garderait la fin du précédent.
function removeOldAudio() {
  try {
    rmSync({ path: FILE });
  } catch (e) {}
}

function readAudio() {
  const size = fileSize();
  if (!size) throw new Error("fichier vide");
  const buffer = new ArrayBuffer(size);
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

function img(x, y, size, src) {
  return hmUI.createWidget(hmUI.widget.IMG, { x, y, w: size, h: size, src });
}

function show(widgets, visible) {
  widgets.forEach((w) => w && w.setProperty(hmUI.prop.VISIBLE, !!visible));
}

function animControl(w, run) {
  try {
    w.setProperty(hmUI.prop.ANIM_STATUS, run ? hmUI.anim_status.START : hmUI.anim_status.STOP);
  } catch (e) {}
}

Page(
  BasePage({
    state: {
      cfg: null,
      agentId: "", // agent choisi
      sentTo: null, // agent de la dernière demande : { id, name }
      aside: false, // une réponse est attendue, mais l'utilisateur est revenu à l'accueil
      replyFrom: null, // agent de la réponse affichée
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
      spinAngle: -90,
      breathToken: 0,
      breathAnim: null,
      voice: { size: 0, t: 0, ema: 0, level: -1 },
    },

    onInit() {
      const cfg = storeJson("cfg");
      this.state.cfg = Object.assign({}, DEFAULTS, { agents: [] }, cfg || {});
      this.state.agentId = storeGet("agent", "");
      const k = storeGet("learnedKey", "");
      this.state.learnedKey = k === "" ? null : Number(k);
    },

    // ======================= Construction =======================

    build() {
      try {
        if (typeof hmUI.setStatusBarVisible === "function") hmUI.setStatusBarVisible(false);
      } catch (e) {}

      // --- Calque principal (du fond vers le dessus) ---
      ui.clock = text({ x: 0, y: S(12), w: W, h: S(36), text_size: S(26), color: COL.muted, text: nowHHMM() });

      ui.glow = img(CX - GLOW / 2, CY - GLOW / 2, GLOW, "glow_idle.png");
      // Orbe fixe : visible pour les états sans animation, et filet de sécurité sous l'animation.
      ui.orb = img(CX - FRAME / 2, CY - FRAME / 2, FRAME, "orb_idle.png");
      ui.anims = {};
      Object.keys(ANIM_FPS).forEach((name) => {
        ui.anims[name] = hmUI.createWidget(hmUI.widget.IMG_ANIM, {
          x: CX - FRAME / 2,
          y: CY - FRAME / 2,
          anim_path: "anim",
          anim_prefix: name,
          anim_ext: "png",
          anim_fps: ANIM_FPS[name],
          anim_size: ANIM_FRAMES,
          repeat_count: 0,
          anim_status: hmUI.anim_status.STOP,
        });
        ui.anims[name].setProperty(hmUI.prop.VISIBLE, false);
      });
      ui.spinner = hmUI.createWidget(hmUI.widget.ARC, this.spinnerProps(-90, -90));
      ui.icon = img(CX - ICONS.mic / 2, CY - ICONS.mic / 2, ICONS.mic, "mic.png");

      ui.primary = text({ x: S(16), y: Y_PRIMARY, w: W - S(32), h: S(54), text_size: S(34), font: FONT_SEMI });
      ui.timer = text({ x: 0, y: Y_TIMER, w: W, h: S(68), text_size: S(56), font: FONT_SEMI });
      ui.secondary = text({ x: S(24), y: Y_SECONDARY, w: W - S(48), h: S(34), text_size: S(23), color: COL.muted });

      ui.lastPill = hmUI.createWidget(hmUI.widget.FILL_RECT, {
        x: CX - S(120),
        y: Y_PILL + S(6),
        w: S(240),
        h: S(50),
        radius: S(25),
        color: COL.pill,
      });
      ui.lastText = text({ x: CX - S(120), y: Y_PILL + S(6), w: S(240), h: S(50), text_size: S(22), color: COL.soft, text: t("last_reply") });
      ui.retryPill = hmUI.createWidget(hmUI.widget.IMG, { x: CX - PILL_W / 2, y: Y_PILL - S(4), w: PILL_W, h: PILL_H, src: "pill_reply.png" });
      ui.retryText = text({ x: CX - PILL_W / 2, y: Y_PILL - S(4), w: PILL_W, h: PILL_H, text_size: S(28), font: FONT_SEMI, text: t("retry") });
      // Agent choisi : pastille affichée à la place de la ligne secondaire quand il y a plusieurs agents.
      const agentBox = { x: CX - AGENT_W / 2, y: Y_SECONDARY + S(4), w: AGENT_W, h: S(46) };
      ui.agentPill = hmUI.createWidget(hmUI.widget.FILL_RECT, Object.assign({ radius: S(23), color: COL.agent }, agentBox));
      ui.agentText = text(Object.assign({ text_size: S(26), font: FONT_SEMI }, agentBox));

      // --- Calque « réponse » (au-dessus de tout) ---
      ui.rBg = hmUI.createWidget(hmUI.widget.FILL_RECT, { x: 0, y: 0, w: W, h: H, color: 0x000000 });
      ui.rDot = hmUI.createWidget(hmUI.widget.CIRCLE, { center_x: S(34), center_y: S(40), radius: S(7), color: COL.green });
      ui.rTitle = text({ x: S(50), y: S(22), w: S(220), h: S(36), text_size: S(26), font: FONT_SEMI, color: COL.green, align_h: hmUI.align.LEFT, text: t("reply_title") });
      ui.rTime = text({ x: W - S(150), y: S(22), w: S(126), h: S(36), text_size: S(26), color: COL.muted, align_h: hmUI.align.RIGHT });
      this.rBox = { x: S(28), y: S(76), w: W - S(56), h: Y_PILL - S(76) - S(18) };
      ui.rBody = text({
        x: this.rBox.x,
        y: this.rBox.y,
        w: this.rBox.w,
        h: this.rBox.h,
        text_size: S(40),
        align_h: hmUI.align.LEFT,
        align_v: hmUI.align.TOP,
        text_style: hmUI.text_style.WRAP,
        line_space: S(6),
      });
      ui.rPill = hmUI.createWidget(hmUI.widget.IMG, { x: CX - PILL_W / 2, y: Y_PILL - S(4), w: PILL_W, h: PILL_H, src: "pill_reply.png" });
      ui.rMic = hmUI.createWidget(hmUI.widget.IMG, { x: CX - S(88), y: Y_PILL - S(4) + (PILL_H - MIC_S) / 2, w: MIC_S, h: MIC_S, src: "mic_s.png" });
      ui.rPillText = text({ x: CX - S(48), y: Y_PILL - S(4), w: S(190), h: PILL_H, text_size: S(28), font: FONT_SEMI, align_h: hmUI.align.LEFT, text: t("reply_button") });
      this.overlayWidgets = [ui.rBg, ui.rDot, ui.rTitle, ui.rTime, ui.rBody, ui.rPill, ui.rMic, ui.rPillText];

      // --- Interactions ---
      const orbTargets = [ui.glow, ui.orb, ui.icon, ui.spinner].concat(Object.values(ui.anims));
      orbTargets.forEach((w) => {
        w.addEventListener(hmUI.event.CLICK_DOWN, () => this.onPressDown());
        w.addEventListener(hmUI.event.CLICK_UP, () => this.onPressUp());
      });
      ui.glow.addEventListener(hmUI.event.MOVE_OUT, () => this.onPressCancel());

      [ui.agentPill, ui.agentText].forEach((w) => w.addEventListener(hmUI.event.CLICK_UP, () => this.nextAgent()));
      // Après un échec, toucher le message ramène au repos (et au choix de l'agent).
      [ui.primary, ui.secondary].forEach((w) =>
        w.addEventListener(hmUI.event.CLICK_UP, () => {
          if (this.state.phase === "idle" && this.state.look === "err" && !this.state.overlay) this.goIdle();
        })
      );
      [ui.lastPill, ui.lastText].forEach((w) => w.addEventListener(hmUI.event.CLICK_UP, () => this.openLastReply()));
      [ui.retryPill, ui.retryText].forEach((w) => w.addEventListener(hmUI.event.CLICK_UP, () => this.retry()));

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

      setPageBrightTime({ brightTime: BRIGHT_MS });
      show(this.overlayWidgets, false);
      this.goIdle();
      this.refreshConfig();
      this.resumeWaiting();
    },

    onDestroy() {
      try {
        offKey();
      } catch (e) {}
      try {
        clock && clock.offPerMinute && clock.offPerMinute();
      } catch (e) {}
      Object.keys(this.state.timers).forEach((k) => this.clearTimer(k));
      this.stopBreath();
      Object.values(ui.anims || {}).forEach((w) => animControl(w, false));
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
      half(255, 130);
    },

    stopBreath() {
      this.state.breathToken++;
      const animId = this.state.breathAnim;
      this.state.breathAnim = null;
      if (animId != null) {
        try {
          ui.glow.setProperty(hmUI.prop.ANIM_STATUS, { anim_id: animId, anim_status: hmUI.anim_status.STOP });
        } catch (e) {}
      }
      try {
        ui.glow.setProperty(hmUI.prop.MORE, { alpha: 255 });
      } catch (e) {}
    },

    // ======================= Apparence =======================

    spinnerProps(start, end) {
      return {
        x: CX - SPIN_R,
        y: CY - SPIN_R,
        w: SPIN_R * 2,
        h: SPIN_R * 2,
        radius: SPIN_R,
        start_angle: start,
        end_angle: end,
        line_width: S(6),
        color: COL.spinner,
      };
    },

    setLook(name) {
      const look = LOOK[name];
      const prev = this.state.look;
      this.state.look = name;
      if (!prev || LOOK[prev].glow !== look.glow) ui.glow.setProperty(hmUI.prop.MORE, { src: "glow_" + look.glow + ".png" });
      if (!prev || LOOK[prev].orb !== look.orb) ui.orb.setProperty(hmUI.prop.MORE, { src: "orb_" + look.orb + ".png" });
      if (!prev || LOOK[prev].anim !== look.anim) {
        Object.keys(ui.anims).forEach((k) => {
          const on = k === look.anim;
          ui.anims[k].setProperty(hmUI.prop.VISIBLE, on);
          animControl(ui.anims[k], on);
        });
      }
      if (prev !== name) this.breathe(look.breathe);
      if (look.icon) {
        const s = ICONS[look.icon];
        ui.icon.setProperty(hmUI.prop.MORE, { x: CX - s / 2, y: CY - s / 2, w: s, h: s, src: look.icon + ".png" });
      }
      show([ui.icon], !!look.icon);
      show([ui.spinner], !!look.spinner);
      this.clearTimer("spin");
      if (look.spinner) this.setProgress(0);
      this.state.voice.level = -1;
    },

    // Anneau en mode « progression » (0..1).
    setProgress(p) {
      this.clearTimer("spin");
      const end = -90 + Math.round(360 * Math.max(0, Math.min(1, p)));
      ui.spinner.setProperty(hmUI.prop.MORE, this.spinnerProps(-90, Math.max(end, -88)));
    },

    // Anneau en mode « rotation » (attente de la destination).
    spin() {
      const step = () => {
        this.state.spinAngle = (this.state.spinAngle + 24) % 360;
        const a = this.state.spinAngle;
        ui.spinner.setProperty(hmUI.prop.MORE, this.spinnerProps(a, a + 110));
        this.setTimer("spin", step, 70);
      };
      step();
    },

    // Halo qui suit la voix : le fichier Opus grossit plus vite quand on parle que dans le silence.
    updateVoiceGlow() {
      const v = this.state.voice;
      const now = Date.now();
      const size = fileSize();
      if (v.t && now > v.t) {
        const rate = ((size - v.size) * 1000) / (now - v.t); // octets/s
        v.ema = v.ema * 0.55 + Math.max(0, rate) * 0.45;
      }
      v.size = size;
      v.t = now;
      const level = v.ema > 2300 ? 2 : v.ema > 1100 ? 1 : 0;
      if (level !== v.level) {
        v.level = level;
        ui.glow.setProperty(hmUI.prop.MORE, { src: "glow_rec" + level + ".png" });
      }
    },

    setPrimary(str, color) {
      show([ui.timer], false);
      show([ui.primary], true);
      const size = fitLine(str, W - S(32), [S(36), S(34), S(32), S(30), S(28), S(26)], "semibold");
      ui.primary.setProperty(hmUI.prop.MORE, { text: str, text_size: size, color: color || COL.white });
    },

    setTimerText(str) {
      show([ui.primary], false);
      show([ui.timer], true);
      ui.timer.setProperty(hmUI.prop.TEXT, str);
    },

    setSecondary(str, color) {
      show([ui.agentPill, ui.agentText], false);
      ui.secondary.setProperty(hmUI.prop.MORE, { text: str || "", color: color || COL.muted });
    },

    // Nom de l'agent : pastille à toucher pour en changer, ou simple texte s'il n'y en a qu'un.
    setAgent(agent) {
      const name = agent ? agent.name : "";
      if (this.state.cfg.agents.length < 2) {
        this.setSecondary(name, COL.muted);
        return;
      }
      this.setSecondary("");
      const label = name + " »";
      const size = fitLine(label, AGENT_W - S(28), [S(26), S(24), S(22), S(20), S(18)], "semibold");
      ui.agentText.setProperty(hmUI.prop.MORE, { text: label, text_size: size });
      show([ui.agentPill, ui.agentText], true);
    },

    setPills(which) {
      show([ui.lastPill, ui.lastText], which === "last");
      show([ui.retryPill, ui.retryText], which === "retry");
    },

    // ======================= États =======================

    idlePrimary() {
      const c = this.state.cfg;
      const hold = c.mode === "hold";
      if (c.trigger === "key") return t(hold ? "idle_hold_key" : "idle_toggle_key");
      return t(hold ? "idle_hold_screen" : "idle_toggle_screen");
    },

    // ======================= Agents =======================

    // Agent choisi ; s'il a disparu des réglages, le premier de la liste.
    agent() {
      const { agents } = this.state.cfg;
      return agents.find((a) => a.id === this.state.agentId) || agents[0] || null;
    },

    selectAgent(id) {
      this.state.agentId = id;
      storeSet("agent", id);
    },

    // Pendant une attente, changer d'agent ramène à l'accueil : la réponse s'affichera quand elle arrivera.
    nextAgent() {
      const s = this.state;
      const { agents } = s.cfg;
      if (s.overlay || s.learning || agents.length < 2 || (s.phase !== "idle" && s.phase !== "waiting")) return;
      if (s.phase === "waiting") s.aside = true;
      this.selectAgent(agents[(agents.indexOf(this.agent()) + 1) % agents.length].id);
      vibrate(VIBRATOR_SCENE_SHORT_STRONG);
      this.goIdle();
    },

    // Répondre depuis l'écran réponse s'adresse à l'agent qui a parlé.
    answerSameAgent() {
      const from = this.state.replyFrom;
      if (from && this.state.cfg.agents.some((a) => a.id === from.id)) this.selectAgent(from.id);
    },

    awaiting(id) {
      const s = this.state;
      return s.sid === id && (s.phase === "waiting" || s.phase === "sending" || (s.phase === "idle" && s.aside));
    },

    goIdle(primaryOverride, primaryColor) {
      const s = this.state;
      s.phase = "idle";
      this.clearTimer("flash");
      this.setLook("idle");
      if (s.cfg.trigger === "key" && s.learnedKey == null) s.learning = true;
      if (s.learning) {
        this.setPrimary(t("learn_title"), COL.white);
        this.setSecondary(t("learn_hint"), COL.soft);
        this.setPills(null);
        return;
      }
      this.setPrimary(primaryOverride || this.idlePrimary(), primaryColor);
      if (s.cfg.agents.length) this.setAgent(this.agent());
      else this.setSecondary(t("no_url"), COL.amber);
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
      this.state.cfg = Object.assign({}, DEFAULTS, { agents: [] }, cfg);
      if (save) storeSet("cfg", JSON.stringify(this.state.cfg));
      if (this.state.cfg.trigger !== "key") this.state.learning = false;
      if (this.state.phase === "idle" && this.state.look !== "done" && this.state.look !== "err") this.goIdle();
    },

    onCall(data) {
      if (!data) return;
      if (data.method === "config") this.applyConfig(data.params, true);
      if (data.method === "reply") {
        const res = data.params || {};
        if (this.awaiting(res.id)) this.showResult(res);
      }
      if (data.method === "relearn") this.startLearning();
    },

    // Demandé depuis les réglages (« Choisir un autre bouton »).
    startLearning() {
      const s = this.state;
      if (s.cfg.trigger !== "key" || s.phase === "recording" || s.phase === "sending") return;
      if (s.overlay) this.closeOverlay(true);
      s.learning = true;
      this.goIdle();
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
      this.answerSameAgent();
      // En maintien, on reste sur l'écran réponse pendant l'appui : la pastille affiche le chrono.
      if (this.state.cfg.mode === "hold") this.start();
    },

    onReplyPillUp() {
      if (!this.state.pressing) return;
      this.state.pressing = false;
      this.closeOverlay(true);
      if (this.state.cfg.mode === "hold") this.stop();
      else this.start();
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
        this.flash(t("learn_done"), COL.green, 1500);
        return true;
      }

      if (s.cfg.trigger === "key" && key === s.learnedKey) {
        if (ev === KEY_EVENT_PRESS) s.keyHasPress = true;
        if (s.overlay) {
          this.answerSameAgent();
          this.closeOverlay(true);
        }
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
            else this.showError(t("err_mic_denied"), t("err_mic_denied_hint"));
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
        removeOldAudio();
        rec = create(id.RECORDER);
        rec.setFormat(codec.OPUS, { target_file: "data://" + FILE });
        rec.start();
      } catch (e) {
        this.showError(t("err_mic"), String(e));
        return;
      }
      const s = this.state;
      this.endWaiting();
      s.recorder = rec;
      s.phase = "recording";
      s.t0 = Date.now();
      s.voice = { size: 0, t: 0, ema: 0, level: -1 };
      this.clearTimer("flash");
      vibrate(VIBRATOR_SCENE_SHORT_STRONG);
      pauseDropWristScreenOff({ duration: 0 });

      this.setLook("rec");
      this.setPills(null);
      this.setSecondary(t(s.cfg.mode === "hold" ? "release_to_send" : "tap_to_send"), COL.soft);
      const maxMs = parseInt(s.cfg.maxSec, 10) * 1000;
      const tick = () => {
        if (s.phase !== "recording") return;
        const label = fmtTimer(Date.now() - s.t0);
        this.setTimerText(label);
        if (s.overlay) ui.rPillText.setProperty(hmUI.prop.TEXT, "• " + label);
        this.updateVoiceGlow();
        this.setTimer("tick", tick, 200);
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
        this.flash(t("too_short"), COL.muted, 1200);
        return;
      }
      s.lastDuration = durationMs;
      s.sentTo = this.agent();
      s.sid = Date.now() + "-" + Math.floor(Math.random() * 1e4);
      this.setTimer("send", () => this.send(durationMs), 500);
      this.beginSending();
    },

    beginSending() {
      this.state.phase = "sending";
      this.setLook("send");
      this.setPills(null);
      this.setPrimary(t("sending"));
      this.setSecondary("0 %", COL.muted);
    },

    // Reprend la même demande (même id) : si le téléphone l'a déjà transmise, on se remet à l'attendre
    // au lieu de faire travailler l'agent deux fois.
    async retry() {
      const s = this.state;
      if (s.phase !== "idle" || !s.lastDuration) return;
      this.beginSending();
      const res = await this.askPhone();
      if (s.phase !== "sending") return;
      if (res && (res.state === "pending" || res.state === "done" || res.state === "sent")) this.showResult(res);
      else this.send(s.lastDuration);
    },

    // ======================= Envoi =======================

    async send(durationMs) {
      let bytes;
      try {
        bytes = readAudio();
      } catch (e) {
        return this.showError(t("err_audio"), t("err_audio_hint"));
      }
      const { sid, sentTo: agent } = this.state;
      const total = Math.ceil(bytes.length / CHUNK_BYTES);
      try {
        await this.request(
          { method: "audio.begin", params: { id: sid, size: bytes.length, durationMs, format: "opus", lang: t("lang_code"), agent: agent ? agent.id : "" } },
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
        this.setPrimary(t("transmitting"));
        this.setSecondary(agent ? agent.name : "");
        this.spin();
      } catch (e) {
        this.showError(t("err_phone"), t("err_phone_hint"));
        return;
      }
      let res;
      try {
        res = await this.request({ method: "audio.end", params: { id: sid } }, { timeout: 8000 });
      } catch (e) {
        res = { state: "pending" }; // accusé perdu : le téléphone dira s'il a bien tout reçu
      }
      if (this.state.phase === "sending") this.showResult(res);
    },

    // ======================= Attente de la réponse =======================

    async askPhone() {
      try {
        return await this.request({ method: "result.get", params: { id: this.state.sid } }, { timeout: 8000 });
      } catch (e) {
        return null;
      }
    },

    startWaiting(since) {
      const s = this.state;
      s.phase = "waiting";
      s.aside = false;
      s.waitSince = since;
      storeSet("waiting", JSON.stringify({ id: s.sid, at: since, agent: s.sentTo }));
      this.setLook("think");
      this.setPills(null);
      this.setPrimary(t("thinking"));
      this.setAgent(s.sentTo);
      setPageBrightTime({ brightTime: BRIGHT_MS });
      this.relaunchOnWake(true);
      this.setTimer("ask", () => this.checkResult(), ASK_MS);
    },

    endWaiting() {
      this.state.aside = false;
      this.clearTimer("ask");
      storeSet("waiting", "");
      this.relaunchOnWake(false);
    },

    // Écran éteint, le système ferme l'app au bout de 10 s : pendant l'attente, elle se rouvre au réveil.
    relaunchOnWake(relaunch) {
      try {
        setWakeUpRelaunch({ relaunch });
      } catch (e) {}
    },

    resumeWaiting() {
      const saved = storeJson("waiting");
      if (!saved) return;
      if (Date.now() - saved.at > RESUME_MAX_MS) {
        this.endWaiting();
        return;
      }
      this.state.sid = saved.id;
      this.state.sentTo = saved.agent || null;
      this.startWaiting(Date.now());
      this.checkResult();
    },

    async checkResult() {
      const s = this.state;
      const sid = s.sid;
      const res = await this.askPhone();
      if (!this.awaiting(sid)) return;
      if (res && res.state === "none") {
        this.showError(t("err_phone"), t("err_phone_hint"));
      } else if (res && res.state !== "pending") {
        this.showResult(res);
      } else if (Date.now() - s.waitSince > WAIT_MAX_MS) {
        if (res) this.showResult({ state: "error", code: "timeout" });
        else this.showError(t("err_phone"), t("err_phone_hint"));
      } else {
        this.setTimer("ask", () => this.checkResult(), ASK_MS);
      }
    },

    showResult(res) {
      const s = this.state;
      res = res || { state: "error", reply: t("err_unknown") };
      if (res.state === "pending") {
        this.startWaiting(Date.now());
        return;
      }
      this.endWaiting();
      if (res.state === "done") {
        const reply = { text: res.reply || t("done_default"), time: nowHHMM(), agent: s.sentTo };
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
        this.setPrimary(t("sent"));
        this.setSecondary(s.sentTo ? s.sentTo.name : "");
        vibrate(VIBRATOR_SCENE_SHORT_STRONG);
        this.setTimer("flash", () => {
          if (this.state.phase === "idle" && this.state.look === "done") this.goIdle();
        }, 2500);
        return;
      }
      this.showError(...this.errorTexts(res));
    },

    // Erreurs : codes du téléphone traduits ici ; sinon message de la destination.
    errorTexts(res) {
      const byCode = {
        no_url: [t("err_no_url"), t("no_url")],
        network: [t("err_network"), res.detail || ""],
        http: [t("err_send"), "HTTP " + (res.status || "?")],
        incomplete: [t("err_incomplete"), t("err_audio_hint")],
        session: [t("err_session"), t("err_audio_hint")],
        timeout: [t("err_timeout"), res.reply || ""],
      };
      if (res.code && byCode[res.code]) return byCode[res.code];
      return [t("err_send"), res.reply || t("err_unknown")];
    },

    showError(title, detail) {
      const s = this.state;
      this.endWaiting();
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
      s.replyFrom = reply.agent || null;
      const b = this.rBox;
      const sizes = [52, 48, 44, 40, 37, 34, 31, 28].map(S);
      const size = fitBlock(reply.text, b.w, b.h, sizes, "medium", S(6));
      ui.rTitle.setProperty(hmUI.prop.TEXT, s.replyFrom && s.replyFrom.name ? s.replyFrom.name : t("reply_title"));
      ui.rTime.setProperty(hmUI.prop.TEXT, reply.time || "");
      ui.rPillText.setProperty(hmUI.prop.TEXT, t("reply_button"));
      ui.rBody.setProperty(hmUI.prop.MORE, { text: reply.text, text_size: size });
      show(this.overlayWidgets, true);
      // Apparition douce : fondu + léger glissement vers le haut.
      try {
        ui.rBody.setProperty(hmUI.prop.ANIM, {
          anim_steps: [
            { anim_rate: "easeout", anim_duration: 380, anim_from: 0, anim_to: 255, anim_prop: hmUI.prop.ALPHA },
            { anim_rate: "easeout", anim_duration: 380, anim_from: b.y + S(26), anim_to: b.y, anim_prop: hmUI.prop.Y },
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
