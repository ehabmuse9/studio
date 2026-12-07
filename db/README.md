# db

SQL files in this folder are applied to the Supabase project by the
`db-migrate` workflow, in name order, one statement per API call.

- `001_setup.sql` - tables, indexes, row level security, helper functions,
  seed rows and a count check at the end.

Every statement is written to be safe to run twice, so a re-run after a
failure converges on the same state instead of duplicating rows.
