-- 020: Voice Studio storage and takes.
-- Applied to the live database on 2026-12-08 through the SQL editor; kept here so the
-- repo matches the database. Additive and idempotent: nothing existing is altered.

create table if not exists public.voice_takes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects(id) on delete cascade,
  storage_path text not null,
  original_name text,
  mime text,
  bytes bigint,
  duration_ms integer,
  sample_rate integer,
  channels integer,
  status text not null default 'uploaded' check (status in ('uploaded','cleaning','cleaned','transcribing','transcribed','planning','done','failed')),
  preset text not null default 'normal' check (preset in ('natural','normal','tight')),
  cleaned_path text,
  cleaned_bytes bigint,
  cleaned_duration_ms integer,
  transcript text,
  transcript_json jsonb,
  transcript_engine text,
  transcript_words boolean not null default false,
  error text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists voice_takes_project_idx on public.voice_takes (project_id, created_at desc);
alter table public.voice_takes enable row level security;
drop policy if exists voice_takes_owner on public.voice_takes;
create policy voice_takes_owner on public.voice_takes for all to authenticated using (public.is_owner()) with check (public.is_owner());
grant select, insert, update, delete on public.voice_takes to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice','voice',false,104857600,array['audio/wav','audio/x-wav','audio/mpeg','audio/mp3','audio/mp4','audio/x-m4a','audio/m4a','audio/ogg','audio/webm','audio/aac'])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists voice_obj_owner on storage.objects;
create policy voice_obj_owner on storage.objects for all to authenticated using (bucket_id = 'voice' and owner = auth.uid()) with check (bucket_id = 'voice' and owner = auth.uid());
