# INTEGRATION-M2 — Vòng tròn vàng quanh đầu (control shape) lệch trục đầu (Đội M2, v8)

- Repo: Bvh, vòng v8-import. **KHÔNG đẩy GitHub. KHÔNG chạy `build.py` trong thư mục chung** (điều phối viên build lại sau).
- File duy nhất được sửa: `src/14_ctrl.js` (hàm mới `headMeshShape` + 1 dòng trong `autoShapes`, nhánh `role === 'head'`).
- Build chung không động: `bvh.html` md5 vẫn `1ab67ad7…`. Build scratch kiểm chứng: `~/workspace/.shot-v8/M2-build/bvh.html` md5 `6b20c3ee…` (dựng lại bằng đúng `build.py`, symlink `src/` + `assets/`).
- Tiếp nối INTEGRATION-M §4: vòng tròn vàng quanh đầu là **control shape đầu** (`#sShow` tắt thì mất), không phải xương hay điểm mocap.

## 1. Cách đo mesh đầu (đo thật, trình duyệt thật)

Vị trí đỉnh = tư thế nghỉ qua `RIG.restPN` (skin theo `worldRest`).

- **Phương pháp chính — cây xương đầu:** đỉnh có xương weight trội thuộc cây con của khớp Head (Head + con cháu, **không lấy cổ**). Hòa thượng: 2.653 đỉnh; Tripo/Mixamo: 128 đỉnh; chibi25 mannequin: 240 đỉnh.
- **Phương pháp đối chiếu — PARTS:** đỉnh có `PARTS.vertexParts == 'head'` (gồm cả cổ). Hòa thượng: 2.675 đỉnh, tâm/bán kính gần như trùng cây đầu (tâm lệch nhau 3 mm) — 2 phương pháp khớp nhau, dùng cây đầu làm chuẩn vì không lẫn cổ.
- **Tâm đầu thật** = tâm bbox các đỉnh đầu. **Bán kính thật** = max khoảng cách từ tâm tới đỉnh trong **mặt phẳng hình** (⊥ xương đầu — vòng shape nằm ngang nên chỉ bán kính ngang mới đúng thước; bán kính cầu bao cũng ghi để đối chiếu).
- **Kiểm outlier trước khi chọn max:** hòa thượng p50 = 294 mm, p90 = 352, p95 = 377, p98 = 388, p99 = 391, max = 403 mm — max không phải outlier (mặt sọ trơn), dùng max được. Đỉnh xa nhất nằm ở 2 bên sọ, ngang tầm giữa đầu (y ≈ −0,1 so với tâm).
- Trục khung đầu lúc nghỉ: X = [1,0,0], Y ≈ [0,1,0], Z ≈ [0,0,1] (hòa thượng) — vòng nằm ngang đúng như nhìn thấy.

**Đính chính ước lượng cũ:** INTEGRATION-M §4 ghi "đầu thật (~250 mm)". Đo thật: đầu hòa thượng **rộng 0,78 m, cao 0,73 m** (đầu chibi khổng lồ + râu dài đều weight vào xương Head; đỉnh sọ = đỉnh nhân vật, y = 2,0 m). Bán kính ngang thật = **403 mm**, bán kính cầu bao = 475 mm. Vòng cũ R = 573 mm tức **1,42× bán kính ngang** (không phải 2,3× — con số 2,3× so với ước lượng 250 mm). Lệch tâm 151 mm, chủ yếu **lệch sau 145 mm** (tâm vòng z = −0,145, tâm đầu z = 0) + cao hơn 42 mm — nhìn như vầng hào lệch sau–trên đầu.

## 2. Số đo TRƯỚC → SAU sửa (cùng thước, tư thế nghỉ)

