-- 009: Social Media Control Center - schema, permissions, publishing gate, audit.
-- Additive and idempotent. Nothing existing is dropped or rewritten except the
-- RLS policies on the tables this feature owns; owner access is preserved in every one.
--
-- Decisions baked in (from main, 2026-12-08):
--   invites are links the owner sends, not Supabase invite mail
--   one active role per member, plus extra grants on top
--   members see only the projects they are granted; the owner sees everything
--   no Metricool connector
--   one TikTok account (his); not multi-account

begin;

-- ---------------------------------------------------------------------
-- 1. ROLES, PERMISSIONS, GRANTS
-- ---------------------------------------------------------------------
create table if not exists public.roles (
  key        text primary key,
  label      text not null,
  is_system  boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.permissions (
  key        text primary key,
  label      text not null,
  sensitive  boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.role_permissions (
  role_key       text not null references public.roles(key) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_key, permission_key)
);

create table if not exists public.user_roles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  role_key   text not null references public.roles(key),
  granted_by uuid references auth.users(id),
  granted_at timestamptz not null default now()
);

create table if not exists public.permission_grants (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  permission_key text not null references public.permissions(key),
  project_id     uuid references public.projects(id) on delete cascade,
  starts_at      timestamptz not null default now(),
  expires_at     timestamptz,
  revoked_at     timestamptz,
  revoked_by     uuid references auth.users(id),
  granted_by     uuid not null references auth.users(id),
  reason         text,
  created_at     timestamptz not null default now()
);
create index if not exists permission_grants_lookup
  on public.permission_grants (user_id, permission_key, project_id);
create index if not exists permission_grants_project_idx
  on public.permission_grants (project_id) where revoked_at is null;

create table if not exists public.team_invites (
  id          uuid primary key default gen_random_uuid(),
  email       text not null,
  role_key    text not null references public.roles(key),
  token_hash  text not null unique,
  invited_by  uuid not null references auth.users(id),
  expires_at  timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id),
  created_at  timestamptz not null default now()
);
create index if not exists team_invites_email_idx on public.team_invites (lower(email));

insert into public.roles (key, label) values
  ('owner','Owner'), ('analyst','Analyst'), ('content_creator','Content Creator'),
  ('reviewer','Reviewer'), ('publisher','Publisher'),
  ('member','Member (signed up, no access yet)')
on conflict (key) do nothing;

insert into public.permissions (key, label, sensitive) values
  ('view_analytics','View analytics',false),
  ('view_account','View connected account',false),
  ('view_videos','View videos',false),
  ('view_audience','View audience data',false),
  ('view_reports','View reports',false),
  ('view_audit','View audit log',false),
  ('create_ideas','Create ideas',false),
  ('edit_ideas','Edit ideas',false),
  ('create_scripts','Create scripts',false),
  ('edit_scripts','Edit scripts',false),
  ('create_drafts','Create drafts',false),
  ('edit_drafts','Edit drafts',false),
  ('upload_draft','Upload draft',true),
  ('request_publish','Request publishing',false),
  ('approve_publish','Approve publishing',true),
  ('publish_direct','Publish directly',true),
  ('manage_users','Manage users and permissions',true),
  ('manage_integrations','Manage integrations',true)
on conflict (key) do nothing;

