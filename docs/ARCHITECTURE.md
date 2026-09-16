# System Architecture & Documentation Overview (`ARCHITECTURE.md`)

This repository follows a clean micro-module architecture.

## Directory Structure
```text
├── docs/
│   ├── BOOTSTRAP.md             # Immutable agent entry point (prompt-cache anchor — do not edit)
│   ├── RULES.md                 # Strict developer and agent rules & commit workflow
│   ├── summary.md               # One-page project context handoff
│   ├── ARCHITECTURE.md          # System modules architectural overview (this file)
│   ├── CHANGELOG.md             # Complete project edit history & version log (newest first)
│   ├── PROMPT.md                # Canonical per-session prompt template
│   ├── README.md                # SOP, cross-references, 5-step workflow
│   ├── logs/                    # Per-session narrative logs
│   ├── modules/
│   │   ├── monitor-task.md      # Detailed technical specification of monitor-task
│   │   └── task-management.md   # Task module specification (current, descriptive)
│   └── plans/                   # Approved plans consumed by Act sessions
├── src/
│   └── modules/
│       ├── monitor-management/  # System monitor: metrics, Docker, processes, commands, PTY
│       │   ├── routes.js        # All monitor REST endpoints
│       │   ├── websocket.js     # Metric broadcast + PTY terminal
│       │   └── services/
│       │       ├── metrics.service.js   # /proc parsing (stat, meminfo, net/dev, loadavg)
│       │       ├── docker.service.js    # Cached docker polling
│       │       └── commands.service.js  # Quick Commands persistence + runner
│       └── task-management/     # Task tracking: metadata + task items
│           ├── routes.js        # Route table only — no fs, no path, no logic
│           ├── controllers/
│           │   └── task.controller.js   # HTTP boundary — status codes, no fs
│           ├── services/
│           │   └── task.service.js      # ALL filesystem I/O (data/ is FOUR hops up)
│           └── validators/
│               └── task.validator.js    # Pure validation — no I/O
├── data/                        # JSON file persistence (no database)
│   ├── commands.json            # Persistent storage for Quick Commands
│   ├── tasks.json               # Task items
│   ├── task-meta.json           # Metadata: types / statuses / priorities
│   └── task-meta.seeded.json    # Seed ledger — the default names ever seeded
├── public/                      # Static SPA assets served by Express
│   ├── index.html               # App Portal (launchpad at "/")
│   ├── terminal.html            # Standalone terminal view (orphaned duplicate)
│   ├── monitor-management/      # Monitor dashboard + its own terminal view
│   └── task-management/         # Task board (index.html + app.js, no build step)
├── tests/                       # Per-session structured test evidence
│   └── <SESSION_ID>/report.json
├── server.js                    # Core unified Express & WebSocket backend
└── package.json                 # Project dependencies
```

Both modules are active and complete. `task-management` follows the same
`routes → controllers → services` layering as `monitor-management`, with a pure
`validators/` layer; only its service touches the filesystem, and its route file holds no
path constant at all. `data/task-projects.json` no longer exists — the `Project` entity was
removed and tags now provide grouping.
