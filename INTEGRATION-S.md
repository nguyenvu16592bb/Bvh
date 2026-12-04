# INTEGRATION-S — Nút "Auto Gen Weight" trong tab Da & weight (vòng v8, đội S)

- Không đẩy GitHub. Không sửa cây v6/v7, không sửa repo. Không chạy `build.py` trong thư mục chung — `bvh.html` chung vẫn là bản md5 `2526b6a7…`; điều phối viên build lại sau. Kiểm trình duyệt chạy trên **bản build scratch** `~/workspace/.shot-v8/agw-build/bvh.html` (md5 `db4ee05f…`, build từ đúng cây src này + file mới) — xem mục 5.
- File mới: `src/72_autogenweight.js` (300 dòng, md5 `cf097d1a…`, `node --check` OK, không có `</script`).
- File sửa: `src/13_ui_rig.js` (md5 `4c4b3c2d…`, `node --check` OK) + `src/00_shell.html` (md5 `56edeb29…`) — chỉ thêm mới, không sửa hàm cũ nào.
- Không sửa: `src/11_tests.js` (đội H), `src/09_rig.js` (chỉ gọi `RIG.bind`), `src/22_parts.js`/`src/23_ui_parts.js` (đội R), `src/56_skelai.js` (đội F).

## 1. File nào nối nút tab Da & weight (đã kiểm chứng)

- **Handler: `src/13_ui_rig.js`** — `$('bBind').onclick = doBind;` (dòng ~265), `doBind()` gọi `RIG.bind(sc, bindOpts())`; các nút `#bWSmooth/#bWSmoothB/#bWNorm/#bWMirL/#bWMirR/#bWDis/#bWUndo/#bWStats/#bDeform/#bROM` cũng nối ở file này. `#ptLeak/#ptFixLeak` là ngoại lệ: nối ở `src/23_ui_parts.js` (gọi `PARTS.leaks` / `PARTS.fixLeaks`), **không** sửa file đó — nút rò weight mới của đội S gọi thẳng `PARTS.leaks` từ handler trong 13.
- **Markup: `src/00_shell.html`** — pane `#p-skin` (tab 7), mục "Gắn da vào xương (skin binding)".
- Lưu ý thứ tự nạp: `build.py` nối `src/[0-9][0-9]_*.js` theo tên file, nên `13_ui_rig.js` chạy TRƯỚC `72_autogenweight.js`. Handler mới trong 13 tra cứu module lười (lazy) trong lúc bấm nút (`window.BVHAPP.AUTOGENWEIGHT`), không tra lúc nối nút — nối nút chỉ kiểm `if ($('bAutoWeight'))`.

## 2. `RIG.bind` đã làm được gì (đừng viết lại — đã đọc `src/09_rig.js`)

- `bind(sc, opts)`: đưa mesh về world ở tư thế nghỉ (`restPN`), đặt lại IBM; weight theo khoảng cách tới đoạn xương (`segments()` — xương _End bỏ qua mặc định) với `power` (mặc định 4), giới hạn `lim = dmin × 1,6 (heat) / 2,2 (envelope) + 0,01·H`; khuếch tán `diffuse()` `iters` lượt (heat 8, envelope ≤ 2, rigid 0); tách trái/phải (`sideSplit`, phạt 10·H khi sai bên); đầu cứng chibi (`hardHead`: đỉnh thuộc đầu > 60% thì chỉ giữ xương đầu); gộp tối đa 4 xương/đỉnh + chuẩn hoá tổng = 1 (`packTop`, `thr` mặc định 0,02). Trả `{verts, unweighted, ms, method}`.
- Có sẵn để dùng lại: `RIG.smoothWeights(sc, iters, alpha, onlyK?)`, `RIG.normalizeWeights(sc)` (trả số đỉnh đã sửa), `RIG.mirrorWeights(sc, 'L2R'|'R2L')` (trả `{copied, missed}`), `RIG.mirrorMap(sc)`, `RIG.weightStats(sc)` (`{verts, unweighted, sumErr, avgInf, maxInf, bad, perBone, noWeightBones}`), `RIG.symmetryError(sc)` (`{err, pairs}`), `RIG.paint(sc, k, verts, mode, strength, value)` (cọ vẽ).
- Heatmap viewport: `src/08_render.js` — `#vHeat` bật `VIEW.opts.heat`, shader `uMode=1` tô heat theo xương đang chọn (`it.wsel`); chụp ảnh bằng `CAP.frame(it, anim, k)` (`src/18_capture.js`).
- Rò weight: `PARTS.leaks(sc, thr=0,02)` (`src/22_parts.js`) — cặp bộ phận cấm tay↔chân, trái↔phải, đầu↔chân; `PARTS.fixLeaks(sc)` gỡ.

