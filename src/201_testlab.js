"use strict";
/* 201_testlab.js — Test Lab core (Phase 12) · Doi 11, CaRong.
   Logic thuan, khong DOM (UI o 202_ui_testlab.js). Ngan gon:
   · Registry: danh sach suite/case lay tu data/testlab-registry.json
     (suy ra tu RigClaude diagnosis_rules.json 730 luat — Doi 2/3/6 CHUA
     sinh registry trong thu muc vong, ghi ro nguon o registry.meta).
   · KHONG FAKE PASS: case chua chay co status NOT TESTED; ket qua chi
     co sau khi chay that (JS-side) hoac nap bao cao JSON that.
   · TRUNG THUC VE NOI CHAY:
       - JS-side: QATEST.runJsTests (127) do that tren sc.anims dang mo.
       - Pyodide: chi khi window.pyodide san sang (pattern RigPython.html).
       - CPython/RigClaude: CHI chay tren VM, UI chi DOC file JSON bao cao
         trong qa-run/ — moi ket qua kieu nay gan nhan origin 'vm-cpython'
         + chu thich "chay tren VM — khong phai chay live trong trinh duyet".
   · Multi-pass: Quick 1 / Standard 3 / Professional 5 / Ultimate 10 /
     Extreme 20 — chay lai bo check JS-side moi pass, co nut dung.
   · Scheduler: Run Now / Every Save / After Export / After Retarget /
     After Repair / On Open / On Batch Import / Scheduled / Nightly /
     Full Regression — chi ghi log + trang thai trong trang; trigger su kien
     phai duoc module khac goi TESTLAB.fire(trigger) (khong tu gia lap su kien).
   · Repair workflow: preview + approve, KHONG tu sua; ap dung chi qua
     A.QAREPAIR (129/130) neu co, neu khong thi bao ro "chua co module sua".
   · Lich su run: localStorage 'testlab.history.v1' (toi da 50), co the tat.
   · Interface Video Mocap Studio (vong carong-videomocap, 135/136):
     CHI doc su hien dien + ten interface (VIDEOMOCAP / VIDEOMOCAPUI,
     backends() doc-only) — KHONG sua code ho, KHONG copy code ho.
   Tuong thich Chrome cu: khong dung ?. / ?? / replaceAll / Array.at.
   Node-safe: selfCheck() chay duoc bang node (khong can trinh duyet). */
