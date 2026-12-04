# V3 — File quyền trượng chuẩn để test vũ khí (vòng v8, repo Bvh)

- **File chuẩn:** `samples/quyentruong_chuan.fbx` — 865.292 B, md5 `07200528d8494cbcedcad2985b66a360`, FBX 7400, xuất bằng Blender 5.1.2 headless.
- **File gốc (chỉ đọc, KHÔNG sửa):** `~/workspace/user/files/quyentruong_opt1mb_130127.fbx` — 1.016.732 B, md5 `30a5dddf95f4306a16edc082a5c8d5ad` (đã xác minh lại sau khi làm: md5 không đổi), FBX 7300.
- **Không đẩy GitHub. Không sửa cây v6/v7, không sửa repo, không sửa file .js nào.**
- **Kết luận nhanh:** file gốc là tích trượng (khakkhara) thật, đủ chi tiết (vòng lớn + lửa + chuỗi hạt + dải vải + chuôi quấn), nhưng **chuôi Ø ~100 mm — tay hòa thượng chibi không nắm được**. Bản chuẩn scale đều **×0,40**: dài 1.999 m → **0,799 m**, chuôi **Ø ~40 mm**, vừa lòng bàn tay. Đánh đổi: trượng ngắn (xem §4).

## 1. Số đo gốc vs chuẩn

| Hạng mục | Gốc | Chuẩn | Cách đo |
|---|---|---|---|
| Kích thước file | 1.016.732 B | 865.292 B | `ls` |
| FBX version | 7300 | 7400 | header byte 23–27 |
| Mesh | 1 (`node_0`) | 1 (`QuyenTruong_Chuan`) | Blender import |
| Verts | 14.629 | 14.629 (Blender) / 14.647 (parser trang, +18 do tách seam UV) | Blender + `FBX.parse` |
| Tris | 16.000 (toàn tri, 0 quad, 0 ngon) | 16.000 | Blender + `FBX.parse` |
| Poly suy biến | 0 | 0 | Blender |
| UV | 1 lớp `UVMap`, range [0, 1], 0 loop ngoài [0, 1] (48.000 loop) | y hệt | Blender |
| Texture | 2 ảnh **nhúng** (packed): `Material_map_0` 512×512 (base color), `Material_normalMap_1` 512×512 (normal) | y hệt, vẫn nhúng | Blender (packed=true) |
| Material | 1 (`Material`: Principled + 2 Image Texture, normal map nối đúng) | y hệt | Blender node tree |
| Xương / animation | **không có** (0 armature, 0 action) | không có | Blender + parser |
| Mảnh rời (loose islands) | 647 (hạt, vòng, dải vải — theo thiết kế) | 647, giữ nguyên | bmesh flood-fill |
| Cạnh biên (boundary edges) | 12.080 / 30.040 (40%) | giữ nguyên | bmesh (xem §5) |
| Kích thước (dài × rộng × sâu) | 1.998,6 × 593,4 × 225,0 mm | 799,4 × 237,3 × 90,0 mm | bbox (Blender + parser trang) |
| Trục dài | Z (Blender) = **Y (hệ trang)** | Z (Blender) = **Y (hệ trang)** | parser: `longAxis=Y` |
| Trục gốc / pivot | gốc ở **đuôi** (butt, z=0), trục thân lệch (+4,8, +7,7) mm khỏi gốc | gốc ở **điểm cầm** (xem §3), trục thân căn giữa gốc | Blender |
| Ø thân (z 0,25–0,85 m) | ~100 mm (95–111 theo lát cắt) | **~40 mm** (39,8–40,8 đo trên render) | lát cắt đỉnh + silhouette render |
| Ø đoạn quấn (wrap, z 0,88–1,08 m) | ~116–126 mm | **~46 mm** (45,5–46,8 đo trên render) | như trên |
| Ø chuôi đuôi (pommel, z 0–0,10 m) | ~179 mm | ~71 mm | như trên |
| Ø vòng đầu | 593 mm (z 1,35–2,00 m) | 237 mm | bbox |
| Điểm cầm (grip) | tâm đoạn quấn, **z = 980 mm** từ đuôi | **392 mm** từ đuôi (gripFrac 0,490) | §3 |

