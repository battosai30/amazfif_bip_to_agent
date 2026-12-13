#!/usr/bin/env python3
"""Génère les visuels de l'app Voix Agent dans app/assets/gt.s/.

- Orbes « aurore » animées (IMG_ANIM) : repos, écoute, réflexion — boucles parfaites.
- Orbes fixes (secours sous l'animation, envoyé, échec), halos, icônes, pastille, icône d'app.

La montre affiche les PNG transparents en palette 256 couleurs : chaque image riche est donc
réduite ici à 256 couleurs avec tramage (pas de paliers visibles), bord transparent géré à part.

Dépendances : pip install pillow numpy
Usage : python3 gen_assets.py <dossier assets/gt.s de l'app>
C'est le générateur de l'app « Voix Agent » : adapter palettes, tailles et liste des visuels.
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
# Dossier de sortie : 1er argument (ex. app/assets/gt.s).
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.getcwd(), "assets", "gt.s")
TAU = 2 * math.pi

# Sur la montre, l'app est affichée réduite x0,9 et l'outil Zepp réduit les images x0,9 à la
# compilation (designWidth 480). Le code de la page déclare donc la taille de CES fichiers sources :
#   orbe 260, halo 400, micro 80, coche/alerte 100, pastille 300x70, petit micro 30 (multiples de 10).
FRAME = 260  # côté d'une image d'orbe (avant réduction)
R0 = 116  # rayon de l'orbe dans l'image (~104 px sur la montre)
GLOW = 400  # côté d'un halo (avant réduction)
SS = 2  # suréchantillonnage

# Animations : nombre d'images par boucle. Fréquences temporelles entières -> boucle parfaite.
ANIMS = {"idle": 20, "rec": 20, "think": 20}


def rgb(h):
    return np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


# blobs : (couleur, taille, rayon d'orbite, fréquence x, fréquence y, phase x, phase y, intensité)
# ribbons : (couleur, angle, ondulation, amplitude, vitesse, largeur, intensité, phase)
# edge : (harmonique, amplitude, vitesse, phase) — déformation du bord
PAL = {
    "idle": dict(
        base="#1a0420", rim="#ff9ec8", exposure=1.15, sat=1.35, twist=1.2, spin=0,
        edge=[(3, 0.006, 1, 0.0)],
        blobs=[("#ff5a2a", .30, .45, 1, 1, 0.0, 0.5, 2.0), ("#ff1f6e", .34, .48, -1, 1, 2.0, 1.0, 2.0),
               ("#8a3cff", .36, .42, 1, -1, 4.0, 2.5, 2.2), ("#ffb23d", .22, .50, 2, 1, 1.0, 3.0, 1.4)],
        ribbons=[("#ffd0e8", 0.5, 1.8, 0.20, 1, 0.09, 0.45, 0.0), ("#ff8a5c", 2.2, 1.6, 0.22, -1, 0.10, 0.35, 1.5)],
    ),
    "rec": dict(
        base="#2a0204", rim="#ffc890", exposure=1.25, sat=1.35, twist=2.0, spin=1, scale=0.97,
        edge=[(2, 0.028, 1, 0.0), (3, 0.026, -2, 1.0), (4, 0.012, 3, 2.0)],
        blobs=[("#ff2a1a", .30, .45, 2, 2, 0.0, 0.5, 2.4), ("#ff7a12", .28, .50, -2, 3, 2.0, 1.0, 2.0),
               ("#ff1f8a", .34, .40, 3, -2, 4.0, 2.5, 1.8), ("#ffd23f", .20, .52, -3, 2, 1.0, 3.0, 1.5)],
        ribbons=[("#fff0c0", 0.3, 2.2, 0.22, 2, 0.08, 0.55, 0.0), ("#ff9a60", 1.9, 1.9, 0.25, -2, 0.09, 0.45, 2.0)],
    ),
    "think": dict(
        base="#0a0420", rim="#a8c0ff", exposure=1.2, sat=1.35, twist=4.0, spin=1,
        edge=[(4, 0.006, 2, 0.0)],
        blobs=[("#6a3cff", .30, .50, 1, 1, 0.0, 0.0, 2.3), ("#1fc8ff", .26, .50, 1, 1, 2.1, 2.1, 2.0),
               ("#ff3fd0", .24, .50, 1, 1, 4.2, 4.2, 1.8), ("#3d6bff", .40, .12, 2, 2, 0, 1, 1.0)],
        ribbons=[("#c8d8ff", 0.0, 2.0, 0.2, 1, 0.07, 0.45, 0.0), ("#8af0ff", 1.6, 1.8, 0.2, 1, 0.07, 0.4, 2.0)],
    ),
    "done": dict(
        base="#021a10", rim="#b0ffd0", exposure=1.15, sat=1.3, twist=1.0, spin=0, edge=[],
        blobs=[("#10e07a", .32, .45, 1, 1, 0, .5, 2.0), ("#10c8b8", .34, .5, -1, 1, 2, 1, 1.8), ("#a8ff3d", .22, .5, 2, 1, 1, 3, 1.3)],
        ribbons=[("#d0ffe8", 0.5, 1.8, 0.2, 1, 0.09, 0.4, 0.0)],
    ),
    "err": dict(
        base="#1a0204", rim="#ff9a8a", exposure=1.1, sat=1.25, twist=0.8, spin=0, edge=[],
        blobs=[("#e0201a", .32, .45, 1, 1, 0, .5, 2.0), ("#8a0a2a", .36, .5, -1, 1, 2, 1, 1.6), ("#ff6a2a", .20, .5, 2, 1, 1, 3, 1.0)],
        ribbons=[],
    ),
}

# Halos : (couleur, étalement, opacité max). rec0..rec2 = intensités selon la voix.
GLOWS = {
    "idle": ("#ff3a7a", 38, 0.75),
    "rec0": ("#ff3a1a", 34, 0.70),
    "rec1": ("#ff4a1a", 46, 0.85),
    "rec2": ("#ff5a20", 60, 1.00),
    "think": ("#6a5cff", 40, 0.80),
    "done": ("#18e08a", 38, 0.75),
    "err": ("#e02020", 34, 0.70),
}


# ---------------------------------------------------------------- orbe « aurore »
def render(P, t, size=FRAME, radius=R0, edges=True, scale=None):
    n = size * SS
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    u = (x + 0.5 - n / 2) / (radius * SS)
    v = (y + 0.5 - n / 2) / (radius * SS)
    r = np.sqrt(u * u + v * v)
    th = np.arctan2(v, u)
    R = np.ones_like(r) * (P.get("scale", 1.0) if scale is None else scale)
    if edges:
        for (k, a, w, ph) in P["edge"]:
            R = R + a * np.sin(k * th + TAU * w * t + ph)
    ang = P["twist"] * (1 - np.clip(r, 0, 1)) ** 1.6 + TAU * P["spin"] * t
    ca, sa = np.cos(ang), np.sin(ang)
    uu, vv = u * ca - v * sa, u * sa + v * ca
    col = np.zeros(u.shape + (3,), np.float32) + rgb(P["base"]) * 0.20
    for (c, s, rad, fx, fy, p1, p2, w) in P["blobs"]:
        px = rad * np.cos(TAU * fx * t + p1)
        py = rad * np.sin(TAU * fy * t + p2)
        d2 = (uu - px) ** 2 + (vv - py) ** 2
        col += rgb(c) * (w * np.exp(-d2 / (2 * s * s)))[..., None]
    for (c, angf, k, amp, wt, width, w, ph) in P.get("ribbons", []):
        ax, ay = math.cos(angf), math.sin(angf)
        a = uu * ax + vv * ay
        b = -uu * ay + vv * ax
        line = b - amp * np.sin(k * a + TAU * wt * t + ph)
        col += rgb(c) * (w * np.exp(-(line / width) ** 2) * np.clip(1.0 - np.abs(a) * 0.9, 0, 1) ** 1.5)[..., None]
    col = 1 - np.exp(-col * P["exposure"])
    lum = col.mean(axis=2, keepdims=True)
    col = np.clip(lum + (col - lum) * P.get("sat", 1.3), 0, 1)
    rn = np.clip(r / R, 0, 1)
    z = np.sqrt(1 - rn * rn)
    col = col * (0.35 + 0.65 * z ** 0.8)[..., None]  # profondeur
    rim = np.clip((rn - 0.90) / 0.10, 0, 1) ** 1.5
    col = col + (1 - col) * (rgb(P["rim"]) * (rim * 0.75)[..., None])  # liseré
    hx, hy = u + 0.30, v + 0.52
    e = (hx / 0.46) ** 2 + (hy / 0.20) ** 2
    hl = np.clip(1 - e, 0, 1) ** 0.7 * np.clip((0.12 - hy) / 0.25, 0, 1) * 0.42
    col = col + (1 - col) * hl[..., None]  # reflet vitré
    inside = np.clip((R - r) * radius * SS / 1.2, 0, 1)
    rgba = np.dstack([np.clip(col, 0, 1) * 255, inside * 255]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA").resize((size, size), Image.LANCZOS)


# ---------------------------------------------------------------- réduction à 256 couleurs
def quantize256(img, edge_colors=8):
    """RGBA -> au plus 256 couleurs RGBA : intérieur tramé (Floyd-Steinberg), bord semi-transparent
    réduit à quelques teintes x 3 niveaux d'opacité, une entrée transparente."""
    a = np.array(img.getchannel("A"))
    rgbimg = img.convert("RGB")
    rgbarr = np.array(rgbimg)
    opaque = a >= 250
    edge = (a > 5) & ~opaque
    n_inner = 255 - edge_colors * 3
    out = np.zeros(a.shape + (4,), np.uint8)

    if opaque.any():
        px = rgbarr[opaque].reshape(-1, 1, 3)
        pal = Image.fromarray(px, "RGB").quantize(colors=n_inner, method=Image.Quantize.MEDIANCUT)
        dith = np.array(rgbimg.quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG).convert("RGB"))
        out[opaque, :3] = dith[opaque]
        out[opaque, 3] = 255

    if edge.any():
        ex = rgbarr[edge].reshape(-1, 1, 3)
        k = min(edge_colors, len(ex))
        ep = Image.fromarray(ex, "RGB").quantize(colors=k, method=Image.Quantize.MEDIANCUT)
        mapped = np.array(Image.fromarray(ex, "RGB").quantize(palette=ep, dither=Image.Dither.NONE).convert("RGB")).reshape(-1, 3)
        levels = np.array([64, 128, 192], np.int32)
        ea = a[edge].astype(np.int32)
        out[edge, :3] = mapped
        out[edge, 3] = levels[np.argmin(np.abs(ea[:, None] - levels[None, :]), axis=1)]
    return Image.fromarray(out, "RGBA")


