create table if not exists public.shot_beats (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  position int not null,
  start_s numeric not null,
  end_s numeric not null,
  beat_kind text not null,
  label text not null,
  created_at timestamptz not null default now(),
  unique (project_id, position)
);
alter table public.shot_beats enable row level security;
drop policy if exists shot_beats_all on public.shot_beats;
create policy shot_beats_all on public.shot_beats for all using (true) with check (true);
grant select, insert, update, delete on public.shot_beats to anon, authenticated;
insert into public.shot_beats (project_id, position, start_s, end_s, beat_kind, label) values
 ('3edcf19f-20be-40d0-a293-3f58ce9ca91b',1,0,3,'hook','0-3 hook (keys in pocket)'),
 ('3edcf19f-20be-40d0-a293-3f58ce9ca91b',2,3,9,'bridge','3-9 bridge (remote in hand)'),
 ('3edcf19f-20be-40d0-a293-3f58ce9ca91b',3,9,14,'bridge','9-14 bridge (the thing exists, you cannot find it)'),
 ('3edcf19f-20be-40d0-a293-3f58ce9ca91b',4,14,18,'transition','14-18 transition to Spanish'),
 ('3edcf19f-20be-40d0-a293-3f58ce9ca91b',5,18,32,'animation','18-32 animation of words running away from the head'),
 ('3edcf19f-20be-40d0-a293-3f58ce9ca91b',6,32,45,'value','32-45 value'),
 ('3edcf19f-20be-40d0-a293-3f58ce9ca91b',7,45,56,'exercise','45-56 the exercise'),
 ('3edcf19f-20be-40d0-a293-3f58ce9ca91b',8,56,60,'close','56-60 close')
on conflict (project_id, position) do nothing;
