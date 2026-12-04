"use strict";
/* ===================================================================================
   74_weapons.js — HỆ THỐNG NHÂN VẬT CẦM VŨ KHÍ (Đội V, v8): rig + animation vũ khí
   khớp nhân vật. Module WEAPONS — logic thuần (không chạm DOM).

   CƠ CHẾ GẮN (dùng lại, không viết lại):
   - Mesh vũ khí = mesh "prop" gắn cứng như GLTF.parse (03_gltf.js:64): mọi đỉnh
     jnt = chỉ số xương tay cầm, wgt = 1, rigidTo = k xương tay, pos lưu ở TOẠ ĐỘ
     WORLD LÚC NGHỈ. Skin LBS (SK.skinPositions / shader GPU) áp S = W_tay·IBM_tay
     nên vũ khí xoay/dời đúng 100% theo tay — lý thuyết lệch = 0, đo thật để
     chứng minh (measureGripAll, FAIL nếu trượt tương đối > 2 mm).
   - Xương vũ khí (tuỳ chọn, mặc định BẬT): ADV.addBone thêm Weapon_<tay> +
     Weapon_<tay>_End làm con của xương tay → BVH.write (04) mang xương vũ khí
     theo (BVH không mang mesh — ghi rõ giới hạn, không nói dối user).
   - Kiểu tay: nối HAND2.PRESETS (40_hand2.js) — chọn vũ khí → tự gợi ý preset
     tay tương ứng (kiếm→sword, gậy/thương/côn→staff, quạt→pinch…).
   - Tay phụ (2 tay): đích = điểm trên chuôi, giải POSE.twoBone từng frame
     (bakeOffHand), đo sai số thật; keepEnd=true nên kiểu tay không bị xoay lại.
   - Trail vệt kiếm + vệt chém: CHỈ là đường overlay (VIEW.overlay.lines), không
     phải mesh — trailPoints() tính từ anim, UI vẽ.

   GIỚI HẠN TRUNG THỰC (đọc kỹ trước khi dùng):
   1. RIG.bind() (09) gắn lại da cho MỌI mesh → gắn vũ khí rồi bấm "Gắn da" sẽ
      chia lại weight vũ khí theo bone-heat (vũ khí không còn cứng 100% theo
      tay). Gắn vũ khí SAU bước gắn da; nếu bind lại thì detach + attach lại.
   2. GLTF.write mặc định keepOriginal=true (giữ GLB gốc, chỉ thay animation)
      → vũ khí KHÔNG có trong file xuất đó. exportGLB() dùng keepOriginal:false
      (ghi GLB mới, mesh vũ khí gộp chung 1 mesh "Body" theo từng primitive,
      mất tên mesh gốc + tên node gốc; vật liệu/ảnh từng primitive vẫn giữ).
   3. BVH chỉ mang xương: file BVH xuất có khớp Weapon + End Site (hướng + độ
      dài lưỡi) nhưng KHÔNG có hình dạng lưỡi/chuôi.
   4. Vũ khí dựng bằng code (hộp/lăng trụ, mặt phẳng) — nhận ra được loại vũ
      khí nhưng không phải model chi tiết; muốn đẹp thì nhập vũ khí riêng
      (importWeapon: GLB/FBX → lấy mesh → gắn như vũ khí mẫu).
   5. Tay phụ IK chỉ giải được khi chuôi nằm trong tầm với của tay phụ; ngoài
      tầm với twoBone kẹp ở tầm với tối đa và đo sai số thật (không giấu).
   6. Clip Attack không có sẵn trong GLB hòa thượng mẫu (chỉ Idle/Run/
      ToanPhongCuoc/Walk) → synthAttack() tổng hợp Attack bằng twoBone keyframe
      (giơ cao → chém xuống, ghi rõ là clip tổng hợp, không phải mocap).
      KHÔNG dùng HAND2.armSwing cho Attack/Walk: armSwing xoay quanh trục
      lateral — với rig T-pose (tay nằm ngang, trục lateral trùng trục cánh
      tay) phép xoay đó chỉ xoắn tay chứ không vung (đã đo: khuỷu xoay 55°
      mà tay đứng yên); synthWalk vung quanh trục cross(hướng tay, hướng nhìn).
   =================================================================================== */
