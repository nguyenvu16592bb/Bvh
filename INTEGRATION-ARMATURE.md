# INTEGRATION-ARMATURE — Đội Armature (team 28), vòng v8 repo Bvh

Ngày: 2026-12-04 (user yêu cầu 15:32 — ghi theo giờ giao việc; làm việc buổi sáng 08:42–09:15 +07).
**KHÔNG đẩy GitHub.** Chỉ thêm/sửa file trong `~/workspace/Bvh/v8-import/` + scratch `~/workspace/.shot-v8-arm/`.

## 1 · File thêm / sửa

| File | Thay đổi | Dung lượng |
|---|---|---|
| `src/78_armature.js` | **MỚI** — module `ARMATURE` (803 dòng), expose `window.BVHAPP.ARMATURE` | 58.741 B |
| `src/79_ui_armature.js` | **MỚI** — tab "🦴 Armature" (272 dòng) | 25.779 B |
| `src/32_rigview.js` | **SỬA 1 DÒNG** — thêm `op` vào object `api` export (dòng ~693) | 64.245 B |
| `src/11_tests.js` | **KHÔNG SỬA** — code block nhóm AV ở §6 để điều phối viên nối | — |
| `bvh.html` / `index.html` (cây chung) | **KHÔNG ĐỤNG** (md5 `eef89093…`, build 08:40 của điều phối viên, chưa có ARMATURE) | 5.494.633 B |

**Vì sao sửa 1 dòng `32_rigview.js`:** `RIGVIEW.op` (bọc thao tác + ghi lịch sử hoàn tác) trước đây chỉ dùng nội bộ trong file 32, không có trong `api` export — UI ngoài không bọc được thao tác hàng loạt (áp hồ sơ, đổi tên hàng loạt, nhập JSON…) chung 1 stack hoàn tác. Thêm đúng `op` vào export, không đổi logic nào khác. Nếu điều phối viên không muốn đụng file 32 thì phương án dự phòng là: UI tự gọi từng hàm `RIGVIEW.addBone/deleteBone/…` (đã tự bọc op) — nhưng áp hồ sơ 100 xương sẽ sinh 100 mục lịch sử thay vì 1.

`node --check` OK cả 3 file. Build scratch `~/workspace/.shot-v8-arm/work/bvh.html` md5 `bb93c45073821fbd2525c06bd4489a69` (5.325 KB, 29.687 dòng).

## 2 · Đã làm gì

### 2.1 Thêm xương chi tiết — `ARMATURE.applyProfile(sc, profileId)`
5 hồ sơ, mục tiêu tính **trên khung chuẩn 27 khớp** (SK.CANON — cùng quy ước Skeleton AI: số hồ sơ là mục tiêu, số thực báo đúng số thật):

| Hồ sơ | Thêm vào khung 27 | Tổng trên khung chuẩn | Trên hòa thượng mẫu (33 khớp) |
|---|---|---|---|
| Basic 35 | bả vai ×2, xương cùng, xương ức, xương chậu ×2, gót ×2 (8) | **35** | 33 → **41** |
| Standard 64 | Basic + Spine3 + ngón tay 28 (cái 2 đốt, 4 ngón 3 đốt × 2 tay) | **64** | 33 → **64** |
| Mixamo 65 | ngón tay 28 + xương bàn tay (metacarpal) 10 | **65** | 33 → **65** |
| CMU 31 | bả vai ×2, xương cùng, xương ức (4) | **31** | 33 → **37** |
| Advanced 133 | Standard + ngón chân 30 (5×3 × 2 chân) + bàn tay 10 + sườn 6 + đốt sống phụ 9 + xoắn 6 + mặt 4 + tai 4 | **133** | 33 → **133** |

