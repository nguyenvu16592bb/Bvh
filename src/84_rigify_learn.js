"use strict";
/* ===================================================================================
   84_rigify_learn.js — HỌC RIG ANYTHING WITH RIGIFY (Đội BVH + HỌC RIGIFY, v8)
   API cho tab "🎓 Học Rigify": dàn ý 7 mục (2–8) theo mục lục khóa CGDive — CHỈ
   theo dàn ý mục lục, lời giải thích viết bằng lời của mình, không sao chép
   nội dung khóa học. Mỗi mục là CÔNG CỤ CHẠY ĐƯỢC thật trên nhân vật của user
   đang nhập (theo yêu cầu user 15:52, chỉ dùng nhân vật đang nhập):
     - Mục 2: luồng Rigify từng bước bằng nút bấm thật (meta → chỉnh → Generate
       → control → pose) — Generate GỌI RIGIFY của team 29 (src/80), không viết
       lại; khi RIGIFY chưa có thì báo rõ và dùng API sẵn có (SKELAI/IKFK/HAND2).
     - Mục 3: meta-rig 2 chân (preset RIGIFY / từ scene) + 4 chân (chuyển từ
       nhân vật của user: tay trước = chân trước, chân = chân sau + đuôi).
     - Mục 4: thêm xương thật vào meta-rig + kiểm lỗi thực hành tự động.
     - Mục 5: 8 rig types, gắn thật lên meta-rig + Generate thử từng type.
     - Mục 6: meta-rig mới từ đầu trên nhân vật của user (thêm xương → đặt khớp
       → gán type → kiểm từng bước → Generate).
     - Mục 7: phím tắt, preset, lưu/tải meta-rig (JSON), hoàn tác meta, gọn UI.
     - Mục 8: tạo dáng bằng rig đã generate (kéo control FK/IK, thư viện pose,
       pose → keyframe clip, xuất clip).
   Tiến độ học: nút "Đã hiểu" từng mục, lưu localStorage của trang.
   =================================================================================== */
