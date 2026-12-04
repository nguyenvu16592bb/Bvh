/* ===================================================================================
   57_ui_skelai.js — giao diện "🤖 Auto Gen Skeleton AI" (Đội R, v7)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 53_ui_skel2.js).
   - Nút "Auto Gen Skeleton AI": xem trước ghost khung xương AI (chưa tạo xương thật).
   - "Chốt xương AI": dựng scene mới (SKELAI.commit) rồi đổi target sang scene mới.
   - "Huỷ xem trước": xoá ghost. "Hoàn tác": về lại scene mesh/rig trước khi gen.
   - Khớp tin cậy thấp (< 50%): điểm màu hổ phách + nhãn ⚠ trên viewport qua
     S.hooks + VIEW.project (mẫu 23_ui_parts.js / 53_ui_skel2.js); nút "chỉ hiện
     khớp cần sửa tay" lọc cây xương + nhãn (ẩn xương trên viewport cần hook H2).
   - Mọi nút chỉ chạy khi người dùng bấm; không tự chạy lúc tải trang.
   =================================================================================== */
(() => {
  const A = window.BVHAPP; if (!A || !A.SKELAI) return;
  const S = A.S, K = A.SKELAI, $ = id => document.getElementById(id);
  if ($('p-skelai')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc, TS = () => S.target, TI = () => S.targetItem;
  const need = () => { if (!TS()) { out('Chưa có mesh/rig — nạp nhân vật / mở file GLB/FBX trước.'); return false; } return true; };
  const out = h => { const el = $('skOut'); if (el) el.innerHTML = h; };
  let onlyLow = false;   // chỉ hiện khớp cần sửa tay (lọc cây + nhãn)

  const btn = document.createElement('button');
  btn.dataset.t = 'skelai'; btn.textContent = '🤖 Skeleton AI';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-skelai';
  pane.innerHTML = `
  <h3>🤖 Auto Gen Skeleton AI — phân tích mesh rồi tự tạo xương</h3>
  <div class="note">AI đo mesh đang nạp (đáy chậu, vai, cổ, góc tay, tầm tay, đầu, bàn tay, ngón, bàn chân) → tự đặt khớp bám tâm tiết diện chi, cân đối xứng trái↔phải, tự chọn hồ sơ xương, tự gắn da rồi chạy ngay bộ test rig 3DLabTools. <b>Khác Auto-Rig cũ ở tab 10</b> (tối ưu thể tích + sửa rig có sẵn): đây là bước <i>tạo xương mới thông minh</i> từ mesh chưa rig. Nút chính chỉ xem trước ghost — bấm “Chốt xương AI” mới tạo xương thật, có hoàn tác.</div>
  <div class="row"><span class="mono" id="skRig">—</span></div>

  <h3>1 · Nhận diện giải phẫu (kiểu 3DLabTools)</h3>
  <div class="row"><button class="btn" id="skDetect">🔍 Phân tích mesh</button><span class="mono" id="skDetectOut"></span></div>
  <div id="skAnatomy"></div>

  <h3>2 · Cài đặt tạo xương</h3>
  <div class="row"><label>Bộ tên xương</label><select id="skPreset" style="flex:1">
    <option value="auto" selected>Tự động (theo rig cũ, không có thì Mixamo)</option>
    <option value="mixamo">Mixamo (mixamorig:…)</option><option value="tripo">Tripo (Armature + mixamorig:…)</option>
    <option value="cmu">CMU (tên BVH chuẩn)</option></select></div>
  <div class="row"><label>Hồ sơ xương</label><select id="skProfile" style="flex:1">
    <option value="auto" selected>Tự động (theo độ phức tạp mesh + độ tin cậy)</option>
    <option value="basic">Basic 35 — khung chính, không ngón</option>
    <option value="standard">Standard 64 — thêm ngón tay</option>
    <option value="advanced">Advanced 133 — lớp đầy đủ nhất</option></select></div>
  <div class="row"><label>Ngón tay</label><select id="skFingers" style="flex:1">
    <option value="auto" selected>Theo hồ sơ đã chọn</option><option value="on">Luôn dựng ngón tay</option><option value="off">Không dựng ngón tay</option></select></div>
  <div class="note">Hồ sơ 35/64/133 là lớp hồ sơ của tool thật; số khớp thực dựng do khung RIG.build quyết định (27 không ngón, ~59 có ngón) — báo cáo ghi rõ cả hai số.</div>

  <h3>3 · Tạo xương (xem trước → chốt)</h3>
  <div class="btns"><button class="btn" id="skGo">🤖 Auto Gen Skeleton AI</button>
    <button class="btn ok" id="skCommit">✓ Chốt xương AI</button>
    <button class="btn sec" id="skCancel">✕ Huỷ xem trước</button>
    <button class="btn sec" id="skUndo">↩ Hoàn tác (<span id="skUndoN">0</span>)</button></div>
  <div class="row"><label><input type="checkbox" id="skOnlyLow"> Chỉ hiện khớp cần sửa tay (tin cậy &lt; 50%)</label>
    <label><input type="checkbox" id="skLabels" checked> Nhãn khớp AI trên viewport</label></div>
  <div class="note">Xem trước vẽ khung xương AI dạng ghost màu cyan trên viewport (chưa tạo xương thật). Khớp tin cậy thấp hiện điểm màu hổ phách + nhãn ⚠ — kéo sửa tay trên viewport bằng tab Rig viewport (Đội E) sau khi chốt.</div>
  <div id="skPlan"></div>

  <h3>4 · Cây xương AI (⚠ = tin cậy thấp, cần sửa tay)</h3>
  <div id="skTree" class="mono" style="max-height:300px;overflow:auto;white-space:pre-wrap">Chưa chạy auto gen.</div>

  <h3>5 · Gắn da + bộ test rig</h3>
  <div class="row"><button class="btn sec" id="skRetest">🔍 Chạy lại bộ test rig</button><span class="mono" id="skTestOut"></span></div>
  <div id="skSkin"></div>

  <h3>Kiểm thử nhanh (SKELAI.selfCheck)</h3>
  <div class="row"><button class="btn sec" id="skSelf">Chạy tự kiểm</button><span class="mono" id="skSelfOut"></span></div>

  <h3>Hook cần đội tích hợp thêm</h3>
  <div id="skHooks"></div>
  <div id="skOut" style="margin-top:8px"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ================= hiển thị ================= */
  const confCls = v => v >= 70 ? 'ok' : v >= 50 ? '' : 'bad';
  function renderAnatomy(a) {
    if (!a || !a.ok) { $('skAnatomy').innerHTML = '<div class="bad">Không phân tích được: ' + esc((a && a.missing || ['?']).join('; ')) + '</div>'; return; }
    $('skDetectOut').textContent = a.label + ' · hồ sơ gợi ý: ' + a.recommendedProfile;
    $('skAnatomy').innerHTML =
      `<div class="note"><b>${esc(a.label)}</b> — bằng chứng: ${esc(a.evidence.join(', ') || 'không đủ')} · hồ sơ gợi ý: <b>${esc(a.recommendedProfile)}</b>` +
      (a.notes.length ? `<br>⚠ ${a.notes.map(esc).join('<br>⚠ ')}` : '') + '</div>' +
      `<div style="overflow-x:auto"><table class="iktab"><tr><th>Bộ phận</th><th>Độ tin cậy</th><th>Bộ phận</th><th>Độ tin cậy</th></tr>` +
      [0, 2, 4, 6, 8, 10, 12].map(i => { const p1 = K.PARTS[i], p2 = K.PARTS[i + 1];
        return `<tr><td>${esc(p1.vi)}</td><td><span class="${confCls(a.confidence[p1.id])}">${a.confidence[p1.id]}%</span></td><td>${esc(p2.vi)}</td><td><span class="${confCls(a.confidence[p2.id])}">${a.confidence[p2.id]}%</span></td></tr>`; }).join('') +
      `</table></div>` +
      `<div class="note">Số đo thật: cao ${a.measures.H} m · ${a.measures.heads} đầu · đáy chậu ${a.measures.crotchY != null ? a.measures.crotchY : '— (áo dài)'} · nửa thân ${a.measures.torsoHalf} · vai ${a.measures.shHalf} · góc tay ${a.measures.armAngle}° · tay ${a.measures.handPtsL}/${a.measures.handPtsR} điểm · cụm ngón ${a.measures.fingerClusters} · bàn chân ${a.measures.footPts} điểm · ngón chân ${a.measures.toeSides}/2 bên · mẫu ${a.measures.nPts} điểm.</div>`;
  }
  function renderPlan(plan) {
    if (!plan || !plan.ok) { $('skPlan').innerHTML = plan ? '<div class="bad">Auto Gen thất bại: ' + esc((plan.missing || []).join('; ')) + '</div>' : ''; renderTree(null); return; }
    $('skPlan').innerHTML =
      `<div class="note"><b>Đang xem trước ghost</b> — hồ sơ <b>${esc(plan.profile.label)}</b> (${esc(plan.profileReason)}) · bộ tên <b>${esc(plan.preset)}</b> (${esc(plan.presetHow)}) · ${plan.positions.size} khớp · đối xứng trước cân ${plan.symBeforeMm} mm → sau cân 0 mm · khớp tin cậy thấp: <b>${plan.lowJoints.length}</b> (đánh dấu ⚠ bên dưới + trên viewport). Bấm “Chốt xương AI” để tạo xương thật + gắn da + chạy bộ test rig.</div>`;
    renderTree(plan);
  }
  function renderTree(plan) {
    const el = $('skTree'); if (!plan) { el.innerHTML = 'Chưa chạy auto gen.'; return; }
    const rows = [];
    const seen = new Set();
    const walk = (name, d) => { if (seen.has(name)) return; seen.add(name);
      const conf = plan.jointConf[name] ?? 0, low = conf < K.LOW_THR;
      if (onlyLow && !low) { /* vẫn duyệt con để không mất nhánh thấp bên dưới */ }
      else rows.push(`${'  '.repeat(d)}${low ? '⚠ ' : '· '}${esc(name)} — ${conf}%${low ? ' (cần sửa tay)' : ''}`);
      for (const [n, par] of plan.parents) if (par === name) walk(n, d + 1); };
    for (const [n, par] of plan.parents) if (par == null) walk(n, 0);
    for (const n of plan.positions.keys()) if (!seen.has(n)) walk(n, 0);
    const shown = rows.length;
    el.innerHTML = esc(rows.join('\n')) + (onlyLow ? `\n— chỉ hiện ${shown} khớp cần sửa tay / tổng ${plan.positions.size} khớp` : '');
  }
  function renderResult(res) {
    if (!res || !res.ok) { $('skSkin').innerHTML = res ? '<div class="bad">Chốt thất bại: ' + esc((res.missing || []).join('; ')) + '</div>' : ''; return; }
    const w = res.weight, t = res.test;
    $('skSkin').innerHTML =
      `<div class="note"><b>Đã tạo xương AI</b> — ${res.joints} khớp · hồ sơ ${esc(res.profile.label)} · bộ tên ${esc(res.preset)} · ${res.ms} ms` +
      (res.bind ? `<br>Gắn da: ${w.verts - w.unweighted}/${w.verts} đỉnh đã gắn · chưa gắn ${w.unweighted} đỉnh · tổng weight lệch tối đa ${w.sumErr} · trung bình ${w.avgInf} xương/đỉnh · tối đa ${w.maxInf} xương/đỉnh` +
        (w.noWeightBones.length ? `<br>⚠ Xương không kéo đỉnh nào: ${esc(w.noWeightBones.slice(0, 8).join(', '))}` : '') : `<br><span class="bad">Gắn da lỗi: ${esc(res.bindErr || '?')}</span>`) +
      `<br>Khớp tin cậy thấp: ${res.lowJoints.length} — ${esc(res.lowJoints.slice(0, 10).join(', '))}${res.lowJoints.length > 10 ? '…' : ''}</div>` +
      (t && t.ok ? `<div class="note"><b>Bộ test rig 3DLabTools: ${t.pass} PASS / ${t.warn} WARN / ${t.fail} FAIL (điểm ${t.score})</b> · panel: ${t.panelOk} OK / ${t.panelReview} REVIEW` +
        (t.missingRoles.length ? `<br>Vai trò còn thiếu: ${esc(t.missingRoles.join(', '))}` : '') +
        (t.fails.length ? `<br><span class="bad">FAIL: ${t.fails.map(f => esc(f.id + ' — ' + f.detail)).join('<br>')}</span>` : '') +
        (t.warns.length ? `<br>WARN: ${t.warns.slice(0, 5).map(f => esc(f.id)).join(', ')}` : '') + '</div>'
        : `<div class="bad">${esc(t ? (t.summary || (t.missing || []).join('; ')) : 'không có kết quả test')}</div>`);
    $('skTestOut').textContent = t && t.ok ? `điểm ${t.score} · ${t.pass} PASS / ${t.warn} WARN / ${t.fail} FAIL` : '';
    $('skUndoN').textContent = K.undoDepth();
    renderTree(null);
    $('skTree').innerHTML = 'Đã chốt xương — cây xương thật xem ở tab “🦴 Xương mở rộng”. Khớp tin cậy thấp trên rig mới:\n' +
      esc((res.lowJoints.map(n => '⚠ ' + n + ' — ' + (res.jointConf[n] ?? 0) + '%').join('\n') || 'không có'));
  }
  function refreshRig() {
    const sc = TS();
    $('skRig').textContent = sc ? `${sc.name || ''} · ${sc.joints.length} xương · ${sc.meshes.length} mesh · ${sc.meshes.reduce((s, m) => s + (m.pos ? m.pos.length / 3 : 0), 0)} đỉnh${sc._skelai ? ' · ✓ đã tạo bằng Skeleton AI' : sc.joints.length ? '' : ' · chưa có rig — đúng đối tượng của Auto Gen'}` : 'Chưa có rig.';
    $('skUndoN').textContent = K.undoDepth();
  }
  const opts = () => ({ preset: $('skPreset').value,
    profile: $('skProfile').value,
    fingers: $('skFingers').value === 'auto' ? null : $('skFingers').value === 'on' });

  /* ================= nút ================= */
  $('skDetect').onclick = () => { if (!need()) return;
    try { const a = K.detectAnatomy(TS()); renderAnatomy(a);
      A.status(a.ok ? `Phân tích xong: ${a.label} · hồ sơ gợi ý ${a.recommendedProfile}` : 'Phân tích thất bại: ' + (a.missing || []).join('; '));
      A.log('SKELAI phân tích: ' + (a.ok ? a.label + ', hồ sơ gợi ý ' + a.recommendedProfile : (a.missing || []).join('; '))); }
    catch (e) { out('Lỗi phân tích: ' + esc(e.message)); } };
  $('skGo').onclick = () => { if (!need()) return;
    try { const plan = K.preview(TS(), opts()); renderPlan(plan);
      if (plan.ok) { A.status(`Xem trước ghost: ${plan.positions.size} khớp · hồ sơ ${plan.profile.label} · ${plan.lowJoints.length} khớp cần sửa tay — bấm “Chốt xương AI” để tạo thật`);
        A.log(`SKELAI xem trước: ${plan.positions.size} khớp, hồ sơ ${plan.profile.label}, thấp ${plan.lowJoints.length}`); }
      else { A.status('Auto Gen thất bại: ' + (plan.missing || []).join(' · ')); A.log('SKELAI thất bại:', (plan.missing || []).join('; ')); } }
    catch (e) { out('Lỗi auto gen: ' + esc(e.message)); A.log('SKELAI lỗi:', e.message); } };
  $('skCommit').onclick = async () => { if (!need()) return;
    try { const res = K.commit(TS(), opts());
      if (!res.ok) { A.status('Chốt thất bại: ' + (res.missing || []).join(' · ')); renderResult(res); return; }
      renderResult(res);
      await A.setTarget(res.sc);
      A.status(`Đã tạo xương AI: ${res.joints} khớp · gắn da ${res.weight ? res.weight.verts - res.weight.unweighted : '?'} đỉnh · test rig điểm ${res.test && res.test.ok ? res.test.score : '?'}`);
      A.log(`SKELAI chốt: ${res.joints} khớp, hồ sơ ${res.profile.label}, test ${res.test && res.test.ok ? res.test.score : '?'}`); }
    catch (e) { out('Lỗi chốt: ' + esc(e.message)); A.log('SKELAI chốt lỗi:', e.message); } };
  $('skCancel').onclick = () => { const r = K.cancel(); renderPlan(null); $('skPlan').innerHTML = r.hadPreview ? 'Đã huỷ xem trước ghost.' : 'Không có ghost đang xem trước.';
    A.status('Đã huỷ xem trước'); };
  $('skUndo').onclick = async () => { const r = K.undo();
    if (!r.ok) { A.status('Hoàn tác thất bại: ' + (r.missing || []).join(' · ')); return; }
    await A.setTarget(r.sc); renderResult(null); $('skSkin').innerHTML = '';
    A.status('Đã hoàn tác: ' + r.label); A.log('SKELAI hoàn tác: ' + r.label); };
  $('skRetest').onclick = () => { if (!need()) return;
    try { const t = K.runRigTest(TS());
      $('skTestOut').textContent = t.ok ? `điểm ${t.score} · ${t.pass} PASS / ${t.warn} WARN / ${t.fail} FAIL` : 'chưa chạy được';
      out(t.ok ? esc(t.summary) + (t.fails.length ? '<br><span class="bad">FAIL: ' + t.fails.map(f => esc(f.id + ' — ' + f.detail)).join('<br>') + '</span>' : '')
        : esc(t.summary || (t.missing || []).join('; ')));
      A.status(t.ok ? `Bộ test rig: điểm ${t.score}` : 'Chạy bộ test rig thất bại'); }
    catch (e) { out('Lỗi chạy test: ' + esc(e.message)); } };
  $('skOnlyLow').onchange = () => { onlyLow = $('skOnlyLow').checked; const p = K.getPreview(); if (p) renderTree(p); };
  $('skLabels').onchange = () => {};
  $('skSelf').onclick = () => { try { const r = K.selfCheck();
      $('skSelfOut').textContent = `${r.pass}/${r.total} PASS${r.fail ? ' · ' + r.fail + ' FAIL' : ''}`;
      out(r.checks.map(c => `${c.st === 'PASS' ? '✓' : '✗'} ${esc(c.id)}: ${esc(c.detail || c.value)}`).join('<br>'));
      A.status(`Tự kiểm SKELAI: ${r.pass} PASS / ${r.fail} FAIL`); A.log(`SKELAI selfCheck: ${r.pass} PASS / ${r.fail} FAIL`); }
    catch (e) { $('skSelfOut').textContent = 'lỗi: ' + e.message; } };
  $('skHooks').innerHTML = K.HOOKS.map(h => `<div class="note"><b>${h.id}</b> — ${esc(h.where)}<br>${esc(h.what)}</div>`).join('');

  /* ================= ghost + nhãn khớp tin cậy thấp trên viewport ================= */
  const vp = document.querySelector('.vp');
  const labelDivs = new Map();
  const getLabelDiv = key => { let d = labelDivs.get(key);
    if (!d) { d = document.createElement('div'); d.className = 'sklab';
      d.style.cssText = 'position:absolute;pointer-events:none;font:10px monospace;color:#ffb454;background:rgba(0,0,0,.6);border-radius:3px;padding:0 3px;transform:translate(-50%,-140%);white-space:nowrap;display:none;z-index:6';
      vp.appendChild(d); labelDivs.set(key, d); }
    return d; };
  S.hooks.push(() => {
    const sc = TS(), it = TI(), pv = K.getPreview();
    // item viewport phải thuộc đúng scene đang hiện (lúc setTarget đang chờ VIEW.add
    // thì target đã đổi nhưng targetItem vẫn là item cũ — đọc it.W[j] sẽ crash)
    if (!sc || !it || !it.W || it.sc !== sc) { for (const d of labelDivs.values()) d.style.display = 'none'; return; }
    const off = it.offset ? it.offset : [0, 0, 0];
    // ghost: khung xương AI đang xem trước (cyan) + điểm khớp
    if (pv && sc && pv.sourceSc === sc && it && it.W) {
      const pos = pv.positions;
      for (const [name, par] of pv.parents) { if (!par || !pos.has(par) || !pos.has(name)) continue;
        const a = M.add(pos.get(par), off), b = M.add(pos.get(name), off);
        VIEW.overlay.lines.push([[...a, 0.2, 0.9, 1, 0.9], [...b, 0.2, 0.9, 1, 0.9]]); }
      for (const [name, p] of pos) { const conf = pv.jointConf[name] ?? 0;
        const col = conf < K.LOW_THR ? [1, 0.65, 0.2, 1] : [0.2, 0.9, 1, 0.9];
        VIEW.overlay.handles.push([...M.add(p, off), ...col]); }
    }
    // khớp tin cậy thấp trên rig đã chốt: điểm hổ phách + nhãn ⚠
    const showLabels = $('skLabels') && $('skLabels').checked;
    if (sc && sc._skelaiLow && sc._skelaiLow.length && it && it.W) {
      for (const j of sc._skelaiLow) {
        const p = M.add(M.m4pos(it.W[j]), off);
        VIEW.overlay.handles.push([...p, 1, 0.65, 0.2, 1]);
        const d = getLabelDiv('low' + j);
        if (showLabels && (!onlyLow || true)) { const q = VIEW.project(p);
          if (!q.vis) { d.style.display = 'none'; continue; }
          d.style.display = ''; d.style.left = q.x + 'px'; d.style.top = q.y + 'px';
          d.textContent = '⚠ ' + sc.nodes[j].name + ' ' + (sc._skelaiConf[sc.nodes[j].name] ?? '?') + '%'; }
        else d.style.display = 'none'; }
    }
    // nhãn ghost (tên + % tin cậy) — chỉ khi đang xem trước
    if (pv && sc && pv.sourceSc === sc && it && it.W && showLabels) {
      for (const [name, p] of pv.positions) { const conf = pv.jointConf[name] ?? 0;
        if (onlyLow && conf >= K.LOW_THR) { const dd = labelDivs.get('gh' + name); if (dd) dd.style.display = 'none'; continue; }
        const d = getLabelDiv('gh' + name);
        const q = VIEW.project(M.add(p, off));
        if (!q.vis) { d.style.display = 'none'; continue; }
        d.style.display = ''; d.style.left = q.x + 'px'; d.style.top = q.y + 'px';
        d.style.color = conf < K.LOW_THR ? '#ffb454' : '#7ee0ff';
        d.textContent = (conf < K.LOW_THR ? '⚠ ' : '') + name + ' ' + conf + '%'; }
    } else if (!pv) { for (const [k, d] of labelDivs) if (k.startsWith('gh')) d.style.display = 'none'; }
    if (!sc || !sc._skelaiLow || !sc._skelaiLow.length) for (const [k, d] of labelDivs) if (k.startsWith('low')) d.style.display = 'none';
  });

  /* ================= cập nhật khi đổi rig ================= */
  S.onTarget.push(() => { try { K.cancel(); refreshRig(); $('skPlan').innerHTML = ''; renderTree(null); } catch (e) { A.log('Skeleton AI lỗi: ' + e.message); } });
  refreshRig();
})();
