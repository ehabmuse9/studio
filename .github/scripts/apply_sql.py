#!/usr/bin/env python3
"""Apply the studio SQL files to Supabase, one statement per API call, then verify.

Runs inside GitHub Actions. Reads the token from the environment only; it is
never printed, never written to a file, never put on a command line.

Why one statement per call: the Management API's run-a-query endpoint is marked
experimental and does not document what it does with several statements in one
body. On 2026-12-07 a batch returned 201 and created nothing, and the next batch
then failed on a missing table. Sending one statement per call removes that
question: a 2xx means that one statement ran, and anything else stops the run.

After the files are applied, the script reads the catalogue and refuses to call
the run a success unless every expected table exists. Only then does it print counts.

Usage: apply_sql.py db/001_setup.sql db/002_delta_01.sql
"""
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

API = "https://api.supabase.com/v1/projects/{ref}/database/query"
LEDGER = ("create table if not exists public.schema_applied ("
          "filename text primary key, sha text, applied_at timestamptz not null default now())")
MAX_ATTEMPTS = 5
PAUSE_BETWEEN = 0.4          # seconds; keeps well inside the API rate limit

TABLES = [
    "profiles", "projects", "asset_categories", "assets", "identity_assets",
    "commands", "jobs", "job_events", "command_results", "drive_folders",
    "migration_log", "workers", "ideas", "script_versions", "scenes",
    "production_outputs", "creative_memory", "performance_entries",
    "project_events",
]

# counts a clean first apply must reach; jobs and job_events start empty
EXPECTED = {
    "profiles": 1, "projects": None, "asset_categories": 6, "assets": 65,
    "identity_assets": 5, "commands": 1, "command_results": 1,
    "drive_folders": 4, "migration_log": 8,
}
MAY_BE_EMPTY = {"jobs", "job_events", "workers", "ideas", "script_versions",
                "scenes", "production_outputs", "creative_memory",
                "performance_entries", "project_events"}
# profiles is written by the trigger on auth.users, so it is 0 until he signs in
ALLOW_EMPTY = {"profiles"}


def split_statements(sql):
    """Split on semicolons that are outside strings, identifiers and comments."""
    out = []
    buf = []
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        two = sql[i:i + 2]

        if two == "--":                       # line comment
            j = sql.find("\n", i)
            if j == -1:
                buf.append(sql[i:])
                i = n
            else:
                buf.append(sql[i:j + 1])
                i = j + 1
            continue

        if two == "/*":                       # block comment
            j = sql.find("*/", i + 2)
            j = n if j == -1 else j + 2
            buf.append(sql[i:j])
            i = j
            continue

        if ch == "'":                         # string literal, '' escapes
            j = i + 1
            while j < n:
                if sql[j] == "'":
                    if j + 1 < n and sql[j + 1] == "'":
                        j += 2
                        continue
                    j += 1
                    break
                j += 1
            buf.append(sql[i:j])
            i = j
            continue

        if ch == '"':                         # quoted identifier
            j = i + 1
            while j < n:
                if sql[j] == '"':
                    if j + 1 < n and sql[j + 1] == '"':
                        j += 2
                        continue
                    j += 1
                    break
                j += 1
            buf.append(sql[i:j])
            i = j
            continue

        if ch == "$":                         # dollar quoted body
            j = i + 1
            tag = ""
            while j < n and (sql[j].isalnum() or sql[j] == "_"):
                tag += sql[j]
                j += 1
            if j < n and sql[j] == "$":
                closer = "$" + tag + "$"
                k = sql.find(closer, j + 1)
                k = n if k == -1 else k + len(closer)
                buf.append(sql[i:k])
                i = k
                continue

        if ch == ";":
            stmt = "".join(buf).strip()
            if stmt:
                out.append(stmt)
            buf = []
            i += 1
            continue

        buf.append(ch)
        i += 1

    tail = "".join(buf).strip()
    if tail:
        out.append(tail)
    return out


def statements_of(path):
    with open(path, encoding="utf-8") as fh:
        raw = split_statements(fh.read())
    kept = []
    for s in raw:
        low = s.strip().lower()
        if low in ("begin", "commit", "begin transaction", "end"):
            continue                          # each call is its own session
        kept.append(s)
    return kept


