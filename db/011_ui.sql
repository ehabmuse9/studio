-- 011: what the UI needs to read and write, and one narrow door for the audit log.
--
-- Two separate problems found while building the screens:
--   1. The SMCC tables were created without table-level grants for `authenticated`, so the owner
--      got "permission denied" on publishing_approvals and friends even though the RLS policies
--      allow him. Grants restore the normal Supabase posture: the table is reachable, the RLS
--      policy decides the rows.
--   2. audit_log is deliberately left ungranted. Reads go through audit_list(), a security-definer
--      function that checks the caller, so the privilege-level denial stays in place.

begin;

grant select on public.profiles, public.user_roles, public.permission_grants, public.team_invites,
                public.roles, public.permissions, public.role_permissions,
                public.publishing_requests, public.publishing_approvals,
                public.social_accounts, public.tiktok_videos, public.analytics_snapshots,
                public.metric_sources
  to authenticated;

grant insert, update, delete on public.team_invites to authenticated;

create or replace function public.audit_list(p_limit int default 200)
returns setof public.audit_log
language plpgsql security definer set search_path = public as $fn$
begin
  if not (public.is_owner() or public.has_perm('view_audit')) then
    raise exception 'not allowed to read the audit log';
  end if;
  return query
    select * from public.audit_log
     order by at desc
     limit greatest(1, least(coalesce(p_limit, 200), 500));
end $fn$;

revoke all on function public.audit_list(int) from public, anon;
grant execute on function public.audit_list(int) to authenticated;

commit;
