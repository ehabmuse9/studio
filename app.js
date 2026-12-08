/* ستوديو ehabjoe0 — كل البيانات من Supabase، مفيش ntfy ولا snapshot */
(function () {
  'use strict';

  var SB_URL = 'https://pmasbjnnzkfrnqpolnzi.supabase.co';
  var SB_KEY = 'sb_publishable_PdQfhO9DjlIRVieWg7I0-Q_i_L9A2a0';

  var db = null;
  var S = {
    session: null, profile: null, email: null,
    projects: [], assets: [], cats: [], identity: [], ideas: [], scripts: [],
    scenes: [], outputs: [], memory: [], perf: [], events: [], commands: [],
    workers: [], results: [],
    sel: null, loadedAt: null, errors: [], counts: {}, tab: 'dash'
  };

  /* ---------------- helpers ---------------- */
  function el(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u) {
    var s = String(u == null ? '' : u).trim();
    if (!s) return '';
    try {
      var x = new URL(s, location.href);
      if (x.protocol === 'http:' || x.protocol === 'https:') return x.href;
    } catch (e) { /* not a url */ }
    return '';
  }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function n(v) { var x = Number(v); return isFinite(x) ? x : 0; }
  function toast(m) {
    var t = el('toast'); if (!t) return;
    t.textContent = String(m || '').slice(0, 200);
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function setDot(ok) {
    var d = el('dot'); if (!d) return;
    d.className = 'dot ' + (ok ? 'on' : 'off');
    d.title = ok ? 'متصل بـ Supabase' : 'مش متصل';
  }
  function when(ts) {
    if (!ts) return '';
    var t = Date.parse(ts); if (!isFinite(t)) return '';
    var d = Math.floor((Date.now() - t) / 1000);
    if (d < 60) return 'دلوقتي';
    if (d < 3600) return Math.floor(d / 60) + ' دقيقة';
    if (d < 86400) return Math.floor(d / 3600) + ' ساعة';
    return Math.floor(d / 86400) + ' يوم';
  }
  function fail(where, e) {
    var msg = (e && (e.message || e.error_description || e.hint)) || String(e || 'خطأ');
    S.errors.push(where + ': ' + msg);
    toast(msg);
    return null;
  }

  /* ---------------- auth ---------------- */
  function showLogin(msg) {
    var box = el('login'); if (box) box.classList.remove('hide');
    var so = el('signOut'); if (so) so.style.display = 'none';
    if (msg) { var m = el('loginMsg'); if (m) m.textContent = msg; }
    setDot(false);
    var w = el('whoami'); if (w) w.textContent = 'مش مسجّل دخول';
  }
  function hideLogin() {
    var box = el('login'); if (box) box.classList.add('hide');
    var so = el('signOut'); if (so) so.style.display = '';
  }
  async function sendLink() {
    var email = (el('email').value || '').trim();
    if (!email) { toast('اكتب الإيميل الأول'); return; }
    var msg = el('loginMsg');
    msg.textContent = 'بيبعت…';
    try {
      var res = await db.auth.signInWithOtp({
        email: email,
        options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false }
      });
      if (res.error) { msg.textContent = res.error.message; return; }
      msg.textContent = 'اتبعت. افتح الإيميل من الموبايل واضغط اللينك، وهترجع هنا مسجّل دخول.';
    } catch (e) { msg.textContent = (e && e.message) || 'فشل الإرسال'; }
  }
  async function doSignOut() {
    try { await db.auth.signOut(); } catch (e) { /* ignore */ }
    S.session = null; S.profile = null;
    showLogin('خرجت. تقدر تدخل تاني بلينك على إيميلك.');
  }

  /* ---------------- data ---------------- */
  async function one(table, build) {
    var qy = db.from(table).select('*');
    if (build) qy = build(qy);
    var res = await qy;
    if (res.error) { S.errors.push(table + ': ' + res.error.message); return []; }
    return Array.isArray(res.data) ? res.data : [];
  }
  async function loadAll() {
    S.errors = [];
    setDot(false);
    var w = el('whoami'); if (w) w.textContent = 'بيحمّل من Supabase…';
    var lists = await Promise.all([
      one('projects', function (q) { return q.order('created_at', { ascending: false }); }),
      one('assets', function (q) { return q.order('name'); }),
      one('asset_categories', function (q) { return q.order('sort'); }),
      one('identity_assets', function (q) { return q.order('created_at'); }),
      one('ideas', function (q) { return q.order('created_at', { ascending: false }).limit(300); }),
      one('script_versions', function (q) { return q.order('created_at', { ascending: false }).limit(300); }),
      one('scenes', function (q) { return q.order('ord'); }),
      one('production_outputs', function (q) { return q.order('created_at', { ascending: false }).limit(300); }),
      one('creative_memory', function (q) { return q.order('created_at', { ascending: false }).limit(300); }),
      one('performance_entries', function (q) { return q.order('measured_at', { ascending: false }).limit(300); }),
      one('project_events', function (q) { return q.order('at', { ascending: false }).limit(150); }),
      one('commands', function (q) { return q.order('created_at', { ascending: false }).limit(150); }),
      one('workers', function (q) { return q.order('last_seen_at', { ascending: false }).limit(5); }),
      one('command_results', function (q) { return q.order('created_at', { ascending: false }).limit(200); })
    ]);
    S.projects = lists[0]; S.assets = lists[1]; S.cats = lists[2]; S.identity = lists[3];
    S.ideas = lists[4]; S.scripts = lists[5]; S.scenes = lists[6]; S.outputs = lists[7];
    S.memory = lists[8]; S.perf = lists[9]; S.events = lists[10]; S.commands = lists[11];
    S.workers = lists[12]; S.results = lists[13];
    S.loadedAt = new Date();
    var bad = S.errors.length;
    setDot(bad === 0);
    if (S.sel && !projById(S.sel)) { S.sel = null; forgetSel(); }
    if (!S.sel) {
      var remembered = storedSel();
      if (remembered && projById(remembered)) S.sel = remembered;
    }
    if (w) {
      w.textContent = bad === 0
        ? ('متصل بـ Supabase · ' + S.projects.length + ' مشروع · ' + S.assets.length + ' ملف')
        : (bad + ' استعلام فشل — شوف لوحة التحكم');
    }
    renderAll();
  }
  async function boot() {
    var g = await db.auth.getUser();
    if (g.error || !g.data || !g.data.user) { showLogin(); return; }
    S.email = g.data.user.email || '';
    var p = await db.from('profiles').select('*').eq('user_id', g.data.user.id).maybeSingle();
    S.profile = p.data || null;
    hideLogin();
    await loadAll();
    if (!S.profile) toast('مفيش صف بروفايل للحساب ده');
  }

  function validSel() {
    if (!S.sel) return false;
    return !!projById(S.sel);
  }
  function projById(id) {
    if (!id) return null;
    return S.projects.filter(function (p) { return p.id === id; })[0] || null;
  }
  function storedSel() {
    try { return localStorage.getItem('studio.sel'); } catch (e) { return null; }
  }
  function rememberSel() {
    try { if (S.sel) localStorage.setItem('studio.sel', S.sel); } catch (e) {}
  }
  function forgetSel() {
    try { localStorage.removeItem('studio.sel'); } catch (e) {}
  }
  /* the selector in the same panel as the control he pressed is the truth */
  function panelSelBar(t) {
    var sec = t && t.closest ? t.closest('section') : null;
    var s = sec ? sec.querySelector('select[data-act="selproj"]') : null;
    return s ? s.value : null;
  }
  /* every write calls this first: bind to the shown project, then re-assert it exists */
  async function targetProject(t) {
    var shown = panelSelBar(t);
    if (shown && shown !== S.sel) { S.sel = shown; rememberSel(); }
    if (!validSel()) { toast('اختار مشروع الأول'); await loadAll(); return null; }
    var res = await db.from('projects').select('id,title').eq('id', S.sel).maybeSingle();
    if (res.error || !res.data) {
      S.sel = null; forgetSel(); await loadAll();
      toast('المشروع ده مش موجود — اختار مشروع تاني');
      return null;
    }
    return res.data;
  }
  /* ---------------- writes ---------------- */
  async function insert(table, row) {
    var res = await db.from(table).insert(row).select();
    if (res.error) { fail('insert ' + table, res.error); return null; }
    return res.data && res.data[0] ? res.data[0] : true;
  }
  async function update(table, id, patch) {
    var res = await db.from(table).update(patch).eq('id', id).select();
    if (res.error) { fail('update ' + table, res.error); return null; }
    return true;
  }
  async function remove(table, id) {
    var res = await db.from(table).delete().eq('id', id);
    if (res.error) { fail('delete ' + table, res.error); return null; }
    return true;
  }
  function relTime(m) {
    if (m < 1) return 'دلوقتي';
    if (m < 60) return 'من ' + m + ' دقيقة';
    var h = Math.round(m / 60);
    if (h < 24) return 'من ' + h + ' ساعة';
    return 'من ' + Math.round(h / 24) + ' يوم';
  }
  function workerState() {
    var w = (S.workers && S.workers[0]) || null;
    var last = w ? (w.last_ok_at || w.last_seen_at) : null;
    if (!last) return { known: false, stale: true, since: 'ولا مرة' };
    var mins = Math.round((Date.now() - new Date(last).getTime()) / 60000);
    return { known: true, mins: mins, stale: mins > 45, since: relTime(mins) };
  }
  function workerRow() {
    var ws = workerState();
    var waiting = S.commands.filter(function (c) { return c.status === 'queued'; }).length;
    var txt = ws.known
      ? ('آخر دورة كاملة للـworker: ' + ws.since + ' · ' + waiting + ' أمر مستني')
      : ('الـworker لسه مسجلش ولا دورة · ' + waiting + ' أمر مستني');
    return '<div class="row"><span class="dot ' + (ws.stale ? 'off' : 'on') + '"></span>' +
      '<span class="mini' + (ws.stale ? ' warn' : '') + '">' + txt + '</span></div>';
  }
  async function queueCommand(kind, projectId, label, payload) {
    var row = await insert('commands', {
      kind: kind,
      project_id: projectId || null,
      label: label || kind,
      payload: payload || {},
      status: 'queued'
    });
    if (row) {
      var ws = workerState();
      toast(ws.stale
        ? ('اتسجل في الطابور. الـworker آخر دورة ليه ' + ws.since + '، فالأمر مستني لحد ما يشتغل.')
        : ('اتسجل في الطابور — الـworker هيلقطه في أول دورة (آخر دورة ' + ws.since + ').'));
    }
    return row;
  }

  /* ---------------- shared render bits ---------------- */
  function projOptions() {
    return S.projects.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === S.sel ? ' selected' : '') + '>' +
        esc((p.title || 'بدون عنوان').slice(0, 60)) + '</option>';
    }).join('');
  }
  function selBar() {
    if (!S.projects.length) return '<div class="card"><div class="empty">مفيش مشاريع. اعمل مشروع من خط الإنتاج.</div></div>';
    return '<div class="card tight"><label class="lbl">المشروع</label>' +
      '<select data-act="selproj">' + projOptions() + '</select></div>';
  }
  function stageName(k) {
    return ({ backlog: 'أفكار مستقبلية', prep: 'تحضير واسكريبت', prod: 'مونتاج وإنتاج', pub: 'تم النشر' })[k] || k;
  }
  function kindName(k) {
    return ({
      idea: 'فكرة بمنهج الكوبري', critique: 'نقد السكربت', polish: 'تحسين وتقصير',
      stills: 'صور/لقطات', flow: 'Flow', voice: 'صوت', publish: 'نشر'
    })[k] || k;
  }
  function statusName(s) {
    return ({ queued: 'في الطابور', active: 'شغال', done: 'تم', failed: 'فشل', cancelled: 'ملغي' })[s] || s;
  }

  /* ---------------- 1. dashboard ---------------- */
  function rDash() {
    var byStage = { backlog: 0, prep: 0, prod: 0, pub: 0 };
    S.projects.forEach(function (p) { if (byStage[p.stage] != null) byStage[p.stage]++; });
    var pendingCmds = S.commands.filter(function (c) { return c.status === 'queued'; }).length;
    var rows = [
      ['مشاريع', S.projects.length], ['مكتبة', S.assets.length], ['أفكار', S.ideas.length],
      ['نسخ سكربت', S.scripts.length], ['مشاهد', S.scenes.length], ['مخرجات', S.outputs.length],
      ['متابعات أداء', S.perf.length], ['أوامر في الطابور', pendingCmds]
    ];
    var html = '<h2 class="sec">الحالة</h2><div class="card">' +
      '<div class="row"><span class="dot ' + (S.errors.length ? 'off' : 'on') + '"></span>' +
      '<span class="mini">' + (S.errors.length ? 'في ' + S.errors.length + ' استعلام فشل' : 'متصل بـ Supabase وقارئ البيانات منها') + '</span></div>' +
      workerRow() +
      '<div class="mini" style="margin-top:6px">الحساب: ' + esc(S.email || '—') + ' · الدور: ' + esc(S.profile ? S.profile.role : '—') + '</div>' +
      '<div class="mini">آخر تحميل: ' + esc(S.loadedAt ? S.loadedAt.toLocaleTimeString('ar-EG') : '—') + '</div>' +
      '<div class="mini">المصدر: ' + esc(SB_URL.replace('https://', '')) + '</div>' +
      (S.errors.length ? '<div class="note warn">' + esc(S.errors.slice(0, 4).join(' | ')) + '</div>' : '') +
      '<div class="row" style="margin-top:10px"><button class="btn sm" data-act="reload">تحديث من الداتابيز</button>' +
      '<button class="btn sm ghost" data-act="check">فحص الاتصال</button></div>' +
      '</div>';
    html += '<h2 class="sec">الأرقام</h2><div class="grid3">' + rows.map(function (r) {
      return '<div class="kv"><div class="k">' + esc(r[0]) + '</div><div class="v">' + esc(r[1]) + '</div></div>';
    }).join('') + '</div>';
    html += '<h2 class="sec">المراحل</h2><div class="grid2">' + Object.keys(byStage).map(function (k) {
      return '<div class="kv"><div class="k">' + esc(stageName(k)) + '</div><div class="v">' + byStage[k] + '</div></div>';
    }).join('') + '</div>';
    html += '<h2 class="sec">آخر حركة على المشاريع</h2><div class="card list">' +
      (S.events.length ? S.events.slice(0, 8).map(function (e) {
        var p = S.projects.filter(function (x) { return x.id === e.project_id; })[0];
        var what = e.event === 'stage'
          ? ('انتقل من ' + stageName(e.from_stage) + ' لـ ' + stageName(e.to_stage))
          : (e.event === 'created' ? 'اتعمل في ' + stageName(e.to_stage) : e.event);
        return '<div class="it"><div class="body"><div class="nm">' + esc((p && p.title) || 'مشروع') + '</div>' +
          '<div class="meta">' + esc(what) + ' · ' + esc(when(e.at)) + '</div></div></div>';
      }).join('') : '<div class="empty">مفيش حركة مسجّلة لسه</div>') + '</div>';
    html += '<h2 class="sec">آخر الأوامر</h2><div class="card list">' +
      (S.commands.length ? S.commands.slice(0, 6).map(function (c) {
        return '<div class="it"><div class="body"><div class="nm">' + esc(kindName(c.kind)) + '</div>' +
          '<div class="meta">' + esc(c.label || '') + ' · ' + esc(when(c.created_at)) + '</div></div>' +
          '<span class="st-chip st-' + esc(c.status) + '">' + esc(statusName(c.status)) + '</span></div>';
      }).join('') : '<div class="empty">الطابور فاضي</div>') + '</div>';
    el('tab-dash').innerHTML = html;
  }

  /* ---------------- 2. pipeline ---------------- */
  function rPipe() {
    var html = '<h2 class="sec">مشروع جديد</h2><div class="card">' +
      '<label class="lbl">العنوان</label><input id="np_title" placeholder="مثال: كلمة Ojalá أصلها إن شاء الله">' +
      '<label class="lbl">بذرة الفكرة</label><textarea id="np_seed" placeholder="الفكرة في سطرين"></textarea>' +
      '<label class="lbl">نافذة التنفيذ</label><select id="np_win"><option value="mobile">أيام الشغل · موبايل فقط</option><option value="laptop">أيام الإجازة · لابتوب</option></select>' +
      '<div class="row" style="margin-top:12px"><button class="btn pri" data-act="newproj">احفظ المشروع</button></div>' +
      '<div class="note">الحفظ بيروح على جدول projects في Supabase على طول.</div></div>';
    ['backlog', 'prep', 'prod', 'pub'].forEach(function (st) {
      var items = S.projects.filter(function (p) { return (p.stage || 'backlog') === st; });
      html += '<h2 class="sec">' + esc(stageName(st)) + ' <span class="mini">· ' + items.length + '</span></h2><div class="card list">';
      if (!items.length) html += '<div class="empty">فاضي</div>';
      items.forEach(function (p) {
        html += '<div class="it"><div class="body"><div class="nm">' + esc(p.title || 'بدون عنوان') + '</div>' +
          (p.seed ? '<div class="mini">' + esc(String(p.seed).slice(0, 120)) + '</div>' : '') +
          '<div class="chips">' + arr(p.tags).slice(0, 4).map(function (t) { return '<span class="chip">#' + esc(t) + '</span>'; }).join('') +
          '<span class="chip">' + esc(when(p.updated_at || p.created_at)) + '</span></div>' +
          '<div class="row" style="margin-top:8px">' +
          ['backlog', 'prep', 'prod', 'pub'].filter(function (k) { return k !== (p.stage || 'backlog'); }).map(function (k) {
            return '<button class="btn sm" data-act="setstage" data-id="' + esc(p.id) + '" data-stage="' + k + '">' + esc(stageName(k)) + '</button>';
          }).join('') + '</div></div></div>';
      });
      html += '</div>';
    });
    el('tab-pipe').innerHTML = html;
  }

  /* ---------------- 3. ideas ---------------- */
  function rIdeas() {
    var html = '<h2 class="sec">محرك الأفكار بمنهج الكوبري</h2><div class="card">' +
      '<label class="lbl">بذرة الفكرة: كلمة، موقف، أو غلطة حقيقية</label>' +
      '<textarea id="idea_seed" placeholder="مثال: كلمة Ojalá أصلها إن شاء الله"></textarea>' +
      '<div class="grid2"><div><label class="lbl">الزاوية / الكوبري</label><input id="idea_angle" placeholder="الربط بين الحاجة المصرية والإسبانية"></div>' +
      '<div><label class="lbl">مشروع مرتبط (اختياري)</label><select id="idea_proj"><option value="">بدون</option>' + projOptions() + '</select></div></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn pri" data-act="addidea">احفظ الفكرة</button>' +
      '<button class="btn" data-act="queue" data-kind="idea">اطلب توليد من الطابور</button></div>' +
      '<div class="note">الحفظ بيتم في جدول ideas. زر الطابور بيسجل أمر للـworker، والـworker بيلقطه في أول دورة ليه — مش في نفس اللحظة.</div></div>';
    html += '<h2 class="sec">الأفكار <span class="mini">· ' + S.ideas.length + '</span></h2><div class="card list">';
    if (!S.ideas.length) html += '<div class="empty">مفيش أفكار محفوظة لسه</div>';
    S.ideas.slice(0, 40).forEach(function (i) {
      var p = S.projects.filter(function (x) { return x.id === i.project_id; })[0];
      html += '<div class="it"><div class="body"><div class="nm">' + esc(i.title || i.seed) + '</div>' +
        '<div class="meta">' + esc(String(i.seed || '').slice(0, 140)) + '</div>' +
        (i.angle ? '<div class="meta">الكوبري: ' + esc(String(i.angle).slice(0, 120)) + '</div>' : '') +
        '<div class="chips"><span class="chip st-' + esc(i.status) + '">' + esc(i.status) + '</span>' +
        (p ? '<span class="chip">' + esc(p.title.slice(0, 30)) + '</span>' : '') +
        '<span class="chip">' + esc(when(i.created_at)) + '</span></div>' +
        '<div class="row" style="margin-top:8px">' +
        '<button class="btn sm pri" data-act="idea2proj" data-id="' + esc(i.id) + '">حوّلها لمشروع</button>' +
        '<button class="btn sm" data-act="ideastatus" data-id="' + esc(i.id) + '" data-status="used">مستخدمة</button>' +
        '<button class="btn sm ghost" data-act="ideastatus" data-id="' + esc(i.id) + '" data-status="dropped">استبعد</button>' +
        '</div></div></div>';
    });
    html += '</div>';
    el('tab-ideas').innerHTML = html;
  }

  /* ---------------- 4. script workshop ---------------- */
  function lastCriticCard(pid) {
    var cmd = null;
    S.commands.forEach(function (c) {
      if (c.kind === 'critique' && c.project_id === pid && (!cmd || c.created_at > cmd.created_at)) cmd = c;
    });
    if (!cmd) return '';
    var res = null;
    (S.results || []).forEach(function (r) {
      if (r.command_id === cmd.id && (!res || r.created_at > res.created_at)) res = r;
    });
    var st = res ? res.status : cmd.status;
    var body = (res && res.note) ? res.note : (st === 'queued' ? 'الأمر في الطابور، مستني الـworker.' : 'مفيش نتيجة مسجلة.');
    return '<h2 class="sec">آخر نقد <span class="mini">· ' + esc(statusName(st)) + ' · ' + esc(when(cmd.created_at)) + '</span></h2>' +
      '<div class="card"><div class="note' + (st === 'failed' ? ' warn' : '') + '">' + esc(body) + '</div></div>';
  }
  function rScripts() {
    var html = selBar();
    if (!S.projects.length) { el('tab-scripts').innerHTML = html; return; }
    var versions = S.scripts.filter(function (v) { return v.project_id === S.sel; })
      .sort(function (a, b) { return n(b.version) - n(a.version); });
    var last = versions[0] || { hook: '', body: '', cta: '' };
    var proj = S.projects.filter(function (p) { return p.id === S.sel; })[0] || {};
    html += '<h2 class="sec">النسخة الحالية <span class="mini">· نسخة ' + esc(last.version || 0) + '</span></h2><div class="card">' +
      '<label class="lbl">الهوك (أول ثانيتين)</label><textarea id="sc_hook">' + esc(last.hook || proj.script_hook || '') + '</textarea>' +
      '<label class="lbl">الجسم</label><textarea id="sc_body">' + esc(last.body || proj.script_body || '') + '</textarea>' +
      '<label class="lbl">CTA / القفلة</label><textarea id="sc_cta">' + esc(last.cta || proj.script_cta || '') + '</textarea>' +
      '<div class="row" style="margin-top:12px"><button class="btn pri" data-act="addscript">حفظ نسخة جديدة</button>' +
      '<button class="btn" data-act="queue" data-kind="critique">نقد</button>' +
      '<button class="btn" data-act="queue" data-kind="polish">تحسين وتقصير</button></div>' +
      '<div class="note">كل حفظ بيعمل نسخة جديدة في script_versions — مفيش نسخة قديمة بتتمسح.</div></div>';
    html += lastCriticCard(S.sel);
    html += '<h2 class="sec">النسخ <span class="mini">· ' + versions.length + '</span></h2><div class="card list">';
    if (!versions.length) html += '<div class="empty">مفيش نسخ محفوظة</div>';
    versions.slice(0, 20).forEach(function (v) {
      html += '<div class="it"><div class="body"><div class="nm">نسخة ' + esc(v.version) + '</div>' +
        '<div class="meta">' + esc(String(v.hook || '').slice(0, 80)) + '</div>' +
        '<div class="meta">' + esc(String(v.body || '').slice(0, 120)) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(v.source) + '</span><span class="chip">' + esc(when(v.created_at)) + '</span></div>' +
        '</div></div>';
    });
    html += '</div>';
    el('tab-scripts').innerHTML = html;
  }

  /* ---------------- 5. storyboard ---------------- */
  function rBoard() {
    var html = selBar();
    if (!S.projects.length) { el('tab-board').innerHTML = html; return; }
    var scenes = S.scenes.filter(function (s) { return s.project_id === S.sel; })
      .sort(function (a, b) { return n(a.ord) - n(b.ord); });
    html += '<h2 class="sec">مشهد جديد</h2><div class="card">' +
      '<label class="lbl">عنوان المشهد</label><input id="sb_title" placeholder="مثال: كوب شاي على الترابيزة">' +
      '<div class="grid2"><div><label class="lbl">نوع اللقطة</label><input id="sb_shot" placeholder="close up / wide"></div>' +
      '<div><label class="lbl">المدة بالثواني</label><input id="sb_sec" inputmode="decimal" placeholder="2.5"></div></div>' +
      '<label class="lbl">برومبت الصورة</label><textarea id="sb_prompt" placeholder="وصف اللقطة للـMuse"></textarea>' +
      '<div class="row" style="margin-top:12px"><button class="btn pri" data-act="addscene">أضف المشهد</button></div>' +
      '<div class="note">المشاهد بتتحفظ في جدول scenes مرتبة بالرقم.</div></div>';
    html += '<h2 class="sec">المشاهد <span class="mini">· ' + scenes.length + '</span></h2><div class="card list">';
    if (!scenes.length) html += '<div class="empty">مفيش مشاهد لسه</div>';
    scenes.forEach(function (s) {
      html += '<div class="it"><div class="body"><div class="nm">' + esc(s.ord) + '. ' + esc(s.title || 'بدون عنوان') + '</div>' +
        (s.shot_type ? '<div class="meta">' + esc(s.shot_type) + (s.seconds ? ' · ' + esc(s.seconds) + 'ث' : '') + '</div>' : '') +
        (s.prompt ? '<div class="meta">' + esc(String(s.prompt).slice(0, 140)) + '</div>' : '') +
        '</div><button class="btn sm danger" data-act="delscene" data-id="' + esc(s.id) + '">حذف</button></div>';
    });
    html += '</div>';
    el('tab-board').innerHTML = html;
  }

  /* ---------------- 6. production ---------------- */
  function rProd() {
    var html = selBar();
    if (!S.projects.length) { el('tab-prod').innerHTML = html; return; }
    var outs = S.outputs.filter(function (o) { return o.project_id === S.sel; });
    html += '<h2 class="sec">مخرج جديد</h2><div class="card">' +
      '<label class="lbl">الاسم</label><input id="po_label" placeholder="مثال: لقطة افتتاحية">' +
      '<div class="grid2"><div><label class="lbl">النوع</label><select id="po_kind"><option value="image">صورة</option><option value="audio">صوت</option><option value="video">فيديو</option><option value="other">تاني</option></select></div>' +
      '<div><label class="lbl">الحالة</label><select id="po_status"><option value="planned">مخطط</option><option value="generated">اتولد</option><option value="approved">مقبول</option></select></div></div>' +
      '<label class="lbl">لينك Drive</label><input id="po_url" placeholder="https://drive.google.com/...">' +
      '<div class="row" style="margin-top:12px"><button class="btn pri" data-act="addoutput">احفظ المخرج</button></div>' +
      '<div class="note">بيتحفظ في production_outputs. اللينكات بتتقبل http/https بس.</div></div>';
    html += '<h2 class="sec">أوامر الإنتاج</h2><div class="card"><div class="row">' +
      '<button class="btn" data-act="queue" data-kind="stills">صور/لقطات</button>' +
      '<button class="btn" data-act="queue" data-kind="flow">تشغيل Flow</button>' +
      '<button class="btn" data-act="queue" data-kind="voice">توليد صوت</button></div>' +
      '<div class="note warn">Flow وMuse محتاجين جلسة متصفح. الأوامر بتتسجل في commands والـworker بيلقطها، بس Flow وMuse محتاجين جلسة متصفح فبيوقفوا لحد ما حد يشغّلهم. مفيش كريدت بيتصرف من غير موافقة.</div></div>';
    html += '<h2 class="sec">المخرجات <span class="mini">· ' + outs.length + '</span></h2><div class="card list">';
    if (!outs.length) html += '<div class="empty">مفيش مخرجات مسجّلة</div>';
    outs.forEach(function (o) {
      var u = safeUrl(o.drive_url);
      html += '<div class="it"><div class="body"><div class="nm">' + esc(o.label) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(o.kind) + '</span>' +
        '<span class="chip st-' + esc(o.status) + '">' + esc(o.status) + '</span>' +
        '<span class="chip">' + esc(when(o.created_at)) + '</span></div>' +
        (u ? '<div class="row" style="margin-top:6px"><a class="btn sm" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">فتح ↗</a></div>' : '') +
        '</div></div>';
    });
    html += '</div>';
    el('tab-prod').innerHTML = html;
  }

  /* ---------------- 7. library ---------------- */
  function rLib() {
    var html = '<h2 class="sec">المكتبة <span class="mini">· ' + S.assets.length + ' ملف · ' + S.identity.length + ' هوية</span></h2>';
    html += '<div class="card"><input id="lib_q" placeholder="دوّر: whoosh، match cut، موسيقى…">' +
      '<div class="chips" id="lib_cats">' + ['all'].concat(S.cats.map(function (c) { return c.slug; })).map(function (s) {
        var label = s === 'all' ? 'الكل' : (S.cats.filter(function (c) { return c.slug === s; })[0] || {}).label_ar || s;
        var cnt = s === 'all' ? S.assets.length : S.assets.filter(function (a) { return a.category_id === (S.cats.filter(function (c) { return c.slug === s; })[0] || {}).id; }).length;
        return '<span class="chip' + (S.libCat === s ? ' st' : '') + '" data-act="libcat" data-cat="' + esc(s) + '">' + esc(label) + ' (' + cnt + ')</span>';
      }).join('') + '</div></div>';
    html += '<div class="card list" id="lib_list"></div>';
    html += '<h2 class="sec">ملفات الهوية</h2><div class="card list">' +
      (S.identity.length ? S.identity.map(function (i) {
        var u = safeUrl(i.drive_url);
        return '<div class="it"><div class="body"><div class="nm">' + esc(i.label) + '</div>' +
          '<div class="chips"><span class="chip">' + esc(i.kind) + '</span>' +
          (i.is_primary ? '<span class="chip st">أساسي</span>' : '') + '</div></div>' +
          (u ? '<a class="btn sm" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">فتح ↗</a>' : '') + '</div>';
      }).join('') : '<div class="empty">مفيش ملفات هوية</div>') +
      '</div><div class="note">ملفات الهوية أصلها في Drive المحمي، والموقع بيعرض اللينك بس — الصور والصوت مش هنا.</div>';
    el('tab-lib').innerHTML = html;
    paintAssets();
  }
  function paintAssets() {
    var box = el('lib_list'); if (!box) return;
    var q = ((el('lib_q') || {}).value || '').trim().toLowerCase();
    var cat = S.libCat || 'all';
    var catId = cat === 'all' ? null : (S.cats.filter(function (c) { return c.slug === cat; })[0] || {}).id;
    var list = S.assets.filter(function (a) {
      if (catId && a.category_id !== catId) return false;
      if (!q) return true;
      return ((a.name || '') + ' ' + arr(a.tags).join(' ') + ' ' + (a.kind || '')).toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) { box.innerHTML = '<div class="empty">مفيش نتايج</div>'; return; }
    box.innerHTML = list.slice(0, 200).map(function (a) {
      var u = safeUrl(a.drive_url);
      return '<div class="it"><div class="body"><div class="nm" dir="ltr" style="text-align:right">' + esc(a.name) + '</div>' +
        '<div class="meta">' + esc(a.license || '') + '</div>' +
        '<div class="chips">' + arr(a.tags).slice(0, 4).map(function (t) { return '<span class="chip">#' + esc(t) + '</span>'; }).join('') + '</div></div>' +
        (u ? '<a class="btn sm" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">تنزيل ↗</a>' : '<span class="chip">بدون لينك</span>') +
        '</div>';
    }).join('');
  }

  /* ---------------- 8. creative memory ---------------- */
  function rMemory() {
    var html = '<h2 class="sec">ذاكرة إبداعية جديدة</h2><div class="card">' +
      '<label class="lbl">النوع</label><select id="mem_kind"><option value="preference">تفضيل</option><option value="note">ملاحظة</option><option value="rule">قاعدة</option><option value="reference">مرجع</option></select>' +
      '<label class="lbl">النص</label><textarea id="mem_body" placeholder="مثال: مفيش كلام عسكري في أي محتوى عام"></textarea>' +
      '<label class="lbl">مشروع (اختياري)</label><select id="mem_proj"><option value="">عام</option>' + projOptions() + '</select>' +
      '<div class="row" style="margin-top:12px"><label class="mini"><input type="checkbox" id="mem_pin" style="width:auto;margin:0 6px 0 0">ثبّتها فوق</label>' +
      '<button class="btn pri" data-act="addmemory">احفظ</button></div></div>';
    html += '<h2 class="sec">الذاكرة <span class="mini">· ' + S.memory.length + '</span></h2><div class="card list">';
    if (!S.memory.length) html += '<div class="empty">فاضية</div>';
    S.memory.slice().sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0); }).forEach(function (m) {
      var p = S.projects.filter(function (x) { return x.id === m.project_id; })[0];
      html += '<div class="it"><div class="body"><div class="nm">' + esc(String(m.body).slice(0, 160)) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(m.kind) + '</span>' +
        (m.pinned ? '<span class="chip st">مثبتة</span>' : '') +
        (p ? '<span class="chip">' + esc(p.title.slice(0, 26)) + '</span>' : '<span class="chip">عام</span>') +
        '<span class="chip">' + esc(when(m.created_at)) + '</span></div></div>' +
        '<button class="btn sm danger" data-act="delmemory" data-id="' + esc(m.id) + '">حذف</button></div>';
    });
    html += '</div>';
    el('tab-memory').innerHTML = html;
  }

  /* ---------------- 9. performance ---------------- */
  function rPerf() {
    var html = selBar();
    if (!S.projects.length) { el('tab-perf').innerHTML = html; return; }
    var rows = S.perf.filter(function (p) { return p.project_id === S.sel; });
    html += '<h2 class="sec">قراءة جديدة</h2><div class="card">' +
      '<div class="grid2"><div><label class="lbl">مشاهدات</label><input id="pf_views" inputmode="numeric"></div>' +
      '<div><label class="lbl">لايكات</label><input id="pf_likes" inputmode="numeric"></div>' +
      '<div><label class="lbl">تعليقات</label><input id="pf_comments" inputmode="numeric"></div>' +
      '<div><label class="lbl">حفظ</label><input id="pf_saves" inputmode="numeric"></div></div>' +
      '<label class="lbl">ملاحظات</label><textarea id="pf_notes" placeholder="إيه اللي اشتغل وإيه اللي لأ"></textarea>' +
      '<div class="row" style="margin-top:12px"><button class="btn pri" data-act="addperf">احفظ القراءة</button></div></div>';
    html += '<h2 class="sec">القراءات <span class="mini">· ' + rows.length + '</span></h2><div class="card list">';
    if (!rows.length) html += '<div class="empty">مفيش قراءات</div>';
    rows.forEach(function (r) {
      var eng = n(r.views) ? (((n(r.likes) + n(r.comments) + n(r.saves)) / n(r.views)) * 100).toFixed(1) + '%' : '—';
      html += '<div class="it"><div class="body"><div class="nm">' + esc(r.measured_at) + '</div>' +
        '<div class="meta">مشاهدات ' + esc(r.views || 0) + ' · لايكات ' + esc(r.likes || 0) +
        ' · تعليقات ' + esc(r.comments || 0) + ' · تفاعل ' + esc(eng) + '</div>' +
        (r.notes ? '<div class="meta">' + esc(String(r.notes).slice(0, 120)) + '</div>' : '') + '</div></div>';
    });
    html += '</div>';
    el('tab-perf').innerHTML = html;
  }

  /* ---------------- 10. archive ---------------- */
  function rArch() {
    var html = '<h2 class="sec">الأرشيف <span class="mini">· ' + S.projects.filter(function (p) { return p.stage === 'pub'; }).length + ' منشور</span></h2>';
    var list = S.projects.filter(function (p) { return p.stage === 'pub'; });
    html += '<div class="card list">';
    if (!list.length) html += '<div class="empty">مفيش مشاريع منشورة</div>';
    list.forEach(function (p) {
      var v = S.scripts.filter(function (x) { return x.project_id === p.id; }).length;
      var sc = S.scenes.filter(function (x) { return x.project_id === p.id; }).length;
      var o = S.outputs.filter(function (x) { return x.project_id === p.id; }).length;
      var pf = S.perf.filter(function (x) { return x.project_id === p.id; });
      var views = pf.reduce(function (a, x) { return a + n(x.views); }, 0);
      var u = safeUrl(p.link);
      html += '<div class="it"><div class="body"><div class="nm">' + esc(p.title || 'بدون عنوان') + '</div>' +
        '<div class="chips"><span class="chip">' + v + ' نسخة سكربت</span><span class="chip">' + sc + ' مشهد</span>' +
        '<span class="chip">' + o + ' مخرج</span><span class="chip">' + views + ' مشاهدة</span></div>' +
        (u ? '<div class="row" style="margin-top:6px"><a class="btn sm" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">التيك توك ↗</a></div>' : '') +
        '</div></div>';
    });
    html += '</div>';
    html += '<h2 class="sec">كل المشاريع</h2><div class="card list">' + S.projects.map(function (p) {
      return '<div class="it"><div class="body"><div class="nm">' + esc(p.title || 'بدون عنوان') + '</div>' +
        '<div class="meta">' + esc(stageName(p.stage)) + ' · ' + esc(when(p.created_at)) + '</div></div>' +
        '<button class="btn sm danger" data-act="delproj" data-id="' + esc(p.id) + '">حذف</button></div>';
    }).join('') + '</div>';
    el('tab-arch').innerHTML = html;
  }

  var RENDER = { dash: rDash, pipe: rPipe, ideas: rIdeas, scripts: rScripts, board: rBoard,
    prod: rProd, lib: rLib, memory: rMemory, perf: rPerf, arch: rArch };

  function syncSelBars() {
    Array.prototype.forEach.call(document.querySelectorAll('select[data-act="selproj"]'), function (s) {
      if ((s.value || '') !== (S.sel || '')) s.value = S.sel || '';
    });
  }

  function renderAll() {
    Object.keys(RENDER).forEach(function (k) {
      try { RENDER[k](); } catch (e) {
        S.errors.push('render ' + k + ': ' + ((e && e.message) || e));
        var box = el('tab-' + k);
        if (box) box.innerHTML = '<div class="card"><div class="empty">حصل خطأ في العرض</div></div>';
      }
    });
    syncSelBars();
  }

  /* ---------------- events ---------------- */
  async function act(a, t) {
    var id = t.getAttribute('data-id');
    if (a === 'reload') { await loadAll(); return; }
    if (a === 'check') {
      var t0 = Date.now();
      var r = await db.from('projects').select('id', { count: 'exact', head: true });
      toast(r.error ? ('فشل: ' + r.error.message) : ('الاتصال شغال · ' + (Date.now() - t0) + 'ms'));
      return;
    }
    if (a === 'selproj') { S.sel = t.value || null; rememberSel(); renderAll(); return; }
    if (a === 'libcat') { S.libCat = t.getAttribute('data-cat'); rLib(); return; }
    if (a === 'newproj') {
      var title = (el('np_title').value || '').trim();
      if (!title) { toast('اكتب عنوان'); return; }
      var row = await insert('projects', { title: title, seed: (el('np_seed').value || '').trim(), win: el('np_win').value, stage: 'backlog' });
      if (row) { el('np_title').value = ''; el('np_seed').value = ''; await loadAll(); toast('اتحفظ في الداتابيز'); }
      return;
    }
    if (a === 'setstage') {
      if (await update('projects', id, { stage: t.getAttribute('data-stage') })) { await loadAll(); }
      return;
    }
    if (a === 'addidea') {
      var seed = (el('idea_seed').value || '').trim();
      if (!seed) { toast('اكتب البذرة'); return; }
      var irow = await insert('ideas', {
        seed: seed, title: seed.slice(0, 80),
        angle: (el('idea_angle').value || '').trim() || null,
        project_id: el('idea_proj').value || null, status: 'ready', method: 'bridge'
      });
      if (irow) { await loadAll(); toast('الفكرة اتحفظت'); }
      return;
    }
    if (a === 'ideastatus') { if (await update('ideas', id, { status: t.getAttribute('data-status') })) await loadAll(); return; }
    if (a === 'idea2proj') {
      var idea = S.ideas.filter(function (x) { return x.id === id; })[0];
      if (!idea) return;
      var prow = await insert('projects', { title: (idea.title || idea.seed || '').slice(0, 90), seed: idea.seed, stage: 'backlog', win: 'mobile' });
      if (prow && prow.id) {
        await update('ideas', id, { status: 'used', project_id: prow.id });
        S.sel = prow.id; rememberSel();
        await loadAll(); toast('اتعمل مشروع من الفكرة');
      }
      return;
    }
    if (a === 'addscript') {
      var tp = await targetProject(t); if (!tp) return;
      var vs = S.scripts.filter(function (v) { return v.project_id === S.sel; });
      var next = vs.reduce(function (m, v) { return Math.max(m, n(v.version)); }, 0) + 1;
      var hook = (el('sc_hook').value || '').trim(), body = (el('sc_body').value || '').trim(), cta = (el('sc_cta').value || '').trim();
      var target = S.sel;
      var vrow = await insert('script_versions', { project_id: target, version: next, hook: hook, body: body, cta: cta, source: 'manual' });
      if (!vrow) return;
      if (vrow.project_id !== target) {
        toast('الكتابة اترفضت — المشروع اتغير قبل الحفظ');
        await loadAll(); return;
      }
      var upd = await db.from('projects').update({ script_hook: hook, script_body: body, script_cta: cta })
        .eq('id', target).select('id');
      if (upd.error || !upd.data || upd.data.length !== 1 || upd.data[0].id !== target) {
        fail('update projects', upd.error || { message: 'target mismatch' });
        await loadAll(); return;
      }
      await loadAll(); toast('نسخة ' + next + ' اتحفظت على «' + tp.title + '»');
      return;
    }
    if (a === 'queue') {
      var tq = await targetProject(t); if (!tq) return;
      await queueCommand(t.getAttribute('data-kind'), S.sel, kindName(t.getAttribute('data-kind')), {});
      await loadAll();
      return;
    }
    if (a === 'addscene') {
      var ts = await targetProject(t); if (!ts) return;
      var ords = S.scenes.filter(function (s) { return s.project_id === S.sel; }).map(function (s) { return n(s.ord); });
      var ord = ords.length ? Math.max.apply(null, ords) + 1 : 1;
      var srow = await insert('scenes', {
        project_id: S.sel, ord: ord,
        title: (el('sb_title').value || '').trim() || ('مشهد ' + ord),
        shot_type: (el('sb_shot').value || '').trim() || null,
        prompt: (el('sb_prompt').value || '').trim() || null,
        seconds: el('sb_sec').value ? Number(el('sb_sec').value) : null
      });
      if (srow) { await loadAll(); toast('المشهد اتضاف على «' + ts.title + '»'); }
      return;
    }
    if (a === 'delscene') { if (await remove('scenes', id)) await loadAll(); return; }
    if (a === 'addoutput') {
      var to = await targetProject(t); if (!to) return;
      var label = (el('po_label').value || '').trim();
      if (!label) { toast('اكتب اسم المخرج'); return; }
      var raw = (el('po_url').value || '').trim();
      var url = safeUrl(raw);
      if (raw && !url) { toast('اللينك لازم يبدأ بـ http أو https'); return; }
      var orow = await insert('production_outputs', {
        project_id: S.sel, label: label, kind: el('po_kind').value,
        status: el('po_status').value, drive_url: url || null
      });
      if (orow) { await loadAll(); toast('المخرج اتحفظ على «' + to.title + '»'); }
      return;
    }
    if (a === 'addmemory') {
      var body = (el('mem_body').value || '').trim();
      if (!body) { toast('اكتب النص'); return; }
      var mrow = await insert('creative_memory', {
        body: body, kind: el('mem_kind').value,
        project_id: el('mem_proj').value || null,
        pinned: !!(el('mem_pin') && el('mem_pin').checked)
      });
      if (mrow) { await loadAll(); toast('اتحفظت في الذاكرة'); }
      return;
    }
    if (a === 'delmemory') { if (await remove('creative_memory', id)) await loadAll(); return; }
    if (a === 'addperf') {
      var tf = await targetProject(t); if (!tf) return;
      var prow2 = await insert('performance_entries', {
        project_id: S.sel,
        views: el('pf_views').value ? parseInt(el('pf_views').value, 10) : null,
        likes: el('pf_likes').value ? parseInt(el('pf_likes').value, 10) : null,
        comments: el('pf_comments').value ? parseInt(el('pf_comments').value, 10) : null,
        saves: el('pf_saves').value ? parseInt(el('pf_saves').value, 10) : null,
        notes: (el('pf_notes').value || '').trim() || null
      });
      if (prow2) { await loadAll(); toast('القراءة اتحفظت على «' + tf.title + '»'); }
      return;
    }
    if (a === 'delproj') {
      if (!confirm('حذف المشروع؟ كل النسخ والمشاهد والمخرجات هتتمسح معاه.')) return;
      if (await remove('projects', id)) { if (S.sel === id) S.sel = null; await loadAll(); toast('اتمسح'); }
      return;
    }
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!t) return;
    var a = t.getAttribute('data-act');
    if (t.tagName === 'SELECT') return;
    e.preventDefault();
    act(a, t).catch(function (err) { toast((err && err.message) || 'خطأ'); });
  });
  document.addEventListener('change', function (e) {
    var t = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!t) return;
    if (t.tagName === 'SELECT') act(t.getAttribute('data-act'), t).catch(function () {});
  });
  document.addEventListener('input', function (e) {
    if (e.target && e.target.id === 'lib_q') paintAssets();
  });
  document.addEventListener('click', function (e) {
    var tab = e.target.closest ? e.target.closest('nav.tabs button[data-tab]') : null;
    if (!tab) return;
    S.tab = tab.getAttribute('data-tab');
    Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) { b.classList.remove('on'); });
    tab.classList.add('on');
    Array.prototype.forEach.call(document.querySelectorAll('main section'), function (s) { s.classList.remove('on'); });
    var sec = el('tab-' + S.tab); if (sec) sec.classList.add('on');
    window.scrollTo(0, 0);
  });
  if (el('sendLink')) el('sendLink').addEventListener('click', sendLink);
  if (el('signOut')) el('signOut').addEventListener('click', doSignOut);

  /* ---------------- start ---------------- */
  async function start() {
    if (!window.supabase || !window.supabase.createClient) {
      showLogin('مكتبة Supabase ماحمّلتش. اتأكد من الاتصال وأعد تحميل الصفحة.');
      return;
    }
    db = window.supabase.createClient(SB_URL, SB_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    db.auth.onAuthStateChange(function (evt, sess) {
      if (sess && sess.user) { S.session = sess; }
      else if (evt === 'SIGNED_OUT') { S.session = null; showLogin(); }
    });
    var sess = await db.auth.getSession();
    if (sess && sess.data && sess.data.session) {
      try { await boot(); } catch (e) { showLogin((e && e.message) || 'فشل التحميل'); }
    } else {
      showLogin();
    }
  }
  start();
})();