- **Đặt xương theo hình học mesh thật, không đoán silhouette:** tay theo hướng cẳng tay→bàn tay + cong nghỉ 15°/15°/10° như `RIG.layout` (đội O); độ dài bàn tay hiệu chuẩn từ chuỗi ngón **có sẵn** trong file (hòa thượng: ngón trỏ gốc dài 0,2319 m → ngón giữa mới dài 0,2336 m, khớp nhau); chân theo trục đùi–gối–cổ chân; bàn chân đo bề rộng thật từ điểm mẫu; xương sườn đặt ở bề mặt thân tại cao độ ngực (`torsoHalf` của `RIG.analyze`); đốt sống chèn giữa cha–con bằng `insertBone` riêng (giữ đúng vị trí world của con + chia weight + đổi track clip sang cha mới — đã đo cổ dời 0,0000 mm).
- **Chuyển hồ sơ không mất pose:** chỉ THÊM xương thiếu, không xoá xương nào; khớp cũ không dời (**drift tối đa 0,0000 mm** trên mọi hồ sơ/mẫu, giới hạn 1 mm); clip giữ nguyên số frame + số track. Chuyển sang hồ sơ ít khớp hơn (Advanced → Basic) cũng không xoá — báo rõ "thừa 98 xương so với mục tiêu 35".
- **Xương ngón tay/ngón chân là XƯƠNG ẢO khi mesh không có hình học ngón tách riêng** (ghi rõ trên UI + trong cây xương ⚠ẢO + `node.virtual`): quyết định bằng bộ phát hiện của SKELAI (đếm cụm ngón tách riêng: tay hòa thượng 3%, 2 cụm) với ngón tay, và đo cụm tách riêng tương tự ở bàn chân với ngón chân (SKELAI chỉ đo "bàn chân chìa về trước" nên không dùng làm bằng chứng ngón chân). **Cả xương ngón có sẵn trong file gốc cũng được gắn cờ ảo** (hòa thượng đã có 8 xương ngón trỏ trên bàn tay mitten → Standard: 22 ảo mới + 8 ảo có sẵn = 30). Xương ảo điều khiển/retarget/IK được, weight 0 (không deform mesh), vẫn xuất kèm BVH/GLB/FBX.

### 2.2 Tính năng xương mới — tab "🦴 Armature" (`79_ui_armature.js`)
- Tạo/xoá (nối lại / cả cây con)/tách/gộp/đổi cha/đổi tên/roll/nhân bản gương chuỗi/bù xương đối xứng thiếu — gọi `RIGVIEW.addBone/deleteBone/splitBone/mergeBones/setParent/renameBone/rollJoint/mirrorChain`; thao tác hàng loạt (áp hồ sơ, đổi tên hàng loạt, nhập JSON) bọc bằng `RIGVIEW.op` → **chung 1 stack hoàn tác với tab Rig viewport** (đã kiểm live: 64 → +1 → undo → 64 → redo → 65 → undo → 64 → undo → 33, đúng từng bước).
- Đổi tên hàng loạt (tìm→thay, regex), nhóm xương theo PARTS (Đầu/Thân/Tay/Chân/Phụ kiện) + cây xương có cờ ⚠ẢO.
- Hiển thị: tên xương trên viewport (hook `S.hooks` + `VIEW.project`, mẫu 57), màu theo nhóm PARTS (`PARTS.apply` + `VIEW.opts.partColor`), X-ray (`VIEW.opts.xray`). Chỉ hiện nhãn đốt gốc của ngón (…1 / Thumb2) để khỏi chồng 30 nhãn lên nhau. **Cỡ xương vẽ do renderer cố định** (`VIEW.opts` không có tham số cỡ xương, `08_render.js` thuộc điều phối viên) — mục "cỡ nhãn" chỉ đổi cỡ chữ nhãn, đã ghi rõ trên UI.
- Giới hạn xoay từng xương (`sc.limits` định dạng POSEX `[x0,x1,y0,y1,z0,z1]`), khoá xương (= giới hạn 0°, giữ lại giới hạn cũ để mở khoá), ràng buộc xương (`sc.armatureConstraints`, đánh giá bằng `ADV.evalConstraints`: copyRot/aim/floor/childOf/twist/copyPos), kiểm tra giới hạn trên clip hiện tại (`POSEX.checkClip`).
- Kiểm tra xương: xương dài 0 / trùng tên / gãy >30° lúc nghỉ (trừ ngón tay/chân — cong nghỉ là thiết kế) / đối xứng / uốn 90° toàn thân (`RIG.deformTest`) / uốn 90° từng khớp (`ARMATURE.bendJoint`: khuỷu/gối/vai đều đo đúng 90°).
- Xuất/nhập cây xương JSON (tên, cha, canon, kind, virtual, worldPos, giới hạn) — khứ hồi 0 mới/27 đã có trên ma-nơ-canh.

