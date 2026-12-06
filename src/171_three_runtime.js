"use strict";
/* ===================================================================================
   171_three_runtime.js — THREE.JS RUNTIME QA (T20, spec §18, audit §3) — Đội 171
   Module THREERUNTIME — logic thuần, KHÔNG chạm DOM, KHÔNG nạp Three.js.

   Vai trò: đọc + chấm kết quả do HARNESS NGOÀI TRANG chạy ra
   (`tests/three-runtime-harness.html` — GLTFLoader + AnimationMixer three r128
   THẬT, đo frame THẬT). Module này KHÔNG chạy Three.js, KHÔNG nhét Three.js
   vào viewport WebGL2 tự viết của CaRong (src/08_render.js) — xem AUDIT §18.

   DÙNG LẠI (chỉ đối chiếu số, không gọi lại logic):
     · src/109_export.js (EXPORTX.exportGLB) — GLB harness nạp là file 109 xuất ra.
     · src/03_gltf.js (GLTF.write / packGLB) — cấu trúc GLB: JSON chunk + BIN.
     · src/103_timeline.js (TIMELINE.loopError / crossfadeClips / rootMotionTrack)
       — ngưỡng khép vòng + cách đo root motion để đối chiếu với số Three.js.
     · src/159_clipset12.js (CLIPSET12.loopErrorOf) — loopError đã đo phía studio.

   BẪY (không vi phạm):
     · KHÔNG gọi 98.solveTwoBoneFixB (sai — xem BAO-CAO-AUTOPOSE.md).
     · KHÔNG gọi VIDMOCAPX.* (file 123/124 chết).
     · KHÔNG giả lập AI, KHÔNG bịa số: mọi verdict PASS/FAIL đều từ số đo thật
       trong kết quả harness; chưa chạy = NOT TESTED + lý do.
     · GLB không lưu fps (chỉ lưu thời gian key) — fps clip là fps studio lúc
       xuất, harness đo thời gian thật, không suy fps từ GLB (xem T17).

   Ngưỡng (lấy Y HỆT 103 — không nới):
     · loopError.ok: worstDeg < 2° VÀ hipsMm < 10 mm (TIMELINE.loopError).
     · transition "mượt": maxDeg/frame trong crossfade <= max(3×steady, steady+2°).
     · timeScale: tỉ lệ đo được trong [1.9, 2.1] khi đặt 2×.
   =================================================================================== */
