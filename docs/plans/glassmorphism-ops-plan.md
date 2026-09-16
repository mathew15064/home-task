# Glassmorphism Ops — Audit, Token System & Refactor Plan

> **Status: PLAN ONLY.** No CSS was written, no HTML edited, no class renamed. This is the
> input for the next Act session.

**Scope:** `public/` cross-module UI layer (4 HTML pages + 1 JS file).
**Theme:** Dark-first glassmorphism. "Ops" density preserved. Reference spirit: Linear,
Vercel dashboard, Raycast — not iOS.

---

## 1. Audit

### 1.1 File inventory & style-block topology

| File | Lines | `<style>` block | Style lines | External CSS | Bundler |
|---|---|---|---|---|---|
| `public/index.html` (portal) | 209 | L7–L157 | **150** | none | none |
| `public/monitor-management/index.html` | 1694 | L12–L465 | **453** | `xterm.css` (CDN) | none |
| `public/monitor-management/terminal.html` | 113 | L11–L43 | **32** | `xterm.css` (CDN) | none |
| `public/task-management/index.html` | 169 | L7–L65 | **58** | none | none |
| `public/task-management/app.js` | 31 | — | — | — | none |
| `public/terminal.html` (orphan) | 113 | L11–L43 | 32 | `xterm.css` (CDN) | none |

**Key structural finding:** every page carries its **own inline `<style>` block**. There is
**no shared stylesheet**. Any token system must therefore be **duplicated per page**
(the portal already proves this works — see 1.3). There is no build step, so no
preprocessing is available.

**Inline `<script>` blocks (JS lives here, not in separate files):**

| File | Script range | Notes |
|---|---|---|
| `public/monitor-management/index.html` | L884–L1692 (**809 lines**) | All dashboard logic, Chart.js config, Xterm theme |
| `public/monitor-management/terminal.html` | L54–L111 | PTY client |
| `public/task-management/index.html` | — | external `app.js` at L168 |
| `public/index.html` | none | portal is static markup |

**No Bootstrap-like utility framework is used.** The pages use hand-authored semantic
classes (`.pill`, `.badge`, `.nav-item`, `.card`, `.modal`). There are however **inline
`style=""` attributes** in the monitor page (e.g. L619) which are layout-only, out of scope.

### 1.2 Design-token adoption state (the critical asymmetry)

| File | `var(--…)` uses | hardcoded hex | `rgba()` uses |
|---|---|---|---|
| `public/index.html` (portal) | **17** | 10 | 1 |
| `public/monitor-management/index.html` | **0** | **162** | 18 |
| `public/task-management/index.html` | **0** | **56** | 4 |
| `public/monitor-management/terminal.html` | **0** | 11 | 0 |

**Only the portal has a `:root` token block** (9 variables, L8–L16). The other three pages
are **100% hardcoded**. This is the single most important fact for planning: the portal is
a cheap restyle; the monitor page is an expensive one.

### 1.3 Existing portal tokens (only precedent — extend, do not replace)

```css
/* public/index.html L8–L16 — ALREADY EXISTS, 9 vars */
--bg-primary: #1e1e1e;    --bg-secondary: #252526;   --bg-tertiary: #1e1e1e;
--border-color: #333333;  --text-primary: #e0e0e0;   --text-secondary: #cccccc;
--accent-color: #4db8ff;  --accent-hover: #00ceb9;   --card-bg: #252526;
```


### 1.4 Hardcoded colour palette found (monitor page, top frequencies)

| Colour | Count | Role | Glass action |
|---|---|---|---|
| `#858585` | 20 | muted text / chart ticks | → `--text-muted` |
| `#007acc` | 17 | **accent (VS Code blue)** | → `--accent-cyan` ⚠️ **not** the brief's cyan |
| `#fff` | 15 | headings, active text | → `--text-primary` |
| `#333` / `#333333` | 14 + 8 | panel borders, bar tracks | → `--border-glass` / `--track` |
| `#1e1e1e` | 14 | canvas + table bg | → `--bg-canvas` |
| `#f43f5e` | 11 | danger/red | keep, add glow |
| `#252526` | 5 | **panel surface** | → `--bg-glass-*` |
| `#4ec9b0` | 7 | teal (net up) | ≈ `--accent-teal` |
| `#107c41` | 7 | green (CPU fill) | keep |
| `#9cdcfe`, `#ce9178`, `#cca700`, `#a855f7`, `#d4d4d4` | 3–6 each | syntax-ish accents | keep, glow |

