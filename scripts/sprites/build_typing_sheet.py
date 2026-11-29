#!/usr/bin/env python3
"""
Builds the complete official Hi-bit 96x96 typing-mode sprite assets for `default-frog`:
  - assets/sprites/default-frog/base_frames/hero_typing.png  (master key pose, 96x96)
  - assets/sprites/default-frog/frog_typing.png              (full sprite sheet, 576x672, 7 rows)

Rows in frog_typing.png (6 cols x 7 rows of 96x96, pivot=(48,88)):
  Row 0: type_enter  (6 frames, 5 fps, loop=false -> type_ready)
  Row 1: type_ready  (4 frames, 3 fps, loop=true)
  Row 2: type_tap    (4 frames, input-driven: 0=up, 1=left, 2=right, 3=both)
  Row 3: type_burst  (4 frames, 10 fps, loop=true)
  Row 4: type_return (4 frames, 8 fps, loop=false -> type_ready)
  Row 5: type_exit   (6 frames, 6 fps, loop=false -> idle_breathe)
  Row 6: type_doze   (4 frames, 2 fps, loop=true)

Every pixel is strictly snapped to palette.json + typing_palette_ext.json (zero off-palette
colors, zero semi-alpha, zero pure black/white, zero mixels).
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SPRITE_DIR = ROOT / 'assets/sprites/default-frog'
TYPEWRITER_PROP_PATH = Path(__file__).resolve().parent / 'typewriter_prop.png'

COLORS = json.loads((SPRITE_DIR / 'palette.json').read_text('utf-8'))['colors']


def col(name: str) -> tuple[int, int, int, int]:
    h = COLORS[name].lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)


TRANSPARENT = (0, 0, 0, 0)

P = {
    '.': TRANSPARENT,
    'G': col('skin_highlight'),
    'g': col('skin_base'),
    'm': col('skin_mid_shadow'),
    's': col('skin_shadow'),
    'o': col('outline_green_dark'),
    'q': col('outline_green_soft'),
    'b': col('belly_light'),
    'd': col('belly_shadow'),
    'p': col('blush'),
    'K': col('outline_brown_dark'),
    'k': col('outline_brown_soft'),
    'W': col('paper_white'),
    'w': col('paper_mid'),
    'i': col('paper_ink'),
    'C': col('cap_highlight'),
    'c': col('cap_base'),
    'h': col('cap_shadow'),
    'D': col('cap_deep'),
    'S': col('satchel_highlight'),
    'a': col('satchel_base'),
    'A': col('satchel_shadow'),
    'r': col('scarf_base'),
    'R': col('scarf_shadow'),
    'X': col('outline_red_dark'),
    'T': col('typewriter_body_light'),
    't': col('typewriter_body'),
    'u': col('typewriter_body_dark'),
    'M': col('typewriter_metal'),
    'E': col('key_dark'),
    'Y': col('fx_gold_light'),
    'y': col('fx_gold_mid'),
    'Z': col('fx_water_light'),
    'z': col('fx_water_mid'),
}


def stamp(im: Image.Image, x0: int, y0: int, rows: list[str], ignore_dot: bool = True) -> None:
    px = im.load()
    for dy, row in enumerate(rows):
        for dx, ch in enumerate(row):
            if ch == '.' and ignore_dot:
                continue
            tx, ty = x0 + dx, y0 + dy
            if not (0 <= tx < im.width and 0 <= ty < im.height):
                continue
            if ch == '_':
                px[tx, ty] = TRANSPARENT
            else:
                px[tx, ty] = P[ch]


def shift_image(im: Image.Image, dx: int = 0, dy: int = 0) -> Image.Image:
    out = Image.new('RGBA', im.size, TRANSPARENT)
    out.alpha_composite(im, (dx, dy))
    return out


# ---------------------------------------------------------------------------
# Reusable base assets
# ---------------------------------------------------------------------------

HERO = Image.open(SPRITE_DIR / 'base_frames/hero_34.png').convert('RGBA')
LIFE = Image.open(SPRITE_DIR / 'frog_life.png').convert('RGBA')
TYPEWRITER_BASE = Image.open(TYPEWRITER_PROP_PATH).convert('RGBA')


def build_clean_sitting_frog() -> Image.Image:
    """Official 96x96 sitting frog (frog_life row 1 col 0) with fishing rod removed,
    hero_34 open eyes grafted, and rolled newspapers tucked in satchel."""
    sit = LIFE.crop((0, 96, 96, 192))
    out = sit.copy()
    op = out.load()
    hp = HERO.load()

    for y in range(28, 89):
        for x in range(56, 96):
            op[x, y] = TRANSPARENT

    rod_cols = {
        col('outline_brown_dark')[:3], col('outline_brown_soft')[:3],
        col('cap_highlight')[:3], col('cap_base')[:3], col('cap_shadow')[:3], col('cap_deep')[:3],
        col('satchel_base')[:3], col('satchel_shadow')[:3], col('satchel_highlight')[:3],
    }
    for y in range(47, 65):
        for x in range(50, 58):
            if op[x, y][3] and op[x, y][:3] in rod_cols:
                op[x, y] = TRANSPARENT

    cap_cols = {
        col('cap_highlight')[:3], col('cap_base')[:3], col('cap_shadow')[:3], col('cap_deep')[:3],
        col('outline_brown_dark')[:3], col('outline_brown_soft')[:3],
        col('satchel_base')[:3], col('satchel_shadow')[:3],
    }
    for y in range(41, 52):
        for x in range(27, 56):
            sx, sy = x + 16, y - 3
            p = hp[sx, sy]
            if p[3] == 0 or op[x, y][3] == 0:
                continue
            if op[x, y][:3] in cap_cols:
                continue
            if p[:3] in {col('cap_highlight')[:3], col('cap_base')[:3], col('cap_shadow')[:3], col('cap_deep')[:3]}:
                continue
            op[x, y] = p

    blush = col('blush')
    op[52, 47] = col('skin_base')
    op[53, 47] = col('skin_base')
    for x, y in [(52, 48), (53, 48), (52, 49), (53, 49)]:
        op[x, y] = blush
    op[54, 48] = col('skin_base')
    op[54, 49] = col('skin_base')
    op[54, 50] = col('skin_base')
    op[54, 51] = col('skin_mid_shadow')
    op[54, 52] = col('skin_mid_shadow')
    for y in range(48, 53):
        op[55, y] = col('outline_green_dark')
    for x in (29, 30, 31, 32):
        op[x, 49] = blush

    stamp(out, 46, 56, [
        '.....rrrX_',
        '....rrrRX_',
        '...rrrRRX_',
        '..rrRRrX__',
        '.rrRRrX___',
        '.RrrRXg___',
        '..RRXggo__',
        '..XXbggo__',
    ])
    rod_all = rod_cols | {col('outline_red_dark')[:3], col('scarf_shadow')[:3], col('scarf_base')[:3]}
    for y in range(73, 79):
        for x in range(39, 47):
            if op[x, y][3] and op[x, y][:3] in rod_all:
                op[x, y] = col('belly_light')
    # Clean rod shaft & right torso contour cleanly (erase x=52..57 completely so ZERO stray sliver remains!)
    for y in range(62, 77):
        for x in range(52, 58):
            op[x, y] = TRANSPARENT
    stamp(out, 45, 64, [
        'bbbbbggo__',
        'bbbbbggo__',
        'bbbbdggo__',
        'bbbbdggo__',
        'bbbbdgmo__',
        'bbbbdgmo__',
        'bbbbdmmo__',
        'bbbbdmso__',
        'bbbbddso__',
        'bbbbddso__',
        'bbbbbdso__',
        'bbbbbdmo__',
    ])
    stamp(out, 35, 64, [
        'gggggbbbbbb',
        'gggggbbbbbb',
        'gggggbbbbbb',
        'ggggggbbbbb',
        'ggggggbbbbb',
        'ggggggbbbbb',
        'ggggggbbbbb',
        'ggggggbbbbb',
        'gggmgdbbbbb',
        'ggmmmdbbbbb',
    ])
    stamp(out, 53, 51, [
        'gmo_',
        'gmo_',
        'mso_',
        'so__',
    ])

    news_cols = {
        col('paper_white')[:3], col('paper_mid')[:3], col('paper_ink')[:3],
        col('outline_brown_dark')[:3], col('outline_brown_soft')[:3], col('cap_deep')[:3],
    }
    for y in range(55, 69):
        for x in range(21, 33):
            p = hp[x, y]
            if p[3] and p[:3] in news_cols:
                tx, ty = x - 11, y + 2
                if 0 <= tx < 96 and 0 <= ty < 96 and op[tx, ty][3] == 0:
                    op[tx, ty] = p

    return out


BASE_SITTING_FROG = build_clean_sitting_frog()


def draw_glasses(im: Image.Image, dy: int = 0, dx: int = 0, glint_flash: bool = False) -> None:
    """Crisp 1px round wire glasses in 3/4 perspective around the official frog eyes."""
    px = im.load()
    rim = col('outline_brown_dark')
    glint = col('paper_white')

    left_rim = [
        (31, 42), (32, 42), (33, 42), (34, 42),
        (30, 43), (35, 43),
        (29, 44), (29, 45), (29, 46),
        (36, 44), (36, 45), (36, 46),
        (30, 47), (35, 47),
        (31, 48), (32, 48), (33, 48), (34, 48),
    ]
    right_rim = [
        (49, 42), (50, 42), (51, 42),
        (48, 43), (52, 43),
        (47, 44), (47, 45), (47, 46),
        (53, 44), (53, 45), (53, 46),
        (48, 47), (52, 47),
        (49, 48), (50, 48), (51, 48),
    ]
    bridge = [
        (37, 45), (38, 45), (39, 44), (40, 44), (41, 44),
        (42, 44), (43, 44), (44, 44), (45, 45), (46, 45),
    ]
    temple = [(22, 45), (23, 45), (24, 45), (25, 45), (26, 45), (27, 45), (28, 45)]

    for x, y in left_rim + right_rim + bridge + temple:
        tx, ty = x + dx, y + dy
        if 0 <= tx < 96 and 0 <= ty < 96:
            px[tx, ty] = rim

    px[34 + dx, 43 + dy] = glint
    px[51 + dx, 43 + dy] = glint
    if glint_flash:
        # Classic diagonal anime/pixel glasses shine on right lens!
        for ox, oy in [(50, 44), (49, 45), (33, 44)]:
            px[ox + dx, oy + dy] = glint
        stamp(im, 52 + dx, 39 + dy, [
            '..Y..',
            '.YWY.',
            '..Y..',
        ])


def build_clean_typewriter(
    paper_shift: int = 0,
    lever_pushed: bool = False,
    lever_half: bool = False,
    left_press: bool = False,
    right_press: bool = False,
    show_paper: bool = True,
    ding_stage: int = 0,
) -> Image.Image:
    """Compact 39x30 moss-green & brass mini vintage typewriter at x=46..84, y=58..88."""
    tw = TYPEWRITER_BASE.copy()
    tp = tw.load()
    if not show_paper:
        for y in range(58, 67):
            for x in range(46, 86):
                tp[x, y] = TRANSPARENT

    stamp(tw, 46, 68, [
        '.....KbbKbbKbbK.',
        '...KbbKddKbbKddK',
        '..KddKbbKddKbbK.',
        '.KbbKddKbbKddK..',
        '.KddKbbKddKbbK..',
        '.KEEEEKEEEEK....',
    ])
    if left_press:
        stamp(tw, 48, 70, ['kdd', 'KEE'])
    if right_press:
        stamp(tw, 53, 69, ['kdd', 'KEE'])

    if lever_pushed:
        stamp(tw, 56, 68, [
            '....',
            '....',
            '.kMM',
            '.KWM',
            '..KM',
        ])
    elif lever_half:
        stamp(tw, 56, 68, [
            '....',
            '.KMK',
            '.KWM',
            '..KM',
            '..KM',
        ])
    else:
        stamp(tw, 56, 68, [
            '.KMK',
            '.KMK',
            '.KMK',
            '..KM',
            '..KM',
        ])

    if show_paper and paper_shift != 0:
        paper_crop = tw.crop((63, 58, 85, 69))
        for y in range(58, 66):
            for x in range(63, 85):
                tp[x, y] = TRANSPARENT
        tw.alpha_composite(paper_crop, (63, 58 - paper_shift))

    if ding_stage == 1:
        stamp(tw, 57, 59, [
            '..Y..',
            '.YWY.',
            'YWWWY',
            '.YWY.',
            '..Y..',
        ])
    elif ding_stage == 2:
        stamp(tw, 56, 58, [
            'Y.....Y',
            '.......',
            '...y...',
            '.......',
            'Y.....Y',
        ])

    return tw


def draw_closed_typewriter_case(im: Image.Image, x0: int, y0: int) -> None:
    """Compact 24x15 closed vintage moss-green portable typewriter case with brass handle & latches."""
    stamp(im, x0, y0, [
        '.......KKKKKKKKKK.......',
        '......KCCcCCCCcCCK......',
        '......KK........KK......',
        '...KKKKKKKKKKKKKKKKKK...',
        '..KTTTTTTTTTTTTTTTTTTK..',
        '.KTTTtTTTTTTTTTTTTtTTTK.',
        'KTTtTTKCKTTTTTTKCKTTtTTK',
        'KttttttKttttttttKttttttK',
        'KtttuttttttttttttttutttK',
        'KttuuuuuuuuuuuuuuuuuuttK',
        'KCCcCCCCCCCCCCCCCCCCcCCK',
        '.KhhKKKKKKKKKKKKKKKKhhK.',
        '..KKttttttttttttttttKK..',
        '....KKKKKKKKKKKKKKKK....',
    ])


def draw_popping_typewriter(im: Image.Image, x0: int, y0: int) -> None:
    """Mid-unfolding typewriter on ground: chassis landed, lid opening + golden pop sparkles."""
    # Take bottom half of real typewriter (chassis + platen, no paper yet) and add pop sparkles!
    tw_no_paper = build_clean_typewriter(show_paper=False)
    im.alpha_composite(tw_no_paper, (x0, y0))
    # Tiny paper edge just peeking out of the platen!
    stamp(im, 64 + x0, 64 + y0, [
        '.....KKKKKKK....',
        '..KKKWWWWWWWKK..',
        '.KWWWwwWWwwWWWK.',
    ])
    # Golden pop sparkles!
    stamp(im, 58 + x0, 58 + y0, [
        '..Y........y..',
        '.YWY......yYy.',
        '..Y........y..',
    ])


def draw_typing_hands(
    im: Image.Image,
    left_dy: int = 0,
    right_dy: int = 0,
    return_mode: str = 'none',
    burst_fx: int = 0,
) -> None:
    """Articulated frog arms/hands over typewriter keys."""
    ly = 65 + left_dy
    stamp(im, 34, ly, [
        '..ggggmo......',
        '.ggGGgggo.....',
        '.ggggggggo....',
        '.mggggggmgo...',
        '..omgggggmgo..',
        '...oommgggmo..',
        '.....oooomoo..',
    ])

    if return_mode == 'reach':
        stamp(im, 48, 61, [
            '..gggmo....',
            '.ggGGggo...',
            '.gggggggo..',
            '..omgggmgo.',
            '...oommmmo.',
            '.....oooo..',
        ])
    elif return_mode == 'sweep':
        stamp(im, 50, 63, [
            '..gggmo.....',
            '.ggGGggo....',
            '.gggggggo...',
            '..omgggmgo..',
            '...oommmmo..',
            '.....oooo...',
        ])
    else:
        ry = 63 + right_dy
        stamp(im, 48, ry, [
            '..gggmo...',
            '.ggGGggo..',
            '.gggggmgo.',
            '..omgggmo.',
            '...oommo..',
            '....ooo...',
        ])

    if burst_fx == 1:
        # Subtle speed tick lines above striking left hand
        stamp(im, 42, 62, ['W.', '.W'])
    elif burst_fx == 2:
        # Subtle speed tick lines above striking right hand + tiny effort spark near cap
        stamp(im, 55, 60, ['.W', 'W.'])
        stamp(im, 18, 30, ['..Z', '.ZW', '..Z'])


def apply_face_expression(frog: Image.Image, expr: str, body_dy: int = 0) -> None:
    fp = frog.load()
    if expr == 'open':
        return
    if expr == 'closed':
        for x in range(31, 35):
            fp[x, 44 + body_dy] = col('skin_base')
            fp[x, 45 + body_dy] = col('outline_green_dark')
            fp[x, 46 + body_dy] = col('skin_base')
        for x in range(49, 52):
            fp[x, 44 + body_dy] = col('skin_base')
            fp[x, 45 + body_dy] = col('outline_green_dark')
            fp[x, 46 + body_dy] = col('skin_base')
    elif expr == 'half':
        # Droopy half-closed sleepy eyes
        for x in range(31, 35):
            fp[x, 43 + body_dy] = col('skin_base')
            fp[x, 44 + body_dy] = col('outline_green_dark')
        for x in range(49, 52):
            fp[x, 43 + body_dy] = col('skin_base')
            fp[x, 44 + body_dy] = col('outline_green_dark')
    elif expr == 'squint':
        # Happy / determined '^ ^' eyes
        for cx in (32, 50):
            for yy in range(43, 47):
                for xx in range(cx - 1, cx + 3):
                    if 0 <= xx < 96:
                        fp[xx, yy + body_dy] = col('skin_base')
            fp[cx - 1, 45 + body_dy] = col('outline_green_dark')
            fp[cx, 44 + body_dy] = col('outline_green_dark')
            fp[cx + 1, 44 + body_dy] = col('outline_green_dark')
            fp[cx + 2, 45 + body_dy] = col('outline_green_dark')
    elif expr == 'glance_right':
        # Shift bright eye glint 1px right (looking at manuscript paper during carriage return!)
        fp[32, 45 + body_dy] = col('skin_base')
        fp[34, 44 + body_dy] = col('paper_white')
        fp[51, 44 + body_dy] = col('paper_white')


def compose_typing_pose(
    left_dy: int = 0,
    right_dy: int = 0,
    body_dy: int = 0,
    cap_dy: int = 0,
    expr: str = 'open',
    paper_shift: int = 0,
    lever_pushed: bool = False,
    lever_half: bool = False,
    return_mode: str = 'none',
    ding_stage: int = 0,
    burst_fx: int = 0,
    glasses: bool = True,
    glint_flash: bool = False,
    draw_hands: bool = True,
) -> Image.Image:
    frog = BASE_SITTING_FROG.copy()
    if body_dy != 0:
        shifted = Image.new('RGBA', (96, 96), TRANSPARENT)
        # Overlap lower anchored region (y>=72) underneath upper shifted body so body_dy=-1 NEVER leaves a gap!
        shifted.alpha_composite(frog.crop((0, 72, 96, 96)), (0, 72))
        shifted.alpha_composite(frog.crop((0, 0, 96, 76)), (0, body_dy))
        frog = shifted
    if cap_dy != 0:
        # Subtle independent 1px cap bounce for lively burst rhythm
        cap_shifted = frog.copy()
        cap_strip = frog.crop((16, 25, 62, 42))
        cp = cap_shifted.load()
        for y in range(25, 34):
            for x in range(16, 62):
                cp[x, y] = TRANSPARENT
        cap_shifted.alpha_composite(cap_strip, (16, 25 + cap_dy))
        frog = cap_shifted

    apply_face_expression(frog, expr, body_dy=body_dy)
    if glasses:
        draw_glasses(frog, dy=body_dy, glint_flash=glint_flash)

    tw = build_clean_typewriter(
        paper_shift=paper_shift,
        lever_pushed=lever_pushed,
        lever_half=lever_half,
        left_press=(left_dy > 0),
        right_press=(right_dy > 0),
        ding_stage=ding_stage,
    )
    frog.alpha_composite(tw)
    if draw_hands:
        draw_typing_hands(
            frog,
            left_dy=left_dy + body_dy,
            right_dy=right_dy + body_dy,
            return_mode=return_mode,
            burst_fx=burst_fx,
        )
    return frog


# ---------------------------------------------------------------------------
# Row builders (7 rows)
# ---------------------------------------------------------------------------

def build_row_enter() -> list[Image.Image]:
    """Row 0: type_enter (6 frames) — stand -> pull out case -> crouch & pop open -> sit & paper up -> put on glasses ✦ -> poised!"""
    # F0: Standing hero_34 leaning slightly left with an "aha!" idea sparkle
    f0 = shift_image(HERO, dx=-1, dy=0)
    stamp(f0, 68, 22, [
        '..Y..',
        '.YWY.',
        '..Y..',
    ])

    # F1: Standing shifted left (-4), holding compact closed moss-green typewriter case in front!
    f1 = shift_image(HERO, dx=-4, dy=1)
    # Clip bottom of feet cleanly to y<=88 (keep exact ground contact!)
    f1_base = Image.new('RGBA', (96, 96), TRANSPARENT)
    f1_base.alpha_composite(HERO.crop((0, 0, 96, 80)), (-4, 1))
    f1_base.alpha_composite(HERO.crop((0, 80, 96, 89)), (-4, 80))
    f1 = f1_base
    draw_closed_typewriter_case(f1, 44, 62)
    # Frog's two little green paws holding sides of the case
    stamp(f1, 41, 66, [
        '.oggo',
        'ogGGgo',
        'ogggmo',
        '.oomo',
    ])
    stamp(f1, 63, 66, [
        'oggo.',
        'ogGgo',
        'oggmo',
        'oomo.',
    ])

    # F2: Crouching down (-8x, +4y squash) while placing typewriter on ground & lid popping open!
    f2 = Image.new('RGBA', (96, 96), TRANSPARENT)
    # Squash hero smoothly toward sitting height while feet stay grounded on y=88
    f2.alpha_composite(HERO.crop((0, 0, 96, 74)), (-9, 4))
    f2.alpha_composite(HERO.crop((0, 74, 96, 89)), (-9, 74))
    draw_popping_typewriter(f2, 1, 0)
    # Left & right paws hovering beside the unfolding typewriter
    stamp(f2, 42, 66, [
        '.ogggmo.',
        'ogGGgggo',
        '.omgggmo',
        '..oommo.',
    ])

    # F3: Plopped cleanly into sitting pose (no glasses yet, excited wide eyes), full typewriter + paper popped up!
    f3 = compose_typing_pose(
        left_dy=-2, right_dy=-2, body_dy=1,
        expr='open', glasses=False, paper_shift=1,
    )
    # Little paper-pop sparkle above the freshly popped manuscript!
    stamp(f3, 73, 51, [
        '..Y..',
        '.YWY.',
        '..Y..',
    ])

    # F4: Pushing round wire glasses onto face with iconic lens glint ✦!
    f4 = compose_typing_pose(
        left_dy=0, right_dy=-1, body_dy=0,
        expr='open', glasses=True, glint_flash=True, draw_hands=False,
    )
    # Left paw reaching smoothly up from front-left chest to touch the bottom-left edge of the glasses rim!
    stamp(f4, 27, 48, [
        '..oggo..',
        '.ogGGgo.',
        '.oggggmo',
        '.oggggmo',
        '..ogggmo',
        '..ggggmo',
        '..mgggmo',
        '...mmmo.',
    ])
    stamp(f4, 48, 62, [
        '..gggmo...',
        '.ggGGggo..',
        '.gggggmgo.',
        '..omgggmo.',
        '...oommo..',
        '....ooo...',
    ])

    # F5: Hands poised cleanly above keys, ready for first keystroke -> seamless into type_ready F0!
    f5 = compose_typing_pose(left_dy=-2, right_dy=-2, body_dy=0, expr='open', glasses=True)

    return [f0, f1, f2, f3, f4, f5]


def build_row_ready() -> list[Image.Image]:
    """Row 1: type_ready (4 frames, 3 fps, loop) — calm breathing & natural blink behind glasses."""
    return [
        compose_typing_pose(left_dy=0, right_dy=0, body_dy=0, expr='open'),
        compose_typing_pose(left_dy=-1, right_dy=-1, body_dy=-1, expr='open'),
        compose_typing_pose(left_dy=0, right_dy=0, body_dy=0, expr='closed'),
        compose_typing_pose(left_dy=0, right_dy=-1, body_dy=0, expr='open'),
    ]


def build_row_tap() -> list[Image.Image]:
    """Row 2: type_tap (4 frames, input-driven: 0=hover/up, 1=left strike, 2=right strike, 3=both strike)."""
    return [
        compose_typing_pose(left_dy=-2, right_dy=-2, body_dy=0, expr='open'),
        compose_typing_pose(left_dy=2, right_dy=-2, body_dy=0, expr='open'),
        compose_typing_pose(left_dy=-2, right_dy=2, body_dy=0, expr='open'),
        compose_typing_pose(left_dy=2, right_dy=2, body_dy=1, expr='squint'),
    ]


def build_row_burst() -> list[Image.Image]:
    """Row 3: type_burst (4 frames, 10 fps, loop) — high-speed passionate typing!"""
    return [
        compose_typing_pose(left_dy=2, right_dy=-2, body_dy=1, cap_dy=-1, expr='squint', burst_fx=1),
        compose_typing_pose(left_dy=-2, right_dy=2, body_dy=0, cap_dy=0, expr='squint', paper_shift=1, burst_fx=2),
        compose_typing_pose(left_dy=2, right_dy=-2, body_dy=1, cap_dy=-1, expr='squint', burst_fx=1),
        compose_typing_pose(left_dy=1, right_dy=2, body_dy=0, cap_dy=0, expr='squint', paper_shift=1, burst_fx=2),
    ]


def build_row_return() -> list[Image.Image]:
    """Row 4: type_return (4 frames, 8 fps, non-loop -> type_ready) — Enter carriage-return + paper scroll + DING!"""
    return [
        compose_typing_pose(left_dy=0, right_dy=0, body_dy=0, expr='glance_right', return_mode='reach'),
        compose_typing_pose(
            left_dy=0, right_dy=0, body_dy=0, expr='squint',
            paper_shift=2, lever_pushed=True, return_mode='sweep', ding_stage=1,
        ),
        compose_typing_pose(
            left_dy=-1, right_dy=-1, body_dy=-1, expr='squint',
            paper_shift=1, lever_half=True, ding_stage=2,
        ),
        compose_typing_pose(left_dy=0, right_dy=-1, body_dy=0, expr='open'),
    ]


def build_row_exit() -> list[Image.Image]:
    """Row 5: type_exit (6 frames, 6 fps, non-loop -> idle_breathe) — stretch -> remove glasses -> pack case -> stand -> happy wave/cap -> idle!"""
    # F0: Joyful stretch with both arms curving cleanly outward from shoulders (never overlapping face/glasses!)
    f0 = compose_typing_pose(body_dy=-1, expr='squint', glasses=True, draw_hands=False)
    # Left arm stretching up-out from left shoulder (x=13..22, y=51..64)
    stamp(f0, 12, 51, [
        '.oggo.....',
        'ogGGgo....',
        'oggggmo...',
        '.oggggmo..',
        '..oggggmo.',
        '...ogggggo',
        '....omggmo',
        '.....oomo.',
    ])
    # Right arm stretching up-out to the right of cheek/scarf (x=53..63, y=49..62)
    stamp(f0, 52, 49, [
        '.....oggo.',
        '....ogGGgo',
        '...oggggmo',
        '..oggggmo.',
        '.oggggmo..',
        'oggggmo...',
        'omggmo....',
        '.oomo.....',
    ])

    # F1: Taking off glasses (folded glasses in left hand!), typewriter closed into case on ground!
    f1 = BASE_SITTING_FROG.copy()
    draw_closed_typewriter_case(f1, 47, 74)
    # Left arm raised slightly holding tiny folded glasses (o-o), right arm patting closed case
    stamp(f1, 25, 57, [
        '..KKK.KKK..',
        '.K.WK.K.WK.',
        '..KKK.KKK..',
        '..ogggggo..',
        '.ogGGggggo.',
        '..omggggmo.',
        '...oommmo..',
    ])
    stamp(f1, 47, 68, [
        '..gggmo...',
        '.ggGGggo..',
        '.gggggmgo.',
        '..omgggmo.',
        '...oommo..',
    ])

    # F2: Rising (-8x crouch) lifting closed moss-green typewriter case off ground!
    f2 = Image.new('RGBA', (96, 96), TRANSPARENT)
    f2.alpha_composite(HERO.crop((0, 0, 96, 74)), (-8, 4))
    f2.alpha_composite(HERO.crop((0, 74, 96, 89)), (-8, 74))
    draw_closed_typewriter_case(f2, 41, 64)
    stamp(f2, 38, 69, ['.oggo', 'ogGGgo', 'ogggmo', '.oomo'])
    stamp(f2, 62, 69, ['oggo.', 'ogGgo', 'oggmo', 'oomo.'])

    # F3: Standing up (-4x), tucking closed case into satchel opening!
    f3 = Image.new('RGBA', (96, 96), TRANSPARENT)
    f3.alpha_composite(HERO.crop((0, 0, 96, 80)), (-4, 1))
    f3.alpha_composite(HERO.crop((0, 80, 96, 89)), (-4, 80))
    # Moss-green case corner slipping neatly inside the canvas satchel opening!
    stamp(f3, 21, 64, [
        '..KKKKKKK..',
        '.KTTTTTTTK.',
        'KTTtCCtTTTK',
        '.KtttttttK.',
        '..KKKKKKK..',
    ])

    # F4: Standing at full exact HERO height (0 shrink!), happy '^ ^' eyes & clean single waving right arm!
    f4 = HERO.copy()
    fp4 = f4.load()
    # Happy '^ ^' squint eyes at HERO's exact eye coords (left x=48..50, right x=66..68, y=40..43)
    for cx in (48, 66):
        for yy in range(40, 44):
            for xx in range(cx - 1, cx + 3):
                if 0 <= xx < 96:
                    fp4[xx, yy] = col('skin_base')
        fp4[cx - 1, 42] = col('outline_green_dark')
        fp4[cx, 41] = col('outline_green_dark')
        fp4[cx + 1, 41] = col('outline_green_dark')
        fp4[cx + 2, 42] = col('outline_green_dark')
    # Erase hanging right arm cleanly (x=71..77, y=58..77) so frog has ONE right arm (waving)!
    for y in range(59, 77):
        for x in range(72, 78):
            fp4[x, y] = TRANSPARENT
    # Close smooth right torso curve along x=70..72
    stamp(f4, 69, 60, [
        'gmo__',
        'gmo__',
        'gmo__',
        'gmo__',
        'gmo__',
        'gmo__',
        'mso__',
        'mso__',
        'mso__',
        'mso__',
        'so___',
        'so___',
        'o____',
    ])
    # Single cheerful raised right waving paw attached smoothly at shoulder + golden sparkle!
    stamp(f4, 69, 48, [
        '....oggo.',
        '...ogGGgo',
        '..oggggmo',
        '.ogggggmo',
        'ogggggmo.',
        'gggggmo..',
        'mmmmmo...',
        'ommoo....',
    ])
    stamp(f4, 77, 42, [
        '..Y..',
        '.YWY.',
        '..Y..',
    ])

    # F5: Exact hero_34 standing idle -> 100% seamless handoff to idle_breathe!
    f5 = HERO.copy()

    return [f0, f1, f2, f3, f4, f5]


def build_row_doze() -> list[Image.Image]:
    """Row 6: type_doze (4 frames, 2 fps, loop) — sleepy nod-off behind the typewriter when idle >= 90s."""
    f0 = compose_typing_pose(left_dy=1, right_dy=1, body_dy=1, expr='half')
    f1 = compose_typing_pose(left_dy=2, right_dy=2, body_dy=2, cap_dy=1, expr='closed')
    f2 = compose_typing_pose(left_dy=2, right_dy=2, body_dy=2, cap_dy=1, expr='closed')
    # Tiny crisp pixel 'z' floating up-right from glasses
    stamp(f2, 57, 36, [
        'KKKK',
        'KZZK',
        '.KZK',
        'KZZK',
        'KKKK',
    ])
    f3 = compose_typing_pose(left_dy=1, right_dy=1, body_dy=1, cap_dy=0, expr='closed')
    stamp(f3, 60, 31, [
        'KKKKK',
        'KZZZK',
        '..KZK',
        '.KZK.',
        'KZZZK',
        'KKKKK',
    ])
    return [f0, f1, f2, f3]


def render_gif(frames: list[Image.Image], fps: float, out_path: Path, scale: int = 4) -> None:
    bg = (250, 245, 234, 255)
    rendered = []
    for fr in frames:
        c = Image.new('RGBA', fr.size, bg)
        c.alpha_composite(fr)
        rendered.append(c.resize((fr.width * scale, fr.height * scale), Image.NEAREST).convert('P'))
    rendered[0].save(
        out_path,
        save_all=True,
        append_images=rendered[1:],
        duration=int(1000 / fps),
        loop=0,
    )


def main() -> None:
    ap = argparse.ArgumentParser(description='Build Paperboy Frog typing sprite sheet.')
    ap.add_argument(
        '--preview-dir',
        type=Path,
        default=None,
        help='Optional directory to also export 2x/3x review strips and animated GIF previews.',
    )
    args = ap.parse_args()

    rows = [
        ('type_enter', build_row_enter(), 5),
        ('type_ready', build_row_ready(), 3),
        ('type_tap', build_row_tap(), 8),
        ('type_burst', build_row_burst(), 10),
        ('type_return', build_row_return(), 8),
        ('type_exit', build_row_exit(), 6),
        ('type_doze', build_row_doze(), 2),
    ]

    # 1. Save master hero_typing.png (Row 1 Frame 0)
    hero_typing = rows[1][1][0]
    hero_typing.save(SPRITE_DIR / 'base_frames/hero_typing.png')

    # 2. Compose full 576 x 672 sprite sheet
    sheet = Image.new('RGBA', (96 * 6, 96 * len(rows)), TRANSPARENT)
    for r, (_name, frames, _fps) in enumerate(rows):
        for c, fr in enumerate(frames):
            sheet.alpha_composite(fr, (c * 96, r * 96))
    sheet_path = SPRITE_DIR / 'frog_typing.png'
    sheet.save(sheet_path)

    # 3. Optional review strips & GIF previews
    if args.preview_dir:
        out_dir = args.preview_dir
        out_dir.mkdir(parents=True, exist_ok=True)
        bg = (250, 245, 234, 255)
        contact = Image.new('RGBA', sheet.size, bg)
        contact.alpha_composite(sheet)
        contact.resize((sheet.width * 2, sheet.height * 2), Image.NEAREST).save(
            out_dir / 'review_frog_typing_sheet.png'
        )
        render_gif(rows[0][1] + rows[1][1][:2], 5, out_dir / 'preview_type_enter.gif', scale=4)
        render_gif(rows[1][1][:1] + rows[5][1] + [HERO], 6, out_dir / 'preview_type_exit.gif', scale=4)
        tap = rows[2][1]
        full_story = (
            [HERO, HERO]
            + rows[0][1]
            + [tap[0], tap[1], tap[2], tap[1], tap[2], tap[3], tap[1], tap[2]]
            + rows[3][1]
            + rows[4][1]
            + rows[5][1]
            + [HERO, HERO]
        )
        render_gif(full_story, 6, out_dir / 'preview_typing_full_cycle.gif', scale=4)

    print(f'wrote {sheet_path} ({sheet.size}) and base_frames/hero_typing.png')


if __name__ == '__main__':
    main()
