/* channel.js - read-only channel numbers for the studio (TikTok Display API).
   Nothing here writes to TikTok: one profile read and one video list read.
   Every number shown comes from the API response; when a number is absent it is
   not printed at all, and when the token lacks a scope the view says so in
   Arabic instead of showing zeros. */
(function () {
  var SB_URL = "https://pmasbjnnzkfrnqpolnzi.supabase.co";
  var SB_KEY = "sb_publishable_PdQfhO9DjlIRVieWg7I0-Q_i_L9A2a0";
  var busy = false;

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function num(v) {
    return typeof v === "number" && isFinite(v) ? String(v) : null;
  }
  function day(ts) {
    if (!ts) return "";
    try {
      return new Date(ts * 1000).toLocaleDateString("ar-EG", { year: "numeric", month: "long", day: "numeric" });
    } catch (e) { return ""; }
  }
  function nowTime() {
    try { return new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return ""; }
  }
  function client() {
    if (window.__chDb) return window.__chDb;
    var db = window.db || (window.supabase && window.supabase.createClient(SB_URL, SB_KEY));
    window.__chDb = db;
    return db;
  }
  async function session() {
    var db = client();
    if (!db) return null;
    var r = await db.auth.getSession();
    return (r && r.data && r.data.session) || null;
  }

  function inject() {
    var nav = document.querySelector("nav.tabs");
    if (nav && !nav.querySelector('button[data-tab="chan"]')) {
      var b = document.createElement("button");
      b.setAttribute("data-tab", "chan");
      b.textContent = "أرقام القناة";
      nav.appendChild(b);
    }
    var main = document.querySelector("main");
    if (main && !el("tab-chan")) {
      var s = document.createElement("section");
      s.id = "tab-chan";
      s.innerHTML = '<h2 class="sec">أرقام القناة</h2><div id="chanBody"><div class="empty">جارٍ التحميل…</div></div>';
      main.appendChild(s);
    }
  }

  function tile(label, value) {
    return '<div class="kv"><div class="k">' + esc(label) + "</div>" +
      '<div style="font-size:19px;font-weight:700;margin-top:2px">' + esc(value) + "</div></div>";
  }

  function paintProfile(p, scope, at) {
    var avatar = p.avatar_url
      ? '<img src="' + esc(p.avatar_url) + '" alt="" style="width:52px;height:52px;border-radius:50%;object-fit:cover;border:1px solid var(--line)">'
      : "";
    var tiles = [
      ["متابعين", num(p.follower_count)],
      ["بيتابع", num(p.following_count)],
      ["لايكات", num(p.likes_count)],
      ["فيديوهات", num(p.video_count)]
    ].filter(function (t) { return t[1] !== null; })
      .map(function (t) { return tile(t[0], t[1]); })
      .join("");
    var html = '<div class="card" style="display:flex;gap:12px;align-items:center">' + avatar +
      '<div style="flex:1;min-width:0">' +
      '<div style="font-size:15px;font-weight:700">' + esc(p.display_name || "حساب تيك توك") + "</div>" +
      '<div class="mini" style="word-break:break-all">' + esc(p.open_id || "") + "</div>" +
      "</div></div>";
    if (tiles) html += '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:10px">' + tiles + "</div>";
    html += '<div class="mini" style="margin:0 4px 12px">الصلاحيات: ' + esc(scope || "") +
      (at ? " · اتقرأ " + esc(at) : "") + " · المصدر: TikTok Display API</div>";
    return html;
  }

  function paintVideos(videos) {
    if (!videos || !videos.length) {
      return '<h2 class="sec">آخر الفيديوهات</h2><div class="empty">مفيش فيديوهات على الحساب.</div>';
    }
    var rows = videos.map(function (v) {
      var bits = [];
      var views = num(v.view_count), likes = num(v.like_count), comments = num(v.comment_count), shares = num(v.share_count);
      if (views !== null) bits.push(views + " مشاهدة");
      if (likes !== null) bits.push(likes + " لايك");
      if (comments !== null) bits.push(comments + " تعليق");
      if (shares !== null) bits.push(shares + " شير");
      var cover = v.cover_image_url
        ? '<img src="' + esc(v.cover_image_url) + '" alt="" style="width:64px;height:84px;object-fit:cover;border-radius:8px;border:1px solid var(--line);flex:0 0 auto">'
        : "";
      var title = v.title || v.video_description || "فيديو";
      var link = v.share_url
        ? '<a href="' + esc(v.share_url) + '" target="_blank" rel="noopener" style="color:var(--acc2);font-size:12px">افتح على تيك توك</a>'
        : "";
      return '<div class="card" style="display:flex;gap:10px;align-items:flex-start">' + cover +
        '<div style="flex:1;min-width:0">' +
        '<div style="font-size:13.5px;line-height:1.5">' + esc(String(title).slice(0, 120)) + "</div>" +
        '<div class="meta">' + esc(day(v.create_time)) + "</div>" +
        (bits.length ? '<div class="meta" style="color:var(--txt)">' + esc(bits.join(" · ")) + "</div>" : "") +
        (link ? '<div style="margin-top:6px">' + link + "</div>" : "") +
        "</div></div>";
    }).join("");
    return '<h2 class="sec">آخر الفيديوهات</h2>' + rows;
  }

  function paintState(title, body, chips) {
    var html = '<div class="card" style="border-color:#5c4a1a">' +
      '<div style="font-size:14px;font-weight:700;margin-bottom:6px">' + esc(title) + "</div>" +
      '<div class="mini" style="line-height:1.8">' + esc(body) + "</div>";
    if (chips && chips.length) {
      html += '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">' +
        chips.map(function (c) { return '<span class="chip">' + esc(c) + "</span>"; }).join("") + "</div>";
    }
    return html + "</div>";
  }

  async function load() {
    var body = el("chanBody");
    if (!body || busy) return;
    busy = true;
    body.innerHTML = '<div class="empty">جارٍ التحميل…</div>';
    try {
      var s = await session();
      if (!s) {
        body.innerHTML = paintState("لازم تسجل دخول", "سجّل دخول من فوق، وبعدها افتح التاب ده تاني.");
        return;
      }
      var r = await fetch(SB_URL + "/functions/v1/tiktok-auth-token", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + s.access_token },
        body: JSON.stringify({ action: "channel" })
      });
      var j = await r.json().catch(function () { return {}; });
      var head = '<div style="display:flex;justify-content:flex-end;margin:0 4px 10px">' +
        '<button class="btn sm ghost" id="chanRefresh">تحديث</button></div>';

      if (j.error === "needs_scope") {
        body.innerHTML = head + paintState(
          "محتاج صلاحية إضافية من تيك توك",
          "الحساب مربوط، بس الصلاحيات الحالية مابتسمحش نقرا أرقام القناة. افصل الحساب من الكارت فوق واربطه تاني بعد ما تضيف الصلاحيات في بوابة مطوري تيك توك.",
          (j.missing || []).map(function (m) { return "ناقص: " + m; })
        );
      } else if (j.error === "not_connected") {
        body.innerHTML = head + paintState("الحساب مش مربوط", "اربط حساب تيك توك من الكارت اللي فوق، وبعدها ارجع للتاب ده.");
      } else if (j.error === "needs_reauth") {
        body.innerHTML = head + paintState("محتاج تعيد الربط", "تيك توك رفض تجديد الصلاحية. افصل الحساب من الكارت فوق واربطه من جديد.");
      } else if (j.error) {
        body.innerHTML = head + paintState(
          "تيك توك مردّش بالأرقام",
          "الطلب رجع بخطأ" + (j.code ? " (" + j.code + ")" : "") + (j.detail ? ": " + j.detail : "") + ". مافيش أرقام بتتعرض غير اللي جاية من تيك توك فعلاً.",
          j.log_id ? ["log_id: " + j.log_id] : null
        );
      } else if (j.profile) {
        body.innerHTML = head + paintProfile(j.profile, j.scope, nowTime()) + paintVideos(j.videos);
      } else {
        body.innerHTML = head + paintState("رد غير متوقع", "السيرفر رجع رد مش معروف. جرّب تحديث.");
      }
      var btn = el("chanRefresh");
      if (btn) btn.addEventListener("click", function () { load(); });
    } catch (e) {
      body.innerHTML = paintState("مش قادر أوصل للسيرفر", "اتأكد من النت وجرّب تاني.");
    } finally {
      busy = false;
    }
  }

  function boot() {
    inject();
    document.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest('button[data-tab="chan"]') : null;
      if (b) load();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.chanLoad = load;
})();
