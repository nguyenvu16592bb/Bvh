"use strict";
/* ===================================================================================
   248_ui_aigen_motion.js — UI Motion Generator (§9) + Style Transfer (§10) — Đội 5
   IIFE, append 3 khối vào #p-aigen lúc khởi tạo (Đội 9 tách tab; fallback #p-pose):
   - #aigmotionbox: Motion Generator — chọn 1 trong 15 loại sinh, prompt, bộ
     control đầy đủ (duration/FPS/speed/intensity/amplitude/direction/
     randomness/smoothness/seed/physics/contact/root motion/loop/weapon),
     nút Generate + Cancel + danh sách lịch sử (tên + thông số + lịch sử riêng).
   - #aigswordbox: 8 biến thể kiếm — sinh 8 clip riêng từ clip Attack gốc
     (clip hiện tại hoặc Attack 01 của 159), bảng số đo từng biến thể
     (duration / peak velocity / spin / jump / root / hit), bấm để xem từng clip.
   - #aigstylebox: Style Transfer — chọn 1 trong 16 style, 12 thanh trượt tham
     số (ghi đè bộ tham số của style), nút Áp dụng lên clip hiện tại, bảng so
     sánh before/after bằng số đo (contact giữ/tụt, root lệch mm, key pose
     sai số °, hit lệch frame, chìm sàn mm) + verdict PASS/FAIL. Style FAIL
     bảo toàn thì KHÔNG tự phát clip lỗi — hiện lý do + nút xem thủ công.
   Ghi rõ "Procedural" mọi chỗ. Nút to dùng được trên điện thoại; tránh ?. và ??
   để chạy được Chrome cũ. Logic ở 247_aigen_motion.js.
   =================================================================================== */
