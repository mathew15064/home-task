import { useEffect, useState } from 'react'

export type Video = {
  id: string; url: string | null; author_handle: string | null; author_display_name: string | null
  caption: string | null; views: number | null; likes: number | null; comment_count: number | null
  shares: number | null; stored_comments: number; posted_at: string | null; duration_seconds: number | null
  thumbnail_url: string | null; hashtags: string | null; last_seen_at: number
}
export type Comment = {
  id: string; video_id: string; video_caption: string | null; video_url: string | null; video_author_handle: string | null; author: string | null; text: string | null
  likes: number | null; reply_count: number | null; posted_at: string | null
}
export type Keyword = { id: number; keyword: string; video_count: number; run_count: number; last_run: number | null }
export type Run = {
  id: number; keyword: string; source: string; status: 'running' | 'completed_scope' | 'budget_exhausted' | 'failed'
  started_at: number; finished_at: number | null; video_limit: number; comment_limit: number
  request_budget: number; http_attempts: number; data_attempts: number; verified_zero_calls: number
  cost_usd_micros: number | null; videos_collected: number; comments_collected: number
  pagination_supported: number; replies_supported: number; partial: number; error: string | null
}
export type Status = {
  online: boolean; database: string; schema_version: number; key_configured: boolean
  live_enabled: boolean; busy: boolean; pagination_supported: boolean; replies_supported: boolean
  provider: string; local_only: boolean
}
export type Page<T> = { items: T[]; total: number; page: number; limit: number }
export type Dashboard = {
  stats: { videos: number; comments: number; keywords: number; runs: number; views: number
    verified_cost_usd_micros: number; unverified_runs: number; local_data_calls_today: number }
  top_videos: Video[]; recent_runs: Run[]
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, { ...init, cache: 'no-store' })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new Error(result?.error || 'HTTP ' + response.status)
  if (result === null) throw new Error('Phản hồi không hợp lệ')
  return result as T
}
export function useQuery<T>(path: string | null, interval = 0) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path })
  const [version, setVersion] = useState(0)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    async function load() {
      try {
        const data = await api<T>(path!, { signal: controller.signal })
        if (!controller.signal.aborted) setState({ path, data })
      } catch (e) {
        if (!controller.signal.aborted) setState({ path, error: e instanceof Error ? e.message : 'Không thể tải dữ liệu' })
      } finally {
        if (!controller.signal.aborted && interval) timer = setTimeout(load, interval)
      }
    }
    void load()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [path, interval, version])
  const current = state.path === path ? state : { path }
  return { ...current, loading: !!path && !current.data && !current.error, refresh: () => setVersion(v => v + 1) }
}
export const num = (n: number | null | undefined) => n == null ? '—' : n.toLocaleString('vi-VN')
export const money = (n: number | null | undefined) => n == null ? 'Chưa xác minh' : '$' + (n / 1e6).toFixed(2)
export const date = (value: string | number | null) => {
  if (value == null) return '—'
  const d = new Date(typeof value === 'number' ? value * 1000 : value)
  return Number.isNaN(+d) ? '—' : d.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
}
// Prefer the canonical video URL collected from Monid, not /video/<id>.
export function tiktok(video: Pick<Video, 'id' | 'url' | 'author_handle'>): string | null {
  if (!/^\d{15,30}$/.test(video.id)) return null
  if (video.url) {
    try {
      const url = new URL(video.url)
      const path = /^\/@[\w.]+\/video\/(\d+)\/?$/.exec(url.pathname)
      if (url.protocol === 'https:' && ['www.tiktok.com','tiktok.com'].includes(url.hostname)
        && !url.username && !url.password && !url.port && path?.[1] === video.id) return url.href
    } catch { /* Try the stored author handle below. */ }
  }
  const handle = video.author_handle?.replace(/^@/, '')
  return handle && /^[\w.]+$/.test(handle)
    ? 'https://www.tiktok.com/@' + handle + '/video/' + video.id
    : null
}
export function commentVideoLink(comment: Comment): string | null {
  const base = tiktok({id:comment.video_id,url:comment.video_url,author_handle:comment.video_author_handle})
  if (!base) return null
  const url = new URL(base)
  url.search = ''
  url.hash = ''
  return url.href
}
export function profileLink(author: string | null): string | null {
  const handle=author?.replace(/^@/,'')
  return handle && /^[\w.]+$/.test(handle) ? 'https://www.tiktok.com/@'+handle : null
}
export function query(params: Record<string, string | number>) {
  return '?' + new URLSearchParams(Object.entries(params).filter(([,v]) => v !== '').map(([k,v]) => [k,String(v)])).toString()
}