const WEAPONS = (() => {
  const STEEL = [0.82, 0.85, 0.90, 1], WOOD = [0.50, 0.36, 0.20, 1], DARK = [0.38, 0.26, 0.15, 1],
    GOLD = [0.78, 0.62, 0.25, 1], RED = [0.75, 0.20, 0.20, 1], STRING = [0.92, 0.92, 0.85, 1];
  const colKey = c => c.map(v => v.toFixed(2)).join(',');

  /* len/grip/offAt: tỉ lệ theo chiều cao nhân vật H (m). grip = khoảng từ đuôi
     vũ khí (y=0) tới điểm cầm; offAt = điểm tay phụ bám (từ đuôi). */
  const TYPES = {
    sword: { label: 'Kiếm', len: 0.45, grip: 0.035, gripAngle: 0, hands: 'R', handPreset: 'sword', offAt: null,
      note: 'Lưỡi thép + chuôi gỗ + chắn tay vàng; 1 tay phải, preset tay "Cầm kiếm".' },
    staff: { label: 'Gậy', len: 0.90, grip: 0.45, gripAngle: 0, hands: 'both', handPreset: 'staff', offAt: null,
      note: 'Gậy dài 2 đầu; 2 tay — điểm bám tay phụ tự chọn (điểm trên chuôi gần tay phụ nhất, xem bakeOffHand).' },
    spear: { label: 'Thương', len: 1.02, grip: 0.38, gripAngle: 0, hands: 'both', handPreset: 'staff', offAt: null,
      note: 'Thân dài + mũi thép; 2 tay (preset tay "Cầm gậy" — HAND2 chưa có preset thương riêng); điểm bám tay phụ tự chọn.' },
    dao: { label: 'Đao', len: 0.42, grip: 0.035, gripAngle: 15, hands: 'R', handPreset: 'sword', offAt: null,
      note: 'Lưỡi rộng, góc cầm mặc định 15° (lưỡi chúc về trước); 1 tay phải.' },
    bow: { label: 'Cung', len: 0.65, grip: 0.325, gripAngle: 0, hands: 'both', handPreset: 'staff', offAt: null,
      note: '2 tay: tay chính cầm giữa cung, tay phụ bám cành trên — điểm bám tay phụ tự chọn (điểm trên chuôi gần tay phụ nhất, xem bakeOffHand).' },
    axe: { label: 'Rìu', len: 0.40, grip: 0.05, gripAngle: 0, hands: 'R', handPreset: 'sword', offAt: null,
      note: 'Cán gỗ + đầu rìu thép; 1 tay phải (preset tay "Cầm kiếm" — HAND2 chưa có preset rìu riêng).' },
    fan: { label: 'Quạt', len: 0.22, grip: 0.02, gripAngle: 0, hands: 'R', handPreset: 'pinch', offAt: null,
      note: 'Quạt xếp: 5 nan xòe + mặt quạt đỏ; cầm kẹp bằng preset tay "Kẹp (cái + trỏ)".' },
    con: { label: 'Côn ngắn', len: 0.35, grip: 0.12, gripAngle: 0, hands: 'R', handPreset: 'staff', offAt: null,
      note: 'Côn ngắn 2 đầu hơi to; 1 tay phải, preset tay "Cầm gậy".' },
  };
  const typeDef = t => TYPES[t] || null;
  function types() {
    return Object.entries(TYPES).map(([key, d]) => ({ key, label: d.label, len: d.len, grip: d.grip,
      gripAngle: d.gripAngle, hands: d.hands, handPreset: d.handPreset, offAt: d.offAt, note: d.note,
      handPresetLabel: (typeof HAND2 !== 'undefined' && HAND2.PRESETS[d.handPreset]) ? HAND2.PRESETS[d.handPreset].label : d.handPreset }));
  }

  /* ---------------- dựng hình: tam giác mặt phẳng, y = dọc vũ khí (0 = đuôi) ---------------- */
  function newGeom() { const g = new Map(); // colorKey -> {color, P:[], N:[], I:[]}
    const grp = c => { const k = colKey(c); if (!g.has(k)) g.set(k, { color: c.slice(), P: [], N: [], I: [] }); return g.get(k); };
    const tri = (c, a, b, d) => { const G = grp(c); const n = M.norm(M.cross(M.sub(b, a), M.sub(d, a)));
      const base = G.P.length / 3; for (const p of [a, b, d]) { G.P.push(p[0], p[1], p[2]); G.N.push(n[0], n[1], n[2]); } G.I.push(base, base + 1, base + 2); };
    const rotPt = (p, c0, axis, deg) => deg ? M.add(c0, M.m3v(M.axisAngle(axis, deg * M.D2R), M.sub(p, c0))) : p.slice();
    // hộp tâm c, kích thước s (theo x/y/z vũ khí); rot: {axis, deg} quanh tâm
    const box = (c, ctr, s, rot) => { const [sx, sy, sz] = [s[0] / 2, s[1] / 2, s[2] / 2];
      const cs = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]
        .map(q => rotPt([ctr[0] + q[0] * sx, ctr[1] + q[1] * sy, ctr[2] + q[2] * sz], ctr, rot ? rot.axis : [0, 0, 1], rot ? rot.deg : 0));
      const F = [[0, 1, 2, 3], [4, 6, 5, 7], [0, 4, 5, 1], [2, 6, 7, 3], [0, 3, 7, 4], [1, 5, 6, 2]];
      for (const [a, b, d, e] of F) { tri(c, cs[a], cs[b], cs[d]); tri(c, cs[a], cs[d], cs[e]); } };
    // lăng trụ dọc y: tâm (cx,cy,cz), bán kính r, dài len, n cạnh
    const prism = (c, cx, cy, cz, r, len, n = 8) => { const y0 = cy - len / 2, y1 = cy + len / 2;
      const ring = y => Array.from({ length: n }, (_, i) => { const a = 2 * Math.PI * i / n; return [cx + r * Math.cos(a), y, cz + r * Math.sin(a)]; });
      const r0 = ring(y0), r1 = ring(y1);
      for (let i = 0; i < n; i++) { const j = (i + 1) % n;
        tri(c, r0[i], r1[i], r1[j]); tri(c, r0[i], r1[j], r0[j]);
        tri(c, [cx, y1, cz], r1[j], r1[i]); tri(c, [cx, y0, cz], r0[i], r0[j]); } };
    // chóp 4 mặt: đáy vuông tâm (cx,cy,cz) nửa cạnh h, đỉnh ở cy+len
    const pyramid = (c, cx, cy, cz, h, len) => { const tip = [cx, cy + len, cz];
      const b = [[cx - h, cy, cz - h], [cx + h, cy, cz - h], [cx + h, cy, cz + h], [cx - h, cy, cz + h]];
      for (let i = 0; i < 4; i++) tri(c, b[i], b[(i + 1) % 4], tip);
      tri(c, b[0], b[2], b[1]); tri(c, b[0], b[3], b[2]); };
    return { tri, box, prism, pyramid, groups: g };
  }
  /* dựng các part của 1 loại vũ khí (toạ độ vũ khí, đơn vị m, đã nhân H) */
  function buildParts(type, H) {
    const u = v => v * H, g = newGeom();
    const S = (f) => u(f);
    if (type === 'sword') {
      g.box(DARK, [0, S(0.006), 0], [S(0.02), S(0.012), S(0.024)]);                    // núm đuôi
      g.box(DARK, [0, S(0.036), 0], [S(0.016), S(0.048), S(0.02)]);                    // chuôi
      g.box(GOLD, [0, S(0.065), 0], [S(0.11), S(0.01), S(0.025)]);                     // chắn tay
      g.box(STEEL, [0, S(0.235), 0], [S(0.035), S(0.34), S(0.008)]);                   // lưỡi
      g.pyramid(STEEL, 0, S(0.405), 0, S(0.0175), S(0.045));                            // mũi kiếm
    } else if (type === 'staff') {
      g.prism(WOOD, 0, S(0.45), 0, S(0.014), S(0.9), 8);
      g.box(DARK, [0, S(0.01), 0], [S(0.03), S(0.02), S(0.03)]);
      g.box(DARK, [0, S(0.89), 0], [S(0.03), S(0.02), S(0.03)]);
    } else if (type === 'spear') {
      g.prism(WOOD, 0, S(0.46), 0, S(0.013), S(0.92), 8);
      g.box(DARK, [0, S(0.01), 0], [S(0.028), S(0.02), S(0.028)]);
      g.box(GOLD, [0, S(0.92), 0], [S(0.05), S(0.015), S(0.05)]);
      g.pyramid(STEEL, 0, S(0.9275), 0, S(0.02), S(0.0925));                            // mũi thương
    } else if (type === 'dao') {
      g.box(DARK, [0, S(0.006), 0], [S(0.02), S(0.012), S(0.024)]);
      g.box(DARK, [0, S(0.036), 0], [S(0.017), S(0.048), S(0.021)]);
      g.box(GOLD, [0, S(0.063), 0], [S(0.08), S(0.01), S(0.026)]);
      g.box(STEEL, [0, S(0.215), 0], [S(0.055), S(0.30), S(0.01)]);                     // lưỡi rộng
      g.pyramid(STEEL, 0, S(0.365), 0, S(0.0275), S(0.055));
    } else if (type === 'bow') {
      g.box(WOOD, [0, S(0.325), 0], [S(0.02), S(0.09), S(0.024)]);                       // tay cầm
      g.box(WOOD, [S(0.039), S(0.485), 0], [S(0.016), S(0.32), S(0.02)], { axis: [0, 0, 1], deg: -14 }); // cành trên (đầu tới ~0,64×H)
      g.box(WOOD, [S(0.039), S(0.165), 0], [S(0.016), S(0.32), S(0.02)], { axis: [0, 0, 1], deg: 14 });  // cành dưới (đuôi tới ~0,01×H)
      g.box(STRING, [S(0.062), S(0.325), 0], [S(0.004), S(0.60), S(0.004)]);             // dây cung
    } else if (type === 'axe') {
      g.prism(WOOD, 0, S(0.18), 0, S(0.013), S(0.36), 8);
      g.box(DARK, [0, S(0.01), 0], [S(0.028), S(0.02), S(0.028)]);
      g.box(STEEL, [S(0.055), S(0.345), 0], [S(0.13), S(0.09), S(0.02)]);                // lưỡi rìu
      g.box(DARK, [S(-0.02), S(0.345), 0], [S(0.04), S(0.06), S(0.024)]);                // gáy rìu
    } else if (type === 'fan') {
      g.box(DARK, [0, S(0.025), 0], [S(0.014), S(0.05), S(0.018)]);                      // cán quạt
      for (let i = -2; i <= 2; i++) g.box(WOOD, [Math.sin(i * 0.35) * S(0.08), S(0.135), 0], [S(0.008), S(0.18), S(0.006)], { axis: [0, 0, 1], deg: i * 20 });
      g.box(RED, [0, S(0.135), 0], [S(0.17), S(0.17), S(0.005)]);                         // mặt quạt (tới 0,22×H)
    } else if (type === 'con') {
      g.prism(WOOD, 0, S(0.175), 0, S(0.012), S(0.35), 8);
      g.box(DARK, [0, S(0.015), 0], [S(0.026), S(0.03), S(0.026)]);
      g.box(DARK, [0, S(0.335), 0], [S(0.026), S(0.03), S(0.026)]);
    } else throw new Error('Loại vũ khí không có: ' + type);
    return g.groups;
  }
  /* khung đặt vũ khí ở tư thế nghỉ: gốc = điểm cầm (world), Y = hướng lưỡi,
     X = ngang lòng bàn tay, Z = X×Y. f = hướng cẳng tay→bàn tay lúc nghỉ. */
  function gripFrame(sc, side) {
    const R = SK.roles(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1;
    const hj = R['hand_' + side], el = R['lowerarm_' + side];
    if (hj == null) return { ok: false, missing: ['thiếu xương bàn tay ' + (side === 'L' ? 'trái' : 'phải')] };
    const hand = M.m4pos(W[hj]);
    const f = el != null ? M.norm(M.sub(hand, M.m4pos(W[el]))) : [0, 0, 1];
    const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F));
    // tay dang ngang (T-pose): f ≈ ±lat → X lấy hướng nhìn, tránh suy biến
    const X0 = Math.abs(M.dot(f, lat)) > 0.9 ? F : lat;
    const Y = f, Z = M.norm(M.cross(X0, Y)), X = M.norm(M.cross(Y, Z));
    return { ok: true, hand, f, X, Y, Z, H, handJoint: hj, handK: sc.joints.indexOf(hj) };
  }
  /* đặt mesh vũ khí (toạ độ vũ khí, gốc y=0 đuôi, grip ở y=grip) vào world nghỉ.
     gripAngle: nghiêng lưỡi trong mặt phẳng bàn tay (quanh Z cục bộ — vd đao 15°).
     tiltDeg (pitch): nghiêng vũ khí trong mặt phẳng đứng (quanh X cục bộ =
     ngang lòng bàn tay) — dùng để dựng gậy gần thẳng đứng khi cầm 2 tay.
     Hai góc xoay quanh 2 trục khác nhau, không thay thế nhau. */
  function placeGroups(sc, groups, frame, gripM, gripAngleDeg, tiltDeg) {
    const gripLocal = [0, gripM, 0];
    const Rg = M.axisAngle(frame.X, (gripAngleDeg || 0) * M.D2R);
    const Rp = M.axisAngle([1, 0, 0], (tiltDeg || 0) * M.D2R); // pitch quanh X cục bộ
    const gripWorld = M.add(frame.hand, M.scl(frame.f, 0.02 * frame.H)); // điểm cầm hơi về phía ngón tay
    const R = M.m3cols(frame.X, frame.Y, frame.Z);
    const out = [];
    for (const [, G] of groups) {
      const nv = G.P.length / 3, P = new Float32Array(nv * 3), N = new Float32Array(nv * 3);
      for (let v = 0; v < nv; v++) {
        const lv = [G.P[v * 3], G.P[v * 3 + 1], G.P[v * 3 + 2]];
        const rv = M.add(gripLocal, M.m3v(Rg, M.m3v(Rp, M.sub(lv, gripLocal)))); // pitch rồi cant, quanh điểm cầm
        const w = M.add(gripWorld, M.m3v(R, M.sub(rv, gripLocal)));
        P.set(w, v * 3);
        const n = M.m3v(R, M.m3v(Rg, M.m3v(Rp, [G.N[v * 3], G.N[v * 3 + 1], G.N[v * 3 + 2]])));
        N.set(M.norm(n), v * 3);
      }
      out.push({ color: G.color, pos: P, nrm: N, idx: Uint32Array.from(G.I) });
    }
    const tipLocal = M.add(gripLocal, M.m3v(Rg, M.m3v(Rp, [0, (frame.lenM - gripM), 0])));
    const tipWorld = M.add(gripWorld, M.m3v(R, M.sub(tipLocal, gripLocal)));
    const buttLocal = M.add(gripLocal, M.m3v(Rg, M.m3v(Rp, [0, -gripM, 0])));
    const buttWorld = M.add(gripWorld, M.m3v(R, M.sub(buttLocal, gripLocal)));
    return { meshes: out, gripWorld, tipWorld, buttWorld, dir: frame.Y.slice() };
  }
  /* điểm trên chuôi ở khoảng s (m, từ đuôi) lúc nghỉ — trục thật = mũi−đuôi
     (đã gồm góc cầm), không dùng hướng cẳng tay thô. */
  const shaftPointRest = (st, s) => M.add(st.gripWorld, M.scl(M.norm(M.sub(st.tipWorld, st.buttWorld)), s - st.gripM));

  /* ---------------- trạng thái theo scene ---------------- */
  function st(sc) { if (!sc.weapons) sc.weapons = { attached: null, attached2: null, trail: false, slash: false, stashed: null, lastAutoGen: null }; return sc.weapons; }
  /* 2 vũ khí cùng lúc: attached = vũ khí chính, attached2 = vũ khí tay còn lại.
     attach() gắn vào slot trống (không tháo vũ khí tay kia); gắn đè cùng tay
     hoặc gắn loại 2 tay thì tháo vũ khí cũ chiếm tay đó trước. */
  function listAttached(sc) { const S = st(sc); return [S.attached, S.attached2].filter(Boolean); }
  const otherSide = s => s === 'L' ? 'R' : 'L';

  /* ---------------- gắn / tháo / đổi tay ---------------- */
  function attach(sc, type, o = {}) {
    const def = o.def || typeDef(type);
    if (!def) return { ok: false, missing: ['loại vũ khí không có: ' + type] };
    const H = SK.height(sc).h || 1;
    const lenM = (o.lenM ?? def.len * H) * (o.scale ?? 1);
    const gripM = o.gripM ?? def.grip * H;
    const gripAngle = o.gripAngle ?? def.gripAngle ?? 0;
    const tiltDeg = o.tiltDeg ?? def.tiltDeg ?? 0; // pitch quanh X cục bộ (dựng gậy đứng)
    const wantBoth = o.hand === 'both' || (o.hand == null && def.hands === 'both');
    const side = wantBoth ? (o.primary || 'R') : (o.hand || def.hands || 'R');
    if (side !== 'L' && side !== 'R') return { ok: false, missing: ['tay cầm phải là L / R / both, nhận: ' + side] };
    const frame = gripFrame(sc, side);
    if (!frame.ok) return { ok: false, missing: frame.missing };
    frame.lenM = lenM;
    if (gripM < 0 || gripM > lenM) return { ok: false, missing: [`điểm cầm ${gripM.toFixed(3)} m ngoài vũ khí dài ${lenM.toFixed(3)} m`] };
    // chọn slot: vũ khí 2 tay chiếm cả 2 tay → tháo hết cũ trước; vũ khí 1 tay
    // vào tay còn trống → slot thứ 2 (giữ vũ khí tay kia); gắn đè cùng tay → tháo cũ
    const S0 = st(sc); let slot = 'primary';
    if (S0.attached) {
      if (wantBoth || S0.attached.both) { detach(sc, { keepDef: true }); if (st(sc).attached2) detach(sc, { slot: 'second', keepDef: true }); }
      else if (S0.attached.side === side) detach(sc, { keepDef: true });
      else { slot = 'second'; if (S0.attached2) detach(sc, { slot: 'second', keepDef: true }); }
    }
    let groups;
    if (o.groups) groups = o.groups;
    else { try { groups = buildParts(type, lenM / def.len); } catch (e) { return { ok: false, missing: [e.message] }; } }
    // buildParts nhận H rồi nhân tỉ lệ — ở đây truyền H' = lenM/def.len để dài đúng lenM
    const placed = placeGroups(sc, groups, frame, gripM, gripAngle, tiltDeg);
    const meshes = [];
    placed.meshes.forEach((m, i) => {
      const nv = m.pos.length / 3, jnt = new Uint16Array(nv * 4), wgt = new Float32Array(nv * 4);
      for (let v = 0; v < nv; v++) { jnt[v * 4] = frame.handK; wgt[v * 4] = 1; }
      const mesh = { name: `Weapon_${type}_${i === 0 ? 'blade' : 'part' + i}`, pos: m.pos, nrm: m.nrm, uv: null,
        jnt, wgt, idx: m.idx, color: m.color, image: null, rigidTo: frame.handK };
      sc.meshes.push(mesh); meshes.push(mesh);
    });
    // xương vũ khí (để BVH mang theo): Weapon_<tay> ở điểm cầm, _End ở mũi
    let bone = null, boneEnd = null;
    if (o.addBone !== false && typeof ADV !== 'undefined') {
      const nm = (b, s) => { const pre = sc.nodes.length && /^mixamorig:/.test(sc.nodes[sc.joints[0]].name) ? 'mixamorig:' : '';
        const S2 = s === 'L' ? 'Left' : 'Right'; let n = pre + S2 + b; while (sc.nodes.some(x => x.name === n)) n += '_'; return n; };
      bone = ADV.addBone(sc, frame.handJoint, nm('Weapon', side), placed.gripWorld);
      boneEnd = ADV.addBone(sc, bone, nm('Weapon_End', side), placed.tipWorld);
      const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j]));
      sc.restVer = (sc.restVer || 0) + 1;
    }
    const att = { type, label: def.label, side, both: wantBoth, offSide: wantBoth ? otherSide(side) : null,
      lenM, gripM, gripAngle, tiltDeg, scale: o.scale ?? 1, handPreset: def.handPreset,
      offAtM: o.offAtM ?? (def.offAt != null ? def.offAt * H : null),
      groups, // giữ mesh đã dựng/nhập để setGripAngle/setTiltAngle/đổi tay dựng lại đúng mesh đó
      handJoint: frame.handJoint, handK: frame.handK, gripWorld: placed.gripWorld,
      tipWorld: placed.tipWorld, buttWorld: placed.buttWorld, dir: placed.dir,
      meshes, bone, boneEnd, imported: !!o.imported, def: { ...def, len: lenM / H, grip: gripM / H } };
    if (slot === 'second') st(sc).attached2 = att; else st(sc).attached = att;
    return { ok: true, ...att, slot, verts: meshes.reduce((s, m) => s + m.pos.length / 3, 0), meshCount: meshes.length };
  }
  /* tháo (cất): gỡ mesh + xương vũ khí khỏi scene, giữ định nghĩa để gắn lại.
     o.slot='second' hoặc o.hand → tháo vũ khí ở tay đó; mặc định tháo vũ khí chính. */
  function detach(sc, o = {}) {
    const S = st(sc); let att = null;
    if (o.slot === 'second') att = S.attached2;
    else if (o.hand) att = (S.attached && S.attached.side === o.hand) ? S.attached : (S.attached2 && S.attached2.side === o.hand) ? S.attached2 : null;
    else att = S.attached;
    if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào' + (o.hand ? ' ở tay ' + (o.hand === 'L' ? 'trái' : 'phải') : '')] };
    for (const m of att.meshes) { const i = sc.meshes.indexOf(m); if (i >= 0) sc.meshes.splice(i, 1); }
    if (att.bone != null && typeof ADV !== 'undefined') {
      try { ADV.removeBones(sc, [sc.nodes[att.bone].name]); } catch (e) { /* xương đã mất trước đó */ }
    }
    if (att === S.attached) S.attached = null; else S.attached2 = null;
    if (o.keepDef !== false) S.stashed = { type: att.type, side: att.side, both: att.both, lenM: att.lenM, gripM: att.gripM, gripAngle: att.gripAngle, tiltDeg: att.tiltDeg ?? 0, scale: att.scale, offAtM: att.offAtM, imported: att.imported, def: att.def, groups: att.groups };
    return { ok: true, type: att.type, side: att.side, stashed: !!S.stashed };
  }
  function detachAll(sc, o = {}) { const r1 = detach(sc, o); const r2 = st(sc).attached2 ? detach(sc, { ...o, slot: 'second' }) : null; return { ok: r1.ok || !!(r2 && r2.ok), detached: [r1, r2].filter(r => r && r.ok).map(r => r.type) }; }
  function reattach(sc, o = {}) {
    const S = st(sc);
    if (S.attached) return { ok: false, missing: ['đang gắn vũ khí ' + S.attached.type + ' — tháo trước'] };
    const d = S.stashed; if (!d) return { ok: false, missing: ['không có vũ khí đã cất để gắn lại'] };
    return attach(sc, d.type, { ...d, ...o, def: d.def });
  }
  function switchHand(sc, newSide, o = {}) {
    const S = st(sc), att = o.hand ? ((S.attached && S.attached.side === o.hand) ? S.attached : (S.attached2 && S.attached2.side === o.hand) ? S.attached2 : null) : S.attached;
    if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const ns = newSide === 'both' ? att.side : newSide;
    if (ns !== 'L' && ns !== 'R') return { ok: false, missing: ['tay mới phải là L / R, nhận: ' + newSide] };
    if (ns === att.side && newSide !== 'both') return { ok: true, side: ns, changed: false, note: 'đã ở tay này rồi' };
    const keep = { type: att.type, side: ns, both: newSide === 'both' ? true : att.both, lenM: att.lenM, gripM: att.gripM, gripAngle: att.gripAngle, tiltDeg: att.tiltDeg ?? 0, scale: att.scale, offAtM: att.offAtM, def: att.def, groups: att.groups };
    detach(sc, { hand: att.side, keepDef: false });
    const r = attach(sc, keep.type, keep);
    return { ...r, changed: true, from: att.side, to: ns };
  }
  /* chỉnh điểm cầm / góc cầm (m, độ): dựng lại mesh + xương vũ khí, giữ loại + tay.
     o.hand → chỉnh vũ khí ở tay đó (mặc định vũ khí chính). */
  function setGripPoint(sc, gripM, o = {}) {
    const S = st(sc), att = o.hand ? ((S.attached && S.attached.side === o.hand) ? S.attached : (S.attached2 && S.attached2.side === o.hand) ? S.attached2 : null) : S.attached;
    if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    if (!(gripM >= 0 && gripM <= att.lenM)) return { ok: false, missing: [`điểm cầm ${gripM} m ngoài vũ khí dài ${att.lenM.toFixed(3)} m`] };
    const keep = { type: att.type, side: att.side, both: att.both, lenM: att.lenM, gripM, gripAngle: att.gripAngle, scale: att.scale, offAtM: att.offAtM, def: att.def, groups: att.groups };
    detach(sc, { hand: att.side, keepDef: false }); return attach(sc, keep.type, keep);
  }
  function setGripAngle(sc, deg, o = {}) {
    const S = st(sc), att = o.hand ? ((S.attached && S.attached.side === o.hand) ? S.attached : (S.attached2 && S.attached2.side === o.hand) ? S.attached2 : null) : S.attached;
    if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const keep = { type: att.type, side: att.side, both: att.both, lenM: att.lenM, gripM: att.gripM, gripAngle: deg, scale: att.scale, offAtM: att.offAtM, def: att.def, groups: att.groups };
    detach(sc, { hand: att.side, keepDef: false }); return attach(sc, keep.type, keep);
  }
  /* chỉnh góc nghiêng vũ khí (pitch quanh X cục bộ, độ): dựng lại mesh + xương */
  function setTiltAngle(sc, deg, o = {}) {
    const S = st(sc), att = o.hand ? ((S.attached && S.attached.side === o.hand) ? S.attached : (S.attached2 && S.attached2.side === o.hand) ? S.attached2 : null) : S.attached;
    if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const keep = { type: att.type, side: att.side, both: att.both, lenM: att.lenM, gripM: att.gripM, gripAngle: att.gripAngle, tiltDeg: deg, scale: att.scale, offAtM: att.offAtM, def: att.def, groups: att.groups };
    detach(sc, { hand: att.side, keepDef: false }); return attach(sc, keep.type, keep);
  }
  function setScale(sc, scale, o = {}) {
    const S = st(sc), att = o.hand ? ((S.attached && S.attached.side === o.hand) ? S.attached : (S.attached2 && S.attached2.side === o.hand) ? S.attached2 : null) : S.attached;
    if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    if (!(scale > 0.2 && scale < 3)) return { ok: false, missing: ['tỉ lệ phải trong 0,2–3, nhận: ' + scale] };
    const keep = { type: att.type, side: att.side, both: att.both, lenM: att.lenM, gripM: att.gripM, gripAngle: att.gripAngle, scale, offAtM: att.offAtM, def: att.def, groups: att.groups };
    detach(sc, { hand: att.side, keepDef: false }); return attach(sc, keep.type, keep);
  }

  /* ---------------- kiểu tay nối HAND2 ---------------- */
  function applyGripPreset(p, side, o = {}) {
    if (typeof HAND2 === 'undefined') return { ok: false, missing: ['HAND2 chưa nạp'] };
    const att = st(p.sc).attached; const name = o.preset || (att && att.handPreset) || 'sword';
    return HAND2.applyPreset(p, side || (att ? att.side : 'R'), name, o);
  }
  /* nướng kiểu tay cầm vào mọi frame của clip (tay chính + tay phụ nếu 2 tay) */
  function bakeGripToClip(sc, anim, o = {}) {
    if (typeof HAND2 === 'undefined') return { ok: false, missing: ['HAND2 chưa nạp'] };
    const att = st(sc).attached; if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const sides = att.both ? [att.side, att.offSide] : [att.side];
    const out = {};
    for (const s of sides) out[s] = HAND2.bakePresetToClip(sc, anim, s, att.handPreset, { grip: o.grip ?? 0.75 });
    return { ok: sides.every(s => out[s].ok), frames: anim.n, sides, detail: out };
  }

  /* ---------------- đo: vũ khí theo tay từng frame ---------------- */
  /* S_tay = W_tay(pose)·IBM_tay: biến điểm world-lúc-nghỉ → world lúc pose.
     slip = |rel_k − rel_0| (rel = điểm cầm trong hệ xương tay): vũ khí gắn cứng
     đúng thì slip ≈ 0 (sai số float); absDist = khoảng cách điểm cầm–khớp tay
     (hằng số do đặt grip hơi lệch về phía ngón, chỉ để tham chiếu). */
  function gripWorldAt(sc, att, W) {
    const S = M.m4mul(W[att.handJoint], sc.ibm[att.handK]);
    return { grip: M.m4pt(S, att.gripWorld), tip: M.m4pt(S, att.tipWorld), butt: M.m4pt(S, att.buttWorld), S };
  }
  function measureGripAll(sc, anim, o = {}) {
    const att = o.att || st(sc).attached; if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const R = SK.roles(sc), W0 = SK.worldRest(sc);
    const rel0 = M.m4pt(M.m4inv(W0[att.handJoint]), att.gripWorld);
    const rows = []; let maxSlip = 0, sumSlip = 0, maxAbs = 0;
    for (let k = 0; k < anim.n; k++) {
      const W = POSE.world(POSE.sample(sc, anim, k));
      const g = gripWorldAt(sc, att, W);
      const rel = M.m4pt(M.m4inv(W[att.handJoint]), g.grip);
      const slip = M.dist(rel, rel0) * 1000;
      const abs = M.dist(g.grip, M.m4pos(W[att.handJoint])) * 1000;
      maxSlip = Math.max(maxSlip, slip); sumSlip += slip; maxAbs = Math.max(maxAbs, abs);
      rows.push({ k, slipMm: +slip.toFixed(4), absMm: +abs.toFixed(1), grip: g.grip.map(v => +v.toFixed(4)), tip: g.tip.map(v => +v.toFixed(4)) });
    }
    return { ok: maxSlip <= 2, frames: anim.n, maxSlipMm: +maxSlip.toFixed(4), meanSlipMm: +(sumSlip / anim.n).toFixed(4),
      maxAbsMm: +maxAbs.toFixed(1), absMm: +(M.dist(att.gripWorld, M.m4pos(W0[att.handJoint])) * 1000).toFixed(1), rows };
  }
  /* chuỗi tay đầy đủ: [vai (clavicle, nếu có), cánh tay, cẳng tay, bàn tay].
     Chuỗi 2 xương [cánh tay, cẳng tay, bàn tay] bỏ qua đoạn vai→cánh tay —
     trên hòa thượng đoạn này dài 0,21 m (khớp vai ở x=±0,12, khớp cánh tay
     ở x=±0,33) nên tầm với tính thiếu: tay phụ "không với tới" dù vai xoay
     được là với tới (tầm với tổng vai→tay 0,51 m thay vì 0,305 m). */
  function armChain(sc, side) {
    const R = SK.roles(sc), W0 = SK.worldRest(sc);
    const js = [];
    if (R['shoulder_' + side] != null) js.push(R['shoulder_' + side]);
    if (R['upperarm_' + side] != null) js.push(R['upperarm_' + side]);
    if (R['lowerarm_' + side] != null) js.push(R['lowerarm_' + side]);
    if (R['hand_' + side] != null) js.push(R['hand_' + side]);
    if (js.length < 3) return null;
    let len = 0;
    for (let i = 0; i < js.length - 1; i++) len += M.dist(M.m4pos(W0[js[i]]), M.m4pos(W0[js[i + 1]]));
    return { joints: js, root: js[0], end: js[js.length - 1], len };
  }
  /* giải tay về đích: 4 khớp thì FABRIK (vai xoay theo được), 3 khớp thì twoBone */
  function solveArm(p, ch, target, o = {}) {
    if (ch.joints.length >= 4) return POSE.fabrik(p, ch.joints, target, { keepEnd: o.keepEnd ?? true, iters: o.iters ?? 30 });
    return POSE.twoBone(p, ...ch.joints, target, POSE.poleOf(POSE.world(p), POSE.chainsOf(p.sc)['arm' + (o.side || 'R')], p.sc), { keepEnd: o.keepEnd ?? true });
  }
  /* chọn điểm bám tay phụ: điểm trên chuôi (quanh điểm cầm chính ±0,28×H) gần
     VAI phụ nhất ở frame giữa clip — đo từ vai (gốc của tầm với, gồm cả đoạn
     vai→cánh tay), không đo từ tay (tay đang ở tư thế clip cũ, chưa IK). */
  function selectOffAt(sc, att, anim) {
    const R = SK.roles(sc), offJ = R['hand_' + att.offSide];
    if (offJ == null) return null;
    const offCh = armChain(sc, att.offSide);
    const offRoot = offCh ? offCh.root : (R['shoulder_' + att.offSide] || R['upperarm_' + att.offSide]);
    const H = SK.height(sc).h || 1;
    const kRef = Math.floor((anim.n - 1) / 2);
    const W = POSE.world(POSE.sample(sc, anim, kRef));
    const g = gripWorldAt(sc, att, W);
    const offW = offRoot != null ? M.m4pos(W[offRoot]) : M.m4pos(W[offJ]);
    let best = null, bestD = Infinity;
    const lo = Math.max(0.02, att.gripM - 0.28 * H), hi = Math.min(att.lenM - 0.02, att.gripM + 0.28 * H);
    for (let s = lo; s <= hi; s += 0.005) {
      const d = M.dist(M.m4pt(g.S, shaftPointRest(att, s)), offW);
      if (d < bestD) { bestD = d; best = s; }
    }
    return best == null ? null : { offAtM: +best.toFixed(3), distMm: +(bestD * 1000).toFixed(1), kRef };
  }
  /* tay phụ – chuôi (mm): khoảng cách khớp tay phụ tới điểm chuôi đã chọn */
  function measureOffHand(sc, anim, o = {}) {
    const att = st(sc).attached; if (!att || !att.both) return { ok: false, missing: ['không phải vũ khí 2 tay'] };
    const R = SK.roles(sc), offJ = R['hand_' + att.offSide];
    if (offJ == null) return { ok: false, missing: ['thiếu xương bàn tay ' + att.offSide] };
    const s = o.offAtM ?? att.offAtM ?? (selectOffAt(sc, att, anim) || {}).offAtM;
    if (s == null) return { ok: false, missing: ['không chọn được điểm bám tay phụ'] };
    const shaftRest = shaftPointRest(att, s);
    const rows = []; let mx = 0, sum = 0;
    for (let k = 0; k < anim.n; k++) {
      const W = POSE.world(POSE.sample(sc, anim, k));
      const g = gripWorldAt(sc, att, W);
      const shaftW = M.m4pt(g.S, shaftRest);
      const e = M.dist(M.m4pos(W[offJ]), shaftW) * 1000;
      mx = Math.max(mx, e); sum += e;
      rows.push({ k, errMm: +e.toFixed(1), offHand: M.m4pos(W[offJ]).map(v => +v.toFixed(3)), shaft: shaftW.map(v => +v.toFixed(3)) });
    }
    return { ok: mx <= 15, frames: anim.n, maxErrMm: +mx.toFixed(1), meanErrMm: +(sum / anim.n).toFixed(1), offAtM: +s.toFixed(3), rows };
  }
  /* nướng tay phụ bám chuôi vào clip: mỗi frame giải tay phụ (chuỗi 4 khớp
     gồm vai → FABRIK) về điểm chuôi. Điểm bám tự chọn ở frame giữa
     (selectOffAt) rồi cố định cả clip — tay cầm thật không trượt dọc chuôi. */
  function bakeOffHand(sc, anim, o = {}) {
    const att = st(sc).attached; if (!att || !att.both) return { ok: false, missing: ['không phải vũ khí 2 tay'] };
    const ch = armChain(sc, att.offSide);
    if (!ch) return { ok: false, missing: ['không có chuỗi tay ' + att.offSide + ' để giải IK'] };
    const sel = selectOffAt(sc, att, anim);
    if (!sel) return { ok: false, missing: ['không chọn được điểm bám tay phụ'] };
    const s = o.offAtM ?? att.offAtM ?? sel.offAtM;
    att.offAtM = s; // chốt điểm bám đã chọn vào trạng thái vũ khí
    const shaftRest = shaftPointRest(att, s);
    IKFK2.applyClip(sc, anim, p => {
      if (typeof HAND2 !== 'undefined') HAND2.applyPreset(p, att.offSide, att.handPreset, { grip: o.grip ?? 0.75 });
      const W = POSE.world(p);
      const g = gripWorldAt(sc, att, W);
      const target = M.m4pt(g.S, shaftRest);
      solveArm(p, ch, target, { keepEnd: true, side: att.offSide });
    }, sc.joints);
    const m = measureOffHand(sc, anim, { offAtM: s });
    return { ok: m.ok, frames: anim.n, offAtM: +s.toFixed(3), nearestMm: sel.distMm, maxErrMm: m.maxErrMm, meanErrMm: m.meanErrMm, missing: m.ok ? [] : [`tay phụ lệch chuôi tối đa ${m.maxErrMm} mm (> 15 mm)`] };
  }
  /* sao chép clip (không đụng clip gốc) */
  function cloneAnim(anim, name) {
    const tracks = new Map();
    for (const [j, tr] of anim.tracks) tracks.set(j, { r: tr.r ? tr.r.slice() : undefined, t: tr.t ? tr.t.slice() : undefined });
    return { name: name || (anim.name + '_copy'), fps: anim.fps, n: anim.n, tracks };
  }
  /* Tư thế cầm 2 tay: TÌM đích tay chính bằng lưới ứng viên rồi chấm điểm.
     Đích phải ở giữa ngực, trước thân (cách 2 vai đều trong tầm với) — đích
     sát vai chính như bản đầu (cách vai phụ 0,48 m > dài tay 0,305 m) khiến
     tay phụ không bao giờ với tới (đã đo: 594 mm từ vai phụ). Mỗi ứng viên:
     giải twoBone tay chính trên pose thử (frame giữa) rồi đo (a) điểm chuôi
     gần vai phụ nhất có trong tầm với không, (b) khoảng trống nhỏ nhất của
     chuôi tới thân (clearanceAt). Chọn điểm thấp nhất; trả về clip MỚI,
     clip gốc không đổi. */
  function poseTwoHandCarry(sc, anim, o = {}) {
    let att = st(sc).attached; if (!att || !att.both) return { ok: false, missing: ['không phải vũ khí 2 tay'] };
    const R = SK.roles(sc);
    const ch = armChain(sc, att.side), chOff = armChain(sc, att.offSide);
    if (!ch || !chOff) return { ok: false, missing: ['không có chuỗi tay để giải IK'] };
    const out = cloneAnim(anim, (anim.name || 'Clip') + '_2Tay');
    const W0 = SK.worldRest(sc), H = SK.height(sc).h || 1, F = POSE.frontOf(sc);
    const lat = M.norm(M.cross([0, 1, 0], F));
    const sho = M.m4pos(W0[ch.root]), shoOff = M.m4pos(W0[chOff.root]);
    const mid = M.lerp3(sho, shoOff, 0.5);
    const L = ch.len, Loff = chOff.len; // tầm với tổng vai→tay (gồm đoạn vai→cánh tay)
    const sg = att.side === 'L' ? 1 : -1; // +lat = phía tay chính
    const prof = bodyProfile(sc);
    const kRef = Math.floor((anim.n - 1) / 2);
    const hipsRest = M.m4pos(W0[R.hips]);
    // Nghiêng gậy (pitch quanh X cục bộ của tay): gậy cầm ngang thì đuôi đâm
    // ngược vào thân; gậy gần thẳng đứng (chống gậy như hòa thượng đi đường)
    // thì thân gậy ở trước ngực, ngoài áo cà sa. Thử 0/±30/±60/±80°.
    // TRỤC NGHIÊNG phải là trục X cục bộ của tay ở tư thế thử: khi áp dụng,
    // setTiltAngle xoay quanh X lúc nghỉ, tức quanh X_tay ở tư thế đó — dự
    // báo xoay quanh trục khác sẽ chọn sai dấu (từng làm gậy lật ngược, đuôi
    // đâm lên xuyên mũ). Vũ khí nhập cũng nghiêng được (att.groups đã lưu
    // mesh nhập nên setTiltAngle dựng lại đúng mesh đó, không rơi về mẫu).
    const tilts = [0, 30, 60, 80, -30, -60, -80];
    const gf = gripFrame(sc, att.side);
    // Đánh giá ứng viên ở 5 frame (0, 1/4, 1/2, 3/4, cuối clip): thân/hông dời
    // theo clip nên khoảng trống ở frame giữa không đại diện cho cả clip
    // (frame xấu nhất của Walk nằm ở 1/4 chu kỳ, không phải đầu/giữa/cuối).
    const kFrames = [0, 0.25, 0.5, 0.75, 1].map(f => Math.min(anim.n - 1, Math.round(f * (anim.n - 1))));
    // GIAI ĐOẠN 1 — lọc thô 5 frame: khoảng trống dốc xuống rồi lên lại trong
    // vài frame (Walk: −11,5 mm ở k=25, trong khi k=19 là +13,4 và k=29 là
    // +5,9) nên lấy mẫu thưa có thể bỏ sót đáy; giai đoạn 2 kiểm lại top-5
    // bằng TOÀN BỘ frame rồi mới chọn.
    const cands = [];
    for (const f of [0.06, 0.10, 0.14, 0.20]) for (const u of [-0.16, -0.10, -0.03, 0.05]) for (const sd of [-0.12, -0.08, 0, 0.08, 0.12]) {
      const target = M.add(M.add(M.add(mid, M.scl(F, f * H)), [0, u * H, 0]), M.scl(lat, sg * sd * H));
      if (M.dist(sho, target) > 0.9 * L) continue;
      // pose thử ở 5 frame: tay chính tới đích (FABRIK cả vai)
      const trials = [];
      for (const kf of kFrames) {
        const p = POSE.sample(sc, out, kf);
        solveArm(p, ch, target, { keepEnd: false, side: att.side });
        trials.push(POSE.world(p));
      }
      for (const tilt of tilts) {
        let minClear = Infinity, offBest = Infinity;
        for (const Wt of trials) {
          const g = gripWorldAt(sc, att, Wt);
          const hipDelta = M.sub(M.m4pos(Wt[R.hips]), hipsRest);
          // trục X của tay ở tư thế thử = xoay X lúc nghỉ theo delta xoay của
          // khớp tay (nghỉ → thử); trùng với trục setTiltAngle sẽ dùng khi áp
          const D = M.m3mul(M.m4rot3(Wt[att.handJoint]), M.m3T(M.m4rot3(W0[att.handJoint])));
          const Xt = M.norm(M.m3v(D, gf.ok ? gf.X : lat));
          const Rg = M.axisAngle(Xt, tilt * M.D2R);
          const tipT = M.add(g.grip, M.m3v(Rg, M.sub(g.tip, g.grip)));
          const buttT = M.add(g.grip, M.m3v(Rg, M.sub(g.butt, g.grip)));
          for (let i = 0; i <= 8; i++) {
            const s = M.lerp3(buttT, tipT, i / 8);
            if (prof) minClear = Math.min(minClear, clearanceAt(prof, M.sub(s, hipDelta)) * 1000);
            offBest = Math.min(offBest, M.dist(s, M.m4pos(Wt[chOff.root])) * 1000);
          }
        }
        const offExcess = Math.max(0, offBest - 0.95 * Loff * 1000);
        const pen = Math.max(0, -minClear);
        // biên an toàn nhỏ (dự báo đã đo 5 frame, chỉ còn sai số hồ sơ xấp xỉ)
        const score = pen * 100 + Math.max(0, 10 - minClear) * 5 + offExcess * 10 + offBest * 0.2 + M.dist(mid, target) * 100 + Math.abs(tilt) * 0.05;
        cands.push({ score, target, tilt, minClearMm: +minClear.toFixed(1), offBestMm: +offBest.toFixed(1), offExcessMm: +offExcess.toFixed(1), penMm: +pen.toFixed(1) });
      }
    }
    if (!cands.length) return { ok: false, missing: ['không tìm được đích cầm 2 tay trong tầm với'] };
    // GIAI ĐOẠN 2 — kiểm lại top-5 bằng toàn bộ frame: khoảng trống nhỏ nhất
    // theo MỌI frame + tầm với tay phụ theo frame XA NHẤT (mỗi frame tay phụ
    // bám điểm chuôi gần nhất, nên đích phải trong tầm với ở mọi frame).
    cands.sort((a, b) => a.score - b.score);
    let best = null;
    for (const cand of cands.slice(0, 5)) {
      let minClear = Infinity, offWorst = 0;
      for (let k = 0; k < anim.n; k++) {
        const p = POSE.sample(sc, out, k);
        solveArm(p, ch, cand.target, { keepEnd: false, side: att.side });
        const Wt = POSE.world(p);
        const g = gripWorldAt(sc, att, Wt);
        const hipDelta = M.sub(M.m4pos(Wt[R.hips]), hipsRest);
        const D = M.m3mul(M.m4rot3(Wt[att.handJoint]), M.m3T(M.m4rot3(W0[att.handJoint])));
        const Xt = M.norm(M.m3v(D, gf.ok ? gf.X : lat));
        const Rg = M.axisAngle(Xt, cand.tilt * M.D2R);
        const tipT = M.add(g.grip, M.m3v(Rg, M.sub(g.tip, g.grip)));
        const buttT = M.add(g.grip, M.m3v(Rg, M.sub(g.butt, g.grip)));
        let offFrame = Infinity;
        for (let i = 0; i <= 8; i++) {
          const s = M.lerp3(buttT, tipT, i / 8);
          if (prof) minClear = Math.min(minClear, clearanceAt(prof, M.sub(s, hipDelta)) * 1000);
          offFrame = Math.min(offFrame, M.dist(s, M.m4pos(Wt[chOff.root])) * 1000);
        }
        offWorst = Math.max(offWorst, offFrame);
      }
      // 0,95×L chỉ là ƯU TIÊN (khuỷu hơi cong cho tự nhiên) trong điểm chấm;
      // giới hạn CỨNG là dài tay vật lý Loff — tay phụ cần 518,5 mm trên tay
      // dài 543 mm (95,5%) vẫn với tới được, bake test kiểm thật sau đó.
      const offExcessPref = Math.max(0, offWorst - 0.95 * Loff * 1000);
      const offHard = Math.max(0, offWorst - Loff * 1000);
      const pen = Math.max(0, -minClear);
      const score = pen * 100 + Math.max(0, 10 - minClear) * 5 + offExcessPref * 10 + offWorst * 0.2 + M.dist(mid, cand.target) * 100 + Math.abs(cand.tilt) * 0.05;
      const full = { score, target: cand.target, tilt: cand.tilt, minClearMm: +minClear.toFixed(1), offBestMm: +offWorst.toFixed(1), offExcessMm: +offHard.toFixed(1), penMm: +pen.toFixed(1) };
      if (!best || full.score < best.score) best = full;
    }
    const target = best.target;
    if (best.tilt) { // áp góc nghiêng (pitch quanh X cục bộ) đã chọn vào vũ khí thật
      const r = setTiltAngle(sc, (att.tiltDeg ?? 0) + best.tilt);
      if (!r.ok) return { ok: false, missing: ['không áp được góc nghiêng: ' + (r.missing || []).join('; ')] };
      att = st(sc).attached; // attach mới → lấy lại trạng thái
    }
    for (let k = 0; k < out.n; k++) {
      const p = POSE.sample(sc, out, k);
      solveArm(p, ch, target, { keepEnd: false, side: att.side });
      POSE.writeFrame(out, k, p, ch.joints);
    }
    return { ok: best.penMm <= 0 && best.offExcessMm <= 0, anim: out, target: target.map(v => +v.toFixed(3)),
      tiltDeg: best.tilt, gripAngleDeg: att.gripAngle,
      reachMm: +(M.dist(sho, target) * 1000).toFixed(0), armLenMm: +(L * 1000).toFixed(0),
      predictedMinClearMm: best.minClearMm, predictedOffDistMm: best.offBestMm,
      missing: (best.penMm > 0 || best.offExcessMm > 0) ? [`đích tốt nhất vẫn ${best.penMm > 0 ? 'xuyên thân ' + (-best.minClearMm) + ' mm' : ''}${best.offExcessMm > 0 ? ' tay phụ ngoài tầm với ' + best.offExcessMm + ' mm' : ''}`] : [] };
  }
  /* Hồ sơ mặt cắt thân theo chiều cao: mỗi lát ngang (dày 0,05×H) giữ các đỉnh
     thân (weight trội thuộc thân, loại đỉnh tay) ở tư thế nghỉ. clearanceAt đo
     khoảng trống từ 1 điểm tới mặt thân THEO HƯỚNG từ trục ra điểm đó (support
     function): áo cà sa rộng bên hông (~0,43 m) nhưng hẹp trước–sau (~0,15 m)
     — đo bằng trụ tròn bán kính max sẽ báo xuyên oan khi vũ khí đi trước ngực. */
  function bodyProfile(sc) {
    const R = SK.roles(sc), W = SK.worldRest(sc);
    if (R.hips == null || R.head == null) return null;
    const a = M.m4pos(W[R.hips]), b = M.m4pos(W[R.head]);
    const armRe = /Arm|ForeArm|Hand|Shoulder|Thumb|Index|Middle|Ring|Pinky/i;
    const H = SK.height(sc).h || 1, binH = 0.05 * H;
    // lát từ hông tới ĐỈNH mesh thật (không dừng ở khớp đầu): đầu/mũ cao hơn
    // khớp đầu (mũ hòa thượng tới y=2,0; đỉnh đầu chibi trên khớp đầu 0,09 m).
    // Lát cũ kẹp mọi điểm trên đầu vào lát đỉnh (bán kính xích đạo) nên lưỡi
    // sượt đỉnh đầu bị báo xuyên oan 42 mm.
    let topY = b[1];
    for (const m of sc.meshes) {
      if (/^Weapon_/.test(m.name || '')) continue;
      const { P } = RIG.restPN(sc, m);
      for (let v = 1; v < P.length; v += 3) if (P[v] > topY) topY = P[v];
    }
    const nb = Math.max(1, Math.ceil((topY - a[1]) / binH));
    const bins = Array.from({ length: nb }, () => []);
    for (const m of sc.meshes) {
      if (/^Weapon_/.test(m.name || '')) continue;
      const { P } = RIG.restPN(sc, m);
      const nv = P.length / 3;
      for (let v = 0; v < nv; v++) {
        let bj = 0, bw = -1;
        for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] > bw) { bw = m.wgt[v * 4 + c]; bj = m.jnt[v * 4 + c]; }
        if (bw > 0 && armRe.test(sc.nodes[sc.joints[bj]] ? sc.nodes[sc.joints[bj]].name : '')) continue;
        const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
        const bi = Math.floor((p[1] - a[1]) / binH);
        if (bi < 0 || bi >= nb) continue;
        bins[bi].push(p);
      }
    }
    return { a, b, binH, bins, nPts: bins.reduce((s, x) => s + x.length, 0), topY };
  }
  /* khoảng trống (m, >0 = ngoài thân) từ điểm q tới mặt thân theo hướng ngang
     từ trục hông→đầu ra q; dùng p95 support để bỏ đỉnh lẻ. Ngoài dải hông→đầu
     thì đo khoảng cách tới đoạn trục trừ bán kính lát gần nhất. */
  function clearanceAt(prof, q) {
    // trên đỉnh mesh: không có thân ở đó (đầu mũi gậy vung cao, lưỡi qua đỉnh đầu)
    if (prof.topY != null && q[1] > prof.topY + 0.02) return 1e6;
    const ab = M.sub(prof.b, prof.a);
    const t = M.clamp(M.dot(M.sub(q, prof.a), ab) / (M.dot(ab, ab) || 1e-12), 0, 1);
    const axis = M.add(prof.a, M.scl(ab, t));
    const d = M.sub(q, axis); d[1] = 0;
    const dh = M.len(d);
    if (dh < 1e-6) return -Infinity; // điểm nằm trên trục → trong thân
    const dir = M.scl(d, 1 / dh);
    const bi = Math.min(prof.bins.length - 1, Math.max(0, Math.floor((q[1] - prof.a[1]) / prof.binH)));
    const verts = prof.bins[bi];
    if (!verts || verts.length < 10) return dh - 0.1; // không đủ đỉnh lát này: ước chừng
    const dots = verts.map(v => M.dot(M.sub(v, axis), dir)).sort((x, y) => x - y);
    const support = dots[Math.floor(0.95 * (dots.length - 1))];
    return dh - support;
  }
  /* bán kính thân (p90 khoảng cách đỉnh mesh tới trục hông→đầu, lúc nghỉ) —
     chỉ để tham chiếu trong báo cáo; đo xuyên thân dùng clearanceAt (theo hướng). */
  function bodyRadius(sc) {
    const prof = bodyProfile(sc);
    if (!prof || prof.nPts < 20) return null;
    const ds = [];
    for (const bin of prof.bins) for (const p of bin) {
      const ab = M.sub(prof.b, prof.a), t = M.clamp(M.dot(M.sub(p, prof.a), ab) / (M.dot(ab, ab) || 1e-12), 0, 1);
      ds.push(M.dist(p, M.add(prof.a, M.scl(ab, t))));
    }
    ds.sort((x, y) => x - y);
    return ds[Math.floor(0.9 * (ds.length - 1))];
  }
  /* vũ khí xuyên thân? khoảng trống nhỏ nhất (mm) từ chuôi/lưỡi tới mặt thân.
     Hồ sơ thân đo ở tư thế nghỉ; mỗi frame dời hồ sơ theo hông (xấp xỉ chuyển
     động gốc — xoay thân nhỏ bỏ qua, ghi rõ trong báo cáo). */
  function measurePenetration(sc, anim, o = {}) {
    const att = o.att || st(sc).attached; if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const prof = o.profile || bodyProfile(sc);
    if (!prof || prof.nPts < 20) return { ok: false, missing: ['không đo được hồ sơ thân (thiếu hông/đầu/mesh)'] };
    const R = SK.roles(sc);
    const hipsRest = M.m4pos(SK.worldRest(sc)[R.hips]);
    let minClear = Infinity, worst = null;
    for (let k = 0; k < anim.n; k++) {
      const W = POSE.world(POSE.sample(sc, anim, k));
      const g = gripWorldAt(sc, att, W);
      const hipDelta = M.sub(M.m4pos(W[R.hips]), hipsRest);
      for (let i = 0; i <= 8; i++) {
        const s = M.lerp3(g.butt, g.tip, i / 8);
        const clear = clearanceAt(prof, M.sub(s, hipDelta)) * 1000;
        if (clear < minClear) { minClear = clear; worst = { k, s: +(i / 8).toFixed(2), point: s.map(v => +v.toFixed(3)) }; }
      }
    }
    const rad = bodyRadius(sc);
    return { ok: minClear >= 0, frames: anim.n, minClearMm: +minClear.toFixed(1), bodyRadiusMm: rad == null ? null : +(rad * 1000).toFixed(1), worst };
  }
  /* ---------------- Auto Gen Weapons: tay trống → tự gợi ý + tự ghép ---------------- */
  /* BẢNG GỢI Ý (chi tiết trong INTEGRATION-V.md):
       hòa thượng (kind=monk, hoặc tên/clip + áo cà sa rộng) → Gậy, 2 tay.
       clip Attack (tên chứa attack/toan/cuoc/kiem) → Kiếm, tay trống đầu tiên.
       chibi (cao < 1,2 m) → Kiếm (ngắn theo H), tay trống đầu tiên.
       mặc định → Kiếm, tay phải. Chỉ còn 1 tay trống mà loại gợi ý cần 2 tay
       → gợi ý kiếm 1 tay thay thế, ghi rõ lý do. Nhận dạng loại nhân vật
       trên GLB import chỉ là heuristic (tên file/clip, tỉ lệ áo) — không
       chắc chắn 100%; UI luôn cho user chọn loại khác trước khi bấm. */
  /* dài bàn tay (mm, khớp tay → đầu ngón giữa dài nhất, lúc nghỉ) */
  function handLenMm(sc, side) {
    const R = SK.roles(sc), W = SK.worldRest(sc), hj = R['hand_' + side];
    if (hj == null || typeof IKFK2 === 'undefined' || !IKFK2.fingerChains) return { mm: null, fingers: 0, full: false };
    const fc = (IKFK2.fingerChains(sc) || {})[side] || {};
    const hp = M.m4pos(W[hj]); let best = 0, n = 0, hasMiddle = false;
    for (const [fn, chain] of Object.entries(fc)) {
      if (!chain || !chain.length) continue; n++;
      if (fn === 'Middle') hasMiddle = true;
      const tip = chain[chain.length - 1];
      best = Math.max(best, M.dist(hp, M.m4pos(W[tip])) * 1000);
    }
    return { mm: n ? +best.toFixed(1) : null, fingers: n, full: hasMiddle && n >= 4 };
  }
  /* tỉ lệ áo rộng nhất (bán kính thân p95 lớn nhất / chiều cao) — áo cà sa
     hòa thượng ≈ 0,21; chibi ≈ 0,16; người thường ≈ 0,11–0,13. */
  function robeRatio(sc) {
    const prof = bodyProfile(sc); if (!prof || !prof.nPts) return null;
    const H = SK.height(sc).h || 1;
    const a = prof.a, b = prof.b, ax = [b[0] - a[0], 0, b[2] - a[2]];
    let worst = 0;
    for (const bin of prof.bins) {
      if (!bin.length) continue;
      const ds = bin.map(p => Math.hypot(p[0] - a[0] - ax[0] * 0, p[2] - a[2])).sort((x, y) => x - y);
      const p95 = ds[Math.min(ds.length - 1, Math.floor(ds.length * 0.95))];
      worst = Math.max(worst, p95);
    }
    return +(worst / H).toFixed(3);
  }
  function detectCharacter(sc, o = {}) {
    const H = SK.height(sc).h || 1, signals = [];
    const kind0 = sc.rigParams && sc.rigParams.kind;
    const name = ((sc.name || '') + ' ' + (o.fileName || '')).toLowerCase();
    const clips = (sc.anims || []).map(a => a.name || '').join(' ').toLowerCase();
    const robe = robeRatio(sc);
    if (kind0) signals.push('rigParams.kind=' + kind0);
    if (/hoathuong|hoa_thuong|monk|thieulam|shaolin/.test(name)) signals.push('tên nhân vật gợi ý hòa thượng');
    if (/toanphong|quyen|truong|cuoc/.test(clips)) signals.push('clip võ hòa thượng');
    if (robe != null && robe > 0.18) signals.push('áo rộng (tỉ lệ ' + robe + ' > 0,18)');
    if (H < 1.2) signals.push('chibi (cao ' + H.toFixed(2) + ' m)');
    let monkScore = (kind0 === 'monk' ? 2 : 0) + (/hoathuong|hoa_thuong|monk|thieulam|shaolin/.test(name) ? 1 : 0)
      + (/toanphong|quyen|truong|cuoc/.test(clips) ? 1 : 0) + ((robe != null && robe > 0.18) ? 1 : 0);
    const kind = monkScore >= 2 ? 'monk' : (H < 1.2 ? 'chibi' : 'human');
    return { kind, monkScore, robe, heightM: +H.toFixed(3), signals };
  }
  /* tay nào đang trống: vũ khí đã gắn chiếm tay chính (và tay phụ nếu 2 tay);
     vũ khí thứ 2 (attached2) chiếm tay còn lại. */
  function detectEmptyHands(sc) {
    const occ = {};
    for (const att of listAttached(sc)) { occ[att.side] = att.label; if (att.both) occ[att.offSide] = att.label; }
    const free = ['R', 'L'].filter(s => !occ[s]);
    const first = listAttached(sc)[0];
    return { R: occ.R || 'trống', L: occ.L || 'trống', free, attached: first ? first.type : null };
  }
  function suggestWeapon(sc, o = {}) {
    const ch = detectCharacter(sc, o), empty = detectEmptyHands(sc);
    if (!empty.free.length) return { type: null, hand: null, reason: 'Cả 2 tay đã có vũ khí — tháo 1 tay trước', character: ch, empty, alternatives: [] };
    let hand = o.hand && o.hand !== 'auto' ? o.hand : (empty.free.includes('R') ? 'R' : empty.free[0]);
    let handNote = '';
    if (!empty.free.includes(hand)) { hand = empty.free[0]; handNote = ` (tay ${o.hand} đã có vũ khí nên dùng tay ${hand})`; }
    const clipName = (o.clipName || (o.clip && o.clip.name) || '').toLowerCase();
    let type, why;
    if (o.type && o.type !== 'auto') { type = o.type; why = 'user chọn loại ' + (typeDef(type) ? typeDef(type).label : type); }
    else if (ch.kind === 'monk' && empty.free.length >= 2) { type = 'staff'; why = 'hòa thượng → Gậy 2 tay'; }
    else if (/attack|toan|cuoc|kiem|sword/.test(clipName)) { type = 'sword'; why = 'clip Attack → Kiếm'; }
    else if (ch.kind === 'chibi') { type = 'sword'; why = 'chibi → Kiếm (ngắn theo chiều cao)'; }
    else if (ch.kind === 'monk') { type = 'sword'; why = 'hòa thượng nhưng chỉ còn 1 tay trống → Kiếm 1 tay thay cho Gậy 2 tay'; }
    else { type = 'sword'; why = 'mặc định → Kiếm'; }
    const def = typeDef(type);
    if (def && def.hands === 'both' && empty.free.length < 2) { type = 'sword'; why += '; loại 2 tay cần cả 2 tay trống → Kiếm 1 tay'; }
    const label = def ? def.label : type;
    return { type, hand, reason: `Gợi ý: ${label} — ${why}, tay ${hand === 'R' ? 'phải' : 'trái'}${def && def.hands === 'both' ? ' + tay ' + (hand === 'R' ? 'trái' : 'phải') : ''}${handNote}`,
      character: ch, empty, alternatives: types().filter(t => t.key !== type).slice(0, 4).map(t => t.label) };
  }
  /* điểm cầm theo cỡ bàn tay: gripM = grip_chuẩn × H × k, k = dài tay thật /
     dài tay chuẩn (0,09×H), kẹp [0,8–1,25]. Tay mitten (chỉ ngón trỏ, không
     đo được bàn tay đầy đủ) → k=1, giữ grip mặc định, ghi rõ. */
  function gripPointAuto(sc, def, side) {
    const H = SK.height(sc).h || 1, hl = handLenMm(sc, side);
    const expected = 0.09 * H * 1000;
    const k = hl.mm != null && hl.full ? Math.min(1.25, Math.max(0.8, hl.mm / expected)) : 1;
    return { gripM: +(def.grip * H * k).toFixed(4), k: +k.toFixed(3), handLenMm: hl.mm, fingers: hl.fingers,
      measured: !!hl.full, note: hl.full ? `bàn tay ${hl.mm} mm (chuẩn ${expected.toFixed(0)} mm) → k=${k.toFixed(2)}` : 'không đo được bàn tay đầy đủ (tay mitten/chỉ ngón trỏ) → giữ grip mặc định' };
  }
  /* ngón tay ôm chuôi: khoảng cách đầu ngón → trục chuôi, trên pose đã bẻ
     preset nắm. Ôm tốt: 0,004–0,02×H; hở: >0,02×H; xuyên chuôi: <0,004×H. */
  function measureFingerWrap(sc, o = {}) {
    const att = o.att || st(sc).attached; if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const H = SK.height(sc).h || 1;
    if (typeof IKFK2 === 'undefined' || !IKFK2.fingerChains) return { ok: false, missing: ['IKFK2 chưa nạp'] };
    const pose = o.pose || POSE.fromRest(sc);
    const W = POSE.world(pose), g = gripWorldAt(sc, att, W);
    const axis = M.norm(M.sub(g.tip, g.butt)), len = M.dist(g.butt, g.tip);
    const fc = (IKFK2.fingerChains(sc) || {})[att.side] || {};
    const fingers = [];
    for (const [fn, chain] of Object.entries(fc)) {
      if (!chain || !chain.length) continue;
      const tp = M.m4pos(W[chain[chain.length - 1]]);
      const t = Math.min(len, Math.max(0, M.dot(M.sub(tp, g.butt), axis)));
      const d = M.dist(tp, M.add(g.butt, M.scl(axis, t))) * 1000;
      // ngón cái nằm dọc chuôi/ngón trỏ nên đầu ngón xa trục hơn là bình thường
      const hi = fn === 'Thumb' ? 0.03 * H * 1000 : 0.02 * H * 1000;
      fingers.push({ finger: fn, distMm: +d.toFixed(1), st: d < 0.004 * H * 1000 ? 'xuyên chuôi' : (d <= hi ? 'ôm chuôi' : 'hở') });
    }
    if (!fingers.length) return { ok: false, missing: ['không có xương ngón tay để đo (tay mitten?)'] };
    const max = Math.max(...fingers.map(f => f.distMm)), nBad = fingers.filter(f => f.st !== 'ôm chuôi').length;
    return { ok: nBad === 0, fingers, maxMm: +max.toFixed(1), nFingers: fingers.length,
      note: fingers.length < 4 ? `chỉ đo được ${fingers.length} ngón (tay mitten — rig gốc thiếu ngón)` : '', missing: nBad ? fingers.filter(f => f.st !== 'ôm chuôi').map(f => `ngón ${f.finger} ${f.st} (${f.distMm} mm)`) : [] };
  }
  /* Nới ngón ôm chuôi sau preset: preset HAND2 gập mọi ngón như nhau nên ngón
     ngắn (Ring/Pinky) đầu ngón chạm tới trục chuôi (xuyên chuôi ~5-8 mm).
     Xoay khớp gốc ngón đó quanh trục = cross(hướng ngón, hướng tâm) từng bước
     10°, tối đa 3 bước; mỗi bước kiểm lại — không xa trục hơn thì xoay ngược
     lại (hoàn tác) và dừng. UI gọi sau applyPreset để tay live cũng được nới. */
  function refineWrapPose(sc, p, side, o = {}) {
    const att = o.att || st(sc).attached; if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const H = SK.height(sc).h || 1, lo = 0.004 * H * 1000;
    if (typeof IKFK2 === 'undefined' || !IKFK2.fingerChains) return { ok: false, missing: ['IKFK2 chưa nạp'] };
    const fc = (IKFK2.fingerChains(sc) || {})[side] || {};
    const fixed = [];
    for (const [fn, chain] of Object.entries(fc)) {
      if (!chain || chain.length < 2) continue;
      for (let it = 0; it < 3; it++) {
        const w0 = measureFingerWrap(sc, { pose: p, att });
        const f = w0.fingers && w0.fingers.find(x => x.finger === fn);
        if (!f || f.distMm >= lo) break;
        const W = POSE.world(p);
        const g = gripWorldAt(sc, att, W);
        const axis = M.norm(M.sub(g.tip, g.butt));
        const tip = M.m4pos(W[chain[chain.length - 1]]);
        const closest = M.add(g.butt, M.scl(axis, M.dot(M.sub(tip, g.butt), axis)));
        const radial = M.sub(tip, closest);
        if (M.len(radial) < 1e-6) break;
        const base = M.m4pos(W[chain[0]]);
        const rotAxis = M.norm(M.cross(M.norm(M.sub(tip, base)), M.norm(radial)));
        const before = f.distMm;
        POSE.rotateWorld(p, chain[0], rotAxis, 10 * M.D2R);
        const w1 = measureFingerWrap(sc, { pose: p, att });
        const after = w1.fingers && w1.fingers.find(x => x.finger === fn);
        if (!after || after.distMm <= before) { POSE.rotateWorld(p, chain[0], rotAxis, -10 * M.D2R); break; }
        fixed.push({ finger: fn, step: it + 1, fromMm: before, toMm: after.distMm });
      }
    }
    return { ok: true, fixed };
  }
  /* Auto Gen: tay trống → gợi ý → tự ghép (procedural, hoặc file vũ khí riêng
     đã parse sẵn qua o.donorScene) → bẻ ngón ôm chuôi → đo lại. Trả gợi ý đã
     chọn + số đo; KHÔNG gắn đè tay đã có vũ khí; tháo = detach() (hoàn tác). */
  function autoGen(sc, o = {}) {
    const sug = suggestWeapon(sc, o);
    if (!sug.type) return { ok: false, missing: [sug.reason], suggestion: sug };
    const def = typeDef(sug.type);
    let r;
    if (o.donorScene) {
      // donor đã parse: dùng lại luồng import (đồng bộ) với tay + loại gợi ý
      const donor = o.donorScene;
      const H = SK.height(sc).h || 1;
      const lenM = o.lenM ?? (def ? def.len * H : undefined);
      const dg = donorToWeaponGroups(donor, { meshIndex: o.meshIndex, lenM, gripM: o.gripM, gripFrac: o.gripFrac ?? 0.5, keepScale: o.keepScale });
      const ddef = { label: 'Vũ khí nhập', len: dg.lenM / H, grip: dg.gripM / H, gripAngle: 0, hands: def && def.hands === 'both' ? 'both' : sug.hand, handPreset: def ? def.handPreset : 'sword', offAt: null };
      r = importWeaponFromScene(sc, donor, { type: sug.type, def: ddef, groups: dg.groups, lenM: dg.lenM, gripM: dg.gripM, hand: def && def.hands === 'both' ? 'both' : sug.hand, primary: sug.hand, longAxis: dg.longAxis, scale: dg.scale, donorMesh: dg.mi, donorVerts: dg.nv, donorName: dg.name });
    } else {
      const gp = gripPointAuto(sc, def, sug.hand);
      r = attach(sc, sug.type, { hand: def.hands === 'both' ? 'both' : sug.hand, primary: sug.hand, gripM: gp.gripM, gripAngle: o.gripAngle ?? def.gripAngle ?? 0 });
      r = { ...r, gripPoint: gp };
    }
    if (!r.ok) return { ...r, suggestion: sug };
    // bẻ ngón ôm chuôi trên tư thế nghỉ (preset nắm đã có, grip 0,9) + nới
    // ngón ngắn chạm trục, rồi đo — dùng đúng vũ khí vừa gắn (r), vì nó có
    // thể nằm ở slot thứ 2
    let wrap = null, refine = null;
    try {
      const p = POSE.fromRest(sc);
      if (typeof HAND2 !== 'undefined') HAND2.applyPreset(p, sug.hand, r.handPreset, { grip: 0.9 });
      refine = refineWrapPose(sc, p, sug.hand, { att: r });
      wrap = measureFingerWrap(sc, { pose: p, att: r });
      if (r.both && typeof HAND2 !== 'undefined') HAND2.applyPreset(p, r.offSide, r.handPreset, { grip: 0.9 });
    } catch (e) { wrap = { ok: false, missing: ['không đo được ngón ôm chuôi: ' + e.message] }; }
    const out = { ok: true, suggestion: sug, type: sug.type, hand: sug.hand, label: sug.type && typeDef(sug.type).label,
      gripMm: +(r.gripM * 1000).toFixed(1), wrap, refine,
      gripPoint: r.gripPoint || null, imported: !!r.imported, slot: r.slot, attach: r };
    // đo lại trên clip (nếu có): bám tay từng frame + xuyên thân; 2 tay thì
    // đưa về tư thế cầm 2 tay + nướng tay phụ trước khi đo
    if (o.clip) {
      let anim = o.clip;
      if (r.both && o.carry !== false) {
        const carry = poseTwoHandCarry(sc, anim);
        if (carry.ok || carry.anim) { anim = carry.anim; const b = bakeOffHand(sc, anim); out.carry = { ok: carry.ok, tiltDeg: carry.tiltDeg, offErrMm: b.maxErrMm }; }
      }
      // poseTwoHandCarry có thể dựng lại vũ khí (nghiêng gậy) → lấy lại att
      // hiện tại, KHÔNG dùng r (đã cũ) để đo
      const attNow = st(sc).attached || r;
      out.attach = attNow;
      const m = measureGripAll(sc, anim, { att: attNow });
      const pn = measurePenetration(sc, anim, { att: attNow });
      out.clip = { name: anim.name, frames: anim.n, maxSlipMm: m.maxSlipMm, minClearMm: pn.minClearMm, ok: m.ok && pn.ok };
      out.anim = anim;
    }
    st(sc).lastAutoGen = out;
    return out;
  }
  /* vệt kiếm: vị trí mũi kiếm các frame trước (để UI vẽ overlay lines) */
  function trailPoints(sc, anim, k, n = 12, o = {}) {
    const att = o.att || st(sc).attached; if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const pts = [];
    for (let j = Math.max(0, k - n); j <= k; j++) {
      const W = POSE.world(POSE.sample(sc, anim, j));
      pts.push({ k: j, tip: gripWorldAt(sc, att, W).tip });
    }
    let len = 0; for (let i = 1; i < pts.length; i++) len += M.dist(pts[i].tip, pts[i - 1].tip);
    return { ok: true, points: pts, pathLenM: +len.toFixed(3), tipSpeedMs: anim.fps && pts.length > 1 ? +(len / ((pts.length - 1) / anim.fps)).toFixed(2) : 0 };
  }
  /* vệt chém: đoạn vệt mũi kiếm quanh frame chạm đòn (chỉ vẽ overlay, không phải mesh) */
  function slashArc(sc, anim, k, o = {}) {
    const t = trailPoints(sc, anim, k, o.span ?? 6, o);
    if (!t.ok) return t;
    const impact = Math.round((o.impact ?? 0.65) * (anim.n - 1)); // khớp key chém của synthAttack (t=0,65)
    const active = Math.abs(k - impact) <= (o.window ?? 3) && t.tipSpeedMs >= (o.minSpeed ?? 1.5);
    return { ...t, impact, active, note: active ? 'đang trong cửa sổ chém (vệt sáng)' : 'ngoài cửa sổ chém / vung chưa đủ nhanh — không vẽ vệt chém' };
  }
  /* góc vung của lưỡi (độ) so với frame 0 — chứng minh vũ khí theo đà tay */
  function swingAngles(sc, anim, o = {}) {
    const att = o.att || st(sc).attached; if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const W0 = POSE.world(POSE.sample(sc, anim, 0));
    const d0 = M.norm(M.sub(gripWorldAt(sc, att, W0).tip, gripWorldAt(sc, att, W0).grip));
    let mx = 0; const rows = [];
    for (let k = 0; k < anim.n; k++) {
      const W = POSE.world(POSE.sample(sc, anim, k));
      const g = gripWorldAt(sc, att, W);
      const d = M.norm(M.sub(g.tip, g.grip));
      const ang = Math.acos(M.clamp(M.dot(d, d0), -1, 1)) * M.R2D;
      mx = Math.max(mx, ang); rows.push({ k, deg: +ang.toFixed(1) });
    }
    return { ok: true, frames: anim.n, maxDeg: +mx.toFixed(1), rows };
  }

  /* ---------------- clip tổng hợp (Attack/Walk) ---------------- */
  /* Attack tổng hợp bằng twoBone keyframe (giơ cao → chém xuống), KHÔNG dùng
     HAND2.armSwing: armSwing xoay cánh tay quanh trục lateral — với rig T-pose
     (tay nằm ngang, trục lateral TRÙNG trục cánh tay) phép xoay đó chỉ xoắn
     tay chứ không vung (đã đo: khuỷu xoay 55° mà tay đứng yên). twoBone đặt
     thẳng đích tay nên chém thật trên mọi tư thế nghỉ. */
  function synthAttack(sc, o = {}) {
    const att = st(sc).attached;
    const side = (att && att.side) || 'R';
    const R = SK.roles(sc), chains = POSE.chainsOf(sc), ch = chains['arm' + side];
    const anim = POSE.restAnim(sc, o.frames ?? 60, 30, o.name || 'Attack_Weapon');
    if (!ch) { sc.anims = sc.anims || []; sc.anims.push(anim); return anim; }
    const W0 = SK.worldRest(sc), H = SK.height(sc).h || 1, F = POSE.frontOf(sc);
    const sho = M.m4pos(W0[R['upperarm_' + side]]);
    const L = M.dist(M.m4pos(W0[R['upperarm_' + side]]), M.m4pos(W0[R['hand_' + side]])) || 0.3 * H;
    const lat = M.norm(M.cross([0, 1, 0], F));
    const sg = side === 'L' ? 1 : -1;
    const windup = M.add(sho, M.add(M.scl([0, 1, 0], 0.35 * L), M.add(M.scl(F, 0.25 * L), M.scl(lat, sg * 0.8 * L))));
    const strike = M.add(sho, M.add(M.scl([0, 1, 0], -0.35 * L), M.add(M.scl(F, 0.75 * L), M.scl(lat, sg * 0.15 * L))));
    const rest = M.m4pos(W0[R['hand_' + side]]);
    const keys = [[0, rest], [0.45, windup], [0.65, strike], [1, rest]];
    const targetAt = t => {
      for (let i = 0; i < keys.length - 1; i++) {
        const [t0, p0] = keys[i], [t1, p1] = keys[i + 1];
        if (t >= t0 && t <= t1) { const u = (t - t0) / (t1 - t0 || 1), e = u * u * (3 - 2 * u); return M.lerp3(p0, p1, e); }
      }
      return rest;
    };
    for (let k = 0; k < anim.n; k++) { // vòng lặp tường minh để có k (applyClip cũng có k, nhưng cần POSE.world trước twoBone)
      const p = POSE.sample(sc, anim, k);
      const W = POSE.world(p);
      // keepEnd:false — bàn tay xoay theo cẳng tay khi vung (lưỡi rigid theo tay
      // mới xoay theo đà); keepEnd:true sẽ đóng băng hướng tay ở tư thế nghỉ
      // khiến lưỡi không xoay dù tay đã di chuyển (đã đo: góc vung 0°).
      POSE.twoBone(p, ...ch.joints, targetAt(k / (anim.n - 1)), POSE.poleOf(W, ch, sc), { keepEnd: false });
      POSE.writeFrame(anim, k, p, ch.joints);
    }
    if (att) bakeGripToClip(sc, anim, {});
    sc.anims = sc.anims || []; sc.anims.push(anim);
    return anim;
  }
  /* Walk tổng hợp: chân vung sin + tay vung quanh trục vung ĐÚNG với tư thế
     nghỉ — trục = cross(hướng cánh tay lúc nghỉ, hướng nhìn): tay buông thì
     ra trục lateral (như HAND2), tay T-pose thì ra trục đứng. */
  function synthWalk(sc, o = {}) {
    const anim = POSE.restAnim(sc, o.frames ?? 60, 30, o.name || 'Walk_Weapon');
    const F = POSE.frontOf(sc), lat = M.norm(M.cross([0, 1, 0], F)), R = SK.roles(sc);
    const W0 = SK.worldRest(sc);
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      const a = 20 * Math.sin(2 * Math.PI * k / anim.n) * M.D2R;
      if (R.upperleg_L != null) POSE.rotateWorld(p, R.upperleg_L, lat, a);
      if (R.upperleg_R != null) POSE.rotateWorld(p, R.upperleg_R, lat, -a);
      for (const s of ['L', 'R']) {
        const ua = R['upperarm_' + s], la = R['lowerarm_' + s], hd = R['hand_' + s];
        if (ua == null || la == null || hd == null) continue;
        const armDir = M.norm(M.sub(M.m4pos(W0[hd]), M.m4pos(W0[ua])));
        let ax = M.cross(armDir, F);
        if (M.len(ax) < 1e-6) ax = lat; else ax = M.norm(ax);
        const sg = s === 'L' ? 1 : -1;
        POSE.rotateWorld(p, ua, ax, -sg * a * 0.9);
      }
      POSE.writeFrame(anim, k, p);
    }
    const att = st(sc).attached; if (att) bakeGripToClip(sc, anim, {});
    sc.anims = sc.anims || []; sc.anims.push(anim);
    return anim;
  }

  /* ---------------- nhập vũ khí riêng (GLB/FBX) ---------------- */
  /* buf: ArrayBuffer GLB/FBX, hoặc scene đã parse (đồng bộ, cho kiểm thử).
     Lấy mesh nhiều đỉnh nhất (hoặc opts.meshIndex), xoay trục dài nhất về Y,
     co về đúng dài loại vũ khí (hoặc giữ nguyên nếu opts.keepScale), đặt điểm
     cầm ở opts.gripFrac (mặc định 0,5) dọc trục dài rồi gắn như vũ khí mẫu. */
  async function importWeapon(sc, input, o = {}) {
    let donor;
    if (input && input.meshes) donor = input;
    else if (input instanceof ArrayBuffer || (input && input.byteLength != null)) {
      const buf = input instanceof ArrayBuffer ? input : input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
      donor = /\.fbx$/i.test(o.filename || '') ? await FBX.parse(buf) : GLTF.parse(buf);
    } else return { ok: false, missing: ['đầu vào nhập vũ khí phải là ArrayBuffer GLB/FBX hoặc scene đã parse'] };
    if (!donor.meshes || !donor.meshes.length) return { ok: false, missing: ['file nhập không có mesh nào'] };
    const H = SK.height(sc).h || 1;
    const type = o.type || 'imported';
    const td = typeDef(type);
    const lenM = o.lenM ?? (td ? td.len * H : undefined);
    const dg = donorToWeaponGroups(donor, { meshIndex: o.meshIndex, lenM, gripM: o.gripM, gripFrac: o.gripFrac ?? 0.5, keepScale: o.keepScale });
    const def = td || { label: 'Vũ khí nhập', len: dg.lenM / H, grip: dg.gripM / H, gripAngle: 0, hands: o.hand || 'R', handPreset: o.handPreset || 'sword', offAt: null };
    // placeGroups cần groups dạng Map(colorKey -> {color,P,N,I}) — P/N là mảng thường cũng được
    return importWeaponFromScene(sc, donor, { ...o, groups: dg.groups, lenM: dg.lenM, gripM: dg.gripM, type, def: { ...def, len: dg.lenM / H, grip: dg.gripM / H }, longAxis: dg.longAxis, scale: dg.scale, donorMesh: dg.mi, donorVerts: dg.nv, donorName: dg.name });
  }
  /* chuyển mesh donor về hệ vũ khí (trục dài → Y, gốc y=0 ở đuôi, điểm cầm ở
     y=gripM): dùng chung cho importWeapon (async) và autoGen với file vũ khí
     riêng đã parse (đồng bộ). */
  function donorToWeaponGroups(donor, o = {}) {
    const mi = o.meshIndex ?? donor.meshes.reduce((bi, m, i) => m.pos.length > donor.meshes[bi].pos.length ? i : bi, 0);
    const src = donor.meshes[mi], nv = src.pos.length / 3;
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let v = 0; v < nv; v++) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], src.pos[v * 3 + c]); hi[c] = Math.max(hi[c], src.pos[v * 3 + c]); }
    const ext = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    let longAxis = 0; if (ext[1] > ext[longAxis]) longAxis = 1; if (ext[2] > ext[longAxis]) longAxis = 2;
    const lenM = o.lenM ?? ext[longAxis];
    const scale = o.keepScale ? 1 : lenM / (ext[longAxis] || 1);
    const gripM = o.gripM ?? (o.gripFrac ?? 0.5) * lenM;
    const perm = [0, 1, 2].filter(a => a !== longAxis); // 2 trục còn lại → X, Z
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) {
      const p = [src.pos[v * 3], src.pos[v * 3 + 1], src.pos[v * 3 + 2]];
      const q = [(p[perm[0]] - (lo[perm[0]] + hi[perm[0]]) / 2) * scale, (p[longAxis] - lo[longAxis]) * scale, (p[perm[1]] - (lo[perm[1]] + hi[perm[1]]) / 2) * scale];
      P.set(q, v * 3);
      const n = src.nrm ? [src.nrm[v * 3], src.nrm[v * 3 + 1], src.nrm[v * 3 + 2]] : [0, 1, 0];
      N.set(M.norm([n[perm[0]], n[longAxis], n[perm[1]]]), v * 3);
    }
    const groups = new Map();
    groups.set('imp', { color: (src.color || [0.8, 0.8, 0.85, 1]).slice(), P: Array.from(P), N: Array.from(N), I: Array.from(src.idx) });
    return { groups, lenM, gripM, longAxis, scale, mi, nv, name: src.name || ('mesh' + mi) };
  }
  /* nhập từ scene đã parse (đồng bộ) — importWeapon async chỉ thêm bước parse
     rồi gọi hàm này; autoGen dùng trực tiếp khi user đã chọn file trước đó. */
  function importWeaponFromScene(sc, donor, o = {}) {
    const r = attach(sc, o.type || 'imported', { ...o, def: o.def, groups: o.groups, lenM: o.lenM, gripM: o.gripM, imported: true });
    if (!r.ok) return r;
    return { ...r, donorMeshes: donor.meshes.length, donorMesh: o.donorMesh, donorVerts: o.donorVerts, donorName: o.donorName, longAxis: ['X', 'Y', 'Z'][o.longAxis], scaleUsed: +(o.scale || 1).toFixed(4) };
  }

  /* ---------------- xuất kèm vũ khí ---------------- */
  function exportGLB(sc, anim, o = {}) {
    const att = st(sc).attached; if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const anims = anim ? [anim] : (sc.anims || []);
    let bytes;
    try { bytes = GLTF.write(sc, { keepOriginal: false, anims }); }
    catch (e) { return { ok: false, missing: ['GLTF.write lỗi: ' + e.message] }; }
    let parsed = null, weaponVerts = 0, meshes = 0;
    try { parsed = GLTF.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); meshes = parsed.meshes.length;
      for (const m of parsed.meshes) { const nv = m.pos.length / 3;
        for (let v = 0; v < nv; v++) if (m.jnt[v * 4] === att.handK && m.wgt[v * 4] >= 0.999) weaponVerts++; }
    } catch (e) { return { ok: false, bytes: bytes.length, missing: ['đọc lại GLB xuất lỗi: ' + e.message] }; }
    return { ok: weaponVerts > 0, bytes: bytes.buffer ? bytes : bytes, byteLength: bytes.length, meshes, weaponVerts,
      handK: att.handK, note: 'GLB mới (keepOriginal:false): vũ khí gộp chung mesh "Body", đỉnh vũ khí nhận ra bằng weight 100% xương tay; mất tên mesh/node gốc của GLB gốc.' };
  }
  function exportBVH(sc, anim, o = {}) {
    const att = st(sc).attached; if (!att) return { ok: false, missing: ['chưa gắn vũ khí nào'] };
    const a = anim || (sc.anims && sc.anims[0]);
    if (!a) return { ok: false, missing: ['không có clip để xuất BVH'] };
    let text;
    try { text = BVH.write(sc, a, { scale: o.scale ?? 100 }); }
    catch (e) { return { ok: false, missing: ['BVH.write lỗi: ' + e.message] }; }
    const hasWeapon = /Weapon/.test(text);
    let parsedJoints = 0, weaponJoint = null;
    try { const p2 = BVH.parse(text); parsedJoints = p2.joints.length;
      weaponJoint = p2.nodes.find(n => /Weapon(?!_End)/.test(n.name))?.name || null;
    } catch (e) { return { ok: false, missing: ['đọc lại BVH lỗi: ' + e.message] }; }
    return { ok: hasWeapon && !!weaponJoint, text, bytes: text.length, joints: parsedJoints, weaponJoint, hasWeaponBone: hasWeapon,
      note: 'BVH CHỈ mang xương vũ khí (Weapon + End Site = hướng + độ dài lưỡi), KHÔNG mang mesh lưỡi/chuôi. Muốn hình dạng vũ khí thì xuất GLB.' };
  }

  /* ---------------- tự kiểm ---------------- */
  function mkCheck(name, stt, value, detail) { return { name, st: stt, value, detail: detail || '' }; }
  function selfCheck(o = {}) {
    const checks = [];
    const push = (name, cond, value, detail) => checks.push(mkCheck(name, cond ? 'PASS' : 'FAIL', value, detail));
    const monk = o.monk || ((typeof window !== 'undefined' && window.BVHAPP && window.BVHAPP.monkScene) ? window.BVHAPP.monkScene() : null);
    const chibi = (() => { try { return HAND2.chibiRig('mixamo'); } catch (e) { push('Dựng rig chibi đủ ngón', false, e.message); return null; } })();
    if (!chibi) return { pass: 0, fail: checks.filter(c => c.st === 'FAIL').length, info: 0, checks };
    push('Dựng rig chibi đủ ngón (HAND2.chibiRig)', true, chibi.joints.length + ' xương');
    // 1 · 8 loại dựng được, dài đúng, preset tay tồn tại
    for (const d of types()) {
      try {
        const groups = buildParts(d.key, 1.0);
        let nv = 0, ymin = 1e9, ymax = -1e9;
        for (const [, G] of groups) { nv += G.P.length / 3; for (let i = 1; i < G.P.length; i += 3) { ymin = Math.min(ymin, G.P[i]); ymax = Math.max(ymax, G.P[i]); } }
        const len = ymax - ymin;
        push(`Dựng ${d.label} (${d.key}): dài đúng ±5%`, nv > 20 && Math.abs(len - d.len) / d.len < 0.05,
          `${nv} đỉnh · dài ${len.toFixed(3)} m (chuẩn ${d.len}×H)`, `grip ${d.grip}×H · preset tay ${d.handPreset}`);
        push(`Preset tay của ${d.label} tồn tại trong HAND2`, !!(typeof HAND2 !== 'undefined' && HAND2.PRESETS[d.handPreset]),
          d.handPreset, d.handPresetLabel || '');
      } catch (e) { push(`Dựng ${d.label}`, false, e.message); }
    }
    // 2 · gắn kiếm tay phải chibi + Attack tổng hợp: lệch ≤ 2 mm mọi frame
    const atk = synthAttack(chibi, { frames: 60 });
    let r = attach(chibi, 'sword', {});
    push('Gắn kiếm tay phải (chibi)', r.ok, r.ok ? `${r.meshCount} mesh · ${r.verts} đỉnh · rigidTo tay R` : '', (r.missing || []).join('; '));
    if (r.ok) {
      const allRigid = r.meshes.every(m => m.rigidTo === r.handK && [...m.wgt].every((w, i) => i % 4 === 0 ? w === 1 : w === 0));
      push('Mesh kiếm 100% weight xương tay phải', allRigid, 'jnt=wgt=1 trên mọi đỉnh');
      const m = measureGripAll(chibi, atk);
      push('Kiếm theo tay mọi frame Attack (lệch ≤ 2 mm)', m.ok && m.maxSlipMm <= 2, `trượt tối đa ${m.maxSlipMm} mm · trung bình ${m.meanSlipMm} mm · ${m.frames} frame`, `điểm cầm cách khớp tay ${m.absMm} mm (hằng số đặt grip)`);
      const sw = swingAngles(chibi, atk);
      push('Vung kiếm theo đà tay (góc vung > 30°)', sw.ok && sw.maxDeg > 30, `góc vung tối đa ${sw.maxDeg}°`, 'lưỡi rigid theo tay nên tự theo đà');
      const tr = trailPoints(chibi, atk, atk.n - 1, 12);
      push('Trail vệt kiếm: mũi kiếm di chuyển thật', tr.ok && tr.pathLenM > 0.2, `quãng đường mũi kiếm 12 frame cuối: ${tr.pathLenM} m · tốc độ ${tr.tipSpeedMs} m/s`);
      const sl = slashArc(chibi, atk, Math.round(0.65 * (atk.n - 1)));
      push('Vệt chém kích hoạt đúng cửa sổ chạm đòn', sl.active === true, sl.active ? `frame chạm đòn ${sl.impact} · tốc độ mũi ${sl.tipSpeedMs} m/s` : sl.note);
      const ex = exportGLB(chibi, atk);
      push('Xuất GLB kèm kiếm (đọc lại thấy đỉnh vũ khí)', ex.ok, ex.ok ? `${(ex.byteLength / 1024).toFixed(0)} KB · ${ex.meshes} mesh · ${ex.weaponVerts} đỉnh vũ khí` : '', (ex.missing || []).join('; ') || ex.note);
      const eb = exportBVH(chibi, atk);
      push('Xuất BVH kèm xương kiếm (đọc lại thấy khớp Weapon)', eb.ok, eb.ok ? `${eb.joints} khớp · ${eb.weaponJoint}` : '', (eb.missing || []).join('; ') || eb.note);
      // đổi tay R→L
      const sw2 = switchHand(chibi, 'L');
      push('Đổi tay cầm kiếm R→L', sw2.ok && sw2.to === 'L', sw2.ok ? `tay trái · ${sw2.meshCount} mesh` : '', (sw2.missing || []).join('; '));
      if (sw2.ok) { const m2 = measureGripAll(chibi, atk);
        push('Kiếm theo tay trái mọi frame Attack (lệch ≤ 2 mm)', m2.ok && m2.maxSlipMm <= 2, `trượt tối đa ${m2.maxSlipMm} mm`); }
      // tháo / gắn lại
      const dt = detach(chibi, {});
      push('Tháo/cất kiếm (gỡ mesh + xương, giữ định nghĩa)', dt.ok && st(chibi).attached == null && scMeshHasNoWeapon(chibi), dt.ok ? 'đã cất' : '', (dt.missing || []).join('; '));
      const ra = reattach(chibi, {});
      push('Gắn lại kiếm đã cất', ra.ok && !!st(chibi).attached, ra.ok ? 'tay ' + ra.side : '', (ra.missing || []).join('; '));
      // chỉnh điểm cầm + góc cầm
      const gp = setGripPoint(chibi, 0.05);
      push('Chỉnh điểm cầm kiếm → 0,05 m', gp.ok && Math.abs(gp.gripM - 0.05) < 1e-9, gp.ok ? `grip ${gp.gripM.toFixed(3)} m` : '', (gp.missing || []).join('; '));
      const ga = setGripAngle(chibi, 20);
      push('Chỉnh góc cầm kiếm → 20°', ga.ok && ga.gripAngle === 20, ga.ok ? 'góc 20°' : '', (ga.missing || []).join('; '));
      detach(chibi, {});
    }
    // 3 · gậy 2 tay chibi: đưa về tư thế cầm trước ngực rồi tay phụ bám chuôi ≤ 15 mm
    {
      const walk0 = synthWalk(chibi, { frames: 60 });
      const rs = attach(chibi, 'staff', { hand: 'both' });
      push('Gắn gậy 2 tay (chibi)', rs.ok, rs.ok ? `tay chính ${rs.side} · tay phụ ${rs.offSide}` : '', (rs.missing || []).join('; '));
      if (rs.ok) {
        const before = measureOffHand(chibi, walk0);
        push('Tay phụ CHƯA với tới chuôi khi tay buông xuôi (đúng giới hạn đã biết)', before.maxErrMm > 100, `lệch ${before.maxErrMm} mm ở tư thế nghỉ — phải đưa về tư thế cầm 2 tay trước`, 'không phải lỗi gắn: chuôi nằm ngoài tầm với tay phụ');
        const carry = poseTwoHandCarry(chibi, walk0, {});
        push('Tư thế cầm 2 tay trước ngực (clip mới, clip gốc không đổi)', carry.ok, carry.anim ? `đích tay chính cách vai ${carry.reachMm} mm (dài tay ${carry.armLenMm} mm) · dự báo khoảng trống ${carry.predictedMinClearMm} mm · tay phụ tới chuôi ${carry.predictedOffDistMm} mm` : '', (carry.missing || []).join('; '));
        const walk = carry.anim || walk0;
        const bk = bakeOffHand(chibi, walk, {});
        push('Tay phụ bám chuôi gậy sau bake IK (lệch ≤ 15 mm)', bk.ok && bk.maxErrMm <= 15,
          `trước bake ${before.maxErrMm} mm → sau bake ${bk.maxErrMm} mm (trung bình ${bk.meanErrMm} mm) · điểm bám ${bk.offAtM} m`, (bk.missing || []).join('; '));
        const mg = measureGripAll(chibi, walk);
        push('Gậy theo tay chính mọi frame Walk (lệch ≤ 2 mm)', mg.ok && mg.maxSlipMm <= 2, `trượt tối đa ${mg.maxSlipMm} mm`);
        const pen = measurePenetration(chibi, walk);
        push('Gậy không xuyên thân (Walk 2 tay, chibi)', pen.ok, pen.ok ? `khoảng trống nhỏ nhất ${pen.minClearMm} mm · bán kính thân ${pen.bodyRadiusMm} mm` : `xuyên ${pen.minClearMm} mm`, (pen.missing || []).join('; '));
        detach(chibi, {});
      }
    }
    // 4 · nhập vũ khí riêng: donor = mesh kiếm xuất GLB rồi đọc lại
    try {
      const donor = SK.newScene('donor'); donor.source = 'builtin';
      const gg = buildParts('sword', 1.0);
      for (const [, G] of gg) donor.meshes.push({ name: 'SwordDonor', pos: Float32Array.from(G.P), nrm: Float32Array.from(G.N), uv: null,
        jnt: new Uint16Array(G.P.length / 3 * 4), wgt: new Float32Array(G.P.length / 3 * 4), idx: Uint32Array.from(G.I), color: G.color, image: null });
      const sc2 = HAND2.chibiRig('mixamo');
      const im = awaitImportSync(sc2, donor);
      push('Nhập vũ khí riêng (mesh donor → gắn tay)', im && im.ok, im && im.ok ? `${im.donorVerts} đỉnh donor · tỉ lệ ${im.scaleUsed} · trục dài ${im.longAxis}` : '', (im && im.missing || []).join('; '));
      if (im && im.ok) { const mm = measureGripAll(sc2, POSE.restAnim(sc2, 10, 30, 'T'));
        push('Vũ khí nhập theo tay (lệch ≤ 2 mm)', mm.ok && mm.maxSlipMm <= 2, `trượt tối đa ${mm.maxSlipMm} mm`); }
    } catch (e) { push('Nhập vũ khí riêng', false, e.message); }
    // 5 · hòa thượng mẫu (nếu có): kiếm Attack + gậy Walk thật
    if (monk) {
      try {
        const H = SK.height(monk).h;
        const walk = monk.anims.find(a => /walk/i.test(a.name));
        const run = monk.anims.find(a => /run/i.test(a.name));
        const tpc = monk.anims.find(a => /ToanPhongCuoc/i.test(a.name));
        push('Hòa thượng mẫu: cao + clip sẵn', true, `cao ${H.toFixed(2)} m · clip: ${monk.anims.map(a => a.name + ' ' + a.n + 'f').join(', ')}`);
        const rk = attach(monk, 'sword', {});
        push('Gắn kiếm tay phải (hòa thượng)', rk.ok, rk.ok ? `${rk.meshCount} mesh · ${rk.verts} đỉnh · dài ${rk.lenM.toFixed(2)} m` : '', (rk.missing || []).join('; '));
        if (rk.ok) {
          const atkM = synthAttack(monk, { frames: 60 });
          const mm = measureGripAll(monk, atkM);
          push('Kiếm theo tay mọi frame Attack (hòa thượng, ≤ 2 mm)', mm.ok && mm.maxSlipMm <= 2, `trượt tối đa ${mm.maxSlipMm} mm · ${mm.frames} frame`);
          if (tpc) { const mt = measureGripAll(monk, tpc);
            push('Kiếm theo tay mọi frame ToanPhongCuoc 376f (≤ 2 mm)', mt.ok && mt.maxSlipMm <= 2, `trượt tối đa ${mt.maxSlipMm} mm · ${mt.frames} frame`); }
          if (run) { const mr = measureGripAll(monk, run);
            push('Kiếm theo tay mọi frame Run (≤ 2 mm)', mr.ok && mr.maxSlipMm <= 2, `trượt tối đa ${mr.maxSlipMm} mm · ${mr.frames} frame`); }
          const penA = measurePenetration(monk, atkM);
          push('Kiếm không xuyên thân (Attack, hòa thượng)', penA.ok, penA.ok ? `khoảng trống nhỏ nhất ${penA.minClearMm} mm` : `xuyên ${penA.minClearMm} mm · bán kính thân ${penA.bodyRadiusMm} mm`, (penA.missing || []).join('; '));
          detach(monk, {});
        }
        if (walk) {
          const rs2 = attach(monk, 'staff', { hand: 'both' });
          push('Gắn gậy 2 tay (hòa thượng)', rs2.ok, rs2.ok ? `tay chính ${rs2.side} · tay phụ ${rs2.offSide}` : '', (rs2.missing || []).join('; '));
          if (rs2.ok) {
            const mw = measureGripAll(monk, walk);
            push('Gậy theo tay mọi frame Walk thật 39f (≤ 2 mm)', mw.ok && mw.maxSlipMm <= 2, `trượt tối đa ${mw.maxSlipMm} mm · ${mw.frames} frame`);
            const carry2 = poseTwoHandCarry(monk, walk, {});
            push('Tư thế cầm 2 tay trước ngực (Walk thật, hòa thượng)', carry2.ok, carry2.anim ? `đích tay chính cách vai ${carry2.reachMm} mm (dài tay ${carry2.armLenMm} mm) · dự báo khoảng trống ${carry2.predictedMinClearMm} mm · tay phụ tới chuôi ${carry2.predictedOffDistMm} mm` : '', (carry2.missing || []).join('; '));
            const walk2 = carry2.anim || walk;
            const bk2 = bakeOffHand(monk, walk2, {});
            push('Tay phụ bám chuôi gậy Walk thật (≤ 15 mm)', bk2.ok && bk2.maxErrMm <= 15, `sau bake ${bk2.maxErrMm} mm (trung bình ${bk2.meanErrMm} mm) · điểm bám ${bk2.offAtM} m`, (bk2.missing || []).join('; '));
            const penW = measurePenetration(monk, walk2);
            push('Gậy không xuyên thân (Walk thật 2 tay, hòa thượng)', penW.ok, penW.ok ? `khoảng trống nhỏ nhất ${penW.minClearMm} mm` : `xuyên ${penW.minClearMm} mm · bán kính thân ${penW.bodyRadiusMm} mm`, (penW.missing || []).join('; '));
            detach(monk, {});
          }
        }
      } catch (e) { push('Hòa thượng mẫu (vũ khí)', false, e.message); }
    } else checks.push(mkCheck('Hòa thượng mẫu (MONK_GLB_B64)', 'INFO', 'chưa có — chỉ kiểm chibi', 'cần window.BVHAPP.monkScene() hoặc truyền o.monk'));
    // 4 · Auto Gen Weapons: tay trống → gợi ý → tự ghép → đo lại (không gắn đè)
    try {
      const atkC = synthAttack(chibi, { frames: 60 });
      const empty0 = detectEmptyHands(chibi);
      push('Auto Gen: phát hiện 2 tay trống (chibi)', empty0.free.length === 2, 'tay phải + tay trái trống');
      const sugC = suggestWeapon(chibi, { clipName: 'Attack_Weapon' });
      push('Auto Gen: gợi ý Kiếm cho chibi + clip Attack', sugC.type === 'sword' && sugC.hand === 'R', sugC.reason);
      const hl = handLenMm(chibi, 'R');
      push('Auto Gen: đo được cỡ bàn tay chibi', hl.mm != null && hl.full, `ngón giữa ${hl.mm} mm · ${hl.fingers} ngón`);
      const gpA = gripPointAuto(chibi, typeDef('sword'), 'R');
      push('Auto Gen: điểm cầm theo cỡ bàn tay (k trong 0,8–1,25)', gpA.k >= 0.8 && gpA.k <= 1.25, gpA.note);
      const ag = autoGen(chibi, { clip: atkC });
      push('Auto Gen: tự ghép Kiếm vào tay trống (chibi)', ag.ok, ag.ok ? ag.suggestion.reason : (ag.missing || []).join('; '));
      if (ag.ok) {
        push('Auto Gen: vũ khí bám tay mọi frame Attack (≤ 2 mm)', ag.clip && ag.clip.maxSlipMm <= 2, `trượt tối đa ${ag.clip.maxSlipMm} mm · ${ag.clip.frames} frame`);
        push('Auto Gen: không xuyên thân (Attack, chibi)', ag.clip && ag.clip.minClearMm >= 0, `khoảng trống nhỏ nhất ${ag.clip.minClearMm} mm`);
        push('Auto Gen: ngón tay ôm chuôi (không hở/xuyên)', !!(ag.wrap && ag.wrap.ok), ag.wrap ? `${ag.wrap.nFingers} ngón · xa trục nhất ${ag.wrap.maxMm} mm` : (ag.wrap.missing || []).join('; '), (ag.wrap && ag.wrap.missing || []).join('; '));
        const sug2 = suggestWeapon(chibi, {});
        push('Auto Gen: 1 tay đã có vũ khí → chỉ gợi ý tay còn trống', sug2.type != null && sug2.hand === 'L', sug2.reason);
        const ag2 = autoGen(chibi, {});
        push('Auto Gen: ghép lần 2 vào tay trống còn lại (giữ vũ khí tay 1)', ag2.ok && ag2.hand === 'L' && listAttached(chibi).length === 2, ag2.ok ? `${ag2.suggestion.reason} · đang cầm ${listAttached(chibi).length} vũ khí` : (ag2.missing || []).join('; '));
        if (ag2.ok) { const m2 = measureGripAll(chibi, atkC, { att: ag2.attach }); push('Auto Gen: vũ khí thứ 2 bám tay (≤ 2 mm)', m2.ok && m2.maxSlipMm <= 2, `trượt tối đa ${m2.maxSlipMm} mm`); }
        const sug3 = suggestWeapon(chibi, {});
        push('Auto Gen: cả 2 tay đã có vũ khí → từ chối gợi ý', sug3.type == null, sug3.reason);
        const ag3 = autoGen(chibi, {});
        push('Auto Gen: cả 2 tay đã có vũ khí → từ chối ghép', !ag3.ok, (ag3.missing || []).join('; '));
        detachAll(chibi, {});
      }
    } catch (e) { push('Auto Gen (chibi)', false, e.message); }
    if (monk) try {
      const emptyM = detectEmptyHands(monk);
      push('Auto Gen: phát hiện 2 tay trống (hòa thượng)', emptyM.free.length === 2, 'tay phải + tay trái trống');
      const chM = detectCharacter(monk, {});
      push('Auto Gen: nhận dạng hòa thượng (áo rộng + clip võ)', chM.kind === 'monk', `kind=${chM.kind} · áo ${chM.robe} · tín hiệu: ${chM.signals.join('; ')}`);
      const sugM = suggestWeapon(monk, {});
      push('Auto Gen: gợi ý Gậy 2 tay cho hòa thượng', sugM.type === 'staff' && sugM.hand === 'R', sugM.reason);
      const walkM = monk.anims.find(a => /walk/i.test(a.name));
      const agM = autoGen(monk, { clip: walkM });
      push('Auto Gen: tự ghép Gậy vào tay trống (hòa thượng)', agM.ok, agM.ok ? agM.suggestion.reason : (agM.missing || []).join('; '));
      if (agM.ok) {
        push('Auto Gen: trượng bám tay mọi frame Walk (≤ 2 mm)', agM.clip && agM.clip.maxSlipMm <= 2, `trượt tối đa ${agM.clip.maxSlipMm} mm · ${agM.clip.frames} frame`);
        push('Auto Gen: trượng không xuyên thân (Walk, hòa thượng)', agM.clip && agM.clip.minClearMm >= 0, `khoảng trống nhỏ nhất ${agM.clip.minClearMm} mm`);
        push('Auto Gen: tay phụ bám chuôi sau Auto Gen (≤ 15 mm)', agM.carry && agM.carry.offErrMm <= 15, agM.carry ? `lệch tay phụ ${agM.carry.offErrMm} mm · nghiêng gậy ${agM.carry.tiltDeg}°` : 'không có bước tay phụ');
        push('Auto Gen: ngón tay ôm chuôi (hòa thượng, chỉ ngón trỏ)', !!(agM.wrap && agM.wrap.ok), agM.wrap ? `${agM.wrap.nFingers} ngón đo được · xa nhất ${agM.wrap.maxMm} mm` : 'không đo được', agM.wrap ? (agM.wrap.note || (agM.wrap.missing || []).join('; ')) : '');
        detachAll(monk, {});
      }
    } catch (e) { push('Auto Gen (hòa thượng)', false, e.message); }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }
  function scMeshHasNoWeapon(sc) { return !sc.meshes.some(m => /^Weapon_/.test(m.name || '')); }
  /* importWeapon là async (FBX.parse async) — selfCheck đồng bộ nên dùng nhánh
     scene-đã-parse đồng bộ: sao chép đúng các bước của importWeapon. */
  function awaitImportSync(sc, donor) {
    const src = donor.meshes.reduce((bi, m, i) => m.pos.length > donor.meshes[bi].pos.length ? i : bi, 0);
    const m0 = donor.meshes[src], nv = m0.pos.length / 3;
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let v = 0; v < nv; v++) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], m0.pos[v * 3 + c]); hi[c] = Math.max(hi[c], m0.pos[v * 3 + c]); }
    const ext = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    let longAxis = 0; if (ext[1] > ext[longAxis]) longAxis = 1; if (ext[2] > ext[longAxis]) longAxis = 2;
    const H = SK.height(sc).h || 1, lenM = ext[longAxis], scale = 1;
    const perm = [0, 1, 2].filter(a => a !== longAxis);
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) { const p = [m0.pos[v * 3], m0.pos[v * 3 + 1], m0.pos[v * 3 + 2]];
      P.set([(p[perm[0]] - (lo[perm[0]] + hi[perm[0]]) / 2), (p[longAxis] - lo[longAxis]), (p[perm[1]] - (lo[perm[1]] + hi[perm[1]]) / 2)], v * 3);
      const n = m0.nrm ? [m0.nrm[v * 3], m0.nrm[v * 3 + 1], m0.nrm[v * 3 + 2]] : [0, 1, 0];
      N.set(M.norm([n[perm[0]], n[longAxis], n[perm[1]]]), v * 3); }
    const groups = new Map();
    groups.set('imp', { color: (m0.color || [0.8, 0.8, 0.85, 1]).slice(), P: Array.from(P), N: Array.from(N), I: Array.from(m0.idx) });
    const def = { label: 'Vũ khí nhập', len: lenM / H, grip: 0.5 * lenM / H, gripAngle: 0, hands: 'R', handPreset: 'sword', offAt: null };
    const r = attach(sc, 'imported', { def, groups, lenM, gripM: 0.5 * lenM, imported: true });
    return r.ok ? { ...r, donorMeshes: donor.meshes.length, donorMesh: src, donorVerts: nv, donorName: m0.name, longAxis: ['X', 'Y', 'Z'][longAxis], scaleUsed: scale } : r;
  }
  /* đẩy hàng kiểm thử vào bảng TESTS (nhóm 'AO') — điều phối viên nối vào 11_tests.js */
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('AO', 'WEAPONS.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('AO', 'Vũ khí · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AO', 'Vũ khí · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'WEAPONS.selfCheck()'));
  }

  return { TYPES, types, typeDef, buildParts, gripFrame, placeGroups, shaftPointRest, gripWorldAt,
    st, attach, detach, detachAll, listAttached, reattach, switchHand, setGripPoint, setGripAngle, setTiltAngle, setScale,
    applyGripPreset, bakeGripToClip, measureGripAll, measureOffHand, bakeOffHand,
    selectOffAt, poseTwoHandCarry, cloneAnim, armChain, solveArm,
    bodyRadius, bodyProfile, clearanceAt, measurePenetration, trailPoints, slashArc, swingAngles,
    synthAttack, synthWalk, importWeapon, importWeaponFromScene, exportGLB, exportBVH,
    handLenMm, robeRatio, detectCharacter, detectEmptyHands, suggestWeapon, gripPointAuto,
    measureFingerWrap, refineWrapPose, autoGen,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.WEAPONS = WEAPONS;
