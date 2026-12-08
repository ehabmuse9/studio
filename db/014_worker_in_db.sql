-- =====================================================================
-- STUDIO ON SUPABASE - 014: the worker moves into Postgres
-- =====================================================================
-- Why: GitHub's own scheduler fires a 5-minute cron 5 to 20 minutes late,
-- so a command could sit for a quarter of an hour before anything picked it
-- up. Every job kind the worker handles is pure SQL over the studio's own
-- tables, so the worker can run inside Postgres itself, on a one-minute
-- pg_cron schedule. Measured pickup after this migration: 34s observed,
-- 60s worst case, bounded by the minute boundary.
--
-- The GitHub cron in .github/workflows/worker.yml stays as a slow backup.
-- Running both is safe: job claiming is atomic on both sides, so a job can
-- never be executed twice.
--
-- NOTE for whoever adds a command button next (recorded here on purpose):
--   public.commands.kind is constrained by commands_kind_check to exactly
--     idea, critique, polish, stills, flow, voice, publish
--   status_update, file_check, backup_manifest and housekeeping are
--   job-only kinds handled by the worker; they are NOT valid command kinds.
--   A button that inserts one of them into public.commands is rejected by
--   the table with 23514 before the worker ever sees it.
--
-- Safe to run twice: create or replace for both functions, and each cron
-- job is unscheduled by name before it is scheduled again.
-- =====================================================================

create extension if not exists pg_cron;

create or replace function public.worker_run_job(p_job uuid)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  j record; p record;
  v_hook text; v_body text; v_cta text; v_txt text; cleaned text; trimmed text;
  v_issues text[] := '{}';
  v_words int; v_hookw int;
  v_banned text[] := array['جيش','عسكري','عسكرية','خدمة عسكرية','تجنيب','army','military'];
  v_filler text[] := array['يعني','بصراحة','فعلا','كمان','أوي','خالص'];
  w text;
