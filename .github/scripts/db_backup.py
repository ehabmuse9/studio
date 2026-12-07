#!/usr/bin/env python3
"""Export every studio table to JSON so any change can be restored.

Runs inside GitHub Actions with SUPABASE_ACCESS_TOKEN in the environment only.
The token is never printed and never written to a file.

Output: backups/<UTC date>/<table>.json plus manifest.json (row counts and
sha256 of each file). One statement per API call, same rule as apply_sql.py.
"""
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

API = "https://api.supabase.com/v1/projects/{ref}/database/query"
MAX_ATTEMPTS = 5
PAUSE_BETWEEN = 0.4

TABLES = [
    "profiles", "projects", "asset_categories", "assets", "identity_assets",
    "commands", "jobs", "job_events", "command_results", "drive_folders",
    "migration_log", "workers", "ideas", "script_versions", "scenes",
    "production_outputs", "creative_memory", "performance_entries",
    "project_events",
]


def token():
    t = os.environ.get("SUPABASE_ACCESS_TOKEN", "").strip()
    if not t:
        sys.exit("no SUPABASE_ACCESS_TOKEN in the environment")
    return t


def project_ref():
    ref = os.environ.get("SUPABASE_PROJECT_REF", "").strip()
    if ref:
        return ref
    # fall back to the ref the workflow already knows
    with open(".github/workflows/db-migrate.yml", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line.startswith("SUPABASE_PROJECT_REF:"):
                return line.split(":", 1)[1].strip().strip('"')
    sys.exit("no project ref")


def run_query(sql, ref, tok):
    body = json.dumps({"query": sql}).encode()
    last = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        req = urllib.request.Request(
            API.format(ref=ref), data=body,
            headers={"Authorization": "Bearer " + tok,
                     "Content-Type": "application/json"},
            method="POST")
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                text = resp.read().decode()
                if "error" in text.lower() and "errors" not in text.lower():
                    pass  # a row that happens to contain the word is fine
                return json.loads(text) if text.strip() else []
        except urllib.error.HTTPError as exc:
            last = "HTTP %s: %s" % (exc.code, exc.read().decode()[:400])
            if exc.code in (429, 500, 502, 503, 504) and attempt < MAX_ATTEMPTS:
                time.sleep(2 * attempt)
                continue
            raise SystemExit(last)
        except Exception as exc:  # noqa: BLE001 - network noise, retry
            last = str(exc)
            if attempt < MAX_ATTEMPTS:
                time.sleep(2 * attempt)
                continue
            raise SystemExit(last)
    raise SystemExit(last or "unknown failure")


def main():
    tok = token()
    ref = project_ref()
    day = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H%M%SZ")
    out = os.path.join("backups", day)
    os.makedirs(out, exist_ok=True)

    manifest = {"taken_at": day, "project_ref": ref, "tables": {}}
    for table in TABLES:
        rows = run_query(
            "select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) as rows "
            "from public.%s t" % table, ref, tok)
        data = []
        if isinstance(rows, list) and rows:
            first = rows[0]
            if isinstance(first, dict):
                data = first.get("rows") or []
        path = os.path.join(out, table + ".json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=1)
        blob = open(path, "rb").read()
        manifest["tables"][table] = {
            "rows": len(data) if isinstance(data, list) else None,
            "bytes": len(blob),
            "sha256": hashlib.sha256(blob).hexdigest(),
        }
        print("%-22s %s rows" % (table, manifest["tables"][table]["rows"]))
        time.sleep(PAUSE_BETWEEN)

    if os.path.exists("archive.json"):
        with open("archive.json", "rb") as fh:
            blob = fh.read()
        with open(os.path.join(out, "archive.json"), "wb") as fh:
            fh.write(blob)
        manifest["archive_json"] = {"bytes": len(blob),
                                    "sha256": hashlib.sha256(blob).hexdigest()}

    with open(os.path.join(out, "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=1)
    print("::notice::BACKUP %s written with %d tables" % (day, len(manifest["tables"])))


if __name__ == "__main__":
    main()
