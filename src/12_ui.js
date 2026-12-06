"use strict";
/* ===================================================================================
   10_ui.js — giao diện: nguồn (video / camera / mẫu / animation có sẵn / JSON), rig đích,
   giải & lọc, danh sách clip, xuất + xem lại file đã xuất, kiểm thử, phát lại đồng bộ video.
   =================================================================================== */
(() => {
  const $ = id => document.getElementById(id);
  const S = { raw: null, take: null, target: null, targetItem: null, anim: null, sol: null, clips: [], activeClip: -1, frame: 0, playing: false,
    previews: [], exported: null, testRows: [], animSrc: null, srcKind: '', abort: null, stream: null, hooks: [], onTarget: [], preExport: [], onAnim: [] };
  const log = (...a) => { const el = $('log'); el.textContent += a.join(' ') + '\n'; el.scrollTop = el.scrollHeight; console.log(...a); };
  const status = t => { $('status').textContent = t; };
  window.addEventListener('error', e => log('LỖI:', e.message));
  window.addEventListener('unhandledrejection', e => log('LỖI:', e.reason && e.reason.message || e.reason));
  // ---- tab
  $('tabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + b.dataset.t)); };
  for (const [k, v] of Object.entries(SK.PRESETS)) { $('sPreset').add(new Option(v.label, k)); $('eBvhNames').add(new Option('Đổi sang ' + v.label, k)); }
  // ---- viewport
  VIEW.init($('gl'));
  const bindToggle = (id, key) => { $(id).onchange = () => { VIEW.opts[key] = $(id).checked; }; };
  bindToggle('vMesh', 'mesh'); bindToggle('vSkel', 'skeleton'); bindToggle('vLm', 'landmarks'); bindToggle('vGrid', 'grid'); bindToggle('vXray', 'xray');
  $('vVid').onchange = () => $('views').classList.toggle('withvid', $('vVid').checked);
  const slider = (id, fmt) => { const f = () => $(id + 'V').textContent = fmt($(id).value); $(id).oninput = f; f(); };
  slider('cVis', v => (+v).toFixed(2)); slider('cHam', v => v === '0' ? 'tắt' : '±' + v + ' frame'); slider('cMin', v => (+v).toFixed(1) + ' Hz'); slider('cBeta', v => (+v).toFixed(2)); slider('cSig', v => v === '0' ? 'tắt' : 'σ ' + v);
  const dl = (data, name, mime) => { const b = data instanceof Blob ? data : new Blob([data], { type: mime }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };

  // ---- rig đích
  /* opts.skipAutoSolve (BUG 2, 2026-12-04): setTarget() la async — phan duoi
     chay `if (S.take) solveNow()` se giai lai take cu (vd. take demo "Mocap"
     61f tu luc khoi dong) va ghi de S.anim. Cac nut "Xem nguon"/"Xem dich"
     cua MOCAPSIM chi doi rig de xem truoc, khong muon giai lai take cu, nen
     truyen { skipAutoSolve: true } de giu nguyen S.anim hien tai; mac dinh
     (khong truyen opts) giu hanh vi cu cho moi noi goi khac. */
  async function setTarget(sc, opts = {}) {
    if (S.targetItem) VIEW.remove(S.targetItem); S.target = sc; S.targetItem = await VIEW.add(sc, { label: 'Rig đích' }); S.anim = null; S.sol = null; S.activeClip = -1; S.frame = 0;
    /* Đội L (v7): dựng lại danh sách clip theo rig mới — clip của rig cũ giữ lại sẽ
       áp track theo chỉ số node của rig cũ lên rig mới: nhân vật gập/bẹp + quality()
       đọc sc.nodes[j].name của track lạ → TypeError "reading 'name'" khi bấm clip. */
    S.clips = (sc.anims || []).map(a => ({ ...a, name: a.name })); renderClips();
    const roles = SK.roles(sc), h = SK.height(sc);
    const want = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'upperarm_L', 'lowerarm_L', 'hand_L', 'shoulder_R', 'upperarm_R', 'lowerarm_R', 'hand_R', 'upperleg_L', 'lowerleg_L', 'foot_L', 'toe_L', 'upperleg_R', 'lowerleg_R', 'foot_R', 'toe_R'];
    $('roleTable').innerHTML = '<tr><th>Vai trò</th><th>Xương nhận ra</th></tr>' + want.map(r => `<tr><td>${r}</td><td>${r in roles ? '✓ ' + esc(sc.nodes[roles[r]].name) : '<span class="st FAIL">thiếu</span>'}</td></tr>`).join('');
    const warn = sc.nodes.filter(n => n.warn || n.postWarn).length;
    $('rigInfo').innerHTML = `<b>${esc(sc.name)}</b> · nguồn ${sc.source} · ${sc.joints.length} xương · ${sc.meshes.length} mesh · ${sc.meshes.reduce((s, m) => s + m.idx.length / 3, 0)} tam giác · cao ${h.h.toFixed(2)} m${sc.anims.length ? ' · có ' + sc.anims.length + ' clip sẵn' : ''}${warn ? `<br>⚠ ${warn} xương có RotationOrder/PostRotation lạ — kết quả có thể lệch` : ''}`;
    VIEW.overlay.ground = h.lo; VIEW.pose(S.targetItem, null, 0); VIEW.frameAll();
    if (S.take && !(opts && opts.skipAutoSolve)) solveNow(); enable();
    for (const f of S.onTarget) try { f(sc); } catch (e) { log('Lỗi cập nhật rig:', e.message); }
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  $('bBuiltin').onclick = () => setTarget(SK.buildSkeleton($('sPreset').value, +$('sHeight').value || 1.78, true));
  $('fModel').onchange = async e => { const f = e.target.files[0]; if (!f) return; status('Đọc model ' + f.name + '…');
    try { const buf = await f.arrayBuffer(); const sc = /\.fbx$/i.test(f.name) ? await FBX.parse(buf) : GLTF.parse(buf); sc.name = f.name.replace(/\.[^.]+$/, ''); await setTarget(sc); status('Đã mở ' + f.name); log(`Model: ${f.name} — ${sc.joints.length} xương, ${sc.meshes.length} mesh`); }
    catch (err) { log('Không mở được model:', err.message); status('Lỗi model'); } };

  // ---- nguồn
  async function setTake(tk, kind) {
    S.raw = tk; S.srcKind = kind; $('bLmSave').disabled = false;
    const ok = tk.ok.reduce((s, v) => s + v, 0);
    $('srcInfo').innerHTML = `<b>${esc(tk.src)}</b> · ${tk.n} frame · ${tk.fps} fps · ${(tk.n / tk.fps).toFixed(2)} s · thấy người ở ${(ok / tk.n * 100).toFixed(0)}% frame`;
    $('oT1').value = 0; $('oRoot').value = kind === 'anim' ? 'source' : 'feet';
    if (!S.target) await setTarget(SK.buildSkeleton($('sPreset').value, +$('sHeight').value || 1.78, true)); else solveNow();
  }
  $('fVideo').onchange = e => { const f = e.target.files[0]; if (!f) return; const v = $('vid'); v.src = URL.createObjectURL(f); v.onloadedmetadata = () => { $('sT1').value = v.duration.toFixed(2); log(`Video: ${f.name} — ${v.videoWidth}×${v.videoHeight}, ${v.duration.toFixed(2)} s`); };
    $('bRun').disabled = false; $('vVid').checked = true; $('views').classList.add('withvid'); };
  $('bRun').onclick = async () => { const v = $('vid'); S.abort = new AbortController(); $('bStop').disabled = false; $('bRun').disabled = true;
    try { status('Phân tích video…'); const t0 = performance.now();
      const tk = await MOCAP.runVideo(v, { fps: +$('sFps').value, start: +$('sT0').value, end: +$('sT1').value || v.duration, model: $('sModel').value, delegate: $('sDel').value, customModel: $('fTask').files[0] },
        (k, n, tk) => { $('prog').style.width = ((k + 1) / n * 100) + '%'; status(`Phân tích ${k + 1}/${n}`); draw2D(tk, k); }, log, S.abort.signal);
      if ($('sMirror').checked) MOCAP.mirror(tk); tk.videoT0 = +$('sT0').value;
      log(`Xong ${tk.n} frame trong ${((performance.now() - t0) / 1000).toFixed(1)} s`); await setTake(tk, 'video'); status('Đã phân tích video'); }
    catch (err) { log('Phân tích lỗi:', err.message); status('Lỗi: ' + err.message); }
    finally { $('bStop').disabled = true; $('bRun').disabled = false; } };
  $('bStop').onclick = () => S.abort && S.abort.abort();
  $('bCam').onclick = async () => { try { S.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false }); const v = $('vid'); v.srcObject = S.stream; await v.play();
      $('vVid').checked = true; $('views').classList.add('withvid'); $('bRec').disabled = false; $('sMirror').checked = true; log('Camera đã bật'); } catch (e) { log('Không bật được camera:', e.message); } };
  $('bRec').onclick = async () => { const v = $('vid'); for (let i = 3; i > 0; i--) { status('Ghi sau ' + i + '…'); await new Promise(r => setTimeout(r, 1000)); }
    S.abort = new AbortController(); $('bStop').disabled = false;
    try { const tk = await MOCAP.runCamera(v, { fps: +$('sFps').value, seconds: +$('camSec').value, model: $('sModel').value, delegate: $('sDel').value, customModel: $('fTask').files[0] },
        (k, n, tk) => { $('prog').style.width = ((k + 1) / n * 100) + '%'; status(`Ghi ${k + 1}/${n}`); draw2D(tk, k); }, log, S.abort.signal);
      if ($('sMirror').checked) MOCAP.mirror(tk); await setTake(tk, 'camera'); status('Đã ghi camera'); } catch (e) { log('Ghi lỗi:', e.message); } finally { $('bStop').disabled = true; } };
  $('bDemo').onclick = async () => { const tk = MOCAP.synth($('sDemo').value, { seed: Math.floor(Math.random() * 1e6) }); $('vVid').checked = false; $('views').classList.remove('withvid');
    log(`Tạo chuyển động mẫu "${$('sDemo').value}" (có nhiễu, mất điểm, đột biến như video thật)`); await setTake(tk, 'demo'); };
  $('bLmSave').onclick = () => S.raw && dl(MOCAP.toJSON(S.raw), ($('eName').value || 'mocap') + '_landmarks.json', 'application/json');
  $('fLm').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { await setTake(MOCAP.fromJSON(await f.text()), 'json'); log('Đã mở điểm khớp ' + f.name); } catch (err) { log(err.message); } };
  $('fAnim').onchange = async e => { const f = e.target.files[0]; if (!f) return;
    try { const buf = await f.arrayBuffer(); let sc; if (/\.bvh$/i.test(f.name)) { sc = BVH.parse(new TextDecoder().decode(buf)); autoUnits(sc); } else if (/\.fbx$/i.test(f.name)) sc = await FBX.parse(buf); else sc = GLTF.parse(buf);
      if (!sc.anims.length) throw new Error('File không có animation'); S.animSrc = sc; $('sAnimClip').innerHTML = ''; sc.anims.forEach((a, i) => $('sAnimClip').add(new Option(`${a.name} (${(a.n / a.fps).toFixed(2)} s, ${a.n} frame)`, i)));
      $('animPick').style.display = 'flex'; log(`Animation nguồn: ${f.name} — ${sc.joints.length} xương, ${sc.anims.length} clip`); } catch (err) { log('Không đọc được:', err.message); } };
  $('bUseAnim').onclick = async () => { const sc = S.animSrc, an = sc.anims[+$('sAnimClip').value];
    try { const tk = SOLVE.animToTake(sc, an); $('oName').value = an.name; await setTake(tk, 'anim'); log(`Retarget "${an.name}" (${an.n} frame) sang rig đích`); } catch (err) { log('Không retarget được:', err.message); } };
  /* BVH: đoán đơn vị (cm / inch / m) từ chiều cao bộ xương → đổi về mét */
  function autoUnits(sc) { const h = SK.height(sc).h; const s = h > 50 ? 0.01 : h > 20 ? 0.0254 : h > 3 ? 1 / 10 : 1;
    if (s !== 1) { sc.nodes.forEach(n => n.t = M.scl(n.t, s)); for (const an of sc.anims) for (const [, tr] of an.tracks) if (tr.t) for (let i = 0; i < tr.t.length; i++) tr.t[i] *= s;
      const W = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W[j])); log(`BVH: đổi đơn vị ×${s} (bộ xương cao ${h.toFixed(1)})`); } }

  // ---- giải
  function cleanOpts() { return { visThr: +$('cVis').value, hampelWin: +$('cHam').value, minCutoff: +$('cMin').value, beta: +$('cBeta').value, smooth: true }; }
  function solveNow() {
    if (!S.raw || !S.target) return;
    try { const t0 = performance.now();
      let tk = SOLVE.resample(S.raw, +$('oFps').value, +$('oT0').value || 0, +$('oT1').value || null);
      tk.truth = null; const cs = S.srcKind === 'anim' ? { filled: 0, outliers: 0 } : MOCAP.clean(tk, cleanOpts());
      const sol = SOLVE.solve(S.target, tk, { root: $('oRoot').value, footLock: $('oLock').checked, jump: $('oJump').checked && S.srcKind !== 'anim', hands: $('oHands').checked, head: $('oHead').checked,
        faceFront: $('oFront').checked, loop: $('oLoop').checked, loopBlend: +$('oLoopB').value, smoothSigma: +$('cSig').value, name: $('oName').value || 'Mocap' });
      S.take = tk; S.sol = sol; S.anim = sol.anim; S.frame = 0; S.activeClip = -1;
      $('scrub').max = sol.anim.n - 1; renderQuality(); for (const f of S.onAnim) f(S.anim);
      log(`Giải ${tk.n} frame trong ${(performance.now() - t0).toFixed(0)} ms · lấp ${cs.filled} điểm, lọc ${cs.outliers} ngoại lai · neo chân ${sol.locked} frame·chân`);
      status(`Clip "${sol.anim.name}": ${sol.anim.n} frame, ${(sol.anim.n / sol.anim.fps).toFixed(2)} s`); enable(); VIEW.frameAll();
    } catch (err) { log('Giải lỗi:', err.message); status('Lỗi giải: ' + err.message); }
  }
  $('bSolve').onclick = solveNow;
  for (const id of ['oRoot', 'oLock', 'oJump', 'oHands', 'oHead', 'oFront', 'oLoop', 'oFps']) $(id).addEventListener('change', solveNow);
  for (const id of ['cVis', 'cHam', 'cMin', 'cBeta', 'cSig']) $(id).addEventListener('change', solveNow);
  function renderQuality() { const q = SOLVE.quality(S.target, S.anim, S.sol);
    $('qTable').innerHTML = '<tr><th>Kiểm tra</th><th>Giá trị</th><th></th></tr>' + q.map(r => `<tr><td>${r[0]}<br><span class="mono">${r[3]}</span></td><td class="mono">${r[1]}</td><td><span class="st ${r[2]}">${r[2]}</span></td></tr>`).join(''); }
  $('bAddClip').onclick = () => { if (!S.anim) return; const a = { ...S.anim, name: uniqueName($('oName').value || 'Clip') }; S.clips.push(a); S.activeClip = S.clips.length - 1; renderClips(); log(`Thêm clip "${a.name}"`); enable(); };
  const uniqueName = n => { let k = n, i = 2; while (S.clips.some(c => c.name === k)) k = n + '_' + i++; return k; };
  function renderClips() { const el = $('clipList'); if (!S.clips.length) { el.innerHTML = '<div class="note">Chưa có clip.</div>'; return; }
    el.innerHTML = ''; S.clips.forEach((c, i) => { const d = document.createElement('div'); d.className = 'clip' + (i === S.activeClip ? ' on' : '');
      d.innerHTML = `<button class="tbtn" title="Xem">▶</button><input value="${esc(c.name)}"><span class="mono">${(c.n / c.fps).toFixed(2)} s</span><button class="tbtn" title="Xoá">✕</button>`;
      const [bv, inp, , bx] = d.children; bv.onclick = () => { S.activeClip = i; S.anim = c; S.sol = null; S.frame = 0; $('scrub').max = c.n - 1; renderClips(); renderQuality(); };
      inp.onchange = () => { c.name = uniqueName(inp.value || 'Clip'); inp.value = c.name; }; bx.onclick = () => { S.clips.splice(i, 1); S.activeClip = -1; renderClips(); enable(); }; el.appendChild(d); }); }
  function enable() { const has = !!(S.anim && S.target); for (const id of ['bBvh', 'bGlb', 'bFbx', 'bAll', 'bAddClip']) $(id).disabled = !has; $('bSolve').disabled = !(S.raw && S.target); }

  // ---- xuất
  const exportAnims = all => (all && S.clips.length ? S.clips : [S.anim]).filter(Boolean);
  function nameOfFn() { const p = $('eBvhNames').value; if (p === 'target') return n => n.name; const P = SK.PRESETS[p];
    return n => { if (n.canon) return P.name(n.canon); const r = SK.roleOf(n.name); const side = SK.sideOf(n.name);
      const canon = { hips: 'Hips', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head' }[r] || (r && side ? { shoulder: 'Shoulder', upperarm: 'Arm', lowerarm: 'ForeArm', hand: 'Hand', upperleg: 'UpLeg', lowerleg: 'Leg', foot: 'Foot', toe: 'ToeBase' }[r] : null);
      if (!canon) return n.name; return P.name((side && !['Hips', 'Spine', 'Spine2', 'Neck', 'Head'].includes(canon) ? (side === 'L' ? 'Left' : 'Right') : '') + canon); }; }
  const preExport = () => { for (const f of S.preExport) f(); };
  function makeBVH() { preExport(); const scale = +$('eBvhUnit').value; return { text: BVH.write(S.target, S.anim, { scale, nameOf: nameOfFn() }), scale }; }
  function makeGLB() { preExport(); return GLTF.write(S.target, { anims: exportAnims($('eGlbAll').checked), keepOriginal: $('eGlbKeep').checked }); }
  function makeFBX() { preExport(); return FBX.write(S.target, exportAnims($('eFbxAll').checked), { withMesh: $('eFbxMesh').checked, name: $('eName').value }); }
  const base = () => ($('eName').value || 'mocap').replace(/[^\w\-.]+/g, '_');
  $('bBvh').onclick = () => { const b = makeBVH(); dl(b.text, base() + '.bvh', 'text/plain'); log(`Xuất ${base()}.bvh — ${(b.text.length / 1024).toFixed(0)} KB`); };
  $('bGlb').onclick = () => { const g = makeGLB(); dl(g, base() + '.glb', 'model/gltf-binary'); log(`Xuất ${base()}.glb — ${(g.length / 1024).toFixed(0)} KB`); };
  $('bFbx').onclick = () => { const f = makeFBX(); dl(f, base() + '.fbx', 'application/octet-stream'); log(`Xuất ${base()}.fbx — ${(f.length / 1024).toFixed(0)} KB`); };
  $('bAll').onclick = async () => { status('Xuất + đọc lại + kiểm thử…');
    try { const files = { bvh: makeBVH(), glb: makeGLB(), fbx: makeFBX() }; S.exported = files;
      const { rows, loaded } = await TESTS.checkExport(S.target, S.anim, files);
      for (const p of S.previews) VIEW.remove(p.item); S.previews = [];
      const H = SK.height(S.target).h, gap = Math.max(0.8, H * 0.7);
      const add = async (key, sc, tint, k) => { if (!sc) return; const an = sc.anims.find(a => a.name === S.anim.name) || sc.anims[sc.anims.length - 1];
        if (key === 'bvh') { const h = SK.height(sc); if (!sc.meshes.length) sc.meshes.push(stickMesh(sc)); }
        const item = await VIEW.add(sc, { offset: [gap * k, 0, 0], tint, label: key.toUpperCase() }); S.previews.push({ key, item, anim: an }); };
      await add('glb', loaded.glb, [0.45, 0.85, 0.55, 1], 1); await add('fbx', loaded.fbx, [1.0, 0.65, 0.35, 1], 2); await add('bvh', loaded.bvh, [0.7, 0.55, 1.0, 1], -1);
      previewVis(); VIEW.frameAll();
      $('expResult').innerHTML = `<div class="score">${['bvh', 'glb', 'fbx'].map(k => `<div>${k.toUpperCase()}<b>${k === 'bvh' ? (files.bvh.text.length / 1024).toFixed(0) : (files[k].length / 1024).toFixed(0)} KB</b><button class="btn sec" data-k="${k}">Tải</button></div>`).join('')}</div>`;
      $('expResult').querySelectorAll('button').forEach(b => b.onclick = () => { const k = b.dataset.k; if (k === 'bvh') dl(files.bvh.text, base() + '.bvh', 'text/plain'); else dl(files[k], base() + '.' + k, 'application/octet-stream'); });
      S.testRows = rows.concat(S.testRows.filter(r => r.group !== 'G')); renderTests(); log(`Kiểm thử file xuất: ${rows.filter(r => r.status === 'FAIL').length} FAIL, ${rows.filter(r => r.status === 'WARN').length} WARN / ${rows.length} mục`);
      status('Đã xuất + kiểm thử — xem tab Kiểm thử'); }
    catch (err) { log('Xuất lỗi:', err.message, err.stack); status('Lỗi xuất'); } };
  for (const id of ['pvGlb', 'pvFbx', 'pvBvh']) $(id).onchange = previewVis;
  function previewVis() { for (const p of S.previews) p.item.visible = $({ glb: 'pvGlb', fbx: 'pvFbx', bvh: 'pvBvh' }[p.key]).checked; }
  /* BVH không có mesh → dựng ống xương để xem */
  function stickMesh(sc) { const P = [], N = [], J = [], W = [], I = []; const W0 = SK.worldRest(sc), jset = new Set(sc.joints); const h = SK.height(sc).h;
    sc.joints.forEach((j, k) => { const p = sc.nodes[j].parent; if (p == null || !jset.has(p)) return; const a = M.m4pos(W0[p]), b = M.m4pos(W0[j]); const kp = sc.joints.indexOf(p);
      const d = M.norm(M.sub(b, a)); if (M.len(M.sub(b, a)) < 1e-5) return; const u = Math.abs(d[1]) < 0.9 ? M.norm(M.cross(d, [0, 1, 0])) : M.norm(M.cross(d, [1, 0, 0])), v = M.cross(d, u); const r = 0.018 * h, base = P.length / 3;
      for (const [c, rr] of [[a, r], [b, r * 0.6]]) for (let s = 0; s < 6; s++) { const an = s / 6 * 2 * Math.PI, dir = M.add(M.scl(u, Math.cos(an)), M.scl(v, Math.sin(an))); P.push(...M.add(c, M.scl(dir, rr))); N.push(...dir); J.push(kp, 0, 0, 0); W.push(1, 0, 0, 0); }
      for (let s = 0; s < 6; s++) { const a0 = base + s, a1 = base + (s + 1) % 6; I.push(a0, a0 + 6, a1, a1, a0 + 6, a1 + 6); } });
    return { name: 'bones', pos: new Float32Array(P), nrm: new Float32Array(N), uv: null, jnt: new Uint16Array(J), wgt: new Float32Array(W), idx: new Uint32Array(I), color: [0.7, 0.55, 1, 1], image: null }; }

  // ---- kiểm thử
  // Mục 5 (v10-backlog-fix): nút #bTests có bước hiện tại + ETA + nút Hủy thật.
  // Mẫu theo import (#imProg/#imStep/#imEta/#imCancel + AbortController,
  // 37_ui_import.js:26,44-46,71,105) và video (#bRun/#bStop, 12_ui.js:65-76).
  // runAll(progress, signal) — progress(p, label) đơn điệu, signal dừng giữa
  // các nhóm; hủy vẫn khôi phục target như chạy xong (11_tests.js, finally).
  let testCtrl = null;
  const fmtDur = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  $('bTests').onclick = async () => { if (testCtrl) return; const ctrl = new AbortController(); testCtrl = ctrl;
    $('bTests').disabled = true; $('bTestCancel').disabled = false; $('bTestCancel').style.display = '';
    const t0 = performance.now();
    const setTestProg = (p, label) => { $('tprog').style.width = (p * 100) + '%';
      if (label) $('tStep').textContent = label + ' · ' + Math.round(p * 100) + '%';
      const el = (performance.now() - t0) / 1000;
      $('tEta').textContent = 'đã chạy ' + fmtDur(el) + (p > 0.02 && p < 0.99 ? ' · còn ~' + fmtDur(el * (1 - p) / p) : p >= 0.99 ? ' · đang hoàn tất…' : ''); };
    setTestProg(0, 'Đang chạy kiểm thử'); status('Đang chạy kiểm thử…');
    $('bTestCancel').onclick = () => ctrl.abort();
    // V10 (G): chạy lại KHÔNG giữ hàng G cũ. Bộ lọc cũ giữ mọi hàng G có tên
    // không bắt đầu bằng 'Clip mẫu', nhưng hàng G của suite bắt đầu bằng
    // 'Clip "walk"...' nên 49 hàng lượt trước bị giữ lại (1140 → 1189 hàng).
    // Hàng G của lần xuất trước (bAll) cũng là số đo của rig/file cũ nên bỏ
    // cùng — muốn có lại thì bấm Xuất lại (bAll) sau khi chạy test.
    try { const rows = await TESTS.runAll(setTestProg, ctrl.signal); S.testRows = rows; renderTests();
      const f = rows.filter(r => r.status === 'FAIL').length; log(`Kiểm thử: ${rows.length} mục, ${f} FAIL`); status(`Kiểm thử xong: ${f} FAIL`); $('bTestJson').disabled = false;
      setTestProg(1, `Xong: ${rows.length} mục, ${f} FAIL`); $('tEta').textContent = 'tổng ' + fmtDur((performance.now() - t0) / 1000); }
    catch (e) { if (e && e.cancelled) { if (e.rows && e.rows.length) { S.testRows = e.rows; renderTests(); }
        log(`Kiểm thử đã hủy sau ${fmtDur((performance.now() - t0) / 1000)} — giữ ${e.rows ? e.rows.length : 0} hàng đã chạy`); status('Đã hủy kiểm thử — giữ kết quả đã chạy');
        $('tStep').textContent = 'Đã hủy — giữ kết quả đã chạy'; $('tEta').textContent = 'đã chạy ' + fmtDur((performance.now() - t0) / 1000); }
      else log('Kiểm thử lỗi:', e.message, e.stack); }
    finally { $('bTests').disabled = false; $('bTestCancel').disabled = true; $('bTestCancel').style.display = 'none'; testCtrl = null; } };
  $('tFilter').onchange = renderTests;
  $('bTestJson').onclick = () => dl(JSON.stringify({ date: new Date().toISOString(), ua: navigator.userAgent, rows: S.testRows }, null, 1), 'bvh_html_test_report.json', 'application/json');
  // V10 (E): nhãn tên nhân vật đang kiểm ở pane mục 5 — cập nhật sau mỗi lần
  // đổi target (hook onTarget) và sau mỗi lần render bảng test.
  function updateTestTargetLabel() { const el = $('tTarget'); if (!el) return;
    const t = S.target;
    el.textContent = t ? `Đang kiểm: ${t.name || '?'} · ${t.joints ? t.joints.length : 0} xương · ${(S.clips || []).length} clip` : 'Đang kiểm: chưa có rig đích'; }
  S.onTarget.push(() => updateTestTargetLabel());
  function renderTests() { updateTestTargetLabel(); const f = $('tFilter').value; const rows = S.testRows.filter(r => !f || (f === '!' ? ['WARN', 'FAIL'].includes(r.status) : r.group === f));
    const c = s => S.testRows.filter(r => r.status === s).length; const scored = S.testRows.filter(r => r.status !== 'INFO');
    const score = scored.length ? Math.round(100 * scored.reduce((s, r) => s + (r.status === 'PASS' ? 1 : r.status === 'WARN' ? 0.5 : 0), 0) / scored.length) : 0;
    $('tScore').innerHTML = `<div>Điểm<b>${score}</b></div><div>PASS<b style="color:var(--pass)">${c('PASS')}</b></div><div>WARN<b style="color:var(--warn)">${c('WARN')}</b></div><div>FAIL<b style="color:var(--fail)">${c('FAIL')}</b></div><div>Tổng<b>${S.testRows.length}</b></div>`;
    $('tTable').innerHTML = '<tr><th></th><th>Kiểm tra</th><th>Giá trị</th></tr>' + rows.map(r => `<tr><td><span class="st ${r.status}">${r.status}</span></td><td><span class="mono">${r.group}</span> ${esc(r.name)}${r.detail ? `<br><span class="mono">${esc(r.detail)}</span>` : ''}</td><td class="mono">${esc(r.value)}</td></tr>`).join(''); $('bTestJson').disabled = !S.testRows.length; }

  // ---- 2D overlay trên video
  function draw2D(tk, k) { const cv = $('ov2d'), v = $('vid'); const r = cv.getBoundingClientRect(); const dpr = devicePixelRatio || 1; cv.width = r.width * dpr; cv.height = r.height * dpr;
    const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); if (!tk || k < 0 || k >= tk.n || !tk.ok[k]) return;
    const vw = v.videoWidth || 16, vh = v.videoHeight || 9, s = Math.min(cv.width / vw, cv.height / vh), ox = (cv.width - vw * s) / 2, oy = (cv.height - vh * s) / 2;
    const P = i => [ox + tk.img[(k * 33 + i) * 2] * vw * s, oy + tk.img[(k * 33 + i) * 2 + 1] * vh * s];
    x.lineWidth = 2 * dpr; x.strokeStyle = 'rgba(126,224,181,.9)';
    for (const [a, b] of MOCAP.CONNECT) { const p = P(a), q = P(b); x.beginPath(); x.moveTo(...p); x.lineTo(...q); x.stroke(); }
    for (let i = 0; i < 33; i++) { const p = P(i), vis = tk.vis[k * 33 + i]; x.fillStyle = vis > 0.5 ? (i % 2 ? '#ff9a5a' : '#5ac8ff') : '#666'; x.beginPath(); x.arc(p[0], p[1], 3.5 * dpr, 0, 7); x.fill(); } }

  // ---- phát lại
  let lastT = performance.now();
  $('bPlay').onclick = () => { S.playing = !S.playing; $('bPlay').textContent = S.playing ? '❚❚' : '▶'; };
  $('bPrev').onclick = () => { S.playing = false; $('bPlay').textContent = '▶'; S.frame = Math.max(0, Math.round(S.frame) - 1); };
  $('bNext').onclick = () => { S.playing = false; $('bPlay').textContent = '▶'; S.frame = Math.min((S.anim ? S.anim.n : 1) - 1, Math.round(S.frame) + 1); };
  $('scrub').oninput = () => { S.frame = +$('scrub').value; S.playing = false; $('bPlay').textContent = '▶'; };
  document.addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return; if (e.code === 'Space') { e.preventDefault(); $('bPlay').click(); } if (e.code === 'ArrowLeft') $('bPrev').click(); if (e.code === 'ArrowRight') $('bNext').click(); });
  function tick() {
    const now = performance.now(), dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (S.anim) { if (S.playing) { S.frame += dt * S.anim.fps * +$('speed').value; if (S.frame > S.anim.n - 1) S.frame = 0; }
      const f = Math.min(S.frame, S.anim.n - 1); $('scrub').value = f; $('tcode').textContent = `${Math.round(f)} / ${S.anim.n - 1} · ${(f / S.anim.fps).toFixed(2)} s`;
      if (S.targetItem) VIEW.pose(S.targetItem, S.anim, f);
      for (const p of S.previews) if (p.anim) VIEW.pose(p.item, p.anim, Math.min(f / S.anim.fps * p.anim.fps, p.anim.n - 1));
      // điểm mocap 3D: neo từng điểm vào khớp đã giải của rig đích — KHÔNG dùng một
      // tỉ lệ chung H/1.7 quanh hông (giả định tỉ lệ cơ thể take = rig đích; hòa
      // thượng chân ngắn/đầu to nên điểm bàn chân chìm 100–290 mm dưới đất, vòng
      // đầu lệch ~400 mm sau mặt thật). Điểm trùng khớp thì đặt đúng khớp đã giải;
      // đầu/ngón/gót–mũi lấy offset của take so với khớp neo, tỉ lệ theo đoạn
      // xương nghỉ của đích / đoạn tương ứng của take (kẹp để nhân vật thường ~1,0
      // không đổi); gót/mũi luôn đặt trên mặt đất (y = ground + độ nhấc của take).
      VIEW.overlay.points = []; VIEW.overlay.lines = [];
      if (S.take && S.sol && S.activeClip < 0 && VIEW.opts.landmarks) { const k = Math.round(f), tk = S.take, pr = S.sol.prep; const W = S.targetItem.W; const R = pr.roles; const Ry = M.axisAngle([0, 1, 0], -(S.sol.yaw0 || 0));
        const G = i => MOCAP.get(tk, k, i);
        const JP = r => (R[r] != null && W[R[r]] ? M.m4pos(W[R[r]]) : null);
        const d = (a, b) => M.len(M.sub(a, b));
        const ground = VIEW.overlay.ground ?? 0;
        const P = new Array(33).fill(null);
        const put = (i, p) => { if (p) P[i] = p; };
        // (1) điểm trùng khớp giải phẫu → đặt đúng vị trí khớp đã giải
        for (const [i, r] of [[11, 'shoulder_L'], [12, 'shoulder_R'], [13, 'lowerarm_L'], [14, 'lowerarm_R'], [15, 'hand_L'], [16, 'hand_R'], [23, 'upperleg_L'], [24, 'upperleg_R'], [25, 'lowerleg_L'], [26, 'lowerleg_R'], [27, 'foot_L'], [28, 'foot_R']]) put(i, JP(r));
        // (2) đầu: neo ở điểm giữa hai tai của take → khớp đầu đã giải, nâng 0,08 m × tỉ lệ đầu
        const headJ = JP('head');
        if (headJ) { const hk = S.target.nodes[R.head].children.find(c => S.target.joints.includes(c));
          const headLen = hk != null && pr.p0[hk] && pr.p0[R.head] ? d(pr.p0[hk], pr.p0[R.head]) : 0.15;
          const sHead = M.clamp(headLen / 0.15, 0.8, 3); // 1,0 người thường · ~3,0 hòa thượng (xương đầu 0,72 m)
          const earM = M.mid(G(7), G(8)), earT = M.add(headJ, [0, 0.08 * sHead, 0]);
          for (let i = 0; i <= 10; i++) put(i, M.add(earT, M.scl(M.m3v(Ry, M.sub(G(i), earM)), sHead))); }
        // (3) ngón tay: neo ở cổ tay đã giải, tỉ lệ theo bàn tay
        for (const [s, w] of [['L', 15], ['R', 16]]) { const hj = JP('hand_' + s);
          if (hj) { const fc = S.target.nodes[R['hand_' + s]].children.find(c => S.target.joints.includes(c));
            const handLen = fc != null && pr.p0[fc] && pr.p0[R['hand_' + s]] ? d(pr.p0[fc], pr.p0[R['hand_' + s]]) : 0.1;
            const sHand = M.clamp(handLen / 0.1, 0.8, 2.5);
            for (const i of s === 'L' ? [17, 19, 21] : [18, 20, 22]) put(i, M.add(hj, M.scl(M.m3v(Ry, M.sub(G(i), G(w))), sHand))); } }
        // (4) gót/mũi chân: neo ở cổ chân đã giải, ngang theo bàn chân, y trên mặt đất
        const takeGround = Math.min(G(29)[1], G(30)[1], G(31)[1], G(32)[1]);
        const footLenT = (d(G(31), G(29)) + d(G(32), G(30))) / 2;
        const footLenD = pr.sole && pr.sole.L ? M.len(M.sub(pr.sole.L.tip, pr.sole.L.heel)) : footLenT;
        const sFoot = footLenT > 1e-6 ? footLenD / footLenT : 1;
        for (const [i, a, s] of [[29, 27, 'L'], [30, 28, 'R'], [31, 27, 'L'], [32, 28, 'R']]) { const fj = JP('foot_' + s);
          if (fj) { const off = M.m3v(Ry, M.sub(G(i), G(a))); const lift = Math.max(0, G(i)[1] - takeGround);
            put(i, [fj[0] + off[0] * sFoot, ground + lift * sFoot, fj[2] + off[2] * sFoot]); } }
        // (5) dự phòng: điểm nào chưa neo được (thiếu vai trò) thì dùng công thức cũ
        const hp = JP('hips'); if (hp) { const hipsLM = M.mid(G(23), G(24)), sc = pr.H / 1.7;
          for (let i = 0; i < 33; i++) if (!P[i]) P[i] = M.add(hp, M.scl(M.m3v(Ry, M.sub(G(i), hipsLM)), sc)); }
        for (let i = 0; i < 33; i++) if (P[i]) VIEW.overlay.points.push([...P[i], 1, 1, 0.3, 1]);
        for (const [a, b] of MOCAP.CONNECT) if (P[a] && P[b]) VIEW.overlay.lines.push([[...P[a], 1, 0.95, 0.3, 0.7], [...P[b], 1, 0.95, 0.3, 0.7]]);
        for (const s of ['L', 'R']) if (S.sol.contact[s][k]) { const fp = M.m4pos(W[pr.roles['foot_' + s]]); VIEW.overlay.points.push([fp[0], VIEW.overlay.ground ?? 0, fp[2], 0.3, 1, 0.4, 1]); } }
      if ($('vFollow').checked && S.targetItem && S.targetItem.W && S.sol) { const hp = M.m4pos(S.targetItem.W[S.sol.prep.roles.hips]); VIEW.cam.tgt = [VIEW.cam.tgt[0] * 0.9 + hp[0] * 0.1, VIEW.cam.tgt[1], VIEW.cam.tgt[2] * 0.9 + hp[2] * 0.1]; }
      // video đồng bộ
      const v = $('vid'); if (S.take && S.srcKind === 'video' && $('vVid').checked && v.readyState >= 2 && !S.abort?.signal?.aborted && $('bStop').disabled) {
        const t = (S.raw.videoT0 || 0) + (+$('oT0').value || 0) + f / S.anim.fps; if (Math.abs(v.currentTime - t) > 0.05) v.currentTime = t;
        const kr = Math.round(((+$('oT0').value || 0) + f / S.anim.fps) * S.raw.fps); draw2D(S.raw, Math.min(kr, S.raw.n - 1)); }
    } else if (S.targetItem) VIEW.pose(S.targetItem, null, 0);
    if (!S.anim) { VIEW.overlay.points = []; VIEW.overlay.lines = []; }
    VIEW.overlay.handles = []; VIEW.overlay.big = []; VIEW.overlay.depthLines = [];
    for (const h of S.hooks) try { h(S.anim ? Math.min(S.frame, S.anim.n - 1) : 0); } catch (e) { if (!h.err) { h.err = 1; log('Lỗi hook:', e.message, (e.stack || '').split('\n').slice(1, 3).join(' ')); console.error(e); } }
    VIEW.draw(); requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  // khởi động: rig Mixamo dựng sẵn + mẫu đi bộ để có gì xem ngay
  /* nhân vật chuẩn: hòa thượng chibi (bản hoathuong2 của nhân vật trên Drive) nhúng sẵn */
  function monkScene() { if (!window.MONK_GLB_B64) return null; const bin = atob(window.MONK_GLB_B64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const sc = GLTF.parse(u.buffer); sc.name = 'hoathuong_chuan'; fixMonkRestFeet(sc); return sc; }
  /* P-U1 (Đội U, v8): tư thế nghỉ của file hoathuong2.glb sai — bàn chân chĩa ngoài ±20,8°.
     Xoay khớp Foot 2 bên về yaw ±8° ở tư thế nghỉ (cùng đích như LEGCLIPFIX.fix) RỒI tính
     lại sc.ibm từ worldRest mới — KHÔNG được chỉ đổi nodes[].r (skin sẽ vỡ).
     Xoay trong không gian thế giới quanh Y tại cổ chân: qwNew = qY(dYaw) * qwOld,
     rồi đổi về local: qLocalNew = conj(qwParent) * qwNew. An toàn: thiếu vai trò
     chân thì bỏ qua, lỗi thì giữ file gốc, không làm sập loadMonk. Skin ở nghỉ
     không đổi vì W*ibm = I sau khi tính lại ibm. */
  function fixMonkRestFeet(sc) {
    try {
      const R = SK.roles(sc); if (R.foot_L == null || R.foot_R == null || R.toe_L == null || R.toe_R == null) return;
      const W = SK.worldRest(sc);
      let changed = false;
      for (const [s, ft, toe] of [['L', R.foot_L, R.toe_L], ['R', R.foot_R, R.toe_R]]) {
        const ank = M.m4pos(W[ft]), tp = M.m4pos(W[toe]);
        const fd = [tp[0] - ank[0], tp[1] - ank[1], tp[2] - ank[2]];
        const yaw = Math.atan2(fd[0], fd[2]) * 180 / Math.PI;
        const target = (s === 'L' ? 1 : -1) * 8;
        const dYaw = target - yaw;
        if (Math.abs(dYaw) < 0.05) continue;
        const qwOld = M.m32q(M.m4rot3(W[ft]));
        const half = dYaw * M.D2R / 2, qY = [0, Math.sin(half), 0, Math.cos(half)];
        const qwNew = M.qmul(qY, qwOld);
        const par = sc.nodes[ft].parent;
        const qwPar = par != null ? M.m32q(M.m4rot3(W[par])) : [0, 0, 0, 1];
        sc.nodes[ft].r = M.qmul(M.qconj(qwPar), qwNew);
        changed = true;
      }
      if (changed) { const W2 = SK.worldRest(sc); sc.ibm = sc.joints.map(j => M.m4inv(W2[j])); }
    } catch (e) { /* P-U1 bỏ qua khi lỗi — giữ file gốc */ }
  }
  async function loadMonk(playClip = 'Walk') { const sc = monkScene(); if (!sc) return false; await setTarget(sc); S.clips = (sc.anims || []).map(a => ({ ...a, name: a.name })); renderClips();
    const a = S.clips.find(c => c.name === playClip) || S.clips[0]; if (a) { S.anim = a; S.sol = null; S.activeClip = S.clips.indexOf(a); S.frame = 0; $('scrub').max = a.n - 1; enable(); for (const f of S.onAnim) f(a); } return true; }
  function playClip(name) { const a = S.clips.find(c => c.name === name) || S.clips[0]; if (!a) return; S.anim = a; S.sol = null; S.activeClip = S.clips.indexOf(a); S.frame = 0; $('scrub').max = a.n - 1; enable(); renderClips(); for (const f of S.onAnim) f(a); }
  (async () => { if (window.MONK_GLB_B64) { await loadMonk(); const tk = MOCAP.synth('walk', { seed: 11 }); await setTake(tk, 'demo'); playClip('Walk'); S.playing = true; $('bPlay').textContent = '❚❚';
      log('Sẵn sàng. Nhân vật chuẩn: hòa thượng chibi (' + S.target.joints.length + ' xương, ' + S.clips.length + ' clip: ' + S.clips.map(c => c.name).join(', ') + '). Mọi kiểm thử chụp frame dùng nhân vật này.'); return; }
    await setTarget(SK.buildSkeleton('mixamo', 1.78, true)); const tk = MOCAP.synth('walk', { seed: 11 }); await setTake(tk, 'demo'); S.playing = true; $('bPlay').textContent = '❚❚';
    log('Sẵn sàng. Đang phát chuyển động mẫu "đi bộ" trên rig Mixamo dựng sẵn.'); })();
  function setAnim(a, keepFrame = false) { S.anim = a; S.sol = null; S.activeClip = -1; if (!keepFrame) S.frame = 0; $('scrub').max = a ? a.n - 1 : 0; enable(); try { if (a) renderQuality(); } catch (e) { } for (const f of S.onAnim) f(a); }
  const pause = () => { S.playing = false; $('bPlay').textContent = '▶'; };
  window.BVHAPP = { monkScene, loadMonk, playClip, renderClips: () => renderClips(), renderTests: () => renderTests(), S, solveNow, setTarget, setTake, setAnim, pause, log, status, dl, esc, enable, renderQuality, makeBVH, makeGLB, makeFBX, M, SK, GLTF, BVH, FBX, MOCAP, SOLVE, VIEW, TESTS, RIG, POSE };
})();
