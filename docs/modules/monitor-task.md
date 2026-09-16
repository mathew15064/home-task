# Monitor Task Module Specification (`monitor-task.md`)

## 1. Module Overview
The `monitor-task` module provides a comprehensive, real-time Linux hardware monitoring web dashboard and system management tool running on Node.js. It features a Windows Task Manager-inspired interface complete with live rolling charts, an htop-style process inspector, native Docker container management, embedded Xterm.js web terminals, and a persistent custom Quick Commands runner.

## 2. System Architecture
### Backend (`server.js`)
- **Runtime:** Node.js (Standard Libraries: `node:os`, `node:fs/promises`, `node:child_process`, `node:url`, `node:http`).
- **Framework:** Express for static asset hosting and REST APIs.
- **Real-Time Metrics:** Async filesystem parsing of `/proc/stat`, `/proc/meminfo`, and `/proc/net/dev` combined with non-blocking child process polling.
- **Terminal PTY Streaming:** Powered by `node-pty` and WebSocket server (`ws`) with Nagle's algorithm disabled (`ws._socket.setNoDelay(true)`).

### Frontend (`public/index.html` & `public/terminal.html`)
- **UI & Styling:** Modern dark-mode Windows 11 Task Manager aesthetic using custom CSS and responsive drawer layout for viewports < 1024px.
- **Charts:** Chart.js with 60-second rolling sliding data windows.
- **Terminal Integration:** Xterm.js v5.3.0 + `xterm-addon-fit` with robust lifecycle disposal (`term.dispose()`) to eliminate duplicate keystroke accumulation.

## 3. Endpoints & Protocols
### REST API Routes
- `GET /api/docker/containers`: Returns JSON array of all active/stopped Docker containers enriched with live stats.
- `POST /api/docker/action`: Accepts `{ id, action }` where action is `start`, `stop`, `restart`, `pause`, `unpause`, or `remove`.
- `GET /api/docker/logs/:id`: Returns stdout/stderr from `docker logs --tail 200 <id>`.
- `POST /api/process/kill`: Accepts `{ pid }` and terminates the process via `kill -9`.
- `GET /api/commands`: Returns saved custom commands from `./data/commands.json`.
- `POST /api/commands`: Creates a new custom command.
- `PUT /api/commands/:id`: Updates an existing custom command.
- `DELETE /api/commands/:id`: Deletes a custom command.
- `POST /api/commands/run`: Executes a custom shell command asynchronously and returns stdout, stderr, exit code, and execution duration.

### WebSocket Protocols
- `/ws/metrics`: Broadcasts system performance metrics (CPU, Memory, Swap, Network, Processes, Docker) every 1000ms.
- `/ws/terminal`: Bidirectional PTY streaming. Query parameters:
  - `?target=host`: Spawns local `/bin/bash`.
  - `?target=container&id=<containerId>`: Spawns `docker exec -it <containerId> /bin/sh`.

## 4. Key Implementation Quirks & Guidelines
- **Event Loop Safety:** All `execSync` calls were purged and replaced with non-blocking async promises (`util.promisify(exec)`) and cached background polling (`updateDockerCache`).
- **Terminal Lifecycle:** When switching or closing terminal sessions, `term.dispose()` and `ws.close()` are invoked to prevent orphaned PTY processes and duplicated event listeners.
- **Memory Accuracy:** Linux RAM parsing directly reads `/proc/meminfo` to calculate available physical RAM (`MemAvailable`), page cache/buffers (`Buffers` + `Cached`), and accurate Swap utilization.
