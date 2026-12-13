/* Schedule Scanner — screens, review/edit, and the Today / Week / Courses views. Data lives in localStorage
   (and, inside the Android app, is also handed to the native side for reminders and the widget). */
(function () {
  'use strict';

  var KEY = 'schedscan-v1';
  var Native = window.AndroidApp || null;
  var STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 0c.6 6.4 5.6 11.4 12 12-6.4.6-11.4 5.6-12 12-.6-6.4-5.6-11.4-12-12C6.4 11.4 11.4 6.4 12 0z"/></svg>';
  var XICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var PALETTE = window.SchedScan.PALETTE;
  var body = document.body;
  var $ = function (id) { return document.getElementById(id); };
  var mq = window.matchMedia('(max-width: 760px)');

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fmt(h, withAmPm) {
    var hr = Math.floor(h + 1e-9), mn = Math.round((h - hr) * 60);
    var ap = hr >= 12 && hr < 24 ? 'PM' : 'AM', h12 = hr % 12 || 12;
    return h12 + ':' + (mn < 10 ? '0' : '') + mn + (withAmPm === false ? '' : ' ' + ap);
  }
  function range(s, e) { var same = (s >= 12) === (e >= 12); return fmt(s, !same) + '–' + fmt(e); }
  function dur(h) { return (Math.round(h * 10) / 10) + 'h'; }
  function toHHMM(min) { if (min == null || isNaN(min)) return ''; var h = Math.floor(min / 60), m = min % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
  function fromHHMM(v) { var m = /^(\d{1,2}):(\d{2})/.exec(v || ''); return m ? +m[1] * 60 + +m[2] : null; }
  function parseDate(s, endOfDay) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], endOfDay ? 23 : 0, endOfDay ? 59 : 0) : null; }
  function shortDate(s) { var d = parseDate(s); return d ? MONTHS[d.getMonth()] + ' ' + d.getDate() : ''; }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }

  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ============================================================ storage */

  function loadSchedule() {
    var raw = null;
    if (Native && Native.loadSchedule) { try { raw = Native.loadSchedule(); } catch (e) {} }
    if (!raw) raw = store(KEY);
    try { var s = raw ? JSON.parse(raw) : null; return s && s.courses ? s : null; } catch (e) { return null; }
  }
  function saveSchedule(s) {
    var json = JSON.stringify(s);
    store(KEY, json);
    if (Native && Native.saveSchedule) {
      var payload = {
        title: s.title, term: s.term,
        courses: s.courses.map(function (c) { return { id: c.id, short: c.short, code: c.code, title: c.title, section: c.section, color: c.color }; }),
        blocks: window.SchedScan.blocks(s)
      };
      try { Native.saveSchedule(json, JSON.stringify(payload)); } catch (e) {}
    }
  }
  function clearSchedule() {
    store(KEY, null);
    if (Native && Native.saveSchedule) { try { Native.saveSchedule('', ''); } catch (e) {} }
  }

  /* ============================================================ screens */

  var schedule = loadSchedule();
  var photo = null;          // { file, url, rotate }
  var draft = null, reviewMode = 'scan', dirty = false;

  function show(name) {
    body.dataset.screen = name;
    window.scrollTo(0, 0);
  }
  function backFromFlow() {
    if (body.dataset.screen === 'review') { confirmLeaveReview(); return; }
    if (body.dataset.screen === 'scanning') return;      // finishes on its own
    show(schedule ? 'app' : 'welcome');
  }
  document.querySelectorAll('[data-back]').forEach(function (b) { b.addEventListener('click', backFromFlow); });

  // photo pickers (welcome, preview, failure card, menu)
  document.addEventListener('change', function (e) {
    var inp = e.target;
    if (!inp.matches || !inp.matches('input[data-pick]')) return;
    var f = inp.files && inp.files[0];
    inp.value = '';
    if (!f) return;
    closeSheet();
    if (photo && photo.url) URL.revokeObjectURL(photo.url);
    photo = { file: f, url: URL.createObjectURL(f), rotate: 0 };
    $('photoImg').src = photo.url; $('scanImg').src = photo.url; $('viewerImg').src = photo.url;
    applyRotation();
    show('preview');
  });
  function applyRotation() {
    var t = 'rotate(' + photo.rotate + 'deg)';
    $('photoImg').style.transform = t; $('scanImg').style.transform = t; $('viewerImg').style.transform = '';
    $('photoBox').classList.toggle('sideways', photo.rotate % 180 !== 0);
  }
  $('rotL').addEventListener('click', function () { photo.rotate = (photo.rotate + 270) % 360; applyRotation(); });
  $('scanBtn').addEventListener('click', startScan);
  $('failRotate').addEventListener('click', function () { photo.rotate = (photo.rotate + 90) % 360; applyRotation(); startScan(); });
  $('failManual').addEventListener('click', function () { openReview(blankDraft(), 'manual'); });
  $('manualBtn').addEventListener('click', function () { openReview(blankDraft(), 'manual'); });

  function startScan() {
    show('scanning');
    $('progressCard').hidden = false; $('failCard').hidden = true;
    $('stepLbl').textContent = 'Getting the text reader ready'; $('stepBar').style.width = '2%';
    window.SchedScan.scanImage(photo.file, {
      rotate: photo.rotate,
      onStep: function (label, f) { $('stepLbl').textContent = label; $('stepBar').style.width = Math.max(2, Math.round(f * 100)) + '%'; }
    }).then(function (res) {
      var sch = res.schedule, meetings = sch.courses.reduce(function (a, c) { return a + c.meetings.length; }, 0);
      if (!sch.courses.length || !meetings) { scanFailed(res.sawText > 40); return; }
      openReview(fromScan(sch), 'scan');
    }).catch(function (err) {
      console.error(err);
      scanFailed(false, 'The text reader could not start (' + (err && err.message || err) + '). Close the app and try again.');
    });
  }
  function scanFailed(sawText, message) {
    $('progressCard').hidden = true; $('failCard').hidden = false;
    $('failTitle').textContent = message || (sawText ? "Found text, but not a schedule table" : "Couldn't read any text in this photo");
  }

  /* ============================================================ review / edit */

  function semesterName(term) {
    var d = term && parseDate(term.start); if (!d) return 'Class';
    var m = d.getMonth();
    return (m >= 6 && m <= 9) ? '1st Sem' : (m >= 3 && m <= 5 ? 'Summer' : '2nd Sem');
  }
  function schoolYear(term) {
    var d = term && parseDate(term.start); if (!d) return '';
    var y = d.getMonth() >= 5 ? d.getFullYear() : d.getFullYear() - 1;
    return 'SY ' + y + '–' + (y + 1);
  }
  function fromScan(sch) {
    return {
      version: 1,
      title: semesterName(sch.term) + ' Schedule',
      subtitle: schoolYear(sch.term),
      term: sch.term,
      totalUnits: sch.totalUnits,
      unitsMismatch: sch.unitsMismatch,
      courses: sch.courses.map(function (c) {
        return { id: c.id, short: c.short, code: c.code, title: c.title, section: c.section, units: c.units, color: c.color, flags: c.flags.slice(),
          meetings: c.meetings.map(function (m) { return { day: m.day, start: m.start, end: m.end, room: m.room, flags: m.flags.slice() }; }) };
      })
    };
  }
  function blankCourse(i) {
    return { id: 'c' + Date.now().toString(36) + i, short: '', code: '', title: '', section: '', units: null, color: PALETTE[i % PALETTE.length], flags: [],
      meetings: [{ day: 1, start: 8 * 60 + 30, end: 9 * 60 + 30, room: '', flags: [] }] };
  }
  function blankDraft() {
    return { version: 1, title: 'My Schedule', subtitle: '', term: null, courses: [blankCourse(0)] };
  }

  function openReview(d, mode) {
    draft = d; reviewMode = mode; dirty = mode !== 'edit';
    $('rvTitle').textContent = mode === 'edit' ? 'Edit schedule' : (mode === 'manual' ? 'Enter your schedule' : 'Check your schedule');
    $('viewPhoto').hidden = !(photo && mode === 'scan');
    $('fTitle').value = draft.title || ''; $('fSub').value = draft.subtitle || '';
    $('fStart').value = draft.term ? draft.term.start : ''; $('fEnd').value = draft.term ? draft.term.end : '';
    recheck();
    renderReview();
    show('review');
  }

  var COURSE_MSG = {
    code: "Course code couldn't be read. Type it from your form.",
    'code?': 'Check the course code; parts of it were blurry.',
    section: "Section couldn't be read.",
    'section?': 'Section was rebuilt from a blurry reading. Check it.',
    units: "Units couldn't be read.",
    title: "Course title couldn't be read.",
    meetings: 'No class times found for this course. Add them below.'
  };
  var MEET_MSG = {
    fixed: 'Time auto-corrected (6 and 8 look alike in photos). Check it.',
    start: 'Start time was unclear in the photo.',
    end: 'End time was unclear in the photo.',
    day: 'Day was unclear in the photo.',
    room: 'Room was unclear in the photo.',
    time: 'Ends before it starts.',
    overlap: 'Overlaps another class.'
  };
  var FIELD_FLAGS = { code: ['code', 'code?'], section: ['section', 'section?'], units: ['units'], title: ['title'], short: [] };
  var MEET_FIELD_FLAGS = { day: ['day', 'overlap'], start: ['start', 'fixed', 'time', 'overlap'], end: ['end', 'fixed', 'time', 'overlap'], room: ['room'] };
  function has(flags, list) { return list.some(function (f) { return flags.indexOf(f) >= 0; }); }

  // re-derive the checks that depend on values (time order, overlaps)
  function recheck() {
    var all = [];
    draft.courses.forEach(function (c) {
      c.meetings.forEach(function (m) {
        m.flags = m.flags.filter(function (f) { return f !== 'time' && f !== 'overlap'; });
        if (m.start == null || m.end == null || m.end <= m.start) m.flags.push('time');
        all.push({ c: c, m: m });
      });
    });
    for (var i = 0; i < all.length; i++) for (var j = i + 1; j < all.length; j++) {
      var a = all[i].m, b = all[j].m;
      if (a.day == null || a.day !== b.day || a.start == null || b.start == null) continue;
      if (a.start < b.end && b.start < a.end) { if (a.flags.indexOf('overlap') < 0) a.flags.push('overlap'); if (b.flags.indexOf('overlap') < 0) b.flags.push('overlap'); }
    }
  }
  function openItems() {
    var n = 0;
    draft.courses.forEach(function (c) {
      n += c.flags.length;
      c.meetings.forEach(function (m) { n += m.flags.length ? 1 : 0; });
    });
    return n;
  }
  function renderBanner() {
    var n = openItems(), b = $('rvBanner');
    var courses = draft.courses.length, meets = draft.courses.reduce(function (a, c) { return a + c.meetings.length; }, 0);
    var units = draft.courses.reduce(function (a, c) { return a + (+c.units || 0); }, 0);
    var head = courses + ' course' + (courses === 1 ? '' : 's') + ' · ' + meets + ' class time' + (meets === 1 ? '' : 's') + (units ? ' · ' + units + ' units' : '');
    var extra = '';
    if (reviewMode === 'scan' && draft.totalUnits && units !== draft.totalUnits) extra = ' The form says ' + draft.totalUnits + ' units in total; a course may be missing.';
    b.classList.toggle('ok', n === 0 && !extra);
    $('rvBannerText').textContent = n
      ? head + '. ' + n + ' thing' + (n === 1 ? '' : 's') + ' to double-check, highlighted below.' + extra + (photo && reviewMode === 'scan' ? ' Compare with your photo.' : '')
      : head + '. ' + (reviewMode === 'scan' ? 'Everything read cleanly, but give it a quick look.' : 'Looks good.') + extra;
  }

  function dayOptions(sel) {
    var order = [1, 2, 3, 4, 5, 6, 0], h = sel == null ? '<option value="" selected>?</option>' : '';
    order.forEach(function (d) { h += '<option value="' + d + '"' + (d === sel ? ' selected' : '') + '>' + DAYS[d] + '</option>'; });
    return h;
  }
  function renderReview() {
    renderBanner();
    var h = '';
    draft.courses.forEach(function (c, i) {
      var msgs = c.flags.map(function (f) { return COURSE_MSG[f]; }).filter(Boolean);
      h += '<article class="rc card" data-i="' + i + '" style="--c:' + esc(c.color) + '">' +
        '<div class="rc-head"><button type="button" class="sw" data-act="color" aria-label="Change color"></button>' +
        '<input data-f="short" value="' + esc(c.short) + '" placeholder="Short name, e.g. ' + esc(window.SchedScan.shortName(c.title) || 'IAS') + '" maxlength="24" aria-label="Short name"></div>' +
        '<div class="fields">' +
          fld('Code', 'code', c.code, c.flags, 'MATH 101') + fld('Section', 'section', c.section, c.flags, 'A1') +
          fld('Units', 'units', c.units == null ? '' : c.units, c.flags, '3', 'inputmode="decimal"') +
          '<label class="fld wide"><span>Title</span><input data-f="title" value="' + esc(c.title) + '" placeholder="Course title"' + (has(c.flags, FIELD_FLAGS.title) ? ' class="warn"' : '') + '></label>' +
        '</div>' +
        msgs.map(function (m) { return '<div class="rc-msg">' + esc(m) + '</div>'; }).join('') +
        '<div class="mt"><div class="mt-row hdr"><span>Day</span><span>Start</span><span>End</span><span>Room</span><span></span></div>' +
        c.meetings.map(function (m, j) {
          var notes = m.flags.map(function (f) { return MEET_MSG[f]; }).filter(Boolean);
          var hard = m.flags.indexOf('time') >= 0 || m.flags.indexOf('overlap') >= 0;
          var cls = function (k) { return has(m.flags, MEET_FIELD_FLAGS[k]) ? (hard && k !== 'room' && k !== 'day' ? ' class="bad"' : ' class="warn"') : ''; };
          return '<div class="mt-row" data-j="' + j + '">' +
            '<select data-mf="day" aria-label="Day"' + cls('day') + '>' + dayOptions(m.day) + '</select>' +
            '<input type="time" data-mf="start" value="' + toHHMM(m.start) + '" aria-label="Start"' + cls('start') + '>' +
            '<input type="time" data-mf="end" value="' + toHHMM(m.end) + '" aria-label="End"' + cls('end') + '>' +
            '<input class="room' + (has(m.flags, MEET_FIELD_FLAGS.room) ? ' warn' : '') + '" data-mf="room" value="' + esc(m.room) + '" placeholder="Room" aria-label="Room">' +
            '<button type="button" class="x" data-act="delMeet" aria-label="Remove this class time">' + XICON + '</button>' +
            '</div>' + (notes.length ? '<div class="mt-note ' + (hard ? 'b' : 'w') + '">' + esc(notes.join(' ')) + '</div>' : '');
        }).join('') + '</div>' +
        '<div class="rc-foot"><button type="button" class="btn small" data-act="addMeet">+ Class time</button>' +
          '<span style="display:flex;gap:8px">' + (openFlags(c) ? '<button type="button" class="btn small" data-act="ok">Looks right</button>' : '') +
          '<button type="button" class="btn small danger" data-act="delCourse">Remove course</button></span></div>' +
        '</article>';
    });
    $('rvList').innerHTML = h || '<div class="empty">No courses yet. Add one below.</div>';
  }
  function openFlags(c) {
    return c.flags.length || c.meetings.some(function (m) { return m.flags.some(function (f) { return f !== 'time' && f !== 'overlap'; }); });
  }
  function fld(label, key, val, flags, ph, extra) {
    return '<label class="fld"><span>' + label + '</span><input data-f="' + key + '" value="' + esc(val) + '" placeholder="' + ph + '" ' + (extra || '') +
      (has(flags, FIELD_FLAGS[key]) ? ' class="warn"' : '') + '></label>';
  }

  var rvList = $('rvList');
  rvList.addEventListener('input', function (e) {
    var t = e.target, card = t.closest('.rc'); if (!card) return;
    var c = draft.courses[+card.dataset.i]; dirty = true;
    if (t.dataset.f) {
      var k = t.dataset.f, v = t.value;
      c[k] = k === 'units' ? (v.trim() === '' || isNaN(+v) ? null : +v) : (k === 'code' || k === 'section' ? v.toUpperCase() : v);
      c.flags = c.flags.filter(function (f) { return FIELD_FLAGS[k].indexOf(f) < 0; });
      if (k === 'title' && !c.short) card.querySelector('[data-f="short"]').placeholder = 'Short name, e.g. ' + (window.SchedScan.shortName(v) || 'IAS');
      t.classList.remove('warn');
      updateCardMessages(card, c);
    } else if (t.dataset.mf === 'room') {
      var m = c.meetings[+t.closest('.mt-row').dataset.j];
      m.room = t.value.toUpperCase();
      m.flags = m.flags.filter(function (f) { return f !== 'room'; });
      t.classList.remove('warn');
      var note = t.closest('.mt-row').nextElementSibling;
      if (note && note.classList.contains('mt-note')) {
        var txt = m.flags.map(function (f) { return MEET_MSG[f]; }).filter(Boolean).join(' ');
        if (txt) note.textContent = txt; else note.remove();
      }
    }
    renderBanner();
  });
  rvList.addEventListener('change', function (e) {
    var t = e.target, row = t.closest('.mt-row'); if (!row || !t.dataset.mf || t.dataset.mf === 'room') return;
    var c = draft.courses[+t.closest('.rc').dataset.i], m = c.meetings[+row.dataset.j], k = t.dataset.mf;
    if (k === 'day') m.day = t.value === '' ? null : +t.value;
    else m[k] = fromHHMM(t.value);
    m.flags = m.flags.filter(function (f) { return MEET_FIELD_FLAGS[k].indexOf(f) < 0; });
    dirty = true; recheck(); renderReview();
  });
  rvList.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]'); if (!b) return;
    var card = b.closest('.rc'), i = +card.dataset.i, c = draft.courses[i];
    dirty = true;
    switch (b.dataset.act) {
      case 'addMeet':
        var last = c.meetings[c.meetings.length - 1];
        c.meetings.push(last ? { day: last.day, start: last.end, end: last.end + 60, room: last.room, flags: [] } : { day: 1, start: 510, end: 570, room: '', flags: [] });
        break;
      case 'delMeet': c.meetings.splice(+b.closest('.mt-row').dataset.j, 1); break;
      case 'delCourse': draft.courses.splice(i, 1); break;
      case 'ok':
        c.flags = [];
        c.meetings.forEach(function (m) { m.flags = m.flags.filter(function (f) { return f === 'time' || f === 'overlap'; }); });
        break;
      case 'color': pickColor(c); return;
    }
    recheck(); renderReview();
  });
  function updateCardMessages(card, c) {
    card.querySelectorAll('.rc-msg').forEach(function (n) { n.remove(); });
    var anchor = card.querySelector('.mt');
    c.flags.forEach(function (f) { if (!COURSE_MSG[f]) return; var d = document.createElement('div'); d.className = 'rc-msg'; d.textContent = COURSE_MSG[f]; card.insertBefore(d, anchor); });
  }
  $('addCourse').addEventListener('click', function () {
    draft.courses.push(blankCourse(draft.courses.length)); dirty = true; recheck(); renderReview();
    var cards = rvList.querySelectorAll('.rc'); var last = cards[cards.length - 1];
    if (last) { last.scrollIntoView({ behavior: 'smooth', block: 'center' }); last.querySelector('[data-f="short"]').focus({ preventScroll: true }); }
  });
  ['fTitle', 'fSub', 'fStart', 'fEnd'].forEach(function (id) { $(id).addEventListener('input', function () { dirty = true; }); });

  function pickColor(c) {
    openSheet('<h3>Course color</h3><div class="colors">' + PALETTE.map(function (p) {
      return '<button type="button" style="--c:' + p + '" data-c="' + p + '" aria-pressed="' + (p === c.color) + '" aria-label="Color ' + p + '"></button>';
    }).join('') + '</div>', function (e) {
      var b = e.target.closest('[data-c]'); if (!b) return;
      c.color = b.dataset.c; closeSheet(); renderReview();
    });
  }

  $('saveBtn').addEventListener('click', function () {
    recheck();
    var errs = [];
    draft.title = $('fTitle').value.trim() || 'My Schedule';
    draft.subtitle = $('fSub').value.trim();
    var s = $('fStart').value, e = $('fEnd').value;
    if (s && e && e < s) errs.push('The term ends before it starts.');
    draft.term = s && e ? { start: s, end: e } : null;
    if (!draft.courses.length) errs.push('Add at least one course.');
    draft.courses.forEach(function (c, i) {
      var name = c.short || c.title || c.code || 'Course ' + (i + 1);
      if (!c.short && !c.title && !c.code) errs.push('Course ' + (i + 1) + ' needs a name.');
      c.meetings.forEach(function (m) {
        if (m.day == null) errs.push(name + ': pick a day for each class time.');
        if (m.flags.indexOf('time') >= 0) errs.push(name + ': a class ends before it starts.');
      });
    });
    if (errs.length) {
      openSheet('<h3>Fix these first</h3><ul class="err-list">' + errs.filter(function (x, i, a) { return a.indexOf(x) === i; }).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') +
        '</ul><button type="button" class="btn center" data-close>OK</button>');
      return;
    }
    var left = openItems() - draft.courses.reduce(function (a, c) { return a + c.meetings.filter(function (m) { return m.flags.indexOf('overlap') >= 0 && m.flags.length === 1; }).length; }, 0);
    if (left > 0) {
      openSheet('<h3>' + left + ' highlighted item' + (left === 1 ? '' : 's') + ' not checked</h3><p>Highlighted fields may have been misread from the photo. Save anyway?</p>' +
        '<button type="button" class="btn primary center" data-go>Save anyway</button><button type="button" class="btn center" data-close>Keep checking</button>',
        function (ev) { if (ev.target.closest('[data-go]')) { closeSheet(); commit(); } });
      return;
    }
    commit();
  });
  function commit() {
    var s = clone(draft);
    delete s.unitsMismatch;
    s.courses.forEach(function (c, i) {
      delete c.flags;
      c.short = (c.short || '').trim() || window.SchedScan.shortName(c.title) || c.code || 'Course ' + (i + 1);
      c.code = (c.code || '').trim(); c.title = (c.title || '').trim(); c.section = (c.section || '').trim();
      if (!c.id) c.id = 'c' + i;
      c.meetings.forEach(function (m) { delete m.flags; m.room = (m.room || '').trim(); });
      c.meetings.sort(function (a, b) { return a.day - b.day || a.start - b.start; });
    });
    s.savedAt = new Date().toISOString();
    schedule = s;
    saveSchedule(s);
    draft = null; dirty = false;
    renderApp();
    show('app'); setTab('today');
    toast(Native ? 'Saved. Class reminders are on.' : 'Schedule saved.');
  }

  function confirmLeaveReview() {
    if (!dirty) { show(schedule ? 'app' : 'welcome'); return; }
    openSheet('<h3>' + (reviewMode === 'edit' ? 'Discard your changes?' : 'Discard this scan?') + '</h3><p>' +
      (reviewMode === 'edit' ? 'Your saved schedule stays as it was.' : 'You can scan again any time.') + '</p>' +
      '<button type="button" class="btn danger center" data-go>Discard</button><button type="button" class="btn center" data-close>Keep editing</button>',
      function (e) { if (e.target.closest('[data-go]')) { closeSheet(); dirty = false; draft = null; show(schedule ? 'app' : 'welcome'); } });
  }

  /* photo viewer */
  $('viewPhoto').addEventListener('click', function () {
    $('viewerImg').style.transform = 'rotate(' + photo.rotate + 'deg)';
    $('viewerBody').classList.toggle('fit', photo.rotate % 180 === 0 ? false : true);
    $('viewer').hidden = false;
  });
  $('viewerClose').addEventListener('click', function () { $('viewer').hidden = true; });
  $('viewerFit').addEventListener('click', function () { var b = $('viewerBody'); b.classList.toggle('fit'); $('viewerFit').textContent = b.classList.contains('fit') ? 'Zoom' : 'Fit'; });

  /* sheets */
  var sheetHandler = null;
  function openSheet(html, onClick) { $('sheetBody').innerHTML = html; sheetHandler = onClick || null; $('sheet').hidden = false; }
  function closeSheet() { $('sheet').hidden = true; sheetHandler = null; }
  $('sheet').addEventListener('click', function (e) {
    if (e.target === $('sheet') || e.target.closest('[data-close]')) { closeSheet(); return; }
    if (sheetHandler) sheetHandler(e);
  });

  /* app menu */
  document.querySelectorAll('[data-menu]').forEach(function (b) {
    b.addEventListener('click', function () {
      openSheet('<h3>' + esc(schedule.title) + '</h3>' +
        '<button type="button" class="btn" data-a="edit"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>Edit schedule</button>' +
        '<label class="btn filebtn"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.7l1.3-2h5l1.3 2h1.7A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><circle cx="12" cy="12.5" r="3.5"/></svg>Scan a new photo<input type="file" accept="image/*" data-pick></label>' +
        '<button type="button" class="btn danger" data-a="del"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>Delete schedule</button>',
        function (e) {
          var a = e.target.closest('[data-a]'); if (!a) return;
          if (a.dataset.a === 'edit') {
            closeSheet();
            var d = clone(schedule); d.courses.forEach(function (c) { c.flags = []; c.meetings.forEach(function (m) { m.flags = []; }); });
            openReview(d, 'edit');
          } else if (a.dataset.a === 'del') {
            openSheet('<h3>Delete this schedule?</h3><p>Reminders and the widget will stop until you scan or enter a new one.</p>' +
              '<button type="button" class="btn danger center" data-go>Delete</button><button type="button" class="btn center" data-close>Cancel</button>',
              function (ev) { if (ev.target.closest('[data-go]')) { closeSheet(); clearSchedule(); schedule = null; show('welcome'); } });
          }
        });
    });
  });

  /* ============================================================ main app views */

  var C = {}, S = [], DAY_ORDER = [], START = 8, END = 17;
  var now, today, tNow, sel = 1;
  function tick() { now = new Date(); today = now.getDay(); tNow = now.getHours() + now.getMinutes() / 60; }
  function hoursOn(d) { return S.filter(function (x) { return x.d === d; }).reduce(function (a, x) { return a + x.e - x.s; }, 0); }
  function totalHours() { return S.reduce(function (a, x) { return a + x.e - x.s; }, 0); }
  function termDates() { var t = schedule.term; return t ? { start: parseDate(t.start), end: parseDate(t.end, true) } : null; }
  function inTerm(date) { var t = termDates(); if (!t || !t.start || !t.end) return true; return date >= new Date(t.start.getFullYear(), t.start.getMonth(), t.start.getDate()) && date <= t.end; }

  function prepare() {
    C = {}; schedule.courses.forEach(function (c) { C[c.id] = c; });
    S = window.SchedScan.blocks(schedule).map(function (b) { return { k: b.course, d: b.day, s: b.start / 60, e: b.end / 60, room: b.room }; });
    var used = {}; S.forEach(function (x) { used[x.d] = 1; });
    DAY_ORDER = [1, 2, 3, 4, 5, 6].concat(used[0] ? [0] : []);
    if (S.length) {
      START = Math.floor(Math.min.apply(null, S.map(function (x) { return x.s; })) * 2) / 2;
      END = Math.ceil(Math.max.apply(null, S.map(function (x) { return x.e; })) * 2) / 2;
      if (END - START < 4) END = START + 4;
    } else { START = 8; END = 17; }
    tick();
    sel = DAY_ORDER.indexOf(today) >= 0 ? today : 1;
  }

  function renderHeader() {
    var units = schedule.courses.reduce(function (a, c) { return a + (+c.units || 0); }, 0);
    $('heroSub').textContent = schedule.subtitle || '';
    $('heroTitle').innerHTML = esc(schedule.title) + '<svg class="spark" viewBox="0 0 24 24" aria-hidden="true" style="display:inline-block;width:.42em;height:.42em;vertical-align:.9em;margin-left:.08em"><path fill="#fff" d="M12 0c.6 6.4 5.6 11.4 12 12-6.4.6-11.4 5.6-12 12-.6-6.4-5.6-11.4-12-12C6.4 11.4 11.4 6.4 12 0z"/></svg>';
    $('barTitle').textContent = schedule.title;
    var f = '';
    if (schedule.term) f += '<div class="fact"><b>' + shortDate(schedule.term.start) + '</b> → <b>' + shortDate(schedule.term.end) + '</b></div>';
    f += '<div class="fact"><b>' + schedule.courses.length + '</b> course' + (schedule.courses.length === 1 ? '' : 's') + '</div>';
    if (units) f += '<div class="fact"><b>' + units + '</b> units</div>';
    f += '<div class="fact"><b>' + (Math.round(totalHours() * 10) / 10) + '</b> hrs / week</div>';
    $('facts').innerHTML = f;
    var uvals = schedule.courses.map(function (c) { return c.units; }).filter(function (u) { return u != null; });
    var same = uvals.length === schedule.courses.length && uvals.every(function (u) { return u === uvals[0]; });
    $('unitsLine').textContent = units ? (same && uvals.length > 1 ? uvals[0] + ' units each · ' + units + ' total' : units + ' units total') : schedule.courses.length + ' courses';
    var first = DAY_ORDER[0], last = DAY_ORDER[DAY_ORDER.length - 1];
    $('ttRange').textContent = DAYS[first] + ' – ' + DAYS[last] + ' · ' + fmt(START) + ' – ' + fmt(END);
    document.title = schedule.title;
    renderOrbit();
  }

  function renderOrbit() {
    var svg = '<defs><radialGradient id="pl" cx="38%" cy="35%" r="70%"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#ff2e44"/><stop offset=".75" stop-color="#fa2e40"/><stop offset="1" stop-color="#4b3537"/></radialGradient>' +
      '<radialGradient id="halo"><stop offset="0" stop-color="#fa2e40" stop-opacity=".45"/><stop offset="1" stop-color="#fa2e40" stop-opacity="0"/></radialGradient>' +
      '<filter id="gl" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="3"/></filter></defs>' +
      '<circle cx="200" cy="200" r="150" fill="url(#halo)"/>';
    var rings = [{ rx: 178, ry: 62, rot: -18 }, { rx: 140, ry: 48, rot: -18 }, { rx: 104, ry: 36, rot: -18 }];
    rings.forEach(function (r) { svg += '<ellipse cx="200" cy="200" rx="' + r.rx + '" ry="' + r.ry + '" transform="rotate(' + r.rot + ' 200 200)" fill="none" stroke="rgba(250, 46, 64, .22)" stroke-width="1"/>'; });
    svg += '<circle cx="200" cy="200" r="44" fill="url(#pl)"/>';
    var n = schedule.courses.length;
    schedule.courses.forEach(function (c, i) {
      var r = rings[i % 3], a = (i / Math.max(1, n)) * Math.PI * 2 + (i % 3) * 0.7;
      var x = r.rx * Math.cos(a), y = r.ry * Math.sin(a), t = r.rot * Math.PI / 180;
      var px = 200 + x * Math.cos(t) - y * Math.sin(t), py = 200 + x * Math.sin(t) + y * Math.cos(t);
      var behind = Math.sin(a) < -0.2 && Math.abs(px - 200) < 44;
      svg += '<g opacity="' + (behind ? .35 : 1) + '"><circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="9" fill="' + esc(c.color) + '" filter="url(#gl)"/>' +
        '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="4.2" fill="#fff"/></g>';
    });
    svg += '<path transform="translate(306 84) scale(.9)" fill="#fff" d="M12 0c.6 6.4 5.6 11.4 12 12-6.4.6-11.4 5.6-12 12-.6-6.4-5.6-11.4-12-12C6.4 11.4 11.4 6.4 12 0z"/>';
    $('orbit').innerHTML = svg;
  }

  var tt = $('tt'), board = $('board');
  function renderWeek() {
    var slots = Math.round((END - START) * 2), lastRow = slots + 2;
    tt.style.setProperty('--days', DAY_ORDER.length);
    tt.style.gridTemplateRows = '46px repeat(' + slots + ', var(--slot)) 12px';
    var html = '<div class="gutter"></div><div class="lines" style="grid-row:2/' + lastRow + '"></div>';
    DAY_ORDER.forEach(function (d, i) {
      var isToday = d === today && inTerm(now);
      html += '<div class="dh' + (isToday ? ' today' : '') + '" style="grid-column:' + (i + 2) + '">' + DAYS[d] + '<span>' + dur(hoursOn(d)) + '</span></div>';
      html += '<div class="col' + (isToday ? ' today' : '') + '" style="grid-column:' + (i + 2) + ';grid-row:2/' + lastRow + '"></div>';
    });
    for (var i = 0; i <= END - START; i++) html += '<div class="tl" style="grid-row:' + (i * 2 + 2) + '">' + fmt(START + i) + '</div>';
    S.forEach(function (x) {
      var c = C[x.k], col = DAY_ORDER.indexOf(x.d) + 2, r0 = Math.round((x.s - START) * 2) + 2, r1 = Math.max(r0 + 1, Math.round((x.e - START) * 2) + 2), len = x.e - x.s;
      html += '<div class="ev' + (len < 2 ? ' short' : '') + '" style="--c:' + esc(c.color) + ';grid-column:' + col + ';grid-row:' + r0 + '/' + r1 + '" title="' + esc(c.title + ' · ' + range(x.s, x.e) + ' · ' + x.room) + '">' +
        '<div class="n">' + STAR + esc(c.short) + '</div>' +
        '<div class="m">' + esc(x.room) + '<span class="t">' + (x.room ? ' · ' : '') + range(x.s, x.e) + '</span></div>' +
        (len >= 2 && c.section ? '<div class="s">' + esc(c.section) + '</div>' : '') + '</div>';
    });
    var ci = DAY_ORDER.indexOf(today);
    if (ci >= 0 && inTerm(now) && tNow >= START && tNow <= END) {
      html += '<div class="nowline" style="grid-column:' + (ci + 2) + ';grid-row:2/' + lastRow + '"><i style="top:' + ((tNow - START) / (END - START) * 100).toFixed(2) + '%"></i></div>';
    }
    tt.innerHTML = html;
  }
  function scrollToToday() {
    var dh = tt.querySelector('.dh.today');
    if (!mq.matches || !dh || DAY_ORDER.indexOf(today) < 1) { board.scrollLeft = 0; return; }
    board.scrollLeft = Math.max(0, dh.offsetLeft - 50 - 8);
  }

  var tabs = $('tabs'), agenda = $('agenda');
  function renderTabs() {
    tabs.style.setProperty('--days', DAY_ORDER.length);
    tabs.innerHTML = DAY_ORDER.map(function (d) {
      return '<button type="button" role="tab" class="tab' + (d === today ? ' today' : '') + '" aria-selected="' + (d === sel) + '" data-d="' + d + '">' + DAYS[d] + '<span>' + dur(hoursOn(d)) + '</span></button>';
    }).join('');
  }
  function renderAgenda() {
    var list = S.filter(function (x) { return x.d === sel; }).sort(function (a, b) { return a.s - b.s; });
    $('ttTitle').textContent = mq.matches && body.dataset.tab === 'today' ? (sel === today ? 'Today · ' : '') + DAYS_LONG[sel] : 'Timetable';
    if (!list.length) { agenda.innerHTML = '<div class="empty">No classes on ' + DAYS_LONG[sel] + '.</div>'; return; }
    var h = '', prev = null, live = sel === today && inTerm(now);
    list.forEach(function (x) {
      var c = C[x.k], cls = '';
      if (live) { if (tNow >= x.e) cls = ' done'; else if (tNow >= x.s) cls = ' live'; }
      if (prev !== null && x.s > prev) h += '<div class="gap">' + dur(x.s - prev) + ' break</div>';
      h += '<div class="item' + cls + '" style="--c:' + esc(c.color) + '">' +
        '<div class="tm">' + fmt(x.s) + '<span>' + fmt(x.e) + '</span></div>' +
        '<div><div class="nm">' + STAR + esc(c.short) + (cls === ' live' ? '<span class="badge">Now</span>' : '') + '</div>' +
        (c.title && c.title !== c.short ? '<div class="ft">' + esc(c.title) + '</div>' : '') +
        '<div class="chips">' + [x.room, c.section, c.code].filter(Boolean).map(function (v) { return '<span class="chip">' + esc(v) + '</span>'; }).join('') + '</div></div></div>';
      prev = x.e;
    });
    agenda.innerHTML = h;
  }
  tabs.addEventListener('click', function (e) { var b = e.target.closest('.tab'); if (!b) return; sel = +b.dataset.d; renderTabs(); renderAgenda(); });

  function renderRoster() {
    $('roster').innerHTML = schedule.courses.map(function (c) {
      var meets = S.filter(function (x) { return x.k === c.id; });
      return '<article class="course" style="--c:' + esc(c.color) + '">' +
        '<div class="top"><span class="code">' + esc([c.code, c.section].filter(Boolean).join(' · ')) + '</span>' + (c.units != null ? '<span class="units">' + c.units + ' unit' + (c.units === 1 ? '' : 's') + '</span>' : '') + '</div>' +
        '<h3>' + esc(c.short) + '</h3>' + (c.title && c.title !== c.short ? '<div class="full">' + esc(c.title) + '</div>' : '') + '<ul>' +
        (meets.length ? meets.map(function (x) { return '<li><b>' + DAYS[x.d].slice(0, 2) + '</b><span>' + range(x.s, x.e) + '</span><em>' + esc(x.room) + '</em></li>'; }).join('') : '<li><span></span><span>No class times</span></li>') +
        '</ul></article>';
    }).join('');
  }

  // next class, honouring the term dates
  function occurrencesFrom(from, days) {
    var out = [], d0 = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    var t = termDates();
    if (t && t.start && d0 < t.start) d0 = new Date(t.start);
    for (var i = 0; i <= days; i++) {
      var day = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i);
      if (t && t.end && day > t.end) break;
      S.filter(function (x) { return x.d === day.getDay(); }).sort(function (a, b) { return a.s - b.s; }).forEach(function (x) {
        var s = new Date(day.getTime() + x.s * 36e5), e = new Date(day.getTime() + x.e * 36e5);
        if (e > from) out.push({ x: x, s: s, e: e });
      });
    }
    return out;
  }
  function renderNext() {
    var box = $('next'), occ = occurrencesFrom(now, 21), lbl = box.querySelector('.label');
    if (!occ.length) {
      box.classList.remove('live'); box.style.setProperty('--c', '#ff2e44');
      lbl.textContent = S.length ? 'Term over' : 'No classes yet';
      box.querySelector('.what').textContent = S.length ? 'Scan your new schedule' : 'Add class times';
      box.querySelector('.when').textContent = S.length && schedule.term ? 'The term ended ' + shortDate(schedule.term.end) : '';
      return;
    }
    var o = occ[0], c = C[o.x.k], live = o.s <= now;
    box.classList.toggle('live', live);
    if (live) { lbl.textContent = 'In class now'; box.querySelector('.when').textContent = 'Until ' + fmt(o.x.e) + (o.x.room ? ' · ' + o.x.room : ''); }
    else {
      var mins = (o.s - now) / 6e4, day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var dd = Math.round((new Date(o.s.getFullYear(), o.s.getMonth(), o.s.getDate()) - day0) / 864e5);
      var dayWord = dd === 0 ? 'Today' : dd === 1 ? 'Tomorrow' : dd < 7 ? DAYS_LONG[o.s.getDay()] : DAYS[o.s.getDay()] + ', ' + MONTHS[o.s.getMonth()] + ' ' + o.s.getDate();
      lbl.textContent = 'Up next' + (mins < 60 ? ' · in ' + Math.max(1, Math.round(mins)) + ' min' : '');
      box.querySelector('.when').textContent = dayWord + ' · ' + range(o.x.s, o.x.e) + (o.x.room ? ' · ' + o.x.room : '');
    }
    box.style.setProperty('--c', c.color);
    box.querySelector('.what').textContent = c.short + (c.section ? ' · ' + c.section : '');
  }
  function renderTerm() {
    var t = termDates(); $('termBox').hidden = !t;
    if (!t) return;
    var total = Math.ceil((t.end - t.start) / 864e5 / 7), p, label = $('termLabel');
    if (now < t.start) { label.textContent = 'Term starts in ' + Math.ceil((t.start - now) / 864e5) + ' days'; p = 0; }
    else if (now > t.end) { label.textContent = 'Term complete'; p = 1; }
    else { label.textContent = 'Week ' + (Math.floor((now - t.start) / 864e5 / 7) + 1) + ' of ' + total; p = (now - t.start) / (t.end - t.start); }
    var over = now > t.end, soon = !over && (t.end - now) < 7 * 864e5;
    $('newTerm').hidden = !(over || soon);
    $('newTermTitle').textContent = over ? 'Your term ended ' + shortDate(schedule.term.end) : 'Your term ends ' + shortDate(schedule.term.end);
    $('termPct').textContent = Math.round(p * 100) + '%';
    $('termBar').style.width = (p * 100).toFixed(1) + '%';
  }

  var vWeek = $('vWeek'), vDay = $('vDay');
  function setView(v, remember) {
    $('weekView').hidden = v !== 'week'; $('dayView').hidden = v !== 'day';
    vWeek.setAttribute('aria-pressed', v === 'week'); vDay.setAttribute('aria-pressed', v === 'day');
    if (remember) store('schedscan-view', v);
  }
  vWeek.addEventListener('click', function () { setView('week', true); });
  vDay.addEventListener('click', function () { setView('day', true); });

  var TABS = ['today', 'week', 'courses'];
  function setTab(t) {
    if (TABS.indexOf(t) < 0) t = 'today';
    body.dataset.tab = t;
    document.querySelectorAll('.appnav button').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.tab === t); });
    var units = schedule ? schedule.courses.reduce(function (a, c) { return a + (+c.units || 0); }, 0) : 0;
    $('barMeta').textContent = !schedule ? '' : t === 'week' ? S.length + ' meetings · ' + Math.round(totalHours() * 10) / 10 + 'h'
      : schedule.courses.length + ' courses' + (units ? ' · ' + units + ' units' : '');
    store('schedscan-tab', t);
    applyLayout();
    window.scrollTo(0, 0);
    if (t === 'week') scrollToToday();
  }
  function applyLayout() {
    if (!schedule) return;
    if (mq.matches) setView(body.dataset.tab === 'week' ? 'week' : 'day', false);
    else setView(store('schedscan-view') || 'week', false);
    renderAgenda();
  }
  document.querySelector('.appnav').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });
  (mq.addEventListener ? mq.addEventListener.bind(mq, 'change') : mq.addListener.bind(mq))(applyLayout);

  function renderApp() {
    if (!schedule) return;
    prepare(); renderHeader(); renderWeek(); renderTabs(); renderAgenda(); renderRoster(); renderNext(); renderTerm();
  }
  function refresh() {
    if (!schedule || body.dataset.screen !== 'app') return;
    var prevDay = today; tick();
    if (prevDay !== today && DAY_ORDER.indexOf(today) >= 0) sel = today;
    var keep = board.scrollLeft;
    renderWeek(); board.scrollLeft = keep;
    renderTabs(); renderAgenda(); renderNext(); renderTerm();
  }
  setInterval(refresh, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });

  // Android back button: close overlays, leave flows, then return to Today; only then let the app close.
  window.appBack = function () {
    if (!$('viewer').hidden) { $('viewer').hidden = true; return true; }
    if (!$('sheet').hidden) { closeSheet(); return true; }
    var scr = body.dataset.screen;
    if (scr === 'scanning') return true;
    if (scr === 'preview' || scr === 'review') { backFromFlow(); return true; }
    if (scr === 'app' && mq.matches && body.dataset.tab !== 'today') { setTab('today'); return true; }
    return false;
  };

  /* starfield */
  var cv = $('stars'), ctx = cv.getContext('2d'), lastW = 0;
  function draw() {
    var dpr = window.devicePixelRatio || 1, w = window.innerWidth, h = window.innerHeight;
    if (w === lastW && cv.height === Math.round(h * dpr)) return; lastW = w;
    cv.width = w * dpr; cv.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = Math.round(w * h / 9000), seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var i = 0; i < n; i++) {
      var x = rnd() * w, y = rnd() * h, r = rnd() * 1.1 + .2, a = rnd() * .6 + .15;
      ctx.fillStyle = (i % 4 === 0 ? 'rgba(255,46,68,' : 'rgba(245,235,236,') + a + ')'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  draw(); window.addEventListener('resize', draw);

  /* start */
  if (schedule) { try { renderApp(); show('app'); setTab(store('schedscan-tab') || 'today'); } catch (e) { console.error(e); schedule = null; show('welcome'); toast('Your saved schedule could not be opened. Scan it again.'); } }
  else show('welcome');
  // hide the splash once fonts are in (or after 1.5 s at most), but show it for at least 0.6 s so it doesn't flash
  (function () {
    var sp = $('splash'), t0 = Date.now(), done = false;
    function hide() { if (done) return; done = true; setTimeout(function () { sp.classList.add('gone'); setTimeout(function () { sp.remove(); }, 600); }, Math.max(0, 600 - (Date.now() - t0))); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(hide);
    setTimeout(hide, 1500);
    window.addEventListener('load', hide);
  })();

  // test hook
  window.__sched = { get schedule() { return schedule; }, get draft() { return draft; } };
})();
