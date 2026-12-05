"use strict";
/* 128_ui_qatest.js — panel Python QA (Phase 11/13) · Đội 14, CaRông.
   Tạo tab + pane bằng JS, không sửa shell (mẫu 122_ui_perf.js).
   API CHO ĐỘI TÍCH HỢP QA (Đội 16):
   · window.BVHAPP.QATESTUI = { mount(el), panelId: 'p-qatest', tabName: 'Python QA',
       gotoHook: null — gán fn(clip, frame) để nối transport timeline,
       runJs(), loadReportFile(file), setReport(rep), gotoFrame(clip, frame) }
   · mount(el): nếu el cho trước thì dời pane vào el (workspace QA), nếu không
     thì tự tạo tab + pane như module UI khác. Gọi lại mount() nhiều lần an toàn.
   · Panel tự mount khi nạp (như 122): chỉ cần file 127 + 128 trong NEW_MODULES.

   SỐ LIỆU THẬT, KHÔNG BỊA:
   · "Chạy test JS": chạy QATEST.runJsTests trên scene đang mở (A.S.target) —
     đo thật từ sc.anims @30fps; chưa nạp animation thì báo rõ, không bịa số.
   · "Nạp báo cáo JSON": đọc file JSON do rigclaude_test.py xuất (--json) rồi
     parse bằng QATEST.parseRigclaudeJson; số Passed/Failed là số trong file.
   · "Chạy Pyodide": CHỈ bật khi window.pyodide đã sẵn sàng (RigPython.html
     pattern); chưa nạp thì nút báo rõ cách nạp (CDN jsDelivr v0.26.4 hoặc
     ?pyodideBase=<bundle local>), KHÔNG giả vờ chạy. Trong vòng này driver
     Pyodide chỉ chạy nhóm S (cấu trúc) + QA (6 luật mới) để phản hồi nhanh;
     chạy đủ 44 nhóm thì dùng RigPython.html.
   · "Nhảy tới frame": gọi gotoHook nếu Đội 16 đã nối transport timeline;
     chưa nối thì báo rõ, không tự tua sai frame.
   · Visual thật (chụp frame WebGL / so ảnh pixel / contact sheet) CHƯA CÓ
     trong vòng này — panel ghi rõ, không hiển thị ảnh giả.
   Mobile: nút min-height 40px; bảng cuộn ngang khi hẹp (390px). */
