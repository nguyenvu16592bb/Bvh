"use strict";
/* ===================================================================================
   104_ui_timeline.js — giao diện §9 · ANIMATION EDITOR (Đội 7)
   Panel dưới viewport (layout §17: Bottom = Timeline / Dope Sheet / Graph Editor),
   TÁCH KHỎI viewport 3D — chèn ngay sau thanh .timeline sẵn có của shell, fallback
   append vào body nếu shell CaRong.html khác. IIFE, tiền tố id: tl*.
   Mọi thao tác sửa clip đi qua clipEdit (snapshot + A.U.undo như 93_ui_constraints.js).
   Phát lại dùng chung S.playing / S.frame / #bPlay / #scrub của trang (12_ui.js),
   không viết player riêng. Canvas dope/graph vẽ bằng 2D, tương thích Chrome cũ
   (không optional chaining trong HTML inline), cuộn ngang được ở mobile 390px.

   Mount cho đội tích hợp: file tự mount khi nạp (sau 12_ui.js). API:
   window.BVHAPP.TIMELINE_UI = { refresh, selectJoint, setTab, panel }.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A ? A.S : null;
  const $ = id => document.getElementById(id);
  if (!A || !S || !A.TIMELINE) return;
  const K = A.TIMELINE;
  const log = A.log, status = A.status;
  const esc = s => A.esc ? A.esc(s) : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const frameK = () => S.anim ? Math.max(0, Math.min(S.anim.n - 1, Math.round(S.frame))) : 0;
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };
  const needAnim = () => { const sc = needSc(); if (!sc) return null; if (!S.anim) { status('Chưa có clip — bấm “Tạo clip mới”'); return null; } return sc; };
  function clipEdit(fn, label) {
    const sc = S.target; if (!sc || !S.anim) return status('Chưa có clip');
    try {
      const snap = POSE.snapshot(S.anim, sc.joints); fn(sc, S.anim);
      S.anim._tlVer = (S.anim._tlVer || 0) + 1; // cache dopeRows hết hạn
      if (A.U && A.U.undo) { A.U.undo.push({ anim: S.anim, snap }); if (A.U.undo.length > 60) A.U.undo.shift(); A.U.redo = []; A.U.ver++; }
      status(label); log('TIMELINE: ' + label); refresh();
    } catch (e) { log('TIMELINE lỗi:', e.message); status('Lỗi: ' + e.message); }
  }

  /* ---------- dựng panel dưới ---------- */
  const panel = document.createElement('section');
  panel.id = 'tlPro';
  panel.innerHTML = `
  <style>
    #tlPro{border-top:1px solid var(--line,#2a3140);background:var(--panel,#141821);padding:6px 10px 10px;font-size:12.5px}
    #tlPro .tlhead{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    #tlPro .tlhead b{font-size:13px}
    #tlPro .tltabs{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none}
    #tlPro .tltabs button{background:none;border:0;border-bottom:2px solid transparent;padding:6px 10px;color:var(--mut,#8a93a6);cursor:pointer;font-weight:600;white-space:nowrap}
    #tlPro .tltabs button.on{color:var(--txt,#e8ecf3);border-bottom-color:var(--acc,#4a90e2)}
    #tlPro .tlpage{display:none;margin-top:6px}
    #tlPro .tlpage.on{display:block}
    #tlPro .tlscroll{overflow-x:auto;max-width:100%}
    #tlPro canvas{display:block;background:#0d1117;border:1px solid var(--line,#2a3140);border-radius:6px;touch-action:none}
    #tlPro .tlnum{font-family:monospace;font-size:12px}
    #tlPro select,#tlPro input[type=number],#tlPro input[type=text]{max-width:150px}
    @media (max-width:480px){ #tlPro{padding:6px} #tlPro .row{flex-wrap:wrap} }
  </style>
  <div class="tlhead"><b>🎬 Animation Editor (§9)</b>
    <span class="note" id="tlClipName">—</span>
    <span style="flex:1"></span>
    <button class="btn sec" id="tlCollapse" title="Thu gọn / mở rộng panel">Thu gọn</button>
  </div>
  <div id="tlBody">
    <div class="tltabs" id="tlTabs">
      <button data-t="trans" class="on">Timeline</button>
      <button data-t="dope">Dope Sheet</button>
      <button data-t="graph">Graph Editor</button>
      <button data-t="layer">Layers · Clips</button>
    </div>

    <div class="tlpage on" id="tlPg-trans">
      <div class="row">
        <button class="btn" id="tlPlay" title="Phát / dừng (dùng chung player của trang)">▶ Phát</button>
        <button class="btn sec" id="tlPrev">⟨ 1f</button><button class="btn sec" id="tlNext">1f ⟩</button>
        <button class="btn sec" id="tlPrev10">⟨ 10f</button><button class="btn sec" id="tlNext10">10f ⟩</button>
        <input type="range" id="tlScrub" min="0" max="0" step="1" value="0" style="flex:1;min-width:120px" title="Tua frame">
        <span class="tlnum" id="tlCode">0 / 0 · 0.00 s</span>
        <label>Tốc độ</label><select id="tlSpeed"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option></select>
        <label><input type="checkbox" id="tlLoop" checked> Lặp</label>
      </div>
      <div class="row"><label>Clip</label><select id="tlClipSel" style="flex:1;min-width:140px"></select>
        <button class="btn sec" id="tlLoopErr">Đo vòng lặp</button>
        <label>Blend</label><input type="number" id="tlLoopBlend" value="8" min="2" max="60" style="max-width:60px">
        <button class="btn sec" id="tlMakeLoop">Khép vòng</button>
        <span class="note" id="tlLoopOut">—</span>
      </div>
      <div class="row"><label>Vùng lặp (frame)</label><input type="number" id="tlRange0" value="0" min="0" style="max-width:64px">
        <span class="mono">→</span><input type="number" id="tlRange1" value="0" min="0" style="max-width:64px">
        <button class="btn sec" id="tlRangeSet">Đặt vùng lặp</button><button class="btn sec" id="tlRangeClear">Xoá vùng</button>
        <span class="note" id="tlRangeOut">Phát cả clip.</span>
        <label>FPS</label><select id="tlFps"><option>15</option><option>24</option><option selected>30</option><option>60</option></select>
        <button class="btn sec" id="tlFpsGo">Đổi FPS (resample)</button>
      </div>
      <div class="row"><label>Event tại frame</label><input type="number" id="tlEvF" value="0" min="0" style="max-width:64px">
        <input type="text" id="tlEvName" placeholder="tên event (vd. footstep, hit)" style="flex:1">
        <button class="btn sec" id="tlEvAdd">+ Event</button><span class="note" id="tlEvList">—</span>
      </div>
      <div class="row"><label>Marker frame</label><input type="number" id="tlMkF" value="0" min="0" style="max-width:70px">
        <input type="text" id="tlMkLabel" placeholder="nhãn (vd. chạm đất)" style="flex:1">
        <button class="btn sec" id="tlMkAdd">+ Marker</button><span class="note" id="tlMkList">—</span>
      </div>
    </div>

    <div class="tlpage" id="tlPg-dope">
      <div class="row"><label>Khớp</label><select id="tlDopeJoint" style="flex:1;min-width:140px"></select>
        <label>Kênh</label><select id="tlDopeCh"><option value="r">Xoay</option><option value="t">Vị trí</option><option value="s">Tỉ lệ (scale)</option></select>
        <label>Nội suy</label><select id="tlDopeMode">
          <option value="auto">Auto (Catmull-Rom)</option><option value="linear">Linear</option>
          <option value="bezier">Bezier</option><option value="hermite">Hermite</option>
          <option value="easeIn">Ease In</option><option value="easeOut">Ease Out</option><option value="smooth">Smooth</option>
        </select>
        <button class="btn sec" id="tlKeyAdd">+ Key frame này</button>
      </div>
      <div class="tlscroll"><canvas id="tlDopeCv" width="800" height="150"></canvas></div>
      <div class="row">
        <button class="btn sec" id="tlCopy">Sao chép key</button><button class="btn sec" id="tlPaste">Dán key</button>
        <button class="btn sec" id="tlDupKey">Nhân đôi key</button>
        <button class="btn sec" id="tlMirror">Gương key L↔R</button>
        <button class="btn sec" id="tlReverse">Đảo ngược clip</button>
        <label>Retime ×</label><input type="number" id="tlRetimeF" value="2" step="0.25" min="0.25" max="4" style="max-width:64px">
        <button class="btn sec" id="tlRetime">Co/giãn clip</button>
        <button class="btn sec" id="tlDelKey">Xoá key đã chọn</button>
        <span class="note" id="tlDopeOut">Bấm vào key để chọn · kéo ngang để dời · bấm nền để thêm key · bấm tên hàng để chọn khớp.</span>
      </div>
    </div>

    <div class="tlpage" id="tlPg-graph">
      <div class="row"><label>Khớp</label><select id="tlGraphJoint" style="flex:1;min-width:140px"></select>
        <label>Kênh</label><select id="tlGraphCh">
          <option value="rx">Xoay X (°)</option><option value="ry">Xoay Y (°)</option><option value="rz">Xoay Z (°)</option>
          <option value="tx">Vị trí X (m)</option><option value="ty">Vị trí Y (m)</option><option value="tz">Vị trí Z (m)</option>
          <option value="sx">Tỉ lệ X</option><option value="sy">Tỉ lệ Y</option><option value="sz">Tỉ lệ Z</option>
        </select>
        <span class="note">Kéo key lên/xuống để đổi giá trị · kéo tay cầm (handle) để đổi tangent.</span>
      </div>
      <div class="tlscroll"><canvas id="tlGraphCv" width="800" height="220"></canvas></div>
      <div class="row">
        <button class="btn sec" id="tlGraphSmooth">Làm mượt đường cong</button>
        <button class="btn sec" id="tlGraphDenoise">Khử nhiễu (cắt spike)</button>
        <button class="btn sec" id="tlGraphOvershoot">Sửa overshoot</button>
        <span class="note" id="tlGraphOut">—</span>
      </div>
    </div>

    <div class="tlpage" id="tlPg-layer">
      <div class="row"><button class="btn sec" id="tlClipNew">+ Tạo clip mới (đứng thở)</button>
        <input type="text" id="tlClipRename" placeholder="tên mới" style="flex:1">
        <button class="btn sec" id="tlClipRen">Đổi tên</button>
        <button class="btn sec" id="tlClipDup">Nhân bản</button>
        <button class="btn sec" id="tlClipDel">Xoá clip</button>
      </div>
      <div class="row"><label>Blend A→B</label><select id="tlBlendA"></select><select id="tlBlendB"></select>
        <label>t</label><input type="range" id="tlBlendT" min="0" max="100" value="50" style="flex:1;min-width:80px"><span class="tlnum" id="tlBlendTN">50%</span>
        <button class="btn sec" id="tlBlendGo">Tạo clip blend</button>
        <label>Overlap</label><input type="number" id="tlXfOv" value="10" min="1" max="60" style="max-width:60px">
        <button class="btn sec" id="tlXfGo">Nối crossfade</button>
      </div>
      <div class="row"><label>Layer</label><select id="tlLayerMode"><option value="additive">Additive</option><option value="override">Override</option></select>
        <label>Mask</label><select id="tlLayerMask"><option value="all">Toàn thân</option><option value="upper">Thân trên</option><option value="lower">Thân dưới</option><option value="head">Đầu</option><option value="hand">Tay</option><option value="facial">Mặt (→ đầu/cổ)</option></select>
        <label>Weight</label><input type="range" id="tlLayerW" min="0" max="100" value="100" style="flex:1;min-width:80px"><span class="tlnum" id="tlLayerWN">100%</span>
        <button class="btn sec" id="tlLayerAdd">+ Layer từ clip hiện tại</button>
        <button class="btn sec" id="tlLayerBake">Nướng layers → clip mới</button>
      </div>
      <div id="tlLayerList" class="note">Chưa có layer.</div>
      <div id="tlClipList" class="note">—</div>
    </div>
  </div>`;
  const host = document.querySelector('.timeline');
  if (host && host.parentNode) host.parentNode.insertBefore(panel, host.nextSibling);
  else document.body.appendChild(panel);

  /* ---------- trạng thái ---------- */
  const st = { tab: 'trans', joint: null, dopeTrack: null, selKey: null, selRange: null, graphKeys: null, graphSel: null, layers: [] };
  const layersOf = anim => { anim._tlLayers = anim._tlLayers || []; return anim._tlLayers; };

  $('tlCollapse').onclick = () => {
    const b = $('tlBody'), hid = b.style.display === 'none';
    b.style.display = hid ? '' : 'none'; $('tlCollapse').textContent = hid ? 'Thu gọn' : 'Mở rộng';
  };
  $('tlTabs').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    st.tab = b.dataset.t;
    document.querySelectorAll('#tlTabs button').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll('#tlPro .tlpage').forEach(p => p.classList.toggle('on', p.id === 'tlPg-' + st.tab));
    if (st.tab === 'dope') drawDope(); if (st.tab === 'graph') drawGraph();
  };

  /* ---------- transport (dùng chung S) ---------- */
  const syncPlayBtn = () => { $('tlPlay').textContent = S.playing ? '❚❚ Dừng' : '▶ Phát'; const bp = $('bPlay'); if (bp) bp.textContent = S.playing ? '❚❚' : '▶'; };
  $('tlPlay').onclick = () => { if (!S.anim) return status('Chưa có clip'); S.playing = !S.playing; syncPlayBtn(); };
  $('tlPrev').onclick = () => { S.playing = false; syncPlayBtn(); S.frame = Math.max(0, Math.round(S.frame) - 1); syncScrub(); };
  $('tlNext').onclick = () => { S.playing = false; syncPlayBtn(); S.frame = Math.min((S.anim ? S.anim.n : 1) - 1, Math.round(S.frame) + 1); syncScrub(); };
  $('tlPrev10').onclick = () => { S.playing = false; syncPlayBtn(); S.frame = Math.max(0, Math.round(S.frame) - 10); syncScrub(); };
  $('tlNext10').onclick = () => { S.playing = false; syncPlayBtn(); S.frame = Math.min((S.anim ? S.anim.n : 1) - 1, Math.round(S.frame) + 10); syncScrub(); };
  $('tlSpeed').onchange = () => { const sp = $('speed'); if (sp) sp.value = $('tlSpeed').value; };
  $('tlLoop').onchange = () => { /* tick chính của trang luôn loop; checkbox này chỉ ghi nhớ cho makeLoop */ };
  function syncScrub() {
    if (!S.anim) { $('tlCode').textContent = '0 / 0 · 0.00 s'; return; }
    const f = Math.min(S.frame, S.anim.n - 1);
    $('tlScrub').max = S.anim.n - 1; $('tlScrub').value = Math.round(f);
    $('tlCode').textContent = Math.round(f) + ' / ' + (S.anim.n - 1) + ' · ' + (f / S.anim.fps).toFixed(2) + ' s · ' + S.anim.fps + ' fps';
    if (st.tab === 'dope') drawDope(); if (st.tab === 'graph') drawGraph();
  }
  $('tlScrub').oninput = () => { S.playing = false; syncPlayBtn(); S.frame = +$('tlScrub').value; syncScrub(); };
  if (S.hooks) S.hooks.push(() => { syncScrub(); });

  /* ---------- clip select / markers / loop ---------- */
  function fillClipSelects() {
    const sc = S.target; if (!sc) return;
    const opts = (sc.anims || []).map(a => '<option value="' + esc(a.name) + '">' + esc(a.name) + ' (' + a.n + 'f @' + a.fps + 'fps)</option>').join('');
    $('tlClipSel').innerHTML = opts; $('tlBlendA').innerHTML = opts; $('tlBlendB').innerHTML = opts;
    if (S.anim) { $('tlClipSel').value = S.anim.name; $('tlClipName').textContent = S.anim.name + ' · ' + S.anim.n + 'f @ ' + S.anim.fps + 'fps'; }
    renderClipList(); renderMarkers();
  }
  $('tlClipSel').onchange = () => { const a = (S.target.anims || []).find(x => x.name === $('tlClipSel').value); if (a && A.setAnim) A.setAnim(a); };
  function renderClipList() {
    const sc = S.target; if (!sc) { $('tlClipList').textContent = '—'; return; }
    $('tlClipList').innerHTML = K.listClips(sc).map(c =>
      '<div class="row"><span>' + esc(c.name) + '</span><span class="mono">' + c.n + 'f · ' + c.dur.toFixed(2) + 's · ' + c.tracks + ' track</span>' +
      (S.anim && S.anim.name === c.name ? '<b>← đang phát</b>' : '') + '</div>').join('') || 'Chưa có clip.';
  }
  function renderMarkers() {
    const a = S.anim; if (!a) { $('tlMkList').textContent = '—'; return; }
    const ms = K.listMarkers(a);
    $('tlMkList').innerHTML = ms.length ? ms.map(m =>
      '<span class="mono">◆ f' + m.f + ' ' + esc(m.label || '') + ' <button class="btn sec" data-tlmk="' + m.f + '">✕</button></span>').join(' ') : 'Chưa có marker.';
  }
  $('tlMkList').onclick = e => {
    const b = e.target.closest('[data-tlmk]'); if (!b || !S.anim) return;
    K.removeMarker(S.anim, +b.dataset.tlmk); renderMarkers(); status('Đã xoá marker f' + b.dataset.tlmk);
  };
  $('tlMkAdd').onclick = () => {
    if (!S.anim) return status('Chưa có clip');
    K.addMarker(S.anim, +$('tlMkF').value || frameK(), $('tlMkLabel').value);
    renderMarkers(); status('Đã thêm marker');
  };
  $('tlLoopErr').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const r = K.loopError(sc, S.anim);
    $('tlLoopOut').innerHTML = 'Sai số khép vòng: khớp tệ nhất <b>' + r.worstDeg.toFixed(2) + '°</b> (' + esc(r.worstJoint || '') + ')' +
      (r.hipsMm != null ? ' · hông lệch <b>' + r.hipsMm.toFixed(1) + ' mm</b>' : '') + ' → ' + (r.ok ? 'ĐẠT (<2° và <10 mm)' : 'CHƯA KHÉP');
    status('Loop error: ' + r.worstDeg.toFixed(2) + '° / ' + (r.hipsMm != null ? r.hipsMm.toFixed(1) + ' mm' : '—'));
  };
  $('tlMakeLoop').onclick = () => {
    clipEdit((sc, anim) => {
      const r = K.makeLoop(sc, anim, +$('tlLoopBlend').value || 8);
      $('tlLoopOut').innerHTML = 'Đã khép vòng (blend ' + r.blend + 'f): ' + r.before.worstDeg.toFixed(2) + '° → <b>' + r.after.worstDeg.toFixed(2) + '°</b>' +
        (r.after.hipsMm != null ? ' · hông ' + r.before.hipsMm.toFixed(1) + ' → ' + r.after.hipsMm.toFixed(1) + ' mm' : '');
    }, 'Đã khép vòng clip');
  };

  /* ---------- vùng lặp 8.3 + FPS control ---------- */
  function renderRange() {
    const a = S.anim;
    if (!a || !a.loopRange) { $('tlRangeOut').textContent = 'Phát cả clip.'; return; }
    $('tlRangeOut').textContent = 'Đang lặp vùng f' + a.loopRange.in + '–f' + a.loopRange.out + ' (' + (a.loopRange.out - a.loopRange.in + 1) + 'f).';
    $('tlRange0').value = a.loopRange.in; $('tlRange1').value = a.loopRange.out;
  }
  $('tlRangeSet').onclick = () => {
    if (!S.anim) return status('Chưa có clip');
    const r = K.setLoopRange(S.anim, +$('tlRange0').value, +$('tlRange1').value);
    renderRange();
    status('Đã đặt vùng lặp f' + r.in + '–f' + r.out);
  };
  $('tlRangeClear').onclick = () => {
    if (!S.anim) return status('Chưa có clip');
    K.setLoopRange(S.anim, null, null); renderRange(); status('Đã xoá vùng lặp — phát cả clip');
  };
  /* ép player chính của trang chỉ phát trong vùng lặp (hook chạy mỗi tick, 12_ui.js) */
  if (S.hooks) S.hooks.push(() => {
    const a = S.anim;
    if (a && a.loopRange && S.playing) {
      if (S.frame > a.loopRange.out) S.frame = a.loopRange.in;
      if (S.frame < a.loopRange.in) S.frame = a.loopRange.in;
    }
  });
  $('tlFpsGo').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const fps = +$('tlFps').value;
    try {
      const na = K.changeFps(sc, S.anim, fps);
      const i = sc.anims.indexOf(S.anim); if (i >= 0) sc.anims[i] = na;
      if (A.setAnim) A.setAnim(na);
      fillClipSelects();
      status('Đã đổi FPS ' + S.anim.fps + ' → ' + fps + ' (resample: ' + na.n + 'f)');
    } catch (e) { status('Lỗi: ' + e.message); }
  };

  /* ---------- animation events 8.1 ---------- */
  function renderEvents() {
    const a = S.anim; if (!a) { $('tlEvList').textContent = '—'; return; }
    const evs = K.listEvents(a);
    $('tlEvList').innerHTML = evs.length ? evs.map(e =>
      '<span class="mono">⚑ f' + e.f + ' ' + esc(e.name) + ' <button class="btn sec" data-tlev="' + e.f + '|' + esc(e.name) + '">✕</button></span>').join(' ') : 'Chưa có event.';
  }
  $('tlEvList').onclick = e => {
    const b = e.target.closest('[data-tlev]'); if (!b || !S.anim) return;
    const parts = b.dataset.tlev.split('|');
    K.removeEvent(S.anim, +parts[0], parts.slice(1).join('|')); renderEvents();
    status('Đã xoá event f' + parts[0]);
  };
  $('tlEvAdd').onclick = () => {
    if (!S.anim) return status('Chưa có clip');
    try {
      K.addEvent(S.anim, +$('tlEvF').value || frameK(), $('tlEvName').value);
      renderEvents(); status('Đã thêm event "' + $('tlEvName').value + '" tại f' + (+$('tlEvF').value || frameK()));
    } catch (e) { status('Lỗi: ' + e.message); }
  };
  /* bắn event khi phát qua đúng frame (log + status, mỗi frame 1 lần) */
  let _lastEvFrame = -1;
  if (S.hooks) S.hooks.push(() => {
    const a = S.anim; if (!a) return;
    const f = frameK();
    if (f === _lastEvFrame) return;
    _lastEvFrame = f;
    const evs = K.eventsAt(a, f);
    for (const e of evs) { status('⚑ Event f' + f + ': ' + e.name); log('TIMELINE event f' + f + ': ' + e.name); }
  });

  /* ---------- joint selects ---------- */
  function fillJointSelects() {
    const sc = S.target; if (!sc) return;
    const R = SK.roles(sc);
    const opts = sc.joints.map(j => {
      const role = Object.keys(R).find(r => R[r] === j);
      return '<option value="' + j + '">' + esc(sc.nodes[j].name) + (role ? ' (' + role + ')' : '') + '</option>';
    }).join('');
    $('tlDopeJoint').innerHTML = opts; $('tlGraphJoint').innerHTML = opts;
    if (st.joint == null) st.joint = R.hips != null ? R.hips : sc.joints[0];
    $('tlDopeJoint').value = String(st.joint); $('tlGraphJoint').value = String(st.joint);
  }
  $('tlDopeJoint').onchange = () => { st.joint = +$('tlDopeJoint').value; $('tlGraphJoint').value = String(st.joint); loadDopeTrack(); };
  $('tlGraphJoint').onchange = () => { st.joint = +$('tlGraphJoint').value; $('tlDopeJoint').value = String(st.joint); loadDopeTrack(); drawGraph(); };
  $('tlDopeCh').onchange = loadDopeTrack;
  $('tlGraphCh').onchange = drawGraph;

  function loadDopeTrack() {
    const sc = needAnim(); if (!sc) { st.dopeTrack = null; return; }
    const ch = $('tlDopeCh').value;
    st.dopeTrack = K.extractKeys(S.anim, st.joint, ch, ch === 'r' ? 1 : ch === 's' ? 0.001 : 0.0005);
    st.selKey = null; st.selRange = null;
    drawDope();
    $('tlDopeOut').textContent = 'Track ' + sc.nodes[st.joint].name + ' (' + (ch === 'r' ? 'xoay' : ch === 's' ? 'tỉ lệ' : 'vị trí') + '): ' + st.dopeTrack.keys.length + ' key.';
  }

  /* ---------- dope sheet canvas — MULTI-TRACK (8.3) ---------- */
  const dopeCv = $('tlDopeCv'), dctx = dopeCv.getContext('2d');
  const PXF = 7; // px / frame
  const ROWH = 18;
  /* hàng: Root Motion (hông XYZ) đầu tiên, rồi 1 hàng / khớp có track xoay */
  function dopeRows() {
    const sc = S.target, anim = S.anim; if (!sc || !anim) return [];
    const rows = [];
    const R = SK.roles(sc);
    if (R.hips != null) {
      const rk = K.extractKeys(anim, R.hips, 't', 0.0005);
      if (rk.keys.length) rows.push({ label: 'Root Motion · hông', j: R.hips, ch: 't', keys: rk.keys, track: rk, isRoot: true });
    }
    for (const j of sc.joints) {
      if (j === R.hips) continue;
      const tk = K.extractKeys(anim, j, 'r', 1);
      if (tk.keys.length > 1) rows.push({ label: sc.nodes[j].name, j, ch: 'r', keys: tk.keys, track: tk });
    }
    return rows;
  }
  function dopeGeom() {
    const n = S.anim ? S.anim.n : 1;
    const rows = st._rows || [];
    const w = Math.max(dopeCv.parentNode.clientWidth - 4, n * PXF + 130);
    const h = 30 + rows.length * ROWH + 16;
    return { w, h, n, x0: 118, top: 22 };
  }
  function sizeCanvas(cv, w, h) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return ctx;
  }
  function drawDope() {
    if (!S.anim || !st.dopeTrack) return;
    // cache hàng: chỉ trích xuất lại key khi clip bị sửa (clipEdit tăng _tlVer)
    if (!st._rows || st._rowsVer !== S.anim._tlVer || st._rowsAnim !== S.anim) {
      st._rows = dopeRows(); st._rowsVer = S.anim._tlVer; st._rowsAnim = S.anim;
    }
    // đồng bộ track chi tiết với hàng đang chọn (keys mới nhất sau mỗi lần sửa)
    const selRow = st._rows.find(r => r.j === st.joint && r.ch === $('tlDopeCh').value);
    if (selRow) st.dopeTrack = selRow.track;
    const g = dopeGeom(), ctx = sizeCanvas(dopeCv, g.w, g.h);
    ctx.clearRect(0, 0, g.w, g.h);
    ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, g.w, g.h);
    const X = f => g.x0 + f * PXF;
    // thước frame
    ctx.fillStyle = '#8a93a6'; ctx.font = '10px monospace';
    for (let f = 0; f < g.n; f += Math.max(1, Math.round(g.n / 12))) { ctx.fillRect(X(f), g.top - 6, 1, 8); ctx.fillText(String(f), X(f) + 2, g.top - 8); }
    // markers
    for (const m of K.listMarkers(S.anim)) { ctx.fillStyle = m.color || '#f5a623'; ctx.beginPath(); ctx.moveTo(X(m.f), g.top + 2); ctx.lineTo(X(m.f) + 5, g.top + 10); ctx.lineTo(X(m.f) - 5, g.top + 10); ctx.fill(); }
    // events
    for (const e of K.listEvents(S.anim)) { ctx.fillStyle = '#e5484d'; ctx.fillText('⚑', X(e.f) - 3, g.top + 10); }
    // từng hàng
    st._rows.forEach((row, ri) => {
      const y = g.top + 8 + ri * ROWH + ROWH / 2;
      const isSel = row.j === st.joint && row.ch === $('tlDopeCh').value;
      if (isSel) { ctx.fillStyle = 'rgba(74,144,226,.12)'; ctx.fillRect(0, y - ROWH / 2, g.w, ROWH); }
      ctx.fillStyle = isSel ? '#e8ecf3' : '#8a93a6'; ctx.font = (isSel ? 'bold ' : '') + '11px sans-serif';
      ctx.fillText(row.label.slice(0, 16), 4, y + 4);
      ctx.strokeStyle = '#3a4150'; ctx.beginPath(); ctx.moveTo(X(0), y); ctx.lineTo(X(g.n - 1), y); ctx.stroke();
      for (const k of row.keys) {
        const sel = st.selKey != null && st.selKey.f === k.f && isSel;
        ctx.fillStyle = sel ? '#f5a623' : (row.isRoot ? '#2f9e6e' : '#4a90e2');
        ctx.beginPath(); ctx.moveTo(X(k.f), y - 6); ctx.lineTo(X(k.f) + 5, y); ctx.lineTo(X(k.f), y + 6); ctx.lineTo(X(k.f) - 5, y); ctx.fill();
        if (sel) { ctx.strokeStyle = '#fff'; ctx.stroke(); }
      }
    });
    // playhead
    ctx.strokeStyle = '#e5484d'; ctx.beginPath(); ctx.moveTo(X(frameK()), 0); ctx.lineTo(X(frameK()), g.h); ctx.stroke();
    ctx.fillStyle = '#8a93a6'; ctx.font = '10px monospace';
    ctx.fillText(st._rows.length + ' track · frame ' + frameK() + ' · ' + (st.dopeTrack ? st.dopeTrack.keys.length + ' key (hàng đang chọn)' : ''), 4, g.h - 4);
  }
  let dragKey = null;
  function dopeRowAt(e) {
    const r = dopeCv.getBoundingClientRect(), g = dopeGeom();
    const f = Math.round((e.clientX - r.left - g.x0) / PXF);
    const ri = Math.floor((e.clientY - r.top - g.top - 8) / ROWH);
    return { f, row: (st._rows || [])[ri] || null, g };
  }
  dopeCv.addEventListener('pointerdown', e => {
    if (!S.anim) return;
    const hit = dopeRowAt(e);
    if (!hit.row || hit.f < 0 || hit.f >= hit.g.n) return;
    const row = hit.row;
    // chọn hàng → đổi khớp/kênh chi tiết
    if (row.j !== st.joint || row.ch !== $('tlDopeCh').value) {
      st.joint = row.j; st.dopeTrack = row.track;
      $('tlDopeJoint').value = String(row.j); $('tlGraphJoint').value = String(row.j);
      $('tlDopeCh').value = row.ch;
      st.selKey = null;
    }
    const k = row.keys.find(k => Math.abs(k.f - hit.f) <= 1);
    if (k) { st.selKey = k; dragKey = { k, track: row.track, startF: hit.f, origF: k.f, moved: false }; }
    else { // bấm nền: thêm key tại frame đó từ tư thế hiện tại
      clipEdit((sc, anim) => {
        const nk = K.keyAt(sc, anim, row.j, row.ch, hit.f, $('tlDopeMode').value);
        K.insertKey(row.track, nk);
        K.applyKeys(anim, sc, row.track);
        st.selKey = nk;
      }, 'Đã thêm key f' + hit.f + ' (' + S.target.nodes[row.j].name + ')');
    }
    drawDope();
  });
  dopeCv.addEventListener('pointermove', e => {
    if (!dragKey) return;
    const r = dopeCv.getBoundingClientRect(), g = dopeGeom();
    const f = Math.max(0, Math.min(g.n - 1, Math.round((e.clientX - r.left - g.x0) / PXF)));
    if (f !== dragKey.k.f) { dragKey.k.f = f; dragKey.moved = true; dragKey.track.keys.sort((a, b) => a.f - b.f); drawDope(); }
  });
  dopeCv.addEventListener('pointerup', () => {
    if (!dragKey) return;
    const dk = dragKey; dragKey = null;
    if (dk.moved) clipEdit((sc, anim) => { K.applyKeys(anim, sc, dk.track); }, 'Đã dời key f' + dk.origF + ' → f' + dk.k.f);
    drawDope();
  });
  $('tlKeyAdd').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    clipEdit((sc2, anim) => {
      const nk = K.keyAt(sc2, anim, st.joint, $('tlDopeCh').value, frameK(), $('tlDopeMode').value);
      K.insertKey(st.dopeTrack, nk); K.applyKeys(anim, sc2, st.dopeTrack); st.selKey = nk;
    }, 'Đã thêm key f' + frameK());
  };
  $('tlDopeMode').onchange = () => {
    if (!st.selKey) return status('Chọn 1 key trên dope sheet trước');
    st.selKey.mode = $('tlDopeMode').value;
    clipEdit((sc, anim) => { K.applyKeys(anim, sc, st.dopeTrack); }, 'Đã đổi nội suy key f' + st.selKey.f + ' → ' + st.selKey.mode);
  };
  $('tlCopy').onclick = () => {
    if (!st.dopeTrack) return status('Chưa có track');
    const f0 = st.selKey ? st.selKey.f : 0, f1 = st.selKey ? st.selKey.f : S.anim.n - 1;
    const n = K.copyKeys(st.dopeTrack, f0, f1);
    $('tlDopeOut').textContent = n ? 'Đã sao chép ' + n + ' key (từ f' + f0 + ').' : 'Không có key trong vùng.';
    status(n ? 'Đã sao chép ' + n + ' key' : 'Không có key để sao chép');
  };
  $('tlPaste').onclick = () => {
    if (!st.dopeTrack) return status('Chưa có track');
    clipEdit((sc, anim) => {
      const n = K.pasteKeys(st.dopeTrack, frameK());
      K.applyKeys(anim, sc, st.dopeTrack);
      $('tlDopeOut').textContent = 'Đã dán ' + n + ' key tại f' + frameK() + '.';
    }, 'Đã dán key tại f' + frameK());
  };
  $('tlMirror').onclick = () => {
    if (!st.dopeTrack) return status('Chưa có track');
    clipEdit((sc, anim) => {
      const m = K.mirrorKeys(sc, anim, st.dopeTrack);
      st.dopeTrack = m; st.joint = m.j;
      $('tlDopeJoint').value = String(m.j); $('tlGraphJoint').value = String(m.j);
      K.applyKeys(anim, sc, m);
      $('tlDopeOut').textContent = 'Đã gương track sang ' + sc.nodes[m.j].name + ' (' + m.keys.length + ' key).';
    }, 'Đã gương keyframe L↔R');
  };
  $('tlRetime').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const f = +$('tlRetimeF').value || 2;
    clipEdit((sc2, anim) => {
      const na = K.retimeAnim(sc2, anim, f);
      const i = sc2.anims.indexOf(anim); if (i >= 0) sc2.anims[i] = na;
      if (S.anim === anim && A.setAnim) A.setAnim(na);
      $('tlDopeOut').textContent = 'Retime ×' + f + ': ' + anim.n + 'f → ' + na.n + 'f.';
    }, 'Đã co/giãn clip ×' + f);
  };
  $('tlDelKey').onclick = () => {
    if (!st.dopeTrack || !st.selKey) return status('Chọn 1 key trên dope sheet trước');
    const f = st.selKey.f;
    clipEdit((sc, anim) => { K.deleteKeys(st.dopeTrack, [f]); K.applyKeys(anim, sc, st.dopeTrack); st.selKey = null; }, 'Đã xoá key f' + f);
  };
  $('tlDupKey').onclick = () => {
    if (!st.dopeTrack || !st.selKey) return status('Chọn 1 key trên dope sheet trước');
    const f = st.selKey.f, to = frameK();
    if (to === f) return status('Đang ở đúng frame của key — tua sang frame khác rồi bấm Nhân đôi');
    clipEdit((sc, anim) => {
      K.duplicateKey(st.dopeTrack, f, to); K.applyKeys(anim, sc, st.dopeTrack);
      $('tlDopeOut').textContent = 'Đã nhân đôi key f' + f + ' → f' + to + '.';
    }, 'Đã nhân đôi key f' + f + ' → f' + to);
  };
  $('tlReverse').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const rev = K.reverseAnim(S.anim);
    sc.anims.push(rev);
    if (A.setAnim) A.setAnim(rev);
    fillClipSelects();
    status('Đã đảo ngược clip → "' + rev.name + '" (' + rev.n + 'f, markers/events cũng đảo)');
  };

  /* ---------- graph editor: Euler cục bộ / vị trí theo frame ---------- */
  function graphSeries() {
    const sc = S.target, anim = S.anim; if (!sc || !anim) return null;
    const ch = $('tlGraphCh').value, comp = { rx: 0, ry: 1, rz: 2, tx: 0, ty: 1, tz: 2, sx: 0, sy: 1, sz: 2 }[ch];
    const isRot = ch[0] === 'r', isScale = ch[0] === 's';
    const vals = [];
    for (let k = 0; k < anim.n; k++) {
      if (isScale) { const tr = anim.tracks.get(st.joint); vals.push(tr && tr.s ? tr.s[k * 3 + comp] : 1); continue; }
      const p = POSE.sample(sc, anim, k);
      vals.push(isRot ? POSE.localEuler(p, st.joint)[comp] : p.t[st.joint][comp]);
    }
    // unwrap Euler để đường cong không nhảy ±360°
    if (isRot) for (let k = 1; k < vals.length; k++) {
      while (vals[k] - vals[k - 1] > 180) vals[k] -= 360;
      while (vals[k] - vals[k - 1] < -180) vals[k] += 360;
    }
    return { ch, comp, isRot, isScale, vals };
  }
  function graphKeys() {
    const s = graphSeries(); if (!s) return null;
    const tol = s.isRot ? 0.5 : s.isScale ? 0.002 : 0.0005;
    const keys = [{ f: 0, v: s.vals[0], mode: 'auto', inT: null, outT: null }];
    let last = s.vals[0], lastF = 0;
    for (let k = 1; k < s.vals.length - 1; k++) {
      if (Math.abs(s.vals[k] - last) > tol) { keys.push({ f: k, v: s.vals[k], mode: 'auto', inT: null, outT: null }); last = s.vals[k]; lastF = k; }
    }
    if (lastF !== s.vals.length - 1) keys.push({ f: s.vals.length - 1, v: s.vals[s.vals.length - 1], mode: 'auto', inT: null, outT: null });
    return { ...s, keys: K.autoTangents(keys) };
  }
  function applyGraphKeys(gk) {
    const sc = S.target, anim = S.anim;
    clipEdit((sc2, anim2) => {
      if (gk.isScale) {
        const tr = K.ensureScaleTrack(anim2, sc2, st.joint);
        for (let k = 0; k < anim2.n; k++) tr.s[k * 3 + gk.comp] = K.evalScalarKeys(gk.keys, k);
        return;
      }
      for (let k = 0; k < anim2.n; k++) {
        const v = K.evalScalarKeys(gk.keys, k);
        const p = POSE.sample(sc2, anim2, k);
        if (gk.isRot) { const e = POSE.localEuler(p, st.joint); e[gk.comp] = v; POSE.setLocalEuler(p, st.joint, e); }
        else p.t[st.joint][gk.comp] = v;
        POSE.writeFrame(anim2, k, p, [st.joint]);
      }
    }, 'Đã sửa đường cong ' + $('tlGraphCh').value + ' (' + S.target.nodes[st.joint].name + ')');
  }
  /* ---------- thao tác đường cong 8.4: làm mượt / khử nhiễu / sửa overshoot ---------- */
  function rekeyFromVals(gk, vals) {
    const tol = gk.isRot ? 0.5 : gk.isScale ? 0.002 : 0.0005;
    const keys = [{ f: 0, v: vals[0], mode: 'auto', inT: null, outT: null }];
    let last = vals[0];
    for (let k = 1; k < vals.length - 1; k++) {
      if (Math.abs(vals[k] - last) > tol) { keys.push({ f: k, v: vals[k], mode: 'auto', inT: null, outT: null }); last = vals[k]; }
    }
    keys.push({ f: vals.length - 1, v: vals[vals.length - 1], mode: 'auto', inT: null, outT: null });
    return { ...gk, keys: K.autoTangents(keys) };
  }
  $('tlGraphSmooth').onclick = () => {
    const gk = graphKeys(); if (!gk) return status('Chưa có đường cong');
    const sm = K.smoothScalarSeries(gk.vals, 1.5);
    const maxDev = Math.max(...gk.vals.map((v, i) => Math.abs(v - sm[i])));
    applyGraphKeys(rekeyFromVals(gk, sm));
    $('tlGraphOut').textContent = 'Đã làm mượt (Gaussian σ=1.5f): lệch tối đa khỏi đường gốc ' + maxDev.toFixed(3) + (gk.isRot ? '°' : gk.isScale ? '' : ' m') + ' · key ' + gk.keys.length + ' → ' + rekeyFromVals(gk, sm).keys.length + '.';
  };
  $('tlGraphDenoise').onclick = () => {
    const gk = graphKeys(); if (!gk) return status('Chưa có đường cong');
    const tol = gk.isRot ? 2 : gk.isScale ? 0.01 : 0.002;
    const r = K.denoiseScalarSeries(gk.vals, tol);
    applyGraphKeys(rekeyFromVals(gk, r.vals));
    $('tlGraphOut').textContent = 'Đã khử nhiễu (median-3, ngưỡng spike ' + tol + '): cắt ' + r.changed + ' spike · thay đổi tối đa ' + r.maxChange.toFixed(3) + (gk.isRot ? '°' : gk.isScale ? '' : ' m') + '.';
  };
  $('tlGraphOvershoot').onclick = () => {
    const gk = graphKeys(); if (!gk) return status('Chưa có đường cong');
    const r = K.correctOvershoot(gk.keys, gk.isRot ? 0.05 : 0.0001);
    applyGraphKeys({ ...gk, keys: r.keys });
    $('tlGraphOut').textContent = 'Overshoot: ' + r.before.toFixed(3) + ' → ' + r.after.toFixed(3) + (gk.isRot ? '°' : gk.isScale ? '' : ' m') + ' · đã sửa ' + r.fixed + ' đoạn (thu nhỏ tangent, đoạn nào vẫn vượt thì ép linear).';
  };
  const graphCv = $('tlGraphCv');
  function drawGraph() {
    if (!S.anim) return;
    const gk = graphKeys(); if (!gk) return;
    st.graphKeys = gk;
    const n = gk.vals.length;
    const w = Math.max(graphCv.parentNode.clientWidth - 4, n * PXF + 60), h = 220;
    const ctx = sizeCanvas(graphCv, w, h);
    ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#0d1117'; ctx.fillRect(0, 0, w, h);
    const x0 = 46, y0 = 12, y1 = h - 24;
    let mn = Math.min(...gk.vals), mx = Math.max(...gk.vals);
    if (mx - mn < 1e-6) { mx += 1; mn -= 1; }
    const pad = (mx - mn) * 0.1; mn -= pad; mx += pad;
    const X = f => x0 + f * PXF, Y = v => y1 - (v - mn) / (mx - mn) * (y1 - y0);
    ctx.fillStyle = '#8a93a6'; ctx.font = '10px monospace';
    ctx.fillText(mx.toFixed(1), 4, y0 + 8); ctx.fillText(mn.toFixed(1), 4, y1);
    ctx.fillText(gk.isRot ? 'độ' : 'm', 4, y0 + 22);
    for (let f = 0; f < n; f += Math.max(1, Math.round(n / 12))) { ctx.fillRect(X(f), y0, 1, y1 - y0); ctx.fillText(String(f), X(f) + 2, h - 8); }
    // đường cong đã nội suy qua keys (đường thật sẽ ghi vào clip)
    ctx.strokeStyle = '#4a90e2'; ctx.lineWidth = 1.5; ctx.beginPath();
    for (let k = 0; k < n; k++) { const v = K.evalScalarKeys(gk.keys, k); if (k === 0) ctx.moveTo(X(k), Y(v)); else ctx.lineTo(X(k), Y(v)); }
    ctx.stroke(); ctx.lineWidth = 1;
    // đường gốc (mờ) để so sánh
    ctx.strokeStyle = 'rgba(138,147,166,.45)'; ctx.beginPath();
    for (let k = 0; k < n; k++) { if (k === 0) ctx.moveTo(X(k), Y(gk.vals[k])); else ctx.lineTo(X(k), Y(gk.vals[k])); }
    ctx.stroke();
    // keys + tangent handles
    for (const k of gk.keys) {
      const sel = st.graphSel && st.graphSel.f === k.f;
      if (sel) {
        const inT = k.inT != null ? k.inT : 0, outT = k.outT != null ? k.outT : 0;
        ctx.strokeStyle = '#f5a623';
        ctx.beginPath(); ctx.moveTo(X(k.f), Y(k.v)); ctx.lineTo(X(k.f - 6), Y(k.v - inT * 6)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(X(k.f), Y(k.v)); ctx.lineTo(X(k.f + 6), Y(k.v + outT * 6)); ctx.stroke();
        ctx.fillStyle = '#f5a623';
        ctx.beginPath(); ctx.arc(X(k.f - 6), Y(k.v - inT * 6), 4, 0, 7); ctx.fill();
        ctx.beginPath(); ctx.arc(X(k.f + 6), Y(k.v + outT * 6), 4, 0, 7); ctx.fill();
      }
      ctx.fillStyle = sel ? '#f5a623' : '#4a90e2';
      ctx.beginPath(); ctx.arc(X(k.f), Y(k.v), sel ? 6 : 4, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = '#e5484d'; ctx.beginPath(); ctx.moveTo(X(frameK()), y0); ctx.lineTo(X(frameK()), y1); ctx.stroke();
    $('tlGraphOut').textContent = 'Khớp ' + S.target.nodes[st.joint].name + ' · ' + $('tlGraphCh').selectedOptions[0].textContent +
      ' · ' + gk.keys.length + ' key · min ' + mn.toFixed(1) + ' / max ' + mx.toFixed(1) + (gk.isRot ? '°' : ' m') +
      ' · đường xanh = sau nội suy, đường mờ = gốc.';
    st._graphGeom = { x0, y0, y1, mn, mx, X, Y };
  }
  let gDrag = null;
  function graphHit(e) {
    const g = st._graphGeom; if (!g || !st.graphKeys) return null;
    const r = graphCv.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const f = Math.round((mx - g.x0) / PXF);
    for (const k of st.graphKeys.keys) {
      const kx = g.X(k.f), ky = g.Y(k.v);
      if (Math.hypot(mx - kx, my - ky) < 9) return { type: 'key', k };
      const inT = k.inT != null ? k.inT : 0, outT = k.outT != null ? k.outT : 0;
      if (Math.hypot(mx - g.X(k.f - 6), my - g.Y(k.v - inT * 6)) < 9) return { type: 'in', k };
      if (Math.hypot(mx - g.X(k.f + 6), my - g.Y(k.v + outT * 6)) < 9) return { type: 'out', k };
    }
    return { type: 'none', f: Math.max(0, Math.min(S.anim.n - 1, f)) };
  }
  graphCv.addEventListener('pointerdown', e => {
    const hit = graphHit(e); if (!hit) return;
    if (hit.type === 'none') return;
    st.graphSel = hit.k;
    gDrag = { ...hit, moved: false };
    drawGraph();
  });
  graphCv.addEventListener('pointermove', e => {
    if (!gDrag || !st.graphKeys) return;
    const g = st._graphGeom, r = graphCv.getBoundingClientRect();
    const my = e.clientY - r.top;
    const v = g.mn + (g.y1 - my) / (g.y1 - g.y0) * (g.mx - g.mn);
    const k = gDrag.k;
    if (gDrag.type === 'key') { k.v = v; }
    else if (gDrag.type === 'out') { k.outT = (v - k.v) / 6; }
    else if (gDrag.type === 'in') { k.inT = (k.v - v) / 6; }
    gDrag.moved = true;
    drawGraph();
  });
  graphCv.addEventListener('pointerup', () => {
    if (!gDrag) return;
    const d = gDrag; gDrag = null;
    if (d.moved) applyGraphKeys(st.graphKeys);
    drawGraph();
  });

  /* ---------- layers / blend / clips ---------- */
  $('tlBlendT').oninput = () => { $('tlBlendTN').textContent = $('tlBlendT').value + '%'; };
  $('tlLayerW').oninput = () => { $('tlLayerWN').textContent = $('tlLayerW').value + '%'; };
  function renderLayers() {
    const a = S.anim; if (!a) { $('tlLayerList').textContent = 'Chưa có clip.'; return; }
    const ls = layersOf(a);
    $('tlLayerList').innerHTML = ls.length ? ls.map((L, i) =>
      '<div class="row"><span>' + esc(L.name) + ' · ' + L.mode + ' · mask ' + esc(L.mask || 'all') + ' · ' + Math.round(L.weight * 100) + '% · ' + (L.on ? 'BẬT' : 'TẮT') + '</span>' +
      '<button class="btn sec" data-tllayer="' + i + '">' + (L.on ? 'Tắt' : 'Bật') + '</button>' +
      '<button class="btn sec" data-tllayerdel="' + i + '">Xoá</button></div>').join('') : 'Chưa có layer.';
  }
  $('tlLayerList').onclick = e => {
    const a = S.anim; if (!a) return;
    const ls = layersOf(a);
    const t = e.target.closest('[data-tllayer],[data-tllayerdel]'); if (!t) return;
    const i = +(t.dataset.tllayer || t.dataset.tllayerdel);
    if (t.dataset.tllayer != null) { ls[i].on = !ls[i].on; status('Layer ' + ls[i].name + (ls[i].on ? ' BẬT' : ' TẮT')); }
    else { ls.splice(i, 1); status('Đã xoá layer'); }
    renderLayers();
  };
  $('tlLayerAdd').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const ls = layersOf(S.anim);
    const L = K.createLayer('Layer ' + (ls.length + 1), $('tlLayerMode').value, (+$('tlLayerW').value) / 100, $('tlLayerMask').value);
    L.anim = K.cloneAnim(S.anim, S.anim.name + ' [layer]');
    ls.push(L); renderLayers(); status('Đã thêm layer ' + L.name + ' (' + L.mode + ', mask ' + L.mask + ', ' + Math.round(L.weight * 100) + '%)');
  };
  $('tlLayerBake').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const ls = layersOf(S.anim).filter(L => L.on && L.anim);
    if (!ls.length) return status('Chưa có layer đang bật');
    const baked = K.bakeLayers(sc, S.anim, ls, S.anim.name + ' +layers');
    sc.anims.push(baked);
    if (A.setAnim) A.setAnim(baked);
    fillClipSelects(); renderLayers();
    status('Đã nướng ' + ls.length + ' layer → clip "' + baked.name + '"');
  };
  $('tlClipNew').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const a = K.createClip(sc, 'Clip ' + ((sc.anims || []).length + 1), 60, 30);
    if (A.setAnim) A.setAnim(a);
    fillClipSelects(); fillJointSelects(); loadDopeTrack();
    status('Đã tạo clip "' + a.name + '" (60f, tư thế đứng thở — procedural)');
  };
  $('tlClipRen').onclick = () => {
    if (!S.anim) return status('Chưa có clip');
    try { K.renameClip(S.anim, $('tlClipRename').value); fillClipSelects(); status('Đã đổi tên clip → ' + S.anim.name); }
    catch (e) { status('Lỗi: ' + e.message); }
  };
  $('tlClipDup').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    const c = K.duplicateClip(sc, S.anim);
    if (A.setAnim) A.setAnim(c);
    fillClipSelects(); status('Đã nhân bản → "' + c.name + '"');
  };
  $('tlClipDel').onclick = () => {
    const sc = needSc(); if (!sc || !S.anim) return status('Chưa có clip');
    const name = S.anim.name;
    if ((sc.anims || []).length <= 1) return status('Không xoá clip cuối cùng');
    K.deleteClip(sc, name);
    const next = sc.anims[0];
    if (A.setAnim) A.setAnim(next);
    fillClipSelects(); status('Đã xoá clip "' + name + '"');
  };
  $('tlBlendGo').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const a = (sc.anims || []).find(x => x.name === $('tlBlendA').value);
    const b = (sc.anims || []).find(x => x.name === $('tlBlendB').value);
    if (!a || !b) return status('Chọn đủ 2 clip để blend');
    const t = (+$('tlBlendT').value) / 100;
    const out = K.blendClips(sc, a, b, t);
    sc.anims.push(out);
    if (A.setAnim) A.setAnim(out);
    fillClipSelects(); status('Đã tạo clip blend "' + out.name + '" (t=' + t + ')');
  };
  $('tlXfGo').onclick = () => {
    const sc = needAnim(); if (!sc) return;
    const a = (sc.anims || []).find(x => x.name === $('tlBlendA').value);
    const b = (sc.anims || []).find(x => x.name === $('tlBlendB').value);
    if (!a || !b) return status('Chọn đủ 2 clip để nối');
    const out = K.crossfadeClips(sc, a, b, +$('tlXfOv').value || 10);
    sc.anims.push(out);
    if (A.setAnim) A.setAnim(out);
    fillClipSelects(); status('Đã nối crossfade "' + out.name + '" (' + out.n + 'f)');
  };

  /* ---------- refresh / hook ---------- */
  function refresh() {
    fillClipSelects(); fillJointSelects();
    if (S.anim && st.tab === 'dope') loadDopeTrack();
    if (S.anim && st.tab === 'graph') drawGraph();
    renderLayers(); renderRange(); renderEvents(); syncScrub(); syncPlayBtn();
  }
  if (S.onTarget) S.onTarget.push(refresh);
  if (S.onAnim) S.onAnim.push(() => { st.layers = []; refresh(); });
  refresh();

  A.TIMELINE_UI = { refresh, panel,
    selectJoint(j) { st.joint = j; fillJointSelects(); loadDopeTrack(); drawGraph(); },
    setTab(t) { const b = document.querySelector('#tlTabs button[data-t="' + t + '"]'); if (b) b.click(); } };
})();
