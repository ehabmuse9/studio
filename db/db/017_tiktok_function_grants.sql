-- =====================================================================
-- STUDIO ON SUPABASE - 017: EXECUTE on consume_oauth_state for service_role
-- =====================================================================
-- db/015 revoked the state-consuming function from public and never
-- granted it to the edge functions' role. The result was not an obvious
-- error: the callback caught the RPC failure and answered
--
--   {"error":"state_consume_failed"}
--
-- for every login, with a valid state or not, so the whole login died
-- before it ever reached TikTok.
--
-- Applied to the live database by hand first, then recorded here.
-- Safe to run twice.
-- =====================================================================

grant execute on function public.consume_oauth_state(text) to service_role;
grant execute on function public.consume_oauth_state(text) to authenticated;
