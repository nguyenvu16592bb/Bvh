# INTEGRATION-U — Chân hơi biến dạng trong clip Walk: đo trục chân theo frame + sửa tận gốc (vòng v8, đội U)

- File mới duy nhất: `src/73_legclipfix.js` (VERSION 1.0.0, `node --check` OK, không chứa chuỗi `</script`).
- Không đẩy GitHub. Không sửa file của đội khác, không sửa cây v6/v7, không chạy `build.py` —
  điều phối viên đã build lại `bvh.html` lúc 05:45:33 UTC (md5 `1ab67ad7…`, 5.174.631 B) gồm cả file 73
  (bản TRƯỚC patch `savedLast` — xem mục 5/6); cần build lại lần nữa để lấy patch đó + file 74 mới.
- API: `LEGCLIPFIX` (+ `window.BVHAPP.LEGCLIPFIX`): `measure(sc, anim)`, `fix(sc, anim, opts)`, `restore()`, `hasSnapshot()`, `selfCheck()`, `LIMITS`, `VERSION`.
- Đo bằng trình duyệt thật (Playwright, `--enable-unsafe-swiftshader`) + kiểm chéo bằng node (nạp `01_math, 02_skel, 03_gltf, 09_rig, 10_pose, 73_legclipfix` qua `vm`, độc lập với build).

## 1. Clip đo: clip Walk TRONG FILE (không phải clip synth)

- Trang live mở lên phát clip `Walk` của file `assets/hoathuong2.glb` (4 clip: Idle/Run/ToanPhongCuoc_FBX/Walk).
  Khởi động: `loadMonk()` → `setTake(MOCAP.synth('walk',{seed:11}))` giải ra clip mocap 61 frame,
  rồi `playClip('Walk')` ghi đè bằng clip Walk của file → clip đang phát là clip file.
- Clip Walk (file): **39 frame @ 30 fps, 1,3 s** (gốc 30 sample @ 24 fps, 1,25 s; parser resample lên 30 fps).
  Khớp ảnh user báo: frame 27/38 · 0,88 s. Nhân vật: 33 khớp, 1 mesh (14.948 đỉnh), cao H = 1,998 m.
- Số đo khớp trình duyệt ↔ node (2 cách độc lập): giống hệt (worstYaw 25,3°/frame 25 L, worstThigh 33,8°/frame 10 L, worstFront 10,3 mm/frame 27 L, maxFlex 35,7°/frame 10 R).

## 2. Bảng đo theo frame — TRƯỚC sửa (trình duyệt thật + node)

Ký hiệu: `kneeDevF` = lệch gối mặt phẳng chính diện x–y, mm (quy ước đội F);
`kneeDev3D` = khoảng cách 3D gối–đường hông–cổ chân, mm; `flex` = góc gập gối, độ;
`yaw` = hướng trục khớp cổ chân→ngón so với +Z, độ (+ = chĩa ngoài bên trái, − = bên phải);
`ankDx` = cổ chân − gối theo x, mm; `ankY` = cao cổ chân, mm; `toeY` = cao ngón, mm.

