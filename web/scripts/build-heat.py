"""Draws public/heat-*.png from data/quake-density.json. Needs numpy, scipy and Pillow."""
import json
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

STOPS = [(0, "3a1650"), (.3, "7a1f6a"), (.55, "c93a5b"), (.78, "f77f3f"), (1, "ffe08a")]
data = json.load(open("data/quake-density.json"))
merc = lambda a: np.arcsinh(np.tan(np.radians(a)))
for name in ("turkiye", "chile"):
    d = data[name]; S = 14
    g = np.array([[int(c or "0", 36) for c in r.split(",")] for r in d["rows"].split("|")], float)
    assert g.shape == (d["h"], d["w"]), (name, g.shape)
    big = gaussian_filter(np.kron(g, np.ones((S, S))), S * .75)
    h, w = big.shape
    ys = np.linspace(merc(d["south"] + d["h"] / 2), merc(d["south"]), int(h * 1.2))
    lat = np.degrees(np.arctan(np.sinh(ys)))
    yy, xx = np.meshgrid((lat - d["south"]) * 2 * S, np.arange(w), indexing="ij")
    v = map_coordinates(big, [yy, xx], order=1, mode="nearest")
    v = np.clip(np.log1p(v) / np.log1p(26), 0, 1)      # same scale for both countries
    rgb = [np.interp(v, [s for s, _ in STOPS], [int(c[i:i + 2], 16) for _, c in STOPS]) for i in (0, 2, 4)]
    edge = lambda n: np.clip(np.minimum(np.arange(n), np.arange(n)[::-1]) / (2.5 * S), 0, 1)
    a = np.clip((v - .04) / .5, 0, 1) ** .8 * np.outer(edge(v.shape[0]), edge(w)) * 235
    Image.fromarray(np.dstack([*rgb, a]).astype("uint8"), "RGBA").save(f"public/heat-{name}.png")
    print(name, int(g.sum()), v.shape, v.max())
