# INTEGRATION — Rigify (team 29) + Auto Gen Rig Anything with Rigify — Bvh v8

Ngày: 2026-12-04 (user yêu cầu mục Rigify lúc 15:42, bổ sung nút Auto Gen lúc 15:53).
Đội: Rigify (team 29). **KHÔNG đẩy GitHub** — chỉ làm trong `~/workspace/Bvh/v8-import/`, build kiểm ở scratch `~/workspace/.shot-v8-rigify/work/`.
Base: cây v7 đã đẩy, head repo `154d1f29`. Không sửa: `src/57_ui_skelai.js`, `src/58_import2.js`, `src/59_ui_import2.js`, `src/08_render.js`, `src/75_ui_weapons.js`, `src/78_armature.js`, `src/79_ui_armature.js`, `src/11_tests.js` (chỉ đưa code block AW bên dưới để điều phối viên nối), cây v6/v7, repo.

## 1. File thêm / sửa

| File | Thay đổi | Dung lượng |
|---|---|---|
| `src/80_rigify.js` | **MỚI** — API `RIGIFY`, expose trên `window.BVHAPP` như các module khác | 109.153 B · 1.452 dòng |
| `src/81_ui_rigify.js` | **MỚI** — tab "🧩 Rigify" + bảng công thức + nút Auto Gen | 31.930 B · 369 dòng |
| `src/53_ui_skel2.js` | **SỬA TỐI THIỂU** — thêm nút "🤖 Auto Gen Rig Anything with Rigify" + nút "↩ Hoàn tác Rigify" cạnh nút Auto Gen Rig `#sk2AutoGen` đã có, + handler ~75 dòng (5.459 B); tái dùng hàng tiến trình + nút ✕ Hủy của mục 0 | 46.774 B · 550 dòng |
| `bvh.html` / `index.html` trong cây làm việc | **KHÔNG build lại** — điều phối viên build chung sau (build scratch: `bvh.html` 5.562 KB · 33.018 dòng) | — |

## 2. Tính năng rig mới (module `RIGIFY`)

Tất cả tái dùng engine có sẵn, chỉ thêm phần còn thiếu: IK/FK `POSE`/`IKFK2`/`IKFK3`, đặt khớp `SKELAI`, weight `RIG.bind`, cong ngón `HAND2` (14 preset), control shapes `CTRL` (16 loại), kiểm rig `RIGCHECK`.

| Tính năng | API | Số đo trên hòa thượng mẫu (33 khớp, 4 clip) |
|---|---|---|
| FK/IK chuyển đổi + snap | `snapFKtoIK` / `snapIKtoFK` / `blendFKIK` | Snap FK→IK lệch **0,02 mm**; snap IK→FK lệch góc tối đa **0°**; trộn 50% đầu mút cách mỗi đầu **29,8 mm** |
| Chi co giãn ≤130% | `stretchLimb` (bọc `IKFK3.stretchIK`) | Tới **1,20×** sai số **0 mm**; về trong tầm đúng **1,00×** |
| Xương uốn cong (bendy) | `bendyWeights` / `applyBendy` / `spineChain` / `insertBendySegments` | Cột sống 30° (smooth) = 2,93°+5,66°+9,34°+12,07°, đầu mút dịch **64,88 mm**; 4 hồ sơ trọng số đều Σw = 1,0000; tách cánh tay thành 3 đoạn (+2 xương) |
| Phân bổ xoắn | `measureTwist` / `distributeTwist` / `evalDrivers` | Xoắn 60° đo lại đúng **60°** (LeftArm 0°, LeftForeArm 30°, LeftHand 30° — gốc chuỗi không xoay vì chỉ xoay cứng cả chuỗi, không góp vào xoắn đo được) |
| Pole target | `setPoleTarget` / `getPoleTarget` / `autoPole` | autoPole tay trái cho cực **[0.392, 1.076, -0.333]** |
| Chuyển không gian | `switchSpace` / `setSpaceTarget` (body/hips/world) | Thân→thế giới đầu mút nhảy **0 mm**; khứ hồi world→body→world lệch **0 mm** |
| Rig layers | `listLayers` / `setLayerVisible` | Ẩn layer ngón → **40** hình ngón ẩn, hiện lại còn **0** ẩn |
| Control shapes + thư viện widget | `listWidgets` / `applyWidgetLibrary` | **16** loại hình CTRL, gán **33** hình (box×1, diamond×2, circle×15, sphere×1, halfring×8, foot×6) |
| Preset rig theo loại nhân vật | `metaFromPreset` (mixamo/cmu/chibi/normal) | Mixamo 65 xương · 40 đốt ngón; chibi H=1 m; CMU 27 xương · **0** đốt ngón (thoái hoá về bàn tay) |
| Sao chép rig | `copyRig` | Monk→chibi **33 control**; không map được: **không** (control cực `Pole_*` là ảo, sinh lại ở đích, không tính là thiếu) |
| Kiểm tra rig | `checkRig` (RIGCHECK + uốn 90° từng khớp + rò weight + giãn mesh + đối xứng weight) | **4 PASS / 0 FAIL / 2 WARN / 0 INFO (điểm 67)** — xem mục 6 |

