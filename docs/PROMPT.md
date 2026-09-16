# Prompt Template (`PROMPT.md`)

Canonical prompt template for starting a new agent session on this project. Copy the
template below, fill in the placeholders, and paste it as the first message.

**Why this structure:** the DeepSeek API caches by prefix. Layer 1 is byte-identical on
every session, so it is a guaranteed cache hit; layers 2 and 3 vary and are therefore
placed last so they cannot invalidate the cached prefix.

---

## The Template

```text
[ROLE]
You are a senior engineer agent working on the Task Manager Modularized Dashboard.

FIRST, before doing anything else, read in this exact order:
  1. docs/BOOTSTRAP.md      (immutable rules — read first, every session)
  2. docs/RULES.md          (engineering law — authoritative)
  3. docs/summary.md        (one-page context handoff)
  4. docs/modules/<MODULE_NAME>.md

Do not skip a step and do not begin execution until all four are read.

[CONSTRAINTS — mandatory on every change]
- Minimal diff. Do NOT rewrite whole files if a targeted patch is enough.
- FORBIDDEN for exploration: `tree`, `ls`, `cat`.
  Use `find`, `grep`, `head`, `tail`, `sed -n`.
- DO NOT read node_modules/, dist/, build/, *.lock, package-lock.json.
- DO NOT dump whole large files — read only the relevant range.
- Follow the module layering standard: routes.js -> controllers/ -> services/.
- All code, docs, spec files, changelog entries, and internal reasoning MUST be English.
- Every change MUST end with all three artifacts:
    (a) tests/<SESSION_ID>/report.json
    (b) docs/logs/<SESSION_ID>.md
    (c) an appended entry in docs/CHANGELOG.md (Timestamp / Module / Type / Summary)
  A change without (a)+(b)+(c) is an INCOMPLETE change.

[CONTEXT — files to read for this task]
<CONTEXT_FILES>

[VERIFY]
- Run the full retest: /api/*, /ws/metrics, /ws/terminal, Docker CRUD, Commands CRUD, UI.
- Start the server if needed and confirm it boots.
- Write tests/<SESSION_ID>/report.json with pass/fail per item.

[OUTPUT FORMAT]
- Begin with: "Read BOOTSTRAP.md, RULES.md and summary.md. Starting TASK 1."
- For each task: print the diff / replacement, then "TASK N done. Moving to TASK N+1."
- Finish with a summary of deliverables and pass/fail status.

[SESSION]
- Session ID: <SESSION_ID>
- Date: <YYYY-MM-DD>
- Module: <MODULE_NAME>

[TASK]
<TASK_DESCRIPTION>
```

---

## Layer Reference

### LAYER 1 — Immutable Prefix
Everything from `[ROLE]` through `[OUTPUT FORMAT]`. **Never edit these lines between
sessions.** This layer references `docs/BOOTSTRAP.md` as the source of truth rather than
duplicating it, so rule changes propagate by editing `BOOTSTRAP.md` alone.

### LAYER 2 — Context
Populated by `<CONTEXT_FILES>`. List **paths only — never paste file contents**, because
pasted contents are bulky, go stale, and inflate input cost. Example:

```
[CONTEXT — files to read for this task]
- src/modules/task-management/routes.js      (current route shape)
- docs/modules/task-management.md            (spec to update)
- data/tasks.json                            (current store state)
```

### LAYER 3 — Session Metadata + Task
`[SESSION]` and `[TASK]` sit at the very bottom. These are the only per-session values —
session ID, date, module, and the task description — so a new session changes only these
lines and the cached prefix above survives untouched.

---

## Placeholders

| Placeholder | Meaning | Example |
|---|---|---|
| `<SESSION_ID>` | Session identifier, matches the log and test-report directory | `20260916-1900-doc-restructure` |
| `<MODULE_NAME>` | Module being worked on; must match `docs/modules/<MODULE_NAME>.md` | `task-management` |
| `<CONTEXT_FILES>` | Bulleted list of file paths to read (paths only) | see Layer 2 |
| `<TASK_DESCRIPTION>` | The actual work request, with numbered subtasks if multi-part | see below |
| `<YYYY-MM-DD>` | Session date | `2026-09-16` |

---

## Worked Example

```text
[SESSION]
- Session ID: 20260916-1900-task-validation
- Date: 2026-09-16
- Module: task-management

[TASK]
Add validation to the task item endpoints:
  1. Require a non-empty `subject` on POST /api/tasks/items; return 400 otherwise.
  2. Write an `updatedAt` ISO timestamp on PUT /api/tasks/items/:id.
  3. Confirm no regression in the existing six endpoints.
```

---

## Notes

- If a session touches multiple modules, list each module spec in `<CONTEXT_FILES>` and
  note the primary module in `[SESSION]`.
- Keep `[TASK]` specific and numbered. Vague tasks produce scope creep, which conflicts
  with the minimal-diff constraint.
- This file is a template and may evolve. `docs/BOOTSTRAP.md` is the immutable anchor.
