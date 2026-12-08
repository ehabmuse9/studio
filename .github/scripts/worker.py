#!/usr/bin/env python3
"""Studio worker.

Consumes the queue the site writes (public.commands), turns each command into a
job, runs every job kind that needs no browser and no money, and parks the rest
in a visible state with the reason recorded on the job and on the command.
Nothing is skipped silently: every job ends in a terminal or parked state, with
a job_events trail.

Runs inside GitHub Actions with SUPABASE_ACCESS_TOKEN in the environment only.
"""
import difflib
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from datetime import datetime, timezone

REF = os.environ.get("SUPABASE_PROJECT_REF", "pmasbjnnzkfrnqpolnzi")
PAT = os.environ["SUPABASE_ACCESS_TOKEN"]
WORKER_ID = os.environ.get("WORKER_ID", "gh-actions-worker")
BASE = "https://%s.supabase.co" % REF

BROWSER_KINDS = {"flow", "stills", "muse", "muse_keyframe", "flow_keyframe",
                 "browser", "image", "video", "keyframe"}
MONEY_KINDS = {"publish", "voice", "upload", "spend", "credit"}

BROWSER_REASON = ("needs an open browser session (Google Flow / Muse). "
                  "The worker never opens a browser, so this waits for a browser run.")
MONEY_REASON = ("needs his approval first: it publishes to his account or spends credits. "
                "Nothing is spent or published automatically.")

CAPABILITIES = ["idea", "critique", "polish", "audio_clean", "edit_plan", "assemble", "file_check", "status_update",
                "backup_manifest", "housekeeping", "transcribe"]
HANDLED = CAPABILITIES

# words that must never appear in public studio copy
BANNED = ["جيش", "عسكري", "عسكرية", "خدمة عسكرية", "تجنيب", "army", "military"]
FILLER = ["يعني", "بصراحة", "فعلا", "كمان", "أوي", "خالص"]


def now():
    return datetime.now(timezone.utc).isoformat()


def call(path, method="GET", body=None, headers=None):
    url = path if path.startswith("http") else BASE + path
    data = json.dumps(body).encode() if body is not None else None
    h = {"Content-Type": "application/json"}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            text = r.read().decode()
            return r.status, (json.loads(text) if text.strip() else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:400]


def service_key():
    st, keys = call("https://api.supabase.com/v1/projects/%s/api-keys?reveal=true" % REF,
                    headers={"Authorization": "Bearer " + PAT})
    if st != 200 or not isinstance(keys, list):
        raise SystemExit("cannot read api keys: %s %s" % (st, keys))
    for k in keys:
        if "service_role" in ("%s %s" % (k.get("name") or "", k.get("type") or "")):
            return k["api_key"]
    raise SystemExit("no service role key in project keys")


def auth(svc, prefer=None):
    if isinstance(svc, dict):
        h = dict(svc)
        if prefer:
            h["Prefer"] = prefer
        return h
    h = {"apikey": svc, "Authorization": "Bearer " + svc}
    if prefer:
        h["Prefer"] = prefer
    return h


def rows(h, path):
    st, body = call(path, headers=h)
    if st != 200:
        raise RuntimeError("read %s failed: %s %s" % (path, st, body))
    return body


def patch(h, path, body):
    st, out = call(path, "PATCH", body, auth(h, "return=minimal"))
    if st >= 300:
        raise RuntimeError("patch %s failed: %s %s" % (path, st, out))


def log_event(h, job_id, name, detail=None):
    call("/rest/v1/job_events", "POST",
         {"job_id": job_id, "event": name, "actor": WORKER_ID, "detail": detail or {}},
         auth(h, "return=minimal"))


def set_command(h, command_id, status, note=None, result=None):
    if not command_id:
        return
    patch(h, "/rest/v1/commands?id=eq.%s" % command_id,
          {"status": status, "updated_at": now()})
    if note:
        call("/rest/v1/command_results", "POST",
             {"command_id": command_id, "status": status, "note": note[:900],
              "payload": result or {}}, auth(h, "return=minimal"))


# ---------------------------------------------------------------- handlers
def h_file_check(h, job):
    assets = rows(h, "/rest/v1/assets?select=id,name,drive_url,legacy_id")
    ident = rows(h, "/rest/v1/identity_assets?select=id,label,drive_url")
    missing = [a["id"] for a in assets if not a.get("drive_url")]
    return {"assets_checked": len(assets), "assets_missing_drive_url": missing,
            "identity_checked": len(ident),
            "identity_missing_drive_url": [i["id"] for i in ident if not i.get("drive_url")],
            "checked_at": now()}


def h_status_update(h, job):
    counts = {}
    for t in ("projects", "assets", "identity_assets", "ideas", "script_versions",
              "scenes", "production_outputs", "creative_memory", "performance_entries"):
        counts[t] = len(rows(h, "/rest/v1/%s?select=id" % t))
    waiting = rows(h, "/rest/v1/jobs?select=kind,status&status=in.(queued,awaiting_approval,needs_browser)")
    return {"counts": counts, "waiting_jobs": len(waiting),
            "waiting": sorted({"%s:%s" % (j["kind"], j["status"]) for j in waiting}), "at": now()}


def h_backup_manifest(h, job):
    counts = {}
    for t in ("projects", "assets", "identity_assets", "jobs", "job_events", "migration_log"):
        counts[t] = len(rows(h, "/rest/v1/%s?select=id" % t))
    return {"table_rows": counts, "encrypted_backup": "db-backup workflow, daily 03:17 UTC", "at": now()}


def h_housekeeping(h, job):
    dead = rows(h, "/rest/v1/jobs?select=id&status=eq.dead")
    stuck = rows(h, "/rest/v1/jobs?select=id,claimed_by,lease_expires_at&status=in.(claimed,running)")
    events = rows(h, "/rest/v1/job_events?select=id&at=lt.2026-11-08T00:00:00Z")
    removed = 0
    if events:
        st, out = call("/rest/v1/job_events?at=lt.2026-11-08T00:00:00Z", "DELETE", None,
                       auth(h, "return=minimal"))
        removed = len(events) if st < 300 else 0
    return {"dead_jobs": len(dead), "claimed_now": len(stuck),
            "old_job_events_removed": removed, "at": now()}


