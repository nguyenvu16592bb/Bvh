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
      version: e.version | 0, format: e.format || '',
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

  /* ---------------- hồ sơ file / xương / texture / take (mới v8-fix) ----------------
     inspectTree(tree) đọc cây node FBX (nhị phân qua FBX.parseTree, ASCII qua
     parseAsciiTree) thành hồ sơ chi tiết: phiên bản, phần mềm tạo, trục, đơn vị,
     số lượng từng loại object, danh sách mesh/xương (kèm da)/vật liệu/texture
     nhúng/take/clip. Không cần DOM, không dựng scene — chạy được trên cây ASCII
     lẫn cây nhị phân. checkIntegrity(tree) kiểm toàn vẹn trên cùng cây đó. */
  const TICKS_PER_SEC = 46186158000;
  const num = v => (typeof v === 'bigint' ? Number(v) : (typeof v === 'number' ? v : NaN));
  const objName = s => String(s == null ? '' : s).split('\x00\x01')[0].split('::').pop();
  function props70Of(n) {
    const out = {}; const p = child(n, 'Properties70');
    if (p) for (const k of p.kids) if (k.name === 'P') out[k.props[0]] = k.props.slice(4);
    return out;
  }
  function mimeFromBytes(b) {
    if (!b || b.length < 4) return '';
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'image/png';
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
    if (b[0] === 0x42 && b[1] === 0x4D) return 'image/bmp';
    if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    return '';
  }
  const MIME_VI = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/gif': 'GIF', 'image/bmp': 'BMP', 'image/webp': 'WebP' };
  const TIME_MODES = { 0: 'Mặc định', 1: '120 fps', 2: '100 fps', 3: '60 fps', 4: '50 fps', 5: '48 fps', 6: '30 fps', 7: '29,97 fps (NTSC drop)', 8: '29,97 fps (NTSC)', 9: '25 fps (PAL)', 10: '24 fps (điện ảnh)', 11: 'Tùy chỉnh', 12: '96 fps', 13: '72 fps', 14: '59,94 fps' };
  function boneGroup(name) {
    const n = String(name || '');
    if (/hips|spine|pelvis|chest/i.test(n)) return 'Thân';
    if (/hand|thumb|index|middle|ring|pinky|finger/i.test(n)) return 'Bàn tay';
    if (/foot|toe|ankle/i.test(n)) return 'Bàn chân';
    if (/shoulder|arm|forearm|elbow|wrist/i.test(n)) return 'Tay';
    if (/upleg|leg|thigh|shin|knee/i.test(n)) return 'Chân';
    if (/neck|head/i.test(n)) return 'Đầu/cổ';
    return 'Khác';
  }
  function inspectTree(tree, format) {
    const T = {};
    for (const n of tree.top) T[n.name] = n;
    const objs = T.Objects ? T.Objects.kids : [];
    const byId = new Map(); const dupIds = [];
    for (const o of objs) { const id = Number(o.props[0]); if (byId.has(id)) dupIds.push(id); byId.set(id, o); }
    const conns = (T.Connections ? T.Connections.kids : []).filter(c => c.name === 'C')
      .map(c => ({ type: c.props[0], src: Number(c.props[1]), dst: Number(c.props[2]), prop: c.props[3] || '' }));
    const kidsOf = new Map(), parentOf = new Map();
    for (const c of conns) {
      if (!kidsOf.has(c.dst)) kidsOf.set(c.dst, []);
      kidsOf.get(c.dst).push(c.src);
      if (c.type === 'OO') {
        const s = byId.get(c.src), d = byId.get(c.dst);
        if (s && s.name === 'Model' && (c.dst === 0 || (d && d.name === 'Model'))) parentOf.set(c.src, c.dst);
      }
    }
    const he = T.FBXHeaderExtension;
    const creator = he && child(he, 'Creator') ? child(he, 'Creator').props[0] : '';
    const headerVersion = he && child(he, 'FBXHeaderVersion') ? child(he, 'FBXHeaderVersion').props[0] : null;
    const gs = T.GlobalSettings ? props70Of(T.GlobalSettings) : {};
    const g = k => (gs[k] && gs[k][0] != null) ? gs[k][0] : null;
    const upAxis = g('UpAxis'), upSign = g('UpAxisSign'), frontAxis = g('FrontAxis'), frontSign = g('FrontAxisSign');
    const usf = g('UnitScaleFactor'), ousf = g('OriginalUnitScaleFactor');
    const timeMode = g('TimeMode'), customFps = g('CustomFrameRate');
    const timeSpanStop = num(g('TimeSpanStop'));
    // đếm từng loại object
    const byKind = {};
    for (const o of objs) { const k = o.name + (o.props[2] != null && o.props[2] !== '' ? ':' + o.props[2] : ''); byKind[k] = (byKind[k] || 0) + 1; }
    // mesh
    const meshes = [];
    for (const geo of objs.filter(o => o.name === 'Geometry' && o.props[2] === 'Mesh')) {
      const V = child(geo, 'Vertices'), PVI = child(geo, 'PolygonVertexIndex');
      let verts = 0, tris = 0;
      if (V && V.props[0]) verts = V.props[0].length / 3;
      if (PVI && PVI.props[0]) {
        let len = 0;
        for (const v of PVI.props[0]) { len++; if (v < 0) { tris += Math.max(0, len - 2); len = 0; } }
      }
      meshes.push({
        id: Number(geo.props[0]), name: objName(geo.props[1]), verts, tris,
        hasNormals: !!child(geo, 'LayerElementNormal'), hasUV: !!child(geo, 'LayerElementUV'),
        hasMaterial: !!child(geo, 'LayerElementMaterial'),
        geometryHash: (V && V.props[0] && V.props[0].buffer) ? hashBuffer(V.props[0]) : '',
      });
    }
    // cluster → xương (da)
    const clusterOfBone = new Map(); // boneModelId → {clusterId, verts, weights}
    const clusters = [];
    for (const cl of objs.filter(o => o.name === 'Deformer' && o.props[2] === 'Cluster')) {
      const cid = Number(cl.props[0]);
      const I = child(cl, 'Indexes'), W = child(cl, 'Weights');
      const boneId = (kidsOf.get(cid) || []).find(id => { const b = byId.get(id); return b && b.name === 'Model'; });
      const ent = { id: cid, name: objName(cl.props[1]), boneId: boneId != null ? boneId : null, boneName: boneId != null ? objName(byId.get(boneId).props[1]) : '',
        verts: I && I.props[0] ? I.props[0].length : 0, weights: W && W.props[0] ? W.props[0].length : 0,
        hasTransform: !!child(cl, 'Transform') };
      clusters.push(ent);
      if (boneId != null) clusterOfBone.set(boneId, ent);
    }
    // xương + cấp bậc
    const models = objs.filter(o => o.name === 'Model');
    const bones = [];
    for (const m of models) {
      if (m.props[2] !== 'LimbNode' && m.props[2] !== 'Root') continue;
      const id = Number(m.props[0]);
      let depth = 0, p = parentOf.get(id); const seen = new Set([id]);
      while (p && p !== 0 && !seen.has(p) && depth < 100) { seen.add(p); depth++; p = parentOf.get(p); }
      const cl = clusterOfBone.get(id);
      bones.push({
        id, name: objName(m.props[1]), type: m.props[2],
        parentId: parentOf.get(id) != null ? parentOf.get(id) : null,
        parentName: parentOf.get(id) && byId.get(parentOf.get(id)) ? objName(byId.get(parentOf.get(id)).props[1]) : '',
        depth, group: boneGroup(objName(m.props[1])),
        hasCluster: !!cl, clusterVerts: cl ? cl.verts : 0,
      });
    }
    const boneGroups = {};
    for (const b of bones) boneGroups[b.group] = (boneGroups[b.group] || 0) + 1;
    // vật liệu + texture + video nhúng
    const materials = objs.filter(o => o.name === 'Material').map(m => {
      const p = props70Of(m);
      return {
        id: Number(m.props[0]), name: objName(m.props[1]),
        shadingModel: child(m, 'ShadingModel') ? child(m, 'ShadingModel').props[0] : '',
        diffuseColor: p.DiffuseColor ? p.DiffuseColor.slice(0, 3) : null,
        diffuseFactor: p.DiffuseFactor ? p.DiffuseFactor[0] : null,
        opacity: p.Opacity ? p.Opacity[0] : null,
      };
    });
    const matById = new Map(materials.map(m => [m.id, m]));
    const textures = [];
    for (const t of objs.filter(o => o.name === 'Texture')) {
      const tid = Number(t.props[0]);
      const vid = (kidsOf.get(tid) || []).find(id => { const v = byId.get(id); return v && v.name === 'Video'; });
      const video = vid != null ? byId.get(vid) : null;
      const ct = video ? child(video, 'Content') : null;
      const bytes = ct && ct.props[0] && ct.props[0].length ? ct.props[0] : null;
      const fileName = child(t, 'FileName') ? child(t, 'FileName').props[0] : '';
      const relName = child(t, 'RelativeFilename') ? child(t, 'RelativeFilename').props[0] : '';
      const mime = bytes ? mimeFromBytes(bytes) : '';
      const ext = (String(fileName).split('.').pop() || '').toLowerCase();
      const mismatch = !!mime && ((ext === 'png' && mime !== 'image/png') || ((ext === 'jpg' || ext === 'jpeg') && mime !== 'image/jpeg'));
      const usedBy = conns.filter(c => c.type === 'OP' && c.src === tid && matById.has(c.dst))
        .map(c => ({ material: matById.get(c.dst).name, prop: c.prop }));
      textures.push({
        id: tid, name: objName(t.props[1]), fileName, relativeFileName: relName,
        type: child(t, 'Type') ? child(t, 'Type').props[0] : '',
        videoId: vid != null ? vid : null, videoName: video ? objName(video.props[1]) : '',
        embedded: !!bytes, bytes: bytes ? bytes.length : 0, data: bytes || null, mime, mimeVi: MIME_VI[mime] || '',
        ext, mismatch, usedBy,
      });
    }
    // clip (AnimationStack) + take
    const stacks = objs.filter(o => o.name === 'AnimationStack').map(st => {
      const sid = Number(st.props[0]);
      const p = props70Of(st);
      const stop = num(p.LocalStop ? p.LocalStop[0] : NaN);
      const durationSec = isFinite(stop) ? stop / TICKS_PER_SEC : 0;
      const layers = (kidsOf.get(sid) || []).filter(id => byId.get(id) && byId.get(id).name === 'AnimationLayer');
      let curveNodes = 0; const cnIds = new Set();
      for (const L of layers) for (const id of (kidsOf.get(L) || [])) if (byId.get(id) && byId.get(id).name === 'AnimationCurveNode') { curveNodes++; cnIds.add(id); }
      const curves = conns.filter(c => c.type === 'OP' && cnIds.has(c.dst) && byId.get(c.src) && byId.get(c.src).name === 'AnimationCurve').length;
      return {
        id: sid, name: objName(st.props[1]), localStopTicks: isFinite(stop) ? stop : 0,
        durationSec, frames24: Math.round(durationSec * 24), frames30: Math.round(durationSec * 30),
        layers: layers.length, curveNodes, curves,
      };
    });
    const takesNode = T.Takes;
    const takes = {
      current: takesNode && child(takesNode, 'Current') ? child(takesNode, 'Current').props[0] : '',
      list: takesNode ? childs(takesNode, 'Take').map(tk => {
        const lt = child(tk, 'LocalTime');
        const s0 = lt ? num(lt.props[0]) : 0, s1 = lt ? num(lt.props[1]) : 0;
        return { name: tk.props[0], startSec: isFinite(s0) ? s0 / TICKS_PER_SEC : 0, stopSec: isFinite(s1) ? s1 / TICKS_PER_SEC : 0, durationSec: (isFinite(s0) && isFinite(s1)) ? (s1 - s0) / TICKS_PER_SEC : 0 };
      }) : [],
    };
    const doc = T.Documents ? child(T.Documents, 'Document') : null;
    const activeStack = doc ? (props70Of(doc).ActiveAnimStackName ? props70Of(doc).ActiveAnimStackName[0] : '') : '';
    const fmt = format || 'binary';
    return {
      format: fmt, formatVi: fmt === 'ascii' ? 'Văn bản (ASCII)' : 'Nhị phân (Binary)',
      version: tree.version, creator, headerVersion,
      upAxis, upSign, frontAxis, frontSign,
      upAxisVi: upAxis === 1 ? 'Y lên' : upAxis === 2 ? 'Z lên' : (upAxis == null ? 'không rõ' : 'trục ' + upAxis),
      frontAxisVi: frontAxis === 2 ? 'Z trước' : frontAxis === 1 ? 'Y trước' : (frontAxis == null ? 'không rõ' : 'trục ' + frontAxis),
      unitScaleFactor: usf, originalUnitScaleFactor: ousf,
      unitVi: usf == null ? 'không rõ' : usf === 100 ? 'mét (1 đơn vị = 1 m)' : usf === 1 ? 'cm (1 đơn vị = 1 cm)' : ('1 đơn vị = ' + usf + ' cm'),
      timeMode, timeModeVi: timeMode != null ? (TIME_MODES[timeMode] || ('chế độ ' + timeMode)) : 'không rõ',
      customFrameRate: customFps, timeSpanSec: isFinite(timeSpanStop) ? timeSpanStop / TICKS_PER_SEC : 0,
      objects: objs.length, connections: conns.length, byKind, dupIds,
      meshes, bones, boneGroups, clusters, materials, textures, stacks, takes, activeStack,
      counts: {
        models: models.length, geometries: meshes.length,
        materials: materials.length, textures: textures.length,
        videosEmbedded: textures.filter(t => t.embedded).length,
        skins: objs.filter(o => o.name === 'Deformer' && o.props[2] === 'Skin').length,
        clusters: clusters.length, stacks: stacks.length,
        layers: objs.filter(o => o.name === 'AnimationLayer').length,
        curveNodes: objs.filter(o => o.name === 'AnimationCurveNode').length,
        curves: objs.filter(o => o.name === 'AnimationCurve').length,
        poses: objs.filter(o => o.name === 'Pose').length,
      },
      _byId: byId, _conns: conns, _kidsOf: kidsOf,
    };
  }
  async function inspectBuffer(buf) {
    const fmt = detectFormat(buf);
    if (fmt === 'binary') {
      if (typeof FBX === 'undefined' || typeof FBX.parseTree !== 'function') throw new Error('Trang chưa nạp module FBX (05_fbx.js) — tải lại trang rồi nhập lại.');
      const tree = await FBX.parseTree(buf);
      return { format: 'binary', tree, inspect: inspectTree(tree, 'binary') };
    }
    if (fmt === 'ascii') {
      const tree = parseAscii(buf);
      return { format: 'ascii', tree, inspect: inspectTree(tree, 'ascii') };
    }
    throw new Error('Không nhận ra định dạng FBX — file không bắt đầu bằng "Kaydara FBX Binary" và không chứa khối "FBXHeaderExtension" (có thể là file .glb hoặc file đã bị cắt dở).');
  }

  /* ---------------- kiểm toàn vẹn file ----------------
     Chạy trên cây node (không cần dựng scene): tham chiếu treo, id trùng, mesh
     thiếu đỉnh/chỉ số, cluster thiếu weight, curve lệch KeyTime/KeyValueFloat,
     texture sai đuôi file, video chỉ có đường dẫn ngoài, xương không có da,
     take/clip rỗng. Mức: ok (đạt) / info (ghi chú) / warn (cảnh báo) / fail (lỗi). */
  function checkIntegrity(tree, insp, measure) {
    const ins = insp || inspectTree(tree);
    const out = [];
    const push = (level, code, msg) => out.push({ level, code, msg });
    const byId = ins._byId, conns = ins._conns, kidsOf = ins._kidsOf;
    // phiên bản
    if (ins.version >= 7000 && ins.version <= 8000) push('ok', 'version', `Phiên bản FBX ${ins.version} (7.x) — đọc được.`);
    else push('warn', 'version', `Phiên bản FBX ${ins.version} lạ (ngoài 7000–8000) — có thể đọc thiếu.`);
    // kết nối treo / id trùng
    const dangling = conns.filter(c => (c.dst !== 0 && !byId.has(c.dst)) || !byId.has(c.src));
    if (dangling.length) push('fail', 'dangling-conn', `${dangling.length} kết nối trỏ tới object không tồn tại (vd. ${dangling[0].src} → ${dangling[0].dst}) — file có thể bị cắt dở.`);
    else push('ok', 'dangling-conn', `Kết nối: ${conns.length} kết nối, không có tham chiếu treo.`);
    if (ins.dupIds.length) push('fail', 'dup-id', `${ins.dupIds.length} id object bị trùng (${ins.dupIds.slice(0, 3).join(', ')}) — file hỏng.`);
    // mesh
    let meshFail = 0, meshWarn = 0;
    for (const m of ins.meshes) {
      if (!m.verts || !m.tris) { meshFail++; continue; }
    }
    const T = {}; for (const n of tree.top) T[n.name] = n;
    const objs = T.Objects ? T.Objects.kids : [];
    for (const geo of objs.filter(o => o.name === 'Geometry' && o.props[2] === 'Mesh')) {
      const V = child(geo, 'Vertices'), PVI = child(geo, 'PolygonVertexIndex');
      if (!V || !V.props[0] || !V.props[0].length || !PVI || !PVI.props[0] || !PVI.props[0].length) { meshFail++; continue; }
      if (V.props[0].length % 3) meshFail++;
      const pvi = PVI.props[0];
      if (pvi[pvi.length - 1] >= 0) meshWarn++;
    }
    if (meshFail) push('fail', 'mesh-broken', `${meshFail} mesh thiếu đỉnh/chỉ số đa giác hoặc số đỉnh không chia hết cho 3.`);
    else if (ins.meshes.length) push('ok', 'mesh-broken', `${ins.meshes.length} mesh có đủ đỉnh + chỉ số đa giác (${ins.meshes.reduce((s, m) => s + m.verts, 0)} đỉnh).`);
    if (meshWarn) push('warn', 'mesh-unclosed', `${meshWarn} mesh có đa giác cuối chưa đóng (PolygonVertexIndex không kết thúc bằng số âm).`);
    // skin / cluster
    const skins = objs.filter(o => o.name === 'Deformer' && o.props[2] === 'Skin');
    let skinWarn = 0, clFail = 0;
    for (const s of skins) {
      const cls = (kidsOf.get(Number(s.props[0])) || []).filter(id => byId.get(id) && byId.get(id).name === 'Deformer' && byId.get(id).props[2] === 'Cluster');
      if (!cls.length) skinWarn++;
    }
    for (const cl of ins.clusters) {
      if (cl.verts !== cl.weights) clFail++;
      else if (!cl.hasTransform) skinWarn++;
      if (cl.boneId == null) clFail++;
    }
    if (clFail) push('fail', 'cluster-broken', `${clFail} cluster lỗi (số đỉnh ≠ số weight, hoặc không trỏ tới xương nào).`);
    if (skinWarn) push('warn', 'skin-incomplete', `${skinWarn} skin/cluster thiếu dữ liệu (skin không có cluster, hoặc cluster thiếu ma trận Transform).`);
    if (!clFail && !skinWarn && ins.clusters.length) push('ok', 'skin-incomplete', `${ins.clusters.length} cluster da đầy đủ (đỉnh = weight, có Transform, trỏ đúng xương).`);
    // xương không có da: xương cuối (_End / đốt ngón cuối) là bình thường, xương khác là cảnh báo
    const noSkin = ins.bones.filter(b => !b.hasCluster);
    const expectedEnd = noSkin.filter(b => /_End$|_end$/.test(b.name) || /(Thumb|Index|Middle|Ring|Pinky)[34]$/.test(b.name));
    const unexpected = noSkin.filter(b => expectedEnd.indexOf(b) < 0);
    if (unexpected.length) push('warn', 'bone-no-cluster', `${unexpected.length} xương không có da mà không phải xương cuối: ${unexpected.slice(0, 4).map(b => b.name).join(', ')}${unexpected.length > 4 ? '…' : ''} — các xương này không làm biến dạng mesh.`);
    if (expectedEnd.length) push('info', 'bone-end-no-cluster', `${expectedEnd.length} xương cuối không có da (${expectedEnd.slice(0, 4).map(b => b.name).join(', ')}${expectedEnd.length > 4 ? '…' : ''}) — bình thường với xương _End / đốt ngón cuối.`);
    if (!noSkin.length && ins.bones.length) push('ok', 'bone-no-cluster', `Tất cả ${ins.bones.length} xương đều có da.`);
    // animation curve
    let curveFail = 0, curveWarn = 0;
    for (const cv of objs.filter(o => o.name === 'AnimationCurve')) {
      const kt = child(cv, 'KeyTime'), kv = child(cv, 'KeyValueFloat');
      if (!kt || !kv || !kt.props[0] || !kv.props[0]) { curveFail++; continue; }
      if (kt.props[0].length !== kv.props[0].length) { curveFail++; continue; }
      let mono = true;
      for (let i = 1; i < kt.props[0].length; i++) if (num(kt.props[0][i]) < num(kt.props[0][i - 1])) { mono = false; break; }
      if (!mono) curveFail++;
      const rc = child(cv, 'KeyAttrRefCount');
      if (rc && rc.props[0] && rc.props[0][0] !== kt.props[0].length) curveWarn++;
    }
    if (curveFail) push('fail', 'curve-broken', `${curveFail} AnimationCurve lỗi (KeyTime/KeyValueFloat lệch nhau hoặc KeyTime không tăng dần).`);
    else if (ins.counts.curves) push('ok', 'curve-broken', `${ins.counts.curves} curve animation khớp KeyTime = KeyValueFloat, KeyTime tăng dần.`);
    if (curveWarn) push('warn', 'curve-refcount', `${curveWarn} curve có KeyAttrRefCount khác số key — thường vô hại (do phần mềm xuất).`);
    // clip rỗng
    const emptyStacks = ins.stacks.filter(s => !s.curves || !s.durationSec);
    if (emptyStacks.length) push('warn', 'stack-empty', `${emptyStacks.length} AnimationStack rỗng (không có curve hoặc thời lượng 0): ${emptyStacks.map(s => s.name).join(', ')}.`);
    else if (ins.stacks.length) push('ok', 'stack-empty', `${ins.stacks.length} clip có đủ curve + thời lượng (${ins.stacks.map(s => s.name + ' ' + s.durationSec.toFixed(2) + 's').join(', ')}).`);
    // texture
    for (const t of ins.textures) {
      if (t.mismatch) push('warn', 'tex-ext-mismatch', `Texture "${t.name}": tên file đuôi .${t.ext} nhưng nội dung nhúng là ${t.mimeVi} — đuôi file sai, trình đọc theo nội dung vẫn mở được.`);
      if (!t.embedded) push('warn', 'tex-external', `Texture "${t.name}": chỉ có đường dẫn ngoài (${t.fileName || 'không rõ'}) — không nhúng trong file, mở trên máy khác có thể mất ảnh.`);
      if (!t.usedBy.length) push('info', 'tex-unused', `Texture "${t.name}" không gắn vào vật liệu nào (chỉ lưu trong file).`);
    }
    if (ins.textures.length && !ins.textures.some(t => t.mismatch || !t.embedded)) push('ok', 'tex-ext-mismatch', `${ins.textures.length} texture nhúng khớp đuôi file + nội dung (${ins.textures.map(t => t.mimeVi).join(', ')}).`);
    // take / stack đang dùng
    if (ins.stacks.length && !ins.takes.current) push('info', 'take-current-empty', 'Takes.Current trống — tên clip lấy từ AnimationStack (bình thường với file do Blender/better_fbx xuất).');
    if (!ins.activeStack && ins.stacks.length) push('info', 'active-stack-empty', 'ActiveAnimStackName trống — khi mở bằng phần mềm khác, clip mặc định có thể không tự chạy.');
    if (ins.originalUnitScaleFactor != null && ins.unitScaleFactor != null && ins.originalUnitScaleFactor !== ins.unitScaleFactor)
      push('info', 'unit-changed', `Đơn vị gốc (OriginalUnitScaleFactor ${ins.originalUnitScaleFactor}) khác đơn vị hiện tại (${ins.unitScaleFactor}) — file đã đổi đơn vị lúc xuất, số đo đã quy đổi theo đơn vị hiện tại.`);
    // mesh nằm dọc trục khác Y (vd. file better_fbx: cao 2 m theo Z, trục Y 0,82 m)
    if (measure && measure.longAxis && measure.longAxis !== 'Y' && measure.longSize > 0)
      push('warn', 'mesh-lying', `Nhân vật nằm dọc trục ${measure.longAxis} (dài ${measure.longSize.toFixed(2)} m, trục Y chỉ ${measure.height.toFixed(2)} m) — file khai Y-up nhưng mesh nằm dọc trục ${measure.longAxis}, trong trang nhân vật hiện nằm ngửa; chiều cao thật là ${measure.trueHeight.toFixed(2)} m theo trục dài nhất.`);
    // object mồ côi (không có kết nối nào) — BindPose thường không nối, là bình thường
    const linked = new Set();
    for (const c of conns) { linked.add(c.src); linked.add(c.dst); }
    const orphans = objs.filter(o => !linked.has(Number(o.props[0])));
    if (orphans.length) {
      const names = orphans.map(o => objName(o.props[1]) || o.name);
      const onlyPose = orphans.every(o => o.name === 'Pose');
      push(onlyPose ? 'info' : 'warn', 'orphan', `${orphans.length} object không có kết nối nào (${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''})${onlyPose ? ' — BindPose không nối Connections là bình thường.' : ' — có thể là dữ liệu thừa.'}`);
    }
    return out;
  }

  /* ---------------- đo scene đã parse + so sánh nhiều file ---------------- */
  function measureScene(sc) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    let verts = 0, tris = 0;
    const meshes = [];
    for (const m of ((sc && sc.meshes) || [])) {
      const nv = m.pos ? m.pos.length / 3 : 0, nt = m.idx ? m.idx.length / 3 : 0;
      verts += nv; tris += nt;
      const mMn = [Infinity, Infinity, Infinity], mMx = [-Infinity, -Infinity, -Infinity];
      if (m.pos) for (let i = 0; i < m.pos.length; i += 3) for (let a = 0; a < 3; a++) {
        const v = m.pos[i + a];
        if (v < mMn[a]) mMn[a] = v; if (v > mMx[a]) mMx[a] = v;
        if (v < mn[a]) mn[a] = v; if (v > mx[a]) mx[a] = v;
      }
      meshes.push({ name: m.name || '', verts: nv, tris: nt, min: mMn, max: mMx });
    }
    const size = mn[0] === Infinity ? [0, 0, 0] : [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
    // Hộp bao SAU SKIN ở tư thế nghỉ (SK.skinPositions): mesh FBX của Blender /
    // better_fbx thường "nằm" dọc trục Z trong không gian file, chỉ đứng lên nhờ
    // ma trận skin — đo bbox thô sẽ ra cao 0,82 m sai (đúng ra ~2 m). Không có
    // SK hoặc không có xương thì dùng bbox thô.
    let skinned = null;
    try {
      if (typeof SK !== 'undefined' && SK.worldRest && SK.skinPositions && sc && sc.joints && sc.joints.length && sc.ibm) {
        const W = SK.worldRest(sc);
        const sMn = [Infinity, Infinity, Infinity], sMx = [-Infinity, -Infinity, -Infinity];
        let any = false;
        for (const m of ((sc && sc.meshes) || [])) {
          if (!m.pos || !m.pos.length) continue;
          const Pk = SK.skinPositions(sc, m, W);
          for (let i = 0; i < Pk.length; i += 3) {
            any = true;
            for (let a = 0; a < 3; a++) { const v = Pk[i + a]; if (v < sMn[a]) sMn[a] = v; if (v > sMx[a]) sMx[a] = v; }
          }
        }
        if (any) skinned = { min: sMn, max: sMx, size: [sMx[0] - sMn[0], sMx[1] - sMn[1], sMx[2] - sMn[2]] };
      }
    } catch (e) { skinned = null; }
    const eff = skinned || { min: mn, max: mx, size };
    // Trục dài nhất của hộp bao sau skin: file FBX của Blender/better_fbx có thể
    // khai Y-up nhưng mesh "nằm" dọc trục Z (nhân vật cao 2 m theo Z, trục Y chỉ
    // 0,82 m) — trong trang nhân vật hiện nằm ngửa (đã kiểm bằng ảnh viewport).
    // height giữ theo trục Y (đúng với SK.height mà cả app dùng), trueHeight là
    // chiều cao thật theo trục dài nhất.
    const longIdx = eff.size[0] >= eff.size[1] && eff.size[0] >= eff.size[2] ? 0 : (eff.size[1] >= eff.size[2] ? 1 : 2);
    const longAxis = ['X', 'Y', 'Z'][longIdx];
    const clips = ((sc && sc.anims) || []).map(a => ({ name: a.name, fps: a.fps, frames: a.n, durationSec: a.n > 1 ? (a.n - 1) / a.fps : 0 }));
    return {
      meshes, verts, tris, min: mn, max: mx, size,
      skinned: !!skinned, skinnedMin: skinned ? skinned.min : null, skinnedMax: skinned ? skinned.max : null, skinnedSize: skinned ? skinned.size : null,
      height: eff.size[1], width: eff.size[0], depth: eff.size[2],
      longAxis, longSize: eff.size[longIdx], trueHeight: eff.size[longIdx], upright: longAxis === 'Y',
      joints: sc && sc.joints ? sc.joints.length : 0,
      nodes: sc && sc.nodes ? sc.nodes.length : 0,
      clips,
    };
  }
  // So sánh N hồ sơ file (đã inspect + đo): trả {rows:[{label, values[], same}], verdict}
  function compareReports(items) {
    const rows = [];
    const R = (label, get) => {
      const values = items.map(get);
      rows.push({ label, values, same: values.every(v => v === values[0]) });
    };
    R('Định dạng', it => it.inspect.formatVi);
    R('Phiên bản FBX', it => String(it.inspect.version));
    R('Phần mềm tạo', it => it.inspect.creator || '—');
    R('Trục lên / đơn vị', it => it.inspect.upAxisVi + ' · ' + it.inspect.unitVi);
    R('Mesh', it => String(it.inspect.counts.geometries));
    R('Đỉnh', it => String(it.measure ? it.measure.verts : it.inspect.meshes.reduce((s, m) => s + m.verts, 0)));
    R('Tam giác', it => String(it.measure ? it.measure.tris : it.inspect.meshes.reduce((s, m) => s + m.tris, 0)));
    R('Chiều cao (m)', it => it.measure ? (it.measure.trueHeight != null ? it.measure.trueHeight.toFixed(2) : it.measure.height.toFixed(2)) : '—');
    R('Xương', it => String(it.inspect.bones.length));
    R('Cluster da', it => String(it.inspect.counts.clusters));
    R('Clip', it => String(it.inspect.stacks.length));
    R('Tên clip', it => it.inspect.stacks.map(s => s.name).join(', ') || '—');
    R('Thời lượng clip (giây)', it => it.inspect.stacks.map(s => s.durationSec.toFixed(2)).join(', ') || '—');
    R('Frame @24fps', it => it.inspect.stacks.map(s => String(s.frames24)).join(', ') || '—');
    R('Texture nhúng', it => String(it.inspect.counts.videosEmbedded) + '/' + String(it.inspect.counts.textures));
    R('Hash hình học (mesh)', it => it.inspect.meshes.map(m => m.geometryHash || '—').join(', '));
    R('Hash file', it => it.hash || '—');
    const diff = rows.filter(r => !r.same).length;
    const geoRow = rows.find(r => r.label === 'Hash hình học (mesh)');
    const clipRow = rows.find(r => r.label === 'Tên clip');
    let verdict;
    if (items.length < 2) verdict = 'Cần ít nhất 2 file để so sánh.';
    else if (diff === 0) verdict = 'Giống hệt nhau — các file cùng nội dung ở mọi mục đã so.';
    else if (geoRow && geoRow.same && clipRow && !clipRow.same) verdict = 'Cùng mesh, khác clip — cùng một nhân vật, animation khác nhau.';
    else verdict = `Khác nhau ở ${diff}/${rows.length} mục (ô khác nhau tô đậm).`;
    return { rows, verdict, diff };
  }

  /* ---------------- xuất FBX chuẩn hoá (dùng FBX.write của 05_fbx.js) ----------------
     Preset: full (mesh + da + clip), rig (chỉ xương), anim (xương + clip, không mesh),
     mesh (chỉ mesh, không clip). Xuất ra FBX 7.4 nhị phân, Y-up, đơn vị mét — đọc
     được lại bằng Blender/Unity/Mixamo. Không đổi scene gốc: đổi tên clip chỉ áp
     dụng trên bản sao nông của danh sách clip. */
  const PRESETS = {
    full: 'Đầy đủ — mesh + da + clip',
    rig: 'Chỉ rig — xương, không mesh, không clip',
    anim: 'Chỉ animation — xương + clip, không mesh',
    mesh: 'Chỉ mesh — mesh + vật liệu, không clip',
  };
  function renameClip(sc, oldName, newName) {
    const name = String(newName == null ? '' : newName).trim();
    if (!name) return false;
    const anims = (sc && sc.anims) || [];
    if (anims.some(a => a.name === name && a.name !== oldName)) return false;
    const a = anims.find(x => x.name === oldName);
    if (!a) return false;
    a.name = name;
    return true;
  }
  function exportFbx(sc, opts) {
    opts = opts || {};
    if (typeof FBX === 'undefined' || typeof FBX.write !== 'function') throw new Error('Trang chưa nạp module FBX (05_fbx.js) — tải lại trang rồi xuất lại.');
    if (!sc) throw new Error('Chưa có file nào được nhập — nhập 1 file .fbx trước rồi mới xuất.');
    const preset = PRESETS[opts.preset] ? opts.preset : 'full';
    let anims = ((sc.anims || []).slice());
    if (preset === 'rig' || preset === 'mesh') anims = [];
    if (opts.clipName && anims.length) {
      const idx = opts.clipIndex || 0;
      anims = anims.map((a, i) => (i === idx ? Object.assign({}, a, { name: String(opts.clipName).trim() || a.name }) : a));
    }
    const withMesh = preset === 'full' || preset === 'mesh';
    return FBX.write(sc, anims, { withMesh, name: opts.name || 'bvh-export' });
  }
  async function verifyExported(bytes) {
    if (typeof FBX === 'undefined' || typeof FBX.parse !== 'function') throw new Error('Trang chưa nạp module FBX (05_fbx.js).');
    // FBX.parse/parseTree nhận ArrayBuffer (new DataView(buf)) — Uint8Array ném lỗi
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const sc = await FBX.parse(ab);
    const info = classify(sc);
    return { mesh: info.mesh, joints: info.joints, clips: info.clips, kindVi: info.kindVi, clipNames: (sc.anims || []).map(a => a.name) };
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
      // (6) hồ sơ file / kiểm toàn vẹn / so sánh / đo scene / xuất — trên cây tổng hợp
      const P70 = ps => ({ name: 'Properties70', props: [], kids: ps.map(p => ({ name: 'P', props: p, kids: [] })) });
      const synthTree = () => {
        const top = [
          { name: 'FBXHeaderExtension', props: [], kids: [
            { name: 'FBXHeaderVersion', props: [1003], kids: [] },
            { name: 'FBXVersion', props: [7500], kids: [] },
            { name: 'Creator', props: ['FBX SDK test'], kids: [] }] },
          { name: 'GlobalSettings', props: [], kids: [P70([
            ['UpAxis', 'int', 'Integer', '', 2], ['UpAxisSign', 'int', 'Integer', '', 1],
            ['FrontAxis', 'int', 'Integer', '', 1], ['FrontAxisSign', 'int', 'Integer', '', 1],
            ['CoordAxis', 'int', 'Integer', '', 0], ['CoordAxisSign', 'int', 'Integer', '', 1],
            ['UnitScaleFactor', 'double', 'Number', '', 1], ['OriginalUnitScaleFactor', 'double', 'Number', '', 100],
            ['TimeMode', 'enum', '', '', 11], ['CustomFrameRate', 'double', 'Number', '', 24],
            ['TimeSpanStart', 'KTime', 'Time', '', 0n], ['TimeSpanStop', 'KTime', 'Time', '', 46186158000n]])] },
          { name: 'Documents', props: [], kids: [{ name: 'Document', props: [1000, 'Scene', 'Scene'], kids: [P70([['SourceObject', 'object', '', ''], ['ActiveAnimStackName', 'KString', '', '', '']]), { name: 'RootNode', props: [0], kids: [] }] }] },
          { name: 'Definitions', props: [], kids: [{ name: 'Version', props: [100], kids: [] }, { name: 'Count', props: [6], kids: [] }] },
          { name: 'Objects', props: [], kids: [
            { name: 'Model', props: [2001, 'Armature\x00\x01Model', 'Null'], kids: [P70([['Lcl Translation', 'Lcl Translation', '', 'A', 0, 0, 0]])] },
            { name: 'Model', props: [2002, 'mixamorig:Hips\x00\x01Model', 'LimbNode'], kids: [P70([])] },
            { name: 'Model', props: [2003, 'mixamorig:Spine\x00\x01Model', 'LimbNode'], kids: [P70([])] },
            { name: 'Model', props: [2004, 'mixamorig:HeadTop_End\x00\x01Model', 'LimbNode'], kids: [P70([])] },
            { name: 'Geometry', props: [2010, 'Mesh\x00\x01Geometry', 'Mesh'], kids: [
              { name: 'Vertices', props: [Float64Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1])], kids: [] },
              { name: 'PolygonVertexIndex', props: [Int32Array.from([0, 1, 2, -4, 0, 2, 3, -1])], kids: [] },
              { name: 'LayerElementNormal', props: [0], kids: [{ name: 'Version', props: [101], kids: [] }, { name: 'Name', props: [''], kids: [] }, { name: 'MappingInformationType', props: ['ByPolygonVertex'], kids: [] }, { name: 'ReferenceInformationType', props: ['Direct'], kids: [] }, { name: 'Normals', props: [Float64Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])], kids: [] }] },
              { name: 'LayerElementUV', props: [0], kids: [{ name: 'Version', props: [101], kids: [] }, { name: 'Name', props: ['UVMap'], kids: [] }, { name: 'MappingInformationType', props: ['ByPolygonVertex'], kids: [] }, { name: 'ReferenceInformationType', props: ['IndexToDirect'], kids: [] }, { name: 'UV', props: [Float64Array.from([0, 0, 1, 0, 1, 1, 0, 1])], kids: [] }, { name: 'UVIndex', props: [Int32Array.from([0, 1, 2, 3, 0, 1, 2, 3])], kids: [] }] },
            ] },
            { name: 'Deformer', props: [2020, 'Skin\x00\x01Deformer', 'Skin'], kids: [{ name: 'Version', props: [101], kids: [] }] },
            { name: 'Deformer', props: [2021, 'mixamorig:Hips\x00\x01SubDeformer', 'Cluster'], kids: [
              { name: 'Indexes', props: [Int32Array.from([0, 1])], kids: [] },
              { name: 'Weights', props: [Float64Array.from([1, 0.5])], kids: [] },
              { name: 'Transform', props: [Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])], kids: [] }] },
            { name: 'Material', props: [2030, 'Mat\x00\x01Material', ''], kids: [{ name: 'ShadingModel', props: ['Phong'], kids: [] }, P70([['DiffuseColor', 'Color', '', 'A', 0.8, 0.8, 0.8]])] },
            { name: 'Texture', props: [2040, 'Diffuse Texture\x00\x01Texture', ''], kids: [
              { name: 'Type', props: ['TextureVideoClip'], kids: [] },
              { name: 'FileName', props: ['tex_map_0.png'], kids: [] },
              { name: 'RelativeFilename', props: ['tex_map_0.png'], kids: [] }] },
            { name: 'Video', props: [2050, 'tex_map_0.png\x00\x01Video', 'Clip'], kids: [
              { name: 'Type', props: ['Clip'], kids: [] },
              { name: 'Filename', props: ['tex_map_0.png'], kids: [] },
              { name: 'Content', props: [new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3])], kids: [] }] },
            { name: 'AnimationStack', props: [2060, 'ClipA\x00\x01AnimStack', ''], kids: [P70([['LocalStop', 'KTime', 'Time', '', 275192524750n]])] },
            { name: 'AnimationLayer', props: [2061, 'ClipA\x00\x01AnimLayer', ''], kids: [] },
            { name: 'AnimationCurveNode', props: [2062, 'T\x00\x01AnimCurveNode', ''], kids: [P70([['d|X', 'Number', '', 'A', 0]])] },
            { name: 'AnimationCurve', props: [2063, '\x00\x01AnimCurve', ''], kids: [
              { name: 'KeyTime', props: [BigInt64Array.from([0n, 46186158000n])], kids: [] },
              { name: 'KeyValueFloat', props: [Float32Array.from([0, 1])], kids: [] }] },
          ] },
          { name: 'Connections', props: [], kids: [
            { name: 'C', props: ['OO', 2010, 2001], kids: [] },
            { name: 'C', props: ['OO', 2002, 2001], kids: [] },
            { name: 'C', props: ['OO', 2003, 2002], kids: [] },
            { name: 'C', props: ['OO', 2004, 2003], kids: [] },
            { name: 'C', props: ['OO', 2020, 2010], kids: [] },
            { name: 'C', props: ['OO', 2021, 2020], kids: [] },
            { name: 'C', props: ['OO', 2002, 2021], kids: [] },
            { name: 'C', props: ['OO', 2030, 2001], kids: [] },
            { name: 'C', props: ['OO', 2050, 2040], kids: [] },
            { name: 'C', props: ['OP', 2040, 2030, 'DiffuseColor'], kids: [] },
            { name: 'C', props: ['OO', 2061, 2060], kids: [] },
            { name: 'C', props: ['OO', 2062, 2061], kids: [] },
            { name: 'C', props: ['OP', 2062, 2002, 'Lcl Translation'], kids: [] },
            { name: 'C', props: ['OP', 2063, 2062, 'd|X'], kids: [] },
          ] },
          { name: 'Takes', props: [], kids: [
            { name: 'Current', props: [''], kids: [] },
            { name: 'Take', props: ['ClipA'], kids: [{ name: 'LocalTime', props: [0n, 275192524750n], kids: [] }] }] },
        ];
        return { version: 7500, top };
      };
      try {
        const ins = inspectTree(synthTree(), 'binary');
        const st = ins.stacks[0];
        const tex = ins.textures[0];
        const hips = ins.bones.find(b => b.name === 'mixamorig:Hips');
        const ok = ins.version === 7500 && ins.creator === 'FBX SDK test' && ins.upAxis === 2 && ins.upAxisVi === 'Z lên'
          && ins.unitScaleFactor === 1 && ins.unitVi === 'cm (1 đơn vị = 1 cm)' && ins.timeMode === 11
          && ins.meshes.length === 1 && ins.meshes[0].verts === 4 && ins.meshes[0].tris === 4 && ins.meshes[0].hasUV
          && ins.bones.length === 3 && hips && hips.hasCluster && hips.clusterVerts === 2 && hips.depth === 1 && hips.group === 'Thân'
          && ins.counts.clusters === 1 && ins.counts.curves === 1
          && st && st.name === 'ClipA' && Math.abs(st.durationSec - 5.9583) < 0.001 && st.frames24 === 143 && st.frames30 === 179 && st.layers === 1 && st.curveNodes === 1 && st.curves === 1
          && ins.takes.list.length === 1 && Math.abs(ins.takes.list[0].durationSec - 5.9583) < 0.001 && ins.takes.current === ''
          && tex && tex.embedded && tex.bytes === 7 && tex.mime === 'image/jpeg' && tex.mimeVi === 'JPEG' && tex.mismatch === true && tex.usedBy.length === 1 && tex.usedBy[0].material === 'Mat';
        rows.push(row('AL', 'Hồ sơ file · cây tổng hợp: Z-up, đơn vị cm, 1 mesh 4 đỉnh/4 tam giác, 3 xương, clip ClipA 5,96s = 143f@24',
          ok ? 'PASS' : 'FAIL', `FBX ${ins.version} · ${ins.upAxisVi} · ${ins.unitVi} · ${ins.bones.length} xương · clip ${st ? st.name + ' ' + st.durationSec.toFixed(2) + 's/' + st.frames24 + 'f' : '?'}`,
          `texture ${tex ? tex.mimeVi + ' ' + tex.bytes + 'B, sai đuôi .png=' + tex.mismatch : '?'}`));
      } catch (e) { rows.push(row('AL', 'Hồ sơ file · cây tổng hợp: Z-up, đơn vị cm, 1 mesh 4 đỉnh/4 tam giác, 3 xương, clip ClipA 5,96s = 143f@24', 'FAIL', e.message)); }
      try {
        const ins = inspectTree(parseAsciiText(CUBE_ASCII), 'ascii');
        const ok = ins.version === 7400 && ins.format === 'ascii' && ins.formatVi === 'Văn bản (ASCII)' && ins.meshes.length === 1 && ins.bones.length === 0 && ins.stacks.length === 0 && ins.objects >= 1;
        rows.push(row('AL', 'Hồ sơ file · cây ASCII: định dạng ASCII, FBX 7400, 1 mesh, 0 xương, 0 clip',
          ok ? 'PASS' : 'FAIL', `FBX ${ins.version} · ${ins.formatVi} · ${ins.meshes.length} mesh · ${ins.bones.length} xương · ${ins.stacks.length} clip`));
      } catch (e) { rows.push(row('AL', 'Hồ sơ file · cây ASCII: định dạng ASCII, FBX 7400, 1 mesh, 0 xương, 0 clip', 'FAIL', e.message)); }
      try {
        const tree = synthTree();
        const checks = checkIntegrity(tree, inspectTree(tree, 'binary'));
        const fails = checks.filter(c => c.level === 'fail');
        const warns = checks.filter(c => c.level === 'warn');
        const codes = checks.map(c => c.code);
        const ok = fails.length === 0 && codes.includes('tex-ext-mismatch') && codes.includes('bone-no-cluster') && warns.some(c => c.code === 'tex-ext-mismatch');
        rows.push(row('AL', 'Kiểm toàn vẹn · cây tổng hợp: 0 lỗi, có cảnh báo texture sai đuôi + xương Spine không có da',
          ok ? 'PASS' : 'FAIL', `${fails.length} lỗi · ${warns.length} cảnh báo · ${checks.filter(c => c.level === 'ok').length} đạt / ${checks.length} mục`,
          codes.join(', ')));
        const checksLying = checkIntegrity(synthTree(), inspectTree(synthTree(), 'binary'), { longAxis: 'Z', longSize: 2, height: 0.82, trueHeight: 2 });
        const okLying = checksLying.some(c => c.code === 'mesh-lying' && c.level === 'warn');
        rows.push(row('AL', 'Kiểm toàn vẹn · mesh nằm dọc Z (dài 2 m, trục Y 0,82 m) → cảnh báo mesh-lying',
          okLying ? 'PASS' : 'FAIL', checksLying.filter(c => c.code === 'mesh-lying').map(c => c.msg.slice(0, 80)).join('') || 'không có cảnh báo'));
        const broken = synthTree();
        const objs = broken.top.find(n => n.name === 'Objects');
        const cv = objs.kids.find(o => o.name === 'AnimationCurve');
        cv.kids.find(k => k.name === 'KeyValueFloat').props[0] = Float32Array.from([0, 1, 2]);
        broken.top.find(n => n.name === 'Connections').kids.push({ name: 'C', props: ['OO', 9999, 2001], kids: [] });
        const checks2 = checkIntegrity(broken);
        const fails2 = checks2.filter(c => c.level === 'fail');
        const ok2 = fails2.some(c => c.code === 'dangling-conn') && fails2.some(c => c.code === 'curve-broken');
        rows.push(row('AL', 'Kiểm toàn vẹn · cây hỏng: kết nối treo (id 9999) + curve lệch KeyTime/KeyValueFloat → 2 lỗi',
          ok2 ? 'PASS' : 'FAIL', `${fails2.length} lỗi: ${fails2.map(c => c.code).join(', ')}`));
      } catch (e) { rows.push(row('AL', 'Kiểm toàn vẹn · cây tổng hợp / cây hỏng', 'FAIL', e.message)); }
      try {
        const a = { name: 'a.fbx', size: 100, hash: 'aaaa0001', inspect: inspectTree(synthTree(), 'binary'), measure: null };
        const bTree = synthTree();
        bTree.top.find(n => n.name === 'Objects').kids.find(o => o.name === 'AnimationStack').props[1] = 'ClipB\x00\x01AnimStack';
        const b = { name: 'b.fbx', size: 101, hash: 'aaaa0001', inspect: inspectTree(bTree, 'binary'), measure: null };
        const same = compareReports([a, a]);
        const diff = compareReports([a, b]);
        const ok = same.diff === 0 && /Giống hệt/.test(same.verdict)
          && diff.diff === 1 && diff.rows.find(r => r.label === 'Tên clip').same === false
          && diff.rows.find(r => r.label === 'Hash hình học (mesh)').same === true
          && /Cùng mesh, khác clip/.test(diff.verdict);
        rows.push(row('AL', 'So sánh file · giống hệt → 0 mục khác; đổi tên clip → 1 mục khác, kết luận "Cùng mesh, khác clip"',
          ok ? 'PASS' : 'FAIL', `giống nhau: ${same.diff} mục khác · khác clip: ${diff.diff} mục khác — ${diff.verdict}`));
      } catch (e) { rows.push(row('AL', 'So sánh file · giống hệt / đổi tên clip', 'FAIL', e.message)); }
      try {
        const sc = SK.newScene('al-measure'); sc.source = 'fbx';
        sc.meshes.push({ name: 'm', pos: new Float32Array([0, 0, 0, 1, 2, 0.5, -0.5, 1, 0]), nrm: new Float32Array(9), uv: null, jnt: new Uint16Array(12), wgt: new Float32Array(12), idx: new Uint32Array([0, 1, 2]) });
        sc.anims.push({ name: 'Run', fps: 30, n: 61, tracks: new Map() });
        const m = measureScene(sc);
        const ok = Math.abs(m.height - 2) < 1e-9 && Math.abs(m.width - 1.5) < 1e-9 && Math.abs(m.depth - 0.5) < 1e-9 && m.verts === 3 && m.tris === 1
          && m.clips.length === 1 && m.clips[0].name === 'Run' && Math.abs(m.clips[0].durationSec - 2) < 1e-9;
        rows.push(row('AL', 'Đo scene · hộp bao: cao 2 m, rộng 1,5 m, sâu 0,5 m; clip Run 61f@30 = 2,00 giây',
          ok ? 'PASS' : 'FAIL', `cao ${m.height} m · rộng ${m.width} m · sâu ${m.depth} m · ${m.verts} đỉnh · clip ${m.clips[0].durationSec.toFixed(2)}s`));
      } catch (e) { rows.push(row('AL', 'Đo scene · hộp bao + thời lượng clip', 'FAIL', e.message)); }
      if (typeof SK === 'undefined' || typeof SK.worldRest !== 'function' || typeof SK.skinPositions !== 'function' || typeof M === 'undefined' || typeof M.m4I !== 'function') {
        rows.push(row('AL', 'Đo scene · hộp bao sau skin (cần SK/M trong trang)', 'INFO', 'chưa có SK/M — bỏ qua', 'chạy trong trang bvh.html sẽ có đủ module'));
      } else {
        try {
          const sc = SK.newScene('al-measure-skin'); sc.source = 'fbx';
          sc.nodes.push({ name: 'Root', type: 'Root', parent: null, children: [1], t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
          sc.nodes.push({ name: 'Bone1', type: 'LimbNode', parent: 0, children: [], t: [0, 1, 0], r: [0, 0, 0, 1], s: [1, 1, 1] });
          sc.joints = [0, 1];
          sc.ibm = [M.m4I(), M.m4I()];
          const jnt = new Uint16Array(8), wgt = new Float32Array(8);
          jnt[0] = 1; wgt[0] = 1; jnt[4] = 1; wgt[4] = 1;
          sc.meshes.push({ name: 'm', pos: new Float32Array([0, 0, 0, 0, 0.5, 0]), nrm: new Float32Array(6), uv: null, jnt, wgt, idx: new Uint32Array([0, 1, 0]) });
          const m = measureScene(sc);
          const ok = m.skinned === true && Math.abs(m.height - 0.5) < 1e-6 && Math.abs(m.skinnedMin[1] - 1) < 1e-6 && Math.abs(m.skinnedMax[1] - 1.5) < 1e-6;
          rows.push(row('AL', 'Đo scene · hộp bao sau skin: mesh y=0..0,5 gắn xương con ở y=1 → hộp skin y=1..1,5',
            ok ? 'PASS' : 'FAIL', `skinned=${m.skinned} · cao ${m.height} m · y ${m.skinnedMin ? m.skinnedMin[1].toFixed(2) + '..' + m.skinnedMax[1].toFixed(2) : '?'}`));
        } catch (e) { rows.push(row('AL', 'Đo scene · hộp bao sau skin', 'FAIL', e.message)); }
      }
      try {
        const okMime = mimeFromBytes(new Uint8Array([0x89, 0x50, 0x4E, 0x47])) === 'image/png'
          && mimeFromBytes(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0])) === 'image/jpeg'
          && mimeFromBytes(new Uint8Array([0x47, 0x49, 0x46, 0x38])) === 'image/gif'
          && mimeFromBytes(new Uint8Array([1, 2, 3, 4])) === '' && mimeFromBytes(null) === '';
        rows.push(row('AL', 'Nhận diện ảnh nhúng · magic bytes: PNG / JPEG / GIF / lạ → rỗng',
          okMime ? 'PASS' : 'FAIL', 'PNG=' + mimeFromBytes(new Uint8Array([0x89, 0x50, 0x4E, 0x47])) + ' · JPEG=' + mimeFromBytes(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0]))));
        const sc = mkScene({ meshes: 1, verts: 8, joints: 2, skinned: true, clips: 1 });
        sc.anims[0].name = 'Attack';
        const okRename = renameClip(sc, 'Attack', 'TanCong') === true && sc.anims[0].name === 'TanCong'
          && renameClip(sc, 'TanCong', '  ') === false && renameClip(sc, 'KhongCo', 'X') === false;
        rows.push(row('AL', 'Đổi tên clip · đổi được, tên rỗng / clip không có → từ chối',
          okRename ? 'PASS' : 'FAIL', `sau đổi: ${sc.anims[0].name}`));
      } catch (e) { rows.push(row('AL', 'Nhận diện ảnh nhúng / đổi tên clip', 'FAIL', e.message)); }
      if (typeof FBX === 'undefined' || typeof FBX.write !== 'function' || typeof FBX.parse !== 'function' || typeof SK === 'undefined') {
        rows.push(row('AL', 'Xuất FBX chuẩn hoá · vòng tròn ghi → đọc lại (cần FBX/SK trong trang)', 'INFO', 'chưa có FBX/SK — bỏ qua', 'chạy trong trang bvh.html sẽ có đủ module'));
      } else {
        try {
          const sc = mkScene({ meshes: 1, verts: 8, joints: 2, skinned: true, clips: 1 });
          sc.anims[0].name = 'Attack';
          // FBX.write đọc sc.ibm[k] cho cluster Transform + pose — scene tổng hợp
          // không có ibm nên phải đặt ma trận đơn vị, không thì M.m4inv(undefined) ném lỗi
          if (typeof M !== 'undefined' && M.m4I) sc.ibm = sc.joints.map(() => M.m4I());
          const full = exportFbx(sc, { preset: 'full', name: 'al-test' });
          const head = new TextDecoder().decode(full.subarray(0, 20));
          const back = await verifyExported(full);
          const rig = exportFbx(sc, { preset: 'rig', name: 'al-test' });
          const backRig = await verifyExported(rig);
          const renamed = exportFbx(sc, { preset: 'anim', clipName: 'TanCong', name: 'al-test' });
          const backRen = await verifyExported(renamed);
          const ok = head.indexOf('Kaydara FBX Binary') === 0 && full.length > 1000
            && back.mesh === 1 && back.joints === 2 && back.clips === 1 && back.clipNames[0] === 'Attack'
            && backRig.mesh === 0 && backRig.clips === 0 && backRig.joints === 2
            && backRen.mesh === 0 && backRen.clips === 1 && backRen.clipNames[0] === 'TanCong';
          rows.push(row('AL', 'Xuất FBX chuẩn hoá · full/rig/anim + đổi tên clip: ghi ra nhị phân, đọc lại đúng mesh/xương/clip',
            ok ? 'PASS' : 'FAIL', `full: ${back.mesh} mesh/${back.joints} xương/${back.clips} clip · rig: ${backRig.mesh} mesh/${backRig.clips} clip · anim đổi tên: ${backRen.clipNames.join(', ')}`));
        } catch (e) { rows.push(row('AL', 'Xuất FBX chuẩn hoá · vòng tròn ghi → đọc lại (cần FBX/SK trong trang)', 'FAIL', e.message)); }
      }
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
    inspectTree, inspectBuffer, checkIntegrity, mimeFromBytes, boneGroup, TICKS_PER_SEC,
    measureScene, compareReports,
    PRESETS, renameClip, exportFbx, verifyExported,
    runTests,
  };
  if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.FBX2 = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FBX2;
