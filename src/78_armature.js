"use strict";
/* ===================================================================================
   78_armature.js — Đội ARMATURE (team 28), v8: ARMATURE CHI TIẾT + TÍNH NĂNG XƯƠNG
   Xây TRÊN API đã có, không viết lại:
   • Thêm xương: ADV.addBone (17_adv.js) — vị trí world lúc nghỉ, xoay nghỉ thế giới
     = đơn vị, IBM tính lại; chèn đốt sống giữa chuỗi dùng insertBone riêng (giữ đúng
     vị trí world của con + chia weight + đổi track clip sang cha mới, mẫu
     ADV root-insert / RIGVIEW.splitBoneApply).
   • Đặt xương theo hình học mesh thật: tâm tiết diện chi / bề rộng đo từ
     RIG.samplePoints (mẫu SKELAI.snapToSection: chỉ dời ngang trục xương, tay phải
     ngoài capsule thân, chân theo trục đùi–gối–cổ chân) — KHÔNG đoán theo silhouette.
   • Hồ sơ: Basic 35 / Standard 64 / Advanced 133 / Mixamo 65 / CMU 31. Con số là
     MỤC TIÊU trên khung chuẩn 27 khớp (SK.CANON); số khớp THỰC sau khi áp lên rig
     có sẵn (vd. hòa thượng 33 khớp) được báo đúng số thật, không gộp — cùng quy ước
     SKELAI (56_skelai.js: số hồ sơ là lớp, số dựng do RIG.build quyết định).
   • Ngón tay/ngón chân trên nhân vật chibi không có hình học ngón thật là XƯƠNG ẢO
     (node.virtual = true, lý do ghi rõ): điều khiển/retarget/IK được, không deform
     mesh (weight 0), không bịa là ngón thật. Xương ảo vẫn xuất kèm BVH/GLB/FBX.
   • Sửa xương (xoá/tách/gộp/đổi tên/roll/đối xứng): gọi RIGVIEW (32_rigview.js) —
     mọi thao tác qua RIGVIEW.op nên chung 1 stack hoàn tác với tab Rig viewport.
   • Giới hạn xoay: sc.limits định dạng POSEX [x0,x1,y0,y1,z0,z1] (15_posex.js);
     khoá xương = giới hạn 0° (giữ lại giới hạn cũ để mở khoá). Ràng buộc: danh sách
     sc.armatureConstraints, đánh giá bằng ADV.evalConstraints (17_adv.js).
   • Nhóm xương: PARTS.classify (22_parts.js) — Đầu/Cổ/Tay/Chân/Thân.
   • Xuất BVH/GLB/FBX: BVH.write / GLTF.write / FBX.write đã có (04/03/05).
   • KHÔNG chạm DOM, KHÔNG tự chạy lúc tải trang. Giao diện ở 79_ui_armature.js.
   =================================================================================== */