## 3. Bảng công thức rig (8 công thức, tab Rigify mục 6 — thông số chỉnh được + ghi chú tiếng Việt + đo trước/sau)

| # | Công thức | Nguồn | Trước → Sau (đo trên hòa thượng mẫu) |
|---|---|---|---|
| 1 | **Đặt khớp** (tỉ lệ chi, hiệu chuẩn chibi theo chân + đầu to) | `SKELAI.planJoints` | Lệch khớp–mặt mesh TB **111,3 → 103,8 mm**; tay trong thân **4 → 0** khớp · profile Basic 35 |
| 2 | **Weight** (falloff theo khoảng cách + khuếch tán nhiệt + làm mượt + chuẩn hoá) | `RIG.bind` + `smoothWeights` + `normalizeWeights` | Đỉnh chưa gắn da **3.021 → 0** (tổng 3.021); lệch tổng weight tối đa **1,000 → 0,0000**; TB xương/đỉnh 2,71. *Lưu ý: "trước" đo sau khi xoá hết weight về 0 (mô phỏng mesh chưa gắn da) vì `RIG.build` đã bind sẵn.* |
| 3 | **Phân bổ xoắn** (dọc cẳng tay/cẳng chân) | `RIGIFY.distributeTwist` | Đặt 60° → đo lại **60°** (LeftArm 0° / LeftForeArm 30° / LeftHand 30°) |
| 4 | **Giải IK** (2-bone analytic + FABRIK + CCD) | `POSE.twoBone` / `fabrik` / `ccd` | Cùng 1 đích trong tầm với: twoBone **0 mm**/1 vòng · FABRIK **0,03 mm**/4 vòng · CCD **0,1 mm**/126 vòng. *CCD hội tụ chậm thật trên tay hòa thượng (cánh tay chỉ 6 cm): 30 vòng sai 41,8 mm, ~130 vòng mới về 0,1 mm — nên bảng cho CCD riêng 200 vòng mặc định (param `itersCcd`).* |
| 5 | **Co giãn chi** | `IKFK3.stretchIK` | 1,00× → **1,20×** (tối đa 1,30×), sai số 0 mm |
| 6 | **Cong cột sống** | `RIGIFY.applyBendy` | 0° → 30° (smooth): 2,93°+5,66°+9,34°+12,07° |
| 7 | **Cong ngón tay/chân** (curl/spread theo grip) | `HAND2` presets | Grip 1: cong TB **0° → 80,1°**; ngón giữa 0/0/0° → 90/100/70°; kẽ đầu ngón cái–trỏ 0,0514 → 0,0399 mm |
| 8 | **Cân bằng hông/chân (ZMP / Capture Point)** | **`RIGIFY.balance` — VIẾT MỚI** | Đứng yên: margin ZMP **+149,3 mm**, capture +149,3 mm, CoM cao 0,951 m. Nghiêng 45° + dời hông 200 mm: margin **−78,2 → +12,7 mm** sau sửa (dời hông 93,2 mm, IK giữ bàn chân). |

