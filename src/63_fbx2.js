"use strict";
/* ===================================================================================
   63_fbx2.js — Đội C (v8): FBX NÂNG CAO — parser FBX ASCII + phân loại tổ hợp + độ bền import
   • (a) PARSER FBX ASCII: đọc file .fbx dạng văn bản thành đúng cấu trúc {version, top}
     mà FBX.parseTree (05_fbx.js) trả về — node {name, props, kids}; props là số /
     chuỗi / boolean / TypedArray — để tái dùng nguyên code dựng scene của FBX.parse
     sau khi nối theo INTEGRATION-C.md (a). Hỗ trợ: Objects/Model (hierarchy cha-con),
     Geometry (Vertices, PolygonVertexIndex, LayerElementNormal, LayerElementUV),
     Deformer/Cluster (skin + weights), AnimationCurve/AnimationCurveNode/AnimationStack.
     File ASCII chỉ có mesh vẫn ra scene mesh-only (qua FBX.parse sau khi nối).
     Cú pháp lạ → lỗi tiếng Việt ghi rõ dòng + khối, không crash.
   • (b) PHÂN LOẠI TỔ HỢP classify(sc) — dùng cho cả FBX lẫn GLB (scene đã parse):
     mesh-only / bones-no-skin / anim-no-skin / full / rig-only / empty, kèm số lượng
     mesh/xương/đỉnh/tam giác/clip để UI báo "đã nhận được gì".
     describeTree(tree) làm việc tương tự trên cây ASCII chưa dựng scene.
   • (c) ĐỘ BỀN: lịch sử import trong bộ nhớ (chỉ thông tin — tên, dung lượng, thời
     gian, loại tổ hợp, kết quả; KHÔNG lưu file binary, KHÔNG đụng localStorage);
     phát hiện nhập trùng file (tên + dung lượng + hash FNV-1a) → cảnh báo, không chặn;
     kiểm tra dung lượng trước khi đọc (chung giới hạn 50 MB với IMPORT.MAX_BYTES).
   • Chạy độc lập: không cần DOM, không cần MONK_GLB_B64. Test nhóm "AL" ở runTests.
   =================================================================================== */
