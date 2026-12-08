-- 022: keep the in-database promoter in sync with the GitHub worker.
-- worker_pass used to mark 'audio_clean' as "no handler for job kind", so a Voice Studio
-- cleanup command failed before the worker could ever see it. This patch:
--   1) adds 'audio_clean' to the kinds the promoter accepts (the job is created as 'queued'),
--   2) keeps a separate list (v_pg) of the kinds this database worker can actually run, so it
--      never claims an audio_clean job that needs ffmpeg on the GitHub runner.
-- Idempotent: a second run sees v_pg already present and does nothing.
do $do$
declare
  d text;
  p1 text := $p$'housekeeping'];$p$;
  r1 text := $p$'housekeeping','audio_clean']; v_pg text[] := array['file_check','status_update','backup_manifest','housekeeping','idea','critique','polish'];$p$;
  p2 text := $p$where status = 'queued' order by priority desc nulls last$p$;
  r2 text := $p$where status = 'queued' and kind = any(v_pg) order by priority desc nulls last$p$;
begin
  d := pg_get_functiondef('public.worker_pass'::regproc);
  if position('v_pg' in d) > 0 then
    return;
  end if;
  if position(p1 in d) = 0 or position(p2 in d) = 0 then
    raise exception 'worker_pass body is not the shape db/022 expects; patch by hand';
  end if;
  d := replace(d, p1, r1);
  d := replace(d, p2, r2);
  execute d;
end
$do$;
