# INTEGRATION-R — Mở rộng chia bộ phận thành 5 loại: Đầu / Cổ / Tay / Chân / Thân (vòng v8, Đội R)

- Base: cây v7 đã đẩy + vòng import v8 (build gốc `bvh.html` md5 `2526b6a7…`, 802 hàng — 763 PASS / 9 WARN / 0 FAIL / 30 INFO; probe đợt 1 Skeleton AI đang chạy song song).
- File sửa: **chỉ** `src/22_parts.js` + `src/23_ui_parts.js`. Không sửa `11_tests.js`, `42_aifix.js`, `17_adv.js`, repo, cây v6/v7. Không chạy `build.py` trong thư mục chung; build thử trong `~/workspace/.shot-v8/R-build/` (md5 `fd58c25b…` sau fix cuối).
- **KHÔNG đẩy GitHub.** Kiểm cú pháp: `node --check src/22_parts.js` OK, `node --check src/23_ui_parts.js` OK.
- Lưu ý về build chung: trong lúc làm, `v8-import/bvh.html` đổi md5 `2526b6a7…` → `1ab67ad7…` (mtime 2026-12-04 05:45:33 UTC) — **không phải do Đội R chạy build** (Đội R chỉ build trong `R-build/`); bản đó chứa code 22 của Đội R (sửa xong 05:45:14) + nút `bCapQuick` của Đội L, nhưng **chưa có** code 23 (sửa xong 05:46:22). Điều phối viên vẫn cần build lại sau khi áp dụng vòng này.

## 1. Bảng TRƯỚC — phân vùng v6 trên hòa thượng mẫu (đo thật, build gốc)

Nhân vật: `assets/hoathuong2.glb`, 1 mesh Body, **33 khớp, 14.948 đỉnh, 14.500 tam giác**, cao 1,998 m, bbox x ±0,893 / y 0–1,998 / z −0,394…+0,394. Clip: Idle, Run, ToanPhongCuoc_FBX, Walk. 0 pageerror.

| Vùng v6 | Đỉnh | % | Xương |
|---|---|---|---|
| Đầu | 2.675 | 17,9% | 3 (Neck, Head, HeadTop_End) |
| Thân | 2.904 | 19,4% | 4 (Hips, Spine, Spine1, Spine2) |
| Tay trái | 2.983 | 20,0% | 8 |
| Tay phải | 2.960 | 19,8% | 8 |
| Chân trái | 2.377 | 15,9% | 5 |
| Chân phải | 1.049 | 7,0% | 5 |
| Phụ kiện | 0 | 0% | 0 |
| **Tổng** | **14.948** | 100% | **33** |

`PARTS.leaks` v6: **374 đỉnh** — Chân trái ↔ Chân phải 334 (đùi trái ← đùi phải 270 là vạt áo choàng gắn lệch, đã biết từ v7), Tay ← Chân 40. Hai lệch đã biết từ trước: chân trái/phải 15,9% / 7,0% (WARN v6), rò 374 đỉnh (WARN v6).

## 2. Bảng map vùng v6 → vùng con mới

| Vùng v6 | Vùng con mới | Xương (hòa thượng) |
|---|---|---|
| Đầu | Mặt | Head, HeadTop_End (2) |
| Đầu | Tóc / Râu / Mũ | 0 xương — chỉ theo tên xương/mesh |
| Đầu | Trước cổ / Gáy | Neck (1, dùng chung 2 vùng) |
| Thân | Ngực | Spine1, Spine2 (2) |
| Thân | Bụng | Spine (1) |
| Thân | Lưng | 0 xương riêng — dùng chung Spine+Spine1+Spine2 |
| Thân | Hông | Hips (1) |
| Tay trái | Vai / Cánh tay / Cẳng tay / Bàn tay / Ngón | LeftShoulder / LeftArm / LeftForeArm / LeftHand / Index1–4 (1/1/1/1/4) |
| Tay phải | như trái | RightShoulder / RightArm / RightForeArm / RightHand / Index1–4 |
| Chân trái | Đùi / Cẳng chân / Bàn chân / Ngón chân | LeftUpLeg / LeftLeg / LeftFoot / LeftToeBase+LeftToe_End (1/1/1/2) |
| Chân phải | như trái | RightUpLeg / RightLeg / RightFoot / RightToeBase+RightToe_End |
| Phụ kiện | (không có vùng con — ngoài 5 loại) | — |

