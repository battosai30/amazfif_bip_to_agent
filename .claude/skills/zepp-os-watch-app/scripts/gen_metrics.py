#!/usr/bin/env python3
"""Génère app/page/gt/home/metrics.js : largeurs des caractères Inter (en 1/1000 d'em).

Sert à choisir côté montre la plus grande taille de texte qui tient dans un cadre
(la mesure système getTextLayout ignore les polices personnalisées).
Dépendance : pip install fonttools
Usage : python3 gen_metrics.py <dossier fonts> <sortie metrics.js>
"""
import json
import os
import sys

from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
# Arguments : <dossier des .ttf> <fichier metrics.js à écrire>
FONTS = sys.argv[1] if len(sys.argv) > 1 else "assets/gt.s/fonts"
OUT = sys.argv[2] if len(sys.argv) > 2 else "metrics.js"


def widths(path):
    f = TTFont(path)
    upm = f["head"].unitsPerEm
    cmap = f.getBestCmap()
    hmtx = f["hmtx"]
    table = {}
    for code, glyph in sorted(cmap.items()):
        table[chr(code)] = round(hmtx[glyph][0] * 1000 / upm)
    return table, (f["hhea"].ascent - f["hhea"].descent) / upm


def main():
    out = {}
    for key, name in (("medium", "Inter-Medium.ttf"), ("semibold", "Inter-SemiBold.ttf")):
        table, line = widths(os.path.join(FONTS, name))
        out[key] = {"chars": "".join(table.keys()), "w": list(table.values()), "line": round(line, 3)}
    body = "// Généré par tools/gen_metrics.py — ne pas modifier à la main.\n"
    body += "export const METRICS = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n"
    with open(OUT, "w", encoding="utf-8") as fh:
        fh.write(body)
    print("metrics ->", os.path.normpath(OUT), len(body), "octets")


if __name__ == "__main__":
    main()
