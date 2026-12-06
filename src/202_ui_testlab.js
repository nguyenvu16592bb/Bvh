"use strict";
/* 202_ui_testlab.js — panel Test Lab (Phase 12) · Doi 11, CaRong.
   Tao tab + pane bang JS, khong sua shell (mau 122_ui_perf.js / 128_ui_qatest.js).
   API CHO DOI TICH HOP:
   · window.BVHAPP.TESTLABUI = { mount(el), panelId: 'p-testlab', tabName: 'Test Lab',
       gotoFrame(clip, frame) — dat S.frame dung frame loi (timeline chung),
       runPreset(presetId) — chay multi-pass bang preset }
   · mount(el): neu el cho truoc thi doi pane vao el, neu khong thi tu tao
     tab + pane. Goi lai mount() nhieu lan an toan (guard p-testlab).
   SO LIEU THAT, KHONG BIA:
   · Danh sach suite/case: tu data/testlab-registry.json (730 luat RigClaude,
     suy ra vi Doi 2/3/6 chua sinh registry trong thu muc vong — ghi ro nguon).
     Chua chay thi hien NOT TESTED, khong hard-code ket qua.
   · Chay JS-side: QATEST.runJsTests (127) tren scene dang mo — do that.
   · Bao cao VM: doc file JSON qa-run/*.json (CPython tren VM) — moi dong ket
     qua ghi ro "chay tren VM — khong phai chay live trong trinh duyet".
   · Pyodide: chi bat khi window.pyodide san sang; chua nap thi nut bao ro
     cach nap, KHONG gia vo chay.
   · Nut Sua: chi mo preview + Approve; ap dung chi qua QAREPAIR (129/130)
     neu co, khong tu sua file goc.
   Mobile: nut min-height 40px; bang cuon ngang khi hep (390px).
   Tuong thich Chrome cu: khong dung ?. / ?? / replaceAll / Array.at. */
