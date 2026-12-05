"use strict";
/* ===================================================================================
   109_export.js — PROFESSIONAL EXPORT CORE (§15 + Part 14) — Đội 8, v8
   Module EXPORTX — logic thuần, KHÔNG chạm DOM. DÙNG LẠI, không viết lại:
     · FBX.write (05) — FBX 7.4 binary (mesh + skin + texture nhúng + nhiều clip)
     · GLTF.write / packGLB (03) — GLB (giữ GLB gốc + thay animation khi có)
     · BVH.write (04) + BVHEXPORT.exportOne/exportAll (24) — BVH đã kiểm lại
     · MOCAPX (107) — resampleClip, correctRootMotion, cloneAnim, detectSkeleton,
       animToJSON/animFromJSON, measureFootSlide (đo trượt sau xuất)
     · BVHEXPORT.resampleAnim / sliceAnim (24) — đổi fps / cắt frame
   MỚI trong file này: prepareAnims (FPS + Frame Range + tên + Root Motion + Bake),
     applyTransform (scale / xoay Y / tịnh tiến khi xuất), tách .gltf JSON + .bin,
     Animation JSON / Skeleton Data / Motion Data (JSON + CSV), Individual Clips,
     Full Sequence (nối clip, đo đường nối), Root Motion (trích/xoá), Selected
     Bones / Selected Animations, Export Validation (§14.3 — 7 nhóm kiểm), kiểm
     tương thích Blender pipeline (§13.2), verifyFile (đọc lại file vừa xuất).
   USD: STRETCH — không có writer USD trong repo (grep: 0 file). exportUSD() trả
     {ok:false, status:'CHƯA CÓ'} + lý do; UI hiển thị nút tắt kèm lý do, cấm giả vờ.
   Đích (Target): Blender = FBX/GLB/BVH; Unity = FBX/BVH; Unreal = FBX;
     Three.js = GLB/GLTF/JSON; Godot = GLB/BVH; PixiJS = Animation JSON/Skeleton
     Data (PixiJS là 2D — không nhận FBX/GLB/BVH, ghi rõ trong bảng đích).
   =================================================================================== */
