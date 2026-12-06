# 07 · Auto Rigging Pipeline — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #7 (mới viết; engine đã có ở 96/34/56/46).
- **Quy tắc trung thực:** engine auto-rig hiện tại **build rig từ profile, không detect khớp từ mesh**. Cửa duyệt propose → preview → approve là 285/286 (master, chưa build ở vòng này) — hiện AccuRIG auto-rig 1 click, ghi đè trực tiếp.

## 1. Engine đã có (đo thật — audit §6)

| Thành phần | File | Đo được |
|---|---|---|
| AccuRIG core | `96_accurig.js` (1.820 dòng) | `analyzeCharacter` đo thật trên scene; `measureCrease` (nếp gập khuỷu/gối riêng từng nhân vật); profile Mixamo **41/64 xương đúng số**; hierarchy Root→Hips→Spine→Spine1→Chest→Neck; Rig Presets Humanoid/Chibi/Stylized; Weight Painting heat/nearest-bone; Joint Limits theo ROM người thật (MCP 90°/PIP 100°/DIP 80°); Rig Validator **9 nhóm**; Rig Repair; Export GLB/FBX + round-trip |
| Rig check | `34_rigcheck.js` (902 dòng) | Kiểm rig độc lập |
| Skeleton AI | `56_skelai.js` (682 dòng) | Phân tích skeleton |
| AutoGen | `46_autogen.js` (386 dòng) | Tự phát hiện chuỗi chi, tự đặt IK/FK; preset 11 loại + 14 module lắp thêm |
| Control rig v6 | EL4CTEO (blender-skills) | Control rig v6, pole 90° chân / 100° tay, FLOOR_Z, bake 0,0 mm (theo audit tangnhan1) |
| Rigify | `80_rigify.js` + `82/84` | Rigify Generate — **cấm dùng mù**: lệch trung bình 23,7 cm (audit shaolin72) |

## 2. Pipeline (hiện tại — 1 click, chưa có cửa duyệt)

```
Mesh nhập (GLB/FBX)
  → analyzeCharacter (96): đo tỉ lệ mesh, chiều cao, tỉ lệ tay/chân/đầu
  → Chọn profile: Mixamo 41 / 64, Humanoid / Chibi / Stylized
  → Build rig: hierarchy chuẩn + joint limits ROM người thật
  → Weight Painting: heat / nearest-bone
  → Rig Validator 9 nhóm → Rig Repair (nếu lỗi)
  → Export GLB/FBX + round-trip verify
```

**Thiếu (P0 — 285/286 sẽ bổ sung):**

- **(a) Skeleton Detection từ mesh:** tự nhận dạng đầu/cổ/vai/khuỷu/cổ tay/ngón/cột sống/hông/gối/cổ chân/ngón chân trên mesh nhập vào. 96 hiện build rig từ profile, không detect khớp từ mesh — grep `preview|approve|applyPlan|applyRig` trong `96_accurig.js` = **0 hit**.
- **(b) Cửa duyệt bắt buộc:** propose → preview → user duyệt → mới đổi rig thật. **Cấm tự ghi đè rig gốc** — snapshot rig gốc trước khi apply (quy tắc §6).

## 3. Pipeline mục tiêu (sau khi có 285/286)

```
Mesh nhập
  → Skeleton Detection (mới): đề xuất vị trí khớp trên mesh + độ tin cậy từng khớp
  → Propose Rig Plan: profile + khớp đề xuất + weight strategy + cảnh báo
  → Preview: xem rig đề xuất trên mesh (chưa đổi rig thật)
  → User duyệt / chỉnh tay / từ chối ──▶ Snapshot rig gốc
  → Apply: build rig + weight + validate 9 nhóm + repair
  → Verify: round-trip GLB/FBX + RigClaude skeleton suite
```

## 4. Quy tắc an toàn rig (bắt buộc)

- Không ghi đè rig gốc khi chưa có snapshot + user duyệt.
- Khuỷu đúng nếp gập đo được (không dời về tỉ lệ cố định — ví dụ khuỷu v4 33,9% là đo thật, cấm dời).
- Tay: sửa triệt để lỗi tay (QUY TẮC ĐỨNG 2026-12-05): tay ở NGOÀI thân trong mọi tư thế/clip; ngón đúng tỉ lệ (ngón/lòng bàn tay ~1,05 người thật; DIP ≈ 0,67×PIP); không mitten khi cần chưởng/kiếm (rebuild từ cổ tay + 16 xương/tay nếu cần).
- Retarget bắt buộc delta-from-rest + limb-length-aware (rest A-pose / T-pose tùy rig — phải clear pose về tư thế nghỉ trước mọi phép đo).
- Không dùng Rigify Generate mù (lệch 23,7 cm đã đo).

## 5. Tiêu chí chấp nhận

- [ ] Rig build xong qua Rig Validator 9 nhóm (không FAIL chưa xử lý).
- [ ] Round-trip GLB/FBX: đủ khớp, đủ weight, không mất vertex group.
- [ ] Sau khi có 285/286: không có lần apply rig nào mà không qua propose → preview → approve + snapshot.
- [ ] Tay rebuild (nếu có) đạt tỉ lệ ngón/lòng bàn tay + DIP/PIP đúng chuẩn tay thật (doc hand-real-analysis).
