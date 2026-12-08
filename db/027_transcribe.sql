-- 027: word-level transcript storage and the transcribe queue kind.
-- The millisecond silence map stays the authority on pauses; these words come from faster-whisper.
alter table public.voice_takes add column if not exists words jsonb not null default '[]'::jsonb;

alter table public.commands drop constraint if exists commands_kind_check;
alter table public.commands add constraint commands_kind_check
  check (kind in ('idea','critique','polish','stills','flow','voice','publish','audio_clean','edit_plan','assemble','transcribe'));

do $do$
declare
  d text;
begin
  d := pg_get_functiondef('public.worker_pass'::regproc);
  if position('transcribe' in d) > 0 then
    return;
  end if;
  if position($p$'assemble'];$p$ in d) > 0 then
    d := replace(d, $p$'assemble'];$p$, $p$'assemble','transcribe'];$p$);
  elsif position($p$'edit_plan'];$p$ in d) > 0 then
    d := replace(d, $p$'edit_plan'];$p$, $p$'edit_plan','assemble','transcribe'];$p$);
  elsif position($p$'audio_clean'];$p$ in d) > 0 then
    d := replace(d, $p$'audio_clean'];$p$, $p$'audio_clean','edit_plan','assemble','transcribe'];$p$);
  elsif position($p$'housekeeping'];$p$ in d) > 0 then
    d := replace(d, $p$'housekeeping'];$p$,
      $p$'housekeeping','audio_clean','edit_plan','assemble','transcribe']; v_pg text[] := array['file_check','status_update','backup_manifest','housekeeping','idea','critique','polish'];$p$);
    d := replace(d, $p$where status = 'queued' order by priority desc nulls last$p$,
      $p$where status = 'queued' and kind = any(v_pg) order by priority desc nulls last$p$);
  else
    raise exception 'worker_pass shape not recognised; patch db/027 by hand';
  end if;
  execute d;
end
$do$;