| k | L: kneeDevF / kneeDev3D / flex / yaw / ankDx / ankY | R: kneeDevF / kneeDev3D / flex / yaw / ankDx / ankY |
|---|----|----|
| 0 | 10,4 / 29,1 / 12,2 / +22,1 / +0,2 / 120,1 | 10,4 / 29,1 / 12,2 / −22,1 / −0,2 / 120,1 |
| 2 | 10,5 / 29,1 / 12,2 / +21,6 / +0,2 / 124,1 | 10,4 / 33,7 / 14,1 / −22,8 / −0,1 / 120,4 |
| 5 | 10,3 / 29,1 / 12,2 / +19,3 / +0,3 / 141,1 | 10,7 / 52,5 / 22,1 / −24,8 / +0,6 / 126,8 |
| 7 | 9,9 / 29,1 / 12,2 / +17,7 / +0,2 / 149,6 | 10,9 / 65,1 / 27,5 / −25,3 / +1,3 / 131,7 |
| 10 | 10,2 / 29,1 / 12,2 / +14,9 / +0,2 / 160,1 | **10,4 / 83,7 / 35,7 / −24,9 / +2,9 / 141,9** |
| 15 | 10,3 / 29,1 / 12,2 / +19,3 / +0,3 / 138,8 | 10,7 / 52,5 / 22,1 / −24,8 / +0,6 / 124,4 |
| 17 | 9,5 / 29,1 / 12,2 / +20,9 / +0,3 / 127,0 | 10,3 / 39,9 / 16,8 / −23,6 / +0,1 / 119,0 |
| 19 | 10,4 / 30,4 / 12,8 / +22,3 / +0,2 / 120,7 | 10,5 / 29,1 / 12,2 / −21,9 / −0,2 / 121,9 |
| 22 | 10,2 / 46,8 / 19,7 / +24,3 / −0,3 / 129,3 | 10,2 / 29,1 / 12,2 / −20,0 / −0,3 / 141,1 |
| 25 | 11,0 / 63,3 / 26,8 / **+25,3** / −1,2 / 136,8 | 9,4 / 29,1 / 12,2 / −17,9 / −0,1 / 154,4 |
| 27 | 10,2 / 74,3 / 31,5 / +25,3 / −2,0 / 137,5 | 9,6 / 29,1 / 12,2 / −16,4 / 0,0 / 156,2 |
| 29 | 10,5 / **82,2** / 35,0 / +25,0 / −2,7 / 141,8 | 9,7 / 29,1 / 12,2 / −15,2 / +0,2 / 160,1 |
| 32 | 10,9 / 63,5 / 26,9 / +25,3 / −1,2 / 136,6 | 9,3 / 29,1 / 12,2 / −17,9 / −0,2 / 154,1 |
| 35 | 10,2 / 44,6 / 18,8 / +24,1 / −0,2 / 128,5 | 10,2 / 29,1 / 12,2 / −20,3 / −0,3 / 139,2 |
| 38 | 10,4 / 29,1 / 12,2 / +22,1 / +0,2 / 120,1 | 10,4 / 29,1 / 12,2 / −22,1 / −0,2 / 120,1 |

- **Frame tệ nhất:** frame 10 (chân R vung: kneeDev3D 83,7 mm, flex 35,7°) và frame 29 (chân L vung: 82,2 mm);
  frame user báo (27): L kneeDev3D 74,3 mm, yaw +25,3°.
- **Tư thế nghỉ của FILE** (node, độc lập): gối lệch 3D 16,4 mm, gập gối 6,9°, bàn chân yaw **±20,8°**,
  pitch −30,9°, cổ chân |Δx| 0,2 mm, cổ chân y 121,5 mm, ngón y 13,1 mm.
- **Hướng bàn chân MESH** (skinned, 2 đỉnh cố định mũi/gót): nghỉ L +8,9° / R −14,7° (lệch không đối xứng);
  trong clip L +4,2..+11,6° / R −10,3..−16,9° (tệ nhất 16,9°). Đế bàn chân chạm đất (sole minY ~2,6 mm)
  chỉ ở frame 0/1 và 37/38; giữa chu kỳ cả 2 đế đều rời đất 30–40 mm (frame 10: L 36,0 / R 40,5 mm).
- **Đùi/cẳng:** đùi vung tới +34,0° (frame 10 L, +33,4° frame 29 R), cẳng tới +22,2°/−39,8°;
  gối chân trụ ĐÓNG BĂNG ở flex 12,2° suốt nửa chu kỳ; hông không lắc ngang (x = 6–7 mm không đổi),
  hông chỉ hạ 26 mm (0,738 → 0,712 m). Mép áo y = −4..−8 mm suốt clip (áo chạm/quẹt đất).
