"use strict";
/* 126_ui_qadebug.js — panel Frame-by-Frame Debugger (QA Phase 12) · Đội 13, CaRông.
   Tab + pane (mẫu 122_ui_perf.js), không sửa shell. Mọi nút gọi toán thật của
   125_qadebug.js trên clip thật (S.anim) + danh sách lỗi thật.

   MÓC VÀO TIMELINE ĐỘI 7 (không viết timeline mới):
   · Nhảy frame = đặt S.frame (player chung của trang, 12_ui.js) rồi VIEW.draw()
     + cập nhật #scrub nếu có. Không tạo player riêng.
   · Replay đoạn lỗi = TIMELINE.setLoopRange(anim, start, end) + S.playing = true
     (cơ chế loop-range đã có — ANIMEDIT-REPORT.md §8.3); nút Dừng phát lại
     xoá loop range (clearLoopRange) + S.playing = false.
   · Error markers: vạch lỗi vẽ trên canvas strip trong panel này (không ghi đè
     markers của clip trong Timeline).
   · Highlight khớp lỗi: QACAP.skeletonLines(..., {badJoints}) tô đỏ khớp lỗi
     qua VIEW.overlay.lines (như ghost của Đội 7).

   NGUỒN LỖI (theo thứ tự ưu tiên): window.BVHAPP.QAERRORS (Phase 11/13 đặt vào)
   → nút "Nạp lỗi mẫu" (danh sách mẫu DEMO, ghi rõ không phải lỗi thật của clip)
   → dán JSON vào ô text. Danh sách rỗng → mọi nút nhảy báo rõ "chưa có lỗi".
   Mount cho đội tích hợp: file tự mount khi nạp (sau 125). API:
   window.BVHAPP.QADEBUG_UI = { refresh, loadErrors, jumpToError, nextError,
     prevError, replaySegment, stopReplay, panel, get errors() }. */
