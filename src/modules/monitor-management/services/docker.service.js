const { exec } = require('node:child_process');
const util = require('node:util');
const execAsync = util.promisify(exec);

let cachedDockerData = [];

async function updateDockerCache() {
  try {
    const { stdout: psOut } = await execAsync('docker ps -a --no-trunc --format "{{json .}}"', { timeout: 2000 });
    const lines = psOut.trim().split('\n').filter(Boolean);
    const containers = lines.map(l => JSON.parse(l));

    let statsMap = {};
    try {
      const { stdout: statsOut } = await execAsync('docker stats --no-stream --format "{{json .}}"', { timeout: 2000 });
      const statLines = statsOut.trim().split('\n').filter(Boolean);
      for (const sLine of statLines) {
        const s = JSON.parse(sLine);
        statsMap[s.ID] = { cpu: s.CPUPerc, mem: s.MemUsage };
        statsMap[s.Name] = { cpu: s.CPUPerc, mem: s.MemUsage };
      }
    } catch (e) {}

    cachedDockerData = containers.map(c => {
      const stat = statsMap[c.ID] || statsMap[c.Names] || { cpu: '0.00%', mem: '0 / 0' };
      return {
        id: c.ID, name: c.Names, image: c.Image, state: c.State, status: c.Status,
        ports: c.Ports || '', cpu: stat.cpu, mem: stat.mem
      };
    });
  } catch (e) { cachedDockerData = []; }
}

setInterval(updateDockerCache, 3000);
updateDockerCache();

module.exports = { getDockerContainers: () => cachedDockerData, updateDockerCache };
