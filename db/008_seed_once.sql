-- 008: the seed in 001 must run exactly once, never on a re-apply.
-- 001 re-inserts any seed project that is missing, minting a new uuid and
-- resurrecting a project the owner deliberately deleted (it happened on the
-- 2026-12-08 01:31 run). This marks the seed as done so the runner can skip it,
-- and records the deletion of the three rows that run re-inserted.
insert into public.migration_log (source, target_table, action, note)
select '001_seed', 'projects', 'seeded',
       'the five starter projects from 001_setup.sql were seeded once; a re-apply must never re-insert them'
where not exists (select 1 from public.migration_log where source = '001_seed');

insert into public.migration_log (source, target_table, action, note)
select '008_seed_once', 'projects', 'guard',
       'seed is one-time; three projects re-inserted by the 2026-12-08 01:31 apply were deleted again (7cbeca97, 6223a931, ace34731)'
where not exists (select 1 from public.migration_log where source = '008_seed_once');
