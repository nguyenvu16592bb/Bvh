"use strict";
/* ===================================================================================
   120_ui_analyzer.js — giao diện tab "Phân tích" · Character Analyzer (Part 03)
   Đội 11, Phase 08 — CASCADEUR AI PRO STUDIO (CaRong.html).
   Tạo tab + pane bằng JS, không sửa shell (mẫu 102_ui_viewport.js).
   Mọi điều khiển gọi ANALYZER (119_analyzer.js); không đụng hành vi mặc định.
   Nút min-height 40px để bấm được bằng chạm; các hàng flex-wrap nên mobile
   390px không tràn ngang. Chrome cũ: không dùng optional chaining / toán tử
   mới trong HTML inline.
   TÍCH HỢP (Đội 5): nạp src/119_analyzer.js rồi src/120_ui_analyzer.js (sau
   93_ui_constraints.js); tab data-t="analyzer", pane id="p-analyzer".
   API: window.BVHAPP.ANALYZER_UI = { mount, renderReport, analyzeCurrent }.
   Định dạng chưa có (DAE/Alembic/VRM) HIỂN THỊ RÕ "chưa có" trong bảng định
   dạng — không có nút giả. Xuất JSON báo cáo = file thật tải về.
   =================================================================================== */
(() => {
  const A = window.BVHAPP; if (!A || !A.ANALYZER) return;
  const S = A.S, K = A.ANALYZER, $ = id => document.getElementById(id);
  const TS = () => S.target;
  const esc = s => A.esc ? A.esc(String(s)) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const log = A.log, status = A.status;
  let lastReport = null;

  function mount() {
    if ($('p-analyzer')) return false;
    const tabs = $('tabs'); if (!tabs) return false;
    const css = document.createElement('style');
    css.textContent = '#p-analyzer .row{flex-wrap:wrap}\n#p-analyzer select,#p-analyzer input[type=text]{min-width:0}\n.anl-btn{min-height:40px}\n.anl-tbl{width:100%;border-collapse:collapse;font:12px var(--mono)}\n.anl-tbl td,.anl-tbl th{border-bottom:1px solid var(--line);padding:3px 6px;text-align:left;vertical-align:top}\n.anl-tbl th{color:var(--mut)}\n.anl-err{color:#ff7b7b;font-weight:700}\n.anl-warn{color:#ffb02e;font-weight:700}\n.anl-info{color:#7db8ff}\n.anl-ok{color:#5fce7d;font-weight:700}\n.anl-score{font-size:22px;font-weight:800}\n#p-analyzer .anl-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;font:12px var(--mono)}\n@media (max-width:480px){#p-analyzer .anl-grid{grid-template-columns:1fr}}';
    document.head.appendChild(css);
    const btn = document.createElement('button');
    btn.dataset.t = 'analyzer'; btn.textContent = 'Phân tích';
    const helpBtn = tabs.querySelector('button[data-t="help"]');
    tabs.insertBefore(btn, helpBtn || null);
    const pane = document.createElement('div');
    pane.className = 'pane'; pane.id = 'p-analyzer';
    pane.innerHTML = '\n  <h3>Character Analyzer — Part 03 · Đội 11</h3>\n  <div class="note">Phân tích nhân vật thật đã nạp (GLB/FBX/BVH/OBJ): bounding box, tỉ lệ cơ thể, 15 bộ phận, skeleton, clip, mesh connectivity, ground, validation. Không dùng dữ liệu giả — số nào cũng đo từ file/scene thật.</div>\n\n  <h3>1 · Định dạng đầu vào (Part 03.1)</h3>\n  <div id="anlFmt"></div>\n\n  <h3>2 · Phân tích</h3>\n  <div class="row"><button class="btn anl-btn" id="anlRun">🔍 Phân tích nhân vật hiện tại</button>\n  <button class="btn sec anl-btn" id="anlSelf">Chạy tự kiểm ANALYZER</button></div>\n  <div class="row"><label>Hoặc chọn file</label><input type="file" id="anlFile" accept=".glb,.gltf,.fbx,.obj,.bvh,.dae,.abc,.vrm" style="max-width:100%"></div>\n  <div class="note mono" id="anlFileOut">Chưa chọn file. DAE / Alembic / VRM: xem bảng định dạng ở trên — chưa đọc trực tiếp được trong trình duyệt.</div>\n  <div class="row"><button class="btn sec anl-btn" id="anlExport">⬇ Xuất JSON báo cáo</button>\n  <button class="btn sec anl-btn" id="anlCopy">Sao chép tóm tắt</button></div>\n  <div class="note mono" id="anlSelfOut"></div>\n\n  <h3>3 · Báo cáo</h3>\n  <div id="anlOut"><div class="note">Chưa có báo cáo — bấm "Phân tích nhân vật hiện tại" hoặc chọn file.</div></div>';
    tabs.parentNode.appendChild(pane);
    renderFormats();
    $('anlRun').onclick = analyzeCurrent;
    $('anlSelf').onclick = runSelfCheck;
    $('anlFile').onchange = onFile;
    $('anlExport').onclick = exportReport;
    $('anlCopy').onclick = copySummary;
    return true;
  }

  function renderFormats() {
    const rows = Object.keys(K.FORMATS).map(ext => {
      const f = K.FORMATS[ext];
      const st = f.status === 'ok' ? '<span class="anl-ok">OK — đọc được</span>' : '<span class="anl-warn">CHƯA CÓ</span>';
      return '<tr><td><b>.' + ext.toUpperCase() + '</b></td><td>' + st + '</td><td>' + esc(f.note) + '</td></tr>';
    }).join('');
    $('anlFmt').innerHTML = '<table class="anl-tbl"><tr><th>Định dạng</th><th>Trạng thái</th><th>Ghi chú</th></tr>' + rows + '</table>' +
      '<div class="note">DAE / Alembic: chuyển qua Blender add-on (blender-addon/ — Blender import native rồi xuất GLB/FBX). VRM: chưa có (cần add-on VRM ngoài, chưa cài).</div>';
  }

  function sevClass(s) { return s === 'error' ? 'anl-err' : s === 'warn' ? 'anl-warn' : 'anl-info'; }
  function renderReport(r) {
    lastReport = r;
    const out = $('anlOut'); if (!out) return;
    if (!r || r.ok === false) {
      out.innerHTML = '<div class="note"><span class="anl-err">Phân tích thất bại:</span> ' + esc(r ? r.reason : 'không có báo cáo') + '</div>';
      return;
    }
    const s = r.summary, c = r.counts, b = r.bbox;
    const parts = r.bodyParts.map(p => '<tr><td>' + esc(p.label) + '</td><td>' + (p.detected ? '<span class="anl-ok">✓</span>' : '<span class="anl-err">✗</span>') + '</td><td>' + esc(p.bones.join(', ')) + '</td><td>' + esc(p.note || p.method) + '</td></tr>').join('');
    const props = r.proportions.map(p => '<tr><td>' + esc(p.label) + '</td><td>' + (p.valueM == null ? '—' : p.valueM + ' m') + '</td><td>' + (p.ratio == null ? '—' : p.ratio + '×H') + '</td><td>' + p.ref + '×H</td><td>' + (p.status === 'ok' ? '<span class="anl-ok">OK</span>' : p.status === 'warn' ? '<span class="anl-warn">Lệch</span>' : p.status === 'error' ? '<span class="anl-err">Lệch nặng</span>' : '—') + '</td></tr>').join('');
    const issues = r.validation.length ? r.validation.map(i => '<tr><td class="' + sevClass(i.severity) + '">' + i.severity.toUpperCase() + '</td><td><b>' + esc(i.code) + '</b></td><td>' + esc(i.message) + (i.value ? ' <span class="mono">(' + esc(i.value) + ')</span>' : '') + '</td></tr>').join('') : '<tr><td colspan="3"><span class="anl-ok">Không có issue nào.</span></td></tr>';
    const clips = r.animations.length ? r.animations.map(a => '<tr><td>' + esc(a.name) + '</td><td>' + a.fps + '</td><td>' + a.frames + 'f</td><td>' + (a.durationS == null ? '—' : a.durationS + 's') + '</td><td>' + a.tracks + '</td><td>' + (a.hasNaN ? '<span class="anl-err">NaN!</span>' : 'OK') + '</td><td>' + a.rootMotionMm + ' mm</td></tr>').join('') : '<tr><td colspan="7">Không có clip.</td></tr>';
    out.innerHTML =
      '<div class="anl-score">' + s.score + '/100 <span style="font-size:14px">(' + s.grade + ')</span></div>' +
      '<div class="note">' + esc(s.verdict) + ' · ' + s.errors + ' error · ' + s.warns + ' warn · ' + s.infos + ' info</div>' +
      '<div class="anl-grid">' +
      '<div>Tên: <b>' + esc(r.name) + '</b> (' + esc(r.format || r.source || '?') + ')</div>' +
      '<div>Cao / rộng / sâu: <b>' + (b ? b.heightM + ' / ' + b.widthM + ' / ' + b.depthM + ' m' : '—') + '</b></div>' +
      '<div>Mesh: ' + c.meshes + ' · đỉnh: ' + c.vertices + ' · polygon: ' + c.polygons + '</div>' +
      '<div>Material: ' + c.materials + ' · texture: ' + c.textures + '</div>' +
      '<div>Xương: ' + r.skeleton.bones + ' · root: ' + (r.skeleton.hasRoot ? esc(r.skeleton.rootName) : '<span class="anl-err">KHÔNG CÓ</span>') + ' · sâu: ' + r.skeleton.maxDepth + '</div>' +
      '<div>Đế chân: ' + esc(r.ground ? r.ground.note : '?') + '</div>' +
      '<div>Hướng mặt: ' + esc(r.orientation ? r.orientation.facing : '?') + ' · trục cao: ' + esc(r.orientation ? r.orientation.upAxis : '?') + '</div>' +
      '<div>Mesh rời: ' + r.connectivity.totalComponents + ' mảnh · mảnh lớn ' + Math.round(r.connectivity.worstLargestShare * 100) + '% · đỉnh rời ' + r.connectivity.isolatedVerts + '</div>' +
      '<div>Weight: ' + r.weights.sampledVerts + ' đỉnh mẫu · ' + r.weights.avgBonesPerVert + ' xương/đỉnh · không weight ' + r.weights.unweighted + ' · tổng ≠1: ' + r.weights.unnormalized + '</div>' +
      '<div>Clip: ' + r.animations.length + '</div></div>' +
      '<h3>Body Detection — 15 bộ phận (Part 03.3)</h3><table class="anl-tbl"><tr><th>Bộ phận</th><th>Có</th><th>Xương</th><th>Ghi chú</th></tr>' + parts + '</table>' +
      '<h3>Tỉ lệ cơ thể (so với người thật)</h3><table class="anl-tbl"><tr><th>Đo</th><th>Giá trị</th><th>Tỉ lệ</th><th>Chuẩn</th><th>Kết luận</th></tr>' + props + '</table>' +
      '<h3>Animation Clips</h3><table class="anl-tbl"><tr><th>Clip</th><th>FPS</th><th>Frame</th><th>Dài</th><th>Track</th><th>NaN</th><th>Root motion</th></tr>' + clips + '</table>' +
      '<h3>Validation (Part 03.4)</h3><table class="anl-tbl"><tr><th>Mức</th><th>Mã</th><th>Vấn đề</th></tr>' + issues + '</table>';
  }

  function analyzeCurrent() {
    const sc = TS();
    if (!sc) { status('Chưa có nhân vật — nhập GLB/FBX trước'); return null; }
    try {
      const r = K.analyzeScene(sc);
      r.ok = true; r.format = sc.source || '';
      renderReport(r);
      status('Phân tích xong: ' + r.summary.score + '/100 (' + r.summary.grade + ') — ' + r.summary.errors + ' error · ' + r.summary.warns + ' warn');
      log('ANALYZER: ' + r.name + ' score ' + r.summary.score + ' — ' + r.summary.verdict);
      return r;
    } catch (e) { status('Lỗi phân tích: ' + e.message); log('ANALYZER lỗi:', e.message); return null; }
  }

  async function onFile(ev) {
    const f = ev.target.files && ev.target.files[0];
    const out = $('anlFileOut'); if (!f) return;
    const ext = K.detectFormat(f.name);
    const info = K.formatInfo(ext);
    if (info && info.status === 'chưa có') {
      out.textContent = f.name + ': ' + info.note;
      status(f.name + ' — chưa đọc được trực tiếp (' + ext.toUpperCase() + ')');
      return;
    }
    out.textContent = 'Đang đọc ' + f.name + ' (' + Math.round(f.size / 1024) + ' KB)…';
    try {
      const buf = await f.arrayBuffer();
      const r = await K.analyzeFile(buf, f.name);
      if (r.ok === false) { out.textContent = f.name + ': ' + r.reason; status('Không đọc được file: ' + r.reason); return; }
      out.textContent = f.name + ' — phân tích xong: ' + r.summary.score + '/100 (' + r.summary.grade + ').';
      renderReport(r);
      status('Phân tích ' + f.name + ' xong: ' + r.summary.score + '/100');
    } catch (e) { out.textContent = 'Lỗi đọc ' + f.name + ': ' + e.message; status('Lỗi: ' + e.message); }
  }

  function exportReport() {
    if (!lastReport) { status('Chưa có báo cáo để xuất'); return; }
    try {
      const blob = new Blob([K.exportJSON(lastReport)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'character-analysis-' + (lastReport.name || 'report').replace(/[^a-z0-9_-]+/gi, '_') + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      status('Đã xuất JSON báo cáo');
    } catch (e) { status('Lỗi xuất JSON: ' + e.message); }
  }

  function copySummary() {
    if (!lastReport) { status('Chưa có báo cáo để sao chép'); return; }
    const txt = K.summaryText(lastReport);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => status('Đã sao chép tóm tắt'), () => status('Không sao chép được — xem log'));
      log(txt);
    } else { log(txt); status('Tóm tắt đã ghi vào log (clipboard không có)'); }
  }

  function runSelfCheck() {
    const out = $('anlSelfOut'); if (!out) return;
    try {
      const sc = TS();
      const r = K.selfCheck(sc);
      out.textContent = 'Tự kiểm ANALYZER: ' + r.pass + ' PASS / ' + r.fail + ' FAIL (' + r.total + ' checks)\n' +
        r.checks.map(c => (c.ok ? 'PASS' : 'FAIL') + ' · ' + c.name + ' — ' + c.value).join('\n');
      status('Tự kiểm ANALYZER: ' + r.pass + '/' + r.total + ' PASS');
      log('ANALYZER selfCheck: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
    } catch (e) { out.textContent = 'Tự kiểm lỗi: ' + e.message; status('Tự kiểm lỗi: ' + e.message); }
  }

  mount();
  A.ANALYZER_UI = { mount, renderReport, analyzeCurrent };
})();
