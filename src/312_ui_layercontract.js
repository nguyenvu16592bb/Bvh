"use strict";
/* ===================================================================================
   312_ui_layercontract.js — UI 5-Layer Architecture Contract (Đội 2 — vòng MASTER)
   IIFE, append khối #arch5box vào pane #p-carongio (KHÔNG sửa shell).
   Hiển thị: 5 lớp + capability verified/unverified kèm evidence, version check,
   interface liên lớp, fallback khi AI service mất kết nối, log + recovery.
   Mọi capability chưa xác minh hiển thị UNVERIFIED — không claim đã kiểm.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ??.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('p-carongio') || !A.ARCH5) return;
  const K = A.ARCH5;
  const log = A.log, status = A.status;
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  const box = document.createElement('div');
  box.id = 'arch5box';
  box.innerHTML =
    '<details class="sec"><summary>5-Layer Architecture Contract — L1 Cascadeur · L2 AI Extension · L3 Python · L4 Data · L5 Game (§24)</summary><div>' +
    '<div class="note"><b>Contract kiểm tra được, không claim suông.</b> Capability nào chưa xác minh hiển thị <b>UNVERIFIED</b> kèm lý do. ' +
    'Trang này là web app — <b>không gọi Cascadeur desktop API</b> (trao đổi qua file FBX/GLB/BVH); không điều khiển UI bằng tọa độ chuột; không ghi đè file gốc.</div>' +
    '<div class="row"><button class="btn" id="a5Check">Kiểm tra contract</button>' +
    '<button class="btn sec" id="a5Versions">Kiểm tra version</button>' +
    '<button class="btn sec" id="a5Recover">Recovery</button></div>' +
    '<div class="row"><select id="a5Svc" style="flex:1;min-width:180px">' +
    '<option value="Text-to-Motion (model AI)">Text-to-Motion (model AI)</option>' +
    '<option value="Video Pose Estimation (MediaPipe)">Video Pose Estimation (MediaPipe)</option>' +
    '<option value="Image-to-Pose">Image-to-Pose</option>' +
    '<option value="Python QA (RigClaude)">Python QA (RigClaude)</option>' +
    '<option value="Three.js runtime">Three.js runtime</option>' +
    '<option value="AI service bất kỳ (cloud)">AI service bất kỳ (cloud)</option>' +
    '</select><button class="btn sec" id="a5Fallback">Xem fallback</button></div>' +
    '<div class="note" id="a5Out" style="white-space:pre-wrap;max-height:340px;overflow:auto">Chưa kiểm tra. Bấm "Kiểm tra contract".</div>' +
    '</div></details>';
  $('p-carongio').appendChild(box);

  function renderLayers() {
    const layers = K.layerStatus();
    let h = '';
    layers.forEach(L => {
      h += '\n' + L.name + ' — ' + L.verifiedCount + '/' + L.totalCount + ' capability verified · version: ' + L.version + '\n  Vai trò: ' + L.role + '\n';
      L.capabilities.forEach(c => { h += '  [' + (c.verified ? 'VERIFIED' : 'UNVERIFIED') + '] ' + c.label + '\n      ' + c.evidence + '\n'; });
      h += '  Fallback: ' + L.fallback + '\n';
    });
    return h;
  }
  $('a5Check').onclick = () => {
    const v = K.validateContract();
    let h = 'CONTRACT: ' + v.pass + ' PASS / ' + v.fail + ' FAIL (' + v.total + ' check)\n' + renderLayers();
    h += '\nInterface liên lớp:\n';
    v.interfaces.forEach(i => { h += '  [' + (i.verified ? 'VERIFIED' : 'UNVERIFIED') + '] ' + i.name + ' — ' + i.transport + '\n      ' + i.evidence + '\n'; });
    $('a5Out').textContent = h;
    K.logEvent('ui-contract-check', v.pass + ' PASS / ' + v.fail + ' FAIL');
    status('Contract 5 lớp: ' + v.pass + '/' + v.total + ' PASS — xem chi tiết trong khối');
  };
  $('a5Versions').onclick = () => {
    const vs = K.checkVersions();
    $('a5Out').textContent = 'VERSION CHECK:\n' + vs.map(x => '  ' + x.layer + '\n    version: ' + x.version + ' · ' + x.checked + ' · ' + (x.ok ? 'OK' : 'CHƯA ĐỦ') + '\n    ' + x.detail).join('\n');
  };
  $('a5Fallback').onclick = () => {
    const f = K.fallbackFor($('a5Svc').value);
    $('a5Out').textContent = f.ok
      ? ('FALLBACK — ' + f.service + ':\n  Khi mất: ' + f.whenDown + '\n  Dùng thay: ' + f.fallback + '\n  Engine: ' + f.engine)
      : ('Lỗi: ' + f.error);
  };
  $('a5Recover').onclick = () => {
    const r = K.recover();
    $('a5Out').textContent = r.ok ? ('RECOVERY OK (' + r.via + '):\n' + JSON.stringify(r.result || {}, null, 1)) : ('RECOVERY (' + r.via + '):\n' + (r.error || 'không recovery được.'));
    K.logEvent('ui-recover', r.ok ? 'ok' : ('fail: ' + (r.error || '')));
  };
  if (log) log('ARCH5 UI mounted (#arch5box trong #p-carongio)');
})();
