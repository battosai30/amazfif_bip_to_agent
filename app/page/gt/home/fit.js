// Choix de la taille de texte qui remplit un cadre sans déborder (police Inter embarquée).
import { METRICS } from "./metrics";

const cache = {};
const FALLBACK = 600; // largeur (1/1000 em) d'un caractère inconnu

function table(weight) {
  if (!cache[weight]) {
    const m = METRICS[weight];
    const map = {};
    for (let i = 0; i < m.chars.length; i++) map[m.chars[i]] = m.w[i];
    cache[weight] = { map, line: m.line };
  }
  return cache[weight];
}

export function textWidth(text, size, weight) {
  const t = table(weight).map;
  let w = 0;
  for (const ch of String(text)) w += t[ch] != null ? t[ch] : FALLBACK;
  return (w * size) / 1000;
}

// Nombre de lignes après retour à la ligne par mots (mots trop longs coupés).
export function countLines(text, size, maxW, weight) {
  const space = textWidth(" ", size, weight);
  let lines = 0;
  for (const para of String(text).split("\n")) {
    lines++;
    let cur = 0;
    for (const word of para.split(" ")) {
      if (!word) continue;
      const ww = textWidth(word, size, weight);
      if (ww > maxW) {
        if (cur > 0) lines++;
        lines += Math.floor(ww / maxW);
        cur = ww % maxW;
      } else if (cur === 0) {
        cur = ww;
      } else if (cur + space + ww <= maxW) {
        cur += space + ww;
      } else {
        lines++;
        cur = ww;
      }
    }
  }
  return lines;
}

export function lineHeight(size, weight, lineSpace) {
  return size * table(weight).line * 1.03 + (lineSpace || 0);
}

// Plus grande taille (dans `sizes`, décroissantes) pour laquelle le texte tient dans w×h.
export function fitBlock(text, w, h, sizes, weight, lineSpace) {
  for (const s of sizes) {
    const n = countLines(text, s, w * 0.96, weight);
    if (n * lineHeight(s, weight, lineSpace) <= h) return s;
  }
  return sizes[sizes.length - 1];
}

// Plus grande taille pour laquelle le texte tient sur une seule ligne de largeur w.
export function fitLine(text, w, sizes, weight) {
  for (const s of sizes) if (textWidth(text, s, weight) <= w * 0.97) return s;
  return sizes[sizes.length - 1];
}
