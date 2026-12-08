-- =====================================================================
-- STUDIO ON SUPABASE - 015: TikTok Login Kit OAuth storage
-- =====================================================================
-- Two tables, both closed to anon and authenticated: only the edge
-- functions reach them, with the service role. The browser never sees a
-- token; it only asks public.tiktok_status() whether an account is linked.
--
-- oauth_states is the CSRF protection: one row per authorise attempt,
-- bound to the signed-in user, single use, ten minutes to live. The
-- callback consumes it with one atomic update, so a replayed or expired
-- state cannot pass.
--
-- Safe to run twice.
-- =====================================================================

create table if not exists public.oauth_states (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'tiktok',
  state text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create index if not exists oauth_states_user_idx on public.oauth_states (user_id, provider);

alter table public.oauth_states enable row level security;
revoke all on public.oauth_states from anon, authenticated;

create table if not exists public.oauth_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'tiktok',
  access_token text not null,
  refresh_token text,
  expires_at timestamptz,
  refresh_expires_at timestamptz,
  scope text,
  open_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

alter table public.oauth_tokens enable row level security;
revoke all on public.oauth_tokens from anon, authenticated;

create or replace function public.consume_oauth_state(p_state text)
returns table (user_id uuid, provider text)
language sql security definer set search_path = public as $fn$
  update public.oauth_states
     set used_at = now()
   where state = p_state
     and used_at is null
     and expires_at > now()
  returning oauth_states.user_id, oauth_states.provider;
$fn$;

revoke all on function public.consume_oauth_state(text) from public;

create or replace function public.tiktok_status()
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  t public.oauth_tokens;
begin
  select * into t from public.oauth_tokens
   where user_id = auth.uid() and provider = 'tiktok';
  if t.user_id is null then
    return jsonb_build_object('connected', false);
  end if;
  return jsonb_build_object(
    'connected', true,
    'expires_at', t.expires_at,
    'scope', t.scope,
    'updated_at', t.updated_at,
    'needs_refresh', (t.expires_at is not null and t.expires_at < now() + interval '5 minutes')
  );
end $fn$;

revoke all on function public.tiktok_status() from public;
grant execute on function public.tiktok_status() to authenticated;

insert into public.migration_log (source, legacy_id, target_table, action, note)
select 'db:015', 'tiktok-oauth', 'oauth_tokens', 'applied',
       'tiktok login kit oauth: states table for csrf, tokens table closed to the browser, status rpc for the ui'
 where not exists (select 1 from public.migration_log where source = 'db:015');
