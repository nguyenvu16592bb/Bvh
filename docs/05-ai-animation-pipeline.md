# 05 · AI Animation Pipeline — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #5 (mới viết; pipeline lõi đã có ở 113/107/135/139).
- **Quy tắc trung thực:** pipeline này là **procedural/local** (prompt interpreter + bảng tư thế + key-pose → IK → interpolation). Model AI thật NOT CONNECTED (xem doc 03). Mọi clip sinh ra ghi `via: 'procedural'` trong manifest.

## 1. Sơ đồ pipeline (13 bước — đối chiếu `VIDEOMOCAP.runPipelineFromTake` 13/13 + workflow 18 bước `MOCAPIO.workflow`)

```
[1] Input: prompt text / ảnh / video / BVH / FBX / GLB
        │
[2] Parse & Plan ── AIGEN.parsePrompt (113: 23 loại, regex VI+EN, frames/giây/speed)
        │          → Motion Plan có cấu trúc (loại, hướng, tốc độ, biên độ, frame)
[3] Pose Tables ── AIGEN.TABLES (113: 21/23 loại có bảng tư thế; swimming + climbing
        │          có keys: null, ghi rõ "CHƯA CÓ bảng tư thế")
[4] Key-pose ──── Pose Library 27 preset + 10 hình tay (153/151: DIP ≈ 0,67×PIP)
        │          AutoPose 149/150 (tư thế → keyframe)
[5] Solve IK/FK ─ SOLVE.solve (07) + IK/FK v9 (70–93) + control rig v6 (EL4CTEO)
        │          Retarget v2 khi đổi rig (98/107: delta-from-rest, limb-length-aware)
[6] Interpolate ─ TIMELINE blend/crossfade (103: blendPoses/blendClips/crossfadeClips,
        │          smoothstep) + AnimEdit loop (155: blend / blend+snap)
[7] Physics ──── physicsCorrect (113) + COM/balance (98) + secondary spring/verlet (111)
        │          [PHÂN TÍCH GẦN ĐÚNG — không mô phỏng vật lý thật, không collision solver]
[8] Cleanup ──── MOCAPEDIT detect 12 loại lỗi (137) + CLEANUP2 bọc an toàn (177/178,
        │          strength/confidence) + despike Hampel + làm mượt
[9] Repair ───── QAREPAIR (129: repairFrameRange/Jitter/Rotation/Trajectory/Loop/
        │          FootSliding/Ground/Balance + undo trả đúng clip gốc + retest)
[10] QA ──────── RigClaude 730 luật (127 + testlab 201/202: multi-pass 1/3/5/10/20,
        │          history 50 run, NOT TESTED ≠ PASS) + QA capture/video (123/131)
[11] Compare ─── Motion Comparison / Frame Analyzer (301/302, master — PENDING)
        │          Tạm dùng: QAREPAIR retest + QACAP contact sheet
[12] Export ──── EXPORTX (109) + EXPORTPRESET (305/306): FBX/GLB/glTF/BVH/JSON
        │          + validation preset + JSON motion metadata
[13] Verify ──── EXPORTX.verifyFile (đọc lại) + Blender reimport + Three.js QA (171/172)
```

## 2. Input → Output (từng nguồn)

| Nguồn | Entry | Output | Ghi chú trung thực |
|---|---|---|---|
| Text prompt | `AIGEN.generateFromPrompt()` (113) | Clip procedural | 23 loại; thiếu 6/20 Prompt-to-* (Cast Skill, Interaction, Emote, Cinematic, Pose, Sequence, Animation/Motion generic) — xem audit §3 |
| Video / webcam | `VIDEOMOCAP` (135) + `107_mocap.js` MediaPipe | Clip 3D | 2D không có độ sâu 3D chính xác; ngón tay overlay tĩnh; action recognition 28 loại (163/164) chưa có |
| Ảnh (chuỗi) | `135:91` validateImageSequence (≥2 ảnh) | Chuỗi pose → animation | Ước lượng pose từ **1 ảnh** là mới (299/300, chưa build) |
| BVH / FBX / GLB | `04` / `05` / `03` parse | Scene + clip | FBX parse hardcode fps 30 (lỗi T17, chờ merge) |
| Pose preset | `POSELIB` (153) 27 preset | Keyframe tư thế | Có sẵn, dùng lại |

## 3. Định dạng trung gian (data contract)

- **Scene:** `CORE.createScene` (117) — nodes/joints/meshes/anims; `S` = state toàn cục (`A.S`).
- **Clip:** `{ name, fps, n, tracks: Map<nodeIdx, {r: Float32Array, t, s}> }`.
- **Motion Plan:** `{ type, direction, speed, frames, intensity, ... }` (113) — ghi `via: 'procedural'`.
- **Motion metadata (xuất kèm):** `carong-motion-metadata` v1 (305 `buildMotionMetadata`): preset, target, skeleton, clips (fps/frames/duration/root motion), fpsFix status. Không chứa key.
- **Combat metadata:** schema riêng JSON kèm clip (291/292, master — PENDING): Animation ID, duration, startup/active/recovery frames, root motion, hitbox, weapon trail, event, combo next, cancel window, damage timing. **Không nhét event tùy chỉnh vào FBX** (FBX/GLB không tự hỗ trợ).

## 4. Tham số generation (hiện có vs thiếu)

- **Có (113):** loại (23), tốc độ (fast/normal/slow), frames/giây (regex), seed (variation 293/294).
- **Thiếu (audit §3):** character, skeleton, start/end pose, root motion, intensity, smoothness, realism, exaggeration, physics level, variations, random seed (chuẩn), model, output format; phân tích ngữ nghĩa nâng cao (chủ thể/hành động/hướng/tốc độ/biên độ/trọng tâm/điểm tiếp xúc/giai đoạn/tư thế đầu-cuối/quy tắc vật lý/điều kiện kết thúc). Phần thiếu này master định nghĩa interface, không build lại engine 113; aigen (241+) claim nhưng chưa giao code.

## 5. Lỗi thường gặp + cách xử lý (nối doc 14)

| Triệu chứng | Nguyên nhân đã biết | Xử lý |
|---|---|---|
| Clip phát sai tốc độ sau xuất FBX | T17: TimeMode cố định 30 fps | Chờ merge fix 05 videomocap; tạm ghi WARN ở preset (305) |
| Chân trượt / chìm sàn | Root motion / foot-lock | `129` repair FootSliding/Ground + `90_footlock` |
| Khớp lật / rung | Flip quaternion / nhiễu | `129` repair Rotation/Jitter + despike Hampel |
| Clip nối bị giật | Seam > 3° | Crossfade trước khi nối (`103`, `exportSequence` đo seamDeg) |
| Tay mitten / ngón bất động | Rig gốc không có xương ngón | Không sửa bằng pipeline — cần rebuild tay (handfix) hoặc rig khác |
| Idle đứng tấn thay vì đứng thở | Preset Idle cũ | User đã đính chính: Idle = đứng thở (MEMORY.md 2026-12-02) — dùng clip Idle đúng |

## 6. Tiêu chí chấp nhận

- [ ] Clip sinh ra có manifest ghi đúng `via`, loại, fps, số frame, seed (nếu có).
- [ ] Clip qua QA (730 luật / testlab) trước khi xuất; CRITICAL chưa phê duyệt thì không xuất (quy tắc testlab).
- [ ] Xuất + đọc lại được (verifyFile) với đúng số khớp/clip/frame.
- [ ] Không clip nào được ghi nhãn "mocap"/"AI model" khi thực chất là procedural.
