"use strict";
/* 29_ui_mocap2.js — giao diện MOCAP MỞ RỘNG (Đội C, v7).
   IIFE, theo mẫu 23_ui_parts.js. Chỉ append khối mới vào các pane đã có (#p-src,
   #p-solve) lúc khởi tạo; KHÔNG sửa 00_shell.html hay file khác.
   Mọi nút chỉ chạy khi người dùng bật — không đổi hành vi mặc định của mocap cũ.
   Áp tay/mặt tự động sau mỗi lần giải (qua S.onAnim) — chỉ khi S.mocap2.autoApply
   bật, nguồn là video/camera/live, và S.sol còn hiệu lực. */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!A || !S || !$('p-src') || !$('p-solve') || typeof MOCAP2 === 'undefined') return;
  const out = h => { const el = $('m2Out'); if (el) el.innerHTML = h; };
  const out2 = h => { const el = $('m2Out2'); if (el) el.innerHTML = h; };
  const esc2 = s => A.esc(String(s));
  const hasTake = () => { if (!S.raw) { out('Chưa có dữ liệu — phân tích video / tạo mẫu trước.'); return false; } return true; };
  const hasAnim = () => { if (!S.anim || !S.target) { out2('Chưa có clip đã giải — bấm “Giải lại” ở tab 3 trước.'); return false; } return true; };

  /* ---------- khối 1: tab Nguồn (#p-src) ---------- */
  const box1 = document.createElement('div');
  box1.innerHTML = `
  <h3>Mocap mở rộng — Tay · Mặt (MOCAP2)</h3>
  <div class="row"><label><input type="checkbox" id="m2Hands" checked> Theo dõi tay (MediaPipe Hands, 21 điểm/tay)</label></div>
  <div class="row"><label><input type="checkbox" id="m2Face" checked> Theo dõi đầu/mặt (FaceLandmarker: hướng đầu + há miệng/chớp mắt)</label></div>
  <div class="row"><label><input type="checkbox" id="m2AutoApply" checked> Tự áp tay + đầu vào clip sau mỗi lần giải</label></div>
  <div class="row"><button class="btn" id="m2RunFull">Phân tích video (Pose + Tay + Mặt)</button></div>
  <div class="row"><button class="btn sec" id="m2ApplyNow">Áp tay + đầu vào clip hiện tại</button></div>
  <div class="note">Tay chỉ theo được khi không che nhau / không ra khỏi khung hình. Mặt chỉ lấy hướng đầu + vài blendshape (há miệng, chớp mắt) — không có biểu cảm chi tiết. Model tay/mặt tải lười (chỉ khi bấm), lần đầu cần mạng.</div>
  <h3>Cắt đoạn · tốc độ · bước frame</h3>
  <div class="row"><label>Cắt frame</label><input type="number" id="m2Trim0" value="0" min="0" style="max-width:80px"><span class="mono">→</span><input type="number" id="m2Trim1" value="0" min="0" style="max-width:80px"><button class="btn sec" id="m2TrimGo">Cắt (Pose+Tay+Mặt)</button></div>
  <div class="row"><label>Tốc độ phát</label><select id="m2Speed"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option></select><button class="btn sec" id="m2SpeedGo">Xuất take theo tốc độ</button></div>
  <div class="row"><button class="tbtn" id="m2PrevF" title="Lùi 1 frame (phím ,)">⟨ 1 frame</button><button class="tbtn" id="m2NextF" title="Tiến 1 frame (phím .)">1 frame ⟩</button><span class="mono">Phím tắt: , . bước 1 frame · ← → đã có sẵn</span></div>
  <h3>Xử lý hàng loạt nhiều video</h3>
  <label class="file">🎬 Chọn nhiều video (mỗi file → 1 clip)…<input type="file" id="m2Batch" accept="video/*" multiple hidden></label>
  <div class="row"><button class="btn sec" id="m2RunBatch" disabled>Chạy hàng loạt</button><span class="mono" id="m2BatchInfo"></span></div>
  <h3>Xử lý video dài (&gt; 20 s) theo đoạn</h3>
  <div class="row"><label>Đoạn</label><input type="number" id="m2ChunkSec" value="5" min="2" max="30" step="1" style="max-width:64px"><span class="mono">giây · chồng lấn</span><input type="number" id="m2Overlap" value="0.5" min="0" max="2" step="0.1" style="max-width:64px"><span class="mono">giây</span></div>
  <div class="row"><button class="btn" id="m2LongGo">Xử lý video dài theo đoạn</button><button class="btn sec" id="m2LongCancel" disabled>Hủy (giữ đoạn đã xong)</button></div>
  <div class="note" id="m2LongProg">Video dài được chia đoạn, mỗi đoạn xong sẽ hiện ngay 1 clip trong danh sách clip (tab 3) trong khi các đoạn còn lại đang chạy. Nối đoạn: pha trộn vùng chồng lấn, đo giật ở chỗ nối.</div>
  <h3>Ghi hình live thành clip</h3>
  <div class="row"><button class="btn sec" id="m2Rec">● Ghi live (Pose + Tay + Mặt)</button><span class="mono" id="m2RecInfo">Cần bật camera trước (nút “Bật camera” ở trên).</span></div>
  <h3>Động tác mẫu mới (không cần video)</h3>
  <div class="row"><select id="m2Demo2"><option value="idle">Idle (đứng thở)</option><option value="bow">Cúi chào</option><option value="punch">Đấm</option><option value="dance">Nhảy múa</option><option value="sit">Ngồi</option><option value="climb">Leo</option><option value="meditate">Ngồi thiền</option><option value="run">Run (chạy)</option></select><button class="btn sec" id="m2Demo2Go">Tạo mẫu mới</button></div>
  <div class="note" id="m2Out">MOCAP2 sẵn sàng. Tay/mặt chưa phân tích.</div>`;
  $('p-src').appendChild(box1);

  /* ---------- khối 2: tab Giải & lọc (#p-solve) ---------- */
  const box2 = document.createElement('div');
  box2.innerHTML = `
  <h3>Mocap mở rộng — Lọc · Hiệu chuẩn · Khoá chân v2</h3>
  <div class="row"><label>Làm mượt</label><select id="m2Smooth"><option value="legacy" selected>Giữ bộ lọc hiện có (One-Euro trong tab)</option><option value="euro">One-Euro riêng (MOCAP2)</option><option value="kalman">Kalman vận tốc</option><option value="none">Không làm mượt</option></select></div>
  <div class="row"><label>Ngưỡng nhảy (m/frame)</label><input type="number" id="m2Jump" value="0.12" step="0.01" min="0.02" max="0.5" style="max-width:80px"><button class="btn sec" id="m2FilterGo">Lọc nâng cao rồi giải lại</button></div>
  <div class="note">Lọc nâng cao = nội suy theo vận tốc (đoạn mất) + loại điểm nhảy + làm mượt đã chọn. Lưu ý: nút “Giải lại” của tab vẫn chạy MOCAP.clean mặc định — muốn bỏ hẳn bước đó cần đội tích hợp thêm nhánh trong solveNow (xem báo cáo).</div>
  <div class="row"><button class="btn sec" id="m2Calib">Hiệu chuẩn tỉ lệ người trong video</button></div>
  <div class="row"><button class="btn sec" id="m2Rest">Phát hiện tư thế nghỉ (T/A)</button><select id="m2RestKind"><option value="rest">Nghỉ (tay buông)</option><option value="T">T-pose</option><option value="A">A-pose</option></select></div>
  <div class="row"><label>Lăn chân gót→mũi</label><input type="number" id="m2Heel" value="-12" step="1" style="max-width:64px" title="Góc mũi ngóc lúc gót chạm (độ)"><span class="mono">→</span><input type="number" id="m2Toe" value="28" step="1" style="max-width:64px" title="Góc mũi chúc lúc nhón (độ)"><button class="btn sec" id="m2FootV2">Khoá chân v2</button></div>
  <h3>Trạng thái (Idle / Walk / Run / Attack…)</h3>
  <div class="row"><button class="btn sec" id="m2DetectState">Nhận diện trạng thái trong video</button><button class="btn sec" id="m2StateQuality">Đo chất lượng theo trạng thái</button></div>
  <div class="row"><button class="btn" id="m2SolveState">Giải theo trạng thái (giữ đặc trưng)</button></div>
  <div class="note">Giải theo trạng thái: Run giữ pha bay (khoá chân chỉ khi chạm đất), Idle giữ nhịp thở (tắt khoá chân, làm mượt nhẹ), Attack giữ cú đòn sắc. Chi tiết trong báo cáo Đội C.</div>
  <div class="row"><button class="btn" id="m2ToBVH">Mocap → BVH (tải .bvh)</button><label><input type="checkbox" id="m2Overlay" checked> Khung xương tay đè lên video + viewport</label></div>
  <div class="row"><button class="btn sec" id="m2SelfCheck">Tự kiểm MOCAP2</button></div>
  <h3>Mô phỏng mocap từ FBX nguồn</h3>
  <div class="row"><button class="btn sec" id="m2MocapSim">🎭 Mở panel mô phỏng mocap (retarget FBX nguồn → rig đích)</button></div>
  <div class="note" id="m2Out2">Chưa chạy lọc/hiệu chuẩn.</div>`;
  $('p-solve').appendChild(box2);

  /* ---------- áp tay/mặt vào clip hiện tại ---------- */
  function applyCurrent() {
    if (!S.mocap2 || !S.anim || !S.target || !S.sol) return null;
    const m = S.mocap2;
    let hands = m.hands, face = m.face;
    if (hands && hands.fps !== S.anim.fps) hands = MOCAP2.resampleHandTake(hands, S.anim.fps);
    if (face && face.fps !== S.anim.fps) face = MOCAP2.resampleFaceTake(face, S.anim.fps);
    const r1 = hands ? MOCAP2.applyHandsToClip(S.target, S.anim, hands) : null;
    const r2 = face ? MOCAP2.applyHeadToClip(S.target, S.anim, face) : null;
    const msg = `Áp MOCAP2: tay ${r1 ? `${r1.frames} frame, ${r1.fingersApplied} khớp ngón${r1.usedIKFK2 ? ' (qua IKFK2)' : ' — rig không có xương ngón, chỉ xoay hướng bàn tay (' + r1.handOriented + ')'}` : 'chưa có'} · ` +
      `đầu ${r2 ? `${r2.frames} frame${r2.usedIKFK2 ? ' (qua IKFK2.neckBend)' : ''}` : 'chưa có'}` +
      (r1 && r1.missing.length ? ` · thiếu: ${esc2(r1.missing.slice(0, 3).join('; '))}` : '');
    A.log(msg);
    return { r1, r2, msg };
  }
  // tự áp sau mỗi lần giải (chỉ nguồn mocap thật, có sol)
  S.onAnim.push(() => {
    try {
      if (!S.mocap2 || !$('m2AutoApply') || !$('m2AutoApply').checked) return;
      if (!['video', 'camera', 'live'].includes(S.srcKind)) return;
      if (!S.sol || !S.anim) return;
      applyCurrent();
    } catch (e) { A.log('MOCAP2 tự áp lỗi: ' + e.message); }
  });
  $('m2ApplyNow').onclick = () => { const r = applyCurrent(); out(r ? r.msg : 'Chưa có clip/tay/mặt để áp.'); };

  /* ---------- nguồn: phân tích video đầy đủ ---------- */
  $('m2RunFull').onclick = async () => {
    const v = $('vid'); if (!v || !v.src) { out('Chưa chọn video — chọn video ở trên trước.'); return; }
    S.abort = new AbortController(); $('m2RunFull').disabled = true;
    try {
      const t0 = performance.now();
      const r = await MOCAP2.runVideoFull(v, { fps: +$('sFps').value, start: +$('sT0').value, end: +$('sT1').value || v.duration,
        model: $('sModel').value, delegate: $('sDel').value, customModel: $('fTask').files[0],
        hands: $('m2Hands').checked, face: $('m2Face').checked },
        (k, n) => { $('prog').style.width = ((k + 1) / n * 100) + '%'; }, A.log, S.abort.signal);
      S.mocap2 = { hands: r.hands, face: r.face, autoApply: true };
      A.log(`MOCAP2 xong ${r.take.n} frame trong ${((performance.now() - t0) / 1000).toFixed(1)} s · Pose thấy ${r.stats.poseOk}/${r.take.n} · tay ${r.stats.handFrames} frame·tay · mặt ${r.stats.faceFrames} frame`);
      out(`Phân tích xong: Pose ${r.stats.poseOk}/${r.take.n} frame · tay ${r.stats.handFrames} frame·tay · mặt ${r.stats.faceFrames} frame.`);
      await A.setTake(r.take, 'video');
      const ap = applyCurrent(); if (ap) out(ap.msg);
    } catch (e) { A.log('MOCAP2 lỗi: ' + e.message); out('Lỗi: ' + esc2(e.message)); }
    finally { $('m2RunFull').disabled = false; }
  };

  /* ---------- cắt / tốc độ / bước frame ---------- */
  $('m2TrimGo').onclick = async () => {
    if (!hasTake()) return;
    const f0 = +$('m2Trim0').value || 0, f1 = +$('m2Trim1').value || S.raw.n - 1;
    if (f1 <= f0) { out('Frame kết thúc phải lớn hơn frame bắt đầu.'); return; }
    const tk = MOCAP2.trimTake(S.raw, f0, f1);
    if (S.mocap2) { S.mocap2.hands = MOCAP2.trimHandTake(S.mocap2.hands, f0, f1); S.mocap2.face = MOCAP2.trimFaceTake(S.mocap2.face, f0, f1); }
    await A.setTake(tk, S.srcKind || 'video');
    out(`Đã cắt frame ${f0}→${f1}: còn ${tk.n} frame.`);
  };
  $('m2Speed').onchange = () => { $('speed').value = $('m2Speed').value; };
  $('m2SpeedGo').onclick = async () => {
    if (!hasTake()) return;
    const tk = MOCAP2.changeSpeed(S.raw, +$('m2Speed').value);
    await A.setTake(tk, S.srcKind || 'video');
    out(`Take theo tốc độ ${$('m2Speed').value}×: ${tk.n} frame @ ${tk.fps} fps.`);
  };
  const step = d => { if (!S.anim) return; S.playing = false; $('bPlay').textContent = '▶';
    S.frame = MOCAP2.stepFrame(S.frame, d, S.anim.n); $('scrub').value = S.frame; };
  $('m2PrevF').onclick = () => step(-1);
  $('m2NextF').onclick = () => step(1);
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === ',') step(-1); if (e.key === '.') step(1);
  });

  /* ---------- giải 1 take thành clip (dùng chung: hàng loạt + video dài) ---------- */
  function solveTakeToClip(tk, name, hands, face) {
    const tk2 = SOLVE.resample(tk, +$('oFps').value, 0, null);
    MOCAP.clean(tk2, { visThr: +$('cVis').value, hampelWin: +$('cHam').value, minCutoff: +$('cMin').value, beta: +$('cBeta').value, smooth: true });
    const sol = SOLVE.solve(S.target, tk2, { root: $('oRoot').value, footLock: $('oLock').checked, jump: $('oJump').checked,
      hands: $('oHands').checked, head: $('oHead').checked, faceFront: $('oFront').checked, loop: $('oLoop').checked,
      loopBlend: +$('oLoopB').value, smoothSigma: +$('cSig').value, name });
    S.clips.push({ ...sol.anim, name: sol.anim.name });
    if (hands || face) {
      const h2 = hands ? MOCAP2.resampleHandTake(hands, sol.anim.fps) : null;
      const f2 = face ? MOCAP2.resampleFaceTake(face, sol.anim.fps) : null;
      if (h2) MOCAP2.applyHandsToClip(S.target, sol.anim, h2);
      if (f2) MOCAP2.applyHeadToClip(S.target, sol.anim, f2);
    }
    return sol;
  }

  /* ---------- hàng loạt ---------- */
  let batchFiles = [];
  $('m2Batch').onchange = e => { batchFiles = [...e.target.files]; $('m2RunBatch').disabled = !batchFiles.length;
    $('m2BatchInfo').textContent = batchFiles.length ? batchFiles.length + ' video' : ''; };
  $('m2RunBatch').onclick = async () => {
    if (!batchFiles.length || !S.target) { out('Chọn video và rig đích trước.'); return; }
    $('m2RunBatch').disabled = true;
    const results = await MOCAP2.batchVideos(batchFiles, { fps: +$('sFps').value, model: $('sModel').value, delegate: $('sDel').value,
      hands: $('m2Hands').checked, face: $('m2Face').checked },
      p => { $('m2BatchInfo').textContent = `File ${p.file}/${p.files}: ${p.name}`; }, A.log);
    let added = 0;
    for (const r of results) {
      if (!r.ok) continue;
      try { solveTakeToClip(r.take, r.name.replace(/\.[^.]+$/, ''), r.hands, r.face); added++; }
      catch (e) { A.log(`Hàng loạt: giải ${r.name} lỗi: ${e.message}`); }
    }
    A.renderClips(); A.enable();
    out(`Hàng loạt xong: ${results.filter(r => r.ok).length}/${results.length} file chạy được, thêm ${added} clip.`);
    $('m2RunBatch').disabled = false;
  };

  /* ---------- video dài theo đoạn ---------- */
  let longAbort = null;
  $('m2LongCancel').onclick = () => { if (longAbort) longAbort.abort(); };
  $('m2LongGo').onclick = async () => {
    const v = $('vid');
    if (!v || (!v.src && !v.srcObject)) { out('Chưa chọn video — chọn video ở trên trước.'); return; }
    if (!S.target) { out('Chưa có rig đích.'); return; }
    const base = ($('eName').value || 'video_dai').replace(/[^\w\-.]+/g, '_');
    longAbort = new AbortController();
    $('m2LongGo').disabled = true; $('m2LongCancel').disabled = false;
    $('m2LongProg').textContent = 'Đang chia đoạn…';
    try {
      const r = await MOCAP2.processLongVideo(v, { fps: +$('sFps').value, model: $('sModel').value, delegate: $('sDel').value,
        customModel: $('fTask').files[0], hands: $('m2Hands').checked, face: $('m2Face').checked,
        chunkSec: +$('m2ChunkSec').value || 5, overlapSec: +$('m2Overlap').value || 0.5,
        onChunk: async (chunk, i, N) => {
          try { solveTakeToClip(chunk.take, base + '_doan' + (i + 1), chunk.hands, chunk.face); A.renderClips(); }
          catch (e) { A.log(`Đoạn ${i + 1} giải clip lỗi: ${e.message}`); }
        } },
        p => { $('prog').style.width = (p.pct * 100) + '%';
          $('m2LongProg').textContent = `${p.step} · ${(p.pct * 100).toFixed(0)}%` + (p.etaSec != null ? ` · còn ~${p.etaSec} s` : '') + ` · ${p.framesDone}/${p.totalFrames} frame`; },
        A.log, longAbort.signal);
      S.mocap2 = { hands: r.hands, face: r.face, autoApply: true };
      await A.setTake(r.take, 'video');
      const ap = applyCurrent(); if (ap) out(ap.msg);
      const seamTxt = r.seams.map(s => `nối @${s.time}s: ${s.jumpMm} mm (nền ${s.baselineMm} mm, ${s.status})`).join('<br>') || 'không có chỗ nối';
      $('m2LongProg').innerHTML = `Xong video dài: <b>${r.stats.totalFrames} frame</b> (${r.stats.seconds} s chạy, ${r.stats.framesPerSec} frame/s) · Pose thấy ${(r.stats.poseOkFrac * 100).toFixed(0)}% · RAM ước tính ${r.stats.estRamMB} MB<br>${seamTxt}`;
      out(`Video dài xong: ${r.stats.totalFrames} frame, ${r.stats.chunks} đoạn, giật nối lớn nhất ${Math.max(...r.seams.map(s => s.jumpMm), 0)} mm.`);
      A.log(`Video dài xong: ${r.stats.totalFrames} frame, ${r.stats.framesPerSec} frame/s, RAM ~${r.stats.estRamMB} MB`);
    } catch (e) {
      if (e.partial) {
        $('m2LongProg').textContent = `Đã hủy: giữ ${e.partial.chunksDone} đoạn đã xong (clip từng đoạn vẫn trong danh sách) + take đã gộp ${e.partial.take.n} frame.`;
        out('Đã hủy video dài — giữ lại các đoạn đã xong.');
        A.log('Video dài đã hủy: ' + e.message);
      } else { $('m2LongProg').textContent = 'Lỗi: ' + esc2(e.message); A.log('Video dài lỗi: ' + e.message); }
    } finally { longAbort = null; $('m2LongGo').disabled = false; $('m2LongCancel').disabled = true; }
  };

  /* ---------- ghi live ---------- */
  let liveAbort = null;
  $('m2Rec').onclick = async () => {
    const v = $('vid');
    if (liveAbort) { liveAbort.abort(); return; } // dừng: vòng recordLive tự thoát
    if (!v || !v.srcObject) { $('m2RecInfo').textContent = 'Chưa bật camera — bấm “Bật camera” ở trên trước.'; return; }
    liveAbort = new AbortController();
    $('m2Rec').textContent = '■ Dừng ghi live'; $('m2RecInfo').textContent = 'Đang ghi… bấm lại để dừng.';
    try {
      const r = await MOCAP2.recordLive(v, { fps: +$('sFps').value, seconds: 60, model: $('sModel').value, delegate: $('sDel').value,
        hands: $('m2Hands').checked, face: $('m2Face').checked },
        (k, n) => { $('m2RecInfo').textContent = `Đang ghi ${k + 1} frame…`; $('prog').style.width = ((k + 1) / n * 100) + '%'; },
        A.log, liveAbort.signal);
      if (r.frames > 5) {
        S.mocap2 = { hands: r.hands, face: r.face, autoApply: true };
        await A.setTake(r.take, 'live');
        const ap = applyCurrent(); if (ap) out(ap.msg);
        $('m2RecInfo').textContent = `Đã ghi ${r.frames} frame thành clip.`;
      } else $('m2RecInfo').textContent = 'Ghi quá ngắn (dừng sớm) — không tạo clip.';
    } catch (e) { A.log('Ghi live lỗi: ' + e.message); }
    finally { liveAbort = null; $('m2Rec').textContent = '● Ghi live (Pose + Tay + Mặt)'; }
  };

  /* ---------- mẫu mới ---------- */
  $('m2Demo2Go').onclick = async () => {
    const kind = $('m2Demo2').value;
    const tk = MOCAP2.synth2(kind, { seed: Math.floor(Math.random() * 1e6) });
    $('vVid').checked = false; $('views').classList.remove('withvid');
    A.log(`Tạo mẫu mới "${MOCAP2.KIND_LABEL[kind]}" (${tk.n} frame)`);
    await A.setTake(tk, 'demo2');
    out(`Mẫu mới “${MOCAP2.KIND_LABEL[kind]}”: ${tk.n} frame.`);
  };

  /* ---------- lọc / hiệu chuẩn / T-A / khoá chân v2 / BVH ---------- */
  $('m2FilterGo').onclick = async () => {
    if (!hasTake()) return;
    const method = $('m2Smooth').value;
    const filled = MOCAP2.fillGapsVelocity(S.raw, { visThr: +$('cVis').value });
    const spiked = MOCAP2.despike(S.raw, { jumpThr: +$('m2Jump').value });
    const sm = MOCAP2.smooth(S.raw, method, { minCutoff: +$('cMin').value, beta: +$('cBeta').value });
    A.log(`MOCAP2 lọc: lấp ${filled.filled} điểm (vận tốc, ${filled.gaps} đoạn) · gỡ ${spiked.removed} điểm nhảy · làm mượt: ${sm.method}`);
    out2(`Đã lọc: lấp ${filled.filled} điểm · gỡ ${spiked.removed} điểm nhảy · ${sm.method}. Đang giải lại…`);
    A.solveNow();
    out2(`Đã lọc + giải lại: lấp ${filled.filled} điểm · gỡ ${spiked.removed} điểm nhảy · ${sm.method}.`);
  };
  $('m2Calib').onclick = () => {
    if (!hasTake()) return;
    const c = MOCAP2.calibrate(S.raw, { sc: S.target });
    const h = `Người trong video: cao ≈ <b>${c.heightM} m</b> (thân ${c.torso} · chân ${c.leg} · tay ${c.arm} · vai ${c.shoulderW} m)` +
      (c.scaleToRig ? `<br>Tỉ lệ về rig đích (${c.rigH} m): <b>×${c.scaleToRig}</b> — SOLVE đã tự căn theo tỉ lệ xương nên chỉ dùng để kiểm tra.` : '<br>Chưa có rig đích để tính tỉ lệ.');
    out2(h); A.log(`Hiệu chuẩn: cao ${c.heightM} m, scale về rig ×${c.scaleToRig}`);
  };
  $('m2Rest').onclick = () => {
    if (!hasTake()) return;
    const r = MOCAP2.detectRestPose(S.raw);
    const want = $('m2RestKind').value;
    out2(`Tư thế nghỉ phát hiện ở frame <b>${r.frame}</b> (${r.time} s): tay buông ${r.armAngleDeg}° → dạng <b>${r.kind.toUpperCase()}</b>, yaw ${r.yaw} rad.` +
      (want !== r.kind ? `<br>Bạn chọn căn về <b>${want.toUpperCase()}</b> — SOLVE.solve hiện chưa nhận tham số rest-pose, cần đội tích hợp thêm (xem báo cáo).` : ''));
    A.log(`Tư thế nghỉ: frame ${r.frame}, dạng ${r.kind}, tay ${r.armAngleDeg}°`);
  };
  $('m2FootV2').onclick = () => {
    if (!hasAnim() || !S.sol) { out2('Cần clip đã giải có sol (khoá chân v2 dùng sol.contact).'); return; }
    try {
      const r = MOCAP2.footLockV2(S.target, S.anim, S.sol, { heelPitch: +$('m2Heel').value, toePitch: +$('m2Toe').value });
      out2(`Khoá chân v2: lăn gót→mũi ở ${r.applied} frame·chân${r.usedIKFK2 ? ' (ngón chân qua IKFK2.toeFlex)' : ' (tự xoay qua POSE)'}` +
        (r.missing.length ? ` · thiếu: ${esc2(r.missing.join('; '))}` : ''));
      A.log(`Khoá chân v2: ${r.applied} frame·chân`);
    } catch (e) { out2('Lỗi khoá chân v2: ' + esc2(e.message)); }
  };
  $('m2DetectState').onclick = () => {
    if (!hasTake()) return;
    try {
      const d = MOCAP2.detectState(S.raw);
      const segs = MOCAP2.detectStateWindows(S.raw, 2, 1);
      const top3 = Object.entries(d.scores).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, v]) => `${MOCAP2.STATE_LABEL[s]} ${v.toFixed(2)}`).join(' · ');
      out2(`Trạng thái: <b>${esc2(d.label)}</b> (tin cậy ${d.confidence}, hơn hạng 2 là ${d.margin})<br>Top 3: ${esc2(top3)}<br>Timeline (cửa sổ 2 s): ` +
        segs.map(s => `${s.t0}–${s.t1}s ${esc2(MOCAP2.STATE_LABEL[s.state])}`).join(' → ') +
        `<br><span class="mono">tốc độ hông ${d.features.hipSpeed} m/s · nhịp ${d.features.cadence} bước/s · bay ${(d.features.flightFrac * 100).toFixed(0)}% · thở ${d.features.breathAmpMm} mm</span>`);
      A.log(`Trạng thái: ${d.label} (${d.confidence}) — ${segs.length} đoạn`);
    } catch (e) { out2('Lỗi nhận diện trạng thái: ' + esc2(e.message)); }
  };
  $('m2StateQuality').onclick = () => {
    if (!hasTake()) return;
    try {
      const rows = MOCAP2.stateQuality(S.target, S.raw, S.anim, S.sol);
      out2('<table><tr><th>Kiểm tra</th><th>Giá trị</th><th></th></tr>' +
        rows.map(r => `<tr><td>${esc2(r[0])}<br><span class="mono">${esc2(r[3])}</span></td><td class="mono">${esc2(String(r[1]))}</td><td><span class="st ${r[2]}">${r[2]}</span></td></tr>`).join('') + '</table>');
      A.log(`Chất lượng theo trạng thái: ${rows.filter(r => r[2] === 'FAIL').length} FAIL / ${rows.length} hàng`);
    } catch (e) { out2('Lỗi đo chất lượng: ' + esc2(e.message)); }
  };
  $('m2SolveState').onclick = () => {
    if (!hasTake() || !S.target) return;
    try {
      const tk2 = SOLVE.resample(S.raw, +$('oFps').value, +$('oT0').value || 0, +$('oT1').value || null);
      MOCAP.clean(tk2, { visThr: +$('cVis').value, hampelWin: +$('cHam').value, minCutoff: +$('cMin').value, beta: +$('cBeta').value, smooth: true });
      const r = MOCAP2.solveWithState(S.target, tk2, null, { root: $('oRoot').value, footLock: $('oLock').checked, jump: $('oJump').checked,
        hands: $('oHands').checked, head: $('oHead').checked, faceFront: $('oFront').checked, loop: $('oLoop').checked,
        loopBlend: +$('oLoopB').value, smoothSigma: +$('cSig').value, name: ($('oName').value || 'Mocap') + '_' + (MOCAP2.detectState(tk2).state) });
      S.take = tk2; S.sol = r.sol; S.anim = r.sol.anim; S.frame = 0; S.activeClip = -1;
      $('scrub').max = r.sol.anim.n - 1; A.renderQuality(); for (const f of S.onAnim) f(S.anim);
      A.enable(); VIEW.frameAll();
      out2(`Đã giải theo trạng thái <b>${esc2(MOCAP2.STATE_LABEL[r.state])}</b>${r.confidence != null ? ' (tin cậy ' + r.confidence + ')' : ''}:<br>` + r.notes.map(n => esc2(n)).join('<br>'));
      A.log(`Giải theo trạng thái ${r.state}: ${r.notes.join(' ')}`);
    } catch (e) { out2('Lỗi giải theo trạng thái: ' + esc2(e.message)); }
  };
  $('m2ToBVH').onclick = () => {
    if (!hasAnim()) return;
    try {
      const r = MOCAP2.mocapToBVH(S.target, S.anim, { scale: +$('eBvhUnit').value });
      A.dl(r.text, ($('eName').value || 'mocap') + '_mocap2.bvh', 'text/plain');
      out2(`Đã tải BVH (${(r.text.length / 1024).toFixed(0)} KB) qua <b>${esc2(r.via)}</b>` + (r.verify ? ` · kiểm lại: ${esc2(r.verify.status)}` : ''));
      A.log(`Mocap → BVH qua ${r.via}: ${(r.text.length / 1024).toFixed(0)} KB`);
    } catch (e) { out2('Lỗi xuất BVH: ' + esc2(e.message)); }
  };
  $('m2SelfCheck').onclick = () => {
    const r = MOCAP2.selfCheck();
    out2(`<b>Tự kiểm MOCAP2: ${r.pass}/${r.total} PASS, ${r.fail} FAIL, ${r.skip} SKIP</b><table>` +
      r.checks.map(c => `<tr><td><span class="st ${c.status}">${c.status}</span></td><td>${esc2(c.name)}<br><span class="mono">${esc2(c.detail)}</span></td><td class="mono">${esc2(String(c.value))}</td></tr>`).join('') + '</table>');
    A.log(`MOCAP2 tự kiểm: ${r.pass}/${r.total} PASS, ${r.fail} FAIL`);
  };

  /* Đội MÔ PHỎNG MOCAP (v8): mở panel mô phỏng mocap từ FBX nguồn */
  $('m2MocapSim').onclick = () => { if (A.MOCAPSIMUI) A.MOCAPSIMUI.openPanel(); };

  /* ---------- overlay: tay đè lên video (2D) + viewport (3D) ---------- */
  S.hooks.push(f => {
    try {
      if (!$('m2Overlay') || !$('m2Overlay').checked || !S.mocap2 || !S.mocap2.hands) return;
      const hands = S.mocap2.hands, face = S.mocap2.face;
      const kH = Math.round((S.anim ? f * hands.fps / S.anim.fps : f));
      if (kH < 0 || kH >= hands.n) return;
      // 3D: điểm + đường tay lên viewport (quanh hông rig, như điểm Pose ở 12_ui)
      if (S.sol && S.targetItem && S.targetItem.W && S.anim) {
        const pr = S.sol.prep, W = S.targetItem.W, hp = M.m4pos(W[pr.roles.hips]);
        const ov = MOCAP2.overlayHands3D(hands, kH, { hip: hp, scale: pr.H / 1.7, yaw: S.sol.yaw0 || 0 });
        for (const p of ov.points) VIEW.overlay.points.push(p);
        for (const l of ov.lines) VIEW.overlay.lines.push(l);
      }
      // 2D: vẽ lên canvas video (#ov2d)
      const cv = $('ov2d'), v = $('vid');
      if (cv && v && v.videoWidth && $('views').classList.contains('withvid')) {
        const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
        cv.width = r.width * dpr; cv.height = r.height * dpr;
        const x = cv.getContext('2d');
        const vw = v.videoWidth, vh = v.videoHeight, s = Math.min(cv.width / vw, cv.height / vh), ox = (cv.width - vw * s) / 2, oy = (cv.height - vh * s) / 2;
        const P = p => [ox + p.x * vw * s, oy + p.y * vh * s];
        const o2 = MOCAP2.overlayHands2D(hands, kH);
        x.lineWidth = 2 * dpr;
        for (const l of o2.lines) { const a = P(l[0]), b = P(l[1]); x.strokeStyle = 'rgba(90,200,255,.95)'; x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.stroke(); }
        for (const p of o2.points) { const q = P(p); x.fillStyle = p.conf > 0.7 ? '#5ac8ff' : p.conf > 0.4 ? '#f2c14e' : '#ff6b6b'; x.beginPath(); x.arc(q[0], q[1], 3 * dpr, 0, 7); x.fill(); }
        const ar = face ? MOCAP2.headArrow(face, Math.round((S.anim ? f * face.fps / S.anim.fps : f))) : null;
        if (ar) { const q = P(ar), tx = ox + (ar.x + ar.dx) * vw * s, ty = oy + (ar.y + ar.dy) * vh * s;
          x.strokeStyle = '#7ee0b5'; x.lineWidth = 2.5 * dpr; x.beginPath(); x.moveTo(...q); x.lineTo(tx, ty); x.stroke();
          x.fillStyle = '#7ee0b5'; x.font = `${11 * dpr}px sans-serif`; x.fillText(`yaw ${ar.yaw}° pitch ${ar.pitch}°`, q[0] + 6, q[1] - 6); }
      }
    } catch (e) { /* overlay lỗi không được phá frame render */ }
  });

  A.log('MOCAP2 UI sẵn sàng (tab 1 Nguồn + tab 3 Giải & lọc).');
})();
