"use strict";
/* ===================================================================================
   180_ui_project_save.js — giao diện Project Save/Load đầy đủ (#18, 22.18)
   Đội 179/180 · Video Mocap Studio (Part 22/23).
   IIFE, tự tạo tab "💾 Project" + pane #p-projectsave (mẫu 140_ui_mocapio.js),
   không sửa shell/CaRong.html. Mọi nút gọi API thật của PROJECTSAVE (179) qua
   CORE Project Manager (117): save/load full, export/import file, autosave,
   version history, crash recovery. Nút nào chưa làm được thật thì ghi rõ
   "chưa có" — không nút giả.
   · Progress: thanh % + ETA + nút Hủy cho mọi tác vụ nặng (save/export/import/
     version) — token hủy của 179.
   · Crash recovery: lúc mount, gọi checkCrashRecovery() — có autosave pending
     thì hiện banner hỏi Khôi phục / Bỏ qua; chỉ recover khi user bấm.
   · File nguồn: UI KHÔNG tự đăng ký guard — đội import video (135/136) đăng ký
     vào mgr.guard.registerSources() khi user import video; panel chỉ hiển thị
     số file nguồn đang được bảo vệ (đọc từ guard.listSources()).
   · Nhãn tiếng Việt, nút to dùng được trên điện thoại; tránh ?. và ?? (Chrome cũ).
   · Không DOM / không BVHAPP.PROJECTSAVE → return sớm, không ném lỗi (harness Node).
   =================================================================================== */