| Nhân vật | R vòng trước | R vòng sau | Tâm lệch trước | Tâm lệch sau | R / R-ngang trước → sau | along / off sau |
|---|---|---|---|---|---|---|
| **Hòa thượng** (H 1.998 m, xương đầu 716 mm) | **573 mm** | **484 mm** | **151 mm** (cao 42, sau 145) | **0,0 mm** | 1,42 → **1,20** | along 0,491, off [−0,005, 0, 0,072] |
| **Tripo** `walk_tripo.glb` (H 1.825 m, xương đầu 180 mm) | 146 mm | **132 mm** | 11,6 mm | **0,0 mm** | 1,33 → **1,20** | along 0,501, off [0, 0, 0,004] |
| **Mixamo** `walk_mixamo.glb` (H 1.825 m, xương đầu 180 mm) | 146 mm | **132 mm** | 11,6 mm | **0,0 mm** | 1,33 → **1,20** | along 0,501, off [0, 0, 0,004] |
| **Chibi25** mannequin (H 0.999 m, xương đầu 304 mm) | 243,2 mm | **226,2 mm** | 20,2 mm | **0,0 mm** | 1,29 → **1,20** | along 0,500, off [0, 0, 0,014] |

- Mục tiêu đặt ra (R ≤ 1,3× đầu thật, tâm cách tâm đầu ≤ 50 mm): **đạt cả 4 nhân vật** — R = đúng 1,20× bán kính ngang, tâm trùng tâm bbox mesh đầu (0,0 mm).
- R / bán kính cầu bao sau sửa: hòa thượng 1,01; Tripo/Mixamo 1,20; chibi 1,04.
- Tripo/Mixamo: công thức cũ vốn gần đúng với người thường (chỉ thừa 1,33×) nên sau sửa chỉ nhỏ lại 14 mm — không phá nhân vật thường.

## 3. Sửa — `src/14_ctrl.js` (chỉ nhánh `head` trong `autoShapes`)

Hàm mới `headMeshShape(sc, hj, fr)` (dòng ~66), `autoShapes` nhánh head thành:

```js
else if (role === 'head') s = headMeshShape(sc, j, fr) || { type: 'circle', size: Math.max(0.08, L * 0.8), along: 0.55 };
```

- Tâm = tâm bbox đỉnh đầu (cây xương Head); bán kính = **1,2×** bán kính lớn nhất trong mặt phẳng hình (⊥ xương đầu); tâm thể hiện qua `along` (thành phần dọc xương) + `off` (phần lệch ngang/trước–sau trong khung xương, chia cho H — đúng quy ước của `shapeMat`).
- Dự phòng theo tầng: cây đầu < 8 đỉnh → đỉnh vùng `'head'` của PARTS; không mesh / không weight / số đo vô lý (`rad < 0,01·H`, `rad > 0,75·H`, `|along| > 2`) → **rớt về đúng công thức xương cũ**. Mọi lỗi đều `try/catch → null`, không bao giờ ném.
- API giữ nguyên: `autoShapes(sc)` trả `out` như cũ; `ensureShapes`, `setShape`, `mirrorShape`, `scaleAll`, `shapeMat`, `shapeLines`, `allLines`, `pickShape` không đổi chữ nào. `node --check src/14_ctrl.js` OK.
- **Shape user chỉnh tay không bị ghi đè:** `ensureShapes` chỉ gọi `autoShapes` khi `sc.shapes` chưa có (hành vi cũ, đã kiểm lại — xem §5). Nút "tạo lại hình tự động" (`#bShAuto`) vẫn là hành động chủ ý của user, gọi `autoShapes` trực tiếp như trước.
- **Các shape khác KHÔNG sửa:** chỉ nhánh `head` đổi. Lý do: các shape thân/tay/chân lấy theo độ dài xương của chính đoạn đó (không có xương "dài bất thường" kiểu Head→HeadTop_End gồm mũ); không đo được chúng lệch theo cùng nguyên nhân. Hồi quy đo được ở §5: giống hệt trước sửa.

## 4. Ảnh đối chiếu 3 góc (hòa thượng, tư thế nghỉ, `#sShow` bật)

Trước sửa → sau sửa (build scratch sau sửa; trước sửa xem INTEGRATION-M §8 + file `M2-before-*`):

