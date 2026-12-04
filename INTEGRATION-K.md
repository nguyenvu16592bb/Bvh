# INTEGRATION-K.md — Nối đội K (v8): Auto Gen Mesh — làm lại mesh sau test

Đội K chỉ tạo mới 2 file, không sửa file nào khác (kể cả `src/11_tests.js` —
đội H đang sửa; điều phối viên chỉ nối đúng 3 dòng ở mục (c) dưới).
Base: cây v7 + vòng import v8, `bvh.html` md5 `8a63c271…` lúc bắt đầu.
Tất cả tên hàm / số đo dưới đây đều là tên thật, số thật đã đo — không bịa.

## File đội K đã giao (đã build scratch + kiểm bằng trình duyệt thật)

- `src/67_autogenmesh.js` — global `AUTOGENMESH` (đăng ký `window.BVHAPP.AUTOGENMESH`).
  API: `analyzeMesh(sc)`, `extractFlaggedRegions(testResults, sc)`,
  `genMesh(sc, opts, testResults, hooks)` (async), `preview(sc, opts, testResults)`,
  `getPreview()`, `apply()`, `undo()`, `undoDepth()`, `isApplied()`,
  `retest(sc)`, `selfCheck()` (async).
  Hằng: `MAX_DEV_MM = 10`, `P95_DEV_MM = 3`, `MIN_TRIS = 200`, `CHUNK = 400`, `MAX_INF = 4`.
- `src/68_ui_autogenmesh.js` — IIFE, tab "🧩 Auto Gen Mesh"
  (`button[data-t="autogenmesh"]`, chèn trước nút help, pane `#p-autogenmesh`),
  theo mẫu `src/57_ui_skelai.js`; không sửa shell.
  Có: chọn target tris (100%/75%/50%/25% + nhập số), Phân tích mesh,
  "Lấy vùng lỗi từ bộ test rig", Xem trước / Áp dụng / Hoàn tác,
  toggle Xem cũ / Xem mới, "Chụp ảnh trước/sau" (qua `CAP.frame`),
  "Kiểm lại bằng bộ test rig", Self-check. Nút dài có thanh tiến trình
  (% / bước / thời gian đã chạy / nút Hủy — hủy được kiểm tra giữa các chunk).
- Build: `python3 build.py` tự nối file theo thứ tự số — `67`/`68` đã vào
  build scratch, không sửa `build.py`. Không `</script` trong JS.
  `node --check` cả 2 file đều PASS.

## (a) Thuật toán decimate đã chọn + cổng lệch

- **Không dùng quadric error** (cần ma trận 4×4/đỉnh + heap — quá nặng cho
  trang 1 file). Dùng **greedy edge-collapse theo chi phí
  "độ dài cạnh × (1 + 2·độ gập mặt kề)"** (độ gập = 1 − cos góc 2 normal mặt);
  cạnh biên phạt ×1,5 để khỏi co biên. Đỉnh mới = trung điểm 2 đầu mút.
  Weight đỉnh mới = gộp weight 2 đầu mút (cộng theo xương, giữ tối đa 4 xương,
  chuẩn hóa tổng = 1); đỉnh không weight giữ không weight.
- **Weld chỉ gộp đỉnh trùng vị trí + UV + normal** (UV làm tròn 1e-4, normal
  0,01). Đỉnh trùng vị trí nhưng khác UV/normal là đường may UV / cạnh cứng —
  KHÔNG gộp (bản đầu gộp theo vị trí đã làm nhòe texture: 7.768 đỉnh; sau sửa
  chỉ còn 32 đỉnh weld được trên hòa thượng, ảnh trước/sau giữ nguyên texture).
- **Cổng lệch hình học** (học cổng Retopology của studio 3D-Model):
  collapse theo chunk 400 cạnh; sau mỗi chunk đo mọi đỉnh mới dời so với mặt
  gốc (khoảng cách điểm–tam giác, Ericson 5.1.5, dạng scalar không cấp phát mảng);
  nếu **max > 10 mm hoặc p95 > 3 mm hoặc có đỉnh không đo được** → hoàn lại
  cả chunk, dừng decimate, giữ lưới tới trước chunk đó. Mesh < 200 tris không
  bao giờ giảm. Chunk cuối giới hạn số cạnh gộp ≤ số tris còn thừa (mỗi collapse
  xóa ≥1 tri) để không vượt quá đích.