(function () {
  var A = (typeof window !== 'undefined' && window.BVHAPP) ? window.BVHAPP : null;

  var STATUSES = ['PASS', 'FAIL', 'WARNING', 'SKIPPED', 'BLOCKED', 'NOT TESTED'];
  var PRESETS = [
    { id: 'quick', label: 'Quick', passes: 1 },
    { id: 'standard', label: 'Standard', passes: 3 },
    { id: 'professional', label: 'Professional', passes: 5 },
    { id: 'ultimate', label: 'Ultimate', passes: 10 },
    { id: 'extreme', label: 'Extreme', passes: 20 }
  ];
  var TRIGGERS = [
    { id: 'run-now', label: 'Run Now' },
    { id: 'every-save', label: 'Every Save' },
    { id: 'after-export', label: 'After Export' },
    { id: 'after-retarget', label: 'After Retarget' },
    { id: 'after-repair', label: 'After Repair' },
    { id: 'on-open', label: 'On Open' },
    { id: 'on-batch-import', label: 'On Batch Import' },
    { id: 'scheduled', label: 'Scheduled' },
    { id: 'nightly', label: 'Nightly' },
    { id: 'full-regression', label: 'Full Regression' }
  ];
  var REGISTRY_URL = 'data/testlab-registry.json';
  var HISTORY_KEY = 'testlab.history.v1';
  var HISTORY_MAX = 50;

  var state = {
    registry: null, registrySource: '',
    results: {},          // caseId -> {status, value, detail, clip, origin, runAt, pass}
    passes: [],           // [{n, counts, ms, origin}]
    vmReports: [],        // bao cao VM da nap [{file, source_file, counts, items, runAt}]
    history: [],
    running: false, stopRequested: false,
    sched: { trigger: 'run-now', enabled: false, log: [], lastRun: null, timer: null }
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function nowIso() { return new Date().toISOString(); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ---------- registry ---------- */
  function loadRegistry(data) {
    if (!data || !Array.isArray(data.cases)) return { ok: false, error: 'registry thieu cases[]' };
    state.registry = data;
    state.registrySource = (data.meta && data.meta.source) || 'khong ro nguon';
    state.results = {};
    data.cases.forEach(function (c) {
      state.results[c.id] = { status: 'NOT TESTED', value: '', detail: '', clip: '',
        origin: 'not-run', runAt: null, pass: null };
    });
    return { ok: true, suites: (data.suites || []).length, cases: data.cases.length,
      source: state.registrySource };
  }
  function fetchRegistry(url) {
    url = url || REGISTRY_URL;
    if (typeof fetch === 'undefined') return Promise.resolve({ ok: false, error: 'khong co fetch (Node cu / file://)' });
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' — ' + url);
      return r.json();
    }).then(function (d) { return loadRegistry(d); })
      .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
  }
  function caseById(id) {
    if (!state.registry) return null;
    for (var i = 0; i < state.registry.cases.length; i++) {
      if (state.registry.cases[i].id === id) return state.registry.cases[i];
    }
    return null;
  }
  function suiteCases(suiteId) {
    if (!state.registry) return [];
    return state.registry.cases.filter(function (c) { return c.group === suiteId; });
  }
  function counts() {
    var c = { PASS: 0, FAIL: 0, WARNING: 0, SKIPPED: 0, BLOCKED: 0, 'NOT TESTED': 0 };
    Object.keys(state.results).forEach(function (k) {
      var s = state.results[k].status;
      if (c[s] == null) c[s] = 0;
      c[s]++;
    });
    return c;
  }

  /* ---------- bao cao VM (CPython) — chi DOC file JSON, khong gia vo chay live ---------- */
  function parseVmReport(data) {
    if (A && A.QATEST && A.QATEST.parseRigclaudeJson) {
      var p = A.QATEST.parseRigclaudeJson(data);
      if (!p.ok) return p;
      p.origin = 'vm-cpython';
      p.originLabel = 'chay tren VM — khong phai chay live trong trinh duyet';
      return p;
    }
    var rep = Array.isArray(data) ? data[0] : data;
    if (!rep || !Array.isArray(rep.items)) return { ok: false, error: 'JSON khong phai bao cao RigClaude (thieu items)' };
    var items = rep.items.map(function (it) {
      return { id: it.id, group: it.group, name: it.name, status: it.status,
        value: String(it.value == null ? '' : it.value), detail: it.detail || '',
        clip: it.clip || '', class: classify(it) };
    });
    var c = { PASS: 0, WARN: 0, FAIL: 0, INFO: 0 };
    items.forEach(function (it) { if (c[it.status] != null) c[it.status]++; });
    return { ok: true, file: rep.file || '', counts: c, items: items,
      origin: 'vm-cpython', originLabel: 'chay tren VM — khong phai chay live trong trinh duyet' };
  }
  function applyVmReport(parsed, fileName) {
    if (!parsed || !parsed.ok) return { ok: false, error: (parsed && parsed.error) || 'bao cao loi' };
    var applied = 0, unknown = 0;
    parsed.items.forEach(function (it) {
      var st = it.status === 'WARN' ? 'WARNING' : it.status;
      if (STATUSES.indexOf(st) < 0) st = 'BLOCKED';
      if (state.results[it.id]) {
        state.results[it.id] = { status: st, value: it.value || '', detail: it.detail || '',
          clip: it.clip || '', origin: 'vm-cpython', runAt: nowIso(), pass: null };
        applied++;
      } else unknown++;
    });
    var rec = { file: fileName || parsed.file || '', source_file: parsed.file || '',
      counts: parsed.counts, items: parsed.items.length, applied: applied, unknown: unknown,
      originLabel: parsed.originLabel, runAt: nowIso() };
    state.vmReports.push(rec);
    return { ok: true, applied: applied, unknown: unknown, report: rec };
  }
  function loadVmReportFile(url) {
    if (typeof fetch === 'undefined') return Promise.resolve({ ok: false, error: 'khong co fetch' });
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' — ' + url);
      return r.json();
    }).then(function (d) { return applyVmReport(parseVmReport(d), url); })
      .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
  }

  /* ---------- chay JS-side (that, tren scene dang mo) ---------- */
  function classify(it) {
    var s = it.status;
    if (s === 'FAIL') return 'A';
    if (s === 'WARN') return 'B';
    if (s === 'PASS') return 'C';
    return 'D';
  }
  function runJsOnce(sc, opts) {
    opts = opts || {};
    if (!A || !A.QATEST || !A.QATEST.runJsTests) {
      return { ok: false, errors: ['QATEST (127) chua nap — khong chay duoc check JS-side'] };
    }
    var res = A.QATEST.runJsTests(sc, opts);
    if (!res.ok) return res;
    res.items.forEach(function (it) {
      var st = it.status === 'WARN' ? 'WARNING' : it.status;
      if (state.results[it.id]) {
        state.results[it.id] = { status: st, value: it.value || '', detail: it.detail || '',
          clip: it.clip || '', origin: 'js-browser', runAt: nowIso(), pass: opts.pass || null };
      }
    });
    res.origin = 'js-browser';
    res.originLabel = 'chay live trong trinh duyet (JS-side, QATEST 127)';
    return res;
  }
  function presetById(id) {
    for (var i = 0; i < PRESETS.length; i++) if (PRESETS[i].id === id) return PRESETS[i];
    return PRESETS[0];
  }
  /* Multi-pass: chay lai runJsOnce moi pass. Tra Promise o trinh duyet
     (chunked bang setTimeout de UI phan hoi), dong bo o Node. */
  function runMultiPass(sc, opts, onProgress, onDone) {
    opts = opts || {};
    var preset = presetById(opts.preset || 'standard');
    var total = preset.passes;
    state.running = true; state.stopRequested = false; state.passes = [];
    var started = Date.now();
    var passNo = 0;
    function finish() {
      state.running = false;
      var summary = { preset: preset.id, passes: total, done: state.passes.length,
        stopped: state.stopRequested, ms: Date.now() - started,
        counts: counts(), passesDetail: clone(state.passes), runAt: nowIso() };
      addHistory(summary);
      if (onDone) onDone(summary);
      return summary;
    }
    function step() {
      if (state.stopRequested || passNo >= total) return finish();
      passNo++;
      var r = runJsOnce(sc, { pass: passNo, only: opts.only || null });
      state.passes.push({ n: passNo, ok: !!r.ok, counts: r.counts || null,
        errors: r.errors || [], ms: r.ms || 0, origin: 'js-browser' });
      if (onProgress) onProgress(passNo, total, r);
      if (typeof setTimeout !== 'undefined') setTimeout(step, 0);
      else step();
    }
    step();
    return { started: true, preset: preset.id, passes: total };
  }
  function stopRun() { state.stopRequested = true; return { ok: true, note: 'da yeu cau dung sau pass hien tai' }; }

  /* ---------- Pyodide (chi khi san sang — pattern RigPython.html) ---------- */
  function pyodideStatus() {
    if (A && A.QATEST && A.QATEST.PYODIDE) return A.QATEST.PYODIDE.status();
    var has = (typeof window !== 'undefined' && (window.loadPyodide || window.pyodide));
    return { available: !!has, loaded: !!(typeof window !== 'undefined' && window.pyodide),
      version: '0.26.4',
      note: has ? 'Pyodide da nap trong trinh duyet'
        : 'Chua co Pyodide — mo RigPython.html hoac nap CDN jsDelivr v0.26.4; CPython tren VM van chay duoc rigclaude_test.py truc tiep.' };
  }

  /* ---------- error list: severity / category / frame / bone / suggested fix ---------- */
  function collectErrors() {
    var out = [];
    Object.keys(state.results).forEach(function (id) {
      var r = state.results[id];
      if (r.status !== 'FAIL' && r.status !== 'WARNING') return;
      var c = caseById(id);
      var sev = r.status === 'FAIL' ? 'ERROR' : 'WARNING';
      if (c && c.priority && c.priority.indexOf('P0') === 0) sev = 'CRITICAL';
      var frame = null, bone = '';
      var m = /f(\d+)/.exec(r.detail || '');
      if (m) frame = +m[1];
      var bm = /(mixamorig:[A-Za-z0-9_]+|[A-Za-z]+_(L|R)\b|toe_[LR]|Left[A-Z][A-Za-z]*|Right[A-Z][A-Za-z]*)/.exec(r.detail || '');
      if (bm) bone = bm[1];
      out.push({ id: id, severity: sev, category: (c && c.group) || '?',
        status: r.status, frame: frame, bone: bone, value: r.value,
        detail: r.detail, clip: r.clip, origin: r.origin,
        suggestedFix: (c && c.fix) || '', cause: (c && c.cause) || '' });
    });
    out.sort(function (a, b) {
      var rank = { CRITICAL: 0, ERROR: 1, WARNING: 2, INFO: 3 };
      return (rank[a.severity] - rank[b.severity]) || ((a.frame || 0) - (b.frame || 0));
    });
    return out;
  }

  /* ---------- repair workflow: preview + approve, KHONG tu sua ---------- */
  function repairPreview(errItem) {
    if (!errItem) return { ok: false, error: 'khong co loi de sua' };
    var hasRepair = !!(A && A.QAREPAIR);
    return { ok: true, id: errItem.id, severity: errItem.severity,
      frame: errItem.frame, bone: errItem.bone, clip: errItem.clip,
      suggestedFix: errItem.suggestedFix || '(chua co huong dan sua trong registry)',
      cause: errItem.cause || '',
      canApply: hasRepair,
      applyNote: hasRepair
        ? 'Ap dung qua QAREPAIR (129/130): sua tren BAN SAO, duyet moi ap, undo ve dung goc.'
        : 'CHUA CO module sua (QAREPAIR 129/130 chua nap) — chi xem preview, khong tu sua file.',
      warning: 'Khong tu dong sua file goc. Can duyet (Approve) moi ap dung.' };
  }
  function approveRepair(errItem, approved) {
    if (!approved) return { ok: false, error: 'chua duyet — khong ap dung sua' };
    if (!A || !A.QAREPAIR) {
      return { ok: false, error: 'QAREPAIR (129/130) chua nap — khong the ap dung sua, chi luu preview' };
    }
    try {
      var fn = A.QAREPAIR.applyFix || A.QAREPAIR.repair || null;
      if (typeof fn !== 'function') {
        return { ok: false, error: 'QAREPAIR da nap nhung khong co ham applyFix/repair — khong ap dung' };
      }
      var r = fn(errItem);
      return { ok: true, result: r, note: 'da goi QAREPAIR; kiem tra lai bang run sau khi sua' };
    } catch (e) {
      return { ok: false, error: 'QAREPAIR loi: ' + String(e && e.message || e) };
    }
  }

  /* ---------- lich su run ---------- */
  function loadHistory() {
    try {
      if (typeof localStorage === 'undefined') return [];
      var raw = localStorage.getItem(HISTORY_KEY);
      state.history = raw ? JSON.parse(raw) : [];
    } catch (e) { state.history = []; }
    return state.history;
  }
  function addHistory(summary) {
    state.history.unshift(summary);
    if (state.history.length > HISTORY_MAX) state.history.length = HISTORY_MAX;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
      }
    } catch (e) { /* bo qua: trinh duyet chan localStorage */ }
    return state.history;
  }
  function clearHistory() {
    state.history = [];
    try { if (typeof localStorage !== 'undefined') localStorage.removeItem(HISTORY_KEY); } catch (e) {}
    return true;
  }

  /* ---------- scheduler ---------- */
  function schedLog(msg) {
    state.sched.log.unshift({ at: nowIso(), msg: String(msg) });
    if (state.sched.log.length > 100) state.sched.log.length = 100;
  }
  function setTrigger(id, opts) {
    opts = opts || {};
    var found = null;
    TRIGGERS.forEach(function (t) { if (t.id === id) found = t; });
    if (!found) return { ok: false, error: 'trigger khong biet: ' + id };
    state.sched.trigger = id;
    state.sched.enabled = !!opts.enabled;
    if (state.sched.timer) { clearInterval(state.sched.timer); state.sched.timer = null; }
    if (state.sched.enabled && (id === 'scheduled' || id === 'nightly')) {
      var ms = id === 'nightly' ? 24 * 3600 * 1000 : (opts.intervalMs || 3600 * 1000);
      state.sched.intervalMs = ms;
      if (typeof setInterval !== 'undefined') {
        state.sched.timer = setInterval(function () { fire(id, { auto: true }); }, ms);
      }
    }
    schedLog('Scheduler: trigger = ' + found.label + ', ' + (state.sched.enabled ? 'BAT' : 'TAT') +
      (id === 'nightly' ? ' (lap lai 24h, chi khi trang mo)' : id === 'scheduled' ? ' (lap lai theo interval, chi khi trang mo)' : ''));
    return { ok: true, trigger: id, enabled: state.sched.enabled };
  }
  /* fire(trigger, ctx): module khac goi khi su kien that xay ra
     (vd. sau khi Export xong). TU than no KHONG tu kich hoat. */
  function fire(trigger, ctx) {
    ctx = ctx || {};
    schedLog('Trigger chay: ' + trigger + (ctx.auto ? ' (tu dong theo lich)' : ' (su kien that)'));
    if (!state.sched.enabled && trigger !== 'run-now') {
      schedLog('Bo qua ' + trigger + ': scheduler dang TAT');
      return { ok: false, error: 'scheduler dang TAT — bat scheduler truoc' };
    }
    if (state.running) {
      schedLog('Bo qua ' + trigger + ': dang co run chay');
      return { ok: false, error: 'dang co run chay' };
    }
    state.sched.lastRun = { trigger: trigger, at: nowIso() };
    var sc = (A && A.S) ? A.S.target : null;
    var res = runMultiPass(sc, { preset: (ctx && ctx.preset) || 'standard' }, ctx.onProgress || null, ctx.onDone || null);
    schedLog('Da khoi dong run (preset ' + res.preset + ', ' + res.passes + ' pass) tu trigger ' + trigger);
    return { ok: true, run: res };
  }
  function stopScheduler() {
    if (state.sched.timer) { clearInterval(state.sched.timer); state.sched.timer = null; }
    state.sched.enabled = false;
    schedLog('Scheduler: DA DUNG (tat + huy lich lap)');
    return { ok: true };
  }

  /* ---------- xuat bao cao ---------- */
  function exportJSON() {
    return JSON.stringify({ generated_at: nowIso(), engine: 'TESTLAB 201 (CaRong Test Lab)',
      registry_source: state.registrySource, counts: counts(),
      passes: state.passes, vmReports: state.vmReports,
      results: state.results, errors: collectErrors() }, null, 2);
  }
  function exportCSV() {
    var escQ = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var rows = [['rule', 'group', 'clip', 'status', 'origin', 'value', 'detail'].map(escQ).join(',')];
    Object.keys(state.results).forEach(function (id) {
      var r = state.results[id];
      var c = caseById(id);
      rows.push([id, c ? c.group : '', r.clip, r.status, r.origin, r.value, r.detail].map(escQ).join(','));
    });
    return rows.join('\n');
  }
  function exportHTML() {
    var c = counts();
    var rows = '';
    Object.keys(state.results).forEach(function (id) {
      var r = state.results[id];
      rows += '<tr><td>' + esc(id) + '</td><td>' + esc(r.clip) + '</td><td>' + esc(r.status) +
        '</td><td>' + esc(r.origin) + '</td><td>' + esc(r.value) + '</td><td>' + esc(r.detail) + '</td></tr>';
    });
    return '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Test Lab Report</title>' +
      '<style>body{font-family:system-ui,sans-serif}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px;text-align:left}</style></head><body>' +
      '<h1>CaRong Test Lab — bao cao</h1><p>Tao luc ' + esc(nowIso()) +
      '<br>Nguon registry: ' + esc(state.registrySource) +
      '<br>PASS ' + c.PASS + ' · FAIL ' + c.FAIL + ' · WARNING ' + c.WARNING +
      ' · SKIPPED ' + c.SKIPPED + ' · BLOCKED ' + c.BLOCKED + ' · NOT TESTED ' + c['NOT TESTED'] +
      '<br>Ket qua VM ghi ro "chay tren VM — khong phai chay live trong trinh duyet".</p>' +
      '<table><tr><th>Rule</th><th>Clip</th><th>Status</th><th>Origin</th><th>Value</th><th>Detail</th></tr>' +
      rows + '</table></body></html>';
  }

  /* ---------- interface Video Mocap Studio (chi doc, khong sua) ---------- */
  function videomocapStatus() {
    var core = !!(A && A.VIDEOMOCAP);
    var ui = !!(A && A.VIDEOMOCAPUI);
    var backends = [];
    if (core && typeof A.VIDEOMOCAP.backends === 'function') {
      try { backends = A.VIDEOMOCAP.backends() || []; } catch (e) { backends = []; }
    }
    return { loaded: core || ui, core: core, ui: ui,
      panelId: (A && A.VIDEOMOCAPUI && A.VIDEOMOCAPUI.PANEL_ID) || 'p-videomocap',
      tabId: (A && A.VIDEOMOCAPUI && A.VIDEOMOCAPUI.TAB_ID) || 'videomocap',
      backends: backends,
      note: 'Interface chi doc: Test Lab chi biet Video Mocap Studio da nap hay chua; ' +
        'clip tu Video Mocap duoc chon qua tab cua ho, khong goi ham xu ly cua ho.' };
  }
  function clipSources() {
    var out = [{ id: 'scene', label: 'Scene dang mo (sc.anims)' }];
    var vm = videomocapStatus();
    if (vm.loaded) out.push({ id: 'videomocap', label: 'Video Mocap Studio (tab 🎬 — chon clip o do)' });
    state.vmReports.forEach(function (r, i) {
      out.push({ id: 'vm:' + i, label: 'Bao cao VM: ' + r.file + ' (' + r.source_file + ')' });
    });
    return out;
  }

  /* ---------- selfCheck (Node-safe) ---------- */
  function selfCheck() {
    var checks = [];
    function ck(name, ok, value) { checks.push({ name: name, ok: !!ok, value: String(value == null ? '' : value) }); }
    /* selfCheck KHONG duoc lam ban state that: snapshot + khoi phuc o cuoi
       (truoc day nut "Tu kiem 201" trong UI ghi de registry 730 case bang
       fixture 2 case — da sua). */
    var saved = { registry: state.registry, registrySource: state.registrySource,
      results: state.results, passes: state.passes.slice(), vmReports: state.vmReports.slice(),
      history: state.history.slice(),
      sched: { trigger: state.sched.trigger, enabled: state.sched.enabled,
        log: state.sched.log.slice(), lastRun: state.sched.lastRun,
        timer: state.sched.timer, intervalMs: state.sched.intervalMs },
      running: state.running, stopRequested: state.stopRequested };
    try {
      ck('PRESETS du 5 muc (1/3/5/10/20 pass)',
        PRESETS.map(function (p) { return p.passes; }).join(',') === '1,3,5,10,20', PRESETS.length + ' preset');
      ck('TRIGGERS du 10 loai', TRIGGERS.length === 10, TRIGGERS.length + ' trigger');
      ck('STATUSES co NOT TESTED', STATUSES.indexOf('NOT TESTED') >= 0, STATUSES.join('/'));
      var fake = { meta: { source: 'test' }, suites: [{ id: 'QA', label: 'QA', count: 2 }],
        cases: [{ id: 'QA_FRAME_slide', group: 'QA', cause: 'truot', fix: 'fix A', priority: 'P0', threshold: 'x' },
                { id: 'QA_FRAME_floor', group: 'QA', cause: '', fix: '', priority: '', threshold: '' }] };
      var lr = loadRegistry(fake);
      ck('loadRegistry: 2 case ve NOT TESTED', lr.ok && counts()['NOT TESTED'] === 2, JSON.stringify(counts()));
      var vm = parseVmReport({ file: 'walk_mixamo.glb', rules_run: 1, counts: { PASS: 1, WARN: 0, FAIL: 0, INFO: 0 },
        items: [{ id: 'QA_FRAME_slide', group: 'QA', name: 'truot', status: 'WARN', value: '1', detail: 'f41 R: 1', clip: 'Mocap' }] });
      var ap = applyVmReport(vm, 'qa-run/qa_walk.json');
      ck('applyVmReport: WARN -> WARNING + origin vm-cpython',
        ap.ok && state.results.QA_FRAME_slide.status === 'WARNING' && state.results.QA_FRAME_slide.origin === 'vm-cpython',
        'applied=' + ap.applied);
      ck('collectErrors: P0 WARN -> CRITICAL + frame 41',
        (function () { var e = collectErrors(); return e.length === 1 && e[0].severity === 'CRITICAL' && e[0].frame === 41; })(),
        JSON.stringify(collectErrors()[0] || {}));
      var pv = repairPreview(collectErrors()[0]);
      var hasQ = !!(A && A.QAREPAIR);
      ck('repairPreview: canApply dung voi QAREPAIR (' + (hasQ ? 'co' : 'khong') + '), co warning',
        pv.ok && pv.canApply === hasQ && !!pv.warning, pv.applyNote.slice(0, 40));
      ck('approveRepair khong duyet -> tu choi', approveRepair(collectErrors()[0], false).ok === false, 'ok=false');
      ck('exportCSV co header + 2 dong', exportCSV().split('\n').length === 3, exportCSV().split('\n')[0]);
      ck('exportHTML co bang + chu VM', exportHTML().indexOf('chay tren VM') >= 0, 'co chu VM');
      ck('setTrigger sai -> loi', setTrigger('khong-co').ok === false, 'ok=false');
      ck('setTrigger run-now OK', setTrigger('run-now', { enabled: false }).ok === true, 'run-now');
      ck('fire khi scheduler TAT -> tu choi', fire('after-export').ok === false, 'ok=false');
      ck('videomocapStatus: chua nap van tra object', typeof videomocapStatus().loaded === 'boolean', 'loaded=' + videomocapStatus().loaded);
      ck('pyodideStatus: Node -> available=false', pyodideStatus().available === false, 'available=false');
      ck('stopRun tra ok', stopRun().ok === true, 'ok=true');
    } catch (e) {
      checks.push({ name: 'selfCheck crash', ok: false, value: String(e && e.message || e) });
    }
    /* Khoi phuc state that (ca khi crash giua chung). Rieng scheduler: neu
       selfCheck da huy timer lich dang chay (setTrigger luon clear timer cu)
       thi lap lai lich cu. */
    if (state.sched.timer && state.sched.timer !== saved.sched.timer && typeof clearInterval !== 'undefined') {
      clearInterval(state.sched.timer);
    }
    state.registry = saved.registry; state.registrySource = saved.registrySource;
    state.results = saved.results; state.passes = saved.passes;
    state.vmReports = saved.vmReports; state.history = saved.history;
    state.sched.trigger = saved.sched.trigger; state.sched.enabled = saved.sched.enabled;
    state.sched.log = saved.sched.log; state.sched.lastRun = saved.sched.lastRun;
    state.sched.intervalMs = saved.sched.intervalMs; state.sched.timer = saved.sched.timer;
    if (saved.sched.timer && saved.sched.enabled &&
        (saved.sched.trigger === 'scheduled' || saved.sched.trigger === 'nightly') &&
        typeof setInterval !== 'undefined') {
      (function (trig, ms) {
        state.sched.timer = setInterval(function () { fire(trig, { auto: true }); }, ms || 3600 * 1000);
      })(saved.sched.trigger, saved.sched.intervalMs);
    }
    state.running = saved.running; state.stopRequested = saved.stopRequested;
    var pass = checks.filter(function (c) { return c.ok; }).length;
    return { pass: pass, fail: checks.length - pass, checks: checks };
  }

  var TESTLAB = {
    version: '201.1', STATUSES: STATUSES, PRESETS: PRESETS, TRIGGERS: TRIGGERS,
    REGISTRY_URL: REGISTRY_URL, state: state,
    loadRegistry: loadRegistry, fetchRegistry: fetchRegistry,
    caseById: caseById, suiteCases: suiteCases, counts: counts,
    parseVmReport: parseVmReport, applyVmReport: applyVmReport, loadVmReportFile: loadVmReportFile,
    runJsOnce: runJsOnce, runMultiPass: runMultiPass, stopRun: stopRun,
    presetById: presetById, pyodideStatus: pyodideStatus,
    collectErrors: collectErrors, repairPreview: repairPreview, approveRepair: approveRepair,
    loadHistory: loadHistory, addHistory: addHistory, clearHistory: clearHistory,
    setTrigger: setTrigger, fire: fire, stopScheduler: stopScheduler, schedLog: schedLog,
    exportJSON: exportJSON, exportCSV: exportCSV, exportHTML: exportHTML,
    videomocapStatus: videomocapStatus, clipSources: clipSources,
    selfCheck: selfCheck
  };

  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.TESTLAB = TESTLAB;
  if (typeof module !== 'undefined' && module.exports) module.exports = TESTLAB;
})();