(() => {
  const A = window.BVHAPP; if (!A || !A.QADEBUG) return;
  const S = A.S; if (!S) return;
  const D = A.QADEBUG, K = A.QACAP;
  const $ = id => document.getElementById(id);
  if ($('p-qadebug')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const log = A.log || function () { console.log.apply(console, arguments); };
  const status = A.status || function (m) { log(m); };
  const esc = s => A.esc ? A.esc(s) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

  const css = document.createElement('style'); css.textContent = `
#p-qadebug .row{flex-wrap:wrap}
#p-qadebug .qdbtn{min-height:40px}
#p-qadebug select,#p-qadebug input[type=number],#p-qadebug input[type=text]{max-width:150px}
#p-qadebug .qdgrid{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font:12px var(--mono)}
#p-qadebug .qdgrid b{text-align:right}
#p-qadebug table{border-collapse:collapse;width:100%;font:12px var(--mono)}
#p-qadebug td,#p-qadebug th{border:1px solid var(--line,#2a3140);padding:3px 6px;text-align:left}
#p-qadebug tr.err{cursor:pointer}
#p-qadebug tr.err:hover{background:#1d2536}
#p-qadebug tr.cur{background:#233148}
#p-qadebug .bad{color:#ff7a7a;font-weight:700}
#p-qadebug canvas{display:block;background:#0d1117;border:1px solid var(--line,#2a3140);border-radius:6px;max-width:100%}
#p-qadebug textarea{width:100%;min-height:56px;font:11px var(--mono)}
@media (max-width:480px){ #p-qadebug{padding:6px} }`;
  document.head.appendChild(css);

  const btn = document.createElement('button');
  btn.dataset.t = 'qadebug'; btn.textContent = 'QA Debug';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-qadebug';
  pane.innerHTML = `
  <h3>🔍 Frame Debugger — QA Phase 12 (Đội 13)</h3>
  <div class="note">Nhảy đúng frame lỗi, so sánh frame kề / pose / quỹ đạo / physics, phát lại đoạn lỗi. Dùng player + loop-range của Timeline (Đội 7), không viết timeline mới. Lỗi lấy từ <code>BVHAPP.QAERRORS</code> (Phase 11/13) hoặc dán JSON — danh sách mẫu bên dưới chỉ là DEMO, không phải lỗi thật của clip.</div>
  <div class="qdgrid" id="qaDbgInfo"><span>Clip</span><b>—</b><span>Frame</span><b>—</b><span>Lỗi</span><b>—</b></div>
  <div class="row">
    <button class="btn sec qdbtn" id="qaDbgLoadSample">Nạp lỗi mẫu (DEMO)</button>
    <button class="btn sec qdbtn" id="qaDbgLoadQA">Nạp từ BVHAPP.QAERRORS</button>
    <button class="btn sec qdbtn" id="qaDbgPaste">Dán JSON lỗi ↓</button>
    <button class="btn sec qdbtn" id="qaDbgClearErr">Xoá danh sách</button>
  </div>
  <textarea id="qaDbgJson" placeholder='[{"frame":42,"type":"FOOT_SLIDING","test":"foot","joint":"mixamorig:LeftFoot","value":0.032,"unit":"m","severity":"fail"}]'></textarea>
  <div class="row">
    <label>Frame <input type="number" id="qaDbgFrame" value="0" min="0" style="width:70px"></label>
    <button class="btn qdbtn" id="qaDbgJump">⏭ Nhảy tới lỗi gần nhất</button>
    <button class="btn sec qdbtn" id="qaDbgPrev">◀ Lỗi trước</button>
    <button class="btn sec qdbtn" id="qaDbgNext">Lỗi sau ▶</button>
    <button class="btn sec qdbtn" id="qaDbgM1">−1f</button>
    <button class="btn sec qdbtn" id="qaDbgP1">+1f</button>
    <button class="btn sec qdbtn" id="qaDbgM10">−10f</button>
    <button class="btn sec qdbtn" id="qaDbgP10">+10f</button>
  </div>
  <div class="row">
    <label>Pad phát lại <input type="number" id="qaDbgPad" value="10" min="0" style="width:60px"> frame</label>
    <button class="btn sec qdbtn" id="qaDbgReplay">▶ Phát lại đoạn lỗi</button>
    <button class="btn sec qdbtn" id="qaDbgStopReplay">⏹ Dừng phát lại</button>
    <button class="btn sec qdbtn" id="qaDbgHi">🔴 Tô đỏ khớp lỗi</button>
    <button class="btn sec qdbtn" id="qaDbgHiClear">Xoá tô đỏ</button>
  </div>
  <div class="note">Vạch lỗi trên timeline (đỏ = fail, vàng = warn):</div>
  <canvas id="qaDbgStrip" width="640" height="28"></canvas>
  <div class="note" id="qaDbgStatus">Chưa có danh sách lỗi. Nạp từ QAERRORS, dán JSON, hoặc dùng lỗi mẫu DEMO để thử giao diện.</div>
  <div id="qaDbgErrTable"></div>
  <h4>So sánh</h4>
  <div class="row">
    <label>Frame A <input type="number" id="qaDbgA" value="41" min="0" style="width:70px"></label>
    <label>Frame B <input type="number" id="qaDbgB" value="42" min="0" style="width:70px"></label>
    <label>Khớp <select id="qaDbgJoint"></select></label>
    <button class="btn sec qdbtn" id="qaDbgCmpN">Frame kề (f−1/f/f+1)</button>
    <button class="btn sec qdbtn" id="qaDbgCmpPose">Pose A↔B</button>
    <button class="btn sec qdbtn" id="qaDbgCmpBone">Bone Transform</button>
    <button class="btn sec qdbtn" id="qaDbgCmpTraj">Trajectory</button>
    <button class="btn sec qdbtn" id="qaDbgCmpPhys">Physics</button>
  </div>
  <div id="qaDbgCmpOut" class="note">Chưa so sánh.</div>`;
  tabs.parentNode.appendChild(pane);

  let errList = D.newErrorList([]);
  let errSource = 'none'; // 'none' | 'qaerrors' | 'paste' | 'sample-DEMO'
  let replaying = false;

  function needAnim() {
    const sc = S.target;
    if (!sc) { status('Chưa có rig'); return null; }
    if (!S.anim) { status('Chưa có clip'); return null; }
    return sc;
  }
  function curFrame() { return S.anim ? Math.max(0, Math.min(S.anim.n - 1, Math.round(S.frame))) : 0; }
  function seekFrame(f) {
    if (!S.anim) { status('Chưa có clip'); return; }
    S.playing = false;
    S.frame = Math.max(0, Math.min(S.anim.n - 1, Math.round(f)));
    const scrub = $('scrub'); if (scrub) scrub.value = S.frame;
    if (A.VIEW && typeof A.VIEW.draw === 'function') A.VIEW.draw();
    refreshInfo(); drawStrip();
    const tl = A.TIMELINE_UI; if (tl && typeof tl.refresh === 'function') { try { tl.refresh(); } catch (e) { /* kệ */ } }
  }
  function setStatus(m) { const el = $('qaDbgStatus'); if (el) el.textContent = m; status(m); }

  function refreshInfo() {
    const g = $('qaDbgInfo'); if (!g) return;
    const sc = S.target, anim = S.anim;
    const row = (k, v) => '<span>' + k + '</span><b>' + v + '</b>';
    g.innerHTML = row('Clip', anim ? esc(anim.name) + ' · ' + anim.n + 'f @' + anim.fps + 'fps' : '—')
      + row('Frame', anim ? curFrame() + ' / ' + (anim.n - 1) : '—')
      + row('Lỗi', errList.count + ' lỗi · ' + errList.frames.length + ' frame lỗi (' + errSource + ')')
      + row('Đang phát lại', replaying ? 'CÓ' : 'không');
    const sel = $('qaDbgJoint');
    if (sc && sel && sel.options.length === 0) {
      sc.joints.forEach(j => {
        const o = document.createElement('option');
        o.value = j; o.textContent = sc.nodes[j].name; sel.appendChild(o);
      });
      const R = (A.SK || window.SK) ? (A.SK || window.SK).roles(sc) : {};
      if (R.hand_L != null) sel.value = R.hand_L;
    }
  }
  function renderErrTable() {
    const t = $('qaDbgErrTable'); if (!t) return;
    if (!errList.count) { t.innerHTML = '<div class="note">Không có lỗi nào trong danh sách.</div>'; return; }
    const det = D.failedTestDetails(errList);
    t.innerHTML = '<div class="note">Chi tiết lỗi theo nhóm (Failed Test Details):</div><table><tr><th>Test / Type</th><th>Số lỗi</th><th>Frames</th><th>Tệ nhất</th></tr>'
      + det.map(g => '<tr><td>' + esc(g.test) + ' / ' + esc(g.type) + '</td><td class="' + (g.severity === 'fail' ? 'bad' : '') + '">' + g.count + '</td><td>' + g.frames.join(', ') + '</td><td>' + (g.worstValue != null ? g.worstValue + ' ' + (g.worstUnit || '') + ' @f' + g.worstFrame : '—') + '</td></tr>').join('') + '</table>'
      + '<div class="note">Bấm 1 dòng để nhảy tới frame lỗi:</div><table><tr><th>Frame</th><th>Type</th><th>Khớp</th><th>Giá trị</th><th>Mức</th></tr>'
      + errList.errors.map(e => '<tr class="err' + (e.frame === curFrame() ? ' cur' : '') + '" data-f="' + e.frame + '"><td>' + e.frame + '</td><td>' + esc(e.type) + '</td><td>' + esc(e.joint || '—') + '</td><td>' + (e.value != null ? e.value + ' ' + (e.unit || '') : '—') + '</td><td class="' + (e.severity === 'fail' ? 'bad' : '') + '">' + e.severity + '</td></tr>').join('') + '</table>';
    t.querySelectorAll('tr.err').forEach(tr => {
      tr.onclick = () => { seekFrame(+tr.dataset.f); setStatus('Đã nhảy tới frame lỗi ' + tr.dataset.f + '.'); };
    });
  }
  function drawStrip() {
    const cv = $('qaDbgStrip'); if (!cv) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, W, H);
    const n = S.anim ? S.anim.n : 0;
    if (!n) return;
    const x = f => Math.round(f / (n - 1) * (W - 4)) + 2;
    ctx.fillStyle = '#2a3140'; ctx.fillRect(0, H - 6, W, 2);
    D.errorMarkers(errList, n).forEach(mk => {
      ctx.fillStyle = mk.worst === 'fail' ? '#ff5a5a' : '#e8c33a';
      ctx.fillRect(x(mk.frame) - 1, 2, 3, H - 10);
    });
    // playhead
    ctx.fillStyle = '#4a90e2'; ctx.fillRect(x(curFrame()) - 1, 0, 2, H);
  }
  function loadErrors(errors, source) {
    errList = D.newErrorList(errors);
    errSource = source || 'paste';
    renderErrTable(); refreshInfo(); drawStrip();
    setStatus(errList.count
      ? 'Đã nạp ' + errList.count + ' lỗi trên ' + errList.frames.length + ' frame (' + errSource + '). Frame lỗi: ' + errList.frames.join(', ')
      : 'Danh sách lỗi rỗng (' + errSource + ') — chưa có lỗi nào để debug.');
    log('QADEBUG loadErrors(' + errSource + '): ' + errList.count + ' lỗi');
  }
  function jumpResult(r, label) {
    if (!r.ok) { setStatus(label + ': ' + r.reason); return; }
    seekFrame(r.frame);
    const e = r.error;
    setStatus(label + ': frame ' + r.frame + (e ? ' — ' + e.type + ' (' + e.test + ')' + (e.joint ? ' @ ' + e.joint : '') + (e.value != null ? ' = ' + e.value + ' ' + (e.unit || '') : '') : '') + (r.wrapped ? ' (đã vòng lại đầu)' : ''));
  }
  function compareOut(html) { const el = $('qaDbgCmpOut'); if (el) el.innerHTML = html; }
  function fmtTable(rows) {
    return '<table><tr><th>Chỉ số</th><th>Giá trị</th></tr>' + rows.map(r => '<tr><td>' + esc(r[0]) + '</td><td>' + esc(String(r[1])) + '</td></tr>').join('') + '</table>';
  }

  $('qaDbgLoadSample').onclick = () => {
    loadErrors([
      { frame: 17, type: 'JOINT_LIMIT', test: 'joint', joint: 'mixamorig:LeftArm', value: 142, unit: 'deg', severity: 'fail', detail: 'DEMO — không phải lỗi thật của clip' },
      { frame: 42, type: 'FOOT_SLIDING', test: 'foot', joint: 'mixamorig:LeftFoot', value: 0.032, unit: 'm', severity: 'fail', detail: 'DEMO' },
      { frame: 42, type: 'FOOT_SLIDING', test: 'foot', joint: 'mixamorig:RightFoot', value: 0.021, unit: 'm', severity: 'warn', detail: 'DEMO' },
      { frame: 55, type: 'GROUND_PENETRATION', test: 'physics', joint: 'mixamorig:LeftFoot', value: -0.018, unit: 'm', severity: 'fail', detail: 'DEMO' },
    ], 'sample-DEMO');
  };
  $('qaDbgLoadQA').onclick = () => {
    const src = A.QAERRORS;
    if (!src) { setStatus('BVHAPP.QAERRORS chưa có — Phase 11/13 chưa đặt lỗi vào. Dùng "Nạp lỗi mẫu (DEMO)" hoặc dán JSON.'); return; }
    loadErrors(Array.isArray(src) ? src : (src.errors || []), 'qaerrors');
  };
  $('qaDbgPaste').onclick = () => {
    try {
      const arr = JSON.parse($('qaDbgJson').value || '[]');
      loadErrors(arr, 'paste');
    } catch (e) { setStatus('JSON lỗi dán không hợp lệ: ' + e.message); }
  };
  $('qaDbgClearErr').onclick = () => loadErrors([], 'none');

  $('qaDbgJump').onclick = () => jumpResult(D.jumpTo(errList, +$('qaDbgFrame').value || curFrame()), 'Nhảy tới lỗi gần nhất');
  $('qaDbgPrev').onclick = () => jumpResult(D.prevError(errList, curFrame(), false), 'Lỗi trước');
  $('qaDbgNext').onclick = () => jumpResult(D.nextError(errList, curFrame(), false), 'Lỗi sau');
  $('qaDbgM1').onclick = () => { seekFrame(D.stepFrame(S.anim, curFrame(), -1)); };
  $('qaDbgP1').onclick = () => { seekFrame(D.stepFrame(S.anim, curFrame(), 1)); };
  $('qaDbgM10').onclick = () => { seekFrame(D.stepFrame(S.anim, curFrame(), -10)); };
  $('qaDbgP10').onclick = () => { seekFrame(D.stepFrame(S.anim, curFrame(), 10)); };

  $('qaDbgReplay').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const pad = +$('qaDbgPad').value || 10;
    const seg = D.replaySegment(errList, S.anim, curFrame(), pad);
    if (!seg.errorFound) { setStatus('Không có lỗi nào gần frame ' + curFrame() + ' — phát lại từ frame hiện tại [' + seg.start + ', ' + seg.end + '].'); }
    D.loopRangeForSegment(S.anim, seg.start, seg.end);
    S.frame = seg.start; S.playing = true;
    replaying = true;
    refreshInfo();
    setStatus('Đang phát lại đoạn lỗi [' + seg.start + '–' + seg.end + '] quanh frame ' + seg.center + ' (loop). Bấm "Dừng phát lại" để thoát.');
    log('QADEBUG replay [' + seg.start + ',' + seg.end + ']');
  };
  $('qaDbgStopReplay').onclick = () => {
    if (S.anim) D.clearLoopRange(S.anim);
    S.playing = false; replaying = false;
    refreshInfo();
    setStatus('Đã dừng phát lại, xoá loop range.');
  };
  $('qaDbgHi').onclick = () => {
    const sc = needAnim(); if (!sc || !K) return;
    const hl = D.highlightJoints(errList, curFrame(), sc);
    if (!hl.joints.length) { setStatus('Frame ' + curFrame() + ' không có lỗi gắn khớp nào — không có gì để tô đỏ.'); return; }
    if (A.VIEW && A.VIEW.overlay) {
      A.VIEW.overlay.lines = K.skeletonLines(sc, S.anim, curFrame(), { badJoints: hl.indices });
      A.VIEW.draw();
      setStatus('Đã tô đỏ ' + hl.joints.length + ' khớp lỗi ở frame ' + curFrame() + ': ' + hl.joints.join(', '));
    } else setStatus('VIEW.overlay chưa có — không tô đỏ được.');
  };
  $('qaDbgHiClear').onclick = () => {
    if (A.VIEW && A.VIEW.overlay) { A.VIEW.overlay.lines = []; A.VIEW.draw(); setStatus('Đã xoá tô đỏ.'); }
  };

  $('qaDbgCmpN').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    try {
      const r = D.compareNeighbors(sc, S.anim, curFrame());
      compareOut('<b>Frame kề của f' + r.frame + ':</b>' + r.pairs.map(p =>
        fmtTable([['Cặp', 'f' + p.a + ' ↔ f' + p.b], ['Lệch lớn nhất', p.maxMm + ' mm @ ' + p.worstJoint], ['Lệch trung bình', p.meanMm + ' mm'], ['RMS', p.rmsMm + ' mm']])
      ).join(''));
    } catch (e) { compareOut('Lỗi so sánh: ' + esc(e.message)); }
  };
  $('qaDbgCmpPose').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    try {
      const r = D.comparePoses(sc, S.anim, +$('qaDbgA').value, +$('qaDbgB').value);
      compareOut('<b>Compare Pose f' + r.frameA + ' ↔ f' + r.frameB + ':</b>' + fmtTable([
        ['Lệch lớn nhất', r.maxMm + ' mm @ ' + r.worstJoint], ['Lệch trung bình', r.meanMm + ' mm'], ['RMS', r.rmsMm + ' mm'],
        ['Top 3 khớp lệch', r.perJoint.slice().sort((a, b) => b.deltaMm - a.deltaMm).slice(0, 3).map(p => p.name + ' ' + p.deltaMm + ' mm').join(' · ')],
      ]));
    } catch (e) { compareOut('Lỗi so sánh: ' + esc(e.message)); }
  };
  $('qaDbgCmpBone').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    try {
      const r = D.compareBoneTransforms(sc, S.anim, +$('qaDbgA').value, +$('qaDbgB').value, +$('qaDbgJoint').value);
      compareOut('<b>Compare Bone Transform — ' + esc(r.name) + ' f' + r.frameA + ' ↔ f' + r.frameB + ':</b>' + fmtTable([
        ['Lệch vị trí', r.posDeltaMm + ' mm'], ['Lệch xoay cục bộ', r.rotDeltaDeg + '°'],
        ['Vị trí A', '[' + r.localPosA.join(', ') + ']'], ['Vị trí B', '[' + r.localPosB.join(', ') + ']'],
      ]));
    } catch (e) { compareOut('Lỗi so sánh: ' + esc(e.message)); }
  };
  $('qaDbgCmpTraj').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    try {
      const r = D.compareTrajectory(sc, S.anim, +$('qaDbgA').value, +$('qaDbgB').value, 'hips', 5);
      compareOut('<b>Compare Trajectory (hông, ±5f, căn điểm đầu):</b>' + fmtTable([
        ['Lệch lớn nhất', r.maxMm + ' mm'], ['Lệch trung bình', r.meanMm + ' mm'], ['RMS', r.rmsMm + ' mm'], ['Số điểm', r.points],
      ]));
    } catch (e) { compareOut('Lỗi so sánh: ' + esc(e.message)); }
  };
  $('qaDbgCmpPhys').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    try {
      const r = D.comparePhysics(sc, S.anim, +$('qaDbgA').value, +$('qaDbgB').value);
      compareOut('<b>Compare Physics f' + r.frameA + ' ↔ f' + r.frameB + ':</b>' + fmtTable([
        ['COM A', r.A.com ? '[' + r.A.com.join(', ') + ']' : '— (POSEX.com chưa nạp)'],
        ['COM B', r.B.com ? '[' + r.B.com.join(', ') + ']' : '—'],
        ['Δ COM', r.comDeltaMm != null ? r.comDeltaMm + ' mm' : '—'],
        ['Δ cao độ hông', r.hipsYDeltaMm != null ? r.hipsYDeltaMm + ' mm' : '—'],
        ['Δ cao độ chân trái', r.footLYDeltaMm != null ? r.footLYDeltaMm + ' mm' : '—'],
        ['Δ cao độ chân phải', r.footRYDeltaMm != null ? r.footRYDeltaMm + ' mm' : '—'],
        ['Tốc độ hông A / B', r.A.hipsVelMs + ' / ' + r.B.hipsVelMs + ' m/s'],
      ]));
    } catch (e) { compareOut('Lỗi so sánh: ' + esc(e.message)); }
  };

  if (S.hooks) S.hooks.push(() => { refreshInfo(); drawStrip(); });
  refreshInfo(); renderErrTable(); drawStrip();

  window.BVHAPP.QADEBUG_UI = {
    refresh: refreshInfo, loadErrors,
    jumpToError: f => jumpResult(D.jumpTo(errList, f), 'Nhảy tới lỗi'),
    nextError: () => jumpResult(D.nextError(errList, curFrame(), false), 'Lỗi sau'),
    prevError: () => jumpResult(D.prevError(errList, curFrame(), false), 'Lỗi trước'),
    replaySegment: () => $('qaDbgReplay').click(),
    stopReplay: () => $('qaDbgStopReplay').click(),
    get errors() { return errList; }, panel: pane,
  };
})();