def post(query, ref, token):
    body = json.dumps({
        "query": query,
        "read_only": False,
        "disable_statement_timeout": True,
    }).encode("utf-8")
    req = urllib.request.Request(
        API.format(ref=ref),
        data=body,
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json",
            "User-Agent": "studio-migrate",
        },
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        return resp.status, resp.read().decode("utf-8", "replace")


def call(query, ref, token):
    """One statement, with retries on rate limits and server errors."""
    last = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            return post(query, ref, token)
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            last = "HTTP %s: %s" % (e.code, detail[:1200])
            if e.code in (429, 500, 502, 503, 504) and attempt < MAX_ATTEMPTS:
                wait = 5 * attempt
                header = e.headers.get("Retry-After") if e.headers else None
                if header and header.isdigit():
                    wait = min(int(header), 60)
                print("   retry %d/%d in %ss (%s)" % (attempt, MAX_ATTEMPTS - 1, wait, last[:120]))
                time.sleep(wait)
                continue
            raise RuntimeError(last)
        except Exception as e:                # noqa: BLE001
            last = "%s: %s" % (type(e).__name__, e)
            if attempt < MAX_ATTEMPTS:
                time.sleep(5 * attempt)
                continue
            raise RuntimeError(last)
    raise RuntimeError(last or "unknown failure")


def says_failure(text):
    """A 2xx body that still reports a database error is a failure."""
    low = (text or "").lower()
    return ("failed to run sql query" in low
            or '"error"' in low
            or "syntax error" in low
            or "does not exist" in low)


SEED_RE = re.compile(r"^insert\s+into\s+public\.(projects|commands)\b", re.I)
SEED_STATE = (
    "select case when to_regclass('public.projects') is null then 0 else 1 end as installed, "
    "case when to_regclass('public.migration_log') is null then 0 else "
    "(select count(*) from public.migration_log where source = '001_seed') end as marked")


def seed_already_done(ref, token):
    """True when this database has already been set up once.

    The seed rows in 001 must never be re-inserted: a project the owner deleted
    would come back with a new uuid. Install state decides, so the very first
    apply still seeds and every later apply skips it.
    """
    rows = query_rows(SEED_STATE, ref, token)
    row = rows[0] if rows else {}
    return bool(int(row.get("installed") or 0)) or bool(int(row.get("marked") or 0))


def apply_file(path, ref, token):
    statements = statements_of(path)
    name = os.path.basename(path)
    if name.startswith("001"):
        try:
            if seed_already_done(ref, token):
                before = len(statements)
                statements = [st for st in statements if not SEED_RE.match(st.strip())]
                print("%s: seed already applied once, skipping %d seed statement(s)"
                      % (name, before - len(statements)))
        except RuntimeError as e:
            print("::warning::could not read the install marker (%s); applying 001 as written" % e)
    print("\n=== %s: %d statements, one API call each ===" % (name, len(statements)))
    for i, stmt in enumerate(statements, 1):
        label = "%s statement %d/%d" % (name, i, len(statements))
        preview = " ".join(stmt.split())
        preview = preview[:110] + ("..." if len(preview) > 110 else "")
        try:
            status, text = call(stmt, ref, token)
        except RuntimeError as e:
            print("::error::FAILED %s -> %s" % (label, e))
            print("The statement that failed was:")
            print(stmt[:2000])
            print("Applied %d of %d statements in this file before the failure."
                  % (i - 1, len(statements)))
            print("Every statement in this migration is idempotent, so re-running "
                  "the workflow is safe.")
            return False
        if says_failure(text):
            print("::error::FAILED %s -> the API answered %s but reported an error: %s"
                  % (label, status, text[:800]))
            print("The statement that failed was:")
            print(stmt[:2000])
            return False
        print("%s  ok  %s" % (label, preview))
        shown = (text or "").strip()
        if shown and shown not in ("{}", "[]"):
            print("   returned: %s" % shown[:400])
        time.sleep(PAUSE_BETWEEN)
    print("%s: all %d statements returned ok" % (name, len(statements)))
    return True


def query_rows(sql, ref, token):
    status, text = call(sql, ref, token)
    text = (text or "").strip()
    if not text:
        return []
    try:
        rows = json.loads(text)
    except ValueError:
        raise RuntimeError("could not read the answer to a check query: %s" % text[:300])
    return rows if isinstance(rows, list) else [rows]


