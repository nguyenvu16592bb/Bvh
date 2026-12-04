"use strict";
/* ===================================================================================
   47_ui_autogen.js — giao diện "Auto Gen IK/FK AI" (Đội M, v7)
   IIFE, append khối điều khiển vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   - Nút "Auto Gen IK/FK AI": 1 lần bấm, chạy AUTOGEN.autoGen trên rig đang nạp.
   - Báo cáo trước/sau: chuỗi đã tạo (solver + số khớp + blend + cực), giới hạn đã
     đặt, chuỗi bỏ qua + lý do; nút "Hoàn tác auto gen" khôi phục limits/blend cũ.
   - "Bake IK → FK": nướng lớp IK sống vào clip (có hoàn tác qua A.U.undo);
     "Kiểm chứng bake": xuất BVH rồi đọc lại, so góc khớp (AUTOGEN.verifyBakeBVH).
   - Preset tay sau auto gen: HAND2 nếu có, không thì IKFK2.fingerPreset.
   - "Tự bake trước khi xuất": hook S.preExport — khi xuất BVH/GLB/FBX, nướng lớp
     IK sống của auto gen vào clip trước (có snapshot hoàn tác), tắt được.
   - Mọi thao tác sửa tư thế đi qua A.quickEdit; thao tác cả clip tự chụp snapshot.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.AUTOGEN) return;
  const K = A.AUTOGEN, TS = () => S.target;
  const log = A.log, status = A.status, val = id => +$(id).value;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; try { A.ensureAnim(); } catch (e) { status('Chưa có rig để tạo clip'); return null; } return S.anim ? sc : null; };
  /* thao tác cả clip có hoàn tác (theo mẫu clipEdit ở 27_ui_ikfk2.js) */
  function clipEdit(fn, label) {
    const sc = TS(); if (!sc || !S.anim) return status('Chưa có clip');
    try { const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('AUTOGEN: ' + label);
    } catch (e) { log('AUTOGEN lỗi:', e.message); status('Lỗi: ' + e.message); }
  }

  /* ---------- dựng khối điều khiển ---------- */
  const box = document.createElement('div');
  box.id = 'agbox';
  box.innerHTML = `
  <details class="sec" open><summary>🤖 Auto Gen IK/FK AI (1 lần bấm)</summary><div>
    <div class="note" id="agRig">—</div>
    <div class="btns"><button class="btn" id="agGo">🤖 Auto Gen IK/FK AI</button><button class="btn sec" id="agUndo">↩ Hoàn tác auto gen</button></div>
    <div class="btns"><button class="btn sec" id="agBake">🔥 Bake IK → FK (cả clip)</button><button class="btn sec" id="agVerify">🔍 Kiểm chứng bake (xuất BVH đọc lại)</button><button class="btn sec" id="agSelf">🧪 Tự kiểm (selfCheck)</button></div>
    <div class="row"><label>Preset tay sau auto gen</label><select id="agHandPreset" style="flex:1"></select>
    <select id="agHandSide"><option value="L">Trái</option><option value="R">Phải</option><option value="both" selected>Cả hai</option></select>
    <button class="btn sec" id="agHandApply">Áp preset tay</button></div>
    <div class="row"><label><input type="checkbox" id="agAutoBake" checked> Tự bake IK sống trước khi xuất (BVH/GLB/FBX)</label></div>
    <div class="note" id="agOut">Chưa chạy auto gen. Bấm “Auto Gen IK/FK AI” để tự phát hiện chuỗi chi, đặt cực + giới hạn khớp + blend FK↔IK + lớp IK sống trên rig đang nạp. Rig hòa thượng mẫu chỉ có ngón trỏ 2 bên — các ngón khác sẽ được báo thiếu, không crash.</div>
  </div></details>`;
  $('p-pose').appendChild(box);

  const fmtLim = L => `X ${L[0]}/${L[1]} · Y ${L[2]}/${L[3]} · Z ${L[4]}/${L[5]}`;
  const esc = A.esc;
  /* bảng trong pane hẹp: bọc overflow-x để không tràn ngang (theo .iktab sẵn có) */
  const scrollTbl = inner => `<div style="overflow-x:auto">${inner}</div>`;

  function renderReport(rep) {
    if (!rep) { $('agOut').innerHTML = 'Chưa chạy auto gen.'; return; }
    const chains = rep.chains.map(c => `<tr><td>${esc(c.label)}</td><td>${esc(c.solver)}</td><td>${c.joints.length} khớp</td><td>${Math.round(c.blend * 100)}% ${c.blend > 0 ? 'IK' : 'FK'}</td></tr>`).join('');
    const poles = rep.chains.filter(c => c.pole).map(c => `${esc(c.label)}: (${c.pole.map(v => v.toFixed(2)).join(', ')})`).join('<br>');
    const lims = rep.chains.flatMap(c => c.limits.map(L => `<tr><td>${esc(L.name)}</td><td>${esc(L.role || '')}</td><td>${fmtLim(L.lim)}</td></tr>`)).join('');
    const skip = rep.skipped.length ? rep.skipped.map(s => `<tr><td>${esc(s.chain)}</td><td>${esc(s.reason)}</td></tr>`).join('')
      : '<tr><td colspan="2">Không có chuỗi nào bị bỏ qua.</td></tr>';
    $('agOut').innerHTML =
      `<b>Auto Gen xong</b> — rig ${esc(rep.rigTypeLabel)} · ${rep.joints} khớp · ${rep.chains.length} chuỗi · ${rep.limitsSet} giới hạn · ${rep.liveAdded} lớp IK sống` +
      (rep.liveMiss.length ? ` · <span class="bad">không ghim được: ${esc(rep.liveMiss.join('; '))}</span>` : '') +
      `<br>Trước: ${rep.before.limits} giới hạn trong sc.limits · ${rep.before.live} lớp sống → Sau: ${rep.after.limits} giới hạn · ${rep.after.live} lớp sống` +
      scrollTbl(`<table class="iktab"><tr><th>Chuỗi đã tạo</th><th>Solver</th><th>Khớp</th><th>Blend</th></tr>${chains}</table>`) +
      (poles ? `<div class="note" style="word-break:break-all">Cực (tư thế nghỉ):<br>${poles}</div>` : '') +
      scrollTbl(`<table class="iktab"><tr><th>Giới hạn khớp</th><th>Vai trò</th><th>Mức (°)</th></tr>${lims}</table>`) +
      scrollTbl(`<table class="iktab"><tr><th>Chuỗi bỏ qua</th><th>Lý do</th></tr>${skip}</table>`) +
      `<div class="note">Lớp IK sống ghim tay/chân/ngón tại vị trí hiện tại — kéo đích trong bảng IK tab 8 để di chuyển. Cột sống/cổ để FK (blend 0). Bấm “Bake IK → FK” trước khi xuất, hoặc để “Tự bake trước khi xuất” tự làm.</div>`;
  }
  function refreshRig() {
    const sc = TS(); if (!sc) { $('agRig').textContent = 'Chưa có rig.'; return; }
    try {
      const det = K.detectChains(sc);
      if (!det.ok) { $('agRig').textContent = 'Không phát hiện được chuỗi: ' + (det.missing || []).join('; '); return; }
      const byKind = k => det.chains.filter(c => c.kind === k).length;
      $('agRig').innerHTML = `Rig: <b>${esc(det.rigTypeLabel)}</b> · ${det.joints} khớp · phát hiện được: tay ${byKind('arm')}/2 · chân ${byKind('leg')}/2 · ngón tay ${byKind('finger')}/10 · ngón chân ${byKind('toe')}/2 · cột sống ${byKind('spine')}/1 · cổ ${byKind('neck')}/1 · bỏ qua ${det.skipped.length} chuỗi` +
        (K.isApplied(sc) ? ' · <span class="ok">✓ đã auto gen</span>' : '');
      const sel = $('agHandPreset');
      if (!sel.options.length) sel.innerHTML = K.handPresets().map(p => `<option value="${p.key}">${esc(p.label)} (${p.via})</option>`).join('');
    } catch (e) { log('AUTOGEN lỗi: ' + e.message); }
  }

  /* ---------- nút chính ---------- */
  $('agGo').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const p = POSE.sample(sc, S.anim, frameK());
    const rep = K.autoGen(sc, { pose: p });
    if (!rep.ok) { status('Auto Gen thất bại: ' + (rep.missing || []).join(' · ')); log('AUTOGEN thất bại:', (rep.missing || []).join('; ')); return; }
    renderReport(rep); refreshRig();
    status(`Auto Gen xong: ${rep.chains.length} chuỗi · ${rep.limitsSet} giới hạn · ${rep.liveAdded} lớp sống · bỏ qua ${rep.skipped.length}`);
    log(`AUTOGEN: ${rep.chains.length} chuỗi, ${rep.limitsSet} giới hạn, ${rep.liveAdded} lớp sống, bỏ qua ${rep.skipped.length}`);
  };
  $('agUndo').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const r = K.undo(sc);
    if (!r.ok) { status('Hoàn tác thất bại: ' + (r.missing || []).join(' · ')); return; }
    renderReport(null); refreshRig();
    $('agOut').innerHTML = `Đã hoàn tác auto gen — khôi phục limits/blend cũ (sc.limits còn ${r.restored.limits} mục · ${r.restored.live} lớp sống).`;
    status('Đã hoàn tác auto gen'); log('AUTOGEN: đã hoàn tác, sc.limits ' + r.restored.limits + ' mục, live ' + r.restored.live);
  };
  $('agBake').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    clipEdit((s2, anim) => { const r = K.bakeToClip(s2, anim);
      if (!r.ok) { status('Bake thất bại: ' + (r.missing || []).join(' · ')); return; }
      $('agOut').innerHTML = `Đã bake IK → FK: ${r.frames} frame · ${r.joints} khớp (${esc(r.jointNames.slice(0, 12).join(', '))}${r.joints > 12 ? '…' : ''}). Clip đã ghi FK, xuất BVH/GLB/FBX sẽ giữ nguyên tư thế IK.`;
      status(`Đã bake IK → FK (${r.frames} frame, ${r.joints} khớp)`);
    }, 'Bake IK → FK');
  };
  $('agVerify').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    const v = K.verifyBakeBVH(sc, S.anim);
    if (!v.ok && v.worstMm == null) { status('Kiểm chứng thất bại: ' + (v.missing || []).join(' · ')); log('AUTOGEN kiểm chứng thất bại:', (v.missing || []).join('; ')); return; }
    const cls = v.status === 'PASS' ? 'ok' : v.status === 'WARN' ? '' : 'bad';
    $('agOut').innerHTML = `<span class="${cls}"><b>Kiểm chứng bake: ${v.status}</b></span> — ${esc(v.detail || '')} · đã bake ${v.bakedFrames} frame.`;
    status(`Kiểm chứng bake: ${v.status} — lệch lớn nhất ${v.worstMm} mm`);
    log('AUTOGEN kiểm chứng bake:', v.status, v.detail || '');
  };
  $('agSelf').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const r = K.selfCheck(sc);
    $('agOut').innerHTML = `<b>Tự kiểm AUTOGEN.selfCheck(): ${r.pass} PASS / ${r.fail} FAIL${r.warn ? ' / ' + r.warn + ' WARN' : ''}${r.info ? ' / ' + r.info + ' INFO' : ''}</b>` +
      `<table class="iktab"><tr><th>Mục kiểm</th><th>Kết quả</th><th>Giá trị</th><th>Chi tiết</th></tr>` +
      r.checks.map(c => `<tr><td>${esc(c.name)}</td><td><span class="st ${c.st}">${c.st}</span></td><td>${esc(c.value)}</td><td>${esc(c.detail)}</td></tr>`).join('') + '</table>';
    status(`Tự kiểm: ${r.pass} PASS / ${r.fail} FAIL`);
    log(`AUTOGEN selfCheck: ${r.pass} PASS / ${r.fail} FAIL`);
  };
  $('agHandApply').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const side = $('agHandSide').value, name = $('agHandPreset').value;
    A.quickEdit(p => { const r = K.applyHandPreset(p, side, name);
      if (!r.ok && !r.joints.length) status('Preset tay thất bại: ' + (r.missing || []).join(' · '));
      else status(`Preset tay “${name}” qua ${r.via}: ${r.joints.length} khớp${r.missing && r.missing.length ? ' — thiếu: ' + r.missing.join(' · ') : ''}`);
      log('AUTOGEN preset tay:', name, 'qua', r.via, r.joints.length + ' khớp', (r.missing || []).join('; '));
      return r.joints.length ? r.joints : sc.joints; }, 'Preset tay: ' + name);
  };

  /* ---------- tự bake trước khi xuất (hook S.preExport, tắt được) ---------- */
  S.preExport.push(() => {
    try {
      if (!$('agAutoBake') || !$('agAutoBake').checked) return;
      const sc = TS(); if (!sc || !S.anim || !K.hasLive(sc)) return;
      const snap = POSE.snapshot(S.anim, sc.joints);
      const r = K.bakeToClip(sc, S.anim);
      if (r.ok) { A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
        log(`AUTOGEN: tự bake IK sống trước khi xuất (${r.frames} frame, ${r.joints} khớp)`); }
    } catch (e) { log('AUTOGEN preExport:', e.message); }
  });

  /* ---------- cập nhật khi đổi rig ---------- */
  S.onTarget.push(() => { try { refreshRig(); } catch (e) { log('AUTOGEN lỗi: ' + e.message); } });
  if (TS()) refreshRig();
})();
