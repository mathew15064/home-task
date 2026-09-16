const fs = require('node:fs/promises');
const path = require('node:path');
const { exec } = require('node:child_process');
const util = require('node:util');
const execAsync = util.promisify(exec);

const COMMANDS_FILE = path.join(__dirname, '../../../../data', 'commands.json');

async function readCommands() {
  try {
    const data = await fs.readFile(COMMANDS_FILE, 'utf8');
    return JSON.parse(data);
  } catch (e) { return []; }
}

async function writeCommands(commands) {
  await fs.writeFile(COMMANDS_FILE, JSON.stringify(commands, null, 2), 'utf8');
}

async function runCommand(cmdToRun) {
  const startTime = Date.now();
  try {
    const { stdout, stderr } = await execAsync(cmdToRun, { timeout: 30000, maxBuffer: 1024 * 1024 });
    return { success: true, stdout: stdout || '', stderr: stderr || '', exitCode: 0, durationMs: Date.now() - startTime };
  } catch (e) {
    return { success: false, stdout: e.stdout || '', stderr: e.stderr || e.message || 'Execution failed', exitCode: e.code || 1, durationMs: Date.now() - startTime };
  }
}

module.exports = { readCommands, writeCommands, runCommand };
