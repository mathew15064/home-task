use crate::models::{Comment, Reply, Video};
use serde::Serialize;

#[derive(Clone, Copy, Debug)]
pub struct PageRequest<'a> {
    pub cursor: Option<&'a str>,
    pub page_size: usize,
}

#[derive(Debug)]
pub struct Page<T> {
    pub items: Vec<T>,
    pub next_cursor: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderError {
    InvalidInput,
    NotFound,
    Unsupported,
    Unauthorized,
    Forbidden,
    // Validated Retry-After header, either delta-seconds or HTTP-date.
    RateLimited { retry_after: Option<String> },
    ClockError,
    NetworkError,
    InvalidResponse,
    PaginationLoop,
    ProviderUnavailable,
}

pub trait Provider {
    fn source(&self) -> &'static str;
    fn search_videos(
        &self,
        keyword: &str,
        request: PageRequest<'_>,
    ) -> Result<Page<Video>, ProviderError>;
    fn list_comments(
        &self,
        video_id: &str,
        request: PageRequest<'_>,
    ) -> Result<Page<Comment>, ProviderError>;
    fn list_replies(
        &self,
        video_id: &str,
        comment_id: &str,
        request: PageRequest<'_>,
    ) -> Result<Page<Reply>, ProviderError>;
}
