"use strict";
/* ===================================================================================
   106_ui_traj.js — giao diện §10 · MOTION TRAJECTORY EDITOR (Đội 7)
   Panel dưới Animation Editor (sau #tlPro, fallback sau .timeline / body), tiền tố id: tj*.
   • Quỹ đạo vẽ THẬT vào viewport qua VIEW.overlay.lines (08_render.js: mỗi đoạn là
     [điểm A, điểm B], điểm = [x,y,z,r,g,b,a]) — màu theo tốc độ (xanh chậm → đỏ nhanh),
     gọi VIEW.draw() để hiện. Không dùng three.js (viewport của repo là WebGL tự viết).
   • Đồ thị vận tốc / gia tốc / jerk + hình chiếu top/side vẽ canvas 2D từ số đo thật.
   • Mọi nút sửa clip (làm mượt / sửa cung / ràng buộc / kéo điểm) ghi vào track thật
     qua TRAJ + clipEdit (snapshot + A.U.undo như 93_ui_constraints.js); nút "Ghi vào
     clip" chỉ áp cho quỹ đạo root (hông) — quỹ đạo khớp khác chỉ xem + kéo điểm bằng IK.
   Mount cho đội tích hợp: file tự mount khi nạp. API: window.BVHAPP.TRAJ_UI =
   { refresh, showPath, clearOverlay, panel }.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A ? A.S : null;
  const $ = id => document.getElementById(id);
  if (!A || !S || !A.TRAJ) return;
  const K = A.TRAJ;
  const log = A.log, status = A.status;
  const esc = s => A.esc ? A.esc(s) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const frameK = () => S.anim ? Math.max(0, Math.min(S.anim.n - 1, Math.round(S.frame))) : 0;
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; if (!S.anim) { status('Chưa có clip'); return null; } return sc; };
  function clipEdit(fn, label) {
    const sc = S.target; if (!sc || !S.anim) return status('Chưa có clip');
    try {
      const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      if (A.U && A.U.undo) { A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++; }
      status(label); log('TRAJ: ' + label); refresh();
    } catch (e) { log('TRAJ lỗi:', e.message); status('Lỗi: ' + e.message); }
  }

  const panel = document.createElement('section');
  panel.id = 'tjPro';
  panel.innerHTML = `
  <style>
    #tjPro{border-top:1px solid var(--line,#2a3140);background:var(--panel,#141821);padding:6px 10px 10px;font-size:12.5px}
    #tjPro .tlhead{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    #tjPro canvas{display:block;background:#0d1117;border:1px solid var(--line,#2a3140);border-radius:6px;touch-action:none}
    #tjPro .tlscroll{overflow-x:auto;max-width:100%}
    #tjPro .tlnum{font-family:monospace;font-size:12px}
    #tjPro select,#tjPro input[type=number]{max-width:130px}
    #tjPro .swatch{display:inline-block;width:10px;height:10px;border-radius:2px;vertical-align:middle}
    @media (max-width:480px){ #tjPro{padding:6px} #tjPro .row{flex-wrap:wrap} }
  </style>
  <div class="tlhead"><b>🌀 Trajectory Editor (§10)</b>
    <span class="note" id="tjPathName">—</span>
    <span style="flex:1"></span>
    <button class="btn sec" id="tjCollapse" title="Thu gọn / mở rộng panel">Thu gọn</button>
  </div>
  <div id="tjBody">
    <div class="row"><label>Quỹ đạo của</label>
      <select id="tjJoint" style="flex:1;min-width:140px"></select>
      <button class="btn" id="tjCalc">Tính quỹ đạo</button>
      <button class="btn sec" id="tjShow">Hiện trong viewport</button>
      <button class="btn sec" id="tjHide">Ẩn đường</button>
    </div>
    <div class="row"><span class="note" id="tjStats">Chưa tính. Chọn khớp rồi bấm “Tính quỹ đạo”.</span></div>
    <div class="tlscroll"><canvas id="tjProjCv" width="800" height="170"></canvas></div>
    <div class="tlscroll"><canvas id="tjVelCv" width="800" height="150"></canvas></div>
    <div class="row"><span class="note"><span class="swatch" style="background:#2f7de1"></span> chậm &nbsp;<span class="swatch" style="background:#e8c33a"></span> vừa &nbsp;<span class="swatch" style="background:#e5484d"></span> nhanh &nbsp;·&nbsp; Hình trên: chiếu từ trên (XZ, trái) + chiếu bên (ZY, phải) · Hình dưới: vận tốc (xanh) / gia tốc (cam) / jerk (đỏ) theo frame.</span></div>
    <div class="note" style="font-weight:bold">Ghost frame / Onion skin (9.3)</div>
    <div class="row"><label>Trước</label><input type="number" id="tjGhostB" value="2" min="0" max="5" style="max-width:56px">
      <label>Sau</label><input type="number" id="tjGhostA" value="2" min="0" max="5" style="max-width:56px">
      <label>Cách</label><input type="number" id="tjGhostStep" value="5" min="1" max="30" style="max-width:56px"><span class="mono">frame</span>
      <button class="btn sec" id="tjGhostShow">Hiện ghost frames</button>
      <button class="btn sec" id="tjGhostHide">Ẩn ghost</button>
      <span class="note" id="tjGhostOut">Xanh = frame trước · cam = frame sau · càng xa càng mờ.</span>
    </div>

    <div class="note" style="font-weight:bold">Làm mượt quỹ đạo (smoothing)</div>
    <div class="row"><label>Phương pháp</label><select id="tjSmoothM">
        <option value="gaussian">Gaussian (giữ dáng)</option><option value="savgol">Savitzky–Golay w5</option><option value="box">Trung bình trượt</option></select>
      <label>Tham số</label><input type="number" id="tjSmoothP" value="1.5" step="0.5" min="0.5" max="10" style="max-width:64px">
      <button class="btn sec" id="tjSmooth">Làm mượt (xem trước)</button>
      <button class="btn sec" id="tjSmoothApply">Ghi vào clip (chỉ root)</button>
      <span class="note" id="tjSmoothOut">—</span>
    </div>

    <div class="note" style="font-weight:bold">Sửa cung chuyển động (motion arc correction)</div>
    <div class="row"><label>Từ frame</label><input type="number" id="tjArc0" value="0" min="0" style="max-width:64px">
      <label>đến</label><input type="number" id="tjArc1" value="10" min="2" style="max-width:64px">
      <label>Lực kéo</label><input type="range" id="tjArcW" min="0" max="100" value="70" style="flex:1;min-width:80px"><span class="tlnum" id="tjArcWN">70%</span>
      <button class="btn sec" id="tjArc">Sửa cung (xem trước)</button>
      <button class="btn sec" id="tjArcApply">Ghi vào clip (chỉ root)</button>
      <span class="note" id="tjArcOut">—</span>
    </div>

    <div class="note" style="font-weight:bold">Dự đoán chuyển động (motion path prediction)</div>
    <div class="row"><label>Dự đoán</label><input type="number" id="tjPredN" value="10" min="1" max="60" style="max-width:64px"><span class="mono">frame tới</span>
      <select id="tjPredM"><option value="accel">Vận tốc + gia tốc</option><option value="linear">Vận tốc không đổi</option></select>
      <button class="btn sec" id="tjPred">Dự đoán + đo sai số</button>
      <span class="note" id="tjPredOut">—</span>
    </div>

    <div class="note" style="font-weight:bold">So sánh 2 quỹ đạo (trajectory comparison)</div>
    <div class="row"><label>Clip A</label><select id="tjCmpA" style="flex:1;min-width:120px"></select>
      <label>Clip B</label><select id="tjCmpB" style="flex:1;min-width:120px"></select>
      <button class="btn sec" id="tjCmp">So sánh</button>
      <span class="note" id="tjCmpOut">—</span>
    </div>

    <div class="note" style="font-weight:bold">Ràng buộc đường đi (path constraints) · Kéo điểm trên đường (trajectory editing)</div>
    <div class="row"><label>Sàn y ≥</label><input type="number" id="tjFloor" value="0" step="0.01" style="max-width:70px"><span class="mono">m</span>
      <button class="btn sec" id="tjFloorGo">Áp sàn (chỉ root)</button>
      <label>Frame</label><input type="number" id="tjEditF" value="0" min="0" style="max-width:64px">
      <label>Tới X/Y/Z (m)</label>
      <input type="number" id="tjEditX" value="0" step="0.05" style="max-width:70px">
      <input type="number" id="tjEditY" value="1" step="0.05" style="max-width:70px">
      <input type="number" id="tjEditZ" value="0" step="0.05" style="max-width:70px">
      <button class="btn sec" id="tjEditGo">Kéo điểm tới đây</button>
      <span class="note" id="tjEditOut">—</span>
    </div>
    <div class="row"><span class="note" id="tjNote">Ghi chú: “Ghi vào clip” chỉ sửa được quỹ đạo root (hông) vì chỉ hông có track vị trí trực tiếp; kéo điểm ở khớp tay/chân/đầu giải lại bằng IK tại frame đó (xem residual mm sau khi kéo).</span></div>
  </div>`;
  const anchor = document.getElementById('tlPro') || document.querySelector('.timeline');
  if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(panel, anchor.nextSibling);
  else document.body.appendChild(panel);

  /* ---------- trạng thái ---------- */
  let cur = null;        // path hiện tại {joint,name,spec,fps,n,pts}
  let preview = null;    // pts đã sửa (xem trước, chưa ghi clip)
  let shownInView = false;

  $('tjCollapse').onclick = () => {
    const b = $('tjBody'), hid = b.style.display === 'none';
    b.style.display = hid ? '' : 'none'; $('tjCollapse').textContent = hid ? 'Thu gọn' : 'Mở rộng';
  };
  $('tjArcW').oninput = () => { $('tjArcWN').textContent = $('tjArcW').value + '%'; };

  function fillJointSelect() {
    const sc = S.target; if (!sc) return;
    const R = SK.roles(sc);
    const opts = ['<option value="hips">Root — Hông (root motion path)</option>', '<option value="com">Trọng tâm COM</option>'];
    for (const r of K.ROLES) {
      if (r === 'hips' || R[r] == null) continue;
      opts.push('<option value="' + r + '">' + esc(sc.nodes[R[r]].name) + ' (' + r + ')</option>');
    }
    $('tjJoint').innerHTML = opts.join('');
  }
  function fillCmpSelects() {
    const sc = S.target; if (!sc) return;
    const opts = (sc.anims || []).map(a => '<option value="' + esc(a.name) + '">' + esc(a.name) + ' (' + a.n + 'f)</option>').join('');
    $('tjCmpA').innerHTML = opts; $('tjCmpB').innerHTML = opts;
    if (S.anim) $('tjCmpA').value = S.anim.name;
  }
  const fmtStats = s => 'Dài <b>' + s.lengthM.toFixed(2) + ' m</b> · ' + s.duration.toFixed(2) + ' s · tốc độ tối đa <b>' + s.maxSpeed.toFixed(2) + ' m/s</b> (TB ' + s.meanSpeed.toFixed(2) + ') · gia tốc tối đa ' + s.maxAcc.toFixed(2) + ' m/s² · jerk tối đa ' + s.maxJerk.toFixed(2) + ' m/s³ · hộp ' + s.size.map(v => v.toFixed(2)).join(' × ') + ' m';

  function sizeCanvas(cv, w, h) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return ctx;
  }
  const speedColor = t => { const r = Math.min(1, t * 2), g = Math.min(1, 2 - t * 2); return 'rgb(' + Math.round(r * 255) + ',' + Math.round(g * 255) + ',38)'; };

  function drawProj() {
    const cv = $('tjProjCv');
    const pts = (preview && preview.pts) || (cur && cur.pts);
    const w = Math.max(cv.parentNode.clientWidth - 4, 500), h = 170;
    const ctx = sizeCanvas(cv, w, h);
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, w, h);
    if (!pts || pts.length < 2) { ctx.fillStyle = '#8a93a6'; ctx.font = '12px sans-serif'; ctx.fillText('Chưa có quỹ đạo.', 10, 20); return; }
    const d = K.derivatives(pts, cur.fps);
    const maxS = Math.max(...d.vel.map(v => M.len(v)), 1e-9);
    // 2 hình chiếu: trái = nhìn từ trên (X ngang, Z dọc), phải = nhìn bên (Z ngang, Y dọc)
    const half = (w - 30) / 2;
    const views = [
      { x: 10, w: half, ax: [0, 2], label: 'Nhìn từ trên (X–Z)' },
      { x: 20 + half, w: half, ax: [2, 1], label: 'Nhìn bên (Z–Y)' }
    ];
    for (const v of views) {
      let mn = [Infinity, Infinity], mx = [-Infinity, -Infinity];
      for (const p of pts) for (let c = 0; c < 2; c++) { mn[c] = Math.min(mn[c], p[v.ax[c]]); mx[c] = Math.max(mx[c], p[v.ax[c]]); }
      const pad = 0.08;
      const span = [Math.max(mx[0] - mn[0], 1e-6) * (1 + pad * 2), Math.max(mx[1] - mn[1], 1e-6) * (1 + pad * 2)];
      const X = p => v.x + (p[v.ax[0]] - mn[0] + span[0] * pad) / span[0] * v.w;
      const Y = p => 150 - (p[v.ax[1]] - mn[1] + span[1] * pad) / span[1] * 130;
      ctx.fillStyle = '#8a93a6'; ctx.font = '11px sans-serif'; ctx.fillText(v.label, v.x, 14);
      for (let i = 1; i < pts.length; i++) {
        ctx.strokeStyle = speedColor(M.len(d.vel[i]) / maxS); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(X(pts[i - 1]), Y(pts[i - 1])); ctx.lineTo(X(pts[i]), Y(pts[i])); ctx.stroke();
      }
      ctx.fillStyle = '#e8ecf3'; ctx.beginPath(); ctx.arc(X(pts[0]), Y(pts[0]), 4, 0, 7); ctx.fill();
      ctx.fillStyle = '#e5484d'; ctx.beginPath(); ctx.arc(X(pts[pts.length - 1]), Y(pts[pts.length - 1]), 4, 0, 7); ctx.fill();
      // frame hiện tại
      const fk = frameK();
      if (fk < pts.length) { ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(X(pts[fk]), Y(pts[fk]), 6, 0, 7); ctx.stroke(); }
    }
    ctx.lineWidth = 1;
  }
  function drawVel() {
    const cv = $('tjVelCv');
    const pts = (preview && preview.pts) || (cur && cur.pts);
    const w = Math.max(cv.parentNode.clientWidth - 4, 500), h = 150;
    const ctx = sizeCanvas(cv, w, h);
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, w, h);
    if (!pts || pts.length < 2) { ctx.fillStyle = '#8a93a6'; ctx.font = '12px sans-serif'; ctx.fillText('Chưa có quỹ đạo.', 10, 20); return; }
    const s = K.seriesForGraph({ ...cur, pts });
    const series = [
      { data: s.speed, color: '#4a90e2', label: 'vận tốc m/s' },
      { data: s.accel, color: '#f5a623', label: 'gia tốc m/s²' },
      { data: s.jerk, color: '#e5484d', label: 'jerk m/s³' }
    ];
    const x0 = 46, y0 = 10, y1 = h - 22;
    const n = pts.length;
    const X = f => x0 + f / Math.max(1, n - 1) * (w - x0 - 8);
    ctx.fillStyle = '#8a93a6'; ctx.font = '10px monospace';
    for (let f = 0; f < n; f += Math.max(1, Math.round(n / 12))) { ctx.fillRect(X(f), y0, 1, y1 - y0); ctx.fillText(String(f), X(f) + 2, h - 8); }
    series.forEach((sr, si) => {
      const mx = Math.max(...sr.data.map(d => d[1]), 1e-9);
      ctx.strokeStyle = sr.color; ctx.lineWidth = 1.5; ctx.beginPath();
      sr.data.forEach((d, i) => { const x = X(d[0]), y = y1 - d[1] / mx * (y1 - y0); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
      ctx.stroke(); ctx.lineWidth = 1;
      ctx.fillStyle = sr.color; ctx.fillText(sr.label + ' (max ' + mx.toFixed(2) + ')', x0 + si * 190, y0 + 10);
    });
    ctx.strokeStyle = '#e5484d'; ctx.beginPath(); ctx.moveTo(X(frameK()), y0); ctx.lineTo(X(frameK()), y1); ctx.stroke();
  }
  function drawAll() { drawProj(); drawVel(); }

  /* ---------- tính quỹ đạo ---------- */
  $('tjCalc').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    try {
      cur = K.samplePath(sc, S.anim, $('tjJoint').value);
      preview = null;
      $('tjPathName').textContent = cur.name + ' · ' + cur.n + 'f @ ' + cur.fps + 'fps';
      $('tjStats').innerHTML = fmtStats(K.stats(cur));
      $('tjArc1').value = Math.min(cur.n - 1, 10);
      $('tjEditF').value = frameK();
      const W = SK.worldAt(sc, S.anim, frameK());
      const j = K.resolveJoint(sc, $('tjJoint').value);
      if (j !== 'com') { const p = M.m4pos(W[j]); $('tjEditX').value = p[0].toFixed(2); $('tjEditY').value = p[1].toFixed(2); $('tjEditZ').value = p[2].toFixed(2); }
      drawAll();
      status('Đã tính quỹ đạo ' + cur.name + ' (' + cur.n + ' điểm)');
    } catch (e) { log('TRAJ lỗi:', e.message); status('Lỗi: ' + e.message); }
  };

  /* ---------- vẽ vào viewport thật ---------- */
  let ghostOn = false, ghostData = [], _lastGhostFrame = -1;
  function rebuildOverlay() {
    if (!A.VIEW || !A.VIEW.overlay) return;
    const ov = A.VIEW.overlay;
    ov.lines = []; ov.points = [];
    if (shownInView && cur) {
      const pts = (preview && preview.pts) || cur.pts;
      const line = K.pathToLineData({ ...cur, pts });
      for (let i = 1; i < pts.length; i++) {
        const c0 = [line.colors[(i - 1) * 3], line.colors[(i - 1) * 3 + 1], line.colors[(i - 1) * 3 + 2], 1];
        const c1 = [line.colors[i * 3], line.colors[i * 3 + 1], line.colors[i * 3 + 2], 1];
        ov.lines.push([[...pts[i - 1], ...c0], [...pts[i], ...c1]]);
      }
      for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 24))) {
        ov.points.push([...pts[i], 1, 0.85, 0.3, 1]);
      }
    }
    if (ghostOn && ghostData.length) ov.lines.push(...K.ghostLines(S.target, ghostData));
    if (A.VIEW.draw) A.VIEW.draw();
  }
  function showInViewport() {
    if (!cur) return status('Tính quỹ đạo trước');
    if (!A.VIEW || !A.VIEW.overlay) return status('Viewport chưa sẵn sàng (cần VIEW.overlay) — xem hình chiếu 2D ở panel');
    shownInView = true;
    rebuildOverlay();
    status('Đã vẽ quỹ đạo ' + cur.name + ' vào viewport (' + (A.VIEW.overlay.lines.length) + ' đoạn, màu theo tốc độ)');
  }
  function hideFromViewport() {
    if (!A.VIEW || !A.VIEW.overlay) return;
    shownInView = false; ghostOn = false; ghostData = [];
    rebuildOverlay();
    status('Đã ẩn đường quỹ đạo + ghost khỏi viewport');
  }
  $('tjShow').onclick = showInViewport;
  $('tjHide').onclick = hideFromViewport;

  /* ---------- ghost frames (9.3) ---------- */
  function updateGhosts() {
    const sc = S.target;
    if (!sc || !S.anim || !ghostOn) return;
    ghostData = K.ghostFrames(sc, S.anim, frameK(), {
      before: +$('tjGhostB').value || 0, after: +$('tjGhostA').value || 0, step: +$('tjGhostStep').value || 5 });
    _lastGhostFrame = frameK();
    rebuildOverlay();
  }
  $('tjGhostShow').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    if (!A.VIEW || !A.VIEW.overlay) return status('Viewport chưa sẵn sàng (cần VIEW.overlay)');
    ghostOn = true;
    updateGhosts();
    $('tjGhostOut').textContent = 'Đang hiện ' + ghostData.length + ' ghost frame quanh f' + frameK() + ' (trước/sau, cách ' + ($('tjGhostStep').value || 5) + 'f) — tua frame để xem ghost chạy theo.';
    status('Đã hiện ' + ghostData.length + ' ghost frame');
  };
  $('tjGhostHide').onclick = () => {
    ghostOn = false; ghostData = [];
    rebuildOverlay();
    $('tjGhostOut').textContent = 'Đã ẩn ghost.';
    status('Đã ẩn ghost frames');
  };

  /* ---------- smoothing ---------- */
  $('tjSmooth').onclick = () => {
    if (!cur) return status('Tính quỹ đạo trước');
    const m = $('tjSmoothM').value, p = +$('tjSmoothP').value;
    const r = K.smoothPath(cur, m, m === 'box' ? Math.round(p) : p);
    preview = { pts: r.pts };
    $('tjSmoothOut').innerHTML = 'Jerk tối đa <b>' + r.before.maxJerk.toFixed(2) + ' → ' + r.after.maxJerk.toFixed(2) + ' m/s³</b> (giảm <b>' + r.jerkReductionPct.toFixed(1) + '%</b>) · jerk TB giảm ' + r.meanJerkReductionPct.toFixed(1) + '% · lệch tối đa khỏi đường gốc ' + r.maxDevMm.toFixed(1) + ' mm. Đang xem trước — bấm “Ghi vào clip” để áp (chỉ root).';
    drawAll(); if (shownInView) showInViewport();
    status('Làm mượt ' + m + ': jerk giảm ' + r.jerkReductionPct.toFixed(1) + '%');
  };
  $('tjSmoothApply').onclick = () => {
    if (!cur || !preview) return status('Bấm “Làm mượt (xem trước)” trước');
    if (cur.spec !== 'hips') return status('Chỉ ghi được quỹ đạo root (hông) vào clip — khớp khác không có track vị trí trực tiếp');
    clipEdit((sc, anim) => {
      const r = K.applyRootPath(sc, anim, preview.pts);
      $('tjSmoothOut').innerHTML += '<br>Đã ghi vào clip: sai số ghi tối đa ' + r.maxErrMm.toFixed(3) + ' mm (TB ' + r.meanErrMm.toFixed(3) + ' mm).';
      cur = K.samplePath(sc, anim, 'hips'); preview = null; drawAll();
    }, 'Đã ghi quỹ đạo đã làm mượt vào clip (root)');
  };

  /* ---------- arc correction ---------- */
  $('tjArc').onclick = () => {
    if (!cur) return status('Tính quỹ đạo trước');
    const r = K.arcCorrect(cur, +$('tjArc0').value, +$('tjArc1').value, (+$('tjArcW').value) / 100);
    if (!r.arc) { $('tjArcOut').textContent = r.note; return; }
    preview = { pts: r.pts };
    $('tjArcOut').innerHTML = 'Cung khớp vòng tròn R=<b>' + r.arc.radius.toFixed(3) + ' m</b> (frame ' + r.arc.f0 + '–' + r.arc.f1 + '): độ lệch TB khỏi cung ' +
      r.meanDevBeforeMm.toFixed(1) + ' → <b>' + r.meanDevAfterMm.toFixed(1) + ' mm</b> (giảm ' + r.meanDevReductionPct.toFixed(1) + '%) · lệch tối đa ' + r.maxDevBeforeMm.toFixed(1) + ' → ' + r.maxDevAfterMm.toFixed(1) + ' mm (điểm sát biên đoạn giữ nguyên do feather chống gãy khúc) · jerk ' + r.jerkBefore.toFixed(2) + ' → ' + r.jerkAfter.toFixed(2) + ' m/s³ (sửa cung đổi hình dáng, không tối ưu jerk — cần thì làm mượt thêm sau). Đang xem trước.';
    drawAll(); if (shownInView) showInViewport();
    status('Đã sửa cung: lệch ' + r.maxDevBeforeMm.toFixed(1) + ' → ' + r.maxDevAfterMm.toFixed(1) + ' mm');
  };
  $('tjArcApply').onclick = () => {
    if (!cur || !preview) return status('Bấm “Sửa cung (xem trước)” trước');
    if (cur.spec !== 'hips') return status('Chỉ ghi được quỹ đạo root (hông) vào clip');
    clipEdit((sc, anim) => {
      const r = K.applyRootPath(sc, anim, preview.pts);
      $('tjArcOut').innerHTML += '<br>Đã ghi vào clip: sai số ghi tối đa ' + r.maxErrMm.toFixed(3) + ' mm.';
      cur = K.samplePath(sc, anim, 'hips'); preview = null; drawAll();
    }, 'Đã ghi quỹ đạo đã sửa cung vào clip (root)');
  };

  /* ---------- prediction ---------- */
  $('tjPred').onclick = () => {
    if (!cur) return status('Tính quỹ đạo trước');
    const nT = Math.min(+$('tjPredN').value || 10, cur.n - 4);
    try {
      const e = K.predictionError(cur, nT, $('tjPredM').value);
      const pred = K.predict(cur.pts, cur.fps, nT, $('tjPredM').value);
      const last = cur.pts[cur.pts.length - 1];
      $('tjPredOut').innerHTML = 'Dự đoán ' + nT + ' frame (' + e.horizonS.toFixed(2) + ' s, ' + $('tjPredM').value + '): giữ lại ' + nT + ' frame cuối làm ground truth — sai số TB <b>' + e.meanErrMm.toFixed(1) + ' mm</b> · tối đa ' + e.maxErrMm.toFixed(1) + ' mm · frame cuối ' + e.finalErrMm.toFixed(1) + ' mm. Điểm dự đoán tiếp theo: [' + pred[pred.length - 1].map(v => v.toFixed(3)).join(', ') + '] m (điểm cuối hiện tại [' + last.map(v => v.toFixed(3)).join(', ') + ']).';
      status('Dự đoán ' + nT + 'f: sai số TB ' + e.meanErrMm.toFixed(1) + ' mm');
    } catch (e2) { status('Lỗi: ' + e2.message); }
  };

  /* ---------- compare ---------- */
  $('tjCmp').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const a = (sc.anims || []).find(x => x.name === $('tjCmpA').value);
    const b = (sc.anims || []).find(x => x.name === $('tjCmpB').value);
    if (!a || !b) return status('Chọn đủ 2 clip');
    try {
      const pa = K.samplePath(sc, a, $('tjJoint').value);
      const pb = K.samplePath(sc, b, $('tjJoint').value);
      const r = K.comparePaths(pa, pb, { align: 'start', normalize: true });
      $('tjCmpOut').innerHTML = 'So sánh quỹ đạo <b>' + esc(pa.name) + '</b> — “' + esc(a.name) + '” vs “' + esc(b.name) + '” (align điểm đầu + chuẩn hoá độ dài về 1 m, để so được cả khi 2 clip khác hệ đơn vị/gốc): lệch TB <b>' + r.meanMm.toFixed(1) + ' mm / 1 m đường</b> · RMS ' + r.rmsMm.toFixed(1) + ' · tối đa ' + r.maxMm.toFixed(1) + ' mm / 1 m @ frame ' + r.worstFrame + ' (resample về ' + r.n + ' điểm).';
      status('So sánh quỹ đạo: lệch TB ' + r.meanMm.toFixed(1) + ' mm/1m đường');
    } catch (e) { status('Lỗi: ' + e.message); }
  };

  /* ---------- constraints + kéo điểm ---------- */
  $('tjFloorGo').onclick = () => {
    if (!cur) return status('Tính quỹ đạo trước');
    if (cur.spec !== 'hips') return status('Ràng buộc sàn chỉ áp được cho quỹ đạo root (hông)');
    clipEdit((sc, anim) => {
      const c = K.constrainPath(cur, { floorY: +$('tjFloor').value });
      const r = K.applyRootPath(sc, anim, c.pts);
      $('tjEditOut').textContent = 'Đã áp sàn y ≥ ' + $('tjFloor').value + ' m: ' + c.fixedFrames + ' frame bị kẹp · sai số ghi tối đa ' + r.maxErrMm.toFixed(3) + ' mm.';
      cur = K.samplePath(sc, anim, 'hips'); drawAll();
    }, 'Đã áp ràng buộc sàn cho quỹ đạo root');
  };
  $('tjEditGo').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const target = [+$('tjEditX').value, +$('tjEditY').value, +$('tjEditZ').value];
    const f = +$('tjEditF').value || frameK();
    clipEdit((sc2, anim) => {
      const r = K.movePoint(sc2, anim, $('tjJoint').value, f, target);
      $('tjEditOut').innerHTML = 'Đã kéo <b>' + esc(sc2.nodes[r.joint].name) + '</b> @ f' + r.frame + ' (' + r.mode + ') tới [' + target.map(v => v.toFixed(2)).join(', ') + '] m — residual <b>' + r.errMm.toFixed(2) + ' mm</b>' + (r.solverErrMm != null ? ' (solver ' + r.solverErrMm.toFixed(2) + ' mm)' : '') + '.';
      cur = K.samplePath(sc2, anim, $('tjJoint').value); drawAll(); if (shownInView) showInViewport();
    }, 'Đã kéo điểm quỹ đạo f' + f);
  };

  /* ---------- refresh / hook ---------- */
  function refresh() {
    fillJointSelect(); fillCmpSelects();
    if (S.anim && cur) { try { cur = K.samplePath(S.target, S.anim, cur.spec); } catch (e) { cur = null; } }
    preview = null;
    drawAll();
  }
  if (S.onTarget) S.onTarget.push(refresh);
  if (S.onAnim) S.onAnim.push(() => { cur = null; preview = null; ghostOn = false; ghostData = []; refresh(); });
  if (S.hooks) S.hooks.push(() => { if (cur) drawAll(); if (ghostOn && frameK() !== _lastGhostFrame) updateGhosts(); });
  refresh();

  A.TRAJ_UI = { refresh, panel,
    showPath: showInViewport, clearOverlay: hideFromViewport,
    current: () => cur };
})();
