// tiktok-auth-token
// Signed-in user only, plus one scheduler path guarded by a shared secret whose
// SHA-256 lives in public.app_secrets (the secret itself is in Vault).
// actions: status | refresh | me | probe | disconnect
//
// Refresh rotates the refresh token. TikTok invalidates the previous refresh
// token as soon as a new one is issued, so every write is a compare-and-swap on
// the refresh token we sent: if another refresh already rotated it, we never
// overwrite the newer pair.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const FORM = "application/x-www-form-urlencoded";

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({}, CORS, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    }),
  });
}

function hex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return hex(new Uint8Array(buf));
}

function minutesLeft(expiresAt) {
  if (!expiresAt) return -1;
  return (new Date(expiresAt).getTime() - Date.now()) / 60000;
}

function isoIn(seconds) {
  return new Date(Date.now() + Number(seconds) * 1000).toISOString();
}

async function doRefresh(admin, row, clientKey, clientSecret) {
  const sent = row.refresh_token;
  const form = new URLSearchParams();
  form.set("client_key", clientKey);
  form.set("client_secret", clientSecret);
  form.set("grant_type", "refresh_token");
  form.set("refresh_token", sent);

  const r = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": FORM, "Cache-Control": "no-store" },
    body: form,
  });
  let tok = {};
  try {
    tok = await r.json();
  } catch (_e) {
    tok = {};
  }
  if (!r.ok || !tok.access_token) {
    const code = String(tok.error || "http_" + r.status);
    return {
      ok: false,
      error: code === "invalid_grant" ? "needs_reauth" : "refresh_failed",
      tiktok_error: code,
      detail: String(tok.error_description || ""),
      log_id: tok.log_id || null,
    };
  }
  const patch = {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token || sent,
    expires_at: tok.expires_in ? isoIn(tok.expires_in) : null,
    refresh_expires_at: tok.refresh_expires_in ? isoIn(tok.refresh_expires_in) : null,
    scope: tok.scope || row.scope || null,
    open_id: tok.open_id || row.open_id || null,
    updated_at: new Date().toISOString(),
  };
  const res = await admin.from("oauth_tokens")
    .update(patch)
    .eq("user_id", row.user_id)
    .eq("provider", "tiktok")
    .eq("refresh_token", sent)
    .select("user_id");
  if (res.error) {
    return { ok: false, error: "store_failed", detail: res.error.message };
  }
  if (!res.data || res.data.length === 0) {
    return {
      ok: false,
      error: "refresh_raced",
      detail: "another refresh rotated the token first; stored pair left untouched",
    };
  }
  return {
    ok: true,
    rotated: (tok.refresh_token || sent) !== sent,
    expires_at: patch.expires_at,
    refresh_expires_at: patch.refresh_expires_at,
    minutes_left: patch.expires_at ? Math.round(minutesLeft(patch.expires_at)) : null,
  };
}

