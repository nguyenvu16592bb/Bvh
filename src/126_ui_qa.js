"use strict";
/* 126_ui_qa.js — giao diện tab "🧪 QA & Repair (Phase 10–17)" (Đội 8, v1)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 108/110).
   10 sub-tab dashboard: Overview · Frame Capture · Python Tests · Failed Frames ·
   Error Details · Auto Repair · Before/After · Video Recording · Test History · Export.
   Mọi tính toán qua QAX (125) → VIDMOCAPX (123) / MOCAPX (107) / EXPORTX (109).
   Sửa luôn trên bản sao + Undo; số test là kết quả chạy thật. */
(() => {
  const A = window.BVHAPP; if (!A || !A.QAX) return;
  const Q = A.QAX, X = A.MOCAPX, S = A.S, $ = id => document.getElementById(id);
  if ($('p-qax')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const btn = document.createElement('button');
  btn.dataset.t = 'qax'; btn.textContent = '🧪 QA & Repair';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-qax';
  pane.innerHTML = `
  <h3>🧪 ANIMATION QA &amp; REVIEW STUDIO (Phase 10–17)</h3>
  <div class="note">Chạy test thật (mirror JS 15 nhóm → nhóm RigClaude 730 luật; Python thật qua Pyodide/CPython — xem tab Video Mocap §22.14). Sửa luôn trên <b>bản sao</b> + lịch sử + Undo — không ghi đè animation gốc. Số 126/8/134 trong link share chỉ là minh họa giao diện, không phải kết quả thật.</div>
  <div class="btns" id="qaSubTabs">
    <button class="btn sec" data-sub="overview">Overview</button>
    <button class="btn sec" data-sub="capture">Frame Capture</button>
    <button class="btn sec" data-sub="tests">Python Tests</button>
    <button class="btn sec" data-sub="failed">Failed Frames</button>
    <button class="btn sec" data-sub="details">Error Details</button>
    <button class="btn sec" data-sub="repair">Auto Repair</button>
    <button class="btn sec" data-sub="beforeafter">Before/After</button>
    <button class="btn sec" data-sub="video">Video Recording</button>
    <button class="btn sec" data-sub="history">Test History</button>
    <button class="btn sec" data-sub="export">Export Reports</button>
  </div>
  <div class="row"><button class="btn" id="qaRun">▶ Chạy QA trên clip đang phát</button><span class="mono" id="qaRunInfo"></span></div>
  <div id="qaSub-overview" class="qa-sub"></div>
  <div id="qaSub-capture" class="qa-sub" style="display:none"></div>
  <div id="qaSub-tests" class="qa-sub" style="display:none"></div>
  <div id="qaSub-failed" class="qa-sub" style="display:none"></div>
  <div id="qaSub-details" class="qa-sub" style="display:none"></div>
  <div id="qaSub-repair" class="qa-sub" style="display:none"></div>
  <div id="qaSub-beforeafter" class="qa-sub" style="display:none"></div>
  <div id="qaSub-video" class="qa-sub" style="display:none"></div>
  <div id="qaSub-history" class="qa-sub" style="display:none"></div>
  <div id="qaSub-export" class="qa-sub" style="display:none"></div>`;
  tabs.parentNode.insertBefore(pane, tabs.nextSibling);

  const esc = A.esc || (s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;'));
  const out = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
  let last = null; // {sc, anim, checks, summary, dash}
  let lastRepaired = null;
  const historyRuns = [];
  let recorder = null, recChunks = [];

  const showSub = name => {
    document.querySelectorAll('#p-qax .qa-sub').forEach(d => { d.style.display = 'none'; });
    const el = $('qaSub-' + name); if (el) el.style.display = '';
  };
  $('qaSubTabs').addEventListener('click', e => {
    const b = e.target.closest('button[data-sub]'); if (!b) return;
    showSub(b.dataset.sub);
    if (b.dataset.sub === 'capture') renderCapture();
    if (b.dataset.sub === 'failed') renderFailed();
    if (b.dataset.sub === 'details') renderDetails();
    if (b.dataset.sub === 'repair') renderRepair();
    if (b.dataset.sub === 'beforeafter') renderBeforeAfter();
    if (b.dataset.sub === 'video') renderVideo();
    if (b.dataset.sub === 'history') renderHistory();
    if (b.dataset.sub === 'export') renderExport();
  });

  const curClip = () => (S.anim && S.anim.n > 1) ? S.anim : (S.clips && S.clips[0]) || null;
  const curScene = () => S.target || null;

  $('qaRun').onclick = () => {
    const a = curClip(), sc = curScene();
    if (!a || !sc) { $('qaRunInfo').textContent = 'Cần clip + nhân vật đang phát.'; return; }
    try {
      const r = Q.runQATests(sc, a, {});
      last = { sc, anim: a, checks: r.checks, summary: r.summary, dash: Q.dashboard(r.checks, []) };
      lastRepaired = null;
      historyRuns.unshift({ ts: new Date().toISOString(), clip: a.name || '', summary: r.summary });
      $('qaRunInfo').textContent = r.summary.pass + ' PASS / ' + r.summary.fail + ' FAIL / ' + r.summary.warn + ' WARN · ' + r.checks.length + ' check';
      renderOverview(); renderTests(); showSub('overview');
    } catch (e) { $('qaRunInfo').textContent = 'Lỗi: ' + e.message; }
  };

  function renderOverview() {
    if (!last) { out('qaSub-overview', 'Bấm “Chạy QA trên clip đang phát”.'); return; }
    const d = last.dash;
    out('qaSub-overview', '<b>' + d.pass + ' PASS / ' + d.fail + ' FAIL / ' + d.warn + ' WARN / ' + d.na + ' CHƯA CÓ</b> (' + d.total + ' check)<br>' +
      Object.entries(d.byGroup).map(([g, v]) => '· ' + esc(g) + ': ' + v.pass + '✓ ' + v.fail + '✗ ' + v.warn + '⚠ ' + v.na + '⏳').join('<br>') +
      '<br>Lỗi theo lớp: A Skeleton ' + d.byClass.A + ' · B Animation ' + d.byClass.B + ' · C Character ' + d.byClass.C + ' · D Physics ' + d.byClass.D +
      '<br>Frame lỗi: ' + d.failedFrames.length + ' frame · Lịch sử sửa: ' + d.historyDepth + ' mục');
  }
  function renderTests() {
    if (!last) { out('qaSub-tests', 'Chưa chạy QA.'); return; }
    out('qaSub-tests', '<b>Mirror JS của Python Test Engine (15 nhóm → RigClaude). Python thật: rigclaude_test.py qua Pyodide/CPython.</b><br>' +
      last.checks.map(c => (c.status === 'PASS' ? '✅' : c.status === 'FAIL' ? '❌' : c.status === 'WARN' ? '⚠' : '⏳') +
        ' [' + esc(c.group) + '] ' + esc(c.id) + ' ' + esc(c.name) + ' — ' + esc(c.value) +
        (c.frames && c.frames.length ? ' <span class="mono">@f' + c.frames.join(',') + '</span>' : '')).join('<br>'));
  }
  function renderFailed() {
    if (!last) { out('qaSub-failed', 'Chưa chạy QA.'); return; }
    const ef = last.dash.failedFrames;
    if (!ef.length) { out('qaSub-failed', 'Không có frame lỗi.'); return; }
    out('qaSub-failed', ef.map(f => '<button class="btn sec qa-jump" data-frame="' + f.frame + '">▶ Frame ' + f.frame + '</button> ' + esc(f.errors.join(', '))).join('<br>'));
    document.querySelectorAll('#qaSub-failed .qa-jump').forEach(b => b.onclick = () => {
      const f = +b.dataset.frame;
      S.frame = f; const sc2 = $('scrub'); if (sc2) sc2.value = f;
      $('qaRunInfo').textContent = 'Đã nhảy tới frame ' + f + ' (xem viewport).';
    });
  }
  function renderDetails() {
    if (!last) { out('qaSub-details', 'Chưa chạy QA.'); return; }
    const bad = last.checks.filter(c => c.status === 'FAIL' || c.status === 'WARN');
    if (!bad.length) { out('qaSub-details', 'Không có lỗi/cảnh báo.'); return; }
    out('qaSub-details', bad.map(c => '<b>[' + esc(c.group) + '] ' + esc(c.id) + ' ' + esc(c.name) + '</b> (' + c.status + ', lớp ' + c.cls + ')<br>Giá trị: ' + esc(c.value) + '<br>Chi tiết: ' + esc(c.detail || '') + '<br>Frame: ' + (c.frames || []).join(', ') + '<hr>').join(''));
  }
  function renderRepair() {
    if (!last) { out('qaSub-repair', 'Chưa chạy QA.'); return; }
    const fails = last.checks.filter(c => c.status === 'FAIL');
    out('qaSub-repair', '<div class="note">Sửa trên bản sao — animation gốc không bị ghi đè. ' + fails.length + ' lỗi FAIL sẽ được sửa bằng thuật toán tương ứng (trượt chân → footSlideRemove, lún sàn → correctFloorPen, jitter → Savitzky-Golay, loop gãy → fixLoop, balance → root motion smooth).</div>' +
      '<div class="btns"><button class="btn" id="qaDoRepair">🔧 Sửa ' + fails.length + ' lỗi FAIL</button> <button class="btn sec" id="qaUndoRepair">↩ Hoàn tác sửa</button> <button class="btn sec" id="qaApplyRepair">✔ Áp dụng clip đã sửa</button></div><div id="qaRepairOut"></div>' +
      '<div>Lịch sử sửa:<br>' + (Q.listRepairHistory().map(h => '· ' + esc(h.ts) + ' ' + esc(h.clip) + ': ' + h.applied.map(a => a.id + '→' + a.fixer).join('; ')).join('<br>') || 'trống') + '</div>');
    $('qaDoRepair').onclick = () => {
      try {
        const r = Q.repair(last.sc, last.anim, last.checks, {});
        lastRepaired = r.anim;
        out('qaRepairOut', r.applied.map(a => '· ' + esc(a.id) + ' — ' + esc(a.fixer) + ': ' + esc(a.before) + ' → ' + esc(a.after)).join('<br>') + '<br><span class="mono">' + esc(r.note) + '</span>');
        renderOverview();
      } catch (e) { out('qaRepairOut', 'Lỗi sửa: ' + esc(e.message)); }
    };
    $('qaUndoRepair').onclick = () => {
      const u = Q.undoRepair();
      out('qaRepairOut', u.ok ? ('Đã hoàn tác: ' + u.undone.join(', ') + ' · stack còn ' + u.depth) : u.reason);
      if (u.ok) { A.setAnim(u.anim); }
    };
    $('qaApplyRepair').onclick = () => { if (lastRepaired) { A.setAnim(lastRepaired); out('qaRepairOut', 'Đã áp dụng clip đã sửa.'); } };
  }
  function renderBeforeAfter() {
    if (!last) { out('qaSub-beforeafter', 'Chưa chạy QA.'); return; }
    out('qaSub-beforeafter', '<div class="btns"><button class="btn sec" id="qaRetest">🔁 Chạy lại test sau sửa</button></div><div id="qaRetestOut">Chưa retest. Cần sửa ở tab Auto Repair trước, rồi bấm “Chạy lại test”.</div>');
    $('qaRetest').onclick = () => {
      if (!lastRepaired) { out('qaRetestOut', 'Chưa có clip đã sửa — sang tab Auto Repair sửa trước.'); return; }
      const r = Q.retest(last.sc, lastRepaired, last.checks);
      out('qaRetestOut', '<b>FAIL trước: ' + r.before + ' → sau: ' + r.after + '</b><br>Sửa được: ' + (r.fixed.join(', ') || '—') + '<br>Lỗi mới: ' + (r.newFail.join(', ') || '—'));
    };
  }
  function renderCapture() {
    if (!last) { out('qaSub-capture', 'Chạy QA trước (cần clip + nhân vật).'); return; }
    out('qaSub-capture', '<div class="row"><label>Frame</label><input type="number" id="qaCapS" value="0" min="0" style="max-width:70px"><span class="mono">→</span><input type="number" id="qaCapE" value="60" min="0" style="max-width:70px"><label>Bước</label><input type="number" id="qaCapStep" value="10" min="1" style="max-width:60px"><button class="btn sec" id="qaDoCapture">📸 Capture</button></div><div id="qaCapOut"></div><canvas id="qaSheet" style="max-width:100%;border:1px solid #888"></canvas>');
    $('qaDoCapture').onclick = () => {
      const cap = Q.captureFrames(last.sc, last.anim, { start: +$('qaCapS').value, end: +$('qaCapE').value, step: +$('qaCapStep').value });
      out('qaCapOut', cap.ok ? (cap.count + ' frame · COM frame đầu: [' + cap.metas[0].com.join(', ') + ']') : cap.reason);
      if (cap.ok) drawSheet(cap.metas);
    };
  }
  function drawSheet(metas) {
    const cv = $('qaSheet'); if (!cv) return;
    const cols = 4, cellW = 150, cellH = 170, rows = Math.ceil(metas.length / cols);
    cv.width = cols * cellW; cv.height = rows * cellH;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, cv.width, cv.height);
    const bones = [];
    for (const j of last.sc.joints) { const p = last.sc.nodes[j].parent; if (p != null && last.sc.joints.includes(p)) bones.push([p, j]); }
    metas.forEach((meta, i) => {
      const ox = (i % cols) * cellW, oy = Math.floor(i / cols) * cellH;
      ctx.strokeStyle = '#888'; ctx.strokeRect(ox + 2, oy + 2, cellW - 4, cellH - 4);
      ctx.fillStyle = '#fff'; ctx.font = '12px monospace'; ctx.fillText('f' + meta.frame, ox + 6, oy + 16);
      const pts = Object.entries(meta.joints);
      if (!pts.length) return;
      const xs = pts.map(([, p]) => p[0]), ys = pts.map(([, p]) => p[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      const sc2 = Math.min((cellW - 20) / ((maxX - minX) || 1), (cellH - 30) / ((maxY - minY) || 1));
      const px = x => ox + 10 + (x - minX) * sc2, py = y => oy + cellH - 10 - (y - minY) * sc2;
      ctx.strokeStyle = '#4af'; ctx.lineWidth = 2;
      for (const [a, b] of bones) {
        const na = last.sc.nodes[a].name, nb = last.sc.nodes[b].name;
        if (!meta.joints[na] || !meta.joints[nb]) continue;
        ctx.beginPath(); ctx.moveTo(px(meta.joints[na][0]), py(meta.joints[na][1])); ctx.lineTo(px(meta.joints[nb][0]), py(meta.joints[nb][1])); ctx.stroke();
      }
      ctx.fillStyle = '#f44';
      for (const [, p] of pts) { ctx.beginPath(); ctx.arc(px(p[0]), py(p[1]), 2.5, 0, 7); ctx.fill(); }
    });
  }
  function renderVideo() {
    const st = A.VIDMOCAPX ? A.VIDMOCAPX.recorderStatus() : null;
    out('qaSub-video', '<div class="note">WebM (MediaRecorder) + PNG Sequence là thật trong trình duyệt; MP4/MOV/GIF cần FFmpeg offline.</div>' +
      (st ? Object.entries(st).filter(([k]) => k !== 'note').map(([k, v]) => '· ' + k.toUpperCase() + ': ' + v.status + ' — ' + esc(v.via || v.reason || '')).join('<br>') : 'Cần VIDMOCAPX (123).') +
      '<br><div class="btns"><button class="btn sec" id="qaRecStart">⏺ Ghi WebM (5s, viewport canvas)</button> <button class="btn sec" id="qaRecStop" disabled>Dừng + tải về</button></div><div id="qaRecOut"></div>');
    $('qaRecStart').onclick = () => {
      const cv = document.querySelector('canvas');
      if (!cv || !cv.captureStream) { out('qaRecOut', 'Không tìm thấy canvas viewport để ghi (cần trình duyệt + viewport 3D).'); return; }
      try {
        recChunks = [];
        recorder = new MediaRecorder(cv.captureStream(30), { mimeType: 'video/webm' });
        recorder.ondataavailable = e => { if (e.data.size) recChunks.push(e.data); };
        recorder.onstop = () => {
          const blob = new Blob(recChunks, { type: 'video/webm' });
          A.dl(blob, 'qa-review.webm', 'video/webm');
          out('qaRecOut', 'Đã ghi WebM (' + (blob.size / 1024).toFixed(0) + ' KB) — tải về xong.');
        };
        recorder.start();
        $('qaRecStart').disabled = true; $('qaRecStop').disabled = false;
        out('qaRecOut', 'Đang ghi… bấm Dừng để kết thúc (tự dừng sau 30s).');
        setTimeout(() => { if (recorder && recorder.state === 'recording') $('qaRecStop').onclick(); }, 30000);
      } catch (e) { out('qaRecOut', 'Không ghi được: ' + e.message); }
    };
    $('qaRecStop').onclick = () => {
      if (recorder && recorder.state === 'recording') recorder.stop();
      $('qaRecStart').disabled = false; $('qaRecStop').disabled = true;
    };
  }
  function renderHistory() {
    out('qaSub-history', historyRuns.length ? historyRuns.map(h => '· ' + esc(h.ts) + ' ' + esc(h.clip) + ': ' + h.summary.pass + ' PASS / ' + h.summary.fail + ' FAIL / ' + h.summary.warn + ' WARN').join('<br>') : 'Chưa có lần chạy nào.');
  }
  function renderExport() {
    if (!last) { out('qaSub-export', 'Chạy QA trước.'); return; }
    out('qaSub-export', '<div class="btns"><button class="btn" data-fmt="html">⬇ HTML Report</button> <button class="btn" data-fmt="json">⬇ JSON Report</button> <button class="btn" data-fmt="csv">⬇ CSV Report</button> <button class="btn sec" disabled title="Cần jsPDF hoặc in từ trình duyệt">PDF Report — CHƯA CÓ</button> <button class="btn sec" disabled title="Cần FFmpeg offline">MP4 Review Video — CHƯA CÓ</button> <button class="btn sec" id="qaDlSheet">⬇ PNG Contact Sheet</button></div><div id="qaExpOut"></div>');
    document.querySelectorAll('#qaSub-export [data-fmt]').forEach(b => b.onclick = () => {
      try {
        const r = Q.exportReport(last.checks, b.dataset.fmt, { clip: last.anim.name || 'clip' });
        if (!r.ok) { out('qaExpOut', 'Không xuất được: ' + esc(r.reason || r.status)); return; }
        A.dl(r.text, r.file, r.format === 'json' ? 'application/json' : r.format === 'html' ? 'text/html' : 'text/csv');
        out('qaExpOut', 'Đã tải ' + r.file + ' (' + (r.byteLength / 1024).toFixed(1) + ' KB).');
      } catch (e) { out('qaExpOut', 'Lỗi: ' + esc(e.message)); }
    });
    $('qaDlSheet').onclick = () => {
      const cv = $('qaSheet');
      if (!cv) { out('qaExpOut', 'Chưa render contact sheet — sang tab Frame Capture bấm Capture trước.'); return; }
      cv.toBlob(b => { if (b) A.dl(b, 'qa-contact-sheet.png', 'image/png'); out('qaExpOut', 'Đã tải PNG Contact Sheet.'); });
    };
  }
  // nút tự kiểm nhanh trong Overview
  const scBtn = document.createElement('button');
  scBtn.className = 'btn sec'; scBtn.textContent = '🧪 Tự kiểm QAX';
  scBtn.onclick = () => {
    const rows = [];
    const row = (g, n, st, v, d) => { rows.push({ g, n, st, v, d }); return { g, n, st, v, d }; };
    Q.runTests(rows, row);
    out('qaSub-overview', rows.map(r => (r.st === 'PASS' ? '✅' : '❌') + ' ' + esc(r.n) + ' — ' + esc(r.v)).join('<br>'));
    showSub('overview');
  };
  pane.querySelector('.row').appendChild(scBtn);
})();
