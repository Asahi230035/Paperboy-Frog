#!/usr/bin/env python3
"""
Paperboy Frog sprite pixelizer.

Turns a high-res generated / painted key frame into a production 96x96 Hi-bit cell:
  1. chroma-key (#FF00FF by default) or existing alpha -> binary alpha
  2. crop to content bbox
  3. block-mode downsample to the target character height (no blur, no mixels)
  4. quantize every pixel to palette.json (+ optional extension colors)
  5. drop orphan pixels, place into a 96x96 cell with the lowest opaque row on pivot.y

Usage:
  python3 scripts/sprites/pixelize.py IN.png OUT.png --height 56 [--offset-x 0] [--extra ext.json]
"""
from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PALETTE_PATH = ROOT / 'assets/sprites/default-frog/palette.json'
CELL = 96
PIVOT_X, PIVOT_Y = 48, 88


def hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip('#')
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def load_palette(extra: Path | None) -> list[tuple[int, int, int]]:
    data = json.loads(PALETTE_PATH.read_text('utf-8'))
    colors = [hex_to_rgb(v) for v in data['colors'].values()]
    if extra and extra.exists():
        ext = json.loads(extra.read_text('utf-8'))
        colors += [hex_to_rgb(v) for v in ext.get('colors', {}).values()]
    return colors


def color_dist(a: tuple[int, int, int], b: tuple[int, int, int]) -> float:
    # "redmean" weighted RGB distance: cheap and perceptually decent for small palettes
    rm = (a[0] + b[0]) / 2
    dr, dg, db = a[0] - b[0], a[1] - b[1], a[2] - b[2]
    return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db


def nearest(c: tuple[int, int, int], pal: list[tuple[int, int, int]], cache: dict) -> tuple[int, int, int]:
    hit = cache.get(c)
    if hit is None:
        hit = min(pal, key=lambda p: color_dist(c, p))
        cache[c] = hit
    return hit


def key_alpha(im: Image.Image, key: tuple[int, int, int] | None, tol: int) -> Image.Image:
    im = im.convert('RGBA')
    if key is None:
        return im
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            # magenta-ish background: strong R & B, weak G
            if a == 0 or (abs(r - key[0]) + abs(g - key[1]) + abs(b - key[2]) <= tol) or (
                key == (255, 0, 255) and r > 170 and b > 170 and g < 110
            ):
                px[x, y] = (0, 0, 0, 0)
    return im


def detect_grid(src: Image.Image) -> tuple[float, float, float]:
    """Estimate the native pixel-art grid (period, phaseX, phaseY) of an upscaled image.

    Uses the Fourier magnitude of the summed gradient profile: hard pixel edges recur every
    `period` screen px. Returns cell size and the offset of the first cell boundary.
    """
    import numpy as np

    g = np.asarray(src.convert('L'), dtype=float)
    a = np.asarray(src.getchannel('A'), dtype=float)
    g = np.where(a > 0, g, 0)
    px = np.abs(np.diff(g, axis=1)).sum(0)
    py = np.abs(np.diff(g, axis=0)).sum(1)
    best = None
    for p in np.arange(5.0, 24.0, 0.02):
        sx = np.sum(px * np.exp(-2j * np.pi * np.arange(len(px)) / p))
        sy = np.sum(py * np.exp(-2j * np.pi * np.arange(len(py)) / p))
        score = (abs(sx) / px.sum() + abs(sy) / py.sum()) / 2
        if best is None or score > best[0] + 1e-9:
            best = (score, p, sx, sy)
    # prefer the fundamental: smallest period whose score is within 85% of the best harmonic
    score, period, sx, sy = best
    for p in np.arange(5.0, period, 0.02):
        sx2 = np.sum(px * np.exp(-2j * np.pi * np.arange(len(px)) / p))
        sy2 = np.sum(py * np.exp(-2j * np.pi * np.arange(len(py)) / p))
        s2 = (abs(sx2) / px.sum() + abs(sy2) / py.sum()) / 2
        if s2 >= 0.85 * score and abs(round(period / p) - period / p) < 0.08 and round(period / p) >= 2:
            period, sx, sy = p, sx2, sy2
            break
    # diff index i sits between pixel i and i+1 -> boundary at i + 1
    phx = ((-np.angle(sx)) / (2 * np.pi) * period + 1) % period
    phy = ((-np.angle(sy)) / (2 * np.pi) * period + 1) % period
    return float(period), float(phx), float(phy)


