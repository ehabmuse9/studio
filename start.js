/* ابدأ من هنا + المشروع + الموافقات — إضافات على app.js، مفيش لمس للموجود */
(function () {
  'use strict';

  var SB = 'https://pmasbjnnzkfrnqpolnzi.supabase.co';
  var KEY = 'sb_publishable_PdQfhO9DjlIRVieWg7I0-Q_i_L9A2a0';

  /* حالة كل خطوة في دورة العمل. بتتغير هنا بس، والصفحة بتقراها. */
  var STEP_STATE = { voice: 'building', plan: 'later', visuals: 'manual', assembly: 'later', delivery: 'later' };

  var STATE_LABEL = {
    working: 'شغال', partial: 'جزئي', manual: 'يدوي', building: 'قيد التنفيذ', later: 'لسه مش موجود'
  };

  var C = { projects: [], ideas: [], scripts: [], scenes: [], outputs: [], pubs: [], jobs: [], cmds: [],
            profiles: [], approvals: [], errors: [], loaded: false };

  function el(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }

  function token() {
    try {
      var raw = localStorage.getItem('sb-pmasbjnnzkfrnqpolnzi-auth-token');
      if (!raw) return null;
      var o = JSON.parse(raw);
      return o && o.access_token ? o.access_token : null;
    } catch (e) { return null; }
  }
  function headers() {
    return { apikey: KEY, Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' };
  }
  async function q(path) {
    var r = await fetch(SB + '/rest/v1/' + path, { headers: headers() });
    if (!r.ok) throw new Error('read ' + path + ' ' + r.status);
    return await r.json();
  }
  async function rpc(fn, args) {
    var r = await fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: headers(), body: JSON.stringify(args || {}) });
    var txt = await r.text();
    if (!r.ok) throw new Error(txt.slice(0, 200) || ('rpc ' + fn + ' ' + r.status));
    return txt ? JSON.parse(txt) : null;
  }
  async function tryq(path) {
    try { return await q(path); } catch (e) { C.errors.push(path.split('?')[0] + ': ' + e.message); return []; }
  }

  /* الكتابة على Supabase — نفس توكن القراءة */
  async function write(path, method, body) {
    var h = headers();
    h.Prefer = 'return=representation';
    var r = await fetch(SB + '/rest/v1/' + path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined });
    var txt = await r.text();
    if (!r.ok) throw new Error(txt.slice(0, 200) || (method + ' ' + path + ' ' + r.status));
    try { return txt ? JSON.parse(txt) : null; } catch (e) { return null; }
  }

  /* حالة تاب المشروع */
  var confirmDel = null;   /* مشروع مستني تأكيد الحذف */
  var draft = null;        /* نسخة سكربت مفتوحة في المحرر قبل الحفظ */

  function toast(msg, bad) {
    var t = el('toast');
    if (!t) { return; }
    t.textContent = msg;
    t.classList.add('show');
    if (bad) t.classList.add('warn'); else t.classList.remove('warn');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }

  function when(ts) {
    if (!ts) return '—';
    var d = new Date(ts), diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'دلوقتي';
    if (diff < 3600) return 'من ' + Math.floor(diff / 60) + ' دقيقة';
    if (diff < 86400) return 'من ' + Math.floor(diff / 3600) + ' ساعة';
    if (diff < 604800) return 'من ' + Math.floor(diff / 86400) + ' يوم';
    return d.toLocaleDateString('ar-EG');
  }
  function stageName(k) {
    return ({ backlog: 'أفكار مستقبلية', prep: 'تحضير واسكريبت', prod: 'مونتاج وإنتاج', pub: 'تم النشر' })[k] || (k || '—');
  }
  function kindName(k) {
    return ({ idea: 'فكرة', critique: 'نقد سكربت', polish: 'تحسين سكربت', stills: 'صور/لقطات', flow: 'Flow', voice: 'صوت',
      publish: 'نشر', muse: 'Muse', image: 'صورة', video: 'فيديو', keyframe: 'كيفريم' })[k] || (k || '—');
  }
  function jobStateName(s) {
    return ({ queued: 'في الطابور', active: 'شغال', done: 'تم', failed: 'فشل', cancelled: 'ملغي',
      needs_browser: 'محتاج متصفح', awaiting_approval: 'مستني موافقة' })[s] || (s || '—');
  }
  function modeName(m) { return ({ upload: 'رفع للمراجعة', direct: 'نشر مباشر' })[m] || (m || '—'); }

  async function load() {
    if (!token()) return false;
    C.errors = [];
    var res = await Promise.all([
      tryq('projects?select=id,title,stage,seed,updated_at,created_at,script_hook,script_body,script_cta&order=updated_at.desc'),
      tryq('ideas?select=id,project_id,status'),
      tryq('script_versions?select=id,project_id,version,hook,body,cta,created_at&order=version.desc&limit=300'),
      tryq('scenes?select=id,project_id'),
      tryq('production_outputs?select=id,project_id,label,kind,status,drive_url'),
      tryq('publishing_requests?select=*&order=created_at.desc&limit=60'),
      tryq('jobs?select=*&order=created_at.desc&limit=60'),
      tryq('commands?select=*&order=created_at.desc&limit=60'),
      tryq('profiles?select=user_id,display_name,role'),
      tryq('publishing_approvals?select=id,request_id,decision,note,created_at&order=created_at.desc&limit=30')
    ]);
    C.projects = res[0]; C.ideas = res[1]; C.scripts = res[2]; C.scenes = res[3]; C.outputs = res[4];
    C.pubs = res[5]; C.jobs = res[6]; C.cmds = res[7]; C.profiles = res[8]; C.approvals = res[9];
    C.loaded = true;
    return true;
  }

  function selId() {
    var v = null;
    try { v = localStorage.getItem('studio.sel'); } catch (e) {}
    if (v && C.projects.some(function (p) { return p.id === v; })) return v;
    return C.projects.length ? C.projects[0].id : null;
  }
  function proj() { var id = selId(); return C.projects.filter(function (p) { return p.id === id; })[0] || null; }
  function projName(id) { var p = C.projects.filter(function (x) { return x.id === id; })[0]; return p ? (p.title || 'بدون عنوان') : 'مشروع محذوف'; }
  function byProj(list, id) { return list.filter(function (x) { return x.project_id === id; }); }
  function whoName(uid) {
    if (!uid) return 'المالك';
    var p = C.profiles.filter(function (x) { return x.user_id === uid; })[0];
    return p ? (p.display_name || p.role || 'عضو') : 'عضو';
  }

  function checklist(id) {
    var ideas = byProj(C.ideas, id), scripts = byProj(C.scripts, id), scenes = byProj(C.scenes, id);
    var outs = byProj(C.outputs, id), pubs = byProj(C.pubs, id);
    return [
      { key: 'idea', label: 'فكرة محفوظة', done: ideas.length > 0, tab: 'ideas', count: ideas.length },
      { key: 'script', label: 'نسخة سكربت', done: scripts.length > 0, tab: 'scripts', count: scripts.length },
      { key: 'board', label: 'مشاهد', done: scenes.length > 0, tab: 'board', count: scenes.length },
      { key: 'prod', label: 'مخرج واحد على الأقل', done: outs.some(function (o) { return o.status === 'generated' || o.status === 'approved'; }), tab: 'proj', count: outs.length },
      { key: 'pub', label: 'طلب نشر', done: pubs.length > 0, tab: 'appr', count: pubs.length }
    ];
  }
  function nextAction(id) {
    var missing = checklist(id).filter(function (s) { return !s.done; });
    if (!missing.length) return { text: 'المشروع كامل لحد طلب النشر. راجع المخرجات أو ابعت طلب نشر جديد.', tab: 'appr' };
    var m = missing[0];
    var text = ({
      idea: 'اكتب بذرة الفكرة واحفظها في محرك الأفكار.',
      script: 'اكتب السكربت واحفظ أول نسخة.',
      board: 'حوّل السكربت لمشاهد في الستوري بورد.',
      prod: 'سجّل أو ولّد المخرج الأول (صورة/صوت/فيديو) في مركز الإنتاج.',
      pub: 'اعمل طلب نشر وابعته للمراجعة.'
    })[m.key];
    return { text: text, tab: m.tab };
  }
  function blockedFor(id) {
    var out = [];
    C.jobs.forEach(function (j) {
      if (j.project_id !== id) return;
      if (j.status === 'needs_browser' || j.status === 'awaiting_approval' || j.status === 'failed') {
        out.push({ what: kindName(j.kind), state: jobStateName(j.status), why: (j.reason || j.note || j.last_error || ''), at: j.created_at });
      }
    });
    C.cmds.forEach(function (c) {
      if (c.project_id !== id) return;
      if (c.status === 'needs_browser' || c.status === 'awaiting_approval' || c.status === 'failed') {
        if (out.some(function (o) { return o.what === kindName(c.kind) && o.state === jobStateName(c.status); })) return;
        out.push({ what: kindName(c.kind), state: jobStateName(c.status), why: (c.note || ''), at: c.created_at });
      }
    });
    return out.slice(0, 8);
  }

  function openTab(name) {
    var b = document.querySelector('nav.tabs button[data-tab="' + name + '"]');
    if (b && b.style.display !== 'none' && b.offsetParent !== null) { b.click(); return true; }
    var f = document.querySelector('nav.tabs button[data-tab="proj"]');   /* التاب متخفي؟ نروح لقسم المشروع */
    if (f) { f.click(); return true; }
    return false;
  }

  /* ------------------------------------------------ ابدأ من هنا */
  function renderStart() {
    var steps = [
      { n: 1, title: 'الفكرة', tab: 'ideas', state: 'partial', body: 'اكتب بذرة الفكرة (كلمة، موقف، غلطة حقيقية) واحفظها. زر الطابور بيكتب هوكات من قواعد نصية، مش من موديل.' },
      { n: 2, title: 'السكربت', tab: 'scripts', state: 'partial', body: 'اكتب الهوك والجسم والقفلة، وكل حفظ بيعمل نسخة جديدة. النقد بيعد الكلمات ويشوف كلمات ممنوعة وحشو.' },
      { n: 3, title: 'الصوت الخام', tab: 'voice', state: STEP_STATE.voice, body: 'هترفع تسجيلك من الموبايل، والنظام ينضفه ويقص السكتات الطويلة ويفرغ الكلام.' },
      { n: 4, title: 'خطة المونتاج', tab: 'plan', state: STEP_STATE.plan, body: 'خطة مبنية على التسجيل الفعلي: لكل جزء توقيت ونص ومشهد ونوع فيجوال.' },
      { n: 5, title: 'المكتبة والأصول', tab: 'lib', state: 'partial', body: 'أصول الستوديو بمصادرها وتراخيصها، وبتتسجل جنب المشهد اللي محتاجها.' },
      { n: 6, title: 'الإنتاج البصري', tab: 'proj', state: STEP_STATE.visuals, body: 'Muse للصور (صور بس على حسابه)، وFlow للحركة (حدود مجانية حوالي 5 مقاطع في اليوم، 8 ثواني، 720p).' },
      { n: 7, title: 'التجميع والتصدير', tab: 'proj', state: STEP_STATE.assembly, body: 'مونتاج على تايم لاين واحدة وتصدير MP4 عمودي 1080×1920.' },
      { n: 8, title: 'المراجعة والموافقة', tab: 'appr', state: 'working', body: 'طلب نشر، موافقة المالك بملاحظة، وكل قرار بيتسجل في سجل العمليات.' },
      { n: 9, title: 'التسليم', tab: 'appr', state: STEP_STATE.delivery, body: 'باكدج التسليم: الفيديو، الصوت النظيف والأصلي، الترجمة، الثمبنيل، خطة المونتاج، والأصول بتراخيصها.' }
    ];

    var html = '<h2 class="sec">ابدأ من هنا</h2>' +
      '<div class="card"><div class="nm">دورة العمل من الفكرة للفيديو النهائي</div>' +
      '<div class="mini" style="margin-top:6px">كل خطوة مكتوب جنبها حالتها الحقيقية. الخطوة مبتتحسبش شغالة غير لما تكون بتعمل حاجة فعلًا.</div>' +
      '<div class="chips" style="margin-top:10px"><span class="chip">' + STATE_LABEL.working + '</span><span class="chip">' + STATE_LABEL.partial +
      '</span><span class="chip">' + STATE_LABEL.manual + '</span><span class="chip">' + STATE_LABEL.building + '</span><span class="chip">' + STATE_LABEL.later + '</span></div></div>';

    html += '<div class="card list">';
    steps.forEach(function (s) {
      var label = STATE_LABEL[s.state] || s.state;
      var cls = s.state === 'working' ? ' st-done' : (s.state === 'partial' ? ' st-pending' : '');
      var exists = !!document.querySelector('nav.tabs button[data-tab="' + s.tab + '"]');
      var btn = exists
        ? '<button class="btn sm" data-hub="tab" data-target="' + esc(s.tab) + '">افتح</button>'
        : '<button class="btn sm ghost" disabled>التاب لسه مش موجود</button>';
      html += '<div class="it"><div class="body">' +
        '<div class="nm">' + s.n + '. ' + esc(s.title) + '</div>' +
        '<div class="meta">' + esc(s.body) + '</div>' +
        '<div class="chips"><span class="chip' + cls + '">' + esc(label) + '</span>' + btn + '</div>' +
        '</div></div>';
    });
    html += '</div>';

    if (C.errors.length) html += '<div class="card"><div class="note warn">مشكلة في قراءة بعض الجداول: ' + esc(C.errors.slice(0, 3).join(' | ')) + '</div></div>';

    var p = proj();
    if (p) {
      var na = nextAction(p.id);
      html += '<h2 class="sec">إيه اللي عليك دلوقتي</h2><div class="card">' +
        '<div class="nm">' + esc(p.title) + '</div>' +
        '<div class="meta">' + esc(na.text) + '</div>' +
        '<div class="row" style="margin-top:10px"><button class="btn pri" data-hub="tab" data-target="' + esc(na.tab) + '">روح للخطوة</button>' +
        '<button class="btn" data-hub="tab" data-target="proj">تفاصيل المشروع</button></div></div>';
    }

    html += '<h2 class="sec">كل تاب بيعمل إيه</h2><div class="card"><div class="note">' +
      'لوحة التحكم: أرقام الستوديو وآخر الحركة. ' +
      'خط الإنتاج: إنشاء مشروع ونقله بين المراحل. ' +
      'المشروع: مرحلة المشروع والمهام والخطوة الجاية والمتوقف. ' +
      'محرك الأفكار: حفظ الأفكار وهوكات مبدئية. ' +
      'ورشة السكربت: نسخ السكربت والنقد والتحسين. ' +
      'ستوري بورد: مشاهد المشروع بالثواني. ' +
      'مركز الإنتاج: المخرجات وأوامر التوليد. ' +
      'المكتبة: الأصول ومصادرها. ' +
      'الذاكرة الإبداعية: القواعد اللي بتمشي عليها الأفكار. ' +
      'الأداء: متابعة أرقام الفيديوهات (فاضي لحد دلوقتي). ' +
      'الأرشيف: أرشيف الموقع القديم. ' +
      'الفريق: الأعضاء والصلاحيات. ' +
      'الموافقات: طلبات النشر وموافقات أدوات AI. ' +
      'المراجعة: نفس طلبات النشر من الشاشة القديمة. ' +
      'أرقام القناة: أرقام تيك توك الحقيقية.' +
      '</div></div>';

    el('tab-start').innerHTML = html;
  }

  /* ------------------------------------------------ المشروع */
  function renderProj() {
    var opts = C.projects.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === selId() ? ' selected' : '') + '>' + esc(p.title || 'بدون عنوان') + '</option>';
    }).join('');
    var html = '<h2 class="sec">المشروع</h2><div class="card"><label class="lbl">اختار المشروع</label>' +
      '<select id="hub_proj">' + opts + '</select></div>';

    html += '<h2 class="sec">مشروع جديد</h2><div class="card">' +
      '<label class="lbl">عنوان المشروع</label>' +
      '<input id="pj_title" placeholder="مثال: ليه بننسى الكلام اللي اتعلمناه" />' +
      '<label class="lbl">تفاصيل / بذرة الفكرة</label>' +
      '<textarea id="pj_seed" rows="3" placeholder="اكتب الفكرة في سطرين"></textarea>' +
      '<div class="row" style="margin-top:10px"><button class="btn pri" data-pj="new">أضف مشروع</button></div></div>';

    var p = proj();
    if (!p) { el('tab-proj').innerHTML = html + '<div class="card"><div class="empty">مفيش مشاريع لسه</div></div>'; return; }

    var list = checklist(p.id), na = nextAction(p.id), blocked = blockedFor(p.id), outs = byProj(C.outputs, p.id);

    html += '<div class="card"><div class="nm">' + esc(p.title) + '</div>' +
      '<div class="chips" style="margin-top:8px"><span class="chip st">' + esc(stageName(p.stage)) + '</span>' +
      '<span class="chip">آخر تحديث ' + esc(when(p.updated_at || p.created_at)) + '</span></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn sm" data-hub="tab" data-target="manage">تعديل وإدارة</button>' +
      '<button class="btn sm ghost" data-pj="del" data-id="' + esc(p.id) + '">احذف المشروع</button></div>' +
      (p.seed ? '<div class="meta" style="margin-top:8px">' + esc(String(p.seed).slice(0, 220)) + '</div>' : '') + '</div>';

    var versions = byProj(C.scripts, p.id).slice().sort(function (x, y) { return Number(y.version) - Number(x.version); });
    var latest = versions[0] || null;
    var cur = (draft && draft.project_id === p.id) ? draft
      : { hook: (latest ? latest.hook : p.script_hook) || '', body: (latest ? latest.body : p.script_body) || '', cta: (latest ? latest.cta : p.script_cta) || '' };
    var nextVer = versions.reduce(function (m, v) { return Math.max(m, Number(v.version) || 0); }, 0) + 1;

    html += '<h2 class="sec">تعديل المشروع</h2><div class="card">' +
      '<label class="lbl">العنوان</label><input id="pj_edit_title" value="' + esc(p.title || '') + '" />' +
      '<label class="lbl">التفاصيل</label><textarea id="pj_edit_seed" rows="3">' + esc(p.seed || '') + '</textarea>' +
      '<div class="row" style="margin-top:10px">' +
      '<button class="btn pri" data-pj="save" data-id="' + esc(p.id) + '">حفظ التعديل</button>' +
      '<button class="btn" data-pj="del" data-id="' + esc(p.id) + '">حذف المشروع</button></div></div>';

    if (confirmDel === p.id) {
      html += '<div class="card" style="border-color:#c2410c"><div class="nm">متأكد إنك عايز تمسح "' + esc(p.title || '') + '"؟</div>' +
        '<div class="meta" style="margin-top:6px">الحذف نهائي: نسخ السكربت والمشاهد والمخرجات المرتبطة بالمشروع بتتمسح معاه.</div>' +
        '<div class="row" style="margin-top:10px"><button class="btn" data-pj="delok" data-id="' + esc(p.id) + '">أيوه، امسح</button>' +
        '<button class="btn" data-pj="delno">إلغاء</button></div></div>';
    }

    html += '<h2 class="sec">السكربت <span class="mini">· ' + (latest ? ('آخر نسخة ' + esc(String(latest.version))) : 'مفيش نسخة لسه') + '</span></h2><div class="card">' +
      '<label class="lbl">الهوك (أول ثانيتين)</label><textarea id="pj_hook" rows="2">' + esc(cur.hook) + '</textarea>' +
      '<label class="lbl">جسم السكربت</label><textarea id="pj_body" rows="9">' + esc(cur.body) + '</textarea>' +
      '<label class="lbl">القفلة / CTA</label><textarea id="pj_cta" rows="2">' + esc(cur.cta) + '</textarea>' +
      '<div class="row" style="margin-top:10px">' +
      '<button class="btn pri" data-pj="script" data-id="' + esc(p.id) + '">احفظ نسخة ' + nextVer + '</button>' +
      '<button class="btn" data-pj="vclear" data-id="' + esc(p.id) + '">جديد من الأول</button></div>' +
      '<div class="mini" style="margin-top:8px">كل حفظ بيعمل نسخة جديدة — النسخ القديمة بتفضل محفوظة تحت ومفيش حاجة بتتمسح.</div></div>';

    html += '<h2 class="sec">النسخ المحفوظة <span class="mini">· ' + versions.length + '</span></h2><div class="card list">';
    if (!versions.length) html += '<div class="empty">مفيش نسخ محفوظة على المشروع ده</div>';
    versions.forEach(function (v) {
      html += '<div class="it"><div class="body"><div class="nm">نسخة ' + esc(String(v.version)) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(when(v.created_at)) + '</span><span class="chip">' + String(v.body || '').length + ' حرف</span></div>' +
        '<div class="row" style="margin-top:6px"><button class="btn sm" data-pj="vopen" data-id="' + esc(v.id) + '">افتح في المحرر</button></div></div></div>';
    });
    html += '</div>';

    html += '<h2 class="sec">المهام المكتملة</h2><div class="card"><div class="chips">' +
      list.map(function (s) {
        return '<span class="chip' + (s.done ? ' st-done' : '') + '">' + (s.done ? '✓ ' : '✗ ') + esc(s.label) + (s.count ? ' (' + s.count + ')' : '') + '</span>';
      }).join('') + '</div></div>';

    html += '<h2 class="sec">الخطوة الجاية</h2><div class="card"><div class="meta">' + esc(na.text) + '</div>' +
      '<div class="row" style="margin-top:10px"><button class="btn pri" data-hub="tab" data-target="' + esc(na.tab) + '">افتح</button></div></div>';

    html += '<h2 class="sec">متوقف ومستني <span class="mini">· ' + blocked.length + '</span></h2><div class="card list">';
    if (!blocked.length) html += '<div class="empty">مفيش حاجة متوقفة على المشروع ده</div>';
    blocked.forEach(function (b) {
      html += '<div class="it"><div class="body"><div class="nm">' + esc(b.what) + ' · ' + esc(b.state) + '</div>' +
        (b.why ? '<div class="meta">' + esc(String(b.why).slice(0, 200)) + '</div>' : '') +
        '<div class="chips"><span class="chip">' + esc(when(b.at)) + '</span></div></div></div>';
    });
    html += '</div>';

    html += '<h2 class="sec">الملفات والمخرجات <span class="mini">· ' + outs.length + '</span></h2><div class="card list">';
    if (!outs.length) html += '<div class="empty">مفيش مخرجات مسجلة على المشروع ده</div>';
    outs.forEach(function (o) {
      var u = safeUrl(o.drive_url);
      html += '<div class="it"><div class="body"><div class="nm">' + esc(o.label || o.kind) + '</div>' +
        '<div class="chips"><span class="chip">' + esc(o.kind) + '</span><span class="chip st-' + esc(o.status) + '">' + esc(o.status) + '</span></div>' +
        (u ? '<div class="row" style="margin-top:6px"><a class="btn sm" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">فتح ↗</a></div>' : '') +
        '</div></div>';
    });
    html += '</div>';

    el('tab-proj').innerHTML = html;
  }

  /* ------------------------------------------------ الموافقات */
  function pendingPubs() { return C.pubs.filter(function (r) { return r.status === 'in_review'; }); }
  function pendingTools() { return C.cmds.filter(function (c) { return c.status === 'awaiting_approval'; }); }

  function updateBadge() {
    var n = pendingPubs().length + pendingTools().length;
    var b = el('apprBadge');
    if (!b) return;
    b.textContent = n > 0 ? String(n) : '';
    b.style.display = n > 0 ? 'inline-block' : 'none';
  }

  function renderAppr() {
    var pubs = pendingPubs(), tools = pendingTools();
    var html = '<h2 class="sec">الموافقات المستنية <span class="mini">· ' + (pubs.length + tools.length) + '</span></h2>' +
      '<div class="card"><div class="mini">حاجتين منفصلين تمامًا: موافقة نشر فيديو، وموافقة على استخدام أداة AI. كل واحدة ليها قرارها لوحدها.</div></div>';

    html += '<h2 class="sec">1. طلبات النشر <span class="mini">· ' + pubs.length + '</span></h2>';
    if (!pubs.length) {
      html += '<div class="card"><div class="empty">مفيش طلبات نشر مستنية موافقة دلوقتي. أول ما حد يبعت طلب للمراجعة هيظهر هنا.</div></div>';
    } else {
      pubs.forEach(function (r) {
        var out = C.outputs.filter(function (o) { return o.id === r.production_output_id; })[0];
        var u = out ? safeUrl(out.drive_url) : '';
        html += '<div class="card"><div class="nm">' + esc(projName(r.project_id)) + '</div>' +
          '<div class="chips" style="margin-top:8px">' +
          '<span class="chip st-pending">مستني موافقة</span>' +
          '<span class="chip">' + esc(modeName(r.publish_mode)) + '</span>' +
          '<span class="chip">' + esc(when(r.submitted_at || r.created_at)) + '</span>' +
          '<span class="chip">صاحب الطلب: ' + esc(whoName(r.submitted_by)) + '</span>' +
          '</div>' +
          '<div class="meta" style="margin-top:8px">المخرج: ' + esc(out ? (out.label || out.kind) : 'مفيش مخرج مربوط') + '</div>' +
          (u ? '<div class="row" style="margin-top:6px"><a class="btn sm" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">افتح الملف ↗</a></div>' : '') +
          (r.caption ? '<div class="meta" style="margin-top:8px">الكابشن: ' + esc(String(r.caption).slice(0, 240)) + '</div>' : '') +
          (r.privacy_level ? '<div class="meta">الخصوصية: ' + esc(r.privacy_level) + '</div>' : '') +
          (r.hashtags && r.hashtags.length ? '<div class="chips" style="margin-top:6px">' + r.hashtags.slice(0, 8).map(function (h) { return '<span class="chip">#' + esc(h) + '</span>'; }).join('') + '</div>' : '') +
          '<label class="lbl" style="margin-top:10px">ملاحظة (اختياري)</label>' +
          '<input id="ap_note_' + esc(r.id) + '" placeholder="سبب القرار أو ملاحظة للتنفيذ">' +
          '<div class="row" style="margin-top:10px">' +
          '<button class="btn pri" data-hub="decide" data-id="' + esc(r.id) + '" data-dec="approved">موافقة</button>' +
          '<button class="btn danger" data-hub="decide" data-id="' + esc(r.id) + '" data-dec="rejected">رفض</button>' +
          '</div></div>';
      });
    }

    html += '<h2 class="sec">2. موافقات أدوات AI <span class="mini">· ' + tools.length + '</span></h2>';
    if (!tools.length) {
      html += '<div class="card"><div class="empty">مفيش أوامر أدوات مستنية موافقة. الأوامر المجانية بتتنفذ من غير سؤال.</div></div>';
    } else {
      html += '<div class="card list">';
      tools.forEach(function (c) {
        html += '<div class="it"><div class="body"><div class="nm">' + esc(kindName(c.kind)) + ' · ' + esc(projName(c.project_id)) + '</div>' +
          '<div class="meta">' + esc(c.label || '') + '</div>' +
          (c.note ? '<div class="meta">' + esc(String(c.note).slice(0, 200)) + '</div>' : '') +
          '<div class="chips"><span class="chip st-pending">مستني موافقة</span><span class="chip">' + esc(when(c.created_at)) + '</span></div>' +
          '</div></div>';
      });
      html += '</div><div class="card"><div class="note">الأوامر دي بتتحسم في سياسة الأدوات المجانية: المجاني بيتنفذ لوحده، وأي حاجة بتصرف كريدت أو تحتاج متصفح بتستنى. القرار هنا لسه مش موصول بزرار، ومش هحط زرار شكله بيشتغل وهو مش شغال.</div></div>';
    }

    html += '<h2 class="sec">آخر القرارات</h2><div class="card list">';
    if (!C.approvals.length) html += '<div class="empty">مفيش قرارات مسجلة لسه</div>';
    C.approvals.slice(0, 10).forEach(function (a) {
      html += '<div class="it"><div class="body"><div class="nm">' + esc(a.decision === 'approved' ? 'موافقة' : 'رفض') + ' · ' + esc(when(a.created_at)) + '</div>' +
        (a.note ? '<div class="meta">' + esc(String(a.note).slice(0, 160)) + '</div>' : '') + '</div></div>';
    });
    html += '</div>';

    el('tab-appr').innerHTML = html;
    updateBadge();
  }

  function renderAll() {
    try { renderStart(); } catch (e) {}
    try { renderProj(); } catch (e) {}
    try { renderAppr(); } catch (e) {}
  }

  /* ------------------------------------------------ الكتابة في تاب المشروع */
  async function pjAct(a, id) {
    if (a === 'new') {
      var title = (el('pj_title').value || '').trim();
      if (!title) { toast('اكتب عنوان المشروع', true); return; }
      var made = await write('projects', 'POST', { title: title, seed: ((el('pj_seed').value || '').trim() || null), stage: 'backlog', win: 'mobile' });
      var nid = made && made[0] ? made[0].id : null;
      if (nid) { try { localStorage.setItem('studio.sel', nid); } catch (e) {} }
      await load(); renderAll(); pingModules();
      toast('المشروع اتعمل');
      return;
    }
    if (a === 'save') {
      var ttl = (el('pj_edit_title').value || '').trim();
      if (!ttl) { toast('العنوان مينفعش يبقى فاضي', true); return; }
      await write('projects?id=eq.' + encodeURIComponent(id), 'PATCH',
        { title: ttl, seed: ((el('pj_edit_seed').value || '').trim() || null), updated_at: new Date().toISOString() });
      await load(); renderAll(); pingModules();
      toast('التعديل اتحفظ');
      return;
    }
    if (a === 'del') { confirmDel = id; renderProj(); return; }
    if (a === 'delno') { confirmDel = null; renderProj(); return; }
    if (a === 'delok') {
      await write('projects?id=eq.' + encodeURIComponent(id), 'DELETE', null);
      confirmDel = null; draft = null;
      try { if (localStorage.getItem('studio.sel') === id) localStorage.removeItem('studio.sel'); } catch (e) {}
      await load(); renderAll(); pingModules();
      toast('المشروع اتمسح');
      return;
    }
    if (a === 'vclear') { draft = { project_id: id, hook: '', body: '', cta: '' }; renderProj(); return; }
    if (a === 'vopen') {
      var v = C.scripts.filter(function (x) { return x.id === id; })[0];
      if (!v) { toast('النسخة دي مش موجودة', true); return; }
      draft = { project_id: v.project_id, hook: v.hook || '', body: v.body || '', cta: v.cta || '' };
      renderProj();
      toast('نسخة ' + v.version + ' اتفتحت في المحرر — احفظ لو عايز تحتفظ بيها');
      return;
    }
    if (a === 'script') {
      var hook = (el('pj_hook').value || '').trim(), body = (el('pj_body').value || '').trim(), cta = (el('pj_cta').value || '').trim();
      if (!hook && !body && !cta) { toast('اكتب السكربت الأول', true); return; }
      var vs = C.scripts.filter(function (x) { return x.project_id === id; });
      var next = vs.reduce(function (m, x) { return Math.max(m, Number(x.version) || 0); }, 0) + 1;
      await write('script_versions', 'POST', { project_id: id, version: next, hook: hook, body: body, cta: cta, source: 'manual' });
      await write('projects?id=eq.' + encodeURIComponent(id), 'PATCH',
        { script_hook: hook, script_body: body, script_cta: cta, updated_at: new Date().toISOString() });
      draft = null;
      await load(); renderAll(); pingModules();
      toast('نسخة ' + next + ' اتحفظت');
      return;
    }
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-pj]') : null;
    if (!t) return;
    e.preventDefault();
    pjAct(t.getAttribute('data-pj'), t.getAttribute('data-id')).catch(function (err) {
      toast('فشل: ' + String((err && err.message) || err).slice(0, 140), true);
    });
  });

  document.addEventListener('studio:reload', function () {
    load().then(function () { renderAll(); }).catch(function () {});
  });
  function pingModules() { document.dispatchEvent(new CustomEvent('studio:reload')); }

  /* ------------------------------------------------ wiring */
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-hub]') : null;
    if (!t) return;
    var what = t.getAttribute('data-hub');
    if (what === 'tab') { openTab(t.getAttribute('data-target')); return; }
    if (what === 'decide') {
      var id = t.getAttribute('data-id');
      var dec = t.getAttribute('data-dec');
      var nEl = el('ap_note_' + id);
      var note = nEl && nEl.value.trim() ? nEl.value.trim() : null;
      t.disabled = true;
      rpc('approve_publishing_request', { p_request: id, p_decision: dec, p_note: note }).then(function () {
        toast(dec === 'approved' ? 'تمت الموافقة' : 'تم الرفض');
        return load();
      }).then(function () { renderAll(); }).catch(function (err) {
        t.disabled = false;
        toast('فشل القرار: ' + String(err.message || err).slice(0, 120), true);
      });
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'hub_proj') {
      try { localStorage.setItem('studio.sel', e.target.value); } catch (err) {}
      draft = null; confirmDel = null;
      renderAll();
    }
  });

  var booted = false;
  async function boot() {
    if (booted) return;
    if (!token()) return;
    var login = el('login');
    if (login && !login.classList.contains('hide')) return;
    try { await load(); } catch (e) { return; }
    booted = true;
    renderAll();
  }

  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    boot().then(function () { if (booted) { clearInterval(timer); } });
    if (tries > 60) clearInterval(timer);
  }, 800);

  var style = document.createElement('style');
  style.textContent = '.hub-badge{display:inline-block;min-width:18px;padding:0 5px;margin-inline-start:6px;border-radius:9px;background:#c2410c;color:#fff;font-size:11px;line-height:18px;text-align:center}';
  document.head.appendChild(style);
})();
