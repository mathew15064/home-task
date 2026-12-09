# TikTok Explore (standalone collector)

The `tiktok-explore` branch adds the independent Rust/Axum and React/TypeScript application under [`tiktok-collector/`](../../tiktok-collector/README.md). It is not mounted into the existing Express dashboard, does not change its vanilla frontend or JSON persistence, and has its own dependencies, database and build commands.

- Data: SQLite schema v3; videos, comments, keywords, keyword associations, collection runs, bulk campaigns, query checkpoints, campaign video assignments, API audit log and per-hashtag targets. Video and comment IDs are strings; campaign assignments are unique by video ID.
- HTTP: read-only dashboard, video, comment, keyword and run APIs; `POST /api/runs/start`; bulk `GET/POST /api/bulk/jobs`, `GET /api/bulk/jobs/{id}`, `POST /api/bulk/jobs/{id}/pause` and `/resume`. Mutations require live mode, exact same-origin and explicit budget confirmation.
- Provider: Monid SFT allowlist only. Inspect zero price, execute bounded calls, verify stored actual cost before committing results; no paid fallback, automatic retry, or fabricated pagination. Local limits are 40 calls per batch/rolling hour and 200 per UTC day, not the shared workspace quota.
- Balanced collection: four editable hashtag targets default to 25 each; exact matches only, global campaign ID deduplication and manual resume. Search limitations may cause a shortfall.
- Source-only import: private deployment settings, credentials, SQLite data, runtime caches and generated build/test artifacts are intentionally excluded. See the standalone README for setup and limitations.
