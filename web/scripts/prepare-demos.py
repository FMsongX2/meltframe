#!/usr/bin/env python3
"""Deterministic studio demo asset preparation for MELTFRAME.

Converts raw studio photographs under public/demos/raw/ into resized (768x576)
production assets under public/demos/<slug>/:
  - photo.webp       resized original photo
  - foreground.png   alpha-decontaminated RGBA foreground cutout
  - mask.png         grayscale foreground alpha mask
  - plate.webp       clean reconstructed background plate (no object, seamless ledge)
  - meta.json        normalized scene lighting and collision ledges

Uses smooth quadratic per-row background illumination fitting (separating radial
studio vignettes from actual foreground objects), scene-specific color/chroma
separation for crisp shadow-free mattes, regularized alpha decontamination, and
seamless illumination + high-frequency texture plate reconstruction.
"""

from __future__ import annotations

import json
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "public" / "demos" / "raw"
OUT_DIR = ROOT / "public" / "demos"

TARGET_W = 768
TARGET_H = 576

SCENES = [
    {
        "id": "espresso",
        "title": "Espresso Cup",
        "raw": "espresso.jpg",
        "defaultMaterial": "honey",
        "lightDirection": [-0.48, -0.72, 0.50],
        "ledges": [
            {"points": [[0.0, 0.72], [1.0, 0.72]], "friction": 0.42, "restitution": 0.04, "oneWay": True},
        ],
        "roi": (0.31, 0.28, 0.76, 0.73),
        "seed_interior": (0.50, 0.50),
        "table_seam_y": 0.525,  # wall/walnut seam
        "plate_shadow_roi": (0.28, 0.525, 0.80, 0.76),
    },
    {
        "id": "apple",
        "title": "Ruby Apple",
        "raw": "apple.jpg",
        "defaultMaterial": "oil_paint",
        "lightDirection": [-0.52, -0.70, 0.49],
        "ledges": [
            {"points": [[0.0, 0.755], [1.0, 0.755]], "friction": 0.46, "restitution": 0.05, "oneWay": True},
        ],
        "roi": (0.33, 0.25, 0.67, 0.75),
        "seed_interior": (0.50, 0.52),
        "table_seam_y": 0.635,  # wall/concrete seam
        "plate_shadow_roi": (0.30, 0.635, 0.78, 0.77),
    },
    {
        "id": "toy",
        "title": "Ceramic Robot",
        "raw": "toy.jpg",
        "defaultMaterial": "molten_glass",
        "lightDirection": [-0.46, -0.74, 0.49],
        "ledges": [
            {"points": [[0.0, 0.765], [1.0, 0.765]], "friction": 0.38, "restitution": 0.06, "oneWay": True},
        ],
        "roi": (0.35, 0.21, 0.66, 0.765),
        "seed_interior": (0.50, 0.48),
        "table_seam_y": 0.690,  # wall/shelf seam
        "plate_shadow_roi": (0.33, 0.66, 0.74, 0.775),
    },
]


def fit_row_background_quadratic(arr: np.ndarray, roi_x0: int, roi_x1: int) -> tuple[np.ndarray, np.ndarray]:
    """Fit a smooth quadratic RGB model along each row from clean outer margins.

    Returns (bg_model, margin_std) so studio vignettes never trigger false foreground detections.
    """
    h, w, _ = arr.shape
    l_end = max(24, roi_x0 - 20)
    r_start = min(w - 24, roi_x1 + 20)
    sample_xs = np.concatenate([np.arange(0, l_end), np.arange(r_start, w)])
    xn = (sample_xs / max(1.0, w - 1.0)) * 2.0 - 1.0
    full_xn = (np.arange(w) / max(1.0, w - 1.0)) * 2.0 - 1.0

    # Design matrix [1, x, x^2]
    A = np.stack([np.ones_like(xn), xn, xn * xn], axis=1)        # (M, 3)
    A_full = np.stack([np.ones_like(full_xn), full_xn, full_xn * full_xn], axis=1)  # (W, 3)
    pinv = np.linalg.pinv(A)  # (3, M)

    bg = np.zeros_like(arr, dtype=np.float32)
    margin_std = np.zeros((h, 1), dtype=np.float32)

    for c in range(3):
        samples = arr[:, sample_xs, c]  # (H, M)
        coeffs = samples @ pinv.T       # (H, 3)
        fitted = coeffs @ A_full.T      # (H, W)
        bg[:, :, c] = fitted
        resid = samples - (coeffs @ A.T)
        margin_std[:, 0] = np.maximum(margin_std[:, 0], np.std(resid, axis=1))

    return np.clip(bg, 0.0, 255.0), margin_std