(function () {
  if (typeof window === 'undefined') return;
  var A = window.BVHAPP;
  if (!A || !A.PROJECTSAVE || !A.CORE) return;
  if (typeof document === 'undefined') return;
  var PS = A.PROJECTSAVE, K = A.CORE;
  var $ = function (id) { return document.getElementById(id); };
  if ($('p-projectsave')) return;
  var tabs = $('tabs'); if (!tabs) return;

  /* ---------- 1 manager duy nhất cho trang (dùng lại A.CORE_APP của 118) ---------- */
  function pickStorage() {
    var idb = K.createIDBAdapter();
    if (idb.available().ok) return idb;
    var ls = K.createLocalStorageAdapter();
    if (ls.available().ok) return ls;
    return K.createMemoryStorage();
  }
  function getManager() {
    if (!A.CORE_APP) {
      var storage = pickStorage();
      A.CORE_APP = K.createApp({ storage: storage });
      A.CORE_APP.storageName = storage.name;
    }
    if (!A.PROJECTSAVE_MGR) {
      var m = PS.createManager(A.CORE_APP, { storage: A.CORE_APP.projects.storage });
      if (!m.ok) return null;
      A.PROJECTSAVE_MGR = m;
    }
    return A.PROJECTSAVE_MGR;
  }
  var mgr = getManager();
  if (!mgr) return;

  var TAB_ID = 'projectsave';
  var PANEL_ID = 'p-projectsave';

  /* ---------- tab + pane ---------- */
  var btn = document.createElement('button');
  btn.dataset.t = TAB_ID; btn.textContent = '💾 Project';
  var helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  var pane = document.createElement('div');
  pane.id = PANEL_ID; pane.className = 'pane';
  pane.innerHTML =
    '<h2>💾 Project — Save / Load đầy đủ (#18)</h2>' +
    '<div class="note" id="psCrash" style="display:none;border:2px solid #c80;padding:8px;margin:6px 0"></div>' +
    '<div class="note">Lưu đầy đủ project: manifest + core project (117) + videos/frames/pose/skeleton/motion/clips/screenshots/QA/exports (§21). ' +
    'Video gốc + file nguồn chỉ được <b>reference</b>, không nhúng bytes, <b>không ghi đè, không xóa</b> (guard 179). ' +
    'Trình duyệt chỉ tải file phẳng xuống Downloads; ghi thẳng cây thư mục Project/... cần Local Service (xem QACAP note). ' +
    'Cơ chế lưu: <span id="psStorage">…</span> · File nguồn đang bảo vệ: <span id="psGuard">0</span></div>' +
    '<h3>Lưu / Tải đầy đủ</h3>' +
    '<div class="btns"><button class="btn" id="psSaveFull">💾 Lưu project đầy đủ</button>' +
    '<button class="btn" id="psLoadFull">📂 Tải project đã lưu</button>' +
    '<button class="btn" id="psSaveCore">Lưu nhanh (core 117)</button></div>' +
    '<h3>Xuất / Nhập file project</h3>' +
    '<div class="btns"><button class="btn" id="psExport">⬇ Xuất file .carong-project.json</button>' +
    '<label class="file">⬆ Nhập file project<input type="file" id="psImportFile" accept=".json,.carong-project.json" hidden></label></div>' +
    '<div class="note" id="psImportInfo">Nhập file chỉ validate trước (manifest + checksum + guard) — chỉ nạp vào project khi bạn bấm "Áp dụng bản nhập" bên dưới.</div>' +
    '<div class="btns"><button class="btn" id="psApplyImport" disabled>Áp dụng bản nhập</button></div>' +
    '<h3>Tự lưu (autosave)</h3>' +
    '<div class="row"><label><input type="checkbox" id="psAuto"> Tự lưu</label>' +
    '<select id="psAutoMs"><option value="30000">30 giây</option><option value="60000" selected>60 giây</option><option value="300000">5 phút</option></select>' +
    '<button class="btn sec" id="psAutoNow">Lưu autosave ngay</button></div>' +
    '<h3>Version history (đã persist — tối đa 10)</h3>' +
    '<div class="btns"><button class="btn sec" id="psVerSave">Lưu version hiện tại</button>' +
    '<button class="btn sec" id="psVerRefresh">↻ Làm mới danh sách</button></div>' +
    '<div class="note" id="psVerList">Chưa có version nào.</div>' +
    '<h3>Tiến trình tác vụ</h3>' +
    '<div class="row"><progress id="psProg" value="0" max="100" style="flex:1"></progress>' +
    '<span id="psProgTxt" style="min-width:90px;text-align:right">—</span>' +
    '<button class="btn sec" id="psCancel" disabled>Hủy</button></div>' +
    '<div class="note" id="psStatus">Chưa có tác vụ nào.</div>' +
    '<div class="btns"><button class="btn sec" id="psSelfCheck">Chạy tự kiểm ProjectSave</button></div>' +
    '<div class="note" id="psSelfOut">Tự kiểm chạy PROJECTSAVE.selfCheck() — checksum, guard, manifest, parseBundle.</div>';
  var panes = $('panes') || document.body;
  panes.appendChild(pane);

  /* ---------- trạng thái / progress ---------- */
  var curToken = null;
  var pendingImport = null;
  function status(msg) {
    var el = $('psStatus'); if (el) el.textContent = msg;
    if (A.status) { try { A.status(msg); } catch (e) { /* bỏ qua */ } }
  }
  function setProg(p) {
    var bar = $('psProg'), txt = $('psProgTxt');
    if (bar) bar.value = p.percent || 0;
    if (txt) {
      var eta = (p.etaMs != null && p.total > 0) ? (' · ETA ' + Math.round(p.etaMs / 100) / 10 + 's') : '';
      txt.textContent = (p.percent || 0) + '% (' + p.done + '/' + p.total + ')' + eta + (p.label ? ' — ' + p.label : '');
    }
  }
  function jobStart() {
    curToken = PS.newCancelToken();
    var c = $('psCancel'); if (c) c.disabled = false;
    return curToken;
  }
  function jobEnd() {
    curToken = null;
    var c = $('psCancel'); if (c) c.disabled = true;
  }
  function refreshStorage() {
    var el = $('psStorage'); if (el) el.textContent = mgr.storageName || '?';
    var g = $('psGuard'); if (g) g.textContent = String(mgr.guard.listSources().length);
  }
  function refreshVersions() {
    mgr.listVersions().then(function (r) {
      var el = $('psVerList'); if (!el) return;
      if (!r.ok || !r.versions.length) { el.textContent = r.ok ? 'Chưa có version nào.' : ('Lỗi: ' + r.error); return; }
      var h = '<table><tr><th>#</th><th>Nhãn</th><th>Lúc</th><th>Bytes</th><th></th><th></th></tr>';
      r.versions.forEach(function (v) {
        h += '<tr><td>' + v.index + '</td><td>' + (A.esc ? A.esc(v.label) : v.label) + '</td><td>' + v.at + '</td><td>' + v.bytes + '</td>' +
          '<td><button class="btn sec" data-ver-restore="' + v.index + '">Khôi phục</button></td>' +
          '<td><button class="btn sec" data-ver-del="' + v.index + '">Xóa</button></td></tr>';
      });
      el.innerHTML = h + '</table>';
    });
  }
  function refreshAll() { refreshStorage(); refreshVersions(); }

  /* ---------- crash recovery banner ---------- */
  function checkCrash() {
    mgr.checkCrashRecovery().then(function (r) {
      var box = $('psCrash'); if (!box) return;
      if (!r.ok || !r.pending.length) { box.style.display = 'none'; return; }
      var p0 = r.pending[0];
      box.style.display = 'block';
      box.innerHTML = '<b>⚠ Phát hiện autosave chưa lưu sạch (có thể do crash / tắt trang đột ngột):</b><br>' +
        'Project "<b>' + (A.esc ? A.esc(p0.name || p0.projectId) : (p0.name || p0.projectId)) + '</b>" — autosave lúc ' + p0.autosavedAt +
        (p0.lastCleanAt ? (' · lần lưu sạch cuối: ' + p0.lastCleanAt) : ' · chưa từng lưu sạch') +
        ' · ' + p0.bytes + ' byte.' +
        (r.pending.length > 1 ? ('<br>Còn ' + (r.pending.length - 1) + ' autosave khác.') : '') +
        '<div class="btns" style="margin-top:6px"><button class="btn" id="psCrashRecover">Khôi phục autosave</button>' +
        '<button class="btn sec" id="psCrashDiscard">Bỏ qua (giữ autosave)</button></div>';
      $('psCrashRecover').onclick = function () {
        mgr.recoverFromCrash(p0.projectId).then(function (rc) {
          if (!rc.ok) { status('Khôi phục lỗi: ' + rc.error); return; }
          box.style.display = 'none';
          status('Đã khôi phục autosave "' + (rc.project ? rc.project.name : p0.projectId) + '" lúc ' + (rc.autosavedAt || '') + ' — project đang dirty, hãy Lưu đầy đủ lại.');
          refreshAll();
        });
      };
      $('psCrashDiscard').onclick = function () { box.style.display = 'none'; status('Đã bỏ qua autosave — autosave vẫn còn, sẽ hỏi lại lần mở sau.'); };
    }).catch(function (e) { status('Kiểm crash recovery lỗi: ' + e.message); });
  }

  /* ---------- nút Lưu / Tải ---------- */
  $('psSaveFull').onclick = function () {
    var pm = A.CORE_APP.projects;
    if (!pm.getProject()) { status('Chưa có project — tạo project mới ở tab Core (118) trước.'); return; }
    var token = jobStart();
    status('Đang lưu project đầy đủ…');
    mgr.saveFull(null, { token: token, onProgress: setProg }).then(function (r) {
      jobEnd();
      if (!r.ok) { status(r.cancelled ? 'Đã hủy lưu.' : ('Lưu lỗi: ' + r.error)); return; }
      status('Đã lưu đầy đủ: ' + r.bytes + ' byte → ' + r.storage + ' (' + r.key + ').');
      refreshAll();
    });
  };
  $('psLoadFull').onclick = function () {
    var token = jobStart();
    status('Đang tải project đã lưu…');
    mgr.loadFull(null, { token: token, onProgress: setProg }).then(function (r) {
      jobEnd();
      if (!r.ok) { status(r.cancelled ? 'Đã hủy tải.' : ('Tải lỗi: ' + r.error)); return; }
      status('Đã tải "' + (r.project ? r.project.name : '?') + '" — sections: ' + JSON.stringify(r.counts || {}));
      refreshAll();
    });
  };
  $('psSaveCore').onclick = function () {
    var pm = A.CORE_APP.projects;
    pm.save().then(function (r) { status(r.ok ? ('Đã lưu nhanh core: ' + r.bytes + ' byte (' + r.storage + ').') : ('Lưu nhanh lỗi: ' + r.error)); refreshStorage(); });
  };

  /* ---------- xuất / nhập file ---------- */
  $('psExport').onclick = function () {
    var pm = A.CORE_APP.projects;
    if (!pm.getProject()) { status('Chưa có project để xuất.'); return; }
    var token = jobStart();
    status('Đang xuất file project…');
    mgr.exportProject({ token: token, onProgress: setProg }).then(function (r) {
      jobEnd();
      if (!r.ok) { status(r.cancelled ? 'Đã hủy xuất.' : ('Xuất lỗi: ' + r.error)); return; }
      status('Đã xuất ' + r.fileName + ' (' + r.bytes + ' byte)' + (r.downloaded ? ' — file đang tải xuống.' : ' — Node: chuỗi JSON đã trả về (xem test).'));
    });
  };
  $('psImportFile').onchange = function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var token = jobStart();
      status('Đang kiểm file nhập: ' + f.name + '…');
      mgr.importProject(String(rd.result), { token: token, onProgress: setProg }).then(function (r) {
        jobEnd();
        if (!r.ok) { status(r.cancelled ? 'Đã hủy nhập.' : ('Nhập lỗi: ' + r.error)); return; }
        pendingImport = r;
        var b = $('psApplyImport'); if (b) b.disabled = false;
        var info = $('psImportInfo');
        if (info) info.textContent = 'File hợp lệ: project "' + r.project.name + '" (' + r.project.id + ') · manifest ' + r.manifest.manifestVersion +
          ' · sections: ' + JSON.stringify(r.manifest.sections) + (r.warnings.length ? ' · CẢNH BÁO: ' + r.warnings.join('; ') : '') +
          ' — bấm "Áp dụng bản nhập" để nạp (project hiện tại sẽ bị thay).';
        status('File nhập hợp lệ — chờ bạn bấm Áp dụng.');
      });
    };
    rd.onerror = function () { status('Đọc file lỗi.'); };
    rd.readAsText(f);
    e.target.value = '';
  };
  $('psApplyImport').onclick = function () {
    if (!pendingImport) { status('Chưa có bản nhập nào.'); return; }
    var r = mgr.applyImport(pendingImport);
    if (!r.ok) { status('Áp dụng lỗi: ' + r.error); return; }
    pendingImport = null;
    $('psApplyImport').disabled = true;
    status('Đã nạp project nhập: ' + JSON.stringify(r.counts || {}));
    refreshAll();
  };

  /* ---------- autosave ---------- */
  $('psAuto').onchange = function (e) {
    if (e.target.checked) {
      var ms = +($('psAutoMs').value || 60000);
      var r = mgr.startAutoSave(ms);
      status(r.ok ? ('Đã bật tự lưu mỗi ' + r.ms / 1000 + 's (' + r.storage + ').') : ('Bật tự lưu lỗi: ' + r.error));
    } else { mgr.stopAutoSave(); status('Đã tắt tự lưu.'); }
  };
  $('psAutoNow').onclick = function () {
    mgr.autoSaveNow().then(function (r) {
      status(r.ok ? ('Đã lưu autosave: ' + r.bytes + ' byte (' + r.storage + ').') : ('Autosave lỗi: ' + r.error));
    });
  };

  /* ---------- version ---------- */
  $('psVerSave').onclick = function () {
    var label = window.prompt ? window.prompt('Nhãn version (để trống = tự đánh số):', '') : '';
    var token = jobStart();
    mgr.saveVersion(label || undefined, { token: token, onProgress: setProg }).then(function (r) {
      jobEnd();
      if (!r.ok) { status(r.cancelled ? 'Đã hủy lưu version.' : ('Lưu version lỗi: ' + r.error)); return; }
      status('Đã lưu version "' + r.label + '" (#' + r.index + ', ' + r.bytes + ' byte) — tổng ' + r.count + '/' + PS.MAX_VERSIONS + '.');
      refreshVersions();
    });
  };
  $('psVerRefresh').onclick = refreshVersions;
  $('psVerList').onclick = function (e) {
    var t = e.target;
    var ri = t.getAttribute && t.getAttribute('data-ver-restore');
    var di = t.getAttribute && t.getAttribute('data-ver-del');
    if (ri !== null && ri !== undefined && ri !== '') {
      mgr.restoreVersion(+ri).then(function (r) {
        status(r.ok ? ('Đã khôi phục version #' + r.index + ' ("' + r.label + '") — project đang dirty, hãy Lưu đầy đủ lại.') : ('Khôi phục version lỗi: ' + r.error));
        refreshVersions();
      });
    } else if (di !== null && di !== undefined && di !== '') {
      mgr.deleteVersion(+di).then(function (r) {
        status(r.ok ? ('Đã xóa version #' + r.index + ' (còn ' + r.count + ').') : ('Xóa version lỗi: ' + r.error));
        refreshVersions();
      });
    }
  };

  /* ---------- hủy / tự kiểm ---------- */
  $('psCancel').onclick = function () {
    if (curToken) { curToken.cancel(); status('Đã yêu cầu hủy tác vụ…'); }
  };
  $('psSelfCheck').onclick = function () {
    var r = PS.selfCheck();
    var el = $('psSelfOut');
    if (el) el.textContent = 'Tự kiểm: ' + r.pass + ' PASS / ' + r.fail + ' FAIL — ' +
      r.checks.map(function (c) { return (c.st === 'PASS' ? '✓ ' : '✗ ') + c.name; }).join(' · ');
    status('Tự kiểm ProjectSave: ' + r.pass + ' PASS / ' + r.fail + ' FAIL.');
  };

  /* ---------- khởi tạo ---------- */
  refreshAll();
  checkCrash();
  A.PROJECTSAVEUI = { mount: function () { return { ok: true }; }, TAB_ID: TAB_ID, PANEL_ID: PANEL_ID };
})();