# ---------------------------------------------------------------- halos, icônes, pastille
def glow(color, spread, peak):
    n = GLOW * SS
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    rr = np.sqrt((x + 0.5 - n / 2) ** 2 + (y + 0.5 - n / 2) ** 2) / SS
    r0 = R0 - 4
    a = np.where(rr < r0, 1.0, np.exp(-(((rr - r0) / spread) ** 2)))
    a = a * peak * np.clip((GLOW / 2 - rr) / 6.0, 0, 1)
    alpha = Image.fromarray((a * 255).astype(np.uint8), "L").resize((GLOW, GLOW), Image.LANCZOS)
    c = tuple(int(color[i : i + 2], 16) for i in (1, 3, 5))
    g = Image.new("RGBA", (GLOW, GLOW), c + (0,))
    g.putalpha(alpha)  # teinte constante : <= 256 couleurs, aucun palier
    return g


def draw_mic(d, S, color):
    c, u = S / 2, S / 100.0
    lw = u * 7.5
    w, h, top = u * 26, u * 42, c - u * 36
    d.rounded_rectangle([c - w / 2, top, c + w / 2, top + h], radius=w / 2, fill=color)
    cy, r = top + h - w / 2, u * 22
    d.arc([c - r, cy - r, c + r, cy + r], start=0, end=180, fill=color, width=int(lw))
    for x in (c - r + lw / 2, c + r - lw / 2):
        d.ellipse([x - lw / 2, cy - lw / 2, x + lw / 2, cy + lw / 2], fill=color)
    d.rectangle([c - lw / 2, cy + r - lw / 2, c + lw / 2, cy + r + u * 11], fill=color)
    d.rounded_rectangle([c - u * 16, cy + r + u * 9, c + u * 16, cy + r + u * 9 + lw], radius=lw / 2, fill=color)


