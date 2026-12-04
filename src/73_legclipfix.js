"use strict";
/* ===================================================================================
   73_legclipfix.js — Đội U (vòng v8): đo trục chân theo frame trong clip + sửa tận gốc
   lỗi chân trong clip Walk (repo Bvh, KHÔNG đẩy GitHub).
   -----------------------------------------------------------------------------------
   NGUYÊN NHÂN GỐC (đo thật trên clip Walk của file assets/hoathuong2.glb, 39 frame @30fps):
   (a) CLIP SAI + TƯ THẾ NGHỈ CỦA FILE SAI — cùng 1 lỗi: BÀN CHÂN CHĨA NGOÀI.
       - Khớp: bàn chân yaw ±20,8° ở nghỉ, tới ±25,3° trong clip (chuẩn Mixamo: 0°;
         sinh lý khi đi bộ: chĩa ngoài ~5–10°). Mesh bàn chân: +8,9° (L) / −14,7° (R)
         ở nghỉ — lệch không đối xứng (R chĩa hơn L ~6°).
       - Bàn chân pitch −30° theo trục khớp là BÌNH THƯỜNG của rig Mixamo (mannequin
         chuẩn cũng −26°..−33°: khớp ngón nằm sát đế, cổ chân cao) — KHÔNG phải lỗi.
       - Chân "bay": cả 2 bàn chân rời đất 30–40 mm giữa chu kỳ (chỉ chạm đất ở
         frame 0/1 và 37/38) — đùi trước vung tới +34° trong khi hông chỉ hạ 26 mm
         (cần ~65 mm mới chạm đất). Gối KHÔNG biến dạng ngang: lệch gối mặt phẳng
         chính diện (quy ước đội F) chỉ 9,3–11,0 mm mọi frame (≤15 PASS); gối đẩy
         trước tới 79 mm là hình học gập gối (lệch/sin(góc gập) ≈ 137–143 mm không
         đổi theo frame) — không phải gối sụp ngang.
   (b) WEIGHT: LOẠI TRỪ — đỉnh cẳng/bàn chân chỉ ăn weight xương chân
       (LeftLeg 41% / LeftFoot 35% / LeftToeBase 14%), 0 đỉnh không weight, sumErr 0,
       không có xương thân/áo nào kéo chân.
   (c) TƯ THẾ NGHỈ CỦA FILE vẫn sai (bàn chân ±20,8°) — đội F chỉ sửa pipeline
       SKELAI, không sửa file GLB đang load live → patch cho điều phối viên trong
       INTEGRATION-U.md, KHÔNG tự sửa ở đây (sửa xoay nghỉ phải tính lại ibm).
   -----------------------------------------------------------------------------------
   SỬA TRONG FILE NÀY (chỉ track clip, giữ nguyên các khớp khác, có hoàn tác):
   1) Yaw bàn chân → ±8° (chĩa ngoài sinh lý) mỗi frame: xoay khớp Foot quanh Y thế giới.
   2) Cú vung đùi giới hạn ±20° (đi bộ chậm): xoay khớp UpLeg về gần thẳng đứng,
      đồng thời xoay ngược khớp Leg để GIỮ NGUYÊN hướng cẳng chân + bàn chân thế giới
      và GIỮ NGUYÊN góc gập gối → cổ chân hạ ~37 mm ở frame tệ nhất, bàn chân chạm đất.
   Không đụng: hông (tịnh tiến + xoay), cột sống, tay, đầu, weight, tư thế nghỉ, ibm.
   =================================================================================== */