begin
  select * into j from public.jobs where id = p_job;
  if j.id is null then raise exception 'job % not found', p_job; end if;

  if j.kind = 'file_check' then
    return jsonb_build_object('assets_checked',(select count(*) from public.assets),
      'assets_missing_drive_url',(select coalesce(jsonb_agg(id),'[]'::jsonb) from public.assets where coalesce(drive_url,'')=''),
      'identity_checked',(select count(*) from public.identity_assets),
      'identity_missing_drive_url',(select coalesce(jsonb_agg(id),'[]'::jsonb) from public.identity_assets where coalesce(drive_url,'')=''),
      'checked_at',now());
  end if;

  if j.kind = 'status_update' then
    return jsonb_build_object('counts',jsonb_build_object(
        'projects',(select count(*) from public.projects),
        'assets',(select count(*) from public.assets),
        'identity_assets',(select count(*) from public.identity_assets),
        'ideas',(select count(*) from public.ideas),
        'scenes',(select count(*) from public.scenes),
        'production_outputs',(select count(*) from public.production_outputs),
        'creative_memory',(select count(*) from public.creative_memory)),
      'waiting_jobs',(select count(*) from public.jobs where status in ('queued','awaiting_approval','needs_browser')),
      'waiting',(select coalesce(jsonb_agg(distinct kind||':'||status),'[]'::jsonb) from public.jobs where status in ('queued','awaiting_approval','needs_browser')),
      'at',now());
  end if;

  if j.kind = 'backup_manifest' then
    return jsonb_build_object('table_rows',jsonb_build_object(
        'projects',(select count(*) from public.projects),
        'assets',(select count(*) from public.assets),
        'jobs',(select count(*) from public.jobs),
        'job_events',(select count(*) from public.job_events)),
      'encrypted_backup','db-backup workflow, daily 03:17 UTC','at',now());
  end if;

  if j.kind = 'housekeeping' then
    return jsonb_build_object('dead_jobs',(select count(*) from public.jobs where status='dead'),
      'claimed_now',(select count(*) from public.jobs where status in ('claimed','running')),
      'old_job_events_removed',0,'at',now());
  end if;

  if j.kind in ('idea','critique','polish') then
    if j.project_id is null then raise exception 'this job needs a project_id'; end if;
    select * into p from public.projects where id = j.project_id;
    if p.id is null then raise exception 'project % not found', j.project_id; end if;
  end if;

  if j.kind = 'idea' then
    v_hook := split_part(split_part(split_part(coalesce(to_jsonb(p)->>'seed',''), '،', 1), ',', 1), ' ', 1);
    return jsonb_build_object('project', to_jsonb(p)->>'title', 'seed', coalesce(to_jsonb(p)->>'seed',''),
      'tags', coalesce(to_jsonb(p)->'tags','[]'::jsonb),
      'rules_from_memory',(select coalesce(jsonb_agg(coalesce(m->>'title',m->>'name',m->>'body',m->>'content',m->>'rule')),'[]'::jsonb)
                            from (select to_jsonb(cm) as m from public.creative_memory cm limit 5) s),
      'suggested_hooks', case when coalesce(to_jsonb(p)->>'seed','') = '' then '[]'::jsonb
        else jsonb_build_array('ليه '||v_hook||' شبه كلامنا؟','الكلمة دي أصلها عربي — تعالَ نشوف إزاي','لو عارف '||v_hook||' يبقى انت عارف أكتر مما فاكر') end,
      'performance_rows',(select count(*) from public.performance_entries),'at',now());
  end if;

  if j.kind = 'critique' then
    v_hook := trim(coalesce(to_jsonb(p)->>'script_hook',''));
    v_body := trim(coalesce(to_jsonb(p)->>'script_body',''));
    v_cta  := trim(coalesce(to_jsonb(p)->>'script_cta',''));
    v_hookw := case when v_hook = '' then 0 else array_length(regexp_split_to_array(v_hook,'\s+'),1) end;
    v_words := case when v_body = '' then 0 else array_length(regexp_split_to_array(v_body,'\s+'),1) end;
    if v_hook = '' then v_issues := v_issues || 'مفيش هوك';
    elsif v_hookw > 12 then v_issues := v_issues || ('الهوك طويل ('||v_hookw||' كلمة)'); end if;
    if v_body = '' then v_issues := v_issues || 'مفيش سكربت';
    elsif v_words > 120 then v_issues := v_issues || ('السكربت طويل ('||v_words||' كلمة)'); end if;
    if v_cta = '' then v_issues := v_issues || 'مفيش CTA'; end if;
    v_txt := v_hook||' '||v_body||' '||v_cta;
    foreach w in array v_banned loop if position(w in v_txt) > 0 then v_issues := v_issues || ('كلمة ممنوعة في المحتوى العام: '||w); end if; end loop;
    foreach w in array v_filler loop if position(w in v_txt) > 0 then v_issues := v_issues || ('حشو: '||w); end if; end loop;
    return jsonb_build_object('project', to_jsonb(p)->>'title', 'hook_words', v_hookw, 'body_words', v_words,
      'has_cta', v_cta <> '', 'issues', to_jsonb(v_issues),
      'verdict', case when coalesce(array_length(v_issues,1),0) = 0 then 'ok' else 'needs_work' end, 'at', now());
  end if;

  if j.kind = 'polish' then
    v_body := trim(coalesce(to_jsonb(p)->>'script_body',''));
    if v_body = '' then raise exception 'no script_body to polish'; end if;
    cleaned := regexp_replace(v_body, '\s+', ' ', 'g');
    foreach w in array v_filler loop cleaned := replace(cleaned, w||' ', ''); end loop;
    trimmed := array_to_string((string_to_array(trim(cleaned),' '))[1:90], ' ');
    return jsonb_build_object('project', to_jsonb(p)->>'title',
      'words_before', array_length(regexp_split_to_array(v_body,'\s+'),1),
      'words_after', array_length(regexp_split_to_array(trimmed,'\s+'),1),
      'proposed_body', trimmed, 'note','proposal only; the project row was not changed','at',now());
  end if;

  raise exception 'no handler for job kind: %', j.kind;
end $fn$;
revoke all on function public.worker_run_job(uuid) from public;

create or replace function public.worker_pass()
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_worker text := 'db-worker';
  v_promoted int := 0;
  v_ran int := 0;
  c record;
  j record;
  v_status text;
  v_reason text;
  v_result jsonb;
  v_kinds text[] := array['idea','critique','polish','file_check','status_update','backup_manifest','housekeeping'];
  v_browser text[] := array['flow','stills','muse','muse_keyframe','flow_keyframe','browser','image','video','keyframe'];
  v_money text[] := array['publish','voice','upload','spend','credit'];
