#!/usr/bin/env python3
"""Sinh CaRong.html tu bvh.html (ban v9, commit fd2fdaaa) — Doi 5 tich hop.

CaRong.html = vo mong, KHONG viet lai logic: dung lai toan bo src/01..93
theo dung thu tu bvh.html + loader dong nap them 127 module moi (61 goc 94..160 + 20 videomocap 161..182 + 2 testlab 201/202 + 14 aigen 241..254 + 30 master 281..308, 311..312, Doi loader 2026-12-06)
(chua co file nao luc viet — loader ghi ro "cho module").
Layout theo SPEC §17: top bar / trai (Hierarchy, Skeleton Tree, Animation
Library) / giua (viewport) / phai (aside + tab moi) / duoi (Timeline,
Dope Sheet, Graph Editor) / floating (Trajectory, Pose Library, Mocap).
Tab QA Studio (Phase 10–17, Doi 16): workspace ANIMATION QA & REVIEW STUDIO
theo SPEC-QA-REPAIR.md muc 10 — Video Recorder 131/132 + Dashboard 133/134
da co; QA Engine 123 + Frame Capture 123/124 + Debugger 125/126 + Python
Tests 127 + Repair 129/130 cua Doi 12/13/14/15 da ve (128_ui_qatest.js
da sua xong loi cu phap — node --check OK, kiem lai 2026-12-05 ~23:40 +07).
Tab Mocap Studio (Part 22–23, Doi 19): Video Mocap 135/136 + Mocap Edit
137/138 + Mocap IO 139/140 — loader nap sau 131–134; 139/140 tu mount tab
"🎬 Mocap Studio" (nhu 108_ui_mocap.js tu mount tab cua no).
CHONG NAP 2 LAN (Doi 19, 2026-12-05): bvh.html co the static cho ca
src/94..140 (build.py glob) — build-carong.py GO cac the static do khi
sinh CaRong.html (chi giu 99_monk_glb.js = du lieu GLB), moi module chi
nap 1 lan qua loader dong. The static cua 123_video_mocap.js +
124_ui_video_mocap.js (ban DU PHONG cua Video Mocap Studio) cung bi go —
khong ai nap 2 file do (ban CHINH la 135/136).
Layout theo SPEC §17: top bar / trai (Hierarchy, Skeleton Tree, Animation
Library) / giua (viewport) / phai (aside + tab moi) / duoi (Timeline,
Dope Sheet, Graph Editor) / floating (Trajectory, Pose Library, Mocap).
Timeline RIENG, nam NGOAI <section class="stage"> (khac bvh.html).
Chay: python3 build-carong.py  (chi doc bvh.html, chi ghi CaRong.html)
FIX-LAYOUT v2 2026-12-06 (AUDIT-LAYOUT.md §6) DA DUA VAO SCRIPT nay (Doi loader
2026-12-06): toan bo CSS layout trong CARONG_CSS + buoc 9b dat #constraints2Mount
TRONG #p-pose — tai sinh CaRong.html lan nao cung giu layout, khong can va tay.
"""
import re

CARONG_CSS = '''
/* ===== CaRong — CASCADEUR AI PRO STUDIO (SPEC §17) =====
   Chi ghi de bo cuc; mau sac/nut co ban giu nguyen 00_shell.css.
   Tuong thich Chrome cu: khong dung :has, subgrid, nesting. */
html,body{height:100%}
body{display:flex;flex-direction:column}
header.cr-top{position:static;flex:none;flex-wrap:wrap;row-gap:6px}
.cr-top h1{white-space:nowrap}
.cr-top .modesw{display:flex;gap:6px}
.cr-top .modesw button{background:var(--panel2);border:1px solid var(--line);color:var(--txt);border-radius:8px;padding:6px 12px;font-weight:650;cursor:pointer}
.cr-top .modesw button.on{background:var(--acc);color:#071425;border-color:var(--acc)}
.cr-top .topbtns{display:flex;gap:6px;flex-wrap:wrap}
.cr-top .topbtns .tbtn{white-space:nowrap}
.cr-layout{flex:1;min-height:0;display:grid;grid-template-columns:250px minmax(0,1fr) 400px;grid-template-rows:minmax(0,1fr)}
/* FIX-LAYOUT v2 2026-12-06: grid 1 hàng phải có minmax(0,1fr) — không thì hàng cao theo
   nội dung, .stage phình 694px đè lên .cr-bottom (canvas che tab Graph Editor). */
.cr-layout>.stage{min-height:0}
.cr-left{display:flex;flex-direction:column;min-height:0;background:var(--panel);border-right:1px solid var(--line);overflow-y:auto;padding:10px 12px 30px}
.cr-left h3{font-size:12px;margin:14px 0 6px}
.cr-left h3:first-child{margin-top:2px}
.cr-tree{font:12px var(--mono);color:#c7cedb}
.cr-tree div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:1px 4px;cursor:default;border-radius:4px}
.cr-tree div:hover{background:#1b2130}
.cr-clip{display:flex;gap:6px;align-items:center;padding:4px 0}
.cr-clip .btn{padding:4px 8px;font-size:12.5px;max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* ===== FIX LAYOUT 2026-12-06 (AUDIT-LAYOUT.md §6) — chỉ CSS, không đổi JS/logic =====
   L1 (gốc): .cr-bottom từng không giới hạn cao → phình 1735–2837px, bóp .cr-layout về 0px.
   Nay: .cr-bottom là flex-cột có max-height (38dvh desktop / 40dvh mobile); .btabs giữ nguyên
   trên cùng (flex:none), .bpanes co lại (flex:1;min-height:0) và cuộn trong (overflow-y:auto)
   nên Timeline/#tlPro/#tjPro/#ae2Pro vẫn dùng được hết mà không đè layout. Thanh transport
   .timeline dính trên (sticky) khi cuộn trong .bpanes. */
.cr-bottom{flex:none;border-top:1px solid var(--line);background:var(--panel);max-height:38vh;max-height:38dvh;display:flex;flex-direction:column;min-height:0}
.cr-bottom .btabs{display:flex;gap:2px;padding:6px 10px 0;flex:none}
.cr-bottom .btabs button{background:none;border:0;border-bottom:2px solid transparent;padding:8px 12px;color:var(--mut);cursor:pointer;font-weight:600}
.cr-bottom .btabs button.on{color:var(--txt);border-bottom-color:var(--acc)}
.cr-bottom .bpanes{padding:4px 10px 10px;flex:1;min-height:0;overflow-y:auto}
.cr-bottom .bpane{display:none}
.cr-bottom .bpane.on{display:block}
#crBp-timeline .timeline{position:sticky;top:0;z-index:2}
/* L4/L5: thanh tab không được co về 1px (flex:none + sàn 40px); tab 1 hàng cuộn ngang
   (nowrap — bỏ wrap 12 hàng cũ chiếm hết aside) + mask mờ báo còn tab; pane có sàn cao. */
.tabs{flex:none;min-height:40px;flex-wrap:nowrap;-webkit-mask-image:linear-gradient(90deg,#000 88%,transparent);mask-image:linear-gradient(90deg,#000 88%,transparent)}
.pane{flex:1;min-height:120px}
.pane.on{min-height:200px}
#carongTimeline{border-top:0}
.cr-dope{font:12px var(--mono);max-height:150px;overflow-y:auto}
.cr-dope-row{display:grid;grid-template-columns:170px 1fr;gap:8px;align-items:center;padding:1px 0}
.cr-dope-row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#c7cedb}
.cr-dope-row i{display:block;height:10px;background:var(--acc);opacity:.55;border-radius:3px}
.cr-float{position:fixed;right:420px;top:64px;width:330px;max-height:62vh;overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:10px;z-index:20;display:none;box-shadow:0 8px 30px rgba(0,0,0,.5);padding:10px 12px 16px}
.cr-float.open{display:block}
.cr-float h3{margin:2px 0 8px}
.cr-float .x{float:right}
.cr-badge{display:inline-block;font-size:11px;font-weight:700;padding:1px 7px;border-radius:5px;background:var(--warn);color:#3a2a00}
.cr-badge.ok{background:var(--pass);color:#062}
.cr-badge.info{background:var(--info);color:#0b1440}
body[data-cr-mode="accurig"] #crModeAccu{box-shadow:0 0 0 2px var(--acc2)}
body[data-cr-mode="cascadeur"] #crModeCasc{box-shadow:0 0 0 2px var(--acc2)}
@media (max-width:900px){
  .cr-layout{display:flex;flex-direction:column;overflow-y:auto}
  .cr-layout .stage{height:42vh;height:42dvh;flex:none;border-right:0;border-bottom:1px solid var(--line)}
  /* L4/L5 mobile: aside lên ngay sau canvas (order:2, trước .cr-left) để tab tới được
     sau 1 lần cuộn nhẹ; aside không co về 0 (flex:none + sàn 360px → pane ≈ 210px). */
  .cr-left{order:3;border-right:0;border-top:1px solid var(--line);overflow:visible;padding-bottom:20px}
  .cr-layout aside{order:2;flex:none;min-height:360px}
  /* L1 mobile: panel dưới tối đa 40dvh, cuộn trong (kế thừa flex-cột + .bpanes ở trên).
     Stage 42dvh + bottom 40dvh để tab strip ló ra ngay trên nếp gấp 844px. */
  .cr-bottom{order:4;max-height:40vh;max-height:40dvh}
  .cr-float{right:8px;left:8px;width:auto;top:60px}
  header.cr-top h1 small{display:none}
  .cr-top .pill{max-width:34vw}
  /* L6: header mobile 2 hàng (~77px thay vì 250px) — hàng 1: tiêu đề + pill;
     hàng 2: mode + nút top cuộn ngang trong 1 hàng (không wrap thành ~6 hàng nữa). */
  header.cr-top{padding:8px 10px;row-gap:4px}
  .cr-top h1{order:1}
  .cr-top .pill{order:2}
  .cr-top .modesw{order:3;flex:none}
  .cr-top .topbtns{order:4;flex:1 1 0;min-width:0;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none}
  .cr-top .topbtns .tbtn{flex:none}
}
'''