Quy ước trục của trang (đã kiểm trong `src/05_fbx.js` + `src/74_weapons.js`): **Y lên, Z trước, X ngang** (UpAxis 1, FrontAxis 2). Hệ vũ khí: **gốc y=0 ở đuôi, điểm cầm ở y=gripM, đầu trượng ở y=lenM, trục dài +Y**. File chuẩn tuân đúng quy ước này sau khi parser trang chuyển Z-up → Y-up (parser tự xoay −90° quanh X; đã kiểm bằng `FBX.parse` thật, xem §6).

## 2. Bàn tay hòa thượng chibi (đo từ `assets/hoathuong2.glb`, cao 1,998 m)

- **Dài lòng bàn tay (cổ tay → khớp ngón): 66,1 mm** (xương `mixamorig:LeftHand`; mesh: 60–66 mm).
- **Rộng lòng bàn tay: ~78 mm** (span Y của đỉnh lòng bàn tay gần trục tay; có nhiễu tay áo choàng, ±10 mm).
- **Dài xương ngón giữa: KHÔNG CÓ** — rig chỉ có chuỗi ngón trỏ (`LeftHandIndex1–4`), không có xương ngón giữa/ngón khác.
- **Chuỗi ngón trỏ không tin cậy** (đã biết: tay tin cậy 5%): xương dài tới x=0,97 m trong khi đầu ngón mesh chỉ tới x≈0,75 m — xương chìa ra ngoài mesh ~200 mm.
- **Ngón tay (mesh, mitten): ~43 mm** từ khớp ngón tới đầu ngón; tổng dài bàn tay (cổ tay → đầu ngón, mesh) **~140 mm**.
- **Kết luận cỡ nắm:** vòng nắm tối đa tay này khép được ≈ rộng lòng (78) + 2×dài ngón (43) ≈ 164 mm chu vi → Ø tối đa ~52 mm; **Ø thoải mái ≈ 40 mm**. Chuôi gốc Ø 100 mm (chu vi 314 mm) là **gấp ~2,5 lần** cỡ nắm được. Đối chiếu: gậy mẫu của chính trang (`src/74_weapons.js`, type `staff`) có tiết diện 32×40 mm với nhân vật cao 2 m — khớp với Ø 40 mm đã chọn.

## 3. Điểm cầm (grip point) và pivot

- **Vị trí cầm = tâm đoạn quấn vải (wrap)**: dải quấn dày hơn thân (bán kính 59–63 mm so với thân 47–53 mm), z **880–1.080 mm** từ đuôi, tâm **z = 980 mm** (gốc). Đây là điểm cầm theo thiết kế của model (dày + nhám để nắm), không phải giữa thân.
- **Pivot file chuẩn đặt TẠI điểm cầm** (gốc tọa độ = điểm cầm): đuôi ở **y = −392 mm**, đầu trượng ở **y = +407,4 mm** (hệ trang, sau parse). Trục thân đã căn giữa gốc (gốc lệch +4,8/+7,7 mm đã sửa).
- **Kiểm chứng vị trí cầm trên render sau:** đo silhouette cột giữa ảnh `v3-qt-chuan-grip.png` (0,25 mm/px): đoạn quấn rộng 45,5–46,8 mm ở z +40…−30 mm, thân thường 39,8–40,8 mm ở z −40…−150 mm — tức đoạn quấn ôm đúng gốc tọa độ (sai số ~5 mm).
- **Lưu ý cho đội V:** `importWeapon` (`src/74_weapons.js:703`) tự lấy bbox-min làm đuôi và căn giữa X/Z nên **nó bỏ qua pivot của file** — đội V phải truyền `gripM` tường minh (xem §7). Pivot ở điểm cầm chỉ có tác dụng khi dùng file trực tiếp trong Blender/Unity/Mixamo (chuẩn game: pivot vũ khí ở điểm cầm).

## 4. Scale — quyết định và đánh đổi

