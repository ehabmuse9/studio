#!/usr/bin/env python3
"""Apply the studio SQL files to the Supabase project through the Management API.

Runs inside GitHub Actions. Reads the token from the environment only; it is
never printed, never written to a file, never put on a command line.

Usage: apply_sql.py db/001_setup.sql db/002_delta_01.sql
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

API = "https://api.supabase.com/v1/projects/{ref}/database/query"
CHUNK_BYTES = 18000
MAX_ATTEMPTS = 3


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


def chunks_for(sql, limit=CHUNK_BYTES):
    statements = split_statements(sql)
    kept = []
    for s in statements:
        low = s.strip().lower()
        if low in ("begin", "commit", "begin transaction"):
            continue                          # each call is its own session
        kept.append(s)
    chunks = []
    cur = []
    size = 0
    for s in kept:
        b = len(s.encode("utf-8")) + 2
        if cur and size + b > limit:
            chunks.append(";\n".join(cur) + ";")
            cur = []
            size = 0
        cur.append(s)
        size += b
    if cur:
        chunks.append(";\n".join(cur) + ";")
    return kept, chunks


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

    total_ok = 0
    for path in paths:
        with open(path, encoding="utf-8") as fh:
            sql = fh.read()
        statements, chunks = chunks_for(sql)
        print("\n=== %s: %d statements, %d chunks ===" % (path, len(statements), len(chunks)))
        for idx, chunk in enumerate(chunks, 1):
            label = "%s chunk %d/%d" % (path, idx, len(chunks))
            last = None
            for attempt in range(1, MAX_ATTEMPTS + 1):
                try:
                    status, text = post(chunk, ref, token)
                    last = None
                    break
                except urllib.error.HTTPError as e:
                    detail = e.read().decode("utf-8", "replace")
                    last = "HTTP %s: %s" % (e.code, detail[:1500])
                    if e.code in (429, 500, 502, 503, 504) and attempt < MAX_ATTEMPTS:
                        wait = 5 * attempt
                        print("%s: %s, retrying in %ss" % (label, last, wait))
                        time.sleep(wait)
                        continue
                    break
                except Exception as e:            # noqa: BLE001
                    last = "%s: %s" % (type(e).__name__, e)
                    if attempt < MAX_ATTEMPTS:
                        time.sleep(5 * attempt)
                        continue
                    break
            if last is not None:
                print("::error::FAILED %s -> %s" % (label, last))
                print("Applied %d chunk(s) before this failure. Every statement in this "
                      "migration is idempotent, so fixing the cause and running it again "
                      "is safe." % (idx - 1))
                return 1
            total_ok += 1
            shown = (text or "").strip()
            print("%s: ok (%d bytes returned)" % (label, len(shown)))
            if shown and shown != "[]":
                print(shown[:2000])
            time.sleep(1)

    print("\nAll done: %d chunk(s) applied without error." % total_ok)
    print("The row counts above are the check. Compare them with the expected numbers.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
