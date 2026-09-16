/**
 * Task-management data access layer.
 *
 * Owns ALL filesystem I/O for the module. Contains no HTTP concerns.
 *
 * ⚠️ PATH QUIRK — DO NOT "SIMPLIFY", AND DO NOT COPY THE LEVEL COUNT FROM ELSEWHERE.
 *
 *   The number of `../` hops depends on HOW DEEP the file sits:
 *
 *     src/modules/task-management/routes.js          -> '../../../data'    (3 hops)
 *     src/modules/task-management/controllers/x.js   -> '../../../../data' (4 hops)
 *     src/modules/task-management/services/x.js      -> '../../../../data' (4 hops)  <- THIS FILE
 *     src/modules/task-management/validators/x.js    -> (no I/O — never reads files)
 *
 *   This file lives one directory deeper than routes.js did, so it needs FOUR hops,
 *   not three. Using three here resolves to the nonexistent `src/data/`, which is the
 *   exact defect that made every endpoint return HTTP 500 before it was fixed.
 *   The repo root is the only directory containing `data/`.
 *
 * NOTE: a previous dead revision of this file hardcoded DATA_DIR as
 * '/home/temp/test_opencode/data', a path from a different machine. That constant was
 * deliberately deleted. Do not reintroduce an absolute path.
 */
const fs = require('node:fs/promises');
const path = require('node:path');

// services -> task-management -> modules -> src -> <repo root> -> data
const DATA_DIR = path.join(__dirname, '../../../../data');
const TASKS_FILE = path.join(DATA_DIR, 'tasks.json');
const META_FILE = path.join(DATA_DIR, 'task-meta.json');
/**
 * Seed ledger. Records every default entry name the seed has EVER introduced, so that
 * a later rename or deletion stays sticky. Without this, a renamed entry (Bug -> Defect)
 * would look identical to an absent one and would be resurrected on the next boot.
 */
const SEED_LEDGER_FILE = path.join(DATA_DIR, 'task-meta.seeded.json');

const DEFAULT_COLOR = '#8b9098';
const ACCENT_CYAN = '#4db8ff';

/** v1 default metadata. Add-only merge seeds — see seedMeta(). */
const DEFAULT_STATUSES = [
  { id: 1, name: 'To Do', color: DEFAULT_COLOR, order: 1 },
  { id: 2, name: 'Doing', color: ACCENT_CYAN, order: 2 },
  { id: 3, name: 'Done', color: '#2ecc71', order: 3 }
];
const DEFAULT_PRIORITIES = [
  { id: 1, name: 'Low', color: DEFAULT_COLOR, order: 1 },
  { id: 2, name: 'Normal', color: '#b8bcc4', order: 2 },
  { id: 3, name: 'High', color: '#f43f5e', order: 3 },
  { id: 4, name: 'Urgent', color: '#f43f5e', order: 4 }
];
const DEFAULT_TYPES = [
  { id: 1, name: 'Task', color: ACCENT_CYAN },
  { id: 2, name: 'Bug', color: '#f43f5e' },
  { id: 3, name: 'Feature', color: '#00ceb9' },
  { id: 4, name: 'Note', color: DEFAULT_COLOR },
  { id: 5, name: 'Idea', color: '#a855f7' }
];

// ---------------------------------------------------------------------------
// Low-level file helpers
// ---------------------------------------------------------------------------

/** Read + parse a JSON file, returning `fallback` when it is absent or empty. */
async function readJson(file, fallback) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

/**
 * Atomic write: serialise to `<file>.tmp` first, then rename over the target.
 * rename(2) is atomic on POSIX, so a crash can never leave a half-written JSON file
 * behind — the target holds either the old content or the new content, never a mix.
 */
