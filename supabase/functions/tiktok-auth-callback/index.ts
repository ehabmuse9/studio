// tiktok-auth-callback: TikTok redirects the browser here (no JWT, deployed
// with --no-verify-jwt). The state row is the only thing that says who this
// belongs to: it was bound to the signed-in user at start and is consumed
// atomically here, so it cannot be replayed or forged.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const SITE = "https://ehabmuse9.github.io/studio/";

function esc(s: string) {
  return String(s).replace(/[<>&"]/g, (c) =>
    ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] as string));
}

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#0f1115;color:#e8eaed;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}main{max-width:34rem;padding:2rem;text-align:center;line-height:1.7}a{color:#7cc4ff}</style>
</head><body><main><h1>${esc(title)}</h1><p>${body}</p><p><a href="${SITE}">رجوع للاستوديو</a></p></main></body></html>`;
  return new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const errParam = url.searchParams.get("error") ?? url.searchParams.get("error_description");

  if (errParam) return page("الربط مااتعملش", "تيك توك رجّع: " + esc(errParam), 400);
  if (!code || !state) return page("الربط مااتعملش", "الطلب وصل من غير code أو state.", 400);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientKey = Deno.env.get("TIKTOK_CLIENT_KEY");
  const clientSecret = Deno.env.get("TIKTOK_CLIENT_SECRET");
  if (!supabaseUrl || !serviceKey || !clientKey || !clientSecret) {
    return page("الربط مااتعملش", "السيرفر لسه مش مظبوط: مفاتيح تيك توك مش متسجلة.", 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  // exists, unexpired, unused, and consumed in one atomic update
  const { data: rows, error: stErr } = await admin.rpc("consume_oauth_state", { p_state: state });
  if (stErr) return page("الربط مااتعملش", "مش عارف أتحقق من الـ state: " + esc(stErr.message), 500);
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row) {
    return page("الربط مااتعملش", "الـ state غلط أو اتستخدم قبل كده أو عدّى وقته. ابدأ الربط من جديد من الاستوديو.", 400);
  }

  const redirectUri = Deno.env.get("TIKTOK_REDIRECT_URI") ??
    `${supabaseUrl}/functions/v1/tiktok-auth-callback`;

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
    return page("الربط مااتعملش", "تيك توك رفض تبادل الكود: " + esc(String(why)), 400);
  }

  const now = Date.now();
  const { error: upErr } = await admin.from("oauth_tokens").upsert({
    user_id: row.user_id,
    provider: "tiktok",
    access_token: tok.access_token,
    refresh_token: tok.refresh_token ?? null,
    expires_at: tok.expires_in ? new Date(now + Number(tok.expires_in) * 1000).toISOString() : null,
    refresh_expires_at: tok.refresh_expires_in
      ? new Date(now + Number(tok.refresh_expires_in) * 1000).toISOString()
      : null,
    scope: tok.scope ?? null,
    open_id: tok.open_id ?? null,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id,provider" });

  if (upErr) return page("الربط مااتعملش", "الحفظ فشل: " + esc(upErr.message), 500);

  return page("تم الربط", "حساب تيك توك اتوصل بالاستوديو. التوكنز محفوظة على السيرفر، مش في المتصفح.");
});
