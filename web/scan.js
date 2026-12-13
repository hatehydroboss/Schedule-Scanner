/*
 * Schedule Scanner: reads a photo of a TIP-style registration schedule and turns it into courses + weekly meetings.
 *
 * Pipeline (browser):  photo -> clean-up (grayscale, shadow removal, upscale) at 3 sizes
 *                      -> Tesseract OCR on each -> parse each pass into rows -> vote field by field -> auto-fix -> review.
 * The parsing half has no browser dependencies, so it also runs in Node for tests.
 *
 * Expected layout, one course per group of rows:
 *   Full Term (Nov 11, 2026 to Apr 10, 2027)
 *   CS 409   Mobile Computing          IT32S1   Mo  12:30 PM - 01:30 PM  Q-5315  3
 *                                               We  10:30 AM - 01:30 PM  Q-5213
 *   IT 001   Information Assurance and IT32S2   Mo  11:30 AM - 12:30 PM  Q-5411  3
 *            Security 1                         Th  10:30 AM - 01:30 PM  Q-3205
 *   ...                                                   TOTAL CREDIT UNITS:  24
 */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ helpers */

  function lev(a, b) {
    if (a === b) return 0;
    var m = a.length, n = b.length, prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur = [i];
      for (j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }
  function mode(values, isValid) {
    var counts = {}, order = [], best = null, bestN = 0;
    values.forEach(function (v) {
      if (v === null || v === undefined || v === '') return;
      var k = typeof v === 'object' ? JSON.stringify(v) : String(v);
      if (!(k in counts)) { counts[k] = 0; order.push(v); }
      counts[k] += (isValid && !isValid(v)) ? 0.4 : 1;   // invalid-looking readings count less
    });
    order.forEach(function (v) {
      var k = typeof v === 'object' ? JSON.stringify(v) : String(v);
      if (counts[k] > bestN) { bestN = counts[k]; best = v; }
    });
    return best;
  }
  function median(a) { if (!a.length) return 0; var s = a.slice().sort(function (x, y) { return x - y; }); return s[s.length >> 1]; }

  /* ------------------------------------------------------------------ vocab for title clean-up */

  var VOCAB = ('Mobile Computing Information Assurance Security Integrative Programming Technologies Technology Networking Network Networks ' +
    'Threat Detection Analysis Data Mining Warehousing Application Applications Development Emerging Systems System Design Database Databases ' +
    'Management Fundamentals Introduction Computer Computers Science Sciences Software Engineering Web Human Interaction Operating Platform ' +
    'Platforms Algorithms Algorithm Structures Structure Discrete Mathematics Mathematical Math Calculus Physics Chemistry Biology Ethics ' +
    'Professional Practice Practices Capstone Project Projects Research Methods Methodology Readings Philippine Philippines History Purposive ' +
    'Communication Communications Contemporary World Art Appreciation Understanding Self Life Works Rizal Physical Education Fitness Health ' +
    'National Service Training Program Programs Statistics Probability Accounting Business Economics Advanced Elective Electives Quality Cloud ' +
    'Internet Things Artificial Intelligence Machine Learning Graphics Multimedia Visual Event Driven Object Oriented Logic Digital Circuits ' +
    'Electronics Electrical Architecture Organization Administration Maintenance Integration Social Issues Technopreneurship Entrepreneurship ' +
    'Innovation Seminar Seminars Practicum Internship Laboratory Lecture Cybersecurity Forensics Ethical Hacking Penetration Testing Studies ' +
    'Writing English Filipino Science Society Environmental Gender Arts Sports Team Dance Recreational Activities Ethics Values Theology ' +
    'Religious Analytics Intelligent Enterprise Resource Planning Information Assurance Interactive Game Games Animation Modeling Simulation ' +
    'Numerical Linear Algebra Differential Equations Engineering Drawing Technical Applied Embedded Microprocessors Microcontrollers Signals ' +
    'Automata Theory Compiler Construction Parallel Distributed Concepts Principles Survey Special Topics Topic Trends Modern Experience ' +
    'Planning Infrastructure Server Servers Administration Virtualization Big Natural Language Processing Vision Robotics Control Controls ' +
    'Industrial Marketing Finance Financial Law Laws Legal Psychology Sociology Literature Speech Oral Reading Komunikasyon Pagbasa Pagsusuri ' +
    'Kontekstwalisadong Masining Pagpapahayag Retorika Panitikan Wika and of the in for to with').split(/\s+/);
  var VOCAB_LC = {};
  VOCAB.forEach(function (w) { VOCAB_LC[w.toLowerCase()] = w; });
  var SMALL = { and: 1, of: 1, the: 1, in: 1, for: 1, to: 1, with: 1, on: 1, a: 1 };

  function fixWord(w) {
    var clean = w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    if (!clean) return '';
    var lc = clean.toLowerCase();
    if (VOCAB_LC[lc]) return SMALL[lc] ? lc : VOCAB_LC[lc];
    if (/^\d+$/.test(clean) || /^[IVX]+$/.test(clean)) return clean;         // "1", "2", "II"
    if (clean.length < 4) return clean;
    var maxD = clean.length >= 8 ? 2 : (clean.length >= 5 ? 2 : 1), best = null, bestD = 99, tie = false;
    VOCAB.forEach(function (v) {
      if (Math.abs(v.length - clean.length) > maxD) return;
      var d = lev(lc, v.toLowerCase());
      if (d < bestD) { bestD = d; best = v; tie = false; } else if (d === bestD && v !== best) tie = true;
    });
    if (best && bestD <= maxD && !tie) return best;
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  }
  function titleScore(t) {
    var ws = t.split(/\s+/).filter(Boolean); if (!ws.length) return 0;
    var known = ws.filter(function (w) { return VOCAB_LC[w.toLowerCase()] || /^\d+$/.test(w); }).length;
    return known / ws.length + Math.min(ws.length, 6) * 0.01;
  }
  function cleanTitle(t) {
    return t.split(/\s+/).map(fixWord).filter(Boolean).join(' ')
      .replace(/^(and|of|the|in|for|to|with)\b\s*/i, '').replace(/\s+-$/, '').trim();
  }

  /* ------------------------------------------------------------------ field readers */

  var DAYS = { MO: 1, MON: 1, M0: 1, MQ: 1, TU: 2, TUE: 2, TUES: 2, WE: 3, WED: 3, TH: 4, THU: 4, THUR: 4, THURS: 4, TN: 4,
    FR: 5, FRI: 5, FE: 5, SA: 6, SAT: 6, SU: 0, SUN: 0 };
  var DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  function readDay(tok) {
    if (!tok) return null;
    var t = tok.replace(/™/g, 'TH').replace(/[^A-Za-z0-9]/g, '').toUpperCase().replace(/0/g, 'O');
    if (!t || t.length > 5) return null;
    if (t in DAYS) return DAYS[t];
    if (t.replace(/O/g, '0') in DAYS) return DAYS[t.replace(/O/g, '0')];
    if (t.length === 2) {
      var hit = null, n = 0;
      DAY_CODES.forEach(function (c, i) { if (lev(t, c) <= 1 && (t[0] === c[0] || t[1] === c[1])) { hit = i; n++; } });
      if (n === 1) return hit;
    }
    return null;
  }

  // digits written as letters next to other digits
  function digitize(s) {
    return s.replace(/(?<=[\d:.])[oOQ]|[oOQ](?=[\d:.]\d)/g, '0')
            .replace(/(?<=[\d:.])[lI|!]|[lI|!](?=[\d:.]\d)/g, '1')
            .replace(/(?<=\d)[sS](?=\d)/g, '5');
  }
  var T = '(\\d{1,2})\\s?[:.,;°]?\\s?(\\d{2})\\s*([AP])\\.?\\s*M?\\.?';
  var RANGE_RE = new RegExp(T + '\\s*(?:[-–—~;:=_]|2(?=\\d{2}[:.,]))?\\s*' + T, 'i');
  function toMin(h, m, ap) {
    h = +h; m = +m;
    if (h < 1 || h > 12 || m > 59) return null;
    return (h % 12 + (ap.toUpperCase() === 'P' ? 12 : 0)) * 60 + m;
  }
  function readRange(text) {
    var s = digitize(text), m = RANGE_RE.exec(s);
    if (!m) return null;
    var a = toMin(m[1], m[2], m[3]), b = toMin(m[4], m[5], m[6]);
    if (a === null || b === null) return null;
    return { start: a, end: b, index: m.index, length: m[0].length, raw: m[0] };
  }

  var ROOM_OK = /^[A-Z]{1,3}-\d{3,4}[A-Z]?$/;
  function readRoom(tok) {
    if (!tok) return null;
    var t = tok.toUpperCase().replace(/[.,;:]+$/, '').replace(/^[^A-Z0-9]+/, '');
    if (!/\d{2}/.test(t) || t.length < 4 || t.length > 10) return null;
    t = t.replace(/^([A-Z]{1,3})[-_~=]?(?=[A-Z0-9])/, '$1-');
    t = t.replace(/^([A-Z]{1,3}-)S(?=\d{4}$)/, '$1');                // "Q-S5213" -> "Q-5213"
    t = t.replace(/^([A-Z]{1,3}-\d{4})8$/, '$1B');                    // "Q-53078" -> "Q-5307B"
    return t;
  }

  var CODE_OK = /^[A-Z]{2,5} \d{3}[A-Z]?$/;
  function readCode(text) {
    var t = text.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    var m = /^([A-Z0-9]{1,5}) ?([A-Z0-9]{3,4})$/.exec(t);
    if (!m) return t;
    var letters = m[1].replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S').replace(/8/g, 'B');
    var digits = m[2].replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/[SZ]/g, function (c) { return c === 'S' ? '5' : '2'; })
      .replace(/B/g, '8').replace(/G/g, '6');
    if (/^F?T$/.test(letters)) letters = 'IT';            // "fT 005" -> "IT 005"
    return letters + ' ' + digits;
  }

  function looksLikeSection(tok) {
    var t = tok.replace(/^[(\[{|]+|[)\]}|.,]+$/g, '');
    return t.length >= 4 && t.length <= 9 && /\d.*\d/.test(t) && /[A-Za-z]/.test(t) && /^[A-Za-z0-9]+$/.test(t);
  }

  /* ------------------------------------------------------------------ one OCR pass -> rows */

  /**
   * lines: [{ y, h, words: [{ t, x0, x1 }] }] in original-image pixels.
   * Returns rows: { y, h, text, kind: 'term'|'total'|'head'|'cont'|'text', ...fields }
   */
  function parsePass(lines) {
    var rows = [];
    lines.forEach(function (ln) {
      var words = ln.words.filter(function (w) { return w.t && w.t.trim(); });
      if (!words.length) return;
      var text = words.map(function (w) { return w.t; }).join(' ');
      var row = { y: ln.y, h: ln.h, text: text, kind: 'text' };

      var term = readTermDates(text);
      if (term) { row.kind = 'term'; row.term = term; rows.push(row); return; }
      if (/TOTAL|CREDIT\s*UNITS/i.test(text)) {
        var tm = /(\d{1,3})\s*$/.exec(text); row.kind = 'total'; row.total = tm ? +tm[1] : null; rows.push(row); return;
      }

      // find the word where the time range starts
      var r = readRange(text);
      if (!r) { row.pre = words; rows.push(row); return; }
      var pos = 0, startW = -1, endW = -1;
      for (var i = 0; i < words.length; i++) {
        var a = pos, b = pos + words[i].t.length;
        if (startW < 0 && b > r.index) startW = i;
        if (a < r.index + r.length) endW = i;
        pos = b + 1;
      }
      row.start = r.start; row.end = r.end; row.timeX = words[startW].x0;

      var before = words.slice(0, startW), after = words.slice(endW + 1);
      // day = last word before the time (or a "Th" glued to its left)
      var day = before.length ? readDay(before[before.length - 1].t) : null;
      if (day !== null) before = before.slice(0, -1);
      else if (before.length && /™$/.test(before[before.length - 1].t)) { day = 4; before = before.slice(0, -1); }
      row.day = day;
      // room, then units
      var roomW = after.length ? after[0] : null;
      row.room = roomW ? readRoom(roomW.t) : null;
      var rest = after.slice(row.room ? 1 : 0);
      if (rest.length) {
        var u = rest[rest.length - 1].t.replace(/[^0-9.]/g, '');
        if (/^\d(\.\d)?$/.test(u)) row.units = +u;
      }
      row.pre = before;
      rows.push(row);
    });

    // Columns: estimate where the code column ends and the title column begins from rows with text before the day.
    var gaps = [];
    rows.forEach(function (row) {
      if (!row.pre || row.pre.length < 2 || row.start === undefined) return;
      var g = 0, at = -1;
      for (var i = 1; i < Math.min(row.pre.length, 4); i++) {
        var d = row.pre[i].x0 - row.pre[i - 1].x1;
        if (d > g) { g = d; at = i; }
      }
      if (g > row.h * 1.2) gaps.push(row.pre[at].x0);
    });
    var titleX = gaps.length ? median(gaps) : null;

    rows.forEach(function (row) {
      if (!row.pre) return;
      var pre = row.pre.slice();
      // section: last word before the day, separated by a wide gap
      if (pre.length && looksLikeSection(pre[pre.length - 1].t) &&
          (pre.length === 1 || pre[pre.length - 1].x0 - pre[pre.length - 2].x1 > row.h * 1.2)) {
        row.section = pre.pop().t.replace(/^[(\[{|]+|[)\]}|.,]+$/g, '').toUpperCase();
      }
      var codeWords = [], titleWords = [];
      pre.forEach(function (w) {
        if (titleX !== null && w.x1 < titleX - row.h * 0.6) codeWords.push(w); else titleWords.push(w);
      });
      if (titleX === null && pre.length >= 2 && /^[A-Za-z]{2,4}$/.test(pre[0].t) && /\d/.test(pre[1].t)) codeWords = pre.splice(0, 2), titleWords = pre;
      row.codeRaw = codeWords.map(function (w) { return w.t; }).join(' ');
      row.title = titleWords.map(function (w) { return w.t; }).join(' ').replace(/^[^A-Za-z0-9]+/, '').trim();
      if (row.start !== undefined) {
        // a course's first row carries its units and section; a readable course code alone also counts
        row.kind = (row.units !== undefined || row.section || (row.title && CODE_OK.test(readCode(row.codeRaw || '')))) ? 'head' : 'cont';
      } else if (row.kind === 'text' && titleX !== null) {
        // a wrapped title line with no time on it
        row.kind = row.pre[0].x0 > titleX - row.h * 2 && row.pre[row.pre.length - 1].x1 < (rows.timeX || 1e9) ? 'text' : 'text';
      }
      delete row.pre;
    });
    return rows;
  }

  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function readMonth(s) {
    var t = s.toLowerCase().slice(0, 3), best = -1, bestD = 9, tie = false;
    MONTHS.forEach(function (m, i) { var d = lev(t, m); if (d < bestD) { bestD = d; best = i; tie = false; } else if (d === bestD) tie = true; });
    return bestD <= 1 && !tie ? best : -1;
  }
  function readTermDates(text) {
    var m = /([A-Za-z]{3,9})\.?\s*(\d{1,2})\s*[,.]?\s*(\d{4})\s*(?:to|-|–|—|until)\s*([A-Za-z]{3,9})\.?\s*(\d{1,2})\s*[,.]?\s*(\d{4})/i.exec(text);
    if (!m) return null;
    var m1 = readMonth(m[1]), m2 = readMonth(m[4]);
    if (m1 < 0 || m2 < 0) return null;
    var label = (/^\W*([A-Za-z0-9 ]*?)\s*\(/.exec(text) || [])[1] || '';
    return { start: ymd(+m[3], m1, +m[2]), end: ymd(+m[6], m2, +m[5]), label: label.trim() };
  }
  function ymd(y, m, d) { return y + '-' + (m < 9 ? '0' : '') + (m + 1) + '-' + (d < 10 ? '0' : '') + d; }

  /* ------------------------------------------------------------------ merge passes by voting */

  function mergePasses(passes) {
    var all = [];
    passes.forEach(function (rows, p) { rows.forEach(function (r) { r.pass = p; all.push(r); }); });
    if (!all.length) return [];
    var lh = median(all.map(function (r) { return r.h; })) || 20;
    all.sort(function (a, b) { return (a.y + a.h / 2) - (b.y + b.h / 2); });
    var clusters = [];
    all.forEach(function (r) {
      var c = clusters[clusters.length - 1], cy = r.y + r.h / 2;
      if (c && Math.abs(cy - c.cy) < lh * 0.55 && !c.passes[r.pass]) { c.rows.push(r); c.passes[r.pass] = 1; c.cy = (c.cy * (c.rows.length - 1) + cy) / c.rows.length; }
      else clusters.push({ cy: cy, rows: [r], passes: (function () { var o = {}; o[r.pass] = 1; return o; })() });
    });
    var nPasses = passes.length;
    return clusters.map(function (c) {
      var rs = c.rows, kinds = rs.map(function (r) { return r.kind; });
      var out = { y: c.cy, votes: rs.length, of: nPasses };
      out.kind = mode(kinds);
      if (kinds.indexOf('term') >= 0) { out.kind = 'term'; out.term = mode(rs.map(function (r) { return r.term; })); return out; }
      if (kinds.indexOf('total') >= 0) { out.kind = 'total'; out.total = mode(rs.map(function (r) { return r.total; })); return out; }
      var timed = rs.filter(function (r) { return r.start !== undefined; });
      if (timed.length && (out.kind === 'text' || timed.length * 2 >= rs.length)) {
        out.kind = kinds.filter(function (k) { return k === 'head'; }).length * 2 >= timed.length ? 'head' : 'cont';
        out.start = mode(timed.map(function (r) { return r.start; }));
        out.end = mode(timed.map(function (r) { return r.end; }));
        out.day = mode(timed.map(function (r) { return r.day; }));
        out.room = mode(timed.map(function (r) { return r.room; }), function (v) { return ROOM_OK.test(v); });
        out.units = mode(timed.map(function (r) { return r.units; }));
        out.section = mode(timed.map(function (r) { return r.section; }), function (v) { return /^[A-Z]{2,4}\d{2}[A-Z]\d[A-Z]?$/.test(v); });
        out.agree = { start: agreement(timed, 'start', out.start), end: agreement(timed, 'end', out.end), day: agreement(timed, 'day', out.day), room: agreement(timed, 'room', out.room) };
        out.timeReadings = timed.length;
      }
      var codes = rs.map(function (r) { return r.codeRaw ? readCode(r.codeRaw) : ''; });
      out.code = mode(codes, function (v) { return CODE_OK.test(v); }) || '';
      out.codeSure = CODE_OK.test(out.code) && codes.filter(function (v) { return v === out.code; }).length >= Math.min(2, rs.length);
      var titles = rs.map(function (r) { return r.title ? cleanTitle(r.title) : ''; }).filter(Boolean);
      out.title = titles.sort(function (a, b) { return titleScore(b) - titleScore(a); })[0] || '';
      return out;
    });
  }
  function agreement(rows, k, v) {
    var same = rows.filter(function (r) { return r[k] === v; }).length;
    return same / rows.length;
  }

  /* ------------------------------------------------------------------ rows -> courses */

  var PALETTE = ['#ff2e44', '#e8e4e5', '#ff8a96', '#8c7bff', '#c2122f', '#b9b2b4', '#ff5c39', '#5aa9ff', '#ffb3bb', '#ffc46b', '#d94a8c', '#7d7577'];

  function buildSchedule(rows) {
    var courses = [], cur = null, term = null, terms = [], total = null, seenTotal = false;
    rows.forEach(function (r) {
      if (seenTotal) return;
      if (r.kind === 'term') { term = r.term; terms.push(term); return; }
      if (r.kind === 'total') { total = r.total; seenTotal = true; return; }
      if (r.kind === 'head') {
        cur = { code: r.code, codeSure: r.codeSure, title: r.title, section: r.section || '', units: r.units !== undefined && r.units !== null ? r.units : null,
          term: term, meetings: [], flags: [] };
        courses.push(cur);
      } else if (cur && r.title && (r.kind === 'cont' || r.kind === 'text')) {
        var extra = r.title.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
        if (extra && !/^(code|subject|description|section|schedule|room|units?)$/i.test(extra)) cur.title = (cur.title + ' ' + extra).trim();
      }
      if (cur && r.start !== undefined && (r.kind === 'head' || r.kind === 'cont')) {
        var m = { day: r.day, start: r.start, end: r.end, room: r.room || '', flags: [] };
        if (r.day === null || r.day === undefined) m.flags.push('day');
        if (r.agree && r.timeReadings > 1) {
          // any disagreement between passes means the photo is unclear there: ask the student to check
          if (r.agree.start < 1) m.flags.push('start');
          if (r.agree.end < 1) m.flags.push('end');
          if (r.agree.day < 1 && m.flags.indexOf('day') < 0) m.flags.push('day');
          if (r.agree.room < 1) m.flags.push('room');
        }
        if (m.room && !ROOM_OK.test(m.room)) m.flags.push('room');
        if (!m.room) m.flags.push('room');
        cur.meetings.push(m);
      }
    });

    courses.forEach(function (c) {
      c.title = cleanTitle(c.title);
      if (!c.title) c.flags.push('title');
      if (!CODE_OK.test(c.code)) c.flags.push('code');
      else if (!c.codeSure) c.flags.push('code?');
      if (c.units === null) c.flags.push('units');
      fixTimes(c);
    });
    fixSections(courses);
    courses.forEach(function (c, i) {
      c.short = shortName(c.title) || c.code || 'Course ' + (i + 1);
      c.color = PALETTE[i % PALETTE.length];
      c.id = 'c' + (i + 1);
      if (!c.meetings.length) c.flags.push('meetings');
    });
    flagOverlaps(courses);

    var sumUnits = courses.reduce(function (a, c) { return a + (c.units || 0); }, 0);
    var range = termRange(terms);
    return {
      version: 1,
      term: range,
      totalUnits: total,
      unitsMismatch: total !== null && Math.abs(total - sumUnits) > 0.01,
      courses: courses
    };
  }

  function termRange(terms) {
    if (!terms.length) return null;
    var s = terms.map(function (t) { return t.start; }).sort()[0];
    var e = terms.map(function (t) { return t.end; }).sort().slice(-1)[0];
    return { start: s, end: e };
  }

  // 6 and 8 (and 3/8, 0/8) blur into each other on phone photos. Prefer the reading that makes the rows consistent.
  var SWAPS = [['8', '6'], ['6', '8'], ['8', '3'], ['3', '8'], ['8', '0'], ['0', '8'], ['1', '7'], ['7', '1']];
  function variants(min) {
    var h = Math.floor(min / 60), m = min % 60, h12 = h % 12 || 12, pm = h >= 12;
    var s = (h12 < 10 ? '0' : '') + h12 + (m < 10 ? '0' : '') + m, out = [];
    SWAPS.forEach(function (sw) {
      for (var i = 0; i < s.length; i++) if (s[i] === sw[0]) {
        var t = s.slice(0, i) + sw[1] + s.slice(i + 1), hh = +t.slice(0, 2), mm = +t.slice(2);
        if (hh >= 1 && hh <= 12 && mm <= 59) out.push((hh % 12 + (pm ? 12 : 0)) * 60 + mm);
      }
    });
    return out;
  }
  function fixTimes(c) {
    var ms = c.meetings;
    ms.forEach(function (m) {
      if (m.end > m.start) return;
      var fixed = false;
      variants(m.start).some(function (v) { if (v < m.end) { m.start = v; fixed = true; } return fixed; });
      if (!fixed) variants(m.end).some(function (v) { if (v > m.start) { m.end = v; fixed = true; } return fixed; });
      if (!fixed && m.end < m.start && m.start >= 12 * 60 && m.end + 12 * 60 > m.start) { m.end += 12 * 60; fixed = true; }  // AM/PM mix-up
      m.flags.push(fixed ? 'fixed' : 'time');
    });
    // consecutive rows on the same day usually chain (lecture then lab)
    for (var i = 1; i < ms.length; i++) {
      var a = ms[i - 1], b = ms[i];
      if (a.day !== b.day || a.end === b.start) continue;
      var vb = variants(b.start).filter(function (v) { return v === a.end && v < b.end; });
      var va = variants(a.end).filter(function (v) { return v === b.start && v > a.start; });
      // prefer turning an 8 into a 6 (the usual misread), whichever side has the 8
      if (va.length && digitOf(a.end, '8') && !digitOf(b.start, '8')) { a.end = va[0]; a.flags.push('fixed'); }
      else if (vb.length && digitOf(b.start, '8')) { b.start = vb[0]; b.flags.push('fixed'); }
      else if (va.length) { a.end = va[0]; a.flags.push('fixed'); }
      else if (vb.length) { b.start = vb[0]; b.flags.push('fixed'); }
    }
  }
  function digitOf(min, d) { var h = Math.floor(min / 60) % 12 || 12, m = min % 60; return (String(h) + (m < 10 ? '0' : '') + m).indexOf(d) >= 0; }

  // Sections share a pattern within one student's load (IT32S1, IT32S2, IT32S1A). Repair misreads like "T3282" or "IT3281".
  var SEC_OK = /^[A-Z]{2,4}\d{2}[A-Z]\d[A-Z]?$/;
  function fixSections(courses) {
    var good = courses.map(function (c) { return c.section; }).filter(function (s) { return SEC_OK.test(s); });
    var tmpl = mode(good.map(function (s) { return s.replace(/\d[A-Z]?$/, ''); }));   // e.g. "IT32S"
    courses.forEach(function (c) {
      var s = (c.section || '').toUpperCase();
      if (SEC_OK.test(s)) return;
      if (!s) { c.flags.push('section'); return; }
      if (tmpl) {
        var guess = repairSection(s, tmpl);
        if (guess) { c.section = guess; c.flags.push('section?'); return; }
      }
      c.flags.push('section');
    });
  }
  function repairSection(s, tmpl) {
    var letterFor = { '5': 'S', '8': 'S', '0': 'O', '1': 'I', '2': 'Z', '6': 'G' };
    var digitFor = { S: '5', O: '0', I: '1', L: '1', Z: '2', B: '8', G: '6' };
    for (var drop = 0; drop <= 2; drop++) {
      var head = tmpl.slice(drop), body = s;
      if (!body.startsWith(head[0]) && !(letterFor[body[0]] === head[0])) continue;
      var out = tmpl.slice(0, drop), ok = true, i;
      for (i = 0; i < head.length; i++) {
        var ch = body[i], want = head[i];
        if (ch === undefined) { ok = false; break; }
        if (ch === want || (/[A-Z]/.test(want) && letterFor[ch] === want) || (/\d/.test(want) && digitFor[ch] === want)) out += want;
        else { ok = false; break; }
      }
      if (!ok) continue;
      var tail = body.slice(head.length).replace(/[OQ]/g, '0').replace(/[IL]/g, '1');
      if (/^\d[A-Z]?$/.test(tail)) return out + tail;
      if (/^[58]\d[A-Z]?$/.test(tail)) return out + tail.slice(1);      // "IT32S52": the S was read twice, as S and 5
    }
    return null;
  }

  function shortName(title) {
    if (!title) return '';
    if (title.length <= 13) return title;
    var words = title.split(/\s+/).filter(function (w) { return !SMALL[w.toLowerCase()] && !/^(\d+|[IVX]+)$/.test(w); });
    if (words.length >= 3) return words.map(function (w) { return w[0].toUpperCase(); }).join('');
    if (words.length === 2) return words[0] + ' ' + words[1].slice(0, 4);
    return title.length > 16 ? title.slice(0, 14) + '…' : title;
  }

  function flagOverlaps(courses) {
    var all = [];
    courses.forEach(function (c) { c.meetings.forEach(function (m) { all.push({ c: c, m: m }); }); });
    for (var i = 0; i < all.length; i++) for (var j = i + 1; j < all.length; j++) {
      var a = all[i], b = all[j];
      if (a.c === b.c || a.m.day === null || a.m.day !== b.m.day) continue;
      if (a.m.start < b.m.end && b.m.start < a.m.end) {
        if (a.m.flags.indexOf('overlap') < 0) a.m.flags.push('overlap');
        if (b.m.flags.indexOf('overlap') < 0) b.m.flags.push('overlap');
      }
    }
  }

  /** Merge back-to-back meetings of a course on the same day in the same room (lecture + lab) into one block. */
  function blocks(schedule) {
    var out = [];
    schedule.courses.forEach(function (c) {
      var ms = c.meetings.filter(function (m) { return m.day !== null && m.day !== undefined && m.end > m.start; })
        .slice().sort(function (a, b) { return a.day - b.day || a.start - b.start; });
      ms.forEach(function (m) {
        var last = out[out.length - 1];
        if (last && last.course === c.id && last.day === m.day && last.end === m.start && last.room === m.room) last.end = m.end;
        else out.push({ course: c.id, day: m.day, start: m.start, end: m.end, room: m.room });
      });
    });
    return out.sort(function (a, b) { return a.day - b.day || a.start - b.start; });
  }

  /* ------------------------------------------------------------------ browser: image clean-up + OCR */

  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That file could not be opened as a picture.')); };
      img.src = url;
    });
  }

  /** Grayscale, divide out the paper's shading (removes shadows), stretch contrast, scale to targetW. Returns a canvas. */
  function cleanUp(img, targetW, rotate) {
    var sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
    var rot = ((rotate || 0) % 360 + 360) % 360, sideways = rot === 90 || rot === 270;
    var w0 = sideways ? sh : sw, h0 = sideways ? sw : sh;
    var scale = targetW / w0, W = Math.round(w0 * scale), H = Math.round(h0 * scale);
    if (W * H > 16e6) { scale *= Math.sqrt(16e6 / (W * H)); W = Math.round(w0 * scale); H = Math.round(h0 * scale); }
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(rot * Math.PI / 180);
    var dw = sideways ? H : W, dh = sideways ? W : H;
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh); ctx.restore();
    var id = ctx.getImageData(0, 0, W, H), d = id.data, n = W * H, g = new Uint8ClampedArray(n), i;
    for (i = 0; i < n; i++) g[i] = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;

    // background (paper brightness) at 1/8 size: max filter removes the text, then blur
    var f = 8, bw = Math.ceil(W / f), bh = Math.ceil(H / f), bg = new Float32Array(bw * bh), x, y;
    for (y = 0; y < bh; y++) for (x = 0; x < bw; x++) {
      var mx = 0;
      for (var yy = y * f; yy < Math.min(H, y * f + f); yy++) for (var xx = x * f; xx < Math.min(W, x * f + f); xx++) { var v = g[yy * W + xx]; if (v > mx) mx = v; }
      bg[y * bw + x] = mx;
    }
    bg = maxFilter(bg, bw, bh, 1); bg = boxBlur(bg, bw, bh, 3); bg = boxBlur(bg, bw, bh, 3);
    var lo = 255, hi = 0, out = new Float32Array(n);
    for (y = 0; y < H; y++) {
      var fy = Math.min(bh - 1.001, Math.max(0, y / f - 0.5)), y0 = fy | 0, ty = fy - y0;
      for (x = 0; x < W; x++) {
        var fx = Math.min(bw - 1.001, Math.max(0, x / f - 0.5)), x0 = fx | 0, tx = fx - x0;
        var b = bg[y0 * bw + x0] * (1 - tx) * (1 - ty) + bg[y0 * bw + x0 + 1] * tx * (1 - ty) +
                bg[(y0 + 1) * bw + x0] * (1 - tx) * ty + bg[(y0 + 1) * bw + x0 + 1] * tx * ty;
        var o = Math.min(255, g[y * W + x] * 255 / Math.max(b, 24));
        out[y * W + x] = o;
      }
    }
    // contrast stretch using percentiles
    var hist = new Uint32Array(256);
    for (i = 0; i < n; i++) hist[out[i] | 0]++;
    var acc = 0; for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * 0.005) { lo = i; break; } }
    acc = 0; for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.02) { hi = i; break; } }
    var k = 255 / Math.max(20, hi - lo);
    for (i = 0; i < n; i++) { var c = (out[i] - lo) * k; c = c < 0 ? 0 : c > 255 ? 255 : c; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = c; d[i * 4 + 3] = 255; }
    ctx.putImageData(id, 0, 0);
    cv.scaleFromOriginal = scale;
    return cv;
  }
  function maxFilter(a, w, h, r) {
    var o = new Float32Array(a.length);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var m = 0;
      for (var dy = -r; dy <= r; dy++) for (var dx = -r; dx <= r; dx++) {
        var yy = Math.min(h - 1, Math.max(0, y + dy)), xx = Math.min(w - 1, Math.max(0, x + dx));
        if (a[yy * w + xx] > m) m = a[yy * w + xx];
      }
      o[y * w + x] = m;
    }
    return o;
  }
  function boxBlur(a, w, h, r) {
    var t = new Float32Array(a.length), o = new Float32Array(a.length), x, y, k, s, c;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { s = 0; c = 0; for (k = -r; k <= r; k++) { var xx = x + k; if (xx >= 0 && xx < w) { s += a[y * w + xx]; c++; } } t[y * w + x] = s / c; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { s = 0; c = 0; for (k = -r; k <= r; k++) { var yy = y + k; if (yy >= 0 && yy < h) { s += t[yy * w + x]; c++; } } o[y * w + x] = s / c; }
    return o;
  }

  function linesFromResult(data, scale) {
    var lines = [];
    (data.blocks || []).forEach(function (b) { (b.paragraphs || []).forEach(function (p) { (p.lines || []).forEach(function (l) {
      lines.push({
        y: l.bbox.y0 / scale, h: (l.bbox.y1 - l.bbox.y0) / scale,
        words: l.words.map(function (w) { return { t: w.text, x0: w.bbox.x0 / scale, x1: w.bbox.x1 / scale, conf: w.confidence }; })
      });
    }); }); });
    return lines;
  }

  var worker = null;
  function getWorker(base, onProgress) {
    if (worker) return Promise.resolve(worker);
    var abs = function (p) { return new URL(p, base || location.href).href; };
    return root.Tesseract.createWorker('eng', 1, {
      workerPath: abs('vendor/tesseract/worker.min.js'),
      corePath: abs('vendor/tesseract/core'),
      langPath: abs('vendor/tesseract/lang'),
      workerBlobURL: false,
      cacheMethod: 'none',
      gzip: true,
      logger: function (m) { if (onProgress && m.status === 'recognizing text') onProgress(m.progress); }
    }).then(function (w) {
      return w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' }).then(function () { worker = w; return w; });
    });
  }

  /**
   * Scan a picture File. opts: { rotate, widths, onStep(label, fraction) }.
   * Resolves to { schedule, passes } — schedule.courses is empty when nothing could be read.
   */
  function scanImage(file, opts) {
    opts = opts || {};
    var widths = opts.widths || [1800, 2400, 3200];
    var step = opts.onStep || function () {};
    var passRows = [], sawText = 0;
    return loadImage(file).then(function (img) {
      step('Getting the text reader ready', 0);
      var cur = 0;
      return getWorker(opts.base, function (p) { step('Reading the schedule (' + (cur + 1) + ' of ' + widths.length + ')', (cur + p) / widths.length); })
        .then(function (w) {
          var chain = Promise.resolve();
          widths.forEach(function (tw, i) {
            chain = chain.then(function () {
              cur = i;
              step('Reading the schedule (' + (i + 1) + ' of ' + widths.length + ')', i / widths.length);
              var cv = cleanUp(img, tw, opts.rotate);
              return w.recognize(cv, {}, { blocks: true, text: true }).then(function (r) {
                sawText += (r.data.text || '').length;
                passRows.push(parsePass(linesFromResult(r.data, cv.scaleFromOriginal)));
                cv.width = cv.height = 0;
              });
            });
          });
          return chain;
        })
        .then(function () {
          URL.revokeObjectURL(img.src);
          step('Organizing your schedule', 1);
          var rows = mergePasses(passRows);
          return { schedule: buildSchedule(rows), rows: rows, sawText: sawText };
        });
    });
  }

  var api = {
    parsePass: parsePass, mergePasses: mergePasses, buildSchedule: buildSchedule, blocks: blocks,
    readRange: readRange, readDay: readDay, readCode: readCode, readTermDates: readTermDates, cleanTitle: cleanTitle,
    shortName: shortName, linesFromResult: linesFromResult, scanImage: scanImage, cleanUp: cleanUp, PALETTE: PALETTE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SchedScan = api;
})(typeof self !== 'undefined' ? self : this);
