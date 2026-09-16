# Session Log — 20260916-2700-task-mgmt-v1-act2-frontend

**Ngày:** 2026-09-16
**Loại:** Refactor
**Module:** `task-management`
**Mode:** Act
**Act Session:** **2 / 3** (frontend). Session 3 = meta seeding + docs + retest.
**Plan nguồn:** `docs/plans/task-management-v1-plan.md`
**Test report:** `tests/20260916-2700-task-mgmt-v1-act2-frontend/report.json`

---

## 1. Phát hiện quyết định phạm vi của session

Instruction 1 yêu cầu audit `app.js` để xem nó **gửi field gì** có thể bị validator của
Session 1 từ chối. Kết quả audit:

> **`app.js` KHÔNG gửi gì cả.**

File gốc 31 dòng chỉ có **đúng một** lời gọi `fetch`: `GET /api/tasks/items`. Không có
POST, PUT, PATCH, DELETE. Không có handler `submit` trên `#task-form`. Modal **mở và đóng
được nhưng không bao giờ lưu**.

Hệ quả:
- Không có payload nào để "bị từ chối" → rủi ro 8.2 của plan thấp hơn dự kiến.
- Nhưng **Instruction 5 ("create / edit / delete end-to-end") không thể pass** nếu chỉ
  patch field — phải **viết mới toàn bộ tầng CRUD**.

Đã báo cáo và hỏi user. User chọn **Option 4: xây đầy đủ tầng CRUD trong `app.js`**,
kèm quyết định **hoãn seed meta sang Session 3** và **không đụng backend / data file**.

---

## 2. Audit chi tiết

### 2.1 Trước session

| Vấn đề | Bằng chứng |
|---|---|
| Không có CRUD | `app.js` chỉ có `GET /items` |
| Badge in id thô | `${task.trackerId}` → hiện "1", `"2"` |
| Cột Due Date không điền được | Modal **không có** input ngày |
| Không có filter wiring | `.btn-group button` không có handler, không có id |
| Không có project select | Chỉ có một `search-input` không id |

### 2.2 Sau session

`app.js`: **31 → 384 dòng**. `index.html`: **243 → 320 dòng**.

---

## 3. Đã thực hiện

### 3.1 `app.js` — tầng CRUD đầy đủ

| Chức năng | Endpoint |
|---|---|
| Nạp meta (types/statuses/priorities) | `GET /meta` |
| Nạp projects | `GET /projects` |
| Nạp + lọc tasks | `GET /items?statusId=&projectId=&q=` |
| Tạo task | `POST /items` |
| Sửa toàn bộ (modal) | `PUT /items/:id` |
| Đổi status inline | `PATCH /items/:id` |
| Xoá | `DELETE /items/:id` |

**Chi tiết quan trọng:**
- **Badge resolve tên + màu:** `metaFind('types', id)` → hiện `Bug` / `High` với màu
  riêng của từng entry, **không còn id thô**. Màu lấy từ `entry.color` nên user thêm
  Type/Status mới là tự có màu, không cần sửa CSS.
- **PATCH cho inline status:** dropdown status trong mỗi dòng chỉ gửi `{statusId}` —
  **không** gọi PUT. Verify: `subject` và `link` giữ nguyên sau PATCH.
- **PUT cho edit đầy đủ** từ modal (giữ theo yêu cầu).
- **Filter server-side:** `currentFilters()` build query params và gửi lên server, không
  lọc client-side. Search có debounce 220ms.
- **Overdue:** `isOverdue()` so sánh `YYYY-MM-DD` với hôm nay → class `due-overdue`
  dùng token `--warn` (hổ phách dịu), **không đỏ chói** — đúng yêu cầu "Ops-calm".
- **Link:** `<a target="_blank" rel="noopener">` với icon 🔗, có `title` là URL đầy đủ.
- **Bảo mật:** `esc()` escape toàn bộ nội dung trước khi nhét vào `innerHTML` — tránh XSS
  từ subject/tags/link do người dùng nhập.
- **Empty state:** dòng "No tasks yet — create one" thay vì bảng trống.
- **Lỗi API được surface:** mọi lỗi hiển thị qua `alert()` với message từ server.

### 3.2 `index.html`

**Modal** — thêm 3 field, đổi 1 label:
- ➕ `task-due` (`type="date"`) — **sửa lỗi cột Due Date không bao giờ điền được**
- ➕ `task-link` (`type="url"`) — tính năng chính
- ➕ `task-description` (textarea)
- 🔤 label "Tracker" → **"Type"** (id `task-tracker` giữ nguyên)

**Bảng** — 6 → **9 cột**: Subject · Project · **Type** · **Status** · Priority · Due Date ·
**Tags** · **Link** · Actions

**Filter bar** — thêm `<select id="filter-project">`, đổi `search-input` thành
`id="filter-search"`, và gắn `data-status-id` cho các nút status.

