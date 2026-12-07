-- 006: the GitHub Actions worker runs with the service role key, so it has no
-- auth.uid(). This lets it use the existing claim path without weakening it,
-- and lets it skip job kinds that need a real browser session.
create or replace function public.is_worker_session()
returns boolean language sql stable as $fn$
  select coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role', '') = 'service_role';
$fn$;

create or replace function public.claim_jobs(p_worker text, p_limit integer default 5, p_skip_kinds text[] default null)
returns setof public.jobs language plpgsql security definer set search_path = public as $fn$
declare v_ids uuid[];
begin
  if not (public.is_worker() or public.is_owner() or public.is_worker_session()) then
    raise exception 'not allowed to claim jobs';
  end if;
  select array_agg(s.id) into v_ids from (
    select j.id from public.jobs j
    where j.status = 'queued' and j.run_after <= now()
      and (j.requires_approval = false or j.approved_at is not null)
      and (p_skip_kinds is null or not (j.kind = any(p_skip_kinds)))
    order by j.priority desc, j.created_at
    limit greatest(1, least(coalesce(p_limit, 5), 25))
    for update skip locked
  ) s;
  if v_ids is null then return; end if;
  update public.jobs j set status = 'claimed', claimed_by = p_worker, claimed_at = now(),
    lease_expires_at = now() + interval '10 minutes', attempts = j.attempts + 1, updated_at = now()
  where j.id = any(v_ids);
  insert into public.job_events (job_id, event, actor) select unnest(v_ids), 'claimed', p_worker;
  return query select * from public.jobs where id = any(v_ids);
end $fn$;

create or replace function public.heartbeat_job(p_job uuid, p_worker text)
returns boolean language plpgsql security definer set search_path = public as $fn$
declare n integer;
begin
  if not (public.is_worker() or public.is_owner() or public.is_worker_session()) then
    raise exception 'not allowed to heartbeat jobs';
  end if;
  update public.jobs set status = case when status = 'claimed' then 'running' else status end,
    started_at = coalesce(started_at, now()), lease_expires_at = now() + interval '10 minutes', updated_at = now()
  where id = p_job and claimed_by = p_worker and status in ('claimed','running');
  get diagnostics n = row_count;
  if n > 0 then insert into public.job_events (job_id, event, actor) values (p_job, 'heartbeat', p_worker); end if;
  return n > 0;
end $fn$;

insert into public.migration_log (source, target_table, action, note)
select '006_worker', 'jobs', 'queue',
       'service role worker may claim and heartbeat through the existing functions; claim_jobs skips kinds that need a browser session'
where not exists (select 1 from public.migration_log where source = '006_worker');

grant execute on function public.is_worker_session() to service_role;
grant execute on function public.claim_jobs(text, integer, text[]) to service_role;
grant execute on function public.heartbeat_job(uuid, text) to service_role;

-- the worker authenticates as service_role; it needs exactly the tables it uses
grant select, insert, update on public.workers, public.jobs to service_role;
grant select, insert on public.job_events to service_role;
grant usage, select on all sequences in schema public to service_role;
grant select on public.projects, public.assets, public.identity_assets,
  public.ideas, public.script_versions, public.scenes, public.production_outputs,
  public.creative_memory, public.performance_entries, public.migration_log,
  public.commands, public.command_results to service_role;
