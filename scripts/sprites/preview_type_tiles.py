#!/usr/bin/env python3
"""
Preview the typing-mode movable-type tiles (assets/sprites/default-frog/type_tiles.json)
next to the real hero sprite, on the same pixel grid, for art-direction review.

  python3 scripts/sprites/preview_type_tiles.py OUT.png [--scale 4] [--text PAPERBOY]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FONT = json.loads((ROOT / 'assets/sprites/default-frog/type_tiles.json').read_text('utf-8'))


def rgb(h: str):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)


def render_tile(key: str) -> Image.Image:
    t = FONT['tile']
    c = {k: rgb(v) for k, v in t['colors'].items()}
    w, h = t['width'], t['height']
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    px = im.load()
    body_h = h - 1  # last row = block thickness edge
    for y in range(body_h):
        for x in range(w):
            corner = (x in (0, w - 1)) and (y in (0, body_h - 1))
            if corner:
                continue
            if x in (0, w - 1) or y in (0, body_h - 1):
                px[x, y] = c['outline']
            elif y == body_h - 2 or x == w - 2:
                px[x, y] = c['faceShade']
            else:
                px[x, y] = c['face']
    for x in range(1, w - 1):
        px[x, h - 1] = c['edge']
    ink = c['inkDelete'] if key == 'BACKSPACE' else c['ink']
    ox, oy = t['glyphOffset']['x'], t['glyphOffset']['y']
    for gy, row in enumerate(FONT['glyphs'][key]):
        for gx, ch in enumerate(row):
            if ch == '#':
                px[ox + gx, oy + gy] = ink
    return im


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--scale', type=int, default=4)
    ap.add_argument('--text', default='PAPERBOY')
    a = ap.parse_args()

    keys = list(FONT['glyphs'].keys())
    tw, th = FONT['tile']['width'], FONT['tile']['height']
    per_row = 16
    rows = (len(keys) + per_row - 1) // per_row
    gap = 2
    sheet_w = per_row * (tw + gap) + gap
    hero = Image.open(ROOT / 'assets/sprites/default-frog/base_frames/hero_34.png').convert('RGBA')
    canvas = Image.new('RGBA', (max(sheet_w, 96 + 120), rows * (th + gap) + gap + 100), (250, 245, 234, 255))
    for i, k in enumerate(keys):
        canvas.alpha_composite(render_tile(k), (gap + (i % per_row) * (tw + gap), gap + (i // per_row) * (th + gap)))
    # in-context mock: floating tiles above the hero
    base_y = rows * (th + gap) + gap + 4
    canvas.alpha_composite(hero, (0, base_y))
    for i, ch in enumerate(a.text.upper()[:8]):
        if ch not in FONT['glyphs']:
            continue
        x = 50 + (i % 4) * 11
        y = base_y + 6 + (i // 4) * 14 + (i % 2) * 3
        canvas.alpha_composite(render_tile(ch), (x, y))
    canvas.resize((canvas.width * a.scale, canvas.height * a.scale), Image.NEAREST).save(a.out)
    print(f'wrote {a.out}')


if __name__ == '__main__':
    main()