def project(h, job):
    pid = job.get("project_id")
    if not pid:
        raise ValueError("this job needs a project_id")
    found = rows(h, "/rest/v1/projects?select=*&id=eq.%s" % pid)
    if not found:
        raise ValueError("project %s not found" % pid)
    return found[0]


def h_idea(h, job):
    p = project(h, job)
    mem = rows(h, "/rest/v1/creative_memory?select=*&limit=20")
    perf = rows(h, "/rest/v1/performance_entries?select=*&limit=10")
    seed = (p.get("seed") or "").strip()
    tags = p.get("tags") or []
    rules = [m for m in mem if (m.get("kind") or m.get("type") or "") == "rule"]
    hooks = []
    if seed:
        first = seed.split("،")[0].split(",")[0].strip()
        hooks = ["ليه " + first + " شبه كلامنا؟",
                 "الكلمة دي أصلها عربي — تعالَ نشوف إزاي",
                 "لو عارف " + first + " يبقى انت عارف أكتر مما فاكر"]
    return {"project": p.get("title"), "seed": seed, "tags": tags,
            "rules_from_memory": [r.get("title") or r.get("name") or r.get("body")
                                  or r.get("content") or r.get("rule") for r in rules][:5],
            "suggested_hooks": hooks, "performance_rows": len(perf), "at": now()}


def h_critique(h, job):
    p = project(h, job)
    hook = (p.get("script_hook") or "").strip()
    body = (p.get("script_body") or "").strip()
    cta = (p.get("script_cta") or "").strip()
    words = len(body.split())
    issues = []
    if not hook:
        issues.append("مفيش هوك")
    elif len(hook.split()) > 12:
        issues.append("الهوك طويل (%d كلمة)" % len(hook.split()))
    if not body:
        issues.append("مفيش سكربت")
    elif words > 120:
        issues.append("السكربت طويل (%d كلمة)" % words)
    if not cta:
        issues.append("مفيش CTA")
    text = " ".join([hook, body, cta])
    for w in BANNED:
        if w in text:
            issues.append("كلمة ممنوعة في المحتوى العام: " + w)
    for w in FILLER:
        if w in text:
            issues.append("حشو: " + w)
    return {"project": p.get("title"), "hook_words": len(hook.split()),
            "body_words": words, "has_cta": bool(cta), "issues": issues,
            "verdict": "ok" if not issues else "needs_work", "at": now()}


def h_polish(h, job):
    p = project(h, job)
    body = (p.get("script_body") or "").strip()
    if not body:
        raise ValueError("no script_body to polish")
    cleaned = re.sub(r"\s+", " ", body)
    for w in FILLER:
        cleaned = cleaned.replace(w + " ", "")
    parts = cleaned.split(" ")
    trimmed = " ".join(parts[:90])
    return {"project": p.get("title"), "words_before": len(body.split()),
            "words_after": len(trimmed.split()), "proposed_body": trimmed,
            "note": "proposal only; the project row was not changed", "at": now()}


# ---------------------------------------------------------------- audio
PRESETS = {
    "natural": {"stop": 1.2, "thr": -34, "room": 0.5},
    "normal":  {"stop": 0.7, "thr": -32, "room": 0.35},
    "tight":   {"stop": 0.45, "thr": -30, "room": 0.2},
}


def raw_get(h, path):
    req = urllib.request.Request(BASE + path, headers=h)
    with urllib.request.urlopen(req, timeout=180) as r:
        return r.read()


def raw_upload(h, path, data, ctype):
    hh = dict(h)
    hh["Content-Type"] = ctype
    hh["x-upsert"] = "true"
    req = urllib.request.Request(BASE + path, data=data, method="POST", headers=hh)
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.status


def raw_stat(h, path):
    hh = dict(h)
    hh["Range"] = "bytes=0-0"
    req = urllib.request.Request(BASE + path, headers=hh)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, r.headers.get("Content-Range") or r.headers.get("Content-Length")
    except urllib.error.HTTPError as e:
        return e.code, None


def probe_seconds(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                          "-of", "csv=p=0", path], capture_output=True, text=True, check=True)
    try:
        return float(out.stdout.strip())
    except ValueError:
        return 0.0


def h_audio_clean(h, job):
    """Denoise, normalise and cut only long silences. The original is never modified."""
    payload = job.get("payload") or {}
    take_id = payload.get("take_id")
    preset = payload.get("preset") or "normal"
    if not take_id:
        raise ValueError("audio_clean needs payload.take_id")
    if preset not in PRESETS:
        raise ValueError("unknown preset: %s" % preset)
    found = rows(h, "/rest/v1/voice_takes?select=*&id=eq.%s" % take_id)
    if not found:
        raise ValueError("take %s not found" % take_id)
    take = found[0]
    src_path = take["storage_path"]
    patch(h, "/rest/v1/voice_takes?id=eq.%s" % take_id,
          {"status": "cleaning", "updated_at": now()})
    p = PRESETS[preset]
    work = tempfile.mkdtemp(prefix="voice-")
    ext = os.path.splitext(src_path)[1] or ".bin"
    src = os.path.join(work, "original" + ext)
    dst = os.path.join(work, "cleaned.mp3")
    with open(src, "wb") as f:
        f.write(raw_get(h, "/storage/v1/object/voice/" + src_path))
    chain = ("highpass=f=90,afftdn=nf=-25,loudnorm=I=-16:TP=-1.5:LRA=11,"
             "silenceremove=start_periods=1:start_silence=0.2:start_threshold=%sdB:"
             "stop_periods=-1:stop_duration=%s:stop_threshold=%sdB:stop_silence=%s"
             % (p["thr"], p["stop"], p["thr"], p["room"]))
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", src,
                    "-af", chain, "-ar", "44100", "-ac", "1",
                    "-c:a", "libmp3lame", "-b:a", "128k", dst],
                   capture_output=True, text=True, check=True)
    before = probe_seconds(src)
    after = probe_seconds(dst)
    with open(dst, "rb") as f:
        data = f.read()
    stem = os.path.splitext(os.path.basename(src_path))[0]
    out_path = "%s/%s-cleaned-%s.mp3" % (os.path.dirname(src_path), stem, preset)
    up = raw_upload(h, "/storage/v1/object/voice/" + out_path, data, "audio/mpeg")
    st2, cr = raw_stat(h, "/storage/v1/object/voice/" + out_path)
    if st2 not in (200, 206):
        raise RuntimeError("cleaned upload not readable back: upload=%s read=%s path=%s" % (up, st2, out_path))
    patch(h, "/rest/v1/voice_takes?id=eq.%s" % take_id,
          {"status": "cleaned", "preset": preset, "cleaned_path": out_path,
           "cleaned_bytes": len(data), "cleaned_duration_ms": int(round(after * 1000)),
           "error": None, "updated_at": now()})
    return {"take": take_id, "preset": preset, "before_s": round(before, 2),
            "after_s": round(after, 2), "removed_s": round(before - after, 2),
            "cleaned_path": out_path, "cleaned_bytes": len(data),
            "original_kept": src_path}


