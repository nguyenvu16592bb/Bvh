"use strict";
/* ===================================================================================
   88_ikpole.js — IK SOLVER + POLE TARGET + HIỆU CHUẨN POLE_ANGLE (Đội C, v9)
   Logic thuần (không chạm DOM), dùng LẠI solver đã có — không viết solver mới:
   - IK 2-bone: POSE.twoBone (10_pose.js) cho cả 4 chi tay L/R + chân L/R.
   - Chuỗi + cực mặc định: IKFK2.chains / IKFK2.defaultPole (26_ikfk2.js),
     fallback POSE.chainsOf / POSE.poleOf khi chưa có IKFK2.
   - Cực lưu theo chuỗi, đồng bộ sang IKFK2.st(sc).poles + IKFK3.setPole (54)
     khi 2 module đó có mặt (guard + try/catch — đồng bộ hỏng không làm hỏng lõi).
   - Gap 7 (quan trọng nhất): hiệu chuẩn pole_angle TỰ ĐỘNG theo nhân vật —
     quét 0°→360°, ở mỗi góc giải IK 2-bone tới đích FK mẫu rồi đo sai số vị
     trí khớp giữa (khuỷu/gối) so với khớp giữa THẬT; chọn góc sai số nhỏ nhất.
     KHÔNG hardcode góc nào (số 30° của audit v6 chỉ là tham chiếu, cấm copy).
   - Gap 8: pole target kéo được — module cấp poleHandleInfo / overlayData /
     hitTestPole / createPoleTool (tool tương thích VIEW.setTool); việc nối tool
     vào bộ chọn mode (13_ui_rig.js) thuộc đội tích hợp, xem IKPOLE.HOOK_SPEC.
   Mọi hàm kiểm tra xương tồn tại trước khi dùng: thiếu thì trả
   { ok:false, missing:[...] } chứ không crash.
   Trạng thái theo scene: sc.ikpole = { poles, calibrated, targets, enabled,
   blend, poleAngles } — đúng mẫu sc.ikfk2 / sc.ikfk3.
   Đơn vị: mét cho vị trí, độ cho góc hiển thị, mm cho sai số hiển thị.
   Định nghĩa pole_angle: góc xoay của hướng cực quanh trục gốc→đầu mút,
   đo từ hướng gập lúc nghỉ (hướng lệch của khớp giữa so với đường gốc→đầu
   mút ở tư thế nghỉ; chi duỗi thẳng thì lấy hướng gập của chuỗi: chân → trước,
   tay → sau — cùng quy ước POSE.poleOf). Vị trí cực = điểm trên trục
   gốc→đầu mút ngang khớp giữa (nghỉ) + hướng(góc) × 0,6 × tổng dài chi —
   đặt cực trên trục (không đặt tại khớp giữa) để thành phần vuông góc của
   cực đúng bằng hướng(góc): nếu đặt tại khớp giữa thì độ lệch nghỉ của
   khuỷu/gối sẽ "kéo" hướng cực, làm bảng hiệu chuẩn gần như phẳng ở tay
   (đã đo: tay monk lệch nghỉ lớn, spread cả bảng chỉ ~0,4 mm trước khi sửa).
   Góc được hiệu chuẩn trong khung nghỉ nên cực lưu là điểm thế giới cố
   định, không trôi theo tư thế hiện tại.
   =================================================================================== */
