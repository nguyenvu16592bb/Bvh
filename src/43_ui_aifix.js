/* 43_ui_aifix.js — giao diện “Sửa lỗi Auto-Rig Gen AI” (Đội J)
   Tạo tab + pane bằng JS (không sửa shell), mẫu theo 35_ui_rigcheck.js.
   Logic ở 42_aifix.js (window.BVHAPP.AIFIX). Chỉ chạy khi người dùng bấm nút. */
(() => {
  const A = window.BVHAPP; if (!A || !A.AIFIX) return;
  const S = A.S, FX = A.AIFIX, $ = id => document.getElementById(id);
  if ($('p-aifix')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;

  const btn = document.createElement('button');
  btn.dataset.t = 'aifix'; btn.textContent = 'Sửa lỗi Auto-Rig';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-aifix';
  pane.innerHTML = `
  <h3>🔧 Sửa lỗi Auto-Rig Gen AI</h3>
  <div class="note">Tự phát hiện 6 loại lỗi rig do AI tạo ra trên rig đang nạp (hòa thượng mẫu, rig chibi, rig vừa import GLB/FBX): khớp lệch trục · roll xương sai · xoắn cổ tay/cẳng tay · chuỗi xương đứt · thiếu khớp · weight rò. Chỉ sửa khi bạn bấm nút — không tự sửa lúc tải trang. Thiếu khớp thì <b>không tự bịa xương</b>, chỉ đề xuất thêm theo mẫu preset.</div>
  <div class="row"><button class="btn big" id="afxDetect">🔍 Phát hiện lỗi rig</button><button class="btn big ok" id="afxFixAll">🔧 Sửa hết</button><button class="btn sec" id="afxUndo">↶ Hoàn tác sửa</button><button class="btn sec" id="afxRecheck">🔁 Chạy lại kiểm tra</button></div>
  <div class="row"><label>Lọc</label><select id="afxFilter"><option value="">Tất cả</option><option value="FAIL">FAIL</option><option value="WARN">WARN</option><option value="axis">Lệch trục</option><option value="roll">Roll sai</option><option value="twist">Xoắn</option><option value="broken">Chuỗi đứt</option><option value="missing">Thiếu khớp</option><option value="leak">Weight rò</option></select><span class="mono" id="afxScore"></span></div>
  <div class="score" id="afxSummary">Chưa chạy phát hiện lỗi.</div>
  <div style="max-height:360px;overflow:auto"><table id="afxTable"></table></div>
  <h3>Kết quả sửa</h3>
  <div class="note mono" id="afxLog" style="white-space:pre-wrap">—</div>
  <h3>Điểm trước / sau</h3>
  <div class="note mono" id="afxChecks">Chưa chạy “Chạy lại kiểm tra”.</div>`;
  tabs.parentNode.appendChild(pane);

  let cur = null; // kết quả detect gần nhất
  const sevBadge = s => `<span class="st ${s === 'FAIL' ? 'FAIL' : 'WARN'}" style="background:${s === 'FAIL' ? '#ff6b6b' : 'var(--warn)'};color:${s === 'FAIL' ? '#fff' : '#3a2a00'}">${s}</span>`;
  function render() {
    const f = $('afxFilter').value;
    if (!cur) { $('afxTable').innerHTML = ''; $('afxSummary').textContent = 'Chưa chạy phát hiện lỗi.'; $('afxScore').textContent = ''; return; }
    const list = cur.issues.filter(i => !f || i.sev === f || i.type === f);
    $('afxSummary').innerHTML = `<b>${esc(cur.summary)}</b> · điểm rig ${cur.score}/100 · ${Object.entries(cur.counts).filter(([, n]) => n).map(([t, n]) => esc(FX.TYPE_VI[t]) + ' ' + n).join(' · ')}`;
    $('afxScore').textContent = (S.target ? S.target.name : '') + ' · ' + cur.issues.length + ' lỗi';
    $('afxTable').innerHTML = '<tr><th>Mức</th><th>Lỗi</th><th>Khớp</th><th>Trước</th><th>Cách sửa</th><th></th></tr>' + (list.length ? list.map(i =>
      `<tr><td>${sevBadge(i.sev)}</td><td><b>${esc(FX.TYPE_VI[i.type])}</b><br><small>${esc(i.detail)}</small>${i.suggestion ? `<br><small>💡 ${esc(i.suggestion)}</small>` : ''}<br><small class="mono">${esc(i.threshold)}</small></td>` +
      `<td>${esc(i.name)}</td><td class="mono">${esc(i.valueText)}</td><td><small>${esc(i.fixLabel)}</small></td>` +
      `<td>${i.fixable ? `<button class="btn sec" data-fix="${esc(i.id)}">Sửa</button>` : '<span class="mono">chỉ đề xuất</span>'}</td></tr>`).join('')
      : '<tr><td colspan="6">Không còn lỗi nào ở bộ lọc này. 🎉</td></tr>');
  }
  function logLine(s) { const el = $('afxLog'); el.textContent = (el.textContent === '—' ? '' : el.textContent + '\n') + s; A.log('AIFIX: ' + s); }
  function needTarget() { if (!S.target) { $('afxSummary').textContent = 'Chưa có rig đang nạp — mở hòa thượng mẫu hoặc import GLB/FBX trước.'; return false; } return true; }

  $('afxDetect').onclick = () => { if (!needTarget()) return;
    try { cur = FX.detect(S.target); render(); logLine('Phát hiện: ' + cur.summary + ' · điểm rig ' + cur.score + '/100'); }
    catch (e) { $('afxSummary').textContent = 'Lỗi phát hiện: ' + e.message; } };
  $('afxFixAll').onclick = () => { if (!needTarget()) return;
    try { if (!cur || cur.sc !== S.target) cur = FX.detect(S.target);
      const before = FX.runChecks(S.target);
      const r = FX.fixAll(S.target);
      cur = r.after; render();
      r.results.forEach(x => logLine('• ' + x.joint + ': ' + x.before + ' → ' + x.after + ' — ' + x.detail));
      if (r.skipped) logLine('• ' + r.skipped + ' lỗi thiếu khớp: không tự bịa xương — xem gợi ý trong bảng.');
      logLine(r.detail);
      const after = FX.runChecks(S.target);
      $('afxChecks').textContent = 'TRƯỚC SỬA — ' + before.summary + '\nSAU SỬA — ' + after.summary +
        '\nĐiểm rig AIFIX: ' + before.aifixScore + ' → ' + after.aifixScore + ' · lỗi: ' + before.issues + ' → ' + after.issues +
        (before.rigtest && after.rigtest && before.rigtest.score != null ? '\nBộ test Rig 3DLabTools: ' + before.rigtest.score + ' → ' + after.rigtest.score + ' (' + after.rigtest.pass + ' PASS / ' + after.rigtest.warn + ' WARN / ' + after.rigtest.fail + ' FAIL)' : '') +
        (before.arms && after.arms && before.arms.score != null ? '\nĐiểm tay ARMS: ' + before.arms.score + ' → ' + after.arms.score : '');
    } catch (e) { $('afxSummary').textContent = 'Lỗi sửa: ' + e.message; } };
  $('afxUndo').onclick = () => { try { const r = FX.undo(); logLine(r.detail);
      if (r.ok && S.target) { cur = FX.detect(S.target); render(); } else $('afxSummary').textContent = r.detail; }
    catch (e) { $('afxSummary').textContent = 'Lỗi hoàn tác: ' + e.message; } };
  $('afxRecheck').onclick = () => { if (!needTarget()) return;
    try { const r = FX.runChecks(S.target); cur = FX.last; render();
      $('afxChecks').textContent = r.summary + '\n' + (r.rigtest && r.rigtest.score != null ? 'Bộ test Rig 3DLabTools: ' + r.rigtest.score + ' (' + r.rigtest.pass + ' PASS / ' + r.rigtest.warn + ' WARN / ' + r.rigtest.fail + ' FAIL)\n' : '') +
        (r.arms && r.arms.score != null ? 'Điểm tay ARMS: ' + r.arms.score + ' (' + r.arms.pass + ' PASS / ' + r.arms.warn + ' WARN / ' + r.arms.fail + ' FAIL)\n' : '') +
        (r.parts ? 'Weight rò (PARTS): ' + r.parts.leaks + ' đỉnh' : '');
      logLine('Chạy lại kiểm tra: ' + r.summary); }
    catch (e) { $('afxChecks').textContent = 'Lỗi kiểm tra: ' + e.message; } };
  $('afxFilter').onchange = render;
  $('afxTable').addEventListener('click', e => { const b = e.target.closest('button[data-fix]'); if (!b) return;
    try { const r = FX.fixOne(b.dataset.fix, S.target);
      logLine('• ' + (r.joint || r.id) + ': ' + (r.before || '') + ' → ' + (r.after || '') + ' — ' + r.detail);
      if (S.target) { cur = FX.detect(S.target); render(); } }
    catch (err) { logLine('Sửa lỗi thất bại: ' + err.message); } });
  // đổi rig → xoá kết quả cũ (tránh sửa nhầm rig khác)
  if (S.onTarget) S.onTarget.push(() => { cur = null; $('afxSummary').textContent = 'Đã đổi rig — bấm "Phát hiện lỗi rig" để kiểm tra rig mới.'; $('afxTable').innerHTML = ''; $('afxScore').textContent = ''; });
  // Ctrl+Z hoàn tác sửa khi đang ở tab này (không đè hoàn tác tư thế của tab khác khi có focus nhập liệu)
  document.addEventListener('keydown', e => { if (!$('p-aifix') || !$('p-aifix').classList.contains('on')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.target.matches('input,textarea,select')) { e.preventDefault(); $('afxUndo').click(); } });
})();
