/**
 * Task-management frontend controller.
 *
 * Vanilla JS - no framework, no bundler. Talks to /api/tasks (Session 1 backend).
 *
 * Endpoints used:
 *   GET    /api/tasks/meta          -> types / statuses / priorities
 *   GET    /api/tasks/items         -> task list (+ ?statusId= &tag= &q=)
 *   POST   /api/tasks/items         -> create
 *   PUT    /api/tasks/items/:id     -> full edit from the modal
 *   PATCH  /api/tasks/items/:id     -> partial inline update (status change)
 *   DELETE /api/tasks/items/:id     -> delete
 *
 * Ids are opaque strings (task_<base36>); they are never parsed or assumed numeric.
 */

const API = '/api/tasks';

/** Cached metadata so badge lookups do not refetch on every render. */
let META = { types: [], statuses: [], priorities: [] };
let TASKS = [];

/**
 * Distinct tag suggestions for the filter datalist. Harvested additively from every
 * fetched task list and never pruned, so the suggestion list cannot collapse while a
 * tag filter is active - that would hide the very tags being filtered by. Purely a
 * suggestion source: the filter input is free text.
 */
const TAG_OPTIONS = new Set();

/** Modal is in create mode unless an id is set here. */
let editingId = null;

// ---------------------------------------------------------------------------
// Sidebar navigation (preserved behaviour)
// ---------------------------------------------------------------------------
document.querySelectorAll('.nav-item').forEach((item) => {
  item.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((i) => i.classList.remove('active'));
    document.querySelectorAll('.view-section').forEach((s) => s.classList.remove('active'));
    item.classList.add('active');
    document.getElementById(item.dataset.target).classList.add('active');
    document.getElementById('top-title').innerText = item.innerText;
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Escape text before interpolating it into innerHTML. */
function esc(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Look up an entry by id within one of the metadata collections. */
function metaFind(collection, id) {
  const list = META[collection] || [];
  return list.find((entry) => Number(entry.id) === Number(id)) || null;
}

/** True when a YYYY-MM-DD date is strictly before today. */
function isOverdue(dueDate) {
  if (!dueDate) return false;
  const today = new Date();
  const iso = today.getFullYear() + '-' +
    String(today.getMonth() + 1).padStart(2, '0') + '-' +
    String(today.getDate()).padStart(2, '0');
  return dueDate < iso;
}

/** Render a coloured glass badge from a metadata entry. */
function badge(entry, fallbackText) {
  if (!entry) {
    return '<span class="badge">' + esc(fallbackText || '-') + '</span>';
  }
  const color = entry.color || 'var(--text-muted)';
  return '<span class="badge" style="border-color: ' + esc(color) + '; color: ' + esc(color) + ';">' + esc(entry.name) + '</span>';
}
// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

async function loadMeta() {
  const res = await fetch(API + '/meta');
  if (!res.ok) throw new Error('Failed to load metadata');
  META = await res.json();
}

/** Read the filter bar state into query params (server-side filtering). */
function currentFilters() {
  const params = new URLSearchParams();
  const activePill = document.querySelector('.btn-group button.active');
  if (activePill && activePill.dataset.statusId) {
    params.set('statusId', activePill.dataset.statusId);
  }
  const tagInput = document.getElementById('filter-tag');
  if (tagInput && tagInput.value.trim()) params.set('tag', tagInput.value.trim());
  const search = document.getElementById('filter-search');
  if (search && search.value.trim()) params.set('q', search.value.trim());
  return params;
}

/** Fetch tasks from the server, applying filters as query params. */
async function loadTasks() {
  const query = currentFilters().toString();
  const res = await fetch(API + '/items' + (query ? '?' + query : ''));
  if (!res.ok) throw new Error('Failed to load tasks');
  TASKS = await res.json();
  harvestTags(TASKS);
  renderTagOptions();
  renderTasks();
}

/** Add every tag seen in a fetched task list to the suggestion set (additive only). */
function harvestTags(tasks) {
  (tasks || []).forEach((task) => {
    (task.tags || []).forEach((tag) => TAG_OPTIONS.add(String(tag)));
  });
}

/** Write the collected tag suggestions into the filter datalist. */
function renderTagOptions() {
  const host = document.getElementById('tag-list');
  if (!host) return;
  host.innerHTML = Array.from(TAG_OPTIONS)
    .sort((a, b) => a.localeCompare(b))
    .map((tag) => '<option value="' + esc(tag) + '"></option>')
    .join('');
}

// ---------------------------------------------------------------------------
// Select population
// ---------------------------------------------------------------------------

function optionList(list) {
  return list.map((item) => '<option value="' + esc(item.id) + '">' + esc(item.name) + '</option>').join('');
}

/** Fill the modal select elements from cached metadata. */
function populateModalSelects() {
  document.getElementById('task-tracker').innerHTML = optionList(META.types);
  document.getElementById('task-status').innerHTML = optionList(META.statuses);
  document.getElementById('task-priority').innerHTML = optionList(META.priorities);
}

/** Inline status dropdown options for one row. */
function statusOptions(task) {
  return META.statuses.map((s) => {
    const selected = Number(s.id) === Number(task.statusId) ? ' selected' : '';
    return '<option value="' + esc(s.id) + '"' + selected + '>' + esc(s.name) + '</option>';
  }).join('');
}
// ---------------------------------------------------------------------------
// Table rendering
// ---------------------------------------------------------------------------

function renderTasks() {
  const tbody = document.getElementById('task-tbody');

  if (!TASKS.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state">No tasks yet - create one with &ldquo;+ New Task&rdquo;.</td></tr>';
    return;
  }

  const rows = TASKS.map((task) => {
    const type = metaFind('types', task.typeId);
    const status = metaFind('statuses', task.statusId);
    const priority = metaFind('priorities', task.priorityId);

    let dueCell = '<span class="muted-text">-</span>';
    if (task.dueDate) {
      const cls = isOverdue(task.dueDate) ? 'due-overdue' : '';
      dueCell = '<span class="' + cls + '">' + esc(task.dueDate) + '</span>';
    }

    const tags = (task.tags || [])
      .map((t) => '<span class="tag-chip">' + esc(t) + '</span>')
      .join(' ');

    let link = '<span class="muted-text">-</span>';
    if (task.link) {
      link = '<a class="link-icon" href="' + esc(task.link) + '" target="_blank" rel="noopener" title="' + esc(task.link) + '">&#128279;</a>';
    }

    let statusStyle = '';
    if (status && status.color) {
      statusStyle = ' style="border-color:' + esc(status.color) + ';color:' + esc(status.color) + ';"';
    }

    return [
      '<tr>',
      '  <td>' + esc(task.subject) + '</td>',
      '  <td>' + badge(type, task.typeId) + '</td>',
      '  <td><select class="status-select" data-status-id="' + esc(task.id) + '"' + statusStyle + '>' +
        statusOptions(task) + '</select></td>',
      '  <td>' + badge(priority, task.priorityId) + '</td>',
      '  <td>' + dueCell + '</td>',
      '  <td>' + (tags || '<span class="muted-text">-</span>') + '</td>',
      '  <td>' + link + '</td>',
      '  <td style="text-align:right;white-space:nowrap;">',
      '    <button class="action-btn" data-edit="' + esc(task.id) + '">Edit</button>',
      '    <button class="action-btn danger" data-delete="' + esc(task.id) + '">Delete</button>',
      '  </td>',
      '</tr>'
    ].join('');
  });

  tbody.innerHTML = rows.join('');
}
// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
const modal = document.getElementById('task-modal');
const formSubmitBtn = document.querySelector('#task-form button[type="submit"]');

function openModal(task) {
  editingId = task ? task.id : null;
  formSubmitBtn.textContent = task ? 'Save Changes' : 'Create Task';

  document.getElementById('task-subject').value = task ? task.subject : '';
  document.getElementById('task-description').value = task ? (task.description || '') : '';
  document.getElementById('task-link').value = task ? (task.link || '') : '';
  document.getElementById('task-due').value = task ? (task.dueDate || '') : '';
  document.getElementById('task-tags').value = task ? (task.tags || []).join(', ') : '';

  if (task) {
    document.getElementById('task-tracker').value = task.typeId === undefined ? '' : String(task.typeId);
    document.getElementById('task-priority').value = task.priorityId === undefined ? '' : String(task.priorityId);
    document.getElementById('task-status').value = task.statusId === undefined ? '' : String(task.statusId);
  } else {
    document.getElementById('task-form').reset();
    populateModalSelects();
  }

  modal.style.display = 'flex';
}

function closeModal() {
  modal.style.display = 'none';
  editingId = null;
}

document.getElementById('btn-open-modal').addEventListener('click', () => openModal(null));
document.getElementById('btn-close-modal').addEventListener('click', closeModal);
document.getElementById('btn-cancel-modal').addEventListener('click', closeModal);

// ---------------------------------------------------------------------------
// Create (POST) and full edit (PUT)
// ---------------------------------------------------------------------------
document.getElementById('task-form').addEventListener('submit', async (event) => {
  event.preventDefault();

  const typeValue = Number(document.getElementById('task-tracker').value);
  const statusValue = Number(document.getElementById('task-status').value);
  const priorityValue = Number(document.getElementById('task-priority').value);

  const payload = {
    subject: document.getElementById('task-subject').value.trim(),
    description: document.getElementById('task-description').value,
    link: document.getElementById('task-link').value.trim(),
    dueDate: document.getElementById('task-due').value,
    tags: document.getElementById('task-tags').value
  };
  if (typeValue) payload.typeId = typeValue;
  if (statusValue) payload.statusId = statusValue;
  if (priorityValue) payload.priorityId = priorityValue;

  const url = editingId ? API + '/items/' + encodeURIComponent(editingId) : API + '/items';
  const method = editingId ? 'PUT' : 'POST';

  try {
    const res = await fetch(url, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Request failed (' + res.status + ')');
    closeModal();
    await loadTasks();
  } catch (err) {
    alert(err.message);
  }
});
// ---------------------------------------------------------------------------
// Inline status change (PATCH), edit and delete - delegated from the table body
// ---------------------------------------------------------------------------
document.getElementById('task-tbody').addEventListener('change', async (event) => {
  const select = event.target.closest('.status-select');
  if (!select) return;

  const id = select.dataset.statusId;
  const statusId = Number(select.value);

  try {
    const res = await fetch(API + '/items/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statusId: statusId })
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Request failed (' + res.status + ')');
    await loadTasks();
  } catch (err) {
    alert(err.message);
    await loadTasks();
  }
});

document.getElementById('task-tbody').addEventListener('click', async (event) => {
  const editBtn = event.target.closest('[data-edit]');
  if (editBtn) {
    const task = TASKS.find((t) => t.id === editBtn.dataset.edit);
    if (task) openModal(task);
    return;
  }

  const delBtn = event.target.closest('[data-delete]');
  if (delBtn) {
    const id = delBtn.dataset.delete;
    const task = TASKS.find((t) => t.id === id);
    const label = task ? task.subject : id;
    if (!confirm('Delete task "' + label + '"? This cannot be undone.')) return;

    try {
      const res = await fetch(API + '/items/' + encodeURIComponent(id), { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Request failed (' + res.status + ')');
      await loadTasks();
    } catch (err) {
      alert(err.message);
    }
  }
});

// ---------------------------------------------------------------------------
// Filters (server-side)
// ---------------------------------------------------------------------------
document.querySelectorAll('.btn-group button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.btn-group button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    loadTasks();
  });
});

const filterTag = document.getElementById('filter-tag');
if (filterTag) {
  let tagTimer = null;
  filterTag.addEventListener('input', () => {
    clearTimeout(tagTimer);
    tagTimer = setTimeout(loadTasks, 220);
  });
}

const filterSearch = document.getElementById('filter-search');
if (filterSearch) {
  let searchTimer = null;
  filterSearch.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadTasks, 220);
  });
}


// ---------------------------------------------------------------------------
// Meta management - Types / Statuses / Priorities
// ---------------------------------------------------------------------------
const META_SECTIONS = [
  { key: 'types', label: 'Types' },
  { key: 'statuses', label: 'Statuses' },
  { key: 'priorities', label: 'Priorities' }
];

function renderMetaSections() {
  META_SECTIONS.forEach((section) => {
    const host = document.getElementById('meta-' + section.key);
    if (!host) return;

    const list = META[section.key] || [];
    const rows = list.map((entry) => [
      '<div class="meta-row">',
      '  <input type="color" class="meta-color" value="' + esc(entry.color || '#8b9098') + '" data-meta-color data-type="' + section.key + '" data-id="' + esc(entry.id) + '">',
      '  <input type="text" class="meta-name-input" value="' + esc(entry.name) + '" data-meta-name data-type="' + section.key + '" data-id="' + esc(entry.id) + '">',
      '  <button class="action-btn danger" data-meta-del data-type="' + section.key + '" data-id="' + esc(entry.id) + '">Delete</button>',
      '</div>'
    ].join(''));

    rows.push([
      '<div class="meta-row meta-add">',
      '  <input type="color" class="meta-color" value="#4db8ff" data-new-color="' + section.key + '">',
      '  <input type="text" class="meta-name-input" placeholder="New ' + section.label.slice(0, -1).toLowerCase() + '" data-new-name="' + section.key + '">',
      '  <button class="action-btn" data-meta-add="' + section.key + '">Add</button>',
      '</div>'
    ].join(''));

    host.innerHTML = rows.join('');
  });
}

/** Shared handler for the three meta sections' create / update / delete actions. */
async function metaRequest(method, path, payload) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (payload !== undefined) opts.body = JSON.stringify(payload);
  const res = await fetch(API + path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'Request failed (' + res.status + ')');
  return body;
}