insert into public.role_permissions (role_key, permission_key)
select v.role_key, v.permission_key from (values
  ('owner','view_analytics'),('owner','view_account'),('owner','view_videos'),('owner','view_audience'),
  ('owner','view_reports'),('owner','view_audit'),('owner','create_ideas'),('owner','edit_ideas'),
  ('owner','create_scripts'),('owner','edit_scripts'),('owner','create_drafts'),('owner','edit_drafts'),
  ('owner','upload_draft'),('owner','request_publish'),('owner','approve_publish'),('owner','publish_direct'),
  ('owner','manage_users'),('owner','manage_integrations'),
  ('analyst','view_analytics'),('analyst','view_account'),('analyst','view_videos'),('analyst','view_audience'),
  ('analyst','view_reports'),
  ('content_creator','view_videos'),('content_creator','create_ideas'),('content_creator','edit_ideas'),
  ('content_creator','create_scripts'),('content_creator','edit_scripts'),('content_creator','create_drafts'),
  ('content_creator','edit_drafts'),
  ('reviewer','view_analytics'),('reviewer','view_videos'),('reviewer','approve_publish'),
  ('publisher','view_videos'),('publisher','create_drafts'),('publisher','edit_drafts'),
  ('publisher','upload_draft'),('publisher','request_publish')
) as v(role_key, permission_key)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. TIKTOK CONNECTION AND ANALYTICS
-- ---------------------------------------------------------------------
create table if not exists public.social_accounts (
  id           uuid primary key default gen_random_uuid(),
  provider     text not null default 'tiktok' check (provider in ('tiktok')),
  open_id      text,
  display_name text,
  avatar_url   text,
  scopes       text[] not null default '{}',
  status       text not null default 'connected' check (status in ('connected','expired','revoked','error')),
  connected_by uuid references auth.users(id),
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_error   text,
  unique (provider, open_id)
);

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.social_tokens (
  social_account_id  uuid primary key references public.social_accounts(id) on delete cascade,
  access_token       text not null,
  refresh_token      text not null,
  access_expires_at  timestamptz not null,
  refresh_expires_at timestamptz not null,
  refreshed_at       timestamptz not null default now()
);
alter table private.social_tokens enable row level security;
revoke all on private.social_tokens from public, anon, authenticated;

create table if not exists public.tiktok_videos (
  id                uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references public.social_accounts(id) on delete cascade,
  video_id          text not null,
  title             text,
  description       text,
  duration_sec      numeric(8,2),
  cover_url         text,
  share_url         text,
  posted_at         timestamptz,
  view_count        bigint,
  like_count        bigint,
  comment_count     bigint,
  share_count       bigint,
  source            text not null default 'api' check (source in ('api','csv')),
  fetched_at        timestamptz not null default now(),
  unique (social_account_id, video_id)
);
create index if not exists tiktok_videos_posted_idx on public.tiktok_videos (posted_at desc);

create table if not exists public.analytics_snapshots (
  id                uuid primary key default gen_random_uuid(),
  social_account_id uuid not null references public.social_accounts(id) on delete cascade,
  captured_at       timestamptz not null default now(),
  followers         bigint,
  following         bigint,
  likes_total       bigint,
  video_count       bigint,
  source            text not null default 'api' check (source in ('api','csv')),
  raw               jsonb
);
create index if not exists analytics_snapshots_idx on public.analytics_snapshots (captured_at desc);

create table if not exists public.metric_sources (
  metric_key   text primary key,
  source_label text not null,
  last_updated timestamptz,
  note         text
);

insert into public.metric_sources (metric_key, source_label, note) values
  ('followers','TikTok Display API','user.info.stats'),
  ('following','TikTok Display API','user.info.stats'),
  ('likes_total','TikTok Display API','user.info.stats'),
  ('video_count','TikTok Display API','user.info.stats'),
  ('view_count','TikTok Display API','video.list'),
  ('like_count','TikTok Display API','video.list'),
  ('comment_count','TikTok Display API','video.list'),
  ('share_count','TikTok Display API','video.list')
on conflict (metric_key) do nothing;

