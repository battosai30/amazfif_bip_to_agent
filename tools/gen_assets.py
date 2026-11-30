#!/usr/bin/env python3
"""Génère les visuels de l'app Voix Agent dans app/assets/gt.s/.

Orbes lumineuses (une couleur par état), halos, icônes, pastille et icône d'app.
Dépendances : pip install pillow numpy
Usage : python3 tools/gen_assets.py
"""
import os

import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "app", "assets", "gt.s")
SS = 4  # suréchantillonnage pour l'anticrénelage

ORB = 230  # diamètre de l'orbe (px écran)
GLOW = 400  # diamètre du halo

# light = zone éclairée, mid = teinte principale, dark = bord dans l'ombre, rim = liseré opposé
STATES = {
    "idle": dict(light=(255, 190, 130), mid=(255, 94, 108), dark=(160, 20, 90), rim=(255, 120, 200), glow=(255, 90, 110)),
    "rec": dict(light=(255, 170, 120), mid=(255, 58, 48), dark=(130, 0, 20), rim=(255, 140, 60), glow=(255, 40, 40)),
    "send": dict(light=(160, 210, 255), mid=(80, 125, 255), dark=(40, 25, 170), rim=(120, 255, 255), glow=(70, 120, 255)),
    "think": dict(light=(225, 195, 255), mid=(150, 90, 255), dark=(70, 25, 180), rim=(255, 130, 230), glow=(150, 90, 255)),
    "done": dict(light=(185, 255, 200), mid=(45, 205, 120), dark=(5, 110, 60), rim=(160, 255, 120), glow=(40, 210, 120)),
    "err": dict(light=(255, 160, 150), mid=(225, 55, 50), dark=(95, 0, 0), rim=(255, 120, 80), glow=(230, 50, 50)),
}


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t[..., None]


def save(img, name, size):
    os.makedirs(os.path.dirname(os.path.join(OUT, name)) or OUT, exist_ok=True)
    img.resize((size, size) if isinstance(size, int) else size, Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)


