/**
 * Task-management input validation.
 *
 * Pure functions — no I/O, no HTTP, no filesystem access. The controller supplies the
 * current metadata so reference fields (typeId/statusId/priorityId) can be
 * checked for existence.
 *
 * Uniform contract:
 *   { ok: true,  value: <normalised fields> }
 *   { ok: false, error: '<message>' }        -> controller maps to HTTP 400
 *
 * Unknown fields are REJECTED rather than silently dropped, which replaces the previous
 * blind `{ ...req.body }` spread.
 */

/** The exact writable field set for a task. Anything else is an error. */
const TASK_FIELDS = [
  'subject',
  'description',
  'link',
  'typeId',
  'statusId',
  'priorityId',
  'dueDate',
  'tags'
];

/** Fields the server owns; silently ignored if a client sends them. */
const SERVER_OWNED = ['id', 'createdAt', 'updatedAt'];

/** Whitelist for POST /meta/:type — blocks prototype pollution and arbitrary keys. */
const META_TYPES = ['types', 'statuses', 'priorities'];

const MAX_SUBJECT = 200;
const MAX_DESCRIPTION = 10000;
const MAX_LINK = 2000;

/** Reject keys not in `allowed`. Server-owned fields are ignored, not errors. */
function findUnknownKeys(body, allowed) {
  const unknown = [];
  for (const key of Object.keys(body)) {
    if (allowed.includes(key)) continue;
    if (SERVER_OWNED.includes(key)) continue;
    unknown.push(key);
  }
  return unknown;
}

/** True when `value` matches YYYY-MM-DD and is a real calendar date. */
function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

/** True when the string parses as an http(s) URL. */
function isHttpUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  return parsed.protocol === 'http:' || parsed.protocol === 'https:';
}

/** Coerce a CSV string or array into a clean, de-duplicated array of tags. */
function parseTags(tags) {
  const list = Array.isArray(tags) ? tags : typeof tags === 'string' ? tags.split(',') : [];
  const out = [];
  for (const raw of list) {
    const value = String(raw).trim();
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

/** Look up a numeric id inside a metadata collection. */
function idExists(collection, id) {
  if (!Array.isArray(collection)) return false;
  return collection.some((entry) => Number(entry.id) === Number(id));
}


/**
 * Validate a task payload.
 * @param {object} body      request body
 * @param {object} meta      current metadata { types, statuses, priorities }
 * @param {boolean} partial  true for PATCH — every field becomes optional
 */
function validateTask(body, meta, partial = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object' };
  }

  const unknown = findUnknownKeys(body, TASK_FIELDS);
  if (unknown.length) {
    return { ok: false, error: `Unknown field(s): ${unknown.join(', ')}` };
  }

  const value = {};
  const types = (meta && meta.types) || [];
  const statuses = (meta && meta.statuses) || [];
  const priorities = (meta && meta.priorities) || [];

  // --- subject: required on create, optional on patch (but never empty if sent) ---
  if (body.subject === undefined) {
    if (!partial) return { ok: false, error: 'subject is required' };
  } else {
    if (typeof body.subject !== 'string') {
      return { ok: false, error: 'subject must be a string' };
    }
    const subject = body.subject.trim();
    if (!subject) return { ok: false, error: 'subject is required' };
    if (subject.length > MAX_SUBJECT) {
      return { ok: false, error: `subject must be at most ${MAX_SUBJECT} characters` };
    }
    value.subject = subject;
  }

  // --- description ---
  if (body.description !== undefined) {
    if (typeof body.description !== 'string') {
      return { ok: false, error: 'description must be a string' };
    }
    if (body.description.length > MAX_DESCRIPTION) {
      return { ok: false, error: `description must be at most ${MAX_DESCRIPTION} characters` };
    }
    value.description = body.description;
  }

  // --- link: optional, but must be a real http(s) URL when non-empty ---
  if (body.link !== undefined) {
    if (typeof body.link !== 'string') {
      return { ok: false, error: 'link must be a string' };
    }
    const link = body.link.trim();
    if (link.length > MAX_LINK) {
      return { ok: false, error: `link must be at most ${MAX_LINK} characters` };
    }
    if (link && !isHttpUrl(link)) {
      return { ok: false, error: 'link must be a valid http(s) URL' };
    }
    value.link = link;
  }

  // --- reference ids present in metadata ---
  const references = [
    ['typeId', types, 'typeId does not match an existing type'],
    ['statusId', statuses, 'statusId does not match an existing status'],
    ['priorityId', priorities, 'priorityId does not match an existing priority']
  ];
  for (const [field, collection, message] of references) {
    if (body[field] === undefined) continue;
    const raw = body[field];
    if (typeof raw !== 'number' && typeof raw !== 'string') {
      return { ok: false, error: `${field} must be a number` };
    }
    const num = Number(raw);
    if (!Number.isInteger(num)) return { ok: false, error: `${field} must be an integer` };
    if (!idExists(collection, num)) return { ok: false, error: message };
    value[field] = num;
  }

  // --- dueDate: optional, YYYY-MM-DD, must be a real date ---
  if (body.dueDate !== undefined) {
    if (typeof body.dueDate !== 'string') {
      return { ok: false, error: 'dueDate must be a string' };
    }
    const dueDate = body.dueDate.trim();
    if (dueDate && !isRealDate(dueDate)) {
      return { ok: false, error: 'dueDate must be a valid YYYY-MM-DD date' };
    }
    value.dueDate = dueDate;
  }

  // --- tags: optional, CSV string or array ---
  if (body.tags !== undefined) {
    if (typeof body.tags !== 'string' && !Array.isArray(body.tags)) {
      return { ok: false, error: 'tags must be a string or an array' };
    }
    value.tags = parseTags(body.tags);
  }

  return { ok: true, value };
}

/**
 * Validate a metadata item for POST /meta/:type.
 * `type` is whitelisted to prevent prototype pollution via __proto__ or arbitrary keys.
 */
function validateMetaItem(type, body) {
  if (!META_TYPES.includes(type)) {
    return { ok: false, notFound: true, error: 'Invalid metadata type' };
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object' };
  }
  if (typeof body.name !== 'string' || !body.name.trim()) {
    return { ok: false, error: 'name is required' };
  }

  const value = { name: body.name.trim() };
  if (body.color !== undefined) {
    if (typeof body.color !== 'string') {
      return { ok: false, error: 'color must be a string' };
    }
    value.color = body.color.trim();
  }
  return { ok: true, value };
}

module.exports = {
  TASK_FIELDS,
  META_TYPES,
  SERVER_OWNED,
  validateTask,
  validateMetaItem,
  parseTags,
  isRealDate,
  isHttpUrl
};