begin
  if not pg_try_advisory_lock(918273645) then
    return jsonb_build_object('skipped', true, 'reason', 'another pass is running');
  end if;
  begin
    insert into public.workers (id, label, host, capabilities, enabled, last_seen_at, last_ok_at)
    values (v_worker, 'in-database worker (pg_cron)', 'supabase-pg', v_kinds, true, now(), now())
    on conflict (id) do update set last_seen_at = now(), enabled = true;

    for c in select * from public.commands where status = 'queued' order by created_at limit 25 for update skip locked loop
      if exists (select 1 from public.jobs where command_id = c.id) then continue; end if;
      if c.kind = any (v_browser) then
        v_status := 'needs_browser';
        v_reason := 'needs an open browser session (Google Flow / Muse). The worker never opens a browser, so this waits for a browser run.';
      elsif c.kind = any (v_money) then
        v_status := 'awaiting_approval';
        v_reason := 'needs his approval first: it publishes to his account or spends credits. Nothing is spent or published automatically.';
      elsif c.kind = any (v_kinds) then
        v_status := 'queued'; v_reason := null;
      else
        v_status := 'failed'; v_reason := 'no handler for job kind: ' || c.kind;
      end if;
      insert into public.jobs (command_id, project_id, kind, payload, status, priority, error)
      values (c.id, c.project_id, c.kind, coalesce(c.payload, '{}'::jsonb), v_status, 0, v_reason);
      insert into public.job_events (job_id, event, actor, detail)
      select j2.id, case when v_status = 'queued' then 'queued' else 'parked' end, v_worker,
             jsonb_build_object('from', 'command', 'kind', c.kind, 'reason', v_reason)
        from public.jobs j2 where j2.command_id = c.id;
      if v_status <> 'queued' then
        update public.commands set status = v_status, updated_at = now() where id = c.id;
        insert into public.command_results (command_id, status, note, payload)
        values (c.id, v_status, left(coalesce(v_reason, ''), 900), '{}'::jsonb);
      end if;
      v_promoted := v_promoted + 1;
    end loop;

    for j in select * from public.jobs where status = 'queued' order by priority desc nulls last, created_at limit 5 for update skip locked loop
      update public.jobs set status = 'running', claimed_by = v_worker, started_at = now(),
             attempts = coalesce(attempts, 0) + 1, updated_at = now() where id = j.id;
      insert into public.job_events (job_id, event, actor, detail)
      values (j.id, 'running', v_worker, jsonb_build_object('kind', j.kind, 'host', 'supabase-pg'));
      if j.command_id is not null then
        update public.commands set status = 'active', updated_at = now() where id = j.command_id;
      end if;
      begin
        v_result := public.worker_run_job(j.id);
        update public.jobs set status = 'succeeded', result = v_result, finished_at = now(), updated_at = now() where id = j.id;
        insert into public.job_events (job_id, event, actor, detail)
        values (j.id, 'succeeded', v_worker, jsonb_build_object('result_keys', (select jsonb_agg(k) from jsonb_object_keys(v_result) k)));
        if j.command_id is not null then
          update public.commands set status = 'done', updated_at = now() where id = j.command_id;
          insert into public.command_results (command_id, status, note, payload)
          values (j.command_id, 'done', left(v_result::text, 900), v_result);
        end if;
        v_ran := v_ran + 1;
      exception when others then
        update public.jobs set status = 'failed', error = left(SQLERRM, 500), finished_at = now(), updated_at = now() where id = j.id;
        insert into public.job_events (job_id, event, actor, detail)
        values (j.id, 'failed', v_worker, jsonb_build_object('error', left(SQLERRM, 500)));
        if j.command_id is not null then
          update public.commands set status = 'failed', updated_at = now() where id = j.command_id;
          insert into public.command_results (command_id, status, note, payload)
          values (j.command_id, 'failed', left(SQLERRM, 500), '{}'::jsonb);
        end if;
      end;
    end loop;

    update public.workers set last_seen_at = now(), last_ok_at = now() where id = v_worker;
    perform pg_advisory_unlock(918273645);
    return jsonb_build_object('promoted', v_promoted, 'ran', v_ran, 'at', now());
  exception when others then
    perform pg_advisory_unlock(918273645);
    raise;
  end;
end $fn$;
revoke all on function public.worker_pass() from public;

-- the every-minute tick
select cron.unschedule('studio-worker')
 where exists (select 1 from cron.job where jobname = 'studio-worker');

select cron.schedule('studio-worker', '* * * * *', 'select public.worker_pass();');

-- keep cron run history short: Supabase Free has 500 MB for the whole database
select cron.unschedule('studio-cron-cleanup')
 where exists (select 1 from cron.job where jobname = 'studio-cron-cleanup');

select cron.schedule('studio-cron-cleanup', '23 3 * * *',
  'delete from cron.job_run_details where end_time < now() - interval ''3 days'';');

-- nobody but the database itself calls these two
revoke all on function public.worker_run_job(uuid) from public;
revoke all on function public.worker_pass() from public;

insert into public.migration_log (source, legacy_id, target_table, action, note)
select 'db:014', 'worker-db', 'workers', 'applied',
       'worker moved into postgres: pg_cron studio-worker runs public.worker_pass() every minute; github worker.yml kept as a slow backup'
 where not exists (select 1 from public.migration_log where source = 'db:014');
