/* 23_ui_parts.js — giao diện “Bộ phận cơ thể” + lớp viewport (màu, hộp bao, nhãn, cô lập, ống kính) */
(() => { const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id); if (!$('ptChips')) return;
  const TS = () => S.target, TI = () => S.targetItem, P = PARTS; const css = c => `rgb(${c.map(v => Math.round(v * 255)).join(',')})`; const out = h => { $('ptOut').innerHTML = h; };
  const pickSel = new Set(['arm']);
  function chips() { const sc = TS(); if (!sc) return; P.apply(sc); const st = new Map(); for (const j of sc.joints) { const p = sc._parts.get(j); st.set(p, (st.get(p) || 0) + 1); } const hid = sc._partHidden || new Set();
    $('ptChips').innerHTML = P.LIST.filter(p => st.get(p)).map(p => `<span class="ptchip"><i style="background:${css(P.COL[p])}"></i><label><input type="checkbox" data-vis="${p}" ${hid.has(p) ? '' : 'checked'}>${P.NAME[p]} <small>${st.get(p)}</small></label><button data-iso="${p}" title="Chỉ hiện bộ phận này">◎</button><button data-foc="${p}" title="Đưa camera tới">⌖</button><button data-sel="${p}" title="Chọn xương gốc">▸</button></span>`).join('');
    $('ptAssign').innerHTML = P.LIST.map(p => `<option value="${p}">${P.NAME[p]}</option>`).join('');
    $('ptPick').innerHTML = [...P.REGIONS, 'arm_L', 'arm_R', 'leg_L', 'leg_R'].map(p => `<label><input type="checkbox" data-pick="${p}" ${pickSel.has(p) ? 'checked' : ''}>${P.NAME[p]}</label>`).join(' ');
    $('ptClipB').innerHTML = (S.clips || []).map((c, i) => `<option value="${i}">${A.esc(c.name)}</option>`).join(''); }
  $('ptChips').addEventListener('change', e => { const p = e.target.dataset.vis; if (!p) return; const h = new Set(TS()._partHidden || []); e.target.checked ? h.delete(p) : h.add(p); P.setHidden(TS(), h); });
  $('ptChips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const sc = TS();
    if (b.dataset.iso) { P.isolate(sc, b.dataset.iso); chips(); }
    if (b.dataset.foc && TI() && TI().W) { const bx = P.boxes(sc, TI().W)[b.dataset.foc]; if (bx) VIEW.focus(M.add(bx.c, TI().offset), Math.max(M.dist(bx.min, bx.max) * 0.6, 0.15)); }
    if (b.dataset.sel) { const js = P.bonesOf(sc, b.dataset.sel); const root = js.find(j => !js.includes(sc.nodes[j].parent)); if (root != null && A.select) A.select(root); } });
  $('ptPick').addEventListener('change', e => { const p = e.target.dataset.pick; if (!p) return; e.target.checked ? pickSel.add(p) : pickSel.delete(p); });
  $('ptColor').onchange = () => { VIEW.opts.partColor = $('ptColor').checked; };
  $('ptAll').onclick = () => { P.setHidden(TS(), []); chips(); };
  const pct = v => (v * 100).toFixed(1) + '%';
  $('ptStats').onclick = () => { const sc = TS(); const st = P.stats(sc); out(`<table class="pttab"><tr><th>Bộ phận</th><th>Xương</th><th>Đỉnh</th><th>Diện tích</th><th>Cao/H</th><th>Chuỗi/H</th><th>Đỉnh pha trộn</th></tr>` +
    P.LIST.filter(p => st[p].bones).map(p => { const r = st[p]; return `<tr><td><span style="color:${css(P.COL[p])}">■</span> ${P.NAME[p]}</td><td>${r.bones}</td><td>${r.verts} (${pct(r.vertShare)})</td><td>${pct(r.areaShare)}</td><td>${r.height.toFixed(2)}</td><td>${r.chain.toFixed(2)}</td><td>${r.mixed}</td></tr>`; }).join('') + '</table>'); };
  $('ptLeak').onclick = () => { const r = P.leaks(TS()); const by = {}; for (const x of r.list) { const k = P.NAME[x.own] + ' ← ' + x.who.map(w => P.NAME[w]).join('+'); by[k] = (by[k] || 0) + 1; }
    out(r.count ? `<span class="bad">Rò weight: ${r.count} đỉnh</span><br>` + Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${A.esc(k)}: ${v}`).join('<br>') : '<span class="ok">Không có rò weight giữa tay ↔ chân, trái ↔ phải, đầu ↔ chân.</span>'); };
  $('ptFixLeak').onclick = () => { const n = P.fixLeaks(TS()); if (TI()) VIEW.refresh(TI(), true); out(`Đã gỡ weight rò ở ${n} đỉnh (chia lại cho xương cùng bộ phận).`); A.log(`Bộ phận: sửa rò weight ${n} đỉnh`); };
  $('ptDoAssign').onclick = () => { const j = A.U && A.U.sel; if (j == null) return out('Chọn một xương trước.'); P.assign(TS(), j, $('ptAssign').value, $('ptKids').checked); chips(); out(`Đã gán ${A.esc(TS().nodes[j].name)} → ${P.NAME[$('ptAssign').value]}.`); };
  $('ptReset').onclick = () => { TS().partOverride = {}; P.apply(TS()); chips(); out('Đã tự phân lại bộ phận.'); };
  $('ptExport').onclick = () => { const b = new Blob([JSON.stringify(P.exportDef(TS()), null, 1)], { type: 'application/json' }); A.dl(b, (TS().name || 'rig') + '_bo_phan.json'); };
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
  // viewport: hộp bao + nhãn
  const vp = document.querySelector('.vp'); const labs = {}; for (const p of P.LIST) { const d = document.createElement('div'); d.className = 'ptlab'; d.style.color = css(P.COL[p]); d.textContent = P.NAME[p]; d.style.display = 'none'; vp.appendChild(d); labs[p] = d; }
  S.hooks.push(() => { const sc = TS(), it = TI(); const showL = $('ptLabel').checked, showB = $('ptBox').checked; if (!sc || !it || !it.W || it.sc !== sc || (!showL && !showB)) { for (const p in labs) labs[p].style.display = 'none'; return; }
    if (!sc._parts) P.apply(sc); const bx = P.boxes(sc, it.W), hid = sc._partHidden || new Set(), H = it.hgt || 1;
    for (const p of P.LIST) { const b = bx[p]; const on = b && !hid.has(p); if (showB && on) for (const l of P.boxLines({ min: M.add(b.min, it.offset), max: M.add(b.max, it.offset) }, [...P.COL[p], 0.9], 0.03 * H)) VIEW.overlay.lines.push(l);
      const d = labs[p]; if (showL && on) { const q = VIEW.project(M.add(M.add(b.c, it.offset), [0, 0.02 * H, 0])); d.style.display = q.vis ? '' : 'none'; d.style.left = q.x + 'px'; d.style.top = q.y + 'px'; } else d.style.display = 'none'; } });
  S.onTarget.push(() => { try { chips(); } catch (e) { A.log('Bộ phận lỗi: ' + e.message); } }); S.onAnim.push(() => { try { $('ptClipB').innerHTML = (S.clips || []).map((c, i) => `<option value="${i}">${A.esc(c.name)}</option>`).join(''); } catch (e) {} });
  if (TS()) chips();
})();
