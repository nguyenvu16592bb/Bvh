# INTEGRATION-MOCAPSIM — Mô phỏng mocap từ file FBX nguồn (Đội MÔ PHỎNG MOCAP, vòng v8, repo Bvh)

- Ngày: 2026-12-04. Không đẩy GitHub.
- File mới: `src/76_mocapsim.js` (logic, ~700 dòng) + `src/77_ui_mocapsim.js` (tab/panel UI).
- Chỉ thêm nút vào 3 file, không sửa logic sẵn có: `src/37_ui_import.js` (`#imMocapSim`),
  `src/29_ui_mocap2.js` (`#m2MocapSim`), `src/75_ui_weapons.js` (`#wpMocapSim` — mục 8 mới).
- Không sửa file khác. Đặc biệt không sửa `src/11_tests.js` — hàng test nhóm **AU** viết dạng
  code block ở §9 để điều phối viên nối.
- `node --check` OK cả 5 file. Build thử: `bvh.html` 5.243 KB, 28.569 dòng, md5
  `883048ee6bab990839452f0da5b2faf9` (build scratch `~/workspace/.shot-v8/msim-build/` —
  KHÔNG phải build chung).
- Probe: `~/workspace/.shot-v8/msim-probe.js` (+ `msim-probe2.js`, `msim-probe3.js`,
  `msim-debug-foot*.js`), JSON `msim-probe.json` / `msim-probe2.json`, ảnh `msim-*.png`.
- 0 pageerror trong mọi lần probe.

## 1 · Luồng dùng

1. Nhân vật đích: nhân vật mẫu hòa thượng (mở sẵn khi tải trang) hoặc file đã nhập ở tab
   "Nhập file" (GLB/FBX đã rig).
2. Mở tab **"🎭 Mô phỏng mocap"** (hoặc bấm nút "🎭 Mô phỏng mocap…" ở tab Nhập file /
   tab Mocap / tab Vũ khí — cả 3 nút đều mở đúng panel này).
3. Mục 1: chọn 1 file **FBX nguồn** (nút chọn file, hoặc 2 file mẫu
   `samples/walk_mixamo.fbx` / `samples/walk_tripo.fbx`). File nguồn khác tên xương /
   khác số xương / khác tư thế nghỉ / khác fps / khác số frame đều mô phỏng được.
4. Mục 2: chọn clip (hoặc tick nhiều clip → "Mô phỏng hàng loạt").
5. Mục 3: chỉnh tốc độ / biên độ / khóa chân / hiệu chuẩn chibi / lật gương / nâng-hạ hông /
   làm mượt nối vòng / cắt clip / root motion → bấm "Mô phỏng clip đã chọn".
6. Mục 4: "Xem nguồn" ↔ "Xem đích" để đối chiếu (đổi target tạm thời, khôi phục được);
   "Áp kết quả lên viewport" để phát clip đã mô phỏng.
7. Mục 5–6: bảng map vai trò + số đo (chân chạm đất, nối vòng, tay xuyên thân).
8. Mục 7: mô phỏng động tác cầm vũ khí từ nguồn có vũ khí.
9. Mục 8: xuất BVH / GLB / FBX (đúng đường xuất đã có; BVH/GLB kiểm parse lại trước khi tải).
10. Mục 9: lịch sử mô phỏng (nguồn + đích + clip + cài đặt, mở lại được).

## 2 · API (`window.BVHAPP.MOCAPSIM`, module `MOCAPSIM` ở `src/76_mocapsim.js`)