CR_HEADER = '''<header class="cr-top"><h1>CASCADEUR AI PRO STUDIO <small>CaRông · AccuRIG + Cascadeur</small></h1>
<div class="modesw" id="crModeSw"><button type="button" id="crModeAccu" title="AccuRIG — auto-rig 1 click">AccuRIG</button><button type="button" id="crModeCasc" class="on" title="Cascadeur — AI-assisted animation (procedural/local, chưa có AI API key)">Cascadeur</button></div>
<div class="topbtns">
<button type="button" class="tbtn" id="crTopImport" title="Nhập GLB/FBX (rigged + unrigged) — mở tab Nhập / Xuất">⬆ Nhập</button>
<button type="button" class="tbtn" id="crTopExpGlb" title="Xuất .glb (dùng đúng nút Xuất ở tab 4)">GLB</button>
<button type="button" class="tbtn" id="crTopExpFbx" title="Xuất .fbx (dùng đúng nút Xuất ở tab 4)">FBX</button>
<button type="button" class="tbtn" id="crTopExpBvh" title="Xuất .bvh (dùng đúng nút Xuất ở tab 4)">BVH</button>
<button type="button" class="tbtn" id="crTopAI" title="Mở panel AI Assistant (lệnh local thật)">🤖 AI</button>
<button type="button" class="tbtn" id="crTopTraj" title="Mở Trajectory Editor">Trajectory</button>
<button type="button" class="tbtn" id="crTopPose" title="Mở Pose Library">Pose</button>
<button type="button" class="tbtn" id="crTopMocap" title="Mở Motion Capture">Mocap</button>
<button type="button" class="tbtn" id="crTopQA" title="Mở QA Studio — ANIMATION QA & REVIEW STUDIO (Phase 10–17)">QA Studio</button>
<button type="button" class="tbtn" id="crTopSave" title="Lưu mô tả project (.json) — chưa lưu mesh/rig">Lưu project</button>
<button type="button" class="tbtn" id="crTopOpen" title="Mở file project (.json) đã lưu">Mở project</button>
<input type="file" id="crProjFile" accept=".json" hidden>
</div>
<div class="pill" id="status">Sẵn sàng</div></header>'''

CR_LEFT = '''<div class="cr-left" id="crLeft">
  <h3>Character Hierarchy</h3><div class="note" id="crHierarchy">Chưa có nhân vật. Nhập GLB/FBX ở tab ★ Nhập / Xuất, hoặc chờ demo tự nạp.</div>
  <h3>Skeleton Tree</h3><div class="cr-tree" id="crSkelTree">—</div>
  <h3>Animation Library</h3><div id="crAnimLib"><div class="note">Chưa có clip.</div></div>
  <div class="note">Idle = đứng thở. Mọi clip procedural đều ghi rõ procedural — không ghi là AI.</div>
</div>'''

CR_TABS = '''<button data-t="carongio">★ Nhập / Xuất</button><button data-t="accurig">AccuRIG</button><button data-t="cascadeur">Cascadeur</button><button data-t="physics">Vật lý</button><button data-t="ai">AI Assistant</button><button data-t="qastudio">QA Studio</button>'''