const FBX2 = (() => {
  const MAX_BYTES = 50 * 1024 * 1024;   // 50 MB — cùng giới hạn với IMPORT.MAX_BYTES (36)
  const MAX_MB = 50;
  const td = new TextDecoder();
  const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  // Mảng số nguyên trong FBX ASCII (còn lại dùng Float64Array — xem parseArray).
  const INT_ARRAYS = new Set(['PolygonVertexIndex', 'Indexes', 'UVIndex', 'NormalsIndex', 'Edges', 'Materials', 'KeyAttrRefCount', 'KeyAttrFlags']);

  const child = (n, name) => n && n.kids.find(k => k.name === name);
  const childs = (n, name) => n ? n.kids.filter(k => k.name === name) : [];

  /* ---------------- nhận diện định dạng ---------------- */
  function toBytes(buf) {
    // Duck-typing thay vì instanceof để nhận cả buffer khác realm (vd. harness node)
    if (buf instanceof Uint8Array) return buf;
    if (buf != null && typeof buf.byteLength === 'number') {
      if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(buf)) return new Uint8Array(buf.buffer, buf.byteOffset || 0, buf.byteLength);
      return new Uint8Array(buf); // ArrayBuffer (cùng/khác realm đều được)
    }
    throw new Error('FBX2: đầu vào phải là ArrayBuffer, Uint8Array hoặc chuỗi văn bản.');
  }
  function detectFormat(buf) {
    if (typeof buf === 'string') {
      if (buf.startsWith('Kaydara FBX Binary')) return 'binary';
      return buf.includes('FBXHeaderExtension') ? 'ascii' : 'unknown';
    }
    const u8 = toBytes(buf);
    if (td.decode(u8.subarray(0, 23)).startsWith('Kaydara FBX Binary')) return 'binary';
    // ASCII: khối FBXHeaderExtension nằm trong ~64 KB đầu (đủ cho header)
    if (td.decode(u8.subarray(0, Math.min(u8.length, 65536))).includes('FBXHeaderExtension')) return 'ascii';
    return 'unknown';
  }
  const isAscii = buf => detectFormat(buf) === 'ascii';

  /* ---------------- tokenizer FBX ASCII ----------------
     Token: {t: 'word'|'str'|'nl'|':'|','|'{'|'}'|'*', v, line}.
     ';' là chú thích tới cuối dòng. Chuỗi "..." giữ nguyên nội dung (kể cả dấu
     ':', ',', '{', '}' bên trong). Số, tên nút, Y/N đều là 'word'. */
  function tokenize(text) {
    const toks = []; let line = 1, i = 0; const n = text.length;
    const errAt = (ln, msg) => { throw new Error(`FBX ASCII lỗi cú pháp tại dòng ${ln}: ${msg}`); };
    while (i < n) {
      const ch = text[i];
      if (ch === '\n') { toks.push({ t: 'nl', v: '\n', line }); line++; i++; continue; }
      if (ch === ' ' || ch === '\t' || ch === '\r') { i++; continue; }
      if (ch === ';') { while (i < n && text[i] !== '\n') i++; continue; }
      if (ch === '"') {
        const startLine = line; let s = ''; i++; let closed = false;
        while (i < n) {
          const c = text[i];
          if (c === '"') { closed = true; i++; break; }
          if (c === '\\' && i + 1 < n) { const e = text[i + 1]; if (e === 'n') s += '\n'; else if (e === 't') s += '\t'; else s += e; i += 2; continue; }
          if (c === '\n') line++;
          s += c; i++;
        }
        if (!closed) errAt(startLine, 'chuỗi văn bản mở bằng dấu " nhưng không có dấu " đóng — file có thể bị cắt dở');
        toks.push({ t: 'str', v: s, line: startLine }); continue;
      }
      if (ch === ':' || ch === ',' || ch === '{' || ch === '}' || ch === '*') { toks.push({ t: ch, v: ch, line }); i++; continue; }
      let j = i;
      while (j < n) { const c = text[j]; if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '"' || c === ':' || c === ',' || c === '{' || c === '}' || c === '*' || c === ';') break; j++; }
      if (j === i) errAt(line, `ký tự lạ "${ch}"`);
      toks.push({ t: 'word', v: text.slice(i, j), line }); i = j;
    }
    return toks;
  }

  /* ---------------- parser FBX ASCII → {version, top} ----------------
     Đúng hình dạng FBX.parseTree trả về: top là mảng node {name, props, kids}.
     Quy ước props theo FBX.parse (05): id kiểu Number (Number(BigInt) ở bản nhị phân
     làm tròn y hệt), Vertices/Normals/UV/Weights/Transform/KeyTime/KeyValueFloat là
     Float64Array, PolygonVertexIndex/Indexes/UVIndex/NormalsIndex là Int32Array,
     P: [tên, kiểu, nhãn, cờ, ...giá trị], C: ["OO"|"OP", src, dst, (tên thuộc tính)].
     Mảng "*N { a: ... }" có thể trải nhiều dòng; số lượng khai báo phải khớp số
     giá trị đọc được (lệch = file cắt dở → báo lỗi). */
  function parseAsciiText(text) {
    const toks = tokenize(text);
    let p = 0;
    const path = [];   // tên các khối đang mở — để báo lỗi ghi rõ vị trí
    const pathStr = () => path.length ? '"' + path.join('" → "') + '"' : 'cấp cao nhất';
    const fail = (msg, tok) => { const ln = tok ? tok.line : (toks[p] ? toks[p].line : 1); throw new Error(`FBX ASCII lỗi cú pháp tại dòng ${ln} (khối ${pathStr()}): ${msg}`); };
    const skipNL = () => { while (toks[p] && toks[p].t === 'nl') p++; };
    const toValue = tok => {
      if (tok.t === 'str') return tok.v;
      const v = tok.v;
      if (NUM_RE.test(v)) return Number(v);
      if (v === 'Y') return true;
      if (v === 'N') return false;
      return v;
    };
    function parseArray(nodeName, nodeLine) {
      p++; // '*'
      const cntTok = toks[p];
      if (!cntTok || cntTok.t !== 'word' || !/^\d+$/.test(cntTok.v)) fail(`sau dấu "*" của mảng "${nodeName}" phải là số lượng phần tử (vd. *24)`, cntTok);
      const count = parseInt(cntTok.v, 10); p++;
      skipNL();
      const open = toks[p];
      if (!open || open.t !== '{') fail(`mảng "${nodeName}" thiếu dấu "{" sau *${count}`, open);
      p++;
      skipNL();
      const aTok = toks[p];
      if (!aTok || aTok.t !== 'word' || aTok.v !== 'a') fail(`mảng "${nodeName}" thiếu dòng "a:" chứa các giá trị`, aTok);
      p++;
      const colon = toks[p];
      if (!colon || colon.t !== ':') fail(`mảng "${nodeName}" thiếu dấu ":" sau "a"`, colon);
      p++;
      const vals = [];
      for (;;) {
        const tk = toks[p];
        if (!tk) fail(`mảng "${nodeName}" (mở tại dòng ${nodeLine}) chưa đóng — thiếu dấu "}"`, toks[toks.length - 1]);
        if (tk.t === '}') { p++; break; }
        if (tk.t === 'nl' || tk.t === ',') { p++; continue; }
        if (tk.t === 'word' || tk.t === 'str') { vals.push(toValue(tk)); p++; continue; }
        fail(`ký tự lạ "${tk.v}" trong mảng "${nodeName}"`, tk);
      }
      if (vals.length !== count) fail(`mảng "${nodeName}" khai báo *${count} nhưng chỉ đọc được ${vals.length} giá trị — file có thể bị cắt dở`, toks[p - 1]);
      if (vals.some(v => typeof v !== 'number')) return vals;
      return INT_ARRAYS.has(nodeName) ? Int32Array.from(vals) : Float64Array.from(vals);
    }
    function parseNode() {
      const nameTok = toks[p]; p++;
      const name = nameTok.v, nameLine = nameTok.line;
      const colon = toks[p];
      if (!colon || colon.t !== ':') fail(`thiếu dấu ":" sau tên nút "${name}"`, colon);
      p++;
      const props = []; let kids = [];
      skipNL();
      for (;;) {
        const tk = toks[p];
        if (!tk) break; // hết file: nút lá ở cuối file, hợp lệ
        if (tk.t === '{') { p++; path.push(name); kids = parseNodes(true, name, nameLine); break; }
        if (tk.t === '}') break; // '}' này đóng khối cha — không ăn, để vòng ngoài xử lý
        if (tk.t === 'nl') {
          // nhìn trước qua các dòng trống: nếu gặp '{' thì nút có con mở ở dòng sau
          let j = p; while (toks[j] && toks[j].t === 'nl') j++;
          if (toks[j] && toks[j].t === '{') { p = j; continue; }
          p = j; break;
        }
        if (tk.t === ',') { p++; skipNL(); continue; }
        if (tk.t === '*') { props.push(parseArray(name, nameLine)); continue; }
        if (tk.t === 'word' || tk.t === 'str') { props.push(toValue(tk)); p++; continue; }
        fail(`ký tự lạ "${tk.v}" sau nút "${name}"`, tk);
      }
      return { name, props, kids };
    }
    function parseNodes(inBlock, blockName, blockLine) {
      const out = [];
      for (;;) {
        skipNL();
        const tk = toks[p];
        if (!tk) {
          if (inBlock) throw new Error(`FBX ASCII lỗi cú pháp tại dòng ${blockLine} (khối "${path.join(' → ')}"): thiếu dấu "}" đóng khối "${blockName}" (mở tại dòng ${blockLine}) — file có thể bị cắt dở`);
          return out;
        }
        if (tk.t === '}') { p++; path.pop(); return out; }
        if (tk.t !== 'word') fail(`ký tự lạ "${tk.v}" — ở đây phải là tên một nút (vd. Objects, Model, Geometry)`, tk);
        out.push(parseNode());
      }
    }
    const top = parseNodes(false, '', 0);
    if (!top.some(n => n.name === 'FBXHeaderExtension')) {
      throw new Error('Không phải file FBX ASCII: thiếu khối "FBXHeaderExtension" ở đầu file — hãy kiểm tra lại file (có thể là file .fbx nhị phân, file .glb, hoặc file đã bị cắt dở).');
    }
    let version = 7400;
    const he = top.find(n => n.name === 'FBXHeaderExtension');
    const fv = he && child(he, 'FBXVersion');
    if (fv && typeof fv.props[0] === 'number') version = fv.props[0];
    return { version, top };
  }

  function parseAscii(buf) {
    const fmt = detectFormat(buf);
    if (fmt === 'binary') throw new Error('Đây là file FBX nhị phân (Binary) — dùng FBX.parse để đọc, không dùng FBX2.parseAscii (chỉ đọc FBX dạng văn bản ASCII).');
    if (fmt === 'unknown') throw new Error('Không phải file FBX ASCII: không thấy khối "FBXHeaderExtension" ở đầu file — hãy kiểm tra lại file (có thể là file .fbx nhị phân, file .glb, hoặc file đã bị cắt dở).');
    const text = typeof buf === 'string' ? buf : td.decode(toBytes(buf));
    return parseAsciiText(text);
  }

  /* ---------------- phân loại tổ hợp ---------------- */
  const KIND_VI = {
    'mesh-only': 'Chỉ mesh (không xương)',
    'bones-no-skin': 'Có xương, không da (skin)',
    'anim-no-skin': 'Có animation, không da (skin)',
    'full': 'Đủ mesh + xương + da',
    'rig-only': 'Chỉ rig (xương, không mesh)',
    'empty': 'Rỗng (không mesh, không xương, không clip)',
  };
  function kindOf(o) {
    const mesh = o.mesh | 0, joints = o.joints | 0, clips = o.clips | 0, skinned = !!o.skinned;
    if (!mesh && !joints && !clips) return 'empty';
    if (mesh > 0 && joints > 0 && skinned) return 'full';
    if (clips > 0 && !skinned) return 'anim-no-skin';
    if (mesh > 0 && joints > 0) return 'bones-no-skin';
    if (joints > 0) return 'rig-only';
    if (mesh > 0) return 'mesh-only';
    return clips > 0 ? 'anim-no-skin' : 'empty';
  }
  // Mesh có da thật không? GLB: mesh gắn cứng vào xương tổ tiên có rigidTo >= 0
  // (03_gltf.js); FBX.parse (05) và GLB đều điền weight dự phòng [1,0,0,0] vào 1
  // xương duy nhất cho mesh không skin, nên chỉ tính là skin khi có ≥ 2 xương
  // khác nhau được dùng, hoặc có đỉnh nhận ≥ 2 ảnh hưởng. Giới hạn đã biết:
  // mesh skin thật vào đúng 1 xương duy nhất sẽ bị xếp là "không da".
  function meshSkinned(m) {
    if (!m || !m.pos || !m.pos.length) return false;
    if (m.rigidTo != null && m.rigidTo >= 0) return false;
    const J = m.jnt, W = m.wgt; if (!J || !W) return false;
    const seen = new Set(); let multi = false;
    const nv = m.pos.length / 3;
    for (let v = 0; v < nv; v++) {
      let inf = 0;
      for (let c = 0; c < 4; c++) { const w = W[v * 4 + c]; if (w > 0.01) { inf++; seen.add(J[v * 4 + c]); } }
      if (inf >= 2) multi = true;
    }
    return seen.size > 1 || multi;
  }
  // Phân loại 1 scene đã parse (FBX.parse / GLTF.parse đều dùng được).
  function classify(sc) {
    const meshes = (sc && sc.meshes) || [];
    let verts = 0, tris = 0, skinnedMeshes = 0;
    for (const m of meshes) {
      verts += m.pos ? m.pos.length / 3 : 0;
      tris += m.idx ? m.idx.length / 3 : 0;
      if (meshSkinned(m)) skinnedMeshes++;
    }
    const out = {
      mesh: meshes.length, joints: sc && sc.joints ? sc.joints.length : 0,
      verts, tris, skinned: skinnedMeshes > 0, skinnedMeshes,
      clips: sc && sc.anims ? sc.anims.length : 0,
    };
    out.kind = kindOf(out);
    out.kindVi = KIND_VI[out.kind];
    return out;
  }
  // Đếm tổ hợp trên cây ASCII chưa dựng scene (dùng cho UI trước khi nối 05_fbx.js).
  function describeTree(tree) {
    const T = {};
    for (const n of tree.top) T[n.name] = n;
    const objs = T.Objects ? T.Objects.kids : [];
    const byId = new Map(objs.map(o => [Number(o.props[0]), o]));
    const kidsOf = new Map();
    for (const c of (T.Connections ? T.Connections.kids : [])) {
      if (c.name !== 'C') continue;
      const dst = Number(c.props[2]);
      if (!kidsOf.has(dst)) kidsOf.set(dst, []);
      kidsOf.get(dst).push(Number(c.props[1]));
    }
    const models = objs.filter(o => o.name === 'Model');
    const geos = objs.filter(o => o.name === 'Geometry' && o.props[2] === 'Mesh');
    let verts = 0, tris = 0;
    for (const g of geos) {
      const V = child(g, 'Vertices');
      if (V && V.props[0]) verts += V.props[0].length / 3;
      const PVI = child(g, 'PolygonVertexIndex');
      if (PVI && PVI.props[0]) {
        let len = 0;
        for (const v of PVI.props[0]) { len++; if (v < 0) { tris += Math.max(0, len - 2); len = 0; } }
      }
    }
    const jointIds = new Set();
    for (const m of models) if (m.props[2] === 'LimbNode' || m.props[2] === 'Root') jointIds.add(Number(m.props[0]));
    for (const o of objs) {
      if (o.name !== 'Deformer' || o.props[2] !== 'Cluster') continue;
      for (const id of (kidsOf.get(Number(o.props[0])) || [])) {
        const b = byId.get(id);
        if (b && b.name === 'Model') jointIds.add(id);
      }
    }
    let skinned = false;
    for (const o of objs) {
      if (o.name !== 'Deformer' || o.props[2] !== 'Skin') continue;
      for (const cid of (kidsOf.get(Number(o.props[0])) || [])) {
        const cl = byId.get(cid);
        if (!cl || cl.name !== 'Deformer' || cl.props[2] !== 'Cluster') continue;
        const I = child(cl, 'Indexes'), W = child(cl, 'Weights');
        if (I && W && I.props[0] && I.props[0].length && W.props[0] && W.props[0].length) skinned = true;
      }
    }
    const out = {
      mesh: geos.length, joints: jointIds.size, verts, tris, skinned,
      clips: objs.filter(o => o.name === 'AnimationStack').length,
      models: models.length, geometries: geos.length,
    };
    out.kind = kindOf(out);
    out.kindVi = KIND_VI[out.kind];
    return out;
  }

  /* ---------------- độ bền: hash, kiểm tra dung lượng, lịch sử ---------------- */
  // FNV-1a 32-bit — đủ để phát hiện nhập trùng file, rẻ trên điện thoại.
  function hashBuffer(buf) {
    const u8 = toBytes(buf);
    let h = 0x811c9dc5;
    for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function checkSize(size, maxBytes) {
    const max = maxBytes || MAX_BYTES;
    if (size > max) throw new Error(`File nặng ${(size / 1048576).toFixed(1)} MB, vượt giới hạn ${MAX_MB} MB trên điện thoại — hãy tối ưu/giảm dung lượng rồi nhập lại.`);
    return { ok: true, maxBytes: max };
  }
  // Lịch sử CHỈ TRONG BỘ NHỚ: tên, dung lượng, thời gian, loại tổ hợp, kết quả.
  // Không lưu file binary, không ghi localStorage (file import có thể tới 50 MB).
  const history = [];
  function timeVi(d) {
    try { return d.toLocaleString('vi-VN', { hour12: false }); }
    catch (e) { return d.toISOString(); }
  }
  function addHistory(e) {
    const now = new Date();
    const ent = {
      name: e.name || '', size: e.size | 0, hash: e.hash || '',
      time: now.toISOString(), timeVi: timeVi(now),
      kind: e.kind || '', kindVi: e.kindVi || (KIND_VI[e.kind] || ''),
      mesh: e.mesh | 0, joints: e.joints | 0, verts: e.verts | 0, tris: e.tris | 0,
      skinned: !!e.skinned, clips: e.clips | 0,
      result: e.result || 'ok', error: e.error || '',
    };
    history.push(ent);
    return ent;
  }
  function listHistory() { return history.slice(); }
  function removeHistory(i) {
    if (i < 0 || i >= history.length) return null;
    return history.splice(i, 1)[0];
  }
  function clearHistory() { history.length = 0; }
  function findDuplicate(name, size, hash) {
    return history.find(e => e.name === name && e.size === size && e.hash === hash) || null;
  }

  /* ---------------- kiểm thử nhóm "AL" ---------------- */
  const CUBE_ASCII = [
    '; FBX 7.4.0 project file',
    'FBXHeaderExtension:  {',
    '    FBXHeaderVersion: 1003',
    '    FBXVersion: 7400',
    '    Creator: "FBX2 test"',
    '}',
    'GlobalSettings:  {',
    '    Version: 1000',
    '    Properties70:  {',
    '        P: "UpAxis", "int", "Integer", "", 1',
    '        P: "UpAxisSign", "int", "Integer", "", 1',
    '        P: "FrontAxis", "int", "Integer", "", 2',
    '        P: "FrontAxisSign", "int", "Integer", "", 1',
    '        P: "CoordAxis", "int", "Integer", "", 0',
    '        P: "CoordAxisSign", "int", "Integer", "", 1',
    '        P: "UnitScaleFactor", "double", "Number", "", 100',
    '        P: "OriginalUnitScaleFactor", "double", "Number", "", 100',
    '    }',
    '}',
    'Documents:  {',
    '    Count: 1',
    '    Document: 1000, "Scene", "Scene" {',
    '        Properties70:  {',
    '            P: "SourceObject", "object", "", ""',
    '            P: "ActiveAnimStackName", "KString", "", "", ""',
    '        }',
    '        RootNode: 0',
    '    }',
    '}',
    'Definitions:  {',
    '    Version: 100',
    '    Count: 2',
    '    ObjectType: "Model" {',
    '        Count: 1',
    '        PropertyTemplate: "FbxNode" {',
    '            Properties70:  {',
    '                P: "Lcl Translation", "Lcl Translation", "", "A", 0, 0, 0',
    '                P: "Lcl Rotation", "Lcl Rotation", "", "A", 0, 0, 0',
    '                P: "Lcl Scaling", "Lcl Scaling", "", "A", 1, 1, 1',
    '            }',
    '        }',
    '    }',
    '    ObjectType: "Geometry" {',
    '        Count: 1',
    '    }',
    '}',
    'Objects:  {',
    '    Model: 1001, "Model::Cube", "Mesh" {',
    '        Version: 232',
    '        Properties70:  {',
    '            P: "Lcl Translation", "Lcl Translation", "", "A", 0, 0, 0',
    '            P: "Lcl Rotation", "Lcl Rotation", "", "A", 0, 0, 0',
    '            P: "Lcl Scaling", "Lcl Scaling", "", "A", 1, 1, 1',
    '        }',
    '        Shading: Y',
    '        Culling: "CullingOff"',
    '    }',
    '    Geometry: 1002, "Geometry::Cube", "Mesh" {',
    '        Vertices: *24 {',
    '            a: -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5',
    '        }',
    '        PolygonVertexIndex: *24 {',
    '            a: 0, 1, 2, -4, 5, 4, 7, -7, 1, 5, 6, -3, 4, 0, 3, -8, 3, 2, 6, -8, 4, 5, 1, -1',
    '        }',
    '        LayerElementNormal: 0 {',
    '            Version: 101',
    '            Name: ""',
    '            MappingInformationType: "ByPolygonVertex"',
    '            ReferenceInformationType: "Direct"',
    '            Normals: *72 {',
    '                a: 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0',
    '            }',
    '        }',
    '        LayerElementUV: 0 {',
    '            Version: 101',
    '            Name: "UVMap"',
    '            MappingInformationType: "ByPolygonVertex"',
    '            ReferenceInformationType: "IndexToDirect"',
    '            UV: *8 {',
    '                a: 0, 0, 1, 0, 1, 1, 0, 1',
    '            }',
    '            UVIndex: *24 {',
    '                a: 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3',
    '            }',
    '        }',
    '        Layer: 0 {',
    '            Version: 100',
    '            LayerElement:  {',
    '                Type: "LayerElementNormal"',
    '                TypedIndex: 0',
    '            }',
    '            LayerElement:  {',
    '                Type: "LayerElementUV"',
    '                TypedIndex: 0',
    '            }',
    '        }',
    '    }',
    '}',
    'Connections:  {',
    '    C: "OO", 1002, 1001',
    '    C: "OO", 1001, 0',
    '}',
    'Takes:  {',
    '    Current: ""',
    '}',
  ].join('\n');

  // Dựng scene TỐI THIỂU từ cây ASCII chỉ để kiểm classify() — KHÔNG thay code dựng
  // scene của FBX.parse (05_fbx.js); scene thật phải đi qua FBX.parse sau khi nối (a).
  function liteSceneFromTree(tree) {
    const T = {};
    for (const n of tree.top) T[n.name] = n;
    const sc = SK.newScene('fbx-ascii-test'); sc.source = 'fbx';
    const gs = T.GlobalSettings ? FBX.props70(T.GlobalSettings) : {};
    const usf = (gs.UnitScaleFactor && gs.UnitScaleFactor[0]) || 1, toM = usf / 100;
    for (const g of ((T.Objects ? T.Objects.kids : []).filter(o => o.name === 'Geometry' && o.props[2] === 'Mesh'))) {
      const V = FBX.child(g, 'Vertices'), PVI = FBX.child(g, 'PolygonVertexIndex');
      if (!V || !PVI) continue;
      const v = V.props[0], pvi = PVI.props[0];
      const pos = new Float32Array(v.length);
      for (let i = 0; i < v.length; i++) pos[i] = v[i] * toM;
      const idx = []; let poly = [];
      for (let k = 0; k < pvi.length; k++) {
        let cp = pvi[k]; const end = cp < 0; if (end) cp = ~cp; poly.push(cp);
        if (end) { for (let q = 1; q + 1 < poly.length; q++) idx.push(poly[0], poly[q], poly[q + 1]); poly = []; }
      }
      const nv = v.length / 3;
      const mesh = { name: String(g.props[1]).split('::').pop(), pos, nrm: new Float32Array(v.length), uv: null,
        jnt: new Uint16Array(nv * 4), wgt: new Float32Array(nv * 4), idx: new Uint32Array(idx) };
      for (let i = 0; i < nv; i++) mesh.wgt[i * 4] = 1;
      sc.meshes.push(mesh);
    }
    return sc;
  }
  function mkScene(o) {
    const sc = SK.newScene('al-test'); sc.source = 'fbx';
    const nv = o.verts || 0;
    for (let m = 0; m < (o.meshes || 0); m++) {
      const jnt = new Uint16Array(nv * 4), wgt = new Float32Array(nv * 4);
      for (let v = 0; v < nv; v++) {
        if (o.skinned) { jnt[v * 4] = 0; jnt[v * 4 + 1] = 1; wgt[v * 4] = 0.6; wgt[v * 4 + 1] = 0.4; }
        else { jnt[v * 4] = 0; wgt[v * 4] = 1; }
      }
      sc.meshes.push({ name: 'm' + m, pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), uv: null, jnt, wgt, idx: new Uint32Array(36) });
    }
    for (let j = 0; j < (o.joints || 0); j++) {
      sc.nodes.push({ name: 'Bone' + j, type: 'LimbNode', parent: j > 0 ? 0 : null, children: [], t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
      sc.joints.push(j);
    }
    for (let c = 0; c < (o.clips || 0); c++) sc.anims.push({ name: 'Clip' + c, fps: 30, n: 31, tracks: new Map() });
    return sc;
  }

  async function runTests(rows, row) {
    const saved = listHistory();
    clearHistory();
    const t0 = rows.length;
    const enc = new TextEncoder();
    try {
      // (1) parse ASCII FBX tối thiểu: 1 Model + 1 Geometry, 8 đỉnh, 12 tam giác
      try {
        const tree = parseAsciiText(CUBE_ASCII);
        const d = describeTree(tree);
        const ok = tree.version === 7400 && d.mesh === 1 && d.verts === 8 && d.tris === 12 && d.joints === 0 && !d.skinned && d.clips === 0 && d.kind === 'mesh-only';
        rows.push(row('AL', 'FBX ASCII · hộp tối thiểu: 1 mesh, 8 đỉnh, 12 tam giác, 0 xương, loại mesh-only',
          ok ? 'PASS' : 'FAIL', `FBX ${tree.version} · ${d.mesh} mesh · ${d.verts} đỉnh · ${d.tris} tam giác · ${d.joints} xương · ${d.kind}`,
          `parser trả đúng cấu trúc {version, top} của FBX.parseTree; ${d.models} Model · ${d.geometries} Geometry`));
      } catch (e) { rows.push(row('AL', 'FBX ASCII · hộp tối thiểu: 1 mesh, 8 đỉnh, 12 tam giác, 0 xương, loại mesh-only', 'FAIL', e.message)); }
      // (1b) cây ASCII tương thích FBX.parse + classify trên scene tối thiểu
      if (typeof FBX === 'undefined' || typeof SK === 'undefined') {
        rows.push(row('AL', 'FBX ASCII · cây tương thích FBX.parse + classify mesh-only', 'INFO', 'chưa có FBX/SK — bỏ qua kiểm tương thích', 'chạy trong trang bvh.html sẽ có đủ module'));
      } else {
        try {
          const tree = parseAsciiText(CUBE_ASCII);
          const T = {}; for (const n of tree.top) T[n.name] = n;
          const geo = (T.Objects.kids.filter(o => o.name === 'Geometry'))[0];
          const model = (T.Objects.kids.filter(o => o.name === 'Model'))[0];
          const V = FBX.child(geo, 'Vertices'), PVI = FBX.child(geo, 'PolygonVertexIndex');
          const P = FBX.props70(model);
          const compat = V && V.props[0].length === 24 && PVI && PVI.props[0].length === 24
            && P['Lcl Translation'] && P['Lcl Translation'][0] === 0 && P['Lcl Translation'][1] === 0 && P['Lcl Translation'][2] === 0
            && V.props[0] instanceof Float64Array && PVI.props[0] instanceof Int32Array;
          const c = classify(liteSceneFromTree(tree));
          const ok = compat && c.kind === 'mesh-only' && c.mesh === 1 && c.verts === 8 && c.tris === 12 && c.joints === 0;
          rows.push(row('AL', 'FBX ASCII · cây tương thích FBX.parse (FBX.child/props70 đọc được) + classify mesh-only',
            ok ? 'PASS' : 'FAIL', `Vertices ${V ? V.props[0].length : '?'} · PVI ${PVI ? PVI.props[0].length : '?'} · classify: ${c.kind} ${c.mesh} mesh/${c.verts} đỉnh/${c.tris} tam giác`,
            'scene tối thiểu dựng từ cây chỉ để kiểm classify; scene thật qua FBX.parse sau khi nối INTEGRATION-C.md (a)'));
        } catch (e) { rows.push(row('AL', 'FBX ASCII · cây tương thích FBX.parse (FBX.child/props70 đọc được) + classify mesh-only', 'FAIL', e.message)); }
      }
      // (2) classify đúng cả 6 tổ hợp trên scene tổng hợp
      const combos = [
        [{ meshes: 1, verts: 8, joints: 0, clips: 0 }, 'mesh-only', '1 mesh · 0 xương · 8 đỉnh · 12 tam giác · 0 clip'],
        [{ meshes: 1, verts: 8, joints: 2, clips: 0 }, 'bones-no-skin', '1 mesh · 2 xương · 8 đỉnh · 12 tam giác · 0 clip · không da'],
        [{ meshes: 1, verts: 8, joints: 2, clips: 1 }, 'anim-no-skin', '1 mesh · 2 xương · 8 đỉnh · 12 tam giác · 1 clip · không da'],
        [{ meshes: 1, verts: 8, joints: 2, skinned: true, clips: 1 }, 'full', '1 mesh · 2 xương · 8 đỉnh · 12 tam giác · 1 clip · có da'],
        [{ meshes: 0, joints: 3, clips: 0 }, 'rig-only', '0 mesh · 3 xương · 0 đỉnh · 0 tam giác · 0 clip'],
        [{ meshes: 0, joints: 0, clips: 0 }, 'empty', '0 mesh · 0 xương · 0 đỉnh · 0 tam giác · 0 clip'],
      ];
      for (const [spec, wantKind, wantVal] of combos) {
        const c = classify(mkScene(spec));
        const gotVal = `${c.mesh} mesh · ${c.joints} xương · ${c.verts} đỉnh · ${c.tris} tam giác · ${c.clips} clip${c.mesh && c.joints ? (c.skinned ? ' · có da' : ' · không da') : ''}`;
        rows.push(row('AL', `Phân loại tổ hợp · ${KIND_VI[wantKind]} (${wantKind})`,
          c.kind === wantKind && gotVal === wantVal ? 'PASS' : 'FAIL', gotVal, `muốn: ${wantKind} — ${wantVal}`));
      }
      // (3) lịch sử thêm/trùng/xoá đúng
      try {
        const e1 = addHistory({ name: 'a.fbx', size: 1234, hash: 'abcdef01', kind: 'mesh-only', mesh: 1, joints: 0, verts: 8, tris: 12, skinned: false, clips: 0, result: 'ok' });
        addHistory({ name: 'b.fbx', size: 5678, hash: '12345678', kind: 'full', mesh: 1, joints: 2, verts: 8, tris: 12, skinned: true, clips: 1, result: 'ok' });
        const dup = findDuplicate('a.fbx', 1234, 'abcdef01');
        const noDup = findDuplicate('a.fbx', 1234, 'ffffffff') || findDuplicate('khac.fbx', 1234, 'abcdef01');
        const ok = listHistory().length === 2 && dup === e1 && !noDup;
        rows.push(row('AL', 'Lịch sử · thêm 2 mục + phát hiện trùng (tên + dung lượng + hash)', ok ? 'PASS' : 'FAIL',
          `2 mục · trùng a.fbx ${dup ? 'tìm thấy' : 'KHÔNG thấy'} · khác hash/tên ${noDup ? 'nhầm là trùng' : 'không trùng'}`));
        const removed = removeHistory(0);
        const ok2 = removed && removed.name === 'a.fbx' && listHistory().length === 1 && listHistory()[0].name === 'b.fbx';
        rows.push(row('AL', 'Lịch sử · xoá 1 mục (giữ lại mục còn lại)', ok2 ? 'PASS' : 'FAIL', `còn ${listHistory().length} mục: ${listHistory().map(e => e.name).join(', ')}`));
        clearHistory();
        rows.push(row('AL', 'Lịch sử · xoá hết', listHistory().length === 0 ? 'PASS' : 'FAIL', listHistory().length + ' mục còn lại'));
      } catch (e) { rows.push(row('AL', 'Lịch sử · thêm/trùng/xoá', 'FAIL', e.message)); }
      // (4) hash trùng file đúng
      try {
        const b1 = enc.encode('noi dung file fbx gia');
        const b2 = enc.encode('noi dung file fbx gia');
        const b3 = enc.encode('noi dung file fbx KHAC');
        const ok = hashBuffer(b1) === hashBuffer(b2) && hashBuffer(b1) !== hashBuffer(b3)
          && hashBuffer(enc.encode('a')) === 'e40c292c' && hashBuffer(new Uint8Array(0)) === '811c9dc5';
        rows.push(row('AL', 'Hash FNV-1a · 2 buffer giống nhau cùng hash, khác nhau khác hash', ok ? 'PASS' : 'FAIL',
          `giống nhau: ${hashBuffer(b1)} = ${hashBuffer(b2)} · khác: ${hashBuffer(b3)} · vector chuẩn "a"=${hashBuffer(enc.encode('a'))} (muốn e40c292c)`));
      } catch (e) { rows.push(row('AL', 'Hash FNV-1a · 2 buffer giống nhau cùng hash, khác nhau khác hash', 'FAIL', e.message)); }
      // (5) file ASCII hỏng cú pháp → lỗi tiếng Việt có vị trí dòng
      try {
        parseAsciiText([
          '; FBX 7.4.0 project file',
          'FBXHeaderExtension:  {',
          '    FBXVersion: 7400',
          '}',
          'Objects:  {',
          '    Model: 1, "Model::Cube", "Mesh" {',
          '        Version: 232',
        ].join('\n'));
        rows.push(row('AL', 'FBX ASCII hỏng · thiếu "}" đóng khối → lỗi tiếng Việt có vị trí dòng', 'FAIL', 'không báo lỗi'));
      } catch (e) {
        const ok = /dòng \d+/.test(e.message) && /}/.test(e.message) && /[àáâãèéêìíòóôõùúýăđĩũơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(e.message);
        rows.push(row('AL', 'FBX ASCII hỏng · thiếu "}" đóng khối → lỗi tiếng Việt có vị trí dòng', ok ? 'PASS' : 'FAIL', e.message.slice(0, 160)));
      }
      try {
        parseAscii('day khong phai file fbx');
        rows.push(row('AL', 'FBX ASCII hỏng · file không phải FBX → lỗi rõ ràng', 'FAIL', 'không báo lỗi'));
      } catch (e) {
        rows.push(row('AL', 'FBX ASCII hỏng · file không phải FBX → lỗi rõ ràng',
          /Không phải file FBX ASCII|FBXHeaderExtension/.test(e.message) ? 'PASS' : 'FAIL', e.message.slice(0, 140)));
      }
      // kiểm tra dung lượng trước khi đọc (chung giới hạn 50 MB với IMPORT)
      try {
        let over = false, overMsg = '';
        try { checkSize(51 * 1024 * 1024); } catch (e) { over = true; overMsg = e.message; }
        const small = checkSize(1024).ok;
        const sameLimit = (typeof IMPORT !== 'undefined' && IMPORT.MAX_BYTES) ? (MAX_BYTES === IMPORT.MAX_BYTES) : true;
        rows.push(row('AL', 'Kiểm tra dung lượng · file > 50 MB bị từ chối trước khi đọc', over && small && sameLimit ? 'PASS' : 'FAIL',
          over ? overMsg.slice(0, 90) : 'không từ chối file 51 MB', `giới hạn FBX2 ${MAX_BYTES} B${(typeof IMPORT !== 'undefined' && IMPORT.MAX_BYTES) ? ' = IMPORT.MAX_BYTES' : ''}`));
      } catch (e) { rows.push(row('AL', 'Kiểm tra dung lượng · file > 50 MB bị từ chối trước khi đọc', 'FAIL', e.message)); }
      const mine = rows.slice(t0);
      const fail = mine.filter(r => r.status === 'FAIL').length;
      rows.push(row('AL', 'FBX nâng cao · TỔNG', fail ? 'FAIL' : 'PASS', `${mine.filter(r => r.status === 'PASS').length} PASS / ${fail} FAIL / ${mine.length} hàng`, 'FBX2.runTests()'));
    } finally {
      clearHistory();
      saved.forEach(e => history.push(e));
    }
  }

  const api = {
    MAX_BYTES, MAX_MB,
    parseAscii, parseAsciiTree: parseAscii, parseAsciiText,
    detectFormat, isAscii,
    describeTree, classify, kindOf, KIND_VI,
    hashBuffer, checkSize,
    addHistory, listHistory, removeHistory, clearHistory, findDuplicate,
    runTests,
  };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.FBX2 = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FBX2;
