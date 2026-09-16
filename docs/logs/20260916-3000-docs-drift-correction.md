# Session ID: 20260916-3000-docs-drift-correction

## Objective
Close the documentation gap flagged in the previous session's notes (items 1, 2 and 4).
`docs/summary.md` was asserting several things about `task-management` that were either
long obsolete or never true, and `docs/ARCHITECTURE.md` still described the task module as
"future scaffolding". Both files are the first things a new agent reads, so stale claims
there are actively harmful.

Scope was deliberately limited to two files: `docs/summary.md` and `docs/ARCHITECTURE.md`.

## Approach
Read `docs/BOOTSTRAP.md`, `docs/RULES.md`, `docs/summary.md` and the previous session's log,
then re-verified **every** claim in both target files against the live source tree rather
than only fixing the four items named in the prompt. That turned up considerably more drift
than expected — in particular a completely false theme description, a missing module from
the architecture tree, and four false rows in the "Verified State" table.

Two instruction discrepancies were found and handled by following the stated *intent*:

1. The task cited "BOOTSTRAP §3.1" for the stable-first rule. §3.1 is *Change Discipline*
   (minimal diff); stable-first is **§6, Prompt-Cache Discipline**. §6 was applied, which
   also bans **line counts and file counts** from the head of a context file — directly
   relevant, because `summary.md` carried four such annotations and all four were wrong.
2. The task asked to "correct the path-hop table" in `ARCHITECTURE.md`, but that file has
   **no** hop table — it is a 24-line file with a single section. The authoritative table is
   in `docs/modules/task-management.md` §7.1 and was already corrected last session. The
   requirement was met without disturbing `ARCHITECTURE.md`'s structure by annotating the
   tree (`task.service.js` → "data/ is FOUR hops up"; `routes.js` → "no fs, no path").

## Modified Files
- `docs/summary.md` — 245 → 285 lines. 15 corrections; section set and numbering unchanged.
- `docs/ARCHITECTURE.md` — 24 → 57 lines. 8 corrections; still exactly one `## ` section.
- `tests/20260916-3000-docs-drift-correction/report.json` — new (16 keys, PASSED).
- `docs/logs/20260916-3000-docs-drift-correction.md` — this file.
- `docs/CHANGELOG.md` — appended entry.

**Not touched:** `docs/BOOTSTRAP.md` (immutable), all of `src/`, `public/` and `data/`.

## Unified Diffs

> **Tooling note.** This workspace contains no git repository (`.git` is absent and
> `git rev-parse --is-inside-work-tree` fails) and no pristine `.orig` copies, so a true
> `diff -u` against the original bytes was not possible. The hunks below were synthesised
> from the edit tool's per-edit before/after record, which is exact. The *resulting* file
> state is independently verified by the grep suite further down, which is the stronger
> guarantee of the two.

### `docs/summary.md` (continued)

```diff
@@ §3.2 Module layout @@
-├── monitor-management/          ← ACTIVE, follows routes → services layering
+├── monitor-management/          ← ACTIVE, routes → services layering
-│   ├── websocket.js             (107 lines — metric broadcast + PTY terminal)
+│   ├── websocket.js             (metric broadcast + PTY terminal)
-└── task-management/             ← ACTIVE frontend + API, but backend is FLAT
-    ├── routes.js                (does JSON file I/O inline via fs.promises)
-    ├── controllers/task.controller.js   ← 111 lines, NOT REFERENCED (dead code)
-    └── services/task.service.js         ←  61 lines, NOT REFERENCED (dead code)
+└── task-management/             ← ACTIVE, routes → controllers → services layering
+    ├── routes.js                (route table only — no fs, no logic)
+    ├── controllers/task.controller.js  (HTTP boundary: status codes, no fs)
+    ├── services/task.service.js        (ALL filesystem I/O + normalisation)
+    └─ validators/task.validator.js    (pure validation — no I/O)
 ```
+
+Both modules follow the layering standard from `BOOTSTRAP.md` §3.3. In `task-management`
+the boundary is verifiable by inspection: `routes.js` and `task.controller.js` import
+neither `fs` nor `path`; **only** `task.service.js` touches the filesystem. `routes.js`
+requires the controller, the controller requires the service and the validator, and
+`server.js` requires the service directly for the boot-time metadata seed.

