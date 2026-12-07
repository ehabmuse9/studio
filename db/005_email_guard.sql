-- 005: the signup guard compares a normalized address, and exposes the test hook.
-- Same rule as 004, written so it can be tested directly:
--   select public.studio_email_allowed('EHABMUSE9@GMAIL.COM ');
--   select public.studio_email_allowed('stranger@gmail.com');

create or replace function public.studio_email_allowed(p_email text)
returns boolean language sql immutable as $fn$
  select lower(btrim(coalesce(p_email, ''))) = 'ehabmuse9@gmail.com';
$fn$;

create or replace function public.only_one_account()
returns trigger language plpgsql security definer set search_path = public as $fn$
begin
  if not public.studio_email_allowed(new.email) then
    raise exception 'signups are closed for this studio';
  end if;
  return new;
end $fn$;

drop trigger if exists trg_only_one_account on auth.users;
create trigger trg_only_one_account
  before insert on auth.users
  for each row execute function public.only_one_account();

insert into public.migration_log (source, target_table, action, note)
select '005_email_guard', 'auth.users', 'normalize',
       'signup guard compares lower(btrim(email)) against ehabmuse9@gmail.com; test hook public.studio_email_allowed(text)'
where not exists (select 1 from public.migration_log where source = '005_email_guard');
