# Task-Management v1 — Refactor Plan (Redmine-inspired, Simplified for Personal Use)

> **Status: PLAN ONLY.** No code written, no file edited, no data file touched, no endpoint
> renamed, no source file created. This document is the input for the Act phase.

**Module:** `task-management`
**Goal:** A personal, daily-pleasant task manager modeled on Redmine but deliberately
simplified.
**Scope:** `src/modules/task-management/**`, `public/task-management/**`, `data/task-*.json`,
`docs/modules/task-management.md`

---

## 1. Audit — Current State

### 1.1 File inventory

| File | Lines | Status |
|---|---|---|
| `src/modules/task-management/routes.js` | 34 | **ACTIVE** — all 6 endpoints, flat |
| `src/modules/task-management/controllers/task.controller.js` | 111 | **DEAD** — nothing requires it |
| `src/modules/task-management/services/task.service.js` | 61 | **DEAD** — only reachable via the dead controller |
| `public/task-management/index.html` | 243 | ACTIVE — glassmorphism (S2) |
| `public/task-management/app.js` | 31 | ACTIVE — 1 fetch call |
| `data/tasks.json` | 1 | `[]` — **empty** |
| `data/task-projects.json` | 1 | `[]` — **empty** |
| `data/task-meta.json` | 15 | 2 trackers, 2 priorities, 3 statuses |

### 1.2 Endpoints currently exposed (all under `/api/tasks`)

| Method | Path | Implementation | Notes |
|---|---|---|---|
| GET | `/meta` | `routes.js:9` | Returns `task-meta.json` verbatim |
| GET | `/projects` | `routes.js:10` | Returns `task-projects.json` verbatim |
| GET | `/items` | `routes.js:11` | Returns `tasks.json` verbatim |
| POST | `/items` | `routes.js:13-19` | `{ ...req.body, id: Date.now(), createdAt }` — **no validation** |
| PUT | `/items/:id` | `routes.js:21-26` | Blind merge; loose `==`; **no `updatedAt`** |
| DELETE | `/items/:id` | `routes.js:28-33` | Filter; loose `!=`; always `{success:true}` |

**Not exposed but implemented in the DEAD controller** (a whole richer API nobody can reach):

| Method | Path | Controller fn |
|---|---|---|
| GET | `/projects` | `getProjects` |
| POST | `/projects` | `createProject` — validates `name` |
| GET | `/meta` | `getMeta` |
| POST | `/meta/:type` | `addMetaItem` — validates, 404 on bad type, 409 on dup id |
| GET | `/items` | `getItems` — **supports `?projectId=` filter** |
| POST | `/items` | `createItem` — validates `subject`, parses CSV `tags`, **has a `link` field** |
| PUT | `/items/:id` | `updateItem` — 404 handling, `updatedAt`, per-field merge |
| DELETE | `/items/:id` | `deleteItem` — 404 handling |

### 1.3 DOM hooks in use by `app.js` (must not break)

| Hook | Kind | Used at |
|---|---|---|
| `.nav-item` | class | L1, L3 — click → switch view |
| `.view-section` | class | L4 — active toggling |
| `item.dataset.target` | data attr | L6 — target view id |
| `top-title` | id | L7 |
| `task-modal` | id | L11 — `style.display` toggled |
| `btn-open-modal` | id | L12 |
| `btn-close-modal` | id | L13 |
| `btn-cancel-modal` | id | L14 |
| `task-tbody` | id | L19 — row render target |
| `.badge` | class | L25, L26 — **generated in JS template** |
| `.action-btn` | class | L28 — **generated in JS template** |

**Nav `data-target` values:** `view-dashboard`, `view-projects`, `view-tasks`, `view-settings`.

**Existing form field ids (index.html):** `task-form`, `task-subject`, `task-project`,
`task-tracker`, `task-priority`, `task-status`, `task-tags`.

**Existing table headers:** Subject · Project · Tracker · Priority · Due Date · Actions.

### 1.4 🔴 Critical finding: the dead service has a hardcoded absolute path

```js
// services/task.service.js:4
const DATA_DIR = '/home/temp/test_opencode/data';
```

This path is a **leftover from a different machine**. It does **not** exist here. If the dead
pair were simply wired back in as-is, **every read and write would target a nonexistent
directory** — and `ensureTasksFile()` would happily try to create files there. This is the
single most dangerous element of the revival, and it is why the service **cannot** be revived
verbatim. It must be rewritten to use the same three-level relative path the live routes use.

