# INTEGRATION-BVH-LEARN — Đội BVH + Học Rigify (team 30), vòng v8 repo Bvh

Ngày 2026-12-04 ~15:50–16:10 +07. **KHÔNG đẩy GitHub.** Chỉ tạo 4 file src mới +
file này; không sửa file chung nào, không sửa file cấm (57/58/59/08/75/78/79/80/81),
không sửa `src/11_tests.js` — hàng test nhóm AX + AY ở §6 để điều phối viên nối.

## 1 · File thêm/sửa

| File | Dòng/Byte | Nội dung |
|---|---|---|
| `src/82_bvhexport.js` (mới, md5 `0d0ff11c…`) | 13.264 B | API `BVHEXPORT2` (expose `window.BVHAPP.BVHEXPORT2`): 2 profile Mixamo/Tripo + cài đặt riêng, xem trước cây xương đích, xuất 1 file / hàng loạt / cả 2 đích, lịch sử riêng, `selfCheck()` + `runTests()` (nhóm AX) |
| `src/83_ui_bvhexport.js` (mới, md5 `57d23d10…`) | 17.590 B | Tab "📄 BVH Mixamo/Tripo" (pane `p-bvhx2`, id `bx2*`) |
| `src/84_rigify_learn.js` (mới, md5 `168b7465…`) | 36.692 B | API `RIGIFYLEARN` (expose `window.BVHAPP.RIGIFYLEARN`): 7 mục học L2–L8, 8 rig types, tiến độ localStorage, meta-rig (preset/từ scene/4 chân/từ đầu), kiểm lỗi thực hành, thư viện pose, pose → keyframe clip, `selfCheck()` + `runTests()` (nhóm AY) |
| `src/85_ui_rigify_learn.js` (mới, md5 `efa5d1ce…`) | 38.539 B | Tab "🎓 Học Rigify" (pane `p-riglearn`, id `rl*`) |
| `INTEGRATION-BVH-LEARN.md` (file này) | — | Báo cáo + code block hàng test AX/AY |

Tổng 4 file mới: 106.085 B. `node --check` OK cả 4. Build nối tự động theo glob
`src/[0-9][0-9]_*.js` — không cần sửa `build.py` hay file chung nào.

Build scratch (không ghi đè `bvh.html` chung): `~/workspace/.shot-v8-bvhlearn/work/bvh.html`
— **5.797.579 B, 32.535 dòng**, marker `BVHEXPORT2`/`RIGIFYLEARN` đủ.

## 2 · Tab "📄 BVH Mixamo/Tripo" — số đo xuất thật (trình duyệt thật)

Nhân vật: hòa thượng mẫu `hoathuong_chuan` (33 xương). Clip: **Walk 39 frame @ 30 fps**.
Writer BVH tái dùng `BVHEXPORT` (24) → `BVH.write` (04) — không viết lại writer.

| Đo | Mixamo | Tripo |
|---|---|---|
| File | `mocap_Walk_mixamo.bvh` | `mocap_Walk_tripo.bvh` |
| Xem trước cây đích | 30 khớp (+ 5 End Site), gốc `mixamorig:Hips` | 30 khớp (+ 5 End Site), gốc `mixamorig:Hips` |
| Kiểm lại (đọc lại) | **PASS** — khớp 30/30 (đọc lại 35), frame 39/39 | **PASS** — khớp 30/30 (đọc lại 35), frame 39/39 |
| Sai số so với clip gốc | lệch max **0,0017 mm**, TB 0,0004 mm | lệch max **0,0017 mm**, TB 0,0004 mm |
| Chuẩn kiểm lại v7 ≤ 0,03 mm | **ĐẠT** | **ĐẠT** |
| Dung lượng | 33.089 B (đọc lại: 35 khớp / 39 frame / 30 fps) | 33.089 B (y hệt) |

- Hàng loạt: 2 clip (Walk + Idle) → 2 file Mixamo (`mocap_Walk_mixamo.bvh`,
  `mocap_Idle_mixamo.bvh`), 2/2 PASS. Xuất 1 clip ra cả 2 đích cùng lúc: OK, tên file khác nhau.
- UI bấm nút thật: xem trước hiện bảng cây xương + tên sẽ ghi; bấm "Xuất clip này"
  ra `mocap_ProbePose_mixamo.bvh` (clip ProbePose 24f do probe tạo ở mục 3) —
  30 khớp, 24 frame, kiểm lại PASS, lệch max 0,001 mm, lịch sử ghi 1 mục + tải lại được.
- `BVHEXPORT2.selfCheck()`: **11/11 PASS, 0 FAIL** (không cần file mẫu — rig + clip tổng hợp).

