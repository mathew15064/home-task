//! Bounded single-page Monid Provider; SQLite is the only live data sink.
use crate::{
    monid::{self, MetadataRoute, REQUIRED},
    storage::{self, CommentRecord, VideoRecord},
};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::collections::HashSet;

#[derive(Debug)]
pub struct Options {
    pub(crate) keyword: String,
    pub(crate) videos: usize,
    pub(crate) comments: usize,
    pub(crate) budget: usize,
}
impl Options {
    pub fn parse(args: &[String]) -> Result<Self, String> {
        let mut opts = Self {
            keyword: String::new(),
            videos: 3,
            comments: 20,
            budget: 30,
        };
        let mut seen = HashSet::new();
        if !args.len().is_multiple_of(2) {
            return Err("Expected option/value pairs".into());
        }
        for pair in args.chunks_exact(2) {
            let flag = pair[0].as_str();
            if !seen.insert(flag) {
                return Err("Duplicate option".into());
            }
            match flag {
                "--keyword" => opts.keyword = pair[1].trim().to_owned(),
                "--videos" => opts.videos = pair[1].parse().map_err(|_| "Invalid video limit")?,
                "--comments" => {
                    opts.comments = pair[1].parse().map_err(|_| "Invalid comment limit")?
                }
                "--max-requests" => {
                    opts.budget = pair[1].parse().map_err(|_| "Invalid request budget")?
                }
                _ => return Err("Unknown option".into()),
            }
        }
        if !(1..=200).contains(&opts.keyword.chars().count())
            || !(1..=20).contains(&opts.videos)
            || !(1..=50).contains(&opts.comments)
            || !(3..=150).contains(&opts.budget)
        {
            return Err("Limits: keyword 1-200 characters, videos 1-20, comments 1-50, total HTTP requests 3-150".into());
        }
        Ok(opts)
    }
}

pub(crate) struct MonidProvider<'a, F> {
    pub(crate) db: &'a mut Connection,
    pub(crate) request: F,
    pub(crate) run: i64,
    pub(crate) remaining: usize,
}
impl<F: FnMut(MetadataRoute, Value) -> Result<Value, String>> MonidProvider<'_, F> {
    fn send(&mut self, route: MetadataRoute, body: Value) -> Result<Value, String> {
        if self.remaining == 0 {
            return Err("HTTP request budget exhausted".into());
        }
        storage::attempt(self.db, self.run, matches!(route, MetadataRoute::Run))?;
        self.remaining -= 1;
        (self.request)(route, body)
    }

    fn fetch(&mut self, endpoint: &str, body: Value) -> Result<Option<Value>, String> {
        // Reserve all 3 HTTP requests, so no data request is sent without room to verify billing.
        if self.remaining < 3 || crate::bulk::quota_remaining(self.db)? == 0 {
            return Ok(None);
        }
        if !REQUIRED.contains(&endpoint) {
            return Err("Endpoint not allowlisted".into());
        }
        let info = self.send(
            MetadataRoute::Inspect,
            json!({"provider":"sft","endpoint":endpoint}),
        )?;
        if !monid::is_free_tool(&info)
            || info["endpoint"] != endpoint
            || !info["input"]["body"].is_object()
        {
            return Err("Endpoint identity, price or schema not verified".into());
        }
        let output = monid::verified_run(
            &mut |route, body| self.send(route, body),
            &mut |_| {},
            endpoint,
            body,
        )?;
        storage::verified(self.db, self.run)?;
        Ok(Some(output))
    }

    pub(crate) fn search(
        &mut self,
        keyword: &str,
        limit: usize,
    ) -> Result<Option<Vec<VideoRecord>>, String> {
        let Some(v) = self.fetch(REQUIRED[0], json!({"query":keyword,"limit":limit}))? else {
            return Ok(None);
        };
        if v["query"] != keyword {
            return Err("Search query mismatch".into());
        }
        let list = v["videos"].as_array().ok_or("Invalid videos array")?;
        if list.len() > limit {
            return Err("Search exceeds limit".into());
        }
        let mut seen = HashSet::new();
        let mut videos = Vec::new();
        for raw in list {
            let item = parse_video(raw)?;
            if seen.insert(item.id.clone()) {
                videos.push(item);
            }
        }
        Ok(Some(videos))
    }

    pub(crate) fn video(&mut self, id: &str) -> Result<Option<VideoRecord>, String> {
        let Some(v) = self.fetch(REQUIRED[1], json!({"video":id}))? else {
            return Ok(None);
        };
        let item = parse_video(&v)?;
        if item.id != id {
            return Err("Video identity mismatch".into());
        }
        Ok(Some(item))
    }

    pub(crate) fn comments(
        &mut self,
        id: &str,
        limit: usize,
    ) -> Result<Option<Vec<CommentRecord>>, String> {
        let Some(v) = self.fetch(REQUIRED[2], json!({"video":id,"limit":limit}))? else {
            return Ok(None);
        };
        if v["videoId"] != id {
            return Err("Comments video identity mismatch".into());
        }
        let list = v["comments"].as_array().ok_or("Invalid comments array")?;
        if list.len() > limit {
            return Err("Comments exceed limit".into());
        }
        let mut seen = HashSet::new();
        let mut comments = Vec::new();
        for raw in list {
            let c: CommentRecord =
                serde_json::from_value(raw.clone()).map_err(|_| "Invalid comment fields")?;
            if c.id.trim().is_empty() || !nonnegative(&[c.likes, c.replies]) {
                return Err("Invalid comment ID or metric".into());
            }
            if seen.insert(c.id.clone()) {
                comments.push(c);
            }
        }
        Ok(Some(comments))
    }
}