@@ §3.3 Frontend / static assets @@
-│   ├── index.html                (64K) main monitor dashboard
+│   ├── index.html                main monitor dashboard
-    ├── index.html                (12K) task board
-    └── app.js                    fetches only `/api/tasks/items`
+    ├── index.html                task board
+    └── app.js                    full CRUD against /api/tasks (meta + items)

@@ §3.4 Data persistence @@
-Plain JSON files, read/written with `fs.promises`. **No database.**
+Plain JSON files, read/written with `fs.promises`. **No database.** Only
+`task-management/services/task.service.js` performs I/O for the task module; the monitor
+module reads `commands.json` through `commands.service.js`.

-├── commands.json        Quick Commands (monitor module)
-├── tasks.json           Task items — CANONICALLY EMPTY (`[]`)
-├── task-projects.json   Task projects
-└── task-meta.json       Trackers / priorities / statuses
+├── commands.json            Quick Commands (monitor module)
+├── tasks.json               Task items — array of task objects
+├── task-meta.json           Metadata: types / statuses / priorities
+├── task-meta.seeded.json    Seed ledger — the default names ever seeded
+└─ *.json.bak               One-shot pre-migration backups (never overwritten)
 ```
+
+`data/task-projects.json` was **deleted** when the `Project` entity was removed; its
+`.bak` is retained as the rollback artifact.
```

### `docs/summary.md` (continued)