**CSS** — thêm 8 class mới (`.filter-right`, `.filter-select`, `.empty-state`,
`.muted-text`, `.due-overdue`, `.tag-chip`, `.link-icon`, `.status-select`,
`.action-btn.danger`, textarea). **Tất cả chỉ dùng token có sẵn** — không thêm màu mới,
không sửa `:root`.


---

## 4. Verify — 16/16 mục PASS, 33/33 E2E assertion PASS

### 4.1 Kiểm tra tĩnh

| Hạng mục | Kết quả |
|---|---|
| Token định nghĩa / dùng | 41 / 28 |
| Unresolved `var()` | **NONE** |
| Circular definition | **none** |
| Brace balance | 64/64 ✅ |
| `@supports` fallback | present |
| **Hex cứng ngoài `:root`** | **NONE** |
| **Hex cứng trong inline style** | **NONE** |
| `backdrop-filter` (glass còn nguyên) | 13 |
| DOM hook (20 cái) | **đủ, không đổi tên** |

### 4.2 E2E walkthrough (đúng payload modal gửi)

| Bước | Kết quả |
|---|---|
| Tạo task đủ field (link, due, tags, project, type/status/priority) | ✅ `task_jehphn3` |
| `link` round-trip | ✅ |
| `dueDate` round-trip | ✅ |
| `tags` thành array | ✅ `["ui","e2e"]` |
| **Badge resolve tên** | ✅ `typeId 1 → Bug`, `statusId 1 → To Do`, `priorityId 2 → High` |
| **PATCH chỉ đổi status** | ✅ → `In Progress`; `subject` và `link` **giữ nguyên** |
| PUT sửa đầy đủ | ✅ giữ `id`, cập nhật `link`, lưu ngày quá hạn |
| Filter `?projectId=` | ✅ n=1 |
| Filter `?statusId=` | ✅ n=1 |
| Filter `?q=EDITED` (không phân biệt hoa/thường) | ✅ n=1 |
| Filter kết hợp | ✅ n=1 |
| Validation: subject rỗng | ✅ 400 |
| Validation: `javascript:alert(1)` | ✅ 400 — **scheme không phải http(s) bị chặn** |
| Validation: `2026-02-31` | ✅ 400 |
| Validation: field lạ | ✅ 400 |
| DELETE | ✅ 200, xoá lần 2 → 404, store về 0 |

### 4.3 Retest toàn hệ thống

| Hạng mục | Kết quả |
|---|---|
| 4 UI pages | 200 / 200 / 200 / 200 |
| Monitor: `/api/commands`, `/api/docker/containers` | 200, 200 |
| `/ws/metrics` | PASS (10 keys) |
| `/ws/terminal` | PASS (`S2_12` — shell tính toán thật) |
| Server restart | sạch |

### 4.4 Phạm vi

`stat` xác nhận **chỉ 2 file đổi trong session này**: `app.js` và `index.html` (đều 20:22).
Backend giữ nguyên mtime Session 1; `public/monitor-management/index.html` giữ mtime S4b.

---

## 5. ⚠️ Việc đã hoãn theo yêu cầu

**Decision 1 — seed v1 defaults — HOÃN sang Session 3.**

Yêu cầu ban đầu là mở rộng seed logic để lần boot đầu của user mới có đủ
`Task`/`Note`/`Low`/`Normal`/`High`/`Todo`/`Doing`/`Done`. Nhưng:
- Logic seed nằm ở `src/modules/task-management/services/task.service.js` — **nằm trong
  danh sách "Do NOT touch"** của session này.
- `data/task-meta.json` cũng nằm trong danh sách cấm.

User đã xác nhận: **hoãn, không đụng backend/data ở session này**, chấp nhận bộ hiện có
(`Bug`/`Feature`, `To Do`/`In Progress`/`Done`, `Urgent`/`High`) làm working set.

**Điều kiện seed hiện tại:** `normaliseCollection()` chỉ dùng default **khi collection
RỖNG HOÀN TOÀN**. Vì meta hiện có sẵn dữ liệu, default **không bao giờ chạy**. Session 3
cần quyết định: seed bổ sung (merge), hay để user tự thêm qua `POST /meta/:type`.

---

## 6. Ghi chú kỹ thuật cho người đọc sau

**Về cách tạo file này:** `app.js` chứa nhiều template literal lồng nhau, và việc patch
tăng dần đã 2 lần làm hỏng cấu trúc ngoặc. Giải pháp: sinh file bằng script Node ghi
**một lần nguyên khối**, rồi `node --check` trước khi cài. Cách này đáng dùng lại cho
file JS nhiều template.

**`PUT` vs `PATCH`:** cả hai cùng gọi `applyUpdate()` ở backend, chỉ khác `subject` có
bắt buộc hay không (`partial`). UI dùng PUT cho modal, PATCH cho dropdown status.
Cả hai **giữ nguyên** như yêu cầu.

**Không có endpoint xoá project:** `task-projects.json` bị reset bằng tay để dọn dữ liệu
test. Nếu cần xoá project qua UI, phải thêm endpoint ở backend (Session 3).