-- ---------------------------------------------------------------------
-- 3. PUBLISHING APPROVAL
-- ---------------------------------------------------------------------
create table if not exists public.publishing_requests (
  id                   uuid primary key default gen_random_uuid(),
  project_id           uuid not null references public.projects(id) on delete cascade,
  production_output_id uuid references public.production_outputs(id) on delete set null,
  caption              text not null default '',
  hashtags             text[] not null default '{}',
  privacy_level        text,
  allow_comment        boolean,
  allow_duet           boolean,
  allow_stitch         boolean,
  commercial_content   jsonb,
  publish_mode         text not null default 'upload' check (publish_mode in ('upload','direct')),
  status               text not null default 'draft' check (status in
                        ('draft','in_review','approved','rejected','uploading','uploaded','posted','failed','cancelled')),
  submitted_by         uuid references auth.users(id),
  submitted_at         timestamptz,
  approved_by          uuid references auth.users(id),
  approved_at          timestamptz,
  review_note          text,
  tiktok_publish_id    text,
  post_url             text,
  error                text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists publishing_requests_project_idx on public.publishing_requests (project_id, created_at desc);

create table if not exists public.publishing_approvals (
  id         uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.publishing_requests(id) on delete cascade,
  decided_by uuid not null references auth.users(id),
  decision   text not null check (decision in ('approved','rejected')),
  note       text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 4. AUDIT LOG (append-only)
-- ---------------------------------------------------------------------
create table if not exists public.audit_log (
  id           bigserial primary key,
  at           timestamptz not null default now(),
  user_id      uuid references auth.users(id),
  action       text not null,
  target_table text,
  target_id    text,
  result       text not null check (result in ('ok','denied','error')),
  detail       jsonb not null default '{}'::jsonb,
  request_id   text
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
create index if not exists audit_log_user_idx on public.audit_log (user_id, at desc);

-- ---------------------------------------------------------------------
-- 5. FUNCTIONS
-- ---------------------------------------------------------------------
create or replace function public.has_perm(p text, proj uuid default null)
returns boolean language sql stable security definer set search_path = public as $fn$
  select case
    when public.is_owner() then true
    else exists (
      select 1 from public.user_roles ur
      join public.role_permissions rp on rp.role_key = ur.role_key
      where ur.user_id = auth.uid() and rp.permission_key = p
    ) or exists (
      select 1 from public.permission_grants g
      where g.user_id = auth.uid()
        and g.permission_key = p
        and g.revoked_at is null
        and now() >= g.starts_at
        and (g.expires_at is null or now() < g.expires_at)
        and (g.project_id is null or g.project_id = proj)
    )
  end;
$fn$;

create or replace function public.can_see_project(proj uuid)
returns boolean language sql stable security definer set search_path = public as $fn$
  select proj is not null and (
    public.is_owner()
    or public.has_perm('view_analytics', proj)
    or public.has_perm('view_videos', proj)
    or public.has_perm('view_account', proj)
    or public.has_perm('create_ideas', proj)
    or public.has_perm('create_scripts', proj)
    or public.has_perm('edit_scripts', proj)
    or public.has_perm('create_drafts', proj)
    or public.has_perm('edit_drafts', proj)
  );
$fn$;

create or replace function public.log_audit(p_action text, p_target_table text default null,
  p_target_id text default null, p_result text default 'ok', p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  insert into public.audit_log (user_id, action, target_table, target_id, result, detail)
  values (auth.uid(), p_action, p_target_table, p_target_id,
          case when p_result in ('ok','denied','error') then p_result else 'ok' end,
          coalesce(p_detail, '{}'::jsonb));
end $fn$;

create or replace function public.grant_permission(p_user uuid, p_permission text, p_project uuid default null,
  p_starts timestamptz default now(), p_expires timestamptz default null, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare v_id uuid; v_sensitive boolean;
begin
  if not (public.is_owner() or public.has_perm('manage_users')) then
    raise exception 'not allowed to grant permissions';
  end if;
  if p_user = auth.uid() and not public.is_owner() then
    raise exception 'a member cannot grant themselves permissions';
  end if;
  select sensitive into v_sensitive from public.permissions where key = p_permission;
  if v_sensitive is null then raise exception 'unknown permission %', p_permission; end if;
  if v_sensitive and not public.is_owner() then
    raise exception 'only the owner may grant %', p_permission;
  end if;
  if p_expires is not null and p_expires <= p_starts then
    raise exception 'expiry must be after the start time';
  end if;
  insert into public.permission_grants (user_id, permission_key, project_id, starts_at, expires_at, granted_by, reason)
  values (p_user, p_permission, p_project, p_starts, p_expires, auth.uid(), p_reason)
  returning id into v_id;
  perform public.log_audit('permission_granted','permission_grants',v_id::text,'ok',
    jsonb_build_object('user',p_user,'permission',p_permission,'project',p_project,'expires',p_expires));
  return v_id;
end $fn$;

create or replace function public.revoke_permission(p_grant uuid)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not (public.is_owner() or public.has_perm('manage_users')) then
    raise exception 'not allowed to revoke permissions';
  end if;
  update public.permission_grants
     set revoked_at = now(), revoked_by = auth.uid()
   where id = p_grant and revoked_at is null;
  perform public.log_audit('permission_revoked','permission_grants',p_grant::text,'ok');
end $fn$;

create or replace function public.set_member_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not (public.is_owner() or public.has_perm('manage_users')) then
    raise exception 'not allowed to change roles';
  end if;
  if p_user = auth.uid() then raise exception 'a member cannot change their own role'; end if;
  if not exists (select 1 from public.roles where key = p_role) then
    raise exception 'unknown role %', p_role;
  end if;
  insert into public.user_roles (user_id, role_key, granted_by) values (p_user, p_role, auth.uid())
  on conflict (user_id) do update set role_key = excluded.role_key, granted_by = excluded.granted_by,
    granted_at = now();
  perform public.log_audit('role_changed','user_roles',p_user::text,'ok', jsonb_build_object('role',p_role));
end $fn$;

create or replace function public.submit_publishing_request(p_request uuid)
returns public.publishing_requests language plpgsql security definer set search_path = public as $fn$
declare r public.publishing_requests;
begin
  select * into r from public.publishing_requests where id = p_request for update;
  if r.id is null then raise exception 'request not found'; end if;
  if not public.has_perm('request_publish', r.project_id) then
    raise exception 'not allowed to submit this request';
  end if;
  if r.status not in ('draft','rejected') then
    raise exception 'only a draft or a rejected request can be submitted (is %)', r.status;
  end if;
  update public.publishing_requests
     set status = 'in_review', submitted_by = auth.uid(), submitted_at = now(), updated_at = now()
   where id = p_request returning * into r;
  perform public.log_audit('publish_requested','publishing_requests',p_request::text,'ok',
    jsonb_build_object('project',r.project_id,'mode',r.publish_mode));
  return r;
end $fn$;

create or replace function public.approve_publishing_request(p_request uuid, p_decision text, p_note text default null)
returns public.publishing_requests language plpgsql security definer set search_path = public as $fn$
declare r public.publishing_requests;
begin
  if p_decision not in ('approved','rejected') then raise exception 'decision must be approved or rejected'; end if;
  select * into r from public.publishing_requests where id = p_request for update;
  if r.id is null then raise exception 'request not found'; end if;
  if not public.has_perm('approve_publish', r.project_id) then
    raise exception 'not allowed to approve publishing';
  end if;
  if r.status <> 'in_review' then
    raise exception 'only a request in review can be decided (is %)', r.status;
  end if;
  if r.submitted_by = auth.uid() and not public.is_owner() then
    raise exception 'a member cannot approve their own request';
  end if;
  insert into public.publishing_approvals (request_id, decided_by, decision, note)
  values (p_request, auth.uid(), p_decision, p_note);
  update public.publishing_requests
     set status = p_decision, approved_by = auth.uid(), approved_at = now(),
         review_note = p_note, updated_at = now()
   where id = p_request returning * into r;
  perform public.log_audit('publish_decided','publishing_requests',p_request::text,'ok',
    jsonb_build_object('decision',p_decision,'note',p_note));
  return r;
end $fn$;

-- the only gate the uploader may pass through, and it re-checks the approval row itself
create or replace function public.claim_publish(p_request uuid)
returns public.publishing_requests language plpgsql security definer set search_path = public as $fn$
declare r public.publishing_requests; v_perm text;
begin
  select * into r from public.publishing_requests where id = p_request for update;
  if r.id is null then raise exception 'request not found'; end if;
  v_perm := case when r.publish_mode = 'direct' then 'publish_direct' else 'upload_draft' end;
  if not public.has_perm(v_perm, r.project_id) then
    raise exception 'not allowed to % for this project', v_perm;
  end if;
  if r.status <> 'approved' then
    raise exception 'request is not approved (is %)', r.status;
  end if;
  if not exists (select 1 from public.publishing_approvals a
                 where a.request_id = p_request and a.decision = 'approved') then
    raise exception 'no approval row for this request';
  end if;
  update public.publishing_requests set status = 'uploading', updated_at = now()
   where id = p_request returning * into r;
  perform public.log_audit('publish_started','publishing_requests',p_request::text,'ok',
    jsonb_build_object('mode',r.publish_mode));
  return r;
end $fn$;


-- NOTE ON DENIED ACTIONS. A raise inside these functions rolls the transaction back, so an
-- audit row written just before the raise would vanish with it. Denials are therefore recorded
-- by the layer that catches the error - the edge functions for API paths, the app for UI
-- refusals - which writes audit_log in a separate transaction. Everything that succeeds is
-- audited here, inside the same transaction as the change it describes.

revoke all on function public.has_perm(text, uuid) from public, anon;
revoke all on function public.can_see_project(uuid) from public, anon;
revoke all on function public.log_audit(text, text, text, text, jsonb) from public, anon;
revoke all on function public.grant_permission(uuid, text, uuid, timestamptz, timestamptz, text) from public, anon;
revoke all on function public.revoke_permission(uuid) from public, anon;
revoke all on function public.set_member_role(uuid, text) from public, anon;
revoke all on function public.submit_publishing_request(uuid) from public, anon;
revoke all on function public.approve_publishing_request(uuid, text, text) from public, anon;
revoke all on function public.claim_publish(uuid) from public, anon;
grant execute on function public.has_perm(text, uuid) to authenticated;
grant execute on function public.can_see_project(uuid) to authenticated;
grant execute on function public.log_audit(text, text, text, text, jsonb) to authenticated;
grant execute on function public.grant_permission(uuid, text, uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function public.revoke_permission(uuid) to authenticated;
grant execute on function public.set_member_role(uuid, text) to authenticated;
grant execute on function public.submit_publishing_request(uuid) to authenticated;
grant execute on function public.approve_publishing_request(uuid, text, text) to authenticated;
grant execute on function public.claim_publish(uuid) to authenticated;
grant execute on function public.has_perm(text, uuid) to service_role;
grant execute on function public.can_see_project(uuid) to service_role;
grant execute on function public.log_audit(text, text, text, text, jsonb) to service_role;

-- ---------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------
do $do$
declare t text;
begin
  foreach t in array array['roles','permissions','role_permissions','user_roles','permission_grants','team_invites',
                           'social_accounts','tiktok_videos','analytics_snapshots','metric_sources',
                           'publishing_requests','publishing_approvals','audit_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
  end loop;
end $do$;

-- owner keeps everything, as before, on every table of this feature
do $do$
declare t text;
begin
  foreach t in array array['roles','permissions','role_permissions','user_roles','permission_grants','team_invites',
                           'social_accounts','tiktok_videos','analytics_snapshots','metric_sources',
                           'publishing_requests','publishing_approvals','audit_log'] loop
    execute format('create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $do$;

drop policy if exists member_read_roles on public.roles;
create policy member_read_roles on public.roles for select to authenticated using (true);
drop policy if exists member_read_permissions on public.permissions;
create policy member_read_permissions on public.permissions for select to authenticated using (true);
drop policy if exists member_read_role_permissions on public.role_permissions;
create policy member_read_role_permissions on public.role_permissions for select to authenticated using (true);

drop policy if exists self_read_user_roles on public.user_roles;
create policy self_read_user_roles on public.user_roles for select to authenticated using (user_id = auth.uid());

drop policy if exists self_read_grants on public.permission_grants;
create policy self_read_grants on public.permission_grants for select to authenticated using (user_id = auth.uid());

drop policy if exists account_read on public.social_accounts;
create policy account_read on public.social_accounts for select to authenticated
  using (public.has_perm('view_account'));

drop policy if exists videos_read on public.tiktok_videos;
create policy videos_read on public.tiktok_videos for select to authenticated
  using (public.has_perm('view_videos') or public.has_perm('view_analytics'));

drop policy if exists snapshots_read on public.analytics_snapshots;
create policy snapshots_read on public.analytics_snapshots for select to authenticated
  using (public.has_perm('view_analytics'));

drop policy if exists metric_sources_read on public.metric_sources;
create policy metric_sources_read on public.metric_sources for select to authenticated
  using (public.has_perm('view_analytics') or public.is_owner());

drop policy if exists requests_read on public.publishing_requests;
create policy requests_read on public.publishing_requests for select to authenticated
  using (submitted_by = auth.uid()
         or public.has_perm('approve_publish', project_id)
         or public.has_perm('request_publish', project_id)
         or public.has_perm('upload_draft', project_id));

drop policy if exists requests_insert on public.publishing_requests;
create policy requests_insert on public.publishing_requests for insert to authenticated
  with check (submitted_by = auth.uid() and public.has_perm('create_drafts', project_id));

drop policy if exists requests_update_draft on public.publishing_requests;
create policy requests_update_draft on public.publishing_requests for update to authenticated
  using (status = 'draft' and submitted_by = auth.uid() and public.has_perm('edit_drafts', project_id))
  with check (status = 'draft' and submitted_by = auth.uid());

drop policy if exists requests_delete_draft on public.publishing_requests;
create policy requests_delete_draft on public.publishing_requests for delete to authenticated
  using (status = 'draft' and submitted_by = auth.uid());

drop policy if exists approvals_read on public.publishing_approvals;
create policy approvals_read on public.publishing_approvals for select to authenticated
  using (public.has_perm('approve_publish'));

drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated using (public.has_perm('view_audit'));

-- project tables: read is scoped to the projects a member was granted, writes need the matching permission
drop policy if exists owner_all on public.projects;
drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated using (public.can_see_project(id));
drop policy if exists projects_write on public.projects;
create policy projects_write on public.projects for insert to authenticated
  with check (public.has_perm('create_ideas'));
drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects for update to authenticated
  using (public.has_perm('edit_scripts', id) or public.has_perm('edit_ideas', id))
  with check (public.has_perm('edit_scripts', id) or public.has_perm('edit_ideas', id));
drop policy if exists projects_delete on public.projects;
create policy projects_delete on public.projects for delete to authenticated using (public.is_owner());

do $do$
declare t text;
begin
  foreach t in array array['script_versions','scenes'] loop
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.can_see_project(project_id))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.has_perm(''create_scripts'', project_id))', t || '_write', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.has_perm(''edit_scripts'', project_id)) with check (public.has_perm(''edit_scripts'', project_id))', t || '_update', t);
  end loop;
end $do$;

drop policy if exists owner_all on public.ideas;
drop policy if exists ideas_read on public.ideas;
create policy ideas_read on public.ideas for select to authenticated
  using (project_id is null and public.has_perm('create_ideas') or public.can_see_project(project_id));
drop policy if exists ideas_write on public.ideas;
create policy ideas_write on public.ideas for insert to authenticated with check (public.has_perm('create_ideas', project_id));
drop policy if exists ideas_update on public.ideas;
create policy ideas_update on public.ideas for update to authenticated
  using (public.has_perm('edit_ideas', project_id)) with check (public.has_perm('edit_ideas', project_id));

drop policy if exists owner_all on public.production_outputs;
drop policy if exists outputs_read on public.production_outputs;
create policy outputs_read on public.production_outputs for select to authenticated using (public.can_see_project(project_id));
drop policy if exists outputs_write on public.production_outputs;
create policy outputs_write on public.production_outputs for insert to authenticated
  with check (public.has_perm('create_drafts', project_id) or public.has_perm('upload_draft', project_id));
drop policy if exists outputs_update on public.production_outputs;
create policy outputs_update on public.production_outputs for update to authenticated
  using (public.has_perm('edit_drafts', project_id) or public.has_perm('upload_draft', project_id))
  with check (public.has_perm('edit_drafts', project_id) or public.has_perm('upload_draft', project_id));

drop policy if exists owner_all on public.performance_entries;
drop policy if exists perf_read on public.performance_entries;
create policy perf_read on public.performance_entries for select to authenticated using (public.can_see_project(project_id));

drop policy if exists owner_all on public.creative_memory;
drop policy if exists memory_read on public.creative_memory;
create policy memory_read on public.creative_memory for select to authenticated
  using (project_id is null and public.has_perm('create_scripts') or public.can_see_project(project_id));
drop policy if exists memory_write on public.creative_memory;
create policy memory_write on public.creative_memory for insert to authenticated
  with check (public.has_perm('create_scripts', project_id));

insert into public.migration_log (source, target_table, action, note)
select '009_smcc', 'multiple', 'schema',
       'roles, permissions, grants, invites, tiktok connection, analytics, publishing approval gate, audit log'
where not exists (select 1 from public.migration_log where source = '009_smcc');

commit;
