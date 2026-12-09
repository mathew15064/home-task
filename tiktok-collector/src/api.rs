//! Local-only HTTP API and built React assets.
use crate::{bulk, live, monid, storage};
use axum::{
    Json, Router,
    extract::{Path, Query, Request, State},
    http::{HeaderMap, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use rusqlite::{Connection, OpenFlags, ToSql, types::ValueRef};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use tower_http::services::{ServeDir, ServeFile};

const ADDRESS: &str = "127.0.0.1:8787";
#[derive(Clone)]
struct AppState {
    live: bool,
    busy: Arc<AtomicBool>,
}
type ApiResult = Result<Json<Value>, ApiError>;
struct ApiError(StatusCode, &'static str);
impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}
fn db_err(_: rusqlite::Error) -> ApiError {
    ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Database operation failed",
    )
}
fn read_db() -> Result<Connection, ApiError> {
    let db = Connection::open_with_flags(storage::DB_PATH, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(db_err)?;
    db.busy_timeout(std::time::Duration::from_secs(3))
        .map_err(db_err)?;
    Ok(db)
}
fn rows(db: &Connection, sql: &str, args: &[&dyn ToSql]) -> Result<Vec<Value>, ApiError> {
    let mut stmt = db.prepare(sql).map_err(db_err)?;
    let names = stmt
        .column_names()
        .map(|n| n.to_string())
        .collect::<Vec<_>>();
    let items = stmt
        .query_map(args, |r| {
            let mut obj = serde_json::Map::new();
            for (i, name) in names.iter().enumerate() {
                let v = match r.get_ref(i)? {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(n) => json!(n),
                    ValueRef::Real(n) => json!(n),
                    ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
                    ValueRef::Blob(_) => Value::Null,
                };
                obj.insert(name.clone(), v);
            }
            Ok(Value::Object(obj))
        })
        .map_err(db_err)?;
    items.collect::<Result<Vec<_>, _>>().map_err(db_err)
}
fn one(db: &Connection, sql: &str, args: &[&dyn ToSql]) -> Result<Value, ApiError> {
    rows(db, sql, args)?
        .into_iter()
        .next()
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Record not found"))
}
fn count(db: &Connection, sql: &str, args: &[&dyn ToSql]) -> Result<i64, ApiError> {
    db.query_row(sql, args, |r| r.get(0)).map_err(db_err)
}

const VIDEO_FIELDS: &str =
    "v.*, (SELECT count(*) FROM comments c WHERE c.video_id=v.id) AS stored_comments";
const RUN_FIELDS: &str = "r.*, k.keyword";
const RUN_FROM: &str = " FROM collection_runs r JOIN keywords k ON k.id=r.keyword_id";

#[derive(Default, Deserialize)]
struct Filters {
    q: Option<String>,
    keyword_id: Option<i64>,
    video_id: Option<String>,
    sort: Option<String>,
    page: Option<i64>,
    limit: Option<i64>,
}
impl Filters {
    fn paging(&self) -> (i64, i64, i64) {
        let page = self.page.unwrap_or(1).clamp(1, 100_000);
        let limit = self.limit.unwrap_or(20).clamp(1, 100);
        (page, limit, (page - 1) * limit)
    }
    fn search(&self) -> String {
        self.q.as_deref().unwrap_or("").chars().take(200).collect()
    }
}
fn page(items: Vec<Value>, total: i64, p: i64, l: i64) -> Json<Value> {
    Json(json!({"items":items,"total":total,"page":p,"limit":l}))
}

async fn dashboard() -> ApiResult {
    let db = read_db()?;
    let stats = one(
        &db,
        "SELECT (SELECT count(*) FROM videos) AS videos,(SELECT count(*) FROM comments) AS comments,(SELECT count(*) FROM keywords) AS keywords,(SELECT count(*) FROM collection_runs) AS runs,(SELECT coalesce(sum(views),0) FROM videos) AS views,(SELECT coalesce(sum(cost_usd_micros),0) FROM collection_runs) AS verified_cost_usd_micros,(SELECT count(*) FROM collection_runs WHERE cost_usd_micros IS NULL) AS unverified_runs,(SELECT count(*) FROM api_call_log WHERE attempted_at>=unixepoch('now','start of day')) AS local_data_calls_today",
        &[],
    )?;
    let top = rows(
        &db,
        &format!("SELECT {VIDEO_FIELDS} FROM videos v ORDER BY views DESC NULLS LAST,id LIMIT 8"),
        &[],
    )?;
    let recent = rows(
        &db,
        &format!("SELECT {RUN_FIELDS}{RUN_FROM} ORDER BY r.id DESC LIMIT 5"),
        &[],
    )?;
    Ok(Json(
        json!({"stats":stats,"top_videos":top,"recent_runs":recent}),
    ))
}
async fn videos(Query(f): Query<Filters>) -> ApiResult {
    let db = read_db()?;
    let (p, l, o) = f.paging();
    let q = f.search();
    let kid = f.keyword_id;
    let order = match f.sort.as_deref() {
        Some("likes") => "v.likes DESC NULLS LAST",
        Some("comments") => "v.comment_count DESC NULLS LAST",
        Some("shares") => "v.shares DESC NULLS LAST",
        Some("newest") => "v.posted_at DESC NULLS LAST",
        _ => "v.views DESC NULLS LAST",
    };
    let clause = " FROM videos v WHERE (?1='' OR instr(lower(coalesce(v.caption,'')),lower(?1))>0 OR instr(lower(coalesce(v.author_handle,'')),lower(?1))>0 OR instr(v.id,?1)>0) AND (?2 IS NULL OR EXISTS(SELECT 1 FROM keyword_videos kv WHERE kv.video_id=v.id AND kv.keyword_id=?2))";
    let total = count(&db, &format!("SELECT count(*){clause}"), &[&q, &kid])?;
    let items = rows(
        &db,
        &format!("SELECT {VIDEO_FIELDS}{clause} ORDER BY {order},v.id LIMIT ?3 OFFSET ?4"),
        &[&q, &kid, &l, &o],
    )?;
    Ok(page(items, total, p, l))
}
async fn video(Path(id): Path<String>) -> ApiResult {
    let db = read_db()?;
    Ok(Json(one(
        &db,
        &format!("SELECT {VIDEO_FIELDS} FROM videos v WHERE v.id=?1"),
        &[&id],
    )?))
}
fn comments_page(f: Filters) -> ApiResult {
    let db = read_db()?;
    let (p, l, o) = f.paging();
    let q = f.search();
    let vid = f.video_id;
    let order = match f.sort.as_deref() {
        Some("likes") => "c.likes DESC NULLS LAST",
        Some("replies") => "c.reply_count DESC NULLS LAST",
        _ => "c.posted_at DESC NULLS LAST",
    };
    let clause = " FROM comments c JOIN videos v ON v.id=c.video_id WHERE (?1='' OR instr(lower(coalesce(c.text,'')),lower(?1))>0 OR instr(lower(coalesce(c.author,'')),lower(?1))>0) AND (?2 IS NULL OR c.video_id=?2)";
    let total = count(&db, &format!("SELECT count(*){clause}"), &[&q, &vid])?;
    let items = rows(
        &db,
        &format!(
            "SELECT c.*,v.caption AS video_caption,v.url AS video_url,v.author_handle AS video_author_handle{clause} ORDER BY {order},c.id LIMIT ?3 OFFSET ?4"
        ),
        &[&q, &vid, &l, &o],
    )?;
    Ok(page(items, total, p, l))
}
async fn comments(Query(f): Query<Filters>) -> ApiResult {
    comments_page(f)
}
async fn video_comments(Path(id): Path<String>, Query(mut f): Query<Filters>) -> ApiResult {
    let db = read_db()?;
    one(&db, "SELECT id FROM videos WHERE id=?1", &[&id])?;
    f.video_id = Some(id);
    comments_page(f)
}
async fn keywords() -> ApiResult {
    let db = read_db()?;
    Ok(Json(
        json!({"items":rows(&db,"SELECT k.*, (SELECT count(*) FROM keyword_videos WHERE keyword_id=k.id) AS video_count,(SELECT count(*) FROM collection_runs WHERE keyword_id=k.id) AS run_count,(SELECT max(started_at) FROM collection_runs WHERE keyword_id=k.id) AS last_run FROM keywords k ORDER BY k.keyword",&[])?}),
    ))
}
async fn runs(Query(f): Query<Filters>) -> ApiResult {
    let db = read_db()?;
    let (p, l, o) = f.paging();
    let total = count(&db, "SELECT count(*) FROM collection_runs", &[])?;
    Ok(page(
        rows(
            &db,
            &format!("SELECT {RUN_FIELDS}{RUN_FROM} ORDER BY r.id DESC LIMIT ?1 OFFSET ?2"),
            &[&l, &o],
        )?,
        total,
        p,
        l,
    ))
}
async fn run(Path(id): Path<i64>) -> ApiResult {
    let db = read_db()?;
    Ok(Json(one(
        &db,
        &format!("SELECT {RUN_FIELDS}{RUN_FROM} WHERE r.id=?1"),
        &[&id],
    )?))
}
async fn status(State(s): State<AppState>) -> ApiResult {
    let db = read_db()?;
    let active = s.busy.load(Ordering::Acquire)
        || count(
            &db,
            "SELECT count(*) FROM collection_runs WHERE status='running'",
            &[],
        )? > 0;
    Ok(Json(
        json!({"online":true,"database":"SQLite","schema_version":count(&db,"PRAGMA user_version",&[])?,"key_configured":monid::load_key().is_ok(),"live_enabled":s.live,"busy":active,"pagination_supported":false,"replies_supported":false,"provider":"Monid SFT","local_only":true}),
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CollectInput {
    keyword: String,
    videos: usize,
    comments: usize,
    max_requests: usize,
    confirmed: bool,
}
struct BusyGuard(Arc<AtomicBool>);
impl Drop for BusyGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}
// Only exact HTTP origins for localhost and the configured private TCP forwarder.
fn collection_origin_allowed(headers: &HeaderMap, tailnet_host: Option<&str>) -> bool {
    let Some(host) = headers.get("host").and_then(|v| v.to_str().ok()) else {
        return false;
    };
    let allowed = matches!(host, "127.0.0.1:8787" | "localhost:8787")
        || tailnet_host.is_some_and(|configured| !configured.is_empty() && configured == host);
    allowed
        && headers.get("origin").and_then(|v| v.to_str().ok())
            == Some(format!("http://{host}").as_str())
}

async fn collect(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<CollectInput>,
) -> Result<impl IntoResponse, ApiError> {
    // No login yet: localhost or the explicitly configured tailnet origin, no CORS.
    let tailnet_host = std::env::var("TIKTOK_TAILNET_HOST").ok();
    if !collection_origin_allowed(&headers, tailnet_host.as_deref()) {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Same-origin local or configured tailnet request required",
        ));
    }
    if !s.live {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Live collection disabled. Start server with --serve-live to enable.",
        ));
    }
    if !input.confirmed {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Confirm collection budget first",
        ));
    }
    let args = vec![
        "--keyword".into(),
        input.keyword,
        "--videos".into(),
        input.videos.to_string(),
        "--comments".into(),
        input.comments.to_string(),
        "--max-requests".into(),
        input.max_requests.to_string(),
    ];
    let opts = live::Options::parse(&args)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "Invalid keyword or limits"))?;
    if s.busy
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "A collection is already running",
        ));
    }
    let guard = BusyGuard(s.busy.clone());
    let key = monid::load_key().map_err(|_| {
        ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "Monid API key not configured",
        )
    })?;
    let mut db = storage::open()
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable"))?;
    let (kid, id) = storage::begin_run(
        &mut db,
        &opts.keyword,
        opts.videos,
        opts.comments,
        opts.budget,
    )
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not start collection",
        )
    })?;
    tokio::task::spawn_blocking(move || {
        let _guard = guard;
        if let Err(e) = live::collect_started(&mut db, &opts, kid, id, |route, body| {
            monid::post(&key, route, body)
        }) {
            eprintln!("Web collection {id} stopped: {e}");
        }
    });
    Ok((
        StatusCode::ACCEPTED,
        Json(json!({"id":id,"status":"running"})),
    ))
}

