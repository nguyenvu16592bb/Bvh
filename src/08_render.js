"use strict";
/* ===================================================================================
   08_render.js — viewport WebGL2 tự viết (không cần three.js): skin trên GPU (ma trận xương qua
   texture RGBA32F), ánh sáng bán cầu + texture màu, lưới sàn, khung xương (đường / bát diện), trục xương,
   bản đồ nhiệt weight, khung dây (wireframe), điểm khớp mocap, tay nắm IK / cực / vòng xoay FK,
   camera quỹ đạo (chuột / chạm: kéo xoay, 2 ngón/chuột phải kéo trượt, lăn/véo thu phóng), góc nhìn chuẩn,
   chiếu / bắn tia (chọn xương, kéo tay nắm), móc công cụ (tool hook) cho chế độ FK / IK / chỉnh khớp / cọ weight.
   =================================================================================== */
const VIEW = (() => {
  let gl, cv, progSkin, progLine, lineBuf, lineVao;
  const items = []; // {sc, gpu:[{vao,count,tex,color,bufs,ebuf,ecount}], jtex, nJ, offset, visible, label, wsel}
  const cam = { yaw: 0.6, pitch: 0.25, dist: 3.5, tgt: [0, 0.9, 0], fov: 40, ortho: false };
  const overlay = { lines: [], points: [], handles: [], big: [], depthLines: [] };
  const opts = { skeleton: true, mesh: true, grid: true, landmarks: true, xray: false, wire: false, boneStyle: 'octa', axes: false, partColor: false, heat: false, jointDots: true, selJoint: null, selItem: null };
  let tool = null; // {down(x,y,e)→bool, move(x,y,e), up(x,y,e), hover?(x,y)}
  const VS = `#version 300 es
  precision highp float; precision highp sampler2D;
  layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUv; layout(location=3) in uvec4 aJ; layout(location=4) in vec4 aW;
  uniform sampler2D uJ; uniform mat4 uVP; uniform vec3 uOff; uniform int uSel; out vec3 vN; out vec2 vUv; out vec3 vP; out float vWs; out vec4 vPC;
  vec4 pc(uint j){ return texelFetch(uJ,ivec2(4,int(j)),0); }
  mat4 jm(uint j){ int y=int(j); return mat4(texelFetch(uJ,ivec2(0,y),0),texelFetch(uJ,ivec2(1,y),0),texelFetch(uJ,ivec2(2,y),0),texelFetch(uJ,ivec2(3,y),0)); }
  void main(){ mat4 S = aW.x*jm(aJ.x)+aW.y*jm(aJ.y)+aW.z*jm(aJ.z)+aW.w*jm(aJ.w);
    vWs = (int(aJ.x)==uSel?aW.x:0.0)+(int(aJ.y)==uSel?aW.y:0.0)+(int(aJ.z)==uSel?aW.z:0.0)+(int(aJ.w)==uSel?aW.w:0.0);
    vPC = aW.x*pc(aJ.x)+aW.y*pc(aJ.y)+aW.z*pc(aJ.z)+aW.w*pc(aJ.w);
    vec4 p = S*vec4(aPos,1.0); p.xyz += uOff; vP=p.xyz; vN = normalize(mat3(S)*aNrm); vUv=aUv; gl_Position = uVP*p; }`;
  const FS = `#version 300 es
  precision highp float; in vec3 vN; in vec2 vUv; in vec3 vP; in float vWs; in vec4 vPC; uniform int uPart; uniform vec4 uCol; uniform sampler2D uTex; uniform int uHasTex; uniform float uAlpha; uniform int uMode; out vec4 o;
  vec3 heat(float w){ w=clamp(w,0.0,1.0); if(w<0.002) return vec3(0.05,0.07,0.22);
    return w<0.25? mix(vec3(0.1,0.15,0.8),vec3(0.0,0.75,0.95),w*4.0) : w<0.5? mix(vec3(0.0,0.75,0.95),vec3(0.2,0.9,0.3),(w-0.25)*4.0) : w<0.75? mix(vec3(0.2,0.9,0.3),vec3(1.0,0.9,0.1),(w-0.5)*4.0) : mix(vec3(1.0,0.9,0.1),vec3(1.0,0.15,0.1),(w-0.75)*4.0); }
  void main(){ if((uPart&2)!=0 && vPC.a<0.5) discard; if(uMode==2){ o=uCol; return; }
    vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n; vec3 L=normalize(vec3(0.4,0.9,0.6));
    float d=max(dot(n,L),0.0); float hemi=0.5+0.5*n.y; vec3 base=uCol.rgb; if(uHasTex==1) base*=texture(uTex,vUv).rgb; if(uMode==1) base=heat(vWs); if((uPart&1)!=0 && uMode==0) base=mix(base,vPC.rgb,0.78);
    vec3 c=base*(uMode==1?(0.55*hemi+0.55*d):(0.32*hemi+0.78*d))+vec3(0.06)*pow(max(dot(reflect(-L,n),normalize(vec3(0,0.3,1))),0.0),16.0);
    o=vec4(pow(c,vec3(1.0/1.1)),uAlpha); }`;
  const LVS = `#version 300 es
  layout(location=0) in vec3 aPos; layout(location=1) in vec4 aCol; uniform mat4 uVP; uniform float uPt; out vec4 vC;
  void main(){ vC=aCol; gl_Position=uVP*vec4(aPos,1.0); gl_PointSize=uPt; }`;
  const LFS = `#version 300 es
  precision mediump float; in vec4 vC; uniform int uRound; out vec4 o; void main(){ if(uRound==1){ vec2 c=gl_PointCoord-0.5; float r=length(c); if(r>0.5) discard; o=vec4(mix(vC.rgb,vec3(0.05),smoothstep(0.32,0.5,r)),vC.a); return; } o=vC; }`;
  function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader: ' + gl.getShaderInfoLog(s)); return s; }
  function prog(v, f) { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link: ' + gl.getProgramInfoLog(p)); return p; }
  const U = {}; const uni = (p, n) => { const k = (p === progSkin ? 's' : 'l') + n; if (!(k in U)) U[k] = gl.getUniformLocation(p, n); return U[k]; };
  function init(canvas) {
    cv = canvas; gl = cv.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('Trình duyệt không hỗ trợ WebGL2');
    progSkin = prog(VS, FS); progLine = prog(LVS, LFS);
    lineBuf = gl.createBuffer(); lineVao = gl.createVertexArray(); gl.bindVertexArray(lineVao); gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12); gl.bindVertexArray(null);
    controls(); return gl;
  }
  /* cạnh duy nhất của lưới (wireframe) */
  function edgesOf(idx) { const set = new Set(), out = []; for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = idx[t + e], b = idx[t + (e + 1) % 3]; const k = a < b ? a * 4294967296 + b : b * 4294967296 + a; if (!set.has(k)) { set.add(k); out.push(a, b); } } return Uint32Array.from(out); }
  function upload(g, m) { const nv = m.pos.length / 3; const b = g.bufs; const put = (buf, data) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); };
    put(b.p, m.pos); put(b.n, m.nrm); put(b.uv, m.uv || new Float32Array(nv * 2)); put(b.j, Uint16Array.from(m.jnt && m.jnt.length ? m.jnt : new Uint16Array(nv * 4)));
    let W = m.wgt; if (!W || !W.length || !W.some(x => x > 0)) { W = new Float32Array(nv * 4); for (let v = 0; v < nv; v++) W[v * 4] = 1; } put(b.w, W);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint32Array.from(m.idx), gl.STATIC_DRAW); g.count = m.idx.length; g.edges = null; }
  async function add(sc, o = {}) {
    const it = { sc, gpu: [], nJ: Math.max(1, sc.joints.length), offset: o.offset || [0, 0, 0], visible: true, label: o.label || sc.name, alpha: o.alpha ?? 1, tint: o.tint || null, wsel: -1 };
    it.jtex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, it.jtex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 5, it.nJ, 0, gl.RGBA, gl.FLOAT, null);
    for (const m of sc.meshes) {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const bufs = {};
      const mk = (key, loc, n, type = gl.FLOAT, int = false) => { const b = gl.createBuffer(); bufs[key] = b; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(loc); if (int) gl.vertexAttribIPointer(loc, n, type, 0, 0); else gl.vertexAttribPointer(loc, n, type, false, 0, 0); };
      mk('p', 0, 3); mk('n', 1, 3); mk('uv', 2, 2); mk('j', 3, 4, gl.UNSIGNED_SHORT, true); mk('w', 4, 4); const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      const g = { vao, bufs, ib, count: 0, tex: null, color: m.color || [0.8, 0.8, 0.8, 1], mesh: m }; upload(g, m); gl.bindVertexArray(null);
      if (m.image && m.image.bytes && m.uv) { try { const bmp = await createImageBitmap(new Blob([m.image.bytes], { type: m.image.mime }), { imageOrientation: 'none' });
          g.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, g.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp); gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); } catch (e) { console.warn('ảnh texture lỗi', e); } }
      it.gpu.push(g);
    }
    items.push(it); return it;
  }
  /* nạp lại dữ liệu đỉnh (sau khi gắn da / vẽ weight / đổi mesh). onlyWeights: chỉ jnt+wgt */
  function refresh(it, onlyWeights = false) {
    // cập nhật nJ TRƯỚC khi kiểm tra gpu: attach vũ khí thêm khớp + mesh cùng
    // lúc (74: ADV.addBone + sc.meshes.push) — nếu trả false sớm mà chưa cập
    // nhật nJ thì poseW viết vào buffer quá nhỏ và ném RangeError
    // (1 pageerror thoáng qua ở lần gắn vũ khí đầu tiên, đã đo thật)
    if (it.nJ !== Math.max(1, it.sc.joints.length)) { it.nJ = Math.max(1, it.sc.joints.length); gl.bindTexture(gl.TEXTURE_2D, it.jtex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 5, it.nJ, 0, gl.RGBA, gl.FLOAT, null); }
    if (it.gpu.length !== it.sc.meshes.length) return false;
    it.sc.meshes.forEach((m, i) => { const g = it.gpu[i]; g.mesh = m; gl.bindVertexArray(null);
      if (onlyWeights) { gl.bindBuffer(gl.ARRAY_BUFFER, g.bufs.j); gl.bufferData(gl.ARRAY_BUFFER, Uint16Array.from(m.jnt), gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, g.bufs.w); gl.bufferData(gl.ARRAY_BUFFER, m.wgt, gl.STATIC_DRAW); }
      else upload(g, m); }); return true; }
  function clear() { items.length = 0; }
  function remove(it) { const i = items.indexOf(it); if (i >= 0) items.splice(i, 1); }
  /* đặt tư thế: anim + frame (số thực → nội suy giữa 2 frame) */
  function pose(it, anim, f) {
    let W; if (!anim) W = SK.worldRest(it.sc); else { const k0 = Math.floor(f), k1 = Math.min(k0 + 1, anim.n - 1), u = f - k0;
      if (u < 1e-3 || k0 === k1) W = SK.worldAt(it.sc, anim, Math.min(k0, anim.n - 1)); else W = worldLerp(it.sc, anim, k0, k1, u); }
    poseW(it, W); }
  function poseW(it, W) { it.W = W; if (it.nJ !== Math.max(1, it.sc.joints.length)) refresh(it); const data = new Float32Array(it.nJ * 16);
    it.sc.joints.forEach((j, k) => data.set(M.m4mul(W[j], it.sc.ibm[k]), k * 16));
    if (!it.sc.joints.length) data.set(M.m4I(), 0);
    gl.bindTexture(gl.TEXTURE_2D, it.jtex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, it.nJ, gl.RGBA, gl.FLOAT, data); uploadPC(it); }
  /* màu + ẩn/hiện theo bộ phận: cột thứ 5 của texture khớp (rgb màu, a = hiện) */
  function uploadPC(it) { const pc = it.sc._partCol; const d = new Float32Array(it.nJ * 4); if (pc && pc.length === it.sc.joints.length * 4) d.set(pc); else d.fill(1); it._pcv = it.sc._partVer; gl.bindTexture(gl.TEXTURE_2D, it.jtex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 4, 0, 1, it.nJ, gl.RGBA, gl.FLOAT, d); }
  function worldLerp(sc, anim, k0, k1, u) { const tr = new Map(); for (const [j, t] of anim.tracks) { const o = {};
      if (t.r) o.r = Float32Array.from(M.qslerp(Array.from(t.r.subarray(k0 * 4, k0 * 4 + 4)), Array.from(t.r.subarray(k1 * 4, k1 * 4 + 4)), u));
      if (t.t) o.t = Float32Array.from([0, 1, 2].map(c => t.t[k0 * 3 + c] * (1 - u) + t.t[k1 * 3 + c] * u)); tr.set(j, o); }
    return SK.worldAt(sc, { n: 1, tracks: tr }, 0); }
  const eyeOf = () => [cam.tgt[0] + cam.dist * Math.cos(cam.pitch) * Math.sin(cam.yaw), cam.tgt[1] + cam.dist * Math.sin(cam.pitch), cam.tgt[2] + cam.dist * Math.cos(cam.pitch) * Math.cos(cam.yaw)];
  function camMat() { const w = cv.clientWidth || 1, h = cv.clientHeight || 1; const asp = w / h;
    let P; if (cam.ortho) { const s = cam.dist * Math.tan(cam.fov * M.D2R / 2); P = new Float64Array(16); P[0] = 1 / (s * asp); P[5] = 1 / s; P[10] = -2 / 200; P[14] = -1; P[15] = 1; }
    else P = M.m4persp(cam.fov * M.D2R, asp, 0.02, 200);
    return M.m4mul(P, M.m4look(eyeOf(), cam.tgt, Math.abs(Math.cos(cam.pitch)) < 1e-3 ? [0, 0, -1] : [0, 1, 0])); }
  /* chiếu điểm world → pixel CSS của canvas; z = độ sâu NDC */
  /* bộ chiếu dùng chung 1 ma trận (nhanh khi chiếu hàng chục nghìn đỉnh) */
  function projector() { const VP = camMat(), cw = cv.clientWidth, ch = cv.clientHeight; return p => { const x = VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12], y = VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13], w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15]; return [(x / w * 0.5 + 0.5) * cw, (1 - (y / w * 0.5 + 0.5)) * ch, w]; }; }
  function project(p) { const VP = camMat(); const x = VP[0] * p[0] + VP[4] * p[1] + VP[8] * p[2] + VP[12], y = VP[1] * p[0] + VP[5] * p[1] + VP[9] * p[2] + VP[13], z = VP[2] * p[0] + VP[6] * p[1] + VP[10] * p[2] + VP[14], w = VP[3] * p[0] + VP[7] * p[1] + VP[11] * p[2] + VP[15];
    return { x: (x / w * 0.5 + 0.5) * cv.clientWidth, y: (1 - (y / w * 0.5 + 0.5)) * cv.clientHeight, z: z / w, vis: w > 0 }; }
  /* tia từ pixel */
  function rayAt(sx, sy) { const inv = M.m4inv(camMat()); const nx = sx / cv.clientWidth * 2 - 1, ny = 1 - sy / cv.clientHeight * 2;
    const un = (z) => { const x = inv[0] * nx + inv[4] * ny + inv[8] * z + inv[12], y = inv[1] * nx + inv[5] * ny + inv[9] * z + inv[13], zz = inv[2] * nx + inv[6] * ny + inv[10] * z + inv[14], w = inv[3] * nx + inv[7] * ny + inv[11] * z + inv[15]; return [x / w, y / w, zz / w]; };
    const a = un(-1), b = un(1); return { o: a, d: M.norm(M.sub(b, a)) }; }
  /* điểm trên mặt phẳng qua p0, vuông góc hướng nhìn */
  function onPlane(sx, sy, p0, normal) { const r = rayAt(sx, sy); const n = normal || M.norm(M.sub(eyeOf(), cam.tgt)); const den = M.dot(r.d, n); if (Math.abs(den) < 1e-9) return p0.slice();
    const t = M.dot(M.sub(p0, r.o), n) / den; return M.add(r.o, M.scl(r.d, t)); }
  const viewDir = () => M.norm(M.sub(cam.tgt, eyeOf()));
  function setView(v) { const V = { front: [0, 0.05], back: [Math.PI, 0.05], left: [Math.PI / 2, 0.05], right: [-Math.PI / 2, 0.05], top: [0, 1.5], bottom: [0, -1.5], persp: [0.6, 0.25] }[v]; if (!V) return; cam.yaw = V[0]; cam.pitch = V[1]; }
  function draw(dprMax) {
    /* Đội H (v7): dprMax cho phép ảnh chụp render ở đúng devicePixelRatio của
       điện thoại (tới 3×) thay vì bị kẹp ở 2× như khung xem trực tiếp. */
    const dpr = Math.min(window.devicePixelRatio || 1, dprMax || 2), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h); if (opts.flat) gl.clearColor(0, 0, 0, 1); else gl.clearColor(0.105, 0.115, 0.135, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const VP = Float32Array.from(camMat());
    if (opts.mesh || opts.wire) { gl.useProgram(progSkin); gl.uniformMatrix4fv(uni(progSkin, 'uVP'), false, VP);
      for (const it of items) { if (!it.visible) continue; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, it.jtex); gl.uniform1i(uni(progSkin, 'uJ'), 0);
        if (it._pcv !== it.sc._partVer) uploadPC(it); gl.uniform1i(uni(progSkin, 'uPart'), (opts.partColor && !opts.flat ? 1 : 0) | (it.sc._partHide ? 2 : 0)); gl.uniform3fv(uni(progSkin, 'uOff'), it.offset); const heat = opts.heat && it.wsel >= 0; gl.uniform1i(uni(progSkin, 'uSel'), heat ? it.wsel : -1);
        if (opts.mesh) { gl.uniform1i(uni(progSkin, 'uMode'), opts.flat ? 2 : heat ? 1 : 0); gl.uniform1f(uni(progSkin, 'uAlpha'), opts.xray ? 0.35 : it.alpha);
          if (opts.xray || it.alpha < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); } else { gl.disable(gl.BLEND); gl.depthMask(true); }
          for (const g of it.gpu) { const c = opts.flat ? [1, 1, 1, 1] : it.tint ? it.tint : g.color; gl.uniform4fv(uni(progSkin, 'uCol'), c);
            gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, g.tex); gl.uniform1i(uni(progSkin, 'uTex'), 1); gl.uniform1i(uni(progSkin, 'uHasTex'), g.tex && !heat ? 1 : 0);
            gl.bindVertexArray(g.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib); gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0); } }
        if (opts.wire) { gl.uniform1i(uni(progSkin, 'uMode'), 2); gl.uniform4fv(uni(progSkin, 'uCol'), [0.55, 0.85, 1, 0.35]); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
          for (const g of it.gpu) { if (!g.edges) { g.edges = gl.createBuffer(); const E = edgesOf(g.mesh.idx); g.ecount = E.length; gl.bindVertexArray(g.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.edges); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, E, gl.STATIC_DRAW); }
            gl.bindVertexArray(g.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.edges); gl.drawElements(gl.LINES, g.ecount, gl.UNSIGNED_INT, 0); } } }
      gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null); }
    // đường: lưới, khung xương, điểm khớp
    const L = [], P = [], Hd = [], Bg = [];
    if (opts.grid) { const g0 = overlay.ground ?? 0; for (let i = -10; i <= 10; i++) { const c = i === 0 ? [0.45, 0.47, 0.52, 1] : [0.24, 0.26, 0.3, 1];
        L.push([i * 0.25, g0, -2.5, ...c], [i * 0.25, g0, 2.5, ...c], [-2.5, g0, i * 0.25, ...c], [2.5, g0, i * 0.25, ...c]); }
      L.push([0, g0, 0, 0.9, 0.3, 0.3, 1], [0.3, g0, 0, 0.9, 0.3, 0.3, 1], [0, g0, 0, 0.3, 0.5, 0.95, 1], [0, g0, 0.3, 0.3, 0.5, 0.95, 1]); }
    const Lt = [];   // vẽ trên cùng
    if (opts.skeleton) for (const it of items) { if (!it.visible || !it.W) continue;
      /* V9 (đội B, CTRLBONES.HOOK_SPEC 4): xương deform đang bị ẩn thì bỏ qua khung xương của item này (mesh vẫn vẽ ở khối trên) */
      if (it.sc.ctrlbones && typeof CTRLBONES !== 'undefined' && !CTRLBONES.deformVisible(it.sc)) continue;
      const js = new Set(it.sc.joints); const H = it.hgt || (it.hgt = SK.height(it.sc).h || 1);
      const pc = it.sc._partCol, hid = it.sc._partHide; for (const j of it.sc.joints) { const p = it.sc.nodes[j].parent; if (p == null || !js.has(p)) continue; const kj = it.sc._jk ? it.sc._jk.get(j) : -1; if (hid && pc && kj >= 0 && pc[kj * 4 + 3] < 0.5) continue; const a = M.add(M.m4pos(it.W[p]), it.offset), b = M.add(M.m4pos(it.W[j]), it.offset);
        const s = SK.sideOf(it.sc.nodes[j].name); const sel = opts.selJoint === p && opts.selItem === it; let c = s === 'L' ? [0.3, 0.85, 1, 1] : s === 'R' ? [1, 0.55, 0.3, 1] : [0.95, 0.9, 0.4, 1]; if (opts.partColor && pc && kj >= 0) c = [pc[kj * 4], pc[kj * 4 + 1], pc[kj * 4 + 2], 1]; if (sel) c = [1, 1, 1, 1];
        if (opts.boneStyle === 'octa') { const d = M.sub(b, a), l = M.len(d); if (l < 1e-6) continue; const dn = M.scl(d, 1 / l); let u = Math.abs(dn[1]) < 0.9 ? M.norm(M.cross(dn, [0, 1, 0])) : M.norm(M.cross(dn, [1, 0, 0])); const v = M.cross(dn, u);
          const r = Math.min(0.1 * l, 0.03 * H), m = M.add(a, M.scl(dn, 0.18 * l)); const cs = [M.add(m, M.scl(u, r)), M.add(m, M.scl(v, r)), M.add(m, M.scl(u, -r)), M.add(m, M.scl(v, -r))];
          for (let i = 0; i < 4; i++) Lt.push([...a, ...c], [...cs[i], ...c], [...cs[i], ...c], [...b, ...c], [...cs[i], ...c], [...cs[(i + 1) % 4], ...c]); }
        else Lt.push([...a, ...c], [...b, ...c]); }
      if (opts.axes) { const s = 0.05 * H; for (const j of it.sc.joints) { const R = M.m4rot3(it.W[j]), o = M.add(M.m4pos(it.W[j]), it.offset);
        for (let ax = 0; ax < 3; ax++) { const col = [[1, 0.3, 0.3, 1], [0.3, 1, 0.4, 1], [0.35, 0.55, 1, 1]][ax]; Lt.push([...o, ...col], [...M.add(o, M.scl([R[ax], R[3 + ax], R[6 + ax]], s)), ...col]); } } }
      if (opts.jointDots) for (const j of it.sc.joints) { const p = M.add(M.m4pos(it.W[j]), it.offset); P.push([...p, ...(opts.selJoint === j && opts.selItem === it ? [1, 1, 1, 1] : [0.85, 0.88, 0.95, 0.9])]); } }
    for (const l of overlay.lines) Lt.push(l[0], l[1]);
    for (const l of overlay.depthLines) L.push(l[0], l[1]);
    if (opts.landmarks) for (const p of overlay.points) P.push(p);
    for (const p of overlay.handles) Hd.push(p); for (const p of overlay.big) Bg.push(p);
    gl.useProgram(progLine); gl.uniformMatrix4fv(uni(progLine, 'uVP'), false, VP); gl.bindVertexArray(lineVao); gl.uniform1i(uni(progLine, 'uRound'), 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const lines = (arr) => { if (!arr.length) return; gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr.flat()), gl.DYNAMIC_DRAW); gl.drawArrays(gl.LINES, 0, arr.length); };
    const pts = (arr, size) => { if (!arr.length) return; gl.uniform1f(uni(progLine, 'uPt'), size * dpr); gl.uniform1i(uni(progLine, 'uRound'), 1); gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr.flat()), gl.DYNAMIC_DRAW); gl.drawArrays(gl.POINTS, 0, arr.length); gl.uniform1i(uni(progLine, 'uRound'), 0); };
    lines(L); gl.disable(gl.DEPTH_TEST); lines(Lt); pts(P, 6); pts(Hd, 13); pts(Bg, 17);
    gl.disable(gl.BLEND); gl.bindVertexArray(null); gl.enable(gl.DEPTH_TEST);
  }
  function frameAll(onlyItem) { let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const it of onlyItem ? [onlyItem] : items) { if (!it.visible) continue; const W = it.W || SK.worldRest(it.sc); for (const j of it.sc.joints) { const p = M.add(M.m4pos(W[j]), it.offset); lo = lo.map((v, i) => Math.min(v, p[i])); hi = hi.map((v, i) => Math.max(v, p[i])); } }
    if (lo[0] > hi[0]) return; cam.tgt = M.mid(lo, hi); const r = Math.max(M.dist(lo, hi) * 0.5, 0.3); cam.dist = r / Math.tan(cam.fov * M.D2R / 2) * 1.25; }
  function focus(p, r) { cam.tgt = p.slice(); if (r) cam.dist = Math.max(0.2, r / Math.tan(cam.fov * M.D2R / 2) * 1.4); }
  function controls() {
    const pts = new Map(); let last = null, toolPtr = null;
    const xy = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY, e.button, e.shiftKey || e.altKey]); last = null;
      if (pts.size === 1 && tool && e.button === 0 && !e.altKey) { const [x, y] = xy(e); if (tool.down(x, y, e)) toolPtr = e.pointerId; }
      else if (pts.size === 2 && toolPtr != null) { tool.up && tool.up(...xy(e), e, true); toolPtr = null; } });
    const end = e => { if (toolPtr === e.pointerId) { tool.up && tool.up(...xy(e), e, false); toolPtr = null; } pts.delete(e.pointerId); last = null; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) { if (tool && tool.hover) tool.hover(...xy(e), e); return; } const prev = pts.get(e.pointerId); const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
      pts.set(e.pointerId, [e.clientX, e.clientY, prev[2], prev[3]]);
      if (toolPtr === e.pointerId) { tool.move(...xy(e), e); return; }
      if (pts.size === 1) { if (prev[2] === 2 || prev[3] || e.shiftKey) pan(dx, dy); else { cam.yaw -= dx * 0.008; cam.pitch = M.clamp(cam.pitch + dy * 0.006, -1.5, 1.5); } }
      else if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (last != null) { cam.dist = M.clamp(cam.dist * last / d, 0.1, 80); pan(dx / 2, dy / 2); } last = d; } });
    cv.addEventListener('wheel', e => { e.preventDefault(); if (tool && tool.wheel && tool.wheel(e)) return; cam.dist = M.clamp(cam.dist * Math.exp(e.deltaY * 0.0012), 0.1, 80); }, { passive: false });
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('dblclick', () => frameAll()); }
  function pan(dx, dy) { const s = cam.dist * 0.0016; const right = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)]; const up = M.norm(M.cross(right, viewDir())); cam.tgt = M.add(cam.tgt, M.add(M.scl(right, -dx * s), M.scl(up, -dy * s * -1))); }
  const snapshot = () => cv.toDataURL('image/png');
  /* vẽ riêng 1 nhóm item (ẩn phần còn lại, tuỳ chọn tô phẳng / bỏ lưới, khung xương, lớp phủ) rồi trả lại trạng thái */
  function drawWith(o = {}) { const vis = items.map(it => it.visible), sv = { ...opts }, ov = { lines: overlay.lines, points: overlay.points, handles: overlay.handles, big: overlay.big, depthLines: overlay.depthLines };
    try { if (o.only) items.forEach(it => { it.visible = o.only.includes(it); }); if (o.flat) { opts.flat = true; opts.xray = false; opts.heat = false; } if (o.grid === false) opts.grid = false; if (o.skeleton === false) opts.skeleton = false; if (o.wire === false) opts.wire = false;
      if (o.overlays === false) { overlay.lines = []; overlay.points = []; overlay.handles = []; overlay.big = []; overlay.depthLines = []; } draw(o.dpr);
      if (o.read) { const w = cv.width, h = cv.height, px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return { w, h, px }; }
      if (o.url) return cv.toDataURL('image/png'); return null; }
    finally { items.forEach((it, i) => { it.visible = vis[i]; }); Object.assign(opts, sv); opts.flat = sv.flat || false; Object.assign(overlay, ov); } }
  const setTool = t => { tool = t; cv.style.cursor = t ? 'crosshair' : ''; };
  return { init, add, refresh, projector, drawWith, clear, remove, pose, poseW, draw, frameAll, focus, items, cam, overlay, opts, snapshot, project, rayAt, onPlane, viewDir, setView, setTool, eyeOf, get canvas() { return cv; } };
})();