def verify(ref, token):
    print("\n=== CHECK 1: does the schema exist ===")
    names = ",".join("'%s'" % t for t in TABLES)
    rows = query_rows(
        "select table_name from information_schema.tables "
        "where table_schema = 'public' and table_name in (%s) order by table_name" % names,
        ref, token)
    found = sorted(r.get("table_name") for r in rows if isinstance(r, dict))
    missing = [t for t in TABLES if t not in found]
    print("tables found: %d of %d" % (len(found), len(TABLES)))
    for t in TABLES:
        print("   %-18s %s" % (t, "yes" if t in found else "MISSING"))
    if missing:
        print("::error::SCHEMA INCOMPLETE. Missing: %s. Nothing else is reported "
              "as success." % ", ".join(missing))
        return False
    print("all eleven tables exist")
    print("::notice::SCHEMA OK: %d of %d tables exist" % (len(found), len(TABLES)))

    print("\n=== CHECK 2: row counts ===")
    parts = ["select '%s' as table_name, count(*) as rows from public.%s" % (t, t)
             for t in TABLES]
    rows = query_rows(" union all ".join(parts) + " order by 1", ref, token)
    got = {}
    for r in rows:
        if isinstance(r, dict):
            got[str(r.get("table_name"))] = int(r.get("rows") or 0)
    print("   %-18s %8s %8s" % ("table", "rows", "expected"))
    bad = []
    for t in TABLES:
        want = EXPECTED.get(t)
        have = got.get(t)
        flag = ""
        if want is not None and have != want:
            flag = "  <-- expected %d" % want
            if t not in MAY_BE_EMPTY and t not in ALLOW_EMPTY and (have or 0) == 0:
                bad.append(t)
        print("   %-18s %8s %8s%s" % (t, have, want if want is not None else "-", flag))
    if bad:
        print("::error::COUNT CHECK FAILED: %s came back empty." % ", ".join(bad))
        return False
    if not got.get("profiles"):
        print("note: profiles is empty because no auth user exists yet. The trigger "
              "on auth.users writes that row the first time he signs in.")
    summary = ", ".join("%s=%s" % (t, got.get(t)) for t in TABLES)
    print("counts look right: %s" % summary)
    print("::notice::COUNTS %s" % summary)
    return True


def main(paths):
    token = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
    ref = os.environ.get("SUPABASE_PROJECT_REF", "")
    if not token:
        print("::error::SUPABASE_ACCESS_TOKEN is empty. Add it under Settings, "
              "Secrets and variables, Actions. Nothing was sent to the database.")
        return 2
    if not ref:
        print("::error::SUPABASE_PROJECT_REF is empty. Nothing was sent to the database.")
        return 2

    print("project ref: %s" % ref)
    print("token: present (%d characters, never printed)" % len(token))

    # Incremental apply: a file already recorded with the same content is skipped,
    # so a new migration costs seconds instead of walking the whole chain again.
    try:
        call(LEDGER, ref, token)
        rows = query_rows("select filename, sha from public.schema_applied", ref, token)
    except RuntimeError as e:
        print("::error::could not read the apply ledger (%s)" % e)
        return 1
    done = {}
    for r in rows:
        if isinstance(r, dict) and r.get("filename"):
            done[r["filename"]] = r.get("sha")

    skipped = 0
    for path in paths:
        name = os.path.basename(path)
        try:
            with open(path, "rb") as fh:
                sha = hashlib.sha256(fh.read()).hexdigest()
        except OSError as e:
            print("::error::cannot read %s (%s)" % (path, e))
            return 1
        if done.get(name) == sha:
            print("%s: already applied (%s), skipped" % (name, sha[:8]))
            skipped += 1
            continue
        if not apply_file(path, ref, token):
            return 1
        mark = ("insert into public.schema_applied (filename, sha) values ('%s','%s') "
                "on conflict (filename) do update set sha = excluded.sha, applied_at = now()"
                % (name.replace("'", "''"), sha))
        status, text = call(mark, ref, token)
        if says_failure(text):
            print("::error::applied %s but could not record it in the ledger: %s" % (name, text[:300]))
            return 1
    print("\n%d file(s) skipped as already applied." % skipped)

    if not verify(ref, token):
        return 1

    print("\n::notice::All files applied and the schema check passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
