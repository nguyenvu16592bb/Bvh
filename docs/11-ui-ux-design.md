# 11 · UI/UX Design — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #11 (mới viết; UI lõi đã có ở 110/114–160 + 306/308).
- **Ranh giới:** vòng **layout owns CSS/viewport** (`00_shell.css`, `.cr-bottom`, `.cr-left`, aside). Tài liệu này + module 307/308 **chỉ thêm tab/pane mới qua JS, không sửa CSS layout, không phá tab hiện có**. Nếu layout đổi id/class tab thì 307/308 phải đổi theo (audit §8.8 — layout chưa giao danh sách đổi).

## 1. Layout 4 vùng (§23)

| Vùng | Mount point | Nội dung | Owner |
|---|---|---|---|
| **Left** — Project / Assets | `#crLeft` (`.cr-left`) | Project tree, skeleton tree, assets/samples | Shell (CaRong.html:82) |
| **Center** — Viewport 3D | `#viewport` | Renderer WebGL2 tự viết, skeleton overlay, trajectory, ghost/onion | VIEWPORTPRO (101/102) |
| **Right** — AI Studio | `#p-aistudio` (tab 🤖 AI Studio, 308) | 9 section AI Studio + 10 cửa sổ phụ + workspace + undo/redo + autosave | AISTUDIOUI (307/308) |
| **Bottom** — Timeline | `#crBottom` (`.cr-bottom`) | Timeline (103/104), dope sheet, graph editor | TIMELINE (103/104) |

- Tab switching: nút `button[data-t]` trong `#tabs` ↔ pane `#p-<t>` (12_ui.js:16). Module UI mới tạo tab + pane bằng JS rồi `tabs.parentNode.appendChild(pane)` (mẫu 110) — không sửa shell.
- Viewport mobile 390×844 + desktop overlap `.cr-bottom` 2213px đè aside: **thuộc vòng layout, đang sửa** — master không đụng.

## 2. Tab hiện có + tab mới (vòng master)

- **16 tab tĩnh + 3 tab động** (theo audit videomocap §20): Nguồn, Rig đích, Giải & lọc, Xuất, Kiểm thử, Xương, Da & weight, IK/FK, Định nghĩa, Nâng cao, Hướng dẫn, Nhập/Xuất, AccuRIG, Cascadeur, Vật lý, AI Assistant, QA Studio + tab động của các UI module (exportx, mocapx, videomocap, qatest, qarepair, analyzer…).
- **Mới vòng này:** `📦 Preset Xuất` (306, `data-t="exportpreset"`) và `🤖 AI Studio` (308, `data-t="aistudio"`). Chèn trước nút `help`, không đổi thứ tự tab cũ.

## 3. AI Studio panel phải (307/308) — 9 section

Assistant (115/116, live) · Text-to-Motion (113/114, live, procedural) · Video-to-Motion (135/136 + 161–182, **pending: videomocap-loader**) · Image-to-Pose (299/300, **pending**) · Auto Rig (96/97, live) · Motion Repair (129/130, live) · Retarget (98/107 + 181, live) · Model Manager (283/284 + AIPROVIDER, **pending: 283**) · Generation Settings (113, live).

## 4. Cửa sổ phụ — 10 cửa, registry thống nhất (307 SUBWINDOWS)

| Cửa sổ | Trạng thái | Mở bằng |
|---|---|---|
| Prompt Editor | LIVE (113/114) | Nhảy tab `pose` |
| Generation Queue | PENDING (master 303/304) | Hiện "đang phát triển ở vòng MASTER (303/304)" |
| Motion Comparison | PENDING (master 301/302) | Hiện trạng thái; tạm dùng QAREPAIR retest |
| Video Mocap Studio | PENDING (videomocap-loader) | Hiện trạng thái; code 161–182 đã build, chưa nối loader |
| Rig Analysis | LIVE (119/120 + 96/97) | Nhảy tab `analyzer` |
| Physics Analysis | LIVE (98 + 111) | Nhảy tab `physics` |
| Frame Test Lab | PENDING (master 301/302) | Hiện trạng thái; tạm dùng QACAP (123) + QATEST (127) |
| Python Test Report | LIVE (127/128 + 201/202) | Nhảy tab `qatest` |
| Export Manager | LIVE (305/306 + 109/110) | Nhảy tab `exportpreset` |
| Model Settings | PENDING (master 283/284) | Hiện trạng thái + bảng adapter AIPROVIDER (0 connected) |

