"use strict";
/* ===================================================================================
   314_ui_glb2fbx.js — Đội 3 (vòng GLB→FBX): UI chuyển GLB → FBX trực tiếp, tab 4 · Xuất
   • Chỉ là UI — KHÔNG viết logic chuyển đổi. Mọi chuyển đổi gọi đúng hợp đồng Đội 2:
       window.GLB2FBX.convert(arrayBuffer, { onProgress(pct, stepLabel, etaMs),
                                              isCancelled() }) → { bytes, filename, report }
       window.GLB2FBX.verifyBack(bytes) → { verts, polys, bones, clips, textures, ok }
     Nếu window.GLB2FBX chưa có (Đội 2 chưa xong / 313 chưa nạp): panel vẫn mount,
     nút Chuyển bị khoá kèm ghi chú "chờ Đội 2", KHÔNG tự viết lại logic convert.
   • Điểm vào: mục mới "Chuyển GLB → FBX (trực tiếp)" trong tab 4 · Xuất (#p-exp),
     theo AUDIT-GLB2FBX.md §6.1 (không mở rộng tab FBX nâng cao 63/64 — tab đó chỉ
     nhận đầu vào .fbx, sửa disabled-logic của nó là ngoài phạm vi Đội 3).
   • Id (theo audit): #g2fFile (chọn file GLB) / #g2fGo (chuyển) / #g2fOut (kết quả).
     Thêm: #g2fCancel (huỷ thật), #g2fUseScene (dùng GLB đang mở), #g2fDl (tải .fbx).
   • KHÔNG qua cổng xuất cũ: nút mới có id riêng, không nằm trong EXPORT_BUTTONS
     (34_rigcheck.js:548), không đi qua enable() ở 12_ui.js:123 (S.anim && S.target).
     File 0 clip chuyển được — không yêu cầu có clip, không cần rig đích.
   • Tiến trình thật: % + bước hiện tại + thời gian đã chạy + ETA + nút Huỷ hoạt động
     thật (cờ cancelled → isCancelled() mà convert phải kiểm tra giữa chừng).
   • Sau chuyển: đối chiếu verify-back (verts/xương/clip/texture trước/sau) + cảnh báo
     thành thật những gì bị mất (v1 chỉ giữ texture màu baseColor — normal +
     metallicRoughness MẤT; fps giữ theo lưới sampler gốc, clip 1 key về 30 fps;
     scale/morph MẤT). Không ghi "giữ nguyên 100%".
   • "Dùng GLB đang mở": CHỈ bật khi rig đích hiện tại có nguồn GLB (S.target.source
     === 'glb' và còn extra.gltf) — dựng lại byte GLB bằng GLTF.write(keepOriginal)
     rồi đưa vào convert. File gốc sau khi import không còn giữ byte gốc nên
     trường hợp còn lại nút này tắt kèm lý do (v1).
   =================================================================================== */