fn nonnegative(metrics: &[Option<i64>]) -> bool {
    metrics.iter().all(|x| x.is_none_or(|v| v >= 0))
}
fn parse_video(raw: &Value) -> Result<VideoRecord, String> {
    monid::video_id(raw)?;
    let v: VideoRecord = serde_json::from_value(raw.clone()).map_err(|_| "Invalid video fields")?;
    if !nonnegative(&[v.views, v.likes, v.comments, v.shares, v.duration_seconds]) {
        return Err("Negative video metric".into());
    }
    Ok(v)
}

fn collect_with(
    db: &mut Connection,
    opts: &Options,
    request: impl FnMut(MetadataRoute, Value) -> Result<Value, String>,
) -> Result<(), String> {
    let (kid, run) =
        storage::begin_run(db, &opts.keyword, opts.videos, opts.comments, opts.budget)?;
    collect_started(db, opts, kid, run, request)
}

pub(crate) fn collect_started(
    db: &mut Connection,
    opts: &Options,
    kid: i64,
    run: i64,
    request: impl FnMut(MetadataRoute, Value) -> Result<Value, String>,
) -> Result<(), String> {
    let mut provider = MonidProvider {
        db,
        request,
        run,
        remaining: opts.budget,
    };
    let result = (|| -> Result<&'static str, String> {
        let Some(videos) = provider.search(&opts.keyword, opts.videos)? else {
            return Ok("budget_exhausted");
        };
        storage::save_videos(provider.db, kid, run, &videos, true)?;
        for video in &videos {
            let Some(detail) = provider.video(&video.id)? else {
                return Ok("budget_exhausted");
            };
            let no_comments = detail.comments == Some(0);
            storage::save_videos(provider.db, kid, run, &[detail], false)?;
            if no_comments {
                continue;
            }
            let Some(comments) = provider.comments(&video.id, opts.comments)? else {
                return Ok("budget_exhausted");
            };
            storage::save_comments(provider.db, run, &video.id, &comments)?;
        }
        Ok("completed_scope")
    })();
    match result {
        Ok(status) => {
            storage::finish(provider.db, run, status, None)?;
            println!("{}", storage::summary(provider.db, run)?);
            Ok(())
        }
        Err(error) => {
            storage::finish(provider.db, run, "failed", Some(&error))?;
            println!("{}", storage::summary(provider.db, run)?);
            Err(error)
        }
    }
}

