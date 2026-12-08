-- 011: one narrow read path for the audit log, so the owner can see it in the UI.
-- The table has RLS policies but no table-level SELECT grant for `authenticated`, so even the
-- owner got "42501: permission denied for table audit_log". Granting SELECT on the table would
-- open reads to every signed-in user, gated only by policy. A security-definer function that
-- checks the caller keeps the privilege-level denial intact and gives the UI exactly one door.

begin;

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
