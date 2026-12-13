#!/usr/bin/env python3
"""Mesure une capture d'écran Zepp OS (Bip Max 432x514).

Usage : python3 measure_screenshot.py capture.png [--cx 216 --cy 210]
Affiche : cercle ajusté sur le bord de l'orbe (centre, rayon), boîte des pixels blancs (icône),
boîte de la pastille gris foncé (#1c1c1e), lignes de texte clair.
Rappel (mesuré) : la montre affiche l'app réduite, x' = 0,9·x + 21,6 et y' ≈ 0,876·y + 30.
Dépendances : pip install pillow numpy
"""
import argparse
import math

import numpy as np
from PIL import Image


def fit_circle(g, cx0, cy0, rmin, rmax):
    pts = []
    h, w = g.shape
    for ang in range(0, 360, 4):
        a = math.radians(ang)
        best = None
        for rr in range(rmin, rmax):
            x, y = int(round(cx0 + rr * math.cos(a))), int(round(cy0 + rr * math.sin(a)))
            if 0 <= x < w and 0 <= y < h and (best is None or g[y, x] > best[0]):
                best = (g[y, x], x, y)
        if best:
            pts.append(best[1:])
    P = np.array(pts, float)
    A = np.c_[2 * P[:, 0], 2 * P[:, 1], np.ones(len(P))]
    cx, cy, c = np.linalg.lstsq(A, (P ** 2).sum(1), rcond=None)[0]
    r = math.sqrt(c + cx * cx + cy * cy)
    return cx, cy, r, float(np.abs(np.hypot(P[:, 0] - cx, P[:, 1] - cy) - r).mean())


def bbox(mask):
    ys, xs = np.where(mask)
    if not len(xs):
        return None
    return int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("--cx", type=float, default=216)
    ap.add_argument("--cy", type=float, default=215)
    ap.add_argument("--rmin", type=int, default=80)
    ap.add_argument("--rmax", type=int, default=130)
    a = ap.parse_args()
    im = np.array(Image.open(a.image).convert("RGB")).astype(int)
    print("taille", im.shape[1], "x", im.shape[0])
    lum = im.sum(axis=2).astype(float)
    gy, gx = np.gradient(lum)
    cx, cy, r, res = fit_circle(np.hypot(gx, gy), a.cx, a.cy, a.rmin, a.rmax)
    print("orbe : centre (%.1f, %.1f) rayon %.1f (résidu %.1f px)" % (cx, cy, r, res))
    w = im.min(axis=2) > 235
    w[: int(cy - r)] = False
    w[int(cy + r):] = False
    b = bbox(w)
    if b:
        print("icône blanche : centre (%.1f, %.1f) boîte %s" % ((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, b))
    pill = (np.abs(im[..., 0] - 28) < 5) & (np.abs(im[..., 1] - 28) < 5) & (np.abs(im[..., 2] - 30) < 5)
    pill[: int(im.shape[0] * 0.78)] = False
    b = bbox(pill)
    if b:
        print("pastille sombre : x %d..%d  y %d..%d (centre x %.1f)" % (b[0], b[1], b[2], b[3], (b[0] + b[1]) / 2))
    t = im.min(axis=2) > 200
    t[: int(cy + r)] = False
    rows = np.where(t.any(axis=1))[0]
    if len(rows):
        groups, start = [], rows[0]
        for p, q in zip(rows, rows[1:]):
            if q - p > 3:
                groups.append((start, p))
                start = q
        groups.append((start, rows[-1]))
        for y0, y1 in groups:
            b = bbox(t[y0 : y1 + 1])
            print("texte clair y %d..%d  x %d..%d (centre x %.1f)" % (y0, y1, b[0], b[1], (b[0] + b[1]) / 2))


if __name__ == "__main__":
    main()