pub fn collect(args: &[String]) -> Result<(), String> {
    let opts = Options::parse(args)?;
    let key = monid::load_key().map_err(str::to_owned)?;
    let mut db = storage::open()?;
    collect_with(&mut db, &opts, |route, body| monid::post(&key, route, body))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    const ID: &str = "7700000000000000101";
    const ID2: &str = "7700000000000000102";
    fn options(budget: usize) -> Options {
        Options {
            keyword: "kem chống nắng".into(),
            videos: 2,
            comments: 5,
            budget,
        }
    }
    fn db() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        storage::initialize(&db).unwrap();
        db
    }
    fn count(db: &Connection, table: &str) -> i64 {
        db.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))
            .unwrap()
    }
    fn video(id: &str, views: i64) -> Value {
        json!({"id":id,"text":"sample","views":views,"comments":2,"author":{"handle":"fixture","displayName":"Fixture"}})
    }
    fn info(ep: &str) -> Value {
        json!({"provider":"sft","providerName":"Simple Free Tools","endpoint":ep,"price":{"type":"PER_CALL","amount":{"value":0,"currency":"USD"}},"input":{"body":{"type":"object"}}})
    }
    fn mock(
        views: i64,
        fail_at: usize,
        bad_cost: bool,
        calls: &Cell<usize>,
    ) -> impl FnMut(MetadataRoute, Value) -> Result<Value, String> + '_ {
        let mut last = String::new();
        move |route, body| {
            let n = calls.get() + 1;
            calls.set(n);
            if n == fail_at {
                return Err("Mock network failure".into());
            }
            match route {
                MetadataRoute::Inspect => Ok(info(body["endpoint"].as_str().unwrap())),
                MetadataRoute::Run => {
                    assert_eq!(body["provider"], "sft");
                    last = body["endpoint"].as_str().unwrap().to_owned();
                    let last_id = body["input"]["body"]["video"]
                        .as_str()
                        .unwrap_or(ID)
                        .to_owned();
                    let output = match last.as_str() {
                        x if x == REQUIRED[0] => {
                            json!({"query":"kem chống nắng","videos":[video(ID,views),video(ID,views)]})
                        }
                        x if x == REQUIRED[1] => video(&last_id, views + 1),
                        x if x == REQUIRED[2] => {
                            json!({"videoId":last_id,"comments":[{"id":"c1","text":"sample","likes":0,"replies":3},{"id":"c1","text":"duplicate","likes":2,"replies":1}]})
                        }
                        _ => panic!("unapproved endpoint"),
                    };
                    let mut response = info(&last);
                    response["runId"] = json!("01M9B4NGF5NSYR8CZYR8QVRCTP");
                    response["status"] = json!("COMPLETED");
                    response["providerResponse"] = json!({"httpStatus":200});
                    response["billing"] = json!({"reportedCost":{"currency":"USD","value":0}});
                    response["output"] = output;
                    Ok(response)
                }
                MetadataRoute::ReadRun => {
                    let mut r = info(&last);
                    r["runId"] = body["runId"].clone();
                    r["status"] = json!("COMPLETED");
                    r["providerResponse"] = json!({"httpStatus":200});
                    r["cost"] = json!({"value":if bad_cost{1}else{0},"currency":"USD"});
                    Ok(r)
                }
                MetadataRoute::Discover => panic!("unexpected discovery"),
            }
        }
    }

    #[test]
    fn sqlite_pipeline_upserts_and_keeps_reply_count() {
        let mut db = db();
        let calls = Cell::new(0);
        collect_with(&mut db, &options(12), mock(100, 0, false, &calls)).unwrap();
        assert_eq!(calls.get(), 9);
        assert_eq!(count(&db, "videos"), 1);
        assert_eq!(count(&db, "comments"), 1);
        assert_eq!(count(&db, "keyword_videos"), 1);
        calls.set(0);
        collect_with(&mut db, &options(12), mock(200, 0, false, &calls)).unwrap();
        assert_eq!(count(&db, "videos"), 1);
        assert_eq!(count(&db, "comments"), 1);
        assert_eq!(count(&db, "collection_runs"), 2);
        assert_eq!(
            db.query_row("SELECT views FROM videos", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            201
        );
        assert_eq!(
            db.query_row("SELECT reply_count FROM comments", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            3
        );
        assert_eq!(
            db.query_row(
                "SELECT cost_usd_micros FROM collection_runs ORDER BY id DESC LIMIT 1",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            0
        );
    }

    #[test]
    fn budget_reserves_billing_and_keeps_search() {
        let mut db = db();
        let calls = Cell::new(0);
        collect_with(&mut db, &options(5), mock(100, 0, false, &calls)).unwrap();
        assert_eq!(calls.get(), 3);
        assert_eq!(count(&db, "videos"), 1);
        assert_eq!(
            db.query_row("SELECT status FROM collection_runs", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "budget_exhausted"
        );
    }

    #[test]
    fn failed_request_preserves_previous_data_and_unknown_cost() {
        let mut db = db();
        let calls = Cell::new(0);
        assert!(collect_with(&mut db, &options(12), mock(100, 5, false, &calls)).is_err());
        assert_eq!(calls.get(), 5);
        assert_eq!(count(&db, "videos"), 1);
        assert_eq!(count(&db, "comments"), 0);
        let state=db.query_row("SELECT status,cost_usd_micros,data_attempts,verified_zero_calls FROM collection_runs",[],|r|Ok((r.get::<_,String>(0)?,r.get::<_,Option<i64>>(1)?,r.get::<_,i64>(2)?,r.get::<_,i64>(3)?))).unwrap();
        assert_eq!(state, ("failed".into(), None, 2, 1));
    }

    #[test]
    fn nonzero_billing_stops_before_saving_or_next_run() {
        let mut db = db();
        let calls = Cell::new(0);
        assert!(collect_with(&mut db, &options(12), mock(100, 0, true, &calls)).is_err());
        assert_eq!(calls.get(), 3);
        assert_eq!(count(&db, "videos"), 0);
    }

    #[test]
    fn paid_preflight_blocks_run() {
        let mut db = db();
        let calls = Cell::new(0);
        assert!(
            collect_with(&mut db, &options(12), |route, _| {
                assert!(matches!(route, MetadataRoute::Inspect));
                calls.set(calls.get() + 1);
                let mut v = info(REQUIRED[0]);
                v["price"]["amount"]["value"] = json!(1);
                Ok(v)
            })
            .is_err()
        );
        assert_eq!(calls.get(), 1);
    }

    #[test]
    fn comment_conflict_rolls_back_entire_batch() {
        let mut db = db();
        let (kid, rid) = storage::begin_run(&mut db, "a", 2, 5, 12).unwrap();
        storage::save_videos(
            &mut db,
            kid,
            rid,
            &[
                parse_video(&video(ID, 1)).unwrap(),
                parse_video(&video(ID2, 2)).unwrap(),
            ],
            true,
        )
        .unwrap();
        let c = |id: &str| {
            serde_json::from_value::<CommentRecord>(json!({"id":id,"text":"sample"})).unwrap()
        };
        storage::save_comments(&mut db, rid, ID, &[c("same")]).unwrap();
        assert!(storage::save_comments(&mut db, rid, ID2, &[c("new"), c("same")]).is_err());
        assert_eq!(count(&db, "comments"), 1);
    }

    #[test]
    fn invalid_metrics_and_arguments_are_rejected() {
        assert!(parse_video(&video(ID, -1)).is_err());
        let args = ["--keyword", "ok", "--videos", "21"].map(String::from);
        assert!(Options::parse(&args).is_err());
    }

    #[test]
    fn keyword_links_are_many_to_many() {
        let mut db = db();
        for keyword in ["a", "b"] {
            let (kid, rid) = storage::begin_run(&mut db, keyword, 1, 1, 3).unwrap();
            storage::save_videos(
                &mut db,
                kid,
                rid,
                &[parse_video(&video(ID, 1)).unwrap()],
                true,
            )
            .unwrap();
            storage::finish(&db, rid, "completed_scope", None).unwrap();
        }
        assert_eq!(count(&db, "videos"), 1);
        assert_eq!(count(&db, "keyword_videos"), 2);
    }
}
