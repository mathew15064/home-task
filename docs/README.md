# Project Overview & Architecture Map

```text
Task Manager Modularized Dashboard
├── docs/
│   ├── README.md                  # This file — SOP, cross-references, workflow
│   ├── ARCHITECTURE.md            # System modules architectural overview
│   ├── RULES.md                   # Strict developer and agent rules
│   ├── CHANGELOG.md               # Complete project edit history
│   └── modules/
│       ├── monitor-task.md        # Detailed technical specification
│       └── task-management.md     # Staged scaffolding for upcoming module
├── src/
│   └── modules/
│       └── monitor-management/    # Core module: metrics, docker, commands, terminal
│           ├── controllers/
│           ├── services/
│           ├── routes.js
│           └── websocket.js
├── data/
│   └── commands.json              # Persistent storage for Quick Commands
├── public/
│   ├── index.html                 # Task Manager SPA dashboard
│   └── terminal.html              # Standalone terminal view
├── server.js                      # Minimal Express + WebSocket bootstrap
└── package.json                   # Project dependencies
```

---

## Docs Cross-References

- `ARCHITECTURE.md` — High-level directory structure and module map
- `RULES.md` — Mandatory engineering standards, architectural constraints, workflow protocols
- `CHANGELOG.md` — Complete project edit history & version log
- `docs/modules/monitor-task.md` — Full module specification for `monitor-task`
- `docs/modules/task-management.md` — Scaffolding spec for upcoming `task-management` module

---

## The 5-Step Agent Workflow Protocol

Every agent session MUST follow this strict cycle. Deviations require explicit justification.

| Step | Action | Output |
|------|--------|--------|
| **1** | **Read Context** — Review `CHANGELOG.md`, `RULES.md`, and any previous session log (`docs/logs/<id>.md`) to understand the current state, recent changes, and standing rules. | Context summary noted |
| **2** | **Execute Task** — Implement the requested feature, fix, or refactor. Follow modular boundaries (`src/modules/<module-name>/`) and adhere to `RULES.md` constraints. | Modified file(s) |
| **3** | **Full Retest** — Run comprehensive verification: API endpoints (`/api/*`), WebSocket streams (`/ws/metrics`, `/ws/terminal`), Docker CRUD, Quick Commands CRUD, and UI responsiveness. | Retest notes documented |
| **4** | **Output Test Artifact** — Generate `tests/<SESSION_ID>/report.json` with structured pass/fail status for each tested module. | `tests/<id>/report.json` |
| **5** | **Write Session Log** — Create `docs/logs/<SESSION_ID>.md` summarizing the work done, and append an entry to `docs/CHANGELOG.md`. | `docs/logs/<id>.md` + `CHANGELOG.md` updated |

---

## Prompt Caching Optimization Guide

To maximize cache efficiency and keep context windows focused, future agents MUST follow these rules:

1. **Static Prefix Anchoring** — The first 3-5 lines of every prompt should contain the immutable system rules (RULES.md summary, current version, active module). These are "cache hits" that never need re-sending.
2. **Exclude Heavy Directories** — When running tree commands, file listings, or grep searches, explicitly filter out:
   - `node_modules/`
   - `.git/`
   - `dist/`, `build/`, or any compiled output
3. **Concise Output Mandate** — Output only unified diffs or minimal code replacements. Do not rewrite whole files unnecessarily. If an edit can be expressed in < 3 lines, keep it that way.
4. **Session Log over History** — Rely on `docs/logs/<SESSION_ID>.md` for conversation history rather than long, infinitely scrolling chat contexts. Each log is a bounded, indexed artifact.
5. **Tool Usage Preference** — Use `read`, `grep`, `edit`, and `write` tools for file operations rather than bash `cat`, `sed`, `awk`, or `grep` unless absolutely necessary for cross-file pattern searches.
6. **Command Execution Discipline**: "Strictly prohibit the use of cat, ls, and tree for broad exploration. Use find <path> -name <file> to pinpoint specific files and grep/head/tail for targeted reads. This drastically reduces the consumption of input/read tokens."

---

## Module Documentation Map

| Module | Specification | Status |
|--------|--------------|--------|
| `monitor-task` | `docs/modules/monitor-task.md` | Active (refactored) |
| `task-management` | `docs/modules/task-management.md` | Staging / Future |