⚠️ **Palette conflict to resolve:** the monitor page's primary accent is **`#007acc`
(VS Code blue)** used 17×, while the brief mandates **`#4db8ff` (cyan)**. These are
visually different. Replacing `#007acc` → `#4db8ff` is a **deliberate, visible change**
across active pills, hover states and button hovers. Confirm intent before Act.

### 1.5 JS dependency map — **DO NOT BREAK THESE**

Extracted by grepping every page's inline `<script>` and `app.js`.

**A. `public/task-management/app.js`** (external file):

| Hook type | Value | Line |
|---|---|---|
| `querySelectorAll` | `.nav-item` | 1, 3 |
| `querySelectorAll` | `.view-section` | 4 |
| `classList` add/remove | `active` | 3, 4, 5, 6 |
| `getElementById` | `top-title` | 7 |
| `getElementById` | `task-modal` | 11 |
| `getElementById` | `btn-open-modal` | 12 |
| `getElementById` | `btn-close-modal` | 13 |
| `getElementById` | `btn-cancel-modal` | 14 |
| `getElementById` | `task-tbody` | 19 |
| **`item.dataset.target`** | dynamic id lookup | 6 |
| **generated `class="badge"`** | injected in row template | 25, 26 |
| **generated `class="action-btn"`** | injected in row template | 28 |
| **inline `style="background: #333"`** | injected on badges | 25, 26 |
| **`modal.style.display = 'flex'`** | JS drives modal visibility directly | 12–14 |

🔴 **Two hard constraints from this file:**
1. `app.js` sets `modal.style.display = 'flex'`. Any glass modal CSS **must** remain
   compatible with `display: flex` toggled from JS — do not switch the modal to
   `display: grid` or `visibility`-only toggling.
2. Badge colours are injected as **inline `style="background: #333"`** from JS. A CSS
   `.badge { background: … }` rule will **lose** to the inline style. Glass badges
   therefore require **either** accepting the grey inline colour **or** a JS change
   (which the brief forbids unless unavoidable).

**B. `public/monitor-management/index.html`** — 60+ `getElementById` hooks (all IDs,
preserved by the brief). Class hooks:

| Hook | Value | Notes |
|---|---|---|
| `querySelectorAll` | `.tab-view` | view switching |
| `querySelectorAll` | `.nav-item` | sidebar nav |
| `querySelectorAll` | `.filter-pills .pill` | **descendant selector — `.pill` must stay inside `.filter-pills`** |
| `querySelector` | `.core-bar-fill` | **class must remain on the fill element** |
| `querySelector` | `span:nth-child(2)` | positional, CSS-independent |
| `classList` add/remove | `active`, `open` | active states + sidebar drawer |
| `getElementById` | `sidebar-backdrop` | drawer overlay |

🔴 **Constraint:** `.filter-pills .pill` and `.core-bar-fill` are **structural selectors**.
Restyling is safe; **renaming or re-parenting is not**.

**C. `public/monitor-management/terminal.html`** — `conn-status`, `terminal-container`,
`window-title`. Minimal surface.

**D. `public/index.html` (portal)** — **zero** `getElementById`/`querySelector`/`classList`
hooks. It is pure static markup + CSS. **The portal is the safest file in the project.**

### 1.6 Chart.js & Xterm coupling (presentation-critical)

**Chart.js** — configured in the monitor page's inline script (L949–L1009):

```js
x: { grid: { color: '#333333', borderColor: '#333333' }, ticks: { display: false } },
y: { grid: { color: '#333333', borderColor: '#333333' },
     ticks: { color: '#858585', font: { size: 10 }, stepSize: 25 } }
// dataset fills, all rgba(...) at 0.15 opacity:
borderColor: '#107c41' / '#007acc' / '#ce9178' / '#4ec9b0' / '#a855f7'
```

