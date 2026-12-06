"use strict";
/* ===================================================================================
   284_ui_modelmanager.js — UI AI Model Manager (Đội 2 — vòng MASTER)
   IIFE, append khối #modelmgrbox vào #aiMount trong pane #p-ai (KHÔNG sửa shell).
   Liệt kê model từ MODELMGR (283): tên, provider, version, capability, input/output,
   giới hạn, trạng thái, inference, bộ nhớ, local/cloud. Model chưa kết nối hiển thị
   NOT CONNECTED + hướng dẫn cấu hình — KHÔNG giả lập kết nối/inference.
   API key: nhập vào ô password, chỉ giữ trong RAM phiên (MODELMGR.configureKey),
   không ghi file/log, không hiện lại giá trị.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-ai') || !A.MODELMGR) return;
  const K = A.MODELMGR;
  const log = A.log, status = A.status;
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  const box = document.createElement('div');
  box.id = 'modelmgrbox';
  box.innerHTML =
    '<details class="sec"><summary>AI Model Manager — registry model (§2.3)</summary><div>' +
    '<div class="note"><b>HIỆN KHÔNG CÓ MODEL AI NÀO ĐƯỢC KẾT NỐI.</b> Danh sách dưới lấy từ registry thật (169/170 nếu đã nạp, không thì AIPROVIDER 113). ' +
    'Model chưa kết nối hiển thị <b>NOT CONNECTED</b> + hướng dẫn cấu hình — không giả lập kết nối, không giả lập inference.</div>' +
    '<div class="row"><button class="btn" id="mmRefresh">Làm mới danh sách</button><span class="note" id="mmSrc" style="flex:1"></span></div>' +
    '<div id="mmList" style="max-height:320px;overflow:auto"></div>' +
    '<div class="note" id="mmOut" style="white-space:pre-wrap;max-height:180px;overflow:auto">Chưa kiểm tra kết nối nào.</div>' +
    '</div></details>';
  const mount = $('aiMount') || $('p-ai');
  mount.appendChild(box);

  function render() {
    const l = K.listModels();
    const sum = K.statusSummary();
    $('mmSrc').innerHTML = 'Registry: <b>' + esc(l.registry || sum.registry) + '</b> · ' + sum.total + ' model · đã kết nối: <b>' + sum.connected + '</b> · NOT CONNECTED: ' + sum.notConnected + (sum.notSupported ? ' · NOT SUPPORTED: ' + sum.notSupported : '');
    if (!l.ok) { $('mmList').innerHTML = '<div class="note">' + esc(l.error || 'Không liệt kê được model.') + '</div>'; return; }
    let h = '';
    l.models.forEach(m => {
      const badge = m.connected ? 'CONNECTED' : m.statusLabel;
      h += '<div class="note" style="margin:6px 0"><b>' + esc(m.name) + '</b> · ' + esc(badge) + '<br>' +
        'Provider: ' + esc(m.provider) + ' · Version: ' + esc(m.version) + ' · ' + esc(m.localOrCloud) + '<br>' +
        'Capability: ' + esc((m.capabilities || []).join(', ') || 'chưa có dữ liệu') + '<br>' +
        'Input: ' + esc(m.inputFormat) + ' → Output: ' + esc(m.outputFormat) + '<br>' +
        'Giới hạn: ' + esc(m.limits) + '<br>' +
        'Inference: ' + (m.inferenceMs != null ? m.inferenceMs + ' ms' : 'chưa đo (' + esc(m.inferenceNote || 'model chưa kết nối') + ')') +
        ' · Bộ nhớ: ' + (m.memoryMB != null ? m.memoryMB + ' MB' : 'chưa có dữ liệu') + '<br>' +
        'API key: ' + (m.apiKeyConfigured ? 'đã nhập (chỉ RAM phiên)' : 'chưa cấu hình') + ' · Key không bao giờ ghi vào code/file/log.<br>' +
        '<span class="row"><button class="btn sec" data-test="' + esc(m.id) + '">Kiểm tra kết nối</button>' +
        '<button class="btn sec" data-guide="' + esc(m.id) + '">Hướng dẫn cấu hình</button>' +
        '<button class="btn sec" data-bench="' + esc(m.id) + '">Benchmark</button></span>' +
        '<span class="row"><input type="password" data-key="' + esc(m.id) + '" placeholder="Nhập API key (chỉ RAM phiên)..." style="flex:1;min-width:140px">' +
        '<button class="btn sec" data-setkey="' + esc(m.id) + '">Lưu key (phiên)</button>' +
        '<button class="btn sec" data-clearkey="' + esc(m.id) + '">Xoá key</button></span>' +
        '</div>';
    });
    $('mmList').innerHTML = h + '<div class="note">' + esc(l.note || '') + '</div>';
  }

  $('mmRefresh').onclick = () => { render(); status('Model Manager: đã làm mới danh sách model'); };
  $('mmList').addEventListener('click', async e => {
    const t = e.target;
    const testId = t.getAttribute('data-test'), guideId = t.getAttribute('data-guide'),
      benchId = t.getAttribute('data-bench'), setId = t.getAttribute('data-setkey'), clrId = t.getAttribute('data-clearkey');
    if (testId) {
      $('mmOut').textContent = 'Đang kiểm tra "' + testId + '"...';
      const r = await K.testConnection(testId);
      $('mmOut').textContent = r.ok ? JSON.stringify(r.result || r, null, 1) : ('Kiểm tra "' + testId + '": ' + (r.error || 'NOT CONNECTED') + (r.fallback ? '\nFallback: ' + r.fallback : '') + (r.note ? '\n' + r.note : ''));
      render();
    } else if (guideId) {
      const g = K.setupGuide(guideId);
      $('mmOut').textContent = g.ok ? ('Hướng dẫn cấu hình "' + (g.label || guideId) + '":\n' + (Array.isArray(g.steps) ? g.steps.join('\n') : g.steps) + (g.note ? '\n' + g.note : '')) : (g.error || 'Không có hướng dẫn.');
    } else if (benchId) {
      const r = await K.benchmark(benchId, [], null);
      $('mmOut').textContent = r.ok ? JSON.stringify(r, null, 1) : ('Benchmark "' + benchId + '": ' + (r.error || 'không chạy được.'));
    } else if (setId) {
      const inp = $('mmList').querySelector('input[data-key="' + setId + '"]');
      const key = inp ? inp.value : '';
      if (inp) inp.value = '';
      const r = K.configureKey(setId, key);
      $('mmOut').textContent = r.ok ? ('Key cho "' + setId + '" đã nhận — chỉ giữ trong RAM phiên (tải lại trang là mất). ' + r.note) : ('Lỗi: ' + r.error);
      render();
    } else if (clrId) {
      const r = K.clearKey(clrId);
      $('mmOut').textContent = r.note || ('Đã xoá key "' + clrId + '".');
      render();
    }
  });

  render();
  if (log) log('MODELMGR UI mounted (#modelmgrbox trong #p-ai)');
})();
