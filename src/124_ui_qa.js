"use strict";
/* 124_ui_qa.js — QA Dashboard (Phase 10–17) · Đội 12, CaRông.
   Tạo tab + pane bằng JS, không sửa shell (mẫu 102_ui_viewport.js / 122_ui_perf.js).
   10 tab theo SPEC-QA-REPAIR §6: Overview · Frame Capture · Python Tests ·
   Failed Frames · Error Details · Auto Repair · Before/After · Video Recording ·
   Test History · Export Reports.
   SỐ LIỆU THẬT, KHÔNG BỊA:
   · Chạy QA = QA.runGroups (123_qa.js) trên clip đang mở — validator thật
     (SOLVE.quality, MOCAPX, POSEX, RIG, ANALYZER, TRAJ...). Không có clip
     đang mở thì báo rõ, không tự chế kết quả.
   · Frame Capture trong panel này = capture số từng frame (COM, tiếp xúc,
     floorY) qua QA.captureFrames; chụp PNG từng frame + contact sheet cần
     canvas/WebGL — ghi rõ "chưa hỗ trợ", không giả vờ chụp được.
   · Video Recording: thử MediaRecorder (WebM) trên canvas viewport nếu có;
     không có canvas/MediaRecorder thì báo "chưa hỗ trợ". MP4 cần FFmpeg
     offline (PNG sequence) — ghi rõ, không claim xuất MP4 trực tiếp.
   · Python Tests: giải thích RigClaude/Pyodide là engine thật; Local Python
     Service chỉ là phương án desktop sau này.
   · Repair: QA.applyRepair — bắt buộc pushUndo trước (bản sao + history);
     clip gốc không bị ghi đè. */