CR_PANES = '''    <div class="pane" id="p-carongio">
      <h3>Nhập / Xuất chung — GLB / FBX / BVH</h3>
      <div class="note">Panel chung cho cả 2 chế độ. Import dùng <b>đúng đường parse của bvh.html</b> (#fModel / #fAnim → GLTF.parse / FBX.parse → setTarget): nút dưới chỉ chuyển file sang đó, không viết lại parser. Rigged + unrigged đều nhận; unrigged (không xương) thì qua AccuRIG để auto-rig.</div>
      <h3>Nhập model (rigged + unrigged)</h3>
      <label class="file">🧍 Model GLB / FBX (Mixamo, Tripo, Blender…)<input type="file" id="crImpModel" accept=".glb,.fbx" hidden></label>
      <div class="note" id="crImpModelInfo">Chưa chọn file.</div>
      <h3>Nhập animation có sẵn (retarget / mocap)</h3>
      <label class="file">📂 BVH / FBX / GLB có animation (CMU, Mixamo FBX…)<input type="file" id="crImpAnim" accept=".bvh,.fbx,.glb" hidden></label>
      <div class="note" id="crImpAnimInfo">Chưa chọn file.</div>
      <h3>Xuất</h3>
      <div class="row"><button class="btn" id="crExpGlb">Tải .glb</button><button class="btn" id="crExpFbx">Tải .fbx</button><button class="btn" id="crExpBvh">Tải .bvh</button></div>
      <div class="row"><button class="btn ok" id="crExpAll">Xuất BVH + GLB + FBX, đọc lại &amp; kiểm thử</button></div>
      <div class="note">Các nút xuất bấm lại đúng nút ở tab 4 · Xuất (cùng handler, cùng file) — theo mẫu nút 📷 Chụp frame ở bvh.html. <b>USD: chưa làm được (stretch §15)</b> — không có nút xuất USD.</div>
      <h3>Trạng thái module mới</h3>
      <div class="note" id="crModStatus">Đang nạp module mới 94–160 + 161–182, 201–202, 241–254, 281–308, 311–312…</div>
    </div>
    <div class="pane" id="p-accurig">
      <h3>AccuRIG — Auto-Rig 1 click</h3>
      <div class="note">Chế độ AccuRIG: import GLB/FBX → auto-rig 1 click (Mixamo 41/64 xương, đo tỉ lệ theo mesh, tinh chỉnh khớp nhanh, xuất GLB/FBX). <span class="cr-badge" id="accurigBadge">chờ module 96_accurig.js / 97_ui_accurig.js</span></div>
      <div id="accurigMount"></div>
      <h3>Có sẵn ngay (dùng module cũ thật)</h3>
      <div class="row"><button class="btn sec" id="crAccuBuiltin">Dùng khung dựng sẵn + ma-nơ-canh</button></div>
      <div class="row"><button class="btn sec" id="crAccuBone">Tinh chỉnh khớp nhanh → tab 6 · Xương</button></div>
      <div class="note">Nút trên bấm lại đúng #bBuiltin (tab 2 · Rig đích) và chuyển tab — không phải nút giả.</div>
    </div>
    <div class="pane" id="p-cascadeur">
      <h3>Cascadeur — AI-Assisted Animation</h3>
      <div class="note">Chế độ Cascadeur: retarget (Mixamo/Tripo/CMU, v2 delta-from-rest), physics-based posing (trọng lực, thăng bằng, chân chạm sàn, secondary motion), tạo dáng không cần chỉnh từng khớp, pose presets + animate nhanh. <b>Chưa có AI API key</b> — mọi thứ chạy local/procedural và ghi rõ. <span class="cr-badge" id="cascadeurBadge">chờ module 98_cascadeur.js / 100_ui_cascadeur.js</span></div>
      <div id="cascadeurMount"></div>
      <h3>Có sẵn ngay (procedural thật — ghi rõ)</h3>
      <div class="row"><button class="btn sec" id="crCascIdle">Đứng nghỉ / Idle tĩnh (procedural)</button></div>
      <div class="row"><label>Mẫu procedural</label><select id="crCascDemo"><option value="walk">Đi bộ</option><option value="squat">Ngồi xổm</option><option value="jump">Nhảy</option><option value="wave">Vẫy tay</option><option value="kick">Đá</option><option value="turn">Xoay người</option></select><button class="btn sec" id="crCascDemoBtn">Tạo mẫu</button></div>
      <div class="note">“Idle tĩnh” là tư thế đứng nghỉ giữ nguyên (POSE.restAnim) — <b>chưa có bob thở</b>, chưa phải AI. Mẫu đi/nhảy là MOCAP.synth procedural (tab 1 · Nguồn).</div>
    </div>
    <div class="pane" id="p-physics">
      <h3>Vật lý — COM / thăng bằng / chân chạm sàn</h3>
      <div class="note">Số đo thật từ rig hiện tại (SK.height). COM, phân tích thăng bằng, secondary motion đầy đủ <span class="cr-badge" id="physicsBadge">chờ module 94–100 / 111_secondary.js</span></div>
      <div id="physicsMount"></div>
      <div class="note" id="crPhysStats">Chưa có rig.</div>
    </div>
    <div class="pane" id="p-ai">
      <h3>AI Assistant — lệnh local thật</h3>
      <div class="note"><b>Chưa có AI API key</b> (user đã quyết không tạo Meta Model API key; Claude API key vẫn đang chờ) — assistant chỉ chạy <b>lệnh local thật</b> trong danh sách dưới. Lệnh ngoài danh sách sẽ báo “chưa hỗ trợ”, không giả vờ trả lời như AI.</div>
      <div class="row"><input type="text" id="crAiCmd" placeholder="vd. idle / kiểm tra rig / xuất glb / accurig" style="flex:1"><button class="btn" id="crAiRun">Chạy</button></div>
      <div class="note" id="crAiOut">Lệnh local hiện có: <b>idle</b> (tạo tư thế đứng nghỉ procedural) · <b>kiểm tra rig</b> (mở tab Kiểm thử) · <b>xuất glb / fbx / bvh</b> · <b>accurig / cascadeur</b> (đổi chế độ).</div>
      <div id="aiMount"></div>
    </div>
    <div class="pane" id="p-qastudio">
      <h3>ANIMATION QA &amp; REVIEW STUDIO — Phase 10–17 (SPEC-QA-REPAIR.md §10)</h3>
      <div class="note">Một màn hình cho toàn bộ QA: Animation Studio · Frame Capture · Python QA · Video Recorder. <span class="cr-badge" id="qaBadge">chờ module 131_qavideo.js / 132 / 133 / 134</span></div>
      <h3>1 · Animation Studio</h3>
      <div class="note">Chỉnh sửa + phát animation ở Timeline / Dope Sheet / Graph Editor (strip dưới cùng) và tab 3 · Animation Editor (103/104). QA Studio không nhân đôi timeline — dùng chung nút Play/scrub của trang.</div>
      <h3>2 · Frame Capture — Phase 10 (123_qacapture.js / 124, tab QA Capture)</h3>
      <div class="note">Chụp từng frame + so sánh frame + contact sheet (QACAP: 20 tính năng mục 1 spec QA). Mở tab <b>QA Capture</b> để chụp PNG thật (VIEW.snapshot) — silhouette thật chưa có (chỉ xấp xỉ flat, xem ghi chú của 123). Ảnh chụp xem lại ở tab Frame Capture của Dashboard bên dưới.</div>
      <h3>3 · Python QA — Phase 11–15 (123_qa.js · 125_qadebug.js · 127_qatest.js · 129_qarepair.js)</h3>
      <div class="note">Test Python: engine chấm điểm là RigClaude 730 luật (Pyodide/CPython) — JS chỉ là runner/discovery phía trình duyệt (QATEST.runJsTests đo thật trên sc.anims). Phát hiện lỗi + sửa tự động ở tab <b>QA Repair</b> (129/130: sửa trên bản sao, duyệt mới áp, undo về đúng gốc). <b>Tab Python QA (128) đã sửa xong lỗi cú pháp — kiểm lại 2026-12-05 ~23:40 +07: <code>node --check src/128_ui_qatest.js</code> OK (Đội 18, xem MOCAP-INTEGRATION-REPORT.md §5)</b>; dùng tab <b>Python QA</b> bình thường, hoặc nút "Chạy QA Engine (123)" ở Dashboard bên dưới hoặc tab 5 · Kiểm thử (TESTS.runAll → S.testRows) + nhập báo cáo JSON RigClaude. Số liệu chỉ là kết quả chạy thật, không dùng số minh họa trong link spec.</div>
      <h3>4 · Video Recorder — Phase 16 (131/132)</h3>
      <div id="qaVideoMount"></div>
      <h3>5 · QA Dashboard — Phase 17 (133/134)</h3>
      <div id="qaDashMount"></div>
    </div>
'''

CR_BOTTOM = '''<div class="cr-bottom" id="crBottom">
  <div class="btabs" id="crBTabs"><button data-b="timeline" class="on">Timeline</button><button data-b="dope">Dope Sheet</button><button data-b="graph">Graph Editor</button></div>
  <div class="bpanes">
    <div class="bpane on" id="crBp-timeline"><!--__TIMELINE__--></div>
    <div class="bpane" id="crBp-dope"><div class="note">Dope Sheet thật: mỗi hàng là 1 track xương của clip hiện tại (đọc từ S.anim.tracks — Map nodeIdx → {r, t}). Chưa có kéo/thêm keyframe — chờ module 103/104.</div><div class="cr-dope" id="crDope">Chưa có clip.</div></div>
    <div class="bpane" id="crBp-graph"><div class="note">Graph Editor — <span class="cr-badge">chờ module 103_timeline.js / 104_ui_timeline.js</span> (đội Timeline). Chưa có curve editor thật nên không vẽ đường cong giả.</div></div>
  </div>
</div>'''

CR_FLOATS = '''<div class="cr-float" id="crFloatTraj"><button type="button" class="btn sec x" data-close="crFloatTraj">✕</button><h3>Trajectory Editor</h3><div class="note">Đường đi root / tay / chân, làm mượt quỹ đạo, sửa cung chuyển động. Khi nạp xong, panel thật #tjPro nằm ngay sau Animation Editor ở cuối trang (106 tự mount). <span class="cr-badge" id="trajBadge">chờ module 105_traj.js / 106_ui_traj.js</span></div><div id="trajMount"></div></div>
<div class="cr-float" id="crFloatPose"><button type="button" class="btn sec x" data-close="crFloatPose">✕</button><h3>Pose Library</h3><div class="note">Preset tư thế. Nút dưới chạy thật (procedural, ghi rõ); preset đầy đủ chờ module Pose (đội Cascadeur).</div><div class="btns"><button type="button" class="btn sec" id="crPoseIdle">Đứng nghỉ / Idle tĩnh (procedural)</button><button type="button" class="btn sec" id="crPoseWalk">Mẫu Walk (procedural)</button></div><div id="poseMount"></div></div>
<div class="cr-float" id="crFloatMocap"><button type="button" class="btn sec x" data-close="crFloatMocap">✕</button><h3>Motion Capture</h3><div class="note">Video-to-motion (MediaPipe), webcam, BVH/FBX/GLB import, cleanup (khử trượt chân, khử rung). <span class="cr-badge" id="mocapBadge">chờ module 107_mocap.js / 108_ui_mocap.js</span></div><div class="btns"><button type="button" class="btn sec" id="crMocapSrc">Mở tab 1 · Nguồn (video / camera / mẫu)</button></div><div id="mocapMount"></div></div>'''

