# Session Log — 20260916-2000-glassmorphism-audit

**Ngày:** 2026-09-16
**Loại:** Docs (Plan)
**Module:** `public/` (cross-module UI layer)
**Mode:** Plan — KHÔNG viết code
**Deliverable:** `docs/plans/glassmorphism-ops-plan.md`
**Test report:** `tests/20260916-2000-glassmorphism-audit/report.json`

---

## 1. Vấn đề phát hiện ngay từ đầu (blocking)

Prompt yêu cầu đọc `docs/00-RULES.md`, `docs/01-summary.md` và ghi vào
`docs/99-CHANGELOG.md` — **cả ba file này không tồn tại**.

Đây chính là TASK 3 (numeric-prefix rename) từ session trước: đã **đề xuất nhưng CHƯA
áp dụng** vì user chưa xác nhận. Đã báo cáo và hỏi user; user chọn **"Proceed using the
ACTUAL filenames, skip the rename"**.

→ Session này dùng tên thật: `docs/RULES.md`, `docs/summary.md`, `docs/CHANGELOG.md`.

## 2. Phát hiện thêm: `docs/BOOTSTRAP.md` bị hỏng 2 chỗ

Đọc theo yêu cầu, phát hiện file **immutable anchor** này có 2 defect:

| Dòng | Vấn đề |
|---|---|
| **55** | Rule §3.3 bị cắt giữa câu: `"...Follow it; do not add"` — thiếu phần còn lại |
| **175** | Đoạn rác nằm lạc ở cuối file: `"HTTP handling into a service, and do not add filesystem I/O into a route."` |

Hai mảnh này khớp nhau — nghĩa là khi tạo file ở session trước, phần cuối câu bị đẩy
xuống cuối file. **Đã báo cáo, KHÔNG sửa** (ngoài phạm vi plan session).

## 3. Kết quả audit

### 3.1 Cấu trúc `public/`

| File | Dòng | Block `<style>` | Dòng CSS | JS inline |
|---|---|---|---|---|
| `public/index.html` (portal) | 209 | L7–L157 | 150 | không |
| `public/monitor-management/index.html` | 1694 | L12–L465 | **453** | **L884–L1692 (809 dòng)** |
| `public/monitor-management/terminal.html` | 113 | L11–L43 | 32 | L54–L111 |
| `public/task-management/index.html` | 169 | L7–L65 | 58 | gọi `app.js` |
| `public/task-management/app.js` | 31 | — | — | toàn bộ |

**Phát hiện then chốt:** mỗi page có `<style>` **riêng**, **không có stylesheet dùng chung**.
Không dùng framework utility nào (Bootstrap-like). Vì không có build step, token system
**buộc phải nhân bản trên từng page**.

### 3.2 Mức độ áp dụng design token (bất đối xứng nghiêm trọng)

| File | `var(--)` | hex cứng | `rgba()` |
|---|---|---|---|
| portal | **17** | 10 | 1 |
| monitor | **0** | **162** | 18 |
| task board | **0** | **56** | 4 |
| terminal | **0** | 11 | 0 |

Chỉ **portal** có `:root` (9 biến). Ba page còn lại **100% hardcoded**. Đây là dữ kiện
quan trọng nhất để lập kế hoạch: portal rẻ, monitor rất đắt.

### 3.3 JS class hooks (rủi ro cao nhất)

- **Portal:** **0 hook** → file an toàn nhất dự án.
- **`app.js`:** `.nav-item`, `.view-section`, `.active`, `top-title`, `task-modal`,
  `btn-open-modal`, `btn-close-modal`, `btn-cancel-modal`, `task-tbody`.
  🔴 `app.js` set `modal.style.display='flex'` → modal glass phải giữ `display:flex`.
  🔴 Badge có `style="background:#333"` **inline từ JS** → CSS không override được.
- **Monitor:** 60+ `getElementById` (giữ nguyên theo brief).
  🔴 `.filter-pills .pill` và `.core-bar-fill` là **structural selector** — được restyle,
  **không được đổi tên/tái cấu trúc**.
- **Terminal:** `conn-status`, `terminal-container`, `window-title`.

### 3.4 Chart.js & Xterm

🔴 **Chart.js** (L949–L1009): grid/ticks `#333333`/`#858585`, 5 màu dataset alpha 0.15.
Đây là **JS string cứng — CSS variable không tới được**. Phải sửa trong JS hoặc để nguyên.

🔴 **Xterm** (L1368–1371, terminal L71–74): theme `background:'#1e1e1e'` **đục hoàn toàn**.
Xterm vẽ lên canvas riêng → nếu panel sau nó trong suốt sẽ thành **"hộp đặc nằm trong
panel mờ"**, trông lỗi. Muốn trong suốt thật phải bật `allowTransparency:true` — **giảm
hiệu năng render**, mà cùng page đang chạy chart realtime.

