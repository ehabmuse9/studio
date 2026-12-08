/* tiktok.js - TikTok Login Kit card for the studio.
   No secrets here: the publishable key is public, and the tokens never
   leave the server. Everything below talks to the edge functions. */
(function () {
  var SB_URL = "https://pmasbjnnzkfrnqpolnzi.supabase.co";
  var SB_KEY = "sb_publishable_PdQfhO9DjlIRVieWg7I0-Q_i_L9A2a0";
  var ERR = {
    server_not_configured: "الخدمة مش مضبوطة على السيرفر: مفاتيح تيك توك لسه مااتحطتش.",
    not_signed_in: "لازم تسجل دخول الأول.",
    state_store_failed: "السيرفر ماعرفش يسجل طلب الربط. جرب تاني.",
    state_invalid: "الطلب ده قديم أو مستعمل. ابدأ الربط من الأول.",
    token_exchange_failed: "تيك توك رفض تبادل الكود. جرب تربط تاني.",
    store_failed: "السيرفر ماعرفش يحفظ الربط. جرب تاني.",
    delete_failed: "ماعرفناش نفصل الحساب. جرب تاني.",
    network: "مش قادر أوصل للسيرفر. اتأكد من النت."
  };

  function el(id) { return document.getElementById(id); }
  function msg(text) {
    var m = el("ttMsg");
    if (!m) return;
    if (!text) { m.style.display = "none"; m.textContent = ""; return; }
    m.style.display = "block";
    m.textContent = text;
  }
  function client() {
    if (window.__ttDb) return window.__ttDb;
    var db = window.db || (window.supabase && window.supabase.createClient(SB_URL, SB_KEY));
    window.__ttDb = db;
    return db;
  }
  async function session() {
    var db = client();
    if (!db) return null;
    var r = await db.auth.getSession();
    return (r && r.data && r.data.session) || null;
  }
  function arErr(j, fallback) {
    if (j && j.error && ERR[j.error]) {
      return j.detail ? ERR[j.error] + " (" + j.detail + ")" : ERR[j.error];
    }
    if (j && j.error) return fallback + " (" + j.error + (j.detail ? ": " + j.detail : "") + ")";
    return fallback;
  }
  function when(iso) {
    if (!iso) return "";
    try {
      var d = new Date(iso);
      return d.toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" }) +
        " " + d.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
    } catch (e) { return iso; }
  }
  async function refresh() {
    var s = await session();
    var card = el("tiktokCard");
    if (!card) return;
    if (!s) { card.style.display = "none"; return; }
    card.style.display = "block";
    var st = el("ttStatus"), con = el("ttConnect"), dis = el("ttDisconnect");
    st.textContent = "جارٍ الفحص…";
    con.style.display = "none";
    dis.style.display = "none";
    try {
      var db = client();
      var r = await db.rpc("tiktok_status");
      if (r.error) { st.textContent = "مش قادر أقرأ الحالة (" + r.error.message + ")"; return; }
      var d = r.data || {};
      if (d.connected) {
        var who = d.open_id ? "الحساب: " + String(d.open_id).slice(0, 12) + "…" : "الحساب مربوط";
        st.textContent = who + " · ات ربط: " + when(d.updated_at);
        dis.style.display = "inline-block";
        if (d.needs_refresh) msg("الصلاحية قربت تخلص، هيتم تجديدها تلقائي في أول استخدام.");
      } else {
        st.textContent = "مش مربوط";
        con.style.display = "inline-block";
      }
    } catch (e) {
      st.textContent = ERR.network;
    }
  }
  async function connect() {
    var s = await session();
    if (!s) { msg(ERR.not_signed_in); return; }
    msg("");
    var b = el("ttConnect");
    b.disabled = true;
    var old = b.textContent;
    b.textContent = "جارٍ التحويل…";
    try {
      var r = await fetch(SB_URL + "/functions/v1/tiktok-auth-start", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + s.access_token },
        body: "{}"
      });
      var j = await r.json().catch(function () { return {}; });
      if (j.authorize_url) { window.location.href = j.authorize_url; return; }
      msg(arErr(j, "ماعرفناش نبدأ الربط"));
    } catch (e) {
      msg(ERR.network);
    }
    b.disabled = false;
    b.textContent = old;
  }
  async function disconnect() {
    var s = await session();
    if (!s) { msg(ERR.not_signed_in); return; }
    if (!window.confirm("تفصل حساب تيك توك؟ الربط هيتشال من السيرفر.")) return;
    msg("");
    var b = el("ttDisconnect");
    b.disabled = true;
    b.textContent = "جارٍ الفصل…";
    try {
      var r = await fetch(SB_URL + "/functions/v1/tiktok-auth-token", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + s.access_token },
        body: JSON.stringify({ action: "disconnect" })
      });
      var j = await r.json().catch(function () { return {}; });
      if (r.ok && j.connected === false) {
        msg(j.revoked ? "اتفصل من تيك توك واتشال من السيرفر." : "اتشال من السيرفر، وتيك توك ماردش بتأكيد الإلغاء.");
        await refresh();
      } else {
        msg(arErr(j, "ماعرفناش نفصل الحساب"));
      }
    } catch (e) {
      msg(ERR.network);
    }
    b.disabled = false;
    b.textContent = "افصل الحساب";
  }
  function boot() {
    var card = el("tiktokCard");
    if (!card) return;
    el("ttConnect").addEventListener("click", connect);
    el("ttDisconnect").addEventListener("click", disconnect);
    refresh();
    var q = new URLSearchParams(window.location.search);
    if (q.get("tiktok") === "ok") msg("تم الربط. الحالة تحت.");
    if (q.get("tiktok") === "error") msg("الربط ماخلصش. جرب تاني.");
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.ttRefresh = refresh;
})();