LINE_KINDS = ["still", "camera", "still", "video", "effect", "still", "sound"]


def _plan_lines(words, segments):
    """One row per edit decision, each anchored to the word being spoken.

    The words come from the transcript engine, so a line starts where he starts
    saying something and ends where he stops. Silence is already cut by the
    assemble step, so words that fall inside a cut are dropped here.
    """
    if not words:
        return []
    def kept_time(t):
        if not segments:
            return True
        for sg in segments:
            if (sg.get("in") or 0) - 0.05 <= t <= (sg.get("out") or 0) + 0.05:
                return True
        return False
    heard = []
    for w in words:
        if w.get("start") is None or w.get("end") is None:
            continue
        if kept_time(float(w["start"])):
            heard.append(w)
    groups = []
    cur = []
    for w in heard:
        if cur:
            gap = float(w["start"]) - float(cur[-1]["end"])
            span = float(w["end"]) - float(cur[0]["start"])
            if gap > 0.55 or span > 6.0 or len(cur) >= 9:
                groups.append(cur)
                cur = []
        cur.append(w)
    if cur:
        groups.append(cur)
    out = []
    for i, grp in enumerate(groups):
        out.append({"n": i + 1,
                    "start": round(float(grp[0]["start"]), 3),
                    "end": round(float(grp[-1]["end"]), 3),
                    "kind": LINE_KINDS[i % len(LINE_KINDS)],
                    "anchor": grp[0]["w"],
                    "text": " ".join(x["w"] for x in grp),
                    "words": len(grp)})
    return out


def h_edit_plan(h, job):
    """Build an edit plan from the real audio: where the silence is, what to cut, what to keep."""
    payload = job.get("payload") or {}
    take_id = payload.get("take_id")
    preset = payload.get("preset") or "normal"
    if not take_id:
        raise ValueError("edit_plan needs payload.take_id")
    p = PRESETS.get(preset) or PRESETS["normal"]
    found = rows(h, "/rest/v1/voice_takes?select=*&id=eq.%s" % take_id)
    if not found:
        raise ValueError("take %s not found" % take_id)
    take = found[0]
    patch(h, "/rest/v1/voice_takes?id=eq.%s" % take_id, {"status": "planning", "updated_at": now()})
    work = tempfile.mkdtemp(prefix="plan-")
    ext = os.path.splitext(take["storage_path"])[1] or ".bin"
    src = os.path.join(work, "original" + ext)
    with open(src, "wb") as f:
        f.write(raw_get(h, "/storage/v1/object/voice/" + take["storage_path"]))
    total = probe_seconds(src)
    det = subprocess.run(["ffmpeg", "-hide_banner", "-i", src, "-af",
                          "silencedetect=noise=%sdB:d=%s" % (p["thr"], p["stop"]),
                          "-f", "null", "-"], capture_output=True, text=True)
    cuts = []
    cur = None
    for line in (det.stderr or "").splitlines():
        m1 = re.search(r"silence_start:\s*([0-9.]+)", line)
        m2 = re.search(r"silence_end:\s*([0-9.]+)", line)
        if m1:
            cur = float(m1.group(1))
        elif m2 and cur is not None:
            end = float(m2.group(1))
            cuts.append({"start": round(cur, 3), "end": round(end, 3), "dur": round(end - cur, 3)})
            cur = None
    segments = []
    pos = 0.0
    for c in cuts:
        if c["start"] - pos > 0.05:
            segments.append({"in": round(pos, 3), "out": c["start"], "dur": round(c["start"] - pos, 3)})
        pos = c["end"]
    if total - pos > 0.05:
        segments.append({"in": round(pos, 3), "out": round(total, 3), "dur": round(total - pos, 3)})
    silence_s = round(sum(c["dur"] for c in cuts), 3)
    speech_s = round(sum(x["dur"] for x in segments), 3)
    plan = {
        "project_id": take.get("project_id"), "take_id": take_id, "status": "ready",
        "preset": preset, "total_s": round(total, 3), "speech_s": speech_s, "silence_s": silence_s,
        "cuts": cuts, "segments": segments, "transcript": take.get("transcript"),
        "lines": _plan_lines(take.get("words") or [], segments),
        "engine": "ffmpeg silencedetect at %sdB / %ss + word timings" % (p["thr"], p["stop"]),
        "note": "cuts are pauses only, the speech itself is untouched; every line is anchored to its word",
    }
    st, body = call("/rest/v1/edit_plans", "POST", plan, auth(h, "return=representation"))
    if st >= 300:
        raise RuntimeError("plan insert failed: %s %s" % (st, body))
    patch(h, "/rest/v1/voice_takes?id=eq.%s" % take_id, {"status": "done", "updated_at": now()})
    return {"plan_id": body[0]["id"], "total_s": round(total, 2), "speech_s": speech_s,
            "silence_s": silence_s, "cuts": len(cuts), "segments": len(segments),
            "lines": len(plan["lines"]), "first_line": (plan["lines"] or [None])[0]}


