"use strict";
/* 35_ui_rigcheck.js — giao diện 2 tab (Đội F2), tạo tab + pane bằng JS, không sửa shell
   Tab 1 "Kiểm tra Rig": đúng trạng thái tool thật 3DLabTools — REVIEW / CHƯA CHẠY /
   CHƯA KIỂM TRA / Đang chờ / Hoàn thành; KHÔNG nhãn FAIL, KHÔNG trường T/A.
   Tab 2 "Bộ test Rig 3DLabTools": bộ test riêng của trang, ngữ nghĩa PASS / WARN /
   FAIL, kiểm T/A + đếm khớp + tên xương theo loại rig (Mixamo / Tripo).
   Mẫu theo 25_ui_bvhexport.js: IIFE chạy sau 12_ui.js, dùng A = window.BVHAPP. */
(() => {
  const A = window.BVHAPP; if (!A || !A.RIGCHECK) return;
  const S = A.S, RC = A.RIGCHECK, $ = id => document.getElementById(id);
  if ($('p-rigcheck') || $('p-rigtest')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const esc = A.esc;

  /* ============ Đội J (v8): CSS riêng của tab test, inject từ module này ============
     Không sửa shell. body.rt-test-on được bật/tắt khi pane #p-rigtest mở/đóng
     (MutationObserver ở cuối file). Desktop: nới cột kết quả 400 → 520px, viewport
     vẫn thấy bên trái. Mobile: viewport thu còn 40dvh + ẩn nhật ký để bảng kết
     quả cao hơn, chừa chỗ cho thanh nhanh cố định dưới cùng. */
  const rtStyle = document.createElement('style');
  rtStyle.id = 'rtVpStyle';
  rtStyle.textContent = `
#rtTable tr.rt-click{cursor:pointer}
#rtTable tr.rt-click td{min-height:44px;padding-top:10px;padding-bottom:10px}
#rtTable tr.rt-click:hover td{background:#1d2635}
#rtTable tr.rt-sel td{background:#1d2f4d;box-shadow:inset 3px 0 0 var(--acc)}
#rtVpImg{width:100%;display:block;border:1px solid var(--line);border-radius:9px;background:#1a1d23;min-height:120px}
@media (min-width:901px){body.rt-test-on main{grid-template-columns:minmax(0,1fr) 520px}}
@media (max-width:900px){
  body.rt-test-on .stage{height:40vh;height:40dvh}
  body.rt-test-on #log{display:none}
  body.rt-test-on #p-rigtest{padding-bottom:70px}
}`;
  document.head.appendChild(rtStyle);
  const SEV_BG = { CRITICAL: '#ff6b6b', HIGH: '#eda63e', MEDIUM: 'var(--warn)', LOW: '#8aa4ff' };
  const SEV_TXT = { CRITICAL: '#fff', HIGH: '#2a1d00', MEDIUM: '#3a2a00', LOW: '#12224d' };
  const sevBadge = s => `<span class="st" style="background:${SEV_BG[s] || '#888'};color:${SEV_TXT[s] || '#fff'}">${RC.SEV_VI[s] || s}</span>`;
  const stBadge = (t, ok) => `<span class="st" style="background:${ok ? 'var(--pass)' : 'var(--warn)'};color:${ok ? '#062' : '#3a2a00'}">${t}</span>`;

  const btnCheck = document.createElement('button');
  btnCheck.dataset.t = 'rigcheck'; btnCheck.textContent = 'Kiểm tra Rig';
  const btnTest = document.createElement('button');
  btnTest.dataset.t = 'rigtest'; btnTest.textContent = 'Bộ test Rig 3DLabTools';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btnCheck, helpBtn || null);
  tabs.insertBefore(btnTest, helpBtn || null);

  /* ================= TAB 1: KIỂM TRA RIG ================= */
  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-rigcheck';
  pane.innerHTML = `
  <h3>Kiểm tra Rig (kiểu 3DLabTools)</h3>
  <div class="note">Quy trình của tool thật: Character → Rig → Animation → Retarget → Export. Panel này dùng đúng trạng thái của tool thật (REVIEW / CHƯA CHẠY / CHƯA KIỂM TRA / Đang chờ / Hoàn thành). Vấn đề mức Cao/Nghiêm trọng chưa giải quyết thì chặn Retarget/Export; mục REVIEW cần bạn xác nhận bằng tay.</div>
  <div id="rcGate"></div>
  <h3>Quy trình 5 bước</h3>
  <div id="rcFlow"></div>
  <div class="note mono" id="rcOverall"></div>
  <h3>Chi tiết bộ xương</h3>
  <div id="rcDetail"></div>
  <h3>Ánh xạ ngữ nghĩa — 23 vai trò người</h3>
  <div class="note">Khớp đã khớp ghi chú “Matched by normalized humanoid semantic aliases.” Vai trò chưa giải quyết hiện “Missing”. Tool yêu cầu 23 vai trò nhưng chỉ liệt kê rõ 20 tên — 3 vai trò còn lại tool không hiện tên nên trang không tự bịa tên.</div>
  <div id="rcRoles" style="max-height:300px;overflow:auto"></div>
  <h3>Cây phân cấp xương</h3>
  <div class="row"><input type="text" id="rcTreeSearch" placeholder="Tìm xương… (vd: LeftArm)" style="flex:1"></div>
  <div id="rcTree" class="mono" style="max-height:260px;overflow:auto;white-space:pre-wrap"></div>
  <h3>Tạo bộ xương ứng viên</h3>
  <div id="rcAnatomy"></div>
  <div id="rcConf"></div>
  <div class="row"><label>Hồ sơ</label><select id="rcProfile" style="flex:1"></select></div>
  <div class="row"><button class="btn" id="rcMakeCandidate">Tạo bộ xương ứng viên</button></div>
  <div class="note" id="rcCandNote">Chất lượng bộ xương chỉ kiểm được sau khi tạo bộ xương ứng viên.</div>
  <h3>Validation</h3>
  <div class="row"><b>Chất lượng bộ xương: <span id="rcQuality">CHƯA KIỂM TRA</span></b></div>
  <div class="row"><button class="btn big" id="rcRunCheck" disabled>Chạy kiểm tra chất lượng</button></div>
  <div class="row"><label>Lọc mức độ</label><select id="rcFilter"><option value="">Tất cả</option><option value="CRITICAL">Nghiêm trọng</option><option value="HIGH">Cao</option><option value="MEDIUM">Trung bình</option><option value="LOW">Thấp</option></select><span class="mono" id="rcCounts"></span></div>
  <div id="rcIssues"></div>
  <div class="row"><button class="btn warn" id="rcConfirm" style="display:none">Tôi đã xem kết quả, cho tiếp tục</button></div>
  <h3>Chẩn đoán kỹ thuật</h3>
  <div id="rcDiag"></div>
  <h3>Độ phủ mapping nguồn → đích</h3>
  <div id="rcMap"></div>`;
  tabs.parentNode.appendChild(pane);

  /* ================= TAB 2: BỘ TEST RIG ================= */
  const pane2 = document.createElement('div');
  pane2.className = 'pane'; pane2.id = 'p-rigtest';
  pane2.innerHTML = `
  <h3>Bộ test Rig 3DLabTools</h3>
  <div class="note">Bộ test riêng của trang — ngữ nghĩa PASS / WARN / FAIL như bộ test trong trang (khác với panel “Kiểm tra Rig”). Nhận diện loại rig (Tripo hay Mixamo) rồi kiểm theo đúng đặc điểm từng loại: tên xương, số khớp, chuỗi xương, ngón tay, root motion, tư thế nghỉ T/A. Điểm tổng = (PASS + 0,5 × WARN) / tổng × 100.</div>
  <div id="rtGate"></div>
  <div class="row"><label>Loại rig</label><select id="rtType" style="flex:1"><option value="auto">Tự động nhận diện</option><option value="mixamo">Mixamo</option><option value="tripo">Tripo</option></select></div>
  <div class="row"><button class="btn big" id="rtRun">Chạy bộ test rig</button></div>
  <!-- Đội L (v8): chèn ngay sau hàng #rtRun -->
  <div class="row"><button class="btn sec" id="rtCap">📷 Chụp frame ở tư thế đang lỗi</button></div>
  <!-- Đội W (v8): chèn ngay sau hàng #rtCap -->
  <div class="row"><button class="btn sec" id="rtCapMulti">📷📷 Chụp 4 góc</button><button class="btn sec" id="rtCapSeq">🎞 Dãy frame quanh lỗi</button><button class="btn sec" id="rtCapAnn">⭕ Khoanh khớp lỗi</button></div>
  <div class="score" id="rtScore"></div>
  <h3>Nhân vật trên viewport</h3>
  <div class="note">Ảnh chụp viewport (tĩnh) — tự cập nhật mỗi lần chạy test, khi bấm vào một hàng lỗi/cảnh báo, hoặc bấm “Làm mới ảnh”. Đây KHÔNG phải viewport sống thứ hai: trang chỉ có một canvas WebGL (#gl); muốn xoay/phóng trực tiếp thì dùng viewport thật ở phía trên (mobile) / bên trái (desktop).</div>
  <img id="rtVpImg" alt="Ảnh chụp viewport: nhân vật đang kiểm tra">
  <div class="row"><button class="btn sec" id="rtVpRefresh">📷 Làm mới ảnh</button><button class="btn sec" id="rtVpWhole">Xem toàn thân</button></div>
  <div class="note mono" id="rtVpCap" style="white-space:normal">Chưa có ảnh — bấm “Chạy bộ test rig” hoặc “Làm mới ảnh”.</div>
  <div class="row"><label>Lọc</label><select id="rtFilter"><option value="">Tất cả</option><option value="PASS">PASS</option><option value="WARN">WARN</option><option value="FAIL">FAIL</option></select></div>
  <div style="max-height:340px;overflow:auto"><table id="rtTable"></table></div>
  <div id="rtFocus" class="note" style="display:none;white-space:normal"></div>
  <div class="row"><button class="btn sec" id="rtClearHi" style="display:none">✕ Xoá tô sáng khớp</button></div>
  <h3>So sánh Tripo ↔ Mixamo</h3>
  <div class="note">Bảng đối chiếu dùng 2 rig chuẩn của trang (preset Mixamo và preset Tripo) + độ phủ của rig đang nạp. Gợi ý map tên: bỏ/thêm tiền tố <span class="mono">mixamorig:</span> khi chuyển loại, giữ nút Armature làm gốc cho Tripo.</div>
  <div class="row"><button class="btn sec" id="rtCompare">So sánh Mixamo ↔ Tripo</button></div>
  <div id="rtCompareOut"></div>
  <h3>Gợi ý map tên xương Tripo ↔ Mixamo</h3>
  <div id="rtNameMap" style="max-height:280px;overflow:auto"></div>`;
  tabs.parentNode.appendChild(pane2);

  /* ================= hiển thị chung ================= */
  function gateBannerHTML(g) {
    if (!g.ran && !g.blocking.length && !g.reviews.length && !g.needsConfirm)
      return `<div class="note">Xuất vẫn chạy như cũ — ${esc(g.note)}. Mở tab này và chạy kiểm tra để bật cổng validation.</div>`;
    if (g.ok) return `<div class="note"><span class="ok">Cổng kiểm tra: MỞ</span> — ${esc(g.note)}.</div>`;
    if (g.blocking.length) return `<div class="note"><span class="bad">⛔ Cổng kiểm tra: CHẶN Retarget/Export</span> — ${g.blocking.length} vấn đề mức Cao/Nghiêm trọng chưa giải quyết. Xem danh sách vấn đề ở mục Validation bên dưới.</div>`;
    return `<div class="note">Cổng kiểm tra: chờ xác nhận — ${g.reviews.length} mục REVIEW. Bấm “Tôi đã xem kết quả, cho tiếp tục” để mở cổng.</div>`;
  }
  function refreshGate() {
    const g = RC.gate('all');
    $('rcGate').innerHTML = gateBannerHTML(g);
    $('rtGate').innerHTML = gateBannerHTML(g);
    const showConfirm = g.needsConfirm;
    $('rcConfirm').style.display = showConfirm ? '' : 'none';
  }
  function refreshFlow() {
    const w = RC.workflowStatus();
    $('rcFlow').innerHTML = w.steps.map(s => `<div class="row" style="justify-content:space-between"><span><b>${s.n} · ${s.name}</b> — ${esc(s.note)}</span>${stBadge(s.state, s.state === 'Hoàn thành')}</div>`).join('');
    $('rcOverall').innerHTML = `Trạng thái tổng: <b>${esc(w.overall)}</b> — ${esc(w.overallVi)}${w.candidate ? `<br>Ứng viên hiện tại: hồ sơ ${esc(w.candidate)}` : ''}`;
  }
  function refreshDetail() {
    const sc = S.target;
    if (!sc) { $('rcDetail').innerHTML = '<div class="note">Chưa nạp nhân vật — mở model ở tab 2 hoặc chờ nhân vật chuẩn tải xong.</div>'; $('rcRoles').innerHTML = ''; $('rcTree').innerHTML = ''; return; }
    let rep; try { rep = RC.report(sc); } catch (e) { $('rcDetail').innerHTML = '<div class="note">Không đọc được rig: ' + esc(e.message) + '</div>'; return; }
    const m = rep.mapping;
    const srcName = rep.source === 'candidate' ? 'candidate (bộ xương do trang tạo)' : rep.source === 'imported' ? 'imported (nhập từ file)' : 'none';
    const cand = RC.getCandidate();
    const profile = cand ? `Đã tạo ứng viên (${esc(cand.profile)})` : (rep.source === 'candidate' ? 'Đã nhập (hồ sơ trang tạo)' : 'Đã nhập');
    $('rcDetail').innerHTML = `<table>
      <tr><th>Nguồn</th><td>${esc(srcName)}</td><th>Hồ sơ</th><td>${profile}</td></tr>
      <tr><th>Bộ xương mục tiêu</th><td>${rep.targetReady && cand ? stBadge('SẴN SÀNG', true) : stBadge('Chưa sẵn sàng', false)}</td><th>Tương thích</th><td>${m.missing.length ? stBadge('REVIEW', false) : stBadge('Hoàn thành', true)}</td></tr>
      <tr><th>Ánh xạ ngữ nghĩa</th><td colspan="3">${m.missing.length ? stBadge('REVIEW', false) : stBadge('Hoàn thành', true)} ${m.matchedCount}/23 vai trò</td></tr>
      <tr><th>Lưới có skin</th><td>${rep.skin.skinnedMeshes} / ${sc.meshes.length} mesh</td><th>Khớp đang dùng</th><td>${rep.joints} khớp</td></tr>
      <tr><th>Bộ xương gốc</th><td colspan="3">Được giữ nguyên (xương + trọng số không đổi) — panel này không sửa rig gốc.</td></tr>
      <tr><th>Chiều cao</th><td>${rep.height} m</td><th>Ngón tay / khớp End</th><td>${rep.fingers} xương ngón · ${rep.ends} khớp End</td></tr></table>`;
    $('rcRoles').innerHTML = `<table><tr><th>Vai trò</th><th>Xương khớp</th><th>Trạng thái</th></tr>` +
      m.matched.map(x => `<tr><td>${esc(x.label)}<br><small>${esc(x.vi)}</small></td><td class="mono">${esc(x.bone)}<br><small>${esc(x.note)}</small></td><td>${stBadge('Đã khớp', true)}</td></tr>`).join('') +
      m.missing.map(x => `<tr><td>${esc(x.label)}<br><small>${esc(x.vi)}</small></td><td>—</td><td><span class="st" style="background:var(--fail);color:#fff">Missing</span></td></tr>`).join('') +
      m.unknown.map(x => `<tr><td>${esc(x.label)}<br><small>${esc(x.vi)}</small></td><td>—</td><td><span class="st INFO">Chưa xác định</span></td></tr>`).join('') + '</table>';
    renderTree();
  }
  function renderTree() {
    const sc = S.target; if (!sc) { $('rcTree').innerHTML = ''; return; }
    const q = ($('rcTreeSearch').value || '').trim().toLowerCase();
    const rows = RC.treeRows(sc);
    const lines = rows.filter(r => !q || r.name.toLowerCase().includes(q))
      .map(r => `${r.orphan ? '⚠ ' : ''}${'  '.repeat(Math.min(r.depth, 12))}${r.isJoint ? '● ' : '○ '}${r.name}${r.role ? `  ← ${r.role}` : ''}`);
    $('rcTree').textContent = lines.length ? lines.join('\n') : 'Không tìm thấy xương nào khớp.';
  }
  const CONF_METHOD = { Torso: 'đáy chậu + bề rộng thân từ mesh', Spine: 'vai trò spine/chest', Shoulders: 'vai trò vai / hình học tay', Arms: 'vai trò cánh tay', Elbows: 'vai trò cẳng tay', Wrists: 'vai trò bàn tay', Hands: 'xương ngón tay (không có → 3%)', Pelvis: 'vai trò hông / đáy chậu', Legs: 'vai trò đùi', Knees: 'vai trò cẳng chân', Ankles: 'vai trò bàn chân', Feet: 'vai trò bàn chân + ngón chân', Fingers: 'số xương ngón / 15', Toes: 'vai trò ngón chân' };
  function refreshAnatomy() {
    const sc = S.target;
    if (!sc) { $('rcAnatomy').innerHTML = ''; $('rcConf').innerHTML = ''; return; }
    let an; try { an = RC.detectAnatomy(sc); } catch (e) { $('rcAnatomy').innerHTML = '<div class="note">Không phát hiện được giải phẫu: ' + esc(e.message) + '</div>'; return; }
    $('rcAnatomy').innerHTML = `<div class="note">Giải phẫu phát hiện được: <b>${esc(an.label)}</b>${an.detected ? ' · Evidence: ' + an.evidence.join(', ') : ''}<br>Hồ sơ khuyến nghị: <b>${esc(an.recommendedProfile)}</b> xương.${an.notes.length ? '<br>' + an.notes.map(esc).join('<br>') : ''}</div>`;
    $('rcConf').innerHTML = `<table><tr><th>Bộ phận</th><th>Mẫu chuẩn (%)</th><th>Đo trên rig (%)</th><th>Cách đo</th></tr>` +
      Object.keys(RC.SAMPLE_CONFIDENCE).map(p => `<tr><td>${p}</td><td class="mono">${RC.SAMPLE_CONFIDENCE[p]}</td><td class="mono"><b>${an.confidence[p]}</b></td><td><small>${esc(CONF_METHOD[p] || '')}</small></td></tr>`).join('') + '</table>' +
      `<div class="note">Cột “Mẫu chuẩn” là mức đo trên nhân vật Dungeon Human của tool thật; cột “Đo trên rig” tính bằng cách đo ở trên (vai trò + hình học mesh).</div>`;
    const sel = $('rcProfile');
    if (!sel.options.length) sel.innerHTML = RC.PROFILES.map(p => `<option value="${p.label} ${p.bones}">${p.label} — ${p.bones} xương</option>`).join('');
    sel.value = an.recommendedProfile;
    const cand = RC.getCandidate();
    $('rcRunCheck').disabled = !cand;
    $('rcCandNote').textContent = cand ? `Đã tạo ứng viên (hồ sơ ${cand.profile}) — có thể chạy kiểm tra chất lượng.` : 'Chất lượng bộ xương chỉ kiểm được sau khi tạo bộ xương ứng viên.';
  }
  function refreshValidation() {
    const q = RC.qualityState();
    $('rcQuality').textContent = q.state + (q.note ? ' — ' + q.note : '');
    const st = RC.getState();
    $('rcCounts').textContent = `Nghiêm trọng ${st.panelIssues.CRITICAL} · Cao ${st.panelIssues.HIGH} · Trung bình ${st.panelIssues.MEDIUM} · Thấp ${st.panelIssues.LOW}`;
    renderIssues();
    renderDiag();
  }
  function issueHTML(i) {
    return `<div class="clip" style="display:block;margin:4px 0"><div>${sevBadge(i.severity)} <b>${esc(i.title)}</b>${i.joint ? ` <span class="mono">@ ${esc(i.joint)}</span>` : ''}${i.source === 'test' ? ' <small>(từ bộ test rig)</small>' : ''}</div>` +
      `<div class="mono" style="white-space:normal">${esc(i.detail)}</div>` +
      `<div><small>Tác động: ${esc(i.impact)}</small></div>` +
      `<div><small>Cách sửa: ${esc(i.fix)}</small></div></div>`;
  }
  function renderIssues() {
    const f = $('rcFilter').value;
    const st = RC.getState();
    const g = RC.gate('all');
    let list = [];
    if (st.ran) { /* vấn đề panel lấy từ lần kiểm tra gần nhất */
      try { const rep = RC.report(S.target); void rep; } catch (e) { /* bỏ qua */ }
      list = (RC._lastIssues || []);
    }
    /* lấy vấn đề panel từ state nội bộ qua gate (đủ cho hiển thị) */
    const all = [...list];
    const tIssues = [];
    const tr = RC.getTestRun();
    if (tr) for (const r of tr.results) if (r.status !== 'PASS') tIssues.push({ checkId: r.id, title: r.label, severity: r.status === 'FAIL' ? 'HIGH' : 'MEDIUM', detail: r.detail, impact: r.status === 'FAIL' ? 'Lỗi bộ test mức High.' : 'Cảnh báo bộ test.', fix: r.fix, joint: r.joint, source: 'test' });
    const shown = all.concat(tIssues).filter(i => !f || i.severity === f);
    $('rcIssues').innerHTML = shown.length ? shown.map(issueHTML).join('')
      : '<div class="note">' + (st.ran ? 'Không còn vấn đề nào ở mức đã chọn.' : 'Chưa chạy kiểm tra chất lượng.') + '</div>';
    void g;
  }
  function renderDiag() {
    const q = RC.qualityState();
    const a = A;
    const retargetLine = a && a.S && a.S.sol ? 'Kiểm chứng retarget: Đã chạy (xem tab 3 — bảng chất lượng).' : 'Kiểm chứng retarget: Chưa chạy.';
    const st = RC.getState();
    let body = '';
    if (!st.ran) body = '<div class="note">Chưa chạy kiểm tra — ' + esc(q.note || '') + '</div>';
    else { const g = RC.gate('all');
      const items = [];
      if (g.blocking.length) items.push(...g.blocking);
      if (g.reviews.length) items.push(...g.reviews);
      body = items.length ? items.map(issueHTML).join('') : '<div class="note">Không còn vấn đề nào.</div>'; }
    $('rcDiag').innerHTML = body + `<div class="note mono">${esc(retargetLine)}</div>`;
    const mapEl = $('rcMap');
    if (a && a.S && a.S.animSrc && S.target) { const cov = RC.mappingCoverage(S.target, a.S.animSrc); mapEl.innerHTML = `<div class="note">${esc(cov.srcName)}: ${esc(cov.summary)}</div>`; }
    else mapEl.innerHTML = '<div class="note">Chưa có motion nguồn — mở file animation ở tab 1 (mục Animation nguồn) để kiểm độ phủ mapping nguồn → đích.</div>';
  }
  function refreshAll() { refreshGate(); refreshFlow(); refreshDetail(); refreshAnatomy(); refreshValidation(); }

  /* ---- hành động tab 1 ---- */
  $('rcTreeSearch').addEventListener('input', renderTree);
  $('rcFilter').onchange = renderIssues;
  $('rcMakeCandidate').onclick = () => {
    if (!S.target) { A.log('Kiểm tra Rig: chưa có rig để tạo ứng viên.'); return; }
    try { const c = RC.createCandidate(S.target, $('rcProfile').value);
      A.log(`Kiểm tra Rig: đã tạo bộ xương ứng viên (hồ sơ ${c.profile}, giải phẫu: ${c.anatomy.label}).`);
      refreshAll(); }
    catch (e) { A.log('Kiểm tra Rig: không tạo được ứng viên: ' + e.message); }
  };
  $('rcRunCheck').onclick = () => {
    if (!S.target) return;
    try { const r = RC.check(S.target, {});
      RC._lastIssues = r.results.reduce((a, x) => a.concat(x.issues), []);
      A.log(`Kiểm tra Rig: chất lượng — Nghiêm trọng ${r.counts.CRITICAL}, Cao ${r.counts.HIGH}, Trung bình ${r.counts.MEDIUM}, Thấp ${r.counts.LOW}.`);
      refreshAll(); }
    catch (e) { A.log('Kiểm tra Rig: ' + e.message); $('rcQuality').textContent = 'CHƯA KIỂM TRA — ' + e.message; }
  };
  $('rcConfirm').onclick = () => { RC.confirmReview(); A.log('Kiểm tra Rig: người dùng đã xác nhận các mục REVIEW — cổng mở.'); refreshAll(); };

  /* ================= TAB 2: BỘ TEST ================= */
  let rtShown = []; // các hàng đang hiện sau lọc (để bấm hàng → đúng kết quả)
  function renderTestRun() {
    const tr = RC.getTestRun();
    if (!tr) { $('rtScore').innerHTML = ''; $('rtTable').innerHTML = ''; rtShown = []; return; }
    $('rtScore').innerHTML = `<div>Điểm<b>${tr.score}</b></div><div>PASS<b style="color:var(--pass)">${tr.pass}</b></div><div>WARN<b style="color:var(--warn)">${tr.warn}</b></div><div>FAIL<b style="color:var(--fail)">${tr.fail}</b></div><div>Loại rig<b>${esc(RC.RIG_TYPE_VI[tr.type] || tr.type)}</b></div><div>Tổng<b>${tr.results.length}</b></div>`;
    const f = $('rtFilter').value;
    rtShown = tr.results.filter(r => !f || r.status === f);
    $('rtTable').innerHTML = '<tr><th></th><th>Kiểm tra</th><th>Giá trị</th></tr>' + rtShown.map((r, i) =>
      `<tr${r.status !== 'PASS' ? ` class="rt-click" data-rt="${i}" title="Bấm để xoay viewport tới khớp lỗi"` : ''}><td><span class="st ${r.status}">${r.status}</span></td><td>${esc(r.label)}${r.detail ? `<br><span class="mono">${esc(r.detail)}</span>` : ''}${r.fix ? `<br><small>Cách sửa: ${esc(r.fix)}</small>` : ''}</td><td class="mono">${esc(r.value)}</td></tr>`).join('');
  }
  $('rtRun').onclick = () => {
    if (!S.target) { A.log('Bộ test Rig: chưa có rig để chạy.'); return; }
    try { const tr = RC.runRigTests(S.target, $('rtType').value);
      A.log(`Bộ test Rig (${RC.RIG_TYPE_VI[tr.type]}): điểm ${tr.score} — ${tr.pass} PASS, ${tr.warn} WARN, ${tr.fail} FAIL / ${tr.results.length} mục.`);
      rtClearHi(); renderTestRun(); refreshGate(); refreshValidation(); rtRefreshImg('vừa chạy xong bộ test'); }
    catch (e) { A.log('Bộ test Rig lỗi: ' + e.message); }
  };

  /* Đội L (v8): chụp frame ở tư thế đang lỗi để soi nhân vật — dùng đúng CAP.frame
     như nút gốc #bCapOne (fit khung, không lớp phủ debug); ảnh vào CAP.shots qua
     BVHAPP.addShot (hiện trong #capGal, tab 5) + tải PNG, không đè ảnh cũ. */
  $('rtCap').onclick = () => {
    if (!S.target) { A.log('Bộ test Rig: chưa có rig để chụp.'); return; }
    try { const it = S.targetItem; if (!it) return; const k = S.anim ? A.frameK() : 0; const a = S.anim;
      const url = CAP.frame(it, a, k, { overlays: false, grid: true });
      const label = CAP.shotLabel((a ? a.name : S.target.name) + ' · test rig', k, a ? a.fps : 0);
      if (A.addShot) A.addShot(label, url);
      CAP.dl(url, label.replace(/[^\w.-]+/g, '_') + '.png');
      A.log('Bộ test Rig: đã chụp frame ' + k + ' (lưu vào mục Chụp frame, tab 5).');
    } catch (e) { A.log('Bộ test Rig: chụp lỗi: ' + e.message); }
  };

  /* Đội W (v8): chụp mở rộng ở tab test rig — dùng CAP.captureMultiAngle /
     captureSequence / annotateShot (vòng v8). Khớp lỗi lấy từ hàng đang tô sáng
     (rtHi — đặt khi bấm 1 hàng WARN/FAIL, qua rtFocusRow/rtInferJoint); frame
     lỗi = frame hiện tại của timeline (hàng test rig không mang frame).
     rtHi khai báo bằng `let` ở phía dưới file — handler chỉ đọc lúc bấm nên
     không vướng TDZ. Ảnh vào CAP.shots qua A.renderShot (hiện trong #capGal,
     tab 5) + tải PNG, không đè ảnh cũ. */
  const rtCapShot = s => { if (A.renderShot) A.renderShot(s); else if (A.addShot) A.addShot(s.label, s.url); };
  const rtErrJoint = () => (typeof rtHi !== 'undefined' && rtHi ? rtHi.name : null);
  const rtErrFrame = () => S.anim ? A.frameK() : 0;
  $('rtCapMulti').onclick = () => { if (!S.target || !S.targetItem) { A.log('Bộ test Rig: chưa có rig để chụp.'); return; }
    try { const cap = rtCap(); if (!cap || !cap.captureMultiAngle) { A.log('Bộ test Rig: chưa có CAP.captureMultiAngle (cần build v8 mới).'); return; }
      cap.captureMultiAngle(S.targetItem, S.anim, rtErrFrame(), { joint: rtErrJoint() }).forEach(rtCapShot);
      A.log('Bộ test Rig: đã chụp 4 góc ở frame ' + rtErrFrame() + ' (lưu vào mục Chụp frame, tab 5).'); }
    catch (e) { A.log('Bộ test Rig: chụp 4 góc lỗi: ' + e.message); } };
  $('rtCapSeq').onclick = () => { if (!S.target || !S.targetItem) { A.log('Bộ test Rig: chưa có rig để chụp.'); return; }
    try { const cap = rtCap(); if (!cap || !cap.captureSequence) { A.log('Bộ test Rig: chưa có CAP.captureSequence (cần build v8 mới).'); return; }
      const r = cap.captureSequence(S.targetItem, S.anim, rtErrFrame(), 5, { joint: rtErrJoint() });
      r.shots.forEach(rtCapShot); rtCapShot(r.sheetShot);
      A.log('Bộ test Rig: đã chụp dãy ' + r.frames.length + ' frame quanh frame ' + rtErrFrame() + ' + 1 bảng sheet.'); }
    catch (e) { A.log('Bộ test Rig: chụp dãy frame lỗi: ' + e.message); } };
  $('rtCapAnn').onclick = async () => { const cap = rtCap(); if (!cap || !cap.annotateShot) { A.log('Bộ test Rig: chưa có CAP.annotateShot (cần build v8 mới).'); return; }
    const last = [...cap.shots].reverse().find(s => s.it); if (!last) { A.log('Bộ test Rig: chưa có ảnh đơn frame nào để khoanh — chụp 1 ảnh trước.'); return; }
    const j = rtErrJoint() || last.joint; if (!j) { A.log('Bộ test Rig: chưa rõ khớp lỗi: bấm 1 hàng WARN/FAIL trước, hoặc chọn 1 xương.'); return; }
    try { const r = await cap.annotateShot(last.id, j);
      if (!r.ok) { A.log('Bộ test Rig: không khoanh được: ' + r.reason); return; }
      if (A.updateShotFigure) A.updateShotFigure(last.id);
      A.log('Bộ test Rig: đã khoanh khớp ' + j + ' lên ảnh mới nhất.'); }
    catch (e) { A.log('Bộ test Rig: khoanh khớp lỗi: ' + e.message); } };

  /* ============ Đội J (v8): viewport trong tab test — bấm lỗi → xoay tới + tô sáng khớp ============
     - Ảnh chụp viewport tĩnh (#rtVpImg) bằng CAP.frame(..., {fit:false}) — giữ nguyên
       camera viewport thật; KHÔNG tạo context WebGL thứ hai.
     - Tô sáng qua S.hooks → VIEW.overlay (mẫu 57_ui_skelai.js): tick của 12_ui.js xoá
       overlay mỗi frame rồi chạy hooks nên hook phải đẩy lại điểm/đoạn mỗi frame.
     - runRigTests không chạm VIEW (đã đo: sau khi chạy, VIEW.items vẫn 1 item hiện,
       nhân vật còn nguyên) nên không cần sửa gì ở đó. */
  const stripPre = n => String(n || '').replace(/^mixamorig:/, '');
  const ROLE_TO_CANON_J = { root: 'Hips', head: 'Head', hips: 'Hips', spine: 'Spine', chest: 'Spine1', neck: 'Neck',
    shoulder_L: 'LeftShoulder', upperarm_L: 'LeftArm', lowerarm_L: 'LeftForeArm', hand_L: 'LeftHand',
    shoulder_R: 'RightShoulder', upperarm_R: 'RightArm', lowerarm_R: 'RightForeArm', hand_R: 'RightHand',
    upperleg_L: 'LeftUpLeg', lowerleg_L: 'LeftLeg', foot_L: 'LeftFoot', toe_L: 'LeftToeBase',
    upperleg_R: 'RightUpLeg', lowerleg_R: 'RightLeg', foot_R: 'RightFoot', toe_R: 'RightToeBase' };
  const LABEL_TO_CANON_J = { LeftUpperArm: 'LeftArm', LeftLowerArm: 'LeftForeArm', LeftUpperLeg: 'LeftUpLeg', LeftLowerLeg: 'LeftLeg',
    RightUpperArm: 'RightArm', RightLowerArm: 'RightForeArm', RightUpperLeg: 'RightUpLeg', RightLowerLeg: 'RightLeg',
    LeftShoulder: 'LeftShoulder', RightShoulder: 'RightShoulder', LeftHand: 'LeftHand', RightHand: 'RightHand',
    LeftFoot: 'LeftFoot', RightFoot: 'RightFoot', LeftToe: 'LeftToeBase', RightToe: 'RightToeBase',
    Hips: 'Hips', Spine: 'Spine', Chest: 'Spine1', Neck: 'Neck', Head: 'Head' };
  function rtFindJoint(name) { // tên thô / canon / vai trò → {idx, name} hoặc null
    const sc = S.target; if (!sc || !name) return null;
    const canon = LABEL_TO_CANON_J[name] || ROLE_TO_CANON_J[name] || stripPre(name);
    let i = sc.nodes.findIndex(n => n.name === name);
    if (i < 0) i = sc.nodes.findIndex(n => stripPre(n.name) === canon);
    if (i < 0 && A.SK) { const roles = A.SK.roles(sc);
      const sk = Object.keys(ROLE_TO_CANON_J).find(k => ROLE_TO_CANON_J[k] === canon);
      if (sk && roles[sk] != null) i = roles[sk]; }
    if (i < 0 || !sc.joints.includes(i)) return null;
    return { idx: i, name: sc.nodes[i].name };
  }
  function rtInferJoint(row) {
    if (row.joint) { const f = rtFindJoint(row.joint); if (f) return { ...f, how: 'hàng test gắn khớp “' + row.joint + '”' }; }
    const sc = S.target; if (!sc) return null;
    const text = (row.label || '') + ' | ' + (row.detail || '') + ' | ' + (row.value || '');
    const reTest = n => new RegExp('(^|[^A-Za-z0-9_:])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9_]|$)');
    const names = sc.joints.map(j => sc.nodes[j].name).sort((a, b) => b.length - a.length);
    for (const n of names) if (reTest(n).test(text) || reTest(stripPre(n)).test(text))
      return { idx: sc.nodes.findIndex(x => x.name === n), name: n, how: 'suy từ tên “' + n + '” trong chi tiết lỗi' };
    for (const c of Object.keys(LABEL_TO_CANON_J)) if (reTest(c).test(text)) { const f = rtFindJoint(c); if (f) return { ...f, how: 'suy từ tên “' + c + '” trong chi tiết lỗi' }; }
    for (const c of Object.keys(ROLE_TO_CANON_J)) if (reTest(c).test(text)) { const f = rtFindJoint(c); if (f) return { ...f, how: 'suy từ vai trò “' + c + '” trong chi tiết lỗi' }; }
    return null;
  }
  let rtHi = null; // {sc, idx, name, status} — khớp đang tô sáng
  let rtLabelDiv = null;
  function rtLabelEl() {
    if (rtLabelDiv) return rtLabelDiv;
    const vp = document.querySelector('.vp'); if (!vp) return null;
    rtLabelDiv = document.createElement('div');
    rtLabelDiv.style.cssText = 'position:absolute;pointer-events:none;font:700 11px sans-serif;color:#fff;background:rgba(180,30,10,.88);border-radius:6px;padding:2px 7px;transform:translate(-50%,-160%);white-space:nowrap;display:none;z-index:6';
    vp.appendChild(rtLabelDiv); return rtLabelDiv;
  }
  function rtHideLabel() { if (rtLabelDiv) rtLabelDiv.style.display = 'none'; }
  function rtJointPos(idx) {
    const it = S.targetItem; if (!it || !it.W) return null;
    return A.M.add(A.M.m4pos(it.W[idx]), it.offset || [0, 0, 0]);
  }
  function rtPushHi() { // vẽ tô sáng 1 lần (hook gọi mỗi frame; gọi tay trước khi chụp ảnh)
    if (!rtHi) return;
    const sc = S.target, it = S.targetItem;
    if (!sc || !it || !it.W || it.sc !== sc || rtHi.sc !== sc) return;
    const p = rtJointPos(rtHi.idx); if (!p) return;
    /* ghim camera vào khớp khi “Bám theo” + clip đã giải đang kéo tâm về hông
       (tick 12_ui.js lerp cam.tgt về hông mỗi frame, trước khi chạy hooks) —
       chỉ ghim trong lúc tô sáng còn bật, không đổi cài đặt của user; xoá tô
       sáng là thả camera ra. */
    if (S.sol && $('vFollow') && $('vFollow').checked) A.VIEW.cam.tgt = p.slice(); // ghim vào vị trí khớp HIỆN TẠI (theo cả khi clip đang phát)
    const col = [1, 0.3, 0.15, 0.95];
    A.VIEW.overlay.handles.push([...p, 1, 0.25, 0.15, 1]);
    A.VIEW.overlay.big.push([...p, 1, 0.35, 0.15, 1]);
    const seg = (a, b) => A.VIEW.overlay.lines.push([[...a, ...col], [...b, ...col]]);
    const par = sc.nodes[rtHi.idx].parent;
    if (par != null && sc.joints.includes(par)) { const q = rtJointPos(par); if (q) seg(p, q); }
    for (const c of sc.nodes[rtHi.idx].children || []) if (sc.joints.includes(c)) { const q = rtJointPos(c); if (q) seg(p, q); }
    const d = rtLabelEl();
    if (d) { const pr = A.VIEW.project(p);
      if (pr.vis) { d.style.display = ''; d.style.left = pr.x + 'px'; d.style.top = pr.y + 'px'; d.textContent = '● ' + rtHi.name + ' — ' + rtHi.status; }
      else d.style.display = 'none'; }
  }
  S.hooks.push(() => { if (!rtHi) { rtHideLabel(); return; } rtPushHi(); });
  function rtCap() { return (A.CAP || (typeof CAP !== 'undefined' ? CAP : null)); }
  function rtRefreshImg(reason) {
    const img = $('rtVpImg'), capEl = $('rtVpCap'); if (!img || !capEl) return;
    const it = S.targetItem;
    if (!S.target || !it) { capEl.textContent = 'Chưa có nhân vật trên viewport — mở model ở tab “Rig đích” rồi bấm lại.'; return; }
    const cap = rtCap();
    if (!cap || typeof cap.frame !== 'function') { capEl.textContent = 'Không có module chụp frame (CAP) — xem trực tiếp trên viewport thật.'; return; }
    try {
      rtPushHi(); // tô sáng kịp vào ảnh chụp
      const k = S.anim ? Math.min(Math.round(S.frame || 0), S.anim.n - 1) : 0;
      img.src = cap.frame(it, S.anim || null, k, { fit: false, overlays: true });
      capEl.textContent = 'Ảnh chụp viewport lúc ' + new Date().toLocaleTimeString('vi-VN') + ' — ' + reason + '. Ảnh tĩnh: xoay/phóng trực tiếp trên viewport thật ở trên.';
    } catch (e) { capEl.textContent = 'Không chụp được ảnh viewport: ' + e.message; }
  }
  function rtClearHi() {
    rtHi = null; rtHideLabel();
    if (A.VIEW && A.VIEW.opts) { A.VIEW.opts.selJoint = null; A.VIEW.opts.selItem = null; }
    const f = $('rtFocus'); if (f) f.style.display = 'none';
    const c = $('rtClearHi'); if (c) c.style.display = 'none';
    document.querySelectorAll('#rtTable tr.rt-sel').forEach(tr => tr.classList.remove('rt-sel'));
  }
  function rtFocusRow(row, trEl) {
    const fEl = $('rtFocus'); if (!fEl) return;
    document.querySelectorAll('#rtTable tr.rt-sel').forEach(tr => tr.classList.remove('rt-sel'));
    if (trEl) trEl.classList.add('rt-sel');
    const found = rtInferJoint(row);
    if (!found) {
      rtHi = null; rtHideLabel();
      fEl.style.display = '';
      fEl.innerHTML = '<b>' + esc(row.label) + '</b> [' + row.status + '] — hàng này không gắn với 1 khớp cụ thể nên không xoay camera tới khớp nào được.<br><span class="mono">' + esc(row.detail || '') + '</span>' + (row.fix ? '<br>Cách sửa: ' + esc(row.fix) : '');
      A.log('Bộ test Rig: hàng “' + row.label + '” không gắn với khớp cụ thể.');
      return;
    }
    const it = S.targetItem;
    if (!S.target || !it || !it.W) {
      fEl.style.display = '';
      fEl.innerHTML = 'Chưa có nhân vật trên viewport nên không xoay tới khớp <b>' + esc(found.name) + '</b> được.';
      return;
    }
    const p = rtJointPos(found.idx);
    if (!p) { fEl.style.display = ''; fEl.textContent = 'Không lấy được vị trí khớp ' + found.name + '.'; return; }
    const before = { tgt: A.VIEW.cam.tgt.slice(), dist: A.VIEW.cam.dist };
    A.VIEW.opts.selJoint = found.idx; A.VIEW.opts.selItem = it;
    A.VIEW.focus(p, 0.35);
    rtHi = { sc: S.target, idx: found.idx, name: found.name, status: row.status };
    rtPushHi();
    const after = { tgt: A.VIEW.cam.tgt.slice(), dist: A.VIEW.cam.dist };
    const followWarn = (S.sol && $('vFollow') && $('vFollow').checked)
      ? '<br><small>Camera đang ghim vào khớp này — “Bám theo” vẫn bật nhưng không kéo khung đi trong lúc tô sáng; bấm “✕ Xoá tô sáng khớp” để thả camera.</small>' : '';
    fEl.style.display = '';
    fEl.innerHTML = '<b>● ' + esc(found.name) + '</b> [' + row.status + '] — ' + esc(found.how) +
      '<br>Hàng: ' + esc(row.label) + ' — <span class="mono">' + esc(row.detail || '') + '</span>' + (row.fix ? '<br>Cách sửa: ' + esc(row.fix) : '') +
      '<br><span class="mono">Camera: tâm [' + before.tgt.map(v => v.toFixed(2)).join(', ') + '] dist ' + before.dist.toFixed(2) + ' m → [' + after.tgt.map(v => v.toFixed(2)).join(', ') + '] dist ' + after.dist.toFixed(2) + ' m</span>' + followWarn;
    $('rtClearHi').style.display = '';
    rtRefreshImg('bấm hàng “' + row.label + '” — khớp ' + found.name);
    A.log('Bộ test Rig: xoay tới khớp ' + found.name + ' (' + row.label + ').');
  }
  $('rtTable').addEventListener('click', e => {
    const trEl = e.target.closest('tr[data-rt]'); if (!trEl) return;
    const row = rtShown[+trEl.dataset.rt]; if (row) rtFocusRow(row, trEl);
  });
  $('rtVpRefresh').onclick = () => rtRefreshImg('làm mới thủ công');
  $('rtVpWhole').onclick = () => {
    if (!S.targetItem || !A.VIEW) return;
    A.VIEW.frameAll(); rtClearHi(); rtRefreshImg('xem toàn thân');
  };
  $('rtClearHi').onclick = rtClearHi;
  /* bật/tắt class layout theo pane test mở hay đóng (tab đổi bởi 12_ui.js) */
  const rtObs = new MutationObserver(() => document.body.classList.toggle('rt-test-on', pane2.classList.contains('on')));
  rtObs.observe(pane2, { attributes: true, attributeFilter: ['class'] });
  document.body.classList.toggle('rt-test-on', pane2.classList.contains('on'));
  $('rtFilter').onchange = renderTestRun;
  $('rtCompare').onclick = () => {
    try {
      const mixRef = A.SK.buildSkeleton('mixamo', 1.78, false);
      const triRef = A.SK.buildSkeleton('tripo', 1.78, false);
      const cmp = RC.compareCoverage(mixRef, triRef);
      const curCov = S.target ? (() => { const m = RC.semanticMapping(S.target); return `${m.matchedCount}/23`; })() : '—';
      const curType = S.target ? RC.detectRigType(S.target) : 'unknown';
      $('rtCompareOut').innerHTML =
        `<div class="note">Độ phủ vai trò: Mixamo chuẩn <b>${esc(cmp.coverage.mixamo)}</b> · Tripo chuẩn <b>${esc(cmp.coverage.tripo)}</b> · Rig đang nạp (${esc(RC.RIG_TYPE_VI[curType])}) <b>${esc(curCov)}</b><br>` +
        (cmp.onlyMixamo.length ? `Chỉ Mixamo có: ${cmp.onlyMixamo.map(esc).join(', ')}<br>` : 'Không có vai trò nào chỉ Mixamo có.<br>') +
        (cmp.onlyTripo.length ? `Chỉ Tripo có: ${cmp.onlyTripo.map(esc).join(', ')}<br>` : 'Không có vai trò nào chỉ Tripo có.<br>') +
        (cmp.neither.length ? `Cả 2 chuẩn đều thiếu: ${cmp.neither.map(esc).join(', ')}` : 'Cả 2 chuẩn đều đủ vai trò.') + '</div>' +
        `<table><tr><th>Vai trò</th><th>Mixamo</th><th>Tripo</th><th></th></tr>` +
        cmp.rows.map(r => `<tr><td>${esc(r.label)}</td><td class="mono">${r.mixamo ? esc(r.mixamo) : '— thiếu'}</td><td class="mono">${r.tripo ? esc(r.tripo) : '— thiếu'}</td><td>${r.status === 'both' ? '✓ cả 2' : r.status === 'mixamo-only' ? 'chỉ Mixamo' : r.status === 'tripo-only' ? 'chỉ Tripo' : 'cả 2 đều thiếu'}</td></tr>`).join('') + '</table>';
      const nm = RC.nameMapSuggestions();
      $('rtNameMap').innerHTML = `<table><tr><th>Xương chuẩn</th><th>Mixamo</th><th>Tripo</th><th>Ghi chú</th></tr>` +
        nm.map(x => `<tr><td class="mono">${esc(x.role)}</td><td class="mono">${esc(x.mixamo)}</td><td class="mono">${esc(x.tripo)}</td><td><small>${esc(x.note)}</small></td></tr>`).join('') + '</table>' +
        `<div class="note">Chuyển Mixamo → Tripo: bỏ tiền tố <span class="mono">mixamorig:</span>, giữ nút Armature làm gốc. Chuyển Tripo → Mixamo: thêm tiền tố <span class="mono">mixamorig:</span>. Ngón tay Mixamo (HandThumb/Index/…) không có trong Tripo chuẩn — bỏ hoặc map sang ngón Tripo nếu có.</div>`;
      A.log('Bộ test Rig: đã so sánh Mixamo ↔ Tripo.');
    } catch (e) { A.log('So sánh Mixamo ↔ Tripo lỗi: ' + e.message); }
  };

  /* ================= nối cổng + làm mới khi rig đổi ================= */
  RC.setBlockedHandler(g => {
    btnCheck.click();
    refreshAll();
    A.log(`Kiểm tra Rig: cổng chặn — ${g.blocking.length} vấn đề Cao/Nghiêm trọng${g.needsConfirm ? ', chờ xác nhận REVIEW' : ''}.`);
  });
  const gateRes = RC.installGate();
  A.log(`Kiểm tra Rig: đã bọc cổng validation cho nút xuất/retarget (${gateRes.wrapped.join(', ') || 'không có nút nào'}${gateRes.missing.length ? '; chưa thấy nút: ' + gateRes.missing.join(', ') : ''}).`);
  S.onTarget.push(() => { RC._lastIssues = []; refreshAll(); rtClearHi();
    const im = $('rtVpImg'); if (im) im.removeAttribute('src');
    const cp = $('rtVpCap'); if (cp) cp.textContent = 'Rig đã đổi — bấm “Chạy bộ test rig” hoặc “Làm mới ảnh” để chụp lại.'; });
  S.onAnim.push(() => { refreshFlow(); renderDiag(); });
  btnCheck.addEventListener('click', () => setTimeout(refreshAll, 0));
  btnTest.addEventListener('click', () => setTimeout(() => { renderTestRun(); refreshGate(); rtRefreshImg('mở tab test'); }, 0));
  refreshAll();
})();