| Hàm | Tham số | Trả về |
|---|---|---|
| `loadSourceBuffer(buf, name)` | ArrayBuffer + tên file `.fbx` | `{ok, name, fileName, joints, height, clips[], rolesFound}` — qua `IMPORT.parseBuffer` (FBX nhị phân 7.x qua `FBX.parse`, ASCII qua `FBX2`) |
| `loadSourceFile(file)` / `loadSourceSample(url)` | File / URL `samples/…` | như trên |
| `listSourceClips()` / `sourceSummary()` | — | tên clip / tóm tắt nguồn đang nạp |
| `buildRoleMap(srcSc, tgtSc)` | 2 scene | `{map, rows[], mapped, total, missing[], confMean}` — xem §3 |
| `simulate(clipName, tgtSc, opts)` | clip + đích + cài đặt (§4) | `{ok, anim, frames, fps, scale, roleMap, steps, measures}` — xem §4–§6 |
| `simulateAll(clipNames|'all', tgtSc, opts, onProgress)` | hàng loạt | mảng kết quả từng clip, tiến trình `{i, total, clip, pct}` |
| `simulateWeapon(clipName, tgtSc, opts)` | như simulate | như simulate + `weapon{type, mesh, …}`; nguồn không có vũ khí → `{ok:false}` + lý do rõ, không bịa |
| `detectSourceWeapon(srcSc)` | scene nguồn | `{found, type, mesh, verts, handVerts, score}` hoặc `{found:false, reason}` |
| `measureFootContact(sc, anim)` / `measureSeam(sc, anim)` / `measureHandPen(sc, anim)` | scene + clip | §5 |
| `post.{applyAmplitude, applyChibiCalib, applyFootLock, applyHipLift, trimAnim, resampleAnim, applyLoopSmooth}` | scene + clip + tham số | từng bước hậu xử lý, dùng lại được |
| `showSource(clipName)` / `showTarget()` / `applyToViewport()` | — | đổi xem nguồn ↔ đích / áp clip lên viewport |
| `exportBVH(sc, anim)` / `exportGLB(sc, anim)` / `exportFBX(sc, anim)` | scene + clip | `{ok, bytes, verify}` — BVH/GLB có kiểm parse lại; FBX ghi chú kiểm parse lại ở probe |
| `listHistory()` / `rerunHistory(id, tgtSc)` / `clearHistory()` | — | lịch sử localStorage `bvh-mocapsim-history.v1` (tối đa 20 mục) |
| `selfCheck()` | — | `{pass, fail, info, checks[]}` — chạy được cả Node lẫn trình duyệt (clip tổng hợp, không cần file) |
| `selfCheckBrowser()` | — | như trên nhưng bằng file thật (hòa thượng + 2 FBX mẫu qua `fetch samples/`) |
| `runTests(rows, row)` | bảng TESTS | đẩy hàng nhóm AU (điều phối viên nối qua `runAU`, §9) |

Cài đặt `simulate` (`DEFAULTS`): `speed: 1` (0,25–2), `amplitude: 1` (0,1–1,5),
`footLock: true`, `hipLiftMm: 0`, `loopSmooth: 4` (frame), `trimStart: 0`,
`trimEnd: null`, `mirror: false`, `chibi: true`, `root: 'auto'|'inplace'|'none'`.
`opts.srcSc` cho phép truyền scene nguồn trực tiếp (dùng cho nguồn chéo / test).

## 3 · Retarget — dùng lại, không viết mới

- **Retarget: `CTRL.retarget` (14_ctrl.js).** Cha-trước-con: duyệt xương đích theo
  `SK.order` (cha trước con), tính xoay THẾ GIỚI từng xương từ xoay thế giới của cha đã
  tính xong rồi mới suy ra xoay cục bộ. **KHÔNG dùng công thức tham khảo
  `rest⁻¹ @ src_world`** — công thức này đã chứng minh sai nặng ở xương con (lệch
  77–161°), CẤM dùng. Module này không chứa công thức retarget riêng.
- **Map xương: `CTRL.autoMap` (14_ctrl.js)** theo vai trò ngữ nghĩa (`SK.roles`).
  Hệ 23 vai trò của trang (`RIGCHECK.ROLE23`): 20 tên đã xác minh + 3 chưa xác định tên
  (không bịa tên); trong 20 tên, `root` không phải xương khớp → **21 vai trò khớp map
  được** (19 lõi/phụ + `toe_L`/`toe_R`).
