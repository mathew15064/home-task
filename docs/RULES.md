# Developer & Agent Rules (RULES.md)

This document defines the mandatory engineering standards, architectural constraints, and workflow protocols for all human contributors and AI agents working on this project.

## Rule 1: Modular Isolation & Boundaries
- The project follows a strict micro-module architecture.
- Every feature set or domain must reside in its own dedicated module folder (e.g., `src/modules/<module-name>/`).
- Modules must have clear API boundaries and avoid tight coupling with other modules. Global shared code belongs in `src/core/` or utility layers.

## Rule 2: Mandatory Documentation
- Every single module MUST have a dedicated markdown documentation file located under `docs/modules/<module-name>.md`.
- No feature, bug fix, or refactor is considered complete without creating or updating its respective module documentation.
- The documentation must cover architecture, data models, endpoints, and key implementation quirks.

## Rule 3: Strict Changelog Requirements
- Every modification, bug fix, refactor, or feature addition MUST immediately append an entry to `docs/CHANGELOG.md`.
- Each changelog entry must follow this format:
  - **Timestamp:** [ISO Date/Time]
  - **Module Affected:** [e.g., monitor-task, task-management]
  - **Type:** [Feature / Fix / Refactor / Docs]
  - **Summary:** [Detailed description of changes made]

## Rule 4: Safe Editing of Heavy-Template JS Files
- For any JS file containing **deeply nested template literals** (backtick strings with
  `${}` interpolation inside other template literals), do **NOT** patch the file
  incrementally with text-replacement edits.
- Instead: **generate the whole file from a Node script** that writes it in a single pass,
  then run `node --check <file>` **before** installing it. Only copy the generated file into
  place once the syntax check passes.
- Rationale: incremental edits against nested template literals repeatedly corrupt brace and
  backtick balance in ways that are hard to spot by eye. This was observed three times while
  building `public/task-management/app.js`; generating whole-file and validating with
  `node --check` eliminated the class of error entirely.
- Applies to files such as `public/task-management/app.js` and any future file that builds
  HTML rows via template literals.

## Rule 5: Framework and Build Constraints
- The frontend is **vanilla HTML/CSS/JS only**. Do NOT introduce a framework, bundler,
  transpiler, or any new runtime dependency.
- Presentation must use the established CSS custom properties (the `:root` design tokens).
  Do NOT introduce hardcoded colour values outside the `:root` block.
- Persistence is **plain JSON files** under `data/`. No database.

## Token & Context Window Optimization (CRITICAL)
To prevent massive token consumption and context dilution, all automated agents MUST adhere to the following file-system interaction rules:
1. **NO BROAD EXPLORATION**: The commands `tree`, `ls`, and `cat` are strictly **BANNED** for general directory exploration or reading whole files unless absolutely unavoidable.
2. **USE TARGETED SEARCH**: Use `find` to pinpoint exact file paths instead of listing directories (e.g., `find src/modules/task-management -name "*.js"`).
3. **USE PARTIAL READING**: When inspecting files, NEVER dump the entire file if you only need to check a function. Use `grep`, `head -n 50`, or `tail -n 50` to read only the relevant chunks.
4. **NO LIBRARY DUMPS**: Never read external library files (`node_modules`), build artifacts (`dist/`), or massive lock files.