async function writeJsonAtomic(file, data) {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

/** Copy `<file>` to `<file>.bak` once, if no backup exists yet. */
async function backupOnce(file) {
  const bak = `${file}.bak`;
  try {
    await fs.access(bak);
    return false; // already backed up — never overwrite an existing backup
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  try {
    await fs.copyFile(file, bak);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false; // nothing to back up
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Id generation
// ---------------------------------------------------------------------------

/** Random base36 suffix; collision-checked against existing ids. */
function randomSuffix() {
  return Math.random().toString(36).substring(2, 9);
}

function generateTaskId(existing) {
  const taken = new Set(existing.map((t) => t.id));
  let id;
  do {
    id = `task_${randomSuffix()}`;
  } while (taken.has(id));
  return id;
}

// ---------------------------------------------------------------------------
// Normalisation (lazy migration on read — idempotent)
// ---------------------------------------------------------------------------

/** Coerce a legacy CSV tag string into a clean, de-duplicated array. */
function normaliseTags(tags) {
  const list = Array.isArray(tags)
    ? tags
    : typeof tags === 'string'
      ? tags.split(',')
      : [];
  const out = [];
  for (const raw of list) {
    const value = String(raw).trim();
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

/**
 * Upgrade one task record to the current shape. Legacy `trackerId` becomes `typeId`.
 *
 * Deliberate exception to the previous additive-only rule: `projectId` is DROPPED,
 * because the Project entity was removed in favour of tags. No task can be lost —
 * only that one key is discarded, and the write path persists the cleaned record.
 */
function normaliseTask(task) {
  if (!task || typeof task !== 'object') return null;
  const next = { ...task };

  if (next.typeId === undefined && next.trackerId !== undefined) {
    next.typeId = next.trackerId;
  }
  if (next.typeId === undefined) next.typeId = 1;
  if (next.statusId === undefined) next.statusId = 1;
  if (next.priorityId === undefined) next.priorityId = 2;

  if (typeof next.subject !== 'string') next.subject = String(next.subject ?? '');
  if (typeof next.description !== 'string') next.description = '';
  if (typeof next.link !== 'string') next.link = '';
  // Project entity removed: the field is dropped, never rewritten. Persisted by the
  // next write; the read path already serves records without it.
  delete next.projectId;
  if (typeof next.dueDate !== 'string') next.dueDate = '';

  next.tags = normaliseTags(next.tags);

  if (!next.createdAt) next.createdAt = new Date().toISOString();
  if (!next.updatedAt) next.updatedAt = next.createdAt;

  // ids created by the old Date.now() route were integers; v1 ids are strings.
  if (next.id !== undefined && typeof next.id !== 'string') next.id = String(next.id);

  return next;
}

/**
 * Normalise one metadata collection: fill missing colour/order.
 *
 * IMPORTANT: this function NEVER adds defaults. Seeding is a separate, explicit step
 * (seedMeta) so that a normalise-on-read cannot resurrect an entry the user deleted.
 */
function normaliseCollection(list) {
  const source = Array.isArray(list) ? list : [];
  return source.map((entry, index) => ({
    ...entry,
    color: entry.color || DEFAULT_COLOR,
    order: entry.order === undefined ? index + 1 : entry.order
  }));
}

/**
 * Merge-add missing default entries into one collection.
 *
 * ADD-ONLY contract:
 *   - An entry is skipped when its name already exists in the collection
 *     (case-insensitive), so existing entries are never modified or recoloured.
 *   - An entry is ALSO skipped when its name appears in the seed ledger, which records
 *     every default ever seeded. This is what makes a rename sticky: after Bug -> Defect
 *     the name "Bug" is in the ledger, so it is not re-added, even though no entry
 *     currently bears that name. The same rule makes a deliberate deletion sticky.
 *
 * @param {object[]} existing  collection to append to (mutated)
 * @param {object[]} defaults  preset entries
 * @param {string[]} ledger    default names already seeded at some point in the past
 * @returns {string[]} names actually added
 */
function mergeDefaults(existing, defaults, ledger) {
  const have = new Set(existing.map((e) => String(e.name).toLowerCase()));
  const seen = new Set((Array.isArray(ledger) ? ledger : []).map((n) => String(n).toLowerCase()));
  const added = [];
  let nextId = existing.reduce((max, e) => Math.max(max, Number(e.id) || 0), 0) + 1;

  for (const preset of defaults) {
    const key = String(preset.name).toLowerCase();
    if (have.has(key)) continue;   // already present
    if (seen.has(key)) continue;   // previously seeded, then renamed or deleted -> sticky
    existing.push({ ...preset, id: nextId++ });
    have.add(key);
    seen.add(key);
    added.push(preset.name);
  }
  return added;
}

/** Read the seed ledger, tolerating an absent or malformed file. */
async function readLedger() {
  const raw = await readJson(SEED_LEDGER_FILE, null);
  if (!raw || typeof raw !== 'object') {
    return { types: [], statuses: [], priorities: [] };
  }
  return {
    types: Array.isArray(raw.types) ? raw.types : [],
    statuses: Array.isArray(raw.statuses) ? raw.statuses : [],
    priorities: Array.isArray(raw.priorities) ? raw.priorities : []
  };
}

/**
 * Seed metadata with any missing defaults. Called ONCE at boot, before serving.
 *
 * Idempotent and add-only. Re-running never duplicates, never overwrites, and never
 * resurrects an entry the user has renamed or deleted.
 *
 * @returns {object} collection -> names added in THIS run
 */
async function seedMeta() {
  const raw = await readJson(META_FILE, null);
  const meta = normaliseMeta(raw);
  const ledger = await readLedger();

  const report = {
    types: mergeDefaults(meta.types, DEFAULT_TYPES, ledger.types),
    statuses: mergeDefaults(meta.statuses, DEFAULT_STATUSES, ledger.statuses),
    priorities: mergeDefaults(meta.priorities, DEFAULT_PRIORITIES, ledger.priorities)
  };

  const totalAdded = report.types.length + report.statuses.length + report.priorities.length;
  if (!totalAdded) return report;

  // Re-index order so appended entries sort cleanly.
  for (const key of ['types', 'statuses', 'priorities']) {
    meta[key].forEach((entry, index) => { entry.order = index + 1; });
    ledger[key] = ledger[key].concat(report[key]);
  }

  await writeMeta(meta);
  await writeJsonAtomic(SEED_LEDGER_FILE, ledger);
  return report;
}

/**
 * Upgrade the metadata document to the v1 shape.
 * `trackers` is renamed to `types` outright (no alias retained) per the approved
 * decision; the pre-migration file is preserved as `task-meta.json.bak`.
 */
/**
 * Upgrade the metadata document to the v1 shape.
 *
 * This function is PURELY STRUCTURAL — it guarantees the three collection keys exist
 * as arrays and renames the legacy `trackers` key. It deliberately does NOT invent
 * entries: populating defaults is `seedMeta()`'s job, and keeping the two separate is
 * what allows the seed to report accurately and prevents defaults from being
 * reintroduced behind the user's back on every read.
 */
function normaliseMeta(meta) {
  const source = meta && typeof meta === 'object' ? meta : {};
  const next = { ...source };

  // Legacy key migration: `trackers` -> `types` (once; handled add-only by seedMeta).
  if (!Array.isArray(next.types)) {
    next.types = Array.isArray(source.trackers) ? source.trackers : [];
  }
  delete next.trackers;

  next.statuses = normaliseCollection(source.statuses);
  next.priorities = normaliseCollection(source.priorities);
  next.types = normaliseCollection(next.types);

  return next;
}

// ---------------------------------------------------------------------------
// Public CRUD
// ---------------------------------------------------------------------------

/** Read tasks, upgrading any legacy record in memory. Never writes. */
async function readTasks() {
  const raw = await readJson(TASKS_FILE, []);
  if (!Array.isArray(raw)) return [];
  return raw.map(normaliseTask).filter(Boolean);
}

/** Persist tasks atomically, normalising on the way out. */
async function writeTasks(tasks) {
  const clean = (Array.isArray(tasks) ? tasks : []).map(normaliseTask).filter(Boolean);
  await writeJsonAtomic(TASKS_FILE, clean);
  return clean;
}

/** Read metadata, normalising to the v1 shape (types/statuses/priorities). */
async function readMeta() {
  const raw = await readJson(META_FILE, null);
  return normaliseMeta(raw);
}

async function writeMeta(meta) {
  const clean = normaliseMeta(meta);
  await writeJsonAtomic(META_FILE, clean);
  return clean;
}

/** Create the one-shot .bak files. Safe to call repeatedly. */
async function ensureBackups() {
  const results = {};
  results.meta = await backupOnce(META_FILE);
  results.tasks = await backupOnce(TASKS_FILE);
  return results;
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

module.exports = {
  // paths
  DATA_DIR,
  TASKS_FILE,
  META_FILE,
  SEED_LEDGER_FILE,
  // defaults
  DEFAULT_TYPES,
  DEFAULT_STATUSES,
  DEFAULT_PRIORITIES,
  // low-level helpers
  readJson,
  writeJsonAtomic,
  backupOnce,
  ensureBackups,
  // ids
  generateTaskId,
  // normalisation
  normaliseTask,
  normaliseMeta,
  normaliseTags,
  // seeding
  seedMeta,
  mergeDefaults,
  // CRUD
  readTasks,
  writeTasks,
  readMeta,
  writeMeta
};

