"use strict";
/* ===================================================================================
   313_glb2fbx.js — Đội 2: LOGIC chuyển đổi GLB → FBX (trực tiếp, không qua retarget)
   • Phương án A (AUDIT-GLB2FBX.md §4.1): IMPORT.parseBuffer (36: Draco + 50 MB +
     progress) → GLTF.parse (03) → FBX.write (05, FBX nhị phân 7400) → FBX.parse
     đọc lại kiểm chứng. KHÔNG qua S.target / S.anim / EXPORT_BUTTONS / cổng rig-check
     (34) nên file 0 clip vẫn chuyển được; KHÔNG làm UI (Đội 3), KHÔNG sửa build.py.
   • API cố định cho Đội 3 (UI):
       window.GLB2FBX.convert(arrayBuffer, opts) → Promise<{bytes, filename, report}>
         opts = { filename, onProgress(pct, stepLabel, etaMs), isCancelled(), signal }
         report = { source: {verts, polys, bones, clips, textures, skins},
                    result:  {verts, polys, bones, clips, textures, bytes, skins},
                    dropped: [...], warnings: [...] }
       window.GLB2FBX.verifyBack(bytes) → Promise<{verts, polys, bones, clips, textures, ok}>
   • Hủy thật: isCancelled() được kiểm tra giữa các bước nặng; khi hủy thì ném lỗi
     code 'CANCELLED' và (nếu đang giải mã Draco) abort signal đưa vào IMPORT.
   • Thành thật về mất mát: chỉ giữ texture baseColor; normal / metallicRoughness /
     emissive / occlusion, morph, scale tracks, skin thứ 2+, ảnh URI ngoài, primitive
     không-tam-giác, node phụ đều liệt kê trong report.dropped (xem inspectGltf).
   • fps: GLTF.parse (03) đã tính fps gốc từ lưới sampler times (không còn hard-code
     30); FBX.parse (05) đọc lại fps từng clip từ lưới KeyTime. Không claim giữ 100%.
   =================================================================================== */