const BULK_FIELDS: &str = "j.*, (SELECT count(*) FROM bulk_job_videos WHERE job_id=j.id) AS video_count,
 (SELECT count(*) FROM bulk_job_videos WHERE job_id=j.id AND comment_state<>'pending') AS comments_processed,
 (SELECT coalesce(sum(comment_count),0) FROM bulk_job_videos WHERE job_id=j.id) AS stored_comments,
 (SELECT count(*) FROM bulk_queries WHERE job_id=j.id AND done=1) AS queries_done,
 (SELECT count(*) FROM bulk_queries WHERE job_id=j.id) AS queries_total,
 (SELECT coalesce(sum(data_attempts),0) FROM collection_runs WHERE bulk_job_id=j.id) AS data_calls,
 (SELECT coalesce(sum(http_attempts),0) FROM collection_runs WHERE bulk_job_id=j.id) AS http_requests,
 (SELECT coalesce(sum(verified_zero_calls),0) FROM collection_runs WHERE bulk_job_id=j.id) AS verified_calls,
 CASE WHEN EXISTS(SELECT 1 FROM collection_runs WHERE bulk_job_id=j.id AND cost_usd_micros IS NULL) THEN NULL ELSE 0 END AS cost_usd_micros";
async fn bulk_jobs() -> ApiResult {
    let db = read_db()?;
    Ok(Json(
        json!({"items":rows(&db,&format!("SELECT {BULK_FIELDS} FROM bulk_jobs j ORDER BY id DESC LIMIT 100"),&[])?,
        "quota_remaining":bulk::quota_remaining(&db).map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Quota unavailable"))?}),
    ))
}
async fn bulk_job(Path(id): Path<i64>) -> ApiResult {
    let db = read_db()?;
    let mut job = one(
        &db,
        &format!("SELECT {BULK_FIELDS} FROM bulk_jobs j WHERE j.id=?1"),
        &[&id],
    )?;
    let tags = job["tags"]
        .as_str()
        .unwrap_or("")
        .split_whitespace()
        .map(str::to_owned)
        .collect::<Vec<_>>();
    let mut groups = Vec::new();
    for tag in tags {
        let n = count(
            &db,
            "SELECT count(*) FROM bulk_job_videos WHERE job_id=?1 AND instr(' '||tags||' ',' '||?2||' ')>0",
            &[&id, &tag],
        )?;
        let targets = rows(
            &db,
            "SELECT target FROM bulk_group_targets WHERE job_id=?1 AND tag=?2",
            &[&id, &tag],
        )?;
        if let Some(target) = targets.first() {
            let assigned = count(
                &db,
                "SELECT count(*) FROM bulk_job_videos WHERE job_id=?1 AND assigned_tag=?2",
                &[&id, &tag],
            )?;
            groups.push(json!({"tag":tag,"videos":assigned,"target":target["target"],"matched":n}));
        } else {
            groups.push(json!({"tag":tag,"videos":n,"target":null,"matched":n}));
        }
    }
    job["groups"] = json!(groups);
    job["queries"] = json!(rows(
        &db,
        "SELECT query,done FROM bulk_queries WHERE job_id=?1 ORDER BY position",
        &[&id]
    )?);
    Ok(Json(job))
}
fn authorize_bulk(s: &AppState, headers: &HeaderMap) -> Result<(), ApiError> {
    let tail = std::env::var("TIKTOK_TAILNET_HOST").ok();
    if !collection_origin_allowed(headers, tail.as_deref()) {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Same-origin local or configured tailnet request required",
        ));
    }
    if !s.live {
        return Err(ApiError(StatusCode::FORBIDDEN, "Live collection disabled"));
    }
    Ok(())
}
fn acquire_bulk(s: &AppState) -> Result<BusyGuard, ApiError> {
    if s.busy
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "A collection is already running",
        ));
    }
    Ok(BusyGuard(s.busy.clone()))
}
fn launch_bulk(
    mut db: Connection,
    id: i64,
    key: String,
    guard: BusyGuard,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let run = match bulk::begin_batch(&mut db, id) {
        Ok(run) => run,
        Err(e) if e == bulk::QUOTA_STOP => {
            return Ok((
                StatusCode::ACCEPTED,
                Json(json!({"id":id,"status":"paused"})),
            ));
        }
        Err(_) => {
            return Err(ApiError(
                StatusCode::CONFLICT,
                "Campaign is not resumable or another collection is running",
            ));
        }
    };
    tokio::task::spawn_blocking(move || {
        let _guard = guard;
        if let Err(e) = bulk::run_batch(&mut db, id, run, |route, body| {
            monid::post(&key, route, body)
        }) {
            eprintln!("Bulk campaign {id} stopped: {e}");
        }
    });
    Ok((
        StatusCode::ACCEPTED,
        Json(json!({"id":id,"status":"running"})),
    ))
}
async fn bulk_start(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(input): Json<bulk::Config>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    authorize_bulk(&s, &headers)?;
    input.validate().map_err(|_| {
        ApiError(
            StatusCode::BAD_REQUEST,
            "Invalid campaign or unconfirmed budget",
        )
    })?;
    let guard = acquire_bulk(&s)?;
    let key = monid::load_key().map_err(|_| {
        ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "Monid API key not configured",
        )
    })?;
    let mut db = storage::open()
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable"))?;
    let id = bulk::create(&mut db, &input)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Cannot create campaign"))?;
    launch_bulk(db, id, key, guard)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BulkConfirm {
    confirmed: bool,
}
async fn bulk_resume(
    State(s): State<AppState>,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(input): Json<BulkConfirm>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    authorize_bulk(&s, &headers)?;
    if !input.confirmed {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Confirm batch budget first",
        ));
    }
    let guard = acquire_bulk(&s)?;
    let key = monid::load_key().map_err(|_| {
        ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "Monid API key not configured",
        )
    })?;
    let db = storage::open()
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable"))?;
    launch_bulk(db, id, key, guard)
}
async fn bulk_pause(
    State(s): State<AppState>,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(input): Json<BulkConfirm>,
) -> ApiResult {
    authorize_bulk(&s, &headers)?;
    if !input.confirmed {
        return Err(ApiError(StatusCode::BAD_REQUEST, "Confirm pause first"));
    }
    let db = storage::open()
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable"))?;
    if !bulk::pause(&db, id)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Cannot pause campaign"))?
    {
        return Err(ApiError(StatusCode::CONFLICT, "Campaign is not running"));
    }
    Ok(Json(json!({"id":id,"pause_requested":true})))
}

