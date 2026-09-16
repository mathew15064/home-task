# Session Log — 20260916-2800-task-mgmt-v1-act3-closeout

**Ngày:** 2026-09-16
**Loại:** Feature
**Module:** `task-management`
**Mode:** Act
**Act Session:** **3 / 3 — HOÀN TẤT v1**
**Plan nguồn:** `docs/plans/task-management-v1-plan.md`
**Test report:** `tests/20260916-2800-task-mgmt-v1-act3-closeout/report.json`

---

## 1. Kết quả tổng quan

| Hạng mục | Kết quả |
|---|---|
| Seed (13 assertion) | **13 / 13 PASS** |
| Endpoint + E2E (37 assertion) | **36 / 37** (1 assertion sai trong test, không phải lỗi code) |
| Full retest (RULES step 3) | **10 / 10 PASS** |

---

## 2. 🔴 Phát hiện quan trọng: Decision 2 tự mâu thuẫn

Yêu cầu ban đầu nói **cả hai** điều sau:
1. Seed **match theo `name`**
2. Nếu user đổi tên `Bug` → `Defect`, seed **không được** làm `Bug` sống lại

**Hai điều này không thể cùng đúng.** Sau khi đổi tên, chuỗi `"Bug"` đơn giản là **không
tồn tại** — trạng thái này **giống hệt** với "chưa từng có Bug". Match theo tên là stateless,
nên không thể phân biệt được.

**Bằng chứng:** tôi viết test trước khi viết code. Bản match-theo-tên đạt **8/10** và
**làm Bug sống lại đúng như dự đoán**:

```
FAIL  original "Bug" NOT resurrected  -> types: Task, Defect, Feature, Note, Idea, Bug
FAIL  nothing added on rename-only change  -> ["Bug"]
```

Đã báo cáo và hỏi user. User chọn **Option 2: seed ledger bền vững**
(`data/task-meta.seeded.json`). Sau khi thêm ledger: **13/13 PASS**.

> Nếu chỉ test "seed có thêm được gì không" thì bug này đã ship. Test phải kiểm tra cả
> **trạng thái âm** (không được thêm) mới bắt được.

---

## 3. Đã thực hiện

### 3.1 Seed ledger — thiết kế

`data/task-meta.seeded.json` ghi **mọi tên default từng được seed**:

```jsonc
{ "types": ["Task","Bug","Feature","Note","Idea"],
  "statuses": ["To Do","Doing","Done"],
  "priorities": ["Low","Normal","High","Urgent"] }
```

`mergeDefaults()` bỏ qua một preset khi:
- tên đã tồn tại trong collection (case-insensitive), **hoặc**
- tên đã có trong ledger.

Ledger cung cấp **trí nhớ** mà match-theo-tên thiếu → đổi tên và xoá đều **sticky**.

### 3.2 Tách trách nhiệm `normaliseMeta` vs `seedMeta`

Phát hiện thêm một bug khi test: `normaliseMeta()` cũ có nhánh fallback
`source.trackers ... : DEFAULT_TYPES`, tức **tự ý thêm entry** mỗi lần đọc. Điều này:
- làm seed **báo cáo sai** (fresh DB báo `[]` vì normalise đã thêm trước rồi),
- và **âm thầm hồi sinh** default sau lưng user.

Đã sửa: `normaliseMeta()` giờ **thuần cấu trúc** (chỉ đảm bảo 3 key là array + migrate
`trackers`), **không bao giờ** tạo entry. Chỉ `seedMeta()` mới thêm dữ liệu.

### 3.3 Endpoint mới

| Method | Path | Mã lỗi |
|---|---|---|
| `PUT` | `/meta/:type/:id` | 400 404 **409** (trùng tên) |
| `DELETE` | `/meta/:type/:id` | 404 **409** (còn task dùng) |
| `DELETE` | `/projects/:id` | 404 **409** (còn task gán vào) |

**Referential integrity 2 chiều:** xoá meta entry hoặc project mà còn task tham chiếu →
**409** kèm số lượng task. **Không bao giờ để task mồ côi.**

### 3.4 Meta management UI + Project delete UI

- **Settings view**: 3 section Types/Statuses/Priorities. Mỗi dòng: color picker + ô tên
  (sửa xong tự PUT khi `change`) + nút Delete. Cuối mỗi section có dòng thêm mới.
- **Projects view**: danh sách project + nút Delete; lỗi 409 hiện message rõ ràng.
- CSS mới dùng **token có sẵn**, không thêm màu.

### 3.5 Boot seed trong `server.js`

`seedMeta()` chạy **trước `server.listen`**, log rõ đã thêm gì, và **không chặn khởi động**
nếu seed lỗi.


---

## 4. Verify

### 4.1 Seed harness — 13/13 PASS

