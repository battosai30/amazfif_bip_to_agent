// Test micro Zepp OS : enregistre 5 s en Opus puis affiche la taille du fichier.
// Tout est entouré de try/catch : en cas d'échec, l'erreur s'affiche à l'écran.
import * as hmUI from "@zos/ui";
import { getDeviceInfo } from "@zos/device";
import { statSync } from "@zos/fs";
import { create, id, codec } from "@zos/media";
import { queryPermission, requestPermission } from "@zos/app";

const MIC_PERMISSION = "device:os.mic";

const { width: W, height: H } = getDeviceInfo();
const DURATION_MS = 5000;
const FILE = "mic_test.opus";

let statusText = null;
let lines = [];
let busy = false;

function log(msg) {
  console.log("[mic-test] " + msg);
  lines.push(msg);
  if (lines.length > 8) lines = lines.slice(-8);
  if (statusText) {
    statusText.setProperty(hmUI.prop.TEXT, lines.join("\n"));
  }
}

// Vérifie / demande la permission micro (device:os.mic), puis lance l'enregistrement.
function runTest() {
  if (busy) return;
  busy = true;
  lines = [];

  let state;
  try {
    state = queryPermission({ permissions: [MIC_PERMISSION] })[0];
  } catch (e) {
    log("queryPermission: " + e);
  }
  // 0 = non autorisé, 1 = permission inconnue, 2 = autorisé
  log("Permission micro: " + state);
  if (state === 2) {
    record();
    return;
  }

  try {
    const res = requestPermission({
      permissions: [MIC_PERMISSION],
      callback: (result) => {
        log("Réponse autorisation: " + JSON.stringify(result));
        if (result && result[0] === 2) {
          record();
        } else {
          log("Micro refusé.");
          busy = false;
        }
      },
    });
    log("Demande d'autorisation... (" + res + ")");
    // 2 = déjà autorisé, pas de callback attendu
    if (res === 2) record();
    // 1 = rien à demander : on tente quand même
    if (res === 1) record();
  } catch (e) {
    log("requestPermission: " + e);
    record();
  }
}

function record() {
  log("Création du Recorder...");

  let recorder;
  try {
    recorder = create(id.RECORDER);
  } catch (e) {
    log("ÉCHEC create(): " + e);
    busy = false;
    return;
  }
  if (!recorder) {
    log("ÉCHEC: create() a renvoyé vide");
    busy = false;
    return;
  }

  try {
    recorder.addEventListener(recorder.event.START, (r) => log("Événement START: " + r));
    recorder.addEventListener(recorder.event.STOP, (r) => log("Événement STOP: " + r));
  } catch (e) {
    log("addEventListener: " + e);
  }

  try {
    recorder.setFormat(codec.OPUS, { target_file: "data://" + FILE });
    recorder.start();
    log("Enregistrement 5 s... parle !");
  } catch (e) {
    log("ÉCHEC start(): " + e);
    busy = false;
    return;
  }

  setTimeout(() => {
    try {
      log("Statut avant arrêt: " + recorder.getStatus());
      recorder.stop();
    } catch (e) {
      log("ÉCHEC stop(): " + e);
    }
    setTimeout(() => {
      try {
        const st = statSync({ path: FILE });
        if (st && st.size > 0) {
          log("OK ! Fichier: " + st.size + " octets");
          log("=> LE MICRO MARCHE");
        } else if (st) {
          log("Fichier vide (0 octet)");
        } else {
          log("Aucun fichier créé");
        }
      } catch (e) {
        log("ÉCHEC statSync: " + e);
      }
      busy = false;
    }, 800);
  }, DURATION_MS);
}

Page({
  build() {
    hmUI.createWidget(hmUI.widget.BUTTON, {
      x: Math.round(W * 0.15),
      y: Math.round(H * 0.08),
      w: Math.round(W * 0.7),
      h: Math.round(H * 0.18),
      radius: 24,
      normal_color: 0xfc6950,
      press_color: 0xfeb4a8,
      text: "Enregistrer 5 s",
      text_size: 32,
      click_func: runTest,
    });

    statusText = hmUI.createWidget(hmUI.widget.TEXT, {
      x: Math.round(W * 0.06),
      y: Math.round(H * 0.3),
      w: Math.round(W * 0.88),
      h: Math.round(H * 0.66),
      color: 0xffffff,
      text_size: 24,
      align_h: hmUI.align.LEFT,
      align_v: hmUI.align.TOP,
      text_style: hmUI.text_style.WRAP,
      text: "Appuie sur le bouton puis parle pendant 5 secondes.",
    });
  },
});
