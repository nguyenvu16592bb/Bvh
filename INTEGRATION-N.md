# INTEGRATION-N — Sửa weight râu hòa thượng (Đội N, vòng v8, repo Bvh)

**Ngày:** 2026-12-04 · **Trạng thái:** xong, đã kiểm bằng trình duyệt thật · **KHÔNG đẩy GitHub**
**File sửa:** `src/44_monkfix.js` (logic) + `src/45_ui_monkfix.js` (nút UI).
**KHÔNG sửa:** `src/11_tests.js` (đội H), `src/56_skelai.js` (đội F), `src/09_rig.js` (chỉ đọc).
**KHÔNG chạy `build.py` trong thư mục chung** — điều phối viên build lại sau; bản build test chỉ nằm ở `~/workspace/.shot-v8/beard-build/bvh.html` (md5 `362d82ab…`, 5.385.754 B).

**Vấn đề (user báo 2026-12-04 12:18, từ ảnh trang live v7):** xoay cổ làm râu bị méo/kéo lệch theo.
Nguyên nhân đo thật: đỉnh râu ăn weight sai — 293/612 đỉnh râu lấy Spine2 làm chủ đạo,
156/612 đỉnh ăn weight Neck (max 0,115) → cổ xoay thì râu ở lại / đầu xoay thì râu không theo.

## 1. Cách xác định vùng râu + số đỉnh

Râu **KHÔNG phải mesh riêng** — là vùng đỉnh của mesh Body dưới cằm/trước cổ.
Nhân vật mẫu `assets/hoathuong2.glb`: 1 mesh (Body, 14.948 verts, 14.500 tris), 36 nodes,
1 skin, 4 clip (Idle, Run, ToanPhongCuoc_FBX, Walk), cao H = 1,9978 m.
Khớp Head world [0,009, 1,284, −0,143]; Neck [0,009, 1,237, −0,143]; mặt hướng +z.

Hàm `MONKFIX.findBeardVerts(sc, o)` — vùng râu = **lớp trước nhất** (front-most layer), hợp 2 tập:

- **Tập A (dải giữa):** |x − headX| < 0,125·H, y ∈ [neckY − 0,12H, headY + 0,08H]; từng dải y
  0,0125H (25 mm) lấy lớp trước nhất 0,025H (50 mm): z > zmax(dải) − 0,025H.
- **Tập B (ô cục bộ):** từng ô (y 0,0125H × x 0,0125H) trong |x − headX| < 0,15H,
  y ∈ [neckY − 0,08H, headY + 0,08H]; **chỉ ô có zmax > neckZ + 0,20H** (cổng này loại mặt
  trước áo/bụng/vai — mặt trước áo chỉ tới z ≈ neckZ + 0,15H); lớp trước nhất 0,025H.
- **Feather (làm mượt biên):** `b = smooth01(min(mz, my, mx))` với dốc z = 0,005H (10 mm)
  ở cuối lớp, dốc x/y = 0,01H (20 mm) ở biên vùng. Lõi = b ≥ 0,999.

**Kết quả (trình duyệt thật, khớp số Python offline): 612 đỉnh, lõi 535, feather 77.**
Chủ đạo trước sửa: Head 319 / Spine2 293 (không dính xương tay/chân/hông/vai).

Đối chiếu bằng màu texture (offline, KHÔNG dùng lúc chạy): râu thật trắng/xám nhạt
(giữa [228,213,199]) khác rõ áo trước ([129,92,63]).

**Vì sao tham số này (đã thử 5 bộ):** lớp 0,015H + dốc cả lớp cho lõi chỉ 75 đỉnh
(toàn vùng sau sửa vẫn lệch TB 47 mm); lớp 0,025H + dốc z 10 mm + dốc x/y 20 mm cho
lõi 535/612 và toàn vùng sau sửa TB 2,4 mm. Lớp dày hơn (0,03H) không cải thiện thêm
mà lôi thêm đỉnh bụng.

## 2. Bảng weight trước / sau (612 đỉnh râu)

| | Head | Spine2 | Neck | Spine1 | Vai (L+R) | max Neck | max Neck lõi | đỉnh ăn Neck | Head TB |
|---|---|---|---|---|---|---|---|---|---|
| **Trước** | 0,524 | 0,403 | 0,010 | 0,057 | 0,006 | 0,115 | 0,115 | 156 | 0,524 |
| **Sau** | 0,990 | 0,008 | **0** | 0,002 | 0 | **0** | **0** | **0** | 0,990 |