The dead pair is also **inconsistent with itself**: the controller matches ids with strict
`===`, but the live routes use loose `==`. A stored `Date.now()` **integer** id created by the
live route would **never** match a `:id` **string** from the URL under strict comparison. So
the dead controller would appear to "lose" every task the live route created.

### 1.5 Other observed defects

| # | Defect | Where |
|---|---|---|
| 1 | `Date.now()` id collision within one millisecond | `routes.js:15` |
| 2 | No `updatedAt` on update | `routes.js:23` |
| 3 | No validation anywhere | `routes.js:13-33` |
| 4 | No `try`/`catch` — I/O error = unhandled rejection, not a JSON error | all handlers |
| 5 | Writes are non-atomic — a crash mid-write truncates the file | `saveData` |
| 6 | No `?projectId` filter exposed (exists in dead controller only) | `routes.js:11` |
| 7 | `tags` are CSV strings in the controller, but an array in the mock seed | both |
| 8 | `link` field referenced by dead controller but absent from UI and live route | — |

### 1.6 ✅ Enormous de-risking discovery

**`data/tasks.json` and `data/task-projects.json` are both empty (`[]`).** Only
`data/task-meta.json` holds content (7 records). This means **there is no real user data to
preserve**, and the migration described in §5 is ~zero risk. This is the ideal moment to
change the schema — it will never be this cheap again.

---

## 2. Proposed v1 Data Model

### 2.1 Concept mapping (your Redmine table, made concrete)

| Redmine concept | Decision | v1 field | Notes |
|---|---|---|---|
| Project | **Keep** | `projectId` | Lightweight container |
| Tracker | **Keep** | `typeId` | **Renamed.** "Type": task / bug / feature / note |
| Status | **Keep** | `statusId` | Workflow-lite: todo / doing / done |
| Priority | **Keep** | `priorityId` | low / normal / high |
| Assignee | **DROP** | — | Single-user; implicit "me" |
| Due date | **Keep** | `dueDate` | Optional, `YYYY-MM-DD` |
| Tags | **Keep** | `tags` | **Array of strings** (not CSV) |
| Subtasks | **Defer** | — | v2 |
| Relations | **DROP** | — | Replaced by `link` |
| Watchers / Journals | **DROP** | — | — |
| Custom fields | **DROP** | — | — |
| URL link | **ADD** | `link` | One per task in v1 |

> **Rename decision — `trackerId` → `typeId`.** Your table calls the personal design "Type".
> Renaming is the honest move but is a **breaking schema change**. Since the store is empty
> (§1.6), the cost is zero. **Recommendation: rename.** Keeping `trackerId` is defensible, but
> then the UI label reads "Type" while the field reads `tracker` — future confusion.

### 2.2 `data/tasks.json` — array of task objects

```jsonc
[
  {
    "id":          "task_x8f3k2p",              // string, required, server-generated, unique
    "subject":     "Fix login redirect",        // string, required, 1..200 chars
    "description": "…",                         // string, optional, default "", max 10000
    "link":        "https://github.com/...",    // string, optional, default "", http(s) only
    "projectId":   "p1726412345678",            // string, optional, default "", must exist if set
    "typeId":      1,                           // number, optional, default 1 (Task)
    "statusId":    1,                           // number, optional, default 1 (To Do)
    "priorityId":  2,                           // number, optional, default 2 (Normal)
    "dueDate":     "2026-09-30",                // string, optional, default "", YYYY-MM-DD
    "tags":        ["ui", "urgent"],            // array<string>, optional, default []
    "createdAt":   "2026-09-16T12:00:00.000Z",  // string, required, ISO-8601, server-set
    "updatedAt":   "2026-09-16T12:00:00.000Z"   // string, required, ISO-8601, server-set
  }
]
```

**Changes vs today's shape:**

