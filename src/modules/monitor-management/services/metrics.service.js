const os = require('node:os');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const { exec } = require('node:child_process');
const util = require('node:util');
const execAsync = util.promisify(exec);

let previousCpuStats = null;

function parseProcStatSync() {
  try {
    const data = fsSync.readFileSync('/proc/stat', 'utf8');
    const lines = data.split('\n');
    const cpus = [];
    let overall = null;
    for (const line of lines) {
      if (line.startsWith('cpu ')) {
        const parts = line.trim().split(/\s+/).slice(1).map(Number);
        overall = { user: parts[0], nice: parts[1], system: parts[2], idle: parts[3], iowait: parts[4], irq: parts[5], softirq: parts[6] };
      } else if (line.startsWith('cpu')) {
        const parts = line.trim().split(/\s+/).slice(1).map(Number);
        cpus.push({ user: parts[0], nice: parts[1], system: parts[2], idle: parts[3], iowait: parts[4], irq: parts[5], softirq: parts[6] });
      }
    }
    return { overall, cpus };
  } catch (e) { return { overall: null, cpus: [] }; }
}

function getCpuDetails() {
  const current = parseProcStatSync();
  if (!previousCpuStats || !current.overall) {
    previousCpuStats = current;
    return { overall: 0, cores: [] };
  }
  const calcDelta = (curr, prev) => {
    const idlePrev = prev.idle + prev.iowait;
    const idleCurr = curr.idle + curr.iowait;
    const nonIdlePrev = prev.user + prev.nice + prev.system + prev.irq + prev.softirq;
    const nonIdleCurr = curr.user + curr.nice + curr.system + curr.irq + curr.softirq;
    const prevTotal = idlePrev + nonIdlePrev;
    const currTotal = idleCurr + nonIdleCurr;
    const totalDiff = currTotal - prevTotal;
    const idleDiff = idleCurr - idlePrev;
    if (totalDiff === 0) return 0;
    const usage = ((totalDiff - idleDiff) / totalDiff) * 100;
    return Math.max(0, Math.min(100, parseFloat(usage.toFixed(1))));
  };
  const overall = calcDelta(current.overall, previousCpuStats.overall);
  const cores = current.cpus.map((core, i) => calcDelta(core, previousCpuStats.cpus[i]));
  previousCpuStats = current;
  return { overall, cores };
}

async function parseMemInfoAsync() {
  try {
    const data = await fs.readFile('/proc/meminfo', 'utf8');
    const lines = data.split('\n');
    const mem = {};
    for (const line of lines) {
      const parts = line.split(':');
      if (parts.length === 2) mem[parts[0].trim()] = parseInt(parts[1].trim().split(' ')[0], 10);
    }
    const totalKB = mem['MemTotal'] || 1;
    const freeKB = mem['MemFree'] || 0;
    const availableKB = mem['MemAvailable'] || freeKB;
    const buffersKB = mem['Buffers'] || 0;
    const cachedKB = mem['Cached'] || 0;
    const actualUsedKB = totalKB - availableKB;
    const buffCacheKB = buffersKB + cachedKB;
    const swapTotalKB = mem['SwapTotal'] || 0;
    const swapFreeKB = mem['SwapFree'] || 0;
    const swapUsedKB = swapTotalKB - swapFreeKB;
    return {
      memory: {
        total: (totalKB / 1024 / 1024).toFixed(2),
        used: (actualUsedKB / 1024 / 1024).toFixed(2),
        available: (availableKB / 1024 / 1024).toFixed(2),
        buffCache: (buffCacheKB / 1024 / 1024).toFixed(2),
        percent: parseFloat(((actualUsedKB / totalKB) * 100).toFixed(1))
      },
      swap: {
        total: (swapTotalKB / 1024 / 1024).toFixed(2),
        used: (swapUsedKB / 1024 / 1024).toFixed(2),
        percent: swapTotalKB > 0 ? parseFloat(((swapUsedKB / swapTotalKB) * 100).toFixed(1)) : 0
      }
    };
  } catch (e) {
    return {
      memory: { total: '0.00', used: '0.00', available: '0.00', buffCache: '0.00', percent: 0 },
      swap: { total: '0.00', used: '0.00', percent: 0 }
    };
  }
}

async function getDiskInfoAsync() {
  try {
    const { stdout } = await execAsync('df -k /', { timeout: 1000 });
    const lines = stdout.trim().split('\n');
    if (lines.length >= 2) {
      const parts = lines[1].replace(/\s+/g, ' ').split(' ');
      return {
        totalGB: (parseInt(parts[1], 10) / (1024 * 1024)).toFixed(2),
        usedGB: (parseInt(parts[2], 10) / (1024 * 1024)).toFixed(2),
        freeGB: (parseInt(parts[3], 10) / (1024 * 1024)).toFixed(2),
        percent: parseInt(parts[4].replace('%', ''), 10)
      };
    }
  } catch (e) {}
  return { totalGB: 0, usedGB: 0, freeGB: 0, percent: 0 };
}

async function getTopProcessesAsync() {
  try {
    const { stdout } = await execAsync('ps aux --sort=-%cpu', { timeout: 1500 });
    const lines = stdout.trim().split('\n').slice(1);
    return lines.map(line => {
      const parts = line.trim().split(/\s+/);
      return { user: parts[0], pid: parts[1], cpu: parseFloat(parts[2]), mem: parseFloat(parts[3]), name: parts.slice(10).join(' ') };
    });
  } catch (e) { return []; }
}

let lastNetCheckTime = Date.now();
let previousNetStats = null;

function getNetworkSpeedSync() {
  try {
    const data = fsSync.readFileSync('/proc/net/dev', 'utf8');
    const lines = data.split('\n');
    let totalRx = 0;
    let totalTx = 0;
    let totalRxPackets = 0;
    let totalTxPackets = 0;

    for (let i = 2; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const [iface, rest] = line.split(':');
      if (iface.trim() === 'lo') continue;
      const parts = rest.trim().split(/\s+/).map(Number);
      totalRx += parts[0];
      totalRxPackets += parts[1];
      totalTx += parts[8];
      totalTxPackets += parts[9];
    }

    const now = Date.now();
    const timeDiff = (now - lastNetCheckTime) / 1000;
    lastNetCheckTime = now;

    if (!previousNetStats || timeDiff <= 0) {
      previousNetStats = { rx: totalRx, tx: totalTx };
      return { rxSpeed: 0, txSpeed: 0 };
    }

    const rxSpeed = Math.max(0, parseFloat(((totalRx - previousNetStats.rx) / 1024 / timeDiff).toFixed(1)));
    const txSpeed = Math.max(0, parseFloat(((totalTx - previousNetStats.tx) / 1024 / timeDiff).toFixed(1)));
    previousNetStats = { rx: totalRx, tx: totalTx };

    return { rxSpeed, txSpeed };
  } catch (e) {
    return { rxSpeed: 0, txSpeed: 0 };
  }
}

function formatUptime(seconds) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hrs}h ${mins}m`;
}

module.exports = { getCpuDetails, parseMemInfoAsync, getDiskInfoAsync, getTopProcessesAsync, getNetworkSpeedSync, formatUptime };