const GLB2FBX = (() => {
  const VERSION = '313-1.0.0';
  const MAX_BYTES = (typeof IMPORT !== 'undefined' && IMPORT.MAX_BYTES) || 50 * 1024 * 1024;
  const yieldUI = () => new Promise(r => setTimeout(r, 0));
  const isCancelled = opts => {
    if (opts && typeof opts.isCancelled === 'function') { try { return !!opts.isCancelled(); } catch (e) { return false; } }
    if (opts && opts.signal && opts.signal.aborted) return true;
    return false;
  };
  const cancelErr = () => { const e = new Error('Đã hủy chuyển đổi — không có file FBX dở nào được tạo.'); e.code = 'CANCELLED'; return e; };
  const checkCancelled = opts => { if (isCancelled(opts)) throw cancelErr(); };

  function toArrayBuffer(input) {
    if (input instanceof ArrayBuffer) return input;
    if (ArrayBuffer.isView(input)) return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
    throw new Error('convert() cần ArrayBuffer hoặc Uint8Array của file .glb.');
  }
  function baseName(filename) { return String(filename || 'model.glb').replace(/\.[^.]+$/, '') || 'model'; }
  function need(mod, file) { if (typeof mod === 'undefined') throw new Error('Thiếu module ' + file + ' — tải lại trang rồi thử lại.'); return mod; }

  /* ---------------- đếm từ Scene ---------------- */
  function summarizeScene(sc) {
    const verts = sc.meshes.reduce((s, m) => s + m.pos.length / 3, 0);
    const polys = sc.meshes.reduce((s, m) => s + m.idx.length / 3, 0);
    const tex = sc.meshes.filter(m => m.image && m.image.bytes).length;
    return { verts, polys, bones: sc.joints.length,
      clips: (sc.anims || []).map(a => ({ name: a.name, frames: a.n, fps: a.fps })),
      textures: tex, skins: sc.joints.length ? 1 : 0 };
  }
  function summarizeSceneList(sc) { // textures dạng danh sách (cho report.result)
    return sc.meshes.filter(m => m.image && m.image.bytes).map((m, i) => {
      const sz = imageSize(m.image.bytes) || { w: null, h: null };
      const ext = /png/i.test(m.image.mime || '') ? 'png' : 'jpg';
      return { name: (m.name || 'mesh') + '_basecolor.' + ext, w: sz.w, h: sz.h, kind: 'baseColor' };
    });
  }

  /* ---------------- kích thước ảnh từ header bytes (không cần decode ảnh) ---------------- */
  function imageSize(bytes) {
    try {
      if (!bytes || bytes.length < 24) return null;
      if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) { // PNG: IHDR
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return { w: dv.getUint32(16), h: dv.getUint32(20) };
      }
      if (bytes[0] === 0xFF && bytes[1] === 0xD8) { // JPEG: quét marker tới SOF0/1/2
        let o = 2;
        while (o + 9 < bytes.length) {
          if (bytes[o] !== 0xFF) { o++; continue; }
          const marker = bytes[o + 1];
          if (marker === 0xD9 || marker === 0xDA) break;
          const len = (bytes[o + 2] << 8) | bytes[o + 3];
          if (marker >= 0xC0 && marker <= 0xC2 && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
            const h = (bytes[o + 5] << 8) | bytes[o + 6], w = (bytes[o + 7] << 8) | bytes[o + 8];
            return { w, h };
          }
          o += 2 + len;
        }
      }
    } catch (e) { /* không đọc được header → null */ }
    return null;
  }

  /* ---------------- texture + những gì đã bỏ (đọc từ JSON glTF gốc) ---------------- */
  function inspectGltf(sc) {
    const g = sc.extra && sc.extra.gltf && sc.extra.gltf.json;
    const dropped = [], warnings = [];
    const textures = [];
    if (!g) { warnings.push('Không còn JSON glTF gốc trong scene (sc.extra.gltf thiếu) — không liệt kê được texture phụ / morph / skin đã bỏ.'); return { dropped, warnings, textures }; }
    const images = g.images || [], materials = g.materials || [], texDefs = g.textures || [];
    const useOf = {}; // imageIndex → [kind...]
    const noteUse = (texRef, kind) => { if (texRef && texRef.index != null) { const t = texDefs[texRef.index]; if (t && t.source != null) (useOf[t.source] = useOf[t.source] || []).push(kind); } };
    materials.forEach(m => {
      const p = m.pbrMetallicRoughness || {};
      noteUse(p.baseColorTexture, 'baseColor'); noteUse(p.metallicRoughnessTexture, 'metallicRoughness');
      noteUse(m.normalTexture, 'normal'); noteUse(m.emissiveTexture, 'emissive'); noteUse(m.occlusionTexture, 'occlusion');
    });
    images.forEach((im, i) => {
      const kinds = useOf[i] || [];
      const kind = kinds.includes('baseColor') ? 'baseColor' : (kinds[0] || 'unused');
      let w = null, h = null;
      if (im.bufferView != null) {
        const bv = (g.bufferViews || [])[im.bufferView];
        const bytes = sc.extra.gltf.bin ? sc.extra.gltf.bin.slice(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength) : null;
        const sz = bytes ? imageSize(bytes) : null; if (sz) { w = sz.w; h = sz.h; }
      }
      textures.push({ name: im.name || ('Image_' + i), w, h, kind });
      if (im.bufferView == null) dropped.push('Ảnh "' + (im.name || ('Image_' + i)) + '" tham chiếu file ngoài (URI) — không nhúng được, đã bỏ (03_gltf.js:39-40).');
      if (kinds.length && kind !== 'baseColor') dropped.push('Texture ' + kinds.join('+') + ' "' + (im.name || ('Image_' + i)) + '"' + (w ? ' (' + w + '×' + h + ')' : '') + ' không giữ — FBX writer v1 chỉ nhúng 1 texture baseColor/mesh (03_gltf.js:41-43, 05_fbx.js:280-295).');
      if (!kinds.length) dropped.push('Ảnh "' + (im.name || ('Image_' + i)) + '"' + (w ? ' (' + w + '×' + h + ')' : '') + ' không được material nào dùng — không xuất sang FBX.');
    });
    // skin thứ 2 trở đi
    const skins = g.skins || [];
    if (skins.length > 1) dropped.push('Bỏ ' + (skins.length - 1) + ' skin phụ (' + skins.length + ' skin trong GLB) — parser chỉ giữ skin có nhiều joints nhất (03_gltf.js:35).');
    // morph targets
    (g.meshes || []).forEach(m => (m.primitives || []).forEach(p => {
      if (p.targets && p.targets.length) dropped.push('Morph target (blendshape) của mesh "' + (m.name || 'mesh') + '": ' + p.targets.length + ' target — parser chưa đọc, mất biểu cảm mặt/cười/nháy.');
    }));
    // scale tracks + primitive bị bỏ
    let scaleCh = 0;
    (g.animations || []).forEach(a => (a.channels || []).forEach(c => { if (c.target && c.target.path === 'scale') scaleCh++; }));
    if (scaleCh) dropped.push('Animation scale: ' + scaleCh + ' channel bị bỏ — parser chỉ giữ rotation/translation (03_gltf.js:73).');
    let totalPrims = 0, nonTri = 0;
    (g.meshes || []).forEach(m => (m.primitives || []).forEach(p => {
      totalPrims++;
      if ((p.mode == null ? 4 : p.mode) !== 4 || p.attributes.POSITION == null) nonTri++;
    }));
    const keptPrims = sc.meshes.length, droppedPrims = totalPrims - keptPrims;
    if (nonTri) dropped.push('Bỏ ' + nonTri + ' primitive (không phải tam giác TRIANGLES hoặc thiếu POSITION — 03_gltf.js:50).');
    if (droppedPrims > nonTri) dropped.push('Bỏ thêm ' + (droppedPrims - nonTri) + ' primitive/mesh (mesh không skin mà không có xương tổ tiên — 03_gltf.js:47-52).');
    // node phụ không phải xương/tổ tiên (mesh node không tính: mesh vẫn xuất thành Model ở root)
    const jset = new Set(sc.joints);
    const keep = new Set();
    for (const j of sc.joints) { let p = j; while (p != null) { keep.add(p); p = sc.nodes[p] ? sc.nodes[p].parent : null; } }
    let droppedNodes = 0;
    (g.nodes || []).forEach((n, i) => { if (!jset.has(i) && !keep.has(i) && n.mesh == null) droppedNodes++; });
    if (droppedNodes) dropped.push('Bỏ ' + droppedNodes + ' node phụ (không phải xương/tổ tiên xương: camera/light/empty...) khi ghi FBX — 05_fbx.js:244-261.');
    // fps fallback + clip rỗng + fps khác nhau
    (sc.anims || []).forEach(a => {
      if (a.fpsSource === 'fallback-30') warnings.push('Clip "' + a.name + '": không có sampler times để tính fps (chỉ 1 key) — dùng fps mặc định 30.');
      else if (a.fpsSource) warnings.push('Clip "' + a.name + '": fps ' + a.fps + ' tính từ lưới sampler times (' + a.fpsSource + (a.fpsGrid != null ? ', bước ' + a.fpsGrid + ' s' : '') + ').');
    });
    const fpsSet = [...new Set((sc.anims || []).map(a => a.fps))];
    if (fpsSet.length > 1) warnings.push('Các clip có fps khác nhau (' + fpsSet.join(', ') + ') — CustomFrameRate toàn cục trong FBX chỉ ghi fps clip đầu (05_fbx.js:349); thời lượng từng clip vẫn đúng nhờ KeyTime riêng.');
    if (!(sc.anims || []).length) warnings.push('File gốc không có clip animation nào — FBX xuất ra chỉ có mesh/rig/texture (không có AnimationStack).');
    if (!sc.joints.length) warnings.push('File không có xương — chỉ xuất mesh tĩnh (không có skin).');
    return { dropped, warnings, textures, skins: skins.length };
  }

  /* ---------------- verify-back: đọc lại FBX bằng FBX.parse ---------------- */
  async function verifyBack(bytes) {
    const FBXmod = need(typeof FBX !== 'undefined' ? FBX : undefined, 'FBX (05_fbx.js)');
    let ab;
    try { ab = toArrayBuffer(bytes); } catch (e) { return { verts: 0, polys: 0, bones: 0, clips: [], textures: 0, ok: false, error: e.message }; }
    try {
      const sc = await FBXmod.parse(ab);
      const s = summarizeScene(sc);
      return { verts: s.verts, polys: s.polys, bones: s.bones,
        clips: s.clips.map(c => ({ name: c.name, frames: c.frames, fps: c.fps })),
        textures: s.textures, ok: true };
    } catch (e) {
      return { verts: 0, polys: 0, bones: 0, clips: [], textures: 0, ok: false, error: e.message || String(e) };
    }
  }

  /* ---------------- convert chính ---------------- */
  async function convert(arrayBuffer, opts = {}) {
    const IMPORTmod = need(typeof IMPORT !== 'undefined' ? IMPORT : undefined, 'IMPORT (36_import.js)');
    need(typeof GLTF !== 'undefined' ? GLTF : undefined, 'GLTF (03_gltf.js)');
    const FBXmod = need(typeof FBX !== 'undefined' ? FBX : undefined, 'FBX (05_fbx.js)');
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const now = () => (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const filename = opts.filename || 'model.glb';
    if (!/\.glb$/i.test(filename)) throw new Error('convert() chỉ nhận file .glb — tên file "' + filename + '" có đuôi không hỗ trợ.');
    const outName = baseName(filename) + '.fbx';
    const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const reportProgress = (pct, label) => {
      if (typeof opts.onProgress !== 'function') return;
      const el = now() - t0, eta = pct > 2 ? el * (100 - pct) / pct : null;
      try { opts.onProgress(Math.round(pct), label, eta == null ? null : Math.round(eta)); } catch (e) { /* UI lỗi: không giết convert */ }
    };
    let buf;
    try { buf = toArrayBuffer(arrayBuffer); } catch (e) { throw new Error('Không đọc được file "' + filename + '": ' + e.message); }
    if (!buf.byteLength) throw new Error('File "' + filename + '" rỗng (0 byte).');
    if (buf.byteLength > MAX_BYTES) throw new Error('File nặng ' + (buf.byteLength / 1048576).toFixed(1) + ' MB, vượt giới hạn ' + (MAX_BYTES / 1048576) + ' MB trên điện thoại.');
    checkCancelled(opts);
    reportProgress(2, 'Kiểm tra file');
    await yieldUI(); checkCancelled(opts);

    // 1. Parse GLB qua IMPORT.parseBuffer (Draco + 50 MB + progress). skipHistory: true
    // để convert không ghi thêm lịch sử import / không chạm S.target hay S.anim.
    let sc, importWarns = [];
    try {
      const r = await IMPORTmod.parseBuffer(buf, filename, {
        signal: ctrl ? ctrl.signal : opts.signal,
        skipHistory: true,
        onProgress: p => {
          if (isCancelled(opts) && ctrl) { try { ctrl.abort(); } catch (e) { /* đã abort */ } }
          reportProgress(5 + (p.pct || 0) * 0.5, p.label || 'Phân tích file GLB');
        }
      });
      sc = r.sc; importWarns = r.warns || [];
    } catch (e) {
      if (e && e.code === 'ABORTED') throw cancelErr();
      if (isCancelled(opts)) throw cancelErr();
      throw e;
    }
    await yieldUI(); checkCancelled(opts);
    reportProgress(56, 'Phân tích dữ liệu đã bỏ');

    // 2. Báo cáo nguồn + những gì đã bỏ (trước khi tới writer — audit §4.1/A6)
    const srcCounts = summarizeScene(sc);
    const insp = inspectGltf(sc);
    const source = { verts: srcCounts.verts, polys: srcCounts.polys, bones: srcCounts.bones,
      clips: srcCounts.clips, textures: insp.textures, skins: insp.skins };
    const warnings = [];
    importWarns.forEach(w => { if (!warnings.includes(w)) warnings.push(w); });
    insp.warnings.forEach(w => { if (!warnings.includes(w)) warnings.push(w); });
    await yieldUI(); checkCancelled(opts);

    // 3. Ghi FBX nhị phân 7400 (anims = sc.anims, kể cả [] — file 0 clip vẫn chuyển được)
    reportProgress(62, 'Ghi FBX');
    const bytes = FBXmod.write(sc, sc.anims || [], { withMesh: true, name: baseName(filename) });
    await yieldUI(); checkCancelled(opts);

    // 4. Đọc lại kiểm chứng bằng FBX.parse
    reportProgress(84, 'Đọc lại kiểm chứng');
    const back = await verifyBack(bytes);
    await yieldUI(); checkCancelled(opts);
    if (!back.ok) throw new Error('Ghi FBX xong nhưng đọc lại thất bại: ' + (back.error || 'lỗi không rõ') + ' — file FBX có thể lỗi, không giao cho người dùng.');
    const result = { verts: back.verts, polys: back.polys, bones: back.bones,
      clips: back.clips, textures: summarizeSceneList(sc), bytes: bytes.byteLength,
      skins: srcCounts.skins };
    if (back.verts !== source.verts || back.polys !== source.polys || back.bones !== source.bones)
      warnings.push('Đọc lại FBX thấy khác nguồn: verts ' + source.verts + ' → ' + back.verts + ', polys ' + source.polys + ' → ' + back.polys + ', bones ' + source.bones + ' → ' + back.bones + ' — xem Đội 4 đo lại bằng Blender.');
    const srcClipNames = (source.clips || []).map(c => c.name).join('|');
    const backClipNames = (back.clips || []).map(c => c.name).join('|');
    if (srcClipNames !== backClipNames) warnings.push('Tên clip đọc lại khác nguồn ("' + srcClipNames + '" → "' + backClipNames + '").');
    (back.clips || []).forEach((c, i) => {
      const s = (source.clips || [])[i];
      if (s && (c.frames !== s.frames || c.fps !== s.fps)) warnings.push('Clip "' + c.name + '": frames/fps đọc lại khác nguồn (' + s.frames + 'f @' + s.fps + ' → ' + c.frames + 'f @' + c.fps + ').');
    });
    reportProgress(100, 'Xong');
    return { bytes, filename: outName, report: { source, result, dropped: insp.dropped, warnings } };
  }

  const api = { VERSION, MAX_BYTES, convert, verifyBack, _imageSize: imageSize };
  if (typeof window !== 'undefined') window.GLB2FBX = api;
  return api;
})();
if (typeof module !== 'undefined' && module.exports) module.exports = GLB2FBX;
