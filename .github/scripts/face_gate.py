"""The face gate: his face may only appear when the head is big enough to read as him.

At 4-8% of frame height a likeness stops holding. The face is too few pixels to
carry the features, so a wide shot of him reads as a stranger. That was the note
twice: "the face is not him", then "most images are not him". So every still that
carries his face is measured before it reaches the timeline, and a wide shot is
refused rather than shipped.

Used two ways:
  - imported by worker.py, which measures each still at assemble time
  - run by hand to see the numbers for a set of images

    python3 face_gate.py --image shot.png --min 10
    python3 face_gate.py --glob 'p001_face_s*.png' --min 10

A head is not a face box: the detector returns the face, so the head is estimated
as 1.35x the face box height. Both numbers are reported so the call is visible.
"""
import argparse
import glob
import json
import os
import sys

HEAD_PER_FACE = 1.35
MIN_HEAD_PCT = 10.0


def _cv2():
    try:
        import cv2
    except ImportError:
        raise RuntimeError(
            "the face gate needs opencv: pip install opencv-python-headless "
            "(the worker workflow installs it)")
    return cv2


def _cascades(cv2):
    d = cv2.data.haarcascades
    out = []
    for name in ("haarcascade_frontalface_default.xml", "haarcascade_profileface.xml"):
        path = os.path.join(d, name)
        c = cv2.CascadeClassifier(path)
        if not c.empty():
            out.append(c)
    if not out:
        raise RuntimeError("no haar cascades found under %s" % d)
    return out


def measure(path):
    """Largest detected head in a still, as a percent of frame height.

    Returns {"face_pct", "head_pct", "box", "width", "height"} or None when no
    face is found at all.
    """
    cv2 = _cv2()
    img = cv2.imread(path)
    if img is None:
        return None
    h, w = img.shape[:2]
    scale = 1.0 if max(h, w) <= 1600 else 1600.0 / max(h, w)
    small = cv2.resize(img, (max(1, int(w * scale)), max(1, int(h * scale))))
    gray = cv2.equalizeHist(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY))
    sh, sw = gray.shape[:2]
    boxes = []
    for c in _cascades(cv2):
        for b in c.detectMultiScale(gray, 1.08, 5, minSize=(24, 24)):
            boxes.append(tuple(int(v) for v in b))
        # a mirrored profile catches the other cheek, which the cascade misses
        for b in c.detectMultiScale(cv2.flip(gray, 1), 1.08, 5, minSize=(24, 24)):
            x, y, bw, bh = (int(v) for v in b)
            boxes.append((sw - x - bw, y, bw, bh))
    if not boxes:
        return None
    x, y, bw, bh = max(boxes, key=lambda b: b[2] * b[3])
    face_pct = 100.0 * bh / sh
    return {"face_pct": round(face_pct, 1),
            "head_pct": round(face_pct * HEAD_PER_FACE, 1),
            "box": [int(x / scale), int(y / scale), int(bw / scale), int(bh / scale)],
            "width": w, "height": h}


def check(path, min_head_pct=MIN_HEAD_PCT, claims_face=False):
    """The gate's verdict for one still.

    ok is False when the still carries a face and the head is under the floor, or
    when it claims a face and no face can be found to prove it.
    """
    m = measure(path)
    if m is None:
        return {"path": path, "claims_face": claims_face, "head_pct": None,
                "min_head_pct": min_head_pct, "ok": not claims_face,
                "why": "no face found" if claims_face else "no face"}
    ok = m["head_pct"] >= min_head_pct
    return {"path": path, "claims_face": claims_face, "head_pct": m["head_pct"],
            "face_pct": m["face_pct"], "box": m["box"], "min_head_pct": min_head_pct,
            "ok": ok, "why": "" if ok else "head is %.1f%% of frame, floor is %.1f%%"
            % (m["head_pct"], min_head_pct)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--image", action="append", default=[])
    ap.add_argument("--glob", default="")
    ap.add_argument("--min", type=float, default=MIN_HEAD_PCT)
    ap.add_argument("--claim", action="store_true", help="treat these as face shots")
    a = ap.parse_args()
    paths = list(a.image)
    if a.glob:
        paths += sorted(glob.glob(a.glob))
    if not paths:
        sys.exit("give --image or --glob")
    bad = 0
    for p in paths:
        r = check(p, a.min, a.claim)
        if not r["ok"]:
            bad += 1
        print(json.dumps(r, ensure_ascii=False))
    print("%d of %d under the floor" % (bad, len(paths)))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