- **Đo lệch nhanh:** chỉ số mặt gốc bằng lưới ô (ô = max(0,01 m; 0,02·chiều cao),
  khóa ô dạng số nguyên pack 3 chỉ số, tam giác phủ > 256 ô vào danh sách
  `bigTris` luôn kiểm tra; không có tam giác trong tầm thì dùng đỉnh gốc gần
  nhất trong bán kính 2 ô làm ước lượng trên; vẫn không có thì "không đo được").
  Đã kiểm trong node với brute force trên mesh hòa thượng thật: lưới 0,000 mm,
  trung điểm cạnh 0,000 mm, 0 đỉnh không đo được.
- **Hiệu năng (đo thật):** hòa thượng 14.500 tris về 50% mất ~62 s trong trình
  duyệt VM chia sẻ tải nặng (node: 3,8–34 s tùy tải VM), heap giữ ~40 MB.
  Hai tối ưu bắt buộc đã làm: `pointTriDist`/`segDist` dạng scalar + `hyp3`
  thay `Math.hypot` (bản dùng mảng làm GC thrash, tab chết khi decimate);
  khóa grid số nguyên thay cho chuỗi.
- **Lỗi đã sửa trong lúc kiểm (ghi để khỏi đào lại):**
  `pointTriDist` trả NaN trên tam giác suy biến (nhánh `vc`: `d1/(d1-d3)` =
  0/0 khi cạnh ab = 0) → `Math.min(best, NaN)` = NaN làm cổng hoàn chunk;
  đã sửa bằng đo khoảng cách tới 3 cạnh khi diện tích ~0 + `query` bỏ qua
  kết quả không hữu hạn. `test_ptd.js`: 0/20.000 lệch so với brute force
  lấy mẫu dày (sau sửa vẫn 0/20.000).

## (b) Vùng lỗi lấy từ test nào + vùng nào không xác định được

`genMesh(sc, opts, testResults)` nhận kết quả test làm ĐẦU VÀO, không tự chạy
test lén. Chấp nhận 3 dạng: mảng `ADV.analyze`, `{results:[...]}` của
`RIGCHECK.runRigTests`, `{fails, warns}` của `SKELAI.runRigTest`.
Vùng lỗi được **bảo vệ khi giảm lưới** (không collapse cạnh chạm vùng lỗi,
giữ mật độ) + **làm mượt Laplacian CHỈ trong vùng lỗi** (mặc định sức mạnh 0,3,
2 vòng, tối đa 2 mm/vòng).

| Vùng | Lấy từ test nào | Xác định được đỉnh? |
|---|---|---|
| `weight_rò` | `t_skin_unweighted`, `tr_skin`, `unw` — đỉnh chưa gắn weight (tổng < 0,5) + đỉnh rò (tiêu chí TƯƠNG ĐỐI của đội K, ghi rõ trong code — không phải ngưỡng của bộ test: xương chủ đạo w > 0,3 nhưng xa đoạn xương gần nhất > 2× và > 2% chiều cao) | CÓ (vị trí đỉnh) |
| `weight_lệch` | `t_skin_sum`, `wsum` — \|tổng − 1\| > 0,05 | CÓ (vị trí đỉnh) |
| `weight_quá_4_xương` | test báo quá 4 xương/đỉnh | KHÔNG — định dạng trang chỉ lưu tối đa 4 xương/đỉnh nên không có đỉnh nào để định vị |
| Mọi FAIL/WARN khác (cây xương, vai trò, đối xứng, ngón tay…) | id test bất kỳ | KHÔNG — ghi rõ `verts: 0` + note "không xác định được vùng đỉnh từ kết quả test này" |
| **Xuyên thân / biến dạng** | — | **KHÔNG CÓ test nào trong `RIGTESTS` (`src/34_rigcheck.js`) hay `ADV.analyze` (`src/17_adv.js`) báo xuyên thân hay biến dạng theo từng đỉnh, và không test nào trả vị trí đỉnh** — nên tính năng KHÔNG bịa vùng xuyên/biến dạng; report ghi rõ điều này trong `sourceNote` |

