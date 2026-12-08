-- =====================================================================
-- STUDIO ON SUPABASE - 016: service_role grants for the TikTok tables
-- =====================================================================
-- db/015 revoked anon and authenticated from oauth_states and
-- oauth_tokens, which is right: the browser must never read a token.
-- But the edge functions write to those tables as service_role, and a
-- revoke for anon and authenticated does not leave service_role with
-- usable grants on every project. Without them tiktok-auth-start answers
--
--   500 {"error":"state_store_failed",
--        "detail":"permission denied for table oauth_states"}
--
-- which is exactly what happened the first time the secrets were set.
-- The fix was applied to the live database by hand; this file records it.
--
-- Safe to run twice.
-- =====================================================================

grant usage on schema public to service_role;
grant all on public.oauth_states to service_role;
grant all on public.oauth_tokens to service_role;
