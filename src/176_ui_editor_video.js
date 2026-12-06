"use strict";
/* 176_ui_editor_video.js — giao diện tab "🎬 Motion Editor (§11 + §20)" (Đội 176)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 136_ui_videomocap.js).
   Mọi tính toán qua EDITORVIDEO (175) → TIMELINE (103) / SNAPSHOT (65) /
   QAVIDEO (131) / VIEWPORTPRO (101). Không sửa CaRong.html bằng tay.
   Pane đi theo luồng tab/pane thường trong aside — KHÔNG thêm panel
   full-height vào .cr-bottom (bẫy #7 audit).
   CHO ĐỘI TÍCH HỢP: window.BVHAPP.EDITORVIDEOUI = { mount(el), PANEL_ID,
   TAB_ID, TAB_LABEL, unmount } — mount(el) gắn pane vào 1 phần tử bất kỳ;
   nếu không gọi mount, module tự gắn tab vào #tabs như các tab khác.
   Loader CaRong: thêm 2 dòng vào NEW_MODULES trong build-carong.py:
     { file: "src/175_editor_video.js", key: "EDITORVIDEO", label: "Motion Editor — Video Overlay + 14-tab UI (logic)" },
     { file: "src/176_ui_editor_video.js", key: null, label: "UI Motion Editor" },
   (xem EDITORUI-REPORT.md § tích hợp). */
