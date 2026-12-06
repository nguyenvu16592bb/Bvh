"use strict";
/* 166_ui_pose3d.js — giao diện tab "🎯 Pose 3D + Calibration" (Đội 165/166)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 136_ui_videomocap.js).
   Mọi tính toán qua POSE3D (165) → VIDEOMOCAP (135) / MOCAP (06) / MOCAP2 (28).
   GIỚI HẠN 2D→3D hiện rõ ngay đầu pane: 2D keypoints không cho độ sâu 3D
   chính xác — single-camera là ƯỚC TÍNH; chỉ multi-camera đã calibration mới
   là ĐO ĐƯỢC (kèm reprojection error). Ngón tay là procedural-overlay.
   MediaPipe Face/Hands: nút "Kiểm tra kết nối" chạy POSE3D.checkConnectivity()
   trước; chỉ khi CONNECTED mới mở nút chạy — NOT CONNECTED thì nút chạy bị
   khoá, không chạy giả.
   CHO ĐỘI TÍCH HỢP: window.BVHAPP.POSE3DUI = { mount(el), PANEL_ID,
   TAB_ID, TAB_LABEL, unmount } — mount(el) gắn toàn bộ pane vào 1 phần tử bất kỳ;
   nếu không gọi mount, module tự gắn tab vào #tabs như các tab khác.
   Loader CaRong: thêm 2 dòng vào NEW_MODULES trong build-carong.py
   (SAU 135/136 — 165 cần VIDEOMOCAP/MOCAP/MOCAP2/MOCAPX đã nạp):
     { file: "src/165_pose3d.js", key: "POSE3D", label: "Pose 3D + Calibration (Part 22 — Doi 165/166)" },
     { file: "src/166_ui_pose3d.js", key: null, label: "UI Pose 3D + Calibration" },
   (xem POSE3D-REPORT.md § tích hợp). KHÔNG sửa CaRong.html bằng tay. */
