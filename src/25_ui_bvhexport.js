"use strict";
/* 25_ui_bvhexport.js — giao diện tab “Xuất BVH” (tạo tab + pane bằng JS, không sửa shell)
   Mẫu theo 23_ui_parts.js: IIFE chạy sau 12_ui.js, dùng A = window.BVHAPP.
   Tab mới: <button data-t="bvh"> trong #tabs + <div class="pane" id="p-bvh"> —
   handler đổi tab sẵn có ở 12_ui.js (delegation trên #tabs) tự nhận nút mới.
   Mọi xuất ở đây đều qua BVHEXPORT (24_bvhexport.js) + A.dl; không đụng nút xuất cũ. */
(() => {
  const A = window.BVHAPP; if (!A || !A.BVHEXPORT) return;
  const S = A.S, B = A.BVHEXPORT, $ = id => document.getElementById(id);
  const P = A.PARTS || (typeof PARTS !== 'undefined' ? PARTS : null);
  const SK = A.SK;
  if ($('p-bvh')) return;   // tránh tạo trùng
  const tabs = $('tabs'); if (!tabs) return;

  const btn = document.createElement('button');
  btn.dataset.t = 'bvh'; btn.textContent = 'Xuất BVH';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-bvh';
  pane.innerHTML = `
  <h3>Xuất BVH riêng</h3>
  <div class="note">Xuất clip đang chọn (hoặc mọi clip) ra file .bvh với skeleton, đơn vị, fps, thứ tự xoay riêng — tách khỏi nút xuất chung ở tab 4. File xuất được đọc lại và kiểm ngay trong trang trước khi bạn tải về.</div>
  <div class="row"><label>Clip</label><select id="bxClip" style="flex:1"></select></div>
  <div class="note mono" id="bxClipInfo">Chưa có clip.</div>
  <h3>Bộ xương đích</h3>
  <div class="row"><label>Skeleton</label><select id="bxSkel" style="flex:1"></select></div>
  <div class="row"><label>Đơn vị</label><select id="bxUnit"><option value="cm" selected>cm</option><option value="m">m</option><option value="inch">inch</option></select>
    <label>Thứ tự xoay</label><select id="bxRot"><option value="ZXY" selected>ZXY (mặc định BVH)</option><option value="ZYX">ZYX</option><option value="XYZ">XYZ</option></select></div>
  <h3>Khung hình &amp; chuyển động</h3>
  <div class="row"><label>FPS</label><select id="bxFps"><option value="" selected>Giữ nguyên</option><option>24</option><option>30</option><option>60</option><option>120</option></select>
    <label><input type="checkbox" id="bxLoopCut"> Cắt 1 chu kỳ lặp</label></div>
  <div class="row"><label>Cắt frame</label><input type="number" id="bxF0" min="0" step="1" placeholder="từ" style="max-width:80px"><span class="mono">→</span><input type="number" id="bxF1" min="0" step="1" placeholder="đến" style="max-width:80px"><span class="mono">trống = hết clip</span></div>
  <div class="row"><label><input type="checkbox" id="bxRootMotion" checked> Root motion</label>
    <label>Khoá root</label><select id="bxRootLock"><option value="xz" selected>Khoá XZ, giữ cao độ</option><option value="full">Khoá hoàn toàn tại frame 0</option></select></div>
  <div class="row"><label><input type="checkbox" id="bxMirror"> Lật gương trái ↔ phải</label>
    <label>Tư thế nghỉ</label><select id="bxRest"><option value="T" selected>T-pose</option><option value="A">A-pose (tay hạ 45°)</option><option value="frame0">Frame đầu</option></select></div>
  <h3>Bộ phận &amp; kênh</h3>
  <div class="row"><label>Bộ phận</label><select id="bxPart" style="flex:1"></select></div>
  <div class="row"><label>Lọc kênh</label><select id="bxChan"><option value="full" selected>Đầy đủ</option><option value="rot">Chỉ xoay (bỏ vị trí root)</option><option value="rootpos">Chỉ vị trí root</option></select>
    <label><input type="checkbox" id="bxNoEnd"> Bỏ khớp End</label></div>
  <div class="note">“Chỉ 1 bộ phận”: các khớp ngoài bộ phận giữ tư thế nghỉ. “Chỉ vị trí root”: các khớp khác 0 kênh — một số phần mềm có thể không đọc được.</div>
  <h3>Tên file</h3>
  <div class="row"><input type="text" id="bxBase" value="mocap" style="flex:1"></div>
  <div class="row"><label>Mẫu tên</label><select id="bxPattern"><option value="{base}_{clip}" selected>{base}_{clip}</option><option value="{clip}">{clip}</option><option value="{base}_{clip}_{skel}">{base}_{clip}_{skel}</option><option value="{base}_{clip}_{fps}">{base}_{clip}_{fps}</option></select>
    <label>Hậu tố</label><input type="text" id="bxSuffix" placeholder="vd: v2" style="max-width:90px"></div>
  <div class="row"><button class="btn sec" id="bxPreview">Xem trước</button><button class="btn" id="bxExportOne">Xuất clip này (.bvh)</button></div>
  <div class="row"><button class="btn sec" id="bxExportAll">Xuất mọi clip (từng file riêng)</button></div>
  <div id="bxPreviewOut"></div>
  <div id="bxVerifyOut"></div>
  <div id="bxOut"></div>
  <h3>Lịch sử xuất (trong phiên này)</h3>
  <div id="bxHist"><div class="note">Chưa xuất file nào trong phiên này.</div></div>
  <div class="row"><button class="btn sec" id="bxClearHist">Xoá lịch sử</button></div>`;
  tabs.parentNode.appendChild(pane);

  /* ---- khởi tạo select ---- */
  $('bxSkel').innerHTML = '<option value="target">Giữ tên của rig đích</option>' +
    Object.entries(SK.PRESETS).map(([k, v]) => `<option value="${k}">${A.esc(v.label)}</option>`).join('');
  const eNames = $('eBvhNames'); $('bxSkel').value = (eNames && eNames.value) || 'mixamo';
  const eUnit = $('eBvhUnit');
  if (eUnit) $('bxUnit').value = eUnit.value === '1' ? 'm' : Math.abs(+eUnit.value - 39.3701) < 0.01 ? 'inch' : 'cm';
  const eName = $('eName'); if (eName && eName.value) $('bxBase').value = eName.value;
  if (P) $('bxPart').innerHTML = '<option value="all">Toàn thân</option>' + P.LIST.map(p => `<option value="${p}">${P.NAME[p]}</option>`).join('');
  else $('bxPart').innerHTML = '<option value="all">Toàn thân</option>';
  $('bxRootLock').disabled = true;
  $('bxRootMotion').onchange = () => { $('bxRootLock').disabled = $('bxRootMotion').checked; };

  const out = h => { $('bxOut').innerHTML = h; };
  const needClip = () => {
    if (!S.target) { out('Chưa có rig đích — mở model ở tab 2 hoặc chờ nhân vật chuẩn tải xong.'); return null; }
    const a = getClip();
    if (!a) { out('Chưa có clip — giải video ở tab 3 hoặc chọn clip mẫu.'); return null; }
    return a;
  };
  function getClip() {
    const v = $('bxClip').value;
    if (v === '__current__') return S.anim;
    const c = (S.clips || [])[+v];
    return c || S.anim;
  }
  function readOpts() {
    return {
      skeleton: $('bxSkel').value, unit: $('bxUnit').value,
      fps: $('bxFps').value ? +$('bxFps').value : null, rotOrder: $('bxRot').value,
      channelFilter: $('bxChan').value, noEnd: $('bxNoEnd').checked,
      rootMotion: $('bxRootMotion').checked, rootLock: $('bxRootLock').value,
      f0: $('bxF0').value === '' ? null : Math.max(0, +$('bxF0').value | 0),
      f1: $('bxF1').value === '' ? null : Math.max(0, +$('bxF1').value | 0),
      loopCut: $('bxLoopCut').checked, mirror: $('bxMirror').checked, restPose: $('bxRest').value,
      part: $('bxPart').value, base: $('bxBase').value || 'mocap',
      namePattern: $('bxPattern').value, nameSuffix: $('bxSuffix').value || '',
    };
  }
  function showVerify(v) {
    if (!v) { $('bxVerifyOut').innerHTML = ''; return; }
    $('bxVerifyOut').innerHTML = `<div class="note">Kiểm lại file vừa xuất: <span class="st ${v.status}">${v.status}</span>` +
      ` khớp ${v.joints.emitted}/${v.joints.expected} (đọc lại ${v.joints.parsed}, End Site ${v.joints.endSites})` +
      ` · frame ${v.frames.parsed}/${v.frames.expected}` +
      ` · lệch max <b>${v.worstMm.toFixed(3)} mm</b>${v.worstJoint ? ' @ ' + A.esc(v.worstJoint.replace('mixamorig:', '')) : ''}` +
      ` · TB ${v.meanMm.toFixed(3)} mm (ngưỡng PASS &lt; 0,5 mm · WARN &lt; 5 mm)` +
      (v.note ? `<br><span class="mono">${A.esc(v.note)}</span>` : '') + '</div>';
  }
  function showPreview(r) {
    const m = r.meta;
    $('bxPreviewOut').innerHTML = `<table>
      <tr><th>Khớp</th><td>${m.joints} (+ ${m.endSites} End Site)</td><th>Frame</th><td>${m.frames}</td></tr>
      <tr><th>Thời lượng</th><td>${m.duration.toFixed(2)} s</td><th>FPS</th><td>${m.fps}</td></tr>
      <tr><th>Dung lượng</th><td>~${(m.bytes / 1024).toFixed(1)} KB</td><th>Skeleton / đơn vị</th><td>${A.esc(m.skeleton)} · ${m.unit} · ${m.rotOrder}</td></tr></table>` +
      (m.applied.length ? `<div class="note">Đã áp dụng: ${A.esc(m.applied.join('; '))}</div>` : '') +
      (m.warnings.length ? `<div class="note">⚠ ${A.esc(m.warnings.join('; '))}</div>` : '') +
      `<pre class="mono" style="white-space:pre-wrap;max-height:220px;overflow:auto">${A.esc(r.head)}</pre>`;
  }
  function renderHist() {
    const h = B.listHistory();
    $('bxHist').innerHTML = h.length ? h.map(e => `<div class="clip"><span class="mono" style="flex:1;white-space:normal;word-break:break-all">${A.esc(e.file)}</span><button class="tbtn" data-dl="${e.id}" title="Tải lại">↻</button><button class="tbtn" data-del="${e.id}" title="Xoá">✕</button></div><div class="note" style="margin:2px 0 6px">${A.esc(e.clip)} · ${A.esc(e.skeleton)} · ${e.unit} · ${e.fps} fps · ${e.frames} frame · ${(e.bytes / 1024).toFixed(0)} KB · ${new Date(e.time).toLocaleString('vi-VN')}</div>`).join('')
      : '<div class="note">Chưa xuất file nào trong phiên này.</div>';
  }
  function saveHist(name, anim, r, opts) {
    B.addHistory({ file: name, clip: anim.name, skeleton: r.meta.skeleton, unit: r.meta.unit, fps: r.meta.fps, frames: r.meta.frames, bytes: r.meta.bytes, opts: { ...opts } });
    renderHist();
  }
  function fileNameFor(anim, r, opts) { return B.fileName(opts.base, anim.name, { ...opts, fps: r.meta.fps }); }

  $('bxPreview').onclick = () => {
    const anim = needClip(); if (!anim) return;
    try { const r = B.preview(S.target, anim, readOpts()); showPreview(r); showVerify(null); out(''); }
    catch (e) { out('Xem trước lỗi: ' + A.esc(e.message)); A.log('Xuất BVH lỗi xem trước: ' + e.message); }
  };
  $('bxExportOne').onclick = () => {
    const anim = needClip(); if (!anim) return;
    const opts = readOpts();
    try {
      const r = B.exportOne(S.target, anim, opts);
      const name = fileNameFor(anim, r, opts);
      A.dl(r.text, name, 'text/plain');
      saveHist(name, anim, r, opts); showVerify(r.verify);
      out(`Đã xuất <b>${A.esc(name)}</b> — ${r.meta.joints} khớp, ${r.meta.frames} frame, ${(r.meta.bytes / 1024).toFixed(1)} KB. Kiểm lại: ${r.verify.status}.`);
      A.log(`Xuất BVH ${name} — ${r.meta.joints} khớp, ${r.meta.frames} frame, kiểm lại ${r.verify.status} (max ${r.verify.worstMm.toFixed(2)} mm)`);
    } catch (e) { out('Xuất lỗi: ' + A.esc(e.message)); A.log('Xuất BVH lỗi: ' + e.message); }
  };
  $('bxExportAll').onclick = async () => {
    if (!S.target) { out('Chưa có rig đích.'); return; }
    const clips = (S.clips && S.clips.length ? S.clips : (S.anim ? [S.anim] : []));
    if (!clips.length) { out('Chưa có clip nào.'); return; }
    const opts = readOpts(); let ok = 0; const fails = [];
    $('bxExportAll').disabled = true;
    for (const c of clips) {
      try {
        const r = B.exportOne(S.target, c, opts);
        const name = fileNameFor(c, r, opts);
        A.dl(r.text, name, 'text/plain');
        saveHist(name, c, r, opts); ok++;
        await new Promise(res => setTimeout(res, 350));   // tránh trình duyệt chặn tải nhiều file
      } catch (e) { fails.push(c.name + ': ' + e.message); }
    }
    $('bxExportAll').disabled = false;
    out(`Đã xuất ${ok}/${clips.length} clip.${fails.length ? ' Lỗi: ' + A.esc(fails.join('; ')) : ''}`);
    A.log(`Xuất BVH hàng loạt: ${ok}/${clips.length} clip`);
  };
  $('bxHist').onclick = e => {
    const dlB = e.target.closest('[data-dl]'), delB = e.target.closest('[data-del]');
    if (delB) { B.removeHistory(+delB.dataset.del); renderHist(); return; }
    if (dlB) {
      const en = B.listHistory().find(x => x.id === +dlB.dataset.dl); if (!en) return;
      const clip = (S.clips || []).find(c => c.name === en.clip) || (S.anim && S.anim.name === en.clip ? S.anim : null);
      if (!clip || !S.target) { out(`Không tải lại được “${A.esc(en.file)}”: clip “${A.esc(en.clip)}” không còn trong trang.`); return; }
      try {
        const r = B.exportOne(S.target, clip, en.opts);
        A.dl(r.text, en.file, 'text/plain');
        out(`Đã tải lại ${A.esc(en.file)} (kiểm lại: ${r.verify.status}, lệch max ${r.verify.worstMm.toFixed(2)} mm).`);
      } catch (err) { out('Tải lại lỗi: ' + A.esc(err.message)); }
    }
  };
  $('bxClearHist').onclick = () => { B.clearHistory(); renderHist(); };

  /* ---- làm mới danh sách clip khi rig/clip đổi hoặc khi mở tab ---- */
  function refreshClips() {
    const sel = $('bxClip'), cur = sel.value;
    sel.innerHTML = `<option value="__current__">Clip đang phát${S.anim ? ' (' + A.esc(S.anim.name) + ')' : ''}</option>` +
      (S.clips || []).map((c, i) => `<option value="${i}">${A.esc(c.name)} (${(c.n / c.fps).toFixed(1)} s)</option>`).join('');
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    $('bxClipInfo').textContent = S.anim && S.target
      ? `${S.anim.name}: ${S.anim.n} frame · ${S.anim.fps} fps · ${(S.anim.n / S.anim.fps).toFixed(2)} s · rig ${S.target.joints.length} xương`
      : 'Chưa có clip.';
    const has = !!(S.anim && S.target);
    for (const id of ['bxPreview', 'bxExportOne', 'bxExportAll']) $(id).disabled = !has;
  }
  S.onAnim.push(refreshClips); S.onTarget.push(refreshClips);
  btn.addEventListener('click', () => setTimeout(refreshClips, 0));
  refreshClips(); renderHist();
})();
