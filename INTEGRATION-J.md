# INTEGRATION-J — Bộ test Rig hiện viewport nhân vật như 3DLabTools (vòng v8, Đội J)

- **File sửa:** `src/35_ui_rigcheck.js` (toàn quyền) và `src/34_rigcheck.js` (CHỈ thêm trường `joint` vào kết quả test — không đổi điểm số, ngưỡng, logic kiểm).
- **KHÔNG sửa:** `src/11_tests.js`, `src/56_skelai.js`, `src/57_ui_skelai.js`, `src/00_shell.html`, cây v6/v7, repo. **KHÔNG đẩy GitHub.**
- **Kiểm cú pháp:** `node --check` cả 2 file đều OK.
- **Build kiểm chứng:** KHÔNG chạy `build.py` trong thư mục chung. Bản thử build riêng ở `~/workspace/.shot-v8/j-tmp/bvh.html` (md5 `db4ee05f…`, từ đúng cây v8-import hiện tại) để kiểm bằng trình duyệt thật. Điều phối viên build lại bản chính sau; probe đầy đủ (802 hàng) chạy sau khi build lại.
- **⚠️ Build chung đã bị build lại giữa chừng (không phải do đội J):** `bvh.html` chung đổi md5 `8a63c271…` → `2526b6a7…` lúc 05:24, đã chứa bản J v1 (có `rtVpImg`, `rt-test-on`) nhưng **CHƯA có bản sửa ghim camera + joint `Hips` nhánh không-clip** (sửa lần cuối 05:36, sau lần build đó). Cần build lại bản chung một lần nữa sau khi đội J xong mới đủ bản cuối. Bản thử `j-tmp` (md5 `db4ee05f…`) mới là bản khớp đúng src cuối.

## 1. Nguyên nhân thật (đo bằng trình duyệt thật, Playwright chromium-1255, `--enable-unsafe-swiftshader`)

Nhân vật chuẩn mặc định: hòa thượng chibi (33 khớp, 1 mesh), clip Walk đang phát. Build gốc `bvh.html` md5 `8a63c271…`.

| Đo | Desktop 1280×900 | Mobile 390×844 |
|---|---|---|
| `#gl` khi mở tab test | 879×799, thấy toàn bộ, không bị che (`elementFromPoint` giữa canvas = `gl`) | 390×339 ở trên cùng (y 44–383), thấy toàn bộ |
| Sau khi bấm `#rtRun` | Nhân vật còn nguyên: `VIEW.items` = 1 item “Rig đích”, `visible: true`, `hasW: true`; camera không đổi (tâm `[0.008, 1.005, 0.047]`, dist 4.691) | Y hệt — `runRigTests` không chạm VIEW |
| Pane `#p-rigtest` | y 423, cao 472px, nội dung sau chạy test 1113px → bảng phải cuộn trong pane, viewport vẫn thấy bên trái | y 592, **chỉ cao 189px trong khi nội dung 1172px** (tab bar + `#log` 64px + thanh nhanh `#m-quickbar` cố định dưới cùng ăn hết chỗ) |

**Kết luận:** viewport không bị ẩn hay mất sau khi chạy test — nó vẫn hiện. Vấn đề thật là:
1. **Mobile:** cửa sổ kết quả chỉ 189px — user đọc 21 hàng test trong một khe hẹp, nhân vật ở cách phía trên ~400px; **không bao giờ thấy nhân vật và hàng lỗi đang đọc cùng lúc**.
2. **Cả 2 khổ:** không có liên kết nào giữa hàng lỗi và khớp trên nhân vật — bảng chỉ có chữ, không xoay tới / không tô sáng khớp nào.
3. Desktop: cột kết quả chỉ 400px, hẹp so với bảng.

Ảnh trước sửa: `~/workspace/.shot-v8/j-before-desktop-afterrun.png`, `~/workspace/.shot-v8/j-before-mobile-afterrun.png`, `~/workspace/.shot-v8/j-before-mobile-scrolled.png` (+ JSON số đo `~/workspace/.shot-v8/j-before.json`).

## 2. Giải pháp đã chọn (cả (a) + (b), vì mỗi cái chỉ giải quyết một nửa)

**(a) Layout bằng CSS inject từ module 35** (`#rtVpStyle`, bật/tắt qua class `body.rt-test-on` theo dõi bằng `MutationObserver` trên `#p-rigtest` — tab đổi bởi `12_ui.js`):
- Desktop (≥901px): `main` thành `minmax(0,1fr) 520px` khi tab test mở (400 → 520px), viewport vẫn thấy bên trái.
- Mobile (≤900px): `.stage` 47dvh → 40dvh, ẩn `#log`, `#p-rigtest` thêm `padding-bottom: 70px` (chừa thanh nhanh cố định). Pane kết quả đo lại: **189 → 311px**.
- Hàng FAIL/WARN bấm được: `cursor: pointer`, ô cao tối thiểu 44px (ngón tay), hàng đang chọn có viền xanh.