```diff
@@ §4.2 REST — task-management @@
-| GET | `/api/tasks/meta` | Trackers, priorities, statuses |
-| GET | `/api/tasks/projects` | Project list |
-| GET | `/api/tasks/items` | Task list (the only route the UI actually calls) |
-| POST | `/api/tasks/items` | Create; server injects `id: Date.now()`, `createdAt` |
-| PUT | `/api/tasks/items/:id` | Loose-typed `==` id match |
-| DELETE | `/api/tasks/items/:id` | Filter by `!=` |
+| GET | `/api/tasks/meta` | Metadata: `types` / `statuses` / `priorities` |
+| POST | `/api/tasks/meta/:type` | Create entry; `:type` whitelisted; 409 on duplicate name |
+| PUT | `/api/tasks/meta/:type/:id` | Update `name` and/or `color` |
+| DELETE | `/api/tasks/meta/:type/:id` | 409 while any task still references it |
+| GET | `/api/tasks/items` | Task list; filters `?tag=` `?statusId=` `?q=` |
+| GET | `/api/tasks/items/:id` | Single item for the edit modal |
+| POST | `/api/tasks/items` | Create; `subject` required |
+| PUT | `/api/tasks/items/:id` | Full merge; `subject` required |
+| PATCH | `/api/tasks/items/:id` | Partial update (inline status change) |
+| DELETE | `/api/tasks/items/:id` | Removes the item |
+
+Ten endpoints. Unknown request fields are rejected with `400` rather than silently dropped,
+and `id` / `createdAt` / `updatedAt` are server-owned (a client sending them is ignored, not
+rejected). Ids are `task_<base36>` strings compared with strict `===`. `?tag=` is an exact,
+case-insensitive match against one entry of `tags[]`; the retired `?projectId=` is ignored.
+`docs/modules/task-management.md` is the authoritative, current specification for this surface.

- > The staged spec in `docs/modules/task-management.md` describes a *different, future*
- > scope (cron jobs, worker pools, health checks) and a different route shape
- > (`POST /api/tasks/:id/execute`). Neither is implemented. That doc is aspirational,
- > not descriptive — treat the table above as the source of truth.
+ (stale blockquote deleted — the spec is now current and accurate)

@@ §4.3 WebSocket @@
-| `/ws/metrics` | server → client, 1000 ms | CPU (overall + per-core), memory, swap, network I/O, load average, process list, Docker state |
+| `/ws/metrics` | server → client, 1000 ms | Ten keys: `cpu`, `memory`, `swap`, `storage`, `network`, `system`, `processes`, `docker`, `commandsCount`, `timestamp` |

@@ §5 Current Verified State @@
-| Task-management API + UI | Implemented, flat-file, **no service/controller layering** |
-| `data/tasks.json` | Empty array — UI renders an empty board |
-| `task.controller.js`, `task.service.js` | **Dead code** — never imported |
+| Task-management API + UI | Implemented; the `routes → controllers → services` layering is live |
+| `data/tasks.json` | Array of task objects, persisted atomically via `<file>.tmp` + `rename` |
+| `task.controller.js`, `task.service.js` | **Live** — imported by `routes.js`, and the service also by `server.js` for the boot seed |
+| `task.validator.js` | Live — pure validation, no I/O |
-| `docs/ARCHITECTURE.md` | Stale — describes `task-management` as "future scaffolding" |
-| `docs/modules/task-management.md` | Stale — describes unimplemented cron/queue scope |
-| `docs/CHANGELOG.md` | Contains a duplicated `20260916-1700` entry; ordering inconsistent |
+| `docs/ARCHITECTURE.md` | Directory map — synced to the current source tree |
+| `docs/modules/task-management.md` | Current and descriptive: 10 endpoints, data models, quirks |
+| `docs/CHANGELOG.md` | Newest-first; one `## ` entry per session, no duplicates |
```

Sections §6, §8 and §9 were corrected the same way (debt items 3/4/6/8 rewritten; the stale
"(partially stale)" / "(aspirational, not descriptive)" annotations dropped from the
documentation map, which also gained its missing `BOOTSTRAP.md`, `PROMPT.md` and `plans/`
rows; and the orientation list's reading order was fixed to begin with `BOOTSTRAP.md` as
§2 of that file mandates). Each edit is itemised individually in
`tests/20260916-3000-docs-drift-correction/report.json` under `correctionsApplied`.

### `docs/ARCHITECTURE.md`

```diff
@@ Directory Structure @@
-│       ├── monitor-task.md      # Detailed technical specification of monitor-task
-│       └── task-management.md   # Staged scaffolding for upcoming task automation
+│   │   ├── monitor-task.md      # Detailed technical specification of monitor-task
+│   │   └── task-management.md   # Task module specification (current, descriptive)
-├── src/
-│   └── modules/
-│       └── task-management/     # Future task module scaffolding
+├── src/
+│   └── modules/
+│       ├── monitor-management/  # System monitor: metrics, Docker, processes, commands, PTY
+│       │   ├── routes.js        # All monitor REST endpoints
+│       │   ├── websocket.js     # Metric broadcast + PTY terminal
+│       │   ── services/
+│       │       ├── metrics.service.js   # /proc parsing (stat, meminfo, net/dev, loadavg)
+│       │       ├── docker.service.js    # Cached docker polling
+│       │       ── commands.service.js  # Quick Commands persistence + runner
+│       └── task-management/     # Task tracking: metadata + task items
+│           ├── routes.js        # Route table only — no fs, no path, no logic
+│           ├── controllers/
+│           │   └── task.controller.js   # HTTP boundary — status codes, no fs
+│           ├── services/
+│           │   └── task.service.js      # ALL filesystem I/O (data/ is FOUR hops up)
+│           └── validators/
+│               └── task.validator.js    # Pure validation — no I/O

-├── data/
-│   └── commands.json            # Persistent storage for Quick Commands
+├── data/                        # JSON file persistence (no database)
+│   ├── commands.json            # Persistent storage for Quick Commands
+│   ├── tasks.json               # Task items
+│   ├── task-meta.json           # Metadata: types / statuses / priorities
+│   └── task-meta.seeded.json    # Seed ledger — the default names ever seeded

-│   ├── index.html               # Task Manager SPA dashboard
+│   ├── index.html               # App Portal (launchpad at "/")

