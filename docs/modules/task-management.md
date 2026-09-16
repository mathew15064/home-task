# Task Management Module Specification (`task-management.md`)

## 1. Module Overview
The `task-management` module provides a personal, Redmine-inspired task tracking board
served as part of the Task Manager Modularized Dashboard. It exposes a JSON REST API for
task items and metadata (types / statuses / priorities), and renders a glassmorphism
single-page board at `/task-management/index.html`.

It is **modeled on Redmine but deliberately simplified** for single-user personal use:
no watchers, no journals, no custom fields, no assignee, no cross-project relations.
Instead, **every task can carry one external URL link**, which replaces Redmine's
relation graph, and **tags are the grouping mechanism**.

> **The `Project` entity was removed entirely.** A second container for a single user was
> pure overhead, tags already existed, and a smaller mental model is faster to use daily.
> There is no project store, no `projectId` field on a task, and no project endpoints.
> Grouping and "which of these belong together?" are expressed with the free-form
> `tags` array.

## 2. System Architecture

### 2.1 Layering

The module follows the project standard: `routes → controllers → services`.

```
src/modules/task-management/
├── routes.js                       route table only — no fs, no logic
├── controllers/task.controller.js  HTTP boundary — status codes, no fs
├── services/task.service.js        ALL filesystem I/O + normalisation
└── validators/task.validator.js    pure validation — no I/O
```

The boundary is verifiable by inspection: `routes.js` and `task.controller.js` contain
**no** `fs` or `path` imports. Only `task.service.js` touches the filesystem.

### 2.2 Runtime
Node.js with `node:fs/promises` for JSON persistence. Express `Router`, mounted by
`server.js` at the prefix `/api/tasks`. No database, no new dependencies.

### 2.3 Frontend (`public/task-management/`)
- `index.html` — the board: sidebar navigation, filter bar, 8-column task table, task modal,
  and a Settings view for metadata management.
- `app.js` — vanilla JS. Full CRUD against the API below, plus meta management.

**Frontend feature set:**
- Task table with resolved badges (type / priority names + colours), inline status dropdown
  wired to `PATCH`, tags, due date with a calm overdue tint, and a 🔗 link column.
- Modal create (`POST`) and full edit (`PUT`) covering subject, description, link,
  type, status, priority, due date and tags.
- Server-side filtering by status pill, tag input and debounced text search.
- Tag filter: a free-text `#filter-tag` input wired to a `<datalist id="tag-list">` of
  distinct tag suggestions, debounced 220 ms like the search box. The suggestion set is
  harvested **additively** from every fetched task list and never pruned, so the list
  cannot collapse while a tag filter is active; a stale suggestion is harmless because the
  input is free text.
- Settings view: Types / Statuses / Priorities sections with an editable name, a colour
  picker, a delete button, and an add-new row per section.
- All interpolated user content is escaped before entering `innerHTML`.

## 3. Data Model

### 3.1 `data/tasks.json` — array of task objects

| Field | Type | Required | Default | Notes |
|---|---|---|---|---|
| `id` | string | yes | server | `task_<base36>`, collision-checked |
| `subject` | string | **yes** | — | trimmed, 1..200 chars |
| `description` | string | no | `""` | max 10000 chars |
| `link` | string | no | `""` | must be valid `http(s)` when non-empty |
| `typeId` | number | no | `1` | must exist in `meta.types` |
| `statusId` | number | no | `1` | must exist in `meta.statuses` |
| `priorityId` | number | no | `2` | must exist in `meta.priorities` |
| `dueDate` | string | no | `""` | `YYYY-MM-DD`, a real calendar date |
| `tags` | string[] | no | `[]` | CSV input split, trimmed, de-duplicated |
| `createdAt` | string | yes | server | ISO-8601 |
| `updatedAt` | string | yes | server | ISO-8601, rewritten on PUT/PATCH |