const LEGCLIPFIX = (() => {
  const VERSION = '1.0.0';
  /* Ngưỡng sinh lý (ghi rõ căn cứ trong INTEGRATION-U.md):
     - bàn chân chĩa ngoài khi đi bộ: 5–10° (Perry, Gait Analysis) → đích 8°
     - đùi vung khi đi bộ chậm: gập hông ~20–30° lúc chạm gót, duỗi ~10–15° lúc rời
       ngón → giới hạn ±20° cho clip chibi bước ngắn này (đùi vung +34° là vung quá)
     - lệch gối mặt phẳng chính diện: ≤15 mm (hợp đồng đội F, SKELAI.measurePlacement) */
  const LIMITS = { footYawTargetDeg: 8, thighCapDeg: 20, kneeFrontalMaxMm: 15, kneeFrontalFailMm: 25, kneeFlexMaxDeg: 65 };

  const _vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const _dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const _len = a => Math.hypot(a[0], a[1], a[2]);
  const _ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, _dot(a, b) / ((_len(a) * _len(b)) || 1)))) * 180 / Math.PI;
  const _distSeg = (p, a, b) => { const ab = _vsub(b, a); const t = Math.max(0, Math.min(1, _dot(_vsub(p, a), ab) / (_dot(ab, ab) || 1)));
    const q = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t]; return _len(_vsub(p, q)); };
  const _roles = sc => SK.roles(sc);
  const _pos = (W, R, role) => R[role] != null ? M.m4pos(W[R[role]]) : null;

  /* Đo trục chân theo frame của 1 clip. Trả {clip, rest, frames[], summary}.
     - kneeDevFrontMm: lệch gối mặt phẳng chính diện x–y (quy ước đội F; KHÔNG dùng
       khoảng cách 3D vì gối gập là đã lệch khỏi đường hông–cổ chân theo hình học).
     - kneeDev3DMm: khoảng cách 3D (chỉ để tham khảo — tăng theo góc gập, xem INTEGRATION-U.md).
     - footYawDeg/footPitchDeg: hướng trục khớp cổ chân→ngón (khớp); pitch −30° là
       bình thường của rig Mixamo, chỉ yaw mới là chỉ số lỗi.
     - thighPitchDeg: góc đùi so với thẳng đứng, + = đưa về trước. */
  function measure(sc, anim) {
    const R = _roles(sc);
    const need = ['hips', 'upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L', 'upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'];
    const missing = need.filter(r => R[r] == null);
    const W0 = SK.worldRest(sc);
    const rest = {};
    for (const s of ['L', 'R']) {
      const hip = _pos(W0, R, 'upperleg_' + s), knee = _pos(W0, R, 'lowerleg_' + s), ank = _pos(W0, R, 'foot_' + s), toe = _pos(W0, R, 'toe_' + s);
      if (!hip || !knee || !ank || !toe) { rest[s] = null; continue; }
      const fd = _vsub(toe, ank);
      rest[s] = { kneeDevFrontMm: +_kneeFront(hip, knee, ank).toFixed(1), kneeDev3DMm: +(_distSeg(knee, hip, ank) * 1000).toFixed(1),
        kneeFlexDeg: +(180 - _ang(_vsub(hip, knee), _vsub(ank, knee))).toFixed(1),
        footYawDeg: +(Math.atan2(fd[0], fd[2]) * 180 / Math.PI).toFixed(1),
        footPitchDeg: +(Math.atan2(fd[1], Math.hypot(fd[0], fd[2])) * 180 / Math.PI).toFixed(1),
        ankleDxMm: +((ank[0] - knee[0]) * 1000).toFixed(1), ankleYmm: +(ank[1] * 1000).toFixed(1), toeYmm: +(toe[1] * 1000).toFixed(1) };
    }
    const frames = [];
    for (let k = 0; k < anim.n; k++) {
      const W = SK.worldAt(sc, anim, k);
      const f = { k, t: +(k / anim.fps).toFixed(3), legs: {} };
      for (const s of ['L', 'R']) {
        const hip = _pos(W, R, 'upperleg_' + s), knee = _pos(W, R, 'lowerleg_' + s), ank = _pos(W, R, 'foot_' + s), toe = _pos(W, R, 'toe_' + s);
        if (!hip || !knee || !ank || !toe) { f.legs[s] = null; continue; }
        const fd = _vsub(toe, ank), td = _vsub(knee, hip);
        f.legs[s] = { kneeDevFrontMm: +_kneeFront(hip, knee, ank).toFixed(1), kneeDev3DMm: +(_distSeg(knee, hip, ank) * 1000).toFixed(1),
          kneeFlexDeg: +(180 - _ang(_vsub(hip, knee), _vsub(ank, knee))).toFixed(1),
          footYawDeg: +(Math.atan2(fd[0], fd[2]) * 180 / Math.PI).toFixed(1),
          footPitchDeg: +(Math.atan2(fd[1], Math.hypot(fd[0], fd[2])) * 180 / Math.PI).toFixed(1),
          ankleDxMm: +((ank[0] - knee[0]) * 1000).toFixed(1),
          ankleYmm: +(ank[1] * 1000).toFixed(1), toeYmm: +(toe[1] * 1000).toFixed(1),
          thighPitchDeg: +(Math.atan2(td[2], -td[1]) * 180 / Math.PI).toFixed(1),
          shinPitchDeg: +(Math.atan2(_vsub(ank, knee)[2], -_vsub(ank, knee)[1]) * 180 / Math.PI).toFixed(1) };
      }
      frames.push(f);
    }
    let worstFront = { v: 0, k: 0, side: '' }, worstYaw = { v: 0, k: 0, side: '' }, worstThigh = { v: 0, k: 0, side: '' }, maxFlex = { v: 0, k: 0, side: '' };
    const contact = {}, lift = {};
    for (const s of ['L', 'R']) {
      let lo = null, hi = null;
      for (const f of frames) { const g = f.legs[s]; if (!g) continue;
        if (g.kneeDevFrontMm > worstFront.v) worstFront = { v: g.kneeDevFrontMm, k: f.k, side: s };
        if (Math.abs(g.footYawDeg) > Math.abs(worstYaw.v)) worstYaw = { v: g.footYawDeg, k: f.k, side: s };
        if (Math.abs(g.thighPitchDeg) > Math.abs(worstThigh.v)) worstThigh = { v: g.thighPitchDeg, k: f.k, side: s };
        if (g.kneeFlexDeg > maxFlex.v) maxFlex = { v: g.kneeFlexDeg, k: f.k, side: s };
        if (!lo || g.ankleYmm < frames[lo].legs[s].ankleYmm) lo = f.k;
        if (!hi || g.ankleYmm > frames[hi].legs[s].ankleYmm) hi = f.k; }
      contact[s] = lo; lift[s] = hi;
    }
    return { clip: { name: anim.name, n: anim.n, fps: anim.fps }, missingRoles: missing, rest,
      frames, summary: { worstFront, worstYaw, worstThigh, maxFlex, contact, lift } };
  }
  function _kneeFront(hip, knee, ank) { // lệch gối mặt phẳng chính diện x–y (mm), quy ước đội F
    const dx = ank[0] - hip[0], dy = ank[1] - hip[1], L2 = dx * dx + dy * dy;
    const t = L2 > 0 ? ((knee[0] - hip[0]) * dx + (knee[1] - hip[1]) * dy) / L2 : 0;
    return Math.hypot(knee[0] - (hip[0] + t * dx), knee[1] - (hip[1] + t * dy)) * 1000;
  }

  /* Hoàn tác: snapshot track gốc của các khớp chân. */
  let _last = null;
  function _legJoints(sc) { const R = _roles(sc); return ['upperleg_L', 'lowerleg_L', 'foot_L', 'upperleg_R', 'lowerleg_R', 'foot_R'].map(r => R[r]).filter(j => j != null); }

  /* Sửa clip tại chỗ (track), trả báo cáo trước/sau. Không sửa hông/tay/thân/weight/nghỉ. */
  function fix(sc, anim, opts = {}) {
    const o = { footYawTargetDeg: opts.footYawTargetDeg ?? LIMITS.footYawTargetDeg, thighCapDeg: opts.thighCapDeg ?? LIMITS.thighCapDeg,
      fixYaw: opts.fixYaw !== false, fixThigh: opts.fixThigh !== false };
    const R = _roles(sc);
    const before = measure(sc, anim);
    const joints = _legJoints(sc);
    _last = { anim, snap: POSE.snapshot(anim, joints), joints };
    let yawFrames = 0, thighFrames = 0;
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      const touched = [];
      for (const s of ['L', 'R']) {
        const up = R['upperleg_' + s], lo = R['lowerleg_' + s], ft = R['foot_' + s], toe = R['toe_' + s];
        if (up == null || lo == null || ft == null || toe == null) continue;
        // (2) giới hạn vung đùi trước — giữ nguyên hướng cẳng chân + bàn chân thế giới
        if (o.fixThigh) {
          let W = POSE.world(p);
          const hip = M.m4pos(W[up]), knee = M.m4pos(W[lo]);
          const d = _vsub(knee, hip), sag = Math.hypot(d[1], d[2]);
          const phi = Math.atan2(d[2], -d[1]) * 180 / Math.PI;
          if (Math.abs(phi) > o.thighCapDeg && sag > 1e-9) {
            const cap = Math.sign(phi) * o.thighCapDeg, s = sag;
            const tp = [d[0], -Math.cos(cap * M.D2R) * s, Math.sin(cap * M.D2R) * s];
            const qcorr = M.qbetween(M.norm(d), M.norm(tp));
            const RwUpOld = M.m4rot3(W[up]), RwLoOld = M.m4rot3(W[lo]);
            POSE.setWorldRot(p, up, M.m3mul(M.q2m3(qcorr), RwUpOld));
            POSE.setWorldRot(p, lo, RwLoOld); // cẳng chân giữ nguyên hướng thế giới → gập gối giữ nguyên
            touched.push(up, lo); thighFrames++;
          }
        }
        // (1) yaw bàn chân → ±đích (chĩa ngoài sinh lý), xoay quanh Y thế giới tại cổ chân
        if (o.fixYaw) {
          const W = POSE.world(p);
          const ank = M.m4pos(W[ft]), tp = M.m4pos(W[toe]);
          const fd = _vsub(tp, ank);
          const yaw = Math.atan2(fd[0], fd[2]) * 180 / Math.PI;
          const target = (s === 'L' ? 1 : -1) * o.footYawTargetDeg;
          const dYaw = target - yaw;
          if (Math.abs(dYaw) > 0.05) { POSE.rotateWorld(p, ft, [0, 1, 0], dYaw * M.D2R); touched.push(ft); yawFrames++; }
        }
      }
      if (touched.length) POSE.writeFrame(anim, k, p, [...new Set(touched)]);
    }
    const after = measure(sc, anim);
    return { ok: true, clip: before.clip, opts: o, framesTouched: { yaw: yawFrames, thigh: thighFrames },
      before: before.summary, after: after.summary,
      beforeRest: before.rest, afterRest: after.rest,
      changed: { worstYaw: [before.summary.worstYaw.v, after.summary.worstYaw.v],
        worstThigh: [before.summary.worstThigh.v, after.summary.worstThigh.v],
        worstFront: [before.summary.worstFront.v, after.summary.worstFront.v],
        maxFlex: [before.summary.maxFlex.v, after.summary.maxFlex.v] } };
  }
  function restore() {
    if (!_last) return { ok: false, error: 'chưa có snapshot (chưa chạy fix)' };
    POSE.restore(_last.anim, _last.snap); const n = _last.joints.length; _last = null;
    return { ok: true, restoredJoints: n };
  }
  function hasSnapshot() { return !!_last; }

  /* ---------------- tự kiểm (chạy được cả node vm lẫn trình duyệt) ---------------- */
  function selfCheck() {
    const checks = [];
    const t = (id, name, ok, value, detail = '') => checks.push({ id, name, st: ok ? 'PASS' : 'FAIL', value: String(value), detail });
    const savedLast = _last; // selfCheck dùng fix/restore nội bộ — không được nuốt snapshot hoàn tác đang chờ của user
    try {
      // Fixture: rig mannequin + clip đi bộ xấu tự tạo (bàn chân chĩa ±22°, đùi vung +34°)
      const sc = RIG.build(RIG.defaults('normal'), 'mixamo', true);
      const R = SK.roles(sc);
      const fps = 30, n = 39;
      const anim = POSE.restAnim(sc, n, fps, 'Walk_bad');
      for (let k = 0; k < n; k++) {
        const ph = (k / (n - 1)) * Math.PI * 2;
        const p = POSE.fromRest(sc);
        for (const s of ['L', 'R']) {
          const sg = s === 'L' ? 1 : -1;
          const sw = Math.sin(ph + (s === 'L' ? 0 : Math.PI)); // 2 chân ngược pha
          POSE.rotateWorld(p, R['upperleg_' + s], [1, 0, 0], -34 * Math.max(0, sw) * M.D2R); // đùi vung về trước (+34°)
          POSE.rotateWorld(p, R['lowerleg_' + s], [1, 0, 0], 35 * Math.max(0, Math.sin(ph + (s === 'L' ? 0 : Math.PI) + 1.2)) * M.D2R);
          POSE.rotateWorld(p, R['foot_' + s], [0, 1, 0], sg * 22 * M.D2R);
        }
        POSE.writeFrame(anim, k, p);
      }
      const m0 = measure(sc, anim);
      t('measure', 'đo được 39 frame, đủ vai trò chân', m0.frames.length === 39 && !m0.missingRoles.length, m0.frames.length + ' frame', m0.missingRoles.join(','));
      t('measure-bad', 'fixture xấu đo ra yaw ~22° + đùi vung >20°', Math.abs(m0.summary.worstYaw.v) > 18 && Math.abs(m0.summary.worstThigh.v) > 20,
        `yaw ${m0.summary.worstYaw.v.toFixed(1)}° / đùi ${m0.summary.worstThigh.v.toFixed(1)}°`, '');
      // chụp track 1 khớp không thuộc chân để kiểm "giữ nguyên khớp khác"
      const headTr = anim.tracks.get(R.head);
      const headBefore = headTr ? Array.from(headTr.r) : null;
      const flexBefore = m0.summary.maxFlex.v;
      const rep = fix(sc, anim, {});
      t('fix-yaw', 'yaw bàn chân về ±8° (±1,5°)', Math.abs(Math.abs(rep.after.worstYaw.v) - 8) <= 1.5, `trước ${rep.before.worstYaw.v.toFixed(1)}° → sau ${rep.after.worstYaw.v.toFixed(1)}°`, '');
      t('fix-thigh', 'vung đùi ≤20,5° mọi frame', Math.abs(rep.after.worstThigh.v) <= 20.5, `trước ${rep.before.worstThigh.v.toFixed(1)}° → sau ${rep.after.worstThigh.v.toFixed(1)}°`, '');
      t('fix-knee', 'góc gập gối giữ nguyên (±0,5°)', Math.abs(rep.after.maxFlex.v - flexBefore) <= 0.5, `trước ${flexBefore.toFixed(1)}° → sau ${rep.after.maxFlex.v.toFixed(1)}°`, '');
      t('fix-front', 'lệch gối chính diện không tăng quá 1 mm', rep.after.worstFront.v <= rep.before.worstFront.v + 1, `${rep.before.worstFront.v.toFixed(1)} → ${rep.after.worstFront.v.toFixed(1)} mm`, '');
      const headAfter = anim.tracks.get(R.head);
      t('fix-other', 'khớp ngoài chân (đầu) không đổi', JSON.stringify(headBefore) === JSON.stringify(headAfter ? Array.from(headAfter.r) : null), 'track Head giữ nguyên', '');
      const snapOk = hasSnapshot();
      const r = restore();
      const m1 = measure(sc, anim);
      t('restore', 'hoàn tác trả đúng track gốc', snapOk && r.ok && Math.abs(m1.summary.worstYaw.v - m0.summary.worstYaw.v) < 0.01 && Math.abs(m1.summary.worstThigh.v - m0.summary.worstThigh.v) < 0.01,
        `yaw sau hoàn tác ${m1.summary.worstYaw.v.toFixed(1)}° (gốc ${m0.summary.worstYaw.v.toFixed(1)}°)`, '');
      t('restore-empty', 'hoàn tác lần 2 báo chưa có snapshot', !restore().ok, 'restore() lần 2 → ok:false', '');
    } catch (e) {
      t('exception', 'selfCheck chạy trọn vẹn', false, e.message, (e.stack || '').split('\n').slice(1, 2).join(' '));
    } finally { _last = savedLast; }
    const pass = checks.filter(c => c.st === 'PASS').length;
    return { pass, fail: checks.length - pass, total: checks.length, checks };
  }

  const api = { VERSION, LIMITS, measure, fix, restore, hasSnapshot, selfCheck };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.LEGCLIPFIX = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LEGCLIPFIX;
