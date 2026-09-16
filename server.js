const express = require('express');
const http = require('node:http');
const { WebSocketServer } = require('ws');
const path = require('node:path');
const url = require('node:url');

const monitorRouter = require('./src/modules/monitor-management/routes');
const taskRouter = require('./src/modules/task-management/routes');
const { setupWebSocket, startMetricStream } = require('./src/modules/monitor-management/websocket');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

const PORT = process.env.PORT || 3005;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api', monitorRouter);
app.use('/api/tasks', taskRouter);

server.on('upgrade', (req, socket, head) => {
  const parsedUrl = url.parse(req.url, true);
  if (parsedUrl.pathname === '/ws/terminal') {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, parsedUrl.query));
  } else {
    wss.handleUpgrade(req, socket, head, async (ws) => {
      await startMetricStream(ws);
    });
  }
});

setupWebSocket(wss);

// ---- boot-time metadata seeding (add-only, idempotent) ----------------------
const taskService = require('./src/modules/task-management/services/task.service');

async function bootSeed() {
  try {
    const report = await taskService.seedMeta();
    const added = [
      ...report.types.map((n) => `types:${n}`),
      ...report.statuses.map((n) => `statuses:${n}`),
      ...report.priorities.map((n) => `priorities:${n}`)
    ];
    if (added.length) {
      console.log(`[task-management] seed added ${added.length} metadata entr${added.length === 1 ? 'y' : 'ies'}: ${added.join(', ')}`);
    } else {
      console.log('[task-management] seed: metadata complete, nothing to add');
    }
  } catch (err) {
    // A seed failure must not prevent the dashboard from starting.
    console.error('[task-management] seed failed:', err.message);
  }
}

bootSeed().then(() => {
  server.listen(PORT, () => {
    console.log(`Task Manager Modularized Dashboard running at http://localhost:${PORT}`);
  });
});