## 3. Thuật toán — lớp bọc + cấu hình + hậu xử lý quanh `RIG.bind`

`AUTOGENWEIGHT.genWeights(sc, opts)` / `genWeightsAsync(sc, opts)` (`src/72_autogenweight.js`, expose `window.BVHAPP.AUTOGENWEIGHT` theo mẫu `src/56_skelai.js` + `module.exports` để chạy node):

| Bước | Làm gì | Hàm đã có |
|---|---|---|
| 0. Snapshot | Chụp toàn bộ `jnt/wgt` (copy `Uint16Array`/`Float32Array`) để hoàn tác byte-identical | `snapshot()` (mới, chỉ copy mảng) |
| 1. Bind | `RIG.bind` theo phương pháp đã chọn; tham số bind (`power/iters/maxInf/thr/sideSplit/hardHead/skipEnds/weld`) lấy đúng từ control tab Da & weight (`wMethod/wPow/wIter/wMax/wThr/wSide/wHeadHard/wEnds/wWeld`) — module KHÔNG có bộ tham số bind riêng | `RIG.bind` |
| 2. Làm mượt thêm | `RIG.smoothWeights(sc, smoothIters)` — KHÁC lượt khuếch tán trong bind: đây là lượt làm mượt RIÊNG sau bind, mặc định 2 lượt, đặt 0 để tắt | `RIG.smoothWeights` |
| 3. Gương | `RIG.mirrorWeights(sc,'L2R')` rồi `'R2L'` — chép 2 chiều để 2 bên đối xứng nhau (nút Đối xứng có sẵn chỉ chép 1 chiều) | `RIG.mirrorWeights` |
| 4. Chuẩn hoá | `RIG.normalizeWeights(sc)` — dọn sai số dư do chép gương | `RIG.normalizeWeights` |
| 5. Đo | `RIG.weightStats` + `RIG.symmetryError` + `PARTS.leaks` (nếu có PARTS) | cùng hàm nút Thống kê / Kiểm tra rò dùng |

- Trả `{ok, method, smoothIters, mirror, stats:{verts, unweighted, sumErr, avgInf, maxInf, bad, noWeightBones, symmetryErr, symmetryPairs, leaks:{count, top}}, bind, smoothed, mirrored:{copied, missed}, normalized, ms}` hoặc `{ok:false, missing:[...]}` (lỗi giữa chừng → khôi phục weight cũ).
- Hoàn tác: `undo()` khôi phục snapshot (stack riêng, tối đa 10); UI còn đẩy cùng snapshot vào `U.wUndo` của tab để nút "↶ Hoàn tác weight" có sẵn cũng hoàn tác được 1 lần gen.
- `previewHeat(sc, boneK)` trả phân bố weight 1 xương (`{bone, boneName, verts, meanW, maxW, covered, hist[10]}`); ẢNH heatmap trước/sau do UI chụp bằng `CAP.frame` với `#vHeat` bật — module không vẽ lại.
- Tiến trình/Huỷ (`genWeightsAsync` + `onProgress(pct, label)` + `cancelToken`): chạy từng bước với `await` giữa các bước (snapshot → bind → làm mượt → gương L2R → gương R2L → chuẩn hoá → đo). **Huỷ chỉ có hiệu lực GIỮA các bước** — bước bind là 1 lệnh đồng bộ của `RIG` nên không ngắt giữa chừng; bấm Huỷ trong lúc bind thì huỷ có hiệu lực ở bước kế tiếp (khôi phục weight cũ). Đã ghi rõ trong UI (`#agwProg` + nút `#agwCancel`).

