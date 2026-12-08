-- 023: edit plans computed from the real audio, and the queue kind that builds them.
-- The studio is single-owner: projects has no owner column, so the table follows the same
-- authenticated-only rule as the rest of the studio tables.
-- Idempotent: safe to re-run on every db-migrate pass.

create table if not exists public.edit_plans (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete cascade,
  take_id uuid references public.voice_takes(id) on delete cascade,
  status text not null default 'ready' check (status in ('ready','failed')),
  preset text,
  total_s numeric,
  speech_s numeric,
  silence_s numeric,
  cuts jsonb not null default '[]'::jsonb,
  segments jsonb not null default '[]'::jsonb,
  transcript text,
  engine text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.edit_plans enable row level security;

drop policy if exists edit_plans_authenticated on public.edit_plans;
create policy edit_plans_authenticated on public.edit_plans
  for all to authenticated using (true) with check (true);

grant select, insert, update, delete on public.edit_plans to authenticated;
grant select, insert, update on public.edit_plans to service_role;

alter table public.commands drop constraint if exists commands_kind_check;
alter table public.commands add constraint commands_kind_check
  check (kind in ('idea','critique','polish','stills','flow','voice','publish','audio_clean','edit_plan','assemble','transcribe'));

-- the in-database promoter accepts the kind but must not run it: it needs ffmpeg on the runner
do $do$
declare
  d text;
  p1 text := $p$'housekeeping','audio_clean'];$p$;
  r1 text := $p$'housekeeping','audio_clean','edit_plan'];$p$;
begin
  d := pg_get_functiondef('public.worker_pass'::regproc);
  if position('edit_plan' in d) > 0 then
    return;
  end if;
  if position(p1 in d) = 0 then
    raise exception 'worker_pass is not at the db/022 shape; patch db/023 by hand';
  end if;
  d := replace(d, p1, r1);
  execute d;
end
$do$;
