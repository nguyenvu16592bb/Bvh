"use strict";
/* 49_ui_chibi.js — giao diện “Hiệu chuẩn chibi” (CHIBI, Đội N)
   Không sửa shell: tự tạo 1 mục <details> rồi gắn vào tab “Giải & lọc” (#p-solve) sẵn có.
   Nút: đo tỉ lệ + hiệu chuẩn clip · giải lại với hiệu chuẩn chibi · đo sau retarget ·
   so sánh A/B tắt vs bật · tự kiểm CHIBI · hoàn tác post · lưu/tải preset theo nhân vật ·
   xuất/nhập preset JSON. Chế độ mặc định: Tự động (bật khi rig đích là chibi).
   Lưu ý: nút “Giải lại” ở tab này (12_ui.js solveNow) chưa nối options.chibi — xem
   đoạn hook trong báo cáo Đội N; nút “Giải lại với hiệu chuẩn chibi” dưới đây là đường
   chạy đầy đủ ngay từ bây giờ (gọi CHIBI.solveWithChibi với đúng tùy chọn của tab). */
(() => { const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  const pane = $('p-solve'); if (!pane || typeof CHIBI === 'undefined') return;
  const TS = () => S.target;
  const sec = document.createElement('details'); sec.className = 'sec'; sec.open = true;
  const bodyOpts = Object.entries(CHIBI.BODY_PRESETS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  const headOpts = Object.entries(CHIBI.HEAD_PRESETS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  sec.innerHTML = `<summary>Hiệu chuẩn chibi — retarget cho rig thấp lùn (Mixamo / Tripo)</summary><div>
    <div class="note">Hiệu chuẩn theo <b>chiều dài chân</b> (không theo chiều cao tổng — đầu chibi chiếm 16–19%).
    Trước solve: co take nguồn về đúng tỉ lệ từng đoạn của đích. Sau solve: bù hông, khóa chân lại,
    kẹp tầm với, tách đầu/cột sống, lăn gót→mũi, đu áo. Mặc định <b>Tự động</b>: bật khi đầu ≥ 15% chiều cao.</div>
    <div class="row"><label>Chế độ</label><select id="chbMode" style="flex:1"><option value="auto" selected>Tự động (bật khi là chibi)</option><option value="on">Luôn bật</option><option value="off">Tắt</option></select>
    <label>Dạng người</label><select id="chbBody" style="flex:1">${bodyOpts}</select></div>
    <div class="row"><label>Tỉ lệ đầu</label><select id="chbHeadP" style="flex:1">${headOpts}</select></div>
    <div class="row"><label>Hệ số từng phần</label>
      <span class="mono">đầu <input type="number" id="chbKHead" value="1" step="0.05" min="0.5" max="1.6" style="width:60px"></span>
      <span class="mono">thân <input type="number" id="chbKTorso" value="1" step="0.05" min="0.5" max="1.6" style="width:60px"></span>
      <span class="mono">tay <input type="number" id="chbKArm" value="1" step="0.05" min="0.5" max="1.6" style="width:60px"></span>
      <span class="mono">chân <input type="number" id="chbKLeg" value="1" step="0.05" min="0.5" max="1.6" style="width:60px"></span></div>
    <div class="btns"><button class="btn sec" id="chbMeasure">Đo tỉ lệ + hiệu chuẩn clip</button>
    <button class="btn ok" id="chbApply">Giải lại với hiệu chuẩn chibi</button>
    <button class="btn sec" id="chbUndo">↶ Hoàn tác hiệu chuẩn</button></div>
    <div class="btns"><button class="btn sec" id="chbReport">Đo sau retarget (từng mục)</button>
    <button class="btn sec" id="chbAB">So sánh A/B tắt vs bật</button>
    <button class="btn sec" id="chbSelf">Tự kiểm CHIBI</button></div>
    <div class="row"><label>Preset nhân vật</label><input type="text" id="chbPresetName" placeholder="vd. mixamo-chibi" style="flex:1">
    <button class="btn sec" id="chbSave">Lưu preset</button><select id="chbSaved" style="flex:1"></select></div>
    <div class="btns"><button class="btn sec" id="chbExport">Xuất preset (.json)</button>
    <label class="btn sec" style="cursor:pointer">Nhập preset…<input type="file" id="chbImport" accept=".json" hidden></label></div>
    <div class="note" id="chbOut">Chưa đo. Mở rig đích (hoặc hòa thượng chuẩn) rồi bấm “Đo tỉ lệ + hiệu chuẩn clip”.</div>
  </div>`;
  pane.appendChild(sec);
  const out = h => { $('chbOut').innerHTML = h; };
  const busy = b => { for (const id of ['chbMeasure', 'chbApply', 'chbReport', 'chbAB', 'chbSelf', 'chbUndo', 'chbSave']) { const e = $(id); if (e) e.disabled = b; } };
  const tick = () => new Promise(r => setTimeout(r, 30));
  const chibiOpts = () => { const mode = $('chbMode').value;
    return { enabled: mode === 'on' ? true : mode === 'off' ? false : undefined,
      body: $('chbBody').value,
      params: { head: +$('chbKHead').value || 1, torso: +$('chbKTorso').value || 1, arm: +$('chbKArm').value || 1, leg: +$('chbKLeg').value || 1, shoulder: 1, hand: 1, foot: 1 } }; };
  const solveOpts = () => ({ root: $('oRoot').value, footLock: $('oLock').checked, jump: $('oJump').checked && S.srcKind !== 'anim', hands: $('oHands').checked, head: $('oHead').checked,
    faceFront: $('oFront').checked, loop: $('oLoop').checked, loopBlend: +$('oLoopB').value, smoothSigma: +$('cSig').value, name: $('oName').value || 'Mocap' });
  const fmtCal = c => `Nguồn <b>${c.srcH ? c.srcH.toFixed(2) + ' m' : 'không rõ'}</b> → đích <b>${c.dstH.toFixed(2)} m</b> · ` +
    `chân ×<b>${c.legScale.toFixed(2)}</b> · tay ×<b>${c.armScale.toFixed(2)}</b> · thân ×<b>${c.torsoScale.toFixed(2)}</b> · đầu ×<b>${c.headScale.toFixed(2)}</b> · vai ×<b>${c.shoulderScale.toFixed(2)}</b><br>` +
    `Nhịp bước ×<b>${c.cadence.toFixed(2)}</b> · nhảy ×<b>${c.jumpScale.toFixed(2)}</b> · dạng <b>${c.body}</b> · áo dài: <b>${c.robe ? 'có' : 'không'}</b> · hiệu chuẩn: <b>${c.enabled ? 'BẬT' : 'TẮT'}</b>`;
  const fmtReport = r => `<b>${A.esc(r.clip)}</b> — điểm sau retarget <b>${r.score}</b> (${r.pass} đạt / ${r.warn} cảnh báo / ${r.fail} lỗi)<br>` +
    r.rows.map(x => `<span class="st ${x.status}">${x.status}</span> ${A.esc(x.name)}: <b>${A.esc(x.value)}</b>${x.detail ? ` <span class="mono">${A.esc(x.detail)}</span>` : ''}`).join('<br>');
  const refreshSaved = () => { const el = $('chbSaved'); if (!el) return;
    el.innerHTML = '<option value="">— preset đã lưu —</option>' + CHIBI.listPresets().map(n => `<option value="${A.esc(n)}">${A.esc(n)}</option>`).join('');
    const cur = TS() && CHIBI.presetForChar(TS()); if (cur) el.value = cur; };
  const measureLine = () => { const sc = TS(); if (!sc) return 'Chưa có rig đích.';
    try { const m = CHIBI.measure(sc), c = CHIBI.isChibi(sc), rb = CHIBI.detectRobe(sc);
      return `Rig đích: cao <b>${m.H.toFixed(2)} m</b> · đầu <b>${(m.headRatio * 100).toFixed(1)}%</b> (${m.heads.toFixed(2)} đầu) · chân <b>${(m.legRatio * 100).toFixed(1)}%</b> H · tay ${(m.armRatio * 100).toFixed(1)}% H · thân ${(m.torsoRatio * 100).toFixed(1)}% H<br>` +
      `→ <b>${c.ok ? 'CHIBI' : 'người thường'}</b> (${A.esc(c.reason)}) · ${A.esc(rb.reason)} · preset gợi ý: <b>${CHIBI.presetFor(m.headRatio)}</b>`; }
    catch (e) { return 'Đo lỗi: ' + A.esc(e.message); } };
  $('chbMeasure').onclick = async () => { const sc = TS(); if (!sc) return out('Chưa có rig đích.');
    busy(true); out('Đang đo tỉ lệ rig đích + take nguồn…'); await tick();
    try { const tk = S.take || S.raw;
      const c = tk ? CHIBI.calibrateForClip(sc, tk, S.anim ? S.anim.name : '') : null;
      out(measureLine() + (c ? '<hr>' + fmtCal(c) + '<br><span class="mono">' + A.esc(c.report) + '</span>' : '<br>Chưa có take nguồn — chỉ đo được rig đích.'));
      A.log('CHIBI: ' + (c ? c.report : 'đo rig đích')); } catch (e) { out('Đo lỗi: ' + A.esc(e.message)); } busy(false); };
  $('chbApply').onclick = async () => { const sc = TS(); if (!sc || !S.raw) return out('Cần rig đích + dữ liệu nguồn (video/mẫu/animation).');
    busy(true); out('Đang giải lại với hiệu chuẩn chibi (hiệu chuẩn → solve → bù sau → đo)…'); await tick();
    try { const t0 = performance.now();
      let tk = SOLVE.resample(S.raw, +$('oFps').value, +$('oT0').value || 0, +$('oT1').value || null);
      tk.truth = null; if (S.srcKind !== 'anim') MOCAP.clean(tk, { visThr: +$('cVis').value, hampelWin: +$('cHam').value, minCutoff: +$('cMin').value, beta: +$('cBeta').value, smooth: true });
      const r = CHIBI.solveWithChibi(sc, tk, { solve: solveOpts(), chibi: chibiOpts() });
      S.take = tk; S.sol = r.sol; S.anim = r.sol.anim; S.frame = 0; S.activeClip = -1;
      $('scrub').max = r.sol.anim.n - 1; A.renderQuality && A.renderQuality(); for (const f of S.onAnim || []) try { f(S.anim); } catch (e) {}
      const st = r.stats;
      out(`<b>Đã giải ${r.sol.anim.n} frame trong ${(performance.now() - t0).toFixed(0)} ms · hiệu chuẩn ${r.enabled ? 'BẬT' : 'TẮT'}</b><br>` + fmtCal({ srcH: r.cal.src ? r.cal.src.srcH : null, dstH: r.cal.dst.H, legScale: r.cal.legScale, armScale: r.cal.armScale, torsoScale: r.cal.torsoScale, headScale: r.cal.headScale, shoulderScale: r.cal.shoulderScale, cadence: r.cal.cadence, jumpScale: r.cal.jumpScale, body: r.cal.body, robe: r.cal.robe.robe, enabled: r.enabled }) +
        (st ? `<br>Cột sống kẹp ${st.spineClamped} frame (${st.spineBendBefore.toFixed(1)}° → ${st.spineBendAfter.toFixed(1)}°) · tầm với kẹp ${st.reachClamped} · khớp kẹp ${st.jointClamped} · lăn chân ${st.footRollFrames} frame · áo sửa ${st.robeFixed} · hông dư chấn ${(st.hipCorrectedMax * 1000).toFixed(1)} mm · bay ${(st.jumpBefore * 100).toFixed(0)} → ${(st.jumpAfter * 100).toFixed(0)} cm` : '') +
        '<hr>' + fmtReport(r.report));
      A.log(`CHIBI: giải ${r.enabled ? 'BẬT' : 'TẮT'} · điểm sau retarget ${r.report.score} · chân ${(r.report.footGap * 100).toFixed(2)}% H`);
    } catch (e) { out('Giải lỗi: ' + A.esc(e.message)); } busy(false); };
  $('chbReport').onclick = async () => { const sc = TS(); if (!sc || !S.anim) return out('Chưa có clip đang phát.');
    busy(true); out('Đang đo sau retarget…'); await tick();
    try { const cal = CHIBI.calibrate(sc, S.take || S.raw, chibiOpts());
      out(fmtReport(CHIBI.measureAfterRetarget(sc, S.anim, S.sol, cal))); }
    catch (e) { out('Đo lỗi: ' + A.esc(e.message)); } busy(false); };
  $('chbAB').onclick = async () => { const sc = TS(); if (!sc || !S.raw) return out('Cần rig đích + dữ liệu nguồn.');
    busy(true); out('Đang chạy A/B: cùng clip, tắt vs bật hiệu chuẩn (2 lần solve)…'); await tick();
    try { let tk = SOLVE.resample(S.raw, +$('oFps').value, +$('oT0').value || 0, +$('oT1').value || null);
      tk.truth = null; if (S.srcKind !== 'anim') MOCAP.clean(tk, { visThr: +$('cVis').value, hampelWin: +$('cHam').value, minCutoff: +$('cMin').value, beta: +$('cBeta').value, smooth: true });
      const ab = CHIBI.compareAB(sc, tk, { solve: solveOpts(), chibi: chibiOpts() });
      out(`<b>A/B — TẮT ${ab.scoreOff} điểm vs BẬT ${ab.scoreOn} điểm: ${A.esc(ab.verdict)}</b><br>` +
        ab.table.map(t => `${A.esc(t.name)}<br>&nbsp;&nbsp;TẮT: ${A.esc(t.off)}<br>&nbsp;&nbsp;BẬT: ${A.esc(t.on)} <b>(${A.esc(t.better)})</b>`).join('<br>'));
      A.log(`CHIBI A/B: ${ab.scoreOff} → ${ab.scoreOn} · ${ab.verdict}`);
    } catch (e) { out('A/B lỗi: ' + A.esc(e.message)); } busy(false); };
  $('chbSelf').onclick = async () => { busy(true); out('Đang tự kiểm CHIBI (rig dựng sẵn + clip mẫu, không cần file)…'); await tick();
    try { const r = CHIBI.selfCheck();
      out(`<b>Tự kiểm: ${r.pass}/${r.total} đạt</b><br>` + r.checks.map(c => `<span class="st ${c.ok ? 'PASS' : 'FAIL'}">${c.ok ? 'PASS' : 'FAIL'}</span> ${A.esc(c.name)}${c.value ? ': <b>' + A.esc(c.value) + '</b>' : ''}`).join('<br>'));
    } catch (e) { out('Tự kiểm lỗi: ' + A.esc(e.message)); } busy(false); };
  $('chbUndo').onclick = async () => { const sc = TS(); if (!sc) return out('Chưa có rig đích.');
    const u = CHIBI.undoPost(sc); out(A.esc(u.reason));
    if (u.ok) { S.clips = sc.anims.slice(); A.renderClips && A.renderClips(); for (const f of S.onTarget || []) try { f(sc); } catch (e) {} } };
  $('chbSave').onclick = () => { const sc = TS(); if (!sc) return out('Chưa có rig đích.');
    const name = $('chbPresetName').value.trim() || CHIBI.charKey(sc);
    CHIBI.savePreset(name, chibiOpts().params, CHIBI.charKey(sc)); refreshSaved();
    out(`Đã lưu preset <b>${A.esc(name)}</b> cho nhân vật <b>${A.esc(CHIBI.charKey(sc))}</b> (localStorage + gán theo nhân vật).`); };
  $('chbSaved').onchange = e => { const p = CHIBI.loadPreset(e.target.value); if (!p) return;
    const q = p.params || {}; $('chbKHead').value = q.head ?? 1; $('chbKTorso').value = q.torso ?? 1; $('chbKArm').value = q.arm ?? 1; $('chbKLeg').value = q.leg ?? 1;
    out(`Đã nạp preset <b>${A.esc(e.target.value)}</b> vào hệ số từng phần.`); };
  $('chbExport').onclick = () => { const b = new Blob([CHIBI.exportPresets()], { type: 'application/json' }); A.dl(b, 'chibi_presets.json'); out('Đã xuất preset (.json).'); };
  $('chbImport').onchange = async e => { const f = e.target.files[0]; if (!f) return;
    try { const n = CHIBI.importPresets(await f.text()); refreshSaved(); out(`Đã nhập preset: ${n} preset.`); }
    catch (err) { out('Nhập preset lỗi: ' + A.esc(err.message)); } };
  S.onTarget.push(() => { try { out(measureLine()); refreshSaved(); } catch (e) {} });
  refreshSaved();
  if (TS()) out(measureLine());
})();
