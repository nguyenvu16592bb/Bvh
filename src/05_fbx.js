"use strict";
/* ===================================================================================
   05_fbx.js — FBX nhị phân 7.4: đọc (cây node → Scene có mesh/skin/xương/animation)
   và ghi (xương + mesh skin + vật liệu + texture nhúng + nhiều clip), cấu trúc theo FBX của
   Blender "stable FBX IO" (file Tripo xuất ra) để Blender / Unity / Unreal / Mixamo đọc được.
   Quy ước:
     • đơn vị: giá trị ghi bằng mét, GlobalSettings.UnitScaleFactor = 100 (1 đơn vị = 100 cm)
     • trục: Y lên, Z trước, X ngang (UpAxis 1, FrontAxis 2, CoordAxis 0)
     • chuẩn hoá trục nguồn (parse/detectUp): phát hiện trục lên THẬT từ bbox mesh +
       hướng đầu−hông, KHÔNG tin mù UpAxis khai báo — file Z-up khai Y-up (đầu theo
       −Z, cao 2,00 m theo Z) được xoay về Y-up TRƯỚC khi map; xem ghi chú ở parse.
     • Lcl Rotation: Euler XYZ (độ), R = Rz·Ry·Rx ; KTime: 46 186 158 000 tick / giây
     • Cluster.Transform = (xương lúc bind)⁻¹ · mesh (= IBM của glTF), TransformLink = xương lúc bind
   =================================================================================== */