**Quy tắc nút:** cửa pending = nút **tắt** kèm lý do + vòng phát triển; **không nút chết, không cửa rỗng**. Cửa live mở overlay dialog (inline style, kéo được bằng header, nút Dock/Đóng) với nút nhảy tới tab thật khi tab đã nạp; tab chưa nạp thì báo rõ "module chưa nạp (kiểm loader)".

## 5. Workspace presets (307/308)

Default / Animation / Mocap / QA / Export (tab mở + cửa mở + bottom pane). Áp workspace bỏ qua cửa pending kèm cảnh báo. Workspace tự lưu: tên `a-z 0-9 _ -` (≤32 ký tự), không ghi đè preset có sẵn; lưu `localStorage` key `carong.aistudio.workspace.v1` (fallback bộ nhớ khi không có localStorage).

## 6. Trạng thái, phản hồi, tiến trình

- **Dark professional:** chỉ dùng class/var CSS đã có (`.row/.btn/.note/.mono/.st/.pane`, `var(--panel)/--line/--txt/--acc)` — không hardcode màu nền/trắng.
- **Realtime preview:** toggle ở 308 §5 — đổi section/clip xem trước ngay trong viewport; tắt thì chỉ cập nhật khi bấm chạy. Không render giả.
- **Progress:** thanh tiến trình thật (`AISTUDIOUI.setProgress({label, done, total})`) cho tác vụ dài (tự kiểm, xuất, QA) + hủy khi có thể. Không giả lập tiến trình.
- **Error/warning states:** thanh trạng thái ở đầu pane AI Studio (`#asStatus`): LỖI (đỏ) / CẢNH BÁO (vàng) + ghi vào `state.lastError/lastWarning`. Validation FAIL chặn xuất (305/109) và báo rõ từng check.
- **Undo/Redo:** 2 tầng riêng — undo dữ liệu (rig/pose/keyframe) qua CORE command pattern (117) + QAREPAIR (129); undo thao tác UI (mở/đóng/dock cửa, đổi workspace/section) qua 307 (tối đa 50 bước, nút ↩/↪ ở 308 §5). Không lẫn 2 tầng.
- **Save/Autosave:** trạng thái UI lưu riêng (localStorage, không đụng file project); project save/autosave/version qua CORE ProjectManager (117) + project save 179/180 (videomocap). Khi chưa có project mở thì báo rõ, không giả vờ đã lưu.

## 7. Quy tắc nút/dữ liệu giả (bắt buộc, toàn studio)

- Không nút chết: nút nào chưa làm được thì tắt + ghi lý do + vòng phụ trách.
- Không dữ liệu giả: số liệu hiển thị phải đọc từ scene/clip/test thật (S.anim, S.target, kết quả chạy thật). Số minh họa phải ghi rõ là minh họa.
- Không PASS giả: chưa chạy = NOT TESTED (testlab 201); FAIL phải ghi nhận, không bỏ qua.
- Mọi "AI" ghi rõ procedural / NOT CONNECTED cho tới khi có model thật (doc 03).

## 8. Mobile (390×844) — chờ vòng layout

- Tab/pane mới dùng cùng class shell nên hưởng chung responsive của layout round. Không viết CSS riêng cho mobile ở vòng master.
- Sau khi layout giao: kiểm lại tab `exportpreset` + `aistudio` + dialog overlay trên 390×844 (dialog `max-width:92vw`, kéo được, không tràn màn hình).
