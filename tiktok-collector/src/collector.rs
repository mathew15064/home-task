use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

use crate::models::{Comment, Identified, Reply, Video};
use crate::provider::{Page, PageRequest, Provider, ProviderError};

#[derive(Clone, Copy, Debug)]
pub struct Limits {
    pub max_requests: usize,
    pub page_size: usize,
    pub max_pages: usize,
    pub videos: usize,
    pub comments_per_video: usize,
    pub replies_per_comment: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            max_requests: 30,
            page_size: 20,
            max_pages: 20,
            videos: 10,
            comments_per_video: 10,
            replies_per_comment: 10,
        }
    }
}

impl Limits {
    fn validate(self) -> Result<(), ProviderError> {
        if !(1..=100).contains(&self.max_requests)
            || !(1..=50).contains(&self.page_size)
            || !(1..=20).contains(&self.max_pages)
            || [
                self.videos,
                self.comments_per_video,
                self.replies_per_comment,
            ]
            .iter()
            .any(|n| !(1..=200).contains(n))
        {
            return Err(ProviderError::InvalidInput);
        }
        Ok(())
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case", tag = "status", content = "error")]
pub enum Stop {
    Exhausted,
    ItemLimit,
    PageLimit,
    RequestBudget,
    Failed(ProviderError),
}

#[derive(Debug, Serialize)]
pub struct Batch<T> {
    pub items: Vec<T>,
    pub pages: usize,
    pub stop: Stop,
}

impl<T> Batch<T> {
    fn failed(&self) -> bool {
        matches!(self.stop, Stop::Failed(_))
    }

    fn halted(&self) -> bool {
        self.failed() || self.stop == Stop::RequestBudget
    }
}

// Comment and reply IDs share one namespace. Video IDs are independent.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Owner {
    Comment(String),
    Reply(String, String),
}

#[derive(Default)]
struct Session {
    attempts: usize,
    comment_owners: HashMap<String, Owner>,
}

fn fetch_pages<T: Identified>(
    limits: Limits,
    max_items: usize,
    session: &mut Session,
    owner: Option<&Owner>,
    mut fetch: impl FnMut(PageRequest<'_>) -> Result<Page<T>, ProviderError>,
    valid: impl Fn(&T) -> bool,
) -> Batch<T> {
    let mut result = Batch {
        items: Vec::new(),
        pages: 0,
        stop: Stop::Exhausted,
    };
    let mut ids = HashSet::new();
    let mut cursors = HashSet::new();
    let mut cursor = None::<String>;

    loop {
        if session.attempts >= limits.max_requests {
            result.stop = Stop::RequestBudget;
            return result;
        }
        // Count failed calls too. A future transport must enforce the same
        // budget on actual HTTP requests, including redirects or extra calls.
        session.attempts += 1;
        let page = match fetch(PageRequest {
            cursor: cursor.as_deref(),
            page_size: limits.page_size,
        }) {
            Ok(page) => page,
            Err(error) => {
                result.stop = Stop::Failed(error);
                return result;
            }
        };
        // Reject an invalid page before accepting any records from it.
        if page.items.iter().any(|item| {
            item.id().trim().is_empty()
                || !valid(item)
                || owner.is_some_and(|expected| {
                    session
                        .comment_owners
                        .get(item.id())
                        .is_some_and(|known| known != expected)
                })
        }) || page
            .next_cursor
            .as_ref()
            .is_some_and(|c| c.trim().is_empty())
        {
            result.stop = Stop::Failed(ProviderError::InvalidResponse);
            return result;
        }
        result.pages += 1;
        let mut truncated = false;
        for item in page.items {
            if ids.insert(item.id().to_owned()) {
                if result.items.len() == max_items {
                    truncated = true;
                    break;
                }
                if let Some(owner) = owner {
                    session
                        .comment_owners
                        .insert(item.id().to_owned(), owner.clone());
                }
                result.items.push(item);
            }
        }
        if truncated {
            result.stop = Stop::ItemLimit;
            return result;
        }
        let Some(next) = page.next_cursor else {
            return result;
        };
        if !cursors.insert(next.clone()) {
            result.stop = Stop::Failed(ProviderError::PaginationLoop);
            return result;
        }
        if result.items.len() == max_items {
            result.stop = Stop::ItemLimit;
            return result;
        }
        if result.pages == limits.max_pages {
            result.stop = Stop::PageLimit;
            return result;
        }
        cursor = Some(next);
    }
}

#[derive(Debug, Serialize)]
pub struct CommentReplies {
    pub video_id: String,
    pub comment_id: String,
    pub replies: Batch<Reply>,
}

#[derive(Debug, Serialize)]
pub struct VideoComments {
    pub video_id: String,
    pub comments: Batch<Comment>,
}

#[derive(Debug, Serialize)]
pub struct Collection {
    pub keyword: String,
    pub source: &'static str,
    pub started_at_unix_ms: u64,
    pub finished_at_unix_ms: Option<u64>,
    pub request_budget: usize,
    pub requests_attempted: usize,
    pub partial: bool,
    pub videos: Batch<Video>,
    pub comments: Vec<VideoComments>,
    pub replies: Vec<CommentReplies>,
    pub failed: bool,
}

fn unix_ms() -> Result<u64, ProviderError> {
    let duration = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| ProviderError::ClockError)?;
    u64::try_from(duration.as_millis()).map_err(|_| ProviderError::ClockError)
}

pub fn collect(
    provider: &impl Provider,
    keyword: &str,
    limits: Limits,
) -> Result<Collection, ProviderError> {
    limits.validate()?;
    let keyword = keyword.trim();
    if !(1..=200).contains(&keyword.chars().count()) {
        return Err(ProviderError::InvalidInput);
    }
    let started_at_unix_ms = unix_ms()?;
    let mut session = Session::default();
    let videos = fetch_pages(
        limits,
        limits.videos,
        &mut session,
        None,
        |request| provider.search_videos(keyword, request),
        |_| true,
    );
    let mut output = Collection {
        keyword: keyword.to_owned(),
        source: provider.source(),
        started_at_unix_ms,
        finished_at_unix_ms: None,
        request_budget: limits.max_requests,
        requests_attempted: 0,
        partial: false,
        failed: false,
        videos,
        comments: vec![],
        replies: vec![],
    };
    if !output.videos.halted() {
        collect_children(provider, limits, &mut session, &mut output);
    }
    output.requests_attempted = session.attempts;
    output.finished_at_unix_ms = unix_ms().ok();
    output.failed = output.videos.failed()
        || output.comments.iter().any(|g| g.comments.failed())
        || output.replies.iter().any(|g| g.replies.failed());
    output.partial = output.videos.stop != Stop::Exhausted
        || output
            .comments
            .iter()
            .any(|g| g.comments.stop != Stop::Exhausted)
        || output
            .replies
            .iter()
            .any(|g| g.replies.stop != Stop::Exhausted);
    Ok(output)
}

fn collect_children(
    provider: &impl Provider,
    limits: Limits,
    session: &mut Session,
    output: &mut Collection,
) {
    for video in &output.videos.items {
        let owner = Owner::Comment(video.id.clone());
        let comments = fetch_pages(
            limits,
            limits.comments_per_video,
            session,
            Some(&owner),
            |request| provider.list_comments(&video.id, request),
            |c| c.video_id == video.id,
        );
        let halted = comments.halted();
        output.comments.push(VideoComments {
            video_id: video.id.clone(),
            comments,
        });
        if halted {
            return;
        }
        let group = output.comments.last().expect("just pushed");
        for comment in &group.comments.items {
            // Unknown reply_count is not equivalent to zero.
            if comment.reply_count == Some(0) {
                continue;
            }
            let owner = Owner::Reply(video.id.clone(), comment.id.clone());
            let replies = fetch_pages(
                limits,
                limits.replies_per_comment,
                session,
                Some(&owner),
                |request| provider.list_replies(&video.id, &comment.id, request),
                |r| {
                    r.video_id == video.id
                        && r.parent_comment_id == comment.id
                        && r.id != comment.id
                },
            );
            let halted = replies.halted();
            output.replies.push(CommentReplies {
                video_id: video.id.clone(),
                comment_id: comment.id.clone(),
                replies,
            });
            if halted {
                return;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn fetch_pages<T: Identified>(
        limits: Limits,
        max_items: usize,
        fetch: impl FnMut(PageRequest<'_>) -> Result<Page<T>, ProviderError>,
        valid: impl Fn(&T) -> bool,
    ) -> Batch<T> {
        super::fetch_pages(
            limits,
            max_items,
            &mut Session::default(),
            None,
            fetch,
            valid,
        )
    }

    fn video(id: &str) -> Video {
        Video {
            id: id.into(),
            caption: None,
            view_count: None,
            like_count: Some(0),
            comment_count: None,
            share_count: None,
            save_count: None,
        }
    }

    #[test]
    fn dedup_first_seen_and_opaque_cursor() {
        let batch = fetch_pages(
            Limits::default(),
            10,
            |req| {
                Ok(match req.cursor {
                    None => Page {
                        items: vec![video("1"), video("2")],
                        next_cursor: Some("opaque-A".into()),
                    },
                    Some("opaque-A") => Page {
                        items: vec![video("2"), video("3")],
                        next_cursor: None,
                    },
                    _ => panic!("unexpected cursor"),
                })
            },
            |_| true,
        );
        assert_eq!(
            batch
                .items
                .iter()
                .map(|v| v.id.as_str())
                .collect::<Vec<_>>(),
            ["1", "2", "3"]
        );
        assert_eq!(batch.stop, Stop::Exhausted);
        assert_eq!(batch.pages, 2);
    }

    #[test]
    fn indirect_cursor_loop_stops_and_preserves_data() {
        let calls = Cell::new(0);
        let batch = fetch_pages(
            Limits::default(),
            10,
            |_| {
                let n = calls.get();
                calls.set(n + 1);
                Ok(Page {
                    items: vec![video(&n.to_string())],
                    next_cursor: Some(if n == 1 { "B" } else { "A" }.into()),
                })
            },
            |_| true,
        );
        assert_eq!(calls.get(), 3);
        assert_eq!(batch.items.len(), 3);
        assert_eq!(batch.stop, Stop::Failed(ProviderError::PaginationLoop));
    }

    #[test]
    fn empty_page_with_cursor_continues() {
        let batch = fetch_pages(
            Limits::default(),
            10,
            |req| {
                Ok(if req.cursor.is_none() {
                    Page {
                        items: vec![],
                        next_cursor: Some("next".into()),
                    }
                } else {
                    Page {
                        items: vec![video("1")],
                        next_cursor: None,
                    }
                })
            },
            |_| true,
        );
        assert_eq!(batch.items.len(), 1);
        assert_eq!(batch.pages, 2);
        assert_eq!(batch.stop, Stop::Exhausted);
    }

    #[test]
    fn item_limit_and_exact_exhaustion() {
        let batch = fetch_pages(
            Limits::default(),
            1,
            |_| {
                Ok(Page {
                    items: vec![video("1"), video("2")],
                    next_cursor: None,
                })
            },
            |_| true,
        );
        assert_eq!(batch.items.len(), 1);
        assert_eq!(batch.stop, Stop::ItemLimit);
        let exact = fetch_pages(
            Limits::default(),
            1,
            |_| {
                Ok(Page {
                    items: vec![video("1")],
                    next_cursor: None,
                })
            },
            |_| true,
        );
        assert_eq!(exact.stop, Stop::Exhausted);
    }

    #[test]
    fn page_limit() {
        let limits = Limits {
            max_pages: 1,
            ..Limits::default()
        };
        let batch = fetch_pages(
            limits,
            10,
            |_| {
                Ok(Page {
                    items: vec![video("1")],
                    next_cursor: Some("next".into()),
                })
            },
            |_| true,
        );
        assert_eq!(batch.pages, 1);
        assert_eq!(batch.stop, Stop::PageLimit);
    }

    #[test]
    fn rate_limit_keeps_previous_page_without_retry() {
        let calls = Cell::new(0);
        let batch = fetch_pages(
            Limits::default(),
            10,
            |req| {
                calls.set(calls.get() + 1);
                if req.cursor.is_none() {
                    Ok(Page {
                        items: vec![video("1")],
                        next_cursor: Some("next".into()),
                    })
                } else {
                    Err(ProviderError::RateLimited {
                        retry_after: Some("120".into()),
                    })
                }
            },
            |_| true,
        );
        assert_eq!(calls.get(), 2);
        assert_eq!(batch.items.len(), 1);
        assert_eq!(
            batch.stop,
            Stop::Failed(ProviderError::RateLimited {
                retry_after: Some("120".into())
            })
        );
    }

    #[test]
    fn malformed_page_is_atomic() {
        let batch = fetch_pages(
            Limits::default(),
            10,
            |_| {
                Ok(Page {
                    items: vec![video("1"), video(" ")],
                    next_cursor: None,
                })
            },
            |_| true,
        );
        assert!(batch.items.is_empty());
        assert_eq!(batch.stop, Stop::Failed(ProviderError::InvalidResponse));
    }

    #[test]
    fn rejects_wrong_parent() {
        let batch = fetch_pages(
            Limits::default(),
            10,
            |_| {
                Ok(Page {
                    items: vec![Reply {
                        id: "r1".into(),
                        video_id: "v1".into(),
                        parent_comment_id: "wrong".into(),
                        text: None,
                        like_count: None,
                    }],
                    next_cursor: None,
                })
            },
            |r| r.video_id == "v1" && r.parent_comment_id == "c1",
        );
        assert!(batch.items.is_empty());
        assert_eq!(batch.stop, Stop::Failed(ProviderError::InvalidResponse));
    }
}
