# bvh.html — Video mocap → BVH · GLB · FBX (Mixamo / Tripo)

Ứng dụng web một file (mở `bvh.html` hoặc `index.html` bằng Chrome/Edge), chạy hoàn toàn trên trình duyệt.

## Tính năng
- **Mocap từ video / camera** (MediaPipe Pose): lọc nhiễu, root motion, khoá chân, vòng lặp tự cắt chu kỳ.
- **Xuất BVH, GLB, FBX 7.4 nhị phân** cho rig Mixamo, Tripo, Unreal, BVH; viewport đọc lại và so sánh file xuất.
- **Dựng xương theo tỉ lệ**: người thường, anh hùng, trẻ em, thấp lùn (dwarf), chibi 3 / 2.5 / 2 / 1.6 đầu; ngón tay, tai, đuôi, tóc.
- **Khớp xương vào mesh chưa rig** (GLB / FBX / OBJ): tự đo đáy chậu, vai, cổ, góc tay.
- **Gắn da + weight**: nhiệt/khuếch tán, bao, cứng; cọ vẽ weight, làm mượt, đối xứng, thử uốn, clip ROM.
- **IK / FK**: vòng xoay FK, IK 2 xương có cực, FABRIK, CCD, nhìn theo, lớp IK sống + nướng, gương, chép/dán, hoàn tác; giới hạn khớp, động lực phụ (đuôi/tóc/tràng hạt), trọng tâm, 12 tư thế dựng sẵn, thư viện tư thế, nội suy A→B.
- **Mẫu hòa thượng chibi**: kiểu tỉ lệ lấy từ rig nhân vật mẫu; khớp mesh theo kiểu mẫu.
- **Định nghĩa rig vài cú chạm** (bản đồ cơ thể, tự đối xứng, kiểm tra, lưu/mở JSON) và **hình điều khiển xương** 16 kiểu có tự đối xứng.
- **Remap animation** giữa Mixamo / Tripo / Unreal / BVH / rig tuỳ ý (căn T↔A-pose, lật gương, root theo chiều cao hông) + đổi tên xương theo chuẩn.
- **Auto-Rig offline** (voxel + dò hướng + đo / theo mẫu), **Smart Rig** (Z-up, cm, lộn ngược, nhìn −Z, tên lỗi, A→T-pose, chuẩn hoá trục), **11 preset rig**, **14 module xương**, **ràng buộc** (nhìn theo, chép xoay, không xuyên sàn, gắn theo xương, xoắn), lăn bàn chân, remap hàng loạt.
- **Chụp frame & kiểm thử hình**: chụp PNG, bảng frame, so bóng mesh GLB/FBX đọc lại (IoU) và khớp BVH chiếu màn hình.
- **Bộ kiểm thử trong trang** (tab 5): 243 mục, nhóm A–N.

## Cấu trúc
- `bvh.html`, `index.html` — bản dựng sẵn (giống nhau).
- `src/` — mã nguồn: `00_shell.html` + các module JS `01_math` … `13_ui_rig`.
- `build.py` — ghép `src/` thành `bvh.html` / `index.html`: `python3 build.py`.
- `tools/run_pw.py` — chạy kiểm thử headless (Playwright + Chrome): `python3 tools/run_pw.py --tests`.
- `tools/fbxread.py` — đọc / kiểm tra cấu trúc FBX nhị phân.
- `samples/` — file mẫu đã xuất và một mesh chibi chưa rig để thử.

## Lưu ý
- Lần đầu phân tích video cần mạng để tải MediaPipe.
- Mixamo không nhận tải animation lên; dùng GLB/FBX xuất ra trực tiếp trong Blender / Unity / Unreal.


## Sửa tay + nhân vật chuẩn (hòa thượng)
- Nhân vật chuẩn `assets/hoathuong2.glb` (bản của nhân vật trên Drive) được nhúng sẵn vào `index.html`; trang mở là nạp nhân vật này. Mọi kiểm thử chụp frame dùng nó.
- `src/20_arms.js` (ARMS): chuyển các phép đo tay của `rigclaude_test.py` (repo nguyenvu16592bb/Blender) sang JS. Kết quả khớp Python 6/6 số. Phần sửa gồm: dời khuỷu về ~50% chiều dài tay, gắn lại da riêng vùng tay, IK giữ quỹ đạo cổ tay, bỏ pop, làm mượt, khuỷu không duỗi đơ, cổ tay trễ theo quán tính, đẩy tay khỏi thân, nối vòng lặp.
- Nhóm kiểm thử **O** (22 hàng): hòa thượng gốc → đã sửa, Mixamo, Tripo, khứ hồi GLB, chụp 8 frame trước/sau.
- rigclaude_test.py (Python) trên GLB: bản gốc 80 điểm / 17 FAIL; bản xuất lại chưa sửa 81 / 16; bản đã sửa tay **84 / 12** (`tools/rigclaude_*.json`).