(() => {
  const A = window.BVHAPP; if (!A) return;
  const S = A.S, $ = id => document.getElementById(id);
  const pane = $('p-exp'); if (!pane || $('g2fFile')) return;
  const esc = A.esc || (s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));

  const MAX_BYTES = 50 * 1024 * 1024; // 50 MB — cùng giới hạn IMPORT (36_import.js:12)
  const fmtInt = n => String(n == null ? '—' : n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fmtMB = b => (b / 1048576).toFixed(2) + ' MB';
  const fmtDur = ms => ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s';
  const fmtEta = ms => ms == null || !isFinite(ms) || ms < 0 ? '—' : ms < 1000 ? '< 1 s' : Math.ceil(ms / 1000) + ' s';

  /* ---------- section trong tab 4 · Xuất ---------- */
  const sec = document.createElement('div');
  sec.id = 'g2fSec';
  sec.innerHTML = `
  <h3>Chuyển GLB → FBX (trực tiếp)</h3>
  <div class="note">Chuyển file <b>.glb</b> thành <b>.fbx nhị phân 7.4</b> ngay trên điện thoại, <b>không cần clip, không cần làm rig đích, không qua cổng kiểm tra rig</b> (nút này không nằm trong EXPORT_BUTTONS). File <b>0 clip vẫn chuyển được</b>. File gốc không bị đổi; tên file ra = tên GLB + <span class="mono">.fbx</span>.</div>
  <div class="note" id="g2fLimit"><b>Giới hạn v1 — đọc kỹ trước khi chuyển:</b> chỉ giữ <b>texture màu (baseColor)</b> — texture <b>normal + metallic-roughness bị mất</b>; <b>fps giữ theo lưới thời gian gốc của GLB</b> (clip 24 fps giữ 24 fps; clip chỉ có 1 key thời gian thì về 30 fps — xem cảnh báo sau chuyển); animation <b>scale + morph/blendshape bị mất</b>; chỉ giữ skin lớn nhất. FBX ra <b>không giữ nguyên 100%</b> file GLB — xem bảng đối chiếu sau khi chuyển.</div>
  <div class="note" id="g2fWait" style="display:none;border-color:#7a6a2e;background:#2a2417">Module chuyển đổi <span class="mono">window.GLB2FBX</span> (src/313_glb2fbx.js, Đội 2) <b>chưa nạp</b> — panel này chỉ xem trước giao diện, chưa chuyển được. Chờ Đội 2 xong rồi tải lại trang.</div>
  <div class="row"><label class="file" id="g2fPick" style="text-align:center;padding:14px;font-size:15px;min-height:44px">📂 Chọn file .glb…<input type="file" id="g2fFile" accept=".glb" hidden></label></div>
  <div class="row"><span class="mono" id="g2fSrc">Chưa chọn file.</span></div>
  <div class="row"><button class="btn ok" id="g2fGo" style="min-height:44px" disabled>Chuyển thành .fbx</button>
  <button class="btn sec" id="g2fUseScene" style="min-height:44px" disabled>Dùng GLB đang mở trong scene</button>
  <button class="btn sec" id="g2fCancel" style="min-height:44px;display:none">Huỷ</button></div>
  <div class="note" id="g2fSceneNote" style="display:none"></div>
  <div id="g2fOut"></div>`;
  pane.appendChild(sec);
  // Tiến trình render sẵn (ẩn) ngay lúc mount để test BA + probe kiểm được
  // #g2fBar/#g2fPct mà không cần chạy convert trước (trước đây 2 id này chỉ
  // xuất hiện khi convert bắt đầu nên hàng test "nút Huỷ + tiến trình" FAIL oan).
  $('g2fOut').innerHTML = progressHtml();

  /* ---------- trạng thái ---------- */
  let fileBuf = null, fileName = '', before = null; // before: đếm từ GLB gốc (parse + JSON chunk)
  let busy = false, cancelled = false, t0 = 0, lastBytes = null, lastName = '';

  const hasModule = () => typeof window !== 'undefined' && !!window.GLB2FBX
    && typeof window.GLB2FBX.convert === 'function' && typeof window.GLB2FBX.verifyBack === 'function';
  const sceneGlbReady = () => !!(S.target && S.target.source === 'glb' && S.target.extra && S.target.extra.gltf);
  function refresh() {
    $('g2fWait').style.display = hasModule() ? 'none' : '';
    $('g2fGo').disabled = busy || !hasModule() || !fileBuf;
    $('g2fUseScene').disabled = busy || !hasModule() || !sceneGlbReady();
    $('g2fCancel').style.display = busy ? '' : 'none';
    const sn = $('g2fSceneNote');
    if (!S.target) { sn.style.display = ''; sn.textContent = 'Chưa có model nào mở trong scene — muốn chuyển model đang mở, nhập GLB ở tab Rig đích trước.'; }
    else if (!sceneGlbReady()) { sn.style.display = ''; sn.textContent = 'Model đang mở (' + (S.target.name || '?') + ') không phải GLB gốc (nguồn: ' + (S.target.source || '?') + ') — v1 chưa chuyển được model đang mở, hãy chọn file .glb ở trên.'; }
    else { sn.style.display = ''; sn.textContent = 'Model đang mở là GLB (' + (S.target.name || '?') + ' · ' + (S.target.joints ? S.target.joints.length : 0) + ' xương · ' + ((S.target.anims || []).length) + ' clip) — bấm "Dùng GLB đang mở trong scene" để chuyển thẳng.'; }
  }

  /* ---------- đếm "trước" từ byte GLB (chỉ đọc, không đổi file) ---------- */
  function glbJsonInfo(buf) {
    try {
      const dv = new DataView(buf);
      if (dv.getUint32(0, true) !== 0x46546C67) return null;
      const len = dv.getUint32(12, true), type = dv.getUint32(16, true);
      if (type !== 0x4E4F534A) return null;
      const g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, len)));
      return { images: (g.images || []).length, animNames: (g.animations || []).map(a => a.name || ''), meshes: (g.meshes || []).length };
    } catch (e) { return null; }
  }
  function countBefore(buf) {
    const sc = GLTF.parse(buf.slice(0)); // parse trên bản copy — không đổi buf gốc
    const verts = sc.meshes.reduce((s, m) => s + m.pos.length / 3, 0);
    const polys = sc.meshes.reduce((s, m) => s + m.idx.length / 3, 0);
    const textures = sc.meshes.filter(m => m.image && m.image.bytes).length;
    const info = glbJsonInfo(buf) || {};
    return { verts, polys, bones: sc.joints.length, meshes: sc.meshes.length,
      clips: sc.anims.length, clipList: sc.anims.map(a => ({ name: a.name, frames: a.n, fps: a.fps })),
      textures, fileImages: info.images != null ? info.images : textures };
  }

  /* ---------- tiến trình ---------- */
  function showProgress(pct, step, etaMs) {
    const el = $('g2fProg'); if (!el) return;
    el.style.display = '';
    $('g2fBar').style.width = Math.max(0, Math.min(100, pct)) + '%';
    $('g2fPct').textContent = Math.round(pct) + '%';
    $('g2fStep').textContent = step || '';
    $('g2fTime').textContent = 'đã chạy ' + fmtDur(performance.now() - t0);
    $('g2fEta').textContent = 'còn ~' + fmtEta(etaMs != null ? etaMs : (pct > 2 ? (performance.now() - t0) * (100 - pct) / pct : null));
  }
  function progressHtml() {
    return `<div id="g2fProg" style="display:none;margin-top:8px">
      <div style="display:flex;justify-content:space-between"><span class="mono" id="g2fStep">…</span><b id="g2fPct">0%</b></div>
      <div style="height:10px;border:1px solid #3a4150;border-radius:5px;overflow:hidden;margin:4px 0">
        <div id="g2fBar" style="height:100%;width:0%;background:#4c9aff"></div></div>
      <div class="mono"><span id="g2fTime">đã chạy 0 ms</span> · <span id="g2fEta">còn ~—</span></div></div>`;
  }

  /* ---------- báo cáo sau chuyển (số liệu từ report của 313 + verifyBack) ----------
     report = { source: {verts, polys, bones, clips:[{name,frames,fps}], textures:[{name,w,h,kind}], skins},
                result: {verts, polys, bones, clips:[...], textures:[{name,w,h,kind}], bytes, skins},
                dropped: [...], warnings: [...] } — dùng đúng shape này, không đoán. */
  function renderReport(res, back) {
    const rep = res.report || {};
    const src = rep.source || {}, resF = rep.result || {};
    const bf = before || {};
    const b = { verts: src.verts != null ? src.verts : bf.verts, polys: src.polys != null ? src.polys : bf.polys,
      bones: src.bones != null ? src.bones : bf.bones, clips: (src.clips || bf.clipList || []).length,
      fileImages: (src.textures || []).length || bf.fileImages, clipList: src.clips || bf.clipList || [] };
    const dropped = rep.dropped || [], warnings = rep.warnings || [];
    const clipRows = (b.clipList || []).map(c =>
      `<tr><td>${esc(c.name)}</td><td class="mono">${fmtInt(c.frames)}f @ ${c.fps} fps</td></tr>`).join('');
    const texLost = Math.max(0, (b.fileImages || 0) - (back.textures || 0));
    const out = $('g2fOut');
    out.innerHTML = progressHtml() + `
    <div class="kv" style="margin-top:8px">
      <b>File ra</b><span>${esc(res.filename || lastName)} · ${fmtMB(res.bytes.length || res.bytes.byteLength || 0)}</span>
      <b>Đỉnh (verts)</b><span>${fmtInt(b.verts)} → ${fmtInt(back.verts)} ${back.verts === b.verts ? '· khớp' : '· KHÁC'}</span>
      <b>Tam giác (polys)</b><span>${fmtInt(b.polys)} → ${fmtInt(back.polys)} ${back.polys === b.polys ? '· khớp' : '· KHÁC'}</span>
      <b>Xương</b><span>${fmtInt(b.bones)} → ${fmtInt(back.bones)} ${back.bones === b.bones ? '· khớp' : '· KHÁC'}</span>
      <b>Clip</b><span>${fmtInt(b.clips)} → ${fmtInt(Array.isArray(back.clips) ? back.clips.length : back.clips)} ${(Array.isArray(back.clips) ? back.clips.length : back.clips) === b.clips ? '· khớp' : '· KHÁC'}</span>
      <b>Texture</b><span>${fmtInt(b.fileImages)} ảnh trong GLB → ${fmtInt(back.textures)} texture trong FBX ${texLost > 0 ? '· <b>MẤT ' + texLost + ' (chỉ giữ baseColor — đã báo trước)</b>' : '· khớp'}</span>
      <b>Kiểm lại</b><span>${back.ok === false ? '<b>FBX đọc lại LỖI — đừng dùng file này</b>' : 'FBX đọc lại được bằng FBX.parse (verify-back)'}</span>
    </div>
    ${clipRows ? `<h3>Clip trong file gốc (${b.clips})</h3><table><tr><th>Tên clip</th><th>Frame / fps (giữ theo lưới sampler gốc)</th></tr>${clipRows}</table>` : '<div class="note">File gốc <b>0 clip</b> — chuyển mesh + rig + skin, không có animation (đúng thiết kế: 0 clip vẫn chuyển được).</div>'}
    <div class="note" style="border-color:#7a6a2e;background:#2a2417"><b>Những gì đã mất ở v1 (thành thật):</b> texture normal + metallic-roughness (${texLost} ảnh) — nhân vật sẽ phẳng hơn khi render; animation scale + morph/blendshape (nếu có) đã bỏ.${dropped.length ? '<br>Đã bỏ: ' + esc(dropped.join(' | ')) : ''}${warnings.length ? '<br>Cảnh báo: ' + esc(warnings.join(' | ')) : ''}</div>
    <div class="row"><button class="btn ok" id="g2fDl" style="min-height:44px">Tải ${esc(res.filename || lastName)}</button></div>`;
    $('g2fDl').onclick = () => dlFile(lastBytes, lastName);
    try { if (A.log) A.log(`GLB→FBX: ${fileName} → ${lastName} (${fmtMB(lastBytes.length)}) · verts ${b.verts}→${back.verts} · xương ${b.bones}→${back.bones} · clip ${b.clips}→${Array.isArray(back.clips) ? back.clips.length : back.clips} · texture ${b.fileImages}→${back.textures}`); } catch (e) { /* log lỗi thì thôi */ }
  }
  function dlFile(bytes, name) {
    const b = bytes instanceof Blob ? bytes : new Blob([bytes], { type: 'application/octet-stream' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------- chạy chuyển đổi ---------- */
  async function runConvert(buf, name) {
    if (busy) return;
    if (!hasModule()) { $('g2fOut').innerHTML = '<div class="note" style="border-color:#7a2e2e;background:#2a1717">Chưa chuyển được: module <span class="mono">window.GLB2FBX</span> (313) chưa nạp — chờ Đội 2.</div>'; return; }
    busy = true; cancelled = false; t0 = performance.now();
    $('g2fOut').innerHTML = progressHtml();
    showProgress(0, 'Chuẩn bị…', null);
    refresh();
    try {
      const res = await window.GLB2FBX.convert(buf, {
        filename: name,
        onProgress: (pct, step, etaMs) => { if (!cancelled) showProgress(pct, step, etaMs); },
        isCancelled: () => cancelled
      });
      if (cancelled) { $('g2fOut').innerHTML = '<div class="note">Đã huỷ giữa chừng — không có file FBX nào được tạo/tải.</div>'; return; }
      const bytes = res.bytes;
      lastBytes = bytes; lastName = res.filename || name.replace(/\.glb$/i, '') + '.fbx';
      showProgress(96, 'Đọc lại FBX để kiểm (verify-back)…', null);
      const back = await window.GLB2FBX.verifyBack(bytes); // verifyBack là async (Promise) — 313
      showProgress(100, 'Xong.', 0);
      renderReport(res, back || {});
    } catch (err) {
      const aborted = cancelled || err.code === 'CANCELLED' || err.code === 'ABORTED' || /huỷ|huy|abort|cancel/i.test(err.message || '');
      $('g2fOut').innerHTML = aborted
        ? '<div class="note">Đã huỷ giữa chừng — không có file FBX nào được tạo/tải.</div>'
        : '<div class="note" style="border-color:#7a2e2e;background:#2a1717">Chuyển lỗi: ' + esc(err.message || err) + '</div>';
    } finally { busy = false; refresh(); }
  }

  /* ---------- sự kiện ---------- */
  $('g2fFile').addEventListener('change', async ev => {
    const f = ev.target.files && ev.target.files[0]; if (!f) return;
    if (!/\.glb$/i.test(f.name)) { $('g2fSrc').textContent = 'Chỉ nhận file .glb — đã chọn "' + f.name + '".'; fileBuf = null; before = null; refresh(); return; }
    if (f.size > MAX_BYTES) { $('g2fSrc').textContent = 'File nặng ' + fmtMB(f.size) + ', vượt giới hạn 50 MB trên điện thoại — hãy tối ưu/giảm dung lượng rồi nhập lại.'; fileBuf = null; before = null; refresh(); return; }
    try {
      const buf = await f.arrayBuffer();
      const cnt = countBefore(buf); // GLTF.parse lỗi → file hỏng, báo ngay, không cho chuyển
      fileBuf = buf; fileName = f.name; before = cnt;
      $('g2fSrc').innerHTML = 'Đã chọn <b>' + esc(f.name) + '</b> · ' + fmtMB(f.size) + ' · ' + fmtInt(cnt.verts) + ' đỉnh · ' + fmtInt(cnt.bones) + ' xương · ' + fmtInt(cnt.clips) + ' clip · ' + fmtInt(cnt.fileImages) + ' ảnh';
      $('g2fOut').innerHTML = '';
    } catch (err) {
      fileBuf = null; before = null;
      $('g2fSrc').textContent = 'File GLB lỗi, không đọc được: ' + (err.message || err);
    }
    refresh();
  });
  $('g2fGo').onclick = () => { if (fileBuf) runConvert(fileBuf, fileName); };
  $('g2fCancel').onclick = () => { cancelled = true; $('g2fCancel').disabled = true; const s = $('g2fStep'); if (s) s.textContent = 'Đang huỷ… (chờ convert dừng ở bước kiểm tra tiếp theo)'; };
  $('g2fUseScene').onclick = () => {
    if (!sceneGlbReady()) { refresh(); return; }
    try {
      // Dựng lại byte GLB từ scene đang mở (giữ nguyên GLB gốc, chỉ thay animation).
      const bytes = GLTF.write(S.target, { keepOriginal: true, anims: S.target.anims || [] });
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      try { before = countBefore(buf); } catch (e) { before = null; }
      fileName = (S.target.name || 'model') + '.glb';
      runConvert(buf, fileName);
    } catch (err) {
      $('g2fOut').innerHTML = '<div class="note" style="border-color:#7a2e2e;background:#2a1717">Không dựng lại được byte GLB từ model đang mở: ' + esc(err.message || err) + ' — hãy chọn file .glb ở trên.</div>';
    }
  };

  refresh();
  // Khi user mở tab Xuất thì refresh lại (rig đích có thể đã đổi từ tab khác).
  try { document.querySelectorAll('button[data-t="exp"]').forEach(b => b.addEventListener('click', () => setTimeout(refresh, 0))); } catch (e) { /* thôi */ }

  if (A) A.G2FUI = { version: '314-v1', ids: ['g2fFile', 'g2fGo', 'g2fOut', 'g2fCancel', 'g2fUseScene', 'g2fDl'],
    state: () => ({ hasModule: hasModule(), hasFile: !!fileBuf, busy, cancelled, sceneGlbReady: sceneGlbReady() }) };
})();