| Field | Change | Reason |
|---|---|---|
| `id` | `Date.now()` integer → `task_<base36>` string | Kills the ms-collision defect (§1.5 #1) |
| `trackerId` | → `typeId` | Matches the "Type" mental model |
| `link` | **ADDED** (existed only in dead code) | Your headline feature |
| `tags` | CSV string → real array | Removes split/join ambiguity (§1.5 #7) |
| `updatedAt` | **now written on update** (was never written) | Enables "recently changed" sorting |
| `subject`, `description`, `projectId`, `statusId`, `priorityId`, `dueDate` | kept | — |

### 2.3 `data/task-projects.json` — array of project objects

```jsonc
[
  {
    "id":          "p1726412345678",          // string, required, server-generated
    "name":        "Homelab",                 // string, required, 1..100 chars
    "description": "…",                       // string, optional, default ""
    "color":       "#4db8ff",                 // string, optional, default accent cyan
    "createdAt":   "2026-09-16T12:00:00.000Z" // string, required
  }
]
```

Matches the dead controller's `createProject` shape, plus `color` for the glass UI.

### 2.4 `data/task-meta.json` — object of three collections

```jsonc
{
  "types": [                       // renamed from "trackers"
    { "id": 1, "name": "Task",    "color": "#4db8ff" },
    { "id": 2, "name": "Bug",     "color": "#f43f5e" },
    { "id": 3, "name": "Feature", "color": "#00ceb9" },
    { "id": 4, "name": "Note",    "color": "#8b9098" }
  ],
  "statuses": [
    { "id": 1, "name": "To Do",  "color": "#8b9098", "order": 1 },
    { "id": 2, "name": "Doing",  "color": "#4db8ff", "order": 2 },
    { "id": 3, "name": "Done",   "color": "#2ecc71", "order": 3 }
  ],
  "priorities": [
    { "id": 1, "name": "Low",    "color": "#8b9098", "order": 1 },
    { "id": 2, "name": "Normal", "color": "#b8bcc4", "order": 2 },
    { "id": 3, "name": "High",   "color": "#f43f5e", "order": 3 }
  ]
}
```

**Changes:** `trackers` → `types` (rename); colours moved onto glassmorphism tokens; `order`
added so the UI sorts deterministically without hardcoding; priorities expanded 2 → 3 per your
low/normal/high table.

### 2.5 Field-level validation contract

| Field | Required | Type | Rule on failure |
|---|---|---|---|
| `subject` | **yes** | string | trim; empty → `400 {error}` |
| `description` | no | string | coerce to `""` |
| `link` | no | string | if non-empty must parse as `http:`/`https:` → else `400` |
| `projectId` | no | string | if non-empty must match a known project id → else `400` |
| `typeId` | no | number | if set must exist in `meta.types` → else `400` |
| `statusId` | no | number | if set must exist in `meta.statuses` → else `400` |
| `priorityId` | no | number | if set must exist in `meta.priorities` → else `400` |
| `dueDate` | no | string | if set must match `/^\d{4}-\d{2}-\d{2}$/` and be a real calendar date → else `400` |
| `tags` | no | string \| array | string → split on `,`, trim each, drop empties, dedupe |

---

## 3. Proposed v1 API Surface

### 3.1 Endpoint decisions

| Method | Path | Decision | Change |
|---|---|---|---|
| GET | `/api/tasks/meta` | **KEEP** | Now returns `types`/`statuses`/`priorities` |
| GET | `/api/tasks/projects` | **KEEP** | — |
| POST | `/api/tasks/projects` | **ADD** | Was dead code; now wired |
| GET | `/api/tasks/items` | **KEEP** | **Gains `?projectId=` and `?statusId=` and `?q=` filters** |
| GET | `/api/tasks/items/:id` | **ADD** | Single-item fetch for the edit modal |
| POST | `/api/tasks/items` | **KEEP** | Now validated; accepts `link` |
| PUT | `/api/tasks/items/:id` | **KEEP** | Now validated; writes `updatedAt`; **404 if missing** |
| PATCH | `/api/tasks/items/:id` | **ADD** *(optional)* | Partial update — status drag-and-drop |
| DELETE | `/api/tasks/items/:id` | **KEEP** | **404 if missing** (was always `{success:true}`) |
| POST | `/api/tasks/meta/:type` | **ADD** | Was dead code; lets the user add a Type/Status/Priority |

**Dropped:** none. Every existing endpoint survives, so `app.js` keeps working unchanged.

> **⚠️ Compatibility note on `:id`.** The live routes match with loose `==`, which is what
> currently makes integer ids work against string URL params. v1 moves ids to **strings**
> (`task_…`), so `==` and `===` become equivalent. To keep the surface predictable and avoid
> the trap the dead controller fell into, v1 uses **strict `===` everywhere** and a shared
> `findIndex` helper. This is safe **only because the store is empty** (§1.6).

### 3.2 Request / response shapes

**`POST /api/tasks/items`**
```jsonc
// Request
{ "subject": "Fix redirect", "link": "https://github.com/x/y/pull/12",
  "projectId": "p1726412345678", "typeId": 2, "statusId": 1, "priorityId": 3,
  "dueDate": "2026-09-30", "tags": "ui, urgent", "description": "…" }

// 201 Response — the created task, fully materialised
{ "id": "task_x8f3k2p", "subject": "Fix redirect", "description": "",
  "link": "https://github.com/x/y/pull/12", "projectId": "p1726412345678",
  "typeId": 2, "statusId": 1, "priorityId": 3, "dueDate": "2026-09-30",
  "tags": ["ui","urgent"], "createdAt": "…", "updatedAt": "…" }

// 400 Response
{ "error": "subject is required" }
```

**`PUT /api/tasks/items/:id`** — full-ish merge. Server-owned fields (`id`, `createdAt`)
ignored; `updatedAt` always rewritten. **`200`** → updated task · **`404`** → `{error:"Task not found"}`.

**`DELETE /api/tasks/items/:id`** — **`200`** → `{success:true}` · **`404`** if no match.

**`GET /api/tasks/items` query params** — `projectId`, `statusId`, `q` (case-insensitive
substring on `subject`). All optional, freely combinable. Absent → return everything.

**Error contract (uniform):** every failure returns JSON `{ "error": "<message>" }` with a
correct status. Implementation wraps handlers in `try`/`catch`, so an I/O fault becomes a
`500 {error}` rather than an unhandled rejection (§1.5 #4).

---

## 4. Proposed File Layout

Layering follows BOOTSTRAP §3.3: `routes → controllers → services`. HTTP never enters a
service; filesystem I/O never enters a route.

```
src/modules/task-management/
├── routes.js                    ~45 lines
│     Express Router only. Declares the 10 routes and binds them to controller fns.
│     Contains NO fs, NO path, NO business logic. Replaces the current 34-line flat file.
│
├── controllers/task.controller.js   ~180 lines   (REVIVED, not left dead)
│     HTTP boundary. Parses req (params/query/body), calls the service, shapes the HTTP
│     response and status codes. Owns validation. Owns try/catch → 400/404/409/500.
│     Contains NO fs.
│
├── services/task.service.js         ~120 lines   (REVIVED, path BUG FIXED)
│     Data access only. Owns every fs.promises read/write and the DATA_DIR constant.
│     Exports readTasks/writeTasks/readProjects/writeProjects/readMeta/writeMeta/
│     generateTaskId/generateProjectId.
│     MUST use path.join(__dirname,'../../../data',file) — the three-level hop.
│     The hardcoded '/home/temp/test_opencode/data' is DELETED.
│
└── validators/task.validator.js     ~90 lines    (NEW)
      Pure functions: validateTaskInput(body, meta), validateProjectInput(body).
      Returns { ok:true, value } or { ok:false, error }. No I/O, trivially unit-testable.
```

**Why a separate `validators/` file.** Validation needs `meta` (to check `typeId` exists),
so it cannot live inside the service without the service doing two jobs. A pure validator is
the cleanest seam and satisfies the layering rule.

> **On the "do not leave them orphaned" constraint:** the two dead files are **revived, not
> deleted** — but the service is a **rewrite**, not a resurrection, because its hardcoded path
> makes it actively dangerous (§1.4). The controller is extended with validation and 404
> handling. Result: **nothing orphaned**, and `server.js`'s `require('./src/modules/task-management/routes')`
> keeps working unchanged.

| `id`, `createdAt`, `updatedAt` | server-only | — | **silently ignored if present in `req.body`** |

---

## 5. Migration Strategy & Rollback Plan

### 5.1 The situation is unusually favourable

| File | Current content | Migration need |
|---|---|---|
| `data/tasks.json` | `[]` | **None** — nothing to convert |
| `data/task-projects.json` | `[]` | **None** |
| `data/task-meta.json` | 7 records | **Small** — needs `trackers`→`types` key rename + colours/order |

### 5.2 Recommended approach: **lazy normalization on read**, with a one-shot backup

Rather than a separate migration script (forbidden — "no new source files"), normalization
lives **inside `services/task.service.js`** and runs on first read:

1. **On module load**, before any read: write a sibling backup of each data file as
   `<name>.json.bak` **if and only if** a backup does not already exist. This is the rollback artifact.
2. **`readMeta()` normalizes in memory**, then persists once if anything changed:
   - `trackers` present and `types` absent → copy to `types`, **keep `trackers` for one release**.
   - any entry missing `color` → fill from a token default.
   - any entry missing `order` → assign by array index.
   - missing `priorities`/`statuses` keys → seed from the v1 defaults in §2.4.
3. **`readTasks()` normalizes each record**: `trackerId`→`typeId`; `tags` string→array;
   missing `link`/`description`/`dueDate`→`""`; missing `updatedAt`→mirror `createdAt`.
   Because the file is `[]`, this loop is a **no-op today** and exists purely as insurance.
4. Normalization is **idempotent** — running it twice changes nothing the second time.

### 5.3 What happens if `data/tasks.json` already has entries?

Covered by 5.2 step 3. Every legacy field is either kept, renamed with a fallback, or
defaulted. **No record can be lost**, because the migration only ever *adds* fields and
*renames* one key while preserving the original under the old name for one release.

### 5.4 Rollback plan

| Failure | Rollback |
|---|---|
| Normalization writes bad data | Restore `<name>.json.bak` (created in step 1) — a single `cp` |
| App fails to start | Revert `routes.js` to the 34-line flat version; data files remain valid JSON |
| Meta rename breaks the UI | `types` is additive and the old `trackers` key is retained, so a frontend still reading `trackers` keeps working |

**Golden rule:** the migration **never deletes a key in the same release that renames it.**

### 5.5 Explicitly rejected alternatives

- **Separate `migrate.js` script** — forbidden (new source file), and unnecessary given an empty store.
- **Destructive in-place rewrite of `task-meta.json`** — violates "existing data files must not be corrupted".
- **Per-file version envelopes** — over-engineering for a single-user app.



---

## 6. Proposed UI Changes

### 6.1 Form fields (current modal has 6 inputs)

| Field | Today | v1 | Change |
|---|---|---|---|
| Subject | ✅ `task-subject` | ✅ keep | — |
| Project | ✅ `task-project` | ✅ keep, populated from `/projects` | now actually populated |
| Type | ✅ `task-tracker` | ✅ keep **id**, relabel "Type", populate from `meta.types` | label + data only |
| Priority | ✅ `task-priority` | ✅ keep, populate from `meta.priorities` | now 3 options |
| Status | ✅ `task-status` | ✅ keep, populate from `meta.statuses` | — |
| Tags | ✅ `task-tags` | ✅ keep (CSV input → array on submit) | — |
| **Link (URL)** | ❌ | ➕ **ADD `task-link`, `type="url"`** | **the headline feature** |
| **Due date** | ❌ *(renders in the table, but has NO input!)* | ➕ **ADD `task-due`, `type="date"`** | fixes a real gap |
| Description | ❌ | ➕ ADD `task-description`, textarea | — |

> **Discovered gap:** the table renders a **Due Date** column but the modal has **no due-date
> input**, so that column can never be filled. v1 fixes this.

### 6.2 Table / board changes

**Keep all 6 existing columns** and add **Link** (small 🔗 anchor, `target="_blank"`) and
**Tags**. Final order: Subject · Project · Type · Status · Priority · Due · Tags · Link · Actions.

**Fix the render bug in `app.js`:** it currently prints raw ids (`${task.trackerId}` → "2")
inside badges. v1 resolves ids → names/colours via the meta map, so badges read "Bug" /
"High" in the correct glass colour.

**Add filters** to the existing filter bar: status pills (All / To Do / Doing / Done) and a
project select. Both map to the new query params — **server-side filtering**, keeping the
render loop simple.

**Empty state:** `data/tasks.json` is empty, so the board currently renders a bare table. Add
a friendly "No tasks yet — create one" row. This is the first thing a new user sees and is
worth doing now that the API actually works.

### 6.3 Glassmorphism consistency (S2 tokens)

All new UI uses **existing S2 tokens only** — no new colours:
`--bg-glass-1/2/3`, `--border-glass`, `--shadow-glass`, `--accent-cyan*`, `--accent-teal*`,
`--text-primary/secondary/muted`, `--radius-md/lg/xl`.

Badge colours come from `meta` (`color` field), so a user-added Type/Status/Priority picks up
its own colour with **no CSS change**.

**No `:root` block changes** are required — this is pure composition of existing tokens.

### 6.4 DOM hook preservation contract

**Nothing in §1.3 may be renamed.** All 11 hooks stay verbatim. New elements are
**additions only**, using new ids (`task-link`, `task-due`, `task-description`). The `app.js`
modal contract (`style.display = 'flex'|'none'`) is preserved — no `visibility`-only toggling.

---

## 7. Proposed Sub-Session Split

| Sub | Scope | Files | Verifiable by |
|---|---|---|---|
| **T1** | **Service layer + schema + migration** | `services/task.service.js` (rewrite), `data/task-meta.json` (normalized) | Node one-liner: read each file through the service; assert `.bak` exists; assert `types` key present; assert a second run is idempotent |
| **T2** | **Validators + controllers + routes** | `validators/task.validator.js` (new), `controllers/task.controller.js` (revive), `routes.js` (rewrite to ~45 lines) | `curl` every endpoint incl. **negative cases**: no subject → 400, bad URL → 400, unknown `typeId` → 400, missing id → 404 |
| **T3** | **UI form + table + filters** | `public/task-management/index.html`, `public/task-management/app.js` | `curl` `/` and the page; assert all 11 DOM hooks resolve; create/edit/delete through the modal |
| **T4** | **Docs + final retest** | `docs/modules/task-management.md` (Rule 2) | Full RULES-step-3 retest: `/api/*`, `/ws/metrics`, `/ws/terminal`, Docker CRUD, Commands CRUD, UI |

**Critical sequencing note:** T1 alone leaves `routes.js` calling the old `getData` helpers, so
the module would be **briefly broken** between T1 and T2. Therefore:

> **Revised recommendation:** land **T1+T2 together as one Act session** ("backend"), then
> **T3** ("frontend"), then **T4** ("docs + retest"). **Three Act sessions total.** Splitting
> the backend creates a window where the module is non-functional.


---

## 8. Risks

### 8.1 Data corruption during migration — **LOW**
The store is empty. Mitigations: `.bak` backup before first write; additive-only migration;
never delete a renamed key in the same release; idempotent normalization (§5.2).

### 8.2 Broken DOM hooks if class names change — **MEDIUM**
`app.js` binds to `.nav-item`, `.view-section`, `item.dataset.target`, `top-title`,
`task-modal`, `btn-open-modal`, `btn-close-modal`, `btn-cancel-modal`, `task-tbody`, and
**generates** `.badge` and `.action-btn` inside a template string.
Mitigation: hook preservation contract (§6.4); additions only; a post-change grep asserting
all 11 hooks still resolve.

### 8.3 Regression in the newly-fixed API path — **HIGH if careless, LOW if disciplined**
The `'../../../data'` three-level hop was fixed in a prior session and is load-bearing
(the module returned HTTP 500 on every endpoint before that fix). The dead service contains a
**hardcoded `/home/temp/test_opencode/data` path** that would silently break everything if
revived verbatim (§1.4).
Mitigations: delete that constant; one shared `DATA_DIR` in the service; assert the resolved
path exists at startup; add an explicit check that **no file references `src/data/`**.

### 8.4 Strict-vs-loose id matching — **MEDIUM**
Moving to `===` is safe **only because the store is empty** (§1.6). The dead controller
already used `===` against integer ids, which is why it would have "lost" every task the live
route created (§1.4). Mitigation: §5.2 step 3 coerces legacy ids to strings, so no integer id
can persist.

### 8.5 Non-atomic writes — **MEDIUM (pre-existing)**
`writeFile` truncates then writes; a crash mid-write corrupts the file. Mitigation (cheap, no
new deps): write to `<file>.tmp`, then `fs.rename` over the target — atomic on POSIX.
**Recommend including this in the backend session.**

### 8.6 Concurrent writes — **LOW for single user**
No locking exists. Acceptable for personal use; noted rather than fixed. If it ever matters, a
per-file in-process promise queue suffices — still no dependencies.

### 8.7 Scope creep from the model table — **MEDIUM**
"Subtasks: defer" and "no relations" are explicit, but an empty store makes expansion
tempting. Mitigation: v1 accepts **exactly** the fields in §2.2. Anything else is v2.

### 8.8 `meta` mutation — **LOW**
`POST /meta/:type` lets the user add Types/Statuses/Priorities. Guard: `:type` must be
whitelisted to `types|statuses|priorities` to prevent prototype pollution (`__proto__`) or
arbitrary key creation. The dead controller already does this — **preserve that check**.

---

## 9. Open Questions for the Act Phase

1. **Rename `trackerId` → `typeId`?** Recommended yes (store is empty). Confirm.
2. **Add `PATCH` for status drag-and-drop**, or keep `PUT` only for v1?
3. **Atomic writes** (`tmp` + `rename`) — include in v1, or defer?
4. **Retain `trackers` key alongside `types`** for one release, or rename outright (safe given empty store)?
5. **Server-side filters** (`?statusId=`, `?projectId=`, `?q=`) in v1, or client-side only?
6. **Confirm the three-Act-session split** (backend → frontend → docs+retest).