- **Weight chân** (`RIG.weightStats` + đo vùng): 14.948 đỉnh, 0 đỉnh không weight, sumErr 0, avgInf 2,53,
  `noWeightBones: []`. Đỉnh gần cẳng chân: LeftLeg 41% / LeftFoot 35% / LeftToeBase 14% / LeftUpLeg 9%;
  gần bàn chân: LeftToeBase 60% / LeftFoot 36% / LeftLeg 4%. Gối: 0 đỉnh mesh trong 60 mm (gối nằm sâu
  trong áo hình nón) — nhưng không có xương lạ nào ăn weight vùng chân.

## 3. Nguyên nhân gốc — (a) CLIP SAI + TƯ THẾ NGHỈ CỦA FILE SAI (cùng 1 lỗi: bàn chân chĩa ngoài)

- **Bàn chân chĩa ngoài là lỗi thật, nhìn thấy được.** Trục khớp bàn chân yaw ±20,8° ở nghỉ (chuẩn
  Mixamo: 0°; sinh lý khi đi bộ: chĩa ngoài ~5–10°) và tới ±25,3° trong clip; mesh bàn chân chĩa
  +9°/−15° không đối xứng. Clip chỉ dao động ±1–4° quanh giá trị nghỉ xấu → cả clip bàn chân luôn
  chĩa ngoài. Đây là "bàn chân xoay sai hướng" user báo.
- **Gối KHÔNG sụp ngang.** Lệch gối mặt phẳng chính diện chỉ 9,3–11,0 mm mọi frame (≤15 mm PASS,
  tệ nhất 11,0 mm frame 25 L). Gối đẩy trước tới 79 mm theo trục z là **hình học gập gối**:
  lệch 3D/sin(góc gập) ≈ 137–143 mm KHÔNG ĐỔI theo frame (nghỉ 136,5; frame 10 R 143,5; frame 29 L
  143,3) — gối lệch khỏi đường hông–cổ chân đúng bằng lượng mà 1 gối gập 35° phải lệch. Thành phần
  ngang (x) của lệch gối gần như hằng số ±10 mm suốt clip. Cẳng chân nhìn "cong lệch" là vì gối đẩy
  trước + cổ chân treo cao (120–160 mm) + bàn chân chĩa ngoài, dưới mép áo.
- **Chân "bay" (clip sai thêm 1 chỗ):** cả 2 bàn chân rời đất 30–40 mm giữa chu kỳ; chân trụ không
  bao giờ chạm đất thật (chỉ chạm ở 2 đầu vòng lặp). Cơ chế: đùi trước vung tới +34° trong khi hông
  chỉ hạ 26 mm (cần ~65 mm mới chạm đất) — nhịp hông ngược với đi bộ thường (hông cao nhất ở 2 đầu
  vòng, thấp nhất giữa chu kỳ). Clip này thực chất là bước nhảy/chuyển động "lướt" chứ không phải đi bộ.
- **Pitch bàn chân −30° theo trục khớp KHÔNG phải lỗi** (đã kiểm chứng): rig Mixamo chuẩn dựng sẵn
  cũng có pitch −26,2° (normal), −32,6° (monk), −27,2° (chibi25) ở nghỉ — khớp ngón nằm sát đế,
  cổ chân cao nên trục khớp cổ chân→ngón luôn chúi xuống. Đế mesh vẫn phẳng trên đất lúc chạm
  (sole minY ~2,6 mm). Đừng "sửa" pitch về 0° theo trục khớp — sẽ làm mesh bàn chân chổng lên trời.
