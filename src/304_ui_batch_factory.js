"use strict";
/* ===================================================================================
   304_ui_batch_factory.js — UI BATCH FACTORY (Đội 6), tab AI (#p-ai).
   IIFE, tự mount panel #batchbox vào #p-ai lúc khởi tạo (KHÔNG sửa shell,
   KHÔNG sửa CaRong.html). Logic ở 303_batch_factory.js (window.BVHAPP.BATCHFACTORY).

   Panel "Batch Animation Factory": form chọn character/skeleton/category →
   nhập prompt → chọn model (chỉ procedural-local chạy được, adapter AI khác
   hiện NOT_CONNECTED) → số lượng/FPS/duration/variations → thêm vào hàng đợi
   → chạy queue tuần tự (progress + ETA + pause/resume/cancel/retry) → QA →
   approve → export (GLB/BVH/FBX). Không ghi đè clip đã tồn tại (trùng tên →
   đổi tên + báo rõ). Nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(function () {
  var A = window.BVHAPP, S = A ? A.S : null;
  var $ = function (id) { return document.getElementById(id); };
  if (!A || !A.BATCHFACTORY || !$('p-ai')) return;
  var K = A.BATCHFACTORY;
  var log = A.log, status = A.status;
  var esc = A.esc || function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };

  var state = { queue: null, running: false };

  function needSc() { var sc = S.target; if (!sc) { status('Chưa có nhân vật — nhập GLB/FBX ở tab Nhập / Xuất trước.'); return null; } return sc; }
  function ensureQueue() {
    if (!state.queue) state.queue = K.createQueue({ name: 'Batch ' + new Date().toISOString().slice(0, 19).replace('T', ' ') });
    return state.queue;
  }
  function typeOptions() {
    var types = K.listTypes();
    if (!types.length) return '<option value="">(chưa có AIGEN)</option>';
    return types.map(function (t) {
      return '<option value="' + esc(t.id || t) + '">' + esc(t.label || t.id || t) + '</option>';
    }).join('');
  }
  function modelOptions() {
    var m = K.listModels();
    return m.models.map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.connected ? '' : ' disabled') + '>' + esc(x.label) + (x.connected ? ' (chạy được)' : ' — ' + esc(x.status)) + '</option>';
    }).join('');
  }

  /* ---------- dựng panel ---------- */
  var host = $('p-ai');
  if (host.querySelector('#batchbox')) return;
  var box = document.createElement('div');
  box.id = 'batchbox';
  box.innerHTML =
    '<details class="sec" open><summary>Batch Animation Factory — §20 (Đội 6)</summary><div>' +
    '<div class="note">Sinh hàng loạt clip <b>procedural thật</b> (AIGEN 113) theo hàng đợi chạy tuần tự (1 job/lần — giới hạn VM). Model duy nhất chạy được là <b>Procedural Local</b>; adapter AI khác hiện NOT_CONNECTED (không key). Trùng tên clip → đổi tên, <b>không ghi đè</b>.</div>' +
    '<div class="row"><label>Character <input type="text" id="bfChar" placeholder="vd. hoathuongTL" style="width:130px"></label>' +
    '<label>Skeleton <select id="bfSkel"><option value="mixamo">Mixamo</option><option value="humanoid">Humanoid</option><option value="chibi">Chibi</option><option value="tripo">Tripo</option></select></label>' +
    '<label>Category <select id="bfCat"><option value="locomotion">Locomotion</option><option value="combat">Combat</option><option value="idle">Idle</option><option value="martial">Võ thuật</option><option value="emote">Emote</option></select></label></div>' +
    '<div class="row"><input type="text" id="bfPrompt" placeholder="Prompt vd. đi bộ, chạy, đấm, nhảy…" style="flex:1">' +
    '<select id="bfType" style="flex:1"></select></div>' +
    '<div class="row"><label>Model <select id="bfModel"></select></label>' +
    '<label>Số lượng <input type="number" id="bfCount" value="5" min="1" max="20" style="width:56px"></label>' +
    '<label>FPS <input type="number" id="bfFps" value="30" min="1" max="120" style="width:56px"></label>' +
    '<label>Dài <input type="number" id="bfDur" value="2" min="0.25" max="30" step="0.25" style="width:56px"> s</label>' +
    '<label>Biến thể <input type="number" id="bfVar" value="1" min="1" max="10" style="width:56px"></label></div>' +
    '<div class="row"><button class="btn" id="bfAdd">Thêm vào hàng đợi</button>' +
    '<button class="btn" id="bfRun">▶ Chạy hàng đợi</button>' +
    '<button class="btn sec" id="bfPause">Tạm dừng</button>' +
    '<button class="btn sec" id="bfResume">Tiếp tục</button>' +
    '<button class="btn sec" id="bfCancel">Hủy queue</button></div>' +
    '<div class="row"><label><input type="checkbox" id="bfQa" checked> QA sau mỗi job (QAREPAIR)</label>' +
    '<label><input type="checkbox" id="bfAutoApprove"> Tự duyệt (auto-approve)</label>' +
    '<label>Xuất <select id="bfExport"><option value="">không xuất</option><option value="glb">GLB</option><option value="bvh">BVH</option><option value="fbx">FBX</option></select></label></div>' +
    '<div class="row"><b>Hàng đợi:</b> <span id="bfStatus" style="flex:1">chưa có job nào.</span></div>' +
    '<div id="bfJobs" style="max-height:260px;overflow:auto;font-size:12px"></div>' +
    '<div class="note" id="bfOut">Chưa chạy batch nào. Clip sinh ra ghi via: procedural; QA bằng QAREPAIR.detectErrors; xuất chỉ khi đã duyệt.</div>' +
    '</div></details>';
  var after = host.querySelector('#aiMount');
  if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
  else host.appendChild(box);

  $('bfType').innerHTML = typeOptions();
  $('bfModel').innerHTML = modelOptions();

  function renderQueue() {
    var q = state.queue;
    var stEl = $('bfStatus'), jobsEl = $('bfJobs');
    if (!q || !q.jobs.length) { stEl.textContent = 'chưa có job nào.'; jobsEl.innerHTML = ''; return; }
    var st = K.queueStatus(q);
    stEl.textContent = q.name + ' · ' + st.status + ' · ' + st.done + '/' + st.total + ' xong (' + st.progressPct + '%) · ' +
      'pending ' + st.counts.pending + ' · processing ' + st.counts.processing + ' · completed ' + st.counts.completed +
      ' · awaiting-approval ' + st.counts.awaitingApproval + ' · failed ' + st.counts.failed + ' · cancelled ' + st.counts.cancelled +
      ' · ETA ' + st.etaText;
    jobsEl.innerHTML = q.jobs.map(function (j) {
      var bar = '<div style="height:8px;background:var(--surface,#222);border:1px solid var(--border,#444);border-radius:4px;overflow:hidden"><div style="height:100%;width:' + j.progress + '%;background:' +
        (j.status === 'failed' ? '#c33' : j.status === 'completed' ? '#3a3' : j.status === 'awaiting-approval' ? '#c90' : '#4a90d9') + '"></div></div>';
      var info = esc(j.name) + ' · ' + esc(j.type) + (j.prompt ? ' · "' + esc(j.prompt) + '"' : '') + ' · ' + j.frames + 'f @ ' + j.fps + 'fps' +
        (j.variations > 1 ? ' · ' + j.variations + ' biến thể' : '') + (j.renamedFrom ? ' · <i>đổi tên từ "' + esc(j.renamedFrom) + '"</i>' : '') +
        (j.qa && j.qa.ran ? ' · QA: ' + j.qa.totalFail + ' FAIL/' + j.qa.totalWarn + ' WARN' : '') +
        (j.error ? ' · <b style="color:#c33">' + esc(j.error) + '</b>' : '');
      var btns = '';
      if (j.status === 'pending' || j.status === 'processing') btns += '<button class="btn sec" data-cancel="' + j.id + '">Hủy</button>';
      if (j.status === 'failed' || j.status === 'cancelled') btns += '<button class="btn sec" data-retry="' + j.id + '">Thử lại</button>';
      if (j.status === 'awaiting-approval') btns += '<button class="btn" data-approve="' + j.id + '">Duyệt</button>';
      if (j.status === 'completed' && j.result) btns += '<button class="btn sec" data-export="' + j.id + '">Xuất GLB</button>';
      return '<div style="margin:4px 0;padding:4px;border:1px solid var(--border,#444);border-radius:4px">' +
        '<div class="row"><span style="flex:1">' + info + '</span><span class="tag">' + j.status + '</span>' + btns + '</div>' + bar + '</div>';
    }).join('');
    jobsEl.querySelectorAll('[data-cancel]').forEach(function (b) { b.onclick = function () { K.cancelJob(state.queue, b.getAttribute('data-cancel')); renderQueue(); status('Đã hủy job.'); }; });
    jobsEl.querySelectorAll('[data-retry]').forEach(function (b) { b.onclick = function () { var r = K.retryJob(state.queue, b.getAttribute('data-retry')); renderQueue(); status(r.ok ? 'Job đã về pending — bấm "Chạy hàng đợi" để chạy lại.' : 'Retry lỗi: ' + (r.error || '')); }; });
    jobsEl.querySelectorAll('[data-approve]').forEach(function (b) { b.onclick = function () { var r = K.approveJob(state.queue, b.getAttribute('data-approve'), {}); renderQueue(); status(r.ok ? 'Đã duyệt job.' : 'Duyệt lỗi: ' + (r.error || '')); }; });
    jobsEl.querySelectorAll('[data-export]').forEach(function (b) { b.onclick = function () { exportOne(b.getAttribute('data-export')); }; });
  }
  function exportOne(jobId) {
    var sc = needSc(); if (!sc) return;
    var r = K.exportJob(state.queue, jobId, sc, 'glb');
    if (!r.ok) { status('Xuất lỗi: ' + (r.error || (r.missing || []).join('; '))); return; }
    if (typeof A.dl === 'function' && r.bytes) A.dl(r.bytes, r.file, 'model/gltf-binary');
    $('bfOut').textContent = 'Đã xuất GLB job "' + jobId + '": ' + (r.byteLength / 1024).toFixed(0) + ' KB, ' + r.clips + ' clip (' + r.file + ').';
    status('Đã xuất GLB.');
  }

  /* ---------- events ---------- */
  $('bfAdd').onclick = function () {
    var q = ensureQueue();
    var sc = S.target;
    var existing = sc && sc.anims ? sc.anims.map(function (a) { return a.name; }) : [];
    var count = Math.max(1, Math.min(20, +$('bfCount').value || 1));
    var added = 0, renamed = 0, errs = [];
    var prompt = $('bfPrompt').value.trim();
    var type = $('bfType').value || null;
    for (var i = 0; i < count; i++) {
      var spec = { prompt: prompt, type: type, character: $('bfChar').value.trim() || null,
        skeleton: $('bfSkel').value, category: $('bfCat').value, model: $('bfModel').value,
        fps: +$('bfFps').value || 30, durationS: +$('bfDur').value || 2,
        variations: +$('bfVar').value || 1, priority: 0,
        name: (type || 'clip') + '_' + (i + 1) };
      var r = K.addJob(q, spec, { existingNames: existing });
      if (r.ok) { added++; if (r.renamed) renamed++; existing.push(r.job.name); }
      else errs.push(r.error);
    }
    renderQueue();
    $('bfOut').textContent = 'Đã thêm ' + added + '/' + count + ' job vào hàng đợi' +
      (renamed ? ' (' + renamed + ' job đổi tên vì trùng tên clip đã có)' : '') +
      (errs.length ? ' · Lỗi: ' + errs[0] : '') + '.';
    status(added ? ('Đã thêm ' + added + ' job.') : ('Thêm job lỗi: ' + (errs[0] || '')));
  };
  $('bfRun').onclick = function () {
    var sc = needSc(); if (!sc) return;
    var q = ensureQueue();
    if (!q.jobs.length) { status('Hàng đợi trống — thêm job trước.'); return; }
    if (state.running) { status('Queue đang chạy rồi.'); return; }
    state.running = true;
    $('bfOut').textContent = 'Đang chạy hàng đợi (' + q.jobs.length + ' job, tuần tự)…';
    var t0 = Date.now();
    K.runQueue(q, sc, {
      qa: $('bfQa').checked, autoApprove: $('bfAutoApprove').checked,
      exportFormat: $('bfExport').value || null,
      onProgress: function () { renderQueue(); }
    }).then(function (r) {
      state.running = false;
      renderQueue();
      $('bfOut').textContent = 'Chạy xong trong ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s: ' + r.completed + ' completed / ' + r.failed + ' failed / ' + r.cancelled + ' cancelled / ' + r.total + ' job. ' +
        'Clip sinh ra là procedural (AIGEN 113)' + (r.testlabFired ? ' · đã gọi TESTLAB.fire("After Export").' : ' · Test Lab chưa live.') +
        ' Job awaiting-approval cần bấm "Duyệt" rồi mới xuất.';
      status('Batch xong: ' + r.completed + '/' + r.total + ' completed.');
      log('BATCHFACTORY runQueue:', JSON.stringify({ completed: r.completed, failed: r.failed, cancelled: r.cancelled }));
    }).catch(function (e) {
      state.running = false;
      $('bfOut').textContent = 'Chạy queue lỗi: ' + (e && e.message ? e.message : e);
      status('Lỗi chạy queue.');
    });
  };
  $('bfPause').onclick = function () { if (!state.queue) { status('Chưa có queue.'); return; } K.pauseQueue(state.queue); renderQueue(); status('Đã tạm dừng queue.'); };
  $('bfResume').onclick = function () { if (!state.queue) { status('Chưa có queue.'); return; } K.resumeQueue(state.queue); renderQueue(); status('Đã tiếp tục queue.'); };
  $('bfCancel').onclick = function () { if (!state.queue) { status('Chưa có queue.'); return; } K.cancelQueue(state.queue); renderQueue(); status('Đã hủy queue.'); };

  renderQueue();
  window.BVHAPP.BATCHFACTORYUI = { VERSION: K.VERSION, mountInfo: 'Panel #batchbox trong pane #p-ai (sau #aiMount). Global: window.BVHAPP.BATCHFACTORYUI.' };
})();
