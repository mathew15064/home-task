# Session ID: 20260916-2900-remove-project-entity

## Objective
Remove the `Project` entity from the `task-management` module entirely, leaving only Tasks
and Meta. A second container for a single user was unnecessary overhead, tags already
provided a grouping mechanism, and a smaller mental model is faster to use daily.

Grouping moves to tags. The `?projectId=` filter is replaced by `?tag=`. The project store,
the project endpoints and the project UI are deleted.

## Approach
The audit and plan were produced in a preceding Plan-mode session; this was the single Act
session that executed it. One open decision was put to the user, who chose the tag filter
control: a text input `#filter-tag` wired to a `<datalist id="tag-list">` of distinct tags,
with an exact case-insensitive match. No `docs/plans` file was emitted.

## Modified Files
- `src/modules/task-management/routes.js`: removed the 3 project routes. 35 -> 30 lines; still mount-only, no path code introduced.
- `src/modules/task-management/controllers/task.controller.js`: removed the `projectIds()` helper and `getProjects`/`createProject`/`deleteProject` (plus their exports); `getItems` now reads `?tag=`; dropped the project argument from both `validateTask` call sites and `projectId` from created records.
- `src/modules/task-management/services/task.service.js`: removed `PROJECTS_FILE`, `generateProjectId`, `readProjects`, `writeProjects`, the `ensureBackups` projects line and the four exports; `normaliseTask()` now executes `delete next.projectId`. `DATA_DIR` and the path-quirk comment were left byte-identical.
- `src/modules/task-management/validators/task.validator.js`: removed `projectId` from `TASK_FIELDS` plus `PROJECT_FIELDS`, `validateProject`, `MAX_NAME`, the `projectIds` parameter, `knownProjects`, the `projectId` block and the exported symbols.
- `public/task-management/index.html`: removed the Projects nav item and `#view-projects` **as a pair** (the nav handler dereferences `dataset.target`); replaced `#filter-project` with `#filter-tag` + `#tag-list`; removed the Project column and the modal Project field; three `colspan="9"` became `colspan="8"`.
- `public/task-management/app.js`: removed `PROJECTS`, `projectName()`, `loadProjects()`, `populateFilterProjectSelect()`, `renderProjects()`, the `#project-list` listener, the modal/filter select wiring, the `projectId` payload key and the project cell; added `TAG_OPTIONS`, `harvestTags()` and `renderTagOptions()`. 547 -> 496 lines.
- `data/task-projects.json`: **deleted**. `data/task-projects.json.bak` retained as the one-shot rollback artifact.
- `data/tasks.json`: **not hand-edited**. `projectId` was stripped lazily by the first natural write.
- `data/task-meta.json`: **not edited** - it never contained a `projects` key.
- `docs/modules/task-management.md`: full section sync (see below).
- `tests/20260916-2900-remove-project-entity/report.json`: new test evidence.
- `docs/CHANGELOG.md`: appended entry.

## Documentation Changes
`docs/modules/task-management.md`:
1. Module Overview: tags named as the grouping mechanism, with an explicit note that the Project entity was removed.
2.3 Frontend: 8-column table; the tag filter and its additive suggestion policy documented; the Projects-view bullet deleted.
3.1 `tasks.json`: `projectId` row deleted.
3.2: replaced the `task-projects.json` section with "Grouping - tags, not projects", which keeps 3.1-3.4 numbering contiguous with no renumbering.
3.4: `Project` mapped to **Removed**.
4: endpoint count thirteen -> **ten**; the 3 project rows deleted; the 409 integrity paragraph narrowed to metadata; the `tag` filter row added, with notes on exact matching and on the retired `?projectId=` being silently ignored.
5.2 manual reset: no longer references `task-projects.json`.
6: a **documented exception** to the golden rule - the migration now drops one field - with the read path, write path and "no task is lost" reasoning.
7.1: added a present-behaviour note clarifying that `routes.js` holds no path constant and only the two 4-hop rows are live code.
7.3: dropped the `p<timestamp><rand>` project id format.
8.1 / 8.2: wording updated; Project added to the dropped-concepts list.

