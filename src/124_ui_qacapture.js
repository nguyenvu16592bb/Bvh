"use strict";
/* 124_ui_qacapture.js — panel Frame Capture (QA Phase 10) · Đội 13, CaRông.
   Tab + pane (mẫu 122_ui_perf.js), không sửa shell. Mọi nút gọi toán thật của
   123_qacapture.js trên clip thật (S.anim) + chụp PNG thật bằng VIEW.snapshot().

   CÁCH CHỤP THẬT TRONG TRÌNH DUYỆT (mỗi shot):
   S.frame = f → áp view (VIEW.setView) + overlay (skeleton → VIEW.overlay.lines,
   wireframe → VIEW.opts.wire, silhouette → VIEW.opts.flat — xem ghi chú dưới)
   → VIEW.draw() → chờ 2 rAF (đợi render xong) → VIEW.snapshot() = PNG dataURL.
   Thanh tiến trình có % + nút Dừng (cancel). Ảnh giữ trong bộ nhớ (captured[])
   để xem lại / làm contact sheet; tải xuống bằng <a download> tên phẳng
   <clip>_frame_0001.png (trình duyệt không ghi được cây thư mục theo spec —
   metadata JSON ghi đủ đường dẫn đích Project/QA/...).

   GHI RÕ:
   · Silhouette: viewport custom không có render pass mask riêng; opts.flat chỉ
     là flat-shading → ảnh "silhouette" ở đây là xấp xỉ (nền đen + flat), mask
     alpha thật CHƯA CÓ — nút vẫn chụp nhưng ghi rõ trong metadata + panel.
   · Gửi sang Python Test Suite: Phase 11 chưa có runner → nút chỉ tạo payload
     JSON để tải về, báo rõ "chưa gửi được".
   · Mobile 390px: nút min-height 40px, hàng cuộn ngang, ảnh thumb co lại.
   Mount cho đội tích hợp: file tự mount khi nạp (sau 123). API:
   window.BVHAPP.QACAP_UI = { refresh, captureCurrent, captureRange, makeContactSheet,
     downloadMetadata, sendToTestSuite, captured, panel }. */
