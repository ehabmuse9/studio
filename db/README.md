# db

SQL files in this folder are applied to the Supabase project by the
`db-migrate` workflow, in name order, one statement per API call.

- `001_setup.sql` - tables, indexes, row level security, helper functions,
  seed rows and a count check at the end.

Every statement is written to be safe to run twice, so a re-run after a
failure converges on the same state instead of duplicating rows.

## Command kinds

`public.commands.kind` is constrained by `commands_kind_check` to exactly
`idea`, `critique`, `polish`, `stills`, `flow`, `voice`, `publish`.

`status_update`, `file_check`, `backup_manifest` and `housekeeping` are
job-only kinds handled by the worker; they are not valid command kinds. A
button that inserts one of them into `public.commands` is rejected by the
table with SQLSTATE 23514 before the worker ever sees it.

## The worker runs in Postgres

Since `014_worker_in_db.sql`, `pg_cron` calls `public.worker_pass()` every
minute, so a queued command is picked up within about a minute instead of
waiting for the GitHub Actions cron. That cron (`worker.yml`) stays as a
slow backup at every 5 minutes. Both sides claim jobs atomically, so a job
can never be executed twice.

## Known issue: db-migrate can hang (2026-12-08)

Run #20 (commit ab657ad, db/015) sat on the step "Apply db/*.sql in name order" for over nine minutes and never finished.
It was cancelled, and db/015 was applied through the Supabase SQL editor instead. Verified afterwards in the database:
oauth_states, oauth_tokens, consume_oauth_state(text) and tiktok_status() all exist.

Until the hang is diagnosed, do not assume a pushed migration was applied because the push happened.
Read the db-migrate run itself, and apply the file through the SQL editor if the step is stuck.
