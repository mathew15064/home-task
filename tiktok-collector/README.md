# TikTok Collector — Monid Live Collector + SQLite

Rust collector with a bounded, single-page Monid SFT live collection mode and SQLite persistence. The SQLite path has been tested with mock transport and bounded live collection; balanced hashtag collection has also been verified against Monid.
The Monid client uses installed curl; fixture mode remains offline.
The synthetic fixture supports the Vietnamese keywords `kem chống nắng` and `tai nghe`.

## Run

```sh
cargo test --locked --offline
cargo run --locked --offline -- --fixture "kem chống nắng"
```

Fixture JSON is written to stdout; live collection writes records directly into SQLite.
Fixture reports are marked synthetic and live=false. Nonzero exit codes indicate invalid input or collection failure. A failed batch preserves valid preceding pages; no automatic retries. Page/item limits may yield incomplete results even when there is no error. IDs are strings; unknown metrics remain null. Reply parent and video relationships are validated.

The initial scope is Video/Comment/Reply metadata, provider interface, pagination, deduplication and JSON. Fixture mode has no SQLite, AI or dataset import. The separate Monid collector has no AI or dataset import. The live adapter requires a separately verified, authorized source. The fixture cursor and schema are not TikTok API contracts. Each collection records the provider source, UTC start/end as Unix milliseconds (end is null if the clock is unavailable), request_budget, requests_attempted and partial. The timestamps describe the run, not the original posting time or per-record observation time. The default session budget is 30 provider calls (valid range 1–100); failed calls also count. Budget exhaustion stops the entire run before another call, preserves collected data, sets partial=true and uses request_budget stop status. A bounded partial result without a provider failure still exits 0; inspect partial before treating the output as complete. Comment and reply IDs share one namespace across the run; conflicting video/parent relationships invalidate the page. Video IDs are separate. RateLimited carries an optional validated Retry-After string, with no automatic retries or sleeps.

The fixture mode does not make HTTP requests. A future authorized transport must enforce the total HTTP budget itself, including any extra internal requests, and validate/parse Retry-After. The SQLite path adds rusqlite with bundled SQLite.

## Monid metadata qualification (no data runs)

Configure a newly generated key locally on Arch in a root-owned regular file `/root/.config/tiktok-collector/monid.key` with permissions 0600, or set `MONID_API_KEY` in the executing process environment. Never put the key in source, command arguments or chat. Run `cargo run --locked --offline -- --monid-inspect` only when ready to make authenticated metadata calls. Cargo offline applies to compilation, not the metadata requests.

The command uses HTTPS, three fixed discovery queries, and at most five inspect requests. Only allowlisted TikTok free endpoint paths from Simple Free Tools with an explicitly zero USD price pass; inspection rechecks identity and pricing. It prints JSON including input schemas and any available output schema/notes. It exits 1 if required schemas are missing or a request fails. A missing replies endpoint does not prove replies cannot be nested in comments. No redirects, retries, paid fallback, `/v1/run`, or data downloads. curl is already installed on Arch; no new Rust dependencies. The SQLite path uses the verified live POC response contract.

## Bounded live POC

Run ./target/debug/tiktok-collector --monid-live-poc only with explicit permission. Preflight inspects all three sft endpoints and requires zero USD per call. One search (3 results), one detail, one comments call (5 results), fixed keyword kem chống nắng. No retries, no paid fallback, no media downloads. Stops on unexpected status, response shape or unverified billing; emits JSON Lines with shape and limited video metadata, no comment bodies or authors. No pagination or replies collection. The POC is retained for diagnostics; use the SQLite path for normal collection.

If search has already completed, --monid-resume-search RUN_ID reads that exact stored search, checks its actual zero cost and fixed input, and makes at most two remaining data calls. Use only with explicit permission; no automatic resume or retry. Every successful data run also requires a stored-run actual cost of zero before continuing.

## Live collection into SQLite

From the project directory, initialize without network calls:

    ./target/debug/tiktok-collector --init-db

Run only after explicitly authorizing live Monid API calls:

    ./target/debug/tiktok-collector --monid-collect --keyword "kem chống nắng" --videos 3 --comments 5 --max-requests 30