| Góc | Trước sửa | Sau sửa |
|---|---|---|
| Chính diện | `~/workspace/.shot-v8/M2-before-front.png` — vòng vàng to như vầng hào, lệch trên–sau đầu | `~/workspace/.shot-v8/M2-after-front.png` — vòng ôm sọ ở ngang tầm mắt/mũi, rộng hơn sọ ~1,2× |
| Phải (nghiêng) | `~/workspace/.shot-v8/M2-before-right.png` | `~/workspace/.shot-v8/M2-after-right.png` — vòng nằm ngang giữa đầu, ôm cả trước–sau (mũi/râu) |
| Trên | `~/workspace/.shot-v8/M2-before-top.png` | `~/workspace/.shot-v8/M2-after-top.png` — vòng tròn ôm sọ từ trên, lề đều 4 phía |

(Lưu ý: trong ảnh sau sửa vòng hiện màu **trắng** vì probe đã click chọn nó để kiểm `shapePick` — shape được chọn vẽ màu trắng; chưa chọn thì vẫn vàng `[1,0.85,0.25]`.)

## 5. Hồi quy + kiểm control (build scratch, 0 pageerror mọi probe)

- **Shape khác không đổi:** 9 shape/nhân vật (chest, spine, neck, upperarm_L, lowerarm_L, upperleg_L, lowerleg_L, hand_L, foot_L) × 4 nhân vật — `size`/`along`/tâm/bán kính **giống hệt** trước sửa (so JSON từng trường).
- **Shape user chỉnh tay:** `setShape` head thành `{type:'star', size:0,05, along:0,2, off:[0,03,0,−0,02], rot:[10,20,30]}` rồi `scaleAll(sc, 1.5)` → gọi `ensureShapes` 2 lần → shape giữ nguyên `star`, size 0,075, off/rot y nguyên. **PASS.**
- **Chọn bằng hình:** `A.shapePick` tại điểm chiếu của vòng đầu → trúng `mixamorig:Head`; **click chuột thật** lên canvas tại điểm đó → `#sBone` hiện `mixamorig:Head`. **PASS.**
- **Shape bám theo đầu khi tạo dáng:** clip Walk frame 15 — tâm shape vs tâm bbox mesh đầu đã skin (2653 đỉnh): lệch **2,9 mm** (sai số làm tròn tư thế, không phải lệch hệ). **PASS.**
- **Không có `CTRL.selfCheck`:** grep toàn `src/` không có hàm này — thay bằng 3 kiểm trên (pick thật + posed + user-edit).
- Bộ test tích hợp 802 hàng **chưa chạy lại sau sửa** — chờ điều phối viên build lại + chạy đủ bộ. Lý do an toàn: chỉ nhánh `head` của `autoShapes` đổi; các test hình nhóm K dùng `RIG.build(..., false)` (không mesh) nên `headMeshShape` trả `null` → rớt về đúng công thức cũ, kỳ vọng test không đổi; các shape khác giống hệt theo đo §5. Tuy vậy vẫn phải chạy đủ bộ sau build để xác nhận PASS không tụt / 0 FAIL mới.
- Probe: `~/workspace/.shot-v8/M2-measure-before.js`, `M2-measure-before.json`, `M2-analyze.js` (+`M2-analyze.log`), `M2-verify-after.js`, `M2-measure-after.json`, `M2-build/` (build scratch).

## 6. Hàng test đo shape đầu vs mesh đầu — để điều phối viên nối vào probe (KHÔNG sửa `11_tests.js`)

Đo độc lập (không gọi `headMeshShape` — tránh test vòng tròn chính nó). Dán vào `runCtrl`, dùng `row('K', ...)` như các hàng hình sẵn có:

