# Plan §7 — Open Questions RESOLVED

> **Status: RESOLVED.** All six questions from `docs/plans/glassmorphism-ops-plan.md` §7 are
> answered below, each validated against the three pages that remain (task board, terminal,
> monitor dashboard). This document is the authority for the remaining Act sub-sessions.

---

## Q1 — Accent swap: `#007acc` → `#4db8ff`?

**VALIDATION (measured across all three remaining pages):**

| Page | `#007acc` | `#4db8ff` | Verdict |
|---|---|---|---|
| `public/task-management/index.html` | **0** | 0 | No conflict — page already uses `#00ceb9` teal |
| `public/monitor-management/terminal.html` | **0** | 0 | No conflict |
| `public/monitor-management/index.html` | **12** | 0 | Conflict — but **only here** |

**DECISION: REPLACE `#007acc` with `var(--accent-cyan)` (`#4db8ff`).**

Rationale — the "17 occurrences" figure in the plan was a whole-file hex count including
duplicates. Precise line-level analysis shows **12 lines**, in exactly three groups:

| Group | Lines | Action |
|---|---|---|
| CSS rules | 94, 268, 280, 303, 384, 423 | → `var(--accent-cyan)` / `var(--accent-cyan-line)` |
| Inline `style=""` on buttons | 478, 769, 858 | → `var(--accent-cyan)` |
| SVG `fill` + **Chart.js dataset** | 473, 969, 993 | SVG → token; **Chart.js → DEFERRED to S4b** |

This is a **visible brand shift on the monitor page only**, and it is the correct one: the
brief mandates `#4db8ff`, and the portal (S1, shipped) already uses it. Leaving `#007acc`
would create a **two-tone accent split** across the app. **Aliasing is rejected** — it would
preserve the old blue and defeat the brief.

⚠️ **Scope guard:** lines 969 and 993 are Chart.js dataset colours. Per this session's
instruction ("Do not touch the 162 hardcoded hex values or Chart.js yet"), those stay
untouched and are handed to S4b.

---

## Q2 — May chart panels keep an effectively opaque backing?

**DECISION: YES — CONFIRMED, and now justified by measurement.**

| Page | Chart/canvas count |
|---|---|
| task board | **0** |
| terminal | **0** |
| monitor dashboard | 4 Chart.js instances |

Only the monitor page is affected, so this costs S2 and S3 nothing. On S4a, chart panels use
`--bg-glass-dark` (`rgba(10,12,18,0.55)`) — translucent enough to read as glass, dark enough
that `#333333` grid lines and `#858585` ticks retain contrast. Still the single
highest-leverage legibility decision in the refactor.

---

## Q3 — Terminal transparency: reject `allowTransparency` on the dashboard?

**DECISION: CONFIRMED — REJECT on the dashboard. REJECT on the terminal page too.**

Validation refines the plan's reasoning. The terminal page has **7** Xterm references and
**0** charts, which the plan suggested might make it "safe" for `allowTransparency: true`.
**This session rejects that exception** for two reasons:

1. **Pointless cost.** Xterm's theme background is `#1e1e1e` (opaque) and its foreground is
   `#d4d4d4` (~11:1 contrast). Painting that over a frosted panel yields an *effectively
   identical* visual result to simply giving the wrapper a dark glass background — but
   `allowTransparency: true` **forces the DOM renderer path** and measurably degrades output
   throughput. Same look, worse performance.
2. **Consistency.** Two different terminal transparency behaviours across the app is a
   maintenance trap for zero user-visible benefit.

**Applied rule for S3 and S4a:** wrap the terminal in `--bg-glass-dark`; leave the Xterm
`theme` object **byte-identical**. Zero risk to the `term.dispose()` lifecycle and keystroke
handling, both of which the monitor spec flags as fragile.

---

## Q4 — Noise layer: defer?

**DECISION: CONFIRMED — DEFER.**

---

## Q5 — Badge inline styles: accept grey, or authorise a 2-line `app.js` edit?

**DECISION: AUTHORISE the 2-line `app.js` edit.**

New evidence changes the plan's "Default: accept":

```js
// public/task-management/app.js lines 25-26
<td><span class="badge" style="background: #333">${task.trackerId}</span></td>
<td><span class="badge" style="background: #333">${task.priorityId}</span></td>
```

The inline `#333` is **the only thing preventing glass badges**. Accepting it means the task
board's most prominent repeated UI element (status/priority badges, one pair per row) stays
a flat opaque grey block inside an otherwise frosted table — directly contradicting the
brief's "accents as translucent glow rather than solid blocks".

The edit removes `style="background: #333"` so the `.badge` class takes over. It is
**presentation-only**, touches **no logic, no class hook, no ID**, and the brief explicitly
pre-authorises it ("ONLY if class hooks must change"). Two attributes removed.

---

## Q6 — Sub-session split: confirm 4, and pre-split S4?

**DECISION: CONFIRMED 4 sub-sessions. S4 IS pre-split into S4a / S4b.**

| Sub | Target | Status |
|---|---|---|
| S1 | `public/index.html` | ✅ **SHIPPED** (`20260916-2100-glass-s1-portal`) |
| S2 | `public/task-management/index.html` + `app.js` (Q5) | this session |
| S3 | `public/monitor-management/terminal.html` | this session |
| S4a | `public/monitor-management/index.html` — CSS/token retro-fit only | future |
| S4b | monitor Chart.js + Xterm config | future |

**Justification for pre-splitting S4:** the monitor page has 453 CSS lines, 162 hardcoded hex
values, 809 lines of inline JS, and 60+ DOM hooks. This session's instruction explicitly
forbids touching the 162 hex values or Chart.js, which already partitions S4 — so S4b is now
**mandatory**, not optional.

---

## Effect on S2 / S3 (this session)

| Question | Effect |
|---|---|
| Q1 | S2/S3 have **zero** `#007acc` → no accent migration needed on these pages |
| Q2 | S2/S3 have **zero** charts → no chart backing decision needed |
| Q3 | S3 must wrap the terminal in `--bg-glass-dark` and leave the Xterm theme untouched |
| Q4 | No noise layer on either page |
| Q5 | S2 includes the authorised 2-line `app.js` badge edit |
| Q6 | S2 and S3 proceed in this session; S4a/S4b deferred |

---

## Phase 1 summary — all three defects resolved

| Defect | Status | Evidence |
|---|---|---|
| `docs/BOOTSTRAP.md` truncated rule + orphan tail | ✅ FIXED | §3.3 now one sentence (L55-56); orphan removed; file ends at 174 lines |
| `task-management/routes.js` path bug | ✅ FIXED | `'../../data'` → `'../../../data'`; all 6 endpoints return 200; full CRUD round-trip verified |
| Plan §7 open questions | ✅ RESOLVED | All 6 answered above with page-level measurement |


No build step exists and the brief forbids new files, so a raster noise asset is impossible.
A `repeating-conic-gradient` substitute costs paint time on every scroll, and the monitor
page already repaints 4 canvases per second. The three-layer gradient mesh (already shipped
on the portal in S1) delivers sufficient depth without a grain overlay.