Tổng 28 vùng con. Mọi vùng con có đúng 1 vùng cha v6; tổng đỉnh các vùng con của 1 vùng v6 = đúng số đỉnh vùng v6 đó (kiểm bằng probe, mục 7).

## 3. Công thức phân vùng con từng loại

**Xương → vùng con** (`PARTS.subClassify`, cache theo `_partVer` của v6 nên đổi gán tay là tính lại):
1. Theo vai trò `SK.roles` (head→Mặt, neck→Trước cổ, hips→Hông, spine→Bụng, chest→Ngực, shoulder/upperarm/lowerarm/hand→Vai/Cánh tay/Cẳng tay/Bàn tay, upperleg/lowerleg/foot/toe→Đùi/Cẳng chân/Bàn chân/Ngón chân).
2. Tên tóc/râu/mũ ghi đè vai trò: `/hair|tóc/`, `/beard|goatee|moustache|râu/`, `/hat|helmet|mu|nón/`. Ngón theo tên `/index|middle|ring|pinky|thumb|finger/` + phía từ `SK.sideOf` (không có phía thì lấy phía của xương cha).
3. Lan xuống xương con: con của chi/bàn tay/đầu kế thừa vùng con của cha (Index2–4 ← Index1 → Ngón; Toe_End ← ToeBase → Ngón chân; HeadTop_End ← Head → Mặt). Xương cột sống không vai trò (vd Spine1) chia theo cao độ giữa hông và ngực (dưới giữa → Bụng, trên giữa → Ngực).
4. Rig lạ (không vai trò): đầu — xương thấp nhất → Trước cổ, còn lại → Mặt; tay/chân — chia đoạn theo chuỗi xương dài nhất của nhánh (tay: vai <30%, cánh tay <55%, cẳng tay <80%, bàn tay <92%, ngón ≥92%; chân: đùi <35%, cẳng chân <70%, bàn chân <88%, ngón chân ≥88%).
5. Gán tay v6 lệch vùng cha → về vùng con mặc định của vùng v6 đó.

**Đỉnh → vùng con** (`PARTS.vertexSubs`): xương trội **trong vùng v6 của đỉnh** (xương có weight lớn nhất mà thuộc đúng vùng v6 đó — khớp quy tắc v6, tránh lệch khi 1 đỉnh pha nhiều vùng), rồi hiệu chỉnh hình học cho Đầu/Thân/Cổ:
- **Mũ:** y > đỉnh đầu + 0,005·H (đỉnh đầu = xương đầu cao nhất, trừ xương mũ/tóc). Hòa thượng = **0** (đo thật: không đỉnh nào vượt đỉnh đầu 2,0003 m).
- **Cổ:** dải y [cổ − 0,03·H, đầu]; trước/sau chia theo z của xương cổ. Hòa thượng: **Trước cổ 20 / Gáy 10** (xương cổ không trội ở đỉnh nào nên cổ thuần hình học).
- **Thân:** y < y(Spine) → Hông; còn lại trước/sau chia theo z đường cột sống (nội suy z theo y qua Hips→Spine→Ngực→Cổ): trước + trên ngực → Ngực, trước + dưới ngực → Bụng, sau → Lưng. Hòa thượng: Hông 1.230, Bụng 825, Ngực 524, Lưng 325.
- **Tóc/Râu: CHỈ theo tên xương/mesh — không dùng hình học.** Đã đo và bác bỏ ngưỡng "vỏ ngoài sọ": đầu chibi là hộp bo góc (góc hộp có ρ tới **1,51** so với ellipsoid sọ; cằm trước tới z **+0,30**), nên mọi ngưỡng ρ đều nhận nhầm mặt thành râu/tóc. Hòa thượng trọc → **Tóc = Râu = 0 đỉnh**, báo rõ, không bịa.
- **Tay/Chân:** giữ nguyên xương trội (không hiệu chỉnh thêm): vai/cánh tay/cẳng tay/bàn tay/ngón và đùi/cẳng chân/bàn chân/ngón chân theo đúng xương trội.
- Phụ kiện giữ nguyên vùng `extra`, không có vùng con.