- **Hệ số scale: ×0,40, scale đều (uniform) trên cả 3 trục.** Chuôi 100 mm → 40 mm; vòng đầu 593 mm → 237 mm; dài 1.999 m → **0,799 m**.
- **Vì sao không scale riêng đường kính (radial-only):** vòng đầu nằm trong mặt phẳng X–Z; scale X/Y riêng sẽ bóp vòng thành ellipse 237×593 mm, hạt/vải cũng méo theo — hỏng hình. Scale đều giữ nguyên mọi tỉ lệ, chỉ ngắn lại.
- **Đánh đổi (đã cân nhắc, ghi rõ):** trượng chuẩn dài 0,80 m thay vì ~1,8–2,0 m — thành **tích trượng ngắn** (tầm với ngắn hơn gậy mẫu của trang `staff` 0,90×H = 1,8 m). Đây là giá phải trả để chuôi vừa tay mà không méo hình. Nếu đội V muốn bản dài để test tầm với: gọi `importWeapon` với `lenM: 1.8` (scale 2,25) — nhưng chuôi lúc đó Ø ~90 mm, preset tay "Cầm gậy" sẽ không khép được; **không khuyến nghị cho bài test grip**.
- Góc cầm mặc định: **`gripAngle: 0`** (không nghiêng). Vòng đầu nằm trong mặt phẳng X–Y hệ trang → mặt vòng hướng ±Z, tức hướng trước/sau nhân vật lúc nghỉ — đúng hướng tích trượng.

## 5. Lỗi mesh/UV — đã sửa / không sửa

**Đã sửa:**
- Trục thân lệch (+4,8, +7,7 mm) khỏi gốc → đã căn giữa gốc.
- Pivot gốc ở đuôi → chuyển về điểm cầm (z 980 mm gốc).
- Object rỗng `Armature` (EMPTY, không phải armature thật, còn sót từ file nguồn) → đã xóa (parser trang: gốc 2 node → chuẩn 1 node).
- Object còn rotation X=90° (do import FBX) → đã apply vào mesh, object về transform đơn vị.
- Scale về cỡ tay (×0,40, §4).

**Không sửa được / không sửa (ghi rõ lý do):**
- **12.080 cạnh biên / 30.040 (40%)**: tập trung ở cụm đầu (z 1,0–1,8 m: 10.268 cạnh — vòng, đĩa lửa, hạt, dải vải là vỏ mở mỏng, làm theo kiểu đó từ gốc); vùng thân chỉ ~302 cạnh (mép nắp đuôi + đầu đoạn quấn). Lấp kín sẽ phải remodel cụm đầu → không làm; không ảnh hưởng import/render của trang (mesh vẽ dạng triangle soup).
- **647 mảnh rời**: theo thiết kế (hạt chuỗi, vòng treo, dải vải là mảnh riêng) — không merge/weld.
- **Không có xương/animation trong file gốc** — vũ khí không cần; trang tự thêm xương `Weapon_<tay>` + `Weapon_End` lúc gắn (`attach`, `src/74_weapons.js:228`).
- **Texture tham chiếu `.fbm` ngoài không tồn tại** (`.../hoanthuongTL_opt1mb_113738__mixamo.fbm/Material_map_0.jpg`): không sao vì cả 2 ảnh đều **đã nhúng (packed)** trong file; xuất lại vẫn nhúng đủ 2 ảnh 512×512.
- UV sạch (0 loop ngoài [0,1]), 0 poly suy biến, 0 quad/ngon — không có gì để sửa.

## 6. Kiểm chứng (không kiểm trình duyệt — theo phân công)

1. **Import lại vào Blender 5.1.2:** 1 mesh, 14.629 verts, 16.000 tris, UV [0,1] 0 lỗi, 2 texture packed, 0 armature/empty/action; bbox 237,3×90,0×799,4 mm; gốc đúng điểm cầm (đuôi −392,0 / đầu +407,4 mm). **PASS.**
2. **Parser FBX của chính trang** (`FBX.parse` từ `src/01_math.js` + `02_skel.js` + `63_fbx2.js` + `05_fbx.js`, chạy bằng Node): đọc được file chuẩn — 1 mesh, 0 joint, `longAxis=Y`, ext 0,2373×0,7994×0,0900 m, UV có, `image=embedded`, `anims=[]`. File gốc đọc tương tự (longAxis=Y, ext 0,5934×1,9986×0,2250 m). **PASS.**
3. **Render trước/sau** (Blender Workbench, xem §8): hình dáng giữ nguyên, tỉ lệ giữ nguyên, đoạn quấn đúng vị trí cầm. **PASS bằng mắt.**
4. `node --check` không áp dụng (không sửa .js). Không đẩy GitHub. File gốc md5 không đổi sau khi làm.

## 7. Hướng dẫn đội V gắn file chuẩn vào hệ thống vũ khí

Đường import đã có: `WEAPONS.importWeapon(sc, arrayBuffer, opts)` (`src/74_weapons.js:703`) — tự tìm trục dài → Y, gốc y=0 ở đuôi, scale về `lenM`. Gọi đúng như sau:

```js
const buf = await (await fetch('samples/quyentruong_chuan.fbx')).arrayBuffer();
const r = await WEAPONS.importWeapon(sc, buf, {
  filename: 'quyentruong_chuan.fbx',
  type: 'staff',          // dùng def staff: hands 'both', handPreset 'staff'
  lenM: 0.7994,           // dài thật của file chuẩn (m)
  gripM: 0.392,           // BẮT BUỘC truyền tường minh — mặc định gripFrac 0.5 cho 0.400 m (lệch 8 mm)
  keepScale: true,        // giữ đúng cỡ file (scale = 1)
  hand: 'R',              // tay chính phải; bỏ field này nếu muốn 2 tay (def staff mặc định both)
  handPreset: 'staff',    // preset tay "Cầm gậy"
  gripAngle: 0            // không nghiêng (vòng hướng trước/sau)
});
// kỳ vọng: r.ok, r.lenM ≈ 0.7994, r.gripM = 0.392, r.longAxis = 'Y', r.scaleUsed = 1
```

- **Tay phụ (2 tay):** điểm bám tay phụ tự chọn trên chuôi theo `shaftPointRest(st, s)` — chuôi dưới điểm cầm chỉ dài 0,392 m nên tay phụ nên bám **phía trên điểm cầm** (s trong khoảng 0,41–0,78 m từ đuôi, tức đoạn thân giữa điểm cầm và cổ vòng). Đừng đặt tay phụ dưới điểm cầm (không đủ chỗ: chỉ 0,39 m, tay phụ sẽ chạm chuôi đuôi).
- **Test nên chạy sau khi gắn:** `measureGripAll` (trượt tương đối ≤ 2 mm), gắn tay phải + chạy clip Idle/Walk/Run/Attack, kiểm vòng đầu không xuyên thân lúc vung (vòng Ø 237 mm, dày 90 mm — rộng hơn thân người chibi, dễ chạm vai/đầu khi vung ngang).
- **Không dùng file gốc để test grip** (chuôi Ø 100 mm — test sẽ FAIL do thiết kế, không phải do code).

## 8. Ảnh render (`~/workspace/.shot-v8/`)

| File | Nội dung |
|---|---|
| `v3-qt-goc-front.png` | Trước — toàn trượng, mặt trước |
| `v3-qt-goc-side.png` | Trước — toàn trượng, mặt bên |
| `v3-qt-goc-dau.png` | Trước — cận cảnh đầu trượng (vòng + lửa) |
| `v3-qt-goc-chan.png` | Trước — cận cảnh chuôi đuôi |
| `v3-qt-goc-grip.png` | Trước — cận cảnh điểm cầm (đoạn quấn + chuỗi hạt + dải vải) |
| `v3-qt-chuan-full.png` | **Sau — toàn trượng chuẩn, mặt trước** |
| `v3-qt-chuan-side.png` | Sau — toàn trượng chuẩn, mặt bên |
| `v3-qt-chuan-grip.png` | **Sau — cận cảnh điểm cầm (gốc tọa độ ở giữa ảnh)** |
| `v3-ht2-front.png` | Tham chiếu — hòa thượng chibi (tay buông, pose Idle) |

Script làm việc (không phải deliverable): `~/workspace/.shot-v8/v3-probe-*.py`, `v3-build-chuan2.py`, `v3-verify-chuan.py`, `v3-render-*.py`, `v3-site-parse*.js`.

## 9. Lỗi còn lại (đội V cần biết)

1. Trượng chuẩn **ngắn (0,80 m)** — cố ý để vừa tay (§4); test tầm với/vung cần nhớ con số này, đừng so với gậy mẫu 1,8 m của trang.
2. Cụm đầu có 10.268 cạnh biên (vỏ mở) — import/render bình thường, nhưng đừng dùng file này làm mẫu test "mesh kín".
3. Không có xương/animation trong file — bình thường với vũ khí; trang tự thêm xương lúc gắn.
4. Tay hòa thượng là **bàn tay mitten, ngón không tách** — preset "Cầm gậy" sẽ nắm kiểu bọc (wrap) chứ không ôm từng ngón; ngón trỏ rig dài hơn mesh ~200 mm nên đừng dùng xương ngón để đo điểm chạm.
5. Chuỗi hạt + dải vải là mảnh rời gắn theo trượng — khi vung mạnh chúng không có physics riêng (đi theo thân trượng như khối cứng).
