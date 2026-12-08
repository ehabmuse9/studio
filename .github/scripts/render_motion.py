"""Motion-graphics renderer: a scene spec in, an MP4 out.

This is the layer the stills pipeline does not have. A scene is a list of elements
with their own timing; each element animates independently and the whole thing is
composited frame by frame, so text can land on the exact word, a shape can draw
itself, particles can drift, and a camera move applies to the finished frame.

Everything is driven by the spec, so a new video is new data, not new code.

    python3 render_motion.py --spec scene.json --audio beat.m4a --out proof.mp4

Spec (JSON):
  size        [w, h]
  fps         frames per second
  duration    seconds
  palette     name -> hex
  bg          {kind: "field", gradient: [top, bottom], grid: hex|null}
  camera      {push: 0.04}          slow push over the whole scene
  elements    list, each with a type:
    particles {count, glyphs, color, speed, alpha, size}
    text      {words:[{w,t}], x, y, align:"right"|"center", size, color, accent:[..],
               accent_color, line_h, max_w, in:{kind,dur}, out:{kind,at,dur}, shadow}
    rule      {x1,y1,x2,y2, color, at, dur, width}
    chip      {text, x, y, size, color, bg, dot, counter:[..]}
"""
import argparse
import json
import math
import os
import random
import subprocess
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

FONT_DIR = "/usr/share/fonts/truetype/noto"
FONT_BOLD = os.path.join(FONT_DIR, "NotoSansArabic-Bold.ttf")
FONT_BLACK = os.path.join(FONT_DIR, "NotoSansArabic-Black.ttf")
FONT_UI = os.path.join(FONT_DIR, "NotoSansArabic-SemiBold.ttf")

_font_cache = {}


def font(path, size):
    key = (path, int(size))
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(path, int(size))
    return _font_cache[key]


def hexrgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def ease_out(t):
    t = max(0.0, min(1.0, t))
    return 1 - (1 - t) ** 3


def ease_in_out(t):
    t = max(0.0, min(1.0, t))
    return 3 * t * t - 2 * t * t * t


def text_size(draw, s, f):
    b = draw.textbbox((0, 0), s, font=f, direction="rtl")
    return b[2] - b[0], b[3] - b[1], b


class Word:
    __slots__ = ("w", "t", "x", "y", "size", "color", "accent")

    def __init__(self, w, t, x, y, size, color, accent):
        self.w, self.t, self.x, self.y = w, t, x, y
        self.size, self.color, self.accent = size, color, accent


def layout_block(el, draw, W):
    """Lay a text block out right-to-left, one line per phrase, wrapping on max_w."""
    size = el.get("size", 96)
    max_w = el.get("max_w", W - 200)
    line_h = el.get("line_h", size * 1.55)
    accent = set(el.get("accent") or [])
    words = []
    x_right = W - el.get("x", 90)
    y = el.get("y", 700)
    cx = x_right
    for item in el["words"]:
        if item["w"] == "|":
            y += line_h
            cx = x_right
            continue
        f = font(el.get("font", FONT_BOLD), size)
        tw, th, bb = text_size(draw, item["w"], f)
        if cx - tw < W - max_w - el.get("x", 90) and cx != x_right:
            y += line_h
            cx = x_right
        x = cx - tw
        words.append(Word(item["w"], item["t"], x, y, size,
                          el.get("accent_color") if item["w"] in accent else el.get("color"),
                          item["w"] in accent))
        cx = x - el.get("gap", 22)
    return words