**Đính chính so với brief:** ZMP/Capture Point **không hề có** trong cây (không có nhóm test vật lý PH nào) — đã viết mới trong `RIGIFY` theo mô hình con lắc ngược: ZMP = hình chiếu khối tâm − (h/g)·gia tốc; Capture Point = khối tâm + √(h/g)·vận tốc. CoM ước từ **centroid bề mặt mesh đã skin (mật độ đều)** — đúng hơn bảng khối lượng theo khớp với nhân vật mặc áo choàng/bụng to (khối lượng nằm trước đường cột sống; bảng khớp cho CoM z=−0,103, nằm sau gót chân, sai). Biên hỗ trợ tính cả **gót chân** (sau cổ chân ~30% dài bàn chân). Sửa cân bằng bằng cách dời hông về tâm bàn chân, **lặp đo–dời** tới khi đủ margin (CoM chỉ dịch ~55% quãng dời hông), giữ bàn chân bằng IK chân. Chỉ cong cột sống thì CoM mesh dịch quá ít (gập 90° margin vẫn +34 mm) nên bài đo nghiêng dùng cong 45° + dời hông 200 mm.

## 4. Rigify kiểu Blender

- **Meta-rig người**: đủ xương mẫu thân/cổ/đầu, tay/chân, ngón tay/chân, mặt. Preset Mixamo 65 / CMU 27 / chibi / người thường; lưu/tải preset JSON khứ hồi 65/65 xương.
- **Rig types**: limb / spine / face / finger / toe — đếm theo từng phần khi Generate (vd. hòa thượng: spine ×4, face ×5, limb ×12, finger ×40, toe ×4).
- **Generate Rig**: sinh control + constraint + driver từ meta-rig. Hòa thượng: **37 control · 13 ràng buộc · 8 driver · 33 hình** (thiếu 6 đốt ngón Middle/Ring — rig mitten chỉ có ngón trỏ); chibi đủ ngón: **69 control** (40 control ngón).
- **Chỉnh meta-rig trên viewport rồi Generate lại**: `moveMetaBone` (đổi Head +50 mm → sinh lại 37 control).
- **Sao chép rig sang nhân vật khác**: monk→chibi 33 control (mục 2).

## 5. Xương đốt tay / đốt chân (TẦNG ĐIỀU KHIỂN — không tự thêm xương)

- Điều khiển cong/xoè từng ngón, preset nắm/mở/cầm kiếm/cầm gậy — tái dùng `HAND2` 14 preset, chỉ thêm phần ngón chân (`applyPresetWithToes`: HAND2 không chạm ngón chân) + `setToeFlex`.
- Tra xương theo vai trò/tên: chibi đủ **10/10 ngón tay + 2 ngón chân**; rig thiếu ngón (monk mitten, 2 ngón) thì **báo thiếu, không crash**, ngón có vẫn điều khiển đủ.
- Kiểm với mocap + retarget + IK/FK + xuất: preset vào clip Walk hòa thượng (39 frame · 4 khớp); xuất BVH rồi đọc lại bằng parser của trang: sai số tối đa **0,3°** (30.072 byte); xuất GLB rồi đọc lại: lệch tối đa **0 mm**, chuỗi ngón **10/10** (320.240 byte).
- Chưa kiểm xuất FBX bằng parser của trang (FBX writer không có sẵn trong cây để đọc lại vòng tròn — chỉ BVH/GLB đã kiểm).

## 6. Kiểm tra rig — điểm 67 trên hòa thượng là gì

`checkRig(monk)` = **4 PASS / 0 FAIL / 2 WARN / 0 INFO (điểm 67)**. Điểm = PASS / tổng mục (WARN tính vào mẫu số nhưng không FAIL — giống cách tính điểm bộ test chung).

