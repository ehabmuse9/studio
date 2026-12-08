"""ASR probe: does faster-whisper medium fit on the Actions runner, and does it
hear his Egyptian Arabic correctly? Reads the take straight from storage.
Prints runtime, peak memory and the transcript with word timings. Writes nothing
to the database and touches no queue."""
import json, os, resource, sys, time, urllib.request

REF = os.environ.get("SUPABASE_PROJECT_REF", "pmasbjnnzkfrnqpolnzi")
TOKEN = os.environ["SUPABASE_ACCESS_TOKEN"]
TAKE = os.environ.get("TAKE_PATH", "ehab/3edcf19f-20be-40d0-a293-3f58ce9ca91b/1796732616269-project001-take.ogg")
MODEL = os.environ.get("ASR_MODEL", "medium")

def get(url, headers):
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()

def service_key():
    raw = get("https://api.supabase.com/v1/projects/%s/api-keys?reveal=true" % REF,
              {"Authorization": "Bearer " + TOKEN})
    for k in json.loads(raw):
        if "service_role" in ("%s %s" % (k.get("name") or "", k.get("type") or "")):
            return k["api_key"]
    raise SystemExit("no service_role key")

key = service_key()
base = "https://%s.supabase.co" % REF
audio = get(base + "/storage/v1/object/voice/" + TAKE, {"Authorization": "Bearer " + key})
open("/tmp/take.ogg", "wb").write(audio)
print("downloaded bytes:", len(audio))

# Bias the recogniser toward his own words: the script he recorded is the best
# prompt we have. Read it with the service key, never hard-coded in the repo.
PROJECT = os.environ.get("ASR_PROJECT_ID", "3edcf19f-20be-40d0-a293-3f58ce9ca91b")
prompt = os.environ.get("ASR_PROMPT", "")
if not prompt and PROJECT:
    try:
        rows = json.loads(get(base + "/rest/v1/script_versions?select=body&project_id=eq." + PROJECT +
                              "&order=version.desc&limit=1",
                              {"apikey": key, "Authorization": "Bearer " + key}))
        if rows:
            prompt = (rows[0].get("body") or "")[:900]
    except Exception as e:
        print("script fetch failed:", e)
print("prompt_chars", len(prompt))


from faster_whisper import WhisperModel
t0 = time.time()
model = WhisperModel(MODEL, device="cpu", compute_type="int8", download_root=os.path.expanduser("~/.cache/whisper"))
t_load = time.time() - t0
t1 = time.time()
segments, info = model.transcribe("/tmp/take.ogg", language="ar", beam_size=5,
                                  word_timestamps=True, vad_filter=False,
                                  initial_prompt=(prompt or None))
segs = []
words = []
for s in segments:
    segs.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()})
    for w in (s.words or []):
        words.append({"w": w.word, "s": round(w.start, 2), "e": round(w.end, 2)})
t_run = time.time() - t1
peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0
print("MODEL", MODEL)
print("load_seconds", round(t_load, 1))
print("audio_seconds", round(info.duration, 2))
print("transcribe_seconds", round(t_run, 1))
print("realtime_factor", round(t_run / max(info.duration, 1), 2))
print("peak_rss_mb", round(peak, 0))
print("words", len(words))
print("---TRANSCRIPT---")
print(" ".join(s["text"] for s in segs))
print("---SEGMENTS---")
print(json.dumps(segs, ensure_ascii=False, indent=1))
print("---WORDS---")
print(json.dumps(words, ensure_ascii=False))

# Also publish the numbers and the transcript as a job summary, so they can be
# read without downloading logs.
summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
if summary_path:
    with open(summary_path, "a", encoding="utf-8") as fh:
        fh.write("## ASR probe\n\n")
        fh.write("| metric | value |\n|---|---|\n")
        fh.write("| model | %s |\n" % MODEL)
        fh.write("| prompt chars | %d |\n" % len(prompt))
        fh.write("| audio seconds | %.2f |\n" % info.duration)
        fh.write("| load seconds | %.1f |\n" % t_load)
        fh.write("| transcribe seconds | %.1f |\n" % t_run)
        fh.write("| realtime factor | %.2f |\n" % (t_run / max(info.duration, 1)))
        fh.write("| peak rss mb | %.0f |\n" % peak)
        fh.write("| words | %d |\n\n" % len(words))
        fh.write("### Transcript\n\n")
        fh.write(" ".join(x["text"] for x in segs) + "\n\n")
        fh.write("### Words\n\n")
        fh.write(" ".join(w["w"].strip() for w in words) + "\n")