const FBX = (() => {
  const TICKS = 46186158000n, td = new TextDecoder(), te = new TextEncoder();
  const MAGIC = 'Kaydara FBX Binary  \x00';
  const FOOT_ID = [0xfa, 0xbc, 0xab, 0x09, 0xd0, 0xc8, 0xd4, 0x66, 0xb1, 0x76, 0xfb, 0x83, 0x1c, 0xf7, 0x26, 0x7e];
  const FOOT_MAGIC = [0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b];

  /* ---------------- đọc ---------------- */
  async function parseTree(buf) {
    const u8 = new Uint8Array(buf); const head = td.decode(u8.subarray(0, 20));
    if (head !== MAGIC.slice(0, 20)) { if (td.decode(u8.subarray(0, 200)).includes('FBXHeaderExtension')) throw new Error('FBX dạng văn bản (ASCII) chưa hỗ trợ — xuất lại FBX nhị phân (Binary) trong Blender/Maya'); throw new Error('Không phải FBX nhị phân'); }
    const dv = new DataView(buf); const ver = dv.getUint32(23, true), big = ver >= 7500;
    const inflate = async raw => { const ds = new DecompressionStream('deflate'); const out = new Response(new Blob([raw]).stream().pipeThrough(ds)); return new Uint8Array(await out.arrayBuffer()); };
    const pend = [];
    const prop = o => { const t = String.fromCharCode(u8[o]); o++;
      switch (t) {
        case 'Y': return [dv.getInt16(o, true), o + 2]; case 'C': return [!!u8[o], o + 1]; case 'I': return [dv.getInt32(o, true), o + 4];
        case 'F': return [dv.getFloat32(o, true), o + 4]; case 'D': return [dv.getFloat64(o, true), o + 8]; case 'L': return [dv.getBigInt64(o, true), o + 8];
        case 'S': case 'R': { const n = dv.getUint32(o, true); const b = u8.slice(o + 4, o + 4 + n); return [t === 'S' ? td.decode(b) : b, o + 4 + n]; }
        case 'f': case 'd': case 'l': case 'i': case 'b': { const n = dv.getUint32(o, true), enc = dv.getUint32(o + 4, true), cl = dv.getUint32(o + 8, true); o += 12;
          const raw = u8.slice(o, o + cl); const holder = { t, n, v: null };
          const conv = bytes => { const b = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
            return t === 'f' ? new Float32Array(b) : t === 'd' ? new Float64Array(b) : t === 'l' ? new BigInt64Array(b) : t === 'i' ? new Int32Array(b) : new Uint8Array(b); };
          if (enc === 1) pend.push(inflate(raw).then(d => { holder.v = conv(d); })); else holder.v = conv(raw);
          return [holder, o + cl]; }
        default: throw new Error(`FBX: kiểu thuộc tính lạ "${t}" tại byte ${o - 1}`); } };
    const node = o => { let end, np, nl;
      if (big) { end = Number(dv.getBigUint64(o, true)); np = Number(dv.getBigUint64(o + 8, true)); o += 24; } else { end = dv.getUint32(o, true); np = dv.getUint32(o + 4, true); o += 12; }
      if (end === 0) return [null, o]; nl = u8[o]; const name = td.decode(u8.subarray(o + 1, o + 1 + nl)); o += 1 + nl;
      const props = []; for (let k = 0; k < np; k++) { const [v, o2] = prop(o); props.push(v); o = o2; }
      const kids = []; while (o < end) { const [k, o2] = node(o); o = o2; if (!k) break; kids.push(k); }
      return [{ name, props, kids }, end]; };
    let o = 27; const top = []; while (o < u8.length - 13) { const [n, o2] = node(o); o = o2; if (!n) break; top.push(n); }
    await Promise.all(pend);
    const fix = n => { n.props = n.props.map(p => (p && p.t && 'v' in p) ? p.v : p); n.kids.forEach(fix); }; top.forEach(fix);
    return { version: ver, top };
  }
  const child = (n, name) => n && n.kids.find(k => k.name === name);
  const childs = (n, name) => n ? n.kids.filter(k => k.name === name) : [];
  const props70 = n => { const out = {}; const p = child(n, 'Properties70'); if (p) for (const k of p.kids) if (k.name === 'P') out[k.props[0]] = k.props.slice(4); return out; };
  const objName = s => String(s).split('\x00\x01')[0].split('::').pop();

  async function parse(buf) {
    const { version, top } = FBX2.isAscii(buf) ? FBX2.parseAsciiTree(buf) : await parseTree(buf); const T = Object.fromEntries(top.map(n => [n.name, n]));
    const gs = props70(child(T.GlobalSettings, 'Properties70') ? T.GlobalSettings : null);
    const usf = (gs.UnitScaleFactor && gs.UnitScaleFactor[0]) || 1, toM = usf / 100;
    const up = gs.UpAxis ? gs.UpAxis[0] : 1, upSign = gs.UpAxisSign ? gs.UpAxisSign[0] : 1;
    const objs = new Map(); for (const o of (T.Objects ? T.Objects.kids : [])) objs.set(Number(o.props[0]), o);
    const conns = (T.Connections ? T.Connections.kids : []).map(c => ({ type: c.props[0], src: Number(c.props[1]), dst: Number(c.props[2]), prop: c.props[3] }));
    const parentOf = new Map(), kidsOf = new Map();
    for (const c of conns) { if (c.type !== 'OO') continue; const s = objs.get(c.src), d = objs.get(c.dst);
      if (s && s.name === 'Model' && (c.dst === 0 || (d && d.name === 'Model'))) { parentOf.set(c.src, c.dst); } (kidsOf.get(c.dst) || kidsOf.set(c.dst, []).get(c.dst)).push(c.src); }
    const tmpl = {}; // giá trị mặc định từ Definitions/PropertyTemplate FbxNode
    for (const ot of childs(T.Definitions, 'ObjectType')) for (const pt of childs(ot, 'PropertyTemplate')) if (pt.props[0] === 'FbxNode') Object.assign(tmpl, props70(pt));
    const sc = SK.newScene('fbx'); sc.source = 'fbx'; const idOf = new Map();
    const models = [...objs.values()].filter(o => o.name === 'Model');
    for (const m of models) { const P = Object.assign({}, tmpl, props70(m)); const g = k => P[k] || null;
      const t = (g('Lcl Translation') || [0, 0, 0]).map(x => x * toM), e = g('Lcl Rotation') || [0, 0, 0], s = g('Lcl Scaling') || [1, 1, 1];
      const pre = g('PreRotation'), post = g('PostRotation'), ro = g('RotationOrder');
      const node = { name: objName(m.props[1]), type: m.props[2], parent: null, children: [], t, r: M.m32q(M.fbxXYZToM3(e)), s: s.slice(), fbxId: Number(m.props[0]) };
      if (ro && ro[0]) node.warn = 'RotationOrder ≠ XYZ';
      if (pre && pre.some(x => Math.abs(x) > 1e-9)) node.preRot = M.fbxXYZToM3(pre);
      if (post && post.some(x => Math.abs(x) > 1e-9)) node.postWarn = true;
      idOf.set(node.fbxId, sc.nodes.length); sc.nodes.push(node); }
    sc.nodes.forEach((n, i) => { const p = parentOf.get(n.fbxId); if (p && idOf.has(p)) { n.parent = idOf.get(p); sc.nodes[n.parent].children.push(i); } });
    // ---- chuẩn hoá trục lên (BUG 1 — 2026-12-04) ----
    // File khai UpAxis=Y nhưng dữ liệu thật là Z-up, đầu nằm theo −Z: mesh cao 2,00 m
    // theo Z, trục Y chỉ 0,82 m. Tin mù khai báo làm retarget nằm ngang (Hips Y hằng
    // 0,611 m, Head Y ≈ Hips Y). Phát hiện trục thật từ HÌNH HỌC, không tin khai báo:
    // trục dài nhất của bbox mesh lớn nhất (toạ độ file) + hướng giải phẫu đầu−hông
    // ở tư thế nghỉ — xương nói rõ trục nào là "lên" (đầu−hông trội ≥60%) thì tin
    // xương hơn bbox mesh (tư thế T: sải tay có thể dài hơn chiều cao, bbox sẽ chỉ
    // nhầm sang X). DẤU của trục quan trọng: đầu ở −Z thì xoay +90° quanh X;
    // Rx(−90°) như nhánh Z-up cũ sẽ lộn ngược nhân vật (đo: Hips Y −0,661 m).
    // Thêm gốc xoay đưa trục thật về +Y (app dùng Y-up), TRƯỚC khi map/retarget.
    const Wf = SK.worldRest(sc); // toạ độ file, chưa có gốc xoay
    const jointSet = new Set(); const ibmOf = new Map();
    const geoms = [...objs.values()].filter(o => o.name === 'Geometry' && o.props[2] === 'Mesh');
    const clustersOfSkin = skinId => (kidsOf.get(skinId) || []).map(id => objs.get(id)).filter(o => o && o.name === 'Deformer' && o.props[2] === 'Cluster');
    const boneOfCluster = cl => { const k = (kidsOf.get(Number(cl.props[0])) || []).find(id => idOf.has(id)); return k == null ? null : idOf.get(k); };
    sc.nodes.forEach((n, i) => { if (n.type === 'LimbNode' || n.type === 'Root') jointSet.add(i); });
    const meshInfos = [];
    for (const geo of geoms) {
      const gid = Number(geo.props[0]); const owner = conns.find(c => c.type === 'OO' && c.src === gid && idOf.has(c.dst)); const meshNode = owner ? idOf.get(owner.dst) : null;
      const skin = (kidsOf.get(gid) || []).map(id => objs.get(id)).find(o => o && o.name === 'Deformer' && o.props[2] === 'Skin');
      const cls = skin ? clustersOfSkin(Number(skin.props[0])) : [];
      for (const cl of cls) { const b = boneOfCluster(cl); if (b == null) continue; jointSet.add(b);
        const Tm = child(cl, 'Transform'); if (Tm) { const m = Float64Array.from(Tm.props[0]); m[12] *= toM; m[13] *= toM; m[14] *= toM; ibmOf.set(b, m); } }
      meshInfos.push({ geo, meshNode, cls });
    }
    // giữ thứ tự cha trước con
    sc.joints = SK.order(sc).filter(i => jointSet.has(i));
    const detectUp = () => {
      let meshAxis = -1;
      let best = null; for (const mi of meshInfos) { const Vc = child(mi.geo, 'Vertices'); const n = Vc ? Vc.props[0].length / 3 : 0; if (n > 0 && (!best || n > best.n)) best = { ...mi, n }; }
      if (best) { const V = child(best.geo, 'Vertices').props[0]; const Wm = best.meshNode != null ? Wf[best.meshNode] : M.m4I();
        const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
        for (let v = 0; v < V.length; v += 3) { const p = M.m4pt(Wm, [V[v] * toM, V[v + 1] * toM, V[v + 2] * toM]);
          for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p[c]); hi[c] = Math.max(hi[c], p[c]); } }
        const ext = hi.map((x, c) => x - lo[c]); meshAxis = ext.indexOf(Math.max(...ext)); if (Math.max(...ext) < 1e-6) meshAxis = -1; }
      let skelAxis = -1, skelSign = 1, skelDom = 0;
      try { const R = SK.roles(sc); if (R.head != null && R.hips != null) { const d = M.sub(M.m4pos(Wf[R.head]), M.m4pos(Wf[R.hips])); const L = M.len(d);
          if (L > 1e-6) { skelAxis = [0, 1, 2].reduce((a, c) => Math.abs(d[c]) > Math.abs(d[a]) ? c : a, 0); skelDom = Math.abs(d[skelAxis]) / L; skelSign = d[skelAxis] >= 0 ? 1 : -1; } } } catch (e) { /* không có vai trò đầu/hông: dùng bbox mesh */ }
      if (meshAxis < 0) return skelAxis >= 0 ? { axis: skelAxis, sign: skelSign } : null;
      if (skelAxis >= 0 && skelDom >= 0.6) return { axis: skelAxis, sign: skelSign };
      return { axis: meshAxis, sign: skelAxis === meshAxis ? skelSign : 1 };
    };
    const upDet = detectUp();
    const upAxis = upDet ? upDet.axis : up, upSignEff = upDet ? upDet.sign : upSign;
    const upCorrected = !!upDet && (upDet.axis !== up || upDet.sign !== upSign);
    const upLabel = (upSignEff < 0 ? '-' : '+') + ['X', 'Y', 'Z'][upAxis];
    // gốc xoay đưa trục lên thật về +Y (giữ nguyên hành vi cũ cho file khai Z-up đúng:
    // +Z → Rx(−90°); −Z → Rx(+90°); ±X → Rz(±90°); −Y → Rx(180°))
    if (upAxis !== 1 || upSignEff !== 1) {
      const q = upAxis === 1 ? M.qaxis([1, 0, 0], Math.PI) : upAxis === 2 ? M.qaxis([1, 0, 0], -Math.PI / 2 * upSignEff) : M.qaxis([0, 0, 1], Math.PI / 2 * upSignEff);
      const rootIdx = sc.nodes.length; sc.nodes.push({ name: 'FBX_Up_to_YUp', parent: null, children: [], t: [0, 0, 0], r: q, s: [1, 1, 1] });
      sc.nodes.forEach((n, i) => { if (i !== rootIdx && n.parent == null) { n.parent = rootIdx; sc.nodes[rootIdx].children.push(i); } });
    }
    // xương = LimbNode + node được cluster tham chiếu
    const W = SK.worldRest(sc);
    const jIndex = new Map(sc.joints.map((j, k) => [j, k]));
    sc.ibm = sc.joints.map(j => { if (ibmOf.has(j)) { const m = ibmOf.get(j);
      // IBM trong FBX là mesh→xương ở hệ toạ độ FILE (Cluster.Transform = bone⁻¹·mesh,
      // đã đo khớp 0,0000); gốc xoay trục (nếu có) đã nằm trong W[j] nên IBM giữ
      // nguyên — nhân thêm R⁻¹ như code cũ làm mesh không theo xương (đo: SK.height
      // 0,82 m thay vì 2,00 m, mesh nằm phẳng trong khi xương đứng). Không có cluster
      // thì IBM = nghịch đảo thế giới lúc bind ở hệ FILE (Wf), không phải W (app).
      return m; } return M.m4inv(Wf[j]); });
    // mesh
    const matOfModel = mid => { const mats = []; for (const c of conns) if (c.dst === mid) { const o = objs.get(c.src); if (o && o.name === 'Material') mats.push(o); } return mats; };
    const texOf = matId => { for (const c of conns) if (c.dst === matId && c.type === 'OP' && /Diffuse|BaseColor/i.test(c.prop || '')) { const tx = objs.get(c.src); if (!tx) continue;
        for (const c2 of conns) if (c2.dst === Number(tx.props[0])) { const v = objs.get(c2.src); if (v && v.name === 'Video') { const ct = child(v, 'Content'); if (ct && ct.props[0] && ct.props[0].length) { const b = ct.props[0];
              const mime = b[0] === 0x89 ? 'image/png' : 'image/jpeg'; return { bytes: b, mime }; } } } } return null; };
    for (const { geo, meshNode, cls } of meshInfos) {
      const V = child(geo, 'Vertices').props[0], PVI = child(geo, 'PolygonVertexIndex').props[0];
      const nL = child(geo, 'LayerElementNormal'), uL = child(geo, 'LayerElementUV');
      const getLayer = (L, key, idxKey, nc) => { if (!L) return null; const map = child(L, 'MappingInformationType').props[0], ref = child(L, 'ReferenceInformationType').props[0];
        const data = child(L, key).props[0], ix = child(L, idxKey) ? child(L, idxKey).props[0] : null;
        return (pvIdx, cp) => { let i = /Vert/.test(map) && !/Polygon/.test(map) ? cp : pvIdx; if (/AllSame/.test(map)) i = 0; if (ref === 'IndexToDirect' && ix) i = ix[i]; return Array.from(data.subarray(i * nc, i * nc + nc)); }; };
      const gN = getLayer(nL, 'Normals', 'NormalsIndex', 3), gU = getLayer(uL, 'UV', 'UVIndex', 2);
      // weight theo điểm điều khiển
      const ncp = V.length / 3, wl = Array.from({ length: ncp }, () => []);
      for (const cl of cls) { const b = (() => { const k = (kidsOf.get(Number(cl.props[0])) || []).find(id => idOf.has(id)); return k == null ? null : idOf.get(k); })(); if (b == null) continue;
        const I = child(cl, 'Indexes'), Wt = child(cl, 'Weights'); if (!I || !Wt) continue; const jk = jIndex.get(b);
        I.props[0].forEach((cp, q) => wl[cp].push([jk, Wt.props[0][q]])); }
      // tách đỉnh theo (điểm, normal, uv) + tam giác hoá đa giác hình quạt
      const key = new Map(), P = [], N = [], UV = [], J = [], WW = [], IDX = []; let poly = [];
      const meshW = meshNode != null ? W[meshNode] : M.m4I();
      const rigidJoint = (() => { let p = meshNode; while (p != null && !jIndex.has(p)) p = sc.nodes[p].parent; return p == null ? -1 : jIndex.get(p); })();
      for (let pv = 0; pv < PVI.length; pv++) { let cp = PVI[pv]; const endp = cp < 0; if (endp) cp = ~cp;
        const n = gN ? gN(pv, cp) : null, uv = gU ? gU(pv, cp) : null; const k = cp + '|' + (n ? n.map(x => x.toFixed(4)).join(',') : '') + '|' + (uv ? uv.map(x => x.toFixed(5)).join(',') : '');
        let vi = key.get(k);
        if (vi == null) { vi = P.length / 3; key.set(k, vi); let p = [V[cp * 3] * toM, V[cp * 3 + 1] * toM, V[cp * 3 + 2] * toM]; let nn = n || [0, 1, 0];
          if (!cls.length) { p = M.m4pt(meshW, p); nn = M.norm(M.m4dir(meshW, nn)); }
          P.push(...p); N.push(...nn); if (gU) UV.push(uv[0], 1 - uv[1]);
          let ws = wl[cp].slice().sort((a, b) => b[1] - a[1]).slice(0, 4); if (!ws.length) ws = [[Math.max(rigidJoint, 0), 1]];
          const s = ws.reduce((a, b) => a + b[1], 0) || 1; for (let c = 0; c < 4; c++) { J.push(ws[c] ? ws[c][0] : 0); WW.push(ws[c] ? ws[c][1] / s : 0); } }
        poly.push(vi); if (endp) { for (let q = 1; q + 1 < poly.length; q++) IDX.push(poly[0], poly[q], poly[q + 1]); poly = []; } }
      const mats = meshNode != null ? matOfModel(sc.nodes[meshNode].fbxId) : []; const mp = mats[0] ? props70(mats[0]) : {};
      const col = (mp.DiffuseColor || mp.BaseColor || [0.8, 0.8, 0.8]).slice(0, 3);
      sc.meshes.push({ name: objName(geo.props[1]), pos: new Float32Array(P), nrm: gN ? new Float32Array(N) : GLTF.computeNormals(new Float32Array(P), new Uint32Array(IDX)),
        uv: gU ? new Float32Array(UV) : null, jnt: new Uint16Array(J), wgt: new Float32Array(WW), idx: new Uint32Array(IDX), color: [...col, 1], image: mats[0] ? texOf(Number(mats[0].props[0])) : null });
    }
    // animation: mỗi AnimationStack → 1 clip, lấy mẫu 30 fps
    const stacks = [...objs.values()].filter(o => o.name === 'AnimationStack');
    for (const st of stacks) {
      const sid = Number(st.props[0]); const layers = (kidsOf.get(sid) || []).filter(id => objs.get(id) && objs.get(id).name === 'AnimationLayer');
      const curvesByNode = new Map(); let tEnd = 0;
      for (const L of layers) for (const cnId of (kidsOf.get(L) || [])) { const cn = objs.get(cnId); if (!cn || cn.name !== 'AnimationCurveNode') continue;
        const tgt = conns.find(c => c.src === cnId && c.type === 'OP' && idOf.has(c.dst)); if (!tgt) continue;
        const node = idOf.get(tgt.dst), what = tgt.prop; const def = props70(cn); const ent = curvesByNode.get(node) || {}; const comp = { X: [def['d|X'] ? def['d|X'][0] : 0], Y: [def['d|Y'] ? def['d|Y'][0] : 0], Z: [def['d|Z'] ? def['d|Z'][0] : 0] };
        for (const c of conns) if (c.dst === cnId && c.type === 'OP') { const cv = objs.get(c.src); if (!cv || cv.name !== 'AnimationCurve') continue;
          const kt = child(cv, 'KeyTime').props[0], kv = child(cv, 'KeyValueFloat').props[0]; const ts = Array.from(kt, x => Number(x) / Number(TICKS));
          tEnd = Math.max(tEnd, ts[ts.length - 1] || 0); comp[c.prop.slice(-1)] = { ts, vs: Array.from(kv) }; }
        if (/Rotation/.test(what)) ent.r = comp; else if (/Translation/.test(what)) ent.t = comp; curvesByNode.set(node, ent); }
      // fps gốc từ lưới KeyTime của stack này (Đội 2 — GLB→FBX, sửa hard-code 30 fps):
      // bước nhỏ nhất giữa 2 key liên tiếp (bỏ qua dt < 4 ms: key trùng/lệch), snap về
      // chuẩn [12,24,25,30,60,120] nếu lệch ≤ 12%. Writer 05 ghi KeyTime dày theo
      // an.fps nên đọc lại khôi phục đúng fps đã ghi. Không có dt → CustomFrameRate
      // toàn cục (nếu hợp lệ 1–240), cuối cùng fallback 30. Ghi fpsSource vào clip.
      const dts = [];
      for (const ent of curvesByNode.values()) for (const kk of ['r', 't']) { const comp = ent[kk]; if (!comp) continue;
        for (const ax of ['X', 'Y', 'Z']) { const c = comp[ax]; if (!c || !c.ts || c.ts.length < 2) continue;
          for (let i = 1; i < c.ts.length; i++) { const dt = c.ts[i] - c.ts[i - 1]; if (dt > 0) dts.push(dt); } } }
      const customRate = gs.CustomFrameRate ? gs.CustomFrameRate[0] : null;
      const { fps, source: fpsSource } = detectFpsFromKeys(dts, customRate);
      const n = Math.max(2, Math.round(tEnd * fps) + 1), tracks = new Map();
      const ev = (c, t) => { if (Array.isArray(c)) return c[0]; const { ts, vs } = c; if (t <= ts[0]) return vs[0]; if (t >= ts[ts.length - 1]) return vs[vs.length - 1];
        let i = 0, j = ts.length - 1; while (j - i > 1) { const m = (i + j) >> 1; if (ts[m] <= t) i = m; else j = m; } const u = (t - ts[i]) / (ts[j] - ts[i] || 1); return vs[i] + (vs[j] - vs[i]) * u; };
      for (const [node, ent] of curvesByNode) { const tr = {};
        if (ent.r) { const R = new Float32Array(n * 4); for (let k = 0; k < n; k++) { const t = k / fps; const e = [ev(ent.r.X, t), ev(ent.r.Y, t), ev(ent.r.Z, t)]; R.set(M.m32q(M.fbxXYZToM3(e)), k * 4); }
          for (let k = 1; k < n; k++) { let d = 0; for (let c = 0; c < 4; c++) d += R[k * 4 + c] * R[(k - 1) * 4 + c]; if (d < 0) for (let c = 0; c < 4; c++) R[k * 4 + c] *= -1; } tr.r = R; }
        if (ent.t) { const Tt = new Float32Array(n * 3); for (let k = 0; k < n; k++) { const t = k / fps; Tt.set([ev(ent.t.X, t) * toM, ev(ent.t.Y, t) * toM, ev(ent.t.Z, t) * toM], k * 3); } tr.t = Tt; }
        tracks.set(node, tr); }
      sc.anims.push({ name: objName(st.props[1]).replace(/^.*\|/, ''), fps, n, tracks, fpsSource });
    }
    sc.extra.fbx = { version, unit: usf, up, upDetected: upLabel, upCorrected };
    return sc;
  }

  // ---- fps gốc từ lưới KeyTime (Đội 2 — GLB→FBX; dùng chung logic với 03_gltf.js) ----
  // Xem ghi chú ở điểm gọi trong parse(): grid = dt nhỏ nhất (≥ 4 ms), snap chuẩn ≤ 12%.
  const FPS_STANDARD_FBX = [12, 24, 25, 30, 60, 120];
  function detectFpsFromKeys(dts, customRate) {
    let grid = Infinity;
    for (const dt of dts) if (dt >= 0.004 && dt < grid) grid = dt;
    if (isFinite(grid) && grid > 0) {
      const raw = 1 / grid;
      let best = FPS_STANDARD_FBX[0], bd = Infinity;
      for (const f of FPS_STANDARD_FBX) { const d = Math.abs(raw - f) / f; if (d < bd) { bd = d; best = f; } }
      if (bd <= 0.12) return { fps: best, source: 'keytime-grid' };
      return { fps: Math.min(240, Math.max(1, Math.round(raw))), source: 'keytime-grid' };
    }
    if (customRate && customRate > 0 && customRate <= 240) return { fps: customRate, source: 'custom-frame-rate' };
    return { fps: 30, source: 'fallback-30' };
  }

  /* ---------------- ghi ---------------- */
  class W {
    constructor() { this.chunks = []; this.len = 0; }
    u8(a) { this.chunks.push(a); this.len += a.length; }
    u32(v) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); this.u8(b); }
    bytes() { const o = new Uint8Array(this.len); let p = 0; for (const c of this.chunks) { o.set(c, p); p += c.length; } return o; }
  }
  // thuộc tính: {t:'I'|'D'|'L'|'S'|'R'|'C'|'Y'|'F'|'d'|'f'|'i'|'l'|'b', v}
  const I = v => ({ t: 'I', v }), D = v => ({ t: 'D', v }), L = v => ({ t: 'L', v: BigInt(v) }), S = v => ({ t: 'S', v: String(v) }), C = v => ({ t: 'C', v }),
    Rb = v => ({ t: 'R', v }), dA = v => ({ t: 'd', v }), fA = v => ({ t: 'f', v }), iA = v => ({ t: 'i', v }), lA = v => ({ t: 'l', v }), F = v => ({ t: 'F', v });
  const enc = p => { const t = p.t;
    if (t === 'S' || t === 'R') { const b = t === 'S' ? strBytes(p.v) : p.v; const o = new Uint8Array(5 + b.length); o[0] = t.charCodeAt(0); new DataView(o.buffer).setUint32(1, b.length, true); o.set(b, 5); return o; }
    if ('dfilb'.includes(t)) { const arr = t === 'd' ? Float64Array.from(p.v) : t === 'f' ? Float32Array.from(p.v) : t === 'i' ? Int32Array.from(p.v) : t === 'l' ? BigInt64Array.from(p.v, x => BigInt(x)) : Uint8Array.from(p.v);
      const b = new Uint8Array(arr.buffer); const o = new Uint8Array(13 + b.length); const dv = new DataView(o.buffer); o[0] = t.charCodeAt(0);
      dv.setUint32(1, arr.length, true); dv.setUint32(5, 0, true); dv.setUint32(9, b.length, true); o.set(b, 13); return o; }
    const sz = { Y: 2, C: 1, I: 4, F: 4, D: 8, L: 8 }[t]; const o = new Uint8Array(1 + sz); const dv = new DataView(o.buffer); o[0] = t.charCodeAt(0);
    if (t === 'Y') dv.setInt16(1, p.v, true); else if (t === 'C') o[1] = p.v ? 1 : 0; else if (t === 'I') dv.setInt32(1, p.v, true); else if (t === 'F') dv.setFloat32(1, p.v, true);
    else if (t === 'D') dv.setFloat64(1, p.v, true); else dv.setBigInt64(1, p.v, true); return o; };
  const strBytes = s => { // "Tên\x00\x01Lớp" giữ nguyên byte 0x00 0x01
    return te.encode(s); };
  const N = (name, props = [], kids = null) => ({ name, props, kids });
  function writeNode(w, n, base) {
    const pb = n.props.map(enc); const plen = pb.reduce((s, b) => s + b.length, 0); const nb = te.encode(n.name);
    const startLen = w.len; const hdr = new Uint8Array(13 + nb.length); const dv = new DataView(hdr.buffer);
    dv.setUint32(4, n.props.length, true); dv.setUint32(8, plen, true); hdr[12] = nb.length; hdr.set(nb, 13); w.u8(hdr); pb.forEach(b => w.u8(b));
    if (n.kids) { for (const k of n.kids) writeNode(w, k, base); w.u8(new Uint8Array(13)); }
    dv.setUint32(0, base + w.len, true);   // EndOffset tuyệt đối (sửa sau khi biết độ dài)
    return startLen; }
  function serialize(topNodes) {
    const w = new W(); const hdr = new Uint8Array(27); hdr.set(te.encode(MAGIC)); hdr[21] = 0x1a; hdr[22] = 0; new DataView(hdr.buffer).setUint32(23, 7400, true); w.u8(hdr);
    for (const n of topNodes) writeNode(w, n, 0);
    w.u8(new Uint8Array(13));
    w.u8(Uint8Array.from(FOOT_ID)); const ofs = w.len; let pad = ((ofs + 15) & ~15) - ofs; if (pad === 0) pad = 16; w.u8(new Uint8Array(pad));
    w.u32(7400); w.u8(new Uint8Array(120)); w.u8(Uint8Array.from(FOOT_MAGIC));
    return w.bytes(); }
  const P = (name, type, label, flags, ...vals) => N('P', [S(name), S(type), S(label), S(flags), ...vals]);
  const P70 = (...ps) => N('Properties70', [], ps);

  /* Scene + danh sách clip → FBX nhị phân. opts: {name, withMesh, nameOf} */
  function write(sc, anims, opts = {}) {
    let nextId = 100000000 + Math.floor(Math.random() * 1000) * 1000000; const id = () => nextId++;   // id duy nhất trong file
    const objs = [], cons = []; const nameOf = opts.nameOf || (n => n.name);
    const now = new Date();
    const jset = new Set(sc.joints); const keep = new Set(); // node xuất ra: xương + tổ tiên của chúng
    for (const j of sc.joints) { let p = j; while (p != null) { keep.add(p); p = sc.nodes[p].parent; } }
    const W0 = SK.worldRest(sc); const modelId = new Map();
    const nodeIdx = SK.order(sc).filter(i => keep.has(i));
    for (const i of nodeIdx) { const n = sc.nodes[i], mid = id(); modelId.set(i, mid); const isJ = jset.has(i);
      let r = n.r; if (n.preRot) r = M.qmul(M.m32q(n.preRot), n.r);
      const e = M.m3ToFbxXYZ(M.q2m3(r)); const nm = nameOf(n);
      if (isJ) { const aid = id(); objs.push(N('NodeAttribute', [L(aid), S(nm + '\x00\x01NodeAttribute'), S('LimbNode')], [N('TypeFlags', [S('Skeleton')]), P70(P('Size', 'double', 'Number', '', D(3.3)))]));
        cons.push(['OO', aid, mid]); }
      else { const aid = id(); objs.push(N('NodeAttribute', [L(aid), S(nm + '\x00\x01NodeAttribute'), S('Null')], [N('TypeFlags', [S('Null')]), P70(P('Size', 'double', 'Number', '', D(100)), P('Look', 'enum', '', '', I(1)))])); cons.push(['OO', aid, mid]); }
      objs.push(N('Model', [L(mid), S(nm + '\x00\x01Model'), S(isJ ? 'LimbNode' : 'Null')], [N('Version', [I(232)]),
        P70(P('Lcl Translation', 'Lcl Translation', '', 'A', D(n.t[0]), D(n.t[1]), D(n.t[2])), P('Lcl Rotation', 'Lcl Rotation', '', 'A', D(e[0]), D(e[1]), D(e[2])),
          P('Lcl Scaling', 'Lcl Scaling', '', 'A', D(n.s[0]), D(n.s[1]), D(n.s[2])), P('DefaultAttributeIndex', 'int', 'Integer', '', I(0)), P('InheritType', 'enum', '', '', I(1))),
        N('MultiLayer', [I(0)]), N('MultiTake', [I(0)]), N('Shading', [C(true)]), N('Culling', [S('CullingOff')])]));
      cons.push(['OO', mid, n.parent != null && modelId.has(n.parent) ? modelId.get(n.parent) : 0]); }
    // ---- mesh + skin
    const poseNodes = []; let nGeo = 0, nMat = 0, nTex = 0, nDef = 0;
    if (opts.withMesh !== false) sc.meshes.forEach((m, mi) => {
      const gid = id(), mmid = id(), nm = (m.name || 'Mesh') + '_' + mi; nGeo++;
      const nv = m.pos.length / 3, poly = new Int32Array(m.idx.length); for (let f = 0; f < m.idx.length; f += 3) { poly[f] = m.idx[f]; poly[f + 1] = m.idx[f + 1]; poly[f + 2] = ~m.idx[f + 2]; }
      const nrmPV = new Float64Array(m.idx.length * 3); for (let k = 0; k < m.idx.length; k++) { const v = m.idx[k]; nrmPV[k * 3] = m.nrm[v * 3]; nrmPV[k * 3 + 1] = m.nrm[v * 3 + 1]; nrmPV[k * 3 + 2] = m.nrm[v * 3 + 2]; }
      const kids = [P70(), N('GeometryVersion', [I(124)]), N('Vertices', [dA(m.pos)]), N('PolygonVertexIndex', [iA(poly)]),
        N('LayerElementNormal', [I(0)], [N('Version', [I(101)]), N('Name', [S('')]), N('MappingInformationType', [S('ByPolygonVertex')]), N('ReferenceInformationType', [S('Direct')]), N('Normals', [dA(nrmPV)])])];
      const layer = [N('Version', [I(100)]), N('LayerElement', [], [N('Type', [S('LayerElementNormal')]), N('TypedIndex', [I(0)])])];
      if (m.uv) { const uv = new Float64Array(nv * 2); for (let v = 0; v < nv; v++) { uv[v * 2] = m.uv[v * 2]; uv[v * 2 + 1] = 1 - m.uv[v * 2 + 1]; }
        kids.push(N('LayerElementUV', [I(0)], [N('Version', [I(101)]), N('Name', [S('UVMap')]), N('MappingInformationType', [S('ByPolygonVertex')]), N('ReferenceInformationType', [S('IndexToDirect')]), N('UV', [dA(uv)]), N('UVIndex', [iA(m.idx)])]));
        layer.push(N('LayerElement', [], [N('Type', [S('LayerElementUV')]), N('TypedIndex', [I(0)])])); }
      kids.push(N('LayerElementMaterial', [I(0)], [N('Version', [I(101)]), N('Name', [S('')]), N('MappingInformationType', [S('AllSame')]), N('ReferenceInformationType', [S('IndexToDirect')]), N('Materials', [iA([0])])]));
      layer.push(N('LayerElement', [], [N('Type', [S('LayerElementMaterial')]), N('TypedIndex', [I(0)])]));
      kids.push(N('Layer', [I(0)], layer));
      objs.push(N('Geometry', [L(gid), S(nm + '\x00\x01Geometry'), S('Mesh')], kids));
      objs.push(N('Model', [L(mmid), S(nm + '\x00\x01Model'), S('Mesh')], [N('Version', [I(232)]), P70(P('DefaultAttributeIndex', 'int', 'Integer', '', I(0)), P('InheritType', 'enum', '', '', I(1))),
        N('MultiLayer', [I(0)]), N('MultiTake', [I(0)]), N('Shading', [C(true)]), N('Culling', [S('CullingOff')])]));
      cons.push(['OO', mmid, 0], ['OO', gid, mmid]); poseNodes.push([mmid, M.m4I()]);
      // vật liệu + texture nhúng
      const matId = id(); nMat++; const c = m.color || [0.8, 0.8, 0.8, 1];
      objs.push(N('Material', [L(matId), S(nm + '_mat\x00\x01Material'), S('')], [N('Version', [I(102)]), N('ShadingModel', [S('Phong')]), N('MultiLayer', [I(0)]),
        P70(P('DiffuseColor', 'Color', '', 'A', D(c[0]), D(c[1]), D(c[2])), P('DiffuseFactor', 'Number', '', 'A', D(1)), P('SpecularFactor', 'Number', '', 'A', D(0.1)), P('Opacity', 'Number', '', 'A', D(c[3] ?? 1)))]));
      cons.push(['OO', matId, mmid]);
      if (m.image && m.image.bytes && m.uv) { const tid = id(), vid = id(), fn = `${nm}_basecolor.${/png/.test(m.image.mime) ? 'png' : 'jpg'}`; nTex++;
        objs.push(N('Video', [L(vid), S(fn + '\x00\x01Video'), S('Clip')], [N('Type', [S('Clip')]), P70(P('Path', 'KString', 'Url', '', S(fn))), N('UseMipMap', [I(0)]), N('Filename', [S(fn)]), N('RelativeFilename', [S(fn)]), N('Content', [Rb(m.image.bytes)])]));
        objs.push(N('Texture', [L(tid), S('base_color\x00\x01Texture'), S('')], [N('Type', [S('TextureVideoClip')]), N('Version', [I(202)]), N('TextureName', [S('base_color\x00\x01Texture')]),
          N('Media', [S(fn + '\x00\x01Video')]), N('FileName', [S(fn)]), N('RelativeFilename', [S(fn)]), P70(P('UseMaterial', 'bool', '', '', I(1)))]));
        cons.push(['OO', vid, tid], ['OP', tid, matId, 'DiffuseColor']); }
      if (sc.joints.length) {
        const skid = id(); nDef++; objs.push(N('Deformer', [L(skid), S('Armature\x00\x01Deformer'), S('Skin')], [N('Version', [I(101)]), N('Link_DeformAcuracy', [D(50)])])); cons.push(['OO', skid, gid]);
        const per = sc.joints.map(() => ({ i: [], w: [] }));
        for (let v = 0; v < nv; v++) for (let c2 = 0; c2 < 4; c2++) { const w = m.wgt[v * 4 + c2]; if (w > 1e-5) { per[m.jnt[v * 4 + c2]].i.push(v); per[m.jnt[v * 4 + c2]].w.push(w); } }
        sc.joints.forEach((j, k) => { if (!per[k].i.length) return; const cid = id(); nDef++; const ibm = sc.ibm[k], link = M.m4inv(ibm);
          objs.push(N('Deformer', [L(cid), S(nameOf(sc.nodes[j]) + '\x00\x01SubDeformer'), S('Cluster')], [N('Version', [I(100)]), N('UserData', [S(''), S('')]),
            N('Indexes', [iA(per[k].i)]), N('Weights', [dA(per[k].w)]), N('Transform', [dA(ibm)]), N('TransformLink', [dA(link)]), N('TransformAssociateModel', [dA(M.m4I())])]));
          cons.push(['OO', cid, skid], ['OO', modelId.get(j), cid]); });
      }
    });
    if (poseNodes.length) { for (const j of sc.joints) poseNodes.push([modelId.get(j), M.m4inv(sc.ibm[sc.joints.indexOf(j)])]);
      const pid = id(); objs.push(N('Pose', [L(pid), S('BindPose\x00\x01Pose'), S('BindPose')], [N('Type', [S('BindPose')]), N('Version', [I(100)]), N('NbPoseNodes', [I(poseNodes.length)]),
        ...poseNodes.map(([nid, m]) => N('PoseNode', [], [N('Node', [L(nid)]), N('Matrix', [dA(m)])]))])); }
    // ---- animation
    const takes = []; let nStack = 0, nLayer = 0, nCN = 0, nCurve = 0; let tMax = 0;
    for (const an of anims) {
      const stId = id(), lyId = id(), dur = (an.n - 1) / an.fps; tMax = Math.max(tMax, dur); nStack++; nLayer++;
      const stop = BigInt(Math.round(dur * 1e6)) * TICKS / 1000000n;
      objs.push(N('AnimationStack', [L(stId), S(an.name + '\x00\x01AnimStack'), S('')], [P70(P('LocalStop', 'KTime', 'Time', '', L(stop)), P('ReferenceStop', 'KTime', 'Time', '', L(stop)))]));
      objs.push(N('AnimationLayer', [L(lyId), S(an.name + '\x00\x01AnimLayer'), S('')], []));
      cons.push(['OO', lyId, stId]);
      const kt = Array.from({ length: an.n }, (_, k) => BigInt(Math.round(k / an.fps * 1e6)) * TICKS / 1000000n);
      const curve = (vals, cnId, comp) => { const cid = id(); nCurve++;
        objs.push(N('AnimationCurve', [L(cid), S('\x00\x01AnimCurve'), S('')], [N('Default', [D(vals[0])]), N('KeyVer', [I(4008)]), N('KeyTime', [lA(kt)]), N('KeyValueFloat', [fA(vals)]),
          N('KeyAttrFlags', [iA([24836])]), N('KeyAttrDataFloat', [fA([0, 0, 0, 0])]), N('KeyAttrRefCount', [iA([an.n])])]));
        cons.push(['OP', cid, cnId, 'd|' + comp]); };
      for (const [node, tr] of an.tracks) { if (!modelId.has(node)) continue; const n = sc.nodes[node];
        if (tr.r) { const cnId = id(); nCN++; const X = [], Y = [], Z = []; let prev = null;
          for (let k = 0; k < an.n; k++) { let q = Array.from(tr.r.subarray(k * 4, k * 4 + 4)); if (n.preRot) q = M.qmul(M.m32q(n.preRot), q);
            let e = M.m3ToFbxXYZ(M.q2m3(q)); e = M.unwrapEuler(prev, e); prev = e; X.push(e[0]); Y.push(e[1]); Z.push(e[2]); }
          objs.push(N('AnimationCurveNode', [L(cnId), S('R\x00\x01AnimCurveNode'), S('')], [P70(P('d|X', 'Number', '', 'A', D(X[0])), P('d|Y', 'Number', '', 'A', D(Y[0])), P('d|Z', 'Number', '', 'A', D(Z[0])))]));
          cons.push(['OO', cnId, lyId], ['OP', cnId, modelId.get(node), 'Lcl Rotation']); curve(X, cnId, 'X'); curve(Y, cnId, 'Y'); curve(Z, cnId, 'Z'); }
        if (tr.t) { const cnId = id(); nCN++; const X = [], Y = [], Z = []; for (let k = 0; k < an.n; k++) { X.push(tr.t[k * 3]); Y.push(tr.t[k * 3 + 1]); Z.push(tr.t[k * 3 + 2]); }
          objs.push(N('AnimationCurveNode', [L(cnId), S('T\x00\x01AnimCurveNode'), S('')], [P70(P('d|X', 'Number', '', 'A', D(X[0])), P('d|Y', 'Number', '', 'A', D(Y[0])), P('d|Z', 'Number', '', 'A', D(Z[0])))]));
          cons.push(['OO', cnId, lyId], ['OP', cnId, modelId.get(node), 'Lcl Translation']); curve(X, cnId, 'X'); curve(Y, cnId, 'Y'); curve(Z, cnId, 'Z'); }
      }
      takes.push(N('Take', [S(an.name)], [N('FileName', [S(an.name + '.tak')]), N('LocalTime', [L(0), L(stop)]), N('ReferenceTime', [L(0), L(stop)])]));
    }
    const nModels = modelId.size + nGeo; const tStop = BigInt(Math.round(tMax * 1e6)) * TICKS / 1000000n;
    const ts = N('CreationTimeStamp', [], [N('Version', [I(1000)]), N('Year', [I(now.getFullYear())]), N('Month', [I(now.getMonth() + 1)]), N('Day', [I(now.getDate())]),
      N('Hour', [I(now.getHours())]), N('Minute', [I(now.getMinutes())]), N('Second', [I(now.getSeconds())]), N('Millisecond', [I(now.getMilliseconds())])]);
    const creator = 'bvh.html mocap exporter (FBX 7.4 binary)';
    const tmplNode = N('PropertyTemplate', [S('FbxNode')], [P70(P('Lcl Translation', 'Lcl Translation', '', 'A', D(0), D(0), D(0)), P('Lcl Rotation', 'Lcl Rotation', '', 'A', D(0), D(0), D(0)),
      P('Lcl Scaling', 'Lcl Scaling', '', 'A', D(1), D(1), D(1)), P('RotationOrder', 'enum', '', '', I(0)), P('InheritType', 'enum', '', '', I(0)), P('PreRotation', 'Vector3D', 'Vector', '', D(0), D(0), D(0)),
      P('PostRotation', 'Vector3D', 'Vector', '', D(0), D(0), D(0)), P('RotationActive', 'bool', '', '', I(0)), P('Visibility', 'Visibility', '', 'A', D(1)))]);
    const defs = [['GlobalSettings', 1], ['NodeAttribute', modelId.size], ['Geometry', nGeo], ['Model', nModels], ['Pose', poseNodes.length ? 1 : 0], ['Deformer', nDef], ['Material', nMat],
      ['Texture', nTex], ['Video', nTex], ['AnimationStack', nStack], ['AnimationLayer', nLayer], ['AnimationCurveNode', nCN], ['AnimationCurve', nCurve]].filter(x => x[1] > 0);
    const top = [
      N('FBXHeaderExtension', [], [N('FBXHeaderVersion', [I(1003)]), N('FBXVersion', [I(7400)]), N('EncryptionType', [I(0)]), ts, N('Creator', [S(creator)]),
        N('SceneInfo', [S('GlobalInfo\x00\x01SceneInfo'), S('UserData')], [N('Type', [S('UserData')]), N('Version', [I(100)]),
          N('MetaData', [], [N('Version', [I(100)]), N('Title', [S(opts.name || '')]), N('Subject', [S('')]), N('Author', [S('')]), N('Keywords', [S('mocap')]), N('Revision', [S('')]), N('Comment', [S('')])]),
          P70(P('DocumentUrl', 'KString', 'Url', '', S('/export.fbx')), P('SrcDocumentUrl', 'KString', 'Url', '', S('/export.fbx')), P('Original', 'Compound', '', ''),
            P('Original|ApplicationVendor', 'KString', '', '', S('bvh.html')), P('Original|ApplicationName', 'KString', '', '', S('bvh.html')), P('Original|ApplicationVersion', 'KString', '', '', S('1.0')))])]),
      N('FileId', [Rb(Uint8Array.from([0x28, 0xb3, 0x2a, 0xeb, 0xb6, 0x24, 0xcc, 0xc2, 0xbf, 0xc8, 0xb0, 0x2a, 0xa9, 0x2b, 0xfc, 0xf1]))]),
      N('CreationTime', [S('1970-01-01 10:00:00:000')]), N('Creator', [S(creator)]),
      N('GlobalSettings', [], [N('Version', [I(1000)]), P70(P('UpAxis', 'int', 'Integer', '', I(1)), P('UpAxisSign', 'int', 'Integer', '', I(1)), P('FrontAxis', 'int', 'Integer', '', I(2)),
        P('FrontAxisSign', 'int', 'Integer', '', I(1)), P('CoordAxis', 'int', 'Integer', '', I(0)), P('CoordAxisSign', 'int', 'Integer', '', I(1)), P('OriginalUpAxis', 'int', 'Integer', '', I(1)),
        P('OriginalUpAxisSign', 'int', 'Integer', '', I(1)), P('UnitScaleFactor', 'double', 'Number', '', D(100)), P('OriginalUnitScaleFactor', 'double', 'Number', '', D(100)),
        P('AmbientColor', 'ColorRGB', 'Color', '', D(0), D(0), D(0)), P('DefaultCamera', 'KString', '', '', S('Producer Perspective')), P('TimeMode', 'enum', '', '', I(6)),
        P('TimeSpanStart', 'KTime', 'Time', '', L(0)), P('TimeSpanStop', 'KTime', 'Time', '', L(tStop)), P('CustomFrameRate', 'double', 'Number', '', D(anims[0] ? anims[0].fps : 30)))]),
      N('Documents', [], [N('Count', [I(1)]), N('Document', [L(id()), S('Scene'), S('Scene')], [P70(P('SourceObject', 'object', '', ''), P('ActiveAnimStackName', 'KString', '', '', S(anims[0] ? anims[0].name : ''))), N('RootNode', [L(0)])])]),
      N('References', [], []),
      N('Definitions', [], [N('Version', [I(100)]), N('Count', [I(defs.reduce((s, x) => s + x[1], 0))]), ...defs.map(([t, n]) => N('ObjectType', [S(t)], t === 'Model' ? [N('Count', [I(n)]), tmplNode] : [N('Count', [I(n)])]))]),
      N('Objects', [], objs),
      N('Connections', [], cons.map(c => N('C', [S(c[0]), L(c[1]), L(c[2]), ...(c[3] ? [S(c[3])] : [])]))),
      N('Takes', [], [N('Current', [S(anims[0] ? anims[0].name : '')]), ...takes]),
    ];
    return serialize(top);
  }
  return { parse, parseTree, write, TICKS, child, childs, props70 };
})();