(() => {
  const A = window.BVHAPP; if (!A || !A.QA) return;
  const Q = A.QA;
  const $ = id => document.getElementById(id);
  if ($('p-qa')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const css = document.createElement('style'); css.textContent = `
#p-qa .row{flex-wrap:wrap}
#p-qa .qabtn{min-height:40px}
#p-qa .qasub{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}
#p-qa .qasub button{min-height:36px;padding:4px 8px}
#p-qa .qasub button.on{outline:2px solid var(--hatch-widget-accent)}
#p-qa table{border-collapse:collapse;font:12px var(--mono);width:100%}
#p-qa td,#p-qa th{border:1px solid var(--hatch-widget-border);padding:3px 6px;text-align:left}
#p-qa .bad{color:#ff7a7a;font-weight:700}
#p-qa .ok{color:#7ad97a;font-weight:700}
#p-qa .warn{color:#ffd27a;font-weight:700}`;
  document.head.appendChild(css);

  const btn = document.createElement('button');
  btn.dataset.t = 'qa'; btn.textContent = 'QA & Repair';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-qa';
  pane.innerHTML = `
  <h3>QA &amp; Repair — Phase 10–17 (Đội 12)</h3>
  <div class="note">Engine: RigClaude (Python, 718 luật — chạy qua Pyodide trong trình duyệt) + QA.runGroups (JS, 15 nhóm, gọi lại validator thật của dự án). Số Passed/Failed là kết quả chạy thật trên clip đang mở. Local Python Service chỉ là phương án desktop sau này.</div>
  <div class="row"><button class="btn sec qabtn" id="qaRun">▶ Chạy QA 15 nhóm</button><button class="btn sec qabtn" id="qaExport">Xuất JSON</button></div>
  <div class="qasub" id="qaSubs"></div>
  <div id="qaBody"><div class="note">Chưa chạy QA. Mở một clip (GLB/FBX/BVH) rồi bấm "Chạy QA 15 nhóm".</div></div>
  <div class="note" id="qaNote"></div>`;
  tabs.parentNode.appendChild(pane);

  const SUBS = ['Overview', 'Frame Capture', 'Python Tests', 'Failed Frames', 'Error Details', 'Auto Repair', 'Before/After', 'Video Recording', 'Test History', 'Export Reports'];
  let last = null, lastRepair = null, lastCap = null, history = [], rec = null, recChunks = [];
  const subsEl = $('qaSubs');
  SUBS.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'btn sec'; b.textContent = s; b.dataset.sub = s;
    if (i === 0) b.classList.add('on');
    b.onclick = () => { subsEl.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); renderSub(s); };
    subsEl.appendChild(b);
  });

  function openClip() {
    const S = A.S || {};
    const sc = S.target || null;
    const anim = S.anim || (sc && sc.anims && sc.anims[0]) || null;
    return { sc, anim };
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  function groupTable(groups) {
    return '<table><tr><th>Nhóm</th><th>Validator thật</th><th>RigClaude</th><th>KQ</th><th>P/F/W/S</th></tr>' +
      groups.map(g => '<tr><td>' + esc(g.name) + '</td><td>' + esc(g.validator) + '</td><td>' + esc(g.rigclaude) + '</td><td class="' + (g.status === 'FAIL' ? 'bad' : g.status === 'PASS' ? 'ok' : 'warn') + '">' + g.status + '</td><td>' + g.pass + '/' + g.fail + '/' + g.warn + '/' + g.skip + '</td></tr>').join('') + '</table>';
  }
  function renderSub(name) {
    const body = $('qaBody'); if (!body) return;
    if (!last && name !== 'Python Tests' && name !== 'Video Recording') { body.innerHTML = '<div class="note">Chưa có kết quả QA — bấm "Chạy QA 15 nhóm" trước.</div>'; return; }
    if (name === 'Overview') {
      body.innerHTML = '<p>Clip: <b>' + esc(last.clip) + '</b> · ' + last.frames + ' frame @ ' + last.fps + ' fps · H = ' + last.H + ' m</p>' +
        '<p>Tổng check: <b>' + (last.totals.pass + last.totals.fail + last.totals.warn + last.totals.skip) + '</b> · PASS ' + last.totals.pass + ' · FAIL <span class="bad">' + last.totals.fail + '</span> · WARN ' + last.totals.warn + ' · SKIP ' + last.totals.skip + '</p>' + groupTable(last.groups) +
        '<p class="note">Ngưỡng (mét / %H — hiệu chuẩn theo SOLVE.quality, không copy 0.015): trượt chân &lt; 2% H PASS · lún sàn &lt; 1% H PASS · rung &lt; 5 H/s² PASS · co giãn xương &lt; 0,1% · tốc độ xoay &lt; 1200°/s · seam &lt; 3°.</p>';
    } else if (name === 'Frame Capture') {
      body.innerHTML = '<div class="row"><button class="btn sec qabtn" id="qaCap">Chụp số từng frame</button><button class="btn sec qabtn" id="qaCapDl">Tải JSON frame</button></div>' +
        '<p class="note">Bản trình duyệt chụp PNG từng frame + contact sheet qua canvas/WebGL — <b>chưa hỗ trợ trong panel này</b> (cần vòng render riêng). Nút "Chụp số" ghi dữ liệu số thật từng frame (COM, tiếp xúc, floorY) qua QA.captureFrames.</p><div id="qaCapInfo">' + (lastCap ? esc(lastCap.frames) + ' frame · floorY ' + lastCap.floorYM + ' m · tiếp xúc ' + lastCap.rows.filter(r => r.footL.contact || r.footR.contact).length + '/' + lastCap.frames + ' frame' : 'Chưa chụp.') + '</div>';
      $('qaCap').onclick = () => { const { sc, anim } = openClip(); if (!sc || !anim) { $('qaNote').textContent = 'Chưa có clip đang mở.'; return; } lastCap = Q.captureFrames(sc, anim); $('qaCapInfo').textContent = lastCap.frames + ' frame · floorY ' + lastCap.floorYM + ' m · tiếp xúc ' + lastCap.rows.filter(r => r.footL.contact || r.footR.contact).length + '/' + lastCap.frames + ' frame'; };
      $('qaCapDl').onclick = () => { if (!lastCap) return; download('qa-frames-' + (lastCap.clip || 'clip') + '.json', JSON.stringify(lastCap, null, 1)); };
    } else if (name === 'Python Tests') {
      body.innerHTML = '<p>Engine chấm điểm: <b>RigClaude</b> (Python, 718 luật / 43 nhóm — chạy thật bằng Pyodide trong RigPython.html; CPython trên máy cho kiểm offline). 15 nhóm QA map vào RigClaude như bảng Overview; chỉ 2 nhóm thật sự chưa có: <b>Video Tests</b> (file video — xem tests/video-tests.py, ffprobe) và <b>Hand-penetration</b> (proxy khoảng cách tay–thân trong 123_qa.js).</p>' +
        '<p class="note">Local Python Service (HTTP localhost + WebSocket) chỉ là phương án cho bản desktop sau này — không dùng trong bản web này. Không chạy script Python không tin cậy.</p>' + groupTable(Q.GROUPS.map(g => ({ name: g.name, validator: g.validator, rigclaude: g.rigclaude, status: '—', pass: 0, fail: 0, warn: 0, skip: 0 })));
    } else if (name === 'Failed Frames') {
      const rows = [];
      last.groups.forEach(g => (g.failedFrames || []).forEach(f => rows.push({ f, g: g.name })));
      body.innerHTML = rows.length ? '<table><tr><th>Frame</th><th>Nhóm</th><th>Mở frame</th></tr>' + rows.slice(0, 100).map(r => '<tr><td>' + r.f + '</td><td>' + esc(r.g) + '</td><td><button class="btn sec" data-goto="' + r.f + '">Nhảy tới frame ' + r.f + '</button></td></tr>').join('') + '</table>' : '<div class="note">Không có frame lỗi nào được ghi (các nhóm FAIL xem chi tiết ở tab Error Details).</div>';
      body.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => { const f = +b.dataset.goto; if (A.S && typeof A.S.setFrame === 'function') A.S.setFrame(f); else $('qaNote').textContent = 'Timeline chưa expose setFrame — frame lỗi: ' + f + ' (xem bằng timeline tay).'; });
    } else if (name === 'Error Details') {
      body.innerHTML = last.groups.map(g => '<h4>' + esc(g.name) + ' — ' + g.status + '</h4><table><tr><th>Check</th><th>KQ</th><th>Giá trị</th><th>Ghi chú</th></tr>' + g.checks.map(ch => '<tr><td>' + esc(ch.name) + '</td><td class="' + (ch.status === 'FAIL' ? 'bad' : ch.status === 'PASS' ? 'ok' : 'warn') + '">' + ch.status + '</td><td>' + esc(ch.value) + '</td><td>' + esc(ch.detail) + '</td></tr>').join('') + '</table>').join('');
    } else if (name === 'Auto Repair') {
      body.innerHTML = '<p>Thuật toán sửa (đã có trong dự án — QA chỉ gọi, không viết lại):</p>' +
        Object.keys(Q.REPAIR_MAP).map(k => '<p>· <b>' + k + '</b> → ' + esc(Q.REPAIR_MAP[k].fn) + ' <span class="note">(' + esc(Q.REPAIR_MAP[k].note) + ')</span></p>').join('') +
        '<div class="row"><button class="btn sec qabtn" id="qaRepair">Sửa clip (bản sao + Undo)</button><button class="btn sec qabtn" id="qaUndo">Hoàn tác (Undo)</button></div><div id="qaRepInfo">' + (lastRepair ? 'Đã sửa: ' + esc(lastRepair.steps.join('+')) + ' · trượt ' + (lastRepair.before.slide ? lastRepair.before.slide.worstMaxRunMm : '?') + ' → ' + (lastRepair.after.slide ? lastRepair.after.slide.worstMaxRunMm : '?') + ' mm · Undo trả gốc: ' + lastRepair.undoRestoresOriginal : 'Chưa sửa.') + '</div>' +
        '<p class="note">Bắt buộc: pushUndo TRƯỚC khi sửa — clip gốc không bị ghi đè; sửa xong chạy lại QA (Retest) để đối chiếu trước/sau.</p>';
      $('qaRepair').onclick = () => { const { sc, anim } = openClip(); if (!sc || !anim) { $('qaNote').textContent = 'Chưa có clip đang mở.'; return; } lastRepair = Q.applyRepair(sc, anim, ['dejitter', 'smooth', 'footSlide', 'floor']); if (lastRepair.ok && A.S && typeof A.S.setAnim === 'function') A.S.setAnim(lastRepair.anim); $('qaRepInfo').textContent = 'Đã sửa: ' + lastRepair.steps.join('+') + ' · trượt ' + (lastRepair.before.slide ? lastRepair.before.slide.worstMaxRunMm : '?') + ' → ' + (lastRepair.after.slide ? lastRepair.after.slide.worstMaxRunMm : '?') + ' mm · history ' + lastRepair.history.length + ' mục'; };
      $('qaUndo').onclick = () => { const MX = A.MOCAPX; if (!MX || !MX.popUndo) { $('qaNote').textContent = 'MOCAPX.popUndo chưa nạp.'; return; } const u = MX.popUndo(); $('qaNote').textContent = u.ok ? 'Đã hoàn tác: ' + u.label : 'Không còn gì để hoàn tác.'; };
    } else if (name === 'Before/After') {
      if (!lastRepair) { body.innerHTML = '<div class="note">Chưa sửa — chạy "Auto Repair" trước để có số trước/sau.</div>'; return; }
      const b = lastRepair.before, a = lastRepair.after;
      body.innerHTML = '<table><tr><th>Chỉ số</th><th>Trước sửa</th><th>Sau sửa</th></tr>' +
        '<tr><td>Trượt chân max (mm)</td><td>' + (b.slide ? b.slide.worstMaxRunMm : '—') + '</td><td>' + (a.slide ? a.slide.worstMaxRunMm : '—') + '</td></tr>' +
        '<tr><td>Jitter (độ/frame)</td><td>' + (b.jitter ? b.jitter.meanDegPerFrame : '—') + '</td><td>' + (a.jitter ? a.jitter.meanDegPerFrame : '—') + '</td></tr>' +
        '<tr><td>Lún sàn L/R (mm)</td><td>' + (b.floor ? (b.floor.L ? b.floor.L.penMm : '?') + '/' + (b.floor.R ? b.floor.R.penMm : '?') : '—') + '</td><td>' + (a.floor ? (a.floor.L ? a.floor.L.penMm : '?') + '/' + (a.floor.R ? a.floor.R.penMm : '?') : '—') + '</td></tr></table>' +
        '<p class="note">So sánh video trước/sau cần quay lại viewport (tab Video Recording) — panel này so sánh bằng số đo thật.</p>';
    } else if (name === 'Video Recording') {
      body.innerHTML = '<div class="row"><button class="btn sec qabtn" id="qaRec">● Quay viewport (WebM)</button><button class="btn sec qabtn" id="qaRecStop">■ Dừng + tải WebM</button></div>' +
        '<p class="note">Trong trình duyệt dùng <b>MediaRecorder (WebM)</b> trên canvas viewport. MP4/MOV cần FFmpeg ghép PNG Sequence offline — <b>không xuất MP4 trực tiếp từ trình duyệt</b>. GIF/JPEG sequence chưa hỗ trợ.</p><div id="qaRecInfo">Chưa quay.</div>';
      $('qaRec').onclick = () => {
        try {
          const cv = document.querySelector('#viewport canvas, canvas');
          if (!cv || !cv.captureStream) { $('qaRecInfo').textContent = 'Chưa hỗ trợ: không tìm được canvas viewport có captureStream.'; return; }
          if (typeof MediaRecorder === 'undefined') { $('qaRecInfo').textContent = 'Chưa hỗ trợ: trình duyệt này không có MediaRecorder.'; return; }
          recChunks = [];
          rec = new MediaRecorder(cv.captureStream(30), { mimeType: 'video/webm' });
          rec.ondataavailable = e => { if (e.data && e.data.size) recChunks.push(e.data); };
          rec.onstop = () => { $('qaRecInfo').textContent = 'Đã dừng. ' + recChunks.length + ' chunk — bấm "Dừng + tải WebM" để tải (nếu đã tải thì xem lại file).'; };
          rec.start(250); $('qaRecInfo').textContent = 'Đang quay WebM (30 fps)...';
        } catch (e) { $('qaRecInfo').textContent = 'Không quay được: ' + e.message; }
      };
      $('qaRecStop').onclick = () => {
        if (rec && rec.state !== 'inactive') { rec.stop(); }
        if (!recChunks.length) { $('qaRecInfo').textContent = 'Chưa có dữ liệu quay.'; return; }
        const blob = new Blob(recChunks, { type: 'video/webm' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'carong-qa-before-after.webm'; a.click();
        $('qaRecInfo').textContent = 'Đã tải WebM (' + (blob.size / 1024).toFixed(0) + ' KB).';
      };
    } else if (name === 'Test History') {
      body.innerHTML = history.length ? '<table><tr><th>#</th><th>Clip</th><th>Thời gian</th><th>PASS/FAIL</th></tr>' + history.map((h, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(h.clip) + '</td><td>' + esc(h.at) + '</td><td>' + h.pass + '/' + h.fail + '</td></tr>').join('') + '</table>' : '<div class="note">Chưa có lịch sử (lưu trong phiên này; xuất JSON để giữ lại).</div>';
    } else if (name === 'Export Reports') {
      body.innerHTML = '<div class="row"><button class="btn sec qabtn" id="qaDlJson">Tải JSON</button><button class="btn sec qabtn" id="qaDlCsv">Tải CSV</button></div><p class="note">Báo cáo: JSON (đầy đủ) / CSV (từng check). HTML/PDF/PNG Contact Sheet/MP4 Review Video chưa hỗ trợ trong panel này.</p>';
      $('qaDlJson').onclick = () => { if (last) download('qa-report-' + (last.clip || 'clip') + '.json', JSON.stringify(last, null, 2)); };
      $('qaDlCsv').onclick = () => {
        if (!last) return;
        const lines = ['group,check,status,value'];
        last.groups.forEach(g => g.checks.forEach(ch => lines.push([g.id, '"' + String(ch.name).replace(/"/g, '""') + '"', ch.status, '"' + String(ch.value).replace(/"/g, '""') + '"'].join(','))));
        download('qa-report-' + (last.clip || 'clip') + '.csv', lines.join('\n'));
      };
    }
  }
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; a.click();
  }
  $('qaRun').onclick = () => {
    const { sc, anim } = openClip();
    if (!sc || !anim) { $('qaNote').textContent = 'Chưa có clip đang mở — import GLB/FBX/BVH rồi chạy lại.'; return; }
    try {
      last = Q.runGroups(sc, anim);
      last.at = new Date().toISOString();
      history.push({ clip: last.clip, at: last.at, pass: last.totals.pass, fail: last.totals.fail });
      $('qaNote').textContent = 'QA xong: ' + last.totals.pass + ' PASS / ' + last.totals.fail + ' FAIL · ' + last.totals.warn + ' WARN · ' + last.totals.skip + ' SKIP.';
      renderSub('Overview');
    } catch (e) { $('qaNote').textContent = 'QA lỗi: ' + e.message; }
  };
  $('qaExport').onclick = () => { if (last) download('qa-report-' + (last.clip || 'clip') + '.json', JSON.stringify(last, null, 2)); };
})();