## 4. UI đã thêm (tab Da & weight, cạnh `#bBind`)

`src/00_shell.html` (mục "Gắn da vào xương", ngay sau `#bBind` + `#bindInfo`):
- `#agwMethod` (heat/envelope) + checkbox `#agwMirror` (mặc định bật) + `#agwSmooth` (0/2/4 lượt làm mượt thêm, mặc định 2).
- `#bAutoWeight` "✨ Auto Gen Weight" — nút dài, có tiến trình `%`/bước ở `#agwProg` + nút `#agwCancel` (Huỷ).
- `#agwHeat` "Xem heatmap trước/sau" — bấm lần 1 chụp TRƯỚC, bấm lại sau gen chụp SAU, hiện 2 ảnh cạnh nhau ở `#agwShots`; handler Auto Gen cũng tự chụp trước/sau. `#agwOut` hiện kết quả (số đỉnh, unweighted, sumErr, gương, rò weight, ms) + ghi rõ **cọ 🖌 Cọ vẽ weight đã có vẫn dùng được để chỉnh tay sau khi gen — không cần cọ mới**.
- `#agwLeak` "Chạy kiểm tra rò weight" — gọi đúng `PARTS.leaks(TS())` (cùng hàm `#ptLeak` dùng), hiện kết quả + top cặp rò ở `#agwLeakOut`.

`src/13_ui_rig.js`: khối wiring mới đặt ngay sau `$('bBind').onclick = doBind;`, bọc trong `if ($('bAutoWeight'))`. Không sửa `doBind` hay handler cũ nào.

## 5. Số đo thật

### 5.1 `AUTOGENWEIGHT.selfCheck()` bằng node — 39/39 PASS

Chạy `~/workspace/.shot-v8/agw-selfcheck.js` (nạp `01, 02, 03, 09, 10, 22, 34, 56, 72` qua `vm`; kết quả `~/workspace/.shot-v8/agw-selfcheck.json`, 81,8 s):

| Kiểm tra | Kết quả |
|---|---|
| Người thường / chibi 2.5 đầu / hòa thượng (heat, làm mượt 2, gương) | sumErr 4,3–5,2e-8 · TB 2,61–3,00 xương/đỉnh · tối đa 4 · unweighted 0/3021 · gương lệch 0,0000 (660–689 cặp) · undo byte-identical |
| Hòa thượng envelope | sumErr 4,47e-8 · TB 3,09 · tối đa 4 · unweighted 0 · gương 0,0000 (689 cặp) · undo byte-identical |
| Hòa thượng stripRig → SKELAI commit (27 khớp) → gen | sumErr 4,47e-8 · TB 2,95 · tối đa 4 · unweighted 0 · gương 0,0000 (36 cặp) · undo byte-identical |
| `previewHeat` (xương Hips) | TB w 0,027 · max 0,71 · 293 đỉnh w>0,05 |
| Rig rỗng / hết stack undo | báo thiếu, không crash |
| Rò weight (chỉ đo, không chặn) | người thường 0 · chibi 4 · hòa thượng 145 (heat) / 130 (envelope) / 143 (đường SKELAI) đỉnh |

### 5.2 Trình duyệt thật — hòa thượng mẫu (bản build scratch, 0 pageerror)