def _cut_map(segs):
    """Original-time -> cut-time, plus the cut length.

    The audio is rebuilt from the plan's segments, so silence between segments
    collapses to a single point. A shot must be laid out on that cut timeline,
    not on the original one: otherwise every shot after the first removed pause
    arrives early and the picture drifts away from the words.
    """
    spans, acc = [], 0.0
    for sg in segs:
        i, o = float(sg["in"]), float(sg["out"])
        spans.append((i, o, acc))
        acc += o - i
    total = acc

    def f(t):
        for i, o, base in spans:
            if t <= i:
                return base
            if t <= o:
                return base + (t - i)
        return total

    return f, total


MOTION_DEFAULTS = {"fps": 25, "push": 0.06, "card_push": 0.025,
                   "transition_s": 0.35, "alternate": True}


def motion_spec(h, plan):
    """The motion layer for this render: the defaults, overridden by its style.

    Motion is a property of the style, not of one video: a style can soften it,
    speed it up or switch it off, and a command can override any key for a
    single render. Everything here is used by h_assemble only.
    """
    m = dict(MOTION_DEFAULTS)
    slug = (plan.get("preset") or "").strip()
    try:
        styles = rows(h, "/rest/v1/visual_styles?select=slug,spec&is_active=eq.true")
    except Exception:
        styles = []
    for st in styles:
        if slug and st.get("slug") != slug:
            continue
        mv = (st.get("spec") or {}).get("motion")
        if isinstance(mv, dict):
            for k, v in mv.items():
                if k in m:
                    m[k] = v
        break
    return m