🔴 **Chart.js colours are hardcoded JS strings — CSS variables CANNOT reach them.**
They must be edited in JS (allowed: presentation-only, no logic change) **or** left
untouched. There is a further trap: if panels become translucent, the canvas sits on a
**blurred/gradient background**, so `#333333` grid lines and `#858585` ticks lose contrast
against lighter glass. Dataset fills at `0.15` alpha will also wash out. This is the
**highest-risk legibility item** in the whole refactor.

**Xterm.js** — instantiated twice with an explicit theme:

```js
theme: { background: '#1e1e1e', foreground: '#d4d4d4',
         cursor: '#aeafad', selectionBackground: '#264f78' }
```

🔴 **Xterm renders to a `<canvas>` with its own opaque `background`.** If the panel behind
it becomes translucent, the visible result is still a flat `#1e1e1e` rectangle **in front
of** the glass — which looks broken (a solid box inside a frosted panel). To achieve true
glass behind the terminal you must either set `background: 'transparent'` **plus**
`allowTransparency: true` on the Terminal constructor, or accept that terminal panels stay
opaque. Note `allowTransparency` **degrades renderer performance** — a real tradeoff on the
same page that runs live charts.

---

## 2. Proposed Design Token System

To be declared in a `:root` block **at the top of each page's existing `<style>` block**.
Names follow the brief exactly; the legacy portal names in 1.3 are **superseded** and
should be aliased (e.g. `--bg-primary: var(--bg-canvas)`) so the portal's 17 existing
`var()` uses keep resolving.

### 2.1 Background & glass surfaces

| Variable | Proposed value | Rationale |
|---|---|---|
| `--bg-canvas` | `#0b0d12` | Darker than `#1e1e1e` so glass panels read as *lighter* |
| `--bg-canvas-2` | `#12151c` | Second gradient stop for depth |
| `--bg-glass-1` | `rgba(255,255,255,0.05)` | Primary panel (tables, cards) |
| `--bg-glass-2` | `rgba(255,255,255,0.03)` | Recessed/secondary panel |
| `--bg-glass-3` | `rgba(255,255,255,0.08)` | Hover / elevated (dropdown, modal header) |
| `--bg-glass-dark` | `rgba(10,12,18,0.55)` | Terminal & code panes (legibility floor) |
| `--border-glass` | `rgba(255,255,255,0.10)` | 1px hairline panel border |
| `--border-glass-strong` | `rgba(255,255,255,0.18)` | Focus/active border |

### 2.2 Shadows, blur, radius

| Variable | Proposed value | Rationale |
|---|---|---|
| `--shadow-glass` | `0 1px 1px rgba(0,0,0,0.20), 0 4px 12px rgba(0,0,0,0.28), 0 16px 40px rgba(0,0,0,0.36)` | Multi-layer soft depth |
| `--shadow-glow-cyan` | `0 0 0 1px rgba(77,184,255,0.28), 0 0 16px rgba(77,184,255,0.18)` | Translucent accent glow |
| `--shadow-glow-teal` | `0 0 0 1px rgba(0,206,185,0.28), 0 0 16px rgba(0,206,185,0.18)` | Translucent accent glow |
| `--blur-panel` | `14px` | Mid of brief's 12–20px range |
| `--blur-modal` | `20px` | Overlay needs more separation |
| `--blur-sm` | `8px` | Pills/badges (cheaper) |
| `--radius-sm` | `4px` | badges |
| `--radius-md` | `8px` | pills, buttons (was 4px — slight softness) |
| `--radius-lg` | `12px` | panels/cards (was 6px) |
| `--radius-xl` | `16px` | modals |

### 2.3 Accents — translucent glow, not solid blocks

| Variable | Proposed value | Rationale |
|---|---|---|
| `--accent-cyan` | `#4db8ff` | Brief-mandated (replaces `#007acc`) |
| `--accent-teal` | `#00ceb9` | Brief-mandated |
| `--accent-cyan-soft` | `rgba(77,184,255,0.14)` | Active pill/button fill |
| `--accent-teal-soft` | `rgba(0,206,185,0.14)` | Secondary active fill |
| `--accent-cyan-line` | `rgba(77,184,255,0.45)` | Borders on accent elements |
| `--accent-teal-line` | `rgba(0,206,185,0.45)` | Borders on accent elements |
| `--accent-cyan-text` | `#8fd3ff` | Accent text lifted for contrast on glass |

### 2.4 Text, tracks, semantic

