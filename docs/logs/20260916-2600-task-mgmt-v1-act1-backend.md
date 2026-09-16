# Session Log — 20260916-2600-task-mgmt-v1-act1-backend

**Ngày:** 2026-09-16
**Loại:** Refactor
**Module:** `task-management`
**Mode:** Act
**Act Session:** **1 / 3** (backend). Session 2 = frontend, Session 3 = docs + retest.
**Plan nguồn:** `docs/plans/task-management-v1-plan.md`
**Test report:** `tests/20260916-2600-task-mgmt-v1-act1-backend/report.json`

---

## 1. Kết quả tổng quan

**38/38 assertion PASS, 0 FAIL.** Toàn bộ backend v1 hoàn tất và đã verify.

| File | Trước | Sau |
|---|---|---|
| `services/task.service.js` | 61 | **279** (viết lại từ đầu) |
| `validators/task.validator.js` | — | **270** (mới) |
| `controllers/task.controller.js` | 111 (chết) | **205** (hồi sinh) |
| `routes.js` | 34 (flat) | **33** (chỉ mount) |
| `data/task-meta.json` | 14 | **33** (đã migrate) |
| `docs/modules/task-management.md` | 140 | **218** |

---

## 2. 🔴 Phát hiện quan trọng nhất — plan sai số cấp đường dẫn

Plan ghi rõ phải giữ `'../../../data'` (**3 cấp**). Điều đó **đúng cho `routes.js`**,
nhưng **service nằm sâu hơn 1 thư mục** (`services/`), nên cần **4 cấp**.

Tôi đã kiểm chứng bằng thực nghiệm:

```
từ src/modules/task-management/services/:
  '../../data'        -> src/modules/data        | exists: false
  '../../../data'     -> src/data                | exists: false   ← plan chỉ định
  '../../../../data'  -> data                    | exists: true    ← ĐÚNG
```

**Nếu làm đúng theo plan một cách máy móc, module sẽ quay lại lỗi HTTP 500 trên mọi
endpoint** — đúng cái bug vừa được sửa ở session trước.

Tôi phát hiện nhờ một assertion tự động kiểm tra `fs.existsSync(DATA_DIR)` **trước khi**
test bất kỳ endpoint nào, rồi sửa thành `'../../../../data'`.

Đã ghi quy tắc này vào module spec §6.1 dưới dạng **bảng tra theo độ sâu file**, để lần sau
không ai copy nhầm số cấp.

> **Bài học:** "giữ nguyên path quirk" không có nghĩa là "copy nguyên chuỗi ký tự". Phải
> hiểu *vì sao* nó là 3 cấp — vì `routes.js` nằm ở gốc module.

---

## 3. Đã thực hiện

### 3.1 Service (`task.service.js`) — viết lại từ đầu

- **Xoá vĩnh viễn** `DATA_DIR = '/home/temp/test_opencode/data'` (path từ máy khác).
  `grep '/home/temp'` toàn module = **0 kết quả**.
- **Atomic write:** ghi `<file>.tmp` rồi `fs.rename` — atomic trên POSIX.
- **Normalisation lazy:** `normaliseTask()` nâng cấp record cũ (`trackerId`→`typeId`,
  `tags` CSV→array, điền `link`/`description`/`dueDate`/`updatedAt`, ép id về string);
  `normaliseMeta()` đổi `trackers`→`types`, điền `color`/`order`.
- **Idempotent:** chạy lần 2 không đổi gì (đã verify bằng so sánh chuỗi).
- **`ensureBackups()`** tạo `.bak` một lần, không bao giờ ghi đè.

### 3.2 Validator (`task.validator.js`) — mới, hàm thuần

Hợp đồng 10 field như plan §2.5, cộng thêm:
- **Từ chối field lạ** (`Unknown field(s): bogus`) thay vì âm thầm bỏ qua.
- **Whitelist `:type`** → `types|statuses|priorities`, chặn `__proto__`.
- **Ngày thật:** `2026-02-31` bị từ chối, `2026-02-28` chấp nhận.
- **`link`** phải parse được thành `http(s)` URL.
- Field server-owned (`id`/`createdAt`/`updatedAt`) **được bỏ qua**, không báo lỗi.

### 3.3 Controller — hồi sinh, không còn chết

`routes.js` giờ `require('./controllers/task.controller')`, nên **cặp file chết đã được
hồi sinh thật sự** — không còn orphan. Controller chỉ làm HTTP: **0 import `fs`/`path`**
(đã grep kiểm chứng). Mọi handler bọc `try/catch` → lỗi I/O thành `500 {error}`.

### 3.4 Routes — bảng route thuần

10 endpoint. **Không bỏ endpoint nào** → `app.js` hiện tại vẫn chạy nguyên.

### 3.5 Migration `task-meta.json`