Defaults: 3 videos, 20 comments/video, 30 total HTTP requests. Valid ranges: 1–20 videos, 1–50 comments, 3–150 HTTP requests. Each data call reserves 3 HTTP requests: inspect zero price, run, read stored run and verify actual cost. No retries or automatic pagination. At most 1 search plus 2 data calls per selected video (detail and comments; skips comments if detail explicitly reports zero). A full 20-video run requires at most 123 HTTP requests (41 data calls); workspace quota is shared across runs and other apps, so a session budget does not guarantee remaining quota. API 404 or other unexpected status stops rather than fabricating an empty result. No paid fallback or video downloads.

SQLite is stored at data/tiktok.db relative to the project directory, with foreign keys, WAL, schema version 3, private file permissions, and the original five core tables: videos, comments, keywords, keyword_videos, collection_runs. No intermediate JSON data files. Videos/comments are upserted by string IDs, keyword-video association is many-to-many, and a conflicting comment-to-video relationship rolls back its entire batch. A transaction per verified data batch preserves earlier committed records if a later API call fails. Unknown metrics remain null or retain an earlier known value on update. Hashtags are stored as space-separated text. Collection runs track total HTTP attempts, data attempts, verified zero-cost runs and verified cost (NULL when actual cost is unverified). All live runs are partial relative to full TikTok coverage: pagination and reply bodies unsupported; reply_count is stored, no reply records are fabricated. Status completed_scope means the requested bounded work finished, not exhaustive coverage. A crash can leave a run marked running; no automatic resume. Budget exhaustion is reported explicitly.

The live MonidProvider uses the shared Monid transport/billing guards and a dedicated bounded orchestrator; the existing paginated fixture collector is unchanged. Tests use in-memory SQLite and mock transport, not production data.

## Local Web UI (React)

The built React 19 + TypeScript + Vite + Tailwind CSS v4 + shadcn/ui (Radix Nova) app is served with Axum at http://127.0.0.1:8787. It reads the same SQLite database. Screens: dashboard, collector, bulk collector, videos, comments, keywords, runs, settings. The UI shows actual records and local usage only. Cover thumbnails load through the local video thumbnail endpoint; only saved HTTPS TikTok CDN URLs are fetched, with bounded size/time and no redirects. HEIC covers are converted to browser-compatible JPEG using libheif (heif-dec), with a private disk cache in data/thumbnails and an icon fallback. No video media is downloaded, and no Monid calls are needed. Local development only: no web login or public binding.

Build from the project directory with Rust, Node.js 24, npm and curl installed. For a fresh checkout, fetch dependencies before using offline builds:

    (cd web && npm ci && npm run build)
    cargo build --locked
    ./target/debug/tiktok-collector --serve

The read-only default does not permit live collection. When you deliberately want to enable live collection, stop the read-only server and run:

    ./target/debug/tiktok-collector --serve-live

The Web UI starts a run with POST /api/runs/start. The collector still requires explicit UI budget confirmation, uses the same validated Monid SFT flow, and stops if billing cannot be verified. The key stays on the backend; /api/status only reports whether it is configured. An exact matching same-origin JSON request from localhost or the configured TIKTOK_TAILNET_HOST is required for collection. A private deployment can use --serve-live with Tailscale TCP forwarding and TIKTOK_TAILNET_HOST=<TAILNET_IP>:8787 (tailnet only); Axum still binds localhost. Systemd configuration and private host details are not included. Any device allowed by the tailnet ACL can start collection without a Web login. Do not expose it to the public internet. One web collection at a time; do not run a separate CLI collection concurrently. There is no automatic retry or scheduling. A process interruption can leave an existing run marked running; inspect history before restarting.

Connect from your own computer over an SSH tunnel (run this on your computer, not on Arch):

    ssh -o ExitOnForwardFailure=yes -L 127.0.0.1:8787:127.0.0.1:8787 USER@HOST

Start the server from the collector project directory on the remote host, then open http://127.0.0.1:8787 in your browser. Use --serve-live instead of --serve only when you intend to collect through the UI. Keep the SSH session open. Do not expose this development server publicly without implementing authentication and deployment safeguards.