- **Độ tin cậy từng khớp:** 1,0 = khớp đúng vai trò; 0,7 = khớp theo tên (qua `autoMap`
  nhưng khác vai trò); 0 = không map được (thiếu vai trò ở nguồn hoặc đích).
- **Hiệu chuẩn chibi: tham số `CHIBI.BODY_PRESETS` (48_chibi.js)** — hãm xoay cột sống về
  `spineCap`, trễ xoay đầu theo `headLag`, hạ hông theo `comDrop`. Chỉ áp khi đích là
  chibi (`CHIBI.isChibi`, đầu ≥ 15% chiều cao). Hòa thượng mẫu → preset `chibi3`
  (`spineCap` 20°, `headLag` 0,35, `comDrop` 0,015).
- **Giữ nguyên tỉ lệ đích:** `CTRL.retarget` chỉ co giãn root motion theo tỉ lệ chiều cao
  hông (đo được: Mixamo 1,82 m → Tripo chibi tỉ lệ 0,38; mesh + xương đích không đổi).
  Khác fps / khác số frame: resample frame theo fps đích (giữ fps, đổi số frame).

### Bảng map vai trò (đo thật — cả 2 FBX mẫu → hòa thượng, và Mixamo → Tripo chibi)

| Vai trò | Nguồn Mixamo | Đích hòa thượng | Tin cậy |
|---|---|---|---|
| Hông, Cột sống, Ngực, Cổ, Đầu, Vai T/P, Cánh tay T/P, Cẳng tay T/P, Bàn tay T/P, Đùi T/P, Cẳng chân T/P, Bàn chân T/P, Ngón chân T/P | đủ 21/21 | đủ 21/21 | **1,0 tất cả — 21/21, tin cậy TB 1,00, 0 vai trò thiếu** |

Cả 2 file mẫu đều là rig Mixamo/Tripo đầy đủ vai trò nên map trọn. Khớp không map được
chỉ xảy ra khi nguồn/đích thiếu vai trò (vd. file không có ngón chân) — khi đó panel
ghi rõ `tgt-missing` / `src-missing` / `unmapped` từng dòng, và `simulate` vẫn chạy với
các khớp map được (chỉ FAIL khi `mapped == 0`).

## 4 · Chỉnh sau mô phỏng (đều có UI ở mục 3 + đo được)

Thứ tự pipeline (bắt buộc, đã đo — xem §7): biên độ → hiệu chuẩn chibi → cắt clip →
tốc độ → **khóa chân → nâng/hạ hông → làm mượt nối vòng**.

- **Tốc độ phát:** resample frame (giữ fps, đổi số frame). Đo: cắt 30 frame + tốc độ 2×
  → đúng 15 frame.
- **Tỉ lệ biên độ:** slerp xoay cục bộ về tư thế nghỉ theo hệ số. Đo: biên độ 0,5 làm góc
  đùi max nhỏ hơn 75% so với biên độ 1,0 (selfCheck PASS).
- **Khóa chân:** dời hông theo Y-thế-giới để bàn chân thấp nhất chạm đúng mặt đất lúc nghỉ.
  Đo: §5.
- **Nâng/hạ hông:** cộng hằng số (mm) vào Y-thế-giới của hông.
- **Làm mượt nối vòng:** blend `nBlend` frame cuối về frame đầu (xoay slerp, tịnh tiến
  lerp). Đo: §5.
- **Cắt/trim clip:** cắt frame `[trimStart, trimEnd)` trước khi resample.
- **So sánh nguồn vs đích:** 1 nút bấm đổi qua lại ("Xem nguồn" / "Xem đích") — viewport
  của trang chỉ hiện 1 rig đích nên không mở 2 viewport cùng lúc; đã ghi rõ trong panel.
  Ảnh đối chiếu ở §6.