`.bak` ghi **trước** khi migrate. Kết quả: `trackers`→`types`, thêm `order`.
**7/7 record giữ nguyên** tên và màu gốc.


---

## 4. Verify — 38/38 PASS

### 4.1 Endpoint (harness 38 assertion)

| Endpoint | Kết quả |
|---|---|
| `GET /meta` | 200, có `types`/`statuses`/`priorities` |
| `GET /projects` | 200 array |
| `POST /projects` | 201; **400** khi thiếu `name` |
| `GET /items` | 200 array |
| `GET /items/:id` | 200; **404** khi không có |
| `POST /items` | 201; id dạng `task_*`; subject được trim; tags dedupe; có `updatedAt` |
| `PUT /items/:id` | 200 merge, giữ `id`; **404** khi không có |
| `PATCH /items/:id` | 200 cập nhật từng phần, field khác nguyên vẹn; body rỗng OK |
| `DELETE /items/:id` | 200; **404** khi xoá lần 2 |
| `POST /meta/:type` | 201; **409** trùng tên; **404** cho `__proto__` và type rác |

### 4.2 Negative case (đều trả 400 đúng)

| Case | Thông báo |
|---|---|
| Thiếu `subject` | `subject is required` |
| URL sai | `link must be a valid http(s) URL` |
| `typeId` lạ | `typeId does not match an existing type` |
| `projectId` lạ | `projectId does not match an existing project` |
| Ngày không tồn tại | `dueDate must be a valid YYYY-MM-DD date` |
| Field lạ | `Unknown field(s): bogus` |

### 4.3 Filter server-side

| Filter | Kết quả |
|---|---|
| `?projectId=` | n=1 ✅ |
| `?statusId=` | n=1 ✅ |
| `?q=LOGIN` (không phân biệt hoa/thường) | n=1 ✅ |
| `?q=zzzznomatch` | n=0 ✅ |

### 4.4 ⭐ Atomic write — test bằng SIGKILL (bạn yêu cầu)

Bắn **529 POST đồng thời** rồi `pkill -9` server **giữa lúc đang ghi**:

```
OK    tasks.json           valid JSON, 249 records
OK    task-meta.json       valid JSON, 3 keys
OK    task-projects.json   valid JSON, 1 records
leftover .tmp files: (none)
RESULT: PASS - no corruption after SIGKILL mid-write
```

Cách ghi cũ (truncate rồi write) **sẽ hỏng file** ở đúng tình huống này.

### 4.5 Retest toàn hệ thống (RULES step 3)

| Hạng mục | Kết quả |
|---|---|
| 4 UI pages | 200 / 200 / 200 / 200 |
| `app.js` (KHÔNG sửa) | phục vụ 200; vẫn gọi `GET /api/tasks/items` → 200 |
| Monitor: `/api/commands`, `/api/docker/containers` | 200, 200 |
| `/ws/metrics` | PASS (10 keys) |
| `/ws/terminal` | PASS (PTY echo) |
| Layering: `fs`/`path` trong routes+controller | **0** (đúng chuẩn) |

### 4.6 Dọn dẹp

249 task probe + project test + type `Idea` đã xoá.
**Trạng thái cuối:** items 0, projects 0, types về đúng `Bug`/`Feature`.

---

## 5. ⚠️ Sai lệch so với plan (có chủ đích)

**Quyết định 4 của bạn** ("rename `trackers` → `types` outright, **no alias**") **mâu thuẫn**
với plan §5.2/§5.4 ("giữ key `trackers` thêm 1 release").

Tôi **theo quyết định của bạn** vì đó là chỉ thị mới hơn và rõ ràng hơn → `trackers` bị xoá
khỏi file live. Bù lại, ý định rollback của plan vẫn được giữ bằng **`task-meta.json.bak`**
(chứa nguyên shape cũ gồm cả `trackers`).

---

## 6. Việc còn lại

**Session 2 (frontend)** — `public/task-management/`:
- Thêm input `task-link` (URL) và `task-due` — hiện bảng có cột Due Date nhưng **không có
  input** nên không bao giờ điền được.
- Sửa render badge: đang in **id thô** (`"2"`), cần resolve ra tên + màu qua `meta`.
- Nối filter bar vào `?statusId=` / `?projectId=` (API đã sẵn sàng).
- Thêm empty state.

**Session 3** — cập nhật docs lần cuối + retest toàn bộ.

**Lưu ý cho session 2:** `data/task-meta.json` hiện **chỉ có 2 types** (`Bug`, `Feature`) vì
đó là dữ liệu gốc. Các default v1 (`Task`, `Note`, priority `Low`, status `Doing`) **chỉ được
seed khi collection rỗng hoàn toàn** — nên chúng chưa xuất hiện. Nếu muốn có đủ bộ, cần thêm
thủ công hoặc bổ sung seed ở session sau.
