// tiktok-auth-token: signed-in user only. action=status | refresh | disconnect
// Refresh rotates the refresh token and stores the new pair.
// Disconnect revokes at TikTok first, then deletes the stored tokens.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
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
  const action = String((body as Record<string, unknown>).action ?? "status");

  const { data: row } = await admin.from("oauth_tokens")
    .select("access_token, refresh_token, expires_at, scope, updated_at")
    .eq("user_id", user.id).eq("provider", "tiktok").maybeSingle();

  const needsRefresh = !!row?.expires_at &&
    new Date(row.expires_at).getTime() < Date.now() + 5 * 60 * 1000;

  if (action === "status") {
    return json({
      connected: !!row,
      expires_at: row?.expires_at ?? null,
      scope: row?.scope ?? null,
      updated_at: row?.updated_at ?? null,
      needs_refresh: !!row && needsRefresh,
    });
  }

  if (action === "refresh") {
    if (!row?.refresh_token) return json({ error: "not_connected" }, 400);
    if (!clientKey || !clientSecret) return json({ error: "server_not_configured" }, 500);
    const r = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-store" },
      body: new URLSearchParams({
        client_key: clientKey,
        client_secret: clientSecret,
        grant_type: "refresh_token",
        refresh_token: row.refresh_token,
      }),
    });
    const tok = await r.json().catch(() => ({} as Record<string, unknown>));
    if (!r.ok || !tok.access_token) {
      const why = (tok as Record<string, unknown>).error_description ??
        (tok as Record<string, unknown>).error ?? `HTTP ${r.status}`;
      return json({ error: "refresh_failed", detail: String(why) }, 400);
    }
    const now = Date.now();
    const expiresAt = tok.expires_in
      ? new Date(now + Number(tok.expires_in) * 1000).toISOString() : null;
    const { error: upErr } = await admin.from("oauth_tokens").upsert({
      user_id: user.id,
      provider: "tiktok",
      access_token: tok.access_token,
      refresh_token: tok.refresh_token ?? row.refresh_token,
      expires_at: expiresAt,
      refresh_expires_at: tok.refresh_expires_in
        ? new Date(now + Number(tok.refresh_expires_in) * 1000).toISOString()
        : null,
      scope: tok.scope ?? row.scope ?? null,
      open_id: tok.open_id ?? null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id,provider" });
    if (upErr) return json({ error: "store_failed", detail: upErr.message }, 500);
    return json({ refreshed: true, expires_at: expiresAt });
  }

  if (action === "disconnect") {
    let revoked = false;
    let detail: string | null = null;
    if (row?.access_token && clientKey && clientSecret) {
      const r = await fetch("https://open.tiktokapis.com/v2/oauth/revoke/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "Cache-Control": "no-store" },
        body: new URLSearchParams({
          client_key: clientKey,
          client_secret: clientSecret,
          token: row.access_token,
        }),
      });
      const j = await r.json().catch(() => ({} as Record<string, unknown>));
      revoked = r.ok && !(j as Record<string, unknown>).error;
      detail = String((j as Record<string, unknown>).error_description ??
        (j as Record<string, unknown>).error ?? "");
    }
    const { error: delErr } = await admin.from("oauth_tokens")
      .delete().eq("user_id", user.id).eq("provider", "tiktok");
    if (delErr) return json({ error: "delete_failed", detail: delErr.message }, 500);
    return json({ connected: false, revoked, detail });
  }

  return json({ error: "unknown_action" }, 400);
});
