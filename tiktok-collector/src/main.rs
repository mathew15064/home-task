mod api;
mod bulk;
mod collector;
mod fixture;
mod live;
mod models;
mod monid;
mod provider;
mod storage;
mod thumbnail;

use collector::{Limits, collect};
use fixture::FixtureProvider;
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.as_slice() == ["--serve"] || args.as_slice() == ["--serve-live"] {
        return match api::serve(args[0] == "--serve-live") {
            Ok(()) => ExitCode::SUCCESS,
            Err(e) => {
                eprintln!("Web server error: {e}");
                ExitCode::FAILURE
            }
        };
    }
    if args.as_slice() == ["--init-db"] {
        return match storage::open() {
            Ok(_) => {
                println!("SQLite ready: {}", storage::DB_PATH);
                ExitCode::SUCCESS
            }
            Err(error) => {
                eprintln!("SQLite initialization failed: {error}");
                ExitCode::FAILURE
            }
        };
    }
    if args.first().is_some_and(|a| a == "--monid-collect") {
        return match live::collect(&args[1..]) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("Collection stopped: {error}");
                ExitCode::FAILURE
            }
        };
    }
    if args.as_slice() == ["--monid-live-poc"]
        || (args.len() == 2 && args[0] == "--monid-resume-search")
    {
        let resume = args.get(1).map(String::as_str);
        return match monid::live_poc(resume) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                eprintln!("Monid POC stopped: {error}");
                ExitCode::FAILURE
            }
        };
    }
    if args.as_slice() == ["--monid-inspect"] {
        return match monid::inspect() {
            Ok(true) => ExitCode::SUCCESS,
            Ok(false) => ExitCode::FAILURE,
            Err(error) => {
                eprintln!("Monid metadata check failed: {error}");
                ExitCode::FAILURE
            }
        };
    }
    if args.len() != 2 || args[0] != "--fixture" {
        eprintln!("Usage: tiktok-collector --fixture \"kem chống nắng\" (synthetic, offline only)");
        eprintln!("       tiktok-collector --monid-inspect (metadata only)");
        eprintln!("       tiktok-collector --monid-live-poc (up to three free data calls)");
        eprintln!("       tiktok-collector --init-db (offline)");
        eprintln!("       tiktok-collector --serve (localhost read-only Web UI)");
        eprintln!("       tiktok-collector --serve-live (localhost Web UI, collection enabled)");
        eprintln!(
            "       tiktok-collector --monid-collect --keyword KEYWORD [--videos N] [--comments N] [--max-requests N] (live)"
        );
        return ExitCode::from(2);
    }
    match collect(&FixtureProvider, &args[1], Limits::default()) {
        Ok(result) => {
            let failed = result.failed;
            let report =
                serde_json::json!({"source": result.source, "live": false, "collection": result});
            match serde_json::to_string_pretty(&report) {
                Ok(json) => println!("{json}"),
                Err(error) => {
                    eprintln!("JSON serialization failed: {error}");
                    return ExitCode::FAILURE;
                }
            }
            if failed {
                ExitCode::FAILURE
            } else {
                ExitCode::SUCCESS
            }
        }
        Err(error) => {
            eprintln!("Collection rejected: {error:?}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::collector::Stop;
    use crate::provider::ProviderError;

    #[test]
    fn full_synthetic_pipeline() {
        let result = collect(&FixtureProvider, "  KEM CHỐNG NẮNG  ", Limits::default()).unwrap();
        assert!(!result.failed);
        assert_eq!(result.videos.items.len(), 3);
        assert_eq!(result.videos.pages, 2);
        assert_eq!(
            result
                .comments
                .iter()
                .map(|c| c.comments.items.len())
                .sum::<usize>(),
            4
        );
        assert_eq!(
            result
                .replies
                .iter()
                .map(|r| r.replies.items.len())
                .sum::<usize>(),
            2
        );
        assert_eq!(result.replies.len(), 2); // unknown count queried; known zero skipped
        let encoded = serde_json::to_string(&result).unwrap();
        assert!(encoded.contains("😊"));
        assert!(encoded.contains("\"share_count\":null"));
        assert!(encoded.contains("\"save_count\":0"));
        assert_eq!(result.videos.stop, Stop::Exhausted);
    }

    #[test]
    fn no_results_is_valid() {
        let result = collect(&FixtureProvider, "không tồn tại", Limits::default()).unwrap();
        assert!(!result.failed);
        assert!(result.videos.items.is_empty());
        assert!(result.comments.is_empty());
    }

    #[test]
    fn rejects_invalid_keyword_and_limits() {
        assert!(matches!(
            collect(&FixtureProvider, "   ", Limits::default()),
            Err(ProviderError::InvalidInput)
        ));
        assert!(matches!(
            collect(&FixtureProvider, &"ế".repeat(201), Limits::default()),
            Err(ProviderError::InvalidInput)
        ));
        assert!(matches!(
            collect(
                &FixtureProvider,
                "a",
                Limits {
                    page_size: 0,
                    ..Limits::default()
                }
            ),
            Err(ProviderError::InvalidInput)
        ));
    }

    #[test]
    fn session_budget_stops_search_before_next_call() {
        let result = collect(
            &FixtureProvider,
            "kem chống nắng",
            Limits {
                max_requests: 1,
                ..Limits::default()
            },
        )
        .unwrap();
        assert_eq!(result.requests_attempted, 1);
        assert_eq!(result.videos.stop, Stop::RequestBudget);
        assert_eq!(result.videos.items.len(), 2);
        assert!(result.comments.is_empty());
        assert!(result.partial && !result.failed);
    }

    #[test]
    fn session_budget_stops_children_and_preserves_data() {
        let result = collect(
            &FixtureProvider,
            "kem chống nắng",
            Limits {
                max_requests: 3,
                ..Limits::default()
            },
        )
        .unwrap();
        assert_eq!(result.requests_attempted, 3);
        assert_eq!(result.comments.len(), 1);
        assert_eq!(result.comments[0].comments.items.len(), 2);
        assert_eq!(result.replies.len(), 1);
        assert_eq!(result.replies[0].replies.stop, Stop::RequestBudget);
        assert!(result.partial && !result.failed);
    }

    #[test]
    fn exact_budget_exhaustion_can_be_complete() {
        let result = collect(
            &FixtureProvider,
            "kem chống nắng",
            Limits {
                max_requests: 7,
                ..Limits::default()
            },
        )
        .unwrap();
        assert_eq!(result.requests_attempted, 7);
        assert!(!result.partial && !result.failed);
        assert_eq!(result.source, "synthetic_fixture");
        assert!(result.started_at_unix_ms > 0);
        assert!(result.finished_at_unix_ms.unwrap() >= result.started_at_unix_ms);
        let json = serde_json::to_value(result).unwrap();
        assert_eq!(json["source"], "synthetic_fixture");
        assert_eq!(json["request_budget"], 7);
        assert_eq!(json["partial"], false);
    }

    #[test]
    fn invalid_request_budget_is_rejected() {
        for max_requests in [0, 101] {
            assert!(matches!(
                collect(
                    &FixtureProvider,
                    "tai nghe",
                    Limits {
                        max_requests,
                        ..Limits::default()
                    }
                ),
                Err(ProviderError::InvalidInput)
            ));
        }
    }

    use crate::models::{Comment, Reply, Video};
    use crate::provider::{Page, PageRequest, Provider};
    use std::cell::Cell;

    #[derive(Clone, Copy)]
    enum Fault {
        CommentAcrossVideos,
        ReplyAcrossParents,
        ReplyCollidesWithComment,
        RateLimited,
        Unauthorized,
        Forbidden,
    }

    struct FaultProvider {
        fault: Fault,
        calls: Cell<usize>,
    }

    impl FaultProvider {
        fn new(fault: Fault) -> Self {
            Self {
                fault,
                calls: Cell::new(0),
            }
        }
        fn count(&self) {
            self.calls.set(self.calls.get() + 1);
        }
    }

    impl Provider for FaultProvider {
        fn source(&self) -> &'static str {
            "synthetic_fault"
        }
        fn search_videos(
            &self,
            keyword: &str,
            req: PageRequest<'_>,
        ) -> Result<Page<Video>, ProviderError> {
            self.count();
            FixtureProvider.search_videos(keyword, req)
        }
        fn list_comments(
            &self,
            video_id: &str,
            req: PageRequest<'_>,
        ) -> Result<Page<Comment>, ProviderError> {
            self.count();
            if video_id == "fixture-v2" {
                match self.fault {
                    Fault::RateLimited => {
                        return Err(ProviderError::RateLimited {
                            retry_after: Some("120".into()),
                        });
                    }
                    Fault::Unauthorized => return Err(ProviderError::Unauthorized),
                    Fault::Forbidden => return Err(ProviderError::Forbidden),
                    _ => {}
                }
            }
            let mut page = FixtureProvider.list_comments(video_id, req)?;
            if matches!(self.fault, Fault::CommentAcrossVideos) && video_id == "fixture-v2" {
                page.items[0].id = "fixture-c1".into();
            }
            Ok(page)
        }
        fn list_replies(
            &self,
            video_id: &str,
            comment_id: &str,
            req: PageRequest<'_>,
        ) -> Result<Page<Reply>, ProviderError> {
            self.count();
            let mut page = FixtureProvider.list_replies(video_id, comment_id, req)?;
            if matches!(self.fault, Fault::ReplyAcrossParents) && comment_id == "fixture-c3" {
                page.items.push(Reply {
                    id: "fixture-r1".into(),
                    video_id: video_id.into(),
                    parent_comment_id: comment_id.into(),
                    text: None,
                    like_count: None,
                });
            }
            if matches!(self.fault, Fault::ReplyCollidesWithComment) && comment_id == "fixture-c1" {
                page.items[1].id = "fixture-c2".into();
            }
            Ok(page)
        }
    }

    #[test]
    fn global_comment_conflict_is_rejected() {
        let p = FaultProvider::new(Fault::CommentAcrossVideos);
        let r = collect(&p, "kem chống nắng", Limits::default()).unwrap();
        assert!(r.failed && r.partial);
        assert_eq!(r.requests_attempted, 5);
        assert_eq!(p.calls.get(), 5);
        assert_eq!(r.comments[0].comments.items.len(), 2);
        assert!(r.comments[1].comments.items.is_empty());
        assert_eq!(
            r.comments[1].comments.stop,
            Stop::Failed(ProviderError::InvalidResponse)
        );
    }

    #[test]
    fn global_reply_conflict_is_rejected() {
        let p = FaultProvider::new(Fault::ReplyAcrossParents);
        let r = collect(&p, "kem chống nắng", Limits::default()).unwrap();
        assert!(r.failed && r.partial);
        assert_eq!(r.requests_attempted, 6);
        assert_eq!(p.calls.get(), 6);
        assert_eq!(r.replies[0].replies.items.len(), 2);
        assert!(r.replies[1].replies.items.is_empty());
        assert_eq!(
            r.replies[1].replies.stop,
            Stop::Failed(ProviderError::InvalidResponse)
        );
    }

    #[test]
    fn comment_reply_collision_rejects_entire_page() {
        let p = FaultProvider::new(Fault::ReplyCollidesWithComment);
        let r = collect(&p, "kem chống nắng", Limits::default()).unwrap();
        assert!(r.failed && r.partial);
        assert_eq!(r.requests_attempted, 4);
        assert_eq!(p.calls.get(), 4);
        assert!(r.replies[0].replies.items.is_empty());
        assert_eq!(
            r.replies[0].replies.stop,
            Stop::Failed(ProviderError::InvalidResponse)
        );
    }

    #[test]
    fn auth_and_rate_limit_halt_entire_run_without_retry() {
        for (fault, expected) in [
            (
                Fault::RateLimited,
                ProviderError::RateLimited {
                    retry_after: Some("120".into()),
                },
            ),
            (Fault::Unauthorized, ProviderError::Unauthorized),
            (Fault::Forbidden, ProviderError::Forbidden),
        ] {
            let p = FaultProvider::new(fault);
            let r = collect(&p, "kem chống nắng", Limits::default()).unwrap();
            assert!(r.failed && r.partial);
            assert_eq!(r.requests_attempted, 5);
            assert_eq!(p.calls.get(), 5);
            assert_eq!(r.comments.len(), 2);
            assert_eq!(r.comments[0].comments.items.len(), 2);
            assert_eq!(r.replies[0].replies.items.len(), 2);
            assert_eq!(r.comments[1].comments.stop, Stop::Failed(expected.clone()));
            if matches!(expected, ProviderError::RateLimited { .. }) {
                let json = serde_json::to_value(r).unwrap();
                assert_eq!(
                    json["comments"][1]["comments"]["stop"]["error"]["rate_limited"]["retry_after"],
                    "120"
                );
            }
        }
    }

    #[test]
    fn string_id_round_trip_and_negative_count_rejected() {
        let json = r#"{"id":"1234567890123456789012345","caption":null,"view_count":null,"like_count":0,"comment_count":null,"share_count":null,"save_count":null}"#;
        let v: crate::models::Video = serde_json::from_str(json).unwrap();
        assert_eq!(v.id, "1234567890123456789012345");
        assert_eq!(v.like_count, Some(0));
        assert_eq!(v.view_count, None);
        assert!(
            serde_json::from_str::<crate::models::Video>(
                &json.replace("\"like_count\":0", "\"like_count\":-1")
            )
            .is_err()
        );
    }
}