def h_assemble(h, job):
    """Render the plan: one visual per shot, his speech at the aligned word times.

    mode=plan (default) walks the plan's shots in order, fetches each shot's asset and
    holds it for the shot's length. A shot without a real asset stops the render and
    says which shot it was: a black frame in a finished video is worse than no video.
    mode=audio_only keeps the older silence-cut waveform render, on purpose.
    """
    payload = job.get("payload") or {}
    take_id = payload.get("take_id")
    if not take_id:
        raise ValueError("assemble needs payload.take_id")
    found = rows(h, "/rest/v1/voice_takes?select=*&id=eq.%s" % take_id)
    if not found:
        raise ValueError("take %s not found" % take_id)
    take = found[0]
    plans = rows(h, "/rest/v1/edit_plans?select=*&take_id=eq.%s&order=created_at.desc&limit=1" % take_id)
    if not plans:
        raise ValueError("no edit plan for take %s; run edit_plan first" % take_id)
    plan = plans[0]
    segs = plan.get("segments") or []
    if not segs:
        raise ValueError("plan %s has no segments" % plan["id"])
    mode = payload.get("mode") or "plan"
    work = tempfile.mkdtemp(prefix="assemble-")
    ext = os.path.splitext(take["storage_path"])[1] or ".bin"
    src = os.path.join(work, "original" + ext)
    with open(src, "wb") as f:
        f.write(raw_get(h, "/storage/v1/object/voice/" + take["storage_path"]))
    cut = os.path.join(work, "cut.m4a")
    parts = []
    for i, sg in enumerate(segs):
        parts.append("[0:a]atrim=start=%.3f:end=%.3f,asetpts=PTS-STARTPTS[a%d]" % (sg["in"], sg["out"], i))
    graph = ";".join(parts) + ";" + "".join("[a%d]" % i for i in range(len(segs))) + "concat=n=%d:v=0:a=1[out]" % len(segs)
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", src,
                    "-filter_complex", graph, "-map", "[out]", "-c:a", "aac", "-b:a", "160k", cut],
                   capture_output=True, text=True, check=True)
    cut_s = probe_seconds(cut)

    if mode == "audio_only":
        out = os.path.join(work, "final.mp4")
        vg = ("[0:a]showwaves=s=1080x420:mode=cline:rate=25:colors=0x17c3a2[w];"
              "color=c=0x0a0e13:s=1080x1920:r=25[bg];"
              "[bg][w]overlay=0:750:shortest=1,format=yuv420p[v]")
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", cut,
                        "-filter_complex", vg, "-map", "[v]", "-map", "0:a",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                        "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", out],
                       capture_output=True, text=True, check=True)
        return _assemble_finish(h, take, plan, take_id, out, cut_s, shots=0)

    shots = plan.get("shots") or []
    if not shots:
        raise RuntimeError("plan %s has no shots: open the plan in the studio and press the visual button first" % plan["id"])
    lines = {}
    for l in (plan.get("lines") or []):
        lines[int(l["n"])] = l
    # Cards are typography, not photography: a shot whose first line has a card
    # spec is a real source for that shot, rendered here, not a missing asset.
    cards_spec = {}
    try:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cards.json"),
                  encoding="utf-8") as cf:
            for c in (json.load(cf).get("cards") or []):
                cards_spec[int(c["line"])] = c
    except FileNotFoundError:
        cards_spec = {}

    ready, missing = [], []
    for sh in shots:
        first = int((sh.get("lines") or [0])[0])
        ln = lines.get(first) or {}
        s = ln.get("src") or {}
        card = cards_spec.get(first)
        if card:
            ready.append((sh, None, first, card))
        elif s.get("by") != "library" or not s.get("asset_id"):
            why = "marked for generation, no asset yet" if s.get("by") == "ai" else "no visual chosen"
            missing.append("shot %s (line %s): %s" % (sh.get("n"), first, why))
        else:
            ready.append((sh, s["asset_id"], first, None))
    if missing:
        raise RuntimeError("assembly stopped, %d of %d shots have no asset: %s"
                           % (len(missing), len(shots), "; ".join(missing)))

    carddir = os.path.join(work, "cards")
    card_files = {}
    todo = [c for _, _, _, c in ready if c]
    if todo:
        spec_path = os.path.join(work, "cards_spec.json")
        with open(spec_path, "w", encoding="utf-8") as f:
            json.dump({"cards": todo}, f, ensure_ascii=False)
        rc = subprocess.run([sys.executable,
                             os.path.join(os.path.dirname(os.path.abspath(__file__)), "render_cards.py"),
                             "--spec", spec_path, "--out", carddir],
                            capture_output=True, text=True)
        if rc.returncode != 0:
            raise RuntimeError("card render failed: %s"
                               % ((rc.stderr or rc.stdout or "").strip()[-400:]))
        for c in todo:
            fp = os.path.join(carddir, "card_l%02d.png" % int(c["line"]))
            if not os.path.exists(fp):
                raise RuntimeError("card for line %s was not rendered: %s" % (c["line"], fp))
            card_files[int(c["line"])] = fp

    ids = ",".join('"%s"' % a for _, a, _, _ in ready if a)
    arows = rows(h, "/rest/v1/assets?select=id,name,storage_path,drive_url,kind&id=in.(%s)" % ids) if ids else []
    byid = dict((a["id"], a) for a in arows)
    bad = []
    for sh, aid, first, card in ready:
        if card:
            continue
        a = byid.get(aid) or {}
        if not a.get("storage_path"):
            bad.append("shot %s (line %s): %s lives only in Drive, the worker cannot read it"
                       % (sh.get("n"), first, (a.get("name") or aid)))
    if bad:
        raise RuntimeError("assembly stopped, %d shot(s) cannot be fetched: %s"
                           % (len(bad), "; ".join(bad[:8])))
    bucket = payload.get("bucket") or os.environ.get("ASSET_BUCKET") or "media"
    # The motion layer. Restrained and cinematic: a slow push-in or pull-back on
    # every still, a soft dissolve between shots, and cards that arrive instead
    # of cutting in. All of it comes from the style, and a command can override
    # any key, so this is a capability of the assemble and not a one-off edit.
    motion = motion_spec(h, plan)
    motion.update({k: v for k, v in (payload.get("motion") or {}).items() if k in motion})
    fps = int(motion.get("fps") or 25)
    push = float(motion.get("push") or 0.0)
    card_push = float(motion.get("card_push") or 0.0)
    fade = max(0.0, float(motion.get("transition_s") or 0.0))
    alt = bool(motion.get("alternate", True))

    # Lay the shots out on the cut timeline: each shot runs until the next one
    # starts, and the last runs to the end of the audio. That keeps every shot
    # on its own words and covers lines that have no visual of their own, so the
    # picture track is exactly as long as the speech instead of running short.
    to_cut, cut_total = _cut_map(segs)
    starts = []
    for sh, aid, first, card in ready:
        ln = lines.get(first) or {}
        starts.append(to_cut(float(ln.get("start") or 0.0)))
    starts[0] = 0.0
    durs = []
    for k in range(len(ready)):
        end = starts[k + 1] if k + 1 < len(ready) else cut_total
        durs.append(max(0.4, end - starts[k]))
    # A dissolve overlaps its own length, so give the last shot that time back
    # and the picture still ends exactly with the speech.
    if fade > 0 and len(durs) > 1:
        durs[-1] += (len(durs) - 1) * fade

    args, filters, labels = [], [], []
    for i, (sh, aid, first, card) in enumerate(ready):
        if card:
            local = card_files[first]
            sp = local
        else:
            a = byid[aid]
            sp = a["storage_path"]
            local = os.path.join(work, "shot%02d%s" % (i, os.path.splitext(sp)[1] or ".png"))
            with open(local, "wb") as f:
                f.write(raw_get(h, "/storage/v1/object/%s/%s" % (bucket, sp)))
        dur = durs[i]
        moving = bool(re.search(r"\.(mp4|mov|m4v|webm)$", sp, re.I))
        real = probe_seconds(local) if moving else 0.0
        if real and real + 0.05 < dur:
            raise RuntimeError("shot %s (line %s): the clip is %.2fs and the shot needs %.2fs, it cannot be stretched"
                               % (sh.get("n"), first, real, dur))
        args += (["-t", "%.3f" % dur] if moving else ["-loop", "1", "-t", "%.3f" % dur]) + ["-i", local]
        amt = card_push if card else push
        if moving or amt <= 0:
            filters.append("[%d:v]scale=1080:1920:force_original_aspect_ratio=decrease,"
                           "pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x12100E,setsar=1,fps=%d,format=yuv420p[v%d]"
                           % (i, fps, i))
        else:
            # Oversample first so the move stays sharp, then let zoompan do it.
            frames = max(2, int(round(dur * fps)))
            inward = (i % 2 == 0) if alt else True
            z = ("1+%.4f*on/%d" % (amt, frames)) if inward else ("%.4f-%.4f*on/%d" % (1.0 + amt, amt, frames))
            filters.append("[%d:v]scale=2160:3840:force_original_aspect_ratio=increase,"
                           "crop=2160:3840,zoompan=z='%s':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
                           ":d=1:s=1080x1920:fps=%d,setsar=1,format=yuv420p[v%d]" % (i, z, fps, i))
        labels.append("[v%d]" % i)
    args += ["-i", cut]
    n = len(ready)
    if fade > 0 and n > 1:
        parts, prev, off = [], "v0", 0.0
        for k in range(1, n):
            off += durs[k - 1] - fade
            out = "x%d" % k
            parts.append("[%s][v%d]xfade=transition=fade:duration=%.3f:offset=%.3f[%s]"
                         % (prev, k, fade, max(0.0, off), out))
            prev = out
        chain = ";".join(filters) + ";" + ";".join(parts)
        vlabel = prev
    else:
        chain = ";".join(filters) + ";" + "".join(labels) + "concat=n=%d:v=1:a=0[vout]" % n
        vlabel = "vout"
    out = os.path.join(work, "final.mp4")
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"] + args +
                   ["-filter_complex", chain, "-map", "[%s]" % vlabel, "-map", "%d:a" % n,
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", out],
                   capture_output=True, text=True, check=True)
    return _assemble_finish(h, take, plan, take_id, out, cut_s, shots=n)


