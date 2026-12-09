/* channel.js - read-only channel numbers for the studio (TikTok Display API).
   Nothing here writes to TikTok: one profile read and one video list read.
   Every number shown comes from the API response; when a number is absent it is
   not printed at all, and when the token lacks a scope the view says so in
   Arabic instead of showing zeros. */
(function () {
  var SB_URL = "https://pmasbjnnzkfrnqpolnzi.supabase.co";
  var SB_KEY = "sb_publishable_PdQfhO9DjlIRVieWg7I0-Q_i_L9A2a0";
  var busy = false;
  var host = null;

  /* The channel numbers are the performance view now: one tab, one source.
     app.js mounts this into the perf tab; nothing here creates a tab of its own. */
  var view = "perf";
  var cache = { at: 0, j: null };

  /* The channel numbers are the performance view now: one source, two views.
     app.js mounts this into the الإدارة tab: "perf" for the numbers, "recs" for
     the recommendations built from those same numbers. */
  function mount(containerId, which) {
    host = document.getElementById(containerId);
    if (!host) return;
    view = which === "recs" ? "recs" : "perf";
    host.innerHTML = '<div class="empty">\u062c\u0627\u0631\u064d \u0627\u0644\u062a\u062d\u0645\u064a\u0644\u2026</div>';
    load(false);
  }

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

  /* ---------- performance: one chart + per-video comparison ---------- */
  function fmt(v) {
    return (typeof v === "number" && isFinite(v)) ? v.toLocaleString("en-US") : "—";
  }
  function engPct(v) {
    var views = +v.view_count || 0;
    var e = (+v.like_count || 0) + (+v.comment_count || 0) + (+v.share_count || 0);
    return views > 0 ? (e / views) * 100 : null;
  }
  function niceStep(max) {
    var raw = Math.max(max, 1) / 4;
    var p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var f = raw / p;
    var m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return m * p;
  }
  function shortDate(ts) {
    if (!ts) return "";
    try { return new Date(ts * 1000).toLocaleDateString("ar-EG", { month: "short", day: "numeric" }); }
    catch (e) { return ""; }
  }

  /* One chart: bars = views per video in order, line = engagement %.
     Everything is drawn from the API numbers above; nothing is estimated. */
  function paintChart(videos) {
    var vs = videos.slice().sort(function (a, b) { return (+a.create_time || 0) - (+b.create_time || 0); });
    var n = vs.length;
    if (!n) return '<div class="empty">مفيش فيديوهات على الحساب.</div>';

    var W = 560, H = 320, padL = 44, padR = 48, padT = 24, padB = 56;
    var pw = W - padL - padR, ph = H - padT - padB;
    var views = vs.map(function (v) { return +v.view_count || 0; });
    var maxV = Math.max.apply(null, views);
    var step = niceStep(maxV);
    var vTop = Math.max(step, Math.ceil(maxV / step) * step);
    var engs = vs.map(engPct);
    var maxE = Math.max.apply(null, engs.filter(function (x) { return x !== null; }).concat([1]));
    var eStep = maxE <= 10 ? 2.5 : niceStep(maxE);
    var eTop = Math.max(eStep, Math.ceil(maxE / eStep) * eStep);

    var svg = '<svg dir="ltr" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" ' +
      'style="width:100%;height:auto;max-height:420px;display:block;overflow:visible" role="img" ' +
      'aria-label="\u0645\u0634\u0627\u0647\u062f\u0627\u062a \u0648\u0646\u0633\u0628\u0629 \u062a\u0641\u0627\u0639\u0644 \u0644\u0643\u0644 \u0641\u064a\u062f\u064a\u0648 \u0628\u0627\u0644\u062a\u0631\u062a\u064a\u0628">';

    /* grid + left axis (views) + right axis (engagement %) */
    for (var g = 0; g <= 4; g++) {
      var y = padT + ph - (ph * g / 4);
      svg += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (padL + pw) + '" y2="' + y.toFixed(1) +
        '" stroke="#22303c" stroke-width="1"' + (g === 0 ? '' : ' stroke-dasharray="3 4"') + '/>';
      svg += '<text x="' + (padL - 8) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end" font-size="11.5" fill="#8aa0b5">' +
        Math.round(vTop * g / 4) + '</text>';
      if (g > 0) svg += '<text x="' + (padL + pw + 8) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="start" font-size="11.5" fill="#d8a94a">' +
        (eTop * g / 4).toFixed(eTop < 20 ? 1 : 0) + '%</text>';
    }

    var slot = pw / n;
    var barW = Math.max(5, Math.min(34, slot * 0.62));
    var pts = [];
    for (var i = 0; i < n; i++) {
      var cx = padL + slot * i + slot / 2;
      var bh = vTop ? (views[i] / vTop) * ph : 0;
      var isLast = i === n - 1;
      svg += '<rect x="' + (cx - barW / 2).toFixed(1) + '" y="' + (padT + ph - bh).toFixed(1) + '" width="' + barW.toFixed(1) +
        '" height="' + Math.max(bh, 1).toFixed(1) + '" rx="3" fill="' + (isLast ? '#2ee6a8' : '#3b82f6') + '">' +
        '<title>' + esc("#" + (i + 1) + " · " + shortDate(vs[i].create_time) + " · " + fmt(views[i]) + " \u0645\u0634\u0627\u0647\u062f\u0629") + '</title></rect>';
      if (engs[i] !== null) pts.push([cx, padT + ph - (engs[i] / eTop) * ph]);
      if (n <= 14 || i % 2 === 0 || isLast) {
        svg += '<text x="' + cx.toFixed(1) + '" y="' + (padT + ph + 18) + '" text-anchor="middle" font-size="11.5" fill="#8aa0b5">' + (i + 1) + '</text>';
      }
      if (isLast || i === 0) {
        svg += '<text x="' + cx.toFixed(1) + '" y="' + (padT + ph + 36) + '" text-anchor="middle" font-size="10.5" fill="#6b8095">' + esc(shortDate(vs[i].create_time)) + '</text>';
      }
    }
    if (pts.length > 1) {
      svg += '<polyline fill="none" stroke="#f2b544" stroke-width="2" stroke-linejoin="round" points="' +
        pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ") + '"/>';
    }
    pts.forEach(function (p) {
      svg += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.8" fill="#0d1520" stroke="#f2b544" stroke-width="2"/>';
    });
    svg += '</svg>';

    var legend = '<div style="display:flex;gap:12px;flex-wrap:wrap;margin:2px 4px 8px;font-size:11.5px;color:#8aa0b5">' +
      '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#3b82f6;margin-inline-end:5px"></span>\u0645\u0634\u0627\u0647\u062f\u0627\u062a \u0644\u0643\u0644 \u0641\u064a\u062f\u064a\u0648 (\u0634\u0645\u0627\u0644 = \u0627\u0644\u0623\u0642\u062f\u0645)</span>' +
      '<span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#2ee6a8;margin-inline-end:5px"></span>\u0622\u062e\u0631 \u0641\u064a\u062f\u064a\u0648</span>' +
      '<span><span style="display:inline-block;width:10px;height:2px;background:#f2b544;margin-inline-end:5px"></span>\u062a\u0641\u0627\u0639\u0644 % (\u064a\u0645\u064a\u0646)</span>' +
      '</div>';

    return '<div class="card" style="padding:12px 10px 6px">' +
      '<div style="font-size:14px;font-weight:700;margin:0 4px 2px">\u0627\u0644\u0623\u062f\u0627\u0621 \u0641\u064a\u062f\u064a\u0648 \u0628\u0641\u064a\u062f\u064a\u0648 \u00b7 ' + n + ' \u0641\u064a\u062f\u064a\u0648</div>' +
      legend + svg +
      '<div class="mini" style="margin:6px 4px 4px;line-height:1.7">\u0627\u0644\u0623\u0639\u0645\u062f\u0629 \u0645\u0646 \u0627\u0644\u0623\u0642\u062f\u0645 (\u0634\u0645\u0627\u0644) \u0644\u0644\u0623\u062d\u062f\u062b (\u064a\u0645\u064a\u0646) \u0648\u0627\u0644\u0631\u0642\u0645 \u062a\u062d\u062a \u0643\u0644 \u0639\u0645\u0648\u062f \u062a\u0631\u062a\u064a\u0628\u0647. \u0627\u0644\u062e\u0637 \u0627\u0644\u0623\u0635\u0641\u0631 = (\u0644\u0627\u064a\u0643 + \u0643\u0648\u0645\u0646\u062a + \u0634\u064a\u0631) \u00f7 \u0645\u0634\u0627\u0647\u062f\u0627\u062a.</div>' +
      '</div>';
  }

  function deltaCell(cur, prev) {
    if (cur === null) return '<span class="mini">\u2014</span>';
    if (prev === null || prev === undefined) return '<span class="mini">\u0623\u0648\u0644 \u0641\u064a\u062f\u064a\u0648</span>';
    var d = cur - prev;
    if (Math.abs(d) < 0.05) return '<span class="mini">\u062b\u0627\u0628\u062a</span>';
    var pctv = prev ? (d / prev) * 100 : null;
    var up = d > 0;
    var col = up ? "#2ee6a8" : "#ff6b6b";
    var arrow = up ? "\u25b2" : "\u25bc";
    var txt = (up ? "+" : "\u2212") + Math.abs(d).toFixed(cur % 1 || prev % 1 ? 1 : 0) +
      (pctv === null ? "" : " (" + (up ? "+" : "\u2212") + Math.abs(pctv).toFixed(0) + "%)");
    return '<span dir="ltr" style="color:' + col + ';font-size:11.5px;white-space:nowrap;display:inline-block">' + arrow + " " + txt + "</span>";
  }

  function metricRow(label, cur, prev, suffix) {
    var curTxt = cur === null ? "\u2014" : (cur % 1 ? cur.toFixed(1) : fmt(cur)) + (suffix || "");
    var prevTxt = prev === null || prev === undefined ? "\u2014" : (prev % 1 ? prev.toFixed(1) : fmt(prev)) + (suffix || "");
    return '<div class="mini" style="min-width:58px">' + esc(label) + "</div>" +
      '<div style="font-weight:700;font-size:13.5px;text-align:end">' + esc(curTxt) + "</div>" +
      '<div style="text-align:end">' + deltaCell(cur, prev) + "</div>" +
      '<div class="mini" style="text-align:end;white-space:nowrap"><span dir="ltr">' + esc(prevTxt) + '</span> \u0643\u0627\u0646</div>';
  }

  /* Per video: its own numbers side by side with the one before it. */
  function paintCompare(videos) {
    var vs = videos.slice().sort(function (a, b) { return (+b.create_time || 0) - (+a.create_time || 0); });
    var rows = vs.map(function (v, i) {
      var prev = vs[i + 1] || null;   /* the video posted before this one */
      var cover = v.cover_image_url
        ? '<img src="' + esc(v.cover_image_url) + '" alt="" style="width:54px;height:72px;object-fit:cover;border-radius:8px;border:1px solid var(--line);flex:0 0 auto">'
        : "";
      var title = String(v.title || v.video_description || "\u0641\u064a\u062f\u064a\u0648").slice(0, 90);
      var link = v.share_url
        ? '<a href="' + esc(v.share_url) + '" target="_blank" rel="noopener" style="color:var(--acc2);font-size:11.5px">\u0627\u0641\u062a\u062d \u0639\u0644\u0649 \u062a\u064a\u0643 \u062a\u0648\u0643</a>'
        : "";
      var dur = (+v.duration ? Math.round(+v.duration) + "\u062b" : "");
      var grid = '<div style="display:grid;grid-template-columns:1fr 58px 104px 68px;gap:7px 10px;margin-top:9px;align-items:baseline">' +
        metricRow("\u0645\u0634\u0627\u0647\u062f\u0627\u062a", +v.view_count || 0, prev ? (+prev.view_count || 0) : null) +
        metricRow("\u0644\u0627\u064a\u0643\u0627\u062a", +v.like_count || 0, prev ? (+prev.like_count || 0) : null) +
        metricRow("\u062a\u0639\u0644\u064a\u0642\u0627\u062a", +v.comment_count || 0, prev ? (+prev.comment_count || 0) : null) +
        metricRow("\u0634\u064a\u0631", +v.share_count || 0, prev ? (+prev.share_count || 0) : null) +
        metricRow("\u062a\u0641\u0627\u0639\u0644 %", engPct(v), prev ? engPct(prev) : null, "%") +
        '</div>';
      return '<div class="card" style="display:flex;gap:10px;align-items:flex-start">' + cover +
        '<div style="flex:1;min-width:0">' +
        '<div class="mini">#' + (vs.length - i) + " \u00b7 " + esc(day(v.create_time)) + (dur ? " \u00b7 " + esc(dur) : "") +
        (prev ? "" : " \u00b7 \u0623\u0642\u062f\u0645 \u0641\u064a\u062f\u064a\u0648 \u0641\u064a \u0627\u0644\u0642\u0627\u0626\u0645\u0629") + '</div>' +
        '<div style="font-size:13px;line-height:1.55">' + esc(title) + "</div>" +
        grid +
        (link ? '<div style="margin-top:8px">' + link + "</div>" : "") +
        "</div></div>";
    }).join("");
    return '<h2 class="sec">\u0641\u064a\u062f\u064a\u0648 \u0628\u0641\u064a\u062f\u064a\u0648 <span class="mini">\u00b7 \u0643\u0644 \u0641\u064a\u062f\u064a\u0648 \u062c\u0646\u0628 \u0627\u0644\u0644\u064a \u0642\u0628\u0644\u0647 (\u0627\u0644\u062a\u0631\u062a\u064a\u0628 \u0645\u0646 \u0627\u0644\u0623\u062d\u062f\u062b)</span></h2>' + rows;
  }

  function paintGapNote(profile, videos) {
    var got = videos.length, total = +profile.video_count || got;
    var bits = [];
    if (total > got) bits.push("\u062a\u064a\u0643 \u062a\u0648\u0643 \u0628\u064a\u0631\u062c\u0651\u0639 \u0622\u062e\u0631 " + got + " \u0641\u064a\u062f\u064a\u0648 \u0641\u064a \u0627\u0644\u0637\u0644\u0628 \u0627\u0644\u0648\u0627\u062d\u062f\u060c \u0648\u0627\u0644\u062d\u0633\u0627\u0628 \u0641\u064a\u0647 " + total + ".");
    bits.push("\u0646\u0633\u0628\u0629 \u0627\u0644\u0625\u0643\u0645\u0627\u0644 \u0648\u0645\u062a\u0648\u0633\u0637 \u0648\u0642\u062a \u0627\u0644\u0645\u0634\u0627\u0647\u062f\u0629 \u0648\u0645\u062a\u0627\u0628\u0639\u064a\u0646 \u062c\u062f\u062f \u0644\u0643\u0644 \u0641\u064a\u062f\u064a\u0648 \u0645\u0634 \u0645\u062a\u0627\u062d\u064a\u0646 \u0645\u0646 \u0627\u0644\u0635\u0644\u0627\u062d\u064a\u0627\u062a \u0627\u0644\u062d\u0627\u0644\u064a\u0629 (user.info.basic, user.info.stats, video.list)\u060c \u0641\u0645\u0641\u064a\u0634 \u0623\u0631\u0642\u0627\u0645 \u0644\u064a\u0647\u0645 \u0647\u0646\u0627 \u0628\u062f\u0644 \u0645\u0627 \u0646\u062e\u0631\u062c\u0647\u0627 \u0628\u0627\u0644\u062a\u0642\u062f\u064a\u0631.");
    return '<div class="mini" style="margin:2px 4px 12px;line-height:1.8;color:#8aa0b5">' + bits.map(esc).join("<br>") + "</div>";
  }

  /* ---------- recommendations: computed from the same numbers, never typed in ---------- */
  function median(a) {
    var x = a.slice().sort(function (p, q) { return p - q; });
    if (!x.length) return 0;
    var m = Math.floor(x.length / 2);
    return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2;
  }
  function avgOf(a) { return a.length ? a.reduce(function (p, q) { return p + q; }, 0) / a.length : 0; }
  function mmss(sec) {
    var s = Math.round(+sec || 0);
    return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2);
  }
  function arNum(x) { return isFinite(x) ? (Math.round(x * 10) / 10).toLocaleString("en-US") : "—"; }
  function pctTxt(p) { return (p > 0 ? "+" : "\u2212") + Math.abs(p).toFixed(0) + "%"; }

  function buildRecs(vs) {
    var out = [];
    var n = vs.length;
    if (n < 3) return out;
    var views = vs.map(function (v) { return +v.view_count || 0; });
    var engs = vs.map(engPct).filter(function (x) { return x !== null; });
    var medV = median(views), avgV = avgOf(views);
    var maxV = Math.max.apply(null, views);
    var best = vs[views.indexOf(maxV)];
    var avgE = engs.length ? avgOf(engs) : 0;
    var totalShares = vs.reduce(function (a, v) { return a + (+v.share_count || 0); }, 0);
    var totalViews = views.reduce(function (a, b) { return a + b; }, 0);
    function titleOf(v) { return String(v.title || v.video_description || "فيديو").slice(0, 46); }

    /* 1) الاتجاه: آخر 3 مقابل الـ3 اللي قبلهم */
    if (n >= 8) {
      var m3 = avgOf(views.slice(-3)), p3 = avgOf(views.slice(-6, -3));
      var ch = p3 ? ((m3 - p3) / p3) * 100 : 0;
      if (ch <= -15) {
        out.push({ w: 100, tag: "الاتجاه",
          title: "الوصول بينزل — غيّر أول 3 ثواني قبل أي حاجة",
          why: "متوسط آخر 3 فيديوهات " + arNum(m3) + " مشاهدة، والـ3 اللي قبلهم " + arNum(p3) + " (" + pctTxt(ch) + ").",
          step: "خد أعلى فيديو عندك (" + arNum(maxV) + " مشاهدة) وقلّد افتتاحيته بالحرف في الفيديو الجاي." });
      } else if (ch >= 20) {
        out.push({ w: 96, tag: "الاتجاه",
          title: "الوصول طالع — كمّل بنفس الشكل",
          why: "متوسط آخر 3 فيديوهات " + arNum(m3) + " مشاهدة، والـ3 اللي قبلهم " + arNum(p3) + " (" + pctTxt(ch) + ").",
          step: "نفس الافتتاحية ونفس الطول، وبلاش تغيير كبير في الشكل دلوقتي." });
      }
    }

    /* 2) آخر فيديو */
    if (n >= 2) {
      var lv = views[n - 1], pv = views[n - 2];
      var lch = pv ? ((lv - pv) / pv) * 100 : 0;
      if (lch <= -30) {
        out.push({ w: 92, tag: "آخر فيديو",
          title: "آخر فيديو نزل " + Math.abs(lch).toFixed(0) + "% عن اللي قبله — المشكلة في الافتتاحية مش في الموضوع",
          why: "«" + titleOf(vs[n - 1]) + "»: " + arNum(lv) + " مشاهدة، واللي قبله " + arNum(pv) + ".",
          step: "أعد نفس الفكرة بافتتاحية مختلفة، وقارن بعد 48 ساعة." });
      }
    }

    /* 3) أعلى وصول */
    out.push({ w: 88, tag: "أعلى وصول",
      title: "اعمل جزء تاني من «" + titleOf(best) + "»",
      why: "ده أعلى فيديو عندك: " + arNum(maxV) + " مشاهدة، والمتوسط " + arNum(avgV) + " (" + arNum(maxV / (avgV || 1)) + "× المتوسط).",
      step: "نفس الموضوع ونفس الطول (" + mmss(best.duration) + ") خلال الأسبوع." });

    /* 4) أعلى تفاعل بين الفيديوهات اللي فوق الوسيط */
    var cand = vs.filter(function (v, i) { return views[i] >= medV && engPct(v) !== null; });
    if (cand.length) {
      cand.sort(function (a, b) { return engPct(b) - engPct(a); });
      var top = cand[0];
      out.push({ w: 84, tag: "أعلى تفاعل",
        title: "كرر أسلوب «" + titleOf(top) + "»",
        why: "تفاعل " + engPct(top).toFixed(1) + "% على " + arNum(+top.view_count) + " مشاهدة، ومتوسطك " + avgE.toFixed(1) + "%.",
        step: "نفس الفكرة، بس بجملة قابلة للنقل في الآخر (سؤال أو رأي)." });
    }

    /* 5) الطول */
    var durs = vs.map(function (v) { return +v.duration || 0; }).filter(function (d) { return d > 0; });
    if (durs.length >= 6) {
      var medD = median(durs), sh = [], lo = [], shD = [], loD = [];
      vs.forEach(function (v, i) {
        var d = +v.duration || 0;
        if (!d) return;
        if (d <= medD) { sh.push(views[i]); shD.push(d); } else { lo.push(views[i]); loD.push(d); }
      });
      if (sh.length >= 3 && lo.length >= 3) {
        var shM = median(sh), loM = median(lo);
        if (shM > loM * 1.25 || loM > shM * 1.25) {
          var shortWins = shM > loM;
          out.push({ w: 72, tag: "الطول",
            title: "خلّي الفيديو " + (shortWins ? "أقصر" : "أطول") + " من " + mmss(medD),
            why: "الفيديوهات " + (shortWins ? "الأقصر" : "الأطول") + " من " + mmss(medD) + " بتجيب " + arNum(Math.max(shM, loM)) + " مشاهدة (وسيط)، والتانية " + arNum(Math.min(shM, loM)) + ".",
            step: "اقطع على " + mmss(median(shortWins ? shD : loD)) + " تقريباً." });
        }
      }
    }

    /* 6) الشير */
    if (totalViews > 0 && totalShares > 0) {
      var byShare = vs.slice().sort(function (a, b) { return (+b.share_count || 0) - (+a.share_count || 0); });
      var topS = byShare[0];
      out.push({ w: 66, tag: "الشير",
        title: "الشير هو اللي بيوزّع الفيديو — اعمل واحد قابل للنقل",
        why: "إجمالي " + arNum(totalShares) + " شير على " + arNum(totalViews) + " مشاهدة. أعلى واحد: «" + titleOf(topS) + "» بـ " + arNum(+topS.share_count) + " شير.",
        step: "آخر 3 ثواني: جملة واحدة الناس تنقلها أو تبعتها لصاحبها." });
    }

    /* 7) الإيقاع */
    if (n >= 6) {
      var ts = vs.map(function (v) { return +v.create_time || 0; }).filter(function (t) { return t > 0; });
      var gaps = [];
      for (var i = 1; i < ts.length; i++) gaps.push((ts[i] - ts[i - 1]) / 86400);
      if (gaps.length >= 4) {
        var mg = median(gaps), big = Math.max.apply(null, gaps);
        out.push({ w: 58, tag: "الإيقاع",
          title: "ثبّت النشر كل " + arNum(Math.max(1, Math.round(mg))) + " يوم",
          why: "وسيط الفرق بين فيديوهاتك " + arNum(mg) + " يوم، وأطول فترة وقفت فيها " + arNum(big) + " يوم.",
          step: "خلّي فيديو جاهز في الطابور قبل ما تنشر اللي قبله." });
      }
    }

    out.sort(function (a, b) { return b.w - a.w; });
    return out.slice(0, 5);
  }

  function paintRecs(profile, videos, at) {
    var vs = (videos || []).slice().sort(function (a, b) { return (+a.create_time || 0) - (+b.create_time || 0); });
    var head = '<div style="display:flex;justify-content:space-between;align-items:center;margin:0 4px 10px">' +
      '<div class="mini">' + esc(fmt(+profile.follower_count || 0)) + ' متابع · ' +
      esc(fmt(+profile.video_count || 0)) + ' فيديو · اتقرأ ' + esc(at) + '</div>' +
      '<button class="btn sm ghost" id="chanRefresh">تحديث</button></div>';
    if (!vs.length) return head + '<div class="empty">مفيش فيديوهات على الحساب، فمفيش ترشيحات تتحسب.</div>';
    var recs = buildRecs(vs);
    if (!recs.length) return head + '<div class="empty">محتاج 3 فيديوهات على الأقل عشان الترشيحات تتحسب.</div>';
    var cards = recs.map(function (c, i) {
      return '<div class="card"><div class="mini">' + (i + 1) + ' · ' + esc(c.tag) + '</div>' +
        '<div style="font-weight:700;font-size:14px;line-height:1.55;margin-top:3px">' + esc(c.title) + '</div>' +
        '<div class="meta" style="margin-top:6px;line-height:1.7">' + esc(c.why) + '</div>' +
        '<div class="meta" style="color:var(--txt);line-height:1.7">الخطوة: ' + esc(c.step) + '</div></div>';
    }).join("");
    var foot = '<div class="mini" style="margin:6px 4px 12px;line-height:1.8">' +
      'الترشيحات دي بتتحسب من أرقام آخر ' + vs.length + ' فيديو كل مرة تفتح التاب أو تدوس تحديث، مش قايمة ثابتة. لو نزلت فيديو جديد، افتح التاب أو دوس تحديث وبتتحدث.' +
      '</div>';
    return head + cards + foot;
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

  /* one read, reused for a couple of minutes so flipping between الإدارة,
     الأداء and الترشيحات doesn't hammer TikTok; تحديث always reads again. */
  async function readChannel(force) {
    if (!force && cache.j && (Date.now() - cache.at) < 120000) return cache.j;
    var s = await session();
    if (!s) return { error: "no_session" };
    var r = await fetch(SB_URL + "/functions/v1/tiktok-auth-token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + s.access_token },
      body: JSON.stringify({ action: "channel" })
    });
    var j = await r.json().catch(function () { return {}; });
    if (j && j.profile) cache = { at: Date.now(), j: j };
    return j;
  }

  function headBar(at) {
    return '<div style="display:flex;justify-content:space-between;align-items:center;margin:0 4px 10px">' +
      '<div class="mini">' + esc(at) + '</div>' +
      '<button class="btn sm ghost" id="chanRefresh">\u062a\u062d\u062f\u064a\u062b</button></div>';
  }

  async function load(force) {
    if (!host || busy) return;
    busy = true;
    host.innerHTML = '<div class="empty">\u062c\u0627\u0631\u064d \u0627\u0644\u062a\u062d\u0645\u064a\u0644\u2026</div>';
    try {
      var j = await readChannel(force);
      var at = nowTime();
      if (j.error === "no_session") {
        host.innerHTML = paintState("\u0644\u0627\u0632\u0645 \u062a\u0633\u062c\u0644 \u062f\u062e\u0648\u0644", "\u0633\u062c\u0651\u0644 \u062f\u062e\u0648\u0644 \u0645\u0646 \u0641\u0648\u0642\u060c \u0648\u0628\u0639\u062f\u0647\u0627 \u0627\u0641\u062a\u062d \u0627\u0644\u062a\u0627\u0628 \u062f\u0647 \u062a\u0627\u0646\u064a.");
      } else if (j.error === "needs_scope") {
        host.innerHTML = paintState(
          "\u0645\u062d\u062a\u0627\u062c \u0635\u0644\u0627\u062d\u064a\u0629 \u0625\u0636\u0627\u0641\u064a\u0629 \u0645\u0646 \u062a\u064a\u0643 \u062a\u0648\u0643",
          "\u0627\u0644\u062d\u0633\u0627\u0628 \u0645\u0631\u0628\u0648\u0637\u060c \u0628\u0633 \u0627\u0644\u0635\u0644\u0627\u062d\u064a\u0627\u062a \u0627\u0644\u062d\u0627\u0644\u064a\u0629 \u0645\u0627\u0628\u062a\u0633\u0645\u062d\u0634 \u0646\u0642\u0631\u0627 \u0623\u0631\u0642\u0627\u0645 \u0627\u0644\u0642\u0646\u0627\u0629. \u0627\u0641\u0635\u0644 \u0627\u0644\u062d\u0633\u0627\u0628 \u0648\u0627\u0631\u0628\u0637\u0647 \u062a\u0627\u0646\u064a \u0628\u0639\u062f \u0645\u0627 \u062a\u0636\u064a\u0641 \u0627\u0644\u0635\u0644\u0627\u062d\u064a\u0627\u062a \u0641\u064a \u0628\u0648\u0627\u0628\u0629 \u0645\u0637\u0648\u0631\u064a \u062a\u064a\u0643 \u062a\u0648\u0643.",
          (j.missing || []).map(function (m) { return "\u0646\u0627\u0642\u0635: " + m; })
        );
      } else if (j.error === "not_connected") {
        host.innerHTML = paintState("\u0627\u0644\u062d\u0633\u0627\u0628 \u0645\u0634 \u0645\u0631\u0628\u0648\u0637", "\u0627\u0631\u0628\u0637 \u062d\u0633\u0627\u0628 \u062a\u064a\u0643 \u062a\u0648\u0643 \u0645\u0646 \u0632\u0631 \u0627\u0644\u0631\u0628\u0637 \u0641\u0648\u0642\u060c \u0648\u0628\u0639\u062f\u0647\u0627 \u0627\u0631\u062c\u0639 \u0644\u0644\u062a\u0627\u0628 \u062f\u0647.");
      } else if (j.error === "needs_reauth") {
        host.innerHTML = paintState("\u0645\u062d\u062a\u0627\u062c \u062a\u0639\u064a\u062f \u0627\u0644\u0631\u0628\u0637", "\u062a\u064a\u0643 \u062a\u0648\u0643 \u0631\u0641\u0636 \u062a\u062c\u062f\u064a\u062f \u0627\u0644\u0635\u0644\u0627\u062d\u064a\u0629. \u0627\u0641\u0635\u0644 \u0627\u0644\u062d\u0633\u0627\u0628 \u0648\u0627\u0631\u0628\u0637\u0647 \u0645\u0646 \u062c\u062f\u064a\u062f.");
      } else if (j.error) {
        host.innerHTML = paintState(
          "\u062a\u064a\u0643 \u062a\u0648\u0643 \u0645\u0631\u062f\u0651\u0634 \u0628\u0627\u0644\u0623\u0631\u0642\u0627\u0645",
          "\u0627\u0644\u0637\u0644\u0628 \u0631\u062c\u0639 \u0628\u062e\u0637\u0623" + (j.code ? " (" + j.code + ")" : "") + (j.detail ? ": " + j.detail : "") + ". \u0645\u0627\u0641\u064a\u0634 \u0623\u0631\u0642\u0627\u0645 \u0628\u062a\u062a\u0639\u0631\u0636 \u063a\u064a\u0631 \u0627\u0644\u0644\u064a \u062c\u0627\u064a\u0629 \u0645\u0646 \u062a\u064a\u0643 \u062a\u0648\u0643 \u0641\u0639\u0644\u0627\u064b.",
          j.log_id ? ["log_id: " + j.log_id] : null
        );
      } else if (j.profile) {
        var vids = j.videos || [];
        if (view === "recs") {
          host.innerHTML = paintRecs(j.profile, vids, at);
        } else if (vids.length) {
          host.innerHTML = headBar("\u0627\u0644\u0635\u0644\u0627\u062d\u064a\u0627\u062a: " + (j.scope || "") + " \u00b7 \u0627\u062a\u0642\u0631\u0623 " + at) +
            paintProfile(j.profile, j.scope, at) + paintChart(vids) + paintGapNote(j.profile, vids) + paintCompare(vids);
        } else {
          host.innerHTML = headBar(at) + paintProfile(j.profile, j.scope, at) +
            '<div class="empty">\u0627\u0644\u062d\u0633\u0627\u0628 \u0645\u0631\u0628\u0648\u0637 \u0628\u0633 \u0645\u0641\u064a\u0634 \u0641\u064a\u062f\u064a\u0648\u0647\u0627\u062a \u0645\u062a\u0627\u062d\u0629 \u0645\u0646 \u062a\u064a\u0643 \u062a\u0648\u0643.</div>';
        }
      } else {
        host.innerHTML = paintState("\u0631\u062f \u063a\u064a\u0631 \u0645\u062a\u0648\u0642\u0639", "\u0627\u0644\u0633\u064a\u0631\u0641\u0631 \u0631\u062c\u0639 \u0631\u062f \u0645\u0634 \u0645\u0639\u0631\u0648\u0641. \u062c\u0631\u0651\u0628 \u062a\u062d\u062f\u064a\u062b.");
      }
      var btn = host.querySelector("#chanRefresh");
      if (btn) btn.addEventListener("click", function () { load(true); });
    } catch (e) {
      host.innerHTML = paintState("\u0645\u0634 \u0642\u0627\u062f\u0631 \u0623\u0648\u0635\u0644 \u0644\u0644\u0633\u064a\u0631\u0641\u0631", "\u0627\u062a\u0623\u0643\u062f \u0645\u0646 \u0627\u0644\u0646\u062a \u0648\u062c\u0631\u0651\u0628 \u062a\u0627\u0646\u064a.");
    } finally {
      busy = false;
    }
  }

  function boot() {
    /* no tab of its own: the admin tab mounts it */
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.chanLoad = function () { load(true); };
  window.ChannelNumbers = {
    mount: function (id) { mount(id, "perf"); },
    recs: function (id) { mount(id, "recs"); },
    reload: function () { load(true); }
  };
})();