- **(b) weight: LOẠI TRỪ** — đỉnh chân chỉ ăn weight xương chân, không có xương thân/áo kéo lệch.
- **(c) tư thế nghỉ của FILE vẫn sai** (bàn chân ±20,8°, gối lệch 3D 16,4 mm): đội F chỉ sửa pipeline
  SKELAI (khớp mới sinh ra), KHÔNG sửa file GLB đang load live → xem patch P-U1 ở mục 6.
  Trong phạm vi file 73, fixer chỉ sửa TRACK CLIP (không đụng xoay nghỉ — sửa xoay nghỉ phải tính
  lại `ibm`, làm trong lúc load, thuộc về điều phối viên).

## 4. Cách sửa — `LEGCLIPFIX.fix(sc, anim, opts)` (chỉ sửa track clip, có hoàn tác)

Hai hiệu chỉnh mỗi frame, chỉ chạm 6 khớp chân (UpLeg/Leg/Foot × 2 bên); hông, cột sống, tay, đầu,
weight, tư thế nghỉ giữ nguyên. Snapshot track gốc bằng `POSE.snapshot`, hoàn tác bằng `restore()`.

1. **Yaw bàn chân → ±8°** (đích giữa khoảng sinh lý 5–10°): xoay khớp Foot quanh trục Y thế giới tại
   cổ chân, Δ = đích − yaw đo được ở frame đó. 78 frame·chân được chạm.
2. **Vung đùi giới hạn ±20°**: đùi vượt ±20° thì xoay khớp UpLeg về gần thẳng đứng (quaternion
   `qbetween` từ hướng đùi hiện tại về hướng đích), đồng thời `setWorldRot` khớp Leg về đúng hướng
   thế giới cũ → **góc gập gối giữ nguyên, hướng cẳng chân + bàn chân thế giới giữ nguyên**,
   chỉ vị trí cổ chân hạ xuống (hạ ~37 mm ở frame tệ nhất). 23 frame·chân được chạm.
   (Ngưỡng ±20°: đi bộ chậm gập hông ~20–30° lúc chạm gót; đùi vung +34° của clip này là vung quá
   so với bước ngắn + hông cao của chibi.)

### Kết quả SAU sửa (node, clip Walk thật; trình duyệt thật đo lại ở mục 5)

| Chỉ số | TRƯỚC | SAU | Ngưỡng |
|---|---|---|---|
| Yaw bàn chân tệ nhất (trục khớp) | **25,3°** (f25 L) | **8,0°** (mọi frame, cả 2 bên) | ±8° đích (sinh lý 5–10°) |
| Yaw bàn chân MESH tệ nhất | 16,9° (R) | ~5,7° (L −5,7° / R −3,1° — hơi chụm vào, xem ghi chú) | ±10° |
| Vung đùi tệ nhất | **33,8°** (f10 L) | **20,0°** | ±20° |
| Lệch gối chính diện tệ nhất | 10,3 mm | 10,3 mm (không đổi) | ≤15 mm |
| Góc gập gối lớn nhất | 35,7° | 35,7° (không đổi — đúng thiết kế) | ≤65° |
| Đế bàn chân lúc chạm đất (sole minY) | f10 L 36,0 mm / f29 R 35,1 mm (bay) | **f10 L 0,2 mm / f29 R 1,2 mm (chạm đất)**; chân vung vẫn cao (f10 R 40,5 mm) | ~0–5 mm |
| Tư thế nghỉ | — | không đổi (byte-identical, kiểm `rest truoc==sau? true`) | — |
| Khớp ngoài chân (Head track) | — | không đổi | — |
| Hoàn tác `restore()` | — | track gốc byte-identical (so từng float32), đo lại = y hệt trước sửa | — |

Ghi chú mesh yaw sau sửa: xương bàn chân về ±8° nhưng mesh bàn chân về khoảng −3..−6° (hơi chụm
vào thay vì chĩa ngoài) vì vị trí khớp ngón trong file đặt lệch so với trục mesh, lệch không đối xứng
2 bên (L −12°, R +7°). Không có đích yaw khớp nào làm cả xương lẫn mesh cùng đúng cả 2 bên — muốn
cả 2 cùng đúng phải dời khớp ngón ở file gốc (patch P-U1). Mức −3..−6° vẫn tốt hơn nhiều so với
trước (+12°/−17° không đối xứng) và nằm trong biên nhìn bình thường.

