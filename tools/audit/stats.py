"""Objective image statistics: compare renders against real reference photos.

Usage: py tools/audit/stats.py --renders <dir> --refs <dir> [--out report.json]

Needs numpy + Pillow only. Every image is resized to a common width first so
numbers are comparable across resolutions. A render is flagged on a metric when
it falls outside the min-max range over the refs (widened by --margin, a
fraction of that range, default 0).
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
WIDTH = 600
CLIP_LEVEL = 0.98
HIST_BINS = 16
# Scalar metrics that are range-checked (histogram is reported only).
SCALARS = [
    "clip_high_frac",
    "clip_low_frac",
    "luma_mean",
    "luma_std",
    "spectrum_slope",
    "shadow_sat",
    "shadow_blue_over_red",
    "snow_sat",
    "snow_blue_over_red",
    "laplacian_std",
    "edge_sharpness",
    "tiling_score",
]


def load(path):
    img = Image.open(path).convert("RGB")
    if img.width != WIDTH:
        h = max(1, round(img.height * WIDTH / img.width))
        img = img.resize((WIDTH, h), Image.LANCZOS)
    return np.asarray(img, dtype=np.float64) / 255.0


def luminance(rgb):
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    y = lin @ np.array([0.2126, 0.7152, 0.0722])
    # Back to perceptual (gamma) luma so the histogram matches what is seen.
    return np.where(y <= 0.0031308, y * 12.92, 1.055 * np.power(y, 1 / 2.4) - 0.055)


def spectrum_slope(gray):
    h, w = gray.shape
    win = np.outer(np.hanning(h), np.hanning(w))
    g = (gray - gray.mean()) * win
    p = np.abs(np.fft.fftshift(np.fft.fft2(g))) ** 2
    fy = np.fft.fftshift(np.fft.fftfreq(h))[:, None]
    fx = np.fft.fftshift(np.fft.fftfreq(w))[None, :]
    r = np.sqrt(fx * fx + fy * fy)
    # Radial bins in cycles/pixel, log-spaced between 0.02 and 0.4.
    edges = np.geomspace(0.02, 0.4, 24)
    idx = np.digitize(r.ravel(), edges)
    pv = p.ravel()
    xs, ys = [], []
    for i in range(1, len(edges)):
        m = idx == i
        if m.any():
            xs.append(np.sqrt(edges[i - 1] * edges[i]))
            ys.append(pv[m].mean())
    ys = np.maximum(ys, 1e-30)
    # Slope of radial power spectrum in log-log (natural images: about -2).
    return float(np.polyfit(np.log(xs), np.log(ys), 1)[0])


def laplacian(g):
    p = np.pad(g, 1, mode="edge")
    return p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:] - 4 * g


def gradient_mag(g):
    gy, gx = np.gradient(g)
    return np.hypot(gx, gy)


def tiling_score(gray, size=256, min_lag=12):
    """Highest normalised autocorrelation away from the origin peak.

    Near 0 for natural, non-repeating images; approaches 1 for tiled textures.
    """
    img = Image.fromarray((np.clip(gray, 0, 1) * 255).astype(np.uint8)).resize((size, size), Image.BILINEAR)
    g = np.asarray(img, dtype=np.float64)
    g = g - g.mean()
    var = (g * g).sum()
    if var < 1e-9:
        return 0.0
    f = np.fft.fft2(g)
    ac = np.fft.ifft2(f * np.conj(f)).real / var
    ac = np.fft.fftshift(ac)
    c = size // 2
    yy, xx = np.mgrid[:size, :size]
    away = np.hypot(yy - c, xx - c) >= min_lag
    # Circular autocorrelation of a non-periodic image has no wrap bias for
    # lags this small; ignore the outermost ring where wrap-around dominates.
    inner = np.hypot(yy - c, xx - c) <= size * 0.45
    return float(ac[away & inner].max())


def tone_stats(rgb, luma, frac=0.10):
    order = np.argsort(luma.ravel())
    n = max(1, int(len(order) * frac))
    flat = rgb.reshape(-1, 3)
    out = {}
    for name, sel in (("shadow", order[:n]), ("snow", order[-n:])):
        m = flat[sel].mean(axis=0)
        mx, mn = m.max(), m.min()
        sat = 0.0 if mx <= 1e-6 else (mx - mn) / mx
        # Hue in degrees (HSV).
        d = mx - mn
        if d < 1e-9:
            hue = 0.0
        elif mx == m[0]:
            hue = (60 * ((m[1] - m[2]) / d)) % 360
        elif mx == m[1]:
            hue = 60 * ((m[2] - m[0]) / d) + 120
        else:
            hue = 60 * ((m[0] - m[1]) / d) + 240
        out[name + "_rgb"] = [round(float(v), 4) for v in m]
        out[name + "_hue"] = round(float(hue), 1)
        out[name + "_sat"] = round(float(sat), 4)
        out[name + "_blue_over_red"] = round(float(m[2] / max(m[0], 1e-6)), 4)
    return out


def analyse(path):
    rgb = load(path)
    luma = luminance(rgb)
    hist, _ = np.histogram(luma, bins=HIST_BINS, range=(0, 1))
    m = {
        "luma_hist": [round(float(v), 5) for v in hist / luma.size],
        "clip_high_frac": float((luma >= CLIP_LEVEL).mean()),
        "clip_low_frac": float((luma <= 1 - CLIP_LEVEL).mean()),
        "luma_mean": float(luma.mean()),
        "luma_std": float(luma.std()),
        "spectrum_slope": spectrum_slope(luma),
        "laplacian_std": float(laplacian(luma).std()),
        # Mean of the strongest 1% of gradients: how crisp the sharpest edges are.
        "edge_sharpness": float(np.sort(gradient_mag(luma).ravel())[-max(1, luma.size // 100):].mean()),
        "tiling_score": tiling_score(luma),
    }
    m.update(tone_stats(rgb, luma))
    return m


def list_images(d):
    d = Path(d)
    if not d.is_dir():
        sys.exit(f"not a directory: {d}")
    return sorted(p for p in d.rglob("*") if p.suffix.lower() in EXTS)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--renders", required=True)
    ap.add_argument("--refs", required=True)
    ap.add_argument("--out", help="write JSON report here (markdown goes next to it as .md)")
    ap.add_argument("--margin", type=float, default=0.0, help="widen ref range by this fraction of its span")
    a = ap.parse_args()

    refs = list_images(a.refs)
    renders = list_images(a.renders)
    if not refs:
        sys.exit("no reference images found")
    if not renders:
        sys.exit("no render images found")

    ref_m = {p.name: analyse(p) for p in refs}
    ranges = {}
    for k in SCALARS:
        v = [r[k] for r in ref_m.values()]
        span = max(v) - min(v)
        ranges[k] = [min(v) - a.margin * span, max(v) + a.margin * span]

    report = {"n_refs": len(refs), "ref_ranges": ranges, "renders": {}}
    md = [f"# Image stats vs {len(refs)} refs", ""]
    if len(refs) < 5:
        md.append(f"_Only {len(refs)} refs: ranges are narrow, expect false flags._\n")
    for p in renders:
        m = analyse(p)
        flags = {}
        metrics = {}
        for k in SCALARS:
            lo, hi = ranges[k]
            v = m[k]
            status = "low" if v < lo else "high" if v > hi else "ok"
            metrics[k] = {"value": round(v, 5), "ref_min": round(lo, 5), "ref_max": round(hi, 5), "status": status}
            if status != "ok":
                flags[k] = status
        extra = {k: m[k] for k in m if k not in SCALARS}
        report["renders"][str(p.relative_to(a.renders))] = {"metrics": metrics, "flags": flags, **extra}
        md.append(f"## {p.name}: " + ("**FLAGGED** " + ", ".join(f"{k} {s}" for k, s in flags.items()) if flags else "within ref ranges"))
        md.append("")
        md.append("| metric | value | ref min | ref max | |")
        md.append("|---|---|---|---|---|")
        for k in SCALARS:
            x = metrics[k]
            mark = "" if x["status"] == "ok" else f"**{x['status'].upper()}**"
            md.append(f"| {k} | {x['value']:.4f} | {x['ref_min']:.4f} | {x['ref_max']:.4f} | {mark} |")
        md.append(f"\nshadow hue {m['shadow_hue']}°, snow hue {m['snow_hue']}°\n")
    text = "\n".join(md)
    print(text)
    if a.out:
        out = Path(a.out)
        out.write_text(json.dumps(report, indent=2), encoding="utf-8")
        out.with_suffix(".md").write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
