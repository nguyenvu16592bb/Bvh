"use strict";
/* ===================================================================================
   11_rig.js — DỰNG XƯƠNG + GẮN DA
   • Bộ tạo xương theo tỉ lệ: người thường / anh hùng / trẻ em / lùn (dwarf) / chibi 3 · 2.5 · 2 · 1.5 đầu,
     tuỳ chỉnh chiều cao, số "đầu", cỡ đầu, chân, tay, vai, hông, cổ, bàn tay, bàn chân, góc tay (T → A),
     ngón tay (5 ngón × 3 đốt), đuôi, tai, tóc đuôi ngựa — tên xương theo Mixamo / Tripo / Unreal / BVH.
   • Đo mesh chưa rig (lấy mẫu theo diện tích tam giác) → tự đoán đáy chậu, vai, cổ, góc tay, độ rộng → khớp xương.
   • Gắn da: weight tự động theo khoảng cách tới đoạn xương + khuếch tán trên lưới (xấp xỉ "bone heat"),
     tách trái/phải, đầu cứng, tối đa 4 xương/đỉnh, gộp đỉnh trùng; công cụ làm mượt / chuẩn hoá / đối xứng / cọ vẽ;
     thống kê + thử uốn (độ giãn cạnh, tam giác sụp) + clip ROM kiểm tra biến dạng.
   =================================================================================== */