def draw_check(d, S, color):
    u = S / 100.0
    lw = int(u * 11)
    pts = [(u * 22, u * 53), (u * 42, u * 72), (u * 79, u * 31)]
    d.line(pts, fill=color, width=lw, joint="curve")
    for p in (pts[0], pts[-1]):
        d.ellipse([p[0] - lw / 2, p[1] - lw / 2, p[0] + lw / 2, p[1] + lw / 2], fill=color)


def draw_alert(d, S, color):
    u = S / 100.0
    w = u * 12
    d.rounded_rectangle([50 * u - w / 2, 18 * u, 50 * u + w / 2, 62 * u], radius=w / 2, fill=color)
    d.ellipse([50 * u - w * 0.62, 72 * u, 50 * u + w * 0.62, 72 * u + w * 1.24], fill=color)


def icon(size, drawer, shadow=True):
    """Glyphe blanc, avec ombre douce pour rester lisible sur l'orbe colorée."""
    S = size * 4
    glyph = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    drawer(ImageDraw.Draw(glyph), S, (255, 255, 255, 255))
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    if shadow:
        sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        sh.putalpha(glyph.getchannel("A").filter(ImageFilter.GaussianBlur(S * 0.05)).point(lambda v: int(v * 0.55)))
        out.alpha_composite(sh, (0, int(S * 0.015)))
    out.alpha_composite(glyph)
    out = out.resize((size, size), Image.LANCZOS)
    # Gris x opacité sur 16 niveaux chacun : <= 256 couleurs, la montre n'a rien à réduire.
    arr = np.array(out).astype(np.int32)
    g = np.round(arr[..., :3].mean(axis=2) / 17) * 17
    al = np.round(arr[..., 3] / 17) * 17
    arr = np.dstack([g, g, g, al]).clip(0, 255).astype(np.uint8)
    arr[arr[..., 3] == 0] = 0
    return Image.fromarray(arr, "RGBA")