- **Xuất:** BVH (`BVH.write` + `BVH.parse` lại), GLB (`GLTF.write` + `GLTF.parse` lại),
  FBX (`FBX.write`, không kèm mesh; parse lại kiểm ở probe — xem §6).

## 5 · Số đo trước/sau (đo bằng trình duyệt thật trên build thử, 0 pageerror)

### a) `walk_mixamo.fbx` → hòa thượng (clip `Mocap`, 61 frame @ 30 fps, 27 xương, cao 1,82 m)

| Chỉ số | Trước mô phỏng / trước chỉnh | Sau mô phỏng (khóa chân + làm mượt 4f + chibi) |
|---|---|---|
| Chân chạm đất (bàn chân thấp nhất so với mặt đất) | **−48,8 mm** (36–60 frame chìm dưới đất; riêng retarget thô −18,8 mm, hiệu chuẩn chibi `comDrop` hạ thêm −30 mm) | **0,0 mm · 0 frame chìm dưới đất** (nâng hông tối đa 48,8 mm) |
| Tay xuyên thân (khoảng trống nhỏ nhất tay–mặt thân, hồ sơ `WEAPONS`) | — (nguồn: không đo trên mannequin) | **+139,6 mm · 0% mẫu tay dưới mặt thân** (122 mẫu) |
| Nối vòng (lệch đầu–cuối) | nguồn gốc 296,5 mm (clip đi thẳng, không phải vòng lặp) | **0,0 mm · 0,0°** (trước làm mượt 18,6 mm) |
| Map vai trò | — | 21/21 · tin cậy TB 1,00 |

### b) `walk_tripo.fbx` → hòa thượng — Y HỆT (a): cùng 61 frame, chân −48,8 → 0,0 mm,
nối vòng 0,0 mm, tay +139,6 mm / 0%. (2 file mẫu cùng 1 clip Walk 61 frame; đã kiểm
cả 2 đều parse + mô phỏng được.)

### c) Nguồn chéo — clip của chính hòa thượng làm nguồn cho hòa thượng

| Clip nguồn | Chân sau khóa | Nối vòng |
|---|---|---|
| `Run` (31f) | 0,0 mm · 0 frame chìm | 0,0 mm |
| `Walk` (39f) | 0,0 mm · 0 frame chìm | 0,0 mm |
| `Idle` (76f, qua `selfCheckBrowser`) | 0,0 mm | 0,0 mm |

### d) Đa đích — cùng nguồn `walk_mixamo.fbx` lên Tripo chibi dựng sẵn (`RIG.build chibi3`)

Chân 0,0 mm · 0 frame chìm · nối vòng 0,0 mm · map 21/21 · preset chibi3.

### e) Xuất (clip `Mocap_sim` trên hòa thượng)

| Định dạng | Dung lượng | Kiểm parse lại |
|---|---|---|
| BVH | 48.698 B | PASS — 61 frame / 35 khớp |
| GLB | 1.048.700 B | PASS — 33 khớp / 1 clip |
| FBX | 173.868 B (không mesh) | PASS — 35 khớp / clip `Mocap_sim:61f` (qua `FBX.parse` async) |

### f) Tự kiểm

- `MOCAPSIM.selfCheck()` (tổng hợp, Mixamo người thường → Tripo chibi, 40 frame):
  **9 PASS / 0 FAIL / 0 INFO** — map 21/21, đủ 40/40 frame, khóa chân −47,2 → 0,0 mm,
  nối vòng 0 mm (trước làm mượt 18,6 mm), chibi preset chibi3, BVH 23,3 KB parse lại
  40f/27 khớp, GLB 28,0 KB parse lại 27 khớp/1 clip, lịch sử lưu được, biên độ 0,5
  thu nhỏ xoay thật.