### Kiểm lại (node)

- `LEGCLIPFIX.selfCheck()`: **9 PASS / 0 FAIL / 9** (fixture mannequin + clip xấu tự tạo: yaw 22°→8°,
  đùi 36,3°→20,0°, gập gối giữ nguyên, lệch gối không tăng, khớp ngoài chân không đổi, hoàn tác đúng).
- `node --check src/73_legclipfix.js`: OK.
- Clip thật: `verify-u-73-node.js` → `verify-u-73-node.json` (đo/sửa/đo lại/hoàn tác, kiểm mesh skinned).
- Trình duyệt thật: `measure-u-after.js` → `measure-u-after.json` (xem mục 5).

## 5. Đo lại bằng trình duyệt thật + ảnh đối chiếu

**Build đã chứa file 73:** điều phối viên đã build lại `bvh.html` lúc 05:45:33 UTC (md5 cũ `2526b6a7…` →
mới `1ab67ad7…`, 5.174.631 B) gồm cả `src/72_autogenweight.js` + `src/73_legclipfix.js` (bản TRƯỚC patch
`savedLast` ở mục 4 — patch đó mới sửa lúc 06:09, **cần build lại lần nữa** để vào build; xem mục 6).
Vì vậy các lần đo SAU dưới đây dùng bản LEGCLIPFIX có sẵn trong build (logic đo/sửa giống hệt bản mới;
chỉ khác `selfCheck` chưa giữ snapshot — đã sửa ở `src/73_legclipfix.js`, kiểm bằng node).

Đo SAU bằng trình duyệt thật (`measure-u-after.js`, nạp module từ build — lần chạy inject thêm đã bỏ
vì build đã có sẵn, inject trùng gây 1 pageerror `Identifier 'LEGCLIPFIX' has already been declared`,
không ảnh hưởng số đo; lần chạy sạch sau đó: **0 pageerror**):

| Chỉ số | TRƯỚC (trình duyệt) | SAU (trình duyệt) | Node (đối chiếu) |
|---|---|---|---|
| Yaw bàn chân tệ nhất | 25,3° (f25 L) | **8,0°** (f0 L) | 8,0° — khớp |
| Vung đùi tệ nhất | 33,8° (f10 L) | **20,0°** (f5 L) | 20,0° — khớp |
| Lệch gối chính diện tệ nhất | 10,3 mm (f27 L) | 10,3 mm | 10,3 mm — khớp |
| Góc gập gối lớn nhất | 35,7° (f10 R) | 35,7° | 35,7° — khớp |
| `selfCheck()` trong trình duyệt | — | **9 PASS / 0 FAIL / 9** | 9/9 — khớp |
| `restore()` (fix → restore, không selfCheck giữa) | — | ok:true, 6 khớp, đo lại = y hệt trước sửa | byte-identical (node) |
| pageerrors | 0 (lần chạy sạch) | 0 | — |

Ảnh đối chiếu (trình duyệt thật, frame 27 = frame user báo + frame 10 = vung đùi tệ nhất, góc sau + nghiêng-sau):
- TRƯỚC: `~/workspace/.shot-v8/u-before-f27-back.png`, `u-before-f27-oblique.png`,
  `u-before-f10-back.png`, `u-before-f10-oblique.png`
- SAU: `~/workspace/.shot-v8/u-after-f27-back.png`, `u-after-f27-oblique.png`,
  `u-after-f10-back.png`, `u-after-f10-oblique.png`
- Nhìn thấy được: f10 TRƯỚC bàn chân trái lơ lửng, xương bàn chân chĩa chéo ra ngoài; f10 SAU chân
  trái thẳng đứng, bàn chân chạm đất (đế 36,0 → 0,2 mm), chân phải vung tự nhiên. f27 SAU bàn chân
  bớt chĩa ngoài, thẳng hàng với cẳng chân hơn.