(() => {
  const A = window.BVHAPP; if (!A || !A.POSE3D) return;
  const X = A.POSE3D, S = A.S, $ = id => document.getElementById(id);
  const PANEL_ID = 'p-pose3d', TAB_ID = 'pose3d', TAB_LABEL = '🎯 Pose 3D + Calibration';
  if ($(PANEL_ID)) return;

  function paneHTML() {
    return `
  <h3>🎯 Pose 3D + Camera Calibration (§22.4–22.7, Đội 165/166)</h3>
  <div class="note" style="border-left:3px solid #c60"><b>⚠ Giới hạn 2D→3D:</b> 2D keypoints một mình <b>không cho độ sâu 3D chính xác</b>. 3D từ 1 camera chỉ là <b>ước tính</b> (depthMode <span class="mono">single-camera</span>, reliable=false). Chỉ <b>triangulation từ ≥2 camera đã calibration</b> mới là <b>đo được</b> (depthMode <span class="mono">multi-camera-calibrated</span>, kèm reprojection error từng khớp) — và vẫn không phải ground truth tuyệt đối. <b>Ngón tay là procedural-overlay</b> (MediaPipe Hands mất tay ở đa số frame toàn thân) — không gọi là mocap ngón.</div>

  <h3>1 · Camera Calibration (thật — intrinsic + checkerboard)</h3>
  <div class="row"><label>Tên profile</label><input type="text" id="p3CalName" value="camera-1" style="flex:1">
    <label>Rộng</label><input type="number" id="p3CalW" value="1280" min="1" style="max-width:80px">
    <label>Cao</label><input type="number" id="p3CalH" value="720" min="1" style="max-width:80px"></div>
  <div class="row"><label>fx</label><input type="number" id="p3CalFx" value="1155.0" step="0.1" style="max-width:90px">
    <label>fy</label><input type="number" id="p3CalFy" value="1155.0" step="0.1" style="max-width:90px">
    <label>cx</label><input type="number" id="p3CalCx" value="640" step="0.5" style="max-width:80px">
    <label>cy</label><input type="number" id="p3CalCy" value="360" step="0.5" style="max-width:80px"></div>
  <div class="row"><label>k1</label><input type="number" id="p3CalK1" value="0" step="0.01" style="max-width:80px">
    <label>k2</label><input type="number" id="p3CalK2" value="0" step="0.01" style="max-width:80px">
    <label>p1</label><input type="number" id="p3CalP1" value="0" step="0.001" style="max-width:80px">
    <label>p2</label><input type="number" id="p3CalP2" value="0" step="0.001" style="max-width:80px"></div>
  <div class="btns"><button class="btn sec" id="p3CalDefault">↺ Profile mặc định (FOV 50°)</button>
    <button class="btn sec" id="p3CalGuide">📐 Hướng dẫn checkerboard</button>
    <button class="btn sec" id="p3CalValidate">✓ Kiểm profile</button></div>
  <div class="btns"><button class="btn" id="p3CalSave">💾 Lưu profile (JSON)</button>
    <button class="btn sec" id="p3CalLoadBtn">📂 Nạp profile JSON</button>
    <input type="file" id="p3CalLoadFile" accept=".json,application/json" style="display:none"></div>
  <div class="row"><textarea id="p3CalJson" rows="3" style="flex:1" placeholder="JSON profile sẽ hiện ở đây sau khi lưu/kiểm — có thể dán JSON profile vào rồi bấm &quot;Nạp từ ô này&quot;"></textarea></div>
  <div class="btns"><button class="btn sec" id="p3CalLoadText">📋 Nạp từ ô JSON trên</button></div>
  <div id="p3CalOut"></div>
  <div class="note">Calibration thật: nhập fx/fy/cx/cy/k1/k2/p1/p2 đo bằng OpenCV/app (xem hướng dẫn checkerboard). Module chưa tự detect góc cờ trong ảnh — ghi rõ, không giả vờ đo tự động. Đổi ống kính/zoom thì calibration lại.</div>
  <div id="p3GuideOut"></div>

  <h3>2 · Mode góc camera + body mode</h3>
  <div class="row"><label>Góc camera</label><select id="p3Angle" style="flex:1">
    <option value="front" selected>Front — chính diện (yaw 0°)</option>
    <option value="side">Side — ngang (yaw 90°)</option>
    <option value="back">Back — sau lưng (yaw 180°)</option>
    <option value="three-quarter">Three-quarter — chéo 45°</option></select>
    <label>Yaw thực (°)</label><input type="number" id="p3Yaw" value="0" step="1" style="max-width:80px">
    <button class="btn sec" id="p3AngleClassify">🔍 Phân loại góc</button></div>
  <div class="row"><label>Body mode</label><select id="p3Body" style="flex:1">
    <option value="full" selected>Full body — toàn thân (23 khớp)</option>
    <option value="upper">Upper body — thân trên (12 khớp)</option>
    <option value="lower">Lower body — thân dưới (11 khớp)</option></select></div>
  <div id="p3AngleOut"></div>

  <h3>3 · Triangulation multi-camera (2 view + calibration → 3D đo được)</h3>
  <div class="note">Dán điểm 2D của cùng 1 frame ở 2 view (JSON: <span class="mono">{"shoulder_L":[u,v,conf], ...}</span>, u/v theo pixel). Mỗi view dùng profile ở mục 1 + yaw riêng. Nút "Ví dụ" tự sinh 2 view front+side từ tư thế đứng tổng hợp (có truth để so) — ví dụ này là tổng hợp, ghi rõ, không phải video thật.</div>
  <div class="row"><label>View A yaw (°)</label><input type="number" id="p3TriYawA" value="0" step="1" style="max-width:80px">
    <label>View B yaw (°)</label><input type="number" id="p3TriYawB" value="90" step="1" style="max-width:80px">
    <label>Khoảng cách (m)</label><input type="number" id="p3TriDist" value="3" step="0.1" style="max-width:80px"></div>
  <div class="row"><textarea id="p3TriA" rows="3" style="flex:1" placeholder='View A: {"shoulder_L":[640,200,0.95], ...}'></textarea>
    <textarea id="p3TriB" rows="3" style="flex:1" placeholder='View B: {"shoulder_L":[640,200,0.95], ...}'></textarea></div>
  <div class="btns"><button class="btn sec" id="p3TriExample">🧪 Ví dụ 2 view (tổng hợp, có truth)</button>
    <button class="btn" id="p3TriRun">📐 Triangulate → 3D</button></div>
  <div id="p3TriOut"></div>

  <h3>4 · Foot contact — trong pose stage (mới)</h3>
  <div class="note">Đo tiếp xúc chân ngay ở pose stage (135 chưa có): đế ≤ 25 mm trên sàn + mắt cá đi ngang ≤ 250 mm/s. Sàn = phân vị 5% soleY toàn clip.</div>
  <div class="row"><label>Ngưỡng đế (mm)</label><input type="number" id="p3FcThresh" value="25" min="1" style="max-width:80px">
    <label>Ngưỡng tốc độ (mm/s)</label><input type="number" id="p3FcSpeed" value="250" min="1" style="max-width:90px"></div>
  <div class="btns"><button class="btn sec" id="p3FcSynth">🧪 Đo trên take mẫu walk (procedural)</button>
    <button class="btn sec" id="p3FcClip">🦶 Đo trên clip đang phát</button></div>
  <div id="p3FcOut"></div>

  <h3>5 · Face Mesh 468 + Hands 21 — chạy thật (có fallback)</h3>
  <div class="btns"><button class="btn sec" id="p3FhCheck">🌐 Kiểm tra kết nối MediaPipe</button>
    <span class="mono" id="p3FhStatus" style="flex:1">chưa kiểm tra</span></div>
  <div id="p3FhInfo"></div>
  <div class="row"><input type="file" id="p3FhVideo" accept="video/*" style="flex:1">
    <button class="btn" id="p3FhRun" disabled>🎬 Chạy Pose + Hands + Face</button>
    <button class="btn sec" id="p3FhCancel" disabled>■ Hủy</button></div>
  <div class="row"><label>FPS lấy mẫu</label><select id="p3FhFps"><option>15</option><option selected>30</option></select>
    <span class="mono" id="p3FhProg" style="flex:1">chưa chạy</span></div>
  <div id="p3FhOut"></div>
  <div class="note"><b>Ngón tay là procedural-overlay:</b> MediaPipe Hands mất tay ở đa số frame toàn thân (đã đo) — HandTake chỉ ghi curl/spread khi tay thật sự thấy; frame mất tay không bịa ngón. Face Mesh 468 điểm chạy riêng qua loadFace (cần CDN); blendshape jaw/blink/smile chỉ lưu trong FaceTake.</div>

  <h3>6 · Làm mượt Euler-safe (unwrap trước rồi mới lọc)</h3>
  <div class="note">Khác 123: lọc Savitzky-Golay trên Euler <b>đã unwrap</b> (khớp qua ±180° không bị kéo qua biên). Cấm lọc Kalman/SG trên Euler thô — từng làm tổng lỗi tệ hơn 249→306 trên clip thật.</div>
  <div class="row"><label>Cửa sổ SG</label><select id="p3EulWin"><option value="5" selected>5</option><option value="7">7</option></select>
    <button class="btn sec" id="p3EulRun">〰 Làm mượt clip đang phát</button></div>
  <div id="p3EulOut"></div>

  <h3>7 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="p3Self">✓ Chạy tự kiểm (POSE3D.selfCheck)</button></div>
  <div class="mono" id="p3SelfOut" style="white-space:pre-wrap"></div>`;
  }

  let profile = null, lastTri = null, fhAbort = null, fhVideoURL = null;
  const out = (id, h) => { const el = $(id); if (el) el.innerHTML = h; };
  const esc = A.esc;
  const readProfile = () => ({
    name: ($('p3CalName').value || 'camera-1').trim(),
    width: +$('p3CalW').value || 1280, height: +$('p3CalH').value || 720,
    fx: +$('p3CalFx').value, fy: +$('p3CalFy').value,
    cx: +$('p3CalCx').value, cy: +$('p3CalCy').value,
    k1: +$('p3CalK1').value || 0, k2: +$('p3CalK2').value || 0,
    p1: +$('p3CalP1').value || 0, p2: +$('p3CalP2').value || 0,
    calibrated: true,
  });
  const writeProfile = p => {
    $('p3CalName').value = p.name || 'camera-1';
    $('p3CalW').value = p.width; $('p3CalH').value = p.height;
    $('p3CalFx').value = p.fx; $('p3CalFy').value = p.fy;
    $('p3CalCx').value = p.cx; $('p3CalCy').value = p.cy;
    $('p3CalK1').value = p.k1 || 0; $('p3CalK2').value = p.k2 || 0;
    $('p3CalP1').value = p.p1 || 0; $('p3CalP2').value = p.p2 || 0;
  };
  const download = (name, text) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  function bind(root) {
    /* ---- 1 · calibration ---- */
    $('p3CalDefault').onclick = () => {
      const p = X.defaultProfile(+$('p3CalW').value || 1280, +$('p3CalH').value || 720, 50);
      writeProfile({ ...p, name: $('p3CalName').value || 'camera-1' });
      out('p3CalOut', 'Profile mặc định FOV 50°: fx=fy=' + p.fx + ', cx=' + p.cx + ', cy=' + p.cy + ', distortion=0. ' + esc(p.note));
    };
    $('p3CalGuide').onclick = () => {
      const g = X.checkerboardGuide();
      out('p3GuideOut', '<b>' + esc(g.pattern) + '</b><ol>' + g.steps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol><div class="note">' + esc(g.note) + '</div>');
    };
    $('p3CalValidate').onclick = () => {
      const p = readProfile(), v = X.validateProfile(p);
      if (v.ok) { profile = p; $('p3CalJson').value = X.profileToJSON(p).json; }
      out('p3CalOut', v.ok ? '✓ Profile hợp lệ: fx=' + p.fx + ' fy=' + p.fy + ' cx=' + p.cx + ' cy=' + p.cy + ' · FOV ≈ ' + X.fovFromFocal(p.width, p.fx).toFixed(1) + '°.'
        : '✗ Profile lỗi: ' + esc(v.errors.join('; ')));
    };
    $('p3CalSave').onclick = () => {
      const p = readProfile(), r = X.profileToJSON(p);
      if (!r.ok) { out('p3CalOut', '✗ Không lưu được: ' + esc(r.errors.join('; '))); return; }
      profile = p; $('p3CalJson').value = r.json;
      download((p.name || 'camera-profile') + '.json', r.json);
      out('p3CalOut', '💾 Đã tải file JSON profile "' + esc(p.name || '') + '" (fx=' + p.fx + ', cx=' + p.cx + ', k1=' + p.k1 + '). Nạp lại bằng nút "Nạp profile JSON" ở lần sau.');
    };
    $('p3CalLoadBtn').onclick = () => $('p3CalLoadFile').click();
    $('p3CalLoadFile').addEventListener('change', e => {
      const f = e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { $('p3CalJson').value = String(rd.result); $('p3CalLoadText').onclick(); };
      rd.readAsText(f);
    });
    $('p3CalLoadText').onclick = () => {
      const r = X.profileFromJSON($('p3CalJson').value);
      if (!r.ok) { out('p3CalOut', '✗ JSON profile lỗi: ' + esc(r.errors.join('; '))); return; }
      profile = r.profile; writeProfile(r.profile);
      out('p3CalOut', '✓ Đã nạp profile "' + esc(r.profile.name || '') + '" (fx=' + r.profile.fx + ', cx=' + r.profile.cx + ', calibrated=' + !!r.profile.calibrated + (r.profile.reprojectionErrorPx != null ? ', reproj ' + r.profile.reprojectionErrorPx + ' px' : '') + ').');
    };

    /* ---- 2 · angle / body mode ---- */
    $('p3AngleClassify').onclick = () => {
      const yaw = +$('p3Yaw').value || 0, c = X.classifyCameraAngle(yaw);
      const a = X.CAMERA_ANGLES[c.mode];
      out('p3AngleOut', 'Yaw ' + yaw + '° → mode <b>' + esc(c.mode) + '</b> (' + esc(a.label) + ', gần yaw ' + a.yawDeg + '° nhất, lệch ' + c.diffDeg + '°). ' + esc(a.note));
    };
    /* ---- 3 · triangulation ---- */
    $('p3TriExample').onclick = () => {
      const prof = profile || X.defaultProfile(1280, 720, 50);
      const truth = { head: [0, 1.62, 0.08], shoulder_L: [0.22, 1.45, 0], shoulder_R: [-0.22, 1.45, 0], elbow_L: [0.30, 1.18, 0.02], elbow_R: [-0.30, 1.18, 0.02], wrist_L: [0.32, 0.92, 0.04], wrist_R: [-0.32, 0.92, 0.04], hip_L: [0.11, 0.95, 0], hip_R: [-0.11, 0.95, 0], knee_L: [0.11, 0.50, 0.02], knee_R: [-0.11, 0.50, 0.02], ankle_L: [0.11, 0.08, 0.03], ankle_R: [-0.11, 0.08, 0.03], heel_L: [0.11, 0.02, -0.05], heel_R: [-0.11, 0.02, -0.05] };
      const mkPts = yaw => {
        const ext = X.cameraFromYaw(yaw, +$('p3TriDist').value || 3, 1.2, [0, 0.95, 0]);
        const pts = {};
        for (const [n, P] of Object.entries(truth)) { const pr = X.projectPoint(prof, ext, P); if (pr.ok) pts[n] = [Math.round(pr.pixel[0]), Math.round(pr.pixel[1]), 0.95]; }
        return pts;
      };
      $('p3TriA').value = JSON.stringify(mkPts(+$('p3TriYawA').value || 0));
      $('p3TriB').value = JSON.stringify(mkPts(+$('p3TriYawB').value || 90));
      window._p3TriTruth = truth;
      out('p3TriOut', 'Đã sinh ví dụ 2 view từ tư thế đứng <b>tổng hợp</b> (không phải video thật) — bấm "Triangulate" để đo sai số so với truth.');
    };
    $('p3TriRun').onclick = () => {
      let pa, pb;
      try { pa = JSON.parse($('p3TriA').value); pb = JSON.parse($('p3TriB').value); }
      catch (e) { out('p3TriOut', '✗ JSON điểm 2D lỗi: ' + esc(e.message)); return; }
      const prof = profile || X.defaultProfile(1280, 720, 50);
      const dist = +$('p3TriDist').value || 3;
      const views = [
        { profile: prof, extrinsic: X.cameraFromYaw(+$('p3TriYawA').value || 0, dist, 1.2, [0, 0.95, 0]), points: pa },
        { profile: prof, extrinsic: X.cameraFromYaw(+$('p3TriYawB').value || 90, dist, 1.2, [0, 0.95, 0]), points: pb },
      ];
      const r = X.triangulatePose(views, { bodyMode: $('p3Body').value });
      if (!r.ok && !r.joints.length) { out('p3TriOut', '✗ Triangulation lỗi: ' + esc(r.error || (r.errors || []).join('; '))); return; }
      lastTri = r;
      const truth = window._p3TriTruth;
      const rows = r.joints.map(j => {
        const t = truth ? truth[j.name] : null;
        const err = t ? (Math.hypot(j.pos[0] - t[0], j.pos[1] - t[1], j.pos[2] - t[2]) * 1000).toFixed(1) + ' mm' : '—';
        return '<tr><td>' + esc(j.name) + '</td><td>' + j.pos.map(v => v.toFixed(3)).join(', ') + '</td><td>' + j.conf + '</td><td>' + j.meanReprojPx + ' px</td><td>' + j.rayAngleDeg + '°</td><td>' + err + '</td></tr>';
      }).join('');
      out('p3TriOut', 'depthMode <b>' + esc(r.depthMode) + '</b> (' + esc(r.depthNote) + ')<br>'
        + 'Triangulate ' + r.joints.length + ' khớp · conf TB ' + r.meanConf + ' · reproj TB ' + r.meanReprojPx + ' px · thiếu: ' + (r.missing.length ? esc(r.missing.join('; ')) : 'không')
        + '<table><tr><th>Khớp</th><th>3D (m)</th><th>Conf</th><th>Reproj</th><th>Góc tia</th><th>Sai số vs truth*</th></tr>' + rows + '</table>'
        + '<div class="note">*Cột sai số chỉ có khi dùng nút "Ví dụ" (tư thế tổng hợp có truth). Với điểm 2D dán tay từ video thật thì không có truth — chỉ có reprojection error + confidence để đánh giá.</div>');
    };

    /* ---- 4 · foot contact ---- */
    $('p3FcSynth').onclick = () => {
      const MOCAP = A.MOCAP;
      if (!MOCAP || typeof MOCAP.synth !== 'function') { out('p3FcOut', 'Cần MOCAP.synth (06) — chưa nạp.'); return; }
      const tk = MOCAP.synth('walk', { seed: 7 });
      const r = X.detectFootContactFromTake(tk, { threshMm: +$('p3FcThresh').value || 25, speedThrMmPerSec: +$('p3FcSpeed').value || 250 });
      if (!r.ok) { out('p3FcOut', '✗ ' + esc(r.error)); return; }
      out('p3FcOut', 'Take mẫu walk (procedural, ' + tk.n + 'f): sàn floorY=' + (r.floorYm * 1000).toFixed(1) + ' mm · L chạm ' + r.summary.L.contactFrames + '/' + tk.n + ' frame (' + (r.summary.L.contactRate * 100).toFixed(0) + '%, đoạn dài nhất ' + r.summary.L.longestRunFrames + 'f, đế TB khi chạm ' + r.summary.L.meanSoleYmmOnContact + ' mm) · R chạm ' + r.summary.R.contactFrames + '/' + tk.n + ' frame (' + (r.summary.R.contactRate * 100).toFixed(0) + '%, đoạn dài nhất ' + r.summary.R.longestRunFrames + 'f).<br>' + esc(r.note));
    };
    $('p3FcClip').onclick = () => {
      if (!S.target || !S.anim) { out('p3FcOut', 'Chưa có rig đích / clip đang phát — mở model ở tab 2 hoặc chạy pipeline Video Mocap trước.'); return; }
      let r;
      try { r = X.detectFootContactFromAnim(S.target, S.anim, { threshMm: +$('p3FcThresh').value || 25, speedThrMmPerSec: +$('p3FcSpeed').value || 250 }); }
      catch (e) { out('p3FcOut', '✗ ' + esc(e.message)); return; }
      if (!r.ok) { out('p3FcOut', '✗ ' + esc(r.error)); return; }
      out('p3FcOut', 'Clip "' + esc(S.anim.name || '') + '" (' + S.anim.n + 'f): sàn floorY=' + (r.floorYm * 1000).toFixed(1) + ' mm · L chạm ' + r.summary.L.contactFrames + '/' + S.anim.n + ' frame (' + (r.summary.L.contactRate * 100).toFixed(0) + '%) · R chạm ' + r.summary.R.contactFrames + '/' + S.anim.n + ' frame (' + (r.summary.R.contactRate * 100).toFixed(0) + '%).<br>' + esc(r.note));
    };

    /* ---- 5 · face/hands ---- */
    const fhInfo = X.faceHandsStatus();
    out('p3FhInfo', 'Face Mesh: <b>' + fhInfo.face.points + ' điểm</b> — ' + esc(fhInfo.face.loader) + ' · ' + esc(fhInfo.face.status)
      + '<br>Hands: <b>' + fhInfo.hands.points + ' điểm/bàn tay</b> — ' + esc(fhInfo.hands.loader) + ' · ' + esc(fhInfo.hands.status)
      + '<br><span class="note">' + esc(fhInfo.fingersNote) + '</span>');
    $('p3FhCheck').onclick = async () => {
      out('p3FhStatus', 'đang kiểm CDN…');
      $('p3FhRun').disabled = true;
      try {
        const c = await X.checkConnectivity({});
        out('p3FhStatus', c.status + ' — ' + esc(c.reason));
        $('p3FhRun').disabled = !c.reachable;
        if (!c.reachable) out('p3FhOut', '<b>NOT CONNECTED:</b> ' + esc(c.reason) + '<br>Nút chạy đang bị khoá — không chạy giả. Kiểm lại mạng/trình duyệt rồi bấm "Kiểm tra kết nối" lại.');
      } catch (e) { out('p3FhStatus', 'NOT CONNECTED — ' + esc(e.message)); }
    };
    $('p3FhVideo').addEventListener('change', e => {
      const f = e.target.files[0]; if (!f) return;
      if (fhVideoURL) URL.revokeObjectURL(fhVideoURL);
      fhVideoURL = URL.createObjectURL(f);
      out('p3FhOut', 'Video: <b>' + esc(f.name) + '</b> (' + (f.size / 1048576).toFixed(1) + ' MB) — bấm "Kiểm tra kết nối" trước, rồi mới chạy.');
    });
    $('p3FhRun').onclick = async () => {
      const f = $('p3FhVideo').files[0];
      if (!f) { out('p3FhOut', 'Chưa chọn video.'); return; }
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = fhVideoURL || URL.createObjectURL(f);
      try { await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('Không đọc được video ' + f.name)); }); }
      catch (e) { out('p3FhOut', '✗ ' + esc(e.message)); return; }
      fhAbort = new AbortController();
      $('p3FhCancel').disabled = false; $('p3FhRun').disabled = true;
      out('p3FhProg', '0% · ETA —');
      try {
        const r = await X.runFaceHands(v, { fps: +$('p3FhFps').value || 30, model: 'full' },
          info => { out('p3FhProg', info.pct + '% · ' + info.done + '/' + info.total + ' frame · ETA ' + info.etaSec + ' s' + (info.phase ? ' · ' + info.phase : '')); },
          msg => { out('p3FhOut', esc(msg)); }, fhAbort.signal);
        out('p3FhProg', '100% · xong ' + r.take.n + ' frame');
        out('p3FhOut', 'Pose thấy người ' + r.stats.poseOk + '/' + r.take.n + ' frame · Tay thấy ' + r.stats.handPresent + ' lượt bàn tay (' + (r.stats.handPresentRate * 100).toFixed(1) + '%) · Mặt thấy ' + r.stats.facePresent + '/' + r.take.n + ' frame (' + (r.stats.facePresentRate * 100).toFixed(1) + '%) · depthMode ' + esc(r.depthMode) + ' (ước tính).<br>' + esc(r.fingersNote));
      } catch (e) {
        out('p3FhOut', '✗ ' + esc(e.message));
        out('p3FhProg', 'dừng: ' + esc(e.message));
      } finally {
        $('p3FhCancel').disabled = true; $('p3FhRun').disabled = false; fhAbort = null;
      }
    };
    $('p3FhCancel').onclick = () => { if (fhAbort) { fhAbort.abort(); out('p3FhProg', 'đã bấm hủy — đang dừng…'); } };

    /* ---- 6 · Euler-safe smoothing ---- */
    $('p3EulRun').onclick = () => {
      if (!S.target || !S.anim) { out('p3EulOut', 'Chưa có rig đích / clip đang phát.'); return; }
      let r;
      try { r = X.smoothAnimEulerSafe(S.target, S.anim, { window: +$('p3EulWin').value || 5 }); }
      catch (e) { out('p3EulOut', '✗ ' + esc(e.message)); return; }
      out('p3EulOut', 'Euler-safe smoothing (unwrap → SG' + r.window + ' → wrap) trên ' + r.jointsSmoothed + ' khớp · jitter '
        + (r.before ? r.before.meanDegPerFrame + ' → ' + r.after.meanDegPerFrame + ' °/frame (tệ nhất ' + r.before.worstDegPerFrame + ' → ' + r.after.worstDegPerFrame + '° @ ' + esc(r.after.worstJoint || '') + ')' : 'không đo được (thiếu MOCAPX)')
        + '.<br>' + esc(r.note) + '<br>Clip đã làm mượt: "' + esc(r.anim.name || '') + '" — đã áp làm clip đang phát (quyết của đội tích hợp: trả clip MỚI + áp qua setAnim; bản gốc còn nguyên trong danh sách clip, không bị sửa).');
      /* Quyet ap (doi tich hop 2026-12-06): clip lam muot la BAN SAO
         (smoothAnimEulerSafe khong sua anim goc) nen ap an toan: luu undo
         clip cu (mau 162), them clip moi vao S.clips roi phat no. */
      try {
        var VM = A.VIDEOMOCAP;
        if (VM && VM.pushUndo && S.anim) VM.pushUndo(S.anim, S.anim.name || 'clip-truoc');
        if (S.clips && S.clips.indexOf(r.anim) < 0) S.clips.push(r.anim);
        A.setAnim(r.anim);
      } catch (e) { out('p3EulOut', (document.getElementById('p3EulOut') || {}).innerHTML + '<br>⚠ Không áp được clip đã làm mượt vào trình phát: ' + esc(e.message)); }
    };

    /* ---- 7 · self-check ---- */
    $('p3Self').onclick = () => {
      const r = X.selfCheck();
      out('p3SelfOut', r.checks.map(c => (c.st === 'PASS' ? '✓' : '✗') + ' ' + c.name + ' — ' + c.value + (c.detail ? ' (' + c.detail + ')' : '')).join('\n')
        + '\nTỔNG: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
    };
  }

  function mount(el) {
    let pane = $(PANEL_ID);
    if (!pane) {
      pane = document.createElement('div');
      pane.id = PANEL_ID; pane.className = 'pane'; pane.innerHTML = paneHTML();
      const host = el || document.body;
      if (el) { el.appendChild(pane); }
      else {
        const tabs = $('tabs'); if (!tabs) return false;
        const btn = document.createElement('button');
        btn.setAttribute('data-t', TAB_ID); btn.textContent = TAB_LABEL;
        const helpBtn = tabs.querySelector('button[data-t="help"]');
        tabs.insertBefore(btn, helpBtn || null);
        tabs.parentNode.appendChild(pane);
      }
      bind(pane);
    }
    return true;
  }
  function unmount() {
    const pane = $(PANEL_ID); if (pane) pane.remove();
    const tabs = $('tabs');
    if (tabs) { const b = tabs.querySelector('button[data-t="' + TAB_ID + '"]'); if (b) b.remove(); }
  }
  const api = { mount, unmount, PANEL_ID, TAB_ID, TAB_LABEL };
  window.BVHAPP.POSE3DUI = api;
  mount(null); // tự gắn tab mặc định như các tab khác (136_ui_videomocap.js)
})();
