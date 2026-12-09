//! Resumable bounded hashtag campaigns. No pagination, retries, or paid fallbacks.
use crate::{
    live::MonidProvider,
    monid::MetadataRoute,
    storage::{self, VideoRecord},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

pub const QUOTA_STOP: &str = "Local data quota exhausted";
pub const BATCH_CALLS: i64 = 40;
pub const MIGRATION: &str = r#"
BEGIN IMMEDIATE;
CREATE TABLE bulk_jobs(
 id INTEGER PRIMARY KEY, tags TEXT NOT NULL, target INTEGER NOT NULL CHECK(target BETWEEN 1 AND 100),
 comment_limit INTEGER NOT NULL CHECK(comment_limit BETWEEN 0 AND 50),
 detail_limit INTEGER NOT NULL CHECK(detail_limit BETWEEN 0 AND 20),
 status TEXT NOT NULL CHECK(status IN ('ready','running','paused','completed','shortfall','failed')),
 pause_requested INTEGER NOT NULL DEFAULT 0, inflight TEXT, reason TEXT,
 duplicate_count INTEGER NOT NULL DEFAULT 0, rejected_count INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL DEFAULT(unixepoch()), updated_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE bulk_queries(
 job_id INTEGER NOT NULL REFERENCES bulk_jobs(id), position INTEGER NOT NULL,
 query TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(job_id,position), UNIQUE(job_id,query)
);
CREATE TABLE bulk_job_videos(
 job_id INTEGER NOT NULL REFERENCES bulk_jobs(id), video_id TEXT NOT NULL REFERENCES videos(id),
 tags TEXT NOT NULL, detail_state TEXT NOT NULL CHECK(detail_state IN ('pending','done','skipped')),
 comment_state TEXT NOT NULL CHECK(comment_state IN ('pending','done','skipped')),
 comment_count INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(job_id,video_id)
);
ALTER TABLE collection_runs ADD COLUMN bulk_job_id INTEGER REFERENCES bulk_jobs(id);
CREATE INDEX bulk_run_idx ON collection_runs(bulk_job_id);
CREATE UNIQUE INDEX one_running_collection ON collection_runs(status) WHERE status='running';
CREATE TABLE api_call_log(
 id INTEGER PRIMARY KEY, run_id INTEGER NOT NULL REFERENCES collection_runs(id),
 attempted_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE INDEX api_call_time_idx ON api_call_log(attempted_at);
-- Earlier runs have only aggregate counts; conservatively assign their calls to finish time.
WITH RECURSIVE seq(n) AS (
 SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<(SELECT coalesce(max(data_attempts),0) FROM collection_runs)
)
INSERT INTO api_call_log(run_id,attempted_at)
 SELECT r.id,coalesce(r.finished_at,unixepoch()) FROM collection_runs r JOIN seq ON seq.n<=r.data_attempts;
CREATE TRIGGER api_call_cap BEFORE UPDATE OF data_attempts ON collection_runs
 WHEN NEW.data_attempts>OLD.data_attempts AND (
   (SELECT count(*) FROM api_call_log WHERE attempted_at>unixepoch()-3600)>=40 OR
   (SELECT count(*) FROM api_call_log WHERE attempted_at>=unixepoch('now','start of day'))>=200
 )
 BEGIN SELECT RAISE(ABORT,'Local data quota exhausted'); END;
CREATE TRIGGER api_call_record AFTER UPDATE OF data_attempts ON collection_runs
 WHEN NEW.data_attempts>OLD.data_attempts
 BEGIN INSERT INTO api_call_log(run_id) VALUES(NEW.id); END;
PRAGMA user_version=2;
COMMIT;
"#;

// Existing campaigns retain their original total-only semantics.
pub const BALANCED_MIGRATION: &str = r#"
BEGIN IMMEDIATE;
CREATE TABLE bulk_group_targets(
 job_id INTEGER NOT NULL REFERENCES bulk_jobs(id), tag TEXT NOT NULL,
 target INTEGER NOT NULL CHECK(target BETWEEN 1 AND 100),
 PRIMARY KEY(job_id,tag)
);
ALTER TABLE bulk_job_videos ADD COLUMN assigned_tag TEXT;
CREATE INDEX bulk_assignment_idx ON bulk_job_videos(job_id,assigned_tag);
PRAGMA user_version=3;
COMMIT;
"#;

pub fn quota_remaining(db: &Connection) -> Result<i64, String> {
    db.query_row("SELECT max(0,min(40-(SELECT count(*) FROM api_call_log WHERE attempted_at>unixepoch()-3600),200-(SELECT count(*) FROM api_call_log WHERE attempted_at>=unixepoch('now','start of day'))))",[],|r|r.get(0)).map_err(storage::db_error)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub hashtags: Vec<String>,
    pub extra_queries: Vec<String>,
    pub target: usize,
    #[serde(default)]
    pub tag_targets: Option<BTreeMap<String, usize>>,
    pub comments: usize,
    pub detail_limit: usize,
    pub confirmed: bool,
}
fn normalized_tag(s: &str) -> Option<String> {
    let tag = s
        .trim()
        .strip_prefix('#')
        .unwrap_or(s.trim())
        .to_ascii_lowercase();
    (!tag.is_empty()
        && tag.len() <= 80
        && tag.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_'))
    .then(|| format!("#{tag}"))
}
impl Config {
    pub fn validate(&self) -> Result<(Vec<String>, Vec<String>), String> {
        if !self.confirmed
            || !(1..=4).contains(&self.hashtags.len())
            || self.extra_queries.len() > 8
            || !(1..=100).contains(&self.target)
            || self.comments > 50
            || self.detail_limit > 20
        {
            return Err("Confirm budget; 1–4 hashtags, up to 8 extra queries, 1–100 videos, 0–50 comments, 0–20 details".into());
        }
        let mut tags = Vec::new();
        for raw in &self.hashtags {
            let tag = normalized_tag(raw)
                .ok_or("Invalid hashtag (ASCII letters, digits or underscore)")?;
            if !tags.contains(&tag) {
                tags.push(tag);
            }
        }
        if let Some(targets) = &self.tag_targets {
            if targets.len() != tags.len()
                || tags
                    .iter()
                    .any(|t| !targets.get(t).is_some_and(|n| (1..=100).contains(n)))
                || targets.values().any(|n| !(1..=100).contains(n))
                || targets.values().sum::<usize>() != self.target
            {
                return Err(
                    "Each hashtag needs a positive target; sum must equal target (max 100)".into(),
                );
            }
        }
        let mut queries = tags.clone();
        for raw in &self.extra_queries {
            let q = raw.trim();
            if q.is_empty() || q.chars().count() > 200 {
                return Err("Invalid extra query".into());
            }
            if !queries.iter().any(|s| s.to_lowercase() == q.to_lowercase()) {
                queries.push(q.to_owned());
            }
        }
        if queries.len() > 12 {
            return Err("Maximum 12 queries".into());
        }
        Ok((tags, queries))
    }
}

pub fn create(db: &mut Connection, c: &Config) -> Result<i64, String> {
    let (tags, queries) = c.validate()?;
    let tx = db.transaction().map_err(storage::db_error)?;
    tx.execute("INSERT INTO bulk_jobs(tags,target,comment_limit,detail_limit,status) VALUES(?1,?2,?3,?4,'ready')",params![tags.join(" "),c.target as i64,c.comments as i64,c.detail_limit as i64]).map_err(storage::db_error)?;
    let id = tx.last_insert_rowid();
    if let Some(targets) = &c.tag_targets {
        for (tag, target) in targets {
            tx.execute(
                "INSERT INTO bulk_group_targets(job_id,tag,target) VALUES(?1,?2,?3)",
                params![id, tag, *target as i64],
            )
            .map_err(storage::db_error)?;
        }
    }
    for (i, q) in queries.iter().enumerate() {
        tx.execute(
            "INSERT INTO bulk_queries(job_id,position,query) VALUES(?1,?2,?3)",
            params![id, i as i64, q],
        )
        .map_err(storage::db_error)?;
    }
    tx.commit().map_err(storage::db_error)?;
    Ok(id)
}
pub fn begin_batch(db: &mut Connection, id: i64) -> Result<i64, String> {
    let tx = db.transaction().map_err(storage::db_error)?;
    let (status, tags, target, comments, inflight): (String, String, i64, i64, Option<String>) = tx
        .query_row(
            "SELECT status,tags,target,comment_limit,inflight FROM bulk_jobs WHERE id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .map_err(storage::db_error)?;
    if !matches!(status.as_str(), "ready" | "paused") || inflight.is_some() {
        return Err("Campaign is not resumable".into());
    }
    if quota_remaining(&tx)? == 0 {
        tx.execute(
            "UPDATE bulk_jobs SET status='paused',reason=?2,updated_at=unixepoch() WHERE id=?1",
            params![id, QUOTA_STOP],
        )
        .map_err(storage::db_error)?;
        tx.commit().map_err(storage::db_error)?;
        return Err(QUOTA_STOP.into());
    }
    // Run rows reuse the existing billing audit; the first hashtag is the batch label.
    let (_, run) = storage::begin_run_on(
        &tx,
        tags.split_whitespace().next().ok_or("No hashtags")?,
        target as usize,
        comments as usize,
        (BATCH_CALLS * 3) as usize,
    )?;
    tx.execute(
        "UPDATE collection_runs SET bulk_job_id=?2,source='monid_sft_bulk' WHERE id=?1",
        params![run, id],
    )
    .map_err(storage::db_error)?;
    tx.execute("UPDATE bulk_jobs SET status='running',pause_requested=0,reason=NULL,updated_at=unixepoch() WHERE id=?1",[id]).map_err(storage::db_error)?;
    tx.commit().map_err(storage::db_error)?;
    Ok(run)
}
pub fn pause(db: &Connection, id: i64) -> Result<bool, String> {
    Ok(db.execute("UPDATE bulk_jobs SET pause_requested=1,updated_at=unixepoch() WHERE id=?1 AND status='running'",[id]).map_err(storage::db_error)?==1)
}
pub fn recover(db: &mut Connection) -> Result<(), String> {
    let tx = db.transaction().map_err(storage::db_error)?;
    // A request without a durable checkpoint may already have executed. Never replay it.
    tx.execute_batch("UPDATE collection_runs SET status=CASE WHEN bulk_job_id IN (SELECT id FROM bulk_jobs WHERE inflight IS NOT NULL) THEN 'failed' ELSE 'budget_exhausted' END,finished_at=unixepoch(),error='Service interrupted' WHERE bulk_job_id IS NOT NULL AND status='running';
      UPDATE bulk_jobs SET status=CASE WHEN inflight IS NULL THEN 'paused' ELSE 'failed' END, reason=CASE WHEN inflight IS NULL THEN 'Service interrupted; resume manually' ELSE 'Interrupted request; no automatic replay or further calls' END,pause_requested=0,updated_at=unixepoch() WHERE status='running';").map_err(storage::db_error)?;
    tx.commit().map_err(storage::db_error)
}

fn matched_tags(v: &VideoRecord, tags: &[String]) -> Vec<String> {
    let mut observed = BTreeSet::new();
    if let Some(h) = &v.hashtags {
        observed.extend(h.iter().filter_map(|s| normalized_tag(s)));
    }
    if let Some(text) = &v.text {
        for part in text.split('#').skip(1) {
            let token: String = part
                .chars()
                .take_while(|c| c.is_alphanumeric() || *c == '_')
                .collect();
            if let Some(tag) = normalized_tag(&token) {
                observed.insert(tag);
            }
        }
    }
    tags.iter()
        .filter(|t| observed.contains(*t))
        .cloned()
        .collect()
}
fn link_video(db: &Connection, run: i64, v: &VideoRecord, tags: &[String]) -> Result<(), String> {
    for tag in tags {
        db.execute(
            "INSERT INTO keywords(keyword) VALUES(?1) ON CONFLICT(keyword) DO NOTHING",
            [tag],
        )
        .map_err(storage::db_error)?;
        let kid = db
            .query_row("SELECT id FROM keywords WHERE keyword=?1", [tag], |r| {
                r.get(0)
            })
            .map_err(storage::db_error)?;
        storage::save_videos_on(db, kid, run, std::slice::from_ref(v), false)?;
    }
    Ok(())
}
fn stored_comments(db: &Connection, id: &str) -> Result<i64, String> {
    db.query_row(
        "SELECT count(*) FROM comments WHERE video_id=?1",
        [id],
        |r| r.get(0),
    )
    .map_err(storage::db_error)
}
fn detail_needed(db: &Connection, id: &str) -> Result<bool, String> {
    db.query_row("SELECT url IS NULL OR author_handle IS NULL OR caption IS NULL OR views IS NULL OR likes IS NULL OR comment_count IS NULL OR shares IS NULL OR thumbnail_url IS NULL FROM videos WHERE id=?1",[id],|r|r.get(0)).map_err(storage::db_error)
}
fn comment_needed(db: &Connection, id: &str, limit: i64) -> Result<bool, String> {
    if limit == 0 || stored_comments(db, id)? >= limit {
        return Ok(false);
    }
    let count: Option<i64> = db
        .query_row("SELECT comment_count FROM videos WHERE id=?1", [id], |r| {
            r.get(0)
        })
        .map_err(storage::db_error)?;
    Ok(count != Some(0))
}
fn checkpoint(db: &Connection, id: i64) -> Result<(), String> {
    db.execute(
        "UPDATE bulk_jobs SET inflight=NULL,updated_at=unixepoch() WHERE id=?1",
        [id],
    )
    .map_err(storage::db_error)?;
    Ok(())
}
// A video may match multiple hashtags, but occupies exactly one target slot.
// Move a previously assigned multi-tag video only when doing so frees a slot.
// The bounded augmenting search avoids a greedy assignment causing false shortfalls.
#[derive(Clone)]
struct Assignment {
    matches: Vec<String>,
    tag: String,
}
type Assignments = BTreeMap<String, Assignment>;
type Targets = BTreeMap<String, usize>;

fn allocate(
    video: &str,
    matches: &[String],
    targets: &Targets,
    assigned: &mut Assignments,
    visited: &mut BTreeSet<String>,
) -> bool {
    if !visited.insert(video.to_owned()) {
        return false;
    }
    let mut choices = matches
        .iter()
        .filter(|tag| targets.contains_key(*tag))
        .cloned()
        .collect::<Vec<_>>();
    // First use a free slot, preferring the least-filled relative target.
    choices.sort_by_key(|tag| {
        let n = assigned.values().filter(|a| &a.tag == tag).count();
        (n * 10000 / targets[tag], tag.clone())
    });
    for tag in &choices {
        if assigned.values().filter(|a| &a.tag == tag).count() < targets[tag] {
            assigned.insert(
                video.to_owned(),
                Assignment {
                    matches: matches.to_vec(),
                    tag: tag.clone(),
                },
            );
            return true;
        }
    }
    for tag in choices {
        let occupants = assigned
            .iter()
            .filter(|(id, a)| id.as_str() != video && a.tag == tag)
            .map(|(id, a)| (id.clone(), a.matches.clone()))
            .collect::<Vec<_>>();
        for (other, alternatives) in occupants {
            let alternatives = alternatives
                .into_iter()
                .filter(|t| t != &tag)
                .collect::<Vec<_>>();
            // Keep the old assignment in place while searching for an alternative.
            if allocate(&other, &alternatives, targets, assigned, visited) {
                // Preserve all evidence, not just the alternatives used in this step.
                assigned.get_mut(&other).unwrap().matches.push(tag.clone());
                assigned.insert(
                    video.to_owned(),
                    Assignment {
                        matches: matches.to_vec(),
                        tag: tag.clone(),
                    },
                );
                return true;
            }
        }
    }
    false
}
fn load_targets(db: &Connection, id: i64) -> Result<Targets, String> {
    let mut q = db
        .prepare("SELECT tag,target FROM bulk_group_targets WHERE job_id=?1")
        .map_err(storage::db_error)?;
    q.query_map([id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, u16>(1)? as usize))
    })
    .map_err(storage::db_error)?
    .collect::<Result<Targets, _>>()
    .map_err(storage::db_error)
}
fn load_assignments(db: &Connection, id: i64) -> Result<Assignments, String> {
    let mut q=db.prepare("SELECT video_id,tags,assigned_tag FROM bulk_job_videos WHERE job_id=?1 AND assigned_tag IS NOT NULL").map_err(storage::db_error)?;
    q.query_map([id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            Assignment {
                matches: r
                    .get::<_, String>(1)?
                    .split_whitespace()
                    .map(str::to_owned)
                    .collect(),
                tag: r.get(2)?,
            },
        ))
    })
    .map_err(storage::db_error)?
    .collect::<Result<Assignments, _>>()
    .map_err(storage::db_error)
}

fn save_search(
    db: &mut Connection,
    id: i64,
    run: i64,
    pos: i64,
    videos: Vec<VideoRecord>,
    tags: &[String],
    target: i64,
    comments: i64,
) -> Result<(), String> {
    let tx = db.transaction().map_err(storage::db_error)?;
    let mut total: i64 = tx
        .query_row(
            "SELECT count(*) FROM bulk_job_videos WHERE job_id=?1",
            [id],
            |r| r.get(0),
        )
        .map_err(storage::db_error)?;
    let targets = load_targets(&tx, id)?;
    let mut assigned = load_assignments(&tx, id)?;
    let (mut duplicates, mut rejected, mut added) = (0, 0, 0);
    for v in videos {
        let matches = matched_tags(&v, tags);
        if matches.is_empty() {
            rejected += 1;
            continue;
        }
        let existing: Option<String> = tx
            .query_row(
                "SELECT tags FROM bulk_job_videos WHERE job_id=?1 AND video_id=?2",
                params![id, v.id],
                |r| r.get(0),
            )
            .optional()
            .map_err(storage::db_error)?;
        if let Some(old) = existing {
            duplicates += 1;
            let combined = old
                .split_whitespace()
                .map(str::to_owned)
                .chain(matches.iter().cloned())
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect::<Vec<_>>();
            if let Some(a) = assigned.get_mut(&v.id) {
                a.matches = combined.clone();
            }
            link_video(&tx, run, &v, &matches)?;
            tx.execute(
                "UPDATE bulk_job_videos SET tags=?3 WHERE job_id=?1 AND video_id=?2",
                params![id, v.id, combined.join(" ")],
            )
            .map_err(storage::db_error)?;
            continue;
        }
        if total >= target {
            continue;
        }
        if !targets.is_empty()
            && !allocate(
                &v.id,
                &matches,
                &targets,
                &mut assigned,
                &mut BTreeSet::new(),
            )
        {
            continue;
        }
        link_video(&tx, run, &v, &matches)?;
        let detail = if detail_needed(&tx, &v.id)? {
            "pending"
        } else {
            "skipped"
        };
        let comment = if comment_needed(&tx, &v.id, comments)? {
            "pending"
        } else {
            "skipped"
        };
        let existing_count = stored_comments(&tx, &v.id)?;
        tx.execute("INSERT INTO bulk_job_videos(job_id,video_id,tags,detail_state,comment_state,comment_count) VALUES(?1,?2,?3,?4,?5,?6)",params![id,v.id,matches.join(" "),detail,comment,existing_count]).map_err(storage::db_error)?;
        total += 1;
        added += 1;
    }
    for (video, a) in &assigned {
        tx.execute(
            "UPDATE bulk_job_videos SET assigned_tag=?3 WHERE job_id=?1 AND video_id=?2",
            params![id, video, a.tag],
        )
        .map_err(storage::db_error)?;
    }
    tx.execute(
        "UPDATE bulk_queries SET done=1 WHERE job_id=?1 AND position=?2",
        params![id, pos],
    )
    .map_err(storage::db_error)?;
    tx.execute("UPDATE bulk_jobs SET duplicate_count=duplicate_count+?2,rejected_count=rejected_count+?3 WHERE id=?1",params![id,duplicates,rejected]).map_err(storage::db_error)?;
    tx.execute(
        "UPDATE collection_runs SET videos_collected=videos_collected+?2 WHERE id=?1",
        params![run, added],
    )
    .map_err(storage::db_error)?;
    checkpoint(&tx, id)?;
    tx.commit().map_err(storage::db_error)
}
enum Task {
    Search(i64, String),
    Detail(String, String),
    Comments(String),
}
fn next_task(
    db: &Connection,
    id: i64,
    target: i64,
    detail_limit: i64,
    comments: i64,
) -> Result<Option<Task>, String> {
    let total: i64 = db
        .query_row(
            "SELECT count(*) FROM bulk_job_videos WHERE job_id=?1",
            [id],
            |r| r.get(0),
        )
        .map_err(storage::db_error)?;
    if total < target {
        let q=db.query_row("SELECT position,query FROM bulk_queries WHERE job_id=?1 AND done=0 ORDER BY position LIMIT 1",[id],|r|Ok(Task::Search(r.get(0)?,r.get(1)?))).optional().map_err(storage::db_error)?;
        if q.is_some() {
            return Ok(q);
        }
    }
    let done: i64 = db
        .query_row(
            "SELECT count(*) FROM bulk_job_videos WHERE job_id=?1 AND detail_state='done'",
            [id],
            |r| r.get(0),
        )
        .map_err(storage::db_error)?;
    if done >= detail_limit {
        db.execute("UPDATE bulk_job_videos SET detail_state='skipped' WHERE job_id=?1 AND detail_state='pending'",[id]).map_err(storage::db_error)?;
    } else {
        let q=db.query_row("SELECT video_id,tags FROM bulk_job_videos WHERE job_id=?1 AND detail_state='pending' ORDER BY video_id LIMIT 1",[id],|r|Ok(Task::Detail(r.get(0)?,r.get(1)?))).optional().map_err(storage::db_error)?;
        if let Some(Task::Detail(ref vid, _)) = q {
            if detail_needed(db, vid)? {
                return Ok(q);
            }
            db.execute(
                "UPDATE bulk_job_videos SET detail_state='skipped' WHERE job_id=?1 AND video_id=?2",
                params![id, vid],
            )
            .map_err(storage::db_error)?;
            return next_task(db, id, target, detail_limit, comments);
        }
    }
    loop {
        let vid:Option<String>=db.query_row("SELECT video_id FROM bulk_job_videos WHERE job_id=?1 AND comment_state='pending' ORDER BY video_id LIMIT 1",[id],|r|r.get(0)).optional().map_err(storage::db_error)?;
        let Some(vid) = vid else { return Ok(None) };
        if comment_needed(db, &vid, comments)? {
            return Ok(Some(Task::Comments(vid)));
        }
        db.execute("UPDATE bulk_job_videos SET comment_state='skipped',comment_count=(SELECT count(*) FROM comments WHERE video_id=?2) WHERE job_id=?1 AND video_id=?2",params![id,vid]).map_err(storage::db_error)?;
    }
}
fn finish(
    db: &mut Connection,
    id: i64,
    run: i64,
    status: &str,
    reason: Option<&str>,
) -> Result<(), String> {
    let tx = db.transaction().map_err(storage::db_error)?;
    let run_status = match status {
        "completed" | "shortfall" => "completed_scope",
        "paused" => "budget_exhausted",
        _ => "failed",
    };
    storage::finish(&tx, run, run_status, reason)?;
    tx.execute("UPDATE bulk_jobs SET status=?2,reason=?3,pause_requested=0,updated_at=unixepoch() WHERE id=?1",params![id,status,reason]).map_err(storage::db_error)?;
    tx.commit().map_err(storage::db_error)
}
pub fn run_batch(
    db: &mut Connection,
    id: i64,
    run: i64,
    request: impl FnMut(MetadataRoute, Value) -> Result<Value, String>,
) -> Result<(), String> {
    let (tags, target, comments, details): (String, i64, i64, i64) = db
        .query_row(
            "SELECT tags,target,comment_limit,detail_limit FROM bulk_jobs WHERE id=?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
        .map_err(storage::db_error)?;
    let tags = tags
        .split_whitespace()
        .map(str::to_owned)
        .collect::<Vec<_>>();
    let mut p = MonidProvider {
        db,
        request,
        run,
        remaining: (BATCH_CALLS * 3) as usize,
    };
    let result = (|| -> Result<(&'static str, Option<&'static str>), String> {
        loop {
            let paused: bool =
                p.db.query_row(
                    "SELECT pause_requested FROM bulk_jobs WHERE id=?1",
                    [id],
                    |r| r.get(0),
                )
                .map_err(storage::db_error)?;
            if paused {
                return Ok(("paused", Some("Paused by user")));
            }
            let Some(task) = next_task(p.db, id, target, details, comments)? else {
                let n: i64 =
                    p.db.query_row(
                        "SELECT count(*) FROM bulk_job_videos WHERE job_id=?1",
                        [id],
                        |r| r.get(0),
                    )
                    .map_err(storage::db_error)?;
                return Ok(if n >= target {
                    ("completed", None)
                } else {
                    (
                        "shortfall",
                        Some("Search queries exhausted; not enough exact hashtag matches"),
                    )
                });
            };
            if p.remaining < 3 || quota_remaining(p.db)? == 0 {
                return Ok(("paused", Some(QUOTA_STOP)));
            }
            let label = match &task {
                Task::Search(_, q) => format!("search:{q}"),
                Task::Detail(v, _) => format!("detail:{v}"),
                Task::Comments(v) => format!("comments:{v}"),
            };
            p.db.execute(
                "UPDATE bulk_jobs SET inflight=?2,updated_at=unixepoch() WHERE id=?1",
                params![id, label],
            )
            .map_err(storage::db_error)?;
            match task {
                Task::Search(pos, q) => {
                    let videos = p.search(&q, 20)?.ok_or("Search budget unavailable")?;
                    save_search(p.db, id, run, pos, videos, &tags, target, comments)?;
                }
                Task::Detail(vid, matched) => {
                    let v = p.video(&vid)?.ok_or("Detail budget unavailable")?;
                    let tx = p.db.transaction().map_err(storage::db_error)?;
                    link_video(
                        &tx,
                        run,
                        &v,
                        &matched
                            .split_whitespace()
                            .map(str::to_owned)
                            .collect::<Vec<_>>(),
                    )?;
                    let needed = comment_needed(&tx, &vid, comments)?;
                    tx.execute("UPDATE bulk_job_videos SET detail_state='done',comment_state=CASE WHEN ?3 THEN 'pending' ELSE 'skipped' END WHERE job_id=?1 AND video_id=?2",params![id,vid,needed]).map_err(storage::db_error)?;
                    checkpoint(&tx, id)?;
                    tx.commit().map_err(storage::db_error)?;
                }
                Task::Comments(vid) => {
                    let list = p
                        .comments(&vid, comments as usize)?
                        .ok_or("Comment budget unavailable")?;
                    let tx = p.db.transaction().map_err(storage::db_error)?;
                    storage::save_comments_on(&tx, run, &vid, &list)?;
                    tx.execute("UPDATE bulk_job_videos SET comment_state='done',comment_count=(SELECT count(*) FROM comments WHERE video_id=?2) WHERE job_id=?1 AND video_id=?2",params![id,vid]).map_err(storage::db_error)?;
                    checkpoint(&tx, id)?;
                    tx.commit().map_err(storage::db_error)?;
                }
            }
        }
    })();
    match result {
        Ok((status, reason)) => finish(p.db, id, run, status, reason),
        Err(e) if e == QUOTA_STOP => {
            checkpoint(p.db, id)?;
            finish(p.db, id, run, "paused", Some(QUOTA_STOP))
        }
        Err(e) => {
            finish(p.db, id, run, "failed", Some(&e))?;
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::monid::REQUIRED;
    use serde_json::json;
    use std::cell::{Cell, RefCell};

    fn db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        storage::initialize(&db).unwrap();
        db
    }
    fn cfg(target: usize, comments: usize, details: usize) -> Config {
        Config {
            hashtags: vec![
                "#gocmechon".into(),
                "#mevabe".into(),
                "#dochoithongminh".into(),
                "#sanphamgiadung".into(),
            ],
            extra_queries: vec![
                "góc mẹ chọn".into(),
                "đồ dùng mẹ và bé".into(),
                "đồ chơi giáo dục cho bé".into(),
                "đồ gia dụng tiện ích".into(),
            ],
            target,
            tag_targets: None,
            comments,
            detail_limit: details,
            confirmed: true,
        }
    }
    fn number(db: &Connection, sql: &str) -> i64 {
        db.query_row(sql, [], |r| r.get(0)).unwrap()
    }
    fn state(db: &Connection, id: i64) -> String {
        db.query_row("SELECT status FROM bulk_jobs WHERE id=?1", [id], |r| {
            r.get(0)
        })
        .unwrap()
    }
    fn id(i: usize) -> String {
        format!("770000000000000{i:04}")
    }
    fn video(i: usize, tag: &str, missing: bool) -> Value {
        let mut v = json!({"id":id(i),"text":format!("Review {tag}"),"views":100,"likes":10,"comments":3,"shares":1,
            "url":format!("https://www.tiktok.com/@fixture/video/{}",id(i)),"author":{"handle":"fixture"},
            "thumbnailUrl":"https://p16.tiktokcdn.com/cover"});
        if missing {
            v["thumbnailUrl"] = Value::Null;
        }
        v
    }
    fn info(endpoint: &str) -> Value {
        json!({"provider":"sft","providerName":"Simple Free Tools","endpoint":endpoint,
            "price":{"type":"PER_CALL","amount":{"value":0,"currency":"USD"}},"input":{"body":{"type":"object"}}})
    }
    // Each query yields a deliberately overlapping 20-result page. Transport is local memory only.
    fn transport<'a>(
        searches: &'a Cell<usize>,
        calls: &'a RefCell<Vec<String>>,
        missing: bool,
        bad_cost: bool,
    ) -> impl FnMut(MetadataRoute, Value) -> Result<Value, String> + 'a {
        let mut endpoint = String::new();
        move |route, body| match route {
            MetadataRoute::Inspect => Ok(info(body["endpoint"].as_str().unwrap())),
            MetadataRoute::Run => {
                endpoint = body["endpoint"].as_str().unwrap().to_owned();
                calls.borrow_mut().push(endpoint.clone());
                let input = &body["input"]["body"];
                let output = if endpoint == REQUIRED[0] {
                    let page = searches.get();
                    searches.set(page + 1);
                    let tag = [
                        "#gocmechon",
                        "#mevabe",
                        "#dochoithongminh",
                        "#sanphamgiadung",
                    ][page % 4];
                    let mut videos: Vec<Value> = (page * 18..page * 18 + 19)
                        .map(|i| video(i, tag, missing))
                        .collect();
                    videos.push(video(900 + page, "#mevabex", false)); // exact-match rejection
                    json!({"query":input["query"],"videos":videos})
                } else if endpoint == REQUIRED[1] {
                    let vid = input["video"].as_str().unwrap();
                    let mut v = video(0, "#mevabe", false);
                    v["id"] = json!(vid);
                    v
                } else if endpoint == REQUIRED[2] {
                    let vid = input["video"].as_str().unwrap();
                    json!({"videoId":vid,"comments":[{"id":format!("c-{vid}"),"text":"fixture","likes":1,"replies":0}]})
                } else {
                    panic!("Unexpected endpoint")
                };
                let mut r = info(&endpoint);
                r["runId"] = json!("01M9B4NGF5NSYR8CZYR8QVRCTP");
                r["status"] = json!("COMPLETED");
                r["providerResponse"] = json!({"httpStatus":200});
                r["billing"] = json!({"reportedCost":{"value":0,"currency":"USD"}});
                r["output"] = output;
                Ok(r)
            }
            MetadataRoute::ReadRun => {
                let mut r = info(&endpoint);
                r["runId"] = body["runId"].clone();
                r["status"] = json!("COMPLETED");
                r["providerResponse"] = json!({"httpStatus":200});
                r["cost"] = json!({"value":if bad_cost{1}else{0},"currency":"USD"});
                Ok(r)
            }
            MetadataRoute::Discover => panic!("Unexpected discovery"),
        }
    }
    #[test]
    fn campaign_100_unique_with_rolling_quota_and_manual_resume() {
        let mut db = db();
        let job = create(&mut db, &cfg(100, 1, 0)).unwrap();
        let searches = Cell::new(0);
        let calls = RefCell::new(Vec::new());
        let run = begin_batch(&mut db, job).unwrap();
        run_batch(
            &mut db,
            job,
            run,
            transport(&searches, &calls, false, false),
        )
        .unwrap();
        assert_eq!(state(&db, job), "paused");
        assert_eq!(calls.borrow().len(), 40);
        assert_eq!(number(&db, "SELECT count(*) FROM bulk_job_videos"), 100);
        assert_eq!(number(&db, "SELECT count(*) FROM comments"), 34);
        assert_eq!(quota_remaining(&db).unwrap(), 0);
        assert_eq!(begin_batch(&mut db, job).unwrap_err(), QUOTA_STOP);
        // Simulate the passage of an hour without changing machine time or using the real provider.
        db.execute("UPDATE api_call_log SET attempted_at=unixepoch()-3601", [])
            .unwrap();
        let run = begin_batch(&mut db, job).unwrap();
        run_batch(
            &mut db,
            job,
            run,
            transport(&searches, &calls, false, false),
        )
        .unwrap();
        assert_eq!(state(&db, job), "paused");
        assert_eq!(calls.borrow().len(), 80);
        db.execute("UPDATE api_call_log SET attempted_at=unixepoch()-3601", [])
            .unwrap();
        let run = begin_batch(&mut db, job).unwrap();
        run_batch(
            &mut db,
            job,
            run,
            transport(&searches, &calls, false, false),
        )
        .unwrap();
        assert_eq!(state(&db, job), "completed");
        assert_eq!(calls.borrow().len(), 106);
        assert_eq!(searches.get(), 6);
        assert_eq!(number(&db, "SELECT count(*) FROM videos"), 100);
        assert_eq!(number(&db, "SELECT count(*) FROM comments"), 100);
        assert_eq!(number(&db, "SELECT count(*) FROM api_call_log"), 106);
        assert_eq!(
            number(&db, "SELECT sum(verified_zero_calls) FROM collection_runs"),
            106
        );
        assert_eq!(
            number(&db, "SELECT sum(http_attempts) FROM collection_runs"),
            318
        );
        assert_eq!(
            number(
                &db,
                "SELECT count(*) FROM collection_runs WHERE cost_usd_micros<>0 OR cost_usd_micros IS NULL"
            ),
            0
        );
        assert_eq!(
            number(
                &db,
                "SELECT count(*) FROM bulk_job_videos WHERE comment_state='pending'"
            ),
            0
        );
        assert_eq!(number(&db, "SELECT duplicate_count FROM bulk_jobs"), 5);
        assert_eq!(number(&db, "SELECT rejected_count FROM bulk_jobs"), 6);
        assert!(calls.borrow().iter().all(|e| e != REQUIRED[1]));
        assert_eq!(
            number(
                &db,
                "SELECT count(*) FROM keyword_videos WHERE video_id='7700000000000000018'"
            ),
            2
        );
    }
    #[test]
    fn strict_tags_and_shortfall_no_unverified_matches() {
        let tags = vec!["#mevabe".into()];
        for text in ["mevabe", "#mevabex", "#mevabe_extra", "#mevabé"] {
            let v: VideoRecord = serde_json::from_value(json!({"id":id(1),"text":text})).unwrap();
            assert!(matched_tags(&v, &tags).is_empty());
        }
        let v: VideoRecord =
            serde_json::from_value(json!({"id":id(1),"text":"#MEVABE, #mevabex"})).unwrap();
        assert_eq!(matched_tags(&v, &tags), tags);
        let v: VideoRecord =
            serde_json::from_value(json!({"id":id(1),"hashtags":["mevabe"]})).unwrap();
        assert_eq!(matched_tags(&v, &tags), tags);
        let mut db = db();
        let c = Config {
            hashtags: vec!["#mevabe".into()],
            extra_queries: vec![],
            target: 100,
            tag_targets: None,
            comments: 0,
            detail_limit: 0,
            confirmed: true,
        };
        let job = create(&mut db, &c).unwrap();
        let run = begin_batch(&mut db, job).unwrap();
        let calls = RefCell::new(Vec::new());
        let searches = Cell::new(0);
        run_batch(
            &mut db,
            job,
            run,
            transport(&searches, &calls, false, false),
        )
        .unwrap();
        assert_eq!(state(&db, job), "shortfall");
        assert_eq!(number(&db, "SELECT count(*) FROM videos"), 0);
        assert_eq!(calls.borrow().len(), 1);
    }
    #[test]
    fn detail_only_when_missing_and_bounded() {
        let mut db = db();
        let job = create(&mut db, &cfg(5, 0, 2)).unwrap();
        let run = begin_batch(&mut db, job).unwrap();
        let calls = RefCell::new(Vec::new());
        let searches = Cell::new(0);
        run_batch(&mut db, job, run, transport(&searches, &calls, true, false)).unwrap();
        assert_eq!(state(&db, job), "completed");
        assert_eq!(calls.borrow().len(), 3);
        assert_eq!(
            number(
                &db,
                "SELECT count(*) FROM bulk_job_videos WHERE detail_state='done'"
            ),
            2
        );
        assert_eq!(
            number(
                &db,
                "SELECT count(*) FROM bulk_job_videos WHERE detail_state='skipped'"
            ),
            3
        );
        assert_eq!(number(&db, "SELECT count(*) FROM comments"), 0);
    }
    #[test]
    fn billing_failure_stops_and_disallows_replay() {
        let mut db = db();
        let job = create(&mut db, &cfg(5, 1, 0)).unwrap();
        let run = begin_batch(&mut db, job).unwrap();
        let calls = RefCell::new(Vec::new());
        let searches = Cell::new(0);
        assert!(run_batch(&mut db, job, run, transport(&searches, &calls, false, true)).is_err());
        assert_eq!(state(&db, job), "failed");
        assert_eq!(calls.borrow().len(), 1);
        assert_eq!(number(&db, "SELECT count(*) FROM videos"), 0);
        assert_eq!(
            number(
                &db,
                "SELECT count(*) FROM collection_runs WHERE cost_usd_micros IS NULL"
            ),
            1
        );
        assert!(begin_batch(&mut db, job).is_err());
    }
    #[test]
    fn pause_restart_checkpoint_and_concurrent_run_guard() {
        let mut db = db();
        let job = create(&mut db, &cfg(5, 0, 0)).unwrap();
        let run = begin_batch(&mut db, job).unwrap();
        assert!(storage::begin_run(&mut db, "another", 1, 1, 3).is_err());
        assert!(pause(&db, job).unwrap());
        run_batch(&mut db, job, run, |_, _| {
            panic!("Paused before next data request")
        })
        .unwrap();
        assert_eq!(state(&db, job), "paused");
        assert_eq!(number(&db, "SELECT count(*) FROM api_call_log"), 0);
        begin_batch(&mut db, job).unwrap();
        recover(&mut db).unwrap();
        assert_eq!(state(&db, job), "paused");
        begin_batch(&mut db, job).unwrap();
        db.execute(
            "UPDATE bulk_jobs SET inflight='search:uncertain' WHERE id=?1",
            [job],
        )
        .unwrap();
        recover(&mut db).unwrap();
        assert_eq!(state(&db, job), "failed");
        assert!(begin_batch(&mut db, job).is_err());
    }
    #[test]
    fn invalid_config_and_migration_preserve_original_rows() {
        let mut db = db();
        assert_eq!(number(&db, "PRAGMA user_version"), 3);
        let mut c = cfg(101, 20, 0);
        assert!(create(&mut db, &c).is_err());
        c.target = 100;
        c.confirmed = false;
        assert!(create(&mut db, &c).is_err());
        let (kid, run) = storage::begin_run(&mut db, "existing", 1, 1, 3).unwrap();
        let v: VideoRecord = serde_json::from_value(video(1, "#mevabe", false)).unwrap();
        storage::save_videos(&mut db, kid, run, &[v], true).unwrap();
        storage::finish(&db, run, "completed_scope", None).unwrap();
        storage::initialize(&db).unwrap();
        assert_eq!(number(&db, "SELECT count(*) FROM videos"), 1);
        assert_eq!(number(&db, "SELECT count(*) FROM collection_runs"), 1);
    }
    fn balanced_cfg(target: usize, comments: usize) -> Config {
        let mut c = cfg(target, comments, 0);
        c.tag_targets = Some(c.hashtags.iter().map(|t| (t.clone(), target / 4)).collect());
        c
    }
    #[test]
    fn balanced_100_unique_rounds_and_resume() {
        let mut db = db();
        let c = balanced_cfg(100, 1);
        let expected = c
            .hashtags
            .iter()
            .chain(&c.extra_queries)
            .cloned()
            .collect::<Vec<_>>();
        let job = create(&mut db, &c).unwrap();
        let searches = Cell::new(0);
        let calls = RefCell::new(Vec::new());
        let order = RefCell::new(Vec::new());
        for batch in 0..3 {
            let run = begin_batch(&mut db, job).unwrap();
            let mut mock = transport(&searches, &calls, false, false);
            run_batch(&mut db, job, run, |route, body| {
                if matches!(route, MetadataRoute::Run) && body["endpoint"] == REQUIRED[0] {
                    order
                        .borrow_mut()
                        .push(body["input"]["body"]["query"].as_str().unwrap().to_owned());
                }
                mock(route, body)
            })
            .unwrap();
            assert_eq!(number(&db, "SELECT count(*) FROM bulk_job_videos"), 100);
            assert_eq!(
                number(
                    &db,
                    "SELECT count(*) FROM bulk_group_targets g WHERE g.target=(SELECT count(*) FROM bulk_job_videos v WHERE v.job_id=g.job_id AND v.assigned_tag=g.tag)"
                ),
                4
            );
            assert_eq!(
                number(
                    &db,
                    "SELECT count(*) FROM bulk_job_videos WHERE instr(' '||tags||' ',' '||assigned_tag||' ')=0 OR assigned_tag IS NULL"
                ),
                0
            );
            if batch < 2 {
                assert_eq!(state(&db, job), "paused");
                assert_eq!(calls.borrow().len(), 40 * (batch + 1));
                assert_eq!(begin_batch(&mut db, job).unwrap_err(), QUOTA_STOP);
                db.execute("UPDATE api_call_log SET attempted_at=unixepoch()-3601", [])
                    .unwrap();
            }
        }
        assert_eq!(state(&db, job), "completed");
        assert_eq!(order.into_inner(), expected);
        assert_eq!(calls.borrow().len(), 108);
        assert_eq!(
            number(&db, "SELECT count(DISTINCT video_id) FROM bulk_job_videos"),
            100
        );
        assert_eq!(number(&db, "SELECT count(*) FROM comments"), 100);
        assert_eq!(
            number(&db, "SELECT sum(verified_zero_calls) FROM collection_runs"),
            108
        );
        assert_eq!(
            number(&db, "SELECT sum(http_attempts) FROM collection_runs"),
            324
        );
    }
    #[test]
    fn overlapping_tags_reassign_without_double_count() {
        let targets = Targets::from([("#a".into(), 1), ("#b".into(), 1)]);
        let mut assigned = Assignments::new();
        let both = vec!["#a".into(), "#b".into()];
        assert!(allocate(
            "multi",
            &both,
            &targets,
            &mut assigned,
            &mut BTreeSet::new()
        ));
        assert_eq!(assigned["multi"].tag, "#a");
        assert!(allocate(
            "only-a",
            &["#a".into()],
            &targets,
            &mut assigned,
            &mut BTreeSet::new()
        ));
        assert_eq!(assigned["multi"].tag, "#b");
        assert_eq!(assigned["only-a"].tag, "#a");
        assert_eq!(assigned["multi"].matches.len(), 2);
        assert!(!allocate(
            "excess",
            &["#a".into()],
            &targets,
            &mut assigned,
            &mut BTreeSet::new()
        ));
        assert_eq!(assigned.len(), 2);
    }
    #[test]
    fn balanced_shortfall_does_not_fill_missing_group_with_excess() {
        let mut db = db();
        let mut c = balanced_cfg(12, 0);
        c.extra_queries.clear();
        let job = create(&mut db, &c).unwrap();
        let run = begin_batch(&mut db, job).unwrap();
        let searches = Cell::new(0);
        let calls = RefCell::new(Vec::new());
        let mut mock = transport(&searches, &calls, false, false);
        run_batch(&mut db, job, run, |route, body| {
            let mut result = mock(route, body)?;
            if let Some(videos) = result["output"]["videos"].as_array_mut() {
                for v in videos {
                    v["text"] = json!("#gocmechon");
                }
            }
            Ok(result)
        })
        .unwrap();
        assert_eq!(state(&db, job), "shortfall");
        assert_eq!(searches.get(), 4);
        assert_eq!(number(&db, "SELECT count(*) FROM bulk_job_videos"), 3);
        assert_eq!(
            number(
                &db,
                "SELECT count(*) FROM bulk_job_videos WHERE assigned_tag='#gocmechon'"
            ),
            3
        );
        assert_eq!(number(&db, "SELECT count(*) FROM bulk_group_targets"), 4);
    }
    #[test]
    fn balanced_target_validation_and_legacy_mode() {
        let mut db = db();
        let mut c = balanced_cfg(100, 0);
        c.tag_targets.as_mut().unwrap().insert("#mevabe".into(), 26);
        assert!(create(&mut db, &c).is_err());
        c.tag_targets.as_mut().unwrap().insert("#mevabe".into(), 25);
        c.tag_targets.as_mut().unwrap().remove("#gocmechon");
        assert!(create(&mut db, &c).is_err());
        let legacy = create(&mut db, &cfg(12, 0, 0)).unwrap();
        assert!(load_targets(&db, legacy).unwrap().is_empty());
    }
}
