/**
 * Task-management HTTP boundary.
 *
 * Parses the request, delegates validation and data access, shapes the HTTP response.
 * Contains NO filesystem I/O (that belongs to the service) and no business rules
 * (those belong to the validator).
 *
 * Every handler is wrapped so that an unexpected fault becomes a structured
 * `500 { error }` response instead of an unhandled promise rejection.
 */
const service = require('../services/task.service');
const validator = require('../validators/task.validator');

/** Wrap an async handler so any thrown error becomes a JSON 500. */
function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[task-management]', err);
      res.status(500).json({ error: err.message || 'Internal server error' });
    }
  };
}

// ---------------------------------------------------------------------------
// Metadata
// ---------------------------------------------------------------------------

const getMeta = handler(async (req, res) => {
  res.json(await service.readMeta());
});

const addMetaItem = handler(async (req, res) => {
  const { type } = req.params;
  const result = validator.validateMetaItem(type, req.body);
  if (!result.ok) {
    return res.status(result.notFound ? 404 : 400).json({ error: result.error });
  }

  const meta = await service.readMeta();
  const collection = meta[type];
  if (!Array.isArray(collection)) {
    return res.status(404).json({ error: 'Invalid metadata type' });
  }

  const duplicate = collection.some(
    (item) => item.name.toLowerCase() === result.value.name.toLowerCase()
  );
  if (duplicate) {
    return res.status(409).json({ error: 'An entry with that name already exists' });
  }

  const nextId = collection.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
  const entry = {
    id: nextId,
    name: result.value.name,
    color: result.value.color || '#8b9098',
    order: collection.length + 1
  };
  collection.push(entry);
  await service.writeMeta(meta);
  res.status(201).json(entry);
});

/** Update a metadata entry's name and/or colour. */
const updateMetaItem = handler(async (req, res) => {
  const { type, id } = req.params;
  if (!validator.META_TYPES.includes(type)) {
    return res.status(404).json({ error: 'Invalid metadata type' });
  }

  const meta = await service.readMeta();
  const entry = meta[type].find((item) => String(item.id) === String(id));
  if (!entry) return res.status(404).json({ error: 'Entry not found' });

  const body = req.body || {};
  const unknown = Object.keys(body).filter((k) => !['name', 'color'].includes(k));
  if (unknown.length) {
    return res.status(400).json({ error: `Unknown field(s): ${unknown.join(', ')}` });
  }

  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return res.status(400).json({ error: 'name must be a non-empty string' });
    }
    const name = body.name.trim();
    const clash = meta[type].some(
      (item) => String(item.id) !== String(id) && item.name.toLowerCase() === name.toLowerCase()
    );
    if (clash) return res.status(409).json({ error: 'Another entry already uses that name' });
    entry.name = name;
  }

  if (body.color !== undefined) {
    if (typeof body.color !== 'string' || !body.color.trim()) {
      return res.status(400).json({ error: 'color must be a non-empty string' });
    }
    entry.color = body.color.trim();
  }

  await service.writeMeta(meta);
  res.json(entry);
});

/**
 * Delete a metadata entry.
 *   404 - unknown type or unknown entry
 *   409 - the entry is still referenced by one or more tasks
 *   200 - removed
 */
const deleteMetaItem = handler(async (req, res) => {
  const { type, id } = req.params;
  if (!validator.META_TYPES.includes(type)) {
    return res.status(404).json({ error: 'Invalid metadata type' });
  }

  const meta = await service.readMeta();
  const collection = meta[type];
  const idx = collection.findIndex((item) => String(item.id) === String(id));
  if (idx === -1) return res.status(404).json({ error: 'Entry not found' });

  // The task field that points at this collection.
  const field = { types: 'typeId', statuses: 'statusId', priorities: 'priorityId' }[type];
  const tasks = await service.readTasks();
  const inUse = tasks.filter((t) => Number(t[field]) === Number(id));
  if (inUse.length) {
    return res.status(409).json({
      error: `Still used by ${inUse.length} task(s). Reassign them first.`,
      count: inUse.length
    });
  }

  collection.splice(idx, 1);
  collection.forEach((item, i) => { item.order = i + 1; });
  await service.writeMeta(meta);
  res.json({ success: true });
});

// ---------------------------------------------------------------------------
// Task items
// ---------------------------------------------------------------------------

const getItems = handler(async (req, res) => {
  let tasks = await service.readTasks();
  const { tag, statusId, q } = req.query;

  if (tag) {
    const needle = String(tag).toLowerCase();
    tasks = tasks.filter((t) => (t.tags || []).some((x) => String(x).toLowerCase() === needle));
  }
  if (statusId !== undefined && statusId !== '') {
    tasks = tasks.filter((t) => Number(t.statusId) === Number(statusId));
  }
  if (q) {
    const needle = String(q).toLowerCase();
    tasks = tasks.filter((t) => String(t.subject).toLowerCase().includes(needle));
  }

  res.json(tasks);
});

const getItem = handler(async (req, res) => {
  const tasks = await service.readTasks();
  const task = tasks.find((t) => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  res.json(task);
});

const createItem = handler(async (req, res) => {
  const meta = await service.readMeta();

  const result = validator.validateTask(req.body, meta);
  if (!result.ok) return res.status(400).json({ error: result.error });

  const tasks = await service.readTasks();
  const now = new Date().toISOString();
  const task = {
    id: service.generateTaskId(tasks),
    subject: result.value.subject,
    description: result.value.description || '',
    link: result.value.link || '',
    typeId: result.value.typeId === undefined ? 1 : result.value.typeId,
    statusId: result.value.statusId === undefined ? 1 : result.value.statusId,
    priorityId: result.value.priorityId === undefined ? 2 : result.value.priorityId,
    dueDate: result.value.dueDate || '',
    tags: result.value.tags || [],
    createdAt: now,
    updatedAt: now
  };

  tasks.push(task);
  await service.writeTasks(tasks);
  res.status(201).json(task);
});

/**
 * Shared update path for PUT (full merge) and PATCH (partial).
 * `partial` only affects whether `subject` is mandatory.
 */
async function applyUpdate(req, res, partial) {
  const meta = await service.readMeta();

  const result = validator.validateTask(req.body, meta, partial);
  if (!result.ok) return res.status(400).json({ error: result.error });

  const tasks = await service.readTasks();
  const idx = tasks.findIndex((t) => t.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Task not found' });

  // Server-owned fields are never overwritten by the client.
  const existing = tasks[idx];
  const updated = { ...existing, ...result.value, updatedAt: new Date().toISOString() };
  updated.id = existing.id;
  updated.createdAt = existing.createdAt;

  tasks[idx] = updated;
  await service.writeTasks(tasks);
  res.json(updated);
}

const updateItem = handler((req, res) => applyUpdate(req, res, false));
const patchItem = handler((req, res) => applyUpdate(req, res, true));

const deleteItem = handler(async (req, res) => {
  const tasks = await service.readTasks();
  const idx = tasks.findIndex((t) => t.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Task not found' });

  tasks.splice(idx, 1);
  await service.writeTasks(tasks);
  res.json({ success: true });
});

module.exports = {
  getMeta,
  addMetaItem,
  updateMetaItem,
  deleteMetaItem,
  getItems,
  getItem,
  createItem,
  updateItem,
  patchItem,
  deleteItem
};
