"use strict";
/* ===================================================================================
   133_qadash.js — QA DASHBOARD §6 / QA Phase 17 (Doi 16)
   Dashboard 10 tab: Overview, Frame Capture, Python Tests, Failed Frames,
   Error Details, Auto Repair, Before/After, Video Recording, Test History,
   Export Reports. Theo SPEC-QA-REPAIR.md muc 6.
   NGUON KET QUA THAT (khong bop so minh hoa 126/8/134 trong link):
   - S.testRows (11_tests.js — TESTS.runAll, chay that trong trinh duyet).
   - Session cua QAVIDEO (131) — video/frame da quay/render that.
   - Bao cao JSON nhap tu file (RigClaude 730 luat chay bang Pyodide/CPython,
     hoac bvh_html_test_report.json) — chi nhan dang {rows:[...]} hoac mang [...];
     neu QATEST (127) co thi dung QATEST.parseRigclaudeJson de doc dung dang
     RigClaude (--json) truoc.
   - Module 123–130 cua Doi 12/13/14/15 (QA / QACAP / QADEBUG / QATEST /
     QAREPAIR): KHONG co kho ket qua luu san — cac ham cua ho CHAY theo yeu cau
     (QA.runGroups, QATEST.runJsTests, QAREPAIR.detectErrors) nen collect()
     khong tu chay chung (ton thoi gian + can clip dang mo); dashboard co nut
     rieng "Chay QA Engine (123)" de chay QA.runGroups tren clip hien tai.
     Xem runQaEngineRows() ben duoi.
   BAO CAO XUAT (muc 6):
   - LAM DUOC: HTML Report, JSON Report, CSV Report (sinh that tu ket qua tren).
   - PNG Contact Sheet: lam duoc TRONG TRINH DUYET (ghep anh PNG thanh luoi bang
     canvas 2D) — can co anh (CAP.shots hoac frame cua QAVIDEO session).
   - MP4 Review Video: chi qua FFmpeg OFFLINE (sinh lenh, ghi ro).
   - PDF Report: CHUA CO — repo chua co jsPDF hay thu vien PDF nao; khong gia
     vo xuat PDF duoc. Tam dung HTML Report in ra PDF bang trinh duyet.
   Khong cham DOM. Lich su bao cao chi luu trong phien (toi da 20 muc).
   =================================================================================== */