def chroma_sat(rgb: np.ndarray) -> np.ndarray:
    return rgb.max(axis=2) - rgb.min(axis=2)


def extract_foreground_mask(arr: np.ndarray, cfg: dict) -> tuple[np.ndarray, np.ndarray]:
    h, w, _ = arr.shape
    rx0, ry0, rx1, ry1 = (
        int(cfg["roi"][0] * w),
        int(cfg["roi"][1] * h),
        int(cfg["roi"][2] * w),
        int(cfg["roi"][3] * h),
    )
    bg, margin_std = fit_row_background_quadratic(arr, rx0, rx1)

    diff = arr - bg
    dist = np.linalg.norm(diff, axis=2)
    lum = arr.mean(axis=2)
    bg_lum = bg.mean(axis=2)
    sat = chroma_sat(arr)
    bg_sat = chroma_sat(bg)

    ys = np.arange(h)[:, None]
    seam_y = int(cfg["table_seam_y"] * h)

    if cfg["id"] == "espresso":
        # Against the warm cream wall: white porcelain is brighter & less saturated than cream wall,
        # crema is saturated amber/brown. Against the dark walnut tabletop: porcelain is much brighter
        # and far less brown/saturated than walnut wood!
        on_wall = ys < seam_y
        wall_score = np.maximum(dist, np.maximum(0.0, sat - bg_sat - 4.0) * 1.4)
        # Cream wall background is smooth (margin_std ~ 1-2), white cup rim is +15..+45 brighter.
        # Handle inner hole matches the cream wall closely (dist < 10).
        wall_fg = (wall_score > 14.5) | ((lum - bg_lum) > 10.5)

        # On walnut tabletop: walnut wood and its cast shadow are warm brown (R - B > 22) and dark.
        # Even the shaded lower-right curve of the white ceramic cup is neutral/cool gray-white (low R-B)!
        rb = arr[:, :, 0] - arr[:, :, 2]
        bg_rb = bg[:, :, 0] - bg[:, :, 2]
        wood_bright = (lum - bg_lum) > 22.0
        wood_neutral = ((bg_rb - rb) > 12.0) & (lum > 72.0) & (sat < 32.0)
        # Keep the narrow ceramic belly right above the walnut contact edge inside the main cup span
        table_fg = wood_bright | wood_neutral
        hard = np.where(on_wall, wall_fg, table_fg)
        score = np.where(on_wall, wall_score, np.maximum(lum - bg_lum, (bg_rb - rb) * 2.2))
        lo, hi = 12.0, 26.0

    elif cfg["id"] == "apple":
        # Ruby red apple, brown stem, green leaf on pure neutral pale-slate wall & gray concrete!
        # Every single part of the apple/stem/leaf has strong chromatic saturation vs near-gray bg.
        sat_excess = sat - bg_sat
        # Also include the bright specular highlight on the red apple (lum >> bg_lum) and dark base crease
        hard = (sat_excess > 14.0) | ((sat_excess > 8.0) & (dist > 20.0)) | ((lum - bg_lum) > 38.0)
        # Include only the centered bottom indentation directly under the apple (excluding side shadow specks)
        xs = np.arange(w)[None, :]
        under_apple = (ys > int(0.67 * h)) & (ys < int(0.728 * h)) & (xs > int(0.445 * w)) & (xs < int(0.555 * w))
        hard = hard | (under_apple & (lum < 48.0) & (sat_excess > 4.0))
        score = np.maximum(sat_excess * 1.4, dist * 0.7)
        lo, hi = 12.0, 28.0

    else:  # toy
        # Cobalt blue, cadmium yellow, vermilion red, dark glossy visor on neutral off-white wall & white shelf!
        sat_excess = sat - bg_sat
        dark_visor_or_outline = (lum < bg_lum - 36.0) & (ys < int(0.742 * h))
        hard = (sat_excess > 16.0) | ((sat_excess > 9.0) & (dist > 24.0)) | dark_visor_or_outline
        # Protect inside of red claw openings: only fill tiny pinholes, never background gaps
        # Drop any shelf cast shadow (neutral dark gray below y=0.695)
        on_shelf = ys >= seam_y
        shelf_shadow = on_shelf & (sat_excess < 18.0)
        hard = hard & ~shelf_shadow
        score = np.maximum(sat_excess * 1.4, np.maximum(0.0, bg_lum - lum) * 0.65)
        lo, hi = 14.0, 30.0

    # Restrict strictly to ROI
    roi_mask = np.zeros((h, w), dtype=bool)
    roi_mask[ry0:ry1, rx0:rx1] = True
    hard = hard & roi_mask

    # Clean isolated speckles, keep thin stem/leaf/claws
    hard = ndimage.binary_opening(hard, structure=np.ones((2, 2)))
    labeled, n_comp = ndimage.label(hard)
    if n_comp > 0:
        sx, sy = int(cfg["seed_interior"][0] * w), int(cfg["seed_interior"][1] * h)
        main_label = int(labeled[sy, sx])
        if main_label == 0:
            sizes = ndimage.sum(hard, labeled, range(1, n_comp + 1))
            main_label = int(np.argmax(sizes)) + 1
        hard = labeled == main_label

    # Keep large holes (like espresso cup handle & robot leg gap), fill ONLY tiny specular pinholes (<140 px)
    inv = ~hard
    inv_lab, inv_n = ndimage.label(inv)
    if inv_n > 0:
        border = (
            set(np.unique(inv_lab[0, :]))
            | set(np.unique(inv_lab[-1, :]))
            | set(np.unique(inv_lab[:, 0]))
            | set(np.unique(inv_lab[:, -1]))
        )
        sizes = ndimage.sum(inv, inv_lab, range(1, inv_n + 1))
        for idx, sz in enumerate(sizes, start=1):
            if idx not in border and sz < 140:
                hard[inv_lab == idx] = True

    # Subtle 1px edge smoothing for clean photographic anti-aliasing
    dist_in = ndimage.distance_transform_edt(hard)
    dist_out = ndimage.distance_transform_edt(~hard)
    signed = dist_in - dist_out
    alpha = np.clip((signed + 0.7) / 1.9, 0.0, 1.0)
    # Slightly tighten low-alpha edge to prevent background fringe
    edge_zone = (signed >= -1.2) & (signed <= 1.2)
    raw_alpha = np.clip((score - lo) / max(1.0, hi - lo), 0.0, 1.0)
    alpha = np.where(edge_zone, 0.7 * alpha + 0.3 * raw_alpha, alpha)
    alpha = np.where(alpha < 0.04, 0.0, np.where(alpha > 0.96, 1.0, alpha))

    return alpha.astype(np.float32), bg