**Rò weight mức vùng con** (`PARTS.leaksSub`): cấm theo vùng cha (luật `FORBID` v6, giữ ngoại lệ đường giữa) — cùng vùng cha khác vùng con (tay ↔ cẳng tay) là pha trộn bình thường, không tính rò. Tổng rò mức con = đúng tổng rò v6 (374), chỉ chi tiết thêm theo cặp vùng con.

## 4. Bảng tổng hợp 5 loại trên hòa thượng (UI `#ptSubSum`, cập nhật sau mỗi lần phân vùng/sửa weight)

| Loại | Đỉnh | Xương (riêng) | Đỉnh rò | Trạng thái |
|---|---|---|---|---|
| Đầu | 2.645 | 2 | 0 | OK |
| Cổ | 30 | 1 | 0 | OK |
| Tay | 5.943 | 16 | 40 | WARN |
| Chân | 3.426 | 10 | 345 | WARN |
| Thân | 2.904 | 4 | 0 | OK |
| Phụ kiện (ngoài 5 loại) | 0 | 0 | — | — |
| **Tổng** | **14.948** | **33** | **374** | |

Chi tiết từng vùng con (đỉnh / xương / pha trộn mix>0,2), đo bằng `PARTS.subStats`:

| Vùng con | Đỉnh | Xương | | Vùng con | Đỉnh | Xương |
|---|---|---|---|---|---|---|
| Mặt | 2.645 | 2 | | Đùi trái / phải | 1.984 / 683 | 1 / 1 |
| Tóc / Râu / Mũ | 0 / 0 / 0 | 0 | | Cẳng chân trái / phải | 190 / 76 | 1 / 1 |
| Trước cổ / Gáy | 20 / 10 | 1 / 0* | | Bàn chân trái / phải | 113 / 113 | 1 / 1 |
| Vai trái / phải | 1.088 / 996 | 1 / 1 | | Ngón chân trái / phải | 90 / 177 | 2 / 2 |
| Cánh tay trái / phải | 199 / 63 | 1 / 1 | | Ngực / Bụng / Lưng / Hông | 524 / 825 / 325 / 1.230 | 2 / 1 / 0* / 1 |
| Cẳng tay trái / phải | 973 / 1.213 | 1 / 1 | | | | |
| Bàn tay trái / phải | 239 / 212 | 1 / 1 | | | | |
| Ngón tay trái / phải | 484 / 476 | 4 / 4 | | | | |

\* Gáy và Lưng dùng chung xương với Trước cổ / Ngực+Bụng nên cột xương = 0 (xương tính cho vùng chính, tránh đếm đôi; tổng xương 5 loại vẫn = 33).

Rò theo cặp vùng con (top): Đùi trái ← Đùi phải **270**, Đùi phải ← Đùi trái 31, Cẳng chân phải ← Cẳng chân trái 17, Vai phải ← Đùi phải 19, Vai trái ← Đùi trái 21, còn lại ≤ 6/cặp. Lệch đùi trái/phải (1.984 / 683) và rò 270 đỉnh là vạt áo choàng gắn lệch về chân trái — đã biết từ v6, không phải do vòng này gây ra.

## 5. Tính năng — làm được tới đâu + giới hạn trung thực