+ (the tree also gained the previously-omitted docs/BOOTSTRAP.md, summary.md, PROMPT.md,
+  README.md, logs/, plans/, public/monitor-management/, public/task-management/ and tests/)
+
+Both modules are active and complete. `task-management` follows the same
+`routes → controllers → services` layering as `monitor-management`, with a pure
+`validators/` layer; only its service touches the filesystem, and its route file holds no
+path constant at all. `data/task-projects.json` no longer exists — the `Project` entity was
+removed and tags now provide grouping.
```

**The single most significant finding in this file:** the original tree omitted
`src/modules/monitor-management/` **entirely**, despite that being the larger and older of
the two modules — it listed only `task-management`, and described that one as pure future
scaffolding. A reader using this map would have concluded the monitor half of the dashboard
did not exist.

## Retest Results
- See `tests/20260916-3000-docs-drift-correction/report.json`.
- Overall Status: **PASSED** (0 errors)

| Check | summary.md | ARCHITECTURE.md |
|---|---|---|
| `dead code` | **0** | n/a |
| `NOT REFERENCED` | **0** | n/a |
| `flat` | **0** | n/a |
| `scaffold` / `staged` / `upcoming` / `future task` | n/a | **0** |
| `api/tasks/projects` | **0** | n/a |
| `fetches only` | **0** | n/a |
| `project` (any case) | 8 — all classified acceptable | 4 — all classified acceptable |

- **Every remaining `project` hit was classified individually**, which is what the task's
  "except where explicitly documenting the removal" carve-out requires:
  - `summary.md`: three are ordinary English prose in the title and intro ("Project Context
    Summary", "what this project is", "What This Project Is"); the other five are the
    explicit removal notes — "no project container", "`data/task-projects.json` was deleted
    when the `Project` entity was removed", two occurrences of "the retired `?projectId=` is
    ignored", and "`normaliseTask()` drops the removed `projectId`".
  - `ARCHITECTURE.md`: three are ordinary prose ("project context handoff", "project edit
    history", "Project dependencies"); one is the removal note on line 56.
- **Structure unchanged in both files.** `summary.md` has the same 10 top-level `## `
  headings and 7 `### ` subsections with identical numbering; `ARCHITECTURE.md` still has
  exactly one `## ` heading (`Directory Structure`). No section was added, removed,
  reordered or renumbered.
- **No dynamic metadata in the head of either file.** Neither the first 30 lines of
  `summary.md` nor of `ARCHITECTURE.md` contains a timestamp, version number, session ID,
  line count or file count. Four volatile *and wrong* annotations that were there
  (`38 lines`, `107 lines`, `64K`, `12K`) were removed rather than updated, so this class of
  drift cannot recur.