Chủ đạo sau sửa: Head 610 / Spine2 2 (2 đỉnh còn lại là feather biên, Head vẫn cao nhất).
Weight Neck → 0 trên toàn vùng râu (không chỉ lõi).

## 3. Công thức chuyển weight (`MONKFIX.fixBeardWeights`)

```
b = beardness ∈ (0, 1] (lõi b = 1; biên feather 0 < b < 1; ngoài vùng b = 0)
w' = chuẩn hoá( b·[Head:1] + (1−b)·w_cũ )
   tức wHead' = b + (1−b)·wHead_cũ, các xương khác × (1−b)
tổng = 1, tối đa 4 xương/đỉnh, KHÔNG đổi weight ngoài vùng râu (b = 0 giữ nguyên)
```

Vì sao lõi 100% Head (không pha theo khoảng cách tới đầu/cổ): râu chibi là khối điêu khắc
cứng gắn dưới cằm — pha Spine2 theo khoảng cách sẽ giữ lại đúng độ trễ gây méo ở chóp râu
(xa đầu nhất). Lõi cứng theo đầu ⇒ lệch ≈ 0.
Hoàn tác: chụp toàn bộ `jnt`/`wgt` gốc vào `state(sc).beardOrig` lần áp đầu tiên;
`undoBeardWeights(sc)` khôi phục đúng; từ chối áp lại nếu chưa hoàn tác (trừ `o.force`).
Nối vào `applyFix` (sau `fixWeights`) và `undoFix`.

## 4. Số đo lệch đỉnh râu khi xoay cổ / đầu (mm)

Độ lệch = |vị trí skin thật − vị trí nếu râu chuyển động cứng 100% theo Head|
(`POSE.fromRest` + `POSE.rotateWorld` + `SK.skinPositions`, đối chiếu `W_head · IBM_head`).
Xoay quanh trục khớp (yaw Y, pitch X), ±30°.

| Xoay | Trước: toàn vùng TB / max / >2 mm | Trước: lõi TB / max / >2 mm | Sau: toàn vùng TB / max / >2 mm | Sau: lõi TB / max / >2 mm |
|---|---|---|---|---|
| Cổ yaw +30° | 107,2 / 257,5 / 304 | 109,7 / 254,1 / 275 | **2,4 / 198,8 / 29** | **0 / 0 / 0** |
| Cổ yaw −30° | 107,2 / 257,5 / 304 | 109,7 / 254,1 / 275 | **2,4 / 198,8 / 29** | **0 / 0 / 0** |
| Đầu yaw +30° | 109,6 / 257,7 / 408 | 112,4 / 254,2 / 379 | **2,4 / 198,9 / 29** | **0 / 0 / 0** |
| Đầu yaw −30° | 109,6 / 257,7 / 408 | 112,4 / 254,2 / 379 | **2,4 / 198,9 / 29** | **0 / 0 / 0** |
| Cổ pitch +30° | 107,9 / 283,0 / 304 | 109,7 / 277,7 / 275 | **2,5 / 188,7 / 29** | **0 / 0 / 0** |
| Đầu pitch −30° | 112,9 / 294,1 / 408 | 114,9 / 288,5 / 379 | **2,5 / 187,8 / 29** | **0 / 0 / 0** |

Đọc: **lõi râu (535 đỉnh — phần râu nhìn thấy) hết méo hoàn toàn: lệch 0 mm** khi xoay cổ
hay đầu ±30° cả yaw lẫn pitch. Toàn vùng còn TB 2,4 mm, 29/612 đỉnh > 2 mm, max ~199 mm —
chỉ còn ở biên feather mỏng nhất (b ≈ 0, xem §7). Đối chứng: đỉnh mặt Head-dominated
lệch chỉ ~2–3 mm trước sửa → thước đo đúng.

## 5. Ảnh đối chiếu trước / sau

16 ảnh, trình duyệt thật (Chromium headless, WebGL2 SwiftShader), cận cảnh râu
(`tgt=[0.01,1.22,0.12], dist=1.15`), 0 pageerror — thư mục `~/workspace/.shot-v8/`:

| Tư thế | Chính diện (front) | Nghiêng (left) |
|---|---|---|
| Nghỉ | `beard-truoc-nghi-front.png` → `beard-sau-nghi-front.png` | `beard-truoc-nghi-left.png` → `beard-sau-nghi-left.png` |
| Cổ +30° | `beard-truoc-co+30-front.png` → `beard-sau-co+30-front.png` | `beard-truoc-co+30-left.png` → `beard-sau-co+30-left.png` |
| Cổ −30° | `beard-truoc-co-30-front.png` → `beard-sau-co-30-front.png` | `beard-truoc-co-30-left.png` → `beard-sau-co-30-left.png` |
| Đầu +30° | `beard-truoc-dau+30-front.png` → `beard-sau-dau+30-front.png` | `beard-truoc-dau+30-left.png` → `beard-sau-dau+30-left.png` |

Nhìn bằng mắt: **trước** — xoay cổ/đầu 30° râu treo lệch khỏi cằm, tách khỏi mặt (đầu quay
sang phải mà râu vẫn rủ xuống-trái); **sau** — râu ôm dưới cằm, đi theo đầu, ria + râu
thành một khối liền mạch. Tư thế nghỉ trước/sau **giống hệt nhau** (đổi weight không đổi
rest pose, đúng như thiết kế).

## 6. Hàng test mới — nhóm AO (code block để điều phối viên nối vào `src/11_tests.js`)

Nhóm `AO` ("Râu & cổ"), hàm `runAO(rows)` độc lập với `selfCheck`/nhóm AB (tự đo trước →
áp râu → đo sau → hoàn tác, không qua `applyFix`). **Đã chạy thử logic này trong trình
duyệt thật: 3/3 PASS, 0 pageerror** (trước sửa cả 3 hàng đều FAIL theo ngưỡng: max Neck
lõi 0,115 > 0; lệch lõi 254,1 / 254,2 mm > 2 mm).

```js
async function runAO(rows) {
  // Nhóm AO — Râu & cổ (Đội N). Đo độc lập với selfCheck/AB: không qua applyFix.
  const A = window.BVHAPP;
  const sc = (A && typeof A.monkScene === 'function' && window.MONK_GLB_B64) ? A.monkScene() : null;
  if (!sc) { rows.push(row('AO', 'Râu & cổ · có hòa thượng mẫu để đo', 'FAIL', 'MONK_GLB_B64 thiếu')); return; }
  const before = A.MONKFIX.measureBeard(sc, {});
  if (!before.ok) { rows.push(row('AO', 'Râu & cổ · đo được vùng râu', 'FAIL', before.reason)); return; }
  const fx = A.MONKFIX.fixBeardWeights(sc, {});
  if (!fx.ok) { rows.push(row('AO', 'Râu & cổ · áp sửa weight râu chạy được', 'FAIL', fx.reason)); return; }
  const after = A.MONKFIX.measureBeard(sc, {});
  A.MONKFIX.undoBeardWeights(sc);
  // (a) đỉnh râu lõi không ăn weight Cổ sau sửa — FAIL nếu max Neck lõi > 0
  rows.push(row('AO', 'Râu & cổ · đỉnh râu lõi không ăn weight Cổ (max Neck lõi = 0 sau sửa)',
    after.ok && after.maxNeckCore === 0 ? 'PASS' : 'FAIL',
    `max Neck lõi ${before.maxNeckCore} → ${after.maxNeckCore}`, `${after.n} đỉnh · lõi ${after.core}`));
  // (b) xoay cổ ±30° râu lõi lệch < 2 mm — cách tính: lệch = |skin thật − chuyển động
  // cứng 100% theo Head| (POSE.rotateWorld cổ ±30° + SK.skinPositions), lấy max trên lõi
  rows.push(row('AO', 'Râu & cổ · xoay cổ ±30° râu lõi lệch < 2 mm',
    after.ok && after.rot['neckYaw+30'].coreMaxMm < 2 && after.rot['neckYaw-30'].coreMaxMm < 2 ? 'PASS' : 'FAIL',
    `lệch lõi max ${before.rot['neckYaw+30'].coreMaxMm} mm → ${after.rot['neckYaw+30'].coreMaxMm} mm`,
    `TB ${before.rot['neckYaw+30'].coreMeanMm} → ${after.rot['neckYaw+30'].coreMeanMm} mm`));
  // (c) xoay đầu ±30° râu đi theo đầu (lệch lõi < 2 mm) — cùng cách tính, xoay khớp Head
  rows.push(row('AO', 'Râu & cổ · xoay đầu ±30° râu đi theo đầu (lệch lõi < 2 mm)',
    after.ok && after.rot['headYaw+30'].coreMaxMm < 2 && after.rot['headYaw-30'].coreMaxMm < 2 ? 'PASS' : 'FAIL',
    `lệch lõi max ${before.rot['headYaw+30'].coreMaxMm} mm → ${after.rot['headYaw+30'].coreMaxMm} mm`,
    `TB ${before.rot['headYaw+30'].coreMeanMm} → ${after.rot['headYaw+30'].coreMeanMm} mm`));
}
```