## 4. Đề xuất Design Token System — **39 biến**

4 nhóm: background/glass (8), shadow/blur/radius (10), accent (7), text/track/semantic (14).
Chi tiết đầy đủ trong `docs/plans/glassmorphism-ops-plan.md` §2.

Điểm nhấn:
- Canvas tối hơn hiện tại (`#0b0d12`) để panel glass nổi lên như *sáng hơn*.
- Accent `#4db8ff` / `#00ceb9` render dạng **glow trong suốt** thay vì block đặc.
- Thêm `--chart-grid` / `--chart-tick` để fix độ tương phản chart trên nền glass.
- Giữ tương thích: alias 9 biến portal cũ (`--bg-primary: var(--bg-canvas)`).

## 5. Thứ tự refactor đề xuất (có điều chỉnh so với brief)

**portal → task board → terminal → monitor**

Brief ghi "portal → monitor → terminal → task board". Đề xuất **đẩy task board lên trước
monitor** vì toàn bộ rủi ro kỹ thuật nằm ở monitor (Chart + Xterm). Giải quyết câu hỏi
Chart/Xterm trên page rẻ trước thì session monitor chỉ còn là thao tác cơ học.

## 6. Ước lượng diff & rủi ro

| File | Diff | Rủi ro |
|---|---|---|
| portal | ~60–80 dòng | 🟢 Thấp |
| task board | ~95–120 dòng | 🟡 Trung bình |
| terminal | ~40–55 dòng | 🟡 Trung bình |
| **monitor** | **~230–320 dòng** | 🔴 **CAO** |
| `app.js` | **0** (dự kiến) | 🟢 Không |
| `public/terminal.html` (orphan) | 0 | ⚪ Ngoài phạm vi |

**Tổng ~425–575 dòng / 4 file.** Monitor chiếm ~50–55% diff và **100% rủi ro kỹ thuật**.

## 7. Đề xuất chia sub-session — **1 session KHÔNG an toàn**

| Sub | Target | Blocker |
|---|---|---|
| S1 | Portal | không — chạy ngay |
| S2 | Task board | cần token set chốt từ S1 |
| S3 | Terminal | cần S1; **chốt quyết định Xterm** cho S4 |
| S4 | Monitor | cần ruling Xterm từ S3 |

S4 có thể tách tiếp thành S4a (CSS) / S4b (Chart + Xterm) nếu vượt budget.

## 8. Rủi ro cụ thể (brief hỏi) — cả 3 đều **XÁC NHẬN CÓ THẬT**

1. **`backdrop-filter` giật trên máy yếu** — CÓ THẬT. Dashboard update mỗi **1000ms** qua
   `/ws/metrics` và vẽ lại **4 canvas**. Đề xuất: chỉ blur panel tĩnh (header/sidebar/modal),
   **chart & table không blur**; fallback `@supports` cho trình duyệt không hỗ trợ; bắt buộc
   prefix `-webkit-` cho Safari.
2. **Chart.js mất tương phản trên glass** — CÓ THẬT. `#333333` grid sẽ **biến mất** trên nền
   gradient. Đề xuất: đổi sang `--chart-grid` / `--chart-tick` **trong JS**, và **giữ panel
   chart đục** — đây là quyết định legibility quan trọng nhất.
3. **Xterm phải đủ tối** — CÓ THẬT. Đề xuất **giữ nguyên theme Xterm** và cho panel terminal
   dùng `--bg-glass-dark` (0.55 black). **Khuyến nghị KHÔNG bật `allowTransparency`** trên
   dashboard vì giảm hiệu năng; có thể cho phép ở `terminal.html` riêng.

## 9. Câu hỏi cần user trả lời trước khi Act

1. Monitor dùng `#007acc` (VS Code blue) 17 lần; brief yêu cầu `#4db8ff` → **thay hay alias?**
2. Xác nhận panel chart được **giữ đục** (khuyến nghị mạnh).
3. Xác nhận **không bật `allowTransparency`** trên dashboard terminal.
4. Xác nhận **hoãn noise layer** (không cho tạo file mới, không có build step).
5. Badge inline `background:#333` → chấp nhận màu xám, hay cho phép sửa 2 dòng `app.js`?
6. Xác nhận chia **4 sub-session**, và S4 có tách sẵn thành S4a/S4b không?

## 10. Xác nhận tuân thủ Plan mode

Đã verify bằng `find -newermt`: **không file nào** trong `public/`, `src/`, `docs/modules/`
hay `server.js` bị sửa. Chỉ tạo mới 3 file deliverable (plan + report + log).