def decontaminate_foreground(arr: np.ndarray, alpha: np.ndarray, bg: np.ndarray) -> np.ndarray:
    """Alpha unmixing + confident interior pigment propagation to prevent background halos."""
    h, w, _ = arr.shape
    fg = arr.copy()

    semi = (alpha > 0.12) & (alpha < 0.96)
    a3 = np.maximum(alpha[:, :, None], 0.30)
    unmixed = (arr - (1.0 - alpha[:, :, None]) * bg) / a3
    fg = np.where(semi[:, :, None], np.clip(unmixed, 0.0, 255.0), fg)

    confident = alpha > 0.90
    if np.any(confident):
        _, indices = ndimage.distance_transform_edt(~confident, return_indices=True)
        nearest_rgb = fg[indices[0], indices[1]]
        very_low = (alpha > 0.0) & (alpha <= 0.45)
        fg = np.where(very_low[:, :, None], nearest_rgb, fg)

    rgba = np.zeros((h, w, 4), dtype=np.uint8)
    rgba[:, :, :3] = np.clip(np.round(fg), 0, 255).astype(np.uint8)
    rgba[:, :, 3] = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)
    return rgba


def reconstruct_clean_plate(arr: np.ndarray, alpha: np.ndarray, bg: np.ndarray, cfg: dict) -> np.ndarray:
    """Zero-seam clean plate reconstruction using quadratic illumination + mirrored real texture."""
    h, w, _ = arr.shape
    srx0, sry0, srx1, sry1 = (
        int(cfg["plate_shadow_roi"][0] * w),
        int(cfg["plate_shadow_roi"][1] * h),
        int(cfg["plate_shadow_roi"][2] * w),
        int(cfg["plate_shadow_roi"][3] * h),
    )

    # Start with dilated foreground mask
    hole = ndimage.binary_dilation(alpha > 0.02, iterations=8)

    # Also erase soft cast shadow region on the tabletop/pedestal/shelf
    diff = np.linalg.norm(arr - bg, axis=2)
    lum = arr.mean(axis=2)
    bg_lum = bg.mean(axis=2)
    shadow_box = np.zeros((h, w), dtype=bool)
    shadow_box[sry0:sry1, srx0:srx1] = True
    shadow = shadow_box & ((diff > 2.2) | (lum < bg_lum - 1.5))
    if cfg["id"] in ("apple", "toy"):
        # For clean studio slabs/shelves, always replace the whole cast-shadow band below the object base
        shadow_band = np.zeros((h, w), dtype=bool)
        shadow_band[int(sry0 + (sry1 - sry0) * 0.25):sry1, srx0:srx1] = True
        shadow = shadow | shadow_band
    hole = ndimage.binary_dilation(hole | shadow, iterations=6)
    hole = ndimage.binary_fill_holes(hole)
    hole[:, :16] = False
    hole[:, w - 16:] = False

    # High-frequency residual texture of the real background (wood grain / concrete speckle / wall grain)
    residual = arr - bg
    # Smoothly reconstruct inside the hole using the exact quadratic illumination model
    # plus cosine-blended high-frequency texture mirrored from clean pixels outside the hole!
    plate = arr.copy()
    seam_y = int(cfg["table_seam_y"] * h)

    for y in range(h):
        row_hole = hole[y]
        if not np.any(row_hole):
            continue
        xs = np.where(row_hole)[0]
        x0, x1 = int(xs[0]), int(xs[-1])
        length = x1 - x0 + 1
        t = np.linspace(0.0, 1.0, length, dtype=np.float32)
        w_right = 0.5 - 0.5 * np.cos(np.pi * t)
        w_left = 1.0 - w_right

        left_idx = np.clip(x0 - 2 - np.arange(length), 0, max(0, x0 - 2))
        right_idx = np.clip(x1 + 2 + np.arange(length)[::-1], min(w - 1, x1 + 2), w - 1)

        # Blend real high-frequency surface texture over smooth illumination model
        tex_left = residual[y, left_idx, :]
        tex_right = residual[y, right_idx, :]
        tex_blend = tex_left * w_left[:, None] + tex_right * w_right[:, None]

        # On smooth walls, damp texture amplitude slightly to avoid faint ghost stripes
        amp = 1.0 if y >= seam_y else 0.45
        plate[y, x0:x1 + 1, :] = bg[y, x0:x1 + 1, :] + tex_blend * amp

    # Softly blend at hole boundary (12px feathered transition) so zero rectangular seams appear
    dist_in = ndimage.distance_transform_edt(hole)
    feather = np.clip(dist_in / 10.0, 0.0, 1.0)[:, :, None]
    final = arr * (1.0 - feather) + plate * feather
    return np.clip(np.round(final), 0, 255).astype(np.uint8)