Trên hòa thượng thật, baseline chỉ có 1 WARN là `test:m_fingers` (ngón tay)
→ vùng duy nhất, `verts: 0`, không xác định được — nên `protectedVerts = 0`,
`smoothedVerts = 0` trong lần đo này (đúng thiết kế, không phải lỗi).
`analyzeMesh` đo thêm 384 đỉnh weight rò (nhiều nhất `mixamorig:Hips` 278,
`mixamorig:RightShoulder` 45) — đó là số liệu PHÂN TÍCH, không phải vùng
test, nên `genMesh` không tự lấy làm vùng bảo vệ (chỉ vùng từ `testResults`
truyền vào mới được bảo vệ).

## (c) Nối `AUTOGENMESH.selfCheck()` vào `runAll` — ĐÚNG 3 DÒNG

Nhóm test: **`AR`** (đã kiểm: `AO` đã bị đội S + đội vũ khí nhận,
`AP` đội T, `AQ` đội U — `AR` còn trống trong `src/11_tests.js`,
mọi `INTEGRATION-*.md` và `src/*.js`).

`AUTOGENMESH.selfCheck()` là **async** (genMesh yield giữa các chunk) nên
BẮT BUỘC `await`; `runAll` đã là `async` nên `await` chạy được. `selfCheck`
tự tạo scene tổng hợp riêng (`RIG.build`), không đụng target đang mở, trả
`{pass, fail, total, checks}` với mỗi check `{id, name, st, value, detail}`
— cùng dạng `SKELAI.selfCheck()` mà `runAI` đang dùng. Chạy mất ~7,5 s
trong trình duyệt (lưới tổng hợp 800 tris) — bộ test sẽ chậm thêm chừng đó.
`AUTOGENMESH` (file 67) nạp SAU file 11 trong bundle như `SKELAI` (56) và
`IMPORT2` (58) — chỉ được gọi lúc `runAll` chạy (sau khi cả bundle đã nạp)
nên không lỗi "chưa định nghĩa", cùng mẫu `runAI`/`runAJ`.

Chèn đúng 3 dòng sau vào `src/11_tests.js`, trong `runAll`, **ngay sau dòng
1318** (lệnh gọi `runAK`) và **trước dòng 1319** (lệnh gọi `SNAPSHOT.runTests`):

