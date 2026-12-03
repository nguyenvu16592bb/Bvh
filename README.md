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
