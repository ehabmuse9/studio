-- db/018_tiktok_status_openid.sql
-- tiktok_status() also returns open_id, so the studio card can show which TikTok
-- account is linked instead of a generic "connected".
-- The live database already carries this definition; this file exists so the
-- repo matches what is deployed. Safe to re-run.

create or replace function public.tiktok_status()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  t public.oauth_tokens;
begin
  select * into t
  from public.oauth_tokens
  where user_id = auth.uid() and provider = 'tiktok';

  if t.user_id is null then
    return jsonb_build_object('connected', false);
  end if;

  return jsonb_build_object(
    'connected', true,
    'open_id', t.open_id,
    'expires_at', t.expires_at,
    'scope', t.scope,
    'updated_at', t.updated_at,
    'needs_refresh', (t.expires_at is not null and t.expires_at < now() + interval '5 minutes')
  );
end
$function$;

grant execute on function public.tiktok_status() to authenticated, service_role;