BOOTSTRAP = '''
<script>
/* =========================================================================
   CaRong bootstrap — Doi 5 tich hop (khong phai module cua doi khac).
   - Che do AccuRIG / Cascadeur (doi tab + body[data-cr-mode]).
   - Panel Nhap/Xuat chung: chuyen file sang #fModel/#fAnim (dung parser
     san co), nut xuat bam lai dung nut tab 4 (mau nut Chup frame bvh.html).
   - Cot trai that: Hierarchy / Skeleton Tree / Animation Library (doc tu
     BVHAPP.S.target + S.clips qua hook S.onTarget / S.onAnim).
   - Dope Sheet that: doc tu S.anim.tracks (Map nodeIdx -> {r, t}).
   - AI Assistant: CHI lenh local that (idle / kiem tra rig / xuat / doi
     che do). Chua co AI API key — lenh la tra "chua ho tro", khong gia AI.
   - Loader dong nap tuan tu 127 module moi (file nao chua co thi
     ghi "cho module", khong crash trang). Ten BVHAPP.<KEY> duoi day la
     DA XAC NHAN voi file da co (94 CONSTRAINTS2, 101 VIEWPORTPRO, 103
     TIMELINE, 105 TRAJ, 107 MOCAPX, 111 SECONDARY); voi file chua co,
     key=null — chi kiem tra file nap duoc, KHONG doan ten dang ky.
     CONSTRAINTS2UI (95) khi co se duoc mount vao #constraints2Mount
     theo HOOK_SPEC cua 94 (panel tu dung).
   LUU Y TICH HOP (Doi 18, 2026-12-05, xem MOCAP-INTEGRATION-REPORT.md):
   - Video Mocap Studio: ban CHINH la 135/136 (Doi 17); 123_video_mocap.js +
     124_ui_video_mocap.js la ban DU PHONG, KHONG nap (the static da comment).
   - 49 file trong NEW_MODULES (94..140) TRUOC DAY cung nap qua the static tu
     bvh.html (build.py glob) — tuc la nap 2 LAN: lan 2 nem SyntaxError
     "Identifier '<CONST>' has already been declared" (da chung minh bang
     Node vm) doi voi module khai bao const top-level. DA SUA (Doi 19,
     2026-12-05): build-carong.py GO cac the static src/94..140 khi sinh
     CaRong.html (chi giu 99_monk_glb.js = du lieu GLB) — moi module chi
     nap 1 lan qua loader dong. The static cua 123_video_mocap.js +
     124_ui_video_mocap.js (ban DU PHONG cua Video Mocap Studio) cung bi
     go — khong ai nap 2 file do (ban CHINH la 135/136).
   - P0 Doi 16 bao (128 loi cu phap, 123_video_mocap cut) DA SUA XONG:
     ca 2 file node --check OK, kiem lai 2026-12-05 ~23:40 +07.
   Tuong thich Chrome cu: khong dung ?. / ?? / replaceAll / Array.at.
   ========================================================================= */
(function () {
"use strict";
var $ = function (id) { return document.getElementById(id); };
var A = window.BVHAPP;
window.CARONG = { version: "0.1-tich-hop", mode: "cascadeur",
  three: (typeof THREE !== "undefined"),
  threeFailed: !!window.__THREE_CDN_FAILED, modules: {}, missing: [] };
var CARONG = window.CARONG;
var esc = function (s) { return A && A.esc ? A.esc(s) : String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;"); };
var status = function (t) { if (A) A.status(t); else { var el = $("status"); if (el) el.textContent = t; } };
var log = function () { if (A) A.log.apply(A, arguments); };
if (!A) { var st = $("status"); if (st) st.textContent = "Loi: BVHAPP chua nap (module 12_ui.js loi?)"; return; }

/* ---------- che do AccuRIG / Cascadeur ---------- */
function switchTab(t) { var b = document.querySelector('#tabs button[data-t="' + t + '"]'); if (b) b.click(); }
function setMode(m) {
  CARONG.mode = m;
  document.body.setAttribute("data-cr-mode", m);
  $("crModeAccu").className = (m === "accurig") ? "on" : "";
  $("crModeCasc").className = (m === "cascadeur") ? "on" : "";
  switchTab(m === "accurig" ? "accurig" : "cascadeur");
  status(m === "accurig" ? "Che do AccuRIG — auto-rig 1 click" : "Che do Cascadeur — AI-assisted animation (procedural/local)");
}
$("crModeAccu").onclick = function () { setMode("accurig"); };
$("crModeCasc").onclick = function () { setMode("cascadeur"); };

/* ---------- nut xuat: bam lai dung nut tab 4 ---------- */
function clickExport(id) {
  var b = $(id);
  if (!b) return "Khong thay nut xuat " + id + ".";
  if (b.disabled) return "Chua co clip de xuat — giai xong o tab 3 roi bam 'Them vao danh sach clip', hoac xem tab 4 · Xuat.";
  b.click(); return "Da bam nut xuat (" + id + ") — file se tai nhu o tab 4.";
}
$("crTopExpGlb").onclick = function () { status(clickExport("bGlb")); };
$("crTopExpFbx").onclick = function () { status(clickExport("bFbx")); };
$("crTopExpBvh").onclick = function () { status(clickExport("bBvh")); };
$("crExpGlb").onclick = function () { status(clickExport("bGlb")); };
$("crExpFbx").onclick = function () { status(clickExport("bFbx")); };
$("crExpBvh").onclick = function () { status(clickExport("bBvh")); };
$("crExpAll").onclick = function () { status(clickExport("bAll")); };
$("crTopImport").onclick = function () { switchTab("carongio"); };
$("crTopAI").onclick = function () { switchTab("ai"); };
$("crTopQA").onclick = function () { switchTab("qastudio"); };
$("crAccuBuiltin").onclick = function () { var b = $("bBuiltin"); if (b) b.click(); };
$("crAccuBone").onclick = function () { switchTab("bone"); };

/* ---------- nhap file: chuyen sang #fModel / #fAnim ---------- */
function forwardFile(fromInput, toId, infoId) {
  var f = fromInput.files && fromInput.files[0]; if (!f) return;
  $(infoId).textContent = f.name + " (" + f.size + " B) — dang chuyen sang trinh nhap goc…";
  var t = $(toId); if (!t) { status("Khong thay o nhap goc " + toId); return; }
  try {
    if (window.DataTransfer) {
      var dt = new DataTransfer(); dt.items.add(f); t.files = dt.files;
      var ev = document.createEvent("HTMLEvents"); ev.initEvent("change", true, false); t.dispatchEvent(ev);
    } else {
      status("Trinh duyet cu: khong chuyen file tu dong duoc — dung tab 2 · Rig dich (nut #fModel) hoac tab 1 · Nguon de nhap file nay.");
    }
  } catch (e) { status("Khong chuyen file duoc: " + e.message + " — dung tab 2 · Rig dich."); }
}
$("crImpModel").onchange = function () { forwardFile(this, "fModel", "crImpModelInfo"); };
$("crImpAnim").onchange = function () { forwardFile(this, "fAnim", "crImpAnimInfo"); };

/* ---------- Project: luu / mo mo ta (.json) — chua luu mesh/rig ---------- */
$("crTopSave").onclick = function () {
  var S = A.S;
  var proj = { app: "CASCADEUR AI PRO STUDIO", version: 1, mode: CARONG.mode,
    rig: S.target ? { name: S.target.name, bones: S.target.joints.length } : null,
    clips: S.clips.map(function (c) { return { name: c.name, n: c.n, fps: c.fps }; }),
    savedAt: new Date().toISOString() };
  A.dl(JSON.stringify(proj, null, 2), "carong-project.json", "application/json");
  status("Da luu mo ta project (.json) — chua luu mesh/rig.");
};
$("crTopOpen").onclick = function () { $("crProjFile").click(); };
$("crProjFile").onchange = function () {
  var f = this.files && this.files[0]; if (!f) return;
  var r = new FileReader();
  r.onload = function () {
    try {
      var p = JSON.parse(r.result);
      if (p.mode === "accurig" || p.mode === "cascadeur") setMode(p.mode);
      status("Da mo mo ta project '" + (p.rig && p.rig.name ? p.rig.name : "?") + "' — chi khoi phuc che do; mesh/rig/clip phai nhap lai (file .json khong chua mesh).");
      log("Project mo: " + JSON.stringify(p));
    } catch (e) { status("File project khong doc duoc: " + e.message); }
  };
  r.readAsText(f);
};

/* ---------- cot trai that + Dope Sheet that ---------- */
function renderLeft() {
  var S = A.S, sc = S.target;
  if (!sc) { $("crHierarchy").textContent = "Chua co nhan vat. Nhap GLB/FBX o tab Nhap / Xuat, hoac cho demo tu nap."; $("crSkelTree").textContent = "—"; $("crPhysStats").textContent = "Chua co rig."; renderClips(); return; }
  $("crHierarchy").innerHTML = "<b>" + esc(sc.name) + "</b> · nguon " + esc(sc.source || "?") + " · " + sc.joints.length + " xuong · " + sc.meshes.length + " mesh";
  var html = "";
  var walk = function (j, dep) {
    var n = sc.nodes[j], pad = "", k;
    for (k = 0; k < dep; k++) pad += "— ";
    html += '<div data-j="' + j + '">' + pad + esc(n.name) + "</div>";
    (n.children || []).forEach(function (c) { walk(c, dep + 1); });
  };
  sc.nodes.forEach(function (n, i) { if (n.parent == null) walk(i, 0); });
  $("crSkelTree").innerHTML = html || "—";
  try {
    var h = SK.height(sc);
    $("crPhysStats").innerHTML = "<b>" + esc(sc.name) + "</b> · cao " + h.h.toFixed(2) + " m · day chan " + h.lo.toFixed(3) + " m (mat dat). COM / thang bang / secondary motion: cho module.";
  } catch (e) { $("crPhysStats").textContent = "Co rig (" + sc.joints.length + " xuong) — khong do duoc chieu cao: " + e.message; }
  renderClips();
}
function renderClips() {
  var S = A.S, box = $("crAnimLib");
  if (!S.clips.length) { box.innerHTML = '<div class="note">Chua co clip.</div>'; return; }
  box.innerHTML = S.clips.map(function (c, i) {
    return '<div class="cr-clip"><button type="button" class="btn sec" data-clip="' + i + '">' + esc(c.name) + '</button><span class="mono">' + c.n + "f · " + c.fps + "fps</span></div>";
  }).join("");
}
$("crAnimLib").onclick = function (e) {
  var b = e.target.closest ? e.target.closest("[data-clip]") : null; if (!b) return;
  var c = A.S.clips[+b.getAttribute("data-clip")]; if (c && A.playClip) { A.playClip(c.name); status("Dang phat clip " + c.name); }
};
function renderDope() {
  var a = A.S.anim, box = $("crDope");
  if (!a || !a.tracks) { box.textContent = "Chua co clip."; return; }
  var rows = [];
  a.tracks.forEach(function (tr, j) {
    var n = A.S.target ? A.S.target.nodes[j] : null;
    rows.push('<div class="cr-dope-row"><span>' + esc(n ? n.name : "#" + j) + '</span><i style="width:100%"></i></div>');
  });
  box.innerHTML = '<div class="mono">' + esc(a.name) + " · " + a.n + "f @ " + a.fps + "fps · " + a.tracks.size + " track</div>" + rows.join("");
}
A.S.onTarget.push(renderLeft);
A.S.onAnim.push(function () { renderClips(); renderDope(); });
renderLeft(); renderDope();

/* ---------- Idle tinh / mau procedural that ---------- */
function doIdle() {
  if (!A.S.target) return "Chua co rig — nhap GLB/FBX truoc.";
  if (typeof POSE === "undefined" || !POSE.restAnim) return "POSE.restAnim chua co — khong tao duoc Idle.";
  try {
    var anim = POSE.restAnim(A.S.target, 60, 30, "Idle_dung_tho_procedural");
    A.setAnim(anim);
    return "Da tao tu the dung nghi (procedural, 60f @30fps, POSE.restAnim) — TINH, chua co bob tho, chua phai AI.";
  } catch (e) { return "Loi tao Idle: " + e.message; }
}
function doDemo(kind) {
  var s = $("sDemo"); if (s) s.value = kind;
  var b = $("bDemo"); if (!b) return "Khong thay nut tao mau #bDemo.";
  b.click(); return "Da tao mau procedural '" + kind + "' (MOCAP.synth — tab 1 · Nguon).";
}
$("crCascIdle").onclick = function () { status(doIdle()); };
$("crPoseIdle").onclick = function () { status(doIdle()); };
$("crCascDemoBtn").onclick = function () { status(doDemo($("crCascDemo").value)); };
$("crPoseWalk").onclick = function () { status(doDemo("walk")); };
$("crMocapSrc").onclick = function () { if (document.querySelector('#tabs button[data-t="mocapx"]')) switchTab("mocapx"); else switchTab("src"); };

/* ---------- tab duoi (Timeline / Dope / Graph) ---------- */
$("crBTabs").onclick = function (e) {
  var b = e.target.closest ? e.target.closest("button") : null; if (!b) return;
  var t = b.getAttribute("data-b");
  document.querySelectorAll("#crBTabs button").forEach(function (x) { x.classList.toggle("on", x === b); });
  document.querySelectorAll("#crBottom .bpane").forEach(function (p) { p.classList.toggle("on", p.id === "crBp-" + t); });
  if (t === "dope") renderDope();
};

/* ---------- floating panels ---------- */
function toggleFloat(id) { var el = $(id); if (el) el.classList.toggle("open"); }
$("crTopTraj").onclick = function () { toggleFloat("crFloatTraj"); };
$("crTopPose").onclick = function () { toggleFloat("crFloatPose"); };
$("crTopMocap").onclick = function () { toggleFloat("crFloatMocap"); };
document.querySelectorAll(".cr-float .x").forEach(function (b) {
  b.onclick = function () { var el = $(b.getAttribute("data-close")); if (el) el.classList.remove("open"); };
});

/* ---------- AI Assistant: CHI lenh local that ---------- */
function aiRun(cmd) {
  cmd = (cmd || "").toLowerCase();
  if (cmd.indexOf("idle") >= 0 || cmd.indexOf("dung tho") >= 0 || cmd.indexOf("đứng thở") >= 0) return doIdle();
  if (cmd.indexOf("kiem tra rig") >= 0 || cmd.indexOf("kiểm tra rig") >= 0) { switchTab("test"); if (A.renderTests) A.renderTests(); return "Da mo tab 5 · Kiem thu (renderTests that)."; }
  if (cmd.indexOf("xuat glb") >= 0 || cmd.indexOf("xuất glb") >= 0) return clickExport("bGlb");
  if (cmd.indexOf("xuat fbx") >= 0 || cmd.indexOf("xuất fbx") >= 0) return clickExport("bFbx");
  if (cmd.indexOf("xuat bvh") >= 0 || cmd.indexOf("xuất bvh") >= 0) return clickExport("bBvh");
  if (cmd.indexOf("accurig") >= 0) { setMode("accurig"); return "Da chuyen che do AccuRIG."; }
  if (cmd.indexOf("cascadeur") >= 0) { setMode("cascadeur"); return "Da chuyen che do Cascadeur."; }
  return "Chua ho tro lenh nay. Lenh local hien co: idle / kiem tra rig / xuat glb|fbx|bvh / accurig / cascadeur. (Chua co AI API key nen khong goi AI ngoai.)";
}
$("crAiRun").onclick = function () { var out = aiRun($("crAiCmd").value); $("crAiOut").textContent = out; status(out); };
$("crAiCmd").addEventListener("keydown", function (e) { if (e.key === "Enter") $("crAiRun").click(); });

/* ---------- LOADER module moi 94..160 (tuan tu, giu thu tu) ----------
   123–130: Doi 12/13/14/15 (QA Engine / Frame Capture / Debugger /
   Python Tests / Auto Repair) — DA CO file + key da xac nhan:
   QA (123_qa.js), QACAP (123_qacapture.js), QADEBUG (125_qadebug.js),
   QATEST (127_qatest.js), QAREPAIR (129_qarepair.js).
   115/116 AI Assistant: key AI_ASSISTANT da xac nhan (115_aiassistant.js)
   — truoc day loader quen khong nap, tab AI chi chay lenh local bootstrap.
   109 EXPORTX: key that la EXPORTX (loader cu ghi sai EXPORT2).
   117 CORE / 119 ANALYZER: key da xac nhan, loader cu de null.
   135–140: Doi 17/18/19 (Video Mocap Studio / Mocap Edit / Mocap IO).
   CAP NHAT TICH HOP (Doi 18, 2026-12-05 — xem MOCAP-INTEGRATION-REPORT.md):
   128_ui_qatest.js DA SUA XONG loi cu phap (comment long nhau dong 6 da
   duoc Doi 14 sua ~23:21 +07); kiem lai: node --check OK 2026-12-05 ~23:40.
   123_video_mocap.js (SPEC-VIDEO-MOCAP, khong phai QA 123–130) KHONG co
   trong loader nay (chi the static tu bvh.html) — va la ban DU PHONG cua
   Video Mocap Studio; ban CHINH la 135/136 (Doi 17). The static cua
   123_video_mocap.js + 124_ui_video_mocap.js trong CaRong.html da duoc
   go boi build-carong.py (buoc 11) — khong can comment tay.
   131–134: Doi 16 (QA Video + Dashboard) — key da xac nhan: QAVIDEO (131),
   QADASH (133).
   161–182 videomocap / 201–202 testlab / 241–254 aigen (Doi loader 2026-12-06):
   key core da xac nhan bang grep tren file that; file UI de null, TRU 166
   (POSE3DUI), 174 (FPSUI), 252 (UIAIGENPHYS) co dang ky BVHAPP that trong code
   (162/170/176/202 chi ghi trong comment, khong dang ky that -> null). 171
   (three_runtime) khong dang ky BVHAPP -> null. 249/250 tu mount UI trong
   file core (AIGENTRANSITIONUI / AIGENCOMBOUI), khong co file UI cap. */
var NEW_MODULES = [
  { file: "src/94_constraints2.js", key: "CONSTRAINTS2", label: "Constraints 2 (mo rong)" },
  { file: "src/95_ui_constraints2.js", key: null, label: "UI Constraints 2" },
  { file: "src/96_accurig.js", key: "ACCURIG", label: "AccuRIG" },
  { file: "src/97_ui_accurig.js", key: null, label: "UI AccuRIG" },
  { file: "src/98_cascadeur.js", key: "CASCADEUR", label: "Cascadeur" },
  { file: "src/100_ui_cascadeur.js", key: null, label: "UI Cascadeur" },
  { file: "src/101_viewport.js", key: "VIEWPORTPRO", label: "Viewport Pro" },
  { file: "src/102_ui_viewport.js", key: null, label: "UI Viewport Pro" },
  { file: "src/103_timeline.js", key: "TIMELINE", label: "Timeline" },
  { file: "src/104_ui_timeline.js", key: null, label: "UI Timeline" },
  { file: "src/105_traj.js", key: "TRAJ", label: "Trajectory" },
  { file: "src/106_ui_traj.js", key: null, label: "UI Trajectory" },
  { file: "src/107_mocap.js", key: "MOCAPX", label: "Mocap & Retarget" },
  { file: "src/108_ui_mocap.js", key: null, label: "UI Mocap & Retarget" },
  { file: "src/109_export.js", key: "EXPORTX", label: "Export Pro" },
  { file: "src/110_ui_export.js", key: null, label: "UI Export Pro" },
  { file: "src/111_secondary.js", key: "SECONDARY", label: "Secondary motion" },
  { file: "src/112_ui_secondary.js", key: null, label: "UI Secondary" },
  { file: "src/113_aigen.js", key: "AIGEN", label: "AI generator (procedural)" },
  { file: "src/114_ui_aigen.js", key: null, label: "UI AI generator" },
  { file: "src/115_aiassistant.js", key: "AI_ASSISTANT", label: "AI Assistant (Doi 5 — key da xac nhan)" },
  { file: "src/116_ui_aiassistant.js", key: null, label: "UI AI Assistant" },
  { file: "src/117_core.js", key: "CORE", label: "Core Engine (Doi 10)" },
  { file: "src/118_ui_core.js", key: null, label: "UI Core Engine" },
  { file: "src/119_analyzer.js", key: "ANALYZER", label: "Analyzer" },
  { file: "src/120_ui_analyzer.js", key: null, label: "UI Analyzer" },
  { file: "src/121_perf.js", key: "PERF", label: "Performance (Doi 12)" },
  { file: "src/122_ui_perf.js", key: null, label: "UI Performance" },
  { file: "src/123_qa.js", key: "QA", label: "QA Engine (Phase 10–17)" },
  { file: "src/123_qacapture.js", key: "QACAP", label: "QA Frame Capture (Phase 10)" },
  { file: "src/124_ui_qacapture.js", key: null, label: "UI QA Frame Capture" },
  { file: "src/125_qa.js", key: "QAX", label: "QA & Repair mirror (Doi 8 — Phase 10–17)" },
  { file: "src/125_qadebug.js", key: "QADEBUG", label: "QA Frame Debugger (Phase 12)" },
  { file: "src/126_ui_qa.js", key: null, label: "UI QA & Repair mirror (tab QA & Repair)" },
  { file: "src/126_ui_qadebug.js", key: null, label: "UI QA Frame Debugger" },
  { file: "src/127_qatest.js", key: "QATEST", label: "QA Python Tests (Phase 11/13)" },
  { file: "src/128_ui_qatest.js", key: null, label: "UI QA Python Tests (Phase 11/13) — Doi 14, node --check OK" },
  { file: "src/129_qarepair.js", key: "QAREPAIR", label: "QA Auto Repair + Retest (Phase 14/15)" },
  { file: "src/130_ui_qarepair.js", key: null, label: "UI QA Auto Repair" },
  { file: "src/131_qavideo.js", key: "QAVIDEO", label: "QA Video Recorder (Phase 16)" },
  { file: "src/132_ui_qavideo.js", key: null, label: "UI QA Video Recorder" },
  { file: "src/133_qadash.js", key: "QADASH", label: "QA Dashboard (Phase 17)" },
  { file: "src/134_ui_qadash.js", key: null, label: "UI QA Dashboard" },
  { file: "src/135_videomocap.js", key: "VIDEOMOCAP", label: "Video Mocap Studio (Part 22 — Doi 17)" },
  { file: "src/136_ui_videomocap.js", key: null, label: "UI Video Mocap Studio" },
  { file: "src/137_mocapedit.js", key: "MOCAPEDIT", label: "Mocap Cleanup & Multi-Person (Part 22 — Doi 18)" },
  { file: "src/138_ui_mocapedit.js", key: null, label: "UI Mocap Cleanup" },
  { file: "src/139_mocapio.js", key: "MOCAPIO", label: "Mocap IO — Editor/Capture/Record/GLB-FBX (Part 22–23 — Doi 19)" },
  { file: "src/140_ui_mocapio.js", key: null, label: "UI Mocap Studio (tab 🎬 Mocap Studio — Doi 19)" },
  { file: "src/149_autopose.js", key: "AUTOPOSE", label: "AutoPosing (Doi 2 — vong AI AutoPosing)" },
  { file: "src/150_ui_autopose.js", key: null, label: "UI AutoPosing (tab Pose)" },
  { file: "src/151_autopose_fingers.js", key: "AUTOPOSEFINGERS", label: "AutoPosing Ngon tay (Doi 3)" },
  { file: "src/152_ui_autopose_fingers.js", key: null, label: "UI Ngon tay (tab ✋ Ngon tay)" },
  { file: "src/153_poselib.js", key: "POSELIB", label: "Pose Library (Doi 4)" },
  { file: "src/154_ui_poselib.js", key: null, label: "UI Pose Library (tab Pose)" },
  { file: "src/155_animedit2.js", key: "ANIMEDIT2", label: "AnimEdit 2 — loop/unbake/layers (Doi 5)" },
  { file: "src/156_ui_animedit2.js", key: null, label: "UI AnimEdit 2" },
  { file: "src/157_animedit_tools.js", key: "ANIMEDIT", label: "AnimEdit Tools — loc/retime/tween/undo (Doi 6)" },
  { file: "src/158_ui_animedit_tools.js", key: null, label: "UI AnimEdit Tools" },
  { file: "src/159_clipset12.js", key: "CLIPSET12", label: "12 Clip Vo Hiep — procedural (Doi 7)" },
  { file: "src/160_ui_clipset12.js", key: null, label: "UI 12 Clip Vo Hiep (tab Pose)" },
  /* --- 20 videomocap 161-182 (vong Video Mocap; 163/164 khong ton tai, giu so) --- */
  { file: "src/161_video_import.js", key: "VIDEOIMPORT", label: "Video Import — nhap video (videomocap)" },
  { file: "src/162_ui_video_import.js", key: null, label: "UI Video Import" },
  { file: "src/165_pose3d.js", key: "POSE3D", label: "Pose 3D — uoc luong pose tu video (videomocap)" },
  { file: "src/166_ui_pose3d.js", key: "POSE3DUI", label: "UI Pose 3D" },
  { file: "src/167_multicam.js", key: "MULTICAM", label: "Multi-Camera (videomocap)" },
  { file: "src/168_ui_multicam.js", key: null, label: "UI Multi-Camera" },
  { file: "src/169_model_registry.js", key: "MODELREGISTRY", label: "Model Registry (videomocap)" },
  { file: "src/170_ui_model_registry.js", key: null, label: "UI Model Registry" },
  { file: "src/171_three_runtime.js", key: null, label: "Three.js Runtime harness (videomocap)" },
  { file: "src/172_ui_three_runtime.js", key: null, label: "UI Three.js Runtime" },
  { file: "src/173_fps_export.js", key: "FPSX", label: "FPS Export (videomocap)" },
  { file: "src/174_ui_fps_export.js", key: "FPSUI", label: "UI FPS Export" },
  { file: "src/175_editor_video.js", key: "EDITORVIDEO", label: "Editor Video (videomocap)" },
  { file: "src/176_ui_editor_video.js", key: null, label: "UI Editor Video" },
  { file: "src/177_cleanup2.js", key: "CLEANUP2", label: "Cleanup 2 — khu truot/rung (videomocap)" },
  { file: "src/178_ui_cleanup2.js", key: null, label: "UI Cleanup 2" },
  { file: "src/179_project_save.js", key: "PROJECTSAVE", label: "Project Save (videomocap)" },
  { file: "src/180_ui_project_save.js", key: null, label: "UI Project Save" },
  { file: "src/181_library_profiles.js", key: "LIBRARY181", label: "Library Profiles (videomocap)" },
  { file: "src/182_ui_library_profiles.js", key: null, label: "UI Library Profiles" },
  /* --- 2 testlab 201/202 (vong Test Lab) --- */
  { file: "src/201_testlab.js", key: "TESTLAB", label: "Test Lab (testlab)" },
  { file: "src/202_ui_testlab.js", key: null, label: "UI Test Lab" },
  /* --- 14 aigen 241-254 (vong AI Generator; 249/250 tu mount UI, khong co file UI cap) --- */
  { file: "src/241_aigen_plan.js", key: "AIGENPLAN", label: "AI Gen — Plan (aigen)" },
  { file: "src/242_ui_aigen_plan.js", key: null, label: "UI AI Gen Plan" },
  { file: "src/243_aigen_image.js", key: "AIGENIMAGE", label: "AI Gen — Image (aigen)" },
  { file: "src/244_ui_aigen_image.js", key: null, label: "UI AI Gen Image" },
  { file: "src/245_aigen_poseplus.js", key: "POSEPLUS", label: "AI Gen — Pose+ (aigen)" },
  { file: "src/246_ui_aigen_poseplus.js", key: null, label: "UI AI Gen Pose+" },
  { file: "src/247_aigen_motion.js", key: "AIGENMOTION", label: "AI Gen — Motion (aigen)" },
  { file: "src/248_ui_aigen_motion.js", key: null, label: "UI AI Gen Motion" },
  { file: "src/249_aigen_transition.js", key: "AIGENTRANSITION", label: "AI Gen — Transition, tu mount UI (aigen)" },
  { file: "src/250_aigen_combo.js", key: "AIGENCOMBO", label: "AI Gen — Combo, tu mount UI (aigen)" },
  { file: "src/251_aigen_physics_batch.js", key: "AIGENPHYS", label: "AI Gen — Physics Batch (aigen)" },
  { file: "src/252_ui_aigen_physics_batch.js", key: "UIAIGENPHYS", label: "UI AI Gen Physics Batch" },
  { file: "src/253_aigen_match_qc.js", key: "AIGENMATCHQC", label: "AI Gen — Match QC (aigen)" },
  { file: "src/254_ui_aigen_match_qc.js", key: null, label: "UI AI Gen Match QC" },
  { file: "src/305_export_presets.js", key: "EXPORTPRESET", label: "Export Presets — Blender/Three.js/Unity/Unreal/Generic (§22, Doi 7 master)" },
  { file: "src/306_ui_export_presets.js", key: null, label: "UI Export Presets (tab Preset Xuat)" },
  { file: "src/307_aistudio_ui.js", key: "AISTUDIOUI", label: "AI Studio UI core — sub-window registry + workspace (§23, Doi 7 master)" },
  { file: "src/308_ui_aistudio_ui.js", key: null, label: "UI AI Studio (tab AI Studio — Right panel)" },
  { file: "src/281_ai_core.js", key: "AICORE", label: "AI Core / Copilot — doc context that (Doi 2 MASTER)" },
  { file: "src/282_ui_aicore.js", key: null, label: "UI AI Core / Copilot (tab AI)" },
  { file: "src/283_model_manager.js", key: "MODELMGR", label: "AI Model Manager — noi registry 169/170 hoac AIPROVIDER 113 (Doi 2 MASTER)" },
  { file: "src/284_ui_modelmanager.js", key: null, label: "UI AI Model Manager (tab AI)" },
  { file: "src/311_layer_contract.js", key: "ARCH5", label: "5-Layer Architecture Contract (Doi 2 MASTER)" },
  { file: "src/312_ui_layercontract.js", key: null, label: "UI 5-Layer Contract (tab Core/IO)" },
  { file: "src/291_combat_metadata.js", key: "COMBATMETA", label: "Combat Metadata (§12 — Doi 5 MASTER)" },
  { file: "src/292_ui_combat_metadata.js", key: null, label: "UI Combat Metadata (tab Pose)" },
  { file: "src/293_variation.js", key: "VARIATION", label: "Variation Generator (§14 — Doi 5 MASTER)" },
  { file: "src/294_ui_variation.js", key: null, label: "UI Variation Generator (tab Pose)" },
  { file: "src/295_matching.js", key: "MATCHING", label: "Motion Matching & Search (§13 — Doi 5 MASTER)" },
  { file: "src/296_ui_matching.js", key: null, label: "UI Motion Matching (tab Pose)" },
  { file: "src/297_style_transfer.js", key: "STYLETX", label: "Style Transfer (§15 — Doi 5 MASTER)" },
  { file: "src/298_ui_style_transfer.js", key: null, label: "UI Style Transfer (tab Pose)" },
  { file: "src/299_image_pose.js", key: "IMAGETOPOSE", label: "Image-to-Pose (§5 — Doi 6 MASTER)" },
  { file: "src/300_ui_image_pose.js", key: null, label: "UI Image-to-Pose (tab Pose)" },
  { file: "src/301_frame_analyzer.js", key: "FRAMEANALYZER", label: "Frame Analyzer (§18 + §9 — Doi 6 MASTER)" },
  { file: "src/302_ui_frame_analyzer.js", key: null, label: "UI Frame Analyzer (tab QA Studio)" },
  { file: "src/303_batch_factory.js", key: "BATCHFACTORY", label: "Batch Animation Factory (§20 — Doi 6 MASTER)" },
  { file: "src/304_ui_batch_factory.js", key: null, label: "UI Batch Factory (tab AI)" },
  { file: "src/285_rig_assistant.js", key: "RIGASSIST", label: "AI Auto Rigging Assistant — §6 master (Doi 3)" },
  { file: "src/286_ui_rig_assistant.js", key: null, label: "UI Rig Assistant (tab RigAssist)" },
  { file: "src/287_director.js", key: "DIRECTOR", label: "Animation Director — scene → sequence (§17, Doi 4 master)" },
  { file: "src/288_ui_director.js", key: null, label: "UI Animation Director (tab AI)" },
  { file: "src/289_motion_profile.js", key: "MOTIONPROFILE", label: "Character Motion Profile + Learning (§21, Doi 4 master)" },
  { file: "src/290_ui_motion_profile.js", key: null, label: "UI Motion Profile (tab AI)" }
];
function badge(id, ok, txt) { var el = $(id); if (el) { el.textContent = txt; el.className = "cr-badge" + (ok ? " ok" : ""); } }
function finishLoader() {
  var missing = CARONG.missing, loaded = 0;
  NEW_MODULES.forEach(function (m) { if (CARONG.modules[m.file] && CARONG.modules[m.file].indexOf("loaded") === 0) loaded++; });
  var threeTxt = CARONG.three ? ("three r128 OK (REVISION " + (THREE.REVISION || "?") + ")") : (CARONG.threeFailed ? "three r128 CDN TAI LOI — viewport dung renderer WebGL2 co san, module moi can THREE phai tu kiem tra" : "three r128 chua tai — viewport dung renderer WebGL2 co san");
  $("crModStatus").innerHTML = "<b>" + threeTxt + "</b><br>Module moi 94–160, 161–182, 201–202, 241–254, 281–308, 311–312: " + loaded + "/" + NEW_MODULES.length + " da nap; cho module: " + (missing.length ? missing.join(", ") : "khong co — du het") + ".";
  log("CARONG loader: " + loaded + "/" + NEW_MODULES.length + " module moi; missing: " + missing.join(", "));
  if (CARONG.modules["src/96_accurig.js"] && CARONG.modules["src/96_accurig.js"].indexOf("loaded") === 0) badge("accurigBadge", true, "96/97 da nap");
  if (CARONG.modules["src/98_cascadeur.js"] && CARONG.modules["src/98_cascadeur.js"].indexOf("loaded") === 0) badge("cascadeurBadge", true, "98/100 da nap");
  if (CARONG.modules["src/105_traj.js"] && CARONG.modules["src/105_traj.js"].indexOf("loaded") === 0) badge("trajBadge", true, "105/106 da nap — panel #tjPro nam sau Animation Editor");
  if (CARONG.modules["src/107_mocap.js"] && CARONG.modules["src/107_mocap.js"].indexOf("loaded") === 0) badge("mocapBadge", true, "107/108 da nap — tab Mocap & Retarget");
  if (CARONG.modules["src/111_secondary.js"] && CARONG.modules["src/111_secondary.js"].indexOf("loaded") === 0) badge("physicsBadge", true, "111/112 da nap (secondary — procedural, khong phai AI)");
  if (CARONG.modules["src/131_qavideo.js"] && CARONG.modules["src/131_qavideo.js"].indexOf("loaded") === 0) badge("qaBadge", true, "QA Phase 16–17 da nap (131–134)");
  /* HOOK_SPEC 94: CONSTRAINTS2UI (95) mount vao #constraints2Mount khi co */
  try {
    if (A.CONSTRAINTS2UI && A.CONSTRAINTS2UI.mount && $("constraints2Mount")) A.CONSTRAINTS2UI.mount($("constraints2Mount"));
  } catch (e) { log("CARONG: CONSTRAINTS2UI.mount loi: " + e.message); }
  status("CaRong san sang — che do Cascadeur. " + missing.length + " module moi dang cho doi khac.");
}
function loadNext(i) {
  if (i >= NEW_MODULES.length) { finishLoader(); return; }
  var m = NEW_MODULES[i], s = document.createElement("script"), done = false;
  /* De phong file loi cu phap (vd. 98 dang viet do, node --check FAIL):
     loi parse KHONG kich onerror nen them timeout 10 s de loader khong ket. */
  var timer = setTimeout(function () { if (!done) { done = true; CARONG.modules[m.file] = "timeout-or-error"; CARONG.missing.push(m.file + " (timeout/loi)"); loadNext(i + 1); } }, 10000);
  s.src = m.file;
  s.onload = function () {
    if (done) return; done = true; clearTimeout(timer);
    if (m.key) CARONG.modules[m.file] = (A[m.key] ? "loaded+registered:BVHAPP." + m.key : "loaded-chua-dang-ky-BVHAPP." + m.key + " (cho doi xac nhan API)");
    else CARONG.modules[m.file] = "loaded";
    loadNext(i + 1);
  };
  s.onerror = function () { if (done) return; done = true; clearTimeout(timer); CARONG.modules[m.file] = "missing"; CARONG.missing.push(m.file); loadNext(i + 1); };
  document.body.appendChild(s);
}
setMode("cascadeur");
loadNext(0);
})();
</script>
'''