| Variable | Proposed value | Rationale |
|---|---|---|
| `--text-primary` | `#e8eaed` | Slightly lifted from `#e0e0e0` for glass contrast |
| `--text-secondary` | `#b8bcc4` | Replaces `#cccccc` |
| `--text-muted` | `#8b9098` | Replaces `#858585`; keep ≥4.5:1 |
| `--text-dim` | `#6b7078` | Disabled/tertiary |
| `--track` | `rgba(255,255,255,0.08)` | Progress/bar backgrounds (was `#333`) |
| `--ok` / `--warn` / `--danger` | `#2ecc71` / `#e0b341` / `#f43f5e` | Semantic, hues unchanged |
| `--ok-soft` / `--warn-soft` / `--danger-soft` | each `rgba(…,0.15)` | Translucent badges |
| `--chart-grid` | `rgba(255,255,255,0.07)` | Replaces hardcoded `#333333` grid |
| `--chart-tick` | `#9aa0a8` | Replaces `#858585` ticks, lifted for glass |
| `--font-mono` | `ui-monospace, SFMono-Regular, Menlo, monospace` | Numbers/metrics alignment |
| `--mesh-1` / `--mesh-2` | `rgba(77,184,255,0.07)` / `rgba(0,206,185,0.05)` | Radial mesh gradient blobs |

**Token count: 39** (36 table rows; three rows declare a shorthand family of three).
All within the brief's mandated naming families.

### 2.5 Canvas background composition (proposed)

```css
body {
  background:
    radial-gradient(60rem 40rem at 15% -10%, var(--mesh-1), transparent 60%),
    radial-gradient(50rem 35rem at 110% 20%, var(--mesh-2), transparent 55%),
    linear-gradient(160deg, var(--bg-canvas), var(--bg-canvas-2));
  background-attachment: fixed;
}
```

Noise layer: **recommend omitting a raster noise asset** — the brief forbids new files and
there is no build step. If grain is wanted, a `repeating-conic-gradient` overlay at ~2%
alpha is the asset-free option, but it costs paint time on every scroll. **Recommend
deferring noise to a later session.**

### 2.6 Glass panel recipe (the core primitive)

