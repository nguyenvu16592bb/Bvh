"use strict";
/* ===================================================================================
   172_ui_three_runtime.js — UI THREE.JS RUNTIME QA (T20) — Đội 172
   IIFE, tự mount panel #tr171box vào tab 🎬 Video Mocap Studio (#p-videomocap),
   fallback #p-test nếu tab chưa có. KHÔNG sửa shell, KHÔNG sửa CaRong.html.
   Logic ở 171_three_runtime.js (THREERUNTIME.summarize / parseGLB).

   Panel "Three.js Runtime QA (T20)": hiển thị kết quả harness NGOÀI TRANG
   (tests/three-runtime-harness.html — GLTFLoader + AnimationMixer three r128
   thật). Trạng thái mặc định là NOT TESTED — KHÔNG ghi PASS nếu chưa chạy thật.
   Nút "Mở Harness" mở trang harness (chạy trong tab mới, không nhét Three.js
   vào viewport WebGL2 hiện tại). Nút "Nạp kết quả JSON" đọc file
   tests/three-runtime-results.json do runner Playwright ghi ra rồi chấm bằng
   THREERUNTIME.summarize. Mọi tác vụ nặng (chạy harness) có progress + hủy
   ở TRANG HARNESS, không chạy trong tab này.
   Nút to dùng được trên điện thoại; tránh ?. và ?? để chạy Chrome cũ.
   =================================================================================== */
(() => {
  const A = window.BVHAPP || {};
  const $ = function (id) { return document.getElementById(id); };
  const host = $('p-videomocap') || $('p-test');
  if (!host || host.querySelector('#tr171box')) return;
  const K = (typeof THREERUNTIME !== 'undefined') ? THREERUNTIME : null;
  const esc = A.esc || function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  const status = A.status || function (s) { const el = $('crStatus'); if (el) el.textContent = s; };

  const state = { results: null, summary: null };

  const box = document.createElement('div');
  box.id = 'tr171box';
  box.innerHTML =
    '<details class="sec" open><summary>Three.js Runtime QA — T20 (Đội 171/172)</summary><div>' +
    '<div class="note">Harness <b>ngoài trang</b>: GLB xuất từ studio → <b>GLTFLoader + AnimationMixer three r128 thật</b> ' +
    '(bản local <code>tests/vendor/</code>, không CDN) → phát từng clip, đo frame thật: khép vòng, crossfade, ' +
    'timeScale, LoopRepeat/Once, root motion, skeleton, FPS. <b>KHÔNG nhét Three.js vào viewport WebGL2 hiện tại</b> ' +
    '(viewport vẫn là renderer tự viết ở <code>src/08_render.js</code>). Trạng thái mặc định là <b>NOT TESTED</b> — ' +
    'không ghi PASS nếu chưa chạy thật.</div>' +
    '<div class="row"><button class="btn" id="tr171Open">Mở Harness Three.js</button>' +
    '<button class="btn sec" id="tr171Load">Nạp kết quả JSON</button>' +
    '<input type="file" id="tr171File" accept=".json,application/json" style="display:none">' +
    '<span id="tr171State" style="font-size:12px;color:var(--muted,#888)">NOT TESTED — chưa chạy harness</span></div>' +
    '<div class="row" style="font-size:12px;color:var(--muted,#888)">Chạy bằng runner: <code>node tests/run-three-runtime.mjs</code> ' +
    '(Playwright, headless-shell + SwiftShader) — ghi <code>tests/three-runtime-results.json</code>, rồi bấm "Nạp kết quả JSON". ' +
    'Harness có progress + nút Hủy khi chạy lâu.</div>' +
    '<div id="tr171Summary" style="margin:6px 0"></div>' +
    '<div id="tr171Table" style="font-size:13px">Chưa có kết quả. Mở harness hoặc nạp file kết quả để xem bảng PASS/FAIL/WARNING/NOT TESTED.</div>' +
    '</div></details>';
  host.appendChild(box);

  function badge(st) {
    const cls = st === 'PASS' ? 'ok' : st === 'FAIL' ? 'bad' : st === 'WARNING' ? 'warn' : 'na';
    return '<span class="tag ' + cls + '">' + esc(st) + '</span>';
  }
  function render() {
    const sumEl = $('tr171Summary'), tabEl = $('tr171Table'), stEl = $('tr171State');
    if (!state.summary) {
      if (sumEl) sumEl.innerHTML = '';
      if (tabEl) tabEl.textContent = 'Chưa có kết quả. Mở harness hoặc nạp file kết quả để xem bảng PASS/FAIL/WARNING/NOT TESTED.';
      if (stEl) stEl.textContent = 'NOT TESTED — chưa chạy harness';
      return;
    }
    const s = state.summary.summary;
    if (sumEl) {
      sumEl.innerHTML = '<b>Kết quả:</b> ' + badge(state.summary.verdict.indexOf('PASS') === 0 ? 'PASS' : state.summary.verdict.indexOf('FAIL') === 0 ? 'FAIL' : 'NOT TESTED') +
        ' ' + esc(state.summary.verdict) + ' · ' + s.pass + ' PASS · ' + s.fail + ' FAIL · ' + s.warn + ' WARNING · ' + s.notTested + ' NOT TESTED' +
        (state.results && state.results.glb ? ' · GLB: ' + esc(state.results.glb.file || '') : '') +
        (state.results && state.results.generated ? ' · ' + esc(state.results.generated) : '');
    }
    if (stEl) stEl.textContent = state.summary.verdict + ' · ' + s.pass + ' PASS / ' + s.fail + ' FAIL / ' + s.warn + ' WARNING / ' + s.notTested + ' NOT TESTED';
    if (tabEl) {
      const rows = state.summary.checks.map(function (c) {
        return '<tr><td>' + esc(c.name) + '</td><td>' + badge(c.status) + '</td><td>' + esc(c.value) + '</td><td style="color:var(--muted,#888)">' + esc(c.detail) + '</td></tr>';
      }).join('');
      tabEl.innerHTML = '<table style="border-collapse:collapse;width:100%"><tr><th style="text-align:left">Kiểm tra</th><th style="text-align:left">Trạng thái</th><th style="text-align:left">Giá trị</th><th style="text-align:left">Chi tiết</th></tr>' + rows + '</table>';
    }
  }
  function loadResults(obj) {
    if (!K) { status('Chưa nạp module 171 (THREERUNTIME)'); return; }
    state.results = obj;
    state.summary = K.summarize(obj);
    render();
    status('Three.js Runtime QA: ' + state.summary.verdict);
  }
  /* Mở trang harness (tab mới). Đường dẫn tương đối từ CaRong.html ở gốc vòng. */
  const openBtn = $('tr171Open');
  if (openBtn) openBtn.addEventListener('click', function () {
    window.open('tests/three-runtime-harness.html', '_blank');
  });
  const loadBtn = $('tr171Load'), fileInput = $('tr171File');
  if (loadBtn && fileInput) {
    loadBtn.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', function () {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = function () {
        try { loadResults(JSON.parse(rd.result)); }
        catch (e) { status('File kết quả không phải JSON hợp lệ: ' + e.message); }
      };
      rd.onerror = function () { status('Không đọc được file kết quả'); };
      rd.readAsText(f);
      fileInput.value = '';
    });
  }
  /* API cho đội tích hợp / các tab khác: THREERUNTIME UI nạp kết quả có sẵn. */
  window.BVHAPP = A;
  A.THREERUNTIME_UI = { loadResults: loadResults, render: render,
    getSummary: function () { return state.summary; } };
  render();
})();