**Lưu ý trung thực về 2 preset trong cây này:** `SK.PRESETS.mixamo` và `tripo` đều đổi
tên xương qua `mixamorig:` + tên (tripo chỉ khác metadata `root:'Armature'` mà
`BVH.write` không xuất ra) — nên 2 profile hiện khác nhau ở **cài đặt riêng + mẫu tên
file + lịch sử riêng**, không khác tên xương. Số khớp "65" của chuẩn Mixamo **không
hardcode** — cây xương xem trước đếm từ rig thật (hòa thượng: 30 khớp + 5 End Site).
Ghi rõ trong code (82, đầu file) và trong tab để user không hiểu lầm.

## 3 · Tab "🎓 Học Rigify" — chạy thật trên nhân vật của user

Dàn ý theo mục lục khóa CGDive (chỉ mục lục — lời giải thích viết lại bằng lời của mình,
không sao chép nội dung khóa). **Mỗi mục là công cụ chạy được**, đã bấm thử hết bằng
nút bấm thật trên hòa thượng mẫu trong trình duyệt thật (không chỉ chữ giải thích):

| Mục | Chạy thật bằng | Số đo trên hòa thượng mẫu |
|---|---|---|
| 2 · Tổng quan luồng Rigify | Nút từng bước: chọn meta-rig → chỉnh khớp → Generate → control (layer + snap FK/IK) → nhảy xuống mục 8 | Meta chibi: **65 xương** · 40 ngón tay · 4 đoạn cột sống. Generate: **37 control · 13 ràng buộc · 8 driver**, gán hình 33 control; thiếu 32 xương ngón (mitten — báo rõ). Snap FK→IK chuỗi `armL`: lệch giải IK **0 mm** |
| 3 · Meta Rig 2 chân + 4 chân | Preset 2 chân (RIGIFY) + meta 4 chân chuyển từ nhân vật (tay → chân trước, chân → chân sau, + đuôi 3 xương) | Meta 4 chân: **20 xương**, "Đủ 4 chân + đuôi". Generate từ meta 4 chân: **21 control · 13 ràng buộc · 8 driver**, thiếu Tail1–3 (hòa thượng không có xương đuôi — báo rõ, không bịa) |
| 4 · Mở rộng meta-rig + tránh lỗi | Thêm đuôi/cánh/sừng/ngón thật vào meta-rig + kiểm lỗi tự động (scale, parenting, vai trò, đối xứng, weight, ngón, kiểm rig) | Thêm đuôi: thêm đúng 3 xương (bấm lần 2 báo "đã có tên", bỏ qua trùng). Kiểm trên hòa thượng: **6 PASS / 3 FAIL / 1 WARN trong 11 mục** — 3 FAIL là lỗi thật có sẵn của rig hòa thượng (xem §5) |
| 5 · Rig Types | 8 types (limb/spine/face/finger/toe/tail/wing/horn) — chọn type xem giải thích + gắn thật lên meta-rig + Generate thử | Gắn Limb: thêm xương `Limb_L` (tổng 21 xương). Generate thử: 21 control, **12 control thuộc type Limb** |
| 6 · Custom Meta Rig từ đầu | Tạo meta trống / lấy từ nhân vật đang nhập → thêm xương (tên + cha + XYZ + type + vai trò) → thêm nhanh đuôi/cánh/sừng/ngón → kiểm từng bước → Generate | Kiểm từng bước: **6/6 bước xong** trên meta 4 chân; meta trống báo đúng ≥ 4 bước thiếu. Thêm xương tay → đủ bước Generate |
| 7 · Cải tiến dùng nhanh | Phím tắt (G / 2–8 / D / U, chỉ khi mở tab) · preset · lưu/tải meta-rig JSON · hoàn tác meta · thu gọn/mở tất cả | Lưu/tải JSON khứ hồi: đủ số xương. Hoàn tác: meta 23 xương → **về 20 xương** sau 1 lần undo |
| 8 · Posing | Kéo control FK (chọn khớp + trục + độ, áp tuyệt đối từ nghỉ) · pha FK/IK · preset tay HAND2 · thư viện pose (localStorage) · pose → keyframe clip · xuất clip BVH | Áp `upperarm_L 45°` (trục Z): tay trái giơ lên thấy rõ trên viewport (ảnh). Pose → clip `PoseClip`: **24 frame @ 30 fps, 33 track**, đã thêm vào danh sách clip + đang phát. Lưu pose vào thư viện: đọc lại được |

