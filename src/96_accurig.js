"use strict";
/* ===================================================================================
   96_accurig.js — Đội 3: ACCURIG · chế độ Auto-Rig 1 click cho CaRông.html
   (CASCADEUR AI PRO STUDIO — MASTER PLAN Part 04 AUTO RIG ENGINE + hỗ trợ Part 03,
   SPEC §4 AI AUTO-RIG SYSTEM. Phase 02 SKELETON & RIG.)
   • KHÔNG viết lại thuật toán đã có — LỚP GHÉP + PHẦN THIẾU quanh RIG (09),
     SKELAI (56), AUTOGENWEIGHT (72), IMPORT (36), GLTF (03), FBX (05):
     đo mesh → SKELAI.detectAnatomy + RIG.analyze + planJoints (snap khớp, cân
     đối xứng, đẩy tay khỏi thân, thẳng trục chân); dựng xương theo luồng
     SKELAI.commit (layout → dời khớp về vị trí đã đo → copy mesh → gắn da);
     gắn da → RIG.bind / AUTOGENWEIGHT; xuất → GLTF.write / FBX.write.
   • PHẦN MỚI DUY NHẤT của module này:
     (1) Part 03 — analyzeCharacter: Character Analyzer + Character Validation
         (bbox, tỉ lệ, mesh, skeleton/clip có sẵn, connectivity, hướng, mặt đất).
     (2) Đo nếp gập khuỷu/gối RIÊNG từng nhân vật (profile bán kính dọc trục
         chi — KHÔNG copy mù 33,9% HTL / 47,3% TN1 / 50% Claude Pro).
     (3) Profile Mixamo 41 / 64 xương ĐÚNG SỐ: 41 = khung 27 + Thumb/Index
         (4×2×2) ; 64 = 41 + Middle/Ring/Pinky (4×3×2) − HeadTop_End.
     (4) Hierarchy Part 04.1: Root → Hips → Spine → Spine1 → Chest → Neck →
         Head (Spine2 của khung cũ đổi tên canon thành Chest), 2 tay, 2 chân.
     (5) Rig Presets: Humanoid / Chibi / Stylized làm chắc (đo theo mesh);
         Quadruped / Creature là layout tham số THẬT (xương + hierarchy +
         đối xứng kiểm được) nhưng KHÔNG đo khớp tự động từ mesh — ghi rõ;
         Custom Bone / Finger / Weapon / Secondary Bone là API thật;
         Facial: CHƯA CÓ (ghi rõ, không giả vờ).
     (6) Weight Painting 4.3 (làm thật): Nearest Bone Weighting, Weight
         Normalization, Weight Smoothing, Weight Pruning + Heat Diffusion
         (RIG.bind method 'heat' — khuếch tán trên lưới). STRETCH — CHƯA CÓ:
         Geodesic Voxel Binding, Dual Quaternion Skinning (chỉ LBS).
     (7) Joint Limit Configuration theo ROM người thật (MCP 90°/PIP 100°/DIP
         80°, DIP ≈ 0,67×PIP — hand-real-analysis/SYNTHESIS.md).
     (8) Rig Validator 4.4 — 9 nhóm (Hierarchy, Orientation, Joint Position,
         Bone Length, Weight Distribution, Skin Deformation, Joint Collision,
         Joint Limits, Mesh Stretching), trạng thái 'validated' (xanh) khi 0 FAIL.
     (9) Rig Repair (xương lệch, weight sai, limits thiếu, xương lá ngắn,
         tay áo theo Shoulder, đối xứng) + Undo/Redo (snapshot/restore).
     (10) Export GLB/FBX + đọc lại (round-trip) — ghi rõ khác biệt GLB/FBX.
   • KHÔNG chạm DOM. Giao diện ở src/97_ui_accurig.js. Không tự chạy lúc tải.
     Chạy được trên Node (selfCheck) — POSE/RIGCHECK thiếu thì các check cần
     chúng trả SKIP có lý do, không bịa PASS.
   =================================================================================== */
