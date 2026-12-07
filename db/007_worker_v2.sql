-- 007: the worker consumes the queue the site writes (public.commands), so it
-- needs two extra visible states and the grants to write them back.
alter table public.jobs drop constraint if exists jobs_status_check;
alter table public.jobs add constraint jobs_status_check
  check (status in ('queued','awaiting_approval','needs_browser','claimed','running','succeeded','failed','dead','cancelled'));

alter table public.commands drop constraint if exists commands_status_check;
alter table public.commands add constraint commands_status_check
  check (status in ('queued','active','done','failed','cancelled','awaiting_approval','needs_browser'));

create unique index if not exists jobs_one_per_command on public.jobs (command_id) where command_id is not null;

grant select, insert, update on public.commands to service_role;
grant select, insert on public.command_results to service_role;
grant select on public.projects, public.creative_memory, public.performance_entries,
  public.script_versions, public.scenes, public.production_outputs to service_role;
grant usage, select on all sequences in schema public to service_role;

insert into public.migration_log (source, target_table, action, note)
select '007_worker_v2', 'jobs', 'queue',
       'needs_browser status on jobs and commands; service_role may write the command bridge'
where not exists (select 1 from public.migration_log where source = '007_worker_v2');
