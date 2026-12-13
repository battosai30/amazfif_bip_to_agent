// Simulation de @zos/i18n : lit page/i18n/<langue>.po (langue choisie par le test, français par défaut).
import fs from "fs";
const cache = {};
function load(lang) {
  if (!cache[lang]) {
    const map = {};
    const src = fs.readFileSync(globalThis.__appDir + "/page/i18n/" + lang + ".po", "utf8");
    const re = /msgid "((?:[^"\\]|\\.)*)"\s*\nmsgstr "((?:[^"\\]|\\.)*)"/g;
    let m;
    while ((m = re.exec(src))) map[m[1]] = m[2].replace(/\\"/g, '"');
    cache[lang] = map;
  }
  return cache[lang];
}
export function getText(key) {
  const v = load(globalThis.__lang || "fr-FR")[key];
  if (v === undefined) throw new Error("clé de traduction absente : " + key);
  return v;
}
