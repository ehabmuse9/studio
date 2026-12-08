-- 021: allow the audio_clean command kind (Voice Studio cleanup queue).
-- Applied to the live database on 2026-12-08; kept here so the repo matches.

alter table public.commands drop constraint if exists commands_kind_check;
alter table public.commands add constraint commands_kind_check check (kind in ('idea','critique','polish','stills','flow','voice','publish','audio_clean'));
