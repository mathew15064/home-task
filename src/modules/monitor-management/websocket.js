const pty = require('node-pty');
const url = require('node:url');
const os = require('node:os');
const metricsService = require('./services/metrics.service');
const dockerService = require('./services/docker.service');
const commandsService = require('./services/commands.service');

let lastNetDetails = { rxBytes: '0 MB', txBytes: '0 MB', rxPackets: 0, txPackets: 0, ip: '127.0.0.1' };

function setupWebSocket(wss) {
  wss.on('connection', (ws, req, query) => {
    if (!query || !query.target) return;
    if (ws._socket) ws._socket.setNoDelay(true);

    const target = query.target;
    let shell = 'bash';
    let args = [];

    if (target === 'host') {
      shell = '/bin/bash';
    } else if (target === 'container' && query.id) {
      shell = 'docker';
      args = ['exec', '-it', query.id, '/bin/sh'];
    } else {
      ws.close();
      return;
    }

    let ptyProcess;
    try {
      ptyProcess = pty.spawn(shell, args, {
        name: 'xterm-256color',
        cols: 80,
        rows: 24,
        env: process.env
      });
    } catch (e) {
      ws.send(`\r\nFailed to start terminal: ${e.message}\r\n`);
      ws.close();
      return;
    }

    ptyProcess.onData((data) => {
      if (ws.readyState === ws.OPEN) ws.send(data);
    });

    ptyProcess.onExit(() => {
      try { ptyProcess.kill(); } catch (e) {}
      if (ws.readyState === ws.OPEN) ws.close();
    });

    ws.on('message', (msg) => {
      try {
        const msgStr = msg.toString();
        if (msgStr.startsWith('{')) {
          const obj = JSON.parse(msgStr);
          if (obj.type === 'resize' && obj.cols && obj.rows) {
            ptyProcess.resize(obj.cols, obj.rows);
            return;
          }
        }
        ptyProcess.write(msgStr);
      } catch (e) { try { ptyProcess.write(msg); } catch (err) {} }
    });

    ws.on('close', () => { try { ptyProcess.kill(); } catch (e) {} });
  });
}

async function startMetricStream(ws) {
  const sendTick = async () => {
    if (ws.readyState === ws.OPEN) {
      const [cpu, net, mem, disk, procs, commands] = await Promise.all([
        metricsService.getCpuDetails(),
        metricsService.getNetworkSpeedSync(), 
        metricsService.parseMemInfoAsync(),
        metricsService.getDiskInfoAsync(),
        metricsService.getTopProcessesAsync(),
        commandsService.readCommands()
      ]);
      const loadAvg = os.loadavg();

      const payload = {
        cpu: {
          usage: cpu.overall,
          cores: cpu.cores,
          coreCount: cpu.cores.length,
          model: os.cpus()[0].model,
          speed: (os.cpus()[0].speed/1000).toFixed(2) + ' GHz',
          arch: os.arch(),
          loadAvg: loadAvg,
          uptime: os.uptime()
        },
        memory: mem.memory, swap: mem.swap, storage: disk, network: { ...net, details: lastNetDetails },
        system: { hostname: os.hostname(), platform: os.platform(), release: os.release(), uptime: metricsService.formatUptime(os.uptime()), load: loadAvg.join(',') },
        processes: procs, docker: dockerService.getDockerContainers(), commandsCount: commands.length,
        timestamp: new Date().toLocaleTimeString()
      };
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
    }
  };
  await sendTick();
  const interval = setInterval(sendTick, 1000);
  ws.on('close', () => clearInterval(interval));
}

module.exports = { setupWebSocket, startMetricStream };