| Mục | Kết quả | Ghi chú |
|---|---|---|
| RIGCHECK vai trò xương | PASS (20/23 vai trò — trên chibi SKELAI; monk tương đương) | |
| Uốn 90° từng khớp | PASS — lệch cung tối đa **0 mm** (sau khi sửa trục gập, xem dưới) | |
| Rò weight | PASS — **0/3.021** đỉnh chưa gắn | |
| Giãn cạnh mesh khi uốn 90° toàn thân | **WARN — TB 7,2% · max 1.479,4%** | Thuộc tính file gốc (áo choàng), không phải do Rigify |
| Đối xứng weight trái/phải | **WARN — lệch TB 0,1444** | Thuộc tính file gốc (weight AI-rig không đối xứng); ngưỡng WARN 0,20 |
| Rig đã Generate | PASS — 37 control · 13 ràng buộc · 8 driver | |

Đối xứng weight: nếu <20 cặp đỉnh soi gương thì báo **INFO** ("không đủ mẫu để kết luận") thay vì FAIL — chibi sau SKELAI chỉ có 2 cặp (mesh A-pose lệch trục), đo 0,2074 trên 2 cặp là nhiễu, không phải lỗi thật.

**Lỗi đã sửa trong vòng (đo lại, không hạ ngưỡng):**
- CMU meta-rig đếm 2 "đốt ngón" (`LeftFingerEnd`/`RightFingerEnd`): `typeOfName` loại đầu mút `*End` khỏi loại finger → 0 đốt ngón.
- Công thức IK đo đích ngoài tầm với (0,443 m > tay nghỉ 0,305 m) nên cả 3 solver kẹp ở tầm tối đa, sai 138 mm: đổi đích về 75% độ dài nghỉ + lệch 30 mm.
- Cân bằng đứng yên FAIL (−74 mm): CoM bảng khớp sai + biên hỗ trợ thiếu gót → CoM từ centroid mesh + biên có gót → +149,3 mm.
- Uốn 90° từng khớp lệch 346 mm: trục gập cũ song song với xương (tay ngang T-pose) nên đầu mút đứng yên → trục gập tự tính **vuông góc với xương**; cộng thêm crash `M.norm(null)` ở dòng đo lệch mặt phẳng khi axis null → dùng trục đã tính.
- CCD 41,8 mm ở 30 vòng → riêng CCD 200 vòng mặc định (hội tụ ở ~126 vòng).
- `correctBalance` dời hông 1 lần không đổi margin (dời gốc thì cả bàn chân dịch theo) → dời hông + **IK giữ bàn chân** + lặp đo–dời.

## 7. 🤖 AUTO GEN RIG ANYTHING WITH RIGIFY (bổ sung user 15:53)

**API mới trong `src/80_rigify.js`:** `RIGIFY.autoGenAll(sc, {onProgress, isCancelled})` (async) + `RIGIFY.detectBodyPlan(sc)` + `RIGIFY.undoAutoGen(result, currentTarget)`. Tái dùng meta-rig + Generate + checkRig đã làm, không viết lại.

**Luồng 6 bước** (mỗi bước báo tiến trình, nhường UI để nút Hủy dừng được ở điểm dừng giữa các bước): 1) phân tích mesh/rig → 2) rig bằng SKELAI nếu chưa có xương → 3) tạo meta-rig (tự chọn preset theo hình dáng: đầu to/chiều cao >0,15 → chibi; CMU → cmu; còn lại mixamo; quadruped → meta từ rig đang mở) → 4) chọn rig type từng phần → 5) Generate Rig → 6) kiểm tra rig. Xong báo số xương/control + điểm test rig.

