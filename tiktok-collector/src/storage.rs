//! Durable SQLite storage for bounded Monid collections.
use rusqlite::{Connection, params};
use std::{fs, path::Path, time::Duration};

pub const DB_PATH: &str = "data/tiktok.db";

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoRecord {
    pub id: String,
    pub url: Option<String>,
    pub author: Option<Author>,
    pub text: Option<String>,
    pub views: Option<i64>,
    pub likes: Option<i64>,
    pub comments: Option<i64>,
    pub shares: Option<i64>,
    pub duration_seconds: Option<i64>,
    pub posted_at: Option<String>,
    pub thumbnail_url: Option<String>,
    pub hashtags: Option<Vec<String>>,
}
#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Author {
    pub handle: Option<String>,
    pub display_name: Option<String>,
}
#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentRecord {
    pub id: String,
    pub author: Option<String>,
    pub text: Option<String>,
    pub likes: Option<i64>,
    pub replies: Option<i64>,
    pub posted_at: Option<String>,
}

pub fn open() -> Result<Connection, String> {
    let dir = Path::new(DB_PATH).parent().unwrap();
    fs::create_dir_all(dir).map_err(|_| "Cannot create data directory")?;
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(dir, fs::Permissions::from_mode(0o700))
        .map_err(|_| "Cannot secure data directory")?;
    let db = Connection::open(DB_PATH).map_err(db_error)?;
    fs::set_permissions(DB_PATH, fs::Permissions::from_mode(0o600))
        .map_err(|_| "Cannot secure database file")?;
    initialize(&db)?;
    Ok(db)
}

pub fn db_error(e: rusqlite::Error) -> String {
    // Don't include SQL parameter data or provider text in error output.
    match e {
        rusqlite::Error::SqliteFailure(code, _) => format!("SQLite error: {:?}", code.code),
        _ => "SQLite operation failed".into(),
    }
}

pub fn initialize(db: &Connection) -> Result<(), String> {
    db.busy_timeout(Duration::from_secs(5)).map_err(db_error)?;
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;")
        .map_err(db_error)?;
    let version: i64 = db
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(db_error)?;
    if version > 3 {
        return Err("Unsupported database schema version".into());
    }
    if version == 0 {
        db.execute_batch(SCHEMA).map_err(db_error)?;
    }
    if version < 2 {
        db.execute_batch(crate::bulk::MIGRATION).map_err(db_error)?;
    }
    if version < 3 {
        db.execute_batch(crate::bulk::BALANCED_MIGRATION)
            .map_err(db_error)?;
    }
    Ok(())
}

const SCHEMA: &str = r#"
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS keywords (
    id INTEGER PRIMARY KEY,
    keyword TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS collection_runs (
    id INTEGER PRIMARY KEY,
    keyword_id INTEGER NOT NULL REFERENCES keywords(id),
    source TEXT NOT NULL DEFAULT 'monid_sft',
    started_at INTEGER NOT NULL DEFAULT (unixepoch()),
    finished_at INTEGER,
    status TEXT NOT NULL CHECK(status IN ('running','completed_scope','budget_exhausted','failed')),
    video_limit INTEGER NOT NULL,
    comment_limit INTEGER NOT NULL,
    request_budget INTEGER NOT NULL,
    http_attempts INTEGER NOT NULL DEFAULT 0,
    data_attempts INTEGER NOT NULL DEFAULT 0,
    verified_zero_calls INTEGER NOT NULL DEFAULT 0,
    cost_usd_micros INTEGER,
    videos_collected INTEGER NOT NULL DEFAULT 0,
    comments_collected INTEGER NOT NULL DEFAULT 0,
    pagination_supported INTEGER NOT NULL DEFAULT 0 CHECK(pagination_supported=0),
    replies_supported INTEGER NOT NULL DEFAULT 0 CHECK(replies_supported=0),
    partial INTEGER NOT NULL DEFAULT 1 CHECK(partial=1),
    error TEXT
);
CREATE TABLE IF NOT EXISTS videos (
    id TEXT PRIMARY KEY NOT NULL,
    url TEXT,
    author_handle TEXT,
    author_display_name TEXT,
    caption TEXT,
    views INTEGER CHECK(views>=0),
    likes INTEGER CHECK(likes>=0),
    comment_count INTEGER CHECK(comment_count>=0),
    shares INTEGER CHECK(shares>=0),
    duration_seconds INTEGER CHECK(duration_seconds>=0),
    posted_at TEXT,
    thumbnail_url TEXT,
    hashtags TEXT,
    first_seen_at INTEGER NOT NULL DEFAULT (unixepoch()),
    last_seen_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS keyword_videos (
    keyword_id INTEGER NOT NULL REFERENCES keywords(id),
    video_id TEXT NOT NULL REFERENCES videos(id),
    first_seen_at INTEGER NOT NULL DEFAULT (unixepoch()),
    last_seen_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY(keyword_id, video_id)
);
CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY NOT NULL,
    video_id TEXT NOT NULL REFERENCES videos(id),
    author TEXT,
    text TEXT,
    likes INTEGER CHECK(likes>=0),
    reply_count INTEGER CHECK(reply_count>=0),
    posted_at TEXT,
    first_seen_at INTEGER NOT NULL DEFAULT (unixepoch()),
    last_seen_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS comments_video_idx ON comments(video_id);
CREATE INDEX IF NOT EXISTS keyword_videos_video_idx ON keyword_videos(video_id);
CREATE INDEX IF NOT EXISTS runs_keyword_idx ON collection_runs(keyword_id, started_at);
PRAGMA user_version=1;
COMMIT;
"#;

pub fn begin_run(
    db: &mut Connection,
    keyword: &str,
    videos: usize,
    comments: usize,
    budget: usize,
) -> Result<(i64, i64), String> {
    let tx = db.transaction().map_err(db_error)?;
    let result = begin_run_on(&tx, keyword, videos, comments, budget)?;
    tx.commit().map_err(db_error)?;
    Ok(result)
}

pub(crate) fn begin_run_on(
    tx: &Connection,
    keyword: &str,
    videos: usize,
    comments: usize,
    budget: usize,
) -> Result<(i64, i64), String> {
    if tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM collection_runs WHERE status='running')",
            [],
            |r| r.get::<_, bool>(0),
        )
        .map_err(db_error)?
    {
        return Err("Another collection is running or interrupted".into());
    }
    tx.execute(
        "INSERT INTO keywords(keyword) VALUES(?1) ON CONFLICT(keyword) DO NOTHING",
        [keyword],
    )
    .map_err(db_error)?;
    let kid: i64 = tx
        .query_row("SELECT id FROM keywords WHERE keyword=?1", [keyword], |r| {
            r.get(0)
        })
        .map_err(db_error)?;
    tx.execute("INSERT INTO collection_runs(keyword_id,status,video_limit,comment_limit,request_budget,cost_usd_micros) VALUES(?1,'running',?2,?3,?4,0)", params![kid,videos as i64,comments as i64,budget as i64]).map_err(db_error)?;
    let rid = tx.last_insert_rowid();
    Ok((kid, rid))
}

