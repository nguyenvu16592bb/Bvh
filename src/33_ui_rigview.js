"use strict";
/* ===================================================================================
   33_ui_rigview.js — giao diện “Rig trên viewport” (Đội E, v7)
   IIFE, theo mẫu 23_ui_parts.js / 25_ui_bvhexport.js: KHÔNG sửa shell — tự thêm nút
   chế độ 🔧 Rig vào #modes, thêm khối điều khiển vào tab 6 (#p-bone) và các div nổi
   (số đo / tooltip weight / ô đổi tên) vào .vp. Mọi thao tác sửa rig đi qua RIGVIEW
   (32_rigview.js); file này chỉ nối nút bấm + vẽ lớp phủ (vòng roll, khung xương
   mẫu bán trong suốt, khớp lệch da tô đỏ, xem trước kéo-thêm-xương / đổi cha).
   =================================================================================== */
(() => {
  const A = window.BVHAPP; if (!A || !A.RIGVIEW) return;
  const S = A.S, RV = A.RIGVIEW, $ = id => document.getElementById(id);
  const TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status;
  if ($('rvMode') || !$('p-bone') || !$('modes')) return;
  const esc = A.esc, fmtT = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0'); };

  /* ---------- nút chế độ + div nổi ---------- */
  const modeBtn = document.createElement('button'); modeBtn.id = 'rvMode'; modeBtn.textContent = '🔧 Rig'; modeBtn.title = 'Rig ngay trên viewport (mở rộng)';
  const boneBtn = document.querySelector('#modes [data-m="bone"]');
  if (boneBtn && boneBtn.after) boneBtn.after(modeBtn); else $('modes').appendChild(modeBtn);
  const vp = document.querySelector('.vp');
  const mkDiv = (id, css) => { const d = document.createElement('div'); d.id = id; d.style.cssText = css; vp.appendChild(d); return d; };
  mkDiv('rvMeasure', 'display:none;position:absolute;z-index:5;pointer-events:none;font:600 12px sans-serif;padding:3px 8px;border-radius:8px;background:rgba(10,14,22,.85);color:#fff;white-space:nowrap');
  mkDiv('rvTip', 'display:none;position:absolute;z-index:5;pointer-events:none;font:12px sans-serif;padding:4px 8px;border-radius:8px;background:rgba(10,14,22,.88);color:#fff;white-space:nowrap');
  const renDiv = mkDiv('rvRename', 'display:none;position:absolute;z-index:6');
  renDiv.innerHTML = '<input id="rvRenameInput" style="width:150px;font:600 13px sans-serif;padding:6px 8px;border-radius:8px;border:2px solid #4da3ff;background:#10151f;color:#fff">';

  /* ---------- khối điều khiển trong tab 6 ---------- */
  const sec = document.createElement('details'); sec.className = 'sec'; sec.open = true;
  sec.innerHTML = `
  <summary>🔧 Rig trên viewport (mở rộng)</summary><div>
    <div class="note">Bật chế độ <b>🔧 Rig</b> trên viewport rồi dùng các thao tác dưới đây. Mọi thao tác đều hoàn tác được (Ctrl+Z / nút ↶). Kéo nền để xoay camera như thường.</div>
    <div class="btns" id="rvSubs">
      <button class="btn" data-sub="move">✥ Dời khớp</button>
      <button class="btn sec" data-sub="add">＋ Thêm xương</button>
      <button class="btn sec" data-sub="roll">⟳ Roll</button>
      <button class="btn sec" data-sub="parent">⇄ Đổi cha</button>
      <button class="btn sec" data-sub="delLink">✕ Xoá (nối lại)</button>
      <button class="btn sec" data-sub="delSub">✕ Xoá cây con</button>
      <button class="btn sec" data-sub="split">⑃ Tách xương</button>
      <button class="btn sec" data-sub="merge">⫼ Gộp xương</button>
      <button class="btn sec" data-sub="snap">🧲 Snap mesh</button>
      <button class="btn sec" data-sub="brush">🖌 Cọ weight</button>
      <button class="btn sec" data-sub="rename">✎ Đổi tên</button>
    </div>
    <div class="row"><label><input type="checkbox" id="rvMirror" checked> Đối xứng khi kéo</label><label><input type="checkbox" id="rvKeepKids"> Kéo theo xương con</label><label><input type="checkbox" id="rvSnapDrag"> Snap khi kéo</label></div>
    <h3>Cọ weight nâng cao</h3>
    <div class="row"><label>Cọ</label><select id="rvBrush"><option value="add">Thêm weight</option><option value="sub">Bớt weight</option><option value="set">Đặt weight</option><option value="smooth">Làm mờ (blur)</option><option value="sharpen">Làm sắc (sharpen)</option><option value="gradient">Gradient (0→1 theo hướng kéo)</option><option value="flood">Tô đầy theo vùng</option></select></div>
    <div class="row"><label>Bán kính</label><input type="range" id="rvBrushR" min="5" max="160" step="1" value="40"><span class="mono" id="rvBrushRv">40px</span></div>
    <div class="row"><label>Độ mạnh</label><input type="range" id="rvBrushStr" min="0.05" max="1" step="0.05" value="0.5"><span class="mono" id="rvBrushSv">0.50</span></div>
    <div class="note">Cọ gradient: kéo một đường — weight chuyển dần 0→1 dọc hướng kéo. Tô đầy: chạm 1 đỉnh để tô kín cả bộ phận của nó. Di chuột (không bấm) để xem weight đỉnh.</div>
    <h3>Đối xứng · khớp mesh · thử uốn</h3>
    <div class="btns">
      <button class="btn sec" id="rvSymCheck">⇄ Kiểm tra đối xứng</button>
      <button class="btn sec" id="rvCenter">◎ Căn tâm tiết diện</button>
      <button class="btn sec" id="rvOffSkin">⚠ Báo khớp lệch da</button>
      <button class="btn sec" id="rvBend">Thử uốn 90°</button>
      <button class="btn sec" id="rvBendM">Đo uốn (giãn cạnh)</button>
    </div>
    <h3>Mẫu rig trên viewport</h3>
    <div class="row"><label>Mẫu</label><select id="rvPresetKind" style="flex:1"></select></div>
    <div class="btns"><button class="btn sec" id="rvPresetPrev">👁 Xem trước lên mesh</button><button class="btn" id="rvPresetGo" disabled>✓ Chốt</button><button class="btn sec" id="rvPresetCancel" disabled>✕ Huỷ</button></div>
    <div class="note">Kéo thả: kéo tên mẫu trong danh sách đã lưu (bên dưới) thả lên viewport để xem trước. Hoặc chọn mẫu tỉ lệ ở trên rồi bấm “Xem trước”.</div>
    <div class="row"><input id="rvPresetName" placeholder="Tên mẫu rig…" style="flex:1"><button class="btn sec" id="rvPresetSave">💾 Lưu mẫu</button></div>
    <div class="row"><select id="rvPresetSaved" style="flex:1"></select><span id="rvPresetChip" draggable="true" title="Kéo mẫu này thả lên viewport để xem trước" style="cursor:grab;padding:6px 8px;border:1px dashed #4da3ff;border-radius:8px;font-size:12px;white-space:nowrap">🧲 kéo lên viewport</span><button class="btn sec" id="rvPresetLoad">Tải mẫu</button><button class="btn sec" id="rvPresetExp">Xuất</button><label class="file">Nhập<input type="file" id="rvPresetImp" accept=".json" hidden></label></div>
    <h3>Lịch sử thao tác rig</h3>
    <div class="btns"><button class="btn sec" id="rvUndo">↶ Hoàn tác</button><button class="btn sec" id="rvRedo">↷ Làm lại</button><button class="btn sec" id="rvSelfCheck">▶ Tự kiểm</button><button class="btn sec" id="rvRebind">Gắn lại da</button></div>
    <ol class="mono" id="rvHist" style="font-size:11px;max-height:150px;overflow:auto;margin:6px 0;padding-left:18px"></ol>
    <div class="note mono" id="rvOut">Chưa có thao tác.</div>
  </div></details>`;
  $('p-bone').appendChild(sec);
  const out = h => { $('rvOut').innerHTML = h; };
  const needSel = () => { const j = A.U.sel; if (j == null) { out('Chọn một xương trong viewport hoặc danh sách xương trước.'); return null; } return j; };
  const needSc = () => { const sc = TS(); if (!sc) { out('Chưa có rig.'); return null; } return sc; };

  /* ---------- bật / tắt chế độ ---------- */
  function activate() { const sc = TS(); if (!sc) return status('Chưa có rig');
    try { A.pause && A.pause(); } catch (e) {}
    A.U.mode = 'rigview'; RV.active = true;
    document.querySelectorAll('#modes [data-m]').forEach(b => b.classList.remove('on')); modeBtn.classList.add('on');
    $('modeHint').style.display = 'block'; $('modeHint').textContent = RV.hintText();
    VIEW.setTool(RV.tool); status('Chế độ Rig trên viewport'); }
  function deactivate() { if (!RV.active) return; RV.active = false; RV.bendTestOff(); RV.presetCancel();
    modeBtn.classList.remove('on'); for (const id of ['rvMeasure', 'rvTip', 'rvRename']) { const el = $(id); if (el) el.style.display = 'none'; }
    $('rvPresetGo').disabled = true; $('rvPresetCancel').disabled = true; }
  $('modes').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
    if (b === modeBtn) activate(); else if (b.dataset.m) deactivate(); });
  RV.setHistHook(renderHist);
  function renderHist() { const el = $('rvHist'); if (!el) return; const h = RV.history();
    el.innerHTML = h.map(s => `<li data-i="${s.i}" style="${s.current ? 'font-weight:700;color:#8fd0ff' : ''};cursor:pointer">${fmtT(s.t)} — ${esc(s.label)}${s.joints.length ? ' <i>(' + s.joints.map(esc).join(', ') + ')</i>' : ''}</li>`).join('') || '<li>Chưa có thao tác.</li>';
    el.scrollTop = el.scrollHeight; }
  renderHist();

  /* ---------- thao tác con (sub-tool) ---------- */
  $('rvSubs').addEventListener('click', e => { const b = e.target.closest('[data-sub]'); if (!b) return;
    if (!RV.active) activate();
    document.querySelectorAll('#rvSubs [data-sub]').forEach(x => { x.className = 'btn sec'; });
    b.className = 'btn';
    const h = RV.setSub(b.dataset.sub);
    $('modeHint').style.display = 'block'; $('modeHint').textContent = h;
    if (b.dataset.sub === 'brush' && A.U.sel == null) { const sc = TS(); const R = sc ? SK.roles(sc) : {}; if (R.spine != null) A.select(R.spine); }
    status('Rig: ' + b.textContent.trim()); });
  $('rvBrush').onchange = () => { RV.tool.brush = $('rvBrush').value; if (RV.tool.brush === 'gradient' || RV.tool.brush === 'flood') RV.setSub('brush'); };
  $('rvBrushR').oninput = () => { RV.tool.brushR = +$('rvBrushR').value; $('rvBrushRv').textContent = $('rvBrushR').value + 'px'; };
  $('rvBrushStr').oninput = () => { RV.tool.brushStr = +$('rvBrushStr').value; $('rvBrushSv').textContent = (+$('rvBrushStr').value).toFixed(2); };

  /* ---------- đối xứng · khớp mesh · thử uốn ---------- */
  $('rvSymCheck').onclick = () => { const sc = needSc(); if (!sc) return;
    try { const r = RV.symmetryCheck(sc, 0.005);
      const bad = r.pairs.filter(p => p.over);
      out(`Đối xứng trái/phải: ${r.pairs.length} cặp · lệch max ${(r.maxErr * 1000).toFixed(1)} mm · <b>${r.over} cặp lệch quá 5 mm</b>` +
        (bad.length ? '<br>' + bad.slice(0, 8).map(p => `${esc(p.a)} ↔ ${esc(p.b)}: ${(p.err * 1000).toFixed(1)} mm`).join('<br>') : '<br><span class="ok">Mọi cặp trong ngưỡng.</span>') +
        (r.central.length ? '<br>Khớp giữa lệch khỏi mặt phẳng: ' + r.central.map(c => esc(c.name)).join(', ') : ''));
      log('Rig viewport đối xứng: max ' + (r.maxErr * 1000).toFixed(1) + ' mm, ' + r.over + ' cặp lệch');
    } catch (e) { out('Lỗi: ' + esc(e.message)); } };
  $('rvCenter').onclick = () => { const sc = needSc(), j = needSel(); if (!sc || j == null) return;
    try { const r = RV.centerJoint(sc, j, { apply: true });
      out(r.ok ? `Đã căn ${esc(TS().nodes[j].name)} vào tâm tiết diện (dời ${(r.offset * 1000).toFixed(1)} mm, ${r.n} đỉnh quanh khớp).` : 'Không căn được: ' + esc(r.reason || ''));
    } catch (e) { out('Lỗi: ' + esc(e.message)); } };
  $('rvOffSkin').onclick = () => { const sc = needSc(); if (!sc) return;
    try { const r = RV.offSkinReport(sc, 0.01);
      out(r.count ? `<span class="bad">Khớp lệch khỏi tâm tiết diện chi quá nửa bán kính (và quá 10 mm): ${r.count} khớp (đã tô đỏ trên viewport)</span><br>` +
        r.flagged.slice(0, 10).map(f => `${esc(f.name)}: lệch tâm ${(f.lateral * 1000).toFixed(0)} mm · giới hạn ${(f.limit * 1000).toFixed(0)} mm (bán kính tiết diện ${(f.radius * 1000).toFixed(0)} mm) · mặt mesh ${(f.nearest * 1000).toFixed(0)} mm`).join('<br>')
        : '<span class="ok">Mọi khớp đều nằm gần tâm tiết diện chi của mình.</span>');
      log('Rig viewport lệch da: ' + r.count + ' khớp');
    } catch (e) { out('Lỗi: ' + esc(e.message)); } };
  let bendOn = false;
  $('rvBend').onclick = () => { const sc = needSc(); if (!sc) return; if (!RV.active) activate();
    bendOn = !bendOn;
    if (bendOn) { RV.bendTestOn('all', 90); $('rvBend').textContent = '■ Dừng thử uốn'; status('Đang xem thử uốn khuỷu/gối 90° (không ghi vào clip)'); }
    else { RV.bendTestOff(); $('rvBend').textContent = 'Thử uốn 90°'; } };
  $('rvBendM').onclick = () => { const sc = needSc(); if (!sc) return;
    try { const r = RV.bendMeasure(sc, 90);
      out(`Thử uốn khuỷu/gối 90°: giãn cạnh TB ${(r.meanStretch * 100).toFixed(2)}% · lớn nhất ${(r.maxStretch * 100).toFixed(1)}% · tam giác sụp ${r.collapsed}/${r.tris}.`);
    } catch (e) { out('Lỗi: ' + esc(e.message)); } };

  /* ---------- mẫu rig ---------- */
  $('rvPresetKind').innerHTML = RV.presetKinds().map(k => `<option value="${k.key}">${esc(k.label)}</option>`).join('');
  $('rvPresetKind').value = 'chibi25';
  function refreshSaved() { const L = RV.listPresets(); $('rvPresetSaved').innerHTML = L.length ? L.map(p => `<option value="${esc(p.name)}">${esc(p.name)} (${p.bones} xương)</option>`).join('') : '<option value="">— chưa lưu mẫu nào —</option>'; }
  refreshSaved();
  $('rvPresetPrev').onclick = () => { const sc = needSc(); if (!sc) return; if (!RV.active) activate();
    try { const r = RV.presetPreview(sc, $('rvPresetKind').value);
      $('rvPresetGo').disabled = false; $('rvPresetCancel').disabled = false;
      out(`Xem trước mẫu <b>${esc($('rvPresetKind').selectedOptions[0].textContent)}</b>: khớp ${r.matched}/${r.total} xương (khung xương xanh lơ trên viewport). Bấm “Chốt” để áp dụng, “Huỷ” để bỏ.`);
      status('Đang xem trước mẫu rig — Chốt / Huỷ');
    } catch (e) { out('Lỗi: ' + esc(e.message)); } };
  $('rvPresetGo').onclick = () => { const sc = needSc(); if (!sc) return;
    try { const r = RV.presetCommit(sc); $('rvPresetGo').disabled = true; $('rvPresetCancel').disabled = true;
      out(`Đã dựng mẫu rig ${esc(r.kind)} lên mesh (${r.applied} xương). Bấm “Gắn lại da” nếu cần tính lại weight.`); }
    catch (e) { out('Lỗi: ' + esc(e.message)); } };
  $('rvPresetCancel').onclick = () => { RV.presetCancel(); $('rvPresetGo').disabled = true; $('rvPresetCancel').disabled = true; out('Đã huỷ xem trước mẫu.'); };
  $('rvPresetSave').onclick = () => { const sc = needSc(); if (!sc) return;
    try { const r = RV.savePreset(sc, $('rvPresetName').value); refreshSaved(); $('rvPresetSaved').value = r.name; out(`Đã lưu mẫu rig “${esc(r.name)}” (${r.bones} xương).`); }
    catch (e) { out('Lỗi: ' + esc(e.message)); } };
  $('rvPresetLoad').onclick = () => { const sc = needSc(); if (!sc) return; const n = $('rvPresetSaved').value; if (!n) return out('Chưa có mẫu nào để tải.');
    try { const r = RV.loadPreset(sc, n);
      out(`Đã tải mẫu “${esc(n)}”: áp dụng ${r.applied}/${r.total} xương${r.missing.length ? ' · thiếu (không khớp tên): ' + r.missing.slice(0, 6).map(esc).join(', ') : ''}.`);
    } catch (e) { out('Lỗi: ' + esc(e.message)); } };
  $('rvPresetExp').onclick = () => { const n = $('rvPresetSaved').value; if (!n) return out('Chưa có mẫu nào để xuất.');
    try { RV.exportPreset(n); out('Đã xuất mẫu “' + esc(n) + '” ra file JSON.'); } catch (e) { out('Lỗi: ' + esc(e.message)); } };
  $('rvPresetImp').onchange = async e => { const f = e.target.files[0]; if (!f) return;
    try { const r = RV.importPreset(await f.text()); refreshSaved(); $('rvPresetSaved').value = r.name; out(`Đã nhập mẫu “${esc(r.name)}” (${r.bones} xương).`); }
    catch (err) { out('Lỗi nhập mẫu: ' + esc(err.message)); } e.target.value = ''; };

  /* ---------- lịch sử · tự kiểm · gắn lại da ---------- */
  $('rvHist').addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (!li) return;
    if (RV.jumpTo(+li.dataset.i)) { const h = RV.history()[+li.dataset.i]; out('Đã nhảy về trạng thái: ' + esc(h ? h.label : '')); status('Đã nhảy về trạng thái lịch sử'); } });
  $('rvUndo').onclick = () => RV.undo();
  $('rvRedo').onclick = () => RV.redo();
  $('rvRebind').onclick = () => { try { A.doBind && A.doBind(); out('Đã gắn lại da theo xương mới.'); } catch (e) { out('Lỗi: ' + esc(e.message)); } };
  $('rvSelfCheck').onclick = () => { out('Đang tự kiểm…');
    setTimeout(() => { try { const r = RV.selfCheck();
      out(`Tự kiểm RIGVIEW: <b>${r.pass}/${r.total} PASS</b>` + (r.fail ? '<br>' + r.checks.filter(c => !c.ok).map(c => '✗ ' + esc(c.name) + (c.detail ? ' — ' + esc(c.detail) : '')).join('<br>') : '<br><span class="ok">Mọi kiểm tra đều đạt (trên rig ma-nơ-canh thử, không đụng rig đang mở).</span>'));
      log('Rig viewport tự kiểm: ' + r.pass + '/' + r.total + ' PASS');
    } catch (e) { out('Lỗi tự kiểm: ' + esc(e.message)); } }, 30); };

  /* ---------- phím tắt (capture để chặn hoàn tác tư thế của tab 8) ---------- */
  document.addEventListener('keydown', e => { if (!RV.active) return; if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.stopPropagation(); e.shiftKey ? RV.redo() : RV.undo(); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); e.stopPropagation(); RV.redo(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && A.U.sel != null) { e.preventDefault(); e.stopPropagation();
      const j = A.U.sel, sc = TS(); if (!sc) return;
      const mode = RV.sub === 'delSub' ? 'subtree' : 'relink';
      if (confirm('Xoá xương "' + sc.nodes[j].name + '"' + (mode === 'subtree' ? ' và TOÀN BỘ cây con của nó' : ', các xương con nối lại cho cha') + '?\n(Có thể hoàn tác bằng Ctrl+Z)')) {
        try { RV.deleteBone(sc, j, mode); status('Đã xoá ' + sc.nodes[j].name); } catch (err) { status('Lỗi: ' + err.message); } } }
  }, true);
  /* nháy đúp vào khớp để đổi tên tại chỗ (kèm frameAll sẵn có của canvas) */
  VIEW.canvas.addEventListener('dblclick', e => { if (!RV.active) return; const r = VIEW.canvas.getBoundingClientRect(); RV.openRenameAt(e.clientX - r.left, e.clientY - r.top); });
  /* kéo preset đã lưu thả lên viewport → xem trước */
  VIEW.canvas.addEventListener('dragover', e => { if (RV.active) e.preventDefault(); });
  VIEW.canvas.addEventListener('drop', e => { if (!RV.active) return; e.preventDefault();
    const n = e.dataTransfer && e.dataTransfer.getData('text/rigview-preset'); if (!n) return;
    const sc = TS(); if (!sc) return;
    try { const all = RV.listPresets(); if (!all.some(p => p.name === n)) return;
      const data = JSON.parse(localStorage.getItem('bvh_rigview_presets_v1') || '{}')[n]; if (!data) return;
      const byName = new Map(sc.joints.map(j => [sc.nodes[j].name, j]));
      const map = new Map(); const W = SK.worldRest(sc);
      for (const nd of data.nodes) { const j = byName.get(nd.name); if (j == null) continue;
        const par = sc.nodes[j].parent; const Wp = par != null ? W[par] : M.m4I();
        map.set(j, M.m4pos(M.m4mul(Wp, M.m4trs(nd.t, nd.r)))); }
      RV.setDropGhost(map, 'preset:' + n);
      $('rvPresetGo').disabled = false; $('rvPresetCancel').disabled = false;
      out(`Đang xem trước mẫu “${esc(n)}” (${map.size} xương khớp tên). Bấm “Chốt” để áp dụng.`);
    } catch (err) { out('Lỗi: ' + esc(err.message)); } });
  $('rvPresetChip').addEventListener('dragstart', e => { const n = $('rvPresetSaved').value; if (n) e.dataTransfer.setData('text/rigview-preset', n); });

  /* ---------- lớp phủ viewport ---------- */
  const ringR = () => Math.max(0.04, VIEW.cam.dist * 0.085);
  S.hooks.push(f => {
    if (!RV.active) return;
    if (A.U.mode !== 'rigview') { deactivate(); return; }
    const it = TI(), sc = TS(); if (!it || !sc || it.sc !== sc) return;
    const bend = RV.bendOn();
    if (bend) { try { VIEW.poseW(it, POSE.world(RV.bendPose(sc, bend.which, bend.angle))); } catch (e) { VIEW.pose(it, null, 0); } }
    else VIEW.pose(it, null, 0);
    const W = it.W; if (!W) return;
    /* vòng roll quanh trục xương đang chọn */
    if (RV.sub === 'roll' && A.U.sel != null && W[A.U.sel]) { const j = A.U.sel, c = M.m4pos(W[j]);
      const par = sc.nodes[j].parent; const ax = par != null ? M.norm(M.sub(c, M.m4pos(W[par]))) : [0, 1, 0];
      let u = Math.abs(ax[1]) < 0.9 ? M.norm(M.cross(ax, [0, 1, 0])) : M.norm(M.cross(ax, [1, 0, 0])); const v = M.cross(ax, u); const r = ringR();
      for (let i = 0; i < 48; i++) { const a0 = i / 48 * 2 * Math.PI, a1 = (i + 1) / 48 * 2 * Math.PI;
        const p0 = M.add(c, M.add(M.scl(u, Math.cos(a0) * r), M.scl(v, Math.sin(a0) * r)));
        const p1 = M.add(c, M.add(M.scl(u, Math.cos(a1) * r), M.scl(v, Math.sin(a1) * r)));
        VIEW.overlay.lines.push([[...p0, 1, 1, 1, 0.9], [...p1, 1, 1, 1, 0.9]]); } }
    /* khung xương mẫu xem trước (bán trong suốt, xanh lơ) */
    const gh = RV.presetGhost;
    if (gh && gh.map) { for (const [j, pos] of gh.map) { const par = sc.nodes[j].parent;
        if (par != null && gh.map.has(par)) { const pp = gh.map.get(par); VIEW.overlay.lines.push([[...pp, 0.3, 0.9, 1, 0.55], [...pos, 0.3, 0.9, 1, 0.55]]); }
        VIEW.overlay.handles.push([...pos, 0.3, 0.9, 1, 0.9]); } }
    /* khớp lệch khỏi da: tô đỏ */
    for (const j of RV.offSkin) if (W[j]) VIEW.overlay.big.push([...M.m4pos(W[j]), 1, 0.25, 0.25, 0.95]);
    /* xem trước kéo-thêm-xương / đổi cha / gộp */
    const d = RV.tool.d;
    if (d) { if (d.kind === 'add' && d.armed && d.cur) { VIEW.overlay.lines.push([[...d.start, 0.4, 1, 0.6, 0.9], [...d.cur, 0.4, 1, 0.6, 0.9]]); VIEW.overlay.handles.push([...d.cur, 0.4, 1, 0.6, 1]); }
      if (d.kind === 'parent' && d.target != null && W[d.target]) VIEW.overlay.big.push([...M.m4pos(W[d.target]), 0.3, 1, 0.5, 0.95]); }
    if (RV.tool.first != null && W[RV.tool.first]) VIEW.overlay.big.push([...M.m4pos(W[RV.tool.first]), 1, 0.9, 0.3, 0.95]);
  });
  S.onTarget.push(() => { try { RV.resetHistory(); RV.bendTestOff(); RV.presetCancel(); bendOn = false; $('rvBend').textContent = 'Thử uốn 90°'; renderHist(); refreshSaved(); } catch (e) {} });
  log('Rig viewport: đã thêm chế độ 🔧 Rig + khối điều khiển tab 6');
})();
