#!/usr/bin/env python3
"""Prove the SMCC permission layer with real queries, then clean up after itself.

Runs inside GitHub Actions with SUPABASE_ACCESS_TOKEN. Every statement is sent on its own,
because the Management API does not promise anything about multi-statement bodies.
"""
import json
import os
import urllib.error
import urllib.request

REF = "pmasbjnnzkfrnqpolnzi"
TOKEN = os.environ["TOKEN"]
OWNER = "2ed9420e-e357-4f81-9b40-783bf5e1fa79"
PROBE_USER = "00000000-0000-4000-8000-00000000c0de"
PROBE_EMAIL = "smcc-probe@example.invalid"
PROJECT_A = "bfe3d6d1-0b20-4181-a547-0de90656d845"   # Ojalá
PROJECT_B = "6fe29006-4652-4c8b-9b9c-8b59571a94f8"   # سلسلة: كلمات إسبانية أصلها عربي


def q(sql):
    req = urllib.request.Request(
        "https://api.supabase.com/v1/projects/%s/database/query" % REF,
        data=json.dumps({"query": sql}).encode(),
        headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"},
        method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read().decode()
            return json.loads(body) if body.strip() else None
    except urllib.error.HTTPError as e:
        raise SystemExit("SQL FAILED: %s\n%s" % (e.code, e.read().decode()[:600]))


def step(label, sql):
    out = q(sql)
    print("%-34s %s" % (label, json.dumps(out, ensure_ascii=False)[:400]), flush=True)
    return out


def clear_probe_state():
    """Delete every row a previous probe run could have left, in FK-safe order."""
    for sql in (
        "delete from public.team_invites where email = '%s' or accepted_by = '%s'" % (PROBE_EMAIL, PROBE_USER),
        "delete from public.audit_log where user_id = '%s'" % PROBE_USER,
        "delete from public.permission_grants where user_id = '%s'" % PROBE_USER,
        "delete from public.user_roles where user_id = '%s'" % PROBE_USER,
        "delete from public.profiles where user_id = '%s'" % PROBE_USER,
        "delete from auth.users where id = '%s'" % PROBE_USER,
    ):
        q(sql)
    print("probe state cleared", flush=True)


def main():
    PROBE_FN = r"""
    create or replace function public.__probe_as(p_uid uuid, p_sql text)
    returns jsonb language plpgsql as $fn$
    declare r jsonb;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
      execute 'set local role authenticated';
      begin
        if p_sql ~* '^\s*(insert|update|delete)\s' then
          execute p_sql;
          r := '[]'::jsonb;
        else
          execute 'select coalesce(jsonb_agg(t), ''[]''::jsonb) from (' || p_sql || ') t' into r;
        end if;
      exception when others then
        r := jsonb_build_object('error', SQLSTATE || ': ' || SQLERRM);
      end;
      execute 'reset role';
      return r;
    end $fn$;
    """

    clear_probe_state()
    step("install probe helper", PROBE_FN)
    # even if this process is killed before the finally runs, no signed-in user can call it
    step("lock helper to postgres", "revoke all on function public.__probe_as(uuid, text) from public")
    step("tables present", "select count(*) as n from information_schema.tables where table_schema='public' "
                           "and table_name in ('roles','permissions','role_permissions','user_roles',"
                           "'permission_grants','team_invites','social_accounts','tiktok_videos',"
                           "'analytics_snapshots','metric_sources','publishing_requests',"
                           "'publishing_approvals','audit_log')")

    # ---- owner path: a real write and delete through RLS, as him ----
    step("owner insert project", "select public.__probe_as('%s', "
         "$p$insert into public.projects (title, seed, stage, win) "
         "values ('SMCC owner probe','probe','backlog','mobile')$p$)" % OWNER)
    step("owner sees it", "select public.__probe_as('%s', 'select count(*) as c from public.projects "
         "where title = ''SMCC owner probe''')" % OWNER)
    step("owner delete it", "select public.__probe_as('%s', "
         "$p$delete from public.projects where title = 'SMCC owner probe'$p$)" % OWNER)
    step("owner count back", "select public.__probe_as('%s', 'select count(*) as c from public.projects')" % OWNER)
    step("owner reads scripts", "select public.__probe_as('%s', 'select count(*) as c from public.script_versions')" % OWNER)

    # ---- a member with no grants ----
    step("invite the probe user", "insert into public.team_invites (email, role_key, token_hash, invited_by, expires_at) "
         "values ('%s','member','probe-token-hash','%s', now() + interval '1 hour') "
         "on conflict (token_hash) do update set email = excluded.email, role_key = excluded.role_key, "
         "expires_at = excluded.expires_at, accepted_at = null, accepted_by = null"
         % (PROBE_EMAIL, OWNER))
    step("create auth user", "insert into auth.users (id, instance_id, aud, role, email, encrypted_password, "
         "email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data) values "
         "('%s','00000000-0000-0000-0000-000000000000','authenticated','authenticated','%s','', now(), now(), now(), '{}'::jsonb, '{}'::jsonb) "
         "on conflict (id) do nothing" % (PROBE_USER, PROBE_EMAIL))
    step("member profile+role", "select (select role from public.profiles where user_id='%s') as profile_role, "
         "(select role_key from public.user_roles where user_id='%s') as studio_role, "
         "(select accepted_at is not null from public.team_invites where email='%s') as invite_used"
         % (PROBE_USER, PROBE_USER, PROBE_EMAIL))
    step("member projects (want 0)", "select public.__probe_as('%s', 'select count(*) as c from public.projects')" % PROBE_USER)
    step("member scripts (want 0)", "select public.__probe_as('%s', 'select count(*) as c from public.script_versions')" % PROBE_USER)
    step("member audit read (want [])", "select public.__probe_as('%s', 'select count(*) as c from public.audit_log')" % PROBE_USER)

    # ---- a project-scoped grant ----
    step("owner grants A", "select public.__probe_as('%s', $p$select public.grant_permission('%s','view_videos','%s', now(), null, 'probe') as id$p$)"
         % (OWNER, PROBE_USER, PROJECT_A))
    step("member projects (want 1)", "select public.__probe_as('%s', 'select count(*) as c from public.projects')" % PROBE_USER)
    step("member sees only A", "select public.__probe_as('%s', 'select id, title from public.projects')" % PROBE_USER)
    step("member scripts for A", "select public.__probe_as('%s', 'select count(*) as c from public.script_versions')" % PROBE_USER)

    # ---- an expired grant on another project ----
    step("expired grant on B", "insert into public.permission_grants (user_id, permission_key, project_id, starts_at, expires_at, granted_by, reason) "
         "values ('%s','view_videos','%s', now() - interval '2 days', now() - interval '1 day', '%s', 'probe expired')"
         % (PROBE_USER, PROJECT_B, OWNER))
    step("member projects (still 1)", "select public.__probe_as('%s', 'select count(*) as c from public.projects')" % PROBE_USER)
    step("member sees B? (want [])", "select public.__probe_as('%s', $p$select id from public.projects where id = '%s'$p$)" % (PROBE_USER, PROJECT_B))

    # ---- owner unchanged ----
    step("owner projects (unchanged)", "select public.__probe_as('%s', 'select count(*) as c from public.projects')" % OWNER)
    step("owner scripts (unchanged)", "select public.__probe_as('%s', 'select count(*) as c from public.script_versions')" % OWNER)

    # ---- cleanup ----
    clear_probe_state()
    step("drop probe helper", "drop function if exists public.__probe_as(uuid, text)")
    step("final counts", "select (select count(*) from public.projects) as projects, "
         "(select count(*) from public.script_versions) as scripts, "
         "(select count(*) from public.permission_grants) as grants, "
         "(select count(*) from public.audit_log) as audit")
    print("PROBE DONE")

def _drop_helper():
    try:
        q("drop function if exists public.__probe_as(uuid, text)")
        print("helper dropped", flush=True)
    except SystemExit as e:
        print("WARNING: helper drop failed: %s" % e, flush=True)


_drop_helper()  # clear any stale copy left by an earlier run
try:
    main()
finally:
    try:
        clear_probe_state()
    except SystemExit as e:
        print("WARNING: probe state clear failed: %s" % e, flush=True)
    _drop_helper()  # runs on failure, timeout and crash, not just on success