pub fn attempt(db: &Connection, run: i64, data: bool) -> Result<(), String> {
    if data && crate::bulk::quota_remaining(db)? == 0 {
        return Err(crate::bulk::QUOTA_STOP.into());
    }
    let n=db.execute("UPDATE collection_runs SET http_attempts=http_attempts+1,data_attempts=data_attempts+?2,cost_usd_micros=CASE WHEN ?2=1 THEN NULL ELSE cost_usd_micros END WHERE id=?1 AND status='running' AND http_attempts<request_budget",params![run,data as i64]).map_err(db_error)?;
    if n != 1 {
        return Err("Request budget exhausted or run closed".into());
    }
    Ok(())
}
pub fn verified(db: &Connection, run: i64) -> Result<(), String> {
    let n=db.execute("UPDATE collection_runs SET verified_zero_calls=verified_zero_calls+1,cost_usd_micros=CASE WHEN data_attempts=verified_zero_calls+1 THEN 0 ELSE NULL END WHERE id=?1 AND status='running' AND verified_zero_calls<data_attempts",[run]).map_err(db_error)?;
    if n != 1 {
        return Err("Invalid billing audit state".into());
    }
    Ok(())
}

pub fn save_videos(
    db: &mut Connection,
    kid: i64,
    run: i64,
    videos: &[VideoRecord],
    search: bool,
) -> Result<(), String> {
    let tx = db.transaction().map_err(db_error)?;
    save_videos_on(&tx, kid, run, videos, search)?;
    tx.commit().map_err(db_error)
}

pub(crate) fn save_videos_on(
    tx: &Connection,
    kid: i64,
    run: i64,
    videos: &[VideoRecord],
    search: bool,
) -> Result<(), String> {
    for v in videos {
        let (handle, name) = v
            .author
            .as_ref()
            .map(|a| (a.handle.as_deref(), a.display_name.as_deref()))
            .unwrap_or((None, None));
        let hashtags = v.hashtags.as_ref().map(|h| h.join(" "));
        tx.execute("INSERT INTO videos(id,url,author_handle,author_display_name,caption,views,likes,comment_count,shares,duration_seconds,posted_at,thumbnail_url,hashtags)
            VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)
            ON CONFLICT(id) DO UPDATE SET url=coalesce(excluded.url,videos.url),author_handle=coalesce(excluded.author_handle,videos.author_handle),
            author_display_name=coalesce(excluded.author_display_name,videos.author_display_name),caption=coalesce(excluded.caption,videos.caption),
            views=coalesce(excluded.views,videos.views),likes=coalesce(excluded.likes,videos.likes),comment_count=coalesce(excluded.comment_count,videos.comment_count),
            shares=coalesce(excluded.shares,videos.shares),duration_seconds=coalesce(excluded.duration_seconds,videos.duration_seconds),
            posted_at=coalesce(excluded.posted_at,videos.posted_at),thumbnail_url=coalesce(excluded.thumbnail_url,videos.thumbnail_url),
            hashtags=coalesce(excluded.hashtags,videos.hashtags),last_seen_at=unixepoch()",
            params![v.id,v.url,handle,name,v.text,v.views,v.likes,v.comments,v.shares,v.duration_seconds,v.posted_at,v.thumbnail_url,hashtags]).map_err(db_error)?;
        tx.execute("INSERT INTO keyword_videos(keyword_id,video_id) VALUES(?1,?2) ON CONFLICT(keyword_id,video_id) DO UPDATE SET last_seen_at=unixepoch()",params![kid,v.id]).map_err(db_error)?;
    }
    if search {
        tx.execute(
            "UPDATE collection_runs SET videos_collected=videos_collected+?2 WHERE id=?1",
            params![run, videos.len() as i64],
        )
        .map_err(db_error)?;
    }
    Ok(())
}

