"use strict";
/* ===================================================================================
   118_ui_core.js — giao diện Core Engine §2 + Project System §16 (Đội 10)
   IIFE, tự gắn khối #corebox vào #p-carongio lúc khởi tạo (KHÔNG sửa shell).
   Đội 5 có thể gọi BVHAPP.mountCorePanel(el) để gắn panel vào tab/pane khác.
   Mọi nút gọi API thật của CORE (117_core.js): lưu/tải project, autosave,
   version history, undo/redo, event log, AI staging. Nút nào chưa làm được
   thật thì ghi rõ "chưa có" — không nút giả.
   Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? (Chrome cũ).
   =================================================================================== */
(function () {
  var A = window.BVHAPP, S = A ? A.S : null;
  var $ = function (id) { return document.getElementById(id); };
  if (!A || !A.CORE) return; // 117 chưa nạp → không gắn gì, Đội 5 xem HOOK_SPEC
  var K = A.CORE;

  /* ---------- 1 app instance duy nhất cho trang ---------- */
  function pickStorage() {
    var idb = K.createIDBAdapter();
    if (idb.available().ok) return idb;
    var ls = K.createLocalStorageAdapter();
    if (ls.available().ok) return ls;
    return K.createMemoryStorage();
  }
  function getApp() {
    if (!A.CORE_APP) {
      var storage = pickStorage();
      A.CORE_APP = K.createApp({ storage: storage });
      A.CORE_APP.storageName = storage.name;
    }
    return A.CORE_APP;
  }
  function mountCorePanel(host) {
    if (!host || host.querySelector('#corebox')) return { ok: false, error: 'đã gắn panel Core hoặc host không hợp lệ' };
    var app = getApp();
    var pm = app.projects, bus = app.bus, cmds = app.commands;
    var log = A.log, status = A.status;

    var box = document.createElement('div');
    box.id = 'corebox';
    box.innerHTML =
      '<details class="sec" open><summary>Core Engine — Project / Undo / Event (Part 02 + 16)</summary><div>' +
      '<div class="note"><b>Core Engine thật:</b> mọi module giao tiếp qua Event Bus; mọi sửa rig/pose/keyframe đi qua Command (undo được); project lưu/tải khôi phục được thật. ' +
      'AI không chạm dữ liệu gốc khi chưa xác nhận (đề xuất AI nằm ở mục "Chờ xác nhận" dưới, chỉ áp dụng khi bạn bấm Áp dụng).<br>' +
      '<span id="coreStorage">Cơ chế lưu: đang kiểm…</span><br><span id="coreLastSave">Chưa lưu lần nào.</span></div>' +
      '<h3>Project</h3>' +
      '<div class="row"><label>Tên project</label><input id="coreProjName" type="text" value="Untitled" style="flex:1;min-width:120px"></div>' +
      '<div class="btns"><button class="btn" id="coreNew">Project mới</button>' +
      '<button class="btn" id="coreSave">Lưu (IndexedDB/localStorage)</button>' +
      '<button class="btn" id="coreLoad">Tải đã lưu</button>' +
      '<button class="btn" id="coreRecover">Khôi phục autosave</button></div>' +
      '<div class="btns"><button class="btn" id="coreSaveFile">Tải file .carong.json</button>' +
      '<label class="file">Đọc file .carong.json<input type="file" id="coreLoadFile" accept=".json,.carong.json" hidden></label></div>' +
      '<div class="row"><label><input type="checkbox" id="coreAutoSave"> Tự lưu (auto-save)</label>' +
      '<select id="coreAutoMs"><option value="30000">30 giây</option><option value="60000" selected>60 giây</option><option value="300000">5 phút</option></select>' +
      '<button class="btn sec" id="coreAutoNow">Lưu ngay</button></div>' +
      '<div class="note" id="coreProjInfo">Chưa có project — bấm "Project mới" hoặc "Tải đã lưu".</div>' +
      '<h3>Version history</h3>' +
      '<div class="btns"><button class="btn sec" id="coreVerSave">Lưu version hiện tại</button></div>' +
      '<div class="note" id="coreVerList">Chưa có version nào (tối đa 10, chỉ trong RAM của phiên này).</div>' +
      '<h3>Hoàn tác / Làm lại</h3>' +
      '<div class="btns"><button class="btn" id="coreUndo">⟲ Hoàn tác</button>' +
      '<button class="btn" id="coreRedo">⟳ Làm lại</button>' +
      '<span class="note" id="coreUndoInfo">undo 0 · redo 0</span></div>' +
      '<div class="note">Hoàn tác Core trước; nếu Core hết stack thì bấm hộ nút Hoàn tác/Làm lại cũ ở tab Rig (A.U.undo). Ctrl+Z / Ctrl+Shift+Z vẫn do tab Rig giữ.</div>' +
      '<h3>Đề xuất AI — chờ xác nhận</h3>' +
      '<div class="note" id="coreAiList">Không có đề xuất nào. AI chưa sửa gì — mọi đề xuất phải qua đây mới được áp dụng.</div>' +
      '<h3>Nhật ký event (mới nhất)</h3>' +
      '<div class="note" id="coreEventLog" style="font:11px var(--mono);max-height:120px;overflow-y:auto">Chưa có event.</div>' +
      '<h3>Lịch sử Import / Export</h3>' +
      '<div class="note" id="coreHistory">Chưa có lịch sử.</div>' +
      '<div class="btns"><button class="btn sec" id="coreSelfCheck">Chạy tự kiểm Core (Node/browser)</button></div>' +
      '<div class="note" id="coreSelfOut">Tự kiểm chạy CORE.selfCheck() — đo event bus, undo/redo 10 thao tác, save/load round-trip.</div>' +
      '</div></details>';
    host.appendChild(box);

    /* ---------- trạng thái hiển thị ---------- */
    function refreshStorage() {
      var ls = K.createLocalStorageAdapter().available();
      var idb = K.createIDBAdapter().available();
      var cur = pm.getProject();
      $('coreStorage').textContent = 'Cơ chế lưu đang dùng: ' + app.storageName +
        ' · localStorage: ' + (ls.ok ? 'có' : 'không (' + ls.reason + ')') +
        ' · IndexedDB: ' + (idb.ok ? 'có' : 'không (' + idb.reason + ')') +
        ' · File .carong.json: tải/xuống được (mang sang máy khác).' +
        (cur ? '' : ' Lưu ý: bytes GLB/FBX KHÔNG nằm trong project.json — file gốc giữ riêng.');
    }
    function refreshProj() {
      var p = pm.getProject();
      if (!p) { $('coreProjInfo').textContent = 'Chưa có project — bấm "Project mới" hoặc "Tải đã lưu".'; return; }
      var v = K.validateProject(p);
      $('coreProjName').value = p.name;
      $('coreProjInfo').textContent = 'Project "' + p.name + '" · ' + v.counts.characters + ' nhân vật · ' +
        v.counts.bones + ' xương · ' + v.counts.clips + ' clip · ' + v.counts.poses + ' pose · ' +
        (pm.isDirty() ? 'CHƯA LƯU (dirty)' : 'đã lưu') + (v.warnings.length ? ' · cảnh báo: ' + v.warnings.join('; ') : '');
    }
    function refreshUndo() {
      var d = cmds.depth();
      $('coreUndoInfo').textContent = 'undo ' + d.undo + ' · redo ' + d.redo;
    }
    function refreshVersions() {
      var vs = pm.listVersions();
      if (!vs.length) { $('coreVerList').textContent = 'Chưa có version nào (tối đa 10, chỉ trong RAM của phiên này).'; return; }
      var html = '';
      for (var i = 0; i < vs.length; i++) {
        html += '<div class="row"><span>' + vs[i].label + ' · ' + vs[i].at.slice(0, 19).replace('T', ' ') + ' · ' + vs[i].bytes + ' byte</span>' +
          '<button class="btn sec" data-ver="' + i + '">Khôi phục</button></div>';
      }
      $('coreVerList').innerHTML = html;
      var btns = $('coreVerList').querySelectorAll('[data-ver]');
      for (var j = 0; j < btns.length; j++) {
        btns[j].onclick = (function (idx) { return function () {
          var r = pm.restoreVersion(idx);
          if (r.ok) { var ap = applyViewport(); status('Đã khôi phục version "' + r.label + '"' + (ap.ok ? ' + áp viewport đã lưu.' : '')); refreshProj(); refreshUndo(); }
          else status('Lỗi: ' + r.error);
        }; })(+btns[j].getAttribute('data-ver'));
      }
    }
    function refreshAi() {
      var list = app.ai.listStaged();
      if (!list.length) { $('coreAiList').textContent = 'Không có đề xuất nào. AI chưa sửa gì — mọi đề xuất phải qua đây mới được áp dụng.'; return; }
      var html = '';
      for (var i = 0; i < list.length; i++) {
        html += '<div class="row"><span><b>' + list[i].label + '</b>' + (list[i].preview ? ' — ' + list[i].preview : '') + '</span>' +
          '<button class="btn sec" data-ai-ok="' + list[i].id + '">Áp dụng</button>' +
          '<button class="btn sec" data-ai-no="' + list[i].id + '">Hủy</button></div>';
      }
      $('coreAiList').innerHTML = html;
      var oks = $('coreAiList').querySelectorAll('[data-ai-ok]');
      for (var a = 0; a < oks.length; a++) oks[a].onclick = (function (id) { return function () {
        var r = app.ai.applyStaged(id);
        status(r.ok ? 'Đã áp dụng đề xuất AI (undo được)' : 'Lỗi: ' + r.error);
        refreshAi(); refreshUndo(); refreshProj();
      }; })(oks[a].getAttribute('data-ai-ok'));
      var nos = $('coreAiList').querySelectorAll('[data-ai-no]');
      for (var b = 0; b < nos.length; b++) nos[b].onclick = (function (id) { return function () {
        app.ai.discardStaged(id); status('Đã hủy đề xuất AI'); refreshAi();
      }; })(nos[b].getAttribute('data-ai-no'));
    }
    function refreshHistory() {
      var h = pm.getHistory();
      if (!h.imports.length && !h.exports.length) { $('coreHistory').textContent = 'Chưa có lịch sử.'; return; }
      var lines = [];
      for (var i = 0; i < h.imports.length; i++) lines.push('Nhập ' + h.imports[i].kind + ' ' + h.imports[i].name + ' (' + h.imports[i].bytes + ' byte)');
      for (var j = 0; j < h.exports.length; j++) lines.push('Xuất ' + h.exports[j].kind + ' ' + h.exports[j].name + ' (' + h.exports[j].bytes + ' byte)');
      $('coreHistory').textContent = lines.join(' · ');
    }
    function refreshAll() { refreshStorage(); refreshProj(); refreshUndo(); refreshVersions(); refreshAi(); refreshHistory(); }

    /* ---------- nhật ký event ---------- */
    var eventLines = [];
    bus.onAny(function (type, payload) {
      eventLines.push(type + (payload && payload.label ? ' · ' + payload.label : ''));
      if (eventLines.length > 8) eventLines.shift();
      var el = $('coreEventLog');
      if (el) el.textContent = eventLines.join('\n');
      if (type === 'project.dirtyChanged' || type === 'command.executed' || type === 'command.undone' || type === 'command.redone') refreshUndo(), refreshProj();
      if (type === 'ai.staged' || type === 'ai.applied' || type === 'ai.discarded') refreshAi();
      if (type === 'project.versionSaved' || type === 'project.versionRestored') refreshVersions();
    });

    /* ---------- viewport state kèm project (ARCHITECTURE.md §5) ---------- */
    function captureViewport() {
      var vp = A.VIEWPORTPRO;
      if (!vp || typeof vp.getViewportState !== 'function') return { ok: false, reason: 'chưa có VIEWPORTPRO (101)' };
      try { return pm.setViewportState(vp.getViewportState()); }
      catch (e) { return { ok: false, reason: e.message }; }
    }
    function applyViewport() {
      var vp = A.VIEWPORTPRO;
      var st = pm.getViewportState();
      if (!st) return { ok: false, reason: 'project không có viewport state' };
      if (!vp || typeof vp.applyViewportState !== 'function') return { ok: false, reason: 'chưa có VIEWPORTPRO (101)' };
      try { return vp.applyViewportState(st); }
      catch (e) { return { ok: false, reason: e.message }; }
    }

    /* ---------- nút Project ---------- */
    $('coreNew').onclick = function () {
      var name = ($('coreProjName').value || 'Untitled').trim();
      var r = pm.create(name);
      if (r.ok) { status('Đã tạo project "' + name + '"'); log('CORE: tạo project ' + r.project.id); }
      refreshAll();
    };
    $('coreSave').onclick = function () {
      var cap = captureViewport();
      pm.save().then(function (r) {
        if (r.ok) { $('coreLastSave').textContent = 'Đã lưu: ' + r.bytes + ' byte vào ' + r.storage + ' (' + r.key + ').' +
          (cap.ok ? ' Đã lưu kèm trạng thái viewport.' : ' (viewport: ' + cap.reason + ')'); status('Đã lưu project (' + r.bytes + ' byte)'); }
        else status('Lưu lỗi: ' + r.error);
        refreshAll();
      });
    };
    $('coreLoad').onclick = function () {
      pm.load().then(function (r) {
        if (r.ok) { var ap = applyViewport(); status('Đã tải project "' + r.project.name + '" (' + r.bytes + ' byte)' +
          (ap.ok ? ' + áp viewport đã lưu.' : ' (viewport: ' + ap.reason + ')')); log('CORE: tải project ' + r.project.id); }
        else status('Tải lỗi: ' + r.error);
        refreshAll();
      });
    };
    $('coreRecover').onclick = function () {
      pm.recover().then(function (r) {
        if (r.ok) { var ap2 = applyViewport(); status('Đã khôi phục autosave: project "' + r.project.name + '"' +
          (ap2.ok ? ' + áp viewport đã lưu.' : '')); log('CORE: khôi phục autosave'); }
        else status('Khôi phục lỗi: ' + r.error);
        refreshAll();
      });
    };
    $('coreSaveFile').onclick = function () {
      pm.backup().then(function (r) {
        if (r.ok) { $('coreLastSave').textContent = 'Đã tải file: ' + r.fileName + ' (' + r.bytes + ' byte)' + (r.downloaded ? '' : ' — Node: chỉ trả chuỗi JSON, không download.'); status('Đã xuất file project (' + r.bytes + ' byte)'); }
        else status('Xuất file lỗi: ' + r.error);
        refreshAll();
      });
    };
    $('coreLoadFile').onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var r = pm.restoreBackup(String(rd.result));
        if (r.ok) { status('Đã đọc file project (' + f.name + ')'); log('CORE: đọc file ' + f.name); pm.logImport('project-file', f.name, f.size); }
        else status('File lỗi: ' + (r.errors || []).join('; '));
        refreshAll();
      };
      rd.onerror = function () { status('Đọc file lỗi'); };
      rd.readAsText(f);
      e.target.value = '';
    };
    $('coreAutoSave').onchange = function () {
      if ($('coreAutoSave').checked) {
        var r = pm.startAutoSave(+$('coreAutoMs').value);
        status(r.ok ? 'Đã bật tự lưu mỗi ' + (r.ms / 1000) + ' s (' + r.storage + ')' : 'Bật tự lưu lỗi');
      } else { pm.stopAutoSave(); status('Đã tắt tự lưu'); }
    };
    $('coreAutoMs').onchange = function () {
      if ($('coreAutoSave').checked) { pm.startAutoSave(+$('coreAutoMs').value); status('Tự lưu: mỗi ' + (+$('coreAutoMs').value / 1000) + ' s'); }
    };
    $('coreAutoNow').onclick = function () {
      pm.autoSaveNow().then(function (r) {
        status(r.ok ? 'Đã lưu autosave (' + r.bytes + ' byte, ' + r.storage + ')' : 'Autosave lỗi: ' + r.error);
      });
    };
    $('coreVerSave').onclick = function () {
      var r = pm.saveVersion('v' + (pm.listVersions().length + 1) + ' · ' + ($('coreProjName').value || ''));
      if (r.ok) { status('Đã lưu version #' + r.index + ' (tổng ' + r.count + ')'); refreshVersions(); }
      else status('Lưu version lỗi: ' + r.error);
    };

    /* ---------- nút Undo/Redo ---------- */
    $('coreUndo').onclick = function () {
      var r = cmds.undo();
      if (r.ok) { status('Đã hoàn tác: ' + r.label); refreshUndo(); refreshProj(); return; }
      var legacy = $('bPUndo');
      if (legacy && typeof legacy.click === 'function') { legacy.click(); status('Core hết stack — đã hoàn tác bằng nút cũ (tab Rig)'); }
      else status('Không còn gì để hoàn tác');
      refreshUndo();
    };
    $('coreRedo').onclick = function () {
      var r = cmds.redo();
      if (r.ok) { status('Đã làm lại: ' + r.label); refreshUndo(); refreshProj(); return; }
      var legacy = $('bPRedo');
      if (legacy && typeof legacy.click === 'function') { legacy.click(); status('Core hết stack — đã làm lại bằng nút cũ (tab Rig)'); }
      else status('Không còn gì để làm lại');
      refreshUndo();
    };

    /* ---------- tự kiểm ---------- */
    $('coreSelfCheck').onclick = function () {
      try {
        var r = K.selfCheck();
        $('coreSelfOut').textContent = 'Tự kiểm Core: ' + r.pass + ' PASS / ' + r.fail + ' FAIL / ' + r.info + ' INFO. ' +
          r.checks.filter(function (c) { return c.st === 'FAIL'; }).map(function (c) { return c.name + ': ' + c.value; }).join('; ');
        status('Tự kiểm Core: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
        log('CORE selfCheck: ' + r.pass + ' PASS / ' + r.fail + ' FAIL');
      } catch (e) { $('coreSelfOut').textContent = 'Tự kiểm lỗi: ' + e.message; }
    };

    refreshAll();
    return { ok: true, panel: 'corebox', app: app };
  }

  /* ---------- gắn mặc định + expose cho Đội 5 ---------- */
  A.mountCorePanel = mountCorePanel;
  var host = $('p-carongio');
  if (host) mountCorePanel(host);
})();
