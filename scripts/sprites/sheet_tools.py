#!/usr/bin/env python3
"""
Sheet composer, validator and previewer for Paperboy Frog sprite packs.

  compose : python3 scripts/sprites/sheet_tools.py compose OUT.png row0_f0.png,row0_f1.png ... -- row1_f0.png,...
            (each positional arg = one row, frames comma-separated; sheet is 6 columns x N rows of 96px)
  validate: python3 scripts/sprites/sheet_tools.py validate SHEET.png [--frames 6,4,4,...]
  gif     : python3 scripts/sprites/sheet_tools.py gif SHEET.png ROW FRAMES FPS OUT.gif [--scale 4]
  strip   : python3 scripts/sprites/sheet_tools.py strip OUT.png f0.png f1.png ... [--scale 4]
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CELL, COLS, PIVOT_Y = 96, 6, 88
BG = (250, 245, 234, 255)


def palette_set(extra: Path | None = None) -> set:
    def rgb(h: str):
        h = h.lstrip('#')
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)

    data = json.loads((ROOT / 'assets/sprites/default-frog/palette.json').read_text('utf-8'))
    s = {rgb(v) for v in data['colors'].values()}
    if extra and extra.exists():
        s |= {rgb(v) for v in json.loads(extra.read_text('utf-8'))['colors'].values()}
    return s


def compose(out: str, rows: list[str]) -> None:
    sheet = Image.new('RGBA', (CELL * COLS, CELL * len(rows)), (0, 0, 0, 0))
    for r, row in enumerate(rows):
        for c, f in enumerate([p for p in row.split(',') if p]):
            if c >= COLS:
                raise SystemExit(f'row {r} has more than {COLS} frames')
            im = Image.open(f).convert('RGBA')
            if im.size != (CELL, CELL):
                raise SystemExit(f'{f} is {im.size}, expected {CELL}x{CELL}')
            sheet.alpha_composite(im, (c * CELL, r * CELL))
    sheet.save(out)
    print(f'wrote {out} {sheet.size}')


def validate(path: str, frames: list[int] | None) -> int:
    sheet = Image.open(path).convert('RGBA')
    pal = palette_set()
    errors = 0
    if sheet.width != CELL * COLS or sheet.height % CELL:
        print(f'ERR sheet size {sheet.size} not 576 x 96N'); errors += 1
    rows = sheet.height // CELL
    for r in range(rows):
        n = frames[r] if frames and r < len(frames) else COLS
        for c in range(COLS):
            cell = sheet.crop((c * CELL, r * CELL, (c + 1) * CELL, (r + 1) * CELL))
            bbox = cell.getchannel('A').getbbox()
            if c >= n:
                if bbox:
                    print(f'WARN r{r}c{c}: content beyond declared frame count')
                continue
            if not bbox:
                print(f'ERR r{r}c{c}: empty frame'); errors += 1; continue
            if bbox[3] - 1 != PIVOT_Y:
                print(f'WARN r{r}c{c}: lowest pixel y={bbox[3]-1}, pivot y={PIVOT_Y}')
            for p in cell.getdata():
                if 0 < p[3] < 255:
                    print(f'ERR r{r}c{c}: semi-transparent pixel'); errors += 1; break
            off = {p[:3] for p in cell.getdata() if p[3] and p[:3] not in pal}
            if off:
                print(f'ERR r{r}c{c}: {len(off)} off-palette colors e.g. {list(off)[:3]}'); errors += 1
            if (0, 0, 0) in {p[:3] for p in cell.getdata() if p[3]}:
                print(f'ERR r{r}c{c}: pure black pixel'); errors += 1
    print('OK' if errors == 0 else f'{errors} error(s)')
    return errors


def _flat(im: Image.Image, scale: int) -> Image.Image:
    bg = Image.new('RGBA', im.size, BG)
    bg.alpha_composite(im)
    return bg.resize((im.width * scale, im.height * scale), Image.NEAREST)


def gif(path: str, row: int, n: int, fps: float, out: str, scale: int) -> None:
    sheet = Image.open(path).convert('RGBA')
    frames = [
        _flat(sheet.crop((c * CELL, row * CELL, (c + 1) * CELL, (row + 1) * CELL)), scale).convert('P')
        for c in range(n)
    ]
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=int(1000 / fps), loop=0)
    print(f'wrote {out}')


def strip(out: str, files: list[str], scale: int) -> None:
    ims = [Image.open(f).convert('RGBA') for f in files]
    s = Image.new('RGBA', (CELL * len(ims), CELL), (0, 0, 0, 0))
    for i, im in enumerate(ims):
        s.alpha_composite(im, (i * CELL, 0))
    _flat(s, scale).save(out)
    print(f'wrote {out}')


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    c = sub.add_parser('compose'); c.add_argument('out'); c.add_argument('rows', nargs='+')
    v = sub.add_parser('validate'); v.add_argument('sheet'); v.add_argument('--frames')
    g = sub.add_parser('gif'); g.add_argument('sheet'); g.add_argument('row', type=int)
    g.add_argument('frames', type=int); g.add_argument('fps', type=float); g.add_argument('out')
    g.add_argument('--scale', type=int, default=4)
    s = sub.add_parser('strip'); s.add_argument('out'); s.add_argument('files', nargs='+')
    s.add_argument('--scale', type=int, default=4)
    a = ap.parse_args()
    if a.cmd == 'compose':
        compose(a.out, a.rows)
    elif a.cmd == 'validate':
        raise SystemExit(1 if validate(a.sheet, [int(x) for x in a.frames.split(',')] if a.frames else None) else 0)
    elif a.cmd == 'gif':
        gif(a.sheet, a.row, a.frames, a.fps, a.out, a.scale)
    else:
        strip(a.out, a.files, a.scale)


if __name__ == '__main__':
    main()
