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
    profiles: [], userRoles: [], grants: [], invites: [], perms: [], roles: [],
    pubs: [], approvals: [], audit: [], inviteLink: null,
    sel: null, loadedAt: null, errors: [], counts: {}, tab: 'dash'
  };

  /* الواجهة الظاهرة: اللي هو طلبه بس — تيك توك (كارت بره التابات)، الصوت والتفريغ،
     الأفكار، قسم لكل مشروع، والقراءات والتحليل. الباقي متخفي من غير مسح:
     رجّع الـid هنا وفي VISIBLE في index.html ويرجع زي ما كان. */
  var VISIBLE_TABS = ['ideas', 'proj', 'voice', 'lib', 'manage'];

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
  /* ---- ترجمة أخطاء الداتابيز اللي المستخدم ممكن يشوفها ----
     اللي مش موجود في الجدول بيظهر بنصه الإنجليزي زي ما هو، عشان يفضل قابل للتشخيص */
  var ERR_AR = [
    ['that output does not belong to this project', 'النتيجة اللي اخترتها مش تابعة للمشروع ده — اختار نتيجة من نفس المشروع'],
    ['not allowed to create a request for this project', 'مش مسموح لك تعمل طلب نشر للمشروع ده'],
    ['not allowed to submit this request', 'مش مسموح لك تبعت الطلب ده'],
    ['only a draft or a rejected request can be submitted', 'مش ممكن تبعت غير مسودة أو طلب مرفوض'],
    ['only a request in review can be decided', 'مش ممكن توافق أو ترفض غير طلب لسه تحت المراجعة'],
    ['request is not approved', 'الطلب لسه مااتوافقش عليه'],
    ['request not found', 'الطلب مش موجود — حدّث الصفحة وجرّب تاني'],
    ['project is required', 'لازم تختار مشروع الأول'],
    ['this job needs a project_id', 'المهمة دي محتاجة مشروع'],
    ['re:^project .* not found', 'المشروع مش موجود — اختار مشروع تاني'],
    ['not allowed to approve publishing', 'مش مسموح لك توافق على النشر'],
    ['a member cannot approve their own request', 'مش مسموح لك توافق على طلبك انت'],
    ['no approval row for this request', 'مفيش سجل موافقة للطلب ده'],
    ['unknown publish mode', 'نوع النشر مش معروف'],
    ['expiry must be after the start time', 'تاريخ الانتهاء لازم يكون بعد وقت البداية'],
    ['signups are closed: this address has no invitation', 'التسجيل مقفول: الإيميل ده مش مدعو'],
    ['signups are closed', 'التسجيل مقفول في الاستوديو ده'],
    ['a member cannot change their own role', 'مش مسموح لك تغيّر دورك انت'],
    ['a member cannot grant themselves permissions', 'مش مسموح لك تدّي نفسك صلاحيات'],
    ['not allowed to change roles', 'مش مسموح لك تغيّر الأدوار'],
    ['not allowed to grant permissions', 'مش مسموح لك تدّي صلاحيات'],
    ['not allowed to revoke permissions', 'مش مسموح لك تسحب صلاحيات'],
    ['not allowed to read the audit log', 'مش مسموح لك تقرا سجل العمليات'],
    ['only the owner can approve jobs', 'صاحب الاستوديو بس هو اللي يوافق على المهام'],
    ['only the owner can change approval fields', 'صاحب الاستوديو بس هو اللي يغيّر بيانات الموافقة'],
    ['unknown role', 'الدور مش معروف'],
    ['unknown permission', 'الصلاحية مش معروفة'],
    ['not allowed to', 'مش مسموح لك تعمل العملية دي'],
    ['new row violates row-level security policy', 'مش مسموح لك تحفظ ده (صلاحيات)'],
    ['permission denied', 'مش مسموح لك تقرا أو تعدّل البيانات دي (صلاحيات)'],
    ['duplicate key value violates unique constraint', 'الحاجة دي موجودة قبل كده'],
    ['jwt expired', 'الجلسة انتهت — سجّل دخول تاني'],
    ['invalid jwt', 'الجلسة انتهت — سجّل دخول تاني'],
    ['failed to fetch', 'مفيش اتصال بالسيرفر — جرّب تاني'],
    ['networkerror', 'مفيش اتصال بالسيرفر — جرّب تاني'],
    ['invalid login credentials', 'بيانات الدخول غلط'],
    ['email not confirmed', 'الإيميل لسه مااتأكدش'],
    ['user already registered', 'الإيميل ده مسجّل قبل كده']
  ];
  function arErr(m) {
    var s = String(m || '');
    var low = s.toLowerCase();
    for (var i = 0; i < ERR_AR.length; i++) {
      var k = ERR_AR[i][0];
      if (k.slice(0, 3) === 're:') {
        try { if (new RegExp(k.slice(3)).test(low)) return ERR_AR[i][1]; } catch (e) { /* ignore */ }
      } else if (low.indexOf(k) >= 0) {
        return ERR_AR[i][1];
      }
    }
    return s;
  }
  function fail(where, e) {
    var raw = (e && (e.message || e.error_description || e.hint)) || String(e || 'خطأ');
    S.errors.push(where + ': ' + raw);
    toast(arErr(raw));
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
      if (res.error) { msg.textContent = arErr(res.error.message); return; }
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
      one('command_results', function (q) { return q.order('created_at', { ascending: false }).limit(200); }),
      one('profiles', function (q) { return q.order('created_at'); }),
      one('user_roles', function (q) { return q; }),
      one('permission_grants', function (q) { return q.order('created_at', { ascending: false }).limit(300); }),
      one('team_invites', function (q) { return q.order('created_at', { ascending: false }).limit(100); }),
      one('permissions', function (q) { return q.order('key'); }),
      one('roles', function (q) { return q.order('key'); }),
      one('publishing_requests', function (q) { return q.order('created_at', { ascending: false }).limit(100); }),
      one('publishing_approvals', function (q) { return q.order('created_at', { ascending: false }).limit(100); }),
      one('edit_plans', function (q) { return q.order('created_at', { ascending: false }).limit(60); })
    ]);
    S.projects = lists[0]; S.assets = lists[1]; S.cats = lists[2]; S.identity = lists[3];
    S.ideas = lists[4]; S.scripts = lists[5]; S.scenes = lists[6]; S.outputs = lists[7];
    S.memory = lists[8]; S.perf = lists[9]; S.events = lists[10]; S.commands = lists[11];
    S.workers = lists[12]; S.results = lists[13];
    S.profiles = lists[14]; S.userRoles = lists[15]; S.grants = lists[16];
    S.invites = lists[17]; S.perms = lists[18]; S.roles = lists[19];
    S.pubs = lists[20]; S.approvals = lists[21]; S.plans = lists[22];
    S.styles = S.styles || []; S.projStyles = S.projStyles || [];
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
    var res = await db.from(table).delete().eq('id', id).select('id');
    if (res.error) { fail('delete ' + table, res.error); return null; }
    if (!res.data || !res.data.length) { fail('delete ' + table, { message: 'الداتابيز رفضت الحذف — ناقص صلاحية delete على الجدول' }); return null; }
    return true;
  }
  function mmss1(v) {
    var x = Math.max(0, Number(v) || 0);
    var m = Math.floor(x / 60);
    var r = x - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
  }
  function planKind(k) {
    return ({ still: 'لقطة ثابتة', camera: 'حركة كاميرا', video: 'فيديو', effect: 'تأثير',
      sound: 'صوت/موسيقى', caption: 'كابشن' })[k] || (k || '—');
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

  function outOptions(pid) {
    return S.outputs.filter(function (o) { return !pid || o.project_id === pid; }).map(function (o) {
      var pr = S.projects.filter(function (x) { return x.id === o.project_id; })[0];
      return '<option value="' + esc(o.id) + '">' +
        esc((pr ? pr.title.slice(0, 20) + ' · ' : '') + (o.label || o.kind || 'مخرج')) + '</option>';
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
    var html = '<h2 class="sec">فكرة سريعة</h2><div class="card">' +
      '<label class="lbl">اكتب الفكرة واحفظها — وبس</label>' +
      '<input id="idea_seed" placeholder="فكرة في سطر" />' +
      '<div class="row" style="margin-top:10px"><button class="btn pri" data-act="addidea">احفظ الفكرة</button></div></div>';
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
        delBtn('ideas', i.id, String(i.title || i.seed || '').slice(0, 40)) +
        '</div>' + delBox('ideas', i.id) + '</div></div>';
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
  var ARSTOP = { 'في': 1, 'من': 1, 'على': 1, 'عن': 1, 'مع': 1, 'اللي': 1, 'هو': 1, 'هي': 1, 'the': 1, 'and': 1, 'for': 1, 'with': 1 };
  function tok(x) {
    return String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(function (t) { return t.length > 2 && !ARSTOP[t]; });
  }
  function activeStyle() {
    var all = S.styles || [];
    return all.filter(function (s) { return s.is_active; })[0] || all[0] || {};
  }
  async function resolveVisuals(pl) {
    var spec = activeStyle().spec || {};
    var proj = (S.projects || []).filter(function (p) { return p.id === pl.project_id; })[0] || {};
    var subj = tok((proj.subject || '') + ' ' + (proj.name || '') + ' ' + (proj.brief || '')).join(' ');
    var base = spec.muse_master_prompt || '';
    var pal = spec.palette ? Object.keys(spec.palette).map(function (k) { return k + ': ' + spec.palette[k]; }).join(' · ') : '';
    var used = 0, gen = 0;
    var lines = (pl.lines || []).map(function (l) {
      var lbl = planKind(l.kind);
      if (l.src && l.src.by === 'library' && l.src.asset_id) { used++; return l; }
      var wantVideo = /broll|cut|حرك|فيديو|متحرك/i.test(String(l.kind || '') + ' ' + String(lbl || ''));
      var toks = tok(l.anchor).concat(tok(subj));
      var best = null, bs = 0;
      (S.assets || []).forEach(function (a) {
        var hay = ' ' + tok((a.name || '') + ' ' + arr(a.tags).join(' ') + ' ' + (a.kind || '')).join(' ') + ' ';
        var sc = 0;
        toks.forEach(function (t) { if (hay.indexOf(' ' + t + ' ') >= 0) sc++; });
        if (!sc) return;
        var isVid = /video|فيديو|mov|mp4/i.test(String(a.kind || ''));
        if (wantVideo === isVid) sc += 1;
        if (sc > bs) { bs = sc; best = a; }
      });
      if (best) {
        l.src = { by: 'library', asset_id: best.id, name: best.name, url: best.drive_url || '', score: bs };
        used++;
      } else {
        l.src = { by: 'ai', status: 'prompt_ready',
          prompt: (base ? base + '\n' : '') +
            '[SCENE] ' + (l.intent || l.text || '') +
            '\n[SHOT] ' + (lbl || 'لقطة') + ', anchored on the word «' + (l.anchor || '') + '»' +
            (pal ? '\n[PALETTE] ' + pal : '') };
        gen++;
      }
      return l;
    });
    var rr = await db.from('edit_plans').update({ lines: lines }).eq('id', pl.id);
    if (rr.error) { toast('فشل: ' + arErr(rr.error.message)); return; }
    pl.lines = lines;
    var sh = planShots(pl);
    var rs = await db.from('edit_plans').update({ shots: sh }).eq('id', pl.id);
    if (!rs.error) { pl.shots = sh; }
    renderAll();
    toast('اتظبط: ' + used + ' من المكتبة · ' + gen + ' بالستايل');
  }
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
    var plan = (S.plans || []).filter(function (p) { return p.project_id === S.sel; })[0];
    html += '<h2 class="sec">خطة المونتاج <span class="mini">· ' + ((plan && plan.lines) ? plan.lines.length : 0) + ' سطر</span></h2><div class="card">';
    if (!plan) {
      html += '<div class="empty">مفيش خطة على المشروع ده لسه. بتتعمل من تبويب الصوت، وبتظهر هنا زي ما هي.</div>';
    } else {
      html += '<div class="mini" style="margin-bottom:6px">' + esc(plan.engine || '') + ' · الطول ' + Number(plan.total_s || 0).toFixed(1) + ' ث</div>';
      if (!(S.styles || []).length && !stylesState.tried) { loadStyles().then(function () { rProd(); }); }
      var rchk = rhythmCheck(plan);
      html += '<div class="chips" style="margin-bottom:6px">' +
        (rchk.missing ? '<span class="chip">الإيقاع مش متسجل في الستايل</span>' : (rchk.ok ? '<span class="chip st">الإيقاع: متوافق</span>' : '<span class="chip">الإيقاع: ' + rchk.bad.length + ' مخالفة</span>')) +
        '</div>' +
        (rchk.bad || []).map(function (b) { return '<div class="mini" style="margin:0 0 2px 0">• ' + esc(b) + '</div>'; }).join('') +
        '<div class="chips" style="margin-bottom:6px"><span class="chip' + (plan.planner === 'agent' ? ' st' : '') + '">الخطة: ' + (plan.planner === 'agent' ? 'وكيل' : 'قواعد') + '</span>' +
        '<span class="chip">' + (plan.planner === 'agent' ? 'كل سطر له عنصر ونية' : 'تقسيم آلي بالسكتات') + '</span></div>';
      var shotOf = {};
      ((plan.shots && plan.shots.length) ? plan.shots : planShots(plan)).forEach(function (sh) { shotOf[sh.lines[0]] = sh; });
      (plan.lines || []).forEach(function (l) {
        var src = '';
        if (l.src && l.src.by === 'library') {
          var au = safeUrl(l.src.url);
          src = '<span class="chip st">من المكتبة · ' + esc(l.src.name || '') + '</span>' +
            (au ? '<a class="btn sm" href="' + esc(au) + '" target="_blank" rel="noopener noreferrer">فتح ↗</a>' : '');
        } else if (l.src && l.src.by === 'ai') {
          src = '<span class="chip">بالستايل · برومبت جاهز</span>' +
            '<button class="btn sm" data-act="copypr" data-id="' + esc(plan.id) + '" data-n="' + esc(l.n) + '">انسخ البرومبت</button>';
        } else {
          src = '<span class="chip">من غير فيجوال</span>';
        }
        var shot = shotOf[l.n];
        if (shot) {
          html += '<div class="chips" style="margin-top:10px"><span class="chip st">لقطة ' + shot.n + ' · ' + Number(shot.screen).toFixed(1) + ' ث' + (shot.lines.length > 1 ? ' · ' + shot.lines.length + ' سطر' : '') + '</span>' +
            (shot.hold > 0.05 ? '<span class="chip">+ ' + Number(shot.hold).toFixed(1) + ' ث ثبات على الصورة</span>' : '') +
            (shot.accents.length ? '<span class="chip">تأثير على نفس الصورة</span>' : '') + '</div>';
        }
        html += '<div class="row" style="align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px">' +
          '<span class="chip" dir="ltr" style="unicode-bidi:isolate">' + esc(mmss1(l.start)) + ' → ' + esc(mmss1(l.end)) + '</span>' +
          '<span class="chip">' + esc(planKind(l.kind)) + '</span>' +
          '<span class="mini">«' + esc(l.anchor) + '»</span>' + src +
          '<button class="btn sm" data-act="delline" data-id="' + esc(plan.id) + '" data-n="' + esc(l.n) + '">امسح</button>' +
          '</div>' +
          (l.intent ? '<div class="mini" style="margin:2px 0 0 0">' + esc(l.intent) + '</div>' : '');
      });
      html += '<div class="row" style="margin-top:8px"><button class="btn sm" data-act="resolvevis" data-id="' + esc(plan.id) + '">جهّز الفيجوالز للسطور</button></div>';
    }
    html += '<div class="note">الخطة محفوظة على المشروع نفسه، والصوت والإنتاج بيقروا نفس السطر — مفيش نسخة تانية.</div></div>';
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
    function itemHtml(a) {
      var u = safeUrl(a.drive_url);
      return '<div class="it"><div class="body"><div class="nm" dir="ltr" style="text-align:right">' + esc(a.name) + '</div>' +
        '<div class="meta">' + esc(a.license || '') + '</div>' +
        '<div class="chips">' + arr(a.tags).slice(0, 4).map(function (t) { return '<span class="chip">#' + esc(t) + '</span>'; }).join('') + '</div></div>' +
        (u ? '<a class="btn sm" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">تنزيل ↗</a>' : '<span class="chip">بدون لينك</span>') +
        '</div>';
    }
    if (q) { box.innerHTML = list.slice(0, 200).map(itemHtml).join(''); return; }
    var groups = {}, keys = [];
    list.forEach(function (a) {
      var c = S.cats.filter(function (x) { return x.id === a.category_id; })[0];
      var k = c ? (c.label_ar || c.slug) : 'من غير مجلد';
      if (!groups[k]) { groups[k] = []; keys.push(k); }
      groups[k].push(a);
    });
    keys.sort(function (x, y) { return groups[y].length - groups[x].length; });
    box.innerHTML = keys.map(function (k) {
      return '<div class="libfold"><div class="nm" style="margin:12px 0 6px">📁 ' + esc(k) +
        ' <span class="mini">· ' + groups[k].length + ' ملف</span></div>' +
        groups[k].slice(0, 80).map(itemHtml).join('') + '</div>';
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

  /* ---------------- 9. performance — one tab, fed by the channel numbers ---------------- */
  /* الأداء والترشيحات بقوا أقسام جوه الإدارة، مش تابات في المشروع */
  function perfHTML() {
    var html = '<h2 class="sec">الأداء — أرقام القناة</h2>' +
      '<div class="mini" style="margin:0 4px 12px">الأرقام هنا جاية من تيك توك مباشرة، مش مدخلة بإيد. تحديث بيقرا الحساب من جديد.</div>' +
      '<div id="chanHost"></div>';
    var rows = S.perf.slice().sort(function (a, b) {
      return String(b.measured_at || "").localeCompare(String(a.measured_at || ""));
    });
    html += '<h2 class="sec">قراءات قديمة <span class="mini">· ' + rows.length + ' قراءة محفوظة من قبل ما الأرقام تبقى من القناة</span></h2>' +
      '<div class="card list">';
    if (!rows.length) html += '<div class="empty">مفيش قراءات قديمة</div>';
    rows.forEach(function (r) {
      var p = S.projects.filter(function (x) { return x.id === r.project_id; })[0];
      var eng = n(r.views) ? (((n(r.likes) + n(r.comments) + n(r.saves)) / n(r.views)) * 100).toFixed(1) + '%' : '—';
      html += '<div class="it"><div class="body"><div class="nm">' + esc(r.measured_at) + '</div>' +
        '<div class="chips">' + (p ? '<span class="chip">' + esc(p.title.slice(0, 26)) + '</span>' : '<span class="chip">عام</span>') + '</div>' +
        '<div class="meta">مشاهدات ' + esc(r.views || 0) + ' · لايكات ' + esc(r.likes || 0) +
        ' · تعليقات ' + esc(r.comments || 0) + ' · تفاعل ' + esc(eng) + '</div>' +
        (r.notes ? '<div class="meta">' + esc(String(r.notes).slice(0, 120)) + '</div>' : '') + '</div></div>';
    });
    html += '</div>';
    return html;
  }

  function recHTML() {
    return '<h2 class="sec">الترشيحات <span class="mini">· إيه اللي تعمله بعد كده</span></h2>' +
      '<div class="mini" style="margin:0 4px 12px">الترشيحات محسوبة من أرقام القناة نفسها، مش مكتوبة بإيد، وبتتحدث مع كل قراءة جديدة من تيك توك.</div>' +
      '<div id="recHost"></div>';
  }

  /* ---------------- 9b. visual styles ---------------- */
  var stylesState = { tried: false, missing: false };

  async function loadStyles() {
    try {
      var a = await db.from('visual_styles').select('*').eq('is_active', true).order('created_at');
      if (a.error) { stylesState.missing = true; stylesState.tried = true; return; }
      var b = await db.from('project_styles').select('*');
      S.styles = a.data || [];
      S.projStyles = (b && b.data) || [];
      stylesState.missing = false;
      stylesState.tried = true;
    } catch (e) {
      stylesState.missing = true; stylesState.tried = true;
    }
  }

  function paletteChips(spec) {
    var p = (spec && spec.palette) || {};
    return Object.keys(p).map(function (k) {
      return '<span class="chip" style="display:inline-flex;align-items:center;gap:6px">' +
        '<span style="width:11px;height:11px;border-radius:3px;background:' + esc(p[k]) + ';border:1px solid var(--line)"></span>' +
        esc(String(p[k])) + '</span>';
    }).join("");
  }

  function rhythmChips(r) {
    var out = [];
    var ss = r.shot_seconds || {};
    if (ss.min || ss.max) out.push('لقطة ' + ss.min + '-' + ss.max + ' ث');
    if (r.cut_on === 'phrase_end') out.push('القطع على نهاية الجملة');
    if (r.camera && r.camera.mode === 'alternate') out.push('كاميرا بالتبادل (متحركة/ثابتة)');
    if (r.transitions) out.push('انتقالات ' + ((r.transitions.allowed || []).length) + ' · حد ' + (r.transitions.budget_per_video || 0) + ' في الفيديو');
    if (r.pacing) out.push('إيقاع: ' + r.pacing.join(' ← '));
    if (r.one_style_per_video) out.push('ستايل واحد للفيديو');
    return out.map(function (t) { return '<span class="chip">' + esc(t) + '</span>'; }).join('');
  }
  function planShots(plan) {
    var r = (activeStyle().spec || {}).rhythm || {};
    var ss = r.shot_seconds || {};
    var mn = Number(ss.min || 2), mx = Number(ss.max || 4);
    var lines = plan.lines || [];
    var shots = [], cur = null, pending = [];
    function open(l, dur) {
      var sh = { n: shots.length + 1, start: Number(l.start), end: Number(l.end), kind: l.kind, lines: [l.n], accents: pending.slice(), speech: dur };
      pending = [];
      return sh;
    }
    lines.forEach(function (l) {
      var dur = Number(l.end) - Number(l.start);
      var accent = (l.kind === 'effect' || l.kind === 'sound');
      if (accent) {
        if (cur) { cur.end = Number(l.end); cur.accents.push(l.n); } else { pending.push(l.n); }
        return;
      }
      var fits = cur && (Number(cur.speech) + dur) <= mx;
      if (cur && Number(cur.speech) < mn && fits) {
        cur.end = Number(l.end);
        cur.lines.push(l.n);
        cur.speech = Number(cur.speech) + dur;
        return;
      }
      if (cur) shots.push(cur);
      cur = open(l, dur);
    });
    if (cur) shots.push(cur);
    shots.forEach(function (sh) {
      sh.screen = Math.max(Number(sh.speech), mn);
      sh.hold = Math.max(0, Number(sh.screen) - Number(sh.speech));
    });
    return shots;
  }
  function rhythmCheck(plan) {
    var r = (activeStyle().spec || {}).rhythm;
    var res = { ok: true, bad: [] };
    if (!r) { res.missing = true; return res; }
    var ss = r.shot_seconds || {};
    var mn = Number(ss.min || 0), mx = Number(ss.max || 999);
    var shortN = [], longN = [], camN = [], transN = 0;
    var run = 0, prev = false;
    ((plan.shots && plan.shots.length) ? plan.shots : planShots(plan)).forEach(function (sh) {
      var d = Number(sh.speech);
      if (d > mx) longN.push(sh.n + ' (سطر ' + sh.lines.join(', ') + ')');
      if (Number(sh.screen) < mn) shortN.push(sh.n);
      var cam = sh.kind === 'camera';
      run = cam ? (prev ? run + 1 : 1) : 0;
      prev = cam;
      if (cam && run > Number((r.camera || {}).moving_max_run || 1)) camN.push(sh.n);
      if (sh.kind === 'effect') transN++;
    });
    var lines = plan.lines || [];
    var budget = Number((r.transitions || {}).budget_per_video || 0);
    if (shortN.length) { res.ok = false; res.bad.push('لقطة أقصر من ' + mn + ' ث: لقطة ' + shortN.join(', ')); }
    if (longN.length) { res.ok = false; res.bad.push('كلام أطول من ' + mx + ' ث في لقطة واحدة، يتقسم عند نهاية كلمة: ' + longN.join(' · ')); }
    if (camN.length) { res.ok = false; res.bad.push('كاميرا متحركة ورا بعضها: لقطة ' + camN.join(', ')); }
    if (budget && transN > budget) { res.ok = false; res.bad.push('انتقالات ' + transN + ' والحد ' + budget); }
    var onVideo = (S.projStyles || []).filter(function (x) { return x.project_id === plan.project_id; });
    if (r.one_style_per_video && onVideo.length > 1) { res.ok = false; res.bad.push('أكتر من ستايل على نفس الفيديو: ' + onVideo.length); }
    return res;
  }
  function rStyle() {
    if (!S.sel && S.projects.length) { S.sel = S.projects[0].id; rememberSel(); }
    var html = selBar() + '<h2 class="sec">الستايل البصري</h2>';
    if (!stylesState.tried) {
      html += '<div class="card"><div class="empty">بيحمّل الستايلات…</div></div>';
      el('tab-style').innerHTML = html;
      loadStyles().then(rStyle);
      return;
    }
    if (stylesState.missing) {
      html += '<div class="card"><div class="empty">جدول الستايلات لسه مش موجود في الداتابيز. أول ما المايجريشن يشتغل هيظهر هنا.</div>' +
        '<div class="row" style="margin-top:10px"><button class="btn sm" data-act="styleload">جرّب تاني</button></div></div>';
      el('tab-style').innerHTML = html;
      return;
    }
    html += '<div class="mini" style="margin:0 4px 12px">اختار ستايل للفيديو. ينفع أكتر من ستايل على نفس الفيديو، والبرومبتات بتتنسخ من هنا.</div>';
    var onVideo = S.projStyles.filter(function (x) { return x.project_id === S.sel; });
    if (!S.styles.length) html += '<div class="card"><div class="empty">مفيش ستايلات</div></div>';
    S.styles.forEach(function (st) {
      var spec = st.spec || {};
      var picked = onVideo.some(function (x) { return x.style_id === st.id; });
      var modes = spec.modes ? Object.keys(spec.modes) : [];
      var check = (spec.checklist || []).length;
      html += '<div class="card"><div class="row" style="align-items:flex-start">' +
        '<div style="flex:1;min-width:0">' +
        '<div style="font-size:15px;font-weight:700">' + esc(st.name_ar || st.slug) + '</div>' +
        '<div class="mini">' + esc(st.name_en || '') + '</div>' +
        (st.summary_ar ? '<div class="meta" style="margin-top:6px;line-height:1.7">' + esc(st.summary_ar) + '</div>' : '') +
        (spec.rhythm ? '<div class="chips" style="margin-top:8px">' + rhythmChips(spec.rhythm) + '</div>' : '<div class="mini" style="margin-top:8px">الإيقاع مش متسجل في الستايل</div>') +
        '</div>' +
        (S.sel ? '<button class="btn sm ' + (picked ? 'ghost' : 'pri') + '" data-act="' + (picked ? 'styledrop' : 'styleuse') + '" data-id="' + esc(st.id) + '">' +
          (picked ? 'شيله من الفيديو' : 'اختاره للفيديو') + '</button>' : '') +
        '</div>' +
        '<div class="chips" style="margin-top:10px">' + paletteChips(spec) + '</div>' +
        '<div class="chips" style="margin-top:8px">' +
          modes.map(function (m) { return '<span class="chip">' + esc(m) + '</span>'; }).join("") +
          (check ? '<span class="chip">' + check + ' نقطة فحص</span>' : '') +
          ((spec.camera_presets || []).length ? '<span class="chip">' + spec.camera_presets.length + ' كاميرا</span>' : '') +
        '</div>' +
        '<div class="row" style="margin-top:10px">' +
          '<button class="btn sm" data-act="stylecopy" data-id="' + esc(st.id) + '" data-what="muse">انسخ برومبت Muse</button>' +
          '<button class="btn sm" data-act="stylecopy" data-id="' + esc(st.id) + '" data-what="flow">انسخ برومبت Flow</button>' +
        '</div></div>';
    });
    if (S.sel) {
      var names = onVideo.map(function (x) {
        var st = S.styles.filter(function (y) { return y.id === x.style_id; })[0];
        return st ? (st.name_ar || st.slug) : null;
      }).filter(Boolean);
      html += '<h2 class="sec">ستايلات الفيديو المختار <span class="mini">· ' + names.length + '</span></h2>' +
        '<div class="card">' + (names.length ? '<div class="chips">' + names.map(function (nm) { return '<span class="chip st">' + esc(nm) + '</span>'; }).join("") + '</div>' : '<div class="empty">مفيش ستايل متختار</div>') + '</div>';
    } else {
      html += '<div class="card"><div class="empty">اختار مشروع من فوق عشان تربط الستايل بفيديو</div></div>';
    }
    el('tab-style').innerHTML = html;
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


  function randHex(bytes) {
    var a = new Uint8Array(bytes); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  async function sha256Hex(str) {
    var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function uid() { return (S.session && S.session.user && S.session.user.id) || (S.profile && S.profile.user_id) || null; }
  async function rpc(fn, args) {
    var res = await db.rpc(fn, args || {});
    if (res.error) { fail('rpc ' + fn, res.error); return null; }
    // a void function returns null on success, so normalise success to true
    return (res.data === null || res.data === undefined) ? true : res.data;
  }

  /* ---------------- 11. team: members, invites, grants ---------------- */
  function roleOf(uid) {
    var r = S.userRoles.filter(function (x) { return x.user_id === uid; })[0];
    return r ? r.role_key : '';
  }
  function memberName(uid) {
    var p = S.profiles.filter(function (x) { return x.user_id === uid; })[0];
    return p ? (p.display_name || uid) : uid;
  }
  function roleOptions(sel) {
    return S.roles.filter(function (r) { return r.key !== 'owner'; }).map(function (r) {
      return '<option value="' + esc(r.key) + '"' + (r.key === sel ? ' selected' : '') + '>' + esc(r.label) + '</option>';
    }).join('');
  }
  function permOptions(sel) {
    return S.perms.map(function (p) {
      return '<option value="' + esc(p.key) + '"' + (p.key === sel ? ' selected' : '') + '>' + esc(p.label) + (p.sensitive ? ' (حساسة)' : '') + '</option>';
    }).join('');
  }
  function memberOptions(sel) {
    return S.profiles.filter(function (p) { return p.role !== 'owner'; }).map(function (p) {
      return '<option value="' + esc(p.user_id) + '"' + (p.user_id === sel ? ' selected' : '') + '>' + esc(p.display_name || p.user_id) + '</option>';
    }).join('');
  }
  function rTeam() {
    var html = '<h2 class="sec">الأعضاء <span class="mini">· ' + S.profiles.length + '</span></h2><div class="card list">';
    if (!S.profiles.length) html += '<div class="empty">مفيش أعضاء غيرك</div>';
    S.profiles.forEach(function (p) {
      var rk = roleOf(p.user_id) || p.role;
      html += '<div class="it"><div class="body"><div class="nm">' + esc(p.display_name || p.user_id) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(rk) + '</span></div></div>' +
        (rk === 'owner' ? '<div class="meta">المالك</div>' :
          '<div class="row"><select data-act="setrole" data-id="' + esc(p.user_id) + '">' + roleOptions(rk) + '</select></div>') +
        '</div>';
    });
    html += '</div>';

    html += '<h2 class="sec">دعوة عضو</h2><div class="card">' +
      '<div class="grid2"><div><label class="lbl">إيميل العضو</label><input id="inv_email" placeholder="name@example.com"></div>' +
      '<div><label class="lbl">الدور</label><select id="inv_role">' + roleOptions('member') + '</select></div></div>' +
      '<div class="grid2"><div><label class="lbl">صلاحية اللينك (أيام)</label><input id="inv_days" type="number" value="7" min="1" max="60"></div>' +
      '<div><label class="lbl">ملاحظة</label><input id="inv_note" placeholder="اختياري"></div></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn pri" data-act="invite">اعمل لينك دعوة</button></div>' +
      (S.inviteLink ? '<div class="note">لينك الدعوة (بيظهر مرة واحدة، انسخه وابعته):<br><code>' + esc(S.inviteLink) + '</code></div>' : '') +
      '<div class="note">اللينك بيشتغل مرة واحدة، وبينتهي في التاريخ اللي فوق. تقدر تلغيه من الجدول تحت.</div></div>';

    html += '<h2 class="sec">الدعوات <span class="mini">· ' + S.invites.length + '</span></h2><div class="card list">';
    if (!S.invites.length) html += '<div class="empty">مفيش دعوات</div>';
    S.invites.slice(0, 30).forEach(function (v) {
      var state = v.accepted_at ? ('اتقبلت · ' + when(v.accepted_at)) : ('مفتوحة · تنتهي ' + when(v.expires_at));
      html += '<div class="it"><div class="body"><div class="nm">' + esc(v.email) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(v.role_key) + '</span><span class="chip">' + esc(state) + '</span></div></div>' +
        '<div class="row"><button class="btn" data-act="revinvite" data-id="' + esc(v.id) + '">إلغاء</button></div></div>';
    });
    html += '</div>';

    html += '<h2 class="sec">الصلاحيات <span class="mini">· ' + S.grants.filter(function (g) { return !g.revoked_at; }).length + ' سارية</span></h2><div class="card">' +
      '<div class="grid2"><div><label class="lbl">العضو</label><select id="gr_user">' + memberOptions() + '</select></div>' +
      '<div><label class="lbl">الصلاحية</label><select id="gr_perm">' + permOptions() + '</select></div></div>' +
      '<div class="grid2"><div><label class="lbl">المشروع</label><select id="gr_proj"><option value="">كل المشاريع</option>' + projOptions() + '</select></div>' +
      '<div><label class="lbl">تنتهي بعد (أيام، فاضي = بدون نهاية)</label><input id="gr_days" type="number" min="1" max="365" placeholder=""></div></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn pri" data-act="grantperm">امنح الصلاحية</button></div>' +
      '<div class="note">الصلاحية الحساسة للمالك بس. الصلاحية على مشروع واحد بتخلي العضو يشوف المشروع ده بس.</div></div>';

    html += '<div class="card list">';
    var live = S.grants.filter(function (g) { return !g.revoked_at; });
    if (!live.length) html += '<div class="empty">مفيش صلاحيات سارية</div>';
    live.slice(0, 50).forEach(function (g) {
      var pr = S.projects.filter(function (x) { return x.id === g.project_id; })[0];
      var exp = g.expires_at ? ('تنتهي ' + when(g.expires_at)) : 'بدون نهاية';
      html += '<div class="it"><div class="body"><div class="nm">' + esc(memberName(g.user_id)) + ' · ' + esc(g.permission_key) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(pr ? pr.title.slice(0, 40) : 'كل المشاريع') + '</span><span class="chip">' + esc(exp) + '</span></div></div>' +
        '<div class="row"><button class="btn' + (S.confirmGrant === g.id ? ' pri' : '') + '" data-act="revokeperm" data-id="' + esc(g.id) + '">' + (S.confirmGrant === g.id ? 'تأكيد السحب' : 'اسحب') + '</button></div></div>';
    });
    html += '</div>';
    el('tab-team').innerHTML = html;
  }

  /* ---------------- 12. review: publishing requests + audit ---------------- */
  function rReview() {
    var html = '<h2 class="sec">طلب نشر جديد</h2><div class="card">' +
      '<div class="grid2"><div><label class="lbl">المشروع</label><select id="pb_proj" data-act="pbproj">' + projOptions() + '</select></div>' +
      '<div><label class="lbl">المخرج (اختياري)</label><select id="pb_out"><option value="">بدون مخرج</option>' + outOptions() + '</select></div></div>' +
      '<div class="grid2"><div><label class="lbl">طريقة النشر</label><select id="pb_mode"><option value="upload">رفع للمراجعة (upload)</option><option value="direct">نشر مباشر (direct)</option></select></div></div>' +
      '<div><label class="lbl">الكابشن</label><input id="pb_caption" placeholder="نص البوست"></div>' +
      '<div class="row" style="margin-top:12px"><button class="btn pri" data-act="newpub">اعمل طلب نشر</button></div>' +
      '<div class="note">الطلب بيتعمل draft على المشروع المختار. بعد كده تبعته للمراجعة وتوافق أو ترفض من نفس الشاشة.</div></div>';
    html += '<h2 class="sec">طلبات النشر <span class="mini">· ' + S.pubs.length + '</span></h2><div class="card list">';
    if (!S.pubs.length) html += '<div class="empty">مفيش طلبات نشر</div>';
    S.pubs.slice(0, 40).forEach(function (v) {
      var pr = S.projects.filter(function (x) { return x.id === v.project_id; })[0];
      var acts = '';
      if (v.status === 'draft' || v.status === 'rejected') {
        acts += '<button class="btn" data-act="submitpub" data-id="' + esc(v.id) + '">ابعت للمراجعة</button>';
      }
      if (v.status === 'in_review') {
        acts += '<input id="pb_note_' + esc(v.id) + '" placeholder="ملاحظة (اختياري)" style="max-width:170px">' +
                '<button class="btn pri" data-act="decidepub" data-id="' + esc(v.id) + '" data-dec="approved">موافقة</button>' +
                '<button class="btn" data-act="decidepub" data-id="' + esc(v.id) + '" data-dec="rejected">رفض</button>';
      }
      html += '<div class="it"><div class="body"><div class="nm">' + esc(pr ? pr.title.slice(0, 50) : 'مشروع محذوف') + '</div>' +
        '<div class="meta">' + esc(String(v.caption || '').slice(0, 90)) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(v.status) + '</span><span class="chip">' + esc(v.publish_mode) + '</span>' +
        '<span class="chip">' + esc(when(v.created_at)) + '</span></div>' +
        (function () {
          var ou = S.outputs.filter(function (x) { return x.id === v.production_output_id; })[0];
          return ou ? '<div class="meta">المخرج: ' + esc(ou.label || ou.kind || 'مخرج') + '</div>' : '';
        })() +
        (v.review_note ? '<div class="meta">ملاحظة: ' + esc(v.review_note) + '</div>' : '') +
        '</div><div class="row">' + acts + '</div></div>';
    });
    html += '</div>';

    html += '<h2 class="sec">سجل التغييرات <span class="mini">· ' + S.audit.length + '</span></h2>' +
      '<div class="card"><div class="row"><button class="btn" data-act="loadaudit">حدّث السجل</button></div>' +
      '<div class="note">السجل للقراءة بس — مفيش حذف ولا تعديل عليه.</div></div><div class="card list">';
    if (!S.audit.length) html += '<div class="empty">اضغط «حدّث السجل»</div>';
    S.audit.slice(0, 80).forEach(function (a) {
      html += '<div class="it"><div class="body"><div class="nm">' + esc(a.action) + ' · ' + esc(a.result) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(a.target_table || '') + '</span><span class="chip">' + esc(when(a.at)) + '</span></div>' +
        '</div></div>';
    });
    html += '</div>';
    el('tab-review').innerHTML = html;
  }

  /* ---------------- 5. management: delete, edit, move ---------------- */
  var DEL = null;    /* { table, id } — حاجة مستنية تأكيد الحذف */
  var EDIT = null;   /* { table, id } — نسخة سكربت مفتوحة للتعديل */
  var MSEG = 'manage'; /* إدارة | أداء | ترشيحات — القسم المفتوح جوه تاب الإدارة */

  function delBtn(table, id, label) {
    return '<button class="btn sm ghost" data-act="mdelask" data-table="' + esc(table) + '" data-id="' + esc(id) +
      '" data-label="' + esc(label || '') + '">احذف</button>';
  }
  function delBox(table, id) {
    if (!(DEL && DEL.table === table && DEL.id === id)) return '';
    return '<div class="row" style="margin-top:8px;border-color:#c2410c">' +
      '<span class="mini">متأكد؟ الحذف نهائي وبيمسح الصف من الداتابيز</span>' +
      '<button class="btn sm pri" data-act="mdelok">أيوه، امسح</button>' +
      '<button class="btn sm ghost" data-act="mdelno">إلغاء</button></div>';
  }

  function rManage() {
    var p = S.projects.filter(function (x) { return x.id === S.sel; })[0] || null;
    var html = '<h2 class="sec">الإدارة</h2><div class="card">' +
      '<label class="lbl">المشروع</label><select data-act="selproj"><option value="">بدون</option>' + projOptions() + '</select>';
    if (p) {
      html += '<div class="chips" style="margin-top:10px">' + ['backlog', 'prep', 'prod', 'pub'].map(function (k) {
        return '<span class="chip' + ((p.stage || 'backlog') === k ? ' st' : '') + '" data-act="mstage" data-id="' + esc(p.id) + '" data-stage="' + k + '">' + esc(stageName(k)) + '</span>';
      }).join('') + '</div><div class="mini" style="margin-top:6px">دوس على المرحلة تنقل المشروع · ' + esc(p.title || '') + '</div>' +
        '<div class="row" style="margin-top:10px"><button class="btn" data-act="delproj" data-id="' + esc(p.id) + '">احذف المشروع كله</button></div>';
    }
    html += '</div>';

    var vers = p ? S.scripts.filter(function (v) { return v.project_id === p.id; }).sort(function (x, y) { return n(y.version) - n(x.version); }) : [];
    html += '<h2 class="sec">نسخ السكربت <span class="mini">· ' + vers.length + '</span></h2><div class="card list">';
    if (!p) html += '<div class="empty">اختار مشروع فوق</div>';
    else if (!vers.length) html += '<div class="empty">مفيش نسخ على المشروع ده</div>';
    vers.forEach(function (v) {
      var ed = EDIT && EDIT.table === 'script_versions' && EDIT.id === v.id;
      html += '<div class="it"><div class="body"><div class="nm">نسخة ' + esc(String(v.version)) + '</div>';
      if (ed) {
        html += '<label class="lbl">الهوك</label><textarea id="mv_hook_' + esc(v.id) + '" rows="2">' + esc(v.hook || '') + '</textarea>' +
          '<label class="lbl">جسم السكربت</label><textarea id="mv_body_' + esc(v.id) + '" rows="6">' + esc(v.body || '') + '</textarea>' +
          '<label class="lbl">القفلة / CTA</label><textarea id="mv_cta_' + esc(v.id) + '" rows="2">' + esc(v.cta || '') + '</textarea>' +
          '<div class="row" style="margin-top:8px"><button class="btn sm pri" data-act="mvsave" data-id="' + esc(v.id) + '">احفظ التعديل</button>' +
          '<button class="btn sm ghost" data-act="mvcancel">إلغاء</button></div>';
      } else {
        html += '<div class="meta">' + esc(String(v.body || '').slice(0, 180)) + '</div>' +
          '<div class="chips"><span class="chip">' + esc(when(v.created_at)) + '</span><span class="chip">' + String(v.body || '').length + ' حرف</span></div>' +
          '<div class="row" style="margin-top:6px"><button class="btn sm" data-act="mvedit" data-id="' + esc(v.id) + '">عدّل النسخة</button>' +
          delBtn('script_versions', v.id, 'نسخة ' + v.version) + '</div>' + delBox('script_versions', v.id);
      }
      html += '</div></div>';
    });
    html += '</div>';

    html += '<h2 class="sec">الأفكار <span class="mini">· ' + S.ideas.length + '</span></h2><div class="card list">';
    if (!S.ideas.length) html += '<div class="empty">مفيش أفكار</div>';
    S.ideas.slice(0, 60).forEach(function (i) {
      html += '<div class="it"><div class="body"><div class="nm">' + esc(i.title || i.seed) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(when(i.created_at)) + '</span></div>' +
        '<div class="row" style="margin-top:6px">' + delBtn('ideas', i.id, String(i.title || i.seed || '').slice(0, 40)) + '</div>' +
        delBox('ideas', i.id) + '</div></div>';
    });
    html += '</div>';

    var scenes = p ? S.scenes.filter(function (s) { return s.project_id === p.id; }).sort(function (x, y) { return n(x.ord) - n(y.ord); }) : [];
    html += '<h2 class="sec">المشاهد <span class="mini">· ' + scenes.length + '</span></h2><div class="card list">';
    if (!scenes.length) html += '<div class="empty">مفيش مشاهد</div>';
    scenes.forEach(function (s) {
      html += '<div class="it"><div class="body"><div class="nm">' + esc(s.title || ('مشهد ' + s.ord)) + '</div>' +
        '<div class="row" style="margin-top:6px">' + delBtn('scenes', s.id, s.title || ('مشهد ' + s.ord)) + '</div>' +
        delBox('scenes', s.id) + '</div></div>';
    });
    html += '</div>';

    var outs = p ? S.outputs.filter(function (o) { return o.project_id === p.id; }) : [];
    html += '<h2 class="sec">الصور والمخرجات <span class="mini">· ' + outs.length + '</span></h2><div class="card list">';
    if (!outs.length) html += '<div class="empty">مفيش مخرجات على المشروع ده</div>';
    outs.forEach(function (o) {
      html += '<div class="it"><div class="body"><div class="nm">' + esc(o.label || o.kind || 'ملف') + '</div>' +
        '<div class="chips"><span class="chip">' + esc(o.kind || '') + '</span></div>' +
        '<div class="row" style="margin-top:6px">' + delBtn('production_outputs', o.id, o.label || o.kind) + '</div>' +
        delBox('production_outputs', o.id) + '</div></div>';
    });
    html += '</div>';

    html += '<h2 class="sec">صور المكتبة <span class="mini">· ' + S.assets.length + '</span></h2><div class="card list">';
    if (!S.assets.length) html += '<div class="empty">مفيش صور في المكتبة</div>';
    S.assets.slice(0, 40).forEach(function (a2) {
      html += '<div class="it"><div class="body"><div class="nm">' + esc(a2.name || 'ملف') + '</div>' +
        '<div class="row" style="margin-top:6px">' + delBtn('assets', a2.id, a2.name || 'ملف') + '</div>' +
        delBox('assets', a2.id) + '</div></div>';
    });
    html += '</div>';

    var seg = '<div class="chips" style="margin:0 4px 12px">' +
      [['manage', 'الإدارة'], ['perf', 'الأداء'], ['recs', 'الترشيحات']].map(function (x) {
        return '<span class="chip' + (MSEG === x[0] ? ' st' : '') + '" data-act="mseg" data-seg="' + x[0] + '">' + esc(x[1]) + '</span>';
      }).join('') + '</div>';
    el('tab-manage').innerHTML = seg + (MSEG === 'perf' ? perfHTML() : MSEG === 'recs' ? recHTML() : html);
    if (MSEG === 'perf' && window.ChannelNumbers && window.ChannelNumbers.mount) window.ChannelNumbers.mount('chanHost');
    if (MSEG === 'recs' && window.ChannelNumbers && window.ChannelNumbers.recs) window.ChannelNumbers.recs('recHost');
  }

  var RENDER = { dash: rDash, pipe: rPipe, ideas: rIdeas, scripts: rScripts, board: rBoard,
    prod: rProd, lib: rLib, memory: rMemory, style: rStyle, arch: rArch,
    team: rTeam, review: rReview, manage: rManage };

  function syncSelBars() {
    Array.prototype.forEach.call(document.querySelectorAll('select[data-act="selproj"]'), function (s) {
      if ((s.value || '') !== (S.sel || '')) s.value = S.sel || '';
    });
  }

  function journey() {
    var box = el('journey'); if (!box) return;
    /* الشريط ده بتاع المشروع بس — مش يفضل معلق فوق كل صفحة */
    if (S.tab !== 'proj') { box.innerHTML = ''; return; }
    var pid = S.sel;
    var takes = (S.takes || []).filter(function (t) { return t.project_id === pid; });
    var plans = (S.plans || []).filter(function (p) { return p.project_id === pid; })
      .sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
    var plan = plans[0];
    var lines = (plan && plan.lines) || [];
    var ready = lines.filter(function (l) { return l.src && l.src.by; }).length;
    var outs = (S.outputs || []).filter(function (o) { return o.project_id === pid; });
    var st = [
      { k: 'صوت', n: takes.length ? takes.length + ' تيك' : 'ناقص', ok: takes.length > 0, tab: 'voice' },
      { k: 'خطة', n: lines.length ? lines.length + ' سطر' : 'ناقصة', ok: lines.length > 0, tab: 'proj' },
      { k: 'فيجوالز', n: ready ? ready + '/' + lines.length : 'لسه', ok: lines.length > 0 && ready === lines.length, tab: 'proj' },
      { k: 'تركيب', n: 'لسه', ok: false, tab: 'proj' },
      { k: 'تسليم', n: outs.length ? outs.length + ' مخرج' : 'لسه', ok: outs.length > 0, tab: 'proj' }
    ];
    var next = st.filter(function (x) { return !x.ok; })[0];
    box.innerHTML = '<div class="card" style="padding:8px 10px;margin-bottom:8px"><div class="chips" style="margin:0">' +
      st.map(function (x) { return '<span class="chip' + (x.ok ? ' st' : '') + '" data-act="jump" data-jt="' + esc(x.tab) + '">' + esc(x.k) + ' · ' + esc(x.n) + '</span>'; }).join('') +
      '</div><div class="mini" style="margin-top:6px">' + (next ? ('الخطوة الجاية: ' + esc(next.k)) : 'كله تمام') + '</div></div>';
  }
  function renderAll() {
    journey();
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
  var pingGuard = false;
  document.addEventListener('studio:reload', function () {
    if (pingGuard) return;
    pingGuard = true;
    loadAll().catch(function () {}).then(function () { pingGuard = false; });
  });
  function pingModules() { document.dispatchEvent(new CustomEvent('studio:reload')); }

  async function act(a, t) {
    var id = t.getAttribute('data-id');
    if (a === 'reload') { await loadAll(); return; }
    if (a === 'check') {
      var t0 = Date.now();
      var r = await db.from('projects').select('id', { count: 'exact', head: true });
      toast(r.error ? ('فشل: ' + arErr(r.error.message)) : ('الاتصال شغال · ' + (Date.now() - t0) + 'ms'));
      return;
    }
    if (a === 'selproj') { S.sel = t.value || null; rememberSel(); renderAll(); return; }
    if (a === 'mseg') { MSEG = t.getAttribute('data-seg') || 'manage'; rManage(); return; }
    if (a === 'jump') {
      var jt = t.getAttribute('data-jt');
      var jb = document.querySelector('nav.tabs button[data-tab="' + jt + '"]');
      if (jb) jb.click();
      return;
    }
    if (a === 'resolvevis') {
      var rp = (S.plans || []).filter(function (x) { return x.id === id; })[0];
      if (rp) await resolveVisuals(rp);
      return;
    }
    if (a === 'copypr') {
      var cp = (S.plans || []).filter(function (x) { return x.id === id; })[0];
      var cn = Number(t.getAttribute('data-n'));
      var cl = cp && (cp.lines || []).filter(function (l) { return Number(l.n) === cn; })[0];
      if (!cl || !cl.src || !cl.src.prompt) return;
      try { await navigator.clipboard.writeText(cl.src.prompt); toast('البرومبت اتنسخ'); }
      catch (e) { toast('انسخه من هنا: ' + cl.src.prompt); }
      return;
    }
    if (a === 'delline') {
      var pl = (S.plans || []).filter(function (x) { return x.id === id; })[0];
      if (!pl) return;
      var nn = Number(t.getAttribute('data-n'));
      var left = (pl.lines || []).filter(function (l) { return Number(l.n) !== nn; });
      var rr = await db.from('edit_plans').update({ lines: left }).eq('id', id);
      if (rr.error) { toast('فشل: ' + arErr(rr.error.message)); return; }
      pl.lines = left;
      rProd();
      toast('اتمسح السطر ' + nn + ' · الباقي ' + left.length + ' سطر');
      return;
    }
    if (a === 'styleload') { stylesState.tried = false; stylesState.missing = false; await loadStyles(); rStyle(); return; }
    if (a === 'styleuse') {
      if (!S.sel) { toast('اختار مشروع الأول'); return; }
      var ins = await db.from('project_styles').insert({ project_id: S.sel, style_id: id, position: S.projStyles.filter(function (x) { return x.project_id === S.sel; }).length });
      if (ins.error) { toast('فشل: ' + arErr(ins.error.message)); return; }
      await loadStyles(); rStyle(); return;
    }
    if (a === 'styledrop') {
      var del = await db.from('project_styles').delete().eq('project_id', S.sel).eq('style_id', id);
      if (del.error) { toast('فشل: ' + arErr(del.error.message)); return; }
      await loadStyles(); rStyle(); return;
    }
    if (a === 'stylecopy') {
      var st = S.styles.filter(function (x) { return x.id === id; })[0];
      var spec = (st && st.spec) || {};
      var txt = t.getAttribute('data-what') === 'flow' ? spec.flow_master_prompt : spec.muse_master_prompt;
      if (!txt) { toast('مفيش برومبت'); return; }
      try { await navigator.clipboard.writeText(txt); toast('اتنسخ'); }
      catch (e) { toast('المتصفح منع النسخ، افتح الستايل وانسخه بإيدك'); }
      return;
    }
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
        angle: (el('idea_angle') ? (el('idea_angle').value || '').trim() : '') || null,
        project_id: (el('idea_proj') ? el('idea_proj').value : '') || null, status: 'ready', method: 'bridge'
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
    if (a === 'invite') {
      var em = (el('inv_email').value || '').trim().toLowerCase();
      if (em.indexOf('@') < 1) { toast('اكتب إيميل صح'); return; }
      var days = parseInt(el('inv_days').value || '7', 10);
      if (!(days > 0)) days = 7;
      var raw = randHex(24);
      var hash = await sha256Hex(raw);
      var exp = new Date(Date.now() + days * 86400000).toISOString();
      var irow = await insert('team_invites', {
        email: em, role_key: el('inv_role').value, token_hash: hash,
        invited_by: uid(), expires_at: exp
      });
      if (!irow) return;
      S.inviteLink = location.origin + location.pathname + '?invite=' + raw;
      await loadAll();
      toast('اتعمل لينك دعوة لـ ' + em);
      return;
    }
    if (a === 'revinvite') {
      if (!confirm('تلغي الدعوة دي؟ اللينك هيبطل شغال.')) return;
      if (await remove('team_invites', id)) { await loadAll(); toast('الدعوة اتلغت'); }
      return;
    }
    if (a === 'grantperm') {
      var gu = el('gr_user').value || '';
      if (!gu) { toast('اختار عضو الأول'); return; }
      var gd = parseInt(el('gr_days').value || '0', 10);
      var gexp = gd > 0 ? new Date(Date.now() + gd * 86400000).toISOString() : null;
      var out = await rpc('grant_permission', {
        p_user: gu, p_permission: el('gr_perm').value,
        p_project: el('gr_proj').value || null, p_expires: gexp,
        p_reason: 'من شاشة الفريق'
      });
      if (out) { await loadAll(); toast('الصلاحية اتمنحت · ' + memberName(gu)); }
      return;
    }
    if (a === 'revokeperm') {
      if (S.confirmGrant !== id) {
        S.confirmGrant = id; rTeam();
        toast('اضغط «تأكيد السحب» تاني عشان تتم');
        return;
      }
      S.confirmGrant = null;
      var rv = await rpc('revoke_permission', { p_grant: id });
      if (rv) { await loadAll(); toast('الصلاحية اتسحبت'); }
      return;
    }
    if (a === 'setrole') {
      var su = t.getAttribute('data-id');
      var okr = await rpc('set_member_role', { p_user: su, p_role: t.value });
      if (okr !== null) { await loadAll(); toast('الدور اتغير لـ ' + memberName(su)); }
      return;
    }
    if (a === 'pbproj') {
      var po = el('pb_out');
      if (po) {
        var keep = po.value;
        po.innerHTML = '<option value="">بدون مخرج</option>' + outOptions(t.value);
        if (Array.prototype.some.call(po.options, function (o) { return o.value === keep; })) po.value = keep;
      }
      return;
    }
    if (a === 'newpub') {
      var np = el('pb_proj').value || '';
      if (!np) { toast('اختار مشروع الأول'); return; }
      var npc = (el('pb_caption').value || '').trim();
      var npo = await rpc('create_publishing_request', {
        p_project: np, p_caption: npc, p_mode: el('pb_mode').value,
        p_output: (el('pb_out') && el('pb_out').value) || null
      });
      if (npo) { el('pb_caption').value = ''; await loadAll(); toast('الطلب اتعمل · ' + (npo.status || 'draft')); }
      return;
    }
    if (a === 'submitpub') {
      var sp = await rpc('submit_publishing_request', { p_request: id });
      if (sp) { await loadAll(); toast('الطلب اتبعت للمراجعة'); }
      return;
    }
    if (a === 'decidepub') {
      var dec = t.getAttribute('data-dec');
      var nEl = el('pb_note_' + id);
      var note = nEl && nEl.value.trim() ? nEl.value.trim() : null;
      var dp = await rpc('approve_publishing_request', { p_request: id, p_decision: dec, p_note: note });
      if (dp) { await loadAll(); toast(dec === 'approved' ? 'تمت الموافقة' : 'تم الرفض'); }
      return;
    }
    if (a === 'loadaudit') {
      var rows = await rpc('audit_list', { p_limit: 200 });
      if (rows) { S.audit = Array.isArray(rows) ? rows : []; rReview(); toast('السجل اتحدّث · ' + S.audit.length + ' سطر'); }
      return;
    }
    if (a === 'mdelask') {
      DEL = { table: t.getAttribute('data-table'), id: id };
      renderAll();
      return;
    }
    if (a === 'mdelno') { DEL = null; renderAll(); return; }
    if (a === 'mdelok') {
      if (!DEL) return;
      var gone = await remove(DEL.table, DEL.id);
      if (gone) {
        if (DEL.table === 'projects' && S.sel === DEL.id) { S.sel = null; forgetSel(); }
        DEL = null; await loadAll(); pingModules(); toast('اتمسح من الداتابيز');
      }
      return;
    }
    if (a === 'mvedit') { EDIT = { table: 'script_versions', id: id }; renderAll(); return; }
    if (a === 'mvcancel') { EDIT = null; renderAll(); return; }
    if (a === 'mvsave') {
      var gh = el('mv_hook_' + id) ? el('mv_hook_' + id).value : '';
      var gb = el('mv_body_' + id) ? el('mv_body_' + id).value : '';
      var gc = el('mv_cta_' + id) ? el('mv_cta_' + id).value : '';
      var sv = S.scripts.filter(function (x) { return x.id === id; })[0];
      if (await update('script_versions', id, { hook: gh, body: gb, cta: gc })) {
        if (sv && sv.project_id === S.sel) await update('projects', sv.project_id, { script_hook: gh, script_body: gb, script_cta: gc });
        EDIT = null; await loadAll(); pingModules(); toast('النسخة اتعدلت');
      }
      return;
    }
    if (a === 'mstage') {
      if (await update('projects', id, { stage: t.getAttribute('data-stage') })) { await loadAll(); pingModules(); toast('المرحلة اتغيرت'); }
      return;
    }
    if (a === 'delproj') {
      if (!confirm('حذف المشروع؟ كل النسخ والمشاهد والمخرجات هتتمسح معاه.')) return;
      if (await remove('projects', id)) { if (S.sel === id) S.sel = null; await loadAll(); pingModules(); toast('اتمسح'); }
      return;
    }
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!t) return;
    var a = t.getAttribute('data-act');
    if (t.tagName === 'SELECT') return;
    e.preventDefault();
    act(a, t).catch(function (err) { toast(arErr((err && err.message) || 'خطأ')); });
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
    if (VISIBLE_TABS.indexOf(tab.getAttribute('data-tab')) < 0) return;
    S.tab = tab.getAttribute('data-tab');
    Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) { b.classList.remove('on'); });
    tab.classList.add('on');
    Array.prototype.forEach.call(document.querySelectorAll('main section'), function (s) { s.classList.remove('on'); });
    var sec = el('tab-' + S.tab); if (sec) sec.classList.add('on');
    journey();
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
