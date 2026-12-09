//! Synthetic data only. No network, accounts, or TikTok payloads.
use crate::models::{Comment, Reply, Video};
use crate::provider::{Page, PageRequest, Provider, ProviderError};

pub struct FixtureProvider;

fn page<T: Clone>(items: &[T], request: PageRequest<'_>) -> Result<Page<T>, ProviderError> {
    if !(1..=50).contains(&request.page_size) {
        return Err(ProviderError::InvalidInput);
    }
    let start = match request.cursor {
        None => 0,
        Some(cursor) => cursor
            .parse::<usize>()
            .map_err(|_| ProviderError::InvalidInput)?,
    };
    if start > items.len() {
        return Err(ProviderError::InvalidInput);
    }
    let end = start
        .saturating_add(request.page_size.min(2))
        .min(items.len());
    Ok(Page {
        items: items[start..end].to_vec(),
        next_cursor: (end < items.len()).then(|| end.to_string()),
    })
}

fn video(id: &str, caption: &str) -> Video {
    Video {
        id: id.into(),
        caption: Some(caption.into()),
        view_count: Some(250),
        like_count: Some(12),
        comment_count: Some(2),
        share_count: None,
        save_count: Some(0),
    }
}

fn comment(id: &str, video: &str, text: &str, reply_count: Option<u64>) -> Comment {
    Comment {
        id: id.into(),
        video_id: video.into(),
        text: Some(text.into()),
        like_count: Some(0),
        reply_count,
    }
}

impl Provider for FixtureProvider {
    fn source(&self) -> &'static str {
        "synthetic_fixture"
    }

    fn search_videos(
        &self,
        keyword: &str,
        request: PageRequest<'_>,
    ) -> Result<Page<Video>, ProviderError> {
        let keyword = keyword.to_lowercase();
        let items = [
            video("fixture-v1", "Kem chống nắng cho da dầu"),
            video("fixture-v2", "Review kem chống nắng"),
            video("fixture-v1", "Kem chống nắng cho da dầu"),
            video("fixture-v3", "Kem chống nắng khi đi biển"),
            video("fixture-v4", "Tai nghe không dây"),
        ];
        let filtered: Vec<_> = items
            .into_iter()
            .filter(|v| {
                v.caption
                    .as_ref()
                    .is_some_and(|s| s.to_lowercase().contains(&keyword))
            })
            .collect();
        page(&filtered, request)
    }

    fn list_comments(
        &self,
        video_id: &str,
        request: PageRequest<'_>,
    ) -> Result<Page<Comment>, ProviderError> {
        let items = match video_id {
            "fixture-v1" => vec![
                comment("fixture-c1", video_id, "Có bí da không? 😊", Some(2)),
                comment("fixture-c2", video_id, "Giá bao nhiêu?", Some(0)),
            ],
            "fixture-v2" => vec![comment("fixture-c3", video_id, "Có nâng tông không?", None)],
            "fixture-v3" => vec![comment(
                "fixture-c4",
                video_id,
                "Chống nước tốt không?",
                Some(0),
            )],
            "fixture-v4" => vec![],
            _ => return Err(ProviderError::NotFound),
        };
        page(&items, request)
    }

    fn list_replies(
        &self,
        video_id: &str,
        comment_id: &str,
        request: PageRequest<'_>,
    ) -> Result<Page<Reply>, ProviderError> {
        let texts: &[(&str, &str)] = match (video_id, comment_id) {
            ("fixture-v1", "fixture-c1") => &[
                ("fixture-r1", "Mình thấy khá nhẹ da."),
                ("fixture-r2", "Cảm ơn bạn!"),
            ],
            ("fixture-v2", "fixture-c3") => &[],
            ("fixture-v1", "fixture-c2") | ("fixture-v3", "fixture-c4") => &[],
            _ => return Err(ProviderError::NotFound),
        };
        let items: Vec<_> = texts
            .iter()
            .map(|(id, text)| Reply {
                id: (*id).into(),
                video_id: video_id.into(),
                parent_comment_id: comment_id.into(),
                text: Some((*text).into()),
                like_count: Some(0),
            })
            .collect();
        page(&items, request)
    }
}