class Scene:
    def __init__(self, spec):
        self.spec = spec
        self.W, self.H = spec["size"]
        self.fps = spec.get("fps", 30)
        self.duration = float(spec["duration"])
        self.pal = {k: hexrgb(v) for k, v in spec["palette"].items()}
        self.bg = self._bg()
        self.vignette = self._vignette()
        self.grain = self._grain()
        self.camera = spec.get("camera") or {}
        self.finish = spec.get("finish") or {}
        self._gtile = None
        self.elements = []
        probe = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
        for el in spec.get("elements", []):
            e = dict(el)
            if e["type"] == "text":
                e["_words"] = layout_block(e, probe, self.W)
            if e["type"] == "particles":
                e["_p"] = self._particles(e)
            self.elements.append(e)

    # ---------------------------------------------------------------- backdrops
    def _bg(self):
        b = self.spec.get("bg") or {}
        top = hexrgb(b.get("gradient", ["#0b1020", "#05070d"])[0])
        bot = hexrgb(b.get("gradient", ["#0b1020", "#05070d"])[1])
        img = Image.new("RGB", (self.W, self.H))
        d = ImageDraw.Draw(img)
        for y in range(self.H):
            t = y / max(1, self.H - 1)
            c = tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3))
            d.line([(0, y), (self.W, y)], fill=c)
        grid = b.get("grid")
        if grid:
            g = hexrgb(grid)
            for x in range(0, self.W, 90):
                d.line([(x, 0), (x, self.H)], fill=g)
            for y in range(0, self.H, 90):
                d.line([(0, y), (self.W, y)], fill=g)
        return img.convert("RGBA")

    def _vignette(self):
        v = Image.new("L", (self.W, self.H), 0)
        d = ImageDraw.Draw(v)
        d.ellipse([-self.W * 0.35, -self.H * 0.2, self.W * 1.35, self.H * 1.2], fill=255)
        v = v.filter(ImageFilter.GaussianBlur(180))
        out = Image.new("RGBA", (self.W, self.H), (0, 0, 0, 255))
        out.putalpha(v.point(lambda p: 255 - int(p * 0.55)))
        return out

    def _grain(self):
        rnd = random.Random(7)
        n = Image.new("L", (256, 256))
        n.putdata([rnd.randint(110, 145) for _ in range(256 * 256)])
        return n.convert("RGBA")

    def _particles(self, el):
        rnd = random.Random(el.get("seed", 11))
        out = []
        for _ in range(int(el.get("count", 40))):
            out.append({
                "x": rnd.uniform(0, self.W), "y": rnd.uniform(0, self.H),
                "v": rnd.uniform(el.get("speed", 18), el.get("speed", 18) * 2.6),
                "s": rnd.uniform(el.get("size", 26), el.get("size", 26) * 1.8),
                "g": rnd.choice(el.get("glyphs") or ["ا", "ل", "م", "ن", "ه"]),
                "a": rnd.uniform(el.get("alpha", 0.10), el.get("alpha", 0.10) * 2.2),
                "rot": rnd.uniform(-12, 12),
            })
        return out

    # ---------------------------------------------------------------- elements
    def draw_particles(self, layer, el, t):
        d = ImageDraw.Draw(layer)
        col = self.pal[el.get("color", "cream")]
        for p in el["_p"]:
            y = (p["y"] + p["v"] * t) % (self.H + 200) - 100
            a = int(255 * p["a"] * el.get("fade", 1.0))
            f = font(FONT_BOLD, p["s"])
            d.text((p["x"], y), p["g"], font=f, fill=col + (a,), direction="rtl")

    def draw_text(self, layer, el, t):
        d = ImageDraw.Draw(layer)
        in_kind = (el.get("in") or {}).get("kind", "pop")
        in_dur = (el.get("in") or {}).get("dur", 0.22)
        out = el.get("out") or {}
        out_at = out.get("at")
        out_dur = out.get("dur", 0.5)
        base_col = self.pal[el.get("color", "cream")]
        accent_col = self.pal[el.get("accent_color", "accent")]
        shadow = el.get("shadow", True)
        for wd in el["_words"]:
            if wd.w == "|" or t < wd.t:
                continue
            age = t - wd.t
            alpha = 1.0
            dy = 0.0
            scale = 1.0
            if in_kind == "pop":
                k = ease_out(age / in_dur)
                scale = 0.86 + 0.14 * k
                alpha = k
                dy = (1 - k) * 26
            elif in_kind == "rise":
                k = ease_out(age / in_dur)
                alpha = k
                dy = (1 - k) * 60
            else:
                alpha = min(1.0, age / max(0.01, in_dur))
            if out_at is not None and t >= out_at:
                k = ease_in_out((t - out_at) / out_dur)
                if out.get("kind") == "fall":
                    dy += k * 260
                    alpha *= (1 - k)
                elif out.get("kind") == "vanish":
                    alpha *= (1 - k)
                elif out.get("kind") == "shrink":
                    scale *= (1 - 0.9 * k)
                    alpha *= (1 - k)
            if alpha <= 0.01:
                continue
            col = accent_col if wd.accent else base_col
            size = wd.size * scale
            f = font(el.get("font", FONT_BOLD), size)
            x, y = wd.x, wd.y + dy
            if shadow:
                d.text((x + 3, y + 5), wd.w, font=f, fill=(0, 0, 0, int(200 * alpha)),
                       direction="rtl")
            d.text((x, y), wd.w, font=f, fill=col + (int(255 * alpha),), direction="rtl")

    def draw_panel(self, layer, el, t):
        at = el.get("at", 0.0)
        if t < at:
            return
        k = ease_out((t - at) / max(0.01, el.get("in_dur", 0.5)))
        out = el.get("out") or {}
        if out.get("at") is not None and t >= out["at"]:
            k *= 1.0 - ease_in_out((t - out["at"]) / max(0.01, out.get("dur", 0.5)))
        if k <= 0.01:
            return
        d = ImageDraw.Draw(layer)
        col = self.pal[el.get("color", "panel")]
        a = int(255 * el.get("alpha", 0.6) * k)
        x, y = el.get("x", 60), el.get("y", 600)
        w, h = el.get("w", self.W - 120), el.get("h", 500)
        d.rounded_rectangle([x, y, x + w, y + h], radius=el.get("radius", 28), fill=col + (a,))

    def draw_shape(self, layer, el, t):
        at = el.get("at", 0.0)
        if t < at:
            return
        k = ease_out((t - at) / max(0.01, el.get("in_dur", 0.6)))
        o = el.get("out") or {}
        if o.get("at") is not None and t >= o["at"]:
            k *= 1.0 - ease_in_out((t - o["at"]) / max(0.01, o.get("dur", 0.5)))
        if k <= 0.01:
            return
        d = ImageDraw.Draw(layer)
        for pr in el.get("prims", []):
            a = int(255 * float(pr.get("alpha", el.get("alpha", 1.0))) * k)
            fill = self.pal[pr["fill"]] + (a,) if pr.get("fill") else None
            stroke = self.pal[pr["stroke"]] + (a,) if pr.get("stroke") else None
            w = int(pr.get("width", 3))
            kind = pr.get("kind")
            if kind == "polygon":
                pts = [tuple(pt) for pt in pr["points"]]
                d.polygon(pts, fill=fill)
                if stroke:
                    d.line(pts + [pts[0]], fill=stroke, width=w, joint="curve")
            elif kind == "ellipse":
                d.ellipse(pr["box"], fill=fill, outline=stroke, width=w)
            elif kind == "line":
                d.line([tuple(pr["p1"]), tuple(pr["p2"])], fill=stroke or fill, width=w)
            elif kind == "arc":
                d.arc(pr["box"], pr.get("start", 0), pr.get("end", 360), fill=stroke or fill, width=w)

    def draw_rule(self, layer, el, t):
        at = el.get("at", 0.0)
        if t < at:
            return
        k = ease_out((t - at) / max(0.01, el.get("dur", 0.6)))
        d = ImageDraw.Draw(layer)
        col = self.pal[el.get("color", "accent")]
        x1, y1 = el["x1"], el["y1"]
        x2, y2 = el["x1"] + (el["x2"] - el["x1"]) * k, el["y1"] + (el["y2"] - el["y1"]) * k
        d.line([(x1, y1), (x2, y2)], fill=col + (int(255 * (el.get("alpha", 1.0))),),
               width=el.get("width", 6))

    def draw_chip(self, layer, el, t):
        at = el.get("at", 0.0)
        if t < at:
            return
        k = ease_out((t - at) / 0.4)
        d = ImageDraw.Draw(layer)
        txt = el["text"]
        counter = el.get("counter")
        if counter:
            n = sum(1 for c in counter if t >= c)
            txt = el.get("format", "%s").replace("{n}", str(n))
        size = el.get("size", 34)
        f = font(FONT_UI, size)
        tw, th, bb = text_size(d, txt, f)
        pad = 22
        dotw = 26 if el.get("dot") else 0
        box_w = tw + pad * 2 + dotw
        x = self.W - el.get("x", 70) - box_w
        y = el.get("y", 90)
        box = [x, y, x + box_w, y + th + pad * 1.7]
        bg = self.pal[el.get("bg", "panel")]
        d.rounded_rectangle(box, radius=14, fill=bg + (int(215 * k),))
        ty = y + (box[3] - y - th) / 2 - 4
        if el.get("dot"):
            dk = 0.5 + 0.5 * math.sin(t * 3.2)
            cy = y + (box[3] - y) / 2
            d.ellipse([x + pad - 6, cy - 6, x + pad + 6, cy + 6],
                      fill=self.pal[el.get("dot_color", "accent")] + (int(255 * dk * k),))
            tx = x + box_w - pad - tw
        else:
            tx = x + box_w - pad - tw
        d.text((tx, ty), txt, font=f,
               fill=self.pal[el.get("color", "cream")] + (int(255 * k),), direction="rtl")

    def draw_progress(self, layer, el, t):
        """A track that fills across the whole piece: the piece's own clock."""
        d = ImageDraw.Draw(layer)
        x1, x2, y = el["x1"], el["x2"], el["y1"]
        w = int(el.get("width", 4))
        col = self.pal[el.get("color", "accent")]
        d.line([(x1, y), (x2, y)], fill=col + (int(255 * el.get("dim_alpha", 0.16)),), width=w)
        k = max(0.0, min(1.0, t / max(0.01, self.duration)))
        xe = x2 - (x2 - x1) * k
        d.line([(x2, y), (xe, y)], fill=col + (int(255 * el.get("alpha", 0.85)),), width=w)
        r = el.get("head", 7)
        if k > 0:
            d.ellipse([xe - r, y - r, xe + r, y + r], fill=col + (int(255 * el.get("alpha", 0.85)),))

    def draw_timecode(self, layer, el, t):
        d = ImageDraw.Draw(layer)
        size = el.get("size", 28)
        f = font(FONT_UI, size)
        mm = int(t) // 60
        ss = int(t) % 60
        ff = int(round((t - int(t)) * self.fps))
        col = self.pal[el.get("color", "cream")]
        a = int(255 * el.get("alpha", 0.8))
        x, y = el.get("x", 70), el.get("y", 90)
        d.text((x, y), "%02d:%02d:%02d" % (mm, ss, ff), font=f, fill=col + (a,))
        if el.get("label"):
            fl = font(FONT_UI, el.get("label_size", 22))
            d.text((x, y + size * 1.7), el["label"], font=fl,
                   fill=col + (int(a * 0.6),), direction="rtl")

    def draw_section(self, layer, el, t):
        cur = None
        for m in el.get("marks") or []:
            if t >= m["t"]:
                cur = m
        if not cur:
            return
        d = ImageDraw.Draw(layer)
        size = el.get("size", 28)
        f = font(FONT_UI, size)
        tw, th, bb = text_size(d, cur["text"], f)
        pad = 18
        box_w = tw + pad * 2 + (18 if el.get("dot") else 0)
        x = self.W - el.get("x", 70) - box_w
        y = el.get("y", 90)
        k = ease_out(min(1.0, (t - cur["t"]) / 0.26))
        bg = self.pal[el.get("bg", "panel")]
        d.rounded_rectangle([x, y, x + box_w, y + th + pad * 1.7], radius=12,
                            fill=bg + (int(210 * k),))
        if el.get("dot"):
            cy = y + (th + pad * 1.7) / 2
            d.ellipse([x + pad - 5, cy - 5, x + pad + 5, cy + 5],
                      fill=self.pal[el.get("dot_color", "accent")] + (int(255 * k),))
        d.text((x + box_w - pad - tw, y + (th + pad * 1.7 - th) / 2 - 3), cur["text"], font=f,
               fill=self.pal[el.get("color", "cream")] + (int(255 * k),), direction="rtl")

    def _wrap(self, text, f, d, max_w):
        out, cur = [], ""
        for wd in text.split():
            trial = (cur + " " + wd).strip()
            tw, th, bb = text_size(d, trial, f)
            if cur and tw > max_w:
                out.append(cur)
                cur = wd
            else:
                cur = trial
        if cur:
            out.append(cur)
        return out

    def draw_card(self, layer, el, t):
        """A structural card: kicker, title, optional bars. Its own beat, not a caption."""
        at = el.get("at", 0.0)
        if t < at:
            return
        kin = ease_out((t - at) / max(0.01, el.get("in_dur", 0.4)))
        k = kin
        o = el.get("out") or {}
        if o.get("at") is not None and t >= o["at"]:
            k *= 1.0 - ease_in_out((t - o["at"]) / max(0.01, o.get("dur", 0.3)))
        if k <= 0.01:
            return
        d = ImageDraw.Draw(layer)
        x = el.get("x", 70)
        y = el.get("y", 520) + (1 - kin) * 26
        w, h = el.get("w", self.W - 140), el.get("h", 700)
        bg = self.pal[el.get("bg", "panel")]
        a = int(255 * el.get("alpha", 0.94) * k)
        d.rounded_rectangle([x, y, x + w, y + h], radius=el.get("radius", 34), fill=bg + (a,))
        sw = int(w * kin)
        d.rectangle([x, y, x + sw, y + el.get("strip", 8)],
                    fill=self.pal[el.get("strip_color", "accent")] + (int(255 * k),))
        pad = el.get("pad", 44)
        cy = y + pad + el.get("strip", 8)
        if el.get("kicker"):
            ks = el.get("kicker_size", 30)
            fk = font(FONT_UI, ks)
            kw, kh, kb = text_size(d, el["kicker"], fk)
            d.text((x + w - pad - kw, cy), el["kicker"], font=fk,
                   fill=self.pal[el.get("kicker_color", "accent")] + (int(255 * k),), direction="rtl")
            cy += ks * 2.0
        if el.get("title"):
            ts = el.get("title_size", 96)
            ft = font(el.get("font", FONT_BOLD), ts)
            for ln in self._wrap(el["title"], ft, d, w - pad * 2):
                lw2, lh2, lb2 = text_size(d, ln, ft)
                d.text((x + w - pad - lw2, cy), ln, font=ft,
                       fill=self.pal[el.get("title_color", "cream")] + (int(255 * k),), direction="rtl")
                cy += ts * el.get("title_lh", 1.45)
        if el.get("note"):
            ns = el.get("note_size", 28)
            fn = font(FONT_UI, ns)
            nw, nh, nb = text_size(d, el["note"], fn)
            d.text((x + w - pad - nw, y + h - pad - ns * 1.2), el["note"], font=fn,
                   fill=self.pal[el.get("note_color", "dim")] + (int(255 * k),), direction="rtl")
        bars = el.get("bars") or []
        if bars:
            bw = w - pad * 2
            bh = el.get("bar_h", 58)
            gap = el.get("bar_gap", 26)
            bsz = el.get("bar_size", 32)
            fb = font(FONT_UI, bsz)
            by = y + h - pad - (len(bars) * (bh + gap))
            for i, b in enumerate(bars):
                kk = ease_out(min(1.0, max(0.0, (t - at - 0.16 - i * 0.13) / 0.45)))
                lab = "%s  %d" % (b["label"], round(float(b["value"]) * 100))
                lw, lh, lb = text_size(d, lab, fb)
                fill_w = max(int(bw * float(b["value"]) * kk), lw + 40 if kk > 0.05 else 0)
                d.rounded_rectangle([x + pad, by, x + pad + bw, by + bh], radius=bh // 2,
                                    fill=self.pal[el.get("track_color", "dim")] + (int(70 * k),))
                d.rounded_rectangle([x + w - pad - fill_w, by, x + w - pad, by + bh], radius=bh // 2,
                                    fill=self.pal[b.get("color", el.get("bar_color", "accent"))] + (int(240 * k),))
                d.text((x + w - pad - 22 - lw, by + (bh - bsz) / 2 - 4), lab, font=fb,
                       fill=self.pal[el.get("bar_text", "panel")] + (int(255 * kk),), direction="rtl")
                by += bh + gap

    def _finish(self, img, t):
        """Grain and a slight chromatic edge, so the frame is not flat pixels."""
        f = self.finish
        eps = float(f.get("chroma", 0.0))
        if eps > 0:
            px = max(1, int(round(eps * 640)))
            r, g, b = img.split()
            img = Image.merge("RGB", (ImageChops.offset(r, px, 0), g,
                                      ImageChops.offset(b, -px, 0)))
        g_amt = float(f.get("grain", 0.0))
        if g_amt > 0:
            if self._gtile is None:
                self._gtile = [Image.effect_noise((self.W, self.H), 42) for _ in range(3)]
            n = self._gtile[int(t * 30) % 3]
            img = Image.blend(img, Image.merge("RGB", (n, n, n)), g_amt)
        return img

    # ---------------------------------------------------------------- collisions
    def _hud_boxes(self, el, t):
        """Boxes for HUD furniture and cards, so they are held to the same guard."""
        k = el["type"]
        d = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
        if k == "progress":
            if t < el.get("at", 0.0):
                return []
            return [(el["x1"], el["y1"] - 9, el["x2"], el["y1"] + 9, "progress")]
        if k == "timecode":
            f = font(FONT_UI, el.get("size", 28))
            tw, th, bb = text_size(d, "00:00:00", f)
            x, y = el.get("x", 70), el.get("y", 90)
            extra = el.get("size", 28) * 1.7 if el.get("label") else 0
            return [(x, y, x + tw, y + th + extra, "timecode")]
        if k == "section":
            cur = None
            for m in el.get("marks") or []:
                if t >= m["t"]:
                    cur = m
            if not cur:
                return []
            f = font(FONT_UI, el.get("size", 28))
            tw, th, bb = text_size(d, cur["text"], f)
            pad = 18
            box_w = tw + pad * 2 + (18 if el.get("dot") else 0)
            x = self.W - el.get("x", 70) - box_w
            y = el.get("y", 90)
            return [(x, y, x + box_w, y + th + pad * 1.7, "section")]
        if k == "card":
            at = el.get("at", 0.0)
            if t < at:
                return []
            o = el.get("out") or {}
            if o.get("at") is not None and t >= o["at"] + o.get("dur", 0.3):
                return []
            x, y = el.get("x", 70), el.get("y", 520)
            w, h = el.get("w", self.W - 140), el.get("h", 700)
            return [(x, y, x + w, y + h, "card")]
        if k == "chip":
            f = font(FONT_UI, el.get("size", 34))
            tw, th, bb = text_size(d, el.get("format", "x").replace("{n}", "00"), f)
            pad = 22
            box_w = tw + pad * 2 + (26 if el.get("dot") else 0)
            x = self.W - el.get("x", 70) - box_w
            y = el.get("y", 90)
            return [(x, y, x + box_w, y + th + pad * 1.7, "chip")]
        return []

    def word_boxes(self, el, t):
        """Every word of a text block that is on screen at t, with its drawn box."""
        out = []
        in_kind = (el.get("in") or {}).get("kind", "pop")
        in_dur = (el.get("in") or {}).get("dur", 0.22)
        o = el.get("out") or {}
        for wd in el["_words"]:
            if wd.w == "|" or t < wd.t:
                continue
            alpha, dy, scale = 1.0, 0.0, 1.0
            if in_kind == "pop":
                k = ease_out((t - wd.t) / in_dur); scale = 0.86 + 0.14 * k; alpha = k; dy = (1 - k) * 26
            elif in_kind == "rise":
                k = ease_out((t - wd.t) / in_dur); alpha = k; dy = (1 - k) * 60
            if o.get("at") is not None and t >= o["at"]:
                k = ease_in_out((t - o["at"]) / o.get("dur", 0.5))
                if o.get("kind") == "fall":
                    dy += k * 260; alpha *= (1 - k)
                elif o.get("kind") == "vanish":
                    alpha *= (1 - k)
                elif o.get("kind") == "shrink":
                    scale *= (1 - 0.9 * k); alpha *= (1 - k)
            if alpha <= 0.12:
                continue
            size = wd.size * scale
            w = len(wd.w) * size * 0.52
            out.append((wd.x, wd.y + dy, wd.x + w, wd.y + dy + size * 1.15, wd.w))
        return out

    def _shape_boxes(self, el, t):
        at = el.get("at", 0.0)
        if t < at:
            return []
        o = el.get("out") or {}
        if o.get("at") is not None and t >= o["at"] + o.get("dur", 0.5):
            return []
        out = []
        for pr in el.get("prims", []):
            if pr.get("kind") == "polygon" and pr.get("stroke"):
                xs = [p[0] for p in pr["points"]]
                ys = [p[1] for p in pr["points"]]
                out.append((min(xs), min(ys), max(xs), max(ys), "shape"))
            elif pr.get("kind") == "ellipse":
                b = pr["box"]
                out.append((b[0], b[1], b[2], b[3], "shape"))
        return out

    def collisions(self, step=0.1, margin=6, safe=60):
        """Any two words from different text blocks drawn over each other, ever.

        A collision is a layout error, not a taste call: if an outgoing line and an
        incoming line share a slot, the frame is unreadable for that moment. The
        renderer refuses to render a scene that has one.
        """
        hits = []
        blocks = [e for e in self.elements
                  if e["type"] == "text" and e.get("group", "type") == "type"]
        t = 0.0
        while t <= self.duration:
            live = [(i, b, self.word_boxes(b, t)) for i, b in enumerate(blocks)]
            for a in range(len(live)):
                for b in range(a + 1, len(live)):
                    for wa in live[a][2]:
                        for wb in live[b][2]:
                            if (wa[0] < wb[2] - margin and wb[0] < wa[2] - margin and
                                    wa[1] < wb[3] - margin and wb[1] < wa[3] - margin):
                                hits.append({"t": round(t, 2), "a": wa[4], "b": wb[4],
                                             "box_a": [round(v) for v in wa[:4]],
                                             "box_b": [round(v) for v in wb[:4]]})
            # a drawn shape may not cross a caption, and nothing may leave the safe area
            shapes = [e for e in self.elements if e["type"] == "shape"]
            for se in shapes:
                for sb in self._shape_boxes(se, t):
                    if (sb[0] < safe or sb[2] > self.W - safe):
                        hits.append({"t": round(t, 2), "a": "shape", "b": "safe margin",
                                     "box_a": [round(v) for v in sb[:4]], "box_b": [0, 0, 0, 0]})
                    for _, b, boxes in live:
                        for wb in boxes:
                            if (sb[0] < wb[2] - margin and wb[0] < sb[2] - margin and
                                    sb[1] < wb[3] - margin and wb[1] < sb[3] - margin):
                                hits.append({"t": round(t, 2), "a": "shape", "b": wb[4],
                                             "box_a": [round(v) for v in sb[:4]],
                                             "box_b": [round(v) for v in wb[:4]]})
            # HUD furniture and cards may not cross a caption, nor leave the safe area
            for he in self.elements:
                for hb in self._hud_boxes(he, t):
                    if (hb[0] < safe or hb[2] > self.W - safe or
                            hb[1] < safe or hb[3] > self.H - safe):
                        hits.append({"t": round(t, 2), "a": hb[4], "b": "safe margin",
                                     "box_a": [round(v) for v in hb[:4]], "box_b": [0, 0, 0, 0]})
                    for _, b, boxes in live:
                        for wb in boxes:
                            if (hb[0] < wb[2] - margin and wb[0] < hb[2] - margin and
                                    hb[1] < wb[3] - margin and wb[1] < hb[3] - margin):
                                hits.append({"t": round(t, 2), "a": hb[4], "b": wb[4],
                                             "box_a": [round(v) for v in hb[:4]],
                                             "box_b": [round(v) for v in wb[:4]]})
            t += step
        # keep one hit per (time, pair) so the report stays readable
        seen, uniq = set(), []
        for h in hits:
            key = (h["t"], tuple(sorted((h["a"], h["b"]))))
            if key not in seen:
                seen.add(key); uniq.append(h)
        return uniq

    # ---------------------------------------------------------------- frame
    def frame(self, t):
        img = self.bg.copy()
        for el in self.elements:
            kind = el["type"]
            if kind == "particles":
                self.draw_particles(img, el, t)
            elif kind == "text":
                self.draw_text(img, el, t)
            elif kind == "rule":
                self.draw_rule(img, el, t)
            elif kind == "panel":
                self.draw_panel(img, el, t)
            elif kind == "shape":
                self.draw_shape(img, el, t)
            elif kind == "chip":
                self.draw_chip(img, el, t)
            elif kind == "progress":
                self.draw_progress(img, el, t)
            elif kind == "timecode":
                self.draw_timecode(img, el, t)
            elif kind == "section":
                self.draw_section(img, el, t)
            elif kind == "card":
                self.draw_card(img, el, t)
        img = Image.alpha_composite(img, self.vignette)
        push = float(self.camera.get("push", 0.0))
        if push > 0:
            k = ease_in_out(t / max(0.01, self.duration))
            z = 1.0 + push * k
            w, h = int(self.W * z), int(self.H * z)
            img = img.resize((w, h), Image.BILINEAR).crop(
                ((w - self.W) // 2, (h - self.H) // 2,
                 (w - self.W) // 2 + self.W, (h - self.H) // 2 + self.H))
        return self._finish(img.convert("RGB"), t)

    def render(self, out_path, audio=None, allow_overlap=False, start=0.0, end=None):
        bad = self.collisions()
        if bad and not allow_overlap:
            lines = ["t=%.2fs %s over %s" % (h["t"], h["a"], h["b"]) for h in bad[:12]]
            raise SystemExit("layout refused: %d text collisions, first ones: %s"
                             % (len(bad), " | ".join(lines)))
        total = int(round(self.duration * self.fps))
        i0 = int(round(start * self.fps))
        i1 = total if end is None else int(round(end * self.fps))
        n = max(1, i1 - i0)
        cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
               "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "%dx%d" % (self.W, self.H),
               "-r", str(self.fps), "-i", "-"]
        if audio:
            cmd += ["-i", audio]
        cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p"]
        if audio:
            cmd += ["-c:a", "aac", "-b:a", "192k", "-shortest"]
        cmd += ["-movflags", "+faststart", out_path]
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        for i in range(i0, i1):
            if (i - i0) % 120 == 0:
                print("frame %d/%d" % (i - i0, n), flush=True)
            p.stdin.write(self.frame(i / self.fps).tobytes())
        p.stdin.close()
        if p.wait() != 0:
            raise SystemExit("ffmpeg failed")
        return out_path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--spec", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--audio", default="")
    ap.add_argument("--stills", default="", help="also write PNG frames at these times, comma separated")
    ap.add_argument("--check", action="store_true", help="report text collisions and stop")
    ap.add_argument("--allow-overlap", action="store_true")
    ap.add_argument("--start", type=float, default=0.0)
    ap.add_argument("--end", type=float, default=None)
    a = ap.parse_args()
    spec = json.load(open(a.spec, encoding="utf-8"))
    sc = Scene(spec)
    if a.check:
        bad = sc.collisions()
        for h in bad[:40]:
            print(json.dumps(h, ensure_ascii=False))
        print("%d collisions" % len(bad))
        return 0 if not bad else 1
    if a.stills:
        for s in [float(x) for x in a.stills.split(",") if x.strip()]:
            sc.frame(s).save(os.path.join(os.path.dirname(a.out), "still_%05.2f.png" % s))
    sc.render(a.out, a.audio or None, a.allow_overlap, a.start, a.end)
    print("wrote %s %.2fs %dx%d" % (a.out, sc.duration, sc.W, sc.H))


if __name__ == "__main__":
    main()
