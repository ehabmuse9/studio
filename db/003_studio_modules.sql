-- 003: the studio modules need real storage, and the site needs a real login.
-- Additive and idempotent: safe to run again on the same database.
-- No table, column or row that already exists is dropped or rewritten.

-- ---------------------------------------------------------------------
-- 1. IDEAS (idea engine, linked to projects)
-- ---------------------------------------------------------------------
create table if not exists public.ideas (
  id          uuid primary key default gen_random_uuid(),
  legacy_id   text unique,
  project_id  uuid references public.projects(id) on delete set null,
  seed        text not null,
  method      text not null default 'bridge' check (method in ('bridge','other')),
  status      text not null default 'ready' check (status in ('pending','ready','used','dropped')),
  title       text,
  angle       text,
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists ideas_project_idx on public.ideas (project_id, created_at desc);
create index if not exists ideas_status_idx on public.ideas (status, created_at desc);

-- ---------------------------------------------------------------------
-- 2. SCRIPT VERSIONS (workshop keeps every version, never overwrites)
-- ---------------------------------------------------------------------
create table if not exists public.script_versions (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  version    integer not null,
  hook       text not null default '',
  body       text not null default '',
  cta        text not null default '',
  notes      text,
  source     text not null default 'manual' check (source in ('manual','critique','polish','import')),
  created_at timestamptz not null default now(),
  unique (project_id, version)
);

-- ---------------------------------------------------------------------
-- 3. STORYBOARD SCENES
-- ---------------------------------------------------------------------
create table if not exists public.scenes (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  ord        integer not null default 1,
  title      text,
  shot_type  text,
  prompt     text,
  seconds    numeric(6,1),
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, ord)
);

