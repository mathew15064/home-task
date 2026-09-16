# Session Log — 20260916-2200-glass-s2s3-and-defects

**Ngày:** 2026-09-16
**Loại:** Fix + Refactor
**Module:** `public/` (task board, terminal) + `task-management` (path fix) + docs
**Mode:** Act
**Test report:** `tests/20260916-2200-glass-s2s3-and-defects/report.json`

---

## PHẦN 1 — Sửa 3 defect tồn đọng

### 1.1 `docs/BOOTSTRAP.md` bị hỏng

**Vấn đề:** rule §3.3 bị cắt giữa câu ở dòng 55 (`"...Follow it; do not add"`), và phần
đuôi còn thiếu (`"HTTP handling into a service, and do not add filesystem I/O into a route."`)
nằm lạc ở dòng 175 — sau cả section cuối cùng của file.

**Cách sửa:** nối lại thành **một câu hoàn chỉnh** ở §3.3, xóa đoạn rác ở cuối file.

| Chỉ số | Trước | Sau |
|---|---|---|
| Tổng dòng | 175 | 174 |
| §3.3 | cắt giữa câu | câu hoàn chỉnh (L55–56) |
| Kết thúc file | đoạn rác | bảng documentation index |

Đồng thời bổ sung một dòng vào bảng documentation index: `docs/plans/<plan-name>.md` —
vì plan giờ đã là một phần của workflow (đã dùng ở session trước và session này).

### 1.2 Bug path trong `task-management/routes.js`

**Vấn đề:** `path.join(__dirname, '../../data', file)` — với `__dirname` =
`src/modules/task-management`, đường dẫn này trỏ tới `src/data/` (**không tồn tại**).
Dữ liệu thật nằm ở `./data`, tức **3 cấp** phía trên, không phải 2.

Hệ quả: **cả 6 endpoint** của task-management đều trả **HTTP 500** từ nhiều session nay.

**Cách sửa:** đổi `'../../data'` → `'../../../data'` trên dòng 6 và 7.

**Kiểm chứng trước khi restart:**
```
resolves to: /home/work_space/server/data/tasks.json
exists: true
```

**Kiểm chứng sau khi restart** — toàn bộ 6 endpoint trả 200:

| Endpoint | Trước | Sau |
|---|---|---|
| `GET /api/tasks/meta` | 500 | **200** |
| `GET /api/tasks/projects` | 500 | **200** |
| `GET /api/tasks/items` | 500 | **200** |
| `POST /api/tasks/items` | 500 | **200** |
| `PUT /api/tasks/items/:id` | 500 | **200** |
| `DELETE /api/tasks/items/:id` | 500 | **200** |

CRUD round-trip đầy đủ đã pass: tạo → cập nhật (persist đúng) → đọc lại → xóa → store về `[]`.

> Đây là session **đầu tiên** task API hoạt động. Các changelog entry cũ tuyên bố API
> "verified" là **sai sự thật** — xem ghi chú trong `docs/summary.md`.

### 1.3 Giải đáp 6 câu hỏi §7 của plan

Xuất ra `docs/plans/glassmorphism-ops-questions-resolved.md`. Phát hiện quan trọng
**đính chính số liệu của plan**:

| Trang | `#007acc` | `#4db8ff` |
|---|---|---|
| task board | **0** | 0 |
| terminal | **0** | 0 |
| monitor | **12** | 0 |

Plan ghi "17 lần" (đếm hex toàn file, gồm trùng lặp). Đếm theo dòng thực tế là **12**, và
**chỉ có ở monitor page**. Nghĩa là quyết định accent **không ảnh hưởng S2/S3 chút nào**.

| Q | Quyết định |
|---|---|
| Q1 | **THAY** `#007acc` → `var(--accent-cyan)`. Không alias — alias sẽ giữ màu xanh cũ và vô hiệu hoá brief |
| Q2 | **CÓ** — panel chart giữ nền gần đục (`--bg-glass-dark`). Chỉ monitor bị ảnh hưởng |
| Q3 | **TỪ CHỐI `allowTransparency`** ở cả dashboard **và** terminal page (đính chính plan: plan từng gợi ý cho phép ở terminal page) |
| Q4 | **HOÃN** noise layer — không build step, không cho tạo file mới |
| Q5 | **CHO PHÉP** sửa 2 dòng `app.js` (đính chính plan: plan mặc định "accept") |
| Q6 | **4 sub-session**, và **S4 tách sẵn thành S4a/S4b** |

**Đính chính Q3 (quan trọng):** plan cho rằng `terminal.html` có thể an toàn với
`allowTransparency:true` vì "nothing else competes". Session này **bác bỏ** ngoại lệ đó:
Xterm theme vốn đã đục (`#1e1e1e`) với foreground `#d4d4d4` (~11:1). Vẽ nó lên panel mờ
cho kết quả **trông y hệt** việc cho panel nền tối, nhưng `allowTransparency:true`
**buộc dùng DOM renderer** và giảm throughput. Cùng hình, hiệu năng tệ hơn → từ chối.


---

## PHẦN 2 — S2 (task board) & S3 (terminal)

### 2.1 S2 — Task board glassmorphism

`public/task-management/index.html`:

