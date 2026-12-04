"use strict";
/* 83_ui_bvhexport.js — giao diện tab "📄 BVH Mixamo/Tripo" (Đội BVH + HỌC RIGIFY, v8)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 25_ui_bvhexport.js).
   Mọi xuất đều qua BVHEXPORT2 (82) → BVHEXPORT (24) + A.dl; không đụng tab "Xuất BVH" cũ.
   Mỗi đích (Mixamo/Tripo) có cài đặt riêng, xem trước cây xương đích, xuất riêng
   từng file, kiểm lại đọc lại ngay trong trang, hàng loạt + lịch sử riêng. */
(() => {
  const A = window.BVHAPP; if (!A || !A.BVHEXPORT2) return;
  const S = A.S, B2 = A.BVHEXPORT2, $ = id => document.getElementById(id);
  if ($('p-bvhx2')) return;
  const tabs = $('tabs'); if (!tabs) return;

  const btn = document.createElement('button');
  btn.dataset.t = 'bvhx2'; btn.textContent = '📄 BVH Mixamo/Tripo';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-bvhx2';
  pane.innerHTML = `
  <h3>📄 Tạo file .BVH riêng cho Mixamo / Tripo</h3>
  <div class="note">Mỗi đích xuất ra <b>file .BVH riêng</b> với cài đặt riêng (tên xương, thứ tự xoay, fps, cắt frame, root motion, tỉ lệ). File nào cũng được <b>đọc lại và kiểm ngay trong trang</b> (đếm khớp + frame + sai số so với clip gốc) trước khi tải về. Dùng chung writer BVH đã có của trang — tab này chỉ là lớp đích + cài đặt + hàng loạt + lịch sử.</div>

  <h3>1 · Đích xuất</h3>
  <div class="btns"><button class="btn" id="bx2Mix">Mixamo</button>
    <button class="btn sec" id="bx2Tri">Tripo</button>
    <span class="mono" id="bx2ProfNote" style="flex:1"></span></div>
  <div class="note mono" id="bx2ProfDesc"></div>

  <h3>2 · Cài đặt riêng của đích đang chọn</h3>
  <div class="row"><label>Thứ tự xoay</label><select id="bx2Rot"><option value="ZXY" selected>ZXY (mặc định BVH)</option><option value="ZYX">ZYX</option><option value="XYZ">XYZ</option></select>
    <label>Đơn vị</label><select id="bx2Unit"><option value="cm" selected>cm</option><option value="m">m</option><option value="inch">inch</option></select></div>
  <div class="row"><label>FPS</label><select id="bx2Fps"><option value="" selected>Giữ nguyên</option><option>24</option><option>30</option><option>60</option><option>120</option></select>
    <label>Tư thế nghỉ</label><select id="bx2Rest"><option value="T" selected>T-pose</option><option value="A">A-pose (tay hạ 45°)</option><option value="frame0">Frame đầu</option></select></div>
  <div class="row"><label>Cắt frame</label><input type="number" id="bx2F0" min="0" step="1" placeholder="từ" style="max-width:80px"><span class="mono">→</span><input type="number" id="bx2F1" min="0" step="1" placeholder="đến" style="max-width:80px"><span class="mono">trống = hết clip</span></div>
  <div class="row"><label><input type="checkbox" id="bx2RootMotion" checked> Root motion</label>
    <label>Khoá root</label><select id="bx2RootLock"><option value="xz" selected>Khoá XZ, giữ cao độ</option><option value="full">Khoá hoàn toàn tại frame 0</option></select>
    <label><input type="checkbox" id="bx2Mirror"> Lật gương</label>
    <label><input type="checkbox" id="bx2LoopCut"> Cắt 1 chu kỳ</label></div>
  <div class="row"><label>Tên file gốc</label><input type="text" id="bx2Base" value="mocap" style="flex:1">
    <label>Hậu tố</label><input type="text" id="bx2Suffix" placeholder="vd: v2" style="max-width:90px"></div>
  <div class="row"><button class="btn sec" id="bx2SaveSet">💾 Lưu cài đặt đích này</button>
    <button class="btn sec" id="bx2ResetSet">↺ Về mặc định đích</button></div>

  <h3>3 · Clip + xem trước cây xương đích</h3>
  <div class="row"><label>Clip</label><select id="bx2Clip" style="flex:1"></select></div>
  <div class="btns"><button class="btn sec" id="bx2Preview">👁 Xem trước cây xương đích</button>
    <button class="btn" id="bx2ExportOne">⬇ Xuất clip này (.bvh)</button>
    <button class="btn" id="bx2ExportBoth">⬇⬇ Xuất cả Mixamo + Tripo</button></div>
  <div id="bx2PreviewOut"></div>
  <div id="bx2VerifyOut"></div>
  <div id="bx2Out"></div>

  <h3>4 · Xuất hàng loạt</h3>
  <div class="note">Tick các clip muốn xuất, chọn đích (hoặc cả 2 đích), mỗi clip ra 1 file riêng.</div>
  <div id="bx2ClipList" class="mono" style="max-height:140px;overflow:auto"></div>
  <div class="row"><label>Đích</label><select id="bx2BatchTarget"><option value="mixamo">Chỉ Mixamo</option><option value="tripo">Chỉ Tripo</option><option value="both" selected>Cả Mixamo + Tripo</option></select>
    <button class="btn" id="bx2ExportBatch">⬇ Xuất hàng loạt</button></div>
  <div id="bx2BatchOut"></div>

  <h3>5 · Lịch sử xuất (phiên này — chỉ metadata + cài đặt, không lưu nội dung file)</h3>
  <div id="bx2Hist"><div class="note">Chưa xuất file nào trong phiên này.</div></div>
  <div class="row"><button class="btn sec" id="bx2ClearHist">🗑 Xoá lịch sử</button></div>

  <h3>6 · Tự kiểm</h3>
  <div class="btns"><button class="btn sec" id="bx2Self">✓ Chạy tự kiểm (BVHEXPORT2.selfCheck)</button></div>
  <div class="mono" id="bx2SelfOut" style="white-space:pre-wrap"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ---- trạng thái ---- */
  let prof = 'mixamo';
  const LS_SET = 'bvh_bvhx2_settings';
  let savedSets = {};
  try { savedSets = JSON.parse(localStorage.getItem(LS_SET) || '{}') || {}; } catch (e) { savedSets = {}; }
  const out = h => { $('bx2Out').innerHTML = h; };
  const needClip = () => {
    if (!S.target) { out('Chưa có rig đích — mở model ở tab 2 hoặc chờ nhân vật chuẩn tải xong.'); return null; }
    const v = $('bx2Clip').value;
    const a = v === '__current__' ? S.anim : (S.clips || [])[+v];
    if (!a) { out('Chưa có clip — giải video ở tab 3 hoặc chọn clip mẫu.'); return null; }
    return a;
  };
  function readOpts() {
    return {
      rotOrder: $('bx2Rot').value, unit: $('bx2Unit').value,
      fps: $('bx2Fps').value ? +$('bx2Fps').value : null, restPose: $('bx2Rest').value,
      f0: $('bx2F0').value === '' ? null : Math.max(0, +$('bx2F0').value | 0),
      f1: $('bx2F1').value === '' ? null : Math.max(0, +$('bx2F1').value | 0),
      rootMotion: $('bx2RootMotion').checked, rootLock: $('bx2RootLock').value,
      mirror: $('bx2Mirror').checked, loopCut: $('bx2LoopCut').checked,
      base: $('bx2Base').value || 'mocap', nameSuffix: $('bx2Suffix').value || '',
    };
  }
  function writeOpts(o) {
    $('bx2Rot').value = o.rotOrder; $('bx2Unit').value = o.unit;
    $('bx2Fps').value = o.fps ? String(o.fps) : ''; $('bx2Rest').value = o.restPose;
    $('bx2F0').value = o.f0 != null ? o.f0 : ''; $('bx2F1').value = o.f1 != null ? o.f1 : '';
    $('bx2RootMotion').checked = o.rootMotion !== false; $('bx2RootLock').value = o.rootLock || 'xz';
    $('bx2Mirror').checked = !!o.mirror; $('bx2LoopCut').checked = !!o.loopCut;
    $('bx2Base').value = o.base || 'mocap'; $('bx2Suffix').value = o.nameSuffix || '';
    $('bx2RootLock').disabled = $('bx2RootMotion').checked;
  }
  function showProfile() {
    const p = B2.profile(prof);
    $('bx2ProfNote').textContent = p.label + ' · skeleton ' + p.skeleton + ' · ' + p.rotOrder + ' · ' + p.unit;
    $('bx2ProfDesc').textContent = p.desc + ' Mẫu tên file: ' + p.namePattern.replace('{base}', 'mocap').replace('{clip}', '<clip>') + '.bvh';
    $('bx2Mix').className = 'btn' + (prof === 'mixamo' ? '' : ' sec');
    $('bx2Tri').className = 'btn' + (prof === 'tripo' ? '' : ' sec');
    writeOpts({ ...B2.settingsFor(prof), ...(savedSets[prof] || {}) });
  }
  function showVerify(v, file) {
    if (!v) { $('bx2VerifyOut').innerHTML = ''; return; }
    $('bx2VerifyOut').innerHTML = `<div class="note">Kiểm lại ${file ? '“' + A.esc(file) + '”' : 'file vừa xuất'}: <span class="st ${v.status}">${v.status}</span>` +
      ` khớp ${v.joints.emitted}/${v.joints.expected} (đọc lại ${v.joints.parsed}, End Site ${v.joints.endSites})` +
      ` · frame ${v.frames.parsed}/${v.frames.expected}` +
      ` · lệch max <b>${v.worstMm.toFixed(3)} mm</b>${v.worstJoint ? ' @ ' + A.esc(String(v.worstJoint).replace('mixamorig:', '')) : ''}` +
      ` · TB ${v.meanMm.toFixed(3)} mm (ngưỡng PASS &lt; 0,5 mm · WARN &lt; 5 mm; chuẩn kiểm lại v7 ≤ 0,03 mm: <b>${v.withinV7 ? 'ĐẠT' : 'chưa đạt'}</b>)` +
      (v.note ? `<br><span class="mono">${A.esc(v.note)}</span>` : '') + '</div>';
  }
  function showPreview(pv) {
    const m = pv.meta;
    const rows = pv.tree.map(t => `<tr><td class="mono">${'&nbsp;'.repeat(t.depth * 3)}${A.esc(t.emitted)}</td><td class="mono">${A.esc(t.name)}${t.role ? ' · ' + A.esc(t.role) : ''}</td></tr>`).join('');
    $('bx2PreviewOut').innerHTML = `<table>
      <tr><th>Khớp</th><td>${m.joints} (+ ${m.endSites} End Site)</td><th>Frame</th><td>${m.frames}</td></tr>
      <tr><th>Thời lượng</th><td>${m.duration.toFixed(2)} s</td><th>FPS</th><td>${m.fps}</td></tr>
      <tr><th>Dung lượng</th><td>~${(m.bytes / 1024).toFixed(1)} KB</td><th>Đích / xoay</th><td>${A.esc(pv.profile)} · ${m.rotOrder} · ${m.unit}</td></tr></table>` +
      (m.applied.length ? `<div class="note">Đã áp dụng: ${A.esc(m.applied.join('; '))}</div>` : '') +
      (m.warnings.length ? `<div class="note">⚠ ${A.esc(m.warnings.join('; '))}</div>` : '') +
      `<table><tr><th>Tên xương sẽ ghi trong file</th><th>Tên gốc trên rig</th></tr>${rows}</table>` +
      `<pre class="mono" style="white-space:pre-wrap;max-height:160px;overflow:auto">${A.esc(pv.head)}</pre>`;
  }
  function renderHist() {
    const h = B2.listHistory();
    $('bx2Hist').innerHTML = h.length ? h.map(e => `<div class="clip"><span class="mono" style="flex:1;white-space:normal;word-break:break-all">${A.esc(e.file)}</span><button class="tbtn" data-dl="${e.id}" title="Tải lại">↻</button><button class="tbtn" data-del="${e.id}" title="Xoá">✕</button></div><div class="note" style="margin:2px 0 6px">${A.esc(e.clip)} · ${A.esc(e.profile)} · ${e.unit} · ${e.fps} fps · ${e.frames} frame · ${(e.bytes / 1024).toFixed(0)} KB · ${new Date(e.time).toLocaleString('vi-VN')}</div>`).join('')
      : '<div class="note">Chưa xuất file nào trong phiên này.</div>';
  }
  function doExportOne(profileId, optsOverride) {
    const anim = needClip(); if (!anim) return null;
    const opts = { ...readOpts(), ...(optsOverride || {}) };
    try {
      const r = B2.exportTarget(S.target, anim, profileId, opts);
      if (!r.ok && !r.file) { out('Xuất lỗi: ' + A.esc(r.error || 'không rõ')); return null; }
      A.dl(r.text, r.file, 'text/plain');
      B2.addHistory({ file: r.file, clip: anim.name, profile: profileId, skeleton: r.meta.skeleton, unit: r.meta.unit, fps: r.meta.fps, frames: r.meta.frames, bytes: r.meta.bytes, opts });
      renderHist(); showVerify(r.verify, r.file);
      out(`Đã xuất <b>${A.esc(r.file)}</b> — ${r.meta.joints} khớp, ${r.meta.frames} frame, ${(r.meta.bytes / 1024).toFixed(1)} KB. Kiểm lại: ${r.verify.status} (lệch max ${r.verify.worstMm.toFixed(3)} mm).`);
      A.log(`Xuất BVH ${profileId} ${r.file} — kiểm lại ${r.verify.status} (max ${r.verify.worstMm.toFixed(2)} mm)`);
      return r;
    } catch (e) { out('Xuất lỗi: ' + A.esc(e.message)); A.log('Xuất BVH ' + profileId + ' lỗi: ' + e.message); return null; }
  }

  $('bx2Mix').onclick = () => { prof = 'mixamo'; showProfile(); $('bx2PreviewOut').innerHTML = ''; showVerify(null); };
  $('bx2Tri').onclick = () => { prof = 'tripo'; showProfile(); $('bx2PreviewOut').innerHTML = ''; showVerify(null); };
  $('bx2RootMotion').onchange = () => { $('bx2RootLock').disabled = $('bx2RootMotion').checked; };
  $('bx2SaveSet').onclick = () => {
    savedSets[prof] = readOpts();
    try { localStorage.setItem(LS_SET, JSON.stringify(savedSets)); } catch (e) {}
    out(`Đã lưu cài đặt đích ${B2.profile(prof).label} (lưu lại sau khi tải lại trang).`);
  };
  $('bx2ResetSet').onclick = () => { delete savedSets[prof]; try { localStorage.setItem(LS_SET, JSON.stringify(savedSets)); } catch (e) {} showProfile(); out('Đã về mặc định đích ' + B2.profile(prof).label + '.'); };

  $('bx2Preview').onclick = () => {
    const anim = needClip(); if (!anim) return;
    try { const pv = B2.previewTree(S.target, anim, prof, readOpts()); showPreview(pv); showVerify(null); out(''); }
    catch (e) { out('Xem trước lỗi: ' + A.esc(e.message)); A.log('BVH Mixamo/Tripo lỗi xem trước: ' + e.message); }
  };
  $('bx2ExportOne').onclick = () => doExportOne(prof);
  $('bx2ExportBoth').onclick = () => {
    const anim = needClip(); if (!anim) return;
    const opts = readOpts();
    try {
      const b = B2.exportBoth(S.target, anim, opts, opts);
      let msg = '';
      for (const key of ['mixamo', 'tripo']) {
        const r = b[key];
        if (r.ok && r.file) {
          A.dl(r.text, r.file, 'text/plain');
          B2.addHistory({ file: r.file, clip: anim.name, profile: key, skeleton: r.meta.skeleton, unit: r.meta.unit, fps: r.meta.fps, frames: r.meta.frames, bytes: r.meta.bytes, opts });
          msg += `<b>${A.esc(r.file)}</b> (${r.verify.status}, lệch max ${r.verify.worstMm.toFixed(3)} mm). `;
        } else msg += `${key}: lỗi ${A.esc(r.error || 'không rõ')}. `;
      }
      renderHist(); showVerify(b.mixamo.ok ? b.mixamo.verify : (b.tripo.ok ? b.tripo.verify : null), b.mixamo.ok ? b.mixamo.file : b.tripo.file);
      out('Đã xuất cả 2 đích: ' + msg);
    } catch (e) { out('Xuất lỗi: ' + A.esc(e.message)); }
  };
  $('bx2ExportBatch').onclick = async () => {
    if (!S.target) { out('Chưa có rig đích.'); return; }
    const picked = [...document.querySelectorAll('.bx2ClipCk:checked')].map(c => (S.clips || []).find(x => x.name === c.value)).filter(Boolean);
    if (!picked.length) { out('Chưa tick clip nào để xuất hàng loạt.'); return; }
    const tgt = $('bx2BatchTarget').value, opts = readOpts();
    const targets = tgt === 'both' ? ['mixamo', 'tripo'] : [tgt];
    $('bx2ExportBatch').disabled = true;
    let ok = 0, total = 0; const fails = [];
    for (const p of targets) {
      for (const c of picked) {
        total++;
        try {
          const r = B2.exportTarget(S.target, c, p, opts);
          A.dl(r.text, r.file, 'text/plain');
          B2.addHistory({ file: r.file, clip: c.name, profile: p, skeleton: r.meta.skeleton, unit: r.meta.unit, fps: r.meta.fps, frames: r.meta.frames, bytes: r.meta.bytes, opts });
          if (r.ok) ok++; else fails.push(r.file + ': kiểm lại ' + r.verify.status);
          await new Promise(res => setTimeout(res, 350));   // tránh trình duyệt chặn tải nhiều file
        } catch (e) { fails.push(c.name + ' → ' + p + ': ' + e.message); }
      }
    }
    $('bx2ExportBatch').disabled = false;
    renderHist();
    $('bx2BatchOut').innerHTML = `<div class="note">Đã xuất ${ok}/${total} file.${fails.length ? ' Lỗi: ' + A.esc(fails.join('; ')) : ''}</div>`;
    A.log(`Xuất BVH hàng loạt Mixamo/Tripo: ${ok}/${total} file`);
  };
  $('bx2Hist').onclick = e => {
    const dlB = e.target.closest('[data-dl]'), delB = e.target.closest('[data-del]');
    if (delB) { B2.removeHistory(+delB.dataset.del); renderHist(); return; }
    if (dlB) {
      const en = B2.listHistory().find(x => x.id === +dlB.dataset.dl); if (!en) return;
      const r = B2.reExport(S.target, S.clips || [], en);
      if (!r.ok) { out('Không tải lại được "' + A.esc(en.file) + '": ' + A.esc((r.missing || []).join('; ') || r.error || '')); return; }
      A.dl(r.text, en.file, 'text/plain');
      out(`Đã tải lại ${A.esc(en.file)} (kiểm lại: ${r.verify.status}, lệch max ${r.verify.worstMm.toFixed(2)} mm).`);
    }
  };
  $('bx2ClearHist').onclick = () => { B2.clearHistory(); renderHist(); };
  $('bx2Self').onclick = () => {
    try {
      const r = B2.selfCheck();
      $('bx2SelfOut').textContent = r.checks.map(c => `${c.st} · ${c.name} — ${c.value}${c.detail ? ' (' + c.detail + ')' : ''}`).join('\n')
        + `\nTỔNG: ${r.pass} PASS / ${r.fail} FAIL`;
    } catch (e) { $('bx2SelfOut').textContent = 'Tự kiểm lỗi: ' + e.message; }
  };

  /* ---- làm mới danh sách clip khi rig/clip đổi hoặc khi mở tab ---- */
  function refreshClips() {
    const sel = $('bx2Clip'), cur = sel.value;
    sel.innerHTML = `<option value="__current__">Clip đang phát${S.anim ? ' (' + A.esc(S.anim.name) + ')' : ''}</option>` +
      (S.clips || []).map((c, i) => `<option value="${i}">${A.esc(c.name)} (${(c.n / c.fps).toFixed(1)} s)</option>`).join('');
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    $('bx2ClipList').innerHTML = (S.clips || []).map(c =>
      `<label><input type="checkbox" class="bx2ClipCk" value="${A.esc(c.name)}" checked> ${A.esc(c.name)} (${c.n}f @ ${c.fps} fps)</label>`).join('<br>') || '— chưa có clip —';
    const has = !!(S.anim && S.target);
    for (const id of ['bx2Preview', 'bx2ExportOne', 'bx2ExportBoth', 'bx2ExportBatch']) $(id).disabled = !has;
  }
  S.onAnim.push(refreshClips); S.onTarget.push(refreshClips);
  btn.addEventListener('click', () => setTimeout(refreshClips, 0));
  showProfile(); refreshClips(); renderHist();
})();