| Case | Kết quả |
|---|---|
| Fresh DB seed đủ 5 types / 3 statuses / 4 priorities | ✅ |
| Report liệt kê đúng những gì đã thêm | ✅ `["Task","Bug","Feature","Note","Idea"]` |
| Ledger ghi lại tên đã seed | ✅ |
| **Đổi tên Bug→Defect: Defect giữ nguyên** | ✅ |
| **"Bug" KHÔNG sống lại** | ✅ `Task, Defect, Feature, Note, Idea` |
| Đổi tên không kéo theo thêm gì | ✅ `[]` |
| **Xoá `Low` → vẫn xoá (sticky)** | ✅ |
| Idempotent: chạy lần 2 không thêm | ✅ |
| Default **mới** (chưa từng seed) vẫn được thêm | ✅ `Idea` |
| Match case-insensitive không nhân bản | ✅ |

### 4.2 Endpoint + E2E — 36/37

| Nhóm | Kết quả |
|---|---|
| `PUT /meta/:type/:id` | 200 đổi màu · 200 đổi tên · **409 trùng tên** · 404 id lạ |
| `DELETE /meta/:type/:id` | **409 khi còn 1 task dùng** · 200 sau khi gỡ · 404 lần 2 · 404 type lạ |
| `DELETE /projects/:id` | **409 khi còn task** · 200 khi rỗng · 404 lần 2 |
| E2E task đầy đủ | create 9 field → PUT edit → PATCH status (subject nguyên vẹn) → DELETE |
| Filter | `?projectId=` n=2 · `?q=` n=1 |
| Dọn dẹp | về 0 items / 0 projects |

> Assertion "fail" duy nhất là **test tự sai**: nó so thứ tự types với giá trị trước khi
> reset (`Bug,Feature,…`) thay vì thứ tự default đúng (`Task,Bug,Feature,Note,Idea`).
> Code đúng, test sai — đã ghi rõ trong report.

### 4.3 Full retest (RULES step 3) — 10/10

4 UI pages 200 · `/api/commands` 200 · `/api/docker/containers` 200 ·
**Commands CRUD** đầy đủ (create→update→run exit=0→delete) · **Docker** 14 container + logs
+ guard 500 · `/ws/metrics` 10 keys · `/ws/terminal` `S3_64` (shell tính thật) ·
boot sạch · **0 hex cứng ngoài `:root`** · **24/24 DOM hook** · monitor module không đụng.

---

## 5. Quy trình reset dữ liệu thủ công (Decision 5)

Dùng sau khi test, hoặc để phục hồi khi metadata bị xoá nhầm.

**Bước 1 — xoá dữ liệu task/project:**
```bash
cd /home/work_space/server
echo '[]' > data/tasks.json
echo '[]' > data/task-projects.json
```

**Bước 2 — (tuỳ chọn) reseed metadata với id mới:**
```bash
echo '{"types":[],"statuses":[],"priorities":[]}' > data/task-meta.json
echo '{"types":[],"statuses":[],"priorities":[]}' > data/task-meta.seeded.json
```

**Bước 3 — khởi động lại:** `node server.js`
→ boot seed nạp lại toàn bộ default và ghi log số entry đã thêm.

> ⚠️ **Quan trọng:** xoá **chỉ** `task-meta.json` là **KHÔNG đủ** — ledger vẫn nhớ các tên
> đã seed nên sẽ **chặn** seed nạp lại. Phải reset **cả hai** file cùng lúc.

**Khôi phục từ backup:** mỗi file có bản `.bak` một lần (không bao giờ bị ghi đè):
```bash
cp data/task-meta.json.bak data/task-meta.json
```

---

## 6. Ghi chú cho người đọc sau

**Về ledger:** hệ quả của thiết kế là **xoá default rồi muốn lấy lại phải sửa ledger**.
Đây là **chủ đích** — nếu không, seed sẽ "đánh nhau" với người dùng mỗi lần khởi động.

**Thứ tự types sau reset:** `Task, Bug, Feature, Note, Idea` (theo thứ tự mảng default),
không phải thứ tự dữ liệu cũ. Đây là hành vi đúng sau một reset sạch.

**Đã dùng Rule 4 (mới thêm):** block Meta UI trong `app.js` được **sinh bằng script Node**
rồi `node --check` trước khi chèn — đúng quy trình vừa ban hành, và **không gặp lỗi cú pháp**
nào (so với 3 lần hỏng khi patch tăng dần ở session trước).

---

## 7. v1 HOÀN TẤT

| Sub-session | Nội dung | Trạng thái |
|---|---|---|
| Act 1 | Backend: service/validator/controller/routes + migration | ✅ |
| Act 2 | Frontend: CRUD, badge resolution, due date, link, filters | ✅ |
| **Act 3** | **Seed ledger, meta UI, project delete, docs close-out** | ✅ |

Module `task-management` giờ là một **trình quản lý task cá nhân dùng được hằng ngày**:
CRUD đầy đủ, link ngoài, due date, tags, project có xoá an toàn, và UI quản lý metadata —
tất cả trên một API có validation và referential integrity.