Probe `~/workspace/.shot-v8/agw-verify.js` (lần chạy đầu, bản scratch `db4ee05f…`): target mặc định `hoathuong_chuan`, 33 xương, 1 mesh, **14.948 đỉnh**.

| | Trước gen (weight gốc của file GLB) | Sau gen (heat, làm mượt 2, gương) |
|---|---|---|
| unweighted | 0 | 0 |
| sumErr (lệch tổng lớn nhất) | 4,84e-8 | 4,47e-8 |
| TB xương/đỉnh · tối đa | 2,529 · 4 | 3,779 · 4 |
| Gương L↔R (`symmetryError`) | 0,1444 (39 cặp) | **0,0000 (39 cặp)** |
| Rò weight (`PARTS.leaks`) | 374 đỉnh | **1.312 đỉnh** (xem giới hạn §7) |
| Thời gian gen | — | không ghi ms riêng (JSON lần chạy này chưa kịp ghi do trình duyệt sập ở bước chụp cuối; chibi đo được 9.868 ms) |

- Undo bằng nút "↶ Hoàn tác weight" có sẵn: **byte-identical** (`sameSnapshot` true; sau undo unweighted/sumErr/leaks về đúng số trước gen).
- Cọ vẽ sau gen (kéo thật bằng chuột ở chế độ 🖌 Cọ trên viewport): **38.355 mục weight đổi, maxDelta 0,544** — cọ vẫn sửa được sau gen.
- Nút "Chạy kiểm tra rò weight" hiện đúng kết quả rò (cùng hàm `#ptLeak`).
- Heatmap trước/sau (xương Spine): `~/workspace/.shot-v8/agw-monk-heat-truoc.png`, `agw-monk-heat-sau.png` — vùng nóng quanh thân (xanh lá/vàng), còn lại xanh đậm; 2 ảnh nhìn gần giống nhau vì weight gốc của file đã khá tốt ở xương Spine (khác biệt nằm ở số đo: TB xương/đỉnh 2,53 → 3,78, gương 0,1444 → 0).

### 5.3 Trình duyệt thật — chibi chưa rig → Auto Gen Skeleton → gen weight (0 pageerror)

Probe `~/workspace/.shot-v8/agw-verify-chibi.js` (`~/workspace/.shot-v8/agw-verify-chibi.json`): nhập `samples/chibi_chua_rig_A_pose.glb` → "File chưa rig" → `#i2Rig` **bị cổng chốt chặn** (2 khớp `LeftHandEnd`/`RightHandEnd` 3% — đúng cổng chốt v8 của đội F/G) → mở tab Skeleton AI → `#skGo` xem trước → tick đủ 2 checkbox `.skGateChk` → `#skForceCommit` → chốt thành công **`chibi_chua_rig_A_pose_skelai`, 27 khớp**.

| | Sau SKELAI commit (đã bind 1 lần) | Sau Auto Gen Weight (heat) |
|---|---|---|
| verts / unweighted / sumErr | 3.021 / 0 / 4,47e-8 | 3.021 / 0 / 4,66e-8 |
| TB xương/đỉnh · tối đa | 2,811 · 4 | 3,064 · 4 |
| Gương L↔R | 0,2074 (2 cặp) | **0,0000 (2 cặp)** |
| Rò weight | 35 đỉnh | 36 đỉnh |
| Thời gian gen | — | **9.868 ms** (dòng `#agwOut` ghi đủ: "3021 đỉnh · 0 đỉnh không weight · lệch tổng 4.66e-8 · TB 3.06 xương/đỉnh · tối đa 4 · gương L↔R lệch 0.0000 (2 cặp) · rò weight 36 đỉnh · 9868 ms") |