- Lỗi nhỏ đã sửa sau lần đo này: `selfCheck()` nội bộ dùng `fix/restore` nên nuốt mất snapshot hoàn
  tác đang chờ (phát hiện khi chạy fix → selfCheck → restore trong trình duyệt: restore báo
  `chưa có snapshot`). Đã sửa trong `src/73_legclipfix.js` (`savedLast` + `finally` khôi phục) —
  kiểm bằng node: fix → selfCheck → restore vẫn ok + byte-identical; **cần build lại để bản vá này
  vào `bvh.html`**.

## 6. Patch cho file chung / điều phối viên (đội U KHÔNG tự sửa)

- **P-U1 — Tư thế nghỉ của file `assets/hoathuong2.glb` vẫn sai (bàn chân ±20,8°):**
  vị trí: lúc load monk (`loadMonk`/`setTarget` trong `src/12_ui.js`) hoặc sửa thẳng file GLB.
  Nội dung: sau khi parse GLB, xoay khớp Foot 2 bên về yaw ±8° (cùng công thức như `LEGCLIPFIX.fix`
  nhưng áp cho tư thế nghỉ) RỒI tính lại `sc.ibm` từ `worldRest` mới (`sc.ibm = sc.joints.map(j =>
  M.m4inv(W[j]))`, như `SK.buildSkeleton` làm). Không được chỉ đổi `nodes[].r` mà không tính lại
  `ibm` — skin sẽ vỡ. Hoặc sửa thẳng file GLB (đổi rotation khớp Foot + inverse bind matrices)
  rồi thay `assets/hoathuong2.glb`. Lý do: đội F chỉ sửa pipeline SKELAI; file GLB live vẫn mang
  tư thế nghỉ cũ nên clip nào load lên cũng thừa hưởng bàn chân chĩa ngoài.
- **P-U2 — Không có patch nào khác.** Không cần sửa `06_mocap.js` (clip synth không phải clip đang
  phát), không cần sửa `07_solve.js` (clip Walk là clip file, không qua solver), không cần sửa weight
  (`09_rig.js` — weight chân đã đúng).
- **P-U3 — Build lại để lấy patch `savedLast` của file 73:** `bvh.html` hiện tại (md5 `1ab67ad7…`,
  build 05:45:33) chứa bản file 73 TRƯỚC patch `selfCheck` giữ snapshot (sửa 06:09, `src/73_legclipfix.js`
  16.873 B). Build lại bằng `build.py` như thường lệ (nối `src/[0-9][0-9]_*.js`) rồi chạy probe đầy đủ.
  Không cần sửa gì thêm trong file 73.
- **Nối UI (điều phối viên):** thêm nút ở tab có clip (vd. cạnh nút phát) gọi
  `LEGCLIPFIX.fix(BVHAPP.S.target, BVHAPP.S.anim, {})` + nút hoàn tác `LEGCLIPFIX.restore()`,
  hiện `rep.changed` (yaw/đùi trước→sau). Không tự áp lúc load — để user chọn, vì clip gốc của
  file vẫn cần giữ nguyên để đối chiếu.

## 7. Hàng test mới (nhóm AQ) — viết sẵn, CHƯA thêm vào `src/11_tests.js`

Chạy trên clip Walk của hòa thượng mẫu (`S.target` + clip `Walk`, đo bằng `LEGCLIPFIX.measure`).
Lưu ý đo: lệch gối đo ở **mặt phẳng chính diện** (quy ước đội F), KHÔNG dùng khoảng cách 3D —
gối gập 35° thì lệch 3D ~84 mm là hình học bình thường, đo 3D sẽ FAIL oan cả clip đúng.

