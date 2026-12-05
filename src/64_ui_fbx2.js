"use strict";
/* 64_ui_fbx2.js — Đội C (v8-fix): giao diện tab "FBX nâng cao"
   Mẫu theo 37_ui_import.js: IIFE chạy sau 12_ui.js, dùng A = window.BVHAPP,
   tạo tab + pane bằng JS, không sửa 00_shell.html.
   Mọi logic ở FBX2 (63_fbx2.js); file này chỉ vẽ UI + gọi FBX2.
   • Chọn file .fbx (cả nhị phân lẫn ASCII) + kéo-thả; bảng tổ hợp file vừa nhập
     (mesh/xương/da/clip + loại tổ hợp bằng tiếng Việt); cảnh báo nhập trùng file.
   • Hồ sơ file: phiên bản FBX, phần mềm tạo, trục lên/trước, đơn vị, khung hình,
     số lượng từng loại object, danh sách mesh/xương (kèm da)/vật liệu/texture
     nhúng (xem trước ảnh)/clip + take, chiều cao nhân vật đo từ scene.
   • Kiểm toàn vẹn file: tham chiếu treo, id trùng, mesh/cluster/curve hỏng,
     texture sai đuôi file, xương không có da — mức ĐẠT / GHI CHÚ / CẢNH BÁO / LỖI.
   • So sánh 2–4 file: cùng mesh không, clip nào khác nhau, ô khác nhau tô đậm.
   • Xuất FBX chuẩn hoá: preset đầy đủ / chỉ rig / chỉ animation / chỉ mesh,
     đổi tên clip, xuất ra FBX 7.4 nhị phân (Y-up, mét) rồi đọc lại để kiểm.
   • Danh sách lịch sử import (chỉ lưu thông tin — tên, dung lượng, thời gian,
     loại tổ hợp; KHÔNG lưu file, muốn nhập lại thì chọn lại file đó). */