- `RIGIFYLEARN.selfCheck()`: **14/14 PASS, 0 FAIL**.
- Tiến độ học: đánh dấu "Đã hiểu" L2 + L8 → **2/7 mục · 29%**; **tải lại trang vẫn còn**
  (localStorage `bvh_rigify_learn_v1`), pose đã lưu + meta-rig (20 xương) cũng còn.
- Ảnh đối chiếu: `~/workspace/.shot-v8-bvhlearn/tab-bvh-mixamo-tripo.png`,
  `tab-hoc-rigify-top.png`, `tab-hoc-rigify-pose.png`, `tab-hoc-rigify-after-reload.png`.
- Script kiểm + JSON kết quả: `~/workspace/.shot-v8-bvhlearn/probe.js`,
  `probe-result.json` (đầy đủ từng bước, kể cả nội dung text UI sau mỗi nút bấm).

### Cái nào chạy bằng code của đội này, cái nào gọi API team 29

- **Code của đội này (84/85):** toàn bộ UI + luồng từng bước, meta-rig 4 chân chuyển từ
  nhân vật, thêm xương đuôi/cánh/sừng/ngón, kiểm lỗi thực hành, kiểm từng bước meta,
  thư viện pose, pose → keyframe clip, tiến độ học, phím tắt, undo meta.
- **Gọi API team 29 (`RIGIFY`, src/80 — đã có trong cây chung lúc làm):**
  `metaFromPreset / metaFromScene / generateRig / getGenerated / listLayers /
  setLayerVisible / applyWidgetLibrary / snapFKtoIK / snapIKtoFK / blendFKIK /
  applyFingerPreset / fingerStatus / checkRig / saveMetaPreset / loadMetaPreset`.
  **Không tự viết lại Generate Rig.** `RIGIFY` có sẵn nên không cần fallback SKELAI/IKFK/HAND2
  trực tiếp (chỉ RIGIFY mới gọi các module đó bên trong).
- Tái dùng thêm: `BVHEXPORT` (24) cho xuất BVH, `POSE`/`quickEdit` (13) cho tạo dáng,
  `IKFK3.chains` làm fallback danh sách chuỗi IK khi chưa Generate.

### 2 phần đã BỎ theo yêu cầu user lúc 15:52 (không còn trong tab)

1. **Bài tập thực hành cuối mỗi mục — BỎ.** Không có nút/chữ/checklist bài tập nào trong
   tab; chỉ giữ nút "✓ Đã hiểu" đánh dấu từng mục + lưu tiến độ localStorage.
2. **Nhân vật mẫu sẵn để mở ra làm ngay — BỎ.** Không có nhân vật biped human /
   quadruped dog / alien mở sẵn; mọi mục làm trên **nhân vật của user đang nhập**.
   Riêng mục 6 vẫn chạy đủ quy trình từ đầu, nhưng trên nhân vật của user
   (thêm xương đuôi/cánh/sừng/ngón vào meta-rig của nhân vật đó), vẫn kiểm từng bước.

## 4 · Hồi quy bộ test đầy đủ (bản build scratch, trình duyệt thật)

**981 hàng — 940 PASS / 9 WARN / 2 FAIL / 30 INFO, điểm 99, 0 pageerror, 0 console error**
— khớp y hệt baseline đợt 4 (981 hàng). **0 FAIL mới, 0 PASS tụt.**
2 FAIL duy nhất là nhóm AQ đã biết trước (bàn chân Walk lúc chạm đất L 22,1° / R −23,6° +
hàng TỔNG AQ). Nhóm AX/AY chưa có trong bộ test (chờ điều phối viên nối §6) nên
kỳ vọng sau khi nối: **981 + 12 AX + 15 AY = 1.008 hàng**.

## 5 · Giới hạn còn lại / lỗi thật phát hiện được (nói thẳng)

1. **Kiểm lỗi thực hành (§3 mục 4) phát hiện 3 FAIL có sẵn trên rig hòa thượng mẫu**
   (không phải do đội này gây ra — rig gốc trong `assets/hoathuong2.glb`):
   scale nghỉ ≠ 1 ở 2 xương `mixamorig:LeftUpLeg` / `RightUpLeg`; uốn 90° từng khớp lệch
   cung tối đa **346,23 mm**; đối xứng weight trái/phải lệch TB **0,1444**. Tab báo đúng
   kèm cách sửa; chưa sửa rig gốc (ngoài phạm vi).
2. **Hòa thượng là mitten** (không có xương ngón tay): meta chibi 65 xương Generate chỉ
   map được 37 control, thiếu 32 xương ngón; preset tay thoái hoá về bàn tay (theo đúng
   thiết kế thoái hoá của RIGIFY/HAND2). Meta 4 chân thiếu Tail1–3 tương tự.
