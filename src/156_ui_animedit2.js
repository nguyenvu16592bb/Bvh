"use strict";
/* ===================================================================================
   156_ui_animedit2.js — UI cho 155_animedit2.js (Đội 5 · Loop + Unbaking + Layers)
   Panel dưới viewport (layout §17: Bottom), TÁCH KHỎI viewport 3D — chèn ngay sau
   panel Timeline #tlPro (104), fallback append vào body. Tiền tố id: ae2*.
   Mọi tính toán qua ANIMEDIT2 (155) → TIMELINE (103) / POSE (10) / TRAJ (105) /
   BVHEXPORT (24). Không sửa CaRong.html hay loader/build — đội tích hợp gắn
   bằng NEW_MODULES (xem cuối file). Nhãn tiếng Việt. Mọi clip sinh ở đây là
   procedural — ghi rõ, không dùng AI model thật.
   Sửa clip: ưu tiên CORE.commands.clipCommand (A.CORE_APP.commands, audit §6.1);
   nếu Core chưa nạp thì fallback snapshot + A.U.undo như 104_ui_timeline.js.
   Clip gốc KHÔNG BAO GIỜ bị ghi đè trực tiếp: khép vòng / gương / offset / warp /
   nướng layers đều tạo clip mới đưa vào sc.anims (trừ "Áp dụng bản rebuild" ở
   tab Gỡ bake — thay track qua clipCommand, undo được).
   Mount cho đội tích hợp: file tự mount khi nạp (sau 103/104/155).
   API: window.BVHAPP.ANIMEDIT2_UI = { refresh, setTab, panel }.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A ? A.S : null;
  const $ = id => document.getElementById(id);
  if (!A || !S || !A.ANIMEDIT2 || !A.TIMELINE) return;
  const K = A.ANIMEDIT2, TL = A.TIMELINE;
  const log = A.log, status = A.status;
  const esc = s => A.esc ? A.esc(s) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const frameK = () => S.anim ? Math.max(0, Math.min(S.anim.n - 1, Math.round(S.frame))) : 0;
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; if (!S.anim) { status('Chưa có clip — bấm “Tạo clip mới” ở tab Timeline'); return null; } return sc; };
  const num = (id, def) => { const el = $(id); if (!el) return def; const v = parseFloat(el.value); return isFinite(v) ? v : def; };
  const setTxt = (id, t) => { const el = $(id); if (el) el.textContent = t; };
  const setHtml = (id, h) => { const el = $(id); if (el) el.innerHTML = h; };

  /* sửa clip qua Core khi có, fallback snapshot/undo kiểu 104 */
  function coreCmds() { return (A.CORE_APP && A.CORE_APP.commands) || null; }
  function clipEdit(fn, label) {
    const sc = S.target; if (!sc || !S.anim) return status('Chưa có clip');
    try {
      const cmds = coreCmds();
      if (cmds && cmds.clipCommand) {
        const r = cmds.clipCommand(label, S.anim, sc.joints, function (a) { fn(sc, a); });
        if (!r.ok) throw new Error(r.error || 'clipCommand thất bại');
      } else {
        const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
        S.anim._tlVer = (S.anim._tlVer || 0) + 1;
        if (A.U && A.U.undo) { A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++; }
      }
      status(label); log('ANIMEDIT2: ' + label); refresh();
    } catch (e) { log('ANIMEDIT2 lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  /* đưa clip mới vào sc.anims và chọn phát nó */
  function adoptClip(anim, label) {
    const sc = S.target; if (!sc) return;
    sc.anims = sc.anims || [];
    if (!sc.anims.includes(anim)) sc.anims.push(anim);
    if (typeof A.setAnim === 'function') A.setAnim(anim); else S.anim = anim;
    status(label); log('ANIMEDIT2: ' + label); refresh();
  }
  /* stack layers gắn trên clip hiện tại (lưu ở anim._ae2stack) */
  function stackOf(sc, anim) {
    if (!anim._ae2stack) anim._ae2stack = K.createStack(sc, anim, anim.name + ' layers');
    anim._ae2stack.base = anim; // base luôn là clip đang chọn
    return anim._ae2stack;
  }

  /* ---------- dựng panel ---------- */
  const panel = document.createElement('section');
  panel.id = 'ae2Pro';
  panel.innerHTML = `
  <style>
    #ae2Pro{border-top:1px solid var(--line,#2a3140);background:var(--panel,#141821);padding:6px 10px 10px;font-size:12.5px}
    #ae2Pro .ae2head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    #ae2Pro .ae2head b{font-size:13px}
    #ae2Pro .ae2tabs{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none}
    #ae2Pro .ae2tabs button{background:none;border:0;border-bottom:2px solid transparent;padding:6px 10px;color:var(--mut,#8a93a6);cursor:pointer;font-weight:600;white-space:nowrap}
    #ae2Pro .ae2tabs button.on{color:var(--txt,#e8ecf3);border-bottom-color:var(--acc,#4a90e2)}
    #ae2Pro .ae2page{display:none;margin-top:6px}
    #ae2Pro .ae2page.on{display:block}
    #ae2Pro .ae2scroll{overflow-x:auto;max-width:100%}
    #ae2Pro canvas{display:block;background:#0d1117;border:1px solid var(--line,#2a3140);border-radius:6px;touch-action:none}
    #ae2Pro .ae2num{font-family:monospace;font-size:12px}
    #ae2Pro table{border-collapse:collapse;font-size:12px}
    #ae2Pro td,#ae2Pro th{border:1px solid var(--line,#2a3140);padding:2px 6px;text-align:right}
    #ae2Pro td:first-child,#ae2Pro th:first-child{text-align:left}
    #ae2Pro select,#ae2Pro input[type=number],#ae2Pro input[type=text]{max-width:150px}
    #ae2Pro .ae2layer{display:flex;align-items:center;gap:6px;flex-wrap:wrap;border:1px solid var(--line,#2a3140);border-radius:6px;padding:4px 6px;margin:2px 0}
    @media (max-width:480px){ #ae2Pro{padding:6px} #ae2Pro .row{flex-wrap:wrap} }
  </style>
  <div class="ae2head"><b>🔁 Animation Editing 2 — Loop · Gỡ bake · Layers (155/156)</b>
    <span class="note" id="ae2ClipName">—</span>
    <span style="flex:1"></span>
    <button class="btn sec" id="ae2Collapse" title="Thu gọn / mở rộng panel">Thu gọn</button>
  </div>
  <div id="ae2Body">
    <div class="note">Tính năng procedural (không dùng AI model thật). Clip gốc không bị ghi đè: khép vòng / gương / dời frame / warp / nướng layers đều tạo clip mới.</div>
    <div class="ae2tabs" id="ae2Tabs">
      <button data-t="loop" class="on">Vòng lặp (Loop)</button>
      <button data-t="unbake">Gỡ bake (Unbake)</button>
      <button data-t="layers">Layers</button>
      <button data-t="tools">Công cụ (§4C)</button>
    </div>

    <div class="ae2page on" id="ae2Pg-loop">
      <div class="row"><label>Blend</label><input type="number" id="ae2LoopBlend" value="12" min="2" max="60" style="max-width:64px" title="Số frame cuối trộn về frame 0">
        <label>Vị trí hông</label><select id="ae2RootMode"><option value="blend" selected>Trộn cả hông</option><option value="keep">Giữ nguyên hông (clip đi bộ có root motion thật)</option></select>
        <button class="btn" id="ae2LoopMeasure">Đo vòng lặp</button>
        <button class="btn sec" id="ae2LoopBlendBtn">Khép vòng (blend)</button>
        <button class="btn sec" id="ae2LoopSnapBtn">Khép vòng + khớp frame cuối</button>
      </div>
      <div class="row"><span class="note" id="ae2LoopOut">—</span></div>
      <div class="row"><span class="note">“Khép vòng + khớp frame cuối” cho mối nối 0.000° vì frame cuối được gán đúng = frame 0 (khép vòng cưỡng bức — xem ANIMEDIT2-REPORT.md). Số cải thiện thật là chế độ blend (không snap). Ngưỡng ok của 103: &lt; 2° và hông &lt; 10 mm.</span></div>
      <div class="ae2scroll"><canvas id="ae2LoopCv" width="800" height="140"></canvas></div>
    </div>

    <div class="ae2page" id="ae2Pg-unbake">
      <div class="row"><label>Ngưỡng xoay (°)</label><input type="number" id="ae2TolR" value="0.5" step="0.1" min="0.1" max="5" style="max-width:64px">
        <label>Ngưỡng vị trí (mm)</label><input type="number" id="ae2TolT" value="1" step="0.5" min="0.1" max="10" style="max-width:64px">
        <label>Nội suy rebuild</label><select id="ae2UnMode"><option value="linear" selected>Linear (sai số bị chặn bởi ngưỡng)</option><option value="auto">Auto / SQUAD (mượt hơn, có overshoot)</option></select>
        <button class="btn" id="ae2UnMeasure">Gỡ bake — chỉ đo</button>
        <button class="btn sec" id="ae2UnApply">Áp dụng bản rebuild (thay track, undo được)</button>
      </div>
      <div class="row"><span class="note" id="ae2UnOut">—</span></div>
      <div class="row"><span class="note">Gỡ bake = Ramer–Douglas–Peucker trên từng kênh: chỉ giữ key tại nơi chuyển động đổi hướng/đổi tốc. Mode linear: sai số rebuild tối đa ≤ ngưỡng (đo thật trên walk: 0.497° với ngưỡng 0.5°). Mode auto mượt hơn nhưng overshoot tới ~2.8° trên clip video_mocap.</span></div>
    </div>

    <div class="ae2page" id="ae2Pg-layers">
      <div class="row"><label>Clip nguồn cho layer mới</label><select id="ae2LayerSrc" style="flex:1;min-width:140px"></select>
        <label>Mode</label><select id="ae2LayerMode"><option value="additive" selected>Additive (cộng dồn)</option><option value="override">Override (ghi đè)</option></select>
        <label>Mask</label><select id="ae2LayerMask"><option value="all" selected>Toàn thân</option><option value="upper">Thân trên</option><option value="lower">Thân dưới</option><option value="head">Đầu/cổ</option><option value="hand">Tay</option></select>
        <label>Weight</label><input type="number" id="ae2LayerW" value="1" step="0.1" min="0" max="1" style="max-width:56px">
        <button class="btn" id="ae2LayerAdd">+ Thêm layer</button>
      </div>
      <div id="ae2LayerList"><span class="note">Chưa có layer — base là clip hiện tại.</span></div>
      <div class="row">
        <button class="btn sec" id="ae2LayerBake">Nướng layers thành clip mới</button>
        <button class="btn sec" id="ae2LayerVerify">Kiểm tra toán trộn (additive 30°)</button>
        <span class="note" id="ae2LayerOut">—</span>
      </div>
      <div class="row"><span class="note">Additive = delta so với tư thế nghỉ, nhân weight. Tắt layer → đúng base (sai số 0); weight 0.5 → đúng nửa biên độ (đo thật bằng verifyLayerMath, xem báo cáo).</span></div>
    </div>

    <div class="ae2page" id="ae2Pg-tools">
      <div class="row"><b>Ghost frames / Onion skin</b>
        <label>Trước</label><input type="number" id="ae2GhBefore" value="2" min="0" max="5" style="max-width:48px">
        <label>Sau</label><input type="number" id="ae2GhAfter" value="2" min="0" max="5" style="max-width:48px">
        <label>Cách frame</label><input type="number" id="ae2GhStep" value="5" min="1" max="20" style="max-width:48px">
        <button class="btn sec" id="ae2GhostShow">Hiện ghost</button>
        <button class="btn sec" id="ae2GhostClear">Xoá ghost</button>
        <span class="note" id="ae2GhostOut">Dùng lại TRAJ.ghostFrames (105) — vẽ vào VIEW.overlay.lines.</span>
      </div>
      <div class="row"><b>Pose Copy/Paste</b>
        <label>Chép frame</label><input type="number" id="ae2CpF" value="0" min="0" style="max-width:64px">
        <button class="btn sec" id="ae2CpCopy">Chép tư thế</button>
        <label>Dán vào frame</label><input type="number" id="ae2CpTo" value="0" min="0" style="max-width:64px">
        <button class="btn sec" id="ae2CpPaste">Dán tư thế</button>
        <span class="note" id="ae2CpOut">—</span>
      </div>
      <div class="row"><b>Gương / Dời frame / Warp đoạn</b>
        <button class="btn sec" id="ae2MirrorBtn">Gương toàn clip (tạo clip mới)</button>
        <label>Dời</label><input type="number" id="ae2OffF" value="5" step="1" style="max-width:56px">
        <select id="ae2OffMode"><option value="wrap" selected>Xoay vòng</option><option value="hold">Giữ 2 đầu</option></select>
        <button class="btn sec" id="ae2OffBtn">Dời frame (clip mới)</button>
      </div>
      <div class="row"><label>Warp đoạn frame</label><input type="number" id="ae2Warp0" value="10" min="0" style="max-width:64px">
        <span class="mono">→</span><input type="number" id="ae2Warp1" value="30" min="0" style="max-width:64px">
        <label>Factor</label><input type="number" id="ae2WarpF" value="2" step="0.25" min="0.25" max="4" style="max-width:56px">
        <button class="btn sec" id="ae2WarpBtn">Warp đoạn (clip mới)</button>
        <span class="note" id="ae2ToolsOut">—</span>
      </div>
      <div class="row"><span class="note">Warp giữ nguyên 2 đầu đoạn (nguồn u^(1/factor)); factor &gt; 1: nguồn chạy nhanh ở đầu đoạn, chậm dần về cuối. Mirror dùng lại BVHEXPORT.mirrorAnim (24); ghost dùng lại TRAJ (105); pose copy/paste dùng lại POSE.copyPose/pastePose (10).</span></div>
    </div>
  </div>`;
  const host = $('tlPro');
  if (host && host.parentNode) host.parentNode.insertBefore(panel, host.nextSibling);
  else if (document.body) document.body.appendChild(panel);

  /* ---------- tab ---------- */
  function setTab(t) {
    const tabs = panel.querySelectorAll('#ae2Tabs button');
    for (let i = 0; i < tabs.length; i++) tabs[i].classList.toggle('on', tabs[i].getAttribute('data-t') === t);
    const pages = panel.querySelectorAll('.ae2page');
    for (let i = 0; i < pages.length; i++) pages[i].classList.toggle('on', pages[i].id === 'ae2Pg-' + t);
  }
  panel.querySelectorAll('#ae2Tabs button').forEach(b => b.addEventListener('click', () => setTab(b.getAttribute('data-t'))));
  $('ae2Collapse').addEventListener('click', () => {
    const b = $('ae2Body'); const hid = b.style.display === 'none';
    b.style.display = hid ? '' : 'none'; $('ae2Collapse').textContent = hid ? 'Thu gọn' : 'Mở rộng';
  });

  /* ---------- vẽ biểu đồ loop: top-5 khớp, trước/sau ---------- */
  function drawLoopChart(before, after) {
    const cv = $('ae2LoopCv'); if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#8a93a6'; ctx.font = '11px monospace';
    if (!before) { ctx.fillText('Bấm “Đo vòng lặp” để xem đồ thị trước–sau.', 10, 20); return; }
    const rows = before.topJoints.map(t => {
      const a = after && after.topJoints ? (after.topJoints.find(x => x.name === t.name) || { deg: 0 }) : { deg: 0 };
      return { name: t.name, b: t.deg, a: a.deg };
    });
    const max = Math.max.apply(null, rows.map(r => Math.max(r.b, r.a, 1)));
    ctx.fillText('Sai số khép vòng từng khớp (°) — xanh: trước · cam: sau', 10, 14);
    rows.forEach((r, i) => {
      const y = 30 + i * 20;
      ctx.fillStyle = '#8a93a6'; ctx.fillText(r.name.slice(0, 22), 10, y + 4);
      const bw = (W - 240) * Math.min(1, r.b / max), aw = (W - 240) * Math.min(1, r.a / max);
      ctx.fillStyle = '#4a90e2'; ctx.fillRect(170, y - 6, Math.max(1, bw), 6);
      ctx.fillStyle = '#f5a623'; ctx.fillRect(170, y + 1, Math.max(1, aw), 6);
      ctx.fillStyle = '#e8ecf3'; ctx.fillText(r.b.toFixed(1) + '° → ' + r.a.toFixed(2) + '°', 180 + (W - 240) + 4, y + 4);
    });
  }

  /* ---------- Loop ---------- */
  function loopOutText(r, tag) {
    return tag + ': trước ' + r.before.worstDeg.toFixed(2) + '° (' + r.before.worstJoint + ', TB ' + r.before.meanDeg.toFixed(2) +
      '°) · hông ' + (r.before.hipsMm == null ? '—' : r.before.hipsMm + ' mm') + ' → sau ' + r.after.worstDeg.toFixed(3) +
      '° (TB ' + r.after.meanDeg.toFixed(3) + '°) · hông ' + (r.after.hipsMm == null ? '—' : r.after.hipsMm + ' mm');
  }
  $('ae2LoopMeasure').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    const b = K.loopErrorFull(sc, S.anim);
    setTxt('ae2LoopOut', 'Đo: worst ' + b.worstDeg.toFixed(2) + '° (' + b.worstJoint + ') · TB ' + b.meanDeg.toFixed(2) + '° · hông ' + (b.hipsMm == null ? '—' : b.hipsMm + ' mm') + ' · trôi XZ ' + (b.rootXzMm == null ? '—' : b.rootXzMm + ' mm') + ' · ' + (b.ok ? 'ĐẠT (< 2°/< 10 mm)' : 'CHƯA khép vòng'));
    drawLoopChart(b, null);
    log('ANIMEDIT2 loop đo:', JSON.stringify(b));
  });
  function doLoop(mode) {
    const sc = needAnim(); if (!sc) return;
    const r = K.closeLoop(sc, S.anim, { blend: Math.round(num('ae2LoopBlend', 12)), mode, rootMode: $('ae2RootMode').value });
    setTxt('ae2LoopOut', loopOutText(r, mode === 'blend' ? 'Khép vòng blend' : 'Khép vòng + snap'));
    drawLoopChart(r.before, r.after);
    adoptClip(r.anim, (mode === 'blend' ? 'Đã khép vòng (blend ' + r.blend + 'f): ' : 'Đã khép vòng + khớp frame cuối: ') + r.after.worstDeg.toFixed(3) + '°');
  }
  $('ae2LoopBlendBtn').addEventListener('click', () => doLoop('blend'));
  $('ae2LoopSnapBtn').addEventListener('click', () => doLoop('blend+snap'));

  /* ---------- Unbake ---------- */
  let lastUnbake = null;
  $('ae2UnMeasure').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    const u = K.unbakeReport(sc, S.anim, { rotTolDeg: num('ae2TolR', 0.5), posTolMm: num('ae2TolT', 1), mode: $('ae2UnMode').value });
    lastUnbake = u;
    const unit = K.unitOf(sc, S.anim);
    setTxt('ae2UnOut', 'Giữ ' + u.keptKeys + '/' + u.origKeys + ' key (' + u.retentionPct + '%, ' + u.tracks + ' track) · sai số rebuild tối đa ' + u.err.maxDeg + '° (TB ' + u.err.meanDeg + '°) · vị trí world tối đa ' + (u.err.maxMm * unit.mmScale).toFixed(1) + ' mm thật (' + unit.unit + ') · tệ nhất ' + u.err.worstJoint + ' @f' + u.err.worstFrame);
    log('ANIMEDIT2 unbake:', JSON.stringify({ kept: u.keptKeys, orig: u.origKeys, err: u.err }));
  });
  $('ae2UnApply').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    if (!lastUnbake || lastUnbake.name !== S.anim.name) {
      const u = K.unbakeReport(sc, S.anim, { rotTolDeg: num('ae2TolR', 0.5), posTolMm: num('ae2TolT', 1), mode: $('ae2UnMode').value });
      lastUnbake = u;
    }
    const rebuilt = lastUnbake.rebuilt;
    clipEdit((sc2, a) => {
      for (const [j, tr] of rebuilt.tracks) a.tracks.set(j, { r: tr.r ? Float32Array.from(tr.r) : null, t: tr.t ? Float32Array.from(tr.t) : null, s: tr.s ? Float32Array.from(tr.s) : null });
      a._tlVer = (a._tlVer || 0) + 1;
    }, 'Đã áp bản rebuild gỡ bake (' + lastUnbake.keptKeys + '/' + lastUnbake.origKeys + ' key, sai số tối đa ' + lastUnbake.err.maxDeg + '°)');
    setTxt('ae2UnOut', 'Đã áp bản rebuild vào clip hiện tại (undo được). Sai số rebuild tối đa ' + lastUnbake.err.maxDeg + '°.');
  });

  /* ---------- Layers ---------- */
  function fillLayerSrc() {
    const sel = $('ae2LayerSrc'); if (!sel) return;
    const cur = sel.value;
    const sc = S.target;
    sel.innerHTML = (sc && sc.anims ? sc.anims : []).map(a => '<option value="' + esc(a.name) + '">' + esc(a.name) + ' (' + a.n + 'f)</option>').join('');
    if (cur) sel.value = cur;
  }
  function renderLayers() {
    const sc = S.target, anim = S.anim;
    const box = $('ae2LayerList'); if (!box) return;
    if (!sc || !anim) { box.innerHTML = '<span class="note">Chưa có clip.</span>'; return; }
    const st = stackOf(sc, anim);
    if (!st.layers.length) { box.innerHTML = '<span class="note">Chưa có layer — base là clip hiện tại (“' + esc(anim.name) + '”).</span>'; return; }
    box.innerHTML = st.layers.map((L, i) => {
      return '<div class="ae2layer"><input type="checkbox" data-ae2-on="' + i + '"' + (L.on ? ' checked' : '') + ' title="Bật/tắt layer">' +
        '<b>' + esc(L.name) + '</b><span class="note">' + L.mode + ' · ' + esc(String(L.mask)) + ' · ' + (L.anim ? esc(L.anim.name) : 'chưa gán clip') + '</span>' +
        '<label>Weight</label><input type="range" min="0" max="1" step="0.05" value="' + L.weight + '" data-ae2-w="' + i + '" style="width:90px">' +
        '<span class="ae2num" data-ae2-wv="' + i + '">' + L.weight.toFixed(2) + '</span>' +
        '<button class="btn sec" data-ae2-up="' + i + '">↑</button><button class="btn sec" data-ae2-down="' + i + '">↓</button>' +
        '<button class="btn sec" data-ae2-del="' + i + '">Xoá</button></div>';
    }).join('');
    box.querySelectorAll('[data-ae2-on]').forEach(el => el.addEventListener('change', () => {
      const st2 = stackOf(S.target, S.anim); K.toggleLayer(st2, +el.getAttribute('data-ae2-on'), el.checked); refresh();
    }));
    box.querySelectorAll('[data-ae2-w]').forEach(el => el.addEventListener('input', () => {
      const st2 = stackOf(S.target, S.anim); const i = +el.getAttribute('data-ae2-w');
      K.setLayerWeight(st2, i, parseFloat(el.value));
      const v = box.querySelector('[data-ae2-wv="' + i + '"]'); if (v) v.textContent = parseFloat(el.value).toFixed(2);
    }));
    box.querySelectorAll('[data-ae2-up]').forEach(el => el.addEventListener('click', () => {
      const st2 = stackOf(S.target, S.anim); const i = +el.getAttribute('data-ae2-up');
      if (i > 0) K.moveLayer(st2, i, i - 1); renderLayers();
    }));
    box.querySelectorAll('[data-ae2-down]').forEach(el => el.addEventListener('click', () => {
      const st2 = stackOf(S.target, S.anim); const i = +el.getAttribute('data-ae2-down');
      if (i < st2.layers.length - 1) K.moveLayer(st2, i, i + 1); renderLayers();
    }));
    box.querySelectorAll('[data-ae2-del]').forEach(el => el.addEventListener('click', () => {
      const st2 = stackOf(S.target, S.anim); K.removeLayer(st2, +el.getAttribute('data-ae2-del')); renderLayers();
    }));
  }
  $('ae2LayerAdd').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    const srcName = $('ae2LayerSrc').value;
    const src = (sc.anims || []).find(a => a.name === srcName);
    if (!src) return status('Chưa chọn clip nguồn cho layer');
    const st = stackOf(sc, S.anim);
    K.addLayer(st, { name: src.name + ' (' + $('ae2LayerMode').value + ')', mode: $('ae2LayerMode').value, weight: num('ae2LayerW', 1), mask: $('ae2LayerMask').value, anim: src });
    renderLayers();
    status('Đã thêm layer từ clip “' + src.name + '”');
  });
  $('ae2LayerBake').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    const st = stackOf(sc, S.anim);
    const baked = K.bakeStack(sc, st, S.anim.name + ' +layers');
    adoptClip(baked, 'Đã nướng ' + st.layers.length + ' layer thành clip mới “' + baked.name + '” (' + baked.n + 'f)');
  });
  $('ae2LayerVerify').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    const v = K.verifyLayerMath(sc, S.anim, { jointName: 'upperarm_L', deg: 30, frames: [0, Math.floor(S.anim.n / 2), S.anim.n - 1] });
    setTxt('ae2LayerOut', 'Kiểm toán trộn (additive vai trái +30°): w=1 → ' + v.additiveW1.maxDeg + '° / ' + v.additiveW1.maxMm + ' mm · tắt layer → ' + v.additiveOff.maxDeg + '° · w=0.5 → ' + v.additiveW05.maxDeg + '° · override w=1 → ' + v.overrideW1.maxDeg + '° (kỳ vọng ≈ 0).');
    log('ANIMEDIT2 verifyLayerMath:', JSON.stringify(v));
  });

  /* ---------- Tools §4C ---------- */
  $('ae2GhostShow').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    try {
      const on = K.onionSkin(sc, S.anim, frameK(), { before: Math.round(num('ae2GhBefore', 2)), after: Math.round(num('ae2GhAfter', 2)), step: Math.round(num('ae2GhStep', 5)) });
      if (A.VIEW && A.VIEW.overlay) {
        A.VIEW.overlay.lines = on.lines;
        if (A.VIEW.draw) A.VIEW.draw();
        setTxt('ae2GhostOut', 'Đã vẽ ' + on.lines.length + ' đoạn ghost (frame ' + on.ghosts.map(g => g.frame).join(', ') + ') vào viewport.');
      } else setTxt('ae2GhostOut', 'Ghost tính được (' + on.lines.length + ' đoạn, frame ' + on.ghosts.map(g => g.frame).join(', ') + ') nhưng viewport chưa sẵn sàng (cần VIEW.overlay) — xem lại sau khi viewport nạp.');
    } catch (e) { setTxt('ae2GhostOut', 'Lỗi ghost: ' + e.message); }
  });
  $('ae2GhostClear').addEventListener('click', () => {
    if (A.VIEW && A.VIEW.overlay) { A.VIEW.overlay.lines = []; if (A.VIEW.draw) A.VIEW.draw(); }
    setTxt('ae2GhostOut', 'Đã xoá ghost.');
  });
  $('ae2CpCopy').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    const r = K.copyPoseFrame(sc, S.anim, Math.round(num('ae2CpF', frameK())));
    setTxt('ae2CpOut', 'Đã chép tư thế frame ' + r.frame + ' (' + r.joints + ' khớp).');
  });
  $('ae2CpPaste').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    try {
      clipEdit((sc2, a) => { K.pastePoseFrame(sc2, a, Math.round(num('ae2CpTo', frameK()))); }, 'Đã dán tư thế vào frame ' + Math.round(num('ae2CpTo', frameK())));
      setTxt('ae2CpOut', 'Đã dán tư thế vào frame ' + Math.round(num('ae2CpTo', frameK())) + ' (undo được).');
    } catch (e) { setTxt('ae2CpOut', 'Lỗi: ' + e.message); }
  });
  $('ae2MirrorBtn').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    const m = K.mirrorAnim(sc, S.anim);
    adoptClip(m, 'Đã gương toàn clip (trái ↔ phải) thành clip mới “' + m.name + '”');
  });
  $('ae2OffBtn').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    const o = K.offsetAnim(sc, S.anim, Math.round(num('ae2OffF', 5)), $('ae2OffMode').value);
    adoptClip(o, 'Đã dời frame ' + Math.round(num('ae2OffF', 5)) + 'f (' + $('ae2OffMode').value + ') thành clip mới');
  });
  $('ae2WarpBtn').addEventListener('click', () => {
    const sc = needAnim(); if (!sc) return;
    const f0 = Math.round(num('ae2Warp0', 10)), f1 = Math.round(num('ae2Warp1', 30)), fac = num('ae2WarpF', 2);
    const w = K.warpInterval(sc, S.anim, f0, f1, fac);
    adoptClip(w, 'Đã warp đoạn [' + f0 + ',' + f1 + '] ×' + fac + ' thành clip mới (giữ 2 đầu đoạn)');
  });

  /* ---------- refresh ---------- */
  function refresh() {
    setTxt('ae2ClipName', S.anim ? (S.anim.name + ' · ' + S.anim.n + 'f @' + S.anim.fps + 'fps') : '—');
    fillLayerSrc();
    renderLayers();
  }
  refresh();
  /* Cập nhật chip tên clip khi clip đổi ở panel khác (load clip mới / giải / mirror
     đều đi qua setAnim → S.onAnim). Không hook thì chip kẹt ở clip lúc mount
     (đã thấy ở kiểm trình duyệt: chip vẫn "Walk · 39f" sau khi load Mocap 61f). */
  if (S.onAnim && !S.onAnim.some(f => f === refresh)) S.onAnim.push(refresh);

  A.ANIMEDIT2_UI = { refresh, setTab, panel };
})();