const RIGIFYLEARN = (() => {
  const hasRIGIFY = () => typeof RIGIFY !== 'undefined';
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasRIG = () => typeof RIG !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const hasM = () => typeof M !== 'undefined';
  const LS_PROG = 'bvh_rigify_learn_v1', LS_META = 'bvh_rigify_learn_meta', LS_POSES = 'bvh_rigify_learn_poses';

  const LESSONS = [
    { id: 'L2', n: 2, title: 'Tổng quan luồng Rigify', about: 'Rigify làm việc theo 4 bước nối tiếp: dựng meta-rig (bộ xương mẫu đặt đúng khớp) → Generate (sinh control rig) → điều khiển bằng control (FK/IK) → tạo dáng và ghi keyframe. Làm sai bước trước thì bước sau lệch theo, nên mỗi bước đều có nút kiểm riêng.' },
    { id: 'L3', n: 3, title: 'Rigging với Meta Rig (2 chân và 4 chân)', about: 'Meta-rig là bản phác vị trí khớp. Nhân vật 2 chân dùng preset có sẵn hoặc lấy từ rig đang mở; nhân vật 4 chân lấy tay làm chân trước, chân làm chân sau, thêm đuôi. Chỉnh khớp meta trên bảng số liệu rồi Generate mới áp lên rig thật.' },
    { id: 'L4', n: 4, title: 'Mở rộng meta-rig và tránh lỗi thường gặp', about: 'Muốn thêm đuôi, cánh, sừng hay ngón tay thì thêm xương vào meta-rig rồi Generate lại — đừng sửa trực tiếp xương đã generate. Lỗi hay gặp nhất: đặt khớp sai trục, quên áp scale, bone roll lệch, parenting sai. Tab tự kiểm và báo ngay khi mắc phải.' },
    { id: 'L5', n: 5, title: 'Rigify Building Blocks — Rig Types', about: 'Mỗi phần cơ thể có một "rig type" riêng: tay/chân dùng limb, cột sống dùng spine, mặt dùng face, ngón dùng finger/toe, đuôi/cánh/sừng dùng type mở rộng. Gán đúng type thì Generate mới sinh đúng control cho phần đó.' },
    { id: 'L6', n: 6, title: 'Tạo Custom Meta Rig từ đầu', about: 'Khi preset không vừa nhân vật của mình, dựng meta-rig mới từ đầu: đặt tên → thêm xương thân → thêm xương chi → gán rig type từng xương → kiểm từng bước → Generate. Bước nào chưa xong tab báo đúng bước đó.' },
    { id: 'L7', n: 7, title: 'Cải tiến dùng nhanh', about: 'Những thứ tiết kiệm thời gian mỗi ngày: phím tắt, preset meta-rig lưu sẵn, lưu/tải meta-rig ra file JSON để dùng lại cho nhân vật khác, hoàn tác khi sửa meta nhầm, giao diện gọn lại để tập trung vào viewport.' },
    { id: 'L8', n: 8, title: 'Tạo dáng nhân vật bằng rig Rigify', about: 'Rig đã generate thì tạo dáng bằng control: kéo khớp FK theo từng trục, hoặc bật IK kéo tay/chân tới đích. Dáng ưng ý thì lưu vào thư viện pose, rồi biến pose thành clip keyframe để xuất ra file.' },
  ];
  const RIG_TYPES = {
    limb: { label: 'Limb — chi (tay/chân)', desc: 'Tay và chân: chuỗi 2 xương + bàn tay/bàn chân, có IK/FK và pole. Dùng cho cánh tay, cẳng chân, cả chân trước của thú 4 chân.', demo: { name: 'Limb_L', parentRole: 'hips', type: 'limb' } },
    spine: { label: 'Spine — cột sống', desc: 'Chuỗi xương sống uốn cong theo đoạn (bendy). Càng nhiều đoạn thì lưng cong càng mượt, nhưng control cũng nhiều hơn.', demo: { name: 'Spine', parentRole: 'hips', type: 'spine' } },
    face: { label: 'Face — mặt/đầu', desc: 'Đầu, cổ, hàm, mắt: control xoay đầu và (khi rig có xương mặt) biểu cảm. Trên rig không có xương mặt thì type này chỉ điều khiển đầu/cổ.', demo: { name: 'Head', parentRole: 'spine', type: 'face' } },
    finger: { label: 'Finger — ngón tay', desc: 'Ngón tay: 3 đốt cong theo preset (nắm, duỗi, chỉ, cầm). Rig mitten (không có xương ngón) thì preset thoái hoá về bàn tay.', demo: { name: 'Finger_Index_L', parentRole: 'hand_L', type: 'finger' } },
    toe: { label: 'Toe — ngón chân', desc: 'Ngón chân: gập ở khớp bàn chân trước, giúp bàn chân bám đất khi đi/chạy thay vì trượt nguyên bàn.', demo: { name: 'Toe_L', parentRole: 'foot_L', type: 'toe' } },
    tail: { label: 'Tail — đuôi', desc: 'Đuôi: chuỗi 3 xương nối tiếp từ cuối cột sống, control vung theo đường cong. Thêm vào meta-rig rồi Generate lại là có.', demo: { name: 'Tail1', parentRole: 'spine', type: 'tail' } },
    wing: { label: 'Wing — cánh', desc: 'Cánh: 2 xương gập (cánh tay + cẳng cánh) gắn ở vai/lưng, dùng type limb nhưng đặt ở vị trí cánh. Cần 2 bên đối xứng.', demo: { name: 'Wing_L', parentRole: 'chest', type: 'limb' } },
    horn: { label: 'Horn — sừng', desc: 'Sừng: xương đơn gắn trên đầu, không cần IK — chỉ cần control xoay/đặt vị trí. Thêm bao nhiêu sừng cũng được.', demo: { name: 'Horn_L', parentRole: 'head', type: 'horn' } },
  };
  const EXTRA_BONES = {
    tail: { label: 'Đuôi (3 xương)', bones: (par, base) => [0, 1, 2].map(i => ({ name: 'Tail' + (i + 1), parent: i === 0 ? par : 'Tail' + i, pos: [base[0], base[1] + 0.03 * (i + 1), base[2] - 0.12 * (i + 1)], type: 'tail', role: null, side: '' })) },
    wing: { label: 'Cánh (2 bên, mỗi bên 2 xương)', bones: (par, base) => ['L', 'R'].map(s => ({ name: 'WingUpper_' + s, parent: par, pos: [base[0] + (s === 'L' ? -0.18 : 0.18), base[1] + 0.05, base[2] - 0.02], type: 'limb', role: null, side: s })).concat(['L', 'R'].map(s => ({ name: 'WingLower_' + s, parent: 'WingUpper_' + s, pos: [base[0] + (s === 'L' ? -0.38 : 0.38), base[1] + 0.12, base[2] - 0.05], type: 'limb', role: null, side: s }))) },
    horn: { label: 'Sừng (2 cái trên đầu)', bones: (par, base) => ['L', 'R'].map(s => ({ name: 'Horn_' + s, parent: par, pos: [base[0] + (s === 'L' ? -0.06 : 0.06), base[1] + 0.12, base[2]], type: 'horn', role: null, side: s })) },
    finger: { label: 'Ngón tay thêm (1 ngón, 3 đốt)', bones: (par, base) => [0, 1, 2].map(i => ({ name: 'FingerExtra' + (i + 1), parent: i === 0 ? par : 'FingerExtra' + i, pos: [base[0], base[1] - 0.03 * (i + 1), base[2] + 0.05 * (i + 1)], type: 'finger', role: null, side: '' })) },
  };

  /* ---------- tiến độ học (localStorage) ---------- */
  function loadProgress() { try { const o = JSON.parse(localStorage.getItem(LS_PROG) || '{}'); return { done: o.done || {}, at: o.at || null }; } catch (e) { return { done: {}, at: null }; } }
  function saveProgress(p) { try { localStorage.setItem(LS_PROG, JSON.stringify({ done: p.done || {}, at: Date.now() })); return true; } catch (e) { return false; } }
  function markDone(id, done = true) { const p = loadProgress(); if (done) p.done[id] = true; else delete p.done[id]; saveProgress(p); return p; }
  function isDone(id) { return !!loadProgress().done[id]; }
  function progress() { const p = loadProgress(), d = LESSONS.filter(l => p.done[l.id]).length; return { done: d, total: LESSONS.length, pct: Math.round(d / LESSONS.length * 100), doneIds: LESSONS.filter(l => p.done[l.id]).map(l => l.id) }; }
  function clearProgress() { try { localStorage.removeItem(LS_PROG); } catch (e) {} return progress(); }

  /* ---------- meta-rig hiện tại (bộ nhớ trang + localStorage) ---------- */
  let _meta = null;
  const _undo = [];
  function getMeta() { if (_meta) return _meta; try { const o = JSON.parse(localStorage.getItem(LS_META) || 'null'); if (o && Array.isArray(o.bones)) _meta = o; } catch (e) {} return _meta; }
  function setMeta(meta, save = true) { _meta = meta; if (save && meta) { try { localStorage.setItem(LS_META, JSON.stringify(meta)); } catch (e) {} } return _meta; }
  function clearMeta() { _meta = null; try { localStorage.removeItem(LS_META); } catch (e) {} }
  function pushUndo() { if (_meta) { _undo.push(JSON.stringify(_meta)); if (_undo.length > 30) _undo.shift(); } }
  function undoMeta() { const j = _undo.pop(); if (!j) return { ok: false, missing: ['không còn bước hoàn tác nào'] }; try { _meta = JSON.parse(j); setMeta(_meta); return { ok: true, bones: _meta.bones.length }; } catch (e) { return { ok: false, missing: ['bản hoàn tác lỗi: ' + e.message] }; } }
  function metaFromPresetId(id, H = null) {
    if (!hasRIGIFY()) return { ok: false, missing: ['thiếu module RIGIFY (src/80 chưa có trong build)'] };
    const r = RIGIFY.metaFromPreset(id, H);
    if (!r.ok) return r;
    setMeta(r.meta); return { ok: true, meta: r.meta, bones: r.bones, fingers: r.fingers, toes: r.toes, spineSegs: r.spineSegs };
  }
  function metaFromCurrentScene(sc) {
    if (!hasRIGIFY()) return { ok: false, missing: ['thiếu module RIGIFY (src/80 chưa có trong build)'] };
    if (!sc) return { ok: false, missing: ['chưa có nhân vật đang nhập'] };
    const r = RIGIFY.metaFromScene(sc);
    if (!r.ok) return r;
    setMeta(r.meta); return { ok: true, meta: r.meta, bones: r.bones, fingers: r.fingers, toes: r.toes, spineSegs: r.spineSegs };
  }
  /* meta-rig 4 chân từ nhân vật của user: tay → chân trước, chân → chân sau, + đuôi. */
  function quadMetaFromScene(sc) {
    if (!sc || !hasSK()) return { ok: false, missing: ['chưa có nhân vật đang nhập'] };
    const W = SK.worldRest(sc), R = SK.roles(sc);
    const pos = role => R[role] != null ? M.m4pos(W[R[role]]).map(v => +v.toFixed(4)) : null;
    const need = ['hips', 'spine', 'head', 'upperarm_L', 'upperarm_R', 'lowerarm_L', 'lowerarm_R', 'hand_L', 'hand_R', 'upperleg_L', 'upperleg_R', 'lowerleg_L', 'lowerleg_R', 'foot_L', 'foot_R'];
    const miss = need.filter(r => pos(r) == null);
    if (miss.length > 4) return { ok: false, missing: ['nhân vật thiếu vai trò để làm meta 4 chân: ' + miss.join(', ')] };
    const hips = pos('hips') || [0, 1, 0], spine = pos('spine') || hips;
    const b = (name, parent, role, type, side = '') => ({ name, parent, pos: pos(role) || hips, role, type, side });
    const bones = [
      b('Hips', null, 'hips', 'spine'), b('Spine', 'Hips', 'spine', 'spine'),
      b('Chest', 'Spine', 'chest', 'spine'), b('Neck', 'Chest', 'neck', 'face'), b('Head', 'Neck', 'head', 'face'),
      b('FrontUpper_L', 'Chest', 'upperarm_L', 'limb', 'L'), b('FrontLower_L', 'FrontUpper_L', 'lowerarm_L', 'limb', 'L'),
      b('FrontPaw_L', 'FrontLower_L', 'hand_L', 'limb', 'L'),
      b('FrontUpper_R', 'Chest', 'upperarm_R', 'limb', 'R'), b('FrontLower_R', 'FrontUpper_R', 'lowerarm_R', 'limb', 'R'),
      b('FrontPaw_R', 'FrontLower_R', 'hand_R', 'limb', 'R'),
      b('HindUpper_L', 'Hips', 'upperleg_L', 'limb', 'L'), b('HindLower_L', 'HindUpper_L', 'lowerleg_L', 'limb', 'L'),
      b('HindPaw_L', 'HindLower_L', 'foot_L', 'limb', 'L'),
      b('HindUpper_R', 'Hips', 'upperleg_R', 'limb', 'R'), b('HindLower_R', 'HindUpper_R', 'lowerleg_R', 'limb', 'R'),
      b('HindPaw_R', 'HindLower_R', 'foot_R', 'limb', 'R'),
      { name: 'Tail1', parent: 'Hips', pos: [hips[0], hips[1] + 0.03, hips[2] - 0.12], role: null, type: 'tail', side: '' },
      { name: 'Tail2', parent: 'Tail1', pos: [hips[0], hips[1] + 0.06, hips[2] - 0.24], role: null, type: 'tail', side: '' },
      { name: 'Tail3', parent: 'Tail2', pos: [hips[0], hips[1] + 0.09, hips[2] - 0.36], role: null, type: 'tail', side: '' },
    ].filter(x => x.pos != null);
    const meta = { format: 'bvhhtml-metarig', version: 1, preset: 'quadruped', label: 'Meta-rig 4 chân (từ nhân vật đang nhập)', kind: 'quadruped', names: '', H: SK.height ? (SK.height(sc).h || 1) : 1, bones, at: Date.now() };
    setMeta(meta);
    return { ok: true, meta, bones: bones.length, note: miss.length ? 'Thiếu vai trò (bỏ qua): ' + miss.join(', ') : 'Đủ 4 chân + đuôi', missingRoles: miss };
  }
  function emptyMeta(name = 'Meta-rig mới') {
    const meta = { format: 'bvhhtml-metarig', version: 1, preset: 'custom', label: name, kind: 'custom', names: '', H: 1, bones: [], at: Date.now() };
    setMeta(meta); return { ok: true, meta, bones: 0 };
  }

  /* ---------- sửa meta-rig ---------- */
  function addBone(meta, spec) {
    if (!meta || !Array.isArray(meta.bones)) return { ok: false, missing: ['chưa có meta-rig'] };
    const name = String(spec.name || '').trim();
    if (!name) return { ok: false, missing: ['chưa đặt tên xương'] };
    if (meta.bones.some(b => b.name === name)) return { ok: false, missing: ['đã có xương tên "' + name + '"'] };
    if (spec.parent && !meta.bones.some(b => b.name === spec.parent)) return { ok: false, missing: ['không có xương cha "' + spec.parent + '" trong meta-rig'] };
    if (!spec.pos || spec.pos.length !== 3 || spec.pos.some(v => !Number.isFinite(v))) return { ok: false, missing: ['vị trí phải là [x, y, z] số'] };
    if (!RIG_TYPES[spec.type]) return { ok: false, missing: ['rig type không có: ' + spec.type] };
    pushUndo();
    meta.bones.push({ name, parent: spec.parent || null, pos: spec.pos.map(v => +v.toFixed(4)), role: spec.role || null, type: spec.type, side: spec.side || '' });
    meta.at = Date.now(); setMeta(meta);
    return { ok: true, bones: meta.bones.length, name };
  }
  function removeBone(meta, name) {
    if (!meta) return { ok: false, missing: ['chưa có meta-rig'] };
    const i = meta.bones.findIndex(b => b.name === name);
    if (i < 0) return { ok: false, missing: ['không có xương "' + name + '"'] };
    pushUndo();
    const par = meta.bones[i].parent;
    meta.bones.splice(i, 1);
    for (const b of meta.bones) if (b.parent === name) b.parent = par;   // con nuôi về xương ông
    meta.at = Date.now(); setMeta(meta);
    return { ok: true, bones: meta.bones.length, reparented: par };
  }
  function moveBone(meta, name, pos) {
    if (!meta) return { ok: false, missing: ['chưa có meta-rig'] };
    const b = meta.bones.find(x => x.name === name);
    if (!b) return { ok: false, missing: ['không có xương "' + name + '"'] };
    if (!pos || pos.length !== 3 || pos.some(v => !Number.isFinite(v))) return { ok: false, missing: ['vị trí phải là [x, y, z] số'] };
    pushUndo();
    b.pos = pos.map(v => +v.toFixed(4)); meta.at = Date.now(); setMeta(meta);
    return { ok: true, name, pos: b.pos.slice() };
  }
  function setBoneType(meta, name, type) {
    if (!meta) return { ok: false, missing: ['chưa có meta-rig'] };
    const b = meta.bones.find(x => x.name === name);
    if (!b) return { ok: false, missing: ['không có xương "' + name + '"'] };
    if (!RIG_TYPES[type]) return { ok: false, missing: ['rig type không có: ' + type] };
    pushUndo();
    b.type = type; meta.at = Date.now(); setMeta(meta);
    return { ok: true, name, type };
  }
  /* thêm nhanh đuôi/cánh/sừng/ngón vào meta-rig (vị trí gợi ý theo xương cha, chỉnh được sau) */
  function addExtra(meta, kind, parentName) {
    if (!meta) return { ok: false, missing: ['chưa có meta-rig'] };
    const spec = EXTRA_BONES[kind];
    if (!spec) return { ok: false, missing: ['loại thêm không có: ' + kind] };
    const par = meta.bones.find(b => b.name === parentName);
    if (!par) return { ok: false, missing: ['chưa chọn xương cha "' + parentName + '"'] };
    pushUndo();
    const made = [];
    for (const nb of spec.bones(parentName, par.pos)) {
      if (meta.bones.some(b => b.name === nb.name)) continue;
      meta.bones.push(nb); made.push(nb.name);
    }
    meta.at = Date.now(); setMeta(meta);
    return { ok: true, added: made, bones: meta.bones.length, skipped: spec.bones(parentName, par.pos).length - made.length };
  }
  /* gán 1 rig type lên meta-rig: thêm xương mẫu của type đó (nếu chưa có) */
  function attachType(meta, typeId, sc) {
    if (!meta) return { ok: false, missing: ['chưa có meta-rig'] };
    const t = RIG_TYPES[typeId];
    if (!t) return { ok: false, missing: ['rig type không có: ' + typeId] };
    const d = t.demo;
    let par = meta.bones.find(b => (b.role === d.parentRole) || (b.name === d.parentRole));
    if (!par) par = meta.bones[0];
    if (!par) return { ok: false, missing: ['meta-rig chưa có xương nào để gắn vào'] };
    const name = d.name;
    if (meta.bones.some(b => b.name === name)) return { ok: false, missing: ['meta-rig đã có xương "' + name + '"'] };
    return addBone(meta, { name, parent: par.name, pos: [par.pos[0], par.pos[1] + 0.05, par.pos[2]], type: typeId, role: null, side: '' });
  }

  /* ---------- Generate (gọi RIGIFY team 29) ---------- */
  function generate(sc, meta) {
    if (!hasRIGIFY()) return { ok: false, missing: ['thiếu module RIGIFY (src/80 chưa có trong build) — chưa Generate được'] };
    if (!sc) return { ok: false, missing: ['chưa có nhân vật đang nhập'] };
    const m = meta || getMeta();
    if (!m || !Array.isArray(m.bones) || !m.bones.length) return { ok: false, missing: ['chưa có meta-rig (tạo ở mục 2/3/6 trước)'] };
    return RIGIFY.generateRig(sc, m);
  }

  /* ---------- kiểm từng bước của meta-rig (mục 6) ---------- */
  function validateMeta(meta) {
    const m = meta || getMeta();
    if (!m) return { ok: false, steps: [], missing: ['chưa có meta-rig'] };
    const byType = t => m.bones.filter(b => b.type === t);
    const byRole = r => m.bones.filter(b => b.role === r);
    const steps = [
      { id: 'name', label: 'Đã đặt tên meta-rig', done: !!(m.label && m.label.trim()), detail: m.label || '' },
      { id: 'spine', label: 'Có xương thân (hips/spine ≥ 2)', done: byType('spine').length + byRole('hips').length >= 2, detail: byType('spine').length + ' spine + ' + byRole('hips').length + ' hips' },
      { id: 'head', label: 'Có xương đầu (head/neck)', done: byType('face').length > 0 || byRole('head').length > 0, detail: byType('face').length + ' face' },
      { id: 'limb', label: 'Có ít nhất 1 chi (limb)', done: byType('limb').length > 0, detail: byType('limb').length + ' limb' },
      { id: 'types', label: 'Mọi xương đã gán rig type', done: m.bones.length > 0 && m.bones.every(b => !!RIG_TYPES[b.type]), detail: m.bones.filter(b => !RIG_TYPES[b.type]).map(b => b.name).join(', ') || 'đủ' },
      { id: 'count', label: 'Đủ xương để Generate (≥ 5)', done: m.bones.length >= 5, detail: m.bones.length + ' xương' },
    ];
    const missing = steps.filter(s => !s.done).map(s => s.label);
    return { ok: missing.length === 0, steps, done: steps.filter(s => s.done).length, total: steps.length, missing };
  }

  /* ---------- kiểm lỗi thực hành tự động (mục 4) ---------- */
  function checkBadPractices(sc, meta) {
    const findings = [];
    const add = (id, name, status, value, fix) => findings.push({ id, name, status, value, fix });
    if (!sc) { add('noscene', 'Có nhân vật để kiểm', 'FAIL', 'chưa nhập nhân vật', 'Nhập nhân vật ở tab "Nhập file" hoặc chờ nhân vật mẫu tải xong.'); return finish(findings); }
    // 1. scale chưa áp dụng: xương nào scale nghỉ ≠ 1
    const badScale = sc.joints.filter(j => { const s = sc.nodes[j].s; return s && (Math.abs(s[0] - 1) > 1e-6 || Math.abs(s[1] - 1) > 1e-6 || Math.abs(s[2] - 1) > 1e-6); });
    add('scale', 'Scale đã áp dụng (scale nghỉ = 1)', badScale.length ? 'FAIL' : 'PASS',
      badScale.length ? badScale.length + ' xương scale ≠ 1: ' + badScale.slice(0, 4).map(j => sc.nodes[j].name).join(', ') : 'mọi xương scale = 1',
      'Đặt scale xương về 1,1,1 trước khi Generate — scale lệch làm control sinh ra sai tỉ lệ.');
    // 2. parenting: xương cha không tồn tại / cha không phải xương
    const jset = new Set(sc.joints);
    const badPar = sc.joints.filter(j => { const p = sc.nodes[j].parent; return p != null && (p < 0 || p >= sc.nodes.length); });
    add('parenting-scene', 'Parenting xương đúng (cha là xương có thật)', badPar.length ? 'FAIL' : 'PASS',
      badPar.length ? badPar.length + ' xương cha lỗi' : 'cây cha–con liền mạch',
      'Xương con phải parent vào xương cha trong cùng cây rig, không parent vào mesh hay object ngoài.');
    if (meta) {
      const names = new Set(meta.bones.map(b => b.name));
      const badMetaPar = meta.bones.filter(b => b.parent != null && !names.has(b.parent));
      add('parenting-meta', 'Parenting meta-rig đúng (cha có trong meta)', badMetaPar.length ? 'FAIL' : 'PASS',
        badMetaPar.length ? badMetaPar.map(b => b.name + ' → cha thiếu "' + b.parent + '"').join('; ') : 'mọi xương meta đều có cha hợp lệ',
        'Sửa xương cha về tên xương có trong meta-rig, hoặc để trống (xương gốc).');
      const dup = meta.bones.map(b => b.name).filter((n, i, a) => a.indexOf(n) !== i);
      add('dup', 'Tên xương meta không trùng', dup.length ? 'FAIL' : 'PASS', dup.length ? 'trùng: ' + [...new Set(dup)].join(', ') : 'không trùng', 'Đổi tên xương trùng trước khi Generate.');
    }
    // 3. vai trò chính còn thiếu
    if (hasSK()) {
      const R = SK.roles(sc), need = ['hips', 'spine', 'head', 'upperarm_L', 'upperarm_R', 'upperleg_L', 'upperleg_R'];
      const miss = need.filter(r => R[r] == null);
      add('roles', 'Đủ vai trò chính (hông/cột sống/đầu/tay/chân)', miss.length ? 'FAIL' : 'PASS',
        miss.length ? 'thiếu: ' + miss.join(', ') : need.length + '/' + need.length + ' vai trò',
        'Rig thiếu vai trò thì Generate bỏ qua phần đó — kiểm lại tên xương hoặc dùng tab "Nhận diện xương".');
    }
    // 4. đối xứng trái/phải (đặt khớp sai trục thường lộ ở đây)
    if (hasSK() && hasM()) {
      try {
        const W = SK.worldRest(sc), R = SK.roles(sc);
        const pairs = [['shoulder_L', 'shoulder_R'], ['upperarm_L', 'upperarm_R'], ['lowerarm_L', 'lowerarm_R'], ['upperleg_L', 'upperleg_R'], ['lowerleg_L', 'lowerleg_R']];
        let worst = 0, worstPair = '';
        for (const [a, b] of pairs) {
          if (R[a] == null || R[b] == null) continue;
          const pa = M.m4pos(W[R[a]]), pb = M.m4pos(W[R[b]]);
          const e = Math.hypot(pa[0] + pb[0], pa[1] - pb[1], pa[2] - pb[2]) * 1000;
          if (e > worst) { worst = e; worstPair = a + '/' + b; }
        }
        add('symmetry', 'Khớp trái/phải đối xứng (lệch < 20 mm)', worst <= 20 ? 'PASS' : worst <= 50 ? 'WARN' : 'FAIL',
          'lệch đối xứng lớn nhất ' + worst.toFixed(1) + ' mm' + (worstPair ? ' @ ' + worstPair : ''),
          'Khớp đặt lệch trục làm 2 bên không gương nhau — dời khớp về vị trí đối xứng qua trục giữa thân.');
      } catch (e) { add('symmetry', 'Khớp trái/phải đối xứng', 'INFO', 'không đo được: ' + e.message, ''); }
    }
    // 5. weight chưa gắn
    if (hasRIG() && typeof RIG.weightStats === 'function') {
      try {
        const w = RIG.weightStats(sc);
        add('weight', 'Mọi đỉnh đã gắn da (không đỉnh "mồ côi")', w.unweighted === 0 ? 'PASS' : 'FAIL',
          w.unweighted + '/' + w.verts + ' đỉnh chưa gắn da',
          'Chạy "Gắn da tự động" ở tab Rig trước khi Generate — đỉnh không có weight sẽ đứng yên khi control kéo.');
      } catch (e) { add('weight', 'Mọi đỉnh đã gắn da', 'INFO', 'không đo được: ' + e.message, ''); }
    }
    // 6. ngón tay (RIGIFY fingerStatus)
    if (hasRIGIFY() && typeof RIGIFY.fingerStatus === 'function') {
      try {
        const f = RIGIFY.fingerStatus(sc);
        add('fingers', 'Xương ngón tay', f.fingerCount === 10 ? 'PASS' : 'INFO',
          f.fingerCount + '/10 ngón · thiếu: ' + (f.missing.slice(0, 4).join(', ') || 'không'),
          'Rig không có xương ngón thì preset tay thoái hoá về bàn tay — vẫn dùng được, nhưng không tạo dáng từng ngón được.');
      } catch (e) { add('fingers', 'Xương ngón tay', 'INFO', 'không đo được: ' + e.message, ''); }
    }
    // 7. kiểm rig tổng (uốn 90° + rò weight) — tái dùng RIGIFY.checkRig
    if (hasRIGIFY() && typeof RIGIFY.checkRig === 'function') {
      try {
        const c = RIGIFY.checkRig(sc);
        for (const ck of c.checks) if (ck.st !== 'PASS') add('rigcheck-' + ck.name, 'Kiểm rig: ' + ck.name, ck.st, ck.value, 'Xem chi tiết ở tab Rigify (team 29) — sửa lỗi đó rồi Generate lại.');
        if (!c.checks.some(ck => ck.st !== 'PASS')) add('rigcheck', 'Kiểm rig tổng (uốn 90° + weight)', 'PASS', c.pass + ' PASS / ' + c.fail + ' FAIL', '');
      } catch (e) { add('rigcheck', 'Kiểm rig tổng', 'INFO', 'không đo được: ' + e.message, ''); }
    }
    return finish(findings);
    function finish(fs) {
      return { findings: fs, pass: fs.filter(f => f.status === 'PASS').length,
        fail: fs.filter(f => f.status === 'FAIL').length, warn: fs.filter(f => f.status === 'WARN').length };
    }
  }

  /* ---------- tạo dáng (mục 8): góc khớp → pose, thư viện pose, pose → clip ---------- */
  /* angles: { vaiTrò: {axis:[x,y,z], deg} } — áp tuyệt đối từ tư thế nghỉ */
  function poseFromAngles(sc, angles) {
    if (!hasPOSE() || !hasM()) return { ok: false, missing: ['thiếu module POSE/M'] };
    const p = POSE.fromRest(sc), R = SK.roles(sc);
    const applied = [];
    for (const [role, a] of Object.entries(angles || {})) {
      const j = R[role]; if (j == null || !a || !a.axis) continue;
      POSE.rotateWorld(p, j, a.axis, (a.deg || 0) * M.D2R);
      applied.push(role + ' ' + (a.deg || 0) + '°');
    }
    return { ok: true, pose: p, applied };
  }
  function poseToClip(sc, pose, o = {}) {
    if (!hasPOSE() || !hasM()) return { ok: false, missing: ['thiếu module POSE/M'] };
    const frames = Math.max(2, Math.min(600, +o.frames || 24)), fps = +o.fps || 30;
    const easeIn = Math.max(0, Math.min(frames, +o.easeIn || 0));
    const rest = POSE.fromRest(sc);
    const anim = { name: o.name || 'PoseClip', fps, n: frames, tracks: new Map() };
    for (let k = 0; k < frames; k++) {
      let t = easeIn > 0 ? Math.min(1, k / easeIn) : 1;
      t = t * t * (3 - 2 * t);   // smoothstep: mở đầu êm, không giật từ tư thế nghỉ
      const p = POSE.clone(rest);
      for (const j of sc.joints) {
        p.r[j] = M.qslerp(rest.r[j], pose.r[j], t);
        p.t[j] = M.lerp3(rest.t[j], pose.t[j], t);
      }
      POSE.writeFrame(anim, k, p, sc.joints);
    }
    return { ok: true, anim, frames, fps, name: anim.name };
  }
  /* thư viện pose (localStorage — chỉ lưu số, không lưu mesh) */
  function loadPoses() { try { const a = JSON.parse(localStorage.getItem(LS_POSES) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function savePoses(list) { try { localStorage.setItem(LS_POSES, JSON.stringify(list)); return true; } catch (e) { return false; } }
  function addPose(name, pose) {
    const nm = String(name || '').trim() || ('Pose ' + (loadPoses().length + 1));
    const list = loadPoses().filter(p => p.name !== nm);
    list.unshift({ name: nm, at: Date.now(), r: pose.r.map(q => [...q]), t: pose.t.map(v => [...v]) });
    savePoses(list);
    return { ok: true, name: nm, total: list.length };
  }
  function deletePose(name) { const list = loadPoses().filter(p => p.name !== name); savePoses(list); return { ok: true, total: list.length }; }
  function poseByName(name) { const p = loadPoses().find(x => x.name === name); return p || null; }

  /* ---------- tự kiểm ---------- */
  function selfCheck() {
    const checks = [];
    const mk = (name, stt, value, detail = '') => { checks.push({ name, st: stt, value, detail }); return stt === 'PASS'; };
    try {
      mk('Học Rigify · đủ 7 mục dàn ý (2–8)', LESSONS.length === 7 ? 'PASS' : 'FAIL', LESSONS.map(l => l.n).join(', '));
      mk('Học Rigify · đủ 8 rig types', Object.keys(RIG_TYPES).length === 8 ? 'PASS' : 'FAIL', Object.keys(RIG_TYPES).join(', '));
      const p0 = progress();
      markDone('L2', true); const p1 = progress();
      const progOk = p1.done === p0.done + (p0.doneIds.includes('L2') ? 0 : 1) && isDone('L2');
      markDone('L2', p0.doneIds.includes('L2'));   // trả lại trạng thái cũ
      mk('Học Rigify · tiến độ lưu/đọc localStorage', progOk ? 'PASS' : 'FAIL', p1.done + '/' + p1.total + ' mục · ' + p1.pct + '%', 'đánh dấu L2 rồi khôi phục');
      if (!hasRIGIFY() || !hasRIG() || !hasPOSE() || !hasSK()) {
        mk('Học Rigify · có đủ module RIGIFY/RIG/POSE/SK', 'FAIL', 'thiếu module — các kiểm dưới đây bỏ qua');
        return finish(checks);
      }
      const sc = RIG.build(RIG.defaults('normal'), 'mixamo', false);
      const mPreset = metaFromPresetId('chibi');
      mk('Học Rigify · tạo meta-rig 2 chân từ preset chibi',
        mPreset.ok && mPreset.bones > 0 ? 'PASS' : 'FAIL',
        mPreset.ok ? mPreset.bones + ' xương · ' + mPreset.fingers + ' ngón tay · ' + mPreset.spineSegs + ' đoạn cột sống' : (mPreset.missing || []).join('; '));
      const quad = quadMetaFromScene(sc);
      mk('Học Rigify · tạo meta-rig 4 chân từ nhân vật',
        quad.ok && quad.bones >= 10 ? 'PASS' : 'FAIL',
        quad.ok ? quad.bones + ' xương · ' + (quad.note || '') : (quad.missing || []).join('; '),
        quad.ok ? 'chân trước = tay, chân sau = chân, + đuôi 3 xương' : '');
      const gen = generate(sc, getMeta());
      mk('Học Rigify · Generate rig thật (RIGIFY team 29)',
        gen.ok && gen.controls > 0 ? 'PASS' : 'FAIL',
        gen.ok ? gen.controls + ' control · ' + gen.constraints + ' ràng buộc · ' + gen.drivers + ' driver' : (gen.missing || []).join('; '),
        gen.ok && gen.missed && gen.missed.length ? 'thiếu: ' + gen.missed.slice(0, 3).join(', ') : 'đủ xương meta');
      const em = emptyMeta('Kiểm từ đầu');
      const v0 = validateMeta(em.meta);
      mk('Học Rigify · kiểm từng bước báo đúng bước thiếu (meta trống)',
        !v0.ok && v0.missing.length >= 4 ? 'PASS' : 'FAIL',
        'thiếu ' + v0.missing.length + ' bước: ' + v0.missing.join(' · '));
      addBone(em.meta, { name: 'Hips', parent: null, pos: [0, 1, 0], type: 'spine', role: 'hips' });
      addBone(em.meta, { name: 'Spine', parent: 'Hips', pos: [0, 1.2, 0], type: 'spine', role: 'spine' });
      addBone(em.meta, { name: 'Head', parent: 'Spine', pos: [0, 1.6, 0], type: 'face', role: 'head' });
      addBone(em.meta, { name: 'Arm_L', parent: 'Spine', pos: [-0.2, 1.4, 0], type: 'limb', role: 'upperarm_L', side: 'L' });
      addBone(em.meta, { name: 'Leg_L', parent: 'Hips', pos: [-0.1, 0.9, 0], type: 'limb', role: 'upperleg_L', side: 'L' });
      const v1 = validateMeta(em.meta);
      mk('Học Rigify · thêm xương tay → đủ bước để Generate',
        v1.ok && v1.done === v1.total ? 'PASS' : 'FAIL', v1.done + '/' + v1.total + ' bước · ' + (v1.missing.join(', ') || 'đủ'));
      const tail = addExtra(em.meta, 'tail', 'Hips');
      mk('Học Rigify · thêm đuôi thật vào meta-rig (3 xương)',
        tail.ok && tail.added.length === 3 ? 'PASS' : 'FAIL',
        tail.ok ? 'thêm: ' + tail.added.join(', ') + ' · tổng ' + tail.bones + ' xương' : (tail.missing || []).join('; '));
      const un = undoMeta();
      mk('Học Rigify · hoàn tác meta-rig (undo)',
        un.ok && un.bones === tail.bones - 3 ? 'PASS' : 'FAIL',
        un.ok ? 'về ' + un.bones + ' xương' : (un.missing || []).join('; '));
      const bad = checkBadPractices(sc, getMeta());
      mk('Học Rigify · kiểm lỗi thực hành chạy được trên rig thật',
        bad.findings.length > 0 ? 'PASS' : 'FAIL',
        bad.pass + ' PASS / ' + bad.fail + ' FAIL / ' + bad.warn + ' WARN trong ' + bad.findings.length + ' mục kiểm',
        bad.findings.filter(f => f.status === 'FAIL').map(f => f.name).join('; ') || 'không lỗi FAIL');
      const rt = RIGIFY.saveMetaPreset(getMeta());
      const ld = RIGIFY.loadMetaPreset(rt);
      mk('Học Rigify · lưu/tải meta-rig JSON khứ hồi',
        ld.ok && ld.bones === getMeta().bones.length ? 'PASS' : 'FAIL',
        ld.ok ? ld.bones + ' xương sau khi đọc lại' : (ld.missing || []).join('; '));
      const pa = poseFromAngles(sc, { upperarm_L: { axis: [0, 0, 1], deg: 45 }, upperleg_L: { axis: [1, 0, 0], deg: -30 } });
      const pc = pa.ok ? poseToClip(sc, pa.pose, { name: 'KiemPose', frames: 24, fps: 30, easeIn: 8 }) : null;
      mk('Học Rigify · pose → keyframe clip 24 frame',
        pc && pc.ok && pc.anim.n === 24 ? 'PASS' : 'FAIL',
        pc && pc.ok ? pc.anim.n + ' frame @ ' + pc.anim.fps + ' fps · ' + pc.anim.tracks.size + ' track' : (pa.missing || []).join('; '),
        pa.ok ? 'áp: ' + pa.applied.join('; ') : '');
      const sv = addPose('KiemPose', pa.pose);
      const back = poseByName('KiemPose');
      mk('Học Rigify · lưu pose vào thư viện + đọc lại',
        sv.ok && back && back.r.length === pa.pose.r.length ? 'PASS' : 'FAIL',
        sv.ok ? sv.total + ' pose trong thư viện' : 'lưu lỗi');
      deletePose('KiemPose');
      // khôi phục meta preset chibi để không để lại meta kiểm trong bộ nhớ
      metaFromPresetId('chibi');
    } catch (e) {
      mk('Học Rigify · selfCheck chạy hết không ném lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '');
    }
    return finish(checks);
    function finish(cs) {
      const pass = cs.filter(c => c.st === 'PASS').length, fail = cs.filter(c => c.st === 'FAIL').length;
      return { pass, fail, info: cs.filter(c => c.st === 'INFO').length, checks: cs };
    }
  }
  function runTests(rows, row) {
    let r;
    try { r = selfCheck(); } catch (e) { rows.push(row('AY', 'RIGIFYLEARN.selfCheck() chạy được', 'FAIL', e.message)); return; }
    for (const c of r.checks) rows.push(row('AY', 'Học Rigify · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AY', 'Học Rigify · TỔNG', r.fail ? 'FAIL' : 'PASS', `${r.pass} PASS / ${r.fail} FAIL`, 'RIGIFYLEARN.selfCheck()'));
  }

  return { VERSION: 'v8-rigifylearn-1', LESSONS, RIG_TYPES, EXTRA_BONES,
    loadProgress, saveProgress, markDone, isDone, progress, clearProgress,
    getMeta, setMeta, clearMeta, pushUndo, undoMeta,
    metaFromPresetId, metaFromCurrentScene, quadMetaFromScene, emptyMeta,
    addBone, removeBone, moveBone, setBoneType, addExtra, attachType, generate,
    validateMeta, checkBadPractices,
    poseFromAngles, poseToClip, loadPoses, savePoses, addPose, deletePose, poseByName,
    selfCheck, runTests };
})();
if (window.BVHAPP) window.BVHAPP.RIGIFYLEARN = RIGIFYLEARN;