def main():
    src = open('bvh.html', encoding='utf-8').read()

    # 1. Tieu de trang
    old_title = '<title>bvh.html — Video mocap → BVH · GLB · FBX cho Mixamo / Tripo</title>'
    assert old_title in src, 'khong thay title bvh.html'
    src = src.replace(old_title,
                      '<title>CASCADEUR AI PRO STUDIO — CaRong.html · AccuRIG + Cascadeur</title>', 1)

    # 2. CSS rieng cua CaRong (sau link 00_shell.css)
    anchor = '<link rel="stylesheet" href="src/00_shell.css">'
    assert anchor in src
    src = src.replace(anchor, anchor + '\n<style>' + CARONG_CSS + '</style>', 1)

    # 3. three r128 CDN truoc 99 (co onerror; viewport khong phu thuoc THREE)
    t99 = '<script src="src/99_monk_glb.js"></script>'
    assert t99 in src
    three = ('<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js" '
             'onerror="window.__THREE_CDN_FAILED=true"></script>')
    src = src.replace(t99, three + '\n' + t99, 1)

    # 4. Header moi (giu #status)
    m = re.search(r'<header>.*?</header>', src, re.S)
    assert m, 'khong thay header'
    src = src[:m.start()] + CR_HEADER + src[m.end():]

    # 5. Tach timeline ra khoi <section class="stage">
    m = re.search(r'    <div class="timeline">\n(.*?)\n    </div>\n', src, re.S)
    assert m, 'khong thay timeline trong stage'
    timeline_inner = m.group(1)
    src = src[:m.start()] + src[m.end():]
    timeline_block = ('<div class="timeline" id="carongTimeline">\n' + timeline_inner +
                      '\n    </div>')

    # 6. <main> -> layout 3 cot + cot trai
    assert '<main>\n  <section class="stage">' in src
    src = src.replace('<main>\n  <section class="stage">',
                      '<div class="cr-layout">\n' + CR_LEFT + '\n  <section class="stage">', 1)

    # 7. Dong layout + bottom strip (timeline) + floating panels
    assert '  </aside>\n</main>' in src
    bottom = CR_BOTTOM.replace('<!--__TIMELINE__-->', timeline_block)
    src = src.replace('  </aside>\n</main>',
                      '  </aside>\n</div><!-- /cr-layout -->\n' + bottom + '\n' + CR_FLOATS, 1)

    # 8. Tab moi ben phai (handler tab o 12_ui.js la generic theo data-t)
    assert '<button data-t="help">Hướng dẫn</button>' in src
    src = src.replace('<button data-t="help">Hướng dẫn</button>',
                      '<button data-t="help">Hướng dẫn</button>' + CR_TABS, 1)

    # 9. Pane moi truoc #log
    assert '    <div id="log"></div>' in src
    src = src.replace('    <div id="log"></div>', CR_PANES + '    <div id="log"></div>', 1)

    # 9b. Diem mount cho CONSTRAINTS2UI (95) cuoi pane p-pose (theo HOOK_SPEC 94)
    # FIX-LAYOUT v2 2026-12-06: mount phai nam TRONG #p-pose (con cuoi cua pane),
    # khong phai truoc #p-def (ngoai pane) — ban script goc dat sai vi tri.
    assert '    </div>\n    <div class="pane" id="p-def">' in src
    src = src.replace('    </div>\n    <div class="pane" id="p-def">',
                      '      <div id="constraints2Mount"></div>\n    </div>\n    <div class="pane" id="p-def">', 1)

    # 10. Bootstrap truoc </body>
    assert '</body>' in src
    src = src.replace('</body>', BOOTSTRAP + '\n</body>', 1)

    # 11. GO the static src/94..140 (tru 99_monk_glb.js = du lieu GLB) — Doi 19.
    # Ly do: bvh.html co the static cho ca 94..140 (build.py glob); loader
    # dong trong bootstrap CUNG nap chung -> nap 2 lan -> SyntaxError
    # "Identifier '<CONST>' has already been declared" o module khai const
    # top-level. Moi module chi nap 1 lan qua loader. The static cua
    # 123_video_mocap.js + 124_ui_video_mocap.js (ban DU PHONG, khong ai
    # nap) cung bi go theo luat nay. Khong dong vao the static 01..93
    # (core — loader khong nap) va 99_monk_glb.js (du lieu, nap truoc 01).
    def _strip_static(m):
        num = int(m.group(1))
        if 94 <= num <= 140 and num != 99:
            return '<!-- go the static ' + m.group(0)[len('<script src="'):][:-len('"></script>')] + ' (nap qua loader dong) -->'
        return m.group(0)
    src, n_sub = re.subn(r'<script src="src/(\d+)_[^"]*\.js"></script>', _strip_static, src)
    stripped = len(re.findall(r'<!-- go the static src/', src))
    assert stripped >= 40, 'go the static 94..140: chi go duoc %d the (can >= 40)' % stripped
    assert '<script src="src/99_monk_glb.js"></script>' in src, 'mat the static 99_monk_glb.js'
    for f in ('123_video_mocap.js', '124_ui_video_mocap.js'):
        assert '<script src="src/' + f + '"></script>' not in src, 'con the static ' + f

    # Kiem tra nhanh: khong trung id quan trong, timeline chi con 1 cai
    assert src.count('id="bPlay"') == 1, 'trung id bPlay'
    assert src.count('id="scrub"') == 1, 'trung id scrub'
    assert src.count('id="carongTimeline"') == 1
    assert 'class="timeline"' in src and src.count('class="timeline"') == 1
    assert '<section class="stage">' in src and 'carongTimeline' in src
    assert src.count('id="status"') == 1
    assert 'data-cr-mode' in src
    open('CaRong.html', 'w', encoding='utf-8').write(src)
    print('CaRong.html', len(src.encode()) // 1024, 'KB,', src.count(chr(10)), 'dong,',
          'loader', src.count('{ file: "src/'), 'module, go', stripped, 'the static 94..140')


if __name__ == '__main__':
    main()
