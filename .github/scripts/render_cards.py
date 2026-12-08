#!/usr/bin/env python3
"""Render typographic cards for the edit plan as 1080x1920 PNGs.

Cards are the lines whose intent is typography, not photography: a comparison,
a label, a word arriving on screen. Arabic shaping is done by Pillow through
libraqm (direction="rtl", language="ar"), so no reshaping library is needed.

Usage:
  render_cards.py --spec cards.json --out /tmp/cards

Spec:
{
  "cards": [
    {"line": 9, "title": "الكلمة اللي قريتها عشر مرات", "accent": "الكلمة",
     "arrive_on": "الكلمة", "hold": 2.4},
    {"line": 15, "columns": ["المعرفة", "السحب من الدماغ"], "kicker": "الفرق"}
  ]
}

Output: <out>/card_l<NN>.png and <out>/cards.json with what was rendered,
the fitted font size, and the word a card arrives on.
"""
import argparse
import json
import os

from PIL import Image, ImageDraw, ImageFont, features

W, H = 1080, 1920
BG = (0x12, 0x10, 0x0E)
BONE = (0xEF, 0xE6, 0xD6)
OCHRE = (0xD9, 0xC3, 0xA5)
ACCENT = (0xB4, 0x53, 0x1F)
MARGIN = 100
FONT_DIRS = [
    os.path.expanduser("~/.fonts"),
    "/usr/share/fonts/truetype/noto",
    "/usr/share/fonts/opentype/noto",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "assets", "fonts"),
]


def _font(names):
    """First available font from a list of candidate file names.

    The worker installs fonts-noto-core, which does not carry every weight, so
    each role asks for the heaviest it can get and says which names it tried
    when none of them exist rather than rendering Latin boxes.
    """
    if isinstance(names, str):
        names = [names]
    for name in names:
        for d in FONT_DIRS:
            p = os.path.normpath(os.path.join(d, name))
            if os.path.exists(p):
                return p
    raise SystemExit("font missing: %s (looked in %s)"
                     % (" / ".join(names), ", ".join(FONT_DIRS)))


FONT_BLACK = _font(["NotoSansArabic-Black.ttf", "NotoSansArabic-ExtraBold.ttf",
                    "NotoSansArabic-Bold.ttf", "NotoSansArabic-SemiBold.ttf",
                    "NotoSansArabic-Regular.ttf"])
FONT_BOLD = _font(["NotoSansArabic-Bold.ttf", "NotoSansArabic-SemiBold.ttf",
                   "NotoSansArabic-Medium.ttf", "NotoSansArabic-Regular.ttf"])
FONT_MED = _font(["NotoSansArabic-Medium.ttf", "NotoSansArabic-Regular.ttf",
                  "NotoSansArabic-Bold.ttf"])


def fit_font(path, text, max_width, start, floor=54):
    """Largest size that keeps `text` inside max_width on one line."""
    size = start
    while size > floor:
        f = ImageFont.truetype(path, size)
        if f.getlength(text) <= max_width:
            return f, size
        size -= 4
    return ImageFont.truetype(path, floor), floor


def wrap(words, font, max_width):
    lines, cur = [], []
    for w in words:
        trial = " ".join(cur + [w])
        if font.getlength(trial) <= max_width or not cur:
            cur.append(w)
        else:
            lines.append(cur)
            cur = [w]
    if cur:
        lines.append(cur)
    return lines


def draw_block(img, text, top, size, path, fill=BONE, max_lines=4, accent=None):
    """Draw a wrapped paragraph right-to-left, one word at a time.

    Drawing per word is what lets the accent word carry burnt orange without a
    box around it: the highlight is the type, not a frame on top of it.
    """
    d = ImageDraw.Draw(img)
    max_width = W - 2 * MARGIN
    font = ImageFont.truetype(path, size)
    words = text.split()
    while size > 54:
        font = ImageFont.truetype(path, size)
        lines = wrap(words, font, max_width)
        if len(lines) <= max_lines:
            break
        size -= 6
    lines = wrap(words, font, max_width)
    line_h = int(size * 1.45)
    space = font.getlength(" ")
    y = top
    for ln in lines:
        line_w = sum(font.getlength(w) for w in ln) + space * max(0, len(ln) - 1)
        # A short single line centred reads as a statement; a paragraph stays
        # flush right against the margin like the rest of the type system.
        x = (W + line_w) / 2.0 if (len(lines) == 1 and line_w < (W - 2 * MARGIN) * 0.62) else W - MARGIN
        for w in ln:
            col = ACCENT if (accent and w == accent) else fill
            d.text((x, y), w, font=font, fill=col, anchor="ra",
                   direction="rtl", language="ar")
            x -= font.getlength(w) + space
        y += line_h
    return y, size


def render_one(card, out_dir):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    n = int(card["line"])
    y = 560

    if card.get("kicker"):
        kf, ks = fit_font(FONT_MED, card["kicker"], W - 2 * MARGIN, 56)
        d.text((W - MARGIN, y), card["kicker"], font=kf, fill=OCHRE, anchor="ra",
               direction="rtl", language="ar")
        y += int(ks * 2.0)

    size = 0
    if card.get("title"):
        # A single word is a statement on its own: give it the frame.
        size = 220 if len(card["title"].split()) == 1 else 128
        y, size = draw_block(img, card["title"], y, size, FONT_BLACK,
                             accent=card.get("accent"))
    elif card.get("stack"):
        items = card["stack"]
        sizes = [104, 92, 80]
        yy = y
        for i, item in enumerate(items):
            sz = sizes[i] if i < len(sizes) else sizes[-1]
            fill = OCHRE if i == len(items) - 1 else BONE
            yy, used = draw_block(img, item, yy, sz, FONT_BOLD, fill=fill,
                                  max_lines=2, accent=card.get("accent"))
            yy += int(sz * 0.55)
        size = used

    elif card.get("columns"):
        cols = card["columns"]
        cf, cs = 84, None
        for i, c in enumerate(cols):
            cf, cs = fit_font(FONT_BOLD, c, W - 2 * MARGIN, 96, floor=64)
            yy = y + i * int(cs * 2.6)
            d.text((W - MARGIN, yy), c, font=cf, fill=(BONE if i == 0 else OCHRE),
                   anchor="ra", direction="rtl", language="ar")
            if i == 0:
                d.rectangle([MARGIN, yy + int(cs * 1.9), W - MARGIN, yy + int(cs * 1.9) + 4],
                            fill=ACCENT)
        size = cs

    path = os.path.join(out_dir, "card_l%02d.png" % n)
    img.save(path)
    rec = {"line": n, "file": path, "font_size": size,
           "arrive_on": card.get("arrive_on"), "hold": card.get("hold"),
           "motion": card.get("motion"), "accent": card.get("accent"),
           "text": card.get("title") or " / ".join(card.get("columns") or [])
                   or " / ".join(card.get("stack") or [])}
    return rec


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--spec", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    if not features.check("raqm"):
        raise SystemExit("Pillow has no libraqm: Arabic will not shape. Install libraqm.")
    os.makedirs(a.out, exist_ok=True)
    spec = json.load(open(a.spec, encoding="utf-8"))
    cards = spec.get("cards") or []
    if not cards:
        raise SystemExit("spec has no cards")
    done = [render_one(c, a.out) for c in cards]
    with open(os.path.join(a.out, "cards.json"), "w", encoding="utf-8") as f:
        json.dump({"cards": done}, f, ensure_ascii=False, indent=2)
    for r in done:
        print("card line %(line)s -> %(file)s size %(font_size)s" % r)


if __name__ == "__main__":
    main()
