# Session Log — 20260916-2300-glass-s4a-monitor

**Ngày:** 2026-09-16
**Loại:** Refactor (UI)
**Module:** `public/monitor-management/` — monitor dashboard
**Mode:** Act
**Sub-session:** S4a / 4 (chỉ CSS retro-fit; S4b Chart.js/Xterm để sau)
**Plan nguồn:** `docs/plans/glassmorphism-ops-plan.md` + `docs/plans/glassmorphism-ops-questions-resolved.md`
**Test report:** `tests/20260916-2300-glass-s4a-monitor/report.json`

---

## 1. Phạm vi

Chỉ sửa **một file duy nhất**: `public/monitor-management/index.html`.

Đúng chỉ thị:
- ✅ Cài `:root` token system (45 biến) — trước đó page có **0** `var()`, **162 hex cứng**
- ✅ Thay hex cứng ngoài `:root` cho **UI chrome** (border, background, text)
- ✅ **KHÔNG** đụng Chart.js colors (L1040–1120) hay Xterm theme — dành cho S4b
- ✅ **KHÔNG** đụng `terminal.html` (đã xử lý ở S3)
- ✅ Bảo toàn mọi DOM hook / class ID mà JS inline query
- ✅ Patch theo block, không viết lại file 64K

---

## 2. Đã thực hiện

### 2.1 Token system — 45 định nghĩa

Thêm block `:root` ở đầu `<style>`, gồm 39 token chuẩn (giống S1/S2/S3) + 4 alias legacy
(`--bg-primary`, `--bg-secondary`, `--bg-tertiary`, `--border-color`) để mọi tham chiếu cũ
vẫn resolve.

### 2.2 Glass hóa UI chrome — 8 khu vực

| Selector | Trước | Sau |
|---|---|---|
| `header` | `#2d2d2d` + border `#3f3f46` | `--bg-glass-1` + `--border-glass` + `blur(12px)` |
| `aside` (sidebar) | `#252526` + border `#333333` | `--bg-glass-1` + blur |
| `.card` | `#252526` + border `#333333` + radius 4px | `--bg-glass-1` + `--radius-lg` + `--shadow-glass` + blur |
| `.modal` | `#252526` + radius 6px | `--bg-glass-1` + `--radius-xl` + `--shadow-glass` + `blur(20px)` |
| `.modal-overlay` | chỉ `rgba(0,0,0,0.7)` | thêm `blur(8px)` |
| `.dropdown-content` | `#2d2d2d` | `--bg-glass-3` + blur |
| `.sidebar-backdrop` | chỉ `rgba(0,0,0,0.6)` | thêm `blur(8px)` |
| `.table-container` | `#1e1e1e` + border `#333` | `--bg-glass-2` + `--border-glass` |

### 2.3 Áp dụng ruling Q2 & Q3

- **Q2:** `.chart-container` được cấp `background: var(--bg-glass-dark)` — nền tối gần đục
  để grid/ticks của Chart.js giữ được tương phản trên nền glass.
- **Q3:** `.modal-body` (pane chứa terminal) dùng `--bg-glass-dark`. **KHÔNG** bật
  `allowTransparency`.
- Hai chỗ `.modal-body` có inline `style="background: #1e1e1e"` đã bị override — nếu không
  sửa thì inline style sẽ **đè** CSS class và làm hỏng glass pane.

### 2.4 Áp dụng ruling Q1 — accent

`#007acc` → `var(--accent-cyan)` / `--accent-cyan-soft` / `--accent-cyan-line` tại:
6 CSS rule (nav active, pill active, search focus, btn hover, term-tab active, form focus),
3 inline button style, và 1 SVG fill.

Pill active đổi từ **block đặc** sang **glow trong suốt**:
`background: var(--accent-cyan-soft)` + `border-color: var(--accent-cyan-line)` +
`box-shadow: var(--shadow-glow-cyan)`.

### 2.5 Dọn inline style trong body

Sửa thêm các inline style hardcoded thuộc UI chrome:
`#858585` → `var(--text-muted)` (11 chỗ, gồm cả template literal trong JS render table),
`#fff` → `var(--text-primary)` (2 chỗ).


---

## 3. Phân loại hex còn lại (quan trọng)

Sau khi retro-fit, toàn file còn **59 hex** (trước là 162). Trong style block: **24**
(trước là 74 → **giảm 68%**).

Toàn bộ số còn lại đã được **phân loại có chủ đích**, không còn giá trị nào "lẫn":