def main() -> None:
    for cfg in SCENES:
        raw_path = RAW_DIR / cfg["raw"]
        im = Image.open(raw_path).convert("RGB").resize((TARGET_W, TARGET_H), Image.Resampling.LANCZOS)
        arr = np.asarray(im, dtype=np.float32)

        alpha, bg = extract_foreground_mask(arr, cfg)
        rgba = decontaminate_foreground(arr, alpha, bg)
        plate_rgb = reconstruct_clean_plate(arr, alpha, bg, cfg)

        out = OUT_DIR / cfg["id"]
        out.mkdir(parents=True, exist_ok=True)

        im.save(out / "photo.webp", "WEBP", quality=88)
        Image.fromarray(rgba, "RGBA").save(out / "foreground.png", "PNG", optimize=True)
        Image.fromarray(np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8), "L").save(
            out / "mask.png", "PNG", optimize=True
        )
        Image.fromarray(plate_rgb, "RGB").save(out / "plate.webp", "WEBP", quality=88)

        fg_coverage = float((alpha > 0.5).mean())
        meta = {
            "id": cfg["id"],
            "title": cfg["title"],
            "defaultMaterial": cfg["defaultMaterial"],
            "lightDirection": cfg["lightDirection"],
            "ledges": cfg["ledges"],
            "width": TARGET_W,
            "height": TARGET_H,
            "foregroundCoverage": round(fg_coverage, 4),
            "assets": {
                "photo": f"/demos/{cfg['id']}/photo.webp",
                "foreground": f"/demos/{cfg['id']}/foreground.png",
                "mask": f"/demos/{cfg['id']}/mask.png",
                "plate": f"/demos/{cfg['id']}/plate.webp",
            },
        }
        (out / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")

        sizes = {
            f: round((out / f).stat().st_size / 1024, 1)
            for f in ("photo.webp", "foreground.png", "mask.png", "plate.webp")
        }
        print(f"{cfg['id']}: coverage={fg_coverage:.3f} sizes_kb={sizes}")


if __name__ == "__main__":
    main()
