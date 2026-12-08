/* مكتبة المؤثرات — تاب مستقل بيضيف نفسه للستوديو، بيقرا library.json من نفس الريبو */
(function () {
  'use strict';

  var MANIFEST = 'library.json';
  var S = { items: [], cats: [], meta: null, cat: 'all', q: '', loaded: false, loading: false, err: '', open: {} };
  var audio = null, curId = null;

  function el(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtSize(b) {
    b = Number(b) || 0;
    return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB';
  }
  function fmtDur(s) {
    s = Number(s) || 0;
    return s < 1 ? Math.round(s * 1000) + ' مللي' : (Math.round(s * 10) / 10) + ' ث';
  }
  function toast(m) {
    var t = el('toast'); if (!t) return;
    t.textContent = String(m || '').slice(0, 200);
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  function injectCss() {
    if (el('fx-css')) return;
    var s = document.createElement('style');
    s.id = 'fx-css';
    s.textContent = [
      '.fx-grid{display:grid;grid-template-columns:1fr;gap:10px}',
      '@media(min-width:620px){.fx-grid{grid-template-columns:1fr 1fr}}',
      '.fx-it{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:11px;display:flex;flex-direction:column;gap:8px}',
      '.fx-hd{display:flex;align-items:center;gap:8px}',
      '.fx-hd .nm{flex:1;min-width:0}',
      '.fx-bar{height:4px;background:var(--card2);border-radius:99px;overflow:hidden}',
      '.fx-bar i{display:block;height:100%;width:0;background:var(--acc);transition:width .12s linear}',
      '.fx-vid{width:100%;max-height:56vh;background:#000;border-radius:10px;display:block;margin-top:4px}',
      '.fx-detail{font-size:11.5px;color:var(--dim);background:var(--card2);border:1px solid var(--line);border-radius:10px;padding:8px;margin-top:6px;word-break:break-word;line-height:1.6}',
      '.fx-it .row{margin:0}'
    ].join('');
    document.head.appendChild(s);
  }

  function injectTab() {
    if (el('fxnav')) return;
    var nav = document.querySelector('nav.tabs');
    if (!nav) return;
    var b = document.createElement('button');
    b.id = 'fxnav';
    b.setAttribute('data-tab', 'fx');
    b.textContent = 'المؤثرات';
    var libBtn = nav.querySelector('button[data-tab="lib"]');
    if (libBtn && libBtn.parentNode === nav) nav.insertBefore(b, libBtn.nextSibling);
    else nav.appendChild(b);
    var main = document.querySelector('main');
    if (main && !el('tab-fx')) {
      var sec = document.createElement('section');
      sec.id = 'tab-fx';
      main.appendChild(sec);
    }
  }

  function catLabel(slug) {
    var c = (S.cats || []).filter(function (x) { return x.slug === slug; })[0];
    return c ? c.label_ar : slug;
  }
  function filtered() {
    var q = (S.q || '').trim().toLowerCase();
    return S.items.filter(function (it) {
      if (S.cat !== 'all' && it.cat !== S.cat) return false;
      if (!q) return true;
      var hay = (it.name_ar + ' ' + (it.slug || '') + ' ' + (it.tags || []).join(' ') + ' ' + it.kind).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function licLine(it) {
    var L = it.lic || {};
    return 'الترخيص: ' + esc(L.name_ar || L.name || '—') +
      ' · attribution: ' + (L.attribution_required ? 'مطلوب' : 'مش مطلوب') +
      ' · تجاري: ' + (L.commercial_ok ? 'مسموح' : 'ممنوع') +
      ' · إعادة توزيع: ' + (L.redistribute_ok ? 'مسموح' : 'ممنوع');
  }

  function itemHtml(it) {
    var isVfx = it.kind === 'vfx';
    var chips = ['<span class="chip">' + esc(fmtDur(it.dur)) + '</span>',
      '<span class="chip">' + esc(fmtSize(it.size)) + '</span>'];
    if (isVfx) {
      chips.push('<span class="chip">' + esc(it.w + '×' + it.h) + '</span>');
      if (it.blend) chips.push('<span class="chip st">' + esc(it.blend === 'multiply' ? 'وضع Multiply' : 'وضع Screen') + '</span>');
    } else {
      chips.push('<span class="chip">صوت</span>');
    }
    chips.push('<span class="chip">' + esc(catLabel(it.cat)) + '</span>');

    var html = '<div class="fx-it" id="fx-' + esc(it.id) + '">';
    html += '<div class="fx-hd"><div class="nm">' + esc(it.name_ar) + '</div>' +
      '<span class="st-chip">' + (isVfx ? 'فيديو' : 'صوت') + '</span></div>';
    html += '<div class="chips" style="margin:0">' + chips.join('') + '</div>';
    html += '<div class="row">' +
      '<button class="btn sm pri" data-fx="' + (isVfx ? 'preview' : 'play') + '" data-id="' + esc(it.id) + '">' +
      (isVfx ? '▶ شوف' : '▶ شغّل') + '</button>' +
      '<a class="btn sm" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">تنزيل</a>' +
      '<button class="btn sm ghost" data-fx="copy" data-id="' + esc(it.id) + '">كوبي اللينك</button>' +
      '<button class="btn sm ghost" data-fx="lic" data-id="' + esc(it.id) + '">الترخيص</button>' +
      '</div>';
    if (!isVfx) html += '<div class="fx-bar" data-bar="' + esc(it.id) + '"><i></i></div>';
    if (isVfx) html += '<div class="fx-slot"></div>';
    html += '<div class="fx-detail" id="fxlic-' + esc(it.id) + '" hidden>' + licLine(it) +
      '<br>المصدر: ' + esc((it.lic && it.lic.source) || '—') +
      '<br>الملف: ' + esc(it.file) + ' · Drive: ' + esc(it.drive_id) +
      '<br><a class="link" href="' + esc(it.view) + '" target="_blank" rel="noopener noreferrer">افتح في Drive</a></div>';
    html += '</div>';
    return html;
  }

  function render() {
    var box = el('tab-fx');
    if (!box) return;
    if (S.err) {
      box.innerHTML = '<div class="card"><div class="empty">مكتبة المؤثرات مش راضية تحمّل</div>' +
        '<div class="note warn">' + esc(S.err) + '</div>' +
        '<div class="row" style="margin-top:10px"><button class="btn sm" data-fx="reload">جرّب تاني</button></div></div>';
      return;
    }
    if (!S.loaded) {
      box.innerHTML = '<div class="card"><div class="empty">بيحمّل المكتبة…</div></div>';
      return;
    }
    var sfx = S.items.filter(function (i) { return i.kind === 'sfx'; }).length;
    var vfx = S.items.length - sfx;
    var totalMb = (S.items.reduce(function (a, i) { return a + (Number(i.size) || 0); }, 0) / 1048576).toFixed(1);

    var html = '<h2 class="sec">مكتبة المؤثرات <span class="mini">· ' + S.items.length + ' ملف · ' +
      sfx + ' صوت · ' + vfx + ' فيديو · ' + totalMb + ' ميجا</span></h2>';
    html += '<div class="card tight">' +
      '<input id="fx_q" placeholder="دوّر: whoosh، جلِتش، ضربة، ريح، حبيبات…" value="' + esc(S.q) + '" autocomplete="off">' +
      '<div class="chips" id="fx_cats">';
    var counts = {};
    S.items.forEach(function (i) { counts[i.cat] = (counts[i.cat] || 0) + 1; });
    html += '<span class="chip' + (S.cat === 'all' ? ' st' : '') + '" data-fx="cat" data-cat="all">الكل (' + S.items.length + ')</span>';
    S.cats.forEach(function (c) {
      html += '<span class="chip' + (S.cat === c.slug ? ' st' : '') + '" data-fx="cat" data-cat="' + esc(c.slug) + '">' +
        esc(c.label_ar) + ' (' + (counts[c.slug] || 0) + ')</span>';
    });
    html += '</div>';
    html += '<div class="mini" style="margin-top:8px">كل الملفات دي اتعملت جوه الستوديو، مفيش فيها حقوق طرف تالت. ' +
      (S.meta && S.meta.drive_folder ? '<a class="link" href="' + esc(S.meta.drive_folder) + '" target="_blank" rel="noopener noreferrer">فولدر Drive</a>' : '') +
      '</div></div>';

    html += '<div id="fx_grid"></div>';
    box.innerHTML = html;
    var q = el('fx_q');
    if (q) q.addEventListener('input', function () { S.q = this.value; renderGrid(); });
    renderGrid();
  }

  function renderGrid() {
    var g = el('fx_grid');
    if (!g) return;
    var list = filtered();
    if (!list.length) { g.innerHTML = '<div class="card"><div class="empty">مفيش نتايج للبحث ده</div></div>'; return; }
    g.innerHTML = '<div class="fx-grid">' + list.map(itemHtml).join('') + '</div>';
  }

  function load() {
    if (S.loaded || S.loading) return;
    S.loading = true;
    render();
    fetch(MANIFEST, { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (m) {
        S.items = (m.items || []).slice();
        S.cats = m.categories || [];
        S.meta = m;
        S.loaded = true; S.loading = false; S.err = '';
        render();
      })
      .catch(function (e) {
        S.loading = false;
        S.err = (e && e.message) || 'فشل تحميل library.json';
        render();
      });
  }

  function byId(id) {
    return S.items.filter(function (i) { return i.id === id; })[0] || null;
  }

  function stopAudio() {
    if (audio) { try { audio.pause(); } catch (e) { /* ignore */ } }
    Array.prototype.forEach.call(document.querySelectorAll('.fx-bar i'), function (b) { b.style.width = '0'; });
    Array.prototype.forEach.call(document.querySelectorAll('[data-fx="play"]'), function (b) { b.textContent = '▶ شغّل'; });
    curId = null;
  }

  function togglePlay(it, btn) {
    if (!audio) {
      audio = new Audio();
      audio.preload = 'none';
      audio.addEventListener('timeupdate', function () {
        var bar = document.querySelector('[data-bar="' + curId + '"] i');
        if (bar && audio.duration) bar.style.width = Math.min(100, (audio.currentTime / audio.duration) * 100) + '%';
      });
      audio.addEventListener('ended', stopAudio);
      audio.addEventListener('error', function () { toast('الملف مش راضي يشغّل من اللينك'); stopAudio(); });
    }
    if (curId === it.id) { stopAudio(); return; }
    stopAudio();
    curId = it.id;
    btn.textContent = '■ وقف';
    audio.src = it.url;
    var p = audio.play();
    if (p && p.catch) p.catch(function () { toast('المتصفح منع التشغيل — دوس تاني'); stopAudio(); });
  }

  function preview(it, btn) {
    var card = el('fx-' + it.id);
    if (!card) return;
    var slot = card.querySelector('.fx-slot');
    if (!slot) return;
    if (slot.firstChild) { slot.innerHTML = ''; btn.textContent = '▶ شوف'; return; }
    var v = document.createElement('video');
    v.className = 'fx-vid';
    v.src = it.url;
    v.controls = true; v.loop = true; v.muted = true; v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    slot.appendChild(v);
    btn.textContent = '■ اقفل';
    var p = v.play();
    if (p && p.catch) p.catch(function () { /* autoplay blocked: controls are there */ });
  }

  function copyLink(it) {
    var url = it.url;
    function done() { toast('اللينك اتكوبى'); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('مش قادر ينسخ — افتح التنزيل'); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, fallback);
    } else fallback();
  }

  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-fx]') : null;
    if (!t) return;
    var act = t.getAttribute('data-fx');
    if (act === 'reload') { S.loaded = false; S.err = ''; load(); return; }
    if (act === 'cat') {
      e.preventDefault(); e.stopPropagation();
      S.cat = t.getAttribute('data-cat') || 'all';
      render();
      return;
    }
    var it = byId(t.getAttribute('data-id'));
    if (!it) return;
    e.preventDefault(); e.stopPropagation();
    if (act === 'play') togglePlay(it, t);
    else if (act === 'preview') preview(it, t);
    else if (act === 'copy') copyLink(it);
    else if (act === 'lic') {
      var d = el('fxlic-' + it.id);
      if (d) d.hidden = !d.hidden;
    }
  }, true);

  document.addEventListener('click', function (e) {
    var tab = e.target && e.target.closest ? e.target.closest('nav.tabs button[data-tab]') : null;
    if (!tab || tab.getAttribute('data-tab') !== 'fx') return;
    load();
    if (S.loaded) render();
  });

  function boot() {
    injectCss();
    injectTab();
    if (el('fxnav')) el('fxnav').addEventListener('click', function () { load(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