def _assemble_finish(h, take, plan, take_id, out, cut_s, shots):
    size = os.path.getsize(out)
    stem = os.path.splitext(os.path.basename(take["storage_path"]))[0]
    out_path = "%s/%s-final.mp4" % (os.path.dirname(take["storage_path"]), stem)
    with open(out, "rb") as f:
        data = f.read()
    raw_upload(h, "/storage/v1/object/voice/" + out_path, data, "video/mp4")
    st2, _ = raw_stat(h, "/storage/v1/object/voice/" + out_path)
    if st2 not in (200, 206):
        raise RuntimeError("final video not readable back: %s %s" % (st2, out_path))
    info = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                           "-show_entries", "stream=width,height", "-of", "csv=p=0", out],
                          capture_output=True, text=True)
    patch(h, "/rest/v1/edit_plans?id=eq.%s" % plan["id"],
          {"video_path": out_path, "video_bytes": size, "updated_at": now()})
    patch(h, "/rest/v1/voice_takes?id=eq.%s" % take_id, {"status": "done", "updated_at": now()})
    return {"video_path": out_path, "video_bytes": size, "duration_s": round(cut_s, 2),
            "plan_id": plan["id"], "segments": len(plan.get("segments") or []),
            "shots": shots, "removed_s": round((plan.get("silence_s") or 0), 2),
            "resolution": (info.stdout or "").strip(), "original_kept": take["storage_path"]}


def _norm_ar(tok):
    """Spelling-insensitive form of an Arabic word, for aligning text to text."""
    t = (tok or "").strip()
    t = re.sub(r"[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]", "", t)
    t = t.replace("\u0640", "")
    for a, b in (("\u0623", "\u0627"), ("\u0625", "\u0627"), ("\u0622", "\u0627"),
                 ("\u0671", "\u0627"), ("\u0649", "\u064a"), ("\u0629", "\u0647"),
                 ("\u0624", "\u0648"), ("\u0626", "\u064a")):
        t = t.replace(a, b)
    t = re.sub(r"[^\u0621-\u064a0-9A-Za-z]", "", t)
    return t.lower()


def _script_text(h, take):
    """The words he meant to say: the newest script version of the take's project."""
    pid = take.get("project_id")
    if not pid:
        return ""
    try:
        found = rows(h, "/rest/v1/script_versions?select=hook,body,cta,version&project_id=eq.%s&order=version.desc&limit=1" % pid)
    except Exception:
        return ""
    if not found:
        return ""
    sc = found[0]
    parts = [(sc.get("hook") or ""), (sc.get("body") or ""), (sc.get("cta") or "")]
    return " ".join(x.strip() for x in parts if x and x.strip()).strip()


def _align_words(asr_words, script_text):
    """Keep the audio's timing, take the script's spelling.

    The recogniser is the ear: it says where every word starts and ends. The
    script is the truth: it says which words he actually meant. Where the two
    agree the script word keeps the heard timing; where they disagree the
    script word is laid across the time the heard words took.
    """
    toks = [t for t in re.split(r"\s+", script_text or "") if t.strip()]
    if not toks or not asr_words:
        return list(asr_words), {"script_tokens": len(toks), "asr_words": len(asr_words),
                                 "matched": 0, "coverage": 0.0, "fixed": 0}
    a = [_norm_ar(w.get("w")) for w in asr_words]
    b = [_norm_ar(t) for t in toks]
    sm = difflib.SequenceMatcher(a=a, b=b, autojunk=False)
    out = []
    matched = 0
    fixed = 0
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                w = asr_words[i1 + k]
                out.append({"w": toks[j1 + k], "start": w.get("start"), "end": w.get("end"),
                            "p": w.get("p", 0.0), "src": "asr"})
                matched += 1
        elif tag == "replace":
            n = j2 - j1
            if i2 > i1 and n:
                t0 = asr_words[i1].get("start")
                t1 = asr_words[i2 - 1].get("end")
                step = (t1 - t0) / n if (t0 is not None and t1 is not None and t1 > t0) else None
                for k in range(n):
                    out.append({"w": toks[j1 + k],
                                "start": round(t0 + step * k, 3) if step else None,
                                "end": round(t0 + step * (k + 1), 3) if step else None,
                                "p": 0.0, "src": "script"})
            else:
                for k in range(n):
                    out.append({"w": toks[j1 + k], "start": None, "end": None, "p": 0.0, "src": "script"})
            fixed += n
        elif tag == "insert":
            for k in range(j2 - j1):
                out.append({"w": toks[j1 + k], "start": None, "end": None, "p": 0.0, "src": "script"})
            fixed += j2 - j1
        # tag == "delete": heard words the script does not have are dropped
    n = len(out)
    i = 0
    while i < n:
        if out[i]["start"] is None:
            j = i
            while j < n and out[j]["start"] is None:
                j += 1
            prev = out[i - 1]["end"] if i > 0 and out[i - 1]["end"] is not None else 0.0
            nxt = out[j]["start"] if j < n else prev + 0.25 * (j - i)
            if nxt is None or nxt < prev:
                nxt = prev + 0.25 * (j - i)
            step = max(0.01, (nxt - prev) / float(max(1, j - i)))
            for k in range(i, j):
                out[k]["start"] = round(prev + step * (k - i), 3)
                out[k]["end"] = round(prev + step * (k - i + 1), 3)
            i = j
        else:
            i += 1
    stats = {"script_tokens": len(toks), "asr_words": len(asr_words), "matched": matched,
             "fixed": fixed, "coverage": round(matched / float(len(toks)), 3)}
    return out, stats


def _wav16(src, out):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", src, "-ac", "1", "-ar", "16000", out],
                   check=True)
    return out