API mới trong `PARTS` (22): `TYPES/TYPE_NAME/SUB/SUB_PARENT/SUB_TYPE/SUB_NAME/SUB_COL`, `subClassify/subPartsOf/subJointSet`, `vertexSubs`, `subStats/subBoxes`, `leaksSub/fixLeaksSub`, `typeSummary`, `subActivity`, `subWeightStats`, `filterPaintVerts`, `applySub/setSubHidden/isolateSub`, `mirrorPart/mirrorSubWeights/mirrorSubRest`, `exportBVHSub/exportGLBSub`. `jointsIn` mở rộng nhận thêm vùng con + loại `neck` (giữ nguyên nghĩa v6 của `head`/`torso`/`arm`/`leg`).

| Tính năng | Trạng thái | Ghi chú đo được |
|---|---|---|
| Hiện/ẩn từng vùng con (toggle) | ✅ Làm được | Mức khớp (renderer tô/ẩn theo khớp trội). Vùng có khớp riêng ẩn đúng. |
| Cô lập 1 vùng con (◎) + bỏ cô lập | ✅ Làm được | `#ptAll` hiện tất cả; đã kiểm không ẩn lại sau đó (mục 7). |
| Tô màu riêng từng vùng con | ✅ Làm được | 28 màu (cùng họ màu với vùng cha); bật `#ptSubColor`. Đo: đổi màu 4,44% điểm ảnh ở 1280×900 (ngưỡng test v6 là 2%). |
| Animation riêng: ghép clip theo vùng con | ✅ Làm được | `mix` với `['arm_fingers_L']`: ngón trái khớp clip B sai số 0,0; bàn tay/đùi/mặt giữ clip A sai số 0,0. Nút UI `#ptSubMix` + `#ptSubFreeze`. |
| Chép trái↔phải theo vùng con (anim) | ✅ Làm được | `mirrorPart` + nút `#ptSubMirA`; tay phải = tay trái soi gương, sai số 9,4e-9. |
| Weight riêng: xem weight trong vùng | ✅ Làm được | Nút `#ptSubWeight`: liệt kê xương ảnh hưởng (Σ/TB/số đỉnh, đánh dấu ✗ xương ngoài vùng). Vd Đùi trái: LeftUpLeg Σ1588,1 TB 0,80 · Hips Σ314,5 (vạt áo) · RightUpLeg Σ49,8 ✗. |
| Weight riêng: gỡ rò trong vùng | ✅ Làm được | `#ptSubFixLeak` = `fixLeaksSub` (chỉ đỉnh trong vùng). Tiêm 20 đỉnh rò vào Đùi trái: 374→394, gỡ xong còn 104 (đúng số rò ngoài vùng, không động vùng khác). Lưu ý: `fixLeaksSub` mặc định thr=0,0 (như `fixLeaks` v6) nên gỡ cả rò nhỏ ≤0,02 mà `leaksSub` (thr=0,02) không đếm — lần gỡ đó báo 573 đỉnh. |
| Weight riêng: lọc cọ vẽ theo vùng | ⚠️ Chưa nối live | `PARTS.filterPaintVerts(sc, sub, verts)` đã sẵn sàng, nhưng cọ live `TOOLS.paint` chạy trong IIFE của `13_ui_rig.js` (không phải file Đội R) — cần điều phối viên nối 1 dòng hook ở đó. UI có checkbox `#ptSubPaintOnly` chỉ ghi nhớ lựa chọn + ghi rõ giới hạn này. |
| Xuất riêng BVH theo vùng con | ✅ Làm được | `exportBVHSub` dùng `BVH.write` với tập khớp con (gốc = khớp cao nhất của vùng). Vd Bàn tay trái: 1 khớp, parse lại được 2 khớp (LeftHand + LeftHand_End), 39 frame. Vùng không xương (Tóc) trả lỗi rõ ràng, không crash. |
| Xuất riêng GLB theo vùng con | ✅ Làm được | `exportGLBSub` dựng scene con (khớp cha gần nhất làm gốc, tư thế nghỉ giữ nguyên theo world; chỉ đỉnh + tam giác trọn trong vùng; weight khớp ngoài vùng bị bỏ + chuẩn hoá lại; animation chỉ track của vùng). Vd Đùi trái: 1 khớp, 1.984 đỉnh, 1.645 tris (bỏ 12.855 tris dính 2 vùng), parse lại `GLTF.parse` được đúng 1 khớp/1.984 đỉnh/1.645 tris/4 clip, tổng weight sai số 0. Ngực: 2 khớp, 524 đỉnh, 343 tris, parse lại đúng. |
| Kiểm rò weight chéo vùng (mức con) | ✅ Làm được | `leaksSub` + nút `#ptSubLeak`: chi tiết theo cặp vùng con (mục 4). |
| Gương theo vùng con (vị trí + weight) | ✅ Làm được | Weight: `mirrorSubWeights` — Ngón trái→phải chép 467/484 đỉnh (trượt 17 do áo/vạt không đối xứng). Vị trí nghỉ: `mirrorSubRest` — dời 4 khớp ngón, vị trí đích khớp điểm soi gương sai số tối đa 4,2e-8 (chỉ tịnh tiến, giữ xoay cục bộ — ghi rõ trên nút). Nút UI `#ptSubMirW/#ptSubMirWR/#ptSubMirRest`. |
| Bảng tổng hợp 5 loại | ✅ Làm được | `#ptSubSum` (đỉnh/xương/rò/trạng thái) + `#ptSubStats` (bảng 28 vùng con), cập nhật sau mỗi thao tác qua `renderSub()`. |