const IKPOLE = (() => {
  const hasIKFK2 = () => typeof IKFK2 !== 'undefined';
  const hasIKFK3 = () => typeof IKFK3 !== 'undefined';
  const hasPOSE = () => typeof POSE !== 'undefined';

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) {
    if (!sc.ikpole) sc.ikpole = {
      poles: {},       // key -> [x,y,z] cực đã lưu theo chuỗi
      calibrated: {},  // key -> {angle, errorMm, maxMm, step, samples, table, at}
      targets: {},     // key -> [x,y,z] đích IK đã lưu theo chuỗi
      enabled: {},     // key -> true/false (mặc định: bật khi chuỗi có đủ xương)
      blend: {},       // key -> 0..1 (mặc định 1 = IK hẳn)
      poleAngles: {},  // key -> góc pole_angle (độ, 0..360) đang áp
    };
    return sc.ikpole;
  }

  const CHAIN_KEYS = ['armL', 'armR', 'legL', 'legR'];
  const META = {
    armL: { label: 'Tay trái', color: [1, 0.6, 0.15], bend: 'back' },
    armR: { label: 'Tay phải', color: [1, 0.35, 0.6], bend: 'back' },
    legL: { label: 'Chân trái', color: [0.3, 0.85, 1], bend: 'front' },
    legR: { label: 'Chân phải', color: [0.3, 0.95, 0.45], bend: 'front' },
  };
  const NEED_ROLES = {
    armL: ['upperarm_L', 'lowerarm_L', 'hand_L'],
    armR: ['upperarm_R', 'lowerarm_R', 'hand_R'],
    legL: ['upperleg_L', 'lowerleg_L', 'foot_L'],
    legR: ['upperleg_R', 'lowerleg_R', 'foot_R'],
  };
  const CALIBRATION_DEFAULTS = { step: 5 };

  /* ---------------- mô tả chuỗi ---------------- */
  function chains(sc) {
    const out = {};
    let base = null;
    if (hasIKFK2()) { try { base = IKFK2.chains(sc); } catch (e) { base = null; } }
    if (!base && hasPOSE()) base = POSE.chainsOf(sc);
    if (!base) return out;
    for (const key of CHAIN_KEYS) {
      const d = base[key];
      if (!d || d.type !== 'two' || !d.joints || d.joints.length !== 3) continue;
      out[key] = { key, label: META[key].label, type: 'two', joints: d.joints.slice(), bend: META[key].bend, color: META[key].color.slice(), solver: 'twoBone' };
    }
    return out;
  }
  const chainKeys = sc => Object.keys(chains(sc));
  function descOf(sc, key) { return chains(sc)[key] || null; }
  /* xương nào thiếu cho chuỗi (trả tên vai trò, không throw) */
  function missingFor(sc, key) {
    const R = SK.roles(sc), need = NEED_ROLES[key];
    if (!need) return ['chuỗi không có: ' + key];
    return need.filter(r => R[r] == null);
  }
  function describe(sc) {
    return CHAIN_KEYS.map(key => {
      const d = descOf(sc, key), miss = missingFor(sc, key);
      return { key, label: META[key].label, ok: !!d && !miss.length, missing: miss,
        joints: d ? d.joints.slice() : [], names: d ? d.joints.map(j => sc.nodes[j].name) : [] };
    });
  }

  /* ---------------- bật/tắt + blend + đích ---------------- */
  function setEnabled(sc, key, on) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key].concat(missingFor(sc, key)) };
    st(sc).enabled[key] = !!on;
    return { ok: true, key, enabled: !!on };
  }
  function isEnabled(sc, key) {
    if (!descOf(sc, key)) return false;
    const v = st(sc).enabled[key];
    return v == null ? true : !!v;   // mặc định bật
  }
  function setBlend(sc, key, v) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key] };
    st(sc).blend[key] = M.clamp(v, 0, 1);
    return { ok: true, key, blend: st(sc).blend[key] };
  }
  function getBlend(sc, key) { const v = st(sc).blend[key]; return v == null ? 1 : v; }
  function setTarget(sc, key, target) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key] };
    if (!target || target.length !== 3 || target.some(v => !Number.isFinite(v))) return { ok: false, missing: ['đích phải là [x, y, z] số'] };
    st(sc).targets[key] = target.map(v => +v.toFixed(4));
    return { ok: true, key, target: st(sc).targets[key].slice() };
  }
  function getTarget(sc, key) { const t = st(sc).targets[key]; return t ? t.slice() : null; }

  /* ---------------- hình học cực ---------------- */
  /* hướng gập lúc nghỉ + trục chi + tổng dài (khung tham chiếu của pole_angle) */
  function poleRefDir(sc, desc) {
    const W0 = SK.worldRest(sc), [a, b, c] = desc.joints;
    const A = POSE.posOf(W0, a), B = POSE.posOf(W0, b), C = POSE.posOf(W0, c);
    const u = M.norm(M.sub(C, A));
    if (M.len(u) < 1e-9) return null;
    const L = M.dist(A, B) + M.dist(B, C);
    let d = M.sub(M.sub(B, A), M.scl(u, M.dot(M.sub(B, A), u)));   // lệch khớp giữa khỏi đường gốc→đầu mút
    if (M.len(d) < 0.02 * L) { const F = POSE.frontOf(sc); d = desc.bend === 'front' ? F : M.scl(F, -1); }
    const axisPt = M.add(A, M.scl(u, M.dot(M.sub(B, A), u)));   // hình chiếu khớp giữa lên trục chi (nơi đặt cực)
    return { u, dir: M.norm(d), L, A, B, C, axisPt, perpLen: M.len(M.sub(M.sub(B, A), M.scl(u, M.dot(M.sub(B, A), u)))) };
  }
  /* vị trí cực ứng với góc pole_angle (độ) — tính trong khung nghỉ */
  function poleAngleToPole(sc, key, angleDeg) {
    const d = descOf(sc, key);
    if (!d) return null;
    if (!Number.isFinite(angleDeg)) return null;
    const ref = poleRefDir(sc, d);
    if (!ref) return null;
    const dir = M.m3v(M.axisAngle(ref.u, (+angleDeg) * M.D2R), ref.dir);
    return M.add(ref.axisPt, M.scl(dir, ref.L * 0.6));
  }
  /* cực mặc định từ tư thế p (hình học tức thời, cùng POSE.poleOf) */
  function defaultPolePos(sc, key, p) {
    const d = descOf(sc, key);
    if (!d) return null;
    p = p || POSE.fromRest(sc);
    if (hasIKFK2()) { try { const v = IKFK2.defaultPole(sc, p, key); if (v) return v; } catch (e) { /* rơi xuống POSE.poleOf */ } }
    return POSE.poleOf(POSE.world(p), d, sc);
  }
  /* cực hiện hành: đã lưu → cực IKFK3/IKFK2 → mặc định */
  function poleOrDefault(sc, key, p) {
    const saved = getPole(sc, key);
    if (saved) return { pole: saved, how: 'đã lưu' };
    const d = defaultPolePos(sc, key, p);
    return d ? { pole: d, how: 'mặc định (tính từ tư thế hiện tại)' } : { pole: null, how: 'chuỗi này không có cực mặc định' };
  }

  /* ---------------- đặt / lấy / đặt lại cực (đồng bộ legacy) ---------------- */
  function syncPoleToLegacy(sc, key, pole) {
    try { if (hasIKFK2()) IKFK2.st(sc).poles[key] = pole.slice(); } catch (e) { /* đồng bộ là phụ */ }
    try { if (hasIKFK3()) IKFK3.setPole(sc, key, pole); } catch (e) { /* đồng bộ là phụ */ }
    try { if (hasIKFK2()) { const live = IKFK2.liveList(sc).find(c => c.key === key); if (live) live.pole = pole.slice(); } } catch (e) { /* đồng bộ là phụ */ }
  }
  function setPole(sc, key, pole) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key].concat(missingFor(sc, key)) };
    if (!pole || pole.length !== 3 || pole.some(v => !Number.isFinite(v))) return { ok: false, missing: ['cực phải là [x, y, z] số'] };
    const v = pole.map(x => +x.toFixed(4));
    st(sc).poles[key] = v.slice();
    syncPoleToLegacy(sc, key, v);
    return { ok: true, key, pole: v };
  }
  function getPole(sc, key) {
    const S = st(sc);
    if (S.poles[key]) return S.poles[key].slice();
    try { if (hasIKFK3()) { const v = IKFK3.getPole(sc, key); if (v) return v; } } catch (e) {}
    try { if (hasIKFK2() && IKFK2.st(sc).poles[key]) return IKFK2.st(sc).poles[key].slice(); } catch (e) {}
    return null;
  }
  /* đặt góc pole_angle: lưu góc + tính lại vị trí cực trong khung nghỉ */
  function setPoleAngle(sc, key, angleDeg, p) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key].concat(missingFor(sc, key)) };
    if (!Number.isFinite(angleDeg)) return { ok: false, missing: ['góc phải là số (độ)'] };
    const angle = ((+angleDeg % 360) + 360) % 360;
    const pole = poleAngleToPole(sc, key, angle);
    if (!pole) return { ok: false, missing: ['không tính được cực cho chuỗi ' + key + ' (chi suy biến lúc nghỉ?)'] };
    st(sc).poleAngles[key] = angle;
    const r = setPole(sc, key, pole);
    if (!r.ok) return r;
    return { ok: true, key, angle, pole: r.pole };
  }
  function getPoleAngle(sc, key) {
    const S = st(sc);
    if (S.poleAngles[key] != null) return S.poleAngles[key];
    if (S.calibrated[key]) return S.calibrated[key].angle;
    return null;
  }
  /* đặt lại cực về mặc định (xoá góc đang áp; bản hiệu chuẩn vẫn giữ để áp lại) */
  function resetPole(sc, key, p) {
    if (!descOf(sc, key)) return { ok: false, missing: ['không có chuỗi: ' + key].concat(missingFor(sc, key)) };
    const pole = defaultPolePos(sc, key, p);
    if (!pole) return { ok: false, missing: ['chuỗi ' + key + ' không có cực mặc định'] };
    delete st(sc).poleAngles[key];
    const r = setPole(sc, key, pole);
    if (!r.ok) return r;
    return { ok: true, key, pole: r.pole, how: 'mặc định' };
  }

  /* ---------------- giải IK 2-bone 1 chuỗi (dùng lại POSE.twoBone) ---------------- */
  function solveChain(sc, p, key, o = {}) {
    const d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key].concat(missingFor(sc, key)) };
    if (!isEnabled(sc, key) && !o.force) return { ok: true, key, applied: false, reason: 'IK chi này đang tắt (bật lại ở panel IK + Pole)' };
    const T = o.target || getTarget(sc, key) || POSE.posOf(POSE.world(p), d.joints[2]);
    const pole = o.pole || getPole(sc, key) || defaultPolePos(sc, key, p);
    const blend = o.blend != null ? M.clamp(o.blend, 0, 1) : getBlend(sc, key);
    const p0 = POSE.clone(p);
    const res = POSE.twoBone(p, d.joints[0], d.joints[1], d.joints[2], T, pole,
      { keepEnd: o.keepEnd !== false, twist: o.twist ?? 0, maxReach: o.maxReach ?? 0.99999 });
    if (blend < 1) for (const j of d.joints) p.r[j] = M.qslerp(p0.r[j], p.r[j], blend);
    const W = POSE.world(p);
    const angles = {};
    for (const j of d.joints) angles[sc.nodes[j].name] = POSE.localEuler(p, j).map(v => +v.toFixed(2));
    return { ok: true, key, applied: true, reached: res.reached, errMm: +(M.dist(POSE.posOf(W, d.joints[2]), T) * 1000).toFixed(2),
      midPos: POSE.posOf(W, d.joints[1]).map(v => +v.toFixed(4)),
      endPos: POSE.posOf(W, d.joints[2]).map(v => +v.toFixed(4)),
      target: T.map(v => +v.toFixed(4)), pole: pole ? pole.map(v => +v.toFixed(4)) : null,
      blend, joints: d.joints.slice(), jointAnglesDeg: angles };
  }

  /* ---------------- sai số pole hiện tại (mm + độ lệch góc khớp giữa) ---------------- */
  /* So khớp giữa FK hiện tại với khớp giữa IK giải từ nghỉ tới đúng đầu mút
     hiện tại, dùng cực đang lưu. Tư thế thẳng làm góc lệch vô nghĩa (khớp giữa
     nằm trên trục chi) thì angleDeg = null. */
  function poleError(sc, key, p) {
    const d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key].concat(missingFor(sc, key)) };
    p = p || POSE.fromRest(sc);
    const W = POSE.world(p);
    const A = POSE.posOf(W, d.joints[0]), trueMid = POSE.posOf(W, d.joints[1]), T = POSE.posOf(W, d.joints[2]);
    const pole = getPole(sc, key) || defaultPolePos(sc, key, p);
    if (!pole) return { ok: false, missing: ['chuỗi ' + key + ' không có cực để đo'] };
    const p2 = POSE.fromRest(sc);
    const res = POSE.twoBone(p2, d.joints[0], d.joints[1], d.joints[2], T, pole, { keepEnd: false });
    const solvedMid = POSE.posOf(POSE.world(p2), d.joints[1]);
    const u = M.norm(M.sub(T, A));
    const proj = v => M.sub(v, M.scl(u, M.dot(v, u)));
    const v1 = proj(M.sub(trueMid, A)), v2 = proj(M.sub(solvedMid, A));
    let angleDeg = null;
    if (M.len(v1) > 1e-6 && M.len(v2) > 1e-6)
      angleDeg = +(Math.acos(M.clamp(M.dot(M.norm(v1), M.norm(v2)), -1, 1)) * M.R2D).toFixed(2);
    return { ok: true, key, errorMm: +(M.dist(solvedMid, trueMid) * 1000).toFixed(2),
      angleDeg, endErrMm: +(res.err * 1000).toFixed(2),
      mid: trueMid.map(v => +v.toFixed(4)), solvedMid: solvedMid.map(v => +v.toFixed(4)),
      target: T.map(v => +v.toFixed(4)), pole: pole.map(v => +v.toFixed(4)) };
  }

  /* ---------------- tư thế mẫu cho hiệu chuẩn ---------------- */
  /* FK mẫu: xoay gốc chi (vung) + xoay khớp giữa (gập) quanh TRỤC BẢN LỀ của
     chi = pháp tuyến của mặt phẳng gập (trục gốc→đầu mút × hướng gập lúc
     nghỉ). KHÔNG dùng trục ngang cố định: tay chibi chỉ ngang nên trục ngang
     trùng với trục xương tay — xoay quanh nó chỉ xoắn tay, không gập khuỷu
     (đã đo: mọi mẫu tay đều dc = tầm với, h = 0, bảng hiệu chuẩn phẳng).
     Dấu gập: xoay −bend quanh bản lề đưa đầu mút về phía −hướng gập = hướng
     gập tự nhiên (gối: bàn chân về sau; khuỷu: bàn tay về trước). */
  function samplePoses(sc, key) {
    const d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key].concat(missingFor(sc, key)) };
    const ref = poleRefDir(sc, d);
    if (!ref) return { ok: false, missing: ['không tính được khung nghỉ cho chuỗi ' + key] };
    const isLeg = key.indexOf('leg') === 0;
    const bends = isLeg ? [0, 30, 60, 90] : [0, 30, 60, 90, 120];
    const swings = isLeg ? [-20, 0, 30] : [-30, 0, 45];
    const F = POSE.frontOf(sc), hinge = M.norm(M.cross(ref.u, ref.dir));
    const [root, mid] = d.joints;
    const samples = [];
    const mk = (label, swing, bend, side) => {
      const p = POSE.fromRest(sc);
      if (swing) POSE.rotateWorld(p, root, hinge, swing * M.D2R);
      if (side) POSE.rotateWorld(p, root, F, side * M.D2R);
      if (bend) POSE.rotateWorld(p, mid, hinge, -bend * M.D2R);
      samples.push({ label, pose: p, swing, bend, side });
    };
    for (const swing of swings) for (const bend of bends) mk(`vung ${swing}° + gập ${bend}°`, swing, bend, 0);
    for (const side of [20, -20]) mk(`dạng ${side}° + gập 60°`, 0, 60, side);
    return { ok: true, key, samples };
  }
  /* điểm 1 góc: sai số trung bình + lớn nhất trên mọi tư thế mẫu */
  function scoreAngle(sc, key, angleDeg, samples) {
    const d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key].concat(missingFor(sc, key)) };
    const list = samples || (samplePoses(sc, key).samples || []);
    if (!list.length) return { ok: false, missing: ['không tạo được tư thế mẫu cho chuỗi ' + key] };
    const pole = poleAngleToPole(sc, key, angleDeg);
    if (!pole) return { ok: false, missing: ['không tính được cực cho chuỗi ' + key] };
    let sum = 0, max = 0;
    for (const s of list) {
      const W = POSE.world(s.pose), T = POSE.posOf(W, d.joints[2]), trueMid = POSE.posOf(W, d.joints[1]);
      const p2 = POSE.fromRest(sc);
      POSE.twoBone(p2, d.joints[0], d.joints[1], d.joints[2], T, pole, { keepEnd: false });
      const solvedMid = POSE.posOf(POSE.world(p2), d.joints[1]);
      const e = M.dist(solvedMid, trueMid) * 1000;
      sum += e; if (e > max) max = e;
    }
    return { ok: true, key, angle: ((+angleDeg % 360) + 360) % 360, errorMm: +(sum / list.length).toFixed(2), maxMm: +max.toFixed(2) };
  }
  function calibrationAngles(step) {
    const s = M.clamp(Math.round(step || CALIBRATION_DEFAULTS.step) || 5, 1, 45);
    const out = [];
    for (let a = 0; a < 360; a += s) out.push(a);
    return out;
  }
  /* ---------------- hiệu chuẩn pole_angle (gap 7) ---------------- */
  function calibratePoleAngle(sc, key, o = {}) {
    const d = descOf(sc, key);
    if (!d) return { ok: false, missing: ['không có chuỗi: ' + key].concat(missingFor(sc, key)) };
    const step = M.clamp(Math.round(o.step || CALIBRATION_DEFAULTS.step) || 5, 1, 45);
    const sp = samplePoses(sc, key);
    if (!sp.ok) return sp;
    const table = [];
    for (const a of calibrationAngles(step)) {
      const r = scoreAngle(sc, key, a, sp.samples);
      if (!r.ok) return r;
      table.push({ angle: r.angle, errorMm: r.errorMm, maxMm: r.maxMm });
      if (o.onAngle) o.onAngle(r, table.length, angles.length);   // (kết quả góc, đã xong, tổng số)
    }
    let best = table[0];
    for (const r of table) if (r.errorMm < best.errorMm - 1e-9 || (Math.abs(r.errorMm - best.errorMm) <= 1e-9 && r.maxMm < best.maxMm)) best = r;
    const result = { ok: true, key, angle: best.angle, errorMm: best.errorMm, maxMm: best.maxMm,
      step, samples: sp.samples.length, table };
    st(sc).calibrated[key] = { ...result, at: Date.now() };
    st(sc).poleAngles[key] = best.angle;
    setPole(sc, key, poleAngleToPole(sc, key, best.angle));   // áp cực tốt nhất + đồng bộ legacy
    return result;
  }
  function getCalibrated(sc, key) { const c = st(sc).calibrated[key]; return c ? JSON.parse(JSON.stringify(c)) : null; }
  /* áp lại góc đã hiệu chuẩn trước đó (sau khi user đổi tay rồi muốn về) */
  function applyCalibrated(sc, key) {
    const c = st(sc).calibrated[key];
    if (!c) return { ok: false, missing: ['chuỗi ' + key + ' chưa hiệu chuẩn lần nào'] };
    return setPoleAngle(sc, key, c.angle);
  }

  /* ---------------- vẽ + kéo pole trên viewport (gap 8) ---------------- */
  function poleHandleInfo(sc, p, key) {
    const d = descOf(sc, key);
    if (!d) return null;
    const pole = getPole(sc, key) || defaultPolePos(sc, key, p);
    if (!pole) return null;
    const W = POSE.world(p);
    return { key, label: META[key].label, pole: pole.map(v => +v.toFixed(4)),
      root: POSE.posOf(W, d.joints[0]), mid: POSE.posOf(W, d.joints[1]), tip: POSE.posOf(W, d.joints[2]),
      color: META[key].color.slice(), enabled: isEnabled(sc, key), angle: getPoleAngle(sc, key) };
  }
  /* dữ liệu overlay theo đúng định dạng VIEW.overlay (lines/handles/big) */
  function overlayData(sc, p, keys) {
    const out = { lines: [], handles: [], big: [] };
    for (const key of keys || chainKeys(sc)) {
      const h = poleHandleInfo(sc, p, key);
      if (!h || !h.enabled) continue;
      const c = h.color;
      out.big.push([...h.pole, ...c, 1]);
      out.lines.push([[...h.mid, ...c, 0.7], [...h.pole, ...c, 0.7]]);
      const t = getTarget(sc, key);
      if (t) { out.handles.push([...t, 0.2, 0.9, 0.4, 1]); out.lines.push([[...h.tip, 0.2, 0.9, 0.4, 0.6], [...t, 0.2, 0.9, 0.4, 0.6]]); }
    }
    return out;
  }
  /* hit-test tay cầm cực: project = VIEW.projector() (v3 -> [x, y, w]) */
  function hitTestPole(sc, p, x, y, project, hitRpx, keys) {
    if (typeof project !== 'function') return null;
    const r = hitRpx || 16;
    let best = null, bd = r * r;
    for (const key of keys || chainKeys(sc)) {
      const h = poleHandleInfo(sc, p, key);
      if (!h || !h.enabled) continue;
      const q = project(h.pole);
      if (!q || q[2] <= 0) continue;
      const dd = (q[0] - x) * (q[0] - x) + (q[1] - y) * (q[1] - y);
      if (dd < bd) { bd = dd; best = { key, pole: h.pole.slice(), distPx: +Math.sqrt(dd).toFixed(1) }; }
    }
    return best;
  }
  /* tool kéo pole tương thích VIEW.setTool({down, move, up}).
     o = { getPose: () => pose hiện tại (clone), project, onPlane, hitR,
           hitRTouch, keys, onPoleChange(key, pole), onDone(key, pole, cancelled) }
     Tool CHỈ đổi vị trí cực trong state (không ghi clip); onDone để UI quyết
     có giải lại chuỗi vào frame (qua A.quickEdit) hay không. */
  function createPoleTool(sc, o = {}) {
    const drag = { cur: null };
    const tool = {
      down(x, y, e) {
        const p = typeof o.getPose === 'function' ? o.getPose() : null;
        if (!p) return false;
        const hitR = e && e.pointerType === 'touch' ? (o.hitRTouch ?? 30) : (o.hitR ?? 16);
        const hit = hitTestPole(sc, p, x, y, o.project, hitR, o.keys);
        if (!hit) return false;
        if (typeof o.onPlane !== 'function') return false;
        drag.cur = { key: hit.key, startPole: hit.pole.slice(), plane0: o.onPlane(x, y, hit.pole) };
        return true;
      },
      move(x, y, e) {
        const d = drag.cur;
        if (!d || typeof o.onPlane !== 'function') return;
        const P = o.onPlane(x, y, d.startPole);
        const np = M.add(d.startPole, M.sub(P, d.plane0));
        setPole(sc, d.key, np);
        if (typeof o.onPoleChange === 'function') { try { o.onPoleChange(d.key, np.slice()); } catch (err) { /* callback UI không được làm hỏng kéo */ } }
      },
      up(x, y, e, cancelled) {
        const d = drag.cur;
        drag.cur = null;
        if (!d) return;
        if (cancelled) {
          setPole(sc, d.key, d.startPole);
          if (typeof o.onDone === 'function') { try { o.onDone(d.key, d.startPole.slice(), true); } catch (err) {} }
        } else if (typeof o.onDone === 'function') {
          try { o.onDone(d.key, getPole(sc, d.key), false); } catch (err) {}
        }
      },
      get dragging() { return !!drag.cur; },
      cancel() { const d = drag.cur; drag.cur = null; if (d) setPole(sc, d.key, d.startPole); },
    };
    return tool;
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc, o = {}) {
    const checks = [];
    const row = (name, ok, value, detail = '') => checks.push({ name, ok: !!ok, value: String(value), detail });
    if (!sc || !sc.nodes) { row('Có rig để kiểm', false, 'sc null'); return { pass: 0, fail: 1, checks }; }
    const ds = describe(sc);
    row('Tìm đủ 4 chuỗi 2-bone (tay L/R, chân L/R)', ds.every(d => d.ok), ds.map(d => d.key + (d.ok ? ' ✓' : ' thiếu: ' + d.missing.join(', '))).join(' · '));
    const first = ds.find(d => d.ok);
    if (!first) return { pass: checks.filter(c => c.ok).length, fail: checks.filter(c => !c.ok).length, checks };
    try {
      // giải tới đích trong tầm: sai số đầu mút ≤ 1 mm (twoBone giải tích)
      const p = POSE.fromRest(sc), d = descOf(sc, first.key), W = POSE.world(p);
      const root = POSE.posOf(W, d.joints[0]), end = POSE.posOf(W, d.joints[2]);
      const dir = M.norm(M.sub(end, root));
      let L = 0; for (let i = 0; i < d.joints.length - 1; i++) L += M.dist(POSE.posOf(W, d.joints[i]), POSE.posOf(W, d.joints[i + 1]));
      const T = M.add(root, M.scl(dir, 0.8 * L));
      const r = solveChain(sc, p, first.key, { target: T, force: true });
      row('IK 2-bone ' + first.label + ': về đích ≤ 1 mm', r.ok && r.errMm <= 1, 'sai số ' + (r.ok ? r.errMm : '—') + ' mm · khớp giữa ' + (r.ok ? r.midPos.map(v => v.toFixed(3)).join(', ') : '—'));
      // cực xoay theo góc: 0° vs 90° cách nhau 0,6×L×√2, cùng cách trục chi 0,6×L
      const p0 = poleAngleToPole(sc, first.key, 0), p90 = poleAngleToPole(sc, first.key, 90);
      const ref = poleRefDir(sc, d);
      const okPole = p0 && p90 && ref &&
        Math.abs(M.dist(p0, p90) - ref.L * 0.6 * Math.SQRT2) < 1e-6 &&
        Math.abs(M.dist(p0, ref.axisPt) - ref.L * 0.6) < 1e-6 &&
        Math.abs(M.dist(p90, ref.axisPt) - ref.L * 0.6) < 1e-6;
      row('Cực theo góc: 0° vs 90° cách nhau 0,6×L×√2, cùng cách trục chi 0,6×L', okPole, 'cách nhau ' + (p0 && p90 ? (M.dist(p0, p90) * 1000).toFixed(0) : '—') + ' mm · 0,6×L×√2 = ' + (ref ? (ref.L * 0.6 * Math.SQRT2 * 1000).toFixed(0) : '—') + ' mm');
      // hiệu chuẩn chạy hết bảng, góc + sai số hữu hạn (bước 10° cho nhanh)
      const cal = calibratePoleAngle(sc, first.key, { step: 10 });
      row('Hiệu chuẩn ' + first.label + ' (bước 10°): đủ bảng + góc tốt nhất hữu hạn',
        cal.ok && cal.table.length === 36 && Number.isFinite(cal.angle) && Number.isFinite(cal.errorMm),
        'góc tốt nhất ' + (cal.ok ? cal.angle : '—') + '° · sai số TB ' + (cal.ok ? cal.errorMm : '—') + ' mm · tệ nhất ' + (cal.ok ? cal.maxMm : '—') + ' mm',
        cal.ok ? 'tốt nhất ' + cal.angle + '° · tệ nhất: ' + [...cal.table].sort((a, b) => b.errorMm - a.errorMm).slice(0, 3).map(t => t.angle + '°=' + t.errorMm + 'mm').join(', ') : (cal.missing || []).join('; '));
      // sai số pole hiện tại đo được (hữu hạn, không âm)
      const pe = poleError(sc, first.key, POSE.fromRest(sc));
      row('Sai số pole hiện tại đo được bằng số', pe.ok && Number.isFinite(pe.errorMm) && pe.errorMm >= 0, 'sai số ' + (pe.ok ? pe.errorMm : '—') + ' mm · lệch góc ' + (pe.ok && pe.angleDeg != null ? pe.angleDeg + '°' : '— (chi thẳng)'));
      // thiếu xương thì báo rõ, không crash
      const bad = solveChain(sc, POSE.fromRest(sc), 'armX', {});
      row('Chuỗi không có thì trả {ok:false, missing} (không crash)', bad.ok === false && Array.isArray(bad.missing) && bad.missing.length > 0, bad.missing.join('; '));
      // hit-test với projector giả: cực chiếu tới (100,100) thì bắt được ở (100,100)
      const pp = POSE.fromRest(sc);
      const hit = hitTestPole(sc, pp, 100, 100, () => [100, 100, 1], 16);
      row('Hit-test tay cầm cực (projector giả)', !!hit && CHAIN_KEYS.includes(hit.key), hit ? 'bắt được ' + hit.key + ' ở ' + hit.distPx + ' px' : 'không bắt được');
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', ok: false, value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    return { pass: checks.filter(c => c.ok).length, fail: checks.filter(c => !c.ok).length, checks };
  }

  const HOOK_SPEC = [
    '1) Vẽ pole: UI 89 đã vẽ qua S.hooks (VIEW.overlay.big/lines) từ IKPOLE.overlayData(sc, pose) — không cần sửa file khác để HIỆN cực.',
    '2) Kéo pole: CHƯA CÓ mode riêng trong 13_ui_rig.js — cần đội tích hợp thêm TOOLS.ikpole (dùng IKPOLE.createPoleTool) + nút mode "Kéo pole" vào #modes. Tạm thời UI 89 cài tool qua VIEW.setTool khi bật nút "Kéo pole trên viewport", thả chuột thì trả lại mode cũ bằng A.setMode(A.U.mode).',
    '3) IK sống lúc phát lại: CHƯA CÓ hook — cần đội tích hợp gọi IKPOLE.solveChain(sc, pose, key, {force:true}) trong vòng đánh giá pose theo frame (chỗ POSE.evalLayer được gọi), chỉ cho chuỗi IKPOLE.isEnabled(sc, key).',
    '4) Blend keyframe / ghim: chưa nối — dùng IKFK3 blendKeys/pins đã có; cực đồng bộ 2 chiều qua IKPOLE.setPole (ghi cả IKFK2.poles + IKFK3.poles).',
    '5) Nạp file: thêm <script src="src/88_ikpole.js"> và <script src="src/89_ui_ikpole.js"> vào bvh.html + index.html (hoặc chạy python3 build.py — glob src/[0-8][0-9]_*.js đã bao 88/89), sau 54_ikfk3.js/55_ui_ikfk3.js vì 88 dùng lại POSE/IKFK2/IKFK3.',
  ].join('\n');

  return { st, CHAINS: CHAIN_KEYS, META, NEED_ROLES, CALIBRATION_DEFAULTS,
    chains, chainKeys, descOf, missingFor, describe,
    setEnabled, isEnabled, setBlend, getBlend, setTarget, getTarget,
    poleRefDir, poleAngleToPole, defaultPolePos, poleOrDefault,
    setPole, getPole, setPoleAngle, getPoleAngle, resetPole, syncPoleToLegacy,
    solveChain, poleError,
    samplePoses, scoreAngle, calibrationAngles, calibratePoleAngle, getCalibrated, applyCalibrated,
    poleHandleInfo, overlayData, hitTestPole, createPoleTool,
    selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.IKPOLE = IKPOLE;
