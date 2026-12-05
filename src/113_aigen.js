"use strict";
/* ===================================================================================
   113_aigen.js — AI ANIMATION GENERATOR §11 / Part 10 + AI PROVIDER ADAPTERS §10.4
   (Đội 9)
   PIPELINE THẬT, chạy local, theo Part 10.3:
   Text Prompt → Intent (parsePrompt) → Pose Sequence (bảng tư thế) → Keyframe
   Generation (nội suy smoothstep + unwrap góc) → Physics Validation
   (RIGIFY.balance/correctBalance + FOOTLOCK.floorClamp) → Animation Cleanup
   (despike Hampel + làm mượt) → Preview (clip vào sc.anims/S.clips, phát như
   clip thường) → Export (dùng export sẵn có của trang).
   *** PROCEDURAL GENERATOR (KHÔNG PHẢI AI) *** — ghi rõ trên UI + trong mọi
   kết quả trả về (via:'procedural'). 21/23 loại có bảng tư thế; Swimming và
   Climbing CHƯA CÓ bảng tư thế → generate() trả ok:false + ghi rõ "chưa có".
   Idle = ĐỨNG THỞ (ngực phập phồng, hông nhún nhẹ), không đứng tấn.
   Clip sinh ra là in-place (không root motion tịnh tiến); hướng chạy = yaw hông.
   AI PROVIDER (Part 10.4) nằm cùng file nhưng là namespace ĐỘC LẬP
   (AIPROVIDER): 6 adapter, mỗi adapter có trạng thái rõ ràng. HIỆN KHÔNG CÓ
   key AI nào nên mọi adapter AI thật đều báo "chưa kết nối / chưa hỗ trợ";
   request() luôn trả ok:false + lý do + fallback procedural — KHÔNG giả vờ
   gọi API, KHÔNG bịa key, KHÔNG thu thập key trong module này.
   Không chạm DOM. Undo: clip mới xóa được bằng nút xóa clip sẵn có của trang;
   sửa clip cũ (physics/cleanup/foot-slide) phải qua clipEdit snapshot ở UI.
   =================================================================================== */
