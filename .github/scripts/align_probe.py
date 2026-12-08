"""Forced-alignment probe: are the word boundaries a measurement of the signal, or
still the recogniser's guess?

Takes the words the studio already stored for a take, aligns them to the audio with
torchaudio's MMS_FA CTC aligner, then measures both the stored (whisper) boundaries
and the aligned ones against the waveform onset of the same word. Prints median and
p90 error in milliseconds. Writes nothing to the database and touches no queue.
"""
import json
import os
import resource
import statistics
import subprocess
import time
import urllib.request

REF = os.environ.get("SUPABASE_PROJECT_REF", "pmasbjnnzkfrnqpolnzi")
TOKEN = os.environ["SUPABASE_ACCESS_TOKEN"]
TAKE_ID = os.environ.get("TAKE_ID", "b79bd9e6-b1a4-4694-9746-3acca1046e60")
TAKE = os.environ.get("TAKE_PATH", "ehab/3edcf19f-20be-40d0-a293-3f58ce9ca91b/1796732616269-project001-take.ogg")
SAMPLE = int(os.environ.get("SAMPLE", "40"))


def get(url, headers):
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=180) as r:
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
hdr = {"Authorization": "Bearer " + key, "apikey": key}

audio = get(base + "/storage/v1/object/voice/" + TAKE, hdr)
open("/tmp/take.ogg", "wb").write(audio)
print("downloaded bytes:", len(audio))

rows = json.loads(get(base + "/rest/v1/voice_takes?select=id,words,transcript_source&id=eq.%s" % TAKE_ID, hdr))
if not rows:
    raise SystemExit("take not found: " + TAKE_ID)
words = rows[0].get("words") or []
if not words:
    raise SystemExit("take has no stored words; run transcribe first")
print("stored words:", len(words), "source:", rows[0].get("transcript_source"))

subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", "/tmp/take.ogg", "-ac", "1", "-ar", "16000",
                "/tmp/take16.wav"], check=True)

import torch
import torchaudio
import uroman

t0 = time.time()
bundle = torchaudio.pipelines.MMS_FA
model = bundle.get_model().eval()
tokenizer = bundle.get_tokenizer()
aligner = bundle.get_aligner()
import array as _array
import wave as _wave

with _wave.open("/tmp/take16.wav", "rb") as _wf:
    sr = _wf.getframerate()
    _raw = _wf.readframes(_wf.getnframes())
_pcm = _array.array("h")
_pcm.frombytes(_raw)
wav = torch.tensor(_pcm, dtype=torch.float32).unsqueeze(0) / 32768.0
if sr != bundle.sample_rate:
    wav = torchaudio.functional.resample(wav, sr, bundle.sample_rate)
if wav.shape[0] > 1:
    wav = wav.mean(dim=0, keepdim=True)
t_load = time.time() - t0

romanizer = uroman.Uroman()
t1 = time.time()
with torch.inference_mode():
    emission, _ = model(wav)
t_emit = time.time() - t1

rom_words = []
for w in words:
    try:
        rom = romanizer.romanize_string(w["w"]).lower()
    except Exception:
        rom = ""
    rom = "".join(ch for ch in rom if ch.isalpha() or ch == "'")
    rom_words.append(rom or "a")

token_lists = tokenizer(rom_words)
token_lists = [(toks if toks else tokenizer(["a"])[0]) for toks in token_lists]
t2 = time.time()
# the aligner takes one token list per word and returns one span list per word
spans_per_word = aligner(emission[0], token_lists)
t_align = time.time() - t2

sec_per_frame = (wav.shape[1] / float(bundle.sample_rate)) / float(emission.shape[1])

aligned = []
for idx, spans in enumerate(spans_per_word):
    if not spans or idx >= len(words):
        continue
    start = spans[0].start * sec_per_frame
    end = spans[-1].end * sec_per_frame
    aligned.append({"w": words[idx]["w"], "start": round(start, 3), "end": round(end, 3),
                    "whisper_start": words[idx].get("start"), "whisper_end": words[idx].get("end")})

print("aligned words:", len(aligned), "of", len(words))
print("load_seconds", round(t_load, 1), "emit_seconds", round(t_emit, 1), "align_seconds", round(t_align, 1))


# --- measure both against the waveform onset -------------------------------
import array
import math
import wave

with wave.open("/tmp/take16.wav", "rb") as wf:
    nframes = wf.getnframes()
    raw = wf.readframes(nframes)
samples = array.array("h")
samples.frombytes(raw)
hop = 160  # 10 ms
energies = []
for pos in range(0, len(samples) - hop, hop):
    chunk = samples[pos:pos + hop]
    energies.append(sum(float(s) * float(s) for s in chunk) / hop)
if not energies:
    raise SystemExit("no audio energy")
floor = sorted(energies)[max(1, int(len(energies) * 0.2))]
thr = floor * 4.0  # +6 dB over the noise floor


def onset_near(t):
    lo = max(1, int((t - 0.15) / 0.01))
    hi = min(len(energies) - 1, int((t + 0.15) / 0.01))
    for k in range(lo, hi):
        if energies[k] >= thr and energies[k - 1] < thr:
            return k * 0.01
    return None


errs_aligned = []
errs_whisper = []
step = max(1, len(aligned) // SAMPLE)
for w in aligned[::step][:SAMPLE]:
    o = onset_near(float(w["start"]))
    if o is None:
        continue
    errs_aligned.append(abs(float(w["start"]) - o) * 1000.0)
    if w.get("whisper_start") is not None:
        errs_whisper.append(abs(float(w["whisper_start"]) - o) * 1000.0)


def stats(vals):
    if not vals:
        return {"n": 0}
    vals = sorted(vals)
    return {"n": len(vals), "median_ms": round(statistics.median(vals), 1),
            "p90_ms": round(vals[int(len(vals) * 0.9) - 1 if len(vals) > 1 else 0], 1),
            "max_ms": round(vals[-1], 1)}


al = stats(errs_aligned)
wh = stats(errs_whisper)
peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0
print("ALIGNED", json.dumps(al))
print("WHISPER", json.dumps(wh))
print("peak_rss_mb", round(peak, 0))
print("---ALIGNED WORDS---")
print(json.dumps(aligned[:60], ensure_ascii=False))

summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
if summary_path:
    with open(summary_path, "a", encoding="utf-8") as fh:
        fh.write("## Forced-alignment probe\n\n")
        fh.write("| metric | value |\n|---|---|\n")
        fh.write("| words aligned | %d of %d |\n" % (len(aligned), len(words)))
        fh.write("| model load s | %.1f |\n" % t_load)
        fh.write("| emission s | %.1f |\n" % t_emit)
        fh.write("| align s | %.1f |\n" % t_align)
        fh.write("| peak rss mb | %.0f |\n\n" % peak)
        fh.write("### Error against waveform onset (ms)\n\n")
        fh.write("| path | n | median | p90 | max |\n|---|---|---|---|---|\n")
        for name, st in (("forced alignment", al), ("whisper timestamps", wh)):
            fh.write("| %s | %s | %s | %s | %s |\n" % (name, st.get("n"), st.get("median_ms", "-"),
                                                       st.get("p90_ms", "-"), st.get("max_ms", "-")))
        fh.write("\n### First aligned words\n\n")
        fh.write(" ".join("%s %.2f-%.2f" % (w["w"], w["start"], w["end"]) for w in aligned[:40]) + "\n")