(() => {
  const A = window.BVHAPP, S = A.S, $ = id => document.getElementById(id);
  if (!($('p-aigen') || $('p-pose')) || !A.AIGENMOTION) return;
  const K = A.AIGENMOTION;
  const log = A.log, status = A.status;
  const needSc = () => { const sc = S.target; if (!sc) { status('Chưa có rig'); return null; } return sc; };
  function addClipToApp(sc, anim) {
    if (!sc.anims) sc.anims = [];
    if (sc.anims.indexOf(anim) < 0) sc.anims.push(anim);
    if (!S.clips) S.clips = [];
    let entry = null;
    for (let i = 0; i < S.clips.length; i++) if (S.clips[i] === anim || S.clips[i].name === anim.name) entry = S.clips[i];
    if (!entry) { entry = anim; S.clips.push(entry); }
    if (A.renderClips) A.renderClips();
    if (A.setAnim) A.setAnim(entry); else S.anim = entry;
    if (A.enable) A.enable();
    return entry;
  }
  function findAnim(sc, name) {
    if (!sc.anims) return null;
    for (let i = 0; i < sc.anims.length; i++) if (sc.anims[i].name === name) return sc.anims[i];
    return null;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function num(id, def) { const el = $(id); if (!el) return def; const v = parseFloat(el.value); return isFinite(v) ? v : def; }
  function chk(id, def) { const el = $(id); return el ? !!el.checked : def; }

  /* ================= 1 · MOTION GENERATOR ================= */
  const types = K.listGenTypes();
  let typeOpts = '';
  for (const t of types) {
    typeOpts += '<option value="' + t.id + '"' + (t.status === 'missing' ? ' disabled' : '') + '>' + t.label +
      (t.status === 'missing' ? ' — CHƯA CÓ' : (t.status === 'interface' ? ' (cần dữ liệu thật)' : '')) + '</option>';
  }
  const box = document.createElement('div');
  box.id = 'aigmotionbox';
  box.innerHTML =
    '<details class="sec" open><summary>Motion Generator — Procedural (§9)</summary><div>' +
    '<div class="note"><b>Procedural Generator (không phải AI).</b> Định tuyến 15 loại sinh về engine thật đã có ' +
    '(113 Text, 149 Pose, 107 Retarget, 155–158 AnimEdit, 159 Clipset). Image (243) chưa có — chọn sẽ báo rõ, không sinh giả. ' +
    'Video cần take thật từ vòng videomocap. Mọi clip sinh ra đều ghi via=procedural.</div>' +
    '<div class="row"><label>Loại sinh</label><select id="amType" style="flex:1;min-width:160px">' + typeOpts + '</select></div>' +
    '<div class="row"><label>Prompt</label><input id="amPrompt" type="text" placeholder="sword attack / idle / walk / run / punch..." style="flex:1;min-width:160px"></div>' +
    '<div class="row"><label>Thời lượng (s)</label><input id="amDur" type="number" value="1.2" min="0.3" max="10" step="0.1" style="max-width:64px">' +
    '<label>FPS</label><input id="amFps" type="number" value="30" min="10" max="120" step="1" style="max-width:60px">' +
    '<label>Tốc độ (×)</label><input id="amSpeed" type="number" value="1" min="0.25" max="3" step="0.05" style="max-width:60px">' +
    '<label>Cường độ (×)</label><input id="amIntensity" type="number" value="1" min="0.2" max="2" step="0.05" style="max-width:60px"></div>' +
    '<div class="row"><label>Biên độ (×)</label><input id="amAmp" type="number" value="1" min="0.2" max="2" step="0.05" style="max-width:60px">' +
    '<label>Hướng (°)</label><input id="amDir" type="number" value="0" min="-180" max="180" step="15" style="max-width:64px">' +
    '<label>Ngẫu nhiên</label><input id="amRnd" type="number" value="0" min="0" max="1" step="0.05" style="max-width:60px">' +
    '<label>Seed</label><input id="amSeed" type="number" value="1337" min="0" max="999999" step="1" style="max-width:80px"></div>' +
    '<div class="row"><label>Độ mượt</label><input id="amSmooth" type="range" value="0.5" min="0" max="1" step="0.05" style="flex:1;min-width:100px">' +
    '<label>Vũ khí</label><select id="amWeapon"><option value="sword">Kiếm</option><option value="dao">Đao</option><option value="axe">Rìu</option><option value="staff">Gậy</option><option value="none">Không</option></select></div>' +
    '<div class="row"><label><input type="checkbox" id="amPhysics" checked> Physics correction</label>' +
    '<label><input type="checkbox" id="amContact" checked> Giữ tiếp xúc chân</label>' +
    '<label><input type="checkbox" id="amRoot"> Root motion</label>' +
    '<label><input type="checkbox" id="amLoop"> Lặp vòng</label></div>' +
    '<div class="btns"><button class="btn sec" id="amGen">Generate (Procedural)</button>' +
    '<button class="btn sec" id="amCancel">Cancel</button>' +
    '<button class="btn sec" id="amHist">Lịch sử</button></div>' +
    '<div class="note" id="amOut">Chưa tạo. Chọn loại sinh rồi bấm Generate. Loại "image" báo rõ chưa có module 243; loại "video" cần take thật.</div>' +
    '<div class="note" id="amHistOut" style="max-height:160px;overflow:auto"></div>' +
    '</div></details>';
  ($('p-aigen') || $('p-pose')).appendChild(box);

  function readControls() {
    return { durationS: num('amDur', 1.2), fps: num('amFps', 30), speed: num('amSpeed', 1), intensity: num('amIntensity', 1),
      amplitude: num('amAmp', 1), directionDeg: num('amDir', 0), randomness: num('amRnd', 0), seed: num('amSeed', 1337),
      smoothness: num('amSmooth', 0.5), weapon: $('amWeapon') ? $('amWeapon').value : 'sword',
      physics: chk('amPhysics', true), contact: chk('amContact', true), rootMotion: chk('amRoot', false), loop: chk('amLoop', false) };
  }
  function renderHistory() {
    const h = K.listHistory();
    if (!h.length) { $('amHistOut').textContent = 'Chưa có lịch sử.'; return; }
    let html = '<b>Lịch sử (' + h.length + '):</b><br>';
    for (const e of h.slice(-20).reverse()) {
      const m = e.measure || e.preservation || {};
      html += esc(e.at.slice(11, 19)) + ' · <b>' + esc(e.name) + '</b> [' + esc(e.kind) + ']' +
        (m.durationS != null ? ' · ' + m.durationS + 's · peak ' + m.peakVelocityDegS + '°/s · spin ' + m.spinDeg + '° · nhảy ' + m.jumpHeightMm + 'mm · root ' + m.rootDisplacementMm + 'mm' : '') +
        (m.verdict ? ' · style ' + esc(e.style || '') + ' → <b>' + esc(m.verdict) + '</b>' : '') + '<br>';
    }
    $('amHistOut').innerHTML = html;
  }
  $('amGen').onclick = () => {
    const sc = needSc(); if (!sc) return;
    K.resetCancel();
    const type = $('amType').value;
    const c = readControls();
    const req = { type, prompt: $('amPrompt').value || '', controls: c, frames: Math.round(c.durationS * c.fps) };
    // loại cần clip nguồn: lấy clip hiện tại
    if (['motion-to-motion', 'continuation', 'completion', 'variation', 'loop', 'style', 'physics'].indexOf(type) >= 0) req.sourceAnim = S.anim;
    if (type === 'blending' || type === 'transition') { req.animA = S.anim; req.animB = sc.anims && sc.anims.length > 1 ? sc.anims[sc.anims.length - 1] : S.anim; }
    $('amOut').textContent = 'Đang sinh (' + type + ')...';
    status('Motion Generator: đang sinh ' + type + '...');
    const r = K.generate(sc, req, { onProgress: p => { $('amOut').textContent = 'Đang sinh: ' + p.done + '/' + p.total + (p.current ? ' — ' + p.current : ''); } });
    if (!r.ok) {
      $('amOut').textContent = 'Không sinh được: ' + (r.missing || []).join('; ');
      status('Motion Generator: ' + (r.missing || []).join('; '));
      log('AIGENMOTION lỗi:', (r.missing || []).join('; '));
      return;
    }
    if (r.anim) addClipToApp(sc, r.anim);
    let txt = 'Đã tạo "' + (r.anim ? r.anim.name : r.name || type) + '" (' + type + ', via=procedural).';
    if (r.plan) txt += ' Plan: ' + r.plan.action + ' · ' + r.plan.timing.frames + 'f · hit f' + r.plan.timing.hitFrame + '.';
    if (r.measure) txt += ' Đo: ' + r.measure.durationS + 's · peak ' + r.measure.peakVelocityDegS + '°/s · spin ' + r.measure.spinDeg + '° · nhảy ' + r.measure.jumpHeightMm + ' mm · root ' + r.measure.rootDisplacementMm + ' mm.';
    if (r.preservation) txt += ' Bảo toàn style: ' + r.preservation.verdict + '.';
    if (r.built != null) txt += ' Batch: ' + r.built + '/' + r.total + '.';
    $('amOut').textContent = txt;
    status('Đã tạo clip (Procedural)');
    log('AIGENMOTION tạo:', type, r.anim ? r.anim.name : '');
    renderHistory();
  };
  $('amCancel').onclick = () => { K.requestCancel(); $('amOut').textContent = 'Đã yêu cầu hủy (Cancel) — lần sinh/batch tiếp theo sẽ dừng.'; status('Đã hủy'); };
  $('amHist').onclick = renderHistory;

  /* ================= 2 · 8 BIẾN THỂ KIẾM ================= */
  const vars = K.listSwordVariations();
  let varOpts = '';
  for (const v of vars) varOpts += '<option value="' + v.id + '">' + v.name + ' — ' + v.vi + '</option>';
  const sbox = document.createElement('div');
  sbox.id = 'aigswordbox';
  sbox.innerHTML =
    '<details class="sec"><summary>8 biến thể kiếm — Sword Attack (§9)</summary><div>' +
    '<div class="note"><b>Procedural.</b> Từ 1 prompt "Sword Attack" sinh 8 biến thể thành 8 clip riêng, mỗi clip có tên + thông số + lịch sử riêng. ' +
    'Mỗi biến thể khác nhau ĐO ĐƯỢC (tốc độ, biên độ, số vòng xoay, chiều cao nhảy, thời lượng) — xem bảng số đo, không chỉ đổi tên. ' +
    'Clip gốc: clip hiện tại (nếu là đòn kiếm) hoặc Attack 01 của bộ 12 clip (159).</div>' +
    '<div class="row"><label>Biến thể</label><select id="asVar" style="flex:1;min-width:160px">' + varOpts + '</select></div>' +
    '<div class="btns"><button class="btn sec" id="asGenAll">Sinh cả 8 biến thể</button>' +
    '<button class="btn sec" id="asGenOne">Sinh 1 biến thể đã chọn</button>' +
    '<button class="btn sec" id="asCancel">Cancel</button></div>' +
    '<div class="note" id="asOut">Chưa sinh.</div>' +
    '<div style="overflow:auto"><table id="asTable" style="width:100%;border-collapse:collapse;font-size:12px"></table></div>' +
    '</div></details>';
  ($('p-aigen') || $('p-pose')).appendChild(sbox);

  function baseAttackClip(sc) {
    if (S.anim && /attack|sword|chem|kiem/i.test(S.anim.name || '')) return { anim: S.anim, from: 'clip hiện tại "' + S.anim.name + '"' };
    if (A.CLIPSET12 && typeof A.CLIPSET12.buildClipDef === 'function') {
      const def = A.CLIPSET12.clipDef('attack01');
      const b = A.CLIPSET12.buildClipDef(sc, def, {});
      if (b.ok) return { anim: b.anim, from: 'Attack 01 (159)' };
    }
    if (A.AIGEN) {
      const g = A.AIGEN.generate(sc, 'sword_attack', { frames: 40, physics: false });
      if (g.ok) return { anim: g.anim, from: 'sword_attack (113)' };
    }
    return { anim: null, from: null };
  }
  function renderVarTable(list) {
    if (!list || !list.length) { $('asTable').innerHTML = ''; return; }
    let html = '<tr><th style="text-align:left">Biến thể</th><th>Thời lượng</th><th>Peak °/s</th><th>Spin</th><th>Nhảy mm</th><th>Root mm</th><th>Hit</th><th></th></tr>';
    for (const r of list) {
      const m = r.measure || {};
      html += '<tr><td><b>' + esc(r.def ? r.def.name : r.name) + '</b><br><span style="color:#888">' + esc(r.def ? r.def.vi : '') + '</span></td>' +
        '<td>' + (m.durationS != null ? m.durationS + 's' : '?') + '</td>' +
        '<td>' + (m.peakVelocityDegS != null ? m.peakVelocityDegS : '?') + '</td>' +
        '<td>' + (m.spinDeg != null ? m.spinDeg + '°' : '?') + '</td>' +
        '<td>' + (m.jumpHeightMm != null ? m.jumpHeightMm : '?') + '</td>' +
        '<td>' + (m.rootDisplacementMm != null ? m.rootDisplacementMm : '?') + '</td>' +
        '<td>' + (m.hitCount != null ? '×' + m.hitCount : '?') + '</td>' +
        '<td><button class="btn sec" data-asplay="' + esc(r.anim ? r.anim.name : '') + '">Xem</button></td></tr>';
    }
    $('asTable').innerHTML = html;
    const btns = $('asTable').querySelectorAll('[data-asplay]');
    for (let i = 0; i < btns.length; i++) btns[i].onclick = () => {
      const sc = needSc(); if (!sc) return;
      const a = findAnim(sc, btns[i].getAttribute('data-asplay'));
      if (a) { addClipToApp(sc, a); status('Đang xem "' + a.name + '"'); }
    };
  }
  $('asGenAll').onclick = () => {
    const sc = needSc(); if (!sc) return;
    K.resetCancel();
    const base = baseAttackClip(sc);
    if (!base.anim) { $('asOut').textContent = 'Không có clip Attack gốc (cần clip hiện tại là đòn kiếm, hoặc module 159/113).'; return; }
    $('asOut').textContent = 'Đang sinh 8 biến thể từ "' + base.anim.name + '" (' + base.from + ')...';
    const r = K.generateSwordVariations(sc, base.anim, { randomness: num('amRnd', 0), seed: num('amSeed', 1337),
      onProgress: p => { $('asOut').textContent = 'Đang sinh: ' + p.done + '/8' + (p.current ? ' — ' + p.current : ''); } });
    if (!r.ok && !r.variations.length) { $('asOut').textContent = 'Không sinh được: ' + (r.missing || []).join('; '); return; }
    renderVarTable(r.variations.filter(v => v.ok));
    const rows = r.variations.filter(v => v.ok).map(v => v.measure);
    $('asOut').textContent = 'Đã sinh ' + rows.length + '/8 biến thể từ "' + base.anim.name + '" (' + base.from + '). Mỗi hàng trong bảng là 1 clip riêng — bấm Xem để phát thử.' +
      (r.cancelled ? ' (Đã hủy giữa chừng.)' : '');
    status('Đã sinh ' + rows.length + '/8 biến thể kiếm');
    log('AIGENMOTION 8 biến thể kiếm:', rows.length + '/8');
    renderHistory();
  };
  $('asGenOne').onclick = () => {
    const sc = needSc(); if (!sc) return;
    const base = baseAttackClip(sc);
    if (!base.anim) { $('asOut').textContent = 'Không có clip Attack gốc.'; return; }
    const r = K.generate(sc, { type: 'variation', sourceAnim: base.anim, variant: $('asVar').value, controls: readControls() }, {});
    if (!r.ok) { $('asOut').textContent = 'Không sinh được: ' + (r.missing || []).join('; '); return; }
    addClipToApp(sc, r.anim);
    renderVarTable([r]);
    $('asOut').textContent = 'Đã tạo "' + r.anim.name + '": ' + r.measure.durationS + 's · peak ' + r.measure.peakVelocityDegS + '°/s · spin ' + r.measure.spinDeg + '° · nhảy ' + r.measure.jumpHeightMm + ' mm · root ' + r.measure.rootDisplacementMm + ' mm · hit ×' + r.measure.hitCount + '.';
    status('Đã tạo "' + r.anim.name + '"');
    renderHistory();
  };
  $('asCancel').onclick = () => { K.requestCancel(); $('asOut').textContent = 'Đã yêu cầu hủy (Cancel).'; };

  /* ================= 3 · STYLE TRANSFER ================= */
  const styles = K.listStyles();
  let styleOpts = '';
  for (const s of styles) styleOpts += '<option value="' + s.id + '">' + s.name + ' — ' + s.vi + '</option>';
  const STYLE_PARAMS = [
    { id: 'exaggeration', label: 'Exaggeration (× biên độ)', min: 0.5, max: 2, step: 0.05 },
    { id: 'weight', label: 'Weight (× độ chìm hông)', min: 0.5, max: 1.8, step: 0.05 },
    { id: 'speed', label: 'Speed (× tốc độ)', min: 0.5, max: 2, step: 0.05 },
    { id: 'poseStrength', label: 'Pose strength (× thân)', min: 0.5, max: 2, step: 0.05 },
    { id: 'anticipation', label: 'Anticipation (× chuẩn bị)', min: 0.5, max: 2, step: 0.05 },
    { id: 'followThrough', label: 'Follow-through (× thu về)', min: 0.5, max: 2, step: 0.05 },
    { id: 'secondary', label: 'Secondary (° dao động tay)', min: 0, max: 2, step: 0.1 },
    { id: 'impact', label: 'Impact (× đúng frame hit)', min: 0.5, max: 2, step: 0.05 },
    { id: 'arc', label: 'Arc (× xoắn thân)', min: 0.5, max: 2, step: 0.05 },
    { id: 'timing', label: 'Timing (× cửa sổ đòn)', min: 0.5, max: 2, step: 0.05 },
    { id: 'spacing', label: 'Spacing (× dịch root)', min: 0.5, max: 1.5, step: 0.05 },
    { id: 'smoothness', label: 'Smoothness (0–1)', min: 0, max: 1, step: 0.05 },
  ];
  let sliderHtml = '';
  for (const p of STYLE_PARAMS) {
    sliderHtml += '<div class="row"><label style="min-width:170px">' + p.label + '</label>' +
      '<input id="st_' + p.id + '" type="range" min="' + p.min + '" max="' + p.max + '" step="' + p.step + '" value="1" style="flex:1;min-width:100px">' +
      '<span id="st_' + p.id + '_v" style="min-width:44px;text-align:right">1</span></div>';
  }
  const ybox = document.createElement('div');
  ybox.id = 'aigstylebox';
  ybox.innerHTML =
    '<details class="sec"><summary>Style Transfer — 16 style (§10)</summary><div>' +
    '<div class="note"><b>Style = bộ tham số tường minh, KHÔNG phải model AI.</b> Mỗi style là 12 con số (xem thanh trượt) áp bằng biến đổi có kiểm soát lên clip hiện tại. ' +
    'Sau khi đổi style, module ĐO LẠI bảo toàn: contact giữ nguyên, root lệch ≤ 50 mm, key pose sai số ≤ 30°, đòn chính còn nguyên (peak velocity sau ≥ 50% trước). ' +
    'Hit frame lệch pha là hiệu ứng có chủ đích của style (anticipation dài hơn → hit muộn hơn) nên chỉ báo số, không tính FAIL. ' +
    'Style nào làm mất contact hoặc mất đòn chính → báo <b>FAIL</b> rõ ràng, không tự phát clip lỗi.</div>' +
    '<div class="row"><label>Style</label><select id="stStyle" style="flex:1;min-width:160px">' + styleOpts + '</select>' +
    '<button class="btn sec" id="stReset">Đặt lại theo style</button></div>' +
    sliderHtml +
    '<div class="btns"><button class="btn sec" id="stApply">Áp dụng style lên clip hiện tại</button></div>' +
    '<div class="note" id="stOut">Chưa áp. Chọn style, chỉnh thanh trượt nếu muốn ghi đè, rồi bấm Áp dụng.</div>' +
    '<div style="overflow:auto"><table id="stTable" style="width:100%;border-collapse:collapse;font-size:12px"></table></div>' +
    '<div class="btns"><button class="btn sec" id="stPlayFail" style="display:none">Vẫn xem clip (đã FAIL bảo toàn)</button></div>' +
    '</div></details>';
  ($('p-aigen') || $('p-pose')).appendChild(ybox);

  let lastStyledAnim = null;
  function fillSliders(styleId) {
    const def = K.styleDef(styleId);
    if (!def) return;
    for (const p of STYLE_PARAMS) {
      const el = $('st_' + p.id), lab = $('st_' + p.id + '_v');
      if (el) el.value = def.params[p.id];
      if (lab) lab.textContent = String(def.params[p.id]);
    }
  }
  for (const p of STYLE_PARAMS) {
    const el = $('st_' + p.id);
    if (el) el.oninput = () => { const lab = $('st_' + p.id + '_v'); if (lab) lab.textContent = el.value; };
  }
  $('stStyle').onchange = () => fillSliders($('stStyle').value);
  $('stReset').onclick = () => fillSliders($('stStyle').value);
  fillSliders('wuxia');
  $('stStyle').value = 'wuxia';
  function readStyleParams() {
    const o = {};
    for (const p of STYLE_PARAMS) o[p.id] = num('st_' + p.id, 1);
    return o;
  }
  $('stApply').onclick = () => {
    const sc = needSc(); if (!sc) return;
    if (!S.anim) { $('stOut').textContent = 'Chưa có clip hiện tại để đổi style.'; status('Chưa có clip'); return; }
    const before = S.anim;
    const styleId = $('stStyle').value;
    const r = K.transferStyle(sc, before, styleId, { params: readStyleParams(), physics: chk('amPhysics', true) });
    if (!r.ok && !r.anim) { $('stOut').textContent = 'Không đổi style được: ' + (r.missing || []).join('; '); return; }
    const pv = r.preservation || {};
    let html = '<tr><th style="text-align:left">Chỉ số bảo toàn</th><th>Trước</th><th>Sau</th><th>Ngưỡng</th><th>Kết quả</th></tr>';
    const cRow = (label, b, a, thr, ok) => '<tr><td>' + label + '</td><td>' + b + '</td><td>' + a + '</td><td>' + thr + '</td><td>' + (ok ? 'PASS' : '<b style="color:red">FAIL</b>') + '</td></tr>';
    html += cRow('Contact giữ (duty L / R)', pv.contact ? (pv.contact.dutyBefore.L + ' / ' + pv.contact.dutyBefore.R) : '?', pv.contact ? (pv.contact.dutyAfter.L + ' / ' + pv.contact.dutyAfter.R + ' (giảm ' + pv.contact.dutyLoss.L + ' / ' + pv.contact.dutyLoss.R + ')') : '?', 'giảm ≤ 0.10', pv.contact ? (pv.contact.dutyLoss.L <= 0.10 && pv.contact.dutyLoss.R <= 0.10) : false);
    html += cRow('Root lệch tối đa (mm)', '0', pv.root ? pv.root.maxMm : '?', '≤ 50', pv.root ? pv.root.maxMm <= 50 : false);
    html += cRow('Key pose sai số (°)', '0', pv.keyPose ? pv.keyPose.maxDeg : '?', '≤ 30', pv.keyPose ? pv.keyPose.maxDeg <= 30 : false);
    html += cRow('Hit frame lệch (f) — info', 'f' + (pv.hit ? pv.hit.before : '?'), 'f' + (pv.hit ? pv.hit.after : '?') + ' (lệch ' + (pv.hit ? pv.hit.shiftFramesNorm : '?') + ')', 'style được phép dời hit', true);
    html += cRow('Đòn chính còn không (peak °/s)', pv.hit ? pv.hit.peakBeforeDegS : '?', pv.hit ? pv.hit.peakAfterDegS : '?', 'sau ≥ 50% trước', pv.hit ? !pv.hit.hitLost : false);
    html += cRow('Chìm sàn min (mm)', pv.sole ? pv.sole.beforeMm : '?', pv.sole ? pv.sole.afterMm : '?', 'tham khảo', true);
    $('stTable').innerHTML = html;
    lastStyledAnim = r.anim;
    if (pv.pass) {
      addClipToApp(sc, r.anim);
      $('stOut').innerHTML = 'Style <b>' + esc(r.styleName) + '</b> áp xong — bảo toàn <b style="color:green">PASS</b>. ' + esc(pv.note || '') + ' Clip mới "' + esc(r.anim.name) + '" đã phát.';
      $('stPlayFail').style.display = 'none';
      status('Style ' + r.styleName + ': PASS');
    } else {
      $('stOut').innerHTML = 'Style <b>' + esc(r.styleName) + '</b> — bảo toàn <b style="color:red">FAIL</b>: ' + esc((pv.reasons || []).join('; ')) + '. Clip lỗi KHÔNG tự phát — bấm "Vẫn xem clip" nếu muốn xem thủ công.';
      $('stPlayFail').style.display = '';
      status('Style ' + r.styleName + ': FAIL bảo toàn');
    }
    log('AIGENMOTION style:', styleId, pv.verdict || '?');
    renderHistory();
  };
  $('stPlayFail').onclick = () => {
    const sc = needSc(); if (!sc || !lastStyledAnim) return;
    addClipToApp(sc, lastStyledAnim);
    status('Đang xem clip style (đã FAIL bảo toàn — xem thủ công)');
  };
})();