(() => {
  const A = window.BVHAPP; if (!A || !A.QACAP) return;
  const S = A.S; if (!S) return;
  const K = A.QACAP;
  const $ = id => document.getElementById(id);
  if ($('p-qacap')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const log = A.log || function () { console.log.apply(console, arguments); };
  const status = A.status || function (m) { log(m); };
  const esc = s => A.esc ? A.esc(s) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

  const css = document.createElement('style'); css.textContent = `
#p-qacap .row{flex-wrap:wrap}
#p-qacap .qabtn{min-height:40px}
#p-qacap select,#p-qacap input[type=number],#p-qacap input[type=text]{max-width:150px}
#p-qacap .qagrid{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font:12px var(--mono)}
#p-qacap .qagrid b{text-align:right}
#p-qacap .thumbs{display:flex;gap:6px;overflow-x:auto;padding:4px 0}
#p-qacap .thumbs figure{margin:0;flex:0 0 auto;text-align:center}
#p-qacap .thumbs img{width:120px;height:90px;object-fit:contain;background:#0d1117;border:1px solid var(--line,#2a3140);border-radius:4px}
#p-qacap .thumbs figcaption{font:11px var(--mono);color:var(--mut,#8a93a6)}
#p-qacap progress{width:100%;height:10px}
@media (max-width:480px){ #p-qacap{padding:6px} #p-qacap .thumbs img{width:96px;height:72px} }`;
  document.head.appendChild(css);

  const btn = document.createElement('button');
  btn.dataset.t = 'qacap'; btn.textContent = 'QA Capture';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-qacap';
  pane.innerHTML = `
  <h3>📸 Frame Capture — QA Phase 10 (Đội 13)</h3>
  <div class="note">Chụp PNG thật từ viewport (VIEW.snapshot) theo workflow SPEC mục 1: Load → Select Clip → Set Range → Evaluate → Render → Capture → Metadata → Python Test Suite. Trình duyệt chỉ tải file phẳng xuống Downloads; metadata JSON ghi đủ đường dẫn đích <code>Project/QA/AnimationTests/&lt;Clip&gt;/...</code>.</div>
  <div class="qagrid" id="qaCapInfo"><span>Clip</span><b>—</b><span>Frame</span><b>—</b></div>
  <div class="row">
    <label>Chế độ <select id="qaCapMode">
      <option value="current">Frame hiện tại</option>
      <option value="all">Tất cả frame</option>
      <option value="range" selected>Khoảng frame</option>
      <option value="sampling">Auto sampling</option>
      <option value="batch">Batch (chia đợt)</option>
    </select></label>
    <label>Từ <input type="number" id="qaCapStart" value="0" min="0" style="width:70px"></label>
    <label>Đến <input type="number" id="qaCapEnd" value="60" min="0" style="width:70px"></label>
    <label>Bước <input type="number" id="qaCapStep" value="1" min="1" style="width:60px"></label>
    <label>Sampling <select id="qaCapSampling">
      <option value="every-k">mỗi k frame</option>
      <option value="count">N frame đều</option>
      <option value="keyframes">theo keyframe</option>
    </select></label>
    <label>k / N <input type="number" id="qaCapK" value="5" min="1" style="width:60px"></label>
    <label>Batch <input type="number" id="qaCapBatch" value="10" min="1" style="width:60px"></label>
  </div>
  <div class="row">
    <label>Góc quay <select id="qaCapView">
      <option value="persp">Perspective</option><option value="front">Front</option><option value="back">Back</option>
      <option value="left">Left</option><option value="right">Right</option><option value="top">Top</option><option value="bottom">Bottom</option>
    </select></label>
    <label><input type="checkbox" id="qaCapMultiView"> Nhiều góc (7 góc)</label>
    <label>Giai đoạn <select id="qaCapPhase">
      <option value="normal">Thường</option><option value="before">Before (trước sửa)</option><option value="after">After (sau sửa)</option>
      <option value="physics-before">Before Physics</option><option value="physics-after">After Physics</option>
      <option value="repair-before">Before AI Repair</option><option value="repair-after">After AI Repair</option>
    </select></label>
  </div>
  <div class="row">
    <span>Overlay:</span>
    <label><input type="checkbox" id="qaOvSkel" checked> Skeleton</label>
    <label><input type="checkbox" id="qaOvWire"> Wireframe</label>
    <label><input type="checkbox" id="qaOvSil"> Silhouette*</label>
    <label><input type="checkbox" id="qaOvGround"> Ground Contact</label>
    <label><input type="checkbox" id="qaOvCom"> Center of Mass</label>
    <label><input type="checkbox" id="qaOvTraj"> Trajectory</label>
  </div>
  <div class="note">* Silhouette: viewport chưa có render pass mask riêng — dùng chế độ flat (opts.flat) làm xấp xỉ, ghi rõ trong metadata. Wireframe dùng VIEW.opts.wire thật.</div>
  <div class="row">
    <button class="btn sec qabtn" id="qaCapShot">📷 Chụp frame hiện tại</button>
    <button class="btn qabtn" id="qaCapRun">▶ Chụp theo khoảng</button>
    <button class="btn sec qabtn" id="qaCapStop" disabled>Dừng</button>
    <button class="btn sec qabtn" id="qaCapMeta">⬇ Metadata JSON</button>
    <button class="btn sec qabtn" id="qaCapSheet">▦ Contact Sheet</button>
    <button class="btn sec qabtn" id="qaCapSend">🐍 Gửi Python Test Suite</button>
    <button class="btn sec qabtn" id="qaCapClear">Xoá ảnh đã chụp</button>
  </div>
  <progress id="qaCapProg" value="0" max="100" style="display:none"></progress>
  <div class="note" id="qaCapStatus">Chưa chụp. Chọn clip rồi bấm "Chụp theo khoảng".</div>
  <div class="thumbs" id="qaCapThumbs"></div>`;
  tabs.parentNode.appendChild(pane);

  const captured = []; // {item (plan), dataUrl, pngBytes}
  let plan = null, cancelFlag = false, running = false;

  function needAnim() {
    const sc = S.target;
    if (!sc) { status('Chưa có rig'); return null; }
    if (!S.anim) { status('Chưa có clip'); return null; }
    return sc;
  }
  function curFrame() { return S.anim ? Math.max(0, Math.min(S.anim.n - 1, Math.round(S.frame))) : 0; }
  function overlays() {
    const o = [];
    if ($('qaOvSkel').checked) o.push('skeleton');
    if ($('qaOvWire').checked) o.push('wireframe');
    if ($('qaOvSil').checked) o.push('silhouette');
    if ($('qaOvGround').checked) o.push('ground');
    if ($('qaOvCom').checked) o.push('com');
    if ($('qaOvTraj').checked) o.push('trajectory');
    return o;
  }
  function raf2() {
    return new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
  }
  function download(name, href) {
    const a = document.createElement('a');
    a.href = href; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => document.body.removeChild(a), 500);
  }
  function refreshInfo() {
    const g = $('qaCapInfo'); if (!g) return;
    const sc = S.target, anim = S.anim;
    const row = (k, v) => '<span>' + k + '</span><b>' + v + '</b>';
    g.innerHTML = row('Clip', anim ? esc(anim.name) + ' · ' + anim.n + 'f @' + anim.fps + 'fps' : '—')
      + row('Frame', anim ? curFrame() + ' / ' + (anim.n - 1) : '—')
      + row('Rig', sc ? sc.joints.length + ' khớp' : '—')
      + row('Đã chụp', captured.length + ' ảnh');
  }
  function renderThumbs() {
    const t = $('qaCapThumbs'); if (!t) return;
    t.innerHTML = captured.map((c, i) =>
      '<figure><img src="' + c.dataUrl + '" alt="frame ' + c.item.frame + '"><figcaption>f' + c.item.frame + ' · ' + esc(c.item.view) + '<br><a href="#" data-dl="' + i + '">tải PNG</a></figcaption></figure>'
    ).join('');
    t.querySelectorAll('[data-dl]').forEach(a => {
      a.onclick = ev => { ev.preventDefault(); const c = captured[+a.dataset.dl]; if (c) download(c.item.flatDownloadName, c.dataUrl); };
    });
  }
  function setStatus(m) { const el = $('qaCapStatus'); if (el) el.textContent = m; status(m); }

  // Áp overlay cho 1 shot rồi chụp. Trả {dataUrl} hoặc {error}.
  async function shootOne(sc, item) {
    const V = A.VIEW;
    if (!V || typeof V.snapshot !== 'function') return { error: 'VIEW.snapshot chưa có — không chụp được PNG' };
    const prevFrame = S.frame, prevPlaying = S.playing;
    const prevOpts = V.opts ? { wire: V.opts.wire, flat: V.opts.flat, mesh: V.opts.mesh } : null;
    const prevLines = V.overlay ? V.overlay.lines : null;
    const prevPoints = V.overlay ? V.overlay.points : null;
    try {
      S.playing = false; S.frame = item.frame;
      if (typeof V.setView === 'function') V.setView(item.view);
      const ov = item.overlays || [];
      if (V.overlay) {
        V.overlay.lines = [];
        V.overlay.points = [];
        if (ov.indexOf('skeleton') >= 0) {
          try { V.overlay.lines = K.skeletonLines(sc, S.anim, item.frame); } catch (e) { log('QACAP skeleton overlay lỗi:', e.message); }
        }
        if (ov.indexOf('trajectory') >= 0) {
          try {
            const tj = K.trajectoryLines(sc, S.anim, 'hips', Math.max(0, item.frame - 30), Math.min(S.anim.n - 1, item.frame + 30));
            for (let i = 0; i + 1 < tj.points.length; i++) {
              const a = tj.points[i], b = tj.points[i + 1];
              V.overlay.lines.push([[a[0], a[1], a[2], 1, 0.6, 0, 1], [b[0], b[1], b[2], 1, 0.6, 0, 1]]);
            }
          } catch (e) { log('QACAP trajectory overlay lỗi:', e.message); }
        }
        if (ov.indexOf('com') >= 0 && item.meta.pose && item.meta.pose.com) {
          const c = item.meta.pose.com;
          V.overlay.points.push([c[0], c[1], c[2], 1, 0.8, 0, 1]);
        }
        if (ov.indexOf('ground') >= 0 && item.meta.pose) {
          const g = item.meta.pose.ground;
          // Điểm tiếp xúc đất: vẽ tại cao độ 0 dưới mỗi bàn chân (lấy từ pose.bones theo role).
          const sk = A.SK || window.SK;
          if (sk) {
            const R = sk.roles(sc);
            for (const role of ['foot_L', 'foot_R']) {
              const j = R[role];
              if (j != null) {
                const bone = item.meta.pose.bones.find(b => b.joint === j);
                if (bone) V.overlay.points.push([bone.pos[0], 0.001, bone.pos[2], g[role] && g[role].contact ? 0 : 1, g[role] && g[role].contact ? 1 : 0.2, 0, 1]);
              }
            }
          }
        }
      }
      if (V.opts) {
        if (ov.indexOf('wireframe') >= 0) { V.opts.wire = true; V.opts.mesh = false; }
        if (ov.indexOf('silhouette') >= 0) { V.opts.flat = true; }
      }
      V.draw();
      await raf2();
      const url = V.snapshot();
      if (!url || url.indexOf('data:image/png') !== 0) return { error: 'snapshot() không trả PNG dataURL' };
      return { dataUrl: url };
    } finally {
      if (V.overlay) { V.overlay.lines = prevLines || []; V.overlay.points = prevPoints || []; }
      if (V.opts && prevOpts) { V.opts.wire = prevOpts.wire; V.opts.flat = prevOpts.flat; V.opts.mesh = prevOpts.mesh; }
      S.frame = prevFrame; S.playing = prevPlaying;
      V.draw();
    }
  }

  function buildPlan() {
    const sc = needAnim(); if (!sc) return null;
    const mode = $('qaCapMode').value;
    const opts = {
      mode,
      current: curFrame(),
      start: +$('qaCapStart').value || 0,
      end: +$('qaCapEnd').value || 0,
      step: +$('qaCapStep').value || 1,
      sampling: $('qaCapSampling').value,
      every: +$('qaCapK').value || 5,
      count: +$('qaCapK').value || 10,
      batchSize: +$('qaCapBatch').value || 10,
      phase: $('qaCapPhase').value,
      view: $('qaCapView').value,
      views: $('qaCapMultiView').checked ? ['persp', 'front', 'back', 'left', 'right', 'top', 'bottom'] : null,
      overlays: overlays(),
    };
    const p = K.buildCapturePlan(sc, S.anim, opts);
    if (!p.ok) { setStatus('Không lập được kế hoạch chụp: ' + p.error); return null; }
    return p;
  }

  async function captureRange() {
    if (running) return;
    const p = buildPlan(); if (!p) return;
    plan = p;
    running = true; cancelFlag = false;
    $('qaCapStop').disabled = false;
    $('qaCapRun').disabled = true;
    const prog = $('qaCapProg'); prog.style.display = 'block'; prog.value = 0;
    let done = 0, failed = 0;
    setStatus('Đang chụp ' + p.totalShots + ' ảnh (' + p.mode + ', ' + p.clip + ')… 0%');
    log('QACAP: bắt đầu chụp ' + p.totalShots + ' ảnh, clip ' + p.clip);
    for (let i = 0; i < p.frames.length; i++) {
      if (cancelFlag) { setStatus('Đã dừng ở ' + done + '/' + p.totalShots + ' ảnh.'); break; }
      const item = p.frames[i];
      try {
        const r = await shootOne(S.target, item);
        if (r.error) { failed++; log('QACAP shot lỗi f' + item.frame + ': ' + r.error); }
        else captured.push({ item, dataUrl: r.dataUrl });
      } catch (e) { failed++; log('QACAP shot lỗi f' + item.frame + ': ' + e.message); }
      done++;
      prog.value = Math.round(done / p.totalShots * 100);
      setStatus('Đang chụp… ' + done + '/' + p.totalShots + ' (' + prog.value + '%)' + (failed ? ' · lỗi ' + failed : ''));
      if (i % 5 === 4) renderThumbs();
    }
    renderThumbs(); refreshInfo();
    running = false;
    $('qaCapStop').disabled = true;
    $('qaCapRun').disabled = false;
    prog.style.display = 'none';
    const ok = captured.length;
    setStatus(cancelFlag
      ? 'Đã dừng: ' + ok + ' ảnh đã chụp, ' + failed + ' lỗi.'
      : 'Xong: ' + ok + '/' + p.totalShots + ' ảnh' + (failed ? ' · ' + failed + ' lỗi (xem log)' : '') + '. Bấm "Metadata JSON" để tải metadata, "Contact Sheet" để ghép ảnh.');
    log('QACAP: xong ' + ok + '/' + p.totalShots + ' ảnh, lỗi ' + failed);
  }

  function downloadMetadata() {
    if (!plan) { const p = buildPlan(); if (!p) return; plan = p; }
    const meta = {
      version: 1, tool: 'QACAP Frame Capture (Phase 10)',
      clip: plan.clip, mode: plan.mode, phase: plan.phase, views: plan.views,
      range: plan.range, totalShots: plan.totalShots, captured: captured.length,
      generatedAt: new Date().toISOString(),
      paths: plan.paths, storageNote: plan.storageNote,
      frames: plan.frames.map(it => it.meta),
    };
    const blob = new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    download(K.pathsFor(plan.clip).flatMetaName(plan.phase), url);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setStatus('Đã tải metadata JSON (' + plan.frames.length + ' frame, clip ' + plan.clip + '). Đường dẫn đích theo spec: ' + plan.paths.metadata);
  }

  async function makeContactSheet() {
    if (!captured.length) { setStatus('Chưa có ảnh nào — chụp trước rồi mới ghép contact sheet.'); return; }
    const spec = K.contactSheetSpec(captured.map(c => c.item), { clip: plan ? plan.clip : (S.anim && S.anim.name), cols: 6, cellW: 160, cellH: 120 });
    const cv = document.createElement('canvas');
    cv.width = spec.layout.width; cv.height = spec.layout.height;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#e8ecf3'; ctx.font = '12px monospace';
    for (let i = 0; i < captured.length; i++) {
      const cell = spec.layout.cells[i];
      const img = new Image();
      img.src = captured[i].dataUrl;
      try { await new Promise((res, rej) => { img.onload = res; img.onerror = rej; }); } catch (e) { continue; }
      ctx.drawImage(img, cell.x, cell.y, cell.w, cell.h);
      ctx.fillText('f' + captured[i].item.frame, cell.x + 2, cell.y + 12);
    }
    const url = cv.toDataURL('image/png');
    download((plan ? plan.clip : 'clip') + '_contact_sheet.png', url);
    setStatus('Đã tải contact sheet: ' + spec.layout.cols + ' cột × ' + spec.layout.rows + ' hàng, ' + captured.length + ' ảnh (' + cv.width + '×' + cv.height + ' px). Đích theo spec: ' + (plan ? plan.paths.contactSheet : 'Project/QA/AnimationTests/<Clip>/ContactSheet/'));
  }

  function sendToTestSuite() {
    if (!plan) { const p = buildPlan(); if (!p) return; plan = p; }
    const payload = K.buildTestPayload(plan);
    const r = K.submitToTestSuite(payload);
    if (r.ok) setStatus('Đã gửi sang Python Test Suite.');
    else {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      download((plan ? plan.clip : 'clip') + '_pytest_payload.json', url);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setStatus(r.error + ' Payload JSON đã tải về để chạy thủ công (rigclaude_test.py / Pyodide).');
    }
    log('QACAP submitToTestSuite:', r.ok ? 'OK' : r.error);
  }

  $('qaCapShot').onclick = async () => {
    const sc = needAnim(); if (!sc) return;
    const item = { frame: curFrame(), view: $('qaCapView').value, phase: $('qaCapPhase').value, overlays: overlays(),
      file: K.frameFileName(curFrame()), flatDownloadName: K.pathsFor(S.anim.name).flatName(curFrame()),
      meta: K.makeMetadata({ clip: S.anim.name, anim: S.anim, frame: curFrame(), phase: $('qaCapPhase').value, view: $('qaCapView').value, overlays: overlays(), pose: null }) };
    try { item.meta.pose = K.framePoseData(sc, S.anim, curFrame()); } catch (e) { log('QACAP pose lỗi:', e.message); }
    const r = await shootOne(sc, item);
    if (r.error) { setStatus('Chụp lỗi: ' + r.error); return; }
    captured.push({ item, dataUrl: r.dataUrl });
    renderThumbs(); refreshInfo();
    setStatus('Đã chụp frame ' + curFrame() + ' (' + item.view + ', ' + item.phase + '). Tổng ' + captured.length + ' ảnh.');
  };
  $('qaCapRun').onclick = captureRange;
  $('qaCapStop').onclick = () => { cancelFlag = true; };
  $('qaCapMeta').onclick = downloadMetadata;
  $('qaCapSheet').onclick = makeContactSheet;
  $('qaCapSend').onclick = sendToTestSuite;
  $('qaCapClear').onclick = () => { captured.length = 0; renderThumbs(); refreshInfo(); setStatus('Đã xoá ảnh đã chụp (chỉ trong bộ nhớ trang).'); };

  if (S.hooks) S.hooks.push(() => refreshInfo());
  refreshInfo();

  window.BVHAPP.QACAP_UI = {
    refresh: refreshInfo, captureCurrent: () => $('qaCapShot').click(), captureRange,
    makeContactSheet, downloadMetadata, sendToTestSuite,
    get captured() { return captured; }, get plan() { return plan; }, panel: pane,
  };
})();
