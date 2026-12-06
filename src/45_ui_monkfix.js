"use strict";
/* 45_ui_monkfix.js — giao diện “Sửa lỗi hòa thượng” (MONKFIX, Đội K)
   Không sửa shell: tự tạo 1 mục <details> rồi gắn vào tab “Da & weight” (#p-skin) sẵn có.
   Nút: đo trước/sau · áp bản sửa · hoàn tác sửa · tự áp khi nạp hòa thượng (bật/tắt) ·
   đẩy tay khỏi thân ở frame hiện tại (pha mềm, qua A.quickEdit) · chụp trước/sau ·
   tự kiểm MONKFIX.selfCheck(). */
(() => { const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  const skin = $('p-skin'); if (!skin || typeof MONKFIX === 'undefined') return;
  const TS = () => S.target;
  const sec = document.createElement('details'); sec.className = 'sec'; sec.open = true;
  sec.innerHTML = `<summary>Sửa lỗi hòa thượng (MONKFIX)</summary><div>
    <div class="note">Chỉ áp cho rig hòa thượng mẫu (33 khớp mixamorig + áo dài + clip ToanPhongCuoc_FBX).
    Sửa trong bộ nhớ sau pipeline ARMS.fixAll: đẩy tay khỏi thân, gỡ xoắn cổ tay, làm mượt tay,
    gỡ rò weight + đối xứng hoá weight váy áo, sửa weight râu (râu theo đầu, không bị cổ kéo).
    Bản gốc giữ nguyên để hoàn tác / so sánh.</div>
    <div class="row"><label><input type="checkbox" id="mfAuto"> Tự áp khi nạp hòa thượng</label></div>
    <div class="btns"><button class="btn sec" id="mfMeasure">Đo trước / sau (nhóm O/H/P)</button>
    <button class="btn ok" id="mfApply">Áp bản sửa hòa thượng</button>
    <button class="btn sec" id="mfUndo">↶ Hoàn tác sửa</button></div>
    <div class="btns"><button class="btn sec" id="mfBeard">Sửa weight râu (theo đầu)</button>
    <button class="btn sec" id="mfBeardUndo">↶ Hoàn tác râu</button>
    <button class="btn sec" id="mfBeardMeasure">Đo râu (weight + lệch xoay cổ/đầu)</button></div>
    <div class="btns"><button class="btn sec" id="mfPushFrame">Đẩy tay khỏi thân ở frame hiện tại (mềm)</button>
    <button class="btn sec" id="mfShots">Chụp trước / sau (frame xuyên nặng nhất)</button>
    <button class="btn sec" id="mfSelf">Tự kiểm MONKFIX</button></div>
    <div class="note" id="mfOut">Chưa đo. Mở hòa thượng chuẩn rồi bấm “Đo trước / sau”.</div>
  </div>`;
  skin.appendChild(sec);
  const out = h => { $('mfOut').innerHTML = h; };
  const fmt = m => m && m.ok ? `ToanPhongCuoc_FBX · pen tay L <b>${m.penL}%</b> / R <b>${m.penR}%</b> (ngưỡng 3%) · xoắn max <b>${m.twistMax}°</b> (ngưỡng WARN 25°) · rung max <b>${m.jitterMax} mm/s²</b> (${A.esc(m.jitterClip || '')}, ngưỡng WARN 7200 mm/s²)<br>` +
    `Nhóm O: ${m.scoreO.pass} đạt / ${m.scoreO.warn} cảnh báo / ${m.scoreO.fail} lỗi · điểm ${m.scoreO.score}<br>` +
    `Rò weight: <b>${m.leaks}</b> đỉnh · weight chân L/R: <b>${m.legShareL}% / ${m.legShareR}%</b> (lệch ${(m.asym * 100).toFixed(1)}%, ngưỡng WARN 3%)` : 'không phải hòa thượng mẫu' + (m ? ': ' + A.esc(m.reason || '') : '');
  const busy = b => { for (const id of ['mfMeasure', 'mfApply', 'mfUndo', 'mfShots', 'mfSelf', 'mfBeard', 'mfBeardUndo', 'mfBeardMeasure']) { const e = $(id); if (e) e.disabled = b; } };
  const fmtBeard = m => m && m.ok ? `Râu: <b>${m.n}</b> đỉnh (lõi ${m.core} · feather ${m.feather}) · weight Neck max <b>${m.maxNeck}</b> (lõi ${m.maxNeckCore}) · Head TB <b>${m.avgHeadW}</b><br>` +
    `Xoay cổ ±30°: lệch lõi max <b>${m.rot['neckYaw+30'].coreMaxMm} / ${m.rot['neckYaw-30'].coreMaxMm} mm</b> (TB ${m.rot['neckYaw+30'].coreMeanMm} mm) · Xoay đầu ±30°: lệch lõi max <b>${m.rot['headYaw+30'].coreMaxMm} / ${m.rot['headYaw-30'].coreMaxMm} mm</b> (ngưỡng 2 mm)` : 'không đo được râu' + (m ? ': ' + A.esc(m.reason || '') : '');
  const tick = () => new Promise(r => setTimeout(r, 30));
  $('mfMeasure').onclick = async () => { const sc = TS(); if (!sc) return out('Chưa có rig đích.');
    busy(true); out('Đang đo bằng đúng thước nhóm O/H/P…'); await tick();
    const rep = MONKFIX.measureBeforeAfter(sc);
    if (rep.applied && rep.before) out(`<b>TRƯỚC</b><br>${fmt(rep.before)}<hr><b>SAU (đã áp bản sửa)</b><br>${fmt(rep.after)}`);
    else out(fmt(MONKFIX.measure(sc))); busy(false); };
  $('mfApply').onclick = async () => { const sc = TS(); if (!sc) return out('Chưa có rig đích.');
    const chk = MONKFIX.isMonk(sc); if (!chk.ok) return out('Không áp: ' + A.esc(chk.reason));
    busy(true); out('Đang áp bản sửa hòa thượng (đẩy tay · gỡ xoắn · làm mượt · cân weight áo)…'); await tick();
    try { const r = MONKFIX.applyFix(sc); if (!r.ok) { out('Không áp được: ' + A.esc(r.reason)); busy(false); return; }
      S.clips = sc.anims.slice(); A.renderClips && A.renderClips(); for (const f of S.onTarget || []) try { f(sc); } catch (e) {}
      const b = r.before, a = r.after;
      out(`<b>Đã áp bản sửa (${r.ms} ms)</b> — pen L ${b.penL}% → <b>${a.penL}%</b> · pen R ${b.penR}% → <b>${a.penR}%</b> (ngưỡng 3%)<br>` +
        `Xoắn max ${b.twistMax}° → <b>${a.twistMax}°</b> · rung max ${b.jitterMax} mm/s² → <b>${a.jitterMax} mm/s²</b><br>` +
        `Nhóm O: FAIL ${b.scoreO.fail} → <b>${a.scoreO.fail}</b> · WARN ${b.scoreO.warn} → ${a.scoreO.warn} · điểm ${b.scoreO.score} → <b>${a.scoreO.score}</b><br>` +
        `Rò weight ${b.leaks} → <b>${a.leaks}</b> đỉnh (gỡ ${r.weights.leaksFixed}, váy trên gối theo hông ${r.weights.skirtFixed} đỉnh) · chân L/R ${b.legShareL}%/${b.legShareR}% → <b>${a.legShareL}%/${a.legShareR}%</b><br>` +
        (r.beard && r.beard.ok && r.beard.after ? `Râu: ${r.beard.after.n} đỉnh (lõi ${r.beard.after.core}) · max Neck lõi ${r.beard.before.maxNeckCore} → <b>${r.beard.after.maxNeckCore}</b> · xoay cổ 30° lệch lõi max ${r.beard.before.rot['neckYaw+30'].coreMaxMm} mm → <b>${r.beard.after.rot['neckYaw+30'].coreMaxMm} mm</b>` : 'Râu: chưa sửa (xem nút “Sửa weight râu”).'));
      A.log(`MONKFIX: pen ${b.penL}% → ${a.penL}%, xoắn ${b.twistMax}° → ${a.twistMax}°, rò ${b.leaks} → ${a.leaks}`);
    } catch (e) { out('Lỗi khi áp bản sửa: ' + A.esc(e.message)); } busy(false); };
  $('mfUndo').onclick = async () => { const sc = TS(); if (!sc) return out('Chưa có rig đích.');
    busy(true); await tick(); const u = MONKFIX.undoFix(sc);
    if (!u.ok) { out(A.esc(u.reason)); busy(false); return; }
    S.clips = sc.anims.slice(); A.renderClips && A.renderClips(); for (const f of S.onTarget || []) try { f(sc); } catch (e) {}
    out(`Đã hoàn tác — khôi phục clip + weight gốc. Đo lại: pen L <b>${u.measure.penL}%</b> / R <b>${u.measure.penR}%</b> · rò <b>${u.measure.leaks}</b> đỉnh · chân L/R <b>${u.measure.legShareL}%/${u.measure.legShareR}%</b>.`);
    A.log('MONKFIX: đã hoàn tác về bản gốc'); busy(false); };
  const fmtBeardShort = (b, a) => `Râu: ${a.n} đỉnh (lõi ${a.core} · feather ${a.feather}) · max Neck lõi ${b.maxNeckCore} → <b>${a.maxNeckCore}</b> (toàn vùng ${b.maxNeck} → ${a.maxNeck}) · Head TB ${b.avgHeadW} → <b>${a.avgHeadW}</b><br>` +
    `Xoay cổ +30°: lệch lõi max ${b.rot['neckYaw+30'].coreMaxMm} mm → <b>${a.rot['neckYaw+30'].coreMaxMm} mm</b> (TB ${b.rot['neckYaw+30'].coreMeanMm} → ${a.rot['neckYaw+30'].coreMeanMm} mm) · Xoay đầu +30°: lệch lõi max ${b.rot['headYaw+30'].coreMaxMm} mm → <b>${a.rot['headYaw+30'].coreMaxMm} mm</b> (ngưỡng 2 mm)`;
  $('mfBeard').onclick = async () => { const sc = TS(); if (!sc) return out('Chưa có rig đích.');
    const chk = MONKFIX.isMonk(sc); if (!chk.ok) return out('Không áp: ' + A.esc(chk.reason));
    busy(true); out('Đang sửa weight râu (lõi → 100% Head, biên làm mượt)…'); await tick();
    try { const r = MONKFIX.fixBeardWeights(sc); if (!r.ok) { out('Không sửa được: ' + A.esc(r.reason)); busy(false); return; }
      for (const f of S.onTarget || []) try { f(sc); } catch (e) {}
      out(`<b>Đã sửa weight râu</b><br>${fmtBeardShort(r.before, r.after)}`);
      A.log(`MONKFIX râu: max Neck lõi ${r.before.maxNeckCore} → ${r.after.maxNeckCore}, lệch cổ 30° ${r.before.rot['neckYaw+30'].coreMaxMm} → ${r.after.rot['neckYaw+30'].coreMaxMm} mm`);
    } catch (e) { out('Lỗi khi sửa râu: ' + A.esc(e.message)); } busy(false); };
  $('mfBeardUndo').onclick = async () => { const sc = TS(); if (!sc) return out('Chưa có rig đích.');
    busy(true); await tick(); const u = MONKFIX.undoBeardWeights(sc);
    if (!u.ok) { out(A.esc(u.reason)); busy(false); return; }
    for (const f of S.onTarget || []) try { f(sc); } catch (e) {}
    out(`Đã hoàn tác râu — khôi phục wgt/jnt gốc. Đo lại:<br>${fmtBeard(u.measure)}`);
    A.log('MONKFIX: đã hoàn tác râu'); busy(false); };
  $('mfBeardMeasure').onclick = async () => { const sc = TS(); if (!sc) return out('Chưa có rig đích.');
    busy(true); out('Đang đo râu (weight + lệch khi xoay cổ/đầu)…'); await tick();
    try { const m = MONKFIX.measureBeard(sc); out(fmtBeard(m)); } catch (e) { out('Đo râu lỗi: ' + A.esc(e.message)); } busy(false); };
  $('mfAuto').onchange = async e => { const sc = TS();
    if (e.target.checked && sc && MONKFIX.isMonk(sc).ok && !MONKFIX.isApplied(sc)) { out('Tự áp: đang áp bản sửa…'); await tick(); MONKFIX.applyFix(sc); out('Đã tự áp bản sửa cho hòa thượng vừa nạp.'); }
    else out(e.target.checked ? 'Đã bật tự áp khi nạp hòa thượng.' : 'Đã tắt tự áp (bản sửa đã áp vẫn giữ nguyên cho tới khi hoàn tác).'); };
  S.onTarget.push(sc => { try { if ($('mfAuto') && $('mfAuto').checked && sc && MONKFIX.isMonk(sc).ok && !MONKFIX.isApplied(sc)) MONKFIX.applyFix(sc); } catch (e) { A.log('MONKFIX tự áp lỗi: ' + e.message); } });
  $('mfPushFrame').onclick = () => { if (!S.anim) return out('Chưa có clip đang phát.');
    const sc = TS(); if (!sc || !MONKFIX.isMonk(sc).ok) return out('Chỉ dùng cho hòa thượng mẫu.');
    A.quickEdit(p => MONKFIX.pushFrameAway(sc, p), 'Đẩy tay khỏi thân (frame hiện tại, lan mềm)'); out('Đã đẩy tay khỏi thân ở frame hiện tại (lan mềm theo bán kính ở tab IK/FK).'); };
  $('mfShots').onclick = async () => { if (typeof VIEW === 'undefined' || typeof CAP === 'undefined') return out('Chưa có module chụp frame.');
    busy(true); out('Đang chụp trước / sau ở frame xuyên nặng nhất…'); await tick();
    try { const sc0 = A.monkScene(); const sc1 = A.monkScene(); const r = MONKFIX.applyFix(sc1);
      const a0 = sc0.anims.find(a => a.name === 'ToanPhongCuoc_FBX'), a1 = sc1.anims.find(a => a.name === 'ToanPhongCuoc_FBX');
      const w = MONKFIX.findPenFrames(sc0, a0, 1).top[0];
      // 8 frame RIÊNG BIỆT quanh frame xuyên nặng nhất (frame cuối clip thì lùi về trước, không lặp lại)
      const fr = []; for (let d = -7; d <= 0; d++) fr.push(Math.max(0, Math.min(a0.n - 1, w.k + d)));
      const i0 = await VIEW.add(sc0, { label: 'gốc' }), i1 = await VIEW.add(sc1, { label: 'sửa' });
      try { const u0 = CAP.sheet(i0, a0, fr, { view: 'front', cols: 4, title: `GỐC · ToanPhongCuoc_FBX · frame xuyên nặng nhất ${w.k} (${w.penPct}%)` });
        const u1 = CAP.sheet(i1, a1, fr, { view: 'front', cols: 4, title: `ĐÃ SỬA MONKFIX · ToanPhongCuoc_FBX · frame ${w.k}` });
        if (A.addShot) { A.addShot('Hòa thượng gốc · frame xuyên ' + w.k, u0); A.addShot('Hòa thượng đã sửa MONKFIX · frame ' + w.k, u1); }
        out(`Đã chụp bảng trước/sau quanh frame xuyên nặng nhất <b>${w.k}</b> (gốc ${w.penPct}%, sau sửa ${r.ok ? r.after.penL : '?'}% pen tay L) vào mục Chụp frame.`);
      } finally { VIEW.remove(i0); VIEW.remove(i1); }
    } catch (e) { out('Chụp lỗi: ' + A.esc(e.message)); } busy(false); };
  $('mfSelf').onclick = async () => { busy(true); out('Đang tự kiểm MONKFIX (áp + đo + hoàn tác trên bản sao)…'); await tick();
    try { const r = MONKFIX.selfCheck();
      out(`<b>Tự kiểm: ${r.pass}/${r.total} đạt</b><br>` + r.checks.map(c => `<span class="${c.ok ? 'ok' : 'bad'}">${c.ok ? 'PASS' : 'FAIL'}</span> ${A.esc(c.name)}${c.value ? ': <b>' + A.esc(c.value) + '</b>' : ''}`).join('<br>'));
    } catch (e) { out('Tự kiểm lỗi: ' + A.esc(e.message)); } busy(false); };
})();