### 2.3 Xương mới chạy với pipeline
- Xuất rồi đọc lại bằng chính parser của trang (Standard64 + clip ROM 240f): **BVH 80 khớp (rig 64 + End Sites) 312,4 KB · GLB 64 khớp 445,8 KB · FBX 64 khớp 710,7 KB** — đủ khớp, không hỏng file. Trên hòa thượng Advanced 133: BVH 184 khớp (133 + End Sites) 246,4 KB · GLB 133 khớp 1.092,9 KB · FBX 133 khớp 405,8 KB, clip Idle.
- Retarget/IK/FK: xương mới không có vai trò SK nên retarget (`CTRL.retarget` theo 23 vai trò) bỏ qua chúng — pose/clip cũ không đổi (drift 0); xương ngón ảo vẫn nhận được xoay khi retarget qua tay (con của Hand). Bộ test rig `RIGCHECK` chạy trên rig đã áp hồ sơ qua `SKELAI`-style selfCheck (xem §5).

## 3 · Số đo trước / sau (trình duyệt thật, Chromium 1255, `--enable-unsafe-swiftshader`)

Build scratch md5 `bb93c450…` (bản cuối, sau sửa nhãn). 0 pageerror, 0 console error trong mọi lần chạy.

| Đo | Trước | Sau |
|---|---|---|
| Khung chuẩn 27 khớp → 5 hồ sơ | 27 | Basic 35 · Standard 64 · Mixamo 65 · CMU 31 · Advanced 133 (đúng mục tiêu, 0 lỗi) |
| Hòa thượng mẫu (33 khớp, H = 1,998 m) → 5 hồ sơ | 33 | Basic 41 · Standard 64 · Mixamo 65 · CMU 37 · Advanced 133 — drift 0,0000 mm, clip giữ nguyên, 0 lỗi |
| Tripo `walk_tripo.glb` (27 khớp) → Standard | 27 | **64** · drift 0,0000 mm · ảo 28/28 ngón |
| Chibi chưa rig `chibi_chua_rig_A_pose.glb` (0 khớp) → SKELAI AI rig → Standard | 0 | AI rig 27 khớp (hồ sơ Basic 35) → **64** · drift 0,0000 mm · ảo 28 |
| Ngón giữa mới (Middle3) vs ngón trỏ gốc (Index3) — hòa thượng | — | 0,2336 m vs 0,2319 m (hiệu chuẩn đúng) |
| Ngón chân Advanced — hòa thượng | — | Toe1_1 z 0,2035 (trước ToeBase z 0,151) · ngọn z 0,272 · ảo 30/30 |
| Xương sườn trái (Advanced) — hòa thượng | — | [0,4853, 0,954, −0,066] (xem giới hạn §7: mép áo cà sa, không phải lồng ngực thật) |
| Đối xứng Advanced (ma-nơ-canh) | — | lệch tối đa **0,5 mm** (ngưỡng 5 mm) |
| Uốn 90° toàn thân (Advanced) | — | giãn TB 4,7% / tối đa 77,5% |
| Uốn 90° từng khớp | — | khuỷu 90° (đầu mút đi 353,5 mm) · gối 90° · vai 90° |
| Hoàn tác live trên target (qua `RIGVIEW.op`) | — | 64 → 65 → undo → **64** → redo → 65 → undo → 64 → undo → **33** (đúng stack) |

