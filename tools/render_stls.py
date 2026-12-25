"""Render preview PNGs of the STLs (numpy + matplotlib only).

Usage: python tools/render_stls.py <STL folder> [output folder]

<STL folder> is the unzipped Printables download (shared files at the top, subfolders 350 and 300).
Output defaults to images/.
"""
import glob, os, struct
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

def load_stl(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[80:84])[0]
    dt = np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")])
    return np.frombuffer(b[84:], dtype=dt, count=n)["v"].astype(float)

LIGHT = np.array([0.4, -0.5, 0.8]); LIGHT /= np.linalg.norm(LIGHT)

def draw(ax, tris, elev=25, azim=-60):
    pts = tris.reshape(-1, 3)
    c = (pts.max(0) + pts.min(0)) / 2
    tris = tris - c
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    shade = 0.25 + 0.75 * np.clip(np.abs(n @ LIGHT), 0, 1)
    base = np.array([0.30, 0.32, 0.36])
    cols = np.clip(base[None, :] * shade[:, None] * 1.9, 0, 1)
    pc = Poly3DCollection(tris, facecolors=cols, edgecolors="none", linewidths=0)
    ax.add_collection3d(pc)
    r = (pts.max(0) - pts.min(0)).max() / 2
    ax.set_xlim(-r, r); ax.set_ylim(-r, r); ax.set_zlim(-r, r)
    ax.set_box_aspect((1, 1, 1))
    ax.view_init(elev=elev, azim=azim)
    ax.set_axis_off()

def render_one(path, out):
    fig = plt.figure(figsize=(5, 5), dpi=120)
    ax = fig.add_subplot(projection="3d")
    draw(ax, load_stl(path))
    fig.subplots_adjust(0, 0, 1, 1)
    fig.savefig(out, transparent=False, facecolor="white"); plt.close(fig)

def gallery(paths, out, cols=4):
    rows = -(-len(paths) // cols)
    fig = plt.figure(figsize=(cols * 3.2, rows * 3.4), dpi=110)
    for i, p in enumerate(paths):
        ax = fig.add_subplot(rows, cols, i + 1, projection="3d")
        draw(ax, load_stl(p))
        ax.set_title(os.path.basename(p)[:-4].replace("_", " "), fontsize=10, y=0.98)
    fig.subplots_adjust(0, 0, 1, 0.97, 0, 0.05)
    fig.savefig(out, facecolor="white"); plt.close(fig)

if __name__ == "__main__":
    import sys
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else "images"
    os.makedirs(os.path.join(out, "parts"), exist_ok=True)
    shared = sorted(glob.glob(os.path.join(src, "*.stl")) + glob.glob(os.path.join(src, "Shared", "*.stl")))
    allp = list(shared)
    for size in ("350", "300"):
        own = sorted(glob.glob(os.path.join(src, size, "*.stl"))); allp += own
        both = [p for p in shared if size == "350" or "_NFC_" not in p]  # the NFC reader is for the 350 only
        gallery(both + own, os.path.join(out, f"kit_{size}.png"))
    for p in allp:
        render_one(p, os.path.join(out, "parts", os.path.basename(p)[:-4] + ".png"))
