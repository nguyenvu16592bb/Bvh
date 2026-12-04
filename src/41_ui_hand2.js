"use strict";
/* ===================================================================================
   41_ui_hand2.js — giao diện tab 8 · RIG TAY MỞ RỘNG (Đội I, v7)
   IIFE, append khối điều khiển mới vào #p-pose lúc khởi tạo (KHÔNG sửa shell).
   Mọi thao tác sửa tư thế đi qua A.quickEdit (hoàn tác + phạm vi frame/mềm/cả clip
   theo #pRange/#pRad sẵn có) hoặc clipEdit (cả clip, tự chụp snapshot để hoàn tác).
   Logic ở HAND2 (40_hand2.js); file này chỉ là nút bấm + thanh trượt.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.HAND2) return;
  const K = A.HAND2, IK = A.IKFK2;
  const TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status, val = id => +$(id).value;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; try { A.ensureAnim(); } catch (e) { status('Chưa có rig để tạo clip'); return null; } return S.anim ? sc : null; };
  /* thao tác cả clip có hoàn tác */
  function clipEdit(fn, label) {
    const sc = TS(); if (!sc || !S.anim) return status('Chưa có clip');
    try { const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++;
      status(label); log('HAND2: ' + label);
    } catch (e) { log('HAND2 lỗi:', e.message); status('Lỗi: ' + e.message); }
  }
  const showRes = (r, okMsg) => {
    if (!r) return;
    if (r.ok === false) { status('Thiếu xương: ' + (r.missing || []).join(' · ')); log('HAND2 thiếu xương:', (r.missing || []).join('; ')); return; }
    if (r.missing && r.missing.length) status(okMsg + ' — thiếu: ' + r.missing.join(' · '));
    else status(okMsg);
  };
  let lastPreset = 'fist';

  /* ---------- dựng khối điều khiển ---------- */
  const box = document.createElement('div');
  box.id = 'h2box';
  box.innerHTML = `
  <details class="sec" open><summary>Kiểu tay mở rộng · cầm nắm</summary><div>
    <div class="note" id="h2Avail">—</div>
    <div class="row"><label>Bên</label><select id="h2Side"><option value="L">Trái</option><option value="R">Phải</option><option value="both" selected>Cả hai</option></select>
    <label>Kiểu đang chọn</label><b id="h2Cur">Nắm đấm</b></div>
    <div class="btns" id="h2Grid"></div>
    <div class="note" id="h2Note">Nắm chặt, ngón cái ôm ngoài 4 ngón</div>
    <div class="rng h2" data-r="h2Grip|Độ siết khi cầm nắm (%)|0|100|1|0"></div>
    <div class="row"><label><input type="checkbox" id="h2UsePreset" checked> Dùng xoè / đối xứng / cổ tay của preset</label></div>
    <div class="rng h2" data-r="h2Spread|Xoè ngón (%)|0|100|1|0"></div>
    <div class="rng h2" data-r="h2Opp|Đối xứng ngón cái (°)|-30|45|1|15"></div>
    <div class="rng h2" data-r="h2Wrist|Gập cổ tay (°)|-30|30|1|0"></div>
    <div class="btns"><button class="btn sec" id="h2Apply">Áp kiểu tay (frame này)</button><button class="btn sec" id="h2BakeClip">Áp kiểu tay (cả clip)</button><button class="btn sec" id="h2Mirror">Gương tay L ↔ R</button></div>
    <div class="row"><label>Ngón</label><select id="h2Finger"><option value="all">Tất cả</option><option>Thumb</option><option>Index</option><option>Middle</option><option>Ring</option><option>Pinky</option></select></div>
    <div class="rng h2" data-r="h2C0|Cong đốt gốc (%)|0|100|1|50"></div>
    <div class="rng h2" data-r="h2C1|Cong đốt giữa (%)|0|100|1|50"></div>
    <div class="rng h2" data-r="h2C2|Cong đốt ngọn (%)|0|100|1|50"></div>
    <div class="btns"><button class="btn sec" id="h2CurlApply">Áp độ cong từng đốt (frame này)</button><button class="btn sec" id="h2SpreadApply">Chỉ xoè ngón (frame này)</button></div>
    <div class="btns"><button class="btn sec" id="h2Bake">Nướng tay → FK (cả clip)</button><button class="btn sec" id="h2ExpCheck">Xuất BVH kiểm tra góc ngón</button></div>
  </div></details>
  <details class="sec" open><summary>Vung tay · trễ cổ tay &amp; vẩy</summary><div>
    <div class="row"><label>Chế độ</label><select id="h2SwingMode"><option value="loco">Đi / chạy (ngược pha chân)</option><option value="attack">Đánh (vòng cung + vẩy lúc chạm đòn)</option></select>
    <label>Bên</label><select id="h2SwingSide"><option value="both" selected>Cả hai</option><option value="L">Trái</option><option value="R">Phải</option></select></div>
    <div class="rng h2" data-r="h2Amp|Biên độ vung (°)|0|60|1|25"></div>
    <div class="rng h2" data-r="h2Lag|Trễ cổ tay (%)|0|90|1|35"></div>
    <div class="rng h2" data-r="h2Flick|Vẩy cổ tay (°)|0|30|1|12"></div>
    <div class="rng h2" data-r="h2Impact|Điểm chạm đòn (%)|0|100|1|70"></div>
    <div class="btns"><button class="btn sec" id="h2SwingGo">Vung tay (cả clip)</button><button class="btn sec" id="h2Chest">+ Xoay ngực ngược chân</button></div>
    <div class="note">Cổ tay chỉ gập/vẩy quanh trục gập (kẹp ±30°), không xoắn quanh cẳng tay — giữ trong ngưỡng ARMS (WARN 25° / FAIL 45°).</div>
  </div></details>
  <details class="sec"><summary>Tự kiểm tay mở rộng</summary><div>
    <div class="btns"><button class="btn sec" id="h2SelfCheck">Chạy tự kiểm (chibi + hòa thượng)</button></div>
    <div class="note" id="h2Out">Tự kiểm chạy trên rig chibi đủ ngón + rig hòa thượng mẫu (nếu đã nhúng). Không sửa clip của bạn.</div>
  </div></details>`;
  $('p-pose').appendChild(box);

  /* thanh trượt có ô số (theo mẫu .rng ở 27_ui_ikfk2.js) */
  box.querySelectorAll('.rng.h2[data-r]').forEach(el => { const [id, label, mn, mx, st, v] = el.dataset.r.split('|');
    el.innerHTML = `<span>${label}</span><input type="range" id="${id}" min="${mn}" max="${mx}" step="${st}" value="${v}"><input type="number" id="${id}N" min="${mn}" max="${mx}" step="${st}" value="${v}">`;
    const r = $(id), n = $(id + 'N'); r.addEventListener('input', () => { n.value = r.value; }); n.addEventListener('change', () => { r.value = n.value; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); }); });

  /* lưới nút preset — dựng từ HAND2.presets() để luôn khớp bảng preset */
  const grid = $('h2Grid');
  for (const p of K.presets()) { const b = document.createElement('button'); b.className = 'btn sec'; b.id = 'h2P_' + p.key; b.textContent = p.label; b.title = p.note;
    b.onclick = () => { lastPreset = p.key; $('h2Cur').textContent = p.label; $('h2Note').textContent = p.note;
      $('h2Spread').value = p.spread * 100; $('h2SpreadN').value = p.spread * 100;
      $('h2Opp').value = p.thumbOpp; $('h2OppN').value = p.thumbOpp;
      $('h2Wrist').value = p.wrist; $('h2WristN').value = p.wrist;
      $('h2Amp').value = p.swingAmp; $('h2AmpN').value = p.swingAmp;
      // bấm là áp ngay (như preset ngón của Đội B), nút "Áp kiểu tay" để áp lại với thanh trượt đã chỉnh
      const sc = needAnim(); if (!sc) return; const side = $('h2Side').value, o = presetOpts();
      A.quickEdit(pp => { const r = K.applyPreset(pp, side, lastPreset, o); showRes(r, `Kiểu tay ${p.label} (${side === 'both' ? 'cả hai tay' : side === 'L' ? 'tay trái' : 'tay phải'}) · siết ${Math.round(o.grip * 100)}%`); return r.joints.length ? r.joints : sc.joints; }, 'Kiểu tay: ' + lastPreset); };
    grid.appendChild(b); }

  const presetOpts = () => { const o = { grip: val('h2Grip') / 100 };
    if (!$('h2UsePreset').checked) { o.spread = val('h2Spread') / 100; o.thumbOpp = val('h2Opp'); o.wrist = val('h2Wrist'); }
    return o; };
  const presetLabel = () => (K.presetDef(lastPreset) || {}).label || lastPreset;

  /* ---------- 1 · kiểu tay ---------- */
  $('h2Apply').onclick = () => { const sc = needAnim(); if (!sc) return; const side = $('h2Side').value, o = presetOpts();
    A.quickEdit(p => { const r = K.applyPreset(p, side, lastPreset, o); showRes(r, `Kiểu tay ${presetLabel()} (${side === 'both' ? 'cả hai tay' : side === 'L' ? 'tay trái' : 'tay phải'}) · siết ${Math.round(o.grip * 100)}%`); return r.joints.length ? r.joints : sc.joints; }, 'Kiểu tay: ' + lastPreset); };
  $('h2BakeClip').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip'); const side = $('h2Side').value, o = presetOpts();
    clipEdit((s2, anim) => { const r = K.bakePresetToClip(s2, anim, side, lastPreset, o); showRes(r, `Đã áp kiểu ${presetLabel()} vào ${anim.n} frame`); }, 'Kiểu tay cả clip: ' + lastPreset); };
  $('h2Mirror').onclick = () => { const sc = needAnim(); if (!sc) return; const from = $('h2Side').value === 'R' ? 'R' : 'L';
    A.quickEdit(p => { const r = K.mirrorHand(p, from); showRes(r, `Đã gương tay ${from === 'L' ? 'trái → phải' : 'phải → trái'} (kiểu ${presetLabel()})`); return r.joints.length ? r.joints : sc.joints; }, 'Gương tay'); };
  $('h2CurlApply').onclick = () => { const sc = needAnim(); if (!sc) return; const side = $('h2Side').value, fn = $('h2Finger').value;
    const fracs = [val('h2C0') / 100, val('h2C1') / 100, val('h2C2') / 100];
    A.quickEdit(p => { const r = K.setCurl(p, side, fn, fracs, { spread: val('h2Spread') / 100 }); showRes(r, `Ngón ${fn === 'all' ? 'tất cả' : fn}: cong ${fracs.map(f => Math.round(f * 100)).join('/')}%`); return r.joints.length ? r.joints : sc.joints; }, 'Cong ngón từng đốt'); };
  $('h2SpreadApply').onclick = () => { const sc = needAnim(); if (!sc) return; const side = $('h2Side').value, sp = val('h2Spread') / 100;
    A.quickEdit(p => { const r = K.setSpread(p, side, sp); showRes(r, `Xoè ngón ${(sp * 100).toFixed(0)}%`); return r.joints.length ? r.joints : sc.joints; }, 'Xoè ngón'); };
  $('h2Bake').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    clipEdit((s2, anim) => { const r = K.bakeToClip(s2, anim, {}); showRes(r, `Đã nướng kiểu tay đang chọn vào ${anim.n} frame (FK)`); }, 'Nướng tay → FK'); };
  $('h2ExpCheck').onclick = () => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    try { const r = K.exportCheck(sc, S.anim, { preset: lastPreset, side: $('h2Side').value === 'both' ? 'L' : $('h2Side').value });
      $('h2Out').innerHTML = r.ok
        ? `<span class="ok">Xuất BVH → đọc lại: góc ngón ${A.esc(r.preset)} khớp ±5° (lệch tối đa ${r.maxErrDeg}° · BVH ${(r.bvhBytes / 1024).toFixed(0)} KB · ${r.frames} frame)</span>`
        : `<span class="bad">Xuất BVH kiểm tra: lệch tối đa ${r.maxErrDeg != null ? r.maxErrDeg + '°' : '—'} — ${A.esc((r.missing || []).join('; ') || r.error || '')}</span>`;
      status(r.ok ? 'Xuất BVH kiểm tra: góc ngón khớp' : 'Xuất BVH kiểm tra: lệch góc ngón');
    } catch (e) { log('HAND2 lỗi:', e.message); status('Lỗi: ' + e.message); } };

  /* ---------- 2 · vung tay ---------- */
  const swingGo = withChest => { const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    const o = { mode: $('h2SwingMode').value, side: $('h2SwingSide').value, amp: val('h2Amp'), lag: val('h2Lag') / 100,
      flickAmp: val('h2Flick'), impact: val('h2Impact') / 100, chest: !!withChest };
    clipEdit((s2, anim) => { const r = K.armSwing(s2, anim, o);
      showRes(r, r.ok ? `Vung tay ${o.mode === 'loco' ? 'đi/chạy' : 'đánh'}: vung tối đa ${r.maxArmDeg}° · cổ tay trễ/vẩy tối đa ${r.maxWristDeg}° · ${r.flickFrames} frame vẩy${withChest ? ' · ngực xoắn tối đa ' + r.chestTwist + '°' : ''}` : ''); }, 'Vung tay ' + o.mode); };
  $('h2SwingGo').onclick = () => swingGo(false);
  $('h2Chest').onclick = () => swingGo(true);

  /* ---------- 3 · tự kiểm ---------- */
  $('h2SelfCheck').onclick = () => { const out = $('h2Out'); out.innerHTML = 'Đang chạy tự kiểm…';
    setTimeout(() => { try { const r = K.selfCheck();
        const rows = r.checks.map(c => `<tr><td>${c.st === 'PASS' ? '✅' : c.st === 'FAIL' ? '❌' : 'ℹ️'}</td><td>${A.esc(c.name)}</td><td>${A.esc(String(c.value))}</td><td>${A.esc(c.detail || '')}</td></tr>`).join('');
        out.innerHTML = `<b>Tự kiểm tay mở rộng: ${r.pass} PASS / ${r.fail} FAIL</b><table class="iktab"><tr><th></th><th>Ca kiểm</th><th>Kết quả</th><th>Chi tiết</th></tr>${rows}</table>`;
        status(`Tự kiểm tay mở rộng: ${r.pass} PASS / ${r.fail} FAIL`);
      } catch (e) { out.innerHTML = 'Lỗi tự kiểm: ' + A.esc(e.message); log('HAND2 lỗi:', e.message); } }, 30); };

  /* ---------- cập nhật khi đổi rig ---------- */
  function refreshAvail() { const sc = TS(); if (!sc || !IK) return;
    const d = IK.describe(sc), lines = IK.missingLines(sc);
    $('h2Avail').innerHTML = (d.fingerCount ? `Ngón: trái ${d.fingers.L.join(', ') || '—'} · phải ${d.fingers.R.join(', ') || '—'}` : 'Rig này KHÔNG có xương ngón tay') +
      (lines.length ? '<br>' + lines.map(A.esc).join('<br>') : ''); }
  S.onTarget.push(() => { try { refreshAvail(); } catch (e) { log('HAND2 lỗi: ' + e.message); } });
  if (TS()) refreshAvail();
})();