```js
    try { const s = await AUTOGENMESH.selfCheck();
      for (const c of s.checks) rows.push(row('AR', 'Auto Gen Mesh · ' + c.name, c.st, c.value, c.detail));
      rows.push(row('AR', 'Auto Gen Mesh · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'AUTOGENMESH.selfCheck()')); } catch (e) { rows.push(row('AR', 'Bộ kiểm thử Auto Gen Mesh lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

Sau khi nối, bộ test tăng 16 hàng nhóm AR (15 hàng kiểm + 1 hàng TỔNG).
Baseline lúc bắt đầu vòng là 802 hàng — đội K không sửa test cũ nên số này
chỉ tăng thành 818, không được tụt.

15 kiểm trong `selfCheck()` (đã đo 15/15 PASS, xem mục (d)):
`analyze-dup`, `analyze-degen`, `analyze-unused`, `gen-ok`, `gen-target`,
`gen-weld`, `gen-degen`, `gen-dev`, `gen-weight`, `gen-rig`, `preview`,
`apply`, `undo`, `small`, `regions`.

## (d) Số đo thật trên hòa thượng (trình duyệt thật, build scratch)

Target: `hoathuong_chuan`, 33 khớp, 1 mesh, 4 clip
(Idle, Run, ToanPhongCuoc_FBX, Walk). Boot: `AUTOGENMESH` có, tab + pane có.
**0 pageerror trong toàn bộ lần chạy.**

| Đo | Trước | Sau |
|---|---|---|
| Tris / verts (preview về 50%) | 14.500 / 14.948 | **7.245 / 9.298** (đích 7.250, lệch −0,07%) |
| Weld / xóa suy biến / xóa đỉnh không dùng | — | 32 / 0 / 0 |
| Collapse cạnh | — | 5.618 |
| Lệch hình học | — | **max 3,495 mm · p95 0,325 mm** (cổng 10 / 3 mm, không chặn, 0 đỉnh không đo được) |
| Weight sau gen (9.298 đỉnh) | — | **0 đỉnh lệch tổng, tối đa 4 xương/đỉnh** |
| Xương / clip | 33 / 4 | **33 / 4 (không đổi)** |
| Re-test bộ test rig | 98 điểm · 20 PASS / 1 WARN / 0 FAIL | **98 điểm · 20 PASS / 1 WARN / 0 FAIL (không đổi)** |
| Undo | — | **khôi phục đúng 14.500 tris / 14.948 verts** |
| Ảnh trước/sau (`CAP.frame`) | — | khác nhau (ảnh đã lưu), hình dáng + texture giữ nguyên, không nhòe |
| Thời gian preview 50% | — | 62,4 s trong trình duyệt (VM chia sẻ đang tải nặng) |

Phân tích mesh hòa thượng (`analyzeMesh`): đỉnh trùng weld được 32;
đỉnh trùng vị trí nhưng khác UV/normal (đường may, giữ lại) 7.768;
tam giác suy biến 0; đỉnh không dùng 0; đỉnh không weight 0;
đỉnh weight rò 384 (Hips 278, RightShoulder 45, LeftLeg 16, RightToeBase 15,
LeftShoulder 11, LeftToeBase 5, Spine2 5, LeftFoot 3, RightFoot 2,
LeftForeArm 2, RightHandIndex1 2).

`selfCheck()` trên lưới tổng hợp 20×20 (800 tris, đã chèn 20 đỉnh trùng,
3 tam giác suy biến, 2 đỉnh không dùng): **15/15 PASS** —
decimate về 398/402 tris (lệch 1,0%), lệch max 0 mm, weight tổng = 1,
khớp/clip không đổi, undo khôi phục byte-identical, mesh 50 tris không giảm.

## (e) Giới hạn trung thực (không tuyên bố quá)

- **Không phải remesh đẳng hướng thật** (isotropic remeshing): chỉ là
  edge-collapse tham lam + weld + làm mượt cục bộ; tam giác sau gen vẫn
  dài/ngắn không đều, không có bước Delaunay / CVT.
- **Không sửa được biến dạng do xương sai / tỉ lệ sai** (vd. chibi đầu to,
  tay dài): cổng lệch chỉ giữ mesh mới gần mặt gốc — mặt gốc đã sai thì
  mesh mới vẫn sai y hệt.
- **Không sửa được xuyên thân do tư thế** (tay xuyên áo trong clip):
  không test nào định vị được vùng xuyên nên không có vùng nào được
  bảo vệ/làm mượt vì xuyên; làm mượt Laplacian trong vùng lỗi chỉ làm
  mịn bề mặt, không đẩy tay ra khỏi thân.
- **Cổng lệch đo so với mặt gốc ở tư thế nghỉ (rest pose)**, không đo ở
  các tư thế clip; mesh đạt cổng ở rest pose vẫn có thể lệch khi pose mạnh.
- **Không có bảo vệ cho component < 16 tris** như retopology của 3D-Model
  (chỉ có cổng MIN_TRIS = 200 cho cả mesh).
- **Chậm trên mesh lớn trong trình duyệt**: 14.500 tris về 50% mất ~62 s
  trên VM chia sẻ tải nặng; trên điện thoại thật chưa kiểm (cần user bấm
  thử). Nút Hủy chỉ có tác dụng giữa các chunk (~1–2 s/chunk).
- **Chưa kiểm trên điện thoại thật / Chrome cũ Win7** — chỉ kiểm trên
  Chromium headless VM (`--enable-unsafe-swiftshader`).
- Trong lúc kiểm, tab trình duyệt chết 3 lần khi VM quá tải (load 12–17,
  RAM trống ~343 MB, các đội khác chạy `rigclaude_test.py` +
  `run_skelai_verify1.js` cùng lúc); khi VM nhẹ lại, cùng một luồng chạy
  hết không lỗi, heap giữ ~40 MB — không phải rò rỉ bộ nhớ của tính năng,
  nhưng điều phối viên nên build/kiểm lúc VM không quá tải.

## Kiểm tra sau khi tích hợp

1. `node --check src/67_autogenmesh.js && node --check src/68_ui_autogenmesh.js`
2. `python3 build.py` → `bvh.html` chứa `AUTOGENMESH`.
3. Mở tab "🧩 Auto Gen Mesh": nút Phân tích / Xem trước / Áp dụng / Hoàn tác
   hiện đủ; chọn 50% → Xem trước hiện báo cáo trước/sau + vùng đi lại lưới.
4. Bấm "Chạy bộ test" ở tab Kiểm thử → nhóm AR có 16 hàng, 15 PASS + TỔNG;
   tổng toàn bộ test là 818 hàng (802 + 16), không tụt hàng cũ.
