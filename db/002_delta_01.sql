-- =====================================================================
-- STUDIO ON SUPABASE - delta 01
-- Run this AFTER studio_supabase_setup.sql. Paste the whole file, Run.
-- Safe to run twice.
--
-- What it adds:
--   1. how each file is actually protected, per file (assets + identity)
--   2. approval gates on jobs: risk, requires_approval, who approved and when
--   3. a workers table, so the studio can show whether a real worker is alive
--   4. a guard so only the owner can approve a job or change its risk
--   5. claim_jobs now refuses to hand out a job that still needs approval
--   6. approve_job(), callable by the owner only
-- =====================================================================

begin;

-- 1. real protection state per file
alter table public.assets
  add column if not exists protection text not null default 'link'
  check (protection in ('link','drive_private','storage_signed','worker_proxy'));

alter table public.assets
  add column if not exists storage_path text;

alter table public.identity_assets
  add column if not exists protection text not null default 'link'
  check (protection in ('link','drive_private','storage_signed','worker_proxy'));

alter table public.identity_assets
  add column if not exists storage_path text;

-- these 70 files are private to his account already (checked: one owner
-- permission each, shared = false, anonymous access lands on the Google sign-in
-- page), so the honest value is drive_private, not link. Runs once.
update public.assets set protection = 'drive_private'
 where protection = 'link'
   and not exists (select 1 from public.migration_log where source = 'drive:permissions' and target_table = 'assets');

update public.identity_assets set protection = 'drive_private'
 where protection = 'link'
   and not exists (select 1 from public.migration_log where source = 'drive:permissions' and target_table = 'identity_assets');

insert into public.migration_log (source, legacy_id, target_table, action, note)
select 'drive:permissions', '70', 'assets', 'verified',
       '65 library files and 5 identity files are private to ehabmuse9@gmail.com (one owner permission each, shared=false); protection set to drive_private'
where not exists (select 1 from public.migration_log where source = 'drive:permissions' and target_table = 'assets');

insert into public.migration_log (source, legacy_id, target_table, action, note)
select 'drive:permissions', '5', 'identity_assets', 'verified',
       'identity files private to ehabmuse9@gmail.com; protection set to drive_private'
where not exists (select 1 from public.migration_log where source = 'drive:permissions' and target_table = 'identity_assets');

comment on column public.assets.protection is
  'link = anyone with the Drive link can open it. drive_private = Drive link sharing removed. storage_signed = bytes in Supabase Storage, served by signed URL. worker_proxy = bytes stay in Drive, fetched by the worker with his Google account.';

-- 2. approval gates
alter table public.jobs
  add column if not exists risk text not null default 'safe'
  check (risk in ('safe','credit','voice','publish'));

alter table public.jobs
  add column if not exists requires_approval boolean not null default false;

alter table public.jobs
  add column if not exists approved_by uuid references auth.users(id) on delete set null;

alter table public.jobs
  add column if not exists approved_at timestamptz;

alter table public.jobs drop constraint if exists jobs_status_check;
alter table public.jobs add constraint jobs_status_check
  check (status in ('queued','awaiting_approval','claimed','running','succeeded','failed','dead','cancelled','needs_browser'));

create index if not exists jobs_awaiting_approval_idx
  on public.jobs (created_at) where status = 'awaiting_approval';

-- 3. workers
create table if not exists public.workers (
  id           text primary key,
  label        text,
  host         text,
  capabilities text[] not null default '{}',
  enabled      boolean not null default true,
  last_seen_at timestamptz,
  created_at   timestamptz not null default now()
);

alter table public.workers enable row level security;
revoke all on public.workers from anon;

drop policy if exists owner_all on public.workers;
create policy owner_all on public.workers
  for all to authenticated using (public.is_owner()) with check (public.is_owner());

drop policy if exists worker_read on public.workers;
create policy worker_read on public.workers
  for select to authenticated using (public.is_worker());

drop policy if exists worker_insert_self on public.workers;
create policy worker_insert_self on public.workers
  for insert to authenticated with check (public.is_worker());

drop policy if exists worker_self_update on public.workers;
create policy worker_self_update on public.workers
  for update to authenticated using (public.is_worker()) with check (public.is_worker());

-- 4. only the owner may approve, or change what a job is allowed to touch
create or replace function public.guard_job_approval()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if public.is_owner() then
    return new;
  end if;
  if new.requires_approval is distinct from old.requires_approval
     or new.approved_by is distinct from old.approved_by
     or new.approved_at is distinct from old.approved_at
     or new.risk is distinct from old.risk then
    raise exception 'only the owner can change approval fields on a job';
  end if;
  return new;
end $fn$;

drop trigger if exists trg_jobs_approval_guard on public.jobs;
create trigger trg_jobs_approval_guard
  before update on public.jobs
  for each row execute function public.guard_job_approval();

-- 5. a job that needs approval is never handed out before it has one
create or replace function public.claim_jobs(p_worker text, p_limit integer default 5)
returns setof public.jobs
language plpgsql security definer set search_path = public as $fn$
declare
  v_ids uuid[];
begin
  if not (public.is_worker() or public.is_owner()) then
    raise exception 'not allowed to claim jobs';
  end if;

  select array_agg(s.id) into v_ids from (
    select j.id
    from public.jobs j
    where j.status = 'queued'
      and j.run_after <= now()
      and (j.requires_approval = false or j.approved_at is not null)
    order by j.priority desc, j.created_at
    limit greatest(1, least(coalesce(p_limit, 5), 25))
    for update skip locked
  ) s;

  if v_ids is null then
    return;
  end if;

  update public.jobs j
     set status = 'claimed',
         claimed_by = p_worker,
         claimed_at = now(),
         lease_expires_at = now() + interval '10 minutes',
         attempts = j.attempts + 1,
         updated_at = now()
   where j.id = any(v_ids);

  insert into public.job_events (job_id, event, actor)
  select unnest(v_ids), 'claimed', p_worker;

  return query select * from public.jobs where id = any(v_ids);
end $fn$;

-- 6. approving a job
create or replace function public.approve_job(p_job uuid)
returns public.jobs
language plpgsql security definer set search_path = public as $fn$
declare
  j public.jobs;
begin
  if not public.is_owner() then
    raise exception 'only the owner can approve jobs';
  end if;

  update public.jobs
     set approved_by = auth.uid(),
         approved_at = now(),
         status = case when status = 'awaiting_approval' then 'queued' else status end,
         updated_at = now()
   where id = p_job
   returning * into j;

  if j.id is null then
    raise exception 'job not found';
  end if;

  insert into public.job_events (job_id, event, actor)
  values (p_job, 'approved', auth.uid()::text);

  return j;
end $fn$;

revoke all on function public.approve_job(uuid) from public, anon;
grant execute on function public.approve_job(uuid) to authenticated;

commit;

-- check: protection split (65 rows, all 'link' until we change them),
-- jobs waiting for approval (0), workers (0)
select 'assets_drive_private' as what, count(*) as rows from public.assets where protection = 'drive_private'
union all select 'assets_link', count(*) from public.assets where protection = 'link'
union all select 'assets_private', count(*) from public.assets where protection <> 'link'
union all select 'identity_link', count(*) from public.identity_assets where protection = 'link'
union all select 'jobs_awaiting_approval', count(*) from public.jobs where status = 'awaiting_approval'
union all select 'workers', count(*) from public.workers
order by 1;