(() => {
  const A = window.BVHAPP; if (!A) return;
  if (A.TESTLAB) { init(); return; }
  /* 201 co the ve muon tren VM cham (loader timeout 10 s, fetch > 10 s khi VM
     qua tai — da thay 119/157/201 cung timeout trong 1 lan kiem): doi toi da
     60 s cho TESTLAB xuat hien roi moi mount; neu khong co thi thoat, khong
     tao tab rong. Khong doi loader. */
  let tries = 0;
  const timer = setInterval(() => {
    tries++;
    if (window.BVHAPP && window.BVHAPP.TESTLAB) { clearInterval(timer); init(); }
    else if (tries >= 120) { clearInterval(timer); }
  }, 500);
  function init() {
  // Nap 2 lan (static tag + loader dong, nhu 122): lan 2 thoat ngay, khong tao tab/pane trung.
  if (typeof document !== 'undefined' && document.getElementById('p-testlab')) return;
  const T = A.TESTLAB, S = A.S;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let pane = null, tabBtn = null;
  let suiteFilter = 'QA', textFilter = '', showAll = false;
  let lastRun = null; // summary multi-pass gan nhat

  const css = document.createElement('style'); css.textContent = `
#p-testlab .row{flex-wrap:wrap}
#p-testlab .tlbtn{min-height:40px}
#p-testlab table{width:100%;border-collapse:collapse;font:12px var(--mono)}
#p-testlab th,#p-testlab td{border-bottom:1px solid var(--line);padding:3px 6px;text-align:left;vertical-align:top}
#p-testlab .wrap{overflow-x:auto}
#p-testlab .PASS{color:#6cc28a;font-weight:700}
#p-testlab .FAIL{color:#ff7a7a;font-weight:700}
#p-testlab .WARNING{color:#e8b93a;font-weight:700}
#p-testlab .NOTTESTED{color:#8a94a6}
#p-testlab .SKIPPED,.BLOCKED{color:#c98ae0;font-weight:700}
#p-testlab .passgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:6px;margin:6px 0}
#p-testlab .passbox{border:1px solid var(--line);border-radius:6px;padding:6px;font:12px var(--mono)}
#p-testlab .passbox b{display:block;font-size:13px}
#p-testlab .passbox.ok{border-color:#6cc28a}
#p-testlab .passbox.bad{border-color:#ff7a7a}
#p-testlab .sev-CRITICAL{color:#ff4d4d;font-weight:700}
#p-testlab .sev-ERROR{color:#ff7a7a;font-weight:700}
#p-testlab .sev-WARNING{color:#e8b93a;font-weight:700}
#p-testlab .sev-INFO{color:#6a9fe0}
#p-testlab .suitebox{max-height:150px;overflow:auto;border:1px solid var(--line);border-radius:6px;padding:6px;font:12px var(--mono)}
#p-testlab .suitebox label{display:block;padding:2px 0;cursor:pointer}
#p-testlab .schedlog{max-height:140px;overflow:auto;background:var(--bg2,#111);border:1px solid var(--line);border-radius:6px;padding:6px;font:11px var(--mono);white-space:pre-wrap}
#p-testlab .origin-vm{color:#e8b93a}
#p-testlab .origin-js{color:#6cc28a}`;
  document.head.appendChild(css);

  function statusChip(st) {
    if (st === 'NOT TESTED') return '<span class="NOTTESTED">NOT TESTED</span>';
    return '<span class="' + st + '">' + st + '</span>';
  }
  function originLabel(o) {
    if (o === 'vm-cpython') return '<span class="origin-vm" title="chay tren VM — khong phai chay live trong trinh duyet">VM</span>';
    if (o === 'js-browser') return '<span class="origin-js" title="chay live trong trinh duyet (JS-side)">JS</span>';
    if (o === 'pyodide') return '<span class="origin-js" title="chay trong trinh duyet qua Pyodide">PY</span>';
    return '<span class="NOTTESTED">—</span>';
  }

  function build() {
    if (pane) return pane;
    const tabs = $('tabs'); if (!tabs) return null;
    tabBtn = document.createElement('button');
    tabBtn.dataset.t = 'testlab'; tabBtn.textContent = '🧪 Test Lab';
    const helpBtn = tabs.querySelector('button[data-t="help"]');
    tabs.insertBefore(tabBtn, helpBtn || null);
    pane = document.createElement('div');
    pane.className = 'pane'; pane.id = 'p-testlab';
    pane.innerHTML = `
<h3>🧪 Test Lab — Phase 12 (201/202)</h3>
<div class="note"><b>So lieu that, khong fake PASS.</b> Case chua chay hien <b>NOT TESTED</b>.
Ket qua <span class="origin-vm"><b>VM</b></span> = bao cao JSON do lab Python (CPython/RigClaude) chay tren VM sinh ra — <b>chay tren VM, khong phai chay live trong trinh duyet</b>.
Ket qua <span class="origin-js"><b>JS</b></span> = check JS-side chay live trong trinh duyet (QATEST 127) tren scene dang mo.
Ket qua <span class="origin-js"><b>PY</b></span> = chay qua Pyodide trong trinh duyet (chi khi Pyodide da nap).</div>
<div class="note" id="tlRegStatus">Registry: chua nap — bam "Nap registry" (doc data/testlab-registry.json).</div>
<div class="row"><button class="btn tlbtn" id="tlLoadReg">Nap registry</button>
<button class="btn sec tlbtn" id="tlSelf">Tu kiem 201</button>
<span class="mono" id="tlSelfOut"></span></div>

<h3>1 · Chon suite + clip + preset</h3>
<div class="row"><label>Clip nguon</label><select id="tlClip" style="flex:1"></select>
<button class="btn sec tlbtn" id="tlClipRefresh">Lam moi clip</button></div>
<div class="note" id="tlVmNote">Video Mocap Studio (135/136): <span id="tlVmStatus">dang kiem tra…</span></div>
<div class="row"><label>Preset multi-pass</label><select id="tlPreset">
<option value="quick">Quick — 1 pass</option>
<option value="standard" selected>Standard — 3 pass</option>
<option value="professional">Professional — 5 pass</option>
<option value="ultimate">Ultimate — 10 pass</option>
<option value="extreme">Extreme — 20 pass</option>
</select>
<span class="mono" id="tlRunState">chua chay</span></div>
<div class="row"><button class="btn tlbtn" id="tlRun">▶ Chay multi-pass</button>
<button class="btn sec tlbtn" id="tlRunJs1">Chay 1 pass JS</button>
<button class="btn sec tlbtn" id="tlStop">■ Dung</button></div>
<div class="row"><button class="btn sec tlbtn" id="tlPy">Chay Pyodide (nhom S + QA)</button>
<span class="mono" id="tlPyOut"></span></div>

<h3>2 · Dashboard multi-pass</h3>
<div class="passgrid" id="tlPassGrid"><div class="passbox">Chua chay pass nao.</div></div>
<div class="note" id="tlSummary">Chua co ket qua. Chay multi-pass hoac nap bao cao VM o muc 5.</div>

<h3>3 · Bang ket qua</h3>
<div class="row"><label>Suite</label><select id="tlSuite"></select>
<input id="tlSearch" placeholder="loc theo id / ten…" style="flex:1">
<label><input type="checkbox" id="tlShowAll"> Hien tat ca suite</label></div>
<div class="wrap"><table><thead><tr><th>Rule</th><th>Clip</th><th>Ket qua</th><th>Nguon</th><th>Gia tri</th><th>Chi tiet</th></tr></thead>
<tbody id="tlRows"><tr><td colspan="6">Chua nap registry.</td></tr></tbody></table></div>
<div class="note" id="tlRowsNote"></div>

<h3>4 · Error list (loi can sua)</h3>
<div class="wrap"><table><thead><tr><th>Severity</th><th>Category</th><th>Frame</th><th>Bone</th><th>Rule</th><th>Suggested fix</th><th></th></tr></thead>
<tbody id="tlErrRows"><tr><td colspan="7">Chua co loi (chay test hoac nap bao cao VM truoc).</td></tr></tbody></table></div>
<div id="tlRepairBox" style="display:none" class="note"></div>

<h3>5 · Nap bao cao VM (CPython — chay tren VM)</h3>
<div class="note">Bao cao JSON do <code>rigclaude_test.py</code> / <code>qa_tests.py</code> chay tren VM sinh ra (thu muc <code>qa-run/</code>). Nap vao day chi DOC file — trinh duyet khong he chay Python.</div>
<div class="row"><select id="tlVmFile" style="flex:1"></select>
<button class="btn sec tlbtn" id="tlVmLoad">Nap bao cao VM</button>
<label class="file">Mo file JSON…<input type="file" id="tlVmInput" accept=".json" hidden></label></div>
<div class="note" id="tlVmOut">Chua nap bao cao VM nao.</div>

<h3>6 · Lich su run</h3>
<div class="row"><button class="btn sec tlbtn" id="tlHistRefresh">Lam moi lich su</button>
<button class="btn sec tlbtn" id="tlHistClear">Xoa lich su</button></div>
<div class="wrap"><table><thead><tr><th>Thoi gian</th><th>Preset</th><th>Pass</th><th>PASS</th><th>FAIL</th><th>WARN</th><th>NOT TESTED</th></tr></thead>
<tbody id="tlHistRows"><tr><td colspan="7">Chua co lich su.</td></tr></tbody></table></div>

<h3>7 · Scheduler</h3>
<div class="row"><label>Trigger</label><select id="tlTrig">
<option value="run-now">Run Now</option><option value="every-save">Every Save</option>
<option value="after-export">After Export</option><option value="after-retarget">After Retarget</option>
<option value="after-repair">After Repair</option><option value="on-open">On Open</option>
<option value="on-batch-import">On Batch Import</option><option value="scheduled">Scheduled</option>
<option value="nightly">Nightly</option><option value="full-regression">Full Regression</option>
</select>
<label><input type="checkbox" id="tlSchedOn"> Bat scheduler</label>
<label>Interval (phut, cho Scheduled)</label><input type="number" id="tlSchedMin" value="60" min="1" style="max-width:70px"></div>
<div class="row"><button class="btn sec tlbtn" id="tlSchedApply">Ap dung lich</button>
<button class="btn sec tlbtn" id="tlSchedFire">Chay ngay (Run Now)</button>
<button class="btn sec tlbtn" id="tlSchedStop">Dung scheduler</button>
<span class="mono" id="tlSchedState">scheduler: TAT</span></div>
<div class="schedlog" id="tlSchedLog">Chua co log scheduler.</div>

<h3>8 · Xuat bao cao</h3>
<div class="row"><button class="btn sec tlbtn" id="tlExpJson">Xuat JSON</button>
<button class="btn sec tlbtn" id="tlExpCsv">Xuat CSV</button>
<button class="btn sec tlbtn" id="tlExpHtml">Xuat HTML</button></div>
<div class="note" id="tlExpOut"></div>`;
    const aside = tabs.parentElement;
    aside.appendChild(pane);
    wire();
    refreshClipSources();
    renderVmStatus();
    renderHistory();
    return pane;
  }

  function download(name, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  function renderVmStatus() {
    const vm = T.videomocapStatus();
    const el = $('tlVmStatus');
    if (el) el.textContent = vm.loaded
      ? ('da nap (core ' + (vm.core ? 'co' : 'khong') + ' / UI ' + (vm.ui ? 'co' : 'khong') + ', tab ' + vm.tabId + ', backends: ' + (vm.backends.length ? vm.backends.join(', ') : 'chua liet ke') + ') — chi doc interface, khong goi ham xu ly cua ho')
      : 'chua nap (module 135/136 chua co trong loader) — Test Lab van chay binh thuong';
  }

  function refreshClipSources() {
    const sel = $('tlClip'); if (!sel) return;
    const sc = (A.S && A.S.target) || null;
    const anims = (sc && sc.anims) || [];
    let html = '<option value="scene">Scene dang mo (' + anims.length + ' clip)</option>';
    anims.forEach((a, i) => { html += '<option value="scene:' + i + '">' + esc(a.name || ('clip ' + i)) + ' (scene)</option>'; });
    const vm = T.videomocapStatus();
    if (vm.loaded) html += '<option value="videomocap">Video Mocap Studio — chon clip o tab 🎬 cua ho</option>';
    T.state.vmReports.forEach((r, i) => {
      html += '<option value="vm:' + i + '">Bao cao VM: ' + esc(r.file) + '</option>';
    });
    sel.innerHTML = html;
  }

  function renderSuites() {
    const reg = T.state.registry;
    const sel = $('tlSuite'); if (!sel) return;
    if (!reg) { sel.innerHTML = '<option value="">(chua nap registry)</option>'; return; }
    let html = '';
    reg.suites.forEach(s => {
      html += '<option value="' + esc(s.id) + '"' + (s.id === suiteFilter ? ' selected' : '') + '>' +
        esc(s.label) + ' (' + s.count + ')</option>';
    });
    sel.innerHTML = html;
  }

  function renderVmFileList() {
    const sel = $('tlVmFile'); if (!sel) return;
    const reg = T.state.registry;
    const list = (reg && reg.vm_reports) || [
      { file: 'qa-run/qa_walk.json' }, { file: 'qa-run/qa_baseline.json' },
      { file: 'qa-run/qa_tangnhan1.json' }, { file: 'qa-run/tangnhan1.json' },
      { file: 'qa-run/baseline.json' }, { file: 'qa-run/tangnhan1_fbx.json' }];
    let html = '';
    list.forEach(r => { html += '<option value="' + esc(r.file) + '">' + esc(r.file) + '</option>'; });
    sel.innerHTML = html;
  }

  function renderRows() {
    const tb = $('tlRows'); if (!tb) return;
    const reg = T.state.registry;
    if (!reg) { tb.innerHTML = '<tr><td colspan="6">Chua nap registry.</td></tr>'; return; }
    const q = textFilter.trim().toLowerCase();
    let rows = reg.cases.filter(c => {
      if (!showAll && c.group !== suiteFilter) return false;
      if (q && c.id.toLowerCase().indexOf(q) < 0 && (c.cause || '').toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    const total = rows.length;
    if (rows.length > 500) rows = rows.slice(0, 500);
    let html = '';
    rows.forEach(c => {
      const r = T.state.results[c.id] || { status: 'NOT TESTED', value: '', detail: '', clip: '', origin: 'not-run' };
      html += '<tr><td title="' + esc(c.cause || '') + '">' + esc(c.id) + '</td><td>' + esc(r.clip) +
        '</td><td>' + statusChip(r.status) + '</td><td>' + originLabel(r.origin) +
        '</td><td>' + esc(r.value) + '</td><td>' + esc(r.detail) + '</td></tr>';
    });
    tb.innerHTML = html || '<tr><td colspan="6">Khong co case nao khop bo loc.</td></tr>';
    const note = $('tlRowsNote');
    if (note) note.textContent = 'Dang hien ' + rows.length + '/' + total + ' case' +
      (total > 500 ? ' (gioi han 500 dong — dung o loc suite/tim kiem de thu hep)' : '') +
      ' · NOT TESTED = chua chay, khong phai PASS.';
  }

  function renderSummary() {
    const c = T.counts();
    const el = $('tlSummary'); if (!el) return;
    el.innerHTML = '<b>PASS ' + c.PASS + '</b> · <b>FAIL ' + c.FAIL + '</b> · WARNING ' + c.WARNING +
      ' · SKIPPED ' + c.SKIPPED + ' · BLOCKED ' + c.BLOCKED + ' · NOT TESTED ' + c['NOT TESTED'] +
      (lastRun ? '<br>Run gan nhat: preset ' + esc(lastRun.preset) + ', ' + lastRun.done + '/' + lastRun.passes +
        ' pass, ' + (lastRun.stopped ? 'DA DUNG giua chung' : 'hoan tat') + ', ' + lastRun.ms + ' ms.' : '') +
      (T.state.vmReports.length ? '<br>Bao cao VM da nap: ' + T.state.vmReports.map(r => esc(r.file) + ' (' + r.applied + ' case)').join(', ') +
        ' — <b>chay tren VM, khong phai chay live trong trinh duyet</b>.' : '');
  }

  function renderPassGrid() {
    const g = $('tlPassGrid'); if (!g) return;
    if (!T.state.passes.length) { g.innerHTML = '<div class="passbox">Chua chay pass nao.</div>'; return; }
    let html = '';
    T.state.passes.forEach(p => {
      const cc = p.counts || {};
      const fail = (cc.FAIL || 0);
      html += '<div class="passbox ' + (p.ok && fail === 0 ? 'ok' : 'bad') + '"><b>Pass ' +
        (p.n < 10 ? '0' + p.n : p.n) + '</b>PASS ' + (cc.PASS || 0) + ' · FAIL ' + fail +
        ' · WARN ' + (cc.WARN || 0) + '<br>' + (p.ok ? 'ok' : 'loi: ' + esc((p.errors || []).join('; ').slice(0, 60))) +
        ' · ' + p.ms + ' ms</div>';
    });
    g.innerHTML = html;
  }

  function renderErrors() {
    const tb = $('tlErrRows'); if (!tb) return;
    const errs = T.collectErrors();
    if (!errs.length) {
      tb.innerHTML = '<tr><td colspan="7">Chua co loi (chay test hoac nap bao cao VM truoc).</td></tr>';
      return;
    }
    let html = '';
    errs.forEach((e, i) => {
      html += '<tr><td><span class="sev-' + e.severity + '">' + e.severity + '</span></td><td>' + esc(e.category) +
        '</td><td>' + (e.frame == null ? '—' : e.frame) + '</td><td>' + esc(e.bone || '—') +
        '</td><td>' + esc(e.id) + '</td><td>' + esc(e.suggestedFix || '(chua co huong dan)') +
        '</td><td><button class="btn sec tlbtn" data-fix="' + i + '">Sua…</button> ' +
        (e.frame != null ? '<button class="btn sec tlbtn" data-goto="' + i + '">→ frame ' + e.frame + '</button>' : '') + '</td></tr>';
    });
    tb.innerHTML = html;
    tb.querySelectorAll('button[data-fix]').forEach(b => {
      b.onclick = () => openRepair(errs[+b.dataset.fix]);
    });
    tb.querySelectorAll('button[data-goto]').forEach(b => {
      b.onclick = () => gotoFrame(errs[+b.dataset.goto].clip, errs[+b.dataset.goto].frame);
    });
  }

  function openRepair(err) {
    const pv = T.repairPreview(err);
    const box = $('tlRepairBox'); if (!box) return;
    box.style.display = 'block';
    box.innerHTML = '<b>Repair preview — ' + esc(pv.id) + '</b> (' + esc(pv.severity) + ')' +
      (pv.frame != null ? ' · frame ' + pv.frame : '') + (pv.bone ? ' · bone ' + esc(pv.bone) : '') +
      '<br>Nguyen nhan: ' + esc(pv.cause || '(chua ro)') +
      '<br>De xuat: ' + esc(pv.suggestedFix) +
      '<br><b>' + esc(pv.applyNote) + '</b><br>' + esc(pv.warning) +
      '<div class="row"><button class="btn tlbtn" id="tlRepairApprove" ' + (pv.canApply ? '' : 'disabled') + '>Approve — ap dung sua</button>' +
      '<button class="btn sec tlbtn" id="tlRepairCancel">Huy</button></div>' +
      '<div class="note" id="tlRepairOut"></div>';
    $('tlRepairCancel').onclick = () => { box.style.display = 'none'; box.innerHTML = ''; };
    const ap = $('tlRepairApprove');
    if (ap) ap.onclick = () => {
      const r = T.approveRepair(err, true);
      const out = $('tlRepairOut');
      if (out) out.textContent = r.ok ? ('Da ap dung: ' + JSON.stringify(r.result || {}).slice(0, 200) + ' — chay lai test de kiem tra.')
        : ('Khong ap dung: ' + r.error);
      if (r.ok) { renderAll(); }
    };
  }

  function renderHistory() {
    const tb = $('tlHistRows'); if (!tb) return;
    const h = T.loadHistory();
    if (!h.length) { tb.innerHTML = '<tr><td colspan="7">Chua co lich su.</td></tr>'; return; }
    let html = '';
    h.slice(0, 20).forEach(s => {
      const c = s.counts || {};
      html += '<tr><td>' + esc(s.runAt || '') + '</td><td>' + esc(s.preset) + '</td><td>' + s.done + '/' + s.passes +
        '</td><td>' + (c.PASS || 0) + '</td><td>' + (c.FAIL || 0) + '</td><td>' + (c.WARNING || 0) +
        '</td><td>' + (c['NOT TESTED'] || 0) + '</td></tr>';
    });
    tb.innerHTML = html;
  }

  function renderSchedLog() {
    const el = $('tlSchedLog'); if (!el) return;
    const log = T.state.sched.log;
    el.textContent = log.length ? log.map(l => l.at + '  ' + l.msg).join('\n') : 'Chua co log scheduler.';
    const st = $('tlSchedState');
    if (st) st.textContent = 'scheduler: ' + (T.state.sched.enabled ? 'BAT (' + T.state.sched.trigger + ')' : 'TAT') +
      (T.state.sched.lastRun ? ' · run cuoi: ' + T.state.sched.lastRun.trigger + ' @ ' + T.state.sched.lastRun.at : '');
  }

  function renderAll() {
    renderSuites(); renderVmFileList(); renderRows(); renderSummary(); renderPassGrid(); renderErrors(); renderHistory(); renderSchedLog();
  }

  function currentScene() {
    const sel = $('tlClip');
    const v = sel ? sel.value : 'scene';
    if (v && v.indexOf('scene:') === 0) {
      const sc = (A.S && A.S.target) || null;
      const anims = (sc && sc.anims) || [];
      const idx = +v.slice(6);
      return { sc: sc, onlyClip: anims[idx] ? anims[idx].name : null };
    }
    if (v === 'videomocap') {
      const el = $('tlVmNote');
      if (el) el.textContent = 'Video Mocap Studio: chon clip o tab 🎬 cua ho roi quay lai day chay — Test Lab khong tu lay clip tu module ho.';
      return { sc: (A.S && A.S.target) || null, onlyClip: null };
    }
    return { sc: (A.S && A.S.target) || null, onlyClip: null };
  }

  function runPreset(presetId) {
    const cur = currentScene();
    const st = $('tlRunState'); if (st) st.textContent = 'dang chay preset ' + presetId + '…';
    T.runMultiPass(cur.sc, { preset: presetId }, (n, total, r) => {
      if (st) st.textContent = 'pass ' + n + '/' + total + (r.ok ? '' : ' (loi: ' + (r.errors || []).join('; ') + ')');
      renderPassGrid(); renderRows(); renderSummary(); renderErrors();
    }, summary => {
      lastRun = summary;
      if (st) st.textContent = summary.stopped ? ('da dung o pass ' + summary.done + '/' + summary.passes) : ('xong ' + summary.done + ' pass, ' + summary.ms + ' ms');
      renderAll();
      if (A.status) A.status('Test Lab: xong preset ' + presetId + ' — PASS ' + summary.counts.PASS + ' / FAIL ' + summary.counts.FAIL + ' / NOT TESTED ' + summary.counts['NOT TESTED']);
    });
  }

  function gotoFrame(clip, frame) {
    if (S && typeof frame === 'number') {
      S.frame = frame;
      if (A.status) A.status('Test Lab: da dat frame ' + frame + (clip ? ' (clip ' + clip + ')' : '') + ' — xem viewport/timeline.');
    }
  }

  function wire() {
    $('tlLoadReg').onclick = () => {
      const out = $('tlRegStatus');
      out.textContent = 'Dang nap registry…';
      T.fetchRegistry().then(r => {
        if (r.ok) {
          out.textContent = 'Registry: ' + r.suites + ' suite, ' + r.cases + ' case — nguon: ' + r.source +
            ' (Doi 2/3/6 chua sinh registry trong thu muc vong; dung bo 730 luat RigClaude).';
          renderAll();
        } else {
          out.textContent = 'Nap registry LOI: ' + r.error + ' — mo trang qua HTTP (python3 -m http.server) thay vi file://, hoac kiem tra data/testlab-registry.json co ton tai.';
        }
      });
    };
    $('tlSelf').onclick = () => {
      const r = T.selfCheck();
      $('tlSelfOut').textContent = 'selfCheck 201: ' + r.pass + ' PASS / ' + r.fail + ' FAIL';
    };
    $('tlClipRefresh').onclick = () => { refreshClipSources(); renderVmStatus(); };
    $('tlRun').onclick = () => runPreset(($('tlPreset') || {}).value || 'standard');
    $('tlRunJs1').onclick = () => {
      const cur = currentScene();
      const r = T.runJsOnce(cur.sc, { pass: 1 });
      const st = $('tlRunState');
      if (st) st.textContent = r.ok ? ('1 pass JS xong: PASS ' + r.counts.PASS + ' / WARN ' + r.counts.WARN + ' / FAIL ' + r.counts.FAIL)
        : ('loi: ' + (r.errors || []).join('; '));
      renderAll();
    };
    $('tlStop').onclick = () => {
      T.stopRun();
      const st = $('tlRunState'); if (st) st.textContent = 'da yeu cau dung (xong pass hien tai se dung)';
    };
    $('tlPy').onclick = () => {
      const s = T.pyodideStatus();
      $('tlPyOut').textContent = s.available
        ? 'Pyodide san sang (v' + s.version + ') — chay nhom S + QA qua RigPython.html pattern (chua noi driver day du trong vong nay, xem 127 PYODIDE.driverPy).'
        : ('Chua co Pyodide: ' + s.note);
    };
    $('tlSuite').onchange = e => { suiteFilter = e.target.value; renderRows(); };
    $('tlSearch').oninput = e => { textFilter = e.target.value; renderRows(); };
    $('tlShowAll').onchange = e => { showAll = e.target.checked; renderRows(); };
    $('tlVmLoad').onclick = () => {
      const f = ($('tlVmFile') || {}).value || 'qa-run/qa_walk.json';
      const out = $('tlVmOut');
      out.textContent = 'Dang doc ' + f + '…';
      T.loadVmReportFile(f).then(r => {
        if (r.ok) {
          out.textContent = 'Da nap ' + f + ': ' + r.applied + ' case cap nhat, ' + r.unknown + ' case la (khong co trong registry) — chay tren VM, khong phai chay live trong trinh duyet.';
          refreshClipSources(); renderAll();
        } else {
          out.textContent = 'Nap LOI: ' + r.error + ' — mo trang qua HTTP de fetch duoc file qa-run/*.json, hoac dung "Mo file JSON…" ben canh.';
        }
      });
    };
    $('tlVmInput').onchange = e => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const data = JSON.parse(rd.result);
          const r = T.applyVmReport(T.parseVmReport(data), f.name);
          $('tlVmOut').textContent = r.ok
            ? ('Da nap ' + f.name + ': ' + r.applied + ' case cap nhat — chay tren VM, khong phai chay live trong trinh duyet.')
            : ('Loi: ' + r.error);
          refreshClipSources(); renderAll();
        } catch (err) { $('tlVmOut').textContent = 'Loi doc JSON: ' + err.message; }
      };
      rd.readAsText(f);
    };
    $('tlHistRefresh').onclick = () => renderHistory();
    $('tlHistClear').onclick = () => { T.clearHistory(); renderHistory(); };
    $('tlSchedApply').onclick = () => {
      const trig = ($('tlTrig') || {}).value || 'run-now';
      const on = !!($('tlSchedOn') && $('tlSchedOn').checked);
      const mins = +(( $('tlSchedMin') || {}).value || 60);
      const r = T.setTrigger(trig, { enabled: on, intervalMs: mins * 60 * 1000 });
      renderSchedLog();
      if (!r.ok && $('tlSchedState')) $('tlSchedState').textContent = 'loi: ' + r.error;
    };
    $('tlSchedFire').onclick = () => {
      const r = T.fire('run-now', { preset: ($('tlPreset') || {}).value || 'standard',
        onProgress: (n, total) => { renderPassGrid(); renderRows(); renderSummary(); },
        onDone: s => { lastRun = s; renderAll(); } });
      if (!r.ok) { const el = $('tlSchedLog'); if (el) el.textContent = 'Khong chay duoc: ' + r.error + '\n' + el.textContent; }
      renderSchedLog();
    };
    $('tlSchedStop').onclick = () => { T.stopScheduler(); T.stopRun(); renderSchedLog(); };
    $('tlExpJson').onclick = () => { download('testlab-report.json', T.exportJSON(), 'application/json'); $('tlExpOut').textContent = 'Da tai testlab-report.json'; };
    $('tlExpCsv').onclick = () => { download('testlab-report.csv', T.exportCSV(), 'text/csv'); $('tlExpOut').textContent = 'Da tai testlab-report.csv'; };
    $('tlExpHtml').onclick = () => { download('testlab-report.html', T.exportHTML(), 'text/html'); $('tlExpOut').textContent = 'Da tai testlab-report.html'; };
  }

  function mount(el) {
    build();
    if (el && pane) { el.appendChild(pane); }
    // Tu nap registry khi mount (fetch that bai tren file:// thi nut "Nap registry" bao ro).
    T.fetchRegistry().then(r => {
      const out = $('tlRegStatus');
      if (r.ok && out) {
        out.textContent = 'Registry: ' + r.suites + ' suite, ' + r.cases + ' case — nguon: ' + r.source +
          ' (Doi 2/3/6 chua sinh registry trong thu muc vong; dung bo 730 luat RigClaude).';
        renderAll();
      } else if (out) {
        out.textContent = 'Registry chua nap (' + (r.error || 'khong ro') + ') — bam "Nap registry" sau khi mo trang qua HTTP.';
      }
    });
    return pane;
  }

  // Tu mount khi nap (nhu 122/128): chi can file 201 + 202 trong NEW_MODULES.
  mount(null);

  A.TESTLABUI = { mount: mount, panelId: 'p-testlab', tabName: '🧪 Test Lab',
    gotoFrame: gotoFrame, runPreset: runPreset };
  }
})();