async function refreshMeta() {
  await loadMeta();
  renderMetaSections();
  populateModalSelects();
  await loadTasks();
}

META_SECTIONS.forEach((section) => {
  const host = document.getElementById('meta-' + section.key);
  if (!host) return;

  // Create
  host.addEventListener('click', async (event) => {
    const addBtn = event.target.closest('[data-meta-add]');
    if (addBtn) {
      const type = addBtn.dataset.metaAdd;
      const nameInput = host.querySelector('[data-new-name="' + type + '"]');
      const colorInput = host.querySelector('[data-new-color="' + type + '"]');
      const name = nameInput.value.trim();
      if (!name) return alert('Name is required');
      try {
        await metaRequest('POST', '/meta/' + type, { name, color: colorInput.value });
        nameInput.value = '';
        await refreshMeta();
      } catch (err) { alert(err.message); }
      return;
    }

    // Delete
    const delBtn = event.target.closest('[data-meta-del]');
    if (delBtn) {
      const { metaType, id } = { metaType: delBtn.dataset.type, id: delBtn.dataset.id };
      const entry = (META[metaType] || []).find((e) => String(e.id) === String(id));
      if (!confirm('Delete "' + (entry ? entry.name : id) + '"?')) return;
      try {
        await metaRequest('DELETE', '/meta/' + metaType + '/' + encodeURIComponent(id));
        await refreshMeta();
      } catch (err) { alert(err.message); }
    }
  });

  // Update on change of either the name field or the colour picker
  host.addEventListener('change', async (event) => {
    const nameEl = event.target.closest('[data-meta-name]');
    const colorEl = event.target.closest('[data-meta-color]');
    const el = nameEl || colorEl;
    if (!el) return;

    const type = el.dataset.type;
    const id = el.dataset.id;
    const payload = {};
    if (nameEl) {
      const value = nameEl.value.trim();
      if (!value) { alert('Name cannot be empty'); await refreshMeta(); return; }
      payload.name = value;
    } else {
      payload.color = colorEl.value;
    }

    try {
      await metaRequest('PUT', '/meta/' + type + '/' + encodeURIComponent(id), payload);
      await refreshMeta();
    } catch (err) { alert(err.message); await refreshMeta(); }
  });
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
(async function init() {
  try {
    await loadMeta();
    populateModalSelects();
    renderMetaSections();
    await loadTasks();
  } catch (err) {
    document.getElementById('task-tbody').innerHTML =
      '<tr><td colspan="8" class="empty-state">Failed to load: ' + esc(err.message) + '</td></tr>';
  }
})();
