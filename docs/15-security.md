# 15 · Security — CASCADEUR AI STUDIO (CaRong.html)

- **Vòng:** MASTER 'CASCADEUR AI STUDIO' — Đội 7 (module 305–308).
- **Ngày:** 2026-12-06. **Trạng thái:** tài liệu master §27 #15 (mới viết).
- **Nguyên tắc cao nhất: KHÔNG BAO GIỜ ghi API key / secret / token / mật khẩu vào code, log, metadata, memory, repo, hay chat.** User đã quyết không tạo Meta Model API key (2026-11-23) — thread đóng.

## 1. API key — luồng an toàn duy nhất

| Việc | Cách làm đúng | Cấm |
|---|---|---|
| Tạo key mới | User tự tạo trên trang của provider (Claude / Meta / …) trên máy user | Không nhờ agent tạo key; không gõ key vào chat |
| Lưu key | **Secure Vault / connector flow của Muse** (kênh đã nối) — key lưu ở tầng connector, không vào repo | Không lưu vào `src/*.js`, `*.md`, `*.json` trong repo, localStorage, log, metadata xuất ra |
| Dùng key | Qua connector đã nối; module chỉ gọi `AIPROVIDER.request()` — adapter tự lấy key từ connector khi có | Không hardcode key; không truyền key qua tham số hàm/UI; không in key ra console |
| Hết hạn / lộ key | Thu hồi trên trang provider; đổi key qua connector flow | Không "vá" bằng cách ghi key mới vào code |

Bằng chứng code hiện tại: `113_aigen.js:536` — "AIPROVIDER không thu thập/không lưu API key. Khi nào có key thật, đội tích hợp nối key qua connector flow của Muse rồi mới đổi adapter status — KHÔNG sửa file này để bịa trạng thái 'đã kết nối'."; `NO_KEY` note ghi rõ user đã quyết không tạo Meta key.

**Tiền lệ đã xử lý đúng (MEMORY.md 2026-11-23):** user gửi GitHub OAuth Client ID + Secret và nhờ lưu lên GitHub — **đã từ chối** (repo public, secret sẽ bị đọc/thu hồi/mạo danh); giá trị không ghi ở đâu; bản local duy nhất ở `bridge/.github-oauth.json` (mode 0600, gitignored). Mọi secret sau này xử lý y hệt: local-only, gitignored, không nhắc lại giá trị.

## 2. Những gì KHÔNG bao giờ xuất hiện trong output

- API key, OAuth secret, GitHub PAT, bridge token, mật khẩu, session/cookie, private key.
- Kiểm: motion metadata JSON (305) ghi rõ "Không chứa key, không chứa dữ liệu nhạy cảm"; QA report / log chỉ ghi message + tên module.
- Nếu 1 hàm nào đó vô tình nhận secret làm tham số: không log, không lưu, không đưa vào file xuất; báo parent ngay.

## 3. Dữ liệu local-only (trang tĩnh, không server)

- Mọi xử lý chạy local trong trình duyệt (Vanilla JS, không framework, không server, không FastAPI). File user mở (GLB/FBX/BVH/video/ảnh) chỉ đọc trong trình duyệt; **không upload lên host thứ ba** trừ khi user chỉ định rõ dịch vụ + file (file-hosting skill).
- Tải xuống: qua blob `A.dl()` — file tạo local, không qua server trung gian.
- CDN duy nhất: three r128 (cdnjs) + MediaPipe tasks-vision 0.10.14 (jsDelivr) — chỉ tải code thư viện, không gửi dữ liệu user. CDN lỗi thì trang vẫn chạy bằng renderer local (xem doc 14 §3).
- localStorage chỉ lưu **trạng thái UI** (tab/cửa/workspace — 307); IndexedDB/File adapter của CORE chỉ lưu project khi user bấm lưu. Không lưu key (xem §1).

## 4. Quyền truy cập repo (GitHub)

- Push cần user duyệt rõ + kiểm remote head trước (không ghi đè việc mới hơn).
- Text-only push: **không đẩy file nhị phân (GLB/FBX)** lên GitHub; binary giao bằng link tải trực tiếp, có hạn.
- Không đẩy secret: kiểm `.gitignore` (bridge/.github-oauth.json mode 0600) trước mỗi push.
- Repo theo tài khoản: 3D-Model / Extention-github-desktop = nguyenvu133; threejs3D = nguyenvu16592bb — đẩy đúng tài khoản (GitHub App install theo tài khoản sở hữu repo).

## 5. Checklist bảo mật trước khi giao/đẩy

- [ ] `grep -ri "api[_-]\?key\|client_secret\|password\|token" src/305* src/306* src/307* src/308* docs/` = 0 giá trị thật (chỉ còn từ "key" trong câu "không lưu key").
- [ ] Không file mới nào chứa secret; `git status` không có file `.env`/`credentials*`/`*.pem`/`*.key`.
- [ ] Metadata / log / báo cáo không chứa key.
- [ ] Link tải file (nếu giao) có hạn + ghi rõ hạn.