async fn local_only(request: Request, next: Next) -> Response {
    let host = request.headers().get("host").and_then(|v| v.to_str().ok());
    // Optional exact Host for the private Tailscale TCP forwarder.
    // Collection also checks the exact matching Origin before any data request.
    let tailnet_host = std::env::var("TIKTOK_TAILNET_HOST").ok();
    let allowed_tailnet = tailnet_host
        .as_deref()
        .is_some_and(|h| !h.is_empty() && Some(h) == host);
    if !allowed_tailnet
        && !matches!(
            host,
            Some("127.0.0.1:8787" | "localhost:8787" | "127.0.0.1:5173" | "localhost:5173")
        )
    {
        return (StatusCode::FORBIDDEN, "Local host required").into_response();
    }
    let mut response = next.run(request).await;
    response
        .headers_mut()
        .insert("x-content-type-options", "nosniff".parse().unwrap());
    response
        .headers_mut()
        .insert("x-frame-options", "DENY".parse().unwrap());
    response
        .headers_mut()
        .insert("referrer-policy", "no-referrer".parse().unwrap());
    response
        .headers_mut()
        .insert("cache-control", "no-store".parse().unwrap());
    response.headers_mut().insert("content-security-policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'".parse().unwrap());
    response
}

// Limit simultaneous image downloads/decodes; never accept a URL from the browser.
static THUMBNAILS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);
async fn video_thumbnail(Path(id): Path<String>) -> Result<Response, ApiError> {
    let url = {
        let db = read_db()?;
        let row = one(&db, "SELECT thumbnail_url FROM videos WHERE id=?1", &[&id])?;
        row["thumbnail_url"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .ok_or(ApiError(StatusCode::NOT_FOUND, "Thumbnail not available"))?
    };
    let permit = THUMBNAILS
        .acquire()
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "Thumbnail unavailable"))?;
    let (mime, bytes) = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        crate::thumbnail::load(&id, &url)
    })
    .await
    .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Thumbnail unavailable"))?
    .map_err(|_| ApiError(StatusCode::NOT_FOUND, "Thumbnail unavailable"))?;
    Ok(([(axum::http::header::CONTENT_TYPE, mime)], bytes).into_response())
}