**(b) Ảnh viewport trực tiếp trong pane test** (`#rtVpImg` + `#rtVpCap` + nút “📷 Làm mới ảnh” / “Xem toàn thân”):
- Chụp bằng `CAP.frame(item, anim, k, {fit: false, overlays: true})` — giữ nguyên camera viewport thật; tự cập nhật khi mở tab, sau mỗi lần chạy test, và khi bấm vào hàng lỗi. Nút “Xem toàn thân” gọi `VIEW.frameAll()` rồi chụp lại.
- Ghi rõ trong UI + caption: **ảnh tĩnh, KHÔNG phải viewport sống thứ hai** (trang chỉ có một canvas WebGL `#gl`; muốn xoay/phóng trực tiếp thì dùng viewport thật). Không tạo context WebGL thứ hai.

**(3) Bấm lỗi → xoay tới + tô sáng khớp:**
- `34_rigcheck.js`: thêm `joint` (tên khớp canon, vd `"LeftArm"`, hoặc tên thô vd `"mixamorig:Spine1"`) vào các test biết rõ khớp: `t_hierarchy`, `t_root` (Hips), `t_roles23`, `t_chains`, `t_names_dup`, `t_names_weird`, `t_bone_length`, `t_ibm`, `m_spine`, `m_arms`, `m_legs`, `m_rootmotion` (Hips, cả 2 nhánh), `tr_roles`. Các test toàn rig / nhiều khớp (`t_symmetry` — lệch một cặp; `m_fingers`, `t_skin_*`) để `joint: null` một cách chủ ý.
- `35_ui_rigcheck.js`: hàng FAIL/WARN có `data-rt` + click (delegate trên `#rtTable`, theo đúng danh sách đang hiện sau lọc). Khi bấm:
  - Tìm khớp: ưu tiên `row.joint` → quét tên xương thô trong `label/detail` → quét tên canon / tên vai trò 3DLabTools. Không suy được thì hiện “hàng này không gắn với 1 khớp cụ thể” thay vì tô sai khớp.
  - Xoay camera: `VIEW.focus(vị_trí_world_của_khớp, 0.35)` + đặt `VIEW.opts.selJoint/selItem` (chấm khớp trắng).
  - Tô sáng: hook `S.hooks.push(...)` đẩy điểm to + đoạn xương tới cha/con màu đỏ/cam vào `VIEW.overlay.handles/big/lines` mỗi frame (tick `12_ui.js` xoá overlay mỗi frame rồi chạy hooks — mẫu `57_ui_skelai.js`) + nhãn tên khớp (`● tên — FAIL/WARN`) định vị bằng `VIEW.project`, gắn vào `.vp`.
  - **Ghim camera:** khi clip đã giải + “Bám theo” đang bật, tick lerp `cam.tgt` về hông mỗi frame và sẽ kéo khung khỏi khớp — hook ghim lại `cam.tgt` về vị trí khớp **hiện tại** (theo cả khi clip đang phát) trong lúc tô sáng còn bật, không đổi cài đặt của user; bấm “✕ Xoá tô sáng khớp” là thả camera. Ghi chú này hiện ngay dưới bảng.
  - Hiện tên khớp + chi tiết lỗi + cách sửa + số đo camera trước/sau ngay dưới bảng (`#rtFocus`).
- Đổi rig (`S.onTarget`): xoá tô sáng + xoá ảnh, nhắc chụp lại.

## 3. API VIEW đã dùng

`VIEW.focus(p, r)`, `VIEW.frameAll()`, `VIEW.project(p)`, `VIEW.cam` (`tgt`/`dist`), `VIEW.opts.selJoint/selItem`, `VIEW.overlay.{handles,big,lines}`, `S.hooks`, `CAP.frame(it, anim, k, {fit:false, overlays:true})`, `SK.roles(sc)` (suy vai trò → khớp).

## 4. Kiểm lại bằng trình duyệt thật (bản build thử `j-tmp`)

0 pageerror / 0 console error trong mọi probe.