(() => {
  const A = window.BVHAPP; if (!A || !A.QATEST) return;
  // Nạp 2 lần (static tag + loader động, như 122): lần 2 thoát ngay, không tạo tab/pane trùng.
  if (typeof document !== 'undefined' && document.getElementById('p-qatest')) return;
  const Q = A.QATEST;
  const $ = id => document.getElementById(id);
  let pane = null, tabBtn = null, current = null; // current: báo cáo đang hiển thị

  const css = document.createElement('style'); css.textContent = `
#p-qatest .row{flex-wrap:wrap}
#p-qatest .qabtn{min-height:40px}
#p-qatest .qagrid{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font:12px var(--mono)}
#p-qatest .qagrid b{text-align:right}
#p-qatest table{width:100%;border-collapse:collapse;font:12px var(--mono)}
#p-qatest th,#p-qatest td{border-bottom:1px solid var(--line);padding:3px 6px;text-align:left;vertical-align:top}
#p-qatest .FAIL{color:#ff7a7a;font-weight:700}
#p-qatest .WARN{color:#e8b93a;font-weight:700}
#p-qatest .PASS{color:#6cc28a}
#p-qatest .INFO{color:#6a9fe0}
#p-qatest .wrap{overflow-x:auto}
#p-qatest .clsbtn{min-height:36px;padding:4px 10px}
#p-qatest .clsbtn.on{background:var(--acc);color:#071425}`;
  document.head.appendChild(css);

  function build() {
    if (pane) return pane;
    const tabs = $('tabs'); if (!tabs) return null;
    tabBtn = document.createElement('button');
    tabBtn.dataset.t = 'qatest'; tabBtn.textContent = 'Python QA';
    const helpBtn = tabs.querySelector('button[data-t="help"]');
    tabs.insertBefore(tabBtn, helpBtn || null);
    pane = document.createElement('div');
    pane.className = 'pane'; pane.id = 'p-qatest';
    pane.innerHTML = `
  <h3>Python QA — Phase 11/13 (Đội 14)</h3>
  <div class="note">Engine chấm điểm là bộ RigClaude Python (730 luật, 44 nhóm) — chạy thật bằng CPython trên máy hoặc Pyodide 0.26.4 trong trình duyệt. File này chỉ chạy test JS nhẹ trên scene đang mở + đọc báo cáo JSON thật. Số minh họa 126/8/134 trong link spec KHÔNG được dùng làm kết quả.</div>
  <div class="row">
    <button class="btn sec qabtn" id="qaRunJs">▶ Chạy test JS (scene đang mở)</button>
    <button class="btn sec qabtn" id="qaLoadJson">Nạp báo cáo JSON RigClaude</button>
    <input type="file" id="qaFile" accept=".json,application/json" style="display:none">
    <button class="btn sec qabtn" id="qaRunPy">▶ Chạy Pyodide (nhóm S + QA)</button>
  </div>
  <div class="row">
    <button class="btn sec qabtn" id="qaExpJson">Xuất JSON</button>
    <button class="btn sec qabtn" id="qaExpCsv">Xuất CSV</button>
    <span class="note" id="qaPyStatus">Pyodide: chưa kiểm tra.</span>
  </div>
  <div class="note">Lọc theo lớp lỗi (spec §2):</div>
  <div class="row" id="qaClassRow">
    <button class="btn sec clsbtn on" data-cls="">Tất cả</button>
    <button class="btn sec clsbtn" data-cls="A">A. Skeleton</button>
    <button class="btn sec clsbtn" data-cls="B">B. Animation</button>
    <button class="btn sec clsbtn" data-cls="C">C. Character</button>
    <button class="btn sec clsbtn" data-cls="D">D. Physics</button>
  </div>
  <div class="qagrid" id="qaSummary"></div>
  <div class="note" id="qaNote">Chưa có kết quả. Chạy test JS hoặc nạp báo cáo JSON từ lần chạy rigclaude_test.py thật.</div>
  <div class="wrap"><table id="qaTable"><thead><tr><th>Luật</th><th>Nhóm</th><th>Lớp</th><th>Clip</th><th>Trạng thái</th><th>Giá trị</th><th>Chi tiết / frame lỗi</th></tr></thead><tbody></tbody></table></div>
  <h4>Frame lỗi (Frame Error Locator — nhảy tới frame)</h4>
  <div class="note">Visual thật (chụp frame WebGL / so ảnh pixel / contact sheet) chưa có trong vòng này — cần trình duyệt + renderer, Đội 15/16 làm tiếp.</div>
  <div class="wrap"><table id="qaFrameTable"><thead><tr><th>Clip</th><th>Frame</th><th>Luật</th><th>Lớp</th><th>Giá trị</th><th></th></tr></thead><tbody></tbody></table></div>`;
    tabs.parentNode.appendChild(pane);
    $('qaRunJs').onclick = runJs;
    $('qaLoadJson').onclick = () => $('qaFile').click();
    $('qaFile').onchange = e => { const f = e.target.files[0]; if (f) loadReportFile(f); e.target.value = ''; };
    $('qaRunPy').onclick = runPyodide;
    $('qaExpJson').onclick = () => download('carong-qa.json', Q.toJSON(current || { items: [], counts: { PASS: 0, WARN: 0, FAIL: 0, INFO: 0 } }), 'application/json');
    $('qaExpCsv').onclick = () => download('carong-qa.csv', Q.toCSV(current || { items: [] }), 'text/csv');
    $('qaClassRow').querySelectorAll('button').forEach(b => { b.onclick = () => { $('qaClassRow').querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); render(); }; });
    updatePyStatus();
    return pane;
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type }); const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function updatePyStatus() {
    const st = Q.PYODIDE.status();
    const el = $('qaPyStatus'); if (!el) return;
    el.textContent = 'Pyodide ' + st.version + ': ' + st.note;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function runJs() {
    const sc = A.S && A.S.target;
    if (!sc || !(sc.anims || []).length) {
      $('qaNote').textContent = 'Chưa nạp animation nào (A.S.target rỗng) — nhập GLB có animation trước rồi chạy lại. Không bịa kết quả.';
      return;
    }
    const t0 = performance.now();
    const res = Q.runJsTests(sc);
    current = { file: sc.name || '', source: 'JS live (scene đang mở)', counts: res.counts,
      items: res.items.map(it => ({ id: it.id, group: 'QA', name: it.id, status: it.status, value: it.value, detail: it.detail, clip: it.clip, class: it.class })),
      frames: res.frames, ms: res.ms };
    $('qaNote').textContent = res.ok
      ? 'Test JS chạy thật trên ' + res.clips + ' clip trong ' + res.ms + ' ms (lấy mẫu ' + (performance.now() - t0).toFixed(0) + ' ms cả lấy mẫu khớp). Ngưỡng mét đã hiệu chuẩn (xem 127_qatest.js).'
      : 'Lỗi: ' + (res.errors || []).join('; ');
    render();
  }

  function loadReportFile(file) {
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const parsed = Q.parseRigclaudeJson(JSON.parse(rd.result));
        if (!parsed.ok) { $('qaNote').textContent = 'File không phải báo cáo RigClaude: ' + parsed.error; return; }
        current = Object.assign({ source: 'JSON RigClaude: ' + file.name }, parsed);
        $('qaNote').textContent = 'Đã nạp ' + file.name + ' — ' + parsed.file + ': điểm ' + parsed.score + ' (mới ' + parsed.score_new + '). ' + parsed.note;
        render();
      } catch (e) { $('qaNote').textContent = 'Đọc JSON lỗi: ' + e.message; }
    };
    rd.readAsText(file);
  }

  async function runPyodide() {
    updatePyStatus();
    const py = window.pyodide;
    if (!py) {
      $('qaNote').textContent = 'Chưa có Pyodide trong trang này. Nạp pyodide.js (CDN jsDelivr v0.26.4, hoặc ?pyodideBase=<bundle local>) rồi bấm lại — xem pattern RigPython.html. CPython trên máy vẫn chạy được rigclaude_test.py trực tiếp.';
      return;
    }
    $('qaNote').textContent = 'Pyodide có sẵn — vòng này driver chỉ chạy nhóm S + QA (chạy đủ 44 nhóm dùng RigPython.html). Cần file GLB đang mở + 11 file .py + qa_tests.py trong Pyodide FS (Đội 16 nối fetch).';
  }

  function gotoFrame(clip, frame) {
    const api = A.QATESTUI;
    if (api && typeof api.gotoHook === 'function') {
      try { api.gotoHook(clip, frame); $('qaNote').textContent = 'Đã nhảy tới ' + clip + ' frame ' + frame + ' (qua gotoHook).'; return; }
      catch (e) { $('qaNote').textContent = 'gotoHook lỗi: ' + e.message; return; }
    }
    $('qaNote').textContent = 'Chưa nối transport timeline — cần Đội 16 gán QATESTUI.gotoHook = (clip, frame) => … (dùng A.TIMELINE.createTransport). Frame cần xem: ' + clip + ' f' + frame + '.';
  }

  function render() {
    if (!current) return;
    const cls = ($('qaClassRow').querySelector('button.on') || {}).dataset;
    const fcls = cls ? cls.cls : '';
    const c = current.counts || { PASS: 0, WARN: 0, FAIL: 0, INFO: 0 };
    const g = $('qaSummary');
    g.innerHTML =
      '<span>File / nguồn</span><b>' + esc(current.file || current.source || '—') + '</b>' +
      '<span>PASS</span><b class="PASS">' + c.PASS + '</b>' +
      '<span>WARN</span><b class="WARN">' + c.WARN + '</b>' +
      '<span>FAIL</span><b class="FAIL">' + c.FAIL + '</b>' +
      '<span>INFO</span><b class="INFO">' + c.INFO + '</b>' +
      (current.score != null ? '<span>Điểm RigClaude</span><b>' + current.score + ' (mới ' + current.score_new + ')</b>' : '') +
      (current.ms != null ? '<span>Thời gian chạy JS</span><b>' + current.ms + ' ms</b>' : '');
    const bad = (current.items || []).filter(it => (it.status === 'FAIL' || it.status === 'WARN' || it.status === 'PASS' || it.status === 'INFO') && (!fcls || it.class === fcls));
    const tb = $('qaTable').querySelector('tbody');
    const order = { FAIL: 0, WARN: 1, PASS: 2, INFO: 3 };
    tb.innerHTML = bad.slice().sort((a, b) => order[a.status] - order[b.status]).map(it =>
      '<tr><td>' + esc(it.id) + '</td><td>' + esc(it.group) + '</td><td>' + esc(it.class || '—') + '</td><td>' + esc(it.clip || '') + '</td><td class="' + it.status + '">' + it.status + '</td><td>' + esc(it.value) + '</td><td>' + esc(it.detail || '') + '</td></tr>').join('') ||
      '<tr><td colspan="7">Không có mục nào với bộ lọc này.</td></tr>';
    const fr = $('qaFrameTable').querySelector('tbody');
    const frames = (current.frames || []).filter(f => !fcls || f.class === fcls);
    fr.innerHTML = frames.map((f, i) =>
      '<tr><td>' + esc(f.clip || '') + '</td><td>' + f.frame + '</td><td>' + esc(f.rule || '') + '</td><td>' + esc(f.class || '') + '</td><td>' + esc(String(f.value)) + ' ' + esc(f.unit || '') + '</td><td><button class="btn sec" data-fi="' + i + '">Nhảy tới frame</button></td></tr>').join('') ||
      '<tr><td colspan="6">Chưa có frame lỗi nào được định vị.</td></tr>';
    fr.querySelectorAll('button[data-fi]').forEach(b => { b.onclick = () => { const f = frames[+b.dataset.fi]; if (f) gotoFrame(f.clip, f.frame); }; });
  }

  const QATESTUI = {
    panelId: 'p-qatest',
    tabName: 'Python QA',
    api: 'window.BVHAPP.QATEST',
    gotoHook: null,
    mount(el) {
      build();
      if (el) { try { el.appendChild(pane); } catch (e) { /* giữ pane ở chỗ cũ nếu el không nhận */ } }
      return pane;
    },
    runJs, loadReportFile, setReport(rep) { current = rep; render(); },
    getReport() { return current; },
    gotoFrame,
  };
  A.QATESTUI = QATESTUI;
  build();
  return QATESTUI;
})();