**Vị trí chèn trong `runAll` (11_tests.js), ngay sau dòng `runAB`:**

```js
try { await runAO(rows); } catch (e) { rows.push(row('AO', 'Bộ kiểm thử Râu & cổ lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

**Kết quả chạy thử (trình duyệt thật, bản build test):**

| Hàng AO | Trước sửa | Sau sửa |
|---|---|---|
| (a) max Neck lõi = 0 | FAIL (0,115) | **PASS (0,115 → 0)** |
| (b) cổ ±30° lệch lõi < 2 mm | FAIL (max 254,1 mm) | **PASS (254,1 → 0 mm)** |
| (c) đầu ±30° lệch lõi < 2 mm | FAIL (max 254,2 mm) | **PASS (254,2 → 0 mm)** |

Lưu ý: nhóm AB đã có 6 hàng râu tương đương qua `MONKFIX.selfCheck()` (đều PASS, §8) —
AO là lớp kiểm độc lập (không phụ thuộc pipeline `applyFix`), điều phối viên có thể nối
cả hai hoặc chỉ giữ một; đừng xóa hàng AB khi nối AO (AB còn kiểm pen/twist/rò/asym).

## 7. Lỗi còn lại / giới hạn đã biết

1. **Biên feather còn lệch:** 29/612 đỉnh > 2 mm sau sửa, max ~199 mm — toàn là đỉnh ở
   rìa ngoài cùng của vùng (b ≈ 0,01–0,05, mép dưới/chóp râu và sườn râu). Nhìn từ trước,
   rìa này khuất sau khối râu chính nên không thấy méo; nhìn nghiêng sát có thể thấy
   mép râu dưới hơi trễ 1–2 frame khi quay đầu nhanh. Muốn hết hẳn phải nới lớp dày hơn,
   nhưng sẽ lôi thêm đỉnh bụng (đã thử lớp 0,03H: không cải thiện).
2. **~6–8 đỉnh bụng trước lẫn vào vùng râu** (dải y 1,0–1,1, bụng phồng tới z ≈ râu) —
   chúng nhận Head weight một phần (b < 1, ở biên feather) nên bụng trên hơi nhích theo
   đầu vài mm. Không thấy bằng mắt ở tư thế nghỉ; chỉ đo được bằng số.
3. **Chóp râu dưới y ≈ 1,08** chỉ bắt được ở dải giữa (tập A); ria mép hai bên má
   (x ±0,25, z thấp) nằm ngoài lớp trước nên không sửa — ria mép vốn đã Head-dominated
   nên không méo.
4. **Đỉnh nâu ở dải y 1,3** trong vùng là ria mép/bóng cằm (thuộc mặt) — theo đầu là đúng,
   không phải áo lẫn vào.
5. **selfCheck còn 1 FAIL có từ trước:** "Rung tay max < 8 mm" (13,7 → 13,2 mm) — thuộc
   `fixJitter` v7, nhóm AB đã quy về WARN theo thiết kế (đội K giữ cố ý); Đội N không chạm.

## 8. Kiểm lại toàn bộ (trình duyệt thật, 0 pageerror)

- `node --check` cả 2 file sửa: OK.
- `MONKFIX.selfCheck()`: **20/21** — 5 hàng râu mới + hàng đối chứng đều PASS; chỉ FAIL
  rung tay có từ trước (§7.5). (Trước khi sửa selfCheck: 18/21 rồi 19/21 — 2 lỗi do
  Đội N tự tìm ra và sửa: ngưỡng lõi > 100 sai với feather cũ; tên vai trò đối chứng
  sai `'LeftUpLeg'/'Hips'` → đúng `'upperleg_L'/'upperarm_L'/'hips'` theo `SK.roles`;
  và phát hiện `fixWeights` v7 có gradient váy áo **chủ ý** đổi weight đùi/thân
  — đo thật v1878 [1,0,0,0] → [0,3542, 0,6458] — nên hàng đối chứng giờ kiểm **riêng
  bước râu** (áp râu → so → hoàn tác), không kiểm qua `applyFix` nữa.)
- `TESTS.runAll` đầy đủ, bản build test (md5 `b34891d2…`, đã copy `samples/`; bản build
  cuối md5 `362d82ab…` chỉ khác 1 comment trong `44_monkfix.js`, selfCheck xác nhận lại
  20/21 trên bản cuối):
  **863 hàng — 815 PASS / 9 WARN / 9 FAIL / 30 INFO**, 0 pageerror.
  Bản shared gốc (md5 `1ab67ad7…`, build 05:45, **không có sửa của Đội N**):
  816 hàng — 775 PASS / 9 WARN / 2 FAIL / 30 INFO.
  - **Nhóm AB (phạm vi duy nhất Đội N chạm tới): 21 PASS → 27 PASS, 0 hàng cũ mất,
    0 hàng cũ đổi status, 0 FAIL cả hai bản.** 6 hàng mới toàn là hàng râu (§6).
  - 9 FAIL bản test: AJ ×2 (có ở **cả hai bản** — có từ trước, thuộc Skeleton AI);
    X, K, W, Z ×2, AH ×2 chỉ có ở bản test — đều thuộc nhóm **không gọi MONKFIX**,
    xuất hiện cùng các tích hợp khác sau build 05:45 (bộ test tăng 816 → 863 hàng).
    Không FAIL nào do file Đội N gây ra (chỉ sửa `44_monkfix.js` + `45_ui_monkfix.js`).
  - **K FAIL cần đội H xem:** `runCtrl` trong `11_tests.js:309` dùng biến `A` trần
    (`const monkSc = (A && typeof A.monkScene === ...)`) mà không khai báo
    (`ReferenceError: A is not defined`) — lỗi trong code test của đội H, không phải
    do Đội N (Đội N không sửa `11_tests.js`).
  - W FAIL: nhóm cũ 267/279 PASS (baseline 270) — thuộc vòng import v8, không liên quan râu.

## 9. UI (`src/45_ui_monkfix.js`)

- Nút **`Sửa weight râu (theo đầu)`** (`mfBeard`) — chạy `fixBeardWeights`, in bảng
  trước/sau (số đỉnh/lõi, max Neck, lệch cổ/đầu).
- Nút **`Hoàn tác râu`** (`mfBeardUndo`) + **`Đo râu`** (`mfBeardMeasure`) — đo không sửa.
- Dòng râu thêm vào kết quả nút `mfApply` (áp toàn bộ).

## 10. Ghi chú cho điều phối viên

- Chỉ nối code block §6 vào `11_tests.js` (hàm `runAO` + 1 dòng gọi trong `runAll`);
  không cần sửa gì khác. Sau khi build lại, kỳ vọng bộ test tăng 863 → 866 hàng
  (3 hàng AO mới, đều PASS theo số đo trên).
- `RIG.bind` (`09_rig.js`) **không cần chạm** — fix làm ở tầng weight sau bind, đủ sửa lỗi.
- Bản build test ở `~/workspace/.shot-v8/beard-build/` (kèm `samples/` để nhóm W chạy đủ);
  **không** chạy `build.py` trong thư mục chung, **không** đẩy GitHub.
- Probe/script kiểm chứng: `~/workspace/.shot-v8/run_beard_verify.js` (số đo + 16 ảnh),
  `run_beard_selfcheck.js`, `run_beard_runall.js`, `run_beard_ao.js`, `run_beard_ctrl.js`;
  kết quả JSON: `beard-verify.json`, `beard-runall-testbuild.json`,
  `beard-runall-shared.json`.