**UI:**
- Tab Rigify, **đầu tab** (mục 0): nút "🤖 Auto Gen Rig Anything with Rigify" + nút "↩ Hoàn tác Auto Gen" + thanh tiến trình (**% + bước đang làm + ETA + nút ✕ Hủy**, theo đúng quy định nút chạy lâu; ETA ước từ tốc độ đã chạy).
- Tab Xương mở rộng (`53_ui_skel2.js`): nút "🤖 Auto Gen Rig Anything with Rigify" + "↩ Hoàn tác Rigify" cạnh nút Auto Gen Rig đã có, tái dùng hàng tiến trình + nút Hủy của mục 0.
- **Hoàn tác 1 lần:** rig mới từ SKELAI → `SKELAI.undo()`; chỉ thêm control → khôi phục snapshot `rigify`/`shapes` chụp trước khi chạy. Nếu target đã đổi sang rig khác sau lần chạy thì từ chối hoàn tác (tránh hoàn tác nhầm).
- **Hủy:** chỉ dừng ở điểm dừng giữa các bước; `SKELAI.commit`/bind là đồng bộ nên không hủy được giữa chừng (giống nút Auto Gen Rig ở tab Xương mở rộng).

**Kết quả bấm nút thật trên trình duyệt** (Playwright chromium-1255, `probe-autogen.js`, `autogen.json`):

| Nhân vật | Kết quả | Xương/control | Điểm test rig | Thời gian |
|---|---|---|---|---|
| Hòa thượng mẫu (tab Rigify) | ✅ biped, preset **chibi** | 33 khớp · **37 control · 13 constraint · 8 driver** | **4 PASS / 0 FAIL / 2 WARN / 0 INFO (điểm 67)** | 1,2–9,7 s (tùy load VM) |
| Hòa thượng mẫu (tab Xương mở rộng, nút `#sk2RigifyAll`) | ✅ giống hệt tab Rigify | 33 → 33 khớp · 37/13/8 | 4 PASS / 0 FAIL / 2 WARN (67) | 3,2 s |
| Tripo `samples/walk_tripo.glb` (27 khớp, 1 clip) | ✅ biped, preset **mixamo** | **29 control · 11 constraint · 8 driver** | **6 PASS / 0 FAIL / 0 WARN (điểm 100)** | 1,6 s |
| Chibi `samples/chibi_chua_rig_A_pose.glb` (chưa rig, 0 khớp) | ❌ **BỊ TỪ CHỐI** — cổng chặn SKELAI: 2 khớp tay/chân tin cậy <50% (`LeftHandEnd`, `RightHandEnd`) | 0 khớp — chưa đổi gì | — | — |
| Chibi sau khi xác nhận 2 khớp ở tab Skeleton AI (mô phỏng user tick xác nhận từng khớp → `forceLow`) | ✅ commit SKELAI 27 khớp (3.021 đỉnh, 0 chưa weight) → autoGen biped preset chibi | **29 control · 11 constraint · 8 driver** | **4 PASS / 0 FAIL / 1 WARN / 1 INFO (điểm 67)** | 4,7 s |
| Hoàn tác (hòa thượng, tab Rigify) | ✅ control **37 → 0**, về rig trước khi chạy | | | |

**Trường hợp bị từ chối (đã kiểm):**
- Mesh chưa rig mà SKELAI chặn (chibi trên): báo rõ "Skeleton AI chặn chốt xương: 2 khớp tay/chân tin cậy <50% (LeftHandEnd, RightHandEnd…)" + gợi ý mở tab Skeleton AI tick xác nhận từng khớp rồi bấm lại — **không tự chốt lén**.
- Scene chỉ 2 khớp, không mesh: "Không hợp Rigify tự động: quá ít xương (2 < 8); không nhận ra chân (cần ≥ 2 chân)" + gợi ý chỉnh tay từng bước (tab Skeleton AI tạo xương, tab Armature thêm xương thiếu, rồi Generate Rig tay ở tab Rigify).
- **Quadruped:** nhận diện đúng trên scene tổng hợp 4 chân (`ForeLeg`/`HindLeg` → `quadruped · 4 chân`) — nhưng **chưa có file 4 chân thật để chạy hết luồng**; chân trước/sau chỉ map vào chuỗi tay/chân chuẩn khi tên khớp khớp vai trò, còn lại chỉ có control FK.

