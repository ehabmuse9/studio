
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
 sel: null, loadedAt: null, errors: [], counts: {}, tab: 'dash'
 };

 /* الواجهة الظاهرة: اللي هو طلبه بس — تيك توك (كارت بره التابات)، الصوت والتفريغ،
    الأفكار، قسم لكل مشروع، والقراءات والتحليل. الباقي متخفي من غير مسح:
    رجّع الـid هنا وفي VISIBLE في index.html ويرجع زي ما كان. */
 var VISIBLE_TABS = ['ideas', 'proj', 'arch', 'voice', 'perf'];

 /* ---------------- helpers ---------------- */
 function el(id) { return document.getElementById(id); }
 function esc(v) {
 return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
 return { '&': '&', '<': '<', '>': '>', '"': '"', "'": ''' }[c];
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
 one('commands', function (q) { return q.order('created_at', { ascending: false }).limit(150); })
 ]);
 S.projects = lists[0]; S.assets = lists[1]; S.cats = lists[2]; S.identity = lists[3];
 S.ideas = lists[4]; S.scripts = lists[5]; S.scenes = lists[6]; S.outputs = lists[7];
 S.memory = lists[8]; S.perf = lists[9]; S.events = lists[10]; S.commands = lists[11];
 S.loadedAt = new Date();
 var bad = S.errors.length;
 setDot(bad === 0);
 if (!S.sel && S.projects.length) S.sel = S.projects[0].id;
 if (S.sel && !S.projects.some(function (p) { return p.id === S.sel; })) {
 S.sel = S.projects.length ? S.projects[0].id : null;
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
 async function queueCommand(kind, projectId, label, payload) {
 var row = await insert('commands', {
 kind: kind,
 project_id: projectId || null,
 label: label || kind,
 payload: payload || {},
 status: 'queued'
 });
 if (row) toast('اتسجل في الطابور. مفيش worker شغّال، فمش هيتنفّذ لوحده.');
 return row;
 }

 /* ---------------- shared render bits ---------------- */
 function projOptions() {
 return S.projects.map(function (p) {
 return ' ' +
 esc((p.title || 'بدون عنوان').slice(0, 60)) + ' ';
 }).join('');
 }
 function selBar() {
 if (!S.projects.length) return ' مفيش مشاريع. اعمل مشروع من خط الإنتاج. ';
 return ' المشروع ' +
 ' ' + projOptions() + ' ';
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
 var html = ' الحالة ' +
 ' ' +
 ' ' + (S.errors.length ? 'في ' + S.errors.length + ' استعلام فشل' : 'متصل بـ Supabase وقارئ البيانات منها') + ' ' +
 ' الحساب: ' + esc(S.email || '—') + ' · الدور: ' + esc(S.profile ? S.profile.role : '—') + ' ' +
 ' آخر تحميل: ' + esc(S.loadedAt ? S.loadedAt.toLocaleTimeString('ar-EG') : '—') + ' ' +
 ' المصدر: ' + esc(SB_URL.replace('https://', '')) + ' ' +
 (S.errors.length ? ' ' + esc(S.errors.slice(0, 4).join(' | ')) + ' ' : '') +
 ' تحديث من الداتابيز ' +
 ' فحص الاتصال ' +
 ' ';
 html += ' الأرقام ' + rows.map(function (r) {
 return ' ' + esc(r[0]) + ' ' + esc(r[1]) + ' ';
 }).join('') + ' ';
 html += ' المراحل ' + Object.keys(byStage).map(function (k) {
 return ' ' + esc(stageName(k)) + ' ' + byStage[k] + ' ';
 }).join('') + ' ';
 html += ' آخر حركة على المشاريع ' +
 (S.events.length ? S.events.slice(0, 8).map(function (e) {
 var p = S.projects.filter(function (x) { return x.id === e.project_id; })[0];
 var what = e.event === 'stage'
 ? ('انتقل من ' + stageName(e.from_stage) + ' لـ ' + stageName(e.to_stage))
 : (e.event === 'created' ? 'اتعمل في ' + stageName(e.to_stage) : e.event);
 return ' ' + esc((p && p.title) || 'مشروع') + ' ' +
 ' ' + esc(what) + ' · ' + esc(when(e.at)) + ' ';
 }).join('') : ' مفيش حركة مسجّلة لسه ') + ' ';
 html += ' آخر الأوامر ' +
 (S.commands.length ? S.commands.slice(0, 6).map(function (c) {
 return ' ' + esc(kindName(c.kind)) + ' ' +
 ' ' + esc(c.label || '') + ' · ' + esc(when(c.created_at)) + ' ' +
 ' ' + esc(statusName(c.status)) + ' ';
 }).join('') : ' الطابور فاضي ') + ' ';
 el('tab-dash').innerHTML = html;
 }

 /* ---------------- 2. pipeline ---------------- */
 function rPipe() {
 var html = ' مشروع جديد ' +
 ' العنوان ' +
 ' بذرة الفكرة ' +
 ' نافذة التنفيذ أيام الشغل · موبايل فقط أيام الإجازة · لابتوب ' +
 ' احفظ المشروع ' +
 ' الحفظ بيروح على جدول projects في Supabase على طول. ';
 ['backlog', 'prep', 'prod', 'pub'].forEach(function (st) {
 var items = S.projects.filter(function (p) { return (p.stage || 'backlog') === st; });
 html += ' ' + esc(stageName(st)) + ' · ' + items.length + ' ';
 if (!items.length) html += ' فاضي ';
 items.forEach(function (p) {
 html += ' ' + esc(p.title || 'بدون عنوان') + ' ' +
 (p.seed ? ' ' + esc(String(p.seed).slice(0, 120)) + ' ' : '') +
 ' ' + arr(p.tags).slice(0, 4).map(function (t) { return ' #' + esc(t) + ' '; }).join('') +
 ' ' + esc(when(p.updated_at || p.created_at)) + ' ' +
 ' ' +
 ['backlog', 'prep', 'prod', 'pub'].filter(function (k) { return k !== (p.stage || 'backlog'); }).map(function (k) {
 return ' ' + esc(stageName(k)) + ' ';
 }).join('') + ' ';
 });
 html += ' ';
 });
 el('tab-pipe').innerHTML = html;
 }

 /* ---------------- 3. ideas ---------------- */
 function rIdeas() {
 var html = ' محرك الأفكار بمنهج الكوبري ' +
 ' بذرة الفكرة: كلمة، موقف، أو غلطة حقيقية ' +
 ' ' +
 ' الزاوية / الكوبري ' +
 ' مشروع مرتبط (اختياري) بدون ' + projOptions() + ' ' +
 ' احفظ الفكرة ' +
 ' اطلب توليد من الطابور ' +
 ' الحفظ بيتم في جدول ideas. زر الطابور بيسجل أمر للـworker — ومفيش worker شغّال دلوقتي. ';
 html += ' الأفكار · ' + S.ideas.length + ' ';
 if (!S.ideas.length) html += ' مفيش أفكار محفوظة لسه ';
 S.ideas.slice(0, 40).forEach(function (i) {
 var p = S.projects.filter(function (x) { return x.id === i.project_id; })[0];
 html += ' ' + esc(i.title || i.seed) + ' ' +
 ' ' + esc(String(i.seed || '').slice(0, 140)) + ' ' +
 (i.angle ? ' الكوبري: ' + esc(String(i.angle).slice(0, 120)) + ' ' : '') +
 ' ' + esc(i.status) + ' ' +
 (p ? ' ' + esc(p.title.slice(0, 30)) + ' ' : '') +
 ' ' + esc(when(i.created_at)) + ' ' +
 ' ' +
 ' حوّلها لمشروع ' +
 ' مستخدمة ' +
 ' استبعد ' +
 ' ';
 });
 html += ' ';
 el('tab-ideas').innerHTML = html;
 }

 /* ---------------- 4. script workshop ---------------- */
 function rScripts() {
 var html = selBar();
 if (!S.projects.length) { el('tab-scripts').innerHTML = html; return; }
 var versions = S.scripts.filter(function (v) { return v.project_id === S.sel; })
 .sort(function (a, b) { return n(b.version) - n(a.version); });
 var last = versions[0] || { hook: '', body: '', cta: '' };
 var proj = S.projects.filter(function (p) { return p.id === S.sel; })[0] || {};
 html += ' النسخة الحالية · نسخة ' + esc(last.version || 0) + ' ' +
 ' الهوك (أول ثانيتين) ' + esc(last.hook || proj.script_hook || '') + ' ' +
 ' الجسم ' + esc(last.body || proj.script_body || '') + ' ' +
 ' CTA / القفلة ' + esc(last.cta || proj.script_cta || '') + ' ' +
 ' حفظ نسخة جديدة ' +
 ' نقد ' +
 ' تحسين وتقصير ' +
 ' كل حفظ بيعمل نسخة جديدة في script_versions — مفيش نسخة قديمة بتتمسح. ';
 html += ' النسخ · ' + versions.length + ' ';
 if (!versions.length) html += ' مفيش نسخ محفوظة ';
 versions.slice(0, 20).forEach(function (v) {
 html += ' نسخة ' + esc(v.version) + ' ' +
 ' ' + esc(String(v.hook || '').slice(0, 80)) + ' ' +
 ' ' + esc(String(v.body || '').slice(0, 120)) + ' ' +
 ' ' + esc(v.source) + ' ' + esc(when(v.created_at)) + ' ' +
 ' ';
 });
 html += ' ';
 el('tab-scripts').innerHTML = html;
 }

 /* ---------------- 5. storyboard ---------------- */
 function rBoard() {
 var html = selBar();
 if (!S.projects.length) { el('tab-board').innerHTML = html; return; }
 var scenes = S.scenes.filter(function (s) { return s.project_id === S.sel; })
 .sort(function (a, b) { return n(a.ord) - n(b.ord); });
 html += ' مشهد جديد ' +
 ' عنوان المشهد ' +
 ' نوع اللقطة ' +
 ' المدة بالثواني ' +
 ' برومبت الصورة ' +
 ' أضف المشهد ' +
 ' المشاهد بتتحفظ في جدول scenes مرتبة بالرقم. ';
 html += ' المشاهد · ' + scenes.length + ' ';
 if (!scenes.length) html += ' مفيش مشاهد لسه ';
 scenes.forEach(function (s) {
 html += ' ' + esc(s.ord) + '. ' + esc(s.title || 'بدون عنوان') + ' ' +
 (s.shot_type ? ' ' + esc(s.shot_type) + (s.seconds ? ' · ' + esc(s.seconds) + 'ث' : '') + ' ' : '') +
 (s.prompt ? ' ' + esc(String(s.prompt).slice(0, 140)) + ' ' : '') +
 ' حذف ';
 });
 html += ' ';
 el('tab-board').innerHTML = html;
 }

 /* ---------------- 6. production ---------------- */
 function rProd() {
 var html = selBar();
 if (!S.projects.length) { el('tab-prod').innerHTML = html; return; }
 var outs = S.outputs.filter(function (o) { return o.project_id === S.sel; });
 html += ' مخرج جديد ' +
 ' الاسم ' +
 ' النوع صورة صوت فيديو تاني ' +
 ' الحالة مخطط اتولد مقبول ' +
 ' لينك Drive ' +
 ' احفظ المخرج ' +
 ' بيتحفظ في production_outputs. اللينكات بتتقبل http/https بس. ';
 html += ' أوامر الإنتاج ' +
 ' صور/لقطات ' +
 ' تشغيل Flow ' +
 ' توليد صوت ' +
 ' Flow وMuse محتاجين جلسة متصفح. الأوامر بتتسجل في commands وبس — مفيش تنفيذ تلقائي، ومفيش كريدت بيتصرف من غير موافقة. ';
 html += ' المخرجات · ' + outs.length + ' ';
 if (!outs.length) html += ' مفيش مخرجات مسجّلة ';
 outs.forEach(function (o) {
 var u = safeUrl(o.drive_url);
 html += ' ' + esc(o.label) + ' ' +
 ' ' + esc(o.kind) + ' ' +
 ' ' + esc(o.status) + ' ' +
 ' ' + esc(when(o.created_at)) + ' ' +
 (u ? ' فتح ↗ ' : '') +
 ' ';
 });
 html += ' ';
 el('tab-prod').innerHTML = html;
 }

 /* ---------------- 7. library ---------------- */
 function rLib() {
 var html = ' المكتبة · ' + S.assets.length + ' ملف · ' + S.identity.length + ' هوية ';
 html += ' ' +
 ' ' + ['all'].concat(S.cats.map(function (c) { return c.slug; })).map(function (s) {
 var label = s === 'all' ? 'الكل' : (S.cats.filter(function (c) { return c.slug === s; })[0] || {}).label_ar || s;
 var cnt = s === 'all' ? S.assets.length : S.assets.filter(function (a) { return a.category_id === (S.cats.filter(function (c) { return c.slug === s; })[0] || {}).id; }).length;
 return ' ' + esc(label) + ' (' + cnt + ') ';
 }).join('') + ' ';
 html += ' ';
 html += ' ملفات الهوية ' +
 (S.identity.length ? S.identity.map(function (i) {
 var u = safeUrl(i.drive_url);
 return ' ' + esc(i.label) + ' ' +
 ' ' + esc(i.kind) + ' ' +
 (i.is_primary ? ' أساسي ' : '') + ' ' +
 (u ? ' فتح ↗ ' : '') + ' ';
 }).join('') : ' مفيش ملفات هوية ') +
 ' ملفات الهوية أصلها في Drive المحمي، والموقع بيعرض اللينك بس — الصور والصوت مش هنا. ';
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
 if (!list.length) { box.innerHTML = ' مفيش نتايج '; return; }
 box.innerHTML = list.slice(0, 200).map(function (a) {
 var u = safeUrl(a.drive_url);
 return ' ' + esc(a.name) + ' ' +
 ' ' + esc(a.license || '') + ' ' +
 ' ' + arr(a.tags).slice(0, 4).map(function (t) { return ' #' + esc(t) + ' '; }).join('') + ' ' +
 (u ? ' تنزيل ↗ ' : ' بدون لينك ') +
 ' ';
 }).join('');
 }

 /* ---------------- 8. creative memory ---------------- */
 function rMemory() {
 var html = ' ذاكرة إبداعية جديدة ' +
 ' النوع تفضيل ملاحظة قاعدة مرجع ' +
 ' النص ' +
 ' مشروع (اختياري) عام ' + projOptions() + ' ' +
 ' ثبّتها فوق ' +
 ' احفظ ';
 html += ' الذاكرة · ' + S.memory.length + ' ';
 if (!S.memory.length) html += ' فاضية ';
 S.memory.slice().sort(function (a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0); }).forEach(function (m) {
 var p = S.projects.filter(function (x) { return x.id === m.project_id; })[0];
 html += ' ' + esc(String(m.body).slice(0, 160)) + ' ' +
 ' ' + esc(m.kind) + ' ' +
 (m.pinned ? ' مثبتة ' : '') +
 (p ? ' ' + esc(p.title.slice(0, 26)) + ' ' : ' عام ') +
 ' ' + esc(when(m.created_at)) + ' ' +
 ' حذف ';
 });
 html += ' ';
 el('tab-memory').innerHTML = html;
 }

 /* ---------------- 9. performance ---------------- */
 function rPerf() {
 var html = selBar();
 if (!S.projects.length) { el('tab-perf').innerHTML = html; return; }
 var rows = S.perf.filter(function (p) { return p.project_id === S.sel; });
 html += ' قراءة جديدة ' +
 ' مشاهدات ' +
 ' لايكات ' +
 ' تعليقات ' +
 ' حفظ ' +
 ' ملاحظات ' +
 ' احفظ القراءة ';
 html += ' القراءات · ' + rows.length + ' ';
 if (!rows.length) html += ' مفيش قراءات ';
 rows.forEach(function (r) {
 var eng = n(r.views) ? (((n(r.likes) + n(r.comments) + n(r.saves)) / n(r.views)) * 100).toFixed(1) + '%' : '—';
 html += ' ' + esc(r.measured_at) + ' ' +
 ' مشاهدات ' + esc(r.views || 0) + ' · لايكات ' + esc(r.likes || 0) +
 ' · تعليقات ' + esc(r.comments || 0) + ' · تفاعل ' + esc(eng) + ' ' +
 (r.notes ? ' ' + esc(String(r.notes).slice(0, 120)) + ' ' : '') + ' ';
 });
 html += ' ';
 el('tab-perf').innerHTML = html;
 }

 /* ---------------- 10. archive ---------------- */
 function rArch() {
 var html = ' الأرشيف · ' + S.projects.filter(function (p) { return p.stage === 'pub'; }).length + ' منشور ';
 var list = S.projects.filter(function (p) { return p.stage === 'pub'; });
 html += ' ';
 if (!list.length) html += ' مفيش مشاريع منشورة ';
 list.forEach(function (p) {
 var v = S.scripts.filter(function (x) { return x.project_id === p.id; }).length;
 var sc = S.scenes.filter(function (x) { return x.project_id === p.id; }).length;
 var o = S.outputs.filter(function (x) { return x.project_id === p.id; }).length;
 var pf = S.perf.filter(function (x) { return x.project_id === p.id; });
 var views = pf.reduce(function (a, x) { return a + n(x.views); }, 0);
 var u = safeUrl(p.link);
 html += ' ' + esc(p.title || 'بدون عنوان') + ' ' +
 ' ' + v + ' نسخة سكربت ' + sc + ' مشهد ' +
 ' ' + o + ' مخرج ' + views + ' مشاهدة ' +
 (u ? ' التيك توك ↗ ' : '') +
 ' ';
 });
 html += ' ';
 html += ' كل المشاريع ' + S.projects.map(function (p) {
 return ' ' + esc(p.title || 'بدون عنوان') + ' ' +
 ' ' + esc(stageName(p.stage)) + ' · ' + esc(when(p.created_at)) + ' ' +
 ' حذف ';
 }).join('') + ' ';
 el('tab-arch').innerHTML = html;
 }

 var RENDER = { dash: rDash, pipe: rPipe, ideas: rIdeas, scripts: rScripts, board: rBoard,
 prod: rProd, lib: rLib, memory: rMemory, perf: rPerf, arch: rArch };

 function renderAll() {
 Object.keys(RENDER).forEach(function (k) {
 try { RENDER[k](); } catch (e) {
 S.errors.push('render ' + k + ': ' + ((e && e.message) || e));
 var box = el('tab-' + k);
 if (box) box.innerHTML = ' حصل خطأ في العرض ';
 }
 });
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
 if (a === 'selproj') { S.sel = t.value; renderAll(); return; }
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
 S.sel = prow.id;
 await loadAll(); toast('اتعمل مشروع من الفكرة');
 }
 return;
 }
 if (a === 'addscript') {
 if (!S.sel) { toast('اختار مشروع'); return; }
 var vs = S.scripts.filter(function (v) { return v.project_id === S.sel; });
 var next = vs.reduce(function (m, v) { return Math.max(m, n(v.version)); }, 0) + 1;
 var hook = (el('sc_hook').value || '').trim(), body = (el('sc_body').value || '').trim(), cta = (el('sc_cta').value || '').trim();
 var vrow = await insert('script_versions', { project_id: S.sel, version: next, hook: hook, body: body, cta: cta, source: 'manual' });
 if (vrow) {
 await update('projects', S.sel, { script_hook: hook, script_body: body, script_cta: cta });
 await loadAll(); toast('نسخة ' + next + ' اتحفظت');
 }
 return;
 }
 if (a === 'queue') {
 await queueCommand(t.getAttribute('data-kind'), S.sel, kindName(t.getAttribute('data-kind')), {});
 await loadAll();
 return;
 }
 if (a === 'addscene') {
 if (!S.sel) { toast('اختار مشروع'); return; }
 var ords = S.scenes.filter(function (s) { return s.project_id === S.sel; }).map(function (s) { return n(s.ord); });
 var ord = ords.length ? Math.max.apply(null, ords) + 1 : 1;
 var srow = await insert('scenes', {
 project_id: S.sel, ord: ord,
 title: (el('sb_title').value || '').trim() || ('مشهد ' + ord),
 shot_type: (el('sb_shot').value || '').trim() || null,
 prompt: (el('sb_prompt').value || '').trim() || null,
 seconds: el('sb_sec').value ? Number(el('sb_sec').value) : null
 });
 if (srow) { await loadAll(); toast('المشهد اتضاف'); }
 return;
 }
 if (a === 'delscene') { if (await remove('scenes', id)) await loadAll(); return; }
 if (a === 'addoutput') {
 if (!S.sel) { toast('اختار مشروع'); return; }
 var label = (el('po_label').value || '').trim();
 if (!label) { toast('اكتب اسم المخرج'); return; }
 var raw = (el('po_url').value || '').trim();
 var url = safeUrl(raw);
 if (raw && !url) { toast('اللينك لازم يبدأ بـ http أو https'); return; }
 var orow = await insert('production_outputs', {
 project_id: S.sel, label: label, kind: el('po_kind').value,
 status: el('po_status').value, drive_url: url || null
 });
 if (orow) { await loadAll(); toast('المخرج اتحفظ'); }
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
 if (!S.sel) { toast('اختار مشروع'); return; }
 var prow2 = await insert('performance_entries', {
 project_id: S.sel,
 views: el('pf_views').value ? parseInt(el('pf_views').value, 10) : null,
 likes: el('pf_likes').value ? parseInt(el('pf_likes').value, 10) : null,
 comments: el('pf_comments').value ? parseInt(el('pf_comments').value, 10) : null,
 saves: el('pf_saves').value ? parseInt(el('pf_saves').value, 10) : null,
 notes: (el('pf_notes').value || '').trim() || null
 });
 if (prow2) { await loadAll(); toast('القراءة اتحفظت'); }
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
 if (VISIBLE_TABS.indexOf(tab.getAttribute('data-tab')) < 0) return;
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
