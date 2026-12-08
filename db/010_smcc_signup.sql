-- 010: team signups, gated by an invite link instead of a hard-coded address.
-- Replaces the 004/005 guard. Owner access is unchanged; a new member lands with NO access
-- until an invite names their role, and never inherits the legacy 'worker' role.

begin;

-- profiles.role gains 'member': a signed-up person with no studio access until granted.
-- drop whatever the role check is called, rather than guessing its generated name
do $do$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.profiles'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%role%' loop
    execute format('alter table public.profiles drop constraint %I', c);
  end loop;
end $do$;
alter table public.profiles
  add constraint profiles_role_check check (role in ('owner','worker','member'));

-- the address is allowed if it is the owner's, or an unexpired unused invite exists for it.
create or replace function public.studio_email_allowed(p_email text)
returns boolean language sql stable security definer set search_path = public as $fn$
  select lower(btrim(coalesce(p_email, ''))) = 'ehabmuse9@gmail.com'
      or exists (
        select 1 from public.team_invites i
        where lower(i.email) = lower(btrim(coalesce(p_email, '')))
          and i.accepted_at is null
          and i.expires_at > now()
      );
$fn$;

create or replace function public.only_one_account()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if not public.studio_email_allowed(new.email) then
    raise exception 'signups are closed: this address has no invitation';
  end if;
  return new;
end $fn$;

drop trigger if exists trg_only_one_account on auth.users;
create trigger trg_only_one_account
  before insert on auth.users
  for each row execute function public.only_one_account();

-- a new auth user becomes the owner only if there is no owner yet; everyone else is a member
-- with no access, and picks up the role from their invite when one exists.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $fn$
declare v_role text; v_invite public.team_invites;
begin
  if lower(coalesce(new.email, '')) = 'ehabmuse9@gmail.com'
     and not exists (select 1 from public.profiles where role = 'owner') then
    v_role := 'owner';
  else
    v_role := 'member';
  end if;

  insert into public.profiles (user_id, role, display_name)
  values (new.id, v_role, coalesce(new.email, ''))
  on conflict (user_id) do nothing;

  select * into v_invite from public.team_invites
   where lower(email) = lower(coalesce(new.email, ''))
     and accepted_at is null and expires_at > now()
   order by created_at desc limit 1;

  if v_invite.id is not null then
    insert into public.user_roles (user_id, role_key, granted_by)
    values (new.id, v_invite.role_key, v_invite.invited_by)
    on conflict (user_id) do update set role_key = excluded.role_key, granted_by = excluded.granted_by, granted_at = now();
    update public.team_invites set accepted_at = now(), accepted_by = new.id where id = v_invite.id;
  end if;

  insert into public.audit_log (user_id, action, target_table, target_id, result, detail)
  values (new.id, 'user_signed_up', 'profiles', new.id::text, 'ok',
          jsonb_build_object('role', v_role, 'invite', v_invite.id));
  return new;
end $fn$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.migration_log (source, target_table, action, note)
select '010_smcc_signup', 'auth.users', 'guard',
       'signup allowed only for the owner address or an unexpired invite; new members get role member with no access; invite role applied on signup'
where not exists (select 1 from public.migration_log where source = '010_smcc_signup');

commit;