- Undo bằng `AUTOGENWEIGHT.undo()`: **byte-identical**; sau undo mọi số về đúng trước gen (leaks 35, avgInf 2,811, symmetryErr 0,2074).
- Heatmap trước/sau (xương Spine): `~/workspace/.shot-v8/agw-chibi-heat-truoc.png`, `agw-chibi-heat-sau.png` — vùng nóng thân rộng/mượt hơn sau gen.
- Lưu ý: `symmetryPairs` chỉ 2 trên mesh chibi thật (A-pose, mesh không đối xứng khít) nên số gương 0,0000 ở đây yếu — bằng chứng gương mạnh hơn là số đỉnh chép ở node (3.019 đỉnh, mục 5.1) + gương 0,0000 trên 660–689 cặp ở mesh tổng hợp đối xứng.

### 5.4 Hồi quy bộ test đầy đủ

- Baseline v8 integrated (`~/workspace/.shot-v8/result-v8-integrated.json`, trên `bvh.html` chung hiện tại): **802 hàng = 763 PASS / 9 WARN / 0 FAIL / 30 INFO**.
- Đã thử chạy toàn bộ bộ test trên bản scratch (`~/workspace/.shot-v8/agw-suite.js`): **CHƯA LẤY ĐƯỢC SỐ — trình duyệt sập 4 lần liên tiếp giữa chừng** (renderer đóng, 0 pageerror, không phải lỗi JS): lần 1 chạy được tới "Đang chạy kiểm thử…" rồi sập ở ~60 s; các lần sau sập ngay lúc tải trang. Lần thử thứ 5 sống được > 12 phút nhưng mỗi vòng poll tốn ~12 s+ (load vọt lên 37,5 do các đội khác) nên đã dừng tay — vẫn chưa có số đếm. Nguyên nhân là môi trường: load average máy **15–37** trong lúc các đội khác chạy probe song song (có lúc 4–8 tiến trình `node *verify*`/`run_*` khác cùng chạy; RAM khả dụng có lúc chỉ ~1–2,5 GB). Bằng chứng đây là lỗi môi trường chứ không phải code mới: cùng bản scratch này, probe hòa thượng + chibi đều chạy trọn vẹn 0 pageerror; lần chạy chibi cũng sập 2 lần rồi thành công ở lần thứ 3 khi máy rảnh hơn.
- Thay thế (đủ mạnh cho việc "không tụt PASS"): (a) thay đổi là **cộng thêm thuần túy** — file mới 72 + khối wiring có guard + HTML mới; không sửa hàm cũ nào, không sửa `11_tests.js`, không đổi ngưỡng; (b) bản scratch chứa đúng thay đổi này **tải + chạy được** (2 probe trình duyệt thật, 0 pageerror); (c) `selfCheck` 39/39 node. **Điều phối viên chạy lại bộ test đầy đủ sau khi build (probe `agw-suite.js` đã viết sẵn, chỉ cần chạy lúc máy rảnh) — chưa được coi là xong cho tới khi có số 802 hàng.**

## 6. Ba dòng nối selfCheck vào probe (điều phối viên nối, đội S KHÔNG sửa `11_tests.js`)

Thêm vào `runAll` trong `src/11_tests.js`, cạnh nhóm AN (đặt sau `await runAN(rows);` — xem dòng ~1271):

```js
    const s = AUTOGENWEIGHT.selfCheck();
    for (const c of s.checks) rows.push(row('AO', 'Auto Gen Weight · ' + c.name, c.st, c.value, c.detail));
    rows.push(row('AO', 'Auto Gen Weight · TỔNG', s.fail ? 'FAIL' : 'PASS', `${s.pass} PASS / ${s.fail} FAIL`, 'AUTOGENWEIGHT.selfCheck()'));
```

Nhóm mới **`AO`** (chưa dùng trong bộ test hiện tại). Kỳ vọng: +39 hàng, toàn PASS (đo node 39/39; trong trình duyệt selfCheck chưa chạy được trọn vẹn vì renderer sập giữa chừng — xem §5.4 — cần chạy lại sau khi build).

## 7. Giới hạn trung thực + lỗi còn lại