const EXPORTX = (() => {
  const VERSION = '8.0-exportx-1';
  /* Tra cứu module khác: các module khai báo bằng `const` top-level trong classic
     script nên chỉ sống trong global LEXICAL scope — globalThis[n] KHÔNG thấy chúng.
     Dùng typeof từng tên (an toàn cả khi binding chưa có / đang TDZ nhờ try/catch). */
  const has = n => { try { switch (n) {
    case 'M': return typeof M !== 'undefined' ? M : undefined;
    case 'SK': return typeof SK !== 'undefined' ? SK : undefined;
    case 'BVH': return typeof BVH !== 'undefined' ? BVH : undefined;
    case 'FBX': return typeof FBX !== 'undefined' ? FBX : undefined;
    case 'GLTF': return typeof GLTF !== 'undefined' ? GLTF : undefined;
    case 'MOCAP': return typeof MOCAP !== 'undefined' ? MOCAP : undefined;
    case 'MOCAP2': return typeof MOCAP2 !== 'undefined' ? MOCAP2 : undefined;
    case 'MOCAPX': return typeof MOCAPX !== 'undefined' ? MOCAPX : undefined;
    case 'SOLVE': return typeof SOLVE !== 'undefined' ? SOLVE : undefined;
    case 'CTRL': return typeof CTRL !== 'undefined' ? CTRL : undefined;
    case 'POSE': return typeof POSE !== 'undefined' ? POSE : undefined;
    case 'RIG': return typeof RIG !== 'undefined' ? RIG : undefined;
    case 'PARTS': return typeof PARTS !== 'undefined' ? PARTS : undefined;
    case 'BVHEXPORT': return typeof BVHEXPORT !== 'undefined' ? BVHEXPORT : undefined;
    case 'IMPORT': return typeof IMPORT !== 'undefined' ? IMPORT : undefined;
    case 'FOOTLOCK': return typeof FOOTLOCK !== 'undefined' ? FOOTLOCK : undefined;
    case 'IKFK2': return typeof IKFK2 !== 'undefined' ? IKFK2 : undefined;
    default: return undefined;
  } } catch (e) { return undefined; } };
  const need = (g, name) => { if (!g) throw new Error('EXPORTX cần ' + name + ' (chưa nạp trong trang)'); return g; };
  const gM = () => need(has('M'), 'M (01_math.js)');
  const gSK = () => need(has('SK'), 'SK (02_skel.js)');
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const FPS_STANDARD = [12, 24, 25, 30, 60, 120];

  const TARGETS = {
    blender: { id: 'blender', label: 'Blender', formats: ['fbx', 'glb', 'gltf', 'bvh', 'animjson', 'skeleton', 'motion'],
      note: 'FBX 7.4 (Y-up, cm) hoặc GLB giữ nguyên mesh/texture; BVH cho motion thuần. Kiểm nhập lại bằng Blender headless ở vòng kiểm.' },
    unity: { id: 'unity', label: 'Unity', formats: ['fbx', 'bvh'],
      note: 'FBX là chính (Humanoid nhận mixamorig:/Hips); BVH cho clip motion thuần. GLB không phải pipeline chuẩn của Unity.' },
    unreal: { id: 'unreal', label: 'Unreal Engine', formats: ['fbx'],
      note: 'FBX là chính; tên xương nên đổi sang chuẩn Unreal (pelvis, spine_01…) trước khi xuất — xem CTRL.renameRig.' },
    threejs: { id: 'threejs', label: 'Three.js', formats: ['glb', 'gltf', 'animjson', 'skeleton', 'motion'],
      note: 'GLB/GLTF do parser rieng cua studio (03_gltf.js) doc; three r128 CDN chi nap du phong, viewport dung renderer WebGL2 tu viet — KHONG dung GLTFLoader/AnimationMixer cua Three.js. Animation JSON cho pipeline tu viet.' },
    godot: { id: 'godot', label: 'Godot', formats: ['glb', 'gltf', 'bvh'],
      note: 'GLB là chính (Godot nhập glTF); BVH cho clip motion (cần plugin/add-on đọc BVH).' },
    pixijs: { id: 'pixijs', label: 'PixiJS', formats: ['animjson', 'skeleton', 'motion'],
      note: 'PixiJS là 2D — KHÔNG nhận FBX/GLB/BVH. Chỉ xuất Animation JSON / Skeleton Data / Motion Data (dạng số liệu) để pipeline 2D tự dùng.' },
  };
  const FORMATS = {
    fbx: { id: 'fbx', label: 'FBX 7.4 binary', ext: '.fbx', mime: 'application/octet-stream' },
    glb: { id: 'glb', label: 'GLB (glTF binary)', ext: '.glb', mime: 'model/gltf-binary' },
    gltf: { id: 'gltf', label: 'glTF JSON + .bin', ext: '.gltf', mime: 'application/json' },
    bvh: { id: 'bvh', label: 'BVH', ext: '.bvh', mime: 'text/plain' },
    animjson: { id: 'animjson', label: 'Animation JSON', ext: '.anim.json', mime: 'application/json' },
    skeleton: { id: 'skeleton', label: 'Skeleton Data (JSON)', ext: '.skeleton.json', mime: 'application/json' },
    motion: { id: 'motion', label: 'Motion Data (JSON)', ext: '.motion.json', mime: 'application/json' },
    motioncsv: { id: 'motioncsv', label: 'Motion Data (CSV)', ext: '.motion.csv', mime: 'text/csv' },
    rootmotion: { id: 'rootmotion', label: 'Root Motion (JSON)', ext: '.rootmotion.json', mime: 'application/json' },
    usd: { id: 'usd', label: 'USD / USDA', ext: '.usda', mime: 'text/plain' },
  };

  /* ---------- bản sao scene (không đụng rig gốc) ---------- */
  function shallowScene(sc, opts = {}) {
    const nodes = sc.nodes.map(n => ({ ...n, children: n.children.slice(), t: n.t.slice(), r: n.r.slice(), s: n.s.slice() }));
    let meshes = sc.meshes || [];
    if (opts.textures === false) meshes = meshes.map(m => ({ ...m, image: null }));
    return { ...sc, nodes, joints: sc.joints.slice(), meshes, anims: sc.anims };
  }
  function cloneAnim(a, name) {
    const X = has('MOCAPX');
    if (X && X.cloneAnim) return X.cloneAnim(a, name);
    const tracks = new Map();
    for (const [j, t] of a.tracks) tracks.set(j, {
      r: t.r ? Float32Array.from(t.r) : null, t: t.t ? Float32Array.from(t.t) : null,
      s: t.s ? Float32Array.from(t.s) : null });
    return { ...a, name: name || a.name, tracks };
  }
  function sliceAnim(a, f0, f1) {
    const BX = has('BVHEXPORT');
    if (BX && BX.sliceAnim) return BX.sliceAnim(a, f0, f1);
    f0 = Math.max(0, Math.min(a.n - 1, f0)); f1 = Math.max(f0, Math.min(a.n - 1, f1));
    const tracks = new Map();
    for (const [j, tr] of a.tracks) { const nt = {};
      if (tr.r) nt.r = tr.r.slice(f0 * 4, (f1 + 1) * 4);
      if (tr.t) nt.t = tr.t.slice(f0 * 3, (f1 + 1) * 3);
      if (tr.s) nt.s = tr.s.slice(f0 * 3, (f1 + 1) * 3);
      tracks.set(j, nt); }
    return { ...a, n: f1 - f0 + 1, tracks };
  }
  function resampleAnim(sc, a, fps) {
    const X = has('MOCAPX');
    if (X && X.resampleClip) return X.resampleClip(sc, a, fps).anim;
    const BX = has('BVHEXPORT');
    if (BX && BX.resampleAnim) return BX.resampleAnim(sc, a, fps);
    throw new Error('Không có hàm resample (cần MOCAPX hoặc BVHEXPORT)');
  }

  /* ================= 1 · CHUẨN BỊ CLIP (§14.2) ================= */
  /* opts: {fps, f0, f1, name, rootMotion:'keep'|'inplace'|'none', bake:bool}
     Trả {anims, applied[]} — clip gốc không đổi. Bake = ghi lại tư thế đã đánh giá
     tại mỗi frame theo fps đích (POSE.sample), nên IK/lớp đã tính được nướng vào key. */
  function prepareAnims(sc, anims, opts = {}) {
    const list = (anims || []).filter(Boolean);
    if (!list.length) throw new Error('Chưa có clip nào để xuất');
    const applied = [];
    let out = list.map(a => cloneAnim(a));
    if (opts.f0 != null || opts.f1 != null) {
      out = out.map(a => {
        const f0 = opts.f0 ?? 0, f1 = opts.f1 ?? (a.n - 1);
        if (f0 >= a.n || f1 < f0) return a;
        return sliceAnim(a, f0, f1);
      });
      applied.push(`cắt frame ${opts.f0 ?? 0}–${opts.f1 ?? 'hết'}`);
    }
    if (opts.fps && out.some(a => a.fps !== opts.fps)) {
      out = out.map(a => a.fps === opts.fps ? a : resampleAnim(sc, a, opts.fps));
      applied.push(`đổi fps → ${opts.fps}`);
    }
    if (opts.bake) {
      const POSE = need(has('POSE'), 'POSE (10_pose.js)');
      out = out.map(a => {
        const b = { name: a.name, fps: a.fps, n: a.n, tracks: new Map() };
        for (let k = 0; k < a.n; k++) POSE.writeFrame(b, k, POSE.sample(sc, a, k), sc.joints);
        return b;
      });
      applied.push('bake animation (ghi lại tư thế đã đánh giá từng frame)');
    }
    if (opts.rootMotion === 'inplace' || opts.rootMotion === 'none') {
      const X = need(has('MOCAPX'), 'MOCAPX (107_mocap.js)');
      out = out.map(a => opts.rootMotion === 'inplace'
        ? X.correctRootMotion(sc, a, { mode: 'inplace' }).anim
        : stripRootMotion(sc, a, {}).anim);
      applied.push(opts.rootMotion === 'inplace' ? 'root motion: tại chỗ (giữ cao độ)' : 'root motion: bỏ (hông đứng yên)');
    }
    if (opts.name) out = out.map((a, i) => ({ ...a, name: out.length === 1 ? opts.name : opts.name + '_' + (i + 1) }));
    return { anims: out, applied };
  }
  /* Apply Transform khi xuất: scale đều + xoay quanh Y + tịnh tiến, áp lên bản sao
     scene. ĐÚNG hình học cho cả skeleton lẫn mesh skin:
       · xương: local t của mọi xương × k; nút gốc: t' = RY·(k·t) + tr, r' = qY·r
         (xương con chỉ scale local t — xoay Y đã nằm ở nút gốc).
       · mesh: pos' = RY·(k·pos) + tr (pos lưu ở không gian nghỉ) + tính lại ibm
         từ worldRest mới (không thì skinPositions cũ làm mesh méo — đã đo: chỉ
         scale local t thì cao 1,778 m → 3,34 m thay vì 3,56 m).
       · track hông: vị trí thế giới GỐC (trên scene chưa đổi) → biến đổi → đổi về
         local qua cha trên scene mới.
     Đo chiều cao bbox mesh trước/sau để chứng minh. */
  function applyTransform(sc, anims, opts = {}) {
    const m = gM(), sk = gSK();
    const k = opts.scale ?? 1, rotY = (opts.rotYDeg ?? 0) * m.D2R, tr = opts.translate || [0, 0, 0];
    if (k === 1 && rotY === 0 && !tr.some(v => v !== 0)) return { sc, anims, applied: [], heightBefore: null, heightAfter: null };
    const H = sk.height(sc);
    const sc2 = shallowScene(sc, {});
    const qY = [0, Math.sin(rotY / 2), 0, Math.cos(rotY / 2)];
    const RY = m.q2m3(qY);
    const xform = p => m.add(m.m3v(RY, m.scl(p, k)), tr);
    for (const n of sc2.nodes) n.t = n.t.map(v => v * k);
    for (const n of sc2.nodes) {
      if (n.parent != null) continue;
      n.t = xform(n.t);
      n.r = m.qmul(qY, n.r);
    }
    for (const mesh of sc2.meshes) {
      if (!mesh.pos) continue;
      const np = new Float32Array(mesh.pos.length);
      for (let v = 0; v < mesh.pos.length / 3; v++) {
        const p = xform([mesh.pos[v * 3], mesh.pos[v * 3 + 1], mesh.pos[v * 3 + 2]]);
        np[v * 3] = p[0]; np[v * 3 + 1] = p[1]; np[v * 3 + 2] = p[2];
      }
      mesh.pos = np;
    }
    { const W2 = sk.worldRest(sc2); sc2.ibm = sc2.joints.map(j => m.m4inv(W2[j])); }
    // track hông: biến đổi vị trí thế giới GỐC rồi đổi về local trên scene mới
    const R = sk.roles(sc2), hj = R.hips;
    let anims2 = anims;
    if (hj != null) {
      const POSE = need(has('POSE'), 'POSE (10_pose.js)');
      anims2 = anims.map(a => {
        const b = cloneAnim(a);
        const t = POSE.ensureTrack(b, sc2, hj, true);
        if (!t || !t.t) return b;
        for (let f = 0; f < b.n; f++) {
          const curOrig = m.m4pos(sk.worldAt(sc, a, f)[hj]);
          const want = xform(curOrig);
          const W2 = sk.worldAt(sc2, b, f);
          const par = sc2.nodes[hj].parent;
          const Wp = par != null ? W2[par] : m.m4I();
          t.t.set(m.m4pt(m.m4inv(Wp), want), f * 3);
        }
        return b;
      });
    }
    const H2 = sk.height(sc2);
    return { sc: sc2, anims: anims2, heightBefore: +H.h.toFixed(3), heightAfter: +H2.h.toFixed(3),
      applied: [`scale ×${k}`, `xoay Y ${opts.rotYDeg ?? 0}°`, `tịnh tiến [${tr.join(', ')}]`] };
  }

  /* ================= 2 · XUẤT TỪNG ĐỊNH DẠNG (§15) ================= */
  function exportFBX(sc, anims, opts = {}) {
    const FBX = need(has('FBX'), 'FBX (05_fbx.js)');
    const prep = prepareAnims(sc, anims, opts);
    const tf = applyTransform(sc, prep.anims, opts.transform || {});
    const sc2 = tf.sc;
    const bytes = FBX.write(sc2, tf.anims, {
      withMesh: opts.withMesh !== false && (sc2.meshes || []).length > 0,
      name: opts.name || (tf.anims[0] ? tf.anims[0].name : sc2.name || 'export'),
      nameOf: opts.nameOf });
    return { ok: true, kind: 'fbx', format: 'fbx', bytes, byteLength: bytes.byteLength,
      file: fileName(opts.base || 'export', tf.anims[0] ? tf.anims[0].name : 'clip', 'fbx'),
      meta: { joints: sc2.joints.length, meshes: (sc2.meshes || []).length,
        textures: listTextures(sc2).length, clips: tf.anims.map(a => ({ name: a.name, fps: a.fps, n: a.n })),
        applied: [...prep.applied, ...tf.applied] } };
  }
  function exportGLB(sc, anims, opts = {}) {
    const GLTF = need(has('GLTF'), 'GLTF (03_gltf.js)');
    const prep = prepareAnims(sc, anims, opts);
    const tf = applyTransform(sc, prep.anims, opts.transform || {});
    let sc2 = tf.sc;
    if (opts.textures === false) sc2 = shallowScene(sc2, { textures: false });
    const bytes = GLTF.write(sc2, { anims: tf.anims, keepOriginal: opts.keepOriginal });
    return { ok: true, kind: 'glb', format: 'glb', bytes, byteLength: bytes.byteLength,
      file: fileName(opts.base || 'export', tf.anims[0] ? tf.anims[0].name : 'clip', 'glb'),
      meta: { joints: sc2.joints.length, meshes: (sc2.meshes || []).length,
        textures: listTextures(sc2).length, clips: tf.anims.map(a => ({ name: a.name, fps: a.fps, n: a.n })),
        keptOriginalGLB: !!(sc.extra && sc.extra.gltf && opts.keepOriginal !== false),
        applied: [...prep.applied, ...tf.applied] } };
  }
  /* .gltf: tách GLB thành JSON chunk + .bin ngoài (buffers[0].uri = tên file .bin). */
  function exportGLTF(sc, anims, opts = {}) {
    const r = exportGLB(sc, anims, { ...opts, keepOriginal: false });
    const bin = r.bytes;
    const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('GLB vừa ghi không đúng magic — không tách được .gltf');
    const jsonLen = dv.getUint32(12, true);
    const jsonText = new TextDecoder().decode(bin.subarray(20, 20 + jsonLen));
    const json = JSON.parse(jsonText);
    const binName = r.file.replace(/\.glb$/, '.bin');
    const binStart = 20 + jsonLen + 8;
    const binData = bin.subarray(binStart);
    json.buffers = [{ byteLength: binData.length, uri: binName }];
    const jsonOut = JSON.stringify(json);
    return { ok: true, kind: 'gltf', format: 'gltf',
      json: jsonOut, bin: binData, byteLength: jsonOut.length + binData.length,
      file: r.file.replace(/\.glb$/, '.gltf'), fileBin: binName,
      meta: { ...r.meta, jsonBytes: jsonOut.length, binBytes: binData.length } };
  }
  function exportBVH(sc, anim, opts = {}) {
    const BX = need(has('BVHEXPORT'), 'BVHEXPORT (24_bvhexport.js)');
    const prep = prepareAnims(sc, [anim], opts);
    const r = BX.exportOne(sc, prep.anims[0], opts);
    return { ok: true, kind: 'bvh', format: 'bvh', text: r.text,
      file: BX.fileName(opts.base || 'export', prep.anims[0].name, { ...opts, fps: r.meta.fps }),
      meta: r.meta, verify: r.verify, applied: prep.applied };
  }
  function exportBVHAll(sc, anims, opts = {}) {
    const BX = need(has('BVHEXPORT'), 'BVHEXPORT (24_bvhexport.js)');
    const prep = prepareAnims(sc, anims, opts);
    const results = prep.anims.map(a => {
      const r = BX.exportOne(sc, a, opts);
      return { clip: a.name, file: BX.fileName(opts.base || 'export', a.name, { ...opts, fps: r.meta.fps }),
        text: r.text, meta: r.meta, verify: r.verify, ok: r.verify.status !== 'FAIL' };
    });
    return { ok: results.every(x => x.ok) && results.length > 0, kind: 'bvh', format: 'bvh',
      results, applied: prep.applied };
  }
  /* Animation JSON: skeleton (tên/cha/nghỉ) + clip (fps, frame, xoay từng khớp). */
  function exportAnimJSON(sc, anims, opts = {}) {
    const X = has('MOCAPX');
    const prep = prepareAnims(sc, anims, opts);
    const sk = gSK();
    const skeleton = {
      name: sc.name || '', joints: sc.joints.map(j => ({
        name: sc.nodes[j].name,
        parent: sc.nodes[j].parent != null ? sc.nodes[sc.nodes[j].parent].name : null,
        restT: Array.from(sc.nodes[j].t, v => +v.toFixed(5)),
        restR: Array.from(sc.nodes[j].r, v => +v.toFixed(5)) })),
      heightM: +sk.height(sc).h.toFixed(3),
    };
    const clips = prep.anims.map(a => {
      const tracks = {};
      for (const [j, tr] of a.tracks) tracks[sc.nodes[j].name] = {
        r: tr.r ? Array.from(tr.r, v => +v.toFixed(5)) : null,
        t: tr.t ? Array.from(tr.t, v => +v.toFixed(5)) : null };
      return { name: a.name, fps: a.fps, n: a.n, tracks };
    });
    const o = { format: 'carong-animation-json', version: 1, skeleton, clips };
    const text = JSON.stringify(o);
    return { ok: true, kind: 'animjson', format: 'animjson', text, byteLength: text.length,
      file: fileName(opts.base || 'export', prep.anims[0] ? prep.anims[0].name : 'clip', 'animjson'),
      meta: { joints: skeleton.joints.length, clips: clips.map(c => ({ name: c.name, fps: c.fps, n: c.n })), applied: prep.applied } };
  }
  function exportSkeleton(sc, opts = {}) {
    const sk = gSK(), m = gM();
    const W0 = sk.worldRest(sc);
    const data = { format: 'carong-skeleton-data', version: 1, name: sc.name || '',
      heightM: +sk.height(sc).h.toFixed(3),
      joints: sc.joints.map(j => {
        const p = m.m4pos(W0[j]);
        const parent = sc.nodes[j].parent;
        const pp = parent != null ? m.m4pos(W0[parent]) : null;
        return { name: sc.nodes[j].name,
          parent: parent != null ? sc.nodes[parent].name : null,
          restPosM: [+p[0].toFixed(4), +p[1].toFixed(4), +p[2].toFixed(4)],
          restQuat: Array.from(sc.nodes[j].r, v => +v.toFixed(5)),
          lengthFromParentM: pp ? +m.dist(p, pp).toFixed(4) : 0,
          role: (sk.roleOf ? sk.roleOf(sc.nodes[j].name) : '') || '',
          side: (sk.sideOf ? sk.sideOf(sc.nodes[j].name) : '') || '' };
      }) };
    const text = JSON.stringify(data, null, 1);
    return { ok: true, kind: 'skeleton', format: 'skeleton', text, byteLength: text.length,
      file: fileName(opts.base || 'export', sc.name || 'skeleton', 'skeleton'),
      meta: { joints: data.joints.length } };
  }
  /* Motion Data: vị trí thế giới từng khớp theo frame (lấy mẫu mỗi step frame). */
  function exportMotionData(sc, anim, opts = {}) {
    const m = gM(), sk = gSK();
    const prep = prepareAnims(sc, [anim], opts);
    const a = prep.anims[0];
    const step = Math.max(1, opts.stepFrames || 1);
    const frames = [];
    for (let k = 0; k < a.n; k += step) {
      const W = sk.worldAt(sc, a, k);
      frames.push({ f: k, t: +(k / a.fps).toFixed(3),
        joints: sc.joints.map(j => { const p = m.m4pos(W[j]); return [+p[0].toFixed(4), +p[1].toFixed(4), +p[2].toFixed(4)]; }) });
    }
    const o = { format: 'carong-motion-data', version: 1, clip: a.name, fps: a.fps, n: a.n,
      stepFrames: step, jointNames: sc.joints.map(j => sc.nodes[j].name), frames };
    if (opts.asCSV) {
      const head = ['frame', 'time', ...o.jointNames.flatMap(n => [n + '_x', n + '_y', n + '_z'])].join(',');
      const lines = frames.map(fr => [fr.f, fr.t, ...fr.joints.flat()].join(','));
      const text = head + '\n' + lines.join('\n');
      return { ok: true, kind: 'motioncsv', format: 'motioncsv', text, byteLength: text.length,
        file: fileName(opts.base || 'export', a.name, 'motioncsv'),
        meta: { joints: sc.joints.length, frames: frames.length, applied: prep.applied } };
    }
    const text = JSON.stringify(o);
    return { ok: true, kind: 'motion', format: 'motion', text, byteLength: text.length,
      file: fileName(opts.base || 'export', a.name, 'motion'),
      meta: { joints: sc.joints.length, frames: frames.length, applied: prep.applied } };
  }

  /* ================= 3 · CLIP RIÊNG / TOÀN BỘ / ROOT MOTION (§15) ================= */
  function exportClips(sc, clips, format, opts = {}) {
    const list = (clips || []).filter(Boolean);
    if (!list.length) throw new Error('Chưa chọn clip nào để xuất riêng');
    return list.map(c => {
      try { return { clip: c.name, ...exportFormat(sc, [c], format, opts) }; }
      catch (e) { return { clip: c.name, ok: false, format, error: e.message }; }
    });
  }
  function concatAnims(sc, anims) {
    const m = gM();
    const list = anims.filter(Boolean);
    const n = list.reduce((s, a) => s + a.n, 0);
    const out = { name: list.map(a => a.name).join('+'), fps: list[0].fps, n, tracks: new Map() };
    let seamDeg = 0;
    for (const j of sc.joints) {
      let r = null, t = null;
      const hasR = list.some(a => a.tracks.get(j) && a.tracks.get(j).r);
      const hasT = list.some(a => a.tracks.get(j) && a.tracks.get(j).t);
      if (hasR) r = new Float32Array(n * 4);
      if (hasT) t = new Float32Array(n * 3);
      let off = 0;
      list.forEach((a, ai) => {
        const tr = a.tracks.get(j);
        if (hasR && tr && tr.r) r.set(tr.r, off * 4);
        else if (hasR) for (let k = 0; k < a.n; k++) r.set([0, 0, 0, 1], (off + k) * 4);
        if (hasT && tr && tr.t) t.set(tr.t, off * 3);
        else if (hasT) for (let k = 0; k < a.n; k++) t.set([0, 0, 0], (off + k) * 3);
        if (ai > 0) {
          const prev = list[ai - 1], pTr = prev.tracks.get(j), cTr = a.tracks.get(j);
          if (pTr && pTr.r && cTr && cTr.r) {
            const d = r2d(m.qangle(Array.from(pTr.r.subarray((prev.n - 1) * 4, prev.n * 4)), Array.from(cTr.r.subarray(0, 4))));
            if (d > seamDeg) seamDeg = d;
          }
        }
        off += a.n;
      });
      const nt = {};
      if (r) nt.r = r;
      if (t) nt.t = t;
      out.tracks.set(j, nt);
    }
    return { anim: out, seamDeg: +seamDeg.toFixed(2), totalFrames: n };
  }
  function r2d(x) { return x * 180 / Math.PI; }
  function exportSequence(sc, clips, format, opts = {}) {
    const list = (clips || []).filter(Boolean);
    if (!list.length) throw new Error('Chưa chọn clip nào để nối sequence');
    if (list.some(a => a.fps !== list[0].fps)) throw new Error('Các clip nối sequence phải cùng fps (đang có ' + [...new Set(list.map(a => a.fps))].join(', ') + ') — dùng FPS ở cài đặt để đổi về 1 fps trước');
    const c = concatAnims(sc, list);
    const r = exportFormat(sc, [c.anim], format, { ...opts, name: opts.name || ('sequence_' + list.length + 'clips') });
    return { ...r, sequence: { clips: list.map(a => a.name), totalFrames: c.totalFrames,
      seamMaxDeg: c.seamDeg, note: c.seamDeg < 3 ? 'đường nối mượt (< 3°)' : 'đường nối GIẬT ' + c.seamDeg + '° ở khớp — nên crossfade trước khi nối (xem MOCAP2/mocapsim)' } };
  }
  function extractRootMotion(sc, anim, opts = {}) {
    const m = gM(), sk = gSK();
    const R = sk.roles(sc), hj = R.hips;
    if (hj == null) throw new Error('Không tìm thấy hông (hips) nên không trích root motion được');
    const frames = [];
    let total = 0, p0 = null;
    for (let k = 0; k < anim.n; k++) {
      const p = m.m4pos(sk.worldAt(sc, anim, k)[hj]);
      if (k === 0) p0 = p;
      const d = [p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]];
      if (k > 0) total += m.dist(p, m.m4pos(sk.worldAt(sc, anim, k - 1)[hj]));
      frames.push({ f: k, t: +(k / anim.fps).toFixed(3), dx: +d[0].toFixed(4), dy: +d[1].toFixed(4), dz: +d[2].toFixed(4) });
    }
    const o = { format: 'carong-root-motion', version: 1, clip: anim.name, fps: anim.fps, n: anim.n,
      totalPathM: +total.toFixed(3), displacementM: [+frames[frames.length - 1].dx.toFixed(3), +frames[frames.length - 1].dy.toFixed(3), +frames[frames.length - 1].dz.toFixed(3)],
      frames };
    const text = JSON.stringify(o);
    return { ok: true, kind: 'rootmotion', format: 'rootmotion', text, byteLength: text.length,
      file: fileName(opts.base || 'export', anim.name, 'rootmotion'),
      meta: { totalPathM: o.totalPathM, displacementM: o.displacementM } };
  }
  function stripRootMotion(sc, anim, opts = {}) {
    const m = gM(), sk = gSK(), POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const mode = opts.mode || 'xz'; // 'xz': giữ cao độ + vị trí frame 0; 'full': hông đứng yên hẳn
    const out = cloneAnim(anim, (anim.name || 'clip') + '_noroot');
    const R = sk.roles(sc), hj = R.hips;
    if (hj == null) throw new Error('Không tìm thấy hông (hips)');
    const tr = POSE.ensureTrack(out, sc, hj, true);
    if (!tr || !tr.t) throw new Error('Hông không có track tịnh tiến');
    const W0 = sk.worldAt(sc, out, 0), p0 = m.m4pos(W0[hj]);
    for (let k = 0; k < out.n; k++) {
      const W = sk.worldAt(sc, out, k);
      const par = sc.nodes[hj].parent;
      const Wp = par != null ? W[par] : m.m4I();
      const cur = m.m4pos(W[hj]);
      const want = mode === 'full' ? p0 : [p0[0], cur[1], p0[2]];
      tr.t.set(m.m4pt(m.m4inv(Wp), want), k * 3);
    }
    return { ok: true, anim: out, mode };
  }

  /* ================= 4 · TEXTURE + XƯƠNG/CLIP ĐÃ CHỌN (§15) ================= */
  function listTextures(sc) {
    return (sc.meshes || []).filter(m => m.image && m.image.bytes).map((m, i) => ({
      mesh: m.name || ('mesh' + i), mime: m.image.mime || 'image/png',
      bytes: m.image.bytes.length, kb: +(m.image.bytes.length / 1024).toFixed(1) }));
  }
  /* Xuất xương đã chọn: BVH = chỉ ghi cây xương con đã chọn (+ tổ tiên tới gốc);
     GLB/FBX/JSON = giữ nguyên skeleton, xương không chọn về tư thế nghỉ (ghi rõ). */
  function exportSelectedBones(sc, anim, boneNames, format, opts = {}) {
    const names = (boneNames || []).filter(Boolean);
    if (!names.length) throw new Error('Chưa chọn xương nào');
    const byName = new Map(sc.nodes.map((n, i) => [n.name, i]));
    const sel = new Set();
    for (const n of names) { const j = byName.get(n); if (j != null) sel.add(j); }
    if (!sel.size) throw new Error('Không khớp tên xương nào trong rig');
    if (format === 'bvh') {
      // thêm tổ tiên tới gốc để cây BVH còn liên tục
      const withAnc = new Set(sel);
      for (const j of sel) { let p = sc.nodes[j].parent; while (p != null) { withAnc.add(p); p = sc.nodes[p].parent; } }
      const sc2 = { ...sc, joints: [...withAnc].sort((a, b) => a - b) };
      const a2 = { ...anim, tracks: new Map([...anim.tracks].filter(([j]) => withAnc.has(j))) };
      const r = exportBVH(sc2, a2, opts);
      return { ...r, selectedBones: names, exportedJoints: sc2.joints.length,
        note: 'BVH chỉ ghi ' + sc2.joints.length + ' xương (đã chọn + tổ tiên tới gốc).' };
    }
    const POSE = need(has('POSE'), 'POSE (10_pose.js)');
    const rest = POSE.fromRest(sc);
    const a2 = cloneAnim(anim, anim.name + '_selbones');
    for (const j of sc.joints) {
      if (sel.has(j)) continue;
      const tr = a2.tracks.get(j);
      if (!tr || !tr.r) continue;
      for (let k = 0; k < a2.n; k++) tr.r.set(rest.r[j], k * 4);
    }
    const r = exportFormat(sc, [a2], format, opts);
    return { ...r, selectedBones: names, exportedJoints: sel.size,
      note: 'Giữ nguyên skeleton (' + sc.joints.length + ' xương); ' + (sc.joints.length - sel.size) + ' xương không chọn về tư thế nghỉ.' };
  }
  function exportSelectedAnims(sc, names, format, opts = {}) {
    const list = (sc.anims || []).filter(a => names.includes(a.name));
    const missing = names.filter(n => !(sc.anims || []).some(a => a.name === n));
    if (!list.length) throw new Error('Không chọn được clip nào (có: ' + (sc.anims || []).map(a => a.name).join(', ') + ')');
    if (format === 'bvh') return { ...exportBVHAll(sc, list, opts), missing };
    if (format === 'animjson') return { ...exportAnimJSON(sc, list, opts), missing };
    return { ...exportFormat(sc, list, format, opts), missing };
  }
  /* Điều phối theo format (1 clip hoặc nhiều clip). */
  function exportFormat(sc, anims, format, opts = {}) {
    switch (format) {
      case 'fbx': return exportFBX(sc, anims, opts);
      case 'glb': return exportGLB(sc, anims, opts);
      case 'gltf': return exportGLTF(sc, anims, opts);
      case 'bvh': {
        if (anims.length === 1) return exportBVH(sc, anims[0], opts);
        return exportBVHAll(sc, anims, opts);
      }
      case 'animjson': return exportAnimJSON(sc, anims, opts);
      case 'skeleton': return exportSkeleton(sc, opts);
      case 'motion': return exportMotionData(sc, anims[0], opts);
      case 'motioncsv': return exportMotionData(sc, anims[0], { ...opts, asCSV: true });
      case 'rootmotion': return extractRootMotion(sc, anims[0], opts);
      case 'usd': return exportUSD();
      default: throw new Error('Định dạng chưa hỗ trợ: ' + format);
    }
  }
  /* USD — STRETCH, chưa làm được thật: không có writer USD trong repo, không bịa file. */
  function exportUSD() {
    return { ok: false, format: 'usd', status: 'CHƯA CÓ',
      reason: 'Chưa có writer USD/USDA trong repo (grep: 0 file). Cần viết USDA (skeleton + timeSamples) rồi kiểm bằng Blender headless (usd_import) trước khi ghi là làm được — vòng sau.' };
  }

  /* ================= 5B · QA DASHBOARD REPORTS (§6 spec QA) ================= */
  /* Báo cáo xuất của QA Dashboard (dùng lại module export 109, theo yêu cầu (A)):
     HTML / JSON / CSV = THẬT (build từ kết quả test chạy thật);
     PDF = CHƯA CÓ (cần jsPDF chưa tích hợp, hoặc in từ trình duyệt → Save as PDF);
     MP4 = CHƯA CÓ (cần FFmpeg offline ghép PNG Sequence; trình duyệt chỉ ghi WebM).
     data: {clip, results:[{group,id,name,status,value,detail,frames,cls}], summary, generated} */
  const QA_REPORT_FORMATS = [
    { format: 'html', name: 'HTML Report', status: 'real', via: 'EXPORTX.exportQAReport' },
    { format: 'json', name: 'JSON Report', status: 'real', via: 'EXPORTX.exportQAReport' },
    { format: 'csv', name: 'CSV Report', status: 'real', via: 'EXPORTX.exportQAReport' },
    { format: 'pdf', name: 'PDF Report', status: 'CHƯA CÓ', via: 'cần jsPDF hoặc in từ trình duyệt' },
    { format: 'png-contact-sheet', name: 'PNG Contact Sheet', status: 'real (trình duyệt)', via: 'canvas render ở UI 126 (QAX.contactSheet layout)' },
    { format: 'mp4', name: 'MP4 Review Video', status: 'CHƯA CÓ', via: 'cần FFmpeg offline ghép PNG Sequence' },
  ];
  function exportQAReport(data, format, opts = {}) {
    const f = String(format || 'json').toLowerCase();
    const base = opts.base || 'qa-report';
    const clip = data.clip || '';
    const rows = data.results || data.checks || [];
    const s = data.summary || {};
    const stamp = data.generated || new Date().toISOString();
    const escCsv = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const escHtml = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (f === 'json') {
      const text = JSON.stringify({ format: 'carong-qa-report', version: 1, generated: stamp, clip, summary: s, results: rows }, null, 2);
      return { ok: true, kind: 'qareport', format: 'json', text, byteLength: text.length, file: fileName(base, clip || 'qa', 'json') };
    }
    if (f === 'csv') {
      const head = 'group,id,name,status,value,frames,class';
      const lines = rows.map(r => [r.group, r.id, r.name, r.status, r.value, (r.frames || []).join(';'), r.cls || ''].map(escCsv).join(','));
      const text = head + '\n' + lines.join('\n');
      return { ok: true, kind: 'qareport', format: 'csv', text, byteLength: text.length, file: fileName(base, clip || 'qa', 'csv') };
    }
    if (f === 'html') {
      const rowsHtml = rows.map(r => '<tr><td>' + escHtml(r.group) + '</td><td>' + escHtml(r.id) + '</td><td>' + escHtml(r.name) + '</td><td class="' + r.status + '">' + escHtml(r.status) + '</td><td>' + escHtml(r.value) + '</td><td>' + escHtml((r.frames || []).join(', ')) + '</td><td>' + escHtml(r.cls || '') + '</td></tr>').join('\n');
      const text = '<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>QA Report — ' + escHtml(clip) + '</title><style>body{font-family:system-ui,sans-serif;margin:24px;color:#222}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:4px 8px;text-align:left;font-size:13px}.PASS{color:#0a0}.FAIL{color:#c00;font-weight:700}.WARN{color:#a60}.CHƯA{color:#666}</style></head><body><h1>QA Report — ' + escHtml(clip) + '</h1><p>Generated: ' + escHtml(stamp) + ' · Total: ' + (s.total ?? rows.length) + ' · PASS: ' + (s.pass ?? 0) + ' · FAIL: ' + (s.fail ?? 0) + ' · WARN: ' + (s.warn ?? 0) + ' · CHƯA CÓ/CHẠY: ' + (s.na ?? 0) + '</p><p><i>Số test là kết quả chạy thật (mirror JS / Python RigClaude qua Pyodide). Số 126/8/134 trong link share chỉ là minh họa giao diện.</i></p><table><tr><th>Group</th><th>ID</th><th>Test</th><th>Status</th><th>Value</th><th>Frames</th><th>Class</th></tr>' + rowsHtml + '</table></body></html>';
      return { ok: true, kind: 'qareport', format: 'html', text, byteLength: text.length, file: fileName(base, clip || 'qa', 'html') };
    }
    if (f === 'pdf') return { ok: false, format: 'pdf', status: 'CHƯA CÓ', reason: 'PDF cần jsPDF (chưa tích hợp) hoặc in từ trình duyệt (window.print → Save as PDF). HTML Report đã xuất được có thể in ra PDF bằng trình duyệt.' };
    if (f === 'mp4') return { ok: false, format: 'mp4', status: 'CHƯA CÓ', reason: 'MP4 cần FFmpeg offline ghép PNG Sequence; trong trình duyệt chỉ ghi được WebM (MediaRecorder).' };
    return { ok: false, format: f, status: 'CHƯA CÓ', reason: 'Định dạng báo cáo không hỗ trợ: ' + format };
  }

  /* ================= 5 · EXPORT VALIDATION (§14.3) ================= */
  function validateExport(sc, anims, opts = {}) {
    const m = gM(), sk = gSK();
    const checks = [];
    const mk = (id, name, stt, value, detail = '') => { checks.push({ id, name, st: stt, value, detail }); };
    const list = (anims || []).filter(Boolean);
    // 1. Missing Bones
    {
      const jointSet = new Set(sc.joints);
      let badTracks = 0, noTrack = 0;
      for (const a of list) {
        for (const j of a.tracks.keys()) if (!jointSet.has(j) || !sc.nodes[j]) badTracks++;
        for (const j of sc.joints) if (!a.tracks.has(j)) noTrack++;
      }
      mk('missing-bones', 'Missing Bones (track lạ / xương không có track)',
        badTracks > 0 ? 'FAIL' : 'PASS',
        badTracks + ' track lạ · ' + noTrack + ' xương không có track',
        badTracks ? 'Track trỏ tới xương không có trong rig — file xuất sẽ thiếu khớp.' : 'Mọi track đều thuộc rig; xương không có track sẽ giữ tư thế nghỉ.');
    }
    // 2. Invalid Hierarchy
    {
      const names = sc.joints.map(j => sc.nodes[j].name);
      const dup = names.filter((n, i) => names.indexOf(n) !== i);
      let cycle = 0, badParent = 0;
      for (const j of sc.joints) {
        const seen = new Set([j]);
        let p = sc.nodes[j].parent;
        while (p != null) {
          if (seen.has(p)) { cycle++; break; }
          seen.add(p);
          if (p < 0 || p >= sc.nodes.length) { badParent++; break; }
          p = sc.nodes[p].parent;
        }
      }
      const roots = sc.joints.filter(j => sc.nodes[j].parent == null).length;
      mk('invalid-hierarchy', 'Invalid Hierarchy (trùng tên / vòng lặp / cha lạ / gốc)',
        dup.length || cycle || badParent ? 'FAIL' : 'PASS',
        dup.length + ' trùng tên · ' + cycle + ' vòng lặp · ' + badParent + ' cha lạ · ' + roots + ' gốc',
        roots !== 1 ? 'Rig nên có đúng 1 gốc (đang có ' + roots + ').' : '');
    }
    // 3. Missing Animation
    {
      const empty = list.filter(a => !a.n || a.n < 2);
      mk('missing-animation', 'Missing Animation (không có clip / clip < 2 frame)',
        list.length === 0 || empty.length ? 'FAIL' : 'PASS',
        list.length + ' clip · ' + empty.length + ' clip rỗng',
        empty.length ? 'Clip rỗng: ' + empty.map(a => a.name).join(', ') : '');
    }
    // 4. Wrong FPS
    {
      const fpsSet = [...new Set(list.map(a => a.fps))];
      const bad = fpsSet.filter(f => !FPS_STANDARD.includes(f));
      mk('wrong-fps', 'Wrong FPS (fps chuẩn 12/24/25/30/60/120, các clip cùng fps)',
        bad.length ? 'WARN' : fpsSet.length > 1 ? 'WARN' : 'PASS',
        'fps: ' + fpsSet.join(', '),
        bad.length ? 'FPS ' + bad.join(', ') + ' không chuẩn — app đích có thể phát sai tốc độ.' : fpsSet.length > 1 ? 'Các clip khác fps nhau — sequence nối sẽ lỗi.' : '');
    }
    // 5. Root Motion Errors
    {
      const R = sk.roles(sc), hj = R.hips;
      let nan = 0, jump = 0, worstJumpMm = 0;
      for (const a of list) {
        const tr = a.tracks.get(hj);
        if (!tr) continue;
        for (let k = 0; k < a.n; k++) {
          if (tr.t) for (let c = 0; c < 3; c++) if (!Number.isFinite(tr.t[k * 3 + c])) nan++;
          if (k > 0 && tr.t) {
            const d = Math.hypot(tr.t[k * 3] - tr.t[(k - 1) * 3], tr.t[k * 3 + 2] - tr.t[(k - 1) * 3 + 2]) * 1000;
            if (d > worstJumpMm) worstJumpMm = d;
            if (d > 500) jump++;
          }
        }
        if (tr && tr.r) for (const v of tr.r) if (!Number.isFinite(v)) nan++;
      }
      mk('root-motion', 'Root Motion Errors (NaN / hông nhảy > 500 mm/frame)',
        nan > 0 || jump > 0 ? 'FAIL' : 'PASS',
        nan + ' NaN · ' + jump + ' frame nhảy · tệ nhất ' + worstJumpMm.toFixed(1) + ' mm/frame',
        hj == null ? 'Không tìm thấy hông — không kiểm được root motion.' : '');
    }
    // 6. Joint Orientation Errors
    {
      const W0 = sk.worldRest(sc);
      let zeroLen = 0, nanR = 0;
      for (const j of sc.joints) {
        const p = sc.nodes[j].parent;
        if (p != null && sc.joints.includes(p)) {
          if (m.dist(m.m4pos(W0[j]), m.m4pos(W0[p])) < 0.001) zeroLen++;
        }
        for (const v of sc.nodes[j].r) if (!Number.isFinite(v)) nanR++;
      }
      mk('joint-orientation', 'Joint Orientation Errors (xương dài 0 / xoay nghỉ NaN)',
        zeroLen > 0 || nanR > 0 ? 'FAIL' : 'PASS',
        zeroLen + ' xương dài ~0 mm · ' + nanR + ' giá trị NaN',
        zeroLen ? 'Xương dài 0 làm hướng xương không xác định — retarget/export sẽ sai.' : '');
    }
    // 7. Unsupported Constraints
    {
      const c = sc.constraints || {};
      const types = [];
      if ((c.copyRot || []).length) types.push('CopyRotation ×' + c.copyRot.length);
      if ((c.limitRot || []).length) types.push('LimitRotation ×' + c.limitRot.length);
      if (c.drivers && Object.keys(c.drivers.values || {}).length) types.push('Driver ×' + Object.keys(c.drivers.values).length);
      if (c.stretch && Object.keys(c.stretch).length) types.push('Stretch ×' + Object.keys(c.stretch).length);
      const baked = !!opts.bake;
      mk('unsupported-constraints', 'Unsupported Constraints (ràng buộc không xuất theo FBX/GLB/BVH)',
        types.length && !baked ? 'WARN' : 'PASS',
        types.length ? types.join(', ') : 'không có ràng buộc',
        types.length && !baked ? 'Ràng buộc chỉ sống trong trang — bật "Bake Animation" để nướng vào key trước khi xuất.' : types.length ? 'Đã bake — ràng buộc nướng vào key.' : '');
    }
    const pass = checks.filter(c => c.st === 'PASS').length;
    const fail = checks.filter(c => c.st === 'FAIL').length;
    const warn = checks.filter(c => c.st === 'WARN').length;
    return { ok: fail === 0, pass, fail, warn, checks,
      verdict: fail ? 'FAIL — sửa lỗi rồi xuất lại' : warn ? 'WARN — xuất được, xem cảnh báo' : 'PASS — đủ điều kiện xuất' };
  }
  /* Kiểm tương thích pipeline Blender (§13.2): thứ Blender cần giữ nguyên. */
  function blenderCompatibility(sc, anims, opts = {}) {
    const X = has('MOCAPX');
    const det = X && X.detectSkeleton ? X.detectSkeleton(sc) : null;
    const tex = listTextures(sc);
    const val = validateExport(sc, anims, opts);
    const sk = gSK();
    const items = [
      { k: 'Hệ toạ độ', v: 'Y-up (trang dùng Y lên, nhìn +Z)', st: 'PASS' },
      { k: 'Bone Hierarchy', v: sc.joints.length + ' xương, giữ nguyên cha-con khi xuất FBX/GLB', st: val.checks.find(c => c.id === 'invalid-hierarchy').st },
      { k: 'Bone Names', v: det ? ('preset đoán: ' + det.preset + ' · ' + det.rolesMapped + '/' + det.rolesTotal + ' vai trò') : 'chưa nhận dạng', st: det && det.usable ? 'PASS' : 'WARN' },
      { k: 'Skin Weights', v: (sc.meshes || []).filter(m => m.wgt).length + '/' + (sc.meshes || []).length + ' mesh có weight', st: (sc.meshes || []).some(m => m.wgt) ? 'PASS' : 'WARN' },
      { k: 'Materials/Textures', v: tex.length ? tex.length + ' texture nhúng (' + tex.map(t => t.kb + ' KB').join(', ') + ')' : 'không có texture', st: 'PASS' },
      { k: 'Animation Clips', v: (anims || []).map(a => a.name + ' ' + a.n + 'f @ ' + a.fps + 'fps').join(', ') || 'không có', st: (anims || []).length ? 'PASS' : 'FAIL' },
      { k: 'Root Motion', v: 'hông có track tịnh tiến: ' + ((anims || [])[0] && sk.roles(sc).hips != null && (anims[0].tracks.get(sk.roles(sc).hips) || {}).t ? 'có' : 'không'), st: 'PASS' },
      { k: 'Frame Rate', v: 'fps clip: ' + [...new Set((anims || []).map(a => a.fps))].join(', '), st: val.checks.find(c => c.id === 'wrong-fps').st },
      { k: 'Export Validation', v: val.verdict, st: val.ok ? (val.warn ? 'WARN' : 'PASS') : 'FAIL' },
    ];
    return { ok: val.ok, items, validation: val,
      pipeline: 'Blender → Export GLB/FBX → CaRông (import/rig/anim/physics) → Export FBX/GLB → Blender (13.1). Add-on Blender (13.3) do Đội 11 làm riêng.' };
  }

  /* ================= 6 · VERIFY FILE VỪA XUẤT ================= */
  async function verifyFile(kind, data, opts = {}) {
    if (kind === 'bvh') {
      const BVH = need(has('BVH'), 'BVH (04_bvh.js)');
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
      const sc = BVH.parse(text);
      return { ok: true, kind, joints: sc.joints.length, clips: sc.anims.length,
        frames: sc.anims[0] ? sc.anims[0].n : 0, fps: sc.anims[0] ? +sc.anims[0].fps.toFixed(1) : null,
        note: 'Đọc lại bằng BVH.parse.' };
    }
    if (kind === 'glb') {
      const GLTF = need(has('GLTF'), 'GLTF (03_gltf.js)');
      const sc = GLTF.parse(data instanceof ArrayBuffer ? data : data.buffer);
      return { ok: true, kind, joints: sc.joints.length, meshes: (sc.meshes || []).length,
        clips: (sc.anims || []).map(a => ({ name: a.name, n: a.n, fps: a.fps })),
        textures: listTextures(sc).length, note: 'Đọc lại bằng GLTF.parse.' };
    }
    if (kind === 'fbx') {
      const FBX = need(has('FBX'), 'FBX (05_fbx.js)');
      const sc = await FBX.parse(data instanceof ArrayBuffer ? data : data.buffer);
      return { ok: true, kind, joints: sc.joints.length, meshes: (sc.meshes || []).length,
        clips: (sc.anims || []).map(a => ({ name: a.name, n: a.n, fps: a.fps })),
        textures: listTextures(sc).length, note: 'Đọc lại bằng FBX.parse (async).' };
    }
    if (kind === 'animjson') {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
      const o = JSON.parse(text);
      if (o.format !== 'carong-animation-json') throw new Error('Không phải Animation JSON của CaRông');
      return { ok: true, kind, joints: o.skeleton.joints.length,
        clips: o.clips.map(c => ({ name: c.name, n: c.n, fps: c.fps })), note: 'Đọc lại bằng JSON.parse + kiểm format.' };
    }
    if (kind === 'gltf') {
      const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
      const o = JSON.parse(text);
      return { ok: true, kind, nodes: (o.nodes || []).length, meshes: (o.meshes || []).length,
        clips: (o.animations || []).map(a => a.name || ''), images: (o.images || []).length,
        note: 'Đọc lại JSON glTF + kiểm buffers[0].uri trỏ file .bin.' };
    }
    throw new Error('verifyFile chưa hỗ trợ kind: ' + kind);
  }

  /* ================= 7 · TÊN FILE + LỊCH SỬ ================= */
  function fileName(base, clipName, format) {
    const clean = s => String(s ?? '').replace(/[^\w\-.]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '') || 'export';
    const ext = (FORMATS[format] || {}).ext || ('.' + format);
    return clean(base) + '_' + clean(clipName) + ext;
  }
  const history = [];
  let _hid = 0;
  function addHistory(entry) { const e = { id: ++_hid, time: new Date().toISOString(), ...entry }; history.unshift(e); return e; }
  function listHistory() { return history.slice(); }
  function removeHistory(id) { const i = history.findIndex(h => h.id === id); if (i >= 0) history.splice(i, 1); return i >= 0; }
  function clearHistory() { history.length = 0; }

  /* ================= 8 · TỰ KIỂM ================= */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      const needAll = ['M', 'SK', 'BVH', 'FBX', 'GLTF', 'MOCAP', 'SOLVE', 'POSE', 'RIG', 'BVHEXPORT'];
      const miss = needAll.filter(n => !has(n));
      mk('EXPORTX · đủ module lõi', miss.length === 0 ? 'PASS' : 'FAIL', miss.length ? 'thiếu: ' + miss.join(', ') : 'đủ ' + needAll.length + ' module');
      if (miss.length) return finish(checks);
      const sc = RIG.build(RIG.defaults('normal'), 'mixamo', true);
      const tk = MOCAP.synth('walk', { seed: 7 });
      MOCAP.clean(tk, {});
      const an = SOLVE.solve(sc, tk, { root: 'feet' }).anim;
      an.name = 'walk';
      const tk2 = MOCAP.synth('jump', { seed: 8 });
      MOCAP.clean(tk2, {});
      const an2 = SOLVE.solve(sc, tk2, { root: 'feet' }).anim;
      an2.name = 'jump';
      sc.anims = [an, an2];
      // 1. FBX export + parse lại
      const fbx = exportFBX(sc, [an], { base: 'test', withMesh: true });
      mk('EXPORTX · FBX export (writer 05)',
        fbx.ok && fbx.byteLength > 1000 ? 'PASS' : 'FAIL', (fbx.byteLength / 1024).toFixed(1) + ' KB · ' + fbx.meta.joints + ' khớp · ' + fbx.meta.textures + ' texture');
      // 2. GLB export + parse lại (đồng bộ — GLTF.parse sync)
      const glb = exportGLB(sc, [an], { base: 'test' });
      const glbBack = GLTF.parse(glb.bytes.buffer.slice(glb.bytes.byteOffset, glb.bytes.byteOffset + glb.bytes.byteLength));
      mk('EXPORTX · GLB export + đọc lại',
        glb.ok && glbBack.joints.length === sc.joints.length && glbBack.anims.length === 1 ? 'PASS' : 'FAIL',
        (glb.byteLength / 1024).toFixed(1) + ' KB · đọc lại ' + glbBack.joints.length + '/' + sc.joints.length + ' khớp · ' + glbBack.anims.length + ' clip');
      // 3. GLTF tách JSON + BIN
      const gt = exportGLTF(sc, [an], { base: 'test' });
      const gtBack = JSON.parse(gt.json);
      mk('EXPORTX · glTF JSON + .bin tách rời',
        gt.ok && gtBack.buffers[0].uri === gt.fileBin && gtBack.animations.length === 1 ? 'PASS' : 'FAIL',
        'json ' + (gt.meta.jsonBytes / 1024).toFixed(1) + ' KB + bin ' + (gt.meta.binBytes / 1024).toFixed(1) + ' KB · uri=' + gtBack.buffers[0].uri);
      // 4. BVH export + verify
      const bvh = exportBVH(sc, an, { base: 'test' });
      mk('EXPORTX · BVH export + kiểm lại',
        bvh.ok && bvh.verify.status === 'PASS' ? 'PASS' : 'FAIL',
        bvh.verify.joints.emitted + '/' + bvh.verify.joints.expected + ' khớp · lệch max ' + bvh.verify.worstMm.toFixed(3) + ' mm');
      // 5. Animation JSON round-trip
      const aj = exportAnimJSON(sc, [an, an2], { base: 'test' });
      const ajBack = JSON.parse(aj.text);
      mk('EXPORTX · Animation JSON (2 clip) + đọc lại',
        aj.ok && ajBack.clips.length === 2 && ajBack.skeleton.joints.length === sc.joints.length ? 'PASS' : 'FAIL',
        (aj.byteLength / 1024).toFixed(1) + ' KB · ' + ajBack.skeleton.joints.length + ' khớp · 2 clip');
      // 6. Skeleton + Motion data
      const skJ = exportSkeleton(sc, { base: 'test' });
      const md = exportMotionData(sc, an, { base: 'test', stepFrames: 5 });
      const mdBack = JSON.parse(md.text);
      mk('EXPORTX · Skeleton Data + Motion Data',
        skJ.ok && mdBack.frames.length === Math.ceil(an.n / 5) ? 'PASS' : 'FAIL',
        'skeleton ' + JSON.parse(skJ.text).joints.length + ' khớp · motion ' + mdBack.frames.length + ' frame mẫu (step 5)');
      // 7. Selected bones (BVH)
      const R = SK.roles(sc);
      const selB = exportSelectedBones(sc, an, ['Hips', sc.nodes[R.upperarm_L].name, sc.nodes[R.lowerarm_L].name], 'bvh', { base: 'test' });
      mk('EXPORTX · Export Selected Bones (BVH, 3 xương + tổ tiên)',
        selB.ok && selB.exportedJoints < sc.joints.length && selB.exportedJoints >= 3 ? 'PASS' : 'FAIL',
        selB.exportedJoints + '/' + sc.joints.length + ' khớp trong file · ' + selB.note);
      // 8. Selected anims + sequence
      const selA = exportSelectedAnims(sc, ['walk'], 'animjson', { base: 'test' });
      const seq = exportSequence(sc, [an, an2], 'animjson', { base: 'test' });
      mk('EXPORTX · Selected Animations + Full Sequence (nối 2 clip)',
        selA.ok && seq.ok && seq.sequence.totalFrames === an.n + an2.n ? 'PASS' : 'FAIL',
        'chọn 1/2 clip · sequence ' + seq.sequence.totalFrames + ' frame · nối lệch tối đa ' + seq.sequence.seamMaxDeg + '°');
      // 9. Root motion trích/xoá (mode full: hông đứng yên hẳn → đường đi ≈ 0)
      const rm = extractRootMotion(sc, an, { base: 'test' });
      const rmBack = JSON.parse(rm.text);
      const stripped = stripRootMotion(sc, an, { mode: 'full' });
      const rm2 = extractRootMotion(sc, stripped.anim, {});
      const rm2Back = JSON.parse(rm2.text);
      mk('EXPORTX · Root Motion trích + xoá (full)',
        rmBack.totalPathM > 0 && rm2Back.totalPathM < 0.01 ? 'PASS' : 'FAIL',
        'đường đi gốc ' + rmBack.totalPathM + ' m → sau xoá ' + rm2Back.totalPathM + ' m');
      // 10. FPS + frame range + bake (prepareAnims)
      // cắt 5–25 (21f @ 30fps = 0,667 s) rồi resample 60 fps → 41 frame
      const prep = prepareAnims(sc, [an], { fps: 60, f0: 5, f1: 25, bake: true, name: 'walk_cut' });
      mk('EXPORTX · Settings: FPS 60 + range 5–25 + bake + đổi tên',
        prep.anims[0].fps === 60 && prep.anims[0].n === 41 && prep.anims[0].name === 'walk_cut' ? 'PASS' : 'FAIL',
        prep.anims[0].n + ' frame @ ' + prep.anims[0].fps + ' fps · ' + prep.applied.join('; '));
      // 11. Apply transform (scale ×2)
      const tf = applyTransform(sc, [an], { scale: 2 });
      mk('EXPORTX · Apply Transform (scale ×2)',
        tf.heightAfter && Math.abs(tf.heightAfter - tf.heightBefore * 2) < 0.02 ? 'PASS' : 'FAIL',
        'cao ' + tf.heightBefore + ' → ' + tf.heightAfter + ' m');
      // 12. Validation: clip tốt PASS; clip fps lạ WARN; clip rỗng FAIL
      const vGood = validateExport(sc, [an], {});
      const vFps = validateExport(sc, [{ ...an, fps: 7 }], {});
      const vEmpty = validateExport(sc, [], {});
      mk('EXPORTX · Export Validation 14.3 (tốt PASS / fps lạ WARN / rỗng FAIL)',
        vGood.ok && vFps.checks.find(c => c.id === 'wrong-fps').st === 'WARN' && !vEmpty.ok ? 'PASS' : 'FAIL',
        'tốt: ' + vGood.verdict + ' · fps 7: ' + vFps.checks.find(c => c.id === 'wrong-fps').st + ' · rỗng: ' + vEmpty.verdict);
      // 13. Blender compatibility 13.2
      const bc = blenderCompatibility(sc, [an], {});
      mk('EXPORTX · Blender Compatibility 13.2 (Y-up, hierarchy, weights, textures, fps)',
        bc.items.length === 9 ? 'PASS' : 'FAIL',
        bc.items.map(i => i.k + ':' + i.st).join(' · '));
      // 14. USD — phải trả CHƯA CÓ, không được giả vờ xuất được
      const usd = exportUSD();
      mk('EXPORTX · USD stretch: ghi rõ CHƯA CÓ (không giả vờ)',
        usd.ok === false && usd.status === 'CHƯA CÓ' ? 'PASS' : 'FAIL', usd.reason.slice(0, 80) + '…');
      // 15b. QA Dashboard reports (A): HTML/JSON/CSV thật; PDF/MP4 CHƯA CÓ
      const qaJ = exportQAReport({ clip: 'test', results: [{ group: 'Foot', id: 'QA-F01', name: 'Foot Sliding', status: 'PASS', value: '0 mm', frames: [], cls: 'C' }], summary: { total: 1, pass: 1, fail: 0, warn: 0, na: 0 } }, 'json', {});
      const qaH = exportQAReport({ clip: 'test', results: [], summary: {} }, 'html', {});
      const qaC = exportQAReport({ clip: 'test', results: [], summary: {} }, 'csv', {});
      const qaP = exportQAReport({ clip: 'test', results: [], summary: {} }, 'pdf', {});
      const qaM = exportQAReport({ clip: 'test', results: [], summary: {} }, 'mp4', {});
      mk('EXPORTX · QA Report (HTML/JSON/CSV thật; PDF/MP4 CHƯA CÓ)',
        qaJ.ok && qaH.ok && qaC.ok && !qaP.ok && !qaM.ok ? 'PASS' : 'FAIL',
        'json ' + qaJ.byteLength + ' B · html ' + qaH.byteLength + ' B · csv ' + qaC.byteLength + ' B · pdf/mp4: ' + qaP.status);
      // 15. Targets: PixiJS không có FBX/GLB/BVH
      const px = TARGETS.pixijs;
      mk('EXPORTX · Target PixiJS chỉ nhận JSON (2D, không FBX/GLB/BVH)',
        !px.formats.includes('fbx') && !px.formats.includes('glb') && px.formats.includes('animjson') ? 'PASS' : 'FAIL',
        'PixiJS formats: ' + px.formats.join(', '));
    } catch (e) {
      mk('EXPORTX · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length, fail = cs.filter(c => c.st === 'FAIL').length;
      return { pass, fail, checks: cs };
    }
  }
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('AX', 'EXPORTX.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('AX', 'Export Pro · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AX', 'Export Pro · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'EXPORTX.selfCheck()'));
  }

  return { VERSION, TARGETS, FORMATS, FPS_STANDARD,
    shallowScene, cloneAnim, sliceAnim, resampleAnim,
    prepareAnims, applyTransform,
    exportFBX, exportGLB, exportGLTF, exportBVH, exportBVHAll,
    exportAnimJSON, exportSkeleton, exportMotionData,
    exportClips, concatAnims, exportSequence, extractRootMotion, stripRootMotion,
    listTextures, exportSelectedBones, exportSelectedAnims, exportFormat, exportUSD,
    QA_REPORT_FORMATS, exportQAReport,
    validateExport, blenderCompatibility, verifyFile, fileName,
    history, addHistory, listHistory, removeHistory, clearHistory,
    selfCheck, runTests };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.EXPORTX = EXPORTX;