- Thêm block `:root` với **41 token** (trước đó page có **0** `var()`, **56 hex cứng**).
- Canvas gradient 3 lớp, canvas tối `#0b0d12`.
- Glass hóa: `.sidebar`, `.top-bar`, `.filter-bar`, `.table-wrapper`, `.modal-content`,
  `.modal-overlay` — tất cả có `backdrop-filter` + prefix `-webkit-`.
- Badge chuyển từ block đặc sang **glass trong suốt**:
  `.badge { background: var(--bg-glass-3); border: 1px solid var(--border-glass); }`
- Hover của `.btn-group button` / `.action-btn` dùng **glow** (`--accent-cyan-line` +
  `--shadow-glow-cyan`) chứ không dùng nền đặc.
- `.btn-primary` giữ teal nhưng đổi sang `--accent-teal-soft` + hover glow.
- Thêm fallback `@supports`.
- **Kết quả: 0 hex cứng ngoài `:root`.**

**Sửa `app.js` (Q5):** xóa `style="background: #333"` ở 2 template literal badge (L25–26).
Không đụng logic, không đổi class hook. Còn lại 0 inline background style.

### 2.2 S3 — Terminal glassmorphism

`public/monitor-management/terminal.html`:

- Thêm block `:root` với **28 token**.
- Canvas gradient, `header` glass.
- `.terminal-wrapper` dùng **`--bg-glass-dark`** (`rgba(10,12,18,0.55)`) + border glass +
  `--shadow-glass` + `--radius-lg`, `margin: 12px`.
- Xóa inline style khỏi `#conn-status`, chuyển `font-size` vào stylesheet.
- Thêm fallback `@supports`.
- **Kết quả: 0 hex cứng ngoài `:root`.**

### 2.3 Tuân thủ ruling Q3

Xterm theme **giữ nguyên byte-for-byte**:

```js
theme: { background: '#1e1e1e', foreground: '#d4d4d4',
         cursor: '#aeafad', selectionBackground: '#264f78' }
```

**KHÔNG** bật `allowTransparency`. Đã verify bằng script so khớp chuỗi.

---

## PHẦN 3 — Verify

### 3.1 Kiểm tra CSS tự động

| Chỉ số | S2 task board | S3 terminal |
|---|---|---|
| Token định nghĩa | 41 | 28 |
| Token được dùng | 24 | 13 |
| Unresolved `var()` | **NONE** | **NONE** |
| Circular definition | **none** | **none** |
| Brace balance | 49/49 ✅ | 10/10 ✅ |
| `backdrop-filter` | 13 | 4 |
| `-webkit-` prefix | 6 | 2 |
| `@supports` fallback | present | present |
| Gradient mesh | present | present |
| **Hex cứng ngoài `:root`** | **NONE** | **NONE** |

### 3.2 RETEST hệ thống (RULES step 3)

| Hạng mục | Kết quả |
|---|---|
| 4 UI pages | 200 / 200 / 200 / 200 |
| Glass CSS được phục vụ | task board 7, terminal 3 |
| **Task API 6 endpoint** | **tất cả 200** (trước là 500) |
| Task CRUD round-trip | PASS (create→update→delete→`[]`) |
| Render path task board | PASS (seed → đọc → xóa) |
| `/api/commands`, `/api/docker/containers` | 200, 200 |
| `/ws/metrics` | PASS (10 keys) |
| `/ws/terminal` | PASS (PTY echo `GLASS_OK`) |
| Server boot sau khi sửa source | PASS |

### 3.3 Bảo toàn DOM / JS hook

**S2** — cả 10 hook còn nguyên trong **cả** html và `app.js`:
`nav-item`, `view-section`, `top-title`, `task-modal`, `btn-open-modal`, `btn-close-modal`,
`btn-cancel-modal`, `task-tbody`, `badge`, `action-btn`.

**S3** — `conn-status`, `terminal-container`, `window-title`, `terminal-wrapper` đều còn.

**Kết quả: 16 PASS / 0 FAIL.**

---

## PHẦN 4 — Phạm vi & việc còn lại

**File bị sửa trong session này:**

| File | Loại |
|---|---|
| `docs/BOOTSTRAP.md` | Fix (defect 1) |
| `src/modules/task-management/routes.js` | Fix (defect 2) |
| `docs/plans/glassmorphism-ops-questions-resolved.md` | Mới (defect 3) |
| `public/task-management/index.html` | S2 |
| `public/task-management/app.js` | S2 (Q5) |
| `public/monitor-management/terminal.html` | S3 |
| `docs/CHANGELOG.md`, `docs/logs/…`, `tests/…` | Protocol |

**`public/monitor-management/index.html` KHÔNG bị chạm** — đúng chỉ thị "do not touch the
162 hardcoded hex values or Chart.js yet".

**Còn lại:** S4a (monitor CSS/token retro-fit) và S4b (monitor Chart.js + Xterm config).

**Việc tồn đọng khác (chưa xử lý, không nằm trong yêu cầu):**
- `docs/modules/task-management.md` §3.3 vẫn ghi 2 file controller/service là "unreachable";
  vẫn đúng, chưa xoá (chờ quyết định user).
- `docs/ARCHITECTURE.md` vẫn lệch thực tế.
- `public/terminal.html` (orphan root) vẫn chưa xử lý.