**Giới hạn renderer (trung thực, không sửa được trong 2 file này):** tô màu/ẩn/cô lập chạy ở **mức khớp** (shader dùng màu/alpha của khớp trội) — vì vậy **Gáy và Lưng không ẩn được đỉnh** (không có khớp riêng; ẩn Gáy/Lưng chỉ tô khung bao, không ẩn mesh). Các vùng còn lại ẩn đúng. Tóc/Râu/Mũ = 0 đỉnh trên hòa thượng là kết quả đo, không phải lỗi (mesh liền khối, không có xương/mesh tên tóc/râu/mũ; xem mục 3).

**Không đổi hành vi v6:** `PARTS.leaks/fixLeaks/stats/vertexParts/classify/apply/mix/freeze/amplify/smooth/mirrorSide/activity` giữ nguyên chữ ký + kết quả (nhóm P đo lại mục 7). `jointsIn(['head'])` vẫn = 3 khớp (gồm cổ), `['arm']` = 16.

## 6. Kiểm chứng bằng trình duyệt thật (Playwright, Chromium 1255 + `--enable-unsafe-swiftshader`)

Bản build thử `R-build/bvh.html` (md5 `fd58c25b…`). Lưu ý môi trường: VM quá tải vì nhiều đội chạy Chrome song song (load 9–40) nên tab hay chết giữa chừng; đã dùng mẹo thu canvas về 2px khi tính toán nặng (chỉ cho bước logic — test viewport được đo lại ở canvas bình thường) và tạm dừng animation.

