"use strict";
/* ===================================================================================
   134_ui_qadash.js — giao dien QA Dashboard §6 / QA Phase 17 (Doi 16)
   IIFE, mount vao #qaDashMount trong tab QA Studio (#p-qastudio). KHONG sua shell.
   10 tab dashboard theo muc 6. Nut xuat HTML/JSON/CSV tai file that tu ket qua
   thu thap duoc; nut PDF ghi ro CHUA CO; Contact Sheet can anh (CAP.shots hoac
   frame QAVIDEO); MP4 Review Video chi sinh lenh FFmpeg offline.
   Nut "Mo frame" dat S.frame dung frame loi + dung phat (that — dung timeline
   chung cua trang). Tab Auto Repair chi la placeholder cho module 129/130.
   Nhan tieng Viet, nut to dung duoc tren dien thoai; tranh ?. va ?? (Chrome cu).
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!$('qaDashMount') || !A.QADASH) return;
  const K = A.QADASH;
  const log = A.log, status = A.status;
  let cur = { rows: [], warnings: [], summary: null };
  let activeTab = 'overview';

  const box = document.createElement('div');
  box.id = 'qadbox';
  let tabBtns = '';
  K.TAB_IDS.forEach(id => { tabBtns += '<button type="button" class="btn sec" data-qtab="' + id + '"' + (id === 'overview' ? ' style="font-weight:700"' : '') + '>' + K.TABS[id].label + '</button>'; });
  box.innerHTML =
    '<details class="sec" open><summary>QA Dashboard — Phase 17 (§6)</summary><div>' +
    '<div class="note"><b>So lieu la ket qua chay that</b> (S.testRows tu tab Kiem thu, session QAVIDEO, bao cao JSON nhap vao). Khong dung so minh hoa 126/8/134 trong link spec. Chua chay test thi dashboard se bao trong — chay test truoc roi bam "Thu thap".</div>' +
    '<div class="btns" id="qadTabs">' + tabBtns + '</div>' +
    '<div class="note" id="qadTabNote">' + K.TABS.overview.note + '</div>' +
    '<div id="qadPane"></div>' +
    '<div class="btns"><button class="btn sec" id="qadCollect">Thu thap ket qua hien tai</button>' +
    '<button class="btn sec" id="qadRunQa">Chay QA Engine (123) tren clip hien tai</button>' +
    '<label class="file">Nhap bao cao JSON (RigClaude/Pyodide)<input type="file" id="qadImport" accept=".json" hidden></label>' +
    '<button class="btn sec" id="qadSelf">Chay tu kiem QADASH</button></div>' +
    '<div class="note" id="qadOut">Chua thu thap. Bam "Thu thap ket qua hien tai" sau khi chay test o tab 5 · Kiem thu.</div>' +
    '<div class="note" id="qadSelfOut">Tu kiem chay trong Node/VM (khong can trinh duyet) — ket qua that tu selfCheck() (fixture tong hop chi de kiem bo sinh bao cao, khong phai ket qua QA that).</div>' +
    '</div></details>';
  $('qaDashMount').appendChild(box);

  function setTab(id) {
    activeTab = K.tabFor(id);
    document.querySelectorAll('#qadTabs [data-qtab]').forEach(b => { b.style.fontWeight = (b.getAttribute('data-qtab') === activeTab ? '700' : '400'); });
    $('qadTabNote').textContent = K.TABS[activeTab].note;
    renderPane();
  }
  function esc(s) { return A.esc ? A.esc(s) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  function rowHtml(r) {
    return '<tr><td><span class="st ' + r.status + '">' + r.status + '</span></td><td class="mono">' + esc(r.group) + '</td><td>' + esc(r.name) + (r.detail ? '<br><span class="mono">' + esc(r.detail) + '</span>' : '') + '</td><td class="mono">' + esc(r.value) + '</td><td>' + (r.frame == null ? '' : 'f' + r.frame) + '</td><td class="mono">' + esc(r.source) + '</td></tr>';
  }
  function renderPane() {
    const p = $('qadPane'), sum = cur.summary, rows = cur.rows;
    if (activeTab === 'overview') {
      if (!sum) { p.innerHTML = '<div class="note">Chua co du lieu — bam "Thu thap ket qua hien tai".</div>'; return; }
      p.innerHTML = '<div class="note">Tong <b>' + sum.total + '</b> · <b style="color:var(--pass)">PASS ' + sum.pass + '</b> · <b style="color:var(--fail)">FAIL ' + sum.fail + '</b> · WARN ' + sum.warn + ' · INFO ' + sum.info + ' · Dat <b>' + sum.passPct + '%</b></div>' +
        '<div class="note">Frame loi: ' + (sum.failedFrames.length ? sum.failedFrames.map(f => 'f' + f.frame + ' (' + f.count + ' loi)').join(', ') : 'khong co') + '</div>' +
        '<div class="note">Canh bao nguon: ' + (cur.warnings.length ? esc(cur.warnings.join(' | ')) : 'khong co') + '</div>';
    } else if (activeTab === 'capture') {
      const shots = (typeof CAP !== 'undefined' && CAP.shots) ? CAP.shots : [];
      const qf = (A.QAVIDEO ? A.QAVIDEO.listSessions() : []).reduce((n, s) => n + s.frames.length, 0);
      p.innerHTML = '<div class="note">Anh frame da chup (CAP.shots, tab Kiem thu): <b>' + shots.length + '</b> · Frame da render (QAVIDEO sessions): <b>' + qf + '</b>. ' +
        (shots.length ? 'Anh moi nhat: ' + esc(shots[shots.length - 1].label) : 'Chua chup frame nao — dung nut Chup frame o tab Kiem thu hoac Render offline o Video Recorder.') + '</div>' +
        (shots.length ? '<div class="btns"><button class="btn sec" id="qadSheet">Xuat PNG Contact Sheet (' + shots.length + ' anh)</button></div><div class="note" id="qadSheetOut"></div>' : '');
      const b = $('qadSheet');
      if (b) b.onclick = function () {
        K.contactSheet(shots.map(s => s.url), 4).then(function (r) {
          if (!r.ok) { $('qadSheetOut').textContent = r.reason; return; }
          A.dl(r.url, 'qa_contact_sheet.png', 'image/png');
          $('qadSheetOut').textContent = 'Da tai contact sheet ' + r.width + '×' + r.height + ' (' + r.shots + ' anh).';
        });
      };
    } else if (activeTab === 'tests' || activeTab === 'errors') {
      if (!rows.length) { p.innerHTML = '<div class="note">Chua co ket qua test — bam "Chay QA Engine (123)" tren clip hien tai, chay test o tab 5 · Kiem thu, mo tab Python QA (127/128), hoac nhap bao cao JSON.</div>'; return; }
      const list = activeTab === 'errors' ? rows.filter(r => r.status === 'FAIL' || r.status === 'WARN') : rows;
      p.innerHTML = '<div class="note">' + list.length + ' muc.</div><table><tr><th></th><th>Nhom</th><th>Kiem tra</th><th>Gia tri</th><th>Frame</th><th>Nguon</th></tr>' + list.map(rowHtml).join('') + '</table>';
    } else if (activeTab === 'failed') {
      if (!sum || !sum.failedFrames.length) { p.innerHTML = '<div class="note">Khong co frame loi — hoac chua thu thap ket qua.</div>'; return; }
      p.innerHTML = sum.failedFrames.map(f => '<div class="row"><span class="mono">Frame ' + f.frame + ' · ' + f.count + ' loi: ' + esc(f.names.join('; ')) + '</span><button class="btn sec" data-frame="' + f.frame + '">Mo frame ' + f.frame + '</button></div>').join('');
      p.querySelectorAll('[data-frame]').forEach(b => { b.onclick = function () {
        const f = +b.getAttribute('data-frame');
        if (!S.anim) return status('Chua co clip — khong mo duoc frame ' + f);
        A.pause(); S.frame = Math.max(0, Math.min(f, S.anim.n - 1));
        status('Da mo frame ' + f + ' (clip ' + S.anim.name + ') — xem viewport, sua roi chay test lai.');
      }; });
    } else if (activeTab === 'repair') {
      p.innerHTML = '<div class="note"><b>Auto Repair — module 129_qarepair.js + tab QA Repair (130) da co.</b> Theo spec muc 3: moi sua chay tren BAN SAO (cloneAnim), de xuat phai duoc DUYET (approveProposal) moi ap, undo tra dung clip goc — khong ghi de animation goc. ' +
        'Dung tab QA Repair de phat hien loi → duyet de xuat → ap → chay test lai (retestAfterRepair).</div>' +
        '<div class="btns"><button class="btn sec" id="qadOpenRepair">Mo tab QA Repair</button></div>' +
        '<div class="note">Tam thoi (khi chua mo tab Repair): sua tay o tab Timeline/Dope Sheet (co Undo Ctrl+Z), hoac dung Secondary/Constraints/FootLock da co; chay test lai sau khi sua.</div>';
      $('qadOpenRepair').onclick = function () { const b = document.querySelector('#tabs button[data-t="qarepair"]'); if (b) b.click(); else status('Tab QA Repair chua co — cho module 130_ui_qarepair.js.'); };
    } else if (activeTab === 'beforeafter') {
      const ss = A.QAVIDEO ? A.QAVIDEO.listSessions() : [];
      p.innerHTML = '<div class="note">Session video: <b>' + ss.length + '</b>. De so sanh truoc/sau: chon Before clip + After clip o Video Recorder roi bam "Render cap Before/After (2-up PNG)". ' +
        (ss.length ? 'Session moi nhat: #' + ss[ss.length - 1].id + ' ' + esc(ss[ss.length - 1].clipName) + ' · ' + ss[ss.length - 1].status : 'Chua co session nao.') + '</div>';
    } else if (activeTab === 'video') {
      const ss = A.QAVIDEO ? A.QAVIDEO.listSessions() : [];
      if (!ss.length) { p.innerHTML = '<div class="note">Chua co session video nao — quay/render o Video Recorder ben tren.</div>'; return; }
      p.innerHTML = ss.map(s => '<div class="row"><span class="mono">#' + s.id + ' ' + esc(s.clipName) + ' · ' + s.mode + ' · ' + s.format + ' ' + s.resolution + ' @ ' + s.fps + 'fps · frame ' + s.startFrame + '–' + s.endFrame + ' · ' + s.status + '</span></div>').join('');
    } else if (activeTab === 'history') {
      const h = K.listHistory();
      p.innerHTML = h.length ? h.map(r => '<div class="row"><span class="mono">#' + r.id + ' · ' + esc(r.date.slice(0, 19)) + ' · ' + esc(r.label) + ' · ' + r.summary.pass + ' PASS / ' + r.summary.fail + ' FAIL / ' + r.summary.total + '</span><button class="btn sec" data-hist="' + r.id + '">Xem</button></div>').join('') : '<div class="note">Chua co lich su trong phien — nhap bao cao JSON hoac chay test roi thu thap.</div>';
      p.querySelectorAll('[data-hist]').forEach(b => { b.onclick = function () {
        const rec = K.listHistory().filter(r => r.id === +b.getAttribute('data-hist'))[0];
        if (!rec) return;
        cur = { rows: rec.rows, warnings: [], summary: rec.summary };
        $('qadOut').textContent = 'Da nap lich su #' + rec.id + ' (' + rec.label + '): ' + rec.summary.pass + ' PASS / ' + rec.summary.fail + ' FAIL / ' + rec.summary.total + ' muc.';
        setTab('overview');
      }; });
    } else if (activeTab === 'export') {
      p.innerHTML = '<div class="note">Xuat bao cao tu ket qua da thu thap (' + rows.length + ' muc). ' +
        'PDF: <b>chua co</b> (repo chua co jsPDF/thu vien PDF) — dung HTML Report roi in ra PDF bang trinh duyet. ' +
        'MP4 Review Video: <b>chi qua FFmpeg offline</b> (lenh o duoi).</div>' +
        '<div class="btns"><button class="btn sec" id="qadExpHtml">HTML Report</button>' +
        '<button class="btn sec" id="qadExpJson">JSON Report</button>' +
        '<button class="btn sec" id="qadExpCsv">CSV Report</button>' +
        '<button class="btn sec" id="qadExpPdf">PDF Report</button>' +
        '<button class="btn sec" id="qadExpMp4">MP4 Review Video (lenh FFmpeg)</button></div>' +
        '<div class="note" id="qadExpOut"></div>';
      const need = function () { if (!rows.length) { $('qadExpOut').textContent = 'Chua co ket qua — thu thap truoc.'; return false; } return true; };
      $('qadExpHtml').onclick = function () { if (!need()) return; A.dl(K.toHTML(rows, { clip: S.anim ? S.anim.name : '' }), 'qa_report.html', 'text/html'); $('qadExpOut').textContent = 'Da tai HTML Report (' + rows.length + ' muc).'; };
      $('qadExpJson').onclick = function () { if (!need()) return; A.dl(JSON.stringify(K.toJSONReport(rows, { clip: S.anim ? S.anim.name : '' }), null, 2), 'qa_report.json', 'application/json'); $('qadExpOut').textContent = 'Da tai JSON Report.'; };
      $('qadExpCsv').onclick = function () { if (!need()) return; A.dl(K.toCSV(rows), 'qa_report.csv', 'text/csv'); $('qadExpOut').textContent = 'Da tai CSV Report.'; };
      $('qadExpPdf').onclick = function () { const r = K.toPDF(); $('qadExpOut').textContent = r.reason; status(r.reason); };
      $('qadExpMp4').onclick = function () { const r = K.reviewVideoCmd('.', S.anim ? S.anim.fps : 30, 'qa_review'); $('qadExpOut').textContent = 'FFmpeg (chay offline): ' + r.cmd + ' — ' + r.note; };
    }
  }

  $('qadTabs').onclick = function (e) {
    const b = e.target.closest ? e.target.closest('[data-qtab]') : null;
    if (b) setTab(b.getAttribute('data-qtab'));
  };
  $('qadCollect').onclick = function () {
    const c = K.collect();
    cur = { rows: c.rows, warnings: c.warnings, summary: K.summarize(c.rows) };
    K.recordRun(c.rows, 'collect ' + new Date().toISOString().slice(0, 19));
    $('qadOut').textContent = 'Da thu thap ' + c.rows.length + ' muc: ' + cur.summary.pass + ' PASS / ' + cur.summary.fail + ' FAIL / ' + cur.summary.warn + ' WARN · Frame loi: ' + (cur.summary.failedFrames.length ? cur.summary.failedFrames.map(f => 'f' + f.frame).join(', ') : 'khong co') + (c.warnings.length ? ' · Canh bao: ' + c.warnings.join(' | ') : '');
    status('QA Dashboard: da thu thap ' + c.rows.length + ' muc ket qua.');
    log('QADASH collect: ' + c.rows.length + ' rows, warnings: ' + c.warnings.join(' | '));
    setTab('overview');
  };
  $('qadRunQa').onclick = function () {
    const r = K.runQaEngineRows();
    if (!r.ok) { $('qadOut').textContent = r.reason; status(r.reason); return; }
    cur = { rows: r.rows, warnings: [], summary: K.summarize(r.rows) };
    K.recordRun(r.rows, 'QA.runGroups ' + (r.clip || '') + ' ' + new Date().toISOString().slice(0, 19));
    $('qadOut').textContent = 'QA Engine (123) chay xong tren clip "' + (r.clip || '?') + '": ' + cur.summary.pass + ' PASS / ' + cur.summary.fail + ' FAIL / ' + cur.summary.warn + ' WARN / ' + cur.summary.info + ' INFO / ' + cur.summary.total + ' muc (totals: ' + JSON.stringify(r.totals) + ').';
    status('QA Engine: ' + cur.summary.pass + ' PASS / ' + cur.summary.fail + ' FAIL tren clip ' + (r.clip || '?'));
    log('QADASH runQaEngine: ' + r.rows.length + ' rows');
    setTab('overview');
  };
  $('qadImport').onchange = function () {
    const f = this.files && this.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = function () {
      try {
        const data = JSON.parse(r.result);
        const res = K.addImportedReport(data, f.name);
        if (!res.ok) { $('qadOut').textContent = res.reason; return; }
        cur = { rows: res.record.rows, warnings: [], summary: res.record.summary };
        $('qadOut').textContent = 'Da nhap ' + f.name + ': ' + res.record.summary.pass + ' PASS / ' + res.record.summary.fail + ' FAIL / ' + res.record.summary.total + ' muc.';
        setTab('overview');
      } catch (e) { $('qadOut').textContent = 'File JSON khong doc duoc: ' + e.message; }
    };
    r.readAsText(f);
  };
  $('qadSelf').onclick = function () {
    const r = K.selfCheck();
    $('qadSelfOut').textContent = 'QADASH.selfCheck: ' + r.pass + ' PASS / ' + r.fail + ' FAIL / ' + r.total + ' — ' + r.checks.filter(c => !c.ok).map(c => c.name).join('; ');
    status('QADASH selfCheck: ' + r.pass + '/' + r.total + ' PASS');
    log('QADASH selfCheck', JSON.stringify(r));
  };

  setTab('overview');
})();
