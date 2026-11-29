// Réglages partagés : page Réglages (app Zepp), side service et montre.
// Toutes les valeurs sont stockées sous forme de chaînes dans settingsStorage.
export const DEFAULTS = {
  trigger: "screen", // "screen" | "key"
  mode: "hold", // "hold" (rester appuyé) | "toggle" (1 appui démarre, 1 appui arrête)
  key: "UP", // bouton physique : UP | DOWN | SELECT | HOME | SHORTCUT
  maxSec: "30", // durée max d'un enregistrement (secondes)
  url: "", // webhook de la destination
  authName: "", // nom de l'en-tête d'authentification (ex. Authorization)
  authValue: "", // valeur de l'en-tête (ex. Bearer xxx)
};

export const KEYS = Object.keys(DEFAULTS);

export const KEY_CHOICES = ["UP", "DOWN", "SELECT", "HOME", "SHORTCUT"];

export function normalize(raw) {
  const cfg = {};
  for (const k of KEYS) {
    const v = raw && raw[k] != null && raw[k] !== "" ? String(raw[k]) : DEFAULTS[k];
    cfg[k] = v;
  }
  const max = parseInt(cfg.maxSec, 10);
  cfg.maxSec = String(isNaN(max) ? 30 : Math.min(120, Math.max(3, max)));
  return cfg;
}