fn app(s: AppState) -> Router {
    let api = Router::new()
        .route("/dashboard", get(dashboard))
        .route("/videos", get(videos))
        .route("/videos/{id}", get(video))
        .route("/videos/{id}/comments", get(video_comments))
        .route("/videos/{id}/thumbnail", get(video_thumbnail))
        .route("/comments", get(comments))
        .route("/keywords", get(keywords))
        .route("/runs", get(runs))
        .route("/runs/{id}", get(run))
        .route("/runs/start", post(collect))
        .route("/bulk/jobs", get(bulk_jobs).post(bulk_start))
        .route("/bulk/jobs/{id}", get(bulk_job))
        .route("/bulk/jobs/{id}/resume", post(bulk_resume))
        .route("/bulk/jobs/{id}/pause", post(bulk_pause))
        .route("/status", get(status))
        .fallback(|| async { ApiError(StatusCode::NOT_FOUND, "API route not found") })
        .with_state(s);
    Router::new()
        .nest("/api", api)
        .fallback_service(
            ServeDir::new("web/dist").not_found_service(ServeFile::new("web/dist/index.html")),
        )
        .layer(middleware::from_fn(local_only))
}

#[tokio::main]
pub async fn serve(enable_live: bool) -> Result<(), String> {
    if !std::path::Path::new("web/dist/index.html").is_file() {
        return Err("Build web/dist first".into());
    }
    read_db().map_err(|_| "SQLite unavailable")?;
    let listener = tokio::net::TcpListener::bind(ADDRESS)
        .await
        .map_err(|e| format!("Cannot bind local server: {e}"))?;
    if enable_live {
        let mut db = storage::open()?;
        bulk::recover(&mut db)?;
    }
    println!("TikTok Collector UI: http://{ADDRESS} (live enabled: {enable_live})");
    axum::serve(
        listener,
        app(AppState {
            live: enable_live,
            busy: Arc::new(AtomicBool::new(false)),
        }),
    )
    .await
    .map_err(|_| "HTTP server stopped".into())
}