(() => {
  const A = window.BVHAPP; if (!A || !A.FBX2) return;
  const S = A.S, F2 = A.FBX2, $ = id => document.getElementById(id);
  if ($('p-fbx2')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;

  const btn = document.createElement('button');
  btn.dataset.t = 'fbx2'; btn.textContent = 'FBX nâng cao';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-fbx2';
  pane.innerHTML = `
  <h3>FBX nâng cao — tổ hợp file + hồ sơ + so sánh + xuất chuẩn hoá</h3>
  <div class="note">Đọc được cả <b>FBX nhị phân</b> lẫn <b>FBX dạng văn bản (ASCII)</b> — file ASCII trước đây bị báo "chưa hỗ trợ". Bảng dưới cho biết file vừa nhập có gì (mesh / xương / da / clip) để khỏi phải đoán. <b>Giới hạn ${F2.MAX_MB} MB</b>; file nặng hơn bị từ chối ngay, không đọc dở.</div>
  <label class="file" id="fxPick" style="text-align:center;padding:16px;font-size:15px;min-height:44px">📂 Chọn file .fbx…<input type="file" id="fxFile" accept=".fbx" hidden></label>
  <div id="fxDrop" style="margin-top:8px;padding:18px 10px;border:1px dashed #3a4150;border-radius:9px;background:#151922;color:var(--mut);text-align:center;cursor:pointer">…hoặc kéo-thả file .fbx vào đây (máy tính)</div>
  <div class="row"><span class="mono" id="fxStep">Chưa nhập file.</span></div>
  <div class="note" id="fxDup" style="display:none;border-color:#7a6a2e;background:#2a2417"></div>
  <div class="note" id="fxErr" style="display:none;border-color:#7a2e2e;background:#2a1717"></div>
  <div id="fxOut"></div>
  <div id="fxProfile"></div>
  <h3>Xuất FBX chuẩn hoá</h3>
  <div class="note">Xuất lại file vừa nhập thành <b>FBX 7.4 nhị phân, trục Y lên, đơn vị mét</b> — đọc được lại bằng Blender / Unity / Mixamo. File gốc không bị đổi; sau khi xuất sẽ tự đọc lại để kiểm.</div>
  <div class="row"><label>Preset xuất</label><select id="fxPreset">
    <option value="full">Đầy đủ — mesh + da + clip</option>
    <option value="rig">Chỉ rig — xương, không mesh, không clip</option>
    <option value="anim">Chỉ animation — xương + clip, không mesh</option>
    <option value="mesh">Chỉ mesh — mesh + vật liệu, không clip</option>
  </select></div>
  <div class="row"><label>Tên clip mới (không bắt buộc — chỉ đổi clip đầu tiên)</label><input id="fxClipName" placeholder="vd. TanCong" style="max-width:220px"></div>
  <div class="row"><button class="btn" id="fxExport" style="min-height:44px" disabled>Xuất file .fbx</button> <span class="mono" id="fxExpStep">Nhập 1 file .fbx trước rồi mới xuất.</span></div>
  <div id="fxExpOut"></div>
  <h3>So sánh nhiều file</h3>
  <div class="note">Chọn <b>2–4 file .fbx</b> để so sánh: cùng mesh không, clip nào khác nhau. Chỉ đọc thông tin, không đổi file gốc. Ô khác nhau sẽ tô đậm.</div>
  <label class="file" id="fxCmpPick" style="text-align:center;padding:14px;font-size:15px;min-height:44px">📂 Chọn 2–4 file .fbx để so sánh…<input type="file" id="fxCmpFiles" accept=".fbx" multiple hidden></label>
  <div class="row"><span class="mono" id="fxCmpStep">Chưa chọn file.</span></div>
  <div id="fxCmpOut"></div>
  <h3>Lịch sử nhập</h3>
  <div class="note">Lịch sử chỉ lưu <b>thông tin</b> (tên, dung lượng, thời gian, loại tổ hợp, kết quả) — <b>không lưu file</b>. Muốn nhập lại 1 file, bấm "Chọn lại file" rồi chọn đúng file đó trên máy/điện thoại.</div>
  <div id="fxHist"><div class="note">Chưa nhập file nào.</div></div>
  <div class="row"><button class="btn sec" id="fxClearHist" style="min-height:44px;font-size:15px">Xoá hết lịch sử</button></div>`;
  tabs.parentNode.appendChild(pane);

  let busy = false, pending = null, last = null, thumbUrls = [];
  const fmtInt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const fmtMB = b => (b / 1048576).toFixed(2) + ' MB';
  const fmtKB = b => (b / 1024).toFixed(1) + ' KB';
  const showErr = msg => { const el = $('fxErr'); el.style.display = ''; el.textContent = msg; };
  const hideErr = () => { $('fxErr').style.display = 'none'; $('fxErr').textContent = ''; };
  const hideDup = () => { $('fxDup').style.display = 'none'; $('fxDup').innerHTML = ''; pending = null; };
  const LV = { ok: ['ĐẠT', '#8fce8f'], info: ['GHI CHÚ', '#9db3ce'], warn: ['CẢNH BÁO', '#e0b34c'], fail: ['LỖI', '#e07a7a'] };

  function renderCombo(info, fileName, fileSize, hash, extraNote) {
    $('fxOut').innerHTML = `<div class="kv">
      <b>File</b><span>${esc(fileName)}${fileSize != null ? ' · ' + fmtMB(fileSize) : ''}<br><span class="mono">hash ${esc(hash || '—')}</span></span>
      <b>Loại tổ hợp</b><span>${esc(info.kindVi || info.kind || '—')}</span>
      <b>Mesh</b><span>${info.mesh} mesh · ${fmtInt(info.verts)} đỉnh · ${fmtInt(info.tris)} tam giác</span>
      <b>Xương</b><span>${info.joints} xương</span>
      <b>Da (skin)</b><span>${info.skinned ? 'có' : 'không'}${info.skinnedMeshes != null ? ' · ' + info.skinnedMeshes + ' mesh có da' : ''}</span>
      <b>Clip</b><span>${info.clips} clip</span></div>`
      + (extraNote ? `<div class="note">${extraNote}</div>` : '');
  }

  function renderProfile() {
    const el = $('fxProfile');
    thumbUrls.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) { /* thôi */ } });
    thumbUrls = [];
    if (!last) { el.innerHTML = ''; return; }
    const ins = last.inspect, m = last.measure, checks = last.integrity;
    const nOk = checks.filter(c => c.level === 'ok').length, nInfo = checks.filter(c => c.level === 'info').length,
      nWarn = checks.filter(c => c.level === 'warn').length, nFail = checks.filter(c => c.level === 'fail').length;
    const kindRows = Object.keys(ins.byKind).sort().map(k =>
      `<tr><td>${esc(k)}</td><td class="mono">${ins.byKind[k]}</td></tr>`).join('');
    const meshRows = ins.meshes.map(mm =>
      `<tr><td>${esc(mm.name)}</td><td class="mono">${fmtInt(mm.verts)}</td><td class="mono">${fmtInt(mm.tris)}</td>` +
      `<td>${mm.hasNormals ? 'có' : 'không'} / ${mm.hasUV ? 'có' : 'không'} / ${mm.hasMaterial ? 'có' : 'không'}</td>` +
      `<td class="mono">${esc(mm.geometryHash || '—')}</td></tr>`).join('');
    const clipRows = ins.stacks.map(s =>
      `<tr><td>${esc(s.name)}</td><td class="mono">${s.durationSec.toFixed(2)} giây</td><td class="mono">${s.frames24} / ${s.frames30}</td>` +
      `<td class="mono">${s.layers} / ${s.curveNodes} / ${s.curves}</td></tr>`).join('');
    const takeRows = ins.takes.list.map(t =>
      `<tr><td>${esc(t.name)}</td><td class="mono">${t.durationSec.toFixed(2)} giây</td></tr>`).join('');
    const groupSummary = Object.keys(ins.boneGroups).sort().map(g => `${esc(g)} ${ins.boneGroups[g]}`).join(' · ');
    const boneRows = ins.bones.map(b =>
      `<tr><td style="padding-left:${8 + b.depth * 16}px">${esc(b.name)}</td><td>${esc(b.group)}</td>` +
      `<td>${b.hasCluster ? fmtInt(b.clusterVerts) + ' đỉnh' : '<span style="color:#e0b34c">không có da</span>'}</td></tr>`).join('');
    const texRows = ins.textures.map(t => {
      let thumb = '<span style="color:var(--mut)">không nhúng</span>';
      if (t.embedded && t.data) {
        try { const u = URL.createObjectURL(new Blob([t.data], { type: t.mime || 'application/octet-stream' })); thumbUrls.push(u);
          thumb = `<img src="${u}" alt="${esc(t.name)}" style="max-width:96px;max-height:96px;border:1px solid #3a4150;border-radius:6px;display:block">`; } catch (e) { thumb = 'nhúng (không xem trước được)'; }
      }
      const real = t.embedded ? (t.mimeVi || 'không rõ loại') + ' · ' + fmtKB(t.bytes) : 'chỉ đường dẫn ngoài';
      const warn = t.mismatch ? `<br><span style="color:#e0b34c">Đuôi .${esc(t.ext)} nhưng nội dung là ${esc(t.mimeVi)} — đuôi file sai</span>` : '';
      const used = t.usedBy.length ? t.usedBy.map(x => esc(x.material) + ' (' + esc(x.prop) + ')').join(', ') : 'không gắn vật liệu';
      return `<tr><td>${thumb}</td><td>${esc(t.name)}<br><span class="mono">${esc(t.fileName || '—')}</span>${warn}</td>` +
        `<td>${real}</td><td>${used}</td></tr>`;
    }).join('');
    const checkRows = checks.map(c => {
      const lv = LV[c.level] || LV.info;
      return `<tr><td style="color:${lv[1]};font-weight:700">${lv[0]}</td><td>${esc(c.msg)}</td></tr>`;
    }).join('');
    el.innerHTML = `<h3>Hồ sơ file</h3>
    <div class="kv">
      <b>Định dạng</b><span>${esc(ins.formatVi)} · FBX ${ins.version}${ins.headerVersion ? ' · header ' + ins.headerVersion : ''}</span>
      <b>Phần mềm tạo</b><span>${esc(ins.creator || '—')}</span>
      <b>Trục</b><span>${esc(ins.upAxisVi)} · trước: ${esc(ins.frontAxisVi)}</span>
      <b>Đơn vị</b><span>${esc(ins.unitVi)}</span>
      <b>Khung hình</b><span>${esc(ins.timeModeVi)}${ins.timeMode === 11 && ins.customFrameRate != null && ins.customFrameRate > 0 ? ' · ' + ins.customFrameRate + ' fps' : ''}${ins.timeSpanSec ? ' · TimeSpan ' + ins.timeSpanSec.toFixed(2) + ' giây' : ''}</span>
      <b>Chiều cao (trục Y)</b><span>${m ? m.height.toFixed(2) + ' m (rộng ' + m.width.toFixed(2) + ' m · sâu ' + m.depth.toFixed(2) + ' m)' : '—'}</span>
      <b>Trục dài nhất</b><span>${m ? m.longAxis + ' · ' + m.longSize.toFixed(2) + ' m' + (m.upright ? ' (đứng thẳng)' : ' (nằm dọc trục ' + m.longAxis + ')') : '—'}</span>
      <b>Object / kết nối</b><span>${ins.objects} object · ${ins.connections} kết nối</span>
      <b>Clip đang dùng</b><span>${esc(ins.activeStack || '(không đặt)')} · Takes.Current: ${esc(ins.takes.current || '(trống)')}</span>
    </div>
    ${m && !m.upright ? `<div class="note" style="border-color:#7a6a2e;background:#2a2417">Nhân vật nằm dọc trục ${esc(m.longAxis)} (dài ${m.longSize.toFixed(2)} m) — chiều cao thật ${m.trueHeight.toFixed(2)} m theo trục dài nhất. Trong trang nhân vật hiện nằm ngửa (file xuất từ Blender/better_fbx, mesh nằm dọc trục ${esc(m.longAxis)} dù file khai Y-up).</div>` : ''}
    <details class="sec"><summary>Số lượng từng loại object (${ins.objects})</summary><div><table><tr><th>Loại</th><th>Số lượng</th></tr>${kindRows}</table></div></details>
    <details class="sec"><summary>Mesh (${ins.meshes.length})</summary><div><table><tr><th>Mesh</th><th>Đỉnh</th><th>Tam giác</th><th>Normal / UV / Vật liệu</th><th>Hash hình học</th></tr>${meshRows || '<tr><td colspan="5">Không có mesh.</td></tr>'}</table></div></details>
    <details class="sec"><summary>Clip / AnimationStack (${ins.stacks.length}) + Take (${ins.takes.list.length})</summary><div>
      <table><tr><th>Clip</th><th>Thời lượng</th><th>Frame @24 / @30 fps</th><th>Layer / CurveNode / Curve</th></tr>${clipRows || '<tr><td colspan="4">Không có clip.</td></tr>'}</table>
      ${takeRows ? `<table><tr><th>Take</th><th>Thời lượng</th></tr>${takeRows}</table>` : ''}
    </div></details>
    <details class="sec"><summary>Xương (${ins.bones.length})${groupSummary ? ' — ' + groupSummary : ''}</summary><div><table><tr><th>Tên xương</th><th>Nhóm</th><th>Da (skin)</th></tr>${boneRows || '<tr><td colspan="3">Không có xương.</td></tr>'}</table>
    <div class="note">Xương thụt vào theo cấp bậc cha–con. Cột "Da" là số đỉnh cluster gắn vào xương đó; xương cuối (_End / đốt ngón cuối) không có da là bình thường.</div></div></details>
    <details class="sec"><summary>Texture (${ins.textures.length} — nhúng ${ins.counts.videosEmbedded})</summary><div><table><tr><th>Xem trước</th><th>Texture / tên file</th><th>Nội dung thật</th><th>Gắn vào</th></tr>${texRows || '<tr><td colspan="4">Không có texture.</td></tr>'}</table></div></details>
    <h3>Kiểm toàn vẹn file</h3>
    <div class="note">${nOk} đạt · ${nInfo} ghi chú · ${nWarn} cảnh báo · ${nFail} lỗi.${nFail ? ' File có lỗi toàn vẹn — vẫn đọc được nhưng nên kiểm lại bằng phần mềm gốc trước khi dùng làm file game.' : ''}</div>
    <table><tr><th>Mức</th><th>Nội dung kiểm tra</th></tr>${checkRows}</table>`;
  }

  function renderHistory() {
    const list = F2.listHistory();
    if (!list.length) { $('fxHist').innerHTML = '<div class="note">Chưa nhập file nào.</div>'; return; }
    $('fxHist').innerHTML = '<table><tr><th>Thời gian</th><th>File</th><th>FBX</th><th>Loại tổ hợp</th><th>Mesh / Xương / Clip</th><th>Kết quả</th><th></th></tr>' + list.map((e, i) => {
      const ver = (e.version ? 'FBX ' + e.version : '') + (e.format === 'ascii' ? ' ASCII' : e.format === 'binary' ? ' nhị phân' : '');
      return `<tr><td class="mono">${esc(e.timeVi)}</td><td>${esc(e.name)}<br><span class="mono">${fmtMB(e.size)}</span></td>` +
      `<td class="mono">${esc(ver || '—')}</td>` +
      `<td>${esc(e.kindVi || e.kind || '—')}</td><td class="mono">${e.mesh} / ${e.joints} / ${e.clips}</td>` +
      `<td>${e.result === 'ok' ? 'đọc được' : 'lỗi: ' + esc((e.error || '').slice(0, 60))}</td>` +
      `<td><button class="btn sec" data-fx-repick="${i}" style="min-height:40px">Chọn lại file</button> <button class="btn sec" data-fx-del="${i}" style="min-height:40px">Xoá</button></td></tr>`;
    }).join('') + '</table>';
    $('fxHist').querySelectorAll('[data-fx-del]').forEach(b => b.onclick = () => { F2.removeHistory(+b.dataset.fxDel); renderHistory(); });
    $('fxHist').querySelectorAll('[data-fx-repick]').forEach(b => b.onclick = () => { $('fxFile').click(); });
  }

  async function run(file, force) {
    if (!file || busy) return;
    busy = true; hideErr(); hideDup(); $('fxOut').innerHTML = '';
    $('fxStep').textContent = 'Đang đọc ' + file.name + '…';
    try {
      F2.checkSize(file.size);
      const buf = await file.arrayBuffer();
      const hash = F2.hashBuffer(buf);
      if (!force) {
        const dup = F2.findDuplicate(file.name, file.size, hash);
        if (dup) {
          pending = { file, buf, hash };
          const el = $('fxDup');
          el.style.display = '';
          el.innerHTML = `File này đã nhập lúc <b>${esc(dup.timeVi)}</b> (${esc(dup.kindVi || dup.kind || '')}${dup.mesh != null ? ` · ${dup.mesh} mesh · ${dup.joints} xương · ${dup.clips} clip` : ''}) — nhập lại? ` +
            `<button class="btn sec" id="fxDupYes" style="min-height:40px">Nhập lại</button> <button class="btn sec" id="fxDupNo" style="min-height:40px">Thôi</button>`;
          $('fxDupYes').onclick = () => { const f = pending ? pending.file : file; hideDup(); run(f, true); };
          $('fxDupNo').onclick = () => { hideDup(); $('fxStep').textContent = 'Đã thôi nhập ' + file.name + ' (file cũ giữ nguyên).'; };
          $('fxStep').textContent = 'File đã nhập trước đây — chờ chọn.';
          busy = false; return;
        }
      }
      const fmt = F2.detectFormat(buf);
      let info, extraNote = '';
      if (fmt === 'ascii') {
        const tree = F2.parseAscii(buf);
        info = F2.describeTree(tree);
        extraNote = 'File FBX dạng văn bản (ASCII) — đã đọc được cấu trúc + phân loại ở trên; FBX.parse trong trang cũng đã hỗ trợ ASCII nên hồ sơ file, kiểm toàn vẹn và xuất chuẩn hoá bên dưới đều dùng được như file nhị phân.';
        $('fxStep').textContent = 'Đã đọc ASCII ' + file.name;
      } else if (fmt === 'binary') {
        if (typeof FBX === 'undefined' || typeof FBX.parse !== 'function') throw new Error('Trang chưa nạp module FBX (05_fbx.js) — tải lại trang rồi nhập lại.');
        const sc = await FBX.parse(buf);
        info = F2.classify(sc);
        extraNote = 'File FBX nhị phân — đã đọc được bằng FBX.parse. Muốn cài làm rig đích, dùng tab "Nhập file" (IMPORT).';
        $('fxStep').textContent = 'Đã đọc ' + file.name;
      } else {
        throw new Error(`Không nhận ra định dạng FBX của "${file.name}" — file không bắt đầu bằng "Kaydara FBX Binary" và không chứa khối "FBXHeaderExtension" (có thể là file .glb hoặc file đã bị cắt dở).`);
      }
      // hồ sơ chi tiết + đo scene + kiểm toàn vẹn (dùng cho cả ASCII lẫn nhị phân)
      try {
        const ib = await F2.inspectBuffer(buf);
        const sc = await FBX.parse(buf);
        const measure = F2.measureScene(sc);
        last = { file, buf, hash, sc, tree: ib.tree, inspect: ib.inspect, measure, integrity: F2.checkIntegrity(ib.tree, ib.inspect, measure) };
        renderProfile();
        $('fxExport').disabled = false;
        $('fxExpStep').textContent = 'Sẵn sàng xuất ' + file.name + '.';
        $('fxExpOut').innerHTML = '';
        const clip0 = ib.inspect.stacks[0];
        $('fxClipName').placeholder = clip0 ? ('clip hiện tại: ' + clip0.name) : 'vd. TanCong';
        $('fxClipName').value = '';
      } catch (e2) {
        last = null; renderProfile(); $('fxExport').disabled = true;
        if (A.log) A.log('FBX nâng cao: hồ sơ file lỗi:', e2.message);
      }
      F2.addHistory({ name: file.name, size: file.size, hash, kind: info.kind, mesh: info.mesh, joints: info.joints, verts: info.verts, tris: info.tris, skinned: info.skinned, clips: info.clips, result: 'ok', version: last ? last.inspect.version : 0, format: fmt });
      renderCombo(info, file.name, file.size, hash, extraNote);
      renderHistory();
      if (A.log) A.log(`FBX nâng cao: ${file.name} — ${info.kindVi} (${info.mesh} mesh · ${info.joints} xương · ${info.clips} clip)`);
    } catch (e) {
      $('fxStep').textContent = 'Lỗi nhập file.';
      showErr(e.message);
      if (A.log) A.log('FBX nâng cao lỗi:', e.message);
      try { F2.addHistory({ name: file.name, size: file.size, hash: '', kind: '', kindVi: 'Lỗi đọc file', mesh: 0, joints: 0, verts: 0, tris: 0, skinned: false, clips: 0, result: 'error', error: e.message }); renderHistory(); } catch (e2) { /* lịch sử lỗi thì thôi */ }
    } finally { busy = false; $('fxFile').value = ''; }
  }

  async function runExport() {
    if (!last || !last.sc || busy) return;
    busy = true; $('fxExpOut').innerHTML = '';
    $('fxExpStep').textContent = 'Đang xuất…';
    try {
      const preset = $('fxPreset').value;
      const clipName = $('fxClipName').value.trim();
      const base = last.file.name.replace(/\.fbx$/i, '') || 'fbx-export';
      const bytes = F2.exportFbx(last.sc, { preset, clipName: clipName || undefined, name: base });
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = base + '_' + preset + '.fbx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* thôi */ } }, 10000);
      $('fxExpStep').textContent = 'Đã tải xuống — đang kiểm lại file đã xuất…';
      const back = await F2.verifyExported(bytes);
      const expectMesh = preset === 'full' || preset === 'mesh' ? last.measure.meshes.length : 0;
      const expectClips = preset === 'full' || preset === 'anim' ? last.measure.clips.length : 0;
      const match = back.mesh === expectMesh && back.clips === expectClips && back.joints === last.measure.joints;
      $('fxExpOut').innerHTML = `<div class="note" style="border-color:${match ? '#2e7a4e' : '#7a6a2e'}">Đã xuất <b>${esc(a.download)}</b> (${fmtMB(bytes.length)}) — kiểm lại: đọc được, ${back.mesh} mesh · ${back.joints} xương · ${back.clips} clip${back.clipNames.length ? ' (' + esc(back.clipNames.join(', ')) + ')' : ''} · loại ${esc(back.kindVi)}.` +
        (match ? ' Khớp với preset đã chọn.' : ` <span style="color:#e0b34c">Khác với preset: muốn ${expectMesh} mesh / ${expectClips} clip.</span>`) + '</div>';
      $('fxExpStep').textContent = 'Xuất xong.';
      if (A.log) A.log(`FBX nâng cao: đã xuất ${a.download} (${fmtMB(bytes.length)}) — kiểm lại ${back.mesh} mesh/${back.joints} xương/${back.clips} clip`);
    } catch (e) {
      $('fxExpStep').textContent = 'Lỗi xuất file.';
      showErr(e.message);
      if (A.log) A.log('FBX nâng cao lỗi xuất:', e.message);
    } finally { busy = false; }
  }

  async function runCompare(fileList) {
    const out = $('fxCmpOut');
    const files = Array.prototype.slice.call(fileList || []);
    if (files.length < 2) { $('fxCmpStep').textContent = 'Chọn ít nhất 2 file .fbx để so sánh.'; out.innerHTML = ''; return; }
    if (files.length > 4) { $('fxCmpStep').textContent = 'Chỉ so sánh tối đa 4 file — lấy 4 file đầu.'; }
    const use = files.slice(0, 4);
    $('fxCmpStep').textContent = 'Đang đọc ' + use.length + ' file…';
    out.innerHTML = '';
    try {
      const items = [];
      for (const f of use) {
        F2.checkSize(f.size);
        const buf = await f.arrayBuffer();
        const ib = await F2.inspectBuffer(buf);
        const sc = await FBX.parse(buf);
        items.push({ name: f.name, size: f.size, hash: F2.hashBuffer(buf), inspect: ib.inspect, measure: F2.measureScene(sc) });
      }
      const cmp = F2.compareReports(items);
      let html = '<table><tr><th>Tiêu chí</th>' + items.map(it => `<th>${esc(it.name)}<br><span class="mono">${fmtMB(it.size)}</span></th>`).join('') + '</tr>';
      for (const r of cmp.rows) {
        html += `<tr><td>${esc(r.label)}</td>` + r.values.map(v =>
          `<td class="mono"${r.same ? '' : ' style="background:#4a3413;font-weight:700"'}>${esc(v)}</td>`).join('') + '</tr>';
      }
      html += '</table>';
      out.innerHTML = html + `<div class="note"><b>Kết luận:</b> ${esc(cmp.verdict)}</div>`;
      $('fxCmpStep').textContent = 'Đã so sánh ' + items.length + ' file — ' + cmp.verdict;
      if (A.log) A.log('FBX nâng cao: so sánh ' + items.length + ' file — ' + cmp.verdict);
    } catch (e) {
      $('fxCmpStep').textContent = 'Lỗi so sánh file.';
      showErr(e.message);
      if (A.log) A.log('FBX nâng cao lỗi so sánh:', e.message);
    }
  }

  $('fxFile').onchange = e => run(e.target.files[0], false);
  $('fxPick').addEventListener('click', () => { /* label mở sẵn input ẩn */ });
  const drop = $('fxDrop');
  drop.addEventListener('click', () => $('fxFile').click());
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.style.borderColor = 'var(--acc)'; });
  drop.addEventListener('dragleave', () => { drop.style.borderColor = ''; });
  drop.addEventListener('drop', e => { e.preventDefault(); drop.style.borderColor = '';
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) run(f, false); });
  $('fxExport').onclick = runExport;
  $('fxCmpFiles').onchange = e => { runCompare(e.target.files); e.target.value = ''; };
  $('fxClearHist').onclick = () => { F2.clearHistory(); renderHistory(); };
  renderHistory();
})();
