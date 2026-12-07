#!/usr/bin/env python3
"""Studio worker. Claims queued jobs from the studio queue and runs the kinds
that need no browser. Every job gets a real terminal state and a job_events log.
Kinds that need a browser session are never claimed; they stay queued."""
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone

REF = os.environ.get("SUPABASE_PROJECT_REF", "pmasbjnnzkfrnqpolnzi")
PAT = os.environ["SUPABASE_ACCESS_TOKEN"]
WORKER_ID = os.environ.get("WORKER_ID", "gh-actions-worker")
BASE = "https://%s.supabase.co" % REF

# kinds this worker refuses: they need a logged-in browser (Flow, Muse, voice)
BROWSER_KINDS = ["flow", "flow_video", "flow_keyframe", "muse", "muse_keyframe",
                 "browser", "voice", "voice_clone", "publish", "upload"]
CAPABILITIES = ["file_check", "status_update", "backup_manifest", "scheduled"]
HANDLED = ["file_check", "status_update", "backup_manifest"]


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
        label = "%s %s" % (k.get("name") or "", k.get("type") or "")
        if "service_role" in label:
            return k["api_key"]
    raise SystemExit("no service role key in project keys")


def auth(svc, prefer=None):
    h = {"apikey": svc, "Authorization": "Bearer " + svc}
    if prefer:
        h["Prefer"] = prefer
    return h


def log_event(h, job_id, name, detail=None):
    st, body = call("/rest/v1/job_events", "POST",
                    {"job_id": job_id, "event": name, "actor": WORKER_ID, "detail": detail or {}},
                    auth(h, "return=minimal"))
    print("  event %s -> %s %s" % (name, st, body if st >= 300 else ""))


def finish(h, job_id, status, result=None, error=None):
    body = {"status": status, "finished_at": now(), "updated_at": now()}
    if result is not None:
        body["result"] = result
    if error is not None:
        body["error"] = error
    st, out = call("/rest/v1/jobs?id=eq.%s" % job_id, "PATCH", body, auth(h, "return=minimal"))
    print("  terminal state %s -> %s %s" % (status, st, out if st >= 300 else ""))


def rows(h, path):
    st, body = call(path, headers=h)
    if st != 200:
        raise RuntimeError("read %s failed: %s %s" % (path, st, body))
    return body


def job_file_check(h, payload):
    assets = rows(h, "/rest/v1/assets?select=id,name,drive_url,legacy_id,protection")
    ident = rows(h, "/rest/v1/identity_assets?select=id,label,drive_url,protection")
    return {
        "assets_checked": len(assets),
        "assets_missing_drive_url": [a["id"] for a in assets if not a.get("drive_url")],
        "assets_missing_legacy_id": [a["id"] for a in assets if not a.get("legacy_id")],
        "identity_checked": len(ident),
        "identity_missing_drive_url": [a["id"] for a in ident if not a.get("drive_url")],
        "checked_at": now(),
    }


def job_status_update(h, payload):
    tables = ["projects", "assets", "identity_assets", "ideas", "script_versions",
              "scenes", "production_outputs", "creative_memory", "performance_entries"]
    counts = {}
    for t in tables:
        counts[t] = len(rows(h, "/rest/v1/%s?select=id" % t))
    queued = rows(h, "/rest/v1/jobs?select=id,kind,status&status=in.(queued,awaiting_approval)")
    return {"counts": counts, "waiting_jobs": len(queued),
            "waiting_kinds": sorted({j["kind"] for j in queued}), "at": now()}


def job_backup_manifest(h, payload):
    # the encrypted dump is its own workflow; this records what a restore would need
    counts = {}
    for t in ("projects", "assets", "identity_assets", "jobs", "job_events", "migration_log"):
        counts[t] = len(rows(h, "/rest/v1/%s?select=id" % t))
    return {"table_rows": counts, "encrypted_backup": "workflow db-backup-encrypted, daily 03:17 UTC",
            "at": now()}


HANDLERS = {"file_check": job_file_check, "status_update": job_status_update,
            "backup_manifest": job_backup_manifest}


def run_job(h, job):
    jid, kind = job["id"], job["kind"]
    print("job %s kind=%s attempts=%s" % (jid, kind, job.get("attempts")))
    st, ok = call("/rest/v1/rpc/heartbeat_job", "POST",
                  {"p_job": jid, "p_worker": WORKER_ID}, auth(h))
    print("  heartbeat -> %s %s" % (st, ok))
    log_event(h, jid, "running", {"kind": kind, "host": "github-actions"})
    try:
        if kind not in HANDLERS:
            raise ValueError("kind not handled by this worker: %s" % kind)
        result = HANDLERS[kind](h, job.get("payload") or {})
        finish(h, jid, "succeeded", result=result)
        log_event(h, jid, "succeeded", {"result_keys": sorted(result)})
        print("  RESULT %s" % json.dumps(result))
    except Exception as exc:  # record the failure on the job, never swallow it
        msg = ("%s: %s" % (type(exc).__name__, exc))[:500]
        finish(h, jid, "failed", error=msg)
        log_event(h, jid, "failed", {"error": msg})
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

    if "--show-last" in sys.argv:
        st, job = call("/rest/v1/jobs?select=id,kind,status,attempts,claimed_by,created_at,started_at,finished_at,error,result&order=created_at.desc&limit=1", headers=h)
        print("JOB ROW %s" % json.dumps(job))
        if st == 200 and job:
            st2, ev = call("/rest/v1/job_events?select=at,event,actor,detail&job_id=eq.%s&order=at" % job[0]["id"], headers=h)
            for e in (ev or []):
                print("JOB EVENT %s" % json.dumps(e))
        return 0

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

    st, jobs = call("/rest/v1/rpc/claim_jobs", "POST",
                    {"p_worker": WORKER_ID, "p_limit": 5, "p_skip_kinds": BROWSER_KINDS}, auth(svc))
    if st != 200:
        raise SystemExit("claim_jobs failed: %s %s" % (st, jobs))
    print("claimed %d job(s)" % len(jobs))
    for job in jobs:
        run_job(h, job)

    st, left = call("/rest/v1/jobs?select=kind,status&status=in.(queued,awaiting_approval)", headers=h)
    if st == 200:
        print("still waiting (not claimed by this worker): %s" % json.dumps(left))
    return 0


if __name__ == "__main__":
    sys.exit(main())
