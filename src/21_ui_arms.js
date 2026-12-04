"use strict";
/* 21_ui_arms.js — giao diện “Sửa tay” */
(() => { const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id); if (!$('bArmFix')) return;
  const tgt = () => S.target; const out = h => { $('armOut').innerHTML = h; };
  const table = sc => { const ms = (sc.anims || []).map(a => ARMS.measure(sc, a)); const rows = []; ARMS.grade(ms, rows, (g, n, st, v, d) => ({ n, st, v, d })); const sc2 = ARMS.score(ms); const er = ARMS.elbowRatio(sc);
    return { sc2, html: `<b>Điểm tay ${sc2.score}</b> · ${sc2.pass} đạt / ${sc2.warn} cảnh báo / ${sc2.fail} lỗi · khuỷu ${Object.entries(er).map(([s, r]) => s + ' ' + (r * 100).toFixed(0) + '%').join(', ')}<br>` + rows.map(r => `<span class="${r.st === 'PASS' ? 'ok' : r.st === 'WARN' ? 'warn' : 'bad'}">${r.st}</span> ${A.esc(r.n)}: <b>${A.esc(r.v)}</b> <i>${A.esc(r.d)}</i>`).join('<br>') }; };
  $('bArmMonk').onclick = async () => { await A.loadMonk(); A.playClip && A.playClip('Walk'); A.log('Đã mở hòa thượng chuẩn.'); };
  $('bArmMeasure').onclick = () => { if (!tgt() || !(tgt().anims || []).length) return out('Rig đích chưa có clip.'); out(table(tgt()).html); };
  $('bArmFix').onclick = async () => { const sc = tgt(); if (!sc || !(sc.anims || []).length) return out('Rig đích chưa có clip.'); const before = table(sc).sc2.score;
    const t0 = performance.now(); const log = ARMS.fixAll(sc, { elbows: $('armElbow').checked, ratio: +$('armRatio').value / 100, minBend: +$('armMinBend').value, smooth: +$('armSmooth').value, wristLag: +$('armLag').value, collide: $('armCollide').checked });
    S.clips = sc.anims.slice(); S.anim = S.clips[S.activeClip || 0] || S.clips[0]; A.renderClips && A.renderClips(); for (const f of S.onTarget || []) try { f(sc); } catch (e) {} const t = table(sc);
    out(`Điểm ${before} → <b>${t.sc2.score}</b> (${(performance.now() - t0).toFixed(0)} ms)<br>${log.map(A.esc).join('<br>')}<hr>` + t.html); A.log(`Sửa tay: điểm ${before} → ${t.sc2.score}`); };
  $('bArmSwing').onclick = () => { if (!S.anim) return; const n = ARMS.autoSwing(tgt(), S.anim, { amp: 25 }); out(`Đã thêm vung tay theo nhịp chân cho ${n} frame của “${A.esc(S.anim.name)}”.`); };
  $('bArmShots').onclick = async () => { const sc0 = A.monkScene(); if (!sc0) return; const sc = A.monkScene(); ARMS.fixAll(sc); const nm = S.anim && sc0.anims.find(a => a.name === S.anim.name) ? S.anim.name : 'Walk';
    const a0 = sc0.anims.find(a => a.name === nm), a1 = sc.anims.find(a => a.name === nm); const fr = [0, 1, 2, 3, 4, 5, 6, 7].map(i => Math.round(i * (a0.n - 1) / 7)); const i0 = await VIEW.add(sc0, {}), i1 = await VIEW.add(sc, {});
    try { for (const [it, an, lb] of [[i0, a0, 'GỐC'], [i1, a1, 'ĐÃ SỬA TAY']]) { const u = CAP.sheet(it, an, fr, { view: 'front', cols: 4, title: `${lb} · ${nm}` }); A.addShot && A.addShot(`${lb} · ${nm}`, u); } } finally { VIEW.remove(i0); VIEW.remove(i1); }
    out('Đã chụp bảng 8 frame trước / sau vào mục Chụp frame.'); };
})();
