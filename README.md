# Bvh — Video mocap → BVH · GLB · FBX cho Mixamo / Tripo

Công cụ web một file duy nhất: quay video (hoặc camera trực tiếp) rồi trích chuyển động
thành BVH, GLB và FBX cho rig Mixamo và Tripo. Mở `bvh.html` (hoặc `index.html`,
bản giống hệt) bằng Chrome hoặc Edge là dùng được, không cần cài đặt.

## Tính năng chính

- **Nguồn chuyển động:** video, camera trực tiếp, 6 động tác mẫu có sẵn (đi, ngồi xổm,
  nhảy, vẫy tay, đá, xoay người), hoặc mở file BVH/JSON có sẵn.
- **Rig đích:** Mixamo, Tripo (gốc Armature), Mixamo không tiền tố, Unreal, BVH cổ điển.
  Có thể nạp model GLB/FBX của mình làm rig đích và giải mocap lên đó.
- **Giải và lọc:** lọc nhiễu, lấp điểm khớp bị mất, loại điểm nhảy bất thường; đặt nhân
  vật đứng đúng mặt đất, tạo root motion theo chân trụ; khoá chân chống trượt; hông tự
  hạ khi chân bị duỗi quá tầm với; clip lặp tự cắt còn đúng một chu kỳ.
- **Xuất file:** BVH (đơn vị cm, m hoặc inch); GLB (giữ nguyên model gốc, chỉ thay
  animation); FBX nhị phân 7.4 có mesh, skin, texture và nhiều clip.
- **Viewport xem lại:** nút “Xuất BVH + GLB + FBX, đọc lại & kiểm thử” đọc lại đúng
  các file vừa xuất và cho chạy cạnh nhau trên 3 viewport để so sánh.
- **Tab 6 · Xương:** tạo xương chibi và thấp lùn — người thường 7.5 đầu, anh hùng 8.5,
  trẻ em 5.5, dwarf 4.2, chibi 3 / 2.5 / 2 / 1.6 đầu; 15 thanh chỉnh trực tiếp; xương
  phụ 5 ngón × 3 đốt, tai; bộ tên xương Mixamo / Tripo / Unreal / BVH; tự đo mesh
  chưa rig (GLB/FBX/OBJ) rồi dựng xương khớp với mesh; mocap tự giải lại lên rig
  chibi mới.
- **Tab 7 · Da & weight:** gắn da vào xương (nhiệt/khuếch tán, theo khoảng cách, hoặc
  cứng); tách trái/phải, đầu cứng, tối đa 4 xương mỗi đỉnh; cọ vẽ weight; làm mượt,
  chuẩn hoá, đối xứng weight; kiểm tra uốn khuỷu/gối 90° và clip ROM 8 giây.
- **Tab 8 · IK / FK:** FK kéo vòng X/Y/Z + thanh trượt Euler; IK tay nắm cổ tay/cổ
  chân/đầu, khuỷu/gối, giải FABRIK hoặc CCD; lớp IK sống ghim tay/chân suốt clip,
  trộn FK ↔ IK, xuất file tự ghi IK thành FK; lật gương, chép/dán tư thế, hoàn tác.
- **Giao diện:** menu phải có thanh cuộn luôn hiện, mục gập/mở được; trên điện thoại
  viewport ở trên, menu ở dưới tự cuộn riêng.

## Kiểm thử

Bộ kiểm thử tích hợp trong trang (nút “Kiểm thử”): **177 mục — 171 PASS, 2 WARN,
0 FAIL, điểm 99** (đã chạy kiểm chứng lại ngày 2026-12-04). 2 WARN là độ rung ở bàn
chân trong clip đi bộ mẫu. Đọc lại file vừa xuất: sai lệch vị trí khớp BVH 0,002 mm,
GLB 0,0001 mm, FBX 0,001 mm so với bản gốc.

## Dùng mã nguồn

```bash
python3 build.py        # dựng lại bvh.html từ src/
```

- `src/00_shell.html` + `src/01_math.js` … `src/13_ui_rig.js`: mã nguồn của trang.
- `fbxread.py`: đọc/kiểm tra cấu trúc file FBX.
- `run_pw.py`: chạy trang + bộ kiểm thử bằng Playwright (đường dẫn trong file trỏ
  tới môi trường gốc, chỉnh lại cho máy của bạn trước khi chạy).

## File mẫu

- `mau_xuat/walk_tripo.bvh`: clip đi bộ mẫu đã xuất cho rig Tripo.
- Các file mẫu nhị phân (`walk_tripo.glb`, `walk_mixamo.glb`, `walk_tripo.fbx`,
  `walk_mixamo.fbx`, `chibi_chua_rig_A_pose.glb`) nằm trong
  `bvh_ma_nguon_v2.zip` ở repo này (file zip gốc), dùng thử phần “Đo mesh & tạo
  xương khớp”.

## Giới hạn cần biết

- Lần đầu phân tích video cần có mạng để tải MediaPipe; sau đó trang chạy hoàn toàn
  trên máy bạn (trình duyệt lưu cache).
- File FBX xuất ra chưa được mở kiểm tra trong Blender, Unity hay Unreal.
- Chỉ dùng một camera nên chiều sâu (động tác tiến/lùi về phía camera) kém chính xác
  hơn chiều ngang.
- Mixamo không cho tải animation lên — dùng file GLB/FBX xuất ra trực tiếp trong
  engine hoặc Blender.
- Weight tự động tính theo khoảng cách tới xương rồi làm mượt trên lưới, không phải
  bone heat chính xác như Blender.