- `MOCAPSIM.selfCheckBrowser()` (file thật): **7 PASS / 0 FAIL** — nạp 2 FBX mẫu,
  chân −48,8 → 0,0 mm cả 2, nối vòng 0 mm cả 2, nguồn chéo Idle chân 0 mm.
- Hàng loạt: `simulateAll('all')` — 1/1 clip OK mỗi file; lịch sử 7 mục, mở lại
  (`rerunHistory`) OK (đúng clip, đủ 61 frame).

## 6 · Ảnh đối chiếu nguồn vs đích (frame giữa clip, trình duyệt thật)

- `~/workspace/.shot-v8/msim-source-walk_mixamo-front.png` — nguồn (mannequin, chỉ xương,
  file FBX không có mesh): giữa bước đi, 1 chân trước / 1 chân sau, tay vung ngược pha.
- `~/workspace/.shot-v8/msim-target-walk_mixamo-front.png` — đích (hòa thượng): cùng nhịp
  bước, chân trước chạm đất, tay vung ngược pha, áo cà sa + tràng hạt giữ nguyên.
- `~/workspace/.shot-v8/msim-source-walk_mixamo-left.png` /
  `~/workspace/.shot-v8/msim-target-walk_mixamo-left.png` — góc nghiêng: nguồn và đích
  cùng hướng bước, chân trước đặt phẳng đất, chân sau nhón gót.
- 4 ảnh tương tự cho `walk_tripo`: `msim-{source,target}-walk_tripo-{front,left}.png`.
- Đã xem bằng mắt: tư thế đích khớp nhịp nguồn, 2 bàn chân ở mặt đất, không biến dạng
  rõ (đầu to / áo dài của hòa thượng giữ nguyên — không kéo giãn theo nguồn).

## 7 · Hai lỗi tìm được trong lúc kiểm (đã sửa, có số đo)

### (1) Khóa chân dời sai trục — nâng hông +16,8 mm mà bàn chân không nhúc nhích

- **Nguyên nhân:** cha của hông hòa thượng là `Armature.001` có xoay (hông cục bộ
  `t = [0,007, −0,059, −0,738]` — trục Z cục bộ mới là cao độ thế giới). Cộng thẳng vào
  `t[1]` cục bộ là dời NGANG theo thế giới.
- **Sửa:** `hipsLocalDelta()` — đổi độ dời Y-thế-giới sang khung cục bộ của hông qua xoay
  thế giới của cha ở frame đó (`M.m3T(Rp)`). Áp dụng cho cả khóa chân, nâng/hạ hông và
  `comDrop` của hiệu chuẩn chibi (cả 3 chỗ đều cộng thẳng `t[1]` trước đây).
- **Đo:** debug `msim-debug-foot.js` — trước sửa: nâng +16,8 mm, chân vẫn −18,8 mm;
  sau sửa: −18,8 → −3,1 mm (1 pass).

### (2) Làm mượt trung bình pha loãng độ nâng + ngưỡng tạo bậc — chân còn −10,4 mm

- **Nguyên nhân:** độ nâng làm mượt trung bình ±2 frame: bàn chân chạm đất chỉ 1–2 frame
  nên độ nâng ở frame thấp nhất bị pha loãng còn ~20%; ngưỡng chọn frame 25 mm tạo bậc
  nhảy ở biên; độ dời âm (hạ hông) ở pass 2 dìm frame thấp nhất sâu hơn (đo: −3,1 → −6,4 mm).
- **Sửa:** `applyFootLock` tính đúng từng frame cho MỌI frame, không ngưỡng, không làm
  mượt: `d[k] = clamp(groundY − minFootY[k], 0, +80 mm)`; chỉ nâng, không hạ. Quỹ đạo
  bàn chân vốn mượt nên `d[k]` đã mượt sẵn.