def _forced_align(wav_path, words):
    """Word boundaries measured on the audio, not guessed by the recogniser.

    The transcript is the input; the waveform decides where each word starts and
    ends. Arabic goes through uroman because the MMS_FA aligner reads a Latin
    token set. Returns (words, engine) and raises nothing the caller has to
    handle: an unavailable aligner comes back as (None, reason).
    """
    try:
        import array as _array
        import wave as _wave
        import torch
        import torchaudio
        import uroman
    except Exception as exc:
        return None, "aligner not installed: %s" % exc
    bundle = torchaudio.pipelines.MMS_FA
    model = bundle.get_model().eval()
    tokenizer = bundle.get_tokenizer()
    aligner = bundle.get_aligner()
    with _wave.open(wav_path, "rb") as wf:
        sr = wf.getframerate()
        raw = wf.readframes(wf.getnframes())
    pcm = _array.array("h")
    pcm.frombytes(raw)
    wav = torch.tensor(pcm, dtype=torch.float32).unsqueeze(0) / 32768.0
    if sr != bundle.sample_rate:
        wav = torchaudio.functional.resample(wav, sr, bundle.sample_rate)
    if wav.shape[0] > 1:
        wav = wav.mean(dim=0, keepdim=True)
    romanizer = uroman.Uroman()
    rom = []
    for w in words:
        try:
            t = romanizer.romanize_string(w.get("w") or "").lower()
        except Exception:
            t = ""
        t = "".join(ch for ch in t if ch.isalpha() or ch == "'")
        rom.append(t or "a")
    token_lists = tokenizer(rom)
    token_lists = [(x if x else tokenizer(["a"])[0]) for x in token_lists]
    with torch.inference_mode():
        emission, _ = model(wav)
    spans_per_word = aligner(emission[0], token_lists)
    sec_per_frame = (wav.shape[1] / float(bundle.sample_rate)) / float(emission.shape[1])
    out = []
    for idx, spans in enumerate(spans_per_word):
        if not spans or idx >= len(words):
            continue
        item = dict(words[idx])
        item["start_whisper"] = item.get("start")
        item["end_whisper"] = item.get("end")
        item["start"] = round(float(spans[0].start) * sec_per_frame, 3)
        item["end"] = round(float(spans[-1].end) * sec_per_frame, 3)
        out.append(item)
    if not out:
        return None, "aligner returned no spans"
    return out, "mms_fa"


def h_transcribe(h, job):
    """Word-level transcript: large-v3 for the ear, his own script for the spelling.

    Free and keyless. The recogniser's own words are kept in transcript_raw and
    words_raw, so a script-aligned transcript can always be checked against what
    the audio actually said.
    """
    payload = job.get("payload") or {}
    take_id = payload.get("take_id")
    if not take_id:
        raise ValueError("transcribe needs payload.take_id")
    model_name = payload.get("model") or os.environ.get("WHISPER_MODEL") or "large-v3"
    found = rows(h, "/rest/v1/voice_takes?select=*&id=eq.%s" % take_id)
    if not found:
        raise ValueError("take %s not found" % take_id)
    take = found[0]
    try:
        work = tempfile.mkdtemp(prefix="asr-")
        ext = os.path.splitext(take["storage_path"])[1] or ".bin"
        src = os.path.join(work, "in" + ext)
        with open(src, "wb") as f:
            f.write(raw_get(h, "/storage/v1/object/voice/" + take["storage_path"]))
        from faster_whisper import WhisperModel
        cache = os.environ.get("WHISPER_CACHE") or os.path.expanduser("~/.cache/whisper")
        model = WhisperModel(model_name, device="cpu", compute_type="int8", download_root=cache)
        segs, info = model.transcribe(src, language="ar", word_timestamps=True, vad_filter=False,
                                      beam_size=5, condition_on_previous_text=False)
        raw_words = []
        texts = []
        for sg in segs:
            texts.append((sg.text or "").strip())
            for w in (getattr(sg, "words", None) or []):
                raw_words.append({"w": (w.word or "").strip(), "start": round(float(w.start), 3),
                                  "end": round(float(w.end), 3),
                                  "p": round(float(getattr(w, "probability", 0.0) or 0.0), 3)})
        raw_text = " ".join(t for t in texts if t).strip()
        script = _script_text(h, take)
        words, stats = _align_words(raw_words, script)
        source = "script" if stats.get("matched") else "asr"
        if source == "asr":
            # no script to align to: the heard words are a draft, not a caption track.
            stats["needs_correction"] = True
        transcript = (" ".join(w["w"] for w in words).strip() if source == "script" else raw_text)
        # Same path for every take: whatever transcript we have, the audio decides
        # where each word starts and ends.
        aligned = None
        align_note = ""
        try:
            _wav16(src, os.path.join(work, "align16.wav"))
            aligned, align_note = _forced_align(os.path.join(work, "align16.wav"), words)
        except Exception as exc:
            align_note = "alignment failed: %s" % exc
        if aligned:
            words = aligned
            stats["aligner"] = "mms_fa"
        else:
            stats["aligner"] = "whisper"
            stats["align_note"] = str(align_note)[:200]
        patch(h, "/rest/v1/voice_takes?id=eq.%s" % take_id,
              {"transcript": transcript,
               "transcript_raw": raw_text,
               "transcript_source": source,
               "align_stats": stats,
               "words": words,
               "words_raw": raw_words,
               "transcript_engine": "faster-whisper %s int8 cpu" % model_name,
               "transcript_words": True,
               "status": "transcribed",
               "error": None,
               "updated_at": now()})
    except Exception as exc:
        msg = ("%s: %s" % (type(exc).__name__, exc))[:400]
        try:
            patch(h, "/rest/v1/voice_takes?id=eq.%s" % take_id,
                  {"status": "failed", "error": msg, "updated_at": now()})
        except Exception:
            pass
        raise
    return {"take_id": take_id, "model": model_name, "source": source,
            "aligner": stats.get("aligner"), "align_note": stats.get("align_note"),
            "words": len(words), "heard_words": len(raw_words),
            "script_tokens": stats.get("script_tokens", 0), "matched": stats.get("matched", 0),
            "fixed": stats.get("fixed", 0), "coverage": stats.get("coverage", 0.0),
            "audio_s": round(float(getattr(info, "duration", 0.0) or 0.0), 2),
            "transcript_head": transcript[:160]}


HANDLERS = {"file_check": h_file_check, "status_update": h_status_update,
            "backup_manifest": h_backup_manifest, "housekeeping": h_housekeeping,
            "idea": h_idea, "critique": h_critique, "polish": h_polish,
            "audio_clean": h_audio_clean, "edit_plan": h_edit_plan, "assemble": h_assemble,
            "transcribe": h_transcribe}