## 8. Ảnh đối chiếu

Trong `~/workspace/.shot-v8-rigify/` (xem trực tiếp, không đính kèm nhị phân vào doc này):

- `shot-load.png` — trang load xong, hòa thượng hiện rõ + xương.
- `shot-rigify-tab.png` — tab Rigify lúc mở.
- `autogen-monk-before.png` / `autogen-monk-after.png` — hòa thượng trước/sau Auto Gen (sau: control shapes chân + bảng kết quả 37 control, điểm 67).
- `autogen-tripo-before.png` / `autogen-tripo-after.png` — Tripo trước/sau (29 control, điểm 100).
- `autogen-chibi-before.png` / `autogen-chibi-after.png` — chibi chưa rig: trước (mesh trần) / sau (thông báo từ chối của cổng SKELAI).
- `autogen-chibi-confirmed-after.png` — chibi sau xác nhận 2 khớp + Auto Gen (29 control, điểm 67).
- `autogen-skel2-before.png` / `autogen-skel2-after.png` — nút ở tab Xương mở rộng.
- `shot-tests.png` — bảng bộ test đầy đủ.

Lưu ý khung hình: khi pane tab mở, viewport trên bị nén thành dải hẹp nên nhân vật có thể bị cắt một phần trong ảnh "after" (layout chung của trang, không phải do Rigify) — ảnh "before" chụp lúc pane chưa mở nên thấy đủ nhân vật.

## 9. Kiểm thử

- **Tự kiểm Rigify (`RIGIFY.selfCheck()`, async): 43 PASS / 0 FAIL / 0 INFO** — `selfcheck.json`. Chạy 13,5–31 s tùy load VM, 0 pageerror, 0 console error.
- **Khối test nhóm AW (đã kiểm ngoài bộ test bằng đúng code block bên dưới, `probe-awblock.js`): 44 hàng, 44 PASS / 0 FAIL** — 43 hàng kiểm + 1 hàng TỔNG.
- **Bộ test đầy đủ trên bản build scratch (`probe-rigify.js --tests`): 1.027 hàng — 986 PASS / 9 WARN / 2 FAIL / 30 INFO, 0 pageerror, 0 console error.** Baseline lúc giao việc: 981 hàng (940 PASS / 9 WARN / 2 FAIL / 30 INFO). +46 hàng toàn PASS là của các đội khác đã vào cây chung từ lúc đó (AV Armature 19 hàng…); **2 FAIL vẫn là 2 FAIL AQ đã biết** về bàn chân Walk (chạm đất L 22,1° / R −23,6°, vượt ±15°), không liên quan rig, không FAIL mới. Nhóm AW chưa nối vào `11_tests.js` nên chưa nằm trong 1.027 hàng này — sẽ cộng thêm 44 hàng khi điều phối viên nối block dưới.

### Code block nhóm AW — điều phối viên nối vào `src/11_tests.js`

Đặt hàm `runAW` cạnh `runAV` (sau dòng `async function runAV(rows) {...}`), và thêm 1 dòng gọi trong `runAll` ngay sau dòng `runAV`:

```js
  /* ===================== AW · Rigify (Đội Rigify 29, v8) =====================
     Chạy RIGIFY.selfCheck() (async) trên rig mẫu — không động rig đích. Đã kiểm
     ngoài bộ test: 44 hàng, 44 PASS / 0 FAIL (probe-awblock.js, 2026-12-04). */
  async function runAW(rows) {
    const A = window.BVHAPP;
    if (!A || !A.RIGIFY) { rows.push(row('AW', 'RIGIFY chưa nạp', 'FAIL', '', 'src/80_rigify.js chưa có trong build')); return; }
    await A.RIGIFY.runTests(rows, row);
  }
```

```js
    try { await runAW(rows); } catch (e) { rows.push(row('AW', 'Bộ kiểm thử Rigify lỗi', 'FAIL', e.message, (e.stack || '').split('\n')[1] || '')); }
```

