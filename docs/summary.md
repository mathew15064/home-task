# Project Context Summary (`summary.md`)

> **Purpose:** Single-page context handoff. Read this first; it is written to be the
> fastest path to understanding *what this project is, how it is wired, what actually
> works today, and what rules govern any change*. For deep dives follow the
> cross-references at the bottom.

---

## 1. What This Project Is

A **Task Manager Modularized Dashboard** — a self-hosted, web-based operations console
for a Linux machine. It combines two domains behind a single Express + WebSocket server:

| Domain | Module | What the user gets |
|---|---|---|
| **System monitoring** | `monitor-management` (spec name: `monitor-task`) | Live CPU / RAM / Swap / Network / Process metrics, htop-style process inspector, Docker container manager with logs, embedded browser terminal, persistent "Quick Commands" runner |
| **Work tracking** | `task-management` | Redmine-inspired personal task board with types, statuses, priorities, tags, due dates, and one optional external link — no project container; tags do the grouping |

The UI is a **"Glassmorphism Ops" dark theme**: a `#0b0d12` canvas over a mesh gradient, with
translucent `rgba(255,255,255,0.03–0.08)` glass surfaces, `backdrop-filter` blur, `#4db8ff`
cyan-blue and `#00ceb9` teal accents. Every colour is a CSS custom property declared in a
file-level `:root` block; hardcoded hex outside `:root` is disallowed by `RULES.md` Rule 5.
The earlier Windows 11 palette (`#1e1e1e` canvas / `#252526` panels / `#333333` borders) no
longer describes either dashboard — `#1e1e1e` survives only as the `xterm.js` terminal theme
background (the monitor dashboard's embedded terminal and the two standalone terminal views).

**Tech stack:** Node.js + Express 5 + `ws` + `node-pty`. Frontend is plain
HTML/CSS/vanilla JS — **no bundler, no build step, no transpilation**. Chart.js and
Xterm.js are loaded for the monitor UI.

---

## 2. Runtime & Entry Point

```
node server.js        →  http://localhost:3005     (PORT env var overrides)
```

`package.json` notably has **no `start` script** and a placeholder `test` script that
exits non-zero. There is no test runner dependency; test evidence in this repo is
hand-authored JSON artifacts under `tests/<SESSION_ID>/report.json`.

---

## 3. Architecture

### 3.1 Bootstrapping (`server.js`)

```
Express app
├── express.json()                      JSON body parsing
├── express.static('public')            SPA + assets
├── app.use('/api',        monitorRouter)      → src/modules/monitor-management/routes.js
└── app.use('/api/tasks',  taskRouter)         → src/modules/task-management/routes.js

node:http server
└── 'upgrade' event → WebSocketServer({ noServer: true })
        ├── /ws/terminal  → wss.emit('connection', …)  PTY streaming
        └── (any other)   → startMetricStream(ws)      metric broadcast

boot, before listen
└── taskService.seedMeta()               add-only, idempotent metadata seed
```

`setupWebSocket(wss)` from the monitor module registers all stream handlers. The
task-management metadata seed runs **before** `server.listen`, and a seed failure is logged
without preventing the dashboard from starting.

### 3.2 Module layout

```
src/modules/
├── monitor-management/          ← ACTIVE, routes → services layering
│   ├── routes.js                (all monitor REST endpoints)
│   ├── websocket.js             (metric broadcast + PTY terminal)
│   └─ services/
│       ├── metrics.service.js   (/proc parsing: stat, meminfo, net/dev, loadavg)
│       ├── docker.service.js    (cached docker polling, updateDockerCache)
│       └── commands.service.js  (readCommands / writeCommands / runCommand)
│
└── task-management/             ← ACTIVE, routes → controllers → services layering
    ├── routes.js                (route table only — no fs, no logic)
    ├── controllers/task.controller.js  (HTTP boundary: status codes, no fs)
    ├── services/task.service.js        (ALL filesystem I/O + normalisation)
    └── validators/task.validator.js    (pure validation — no I/O)
```

Both modules follow the layering standard from `BOOTSTRAP.md` §3.3. In `task-management`
the boundary is verifiable by inspection: `routes.js` and `task.controller.js` import
neither `fs` nor `path`; **only** `task.service.js` touches the filesystem. `routes.js`
requires the controller, the controller requires the service and the validator, and
`server.js` requires the service directly for the boot-time metadata seed.

### 3.3 Frontend / static assets

```
public/
├── index.html                    App Portal (launchpad at "/")
├── terminal.html                 orphaned standalone terminal (root level)
├── monitor-management/
│   ├── index.html                main monitor dashboard
│   └── terminal.html             standalone terminal (current location)
└── task-management/
    ├── index.html                task board
    └── app.js                    full CRUD against /api/tasks (meta + items)
```

### 3.4 Data persistence

Plain JSON files, read/written with `fs.promises`. **No database.** Only
`task-management/services/task.service.js` performs I/O for the task module; the monitor
module reads `commands.json` through `commands.service.js`.

```
data/
├── commands.json            Quick Commands (monitor module)
├── tasks.json               Task items — array of task objects
├── task-meta.json           Metadata: types / statuses / priorities
├── task-meta.seeded.json    Seed ledger — the default names ever seeded
└── *.json.bak               One-shot pre-migration backups (never overwritten)
```

`data/task-projects.json` was **deleted** when the `Project` entity was removed; its
`.bak` is retained as the rollback artifact.

---

## 4. Interfaces

### 4.1 REST — `monitor-management` (mounted at `/api`)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/docker/containers` | Containers enriched with live stats (from cache) |
| POST | `/api/docker/action` | `{ id, action }` → `start`/`stop`/`restart`/`pause`/`unpause`/`remove` |
| GET | `/api/docker/logs/:id` | `docker logs --tail 150` |
| POST | `/api/process/kill` | `{ pid }` → `kill -9` |
| GET | `/api/commands` | List saved quick commands |
| POST | `/api/commands` | Create; id shape `cmd_xxxxxxxx` |
| PUT | `/api/commands/:id` | Update |
| DELETE | `/api/commands/:id` | Delete |
| POST | `/api/commands/run` | `{ id }` or `{ command }` → stdout / stderr / exit code / duration |

### 4.2 REST — `task-management` (mounted at `/api/tasks`)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/tasks/meta` | Metadata: `types` / `statuses` / `priorities` |
| POST | `/api/tasks/meta/:type` | Create entry; `:type` whitelisted; 409 on duplicate name |
| PUT | `/api/tasks/meta/:type/:id` | Update `name` and/or `color` |
| DELETE | `/api/tasks/meta/:type/:id` | 409 while any task still references it |
| GET | `/api/tasks/items` | Task list; filters `?tag=` `?statusId=` `?q=` |
| GET | `/api/tasks/items/:id` | Single item for the edit modal |
| POST | `/api/tasks/items` | Create; `subject` required |
| PUT | `/api/tasks/items/:id` | Full merge; `subject` required |
| PATCH | `/api/tasks/items/:id` | Partial update (inline status change) |
| DELETE | `/api/tasks/items/:id` | Removes the item |

Ten endpoints. Unknown request fields are rejected with `400` rather than silently dropped,
and `id` / `createdAt` / `updatedAt` are server-owned (a client sending them is ignored, not
rejected). Ids are `task_<base36>` strings compared with strict `===`. `?tag=` is an exact,
case-insensitive match against one entry of `tags[]`; the retired `?projectId=` is ignored.
`docs/modules/task-management.md` is the authoritative, current specification for this surface.

### 4.3 WebSocket

| Path | Direction | Payload |
|---|---|---|
| `/ws/metrics` | server → client, 1000 ms | Ten keys: `cpu`, `memory`, `swap`, `storage`, `network`, `system`, `processes`, `docker`, `commandsCount`, `timestamp` |
| `/ws/terminal` | bidirectional PTY | `?target=host` → `/bin/bash`; `?target=container&id=<cid>` → `docker exec -it <cid> /bin/sh` |

Terminal sockets set `ws._socket.setNoDelay(true)` (Nagle disabled) to keep keystroke
latency low.

---

## 5. Current Verified State (as read from source)

| Area | Status |
|---|---|
| Monitor metrics, process inspector, Docker manager, commands runner | Implemented and wired |
| Web terminal (`node-pty` + Xterm.js + fit addon) | Implemented |
| Task-management API + UI | Implemented; the `routes → controllers → services` layering is live |
| `data/tasks.json` | Array of task objects, persisted atomically via `<file>.tmp` + `rename` |
| `task.controller.js`, `task.service.js` | **Live** — imported by `routes.js`, and the service also by `server.js` for the boot seed |
| `task.validator.js` | Live — pure validation, no I/O |
| `public/terminal.html` (root) | Orphaned duplicate of the `monitor-management/` copy |
| `docs/ARCHITECTURE.md` | Directory map — synced to the current source tree |
| `docs/modules/task-management.md` | Current and descriptive: 10 endpoints, data models, quirks |
| `docs/CHANGELOG.md` | Newest-first; one `## ` entry per session, no duplicates |
| `package.json` | No `start` script; `test` script fails by design |

---

## 6. Known Technical Debt & Risks

1. **Command injection surface.** `/api/docker/action`, `/api/docker/logs/:id`,
   `/api/process/kill`, and `/api/commands/run` interpolate request values directly into
   shell strings handed to `execAsync`. No escaping, allow-listing, or auth on any
   endpoint. `/api/commands/run` is by design arbitrary command execution.
2. **No authentication or authorization anywhere** — the server exposes a full shell,
   Docker control, and process killing over plain HTTP.
3. **Silent filter degradation.** Unrecognised `GET /items` query parameters are ignored
   rather than rejected, so the retired `?projectId=` — still present in any bookmarked
   board URL — silently returns *all* tasks instead of a filtered subset.
4. **No metadata-driven reassignment.** Deleting a metadata entry is correctly blocked with
   `409` while tasks still reference it, but nothing migrates those tasks to a replacement
   entry; the user must reassign them manually first.
5. **JSON file storage** has no locking; concurrent writes can interleave at the application
   level (last `rename` wins) and a racing writer can observe `ENOENT` on the shared `.tmp`
   file, surfacing as a `500`.
6. **Lazy migration discards one field.** `normaliseTask()` drops the removed `projectId`
   key. It is the only field the normaliser has ever discarded, so the previously absolute
   "no record can be lost" rule now carries exactly one documented exception.
7. **Docker cache staleness** — `getDockerContainers()` serves a background-refreshed
   cache, so reads are fast but not guaranteed current.
8. **Residual doc drift.** `docs/README.md` and `docs/BOOTSTRAP.md` still describe
   `task-management` as staged/future scaffolding. `BOOTSTRAP.md` is deliberately immutable
   (prompt-cache anchor), so its reference is accepted drift; `README.md` is a backlog item.

---

## 7. Governing Rules (must be respected on every change)

Summarized from `docs/RULES.md`; the full text there is authoritative.

1. **Modular isolation** — every feature lives in `src/modules/<module>/`; shared code
   belongs in `src/core/` or a utility layer; no tight cross-module coupling.
2. **Mandatory module docs** — no change is complete until `docs/modules/<module>.md`
   reflects it (architecture, data models, endpoints, quirks).
3. **Mandatory changelog** — every change appends to `docs/CHANGELOG.md` with
   **Timestamp / Module Affected / Type / Summary**.
4. **Token & context discipline** — `tree`, `ls`, and `cat` are banned for exploration;
   use `find`, `grep`, `head`, `tail`; never read `node_modules/`, `dist/`, or lock files;
   never dump a whole file when a targeted range will do.
5. **5-step agent workflow** — (1) read context → (2) execute → (3) full retest of
   `/api/*`, `/ws/metrics`, `/ws/terminal`, Docker CRUD, Commands CRUD, and UI →
   (4) emit `tests/<SESSION_ID>/report.json` → (5) write `docs/logs/<SESSION_ID>.md`
   and append to `docs/CHANGELOG.md`.
6. **Minimal diffs** — output unified diffs or the smallest viable replacement; avoid
   rewriting whole files unnecessarily.

---

## 8. Documentation Map

| Document | Role |
|---|---|
| `docs/summary.md` | **This file** — fast context handoff |
| `docs/BOOTSTRAP.md` | Immutable agent entry point (*do not edit*) |
| `docs/README.md` | SOP, cross-references, 5-step workflow, prompt-caching guide |
| `docs/ARCHITECTURE.md` | Directory / module map |
| `docs/RULES.md` | Authoritative engineering standards and constraints |
| `docs/CHANGELOG.md` | Full edit history, newest first |
| `docs/PROMPT.md` | Canonical per-session prompt template |
| `docs/plans/<plan-name>.md` | Approved plans consumed by Act sessions |
| `docs/modules/monitor-task.md` | Monitor module specification (accurate) |
| `docs/modules/task-management.md` | Task module specification (accurate, descriptive) |
| `docs/logs/<SESSION_ID>.md` | Per-session narrative logs |
| `tests/<SESSION_ID>/report.json` | Per-session structured pass/fail evidence |

---

## 9. Quick Orientation for a New Agent

1. Read `docs/BOOTSTRAP.md`, then `docs/RULES.md`, then this file, then the module spec.
2. Inspect only the files your task touches — see §7 rule 4.
3. Both modules follow the layering standard (`routes → controllers → services`). The task
   module spells out all four files, so read `docs/modules/task-management.md` before
   touching its backend.
4. Treat `docs/README.md` as stale on `task-management` scope until refreshed.
5. Finish by honoring steps 4 and 5 of the workflow (§7 rule 5). A change without a
   test report and changelog entry is an incomplete change.

---

## Appendix — Metadata

> Dynamic session metadata. Deliberately isolated at the bottom of the file so that the
> immutable prefix above stays byte-identical across sessions and prompt-cache hits are
> preserved. Do not move this section upward.

- **Last verified against source:** 2026-09-16
- **Current version:** 1.0.0 (`package.json`)
