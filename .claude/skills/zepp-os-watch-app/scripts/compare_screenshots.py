#!/usr/bin/env python3
"""Compare deux captures : la nouvelle version est-elle vraiment installée ?

Usage : python3 compare_screenshots.py ancienne.png nouvelle.png
Compte les pixels différents en dehors de l'orbe animée (rectangle central) et de l'horloge.
0 pixel différent alors que la mise en page a changé => l'ancienne build tourne encore.
"""
import sys

import numpy as np
from PIL import Image

a = np.array(Image.open(sys.argv[1]).convert("L")).astype(int)
b = np.array(Image.open(sys.argv[2]).convert("L")).astype(int)
if a.shape != b.shape:
    sys.exit("tailles différentes : %s vs %s" % (a.shape, b.shape))
h, w = a.shape
mask = np.ones_like(a, bool)
mask[int(h * 0.18) : int(h * 0.68), int(w * 0.2) : int(w * 0.8)] = False  # orbe
mask[: int(h * 0.16)] = False  # horloge
diff = int((np.abs(a - b) > 40)[mask].sum())
print("pixels différents hors orbe/horloge :", diff)
print("=> même mise en page (ancienne build ?)" if diff == 0 else "=> la mise en page a changé")