3. **Meta-rig 4 chân là bố cục xương chuyển từ nhân vật 2 chân**, không phải thú 4 chân
   thật — chân trước dùng lại xương tay nên tư thế 4 chân trên viewport vẫn là dáng
   người (đứng thẳng), chỉ đúng ở mức meta-rig + control. Cần rig thú thật mới kiểm
   được dáng 4 chân đúng nghĩa.
4. **Chưa kiểm:** điện thoại thật (chỉ viewport desktop 1400×900), Chrome cũ Win7,
   nhân vật user tự nhập ngoài hòa thượng mẫu, file BVH Mixamo/Tripo mở lại trong
   phần mềm Mixamo/Tripo thật (chỉ kiểm đọc lại bằng parser của trang).
5. Thêm đuôi/cánh/sừng vào meta-rig chỉ thêm **xương meta** — nhân vật không có mesh
   đuôi/cánh/sừng thì Generate xong control đó không có mesh đi kèm (báo "thiếu" rõ).
6. Lịch sử xuất BVH chỉ giữ metadata + cài đặt trong phiên (theo mẫu v7); tải lại bằng
   cách xuất lại từ clip + opts đã lưu — clip bị xoá khỏi trang thì không tải lại được.

## 6 · Code block hàng test để điều phối viên nối vào `src/11_tests.js`

Nhóm **AX** = tab BVH Mixamo/Tripo (12 hàng: 11 selfCheck + 1 TỔNG),
nhóm **AY** = tab Học Rigify (15 hàng: 14 selfCheck + 1 TỔNG).
Chưa kiểm trùng: AV thuộc Armature, AW thuộc Rigify, AU thuộc Mô phỏng mocap —
AX/AY còn trống. Đặt 2 hàm ngay sau `runAU` (khoảng dòng 1331–1339), và 2 dòng gọi
trong `runAll` ngay sau dòng gọi `runAU` (dòng 1525):

```js
  /* ===================== AX · BVH riêng Mixamo/Tripo (Đội BVH + HỌC RIGIFY, v8) =====================
     Gọi BVHEXPORT2.runTests (src/82_bvhexport.js): BVHEXPORT2.selfCheck() — 2 profile,
     xem trước cây xương đích, xuất Mixamo + Tripo + kiểm lại (đếm khớp/frame/sai số),
     tên file tách biệt, hàng loạt 2 clip, xuất cả 2 đích, lịch sử thêm/tải lại/xoá.
     11 hàng + 1 TỔNG. Chạy được cả khi chưa có file mẫu (rig + clip tổng hợp). */
  async function runAX(rows) {
    const A = window.BVHAPP;
    if (!A || !A.BVHEXPORT2) { rows.push(row('AX', 'BVHEXPORT2 chưa nạp', 'FAIL', '', 'src/82_bvhexport.js chưa có trong build')); return; }
    A.BVHEXPORT2.runTests(rows, row);
  }
  /* ===================== AY · Học Rigify (Đội BVH + HỌC RIGIFY, v8) =====================
     Gọi RIGIFYLEARN.runTests (src/84_rigify_learn.js): RIGIFYLEARN.selfCheck() —
     7 mục dàn ý + 8 rig types, tiến độ localStorage, meta 2 chân (preset chibi) +
     meta 4 chân từ nhân vật, Generate (RIGIFY team 29), kiểm từng bước meta trống →
     đủ bước, thêm đuôi 3 xương, hoàn tác, kiểm lỗi thực hành, lưu/tải meta JSON,
     pose → keyframe clip 24 frame, thư viện pose. 14 hàng + 1 TỔNG. */
  async function runAY(rows) {
    const A = window.BVHAPP;
    if (!A || !A.RIGIFYLEARN) { rows.push(row('AY', 'RIGIFYLEARN chưa nạp', 'FAIL', '', 'src/84_rigify_learn.js chưa có trong build')); return; }
    A.RIGIFYLEARN.runTests(rows, row);
  }
```

```js
    try { await runAX(rows); } catch (e) { rows.push(row('AX', 'Bộ kiểm thử BVH Mixamo/Tripo lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
    try { await runAY(rows); } catch (e) { rows.push(row('AY', 'Bộ kiểm thử Học Rigify lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

Đã kiểm logic test trong trình duyệt thật (probe §2–§3): `selfCheck()` cả 2 module
**PASS hết** (AX 11/0, AY 14/0) nên sau khi nối kỳ vọng **1.008 hàng, 0 FAIL mới**
(trừ 2 FAIL AQ đã biết). `selfCheckBrowser` kiểu file thật không tách riêng — các đo
file thật (xuất Walk, luồng Rigify trên hòa thượng) đã chạy trong probe này.