def orb(c):
    n = ORB * SS
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    u = (x + 0.5) / n * 2 - 1
    v = (y + 0.5) / n * 2 - 1
    r = np.sqrt(u * u + v * v)
    inside = r <= 1.0
    z = np.sqrt(np.clip(1 - r * r, 0, 1))
    L = np.array([-0.45, -0.6, 0.66])
    L = L / np.linalg.norm(L)
    diffuse = np.clip(u * L[0] + v * L[1] + z * L[2], 0, 1)

    light, mid, dark = (np.array(c[k], np.float32) for k in ("light", "mid", "dark"))
    col = mix(np.broadcast_to(dark, u.shape + (3,)), np.broadcast_to(mid, u.shape + (3,)), smoothstep(0.0, 0.62, diffuse))
    col = mix(col, np.broadcast_to(light, u.shape + (3,)), smoothstep(0.62, 1.0, diffuse))

    # Liseré lumineux en bas à droite (lumière réfléchie colorée).
    rim = np.clip(1 - z, 0, 1) ** 2.2 * np.clip(u * 0.55 + v * 0.83, 0, 1)
    col = col + np.array(c["rim"], np.float32) * (rim * 0.55)[..., None]

    # Assombrissement léger du bord (volume).
    col = col * (0.80 + 0.20 * z)[..., None]

    # Reflet spéculaire doux en haut à gauche.
    d = np.sqrt(((u + 0.36) / 0.42) ** 2 + ((v + 0.46) / 0.30) ** 2)
    spec = np.clip(1 - d, 0, 1) ** 1.8 * 0.55
    col = col + (255 - col) * spec[..., None]

    alpha = np.where(inside, 255, 0).astype(np.float32)
    rgba = np.dstack([np.clip(col, 0, 255), alpha]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def glow(c):
    n = GLOW * SS
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    rr = np.sqrt((x + 0.5 - n / 2) ** 2 + (y + 0.5 - n / 2) ** 2) / SS  # rayon en px écran
    r0 = ORB / 2 - 6
    a = np.where(rr < r0, 1.0, np.exp(-(((rr - r0) / 44.0) ** 2)))
    a = a * 0.80 * np.clip((GLOW / 2 - rr) / 6.0, 0, 1)  # s'annule avant le bord
    rgb = np.broadcast_to(np.array(c["glow"], np.float32), a.shape + (3,))
    rgba = np.dstack([rgb, a * 255]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def canvas(size):
    return Image.new("RGBA", (size * SS, size * SS), (0, 0, 0, 0))


def mic(size, color=(255, 255, 255, 255)):
    im = canvas(size)
    d = ImageDraw.Draw(im)
    S = size * SS
    c = S / 2
    u = S / 100.0
    lw = u * 7.5
    w, h, top = u * 26, u * 42, c - u * 36
    d.rounded_rectangle([c - w / 2, top, c + w / 2, top + h], radius=w / 2, fill=color)
    cy, r = top + h - w / 2, u * 22
    d.arc([c - r, cy - r, c + r, cy + r], start=0, end=180, fill=color, width=int(lw))
    for x in (c - r + lw / 2, c + r - lw / 2):
        d.ellipse([x - lw / 2, cy - lw / 2, x + lw / 2, cy + lw / 2], fill=color)
    d.rectangle([c - lw / 2, cy + r - lw / 2, c + lw / 2, cy + r + u * 11], fill=color)
    d.rounded_rectangle([c - u * 16, cy + r + u * 9, c + u * 16, cy + r + u * 9 + lw], radius=lw / 2, fill=color)
    return im


def check(size, color=(255, 255, 255, 255)):
    im = canvas(size)
    d = ImageDraw.Draw(im)
    u = size * SS / 100.0
    lw = int(u * 11)
    pts = [(u * 22, u * 53), (u * 42, u * 72), (u * 79, u * 31)]
    d.line(pts, fill=color, width=lw, joint="curve")
    for p in (pts[0], pts[-1]):
        d.ellipse([p[0] - lw / 2, p[1] - lw / 2, p[0] + lw / 2, p[1] + lw / 2], fill=color)
    return im


def alert(size, color=(255, 255, 255, 255)):
    im = canvas(size)
    d = ImageDraw.Draw(im)
    u = size * SS / 100.0
    w = u * 12
    d.rounded_rectangle([50 * u - w / 2, 18 * u, 50 * u + w / 2, 62 * u], radius=w / 2, fill=color)
    d.ellipse([50 * u - w * 0.62, 72 * u, 50 * u + w * 0.62, 72 * u + w * 1.24], fill=color)
    return im


def pill(w, h, c1, c2):
    W, H = w * SS, h * SS
    x = np.linspace(0, 1, W, dtype=np.float32)[None, :].repeat(H, 0)
    col = mix(np.broadcast_to(np.array(c1, np.float32), (H, W, 3)), np.broadcast_to(np.array(c2, np.float32), (H, W, 3)), x)
    yy = np.linspace(0, 1, H, dtype=np.float32)[:, None].repeat(W, 1)
    col = col + (255 - col) * (np.clip(0.35 - yy, 0, 0.35) * 0.6)[..., None]  # reflet en haut
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, H - 1], radius=H / 2, fill=255)
    rgba = np.dstack([np.clip(col, 0, 255), np.array(mask, np.float32)]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA").resize((w, h), Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, c in STATES.items():
        save(orb(c), "orb_%s.png" % name, ORB)
        # Halo : teinte constante, seule la transparence varie (aucun palier visible, fichier léger).
        a = glow(c).resize((GLOW, GLOW), Image.LANCZOS).getchannel("A")
        g = Image.new("RGBA", (GLOW, GLOW), c["glow"] + (0,))
        g.putalpha(a)
        g.save(os.path.join(OUT, "glow_%s.png" % name), optimize=True)
    save(mic(84), "mic.png", 84)
    save(mic(30), "mic_s.png", 30)
    save(check(96), "check.png", 96)
    save(alert(96), "alert.png", 96)
    pill(268, 64, (255, 128, 88), (232, 48, 112)).save(os.path.join(OUT, "pill_reply.png"), optimize=True)

    # Icône d'app : orbe « idle » + micro.
    n = 248 * SS
    ico = orb(STATES["idle"]).resize((n, n), Image.LANCZOS)
    m = mic(248).resize((int(n * 0.6), int(n * 0.6)), Image.LANCZOS)
    ico.alpha_composite(m, ((n - m.width) // 2, (n - m.height) // 2))
    save(ico, "icon.png", 248)
    print("assets ->", os.path.normpath(OUT))


if __name__ == "__main__":
    main()