## Bộ phận cơ thể · 5 vùng
- `src/22_parts.js` (PARTS): chia xương thành Đầu · Thân · Tay (trái/phải) · Chân (trái/phải) · Phụ kiện. Thứ tự xét: vai trò xương → lan xuống xương con → tên (tai, tóc, đuôi, cánh, vũ khí, tràng hạt, vạt áo…). Rig không có tên chuẩn thì chia theo cấu trúc cây: nhánh vươn cao nhất là cột sống, nhánh rẽ đi xuống là chân, rẽ ngang là tay.
- Viewport: tô màu theo bộ phận (shader đọc màu theo từng xương), ẩn hoặc cô lập bộ phận (ẩn cả mesh lẫn xương), hộp bao, nhãn, đưa camera tới bộ phận, chọn xương gốc.
- Weight: thống kê đỉnh / diện tích / chiều cao từng bộ phận. Bắt và sửa weight dính sai bộ phận (tay↔chân, đầu↔chân, trái↔phải; riêng vùng sát đường giữa như vạt áo, đáy quần thì cho phép trộn trái/phải).
- Animation theo bộ phận: ghép clip (vùng chọn lấy từ clip B), đóng băng, đưa về tư thế nghỉ, phóng đại biên độ, làm mượt, soi gương trái→phải lệch ½ nhịp, đo độ hoạt động + rung.
- Định nghĩa bộ phận: gán tay (kèm xương con), xuất / nhập JSON.
- Nhóm kiểm thử **P** (17 hàng).

