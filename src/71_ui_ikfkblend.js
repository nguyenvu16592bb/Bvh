"use strict";
/* ===================================================================================
   71_ui_ikfkblend.js — giao diện tab 8 · IK/FK Blend + Snap + Bake (Đội D, v9)
   IIFE, append panel vào #p-pose lúc khởi tạo (KHÔNG sửa shell, theo mẫu audit
   §3.3: guard đầu file, tiền tố id riêng ib*, sửa clip qua snapshot + A.U.undo).
   Panel "IK/FK Blend + Snap + Bake": công tắc tổng IK + Use_CTRL, thanh trượt
   blend từng chi 0–100% (+ ô số %), snap IK→FK / FK→IK từng chi + tất cả
   (hiện sai số mm), bake IK→FK (tiến trình % + bước + ETA + hủy), sai số bake,
   công tắc "Tự bake trước khi xuất" (mặc định BẬT), nút "Bake trước khi xuất ngay".
   Nhãn tiếng Việt, nút/slider đủ lớn để dùng trên điện thoại, tương thích
   Chrome cũ (không dùng optional chaining / toán tử ?? trong file này).
   LƯU Ý: panel này CHỈ gọi IKFKBLEND (70) + API công khai đã có (A.quickEdit /
   POSE.snapshot / S.preExport / S.hooks). Việc nối hook phát lại + bake-trước-
   xuất vào tick()/makeBVH/makeGLB/makeFBX đã có sẵn qua S.hooks / S.preExport
   (12_ui.js) — xem INTEGRATION-NEEDED trong báo cáo Đội D nếu S chưa sẵn sàng.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-pose') || !A.IKFKBLEND) return;
  const K = A.IKFKBLEND, TS = () => S.target, TI = () => S.targetItem;
  const log = A.log, status = A.status, val = id => +$(id).value;
  const frameK = () => A.frameK ? A.frameK() : (S.anim ? Math.round(Math.min(S.frame, S.anim.n - 1)) : 0);
  const fmtMm = e => (e == null ? '—' : (+e).toFixed(3) + ' mm');
  const needSc = () => { const sc = TS(); if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const CHAINS = [
    { key: 'armL', label: 'Tay trái' },
    { key: 'armR', label: 'Tay phải' },
    { key: 'legL', label: 'Chân trái' },
    { key: 'legR', label: 'Chân phải' },
    { key: 'spine', label: 'Cột sống' },
  ];

  /* ---------- dựng panel ---------- */
  const box = document.createElement('div');
  box.id = 'ibbox';
  box.innerHTML =
  '<details class="sec" open><summary>IK/FK Blend + Snap + Bake</summary><div>' +
    '<div class="note">Một công tắc tổng IK cho mọi hệ (tab 8 · IKFK2 · IKFK3 · CTRL2). Tắt IK = về FK thuần, bật lại giữ nguyên blend từng chi. Snap đo sai số thật (chuẩn ≤ 0,5 mm). Bake nướng IK sống về FK thuần rồi mới xuất (chuẩn sai số 0,0 mm).</div>' +
    '<div class="row"><label><input type="checkbox" id="ibMaster" checked> IK tổng (IK_FK)</label>' +
    '<label><input type="checkbox" id="ibUseCtrl" checked> Dùng control rig (Use_CTRL)</label></div>' +
    '<div class="row"><label><input type="checkbox" id="ibHook" checked> Áp IK sống lúc phát lại</label>' +
    '<label><input type="checkbox" id="ibAutoBake" checked> Tự bake trước khi xuất</label></div>' +
    '<div id="ibSliders"></div>' +
    '<div class="btns">' +
      '<button class="btn sec" id="ibSnapAllIKFK">Snap tất cả: FK ← IK</button>' +
      '<button class="btn sec" id="ibSnapAllFKIK">Snap tất cả: IK ← FK</button>' +
    '</div>' +
    '<div class="note" id="ibSnapOut">Chưa snap lần nào. Bấm snap từng chi hoặc tất cả để đo sai số (mm).</div>' +
    '<div class="btns">' +
      '<button class="btn sec" id="ibBake">Bake IK → FK (cả clip)</button>' +
      '<button class="btn sec" id="ibBakeNow">Bake trước khi xuất ngay</button>' +
      '<button class="btn sec" id="ibBakeCancel" disabled>Hủy bake</button>' +
    '</div>' +
    '<div class="row"><div id="ibProgWrap" style="flex:1"><div id="ibProg" style="height:10px;background:#223;border-radius:5px;width:0%"></div></div><span class="mono" id="ibProgPct">0%</span></div>' +
    '<div class="note" id="ibBakeStep">Chưa bake. Bake dài có thanh tiến trình + ETA + nút hủy.</div>' +
    '<div class="note" id="ibBakeOut">Chưa có kết quả bake.</div>' +
    '<div class="btns"><button class="btn sec" id="ibSelfCheck">Tự kiểm IK/FK Blend (rig đang nạp)</button></div>' +
    '<div class="note" id="ibCheckOut">Tự kiểm: master OFF/ON, đồng bộ blend, snap 2 chiều, bake clip mẫu 31 frame.</div>' +
  '</div></details>';
  $('p-pose').appendChild(box);

  /* thanh trượt từng chi: range + ô số % + nút snap 2 chiều */
  const sl = $('ibSliders');
  sl.innerHTML = CHAINS.map(c =>
    '<div class="row"><label style="min-width:76px">' + c.label + '</label>' +
    '<input type="range" id="ibB_' + c.key + '" min="0" max="100" step="1" value="100" style="flex:1;min-height:28px">' +
    '<input type="number" id="ibB_' + c.key + 'N" min="0" max="100" step="1" value="100" style="max-width:64px">' +
    '<span class="mono" id="ibB_' + c.key + 'P">100%</span></div>' +
    '<div class="btns"><button class="btn sec" data-snap="ikfk" data-k="' + c.key + '">Snap ' + c.label + ': FK ← IK</button>' +
    '<button class="btn sec" data-snap="fkik" data-k="' + c.key + '">Snap ' + c.label + ': IK ← FK</button></div>'
  ).join('');

  function setSlider(key, pct) {
    const r = $('ibB_' + key), n = $('ibB_' + key + 'N'), p = $('ibB_' + key + 'P');
    if (!r) return;
    r.value = pct; n.value = pct; p.textContent = pct + '%';
    r.disabled = !K.st(TS()).master; n.disabled = !K.st(TS()).master;
  }
  function refreshSliders() {
    const sc = TS(); if (!sc) return;
    let g;
    try { g = K.getBlend(sc); } catch (e) { return; }
    if (!g.ok) return;
    $('ibMaster').checked = !!g.master;
    $('ibUseCtrl').checked = !!g.useCtrl;
    $('ibAutoBake').checked = !!K.st(sc).autoBakeBeforeExport;
    for (const c of CHAINS) setSlider(c.key, Math.round((g.blends[c.key] != null ? g.blends[c.key] : 1) * 100));
    const hs = K.playbackHookStatus(sc);
    $('ibHook').checked = hs.installed;
    if (g.mismatches && g.mismatches.length) $('ibSnapOut').textContent = 'Cảnh báo: blend đang lệch giữa các hệ — ' + g.mismatches.join('; ');
  }
  for (const c of CHAINS) {
    const r = $('ibB_' + c.key), n = $('ibB_' + c.key + 'N');
    r.addEventListener('input', () => { n.value = r.value; $('ibB_' + c.key + 'P').textContent = r.value + '%'; });
    r.addEventListener('change', () => {
      const sc = needSc(); if (!sc) return;
      const res = K.setBlend(sc, c.key, (+r.value) / 100);
      if (!res.ok) { status('Thiếu: ' + (res.missing || []).join(' · ')); return; }
      status(c.label + ': FK ↔ IK ' + r.value + '%' + (res.applied ? '' : ' (IK tổng đang TẮT — chỉ lưu, chưa áp)'));
    });
    n.addEventListener('change', () => { r.value = n.value; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); });
  }

  /* ---------- công tắc tổng ---------- */
  $('ibMaster').onchange = () => {
    const sc = needSc(); if (!sc) return;
    const r = K.setMaster(sc, $('ibMaster').checked);
    if (!r.ok) { status('Thiếu: ' + (r.missing || []).join(' · ')); $('ibMaster').checked = ! $('ibMaster').checked; return; }
    for (const c of CHAINS) { const dis = !$('ibMaster').checked; $('ibB_' + c.key).disabled = dis; $('ibB_' + c.key + 'N').disabled = dis; }
    status(r.master ? 'IK tổng BẬT — blend từng chi đã áp lại' : 'IK tổng TẮT — mọi IK sống tắt, về FK thuần');
    log('IKFKBLEND master: ' + (r.master ? 'BẬT' : 'TẮT'));
  };
  $('ibUseCtrl').onchange = () => {
    const sc = needSc(); if (!sc) return;
    const r = K.setUseCtrl(sc, $('ibUseCtrl').checked);
    if (!r.ok) { status('Thiếu: ' + (r.missing || []).join(' · ')); return; }
    status(r.note);
  };
  $('ibHook').onchange = () => {
    const sc = needSc(); if (!sc) return;
    let r;
    if ($('ibHook').checked) r = K.installPlaybackHooks(sc);
    else r = K.removePlaybackHooks(sc);
    if (!r.ok) { status('Hook phát lại chưa nối được: ' + (r.missing || []).join(' · ')); $('ibHook').checked = !$('ibHook').checked; return; }
    status(r.note);
  };
  $('ibAutoBake').onchange = () => {
    const sc = needSc(); if (!sc) return;
    K.setAutoBakeBeforeExport(sc, $('ibAutoBake').checked);
    let r;
    if ($('ibAutoBake').checked) r = K.installPreExportHook(sc);
    else r = K.removePreExportHook(sc);
    if (r && !r.ok) { status('Hook bake-trước-xuất chưa nối được: ' + (r.missing || []).join(' · ')); return; }
    status($('ibAutoBake').checked ? 'Đã BẬT tự bake trước khi xuất (BVH/FBX/GLB)' : 'Đã TẮT tự bake trước khi xuất — xuất clip nguyên trạng');
  };

  /* ---------- snap ---------- */
  function showSnap(r, label) {
    if (!r.ok) { $('ibSnapOut').textContent = label + ': thiếu — ' + (r.missing || []).join(' · '); status('Snap thiếu: ' + (r.missing || []).join(' · ')); return; }
    if (r.per) {
      const lines = Object.keys(r.per).map(k => {
        const x = r.per[k];
        return k + ': ' + (x.ok ? fmtMm(x.errorMm) + (x.errorMm <= 0.5 ? ' ✓' : ' ✗ >0,5 mm') : 'thiếu (' + (x.missing || []).join('; ') + ')');
      });
      $('ibSnapOut').textContent = label + ' — sai số lớn nhất ' + fmtMm(r.maxErrorMm) + (r.pass ? ' ✓ đạt ≤0,5 mm' : ' ✗ chưa đạt 0,5 mm') + ' · ' + lines.join(' · ');
      status(label + ': sai số lớn nhất ' + fmtMm(r.maxErrorMm));
    } else {
      $('ibSnapOut').textContent = label + ' ' + r.key + ': sai số ' + fmtMm(r.errorMm) + (r.pass ? ' ✓ đạt ≤0,5 mm' : ' ✗ chưa đạt 0,5 mm') +
        (r.errorRestMm != null ? ' · (áp lên pose nghỉ: ' + fmtMm(r.errorRestMm) + ')' : '') +
        (r.placeErrMm != null ? ' · đặt đích lệch ' + fmtMm(r.placeErrMm) : '');
      status(label + ' ' + r.key + ': ' + fmtMm(r.errorMm));
    }
    log('IKFKBLEND snap: ' + $('ibSnapOut').textContent);
  }
  sl.addEventListener('click', e => {
    const b = e.target.closest('[data-snap]'); if (!b) return;
    const sc = needSc(); if (!sc || !S.anim) { status('Chưa có clip'); return; }
    const key = b.dataset.k, dir = b.dataset.snap;
    const r = dir === 'ikfk' ? K.snapIKtoFKFrame(sc, S.anim, frameK(), key) : K.snapFKtoIKFrame(sc, S.anim, frameK(), key);
    showSnap(r, dir === 'ikfk' ? 'Snap FK ← IK' : 'Snap IK ← FK');
  });
  $('ibSnapAllIKFK').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) { status('Chưa có clip'); return; }
    showSnap(K.snapAllFrames(sc, S.anim, frameK(), 'ikToFk'), 'Snap tất cả FK ← IK');
  };
  $('ibSnapAllFKIK').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) { status('Chưa có clip'); return; }
    showSnap(K.snapAllFrames(sc, S.anim, frameK(), 'fkToIk'), 'Snap tất cả IK ← FK');
  };

  /* ---------- bake ---------- */
  let bakeCancel = null;
  function bakeDone(r, label) {
    $('ibBakeCancel').disabled = true; bakeCancel = null;
    $('ibProg').style.width = r.ok ? '100%' : '0%';
    $('ibProgPct').textContent = r.ok ? '100%' : '0%';
    if (r.cancelled) { $('ibBakeStep').textContent = 'Đã hủy bake ở frame ' + r.framesDone + '/' + r.frames + ' — clip đã khôi phục về trước bake.'; $('ibBakeOut').textContent = 'Bake đã hủy, clip không đổi.'; status('Đã hủy bake — clip đã khôi phục'); return; }
    if (!r.ok) { $('ibBakeOut').textContent = label + ' lỗi: ' + (r.missing || []).join(' · '); status('Bake lỗi: ' + (r.missing || []).join(' · ')); return; }
    if (r.skipped) { $('ibBakeStep').textContent = label + ': ' + (r.note || 'không có gì để bake'); $('ibBakeOut').textContent = 'Không bake frame nào — ' + (r.note || ''); status(label + ': không có IK sống để bake'); return; }
    $('ibBakeStep').textContent = label + ' xong ' + r.frames + ' frame' + (r.ms != null ? ' trong ' + r.ms + ' ms' : '') + '.';
    $('ibBakeOut').textContent = 'Sai số bake tối đa ' + fmtMm(r.errorMm) + ' (trung bình ' + fmtMm(r.meanErrorMm) + ', frame tệ nhất ' + r.worstFrame + ')' +
      (r.pass ? ' ✓ đạt chuẩn 0,0 mm' : ' ✗ chưa đạt 0,0 mm') + ' · nguồn IK đã nướng: ' + ((r.sources || []).join(', ') || 'không rõ');
    status(label + ': ' + r.frames + ' frame · sai số tối đa ' + fmtMm(r.errorMm));
    log('IKFKBLEND bake: ' + $('ibBakeOut').textContent);
  }
  $('ibBake').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) { status('Chưa có clip'); return; }
    if (bakeCancel) return status('Đang bake — bấm Hủy để dừng');
    /* hoàn tác: chụp snapshot trước bake, đẩy vào A.U.undo như clipEdit (27/55) */
    let snap = null;
    try { snap = POSE.snapshot(S.anim, sc.joints); } catch (e) { snap = null; }
    bakeCancel = { cancelled: false };
    $('ibBakeCancel').disabled = false;
    $('ibProg').style.width = '0%'; $('ibProgPct').textContent = '0%';
    $('ibBakeStep').textContent = 'Đang nướng IK → FK…';
    const etaFmt = ms => ms == null ? '—' : (ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(1) + ' s');
    K.bakeToFKAsync(sc, S.anim, {
      cancelled: bakeCancel,
      onProgress: p => {
        $('ibProg').style.width = p.pct + '%';
        $('ibProgPct').textContent = p.pct + '%';
        $('ibBakeStep').textContent = p.step + ' · còn khoảng ' + etaFmt(p.etaMs);
      },
    }).then(r => {
      if (r.ok && snap) {
        try { A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++; } catch (e) { /* undo lỗi thì vẫn báo bake xong */ }
      }
      bakeDone(r, 'Bake IK → FK');
    });
  };
  $('ibBakeCancel').onclick = () => { if (bakeCancel) bakeCancel.cancelled = true; $('ibBakeStep').textContent = 'Đang hủy bake…'; };
  $('ibBakeNow').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) { status('Chưa có clip'); return; }
    let snap = null;
    try { snap = POSE.snapshot(S.anim, sc.joints); } catch (e) { snap = null; }
    const r = K.preExportBake(sc, S.anim);
    if (r.ok && !r.skipped && snap) {
      try { A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++; } catch (e) { /* bỏ qua */ }
    }
    bakeDone(r, 'Bake trước khi xuất ngay');
  };

  /* ---------- tự kiểm ---------- */
  $('ibSelfCheck').onclick = () => {
    const sc = needSc(); if (!sc) return;
    $('ibCheckOut').textContent = 'Đang chạy tự kiểm IKFKBLEND…';
    setTimeout(() => {
      try {
        const r = K.selfCheck(sc);
        $('ibCheckOut').innerHTML = '<b>Tự kiểm IKFKBLEND: ' + r.pass + ' PASS / ' + r.fail + ' FAIL</b><br>' +
          r.checks.map(c => '<span>' + c.st + '</span> ' + A.esc(c.name) + ' — ' + A.esc(c.value) + (c.detail ? ' <i>' + A.esc(c.detail) + '</i>' : '')).join('<br>');
        status('Tự kiểm IKFKBLEND: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
        log('IKFKBLEND selfCheck: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
      } catch (e) { $('ibCheckOut').textContent = 'Tự kiểm lỗi: ' + e.message; }
    }, 30);
  };

  /* ---------- khởi tạo + cập nhật khi đổi rig ---------- */
  function initForRig() {
    const sc = TS(); if (!sc) return;
    refreshSliders();
    /* mặc định: hook phát lại + tự bake trước khi xuất đều BẬT */
    const h = K.installPlaybackHooks(sc);
    if (!h.ok) $('ibHook').checked = false;
    const pe = K.installPreExportHook(sc);
    if (!pe.ok) $('ibAutoBake').checked = K.st(sc).autoBakeBeforeExport;
    else K.setAutoBakeBeforeExport(sc, $('ibAutoBake').checked);
  }
  S.onTarget.push(() => { try { initForRig(); } catch (e) { log('IKFKBLEND lỗi: ' + e.message); } });
  if (TS()) initForRig();
})();