```js
/* AQ · Chân trong clip Walk (Đội U, v8) — chạy trong runAQ(rows), đo bằng LEGCLIPFIX.measure */
const m = LEGCLIPFIX.measure(sc, walkAnim); // walkAnim = clip 'Walk' của S.target
// (a) lệch gối chính diện ≤ 15 mm mọi frame (FAIL nếu tệ nhất > 25 mm)
push('Walk · lệch gối chính diện ≤ 15 mm mọi frame',
  m.summary.worstFront.v <= 15 ? 'PASS' : (m.summary.worstFront.v > 25 ? 'FAIL' : 'WARN'),
  `tệ nhất ${m.summary.worstFront.v.toFixed(1)} mm (frame ${m.summary.worstFront.k} ${m.summary.worstFront.side})`,
  'kneeDevFrontMm mặt phẳng x–y, quy ước đội F (SKELAI.measurePlacement); khoảng cách 3D không dùng vì gối gập là lệch theo hình học');
// (b) hướng bàn chân lúc chạm đất trong ±15° so với hướng đi (+Z)
const cL = m.frames[m.summary.contact.L].legs.L.footYawDeg, cR = m.frames[m.summary.contact.R].legs.R.footYawDeg;
push('Walk · bàn chân lúc chạm đất trong ±15° so với hướng đi',
  Math.max(Math.abs(cL), Math.abs(cR)) <= 15 ? 'PASS' : 'FAIL',
  `chạm đất L ${cL.toFixed(1)}° / R ${cR.toFixed(1)}° (frame ${m.summary.contact.L}/${m.summary.contact.R})`,
  'footYawDeg trục khớp cổ chân→ngón so với +Z; sinh lý chĩa ngoài 5–10°, nới tới ±15° cho chibi');
// (c) góc gập gối khi đi bộ trong khoảng sinh lý 0–65°
push('Walk · góc gập gối 0–65° (không duỗi ngược, không gập quá)',
  (m.summary.maxFlex.v <= 65 && Math.min(...m.frames.flatMap(f => [f.legs.L.kneeFlexDeg, f.legs.R.kneeFlexDeg])) >= -2) ? 'PASS' : 'FAIL',
  `lớn nhất ${m.summary.maxFlex.v.toFixed(1)}° (frame ${m.summary.maxFlex.k} ${m.summary.maxFlex.side})`,
  'gập gối đi bộ thường đạt ~60° lúc vung, ~0–20° lúc trụ; ngưỡng 65° theo Perry, Gait Analysis; duỗi ngược (< −2°) là FAIL');
```

Kết quả chạy thử logic đo (trình duyệt thật, clip Walk 39 frame):

| Hàng AQ | TRƯỚC sửa | SAU sửa |
|---|---|---|
| (a) lệch gối chính diện ≤ 15 mm | PASS (tệ nhất 10,3 mm, frame 27 L) | PASS (10,3 mm, không đổi) |
| (b) bàn chân lúc chạm đất ±15° | **FAIL** (L +22,1° frame 1 / R −23,6° frame 17) | **PASS** (L +8,0° / R −8,0°) |
| (c) góc gập gối 0–65° | PASS (lớn nhất 35,7°, nhỏ nhất 12,2°) | PASS (35,7° / 12,2°, không đổi) |

## 8. Lỗi còn lại

- **Nhịp hông ngược + chân trụ đóng băng:** gối chân trụ giữ 12,2° suốt nửa chu kỳ, hông không lắc
  ngang, hông cao nhất ở 2 đầu vòng thay vì giữa chu kỳ — clip Walk gốc là bước "lướt" chứ không
  phải đi bộ đúng. Fixer đã cho chân chạm đất bằng cách giới hạn vung đùi, nhưng để có dáng đi bộ
  đúng (gối trụ gập–duỗi 0–20°, hông lắc ngang ~40 mm, hông hạ ở 2 đầu vòng) thì phải làm lại
  clip Walk ở file gốc — ngoài phạm vi bộ lọc track.