const ACCURIG = (() => {
  const VERSION = '2.0.0';
  const hasM = () => typeof M !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const hasRIG = () => typeof RIG !== 'undefined';
  const hasSKELAI = () => typeof SKELAI !== 'undefined';
  const hasAGW = () => typeof AUTOGENWEIGHT !== 'undefined';
  const hasGLTF = () => typeof GLTF !== 'undefined';
  const hasFBX = () => typeof FBX !== 'undefined';
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasRC = () => typeof RIGCHECK !== 'undefined';
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const tick = () => new Promise(r => setTimeout(r, 0));
  const r3 = v => Math.round(v * 1000) / 1000;
  const r1 = v => Math.round(v * 10) / 10;
  const mm = v => +(v * 1000).toFixed(1);
  const clamp01 = v => Math.max(0, Math.min(1, v));

  /* trạng thái module: stack hoàn tác + kết quả cuối */
  const state = { undoStack: [], lastResult: null };

  /* ================= PART 03 · CHARACTER ANALYZER =================
     analyzeCharacter(sc, fileInfo): đo thật trên scene đã import (GLB/FBX).
     Trả báo cáo phân tích + cờ validation (mesh thiếu, skeleton sai hướng,
     nằm ngang, tỉ lệ bất thường, mesh rời rạc, thiếu Root, hierarchy sai,
     animation lỗi). Không bịa: mục nào không đo được ghi null + lý do. */
  function analyzeCharacter(sc, fileInfo = {}) {
    if (!sc) return { ok: false, missing: ['chưa có nhân vật để phân tích'] };
    if (!hasSK() || !hasRIG()) return { ok: false, missing: ['thiếu module ' + (!hasSK() ? 'SK' : 'RIG')] };
    const meshes = sc.meshes || [];
    const verts = meshes.reduce((s, m) => s + m.pos.length / 3, 0);
    const tris = meshes.reduce((s, m) => s + m.idx.length / 3, 0);
    const mats = new Set(); let textures = 0, uvLayers = 0;
    for (const m of meshes) { if (m.image && m.image.bytes) textures++; if (m.uv) uvLayers++; }
    const H = SK.height(sc), W = SK.worldRest(sc);
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const m of meshes) for (let i = 0; i < m.pos.length; i += 3)
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i + k]); hi[k] = Math.max(hi[k], m.pos[i + k]); }
    const bbox = verts ? { x: [r3(lo[0]), r3(hi[0])], y: [r3(lo[1]), r3(hi[1])], z: [r3(lo[2]), r3(hi[2])],
      width: r3(hi[0] - lo[0]), height: r3(hi[1] - lo[1]), depth: r3(hi[2] - lo[2]) } : null;
    const heightM = bbox ? bbox.height : null;
    // connectivity: số mảnh liên thông (union-find trên tam giác, giới hạn 200k tri)
    let components = null, compNote = '';
    if (tris && tris <= 200000) { const parent = new Int32Array(verts); for (let i = 0; i < verts; i++) parent[i] = i;
      const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
      let off = 0;
      for (const m of meshes) { for (let t = 0; t < m.idx.length; t += 3) {
        const a = off + m.idx[t], b = off + m.idx[t + 1], c = off + m.idx[t + 2];
        const ra = find(a), rb = find(b), rc = find(c);
        if (ra !== rb) parent[ra] = rb; if (find(c) !== find(b)) parent[find(c)] = find(b); }
        off += m.pos.length / 3; }
      const roots = new Set(); for (let i = 0; i < verts; i++) roots.add(find(i));
      components = roots.size;
    } else if (tris) compNote = 'mesh > 200k tam giác — không đếm mảnh liên thông (tốn RAM), ghi null';
    // skeleton có sẵn?
    const joints = sc.joints || [];
    const roles = joints.length ? SK.roles(sc) : {};
    const rolesFound = Object.keys(roles).length;
    const clips = (sc.anims || []).map(a => ({ name: a.name, frames: a.n, fps: a.fps }));
    // hướng + mặt đất: cao (Y) so với rộng/sâu; chân chạm đất = bbox min y ≈ 0
    const lyingFlat = heightM != null && bbox && heightM < Math.max(bbox.width, bbox.depth) * 0.8;
    const groundY = bbox ? bbox.y[0] : null;
    const offGround = groundY != null ? Math.abs(groundY) : null;
    // tỉ lệ (chỉ khi đo được khung người)
    let proportions = null, propNote = '';
    try { const an = RIG.analyze(sc); const inf = an.info;
      proportions = { H: r3(inf.H), heads: r1(inf.heads), headH: r3(inf.headH), crotch: inf.crotch != null ? r3(inf.crotch) : null,
        robe: !!inf.robe, legX: inf.legX != null ? r3(inf.legX) : null, torsoHalf: r3(inf.torsoHalf),
        shHalf: r3(inf.shHalf), armAngle: r1(inf.armAngle || 0), reach: r3(inf.reach),
        legRatio: inf.crotch != null ? r3(inf.crotch / inf.H) : null,
        headRatio: r3(inf.headH / inf.H) };
    } catch (e) { propNote = 'không đo được tỉ lệ khung người: ' + e.message; }
    const flags = [];
    if (!meshes.length) flags.push({ id: 'no-mesh', level: 'FAIL', label: 'Không có mesh' });
    if (!verts) flags.push({ id: 'no-verts', level: 'FAIL', label: 'Mesh 0 đỉnh' });
    if (lyingFlat) flags.push({ id: 'lying-flat', level: 'FAIL', label: 'Nhân vật nằm ngang (cao < 80% rộng/sâu) — cần xoay đứng trước khi rig', value: 'cao ' + heightM + ' m' });
    if (offGround != null && offGround > 0.05 * (heightM || 1)) flags.push({ id: 'off-ground', level: 'WARN', label: 'Chân không chạm đất', value: 'đáy mesh y=' + r3(groundY) + ' m' });
    if (components != null && components > 50) flags.push({ id: 'fragmented', level: 'WARN', label: 'Mesh rời rạc nhiều mảnh', value: components + ' mảnh liên thông (tri-soup — weight/snap kém tin cậy)' });
    if (joints.length && !sc.nodes.some(n => n.parent == null && /^(root|armature)$/i.test(n.name))) flags.push({ id: 'no-root', level: 'WARN', label: 'Skeleton có sẵn nhưng không có nút Root/Armature' });
    if (joints.length && rolesFound < 10) flags.push({ id: 'few-roles', level: 'WARN', label: 'Skeleton lạ — chỉ nhận ra ' + rolesFound + '/21 vai trò', value: 'retarget/rig lại có thể sai vai' });
    if (proportions && (proportions.heads < 1.3 || proportions.heads > 9)) flags.push({ id: 'odd-heads', level: 'WARN', label: 'Tỉ lệ đầu bất thường: ' + proportions.heads + ' đầu', value: 'ngoài 1,3–9 đầu — kiểm lại hướng/mesh' });
    if (proportions && proportions.robe) flags.push({ id: 'robe', level: 'INFO', label: 'Áo choàng/váy che chân — hông/gối đo theo tỉ lệ kiểu, độ tin cậy thấp' });
    return { ok: true, file: fileInfo.name || sc.name || 'model', fileSize: fileInfo.size || null,
      meshes: meshes.length, verts, tris, textures, uvLayers, components, compNote,
      bbox, heightM, groundY, joints: joints.length, rolesFound, clips,
      proportions, propNote, lyingFlat, flags,
      rigged: joints.length > 0, unrigged: joints.length === 0 };
  }

  /* ================= ĐO NẾP GẬP KHUỶU / GỐI (mới) =================
     measureCrease(sc, a, b, opts): profile bán kính tiết diện dọc trục a→b.
     Mỗi lát: trung vị khoảng cách vuông góc tới trục của điểm mẫu trong lát.
     Nếp gập = cực tiểu địa phương trong 25–75% trục, sâu ≥ 8% bán kính TB.
     Không có cực tiểu rõ → {found:false} + tỉ lệ nội suy từ vị trí khớp
     layout (ghi rõ — trường hợp tay áo 3DHyan: bán kính ~85–91 mm suốt). */
  function measureCrease(sc, a, b, opts = {}) {
    const H = SK.height(sc).h || 1;
    const pts = RIG.samplePoints(sc, opts.samples || 16000);
    const ax = M.norm(M.sub(b, a)), len = M.dist(a, b);
    if (!(len > 1e-6)) return { ok: false, found: false, reason: 'trục khớp độ dài 0' };
    const ex = opts.excludeCapsule || null;
    const segDist = (p, p0, p1) => { const ab = M.sub(p1, p0);
      const tt = M.clamp(M.dot(M.sub(p, p0), ab) / (M.dot(ab, ab) || 1e-12), 0, 1);
      return M.dist(p, M.add(p0, M.scl(ab, tt))); };
    const NB = 24, radii = [];
    for (let i = 0; i < NB; i++) { const t0 = i / NB, t1 = (i + 1) / NB;
      const d = [];
      for (const q of pts) { const rel = M.sub(q, a), along = M.dot(rel, ax);
        if (along < t0 * len || along >= t1 * len) continue;
        if (ex && segDist(q, ex.a, ex.b) < ex.r) continue;   // bỏ điểm thuộc capsule thân (nách/ngực làm lệch bán kính tay)
        const perp = M.sub(rel, M.scl(ax, along)); const r = M.len(perp);
        if (r < 0.35 * H) d.push(r); }
      radii.push(d.length >= 8 ? M.median(d) : null); }
    const valid = radii.map((r, i) => ({ r, i })).filter(x => x.r != null);
    if (valid.length < 6) return { ok: false, found: false, reason: 'quá ít điểm mẫu dọc trục (' + valid.length + '/24 lát)' };
    const meanR = valid.reduce((s, x) => s + x.r, 0) / valid.length;
    // cửa sổ giải phẫu: khuỷu 30–60% trục vai→cổ tay, gối 30–70% hông→cổ chân.
    // (Ngoài cửa sổ thường là cổ tay/cổ chân — vd. chibi "nếp gập" 0,65 thực ra là cổ tay.)
    const tMin = opts.tMin ?? 0.25, tMax = opts.tMax ?? 0.75;
    let best = null;
    for (let k = 1; k < valid.length - 1; k++) { const i = valid[k].i;
      if (i < NB * tMin || i > NB * tMax) continue;
      const r0 = valid[k - 1].r, r1 = valid[k].r, r2 = valid[k + 1].r;
      if (r1 < r0 && r1 <= r2) { const prom = (Math.min(r0, r2) - r1) / meanR;
        if (!best || prom > best.prominence) best = { idx: i, r: r1, prominence: prom }; } }
    // nếp gập thật phải có chỗ PHỒNG LẠI sau nó (cẳng tay dày hơn cổ tay,
    // bắp chân dày hơn mắt cá): nếu bán kính sau điểm min cứ giảm dần về
    // phía cổ tay/cổ chân thì đó chỉ là chi thuôn dần, KHÔNG phải nếp gập.
    if (best) { const after = radii.slice(best.idx + 1, best.idx + 4).filter(r => r != null);
      const rise = after.length ? Math.max(...after) - best.r : 0;
      if (rise < 0.05 * meanR) best = null; }
    // nếp gập lệch vị trí snap (section centroid — cũng là bằng chứng mesh)
    // > 15% trục thì nhiều khả năng là đặc điểm khác (cổ tay/cổ chân), không tin.
    if (best && opts.planRatio != null && Math.abs((best.idx + 0.5) / NB - opts.planRatio) > 0.15) best = null;
    const mid = (radii[11] != null && radii[12] != null) ? (radii[11] + radii[12]) / 2 : meanR;
    if (best && best.prominence >= 0.08)
      return { ok: true, found: true, ratio: r3((best.idx + 0.5) / NB), radiusMm: mm(best.r),
        meanRadiusMm: mm(meanR), prominence: r3(best.prominence), method: 'nếp gập (cực tiểu bán kính, sâu ' + Math.round(best.prominence * 100) + '%)' };
    return { ok: true, found: false, ratio: null, radiusMm: mm(mid), meanRadiusMm: mm(meanR),
      prominence: best ? r3(best.prominence) : 0,
      method: 'không có nếp gập rõ (sâu nhất ' + Math.round((best ? best.prominence : 0) * 100) + '% < 8%) — nội suy' };
  }

  /* đo khuỷu + gối 2 bên từ vị trí khớp đã plan (SKELAI.planJoints).
     Trục khuỷu: KHỚP VAI (LeftArm) → cổ tay — KHÔNG dùng LeftShoulder (xương
     đòn) làm đầu trục: tỉ lệ đo dọc đòn→cổ tay đặt khuỷu sai khỏi đoạn tay
     (lỗi đã gặp trên chibi: khuỷu bị đẩy lên trên vai). Trục gối: hông → cổ chân.
     Kiểm nhất quán L/R: nếp gập 2 bên lệch > 12% → coi là nhiễu, dùng nội suy. */
  function measureJoints(sc, plan) {
    const pos = plan.positions;
    const H = plan.H || (SK.height(sc).h || 1);
    const torsoR = plan.anatomy && plan.anatomy.measures && plan.anatomy.measures.torsoHalf != null
      ? (plan.anatomy.measures.torsoHalf * H + 0.01) : 0.13 * H;
    const exCap = pos.get('Hips') && pos.get('Neck')
      ? { a: pos.get('Hips'), b: pos.get('Neck'), r: torsoR } : null;
    const out = {};
    for (const [side, armN, elN, wrN, hipN, knN, anN] of [
      ['Left', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot'],
      ['Right', 'RightArm', 'RightForeArm', 'RightHand', 'RightUpLeg', 'RightLeg', 'RightFoot']]) {
      const sh = pos.get(armN), el = pos.get(elN), wr = pos.get(wrN);
      const hip = pos.get(hipN), kn = pos.get(knN), an = pos.get(anN);
      let elbow = { found: false, ratio: null, method: 'thiếu vị trí khớp' };
      if (sh && el && wr) { const planRatio = M.dist(sh, el) / M.dist(sh, wr);
        const c = measureCrease(sc, sh, wr, { excludeCapsule: exCap, tMin: 0.30, tMax: 0.60, planRatio });
        elbow = { ...c, planRatio: r3(planRatio),
          ratio: c.found ? c.ratio : r3(planRatio),
          suspicious: !c.found && Math.abs(planRatio - 0.5) > 0.15,
          confidence: c.found ? 'cao (nếp gập đo được)' : 'thấp (nội suy vai–cổ tay, không nếp gập rõ)' }; }
      let knee = { found: false, ratio: null, method: 'thiếu vị trí khớp' };
      if (hip && kn && an) { const planRatio = M.dist(hip, kn) / M.dist(hip, an);
        const c = measureCrease(sc, hip, an, { excludeCapsule: exCap, tMin: 0.30, tMax: 0.70, planRatio });
        knee = { ...c, planRatio: r3(planRatio),
          ratio: c.found ? c.ratio : r3(planRatio),
          suspicious: !c.found && Math.abs(planRatio - 0.5) > 0.15,
          confidence: c.found ? 'cao (nếp gập đo được)' : 'thấp (nội suy hông–cổ chân, không nếp gập rõ)' }; }
      out[side] = { elbow, knee };
    }
    // nhất quán L/R: nếp gập 2 bên lệch nhau > 12% → nhiễu (vd. nách/bàn tay
    // làm lệch profile), hạ cả 2 về nội suy, ghi rõ lý do.
    for (const key of ['elbow', 'knee']) {
      const l = out.Left[key], r = out.Right[key];
      if (l.found && r.found && Math.abs(l.ratio - r.ratio) > 0.12) {
        for (const s of ['Left', 'Right']) { const o = out[s][key];
          o.found = false; o.ratio = o.planRatio; o.method = 'nếp gập 2 bên lệch ' + Math.round(Math.abs(l.ratio - r.ratio) * 100) + '% — nhiễu, dùng nội suy';
          o.confidence = 'thấp (nội suy, 2 bên không nhất quán)'; }
      }
    }
    return out;
  }

  /* ================= PROFILES & PRESETS (Part 04.1–04.2) ================= */
  const PROFILES = {
    mixamo41: { id: 'mixamo41', label: 'Mixamo 41 xương', joints: 41, fingers: 'thumb-index',
      note: 'Khung 27 + Thumb/Index (4 đốt × 2 ngón × 2 tay). Đủ cho Mixamo/Unity/Unreal Humanoid.' },
    mixamo64: { id: 'mixamo64', label: 'Mixamo 64 xương', joints: 64, fingers: 'all',
      note: '41 + Middle/Ring/Pinky (4×3×2) − HeadTop_End. Tay 5 ngón đầy đủ.' },
    mixamo65: { id: 'mixamo65', label: 'Mixamo 65 xương (đầy đủ)', joints: 65, fingers: 'all',
      note: '64 + HeadTop_End. Dùng cho Advanced/Full Body Rig (22.6).' },
  };
  const FINGER_CANON = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
  const PRESETS = {
    humanoid: { id: 'humanoid', label: 'Humanoid (người thường)', measured: true,
      note: 'Đo theo mesh: đầu 7–8,5, tay/chân theo RIG.analyze + SKELAI plan.' },
    chibi: { id: 'chibi', label: 'Stylized Chibi (đầu to, chân ngắn)', measured: true,
      note: 'Đo theo mesh: ≤ 4 đầu, đầu ≥ 25% H, chân ngắn — tỉ lệ chibi thật của file.' },
    stylized: { id: 'stylized', label: 'Stylized (anh hùng / cách điệu)', measured: true,
      note: 'Đo theo mesh + vai/hông rộng theo kiểu hero (8,5 đầu) khi mesh cho thấy.' },
    quadruped: { id: 'quadruped', label: 'Quadruped (4 chân)', measured: false,
      note: 'Layout tham số THẬT (31 xương, hierarchy + đối xứng kiểm được) theo chiều dài/cao bbox. KHÔNG đo khớp tự động từ mesh — khớp 4 chân phải kéo tay sau khi dựng.' },
    creature: { id: 'creature', label: 'Creature (người + đuôi/sừng)', measured: 'partial',
      note: 'Thân humanoid đo theo mesh + đuôi/sừng tham số (addChain). Khớp sinh vật lạ không tự đo được.' },
  };
  /* CHƯA CÓ (ghi rõ, không giả vờ) — Spec §4 / Master 4.2–4.3 */
  const NOT_IMPLEMENTED = {
    facial: 'Facial rig (xương mặt/cằm/mắt/miệng) — CHƯA CÓ: không có facial bone detection/generation; mặt giữ nguyên mesh tĩnh.',
    geodesicVoxel: 'Geodesic Voxel Binding — CHƯA CÓ (stretch 4.3): chỉ có Heat Diffusion + Nearest Bone.',
    dualQuaternion: 'Dual Quaternion Skinning — CHƯA CÓ (stretch 4.3): skinning hiện tại là Linear Blend Skinning.',
    quadrupedDetect: 'Quadruped joint auto-detection — CHƯA CÓ: chỉ có layout tham số + kéo khớp tay.',
    usd: 'USD export — CHƯA CÓ (stretch Part 14/15): chỉ xuất GLB/FBX/BVH (BVH qua module xuất có sẵn).',
  };

  /* tập khớp canon giữ lại theo profile (từ layout đầy đủ 65 khớp của RIG.layout) */
  function keepSetFor(profileId) {
    const keep = new Set(['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head']);
    for (const s of ['Left', 'Right']) {
      for (const n of ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase', 'Toe_End']) keep.add(s + n);
      const fingers = profileId === 'mixamo41' ? ['Thumb', 'Index'] : FINGER_CANON;
      for (const f of fingers) for (let i = 1; i <= 4; i++) keep.add(`${s}Hand${f}${i}`);
    }
    if (profileId === 'mixamo41') keep.add('HeadTop_End');
    if (profileId === 'mixamo65') keep.add('HeadTop_End');
    return keep;   // mixamo64: không giữ HeadTop_End → 64 khớp; mixamo65: đủ 65 khớp
  }

  /* layout quadruped tham số: thân ngang, 4 chân, đuôi. H = cao vai (m),
     bodyL = dài thân, facing +Z, ground y=0. Trả joints [[canon, parent, pos]]. */
  function layoutQuadruped(H, bodyL) {
    const J = []; const add = (n, par, pos) => J.push([n, par, pos]);
    const hipH = H * 0.98, shH = H, halfL = bodyL / 2, wF = 0.16 * H, wB = 0.17 * H;
    add('Hips', null, [0, hipH, -halfL * 0.7]);
    add('Spine', 'Hips', [0, hipH * 1.01, -halfL * 0.2]);
    add('Spine1', 'Spine', [0, shH * 1.01, halfL * 0.2]);
    add('Chest', 'Spine1', [0, shH, halfL * 0.55]);
    add('Neck', 'Chest', [0, shH * 1.08, halfL * 0.8]);
    add('Head', 'Neck', [0, shH * 1.22, halfL * 1.05]);
    add('HeadTop_End', 'Head', [0, shH * 1.32, halfL * 1.18]);
    const legs = [['FrontLeft', 1, halfL * 0.55, wF, shH, 0.52, 0.48], ['FrontRight', -1, halfL * 0.55, wF, shH, 0.52, 0.48],
      ['BackLeft', 1, -halfL * 0.55, wB, hipH, 0.48, 0.52], ['BackRight', -1, -halfL * 0.55, wB, hipH, 0.48, 0.52]];
    for (const [pre, sg, z, w, topY, upR, loR] of legs) {
      const top = [sg * w, topY, z];
      add(pre + 'UpLeg', 'Hips', top);
      const knee = [sg * w, topY * (1 - upR) + 0.02, z + (pre.startsWith('Front') ? 0.01 : -0.01)];
      add(pre + 'Leg', pre + 'UpLeg', knee);
      const ank = [sg * w, 0.09 * H, z + (pre.startsWith('Front') ? 0.02 : -0.02)];
      add(pre + 'Foot', pre + 'Leg', ank);
      add(pre + 'ToeBase', pre + 'Foot', [sg * w, 0.02 * H, z + 0.09 * H]);
      add(pre + 'Toe_End', pre + 'ToeBase', [sg * w, 0.02 * H, z + 0.16 * H]);
    }
    let q = [0, hipH * 1.02, -halfL * 0.95], prev = 'Hips';
    for (let i = 1; i <= 3; i++) { add('Tail' + i, prev, q.slice()); prev = 'Tail' + i;
      q = [0, hipH * (1.02 - 0.06 * i), -halfL * 0.95 - 0.12 * H * i]; }
    add('Tail_End', prev, q.slice());
    return { joints: J, H, bodyL };
  }

  /* dựng Scene từ danh sách khớp [[canon, parentCanon, worldPos]] + meshes.
     Chest: canon 'Spine2' được đổi tên thành 'Chest' (Part 04.1).
     Root: nút gốc không phải joint (Mixamo 'Root', Tripo 'Armature'). */
  function buildSceneFromJoints(joints, meshes, opts = {}) {
    const preset = opts.preset || 'mixamo';
    const sc = SK.newScene(opts.name || 'accurig_rig');
    sc.source = 'accurig'; sc.preset = preset; sc.rigPreset = opts.rigPreset || 'humanoid';
    let rootIdx = null;
    if (opts.root !== false) { const rn = preset === 'tripo' ? 'Armature' : 'Root';
      sc.nodes.push({ name: rn, parent: null, children: [], t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
      rootIdx = 0; }
    const idx = {}, pos = {};
    // BUG đã sửa 2026-12-05 (phát hiện qua Blender reimport: Chest là leaf,
    // Neck/shoulders treo dưới Spine1): canon 'Spine2' đổi tên thành 'Chest'
    // thì CHA cũng phải đổi theo — nếu không, Neck/shoulders tìm 'Spine2'
    // trong idx không thấy → leo lên Spine1, Chest thành xương lá.
    const norm = c => (c === 'Spine2' && opts.chestName !== false) ? 'Chest' : c;
    for (const [canon0, par0, wp] of joints) {
      const canon = norm(canon0);
      let par = par0 ? norm(par0) : null;
      while (par && !(par in idx)) { /* cha bị lọc khỏi profile → leo lên tổ tiên còn giữ */
        const prow = joints.find(j => norm(j[0]) === par); par = prow ? norm(prow[1]) : null; }
      const parent = par ? idx[par] : rootIdx;
      const pw = par ? pos[par] : [0, 0, 0];
      pos[canon] = wp.slice();
      sc.nodes.push({ name: RIG.nameFor(preset, canon), canon, parent, children: [],
        t: M.sub(wp, pw), r: [0, 0, 0, 1], s: [1, 1, 1] });
      idx[canon] = sc.nodes.length - 1;
      if (parent != null) sc.nodes[parent].children.push(idx[canon]);
      sc.joints.push(idx[canon]);
    }
    const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j]));
    sc.meshes = meshes;
    return sc;
  }
  /* copy mesh world (như SKELAI.meshWorldCopy — hàm đó không export) */
  function meshWorldCopy(sc) {
    return sc.meshes.map(m => { const src = (sc.joints && sc.joints.length) ? RIG.restPN(sc, m) : { P: m.pos, N: m.nrm };
      const nv = src.P.length / 3;
      return { name: m.name, pos: Float32Array.from(src.P), nrm: Float32Array.from(src.N),
        uv: m.uv ? Float32Array.from(m.uv) : null, jnt: new Uint16Array(nv * 4),
        wgt: new Float32Array(nv * 4), idx: Uint32Array.from(m.idx),
        color: m.color ? m.color.slice() : [0.78, 0.76, 0.82, 1], image: m.image || null }; });
  }

  /* ================= BUILD RIG (1 click · lõi) =================
     buildRig(sc, opts): sc = scene chưa rig (mesh tĩnh). Trả {ok, sc, ...}
     hoặc {ok:false, blocked:true, lowJoints} khi khớp tay/chân tin cậy <50%
     chưa được xác nhận (cùng cổng chốt SKELAI.commit — không dựng rig xấu lén).
     opts: {profile:'mixamo64', preset:'mixamo', rigPreset:'humanoid',
     forceLow:[canon...], root:true, chestName:true} */
  function buildRig(sc, opts = {}) {
    const profileId = opts.profile === 'mixamo41' ? 'mixamo41' : 'mixamo64';
    const preset = opts.preset || 'mixamo';
    const rigPreset = opts.rigPreset || 'humanoid';
    if (!hasSK() || !hasRIG()) return { ok: false, missing: ['thiếu module ' + (!hasSK() ? 'SK' : 'RIG')] };
    if (!sc || !sc.meshes || !sc.meshes.length) return { ok: false, missing: ['chưa có mesh để rig'] };
    if ((sc.joints || []).length) return { ok: false, missing: ['scene đã có ' + sc.joints.length + ' xương — dùng validate/repair thay vì build mới (tránh rig chồng rig)'] };
    if (rigPreset === 'quadruped') {
      const an = analyzeCharacter(sc);
      const H = (an.bbox && an.bbox.height) || 1;
      const bodyL = (an.bbox && an.bbox.depth) || 0.6 * H;
      const L = layoutQuadruped(H, Math.max(bodyL, 0.4 * H));
      const built = buildSceneFromJoints(L.joints, meshWorldCopy(sc),
        { preset, rigPreset, root: opts.root, chestName: true, name: (sc.name || 'mesh') + '_quadruped' });
      built._accurig = { profile: 'quadruped31', preset, rigPreset, at: Date.now(),
        note: PRESETS.quadruped.note };
      return { ok: true, sc: built, joints: built.joints.length, profile: { id: 'quadruped31', label: 'Quadruped 31 xương', joints: 31 },
        preset, rigPreset, measured: null, jointConf: {}, lowJoints: [], blocked: false,
        note: PRESETS.quadruped.note };
    }
    return buildFromKeep(sc, keepSetFor(profileId), { ...opts, profile: PROFILES[profileId],
      planProfile: profileId === 'mixamo41' ? 'basic' : 'standard', rigPreset });
  }

  /* buildFromKeep(sc, keep, opts): lõi dựng rig dùng chung cho buildRig
     (41/64) và buildMocapRig (22.6: minimal17/advanced65/fullbody).
     keep = tập canon giữ lại từ layout đầy đủ 65 khớp.
     opts: {profile:{id,label,joints}, preset, rigPreset,
     planProfile:'basic'|'standard', forceLow, root, chestName} */
  function buildFromKeep(sc, keep, opts = {}) {
    const preset = opts.preset || 'mixamo';
    const rigPreset = opts.rigPreset || 'humanoid';
    if (!hasSK() || !hasRIG()) return { ok: false, missing: ['thiếu module ' + (!hasSK() ? 'SK' : 'RIG')] };
    if (!sc || !sc.meshes || !sc.meshes.length) return { ok: false, missing: ['chưa có mesh để rig'] };
    if ((sc.joints || []).length) return { ok: false, missing: ['scene đã có ' + sc.joints.length + ' xương — dùng validate/repair thay vì build mới (tránh rig chồng rig)'] };
    if (!hasSKELAI()) return { ok: false, missing: ['thiếu module SKELAI (56_skelai.js) — cần planJoints để đo khớp'] };
    const plan = SKELAI.planJoints(sc, { profile: opts.planProfile || 'standard', preset });
    if (!plan.ok) return { ok: false, missing: plan.missing || ['không lập được kế hoạch khớp'], anatomy: plan.anatomy };
    // cổng chốt (như SKELAI.commit/blockingLow): chỉ khớp tay/chân thuộc nhóm
    // chặn (Shoulders/Arms/Elbows/Wrists/Hands/Pelvis/Legs/Knees/Ankles/Feet)
    // VÀ sẽ được dựng thật (trong keepSet của profile) mới chặn; ngón tay,
    // ngón chân, đầu, cột sống, HandEnd (không dựng ở profile 41/64) chỉ cảnh báo.
    const BLOCK_PARTS = new Set(['Shoulders', 'Arms', 'Elbows', 'Wrists', 'Hands', 'Pelvis', 'Legs', 'Knees', 'Ankles', 'Feet']);
    const JOINT_PART = { Hips: 'Pelvis', Spine: 'Spine', Spine1: 'Spine', Spine2: 'Torso', Neck: 'Spine', Head: 'Head', HeadTop_End: 'Head',
      LeftShoulder: 'Shoulders', RightShoulder: 'Shoulders', LeftArm: 'Arms', RightArm: 'Arms',
      LeftForeArm: 'Elbows', RightForeArm: 'Elbows', LeftHand: 'Wrists', RightHand: 'Wrists',
      LeftHandEnd: 'Hands', RightHandEnd: 'Hands', LeftUpLeg: 'Legs', RightUpLeg: 'Legs',
      LeftLeg: 'Knees', RightLeg: 'Knees', LeftFoot: 'Ankles', RightFoot: 'Ankles',
      LeftToeBase: 'Feet', RightToeBase: 'Feet', LeftToe_End: 'Toes', RightToe_End: 'Toes' };
    const partOf = n => JOINT_PART[n] || (/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(n) ? 'Fingers' : 'Torso');
    const forceLow = new Set(opts.forceLow || []);
    const blocked = (plan.lowJoints || []).filter(n => !forceLow.has(n) && keep.has(n) && BLOCK_PARTS.has(partOf(n)));
    if (blocked.length) return { ok: false, blocked: true, lowJoints: blocked,
      warnJoints: (plan.lowJoints || []).filter(n => !blocked.includes(n)),
      missing: ['Chốt xương bị chặn: ' + blocked.length + ' khớp tay/chân tin cậy <50% — xác nhận từng khớp (forceLow) rồi dựng lại'],
      anatomy: plan.anatomy, jointConf: plan.jointConf };
    // đo nếp gập khuỷu/gối riêng từng nhân vật → chỉ dời khuỷu/gối khi nếp
    // gập TÌM ĐƯỢC (found) — không dời theo tỉ lệ nội suy (giữ vị trí snap).
    const crease = measureJoints(sc, plan);
    for (const side of ['Left', 'Right']) {
      for (const [jn, aN, bN, c] of [
        [side + 'ForeArm', side + 'Arm', side + 'Hand', crease[side].elbow],
        [side + 'Leg', side + 'UpLeg', side + 'Foot', crease[side].knee]]) {
        if (!c.found || c.ratio == null || c.ratio <= 0.15 || c.ratio >= 0.85) continue;
        const a = plan.positions.get(aN), b = plan.positions.get(bN);
        if (!a || !b) continue;
        const cur = plan.positions.get(jn);
        const target = M.lerp3(a, b, c.ratio);
        if (!cur || M.dist(cur, target) > 0.002) plan.positions.set(jn, target);
      }
    }
    // layout đầy đủ 65 khớp → lọc theo keep → dựng scene
    const p = JSON.parse(JSON.stringify(plan.params));
    p.fingers = true;
    const L = RIG.layout(p);
    const joints = L.joints.filter(([n]) => keep.has(n)).map(([n, par, wp]) =>
      [n, par, (plan.positions.get(n) || wp).slice()]);
    // preset chibi/stylized theo số đầu đo được (ghi rõ — không đoán mù)
    let presetUsed = rigPreset;
    if (rigPreset === 'humanoid' && plan.anatomy && plan.anatomy.measures.heads <= 4) presetUsed = 'chibi';
    else if (rigPreset === 'humanoid' && plan.anatomy && plan.anatomy.measures.heads >= 8.2) presetUsed = 'stylized';
    const built = buildSceneFromJoints(joints, meshWorldCopy(sc),
      { preset, rigPreset: presetUsed, root: opts.root, chestName: opts.chestName, name: (sc.name || 'mesh') + '_accurig' });
    built.rigParams = JSON.parse(JSON.stringify(p));
    built._accurig = { profile: opts.profile ? opts.profile.id : 'custom', preset, rigPreset: presetUsed, at: Date.now(),
      anatomy: plan.anatomy ? plan.anatomy.measures : null };
    if (rigPreset === 'creature') {
      const tail = addChain(built, { base: 'Tail', parentCanon: 'Hips', n: 3, len: 0.18 * plan.H, dir: [0, -0.4, -1] });
      const hornL = addBone(built, { canon: 'LeftHorn', parentCanon: 'Head', offset: [0.05 * plan.H, 0.05 * plan.H, 0] });
      const hornR = addBone(built, { canon: 'RightHorn', parentCanon: 'Head', offset: [-0.05 * plan.H, 0.05 * plan.H, 0] });
      built._accurig.creatureExtras = { tail: tail.names, horns: [hornL.name, hornR.name] };
    }
    return { ok: true, sc: built, joints: built.joints.length, profile: opts.profile || PROFILES.mixamo64,
      preset, rigPreset: presetUsed, anatomy: plan.anatomy, jointConf: plan.jointConf,
      lowJoints: plan.lowJoints || [], snap: plan.snap, symBeforeMm: plan.symBeforeMm,
      crease, blocked: false, planH: plan.H };
  }

  /* ================= CUSTOM BONE GENERATION (4.2) =================
     addBone(sc, {canon|name, parentCanon|parent, offset|worldPos, endLen}):
     thêm 1 xương thật vào scene (cập nhật nodes/joints/ibm). Trả {k, name}.
     addChain(sc, {base, parentCanon, n, len, dir}): chuỗi xương (đuôi/tóc/tai…).
     addWeaponBone(sc, {side}): xương vũ khí gắn ở bàn tay (RightHandWeapon). */
  function addBone(sc, o = {}) {
    if (!sc || !sc.joints) throw new Error('chưa có scene để thêm xương');
    const preset = sc.preset || 'mixamo';
    const canon = o.canon || o.name;
    if (!canon) throw new Error('addBone cần tên xương (canon/name)');
    if (sc.nodes.some(n => n.canon === canon || n.name === canon)) throw new Error('đã có xương tên ' + canon);
    let parent = o.parent != null ? o.parent : null;
    if (parent == null && o.parentCanon) parent = sc.nodes.findIndex(n => n.canon === o.parentCanon || n.name === o.parentCanon);
    if (parent == null || parent < 0) throw new Error('không tìm thấy xương cha ' + (o.parentCanon || '(trống)'));
    const W = SK.worldRest(sc);
    const pw = M.m4pos(W[parent]);
    let wp;
    if (o.worldPos) wp = o.worldPos.slice();
    else if (o.offset) wp = M.add(pw, o.offset);
    else wp = M.add(pw, [0, 0.05 * (SK.height(sc).h || 1), 0]);
    const name = o.name || (preset === 'mixamo' || preset === 'tripo' ? 'mixamorig:' + canon : canon);
    const node = { name, canon, parent, children: [], t: M.sub(wp, pw), r: [0, 0, 0, 1], s: [1, 1, 1] };
    sc.nodes.push(node);
    const k = sc.nodes.length - 1;
    sc.nodes[parent].children.push(k);
    sc.joints.push(k);
    const W2 = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W2[j]));
    // xương mới chưa có weight → weight 0 (validator sẽ báo noWeightBones cho tới khi gắn lại da)
    return { k, nodeIdx: k, name, canon, worldPos: wp };
  }
  function addChain(sc, o = {}) {
    const n = Math.max(1, Math.round(o.n || 3));
    const H = SK.height(sc).h || 1, total = o.len || 0.2 * H;
    const dir = M.norm(o.dir || [0, -0.5, -1]);
    const names = []; let parentCanon = o.parentCanon, prevWp = null;
    const W = SK.worldRest(sc);
    for (let i = 1; i <= n; i++) {
      const canon = o.base + i;
      const wp = i === 1
        ? M.add(M.m4pos(W[sc.nodes.findIndex(nn => nn.canon === parentCanon || nn.name === parentCanon)]), M.scl(dir, total / n * 0.5))
        : M.add(prevWp, M.scl(dir, total / n));
      const r = addBone(sc, { canon, parentCanon, worldPos: wp });
      names.push(r.name); parentCanon = canon; prevWp = wp;
    }
    const endCanon = o.base + '_End';
    const rEnd = addBone(sc, { canon: endCanon, parentCanon, worldPos: M.add(prevWp, M.scl(dir, total / n * 0.5)) });
    names.push(rEnd.name);
    return { names, count: names.length };
  }
  function addWeaponBone(sc, o = {}) {
    const side = o.side === 'Right' ? 'Right' : 'Left';
    const hand = side + 'Hand';
    const r = addBone(sc, { canon: side + 'HandWeapon', parentCanon: hand,
      offset: [0, -0.02 * (SK.height(sc).h || 1), 0.08 * (SK.height(sc).h || 1)] });
    return { ...r, note: 'Xương vũ khí gắn ở bàn tay ' + (side === 'Left' ? 'trái' : 'phải') + ' — gắn mesh vũ khí vào xương này, xuất kèm FBX/GLB.' };
  }

  /* ================= CHỈNH KHỚP NHANH (kéo khớp · gương · snap) =================
     moveJoint(sc, k, newWorldPos, {withKids}): dời khớp; withKids=false thì
     con giữ nguyên vị trí world (đổi t của con bù lại). Cập nhật ibm.
     mirrorJoints(sc, dir): cân L/R quanh mặt phẳng giữa thân (x = Hips.x).
     symmetryJointsMM(sc): sai số đối xứng lớn nhất (mm).
     snapJointToGrid(sc, k, step): snap vị trí khớp về lưới step (m). */
  function jointWorld(sc, k) { return M.m4pos(SK.worldRest(sc)[sc.joints[k]]); }
  function recomputeIbm(sc) { const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j])); }
  function setJointWorldPos(sc, k, target, opts = {}) {
    const j = sc.joints[k];
    const W = SK.worldRest(sc);
    const cur = M.m4pos(W[j]);
    const delta = M.sub(target, cur);
    if (M.len(delta) < 1e-9) return { movedMm: 0 };
    const n = sc.nodes[j];
    const parentW = n.parent != null ? W[n.parent] : M.m4I();
    const Rp = M.m4rot3(parentW);
    const localDelta = M.m3v(M.m3T(Rp), delta);
    n.t = M.add(n.t, localDelta);
    if (!opts.withKids) { // con giữ nguyên world → trừ lại delta trong hệ local của khớp
      const Rj = M.m4rot3(M.m4mul(parentW, SK.localMat(n)));
      const childDelta = M.m3v(M.m3T(Rj), delta);
      for (const c of n.children) { const cn = sc.nodes[c]; cn.t = M.sub(cn.t, childDelta); }
    }
    recomputeIbm(sc);
    return { movedMm: mm(M.len(delta)) };
  }
  function moveJoint(sc, k, deltaWorld, opts = {}) {
    const cur = jointWorld(sc, k);
    return setJointWorldPos(sc, k, M.add(cur, deltaWorld), opts);
  }
  function snapJointToGrid(sc, k, step = 0.005) {
    const p = jointWorld(sc, k);
    const q = p.map(v => Math.round(v / step) * step);
    return { before: p.map(r3), after: q.map(r3), ...setJointWorldPos(sc, k, q, { withKids: true }) };
  }
  const SYM_PAIRS_CANON = [['LeftShoulder', 'RightShoulder'], ['LeftArm', 'RightArm'],
    ['LeftForeArm', 'RightForeArm'], ['LeftHand', 'RightHand'],
    ['LeftUpLeg', 'RightUpLeg'], ['LeftLeg', 'RightLeg'], ['LeftFoot', 'RightFoot'],
    ['LeftToeBase', 'RightToeBase']];
  function symmetryJointsMM(sc) {
    const W = SK.worldRest(sc);
    const byCanon = new Map(sc.joints.map(j => [sc.nodes[j].canon || sc.nodes[j].name, M.m4pos(W[j])]));
    const R = SK.roles(sc);
    const midX = R.hips != null ? M.m4pos(W[R.hips])[0] : 0;
    let worst = { pair: null, errMm: 0 };
    const per = [];
    for (const [ln, rn] of SYM_PAIRS_CANON) { const l = byCanon.get(ln), r = byCanon.get(rn);
      if (!l || !r) continue;
      const err = Math.hypot(2 * midX - l[0] - r[0], l[1] - r[1], l[2] - r[2]);
      per.push({ pair: ln + ' ↔ ' + rn, errMm: mm(err) });
      if (err * 1000 > worst.errMm) worst = { pair: ln + ' ↔ ' + rn, errMm: mm(err) }; }
    return { worst, pairs: per };
  }
  function mirrorJoints(sc, dir = 'L2R') {
    const W = SK.worldRest(sc);
    const byCanon = new Map(sc.joints.map(j => [sc.nodes[j].canon || sc.nodes[j].name, j]));
    const R = SK.roles(sc);
    const midX = R.hips != null ? M.m4pos(W[R.hips])[0] : 0;
    const before = symmetryJointsMM(sc).worst.errMm;
    let fixed = 0;
    for (const [ln, rn] of SYM_PAIRS_CANON) {
      const lj = byCanon.get(ln), rj = byCanon.get(rn);
      if (lj == null || rj == null) continue;
      const W2 = SK.worldRest(sc);
      const lp = M.m4pos(W2[lj]), rp = M.m4pos(W2[rj]);
      const ax = (Math.abs(lp[0] - midX) + Math.abs(rp[0] - midX)) / 2;
      const y = (lp[1] + rp[1]) / 2, z = (lp[2] + rp[2]) / 2;
      const lk = sc.joints.indexOf(lj), rk = sc.joints.indexOf(rj);
      if (dir === 'L2R') setJointWorldPos(sc, rk, [midX - ax, y, z], { withKids: true });
      else if (dir === 'R2L') setJointWorldPos(sc, lk, [midX + ax, y, z], { withKids: true });
      else { setJointWorldPos(sc, lk, [midX + ax, y, z], { withKids: true });
        setJointWorldPos(sc, rk, [midX - ax, y, z], { withKids: true }); }
      fixed++;
    }
    const after = symmetryJointsMM(sc).worst.errMm;
    return { fixed, beforeMm: before, afterMm: after };
  }
  /* snap về T-pose: khôi phục vị trí khớp đã lưu lúc build (baseline) */
  function snapToTPose(sc) {
    if (!sc._accurigBaseline) return { ok: false, missing: ['chưa có baseline T-pose (chỉ có sau buildRig/autoRig)'] };
    restoreScene(sc, sc._accurigBaseline);
    return { ok: true, restored: sc.joints.length + ' khớp về vị trí baseline' };
  }

  /* ================= SNAPSHOT / UNDO (Part 02 · 18.4) ================= */
  function snapshotScene(sc) {
    return { nodes: sc.nodes.map(n => ({ ...n, t: n.t.slice(), r: n.r.slice(), s: n.s.slice(),
        children: n.children.slice(), ...(n.preRot ? { preRot: n.preRot.slice() } : {}) })),
      joints: sc.joints.slice(), ibm: sc.ibm.map(m => m.slice()),
      meshes: sc.meshes.map(m => ({ pos: Float32Array.from(m.pos), nrm: Float32Array.from(m.nrm),
        jnt: Uint16Array.from(m.jnt), wgt: Float32Array.from(m.wgt) })),
      limits: sc.jointLimits ? JSON.parse(JSON.stringify(sc.jointLimits)) : null,
      name: sc.name };
  }
  function restoreScene(sc, snap) {
    sc.nodes = snap.nodes.map(n => ({ ...n, t: n.t.slice(), r: n.r.slice(), s: n.s.slice(), children: n.children.slice() }));
    sc.joints = snap.joints.slice();
    sc.ibm = snap.ibm.map(m => m.slice());
    sc.meshes.forEach((m, i) => { if (!snap.meshes[i]) return;
      m.pos = Float32Array.from(snap.meshes[i].pos); m.nrm = Float32Array.from(snap.meshes[i].nrm);
      m.jnt = Uint16Array.from(snap.meshes[i].jnt); m.wgt = Float32Array.from(snap.meshes[i].wgt); });
    if (snap.limits) sc.jointLimits = JSON.parse(JSON.stringify(snap.limits));
    return { ok: true };
  }
  function pushUndo(sc, label) {
    state.undoStack.push({ sc, snap: snapshotScene(sc), label, at: Date.now() });
    if (state.undoStack.length > 10) state.undoStack.shift();
    return state.undoStack.length;
  }
  function undo() {
    const top = state.undoStack.pop();
    if (!top) return { ok: false, missing: ['không còn gì để hoàn tác'] };
    restoreScene(top.sc, top.snap);
    return { ok: true, sc: top.sc, label: top.label, depth: state.undoStack.length };
  }
  function undoDepth() { return state.undoStack.length; }

  /* ================= WEIGHT PAINTING 4.3 (làm thật) =================
     - nearestBoneWeights: mỗi đỉnh lấy weight theo khoảng cách tới đoạn xương
       gần nhất (falloff lũy thừa, chuẩn hoá) — khác RIG.bind 'rigid' (cứng 1 xương).
     - normalizeWeights / smoothWeights: bọc RIG (đo số đỉnh đã sửa).
     - pruneWeights: bỏ weight < ngưỡng + cap 4 ảnh hưởng + chuẩn hoá lại.
     - sleeveToArm: đỉnh tay áo đang theo *Shoulder mà nằm xa vai (quá khớp Arm)
       thì chuyển weight sang *Arm (quy tắc tay áo theo Arm).
     - autoSkin: heat (RIG.bind — Heat Diffusion trên lưới) hoặc nearest. */
  function packWeights(m, Wd, nb, maxInf, thr) {
    const nv = m.pos.length / 3;
    const J = new Uint16Array(nv * 4), Wt = new Float32Array(nv * 4);
    let dropped = 0;
    const tmp = [];
    for (let v = 0; v < nv; v++) { tmp.length = 0;
      for (let c = 0; c < nb; c++) { const w = Wd[v * nb + c]; if (w > 1e-6) tmp.push([w, c]); }
      tmp.sort((a, b) => b[0] - a[0]);
      let sel = tmp.slice(0, maxInf);
      const s0 = sel.reduce((s, x) => s + x[0], 0);
      const kept = sel.filter(x => x[0] / (s0 || 1) >= thr);
      dropped += sel.length - kept.length;
      if (!kept.length && tmp.length) kept.push(tmp[0]);
      const s = kept.reduce((a, x) => a + x[0], 0) || 1;
      for (let i = 0; i < kept.length; i++) { J[v * 4 + i] = kept[i][1]; Wt[v * 4 + i] = kept[i][0] / s; } }
    m.jnt = J; m.wgt = Wt;
    return { dropped };
  }
  function nearestBoneWeights(sc, opts = {}) {
    if (!hasRIG()) return { ok: false, missing: ['thiếu module RIG'] };
    if (!sc.joints.length) return { ok: false, missing: ['rig chưa có xương'] };
    if (!sc.meshes.length) return { ok: false, missing: ['rig không có mesh'] };
    const power = opts.power ?? 4, thr = opts.thr ?? 0.02, maxInf = 4;
    const H = SK.height(sc).h || 1;
    const seg = RIG.segments(sc, { skipEnds: opts.skipEnds !== false });
    const dj = seg.filter(s => s.deform);
    const nb = sc.joints.length;
    const segDist = (p, a, b) => { const ab = M.sub(b, a);
      const t = M.clamp(M.dot(M.sub(p, a), ab) / (M.dot(ab, ab) || 1e-12), 0, 1);
      return M.dist(p, M.add(a, M.scl(ab, t))); };
    let verts = 0, dropped = 0;
    for (const m of sc.meshes) { const nv = m.pos.length / 3; verts += nv;
      const Wd = new Float32Array(nv * nb);
      for (let v = 0; v < nv; v++) { const p = [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]];
        let dmin = 1e9; const ds = new Float64Array(dj.length);
        dj.forEach((s, i) => { const d = segDist(p, s.a, s.b); ds[i] = d; dmin = Math.min(dmin, d); });
        const lim = dmin * 1.6 + 0.01 * H; let s = 0;
        dj.forEach((sg, i) => { if (ds[i] > lim) return;
          const w = 1 / Math.pow(ds[i] + 0.004 * H, power); Wd[v * nb + sg.k] += w; s += w; });
        if (s > 0) for (let c = 0; c < nb; c++) Wd[v * nb + c] /= s; }
      dropped += packWeights(m, Wd, nb, maxInf, thr).dropped; }
    const stats = RIG.weightStats(sc);
    return { ok: true, method: 'nearest-bone', verts, droppedBelowThr: dropped,
      stats: { verts: stats.verts, unweighted: stats.unweighted, sumErr: stats.sumErr,
        avgInf: +stats.avgInf.toFixed(2), maxInf: stats.maxInf, noWeightBones: stats.noWeightBones } };
  }
  function normalizeWeights(sc) {
    if (!hasRIG()) return { ok: false, missing: ['thiếu module RIG'] };
    const fixed = RIG.normalizeWeights(sc);
    return { ok: true, fixed, sumErr: RIG.weightStats(sc).sumErr };
  }
  function smoothWeights(sc, iters = 2) {
    if (!hasRIG()) return { ok: false, missing: ['thiếu module RIG'] };
    RIG.smoothWeights(sc, iters, 0.5);
    return { ok: true, iters, sumErr: RIG.weightStats(sc).sumErr };
  }
  function pruneWeights(sc, opts = {}) {
    if (!hasRIG()) return { ok: false, missing: ['thiếu module RIG'] };
    const thr = opts.thr ?? 0.02, maxInf = opts.maxInf ?? 4;
    const before = RIG.weightStats(sc);
    let vertsChanged = 0, dropped = 0;
    for (const m of sc.meshes) { const nv = m.pos.length / 3;
      for (let v = 0; v < nv; v++) {
        const list = [];
        for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] > 1e-6) list.push([m.wgt[v * 4 + c], m.jnt[v * 4 + c]]);
        if (!list.length) continue;
        list.sort((a, b) => b[0] - a[0]);
        const s0 = list.reduce((s, x) => s + x[0], 0);
        let kept = list.slice(0, maxInf).filter(x => x[0] / (s0 || 1) >= thr);
        if (!kept.length) kept = [list[0]];
        if (kept.length !== list.length) { vertsChanged++; dropped += list.length - kept.length; }
        const s = kept.reduce((a, x) => a + x[0], 0) || 1;
        for (let c = 0; c < 4; c++) { m.jnt[v * 4 + c] = c < kept.length ? kept[c][1] : 0;
          m.wgt[v * 4 + c] = c < kept.length ? kept[c][0] / s : 0; } } }
    const after = RIG.weightStats(sc);
    return { ok: true, thr, maxInf, vertsChanged, dropped,
      before: { avgInf: +before.avgInf.toFixed(2), maxInf: before.maxInf, sumErr: before.sumErr },
      after: { avgInf: +after.avgInf.toFixed(2), maxInf: after.maxInf, sumErr: after.sumErr } };
  }
  function sleeveToArm(sc) {
    if (!hasRIG()) return { ok: false, missing: ['thiếu module RIG'] };
    const R = SK.roles(sc), W = SK.worldRest(sc);
    let moved = 0, shoulderBefore = 0;
    for (const s of ['L', 'R']) {
      const shJ = R['shoulder_' + s], armJ = R['upperarm_' + s], faJ = R['lowerarm_' + s];
      if (shJ == null || armJ == null) continue;
      const shK = sc.joints.indexOf(shJ), armK = sc.joints.indexOf(armJ);
      const shP = M.m4pos(W[shJ]), armP = M.m4pos(W[armJ]);
      const faP = faJ != null ? M.m4pos(W[faJ]) : M.add(armP, M.sub(armP, shP));
      const axis = M.norm(M.sub(faP, shP)), armT = M.dot(M.sub(armP, shP), axis);
      for (const m of sc.meshes) { const nv = m.pos.length / 3;
        const PN = RIG.restPN(sc, m);
        for (let v = 0; v < nv; v++) {
          let dom = -1, dw = 0;
          for (let c = 0; c < 4; c++) if (m.wgt[v * 4 + c] > dw) { dw = m.wgt[v * 4 + c]; dom = m.jnt[v * 4 + c]; }
          if (dom !== shK) continue;
          shoulderBefore++;
          const p = [PN.P[v * 3], PN.P[v * 3 + 1], PN.P[v * 3 + 2]];
          const along = M.dot(M.sub(p, shP), axis);
          if (along <= armT) continue;   // còn trong vùng vai → giữ Shoulder
          for (let c = 0; c < 4; c++) if (m.jnt[v * 4 + c] === shK) { m.jnt[v * 4 + c] = armK; moved++; break; }
        } }
    }
    return { ok: true, shoulderDominatedBefore: shoulderBefore, movedToArm: moved };
  }
  function autoSkin(sc, opts = {}) {
    const method = opts.method === 'nearest' ? 'nearest' : 'heat';
    if (method === 'nearest') {
      const r = nearestBoneWeights(sc, opts);
      if (!r.ok) return r;
      const pr = pruneWeights(sc, { thr: opts.thr ?? 0.02 });
      const nm = normalizeWeights(sc);
      return { ok: true, method, bind: r, pruned: pr, normalized: nm };
    }
    if (hasAGW()) { const r = AUTOGENWEIGHT.genWeights(sc, { method: 'heat', smoothIters: opts.smoothIters ?? 2, mirror: opts.mirror !== false,
        power: opts.power ?? 4, iters: opts.iters ?? 8, thr: opts.thr ?? 0.02 });
      if (!r.ok) return { ok: false, missing: r.missing };
      const sl = sleeveToArm(sc);
      const pr = pruneWeights(sc, { thr: opts.thr ?? 0.02 });
      return { ok: true, method: 'heat', bind: r, sleeve: sl, pruned: pr }; }
    const bind = RIG.bind(sc, { method: 'heat', power: opts.power ?? 4, iters: opts.iters ?? 8, thr: opts.thr ?? 0.02 });
    const sl = sleeveToArm(sc);
    const pr = pruneWeights(sc, { thr: opts.thr ?? 0.02 });
    const nm = normalizeWeights(sc);
    return { ok: true, method: 'heat', bind, sleeve: sl, pruned: pr, normalized: nm };
  }

  /* ================= JOINT LIMIT CONFIGURATION (ROM người thật) =================
     Giới hạn lưu theo canon: {flex:[min,max], twist:[min,max], side:[min,max]} (độ).
     Ánh xạ: flex = Euler X local, twist = Euler Y local (xoắn dọc trục xương),
     side = Euler Z local. Nguồn: AAOS Joint Motion + hand-real-analysis
     (MCP 90°/PIP 100°/DIP 80°, cổ tay gập 80°/ngửa 70°, cái CMC 61°/63°);
     các khớp lớn dùng ROM chuẩn (khuỷu gập 0–145°, gối 0–140°, vai gập −60–180°).
     Đây là giới hạn kẹp FK/IK + kiểm clip — không phải giới hạn cứng vật lý. */
  const LIMITS = {
    Neck: { flex: [-25, 30], twist: [-60, 60], side: [-35, 35] },
    Head: { flex: [-20, 20], twist: [-50, 50], side: [-25, 25] },
    Spine: { flex: [-20, 25], twist: [-35, 35], side: [-20, 20] },
    Spine1: { flex: [-20, 25], twist: [-35, 35], side: [-20, 20] },
    Chest: { flex: [-20, 25], twist: [-35, 35], side: [-20, 20] },
    Spine2: { flex: [-20, 25], twist: [-35, 35], side: [-20, 20] },
    Hips: { flex: [-30, 30], twist: [-30, 30], side: [-25, 25] },
    LeftShoulder: { flex: [-20, 20], twist: [-15, 15], side: [-20, 20] },
    RightShoulder: { flex: [-20, 20], twist: [-15, 15], side: [-20, 20] },
    LeftArm: { flex: [-60, 180], twist: [-90, 90], side: [-30, 180] },
    RightArm: { flex: [-60, 180], twist: [-90, 90], side: [-30, 180] },
    LeftForeArm: { flex: [0, 145], twist: [-85, 85], side: [-5, 5] },
    RightForeArm: { flex: [0, 145], twist: [-85, 85], side: [-5, 5] },
    LeftHand: { flex: [-70, 80], twist: [-30, 30], side: [-25, 35] },
    RightHand: { flex: [-70, 80], twist: [-30, 30], side: [-25, 35] },
    LeftUpLeg: { flex: [-30, 120], twist: [-45, 45], side: [-45, 45] },
    RightUpLeg: { flex: [-30, 120], twist: [-45, 45], side: [-45, 45] },
    LeftLeg: { flex: [0, 140], twist: [-10, 10], side: [-10, 10] },
    RightLeg: { flex: [0, 140], twist: [-10, 10], side: [-10, 10] },
    LeftFoot: { flex: [-20, 45], twist: [-15, 15], side: [-30, 30] },
    RightFoot: { flex: [-20, 45], twist: [-15, 15], side: [-30, 30] },
    LeftToeBase: { flex: [0, 70], twist: [-10, 10], side: [-10, 10] },
    RightToeBase: { flex: [0, 70], twist: [-10, 10], side: [-10, 10] },
  };
  const FINGER_LIMITS = f => f === 'Thumb'
    ? { mcp: [0, 60], pip: [0, 88], dip: null, cmc: [0, 61] }
    : { mcp: [0, 90], pip: [0, 100], dip: [0, 80], cmc: null };
  function canonOf(sc, j) { return sc.nodes[j].canon || sc.nodes[j].name; }
  function applyDefaultLimits(sc) {
    sc.jointLimits = sc.jointLimits || {};
    let applied = 0;
    for (const j of sc.joints) { const c = canonOf(sc, j);
      if (LIMITS[c]) { sc.jointLimits[c] = JSON.parse(JSON.stringify(LIMITS[c])); applied++; continue; }
      const fm = c.match(/^(Left|Right)Hand(Thumb|Index|Middle|Ring|Pinky)([1-4])$/);
      if (fm) { const lim = FINGER_LIMITS(fm[2]);
        const slot = { 1: 'mcp', 2: 'pip', 3: 'dip', 4: 'dip' }[fm[3]];
        const rng = slot === 'mcp' ? lim.mcp : slot === 'pip' ? lim.pip : lim.dip;
        if (rng) { sc.jointLimits[c] = { flex: rng, twist: [-10, 10], side: [-15, 15] }; applied++; } } }
    return { ok: true, applied, total: sc.joints.length };
  }
  function setJointLimit(sc, canon, lim) {
    sc.jointLimits = sc.jointLimits || {};
    sc.jointLimits[canon] = JSON.parse(JSON.stringify(lim));
    return { ok: true, canon, lim: sc.jointLimits[canon] };
  }
  function getJointLimit(sc, canon) {
    if (sc.jointLimits && sc.jointLimits[canon]) return sc.jointLimits[canon];
    return LIMITS[canon] || null;
  }
  function eulerDegOfQuat(q) { const e = M.m3ToEuler(M.q2m3(q), 'XYZ'); return e.map(v => v * M.R2D); }
  function checkLimits(sc, anim = null) {
    const violations = [];
    const checkOne = (canon, eul, frame) => { const lim = getJointLimit(sc, canon);
      if (!lim) return;
      const axes = [['flex', eul[0]], ['twist', eul[1]], ['side', eul[2]]];
      for (const [ax, v] of axes) { const [lo, hi] = lim[ax];
        if (v < lo - 0.5 || v > hi + 0.5)
          violations.push({ joint: canon, axis: ax, value: +v.toFixed(1), limit: [lo, hi], frame }); } };
    if (!anim) { for (const j of sc.joints) checkOne(canonOf(sc, j), eulerDegOfQuat(sc.nodes[j].r), 0); }
    else { for (let k = 0; k < anim.n; k++) for (const j of sc.joints) { const tr = anim.tracks.get(j);
        if (tr && tr.r) checkOne(canonOf(sc, j), eulerDegOfQuat(Array.from(tr.r.subarray(k * 4, k * 4 + 4))), k); } }
    return { violations: violations.slice(0, 20), total: violations.length,
      jointsChecked: sc.joints.length, frames: anim ? anim.n : 1 };
  }

  /* ================= HAND FORMS (ngón — procedural, ghi rõ) =================
     10 hình tay theo hand-real-analysis: góc [MCP, PIP, DIP] từng ngón +
     cái [CMC, MCP, IP]; DIP ≈ 0,67×PIP (không key DIP độc lập); chuyển hình
     trong 3–8 frame @30fps do animator key (module chỉ đặt tư thế tĩnh).
     applyHandForm xoay khớp ngón quanh trục gập thế giới (đo lại bằng
     worldRest sau khi đặt — kiểm thật, không chỉ ghi góc). */
  const HAND_FORMS = {
    REST: { label: 'Thả lỏng', fingers: { Index: [10, 15, 10], Middle: [10, 15, 10], Ring: [12, 18, 12], Pinky: [15, 20, 13] }, thumb: [10, 10, 8], spread: 0.4 },
    FIST: { label: 'Nắm đấm', fingers: { Index: [85, 95, 64], Middle: [85, 95, 64], Ring: [85, 95, 64], Pinky: [80, 90, 60] }, thumb: [25, 45, 40], spread: 0.1 },
    PALM: { label: 'Chưởng (mở thẳng)', fingers: { Index: [0, 0, 0], Middle: [0, 0, 0], Ring: [0, 0, 0], Pinky: [0, 0, 0] }, thumb: [15, 5, 5], spread: 0.7 },
    SWORD1: { label: 'Kiếm chỉ (trỏ duỗi)', fingers: { Index: [0, 0, 0], Middle: [85, 95, 64], Ring: [85, 95, 64], Pinky: [80, 90, 60] }, thumb: [25, 45, 40], spread: 0.3 },
    CLAW: { label: 'Ưng trảo (mở→khép khi chụp)', fingers: { Index: [60, 80, 54], Middle: [60, 80, 54], Ring: [60, 80, 54], Pinky: [55, 75, 50] }, thumb: [35, 30, 25], spread: 0.8 },
    HOOK: { label: 'Hạc chủy (móc)', fingers: { Index: [70, 95, 64], Middle: [70, 95, 64], Ring: [70, 95, 64], Pinky: [65, 90, 60] }, thumb: [20, 35, 30], spread: 0.2 },
  };
  function applyHandForm(sc, side, formName) {
    const form = HAND_FORMS[formName];
    if (!form) return { ok: false, missing: ['không có hình tay ' + formName + ' (có: ' + Object.keys(HAND_FORMS).join(', ') + ')'] };
    const sg = side === 'Left' ? 1 : -1;
    const W = SK.worldRest(sc);
    const byCanon = new Map(sc.joints.map(j => [sc.nodes[j].canon || sc.nodes[j].name, j]));
    const handJ = byCanon.get(side + 'Hand');
    if (handJ == null) return { ok: false, missing: ['rig không có xương ' + side + 'Hand'] };
    const handP = M.m4pos(W[handJ]);
    // trục gập ≈ vuông góc hướng ngón + trục dọc: lấy theo mẫu RIG.romAnim
    // (axis = norm(cross(dir, [0,1,0]))), xoay trong hệ thế giới, compose local.
    const qWorld = new Map();
    const setWorldRot = (j, q) => { qWorld.set(j, q); };
    for (const j of sc.joints) setWorldRot(j, [0, 0, 0, 1]);
    const computeWorld = () => { const out = new Map();
      const f = j => { if (out.has(j)) return out.get(j);
        const n = sc.nodes[j];
        const ql = n.r;
        const qp = n.parent != null ? f(n.parent) : [0, 0, 0, 1];
        const q = M.qmul(qp, ql); out.set(j, q); return q; };
      sc.nodes.forEach((_, i) => f(i)); return out; };
    let qw = computeWorld();
    // M.axisAngle trả MA TRẬN 3×3 — đây mới là quaternion trục–góc:
    const qAxisAngle = (axis, ang) => { const a = M.norm(axis), s = Math.sin(ang / 2);
      return [a[0] * s, a[1] * s, a[2] * s, Math.cos(ang / 2)]; };
    const applied = [];
    const curlJoint = (canon, angleDeg) => { const j = byCanon.get(canon);
      if (j == null) return;
      const W2 = SK.worldRest(sc);
      const p = sc.nodes[j].parent, dir = M.norm(M.sub(M.m4pos(W2[j]), M.m4pos(W2[p])));
      let axis = M.cross(dir, [0, 1, 0]);
      if (M.len(axis) < 0.2) axis = M.cross(dir, [0, 0, 1]);
      axis = M.norm(axis);
      const qParentWorld = p != null ? qw.get(p) : [0, 0, 0, 1];
      const qDelta = qAxisAngle(axis, -sg * angleDeg * M.D2R);
      const qLocal = M.qmul(M.qmul(M.qconj(qParentWorld), qDelta), qParentWorld);
      sc.nodes[j].r = M.qmul(qLocal, sc.nodes[j].r);
      qw = computeWorld();
      applied.push({ joint: canon, angleDeg }); };
    for (const f of FINGER_CANON) {
      const ang = f === 'Thumb' ? form.thumb : form.fingers[f];
      if (!ang) continue;
      if (f === 'Thumb') { // [CMC, MCP, IP] → khớp 1/2/3 (khớp 4 = đầu mút, không xoay)
        curlJoint(`${side}HandThumb1`, ang[0]); curlJoint(`${side}HandThumb2`, ang[1]); curlJoint(`${side}HandThumb3`, ang[2]);
      } else { // [MCP, PIP, DIP] → khớp 1/2/3; DIP = 0,67×PIP đã có trong bảng
        curlJoint(`${side}Hand${f}1`, ang[0]); curlJoint(`${side}Hand${f}2`, ang[1]); curlJoint(`${side}Hand${f}3`, ang[2]);
      }
    }
    recomputeIbm(sc);
    // đo thật: khoảng cách đầu ngón giữa – lòng bàn tay sau khi đặt hình
    const W3 = SK.worldRest(sc);
    const tipJ = byCanon.get(side + 'HandMiddle4') || byCanon.get(side + 'HandMiddle3');
    const tipPalmMm = tipJ != null ? mm(M.dist(M.m4pos(W3[tipJ]), handP)) : null;
    return { ok: true, form: formName, label: form.label, side, applied,
      tipPalmMm, procedural: true,
      note: 'Hình tay procedural theo bảng góc tay thật (không phải mocap ngón tay).' };
  }

  /* ================= RIG VALIDATOR 4.4 (9 nhóm) =================
     validateRig(sc): mỗi check {group, id, label, status, value, detail}.
     status: PASS / WARN / FAIL / SKIP (SKIP = thiếu module đo, ghi rõ lý do).
     validated (xanh) khi 0 FAIL. WARN được liệt kê, không chặn. */
  function validateRig(sc) {
    if (!sc) return { ok: false, missing: ['chưa có rig để kiểm'] };
    if (!hasSK() || !hasRIG()) return { ok: false, missing: ['thiếu module ' + (!hasSK() ? 'SK' : 'RIG')] };
    const checks = [];
    const t = (group, id, label, status, value, detail) =>
      checks.push({ group, id, label, status, value: String(value), detail: String(detail || '') });
    const H = SK.height(sc).h || 1;
    const W = SK.worldRest(sc);
    const R = SK.roles(sc);
    const byCanon = new Map(sc.joints.map(j => [sc.nodes[j].canon || sc.nodes[j].name, j]));
    const wpos = c => { const j = byCanon.get(c); return j != null ? M.m4pos(W[j]) : null; };
    const boneLen = c => { const j = byCanon.get(c); if (j == null) return null;
      const kids = sc.nodes[j].children.filter(ch => sc.joints.includes(ch));
      if (!kids.length) return null;
      return M.dist(M.m4pos(W[j]), M.m4pos(W[kids[0]])); };
    /* 1 · Bone Hierarchy */
    try { const ord = SK.order(sc);
      const roots = sc.nodes.filter(n => n.parent == null);
      t('hierarchy', 'order', 'Cha trước con (topological order)', ord.length === sc.nodes.length ? 'PASS' : 'FAIL',
        ord.length + '/' + sc.nodes.length + ' node', 'SK.order phải đi hết mọi node, không cycle.');
      t('hierarchy', 'root', 'Một nút gốc duy nhất (Root/Armature)', roots.length === 1 ? 'PASS' : 'WARN',
        roots.length + ' gốc: ' + roots.map(n => n.name).join(', '), 'Rig chuẩn có 1 gốc; nhiều gốc vẫn chạy nhưng xuất FBX/Unity có thể lệch.');
      const orphan = sc.joints.filter(j => sc.nodes[j].parent == null && sc.nodes[j].canon !== 'Hips' && sc.nodes[j].canon !== 'Root');
      t('hierarchy', 'orphan', 'Không xương mồ côi (trừ Hips)', orphan.length === 0 ? 'PASS' : 'FAIL',
        orphan.length + ' xương mồ côi', orphan.map(j => sc.nodes[j].name).join(', '));
      // Part 04.1 / 22.6: Neck + 2 vai phải là con của Chest (Spine2 đổi tên),
      // không treo thẳng dưới Spine1 — lỗi này từng khiến Chest thành xương
      // lá và độ dài Chest lệch GLB 95 mm vs FBX 166 mm khi nhập lại Blender.
      const chest = byCanon.get('Chest') ?? byCanon.get('Spine2');
      const chestKids = ['Neck', 'LeftShoulder', 'RightShoulder'].filter(c => byCanon.has(c));
      const wrongParent = chestKids.filter(c => sc.nodes[byCanon.get(c)].parent !== chest);
      t('hierarchy', 'chest-parent', 'Neck + vai là con của Chest (không treo dưới Spine1)',
        chest == null ? 'SKIP' : wrongParent.length === 0 ? 'PASS' : 'FAIL',
        chest == null ? 'không có Chest trong rig' : wrongParent.length + ' khớp sai cha',
        wrongParent.map(c => c + ' ← ' + (sc.nodes[sc.nodes[byCanon.get(c)].parent] || {}).name).join(', '));
    } catch (e) { t('hierarchy', 'error', 'Kiểm hierarchy', 'FAIL', 'lỗi', e.message); }
    /* 2 · Orientation — hướng xương so với kỳ vọng (facing +Z, lên +Y).
       Tay: KHÔNG đòi cánh tay chỉ đúng +X (A-pose tay chếch 42°+ là bình
       thường) — kiểm (a) cẳng tay nối tiếp cánh tay (dot > 0,5, tay gần thẳng
       ở tư thế nghỉ) và (b) dấu ngang đúng bên (trái +X, phải −X). */
    try { const dirOf = (a, b) => { const pa = wpos(a), pb = wpos(b);
        return pa && pb ? M.norm(M.sub(pb, pa)) : null; };
      let worst = 1, worstWhat = '';
      const spineD = dirOf('Hips', 'Spine') || dirOf('Spine1', 'Chest');
      if (spineD) { const d = M.dot(spineD, [0, 1, 0]); if (d < worst) { worst = d; worstWhat = 'cột sống'; } }
      const neckD = dirOf('Chest', 'Neck') || dirOf('Spine2', 'Neck');
      if (neckD) { const d = M.dot(neckD, [0, 1, 0]); if (d < worst) { worst = d; worstWhat = 'cổ'; } }
      for (const [s, sg] of [['Left', 1], ['Right', -1]]) {
        const ua = dirOf(s + 'Arm', s + 'ForeArm'), fa = dirOf(s + 'ForeArm', s + 'Hand');
        if (ua && fa) { const d = M.dot(ua, fa); if (d < worst) { worst = d; worstWhat = 'cẳng tay ' + s + ' không nối tiếp cánh tay'; } }
        if (ua) { const lat = ua[0] * sg; if (lat < worst && lat < 0.3) { worst = lat; worstWhat = 'cánh tay ' + s + ' chỉ sai bên'; } }
        const th = dirOf(s + 'UpLeg', s + 'Leg'), sh = dirOf(s + 'Leg', s + 'Foot');
        if (th) { const d = M.dot(th, [0, -1, 0]); if (d < worst) { worst = d; worstWhat = 'đùi ' + s; } }
        if (sh) { const d = M.dot(sh, [0, -1, 0]); if (d < worst) { worst = d; worstWhat = 'cẳng chân ' + s; } }
      }
      t('orientation', 'dirs', 'Hướng xương đúng (cột sống ↑, tay nối tiếp, chân ↓)',
        worst > 0.5 ? 'PASS' : worst > 0 ? 'WARN' : 'FAIL', 'dot tệ nhất ' + worst.toFixed(2) + (worstWhat ? ' (' + worstWhat + ')' : ''),
        'dot < 0 = xương chỉ ngược hướng kỳ vọng (sai hướng rest).');
    } catch (e) { t('orientation', 'error', 'Kiểm hướng xương', 'FAIL', 'lỗi', e.message); }
    /* 3 · Joint Position */
    try { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (const m of sc.meshes) for (let i = 0; i < m.pos.length; i += 3)
        for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.pos[i + k]); hi[k] = Math.max(hi[k], m.pos[i + k]); }
      const margin = 0.03 * H;
      const outside = sc.joints.filter(j => { const p = M.m4pos(W[j]);
        return p.some((v, k) => v < lo[k] - margin || v > hi[k] + margin); });
      t('position', 'in-bbox', 'Khớp nằm trong bbox mesh (+3% H)',
        outside.length === 0 ? 'PASS' : 'WARN', outside.length + '/' + sc.joints.length + ' khớp ngoài bbox',
        outside.slice(0, 5).map(j => sc.nodes[j].name).join(', '));
      const ankL = wpos('LeftFoot'), ankR = wpos('RightFoot');
      const ankH = ankL && ankR ? (ankL[1] + ankR[1]) / 2 - lo[1] : null;
      t('position', 'ankle-h', 'Cổ chân cao hợp lý so với mặt đất',
        ankH == null ? 'SKIP' : ankH > 0.015 * H && ankH < 0.15 * H ? 'PASS' : 'WARN',
        ankH == null ? 'không có khớp chân' : mm(ankH) + ' mm (' + Math.round(ankH / H * 100) + '% H)',
        'Người thường ~5% H, chibi ~6% H.');
      const sym = symmetryJointsMM(sc);
      t('position', 'symmetry', 'Đối xứng trái↔phải (khớp)',
        sym.worst.errMm <= 5 ? 'PASS' : sym.worst.errMm <= 15 ? 'WARN' : 'FAIL',
        'lệch lớn nhất ' + sym.worst.errMm + ' mm' + (sym.worst.pair ? ' (' + sym.worst.pair + ')' : ''),
        'Ngưỡng: ≤5 mm PASS, ≤15 mm WARN. Dùng Rig Repair → symmetry để sửa.');
    } catch (e) { t('position', 'error', 'Kiểm vị trí khớp', 'FAIL', 'lỗi', e.message); }
    /* 4 · Bone Length */
    try { let short = [], long = [];
      for (const j of sc.joints) { const c = canonOf(sc, j); const L = boneLen(c);
        if (L == null) continue;
        if (L < 0.002 * H) short.push(c + ' ' + mm(L) + 'mm');
        if (L > 0.6 * H) long.push(c + ' ' + mm(L) + 'mm'); }
      t('length', 'range', 'Độ dài xương trong khoảng (0,2%–60% H)',
        short.length === 0 && long.length === 0 ? 'PASS' : 'WARN',
        short.length + ' quá ngắn · ' + long.length + ' quá dài', (short.concat(long)).slice(0, 5).join(', '));
      const ua = boneLen('LeftArm'), fa = boneLen('LeftForeArm');
      const ratio = ua && fa ? (ua / fa).toFixed(2) : null;
      t('length', 'arm-ratio', 'Tỉ lệ cánh tay/cẳng tay (trái)',
        ratio == null ? 'SKIP' : ua / fa > 0.4 && ua / fa < 2.5 ? 'PASS' : 'WARN',
        ratio == null ? 'thiếu khớp tay' : 'cánh tay ' + mm(ua) + ' mm / cẳng tay ' + mm(fa) + ' mm = ' + ratio,
        'Ngoài 0,4–2,5× là bất thường (sai vị trí khuỷu hoặc sai tỉ lệ mesh).');
      // xương lá: End node phải cách cha > 0 (glTF/FBX đều cần độ dài lá đúng)
      const ends = sc.joints.filter(j => /(_End|End)$/.test(sc.nodes[j].name));
      let badLeaf = 0;
      for (const j of ends) { const p = sc.nodes[j].parent;
        if (p == null) continue;
        if (M.dist(M.m4pos(W[j]), M.m4pos(W[p])) < 0.001 * H) badLeaf++; }
      t('length', 'leaf', 'Xương lá (End) có độ dài > 0',
        badLeaf === 0 ? 'PASS' : 'FAIL', ends.length + ' xương lá · ' + badLeaf + ' độ dài ≈ 0',
        'Xương lá 0 mm làm FBX nhập lại sai độ dài (bài học handfix: Middle4 25,9→71,4 mm).');
    } catch (e) { t('length', 'error', 'Kiểm độ dài xương', 'FAIL', 'lỗi', e.message); }
    /* 5 · Weight Distribution */
    try { const ws = RIG.weightStats(sc);
      t('weight', 'sum', 'Tổng weight mỗi đỉnh = 1', ws.sumErr <= 1e-3 ? 'PASS' : 'FAIL',
        'lệch lớn nhất ' + ws.sumErr.toExponential(2), 'Ngưỡng 1e-3.');
      t('weight', 'inf', '≤ 4 xương/đỉnh', ws.maxInf <= 4 ? 'PASS' : 'FAIL',
        'TB ' + ws.avgInf.toFixed(2) + ' · tối đa ' + ws.maxInf, ws.bad ? ws.bad + ' giá trị weight lỗi' : '');
      t('weight', 'unweighted', 'Không đỉnh mất weight', ws.unweighted === 0 ? 'PASS' : 'FAIL',
        ws.unweighted + '/' + ws.verts + ' đỉnh không weight',
        ws.noWeightBones.length ? 'xương không kéo đỉnh: ' + ws.noWeightBones.slice(0, 5).join(', ') : '');
      if (ws.noWeightBones.length) t('weight', 'noweight-bones', 'Xương nào cũng kéo được đỉnh',
        'WARN', ws.noWeightBones.length + ' xương 0 đỉnh: ' + ws.noWeightBones.slice(0, 6).join(', '),
        'Thường là xương ngón trên tay mitten (không có hình học ngón tách rời) — ngón dựng theo tỉ lệ chuẩn, chỉ cử động bằng xoay khớp, da tay theo xương Hand. Muốn ngón kéo da thật phải remodel tách ngón.');
    } catch (e) { t('weight', 'error', 'Kiểm weight', 'FAIL', 'lỗi', e.message); }
    /* 6 · Skin Deformation + 9 · Mesh Stretching (cần POSE để uốn thử) */
    if (!hasPOSE()) {
      t('deform', 'bend90', 'Uốn khuỷu/gối 90° (biến dạng da)', 'SKIP', 'thiếu module POSE',
        'Cần POSE (10_pose.js) để uốn thử — chạy lại khi đủ module, không bịa PASS.');
      t('stretch', 'mesh', 'Giãn mesh khi uốn (diện tích tam giác)', 'SKIP', 'thiếu module POSE',
        'Cùng lý do như trên.');
    } else {
      try { const d = RIG.deformTest(sc, 90);
        t('deform', 'bend90', 'Uốn khuỷu/gối 90° (biến dạng da)',
          d.meanStretch < 0.05 && d.collapsed === 0 ? 'PASS' : d.meanStretch < 0.15 ? 'WARN' : 'FAIL',
          'giãn TB ' + (d.meanStretch * 100).toFixed(1) + '% · tối đa ' + (d.maxStretch * 100).toFixed(1) + '% · ' + d.collapsed + '/' + d.tris + ' tam giác sụp',
          'Ngưỡng: giãn TB <5% PASS, <15% WARN; tam giác sụp >0 là WARN trở lên.');
        t('stretch', 'mesh', 'Giãn mesh khi uốn (diện tích tam giác)',
          d.meanStretch < 0.05 ? 'PASS' : d.meanStretch < 0.15 ? 'WARN' : 'FAIL',
          'giãn cạnh TB ' + (d.meanStretch * 100).toFixed(1) + '%', 'Cùng phép uốn 90° như nhóm deform.');
      } catch (e) { t('deform', 'error', 'Thử uốn biến dạng', 'FAIL', 'lỗi', e.message); }
    }
    /* 7 · Joint Collision — tay ngoài thân ở tư thế nghỉ */
    try { const hipsP = wpos('Hips'), neckP = wpos('Neck');
      const torsoHalf = sc._accurig && sc._accurig.anatomy ? sc._accurig.anatomy.torsoHalf * (SK.height(sc).h || 1) : 0.12 * H;
      if (!hipsP || !neckP) t('collision', 'hand-torso', 'Tay ngoài thân (nghỉ)', 'SKIP', 'thiếu khớp Hips/Neck', '');
      else { let worst = { side: null, clearanceMm: 1e9 };
        for (const s of ['Left', 'Right']) { const hp = wpos(s + 'Hand');
          if (!hp) continue;
          const ab = M.sub(neckP, hipsP), tt = M.clamp(M.dot(M.sub(hp, hipsP), ab) / (M.dot(ab, ab) || 1e-12), 0, 1);
          const closest = M.add(hipsP, M.scl(ab, tt));
          const clearance = M.dist(hp, closest) - torsoHalf;
          if (clearance < worst.clearanceMm) worst = { side: s, clearanceMm: mm(clearance) }; }
        t('collision', 'hand-torso', 'Tay ngoài thân (nghỉ) — khoảng hở tới capsule thân',
          worst.clearanceMm >= 0 ? 'PASS' : worst.clearanceMm >= -20 ? 'WARN' : 'FAIL',
          'hở ít nhất ' + worst.clearanceMm + ' mm (' + (worst.side || '?') + ')',
          'Âm = tay chìm vào thân ở tư thế nghỉ (quy tắc đứng: tay phải ở ngoài thân).');
      }
    } catch (e) { t('collision', 'error', 'Kiểm xuyên tay–thân', 'FAIL', 'lỗi', e.message); }
    /* 8 · Joint Limits */
    try { const major = Object.keys(LIMITS);
      const have = major.filter(c => getJointLimit(sc, c));
      const lim = checkLimits(sc, null);
      t('limits', 'present', 'Giới hạn xoay có đủ cho khớp chính',
        have.length >= major.length * 0.8 ? 'PASS' : 'WARN', have.length + '/' + major.length + ' khớp chính có limits',
        'Thiếu limits → FK/IK có thể xoay quá ROM người thật. Dùng Rig Repair → limits.');
      t('limits', 'rest', 'Tư thế nghỉ nằm trong giới hạn',
        lim.total === 0 ? 'PASS' : 'FAIL', lim.total + ' vi phạm ở tư thế nghỉ',
        lim.violations.slice(0, 3).map(v => v.joint + ' ' + v.axis + ' ' + v.value + '° ∉ ' + v.limit).join('; '));
    } catch (e) { t('limits', 'error', 'Kiểm giới hạn khớp', 'FAIL', 'lỗi', e.message); }
    const pass = checks.filter(c => c.status === 'PASS').length;
    const warn = checks.filter(c => c.status === 'WARN').length;
    const fail = checks.filter(c => c.status === 'FAIL').length;
    const skip = checks.filter(c => c.status === 'SKIP').length;
    const validated = fail === 0;
    return { ok: true, validated, status: validated ? 'validated' : 'needs-fix',
      pass, warn, fail, skip, total: checks.length, checks,
      summary: pass + ' PASS / ' + warn + ' WARN / ' + fail + ' FAIL / ' + skip + ' SKIP' +
        (validated ? ' — VALIDATED (xanh)' : ' — CẦN SỬA') };
  }

  /* ================= RIG REPAIR =================
     repairRig(sc, fixes): fixes = ['symmetry','leaf','weights','limits',
     'elbow','sleeve','orientation']. Mỗi fix trả {id, before, after, fixed}.
     Không sửa lén: chỉ chạy fix user chọn (hoặc autoRepair chọn fix an toàn). */
  function repairRig(sc, fixes = ['symmetry', 'leaf', 'limits', 'sleeve']) {
    const out = [];
    const H = SK.height(sc).h || 1;
    if (fixes.includes('symmetry')) { const r = mirrorJoints(sc, 'avg');
      out.push({ id: 'symmetry', label: 'Cân đối xứng trái↔phải', before: r.beforeMm + ' mm', after: r.afterMm + ' mm', fixed: r.afterMm <= 5 }); }
    if (fixes.includes('leaf')) { const W = SK.worldRest(sc);
      let n = 0, minBefore = 1e9;
      for (const j of sc.joints) { if (!/(_End|End)$/.test(sc.nodes[j].name)) continue;
        const p = sc.nodes[j].parent; if (p == null) continue;
        const d = M.dist(M.m4pos(W[j]), M.m4pos(W[p])); minBefore = Math.min(minBefore, d);
        if (d < 0.002 * H) { const dir = M.norm(M.sub(M.m4pos(W[j]), M.m4pos(W[p])));
          const dd = M.len(dir) > 0.5 ? dir : [0, 1, 0];
          sc.nodes[j].t = M.scl(dd, Math.max(d, 0.01 * H)); n++; } }
      recomputeIbm(sc);
      let minAfter = 1e9; const W2 = SK.worldRest(sc);
      for (const j of sc.joints) { if (!/(_End|End)$/.test(sc.nodes[j].name)) continue;
        const p = sc.nodes[j].parent; if (p == null) continue;
        minAfter = Math.min(minAfter, M.dist(M.m4pos(W2[j]), M.m4pos(W2[p]))); }
      out.push({ id: 'leaf', label: 'Kéo dài xương lá ≈ 0', before: n + ' xương ngắn (ngắn nhất ' + mm(minBefore === 1e9 ? 0 : minBefore) + ' mm)',
        after: 'ngắn nhất ' + mm(minAfter === 1e9 ? 0 : minAfter) + ' mm', fixed: minAfter >= 0.002 * H }); }
    if (fixes.includes('weights')) { const before = RIG.weightStats(sc);
      const r = autoSkin(sc, { method: 'heat' });
      const after = RIG.weightStats(sc);
      out.push({ id: 'weights', label: 'Gắn lại da + prune + chuẩn hoá',
        before: before.unweighted + ' đỉnh mất weight, lệch tổng ' + before.sumErr.toExponential(1),
        after: after.unweighted + ' đỉnh mất weight, lệch tổng ' + after.sumErr.toExponential(1),
        fixed: r.ok && after.unweighted === 0 && after.sumErr <= 1e-3 }); }
    if (fixes.includes('limits')) { const r = applyDefaultLimits(sc);
      out.push({ id: 'limits', label: 'Áp giới hạn xoay mặc định (ROM người thật)',
        before: 'chưa áp / thiếu', after: r.applied + '/' + r.total + ' khớp có limits', fixed: r.applied > 0 }); }
    if (fixes.includes('sleeve')) { const r = sleeveToArm(sc);
      out.push({ id: 'sleeve', label: 'Tay áo theo Arm (không theo Shoulder)',
        before: r.shoulderDominatedBefore + ' đỉnh theo Shoulder', after: r.movedToArm + ' đỉnh chuyển sang Arm',
        fixed: true }); }
    if (fixes.includes('elbow')) { out.push({ id: 'elbow', label: 'Dời khuỷu về nếp gập đo được',
        before: 'xem measureJoints (crease)', after: 'chạy lại buildRig/measureJoints để đo lại',
        fixed: false, note: 'Fix khuỷu cần đo lại từ mesh — dùng buildRig (đã dời khuỷu về nếp gập khi dựng) thay vì sửa tay.' }); }
    if (fixes.includes('orientation')) { let n = 0;
      for (const j of sc.joints) { const e = eulerDegOfQuat(sc.nodes[j].r);
        if (e.some(v => Math.abs(v) > 0.5)) { sc.nodes[j].r = [0, 0, 0, 1]; n++; } }
      recomputeIbm(sc);
      out.push({ id: 'orientation', label: 'Reset xoay nghỉ về đơn vị (khớp lệch xoay)',
        before: n + ' khớp lệch xoay ở tư thế nghỉ', after: '0 khớp lệch', fixed: true }); }
    return { ok: true, fixes: out };
  }

  /* ================= EXPORT GLB/FBX + ROUND-TRIP (Part 14) =================
     exportRig(sc, opts): GLB qua GLTF.write (fresh — keepOriginal:false để
     skin mới có đủ joints; đánh đổi: extension/morph của GLB gốc bị bỏ,
     texture base color giữ lại khi m.image còn), FBX 7400 qua FBX.write.
     roundtripCheck: đọc lại file vừa xuất bằng đúng parser của trang, đếm
     xương / VG / độ dài xương lá / texture — ghi rõ khác biệt GLB vs FBX. */
  function leafLengths(sc) {
    const W = SK.worldRest(sc); const out = {};
    for (const j of sc.joints) { const n = sc.nodes[j];
      if (!/(_End|End)$/.test(n.name)) continue;
      const p = n.parent; if (p == null) continue;
      out[n.name] = mm(M.dist(M.m4pos(W[j]), M.m4pos(W[p]))); }
    return out;
  }
  function vgCoverage(sc) {
    const nb = sc.joints.length, per = new Uint32Array(nb);
    let verts = 0;
    for (const m of sc.meshes) { const nv = m.pos.length / 3; verts += nv;
      for (let v = 0; v < nv; v++) for (let c = 0; c < 4; c++)
        if (m.wgt[v * 4 + c] > 1e-4) per[m.jnt[v * 4 + c]]++; }
    const covered = [...per].filter(x => x > 0).length;
    const empty = sc.joints.filter((j, k) => per[k] === 0).map(j => sc.nodes[j].name);
    return { verts, bonesWithVerts: covered, bonesTotal: nb, emptyBones: empty };
  }
  async function exportRig(sc, opts = {}) {
    const name = opts.name || sc.name || 'accurig_rig';
    const formats = opts.formats || ['glb', 'fbx'];
    const out = { ok: true, name, files: {}, roundtrip: {} };
    if (!sc.joints.length) return { ok: false, missing: ['rig chưa có xương — không xuất được'] };
    if (formats.includes('glb')) {
      if (!hasGLTF()) out.files.glb = { ok: false, missing: ['thiếu module GLTF (03_gltf.js)'] };
      else { try { const bytes = GLTF.write(sc, { anims: [], keepOriginal: false });
          out.files.glb = { ok: true, bytes, size: bytes.length, format: 'GLB (glTF 2.0, fresh write — skin mới, không giữ extension/morph GLB gốc)' };
        } catch (e) { out.files.glb = { ok: false, missing: ['xuất GLB lỗi: ' + e.message] }; } }
    }
    if (formats.includes('fbx')) {
      if (!hasFBX()) out.files.fbx = { ok: false, missing: ['thiếu module FBX (05_fbx.js)'] };
      else { try { const bytes = FBX.write(sc, [], { withMesh: true, name });
          out.files.fbx = { ok: true, bytes, size: bytes.length, format: 'FBX binary 7.4 (FBX 7400)' };
        } catch (e) { out.files.fbx = { ok: false, missing: ['xuất FBX lỗi: ' + e.message] }; } }
    }
    if (formats.includes('usd')) out.files.usd = { ok: false, missing: [NOT_IMPLEMENTED.usd] };
    // round-trip: đọc lại bằng parser của trang
    for (const f of ['glb', 'fbx']) { const file = out.files[f];
      if (!file || !file.ok) continue;
      try { const re = f === 'glb' ? GLTF.parse(file.bytes.buffer.slice(file.bytes.byteOffset, file.bytes.byteOffset + file.bytes.byteLength))
          : await FBX.parse(file.bytes.buffer.slice(file.bytes.byteOffset, file.bytes.byteOffset + file.bytes.byteLength));
        const vg = vgCoverage(re);
        out.roundtrip[f] = { ok: true, joints: re.joints.length, meshes: re.meshes.length,
          verts: re.meshes.reduce((s, m) => s + m.pos.length / 3, 0),
          vgBones: vg.bonesWithVerts + '/' + vg.bonesTotal, vgEmpty: vg.emptyBones.slice(0, 5),
          textures: re.meshes.filter(m => m.image && m.image.bytes).length,
          leafMm: leafLengths(re) };
      } catch (e) { out.roundtrip[f] = { ok: false, missing: ['đọc lại ' + f.toUpperCase() + ' lỗi: ' + e.message] }; } }
    // so sánh trước/sau xuất (khác biệt GLB vs FBX ghi rõ bằng số)
    const beforeLeaf = leafLengths(sc), beforeVg = vgCoverage(sc);
    out.before = { joints: sc.joints.length, vgBones: beforeVg.bonesWithVerts + '/' + beforeVg.bonesTotal, leafMm: beforeLeaf };
    return out;
  }

  /* ================= ONE-CLICK PIPELINE =================
     autoRig(sc, opts): phân tích → đo → dựng → gắn da → prune → limits →
     validate → repair (fix an toàn) → validate lại → xuất (nếu chọn).
     Trả log từng bước với số đo thật. Không đẩy GitHub, không giao file.
     opts: {profile, preset, rigPreset, skinMethod, forceLow, autoRepair,
     exportFormats, name}. */
  function autoRig(sc, opts = {}) {
    const t0 = now();
    const steps = [];
    const step = (id, label, data) => steps.push({ id, label, ms: Math.round(now() - t0), ...(data || {}) });
    if (!sc) return { ok: false, missing: ['chưa có nhân vật để auto-rig'], steps };
    pushUndo(sc, 'Trước AccuRIG auto-rig (' + (sc.name || 'model') + ')');
    const analysis = analyzeCharacter(sc, { name: sc.name });
    step('analyze', 'Phân tích nhân vật (Part 03)', { analysis: analysis.ok ? {
      verts: analysis.verts, tris: analysis.tris, heightM: analysis.heightM,
      joints: analysis.joints, rigged: analysis.rigged, flags: analysis.flags } : null,
      missing: analysis.missing });
    if (!analysis.ok) return { ok: false, missing: analysis.missing, steps };
    if (analysis.rigged) return { ok: false, missing: ['file đã có rig (' + analysis.joints + ' xương) — AccuRIG chỉ rig file chưa rig; dùng validate/repair cho file này'], steps, analysis };
    const built = buildRig(sc, opts);
    step('build', 'Dựng xương ' + (built.profile ? built.profile.label : ''), {
      ok: built.ok, joints: built.joints, blocked: !!built.blocked,
      lowJoints: built.lowJoints, crease: built.crease, missing: built.missing });
    if (!built.ok) return { ok: false, missing: built.missing, blocked: built.blocked,
      lowJoints: built.lowJoints, steps, analysis };
    const rig = built.sc;
    rig._accurigBaseline = snapshotScene(rig);
    const skin = autoSkin(rig, { method: opts.skinMethod || 'heat' });
    step('skin', 'Gắn da (' + (skin.method || '?') + ') + tay áo theo Arm + prune', {
      ok: skin.ok, stats: skin.bind && skin.bind.stats ? skin.bind.stats : (skin.bind && skin.bind.bind ? skin.bind.bind : null),
      sleeve: skin.sleeve, pruned: skin.pruned, missing: skin.missing });
    if (!skin.ok) return { ok: false, missing: skin.missing, steps, analysis, sc: rig };
    const lim = applyDefaultLimits(rig);
    step('limits', 'Áp giới hạn xoay (ROM người thật)', { applied: lim.applied + '/' + lim.total });
    let val = validateRig(rig);
    step('validate', 'Kiểm rig (9 nhóm, Part 04.4)', { summary: val.summary, validated: val.validated });
    let repaired = null;
    if (!val.validated && opts.autoRepair !== false) {
      const fixable = [];
      if (val.checks.some(c => c.id === 'symmetry' && c.status === 'FAIL')) fixable.push('symmetry');
      if (val.checks.some(c => c.id === 'leaf' && c.status === 'FAIL')) fixable.push('leaf');
      if (val.checks.some(c => c.group === 'weight' && c.status === 'FAIL')) fixable.push('weights');
      if (val.checks.some(c => c.group === 'limits' && c.status !== 'PASS')) fixable.push('limits');
      if (val.checks.some(c => c.id === 'hand-torso' && c.status === 'FAIL')) fixable.push('sleeve');
      if (fixable.length) { repaired = repairRig(rig, fixable);
        step('repair', 'Sửa rig (' + fixable.join(', ') + ')', { fixes: repaired.fixes });
        val = validateRig(rig);
        step('revalidate', 'Kiểm lại sau sửa', { summary: val.summary, validated: val.validated }); }
    }
    const res = { ok: true, sc: rig, steps, analysis, built, skin, limits: lim,
      validate: val, repaired, ms: Math.round(now() - t0) };
    state.lastResult = res;
    return res;
  }
  async function autoRigAsync(sc, opts = {}) {
    const prog = (p, label) => { try { if (typeof opts.onProgress === 'function') opts.onProgress(p, label); } catch (e) { /* UI lỗi không chặn rig */ } };
    const cancelled = () => !!(opts.cancelToken && opts.cancelToken.cancelled);
    prog(2, 'Phân tích nhân vật…'); await tick();
    if (cancelled()) { undo(); return { ok: false, cancelled: true, missing: ['Đã huỷ trước khi dựng — đã hoàn tác'] }; }
    const res = autoRig(sc, opts);
    prog(res.ok ? 100 : 50, res.ok ? 'Xong — ' + (res.validate ? res.validate.summary : '') : 'Dừng: ' + (res.missing || []).join('; '));
    return res;
  }

  /* ================= TỰ KIỂM (Node + trình duyệt) =================
     Chạy được cả trên Node (vm load 01/02/09/56/72 + 96): không cần DOM,
     không cần POSE/RIGCHECK (check cần chúng → SKIP, không bịa PASS).
     Kiểm: số khớp 41/64 đúng, Root + Chest, quadruped 31, creature extras,
     custom bone, limits, nearest-bone + prune + normalize, hand form FIST
     (đo tip–palm thật bằng worldRest), move/mirror/symmetry, undo, validate. */
  /* ================= PART 22.6 — SKELETON GENERATION CHO MOTION CAPTURE =================
     Dùng lại pipeline mocap đã chứng minh trong dự án (không xây từ 0):
     - video_mocap.bvh/.fbx (tripo-mocap-work/video/): 240 frame, skeleton CMU 31 khớp,
       retarget v2 delta-from-rest + limb-length-aware (công thức tham khảo cũ sai
       77–161° ở xương con đã bị bỏ); median segment lengths khớp report.json.
     - shaolin72-realmocap/phase3-final/: 72 clip retarget v2, FBX 62 xương.
     CẢNH BÁO 2D→3D (theo spec 22.4): 2D keypoints một mình KHÔNG cho độ sâu 3D
     chính xác — skeleton ở đây là skeleton ĐÍCH để retarget motion đã tái tạo 3D
     (CMU/video pipeline), không phải suy độ sâu từ 2D. Ngón tay trong mocap
     video là procedural-overlay (MediaPipe Hands mất tay đa số frame toàn thân
     — đã đo), ghi rõ, không ghi là mocap ngón thật. */

  /* CMU 31 — skeleton mocap chuẩn của video_mocap.bvh (ROOT Hips + 30 JOINT).
     Khác Mixamo: LHipJoint/RHipJoint + LowerBack + Neck1 là khớp trung gian
     độ dài 0; LeftUpLeg/LeftArm có offset 0 — độ dài đùi/cánh tay nằm ở
     offset của khớp CON (LeftLeg/LeftForeArm). Không có Chest (CMU dùng Spine1),
     ngón chỉ có Index1 + Thumb mỗi tay. */
  const CMU31 = [
    ['Hips', null], ['LHipJoint', 'Hips'], ['LeftUpLeg', 'LHipJoint'], ['LeftLeg', 'LeftUpLeg'],
    ['LeftFoot', 'LeftLeg'], ['LeftToeBase', 'LeftFoot'],
    ['RHipJoint', 'Hips'], ['RightUpLeg', 'RHipJoint'], ['RightLeg', 'RightUpLeg'],
    ['RightFoot', 'RightLeg'], ['RightToeBase', 'RightFoot'],
    ['LowerBack', 'Hips'], ['Spine', 'LowerBack'], ['Spine1', 'Spine'], ['Neck', 'Spine1'],
    ['Neck1', 'Neck'], ['Head', 'Neck1'],
    ['LeftShoulder', 'Spine1'], ['LeftArm', 'LeftShoulder'], ['LeftForeArm', 'LeftArm'],
    ['LeftHand', 'LeftForeArm'], ['LeftFingerBase', 'LeftHand'], ['LeftHandIndex1', 'LeftFingerBase'],
    ['LThumb', 'LeftFingerBase'],
    ['RightShoulder', 'Spine1'], ['RightArm', 'RightShoulder'], ['RightForeArm', 'RightArm'],
    ['RightHand', 'RightForeArm'], ['RightFingerBase', 'RightHand'], ['RightHandIndex1', 'RightFingerBase'],
    ['RThumb', 'RightFingerBase'],
  ];
  /* CMU → canon (cho retarget 22.9): khớp trung gian 0 mm gộp vào khớp canon
     gần nhất; LHipJoint và LeftUpLeg đều → LeftUpLeg (xoay hông CMU tách
     2 khớp; retarget v2 đã xử lý việc gộp — xem tripo-mocap-work). */
  const CMU_MAP = { Hips: 'Hips', LHipJoint: 'LeftUpLeg', LeftUpLeg: 'LeftUpLeg', LeftLeg: 'LeftLeg',
    LeftFoot: 'LeftFoot', LeftToeBase: 'LeftToeBase',
    RHipJoint: 'RightUpLeg', RightUpLeg: 'RightUpLeg', RightLeg: 'RightLeg', RightFoot: 'RightFoot',
    RightToeBase: 'RightToeBase', LowerBack: 'Spine', Spine: 'Spine', Spine1: 'Spine1',
    Neck: 'Neck', Neck1: 'Neck', Head: 'Head', LeftShoulder: 'LeftShoulder', LeftArm: 'LeftArm',
    LeftForeArm: 'LeftForeArm', LeftHand: 'LeftHand', LeftFingerBase: 'LeftHand',
    LeftHandIndex1: 'LeftHandIndex1', LThumb: 'LeftHandThumb1',
    RightShoulder: 'RightShoulder', RightArm: 'RightArm', RightForeArm: 'RightForeArm',
    RightHand: 'RightHand', RightFingerBase: 'RightHand', RightHandIndex1: 'RightHandIndex1',
    RThumb: 'RightHandThumb1' };

  /* Các loại rig 22.6. Minimal/Standard/Advanced/Full Body/Chibi/Custom.
     keep = tập canon giữ lại (buildFromKeep); cmu = dựng theo tên CMU thô. */
  const MOCAP_PROFILES = {
    minimal17: { id: 'minimal17', label: 'Minimal Humanoid Rig (17 xương)', joints: 17,
      keep: ['Hips', 'Spine', 'Spine1', 'Neck', 'Head',
        'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot',
        'RightArm', 'RightForeArm', 'RightHand', 'RightUpLeg', 'RightLeg', 'RightFoot'],
      note: 'Khung tối thiểu cho mocap nhanh: không xương đòn, không Chest, không ngón, không ngón chân.' },
    standard31: { id: 'standard31', label: 'Standard Humanoid Rig — CMU 31 (tương thích video_mocap.bvh)', joints: 31, cmu: true,
      note: 'Đúng 31 khớp CMU: LHipJoint/RHipJoint + LowerBack + Neck1 là khớp trung gian 0 mm; ngón chỉ Index1 + Thumb; không Chest (CMU dùng Spine1). Tên khớp giữ nguyên tên CMU (không tiền tố mixamorig:).' },
    advanced65: { id: 'advanced65', label: 'Advanced Humanoid Rig (65 xương)', joints: 65,
      note: 'Đầy đủ: 5 ngón × 4 đốt × 2 tay + ngón chân + HeadTop_End. = PROFILES.mixamo65.' },
    fullbody: { id: 'fullbody', label: 'Full Body Rig (65 xương + bản đồ CMU)', joints: 65, fullBody: true,
      note: 'Như Advanced + kèm CMU_MAP (31 khớp CMU → canon) để đội retarget (22.9) dùng; ngón + ngón chân đầy đủ.' },
    chibi: { id: 'chibi', label: 'Chibi Character Rig (41 xương, tỉ lệ chibi)', joints: 41,
      note: 'Dùng lại buildRig rigPreset chibi — preset chibi thắng khi heads ≤ 4 (đo theo mesh).' },
    custom: { id: 'custom', label: 'Custom Skeleton (danh sách khớp do người dùng định nghĩa)', joints: null,
      note: 'buildCustomSkeleton(defs): defs = [{name, parent, t:[x,y,z]}] — kiểm trùng tên, cha thiếu, cycle.' },
  };

  /* parse BVH (chỉ HIERARCHY + MOTION header — đủ để lấy skeleton mocap mẫu).
     Trả {root, joints:[{name,parent,offset,channels,children,isEnd}], endSites, frames, frameTime, fps}.
     Joints đếm ROOT + JOINT (End Site tách riêng — không tính vào số khớp). */
  function parseBVH(text) {
    if (typeof text !== 'string' || !/HIERARCHY/.test(text)) throw new Error('không phải file BVH (thiếu HIERARCHY)');
    const lines = text.split(/\r?\n/);
    const joints = []; const endSites = []; const stack = [];
    let frames = 0, frameTime = 0, inMotion = false;
    const cur = () => stack[stack.length - 1];
    for (const raw of lines) {
      const s = raw.trim();
      if (s === 'MOTION') { inMotion = true; continue; }
      if (inMotion) {
        let m = s.match(/^Frames:\s*(\d+)/); if (m) frames = +m[1];
        m = s.match(/^Frame Time:\s*([\d.]+)/); if (m) frameTime = +m[1];
        continue;
      }
      let m = s.match(/^(ROOT|JOINT)\s+(\S+)/);
      if (m) { const j = { name: m[2], parent: cur() ? cur().name : null, offset: null, channels: [], children: [], isEnd: false };
        if (cur()) cur().children.push(j.name); joints.push(j); stack.push(j); continue; }
      if (s === 'End Site') { const p = cur(); if (p) { const e = { name: p.name + '_End', parent: p.name, offset: null, isEnd: true }; endSites.push(e); stack.push(e); } continue; }
      m = s.match(/^OFFSET\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/);
      if (m && cur() && cur().offset == null) { cur().offset = [+m[1], +m[2], +m[3]]; continue; }
      m = s.match(/^CHANNELS\s+(\d+)\s+(.+)/);
      if (m && cur()) { cur().channels = m[2].trim().split(/\s+/); continue; }
      if (s === '}') stack.pop();
    }
    if (!joints.length) throw new Error('BVH không có khớp nào');
    return { root: joints[0].name, joints, endSites, frames, frameTime,
      fps: frameTime > 0 ? Math.round(1000 / (frameTime * 1000)) / 1 : 0 };
  }

  /* Bone Length Calculation (22.6) trên rig đã dựng: mỗi khớp có parentSegMm
     (cha → khớp) và childSegMm (khớp → con đầu tiên = độ dài xương thật của
     khớp đó). Khớp lá: childSegMm = độ dài End node (nếu có). Cờ zero khi < 0,5 mm. */
  function boneLengths(sc) {
    if (!sc || !sc.joints) throw new Error('chưa có rig để đo độ dài xương');
    const W = SK.worldRest(sc);
    const wpos = i => M.m4pos(W[i]);
    const byIdx = new Map(sc.nodes.map((n, i) => [i, n]));
    const rows = sc.joints.map(j => {
      const n = sc.nodes[j]; const p = n.parent != null ? wpos(n.parent) : null;
      const pw = p || [0, 0, 0]; const w = wpos(j);
      const kids = (n.children || []).filter(c => sc.joints.includes(c));
      const childSeg = kids.length ? M.dist(w, wpos(kids[0])) : null;
      const parentSeg = n.parent == null ? 0 : M.dist(pw, w);
      return { name: n.name, canon: n.canon || n.name, parent: n.parent != null ? sc.nodes[n.parent].name : null,
        parentSegMm: +(parentSeg * 1000).toFixed(1), childSegMm: childSeg == null ? null : +(childSeg * 1000).toFixed(1),
        isLeaf: kids.length === 0, zeroParent: parentSeg < 0.0005 && n.parent != null, zeroChild: childSeg != null && childSeg < 0.0005 };
    });
    const seg = (a, b) => { const ra = rows.find(r => r.canon === a), rb = rows.find(r => r.canon === b);
      return ra && rb ? +(M.dist(wpos(sc.joints.find(j => (sc.nodes[j].canon || sc.nodes[j].name) === a)),
        wpos(sc.joints.find(j => (sc.nodes[j].canon || sc.nodes[j].name) === b))) * 1000).toFixed(1) : null; };
    const sum = names => names.reduce((s, n) => s + (rows.find(r => r.canon === n)?.childSegMm || 0), 0);
    return { rows, summary: {
      spineMm: (seg('Hips', 'Spine') || 0) + (seg('Spine', 'Spine1') || 0) + (seg('Spine1', 'Chest') || seg('Spine1', 'Neck') || 0),
      armMm: { Left: sum(['LeftArm', 'LeftForeArm', 'LeftHand']), Right: sum(['RightArm', 'RightForeArm', 'RightHand']) },
      legMm: { Left: sum(['LeftUpLeg', 'LeftLeg', 'LeftFoot']), Right: sum(['RightUpLeg', 'RightLeg', 'RightFoot']) },
      zeroParentJoints: rows.filter(r => r.zeroParent).map(r => r.name),
      zeroChildJoints: rows.filter(r => r.zeroChild).map(r => r.name) },
      note: 'childSegMm = độ dài xương của khớp (khớp → con đầu tiên); parentSegMm = khoảng cách cha → khớp. Khớp trung gian CMU (LHipJoint…) có parentSeg/childSeg = 0 — đúng theo BVH gốc, không phải lỗi.' };
  }
  /* Bảng độ dài từ BVH đã parse: parentSeg = |offset của khớp| (cha → khớp),
     childSeg = |offset của con đầu tiên| (khớp → con). Quy ước CMU: độ dài
     đùi = offset của LeftLeg (0,371 m), không phải offset của LeftUpLeg (0). */
  function boneLengthsFromBVH(bvh) {
    const byName = new Map(bvh.joints.map(j => [j.name, j]));
    const len = o => o ? Math.hypot(o[0], o[1], o[2]) : 0;
    const rows = bvh.joints.map(j => {
      const kids = (j.children || []).map(c => byName.get(c)).filter(Boolean);
      const childSeg = kids.length ? len(kids[0].offset) : null;
      return { name: j.name, parent: j.parent, parentSegMm: +(len(j.offset) * 1000).toFixed(1),
        childSegMm: childSeg == null ? null : +(childSeg * 1000).toFixed(1),
        isLeaf: kids.length === 0, zeroParent: len(j.offset) < 0.0005 && j.parent != null,
        zeroChild: childSeg != null && childSeg < 0.0005 };
    });
    return { rows, frames: bvh.frames, fps: bvh.fps,
      summary: { zeroParentJoints: rows.filter(r => r.zeroParent).map(r => r.name),
        zeroChildJoints: rows.filter(r => r.zeroChild).map(r => r.name) } };
  }

  /* Bảng phủ 22.6: mỗi bộ phận spec → khớp nào trong profile + nguồn vị trí.
     Trả rows [{part, joints, status:'có'|'không có trong preset này', source}]. */
  function mocapCoverage(profileId) {
    const P = MOCAP_PROFILES[profileId];
    if (!P) throw new Error('không có mocap profile ' + profileId);
    if (P.id === 'custom') return { profile: P.id, label: P.label,
      rows: ['Root Bone', 'Pelvis', 'Spine', 'Chest', 'Neck', 'Head', 'Shoulders', 'Arms',
        'Forearms', 'Hands', 'Fingers', 'Thighs', 'Legs', 'Feet', 'Toes'].map(part =>
        ({ part, joints: 'theo defs', status: 'theo defs người dùng', source: 'buildCustomSkeleton(defs)' })) };
    const has = s => { if (P.cmu) return CMU31.some(([n]) => s.test(n));
      const keep = P.id === 'advanced65' || P.id === 'fullbody' ? keepSetFor('mixamo65')
        : P.id === 'chibi' ? keepSetFor('mixamo41') : new Set(P.keep || []);
      return [...keep].some(n => s.test(n)); };
    const row = (part, re, joints, source) => ({ part, joints: has(re) ? joints : '—',
      status: has(re) ? 'có' : 'không có trong preset này', source: has(re) ? source : '—' });
    return { profile: P.id, label: P.label, rows: [
      row('Root Bone', /^(Hips)$/, 'Hips', 'gốc scene (Root node không tính vào joints)'),
      row('Pelvis', /^(Hips|LHipJoint|RHipJoint)$/, 'Hips (+LHipJoint/RHipJoint ở CMU)', 'đo từ mesh: vị trí hông'),
      row('Spine', /^(Spine|LowerBack)$/, 'Spine (+LowerBack ở CMU)', 'đo từ mesh: cột sống'),
      row('Chest', /^(Spine2|Chest)$/, 'Chest (Spine2)', P.cmu ? '—' : 'đo từ mesh: ngực'),
      row('Neck', /^Neck$/, 'Neck (+Neck1 ở CMU)', 'đo từ mesh: cổ'),
      row('Head', /^Head$/, 'Head (+HeadTop_End ở Advanced)', 'đo từ mesh: đầu'),
      row('Shoulders', /Shoulder$/, 'Left/RightShoulder', 'đo từ mesh: vai'),
      row('Arms', /Arm$/, 'Left/RightArm', 'đo từ mesh: cánh tay'),
      row('Forearms', /ForeArm$/, 'Left/RightForeArm', 'nếp gập khuỷu đo được → dời; không thì snap'),
      row('Hands', /Hand$/, 'Left/RightHand', 'đo từ mesh: cổ tay'),
      row('Fingers', /Hand(Thumb|Index|Middle|Ring|Pinky)/, P.cmu ? 'Index1 + Thumb (CMU)' : '5 ngón × 4 đốt', P.cmu ? 'CMU chỉ có Index1 + Thumb — ngón mocap thật không có, procedural-overlay' : 'chuẩn tay thật: MCP 90°/PIP 100°/DIP 80°, DIP=0,67×PIP'),
      row('Thighs', /UpLeg$/, 'Left/RightUpLeg', 'đo từ mesh: hông'),
      row('Legs', /Leg$/, 'Left/RightLeg', 'nếp gập gối đo được → dời; không thì snap'),
      row('Feet', /Foot$/, 'Left/RightFoot', 'đo từ mesh: cổ chân'),
      row('Toes', /ToeBase|Toe_End/, 'Left/RightToeBase (+Toe_End)', 'đo từ mesh: bàn chân'),
    ] };
  }

  /* Joint Orientation (22.6) cho rig mocap: hướng xương lúc nghỉ so với kỳ
     vọng (cột sống ↑, tay ra ngoài, chân ↓). A-pose tay chếch 42° là bình
     thường — chỉ FAIL khi chỉ ngược hướng (dot < 0), WARN khi lệch > 60°. */
  function mocapOrientationReport(sc) {
    if (!sc || !sc.joints) throw new Error('chưa có rig để kiểm hướng xương');
    const W = SK.worldRest(sc);
    const byCanon = new Map(sc.joints.map(j => [sc.nodes[j].canon || sc.nodes[j].name, j]));
    const wpos = c => { const j = byCanon.get(c); return j != null ? M.m4pos(W[j]) : null; };
    const dirOf = (a, b) => { const pa = wpos(a), pb = wpos(b); return pa && pb ? M.norm(M.sub(pb, pa)) : null; };
    const EXPECT = { spine: [0, 1, 0], neck: [0, 1, 0], armL: [1, 0, 0], armR: [-1, 0, 0], legL: [0, -1, 0], legR: [0, -1, 0] };
    const rows = [];
    const push = (bone, d, exp, label) => { if (!d) { rows.push({ bone, status: 'SKIP', angleDeg: null, detail: 'thiếu khớp' }); return; }
      const dot = Math.max(-1, Math.min(1, M.dot(d, exp)));
      const ang = +(Math.acos(dot) * 180 / Math.PI).toFixed(1);
      rows.push({ bone, status: dot < 0 ? 'FAIL' : ang > 60 ? 'WARN' : 'PASS', angleDeg: ang,
        detail: label + ' — lệch ' + ang + '° so với hướng kỳ vọng' }); };
    push('Spine', dirOf('Hips', 'Spine') || dirOf('Spine', 'Spine1'), EXPECT.spine, 'cột sống');
    push('Neck', dirOf('Chest', 'Neck') || dirOf('Spine1', 'Neck'), EXPECT.neck, 'cổ');
    for (const [s, sg] of [['Left', 1], ['Right', -1]]) {
      push(s + 'Arm', dirOf(s + 'Arm', s + 'ForeArm'), sg > 0 ? EXPECT.armL : EXPECT.armR, 'cánh tay ' + s);
      push(s + 'ForeArm', dirOf(s + 'ForeArm', s + 'Hand'), sg > 0 ? EXPECT.armL : EXPECT.armR, 'cẳng tay ' + s);
      push(s + 'UpLeg', dirOf(s + 'UpLeg', s + 'Leg'), EXPECT.legL, 'đùi ' + s);
      push(s + 'Leg', dirOf(s + 'Leg', s + 'Foot'), EXPECT.legL, 'cẳng chân ' + s);
    }
    return { rows, fail: rows.filter(r => r.status === 'FAIL').length,
      warn: rows.filter(r => r.status === 'WARN').length };
  }

  /* Custom Skeleton (22.6): dựng skeleton từ danh sách do người dùng định nghĩa.
     defs = [{name, parent|null, t:[x,y,z]}]. Kiểm: tên duy nhất, cha phải có
     (trừ đúng 1 gốc parent=null), không cycle, tọa độ hữu hạn. Tên giữ nguyên
     (preset mixamo_plain, không tiền tố, không Root node phụ). */
  function buildCustomSkeleton(sc, defs, opts = {}) {
    if (!sc || !sc.meshes || !sc.meshes.length) return { ok: false, missing: ['chưa có mesh để rig'] };
    if ((sc.joints || []).length) return { ok: false, missing: ['scene đã có xương — dùng validate/repair thay vì build mới'] };
    if (!Array.isArray(defs) || !defs.length) return { ok: false, missing: ['defs trống: cần [{name, parent, t}]'] };
    const names = new Set();
    for (const d of defs) {
      if (!d || typeof d.name !== 'string' || !d.name) return { ok: false, missing: ['defs có khớp thiếu tên'] };
      if (names.has(d.name)) return { ok: false, missing: ['trùng tên khớp: ' + d.name] };
      names.add(d.name);
      if (!Array.isArray(d.t) || d.t.length !== 3 || d.t.some(v => !Number.isFinite(v)))
        return { ok: false, missing: ['tọa độ khớp ' + d.name + ' không hợp lệ (cần [x,y,z] hữu hạn)'] };
    }
    const roots = defs.filter(d => d.parent == null);
    if (roots.length !== 1) return { ok: false, missing: ['custom skeleton cần đúng 1 gốc (parent=null), hiện có ' + roots.length] };
    for (const d of defs) if (d.parent != null && !names.has(d.parent))
      return { ok: false, missing: ['khớp ' + d.name + ' trỏ cha không có: ' + d.parent] };
    // cycle: leo cha quá số khớp → cycle
    for (const d of defs) { let p = d.parent, n = 0;
      while (p != null) { if (++n > defs.length) return { ok: false, missing: ['cycle ở khớp ' + d.name] };
        p = (defs.find(x => x.name === p) || {}).parent; } }
    const joints = defs.map(d => [d.name, d.parent, d.t.slice()]);
    const built = buildSceneFromJoints(joints, meshWorldCopy(sc),
      { preset: 'mixamo_plain', rigPreset: 'custom', root: false, chestName: false,
        name: (sc.name || 'mesh') + '_custom' });
    built._accurig = { profile: 'custom', preset: 'mixamo_plain', rigPreset: 'custom', at: Date.now() };
    return { ok: true, sc: built, joints: built.joints.length, profile: MOCAP_PROFILES.custom,
      preset: 'mixamo_plain', rigPreset: 'custom', defs: defs.length };
  }

  /* buildMocapRig(sc, opts): dựng skeleton mocap theo profile 22.6.
     opts: {mocapProfile:'minimal17'|'standard31'|'advanced65'|'fullbody'|'chibi'|'custom',
     preset:'mixamo', rigPreset, forceLow, skin:false, defs (cho custom)}.
     skin:true → gắn da luôn (autoSkin heat) rồi mới trả. */
  function buildMocapRig(sc, opts = {}) {
    const id = opts.mocapProfile || 'standard31';
    const P = MOCAP_PROFILES[id];
    if (!P) return { ok: false, missing: ['không có mocap profile ' + id] };
    if (!sc || !sc.meshes || !sc.meshes.length) return { ok: false, missing: ['chưa có mesh để rig'] };
    if ((sc.joints || []).length) return { ok: false, missing: ['scene đã có xương — dùng validate/repair thay vì build mới'] };
    if (id === 'custom') { const r = buildCustomSkeleton(sc, opts.defs || [], opts);
      if (!r.ok) return r; return finishMocap(r, opts); }
    if (id === 'chibi') { const r = buildRig(sc, { profile: opts.profile || 'mixamo41', preset: opts.preset || 'mixamo', rigPreset: 'chibi', forceLow: opts.forceLow, root: opts.root });
      if (!r.ok) return r; return finishMocap(r, opts); }
    if (P.cmu) { const r = buildMocapStandard31(sc, opts); if (!r.ok) return r; return finishMocap(r, opts); }
    const keep = id === 'minimal17' ? new Set(P.keep) : keepSetFor('mixamo65');
    const r = buildFromKeep(sc, keep, { ...opts, profile: P, planProfile: id === 'minimal17' ? 'basic' : 'standard',
      preset: opts.preset || 'mixamo', rigPreset: opts.rigPreset || 'humanoid' });
    if (!r.ok) return r;
    return finishMocap(r, opts);
  }
  function finishMocap(r, opts) {
    if (opts.skin) { const s = autoSkin(r.sc, { method: opts.skinMethod || 'heat' });
      if (!s.ok) return { ...r, skin: s }; r.skin = s; }
    // chibi dựng qua buildRig nên r.profile.id là 'mixamo41' — bảng phủ phải
    // tra theo mocapProfile đã yêu cầu, không theo id profile Mixamo.
    r.mocapProfile = opts.mocapProfile || r.profile.id;
    r.coverage = mocapCoverage(r.mocapProfile);
    r.boneLengths = boneLengths(r.sc);
    r.orientation = mocapOrientationReport(r.sc);
    if (r.profile.id === 'fullbody') r.cmuMap = CMU_MAP;
    return r;
  }

  /* Standard 31 (CMU): vị trí khớp đo từ mesh qua SKELAI.planJoints (cùng
     cổng chốt như buildRig), khớp trung gian CMU đặt theo đúng quy ước BVH:
     LHipJoint/RHipJoint = vị trí hông (UpLeg), LowerBack = Hips,
     Neck1 = nội suy Neck→Head 0,6, FingerBase = cổ tay + 0,05·H/1,488 dọc
     trục tay, Index1 = FingerBase + cùng trục, Thumb = FingerBase + chéo
     trước-ngoài (tay mitten: vị trí ước tính, ghi rõ). LeftArm/RightArm
     GIỮ vị trí đo thật (đoạn xương đòn → cánh tay ngắn, không ép về 0 như
     BVH CMU) — retarget delta-from-rest không cần khớp 0. Tên khớp giữ
     nguyên tên CMU, gốc là Hips (không Root node phụ). */
  function buildMocapStandard31(sc, opts = {}) {
    if (!hasSKELAI()) return { ok: false, missing: ['thiếu module SKELAI (56_skelai.js)'] };
    const plan = SKELAI.planJoints(sc, { profile: 'standard', preset: 'mixamo_plain' });
    if (!plan.ok) return { ok: false, missing: plan.missing || ['không lập được kế hoạch khớp'], anatomy: plan.anatomy };
    const pos = plan.positions;
    const H = plan.H || 1;
    const at = n => { const p = pos.get(n); if (!p) throw new Error('plan thiếu vị trí khớp ' + n); return p.slice(); };
    const gate = new Set(['LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot',
      'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand']);
    const forceLow = new Set(opts.forceLow || []);
    const blocked = (plan.lowJoints || []).filter(n => !forceLow.has(n) && gate.has(n));
    if (blocked.length) return { ok: false, blocked: true, lowJoints: blocked,
      missing: ['Chốt xương bị chặn: ' + blocked.length + ' khớp tay/chân tin cậy <50% — xác nhận (forceLow) rồi dựng lại'],
      anatomy: plan.anatomy, jointConf: plan.jointConf };
    const P = {};
    for (const n of ['Hips', 'Spine', 'Spine1', 'Neck', 'Head', 'LeftShoulder', 'RightShoulder',
      'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand',
      'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot']) P[n] = at(n);
    P.LeftToeBase = pos.get('LeftToeBase') ? at('LeftToeBase') : M.add(P.LeftFoot, [0, -0.02 * H, 0.12 * H]);
    P.RightToeBase = pos.get('RightToeBase') ? at('RightToeBase') : M.add(P.RightFoot, [0, -0.02 * H, 0.12 * H]);
    P.LHipJoint = P.LeftUpLeg.slice(); P.RHipJoint = P.RightUpLeg.slice();
    P.LowerBack = P.Hips.slice();
    P.Neck1 = M.lerp3(P.Neck, P.Head, 0.6);
    const fingerScale = 0.05 * H / 1.488; // 0,05 m ở người CMU 1,488 m → tỉ lệ theo H
    for (const s of ['Left', 'Right']) {
      const sg = s === 'Left' ? 1 : -1;
      const handDir = M.norm(M.sub(P[s + 'Hand'], P[s + 'ForeArm']));
      const fb = M.add(P[s + 'Hand'], M.scl(handDir, fingerScale));
      P[s + 'FingerBase'] = fb;
      P[s + 'HandIndex1'] = M.add(fb, M.scl(handDir, fingerScale));
      const thumbDir = M.norm(M.add(handDir, [sg * 0.8, 0, 0.6]));
      P[s === 'Left' ? 'LThumb' : 'RThumb'] = M.add(fb, M.scl(thumbDir, 0.037 * H / 1.488));
    }
    const joints = CMU31.map(([n, par]) => [n, par, P[n].slice()]);
    const built = buildSceneFromJoints(joints, meshWorldCopy(sc),
      { preset: 'mixamo_plain', rigPreset: 'humanoid', root: false, chestName: false,
        name: (sc.name || 'mesh') + '_cmu31' });
    built._accurig = { profile: 'standard31', preset: 'mixamo_plain', rigPreset: 'humanoid', at: Date.now(),
      anatomy: plan.anatomy ? plan.anatomy.measures : null };
    return { ok: true, sc: built, joints: built.joints.length, profile: MOCAP_PROFILES.standard31,
      preset: 'mixamo_plain', rigPreset: 'humanoid', anatomy: plan.anatomy, jointConf: plan.jointConf,
      lowJoints: plan.lowJoints || [], blocked: false, planH: plan.H };
  }

  /* placeBonesForMocap(sc, opts): Automatic Bone Placement (22.6) — 1 bước:
     dựng skeleton mocap + bảng phủ + độ dài xương + hướng xương. Trả kèm
     coverage (bộ phận nào có/không trong preset) để UI hiển thị trung thực. */
  function placeBonesForMocap(sc, opts = {}) {
    const r = buildMocapRig(sc, opts);
    if (!r.ok) return r;
    r.step = 'place-bones';
    return r;
  }

  function selfCheck() {
    const checks = [];
    const t = (id, name, ok, value, detail) => checks.push({ id, name, st: ok ? 'PASS' : 'FAIL', value: String(value), detail: String(detail || '') });
    try {
      if (!hasM() || !hasSK() || !hasRIG()) { t('mods', 'module M/SK/RIG có mặt', false, 'thiếu', 'ACCURIG cần M + SK + RIG'); return finish(); }
      const need = (id, label, cond, value, detail) => t(id, label, cond, value, detail);
      // 1 · build 41/64 trên ma-nơ-canh (RIG.build rồi stripRig → mesh chưa rig)
      const stripRig = sc => ({ name: sc.name + '_norrig', source: 'test', nodes: [], joints: [], ibm: [],
        meshes: sc.meshes.map(m => ({ name: m.name, pos: Float32Array.from(m.pos), nrm: Float32Array.from(m.nrm),
          uv: m.uv ? Float32Array.from(m.uv) : null, jnt: new Uint16Array(m.pos.length / 3 * 4),
          wgt: new Float32Array(m.pos.length / 3 * 4), idx: Uint32Array.from(m.idx),
          color: m.color ? m.color.slice() : [0.78, 0.76, 0.82, 1], image: m.image || null })),
        anims: [], extra: {} });
      for (const [kind, label] of [['normal', 'người thường'], ['chibi25', 'chibi 2.5 đầu'], ['monk', 'hòa thượng áo dài']]) {
        const tag = kind;
        let base; try { base = RIG.build(RIG.defaults(kind), 'mixamo', true); }
        catch (e) { t('build-' + tag, 'dựng mesh mẫu ' + label, false, 'lỗi', e.message); continue; }
        const bare = stripRig(base);
        const r41 = buildRig(bare, { profile: 'mixamo41', forceLow: ['LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'] });
        need('n41-' + tag, 'profile 41 đúng 41 khớp (' + label + ')', !!(r41.ok && r41.joints === 41),
          r41.ok ? r41.joints + ' khớp' : (r41.missing || []).join('; '),
          r41.ok ? 'Thumb+Index 4 đốt × 2 tay, có HeadTop_End, không Middle/Ring/Pinky' : 'blocked: ' + (r41.lowJoints || []).join(', '));
        if (r41.ok) {
          const names = r41.sc.joints.map(j => r41.sc.nodes[j].name);
          need('chest-' + tag, 'hierarchy có Chest (Part 04.1) (' + label + ')', names.some(n => /Chest$/.test(n)) && !names.some(n => /Spine2$/.test(n)),
            names.some(n => /Chest$/.test(n)) ? 'mixamorig:Chest có mặt, Spine2 không còn' : 'thiếu Chest / còn Spine2', '');
          need('root-' + tag, 'có nút gốc Root (Part 04.1) (' + label + ')', r41.sc.nodes.some(n => n.name === 'Root' && n.parent == null),
            'Root là node gốc, không tính vào 41 khớp', '');
          const bare2 = stripRig(base);
          const r64 = buildRig(bare2, { profile: 'mixamo64', forceLow: (r41.lowJoints || []) });
          need('n64-' + tag, 'profile 64 đúng 64 khớp (' + label + ')', !!(r64.ok && r64.joints === 64),
            r64.ok ? r64.joints + ' khớp' : (r64.missing || []).join('; '),
            r64.ok ? '41 + 24 ngón Middle/Ring/Pinky − HeadTop_End' : '');
          if (r64.ok) {
            const sk = autoSkin(r64.sc, { method: 'nearest' });
            need('skin-' + tag, 'gắn da nearest-bone (' + label + ')', !!(sk.ok),
              sk.ok ? 'avgInf ' + sk.bind.stats.avgInf + ' · maxInf ' + sk.bind.stats.maxInf + ' · unweighted ' + sk.bind.stats.unweighted
                : (sk.missing || []).join('; '), '');
            const pr = pruneWeights(r64.sc, { thr: 0.02 });
            need('prune-' + tag, 'prune weight ≤4 ảnh hưởng (' + label + ')', pr.after.maxInf <= 4 && pr.after.sumErr <= 1e-3,
              'sau prune: avgInf ' + pr.after.avgInf + ' · maxInf ' + pr.after.maxInf + ' · ' + pr.dropped + ' weight nhỏ đã bỏ', '');
            const nm = normalizeWeights(r64.sc);
            need('norm-' + tag, 'chuẩn hoá tổng weight = 1 (' + label + ')', nm.sumErr <= 1e-3,
              'lệch tổng lớn nhất ' + nm.sumErr.toExponential(2), '');
            const lim = applyDefaultLimits(r64.sc);
            need('limits-' + tag, 'áp limits ROM người thật (' + label + ')', lim.applied >= 20,
              lim.applied + '/' + lim.total + ' khớp có limits', 'MCP 90°/PIP 100°/DIP 80°, khuỷu 0–145°, gối 0–140°.');
            const cl = checkLimits(r64.sc, null);
            need('cl-rest-' + tag, 'tư thế nghỉ trong giới hạn (' + label + ')', cl.total === 0,
              cl.total + ' vi phạm', '');
            const val = validateRig(r64.sc);
            need('val-' + tag, 'validator 9 nhóm chạy đủ (' + label + ')', val.ok && val.total >= 9,
              val.summary, val.validated ? 'VALIDATED' : 'chưa validated — xem FAIL: ' +
                val.checks.filter(c => c.status === 'FAIL').map(c => c.id).join(', '));
            // hand form FIST: đo thật tip–palm
            const W0 = SK.worldRest(r64.sc);
            const byCanon = new Map(r64.sc.joints.map(j => [r64.sc.nodes[j].canon, j]));
            const tipJ = byCanon.get('LeftHandMiddle4'), handJ = byCanon.get('LeftHand');
            if (tipJ != null && handJ != null) { const d0 = M.dist(M.m4pos(W0[tipJ]), M.m4pos(W0[handJ]));
              const hf = applyHandForm(r64.sc, 'Left', 'FIST');
              const W1 = SK.worldRest(r64.sc);
              const d1 = M.dist(M.m4pos(W1[tipJ]), M.m4pos(W1[handJ]));
              need('fist-' + tag, 'hình tay FIST khép thật (tip–palm giảm) (' + label + ')',
                !!(hf.ok && d1 < d0), 'tip–palm ' + mm(d0) + ' → ' + mm(d1) + ' mm',
                'DIP ≈ 0,67×PIP trong bảng góc; đo bằng worldRest sau khi xoay khớp.');
            }
            // move + mirror + undo (đo đúng cặp khớp đã kéo, không đo worst chung)
            const snap = snapshotScene(r64.sc);
            const armK = r64.sc.joints.indexOf(byCanon.get('LeftForeArm'));
            const pairErr = () => { const s = symmetryJointsMM(r64.sc);
              const p = s.pairs.find(x => x.pair.startsWith('LeftForeArm')); return p ? p.errMm : 0; };
            const before = pairErr();
            moveJoint(r64.sc, armK, [0.02, 0, 0], { withKids: true });
            const moved = pairErr();
            const mir = mirrorJoints(r64.sc, 'avg');
            need('mirror-' + tag, 'kéo khớp + gương đối xứng (' + label + ')',
              moved > before && mir.afterMm <= 0.5,
              'cặp LeftForeArm lệch ' + before + ' → ' + moved + ' mm sau khi kéo → worst ' + mir.afterMm + ' mm sau gương', '');
            restoreScene(r64.sc, snap);
            const back = pairErr();
            need('undo-' + tag, 'khôi phục snapshot khớp (' + label + ')', Math.abs(back - before) < 0.01,
              'lệch cặp LeftForeArm sau khôi phục ' + back + ' mm (trước kéo ' + before + ' mm)', '');
          }
        }
      }
      // 2 · quadruped 31 + creature extras (tham số thật, không đo mesh)
      try { const q = layoutQuadruped(1.2, 1.1);
        need('quad-layout', 'layout quadruped 31 khớp', q.joints.length === 31, q.joints.length + ' khớp',
          '7 thân/đầu + 4 chân × 5 + đuôi 4.');
        const qsc = buildSceneFromJoints(q.joints, [], { preset: 'mixamo', rigPreset: 'quadruped', root: true });
        const qv = validateRig(qsc);
        need('quad-valid', 'validator chạy trên quadruped (không crash)', qv.ok && qv.total >= 9, qv.summary,
          'weight FAIL là đúng (chưa gắn da — quadruped không có mesh mẫu); hierarchy/position phải PASS.');
      } catch (e) { t('quad', 'quadruped layout + validate', false, 'lỗi', e.message); }
      try { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const bare = stripRig(base);
        const cr = buildRig(bare, { profile: 'mixamo41', rigPreset: 'creature',
          forceLow: ['LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'] });
        need('creature', 'creature = 41 + đuôi 4 + sừng 2', !!(cr.ok && cr.joints === 47),
          cr.ok ? cr.joints + ' khớp' : (cr.missing || []).join('; '), 'Tail1–3 + Tail_End + Left/RightHorn.');
        if (cr.ok) { const wb = addWeaponBone(cr.sc, { side: 'Right' });
          need('weapon', 'xương vũ khí gắn bàn tay phải', wb.name === 'mixamorig:RightHandWeapon',
            wb.name, 'Gắn mesh vũ khí vào xương này.');
          const ch = addChain(cr.sc, { base: 'Hair', parentCanon: 'Head', n: 2, len: 0.1 });
          need('chain', 'chuỗi xương phụ (tóc) thêm được', ch.count === 3, ch.count + ' xương: ' + ch.names.join(', '), ''); }
      } catch (e) { t('creature', 'creature + weapon + chain', false, 'lỗi', e.message); }
      // 3 · analyzeCharacter trên ma-nơ-canh
      try { const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const an = analyzeCharacter(base, { name: 'mannequin' });
        need('analyze', 'Character Analyzer (Part 03)', !!(an.ok && an.verts > 0 && an.heightM),
          an.ok ? an.verts + ' đỉnh · cao ' + an.heightM + ' m · ' + an.joints + ' xương' : (an.missing || []).join('; '),
          'flags: ' + (an.flags || []).map(f => f.id).join(', '));
      } catch (e) { t('analyze', 'Character Analyzer', false, 'lỗi', e.message); }
      // 5 · Part 22.6 — Skeleton Generation cho mocap
      try {
        need('cmu31', 'CMU 31 khớp đúng hierarchy (video_mocap.bvh)',
          CMU31.length === 31 && CMU31.find(([n]) => n === 'LHipJoint')[1] === 'Hips'
            && CMU31.find(([n]) => n === 'LowerBack')[1] === 'Hips' && CMU31.find(([n]) => n === 'Neck1')[1] === 'Neck',
          CMU31.length + ' khớp', 'ROOT Hips + 30 JOINT; khớp trung gian 0 mm: LHipJoint/RHipJoint, LowerBack, Neck1.');
        need('cmumap', 'CMU_MAP phủ đủ 31 khớp CMU', Object.keys(CMU_MAP).length === 31 && CMU31.every(([n]) => CMU_MAP[n]),
          Object.keys(CMU_MAP).length + ' map', 'cho retarget 22.9.');
        const base = RIG.build(RIG.defaults('normal'), 'mixamo', true);
        const mk = () => stripRig(base);
        const FL = ['LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];
        for (const [id, want] of [['minimal17', 17], ['standard31', 31], ['advanced65', 65], ['fullbody', 65]]) {
          const r = buildMocapRig(mk(), { mocapProfile: id, forceLow: FL });
          need('mocap-' + id, 'mocap profile ' + id + ' đúng ' + want + ' khớp', !!(r.ok && r.joints === want),
            r.ok ? r.joints + ' khớp' : (r.missing || []).join('; '),
            r.ok ? 'coverage: ' + r.coverage.rows.filter(x => x.status === 'có').length + '/15 bộ phận 22.6 · boneLengths ' + r.boneLengths.rows.length + ' hàng · orientation FAIL ' + r.orientation.fail : '');
          if (r.ok && id === 'standard31') {
            const names = r.sc.joints.map(j => r.sc.nodes[j].name);
            need('mocap31-names', 'standard31 giữ tên CMU thô (không mixamorig:)',
              names.includes('LHipJoint') && names.includes('LowerBack') && names.includes('Neck1') && names.includes('LThumb') && !names.some(n => n.startsWith('mixamorig:')),
              names.slice(0, 5).join(', ') + '…', 'Gốc là Hips (không Root node phụ).');
            need('mocap31-root', 'standard31 gốc là Hips', r.sc.nodes[0].name === 'Hips' && r.sc.nodes[0].parent == null,
              'node[0]=' + r.sc.nodes[0].name, '');
            // 3 khớp 0 mm đúng quy ước CMU (LeftUpLeg/RightUpLeg con LHipJoint/
            // RHipJoint, LowerBack con Hips); LeftArm/RightArm giữ vị trí đo
            // thật nên KHÔNG 0 — khác BVH gốc (5 khớp 0), đã ghi rõ.
            need('mocap31-zero', 'khớp trung gian CMU 0 mm được cờ đúng',
              r.boneLengths.summary.zeroParentJoints.length === 3,
              'zero: ' + r.boneLengths.summary.zeroParentJoints.join(', '),
              'LeftUpLeg/RightUpLeg, LowerBack. LeftArm/RightArm đo thật (đoạn xương đòn→cánh tay).');
            need('mocap31-orient', 'hướng xương mocap 0 FAIL', r.orientation.fail === 0,
              'FAIL ' + r.orientation.fail + ' · WARN ' + r.orientation.warn, '');
          }
          if (r.ok && id === 'fullbody') {
            need('mocap-fb-map', 'fullbody kèm CMU_MAP cho retarget', !!r.cmuMap && Object.keys(r.cmuMap).length === 31,
              Object.keys(r.cmuMap || {}).length + ' map', '');
          }
          if (r.ok && id === 'minimal17') {
            const cov = r.coverage.rows;
            need('mocap-min-cov', 'minimal17 ghi rõ thiếu Fingers/Toes/Chest',
              cov.find(x => x.part === 'Fingers').status.startsWith('không') && cov.find(x => x.part === 'Toes').status.startsWith('không') && cov.find(x => x.part === 'Chest').status.startsWith('không'),
              cov.filter(x => x.status !== 'có').map(x => x.part).join(', '), 'Không giả vờ có ngón/ngón chân.');
          }
        }
        const rc = buildMocapRig(mk(), { mocapProfile: 'chibi', forceLow: FL });
        need('mocap-chibi', 'chibi mocap rig 41 khớp', !!(rc.ok && rc.joints === 41),
          rc.ok ? rc.joints + ' khớp' : (rc.missing || []).join('; '), '');
        const cd = [{ name: 'Root2', parent: null, t: [0, 1, 0] }, { name: 'SpineX', parent: 'Root2', t: [0, 1.2, 0] }, { name: 'HeadX', parent: 'SpineX', t: [0, 1.5, 0] }];
        const rcu = buildMocapRig(mk(), { mocapProfile: 'custom', defs: cd });
        need('mocap-custom', 'custom skeleton 3 khớp từ defs', !!(rcu.ok && rcu.joints === 3),
          rcu.ok ? rcu.joints + ' khớp' : (rcu.missing || []).join('; '), '');
        const bad = buildCustomSkeleton(mk(), [{ name: 'A', parent: null, t: [0, 0, 0] }, { name: 'A', parent: null, t: [0, 1, 0] }]);
        need('mocap-custom-bad', 'custom skeleton chặn trùng tên', !bad.ok, (bad.missing || []).join('; '), '');
        // Chest-parent regression (bug 2026-12-05): Neck + vai phải là con của Chest
        const r64b = buildRig(mk(), { profile: 'mixamo64', forceLow: FL });
        if (r64b.ok) {
          const byC = new Map(r64b.sc.joints.map(j => [r64b.sc.nodes[j].canon, j]));
          const chestK = byC.get('Chest');
          const kidsOk = ['Neck', 'LeftShoulder', 'RightShoulder'].every(c => r64b.sc.nodes[byC.get(c)].parent === chestK);
          need('chest-parent', 'Neck + vai là con của Chest (bug Spine2→Chest)', kidsOk,
            kidsOk ? 'Neck/LeftShoulder/RightShoulder ← Chest' : 'cha sai', 'Trước sửa: Chest thành xương lá, độ dài Chest lệch GLB 95 mm vs FBX 166 mm.');
          const bl = boneLengths(r64b.sc);
          const chestRow = bl.rows.find(r => r.canon === 'Chest');
          need('chest-len', 'độ dài xương Chest = Chest→Neck (có con)', chestRow && chestRow.childSegMm > 50 && chestRow.childSegMm < 300,
            chestRow ? chestRow.childSegMm + ' mm' : 'không có Chest', '');
        }
      } catch (e) { t('mocap226', 'Part 22.6 skeleton generation', false, 'lỗi', e.message); }
      // 6 · NOT_IMPLEMENTED ghi rõ (không giả vờ)
      need('notimpl', 'mục chưa có ghi rõ (Facial / Geodesic / DualQuat / USD)',
        !!NOT_IMPLEMENTED.facial && !!NOT_IMPLEMENTED.geodesicVoxel && !!NOT_IMPLEMENTED.dualQuaternion && !!NOT_IMPLEMENTED.usd,
        Object.keys(NOT_IMPLEMENTED).length + ' mục "chưa có" có lý do', 'Facial, Geodesic Voxel, Dual Quaternion, USD, Quadruped-detect.');
    } catch (e) {
      t('exception', 'selfCheck chạy trọn vẹn', false, e.message, (e.stack || '').split('\n').slice(1, 2).join(' '));
    }
    function finish() {
      const pass = checks.filter(c => c.st === 'PASS').length;
      return { pass, fail: checks.length - pass, total: checks.length, checks };
    }
    return finish();
  }
  function getLastResult() { return state.lastResult; }

  const api = { VERSION, PROFILES, PRESETS, NOT_IMPLEMENTED, LIMITS, HAND_FORMS,
    analyzeCharacter, measureCrease, measureJoints, buildRig, buildSceneFromJoints,
    layoutQuadruped, keepSetFor, meshWorldCopy, buildFromKeep,
    CMU31, CMU_MAP, MOCAP_PROFILES, parseBVH, boneLengths, boneLengthsFromBVH,
    mocapCoverage, mocapOrientationReport, buildCustomSkeleton, buildMocapRig,
    buildMocapStandard31, placeBonesForMocap,
    addBone, addChain, addWeaponBone,
    moveJoint, setJointWorldPos, snapJointToGrid, mirrorJoints, symmetryJointsMM,
    snapToTPose, jointWorld,
    snapshotScene, restoreScene, pushUndo, undo, undoDepth,
    nearestBoneWeights, normalizeWeights, smoothWeights, pruneWeights, sleeveToArm, autoSkin,
    applyDefaultLimits, setJointLimit, getJointLimit, checkLimits,
    applyHandForm, validateRig, repairRig, exportRig, leafLengths, vgCoverage,
    autoRig, autoRigAsync, selfCheck, getLastResult };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.ACCURIG = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ACCURIG;