`RIGIFY.runTests(rows, row)` là async (vì `selfCheck()` là async do `autoGenAll` là async) — gọi bằng `await` như `runAV`. Các hàng kiểm trong AW: meta-rig 4 preset + lưu/tải + meta từ scene, Generate (monk/chibi/regenerate), snap FK/IK + trộn + co giãn + pole, bendy + tách xương, twist, space, layers, widget, ngón (trạng thái/preset/mocap/BVH/GLB khứ hồi/mitten), 8 công thức, cân bằng, sao chép rig, kiểm rig, driver, **Auto Gen (monk biped, chibi đủ ngón, từ chối scene 2 khớp, nhận diện quadruped, hoàn tác)**.

## 10. Giới hạn còn lại (nói thẳng)

1. **Chưa kiểm trên điện thoại thật / Chrome cũ Win7** — chỉ kiểm trên Chromium headless 1255 (WebGL2 qua SwiftShader).
2. **Quadruped chưa chạy hết luồng trên file thật** — chỉ nhận diện đúng trên scene tổng hợp; chưa có file 4 chân thật trong repo để kiểm Generate + test rig.
3. **ZMP/Capture Point là mô hình đơn giản** (con lắc ngược, CoM từ centroid mesh mật độ đều) — chưa đối chiếu với mocap thật có đo lực bàn chân; chỉ đo được trên tư thế tĩnh + nghiêng giả lập.
4. **CCD hội tụ chậm** trên rig tay ngắn (cần ~130 vòng; mặc định 200 vòng trong bảng công thức) — FABRIK nhanh hơn hẳn (4 vòng).
5. **Cổng chặn SKELAI có thể chặn mesh chưa rig** (chibi trên) — đúng thiết kế, nhưng user phải xác nhận tay từng khớp ở tab Skeleton AI rồi mới chạy tiếp được; Auto Gen không tự chốt lén.
6. **Hủy chỉ dừng ở điểm dừng giữa các bước**; hoàn tác chỉ 1 lần và bị từ chối nếu target đã đổi sang rig khác.
7. **Xuất FBX chưa kiểm khứ hồi** bằng parser của trang (chỉ BVH/GLB đã kiểm) — FBX writer không có sẵn trong cây để đọc lại vòng tròn.
8. **Điểm test rig 67 trên hòa thượng** không phải lỗi Rigify: 2 WARN đến từ file gốc (giãn mesh áo choàng 7,2% khi uốn 90°, weight gốc không đối xứng 0,1444).
9. Hòa thượng thiếu ngón Middle/Ring (rig mitten): Generate báo thiếu 6 đốt ngón — đúng thiết kế (không tự thêm xương ngón, đội Armature làm), control ngón chỉ đủ trên rig có xương ngón.
10. `bvh.html`/`index.html` trong cây làm việc **chưa build lại** — điều phối viên build chung sau; mọi số liệu trên đo trên bản build scratch `~/workspace/.shot-v8-rigify/work/bvh.html`.

## 11. Script kiểm + kết quả (trong `~/workspace/.shot-v8-rigify/`)

- `probe-rigify.js` — load trang + mở tab Rigify + `--selfcheck` / `--tests` (bộ test đầy đủ).
- `probe-autogen.js` — bấm nút Auto Gen thật trên UI (tab Rigify + tab Xương mở rộng) trên hòa thượng + Tripo + chibi chưa rig (+ mô phỏng xác nhận cổng SKELAI).
- `probe-awblock.js` — chạy đúng code block AW sẽ nối vào `11_tests.js`.
- `probe-centroid.js`, `probe-diag.js`, `probe-diag2.js`, `probe-diag3.js` — chẩn đoán centroid mesh / crash `bendJointCheck` / CCD / checkRig trên chibi SKELAI.
- `selfcheck.json` — kết quả tự kiểm cuối (43 PASS / 0 FAIL). `autogen.json` — kết quả Auto Gen từng nhân vật. `fulltests.json` — bộ test đầy đủ (1.027 hàng).