- **Gập gối lúc vung chỉ 35,7°** (đi bộ thường ~60°): bước ngắn, chân vung thấp (đế cao nhất 40 mm).
  Fixer giữ nguyên góc gập theo thiết kế (không tự bịa thêm biên độ) — muốn vung cao hơn phải sửa
  clip gốc.
- **Mesh bàn chân sau sửa hơi chụm vào (−3..−6°)** do vị trí khớp ngón trong file lệch không đối xứng
  — cần patch P-U1 (dời khớp ngón ở file gốc) mới hết hẳn.
- **Tư thế nghỉ của file vẫn sai** (bàn chân ±20,8°) cho tới khi P-U1 được áp — clip nào cũng thừa
  hưởng. Fixer chỉ sửa track clip, không sửa nghỉ.
- **Trình duyệt thật:** đo SAU + ảnh SAU ĐÃ XONG (mục 5, 0 pageerror lần chạy sạch). Các lần chạy
  trước đó chết giữa chừng do VM quá tải vì các đội khác chạy song song (load average 20–39, 12–19
  tiến trình node cùng lúc) — không phải lỗi trang hay lỗi module.
- **Chưa chạy được probe đầy đủ (baseline):** đã thử 3 lần trên build hiện tại (md5 `1ab67ad7…`):
  (1) `run_probe.js` chết ở bước bấm tab Kiểm thử (locator.click timeout 30 s);
  (2) thử lại, chết y hệt; (3) bản sao `run_probe_u.js` dùng mouse click thật (theo bài học AGENTS.md)
  thì qua được tab Kiểm thử, bộ test bắt đầu chạy nhưng **timeout 600 s** không xong (800+ hàng, VM
  quá tải: load average 20–39, 12–19 tiến trình node của các đội khác chạy song song).
  → Probe đầy đủ để lại cho điều phối viên chạy sau khi build lại (lấy patch `savedLast` + file 74).
  Lưu ý: file 73 **không thể làm tụt PASS** — nó không được gọi bởi hàng test nào (hàng AQ mới chỉ là
  đề xuất trong mục 7, chưa thêm vào `11_tests.js`) và không tự áp lúc load; nó chỉ expose
  `LEGCLIPFIX` để UI gọi khi user bấm nút. Lỗi probe là do quá tải VM, không phải do trang hay module.

## 9. File / bằng chứng

- `src/73_legclipfix.js` (mới, 1 file duy nhất của đội U)
- `~/workspace/.shot-v8/measure-u-before.js` + `measure-u-before.json` (đo TRƯỚC, trình duyệt thật)
- `~/workspace/.shot-v8/measure-u-rest-node.js` + `measure-u-rest-node.json` (nghỉ của file, node)
- `~/workspace/.shot-v8/measure-u-footmesh.js`, `measure-u-meshfoot.js`, `measure-u-meshfoot2.js`
  (+ `.json`) — hướng bàn chân MESH (skinned), mép áo, đế bàn chân
- `~/workspace/.shot-v8/measure-u-robe.js` — mép áo theo frame, bán kính áo
- `~/workspace/.shot-v8/verify-u-73-node.js` + `verify-u-73-node.json` (selfCheck 9/9 + đo/sửa/đo
  lại/hoàn tác trên clip thật bằng node)
- `~/workspace/.shot-v8/measure-u-after.js` + `measure-u-after.json` + `measure-u-after.log`
  (đo SAU + ảnh đối chiếu, trình duyệt thật; `measure-u-restore.js`/`measure-u-restore2.js` +
  `.json`/`.log` — kiểm hoàn tác, lần 2 dùng LEGCLIPFIX có sẵn trong build, 0 pageerror)
- Ảnh TRƯỚC: `u-before-f27-back.png`, `u-before-f27-oblique.png` (frame 27); ảnh SAU: xem mục 5.
