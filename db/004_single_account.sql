-- 004: one account only, enforced in the database.
-- The auth settings API needs a token scope this project's token does not have,
-- so the rule is enforced where it cannot be bypassed: a trigger on auth.users
-- refuses every email except his.
-- It also removes, exactly once, the hand-made auth row that 003 created, because
-- GoTrue fails on it with "Database error checking email". After that row is
-- replaced through the Auth admin API, 003's block sees an existing user and does
-- nothing, and this delete is skipped because the log row below already exists.

create or replace function public.only_one_account()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if lower(coalesce(new.email, '')) <> 'ehabmuse9@gmail.com' then
    raise exception 'signups are closed for this studio';
  end if;
  return new;
end $fn$;

drop trigger if exists trg_only_one_account on auth.users;
create trigger trg_only_one_account
  before insert on auth.users
  for each row execute function public.only_one_account();

do $do$
begin
  if exists (select 1 from public.migration_log where source = '004_single_account') then
    return;
  end if;
  delete from auth.identities
   where user_id in (select id from auth.users where lower(email) = 'ehabmuse9@gmail.com');
  delete from auth.users where lower(email) = 'ehabmuse9@gmail.com';
  insert into public.migration_log (source, target_table, action, note)
  values ('004_single_account', 'auth.users', 'guard',
          'signups closed at the database level; hand-made auth row from 003 removed so the admin API can create the account');
end $do$;