| Kiểm tra | Kết quả |
|---|---|
| Tổng đỉnh vùng con = tổng đỉnh mesh | 14.948 = 14.948; tổng theo vùng cha = đúng số v6 từng vùng (Đầu 2.675, Thân 2.904, Tay T/P 2.983/2.960, Chân T/P 2.377/1.049) |
| Bảng tổng hợp 5 loại | Đầu 2645/2/0 OK · Cổ 30/1/0 OK · Tay 5943/16/40 WARN · Chân 3426/10/345 WARN · Thân 2904/4/0 OK (khớp mục 4) |
| Rò mức con vs mức v6 | 374 = 374; theo cặp xem mục 4 |
| Ghép clip theo vùng con (ngón trái) | Ngón trái khớp clip B: 0,0 · Bàn tay/Đùi/Mặt giữ clip A: 0,0 |
| Gương anim (bàn tay trái→phải) | 1 khớp, sai số 9,4e-9 |
| Gương weight (ngón trái→phải) | Chép 467/484 đỉnh, trượt 17 |
| Gương vị trí nghỉ (ngón trái→phải) | Dời 4 khớp, sai số tối đa 4,2e-8 |
| Xuất BVH vùng con (bàn tay trái) | 1 khớp, parse lại 2 khớp + 39 frame |
| Xuất GLB vùng con (đùi trái / ngực) | 1.984 đỉnh/1.645 tris và 524 đỉnh/343 tris, parse lại đúng số khớp/đỉnh/tris/clip, tổng weight sai số 0 |
| Xuất vùng rỗng (tóc) | Trả lỗi "Vùng con không có xương: Tóc", không crash |
| Tiêm rò → gỡ trong vùng | 374 → 394 → gỡ xong 104 (đúng số rò ngoài vùng) |
| Tương thích `jointsIn` v6 | arm 16, head 3, leg_L 5 (giữ nguyên) |
| Nhóm P (nhóm kiểm thử v6) | 14 PASS / 2 WARN / 1 FAIL ở viewport 800×600 — FAIL duy nhất là test tô màu (1,5% < 2%). **Đo lại ở 1280×900 (điều kiện v7): v6 4,82% PASS, màu vùng con 4,44% PASS** → FAIL đó là nhạy cỡ viewport của probe, không phải hồi quy. 2 WARN là 2 mục đã WARN từ trước (lệch chân vạt áo, rò 374 đỉnh). |
| UI vùng con | Bảng 5 loại 7 hàng, select 28 vùng, 28 chip; nút Kiểm rò/Xem weight/Thống kê vùng con đều ra số đúng (vd Đùi trái rò 270 đỉnh; weight LeftUpLeg Σ1588,1) |
| Cô lập ngón tay trái (ảnh) | Chỉ còn cụm đỉnh ngón tay + khung bao vùng; `_subHidden` = 27 vùng, alpha ngón = 1, alpha đầu = 0 |
| Hiện tất cả sau cô lập | mode về `v6`, alpha đầu/ngón = 1, `_subHidden` rỗng, `chips()` không ẩn lại (bug tìm được trong lúc kiểm đã sửa: `apply()` trước đây không đặt `_partMode`) |
| Pageerror / console-error | 0 trong mọi lần chạy verify chính (R-verify2/3/4, R-colortest, R-modefix) |
| Toàn bộ kiểm thử (nút `#bTests`, 1280×900, bản build thử) | **883 hàng — 836 PASS / 9 WARN / 30 INFO / 8 FAIL, 0 pageerror.** Baseline cũ: 802 hàng — 763 PASS / 9 WARN / 0 FAIL / 30 INFO (cây cũ, chưa có các nhóm mới AN/AO/AR… nên tổng hàng tăng 81). **Nhóm P (module Đội R): 15 PASS / 2 WARN / 0 FAIL** (2 WARN là 2 mục đã WARN từ trước: lệch chân vạt áo, rò 374 đỉnh). 9 WARN toàn suite đều là mục đã biết (G rung clip walk ×2, P ×2, O ×2, H dwarf, Q ngón tay Mixamo, AB rung tay). **8 FAIL đều ở module khác, không gọi code mới của Đội R** (đã kiểm bằng grep `PARTS.`): X đánh dấu khớp lỗi (lệch NaN px, 11_tests/capture), Z vung tay loco 17° (20_arms), AB "không đổi weight ngoài vùng râu" 2/3 đỉnh đối chứng (44_monkfix — chỉ dùng API v6 `leaks/fixLeaks/stats/partsOf` mà vòng này không sửa; chính code test đó ghi chú ngưỡng 0,8 đã mong manh), AH tay nắm xoay 19,1° thay vì 45° (54_ikfk3), AJ rig AI + RIGCHECK "commit lỗi" (56_skelai). 3 trong 8 FAIL là hàng TỔNG (rollup) của Z/AH/AJ nên lỗi gốc chỉ có 5. Kết luận: **không có FAIL mới nào do vòng R gây ra; PASS cũ không tụt** (nhóm P 15/15 PASS, WARN/INFO giữ nguyên 9/30).