## 4 · Bộ test đầy đủ
- Build scratch **chưa nối AV** (đúng nhiệm vụ — `11_tests.js` không sửa): **981 hàng — 940 PASS / 9 WARN / 2 FAIL / 30 INFO, điểm 99, 0 pageerror** — khớp y hệt baseline đợt 4. 2 FAIL đều nhóm AQ đã biết trước (bàn chân Walk lúc chạm đất L 22,1° / R −23,6° + hàng TỔNG AQ). **0 FAIL mới, 0 PASS tụt.**
- Nhóm AV gọi trực tiếp `ARMATURE.runTests` (đúng code block §6): **19/19 PASS** (14 selfCheck + 1 TỔNG + 3 xuất/đọc lại + 1 hòa thượng mẫu). Sau khi điều phối viên nối §6, kỳ vọng tổng **981 + 19 = 1.000 hàng**.
- `ARMATURE.selfCheck()`: **14/14 PASS**.
- Lưu ý: lần probe `--tests` cuối chạy 663 s (VM quá tải lúc đó; các lần trước ~230 s) — số liệu không đổi giữa các lần.

## 5 · Ảnh đối chiếu (`~/workspace/.shot-v8-arm/`)
- `monk-std-front.png` — hòa thượng Standard 64, chính diện: xương hiện đúng vị trí, nhãn ⚠ẢO ở 2 bàn tay (tay chắp trước bụng).
- `monk-std-side.png` — bên hông: chuỗi cột sống → hông → chân → bàn chân thẳng trục, tay trước bụng.
- `monk-std-hand.png` — cận bàn tay trái (X-ray, pose frame 0 Walk): chuỗi xương ngón xòe từ cổ tay (Thumb1/Thumb2, Pinky1, Index3/Index4), nhãn ⚠ẢO. Tay hòa thượng chắp trong tay áo nên ảnh cận phải dùng X-ray mới thấy xương.
- `tests.png` — bảng bộ test đầy đủ trên build scratch.

## 6 · Code block hàng test nhóm AV (điều phối viên nối vào `src/11_tests.js`)
Nhóm **AV** (AU đã thuộc mocap-sim). Đặt hàm `runAV` cạnh `runAU`, và dòng gọi trong `runAll` ngay sau dòng `runAU`:

```js
  /* ===================== AV · Armature chi tiết (Đội ARMATURE, v8) =====================
     Gọi ARMATURE.runTests (src/78_armature.js): ARMATURE.selfCheck() — 5 hồ sơ đúng
     số mục tiêu trên khung chuẩn 27, chuyển hồ sơ không mất pose (drift 0 mm),
     ngón ảo, chèn đốt sống, giới hạn/khoá/ràng buộc, đổi tên/đối xứng/JSON,
     kiểm tra xương, uốn 90°, snapshot khôi phục (14 hàng + 1 TỔNG); xuất
     BVH/GLB/FBX Standard64 + đọc lại đủ khớp (3 hàng); hòa thượng mẫu áp
     Standard 64 (1 hàng). Tổng 19 hàng, 19/19 PASS trên build scratch. */
  async function runAV(rows) {
    const A = window.BVHAPP;
    if (!A || !A.ARMATURE) { rows.push(row('AV', 'ARMATURE chưa nạp', 'FAIL', '', 'src/78_armature.js chưa có trong build')); return; }
    await A.ARMATURE.runTests(rows, row);
  }
```

