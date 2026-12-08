// tiktok-auth-start: begins TikTok Login Kit. Signed-in user only.
// Creates a single-use state bound to that user, then returns the TikTok
// authorise URL (or 302s to it when called with ?go=1).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

// Scopes requested at authorise time. TikTok bakes these into the token, so a
// token can only ever carry what this string asks for. Keep it comma separated
// (Login Kit web) and in sync with what the studio actually reads.
const SCOPES = "user.info.basic,user.info.stats,video.list";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "server_misconfigured", detail: "supabase env missing" }, 500);
  }
  if (!clientKey) {
    return json({ error: "server_not_configured", detail: "TIKTOK_CLIENT_KEY is not set yet" }, 500);
  }

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "not_signed_in" }, 401);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  const user = userData?.user;
  if (userErr || !user) return json({ error: "not_signed_in", detail: userErr?.message ?? null }, 401);

  const redirectUri = Deno.env.get("TIKTOK_REDIRECT_URI") ??
    "https://ehabmuse9.github.io/studio/tiktok-callback.html";

  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const state = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  const { error: insErr } = await admin.from("oauth_states").insert({
    user_id: user.id,
    provider: "tiktok",
    state,
    expires_at: expiresAt,
  });
  if (insErr) return json({ error: "state_store_failed", detail: insErr.message }, 500);

  const authorize = new URL("https://www.tiktok.com/v2/auth/authorize/");
  authorize.searchParams.set("client_key", clientKey);
  authorize.searchParams.set("scope", SCOPES);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("redirect_uri", redirectUri);
  authorize.searchParams.set("state", state);

  const authorizeUrl = authorize.toString().replace(/%2C/g, ",");

  if (new URL(req.url).searchParams.get("go") === "1") {
    return new Response(null, {
      status: 302,
      headers: { ...CORS, Location: authorizeUrl, "Cache-Control": "no-store" },
    });
  }

  return json({
    authorize_url: authorizeUrl,
    redirect_uri: redirectUri,
    scope: SCOPES,
    state_expires_at: expiresAt,
  });
});