def sample_grid(src: Image.Image, period: float, phx: float, phy: float, pal) -> Image.Image:
    """Sample one palette color per native grid cell (mode of the cell's inner 50%)."""
    cols = int((src.width - phx) // period)
    rows = int((src.height - phy) // period)
    out = Image.new('RGBA', (cols, rows), (0, 0, 0, 0))
    sp, op = src.load(), out.load()
    cache: dict = {}
    for r in range(rows):
        for c in range(cols):
            x0, y0 = phx + c * period, phy + r * period
            votes: Counter = Counter()
            total = opaque = 0
            for y in range(int(y0 + period * 0.25), int(y0 + period * 0.75) + 1):
                for x in range(int(x0 + period * 0.25), int(x0 + period * 0.75) + 1):
                    if x >= src.width or y >= src.height:
                        continue
                    pr, pg, pb, pa = sp[x, y]
                    total += 1
                    if pa > 0:
                        opaque += 1
                        votes[nearest((pr, pg, pb), pal, cache)] += 1
            if total and opaque / total >= 0.5 and votes:
                op[c, r] = (*votes.most_common(1)[0][0], 255)
    return out


def pixelize(src: Image.Image, target_h: int, pal, alpha_cut: float = 0.5) -> Image.Image:
    bbox = src.getchannel('A').getbbox()
    if not bbox:
        raise SystemExit('empty image after keying')
    src = src.crop(bbox)
    scale = src.height / target_h
    tw = max(1, round(src.width / scale))
    out = Image.new('RGBA', (tw, target_h), (0, 0, 0, 0))
    sp, op = src.load(), out.load()
    cache: dict = {}
    for ty in range(target_h):
        y0, y1 = int(ty * scale), max(int(ty * scale) + 1, int((ty + 1) * scale))
        for tx in range(tw):
            x0, x1 = int(tx * scale), max(int(tx * scale) + 1, int((tx + 1) * scale))
            votes: Counter = Counter()
            total = opaque = 0
            # sample the inner 60% of the block to dodge source anti-aliasing seams
            mx, my = (x1 - x0) * 0.2, (y1 - y0) * 0.2
            for y in range(int(y0 + my), max(int(y0 + my) + 1, int(y1 - my))):
                for x in range(int(x0 + mx), max(int(x0 + mx) + 1, int(x1 - mx))):
                    if x >= src.width or y >= src.height:
                        continue
                    r, g, b, a = sp[x, y]
                    total += 1
                    if a > 0:
                        opaque += 1
                        votes[nearest((r, g, b), pal, cache)] += 1
            if total and opaque / total >= alpha_cut and votes:
                op[tx, ty] = (*votes.most_common(1)[0][0], 255)
    return out


def drop_orphans(im: Image.Image) -> int:
    px = im.load()
    removed = 0
    for y in range(im.height):
        for x in range(im.width):
            if px[x, y][3] == 0:
                continue
            n = 0
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < im.width and 0 <= ny < im.height and px[nx, ny][3] > 0:
                    n += 1
            if n == 0:
                px[x, y] = (0, 0, 0, 0)
                removed += 1
    return removed


def place_in_cell(sprite: Image.Image, offset_x: int = 0) -> Image.Image:
    cell = Image.new('RGBA', (CELL, CELL), (0, 0, 0, 0))
    bbox = sprite.getchannel('A').getbbox()
    sprite = sprite.crop(bbox)
    x = PIVOT_X - sprite.width // 2 + offset_x
    y = PIVOT_Y + 1 - sprite.height
    if x < 0 or y < 0 or x + sprite.width > CELL:
        raise SystemExit(f'sprite {sprite.size} does not fit in {CELL}x{CELL} cell at ({x},{y})')
    cell.alpha_composite(sprite, (x, y))
    return cell


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--height', type=int, default=0, help='target opaque height in logical px (0 = keep native grid size)')
    ap.add_argument('--grid', default='none', help="'auto' = detect native pixel grid and sample per cell, or a period in px")
    ap.add_argument('--offset-x', type=int, default=0)
    ap.add_argument('--extra', type=Path, default=None, help='optional extra palette JSON')
    ap.add_argument('--key', default='#FF00FF', help="chroma key hex, or 'none' to use source alpha")
    ap.add_argument('--tol', type=int, default=90)
    ap.add_argument('--preview', type=int, default=6, help='also write an upscaled preview (0=off)')
    args = ap.parse_args()

    pal = load_palette(args.extra)
    key = None if args.key == 'none' else hex_to_rgb(args.key)
    src = key_alpha(Image.open(args.src), key, args.tol)
    if args.grid != 'none':
        if args.grid == 'auto':
            period, phx, phy = detect_grid(src)
        else:
            period, phx, phy = float(args.grid), 0.0, 0.0
        sprite = sample_grid(src, period, phx, phy, pal)
        sprite = sprite.crop(sprite.getchannel('A').getbbox())
        print(f'grid period={period:.2f}px phase=({phx:.1f},{phy:.1f}) native={sprite.size}')
        if args.height and sprite.height != args.height:
            sprite = pixelize(sprite, args.height, pal)
    else:
        if not args.height:
            raise SystemExit('--height is required without --grid')
        sprite = pixelize(src, args.height, pal)
    removed = drop_orphans(sprite)
    cell = place_in_cell(sprite, args.offset_x)
    Path(args.dst).parent.mkdir(parents=True, exist_ok=True)
    cell.save(args.dst)
    if args.preview:
        prev = Image.new('RGBA', cell.size, (250, 245, 234, 255))
        prev.alpha_composite(cell)
        prev.resize((CELL * args.preview, CELL * args.preview), Image.NEAREST).save(
            str(Path(args.dst).with_suffix('')) + f'_preview{args.preview}x.png'
        )
    colors = {p[:3] for p in cell.getdata() if p[3] > 0}
    print(f'{args.dst}: bbox={cell.getchannel("A").getbbox()} colors={len(colors)} orphans_removed={removed}')


if __name__ == '__main__':
    main()
