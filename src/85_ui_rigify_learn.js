"use strict";
/* 85_ui_rigify_learn.js — giao diện tab "🎓 Học Rigify" (Đội BVH + HỌC RIGIFY, v8)
   IIFE, tạo tab + pane bằng JS, không sửa shell (mẫu 77_ui_mocapsim.js).
   Mọi mục 2–8 đều là CÔNG CỤ CHẠY ĐƯỢC thật trên nhân vật của user đang nhập
   (theo yêu cầu user 15:52, chỉ dùng nhân vật đang nhập): logic ở RIGIFYLEARN (84),
   Generate gọi RIGIFY team 29 (80), pose dùng POSE/quickEdit + HAND2/IKFK3 đã có.
   Tiến độ: nút "Đã hiểu" từng mục, lưu localStorage (RIGIFYLEARN.progress). */
(() => {
  const A = window.BVHAPP; if (!A || !A.RIGIFYLEARN) return;
  const S = A.S, RL = A.RIGIFYLEARN, RG = A.RIGIFY || null, $ = id => document.getElementById(id);
  if ($('p-riglearn')) return;
  const tabs = $('tabs'); if (!tabs) return;
  const TS = () => S.target;
  const esc = A.esc;

  const btn = document.createElement('button');
  btn.dataset.t = 'riglearn'; btn.textContent = '🎓 Học Rigify';
  const helpBtn = tabs.querySelector('button[data-t="help"]');
  tabs.insertBefore(btn, helpBtn || null);

  const pane = document.createElement('div');
  pane.className = 'pane'; pane.id = 'p-riglearn';
  pane.innerHTML = `
  <h3>🎓 Học Rig Anything with Rigify — làm thật trên nhân vật của bạn</h3>
  <div class="note">Dàn ý theo mục lục khóa học (chỉ mục lục — lời giải thích viết lại bằng lời của mình). Mỗi mục dưới đây là <b>công cụ chạy được</b> trên nhân vật đang nhập trong trang, không phải chữ mô tả: bấm nút là làm thật (tạo meta-rig, Generate, kiểm lỗi, gán rig type, tạo dáng, xuất clip). Đánh dấu "Đã hiểu" khi xem xong từng mục — tiến độ lưu lại sau khi tải lại trang.</div>
  <div class="row"><span class="mono" id="rlProgText" style="flex:1"></span>
    <button class="btn sec" id="rlExpandAll">Mở tất cả</button>
    <button class="btn sec" id="rlCollapseAll">Thu gọn tất cả</button>
    <button class="btn sec" id="rlClearProg">🗑 Xoá tiến độ</button></div>
  <div class="row"><div style="flex:1;height:10px;background:var(--line);border-radius:5px;overflow:hidden"><div id="rlProgBar" style="height:100%;width:0%;background:var(--acc)"></div></div></div>

  <div class="rl-sec" id="rlSecL2">
  <h3>2 · Tổng quan luồng Rigify <button class="btn sec rlDone" data-lesson="L2">✓ Đã hiểu</button> <button class="btn sec rlToggle">Thu gọn</button></h3>
  <div class="rl-body">
  <div class="note">${esc(RL.LESSONS[0].about)}</div>
  <div class="row"><b class="mono">Bước 1 · Chọn meta-rig</b><select id="rl2Preset" style="flex:1"><option value="chibi">Chibi (đầu to, tay chân ngắn)</option><option value="mixamo">Mixamo 65</option><option value="cmu">CMU 31 (mocap)</option><option value="normal">Người thường 7.5 đầu</option><option value="scene">Từ nhân vật đang nhập</option></select>
    <button class="btn" id="rl2Meta">Tạo meta-rig</button></div>
  <div class="mono" id="rl2Out" style="white-space:pre-wrap"></div>
  <div class="row"><b class="mono">Bước 2 · Chỉnh khớp meta</b><select id="rl2Bone" style="flex:1"><option value="">— chưa có meta-rig —</option></select></div>
  <div class="row"><label>X</label><input type="number" id="rl2X" step="0.01" style="max-width:80px"><label>Y</label><input type="number" id="rl2Y" step="0.01" style="max-width:80px"><label>Z</label><input type="number" id="rl2Z" step="0.01" style="max-width:80px">
    <button class="btn sec" id="rl2Move">Đổi vị trí</button><button class="btn sec" id="rl2Del">Xoá xương</button></div>
  <div class="note">Đổi vị trí ở đây chỉ đổi bản mẫu meta-rig (chưa dời xương thật). Bấm Generate ở bước 3 mới áp lên rig.</div>
  <div class="row"><b class="mono">Bước 3 · Generate rig</b><button class="btn ok" id="rl2Gen">⚙️ Generate Rig</button>
    <button class="btn sec" id="rl2Widgets">🎛 Gán hình control</button></div>
  <div class="mono" id="rl2GenOut" style="white-space:pre-wrap"></div>
  <div id="rl2Layers"></div>
  <div class="row"><b class="mono">Bước 4 · Control rig (FK/IK)</b><select id="rl2Chain" style="flex:1"><option value="">— chưa Generate —</option></select>
    <button class="btn sec" id="rl2SnapFKIK">Snap FK→IK</button><button class="btn sec" id="rl2SnapIKFK">Snap IK→FK</button></div>
  <div class="mono" id="rl2IkOut" style="white-space:pre-wrap"></div>
  <div class="row"><b class="mono">Bước 5 · Tạo dáng</b><button class="btn sec" id="rl2GotoPose">↓ Xuống mục 8 · Tạo dáng</button></div>
  </div></div>

  <div class="rl-sec" id="rlSecL3">
  <h3>3 · Rigging với Meta Rig (2 chân và 4 chân) <button class="btn sec rlDone" data-lesson="L3">✓ Đã hiểu</button> <button class="btn sec rlToggle">Thu gọn</button></h3>
  <div class="rl-body">
  <div class="note">${esc(RL.LESSONS[1].about)}</div>
  <div class="row"><b class="mono">2 chân</b><select id="rl3Preset" style="flex:1"><option value="chibi">Chibi</option><option value="mixamo">Mixamo 65</option><option value="cmu">CMU 31</option><option value="normal">Người thường</option></select>
    <button class="btn" id="rl3Biped">Tạo meta 2 chân</button></div>
  <div class="row"><b class="mono">4 chân</b><span class="mono" style="flex:1">Tay → chân trước · chân → chân sau · + đuôi 3 xương (lấy từ nhân vật đang nhập)</span>
    <button class="btn" id="rl3Quad">Tạo meta 4 chân</button></div>
  <div class="row"><button class="btn ok" id="rl3Gen">⚙️ Generate rig từ meta này</button></div>
  <div class="mono" id="rl3Out" style="white-space:pre-wrap"></div>
  <div id="rl3Table"></div>
  </div></div>

  <div class="rl-sec" id="rlSecL4">
  <h3>4 · Mở rộng meta-rig và tránh lỗi thường gặp <button class="btn sec rlDone" data-lesson="L4">✓ Đã hiểu</button> <button class="btn sec rlToggle">Thu gọn</button></h3>
  <div class="rl-body">
  <div class="note">${esc(RL.LESSONS[2].about)}</div>
  <div class="row"><b class="mono">Thêm xương vào meta-rig</b><select id="rl4Parent" style="flex:1"><option value="">— chưa có meta-rig —</option></select>
    <select id="rl4Kind"><option value="tail">Đuôi (3 xương)</option><option value="wing">Cánh (2 bên)</option><option value="horn">Sừng (2 cái)</option><option value="finger">Ngón tay thêm (3 đốt)</option></select>
    <button class="btn" id="rl4Add">Thêm</button></div>
  <div class="mono" id="rl4Out" style="white-space:pre-wrap"></div>
  <div class="row"><b class="mono">Kiểm lỗi thực hành tự động</b><button class="btn ok" id="rl4Check">🔍 Kiểm trên nhân vật đang nhập</button></div>
  <div id="rl4Find"></div>
  </div></div>

  <div class="rl-sec" id="rlSecL5">
  <h3>5 · Rigify Building Blocks — Rig Types <button class="btn sec rlDone" data-lesson="L5">✓ Đã hiểu</button> <button class="btn sec rlToggle">Thu gọn</button></h3>
  <div class="rl-body">
  <div class="note">${esc(RL.LESSONS[3].about)}</div>
  <div class="btns" id="rl5TypeBtns"></div>
  <div class="note" id="rl5Desc">Chọn 1 rig type ở trên để xem giải thích.</div>
  <div class="row"><button class="btn" id="rl5Attach">➕ Gắn type này lên meta-rig</button>
    <button class="btn ok" id="rl5GenTry">⚙️ Generate thử với type này</button></div>
  <div class="mono" id="rl5Out" style="white-space:pre-wrap"></div>
  </div></div>

  <div class="rl-sec" id="rlSecL6">
  <h3>6 · Tạo Custom Meta Rig từ đầu <button class="btn sec rlDone" data-lesson="L6">✓ Đã hiểu</button> <button class="btn sec rlToggle">Thu gọn</button></h3>
  <div class="rl-body">
  <div class="note">${esc(RL.LESSONS[4].about)} Làm trên nhân vật của bạn đang nhập — thêm xương đuôi/cánh/sừng/ngón vào meta-rig của nhân vật đó.</div>
  <div class="row"><b class="mono">Bước 1 · Bắt đầu</b><input type="text" id="rl6Name" value="Meta-rig của tôi" style="flex:1">
    <button class="btn" id="rl6Empty">Tạo meta trống</button>
    <button class="btn sec" id="rl6FromScene">Lấy từ nhân vật đang nhập</button></div>
  <div class="row"><b class="mono">Bước 2 · Thêm xương</b><input type="text" id="rl6BoneName" placeholder="Tên xương (vd: Tail1)" style="flex:1"></div>
  <div class="row"><label>Xương cha</label><select id="rl6Parent" style="flex:1"><option value="">(không — xương gốc)</option></select>
    <label>Type</label><select id="rl6Type"></select></div>
  <div class="row"><label>Vai trò (không bắt buộc)</label><select id="rl6Role" style="flex:1"><option value="">— không gán —</option></select>
    <label>X</label><input type="number" id="rl6X" step="0.01" value="0" style="max-width:70px">
    <label>Y</label><input type="number" id="rl6Y" step="0.01" value="1" style="max-width:70px">
    <label>Z</label><input type="number" id="rl6Z" step="0.01" value="0" style="max-width:70px">
    <button class="btn" id="rl6Add">Thêm xương</button></div>
  <div class="row"><b class="mono">Bước 3 · Thêm nhanh</b><select id="rl6QParent" style="flex:1"><option value="">— chọn xương cha —</option></select>
    <button class="btn sec" data-qadd="tail">+ Đuôi</button>
    <button class="btn sec" data-qadd="wing">+ Cánh</button>
    <button class="btn sec" data-qadd="horn">+ Sừng</button>
    <button class="btn sec" data-qadd="finger">+ Ngón</button></div>
  <div class="mono" id="rl6Out" style="white-space:pre-wrap"></div>
  <div class="row"><b class="mono">Bước 4 · Kiểm từng bước</b><button class="btn ok" id="rl6Validate">✓ Kiểm meta-rig</button>
    <b class="mono">Bước 5 ·</b><button class="btn ok" id="rl6Gen">⚙️ Generate</button></div>
  <div id="rl6Steps"></div>
  </div></div>

  <div class="rl-sec" id="rlSecL7">
  <h3>7 · Cải tiến dùng nhanh <button class="btn sec rlDone" data-lesson="L7">✓ Đã hiểu</button> <button class="btn sec rlToggle">Thu gọn</button></h3>
  <div class="rl-body">
  <div class="note">${esc(RL.LESSONS[5].about)}</div>
  <div class="note"><b>Phím tắt</b> (chỉ chạy khi đang mở tab này): <span class="mono">G</span> Generate · <span class="mono">2–8</span> nhảy tới mục · <span class="mono">D</span> đánh dấu mục đang mở là đã hiểu · <span class="mono">U</span> hoàn tác sửa meta.</div>
  <div class="row"><b class="mono">Preset meta-rig</b><select id="rl7Preset" style="flex:1"><option value="chibi">Chibi</option><option value="mixamo">Mixamo 65</option><option value="cmu">CMU 31</option><option value="normal">Người thường</option></select>
    <button class="btn" id="rl7Apply">Áp preset</button></div>
  <div class="row"><b class="mono">Lưu / tải meta-rig</b>
    <button class="btn" id="rl7Save">💾 Tải meta-rig (.json)</button>
    <label class="file" style="text-align:center;padding:8px 12px">📂 Mở file meta-rig…<input type="file" id="rl7Load" accept=".json,application/json" hidden></label>
    <button class="btn sec" id="rl7Undo">↩ Hoàn tác sửa meta</button></div>
  <div class="mono" id="rl7Out" style="white-space:pre-wrap"></div>
  </div></div>

  <div class="rl-sec" id="rlSecL8">
  <h3>8 · Tạo dáng nhân vật bằng rig Rigify <button class="btn sec rlDone" data-lesson="L8">✓ Đã hiểu</button> <button class="btn sec rlToggle">Thu gọn</button></h3>
  <div class="rl-body">
  <div class="note">${esc(RL.LESSONS[6].about)}</div>
  <div class="row"><b class="mono">Kéo control FK</b><select id="rl8Role" style="flex:1"></select>
    <label>Trục</label><select id="rl8Axis"><option value="1,0,0">X</option><option value="0,1,0">Y</option><option value="0,0,1" selected>Z</option></select>
    <input type="range" id="rl8Deg" min="-120" max="120" step="1" value="0" style="flex:1"><span class="mono" id="rl8DegV">0°</span></div>
  <div class="row"><button class="btn sec" id="rl8AddAngle">＋ Thêm góc này</button>
    <button class="btn ok" id="rl8Apply">▶ Áp tư thế lên frame hiện tại</button>
    <button class="btn sec" id="rl8Rest">↺ Về tư thế nghỉ</button></div>
  <div class="mono" id="rl8Angles">Chưa thêm góc nào — chọn khớp + trục + độ rồi bấm "Thêm góc này" (áp tuyệt đối từ tư thế nghỉ, cộng dồn nhiều khớp được).</div>
  <div class="row"><b class="mono">Pha FK/IK</b><select id="rl8Chain" style="flex:1"><option value="">— chưa Generate —</option></select>
    <input type="range" id="rl8Blend" min="0" max="100" step="5" value="100" style="flex:1"><span class="mono" id="rl8BlendV">100% IK</span>
    <button class="btn sec" id="rl8BlendApply">Áp pha FK/IK</button>
    <button class="btn sec" id="rl8SnapFKIK">Snap FK→IK</button>
    <button class="btn sec" id="rl8SnapIKFK">Snap IK→FK</button></div>
  <div class="row"><b class="mono">Tay</b><select id="rl8Side"><option value="L">Tay trái</option><option value="R">Tay phải</option></select>
    <select id="rl8Finger" style="flex:1"></select>
    <button class="btn sec" id="rl8FingerApply">Áp preset tay</button></div>
  <div class="mono" id="rl8Out" style="white-space:pre-wrap"></div>
  <div class="row"><b class="mono">Thư viện pose</b><input type="text" id="rl8PoseName" placeholder="Tên pose (vd: Chào)" style="flex:1">
    <button class="btn" id="rl8SavePose">💾 Lưu pose hiện tại</button></div>
  <div id="rl8PoseList"></div>
  <div class="row"><b class="mono">Pose → keyframe clip</b><input type="text" id="rl8ClipName" value="PoseClip" style="flex:1">
    <label>Frame</label><input type="number" id="rl8ClipFrames" value="24" min="2" max="600" style="max-width:70px">
    <label>FPS</label><input type="number" id="rl8ClipFps" value="30" min="1" max="120" style="max-width:60px">
    <label>Mở đầu êm</label><input type="number" id="rl8ClipEase" value="8" min="0" max="60" style="max-width:60px">
    <button class="btn ok" id="rl8MakeClip">🎬 Tạo clip keyframe</button>
    <button class="btn" id="rl8ExpBvh">⬇ Xuất clip (.bvh)</button></div>
  <div class="mono" id="rl8ClipOut" style="white-space:pre-wrap"></div>
  </div></div>`;
  tabs.parentNode.appendChild(pane);

  /* ---------- helpers ---------- */
  const needTarget = () => { if (!TS()) { A.status('Chưa có nhân vật — mở model ở tab 2 hoặc chờ nhân vật mẫu tải xong.'); return false; } return true; };
  const metaOrMsg = () => { const m = RL.getMeta(); if (!m) A.status('Chưa có meta-rig — tạo ở mục 2/3/6 trước.'); return m; };
  function refreshProgress() {
    const p = RL.progress();
    $('rlProgText').textContent = `Tiến độ học: ${p.done}/${p.total} mục · ${p.pct}%` + (p.doneIds.length ? ' · đã hiểu: ' + p.doneIds.join(', ') : '');
    $('rlProgBar').style.width = p.pct + '%';
    document.querySelectorAll('.rlDone').forEach(b => {
      const done = RL.isDone(b.dataset.lesson);
      b.textContent = done ? '✓ Đã hiểu ✓' : '✓ Đã hiểu';
      b.classList.toggle('ok', done);
    });
  }
  function refreshMetaSelects() {
    const m = RL.getMeta();
    const opts = m ? m.bones.map(b => `<option value="${esc(b.name)}">${esc(b.name)} (${esc(b.type)}${b.role ? ' · ' + esc(b.role) : ''})</option>`).join('') : '<option value="">— chưa có meta-rig —</option>';
    for (const id of ['rl2Bone', 'rl4Parent', 'rl6Parent', 'rl6QParent']) { const el = $(id); if (el) el.innerHTML = opts; }
    if (m && $('rl2Bone').value) { const b = m.bones.find(x => x.name === $('rl2Bone').value); if (b) { $('rl2X').value = b.pos[0]; $('rl2Y').value = b.pos[1]; $('rl2Z').value = b.pos[2]; } }
    renderBoneTable();
  }
  function renderBoneTable() {
    const m = RL.getMeta();
    $('rl3Table').innerHTML = m ? `<table><tr><th>Xương meta</th><th>Cha</th><th>Vai trò</th><th>Type</th><th>Vị trí (m)</th></tr>` +
      m.bones.map(b => `<tr><td class="mono">${esc(b.name)}</td><td class="mono">${esc(b.parent || '—')}</td><td class="mono">${esc(b.role || '—')}</td><td>${esc(b.type)}</td><td class="mono">${b.pos.map(v => (+v).toFixed(2)).join(', ')}</td></tr>`).join('') +
      `</table><div class="note">${esc(m.label || '')} · ${m.bones.length} xương</div>` : '<div class="note">Chưa có meta-rig.</div>';
  }
  function refreshChains() {
    let keys = [];
    if (RG && TS()) { try { const g = RG.getGenerated(TS()); if (g) keys = g.constraints.filter(c => c.type === 'IK').map(c => c.key); } catch (e) {} }
    if (!keys.length && TS() && typeof IKFK3 !== 'undefined' && IKFK3.chains) { try { keys = Object.keys(IKFK3.chains(TS())); } catch (e) {} }
    const html = keys.length ? keys.map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join('') : '<option value="">— chưa Generate —</option>';
    $('rl2Chain').innerHTML = html; $('rl8Chain').innerHTML = html;
  }
  function refreshLayers() {
    if (!RG || !TS()) { $('rl2Layers').innerHTML = ''; return; }
    try {
      const layers = RG.listLayers(TS());
      $('rl2Layers').innerHTML = '<div class="row"><b class="mono">Rig layers</b>' + layers.map(l =>
        `<label><input type="checkbox" class="rlLayerCk" data-layer="${esc(l.id)}" ${l.visible ? 'checked' : ''}> ${esc(l.label)} (${l.controls})</label>`).join('') + '</div>';
    } catch (e) { $('rl2Layers').innerHTML = ''; }
  }
  function refreshPoses() {
    const list = RL.loadPoses();
    $('rl8PoseList').innerHTML = list.length ? list.map(p => `<div class="clip"><span class="mono" style="flex:1">${esc(p.name)} · ${new Date(p.at).toLocaleString('vi-VN')}</span><button class="tbtn" data-apply-pose="${esc(p.name)}" title="Áp pose">▶</button><button class="tbtn" data-del-pose="${esc(p.name)}" title="Xoá">✕</button></div>`).join('')
      : '<div class="note">Chưa lưu pose nào.</div>';
  }
  /* ghi đè tư thế frame hiện tại (qua quickEdit của tab Rig — có undo) */
  function applyPoseEdit(fn, label) {
    if (!needTarget()) return false;
    try {
      if (typeof A.quickEdit === 'function') { A.quickEdit(fn, label); return true; }
      const sc = TS(), p = fn(POSE.clone(POSE.sample(sc, S.anim, S.frame || 0)) || POSE.fromRest(sc));
      return true;
    } catch (e) { A.status('Áp tư thế lỗi: ' + e.message); return false; }
  }
  function curPose() {
    const sc = TS(); if (!sc || !S.anim || typeof POSE === 'undefined') return null;
    try { return POSE.sample(sc, S.anim, S.frame || 0); } catch (e) { return null; }
  }
  let lastClip = null;

  /* ---------- mục 2 ---------- */
  $('rl2Meta').onclick = () => {
    const v = $('rl2Preset').value;
    const r = v === 'scene' ? RL.metaFromCurrentScene(TS()) : RL.metaFromPresetId(v);
    $('rl2Out').textContent = r.ok ? `Meta-rig "${r.meta.label}": ${r.bones} xương · ${r.fingers} ngón tay · ${r.toes} ngón chân · ${r.spineSegs} đoạn cột sống.` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };
  $('rl2Bone').onchange = () => {
    const m = RL.getMeta(); if (!m) return;
    const b = m.bones.find(x => x.name === $('rl2Bone').value);
    if (b) { $('rl2X').value = b.pos[0]; $('rl2Y').value = b.pos[1]; $('rl2Z').value = b.pos[2]; }
  };
  $('rl2Move').onclick = () => {
    const m = metaOrMsg(); if (!m) return;
    const r = RL.moveBone(m, $('rl2Bone').value, [+$('rl2X').value, +$('rl2Y').value, +$('rl2Z').value]);
    $('rl2Out').textContent = r.ok ? `Đã đổi vị trí ${r.name} → [${r.pos.join(', ')}]. Bấm Generate để áp lên rig.` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };
  $('rl2Del').onclick = () => {
    const m = metaOrMsg(); if (!m) return;
    const r = RL.removeBone(m, $('rl2Bone').value);
    $('rl2Out').textContent = r.ok ? `Đã xoá xương — còn ${r.bones} xương.` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };
  function doGenerate(outEl) {
    if (!needTarget()) return;
    const r = RL.generate(TS(), RL.getMeta());
    $(outEl).textContent = r.ok ? `Generate xong: ${r.controls} control · ${r.constraints} ràng buộc · ${r.drivers} driver · gán hình ${r.shapesAssigned} control.` + (r.missed && r.missed.length ? `\nThiếu trên rig đích (${r.missed.length}): ${r.missed.slice(0, 6).join(', ')}${r.missed.length > 6 ? '…' : ''}` : '\nĐủ xương meta.') : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshChains(); refreshLayers();
  }
  $('rl2Gen').onclick = () => doGenerate('rl2GenOut');
  $('rl2Widgets').onclick = () => {
    if (!needTarget() || !RG) return;
    const r = RG.applyWidgetLibrary(TS());
    $('rl2GenOut').textContent = r.ok ? `Đã gán hình control: ${r.assigned} control (${Object.entries(r.byType).map(([k, v]) => k + '×' + v).join(', ')}).` : 'Lỗi: ' + (r.missing || []).join('; ');
  };
  $('rl2Layers').onclick = e => {
    const ck = e.target.closest('.rlLayerCk'); if (!ck || !RG || !TS()) return;
    const r = RG.setLayerVisible(TS(), ck.dataset.layer, ck.checked);
    $('rl2GenOut').textContent = r.ok ? `Layer ${r.layer}: ${r.visible ? 'hiện' : 'ẩn'} (${r.applied || 0} hình đổi).` : 'Lỗi: ' + (r.missing || []).join('; ');
  };
  function snapChain(chainSel, outEl, dir) {
    if (!needTarget() || !RG) return;
    const key = $(chainSel).value; if (!key) { $(outEl).textContent = 'Chưa chọn chuỗi IK (Generate trước).'; return; }
    const sc = TS();
    applyPoseEdit(p => {
      const r = dir === 'fkik' ? RG.snapFKtoIK(p, key) : RG.snapIKtoFK(p, key);
      $(outEl).textContent = r.ok ? `Snap ${dir === 'fkik' ? 'FK→IK' : 'IK→FK'} chuỗi ${key} xong.` + (r.solveErrMm != null ? ` Lệch giải IK ${r.solveErrMm} mm.` : '') + (r.verifyMaxDeg != null ? ` FK khớp IK lệch tối đa ${r.verifyMaxDeg}°.` : '') : 'Lỗi: ' + (r.missing || []).join('; ');
      return (r.joints && r.joints.length ? r.joints : sc.joints);
    }, 'Snap ' + key);
  }
  $('rl2SnapFKIK').onclick = () => snapChain('rl2Chain', 'rl2IkOut', 'fkik');
  $('rl2SnapIKFK').onclick = () => snapChain('rl2Chain', 'rl2IkOut', 'ikfk');
  $('rl2GotoPose').onclick = () => { $('rlSecL8').scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  /* ---------- mục 3 ---------- */
  $('rl3Biped').onclick = () => {
    const r = RL.metaFromPresetId($('rl3Preset').value);
    $('rl3Out').textContent = r.ok ? `Meta 2 chân "${r.meta.label}": ${r.bones} xương · ${r.fingers} ngón tay · ${r.spineSegs} đoạn cột sống.` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };
  $('rl3Quad').onclick = () => {
    if (!needTarget()) return;
    const r = RL.quadMetaFromScene(TS());
    $('rl3Out').textContent = r.ok ? `Meta 4 chân: ${r.bones} xương (chân trước = tay, chân sau = chân, đuôi 3 xương). ${r.note || ''}` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };
  $('rl3Gen').onclick = () => { doGenerate('rl3Out'); refreshMetaSelects(); };

  /* ---------- mục 4 ---------- */
  $('rl4Add').onclick = () => {
    const m = metaOrMsg(); if (!m) return;
    const r = RL.addExtra(m, $('rl4Kind').value, $('rl4Parent').value);
    $('rl4Out').textContent = r.ok ? `Đã thêm ${r.added.length} xương: ${r.added.join(', ')} (tổng ${r.bones} xương).${r.skipped ? ' Bỏ qua ' + r.skipped + ' xương đã có tên.' : ''} Bấm Generate để áp lên rig.` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };
  $('rl4Check').onclick = () => {
    if (!needTarget()) return;
    const r = RL.checkBadPractices(TS(), RL.getMeta());
    $('rl4Find').innerHTML = `<div class="note">Kết quả kiểm: <b>${r.pass} PASS / ${r.fail} FAIL / ${r.warn} WARN</b> trong ${r.findings.length} mục.</div><table>` +
      r.findings.map(f => `<tr><td><span class="st ${f.status}">${f.status}</span></td><td>${esc(f.name)}<br><span class="mono">${esc(f.value)}</span>${f.status !== 'PASS' && f.fix ? `<br><span class="mono">→ ${esc(f.fix)}</span>` : ''}</td></tr>`).join('') + '</table>';
  };

  /* ---------- mục 5 ---------- */
  let selType = 'limb';
  $('rl5TypeBtns').innerHTML = Object.entries(RL.RIG_TYPES).map(([id, t]) =>
    `<button class="btn sec rl5Type" data-type="${id}">${esc(t.label.split(' — ')[0])}</button>`).join('');
  function showType(id) {
    selType = id;
    document.querySelectorAll('.rl5Type').forEach(b => b.classList.toggle('ok', b.dataset.type === id));
    $('rl5Desc').textContent = RL.RIG_TYPES[id].label + ' — ' + RL.RIG_TYPES[id].desc;
  }
  $('rl5TypeBtns').onclick = e => { const b = e.target.closest('.rl5Type'); if (b) showType(b.dataset.type); };
  showType('limb');
  $('rl5Attach').onclick = () => {
    const m = metaOrMsg(); if (!m) return;
    const r = RL.attachType(m, selType, TS());
    $('rl5Out').textContent = r.ok ? `Đã gắn type ${RL.RIG_TYPES[selType].label} lên meta-rig (xương "${r.name}", tổng ${r.bones} xương).` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };
  $('rl5GenTry').onclick = () => {
    if (!needTarget()) return;
    const before = RG && RG.getGenerated(TS()) ? RG.getGenerated(TS()).controls.length : 0;
    const r = RL.generate(TS(), RL.getMeta());
    if (!r.ok) { $('rl5Out').textContent = 'Lỗi: ' + (r.missing || []).join('; '); return; }
    const gen = RG.getGenerated(TS());
    const typed = gen ? gen.controls.filter(c => c.type === selType || (selType === 'wing' && c.type === 'limb')).length : 0;
    $('rl5Out').textContent = `Generate thử với type ${RL.RIG_TYPES[selType].label}: ${r.controls} control (trước ${before}) · ${typed} control thuộc type này · ${r.constraints} ràng buộc · ${r.drivers} driver.` + (r.missed && r.missed.length ? ` Thiếu: ${r.missed.slice(0, 4).join(', ')}` : '');
    refreshChains(); refreshLayers();
  };

  /* ---------- mục 6 ---------- */
  $('rl6Type').innerHTML = Object.entries(RL.RIG_TYPES).map(([id, t]) => `<option value="${id}">${esc(t.label)}</option>`).join('');
  const ROLE_OPTS = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'shoulder_R', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'hand_L', 'hand_R', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'foot_L', 'foot_R', 'toe_L', 'toe_R'];
  $('rl6Role').innerHTML = '<option value="">— không gán —</option>' + ROLE_OPTS.map(r => `<option value="${r}">${r}</option>`).join('');
  $('rl6Empty').onclick = () => {
    const r = RL.emptyMeta($('rl6Name').value || 'Meta-rig của tôi');
    $('rl6Out').textContent = `Đã tạo meta-rig trống "${r.meta.label}" — thêm xương ở bước 2.`;
    refreshMetaSelects();
  };
  $('rl6FromScene').onclick = () => {
    if (!needTarget()) return;
    const r = RL.metaFromCurrentScene(TS());
    $('rl6Out').textContent = r.ok ? `Đã lấy meta-rig từ nhân vật đang nhập: ${r.bones} xương — sửa/xoá/thêm xương rồi kiểm ở bước 4.` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };
  $('rl6Add').onclick = () => {
    const m = metaOrMsg(); if (!m) return;
    const r = RL.addBone(m, { name: $('rl6BoneName').value, parent: $('rl6Parent').value || null,
      pos: [+$('rl6X').value, +$('rl6Y').value, +$('rl6Z').value], type: $('rl6Type').value,
      role: $('rl6Role').value || null, side: '' });
    $('rl6Out').textContent = r.ok ? `Đã thêm xương "${r.name}" (tổng ${r.bones} xương).` : 'Lỗi: ' + (r.missing || []).join('; ');
    if (r.ok) $('rl6BoneName').value = '';
    refreshMetaSelects();
  };
  document.querySelectorAll('[data-qadd]').forEach(b => b.onclick = () => {
    const m = metaOrMsg(); if (!m) return;
    const r = RL.addExtra(m, b.dataset.qadd, $('rl6QParent').value);
    $('rl6Out').textContent = r.ok ? `Đã thêm ${r.added.length} xương: ${r.added.join(', ')} (tổng ${r.bones} xương).` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  });
  $('rl6Validate').onclick = () => {
    const m = metaOrMsg(); if (!m) return;
    const v = RL.validateMeta(m);
    $('rl6Steps').innerHTML = `<div class="note">Kiểm từng bước: <b>${v.done}/${v.total} bước xong</b>${v.ok ? ' — đủ điều kiện Generate.' : ' — còn thiếu: ' + esc(v.missing.join(' · '))}</div><table>` +
      v.steps.map(s => `<tr><td><span class="st ${s.done ? 'PASS' : 'FAIL'}">${s.done ? 'PASS' : 'FAIL'}</span></td><td>${esc(s.label)}<br><span class="mono">${esc(s.detail)}</span></td></tr>`).join('') + '</table>';
  };
  $('rl6Gen').onclick = () => { doGenerate('rl6Out'); refreshMetaSelects(); };

  /* ---------- mục 7 ---------- */
  $('rl7Apply').onclick = () => {
    const r = RL.metaFromPresetId($('rl7Preset').value);
    $('rl7Out').textContent = r.ok ? `Đã áp preset "${r.meta.label}": ${r.bones} xương.` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };
  $('rl7Save').onclick = () => {
    const m = metaOrMsg(); if (!m || !RG) return;
    const json = RG.saveMetaPreset(m);
    if (json == null) { $('rl7Out').textContent = 'Chưa có meta-rig để lưu.'; return; }
    A.dl(json, (m.label || 'metarig').replace(/[^\w\-]+/g, '_') + '.json', 'application/json');
    $('rl7Out').textContent = `Đã tải meta-rig "${m.label}" (${m.bones} xương, ${(json.length / 1024).toFixed(1)} KB). Mở lại bằng nút "Mở file meta-rig".`;
  };
  $('rl7Load').onchange = async e => {
    const f = e.target.files[0]; if (!f || !RG) return;
    try {
      const r = RG.loadMetaPreset(await f.text());
      if (!r.ok) { $('rl7Out').textContent = 'Lỗi: ' + (r.missing || []).join('; '); return; }
      RL.setMeta(r.meta);
      $('rl7Out').textContent = `Đã mở meta-rig "${r.meta.label}": ${r.bones} xương.`;
      refreshMetaSelects();
    } catch (err) { $('rl7Out').textContent = 'Đọc file lỗi: ' + err.message; }
    e.target.value = '';
  };
  $('rl7Undo').onclick = () => {
    const r = RL.undoMeta();
    $('rl7Out').textContent = r.ok ? `Đã hoàn tác — meta-rig về ${r.bones} xương.` : 'Lỗi: ' + (r.missing || []).join('; ');
    refreshMetaSelects();
  };

  /* ---------- mục 8 ---------- */
  const POSE_ROLES = ['upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'spine', 'chest', 'neck', 'head', 'hips'];
  $('rl8Role').innerHTML = POSE_ROLES.map(r => `<option value="${r}">${r}</option>`).join('');
  $('rl8Finger').innerHTML = ['fist', 'open', 'sword', 'staff', 'cup', 'box', 'pinch', 'point', 'pray', 'claw', 'hook', 'flat', 'thumbsup', 'pen'].map(p => `<option value="${p}">${p}</option>`).join('');
  $('rl8Deg').oninput = () => { $('rl8DegV').textContent = $('rl8Deg').value + '°'; };
  $('rl8Blend').oninput = () => { $('rl8BlendV').textContent = $('rl8Blend').value + '% IK'; };
  let poseAngles = {};
  function renderAngles() {
    const keys = Object.keys(poseAngles);
    $('rl8Angles').innerHTML = keys.length ? 'Góc đang đặt: ' + keys.map(k => `${k} ${poseAngles[k].deg}° (trục ${poseAngles[k].axis.join(',')})`).join(' · ') + ' — bấm "Áp tư thế" để xem trên viewport.' : 'Chưa thêm góc nào — chọn khớp + trục + độ rồi bấm "Thêm góc này".';
  }
  $('rl8AddAngle').onclick = () => {
    const role = $('rl8Role').value, deg = +$('rl8Deg').value;
    poseAngles[role] = { axis: $('rl8Axis').value.split(',').map(Number), deg };
    renderAngles();
  };
  $('rl8Apply').onclick = () => {
    if (!needTarget() || typeof POSE === 'undefined') return;
    const sc = TS();
    const r = RL.poseFromAngles(sc, poseAngles);
    if (!r.ok) { $('rl8Out').textContent = 'Lỗi: ' + (r.missing || []).join('; '); return; }
    const pose = r.pose;
    applyPoseEdit(p => { p.r = pose.r.map(q => q.slice()); p.t = pose.t.map(v => v.slice()); return sc.joints; }, 'Tạo dáng Rigify');
    $('rl8Out').textContent = 'Đã áp tư thế: ' + (r.applied.join('; ') || 'không có góc nào (về tư thế nghỉ)') + '.';
  };
  $('rl8Rest').onclick = () => {
    poseAngles = {}; renderAngles();
    if (!needTarget() || typeof POSE === 'undefined') return;
    const sc = TS(), rest = POSE.fromRest(sc);
    applyPoseEdit(p => { p.r = rest.r.map(q => q.slice()); p.t = rest.t.map(v => v.slice()); return sc.joints; }, 'Về tư thế nghỉ');
    $('rl8Out').textContent = 'Đã về tư thế nghỉ.';
  };
  $('rl8BlendApply').onclick = () => {
    if (!needTarget() || !RG) return;
    const key = $('rl8Chain').value; if (!key) { $('rl8Out').textContent = 'Chưa chọn chuỗi IK (Generate trước).'; return; }
    const sc = TS(), b = +$('rl8Blend').value / 100;
    applyPoseEdit(p => {
      const r = RG.blendFKIK(p, key, b);
      $('rl8Out').textContent = r.ok ? `Pha FK/IK chuỗi ${key}: ${(b * 100).toFixed(0)}% IK — đầu mút cách FK ${r.distFromFKMm} mm, cách IK ${r.distFromIKMm} mm.` : 'Lỗi: ' + (r.missing || []).join('; ');
      return (typeof IKFK3 !== 'undefined' && IKFK3.descOf ? (IKFK3.descOf(sc, key) || { joints: sc.joints }).joints : sc.joints);
    }, 'Pha FK/IK ' + key);
  };
  $('rl8SnapFKIK').onclick = () => snapChain('rl8Chain', 'rl8Out', 'fkik');
  $('rl8SnapIKFK').onclick = () => snapChain('rl8Chain', 'rl8Out', 'ikfk');
  $('rl8FingerApply').onclick = () => {
    if (!needTarget() || !RG) return;
    const sc = TS(), side = $('rl8Side').value, name = $('rl8Finger').value;
    applyPoseEdit(p => {
      const r = RG.applyFingerPreset(p, side, name);
      $('rl8Out').textContent = r.ok ? `Đã áp preset tay "${name}" (${side === 'L' ? 'trái' : 'phải'}).` + (r.note ? ' ' + r.note : '') : 'Lỗi: ' + (r.missing || []).join('; ');
      return (r.joints && r.joints.length ? r.joints : sc.joints);
    }, 'Preset tay ' + name);
  };
  $('rl8SavePose').onclick = () => {
    const pose = curPose(); if (!pose) { $('rl8Out').textContent = 'Chưa có clip/tư thế hiện tại để lưu.'; return; }
    const r = RL.addPose($('rl8PoseName').value, pose);
    $('rl8Out').textContent = r.ok ? `Đã lưu pose "${r.name}" vào thư viện (${r.total} pose).` : 'Lưu pose lỗi.';
    refreshPoses();
  };
  $('rl8PoseList').onclick = e => {
    const ap = e.target.closest('[data-apply-pose]'), del = e.target.closest('[data-del-pose]');
    if (del) { RL.deletePose(del.dataset.delPose); refreshPoses(); return; }
    if (ap) {
      const sv = RL.poseByName(ap.dataset.applyPose); if (!sv || !needTarget()) return;
      const sc = TS();
      applyPoseEdit(p => { p.r = sv.r.map(q => q.slice()); p.t = sv.t.map(v => v.slice()); return sc.joints; }, 'Áp pose ' + sv.name);
      $('rl8Out').textContent = `Đã áp pose "${sv.name}" lên frame hiện tại.`;
    }
  };
  $('rl8MakeClip').onclick = () => {
    if (!needTarget()) return;
    const sc = TS(), pose = curPose();
    if (!pose) { $('rl8ClipOut').textContent = 'Chưa có tư thế hiện tại (cần clip đang phát).'; return; }
    const r = RL.poseToClip(sc, pose, { name: $('rl8ClipName').value || 'PoseClip', frames: +$('rl8ClipFrames').value || 24, fps: +$('rl8ClipFps').value || 30, easeIn: +$('rl8ClipEase').value || 0 });
    if (!r.ok) { $('rl8ClipOut').textContent = 'Lỗi: ' + (r.missing || []).join('; '); return; }
    S.clips = S.clips || []; S.clips.push(r.anim); lastClip = r.anim;
    if (A.renderClips) A.renderClips();
    if (A.playClip) A.playClip(r.anim.name);
    $('rl8ClipOut').textContent = `Đã tạo clip "${r.name}": ${r.frames} frame @ ${r.fps} fps — đang phát trên viewport, đã thêm vào danh sách clip của trang.`;
  };
  $('rl8ExpBvh').onclick = () => {
    if (!lastClip) { $('rl8ClipOut').textContent = 'Chưa tạo clip nào ở nút bên trái.'; return; }
    if (!needTarget() || !A.BVHEXPORT) return;
    try {
      const r = A.BVHEXPORT.exportOne(TS(), lastClip, {});
      A.dl(r.text, r.verify ? lastClip.name + '.bvh' : lastClip.name + '.bvh', 'text/plain');
      $('rl8ClipOut').textContent = `Đã xuất clip "${lastClip.name}.bvh" — ${r.meta.joints} khớp, ${r.meta.frames} frame, kiểm lại: ${r.verify.status} (lệch max ${r.verify.worstMm.toFixed(3)} mm).`;
    } catch (e) { $('rl8ClipOut').textContent = 'Xuất BVH lỗi: ' + e.message; }
  };

  /* ---------- tiến độ + thu gọn + phím tắt ---------- */
  document.querySelectorAll('.rlDone').forEach(b => b.onclick = () => {
    RL.markDone(b.dataset.lesson, !RL.isDone(b.dataset.lesson));
    refreshProgress();
  });
  document.querySelectorAll('.rlToggle').forEach(b => b.onclick = () => {
    const body = b.closest('.rl-sec').querySelector('.rl-body');
    const hidden = body.style.display === 'none';
    body.style.display = hidden ? '' : 'none';
    b.textContent = hidden ? 'Thu gọn' : 'Mở ra';
  });
  $('rlExpandAll').onclick = () => document.querySelectorAll('.rl-sec .rl-body').forEach(x => x.style.display = '');
  $('rlCollapseAll').onclick = () => document.querySelectorAll('.rl-sec .rl-body').forEach(x => x.style.display = 'none');
  $('rlClearProg').onclick = () => { RL.clearProgress(); refreshProgress(); };
  document.querySelectorAll('.rlToggle').forEach(b => b.textContent = 'Thu gọn');
  document.addEventListener('keydown', e => {
    if (!$('p-riglearn') || !$('p-riglearn').classList.contains('on')) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    if (k === 'g') { e.preventDefault(); doGenerate('rl2GenOut'); }
    else if (k >= '2' && k <= '8') { const sec = $('rlSecL' + k); if (sec) { sec.querySelector('.rl-body').style.display = ''; sec.scrollIntoView({ behavior: 'smooth' }); } }
    else if (k === 'd') { const open = [...document.querySelectorAll('.rl-sec')].find(s => s.querySelector('.rl-body').style.display !== 'none'); if (open) { RL.markDone(open.id.replace('rlSec', ''), true); refreshProgress(); } }
    else if (k === 'u') { const r = RL.undoMeta(); if ($('rl7Out')) $('rl7Out').textContent = r.ok ? `Đã hoàn tác — meta-rig về ${r.bones} xương.` : 'Không còn bước hoàn tác nào.'; refreshMetaSelects(); }
  });

  btn.addEventListener('click', () => setTimeout(() => { refreshMetaSelects(); refreshChains(); refreshLayers(); refreshPoses(); }, 0));
  refreshProgress(); refreshMetaSelects(); refreshChains(); refreshLayers(); refreshPoses(); renderAngles();
})();