| Nhóm | Giá trị | Xử lý |
|---|---|---|
| **S4b sở hữu** | `#333333` `#858585` `#007acc` `#4ec9b0` `#107c41` `#cca700` `#f43f5e` `#1e1e1e` `#aeafad` `#264f78` `#ccc` | Chart.js grid/ticks/legend + Xterm theme — **giữ nguyên theo chỉ thị** |
| **Semantic (metric identity)** | `#9cdcfe` (RAM) `#ce9178` (net) `#a855f7` (swap) `#d4d4d4` | Màu định danh theo từng metric, do JS gán động. Đổi sẽ là **redesign**, không phải chrome retro-fit |
| **Thay đổi có chủ đích** | `#4db8ff` | SVG fill (đã chuyển từ `#007acc`) + định nghĩa token |

**Quyết định về nhóm semantic:** theo tiền lệ S2, session đó cũng **không** đụng các màu
định danh dữ liệu. Các card-value (`id="ov-mem-val"` style `#9cdcfe`, v.v.) là màu **identity
của metric**, cùng loại với dataset color của Chart.js — thuộc S4b. Đổi chúng ở S4a sẽ vượt
phạm vi "UI chrome".

---

## 4. Verify — 20 PASS / 0 FAIL

### 4.1 Kiểm tra CSS tự động

| Chỉ số | Kết quả |
|---|---|
| Token định nghĩa | 45 |
| Token được dùng | 29 |
| **Unresolved `var()`** | **NONE** |
| **Circular definition** | **none** |
| Brace balance | 100/100 ✅ |
| `backdrop-filter` | 17 |
| `-webkit-` prefix | 8 |
| `@supports` fallback | present |
| Gradient mesh | present |
| Hex trong style block | 74 → **24** |

### 4.2 Bảo vệ S4b

| Hạng mục | Kết quả |
|---|---|
| 11 dataset `borderColor` | **nguyên vẹn** |
| Chart grid `#333333` | nguyên vẹn |
| Chart ticks `#858585` | nguyên vẹn |
| Chart legend `#ccc` | nguyên vẹn |
| **Xterm theme** | **byte-identical** |
| `allowTransparency` | **absent** (đúng) |

### 4.3 DOM hook bảo toàn

`.tab-view` (10) · `.nav-item` (11) · `.filter-pills` (3) · `.pill` (9) ·
`.core-bar-fill` (3) · `#sidebar-backdrop` (6) · `ovCpuChart` (5) · `#terminal-container` (4)

Không đổi tên, không tái cấu trúc — tuân thủ ràng buộc structural selector của plan.

### 4.4 RETEST hệ thống

| Hạng mục | Kết quả |
|---|---|
| 4 UI pages | 200 / 200 / 200 / 200 |
| Monitor phục vụ glass CSS | 16 `backdrop-filter` |
| `/api/commands`, `/api/docker/containers` | 200, 200 |
| `/api/tasks/items`, `/meta`, `/projects` | 200, 200, 200 |
| `/ws/metrics` | PASS (10 keys) |
| `/ws/terminal` | PASS (PTY echo `S4A_OK`) |

---

## 5. Diff & phạm vi

| Chỉ số | Trước | Sau | Chênh |
|---|---|---|---|
| Tổng dòng file | 1694 | 1791 | **+97** |
| Hex trong style block | 74 | 24 | **−50** |
| Hex toàn file | 162 | 59 | **−103** |

Plan ước lượng **~230–320 dòng** cho S4. Thực tế **+97** — thấp hơn nhiều vì tái sử dụng
token set đã chốt và patch theo block thay vì viết lại rule.

`find -newermt` xác nhận **chỉ 1 file bị sửa**: `public/monitor-management/index.html`.

---

## 6. Việc còn lại — S4b

| Hạng mục | Chi tiết |
|---|---|
| Chart.js grid | `#333333` → `--chart-grid` (đã có token sẵn) |
| Chart.js ticks | `#858585` → `--chart-tick` (đã có token sẵn) |
| Chart.js legend | `#ccc` → token |
| Chart dataset colors | 11 giá trị — cần quyết định có giữ hay không |
| Chart fills | alpha 0.15 → cân nhắc 0.22 cho legibility (plan §6.2 mục 3) |
| Xterm theme | quyết định: giữ nguyên (khuyến nghị của Q3) hay đổi |

Token `--chart-grid` và `--chart-tick` **đã được cài sẵn ở S4a** nhưng **chưa dùng** —
chờ S4b tiêu thụ. Đây là chủ đích, không phải sót.

Màu semantic metric identity (`#9cdcfe` / `#ce9178` / `#a855f7`) cũng nên được quyết định
ở S4b cùng lúc với dataset colors, vì chúng cùng một hệ thống màu dữ liệu.