`id`, `createdAt` and `updatedAt` are **server-owned**: if a client sends them they are
silently ignored rather than rejected.

### 3.2 Grouping — tags, not projects

There is **no** project file and no project field on a task. `data/task-projects.json` was
deleted together with the entity; `data/task-projects.json.bak` is retained as the one-shot
rollback artifact (§6). A task groups itself by carrying tags:

```jsonc
{ "tags": ["dashboard", "urgent"] }
```

Tags are free-form strings, normalised on write: a CSV input is split, each value trimmed,
blanks dropped, and duplicates removed with order preserved. The tag filter is an exact,
case-insensitive match against **one** entry of the array (§4).

### 3.3 `data/task-meta.json` — three collections

```jsonc
{
  "types":      [ { "id": 1, "name": "Task", "color": "#4db8ff", "order": 1 } ],
  "statuses":   [ { "id": 1, "name": "To Do", "color": "#8b9098", "order": 1 } ],
  "priorities": [ { "id": 2, "name": "Normal", "color": "#b8bcc4", "order": 2 } ]
}
```

Every entry carries `color` (for the glass UI) and `order` (deterministic sorting).
A missing `color` is filled with `#8b9098`; a missing `order` is assigned by array index.

### 3.4 Concept mapping (Redmine → personal)

| Redmine | Decision | v1 field |
|---|---|---|
| Project | **Removed** | replaced by `tags` — no container, no `projectId` |
| Tracker | Keep, **renamed** | `typeId` |
| Status | Keep | `statusId` (todo / doing / done) |
| Priority | Keep | `priorityId` (low / normal / high) |
| Due date | Keep | `dueDate` |
| Tags | Keep | `tags` (array, not CSV) |
| URL link | **Added** | `link` |
| Assignee | Dropped | single-user, implicit "me" |
| Relations | Dropped | replaced by `link` |
| Watchers / Journals / Custom fields | Dropped | — |
| Subtasks | Deferred | v2 |

## 4. Endpoints & Protocols

All routes are mounted at the prefix `/api/tasks`. There are **ten** endpoints.

| Method | Path | Success | Errors | Notes |
|---|---|---|---|---|
| `GET` | `/meta` | `200` | — | `types` / `statuses` / `priorities` |
| `POST` | `/meta/:type` | `201` | `400` `404` `409` | `:type` whitelisted to the three collections |
| `PUT` | `/meta/:type/:id` | `200` | `400` `404` `409` | update `name` and/or `color` only |
| `DELETE` | `/meta/:type/:id` | `200` | `404` `409` | **409 while any task still references it** |
| `GET` | `/items` | `200` | — | supports `?tag=` `?statusId=` `?q=` |
| `GET` | `/items/:id` | `200` | `404` | single item for the edit modal |
| `POST` | `/items` | `201` | `400` | `subject` required |
| `PUT` | `/items/:id` | `200` | `400` `404` | merge; `subject` required |
| `PATCH` | `/items/:id` | `200` | `400` `404` | partial; `subject` optional |
| `DELETE` | `/items/:id` | `200` | `404` | `{ success: true }` |

**Referential integrity.** A metadata entry that is still referenced returns **409** with a
count of the blocking tasks, so a delete can never orphan a task. The same principle governs
`PATCH/PUT /items/:id`, where reference ids are validated against live metadata. The former
project-side half of this rule (`DELETE /projects/:id` → 409) is gone with the entity.

**Query filters** (`GET /items`) are combinable and all optional; when none are supplied
every task is returned.

| Param | Match |
|---|---|
| `tag` | exact, case-insensitive equality against **one** entry of `tags[]` |
| `statusId` | numeric equality |
| `q` | case-insensitive substring of `subject` |

> `?tag=` is a single-value exact match, not a substring search: `?tag=bug` does **not**
> match `bugfix`. Multi-tag AND/OR is not supported. An unrecognised query parameter —
> including the retired `?projectId=` — is silently ignored rather than rejected, so a
> stale bookmarked URL degrades to "no filter" instead of erroring.

