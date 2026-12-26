// Réglages partagés : page Réglages (app Zepp), side service et montre.
// Toutes les valeurs sont stockées sous forme de chaînes dans settingsStorage.
export const DEFAULTS = {
  trigger: "screen", // "screen" | "key"
  mode: "hold", // "hold" (rester appuyé) | "toggle" (1 appui démarre, 1 appui arrête)
  maxSec: "30", // durée max d'un enregistrement (secondes)
};

// Agents (destinations). L'agent 1 utilise les clés sans numéro : les réglages d'avant la v1.4 restent valables.
export const SLOTS = ["1", "2", "3", "4"];
export const NAME_MAX = 20;
const FIELDS = ["name", "url", "authName", "authValue"];

export function agentKey(slot, field) {
  return slot === "1" ? field : field + slot;
}

export function agentKeys(slot) {
  return FIELDS.map((f) => agentKey(slot, f));
}

export const KEYS = Object.keys(DEFAULTS).concat(...SLOTS.map(agentKeys));

function hostOf(url) {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(url);
  return m ? m[1] : url;
}

export function normalize(raw) {
  const get = (k) => (raw && raw[k] != null ? String(raw[k]).trim() : "");
  const cfg = {};
  for (const k of Object.keys(DEFAULTS)) cfg[k] = get(k) || DEFAULTS[k];
  const max = parseInt(cfg.maxSec, 10);
  cfg.maxSec = String(isNaN(max) ? 30 : Math.min(120, Math.max(3, max)));
  cfg.agents = SLOTS.map((id) => {
    const [name, url, authName, authValue] = agentKeys(id).map(get);
    return { id, name: (name || hostOf(url)).slice(0, NAME_MAX), url, authName: authName || "Authorization", authValue };
  }).filter((a) => a.url);
  return cfg;
}
