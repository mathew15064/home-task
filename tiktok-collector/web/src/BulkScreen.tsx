import { useState } from 'react'
import { Layers, Pause, Play, ShieldCheck, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { api, date, money, num, useQuery, type Status } from '@/lib/api'

type Job = {
  id:number; tags:string; target:number; comment_limit:number; detail_limit:number
  status:'ready'|'running'|'paused'|'completed'|'shortfall'|'failed'; pause_requested:number
  inflight:string|null; reason:string|null; duplicate_count:number; rejected_count:number
  created_at:number; updated_at:number; video_count:number; comments_processed:number
  stored_comments:number; queries_done:number; queries_total:number; data_calls:number
  http_requests:number; verified_calls:number; cost_usd_micros:number|null
  groups?:{tag:string;videos:number;target:number|null;matched:number}[]; queries?:{query:string;done:number}[]
}
type Jobs = {items:Job[];quota_remaining:number}
const labels:Record<Job['status'],string>={ready:'Sẵn sàng',running:'Đang chạy',paused:'Tạm dừng',completed:'Đạt mục tiêu',shortfall:'Thiếu video phù hợp',failed:'Thất bại'}
const initialTags='#gocmechon #mevabe #dochoithongminh #sanphamgiadung'
const initialQueries='góc mẹ chọn\nđồ dùng mẹ và bé\nđồ chơi giáo dục cho bé\nđồ gia dụng tiện ích'
const textareaClass='min-h-20 w-full rounded-md border bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring'
const integers=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max
function ErrorMessage({error}:{error:string}){return <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive break-words">{error}</p>}
function JobStatus({job}:{job:Job}){return <Badge variant="outline" className={job.status==='completed'?'text-teal-700 dark:text-teal-300':job.status==='failed'?'text-destructive':'text-muted-foreground'}>{labels[job.status]}</Badge>}
function Stat({label,value}:{label:string;value:string|number}){return <div className="min-w-0 rounded-lg border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-semibold text-lg tabular-nums break-words">{value}</p></div>}

export default function BulkScreen({status,onStatus}:{status:Status|undefined;onStatus:()=>void}){
  const [tags,setTags]=useState(initialTags),[extra,setExtra]=useState(initialQueries)
  const [targets,setTargets]=useState<Record<string,string>>({}),[comments,setComments]=useState('20'),[details,setDetails]=useState('10')
  const [selected,setSelected]=useState<number|null>(null),[dialog,setDialog]=useState<'start'|'resume'|null>(null)
  const [confirmed,setConfirmed]=useState(false),[sending,setSending]=useState(false),[error,setError]=useState('')
  const list=useQuery<Jobs>('/bulk/jobs',2000)
  const id=selected??list.data?.items[0]?.id??null
  const detail=useQuery<Job>(id!==null?'/bulk/jobs/'+id:null,2000)
  const job=detail.data
  const rawTags=tags.trim().split(/[\s,]+/).filter(Boolean)
  const hashtags=[...new Set(rawTags.map(s=>'#'+s.replace(/^#/,'').toLowerCase()))]
  const rawExtra=extra.split('\n').map(s=>s.trim()).filter(Boolean)
  const extraQueries=rawExtra.filter((s,i,a)=>!hashtags.includes(s.toLowerCase())&&a.findIndex(v=>v.toLowerCase()===s.toLowerCase())===i)
  const tagTargets=Object.fromEntries(hashtags.map(tag=>[tag,Number(targets[tag]??'25')]))
  const n=Object.values(tagTargets).reduce((sum,value)=>sum+value,0),c=Number(comments),d=Number(details)
  const valid=rawTags.length>=1&&rawTags.length<=4&&hashtags.every(s=>/^#[a-z0-9_]{1,80}$/.test(s))&&rawExtra.length<=8&&extraQueries.every(s=>Array.from(s).length<=200)&&hashtags.every(tag=>integers(tagTargets[tag],1,100))&&comments!==''&&details!==''&&integers(n,1,100)&&integers(c,0,50)&&integers(d,0,20)
  const total=valid?hashtags.length+extraQueries.length+(c>0?n:0)+Math.min(n,d):0
  const enabled=!!status?.live_enabled&&!!status.key_configured
  const busy=!!status?.busy||sending||job?.status==='running'
  const remaining=list.data?.quota_remaining
  const canStart=valid&&enabled&&!busy&&remaining!==undefined&&remaining>0
  const canResume=!!job&&['ready','paused'].includes(job.status)&&enabled&&!busy&&remaining!==undefined&&remaining>0
  function openDialog(mode:'start'|'resume'){setConfirmed(false);setDialog(mode);setError('')}
  async function submit(){
    if(!confirmed||sending||!dialog||(dialog==='start'?!canStart:!canResume))return
    setSending(true);setError('')
    try{
      const path=dialog==='start'?'/bulk/jobs':'/bulk/jobs/'+job!.id+'/resume'
      const body=dialog==='start'?{hashtags,extra_queries:extraQueries,target:n,tag_targets:tagTargets,comments:c,detail_limit:d,confirmed:true}:{confirmed:true}
      const result=await api<{id:number}>(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      setSelected(result.id);setDialog(null);list.refresh();detail.refresh();onStatus()
    }catch(e){setDialog(null);setError(e instanceof Error?e.message:'Không thể bắt đầu chiến dịch. Kiểm tra lịch sử trước khi thử lại.');list.refresh();detail.refresh();onStatus()}
    finally{setSending(false)}
  }
  async function pause(){
    if(!job||job.status!=='running'||job.pause_requested||sending)return
    setSending(true);setError('')
    try{await api('/bulk/jobs/'+job.id+'/pause',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirmed:true})});list.refresh();detail.refresh()}
    catch(e){setError(e instanceof Error?e.message:'Không thể tạm dừng')}
    finally{setSending(false)}
  }
  return <>
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-700 dark:text-teal-400 mb-2">TikTok / Workspace</p><h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Thu thập hàng loạt</h1><p className="mt-1.5 text-sm text-muted-foreground">Tối đa 100 video khác nhau, phân bổ theo chỉ tiêu từng hashtag và lưu tiến độ vào SQLite.</p></div><Button variant="outline" onClick={()=>{list.refresh();detail.refresh();onStatus()}}><RefreshCw/> Làm mới</Button></div>
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_1fr] gap-4">
      <Card className="min-w-0 shadow-none"><CardHeader><CardTitle className="flex items-center gap-2"><Layers className="size-4"/> Chiến dịch mới</CardTitle><CardDescription>Search một trang mỗi truy vấn; không phân trang giả.</CardDescription></CardHeader><CardContent>
        <form className="space-y-4" onSubmit={e=>{e.preventDefault();if(canStart)openDialog('start')}}>
          <div className="space-y-2"><Label htmlFor="bulk-tags">Hashtags (1–4)</Label><textarea id="bulk-tags" className={textareaClass} value={tags} onChange={e=>setTags(e.target.value)} disabled={sending}/><p className="text-xs text-muted-foreground">Chữ cái ASCII, số và dấu gạch dưới. Video phải chứa chính xác ít nhất một hashtag.</p></div>
          <div className="space-y-2"><Label htmlFor="bulk-queries">Truy vấn mở rộng (tối đa 8, mỗi dòng một truy vấn)</Label><textarea id="bulk-queries" rows={4} className={textareaClass} value={extra} onChange={e=>setExtra(e.target.value)} disabled={sending}/></div>
          <div className="space-y-2 rounded-lg border p-3"><div className="flex justify-between items-center gap-2"><h3 className="text-sm font-medium">Mục tiêu theo hashtag</h3><strong data-testid="bulk-target-total" className="tabular-nums">{n}/100</strong></div>
            {hashtags.map((tag,i)=><div key={tag} className="flex items-center justify-between gap-2"><Label className="break-all min-w-0" htmlFor={'bulk-group-'+i}>{tag}</Label><Input className="w-24 shrink-0" id={'bulk-group-'+i} type="number" min={1} max={100} value={targets[tag]??'25'} onChange={e=>setTargets(old=>({...old,[tag]:e.target.value}))}/></div>)}
            <p className="text-xs text-muted-foreground">Tổng tối đa 100. Một ID chỉ được tính cho một nhóm; không lấy dư nhóm đã đủ.</p>
            {n>100&&<p className="text-xs text-destructive">Tổng mục tiêu vượt 100 video.</p>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-2"><Label htmlFor="bulk-comments">Comments/video</Label><Input id="bulk-comments" type="number" min={0} max={50} value={comments} onChange={e=>setComments(e.target.value)}/></div>
            <div className="space-y-2"><Label htmlFor="bulk-details">Detail tối đa</Label><Input id="bulk-details" type="number" min={0} max={20} value={details} onChange={e=>setDetails(e.target.value)}/></div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Data calls tối đa toàn chiến dịch" value={valid?num(total):'—'}/>
            <Stat label="HTTP requests tối đa" value={valid?num(total*3):'—'}/>
            <Stat label="Quota cục bộ khả dụng" value={remaining===undefined?'—':remaining+'/40'}/>
            <Stat label="Giá yêu cầu" value="$0.00"/>
          </div>
          <p className="text-xs text-muted-foreground"><ShieldCheck className="inline size-4 mr-1"/> Tối đa 40 data calls/batch và trong 60 phút gần nhất, 200/ngày UTC từ Collector. Quota toàn workspace Monid có thể thấp hơn. Tự dừng, không tự retry. Detail chỉ khi thiếu dữ liệu, comments bằng 0 nếu chỉ cần metadata.</p>
          {!enabled&&<p className="text-sm text-muted-foreground">Live chưa bật hoặc API key chưa cấu hình.</p>}
          {remaining===0&&<p className="text-sm text-amber-600 dark:text-amber-400">Đã hết quota cục bộ; tiếp tục thủ công khi khả dụng.</p>}
          {error&&<ErrorMessage error={error}/>}
          <Button type="submit" className="w-full" disabled={!canStart}><Play/> Kiểm tra & xác nhận chiến dịch</Button>
        </form>
      </CardContent></Card>
      <Card className="min-w-0 shadow-none"><CardHeader><CardTitle>Tiến độ chiến dịch</CardTitle><CardDescription>Checkpoint thực tế từ SQLite, kể cả khi đóng trình duyệt.</CardDescription></CardHeader><CardContent className="space-y-4">
        {detail.error?<ErrorMessage error={detail.error}/>:!job?<p className="text-sm text-muted-foreground py-8 text-center">{detail.loading?'Đang tải…':'Chưa có chiến dịch được chọn.'}</p>:<>
          <div className="flex flex-wrap gap-2 justify-between items-center"><span className="font-semibold">Chiến dịch #{job.id}</span><JobStatus job={job}/></div>
          <div><div className="flex justify-between text-sm mb-2"><span>Video duy nhất</span><strong data-testid="bulk-progress">{job.video_count}/{job.target}</strong></div><Progress value={100*job.video_count/job.target}/><p className="text-xs text-muted-foreground mt-2">Đã xử lý comments: {job.comments_processed}/{job.video_count} video (bao gồm bỏ qua hợp lệ).</p></div>
          <div className="grid grid-cols-2 gap-2"><Stat label="Bình luận trong DB" value={num(job.stored_comments)}/><Stat label="Search đã xử lý" value={job.queries_done+'/'+job.queries_total}/><Stat label="Data calls" value={num(job.data_calls)}/><Stat label="Chi phí đã xác minh" value={money(job.cost_usd_micros)}/><Stat label="Trùng giữa truy vấn" value={num(job.duplicate_count)}/><Stat label="Không khớp hashtag" value={num(job.rejected_count)}/></div>
          <div className="space-y-3"><h3 className="font-medium text-sm">Phân bố hashtag</h3>{job.groups?.map(g=><div key={g.tag} className="space-y-1 border-b pb-2"><div className="flex justify-between gap-2 text-sm"><span className="break-all">{g.tag}</span><strong data-testid={'group-progress-'+g.tag.slice(1)} className="whitespace-nowrap">{g.videos}{g.target!=null?'/'+g.target:''}</strong></div>{g.target!=null&&<><Progress value={100*g.videos/g.target}/><p className="text-xs text-muted-foreground">Khớp hashtag: {g.matched} · còn thiếu {Math.max(0,g.target-g.videos)}</p></>}</div>)}
            <p className="text-xs text-muted-foreground">{job.groups?.some(g=>g.target!=null)?'Mỗi video chỉ tính vào một chỉ tiêu. Có thể thiếu video nếu hết truy vấn phù hợp.':'Chiến dịch cũ: số khớp hashtag có thể giao nhau; chưa đặt chỉ tiêu riêng.'}</p></div>
          <div className="text-sm space-y-1"><p>HTTP requests: {num(job.http_requests)} · Calls $0: {num(job.verified_calls)}</p>{job.inflight&&<p className="break-all text-muted-foreground">Đang xử lý: {job.inflight}</p>}{job.reason&&<p role="status" className="rounded-lg bg-muted p-3 break-words">{job.reason}</p>}</div>
          {job.status==='running'&&<Button variant="outline" className="w-full" disabled={sending||!!job.pause_requested} onClick={()=>void pause()}><Pause/> {job.pause_requested?'Đang dừng sau lượt hiện tại':'Tạm dừng sau lượt hiện tại'}</Button>}
          {['ready','paused'].includes(job.status)&&<Button className="w-full" disabled={!canResume} onClick={()=>openDialog('resume')}><Play/> Tiếp tục chiến dịch</Button>}
          {job.status==='failed'&&<p className="text-xs text-destructive">Không tự chạy lại request lỗi hoặc chưa xác minh billing. Dữ liệu đã checkpoint vẫn được giữ.</p>}
          {job.queries&&<details className="text-sm"><summary className="cursor-pointer font-medium">Danh sách truy vấn ({job.queries_done}/{job.queries_total})</summary><div className="mt-2 divide-y">{job.queries.map(q=><div className="py-2 flex justify-between gap-2" key={q.query}><span className="break-all">{q.query}</span><Badge variant="outline">{q.done?'Đã chạy':'Chưa chạy'}</Badge></div>)}</div></details>}
        </>}
      </CardContent></Card>
    </div>
    <Card className="mt-4 shadow-none"><CardHeader><CardTitle>Lịch sử chiến dịch</CardTitle><CardDescription>Chọn chiến dịch để xem hoặc tiếp tục thủ công.</CardDescription></CardHeader><CardContent className="space-y-2">
      {list.error?<ErrorMessage error={list.error}/>:!list.data?<p className="text-sm text-muted-foreground">Đang tải…</p>:!list.data.items.length?<p className="text-sm text-muted-foreground">Chưa có chiến dịch.</p>:list.data.items.map(item=><button key={item.id} type="button" onClick={()=>setSelected(item.id)} className={'w-full flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-left hover:bg-muted/50 '+(item.id===id?'border-teal-600':'')}><div className="min-w-0"><p className="text-sm font-medium break-words">#{item.id} · {item.tags}</p><p className="text-xs text-muted-foreground">{date(item.created_at)} · {item.video_count}/{item.target} video</p></div><JobStatus job={item}/></button>)}
    </CardContent></Card>
    <Dialog open={dialog!==null} onOpenChange={open=>{if(!open&&!sending)setDialog(null)}}><DialogContent><DialogHeader><DialogTitle>{dialog==='resume'?'Xác nhận tiếp tục chiến dịch':'Xác nhận chiến dịch mới'}</DialogTitle><DialogDescription>Thao tác này cho phép gọi Monid thật trong giới hạn bên dưới.</DialogDescription></DialogHeader>
      <div className="space-y-3 text-sm">{dialog==='start'?<><div className="space-y-1">{hashtags.map(tag=><p key={tag} className="break-all">{tag}: <strong>{tagTargets[tag]} video</strong></p>)}</div><p>Tối đa {n} video, {c} comments/video, {total} data calls toàn chiến dịch, {total*3} HTTP requests.</p></>:<p>Chiến dịch #{job?.id}: tiếp tục phần chưa hoàn tất, không tự chạy lại lượt lỗi.</p>}<p>Batch này tối đa {Math.min(40,remaining??0)} data calls; chỉ endpoint giá $0. Dừng khi quota hoặc billing không đạt yêu cầu.</p><div className="flex items-start gap-2"><Checkbox id="bulk-confirm" checked={confirmed} onCheckedChange={v=>setConfirmed(v===true)}/><Label htmlFor="bulk-confirm" className="leading-normal">Tôi xác nhận ngân sách và cho phép gọi API.</Label></div></div>
      <DialogFooter><Button variant="outline" disabled={sending} onClick={()=>setDialog(null)}>Hủy</Button><Button disabled={!confirmed||sending||(dialog==='start'?!canStart:!canResume)} onClick={()=>void submit()}>{dialog==='resume'?'Tiếp tục batch':'Bắt đầu Bulk Collection'}</Button></DialogFooter>
    </DialogContent></Dialog>
  </>
}