# ---------------------------------------------------------------- queue
def classify(kind):
    if kind in BROWSER_KINDS:
        return "needs_browser", BROWSER_REASON
    if kind in MONEY_KINDS:
        return "awaiting_approval", MONEY_REASON
    if kind in HANDLED:
        return "queued", None
    return "failed", "no handler for job kind: %s" % kind


def promote(h):
    cmds = rows(h, "/rest/v1/commands?select=id,kind,project_id,label,payload,status"
                   "&status=eq.queued&order=created_at&limit=25")
    made = 0
    for c in cmds:
        if rows(h, "/rest/v1/jobs?select=id&command_id=eq.%s" % c["id"]):
            continue
        status, reason = classify(c["kind"])
        job = {"command_id": c["id"], "project_id": c.get("project_id"), "kind": c["kind"],
               "payload": c.get("payload") or {}, "status": status, "priority": 0}
        if reason:
            job["error"] = reason
        st, body = call("/rest/v1/jobs", "POST", job, auth(h, "return=representation"))
        if st >= 300:
            print("  promote failed for %s: %s %s" % (c["kind"], st, body))
            continue
        made += 1
        jid = body[0]["id"]
        print("  command %s (%s) -> job %s [%s]" % (c["id"], c["kind"], jid, status))
        log_event(h, jid, "queued" if status == "queued" else "parked",
                  {"from": "command", "kind": c["kind"], "reason": reason})
        if status != "queued":
            set_command(h, c["id"], status, reason)
    print("promoted %d command(s)" % made)
    return made


def run_job(h, job):
    jid, kind = job["id"], job["kind"]
    print("job %s kind=%s attempts=%s" % (jid, kind, job.get("attempts")))
    st, ok = call("/rest/v1/rpc/heartbeat_job", "POST",
                  {"p_job": jid, "p_worker": WORKER_ID}, auth(h))
    print("  heartbeat -> %s %s" % (st, ok))
    log_event(h, jid, "running", {"kind": kind, "host": "github-actions"})
    set_command(h, job.get("command_id"), "active")
    status, reason = classify(kind)
    if status != "queued":
        patch(h, "/rest/v1/jobs?id=eq.%s" % jid,
              {"status": status, "error": reason, "finished_at": now(), "updated_at": now()})
        log_event(h, jid, "parked", {"status": status, "reason": reason})
        set_command(h, job.get("command_id"), status, reason)
        print("  PARKED %s: %s" % (status, reason))
        return
    try:
        result = HANDLERS[kind](h, job)
        patch(h, "/rest/v1/jobs?id=eq.%s" % jid,
              {"status": "succeeded", "result": result, "finished_at": now(), "updated_at": now()})
        log_event(h, jid, "succeeded", {"result_keys": sorted(result)})
        summary = json.dumps(result, ensure_ascii=False)[:300]
        set_command(h, job.get("command_id"), "done", summary, result)
        print("  RESULT %s" % json.dumps(result, ensure_ascii=False)[:600])
    except Exception as exc:
        msg = ("%s: %s" % (type(exc).__name__, exc))[:500]
        patch(h, "/rest/v1/jobs?id=eq.%s" % jid,
              {"status": "failed", "error": msg, "finished_at": now(), "updated_at": now()})
        log_event(h, jid, "failed", {"error": msg})
        set_command(h, job.get("command_id"), "failed", msg)
        print("  FAILED %s" % msg)


def main():
    svc = service_key()
    h = auth(svc)
    st, body = call("/rest/v1/workers", "POST",
                    {"id": WORKER_ID, "label": "GitHub Actions worker",
                     "host": "github-actions", "capabilities": CAPABILITIES,
                     "enabled": True, "last_seen_at": now()},
                    auth(svc, "resolution=merge-duplicates,return=minimal"))
    print("workers row upsert -> %s %s" % (st, body if st >= 300 else ""))

    if "--enqueue" in sys.argv:
        kind = sys.argv[sys.argv.index("--enqueue") + 1]
        note = "worker smoke test"
        if "--note" in sys.argv:
            note = sys.argv[sys.argv.index("--note") + 1]
        st, body = call("/rest/v1/jobs", "POST",
                        {"kind": kind, "payload": {"note": note, "enqueued_at": now()},
                         "status": "queued", "priority": 5},
                        auth(svc, "return=representation"))
        if st >= 300:
            raise SystemExit("enqueue failed: %s %s" % (st, body))
        print("enqueued %s job %s" % (kind, body[0]["id"]))
        if "--then-run" not in sys.argv:
            return 0

    promote(h)

    st, jobs = call("/rest/v1/rpc/claim_jobs", "POST",
                    {"p_worker": WORKER_ID, "p_limit": 5, "p_skip_kinds": []}, auth(svc))
    if st != 200:
        raise SystemExit("claim_jobs failed: %s %s" % (st, jobs))
    print("claimed %d job(s)" % len(jobs))
    for job in jobs:
        run_job(h, job)

    st, left = call("/rest/v1/jobs?select=kind,status&status=in.(queued,awaiting_approval,needs_browser)",
                    headers=h)
    if st == 200:
        print("waiting: %s" % json.dumps(left))

    # a completed pass: the site shows this instead of guessing whether a worker is alive
    patch(h, "/rest/v1/workers?id=eq.%s" % WORKER_ID, {"last_seen_at": now(), "last_ok_at": now()})
    print("worker stamp written")

    if "--show-last" in sys.argv:
        st, job = call("/rest/v1/jobs?select=id,kind,status,attempts,claimed_by,created_at,"
                       "started_at,finished_at,error,result&order=created_at.desc&limit=1", headers=h)
        print("JOB ROW %s" % json.dumps(job, ensure_ascii=False))
        if st == 200 and job:
            st2, ev = call("/rest/v1/job_events?select=at,event,actor,detail&job_id=eq.%s&order=at"
                           % job[0]["id"], headers=h)
            for e in (ev or []):
                print("JOB EVENT %s" % json.dumps(e, ensure_ascii=False))
        return 0


    return 0


if __name__ == "__main__":
    sys.exit(main())