const QADASH = (() => {
  const TABS = {
    overview:    { label: 'Overview', note: 'Tong quan: tong test, PASS/FAIL, ti le dat' },
    capture:     { label: 'Frame Capture', note: 'Anh frame da chup (CAP.shots / QAVIDEO session)' },
    tests:       { label: 'Python Tests', note: 'Ket qua test (S.testRows + bao cao JSON nhap vao)' },
    failed:      { label: 'Failed Frames', note: 'Danh sach frame loi (trich tu ket qua test)' },
    errors:      { label: 'Error Details', note: 'Chi tiet tung loi: nhom, ten, gia tri, frame' },
    repair:      { label: 'Auto Repair', note: 'Sua loi tu dong — cho module 129/130 (Doi 15)' },
    beforeafter: { label: 'Before/After', note: 'So sanh truoc/sau sua (cap frame QAVIDEO)' },
    video:       { label: 'Video Recording', note: 'Video da quay/render (QAVIDEO sessions)' },
    history:     { label: 'Test History', note: 'Lich su cac lan chay test trong phien' },
    export:      { label: 'Export Reports', note: 'Xuat bao cao HTML / JSON / CSV / Contact Sheet / MP4 (FFmpeg)' },
  };
  const TAB_IDS = Object.keys(TABS);
  const history = [];
  let histSeq = 0;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const escCsv = v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const escHtml = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function tabFor(id) { return TABS[id] ? id : 'overview'; }
  function frameOf(r) {
    const hay = [r.name, r.detail, r.value].join(' ');
    const m = /frame\s*#?(\d+)/i.exec(hay);
    return m ? +m[1] : null;
  }
  function normalizeRow(r, source) {
    const status = (r.status || r.result || 'INFO').toUpperCase();
    return { id: r.id || (source + ':' + (r.group || '?') + ':' + (r.name || '?')),
      group: r.group || 'QA', name: r.name || '(khong ten)',
      status: ['PASS', 'FAIL', 'WARN', 'INFO'].indexOf(status) >= 0 ? status : 'INFO',
      value: r.value == null ? '' : String(r.value), detail: r.detail || '',
      frame: (r.frame != null ? r.frame : frameOf(r)), source: source || 'unknown' };
  }
  function collect() {
    /* Gom ket qua that tu cac nguon dang co. Khong co nguon nao thi tra rong
       + ghi ro trong warnings — khong bop so. */
    const rows = [], warnings = [];
    const A = (typeof window !== 'undefined' && window.BVHAPP) ? window.BVHAPP : null;
    if (A && A.S && Array.isArray(A.S.testRows) && A.S.testRows.length) {
      A.S.testRows.forEach(r => rows.push(normalizeRow(r, 'TESTS.runAll (11_tests.js)')));
    } else warnings.push('Chua co S.testRows — chay test o tab 5 · Kiem thu (TESTS.runAll) truoc');
    if (A && A.QAVIDEO) {
      A.QAVIDEO.listSessions().forEach(s => {
        rows.push(normalizeRow({ group: 'Video', name: 'Session #' + s.id + ' ' + s.clipName + ' (' + s.mode + ')', status: s.status === 'rendered' || s.status === 'recorded' ? 'PASS' : 'INFO',
          value: s.frames.length + ' frame · ' + s.format + ' ' + s.resolution, detail: 'frame ' + s.startFrame + '–' + s.endFrame }, 'QAVIDEO (131)'));
      });
    }
    /* Diem tich hop Doi 12/13/14/15 (123–130) — cac module nay KHONG giu kho
       ket qua luu san (khong co listRows): ham cua ho chay theo yeu cau tren
       clip dang mo. Ghi ro tung cai de collect() khong gia vo co du lieu. */
    [['QA', 'QA Engine (123_qa.js: runGroups)'], ['QACAP', 'QA Frame Capture (123_qacapture.js)'],
     ['QADEBUG', 'QA Debugger (125_qadebug.js)'], ['QATEST', 'QA Python Tests (127_qatest.js)'],
     ['QAREPAIR', 'QA Auto Repair (129_qarepair.js)'],
     ['QAX', 'QA mirror (125_qa.js, Doi 8 — tab QA & Repair rieng)']].forEach(pair => {
      const key = pair[0], label = pair[1];
      if (A && A[key]) warnings.push(label + ': co san — chay theo yeu cau (nut "Chay QA Engine" / tab rieng), khong co kho ket qua luu san de gom');
      else warnings.push(label + ': chua co — cho module');
    });
    if (A && A.ANALYZER && typeof A.ANALYZER.selfCheck === 'function') {
      try { const sc = A.ANALYZER.selfCheck();
        rows.push(normalizeRow({ group: 'Analyzer', name: 'ANALYZER.selfCheck', status: sc.fail === 0 ? 'PASS' : 'FAIL', value: sc.pass + '/' + sc.total + ' PASS', detail: '' }, 'ANALYZER (119)'));
      } catch (e) { warnings.push('ANALYZER.selfCheck loi: ' + e.message); }
    }
    return { rows, warnings };
  }
  function runQaEngineRows() {
    /* Chay QA.runGroups (123_qa.js) tren clip hien tai, doi thanh rows chuan
       cua dashboard. Tra {ok, rows, totals|reason}. SKIP -> INFO (dashboard chi
       co 4 muc PASS/FAIL/WARN/INFO). Frame loi theo nhom nam trong detail. */
    const A = (typeof window !== 'undefined' && window.BVHAPP) ? window.BVHAPP : null;
    if (!A || !A.QA || typeof A.QA.runGroups !== 'function') return { ok: false, reason: 'QA.runGroups chua co — cho module 123_qa.js' };
    if (!A.S || !A.S.target || !A.S.anim) return { ok: false, reason: 'Chua co nhan vat/clip dang mo (can S.target + S.anim)' };
    try {
      const out = A.QA.runGroups(A.S.target, A.S.anim, {});
      const rows = [];
      (out.groups || []).forEach(g => {
        (g.checks || []).forEach(c => {
          rows.push(normalizeRow({ group: g.name || g.id, name: c.name,
            status: c.status === 'SKIP' ? 'INFO' : c.status, value: c.value,
            detail: (c.detail || '') + (g.failedFrames && g.failedFrames.length ? ' · frame loi: ' + g.failedFrames.join(', ') : ''),
            frame: null }, 'QA.runGroups (123_qa.js)'));
        });
      });
      return { ok: true, rows, totals: out.totals || null, clip: out.clip || '' };
    } catch (e) { return { ok: false, reason: 'QA.runGroups loi: ' + e.message }; }
  }
  function summarize(rows) {
    const s = { total: rows.length, pass: 0, fail: 0, warn: 0, info: 0, byGroup: {}, failedFrames: [] };
    const ff = {};
    rows.forEach(r => {
      if (r.status === 'PASS') s.pass++;
      else if (r.status === 'FAIL') s.fail++;
      else if (r.status === 'WARN') s.warn++;
      else s.info++;
      s.byGroup[r.group] = s.byGroup[r.group] || { total: 0, pass: 0, fail: 0, warn: 0, info: 0 };
      s.byGroup[r.group].total++;
      if (r.status === 'PASS') s.byGroup[r.group].pass++;
      else if (r.status === 'FAIL') s.byGroup[r.group].fail++;
      else if (r.status === 'WARN') s.byGroup[r.group].warn++;
      else s.byGroup[r.group].info++;
      if (r.status === 'FAIL' && r.frame != null) {
        ff[r.frame] = ff[r.frame] || { frame: r.frame, count: 0, names: [] };
        ff[r.frame].count++;
        if (ff[r.frame].names.length < 5) ff[r.frame].names.push(r.name);
      }
    });
    s.passPct = s.total ? +((s.pass / s.total) * 100).toFixed(1) : 0;
    s.failedFrames = Object.keys(ff).map(k => ff[k]).sort((a, b) => a.frame - b.frame);
    return s;
  }
  function addImportedReport(data, label) {
    /* Nhan bao cao JSON: {rows:[...]} hoac [...] truc tiep. Neu QATEST (127)
       co thi thu QATEST.parseRigclaudeJson truoc (dung dang RigClaude --json).
       Tra {ok, summary|reason}. */
    const A = (typeof window !== 'undefined' && window.BVHAPP) ? window.BVHAPP : null;
    if (A && A.QATEST && typeof A.QATEST.parseRigclaudeJson === 'function') {
      try {
        const p = A.QATEST.parseRigclaudeJson(data);
        if (p && p.ok && Array.isArray(p.items)) {
          const norm = p.items.map(r => normalizeRow(r, label || 'RigClaude JSON (QATEST.parseRigclaudeJson)'));
          const sum = summarize(norm);
          const rec = { id: ++histSeq, date: new Date().toISOString(), label: label || 'RigClaude JSON', rows: norm, summary: sum, score: p.score, score_new: p.score_new };
          history.push(rec); if (history.length > 20) history.shift();
          return { ok: true, record: rec };
        }
      } catch (e) { /* parse RigClaude that bai -> roi xuong dang generic ben duoi */ }
    }
    let rows = null;
    if (Array.isArray(data)) rows = data;
    else if (data && Array.isArray(data.rows)) rows = data.rows;
    else if (data && Array.isArray(data.results)) rows = data.results;
    if (!rows) return { ok: false, reason: 'File JSON khong dung dang — can {rows:[{group,name,status,value,detail,frame}]} hoac mang [...]' };
    const norm = rows.map(r => normalizeRow(r, label || 'imported JSON'));
    const sum = summarize(norm);
    const rec = { id: ++histSeq, date: new Date().toISOString(), label: label || 'imported JSON', rows: norm, summary: sum };
    history.push(rec); if (history.length > 20) history.shift();
    return { ok: true, record: rec };
  }
  function recordRun(rows, label) {
    const norm = rows.map(r => normalizeRow(r, label || 'run'));
    const rec = { id: ++histSeq, date: new Date().toISOString(), label: label || 'run', rows: norm, summary: summarize(norm) };
    history.push(rec); if (history.length > 20) history.shift();
    return rec;
  }
  function listHistory() { return history.slice(); }
  function toJSONReport(rows, meta) {
    const sum = summarize(rows);
    return { app: 'CASCADEUR AI PRO STUDIO — QA Dashboard (Phase 17)', version: 1,
      generatedAt: new Date().toISOString(), meta: meta || {}, summary: sum, results: rows };
  }
  function toCSV(rows) {
    const head = ['id', 'group', 'name', 'status', 'value', 'detail', 'frame', 'source'];
    const lines = [head.join(',')];
    rows.forEach(r => lines.push([r.id, r.group, r.name, r.status, r.value, r.detail, r.frame == null ? '' : r.frame, r.source].map(escCsv).join(',')));
    return lines.join('\n');
  }
  function toHTML(rows, meta) {
    const sum = summarize(rows);
    const trs = rows.map(r => '<tr><td>' + r.status + '</td><td>' + escHtml(r.group) + '</td><td>' + escHtml(r.name) + '</td><td>' + escHtml(r.value) + '</td><td>' + escHtml(r.detail) + '</td><td>' + (r.frame == null ? '' : r.frame) + '</td><td>' + escHtml(r.source) + '</td></tr>').join('');
    const groups = Object.keys(sum.byGroup).map(g => { const b = sum.byGroup[g]; return '<li>' + escHtml(g) + ': ' + b.pass + ' PASS / ' + b.fail + ' FAIL / ' + b.warn + ' WARN / ' + b.total + ' tong</li>'; }).join('');
    return '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>QA Report — CASCADEUR AI PRO STUDIO</title>' +
      '<style>body{font-family:sans-serif;margin:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 8px;text-align:left;font-size:13px}.fail{color:#c00}.pass{color:#080}</style></head><body>' +
      '<h1>QA Report — CASCADEUR AI PRO STUDIO (Phase 17)</h1>' +
      '<p>Tao luc: ' + escHtml(new Date().toISOString()) + ' · ' + escHtml((meta && meta.clip) || '') + '</p>' +
      '<h2>Tong quan</h2><p>Tong: <b>' + sum.total + '</b> · <span class="pass">PASS ' + sum.pass + '</span> · <span class="fail">FAIL ' + sum.fail + '</span> · WARN ' + sum.warn + ' · INFO ' + sum.info + ' · Dat ' + sum.passPct + '%</p>' +
      '<p>Frame loi: ' + (sum.failedFrames.length ? sum.failedFrames.map(f => 'f' + f.frame + ' (' + f.count + ')').join(', ') : 'khong co') + '</p>' +
      '<h2>Theo nhom</h2><ul>' + groups + '</ul>' +
      '<h2>Chi tiet</h2><table><tr><th>Status</th><th>Nhom</th><th>Ten</th><th>Gia tri</th><th>Chi tiet</th><th>Frame</th><th>Nguon</th></tr>' + trs + '</table>' +
      '<p><i>So lieu la ket qua chay that (S.testRows / QAVIDEO / bao cao JSON nhap vao). Khong dung so minh hoa.</i></p></body></html>';
  }
  function toPDF() {
    /* CHUA CO — repo chua co jsPDF hay thu vien PDF nao. */
    return { ok: false, reason: 'CHUA CO — can jsPDF hoac thu vien PDF; repo chua co thu vien nay. Tam dung HTML Report roi in ra PDF bang trinh duyet (Ctrl+P → Save as PDF).' };
  }
  function contactSheet(shotUrls, cols) {
    /* Ghep anh PNG (dataURL) thanh contact sheet. Can trinh duyet (canvas 2D). */
    if (typeof document === 'undefined' || typeof Image === 'undefined')
      return Promise.resolve({ ok: false, reason: 'Can trinh duyet (canvas 2D + Image) — Node khong ghep duoc' });
    if (!shotUrls || !shotUrls.length) return Promise.resolve({ ok: false, reason: 'Khong co anh nao — chup frame truoc (tab Kiem thu / QAVIDEO session)' });
    const n = Math.max(1, Math.min(cols || 4, 8));
    return new Promise(resolve => {
      const load = url => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('khong doc duoc anh')); im.src = url; });
      Promise.all(shotUrls.map(load)).then(ims => {
        const cw = ims[0].width, ch = ims[0].height, rowsN = Math.ceil(ims.length / n);
        const c = document.createElement('canvas'); c.width = cw * n; c.height = ch * rowsN;
        const g = c.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, c.width, c.height);
        ims.forEach((im, i) => g.drawImage(im, (i % n) * cw, Math.floor(i / n) * ch));
        resolve({ ok: true, url: c.toDataURL('image/png'), width: c.width, height: c.height, shots: ims.length });
      }).catch(e => resolve({ ok: false, reason: 'Contact sheet loi: ' + e.message }));
    });
  }
  function reviewVideoCmd(pngDir, fps, outFile) {
    const f = fps || 30;
    return { ok: true, format: 'mp4 (FFmpeg offline)',
      cmd: 'ffmpeg -framerate ' + f + ' -i ' + (pngDir || '.') + '/frame_%04d.png -c:v libx264 -pix_fmt yuv420p -crf 18 ' + (outFile || 'qa_review') + '.mp4',
      note: 'MP4 Review Video chi lam duoc qua FFmpeg OFFLINE tu PNG Sequence — trinh duyet khong ma hoa H.264 truc tiep. Khong co audio track.' };
  }

  /* ---------------- selfCheck — chay duoc trong Node ---------------- */
  /* Luu y: SAMPLE_ROWS la du lieu GIA TAO de kiem bo sinh bao cao (fixture),
     KHONG phai ket qua test that — selfCheck ghi ro dieu nay, khong bao so nay
     thanh ket qua QA that. */
  const SAMPLE_ROWS = [
    { group: 'Skeleton', name: 'Bone count frame 42', status: 'FAIL', value: '26/27', detail: 'Thieu xuong LeftHand frame 42', frame: 42 },
    { group: 'Foot', name: 'Foot sliding frame 42', status: 'FAIL', value: '18.2 mm', detail: 'Chan trai truot qua nguong 15 mm frame 42', frame: 42 },
    { group: 'Foot', name: 'Foot sliding frame 87', status: 'FAIL', value: '21.0 mm', detail: 'Chan phai truot frame 87', frame: 87 },
    { group: 'Pose', name: 'Joint limit, elbow', status: 'WARN', value: '178 deg', detail: 'Khuyu gan gioi han', frame: 10 },
    { group: 'Skeleton', name: 'Hierarchy OK', status: 'PASS', value: '27 bones', detail: '' },
    { group: 'Loop', name: 'Loop continuity', status: 'PASS', value: '0.4 mm', detail: '' },
  ];
  function selfCheck() {
    const checks = [];
    const ck = (name, ok, value, detail) => checks.push({ name, ok: !!ok, value: value == null ? '' : String(value), detail: detail || '' });
    ck('TABS du 10 tab muc 6', TAB_IDS.length === 10, TAB_IDS.join(','));
    ck('tabFor tra ve tab hop le; tab la -> overview', tabFor('tests') === 'tests' && tabFor('khong_co') === 'overview', 'tests/overview');
    const rows = SAMPLE_ROWS.map(r => normalizeRow(r, 'selfCheck-fixture'));
    const sum = summarize(rows);
    ck('summarize fixture: total=6 pass=2 fail=3 warn=1', sum.total === 6 && sum.pass === 2 && sum.fail === 3 && sum.warn === 1, sum.pass + '/' + sum.fail + '/' + sum.warn + '/' + sum.total);
    ck('failedFrames = [42, 87], f42 co 2 loi', sum.failedFrames.length === 2 && sum.failedFrames[0].frame === 42 && sum.failedFrames[0].count === 2 && sum.failedFrames[1].frame === 87, JSON.stringify(sum.failedFrames.map(f => f.frame + ':' + f.count)));
    ck('passPct = 33.3', sum.passPct === 33.3, String(sum.passPct));
    const csv = toCSV(rows);
    ck('toCSV: co header + 6 dong + escape dau phay/trich dan', csv.split('\n').length === 7 && csv.indexOf('id,group,name,status,value,detail,frame,source') === 0 && csv.indexOf('"Chan trai truot') < 0, csv.split('\n')[0]);
    const escRow = normalizeRow({ group: 'X', name: 'a,"b"', status: 'PASS', value: '1,2', detail: 'noi "trich"', frame: 1 }, 't');
    const csv2 = toCSV([escRow]);
    ck('toCSV escape dung: dau phay -> quote kep, quote -> double', csv2.indexOf('"a,""b"""') >= 0 && csv2.indexOf('"1,2"') >= 0, csv2.split('\n')[1]);
    const jr = toJSONReport(rows, { clip: 'Walk' });
    ck('toJSONReport: parse lai duoc + summary khop', JSON.parse(JSON.stringify(jr)).summary.total === 6 && jr.meta.clip === 'Walk', 'total=6');
    const html = toHTML(rows, { clip: 'Walk' });
    ck('toHTML: chua so tong + escape < > trong ten', html.indexOf('>6<') >= 0 || html.indexOf('Tong: <b>6</b>') >= 0, 'html ' + html.length + ' ky tu');
    const badHtml = toHTML([normalizeRow({ group: 'X', name: '<script>alert(1)</script>', status: 'PASS', value: '', detail: '' }, 't')], {});
    ck('toHTML escape HTML trong ten (khong cho script lot)', badHtml.indexOf('<script>alert') < 0 && badHtml.indexOf('&lt;script&gt;') >= 0, 'escaped');
    const pdf = toPDF();
    ck('toPDF tra ok:false + ghi ro CHUA CO (khong gia vo co PDF)', !pdf.ok && pdf.reason.indexOf('CHUA CO') === 0, pdf.reason.slice(0, 40));
    const imp = addImportedReport({ rows: SAMPLE_ROWS }, 'fixture-import');
    ck('addImportedReport nhan {rows} + luu history', imp.ok && imp.record.summary.total === 6 && listHistory().length >= 1, 'history=' + listHistory().length);
    const impBad = addImportedReport({ foo: 1 }, 'bad');
    ck('addImportedReport tu choi JSON sai dang', !impBad.ok && impBad.reason.indexOf('khong dung dang') >= 0, impBad.reason.slice(0, 30));
    ck('frameOf trich duoc frame tu detail', frameOf({ name: 'x', detail: 'loi frame 123', value: '' }) === 123, '123');
    ck('runQaEngineRows bao ro khi QA chua co (Node, khong BVHAPP.QA)', (function () { const r = runQaEngineRows(); return !r.ok && r.reason.indexOf('123_qa.js') >= 0; })(), 'cho module 123_qa.js');
    ck('frameOf tra null khi khong co frame', frameOf({ name: 'x', detail: '', value: '' }) === null, 'null');
    const rv = reviewVideoCmd('.', 30, 'qa_review');
    ck('reviewVideoCmd: lenh ffmpeg mp4 + ghi ro offline', rv.cmd.indexOf('ffmpeg') === 0 && rv.cmd.slice(-4) === '.mp4' && rv.note.indexOf('OFFLINE') >= 0, rv.cmd);
    const pass = checks.filter(c => c.ok).length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  return { TABS, TAB_IDS, tabFor, frameOf, normalizeRow, collect, runQaEngineRows, summarize, addImportedReport,
    recordRun, listHistory, toJSONReport, toCSV, toHTML, toPDF, contactSheet, reviewVideoCmd, selfCheck };
})();

if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.QADASH = QADASH;