- **Đo:** −48,8 → **0,0 mm**, 0 frame chìm (2 pass; pass 2 ≈ không đổi).
- **Thứ tự:** khóa chân TRƯỚC làm mượt nối vòng (loopSmooth blend frame cuối về frame 0
  đã khóa chân đúng đất nên nối vòng giữ 0 mm). Đã đo chiều ngược: khóa chân sau
  loopSmooth → nối vòng 23,1 mm.

## 8 · Hồi quy bộ test đầy đủ trên build thử (build thử `msim-build/bvh.html`, chưa nối AU)

- Probe `~/workspace/.shot-v8/run_probe.js` trên build thử (md5
  `883048ee6bab990839452f0da5b2faf9`): **971 hàng — 930 PASS / 9 WARN / 2 FAIL /
  30 INFO, điểm 99, 0 pageerror** (`msim-runsuite.json`).
- **Khớp y hệt baseline đợt 3 trên build chung** (971 — 930/9/2/30, điểm 99): 0 PASS
  tụt, 0 FAIL mới, 9 WARN giữ nguyên (danh sách WARN y hệt: G rung ×2, P lệch vạt
  áo + rò weight, O rung tay + xuyên thân 2,5%, H tỉ lệ dwarf, Q ngón tay, AB rung tay).
- 2 FAIL duy nhất đều nhóm **AQ** — yaw bàn chân lúc chạm đất trong clip Walk gốc
  (L 22,1° / R −23,6°, frame 1/17; TỔNG AQ 2 PASS / 1 FAIL): lỗi thật của file gốc,
  đã biết trước, không phải hồi quy do module mới.
- Build chung không đổi: `bvh.html` md5 vẫn `6950979f65a41081e6af53b1ba1f7146`
  (không chạy `build.py` trong thư mục chung).

## 9 · Hàng test nhóm AU — code block cho điều phối viên nối vào `src/11_tests.js`

Nhóm **AU** đã kiểm còn trống. Mẫu theo `runAT` (vũ khí) + `SNAPSHOT.runTests`: hàm
`runAU` gọi `MOCAPSIM.runTests(rows, row)` (đã có sẵn trong `76_mocapsim.js`, đẩy 9 hàng
selfCheck + 1 TỔNG). Đặt hàm `runAU` cạnh `runAT`/`runAQ` trong `11_tests.js`, và thêm
1 dòng gọi trong `runAll` ngay sau dòng `runAQ`:

```js
/* ===================== AU · Mô phỏng mocap từ FBX nguồn (Đội MÔ PHỎNG MOCAP, v8) =====================
   Gọi MOCAPSIM.runTests (src/76_mocapsim.js): MOCAPSIM.selfCheck() — retarget clip tổng
   hợp Mixamo → Tripo chibi (40 frame) rồi đo map vai trò, đủ frame, khóa chân, nối
   vòng, hiệu chuẩn chibi, xuất BVH/GLB parse lại, lịch sử, biên độ. 9 hàng + 1 TỔNG.
   selfCheck chạy được cả khi chưa có file mẫu (không cần MONK_GLB_B64 / samples/). */
async function runAU(rows) {
  const A = window.BVHAPP;
  if (!A || !A.MOCAPSIM) { rows.push(row('AU', 'MOCAPSIM chưa nạp', 'FAIL', '', 'src/76_mocapsim.js chưa có trong build')); return; }
  A.MOCAPSIM.runTests(rows, row);
}
```

Trong `runAll`, ngay sau dòng `runAQ`:

```js
    try { await runAU(rows); } catch (e) { rows.push(row('AU', 'Bộ kiểm thử Mô phỏng mocap lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

Kiểm bằng file thật (`selfCheckBrowser`, 7 hàng: nạp 2 FBX mẫu + chân + nối vòng + nguồn
chéo) KHÔNG nối vào `runAU` — để trong probe trình duyệt sau build (cần `fetch samples/`,
theo đúng chỉ dẫn: kiểm trượng chuẩn của V cũng để ngoài `runAT`).

Kết quả đo trước khi nối (build thử): `runTests` cho 9 PASS / 0 FAIL (selfCheck) — xem §5f.

## 10 · Vũ khí nguồn (§7 mục 7 của panel)

- Phát hiện: mesh có >50% đỉnh ăn weight tay, hoặc tên mesh/node khớp
  `/weapon|sword|…|gậy|kiếm|…/i`. `walk_mixamo.fbx` / `walk_tripo.fbx` → **không có
  vũ khí** — `simulateWeapon` trả `{ok:false}` + lý do rõ, không bịa vũ khí.
- Dương tính (probe `msim-probe3.js`): hòa thượng gắn kiếm (`WEAPONS.attach`, mesh
  `Weapon_sword_blade`, 72/72 đỉnh ăn weight tay, score 1,0) → detect `type: sword` →
  `simulateWeapon('ToanPhongCuoc_FBX', …, {srcSc})` OK: 376 frame, kiếm gắn tay phải
  đích ("Kiếm tay R"), chân 0,0 mm.
- Giới hạn: vũ khí nguồn chỉ nhận diện theo weight tay / tên mesh — vũ khí là mesh
  rời không skin + không gắn dưới tay sẽ không nhận ra (báo không có vũ khí, đúng
  hành vi "không bịa").

## 11 · Giới hạn trung thực / còn lại

1. **Nguồn không có mesh** (`walk_*.fbx` chỉ có xương): xem trước "nguồn" chỉ hiện xương
   (đúng — file nguồn không có hình người). Đích vẫn hiện đủ mesh.
2. **So sánh nguồn ↔ đích chỉ đổi qua lại 1 nút**, không xem 2 viewport cạnh nhau
   (viewport của trang chỉ hiện 1 rig đích).
3. **Khóa chân chỉ dời hông theo Y** (không giải IK chân): nếu chân nguồn ngắn hơn chân
   đích nhiều, bàn chân vẫn chạm đất nhờ nâng hông nhưng đầu gối có thể hơi thẳng hơn
   nguồn. Kẹp nâng tối đa +80 mm/frame — clip nào cần hơn sẽ còn chìm (báo rõ trong số đo).
4. **Hiệu chuẩn chibi `comDrop` hạ hông 1,5% chiều cao** rồi khóa chân nâng lại — chân
   cuối vẫn 0,0 mm, nhưng hông trong clip thấp hơn nguồn ~30 mm ở frame chạm đất
   (đo ở §5a: retarget thô −18,8 mm → sau chibi −48,8 mm → khóa chân về 0).
5. **Nối vòng của clip đi thẳng** (nguồn `Mocap` lệch gốc 296,5 mm): làm mượt ép frame
   cuối về frame đầu — nối được vòng nhưng root motion cuối clip bị kéo về (nhân vật
   trượt về chỗ cũ trong 4 frame cuối). Clip vốn là vòng lặp (Idle/Run/Walk của hòa
   thượng) thì không có hiện tượng này (nối vòng 0 mm, chân 0 mm).
6. **Tay xuyên thân** chỉ đo khớp tay qua hồ sơ thân lúc nghỉ dời theo hông (xấp xỉ của
   `WEAPONS.measurePenetration` — xoay thân nhỏ bỏ qua). Trên Walk đo +139,6 mm / 0%.
7. **FBX xuất không kèm mesh** (`FBX.write` với `withMesh:false`) — muốn hình thì xuất GLB.
8. **Chưa kiểm:** điện thoại thật / Chrome cũ Win7; file FBX nguồn ASCII lớn; nguồn có
   nhiều hơn 2 clip (batch mới kiểm 1 clip/file — logic `simulateAll` đã chạy đủ danh
   sách nhưng chưa có file mẫu nhiều clip để đo); nguồn có ngón tay (map ngón qua
   `autoMap` — chưa đo vì 2 file mẫu không có ngón).
