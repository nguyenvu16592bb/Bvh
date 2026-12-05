"use strict";
/* 108_ui_mocap.js — giao diện tab "🎥 Mocap & Retarget (§13–14)" (Đội 8, v8)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 83_ui_bvhexport.js).
   Mọi tính toán qua MOCAPX (107) → MOCAP/MOCAP2/SOLVE/CTRL/FOOTLOCK/BVH/FBX/GLTF.
   MediaPipe: nút "Kiểm tra MediaPipe" chạy MOCAPX.checkMediaPipe() trước; chỉ khi
   trả reachable mới mở video/webcam — không mạng thì nút chạy ghi rõ "chưa có".
   Retarget: xem trước (previewRetarget) rồi mới "Áp dụng" đổi S.anim.
   Nút "Tải clip đã xử lý về" dùng A.setAnim + xuất BVH/GLB/FBX ở tab Xuất Pro (110). */
(() => {
  const A = window.BVHAPP; if (!A || !A.MOCAPX) return;
  const X = A.MOCAPX, S = A.S, $ = id => document.getElementById(id);
  if ($('p-mocapx')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const btn = document.createElement('button');
  btn.dataset.t = 'mocapx'; btn.textContent = '🎥 Mocap & Retarget';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-mocapx';
  pane.innerHTML = `
  <h3>🎥 Motion Capture &amp; Retargeting (§13–14)</h3>
  <div class="note">Import BVH / FBX motion / GLB animation thật (parser đã có của trang), nhận dạng skeleton, làm sạch bằng thuật toán có đo trước/sau bằng mm/độ, lưu thư viện clip, so 2 clip — rồi retarget sang rig đích bằng lõi delta-from-rest (CTRL.retarget) + hiệu chuẩn tỉ lệ chi + giữ tiếp xúc chân/tay. <b>Idle = đứng thở.</b> Clip procedural ghi rõ procedural, không gọi là mocap.</div>

  <h3>1 · Import motion (§13)</h3>
  <div class="row"><input type="file" id="mxFile" accept=".bvh,.fbx,.glb" style="flex:1">
    <button class="btn" id="mxImport">⬆ Import file motion</button></div>
  <div class="row"><button class="btn sec" id="mxUseCurrent">Dùng clip đang phát làm nguồn</button>
    <button class="btn sec" id="mxSampleBvh">📄 Nạp mẫu walk_tripo.bvh</button></div>
  <div id="mxImportOut"></div>

  <h3>2 · Skeleton Detection (§13)</h3>
  <div class="btns"><button class="btn sec" id="mxDetect">🔍 Nhận dạng skeleton nguồn</button></div>
  <div id="mxDetectOut"></div>

  <h3>3 · Motion Cleanup — đo trước/sau (§13)</h3>
  <div class="row"><label>Clip</label><select id="mxClip" style="flex:1"></select></div>
  <div class="row"><label>Khử trượt</label><select id="mxSlideMethod"><option value="hips" selected>Neo chân + bù hông (MOCAPX)</option><option value="footlock">Khóa chân IK (FOOTLOCK)</option></select>
    <label>Ngưỡng chạm</label><input type="number" id="mxContactMm" value="30" min="5" max="100" step="5" style="max-width:70px"><span class="mono">mm</span></div>
  <div class="row"><label>Nén keyframe</label><input type="number" id="mxEpsDeg" value="0.5" min="0.1" max="5" step="0.1" style="max-width:70px"><span class="mono">° /</span>
    <input type="number" id="mxEpsMm" value="2" min="0.5" max="20" step="0.5" style="max-width:70px"><span class="mono">mm</span>
    <label><input type="checkbox" id="mxDoCompress"> bật nén</label></div>
  <div class="btns"><button class="btn sec" id="mxMeasure">📏 Đo trượt + rung</button>
    <button class="btn" id="mxCleanup">✨ Làm sạch (rung → mượt → trượt)</button>
    <button class="btn sec" id="mxApplyClean">✔ Áp kết quả làm sạch</button>
    <button class="btn sec" id="mxUndo">↩ Hoàn tác</button><span class="mono" id="mxUndoInfo"></span></div>
  <div id="mxCleanOut"></div>

  <h3>3B · Motion Extraction — trích xuất chuyển động (§11.2)</h3>
  <div class="note">Pipeline: Human/Pose Detection → Body/Joint Tracking → Frame Sampling → Temporal Tracking (lấp frame mất) → 3D Pose Reconstruction → Skeleton Mapping → Solve IK. Chạy thật từ take MediaPipe 33 điểm; ở đây thử bằng take mẫu procedural (ghi rõ procedural) khi chưa có video.</div>
  <div class="row"><label>Take mẫu</label><select id="mxSynthKind"><option value="walk" selected>walk (procedural)</option><option value="jump">jump (procedural)</option><option value="wave">wave (procedural)</option><option value="kick">kick (procedural)</option></select>
    <label>FPS lấy mẫu</label><select id="mxExtFps"><option value="" selected>Giữ nguyên (30)</option><option>15</option><option>60</option></select>
    <button class="btn" id="mxExtract">⚙ Trích xuất → clip</button></div>
  <div id="mxExtOut"></div>

  <h3>3C · Contact + Root Motion Correction (§11.3)</h3>
  <div class="row"><button class="btn sec" id="mxContactFix">🦶 Sửa tiếp xúc (trượt + lún sàn)</button>
    <label>Root motion</label><select id="mxRootMode"><option value="smooth" selected>Làm mượt</option><option value="inplace">Tại chỗ</option><option value="drift">Khử trôi (khép vòng)</option></select>
    <button class="btn sec" id="mxRootFix">🎯 Sửa root motion</button></div>
  <div class="row"><label>Nội suy lên FPS</label><input type="number" id="mxInterpFps" value="60" min="1" max="240" step="1" style="max-width:80px">
    <button class="btn sec" id="mxInterp">↔ Nội suy frame</button>
    <span class="mono">nội suy slerp/tuyến tính — dùng khi đổi fps hoặc lấp frame thiếu</span></div>
  <div id="mxFixOut"></div>

  <h3>4 · Motion Library &amp; Comparison (§13)</h3>
  <div class="row"><input type="text" id="mxLibName" placeholder="tên clip lưu" style="flex:1">
    <button class="btn sec" id="mxLibSave">💾 Lưu clip vào thư viện</button></div>
  <div class="row"><label>So với</label><select id="mxCmpB" style="flex:1"></select>
    <button class="btn sec" id="mxCompare">⚖ So 2 clip</button></div>
  <div id="mxLibOut"></div>
  <div id="mxCmpOut"></div>

  <h3>5 · Video / Webcam → Motion (§13 — MediaPipe thật, cần mạng)</h3>
  <div class="note" id="mxMpNote">MediaPipe Pose Landmarker 0.10.14 (33 điểm) chạy local trong trình duyệt sau khi tải model từ CDN. <b>Chưa kiểm chứng chạy thật trong trình duyệt ở vòng này</b> — bấm kiểm tra mạng trước; không mạng thì mục này ghi rõ "chưa có", không giả vờ chạy.</div>
  <div class="btns"><button class="btn sec" id="mxMpCheck">🌐 Kiểm tra MediaPipe (CDN)</button>
    <span class="mono" id="mxMpStatus" style="flex:1">chưa kiểm tra</span></div>
  <div class="row"><input type="file" id="mxVideoFile" accept="video/*" style="flex:1">
    <button class="btn" id="mxVideoRun" disabled>🎬 Video → Motion</button>
    <button class="btn" id="mxCamRun" disabled>📷 Webcam → Motion</button>
    <button class="btn sec" id="mxCamStop">■ Dừng</button></div>
  <div class="row"><label>FPS lấy mẫu</label><select id="mxMpFps"><option>15</option><option selected>30</option></select>
    <label>Model</label><select id="mxMpModel"><option value="lite">lite (nhanh)</option><option value="full" selected>full</option></select></div>
  <div id="mxMpOut"></div>

  <h3>6 · Retargeting (§14) — lõi delta-from-rest, cấm công thức rest⁻¹ @ src_world</h3>
  <div class="row"><label>Nguồn</label><select id="mxRtSrc" style="flex:1"></select>
    <label>Clip nguồn</label><select id="mxRtClip" style="flex:1"></select></div>
  <div class="row"><label>Tỉ lệ chi</label><select id="mxRtProp"><option value="leg" selected>Chân (limb-length-aware)</option><option value="hip">Cao hông</option><option value="none">Không co giãn root</option></select>
    <label>Root</label><select id="mxRtRoot"><option value="keep" selected>Giữ root motion</option><option value="inplace">Tại chỗ</option><option value="none">Bỏ root</option></select></div>
  <div class="row"><label>Giữ tiếp xúc</label><select id="mxRtContact"><option value="all" selected>Chân + tay</option><option value="foot">Chỉ chân</option><option value="none">Không giữ</option></select>
    <label><input type="checkbox" id="mxRtMirror"> Lật gương</label></div>
  <div class="btns"><button class="btn sec" id="mxRtMap">🗺 Ghép xương tự động</button>
    <button class="btn sec" id="mxRtPreview">👁 Xem trước + đo sai số</button>
    <button class="btn" id="mxRtApply">✔ Áp retarget vào clip đang phát</button>
    <button class="btn sec" id="mxRtUndo">↩ Hoàn tác</button></div>
  <div id="mxRtMapOut"></div>
  <div id="mxRtOut"></div>

  <h3>7 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="mxSelf">✓ Chạy tự kiểm (MOCAPX.selfCheck)</button></div>
  <div class="mono" id="mxSelfOut" style="white-space:pre-wrap"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ---- trạng thái ---- */
  let srcSc = null, srcName = '', lastClean = null, lastPreview = null, lastMap = null;
  let camAbort = null;
  const out = (id, h) => { $(id).innerHTML = h; };
  const esc = A.esc;
  const needTarget = () => {
    if (!S.target) { out('mxCleanOut', 'Chưa có rig đích — mở model ở tab 2 hoặc chờ nhân vật chuẩn tải xong.'); return null; }
    return S.target;
  };
  const curClip = () => {
    const v = $('mxClip').value;
    return v === '__current__' ? S.anim : (S.clips || [])[+v];
  };
  function fmtSlide(s) {
    if (!s || s.worstMaxRunMm == null) return 'không đo được (thiếu bàn chân)';
    return 'trượt max <b>' + s.worstMaxRunMm + ' mm</b> / tổng ' + s.worstTotalMm + ' mm';
  }
  function refreshClips() {
    const clips = S.clips || [];
    const mk = sel => {
      const cur = sel.value;
      sel.innerHTML = `<option value="__current__">Clip đang phát${S.anim ? ' (' + esc(S.anim.name) + ')' : ''}</option>` +
        clips.map((c, i) => `<option value="${i}">${esc(c.name)} (${c.n}f @ ${c.fps} fps)</option>`).join('');
      if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    };
    mk($('mxClip')); mk($('mxCmpB'));
    const rs = $('mxRtSrc');
    const rcur = rs.value;
    rs.innerHTML = `<option value="__current__">Rig đích hiện tại</option>` +
      (srcSc ? `<option value="__imported__">File đã import (${esc(srcName)})</option>` : '');
    if ([...rs.options].some(o => o.value === rcur)) rs.value = rcur;
    refreshRtClips();
  }
  function refreshRtClips() {
    const sel = $('mxRtClip'), cur = sel.value;
    const list = $('mxRtSrc').value === '__imported__' && srcSc ? (srcSc.anims || []) : (S.clips || []);
    sel.innerHTML = list.map((c, i) => `<option value="${i}">${esc(c.name)} (${c.n}f @ ${c.fps} fps)</option>`).join('') || '<option value="">— chưa có clip —</option>';
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
  }
  function showImport(r) {
    srcSc = r.sc; srcName = r.summary.name || 'motion';
    out('mxImportOut', `<div class="note">Đã import <b>${esc(srcName)}</b> (${r.kind}): ${r.summary.joints} khớp · ${r.summary.meshes} mesh · ` +
      r.summary.clips.map(c => esc(c.name) + ' ' + c.n + 'f @ ' + c.fps + 'fps').join(', ') + '.' +
      (r.warns && r.warns.length ? '<br>⚠ ' + esc(r.warns.join('; ')) : '') + '</div>');
    refreshClips();
    A.log(`Mocap import ${r.kind} ${srcName} — ${r.summary.joints} khớp, ${r.summary.clips.length} clip`);
  }
  function showDetect(d) {
    out('mxDetectOut', `<table>
      <tr><th>Preset đoán</th><td>${esc(d.preset)} (tin cậy ${d.confidence})</td><th>Tư thế nghỉ</th><td>${esc(d.restPose)}${d.armDropDeg != null ? ' · tay hạ ' + d.armDropDeg + '°' : ''}</td></tr>
      <tr><th>Khớp / vai trò</th><td>${d.joints} khớp · ${d.rolesMapped}/${d.rolesTotal} vai trò</td><th>Chiều cao</th><td>${d.heightM} m · đầu ${d.headM == null ? '?' : d.headM + ' m'}</td></tr>
      <tr><th>Chân (T/P)</th><td>${d.legLenM.L == null ? '?' : d.legLenM.L + ' / ' + d.legLenM.R + ' m'}</td><th>Tay (T/P)</th><td>${d.armLenM.L == null ? '?' : d.armLenM.L + ' / ' + d.armLenM.R + ' m'}</td></tr></table>` +
      `<div class="note">${esc(d.note)}</div>`);
  }

  /* ---- 1 · import ---- */
  $('mxImport').onclick = async () => {
    const f = $('mxFile').files[0];
    if (!f) { out('mxImportOut', 'Chưa chọn file .bvh / .fbx / .glb.'); return; }
    out('mxImportOut', 'Đang đọc ' + esc(f.name) + '…');
    try {
      const buf = await f.arrayBuffer();
      const r = await X.importAny(buf, f.name);
      showImport(r);
    } catch (e) { out('mxImportOut', 'Import lỗi: ' + esc(e.message)); }
  };
  $('mxUseCurrent').onclick = () => {
    if (!S.target || !S.anim) { out('mxImportOut', 'Chưa có rig/clip đang phát.'); return; }
    srcSc = S.target; srcName = S.target.name || 'rig-hien-tai';
    out('mxImportOut', `<div class="note">Nguồn = rig đích hiện tại (<b>${esc(srcName)}</b>), clip: ${esc(S.anim.name)}.</div>`);
    refreshClips();
  };
  $('mxSampleBvh').onclick = async () => {
    out('mxImportOut', 'Đang tải samples/walk_tripo.bvh…');
    try {
      const res = await fetch('samples/walk_tripo.bvh');
      if (!res.ok) throw new Error('HTTP ' + res.status + ' — chạy trang qua file:// hoặc thiếu file mẫu');
      const text = await res.text();
      showImport(X.importBVH(text, 'walk_tripo.bvh'));
    } catch (e) { out('mxImportOut', 'Không nạp được file mẫu: ' + esc(e.message)); }
  };

  /* ---- 2 · detect ---- */
  $('mxDetect').onclick = () => {
    const sc = srcSc || S.target;
    if (!sc) { out('mxDetectOut', 'Chưa có skeleton nào — import file motion hoặc mở model trước.'); return; }
    try { showDetect(X.detectSkeleton(sc)); }
    catch (e) { out('mxDetectOut', 'Nhận dạng lỗi: ' + esc(e.message)); }
  };

  /* ---- 3 · cleanup ---- */
  $('mxMeasure').onclick = () => {
    const sc = needTarget(); if (!sc) return;
    const a = curClip(); if (!a) { out('mxCleanOut', 'Chưa có clip.'); return; }
    try {
      const s = X.measureFootSlide(sc, a, { contactMm: +$('mxContactMm').value || 30 });
      const j = X.measureJitter(sc, a, {});
      out('mxCleanOut', `<div class="note">Clip <b>${esc(a.name)}</b> (${a.n}f @ ${a.fps} fps): trượt chân — ${fmtSlide(s)} · rung TB <b>${j.meanDegPerFrame}°/frame</b> (tệ nhất ${j.worstDegPerFrame}° @ ${esc(j.worstJoint || '')} frame ${j.worstFrame}).</div>`);
    } catch (e) { out('mxCleanOut', 'Đo lỗi: ' + esc(e.message)); }
  };
  $('mxCleanup').onclick = () => {
    const sc = needTarget(); if (!sc) return;
    const a = curClip(); if (!a) { out('mxCleanOut', 'Chưa có clip.'); return; }
    const opts = { contactMm: +$('mxContactMm').value || 30,
      method: $('mxSlideMethod').value, compress: $('mxDoCompress').checked,
      epsDeg: +$('mxEpsDeg').value || 0.5, epsMm: +$('mxEpsMm').value || 2 };
    try {
      const r = X.cleanupAll(sc, a, opts);
      lastClean = r.anim;
      const dj = r.steps.find(s => s.step === 'dejitter'), sm = r.steps.find(s => s.step === 'smooth'),
        fs = r.steps.find(s => s.step === 'footSlide'), cp = r.steps.find(s => s.step === 'compress');
      out('mxCleanOut', `<div class="note">Làm sạch <b>${esc(a.name)}</b>:<br>` +
        `· Rung: ${dj.before.meanDegPerFrame} → ${sm ? sm.after.meanDegPerFrame : dj.after.meanDegPerFrame} °/frame (sửa ${dj.spikesFixed} spike).<br>` +
        `· Trượt chân: ${fmtSlide(fs.before)} → ${fmtSlide(fs.after)} (${esc(fs.method)}).<br>` +
        (cp ? `· Nén: ${cp.framesBefore} → ${cp.framesAfter} frame, sai số tái tạo tối đa ${cp.maxReconErrMm} mm.<br>` : '') +
        `Bấm "Áp kết quả làm sạch" để đổi clip đang phát (tên mới: ${esc(r.anim.name)}).</div>`);
      A.log(`Mocap cleanup ${a.name}: trượt ${fs.before.worstMaxRunMm} → ${fs.after.worstMaxRunMm} mm`);
    } catch (e) { out('mxCleanOut', 'Làm sạch lỗi: ' + esc(e.message)); }
  };
  $('mxApplyClean').onclick = () => {
    if (!lastClean) { out('mxCleanOut', 'Chưa có kết quả làm sạch — bấm "Làm sạch" trước.'); return; }
    if (S.anim) X.pushUndo(S.anim, S.anim.name + ' (trước làm sạch)');
    A.setAnim(lastClean);
    out('mxCleanOut', `Đã áp clip đã làm sạch <b>${esc(lastClean.name)}</b> (${lastClean.n}f) làm clip đang phát.`);
    showUndoInfo();
    refreshClips();
  };
  function showUndoInfo() {
    const u = X.peekUndo();
    $('mxUndoInfo').textContent = u ? `↩ có thể hoàn tác: ${u.label} (${u.depth} mục)` : '';
  }
  $('mxUndo').onclick = () => {
    const u = X.popUndo();
    if (!u.ok) { out('mxCleanOut', 'Không còn gì để hoàn tác.'); return; }
    A.setAnim(u.anim);
    out('mxCleanOut', `Đã hoàn tác về clip <b>${esc(u.label)}</b> (${u.anim.n}f).`);
    showUndoInfo();
    refreshClips();
  };
  $('mxRtUndo').onclick = () => {
    const u = X.popUndo();
    if (!u.ok) { out('mxRtOut', 'Không còn gì để hoàn tác.'); return; }
    A.setAnim(u.anim);
    out('mxRtOut', `Đã hoàn tác về clip <b>${esc(u.label)}</b> (${u.anim.n}f).`);
    showUndoInfo();
    refreshClips();
  };

  /* ---- 3B · extraction (§11.2) ---- */
  $('mxExtract').onclick = () => {
    const sc = needTarget(); if (!sc) return;
    try {
      const tk = MOCAP.synth($('mxSynthKind').value, { seed: 7 });
      const r = X.extractFromTake(tk, sc, { fps: $('mxExtFps').value ? +$('mxExtFps').value : null, name: $('mxSynthKind').value + '_procedural' });
      const st = r.stages;
      out('mxExtOut', `<div class="note">Trích xuất <b>${esc(r.anim.name)}</b> (${r.anim.n}f @ ${r.anim.fps} fps) từ take mẫu <b>procedural</b> (MOCAP.synth — KHÔNG phải mocap thật):<br>` +
        `· Detection: thấy người ${(st.detection.detectionRate * 100).toFixed(0)}% (${st.detection.seenFrames}/${st.detection.frames} frame) · tin cậy TB ${st.detection.meanVisibility}.<br>` +
        `· Sampling: ${st.sampling.fromFrames}f @ ${st.sampling.fromFps}fps → ${st.sampling.toFrames}f @ ${st.sampling.toFps}fps.<br>` +
        `· Temporal Tracking: lấp ${st.cleanup.recoveredFrames} frame mất · khử ${st.cleanup.outliersRemoved} ngoại lai.<br>` +
        `· Solve IK: ${st.solve.frames} frame · tiếp xúc chân T ${st.solve.contact ? st.solve.contact.L : '?'} / P ${st.solve.contact ? st.solve.contact.R : '?'} frame.<br>` +
        `Bấm "Áp kết quả làm sạch" không dùng ở đây — clip đã trích xuất được lưu vào thư viện, hoặc bấm "Dùng clip đang phát" sau khi phát nó. ` +
        `<button class="btn sec" id="mxExtApply">▶ Phát clip vừa trích xuất</button></div>`);
      X.saveClip(r.anim, r.anim.name);
      $('mxExtApply').onclick = () => {
        if (S.anim) X.pushUndo(S.anim, S.anim.name + ' (trước trích xuất)');
        A.setAnim(r.anim);
        showUndoInfo(); refreshClips();
        out('mxExtOut', `Đã phát clip trích xuất <b>${esc(r.anim.name)}</b> (procedural).`);
      };
      A.log(`Mocap extract ${r.anim.name}: ${r.anim.n}f, detection ${(st.detection.detectionRate * 100).toFixed(0)}%`);
    } catch (e) { out('mxExtOut', 'Trích xuất lỗi: ' + esc(e.message)); }
  };

  /* ---- 3C · contact + root + interp (§11.3) ---- */
  $('mxContactFix').onclick = () => {
    const sc = needTarget(); if (!sc) return;
    const a = curClip(); if (!a) { out('mxFixOut', 'Chưa có clip.'); return; }
    try {
      const r = X.correctContacts(sc, a, { contactMm: +$('mxContactMm').value || 30 });
      lastClean = r.anim;
      out('mxFixOut', `<div class="note">Sửa tiếp xúc <b>${esc(a.name)}</b>: trượt chân ${fmtSlide(r.footSlide.before)} → ${fmtSlide(r.footSlide.after)} · lún sàn tối đa ${r.floor.maxPenBeforeMm} → ${r.floor.maxPenAfterMm} mm.<br>Bấm "Áp kết quả làm sạch" (mục 3) để đổi clip đang phát.</div>`);
    } catch (e) { out('mxFixOut', 'Sửa tiếp xúc lỗi: ' + esc(e.message)); }
  };
  $('mxRootFix').onclick = () => {
    const sc = needTarget(); if (!sc) return;
    const a = curClip(); if (!a) { out('mxFixOut', 'Chưa có clip.'); return; }
    try {
      const r = X.correctRootMotion(sc, a, { mode: $('mxRootMode').value });
      lastClean = r.anim;
      out('mxFixOut', `<div class="note">Sửa root motion (${esc(r.mode)}) <b>${esc(a.name)}</b>: tốc độ hông tối đa ${r.before.maxSpeedMmPerSec} → ${r.after.maxSpeedMmPerSec} mm/s · đường đi ${r.before.pathMm} → ${r.after.pathMm} mm.<br>Bấm "Áp kết quả làm sạch" (mục 3) để đổi clip đang phát.</div>`);
    } catch (e) { out('mxFixOut', 'Sửa root motion lỗi: ' + esc(e.message)); }
  };
  $('mxInterp').onclick = () => {
    const sc = needTarget(); if (!sc) return;
    const a = curClip(); if (!a) { out('mxFixOut', 'Chưa có clip.'); return; }
    try {
      const r = X.interpolateFrames(sc, a, { fps: +$('mxInterpFps').value || 60 });
      lastClean = r.anim;
      out('mxFixOut', `<div class="note">Nội suy <b>${esc(a.name)}</b>: ${r.framesBefore} → ${r.framesAfter} frame @ ${r.fps} fps (slerp/tuyến tính).<br>Bấm "Áp kết quả làm sạch" (mục 3) để đổi clip đang phát.</div>`);
    } catch (e) { out('mxFixOut', 'Nội suy lỗi: ' + esc(e.message)); }
  };

  /* ---- 4 · library + compare ---- */
  function renderLib() {
    const list = X.listClips();
    out('mxLibOut', list.length ? `<div class="note">Thư viện (${list.length} clip): ` +
      list.map(c => esc(c.name) + ' (' + c.n + 'f @ ' + c.fps + 'fps)').join(' · ') + '</div>'
      : '<div class="note">Thư viện trống.</div>');
  }
  $('mxLibSave').onclick = () => {
    const a = curClip(); if (!a) { out('mxLibOut', 'Chưa có clip.'); return; }
    try {
      const r = X.saveClip(a, $('mxLibName').value || a.name);
      renderLib();
      out('mxLibOut', `<div class="note">Đã lưu <b>${esc(r.name)}</b> (${r.persisted ? 'localStorage — còn sau khi tải lại trang' : 'chỉ trong phiên này'}). ${X.listClips().length} clip trong thư viện.</div>`);
    } catch (e) { out('mxLibOut', 'Lưu lỗi: ' + esc(e.message)); }
  };
  $('mxCompare').onclick = () => {
    const sc = needTarget(); if (!sc) return;
    const a = curClip();
    const bv = $('mxCmpB').value;
    const b = bv === '__current__' ? S.anim : (S.clips || [])[+bv];
    if (!a || !b) { out('mxCmpOut', 'Chưa đủ 2 clip để so.'); return; }
    try {
      const c = X.compareClips(sc, a, b, {});
      out('mxCmpOut', `<div class="note">So <b>${esc(c.clipA)}</b> vs <b>${esc(c.clipB)}</b>: lệch xoay TB ${c.meanDeg}° · tối đa ${c.maxDeg}° @ ${esc(c.worstJoint || '')} (frame ${c.worstFrame}) · hông lệch TB ${c.meanRootMm} mm / tối đa ${c.maxRootMm} mm.<br>Kết luận: ${esc(c.verdict)}. Khớp lệch nhất: ${c.worstJoints.map(w => esc(w.joint) + ' ' + w.meanDeg + '°').join(', ')}.</div>`);
    } catch (e) { out('mxCmpOut', 'So sánh lỗi: ' + esc(e.message)); }
  };

  /* ---- 5 · MediaPipe ---- */
  $('mxMpCheck').onclick = async () => {
    $('mxMpStatus').textContent = 'đang kiểm tra CDN…';
    try {
      const r = await X.checkMediaPipe();
      $('mxMpStatus').textContent = r.reachable ? '✅ CDN tới được — có thể thử video/webcam' : '❌ ' + r.reason;
      $('mxVideoRun').disabled = !r.reachable;
      $('mxCamRun').disabled = !r.reachable;
      out('mxMpOut', `<div class="note">${esc(r.reason || '')}</div>`);
    } catch (e) { $('mxMpStatus').textContent = '❌ lỗi kiểm tra: ' + e.message; }
  };
  $('mxVideoRun').onclick = async () => {
    const f = $('mxVideoFile').files[0];
    if (!f) { out('mxMpOut', 'Chưa chọn file video.'); return; }
    const sc = needTarget(); if (!sc) return;
    out('mxMpOut', 'Đang tải MediaPipe + chạy video… (lần đầu tải model ~9 MB)');
    try {
      const url = URL.createObjectURL(f);
      const video = document.createElement('video');
      video.src = url; video.muted = true; video.playsInline = true;
      await new Promise((res, rej) => { video.onloadedmetadata = res; video.onerror = () => rej(new Error('không đọc được video')); });
      const tk = await X.videoToMotion(video, { fps: +$('mxMpFps').value || 30, model: $('mxMpModel').value, delegate: 'GPU' },
        (k, n) => { if (k % 10 === 0) out('mxMpOut', `Đang xử lý video: frame ${k}/${n}…`); },
        m => A.log('MediaPipe: ' + m));
      URL.revokeObjectURL(url);
      const clean = (typeof MOCAP !== 'undefined' && MOCAP.clean) ? MOCAP.clean(tk, {}) : null;
      const sol = SOLVE.solve(sc, tk, {});
      sol.anim.name = (f.name.replace(/\.[^.]+$/, '') || 'video') + '_mocap';
      A.setAnim(sol.anim);
      out('mxMpOut', `<div class="note">Video → Motion xong (MediaPipe thật): ${tk.n} frame @ ${tk.fps} fps · mất điểm đã lấp ${clean ? clean.filled : '?'} · ngoại lai ${clean ? clean.outliers : '?'} · clip <b>${esc(sol.anim.name)}</b> đã đặt làm clip đang phát. Đây là <b>mocap thật từ video</b> (MediaPipe), không phải procedural.</div>`);
      refreshClips();
    } catch (e) { out('mxMpOut', 'Video → Motion lỗi: ' + esc(e.message) + ' — kiểm lại mạng/CDN rồi thử lại.'); }
  };
  $('mxCamRun').onclick = async () => {
    const sc = needTarget(); if (!sc) return;
    out('mxMpOut', 'Đang xin quyền webcam + tải MediaPipe…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream; video.muted = true; video.playsInline = true;
      await video.play();
      camAbort = new AbortController();
      const tk = await X.webcamMotion(video, { seconds: 10, fps: +$('mxMpFps').value || 30, model: $('mxMpModel').value, delegate: 'GPU' },
        (k, n) => { if (k % 15 === 0) out('mxMpOut', `Đang ghi webcam: frame ${k}/${n}… (10 giây)`); },
        m => A.log('MediaPipe: ' + m), camAbort.signal);
      stream.getTracks().forEach(t => t.stop());
      const sol = SOLVE.solve(sc, tk, {});
      sol.anim.name = 'webcam_mocap';
      A.setAnim(sol.anim);
      out('mxMpOut', `<div class="note">Webcam → Motion xong (MediaPipe thật): ${tk.n} frame · clip <b>webcam_mocap</b> đã đặt làm clip đang phát.</div>`);
      refreshClips();
    } catch (e) { out('mxMpOut', 'Webcam lỗi: ' + esc(e.message)); }
  };
  $('mxCamStop').onclick = () => { if (camAbort) { camAbort.abort(); camAbort = null; out('mxMpOut', 'Đã dừng ghi webcam.'); } };

  /* ---- 6 · retarget ---- */
  $('mxRtSrc').onchange = refreshRtClips;
  $('mxRtMap').onclick = () => {
    const sc = needTarget(); if (!sc) return;
    const ssc = $('mxRtSrc').value === '__imported__' && srcSc ? srcSc : S.target;
    try {
      const r = X.suggestMap(ssc, sc);
      lastMap = r.map;
      const rows = r.rows.map(w => `<tr><td class="mono">${esc(w.target)}</td><td class="mono">${w.source ? esc(w.source) : '—'}</td><td>${w.how} · ${w.confidence}</td></tr>`).join('');
      out('mxRtMapOut', `<table><tr><th>Xương đích</th><th>Xương nguồn</th><th>Cách ghép / tin cậy</th></tr>${rows}</table><div class="note">${esc(r.note)}</div>`);
      A.log(`Retarget map: ${r.mapped}/${r.total} xương ghép`);
    } catch (e) { out('mxRtMapOut', 'Ghép xương lỗi: ' + esc(e.message)); }
  };
  function rtInputs() {
    const sc = needTarget(); if (!sc) return null;
    const ssc = $('mxRtSrc').value === '__imported__' && srcSc ? srcSc : S.target;
    const list = $('mxRtSrc').value === '__imported__' && srcSc ? (srcSc.anims || []) : (S.clips || []);
    const clip = list[+$('mxRtClip').value];
    if (!clip) { out('mxRtOut', 'Chưa chọn clip nguồn.'); return null; }
    const map = lastMap || X.suggestMap(ssc, sc).map;
    return { sc, ssc, clip, map };
  }
  $('mxRtPreview').onclick = () => {
    const inp = rtInputs(); if (!inp) return;
    try {
      const r = X.previewRetarget(inp.ssc, inp.clip, inp.sc, inp.map, {
        proportion: $('mxRtProp').value, root: $('mxRtRoot').value,
        contact: $('mxRtContact').value, mirror: $('mxRtMirror').checked });
      lastPreview = r.anim;
      const e = r.error;
      out('mxRtOut', `<div class="note">Xem trước retarget <b>${esc(inp.clip.name)}</b> → rig đích (chưa áp dụng):<br>` +
        `· Lệch hướng xương: TB ${e.meanDirDeg}° · p95 <b>${e.p95DirDeg}°</b> · tối đa ${e.maxDirDeg}° @ ${esc(e.worstJoint || '')} (frame ${e.worstFrame}) — ${e.verdict}.<br>` +
        `· Lệch vị trí khớp (chuẩn hoá theo chiều cao): TB ${e.meanPosMm} mm · tối đa ${e.maxPosMm} mm.<br>` +
        `· Trượt chân sau giữ tiếp xúc: tối đa ${e.footSlideMaxRunMm} mm/chạm · lún sàn T ${e.floorPenMm.L} mm / P ${e.floorPenMm.R} mm.<br>` +
        `· Root co giãn ×${r.steps.scale} (${esc($('mxRtProp').value === 'leg' ? 'tỉ lệ chân' : $('mxRtProp').value === 'hip' ? 'cao hông' : 'không co giãn')}) · ${e.pairs} cặp xương.</div>`);
      A.log(`Retarget preview ${inp.clip.name}: max ${e.maxDirDeg}° (${e.verdict})`);
    } catch (e2) { out('mxRtOut', 'Xem trước lỗi: ' + esc(e2.message)); }
  };
  $('mxRtApply').onclick = () => {
    if (!lastPreview) { out('mxRtOut', 'Chưa có bản xem trước — bấm "Xem trước + đo sai số" trước.'); return; }
    if (S.anim) X.pushUndo(S.anim, S.anim.name + ' (trước retarget)');
    A.setAnim(lastPreview);
    out('mxRtOut', `Đã áp retarget: clip <b>${esc(lastPreview.name)}</b> (${lastPreview.n}f) làm clip đang phát.`);
    lastPreview = null;
    showUndoInfo();
    refreshClips();
  };

  /* ---- 7 · tự kiểm ---- */
  $('mxSelf').onclick = () => {
    try {
      const r = X.selfCheck();
      $('mxSelfOut').textContent = r.checks.map(c => `${c.st} · ${c.name} — ${c.value}${c.detail ? ' (' + c.detail + ')' : ''}`).join('\n')
        + `\nTỔNG: ${r.pass} PASS / ${r.fail} FAIL`;
    } catch (e) { $('mxSelfOut').textContent = 'Tự kiểm lỗi: ' + e.message; }
  };

  S.onAnim.push(refreshClips); S.onTarget.push(refreshClips);
  btn.addEventListener('click', () => setTimeout(refreshClips, 0));
  renderLib(); refreshClips(); showUndoInfo();
})();