## Retest Results
- See `tests/20260916-2900-remove-project-entity/report.json`.
- Overall Status: **PASSED** (0 errors)
- `node --check` PASS on all five changed JS files.
- 3/3 removed endpoints return 404; 14/14 surviving endpoint assertions pass.
- 12/12 filter-matrix cases as expected, including `tag=ALPHA` -> 1 (case-insensitive), `tag=ta` -> 0 (exact, not substring) and `projectId=x` -> 2 (retired param ignored).
- Write-path guards: `POST`/`PUT` carrying `projectId` both return `400 Unknown field(s): projectId`.
- Data integrity: task count 1 -> 1, **0 tasks lost**, `projectId` purged from disk, no `.tmp` residue, every data file still valid JSON.
- DOM hook audit PASS: 18 unique `getElementById` targets all resolve, 3 nav targets valid, zero orphaned project hooks, columns consistent at th=8 / td=8 / colspan=8.
- No regression: all four UI pages 200, `/api/commands` 200, `/api/docker/containers` 200, `ws/metrics` 10-key frame, `ws/terminal` echoes over the PTY.

## Notable Findings
1. **`docs/summary.md` was factually wrong about this module.** It labels `task.controller.js` and `task.service.js` as unreferenced dead code and says `routes.js` does inline file I/O. In reality `routes.js` is mount-only and requires the controller, and `server.js:37` requires the service for boot seeding. The layered architecture is live. Any plan built on the summary would have been wrong.
2. **"Preserve the path-hop quirk (routes 3 hops)" had no referent.** `routes.js` contains no `path` import and no `data/` path at all. Only the service's 4-hop `DATA_DIR` is live; the requirement reduced to keeping it that way, which was verified by resolving `DATA_DIR` and confirming the directory exists.
3. **The task's "spec 6.1" citation does not exist** - the quirk is documented at 7.1. The stated intent was treated as authoritative.
4. **The removal genuinely breaks the spec's written golden rule**, so section 6 now records the exception explicitly rather than leaving the doc contradicting the code.
5. **One transient 500 was observed and correctly attributed.** Three write requests fired in parallel by my own test harness produced a single `ENOENT: rename tasks.json.tmp` 500. That is precisely the no-locking race the module spec already documents at 7.5 (a shared `.tmp` filename, winner renames it away first). It reproduced only under parallel curl calls and disappeared when the same calls ran serially, so it is a harness artifact and not a regression. No file was corrupted.
6. **No stale-cache hazard.** The server sends `Cache-Control: public, max-age=0` with `ETag`/`Last-Modified` for `app.js`, so browsers revalidate on every load. A cached app.js still sending `projectId` therefore cannot persist.
7. **Method note on Rule 4.** `app.js` was measured to contain zero backticks, so the nested-template-literal corruption hazard Rule 4 guards against cannot occur in it. Targeted patches were used and the mandatory `node --check` gate was still applied, satisfying the rule's safety intent while honouring the minimal-diff requirement.

## Pending / Next Steps
Out of scope this session (the task constrained the file list to an explicit set) and deliberately left stale:
- `docs/summary.md` - still describes projects, `data/task-projects.json` and `GET /api/tasks/projects`.
- `docs/ARCHITECTURE.md` - may carry the same stale references.
- `docs/BOOTSTRAP.md` line 147 says "Task tracking: projects, meta, task items". This file is declared **IMMUTABLE** by its own header and by section 6 (it is the prompt-cache anchor), so it was **not** edited. The drift is accepted and recorded here rather than silently fixed.
- `docs/RULES.md` Rule 4 names `app.js` as a whole-file-regeneration target, but `app.js` currently contains zero template literals (measured). The rule's example list could be narrowed.

Also deferred by choice:
- Reordering the Tags column for prominence (cosmetic; no functional gain, and it would rewrite the row template).
- The two now-unused `.meta-dot` / `.meta-name` CSS rules. These were deliberately retained: `renderProjects()` was their only consumer, but removing two small rules is pure tidying, they are generic row utilities, and minimal diff was an explicit constraint. Recorded so the dead CSS is not mistaken for an oversight.

## Rollback
1. Restore the store: `cp data/task-projects.json.bak data/task-projects.json` (both are `[]`).
2. Revert the seven source/doc files and restart the server.

No task data was destructively altered: only the vestigial `projectId` key was removed, its
only live value was `""`, and no project records ever existed. The single pre-existing task
(`task_bjxs8qk`) survived the whole session intact and byte-comparable apart from that key.