-- db/019_tiktok_refresh_schedule.sql
-- Keeps the TikTok user token fresh without a human.
--
-- TikTok access tokens live 2 hours; the refresh token lives 180 days and is
-- ROTATED on every refresh (the previous one stops working immediately). So a
-- scheduled refresh has to (a) run well inside 2 hours and (b) store the new
-- pair in the same breath. That work is done by the edge function
-- tiktok-auth-token, which owns the client secret.
--
-- The scheduler call carries an x-cron-secret header. Only the SHA-256 of that
-- secret is stored in the database; the secret itself lives in Supabase Vault
-- and is read by pg_cron at fire time. Nothing secret is in this file.

create table if not exists public.app_secrets (
  name text primary key,
  sha256 text not null,
  created_at timestamptz not null default now()
);

alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
grant all on public.app_secrets to service_role;

-- One secret per name, generated in the database so it is never typed anywhere.
do $$
declare
  s text;
begin
  set local search_path = public, extensions, vault;

  select decrypted_secret into s
  from vault.decrypted_secrets
  where name = 'tiktok_cron_secret';

  if s is null then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'tiktok_cron_secret',
      'x-cron-secret for the tiktok-auth-token scheduler path'
    );
    select decrypted_secret into s
    from vault.decrypted_secrets
    where name = 'tiktok_cron_secret';
  end if;

  insert into public.app_secrets (name, sha256)
  values ('tiktok_cron', encode(extensions.digest(s, 'sha256'), 'hex'))
  on conflict (name) do update set sha256 = excluded.sha256;
end
$$;

-- pg_net lets pg_cron make the HTTPS call to the edge function.
create extension if not exists pg_net with schema extensions;

-- Every 45 minutes: the function refreshes only when the stored token has less
-- than an hour left, so in practice the token is renewed roughly every 90
-- minutes and never drops below ~30 minutes of life.
do $$
begin
  perform cron.unschedule('tiktok-token-refresh');
exception when others then
  null;
end
$$;

select cron.schedule(
  'tiktok-token-refresh',
  '*/45 * * * *',
  $job$
  select net.http_post(
    url := 'https://pmasbjnnzkfrnqpolnzi.supabase.co/functions/v1/tiktok-auth-token',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer sb_publishable_PdQfhO9DjlIRVieWg7I0-Q_i_L9A2a0',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'tiktok_cron_secret')
    ),
    body := '{"action":"refresh","scheduled":true}'::jsonb
  );
  $job$
);