def pill(w, h, c1, c2):
    W, H = w * 4, h * 4
    xg = np.linspace(0, 1, W, dtype=np.float32)[None, :].repeat(H, 0)
    a1, a2 = np.array(c1, np.float32), np.array(c2, np.float32)
    col = a1 + (a2 - a1) * xg[..., None]
    yy = np.linspace(0, 1, H, dtype=np.float32)[:, None].repeat(W, 1)
    col = col + (255 - col) * (np.clip(0.35 - yy, 0, 0.35) * 0.6)[..., None]
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, H - 1], radius=H / 2, fill=255)
    rgba = np.dstack([np.clip(col, 0, 255), np.array(mask, np.float32)]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA").resize((w, h), Image.LANCZOS)


def save(img, name):
    path = os.path.join(OUT, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    for old in ("orb_send.png", "glow_send.png", "glow_rec.png"):  # visuels de la version précédente
        p = os.path.join(OUT, old)
        if os.path.exists(p):
            os.remove(p)

    for name, count in ANIMS.items():
        for i in range(count):
            save(quantize256(render(PAL[name], i / count)), "anim/%s_%d.png" % (name, i))
    # Orbes fixes : secours sous l'animation (bord immobile, à peine plus petites) + états fixes.
    save(quantize256(render(PAL["idle"], 0, edges=False, scale=0.99)), "orb_idle.png")
    save(quantize256(render(PAL["rec"], 0, edges=False, scale=0.90)), "orb_rec.png")
    save(quantize256(render(PAL["think"], 0, edges=False, scale=0.99)), "orb_think.png")
    save(quantize256(render(PAL["done"], 0.15)), "orb_done.png")
    save(quantize256(render(PAL["err"], 0.15)), "orb_err.png")

    for name, (c, spread, peak) in GLOWS.items():
        save(glow(c, spread, peak), "glow_%s.png" % name)

    save(icon(80, draw_mic), "mic.png")
    save(icon(30, draw_mic, shadow=False), "mic_s.png")
    save(icon(100, draw_check), "check.png")
    save(icon(100, draw_alert), "alert.png")
    save(quantize256(pill(300, 70, (255, 128, 88), (232, 48, 112)), edge_colors=12), "pill_reply.png")

    # Icône d'app : l'outil Zepp ne la redimensionne pas -> taille finale directe.
    ico = render(PAL["idle"], 0.1, size=248, radius=118, edges=False)
    m = icon(150, draw_mic)
    ico.alpha_composite(m, ((248 - 150) // 2, (248 - 150) // 2))
    save(quantize256(ico), "icon.png")
    print("assets ->", os.path.normpath(OUT))


if __name__ == "__main__":
    main()