pub fn save_comments(
    db: &mut Connection,
    run: i64,
    video: &str,
    comments: &[CommentRecord],
) -> Result<(), String> {
    let tx = db.transaction().map_err(db_error)?;
    save_comments_on(&tx, run, video, comments)?;
    tx.commit().map_err(db_error)
}

pub(crate) fn save_comments_on(
    tx: &Connection,
    run: i64,
    video: &str,
    comments: &[CommentRecord],
) -> Result<(), String> {
    for c in comments {
        let changed=tx.execute("INSERT INTO comments(id,video_id,author,text,likes,reply_count,posted_at) VALUES(?1,?2,?3,?4,?5,?6,?7)
            ON CONFLICT(id) DO UPDATE SET author=coalesce(excluded.author,comments.author),text=coalesce(excluded.text,comments.text),
            likes=coalesce(excluded.likes,comments.likes),reply_count=coalesce(excluded.reply_count,comments.reply_count),
            posted_at=coalesce(excluded.posted_at,comments.posted_at),last_seen_at=unixepoch()
            WHERE comments.video_id=excluded.video_id",
            params![c.id,video,c.author,c.text,c.likes,c.replies,c.posted_at]).map_err(db_error)?;
        if changed != 1 {
            return Err("Comment ID belongs to another video; page rolled back".into());
        }
    }
    tx.execute(
        "UPDATE collection_runs SET comments_collected=comments_collected+?2 WHERE id=?1",
        params![run, comments.len() as i64],
    )
    .map_err(db_error)?;
    Ok(())
}

pub fn finish(db: &Connection, run: i64, status: &str, error: Option<&str>) -> Result<(), String> {
    let n=db.execute("UPDATE collection_runs SET status=?2,finished_at=unixepoch(),error=?3 WHERE id=?1 AND status='running'",params![run,status,error]).map_err(db_error)?;
    if n != 1 {
        return Err("Cannot finalize run".into());
    }
    Ok(())
}

pub fn summary(db: &Connection, run: i64) -> Result<String, String> {
    db.query_row("SELECT status,http_attempts,data_attempts,verified_zero_calls,cost_usd_micros,videos_collected,comments_collected FROM collection_runs WHERE id=?1",[run],|r|{
        let cost:Option<i64>=r.get(4)?;
        Ok(format!("run={} status={} http_requests={} data_calls={} verified_zero_calls={} cost_usd_micros={} videos={} comments={} pagination=unsupported replies=unsupported partial=true",
            run,r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,i64>(2)?,r.get::<_,i64>(3)?,cost.map(|c|c.to_string()).unwrap_or_else(||"unknown".into()),r.get::<_,i64>(5)?,r.get::<_,i64>(6)?))
    }).map_err(db_error)
}

#[cfg(test)]
mod migration_tests {
    use super::*;
    #[test]
    fn migration_from_v1_keeps_data_and_backfills_call_counts() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(SCHEMA).unwrap();
        db.execute_batch("INSERT INTO keywords(id,keyword) VALUES(1,'old');
            INSERT INTO collection_runs(id,keyword_id,status,video_limit,comment_limit,request_budget,http_attempts,data_attempts,verified_zero_calls,cost_usd_micros,finished_at)
            VALUES(1,1,'completed_scope',1,1,9,9,3,3,0,unixepoch()-30);
            INSERT INTO videos(id,caption) VALUES('old-id','original caption');
            INSERT INTO keyword_videos(keyword_id,video_id) VALUES(1,'old-id');
            INSERT INTO comments(id,video_id,text) VALUES('old-comment','old-id','original comment');").unwrap();
        initialize(&db).unwrap();
        assert_eq!(
            db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            3
        );
        assert_eq!(
            db.query_row("SELECT caption FROM videos", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "original caption"
        );
        assert_eq!(
            db.query_row("SELECT text FROM comments", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "original comment"
        );
        assert_eq!(
            db.query_row("SELECT count(*) FROM api_call_log", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            3
        );
        assert_eq!(crate::bulk::quota_remaining(&db).unwrap(), 37);
        initialize(&db).unwrap();
        assert_eq!(
            db.query_row("SELECT count(*) FROM api_call_log", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            3
        );
    }
}