-- ---------------------------------------------------------------------
-- 4. PRODUCTION OUTPUTS (files linked to a project)
-- ---------------------------------------------------------------------
create table if not exists public.production_outputs (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  kind          text not null default 'image' check (kind in ('image','audio','video','other')),
  label         text not null,
  drive_file_id text,
  drive_url     text,
  status        text not null default 'planned' check (status in ('planned','generated','approved','rejected')),
  job_id        uuid references public.jobs(id) on delete set null,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists production_outputs_project_idx on public.production_outputs (project_id, created_at desc);

-- ---------------------------------------------------------------------
-- 5. CREATIVE MEMORY (his preferences and notes, global or per project)
-- ---------------------------------------------------------------------
create table if not exists public.creative_memory (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete cascade,
  kind       text not null default 'note' check (kind in ('preference','note','rule','reference')),
  body       text not null,
  tags       text[] not null default '{}',
  pinned     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists creative_memory_scope_idx on public.creative_memory (project_id, pinned desc, created_at desc);

-- ---------------------------------------------------------------------
-- 6. PERFORMANCE ENTRIES
-- ---------------------------------------------------------------------
create table if not exists public.performance_entries (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  platform    text not null default 'tiktok',
  measured_at date not null default current_date,
  views       integer,
  likes       integer,
  comments    integer,
  shares      integer,
  saves       integer,
  retention   numeric(5,2),
  notes       text,
  created_at  timestamptz not null default now()
);
create index if not exists performance_project_idx on public.performance_entries (project_id, measured_at desc);

-- ---------------------------------------------------------------------
-- 7. PROJECT EVENTS (real, persisted stage history)
-- ---------------------------------------------------------------------
create table if not exists public.project_events (
  id         bigserial primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  at         timestamptz not null default now(),
  event      text not null,
  from_stage text,
  to_stage   text,
  actor      text,
  note       text
);
create index if not exists project_events_project_idx on public.project_events (project_id, at desc);

create or replace function public.log_project_stage()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if tg_op = 'INSERT' then
    insert into public.project_events (project_id, event, to_stage, actor)
    values (new.id, 'created', new.stage, coalesce(auth.uid()::text, 'system'));
    return new;
  end if;
  if new.stage is distinct from old.stage then
    insert into public.project_events (project_id, event, from_stage, to_stage, actor)
    values (new.id, 'stage', old.stage, new.stage, coalesce(auth.uid()::text, 'system'));
  end if;
  return new;
end $fn$;

drop trigger if exists trg_projects_stage on public.projects;
create trigger trg_projects_stage
  after insert or update of stage on public.projects
  for each row execute function public.log_project_stage();

-- ---------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY: owner only, anonymous gets nothing anywhere
-- ---------------------------------------------------------------------
alter table public.ideas               enable row level security;
alter table public.script_versions     enable row level security;
alter table public.scenes              enable row level security;
alter table public.production_outputs  enable row level security;
alter table public.creative_memory     enable row level security;
alter table public.performance_entries enable row level security;
alter table public.project_events      enable row level security;

do $do$
declare t text;
begin
  foreach t in array array['ideas','script_versions','scenes','production_outputs','creative_memory','performance_entries','project_events'] loop
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $do$;

-- every table in public: anonymous loses everything, the signed-in owner gets
-- the privileges the policies then narrow. Belt and braces, applied to all
-- tables that exist now, including the ones created in 001 and 002.
do $do$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke all on public.%I from anon', t.tablename);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t.tablename);
  end loop;
end $do$;

do $do$
declare s record;
begin
  for s in select sequence_name from information_schema.sequences where sequence_schema = 'public' loop
    execute format('grant usage, select on sequence public.%I to authenticated', s.sequence_name);
  end loop;
end $do$;

-- the helper functions are for signed-in users only
revoke all on function public.is_owner() from public, anon;
revoke all on function public.is_worker() from public, anon;
grant execute on function public.is_owner() to authenticated;
grant execute on function public.is_worker() to authenticated;

-- ---------------------------------------------------------------------
-- 9. HIS ONE LOGIN: the account exists, signup stays closed
-- ---------------------------------------------------------------------
do $do$
declare
  uid uuid;
  idtype text;
begin
  select id into uid from auth.users where email = 'ehabmuse9@gmail.com' limit 1;

  if uid is null then
    uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, email_confirmed_at,
      created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
      is_sso_user, is_anonymous
    ) values (
      '00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated',
      'ehabmuse9@gmail.com', now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"email_verified":true}'::jsonb,
      false, false
    );
  end if;

  insert into public.profiles (user_id, role, display_name)
  values (uid, 'owner', 'ehabmuse9@gmail.com')
  on conflict (user_id) do update set role = 'owner', updated_at = now();

  if not exists (select 1 from auth.identities where user_id = uid and provider = 'email') then
    select data_type into idtype
      from information_schema.columns
     where table_schema = 'auth' and table_name = 'identities' and column_name = 'id';
    if idtype = 'uuid' then
      execute 'insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
               values ($1, $2, $3, $4, $5, now(), now(), now())'
        using gen_random_uuid(), uid,
              jsonb_build_object('sub', uid::text, 'email', 'ehabmuse9@gmail.com', 'email_verified', true),
              'email', uid::text;
    else
      execute 'insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
               values ($1, $2, $3, $4, $5, now(), now(), now())'
        using uid::text, uid,
              jsonb_build_object('sub', uid::text, 'email', 'ehabmuse9@gmail.com', 'email_verified', true),
              'email', uid::text;
    end if;
  end if;
end $do$;

-- ---------------------------------------------------------------------
-- 10. VERIFICATION ROWS (written only when the module tables exist)
-- ---------------------------------------------------------------------
insert into public.migration_log (source, target_table, action, note)
select '003_studio_modules', 'ideas', 'create',
       'module storage: ideas, script_versions, scenes, production_outputs, creative_memory, performance_entries, project_events; owner-only RLS; his auth account ensured'
where not exists (select 1 from public.migration_log where source = '003_studio_modules');
