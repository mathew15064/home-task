const express = require('express');
const router = express.Router();
const metricsService = require('./services/metrics.service');
const dockerService = require('./services/docker.service');
const commandsService = require('./services/commands.service');
const { exec } = require('node:child_process');
const util = require('node:util');
const execAsync = util.promisify(exec);

router.get('/docker/containers', (req, res) => res.json(dockerService.getDockerContainers()));

router.post('/docker/action', async (req, res) => {
  const { id, action } = req.body;
  try {
    let cmd = `docker ${action} ${id}`;
    if (action === 'remove') cmd = `docker rm -f ${id}`;
    await execAsync(cmd);
    await dockerService.updateDockerCache();
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/docker/logs/:id', async (req, res) => {
  try {
    const { stdout, stderr } = await execAsync(`docker logs --tail 150 ${req.params.id}`);
    res.json({ logs: stdout || stderr || 'No logs available' });
  } catch (e) { res.json({ logs: e.stderr || e.stdout || e.message }); }
});

router.post('/process/kill', async (req, res) => {
  try {
    await execAsync(`kill -9 ${req.body.pid}`);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/commands', async (req, res) => res.json(await commandsService.readCommands()));
router.post('/commands', async (req, res) => {
  const { name, command, description } = req.body;
  const cmds = await commandsService.readCommands();
  const newCmd = { id: 'cmd_' + Math.random().toString(36).substring(2, 9), name, command, description };
  cmds.push(newCmd);
  await commandsService.writeCommands(cmds);
  res.json(newCmd);
});
router.put('/commands/:id', async (req, res) => {
  let cmds = await commandsService.readCommands();
  const idx = cmds.findIndex(c => c.id === req.params.id);
  cmds[idx] = { ...cmds[idx], ...req.body };
  await commandsService.writeCommands(cmds);
  res.json(cmds[idx]);
});
router.delete('/commands/:id', async (req, res) => {
  let cmds = await commandsService.readCommands();
  cmds = cmds.filter(c => c.id !== req.params.id);
  await commandsService.writeCommands(cmds);
  res.json({ success: true });
});
router.post('/commands/run', async (req, res) => {
  const { id, command } = req.body;
  let cmdToRun = command;
  if (id && !cmdToRun) {
    const cmds = await commandsService.readCommands();
    cmdToRun = cmds.find(c => c.id === id)?.command;
  }
  res.json(await commandsService.runCommand(cmdToRun));
});

module.exports = router;