- **Layout:** desktop pane 400 → 520px, `#gl` 759×799 vẫn thấy; mobile stage 397 → 338px, pane 189 → 311px, ảnh viewport trong pane hiện (`#rtVpImg` dataURL ~390 KB desktop / ~88 KB mobile).
- **Nhân vật còn hiện sau khi chạy test:** cả 2 khổ, `VIEW.items` vẫn 1 item hiện, camera không đổi.
- **Điểm số không đổi (34 chỉ thêm trường):** đối chiếu `RIGCHECK.selfCheck()` bản gốc vs bản sửa — giống hệt: preset mixamo 93 (18 PASS / 3 WARN / 0 FAIL), tripo 94 (16/2/0), rig hỏng 67 (11/6/4, FAIL `t_names_dup, t_skin_bound, t_skin_unweighted, t_skin_sum`); chạy mặc định trên nhân vật chuẩn: **98 — 20 PASS / 1 WARN / 0 FAIL / 21 mục** (cả 2 bản). Baseline: `~/workspace/.shot-v8/j-baseline.json`.
- **Bấm FAIL “Tên xương không trùng nhau” (rig hỏng, joint `mixamorig:Spine1`):** camera tâm `[0.00, 0.90, 0.05]` dist 4.10 m → `[-0.00, 1.25, 0.01]` dist **1.35 m**; `selJoint = 2`; nhãn `● mixamorig:Spine1 — FAIL` hiện trên viewport tại (382, 417); ảnh trong pane cập nhật theo khung khớp. Ảnh: `~/workspace/.shot-v8/j-pin-dup.png` (chấm đỏ + nhãn đỏ rõ trên cột sống).
- **Bấm WARN “Root motion” (joint `Hips`):** camera → `[0.00, 1.00, 0.01]` dist 1.35 m; `selJoint = 0` (`mixamorig:Hips`); nhãn `● mixamorig:Hips — WARN` hiện.
- **Ghim camera:** với clip đã giải + “Bám theo” bật (`S.sol = true` — lưu ý: sau `setTarget`, một handler `onTarget` của module khác tự giải lại clip mẫu nên `S.sol` thành true), tâm camera giữ quanh Spine1 (y 1.228 → 1.234 → 1.244 trong 3 s — trôi nhỏ là do khớp tự chuyển động theo clip, camera bám theo), dist giữ 1.346 m; trước khi có ghim, “Bám theo” kéo khung về hông.
- **Hàng không gắn 1 khớp:** bấm WARN “Ngón tay Mixamo” → hiện đúng “hàng này không gắn với 1 khớp cụ thể…”, camera không đổi.
- **Nút phụ:** “Xem toàn thân” (`frameAll`: dist 4.69 → 3.71 m) + “Làm mới ảnh” đều đổi ảnh (độ dài dataURL thay đổi theo frame đang phát). “✕ Xoá tô sáng khớp”: `selJoint = null`, nhãn ẩn.
- Ảnh sau sửa: `~/workspace/.shot-v8/j-after-desktop-afterrun.png`, `~/workspace/.shot-v8/j-after-mobile-tab.png`, `~/workspace/.shot-v8/j-focus-dup.png`; JSON số đo: `~/workspace/.shot-v8/j-after.json`, `~/workspace/.shot-v8/j-focus.json`, `~/workspace/.shot-v8/j-pin.json`. Probe: `~/workspace/.shot-v8/j-probe-before.js`, `j-probe-after.js`, `j-probe-focus.js`, `j-probe-hips.js`, `j-probe-pin.js`, `j-baseline.js`.

## 5. Lỗi còn lại / việc chưa làm

- **Probe đầy đủ 802 hàng chưa chạy trên bản sửa** — phải chạy sau khi điều phối viên build lại bản chính (đã hẹn trong nhiệm vụ). `selfCheck` + chạy mặc định đã khớp baseline, nhưng chưa thay được probe toàn bộ.
- **Mobile:** đầu mục “Nhật ký” (wrapper của `#log` do `38_mobile.js` tạo) vẫn chiếm một hàng khi tab test mở — chỉ ẩn được `#log` bên trong; muốn gọn hẳn phải sửa phía đội mobile (không thuộc file đội J).
- **Trình duyệt thật chập chờn:** 3 lần `page.goto` lỗi “Target page, context or browser has been closed” rồi chạy lại được (kèm 1 lần service restart giữa chừng); nghi do tải máy lúc đó, không phải lỗi trang — probe sau đó chạy trọn vẹn, 0 pageerror.
- **Giới hạn đã biết:** ảnh trong pane là tĩnh (ghi rõ trong UI); bấm hàng PASS không làm gì (chỉ FAIL/WARN bấm được); khi chưa có nhân vật thì ảnh + focus báo “chưa có nhân vật”; tô sáng theo khớp đang chuyển động theo clip (camera ghim bám theo khớp hiện tại).