const AIGEN = (() => {
  const MM = 1000;
  const mm = v => +(v * MM).toFixed(1);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hasPOSE = () => typeof POSE !== 'undefined';
  const hasSK = () => typeof SK !== 'undefined';
  const hasRIGIFY = () => typeof RIGIFY !== 'undefined';
  const hasFOOTLOCK = () => typeof FOOTLOCK !== 'undefined';
  const smooth01 = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const lerpAngle = (a, b, u) => { let d = ((b - a + 180) % 360 + 360) % 360 - 180; return a + d * u; };
  const lerp = (a, b, u) => a + (b - a) * u;

  /* ---------------- bảng tư thế ----------------
     Euler cục bộ (độ, XYZ) so với tư thế nghỉ T-pose; quy ước đã kiểm theo
     MOCAP.synth: tay buông = upperarm [0,0,∓70]; chân đưa trước = upperleg
     rx âm; gối gập = lowerleg rx dương; gập người trước = spine/chest rx dương;
     bàn chân chúi xuống = foot rx dương. hips = dời hông [dx,dy,dz] (m).
     Mọi key đều merge lên ARM_DN (tay buông) nên key không liệt kê tay = tay buông. */
  const ARM_DN = { upperarm_L: [0, 0, -70], upperarm_R: [0, 0, 70], lowerarm_L: [-8, 0, 0], lowerarm_R: [-8, 0, 0] };
  const GUARD = { upperarm_L: [-45, 0, -55], lowerarm_L: [-70, 0, 0], upperarm_R: [-40, 0, 55], lowerarm_R: [-75, 0, 0], chest: [5, 0, 0] };
  const K = (u, j, hips) => ({ u, j: j || {}, hips: hips || [0, 0, 0] });

  const TABLES = {
    idle: { label: 'Idle — đứng thở', cat: 'Locomotion', frames: 60, loop: true, keys: [
      K(0, { chest: [2, 0, 0], spine: [1, 0, 0] }),
      K(0.5, { chest: [-1, 0, 0], spine: [0, 0, 0], head: [1, 0, 0] }, [0, 0.008, 0]),
      K(1, { chest: [2, 0, 0], spine: [1, 0, 0] }) ] },
    walk: { label: 'Walk — đi bộ', cat: 'Locomotion', frames: 60, loop: true, keys: [
      K(0, { upperleg_L: [-25, 0, 0], lowerleg_L: [5, 0, 0], foot_L: [-10, 0, 0], upperleg_R: [20, 0, 0], lowerleg_R: [30, 0, 0], foot_R: [15, 0, 0], upperarm_L: [18, 0, -70], upperarm_R: [-18, 0, 70], spine: [0, 6, 0], hips: [0, -4, 0] }, [0, -0.01, 0]),
      K(0.25, { upperleg_L: [0, 0, 0], lowerleg_L: [10, 0, 0], upperleg_R: [0, 0, 0], lowerleg_R: [15, 0, 0], foot_R: [5, 0, 0] }, [0, 0.005, 0]),
      K(0.5, { upperleg_L: [20, 0, 0], lowerleg_L: [30, 0, 0], foot_L: [15, 0, 0], upperleg_R: [-25, 0, 0], lowerleg_R: [5, 0, 0], foot_R: [-10, 0, 0], upperarm_L: [-18, 0, -70], upperarm_R: [18, 0, 70], spine: [0, -6, 0], hips: [0, 4, 0] }, [0, -0.01, 0]),
      K(0.75, { upperleg_L: [0, 0, 0], lowerleg_L: [15, 0, 0], foot_L: [5, 0, 0], upperleg_R: [0, 0, 0], lowerleg_R: [10, 0, 0] }, [0, 0.005, 0]),
      K(1, { upperleg_L: [-25, 0, 0], lowerleg_L: [5, 0, 0], foot_L: [-10, 0, 0], upperleg_R: [20, 0, 0], lowerleg_R: [30, 0, 0], foot_R: [15, 0, 0], upperarm_L: [18, 0, -70], upperarm_R: [-18, 0, 70], spine: [0, 6, 0], hips: [0, -4, 0] }, [0, -0.01, 0]) ] },
    run: { label: 'Run — chạy', cat: 'Locomotion', frames: 40, loop: true, keys: [
      K(0, { upperleg_L: [-40, 0, 0], lowerleg_L: [10, 0, 0], foot_L: [-15, 0, 0], upperleg_R: [35, 0, 0], lowerleg_R: [70, 0, 0], foot_R: [20, 0, 0], upperarm_L: [30, 0, -55], lowerarm_L: [-75, 0, 0], upperarm_R: [-35, 0, 55], lowerarm_R: [-80, 0, 0], spine: [8, 5, 0], chest: [6, 0, 0] }, [0, -0.02, 0]),
      K(0.25, { upperleg_L: [-10, 0, 0], lowerleg_L: [50, 0, 0], upperleg_R: [10, 0, 0], lowerleg_R: [60, 0, 0], upperarm_L: [0, 0, -60], lowerarm_L: [-60, 0, 0], upperarm_R: [0, 0, 60], lowerarm_R: [-60, 0, 0], spine: [8, 0, 0] }, [0, 0.02, 0]),
      K(0.5, { upperleg_L: [35, 0, 0], lowerleg_L: [70, 0, 0], foot_L: [20, 0, 0], upperleg_R: [-40, 0, 0], lowerleg_R: [10, 0, 0], foot_R: [-15, 0, 0], upperarm_L: [-35, 0, -55], lowerarm_L: [-80, 0, 0], upperarm_R: [30, 0, 55], lowerarm_R: [-75, 0, 0], spine: [8, -5, 0], chest: [6, 0, 0] }, [0, -0.02, 0]),
      K(0.75, { upperleg_L: [10, 0, 0], lowerleg_L: [60, 0, 0], upperleg_R: [-10, 0, 0], lowerleg_R: [50, 0, 0], upperarm_L: [0, 0, -60], lowerarm_L: [-60, 0, 0], upperarm_R: [0, 0, 60], lowerarm_R: [-60, 0, 0], spine: [8, 0, 0] }, [0, 0.02, 0]),
      K(1, { upperleg_L: [-40, 0, 0], lowerleg_L: [10, 0, 0], foot_L: [-15, 0, 0], upperleg_R: [35, 0, 0], lowerleg_R: [70, 0, 0], foot_R: [20, 0, 0], upperarm_L: [30, 0, -55], lowerarm_L: [-75, 0, 0], upperarm_R: [-35, 0, 55], lowerarm_R: [-80, 0, 0], spine: [8, 5, 0], chest: [6, 0, 0] }, [0, -0.02, 0]) ] },
    sprint: { label: 'Sprint — chạy nước rút', cat: 'Locomotion', frames: 36, loop: true, keys: [
      K(0, { upperleg_L: [-55, 0, 0], lowerleg_L: [15, 0, 0], foot_L: [-20, 0, 0], upperleg_R: [45, 0, 0], lowerleg_R: [90, 0, 0], foot_R: [25, 0, 0], upperarm_L: [45, 0, -50], lowerarm_L: [-85, 0, 0], upperarm_R: [-45, 0, 50], lowerarm_R: [-85, 0, 0], spine: [15, 6, 0], chest: [10, 0, 0] }, [0, -0.03, 0]),
      K(0.25, { upperleg_L: [-15, 0, 0], lowerleg_L: [70, 0, 0], upperleg_R: [15, 0, 0], lowerleg_R: [80, 0, 0], spine: [15, 0, 0] }, [0, 0.03, 0]),
      K(0.5, { upperleg_L: [45, 0, 0], lowerleg_L: [90, 0, 0], foot_L: [25, 0, 0], upperleg_R: [-55, 0, 0], lowerleg_R: [15, 0, 0], foot_R: [-20, 0, 0], upperarm_L: [-45, 0, -50], lowerarm_L: [-85, 0, 0], upperarm_R: [45, 0, 50], lowerarm_R: [-85, 0, 0], spine: [15, -6, 0], chest: [10, 0, 0] }, [0, -0.03, 0]),
      K(0.75, { upperleg_L: [15, 0, 0], lowerleg_L: [80, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_R: [70, 0, 0], spine: [15, 0, 0] }, [0, 0.03, 0]),
      K(1, { upperleg_L: [-55, 0, 0], lowerleg_L: [15, 0, 0], foot_L: [-20, 0, 0], upperleg_R: [45, 0, 0], lowerleg_R: [90, 0, 0], foot_R: [25, 0, 0], upperarm_L: [45, 0, -50], lowerarm_L: [-85, 0, 0], upperarm_R: [-45, 0, 50], lowerarm_R: [-85, 0, 0], spine: [15, 6, 0], chest: [10, 0, 0] }, [0, -0.03, 0]) ] },
    jump: { label: 'Jump — nhảy', cat: 'Locomotion', frames: 45, loop: false, keys: [
      K(0, {}),
      K(0.25, { upperleg_L: [-50, 0, 0], upperleg_R: [-50, 0, 0], lowerleg_L: [80, 0, 0], lowerleg_R: [80, 0, 0], upperarm_L: [25, 0, -70], upperarm_R: [25, 0, 70], spine: [10, 0, 0] }, [0, -0.18, 0]),
      K(0.4, { upperleg_L: [0, 0, 0], upperleg_R: [0, 0, 0], lowerleg_L: [5, 0, 0], lowerleg_R: [5, 0, 0], upperarm_L: [-140, 0, -40], upperarm_R: [-140, 0, 40], lowerarm_L: [-10, 0, 0], lowerarm_R: [-10, 0, 0], spine: [-5, 0, 0] }, [0, 0.02, 0]),
      K(0.6, { upperleg_L: [-25, 0, 0], upperleg_R: [-25, 0, 0], lowerleg_L: [55, 0, 0], lowerleg_R: [55, 0, 0], upperarm_L: [-150, 0, -30], upperarm_R: [-150, 0, 30] }, [0, 0.12, 0]),
      K(0.85, { upperleg_L: [-5, 0, 0], upperleg_R: [-5, 0, 0], lowerleg_L: [15, 0, 0], lowerleg_R: [15, 0, 0], upperarm_L: [-90, 0, -50], upperarm_R: [-90, 0, 50] }, [0, 0.02, 0]),
      K(1, { upperleg_L: [-35, 0, 0], upperleg_R: [-35, 0, 0], lowerleg_L: [60, 0, 0], lowerleg_R: [60, 0, 0], upperarm_L: [15, 0, -70], upperarm_R: [15, 0, 70], spine: [8, 0, 0] }, [0, -0.12, 0]) ] },
    double_jump: { label: 'Double Jump — nhảy đôi', cat: 'Locomotion', frames: 60, loop: false, keys: [
      K(0, {}),
      K(0.18, { upperleg_L: [-50, 0, 0], upperleg_R: [-50, 0, 0], lowerleg_L: [80, 0, 0], lowerleg_R: [80, 0, 0], spine: [10, 0, 0] }, [0, -0.18, 0]),
      K(0.3, { upperarm_L: [-140, 0, -40], upperarm_R: [-140, 0, 40] }, [0, 0.05, 0]),
      K(0.45, { upperleg_L: [-25, 0, 0], upperleg_R: [-25, 0, 0], lowerleg_L: [55, 0, 0], lowerleg_R: [55, 0, 0], upperarm_L: [-150, 0, -30], upperarm_R: [-150, 0, 30] }, [0, 0.12, 0]),
      K(0.55, { upperleg_L: [-55, 0, 0], upperleg_R: [-55, 0, 0], lowerleg_L: [85, 0, 0], lowerleg_R: [85, 0, 0], upperarm_L: [40, 0, -70], upperarm_R: [40, 0, 70], spine: [12, 0, 0] }, [0, -0.05, 0]),
      K(0.7, { upperleg_L: [-20, 0, 0], upperleg_R: [-20, 0, 0], lowerleg_L: [40, 0, 0], lowerleg_R: [40, 0, 0], upperarm_L: [-150, 0, -30], upperarm_R: [-150, 0, 30] }, [0, 0.2, 0]),
      K(0.88, { upperleg_L: [-5, 0, 0], upperleg_R: [-5, 0, 0], upperarm_L: [-90, 0, -50], upperarm_R: [-90, 0, 50] }, [0, 0.02, 0]),
      K(1, { upperleg_L: [-35, 0, 0], upperleg_R: [-35, 0, 0], lowerleg_L: [60, 0, 0], lowerleg_R: [60, 0, 0], spine: [8, 0, 0] }, [0, -0.12, 0]) ] },
    fall: { label: 'Fall — ngã', cat: 'Locomotion', frames: 45, loop: false, keys: [
      K(0, {}),
      K(0.3, { spine: [-15, 0, 0], upperarm_L: [-60, 0, -20], upperarm_R: [-60, 0, 20], upperleg_L: [-20, 0, 0], upperleg_R: [15, 0, 0] }, [0, -0.1, -0.05]),
      K(0.6, { spine: [-35, 0, 0], head: [-15, 0, 0], upperarm_L: [-120, 0, -15], upperarm_R: [-120, 0, 15], upperleg_L: [-30, 0, 0], upperleg_R: [25, 0, 0], lowerleg_L: [40, 0, 0], lowerleg_R: [30, 0, 0] }, [0, -0.35, 0]),
      K(1, { spine: [-50, 0, 0], head: [-20, 0, 0], upperarm_L: [-100, 0, -25], upperarm_R: [-100, 0, 25], upperleg_L: [-60, 0, 0], upperleg_R: [-55, 0, 0], lowerleg_L: [70, 0, 0], lowerleg_R: [70, 0, 0] }, [0, -0.55, 0]) ] },
    landing: { label: 'Landing — tiếp đất', cat: 'Locomotion', frames: 30, loop: false, keys: [
      K(0, { upperleg_L: [-10, 0, 0], upperleg_R: [-10, 0, 0], lowerleg_L: [20, 0, 0], lowerleg_R: [20, 0, 0], upperarm_L: [-130, 0, -35], upperarm_R: [-130, 0, 35] }, [0, 0.1, 0]),
      K(0.4, { upperleg_L: [-15, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [25, 0, 0], lowerleg_R: [25, 0, 0] }, [0, 0, 0]),
      K(0.7, { upperleg_L: [-55, 0, 0], upperleg_R: [-55, 0, 0], lowerleg_L: [90, 0, 0], lowerleg_R: [90, 0, 0], upperarm_L: [20, 0, -70], upperarm_R: [20, 0, 70], spine: [12, 0, 0] }, [0, -0.2, 0]),
      K(1, { upperleg_L: [-15, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [30, 0, 0], lowerleg_R: [30, 0, 0], spine: [4, 0, 0] }, [0, -0.05, 0]) ] },
    dodge: { label: 'Dodge — né tránh', cat: 'Combat', frames: 30, loop: false, keys: [
      K(0, GUARD, [0, -0.03, 0]),
      K(0.4, { upperleg_L: [-10, 0, -12], upperleg_R: [-10, 0, 12], lowerleg_L: [20, 0, 0], lowerleg_R: [20, 0, 0], upperarm_L: [0, 0, -40], upperarm_R: [0, 0, 40], spine: [0, 0, 12] }, [-0.35, -0.06, 0]),
      K(1, GUARD, [0, -0.03, 0]) ] },
    roll: { label: 'Roll — lộn nhào', cat: 'Locomotion', frames: 50, loop: false, keys: [
      K(0, {}),
      K(0.2, { upperleg_L: [-50, 0, 0], upperleg_R: [-50, 0, 0], lowerleg_L: [70, 0, 0], lowerleg_R: [70, 0, 0], spine: [25, 0, 0], upperarm_L: [-60, 0, -60], upperarm_R: [-60, 0, 60] }, [0, -0.2, 0]),
      K(0.5, { upperleg_L: [-70, 0, 0], upperleg_R: [-70, 0, 0], lowerleg_L: [90, 0, 0], lowerleg_R: [90, 0, 0], spine: [70, 0, 0], head: [30, 0, 0], upperarm_L: [-90, 0, -40], upperarm_R: [-90, 0, 40] }, [0, -0.3, 0]),
      K(0.75, { upperleg_L: [-20, 0, 0], upperleg_R: [-20, 0, 0], lowerleg_L: [40, 0, 0], lowerleg_R: [40, 0, 0], spine: [30, 0, 0], upperarm_L: [-40, 0, -60], upperarm_R: [-40, 0, 60] }, [0, -0.15, 0]),
      K(1, {}) ] },
    punch: { label: 'Punch — đấm', cat: 'Combat', frames: 30, loop: false, keys: [
      K(0, GUARD, [0, -0.03, 0]),
      K(0.35, { chest: [5, -15, 0], upperarm_R: [-30, 0, 45], lowerarm_R: [-40, 0, 0], hips: [0, -8, 0] }, [0, -0.03, 0]),
      K(0.6, { chest: [10, 25, 0], upperarm_L: [-45, 0, -55], lowerarm_L: [-70, 0, 0], upperarm_R: [-88, 0, 55], lowerarm_R: [-5, 0, 0], hips: [0, 10, 0], upperleg_L: [-15, 0, 0], lowerleg_L: [15, 0, 0], upperleg_R: [12, 0, 0] }, [0, -0.02, 0.06]),
      K(1, GUARD, [0, -0.03, 0]) ] },
    kick: { label: 'Kick — đá', cat: 'Combat', frames: 36, loop: false, keys: [
      K(0, GUARD, [0, -0.03, 0]),
      K(0.3, { upperleg_R: [-60, 0, 0], lowerleg_R: [80, 0, 0], foot_R: [20, 0, 0], upperarm_L: [0, 0, -35], upperarm_R: [0, 0, 35], spine: [-5, 0, 0] }, [0, -0.04, 0]),
      K(0.55, { upperleg_R: [-75, 0, 0], lowerleg_R: [8, 0, 0], foot_R: [10, 0, 0], upperarm_L: [-10, 0, -45], upperarm_R: [-10, 0, 45], spine: [-8, 0, 0] }, [0, -0.03, 0]),
      K(0.8, { upperleg_R: [-60, 0, 0], lowerleg_R: [80, 0, 0], foot_R: [20, 0, 0] }, [0, -0.04, 0]),
      K(1, GUARD, [0, -0.03, 0]) ] },
    sword_attack: { label: 'Sword Attack — chém kiếm', cat: 'Combat', frames: 40, loop: false, keys: [
      K(0, { upperarm_R: [-50, 0, 40], lowerarm_R: [-60, 0, 0], upperarm_L: [-45, 0, -55], lowerarm_L: [-70, 0, 0], chest: [5, 0, 0] }, [0, -0.03, 0]),
      K(0.3, { upperarm_R: [-130, 0, 20], lowerarm_R: [-20, 0, 0], chest: [0, -30, 0], hips: [0, -15, 0] }, [0, -0.04, -0.02]),
      K(0.6, { upperarm_R: [-60, 0, 70], lowerarm_R: [-10, 0, 0], chest: [14, 35, 0], spine: [10, 0, 0], hips: [0, 12, 0], upperleg_L: [-30, 0, 0], lowerleg_L: [25, 0, 0], upperleg_R: [25, 0, 0], lowerleg_R: [20, 0, 0] }, [0, -0.03, 0.12]),
      K(1, { upperarm_R: [-50, 0, 40], lowerarm_R: [-60, 0, 0], upperarm_L: [-45, 0, -55], lowerarm_L: [-70, 0, 0], chest: [5, 0, 0] }, [0, -0.03, 0]) ] },
    combo_attack: { label: 'Combo Attack — liên hoàn', cat: 'Combat', frames: 72, loop: false, keys: [
      K(0, GUARD, [0, -0.03, 0]),
      K(0.15, { chest: [10, -25, 0], upperarm_L: [-88, 0, -55], lowerarm_L: [-5, 0, 0], hips: [0, -10, 0] }, [0, -0.02, 0.06]),
      K(0.3, GUARD, [0, -0.03, 0]),
      K(0.45, { chest: [10, 25, 0], upperarm_R: [-88, 0, 55], lowerarm_R: [-5, 0, 0], hips: [0, 10, 0] }, [0, -0.02, 0.06]),
      K(0.55, GUARD, [0, -0.03, 0]),
      K(0.7, { upperleg_R: [-75, 0, 0], lowerleg_R: [8, 0, 0], foot_R: [10, 0, 0], spine: [-8, 0, 0] }, [0, -0.03, 0]),
      K(0.85, { upperarm_R: [-60, 0, 70], lowerarm_R: [-10, 0, 0], chest: [14, 35, 0], spine: [10, 0, 0], hips: [0, 12, 0], upperleg_L: [-30, 0, 0], lowerleg_L: [25, 0, 0] }, [0, -0.03, 0.12]),
      K(1, GUARD, [0, -0.03, 0]) ] },
    block: { label: 'Block — đỡ đòn', cat: 'Combat', frames: 30, loop: false, keys: [
      K(0, GUARD, [0, -0.03, 0]),
      K(0.4, { upperarm_L: [-60, 0, -40], lowerarm_L: [-95, 0, 0], upperarm_R: [-60, 0, 40], lowerarm_R: [-95, 0, 0], spine: [6, 0, 0] }, [0, -0.08, 0]),
      K(1, GUARD, [0, -0.03, 0]) ] },
    parry: { label: 'Parry — gạt đòn', cat: 'Combat', frames: 30, loop: false, keys: [
      K(0, GUARD, [0, -0.03, 0]),
      K(0.4, { upperarm_R: [-70, 0, 15], lowerarm_R: [-30, 0, 0], chest: [5, -25, 0] }, [0, -0.03, 0]),
      K(0.7, { upperarm_R: [-75, 0, 60], lowerarm_R: [-20, 0, 0], chest: [5, 20, 0] }, [0, -0.02, 0.04]),
      K(1, GUARD, [0, -0.03, 0]) ] },
    death: { label: 'Death — ngã gục', cat: 'Combat', frames: 60, loop: false, keys: [
      K(0, {}),
      K(0.3, { spine: [15, 0, 0], upperarm_L: [20, 0, -60], upperarm_R: [20, 0, 60], upperleg_L: [-15, 0, 0], upperleg_R: [-15, 0, 0], lowerleg_L: [20, 0, 0], lowerleg_R: [20, 0, 0] }, [0, -0.1, 0]),
      K(0.6, { spine: [30, 0, 0], upperleg_L: [-80, 0, 0], upperleg_R: [-80, 0, 0], lowerleg_L: [90, 0, 0], lowerleg_R: [90, 0, 0], upperarm_L: [30, 0, -50], upperarm_R: [30, 0, 50] }, [0, -0.5, 0]),
      K(1, { spine: [45, 0, 0], head: [20, 0, 0], upperarm_L: [10, 0, -60], upperarm_R: [10, 0, 60] }, [0, -0.62, 0]) ] },
    hit_reaction: { label: 'Hit Reaction — trúng đòn', cat: 'Combat', frames: 24, loop: false, keys: [
      K(0, {}),
      K(0.35, { spine: [-15, 0, 0], head: [-12, 0, 0], upperarm_L: [-70, 0, -45], upperarm_R: [-70, 0, 45], lowerarm_L: [-60, 0, 0], lowerarm_R: [-60, 0, 0] }, [0, -0.02, -0.08]),
      K(1, {}) ] },
    victory: { label: 'Victory — chiến thắng', cat: 'Character Actions', frames: 60, loop: true, keys: [
      K(0, {}),
      K(0.3, { upperarm_L: [-150, 0, -25], upperarm_R: [-150, 0, 25], lowerarm_L: [-10, 0, 0], lowerarm_R: [-10, 0, 0], chest: [-8, 0, 0], head: [-10, 0, 0] }, [0, 0.03, 0]),
      K(0.6, { upperarm_L: [-140, 0, -30], upperarm_R: [-140, 0, 30], chest: [-5, 0, 0] }, [0, 0, 0]),
      K(1, {}) ] },
    martial_arts: { label: 'Martial Arts — võ thuật (tấn + đấm + đỡ + đá)', cat: 'Combat', frames: 90, loop: false, keys: [
      K(0, { upperleg_L: [-20, 0, -18], upperleg_R: [-20, 0, 18], lowerleg_L: [45, 0, 0], lowerleg_R: [45, 0, 0], upperarm_L: [-45, 0, -55], lowerarm_L: [-70, 0, 0], upperarm_R: [-40, 0, 55], lowerarm_R: [-75, 0, 0] }, [0, -0.12, 0]),
      K(0.25, { chest: [10, -25, 0], upperarm_L: [-88, 0, -55], lowerarm_L: [-5, 0, 0], hips: [0, -10, 0] }, [0, -0.12, 0.06]),
      K(0.4, { upperleg_L: [-20, 0, -18], upperleg_R: [-20, 0, 18], lowerleg_L: [45, 0, 0], lowerleg_R: [45, 0, 0], upperarm_L: [-45, 0, -55], lowerarm_L: [-70, 0, 0], upperarm_R: [-40, 0, 55], lowerarm_R: [-75, 0, 0] }, [0, -0.12, 0]),
      K(0.55, { chest: [10, 25, 0], upperarm_R: [-88, 0, 55], lowerarm_R: [-5, 0, 0], hips: [0, 10, 0] }, [0, -0.12, 0.06]),
      K(0.68, { upperleg_L: [-20, 0, -18], upperleg_R: [-20, 0, 18], lowerleg_L: [45, 0, 0], lowerleg_R: [45, 0, 0], upperarm_L: [-60, 0, -40], lowerarm_L: [-95, 0, 0], upperarm_R: [-60, 0, 40], lowerarm_R: [-95, 0, 0] }, [0, -0.14, 0]),
      K(0.85, { upperleg_R: [-75, 0, 0], lowerleg_R: [8, 0, 0], foot_R: [10, 0, 0], spine: [-8, 0, 0] }, [0, -0.1, 0]),
      K(1, { upperleg_L: [-20, 0, -18], upperleg_R: [-20, 0, 18], lowerleg_L: [45, 0, 0], lowerleg_R: [45, 0, 0], upperarm_L: [-45, 0, -55], lowerarm_L: [-70, 0, 0], upperarm_R: [-40, 0, 55], lowerarm_R: [-75, 0, 0] }, [0, -0.12, 0]) ] },
    dance: { label: 'Dance — nhảy múa', cat: 'Character Actions', frames: 90, loop: true, keys: [
      K(0, { upperarm_L: [-40, 0, -30], upperarm_R: [-40, 0, 30], lowerarm_L: [-30, 0, 0], lowerarm_R: [-30, 0, 0] }, [0.1, 0, 0]),
      K(0.25, { upperarm_L: [-120, 0, -20], upperarm_R: [-20, 0, 50], spine: [0, 10, 5] }, [-0.1, 0.02, 0]),
      K(0.5, { upperarm_L: [-40, 0, -30], upperarm_R: [-40, 0, 30], lowerarm_L: [-30, 0, 0], lowerarm_R: [-30, 0, 0] }, [0.1, 0, 0]),
      K(0.75, { upperarm_L: [-20, 0, -50], upperarm_R: [-120, 0, 20], spine: [0, -10, -5] }, [-0.1, 0.02, 0]),
      K(1, { upperarm_L: [-40, 0, -30], upperarm_R: [-40, 0, 30], lowerarm_L: [-30, 0, 0], lowerarm_R: [-30, 0, 0] }, [0.1, 0, 0]) ] },
    swimming: { label: 'Swimming — bơi', cat: 'Character Actions', frames: 60, loop: true, keys: null, missing: 'Chưa có bảng tư thế bơi (cần tư thế nằm sấp + quạt tay/chân theo chu kỳ — chưa dựng)' },
    climbing: { label: 'Climbing — leo trèo', cat: 'Character Actions', frames: 60, loop: true, keys: null, missing: 'Chưa có bảng tư thế leo (cần tay bám trên cao xen kẽ + chân đạp — chưa dựng)' },
  };
  const TYPE_IDS = Object.keys(TABLES);

  function listTypes() {
    return TYPE_IDS.map(id => { const t = TABLES[id];
      return { id, label: t.label, cat: t.cat, frames: t.frames, loop: t.loop,
        status: t.keys ? 'có bảng tư thế' : 'chưa có', keyframes: t.keys ? t.keys.length : 0, missing: t.missing || null }; });
  }

  /* ---------------- parse prompt (Part 10.1) ---------------- */
  function norm(s) {
    return (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  }
  const PROMPT_RULES = [
    [/double jump|nhay doi|nhay kep/, 'double_jump'], [/sprint|chay nuoc rut|chay nhanh/, 'sprint'],
    [/sword|kiem|chem/, 'sword_attack'], [/combo|lien hoan|lien hoan/, 'combo_attack'],
    [/martial|vo thuat|vo |quyen/, 'martial_arts'], [/victory|chien thang|an mung/, 'victory'],
    [/hit|trung don|bi danh|dinh don/, 'hit_reaction'], [/death|chet|nga guc|guc nga/, 'death'],
    [/parry|gat don|gat kiem|do gat/, 'parry'], [/block|do don|chan don|phong thu/, 'block'],
    [/dodge|ne tranh|ne don|nhay tranh/, 'dodge'], [/roll|lon|nhao lon/, 'roll'],
    [/punch|dam|don tay/, 'punch'], [/kick|da |cuoc|da chan/, 'kick'],
    [/landing|tiep dat|dap dat/, 'landing'], [/fall|nga |roi xuong|te nga/, 'fall'],
    [/jump|nhay/, 'jump'], [/run|chay/, 'run'], [/walk|di bo|di / , 'walk'],
    [/dance|nhay mua|mua/, 'dance'], [/swim|boi/, 'swimming'], [/climb|leo/, 'climbing'],
    [/idle|dung tho|dung yen|tho/, 'idle'],
  ];
  function parsePrompt(text) {
    const raw = text || '', n = norm(raw);
    let type = null;
    for (const [re, id] of PROMPT_RULES) if (re.test(n)) { type = id; break; }
    const fm = n.match(/(\d+)\s*-?\s*frame/);
    const sm = n.match(/(\d+(?:[.,]\d+)?)\s*(s|sec|giay)\b/);
    let frames = null, fps = 30;
    if (fm) frames = clamp(Math.round(+fm[1]), 8, 600);
    else if (sm) frames = clamp(Math.round(parseFloat(sm[1].replace(',', '.')) * fps), 8, 600);
    const speed = /cham|slow/.test(n) ? 'slow' : (/nhanh|fast|quick/.test(n) ? 'fast' : 'normal');
    if (frames == null && type) frames = TABLES[type].frames;
    if (speed === 'fast' && frames) frames = Math.max(8, Math.round(frames * 0.7));
    if (speed === 'slow' && frames) frames = Math.round(frames * 1.3);
    return { ok: type != null, type, label: type ? TABLES[type].label : null, frames, fps, speed,
      via: 'procedural', raw,
      note: type ? (TABLES[type].keys ? 'Nhận diện loại: ' + TABLES[type].label + ' (procedural, bảng tư thế)' : 'Nhận diện loại: ' + TABLES[type].label + ' — CHƯA CÓ bảng tư thế') : 'Không nhận diện được loại chuyển động trong prompt — thử: idle, walk, run, jump, punch, kick, sword attack, martial arts, dance.' };
  }

  /* ---------------- sinh clip từ bảng tư thế ---------------- */
  function poseAt(sc, type, u, o = {}) {
    const t = TABLES[type];
    if (!t || !t.keys) return { ok: false, missing: ['loại "' + type + '" chưa có bảng tư thế'] };
    const R = SK.roles(sc);
    if (R.hips == null) return { ok: false, missing: ['không có xương hông (hips) — không đặt được gốc chuyển động'] };
    const keys = t.keys;
    u = clamp(u, 0, 1);
    let a = keys[0], b = keys[keys.length - 1];
    for (let i = 0; i < keys.length - 1; i++) if (u >= keys[i].u && u <= keys[i + 1].u) { a = keys[i]; b = keys[i + 1]; break; }
    const span = (b.u - a.u) || 1;
    const uu = smooth01((u - a.u) / span);
    const joints = Object.assign({}, ARM_DN);
    const roles = new Set([...Object.keys(a.j), ...Object.keys(b.j)]);
    for (const role of roles) {
      const ea = a.j[role] || [0, 0, 0], eb = b.j[role] || [0, 0, 0];
      joints[role] = [lerpAngle(ea[0], eb[0], uu), lerpAngle(ea[1], eb[1], uu), lerpAngle(ea[2], eb[2], uu)];
    }
    const hips = [lerp(a.hips[0], b.hips[0], uu), lerp(a.hips[1], b.hips[1], uu), lerp(a.hips[2], b.hips[2], uu)];
    if (o.yawDeg) { const hj = joints.hips || [0, 0, 0]; joints.hips = [hj[0], hj[1] + o.yawDeg, hj[2]]; }
    return { ok: true, joints, hips };
  }
  function generate(sc, type, o = {}) {
    if (!hasPOSE() || !hasSK()) return { ok: false, via: 'procedural', missing: ['thiếu module POSE/SK'] };
    if (!sc || !sc.nodes) return { ok: false, via: 'procedural', missing: ['không có rig'] };
    const t = TABLES[type];
    if (!t) return { ok: false, via: 'procedural', missing: ['không có loại chuyển động "' + type + '"'] };
    if (!t.keys) return { ok: false, via: 'procedural', type, missing: ['loại "' + t.label + '" CHƯA CÓ bảng tư thế — ' + (t.missing || '')] };
    const fps = o.fps || 30;
    const frames = clamp(Math.round(o.frames || t.frames), 8, 600);
    const loop = o.loop != null ? !!o.loop : !!t.loop;
    const R = SK.roles(sc);
    const name = o.name || (t.label.split(' — ')[0] + '_Procedural');
    const anim = POSE.restAnim(sc, frames, fps, name);
    const missingRoles = [];
    const seenRoles = new Set();
    for (const k of t.keys) for (const role of Object.keys(k.j)) seenRoles.add(role);
    for (const role of seenRoles) if (R[role] == null && role !== 'hips') missingRoles.push(role);
    const restHipT = sc.nodes[R.hips].t.slice();
    const jointsAll = sc.joints;
    for (let k = 0; k < frames; k++) {
      const u = loop ? k / frames : k / (frames - 1);
      const pr = poseAt(sc, type, u, o);
      if (!pr.ok) return pr;
      const p = POSE.fromRest(sc);
      for (const role of Object.keys(pr.joints)) {
        const j = R[role];
        if (j == null) continue;
        POSE.setLocalEuler(p, j, pr.joints[role]);
      }
      if (R.hips != null) p.t[R.hips] = [restHipT[0] + pr.hips[0], restHipT[1] + pr.hips[1], restHipT[2] + pr.hips[2]];
      POSE.writeFrame(anim, k, p, jointsAll);
    }
    if (!sc.anims) sc.anims = [];
    sc.anims.push(anim);
    const out = { ok: true, via: 'procedural', type, label: t.label, anim, name: anim.name, frames, fps, loop,
      keyframes: t.keys.length, missingRoles,
      note: 'Procedural Generator (không phải AI): ' + frames + ' frame @ ' + fps + ' fps từ bảng tư thế ' + t.keys.length + ' key' +
        (missingRoles.length ? ' — thiếu vai trò: ' + missingRoles.join(', ') + ' (khớp đó giữ tư thế nghỉ)' : '') +
        (loop ? ' · lặp vòng (key cuối = key đầu)' : '') };
    if (o.physics !== false) { const pc = physicsCorrect(sc, anim, o); out.physics = pc; }
    if (o.cleanup) { const cl = cleanup(sc, anim, o); out.cleanup = cl; }
    return out;
  }
  // Sinh từ prompt text (Part 10.3): ghi rõ đi qua adapter nào (luôn procedural khi chưa có key).
  function generateFromPrompt(sc, text, o = {}) {
    const parsed = parsePrompt(text);
    if (!parsed.ok) return { ok: false, via: 'procedural', parsed, missing: [parsed.note] };
    const route = AIPROVIDER.routeTextToMotion(text);
    const r = generate(sc, parsed.type, Object.assign({}, o, { frames: parsed.frames || o.frames, fps: parsed.fps || o.fps }));
    r.parsed = parsed; r.route = route;
    return r;
  }

  /* ---------------- physics validation / correction (Part 07, dùng module đội khác) ---------------- */
  function physicsCorrect(sc, anim, o = {}) {
    if (!hasPOSE()) return { ok: false, missing: ['thiếu module POSE'] };
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip'] };
    if (!hasRIGIFY() && !hasFOOTLOCK()) return { ok: false, missing: ['thiếu module RIGIFY và FOOTLOCK — chưa sửa physics được'] };
    let maxPenBefore = 0, maxPenAfter = 0, minZmpBefore = Infinity, minZmpAfter = Infinity, corrected = 0;
    const missing = [];
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.sample(sc, anim, k);
      let changed = false;
      if (hasFOOTLOCK()) {
        try {
          const pen0 = FOOTLOCK.measurePenetration(sc, p);
          if (pen0.ok) maxPenBefore = Math.max(maxPenBefore, pen0.maxMm);
          const fc = FOOTLOCK.floorClamp(sc, p, {});
          if (fc.ok) {
            maxPenAfter = Math.max(maxPenAfter, fc.maxPenAfterMm);
            if (fc.clamped.length) changed = true;
          }
        } catch (e) { if (!missing.includes('FOOTLOCK: ' + e.message)) missing.push('FOOTLOCK: ' + e.message); }
      }
      if (hasRIGIFY()) {
        try {
          const b0 = RIGIFY.balanceFromPose(p, sc, {});
          if (b0.ok) minZmpBefore = Math.min(minZmpBefore, b0.zmpMarginMm);
          if (b0.ok && b0.zmpMarginMm < 10) {
            const cb = RIGIFY.correctBalance(p, sc, { minMarginMm: 10 });
            if (cb.ok) changed = true;
          }
          const b1 = RIGIFY.balanceFromPose(p, sc, {});
          if (b1.ok) minZmpAfter = Math.min(minZmpAfter, b1.zmpMarginMm);
        } catch (e) { if (!missing.includes('RIGIFY: ' + e.message)) missing.push('RIGIFY: ' + e.message); }
      }
      if (changed) { POSE.writeFrame(anim, k, p, sc.joints); corrected++; }
    }
    return { ok: true, frames: anim.n, correctedFrames: corrected,
      maxPenBeforeMm: +maxPenBefore.toFixed(1), maxPenAfterMm: +maxPenAfter.toFixed(1),
      minZmpBeforeMm: minZmpBefore === Infinity ? null : +minZmpBefore.toFixed(1),
      minZmpAfterMm: minZmpAfter === Infinity ? null : +minZmpAfter.toFixed(1),
      missing,
      note: 'Physics validation: lún sàn tối đa ' + maxPenBefore.toFixed(1) + ' → ' + maxPenAfter.toFixed(1) + ' mm; margin ZMP nhỏ nhất ' +
        (minZmpBefore === Infinity ? '—' : minZmpBefore.toFixed(1)) + ' → ' + (minZmpAfter === Infinity ? '—' : minZmpAfter.toFixed(1)) + ' mm; sửa ' + corrected + '/' + anim.n + ' frame.' };
  }

  /* ---------------- cleanup: despike (Hampel) + làm mượt ---------------- */
  function eulerSeries(sc, anim, joints) {
    const series = {};
    for (const j of joints) {
      const ch = [[], [], []];
      for (let k = 0; k < anim.n; k++) { const e = POSE.localEuler(POSE.sample(sc, anim, k), j); for (let c = 0; c < 3; c++) ch[c].push(e[c]); }
      series[j] = ch;
    }
    return series;
  }
  function hampel(x, win, minThresh) {
    let removed = 0;
    const y = x.slice();
    for (let k = 0; k < x.length; k++) {
      const w = [];
      for (let q = Math.max(0, k - win); q <= Math.min(x.length - 1, k + win); q++) w.push(x[q]);
      const s = w.slice().sort((a, b) => a - b);
      const med = s.length % 2 ? s[s.length >> 1] : 0.5 * (s[(s.length >> 1) - 1] + s[s.length >> 1]);
      const dev = w.map(v => Math.abs(v - med)).sort((a, b) => a - b);
      const mad = (dev.length % 2 ? dev[dev.length >> 1] : 0.5 * (dev[(dev.length >> 1) - 1] + dev[dev.length >> 1])) * 1.4826;
      if (Math.abs(x[k] - med) > Math.max(3 * mad, minThresh)) { y[k] = med; removed++; }
    }
    return { y, removed };
  }
  function smoothPass(x) {
    const y = x.slice();
    for (let k = 1; k < x.length - 1; k++) y[k] = 0.25 * x[k - 1] + 0.5 * x[k] + 0.25 * x[k + 1];
    return y;
  }
  function cleanup(sc, anim, o = {}) {
    if (!hasPOSE()) return { ok: false, missing: ['thiếu module POSE'] };
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip'] };
    if (anim.n < 5) return { ok: false, missing: ['clip quá ngắn (' + anim.n + ' frame) — cần ≥ 5 frame mới despike/làm mượt'] };
    const joints = sc.joints.filter(j => (anim.tracks.get(j) || {}).r);
    if (!joints.length) return { ok: false, missing: ['clip không có track xoay nào'] };
    const series = eulerSeries(sc, anim, joints);
    let spikes = 0, maxChange = 0, sumChange = 0, cnt = 0;
    const cleaned = {};
    for (const j of joints) {
      cleaned[j] = [[], [], []];
      for (let c = 0; c < 3; c++) {
        const h = hampel(series[j][c], o.hampelWin != null ? o.hampelWin : 3, o.minSpikeDeg != null ? o.minSpikeDeg : 1.0);
        spikes += h.removed;
        let y = h.y;
        if (o.smooth !== false) { y = smoothPass(smoothPass(y)); }
        cleaned[j][c] = y;
        for (let k = 0; k < anim.n; k++) { const d = Math.abs(y[k] - series[j][c][k]); maxChange = Math.max(maxChange, d); sumChange += d; cnt++; }
      }
    }
    for (let k = 0; k < anim.n; k++) {
      const p = POSE.fromRest(sc);
      for (const j of joints) POSE.setLocalEuler(p, j, [cleaned[j][0][k], cleaned[j][1][k], cleaned[j][2][k]]);
      POSE.writeFrame(anim, k, p, joints);
    }
    return { ok: true, frames: anim.n, joints: joints.length, spikesRemoved: spikes,
      maxChangeDeg: +maxChange.toFixed(2), meanChangeDeg: +(sumChange / Math.max(cnt, 1)).toFixed(3),
      note: 'Cleanup local: bỏ ' + spikes + ' gai (Hampel ±3, ngưỡng ≥1°) + làm mượt 2 lượt [0,25/0,5/0,25]; thay đổi góc tối đa ' + maxChange.toFixed(2) + '°.' };
  }

  /* ---------------- foot-slide removal (Part 11.3, dùng FOOTLOCK) ---------------- */
  function measureSlide(sc, anim) {
    const per = { L: 0, R: 0 };
    const segs = { L: [], R: [] };
    if (!hasFOOTLOCK()) return { ok: false, missing: ['thiếu module FOOTLOCK'] };
    for (const s of ['L', 'R']) {
      let start = null, startPos = null;
      for (let k = 0; k < anim.n; k++) {
        const p = POSE.sample(sc, anim, k);
        const fs = FOOTLOCK.footState(sc, p, s);
        const contact = fs.ok && fs.soleHeightMm <= 8;
        if (contact && start == null) { start = k; startPos = fs.ankle.slice(); }
        if ((!contact || k === anim.n - 1) && start != null) {
          const end = contact ? k : k - 1;
          if (end - start >= 2) segs[s].push({ f0: start, f1: end });
          start = null; startPos = null;
        }
        if (contact && startPos) {
          const d = Math.hypot(fs.ankle[0] - startPos[0], fs.ankle[2] - startPos[2]);
          per[s] = Math.max(per[s], d);
        }
      }
    }
    return { ok: true, slideMm: { L: mm(per.L), R: mm(per.R) }, maxMm: mm(Math.max(per.L, per.R)), segments: segs };
  }
  function removeFootSlide(sc, anim, o = {}) {
    if (!hasPOSE() || !hasFOOTLOCK()) return { ok: false, missing: ['thiếu module POSE/FOOTLOCK — chưa khử trượt chân được'] };
    if (!anim || !anim.n) return { ok: false, missing: ['không có clip'] };
    const before = measureSlide(sc, anim);
    if (!before.ok) return before;
    const missing = [];
    let lockedFrames = 0;
    for (const s of ['L', 'R']) {
      for (const seg of before.segments[s]) {
        const p0 = POSE.sample(sc, anim, seg.f0);
        const lk = FOOTLOCK.lockFoot(sc, s, [seg.f0, seg.f1], p0);
        if (!lk.ok) { missing.push(...(lk.missing || [])); continue; }
        const R = SK.roles(sc);
        const legJ = [R['upperleg_' + s], R['lowerleg_' + s], R['foot_' + s]].filter(j => j != null);
        for (let k = seg.f0; k <= seg.f1; k++) {
          const p = POSE.sample(sc, anim, k);
          FOOTLOCK.applyLock(p, sc, k, {});
          POSE.writeFrame(anim, k, p, legJ);
          lockedFrames++;
        }
        FOOTLOCK.unlockFoot(sc, s);
      }
    }
    const after = measureSlide(sc, anim);
    return { ok: true, frames: anim.n, segments: (before.segments.L.length + before.segments.R.length),
      lockedFrames, beforeMm: before.slideMm, afterMm: after.ok ? after.slideMm : null,
      beforeMaxMm: before.maxMm, afterMaxMm: after.ok ? after.maxMm : null, missing,
      note: 'Khử trượt chân: trượt tối đa ' + before.maxMm.toFixed(1) + ' → ' + (after.ok ? after.maxMm.toFixed(1) : '—') + ' mm (' + lockedFrames + ' frame đã khóa chân trụ).' };
  }

  /* ---------------- tự kiểm ---------------- */
  function selfCheck(sc, o = {}) {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const rowInfo = (name, value, detail) => checks.push({ name, st: 'INFO', value: String(value), detail: detail || '' });
    try {
      const types = listTypes();
      row('0 · Bảng loại: 21 loại có bảng tư thế, 2 loại ghi rõ "chưa có"',
        types.filter(t => t.status === 'có bảng tư thế').length === 21 && types.filter(t => t.status === 'chưa có').length === 2,
        types.filter(t => t.status === 'có bảng tư thế').length + ' có / ' + types.filter(t => t.status === 'chưa có').length + ' chưa có (' + types.filter(t => t.status === 'chưa có').map(t => t.id).join(', ') + ')');
      const pp = parsePrompt('Create a realistic chibi warrior sword attack animation, 30 frames');
      row('0 · Parse prompt mẫu Part 10.1 ("...sword attack..., 30 frames") → sword_attack/30f',
        pp.ok && pp.type === 'sword_attack' && pp.frames === 30, 'type=' + pp.type + ' frames=' + pp.frames + ' via=' + pp.via);
      const pp2 = parsePrompt('Generate a 30-frame idle animation');
      row('0 · Parse "Generate a 30-frame idle animation" → idle/30f',
        pp2.ok && pp2.type === 'idle' && pp2.frames === 30, 'type=' + pp2.type + ' frames=' + pp2.frames);
      const pp3 = parsePrompt('make the character swim');
      row('0 · Parse "swim" → swimming nhưng generate() phải báo "chưa có"',
        pp3.ok && pp3.type === 'swimming', 'type=' + pp3.type + ' (bảng: ' + (TABLES.swimming.keys ? 'có' : 'CHƯA CÓ') + ')');
      if (!sc || !sc.nodes) { rowInfo('1 · Sinh clip', 'không có rig — bỏ qua phần sinh', ''); }
      else {
        const n0 = sc.anims.length;
        const g = generate(sc, 'idle', { frames: 30, physics: false });
        row('1 · Sinh Idle 30f: đủ frame, có track, không NaN',
          g.ok && g.anim.n === 30 && g.anim.tracks.size > 0, 'clip "' + g.name + '" · ' + g.anim.n + ' frame · ' + g.anim.tracks.size + ' track · via=' + g.via);
        if (g.ok) {
          let nan = 0;
          for (const [, tr] of g.anim.tracks) if (tr.r) for (let i = 0; i < tr.r.length; i++) if (!Number.isFinite(tr.r[i])) nan++;
          row('1 · Clip Idle không chứa NaN trong track xoay', nan === 0, nan + ' giá trị NaN');
          const p0 = POSE.sample(sc, g.anim, 0), p15 = POSE.sample(sc, g.anim, 15);
          const R = SK.roles(sc);
          const y0 = POSE.world(p0)[R.hips][13], y15 = POSE.world(p15)[R.hips][13];
          row('1 · Idle = đứng thở: hông nhún nhẹ (không đứng tấn, không hạ sâu)',
            Math.abs(y15 - y0) > 0.0005 && Math.abs(y15 - y0) < 0.03, 'hông y f0=' + y0.toFixed(3) + ' m, f15=' + y15.toFixed(3) + ' m (chênh ' + mm(Math.abs(y15 - y0)).toFixed(1) + ' mm)');
        }
        const gw = generate(sc, 'walk', { frames: 60, physics: false });
        row('1 · Sinh Walk 60f loop: frame đầu = frame cuối (khớp vòng lặp)',
          gw.ok, gw.ok ? 'loop=' + gw.loop + ' · keyframes=' + gw.keyframes : (gw.missing || []).join('; '));
        if (gw.ok) {
          const a = POSE.sample(sc, gw.anim, 0), b = POSE.sample(sc, gw.anim, 59);
          let maxD = 0;
          for (const j of sc.joints) maxD = Math.max(maxD, Math.abs(POSE.localEuler(a, j)[0] - POSE.localEuler(b, j)[0]));
          row('1 · Walk loop liền mạch: góc frame 0 ≈ frame 59 (chênh < 3°)',
            maxD < 3, 'chênh lớn nhất ' + maxD.toFixed(2) + '° (nội suy u=k/n nên f59 gần f0)');
        }
        const gs = generate(sc, 'swimming', {});
        row('1 · Sinh Swimming: báo rõ "chưa có", KHÔNG tạo clip giả',
          gs.ok === false && sc.anims.length === n0 + 2, 'ok=false · ' + (gs.missing || []).join('; '));
        // cleanup: chích 1 gai 20° vào track rồi đo số gai bỏ được
        if (g.ok) {
          const anim = g.anim;
          const R = SK.roles(sc);
          const j = R.upperarm_L;
          if (j != null) {
            const tr = anim.tracks.get(j);
            const before = POSE.localEuler(POSE.sample(sc, anim, 15), j)[0];
            const p = POSE.sample(sc, anim, 15);
            const e = POSE.localEuler(p, j); e[0] += 20;
            POSE.setLocalEuler(p, j, e);
            POSE.writeFrame(anim, 15, p, [j]);
            const cl = cleanup(sc, anim, {});
            const after = POSE.localEuler(POSE.sample(sc, anim, 15), j)[0];
            row('2 · Cleanup: gai +20° ở 1 frame bị phát hiện + làm mượt (gai bỏ ≥ 1)',
              cl.ok && cl.spikesRemoved >= 1 && Math.abs(after - before) < 10, 'gai bỏ: ' + cl.spikesRemoved + ' · góc f15: ' + before.toFixed(1) + '° → chích +20° → sau cleanup ' + after.toFixed(1) + '°');
          } else rowInfo('2 · Cleanup', 'thiếu upperarm_L — bỏ qua', '');
        }
        // physicsCorrect: không crash trên clip nghỉ
        if (g.ok) {
          const pc = physicsCorrect(sc, g.anim, {});
          row('3 · Physics validation chạy được trên clip Idle (không crash)',
            pc.ok === true || (pc.ok === false && (pc.missing || []).length > 0), pc.ok ? pc.note : 'thiếu module: ' + (pc.missing || []).join('; '));
        }
        // removeFootSlide trên clip nghỉ: trượt ~0
        if (gw.ok) {
          const rf = removeFootSlide(sc, gw.anim, {});
          row('3 · Foot-slide removal chạy được trên clip Walk (không crash)',
            rf.ok === true || (rf.ok === false && (rf.missing || []).length > 0), rf.ok ? rf.note : 'thiếu module: ' + (rf.missing || []).join('; '));
        }
      }
    } catch (e) {
      checks.push({ name: 'selfCheck chạy trọn vẹn', st: 'FAIL', value: e.message, detail: (e.stack || '').split('\n').slice(1, 2).join(' ') });
    }
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: checks.filter(c => c.st === 'INFO').length, checks };
  }

  const HOOK_SPEC = [
    '1. Nạp file: build.py glob hiện tại src/[0-9][0-9]_*.js KHÔNG khớp file 3 số — đội tích hợp sửa glob thành src/[0-9]*_*.js (giữ ngoại lệ 99_monk_glb.js nạp đầu riêng) rồi chạy python3 build.py; hoặc thêm tay <script src="src/113_aigen.js"> + <script src="src/114_ui_aigen.js"> sau 112_ui_secondary.js (logic trước UI).',
    '2. Panel: 114_ui_aigen.js tự gắn khối #aigenbox + #aiprovbox vào #p-pose lúc khởi tạo. Clip mới: UI đẩy vào sc.anims + S.clips rồi gọi A.setAnim + A.renderClips (xem file UI).',
    '3. Sửa clip cũ (physics/cleanup/foot-slide) phải qua clipEdit snapshot (mẫu 91_ui_footlock.js) — AIGEN.* KHÔNG tự chụp undo. Clip mới sinh: xóa bằng nút xóa clip sẵn có của trang.',
    '4. Test Node: node test-team9-node.js — AIGEN.selfCheck(mannequin) phải PASS hết (trừ INFO khi thiếu xương).',
    '5. AIPROVIDER không thu thập/không lưu API key. Khi nào có key thật, đội tích hợp nối key qua connector flow của Muse rồi mới đổi adapter status — KHÔNG sửa file này để bịa trạng thái "đã kết nối".',
  ];

  return { TABLES, TYPE_IDS, listTypes, parsePrompt, poseAt, generate, generateFromPrompt,
    physicsCorrect, cleanup, removeFootSlide, measureSlide, selfCheck, HOOK_SPEC };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AIGEN = AIGEN;

/* ===================================================================================
   AIPROVIDER — AI Provider adapters, Part 10.4 (namespace ĐỘC LẬP trong cùng file
   113 để giữ số hiệu module 111–116; không dùng chung state với AIGEN).
   Mỗi adapter: { id, label, kind, status, detail }. status:
   - 'not_connected': đã biết endpoint/loại model nhưng chưa có key/phiên kết nối.
   - 'not_supported': chưa có model/pipeline nối trong bản này.
   HIỆN KHÔNG CÓ key AI nào → mọi adapter AI thật đều ở 1 trong 2 trạng thái trên.
   request() KHÔNG gọi mạng, KHÔNG giả vờ xử lý — trả ok:false + lý do + fallback.
   =================================================================================== */
const AIPROVIDER = (() => {
  const NO_KEY = 'Chưa có API key — user đã quyết không tạo Meta Model API key; Claude API key vẫn đang chờ. Không bịa key, không giả vờ gọi API.';
  const ADAPTERS = [
    { id: 'text_llm', label: 'Text LLM', kind: 'Hiểu prompt / phân tích ý định chuyển động', status: 'not_connected',
      detail: NO_KEY + ' Khi có key, adapter này thay bước parsePrompt bằng LLM thật.' },
    { id: 'image_pose', label: 'Image Pose Estimation', kind: 'Ảnh → tư thế (keypoint 2D/3D)', status: 'not_supported',
      detail: 'Chưa kết nối model ước lượng tư thế từ ảnh (cần keypoint model + UI upload ảnh). Không dùng ảnh giả.' },
    { id: 'video_pose', label: 'Video Pose Estimation', kind: 'Video / webcam → motion', status: 'not_supported',
      detail: 'Chưa kết nối — pipeline MediaPipe video thuộc Phase 07 (Mocap), chưa có trong bản này.' },
    { id: 'motion_gen', label: 'Motion Generation Model', kind: 'Text → motion (model AI thật)', status: 'not_connected',
      detail: NO_KEY + ' Fallback hiện tại: AIGEN Procedural Generator (bảng tư thế, ghi rõ procedural).' },
    { id: 'motion_retarget', label: 'Motion Retargeting Model', kind: 'Retarget motion bằng model AI', status: 'not_supported',
      detail: 'Chưa kết nối model retarget AI — retarget hiện dùng solver local (SOLVE.solve) khi có đủ 2 rig.' },
    { id: 'motion_cleanup', label: 'Motion Cleanup Model', kind: 'Làm sạch motion bằng model AI', status: 'not_supported',
      detail: 'Chưa kết nối — cleanup hiện dùng thuật toán local (Hampel despike + làm mượt + physics correction).' },
  ];
  const STATUS_VI = { not_connected: 'Chưa kết nối', not_supported: 'Chưa hỗ trợ', connected: 'Đã kết nối', error: 'Lỗi' };
  function listAdapters() {
    return ADAPTERS.map(a => ({ id: a.id, label: a.label, kind: a.kind, status: a.status, statusVi: STATUS_VI[a.status], detail: a.detail }));
  }
  function statusOf(id) {
    const a = ADAPTERS.find(x => x.id === id);
    if (!a) return { ok: false, missing: ['không có adapter "' + id + '"'] };
    return { ok: true, id: a.id, label: a.label, status: a.status, statusVi: STATUS_VI[a.status], detail: a.detail };
  }
  function connectedCount() { return ADAPTERS.filter(a => a.status === 'connected').length; }
  // Yêu cầu AI thật: luôn từ chối trung thực kèm fallback. KHÔNG gọi mạng.
  function request(id, payload) {
    const s = statusOf(id);
    if (!s.ok) return s;
    return { ok: false, id, label: s.label, status: s.status, statusVi: s.statusVi,
      error: s.label + ': ' + s.statusVi + ' — ' + s.detail,
      fallback: 'Dùng bản procedural/local thay thế (ghi rõ procedural), hoặc chờ kết nối key/model thật.' };
  }
  // Định tuyến text→motion: motion_gen chưa kết nối → procedural, ghi rõ.
  function routeTextToMotion(text) {
    const m = statusOf('motion_gen');
    return { via: 'procedural', adapter: 'motion_gen', adapterStatus: m.status, adapterStatusVi: m.statusVi,
      reason: 'Motion Generation Model: ' + m.statusVi + ' — dùng AIGEN Procedural Generator (bảng tư thế) thay thế.',
      prompt: text || '' };
  }
  function selfCheck() {
    const checks = [];
    const row = (name, cond, value, detail) => checks.push({ name, st: cond ? 'PASS' : 'FAIL', value: String(value), detail: detail || '' });
    const list = listAdapters();
    row('0 · Đủ 6 adapter Part 10.4, không adapter nào báo "đã kết nối" khi chưa có key',
      list.length === 6 && connectedCount() === 0, list.length + ' adapter · đã kết nối: ' + connectedCount());
    for (const a of list) {
      const r = request(a.id, { prompt: 'test' });
      row('1 · request(' + a.id + ') trả ok:false + lý do, KHÔNG giả vờ xử lý',
        r.ok === false && /chưa/i.test(r.error || '') && !!r.fallback, a.statusVi + ' · ' + (r.error || '').slice(0, 60) + '…');
    }
    const rt = routeTextToMotion('sword attack');
    row('2 · routeTextToMotion → via procedural + ghi rõ adapter chưa kết nối',
      rt.via === 'procedural' && rt.adapterStatus !== 'connected', 'via=' + rt.via + ' · motion_gen=' + rt.adapterStatusVi);
    const pass = checks.filter(c => c.st === 'PASS').length, fail = checks.filter(c => c.st === 'FAIL').length;
    return { pass, fail, info: 0, checks };
  }
  return { ADAPTERS, STATUS_VI, listAdapters, statusOf, connectedCount, request, routeTextToMotion, selfCheck };
})();
if (typeof window !== 'undefined' && window.BVHAPP) window.BVHAPP.AI_PROVIDER = AIPROVIDER;