async function callUserInfo(accessToken) {
  const url = "https://open.tiktokapis.com/v2/user/info/?fields=open_id,union_id,display_name,avatar_url";
  const r = await fetch(url, {
    headers: { Authorization: "Bearer " + accessToken, "Cache-Control": "no-store" },
  });
  let body = {};
  try {
    body = await r.json();
  } catch (_e) {
    body = {};
  }
  return { status: r.status, body: body };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientKey = Deno.env.get("TIKTOK_CLIENT_KEY");
  const clientSecret = Deno.env.get("TIKTOK_CLIENT_SECRET");
  if (!supabaseUrl || !serviceKey) return json({ error: "server_misconfigured" }, 500);
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  let body = {};
  try {
    body = await req.json();
  } catch (_e) {
    body = {};
  }
  const action = String(body.action || "status");

  // ---- scheduler path -------------------------------------------------------
  const cronSecret = req.headers.get("x-cron-secret");
  if (cronSecret) {
    const sec = await admin.from("app_secrets").select("sha256").eq("name", "tiktok_cron").maybeSingle();
    const want = sec.data ? sec.data.sha256 : null;
    const got = await sha256hex(cronSecret);
    if (!want || got !== want) return json({ error: "bad_cron_secret" }, 401);

    const q = await admin.from("oauth_tokens")
      .select("user_id, access_token, refresh_token, expires_at, scope, open_id, updated_at")
      .eq("provider", "tiktok").maybeSingle();
    const row = q.data;
    if (!row || !row.refresh_token) return json({ scheduled: true, skipped: "not_connected" });
    const left = minutesLeft(row.expires_at);
    if (left > 60) return json({ scheduled: true, skipped: "not_due", minutes_left: Math.round(left) });
    const out = await doRefresh(admin, row, clientKey, clientSecret);
    if (!out.ok) console.error("scheduled_refresh_failed " + JSON.stringify(out));
    return json(Object.assign({ scheduled: true, refreshed: out.ok }, out));
  }

  // ---- user path ------------------------------------------------------------
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "not_signed_in" }, 401);
  const who = await admin.auth.getUser(jwt);
  const user = who.data ? who.data.user : null;
  if (who.error || !user) {
    return json({ error: "not_signed_in", detail: who.error ? who.error.message : null }, 401);
  }

  async function load() {
    const q = await admin.from("oauth_tokens")
      .select("user_id, access_token, refresh_token, expires_at, refresh_expires_at, scope, open_id, updated_at")
      .eq("user_id", user.id).eq("provider", "tiktok").maybeSingle();
    return q.data;
  }

  const row = await load();

  if (action === "status") {
    const left = row ? minutesLeft(row.expires_at) : -1;
    return json({
      connected: !!row,
      expires_at: row ? row.expires_at : null,
      refresh_expires_at: row ? row.refresh_expires_at : null,
      minutes_left: row ? Math.round(left) : null,
      scope: row ? row.scope : null,
      open_id: row ? row.open_id : null,
      updated_at: row ? row.updated_at : null,
      needs_refresh: !!row && left < 10,
    });
  }

  if (action === "probe") {
    if (!row || !row.access_token) return json({ error: "not_connected" }, 400);
    const out = await callUserInfo(row.access_token);
    return json({ probe: true, http: out.status, tiktok: out.body });
  }

  if (action === "me") {
    if (!row || !row.refresh_token) return json({ error: "not_connected" }, 400);
    let refreshed = null;
    if (minutesLeft(row.expires_at) < 10) {
      refreshed = await doRefresh(admin, row, clientKey, clientSecret);
      if (!refreshed.ok) {
        return json({ error: refreshed.error, detail: refreshed.detail, log_id: refreshed.log_id }, 400);
      }
    }
    let fresh = await load();
    let out = await callUserInfo(fresh.access_token);
    // A 401 here means the stored token was rejected even though we thought it
    // was valid: refresh once and retry, so a stale clock never looks like a
    // broken link.
    if (out.status === 401 && fresh.refresh_token) {
      refreshed = await doRefresh(admin, fresh, clientKey, clientSecret);
      if (!refreshed.ok) {
        return json({ error: refreshed.error, detail: refreshed.detail, log_id: refreshed.log_id }, 400);
      }
      fresh = await load();
      out = await callUserInfo(fresh.access_token);
    }
    const after = await load();
    return json({
      connected: true,
      refreshed: !!(refreshed && refreshed.ok),
      token: {
        expires_at: after ? after.expires_at : null,
        minutes_left: after ? Math.round(minutesLeft(after.expires_at)) : null,
        refresh_expires_at: after ? after.refresh_expires_at : null,
        open_id: after ? after.open_id : null,
        scope: after ? after.scope : null,
        updated_at: after ? after.updated_at : null,
      },
      api: { http: out.status, tiktok: out.body },
    });
  }

  if (action === "refresh") {
    if (!row || !row.refresh_token) return json({ error: "not_connected" }, 400);
    if (!clientKey || !clientSecret) return json({ error: "server_not_configured" }, 500);
    const out = await doRefresh(admin, row, clientKey, clientSecret);
    if (!out.ok) {
      return json({ error: out.error, detail: out.detail, log_id: out.log_id }, 400);
    }
    return json(out);
  }

  if (action === "disconnect") {
    let revoked = false;
    let detail = null;
    if (row && row.access_token && clientKey && clientSecret) {
      const form = new URLSearchParams();
      form.set("client_key", clientKey);
      form.set("client_secret", clientSecret);
      form.set("token", row.access_token);
      const r = await fetch("https://open.tiktokapis.com/v2/oauth/revoke/", {
        method: "POST",
        headers: { "Content-Type": FORM, "Cache-Control": "no-store" },
        body: form,
      });
      let j = {};
      try {
        j = await r.json();
      } catch (_e) {
        j = {};
      }
      revoked = r.ok && !j.error;
      detail = String(j.error_description || j.error || "");
    }
    const del = await admin.from("oauth_tokens")
      .delete().eq("user_id", user.id).eq("provider", "tiktok");
    if (del.error) return json({ error: "delete_failed", detail: del.error.message }, 500);
    return json({ connected: false, revoked: revoked, detail: detail });
  }

  return json({ error: "unknown_action" }, 400);
});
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