#[cfg(test)]
mod origin_tests {
    use super::*;

    fn headers(host: &str, origin: Option<&str>) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert("host", host.parse().unwrap());
        if let Some(origin) = origin {
            h.insert("origin", origin.parse().unwrap());
        }
        h
    }

    #[test]
    fn collection_accepts_only_exact_configured_origins() {
        let tail = Some("100.64.0.10:8787");
        for host in ["localhost:8787", "127.0.0.1:8787", "100.64.0.10:8787"] {
            assert!(collection_origin_allowed(
                &headers(host, Some(&format!("http://{host}"))),
                tail
            ));
        }
        for (host, origin) in [
            ("100.64.0.10:8787", None),
            ("100.64.0.10:8787", Some("https://bad.example")),
            ("100.64.0.10:8787", Some("http://localhost:8787")),
            (
                "100.64.0.10:8787",
                Some("http://100.64.0.10:8787.evil.test"),
            ),
            ("100.64.0.10:8787", Some("null")),
            ("100.64.0.10:8787", Some("https://100.64.0.10:8787")),
            ("100.64.0.11:8787", Some("http://100.64.0.11:8787")),
            ("bad.example", Some("http://bad.example")),
        ] {
            assert!(!collection_origin_allowed(&headers(host, origin), tail));
        }
        assert!(!collection_origin_allowed(
            &headers("100.64.0.10:8787", Some("http://100.64.0.10:8787")),
            None
        ));
    }

    #[tokio::test]
    async fn busy_collection_rejects_before_credentials_or_network() {
        let state = AppState {
            live: true,
            busy: Arc::new(AtomicBool::new(true)),
        };
        let h = headers("localhost:8787", Some("http://localhost:8787"));
        let input = CollectInput {
            keyword: "test".into(),
            videos: 3,
            comments: 10,
            max_requests: 21,
            confirmed: true,
        };
        let result = collect(State(state.clone()), h, Json(input)).await;
        assert!(matches!(result, Err(ApiError(StatusCode::CONFLICT, _))));
        assert!(state.busy.load(Ordering::Acquire));
    }
}