```css
.panel {
  background: var(--bg-glass-1);

---

## 3. Proposed Refactor Order & Rationale

**Order: portal → task board → terminal → monitor dashboard.**
*(This reorders the brief's stated order; rationale below.)*

| # | Target | Why here |
|---|---|---|
| **1** | `public/index.html` (portal) | **Safest and highest-value.** Already has `:root` tokens (only file that does), **zero JS hooks**, 150 style lines, 10 hex codes. Proves the token system end-to-end at minimal risk. |
| **2** | `public/task-management/index.html` | 58 style lines, 56 hex codes, no `:root`. JS hooks are few and clearly enumerated (1.5A). `app.js` likely needs **no** change. Validates the token set on a second, differently-structured page. |
| **3** | `public/monitor-management/terminal.html` | 32 style lines, 11 hex codes, 3 JS hooks. Isolated PTY page — ideal place to settle the **Xterm transparency decision** (1.6) cheaply, before touching the dashboard. |
| **4** | `public/monitor-management/index.html` | **Do last.** 453 style lines, 162 hex codes, 809 lines of inline JS, 60+ DOM hooks, Chart.js **and** Xterm coupling. Touching it first would mean debugging token decisions against the most complex file in the repo. |

**Why portal first rather than monitor first:** the brief says "portal → monitor → terminal
→ task board". I propose **moving the task board ahead of the monitor** because the monitor
page's Chart.js + Xterm coupling is where all the unresolved risk lives. Resolving the
Chart/Xterm questions on cheap pages first makes the monitor session mechanical. Doing the
monitor early risks re-deciding tokens after the expensive edits are already in.

---

## 4. Diff-Size Estimates & Risk Flags

| # | File | Change | Est. diff | Risk | Flag |
|---|---|---|---|---|---|
| 1 | `public/index.html` | add ~39 `:root` tokens + alias 9 legacy + swap ~10 hex | **~60–80 lines** | 🟢 **Low** | Safe first target |
| 2 | `public/task-management/index.html` | add `:root` block (~39 lines) + swap ~56 hex | **~95–120 lines** | 🟡 **Medium** | Inline badge styles from `app.js` L25–26 unpatchable without JS change |
| 3 | `public/monitor-management/terminal.html` | add `:root` (~30 lines) + swap 11 hex + Xterm theme | **~40–55 lines** | 🟡 **Medium** | Xterm canvas opacity decision (1.6) |
| 4 | `public/monitor-management/index.html` | `:root` + retro-fit ~162 hex + 18 rgba + **Chart.js L949–1009** + **Xterm L1368–1371** | **~230–320 lines** | 🔴 **HIGH** | 64K file, 809-line inline JS, dual chart/terminal coupling |
| 5 | `public/task-management/app.js` | **NOT expected to change** | **0** | 🟢 **None** | Only if glass badges are mandated (1.5A) |
| 6 | `public/terminal.html` (orphan) | **OUT OF SCOPE** | 0 | ⚪ | Orphan; leave untouched |

**Total estimated diff: ~425–575 lines across 4 files.** No single file is rewritten.

🔴 **HIGH-RISK FILE: `public/monitor-management/index.html`.**
It alone accounts for ~50–55% of the diff and **100% of the technical risk**. It must be
patched **by block** (never rewritten): the `<style>` block L12–L465 and the Chart.js
config L949–L1009 are the two surgical sites; the 809-line inline script must otherwise
not be touched.

---

## 5. Sub-Session Plan (recommended)

**One session is NOT safe.** The monitor page alone exceeds a comfortable single-session
diff budget and carries unresolved design decisions. Propose **4 sub-sessions**, one per
file, mirroring §3:

| Sub-session | Target | Deliverable | Blocker |
|---|---|---|---|
| **S1** | Portal | tokens + restyle | none — can start immediately |
| **S2** | Task board | tokens + restyle; confirm badge approach | needs S1 token set frozen |
| **S3** | Terminal page | tokens + **Xterm transparency decision** | needs S1; produces the Xterm ruling for S4 |
| **S4** | Monitor dashboard | tokens + hex swap + **Chart.js + Xterm** | needs S3's Xterm ruling |

Each sub-session independently satisfies the end-of-session protocol (report + log +
changelog). **S4 may itself split** into S4a (CSS/token retro-fit, no JS) and S4b
(Chart.js + Xterm config) if the CSS pass alone exceeds the budget.

**Precedent to follow:** the monitor page's inline script is 809 lines — larger than the
entire rest of `public/`. Budget accordingly.

  border: 1px solid var(--border-glass);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-glass);
  backdrop-filter: blur(var(--blur-panel)) saturate(140%);
  -webkit-backdrop-filter: blur(var(--blur-panel)) saturate(140%);
}
```

| `--radius-md` | `8px` | pills, buttons (was 4px — slight softness) |

---

## 6. Concrete Risks & Proposed Mitigations

### 6.1 `backdrop-filter` performance (brief's own concern) — **CONFIRMED REAL**

`backdrop-filter` forces a **readback of everything behind the element every frame**. The
monitor dashboard updates **every 1000 ms** via `/ws/metrics` and redraws 4 Chart.js
canvases continuously. Blurring many stacked panels over continuously-repainting canvases
is the worst case for this effect.

**Mitigations (in order of preference):**
1. **Blur only large static surfaces** (header, sidebar, modal overlay, page panels) and
   keep **charts and tables unblurred** — put them on `--bg-glass-2` with no
   `backdrop-filter`. This preserves the look where it reads and removes the cost where it
   hurts.
2. **Reduce blur radius** on the monitor page (`--blur-panel: 10px`) versus portal (14px).
3. **Add `transform: translateZ(0)`** sparingly to promote layers — but **avoid** applying
   it broadly, as excessive layer promotion costs VRAM.
4. **`@supports` fallback:**

```css
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  :root { --bg-glass-1: rgba(18,21,28,0.92); --bg-glass-2: rgba(18,21,28,0.90); }
}
```

> Note: modern Chrome/Safari/Firefox all support it (Firefox needed
> `layout.css.backdrop-filter` pre-103). The fallback is for correctness, not for the
> primary target. **`-webkit-` prefix is mandatory** for Safari.

5. **Respect reduced transparency** (optional, cheap):
   `@media (prefers-reduced-transparency: reduce)` → opaque panels.