```js
// Đo shape đầu vs mesh đầu thật: tâm shape phải trùng tâm bbox đỉnh đầu (≤ 50 mm),
// bán kính ≤ 1,3× bán kính ngang của mesh đầu. Đo độc lập với headMeshShape().
{ const headStats = (sc) => { const R = SK.roles(sc), hj = R.head, W = SK.worldRest(sc);
    const sub = new Set([hj]); { const st = [hj]; while (st.length) { const j = st.pop();
      for (const c of sc.nodes[j].children) if (sc.joints.includes(c)) { sub.add(c); st.push(c); } } }
    const pts = []; for (const m of sc.meshes) { if (!m.wgt || !m.jnt) continue;
      const { P } = RIG.restPN(sc, m), nv = P.length / 3;
      for (let v = 0; v < nv; v++) { let bj = -1, bw = 0;
        for (let c = 0; c < 4; c++) { const w = m.wgt[v * 4 + c]; if (w > bw) { bw = w; bj = m.jnt[v * 4 + c]; } }
        if (bw > 0 && sub.has(sc.joints[bj])) pts.push([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]); } }
    if (pts.length < 8) return null;
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const p of pts) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], p[c]); mx[c] = Math.max(mx[c], p[c]); }
    const C = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
    const fr = CTRL.frames(sc), f = fr.map.get(hj), Bw = M.m3mul(M.m4rot3(W[hj]), f.B);
    const X = [Bw[0], Bw[3], Bw[6]], Z = [Bw[2], Bw[5], Bw[8]]; let rad = 0;
    for (const p of pts) { const d = M.sub(p, C); rad = Math.max(rad, Math.hypot(M.dot(d, X), M.dot(d, Z))); }
    return { C, rad }; };
  const checkHead = (sc, label) => { const R = SK.roles(sc), hj = R.head, W = SK.worldRest(sc);
    CTRL.ensureShapes(sc); const T = CTRL.shapeMat(sc, hj, sc.shapes[sc.nodes[hj].name], W);
    const hs = headStats(sc); if (!hs) return row('K', 'Shape đầu ôm mesh đầu (' + label + ')', 'INFO', 'không có mesh đầu để đo');
    const dc = M.dist(T.o, hs.C) * 1000, rr = T.sz / hs.rad;
    return row('K', 'Shape đầu ôm mesh đầu (' + label + '): tâm ≤ 50 mm, R ≤ 1,3×',
      dc <= 50 && rr <= 1.3 ? 'PASS' : 'FAIL', 'tâm lệch ' + dc.toFixed(1) + ' mm · R ' + (T.sz * 1000).toFixed(0) + ' mm = ' + rr.toFixed(2) + '× R mesh', ptsNote(hs)); };
  const ptsNote = hs => 'R mesh ngang ' + (hs.rad * 1000).toFixed(0) + ' mm';
  rows.push(checkHead(A.monkScene(), 'hòa thượng'));
  rows.push(checkHead(RIG.build(RIG.defaults('chibi25'), 'tripo', true), 'chibi25')); }
```

Kỳ vọng sau khi nối: hòa thượng `tâm lệch 0,0 mm · R 484 mm = 1,20×` PASS; chibi25 `tâm lệch 0,0 mm · R 226 mm = 1,20×` PASS. (Tripo/Mixamo qua file GLB không nằm trong `runCtrl` hiện tại — nếu probe có loader GLB thì thêm `checkHead(GLTF.parse(...walk_tripo.glb...), 'Tripo')`, kỳ vọng `R 132 mm = 1,20×`.)

## 7. File đã sửa / không sửa

- **Sửa:** `src/14_ctrl.js` duy nhất (thêm `headMeshShape`, 1 dòng nhánh `head` trong `autoShapes`). `node --check` OK.
- **Không sửa:** `src/12_ui.js`, `src/11_tests.js`, `src/08_render.js`, mọi file khác; `bvh.html`/`index.html` chung không build lại; không sửa cây v6/v7, không sửa repo.
- **Không đẩy GitHub.**

## 8. Còn lại

- (a) Mũi điểm mocap còn lệch chóp mũi thật 258 mm (INTEGRATION-M §6, §10b) — ngoài phạm vi vòng này.
- (b) Công thức 1,2× lấy theo **bán kính ngang lớn nhất** — với nhân vật có tóc dài/mũ rộng vành bất thường, vòng sẽ ôm cả tóc/mũ (đúng theo mesh thật, nhưng có thể trông rộng so với sọ). Nếu user muốn vòng chỉ ôm sọ, cần tách vùng `head_face` của PARTS — vòng riêng, chưa làm.
- (c) Bộ test 802 hàng chưa chạy lại sau sửa — chờ điều phối viên build lại + chạy đủ bộ (§5).
- (d) VM quá tải lúc kiểm (nhiều đội chạy trình duyệt song song): 1 lần screenshot timeout ở probe đo trước (chạy lại được), các số đo chính đã lấy đủ, không ảnh hưởng kết luận.
