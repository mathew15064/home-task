import BulkScreen from './BulkScreen'
import { useEffect, useState, type ReactNode } from 'react'
import { Activity, ArrowRight, ArrowUpRight, BarChart3, ChevronLeft, ChevronRight, Copy, Hash, Database, Film, History, LayoutDashboard, Menu, MessageSquare, Moon, Plus, RefreshCw, Search, Settings, ShieldCheck, Sun, Tags, Wallet } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, commentVideoLink, profileLink, date, money, num, query, tiktok, useQuery, type Comment, type Dashboard, type Keyword, type Page, type Run, type Status, type Video } from '@/lib/api'

const nav = [
  { id: 'dashboard', name: 'Tổng quan', icon: LayoutDashboard },
  { id: 'collector', name: 'Thu thập', icon: Search },
  { id: 'bulk', name: 'Thu thập hàng loạt', icon: Tags },
  { id: 'videos', name: 'Videos', icon: Film },
  { id: 'comments', name: 'Bình luận', icon: MessageSquare },
  { id: 'keywords', name: 'Từ khóa', icon: Tags },
  { id: 'runs', name: 'Lịch sử', icon: History },
  { id: 'settings', name: 'Cài đặt', icon: Settings },
] as const
type Screen = typeof nav[number]['id']
function currentScreen(): Screen {
  const h = location.hash.slice(1).split('?')[0]
  return nav.some(n => n.id === h) ? h as Screen : 'dashboard'
}
function hashParam(k: string) { return new URLSearchParams(location.hash.split('?')[1] || '').get(k) || '' }
function go(p: Screen, params = '') { location.hash = p + params }
function PageTitle({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return <div className="flex flex-wrap items-start justify-between gap-4 mb-6"><div><p className="text-[11px] uppercase tracking-[0.2em] font-semibold text-teal-700 dark:text-teal-400 mb-2">TikTok / Workspace</p><h1 className="text-2xl md:text-3xl font-semibold tracking-tight">{title}</h1><p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p></div>{action}</div>
}
function Panel({ children, title, description, action }: { children: ReactNode; title: string; description?: string; action?: ReactNode }) {
  return <Card className="shadow-none gap-4"><CardHeader className="flex flex-row justify-between items-start gap-3"><div><CardTitle className="text-base">{title}</CardTitle>{description && <CardDescription className="mt-1">{description}</CardDescription>}</div>{action}</CardHeader><CardContent className="min-w-0">{children}</CardContent></Card>
}
function Failure({ error, retry }: { error: string; retry?: () => void }) {
  return <div role="alert" className="rounded-lg border border-destructive/40 p-4 text-sm"><p className="font-medium text-destructive">Không thể hoàn thành yêu cầu</p><p className="mt-1 break-words">{error}</p>{retry && <Button variant="outline" className="mt-3" onClick={retry}><RefreshCw/> Thử lại dữ liệu</Button>}</div>
}
function Loading() { return <div aria-label="Đang tải" className="space-y-3"><Skeleton className="h-12 w-full"/><Skeleton className="h-24 w-full"/><Skeleton className="h-24 w-full"/></div> }
function Empty({ text = 'Không có dữ liệu phù hợp.' }: { text?: string }) { return <div className="py-12 text-center text-sm text-muted-foreground"><Database className="mx-auto mb-3 size-7 opacity-60"/>{text}</div> }
function StatusBadge({ run }: { run: Run }) {
  const label = { running: 'Đang chạy', completed_scope: 'Hoàn thành', budget_exhausted: 'Hết ngân sách', failed: 'Thất bại' }[run.status]
  return <Badge variant="outline" className={run.status === 'completed_scope' ? 'border-teal-500/30 text-teal-700 dark:text-teal-300' : run.status === 'failed' ? 'text-destructive' : 'text-amber-600 dark:text-amber-400'}>{label}</Badge>
}
function Metric({ title, value, detail, icon }: { title: string; value: string; detail: string; icon: ReactNode }) {
  return <Card className="gap-3 shadow-none"><CardHeader className="flex flex-row items-center justify-between gap-2"><span className="text-sm font-medium text-muted-foreground">{title}</span><span className="rounded-lg bg-muted p-2 text-muted-foreground">{icon}</span></CardHeader><CardContent><div className="text-3xl font-semibold tracking-tight tabular-nums">{value}</div><p className="text-xs text-muted-foreground mt-2">{detail}</p></CardContent></Card>
}
function RunTable({ runs, onOpen }: { runs: Run[]; onOpen: (id: number) => void }) {
  if (!runs.length) return <Empty text="Chưa có phiên thu thập."/>
  return <Table><TableHeader><TableRow><TableHead>Phiên / Từ khóa</TableHead><TableHead>Trạng thái</TableHead><TableHead className="text-right">Videos</TableHead><TableHead className="text-right">Comments</TableHead><TableHead className="text-right">Chi phí</TableHead><TableHead><span className="sr-only">Chi tiết</span></TableHead></TableRow></TableHeader><TableBody>{runs.map(r => <TableRow key={r.id}><TableCell><div className="font-medium">#{r.id} · {r.keyword}</div><div className="text-xs text-muted-foreground">{date(r.started_at)}</div></TableCell><TableCell><StatusBadge run={r}/></TableCell><TableCell className="text-right tabular-nums">{num(r.videos_collected)}</TableCell><TableCell className="text-right tabular-nums">{num(r.comments_collected)}</TableCell><TableCell className="text-right">{money(r.cost_usd_micros)}</TableCell><TableCell><Button variant="ghost" size="sm" onClick={() => onOpen(r.id)} aria-label={'Xem phiên ' + r.id}><ArrowUpRight/></Button></TableCell></TableRow>)}</TableBody></Table>
}
function VideoThumb({ video, large = false }: { video: Video; large?: boolean }) {
  const [failed,setFailed]=useState(false)
  const size=large?'h-24 w-16 sm:h-32 sm:w-[88px]':'h-[60px] w-11 sm:h-[76px] sm:w-14'
  return <div className={'relative shrink-0 overflow-hidden rounded-lg border bg-teal-500/10 text-teal-700 dark:text-teal-300 '+size}>
    {video.thumbnail_url&&!failed
      ? <img data-testid="video-thumbnail" src={'/api/videos/'+encodeURIComponent(video.id)+'/thumbnail'} alt={'Ảnh bìa video '+video.id} className="h-full w-full object-cover" loading="lazy" decoding="async" onError={()=>setFailed(true)}/>
      : <div data-testid="thumbnail-fallback" className="flex h-full w-full items-center justify-center" aria-label="Không có ảnh bìa"><Film className="size-5"/></div>}
  </div>
}
function VideoLabel({ video, large = false }: { video: Video; large?: boolean }) {
  return <div className="flex items-center gap-3 min-w-0"><VideoThumb key={video.id+':'+(video.thumbnail_url||'')} video={video} large={large}/><div className="min-w-0"><p className="line-clamp-2 max-w-[300px] whitespace-normal font-medium leading-snug">{video.caption || 'Video ' + video.id}</p><p className="mt-1 text-xs text-muted-foreground truncate">{video.author_handle ? '@' + video.author_handle : video.id}</p></div></div>
}
function DashboardScreen({ openVideo, openRun }: { openVideo: (id: string) => void; openRun: (id: number) => void }) {
  const d = useQuery<Dashboard>('/dashboard')
  return <><PageTitle title="Tổng quan" subtitle="Theo dõi dữ liệu TikTok đã thu thập trong workspace." action={<Button onClick={() => go('collector')}><Plus/> Thu thập mới</Button>}/>
    {d.error ? <Failure error={d.error} retry={d.refresh}/> : !d.data ? <Loading/> : <>
      <div className="grid grid-cols-1 min-[400px]:grid-cols-2 xl:grid-cols-4 gap-3 mb-5">
        <Metric title="Videos" value={num(d.data.stats.videos)} detail={num(d.data.stats.keywords) + ' từ khóa trong SQLite'} icon={<Film className="size-4"/>}/>
        <Metric title="Bình luận" value={num(d.data.stats.comments)} detail="Bình luận cấp đầu đã lưu" icon={<MessageSquare className="size-4"/>}/>
        <Metric title="Phiên thu thập" value={num(d.data.stats.runs)} detail={num(d.data.stats.local_data_calls_today) + ' data calls hôm nay (UTC)'} icon={<Activity className="size-4"/>}/>
        <Metric title="Chi phí đã xác minh" value={money(d.data.stats.verified_cost_usd_micros)} detail={d.data.stats.unverified_runs ? d.data.stats.unverified_runs + ' phiên chưa xác minh' : 'Tổng chi phí đã xác minh'} icon={<Wallet className="size-4"/>}/>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-[1.15fr_1fr] gap-4 mb-5">
        <Panel title="Hiệu suất video" description={'Tổng lượt xem: ' + num(d.data.stats.views)} action={<BarChart3 className="size-4 text-muted-foreground"/>}>
          {d.data.top_videos.length ? <div className="h-[235px] w-full min-w-0" data-testid="views-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={d.data.top_videos.map((v,i) => ({ name: 'V' + (i+1), views: v.views ?? null }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3"/><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}/><YAxis width={53} tickFormatter={v => Number(v) >= 1000 ? Math.round(v/1000)+'k' : String(v)} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}/><Tooltip formatter={(v) => num(typeof v === 'number' ? v : null)} contentStyle={{ background: 'var(--card)', color: 'var(--foreground)', borderColor: 'var(--border)', borderRadius: 8 }}/><Bar dataKey="views" name="Lượt xem" fill="var(--chart-1)" radius={[4,4,0,0]} maxBarSize={48} isAnimationActive={false}/></BarChart></ResponsiveContainer></div> : <Empty/>}
        </Panel>
        <Panel title="Video nổi bật" description="Xếp theo lượt xem" action={<Button variant="ghost" size="sm" onClick={() => go('videos')}>Xem tất cả <ArrowRight/></Button>}>
          <div className="divide-y">{d.data.top_videos.slice(0,4).map(v => <button key={v.id} onClick={() => openVideo(v.id)} className="w-full text-left flex items-center gap-2 py-3 hover:bg-muted/40 rounded-md"><div className="flex-1 min-w-0"><VideoLabel video={v}/></div><span className="text-sm tabular-nums font-medium whitespace-nowrap">{num(v.views)}</span><ChevronRight className="size-4 shrink-0 text-muted-foreground"/></button>)}</div>{!d.data.top_videos.length && <Empty/>}
        </Panel>
      </div>
      <Panel title="Phiên thu thập gần đây" description="Trạng thái và chi phí đã ghi trong database" action={<Button variant="outline" size="sm" onClick={() => go('runs')}>Lịch sử</Button>}><RunTable runs={d.data.recent_runs} onOpen={openRun}/></Panel>
    </>}
  </>
}
function Pager({ page, total, limit, setPage }: { page: number; total: number; limit: number; setPage: (n: number) => void }) {
  const last = Math.max(1, Math.ceil(total/limit))
  return <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"><span>{num(total)} kết quả · Trang {page}/{last}</span><div className="flex gap-2"><Button aria-label="Trang trước" variant="outline" disabled={page <= 1} onClick={() => setPage(page-1)}><ChevronLeft/></Button><Button aria-label="Trang sau" variant="outline" disabled={page >= last} onClick={() => setPage(page+1)}><ChevronRight/></Button></div></div>
}
function Choice({ label, value, onChange, items }: { label: string; value: string; onChange: (v: string) => void; items: { v: string; t: string }[] }) {
  return <Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label} className="min-w-0 w-full sm:w-auto sm:min-w-[155px]"><SelectValue/></SelectTrigger><SelectContent>{items.map(i => <SelectItem key={i.v} value={i.v}>{i.t}</SelectItem>)}</SelectContent></Select>
}
function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <div className="relative min-w-0 flex-1"><Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"/><Input aria-label={label} placeholder={label} value={value} onChange={e => onChange(e.target.value)} className="pl-9 w-full"/></div>
}
function VideosScreen({ openVideo }: { openVideo: (id: string) => void }) {
  const [q,setQ] = useState(''), [kid,setKid] = useState(hashParam('keyword_id') || 'all'), [sort,setSort] = useState('views'), [page,setPage] = useState(1)
  const keywords = useQuery<{items: Keyword[]}>('/keywords')
  const data = useQuery<Page<Video>>('/videos'+query({q,keyword_id:kid==='all'?'':kid,sort,page,limit:10}))
  return <><PageTitle title="Videos" subtitle="Duyệt video đã thu thập, lọc từ khóa và xem chỉ số." action={<Button onClick={() => go('collector')}><Plus/> Thu thập mới</Button>}/>
    <Panel title="Thư viện video" description="Dữ liệu trực tiếp từ SQLite" action={<Button variant="outline" size="icon" aria-label="Làm mới" onClick={data.refresh}><RefreshCw/></Button>}>
      <div className="flex flex-col sm:flex-row gap-2 mb-4"><SearchBox label="Tìm video hoặc tác giả" value={q} onChange={v=>{setQ(v);setPage(1)}}/><Choice label="Lọc từ khóa" value={kid} onChange={v=>{setKid(v);setPage(1)}} items={[{v:'all',t:'Mọi từ khóa'},...(keywords.data?.items || []).map(k=>({v:String(k.id),t:k.keyword}))]}/><Choice label="Sắp xếp video" value={sort} onChange={v=>{setSort(v);setPage(1)}} items={[{v:'views',t:'Lượt xem'},{v:'likes',t:'Lượt thích'},{v:'comments',t:'Bình luận'},{v:'shares',t:'Chia sẻ'},{v:'newest',t:'Mới nhất'}]}/></div>
      {data.error ? <Failure error={data.error} retry={data.refresh}/> : !data.data ? <Loading/> : <>{data.data.items.length ? <Table><TableHeader><TableRow><TableHead>Video</TableHead><TableHead className="text-right">Views</TableHead><TableHead className="text-right">Likes</TableHead><TableHead className="text-right">Comments đã lưu</TableHead><TableHead className="text-right">Shares</TableHead><TableHead><span className="sr-only">Chi tiết</span></TableHead></TableRow></TableHeader><TableBody>{data.data.items.map(v=><TableRow key={v.id}><TableCell><VideoLabel video={v}/></TableCell><TableCell className="text-right tabular-nums">{num(v.views)}</TableCell><TableCell className="text-right tabular-nums">{num(v.likes)}</TableCell><TableCell className="text-right tabular-nums">{num(v.stored_comments)} / {num(v.comment_count)}</TableCell><TableCell className="text-right tabular-nums">{num(v.shares)}</TableCell><TableCell><Button variant="outline" size="sm" onClick={()=>openVideo(v.id)}>Chi tiết</Button></TableCell></TableRow>)}</TableBody></Table> : <Empty/>}<Pager page={page} total={data.data.total} limit={10} setPage={setPage}/></>}
    </Panel></>
}
function CommentAuthor({comment}:{comment:Comment}) {
  const href=profileLink(comment.author)
  return <div className="mb-1 text-xs font-medium text-muted-foreground break-all">
    {href?<a className="hover:underline hover:text-foreground inline-flex items-center gap-1" href={href} target="_blank" rel="noopener noreferrer" title="Mở hồ sơ TikTok" aria-label={'Hồ sơ TikTok '+comment.author}>{comment.author}<ArrowUpRight className="size-3 shrink-0"/></a>:comment.author||'—'}
  </div>
}
async function copyText(value: string, trigger: HTMLButtonElement): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(value); return true } catch { /* HTTP or denied permission: use selection. */ }
  }
  // Tailscale IP over HTTP is not a secure context. Keep the temporary field
  // inside a Radix dialog when present, so its focus trap does not intercept selection.
  const field = document.createElement('textarea')
  field.value = value
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;font-size:16px'
  ;(trigger.closest('[role="dialog"]') || document.body).appendChild(field)
  try {
    field.focus({preventScroll:true})
    field.select()
    field.setSelectionRange(0, value.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
    trigger.focus({preventScroll:true})
  }
}
function CommentSource({comment}:{comment:Comment}) {
  const href=commentVideoLink(comment)
  const [feedback,setFeedback]=useState('')
  const [manual,setManual]=useState<string|null>(null)
  async function copy(value:string, label:string, trigger:HTMLButtonElement) {
    const ok=await copyText(value,trigger)
    setManual(ok?null:value)
    setFeedback(ok?'Đã sao chép '+label:'Không thể tự sao chép. Chọn nội dung bên dưới để copy.')
  }
  const actionClass='inline-flex items-center gap-1 rounded px-1.5 min-h-8 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring'
  return <div className="mt-1.5">
    <div className="flex flex-wrap items-center gap-1">
      {href&&<a data-testid="comment-source" href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 py-1.5 pr-1.5 text-xs font-medium text-teal-700 hover:underline dark:text-teal-300">Mở video gốc <ArrowUpRight className="size-3"/></a>}
      <button type="button" className={actionClass} aria-label="Copy comment" title="Sao chép nội dung bình luận" disabled={!comment.text} onClick={e=>void copy(comment.text!, 'bình luận',e.currentTarget)}><Copy className="size-3.5"/><span>Copy</span></button>
      <button type="button" className={actionClass} aria-label="Copy Comment ID" title="Sao chép Comment ID" disabled={!comment.id} onClick={e=>void copy(comment.id,'Comment ID',e.currentTarget)}><Hash className="size-3.5"/><span>ID</span></button>
    </div>
    {feedback&&<p role="status" className="mt-1 text-xs text-muted-foreground whitespace-normal">{feedback}</p>}
    {manual!==null&&<textarea aria-label="Nội dung để sao chép thủ công" className="mt-1 w-full min-h-14 rounded border bg-background p-2 text-xs" readOnly value={manual} onFocus={e=>e.currentTarget.select()}/>}
  </div>
}
function CommentsTable({ items, openVideo }: { items: Comment[]; openVideo?: (id:string)=>void }) {
  return items.length ? <Table><TableHeader><TableRow><TableHead>Nội dung</TableHead>{openVideo && <TableHead>Video</TableHead>}<TableHead className="text-right">Likes</TableHead><TableHead className="text-right">Replies</TableHead><TableHead>Ngày đăng</TableHead></TableRow></TableHeader><TableBody>{items.map(c=><TableRow key={c.id}><TableCell className="whitespace-normal max-w-[380px] min-w-[190px] break-words"><CommentAuthor comment={c}/><p>{c.text ?? '—'}</p><CommentSource comment={c}/></TableCell>{openVideo && <TableCell><Button variant="link" className="max-w-[140px] overflow-hidden text-ellipsis p-0 block" onClick={()=>openVideo(c.video_id)}>{c.video_caption || c.video_id}</Button></TableCell>}<TableCell className="text-right">{num(c.likes)}</TableCell><TableCell className="text-right">{num(c.reply_count)}</TableCell><TableCell>{date(c.posted_at)}</TableCell></TableRow>)}</TableBody></Table> : <Empty/>
}
function CommentsScreen({ openVideo }: {openVideo:(id:string)=>void}) {
  const [q,setQ]=useState(''),[vid,setVid]=useState(hashParam('video_id')),[sort,setSort]=useState('newest'),[page,setPage]=useState(1)
  const data=useQuery<Page<Comment>>('/comments'+query({q,video_id:vid,sort,page,limit:10}))
  return <><PageTitle title="Bình luận" subtitle="Nội dung bình luận cấp đầu đã lưu. Replies là số lượng, không phải nội dung."/>
    <Panel title="Bình luận đã thu thập" action={<Button variant="outline" size="icon" aria-label="Làm mới" onClick={data.refresh}><RefreshCw/></Button>}>
      <div className="flex flex-col sm:flex-row gap-2 mb-4"><SearchBox label="Tìm nội dung bình luận" value={q} onChange={v=>{setQ(v);setPage(1)}}/><Input aria-label="Video ID" placeholder="Lọc theo Video ID" className="sm:w-[210px]" value={vid} onChange={e=>{setVid(e.target.value);setPage(1)}}/><Choice label="Sắp xếp bình luận" value={sort} onChange={v=>{setSort(v);setPage(1)}} items={[{v:'newest',t:'Mới nhất'},{v:'likes',t:'Lượt thích'},{v:'replies',t:'Số replies'}]}/></div>
      {data.error?<Failure error={data.error} retry={data.refresh}/>:!data.data?<Loading/>:<><CommentsTable items={data.data.items} openVideo={openVideo}/><Pager page={page} total={data.data.total} limit={10} setPage={setPage}/></>}
    </Panel></>
}
function KeywordsScreen() {
  const data=useQuery<{items:Keyword[]}>('/keywords')
  return <><PageTitle title="Từ khóa" subtitle="Mỗi từ khóa có thể liên kết với nhiều video."/><Panel title="Danh sách từ khóa">
    {data.error?<Failure error={data.error} retry={data.refresh}/>:!data.data?<Loading/>:data.data.items.length?<Table><TableHeader><TableRow><TableHead>Từ khóa</TableHead><TableHead>Videos</TableHead><TableHead>Phiên</TableHead><TableHead>Lần cuối</TableHead><TableHead><span className="sr-only">Mở video</span></TableHead></TableRow></TableHeader><TableBody>{data.data.items.map(k=><TableRow key={k.id}><TableCell className="font-medium">{k.keyword}</TableCell><TableCell>{num(k.video_count)}</TableCell><TableCell>{num(k.run_count)}</TableCell><TableCell>{date(k.last_run)}</TableCell><TableCell><Button variant="outline" size="sm" onClick={()=>go('videos',query({keyword_id:k.id}))}>Xem videos <ArrowRight/></Button></TableCell></TableRow>)}</TableBody></Table>:<Empty/>}
  </Panel></>
}
function RunsScreen({openRun}:{openRun:(id:number)=>void}) {
  const [page,setPage]=useState(1)
  const data=useQuery<Page<Run>>('/runs'+query({page,limit:10}),2000)
  return <><PageTitle title="Lịch sử thu thập" subtitle="Kiểm toán phiên, request budget và chi phí thực tế."/><Panel title="Các phiên thu thập" description="Hoàn thành nghĩa là đủ phạm vi đã yêu cầu, không phải toàn bộ TikTok.">
    {data.error?<Failure error={data.error} retry={data.refresh}/>:!data.data?<Loading/>:<><RunTable runs={data.data.items} onOpen={openRun}/><Pager page={page} total={data.data.total} limit={10} setPage={setPage}/></>}
  </Panel></>
}
function RunDetail({ run }: { run: Run }) {
  return <div className="space-y-4"><div className="flex items-center justify-between gap-2"><StatusBadge run={run}/><Badge variant="outline">Phạm vi giới hạn</Badge></div><div><div className="flex justify-between text-sm mb-2"><span>HTTP requests đã thử</span><span className="tabular-nums">{run.http_attempts}/{run.request_budget}</span></div><Progress value={Math.min(100,100*run.http_attempts/run.request_budget)}/><p className="text-xs text-muted-foreground mt-1">Ngân sách sử dụng, không phải % hoàn thành.</p></div><dl className="grid grid-cols-2 gap-4 text-sm">{[['Videos',num(run.videos_collected)],['Bình luận',num(run.comments_collected)],['Data calls',num(run.data_attempts)],['Calls $0 đã xác minh',num(run.verified_zero_calls)],['Chi phí',money(run.cost_usd_micros)],['Bắt đầu',date(run.started_at)],['Kết thúc',date(run.finished_at)],['Nguồn',run.source]].map(([k,v])=><div key={k}><dt className="text-xs text-muted-foreground mb-1">{k}</dt><dd className="font-medium break-words">{v}</dd></div>)}</dl>{run.error && <Failure error={run.error}/>}<p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">Monid Free không hỗ trợ phân trang và nội dung replies. Kết quả luôn có giới hạn.</p></div>
}
function CollectorScreen({ status, onStatus, runId, setRunId }: { status:Status|undefined;onStatus:()=>void;runId:number|null;setRunId:(id:number)=>void }) {
  const [keyword,setKeyword]=useState('kem chống nắng'),[videos,setVideos]=useState('3'),[comments,setComments]=useState('10')
  const [confirm,setConfirm]=useState(false),[checked,setChecked]=useState(false),[submitting,setSubmitting]=useState(false),[error,setError]=useState('')
  const n=Number(videos), c=Number(comments)
  const valid=keyword.trim().length>0&&Array.from(keyword.trim()).length<=200&&Number.isInteger(n)&&n>=1&&n<=20&&Number.isInteger(c)&&c>=1&&c<=50
  const calls=valid?1+2*n:0,budget=3*calls
  const run=useQuery<Run>(runId?'/runs/'+runId:null,2000)
  const busy=!!status?.busy || submitting || run.data?.status==='running'
  async function start() {
    if(!valid||!checked||busy||!status?.live_enabled||!status?.key_configured)return
    setSubmitting(true);setError('')
    try{
      const r=await api<{id:number}>('/runs/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({keyword:keyword.trim(),videos:n,comments:c,max_requests:budget,confirmed:true})})
      setRunId(r.id);setConfirm(false);onStatus()
    }catch(e){setError(e instanceof Error?e.message:'Không thể bắt đầu');setConfirm(false)}
    finally{setSubmitting(false)}
  }
  return <><PageTitle title="Thu thập dữ liệu" subtitle="Tìm kiếm TikTok bằng Monid SFT, kiểm tra chi phí $0 và lưu vào SQLite." action={<Button variant="outline" onClick={()=>go('bulk')}>Thu thập hàng loạt <ArrowRight/></Button>}/>
    <div className="grid grid-cols-1 xl:grid-cols-[1.2fr_1fr] gap-4">
      <Panel title="Cấu hình phiên mới" description="Không tải video, không dùng endpoint trả phí.">
        <form className="space-y-5" onSubmit={e=>{e.preventDefault();if(valid){setChecked(false);setConfirm(true)}}}>
          <div className="space-y-2"><Label htmlFor="keyword">Từ khóa</Label><Input id="keyword" value={keyword} maxLength={200} required onChange={e=>setKeyword(e.target.value)} placeholder="Ví dụ: kem chống nắng" className="h-10"/></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><div className="space-y-2"><Label htmlFor="videos">Số video (1–20)</Label><Input id="videos" type="number" min={1} max={20} required value={videos} onChange={e=>setVideos(e.target.value)}/></div><div className="space-y-2"><Label htmlFor="comments">Comments/video (1–50)</Label><Input id="comments" type="number" min={1} max={50} required value={comments} onChange={e=>setComments(e.target.value)}/></div></div>
          <div className="rounded-lg bg-muted p-4 grid grid-cols-2 gap-4 text-sm"><div><p className="text-xs text-muted-foreground">Comments tối đa</p><strong className="text-xl tabular-nums" data-testid="estimate-comments">{valid?num(n*c):'—'}</strong></div><div><p className="text-xs text-muted-foreground">Data calls tối đa</p><strong className="text-xl tabular-nums" data-testid="estimate-calls">{valid?calls:'—'}</strong></div><div><p className="text-xs text-muted-foreground">HTTP request budget</p><strong className="text-xl tabular-nums" data-testid="estimate-budget">{valid?budget:'—'}</strong></div><div><p className="text-xs text-muted-foreground">Giá yêu cầu</p><strong className="text-xl text-teal-700 dark:text-teal-400">$0.00</strong></div></div>
          {!status?.live_enabled && <p className="text-sm border rounded-lg p-3 text-muted-foreground"><ShieldCheck className="inline size-4 mr-1"/> Chế độ chỉ đọc. Bật server với --serve-live khi muốn thu thập thật.</p>}
          {status?.live_enabled && !status.key_configured && <Failure error="Monid API Key chưa được cấu hình trên máy chủ."/>}
          {error&&<Failure error={error}/>}
          <Button type="submit" size="lg" className="w-full" disabled={!valid||busy}><Plus/> Kiểm tra & xác nhận</Button>
        </form>
      </Panel>
      <Panel title="Tiến độ thu thập" description="Theo dõi số request và bản ghi thực tế">{run.error?<Failure error={run.error} retry={run.refresh}/>:run.data?<RunDetail run={run.data}/>:<Empty text="Chưa bắt đầu phiên trong giao diện này."/>}{status?.busy&&<p className="mt-3 text-xs text-amber-600">Một phiên đang chạy trên server.</p>}</Panel>
    </div>
    <Dialog open={confirm} onOpenChange={v=>{if(!submitting)setConfirm(v)}}><DialogContent><DialogHeader><DialogTitle>Xác nhận thu thập</DialogTitle><DialogDescription>Đây là thao tác gọi API thật khi chế độ live được bật.</DialogDescription></DialogHeader><div className="space-y-2 text-sm"><p>Từ khóa: <strong>{keyword}</strong></p><p>Tối đa {n} videos, {c} comments/video, {calls} data calls, {budget} HTTP requests.</p><p>Chỉ endpoint giá $0, dừng nếu chi phí không được xác minh. Quota workspace dùng chung.</p><div className="flex items-start gap-2 pt-2"><Checkbox id="confirm-budget" checked={checked} onCheckedChange={v=>setChecked(v===true)}/><Label htmlFor="confirm-budget" className="leading-normal">Tôi xác nhận ngân sách và cho phép gọi API.</Label></div>{!status?.live_enabled && <p className="text-muted-foreground text-xs">Live đang tắt; chỉ có thể xem cấu hình.</p>}</div><DialogFooter><Button variant="outline" onClick={()=>setConfirm(false)} disabled={submitting}>Hủy</Button><Button onClick={()=>void start()} disabled={!checked||busy||!status?.live_enabled||!status?.key_configured}>Bắt đầu thu thập</Button></DialogFooter></DialogContent></Dialog>
  </>
}
function SettingsScreen({ status, error, refresh }: { status?: Status; error?: string; refresh:()=>void }) {
  const d=useQuery<Dashboard>('/dashboard')
  return <><PageTitle title="Cài đặt" subtitle="Trạng thái hệ thống và giới hạn của Monid Free." action={<Button variant="outline" onClick={refresh}><RefreshCw/> Kiểm tra lại</Button>}/>
    {error?<Failure error={error} retry={refresh}/>:!status?<Loading/>:<div className="grid grid-cols-1 lg:grid-cols-2 gap-4"><Panel title="Kết nối hệ thống"><dl className="space-y-4 text-sm">{[['Backend',status.online?'Đang hoạt động':'Offline'],['Database',status.database+' · schema '+status.schema_version],['Provider',status.provider],['API key',status.key_configured?'Đã cấu hình (server-side)':'Chưa cấu hình'],['Live',status.live_enabled?'Đã bật':'Chỉ đọc'],['Phạm vi',['localhost','127.0.0.1'].includes(location.hostname)?'Localhost · không đăng nhập':'Mạng riêng · không đăng nhập']].map(([k,v])=><div key={k} className="flex justify-between gap-3 border-b pb-3 last:border-b-0"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium text-right">{v}</dd></div>)}</dl></Panel><Panel title="Free tier" description="Giới hạn từ contract Monid đã kiểm tra trước đó."><dl className="space-y-3 text-sm"><div className="flex justify-between"><dt>Video / Search</dt><dd>20</dd></div><div className="flex justify-between"><dt>Comments / video</dt><dd>50</dd></div><div className="flex justify-between"><dt>Data calls / giờ</dt><dd>50</dd></div><div className="flex justify-between"><dt>Social calls / ngày</dt><dd>200</dd></div><div className="flex justify-between"><dt>Data calls đã ghi cục bộ hôm nay (UTC)</dt><dd>{num(d.data?.stats.local_data_calls_today)}</dd></div><div className="flex justify-between"><dt>Phân trang Monid</dt><dd>Không hỗ trợ</dd></div><div className="flex justify-between"><dt>Nội dung replies</dt><dd>Không hỗ trợ</dd></div></dl><p className="mt-4 text-xs text-muted-foreground">Quota Monid dùng chung toàn workspace. Số lượt trên chỉ tính trong SQLite, không phải quota còn lại thực tế.</p></Panel></div>}
  </>
}
function VideoSheet({ id, close }: { id:string|null;close:()=>void }) {
  const v=useQuery<Video>(id?'/videos/'+encodeURIComponent(id):null)
  const [page,setPage]=useState(1)
  const c=useQuery<Page<Comment>>(id?'/videos/'+encodeURIComponent(id)+'/comments'+query({page,limit:10}):null)
  const thumb=v.data?.thumbnail_url
  const safeThumb=thumb?.startsWith('https://')?thumb:null
  const videoUrl=v.data?tiktok(v.data):null
  return <Sheet open={!!id} onOpenChange={open=>{if(!open)close()}}>
    <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-[920px] gap-0 overflow-hidden">
      <SheetHeader className="shrink-0 border-b px-5 py-4 pr-14 sm:px-7">
        <SheetTitle className="text-lg">Chi tiết video</SheetTitle>
        <SheetDescription className="break-all">{id}</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-7 space-y-6" data-testid="video-detail-body">
        {v.error?<Failure error={v.error} retry={v.refresh}/>:!v.data?<Loading/>:<>
          <div className="text-sm break-words">
            <VideoLabel video={v.data} large/>
            <p className="mt-4 whitespace-pre-wrap leading-relaxed">{v.data.caption}</p>
            <p className="mt-2 text-muted-foreground">{date(v.data.posted_at)} · {num(v.data.duration_seconds)} giây</p>
            <div className="flex gap-2 flex-wrap mt-4">
              {videoUrl?<Button asChild variant="outline"><a href={videoUrl} target="_blank" rel="noopener noreferrer">Mở TikTok <ArrowUpRight/></a></Button>:<Button variant="outline" disabled>Chưa có link TikTok hợp lệ</Button>}
              {safeThumb&&<Button variant="outline" asChild><a href={safeThumb} target="_blank" rel="noopener noreferrer">Mở thumbnail <ArrowUpRight/></a></Button>}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[['Views',v.data.views],['Likes',v.data.likes],['Comments',v.data.comment_count],['Shares',v.data.shares]].map(([label,value])=><div key={String(label)} className="border rounded-lg p-4 min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl sm:text-2xl font-semibold tabular-nums break-all">{num(value as number|null)}</p></div>)}
          </div>
          {v.data.hashtags&&<p className="text-sm text-muted-foreground break-words">{v.data.hashtags}</p>}
          <div className="flex flex-wrap gap-2 items-center justify-between border-t pt-4"><h3 className="text-base font-semibold">Bình luận đã lưu ({num(v.data.stored_comments)})</h3><Button variant="ghost" onClick={()=>{close();go('comments',query({video_id:id!}))}}>Xem tất cả <ArrowRight/></Button></div>
          {c.error?<Failure error={c.error} retry={c.refresh}/>:!c.data?<Loading/>:<>
            <div className="hidden sm:block"><CommentsTable items={c.data.items}/></div>
            <div className="sm:hidden divide-y" data-testid="mobile-comment-list">
              {!c.data.items.length?<Empty/>:c.data.items.map(item=><article key={item.id} className="py-3 first:pt-0 min-w-0">
                <CommentAuthor comment={item}/>
                <p className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed">{item.text ?? '—'}</p>
                <CommentSource comment={item}/>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>{num(item.likes)} likes</span><span>{num(item.reply_count)} replies</span><span>{date(item.posted_at)}</span></div>
              </article>)}
            </div>
            <Pager page={page} total={c.data.total} limit={10} setPage={setPage}/>
          </>}
        </>}
      </div>
    </SheetContent>
  </Sheet>
}
function RunSheet({id,close}:{id:number|null;close:()=>void}){
  const data=useQuery<Run>(id?'/runs/'+id:null,2000)
  return <Sheet open={id!==null} onOpenChange={v=>{if(!v)close()}}><SheetContent className="w-full sm:max-w-lg overflow-y-auto"><SheetHeader><SheetTitle>Chi tiết phiên #{id}</SheetTitle><SheetDescription>{data.data?.keyword||'Lịch sử thu thập'}</SheetDescription></SheetHeader><div className="px-5 pb-5">{data.error?<Failure error={data.error} retry={data.refresh}/>:!data.data?<Loading/>:<RunDetail run={data.data}/>}</div></SheetContent></Sheet>
}
export default function App(){
  const [screen,setScreen]=useState<Screen>(currentScreen),[routeKey,setRouteKey]=useState(location.hash),[mobile,setMobile]=useState(false)
  const [dark,setDark]=useState(()=>localStorage.getItem('tc-theme')==='dark')
  const [videoId,setVideoId]=useState<string|null>(null),[runId,setRunId]=useState<number|null>(null),[activeRun,setActiveRun]=useState<number|null>(null)
  const status=useQuery<Status>('/status',2000)
  useEffect(()=>{const handler=()=>{setScreen(currentScreen());setRouteKey(location.hash);setMobile(false)};window.addEventListener('hashchange',handler);return()=>window.removeEventListener('hashchange',handler)},[])
  useEffect(()=>{document.documentElement.classList.toggle('dark',dark);localStorage.setItem('tc-theme',dark?'dark':'light')},[dark])
  const navigation=(onClose?:()=>void)=><nav aria-label="Điều hướng chính" className="flex flex-col gap-1">{nav.map(n=><Button key={n.id} variant="ghost" aria-current={screen===n.id?'page':undefined} className={'justify-start h-10 gap-3 px-3 '+(screen===n.id?'bg-teal-500/10 text-teal-700 dark:text-teal-300 font-semibold':'text-muted-foreground')} onClick={()=>{go(n.id);onClose?.()}}><n.icon className="size-4"/>{n.name}</Button>)}</nav>
  return <div className="min-h-screen flex bg-background">
    <aside className="hidden lg:flex flex-col w-[228px] shrink-0 border-r bg-card sticky top-0 h-screen p-4"><div className="flex gap-3 items-center mb-9 px-1"><span className="size-9 rounded-xl bg-teal-700 text-white flex items-center justify-center"><Database className="size-5"/></span><div><p className="font-semibold tracking-tight">TikTok Collector</p><p className="text-[11px] text-muted-foreground">Local workspace</p></div></div><p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-3 px-3">Workspace</p>{navigation()}<div className="mt-auto rounded-lg border p-3 text-xs text-muted-foreground"><p className="flex gap-2 font-medium text-foreground mb-2"><ShieldCheck className="size-4 text-teal-600"/> Monid Free</p><p>SQLite · dữ liệu cục bộ</p><p className="mt-1">Không dùng API trả phí</p></div></aside>
    <div className="flex-1 min-w-0"><header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b bg-background/95 px-4 lg:px-7"><div className="flex items-center gap-2 min-w-0"><Button variant="ghost" size="icon" className="lg:hidden" aria-label="Mở menu" onClick={()=>setMobile(true)}><Menu/></Button><span className="text-sm font-medium truncate">{nav.find(n=>n.id===screen)?.name}</span></div><div className="flex items-center gap-2"><Badge variant="outline" className="gap-1.5 whitespace-nowrap"><span className={'size-1.5 rounded-full '+(status.data?.online?'bg-teal-500':'bg-muted-foreground')}/>{status.data?.online?'SQLite online':'Đang kết nối'}</Badge><Button variant="ghost" size="icon" aria-label={dark?'Chế độ sáng':'Chế độ tối'} onClick={()=>setDark(!dark)}>{dark?<Sun/>:<Moon/>}</Button></div></header>
    <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      {screen==='dashboard'&&<DashboardScreen openVideo={setVideoId} openRun={setRunId}/>}
      {screen==='bulk'&&<BulkScreen status={status.data} onStatus={status.refresh}/>}
      {screen==='collector'&&<CollectorScreen status={status.data} onStatus={status.refresh} runId={activeRun} setRunId={setActiveRun}/>}
      {screen==='videos'&&<VideosScreen key={routeKey} openVideo={setVideoId}/>}
      {screen==='comments'&&<CommentsScreen key={routeKey} openVideo={setVideoId}/>}
      {screen==='keywords'&&<KeywordsScreen/>}{screen==='runs'&&<RunsScreen openRun={setRunId}/>}
      {screen==='settings'&&<SettingsScreen status={status.data} error={status.error} refresh={status.refresh}/>}
      <footer className="mt-10 border-t pt-4 text-xs text-muted-foreground flex flex-wrap justify-between gap-2"><span>Rust · React · SQLite</span><span>Local development · Monid SFT</span></footer>
    </main></div>
    <Sheet open={mobile} onOpenChange={setMobile}><SheetContent side="left" className="w-[265px]"><SheetHeader><SheetTitle>TikTok Collector</SheetTitle><SheetDescription>Local workspace</SheetDescription></SheetHeader><div className="px-3">{navigation(()=>setMobile(false))}</div></SheetContent></Sheet>
    {videoId!==null&&<VideoSheet key={videoId} id={videoId} close={()=>setVideoId(null)}/>}
    {runId!==null&&<RunSheet key={runId} id={runId} close={()=>setRunId(null)}/>}
  </div>
}