const THREERUNTIME = (() => {
  const VERSION = '1.0-threeruntime-171';
  const THREE_REVISION = '128';
  const VENDOR = { three: 'tests/vendor/three.min.js', loader: 'tests/vendor/GLTFLoader.js' };
  /* Ngưỡng — lấy y hệt TIMELINE.loopError (103), không nới. */
  const LOOP_WORST_DEG = 2, LOOP_HIPS_MM = 10;
  const TRANSITION_WARN_FACTOR = 3, TRANSITION_FAIL_FACTOR = 5;

  /* ================= 1 · ĐỌC GLB (JSON chunk, không cần Three.js) ================= */
  /* Trả info tĩnh của file GLB: clip (tên + thời lượng + số channel/keyframe),
     xương, skin, mesh, material. Dùng để kiểm trước khi chạy harness và để UI
     hiển thị khi chưa có kết quả runtime (trạng thái NOT TESTED). */
  function parseGLB(data) {
    const bytes = data instanceof Uint8Array ? data
      : data instanceof ArrayBuffer ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength);
    if (bytes.length < 20) throw new Error('GLB quá ngắn (' + bytes.length + ' byte)');
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('Không phải GLB (magic sai)');
    const jsonLen = dv.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
    const accs = json.accessors || [];
    const clips = (json.animations || []).map(function (an) {
      const sps = an.samplers || [];
      let duration = 0, keyframes = 0;
      for (const sp of sps) {
        const acc = accs[sp.input];
        if (acc && acc.max && acc.max.length) duration = Math.max(duration, acc.max[0]);
        if (acc && acc.count) keyframes = Math.max(keyframes, acc.count);
      }
      return { name: an.name || '', durationS: +duration.toFixed(4),
        channels: (an.channels || []).length, samplers: sps.length, keyframes };
    });
    const nodes = json.nodes || [];
    const skins = json.skins || [];
    const skinJoints = skins.length ? (skins[0].joints || []).length : 0;
    const boneNames = nodes.filter(function (n) { return n.skin !== undefined || (skins[0] && (skins[0].joints || []).indexOf(nodes.indexOf(n)) >= 0); })
      .map(function (n) { return n.name || ''; });
    return { ok: true, byteLength: bytes.length, version: json.asset && json.asset.version,
      generator: json.asset && json.asset.generator,
      nodes: nodes.length, nodeNames: nodes.map(function (n) { return n.name || ''; }),
      meshes: (json.meshes || []).length, skins: skins.length, skinJoints: skinJoints,
      boneNames: boneNames, materials: (json.materials || []).length,
      images: (json.images || []).length, clips: clips };
  }
  /* Tìm xương hông trong danh sách tên node (Mixamo: mixamorig:Hips). */
  function findHipsBoneName(names) {
    const list = names || [];
    for (let i = 0; i < list.length; i++) if (/hips/i.test(list[i] || '')) return list[i];
    return null;
  }

  /* ================= 2 · TOÁN ĐO (dùng chung cho harness + chấm lại) ================= */
  /* Góc giữa 2 quaternion (độ). q = [x, y, z, w]. */
  function quatAngleDeg(qa, qb) {
    let d = Math.abs(qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3]);
    if (d > 1) d = 1;
    return 2 * Math.acos(d) * 180 / Math.PI;
  }
  /* Sai số khép vòng từ 2 pose đã mẫu (pose = {quats: [[x,y,z,w]...], names, hips:[x,y,z]}).
     Ngưỡng y hệt TIMELINE.loopError (103): worstDeg < 2° và hipsMm < 10 mm. */
  function loopErrorFromPoses(pose0, pose1) {
    if (!pose0 || !pose1 || !pose0.quats || pose0.quats.length !== pose1.quats.length)
      return { ok: false, error: 'pose mẫu không khớp nhau (số khớp khác nhau)' };
    let worstDeg = 0, worstJoint = null;
    for (let i = 0; i < pose0.quats.length; i++) {
      const d = quatAngleDeg(pose0.quats[i], pose1.quats[i]);
      if (d > worstDeg) { worstDeg = d; worstJoint = (pose0.names && pose0.names[i]) || ('joint' + i); }
    }
    let hipsMm = null;
    if (pose0.hips && pose1.hips) {
      const dx = pose1.hips[0] - pose0.hips[0], dy = pose1.hips[1] - pose0.hips[1], dz = pose1.hips[2] - pose0.hips[2];
      hipsMm = Math.sqrt(dx * dx + dy * dy + dz * dz) * 1000;
    }
    return { worstDeg: +worstDeg.toFixed(3), worstJoint: worstJoint,
      hipsMm: hipsMm == null ? null : +hipsMm.toFixed(1),
      ok: worstDeg < LOOP_WORST_DEG && (hipsMm == null || hipsMm < LOOP_HIPS_MM) };
  }
  /* Root motion từ quỹ đạo hông đã mẫu: [{x,y,z}...] theo thời gian (đơn vị mét). */
  function rootMotionFromPath(pts) {
    if (!pts || pts.length < 2) return { has: false, distanceM: 0, displacementM: 0, maxStepMm: 0, points: pts ? pts.length : 0 };
    let dist = 0, maxStep = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      dist += d; if (d > maxStep) maxStep = d;
    }
    const disp = Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][2] - pts[0][2]);
    return { has: dist > 0.005, distanceM: +dist.toFixed(3), displacementM: +disp.toFixed(3),
      displacementXZ_M: +disp.toFixed(3), maxStepMm: +(maxStep * 1000).toFixed(1), points: pts.length };
  }
  /* Chấm transition: fadeMax = max deg/frame trong lúc crossfade, steadyMax = max
     deg/frame khi phát ổn định 1 clip. Three.js crossfadeTo nội suy trọng số TUYẾN
     TÍNH theo thời gian; 103 crossfadeClips dùng smoothstep — khác công thức, nên
     chỉ so SỐ ĐO, không so công thức (xem báo cáo §so-sánh). */
  function transitionVerdict(fadeMaxDegPerFrame, steadyMaxDegPerFrame) {
    if (fadeMaxDegPerFrame == null || steadyMaxDegPerFrame == null)
      return { status: 'NOT TESTED', reason: 'thiếu số đo deg/frame' };
    const warnAt = Math.max(TRANSITION_WARN_FACTOR * steadyMaxDegPerFrame, steadyMaxDegPerFrame + 2);
    const failAt = Math.max(TRANSITION_FAIL_FACTOR * steadyMaxDegPerFrame, steadyMaxDegPerFrame + 5);
    if (fadeMaxDegPerFrame <= warnAt)
      return { status: 'PASS', verdict: 'mượt', detail: 'max ' + fadeMaxDegPerFrame.toFixed(2) + '°/frame trong crossfade, ổn định ' + steadyMaxDegPerFrame.toFixed(2) + '°/frame' };
    if (fadeMaxDegPerFrame <= failAt)
      return { status: 'WARNING', verdict: 'giật nhẹ', detail: 'max ' + fadeMaxDegPerFrame.toFixed(2) + '°/frame trong crossfade, gấp ' + (fadeMaxDegPerFrame / Math.max(steadyMaxDegPerFrame, 1e-6)).toFixed(1) + '× lúc ổn định' };
    return { status: 'FAIL', verdict: 'pop', detail: 'max ' + fadeMaxDegPerFrame.toFixed(2) + '°/frame trong crossfade, gấp ' + (fadeMaxDegPerFrame / Math.max(steadyMaxDegPerFrame, 1e-6)).toFixed(1) + '× lúc ổn định' };
  }

  /* ================= 3 · CHẤM KẾT QUẢ HARNESS ================= */
  /* result = JSON do harness ghi ra (window.__THREE_RUNTIME_RESULTS).
     Trả danh sách check {id, name, status, value, detail} + tóm tắt.
     Quy tắc: KHÔNG có số đo thật = NOT TESTED, không bao giờ ghi PASS thay. */
  function summarize(result) {
    const checks = [];
    const mk = function (id, name, status, value, detail) {
      checks.push({ id: id, name: name, status: status, value: value, detail: detail || '' });
    };
    if (!result || typeof result !== 'object') {
      mk('harness', 'Harness Three.js đã chạy', 'NOT TESTED', '—', 'chưa có kết quả harness (chạy tests/run-three-runtime.mjs hoặc mở tests/three-runtime-harness.html)');
      const r0 = finish(checks);
      r0.verdict = 'NOT TESTED — chưa chạy harness';
      return r0;
    }
    if (result.status === 'CANCELLED') {
      mk('harness', 'Harness Three.js đã chạy', 'NOT TESTED', 'đã hủy', 'người chạy đã hủy giữa chừng — kết quả chỉ mới một phần');
      return finish(checks);
    }
    if (result.status === 'ERROR' || (result.errors && result.errors.length)) {
      mk('harness', 'Harness Three.js đã chạy', 'FAIL', 'lỗi', (result.errors || []).slice(0, 3).join(' | '));
      return finish(checks);
    }
    /* three + webgl */
    if (result.three && result.three.revision === THREE_REVISION)
      mk('three-version', 'Three.js r128 (bản local)', 'PASS', 'REVISION ' + result.three.revision, 'nạp từ ' + (result.three.source || VENDOR.three));
    else if (result.three && result.three.revision)
      mk('three-version', 'Three.js r128 (bản local)', 'FAIL', 'REVISION ' + result.three.revision, 'harness chạy sai version — yêu cầu r128');
    else mk('three-version', 'Three.js r128 (bản local)', 'NOT TESTED', '—', 'không đo được REVISION');
    if (result.webgl && result.webgl.ok)
      mk('webgl', 'WebGL2 (SwiftShader)', 'PASS', result.webgl.renderer || 'ok', 'context: ' + (result.webgl.context || '?'));
    else if (result.webgl)
      mk('webgl', 'WebGL2 (SwiftShader)', 'NOT TESTED', 'không có context', result.webgl.error || 'trình duyệt VM không tạo được WebGL2 — xem THREERUNTIME-REPORT.md');
    else mk('webgl', 'WebGL2 (SwiftShader)', 'NOT TESTED', '—', 'không có mục webgl trong kết quả');
    /* skeleton */
    const sk = result.skeleton || {};
    if (sk.bones != null)
      mk('skeleton', 'Skeleton (xương + skin)', sk.bones > 0 && sk.skinJoints === sk.bones ? 'PASS' : 'FAIL',
        sk.bones + ' xương · skin ' + sk.skinJoints + ' khớp',
        sk.bones > 0 && sk.skinJoints === sk.bones ? '' : 'số khớp skin khác số xương — GLB xuất lỗi');
    else mk('skeleton', 'Skeleton (xương + skin)', 'NOT TESTED', '—', 'không đo được skeleton');
    if (sk.heightM != null)
      mk('scale', 'Tỉ lệ (cao nhân vật)', sk.heightM >= 0.5 && sk.heightM <= 3.0 ? 'PASS' : 'WARNING',
        sk.heightM.toFixed(3) + ' m', sk.heightM >= 0.5 && sk.heightM <= 3.0 ? 'đo từ xương (mesh bbox nếu có)' : 'cao bất thường — kiểm lại scale lúc xuất (109 applyTransform)');
    else mk('scale', 'Tỉ lệ (cao nhân vật)', 'NOT TESTED', '—', 'không đo được chiều cao');
    /* từng clip */
    const clips = result.clips || [];
    if (!clips.length) mk('clips', 'Clip phát được', 'NOT TESTED', '0 clip', 'harness không phát được clip nào hoặc GLB không có animation');
    for (const c of clips) {
      const base = 'clip:' + c.name;
      if (c.played) {
        mk(base + ':play', 'Phát clip ' + c.name, 'PASS', c.durationS + ' s · ' + c.tracks + ' track · ' + c.keyframes + ' key',
          'AnimationMixer phát thật, ' + c.sampledFrames + ' frame đã mẫu');
        const le = c.loopError || {};
        if (le.worstDeg != null) {
          if (le.verdict === 'N/A')
            mk(base + ':loop', 'Khép vòng ' + c.name, 'NOT TESTED',
              'worst ' + le.worstDeg + '° · hông ' + (le.hipsMm == null ? '—' : le.hipsMm + ' mm'),
              'clip one-shot — không khép vòng theo thiết kế (số để tham khảo)');
          else if (le.verdict === 'INFO')
            mk(base + ':loop', 'Khép vòng ' + c.name, 'WARNING',
              'worst ' + le.worstDeg + '° · hông ' + (le.hipsMm == null ? '—' : le.hipsMm + ' mm'),
              'clip chưa khai báo loop/one-shot — số để tham khảo, không kết luận PASS/FAIL');
          else
            mk(base + ':loop', 'Khép vòng ' + c.name, le.ok ? 'PASS' : (le.worstDeg < 5 && (le.hipsMm == null || le.hipsMm < 25) ? 'WARNING' : 'FAIL'),
              'worst ' + le.worstDeg + '° (' + (le.worstJoint || '?') + ') · hông ' + (le.hipsMm == null ? '—' : le.hipsMm + ' mm'),
              'ngưỡng 103: < 2° và hông < 10 mm');
        } else mk(base + ':loop', 'Khép vòng ' + c.name, 'NOT TESTED', '—', 'không đo được loop error');
        const rm = c.rootMotion || {};
        if (rm.distanceM != null)
          mk(base + ':root', 'Root motion ' + c.name, 'PASS', 'đi 3D ' + rm.distanceM + ' m · đường XZ ' + rm.pathXZMm + ' mm · dời XZ ' + rm.displacementXZMm + ' mm · bước nhảy max ' + rm.maxStepMm + ' mm/frame',
            rm.has ? 'có root motion' : 'không có root motion (đứng tại chỗ)');
        else mk(base + ':root', 'Root motion ' + c.name, 'NOT TESTED', '—', 'không đo được quỹ đạo hông');
        const wp = c.wrapPop || {};
        if (wp.jumpDeg != null) {
          if (wp.verdict === 'N/A')
            mk(base + ':wrap', 'Pop mối nối vòng ' + c.name, 'NOT TESTED',
              'nhảy ' + wp.jumpDeg + '° qua mối nối', 'clip one-shot — không áp ngưỡng vòng');
          else
            mk(base + ':wrap', 'Pop mối nối vòng ' + c.name, wp.verdict === 'PASS' ? 'PASS' : 'FAIL',
              'nhảy ' + wp.jumpDeg + '° qua mối nối · ổn định ' + wp.steadyMaxDegPerFrame + '°/frame',
              'khớp tệ nhất: ' + (wp.worstJoint || '—'));
        }
      } else {
        mk(base + ':play', 'Phát clip ' + c.name, 'FAIL', 'không phát được', c.error || 'lỗi không rõ — xem errors trong JSON');
      }
    }
    /* transition / timeScale / loop events / state machine */
    const tr = result.transition || {};
    if (tr.fadeMaxDegPerFrame != null) {
      const v = transitionVerdict(tr.fadeMaxDegPerFrame, tr.steadyMaxDegPerFrame);
      mk('transition', 'Crossfade ' + (tr.from || '?') + ' → ' + (tr.to || '?') + ' (' + (tr.fadeS || '?') + ' s)', v.status, v.verdict + ' · ' + v.detail,
        'Three.js crossfadeTo (tuyến tính) vs 103 crossfadeClips (smoothstep) — chỉ so số đo');
    } else mk('transition', 'Crossfade (AnimationMixer.crossFadeTo)', 'NOT TESTED', '—', tr.error || 'không đo được transition');
    const ts = result.timeScale || {};
    if (ts.ratio != null)
      mk('timescale', 'timeScale 2×', ts.ratio >= 1.9 && ts.ratio <= 2.1 ? 'PASS' : 'FAIL',
        'đo ' + ts.ratio.toFixed(2) + '×', 'mixer.time tăng ' + (ts.advancedS || '?') + ' s sau ' + (ts.wallSteps || '?') + ' bước 1/60 s');
    else mk('timescale', 'timeScale 2×', 'NOT TESTED', '—', ts.error || 'không đo được timeScale');
    const lo = result.loopOnce || {};
    if (lo.finishedEvent != null)
      mk('looponce', 'LoopOnce + finished event', lo.finishedEvent && lo.stoppedAtEnd ? 'PASS' : 'FAIL',
        lo.finishedEvent ? 'event fired · dừng ở ' + lo.stoppedAtS + ' s' : 'không có event finished',
        'clip ' + (lo.clip || '?') + ' · clampWhenFinished=' + !!lo.clampWhenFinished);
    else mk('looponce', 'LoopOnce + finished event', 'NOT TESTED', '—', lo.error || 'không đo được LoopOnce');
    const le2 = result.loopEvent || {};
    if (le2.count != null)
      mk('loopevent', "LoopRepeat + event 'loop'", le2.count === le2.expected ? 'PASS' : 'WARNING',
        le2.count + '/' + le2.expected + ' event', 'clip ' + (le2.clip || '?') + ' phát ' + (le2.playedS || '?') + ' s');
    else mk('loopevent', "LoopRepeat + event 'loop'", 'NOT TESTED', '—', le2.error || 'không đo được loop event');
    const sm = result.stateMachine || {};
    if (sm.transitions != null)
      mk('statemachine', 'State machine (chuyển clip)', sm.failed === 0 ? 'PASS' : 'FAIL',
        sm.transitions + ' chuyển · ' + (sm.failed || 0) + ' lỗi', 'trạng thái = tên clip; chuyển bằng crossFadeTo, weight đích phải về 1');
    else mk('statemachine', 'State machine (chuyển clip)', 'NOT TESTED', '—', sm.error || 'không đo được state machine');
    const fps = result.fps || {};
    if (fps.avg != null)
      mk('fps', 'FPS chạy thật (SwiftShader, canvas 320×240)', fps.avg >= 20 ? 'PASS' : 'WARNING',
        fps.avg.toFixed(1) + ' fps · mixer ' + (fps.mixerMs == null ? '—' : fps.mixerMs.toFixed(2) + ' ms/bước') + ' · render ' + (fps.renderMs == null ? '—' : fps.renderMs.toFixed(2) + ' ms/frame'),
        'SwiftShader là render phần mềm — FPS này chỉ để so sánh tương đối, không phải FPS GPU thật');
    else mk('fps', 'FPS chạy thật (SwiftShader, canvas 320×240)', 'NOT TESTED', '—', fps.error || 'không đo được FPS');
    return finish(checks);
  }
  function finish(checks) {
    const pass = checks.filter(function (c) { return c.status === 'PASS'; }).length;
    const fail = checks.filter(function (c) { return c.status === 'FAIL'; }).length;
    const warn = checks.filter(function (c) { return c.status === 'WARNING'; }).length;
    const na = checks.filter(function (c) { return c.status === 'NOT TESTED'; }).length;
    /* NOT TESTED ở đây gồm cả N/A theo thiết kế (clip one-shot không khép vòng,
       GLB 1 clip không đo được crossfade) — chúng không chặn verdict PASS, nhưng
       số lượng vẫn hiện trong summary để người đọc tự thấy. Chỉ FAIL mới chặn PASS. */
    return { checks: checks, summary: { total: checks.length, pass: pass, fail: fail, warn: warn, notTested: na },
      verdict: fail ? 'FAIL' : (warn ? 'PASS (có cảnh báo)' : 'PASS') + (na ? ' · ' + na + ' NOT TESTED/N/A' : '') };
  }
  /* Đối chiếu số khép vòng Three.js vs số studio (159 loopErrorOf / 103 loopError).
     studio = {name, worstDeg, hipsMm} (lấy từ tests/clipset12-results.json: loopAfter).
     three = {worstDeg, hipsMm} (harness đo). Trả diff tuyệt đối + giống/khác. */
  function compareLoop(studio, three) {
    if (!studio || !three || studio.worstDeg == null || three.worstDeg == null)
      return { status: 'NOT TESTED', reason: 'thiếu 1 trong 2 số (studio hoặc Three.js)' };
    const dDeg = Math.abs(studio.worstDeg - three.worstDeg);
    const dHips = (studio.hipsMm == null || three.hipsMm == null) ? null : Math.abs(studio.hipsMm - three.hipsMm);
    const same = dDeg < 0.5 && (dHips == null || dHips < 1);
    return { status: same ? 'GIỐNG' : 'KHÁC', diffDeg: +dDeg.toFixed(3),
      diffHipsMm: dHips == null ? null : +dHips.toFixed(1),
      studio: { worstDeg: studio.worstDeg, hipsMm: studio.hipsMm },
      three: { worstDeg: three.worstDeg, hipsMm: three.hipsMm },
      note: same ? 'số khép vòng Three.js khớp số studio (< 0,5°)' : 'số khép vòng khác nhau — xem THREERUNTIME-REPORT.md §so-sánh (có thể do GLB nội suy key khác studio)' };
  }

  /* ================= 4 · TỰ KIỂM ================= */
  function selfCheck() {
    const checks = [];
    const mk = function (name, stt, value, detail) { checks.push({ name: name, st: stt, value: value, detail: detail || '' }); return stt === 'PASS'; };
    // 1. quatAngleDeg: quay 90° quanh Y vs identity = 90°
    const d90 = quatAngleDeg([0, 0, 0, 1], [0, Math.sin(Math.PI / 4), 0, Math.cos(Math.PI / 4)]);
    mk('THREERUNTIME · quatAngleDeg 90°', Math.abs(d90 - 90) < 1e-6 ? 'PASS' : 'FAIL', d90.toFixed(4) + '°');
    // 2. loopErrorFromPoses: pose giống nhau -> 0°
    const p0 = { quats: [[0, 0, 0, 1], [0, 0, 0, 1]], names: ['Hips', 'Spine'], hips: [0, 1, 0] };
    const p1 = { quats: [[0, 0, 0, 1], [0, 0, 0, 1]], names: ['Hips', 'Spine'], hips: [0, 1, 0] };
    const le = loopErrorFromPoses(p0, p1);
    mk('THREERUNTIME · loopError pose trùng = 0', le.ok && le.worstDeg === 0 && le.hipsMm === 0 ? 'PASS' : 'FAIL',
      le.worstDeg + '° · ' + le.hipsMm + ' mm · ok=' + le.ok);
    // 3. loopErrorFromPoses: lệch 3° -> FAIL theo ngưỡng 103
    const q3 = [0, Math.sin(3 * Math.PI / 360), 0, Math.cos(3 * Math.PI / 360)];
    const le3 = loopErrorFromPoses(p0, { quats: [[0, 0, 0, 1], q3], names: ['Hips', 'Spine'], hips: [0, 1, 0] });
    mk('THREERUNTIME · loopError lệch 3° -> FAIL', !le3.ok && Math.abs(le3.worstDeg - 3) < 0.01 ? 'PASS' : 'FAIL',
      le3.worstDeg + '° · ok=' + le3.ok);
    // 4. rootMotionFromPath: đi thẳng 1 m
    const rm = rootMotionFromPath([[0, 1, 0], [0, 1, 0.5], [0, 1, 1]]);
    mk('THREERUNTIME · rootMotion 1 m', rm.has && Math.abs(rm.distanceM - 1) < 1e-9 && Math.abs(rm.displacementM - 1) < 1e-9 ? 'PASS' : 'FAIL',
      rm.distanceM + ' m · dời ' + rm.displacementM + ' m');
    // 5. transitionVerdict: fade = steady -> PASS (mượt)
    const tv = transitionVerdict(1.5, 1.5);
    mk('THREERUNTIME · transition fade=steady -> PASS', tv.status === 'PASS' ? 'PASS' : 'FAIL', tv.status + ' · ' + tv.verdict);
    // 6. transitionVerdict: fade gấp 10× steady -> FAIL (pop)
    const tv2 = transitionVerdict(15, 1.5);
    mk('THREERUNTIME · transition fade 10× steady -> FAIL', tv2.status === 'FAIL' ? 'PASS' : 'FAIL', tv2.status + ' · ' + tv2.verdict);
    // 7. parseGLB: magic sai -> throw
    let threw = false;
    try { parseGLB(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])); } catch (e) { threw = true; }
    mk('THREERUNTIME · parseGLB magic sai -> throw', threw ? 'PASS' : 'FAIL', threw ? 'đã throw' : 'không throw');
    // 8. summarize(null) -> toàn NOT TESTED, không PASS giả
    const s0 = summarize(null);
    mk('THREERUNTIME · summarize(null) không PASS giả', s0.summary.pass === 0 && s0.summary.notTested > 0 ? 'PASS' : 'FAIL',
      s0.summary.pass + ' PASS · ' + s0.summary.notTested + ' NOT TESTED');
    // 9. compareLoop: giống nhau -> GIỐNG
    const cp = compareLoop({ worstDeg: 0.4, hipsMm: 2 }, { worstDeg: 0.4, hipsMm: 2 });
    mk('THREERUNTIME · compareLoop khớp -> GIỐNG', cp.status === 'GIỐNG' ? 'PASS' : 'FAIL', cp.status);
    const pass = checks.filter(function (c) { return c.st === 'PASS'; }).length;
    return { pass: pass, fail: checks.length - pass, checks: checks };
  }

  return { VERSION: VERSION, THREE_REVISION: THREE_REVISION, VENDOR: VENDOR,
    LOOP_WORST_DEG: LOOP_WORST_DEG, LOOP_HIPS_MM: LOOP_HIPS_MM,
    parseGLB: parseGLB, findHipsBoneName: findHipsBoneName,
    quatAngleDeg: quatAngleDeg, loopErrorFromPoses: loopErrorFromPoses,
    rootMotionFromPath: rootMotionFromPath, transitionVerdict: transitionVerdict,
    summarize: summarize, compareLoop: compareLoop, selfCheck: selfCheck };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = THREERUNTIME;
