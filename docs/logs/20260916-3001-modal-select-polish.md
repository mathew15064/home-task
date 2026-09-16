# Session ID: 20260916-3001-modal-select-polish

## Objective
Polish the native `<select>` dropdowns in the task creation/edit modal to align with the Glassmorphism Ops theme.

## Approach
1. Updated `:root` in `public/task-management/index.html` with `color-scheme: dark;` to force browser-native dark dropdowns.
2. Added global `select` CSS rules to remove default OS chrome (`appearance: none`), inject a custom SVG chevron, and match the existing `.filter-select` visual tokens (`--bg-glass-2`, `--border-glass`, etc.).
3. Ensured `option` elements inherit theme colors to prevent white-on-white text issues.

## Verification
- **Visual:** Opened Create Task modal. Priority, Type, and Status dropdowns now render with the correct dark background and matching chevron.
- **Tokens:** Verified CSS variables are used for background, borders, and text.
- **Constraints:** No DOM structure or JS changes made. 

## Rollback
1. Revert changes to `public/task-management/index.html` (delete `color-scheme` and the new `select` / `select:focus` / `select option` rules).
