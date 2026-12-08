/* Voice Studio — رفع تسجيل خام من الموبايل، سماعه، وحالته. الأصل بيتحفظ زي ما هو. */
(function () {
  'use strict';

  var SB = 'https://pmasbjnnzkfrnqpolnzi.supabase.co';
  var KEY = 'sb_publishable_PdQfhO9DjlIRVieWg7I0-Q_i_L9A2a0';
  var BUCKET = 'voice';

  var V = { projects: [], takes: [], sel: null, busy: false, picked: null, errors: [], plans: [],
    times: (function () { try { return sessionStorage.getItem('studio.showTimes') === '1'; } catch (e) { return false; } })() };

  function el(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function token() {
    try {
      var raw = localStorage.getItem('sb-pmasbjnnzkfrnqpolnzi-auth-token');
      if (!raw) return null;
      var o = JSON.parse(raw);
      return o && o.access_token ? o.access_token : null;
    } catch (e) { return null; }
  }
  function uid() {
    try {
      var raw = localStorage.getItem('sb-pmasbjnnzkfrnqpolnzi-auth-token');
      var o = JSON.parse(raw);
      return (o && o.user && o.user.id) || null;
    } catch (e) { return null; }
  }
  function H(extra) {
    var h = { apikey: KEY, Authorization: 'Bearer ' + token() };
    if (extra) { Object.keys(extra).forEach(function (k) { h[k] = extra[k]; }); }
    return h;
  }
  async function rest(path, opts) {
    var o = opts || {};
    o.headers = H(o.headers || {});
    if (o.body && typeof o.body === 'string') o.headers['Content-Type'] = 'application/json';
    var r = await fetch(SB + '/rest/v1/' + path, o);
    var txt = await r.text();
    if (!r.ok) throw new Error(txt.slice(0, 200) || ('http ' + r.status));
    return txt ? JSON.parse(txt) : null;
  }
  function toast(msg, bad) {
    var t = el('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    if (bad) t.classList.add('warn'); else t.classList.remove('warn');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, 3600);
  }
  function when(ts) {
    if (!ts) return '—';
    var d = new Date(ts), diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'دلوقتي';
    if (diff < 3600) return 'من ' + Math.floor(diff / 60) + ' دقيقة';
    if (diff < 86400) return 'من ' + Math.floor(diff / 3600) + ' ساعة';
    return d.toLocaleDateString('ar-EG');
  }
  function mmss(sec) {
    if (!isFinite(sec) || sec <= 0) return '—';
    var m = Math.floor(sec / 60), s = Math.round(sec % 60);
    if (s === 60) { m++; s = 0; }
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function bytesTxt(b) {
    if (!b) return '—';
    if (b < 1024) return b + ' بايت';
    if (b < 1048576) return (b / 1024).toFixed(0) + ' كيلو';
    return (b / 1048576).toFixed(1) + ' ميجا';
  }
  function stateName(s) {
    return ({ uploaded: 'مرفوع', cleaning: 'بيتجهز', cleaned: 'جاهز',
      transcribing: 'بيتفرغ', transcribed: 'اتفرغ', planning: 'بيتبني خطة', done: 'جاهز للفيديو', failed: 'فشل' })[s] || (s || '—');
  }
  function presetName(p) {
    return ({ natural: 'طبيعي', normal: 'عادي', tight: 'مضغوط' })[p] || p;
  }
  function safeName(n) {
    return String(n || 'take').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 60);
  }

  function kindName(k) {
    return ({ still: 'لقطة ثابتة', camera: 'حركة كاميرا', video: 'فيديو', effect: 'تأثير',
      sound: 'صوت/موسيقى', caption: 'كابشن' })[k] || (k || '—');
  }
  function planHtml(t) {
    var pl = (V.plans || []).filter(function (x) { return x.take_id === t.id; })[0];
    if (!pl) {
      return '<div class="row" style="margin-top:8px"><button class="btn sm" data-vs="plan" data-id="' + esc(t.id) + '">اعمل خطة المونتاج</button>' +
        '<span class="mini">بتتحسب من الصوت نفسه: مكان السكتات، اللي يتقص، واللي يتساب.</span></div>';
    }
    var cuts = (pl.cuts || []).map(function (c, i) {
      return 'قص ' + (i + 1) + ': ' + mmss1(c.start) + ' → ' + mmss1(c.end) + ' (' + Number(c.dur).toFixed(1) + ' ث)';
    }).join(' · ');
    var segs = (pl.segments || []).map(function (x, i) {
      return 'مقطع ' + (i + 1) + ': ' + mmss1(x["in"]) + ' → ' + mmss1(x.out) + ' (' + Number(x.dur).toFixed(1) + ' ث)';
    }).join(' · ');
    var lines = Array.isArray(pl.lines) ? pl.lines : [];
    var rows = lines.map(function (l) {
      return '<div class="row" style="margin-top:6px;align-items:center;gap:6px;flex-wrap:wrap">' +
        '<span class="chip">' + esc(mmss1(l.start)) + ' → ' + esc(mmss1(l.end)) + '</span>' +
        '<span class="chip">' + esc(kindName(l.kind)) + '</span>' +
        '<span class="mini">«' + esc(l.anchor) + '»</span>' +
        '<button class="btn sm" data-vs="delline" data-plan="' + esc(pl.id) + '" data-n="' + esc(l.n) + '">امسح</button>' +
        '</div>';
    }).join('');
    return '<div class="note" style="margin-top:8px"><b>خطة المونتاج</b> · ' + esc(pl.engine || '') +
      '<div style="margin-top:6px">الطول ' + Number(pl.total_s).toFixed(1) + ' ث · كلام ' + Number(pl.speech_s).toFixed(1) +
      ' ث · سكتات ' + Number(pl.silence_s).toFixed(1) + ' ث</div>' +
      (lines.length
        ? '<div style="margin-top:8px"><b>خطة اللقطات</b> <span class="mini">· ' + lines.length + ' سطر · كل سطر مربوط بالكلمة اللي بتتقال فيه</span></div>' + rows
        : '<div style="margin-top:4px">' + esc(segs || '—') + '</div><div style="margin-top:4px">' + esc(cuts || 'مفيش قص') + '</div>') +
      (pl.note ? '<div class="mini" style="margin-top:6px">' + esc(pl.note) + '</div>' : '') +
      '</div>';
  }
  function mmss1(v) {
    var x = Math.max(0, Number(v) || 0);
    var m = Math.floor(x / 60);
    var r = x - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
  }
  function tlHtml(t) {
    var meta = t.transcript_json || {};
    var sil = meta.silences || [];
    if (!sil.length && !t.cleaned_path) return '';
    var total = ((t.duration_ms || 0) / 1000) || meta.duration_s || 1;
    var bars = sil.map(function (x) {
      var left = (x.start / total) * 100;
      var w = ((x.end - x.start) / total) * 100;
      return '<span title="سكتة ' + mmss1(x.start) + ' → ' + mmss1(x.end) + '" style="position:absolute;left:' + left.toFixed(2) + '%;width:' + w.toFixed(2) + '%;top:0;bottom:0;background:#f0b400;opacity:.85"></span>';
    }).join('');
    var lines = sil.map(function (x, i) {
      return 'سكتة ' + (i + 1) + ': ' + mmss1(x.start) + ' → ' + mmss1(x.end) + ' (' + (x.end - x.start).toFixed(1) + ' ثانية)';
    }).join(' · ');
    var cut = '';
    return '<div class="note" style="margin-top:8px"><b>الخط الزمني</b> · الطول ' + mmss1(total) +
      '<div style="position:relative;height:10px;border-radius:6px;background:#1d2733;margin:6px 0;overflow:hidden">' + bars + '</div>' +
      (lines || 'مفيش سكتات طويلة اتلقت') +
      (cut ? '<div style="margin-top:4px">' + cut + '</div>' : '') +
      '</div>';
  }

  async function load() {
    V.errors = [];
    try { V.projects = await rest('projects?select=id,title&order=updated_at.desc'); } catch (e) { V.projects = []; V.errors.push(e.message); }
    var sel = null;
    try { sel = localStorage.getItem('studio.sel'); } catch (e) {}
    if (!sel || !V.projects.some(function (p) { return p.id === sel; })) sel = V.projects.length ? V.projects[0].id : null;
    V.sel = sel;
    try {
      V.takes = await rest('voice_takes?select=*&order=created_at.desc&limit=40');
      try { V.plans = await rest('edit_plans?select=*&order=created_at.desc&limit=40'); } catch (e2) { V.plans = []; }
    } catch (e) { V.takes = []; V.errors.push(e.message); }
  }

  async function signedUrl(path) {
    var r = await fetch(SB + '/storage/v1/object/sign/' + BUCKET + '/' + path, {
      method: 'POST', headers: H({ 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: 3600 })
    });
    var j = await r.json();
    if (!r.ok || !j.signedURL) throw new Error((j && j.message) || 'sign failed');
    return SB + '/storage/v1' + j.signedURL;
  }

  async function probeDuration(file) {
    return await new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var a = new Audio();
      var done = false;
      a.preload = 'metadata';
      a.onloadedmetadata = function () { if (!done) { done = true; resolve(isFinite(a.duration) ? a.duration : 0); URL.revokeObjectURL(url); } };
      a.onerror = function () { if (!done) { done = true; resolve(0); URL.revokeObjectURL(url); } };
      setTimeout(function () { if (!done) { done = true; resolve(isFinite(a.duration) ? a.duration : 0); } }, 6000);
      a.src = url;
    });
  }

  async function upload(file) {
    if (!file || V.busy) return;
    if (!token()) { toast('مش مسجل دخول', true); return; }
    V.busy = true;
    render();
    try {
      var dur = await probeDuration(file);
      var id = uid() || 'owner';
      var path = id + '/' + (V.sel || 'noproj') + '/' + Date.now() + '-' + safeName(file.name || 'take');
      var up = await fetch(SB + '/storage/v1/object/' + BUCKET + '/' + path, {
        method: 'POST',
        headers: H({ 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false' }),
        body: file
      });
      var upTxt = await up.text();
      if (!up.ok) throw new Error('upload ' + up.status + ' ' + upTxt.slice(0, 160));
      await rest('voice_takes', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          project_id: V.sel,
          storage_path: path,
          original_name: file.name || 'take',
          mime: file.type || null,
          bytes: file.size,
          duration_ms: Math.round(dur * 1000),
          status: 'uploaded',
          created_by: uid()
        })
      });
      toast('اترفع. الأصل محفوظ زي ما هو');
      await load();
    } catch (e) {
      toast('فشل الرفع: ' + String(e.message || e).slice(0, 140), true);
    }
    V.busy = false;
    render();
  }

  function wordsHtml(t) {
    var words = Array.isArray(t.words) ? t.words : [];
    if (!words.length) return '<div class="mini" style="margin-top:6px">مفيش توقيتات محفوظة للتسجيل ده.</div>';
    var pl = (V.plans || []).filter(function (x) { return x.take_id === t.id; })[0];
    var groups = [];
    if (pl && Array.isArray(pl.lines) && pl.lines.length) {
      pl.lines.forEach(function (l) {
        var ws = words.filter(function (w) {
          return w.start != null && w.start >= (l.start - 0.01) && w.start < (l.end - 0.01);
        });
        if (ws.length) {
          groups.push({ title: 'سطر ' + l.n + ' · ' + kindName(l.kind) + ' · ' + mmss1(l.start) + ' → ' + mmss1(l.end), words: ws });
        }
      });
      var inGroups = [];
      groups.forEach(function (g) { inGroups = inGroups.concat(g.words); });
      var rest = words.filter(function (w) { return inGroups.indexOf(w) < 0; });
      if (rest.length) groups.push({ title: 'باقي الكلام', words: rest });
    } else {
      for (var i = 0; i < words.length; i += 8) {
        groups.push({ title: 'كلمات ' + (i + 1) + '–' + Math.min(i + 8, words.length), words: words.slice(i, i + 8) });
      }
    }
    return groups.map(function (g) {
      return '<div style="margin-top:8px"><div class="mini">' + esc(g.title) + '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">' +
        g.words.map(function (w) {
          return '<span style="display:inline-block;padding:3px 7px;border:1px solid rgba(255,255,255,.14);border-radius:7px">' +
            '<span>' + esc(w.w) + '</span>' +
            '<span style="display:block;font-size:10px;opacity:.72;direction:ltr">' +
            Number(w.start).toFixed(2) + ' → ' + Number(w.end).toFixed(2) + '</span></span>';
        }).join('') + '</div></div>';
    }).join('');
  }

  function transcriptHtml(t) {
    if (!t.transcript) {
      if (t.status === 'transcribing') {
        return '<div class="note" style="margin-top:8px"><b>التفريغ</b> · بيتفرغ دلوقتي. الـworker بياخد التسجيل في أول دورة ليه.</div>';
      }
      return '<div class="row" style="margin-top:8px"><button class="btn sm" data-vs="transcribe" data-id="' + esc(t.id) + '">فرّغ التسجيل</button>' +
        '<span class="mini">تفريغ مجاني على الـworker: توقيت لكل كلمة، والكلمات بتتظبط على السكربت بتاع المشروع.</span></div>';
    }
    var words = Array.isArray(t.words) ? t.words : [];
    var st = t.align_stats || {};
    var onScript = t.transcript_source === 'script';
    var last = words.length ? words[words.length - 1] : null;
    var chips = [];
    if (words.length) chips.push(words.length + ' كلمة');
    if (words.length && last && last.end != null) chips.push('لحد ' + mmss(last.end));
    if (onScript && st.coverage != null) chips.push('متطابق مع السكربت ' + Math.round(st.coverage * 100) + '%');
    if (t.transcript_source === 'agent') chips.push('مصحّح من وكيل الاستوديو');
    else if (onScript) chips.push('الكتابة من السكربت');
    else chips.push('مسودة من الصوت · محتاجة تصحيح قبل الكابشن');
    return '<div class="note" style="margin-top:8px"><b>التفريغ</b> · ' +
      esc(t.transcript_engine === 'agent-read' ? 'وكيل الاستوديو' : (t.transcript_engine || '—')) +
      '<div class="chips" style="margin-top:6px">' +
      chips.map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('') +
      '</div>' +
      '<div class="row" style="margin-top:8px"><button class="btn sm" data-vs="toggletimes" data-id="' + esc(t.id) + '">' +
      (V.times ? 'اقفل التوقيتات' : 'التوقيتات') + '</button>' +
      '<span class="mini">توقيت كل كلمة، بداية ونهاية، بالسانية.</span></div>' +
      (V.times ? wordsHtml(t) : '') +
      '<div style="margin-top:8px;line-height:1.9">' + esc(t.transcript) + '</div>' +
      (onScript && t.transcript_raw && t.transcript_raw !== t.transcript
        ? '<div class="mini" style="margin-top:8px">اللي السمع سمعه: ' + esc(String(t.transcript_raw).slice(0, 220)) + '</div>'
        : '') +
      '<div class="row" style="margin-top:8px"><button class="btn sm" data-vs="transcribe" data-id="' + esc(t.id) + '">أعد التفريغ</button></div>' +
      '</div>';
  }

  function render() {
    var box = el('tab-voice');
    if (!box) return;
    var opts = V.projects.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === V.sel ? ' selected' : '') + '>' + esc(p.title || 'بدون عنوان') + '</option>';
    }).join('');

    var html = '<h2 class="sec">Voice Studio</h2>' +
      '<div class="card"><div class="nm">ارفع تسجيل خام</div>' +
      '<div class="mini" style="margin-top:6px">WAV أو MP3 أو M4A من الموبايل. ارفع الخام زي ما هو وسيبه — التنضيف وقص السكتات بيحصلوا لوحدهم وقت تجميع الفيديو.</div>' +
      '<label class="lbl" style="margin-top:10px">المشروع</label><select id="vs_proj">' + (opts || '<option value="">مفيش مشاريع</option>') + '</select>' +
      '<div class="row" style="margin-top:12px">' +
      '<label class="btn pri" for="vs_cam" style="text-align:center">سجّل دلوقتي</label>' +
      '<label class="btn" for="vs_file" style="text-align:center">اختار ملف</label>' +
      '</div>' +
      '<input id="vs_cam" type="file" accept="audio/*" capture="microphone" style="display:none">' +
      '<input id="vs_file" type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.aac,.webm" style="display:none">' +
      (V.busy ? '<div class="note">بيرفع الملف… سيب الصفحة مفتوحة</div>' : '') +
      (V.picked ? '<div class="note">الملف: ' + esc(V.picked) + '</div>' : '') +
      '</div>';

    if (V.errors.length) html += '<div class="card"><div class="note warn">' + esc(V.errors.slice(0, 2).join(' | ')) + '</div></div>';

    var mine = V.takes.filter(function (t) { return !V.sel || t.project_id === V.sel; });
    html += '<h2 class="sec">تسجيلات المشروع <span class="mini">· ' + mine.length + '</span></h2>';
    if (!mine.length) {
      html += '<div class="card"><div class="empty">مفيش تسجيلات على المشروع ده. ارفع أول تسجيل من الكارت فوق.</div></div>';
    } else {
      mine.forEach(function (t) {
        html += '<div class="card" data-take="' + esc(t.id) + '">' +
          '<div class="nm">' + esc(t.original_name || 'تسجيل') + '</div>' +
          '<div class="chips" style="margin-top:8px">' +
          '<span class="chip">' + esc(mmss((t.duration_ms || 0) / 1000)) + '</span>' +
          '<span class="chip">' + esc(bytesTxt(t.bytes)) + '</span>' +
          '<span class="chip' + (t.status === 'failed' ? ' st-failed' : (t.status === 'cleaned' || t.status === 'done' ? ' st-done' : ' st-pending')) + '">' + esc(stateName(t.status)) + '</span>' +
          '<span class="chip">' + esc(when(t.created_at)) + '</span>' +
          '</div>' +
          '<div id="vs_player_' + esc(t.id) + '" style="margin-top:10px"><button class="btn sm" data-vs="play" data-id="' + esc(t.id) + '">شغّل الأصل</button></div>' +
          planHtml(t) +
          tlHtml(t) +
          transcriptHtml(t) +
          (t.error ? '<div class="note warn" style="margin-top:8px">' + esc(String(t.error).slice(0, 200)) + '</div>' : '') +
          '</div>';
      });
    }

    html += '<div class="card"><div class="note">الخطوة عندك خطوة واحدة: ارفع التسجيل. بعد كده الخطة بتتحسب من الصوت، والسكتات بتتقص وقت تجميع الفيديو، والأصل بيتحفظ زي ما هو.</div></div>';

    box.innerHTML = html;
  }

  document.addEventListener('change', function (e) {
    if (!e.target) return;
    if (e.target.id === 'vs_cam' || e.target.id === 'vs_file') {
      var f = e.target.files && e.target.files[0];
      if (f) { V.picked = f.name + ' · ' + bytesTxt(f.size); upload(f); }
      return;
    }
    if (e.target.id === 'vs_proj') {
      V.sel = e.target.value || null;
      try { localStorage.setItem('studio.sel', V.sel || ''); } catch (err) {}
      render();
    }
  });

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-vs]') : null;
    if (!t) return;
    var id = t.getAttribute('data-id');
    var take = V.takes.filter(function (x) { return x.id === id; })[0];
    if (!take) return;
    if (t.getAttribute('data-vs') === 'playclean') {
      if (!take.cleaned_path) return;
      t.disabled = true;
      signedUrl(take.cleaned_path).then(function (u) {
        var box = el('vs_clean_player_' + id);
        if (box) box.innerHTML = '<audio controls autoplay style="width:100%" src="' + esc(u) + '"></audio>';
      }).catch(function (err) {
        t.disabled = false;
        toast('مش قادر أفتح الملف: ' + String(err.message || err).slice(0, 120), true);
      });
      return;
    }
    if (t.getAttribute('data-vs') === 'play') {
      t.disabled = true;
      signedUrl(take.storage_path).then(function (u) {
        var box = el('vs_player_' + id);
        if (box) box.innerHTML = '<audio controls autoplay style="width:100%" src="' + esc(u) + '"></audio>';
      }).catch(function (err) {
        t.disabled = false;
        toast('مش قادر أفتح الملف: ' + String(err.message || err).slice(0, 120), true);
      });
      return;
    }
    if (t.getAttribute('data-vs') === 'plan') {
      var psel = el('vs_preset_' + id);
      var ppreset = psel ? psel.value : 'normal';
      t.disabled = true;
      rest('commands', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          kind: 'edit_plan',
          project_id: take.project_id,
          label: 'خطة مونتاج ' + (take.original_name || 'تسجيل'),
          payload: { take_id: id, preset: ppreset },
          status: 'queued'
        })
      }).then(function () {
        return rest('voice_takes?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'planning' })
        });
      }).then(function () {
        toast('خطة المونتاج في الطابور. الـworker بيحسبها من الصوت.');
        return load();
      }).then(function () { render(); }).catch(function (err) {
        t.disabled = false;
        toast('مش قادر أطلب الخطة: ' + String(err.message || err).slice(0, 120), true);
      });
      return;
    }
    if (t.getAttribute('data-vs') === 'delline') {
      var planId = t.getAttribute('data-plan');
      var n = Number(t.getAttribute('data-n'));
      var pl = (V.plans || []).filter(function (x) { return x.id === planId; })[0];
      if (!pl) return;
      t.disabled = true;
      var left = (pl.lines || []).filter(function (l) { return Number(l.n) !== n; });
      rest('edit_plans?id=eq.' + encodeURIComponent(planId), {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ lines: left, updated_at: new Date().toISOString() })
      }).then(function () {
        toast('اتمسح السطر ' + n + '. الباقي ' + left.length + ' سطر.');
        return load();
      }).then(function () { render(); }).catch(function (err) {
        t.disabled = false;
        toast('مش قادر أمسح السطر: ' + String(err.message || err).slice(0, 120), true);
      });
      return;
    }
    if (t.getAttribute('data-vs') === 'toggletimes') {
      V.times = !V.times;
      try { sessionStorage.setItem('studio.showTimes', V.times ? '1' : '0'); } catch (e) {}
      render();
      return;
    }
    if (t.getAttribute('data-vs') === 'transcribe') {
      t.disabled = true;
      rest('commands', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          kind: 'transcribe',
          project_id: take.project_id,
          label: 'تفريغ ' + (take.original_name || 'تسجيل'),
          payload: { take_id: id },
          status: 'queued'
        })
      }).then(function () {
        return rest('voice_takes?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'transcribing', error: null })
        });
      }).then(function () {
        toast('التفريغ في الطابور. الـworker بياخده في الدورة الجاية (كل 5 دقايق).');
        return load();
      }).then(function () { render(); }).catch(function (err) {
        t.disabled = false;
        toast('مش قادر أطلب التفريغ: ' + String(err.message || err).slice(0, 120), true);
      });
      return;
    }
    if (t.getAttribute('data-vs') === 'clean') {
      var presetEl = el('vs_preset_' + id);
      var preset = presetEl ? presetEl.value : 'normal';
      t.disabled = true;
      rest('commands', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          kind: 'audio_clean',
          project_id: take.project_id,
          label: 'تنضيف ' + (take.original_name || 'تسجيل') + ' · ' + presetName(preset),
          payload: { take_id: id, preset: preset },
          status: 'queued'
        })
      }).then(function () {
        return rest('voice_takes?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'cleaning' })
        });
      }).then(function () {
        toast('الأمر اتحفظ في الطابور. التنفيذ بيحصل في الدورة الجاية (كل 5 دقايق).');
        return load();
      }).then(function () { render(); }).catch(function (err) {
        t.disabled = false;
        toast('فشل الطلب: ' + String(err.message || err).slice(0, 140), true);
      });
    }
  });

  var booted = false;
  async function boot() {
    if (booted) return;
    if (!token()) return;
    var login = el('login');
    if (login && !login.classList.contains('hide')) return;
    if (!el('tab-voice')) return;
    try { await load(); } catch (e) { return; }
    booted = true;
    render();
  }

  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    boot().then(function () { if (booted) clearInterval(timer); });
    if (tries > 60) clearInterval(timer);
  }, 800);
})();