## v7 — Mở rộng lớn (2026-12-04)
- **Xuất BVH riêng** (`src/24_bvhexport.js`): xuất 1 clip / hàng loạt / 1 bộ phận (7 phần); skeleton Mixamo / Tripo / Unreal / BVH cổ điển; đơn vị cm/m/inch, FPS 24–120, thứ tự xoay ZYX/ZXY/XYZ, root motion + khoá root, lọc kênh từng khớp, cắt frame/vòng lặp, gương, tư thế nghỉ T/A, xem trước, kiểm tra lại sau xuất (PASS 0,5 mm), lịch sử xuất.
- **IK/FK mở rộng** (`src/26_ikfk2.js`, `src/54_ikfk3.js`): IK ngón tay (CCD/FABRIK/2 xương, giới hạn từng đốt), ngón chân + lăn bàn chân, chuỗi cột sống 4 đoạn, cổ look-at, pole target, giới hạn từng khớp, trộn FK↔IK, lớp IK sống, gương/chép/dán, hoàn tác, pha mềm ±N frame, nướng sang FK; IK toàn thân, IK co giãn, khớp IK↔FK 1 nút, IK mềm, ghim theo thời gian.
- **Mocap video mở rộng** (`src/28_mocap2.js`): MediaPipe Hands 21 điểm nối IK ngón tay, theo dõi đầu/hàm, độ tin cậy từng khớp, làm mượt One Euro/Kalman, nhận diện trạng thái Idle/Run/Walk/Attack + nâng cao (nhảy, ngồi xổm, đá, xoay, cúi chào, thiền), tự hiệu chuẩn tỉ lệ, khoá chân v2, mocap thẳng ra BVH, cắt/chỉnh tốc/bước frame/hàng loạt/webcam, video dài >20 s xử lý theo đoạn 5 s có %/ETA/Hủy.
- **Viewport mở rộng** (`src/30_viewport2.js`): đa viewport, bookmark camera, turntable, X-ray, wireframe/solid/texture, heatmap weight, onion skin, motion trail, thước đo, lưới sàn, bóng người tham chiếu; hiện giới hạn khớp, tay nắm IK, trọng tâm + vùng chống đỡ, báo chân chạm đất, kéo sửa đường đi, thư viện tư thế. (Không có timeline gắn viewport — theo quyết định người dùng.)
- **Rig trên viewport** (`src/32_rigview.js`): kéo/tạo/xoá/tách/gộp/roll/đổi cha/đổi tên xương trực tiếp, đối xứng, snap mesh, cọ weight nâng cao, preset kéo-thả, hoàn tác mọi thao tác rig.
- **Bộ test Rig 3DLabTools** (`src/34_rigcheck.js`): đúng khung kiểm tra rig của công cụ Animation 3DLabTools — quy trình 5 bước, 23 vai trò ngữ nghĩa, validation theo mức Critical/High/Medium/Low, hồ sơ xương 35/64/133 + độ tin cậy từng bộ phận; riêng cho Mixamo (21/33/65) và Tripo, bảng đối chiếu Tripo↔Mixamo, chặn Retarget/Export khi còn lỗi High.
- **Import GLB/FBX** (`src/36_import.js`): chọn file + kéo-thả (Android), tự nhận diện rig, chạy ngay bộ test rig, cây xương + danh sách clip, tiến trình %/ETA/Hủy, giới hạn 50 MB.
- **Mobile** (`src/38_mobile.js`): mọi panel bật/tắt, ẩn hết để xem viewport toàn màn hình, thanh dưới 7 nút ≥44 px, nhớ trạng thái.
- **14 kiểu tay** (`src/40_hand2.js`): nắm đấm, mở, cầm kiếm/gậy/chén/hộp, kẹp, chỉ, chắp tay, vuốt, móc, phẳng, ngón cái, cầm bút + cong/xoè/ngón cái đối xứng/siết, vung tay, bake FK.
- **Sửa lỗi Auto-Rig Gen AI** (`src/42_aifix.js`): 6 loại lỗi (lệch trục, roll, xoắn, chuỗi đứt, thiếu khớp, rò weight) trên tay/chân/thân/cổ, báo cáo trước/sau, hoàn tác.
- **Sửa hòa thượng** (`src/44_monkfix.js`): xuyên thân (nhóm O) 3,4% → 2,5%, xoắn cổ tay 37,6° → 24,4°, rò áo 416 → 0 đỉnh; **sửa biến dạng clip Run** (`src/07_solve.js`): gốc là `setTarget()` không dựng lại `S.clips` + lỗi `TypeError` đọc `.name` của undefined — chiều cao frame 0 từ 1,166 m → 2,000 m.
- **Công thức chính chibi** (`src/48_chibi.js`): hiệu chuẩn theo chân, preset đầu 1/6–1/3, chibi 2/3 đầu, dwarf, SD; luật từng khớp, thích ứng chuyển động, khoá chân v2, áo dài + secondary motion, tự hiệu chuẩn theo clip, so sánh A/B.
- **Rig Controls + Skeleton + Auto Gen AI** (`src/50_ctrl.js`, `src/52_skel2.js`, `src/56_skelai.js`): control rig (hình điều khiển, thanh trượt tư thế, FK/IK + không gian, gương, pose blend), skeleton mở rộng (cây + tìm kiếm, đối xứng, mẫu Mixamo/Tripo/CMU 31, so sánh nguồn↔đích, đổi tên hàng loạt), Auto Gen Controls AI và Skeleton Auto Gen AI (nhận diện giải phẫu + độ tin cậy %, tự đặt khớp, gắn da + weight, chạy bộ test rig).
- **Sửa chụp frame**: ảnh không còn đè nhau (lưới từng ô + nhãn), hết mờ trắng, chụp đúng định dạng.
- **Bộ kiểm thử trong trang: 768 hàng — 729 PASS / 9 WARN / 0 FAIL / 30 INFO, điểm 99** (v6: 282 hàng, 270 PASS / 1 FAIL). **FAIL duy nhất của v6 (nhóm O xuyên thân 3,4%) đã hết.** 0 pageerror, 0 console error. Xuất BVH Mixamo kiểm lại PASS, sai lệch lớn nhất 0,003 mm.
- `src/` nay có 58 file (`00_shell.html` + `01` … `57`); `build.py` ghép thành `bvh.html` / `index.html` (3.975.270 B, md5 `9217ba7c71e9e82b660070b73528801a`).