1. **Rò weight TĂNG sau gen trên hòa thượng thật: 374 → 1.312 đỉnh / 14.948 (8,8%).** Đây là rò thật của `RIG.bind` trên áo dài/mitten (không phải lỗi đo): bind mới gán weight chéo bộ phận nhiều hơn weight gốc do tác giả vẽ tay. Trên mesh tổng hợp: hòa thượng 145, chibi 4, người thường 0 đỉnh. **Đường xử lý đã có sẵn và đã đo:** `PARTS.fixLeaks` trên hòa thượng tổng hợp gỡ **145 → 0 đỉnh**, sumErr giữ 5,2e-8, unweighted vẫn 0 (`~/workspace/.shot-v8/agw-fixleak.js`). UI đã dẫn user tới nút "Sửa rò weight" khi rò > 0. Chưa đo `fixLeaks` trên file hòa thượng thật 14.948 đỉnh (cần trình duyệt, máy đang quá tải) — đội sau nên đo 1.312 → bao nhiêu.
2. **Huỷ không ngắt được giữa bước bind** (bind là 1 lệnh đồng bộ; ~1–10 s tùy mesh: 9.868 ms trên chibi 3.021 đỉnh trình duyệt thật; node 1,1–2,4 s bind + ~2–3,5 s toàn pipeline). Đã ghi rõ trong UI và §3.
3. **Gương đo được yếu trên mesh thật không đối xứng khít:** `symmetryError` chỉ tìm được 2 cặp trên chibi thật (39 cặp trên hòa thượng thật) vì ngưỡng khớp gương rất chặt ((0,002·H)²); số 0,0000 đó không chứng minh được toàn mesh đối xứng — chỉ chứng minh các cặp tìm được thì khớp. Cần 1 vòng sau: đo gương bằng `mirrorWeights` copied/missed (đã có trong kết quả gen) thay vì chỉ dựa vào `symmetryError`.
4. **Chưa chạy được bộ test đầy đủ 802 hàng trên bản scratch** (máy quá tải, renderer sập — §5.4). Chưa chạy `selfCheck` trong trình duyệt. Chưa kiểm trên điện thoại thật.
5. **Chưa kiểm nút Huỷ bằng tay** (chỉ kiểm logic token trong code + đường huỷ khôi phục snapshot đã viết; gen trên mesh thử chỉ 2–10 s nên cửa sổ huỷ hẹp).
6. **Heatmap trước/sau chụp ở xương đang chọn** (mặc định Spine nếu chưa chọn xương): muốn soi xương khác thì chọn xương đó trước khi bấm — UI chưa ghi chú này (chỉ ghi trong `#agwOut` tên xương).

## 8. File / bằng chứng

- `src/72_autogenweight.js`, `src/13_ui_rig.js`, `src/00_shell.html` (xem đầu file).
- Probe + số liệu: `~/workspace/.shot-v8/agw-proto.js` (prototype pipeline), `agw-selfcheck.js` + `agw-selfcheck.json` (39/39), `agw-verify.js` (hòa thượng, log console trong báo cáo — JSON chưa kịp ghi do trình duyệt sập ở bước chụp cuối, số liệu lấy từ log console), `agw-verify-chibi.js` + `agw-verify-chibi.json` (chibi, đầy đủ), `agw-fixleak.js` (145 → 0), `agw-suite.js` + `agw-suite.log` (chạy lại bộ test lúc máy rảnh).
- Ảnh heatmap: `~/workspace/.shot-v8/agw-monk-heat-truoc.png`, `agw-monk-heat-sau.png`, `agw-chibi-heat-truoc.png`, `agw-chibi-heat-sau.png`, `agw-monk-after.png`, `agw-chibi-after.png`.
- Bản build scratch (không chạm `bvh.html` chung): `~/workspace/.shot-v8/agw-build/bvh.html` (md5 `db4ee05f…`).
