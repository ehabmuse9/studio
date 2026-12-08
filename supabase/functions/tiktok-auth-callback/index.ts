// tiktok-auth-callback: called by tiktok-callback.html on the verified
// domain, never by TikTok directly. The page posts {code, state} with the
// user's session token in the Authorization header.
//
// Three checks before a single token is minted:
//   1. the caller has a valid session (JWT verified by the gateway and again
//      here through auth.getUser),
//   2. the state row exists, is unexpired, unused, and belongs to THAT user,
//   3. the state is consumed in one atomic update, so a replay finds nothing.
// The Client Secret stays in this function's environment. It is never sent
// to the browser and never stored in the repo.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "https://ehabmuse9.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientKey = Deno.env.get("TIKTOK_CLIENT_KEY");
  const clientSecret = Deno.env.get("TIKTOK_CLIENT_SECRET");
  if (!supabaseUrl || !serviceKey) return json({ error: "server_misconfigured" }, 500);

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "not_signed_in" }, 401);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  const user = userData?.user;
  if (userErr || !user) return json({ error: "not_signed_in", detail: userErr?.message ?? null }, 401);

  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const url = new URL(req.url);
  const code = String((body as Record<string, unknown>).code ?? url.searchParams.get("code") ?? "");
  const state = String((body as Record<string, unknown>).state ?? url.searchParams.get("state") ?? "");
  if (!code || !state) return json({ error: "missing_code_or_state" }, 400);

  if (!clientKey || !clientSecret) {
    return json({ error: "server_not_configured", detail: "TIKTOK_CLIENT_KEY or TIKTOK_CLIENT_SECRET is not set" }, 500);
  }

  // 2. the state must belong to the caller before anything is consumed
  const { data: row, error: selErr } = await admin.from("oauth_states")
    .select("user_id, expires_at, used_at")
    .eq("state", state).eq("provider", "tiktok").maybeSingle();
  if (selErr) return json({ error: "state_lookup_failed", detail: selErr.message }, 500);
  if (!row) return json({ error: "state_not_found", error_description: "الـ state غلط أو اتستخدم قبل كده. ابدأ الربط من جديد." }, 400);
  if (row.user_id !== user.id) return json({ error: "state_user_mismatch", error_description: "الـ state ده مش بتاع الجلسة دي." }, 403);
  if (row.used_at) return json({ error: "state_already_used", error_description: "الـ state اتستخدم قبل كده. ابدأ الربط من جديد." }, 400);
  if (new Date(row.expires_at).getTime() < Date.now()) {
    return json({ error: "state_expired", error_description: "الـ state عدّى وقته (١٠ دقايق). ابدأ الربط من جديد." }, 400);
  }

  // 3. consume it atomically; a second callback in flight gets nothing
  const { data: consumed, error: conErr } = await admin.rpc("consume_oauth_state", { p_state: state });
  if (conErr) return json({ error: "state_consume_failed", detail: conErr.message }, 500);
  const got = Array.isArray(consumed) ? consumed[0] : consumed;
  if (!got) return json({ error: "state_already_used", error_description: "الـ state اتستخدم قبل كده. ابدأ الربط من جديد." }, 400);

  const redirectUri = Deno.env.get("TIKTOK_REDIRECT_URI") ??
    "https://ehabmuse9.github.io/studio/tiktok-callback.html";

  const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-store" },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
  });
  const tok = await res.json().catch(() => ({} as Record<string, unknown>));
  if (!res.ok || !tok.access_token) {
    const why = (tok as Record<string, unknown>).error_description ??
      (tok as Record<string, unknown>).error ?? `HTTP ${res.status}`;
    return json({ error: "exchange_failed", error_description: String(why) }, 400);
  }

  const now = Date.now();
  const expiresAt = tok.expires_in ? new Date(now + Number(tok.expires_in) * 1000).toISOString() : null;
  const { error: upErr } = await admin.from("oauth_tokens").upsert({
    user_id: user.id,
    provider: "tiktok",
    access_token: tok.access_token,
    refresh_token: tok.refresh_token ?? null,
    expires_at: expiresAt,
    refresh_expires_at: tok.refresh_expires_in
      ? new Date(now + Number(tok.refresh_expires_in) * 1000).toISOString()
      : null,
    scope: tok.scope ?? null,
    open_id: tok.open_id ?? null,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,provider" });
  if (upErr) return json({ error: "store_failed", detail: upErr.message }, 500);

  return json({ connected: true, expires_at: expiresAt, scope: tok.scope ?? null });
});