- **Tree glyph audit:** every box-drawing junction in both files is a valid `U+251C`/`U+2514`
  branch or `U+2502` continuation. Two glyphs were mangled *during* editing (one in
  `summary.md` §3.2, one in this log's diff fence) and both were corrected by codepoint.
- **Tree accuracy:** all **43** entries in the new `ARCHITECTURE.md` tree were resolved
  against the real filesystem by reconstructing full paths from the indentation depth —
  **0 missing**, 1 placeholder intentionally skipped (`<SESSION_ID>/report.json`).

## Notable Findings
1. **The drift was much wider than the task described.** The prompt named four specific
   falsehoods; a full re-verification found roughly twenty, including several sections that
   were wrong in *every* row. The most consequential:
   - the **theme description was entirely wrong** — `#252526` and `#333333` appear nowhere in
     `public/`, and `#1e1e1e` survives only as the `xterm.js` terminal background. The whole
     UI has been "Glassmorphism Ops" since the session-2100…2400 redesign.
   - **§4.2's endpoint table was wrong on every line**: it listed a removed endpoint,
     described ids as `Date.now()`, described matching as loose `==`, and described deletion
     as a `!=` filter. None of that has been true since the v1 rebuild.
   - the **"Verified State" table** declared the module's live controller and service to be
     dead code, and `data/tasks.json` to be empty.
2. **`ARCHITECTURE.md` omitted the monitor module completely.** It listed only
   `task-management`, and only as future scaffolding. The architecture map was therefore
   wrong about *both* halves of the system, in opposite directions.
3. **Four of the wrong claims were also BOOTSTRAP §6 violations.** §6 bans line counts and
   file counts from the head of a context file; `summary.md` carried four such annotations
   and every one was stale. Removing them (rather than correcting them) fixes the drift and
   removes the recurrence mechanism — a correct line count today is a wrong line count
   tomorrow.
4. **The `Date.now()` / loose-`==` / `!=` claims were not merely stale but describe a
   pre-rebuild implementation.** They survived the v1 rewrite, the full rebuild and the
   project removal because nobody re-read the file against the source.
5. **The task's own citations drifted**, as the previous session's did: it cited
   "BOOTSTRAP §3.1" for stable-first (actually §6), and requested a path-hop table
   correction in a file that has no path-hop table. Both were handled by following the
   stated intent rather than the letter.

## Pending / Next Steps
**Backlog — deliberately not fixed (out of scope):**

1. **`docs/README.md` is still stale**, exactly as the previous session suspected. It
   describes `task-management` in three places as staged/future work:
   - line 12 — `task-management.md  # Staged scaffolding for upcoming module`
   - line 37 — `` `docs/modules/task-management.md` — Scaffolding spec for upcoming `task-management` module ``
   - line 76 — `| task-management | docs/modules/task-management.md | Staging / Future |`
   This is the last stale doc that is *safe* to fix, and it is the natural next session.
2. **`docs/BOOTSTRAP.md` line 147** still reads `Task tracking: projects, meta, task items`.
   This must **not** be fixed: the file is declared IMMUTABLE by its own header and by §6,
   because it is the prompt-cache anchor and any byte change invalidates the downstream cache
   for every agent. Accepted drift, now recorded in `summary.md` §6 item 8 so that it is at
   least discoverable.
3. **`docs/RULES.md` Rule 4** names `public/task-management/app.js` as a whole-file
   regeneration target, but the rule's stated trigger is "deeply nested template literals"
   and `app.js` currently contains **zero** backticks. Narrowing the example list is a
   docs-only change, deferred.

**Deferred by choice:** none — every in-scope falsehood found was corrected.

## Rollback
Both files are documentation only. To revert, restore the previous revisions —
`docs/summary.md` (245 lines) and `docs/ARCHITECTURE.md` (24 lines) — from version control
if it is ever added. No source file, data file or functional state was touched this session;
`docs/BOOTSTRAP.md` and the whole of `src/`, `public/` and `data/` are byte-identical to how
this session found them.

```diff
@@ §1 What This Project Is @@
-| **Work tracking** | `task-management` | Redmine-inspired personal task board with projects, trackers, statuses, priorities, tags, due dates |
+| **Work tracking** | `task-management` | Redmine-inspired personal task board with types, statuses, priorities, tags, due dates, and one optional external link — no project container; tags do the grouping |

-The UI is a **Windows 11 Task Manager-inspired dark theme** (navy `#1e1e1e` canvas,
-`#252526` panels, `#333333` borders, `#4db8ff` cyan-blue accent, `#00ceb9` teal accent).
+The UI is a **"Glassmorphism Ops" dark theme**: a `#0b0d12` canvas over a mesh gradient, with
+translucent `rgba(255,255,255,0.03–0.08)` glass surfaces, `backdrop-filter` blur, `#4db8ff`
+cyan-blue and `#00ceb9` teal accents. Every colour is a CSS custom property declared in a
+file-level `:root` block; hardcoded hex outside `:root` is disallowed by `RULES.md` Rule 5.
+The earlier Windows 11 palette (`#1e1e1e` canvas / `#252526` panels / `#333333` borders) no
+longer describes either dashboard — `#1e1e1e` survives only as the `xterm.js` terminal theme
+background (the monitor dashboard's embedded terminal and the two standalone terminal views).

@@ §3.1 Bootstrapping @@
-### 3.1 Bootstrapping (`server.js`, 38 lines)
+### 3.1 Bootstrapping (`server.js`)

         └── (any other)   → startMetricStream(ws)      metric broadcast
+
+ boot, before listen
+ └── taskService.seedMeta()               add-only, idempotent metadata seed
 ```

-`setupWebSocket(wss)` from the monitor module registers all stream handlers.
+`setupWebSocket(wss)` from the monitor module registers all stream handlers. The
+task-management metadata seed runs **before** `server.listen`, and a seed failure is logged
+without preventing the dashboard from starting.
```