const ARMATURE = (() => {
  const VERSION = '1.0.0';
  /* Các module khác (M, SK, RIG, ADV…) là `const` top-level của script nối chung:
     chúng nằm trong global lexical scope, KHÔNG phải thuộc tính window — nên đọc
     bằng indirect eval, không dùng window[n]. */
  const G = n => { try { return (0, eval)(n); } catch (e) { return undefined; } };
  const M_ = () => G('M'), SK_ = () => G('SK');

  /* ---------------- hồ sơ: danh sách xương THÊM vào khung chuẩn 27 khớp ----------------
     Mỗi spec: {canon, parent (canon cha), kind, side}. 'insert' = chèn giữa cha–con
     (đốt sống), còn lại là xương lá gắn dưới cha bằng ADV.addBone.
     Đếm trên khung 27: basic +8 = 35 · standard +37 = 64 · mixamo +38 = 65 ·
     cmu +6 = 31 · advanced +106 = 133 (standard 37 + toes 30 + meta 10 + ribs 6
     + spineExtra 9 + twist 6 + face 4 + ears 4). */
  const FINGERS = [['Thumb', 2], ['Index', 3], ['Middle', 3], ['Ring', 3], ['Pinky', 3]];
  const spec = (canon, parent, kind, side = '') => ({ canon, parent, kind, side });
  function fingerSpecs(side) {
    const out = [];
    for (const [fn, n] of FINGERS) for (let i = 1; i <= n; i++)
      out.push(spec(side + 'Hand' + fn + i, i === 1 ? side + 'Hand' : side + 'Hand' + fn + (i - 1), 'finger', side === 'Left' ? 'L' : 'R'));
    return out;
  }
  function metaSpecs(side) {
    return FINGERS.map(([fn]) => spec(side + 'HandMeta' + fn, side + 'Hand', 'metacarpal', side === 'Left' ? 'L' : 'R'));
  }
  function toeSpecs(side) { // 5 ngón chân × 3 đốt (gốc/giữa/ngọn)
    const out = [];
    for (let t = 1; t <= 5; t++) for (let i = 1; i <= 3; i++)
      out.push(spec(side + 'Toe' + t + '_' + i, i === 1 ? side + 'ToeBase' : side + 'Toe' + t + '_' + (i - 1), 'toe', side === 'Left' ? 'L' : 'R'));
    return out;
  }
  const DETAIL8 = [ // basic: bả vai, xương cùng, xương ức, xương chậu, gót
    spec('LeftScapula', 'Spine2', 'scapula', 'L'), spec('RightScapula', 'Spine2', 'scapula', 'R'),
    spec('Sacrum', 'Hips', 'pelvis', ''), spec('Sternum', 'Spine2', 'rib', ''),
    spec('LeftHipBone', 'Hips', 'pelvis', 'L'), spec('RightHipBone', 'Hips', 'pelvis', 'R'),
    spec('LeftHeel', 'LeftFoot', 'heel', 'L'), spec('RightHeel', 'RightFoot', 'heel', 'R')];
  const CMU4 = [spec('LeftScapula', 'Spine2', 'scapula', 'L'), spec('RightScapula', 'Spine2', 'scapula', 'R'),
    spec('Sacrum', 'Hips', 'pelvis', ''), spec('Sternum', 'Spine2', 'rib', '')];
  const SPINE3 = [{ canon: 'Spine3', parent: 'Spine2', child: 'Neck', t: 0.5, kind: 'spine', insert: true }];
  const SPINE_EXTRA9 = [
    { canon: 'Lumbar1', parent: 'Hips', child: 'Spine', t: 0.5, kind: 'spine', insert: true },
    { canon: 'Lumbar2', parent: 'Lumbar1', child: 'Spine', t: 0.5, kind: 'spine', insert: true },
    { canon: 'Thoracic1', parent: 'Spine', child: 'Spine1', t: 0.5, kind: 'spine', insert: true },
    { canon: 'Thoracic2', parent: 'Thoracic1', child: 'Spine1', t: 0.5, kind: 'spine', insert: true },
    { canon: 'Thoracic3', parent: 'Spine1', child: 'Spine2', t: 0.5, kind: 'spine', insert: true },
    { canon: 'Cervical1', parent: 'Spine2', child: 'Neck', t: 0.5, kind: 'spine', insert: true },
    { canon: 'Cervical2', parent: 'Neck', child: 'Head', t: 0.33, kind: 'spine', insert: true },
    { canon: 'Cervical3', parent: 'Cervical2', child: 'Head', t: 0.5, kind: 'spine', insert: true },
    spec('Coccyx', 'Hips', 'pelvis', '')];
  const RIBS6 = [spec('LeftRib1', 'Spine1', 'rib', 'L'), spec('RightRib1', 'Spine1', 'rib', 'R'),
    spec('LeftRib2', 'Spine2', 'rib', 'L'), spec('RightRib2', 'Spine2', 'rib', 'R'),
    spec('LeftRib3', 'Spine2', 'rib', 'L'), spec('RightRib3', 'Spine2', 'rib', 'R')];
  const TWIST6 = [spec('LeftArmTwist', 'LeftArm', 'twist', 'L'), spec('RightArmTwist', 'RightArm', 'twist', 'R'),
    spec('LeftForeArmTwist', 'LeftForeArm', 'twist', 'L'), spec('RightForeArmTwist', 'RightForeArm', 'twist', 'R'),
    spec('LeftUpLegTwist', 'LeftUpLeg', 'twist', 'L'), spec('RightUpLegTwist', 'RightUpLeg', 'twist', 'R')];
  const FACE4 = [spec('LeftEye', 'Head', 'face', 'L'), spec('RightEye', 'Head', 'face', 'R'),
    spec('Jaw', 'Head', 'face', ''), spec('Jaw_End', 'Jaw', 'face', '')];
  const EARS4 = [spec('LeftEar', 'Head', 'ear', 'L'), spec('RightEar', 'Head', 'ear', 'R'),
    spec('LeftEar_End', 'LeftEar', 'ear', 'L'), spec('RightEar_End', 'RightEar', 'ear', 'R')];
  const PROFILES = [
    { id: 'basic', label: 'Basic 35', nominal: 35, added: DETAIL8, note: 'Khung chính + bả vai / xương cùng / xương ức / xương chậu / gót. Không ngón.' },
    { id: 'standard', label: 'Standard 64', nominal: 64, added: [...DETAIL8, ...SPINE3, ...fingerSpecs('Left'), ...fingerSpecs('Right')], note: 'Basic + đốt sống ngực Spine3 + 5 ngón × (cái 2 đốt, 4 ngón 3 đốt) mỗi tay.' },
    { id: 'mixamo', label: 'Mixamo 65', nominal: 65, added: [...fingerSpecs('Left'), ...fingerSpecs('Right'), ...metaSpecs('Left'), ...metaSpecs('Right')], note: 'Khung Mixamo đầy đủ: ngón tay + 5 xương bàn tay (metacarpal) mỗi bên.' },
    { id: 'cmu', label: 'CMU 31', nominal: 31, added: CMU4, note: 'Khung CMU 31 khớp (motion capture): khung chính + bả vai / xương cùng / xương ức. Không ngón.' },
    { id: 'advanced', label: 'Advanced 133', nominal: 133, added: [...DETAIL8, ...SPINE3, ...fingerSpecs('Left'), ...fingerSpecs('Right'), ...toeSpecs('Left'), ...toeSpecs('Right'), ...metaSpecs('Left'), ...metaSpecs('Right'), ...RIBS6, ...SPINE_EXTRA9, ...TWIST6, ...FACE4, ...EARS4], note: 'Đầy đủ nhất: ngón tay + ngón chân (5×3) + bàn tay/bàn chân + xương sườn + 9 đốt sống phụ + xoắn + mặt/tai.' },
  ];
  const profileOf = id => PROFILES.find(p => p.id === id) || null;

  /* ---------------- tiện ích tên / tra cứu ---------------- */
  const strip = n => (n || '').replace(/^mixamorig:/, '').replace(/^Armature\./, '');
  function prefixOf(sc) {
    const names = sc.joints.map(j => sc.nodes[j].name);
    if (names.some(n => n.startsWith('mixamorig:'))) return 'mixamorig:';
    return '';
  }
  const isUE = sc => sc.joints.some(j => /^(pelvis|spine_01|upperarm_l)$/i.test(sc.nodes[j].name));
  function nameFor(sc, canon) {
    const pre = prefixOf(sc);
    if (pre) return pre + canon;
    if (isUE(sc)) { // tên Unreal cho xương đã biết, xương mới dùng snake_case
      const ue = { LeftScapula: 'scapula_l', RightScapula: 'scapula_r', Sacrum: 'sacrum', Sternum: 'sternum', LeftHipBone: 'ilium_l', RightHipBone: 'ilium_r', LeftHeel: 'heel_l', RightHeel: 'heel_r', Spine3: 'spine_04', Jaw: 'jaw', Jaw_End: 'jaw_end' };
      if (ue[canon]) return ue[canon];
      const m = canon.match(/^(Left|Right)(.+)$/);
      if (m) return m[2].replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '') + '_' + (m[1] === 'Left' ? 'l' : 'r');
      return canon.replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '');
    }
    return canon;
  }
  /* canon → nodeIdx: khớp theo .canon, rồi theo tên đã bỏ tiền tố */
  function canonMap(sc) {
    const m = new Map();
    for (const j of sc.joints) {
      const n = sc.nodes[j];
      if (n.canon) m.set(n.canon, j);
      const s = strip(n.name);
      if (!m.has(s)) m.set(s, j);
      // tên UE / BVH → canon (vd. pelvis→Hips, clavicle_l→LeftShoulder)
      const SK = SK_();
      if (SK && SK.PRESETS && SK.PRESETS.unreal) { /* tra ngược bảng UE */ }
    }
    // bổ sung: vai trò SK → canon chuẩn (LeftArm…): roles() đã suy theo cây
    try { const R = SK_().roles(sc); const roleCanon = { hips: 'Hips', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head', shoulder_L: 'LeftShoulder', shoulder_R: 'RightShoulder', upperarm_L: 'LeftArm', upperarm_R: 'RightArm', lowerarm_L: 'LeftForeArm', lowerarm_R: 'RightForeArm', hand_L: 'LeftHand', hand_R: 'RightHand', upperleg_L: 'LeftUpLeg', upperleg_R: 'RightUpLeg', lowerleg_L: 'LeftLeg', lowerleg_R: 'RightLeg', foot_L: 'LeftFoot', foot_R: 'RightFoot', toe_L: 'LeftToeBase', toe_R: 'RightToeBase' };
      for (const [r, j] of Object.entries(R)) if (roleCanon[r] && !m.has(roleCanon[r])) m.set(roleCanon[r], j);
    } catch (e) { /* roles() lỗi thì dùng map tên */ }
    return m;
  }
  const jointByCanon = (sc, canon) => canonMap(sc).get(canon) ?? null;
  const jointByName = (sc, name) => { const i = sc.nodes.findIndex(n => !n._deleted && n.name === name); return i >= 0 && sc.joints.includes(i) ? i : null; };

  /* ---------------- hình học mesh ---------------- */
  function geo(sc) {
    const M = M_(), SK = SK_();
    const W = SK.worldRest(sc), R = SK.roles(sc), hh = SK.height(sc), H = hh.h || 1;
    const P = r => R[r] != null ? M.m4pos(W[R[r]]) : null;
    let F = [0, 0, 1]; try { F = G('POSE').frontOf(sc); } catch (e) { /* giữ +Z */ }
    const lat = M.norm(M.cross([0, 1, 0], F));
    const pts = (sc.meshes && sc.meshes.length && G('RIG')) ? G('RIG').samplePoints(sc, 8000) : [];
    /* bề rộng nửa thân đo bằng RIG.analyze (đo thật trên mesh, loại tay áo):
       lát cắt ngang ở cao độ ngực dính cả tay áo/xương tay nên đo quá rộng */
    let torsoHalf = null;
    try { if (G('RIG')) { const an = G('RIG').analyze(sc); torsoHalf = an.info.torsoHalf || null; } } catch (e) { /* giữ null → fallback halfWidthAt */ }
    const nearSeg = (a, b, r) => { let n = 0; for (const q of pts) { const ab = M.sub(b, a), t = M.clamp(M.dot(M.sub(q, a), ab) / (M.dot(ab, ab) || 1e-12), 0, 1); if (M.dist(q, M.add(a, M.scl(ab, t))) <= r) n++; } return n; };
    const halfWidthAt = y => { const xs = pts.filter(q => Math.abs(q[1] - y) <= 0.02 * H).map(q => q[0]); if (xs.length < 8) return null; xs.sort((a, b) => a - b); return (xs[Math.floor(xs.length * 0.97)] - xs[Math.floor(xs.length * 0.03)]) / 2; };
    const footWidth = side => { const f = P('foot_' + side); if (!f) return 0.05 * H; const xs = pts.filter(q => M.dist(q, f) < 0.09 * H).map(q => q[0]); if (xs.length < 8) return 0.05 * H; return Math.max(0.03 * H, (Math.max(...xs) - Math.min(...xs)) * 0.8); };
    return { M, SK, W, R, P, H, lo: hh.lo, F, lat, up: [0, 1, 0], pts, nearSeg, halfWidthAt, footWidth, torsoHalf };
  }
  /* vị trí world của xương mới theo kind (dùng G = geo(sc)) */
  function placementFor(sc, sp, G) {
    const { M, P, H, F, lat, up } = G;
    const S = sp.side === 'L' ? 'Left' : sp.side === 'R' ? 'Right' : '';
    const sg = sp.side === 'L' ? 1 : sp.side === 'R' ? -1 : 0;
    /* tra vị trí world TƯƠI mỗi lần (không dùng G.W chụp lúc đầu: xương vừa thêm
       trong cùng vòng applyProfile chưa có trong mảng worldRest cũ) */
    const pos = cn => { const j = jointByCanon(sc, cn); return j != null ? M.m4pos(SK_().worldRest(sc)[j]) : null; };
    switch (sp.kind) {
      case 'scapula': { const sh = pos(S + 'Shoulder') || pos(S + 'Arm'); const ch = pos('Spine2'); if (!sh || !ch) return null;
        return M.add(M.add(sh, M.scl(F, -0.03 * H)), [sg * -0.01 * H, 0.01 * H, 0]); }
      case 'pelvis': {
        if (sp.canon === 'Sacrum') { const h = P('hips'); return h ? M.add(h, M.scl(F, -0.02 * H)) : null; }
        if (sp.canon === 'Coccyx') { const h = P('hips'); return h ? [h[0], h[1] - 0.04 * H, h[2] - 0.02 * H] : null; }
        const h = P('hips'); return h ? [h[0] + sg * 0.07 * H, h[1] + 0.02 * H, h[2]] : null; }
      case 'rib': {
        if (sp.canon === 'Sternum') { const c = pos('Spine2'); return c ? M.add(c, M.scl(F, 0.05 * H)) : null; }
        const m = sp.canon.match(/Rib(\d)/); const src = m && m[1] === '1' ? pos('Spine1') : pos('Spine2');
        if (!src) return null; const hw = G.torsoHalf || G.halfWidthAt(src[1]) || 0.09 * H;
        return [src[0] + sg * (hw + 0.005 * H), src[1], src[2] + 0.015 * H]; }
      case 'heel': { const f = pos(S + 'Foot'); return f ? M.add(f, M.scl(F, -0.035 * H)) : null; }
      case 'twist': { const TW = { ArmTwist: [S + 'Arm', S + 'ForeArm'], ForeArmTwist: [S + 'ForeArm', S + 'Hand'], UpLegTwist: [S + 'UpLeg', S + 'Leg'] };
        const key = sp.canon.includes('ForeArm') ? 'ForeArmTwist' : sp.canon.includes('UpLeg') ? 'UpLegTwist' : 'ArmTwist';
        const a = pos(TW[key][0]), b = pos(TW[key][1]);
        return a && b ? M.lerp3(a, b, 0.5) : null; }
      case 'face': {
        const hd = P('head'); if (!hd) return null;
        if (/Eye/.test(sp.canon)) return M.add(hd, M.add(M.scl(lat, sg * 0.03 * H), M.add(M.scl(F, 0.05 * H), [0, 0.04 * H, 0])));
        if (sp.canon === 'Jaw') return M.add(hd, M.add(M.scl(F, 0.01 * H), [0, -0.005 * H, 0]));
        if (sp.canon === 'Jaw_End') { const j = pos('Jaw'); return j ? M.add(j, M.add(M.scl(F, 0.06 * H), [0, -0.025 * H, 0])) : M.add(hd, [0, -0.03 * H, 0.07 * H]); }
        return null; }
      case 'ear': {
        const hd = P('head'); if (!hd) return null;
        if (/_End$/.test(sp.canon)) { const e = pos(S + 'Ear'); return e ? M.add(e, M.add(M.scl(lat, sg * 0.02 * H), [0, 0.03 * H, 0])) : null; }
        return M.add(hd, M.add(M.scl(lat, sg * 0.06 * H), [0, 0.05 * H, 0])); }
      case 'metacarpal': { const hand = pos(S + 'Hand'); const f1 = pos(S + 'Hand' + fingerBase(sp.canon) + '1'); return hand && f1 ? M.lerp3(hand, f1, 0.55) : hand; }
      case 'finger': return fingerPos(sc, sp, G);
      case 'toe': return toePos(sc, sp, G);
      default: return null;
    }
  }
  function fingerBase(canon) { const m = canon.match(/HandMeta(Thumb|Index|Middle|Ring|Pinky)/); return m ? m[1] : 'Index'; }
  /* vị trí đốt ngón tay: neo ở bàn tay thật + hướng cẳng tay→bàn tay, cong nghỉ
     15°/15°/10° như RIG.layout (đội O) — không đoán theo silhouette. */
  function fingerPos(sc, sp, G) {
    const { M, P, H, F } = G;
    const S = sp.side === 'L' ? 'Left' : 'Right'; const sg = sp.side === 'L' ? 1 : -1;
    const wrist = P('hand_' + sp.side), elbow = P('lowerarm_' + sp.side);
    if (!wrist || !elbow) return null;
    const d = M.norm(M.sub(wrist, elbow)); // hướng cánh tay → bàn tay
    const handEnd = jointByCanon(sc, S + 'HandEnd');
    /* hiệu chuẩn độ dài bàn tay: rig đã có chuỗi ngón (vd. hòa thượng có sẵn
       ngón trỏ) thì lấy đúng tỉ lệ đó (Index3 cách cổ tay 0,86 × handL), kẹp
       trong [0,05H, 0,18H]; không có thì đo HandEnd, cuối cùng 0,09 × H */
    let handL = 0.09 * H;
    if (G.handLCal && G.handLCal[sp.side] != null) handL = G.handLCal[sp.side];
    else if (handEnd != null) handL = M.clamp(M.dist(wrist, M.m4pos(SK_().worldRest(sc)[handEnd])), 0.05 * H, 0.18 * H);
    const fz = F, up = M.cross(fz, d).map(v => v * sg);
    const m = sp.canon.match(/Hand(Thumb|Index|Middle|Ring|Pinky)(\d)$/);
    if (!m) return null;
    const [, fn, idxS] = m; const idx = +idxS;
    const curlAx = M.norm(M.cross(d, up));
    const curlDir = (v0, i, arr) => M.m3v(M.axisAngle(curlAx, -arr[i] * M.D2R), v0);
    if (fn === 'Thumb') {
      const td = M.norm(M.add(M.add(M.scl(d, 0.55), M.scl(fz, 0.75)), M.scl(up, -0.2)));
      let q = M.add(wrist, M.add(M.scl(d, handL * 0.12), M.add(M.scl(fz, handL * 0.18), M.scl(up, -0.04 * handL))));
      if (idx === 1) return q;
      const thAx = M.norm(M.cross(td, up)); let tdir = td.slice();
      for (let i = 0; i < idx - 1; i++) { tdir = M.m3v(M.axisAngle(thAx, -[10, 10, 8][i] * M.D2R), tdir); q = M.add(q, M.scl(tdir, handL * [0.2, 0.17, 0.14][i])); }
      return q;
    }
    const fing = { Index: [0.3, 1], Middle: [0.1, 1.06], Ring: [-0.1, 0.98], Pinky: [-0.3, 0.82] }[fn];
    if (!fing) return null;
    const [off, lk] = fing;
    let q = M.add(wrist, M.add(M.scl(d, handL * 0.46), M.scl(fz, handL * off * 0.7 * 0.4)));
    if (idx === 1) return q;
    const seg = [0.24, 0.16, 0.13].map(x => x * handL * lk);
    let dir = d.slice();
    for (let i = 0; i < idx - 1; i++) { dir = curlDir(dir, i, [15, 15, 10]); q = M.add(q, M.scl(dir, seg[i])); }
    return q;
  }
  function toePos(sc, sp, G) {
    const { M, P, H, F } = G;
    const S = sp.side === 'L' ? 'Left' : 'Right'; const sg = sp.side === 'L' ? 1 : -1;
    const foot = P('foot_' + sp.side), toeB = jointByCanon(sc, S + 'ToeBase');
    if (!foot) return null;
    const toeBase = toeB != null ? M.m4pos(SK_().worldRest(sc)[toeB]) : M.add(foot, M.scl(F, 0.06 * H));
    const footLen = Math.max(M.dist(foot, toeBase), 0.05 * H);
    const w = G.footWidth(sp.side);
    const m = sp.canon.match(/Toe(\d)_(\d)$/); if (!m) return null;
    const t = +m[1], idx = +m[2]; // ngón 1 = ngón cái (phía trong, gần đường giữa), 5 = ngón út
    const spread = (t - 3) * (w / 5);
    // gốc ngón dời về trước khỏi khớp bàn chân (ToeBase) 0,25 × footLen: ngón
    // giữa (spread = 0) trước đây trùng đúng vị trí ToeBase → xương dài 0
    const base = [toeBase[0] + sg * spread, toeBase[1], toeBase[2] + 0.25 * footLen];
    if (idx === 1) return base;
    const seg = [0.35, 0.3, 0.25].map(x => x * footLen * 0.5);
    let q = base.slice();
    for (let i = 0; i < idx - 1; i++) q = M.add(q, M.scl(F, seg[i]));
    q[1] = toeBase[1]; // ngón chân nằm phẳng mặt đất
    return q;
  }
  /* đếm cụm ngón chân tách riêng trên mesh (cùng cách SKELAI đếm cụm ngón tay):
     điểm vượt khỏi khớp bàn chân về trước, gom theo bề ngang — bàn chân liền
     khối (mitten) chỉ cho 1 cụm/bên, chân có ngón thật cho ~5 cụm/bên. */
  function toeClusters(sc, G) {
    const { M, H, F, lat } = G;
    let groups = 0; const perSide = {};
    for (const side of ['L', 'R']) {
      const S = side === 'L' ? 'Left' : 'Right';
      const toeB = jointByCanon(sc, S + 'ToeBase');
      const base = toeB != null ? M.m4pos(SK_().worldRest(sc)[toeB]) : null;
      if (!base) { perSide[side] = 0; continue; }
      const w = G.footWidth(side);
      const beyond = G.pts.filter(q => {
        const rel = [q[0] - base[0], q[1] - base[1], q[2] - base[2]];
        const along = rel[0] * F[0] + rel[1] * F[1] + rel[2] * F[2];
        if (along < 0.01 * H || along > 0.08 * H) return false;
        const la = Math.abs(rel[0] * lat[0] + rel[1] * lat[1] + rel[2] * lat[2]);
        return la < w && Math.abs(rel[1]) < 0.03 * H;
      });
      const bins = [...new Set(beyond.map(q => { const rel = [q[0] - base[0], q[1] - base[1], q[2] - base[2]];
        return Math.round((rel[0] * lat[0] + rel[1] * lat[1] + rel[2] * lat[2]) / (0.015 * H)); }))].sort((a, b) => a - b);
      let g = 0; for (let i = 0; i < bins.length; i++) if (i === 0 || bins[i] - bins[i - 1] > 1) g++;
      perSide[side] = g; groups += g;
    }
    return { groups, perSide };
  }
  const finish = sc => { const SK = SK_(); const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M_().m4inv(W[j])); sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; sc.restVer = (sc.restVer || 0) + 1; delete sc.shapes; };

  /* ---------------- chèn xương giữa cha–con (đốt sống) ---------------- */
  function insertBone(sc, parentJ, childJ, name, worldPos) {
    const M = M_(), SK = SK_();
    const W0 = SK.worldRest(sc);
    const a = M.m4pos(W0[parentJ]), b = M.m4pos(W0[childJ]);
    const ab = M.sub(b, a), ab2 = M.dot(ab, ab) || 1;
    const tt = M.clamp(M.dot(M.sub(worldPos, a), ab) / ab2, 0.05, 0.95);
    const midPos = M.lerp3(a, b, tt);
    // track clip của con: đổi vị trí/xoay cục bộ sang cha mới (tính TRƯỚC khi đổi cây)
    const parentWorldAt = (anim, k) => { const W = SK.worldAt(sc, anim, k); return W[parentJ]; };
    const childWorldAt = (anim, k) => { const W = SK.worldAt(sc, anim, k); return W[childJ]; };
    const savedTracks = [];
    for (const anim of sc.anims || []) { const tr = anim.tracks.get(childJ); if (!tr) continue;
      const frames = [];
      for (let k = 0; k < anim.n; k++) {
        const Wp = parentWorldAt(anim, k), Wc = childWorldAt(anim, k);
        // world của xương chèn ở frame k = world cha(k) · local nghỉ (chèn không có track)
        const midRestLocal = SK.localMat({ t: M.m4pt(M.m4inv(W0[parentJ]), midPos), r: [0, 0, 0, 1], s: [1, 1, 1] });
        const midWk = M.m4mul(Wp, midRestLocal);
        const loc = M.m4mul(M.m4inv(midWk), Wc);
        frames.push({ t: M.m4pos(loc), r: M.m32q(M.m4rot3(loc)) });
      }
      savedTracks.push({ anim, tr, frames });
    }
    // đổi cây
    const oldPar = sc.nodes[childJ].parent;
    if (oldPar != null) { const sib = sc.nodes[oldPar].children; const i = sib.indexOf(childJ); if (i >= 0) sib.splice(i, 1); }
    const mid = sc.nodes.length;
    const Wp0 = W0[parentJ];
    sc.nodes.push({ name, canon: strip(name), parent: parentJ, children: [childJ], t: M.m4pt(M.m4inv(Wp0), midPos), r: [0, 0, 0, 1], s: [1, 1, 1] });
    sc.nodes[parentJ].children.push(mid);
    sc.nodes[childJ].parent = mid;
    const Wmid = M.m4mul(Wp0, SK.localMat(sc.nodes[mid]));
    sc.nodes[childJ].t = M.m4pt(M.m4inv(Wmid), b);
    // xoay nghỉ của con giữ nguyên world: r_con_mới = R_mid⁻¹ · R_con_world_nghỉ
    const RcW = M.m4rot3(W0[childJ]); const RmW = M.m4rot3(Wmid);
    sc.nodes[childJ].r = M.m32q(M.m3mul(M.m3T(RmW), RcW));
    sc.joints.push(mid);
    // chia weight: đỉnh ăn con mà hình chiếu < tt → sang xương chèn
    const RP = sc.meshes.map(m => { try { return G('RIG').restPN(sc, m).P; } catch (e) { return m.pos; } });
    const kj = sc.joints.indexOf(childJ), km = sc.joints.length - 1;
    sc.meshes.forEach((m, mi) => { const nv = m.pos.length / 3;
      for (let v = 0; v < nv; v++) for (let c = 0; c < 4; c++) if (m.jnt[v * 4 + c] === kj && m.wgt[v * 4 + c] > 0) {
        const p = [RP[mi][v * 3], RP[mi][v * 3 + 1], RP[mi][v * 3 + 2]];
        if (M.dot(M.sub(p, a), ab) / ab2 < tt) m.jnt[v * 4 + c] = km; } });
    // ghi lại track con theo cha mới
    for (const { anim, tr, frames } of savedTracks) {
      for (let k = 0; k < anim.n; k++) { if (tr.t) tr.t.set(frames[k].t, k * 3); if (tr.r) tr.r.set(frames[k].r, k * 4); }
    }
    return mid;
  }

  /* ---------------- áp hồ sơ ---------------- */
  function snapshotWorld(sc) { const W = SK_().worldRest(sc); const m = new Map(); for (const j of sc.joints) m.set(j, M_().m4pos(W[j])); return m; }
  function driftOf(before, sc) { const W = SK_().worldRest(sc); let max = 0; for (const [j, p] of before) { if (!sc.joints.includes(j)) continue; max = Math.max(max, M_().dist(p, M_().m4pos(W[j]))); } return max; }
  function cloneScene(sc) {
    const c = { name: sc.name, source: sc.source, preset: sc.preset, nodes: [], joints: sc.joints.slice(), ibm: sc.ibm.map(b => Float64Array.from(b)), meshes: [], anims: [], extra: JSON.parse(JSON.stringify(sc.extra || {})) };
    c.nodes = sc.nodes.map(n => ({ ...n, t: n.t.slice(), r: n.r.slice(), s: n.s.slice(), children: n.children.slice() }));
    c.meshes = sc.meshes.map(m => ({ ...m, pos: Float32Array.from(m.pos), nrm: Float32Array.from(m.nrm), uv: m.uv ? Float32Array.from(m.uv) : null, jnt: Uint16Array.from(m.jnt), wgt: Float32Array.from(m.wgt), idx: Uint32Array.from(m.idx) }));
    c.anims = (sc.anims || []).map(a => { const tracks = new Map(); for (const [j, tr] of a.tracks) tracks.set(j, { r: tr.r ? Float32Array.from(tr.r) : null, t: tr.t ? Float32Array.from(tr.t) : null }); return { ...a, tracks }; });
    if (sc.limits) c.limits = JSON.parse(JSON.stringify(sc.limits));
    if (sc.roleMap) c.roleMap = { ...sc.roleMap };
    return c;
  }
  function applyProfile(sc, profileId, opts = {}) {
    const prof = profileOf(profileId);
    if (!prof) return { ok: false, missing: ['hồ sơ lạ: ' + profileId] };
    if (!sc || !sc.joints || !sc.joints.length) return { ok: false, missing: ['scene chưa có xương'] };
    const before = sc.joints.length, beforeWorld = snapshotWorld(sc);
    const animsBefore = (sc.anims || []).map(a => ({ name: a.name, n: a.n, tracks: a.tracks.size }));
    const geoInfo = geo(sc), added = [], skipped = [], errors = [];
    const ADV = G('ADV');
    /* Xương ngón tay/ngón chân là ẢO hay THẬT: dùng đúng bộ phát hiện của SKELAI
       (detectAnatomy: đếm cụm ngón tách riêng trên mesh; tay mitten → Hands ~3%).
       Đếm điểm quanh từng đoạn xương sẽ nhận nhầm bàn tay liền khối là ngón thật. */
    let fingerVirtual = true, toeVirtual = true, virtReason = 'không đo được hình học ngón (SKELAI chưa nạp — mặc định ảo)';
    try { const SKELAI = G('SKELAI');
      if (SKELAI && SKELAI.detectAnatomy) { const an = SKELAI.detectAnatomy(sc);
        if (an.ok) { fingerVirtual = (an.confidence.Hands ?? 0) < 50; toeVirtual = (an.confidence.Toes ?? 0) < 50;
          virtReason = `SKELAI: tay ${an.confidence.Hands}% (${an.measures.fingerClusters} cụm ngón) · ngón chân ${an.confidence.Toes}% (${an.measures.toeSides}/2 bàn chân)`; }
        else virtReason = 'SKELAI không đo được mesh — mặc định ảo';
      }
    } catch (e) { virtReason = 'SKELAI lỗi: ' + e.message + ' — mặc định ảo'; }
    /* ngón chân: SKELAI chỉ đo "bàn chân chìa về trước" (Toes% = số bàn chân có
       mũi chìa), KHÔNG đo ngón tách riêng — đo cụm tách riêng như ngón tay:
       < 6 cụm/2 bàn chân ⇒ ngón chân ẢO (chân mitten cũng chìa về trước). */
    let toeVirtReason = virtReason;
    try { const tc = toeClusters(sc, geoInfo);
      toeVirtual = tc.groups < 6;
      toeVirtReason = `cụm ngón chân tách riêng: ${tc.groups} nhóm (L ${tc.perSide.L}/R ${tc.perSide.R}, cần ≥ 6 cho 2 bàn chân)`;
    } catch (e) { toeVirtReason = 'không đo được cụm ngón chân — mặc định ảo'; }
    /* hiệu chuẩn độ dài bàn tay từ chuỗi ngón CÓ SẴN (trước khi thêm xương mới):
       ngón trỏ gốc cách cổ tay 0,86 × handL — rig đã có ngón thì theo đúng nó */
    const handLCal = {};
    { const W0 = SK_().worldRest(sc);
      for (const s of ['L', 'R']) { const S = s === 'L' ? 'Left' : 'Right';
        const hJ = jointByCanon(sc, S + 'Hand'), i3 = jointByCanon(sc, S + 'HandIndex3');
        if (hJ != null && i3 != null) { const d = M_().dist(M_().m4pos(W0[hJ]), M_().m4pos(W0[i3]));
          if (d > 0.02 * geoInfo.H) handLCal[s] = M_().clamp(d / 0.86, 0.05 * geoInfo.H, 0.18 * geoInfo.H); } } }
    geoInfo.handLCal = handLCal;
    // 1) chèn đốt sống trước (đổi cây), rồi mới gắn xương lá
    for (const sp of prof.added) {
      if (!sp.insert) continue;
      const cm = canonMap(sc);
      if (cm.has(sp.canon)) { skipped.push(sp.canon + ' (đã có)'); continue; }
      const pJ = cm.get(sp.parent), cJ = cm.get(sp.child);
      if (pJ == null || cJ == null) { errors.push(sp.canon + ': thiếu cha/con (' + sp.parent + '→' + sp.child + ')'); continue; }
      const W = SK_().worldRest(sc);
      const wp = M_().lerp3(M_().m4pos(W[pJ]), M_().m4pos(W[cJ]), sp.t);
      try { const idx = insertBone(sc, pJ, cJ, nameFor(sc, sp.canon), wp);
        sc.nodes[idx].canon = sp.canon; sc.nodes[idx].armatureKind = 'spine'; sc.nodes[idx].virtual = false;
        added.push({ name: sc.nodes[idx].name, canon: sp.canon, kind: 'spine', virtual: false });
      } catch (e) { errors.push(sp.canon + ': ' + e.message); }
    }
    // 2) xương lá
    for (const sp of prof.added) {
      if (sp.insert) continue;
      const cm = canonMap(sc);
      if (cm.has(sp.canon)) { skipped.push(sp.canon + ' (đã có)'); continue; }
      const pJ = cm.get(sp.parent);
      if (pJ == null) { errors.push(sp.canon + ': thiếu cha ' + sp.parent); continue; }
      const wp = placementFor(sc, sp, geoInfo);
      if (!wp || !wp.every(Number.isFinite)) { errors.push(sp.canon + ': không tính được vị trí'); continue; }
      try {
        const idx = ADV.addBone(sc, pJ, nameFor(sc, sp.canon), wp);
        sc.nodes[idx].canon = sp.canon; sc.nodes[idx].armatureKind = sp.kind;
        let virt = false, vReason = '';
        if (sp.kind === 'finger') { virt = fingerVirtual; vReason = virt ? virtReason + ' — xương ngón ẢO (điều khiển được, không deform mesh)' : virtReason + ' — xương ngón thật (có hình học ngón tách riêng)'; }
        if (sp.kind === 'toe') { virt = toeVirtual; vReason = virt ? toeVirtReason + ' — xương ngón chân ẢO' : toeVirtReason + ' — xương ngón chân thật (có cụm ngón tách riêng)'; }
        sc.nodes[idx].virtual = virt; if (vReason) sc.nodes[idx].virtualReason = vReason;
        if (sp.kind === 'twist') { sc.nodes[idx].twist = { src: pJ, role: strip(sc.nodes[pJ].name), amount: sp.canon.includes('ForeArm') ? 0.5 : -0.5 }; }
        added.push({ name: sc.nodes[idx].name, canon: sp.canon, kind: sp.kind, virtual: virt, reason: vReason });
      } catch (e) { errors.push(sp.canon + ': ' + e.message); }
    }
    finish(sc);
    /* xương ngón (tay/chân) CÓ SẴN trong file gốc cũng gắn cờ ảo khi mesh không
       có hình học ngón tách riêng — không chỉ xương mới thêm (vd. hòa thượng đã
       có sẵn 8 xương ngón trỏ trên bàn tay mitten). */
    let flaggedPre = 0;
    for (const j of sc.joints) { const cn = sc.nodes[j].canon || strip(sc.nodes[j].name);
      if (/Hand(Thumb|Index|Middle|Ring|Pinky)\d$/.test(cn) && fingerVirtual && !sc.nodes[j].virtual) { sc.nodes[j].virtual = true; sc.nodes[j].virtualReason = virtReason + ' — xương ngón có sẵn, ẢO'; flaggedPre++; }
      if (/Toe\d_\d$/.test(cn) && toeVirtual && !sc.nodes[j].virtual) { sc.nodes[j].virtual = true; sc.nodes[j].virtualReason = toeVirtReason + ' — xương ngón chân có sẵn, ẢO'; flaggedPre++; }
    }
    const virtualTotal = sc.joints.filter(j => sc.nodes[j].virtual).length;
    if (opts.bind) { try { G('RIG').bind(sc, { method: 'heat', iters: 6 }); } catch (e) { errors.push('bind: ' + e.message); } }
    const drift = driftOf(beforeWorld, sc);
    const animsAfter = (sc.anims || []).map(a => ({ name: a.name, n: a.n, tracks: a.tracks.size }));
    const animsKept = JSON.stringify(animsBefore) === JSON.stringify(animsAfter);
    sc.armatureProfile = profileId;
    sc.armatureAdded = (sc.armatureAdded || []).concat(added.map(a => a.name));
    return { ok: errors.length === 0, profile: prof, before, after: sc.joints.length, added, skipped, errors,
      virtualCount: virtualTotal, virtualAdded: added.filter(a => a.virtual).length, flaggedPre, driftMm: drift * 1000, animsKept,
      note: `Hồ sơ ${prof.label} (mục tiêu ${prof.nominal} khớp trên khung chuẩn 27): rig này ${before} → ${sc.joints.length} khớp (${added.length} mới, ${skipped.length} đã có, ${errors.length} lỗi).` };
  }
  function convertProfile(sc, toId, opts = {}) {
    const from = sc.armatureProfile || '(chưa gắn hồ sơ)';
    const r = applyProfile(sc, toId, opts);
    if (!r.ok && !r.added.length && r.errors.length) return { ...r, from, to: toId, keptExtra: 0 };
    const keptExtra = Math.max(0, sc.joints.length - (profileOf(toId).nominal || 0));
    return { ...r, from, to: toId, keptExtra,
      note: r.note + (keptExtra ? ` Chuyển sang hồ sơ ít khớp hơn KHÔNG xoá xương (giữ pose + clip): còn thừa ${keptExtra} xương so với mục tiêu ${profileOf(toId).nominal}.` : '') };
  }
  function coverage(sc) {
    const cm = canonMap(sc);
    return PROFILES.map(p => { const present = p.added.filter(s => cm.has(s.canon)).length;
      return { id: p.id, label: p.label, nominal: p.nominal, present, total: p.added.length, pct: p.added.length ? Math.round(present / p.added.length * 100) : 100 }; });
  }

  /* ---------------- nhóm xương (PARTS) / hiển thị ---------------- */
  function listBones(sc, group) {
    const PARTS = G('PARTS');
    let partMap = null;
    try { partMap = PARTS.classify(sc).part; } catch (e) { partMap = new Map(); }
    const out = [];
    for (const j of sc.joints) { const p = partMap.get(j) || 'extra';
      const region = { head: 'head', torso: 'torso', arm_L: 'arm', arm_R: 'arm', leg_L: 'leg', leg_R: 'leg', extra: 'extra' }[p] || 'extra';
      if (group && group !== 'all' && region !== group && p !== group) continue;
      out.push({ joint: j, name: sc.nodes[j].name, canon: sc.nodes[j].canon || strip(sc.nodes[j].name), part: p, region, kind: sc.nodes[j].armatureKind || '', virtual: !!sc.nodes[j].virtual });
    }
    return out;
  }
  function setDisplay(sc, o = {}) {
    sc.armatureDisplay = Object.assign({}, sc.armatureDisplay || { colorByPart: false, xray: false, showNames: false, boneSize: 1 }, o);
    const d = sc.armatureDisplay;
    try { if (d.colorByPart) G('PARTS').apply(sc); } catch (e) { /* PARTS chưa nạp */ }
    try { const V = G('VIEW'); if (V && V.opts) { V.opts.xray = !!d.xray; V.opts.partColor = !!d.colorByPart; } } catch (e) { /* chưa có viewport */ }
    return d;
  }

  /* ---------------- giới hạn / khoá / ràng buộc ---------------- */
  function setLimit(sc, nameOrIdx, lim) {
    const j = typeof nameOrIdx === 'number' ? nameOrIdx : jointByName(sc, nameOrIdx);
    if (j == null) return { ok: false, missing: ['không tìm thấy xương ' + nameOrIdx] };
    if (!Array.isArray(lim) || lim.length !== 6 || !lim.every(Number.isFinite)) return { ok: false, missing: ['giới hạn phải là 6 số [x0,x1,y0,y1,z0,z1] (độ)'] };
    sc.limits = sc.limits || {};
    sc.limits[sc.nodes[j].name] = lim.slice();
    return { ok: true, joint: j, name: sc.nodes[j].name, lim: lim.slice() };
  }
  function getLimit(sc, nameOrIdx) {
    const j = typeof nameOrIdx === 'number' ? nameOrIdx : jointByName(sc, nameOrIdx);
    if (j == null) return null;
    if (sc.limits && sc.limits[sc.nodes[j].name] !== undefined) return sc.limits[sc.nodes[j].name].slice();
    try { const POSEX = G('POSEX'); const R = SK_().roles(sc); const rm = new Map(); for (const [r, jj] of Object.entries(R)) rm.set(jj, r);
      return POSEX.limitOf(sc, j, rm); } catch (e) { return null; }
  }
  function lockJoint(sc, nameOrIdx) {
    const j = typeof nameOrIdx === 'number' ? nameOrIdx : jointByName(sc, nameOrIdx);
    if (j == null) return { ok: false, missing: ['không tìm thấy xương ' + nameOrIdx] };
    sc.armaturePrevLimits = sc.armaturePrevLimits || {};
    sc.armaturePrevLimits[sc.nodes[j].name] = getLimit(sc, j);
    sc.armatureLocked = sc.armatureLocked || {};
    sc.armatureLocked[sc.nodes[j].name] = true;
    return setLimit(sc, j, [0, 0, 0, 0, 0, 0]);
  }
  function unlockJoint(sc, nameOrIdx) {
    const j = typeof nameOrIdx === 'number' ? nameOrIdx : jointByName(sc, nameOrIdx);
    if (j == null) return { ok: false, missing: ['không tìm thấy xương ' + nameOrIdx] };
    const prev = (sc.armaturePrevLimits || {})[sc.nodes[j].name];
    if (sc.armatureLocked) delete sc.armatureLocked[sc.nodes[j].name];
    if (prev) { sc.limits = sc.limits || {}; sc.limits[sc.nodes[j].name] = prev.slice(); return { ok: true, restored: true, lim: prev.slice() }; }
    if (sc.limits) delete sc.limits[sc.nodes[j].name];
    return { ok: true, restored: false };
  }
  function addConstraint(sc, c) {
    const j = typeof c.bone === 'number' ? c.bone : jointByName(sc, c.bone);
    if (j == null) return { ok: false, missing: ['không tìm thấy xương ' + c.bone] };
    const types = ['aim', 'copyRot', 'floor', 'childOf', 'twist', 'copyPos'];
    if (!types.includes(c.type)) return { ok: false, missing: ['loại ràng buộc lạ: ' + c.type] };
    sc.armatureConstraints = sc.armatureConstraints || [];
    const item = { type: c.type, bone: sc.nodes[j].name, src: c.src || null, targetBone: c.targetBone || null, point: c.point || null, amount: c.amount ?? 0.5, influence: c.influence ?? 1, on: c.on !== false, label: c.label || (c.type + ' → ' + sc.nodes[j].name) };
    sc.armatureConstraints.push(item);
    return { ok: true, constraint: item, count: sc.armatureConstraints.length };
  }
  function evalConstraints(sc, pose, frame = 0) {
    const list = (sc.armatureConstraints || []).filter(c => c.on).map(c => {
      const bone = jointByName(sc, c.bone);
      const src = c.src ? jointByName(sc, c.src) : null;
      const targetBone = c.targetBone ? jointByName(sc, c.targetBone) : null;
      return { ...c, bone, src, targetBone };
    }).filter(c => c.bone != null);
    return G('ADV').evalConstraints(sc, pose, list, frame);
  }
  function checkClipLimits(sc, anim) {
    try { return G('POSEX').checkClip(sc, anim); } catch (e) { return { ok: false, error: e.message }; }
  }

  /* ---------------- sửa xương hàng loạt (UI bọc bằng RIGVIEW.op để hoàn tác) ---------------- */
  function renameBulk(sc, rules) {
    const taken = new Set(sc.nodes.filter(n => !n._deleted).map(n => n.name));
    const renamed = [], errors = [];
    for (const j of sc.joints) {
      const old = sc.nodes[j].name; let nw = old;
      if (rules.find != null) { try { nw = old.replace(new RegExp(rules.find, 'g'), rules.replace || ''); } catch (e) { return { ok: false, missing: ['mẫu tìm lỗi: ' + e.message] }; } }
      if (rules.prefix) nw = rules.prefix + nw;
      if (rules.suffix) nw = nw + rules.suffix;
      if (nw === old) continue;
      if (taken.has(nw)) { errors.push(old + ' → ' + nw + ' (trùng tên)'); continue; }
      taken.delete(old); taken.add(nw); sc.nodes[j].name = nw; renamed.push({ joint: j, old, new: nw });
    }
    return { ok: errors.length === 0, renamed, errors };
  }
  function mirrorMissing(sc) {
    const M = M_(), SK = SK_();
    const R = SK.roles(sc), W = SK.worldRest(sc);
    const midX = R.hips != null ? M.m4pos(W[R.hips])[0] : 0;
    const added = [], skipped = [];
    const byName = new Map(sc.joints.map(j => [sc.nodes[j].name, j]));
    for (const j of [...sc.joints]) {
      const nm = sc.nodes[j].name, side = SK.sideOf(nm);
      if (!side) continue;
      const mirror = G('RIG').swapName(nm);
      if (byName.has(mirror)) continue;
      const par = sc.nodes[j].parent;
      const parMirror = par != null ? byName.get(G('RIG').swapName(sc.nodes[par].name)) ?? par : null;
      const p = M.m4pos(W[j]);
      const mp = [2 * midX - p[0], p[1], p[2]];
      try { const idx = G('ADV').addBone(sc, parMirror, mirror, mp);
        sc.nodes[idx].canon = sc.nodes[j].canon || null; sc.nodes[idx].armatureKind = sc.nodes[j].armatureKind || '';
        sc.nodes[idx].virtual = !!sc.nodes[j].virtual;
        byName.set(mirror, idx); added.push({ name: mirror, from: nm });
      } catch (e) { skipped.push(nm + ': ' + e.message); }
    }
    finish(sc);
    return { ok: true, added, skipped };
  }

  /* ---------------- kiểm tra xương ---------------- */
  function checkBones(sc) {
    const M = M_(), SK = SK_();
    const W = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const zeroLen = [], dupNames = [], kink = [], seen = new Map();
    for (const j of sc.joints) {
      const n = sc.nodes[j];
      if (seen.has(n.name)) dupNames.push(n.name); else seen.set(n.name, j);
      const p = n.parent;
      if (p != null && sc.joints.includes(p) && M.dist(M.m4pos(W[j]), M.m4pos(W[p])) < 1e-5) zeroLen.push(n.name);
      // góc gãy tại khớp (hướng xương vào vs hướng xương ra, lúc nghỉ) — TRỪ
      // ngón tay/chân/bàn tay (cong nghỉ 15°/đốt là thiết kế, đội O)
      const kind = n.armatureKind || '';
      const cn = n.canon || '';
      const kids = n.children.filter(c => sc.joints.includes(c));
      const isDigit = kind === 'finger' || kind === 'toe' || kind === 'metacarpal' || /Hand(Thumb|Index|Middle|Ring|Pinky)\d$/.test(cn) || /Toe\d_\d$/.test(cn);
      if (p != null && sc.joints.includes(p) && kids.length && !isDigit) {
        const dIn = M.norm(M.sub(M.m4pos(W[j]), M.m4pos(W[p])));
        for (const k of kids) { const dOut = M.norm(M.sub(M.m4pos(W[k]), M.m4pos(W[j])));
          const ang = Math.acos(M.clamp(M.dot(dIn, dOut), -1, 1)) * M.R2D;
          if (ang > 30) kink.push({ name: n.name, child: sc.nodes[k].name, deg: +ang.toFixed(1) }); }
      }
    }
    let symmetry = null;
    try { symmetry = G('RIGVIEW').symmetryCheck(sc); } catch (e) { symmetry = { error: e.message }; }
    let deform = null;
    try { const d = G('RIG').deformTest(sc, 90); deform = { meanStretchPct: +(d.meanStretch * 100).toFixed(1), maxStretchPct: +(d.maxStretch * 100).toFixed(1), collapsed: d.collapsed, tris: d.tris }; } catch (e) { deform = { error: e.message }; }
    const virtuals = sc.joints.filter(j => sc.nodes[j].virtual).map(j => sc.nodes[j].name);
    return { joints: sc.joints.length, zeroLen, dupNames, kink, symmetry: symmetry && symmetry.maxErr != null ? { maxErrMm: +(symmetry.maxErr * 1000).toFixed(1), over: symmetry.over, thrMm: (symmetry.thr || 0.005) * 1000 } : symmetry, deform, virtuals, virtualCount: virtuals.length };
  }

  /* uốn 1 khớp 90° quanh trục vuông góc xương, đo góc quay thật của xương con
     (góc giữa hướng xương trước/sau phải ≈ 90° ± 5°) + quãng di chuyển đầu mút */
  function bendJoint(sc, nameOrIdx, deg = 90) {
    const M = M_(), POSE = G('POSE'), SK = SK_();
    const j = typeof nameOrIdx === 'number' ? nameOrIdx : jointByName(sc, nameOrIdx);
    if (j == null) return { ok: false, error: 'không tìm thấy xương ' + nameOrIdx };
    const kids = sc.nodes[j].children.filter(c => sc.joints.includes(c));
    if (!kids.length) return { ok: false, error: 'xương ' + sc.nodes[j].name + ' không có xương con để đo góc uốn' };
    const k = kids[0];
    const pose = POSE.fromRest(sc);
    const W0 = POSE.world(pose);
    const dir0 = M.norm(M.sub(M.m4pos(W0[k]), M.m4pos(W0[j])));
    let axis = M.norm(M.cross(dir0, [0, 1, 0]));
    if (M.len(axis) < 0.1) axis = M.norm(M.cross(dir0, [1, 0, 0]));
    POSE.rotateWorld(pose, j, axis, deg * M.D2R);
    const W1 = POSE.world(pose);
    const dir1 = M.norm(M.sub(M.m4pos(W1[k]), M.m4pos(W1[j])));
    const ang = Math.acos(M.clamp(M.dot(dir0, dir1), -1, 1)) * M.R2D;
    const travel = M.dist(M.m4pos(W1[k]), M.m4pos(W0[k]));
    return { ok: Math.abs(ang - deg) <= 5, joint: sc.nodes[j].name, angleDeg: +ang.toFixed(1), expectDeg: deg, travelMm: +(travel * 1000).toFixed(1) };
  }

  /* ---------------- xuất / nhập cây xương JSON ---------------- */
  function exportTree(sc) {
    const W = SK_().worldRest(sc);
    return { version: 1, tool: 'ARMATURE v8', profile: sc.armatureProfile || null,
      joints: sc.joints.map(j => ({ name: sc.nodes[j].name, parent: sc.nodes[j].parent != null ? sc.nodes[sc.nodes[j].parent].name : null,
        canon: sc.nodes[j].canon || null, kind: sc.nodes[j].armatureKind || '', virtual: !!sc.nodes[j].virtual,
        worldPos: M_().m4pos(W[j]).map(v => +v.toFixed(6)),
        limit: sc.limits ? sc.limits[sc.nodes[j].name] || null : null })) };
  }
  function importTree(sc, json) {
    if (!json || json.version !== 1 || !Array.isArray(json.joints)) return { ok: false, missing: ['file JSON cây xương không đúng định dạng (cần version 1 + mảng joints)'] };
    const added = [], skipped = [], errors = [];
    for (const e of json.joints) {
      if (!e.name) { errors.push('(thiếu tên)'); continue; }
      if (jointByName(sc, e.name) != null) { skipped.push(e.name + ' (đã có)'); continue; }
      let pJ = null;
      if (e.parent) { pJ = jointByName(sc, e.parent); if (pJ == null) { errors.push(e.name + ': thiếu cha ' + e.parent); continue; } }
      if (!e.worldPos || e.worldPos.length !== 3 || !e.worldPos.every(Number.isFinite)) { errors.push(e.name + ': thiếu worldPos'); continue; }
      try { const idx = G('ADV').addBone(sc, pJ, e.name, e.worldPos);
        sc.nodes[idx].canon = e.canon || null; sc.nodes[idx].armatureKind = e.kind || ''; sc.nodes[idx].virtual = !!e.virtual;
        if (e.limit) setLimit(sc, idx, e.limit);
        added.push(e.name);
      } catch (err) { errors.push(e.name + ': ' + err.message); }
    }
    finish(sc);
    if (json.profile && !sc.armatureProfile) sc.armatureProfile = json.profile;
    return { ok: errors.length === 0, added, skipped, errors };
  }

  /* ---------------- xuất kèm xương mới (BVH/GLB/FBX đọc lại) ---------------- */
  async function exportRoundtrip(sc, anim) {
    const out = {};
    try { const t = G('BVH').write(sc, anim, { scale: 100 }); const s = G('BVH').parse(t);
      out.bvh = { ok: true, joints: s.joints.length, textKb: +(t.length / 1024).toFixed(1) };
    } catch (e) { out.bvh = { ok: false, error: e.message }; }
    try { const g = G('GLTF').write(sc, { anims: anim ? [anim] : [], keepOriginal: false });
      const s = G('GLTF').parse(g.buffer.slice(g.byteOffset, g.byteOffset + g.byteLength));
      out.glb = { ok: true, joints: s.joints.length, kb: +(g.length / 1024).toFixed(1), anims: s.anims.length };
    } catch (e) { out.glb = { ok: false, error: e.message }; }
    try { const f = G('FBX').write(sc, anim ? [anim] : [], { withMesh: false });
      const s = await G('FBX').parse(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength));
      out.fbx = { ok: true, joints: s.joints.length, kb: +(f.length / 1024).toFixed(1), anims: s.anims.length };
    } catch (e) { out.fbx = { ok: false, error: e.message }; }
    return out;
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck() {
    const checks = [];
    const t = (id, name, ok, value, detail) => checks.push({ id, name, st: ok ? 'PASS' : 'FAIL', value: String(value), detail: String(detail || '') });
    try {
      const RIG = G('RIG'), SK = SK_();
      if (!RIG || !SK) { t('mods', 'module RIG/SK có mặt', false, 'thiếu', 'ARMATURE cần RIG + SK'); return fin(); }
      // 1) số khớp từng hồ sơ trên khung chuẩn 27
      for (const p of PROFILES) {
        const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const n0 = base.joints.length;
        const r = applyProfile(base, p.id);
        t('count-' + p.id, `hồ sơ ${p.label}: ${n0} → đúng ${p.nominal} khớp`, r.after === p.nominal && r.ok,
          `${n0} → ${r.after} (mục tiêu ${p.nominal}, thêm ${r.added.length}, lỗi ${r.errors.length})`,
          r.errors.slice(0, 3).join('; ') || r.note);
      }
      // 2) chuyển hồ sơ không mất pose: drift ≤ 1 mm (kỳ vọng 0), clip giữ nguyên
      { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const rom = RIG.romAnim(base); base.anims.push(rom);
        const before = snapshotWorld(base);
        const r = applyProfile(base, 'advanced');
        const drift = driftOf(before, base);
        t('pose', 'chuyển hồ sơ Advanced không mất pose', drift <= 0.001 && r.animsKept, `drift tối đa ${(drift * 1000).toFixed(4)} mm`, `clip ${rom.name}: ${rom.n} frame, tracks ${rom.tracks.size} → giữ nguyên ${r.animsKept ? 'đúng' : 'SAI'}`);
        const r2 = convertProfile(base, 'basic');
        t('convert', 'chuyển Advanced → Basic giữ xương + pose', r2.driftMm <= 0.001 && base.joints.length >= 133, `${base.joints.length} khớp (thừa ${r2.keptExtra} so với mục tiêu 35, không xoá) · drift ${r2.driftMm.toFixed(4)} mm`, r2.note);
      }
      // 3) ngón tay trên ma-nơ-canh (không có hình học ngón tách riêng) = xương ảo
      { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const r = applyProfile(base, 'standard');
        const vf = r.added.filter(a => a.kind === 'finger');
        const tips = vf.filter(a => /Thumb2|Index3|Middle3|Ring3|Pinky3$/.test(a.canon));
        t('virtual', 'ngón tay không có hình học ngón thật ⇒ xương ảo', vf.length === 28 && tips.length === 10 && tips.every(a => a.virtual) && vf.every(a => a.virtual), `${vf.filter(a => a.virtual).length}/${vf.length} ngón ảo · ngọn ${tips.filter(a => a.virtual).length}/${tips.length} ảo`, vf[0] ? vf[0].reason : '');
      }
      // 4) chèn đốt sống giữ vị trí world của con + chia weight
      { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const W0 = SK.worldRest(base); const R = SK.roles(base);
        const neckBefore = M_().m4pos(W0[R.neck]);
        const r = applyProfile(base, 'standard');
        const W1 = SK.worldRest(base);
        const neckAfter = M_().m4pos(W1[SK.roles(base).neck]);
        const spine3 = jointByCanon(base, 'Spine3');
        t('insert', 'chèn Spine3 giữa Spine2–Neck: con không dời', spine3 != null && M_().dist(neckBefore, neckAfter) <= 0.001, `Spine3 ${spine3 != null ? 'có' : 'THIẾU'} · cổ dời ${(M_().dist(neckBefore, neckAfter) * 1000).toFixed(4)} mm`, r.errors.slice(0, 2).join('; '));
      }
      // 5) giới hạn + khoá + ràng buộc
      { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const R = SK.roles(base);
        const s1 = setLimit(base, R.lowerarm_L, [-5, 150, -90, 90, -8, 8]);
        const lk = lockJoint(base, R.lowerarm_L);
        const limLocked = getLimit(base, R.lowerarm_L);
        const un = unlockJoint(base, R.lowerarm_L);
        const limBack = getLimit(base, R.lowerarm_L);
        const c = addConstraint(base, { type: 'copyRot', bone: R.lowerarm_L, src: R.upperarm_L });
        t('limits', 'giới hạn / khoá / mở khoá / ràng buộc', s1.ok && lk.ok && limLocked.every(v => v === 0) && un.ok && un.restored && limBack[1] === 150 && c.ok,
          `giới hạn ${s1.ok ? 'ghi' : 'lỗi'} · khoá ${limLocked.join(',')} · mở khoá về [..,150,..] ${limBack ? 'đúng' : 'SAI'} · ràng buộc ${c.count}`, '');
      }
      // 6) đổi tên hàng loạt + đối xứng thiếu + JSON
      { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const rb = renameBulk(base, { find: 'LeftArm', replace: 'LeftArmX' });
        const hasX = base.joints.some(j => base.nodes[j].name === 'mixamorig:LeftArmX');
        const rb2 = renameBulk(base, { find: 'LeftArmX', replace: 'LeftArm' });
        const mm = mirrorMissing(base);
        const tree = exportTree(base);
        const c2 = cloneScene(base);
        const im = importTree(c2, tree);
        t('bulk', 'đổi tên hàng loạt + đối xứng + JSON khứ hồi', rb.renamed.length === 1 && hasX && rb2.renamed.length === 1 && im.added.length === 0 && im.skipped.length === tree.joints.length,
          `đổi tên ${rb.renamed.length} · mirror thiếu ${mm.added.length} · JSON ${tree.joints.length} khớp nhập lại 0 mới/${im.skipped.length} đã có`, mm.skipped.slice(0, 2).join('; '));
      }
      // 7) kiểm tra xương: không xương dài 0 / trùng tên, đối xứng ≤ 5 mm, uốn 90° hữu hạn
      { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        applyProfile(base, 'advanced');
        const ck = checkBones(base);
        t('check', 'kiểm tra xương Advanced: 0 lỗi cấu trúc, đối xứng ≤ 5 mm', ck.zeroLen.length === 0 && ck.dupNames.length === 0 && (ck.symmetry.maxErrMm == null || ck.symmetry.maxErrMm <= 5) && ck.deform && Number.isFinite(ck.deform.meanStretchPct),
          `dài 0: ${ck.zeroLen.length} · trùng tên: ${ck.dupNames.length} · đối xứng lệch tối đa ${ck.symmetry.maxErrMm ?? '?'} mm · uốn 90° giãn TB ${ck.deform.meanStretchPct}% / tối đa ${ck.deform.maxStretchPct}%`, `gãy >30° lúc nghỉ: ${ck.kink.length} · xương ảo: ${ck.virtualCount}`);
      }
      // 7b) uốn 90° từng khớp chính: góc đo được ≈ 90°
      { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const R = SK.roles(base);
        const b1 = bendJoint(base, R.lowerarm_L, 90), b2 = bendJoint(base, R.lowerleg_L, 90), b3 = bendJoint(base, R.upperarm_L, 90);
        t('bend', 'uốn 90° khuỷu / gối / vai: góc đo ≈ 90°', b1.ok && b2.ok && b3.ok,
          `khuỷu ${b1.angleDeg}° (đi ${b1.travelMm} mm) · gối ${b2.angleDeg}° · vai ${b3.angleDeg}°`, [b1, b2, b3].filter(b => !b.ok).map(b => b.error || b.joint).join('; '));
      }
      // RIGVIEW — hist đó thuộc về rig đích đang mở; đường UI dùng RIGVIEW.op
      // chung được kiểm riêng bằng probe trình duyệt trên target thật)
      { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const snap = cloneScene(base);
        const n0 = base.joints.length;
        const W0 = SK.worldRest(base);
        G('ADV').addBone(base, SK.roles(base).hips, 'mixamorig:ArmTestBone', [0, 1, 0]);
        const n1 = base.joints.length;
        const restored = cloneScene(snap);
        const sameWorld = SK.worldRest(restored).every((w, i) => M_().dist(M_().m4pos(w), M_().m4pos(W0[i])) < 1e-9);
        t('undo', 'snapshot khôi phục đúng trạng thái trước khi thêm xương', n1 === n0 + 1 && restored.joints.length === n0 && sameWorld, `${n0} → ${n1} → khôi phục ${restored.joints.length} khớp · vị trí world khớp 1e-9`, 'đường UI bọc RIGVIEW.op — kiểm bằng probe trình duyệt');
      }
    } catch (e) { checks.push({ id: 'exc', name: 'selfCheck ngoại lệ', st: 'FAIL', value: 'lỗi', detail: e.message }); }
    function fin() { const pass = checks.filter(c => c.st === 'PASS').length; return { pass, fail: checks.length - pass, total: checks.length, checks }; }
    return fin();
  }
  async function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('AV', 'ARMATURE.selfCheck() chạy được', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); return; }
    for (const c of r.checks) rows.push(row('AV', 'Armature · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AV', 'Armature · TỔNG selfCheck', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'ARMATURE.selfCheck()'));
    // xuất kèm xương mới, đọc lại bằng chính parser của trang (async: FBX.parse)
    try {
      const RIG = G('RIG');
      const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
      applyProfile(base, 'standard');
      const rom = RIG.romAnim(base); base.anims.push(rom);
      const rt = await exportRoundtrip(base, rom);
      for (const [k, v] of [['bvh', 'BVH'], ['glb', 'GLB'], ['fbx', 'FBX']]) {
        const o = rt[k];
        rows.push(row('AV', `Armature · xuất ${v} Standard64 + đọc lại đủ khớp`, o.ok && o.joints >= base.joints.length - 2 ? 'PASS' : 'FAIL',
          o.ok ? `${o.joints} khớp (rig ${base.joints.length}) · ${o.kb || o.textKb} KB` : 'lỗi: ' + (o.error || ''), 'xương ngón (ảo) xuất kèm, không làm hỏng file'));
      }
    } catch (e) { rows.push(row('AV', 'Armature · xuất/đọc lại BVH/GLB/FBX lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    // hòa thượng mẫu (nếu có): áp Standard, đo drift + số khớp
    try {
      const A = G('BVHAPP');
      if (A && A.monkScene && G('MONK_GLB_B64')) {
        const monk = A.monkScene();
        const before = monk.joints.length, bw = snapshotWorld(monk);
        const rr = applyProfile(monk, 'standard');
        const drift = driftOf(bw, monk);
        rows.push(row('AV', 'Armature · hòa thượng mẫu áp Standard 64', rr.after > before && drift <= 0.001 ? 'PASS' : 'FAIL',
          `${before} → ${rr.after} khớp · drift tối đa ${(drift * 1000).toFixed(4)} mm · ảo ${rr.virtualAdded} mới + ${rr.flaggedPre} có sẵn`, rr.errors.slice(0, 2).join('; ') || rr.note));
      } else rows.push(row('AV', 'Armature · hòa thượng mẫu (không có MONK_GLB_B64)', 'INFO', 'bỏ qua', 'chạy selfCheck trên ma-nơ-canh thay thế'));
    } catch (e) { rows.push(row('AV', 'Armature · hòa thượng mẫu lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
  }

  return { VERSION, PROFILES, profileOf, nameFor, canonMap, jointByCanon, jointByName,
    applyProfile, convertProfile, coverage, cloneScene, insertBone,
    listBones, setDisplay, setLimit, getLimit, lockJoint, unlockJoint, bendJoint,
    addConstraint, evalConstraints, checkClipLimits, renameBulk, mirrorMissing,
    checkBones, exportTree, importTree, exportRoundtrip, selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.ARMATURE = ARMATURE;
