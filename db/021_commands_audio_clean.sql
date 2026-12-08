-- 021: allow the audio_clean command kind (Voice Studio cleanup queue).
-- The kind list must stay a superset of every kind the app queues. A narrower
-- list makes the constraint impossible to re-apply and blocks the whole migrate
-- at this statement (db-migrate run #33 failed here with commands_kind_check).
alter table public.commands drop constraint if exists commands_kind_check;
alter table public.commands add constraint commands_kind_check check (kind in ('idea','critique','polish','stills','flow','voice','publish','audio_clean','edit_plan','assemble','transcribe'));
