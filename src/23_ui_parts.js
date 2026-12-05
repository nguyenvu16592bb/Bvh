"use strict";
/* 23_ui_parts.js — giao diện “Bộ phận cơ thể” + lớp viewport (màu, hộp bao, nhãn, cô lập, ống kính) */
(() => { const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id); if (!$('ptChips')) return;
  const TS = () => S.target, TI = () => S.targetItem, P = PARTS; const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(',')})`; const out = h => { $('ptOut').innerHTML = h; };
  const pickSel = new Set(['arm']);
  const NO_BONES = 'Nhân vật chưa có xương — mục Bộ phận cần file đã rig. Mở file GLB/FBX đã rig ở tab “Rig đích”, hoặc dùng Auto-Rig để tạo xương rồi quay lại.';
  const needBones = () => { const sc = TS(); if (!sc) { out('Chưa có nhân vật đích.'); return false; } if (!sc.joints.length) { out(NO_BONES); return false; } return true; };
  function chips() { const sc = TS(); if (!sc) return;
    if (!sc.joints.length) { $('ptChips').innerHTML = ''; $('ptAssign').innerHTML = ''; $('ptPick').innerHTML = ''; $('ptClipB').innerHTML = ''; out(NO_BONES); renderSub(); return; }
    if (sc._partMode === 'sub') P.applySub(sc); else P.apply(sc); const st = new Map(); for (const j of sc.joints) { const p = sc._parts.get(j); st.set(p, (st.get(p) || 0) + 1); } const hid = sc._partHidden || new Set();
    $('ptChips').innerHTML = P.LIST.filter(p => st.get(p)).map(p => `<span class="ptchip"><i style="background:${css(P.COL[p])}"></i><label><input type="checkbox" data-vis="${p}" ${hid.has(p) ? '' : 'checked'}>${P.NAME[p]} <small>${st.get(p)}</small></label><button data-iso="${p}" title="Chỉ hiện bộ phận này">◎</button><button data-foc="${p}" title="Đưa camera tới">⌖</button><button data-sel="${p}" title="Chọn xương gốc">▸</button></span>`).join('');
    $('ptAssign').innerHTML = P.LIST.map(p => `<option value="${p}">${P.NAME[p]}</option>`).join('');
    $('ptPick').innerHTML = [...P.REGIONS, 'arm_L', 'arm_R', 'leg_L', 'leg_R'].map(p => `<label><input type="checkbox" data-pick="${p}" ${pickSel.has(p) ? 'checked' : ''}>${P.NAME[p]}</label>`).join(' ');
    $('ptClipB').innerHTML = (S.clips || []).map((c, i) => `<option value="${i}">${A.esc(c.name)}</option>`).join(''); renderSub(); }
  $('ptChips').addEventListener('change', e => { const p = e.target.dataset.vis; if (!p) return; const h = new Set(TS()._partHidden || []); e.target.checked ? h.delete(p) : h.add(p); P.setHidden(TS(), h); });
  $('ptChips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const sc = TS();
    if (b.dataset.iso) { P.isolate(sc, b.dataset.iso); chips(); }
    if (b.dataset.foc && TI() && TI().W) { const bx = P.boxes(sc, TI().W)[b.dataset.foc]; if (bx) VIEW.focus(M.add(bx.c, TI().offset), Math.max(M.dist(bx.min, bx.max) * 0.6, 0.15)); }
    if (b.dataset.sel) { const js = P.bonesOf(sc, b.dataset.sel); const root = js.find(j => !js.includes(sc.nodes[j].parent)); if (root != null && A.select) A.select(root); } });
  $('ptPick').addEventListener('change', e => { const p = e.target.dataset.pick; if (!p) return; e.target.checked ? pickSel.add(p) : pickSel.delete(p); });
  $('ptColor').onchange = () => { VIEW.opts.partColor = $('ptColor').checked; };
  $('ptAll').onclick = () => { const sc = TS(); if (sc) { sc._subFocus = null; sc._subHidden = new Set(); } P.setHidden(sc, []); chips(); };
  const pct = v => (v * 100).toFixed(1) + '%';
  $('ptStats').onclick = () => { if (!needBones()) return; const sc = TS(); const st = P.stats(sc); out(`<table class="pttab"><tr><th>Bộ phận</th><th>Xương</th><th>Đỉnh</th><th>Diện tích</th><th>Cao/H</th><th>Chuỗi/H</th><th>Đỉnh pha trộn</th></tr>` +
    P.LIST.filter(p => st[p].bones).map(p => { const r = st[p]; return `<tr><td><span style="color:${css(P.COL[p])}">■</span> ${P.NAME[p]}</td><td>${r.bones}</td><td>${r.verts} (${pct(r.vertShare)})</td><td>${pct(r.areaShare)}</td><td>${r.height.toFixed(2)}</td><td>${r.chain.toFixed(2)}</td><td>${r.mixed}</td></tr>`; }).join('') + '</table>'); };
  $('ptLeak').onclick = () => { if (!needBones()) return; const r = P.leaks(TS()); const by = {}; for (const x of r.list) { const k = P.NAME[x.own] + ' ← ' + x.who.map(w => P.NAME[w]).join('+'); by[k] = (by[k] || 0) + 1; }
    out(r.count ? `<span class="bad">Rò weight: ${r.count} đỉnh</span><br>` + Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${A.esc(k)}: ${v}`).join('<br>') : '<span class="ok">Không có rò weight giữa tay ↔ chân, trái ↔ phải, đầu ↔ chân.</span>'); };
  $('ptFixLeak').onclick = () => { if (!needBones()) return; const n = P.fixLeaks(TS()); if (TI()) VIEW.refresh(TI(), true); out(`Đã gỡ weight rò ở ${n} đỉnh (chia lại cho xương cùng bộ phận).`); A.log(`Bộ phận: sửa rò weight ${n} đỉnh`); };
  $('ptDoAssign').onclick = () => { if (!needBones()) return; const j = A.U && A.U.sel; if (j == null) return out('Chọn một xương trước.'); P.assign(TS(), j, $('ptAssign').value, $('ptKids').checked); chips(); out(`Đã gán ${A.esc(TS().nodes[j].name)} → ${P.NAME[$('ptAssign').value]}.`); };
  $('ptReset').onclick = () => { if (!needBones()) return; TS().partOverride = {}; P.apply(TS()); chips(); out('Đã tự phân lại bộ phận.'); };
  $('ptExport').onclick = () => { if (!needBones()) return; const b = new Blob([JSON.stringify(P.exportDef(TS()), null, 1)], { type: 'application/json' }); A.dl(b, (TS().name || 'rig') + '_bo_phan.json'); };
  $('ptImport').onchange = async e => { const f = e.target.files[0]; if (!f) return; const n = P.importDef(TS(), JSON.parse(await f.text())); chips(); out(`Đã nhập định nghĩa: ${n} xương.`); };
  // animation
  const need = () => { if (!S.anim) { out('Chưa có clip đang phát.'); return false; } if (!pickSel.size) { out('Chọn ít nhất một vùng.'); return false; } return true; };
  const done = (msg) => { S.sol = null; for (const f of S.onAnim || []) try { f(S.anim); } catch (e) {} out(msg); A.log('Bộ phận: ' + msg.replace(/<[^>]+>/g, '')); };
  const picked = () => [...pickSel]; const pn = () => picked().map(p => P.NAME[p]).join(', ');
  $('ptMix').onclick = () => { if (!need()) return; const B = S.clips[+$('ptClipB').value]; if (!B) return; const nw = P.mix(TS(), S.anim, B, picked()); S.clips.push(nw); A.renderClips && A.renderClips(); chips(); A.playClip && A.playClip(nw.name); out(`Đã tạo clip mới “${A.esc(nw.name)}” (${nw.n} frame).`); };
  $('ptFreeze').onclick = () => { if (!need()) return; const n = P.freeze(TS(), S.anim, picked(), { k0: 0 }); done(`Đóng băng ${pn()} theo frame đầu (${n} xương).`); };
  $('ptRest').onclick = () => { if (!need()) return; const n = P.freeze(TS(), S.anim, picked(), { rest: true }); done(`${pn()} về tư thế nghỉ (${n} xương).`); };
  $('ptAmplify').onclick = () => { if (!need()) return; const f = +$('ptAmp').value; const n = P.amplify(TS(), S.anim, picked(), f); done(`Biên độ ${pn()} ×${f} (${n} xương).`); };
  $('ptSmooth').onclick = () => { if (!need()) return; const n = P.smooth(TS(), S.anim, picked(), +$('ptSig').value); done(`Làm mượt ${pn()} (${n} xương).`); };
  $('ptMirArm').onclick = () => { if (!S.anim) return; const n = P.mirrorSide(TS(), S.anim, 'arm', 'L', { phase: 0.5 }); done(`Tay phải = tay trái soi gương, lệch nửa nhịp (${n} xương).`); };
  $('ptMirLeg').onclick = () => { if (!S.anim) return; const n = P.mirrorSide(TS(), S.anim, 'leg', 'L', { phase: 0.5 }); done(`Chân phải = chân trái soi gương, lệch nửa nhịp (${n} xương).`); };
  $('ptAct').onclick = () => { if (!S.anim) return; const r = P.activity(TS(), S.anim); const mx = Math.max(...Object.values(r).map(x => x.speed), 1e-9);
    out(`<b>${A.esc(S.anim.name)}</b> — tốc độ xoay trung bình (°/s), rung (°/s²):<br>` + P.LIST.filter(p => r[p].n).map(p => `<span style="color:${css(P.COL[p])}">■</span> ${P.NAME[p]}: <b>${r[p].speed.toFixed(0)}</b> · rung ${r[p].jerk.toFixed(0)} <span style="display:inline-block;height:6px;width:${Math.round(r[p].speed / mx * 80)}px;background:${css(P.COL[p])}"></span> <i>${A.esc((r[p].peakJoint || '').replace('mixamorig:', ''))}</i>`).join('<br>')); };
  // ---------- phân vùng con · v8 Đội R (DOM tạo động — không sửa 00_shell.html) ----------
  const subBox = document.createElement('div'); subBox.id = 'ptSubBox';
  subBox.innerHTML = `<div class="note"><b>Phân vùng con · 5 loại</b> — Đầu (mặt/tóc/râu/mũ) · Cổ (gáy/trước cổ) · Tay · Chân · Thân (ngực/bụng/lưng/hông). Tóc/râu chỉ theo tên xương/mesh (mesh liền khối không tách được tóc khỏi sọ); gáy/lưng dùng chung xương với trước cổ/ngực+bụng nên ẩn/cô lập chúng chỉ tô khung, không ẩn đỉnh.</div>
  <div id="ptSubSum"></div><div id="ptSubChips" class="ptchips"></div>
  <div class="row"><label><input type="checkbox" id="ptSubColor"> Màu theo vùng con</label><label><input type="checkbox" id="ptSubPaintOnly"> Chỉ vẽ weight trong vùng con đã chọn <small>(cọ live chưa nối — cần hook ở 13_ui_rig.js, xem INTEGRATION-R)</small></label></div>
  <div class="row"><label>Vùng con</label><select id="ptSubSel"></select><button id="ptSubStats">Thống kê vùng con</button><button id="ptSubLeak">Kiểm rò vùng con</button><button id="ptSubFixLeak">Gỡ rò trong vùng</button></div>
  <div class="row"><button id="ptSubWeight">Xem weight vùng</button><button id="ptSubMirW">Gương weight L→R</button><button id="ptSubMirWR">Gương weight R→L</button><button id="ptSubMirRest">Gương vị trí nghỉ L→R</button></div>
  <div class="row"><button id="ptSubMix">Ghép clip theo vùng con (lấy từ B)</button><button id="ptSubFreeze">Đóng băng vùng con</button><button id="ptSubMirA">Gương anim sang bên kia</button></div>
  <div class="row"><button id="ptSubBvh">Xuất BVH vùng con</button><button id="ptSubGlb">Xuất GLB vùng con</button></div>
  <div class="note" id="ptSubOut">Chọn 1 vùng con rồi bấm thao tác. Xuất BVH/GLB chỉ gồm khớp + đỉnh + tam giác của vùng đó (tam giác dính 2 vùng bị bỏ, số lượng báo trong tên file log).</div>`;
  $('ptOut').after(subBox);
  const subOut = h => { $('ptSubOut').innerHTML = h; };
  function renderSub() { const sc = TS(); if (!sc || !$('ptSubSum')) return;
    if (!sc.joints.length) { $('ptSubSum').innerHTML = '<span class="bad">' + NO_BONES + '</span>'; $('ptSubChips').innerHTML = ''; $('ptSubSel').innerHTML = ''; return; }
    try {
    const sum = P.typeSummary(sc); const st = P.subStats(sc);
    $('ptSubSum').innerHTML = `<table class="pttab"><tr><th>Loại</th><th>Đỉnh</th><th>Xương</th><th>Đỉnh rò</th><th>Trạng thái</th></tr>` +
      P.TYPES.map(t => { const r = sum[t]; return `<tr><td>${P.TYPE_NAME[t]}</td><td>${r.verts}</td><td>${r.bones}</td><td>${r.leaks}</td><td>${r.status === 'OK' ? '<span class="ok">OK</span>' : '<span class="bad">WARN</span>'}</td></tr>`; }).join('') +
      `<tr><td>Phụ kiện (ngoài 5 loại)</td><td>${sum.extra.verts}</td><td>${sum.extra.bones}</td><td>—</td><td>—</td></tr></table>`;
    const hid = sc._subHidden || new Set(); const sel = $('ptSubSel').value;
    $('ptSubChips').innerHTML = P.TYPES.map(t => `<div style="width:100%"><b>${P.TYPE_NAME[t]}</b> ` + P.SUB.filter(s => P.SUB_TYPE[s] === t).map(s =>
      `<span class="ptchip"><i style="background:${css(P.SUB_COL[s])}"></i><label><input type="checkbox" data-subvis="${s}" ${hid.has(s) ? '' : 'checked'}>${P.SUB_NAME[s]} <small>${st[s].verts}</small></label><button data-subiso="${s}" title="Chỉ hiện vùng con này">◎</button><button data-subfoc="${s}" title="Đưa camera tới">⌖</button></span>`).join('') + '</div>').join('');
    $('ptSubSel').innerHTML = P.SUB.map(s => `<option value="${s}">${P.SUB_NAME[s]} (${st[s].verts} đỉnh${st[s].bones ? ', ' + st[s].bones + ' xương' : ''})</option>`).join('');
    if (sel && P.SUB.includes(sel)) $('ptSubSel').value = sel;
  } catch (e) { A.log('Vùng con lỗi: ' + e.message); } }
  $('ptSubChips').addEventListener('change', e => { const s = e.target.dataset.subvis; if (!s) return; const sc = TS(); const h = new Set(sc._subHidden || []); e.target.checked ? h.delete(s) : h.add(s); P.setSubHidden(sc, h); $('ptSubColor').checked = true; VIEW.opts.partColor = true; });
  $('ptSubChips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const sc = TS();
    if (b.dataset.subiso) { P.isolateSub(sc, b.dataset.subiso); sc._subFocus = b.dataset.subiso; sc._subFocusBox = (P.subBoxes(sc)[b.dataset.subiso]) || null; $('ptSubColor').checked = true; VIEW.opts.partColor = true; renderSub(); }
    if (b.dataset.subfoc && TI() && TI().W) { const bx = (P.subBoxes(sc)[b.dataset.subfoc]) || null; sc._subFocus = b.dataset.subfoc; sc._subFocusBox = bx; if (bx) VIEW.focus(M.add(bx.c, TI().offset), Math.max(M.dist(bx.min, bx.max) * 0.6, 0.15)); } });
  $('ptSubColor').onchange = () => { const sc = TS(); if (!sc) return; if ($('ptSubColor').checked) { P.applySub(sc); VIEW.opts.partColor = true; } else { P.apply(sc); VIEW.opts.partColor = $('ptColor').checked; } };
  $('ptSubPaintOnly').onchange = () => { const sc = TS(); if (!sc) return; sc._paintSubFilter = $('ptSubPaintOnly').checked ? $('ptSubSel').value : null; subOut($('ptSubPaintOnly').checked ? 'Đã ghi nhớ “chỉ vẽ trong vùng ' + P.SUB_NAME[$('ptSubSel').value] + '” — nhưng cọ live (13_ui_rig.js) chưa đọc cờ này, cần điều phối viên nối 1 dòng hook gọi PARTS.filterPaintVerts. Xem weight/sửa weight vùng vẫn dùng được nút “Xem weight vùng” / “Gỡ rò trong vùng”.' : 'Đã tắt lọc cọ theo vùng con.'); };
  $('ptSubSel').onchange = () => { const sc = TS(); if (sc && sc._paintSubFilter) sc._paintSubFilter = $('ptSubSel').value; };
  const subSel = () => $('ptSubSel').value;
  const needBonesSub = () => { const sc = TS(); if (!sc) { subOut('Chưa có nhân vật đích.'); return false; } if (!sc.joints.length) { subOut(NO_BONES); return false; } return true; };
  const subNeed = () => { if (!subSel()) { subOut('Chọn 1 vùng con trước.'); return false; } return true; };
  $('ptSubStats').onclick = () => { if (!needBonesSub()) return; if (!subNeed()) return; const st = P.subStats(TS());
    subOut(`<table class="pttab"><tr><th>Vùng con</th><th>Xương</th><th>Đỉnh</th><th>Đỉnh pha trộn</th></tr>` + P.SUB.map(s => { const r = st[s]; return `<tr><td><span style="color:${css(P.SUB_COL[s])}">■</span> ${P.SUB_NAME[s]}</td><td>${r.bones}</td><td>${r.verts}</td><td>${r.mixed}</td></tr>`; }).join('') + `<tr><td>Phụ kiện (ngoài 5 loại)</td><td>${st.extra.bones}</td><td>${st.extra.verts}</td><td>${st.extra.mixed}</td></tr></table>`); };
  $('ptSubLeak').onclick = () => { if (!needBonesSub()) return; if (!subNeed()) return; const sc = TS(), s = subSel(); const r = P.leaksSub(sc); const mine = r.list.filter(x => x.own === s);
    const by = {}; for (const x of mine) for (const w of x.who) { const k = P.SUB_NAME[x.own] + ' ← ' + P.SUB_NAME[w]; by[k] = (by[k] || 0) + 1; }
    subOut(mine.length ? `<span class="bad">Rò weight trong ${P.SUB_NAME[s]}: ${mine.length} đỉnh</span><br>` + Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${A.esc(k)}: ${v}`).join('<br>') + `<br>Tổng toàn rig: ${r.count} đỉnh rò.` : `Không có rò weight trong ${P.SUB_NAME[s]}. Tổng toàn rig: ${r.count} đỉnh rò.`); renderSub(); };
  $('ptSubFixLeak').onclick = () => { if (!needBonesSub()) return; if (!subNeed()) return; const n = P.fixLeaksSub(TS(), subSel()); if (TI()) VIEW.refresh(TI(), true); subOut(`Đã gỡ weight rò ở ${n} đỉnh trong ${P.SUB_NAME[subSel()]} (chia lại cho xương cùng vùng).`); A.log(`Vùng con: sửa rò weight ${n} đỉnh (${subSel()})`); renderSub(); };
  $('ptSubWeight').onclick = () => { if (!needBonesSub()) return; if (!subNeed()) return; const sc = TS(), s = subSel(); const r = P.subWeightStats(sc, s);
    subOut(r.verts ? `<b>${P.SUB_NAME[s]}</b> — ${r.verts} đỉnh, xương ảnh hưởng (tổng weight / trung bình / số đỉnh, ✗ = xương ngoài vùng):<br>` + r.bones.slice(0, 10).map(b => `${b.own ? '' : '✗ '}${A.esc(b.name.replace('mixamorig:', ''))}: Σ${b.sum.toFixed(1)} · TB ${b.avg.toFixed(2)} · ${b.n} đỉnh`).join('<br>') : `${P.SUB_NAME[s]} không có đỉnh nào.`); };
  $('ptSubMirW').onclick = () => { if (!needBonesSub()) return; if (!subNeed()) return; const s = subSel(); const r = P.mirrorSubWeights(TS(), s, 'L2R'); if (r.error) return subOut(r.error); if (TI()) VIEW.refresh(TI(), true); subOut(`Gương weight ${P.SUB_NAME[s]} (trái → phải): chép ${r.copied}/${r.src} đỉnh (trượt ${r.missed}, đích ${r.dst} đỉnh).`); renderSub(); };
  $('ptSubMirWR').onclick = () => { if (!needBonesSub()) return; if (!subNeed()) return; const s = subSel(); const r = P.mirrorSubWeights(TS(), s, 'R2L'); if (r.error) return subOut(r.error); if (TI()) VIEW.refresh(TI(), true); subOut(`Gương weight ${P.SUB_NAME[s]} (phải → trái): chép ${r.copied}/${r.src} đỉnh (trượt ${r.missed}, đích ${r.dst} đỉnh).`); renderSub(); };
  $('ptSubMirRest').onclick = () => { if (!needBonesSub()) return; if (!subNeed()) return; const s = subSel(); const r = P.mirrorSubRest(TS(), s, 'L2R'); if (r.error) return subOut(r.error); if (TI()) VIEW.refresh(TI(), true); subOut(`Gương vị trí nghỉ ${P.SUB_NAME[s]} (trái → phải): đã dời ${r.moved} khớp — chỉ tịnh tiến, giữ xoay cục bộ.`); };
  $('ptSubMix').onclick = () => { if (!subNeed()) return; if (!S.anim) return subOut('Chưa có clip đang phát.'); const B = S.clips[+$('ptClipB').value]; if (!B) return; const nw = P.mix(TS(), S.anim, B, [subSel()]); S.clips.push(nw); A.renderClips && A.renderClips(); A.playClip && A.playClip(nw.name); subOut(`Đã tạo clip mới “${A.esc(nw.name)}” (${nw.n} frame) — chỉ ${P.SUB_NAME[subSel()]} lấy từ clip B.`); };
  $('ptSubFreeze').onclick = () => { if (!subNeed()) return; if (!S.anim) return subOut('Chưa có clip đang phát.'); const n = P.freeze(TS(), S.anim, [subSel()], { k0: 0 }); done(`Đóng băng ${P.SUB_NAME[subSel()]} theo frame đầu (${n} xương).`); };
  $('ptSubMirA').onclick = () => { if (!subNeed()) return; if (!S.anim) return subOut('Chưa có clip đang phát.'); const s = subSel(); const from = /_R$/.test(s) ? 'R' : 'L'; const n = P.mirrorPart(TS(), S.anim, s, from, { phase: 0 }); done(n ? `Anim ${P.SUB_NAME[s]} = bên ${from === 'L' ? 'trái' : 'phải'} soi gương (${n} xương).` : `${P.SUB_NAME[s]} không có bên đối xứng để gương.`); };
  $('ptSubBvh').onclick = () => { if (!needBonesSub()) return; if (!subNeed()) return; const r = P.exportBVHSub(TS(), S.anim, subSel()); if (r.error) return subOut(r.error); A.dl(r.text, (TS().name || 'rig') + '_' + subSel() + '.bvh', 'text/plain'); subOut(`Đã xuất BVH vùng ${P.SUB_NAME[subSel()]}: ${r.joints} khớp (${A.esc(r.bones.join(', '))}).`); A.log(`Vùng con: xuất BVH ${subSel()} (${r.joints} khớp)`); };
  $('ptSubGlb').onclick = () => { if (!needBonesSub()) return; if (!subNeed()) return; const r = P.exportGLBSub(TS(), subSel()); if (r.error) return subOut(r.error); A.dl(r.bytes, r.name + '.glb', 'model/gltf-binary'); subOut(`Đã xuất GLB vùng ${P.SUB_NAME[subSel()]}: ${r.joints} khớp, ${r.verts} đỉnh, ${r.tris} tam giác (bỏ ${r.trisDropped} tam giác dính 2 vùng).`); A.log(`Vùng con: xuất GLB ${subSel()} (${r.verts} đỉnh)`); };
  S.onTarget.push(() => { try { renderSub(); } catch (e) { A.log('Vùng con lỗi: ' + e.message); } });
  // viewport: hộp bao + nhãn
  const vp = document.querySelector('.vp'); const labs = {}; for (const p of P.LIST) { const d = document.createElement('div'); d.className = 'ptlab'; d.style.color = css(P.COL[p]); d.textContent = P.NAME[p]; d.style.display = 'none'; vp.appendChild(d); labs[p] = d; }
  S.hooks.push(() => { const sc = TS(), it = TI();
    if (sc && it && it.W && it.sc === sc && sc._subFocusBox) { const b = sc._subFocusBox, H0 = it.hgt || 1; for (const l of P.boxLines({ min: M.add(b.min, it.offset), max: M.add(b.max, it.offset) }, [...(P.SUB_COL[sc._subFocus] || [1, 1, 1]), 0.95], 0.02 * H0)) VIEW.overlay.lines.push(l); }
    const showL = $('ptLabel').checked, showB = $('ptBox').checked; if (!sc || !it || !it.W || it.sc !== sc || (!showL && !showB)) { for (const p in labs) labs[p].style.display = 'none'; return; }
    if (!sc._parts) P.apply(sc); const bx = P.boxes(sc, it.W), hid = sc._partHidden || new Set(), H = it.hgt || 1;
    for (const p of P.LIST) { const b = bx[p]; const on = b && !hid.has(p); if (showB && on) for (const l of P.boxLines({ min: M.add(b.min, it.offset), max: M.add(b.max, it.offset) }, [...P.COL[p], 0.9], 0.03 * H)) VIEW.overlay.lines.push(l);
      const d = labs[p]; if (showL && on) { const q = VIEW.project(M.add(M.add(b.c, it.offset), [0, 0.02 * H, 0])); d.style.display = q.vis ? '' : 'none'; d.style.left = q.x + 'px'; d.style.top = q.y + 'px'; } else d.style.display = 'none'; } });
  S.onTarget.push(() => { try { chips(); } catch (e) { A.log('Bộ phận lỗi: ' + e.message); } }); S.onAnim.push(() => { try { $('ptClipB').innerHTML = (S.clips || []).map((c, i) => `<option value="${i}">${A.esc(c.name)}</option>`).join(''); } catch (e) {} });
  if (TS()) chips();
  /* Đội W (v8): chụp bộ phận đang chọn — chèn sau hàng #ptAct. Ảnh chụp là
     viewport hiện tại (đúng vùng chọn trong #ptPick + trạng thái ẩn/hiện chip);
     muốn ảnh sạch 1 bộ phận thì bấm ◎ (cô lập) ở chip trước rồi chụp.
     Nhãn ghi rõ tên vùng (pn()) + frame; ảnh vào CAP.shots qua A.renderShot
     (hiện trong #capGal, tab 5) + tải PNG, không đè ảnh cũ. */
  const ptCapRow = document.createElement('div'); ptCapRow.className = 'row';
  ptCapRow.innerHTML = `<button class="btn sec" id="ptCap">📷 Chụp bộ phận đang chọn</button><button class="btn sec" id="ptCapMulti">📷📷 Chụp 4 góc bộ phận</button><label style="font-size:12px"><input type="checkbox" id="ptCapOv"> Kèm xương overlay</label>`;
  $('ptAct').closest('.row').after(ptCapRow);
  const ptCapOv = () => $('ptCapOv') && $('ptCapOv').checked;
  const ptFrame = () => S.anim ? A.frameK() : 0;
  const ptShot = s => { if (A.renderShot) A.renderShot(s); else if (A.addShot) A.addShot(s.label, s.url); };
  $('ptCap').onclick = () => { if (!TI()) return out('Chưa có rig để chụp.');
    try { const s = CAP.captureAtError(TI(), S.anim, null, null, { currentFrame: ptFrame(), overlays: ptCapOv() });
      s.label += ' · bộ phận ' + pn(); ptShot(s); CAP.dl(s.url, s.label.replace(/[^\w.-]+/g, '_') + '.png');
      out('Đã chụp bộ phận ' + A.esc(pn()) + ' ở frame ' + s.k + ' (lưu vào mục Chụp frame, tab 5).'); }
    catch (e) { out('Chụp bộ phận lỗi: ' + A.esc(e.message)); } };
  $('ptCapMulti').onclick = () => { if (!TI()) return out('Chưa có rig để chụp.');
    try { CAP.captureMultiAngle(TI(), S.anim, ptFrame(), { overlays: ptCapOv() }).forEach(s => { s.label += ' · bộ phận ' + pn(); ptShot(s); });
      out('Đã chụp 4 góc bộ phận ' + A.esc(pn()) + ' ở frame ' + ptFrame() + '.'); }
    catch (e) { out('Chụp 4 góc lỗi: ' + A.esc(e.message)); } };
})();