Tests (real browser and actual local read API; no new Monid data calls):

    cargo test --locked --offline
    cargo build --locked --offline
    (cd web && npm run build && npm run test:e2e)

Playwright starts a temporary read-only Axum server by default (or use PLAYWRIGHT_BASE_URL=http://127.0.0.1:8787 PLAYWRIGHT_EXPECT_LIVE=1 npm run test:e2e against the live-enabled service), reads the existing SQLite database, tests desktop and mobile, filters, paging, dialogs, dark mode, same-origin restrictions and the collector confirmation/progress with intercepted mock responses. Bounded live collection has been verified through the Web API, including the four-hashtag balanced campaign. The browser regression suite requires a separately prepared local test database with sample records and key configuration; neither live data nor credentials are included in this repository. Do not run live collection just to populate test fixtures. Screenshots are saved to web/test-results/. Playwright's Chromium build uses an Ubuntu fallback on Arch; browser runtime libraries were installed on Arch.

## Bulk hashtag campaigns (schema v3)

Open http://<TAILNET_IP>:8787/#bulk from an authorized tailnet device. Default tags: #gocmechon #mevabe #dochoithongminh #sanphamgiadung; four editable related searches. Up to 4 ASCII hashtags, 8 extra queries (12 total), 100 unique videos, 0–50 comments/video and 0–20 supplemental detail calls. Each search is one page (up to 20 results), exact tag evidence from caption or structured hashtags required; counts per tag may overlap. Campaign total counts unique IDs. Existing records are upserted and comments are not fetched if the stored count already meets the requested limit. Search results provide metadata; detail is only attempted when key fields remain missing, within the chosen cap. Missing values remain missing; no invented pagination or replies.

Each batch is limited to 40 data calls / 120 HTTP requests. Shared local rolling-hour cap 40 and UTC-day cap 200 are enforced in SQLite for ordinary and bulk collectors. The quota is conservative and local only (other workspace consumers and diagnostic POC commands are not reflected); provider errors, unverified billing, or nonzero price stop the campaign. Older aggregate calls are conservatively backfilled at the old run's finish time. An ordinary 20-video collection may reach the new quota before the final video. Do not invoke diagnostic POC commands during a campaign.

Bulk checkpoints and storage writes commit together. Pause after the current verified call; resume is explicit, not scheduled. A restart between calls leaves a resumable paused campaign; an interrupted in-flight call fails closed and cannot be replayed via Resume. Unknown or failed provider calls remain auditable, not retried automatically. A database unique index prevents simultaneous running ordinary/bulk runs (including ordinary CLI); an interrupted ordinary run may require operator inspection before another run. Original tables and rows retained, four new tables and a nullable collection_runs.bulk_job_id added. Existing run history labels bulk batches by first hashtag and source monid_sft_bulk; use campaign history for actual cross-tag progress.

GET /api/bulk/jobs, GET /api/bulk/jobs/{id}; POST /api/bulk/jobs, /api/bulk/jobs/{id}/pause and /api/bulk/jobs/{id}/resume. Writes require same-origin, live enabled and explicit confirmation. The existing POST /api/runs/start remains unchanged. Playwright mock-only submit tests and real read/validation tests must never start a valid live job.

### Balanced hashtag collection

The Web UI defaults to 25 videos per hashtag (100 total), editable per group. The JSON start contract accepts tag_targets (object keyed by normalized hashtag with integer 1–100). The sum must equal target and may not exceed 100. Existing total-only campaigns and legacy API requests without tag_targets retain their original behavior. Primary hashtags are searched in input order before the distinct expansion queries; default expansions follow the same group order. A full group cannot consume more slots: a multi-tag video is assigned to exactly one group with matching evidence, and existing assignments can move to another matched group to free a slot. Duplicate video IDs are counted once across the campaign; SQLite keeps the same video ID across campaigns. All matched hashtag links remain available. The campaign ends shortfall if any group is below target after all allowed queries; no repeated Search or fake pagination. The v3 additive migration adds bulk_group_targets and assigned_tag; old rows remain unchanged. GET campaign detail exposes groups[].target, groups[].videos (assigned count for balanced jobs), and groups[].matched (possibly overlapping evidence count).