```js
    try { await runAV(rows); } catch (e) { rows.push(row('AV', 'Bộ kiểm thử Armature lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

## 7 · Giới hạn còn lại (nói thẳng)
1. **Xương sườn trên nhân vật mặc áo rộng:** vị trí sườn = bề mặt thân tại cao độ ngực (`torsoHalf` của `RIG.analyze`); trên hòa thượng, bề mặt đó là **mép áo cà sa** (ribL x = 0,485 m, H = 2 m), không phải lồng ngực thật — thân thật bị áo che nên không đo được. Xương sườn là xương chi tiết tham chiếu, weight 0, không deform mesh.
2. **Xương ngón là ảo trên mọi nhân vật chibi/mitten** (tay + chân): điều khiển/retarget được nhưng không deform mesh; muốn ngón deform thật cần mesh có ngón tách riêng + gắn lại da (`amBind`).
3. **Cỡ xương vẽ** không chỉnh được từ UI (renderer cố định; `08_render.js` thuộc điều phối viên) — chỉ đổi cỡ nhãn.
4. **Nhãn xương** vẫn chồng nhau phần nào khi 2 bàn tay chắp sát nhau ở zoom toàn thân (đã giảm còn đốt gốc; dùng khi zoom cận mới đọc được hết).
5. **Xuất kèm mesh chưa kiểm riêng:** xuất/đọc lại đã kiểm — BVH (chỉ skeleton theo bản chất writer), GLB (`GLTF.write` mặc định, chưa xác minh riêng mesh có kèm trong file không), FBX với `withMesh: false` (chỉ skeleton). Chưa kiểm FBX `withMesh: true` (xuất kèm mesh) và chưa kiểm nhập lại file đã xuất trên Blender — chỉ đọc lại bằng parser của trang.
6. **Chưa kiểm import lại file đã xuất trên Blender** — chỉ đọc lại bằng parser của trang (BVH/GLTF/FBX.parse).
7. **Chưa kiểm:** điện thoại thật, Chrome cũ Win7, nhân vật có ngón tay thật (không có mẫu), retarget clip có ngón tay nguồn (nguồn chỉ có Walk Mixamo/Tripo).

## 8 · Lỗi đã tìm + sửa trong lúc kiểm (4 lỗi thật, 1 lỗi probe)
1. `G()` đọc `window[n]` — các module khác là `const` top-level, không nằm trên `window` → `SK` undefined. Sửa: indirect eval đọc global lexical scope.
2. Biến cục bộ `G = geo(sc)` trong `applyProfile` che helper `G()` → `G is not a function`. Sửa: đổi tên thành `geoInfo`.
3. `worldRest` chụp lúc đầu, xương mới thêm sau không có trong mảng → crash khi metacarpal tra vị trí ngón vừa thêm. Sửa: `pos()` dùng `worldRest` tươi mỗi lần.
4. **Ngón chân giữa dài 0** (`Toe3_1` trùng đúng vị trí ToeBase do spread = 0) → dời gốc ngón về trước 0,25 × footLen. **CMU sai số học** (27+6=33, cần +4) → bỏ gót khỏi set CMU, còn 31 đúng.
5. **Ngón tay dài sai tỉ lệ** (fallback 0,09·H ngắn hơn ngón trỏ gốc 0,232 m) → hiệu chuẩn `handL` từ chuỗi ngón có sẵn (Index3 = 0,86 × handL).
6. **`RIGVIEW.op` không export** → UI không bọc được thao tác hàng loạt → sửa 1 dòng `32_rigview.js` (xem §1). Lỗi probe (không phải lỗi sản phẩm): hàm `row` trong probe vừa push vừa trả về làm hàng AV nhân đôi 38 thay vì 19; `halfWidthAt` đo bề rộng lát cắt dính tay áo → sườn đặt ở x = 0,64 → đổi sang `torsoHalf` của `RIG.analyze` (còn 0,485 — xem giới hạn 1).

## 9 · Script kiểm + JSON kết quả (`~/workspace/.shot-v8-arm/`)
- `av-probe.js` — probe chính (selfCheck, 5 hồ sơ trên hòa thượng/Tripo/chibi, vị trí xương, xuất/đọc lại, hoàn tác live, bộ test đầy đủ với `--tests`).
- `av-probe-result.json` — JSON kết quả đầy đủ của lần chạy cuối (fatal null, 0 pageerror).
- `av-shots.js`, `av-hand.js` — chụp ảnh đối chiếu (chính diện/bên hông/cận tay X-ray).
- `av-debug.js`, `av-mini.js` — probe chẩn đoán (tên xương monk, xương dài 0, đếm hàng AV).
- `work/` — cây build scratch (build.py + src + assets + samples + bvh.html/index.html md5 `bb93c450…`); **không** ghi đè `bvh.html` chung trong `~/workspace/Bvh/v8-import/`.