**Error contract.** Every failure returns JSON `{ "error": "<message>" }` with a correct
status code. Unexpected faults (including I/O errors) are caught and returned as
`500 { error }` rather than becoming an unhandled rejection.

**Validation contract.** Unknown fields are **rejected** with `400` rather than silently
dropped, replacing the original blind `req.body` spread. Reference fields must exist.
`link` must be a valid `http(s)` URL. `dueDate` must be a real `YYYY-MM-DD` date.

### 4.1 WebSocket protocols
None. This module has no real-time surface; all access is request/response REST.

## 5. Seeding

Metadata is populated by an **add-only merge seed** that runs once at boot, before the
server starts listening (`server.js` → `seedMeta()`).

| Collection | Default entries |
|---|---|
| `types` | Task, Bug, Feature, Note, Idea |
| `statuses` | To Do, Doing, Done |
| `priorities` | Low, Normal, High, Urgent |

**Contract:**
- An entry is skipped when its **name already exists** (case-insensitive), so existing
  entries are never modified, recoloured or reordered.
- An entry is **also** skipped when its name appears in the **seed ledger** — this is what
  makes a rename sticky. After renaming `Bug` → `Defect`, the name `Bug` remains in the
  ledger, so it is **not** resurrected. A deliberate deletion is sticky for the same reason.
- A genuinely new default (not in the ledger and not present) is still added.
- Re-running the seed adds nothing and never duplicates: it is idempotent.

### 5.1 The seed ledger — `data/task-meta.seeded.json`

```jsonc
{
  "types":      ["Task", "Bug", "Feature", "Note", "Idea"],
  "statuses":   ["To Do", "Doing", "Done"],
  "priorities": ["Low", "Normal", "High", "Urgent"]
}
```

This file records every default name **ever seeded**. It exists because name-matching
alone cannot distinguish *"the user renamed Bug"* from *"Bug was never there"* — both look
like an absent name. The ledger supplies the missing memory.

> ⚠️ **Consequence:** because deletions are sticky, deleting a default entry and then
> wanting it back requires clearing that name from the ledger (or running the reset in
> §5.2). This is intentional — it prevents the seed from fighting the user.

`normaliseMeta()` is deliberately **purely structural**: it guarantees the three
collection keys exist as arrays and migrates the legacy `trackers` key, but it never
invents entries. Only `seedMeta()` adds data. Keeping these separate is what allows the
seed to report accurately and stops defaults reappearing during an ordinary read.

### 5.2 Manual reset

To restore a clean store (used after testing, and the recovery path if metadata is
cleared while the ledger still remembers it):

1. Write `[]` to `data/tasks.json`.
2. Leave `data/task-meta.json` and `data/task-meta.seeded.json` **both** empty
   (`{"types":[],"statuses":[],"priorities":[]}`) if you want a full reseed with fresh ids.
3. Restart the server — the boot seed repopulates every default.

Deleting only `task-meta.json` is **not** sufficient: the ledger would suppress the seed.
Both files must be reset together.

## 6. Migration & Normalisation

The v1 schema was introduced over an empty store, so no live data needed converting.
Migration is **lazy and normalising**, performed by the service on read:

- `POST`/`PUT`/`PATCH` write through `normaliseTask()`, which upgrades any legacy record.
- A legacy `trackerId` is mapped to `typeId`; a CSV `tags` string becomes an array;
  missing `link` / `description` / `dueDate` default to `""`; a missing `updatedAt`
  mirrors `createdAt`; non-string ids are coerced to strings.
- **`projectId` is dropped** — the one deliberate exception to the add-or-rename rule.
- `readMeta()` renames a legacy `trackers` collection to `types` and fills in missing
  `color` and `order`.
- Normalisation is **idempotent** — a second pass changes nothing.