const RIG = (() => {
  /* tỉ lệ theo chiều cao H: leg = đáy chậu/H, arm = vai→cổ tay/H, sh = khớp vai x/H, hip = khớp háng x/H,
     neck = cổ→đầu/H, hand, foot = dài bàn tay/chân /H, ankle = cao cổ chân/H, limb = hệ số độ dày chi (mesh) */
  const PROPS = {
    normal: { label: 'Người thường (7.5 đầu)', heads: 7.5, leg: 0.47, arm: 0.295, sh: 0.098, hip: 0.051, neck: 0.056, hand: 0.056, foot: 0.124, ankle: 0.05, limb: 1, belly: 1 },
    hero: { label: 'Anh hùng (8.5 đầu)', heads: 8.5, leg: 0.5, arm: 0.31, sh: 0.112, hip: 0.05, neck: 0.055, hand: 0.055, foot: 0.12, ankle: 0.048, limb: 1.1, belly: 1 },
    kid: { label: 'Trẻ em (5.5 đầu)', heads: 5.5, leg: 0.42, arm: 0.28, sh: 0.09, hip: 0.055, neck: 0.04, hand: 0.06, foot: 0.13, ankle: 0.05, limb: 1.05, belly: 1.1 },
    dwarf: { label: 'Thấp lùn / Dwarf (4.2 đầu)', heads: 4.2, leg: 0.3, arm: 0.27, sh: 0.13, hip: 0.075, neck: 0.025, hand: 0.075, foot: 0.15, ankle: 0.055, limb: 1.55, belly: 1.45 },
    chibi3: { label: 'Chibi 3 đầu', heads: 3, leg: 0.3, arm: 0.235, sh: 0.085, hip: 0.06, neck: 0.025, hand: 0.07, foot: 0.15, ankle: 0.06, limb: 1.35, belly: 1.15 },
    chibi25: { label: 'Chibi 2.5 đầu', heads: 2.5, leg: 0.26, arm: 0.215, sh: 0.08, hip: 0.062, neck: 0.02, hand: 0.072, foot: 0.155, ankle: 0.062, limb: 1.45, belly: 1.2 },
    chibi2: { label: 'Chibi 2 đầu (SD)', heads: 2, leg: 0.22, arm: 0.195, sh: 0.075, hip: 0.063, neck: 0.016, hand: 0.075, foot: 0.16, ankle: 0.065, limb: 1.6, belly: 1.25 },
    monk: { label: 'Mẫu: Hòa thượng chibi (2.7 đầu, áo cà sa)', heads: 2.6824, leg: 0.3139, arm: 0.1526, sh: 0.1627, hip: 0.104, neck: 0.004, hand: 0.143, foot: 0.1367, ankle: 0.0608, limb: 1.7, belly: 1.55,
      headJ: 0.0417, zHead: -0.0421, shDrop: 0.0807, armSplit: 0.1971, legZ: -0.031, footZ: 0.0152, footX: 1.1183, clavY: 0.0538, clavK: 0.3472, toeK: 0.6196, toeY: 0.0066, legSplit: 0.417 },
    chibi15: { label: 'Siêu chibi 1.6 đầu', heads: 1.6, leg: 0.17, arm: 0.17, sh: 0.07, hip: 0.065, neck: 0.012, hand: 0.08, foot: 0.17, ankle: 0.07, limb: 1.8, belly: 1.3 },
  };
  const defaults = (kind = 'normal') => ({ kind, H: kind === 'monk' ? 1.0 : kind.startsWith('chibi') ? 1.0 : kind === 'dwarf' ? 1.3 : kind === 'kid' ? 1.2 : 1.78, headSize: 1, legK: 1, armK: 1, shK: 1, hipK: 1, neckK: 1,
    handK: 1, footK: 1, armAngle: 0, fingers: false, tail: 0, ears: false, hair: 0, yaw: 0, offset: [0, 0, 0], ...PROPS[kind] });

  /* ---------------- bố cục khớp (vị trí world, nhìn +Z, trái = +X) ---------------- */
  function layout(p) {
    const H = p.H, out = []; const add = (n, par, pos) => out.push([n, par, pos]);
    const headH = Math.min(H / p.heads * p.headSize, H * 0.62), headY = H - (1 - (p.headJ ?? 0.24)) * headH, zl = (p.zHead || 0) * H;
    const neckY = Math.max(Math.min(headY - p.neck * p.neckK * H, H - headH - 0.008 * H), H * 0.25), armY = neckY - (p.shDrop ?? Math.max(0.022, 0.034 * Math.min(1, p.heads / 7.5))) * H;
    const ankleY = p.ankle * H, crotch = Math.min(p.leg * p.legK * H, armY - 0.2 * (armY - ankleY));
    const uplegY = crotch + 0.025 * H, hipsY = Math.min(uplegY + 0.03 * H, armY - 0.08 * H);
    add('Hips', null, [0, hipsY, 0]);
    const sp = (t, z) => [0, hipsY + (neckY - hipsY) * t, z * H + zl * t];
    add('Spine', 'Hips', sp(0.2, 0.003)); add('Spine1', 'Spine', sp(0.44, 0.006)); add('Spine2', 'Spine1', sp(0.7, 0.003));
    add('Neck', 'Spine2', [0, neckY, -0.003 * H + zl]); add('Head', 'Neck', [0, headY, 0.008 * H + zl]); add('HeadTop_End', 'Head', [0, H, 0.011 * H + zl]);
    const shX = p.sh * p.shK * H, a = p.armAngle * M.D2R, armL = p.arm * p.armK * H, handL = p.hand * p.handK * H;
    const hipX = p.hip * p.hipK * H, footL = p.foot * p.footK * H;
    for (const [S, sg] of [['Left', 1], ['Right', -1]]) {
      const d = [sg * Math.cos(a), -Math.sin(a), 0];
      const zs = zl * M.clamp((armY - hipsY) / Math.max(neckY - hipsY, 1e-6), 0, 1), clav = [sg * shX * (p.clavK ?? 0.34), armY + (p.clavY ?? 0.003) * H, zs], arm = [sg * shX, armY, -0.005 * H + zs];
      const asp = p.armSplit ?? 0.524, elbow = M.add(arm, M.scl(d, armL * asp)), wrist = M.add(elbow, M.scl(d, armL * (1 - asp)));
      add(S + 'Shoulder', 'Spine2', clav); add(S + 'Arm', S + 'Shoulder', arm); add(S + 'ForeArm', S + 'Arm', elbow); add(S + 'Hand', S + 'ForeArm', wrist);
      if (!p.fingers) add(S + 'HandEnd', S + 'Hand', M.add(wrist, M.scl(d, handL)));
      else {
        const fz = [0, 0, 1], up = M.cross(fz, d).map(v => v * sg); // pháp tuyến mu bàn tay ~ +Y
        // v8 · Đội O — TAY NGHỈ CONG TỰ NHIÊN (user báo tay mặc định xòe ngón):
        // từng đốt cong dần về phía lòng bàn tay: gốc 15° / giữa 15° / ngọn 10°
        // (tổng ~40°, tương đương curl ~0.15–0.25 × giới hạn IKFK2), thay vì duỗi
        // thẳng dọc hướng cánh tay; gốc các ngón khép sát nhau hơn (hệ số xoè nghỉ
        // 0.4) thay vì xòe rộng. Cơ chế: chỉ đổi VỊ TRÍ nghỉ của khớp (hướng từng
        // đốt), xoay nghỉ vẫn là đơn vị — nên đo xoay so với nghỉ
        // (fingerCurlAboutAxis) ở rest vẫn = 0, kỳ vọng góc của mọi preset không
        // đổi; SKELAI.commit dựng lại qua RIG.build → layout này nên rig AI cũng
        // cong theo. Mesh nhập vào không đổi ở rest (IBM tính lại từ worldRest
        // mới); mesh ma-nơ-canh (tube nối theo khớp) cong theo thật.
        const REST_CURL = [15, 15, 10], REST_CURL_THUMB = [10, 10, 8], REST_SPREAD_K = 0.4;
        const curlAx = M.norm(M.cross(d, up));
        const curlDir = (v0, i) => M.m3v(M.axisAngle(curlAx, -REST_CURL[i] * M.D2R), v0);
        const fing = [['Index', 0.3, 1], ['Middle', 0.1, 1.06], ['Ring', -0.1, 0.98], ['Pinky', -0.3, 0.82]];
        for (const [fn, off, lk] of fing) { let q = M.add(wrist, M.add(M.scl(d, handL * 0.46), M.scl(fz, handL * off * 0.7 * REST_SPREAD_K))); add(`${S}Hand${fn}1`, S + 'Hand', q);
          const seg = [0.24, 0.16, 0.13].map(x => x * handL * lk);
          let dir = d.slice();
          for (let i = 0; i < 3; i++) { dir = curlDir(dir, i); q = M.add(q, M.scl(dir, seg[i])); add(`${S}Hand${fn}${i + 2}`, `${S}Hand${fn}${i + 1}`, q); } }
        const td = M.norm(M.add(M.add(M.scl(d, 0.55), M.scl(fz, 0.75)), M.scl(up, -0.2)));
        let q = M.add(wrist, M.add(M.scl(d, handL * 0.12), M.add(M.scl(fz, handL * 0.18), M.scl(up, -0.04 * handL)))); add(`${S}HandThumb1`, S + 'Hand', q);
        // ngón cái dùng trục gập RIÊNG (⊥ hướng cái, trong mặt phẳng gập của cái):
        // xoay quanh trục chung cross(d,up) chỉ cong được ~60% (hướng cái chếch
        // ~37° khỏi trục đó — đo Node: 9,1°/6° thay vì 15°/10°), còn lại thành vung ngang.
        // Cái cong ít hơn 4 ngón ([10,10,8], tổng ~28°) để đối xứng về lòng bàn tay
        // ở ~10–15° (cong [15,15,10] đẩy đối xứng lên 17,2°).
        const thAx = M.norm(M.cross(td, up));
        let tdir = td.slice();
        for (let i = 0; i < 3; i++) { tdir = M.m3v(M.axisAngle(thAx, -REST_CURL_THUMB[i] * M.D2R), tdir); q = M.add(q, M.scl(tdir, handL * [0.2, 0.17, 0.14][i])); add(`${S}HandThumb${i + 2}`, `${S}HandThumb${i + 1}`, q); }
      }
      const lz = (p.legZ ?? 0) * H, fz0 = (p.footZ ?? -0.011) * H, upleg = [sg * hipX, uplegY, lz], ankle = [sg * hipX * (p.footX ?? 1), ankleY, fz0], knee = [sg * hipX * (1 + (p.footX ?? 1)) / 2, ankleY + (uplegY - ankleY) * (p.legSplit ?? 0.49), (lz + fz0) / 2 + 0.015 * H];
      add(S + 'UpLeg', 'Hips', upleg); add(S + 'Leg', S + 'UpLeg', knee); add(S + 'Foot', S + 'Leg', ankle);
      add(S + 'ToeBase', S + 'Foot', [ankle[0], (p.toeY ?? 0.011) * H, ankle[2] + footL * (p.toeK ?? 0.64)]); add(S + 'Toe_End', S + 'ToeBase', [ankle[0], (p.toeY ?? 0.011) * H, ankle[2] + footL]);
      if (p.ears) { const e0 = [sg * headH * 0.42, headY + headH * 0.42, 0]; add(S + 'Ear', 'Head', e0); add(S + 'Ear_End', S + 'Ear', M.add(e0, [sg * headH * 0.18, headH * 0.32, -headH * 0.03])); }
    }
    if (p.tail > 0) { const n = Math.round(p.tail), L = Math.max(0.35, 0.5 * (hipsY / H)) * H; let q = [0, hipsY - 0.02 * H, -0.06 * H * p.belly * p.limb], prev = 'Hips';
      for (let i = 1; i <= n + 1; i++) { const nm = i <= n ? 'Tail' + i : 'Tail_End'; add(nm, prev, q.slice()); prev = nm; const t = i / (n + 1); q = M.add(q, M.scl(M.norm([0, -0.6 + 1.1 * t, -1]), L / (n + 1))); } }
    if (p.hair > 0) { const n = Math.round(p.hair); let q = [0, headY + headH * 0.62, -headH * 0.42], prev = 'Head';
      for (let i = 1; i <= n + 1; i++) { const nm = i <= n ? 'Hair' + i : 'Hair_End'; add(nm, prev, q.slice()); prev = nm; q = M.add(q, M.scl(M.norm([0, -1, -0.35 + 0.1 * i]), headH * 0.9 / (n + 1))); } }
    // xoay + dời theo mesh
    if (p.yaw || (p.offset && p.offset.some(v => v))) { const R = M.axisAngle([0, 1, 0], p.yaw * M.D2R); for (const o of out) o[2] = M.add(M.m3v(R, o[2]), p.offset || [0, 0, 0]); }
    return { joints: out, headH, crotch, armY, neckY, hipsY, ankleY };
  }
  /* lấy tỉ lệ từ rig có sẵn (vd. nhân vật mẫu) → tham số bộ tạo xương */
  function extract(sc, label) {
    const R = SK.roles(sc), W = SK.worldRest(sc), hh = SK.height(sc), lo = hh.lo, H = hh.h; const P = r => R[r] != null ? M.sub(M.m4pos(W[R[r]]), [0, lo, 0]) : null;
    const need = ['hips', 'head', 'upperarm_L', 'hand_L', 'upperleg_L', 'foot_L']; const miss = need.filter(r => R[r] == null); if (miss.length) throw new Error('Rig mẫu thiếu vai trò: ' + miss.join(', '));
    const hips = P('hips'), head = P('head'), neck = P('neck') || M.lerp3(hips, head, 0.9), ua = P('upperarm_L'), la = P('lowerarm_L'), hand = P('hand_L'), ul = P('upperleg_L'), ft = P('foot_L'), toe = P('toe_L'), sh = P('shoulder_L');
    const kids = j => sc.nodes[j].children.filter(c => sc.joints.includes(c)); const tipOf = j => { let c = j, d = 0; while (kids(c).length && d < 6) { c = kids(c)[0]; d++; } return M.sub(M.m4pos(W[c]), [0, lo, 0]); };
    const chin = neck[1] + 0.008 * H; const headH = Math.max(H - chin, 0.05 * H); const armL = M.dist(ua, la || hand) + M.dist(la || ua, hand);
    const handTip = tipOf(R.hand_L), toeTip = R.toe_L != null ? tipOf(R.toe_L) : toe || M.add(ft, [0, 0, 0.1 * H]);
    const base = Object.keys(PROPS).map(k => [k, Math.abs(PROPS[k].heads - H / headH)]).sort((a, b) => a[1] - b[1])[0][0];
    const p = { ...defaults(base), label: label || ('Mẫu: ' + sc.name), H, heads: H / headH, headSize: 1, headJ: M.clamp((head[1] - chin) / headH, 0, 0.6), neck: 0.004, neckK: 1,
      leg: (ul[1] - 0.025 * H) / H, sh: Math.abs(ua[0] - hips[0]) / H, hip: Math.abs(ul[0] - hips[0]) / H, arm: armL / H, hand: Math.max(M.dist(hand, handTip), 0.02 * H) / H,
      foot: Math.max(Math.abs(toeTip[2] - ft[2]), 0.05 * H) / H, ankle: ft[1] / H, armAngle: Math.atan2(ua[1] - hand[1], Math.abs(hand[0] - ua[0])) * M.R2D,
      zHead: (head[2] - hips[2]) / H, shDrop: Math.max(0, (neck[1] - ua[1]) / H), armSplit: la ? M.dist(ua, la) / armL : 0.524, legZ: (ul[2] - hips[2]) / H, footZ: (ft[2] - hips[2]) / H, footX: Math.abs(ft[0] - hips[0]) / Math.max(Math.abs(ul[0] - hips[0]), 1e-6),
      clavY: sh ? (sh[1] - ua[1]) / H : 0.003, toeK: toe ? M.clamp((toe[2] - ft[2]) / Math.max(toeTip[2] - ft[2], 1e-6), 0.2, 0.95) : 0.64, toeY: toe ? toe[1] / H : 0.011,
      legSplit: P('lowerleg_L') ? (P('lowerleg_L')[1] - ft[1]) / Math.max(ul[1] - ft[1], 1e-6) : 0.49, clavK: sh ? M.clamp(Math.abs(sh[0] - hips[0]) / Math.max(Math.abs(ua[0] - hips[0]), 1e-6), 0.05, 0.9) : 0.34, fingers: false, offset: [hips[0], lo, hips[2]] };
    p.kind = 'custom'; return p;
  }
  /* tên Unreal cho ngón/phụ */
  const UEX = c => { let m = c.match(/^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)(\d)$/); if (m) return `${m[2].toLowerCase()}_0${m[3]}_${m[1][0].toLowerCase()}`;
    m = c.match(/^(Left|Right)Ear(_End)?$/); if (m) return `ear_${m[1][0].toLowerCase()}${m[2] ? '_end' : ''}`;
    m = c.match(/^(Tail|Hair)(\d+)$/); if (m) return `${m[1].toLowerCase()}_0${m[2]}`; m = c.match(/^(Tail|Hair)_End$/); if (m) return m[1].toLowerCase() + '_end'; return null; };
  function nameFor(preset, canon) { const P = SK.PRESETS[preset] || SK.PRESETS.mixamo; if (preset === 'unreal') { const u = UEX(canon); if (u) return u; } return P.name(canon); }

  /* dựng Scene từ tham số (rest = T/A-pose, xoay nghỉ = đơn vị). withMesh: thân ma-nơ-canh + gắn da tự động */
  function build(p, preset = 'mixamo', withMesh = true, bindOpts = {}) {
    const P = SK.PRESETS[preset] || SK.PRESETS.mixamo, L = layout(p), sc = SK.newScene((p.kind || 'custom') + '_' + preset); sc.source = 'builtin'; sc.preset = preset; sc.rigParams = JSON.parse(JSON.stringify(p));
    let rootIdx = null; if (P.root) { sc.nodes.push({ name: P.root, parent: null, children: [], t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }); rootIdx = 0; }
    const idx = {}, pos = {};
    for (const [n, par, wp] of L.joints) { pos[n] = wp; const parent = par ? idx[par] : rootIdx, pw = par ? pos[par] : [0, 0, 0];
      sc.nodes.push({ name: nameFor(preset, n), canon: n, parent, children: [], t: M.sub(wp, pw), r: [0, 0, 0, 1], s: [1, 1, 1] }); idx[n] = sc.nodes.length - 1;
      if (parent != null) sc.nodes[parent].children.push(idx[n]); sc.joints.push(idx[n]); }
    const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j]));
    if (withMesh) { sc.meshes.push(bodyMesh(p, L, pos)); bind(sc, Object.assign({ method: 'heat', iters: 6 }, bindOpts)); }
    return sc;
  }

  /* ---------------- thân ma-nơ-canh (chưa weight, toạ độ world) ---------------- */
  function bodyMesh(p, L, pos) {
    const Pp = [], Nn = [], I = [], H = p.H, lk = p.limb, R = (x) => x * H * lk;
    const yawR = M.axisAngle([0, 1, 0], (p.yaw || 0) * M.D2R);
    const tube = (a, b, ra, rb, sx = 1, sz = 1, sides = 14, rings = 6, caps = true) => {
      const d = M.norm(M.sub(b, a)); let u = M.m3v(yawR, [1, 0, 0]); if (Math.abs(M.dot(u, d)) > 0.8) u = M.m3v(yawR, [0, 0, 1]);
      u = M.norm(M.sub(u, M.scl(d, M.dot(u, d)))); const v = M.cross(d, u); const base = Pp.length / 3; const len = M.dist(a, b);
      // dạng viên nang: thêm vòng bán cầu ở 2 đầu
      const prof = []; const capN = caps ? 3 : 0;
      for (let i = capN; i >= 1; i--) { const t = i / capN * Math.PI / 2; prof.push([-Math.sin(t) * ra, Math.cos(t), ra]); }
      for (let r = 0; r <= rings; r++) { const t = r / rings; prof.push([t * len, 1, ra + (rb - ra) * t]); }
      for (let i = 1; i <= capN; i++) { const t = i / capN * Math.PI / 2; prof.push([len + Math.sin(t) * rb, Math.cos(t), rb]); }
      for (const [x, sc_, rr] of prof) { const c = M.add(a, M.scl(d, x));
        for (let k = 0; k < sides; k++) { const an = 2 * Math.PI * k / sides, cx = Math.cos(an) * sx, cz = Math.sin(an) * sz; const dir = M.add(M.scl(u, cx), M.scl(v, cz));
          Pp.push(...M.add(c, M.scl(dir, rr * sc_ + 1e-5))); const nrm = M.norm(M.add(M.scl(M.add(M.scl(u, Math.cos(an) / sx), M.scl(v, Math.sin(an) / sz)), sc_), M.scl(d, x < 0 ? -(1 - sc_) : x > len ? (1 - sc_) : 0))); Nn.push(...nrm); } }
      const nr = prof.length; for (let r = 0; r < nr - 1; r++) for (let k = 0; k < sides; k++) { const a0 = base + r * sides + k, a1 = base + r * sides + (k + 1) % sides, b0 = a0 + sides, b1 = a1 + sides; I.push(a0, a1, b0, a1, b1, b0); }
      for (const [ring, flip] of [[0, true], [nr - 1, false]]) { const ci = Pp.length / 3, c = M.add(a, M.scl(d, prof[ring][0])); Pp.push(...c); Nn.push(...M.scl(d, flip ? -1 : 1));
        for (let k = 0; k < sides; k++) { const x0 = base + ring * sides + k, x1 = base + ring * sides + (k + 1) % sides; if (flip) I.push(ci, x0, x1); else I.push(ci, x1, x0); } } };
    const ell = (c, rx, ry, rz, lat = 14, lon = 20) => { const base = Pp.length / 3;
      for (let i = 0; i <= lat; i++) { const th = Math.PI * i / lat; for (let k = 0; k <= lon; k++) { const ph = 2 * Math.PI * k / lon;
        const s = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; const lp = [s[0] * rx, s[1] * ry, s[2] * rz];
        Pp.push(...M.add(c, M.m3v(yawR, lp))); Nn.push(...M.norm(M.m3v(yawR, [s[0] / rx, s[1] / ry, s[2] / rz]))); } }
      for (let i = 0; i < lat; i++) for (let k = 0; k < lon; k++) { const a = base + i * (lon + 1) + k, b = a + lon + 1; I.push(a, b, a + 1, a + 1, b, b + 1); } };
    const be = p.belly;
    // thân: hông → ngực (elip rộng ngang), cổ, đầu
    const tra = R(0.075) * be, gy0 = p.offset ? p.offset[1] : 0, tb = Math.min(L.crotch + gy0 + tra * 0.85, pos.Spine1[1] - 0.02 * H);   // đáy thân ≈ đáy chậu
    tube([pos.Hips[0], tb, pos.Hips[2]], pos.Spine1, tra, R(0.07) * be, 1.35, 0.95, 16, 6);
    tube(pos.Spine1, M.lerp3(pos.Spine2, pos.Neck, 0.55), R(0.07) * be, R(0.06) * Math.max(1, be * 0.9), 1.45, 0.9, 16, 6);
    tube(pos.Neck, M.lerp3(pos.Neck, pos.Head, 1.0), R(0.026), R(0.028), 1, 1, 10, 3);
    const hh = L.headH, hc = M.add(pos.HeadTop_End, M.m3v(yawR, [0, -0.5 * hh, 0.03 * hh]));
    ell(hc, hh * 0.47, hh * 0.5, hh * 0.47);
    for (const S of ['Left', 'Right']) {
      tube(pos[S + 'Shoulder'], pos[S + 'Arm'], R(0.032), R(0.034), 1, 1, 10, 3);
      tube(pos[S + 'Arm'], pos[S + 'ForeArm'], R(0.034), R(0.029), 1, 1, 12, 6);
      tube(pos[S + 'ForeArm'], pos[S + 'Hand'], R(0.029), R(0.023), 1, 1, 12, 6);
      const handEnd = pos[S + 'HandEnd'] || pos[S + 'HandMiddle1'];
      if (pos[S + 'HandMiddle1']) { tube(pos[S + 'Hand'], pos[S + 'HandMiddle1'], R(0.022), R(0.02), 1.5, 0.6, 10, 3);
        for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) for (let i = 1; i <= 3; i++) tube(pos[`${S}Hand${f}${i}`], pos[`${S}Hand${f}${i + 1}`], R(0.0075) * (f === 'Thumb' ? 1.2 : 1), R(0.0065), 1, 1, 6, 2); }
      else tube(pos[S + 'Hand'], handEnd, R(0.024), R(0.02), 1.4, 0.65, 10, 3);
      tube(pos[S + 'UpLeg'], pos[S + 'Leg'], R(0.05), R(0.038), 1, 1, 14, 6);
      tube(pos[S + 'Leg'], pos[S + 'Foot'], R(0.037), R(0.028), 1, 1, 14, 6);
      const gy = p.offset ? p.offset[1] : 0, fr = Math.min(R(0.026), 0.45 * (pos[S + 'Foot'][1] - gy) / 0.8), lift = q => [q[0], gy + fr * 0.8, q[2]];
      const heel = lift(M.add(pos[S + 'Foot'], M.m3v(yawR, [0, 0, -0.03 * H + fr])));
      tube(heel, lift(pos[S + 'ToeBase']), fr, fr, 1.2, 0.8, 10, 4);
      tube(lift(pos[S + 'ToeBase']), lift(M.add(pos[S + 'Toe_End'], M.m3v(yawR, [0, 0, -fr * 0.8]))), fr * 0.92, fr * 0.7, 1.25, 0.8, 10, 2);
      if (pos[S + 'Ear']) tube(pos[S + 'Ear'], pos[S + 'Ear_End'], hh * 0.07, hh * 0.02, 1, 0.5, 8, 3);
    }
    for (const base of ['Tail', 'Hair']) { let i = 1; while (pos[base + i]) { const nx = pos[base + (i + 1)] || pos[base + '_End']; const r0 = (base === 'Tail' ? R(0.028) : hh * 0.07) * (1 - 0.12 * i); tube(pos[base + i], nx, r0, r0 * 0.85, 1, 1, 10, 3); i++; } }
    return { name: 'Body', pos: new Float32Array(Pp), nrm: new Float32Array(Nn), uv: null, jnt: new Uint16Array(Pp.length / 3 * 4), wgt: new Float32Array(Pp.length / 3 * 4), idx: new Uint32Array(I), color: [0.78, 0.76, 0.82, 1], image: null };
  }

  /* ---------------- vị trí world hiện tại của mesh (skin theo rest) ---------------- */
  function restPN(sc, m) {
    const nv = m.pos.length / 3; const hasW = sc.joints.length && m.wgt && m.wgt.length === nv * 4 && m.wgt.some(x => x > 0);
    if (!hasW) return { P: Float32Array.from(m.pos), N: Float32Array.from(m.nrm) };
    const W = SK.worldRest(sc); const S = sc.joints.map((j, k) => M.m4mul(W[j], sc.ibm[k])); const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3);
    for (let v = 0; v < nv; v++) { const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]], n = [m.nrm[v * 3], m.nrm[v * 3 + 1], m.nrm[v * 3 + 2]]; let x = [0, 0, 0], y = [0, 0, 0];
      for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w <= 0) continue; const Sm = S[m.jnt[v * 4 + c]]; x = M.add(x, M.scl(M.m4pt(Sm, p), w)); y = M.add(y, M.scl(M.m4dir(Sm, n), w)); }
      P.set(x, v * 3); N.set(M.norm(y), v * 3); }
    return { P, N };
  }
  const allPoints = sc => { const out = []; for (const m of sc.meshes) { const { P } = restPN(sc, m); for (let i = 0; i < P.length; i += 3) out.push([P[i], P[i + 1], P[i + 2]]); } return out; };
  /* lấy mẫu điểm đều theo diện tích tam giác (để đo mesh low-poly cho đúng) */
  function samplePoints(sc, N = 24000) {
    const tris = []; let total = 0;
    for (const m of sc.meshes) { const { P } = restPN(sc, m); for (let t = 0; t < m.idx.length; t += 3) { const a = m.idx[t] * 3, b = m.idx[t + 1] * 3, c = m.idx[t + 2] * 3;
      const A = [P[a], P[a + 1], P[a + 2]], B = [P[b], P[b + 1], P[b + 2]], C = [P[c], P[c + 1], P[c + 2]]; const ar = M.len(M.cross(M.sub(B, A), M.sub(C, A))) / 2; if (ar <= 0) continue; total += ar; tris.push([A, B, C, total]); } }
    const out = []; if (!tris.length) return allPoints(sc); let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < N; i++) { const r = rnd() * total; let lo = 0, hi = tris.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (tris[mid][3] < r) lo = mid + 1; else hi = mid; }
      const [A, B, C] = tris[lo]; let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } out.push(M.add(A, M.add(M.scl(M.sub(B, A), u), M.scl(M.sub(C, A), v)))); }
    for (const t of tris) out.push(t[0]);
    return out;
  }

  /* ---------------- đo mesh hình người → tham số xương ---------------- */
  function analyze(sc, o = {}) {
    const yaw = (o.yaw || 0) * M.D2R, Rin = M.axisAngle([0, 1, 0], -yaw);
    let pts = samplePoints(sc, o.samples || 24000); if (pts.length < 50) throw new Error('Mesh quá ít điểm');
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const q of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
    const H = hi[1] - lo[1]; if (!(H > 1e-6)) throw new Error('Mesh phẳng');
    const ctr = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
    const C = pts.map(q => M.m3v(Rin, M.sub(q, ctr)));   // hệ chuẩn: gốc giữa chân, nhìn +Z
    // tâm ngang thật = trung vị x của nửa dưới (chân đối xứng)
    const cx = M.median(C.filter(q => q[1] < H * 0.5).map(q => q[0])); const cz = M.median(C.map(q => q[2])); for (const q of C) { q[0] -= cx; q[2] -= cz; }
    const NB = 100, bins = Array.from({ length: NB }, () => []); for (const q of C) bins[Math.min(NB - 1, Math.floor(q[1] / H * NB))].push(q);
    const yb = b => (b + 0.5) / NB * H, pct = (arr, p) => { if (!arr.length) return 0; const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
    const ext = bins.map(B => pct(B.map(q => Math.abs(q[0])), 0.985)), minC = bins.map(B => B.length ? Math.min(...B.map(q => Math.abs(q[0]))) : 1e9);
    // đáy chậu: từ dưới lên, đầu tiên có điểm sát tâm (hết khe giữa 2 chân) liên tục 3 ngăn
    // độ sâu (trước–sau) của dải giữa |x| < 1.5% H: thân người có bề dày, chỗ 2 đùi chạm nhau thì gần như không
    const zspan = bins.map(B => { const zs = B.filter(q => Math.abs(q[0]) < 0.015 * H).map(q => q[2]); return zs.length < 3 ? 0 : pct(zs, 0.95) - pct(zs, 0.05); });
    const zRef = M.median(zspan.slice(Math.floor(NB * 0.35), Math.floor(NB * 0.85)).filter(v => v > 0)) || 0.1 * H;
    let crotchB = -1; const gapT = 0.012 * H; const body = b => zspan[b] > 0.45 * zRef && minC[b] < gapT;
    let hadGap = false; for (let b = 3; b < NB * 0.75; b++) { if (!body(b)) hadGap = true; if (hadGap && body(b) && body(b + 1) && body(b + 2)) { crotchB = b; break; } }
    let crotch = crotchB > 0 ? yb(crotchB) : null, robe = false;
    const legPts = crotch ? C.filter(q => q[1] > 0.12 * H && q[1] < crotch - 0.03 * H) : [];
    const legX = legPts.length > 30 ? (M.median(legPts.filter(q => q[0] > 0).map(q => q[0])) + M.median(legPts.filter(q => q[0] < 0).map(q => -q[0]))) / 2 : null;
    const c0 = crotch ?? 0.45 * H; const torsoBins = []; for (let b = 0; b < NB; b++) { const y = yb(b); if (y > c0 + 0.03 * H && y < c0 + 0.16 * (H - c0)) torsoBins.push(ext[b]); }
    const torsoHalf = Math.max(M.median(torsoBins.length ? torsoBins : [0.12 * H]), 0.03 * H);
    // tay: điểm xa thân hơn 1.25× nửa bề rộng thân, trên đáy chậu → hồi quy y theo |x|
    const reach0 = Math.max(...ext); const armPts = C.filter(q => Math.abs(q[0]) > Math.max(torsoHalf * 1.3, 0.72 * reach0) && q[1] > c0); let armSd = 0.02 * H;
    let armAngle = 0, shY = null, reach = Math.max(...ext);
    if (armPts.length > 40) { const xs = armPts.map(q => Math.abs(q[0])), ys = armPts.map(q => q[1]); const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
      let sxy = 0, sxx = 0; for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; } const slope = sxx > 0 ? sxy / sxx : 0;
      armAngle = M.clamp(Math.atan(-slope) * M.R2D, -10, 75); const shX0 = torsoHalf * 1.05; shY = my + slope * (shX0 - mx);
      let rs = 0; for (let i = 0; i < xs.length; i++) rs += (ys[i] - (my + slope * (xs[i] - mx))) ** 2; armSd = Math.sqrt(rs / xs.length) * Math.cos(Math.atan(slope));
      reach = pct(xs, 0.995); }
    // tay theo lát dọc |x|: đường tâm (giữa mép trên & dưới) của các lát mảnh — bền với tay áo rộng / thân to
    { const sl = []; const x0 = 0.42 * reach0, x1 = 0.9 * reach0, NS = 12;
      for (let i = 0; i < NS; i++) { const a = x0 + (x1 - x0) * i / NS, b = a + (x1 - x0) / NS; const Y = C.filter(q => Math.abs(q[0]) >= a && Math.abs(q[0]) < b && q[1] > c0).map(q => q[1]); if (Y.length < 12) continue;
        const top = pct(Y, 0.97), bot = pct(Y, 0.03); if (top - bot > 0.3 * H) continue; sl.push([(a + b) / 2, top, bot]); }
      if (sl.length >= 4) { const fit = (pts) => { const mx = pts.reduce((s, q) => s + q[0], 0) / pts.length, my = pts.reduce((s, q) => s + q[1], 0) / pts.length; let sxy = 0, sxx = 0; for (const q of pts) { sxy += (q[0] - mx) * (q[1] - my); sxx += (q[0] - mx) ** 2; } const k = sxx > 0 ? sxy / sxx : 0; return [k, my - k * mx]; };
        const [kt, bt] = fit(sl.map(q => [q[0], q[1]])); const thick = M.median(sl.map(q => q[1] - q[2])); const ang = Math.atan(-kt) * M.R2D;
        const shX0 = torsoHalf * 1.05; const sy = kt * Math.min(shX0, x0) + bt - thick / 2;
        if (Number.isFinite(ang) && (armPts.length <= 40 || Math.abs(ang - armAngle) > 6 || !(shY > c0))) { armAngle = M.clamp(ang, -10, 75); shY = sy; armSd = Math.max(thick / 3, 0.006 * H); } } }
    // cổ: chỗ hẹp nhất giữa vai và đỉnh; đầu = từ cổ tới đỉnh
    const y0 = (shY ?? c0 + 0.6 * (H - c0)) + Math.max(0.01 * H, 1.6 * armSd); let neckB = -1, best = 1e9;
    const w90 = bins.map(B => B.length ? pct(B.map(q => Math.abs(q[0])), 0.9) : 0);
    // đầu: bề rộng lớn nhất phía trên vai (bỏ phần tay) → cổ = chỗ hẹp nhất giữa vai và chỗ rộng nhất của đầu
    let headB = -1, hw = -1; for (let b = 0; b < NB; b++) { const y = yb(b); if (y < y0 + 0.02 * H || y > H * 0.98) continue; const B = bins[b]; const e = B.length ? pct(B.map(q => Math.abs(q[0])), 0.98) : 0; if (e > hw) { hw = e; headB = b; } }
    for (let b = 0; b < NB; b++) { const y = yb(b); if (y < y0 || (headB >= 0 && b >= headB) || y > H * 0.97) continue; const B = bins[b]; const e = B.length ? pct(B.map(q => Math.abs(q[0])), 0.98) : 0; if (e > 0 && e < best) { best = e; neckB = b; } }
    const neckY = neckB >= 0 ? yb(neckB) : H * 0.83; let headH = Math.max(H - neckY, 0.08 * H);
    const heads = M.clamp(H / headH, 1.3, 9);
    { const pr = Object.keys(PROPS).map(k => [k, Math.abs(PROPS[k].heads - heads)]).sort((a, b) => a[1] - b[1])[0][0]; const legP = PROPS[pr].leg * H;
      if (!crotch || crotch < 0.6 * legP || crotch > 1.5 * legP) { robe = true; crotch = null; } }   // áo choàng / váy che khe chân → dùng tỉ lệ chuẩn
    const base = Object.keys(PROPS).map(k => [k, Math.abs(PROPS[k].heads - heads)]).sort((a, b) => a[1] - b[1])[0][0];
    const p = defaults(base); p.H = H; p.heads = heads; p.headSize = 1; p.yaw = o.yaw || 0;
    p.offset = M.add(ctr, M.m3v(M.axisAngle([0, 1, 0], yaw), [cx, 0, cz]));
    if (crotch) p.leg = crotch / H; p.legK = 1;
    if (legX) { p.hip = legX / H; p.hipK = 1; }
    // khớp vai: bên trong bề rộng thân ở ngang nách (bỏ các điểm thuộc tay theo đường hồi quy)
    let shHalf = Math.max(0.6 * torsoHalf, torsoHalf - 1.4 * armSd);
    if (shY != null && armPts.length > 40) { const sl = Math.tan(-armAngle * M.D2R), lineY = ax => shY + sl * (ax - torsoHalf * 1.05);
      const pit = C.filter(q => q[1] < shY - 1.8 * armSd && q[1] > shY - 1.8 * armSd - 0.05 * H && Math.abs(q[1] - lineY(Math.abs(q[0]))) > 2.2 * armSd);
      if (pit.length > 30) { const w = pct(pit.map(q => Math.abs(q[0])), 0.95); if (w > 0.02 * H && w < torsoHalf * 1.6) shHalf = Math.max(0.6 * w, w - 1.4 * armSd); } }
    const prior = PROPS[base].sh * H; shHalf = M.clamp(shHalf, 0.75 * prior, 1.4 * prior);   // kẹp quanh tỉ lệ chuẩn của kiểu (thân mập không đẩy vai ra ngoài)
    p.sh = shHalf / H; p.shK = 1;
    if (shY != null) { const neckLen = Math.max(0.012 * H, (shY + 0.034 * H * Math.min(1, heads / 7.5)) - neckY); }
    p.armAngle = armAngle; const ca = Math.cos(armAngle * M.D2R);
    p.arm = Math.max(0.12, ((reach - p.sh * H) / Math.max(ca, 0.25) - p.hand * H) / H); p.armK = 1;
    const info = { H, heads, crotch, robe, legX, torsoHalf, shHalf, armAngle, shY, neckY, headH, reach, base, nPts: pts.length };
    return { params: p, info };
  }

  /* khớp theo KIỂU MẪU: giữ nguyên tỉ lệ của kiểu (vd. hòa thượng chibi), chỉ co giãn theo chiều cao + đặt tâm theo mesh */
  const pct2 = (arr, p) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
  function fitTemplate(sc, kind, o = {}) {
    const yaw = (o.yaw || 0) * M.D2R, Rin = M.axisAngle([0, 1, 0], -yaw); const pts = samplePoints(sc, o.samples || 16000);
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const q of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
    const H = hi[1] - lo[1]; const ctr = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]; const C = pts.map(q => M.m3v(Rin, M.sub(q, ctr)));
    const p = defaults(kind);
    // tâm theo 2 bàn chân (đối xứng, ít bị áo / đồ cầm tay lệch): x = giữa 2 chân; z hông = z cổ chân − độ lệch cổ chân của kiểu
    const feet = C.filter(q => q[1] < 0.05 * H), band = C.filter(q => q[1] > 0.25 * H && q[1] < 0.5 * H);
    let cx, cz; if (feet.length > 40) { const xs = feet.map(q => q[0]); cx = (pct2(xs, 0.03) + pct2(xs, 0.97)) / 2; cz = M.median(feet.map(q => q[2])) - 0.4 * p.foot * H - (p.footZ ?? -0.011) * H; }
    else { cx = M.median((band.length > 20 ? band : C).map(q => q[0])); cz = M.median((band.length > 20 ? band : C).map(q => q[2])); } p.H = H * (o.scale || 1); p.yaw = o.yaw || 0; p.offset = M.add(ctr, M.m3v(M.axisAngle([0, 1, 0], yaw), [cx, 0, cz])); p.kind = kind;
    return { params: p, info: { H, heads: p.heads, base: kind, template: true, nPts: pts.length } };
  }
  /* ---------------- gắn da ---------------- */
  const swapName = n => n.replace(/Left/g, '\u0001').replace(/Right/g, 'Left').replace(/\u0001/g, 'Right').replace(/left/g, '\u0001').replace(/right/g, 'left').replace(/\u0001/g, 'right')
    .replace(/_l(?=$|_|\.|\d)/g, '\u0001').replace(/_r(?=$|_|\.|\d)/g, '_l').replace(/\u0001/g, '_r').replace(/_L(?=$|_|\.|\d)/g, '\u0001').replace(/_R(?=$|_|\.|\d)/g, '_L').replace(/\u0001/g, '_R')
    .replace(/\.L$/, '\u0001').replace(/\.R$/, '.L').replace(/\u0001/, '.R');
  /* cặp xương đối xứng: k (skin) → k' */
  function mirrorMap(sc) { const byName = new Map(sc.joints.map((j, k) => [sc.nodes[j].name, k])); return sc.joints.map((j, k) => { const s = swapName(sc.nodes[j].name); return byName.has(s) ? byName.get(s) : k; }); }
  const isEndName = n => /(_end|end$|top|nub|tip)/i.test(n) || /(Thumb|Index|Middle|Ring|Pinky)4$/.test(n) || /_0?4_[lr]$/i.test(n);
  /* đoạn xương nhận weight cho mỗi xương skin */
  function segments(sc, opts = {}) {
    const W = SK.worldRest(sc), jset = new Set(sc.joints), pos = j => M.m4pos(W[j]); const H = SK.height(sc).h || 1;
    const jpar = j => { let p = sc.nodes[j].parent; while (p != null && !jset.has(p)) p = sc.nodes[p].parent; return p; };
    const kidsOf = j => { const out = []; const walk = c => { if (jset.has(c)) out.push(c); else sc.nodes[c].children.forEach(walk); }; sc.nodes[j].children.forEach(walk); return out; };
    return sc.joints.map((j, k) => { const name = sc.nodes[j].name, kids = kidsOf(j), p = jpar(j), a = pos(j);
      const din = p != null ? M.sub(a, pos(p)) : [0, 1, 0]; const lin = M.len(din) || 0.1 * H;
      if (opts.skipEnds !== false && !kids.length && isEndName(name)) return { k, j, deform: false };
      let b;
      if (kids.length) { let best = -2; for (const c of kids) { const d = M.sub(pos(c), a); if (M.len(d) < 1e-6) continue; const s = M.dot(M.norm(d), M.norm(din)) + (p == null && /spine|chest/i.test(sc.nodes[c].name) ? 2 : 0); if (s > best) { best = s; b = pos(c); } } }
      if (!b) b = M.add(a, M.scl(M.norm(din), lin * (/head/i.test(name) ? 1.4 : 0.6)));
      let a2 = a; if (p == null) a2 = M.sub(a, M.scl(M.sub(b, a), 0.6));   // hông: kéo đoạn xuống vùng chậu
      return { k, j, a: a2, b, deform: true, side: SK.sideOf(name), name }; });
  }
  const segDist = (p, a, b) => { const ab = M.sub(b, a), t = M.clamp(M.dot(M.sub(p, a), ab) / (M.dot(ab, ab) || 1e-12), 0, 1); return M.dist(p, M.add(a, M.scl(ab, t))); };
  /* gộp đỉnh trùng vị trí + kề cạnh (CSR) */
  function weld(P, idx, eps) {
    const nv = P.length / 3, rep = new Int32Array(nv), map = new Map(); let nr = 0; const rid = new Int32Array(nv);
    for (let v = 0; v < nv; v++) { const key = Math.round(P[v * 3] / eps) + ',' + Math.round(P[v * 3 + 1] / eps) + ',' + Math.round(P[v * 3 + 2] / eps);
      let r = map.get(key); if (r == null) { r = nr++; map.set(key, r); rep[r] = v; } rid[v] = r; }
    const sets = Array.from({ length: nr }, () => new Set());
    for (let t = 0; t < idx.length; t += 3) { const a = rid[idx[t]], b = rid[idx[t + 1]], c = rid[idx[t + 2]]; if (a !== b) { sets[a].add(b); sets[b].add(a); } if (b !== c) { sets[b].add(c); sets[c].add(b); } if (a !== c) { sets[a].add(c); sets[c].add(a); } }
    const off = new Int32Array(nr + 1); for (let r = 0; r < nr; r++) off[r + 1] = off[r] + sets[r].size; const adj = new Int32Array(off[nr]); for (let r = 0; r < nr; r++) { let i = off[r]; for (const x of sets[r]) adj[i++] = x; }
    return { rid, nr, rep, off, adj };
  }
  /* khuếch tán weight dày (nr × nb) trên đồ thị */
  function diffuse(Wd, nb, G, iters, alpha = 0.5, lockMask = null) {
    let A = Wd, B = new Float32Array(Wd.length);
    for (let it = 0; it < iters; it++) { for (let r = 0; r < G.nr; r++) { const o0 = G.off[r], o1 = G.off[r + 1], n = o1 - o0;
        if (!n || (lockMask && lockMask[r])) { for (let c = 0; c < nb; c++) B[r * nb + c] = A[r * nb + c]; continue; }
        for (let c = 0; c < nb; c++) { let s = 0; for (let i = o0; i < o1; i++) s += A[G.adj[i] * nb + c]; B[r * nb + c] = (1 - alpha) * A[r * nb + c] + alpha * s / n; } }
      const t = A; A = B; B = t; }
    return A;
  }
  /* dày → tối đa 4 ảnh hưởng/đỉnh (bỏ weight nhỏ hơn ngưỡng, chuẩn hoá tổng = 1) */
  function packTop(Wd, nb, G, m, maxInf = 4, thr = 0.01) {
    const nv = m.pos.length / 3, J = new Uint16Array(nv * 4), Wt = new Float32Array(nv * 4), PJ = new Uint16Array(G.nr * 4), PW = new Float32Array(G.nr * 4); let unweighted = 0; const tmp = [];
    for (let r = 0; r < G.nr; r++) { tmp.length = 0; for (let c = 0; c < nb; c++) { const w = Wd[r * nb + c]; if (w > 1e-6) tmp.push([w, c]); } tmp.sort((a, b) => b[0] - a[0]);
      let sel = tmp.slice(0, maxInf); const s0 = sel.reduce((s, x) => s + x[0], 0); sel = sel.filter(x => x[0] / (s0 || 1) >= thr); if (!sel.length && tmp.length) sel = [tmp[0]];
      if (!sel.length) { unweighted++; continue; } const s = sel.reduce((s, x) => s + x[0], 0);
      for (let i = 0; i < sel.length; i++) { PJ[r * 4 + i] = sel[i][1]; PW[r * 4 + i] = sel[i][0] / s; } }
    for (let v = 0; v < nv; v++) { const r = G.rid[v]; for (let i = 0; i < 4; i++) { J[v * 4 + i] = PJ[r * 4 + i]; Wt[v * 4 + i] = PW[r * 4 + i]; } }
    m.jnt = J; m.wgt = Wt; return unweighted;
  }
  /* GẮN DA: opts {method:'heat'|'envelope'|'rigid', power, iters, maxInf, thr, sideSplit, hardHead, skipEnds, weld} */
  function bind(sc, opts = {}) {
    if (!sc.joints.length) throw new Error('Chưa có xương để gắn da');
    const t0 = performance.now();
    const method = opts.method || 'heat', power = opts.power ?? 4, iters = method === 'heat' ? (opts.iters ?? 8) : method === 'envelope' ? Math.min(opts.iters ?? 2, 2) : 0;
    const maxInf = M.clamp(opts.maxInf ?? 4, 1, 4), thr = opts.thr ?? 0.02;
    // 1. đưa mesh về world ở tư thế nghỉ hiện tại, đặt lại IBM
    const PN = sc.meshes.map(m => restPN(sc, m)); sc.meshes.forEach((m, i) => { m.pos = PN[i].P; m.nrm = PN[i].N; m.rigidTo = -1; });
    const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j]));
    const R = SK.roles(sc), H = SK.height(sc).h || 1, seg = segments(sc, opts), nb = sc.joints.length; const dj = seg.filter(s => s.deform);
    if (!dj.length) throw new Error('Không có xương biến dạng nào');
    const hipsP = R.hips != null ? M.m4pos(W[R.hips]) : [0, 0, 0];
    let lat = R.upperleg_L != null && R.upperleg_R != null ? M.norm(M.sub(M.m4pos(W[R.upperleg_L]), M.m4pos(W[R.upperleg_R]))) : [1, 0, 0]; lat = M.norm([lat[0], 0, lat[2]]);
    const headK = R.head != null ? sc.joints.indexOf(R.head) : -1;
    const under = new Set(); if (R.head != null) { const walk = j => { const k = sc.joints.indexOf(j); if (k >= 0) under.add(k); sc.nodes[j].children.forEach(walk); }; walk(R.head); }
    const stats = { verts: 0, unweighted: 0, ms: 0, method };
    for (const m of sc.meshes) {
      const nv = m.pos.length / 3; stats.verts += nv; if (!nv) continue;
      const G = opts.weld === false ? weld(m.pos, m.idx, 1e-12) : weld(m.pos, m.idx, Math.max(1e-6, 1e-5 * H));
      const Wd = new Float32Array(G.nr * nb);
      for (let r = 0; r < G.nr; r++) { const v = G.rep[r], p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]; const sx = M.dot(M.sub(p, hipsP), lat);
        let dmin = 1e9; const ds = new Float64Array(dj.length); dj.forEach((s, i) => { let d = segDist(p, s.a, s.b);
          if (opts.sideSplit !== false && s.side && Math.abs(sx) > 0.012 * H && ((s.side === 'L') !== (sx > 0))) d += 10 * H;   // khử chéo trái/phải
          ds[i] = d; dmin = Math.min(dmin, d); });
        if (method === 'rigid') { const i = ds.indexOf(dmin); Wd[r * nb + dj[i].k] = 1; continue; }
        const lim = dmin * (method === 'envelope' ? 2.2 : 1.6) + 0.01 * H; let s = 0;
        dj.forEach((sg, i) => { if (ds[i] > lim) return; const w = 1 / Math.pow(ds[i] + 0.004 * H, power); Wd[r * nb + sg.k] += w; s += w; });
        if (s > 0) for (let c = 0; c < nb; c++) Wd[r * nb + c] /= s; }
      let Wf = iters > 0 ? diffuse(Wd, nb, G, iters, 0.5) : Wd;
      if (opts.sideSplit !== false) { const sideK = sc.joints.map(j => SK.sideOf(sc.nodes[j].name));
        for (let r = 0; r < G.nr; r++) { const v = G.rep[r], sx = M.dot(M.sub([m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]], hipsP), lat); if (Math.abs(sx) <= 0.012 * H) continue; let tot = 0, kept = 0;
          for (let c = 0; c < nb; c++) { const w = Wf[r * nb + c]; tot += w; if (w > 0 && sideK[c] && (sideK[c] === 'L') !== (sx > 0)) Wf[r * nb + c] = 0; else kept += w; } if (kept <= 1e-9 && tot > 0) { /* toàn bộ là xương phía bên kia → giữ nguyên */ } } }
      if (opts.hardHead !== false && headK >= 0) for (let r = 0; r < G.nr; r++) { let sh = 0, tot = 0; for (let c = 0; c < nb; c++) { const w = Wf[r * nb + c]; tot += w; if (under.has(c)) sh += w; }
        if (tot > 0 && sh / tot > 0.6) for (let c = 0; c < nb; c++) if (!under.has(c)) Wf[r * nb + c] = 0; }
      stats.unweighted += packTop(Wf, nb, G, m, maxInf, thr);
    }
    sc.extra = Object.assign({}, sc.extra); delete sc.extra.gltf; sc.bound = { opts, at: Date.now() };
    stats.ms = performance.now() - t0; return stats;
  }
  /* làm mượt weight hiện có */
  function smoothWeights(sc, iters = 4, alpha = 0.5, onlyK = null) {
    const nb = sc.joints.length, H = SK.height(sc).h || 1;
    for (const m of sc.meshes) { const nv = m.pos.length / 3; if (!nv) continue; const G = weld(m.pos, m.idx, Math.max(1e-6, 1e-5 * H)); const Wd = new Float32Array(G.nr * nb);
      for (let r = 0; r < G.nr; r++) { const v = G.rep[r]; for (let c = 0; c < 4; c++) Wd[r * nb + m.jnt[v * 4 + c]] += m.wgt[v * 4 + c]; }
      const Wf = diffuse(Wd, nb, G, iters, alpha);
      if (onlyK != null) { /* chỉ làm mượt 1 xương: giữ tỉ lệ các xương khác */ for (let r = 0; r < G.nr; r++) { const o = Wd[r * nb + onlyK], n = Wf[r * nb + onlyK]; const rest = 1 - o;
          for (let c = 0; c < nb; c++) Wf[r * nb + c] = c === onlyK ? n : rest > 1e-6 ? Wd[r * nb + c] * (1 - n) / rest : 0; } }
      packTop(Wf, nb, G, m, 4, 0.005); }
  }
  function normalizeWeights(sc) { let fixed = 0; for (const m of sc.meshes) { const nv = m.pos.length / 3; for (let v = 0; v < nv; v++) { let s = 0; for (let c = 0; c < 4; c++) s += m.wgt[v * 4 + c];
    if (Math.abs(s - 1) > 1e-4) { fixed++; if (s > 0) for (let c = 0; c < 4; c++) m.wgt[v * 4 + c] /= s; else { m.wgt[v * 4] = 1; } } } } return fixed; }
  /* đối xứng weight: dir 'L2R' chép từ bên trái (+lat) sang phải */
  function mirrorWeights(sc, dir = 'L2R') {
    const R = SK.roles(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1, mm = mirrorMap(sc);
    const hp = R.hips != null ? M.m4pos(W[R.hips]) : [0, 0, 0]; let lat = R.upperleg_L != null && R.upperleg_R != null ? M.norm(M.sub(M.m4pos(W[R.upperleg_L]), M.m4pos(W[R.upperleg_R]))) : [1, 0, 0]; lat = M.norm([lat[0], 0, lat[2]]);
    const refl = p => { const d = M.dot(M.sub(p, hp), lat); return M.sub(p, M.scl(lat, 2 * d)); }; let copied = 0, missed = 0;
    for (const m of sc.meshes) { const nv = m.pos.length / 3, P = m.pos; const cell = 0.02 * H, grid = new Map(); const key = (x, y, z) => x + ',' + y + ',' + z;
      for (let v = 0; v < nv; v++) { const g = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]].map(x => Math.floor(x / cell)); const kk = key(...g); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(v); }
      const nearest = p => { const g = p.map(x => Math.floor(x / cell)); let best = -1, bd = 1e9; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const L = grid.get(key(g[0] + dx, g[1] + dy, g[2] + dz)); if (!L) continue;
        for (const v of L) { const d = (P[v * 3] - p[0]) ** 2 + (P[v * 3 + 1] - p[1]) ** 2 + (P[v * 3 + 2] - p[2]) ** 2; if (d < bd) { bd = d; best = v; } } } return bd < (0.02 * H) ** 2 ? best : -1; };
      const J = Uint16Array.from(m.jnt), Wt = Float32Array.from(m.wgt);
      for (let v = 0; v < nv; v++) { const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], s = M.dot(M.sub(p, hp), lat); const dst = dir === 'L2R' ? s < -0.002 * H : s > 0.002 * H; if (!dst) continue;
        const src = nearest(refl(p)); if (src < 0) { missed++; continue; } for (let c = 0; c < 4; c++) { J[v * 4 + c] = mm[m.jnt[src * 4 + c]]; Wt[v * 4 + c] = m.wgt[src * 4 + c]; } copied++; }
      m.jnt = J; m.wgt = Wt; }
    return { copied, missed };
  }
  /* chuyển hết weight của xương k sang cha (xoá ảnh hưởng) */
  function dissolveBone(sc, k) { const jset = new Set(sc.joints); let p = sc.nodes[sc.joints[k]].parent; while (p != null && !jset.has(p)) p = sc.nodes[p].parent; const kp = p == null ? 0 : sc.joints.indexOf(p); let n = 0;
    for (const m of sc.meshes) for (let i = 0; i < m.jnt.length; i++) if (m.jnt[i] === k && m.wgt[i] > 0) { n++; const v = i >> 2; let merged = false; for (let c = 0; c < 4; c++) if ((v * 4 + c) !== i && m.jnt[v * 4 + c] === kp && m.wgt[v * 4 + c] > 0) { m.wgt[v * 4 + c] += m.wgt[i]; m.wgt[i] = 0; merged = true; } if (!merged) m.jnt[i] = kp; }
    return n; }
  /* cọ vẽ weight: verts = [[mesh, v, falloff 0..1]], mode add|sub|smooth|set */
  function paint(sc, k, verts, mode = 'add', strength = 0.2, value = 1) {
    const nb = sc.joints.length; const byMesh = new Map(); for (const [mi, v, f] of verts) { if (!byMesh.has(mi)) byMesh.set(mi, []); byMesh.get(mi).push([v, f]); }
    let touched = 0;
    for (const [mi, L] of byMesh) { const m = sc.meshes[mi]; let G = null, avg = null;
      if (mode === 'smooth') { const H = SK.height(sc).h || 1; G = weld(m.pos, m.idx, Math.max(1e-6, 1e-5 * H)); avg = new Map();
        for (const [v] of L) { const r = G.rid[v]; let s = 0, n = 0; for (let i = G.off[r]; i < G.off[r + 1]; i++) { const u = G.rep[G.adj[i]]; for (let c = 0; c < 4; c++) if (m.jnt[u * 4 + c] === k) s += m.wgt[u * 4 + c]; n++; } avg.set(v, n ? s / n : null); } }
      for (const [v, f] of L) { const cur = new Map(); for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > 0) cur.set(m.jnt[v * 4 + c], (cur.get(m.jnt[v * 4 + c]) || 0) + w); }
        const old = cur.get(k) || 0; let nw = old; const s = M.clamp(strength * f, 0, 1);
        if (mode === 'add') nw = old + (1 - old) * s; else if (mode === 'sub') nw = old * (1 - s); else if (mode === 'set') nw = old + (value - old) * s; else if (mode === 'smooth') { const a = avg.get(v); if (a == null) continue; nw = old + (a - old) * s; }
        nw = M.clamp(nw, 0, 1); const others = [...cur].filter(([j]) => j !== k), so = others.reduce((a, x) => a + x[1], 0);
        let list = others.map(([j, w]) => [j, so > 0 ? w * (1 - nw) / so : 0]); if (!others.length && nw < 1) { // không có xương khác → trả phần dư về cha
          const jset = new Set(sc.joints); let p = sc.nodes[sc.joints[k]].parent; while (p != null && !jset.has(p)) p = sc.nodes[p].parent; if (p != null) list = [[sc.joints.indexOf(p), 1 - nw]]; else nw = 1; }
        list.push([k, nw]); list = list.filter(x => x[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4); const sum = list.reduce((a, x) => a + x[1], 0) || 1;
        for (let c = 0; c < 4; c++) { m.jnt[v * 4 + c] = c < list.length ? list[c][0] : 0; m.wgt[v * 4 + c] = c < list.length ? list[c][1] / sum : 0; } touched++; } }
    return touched;
  }
  /* thống kê weight */
  function weightStats(sc) {
    const nb = sc.joints.length, per = new Uint32Array(nb); let verts = 0, unw = 0, sumErr = 0, infl = 0, maxInf = 0, bad = 0;
    for (const m of sc.meshes) { const nv = m.pos.length / 3; verts += nv;
      for (let v = 0; v < nv; v++) { let s = 0, c4 = 0; for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (!Number.isFinite(w) || w < 0 || m.jnt[v * 4 + c] >= nb) bad++; if (w > 1e-4) { c4++; s += w; if (w > 0.1) per[m.jnt[v * 4 + c]]++; } }
        if (s < 0.5) unw++; sumErr = Math.max(sumErr, Math.abs(s - 1)); infl += c4; maxInf = Math.max(maxInf, c4); } }
    const seg = segments(sc); const deformNo = seg.filter(s => s.deform && per[s.k] === 0).map(s => s.name);
    return { verts, unweighted: unw, sumErr, avgInf: verts ? infl / verts : 0, maxInf, bad, perBone: per, noWeightBones: deformNo };
  }
  /* sai lệch đối xứng: weight đỉnh trái vs đỉnh phải soi gương (TB tổng |Δw|) */
  function symmetryError(sc) { const R = SK.roles(sc), W = SK.worldRest(sc), H = SK.height(sc).h || 1, mm = mirrorMap(sc);
    const hp = R.hips != null ? M.m4pos(W[R.hips]) : [0, 0, 0]; let lat = R.upperleg_L != null && R.upperleg_R != null ? M.norm(M.sub(M.m4pos(W[R.upperleg_L]), M.m4pos(W[R.upperleg_R]))) : [1, 0, 0]; lat = M.norm([lat[0], 0, lat[2]]);
    let err = 0, n = 0; for (const m of sc.meshes) { const nv = m.pos.length / 3, P = m.pos, cell = 0.01 * H, grid = new Map(); const key = (a, b, c) => a + ',' + b + ',' + c;
      for (let v = 0; v < nv; v++) { const g = [0, 1, 2].map(i => Math.floor(P[v * 3 + i] / cell)); const k = key(...g); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(v); }
      for (let v = 0; v < nv; v += 2) { const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], s = M.dot(M.sub(p, hp), lat); if (s < 0.01 * H) continue; const q = M.sub(p, M.scl(lat, 2 * s));
        const g = q.map(x => Math.floor(x / cell)); let u = -1, bd = (0.002 * H) ** 2; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const L = grid.get(key(g[0] + dx, g[1] + dy, g[2] + dz)); if (!L) continue;
          for (const w of L) { const d = (P[w * 3] - q[0]) ** 2 + (P[w * 3 + 1] - q[1]) ** 2 + (P[w * 3 + 2] - q[2]) ** 2; if (d < bd) { bd = d; u = w; } } } if (u < 0) continue;
        const a = new Map(); for (let c = 0; c < 4; c++) a.set(mm[m.jnt[v * 4 + c]], (a.get(mm[m.jnt[v * 4 + c]]) || 0) + m.wgt[v * 4 + c]);
        for (let c = 0; c < 4; c++) a.set(m.jnt[u * 4 + c], (a.get(m.jnt[u * 4 + c]) || 0) - m.wgt[u * 4 + c]); let e = 0; for (const [, x] of a) e += Math.abs(x); err += e / 2; n++; } }
    return { err: n ? err / n : 0, pairs: n }; }

  /* ---------------- tư thế thử: uốn khuỷu / gối 90° → độ giãn cạnh, tam giác sụp ---------------- */
  function deformTest(sc, angle = 90) {
    const R = SK.roles(sc), W0 = SK.worldRest(sc); const pose = POSE.fromRest(sc); const minE = 0.002 * (SK.height(sc).h || 1);
    const bend = (role, axis, ang) => { if (R[role] == null) return; POSE.rotateWorld(pose, R[role], axis, ang * M.D2R); };
    const F = POSE.frontOf(sc);
    for (const s of ['L', 'R']) { const sg = s === 'L' ? 1 : -1; bend('lowerarm_' + s, [0, 1, 0], -sg * angle); bend('lowerleg_' + s, M.cross([0, 1, 0], F), angle); bend('upperarm_' + s, F, -sg * 35); }
    if (R.spine != null) bend('spine', M.cross([0, 1, 0], F), 20);
    const Wp = POSE.world(pose); let ratio = 0, rmax = 0, ne = 0, collapsed = 0, tris = 0;
    for (const m of sc.meshes) { const A = SK.skinPositions(sc, m, W0), B = SK.skinPositions(sc, m, Wp);
      for (let t = 0; t < m.idx.length; t += 3) { const v = [m.idx[t], m.idx[t + 1], m.idx[t + 2]]; const pa = v.map(i => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]]), pb = v.map(i => [B[i * 3], B[i * 3 + 1], B[i * 3 + 2]]);
        for (let e = 0; e < 3; e++) { const la = M.dist(pa[e], pa[(e + 1) % 3]); if (la < minE) continue; const r = Math.abs(M.dist(pb[e], pb[(e + 1) % 3]) / la - 1); ratio += r; rmax = Math.max(rmax, r); ne++; }
        const aa = M.len(M.cross(M.sub(pa[1], pa[0]), M.sub(pa[2], pa[0]))), ab = M.len(M.cross(M.sub(pb[1], pb[0]), M.sub(pb[2], pb[0]))); if (aa > minE * minE) { tris++; if (ab < aa * 0.1) collapsed++; } } }
    return { meanStretch: ne ? ratio / ne : 0, maxStretch: rmax, collapsed, tris, pose };
  }
  /* clip ROM (range of motion) để soi weight: tay giơ/hạ, gập khuỷu, gập gối, cúi, xoay đầu, nắm ngón */
  function romAnim(sc, fps = 30) {
    const R = SK.roles(sc), F = POSE.frontOf(sc), side = M.cross([0, 1, 0], F); const seq = [];
    const n = 8 * fps, anim = POSE.restAnim(sc, n, fps, 'ROM_test');
    const fingers = sc.joints.filter(j => /(thumb|index|middle|ring|pinky)[123]$/i.test(sc.nodes[j].name) || /(thumb|index|middle|ring|pinky)_0[123]_[lr]$/i.test(sc.nodes[j].name));
    for (let k = 0; k < n; k++) { const t = k / fps, ph = Math.floor(t), u = Math.sin(Math.PI * (t - ph)); const pose = POSE.fromRest(sc);
      const rot = (role, ax, deg) => { if (R[role] != null) POSE.rotateWorld(pose, R[role], ax, deg * M.D2R * u); };
      for (const s of ['L', 'R']) { const sg = s === 'L' ? 1 : -1;
        if (ph === 0) rot('upperarm_' + s, F, sg * 70); if (ph === 1) rot('upperarm_' + s, F, -sg * 60);
        if (ph === 2) rot('lowerarm_' + s, [0, 1, 0], -sg * 130); if (ph === 3) { rot('upperleg_' + s, side, -80); rot('lowerleg_' + s, side, 110); }
        if (ph === 4) { rot('upperarm_' + s, [0, 1, 0], -sg * 60); rot('hand_' + s, F, sg * 50); } }
      if (ph === 5) { rot('spine', side, 25); rot('chest', side, 20); } if (ph === 6) { rot('neck', [0, 1, 0], 30); rot('head', [0, 1, 0], 40); }
      if (ph === 7) for (const s of ['L', 'R']) for (const j of fingers.filter(j => SK.sideOf(sc.nodes[j].name) === s)) { const W = POSE.world(pose); const par = sc.nodes[j].parent; const d = M.norm(M.sub(M.m4pos(W[j]), M.m4pos(W[par])));
        POSE.rotateWorld(pose, j, /thumb/i.test(sc.nodes[j].name) ? d : M.norm(M.cross(d, [0, 1, 0])), (s === 'L' ? 1 : -1) * 70 * M.D2R * u); }
      POSE.writeFrame(anim, k, pose); }
    return anim;
  }
  return { PROPS, defaults, extract, fitTemplate, layout, build, bodyMesh, restPN, samplePoints, analyze, bind, segments, weld, smoothWeights, normalizeWeights, mirrorWeights, mirrorMap, swapName, dissolveBone, paint, weightStats, symmetryError, deformTest, romAnim, nameFor };
})();
