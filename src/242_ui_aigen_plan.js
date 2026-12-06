"use strict";
/* ===================================================================================
   242_ui_aigen_plan.js — giao diện Motion Plan + Workflow 20 bước + History + Model
   Đội 2 — CORE + MOTION PLAN + ORCHESTRATOR, vòng CASCADEUR AI ANIMATION GENERATOR.
   IIFE, gắn 4 khối vào #p-aigen lúc khởi tạo (Đội 9 tách tab; fallback #p-pose nếu shell cũ chưa có #p-aigen):
   - #aigenplanbox: xem Motion Plan (phases / key poses / timeline / contacts).
   - #aigenwfbox: workflow 20 bước — progress thật + nút Hủy (cancel thật) +
     nút chạy lại từng bước lỗi (retry) + nút chạy tiếp (resume).
   - #aigenhistbox: lịch sử generate + so sánh 2 lần (số đo trước/sau).
   - #aigenmodelbox: trạng thái model — NOT CONNECTED + hướng dẫn cấu hình,
     KHÔNG có nút kết nối giả, KHÔNG có chỗ nhập key.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ??.
   *** PROCEDURAL — không có model AI nào kết nối; mọi kết quả ghi rõ procedural.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!($('p-aigen') || $('p-pose')) || !A.AIGENPLAN) return;
  const K = A.AIGENPLAN;
  const log = A.log, status = A.status;
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };

  let currentPlan = null;
  let currentRun = null;
  let selectedHistory = [];

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function fmtJoints(j) {
    const parts = [];
    for (const role of Object.keys(j)) parts.push(role + ' [' + j[role].map(v => Math.round(v)).join(',') + ']');
    return parts.join(' · ');
  }
  function stepRowClass(st) {
    return st === 'done' ? 'color:#1a7f37' : (st === 'failed' ? 'color:#c00;font-weight:700' : (st === 'running' ? 'color:#0b5cad;font-weight:700' : (st === 'skipped' ? 'color:#888' : '')));
  }

  /* ---------- khối 1: Motion Plan ---------- */
  const planBox = document.createElement('div');
  planBox.id = 'aigenplanbox';
  planBox.innerHTML =
    '<details class="sec" open><summary>Motion Plan — schema aigen-plan/1 (Procedural)</summary><div>' +
    '<div class="note"><b>Motion Plan là chuẩn dữ liệu đã chốt</b> (schema <code>aigen-plan/1</code>) — mọi đội khác dùng chung, không đổi sau khi giao. ' +
    'Plan sinh từ prompt bằng Prompt Interpreter + bảng tư thế procedural — <b>không phải AI</b>, model = null, source = procedural.</div>' +
    '<div class="row"><label>Prompt</label><input id="apPrompt" type="text" value="đứng thở cầm kiếm" placeholder="VD: đứng thở cầm kiếm / chạy-nhảy-chém" style="flex:1;min-width:160px"></div>' +
    '<div class="row"><label>Tốc độ</label><select id="apSpeed"><option value="slow">Chậm</option><option value="normal" selected>Bình thường</option><option value="fast">Nhanh</option></select>' +
    '<label>Phong cách</label><select id="apStyle"><option value="neutral" selected>Trung tính</option><option value="heavy">Nặng</option><option value="light">Nhẹ</option><option value="angry">Giận dữ</option><option value="happy">Vui</option><option value="tired">Mệt</option></select>' +
    '<label>Cường độ</label><input id="apStrength" type="number" value="1" min="0" max="2" step="0.1" style="max-width:56px">' +
    '<label><input type="checkbox" id="apRootMotion"> Root motion</label></div>' +
    '<div class="btns"><button class="btn sec" id="apCreate">Lập Motion Plan</button>' +
    '<button class="btn sec" id="apValidate">Kiểm tra Plan</button>' +
    '<button class="btn sec" id="apRun">Chạy workflow 20 bước</button></div>' +
    '<div class="note" id="apOut">Chưa có plan. Thử: "đứng thở cầm kiếm" (idle + kiếm) hoặc "chạy-nhảy-chém" (composite 3 phase).</div>' +
    '<div id="apDetail"></div>' +
    '</div></details>';
  ($('p-aigen') || $('p-pose')).appendChild(planBox);

  function renderPlan(plan) {
    let h = '<table style="width:100%;font-size:12px;border-collapse:collapse">';
    h += '<tr><td><b>ID</b></td><td>' + esc(plan.id) + '</td><td><b>Action</b></td><td>' + esc(plan.action) + '</td></tr>';
    h += '<tr><td><b>Prompt</b></td><td>' + esc(plan.prompt) + '</td><td><b>Weapon</b></td><td>' + esc(plan.params.weapon) + '</td></tr>';
    h += '<tr><td><b>Frames</b></td><td>' + plan.timing.totalFrames + 'f @ ' + plan.params.fps + 'fps (' + plan.timing.durationS + 's)</td><td><b>Style</b></td><td>' + esc(plan.params.style) + ' · ' + esc(plan.params.speed) + ' · ×' + plan.params.strength + '</td></tr>';
    h += '<tr><td><b>Source</b></td><td>procedural</td><td><b>Model</b></td><td>null (chưa kết nối model nào)</td></tr></table>';
    h += '<div style="margin-top:6px"><b>Phases (' + plan.phases.length + '):</b><table style="width:100%;font-size:12px;border-collapse:collapse">';
    h += '<tr><th style="text-align:left">Phase</th><th style="text-align:left">Action</th><th>Frame</th><th>Key poses</th></tr>';
    for (const ph of plan.phases) {
      h += '<tr><td>' + esc(ph.name) + '</td><td>' + esc(ph.action) + '</td><td>' + ph.startFrame + '–' + ph.endFrame + '</td><td>' + ph.keyPoseIdx.length + '</td></tr>';
    }
    h += '</table></div>';
    h += '<div style="margin-top:6px"><b>Key poses (' + plan.keyPoses.length + '):</b><div style="max-height:150px;overflow:auto;font-size:12px">';
    for (const kp of plan.keyPoses) {
      h += '<div>f' + kp.frame + ' · ' + esc(kp.pose) + ' · tay ' + esc(kp.handForm.L) + '/' + esc(kp.handForm.R) + ' · ' + esc(fmtJoints(kp.joints)) + '</div>';
    }
    h += '</div></div>';
    h += '<div style="margin-top:6px;font-size:12px"><b>Contacts:</b> ' + plan.contacts.length + ' · <b>Transitions:</b> ' + plan.transitions.map(t => esc(t.fromPhase) + '→' + esc(t.toPhase) + ' (' + t.frames + 'f)').join(', ') + '</div>';
    $('apDetail').innerHTML = h;
  }

  $('apCreate').onclick = () => {
    const prompt = $('apPrompt').value;
    const r = K.createPlan(prompt, { speed: $('apSpeed').value, style: $('apStyle').value,
      strength: parseFloat($('apStrength').value) || 1, rootMotion: $('apRootMotion').checked });
    if (!r.ok) {
      $('apOut').textContent = 'Không lập được plan: ' + (r.missing || r.errors || []).join('; ');
      status('Motion Plan: ' + (r.missing || []).join('; '));
      log('AIGENPLAN:', (r.missing || []).join('; '));
      return;
    }
    currentPlan = r.plan;
    $('apOut').textContent = 'Đã lập plan "' + r.plan.id + '": action=' + r.plan.action + ' · ' + r.plan.timing.totalFrames + 'f · ' +
      r.plan.phases.length + ' phase · ' + r.plan.keyPoses.length + ' key pose · via=procedural.';
    renderPlan(r.plan);
    renderWorkflow(null);
    status('Đã lập Motion Plan (procedural)');
  };
  $('apValidate').onclick = () => {
    if (!currentPlan) { $('apOut').textContent = 'Chưa có plan — bấm "Lập Motion Plan" trước.'; return; }
    const v = K.validatePlan(currentPlan);
    $('apOut').textContent = v.ok
      ? 'Plan HỢP LỆ: ' + v.checks.filter(c => c.st === 'PASS').length + '/' + v.checks.length + ' check PASS.'
      : 'Plan KHÔNG HỢP LỆ: ' + v.errors.join(' | ');
    status(v.ok ? 'Plan hợp lệ' : 'Plan lỗi: ' + v.errors.length + ' mục');
  };

  /* ---------- khối 2: Workflow 20 bước ---------- */
  const wfBox = document.createElement('div');
  wfBox.id = 'aigenwfbox';
  wfBox.innerHTML =
    '<details class="sec" open><summary>Workflow 20 bước — Auto Animation Generator (§11)</summary><div>' +
    '<div class="note">Chạy tuần tự 20 bước, tiến trình thật theo từng bước (không phải thanh "AI đang suy nghĩ" giả). ' +
    'Hủy dừng thật pipeline — các bước sau không chạy. Bước lỗi có thể chạy lại (Retry) rồi chạy tiếp (Resume).</div>' +
    '<div class="row"><label><input type="checkbox" id="awRepair"> Cho phép sửa khi có lỗi (đã phê duyệt)</label></div>' +
    '<div class="btns"><button class="btn sec" id="awRun">Chạy workflow</button>' +
    '<button class="btn sec" id="awCancel" disabled>Hủy (Cancel)</button>' +
    '<button class="btn sec" id="awResume" disabled>Chạy tiếp (Resume)</button></div>' +
    '<div style="height:14px;background:#ddd;border-radius:7px;overflow:hidden;margin:6px 0"><div id="awBar" style="height:100%;width:0%;background:#0b5cad"></div></div>' +
    '<div class="note" id="awOut">Chưa chạy. Cần Motion Plan trước (khối trên).</div>' +
    '<div id="awSteps" style="font-size:12px"></div>' +
    '</div></details>';
  ($('p-aigen') || $('p-pose')).appendChild(wfBox);

  function renderWorkflow(run) {
    if (!run) { $('awSteps').innerHTML = ''; $('awBar').style.width = '0%'; return; }
    let h = '';
    for (let i = 0; i < run.steps.length; i++) {
      const s = run.steps[i];
      h += '<div style="' + stepRowClass(s.status) + '">[' + s.status.toUpperCase() + '] ' + esc(s.labelVi) +
        ' <span style="color:#888">(' + s.ms + ' ms)</span>' +
        (s.status === 'failed' ? ' <button class="btn sec" data-retry="' + i + '" style="padding:1px 8px">Retry</button>' : '') +
        (s.error ? ' — ' + esc(s.error) : '') +
        (s.result && s.result.note ? ' — ' + esc(s.result.note) : '') + '</div>';
    }
    $('awSteps').innerHTML = h;
    $('awBar').style.width = run.progress + '%';
    $('awOut').textContent = 'Run ' + run.id + ' — ' + run.status.toUpperCase() + ' · ' + run.progress + '% · ' +
      (run.elapsedMs || 0) + ' ms' +
      (run.result ? ' · clip "' + run.result.clipName + '" (' + run.result.frames + 'f @ ' + run.result.fps + 'fps)' : '') +
      (run.failedStep >= 0 ? ' · lỗi ở bước ' + (run.failedStep + 1) : '');
    $('awCancel').disabled = !(run.status === 'running');
    $('awResume').disabled = !(run.status === 'failed' || run.status === 'ready');
    const btns = $('awSteps').querySelectorAll('[data-retry]');
    for (let i = 0; i < btns.length; i++) {
      btns[i].onclick = () => {
        const idx = parseInt(btns[i].getAttribute('data-retry'), 10);
        const r = K.retryStep(run.id, idx);
        $('awOut').textContent = r.ok ? 'Bước ' + (idx + 1) + ' chạy lại OK — bấm "Chạy tiếp" để chạy các bước sau.' : 'Retry lỗi: ' + (r.missing || []).join('; ');
        renderWorkflow(K.getRun(run.id));
        renderHistory();
      };
    }
  }

  function startWorkflow() {
    const sc = needSc();
    if (!sc) return;
    if (!currentPlan) { $('awOut').textContent = 'Chưa có plan — bấm "Lập Motion Plan" trước.'; return; }
    $('awCancel').disabled = false;
    $('awResume').disabled = true;
    $('awOut').textContent = 'Đang chạy workflow 20 bước…';
    K.runWorkflow(currentPlan, {
      sc: sc,
      repairApproved: $('awRepair').checked,
      onProgress: ev => {
        if (currentRun) {
          currentRun.progress = ev.pct;
          $('awBar').style.width = ev.pct + '%';
          $('awOut').textContent = 'Bước ' + (ev.stepIndex + 1) + '/20: ' + (ev.label || '') + ' · ' + ev.pct + '% · ETA ~' + ev.etaMs + ' ms';
        }
      },
      preview: anim => { if (A.setAnim) A.setAnim(anim); return 'đã phát clip trong viewport'; },
    }).then(run => {
      currentRun = run;
      renderWorkflow(run);
      renderHistory();
      if (run.result) {
        if (A.renderClips) A.renderClips();
        status('Workflow xong — clip "' + run.result.clipName + '" (procedural)');
      } else {
        status('Workflow ' + run.status + (run.failedStep >= 0 ? ' ở bước ' + (run.failedStep + 1) : ''));
      }
    });
  }
  $('apRun').onclick = startWorkflow;
  $('awRun').onclick = startWorkflow;
  $('awCancel').onclick = () => {
    if (!currentRun) return;
    const r = K.cancelRun(currentRun.id, 'user bấm Hủy trên UI');
    $('awOut').textContent = r.ok ? 'Đã yêu cầu hủy — pipeline dừng trước bước kế tiếp.' : 'Hủy lỗi: ' + (r.missing || []).join('; ');
    log('AIGENPLAN: cancel run ' + currentRun.id);
  };
  $('awResume').onclick = () => {
    if (!currentRun) return;
    const sc = needSc();
    if (!sc) return;
    K.resumeRun(currentRun.id, { sc: sc }).then(run => {
      currentRun = run;
      renderWorkflow(run);
      renderHistory();
    });
  };

  /* ---------- khối 3: History ---------- */
  const histBox = document.createElement('div');
  histBox.id = 'aigenhistbox';
  histBox.innerHTML =
    '<details class="sec"><summary>Lịch sử generate (History)</summary><div>' +
    '<div class="note">Mỗi lần chạy lưu plan + kết quả + version. Chọn 2 lần rồi bấm "So sánh" để xem trước/sau bằng số đo (frames, góc khớp, root, pop, trượt chân).</div>' +
    '<div class="btns"><button class="btn sec" id="ahRefresh">Làm mới</button>' +
    '<button class="btn sec" id="ahCompare">So sánh 2 lần đã chọn</button></div>' +
    '<div id="ahList" style="font-size:12px"></div>' +
    '<div class="note" id="ahOut">Chưa có lần generate nào.</div>' +
    '</div></details>';
  ($('p-aigen') || $('p-pose')).appendChild(histBox);

  function renderHistory() {
    const list = K.listHistory();
    if (!list.length) { $('ahList').innerHTML = ''; $('ahOut').textContent = 'Chưa có lần generate nào.'; return; }
    let h = '';
    for (const e of list) {
      const checked = selectedHistory.indexOf(e.id) >= 0 ? ' checked' : '';
      h += '<div><label><input type="checkbox" data-hist="' + esc(e.id) + '"' + checked + '> ' +
        'v' + e.version + ' · ' + esc(e.action) + ' · ' + esc(e.status) + ' · ' + e.elapsedMs + ' ms · ' +
        (e.result ? esc(e.result.clipName) + ' (' + e.result.frames + 'f)' : 'chưa có clip') + '</label></div>';
    }
    $('ahList').innerHTML = h;
    const boxes = $('ahList').querySelectorAll('[data-hist]');
    for (let i = 0; i < boxes.length; i++) {
      boxes[i].onchange = () => {
        const id = boxes[i].getAttribute('data-hist');
        if (boxes[i].checked) { if (selectedHistory.indexOf(id) < 0) selectedHistory.push(id); }
        else selectedHistory = selectedHistory.filter(x => x !== id);
        if (selectedHistory.length > 2) selectedHistory = selectedHistory.slice(-2);
      };
    }
  }
  $('ahRefresh').onclick = renderHistory;
  $('ahCompare').onclick = () => {
    if (selectedHistory.length !== 2) { $('ahOut').textContent = 'Chọn đúng 2 lần generate để so sánh.'; return; }
    const r = K.compareRuns(selectedHistory[0], selectedHistory[1]);
    if (!r.ok) { $('ahOut').textContent = 'So sánh lỗi: ' + (r.missing || []).join('; '); return; }
    $('ahOut').textContent = 'So sánh v' + r.a.version + ' → v' + r.b.version + ': ' + (r.planSummary || '') +
      ' · pop chênh ' + (r.metricsDiff.maxPopDiffDeg == null ? '—' : r.metricsDiff.maxPopDiffDeg + '°') +
      ' · trượt chênh ' + (r.metricsDiff.slideDiffMm == null ? '—' : r.metricsDiff.slideDiffMm + ' mm') +
      ' · thời gian chênh ' + r.metricsDiff.elapsedDiffMs + ' ms.';
  };

  /* ---------- khối 4: Model status ---------- */
  const modelBox = document.createElement('div');
  modelBox.id = 'aigenmodelbox';
  modelBox.innerHTML =
    '<details class="sec"><summary>Model AI — trạng thái kết nối</summary><div>' +
    '<div class="note"><b>Hiện KHÔNG có model AI nào kết nối.</b> Mọi generation trong vòng này là procedural local. ' +
    'Khi nào có key/model thật đã xác minh, đội tích hợp nối qua connector flow của Muse rồi mới đổi trạng thái ở đây — module này không thu thập key, không có nút "kết nối" giả.</div>' +
    '<div id="amList" style="font-size:12px"></div>' +
    '<div class="btns"><button class="btn sec" id="amRefresh">Làm mới trạng thái</button></div>' +
    '<div class="note">Hướng dẫn cấu hình: (1) lấy API key thật của nhà cung cấp model; (2) lưu key qua connector flow của Muse (không dán key vào trang này); ' +
    '(3) đội tích hợp đăng ký adapter qua AIGENPLAN.registerModel() rồi xác minh bằng test kết nối thật; (4) chỉ khi test kết nối PASS mới đổi status sang connected.</div>' +
    '</div></details>';
  ($('p-aigen') || $('p-pose')).appendChild(modelBox);

  function renderModels() {
    const models = K.listModels();
    let h = '<table style="width:100%;font-size:12px;border-collapse:collapse">';
    h += '<tr><th style="text-align:left">Model / Adapter</th><th style="text-align:left">Loại</th><th style="text-align:left">Trạng thái</th></tr>';
    for (const m of models) {
      h += '<tr><td>' + esc(m.label) + (m.active ? ' ★ đang dùng' : '') + '</td><td>' + (m.kind === 'ai' ? 'AI' : 'Local') + '</td><td><b>' +
        esc(m.statusVi) + '</b></td></tr>';
    }
    h += '</table><div style="margin-top:4px">Đã kết nối: <b>' + K.connectedCount() + '</b> adapter AI · Model đang dùng: <b>' + esc(K.activeModel().label) + '</b></div>';
    $('amList').innerHTML = h;
  }
  $('amRefresh').onclick = renderModels;

  renderModels();
  renderHistory();
  log('AIGENPLAN UI: 4 panel đã gắn (#aigenplanbox, #aigenwfbox, #aigenhistbox, #aigenmodelbox).');
})();