### 6.2 Chart.js contrast loss on glass — **CONFIRMED REAL**

- Grid `#333333` + ticks `#858585` were tuned for an **opaque `#1e1e1e`** canvas.
  On a translucent panel over a gradient, `#333333` grids **disappear** and `#858585`
  ticks drop below comfortable contrast.
- Dataset fills at **0.15 alpha** over a translucent panel become nearly invisible.

**Mitigations:**
1. Move grid/ticks to `--chart-grid` (`rgba(255,255,255,0.07)`) and `--chart-tick`
   (`#9aa0a8`) — **edited in JS** at L949–L1009 (presentation-only, no logic change).
2. **Keep chart panels effectively opaque** (`--bg-glass-dark`) so charts retain a stable
   backdrop. This is the single highest-leverage legibility decision.
3. Consider raising dataset fill alpha `0.15 → 0.22` and thickening `borderWidth` to `2`
   for legibility. **Presentational only.**
4. Do not add point markers to the rolling charts.

### 6.3 Xterm.js legibility & the "box in glass" problem — **CONFIRMED REAL**

- Current theme background is opaque `#1e1e1e` (1.6). Xterm paints its **own** canvas, so
  a translucent wrapper yields a **solid block inside a frosted panel** — visually broken.
- `foreground: #d4d4d4` on `#1e1e1e` gives ~11:1 contrast. **That must not degrade.**

**Mitigations:**
1. **Preferred:** make the terminal panel `--bg-glass-dark` (opaque-ish, 0.55 black over
   dark canvas ⇒ effectively dark) and leave the Xterm theme **exactly as-is**. Zero risk,
   still reads as a distinct recessed pane.
2. **If true transparency is required:** set `allowTransparency: true` and
   `theme.background: 'transparent'`. ⚠️ **This measurably reduces terminal render
   performance** and can cause artifacts on rapid output — and the same page is running
   live charts. **Recommend against it on the dashboard; optionally allow it on the
   dedicated `terminal.html` page where nothing else competes.**
3. **Never** move `foreground` away from a value that breaks the 4.5:1 floor on whatever
   background is chosen.

### 6.4 Inline-style overrides from JS (`task-management/app.js`)

Badges are injected as `<span class="badge" style="background: #333">`. CSS cannot
override an inline style without `!important`, and even then it is fragile.

**Mitigation:** either accept grey badges in S2, or (only if unavoidable) change those two
template literals in `app.js` to drop the inline style — a **2-line, presentation-only**
change the brief pre-authorises ("ONLY if class hooks must change"). **Default: accept.**

### 6.5 `.pill` / `.core-bar-fill` structural selectors

`querySelectorAll('.filter-pills .pill')` and `querySelector('.core-bar-fill')` mean these
classes are **load-bearing**. Restyle freely; **never rename or re-parent**. Flagged so the
Act session does not "tidy" them.

### 6.6 Modal `display: flex` contract

`app.js` L12–14 sets `modal.style.display = 'flex'|'none'`. Glass modal CSS must keep a
flex-compatible display value. **Do not** convert to `visibility`/`opacity`-only toggling.

### 6.7 Token duplication drift

Four pages × duplicated `:root` blocks means four places to edit later. There is **no build
step** and the brief forbids adding one, so this is inherent.

**Mitigation:** keep the token block **byte-identical** across pages (same order, same
values) so future edits are mechanical, and treat this document as the canonical list.

---

## 7. Open Questions for the Act Session

1. **Accent swap** — monitor page uses `#007acc` (VS Code blue) 17×; brief mandates
   `#4db8ff`. Confirm we are replacing it (visible brand shift) or aliasing it.
2. **Chart panels** — confirm charts may keep an **effectively opaque** backing (6.2).
   This is my strong recommendation for legibility.
3. **Terminal transparency** — confirm the **reject-`allowTransparency`-on-dashboard**
   recommendation (6.3), or opt in.
4. **Noise layer** — confirm **deferring** it (2.5) rather than inlining a generative
   gradient.
5. **Badge inline styles** — confirm accepting grey, or authorise the 2-line `app.js` edit.
6. **Sub-session split** — confirm the **4-sub-session** plan (§5), and whether S4 should
   be pre-split into S4a/S4b.
