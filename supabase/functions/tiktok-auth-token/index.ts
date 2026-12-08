// tiktok-auth-token
// Signed-in user only, plus one scheduler path guarded by a shared secret whose
// SHA-256 lives in public.app_secrets (the secret itself is in Vault).
// actions: status | refresh | me | probe | dryrun_refresh | channel | disconnect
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

// One place for the TikTok refresh call and its error mapping, so the probe
// action and the real refresh can never drift apart.
async function tiktokRefresh(refreshToken, clientKey, clientSecret) {
  const form = new URLSearchParams();
  form.set("client_key", clientKey);
  form.set("client_secret", clientSecret);
  form.set("grant_type", "refresh_token");
  form.set("refresh_token", refreshToken);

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
  return { ok: true, tok: tok };
}

async function doRefresh(admin, row, clientKey, clientSecret) {
  const sent = row.refresh_token;
  const first = await tiktokRefresh(sent, clientKey, clientSecret);
  if (!first.ok) return first;
  const tok = first.tok;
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


// ---- read-only channel numbers -------------------------------------------
// Display API only. No writes anywhere in this path.
const PROFILE_FIELDS = "open_id,union_id,display_name,avatar_url,follower_count,following_count,likes_count,video_count";
const VIDEO_FIELDS = "id,title,video_description,duration,cover_image_url,share_url,create_time,view_count,like_count,comment_count,share_count";
const CHANNEL_SCOPES = ["user.info.basic", "user.info.stats", "video.list"];

async function fetchChannel(accessToken) {
  const auth = { Authorization: "Bearer " + accessToken, "Cache-Control": "no-store" };

  const pRes = await fetch("https://open.tiktokapis.com/v2/user/info/?fields=" + PROFILE_FIELDS, { headers: auth });
  let pBody = {};
  try { pBody = await pRes.json(); } catch (_e) { pBody = {}; }
  const pErr = (pBody && pBody.error) ? pBody.error : {};
  if (pRes.status === 401 && String(pErr.code || "").indexOf("access_token") === 0) return { unauthorized: true };
  if (pErr.code && pErr.code !== "ok") {
    return {
      scopeMissing: /scope/i.test(String(pErr.code)),
      missing: ["user.info.stats"],
      code: pErr.code,
      detail: pErr.message,
      log_id: pErr.log_id,
    };
  }
  const profile = (pBody.data && pBody.data.user) ? pBody.data.user : null;
  if (!profile) return { error: true, detail: "no profile in the response", code: null };

  const vRes = await fetch("https://open.tiktokapis.com/v2/video/list/?fields=" + VIDEO_FIELDS, {
    method: "POST",
    headers: Object.assign({ "Content-Type": "application/json" }, auth),
    body: JSON.stringify({ max_count: 20 }),
  });
  let vBody = {};
  try { vBody = await vRes.json(); } catch (_e) { vBody = {}; }
  const vErr = (vBody && vBody.error) ? vBody.error : {};
  if (vErr.code && vErr.code !== "ok") {
    return {
      scopeMissing: /scope/i.test(String(vErr.code)),
      missing: ["video.list"],
      code: vErr.code,
      detail: vErr.message,
      log_id: vErr.log_id,
    };
  }
  const videos = (vBody.data && vBody.data.videos) ? vBody.data.videos : [];
  return { profile: profile, videos: videos };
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

  if (action === "channel") {
    if (!row || !row.refresh_token) return json({ error: "not_connected" }, 400);
    const have = String(row.scope || "").split(/[,\s]+/).filter(Boolean);
    const missing = CHANNEL_SCOPES.filter(function (s) { return have.indexOf(s) === -1; });
    if (missing.length) {
      return json({ error: "needs_scope", missing: missing, have: have, scope: row.scope || null });
    }
    let cur = row;
    let out = await fetchChannel(cur.access_token);
    if (out.unauthorized) {
      const r2 = await doRefresh(admin, cur, clientKey, clientSecret);
      if (!r2.ok) return json({ error: r2.error, detail: r2.detail, log_id: r2.log_id }, 400);
      cur = await load();
      out = await fetchChannel(cur.access_token);
    }
    if (out.scopeMissing) {
      return json({ error: "needs_scope", missing: out.missing || CHANNEL_SCOPES, have: have, scope: row.scope || null, tiktok_code: out.code || null });
    }
    if (out.error || !out.profile) {
      return json({ error: "tiktok_error", code: out.code || null, detail: out.detail || "", log_id: out.log_id || null }, 502);
    }
    return json({ profile: out.profile, videos: out.videos, scope: cur.scope, fetched_at: new Date().toISOString() });
  }

  // Read-only probe: proves the rejection path without touching the stored row.
  // It refuses anything long enough to be a real refresh token, so it cannot
  // rotate a live credential by accident.
  if (action === "dryrun_refresh") {
    const probe = String(body.refresh_token || "");
    if (probe.length < 1 || probe.length > 40) {
      return json({ error: "probe_token_only", detail: "dryrun_refresh only accepts a short deliberately-invalid token" }, 400);
    }
    const out = await tiktokRefresh(probe, clientKey, clientSecret);
    if (out.ok) return json({ dryrun: true, unexpected: "TikTok accepted the probe token" });
    return json({ dryrun: true, error: out.error, tiktok_error: out.tiktok_error, detail: out.detail, log_id: out.log_id }, 400);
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