**Project removal — the documented exception.** Every other rule in this section is
*add-or-rename only*, precisely so that no record can ever be lost. Removing the `Project`
entity required a genuine exception: `normaliseTask()` now executes `delete next.projectId`.

- **Read path:** records are served without the key immediately — `readTasks()` normalises
  in memory and never writes.
- **Write path:** the first `POST`/`PUT`/`PATCH`/`DELETE` rewrites the whole array, so the
  key is purged from every record at once and can never reappear.
- **No task is lost.** Only that single key is discarded. No project records existed and
  the only live value was `""`, so no information was destroyed. The migration stays
  idempotent — on a second pass the key is simply absent.
- **The store was not hand-edited.** `data/tasks.json` keeps `"projectId": ""` until the
  first natural write; hand-editing would have bypassed the atomic `<file>.tmp` + `rename`
  path (§7.2).

**One-shot backups.** `<name>.json.bak` files were written **before** any migration and
are never overwritten. They are the rollback artifact: restoring one is a single `cp`.
`data/task-projects.json.bak` is retained for exactly this purpose even though its live
counterpart has been deleted.

**Golden rule (amended):** the migration only **adds or renames**, so no record can be
lost — with the single explicitly approved exception of `projectId`, which is dropped
because the entity it referenced no longer exists.

## 7. Key Implementation Quirks & Guidelines

### 7.1 ⚠️ The data path depends on file depth — do not copy a level count blindly

`DATA_DIR` in `services/task.service.js` is:

```js
path.join(__dirname, '../../../../data')   // FOUR hops
```

The hop count is a function of **how deep the file sits**, not a magic constant:

| File | Hops to reach `data/` |
|---|---|
| `src/modules/task-management/routes.js` | 3 → `'../../../data'` |
| `src/modules/task-management/controllers/*.js` | 4 → `'../../../../data'` |
| `src/modules/task-management/services/*.js` | 4 → `'../../../../data'` |

> **Present behaviour:** `routes.js` is mount-only and holds **no** path constant at all,
> so only the two four-hop rows correspond to live code. The three-hop row is kept because
> it remains the *correct* value should a route file ever need the path again — it
> documents the rule rather than describing today's file.

Only `services/` performs I/O, so only it needs the path. Using the three-hop form inside
`services/` resolves to the nonexistent `src/data/` — which is precisely the defect that
made **every** endpoint return HTTP 500 before it was fixed. A prior dead revision of this
service hardcoded `/home/temp/test_opencode/data` (a path from a different machine); that
constant has been deleted and must not return.

### 7.2 Atomic writes
Every write goes to `<file>.tmp` and is then `rename`d over the target. `rename(2)` is
atomic on POSIX, so a crash or `SIGKILL` mid-write cannot leave a half-written JSON file.
Verified by hammering 529 concurrent writes and killing the server mid-flight: all files
remained valid JSON with no `.tmp` residue.

### 7.3 Ids are strings, and comparison is strict
Ids are `task_<base36>` strings and are matched with strict `===`.
This is safe because the store was empty when the format changed; the normaliser also
coerces any stray legacy integer id to a string.

### 7.4 No auth
The API is unauthenticated, like the rest of the dashboard. It is intended for local
single-user use only.

### 7.5 Concurrency
There is no file locking. Concurrent writes from separate requests can interleave at the
application level (the last rename wins), though individual files are never corrupted.
Acceptable for single-user use; a per-file promise queue would be the fix if it ever
matters.

## 8. Future — not yet implemented

> **Nothing in this section exists in the codebase.** It is explicitly separated from the
> active surface above. Do not treat any of it as available API.

### 8.1 Deferred by design
- Subtasks (v2).
- Task relations (replaced by the single `link` field).

### 8.2 Explicitly out of scope
Redmine concepts deliberately dropped: assignee, watchers, journals, custom fields,
cross-project relations, workflows, and permission roles. The `Project` container itself
was dropped as well — see §1 and §3.2.