### Ảnh đối chiếu (viewport, hòa thượng, mặt trước)

- Mặc định: `~/workspace/.shot-v8/R-sub-default.png` — nhân vật đầy đủ, có texture.
- Tô màu theo vùng con: `~/workspace/.shot-v8/R-sub-color.png` — đầu vàng, thân xanh lá, tay xanh dương/cam nhiều sắc độ, chân tím/hồng (28 màu).
- Cô lập ngón tay trái: `~/workspace/.shot-v8/R-sub-isolate-fingers.png` — chỉ còn cụm đỉnh ngón tay trái + khung bao trắng của vùng.

## 7. Lỗi còn lại / việc chưa làm

1. **Cọ vẽ weight chưa lọc theo vùng con live** (mục 5) — cần 1 dòng hook ở `13_ui_rig.js` (không phải file Đội R): trong `TOOLS.paint.down`, lọc `L`/`LM` qua `PARTS.filterPaintVerts(sc, sc._paintSubFilter, …)` khi cờ bật.
2. **Ẩn/cô lập Gáy và Lưng không ẩn được đỉnh** — giới hạn mức khớp của renderer (mục 5); muốn ẩn đúng cần attribute đỉnh riêng, phải sửa `08_render.js` (ngoài phạm vi).
3. **Tóc/Râu hình học** — không tách được trên mesh liền khối (mục 3); chỉ hoạt động khi rig có xương/mesh tên tóc/râu/mũ.
4. **Xuất GLB vùng con bỏ tam giác dính 2 vùng** (đùi trái bỏ 12.855/14.500 tris) — mép vùng có thể hở răng cưa; weight biên đã chuẩn hoá lại, tổng weight sai số 0.
5. **Rò 374 đỉnh + lệch chân vạt áo** — tồn từ v6, không phải do vòng này; đội T dùng `PARTS.leaks` (không đổi) để sửa.
6. **Toàn bộ kiểm thử có 8 FAIL nhưng không cái nào do vòng R** — xem hàng cuối bảng mục 6: 5 lỗi gốc ở nhóm X/Z/AB/AH/AJ (module khác, không gọi API mới); nhóm P của vòng này 15 PASS / 2 WARN / 0 FAIL. Điều phối viên chạy lại sau khi build chung; nếu các FAIL X/Z/AB/AH/AJ còn đó thì thuộc về đội sở hữu module đó, không phải Đội R.

## Phụ lục — file làm việc

- Sửa: `~/workspace/Bvh/v8-import/src/22_parts.js`, `~/workspace/Bvh/v8-import/src/23_ui_parts.js`
- Probe: `~/workspace/.shot-v8/R-baseline.js`, `R-calib.js`, `R-calib2.js`, `R-debug.js`, `R-verify.js`, `R-verify2.js`, `R-verify3.js`, `R-verify4a.js`, `R-verify4b.js`, `R-colortest.js`, `R-modefix.js`, `R-tests.js`, `R-smoke.js`
- Số liệu JSON: `~/workspace/.shot-v8/R-baseline.json`, `R-calib.json`, `R-calib2.json`, `R-verify4a.json`, `R-verify4b.json`
- Ảnh: `~/workspace/.shot-v8/R-sub-default.png`, `R-sub-color.png`, `R-sub-isolate-fingers.png`
- Build thử: `~/workspace/.shot-v8/R-build/bvh.html` (md5 `fd58c25b…`)