(() => {
  const A = window.BVHAPP; if (!A || !A.EDITORVIDEO) return;
  const X = A.EDITORVIDEO, S = A.S, $ = id => document.getElementById(id);
  const PANEL_ID = X.PANEL_ID, TAB_ID = X.TAB_ID, TAB_LABEL = X.TAB_LABEL;
  if ($(PANEL_ID)) return;
  const esc = A.esc;

  /* ---- trạng thái phiên (undo riêng cho trạng thái editor, không đụng undo clip) ---- */
  const ov = X.createOverlayState();
  const sp = X.createSplitState();
  const zm = X.createZoomState(7);
  const pn = X.createPanelState();
  X.loadPanelState(pn);
  const undo = X.createEditorUndo();
  let videoAbort = null, sbsAbort = null, syncHookOn = false;
  const editorState = () => ({ overlay: ov, split: sp, zoom: { pxPerFrame: zm.pxPerFrame }, panel: { width: pn.width, height: pn.height, docked: pn.docked } });
  const pushUndo = label => undo.push(label, editorState());
  const applyEditorState = st => {
    if (!st) return;
    if (st.overlay) { const o = st.overlay; X.setOverlayOpts(ov, o); if (o.src !== undefined) ov.src = o.src; if (o.name !== undefined) ov.name = o.name; }
    if (st.split) { sp.mode = st.split.mode; sp.split = st.split.split; }
    if (st.zoom) X.zoomTo(zm, st.zoom.pxPerFrame);
    if (st.panel) { pn.width = st.panel.width; pn.height = st.panel.height; pn.docked = st.panel.docked; }
    X.applySplitView(ov, sp);
    syncOverlayInputs(); drawMiniTimeline(); syncPanelUI();
  };

  function paneHTML() {
    const specBtns = X.specTabs().map(t =>
      '<button type="button" class="btn sec" data-spec="' + t.id + '" title="' + esc(t.note) + '">' + esc(t.label) + '</button>').join('');
    return `
  <h3>🎬 Motion Editor (§11 + §20)</h3>
  <div class="note" style="border-left:3px solid #c60"><b>⚠ Giới hạn:</b> video overlay chỉ là <b>ảnh tham chiếu để đối chiếu dáng</b> — không sửa clip, không ghi đè file video gốc. 3D từ 1 camera chỉ là <b>ước tính</b> (gắn depthMode ở tab Video Mocap). Ngón tay là procedural-overlay, không phải mocap ngón. Mọi tác vụ nặng đều có thanh tiến trình + nút hủy.</div>

  <h3>1 · 14 tab spec (§20) — điều hướng, không đổi tên tab cũ</h3>
  <div class="note">19 tab hiện có giữ nguyên ID + tên. 14 tab spec dưới đây chỉ là <b>lớp điều hướng</b>: bấm 1 tab spec → mở đúng tab đã có (13 tab) hoặc ở lại pane này (Animation Editor). Không có tab nào bị xóa/đổi tên.</div>
  <div class="btns" id="edSpecNav">${specBtns}</div>
  <div class="mono" id="edSpecOut">—</div>

  <h3>2 · Video overlay trực tiếp trong editor (§11)</h3>
  <div class="row"><input type="file" id="edVideoFile" accept="video/*,.mkv,.avi" style="flex:1">
    <button class="btn sec" id="edOvClear">✕ Gỡ video</button></div>
  <div class="prog" style="display:none" id="edOvProgWrap"><i id="edOvProg" style="display:block;height:6px;background:var(--acc,#4a90e2);width:0%"></i></div>
  <div class="row"><button class="btn" id="edOvToggle">▶ Bật overlay (X)</button>
    <button class="btn sec" id="edOvCancel" style="display:none">■ Hủy đọc video</button>
    <span class="mono" id="edOvInfo">chưa có video</span></div>
  <div class="row"><label>Độ mờ</label><input type="range" id="edOvOpacity" min="0" max="100" value="55" style="flex:1"><span class="mono" id="edOvOpacityN">55%</span>
    <label>Tỉ lệ</label><input type="range" id="edOvScale" min="20" max="200" value="80" style="flex:1"><span class="mono" id="edOvScaleN">80%</span></div>
  <div class="row"><label>X</label><input type="range" id="edOvX" min="0" max="100" value="50" style="flex:1"><span class="mono" id="edOvXN">50%</span>
    <label>Y</label><input type="range" id="edOvY" min="0" max="100" value="50" style="flex:1"><span class="mono" id="edOvYN">50%</span>
    <label><input type="checkbox" id="edOvFlip"> Lật gương</label></div>
  <div class="row"><label>Đồng bộ</label><select id="edOvSync" style="flex:1">
    <option value="video-follows-clip" selected>Video chạy theo frame clip</option>
    <option value="clip-follows-video">Clip chạy theo video (khi bấm đồng bộ)</option>
    <option value="off">Tắt đồng bộ</option></select>
    <button class="btn sec" id="edOvSyncNow">⇄ Đồng bộ ngay</button></div>
  <div class="row"><label>Lệch frame</label><input type="number" id="edOvOffset" value="0" step="1" style="max-width:70px" title="video frame = clip frame + offset">
    <label>FPS video</label><input type="number" id="edOvVideoFps" value="30" min="1" max="240" style="max-width:64px">
    <span class="mono" id="edOvSyncOut">—</span></div>
  <div id="edOvOut"></div>

  <h3>3 · Split-view + side-by-side (§11)</h3>
  <div class="row"><button class="btn sec" id="edSplitToggle">◫ Bật split-view (I)</button>
    <label>Chia</label><input type="range" id="edSplitRange" min="10" max="90" value="50" style="flex:1"><span class="mono" id="edSplitN">50% | 50%</span></div>
  <div class="note">Split-view: nửa trái = video tham chiếu, nửa phải = viewport 3D (canvas hiện có). Kéo vạch cam ở giữa viewport để đổi tỉ lệ. Tắt split-view để về overlay căn giữa (§2).</div>
  <div class="row"><button class="btn" id="edSbsCap">📸 Chụp so sánh video ↔ 3D (S)</button>
    <button class="btn sec" id="edSbsCancel" style="display:none">■ Hủy ghép</button></div>
  <div class="prog" style="display:none" id="edSbsProgWrap"><i id="edSbsProg" style="display:block;height:6px;background:var(--acc,#4a90e2);width:0%"></i></div>
  <div id="edSbsOut"></div>
  <div class="row"><img id="edSbsImg" alt="Ảnh so sánh video và 3D" style="display:none;max-width:100%;border:1px solid var(--line,#2a3140);border-radius:6px"></div>

  <h3>4 · Timeline zoom (§11 — mở rộng 104, chỉ thêm)</h3>
  <div class="note">Zoom chỉ áp cho strip dưới đây. Dope Sheet / Graph Editor của tab Timeline (104) giữ PXF = 7 cố định — không đổi hành vi cũ. Bấm vào strip để tua frame; lăn chuột để zoom.</div>
  <div class="row"><label>Khớp</label><select id="edZoomJoint" style="flex:1;min-width:120px"></select>
    <label>Kênh</label><select id="edZoomCh"><option value="r">Xoay</option><option value="t">Vị trí</option><option value="s">Tỉ lệ</option></select></div>
  <div style="overflow-x:auto;max-width:100%"><canvas id="edZoomCv" width="800" height="90" style="display:block;background:#0d1117;border:1px solid var(--line,#2a3140);border-radius:6px;touch-action:none"></canvas></div>
  <div class="row"><button class="btn sec" id="edZoomOut">− Zoom</button><button class="btn sec" id="edZoomIn">+ Zoom</button>
    <button class="btn sec" id="edZoomFit">Vừa khung (0)</button>
    <input type="range" id="edZoomRange" min="2" max="40" step="0.5" value="7" style="flex:1">
    <span class="mono" id="edZoomInfo">7.0 px/frame</span></div>

  <h3>5 · Panel: dock / undock + kéo-resize (§20)</h3>
  <div class="row"><button class="btn sec" id="edDockToggle">⧉ Undock panel (N)</button>
    <button class="btn sec" id="edUndo">↩ Hoàn tác trạng thái</button><button class="btn sec" id="edRedo">↪ Làm lại</button>
    <span class="mono" id="edPanelSize">400px · docked</span></div>
  <div class="note">Giới hạn (ghi rõ): khi <b>docked</b>, bề rộng pane bị cột aside (400px) chặn nên kéo-resize chỉ đổi được chiều rộng khi <b>undocked</b> (panel nổi kiểu .cr-float, góc phải trên). Chiều cao docked là auto theo nội dung — không ép full-height vào .cr-bottom.</div>
  <div id="edResizeGrip" title="Kéo để đổi kích thước panel" style="height:14px;cursor:nwse-resize;text-align:right;color:var(--mut,#8a93a6);font-size:11px;user-select:none">⤢ kéo-resize</div>

  <h3>6 · Phím tắt tập trung (§20)</h3>
  <div class="row"><button class="btn sec" id="edKeysBtn">⌨ Bảng phím tắt (?)</button>
    <span class="note" style="flex:1">Phím tắt mới chỉ chạy khi pane này đang mở (trừ ? và Esc). Handler cũ không bị gỡ/sửa.</span></div>
  <div id="edKeysHelp" style="display:none;position:fixed;left:50%;top:8%;transform:translateX(-50%);width:min(680px,94vw);max-height:80vh;overflow:auto;background:var(--panel,#141821);border:1px solid var(--line,#2a3140);border-radius:10px;z-index:60;padding:12px 14px;box-shadow:0 8px 30px rgba(0,0,0,.5)">
    <div class="row"><b>⌨ Phím tắt — Motion Editor + trang cũ</b><span style="flex:1"></span><button class="btn sec" id="edKeysClose">✕ Đóng (Esc)</button></div>
    <div id="edKeysBody"></div>
  </div>

  <h3>7 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="edSelf">✓ Chạy tự kiểm (EDITORVIDEO.selfCheck)</button></div>
  <div class="mono" id="edSelfOut" style="white-space:pre-wrap"></div>`;
  }

  const out = (id, h) => { const el = $(id); if (el) el.innerHTML = h; };
  const show = (id, on) => { const el = $(id); if (el) el.style.display = on ? '' : 'none'; };

  function syncOverlayInputs() {
    const set = (id, v) => { const el = $(id); if (el) el.value = v; };
    const setT = (id, t) => { const el = $(id); if (el) el.textContent = t; };
    set('edOvOpacity', Math.round(ov.opacity * 100)); setT('edOvOpacityN', Math.round(ov.opacity * 100) + '%');
    set('edOvScale', Math.round(ov.scale * 100)); setT('edOvScaleN', Math.round(ov.scale * 100) + '%');
    set('edOvX', ov.x); setT('edOvXN', ov.x + '%');
    set('edOvY', ov.y); setT('edOvYN', ov.y + '%');
    const fl = $('edOvFlip'); if (fl) fl.checked = ov.flip;
    set('edOvSync', ov.sync); set('edOvOffset', ov.offsetFrames); set('edOvVideoFps', ov.videoFps);
    const tg = $('edOvToggle'); if (tg) tg.textContent = ov.enabled ? '❚❚ Tắt overlay (X)' : '▶ Bật overlay (X)';
    const st = $('edSplitToggle'); if (st) st.textContent = sp.mode === 'split' ? '◫ Tắt split-view (I)' : '◫ Bật split-view (I)';
    set('edSplitRange', Math.round(sp.split * 100));
    setT('edSplitN', Math.round(sp.split * 100) + '% | ' + Math.round((1 - sp.split) * 100) + '%');
    set('edZoomRange', zm.pxPerFrame); setT('edZoomInfo', X.zoomLabel(zm));
    const dk = $('edDockToggle'); if (dk) dk.textContent = pn.docked ? '⧉ Undock panel (N)' : '⧉ Dock panel (N)';
  }
  function syncPanelUI() {
    const pane = $(PANEL_ID);
    if (pane && !pn.docked) pane.style.width = pn.width + 'px';
    if (pane && pn.docked) pane.style.width = '';
    const el = $('edPanelSize'); if (el) el.textContent = pn.width + 'px · ' + (pn.docked ? 'docked' : 'undocked (nổi)');
  }
  function refreshOverlayStatus() {
    const el = $('edOvInfo');
    if (!el) return;
    el.textContent = ov.src
      ? (ov.name || 'video') + ' · ' + ov.videoW + '×' + ov.videoH + ' · ' + ov.durationSec.toFixed(2) + 's · ' + (ov.enabled ? 'overlay BẬT' : 'overlay tắt')
      : 'chưa có video';
  }

  /* ---------- mini-timeline canvas ---------- */
  function fillZoomJoints() {
    const sel = $('edZoomJoint'); if (!sel) return;
    const sc = S.target;
    if (!sc) { sel.innerHTML = '<option value="">(chưa có rig)</option>'; return; }
    const R = (A.SK && A.SK.roles) ? A.SK.roles(sc) : {};
    sel.innerHTML = sc.joints.map(j => {
      const role = Object.keys(R).find(r => R[r] === j);
      return '<option value="' + j + '">' + esc(sc.nodes[j].name) + (role ? ' (' + role + ')' : '') + '</option>';
    }).join('');
    const hips = R.hips != null ? R.hips : sc.joints[0];
    sel.value = String(hips);
  }
  function drawMiniTimeline() {
    const cv = $('edZoomCv'); if (!cv) return;
    const ctx = cv.getContext('2d');
    const anim = S.anim;
    const W = cv.parentNode ? Math.max(320, cv.parentNode.clientWidth - 4) : 800;
    const H = 90;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, W, H);
    if (!anim) { ctx.fillStyle = '#8a93a6'; ctx.font = '12px sans-serif'; ctx.fillText('Chưa có clip — mở nhân vật / tạo clip ở tab Timeline.', 8, 46); return; }
    const x0 = 8;
    const Xf = f => X.frameToX(f, zm, x0);
    const data = X.miniTimelineData(anim, $('edZoomJoint') ? +$('edZoomJoint').value : null, $('edZoomCh') ? $('edZoomCh').value : 'r');
    // thước frame
    ctx.fillStyle = '#8a93a6'; ctx.font = '10px monospace';
    const step = Math.max(1, Math.round(data.frames / Math.max(1, Math.floor(W / 60))));
    for (let f = 0; f < data.frames; f += step) { ctx.fillRect(Xf(f), 20, 1, 8); ctx.fillText(String(f), Xf(f) + 2, 18); }
    // markers
    for (const m of data.markers) {
      ctx.fillStyle = m.color || '#f5a623';
      ctx.beginPath(); ctx.moveTo(Xf(m.f), 30); ctx.lineTo(Xf(m.f) + 5, 38); ctx.lineTo(Xf(m.f) - 5, 38); ctx.fill();
    }
    // keys của khớp đang chọn
    ctx.fillStyle = '#4a90e2';
    for (const k of data.keys) {
      ctx.beginPath(); ctx.moveTo(Xf(k.f), 52); ctx.lineTo(Xf(k.f) + 5, 58); ctx.lineTo(Xf(k.f), 64); ctx.lineTo(Xf(k.f) - 5, 58); ctx.fill();
    }
    // playhead
    const f = S.anim ? Math.max(0, Math.min(S.anim.n - 1, Math.round(S.frame))) : 0;
    ctx.strokeStyle = '#e5484d'; ctx.beginPath(); ctx.moveTo(Xf(f), 0); ctx.lineTo(Xf(f), H); ctx.stroke();
    ctx.fillStyle = '#8a93a6'; ctx.font = '10px monospace';
    ctx.fillText(data.name + ' · ' + data.frames + 'f @' + data.fps + 'fps · ' + data.keys.length + ' key (khớp đang chọn) · ' + data.markers.length + ' marker · ' + X.zoomLabel(zm), 8, H - 6);
    cv._geom = { x0: x0, W: W };
  }

  function bind(root) {
    /* ---- 1 · 14 tab spec ---- */
    $('edSpecNav').onclick = e => {
      const b = e.target.closest('[data-spec]'); if (!b) return;
      const r = X.resolveSpecTab(b.dataset.spec);
      if (!r.ok) { out('edSpecOut', 'Lỗi: ' + esc(r.error)); return; }
      if (r.isNewHome) {
        out('edSpecOut', 'Tab spec <b>' + esc(r.label) + '</b> → ở lại pane này (Animation Editor — nhà mới).');
        const h = root.querySelector('h3:nth-of-type(2)'); if (h) h.scrollIntoView();
        return;
      }
      const btn = document.querySelector('#tabs button[data-t="' + r.target + '"]');
      if (btn) {
        btn.click();
        out('edSpecOut', 'Tab spec <b>' + esc(r.label) + '</b> → đã mở tab <b>' + esc(r.target) + '</b> (giữ nguyên ID + tên cũ).');
      } else {
        out('edSpecOut', 'Tab spec <b>' + esc(r.label) + '</b> → tab đích <b>' + esc(r.target) + '</b> KHÔNG CÓ trong trang này (module chưa nạp) — không mở được, không tạo tab giả.');
      }
    };

    /* ---- 2 · video overlay ---- */
    $('edVideoFile').addEventListener('change', async e => {
      const f = e.target.files[0]; if (!f) return;
      if (videoAbort) videoAbort.abort();
      videoAbort = new AbortController();
      show('edOvProgWrap', true); show('edOvCancel', true);
      const setProg = (done, total) => { const el = $('edOvProg'); if (el) el.style.width = Math.round(done / total * 100) + '%'; };
      try {
        const r = await X.loadVideoFile(f, setProg, videoAbort.signal);
        if (!r.ok) {
          out('edOvOut', r.cancelled ? 'Đã hủy đọc video.' : 'Lỗi: ' + esc(r.reason || 'không rõ'));
          show('edOvProgWrap', false); show('edOvCancel', false);
          return;
        }
        pushUndo('nạp video overlay');
        ov.src = r.url; ov.name = r.name; ov.videoW = r.meta.width; ov.videoH = r.meta.height;
        ov.durationSec = r.meta.durationSec; ov.enabled = true;
        X.setOverlayOpts(ov, { clipFps: S.anim ? S.anim.fps : 30 });
        const ar = X.applyVideoOverlay(ov);
        out('edOvOut', 'Đã nạp video <b>' + esc(r.name) + '</b> ' + r.meta.width + '×' + r.meta.height + ' · ' + r.meta.durationSec.toFixed(2) + 's'
          + (r.warns && r.warns.length ? '<br>⚠ ' + esc(r.warns.join('; ')) : '')
          + '<br>' + esc(r.note || '') + (ar.ok ? '' : '<br>⚠ ' + esc(ar.reason || '')));
        if (!syncHookOn) { const hr = X.installSyncHook(() => ov); syncHookOn = !!hr.ok; }
        refreshOverlayStatus(); syncOverlayInputs();
      } catch (err) {
        out('edOvOut', 'Lỗi đọc video: ' + esc(err.message));
      } finally {
        show('edOvProgWrap', false); show('edOvCancel', false);
        const el = $('edOvProg'); if (el) el.style.width = '0%';
      }
    });
    $('edOvCancel').onclick = () => { if (videoAbort) videoAbort.abort(); };
    $('edOvClear').onclick = () => {
      pushUndo('gỡ video overlay');
      X.clearVideoOverlay(ov);
      X.applySplitView(ov, sp);
      out('edOvOut', 'Đã gỡ video overlay (file gốc không bị đụng).');
      refreshOverlayStatus(); syncOverlayInputs();
    };
    $('edOvToggle').onclick = () => {
      if (!ov.src) { out('edOvOut', 'Chưa có video — chọn file video trước.'); return; }
      pushUndo(ov.enabled ? 'tắt overlay' : 'bật overlay');
      X.setOverlayOpts(ov, { enabled: !ov.enabled });
      X.applySplitView(ov, sp);
      refreshOverlayStatus(); syncOverlayInputs();
    };
    const bindRange = (id, fn) => { const el = $(id); if (el) el.addEventListener('input', () => fn(+el.value)); };
    bindRange('edOvOpacity', v => { X.setOverlayOpts(ov, { opacity: v / 100 }); $('edOvOpacityN').textContent = v + '%'; X.applySplitView(ov, sp); });
    bindRange('edOvScale', v => { X.setOverlayOpts(ov, { scale: v / 100 }); $('edOvScaleN').textContent = v + '%'; X.applySplitView(ov, sp); });
    bindRange('edOvX', v => { X.setOverlayOpts(ov, { x: v }); $('edOvXN').textContent = v + '%'; X.applySplitView(ov, sp); });
    bindRange('edOvY', v => { X.setOverlayOpts(ov, { y: v }); $('edOvYN').textContent = v + '%'; X.applySplitView(ov, sp); });
    $('edOvFlip').onchange = e => { pushUndo('lật overlay'); X.setOverlayOpts(ov, { flip: e.target.checked }); X.applySplitView(ov, sp); };
    $('edOvSync').onchange = e => { X.setOverlayOpts(ov, { sync: e.target.value }); out('edOvSyncOut', 'Đồng bộ: ' + esc(e.target.value)); };
    $('edOvOffset').onchange = e => { X.setOverlayOpts(ov, { offsetFrames: +e.target.value || 0 }); };
    $('edOvVideoFps').onchange = e => { X.setOverlayOpts(ov, { videoFps: +e.target.value || 30 }); };
    $('edOvSyncNow').onclick = () => {
      if (!ov.src) { out('edOvSyncOut', 'Chưa có video.'); return; }
      const el = X.getVideoEl();
      if (ov.sync === 'clip-follows-video') {
        const r = X.syncClipToVideo(el, ov);
        if (r.ok && S.anim) { S.playing = false; S.frame = X.clampFrame(r.frame, S.anim.n); out('edOvSyncOut', 'Clip đã tua tới frame ' + r.frame + ' theo video (' + r.timeSec + 's).'); }
        else out('edOvSyncOut', 'Lỗi: ' + esc(r.reason || 'không rõ'));
      } else {
        const r = X.syncVideoToClip(el, S.anim ? Math.round(S.frame) : 0, ov);
        out('edOvSyncOut', r.ok ? 'Video đã tua tới ' + r.timeSec + 's theo frame clip ' + r.frame + '.' : 'Lỗi: ' + esc(r.reason || 'không rõ'));
      }
    };

    /* ---- 3 · split-view + side-by-side ---- */
    const applySplit = () => { const r = X.applySplitView(ov, sp); syncOverlayInputs(); return r; };
    $('edSplitToggle').onclick = () => {
      if (!ov.src) { out('edSbsOut', 'Chưa có video — chọn file video ở §2 trước.'); return; }
      pushUndo(sp.mode === 'split' ? 'tắt split-view' : 'bật split-view');
      X.setSplitMode(sp, sp.mode === 'split' ? 'overlay' : 'split');
      const r = applySplit();
      out('edSbsOut', sp.mode === 'split'
        ? 'Split-view BẬT: video | 3D (kéo vạch cam ở giữa viewport để đổi tỉ lệ).' + (r.ok ? '' : ' ⚠ ' + esc(r.reason || ''))
        : 'Split-view tắt — về overlay căn giữa.');
    };
    bindRange('edSplitRange', v => { X.setSplit(sp, v / 100); $('edSplitN').textContent = v + '% | ' + (100 - v) + '%'; if (sp.mode === 'split') applySplit(); });
    // kéo divider trực tiếp trên viewport
    const hookDivider = () => {
      const dv = X.ensureDividerEl();
      if (!dv || dv._edHooked) return;
      dv._edHooked = true;
      let drag = null;
      dv.addEventListener('pointerdown', e => { e.preventDefault(); try { dv.setPointerCapture(e.pointerId); } catch (err) {} drag = { x: e.clientX }; });
      dv.addEventListener('pointermove', e => {
        if (!drag) return;
        const vp = dv.parentNode; if (!vp) return;
        const r = vp.getBoundingClientRect();
        X.setSplit(sp, (e.clientX - r.left) / r.width);
        $('edSplitRange').value = Math.round(sp.split * 100);
        $('edSplitN').textContent = Math.round(sp.split * 100) + '% | ' + Math.round((1 - sp.split) * 100) + '%';
        applySplit();
      });
      const end = () => { drag = null; };
      dv.addEventListener('pointerup', end); dv.addEventListener('pointercancel', end);
    };
    $('edSbsCap').onclick = async () => {
      if (!ov.src) { out('edSbsOut', 'Chưa có video — chọn file video ở §2 trước.'); return; }
      const vid = X.getVideoEl();
      const vf = X.captureVideoFrame(vid);
      if (!vf.ok) { out('edSbsOut', 'Không chụp được frame video: ' + esc(vf.reason)); return; }
      const vs = X.viewportSnapshot();
      if (!vs.ok) { out('edSbsOut', 'Không chụp được viewport: ' + esc(vs.reason)); return; }
      if (sbsAbort) sbsAbort.abort();
      sbsAbort = new AbortController();
      show('edSbsProgWrap', true); show('edSbsCancel', true);
      const el = $('edSbsProg'); if (el) el.style.width = '40%';
      try {
        const r = await X.composeEditorSideBySide(vf.url, vs.url, 'Video f' + (S.anim ? Math.round(S.frame) : 0), 'Viewport 3D f' + (S.anim ? Math.round(S.frame) : 0), sbsAbort.signal);
        if (el) el.style.width = '100%';
        if (!r.ok) { out('edSbsOut', r.cancelled ? 'Đã hủy ghép ảnh.' : 'Ghép side-by-side lỗi: ' + esc(r.reason || 'không rõ')); return; }
        const img = $('edSbsImg');
        img.src = r.url; img.style.display = '';
        out('edSbsOut', 'Đã ghép side-by-side ' + r.width + '×' + r.height + ' (trái: frame video, phải: viewport 3D, cùng frame ' + (S.anim ? Math.round(S.frame) : 0) + ').');
      } catch (err) {
        out('edSbsOut', 'Lỗi ghép side-by-side: ' + esc(err.message));
      } finally {
        show('edSbsProgWrap', false); show('edSbsCancel', false);
        if (el) el.style.width = '0%';
      }
    };
    $('edSbsCancel').onclick = () => { if (sbsAbort) sbsAbort.abort(); };

    /* ---- 4 · timeline zoom ---- */
    const zoomRefresh = () => { $('edZoomRange').value = zm.pxPerFrame; $('edZoomInfo').textContent = X.zoomLabel(zm); drawMiniTimeline(); };
    $('edZoomIn').onclick = () => { X.zoomIn(zm); zoomRefresh(); };
    $('edZoomOut').onclick = () => { X.zoomOut(zm); zoomRefresh(); };
    $('edZoomFit').onclick = () => { if (S.anim) X.zoomFit(zm, S.anim.n, ($('edZoomCv').parentNode || {}).clientWidth || 800); zoomRefresh(); };
    $('edZoomRange').addEventListener('input', e => { X.zoomTo(zm, +e.target.value); zoomRefresh(); });
    $('edZoomJoint').onchange = drawMiniTimeline;
    $('edZoomCh').onchange = drawMiniTimeline;
    const cv = $('edZoomCv');
    cv.addEventListener('pointerdown', e => {
      if (!S.anim) return;
      const g = cv._geom || { x0: 8 };
      const r = cv.getBoundingClientRect();
      const f = X.xToFrame(e.clientX - r.left, zm, g.x0);
      S.playing = false; S.frame = X.clampFrame(f, S.anim.n);
      drawMiniTimeline();
    });
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.deltaY < 0) X.zoomIn(zm); else X.zoomOut(zm);
      zoomRefresh();
    }, { passive: false });
    if (S.hooks) S.hooks.push(() => { if ($(PANEL_ID) && $(PANEL_ID).classList.contains('on')) drawMiniTimeline(); });
    if (S.onAnim) S.onAnim.push(() => { fillZoomJoints(); drawMiniTimeline(); });
    if (S.onTarget) S.onTarget.push(() => { fillZoomJoints(); drawMiniTimeline(); });
    fillZoomJoints();

    /* ---- 5 · panel dock/undock + resize + undo trạng thái ---- */
    $('edDockToggle').onclick = () => {
      const pane = $(PANEL_ID); if (!pane) return;
      pushUndo(pn.docked ? 'undock panel' : 'dock panel');
      if (pn.docked) { X.undockPanel(pn); X.floatPanel(pane, pn); }
      else { X.dockPanel(pn); X.dockPanelEl(pane); }
      X.savePanelState(pn);
      syncPanelUI(); syncOverlayInputs();
    };
    X.makePanelResizable($(PANEL_ID), $('edResizeGrip'), pn, () => syncPanelUI());
    $('edUndo').onclick = () => {
      const r = undo.undo(editorState());
      if (!r.ok) { out('edSelfOut', 'Không còn gì để hoàn tác (trạng thái editor).'); return; }
      applyEditorState(r.state);
      out('edSelfOut', 'Đã hoàn tác trạng thái editor: ' + r.label);
    };
    $('edRedo').onclick = () => {
      const r = undo.redo(editorState());
      if (!r.ok) { out('edSelfOut', 'Không còn gì để làm lại (trạng thái editor).'); return; }
      applyEditorState(r.state);
      out('edSelfOut', 'Đã làm lại trạng thái editor: ' + r.label);
    };

    /* ---- 6 · phím tắt ---- */
    const toggleHelp = on => {
      const h = $('edKeysHelp');
      if (!h) return;
      h.style.display = on ? 'block' : 'none';
      if (on) out('edKeysBody', X.helpOverlayHTML());
    };
    $('edKeysBtn').onclick = () => toggleHelp(true);
    $('edKeysClose').onclick = () => toggleHelp(false);
    const doAction = action => {
      if (action === 'help') { toggleHelp(true); return; }
      if (action === 'close-help') { toggleHelp(false); return; }
      if (action === 'toggle-overlay') { $('edOvToggle').click(); return; }
      if (action === 'toggle-split') { $('edSplitToggle').click(); return; }
      if (action === 'prev-frame' || action === 'next-frame') {
        if (!S.anim) return;
        S.playing = false;
        S.frame = X.clampFrame(Math.round(S.frame) + (action === 'next-frame' ? 1 : -1), S.anim.n);
        drawMiniTimeline();
        return;
      }
      if (action === 'capture-side-by-side') { $('edSbsCap').click(); return; }
      if (action === 'zoom-in') { X.zoomIn(zm); zoomRefresh(); return; }
      if (action === 'zoom-out') { X.zoomOut(zm); zoomRefresh(); return; }
      if (action === 'zoom-fit') { $('edZoomFit').click(); return; }
      if (action === 'toggle-dock') { $('edDockToggle').click(); return; }
    };
    const sr = X.installShortcuts(doAction);
    if (!sr.ok) out('edSelfOut', 'Phím tắt editor: ' + esc(sr.reason || ''));

    /* ---- 7 · tự kiểm ---- */
    $('edSelf').onclick = () => {
      try {
        const r = X.selfCheck();
        out('edSelfOut', r.checks.map(c => (c.ok ? 'PASS' : 'FAIL') + ' · ' + c.name + ' — ' + c.value).join('\n')
          + '\nTỔNG: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
      } catch (e) { out('edSelfOut', 'Lỗi selfCheck: ' + e.message); }
    };
    hookDivider();
    refreshOverlayStatus(); syncOverlayInputs(); syncPanelUI(); drawMiniTimeline();
    if (!pn.docked) { const pane = $(PANEL_ID); if (pane) X.floatPanel(pane, pn); }
  }

  function mount(el) {
    const host = el || null;
    let pane;
    if (host) {
      pane = document.createElement('div');
      pane.className = 'pane'; pane.id = PANEL_ID;
      pane.innerHTML = paneHTML();
      host.appendChild(pane);
    } else {
      const tabs = $('tabs'); if (!tabs) return false;
      const btn = document.createElement('button');
      btn.dataset.t = TAB_ID; btn.textContent = TAB_LABEL;
      const helpBtn = tabs.querySelector('button[data-t="help"]');
      tabs.insertBefore(btn, helpBtn || null);
      pane = document.createElement('div');
      pane.className = 'pane'; pane.id = PANEL_ID;
      pane.innerHTML = paneHTML();
      tabs.parentNode.appendChild(pane);
    }
    bind(pane);
    return true;
  }
  function unmount() {
    const pane = $(PANEL_ID); if (pane) pane.remove();
    const tabs = $('tabs');
    if (tabs) { const b = tabs.querySelector('button[data-t="' + TAB_ID + '"]'); if (b) b.remove(); }
    X.uninstallShortcuts();
    X.uninstallSyncHook();
    const dv = document.getElementById('edSplitDivider'); if (dv) dv.remove();
    const fl = document.getElementById('edFloat'); if (fl) fl.remove();
    return true;
  }

  const api = { mount, unmount, PANEL_ID, TAB_ID, TAB_LABEL };
  A.EDITORVIDEOUI = api;
  mount(null); // tự gắn tab mặc định như các tab khác (136_ui_videomocap.js)
})();
