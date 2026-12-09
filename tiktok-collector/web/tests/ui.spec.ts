import { test, expect, type Page } from '@playwright/test'
const base = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:8787'
const expectLive = process.env.PLAYWRIGHT_EXPECT_LIVE === '1'
const errors = new WeakMap<Page,string[]>()
test.beforeEach(async ({page})=>{
  const list:string[]=[]
  errors.set(page,list)
  page.on('pageerror',e=>list.push(e.message))
  page.on('console',m=>{if(m.type()==='error')list.push(m.text())})
  await page.route('**/*',route=>{
    if (route.request().method()==='POST') {
      list.push('Unexpected live collection request blocked')
      return route.abort()
    }
    return route.request().url().startsWith(base+'/') ? route.continue() : route.abort()
  })
})
test.afterEach(async ({page})=>{expect(errors.get(page)).toEqual([])})
const menu=(page:Page,name:string)=>page.getByRole('navigation',{name:'Điều hướng chính'}).getByRole('button',{name,exact:true})
const ready=async(page:Page)=>{await expect(page.getByText('SQLite online',{exact:true})).toBeVisible()}

test('dashboard: genuine SQLite data and responsive chart',async({page,request})=>{
  const d=await (await request.get('/api/dashboard')).json()
  expect(d.stats.videos).toBeGreaterThan(0)
  expect(d.stats.comments).toBeGreaterThan(0)
  await page.goto('/')
  await ready(page)
  await expect(page.getByRole('heading',{name:'Tổng quan',exact:true})).toBeVisible()
  await expect(page.getByText('Video nổi bật',{exact:true})).toBeVisible()
  await expect(page.getByTestId('views-chart').locator('svg').first()).toBeVisible()
  await expect(page.getByText('Tổng lượt xem: '+d.stats.views.toLocaleString('vi-VN'))).toBeVisible()
  await expect(page.getByText(d.top_videos[0].caption,{exact:true})).toBeVisible()
  await page.screenshot({path:'test-results/dashboard-desktop.png',fullPage:true})
})

test('video search, filters, detail sheet and saved comments',async({page,request})=>{
  const d=await (await request.get('/api/videos?limit=10')).json()
  await page.goto('/#videos')
  await expect(page.getByRole('heading',{name:'Videos',exact:true})).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(d.items.length+1)
  await page.getByRole('textbox',{name:'Tìm video hoặc tác giả'}).fill('not-a-real-match-xyz')
  await expect(page.getByText('Không có dữ liệu phù hợp.')).toBeVisible()
  await page.getByRole('textbox',{name:'Tìm video hoặc tác giả'}).fill(d.items[0].id)
  await expect(page.getByRole('row')).toHaveCount(2)
  await page.getByRole('button',{name:'Chi tiết',exact:true}).click()
  const sheet=page.getByRole('dialog')
  await expect(sheet.getByRole('heading',{name:'Chi tiết video'})).toBeVisible()
  await expect(sheet.getByText('Bình luận đã lưu ('+d.items[0].stored_comments+')')).toBeVisible()
  await expect(sheet.getByRole('link',{name:'Mở TikTok'})).toHaveAttribute('href',d.items[0].url)
  await sheet.getByRole('button',{name:'Xem tất cả'}).click()
  await expect(page.getByRole('heading',{name:'Bình luận',exact:true})).toBeVisible()
  await expect(page.getByRole('textbox',{name:'Video ID'})).toHaveValue(d.items[0].id)
  await expect(page.getByText(d.items[0].stored_comments+' kết quả · Trang 1/'+Math.max(1,Math.ceil(d.items[0].stored_comments/10)))).toBeVisible()
})

test('comments pagination, search and sort from SQLite',async({page,request})=>{
  const all=await (await request.get('/api/comments?limit=10&page=1')).json()
  const next=await (await request.get('/api/comments?limit=10&page=2')).json()
  await page.goto('/#comments')
  await expect(page.getByRole('heading',{name:'Bình luận',exact:true})).toBeVisible()
  await expect(page.getByText(all.total+' kết quả · Trang 1/'+Math.ceil(all.total/10))).toBeVisible()
  await page.getByRole('button',{name:'Trang sau'}).click()
  await expect(page.getByText(all.total+' kết quả · Trang 2/'+Math.ceil(all.total/10))).toBeVisible()
  await expect(page.getByText(next.items[0].text,{exact:true}).first()).toBeVisible()
  await page.getByRole('combobox',{name:'Sắp xếp bình luận'}).click()
  await page.getByRole('option',{name:'Lượt thích'}).click()
  await expect(page.getByText(all.total+' kết quả · Trang 1/'+Math.ceil(all.total/10))).toBeVisible()
  await page.getByRole('textbox',{name:'Tìm nội dung bình luận'}).fill('no-match-zxyz')
  await expect(page.getByText('Không có dữ liệu phù hợp.')).toBeVisible()
})

test('keywords link to filtered videos, history and settings',async({page,request})=>{
  const k=await (await request.get('/api/keywords')).json()
  const r=await (await request.get('/api/runs?limit=10')).json()
  await page.goto('/#keywords')
  await expect(page.getByRole('heading',{name:'Từ khóa',exact:true})).toBeVisible()
  await expect(page.getByRole('cell',{name:k.items[0].keyword,exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Xem videos'}).first().click()
  await expect(page.getByRole('heading',{name:'Videos',exact:true})).toBeVisible()
  await expect(page.getByRole('combobox',{name:'Lọc từ khóa'})).toContainText(k.items[0].keyword)
  await menu(page,'Lịch sử').click()
  await expect(page.getByRole('heading',{name:'Lịch sử thu thập'})).toBeVisible()
  await page.getByRole('button',{name:'Xem phiên '+r.items[0].id}).click()
  const sheet=page.getByRole('dialog')
  await expect(sheet.getByRole('heading',{name:'Chi tiết phiên #'+r.items[0].id})).toBeVisible()
  await expect(sheet.getByText(r.items[0].http_attempts+'/'+r.items[0].request_budget,{exact:true})).toBeVisible()
  await expect(sheet.getByText('$0.00',{exact:true})).toBeVisible()
  await page.keyboard.press('Escape')
  await menu(page,'Cài đặt').click()
  await expect(page.getByRole('heading',{name:'Cài đặt',exact:true})).toBeVisible()
  await expect(page.getByText('Đã cấu hình (server-side)',{exact:true})).toBeVisible()
  await expect(page.getByText(expectLive?'Đã bật':'Chỉ đọc',{exact:true})).toBeVisible()
})

test('collector form calculates limits and cannot run in read-only mode',async({page,request})=>{
  const s=await (await request.get('/api/status')).json()
  await page.route('**/api/status',route=>route.fulfill({json:{...s,live_enabled:false,busy:false}}))
  await page.goto('/#collector')
  await ready(page)
  await page.getByLabel('Số video (1–20)').fill('20')
  await page.getByLabel('Comments/video (1–50)').fill('50')
  await expect(page.getByTestId('estimate-comments')).toHaveText('1.000')
  await expect(page.getByTestId('estimate-calls')).toHaveText('41')
  await expect(page.getByTestId('estimate-budget')).toHaveText('123')
  await page.getByLabel('Số video (1–20)').fill('21')
  await expect(page.getByRole('button',{name:'Kiểm tra & xác nhận'})).toBeDisabled()
  await page.getByLabel('Số video (1–20)').fill('3')
  await page.getByLabel('Comments/video (1–50)').fill('10')
  await page.getByRole('button',{name:'Kiểm tra & xác nhận'}).click()
  const dialog=page.getByRole('dialog')
  await expect(dialog.getByRole('heading',{name:'Xác nhận thu thập'})).toBeVisible()
  await expect(dialog.getByText('Tối đa 3 videos, 10 comments/video, 7 data calls, 21 HTTP requests.')).toBeVisible()
  await dialog.getByRole('checkbox').check()
  await expect(dialog.getByRole('button',{name:'Bắt đầu thu thập'})).toBeDisabled()
  await dialog.getByRole('button',{name:'Hủy'}).click()
  await expect(dialog).not.toBeVisible()
  await page.screenshot({path:'test-results/collector-desktop.png',fullPage:true})
})

test('collector confirmation and progress UI with intercepted mock response only',async({page,request})=>{
  const s=await (await request.get('/api/status')).json()
  const r=(await (await (await request.get('/api/runs?limit=1')).json()).items)[0]
  let posts=0, reads=0
  expect(s.live_enabled).toBe(expectLive)
  if (!expectLive) await page.route('**/api/status',route=>route.fulfill({json:{...s,live_enabled:true,busy:false}}))
  await page.route('**/api/runs/start',route=>{
    posts++
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({keyword:'kem chống nắng',videos:3,comments:10,max_requests:21,confirmed:true})
    return route.fulfill({status:202,json:{id:9999,status:'running'}})
  })
  await page.route('**/api/runs/9999',route=>{
    reads++
    return route.fulfill({json:{...r,id:9999,keyword:'kem chống nắng',source:'monid_sft',request_budget:21,video_limit:3,comment_limit:10,status:reads===1?'running':'completed_scope',http_attempts:reads===1?3:21,data_attempts:reads===1?1:7,verified_zero_calls:reads===1?1:7,cost_usd_micros:0,videos_collected:3,comments_collected:reads===1?0:30}})
  })
  await page.goto('/#collector')
  await ready(page)
  await page.getByRole('button',{name:'Kiểm tra & xác nhận'}).click()
  const dialog=page.getByRole('dialog')
  const submit=dialog.getByRole('button',{name:'Bắt đầu thu thập'})
  await expect(submit).toBeDisabled()
  await dialog.getByRole('checkbox').check()
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(page.getByText('3/21',{exact:true})).toBeVisible()
  await expect(page.getByText('21/21',{exact:true})).toBeVisible({timeout:10000})
  await expect(page.getByText('Hoàn thành',{exact:true})).toBeVisible()
  expect(posts).toBe(1)
})

test('mobile navigation, dialog, theme persistence and no horizontal overflow',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('/')
  await ready(page)
  await expect(page.getByRole('heading',{name:'Tổng quan',exact:true})).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await page.getByRole('button',{name:'Chế độ tối'}).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.screenshot({path:'test-results/dashboard-mobile-dark.png',fullPage:true})
  await page.getByRole('button',{name:'Mở menu'}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Videos',exact:true}).click()
  await expect(page.getByRole('heading',{name:'Videos',exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Chi tiết',exact:true}).first()).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await page.getByRole('button',{name:'Chi tiết',exact:true}).first().click()
  await expect(page.getByRole('dialog').getByRole('heading',{name:'Chi tiết video'})).toBeVisible()
  await page.screenshot({path:'test-results/video-mobile.png',fullPage:true})
})

test('real API endpoints and local-only safeguards',async({request})=>{
  const status=await request.get('/api/status')
  expect(status.ok()).toBeTruthy()
  const s=await status.json()
  expect(s.live_enabled).toBe(expectLive)
  expect(s.local_only).toBe(true)
  expect(Object.keys(s)).not.toContain('api_key')
  for(const path of ['/api/dashboard','/api/videos','/api/comments','/api/keywords','/api/runs','/api/runs/1']){
    expect((await request.get(path)).status()).toBe(200)
  }
  expect((await request.get('/api/videos/does-not-exist')).status()).toBe(404)
  expect((await request.get('/api/unknown')).status()).toBe(404)
  expect((await request.get('/api/status',{headers:{Host:'bad.example'}})).status()).toBe(403)
  // All real POSTs are explicitly unconfirmed; valid confirmed submits are mocked above.
  const data={keyword:'kem chống nắng',videos:3,comments:10,max_requests:21,confirmed:false}
  for(const origin of ['https://bad.example','null',base.endsWith('8787')?'http://localhost:9999':base+'/bad']){
    const blocked=await request.post('/api/runs/start',{data,headers:{Origin:origin}})
    expect(blocked.status()).toBe(403)
    expect(await blocked.json()).toMatchObject({error:expect.stringContaining('Same-origin')})
  }
  expect((await request.post('/api/collect',{data,headers:{Origin:base}})).status()).toBe(404)
  const missing=await request.post('/api/runs/start',{data})
  expect(missing.status()).toBe(403)
  const allowed=await request.post('/api/runs/start',{data,headers:{Origin:base}})
  expect(allowed.status()).toBe(expectLive?400:403)
  expect(await allowed.json()).toMatchObject({error:expect.stringContaining(expectLive?'Confirm collection budget first':'disabled')})
})

test('video links use canonical stored URL and wide desktop sheet',async({page,request})=>{
  const d=await (await request.get('/api/videos?limit=10')).json()
  await page.setViewportSize({width:1632,height:934})
  await page.goto('/#videos')
  for (const v of d.items) {
    await page.getByRole('textbox',{name:'Tìm video hoặc tác giả'}).fill(v.id)
    await expect(page.getByRole('row')).toHaveCount(2)
    await page.getByRole('button',{name:'Chi tiết',exact:true}).click()
    const sheet=page.getByRole('dialog')
    const link=sheet.getByRole('link',{name:'Mở TikTok'})
    await expect(link).toHaveAttribute('href',v.url)
    expect(v.url).toMatch(new RegExp('/@[^/]+/video/'+v.id+'/?$'))
    await expect.poll(async()=>Math.round((await sheet.boundingBox())?.width??0)).toBe(920)
    const body=sheet.getByTestId('video-detail-body')
    await expect.poll(()=>body.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
    if(v.stored_comments>0){
      const table=sheet.getByRole('table')
      await expect(table).toBeVisible()
      await expect.poll(()=>table.evaluate(el=>el.scrollWidth<=el.parentElement!.clientWidth+1)).toBe(true)
    }else{
      await expect(sheet.getByText('Không có dữ liệu phù hợp.',{exact:true}).filter({visible:true})).toBeVisible()
      await expect(sheet.getByRole('table')).toHaveCount(0)
    }
    await page.screenshot({path:'test-results/video-desktop-wide.png'})
    await page.keyboard.press('Escape')
    await expect(sheet).not.toBeVisible()
  }
})

test('video URL fallback and missing author never generates broken /video/id link',async({page,request})=>{
  const d=await (await request.get('/api/videos?limit=10')).json()
  const v=d.items[0]
  let detail={...v,url:'https://www.tiktok.com/video/'+v.id}
  await page.route('**/api/videos/'+v.id,r=>r.fulfill({json:detail}))
  await page.goto('/#videos')
  await page.getByRole('button',{name:'Chi tiết',exact:true}).first().click()
  let sheet=page.getByRole('dialog')
  await expect(sheet.getByRole('link',{name:'Mở TikTok'})).toHaveAttribute('href','https://www.tiktok.com/@'+v.author_handle+'/video/'+v.id)
  await page.keyboard.press('Escape')
  await expect(sheet).not.toBeVisible()
  detail={...v,url:'https://example.invalid/@someone/video/'+v.id,author_handle:null}
  await page.getByRole('button',{name:'Chi tiết',exact:true}).first().click()
  sheet=page.getByRole('dialog')
  await expect(sheet.getByRole('button',{name:'Chưa có link TikTok hợp lệ'})).toBeDisabled()
  await expect(sheet.getByRole('link',{name:'Mở TikTok'})).toHaveCount(0)
})

test('video sheet fits mobile with readable comments and fixed header',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.goto('/#videos')
  await page.getByRole('button',{name:'Chi tiết',exact:true}).first().click()
  const sheet=page.getByRole('dialog')
  const body=sheet.getByTestId('video-detail-body')
  await expect(sheet.getByTestId('mobile-comment-list').locator('article').first()).toBeVisible()
  await expect.poll(async()=>Math.round((await sheet.boundingBox())?.width??0)).toBe(390)
  await expect.poll(()=>body.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
  await body.evaluate(el=>el.scrollTop=el.scrollHeight)
  await expect(sheet.getByRole('heading',{name:'Chi tiết video'})).toBeInViewport()
  await page.screenshot({path:'test-results/video-mobile-wide.png'})
})

test('real cover thumbnails decode in dashboard, library and video sheet',async({page,request})=>{
  const d=await (await request.get('/api/videos?limit=10')).json()
  expect(d.items.length).toBeGreaterThan(0)
  for(const v of d.items.filter((v:{thumbnail_url:string|null})=>v.thumbnail_url)){
    const response=await request.get('/api/videos/'+v.id+'/thumbnail')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toMatch(/^image\/(jpeg|png|webp)$/)
  }
  await page.goto('/')
  const dashboard=page.getByTestId('video-thumbnail')
  await expect(dashboard.first()).toBeVisible()
  await expect.poll(()=>dashboard.first().evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth>0)).toBe(true)
  await page.screenshot({path:'test-results/dashboard-thumbnails.png',fullPage:true})
  await menu(page,'Videos').click()
  const thumbs=page.getByTestId('video-thumbnail')
  await expect(thumbs).toHaveCount(d.items.filter((v:{thumbnail_url:string|null})=>v.thumbnail_url).length)
  for(const thumb of await thumbs.all()){
    await thumb.scrollIntoViewIfNeeded()
    await expect.poll(()=>thumb.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth>0)).toBe(true)
  }
  await page.screenshot({path:'test-results/videos-thumbnails.png',fullPage:true})
  await page.getByRole('button',{name:'Chi tiết',exact:true}).first().click()
  const sheet=page.getByRole('dialog')
  const image=sheet.getByTestId('video-thumbnail')
  await expect(image).toBeVisible()
  await expect.poll(()=>image.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth>0)).toBe(true)
  await page.screenshot({path:'test-results/video-detail-thumbnail.png'})
})
test('thumbnail decode failure falls back to icon',async({page,request})=>{
  const d=await (await request.get('/api/videos?limit=10')).json()
  const v=d.items[0]
  await page.route('**/api/videos/'+v.id+'/thumbnail',r=>r.fulfill({status:200,contentType:'image/jpeg',body:'not an image'}))
  await page.goto('/#videos')
  const row=page.getByRole('row').filter({hasText:v.caption})
  await expect(row.getByTestId('thumbnail-fallback')).toBeVisible()
  await expect(row.getByTestId('video-thumbnail')).toHaveCount(0)
  await row.getByRole('button',{name:'Chi tiết',exact:true}).click()
  await expect(page.getByRole('dialog').getByTestId('thumbnail-fallback')).toBeVisible()
})


test('comment source opens original video and retains profile links on desktop and mobile',async({page,request})=>{
  const d=await (await request.get('/api/videos?limit=1')).json()
  const v=d.items[0]
  const comments=await (await request.get('/api/videos/'+v.id+'/comments?limit=10')).json()
  expect(comments.items.length).toBeGreaterThan(0)
  const c=comments.items[0]
  const expected=new URL(v.url);expected.search='';expected.hash=''
  await page.goto('/#comments?video_id='+v.id)
  await expect(page.getByTestId('comment-source').first()).toHaveAttribute('href',expected.href)
  await expect(page.getByRole('link',{name:'Hồ sơ TikTok '+c.author,exact:true}).first()).toHaveAttribute('href','https://www.tiktok.com/@'+c.author)
  await page.goto('/#videos')
  await page.getByRole('button',{name:'Chi tiết',exact:true}).first().click()
  const sheet=page.getByRole('dialog')
  await expect(sheet.getByTestId('comment-source').first()).toHaveAttribute('href',expected.href)
  await expect(sheet.getByTestId('comment-source').first()).toHaveAttribute('target','_blank')
  await page.setViewportSize({width:390,height:844})
  const mobile=sheet.getByTestId('mobile-comment-list')
  await expect(mobile.getByTestId('comment-source').first()).toBeVisible()
  await expect(mobile.getByTestId('comment-source').first()).toHaveAttribute('href',expected.href)
  await expect.poll(()=>sheet.getByTestId('video-detail-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
})
test('missing canonical parent hides video link, invalid handle hides profile',async({page,request})=>{
  const d=await (await request.get('/api/comments?limit=10')).json()
  const items=d.items.map((c:Record<string,unknown>,i:number)=>({...c,id:'bad-'+i,author:'bad/user',video_url:null,video_author_handle:null}))
  await page.route('**/api/comments?*',r=>r.fulfill({json:{...d,items}}))
  await page.goto('/#comments')
  await expect(page.getByRole('row')).toHaveCount(items.length+1)
  await expect(page.getByTestId('comment-source')).toHaveCount(0)
  await expect(page.getByRole('link',{name:'Hồ sơ TikTok bad/user'})).toHaveCount(0)
})

test('copy exact comment text and ID via real HTTP clipboard on desktop and mobile',async({page,request})=>{
  const d=await (await request.get('/api/videos?limit=1')).json()
  const v=d.items[0]
  const c=(await (await request.get('/api/videos/'+v.id+'/comments?limit=10')).json()).items[0]
  const paste=async(scope:import('@playwright/test').Locator, expected:string)=>{
    await scope.evaluate(el=>{
      const field=document.createElement('textarea')
      field.setAttribute('data-testid','clipboard-check')
      field.style.cssText='position:fixed;bottom:0;left:0;width:120px;height:40px;z-index:9999'
      el.appendChild(field)
    })
    const field=scope.getByTestId('clipboard-check')
    await field.focus()
    await page.keyboard.press('Control+v')
    await expect(field).toHaveValue(expected)
    await field.evaluate(el=>el.remove())
  }
  await page.goto('/#comments?video_id='+v.id)
  const row=page.getByRole('row').filter({hasText:c.text}).first()
  await row.getByRole('button',{name:'Copy comment',exact:true}).click()
  await expect(row.getByRole('status')).toHaveText('Đã sao chép bình luận')
  await paste(page.locator('body'),c.text)
  await row.getByRole('button',{name:'Copy Comment ID',exact:true}).click()
  await expect(row.getByRole('status')).toHaveText('Đã sao chép Comment ID')
  await paste(page.locator('body'),c.id)
  await page.setViewportSize({width:390,height:844})
  await page.goto('/#videos')
  await page.getByRole('button',{name:'Chi tiết',exact:true}).first().click()
  const sheet=page.getByRole('dialog')
  const item=sheet.getByTestId('mobile-comment-list').locator('article').first()
  await item.getByRole('button',{name:'Copy comment',exact:true}).click()
  await expect(item.getByRole('status')).toHaveText('Đã sao chép bình luận')
  await paste(sheet,c.text)
  await item.getByRole('button',{name:'Copy Comment ID',exact:true}).click()
  await expect(item.getByRole('status')).toHaveText('Đã sao chép Comment ID')
  await paste(sheet,c.id)
  await page.screenshot({path:'test-results/comment-actions-mobile.png'})
})
test('clipboard denied shows selectable manual copy field',async({page,request})=>{
  const c=(await (await request.get('/api/comments?limit=1')).json()).items[0]
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true})
    document.execCommand=()=>false
  })
  await page.goto('/#comments')
  const row=page.getByRole('row').filter({hasText:c.text}).first()
  await row.getByRole('button',{name:'Copy Comment ID',exact:true}).click()
  await expect(row.getByRole('status')).toContainText('Không thể tự sao chép')
  await expect(row.getByRole('textbox',{name:'Nội dung để sao chép thủ công'})).toHaveValue(c.id)
})

test('busy live collector disables new collection form',async({page,request})=>{
  const s=await (await request.get('/api/status')).json()
  await page.route('**/api/status',route=>route.fulfill({json:{...s,live_enabled:true,busy:true}}))
  await page.goto('/#collector')
  await ready(page)
  await expect(page.getByRole('button',{name:'Kiểm tra & xác nhận'})).toBeDisabled()
  await expect(page.getByText('Một phiên đang chạy trên server.')).toBeVisible()
})

test('bulk campaign form, confirmation, pause, resume and reload with mock transport',async({page,request})=>{
  const s=await (await request.get('/api/status')).json()
  if(!expectLive) await page.route('**/api/status',route=>route.fulfill({json:{...s,live_enabled:true,key_configured:true,busy:false}}))
  const tags=['#gocmechon','#mevabe','#dochoithongminh','#sanphamgiadung']
  const extra=['góc mẹ chọn','đồ dùng mẹ và bé','đồ chơi giáo dục cho bé','đồ gia dụng tiện ích']
  const job={
    id:98765,tags:tags.join(' '),target:100,comment_limit:20,detail_limit:10,status:'running',
    pause_requested:0,inflight:null,reason:null as string|null,duplicate_count:5,rejected_count:9,
    created_at:1700000000,updated_at:1700000000,video_count:64,comments_processed:32,stored_comments:320,
    queries_done:4,queries_total:8,data_calls:40,http_requests:120,verified_calls:40,cost_usd_micros:0,
    groups:tags.map(tag=>({tag,videos:16,target:25,matched:16})),queries:[...tags,...extra].map((query,i)=>({query,done:i<4?1:0}))
  }
  let created=false, starts=0, pauses=0, resumes=0
  await page.route('**/api/bulk/jobs',route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{items:created?[job]:[],quota_remaining:40}})
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({hashtags:tags,extra_queries:extra,target:100,tag_targets:Object.fromEntries(tags.map(tag=>[tag,25])),comments:20,detail_limit:10,confirmed:true})
    starts++;created=true
    return route.fulfill({status:202,json:{id:job.id,status:'running'}})
  })
  await page.route('**/api/bulk/jobs/98765',route=>route.fulfill({json:job}))
  await page.route('**/api/bulk/jobs/98765/pause',route=>{
    expect(route.request().postDataJSON()).toEqual({confirmed:true})
    pauses++;job.status='paused';job.reason='Paused by user'
    return route.fulfill({json:{id:job.id,pause_requested:true}})
  })
  await page.route('**/api/bulk/jobs/98765/resume',route=>{
    expect(route.request().postDataJSON()).toEqual({confirmed:true})
    resumes++;job.status='completed';job.video_count=100;job.groups=tags.map(tag=>({tag,videos:25,target:25,matched:25}));job.comments_processed=100;job.data_calls=108;job.verified_calls=108;job.http_requests=324;job.reason=null
    return route.fulfill({status:202,json:{id:job.id,status:'running'}})
  })
  await page.goto('/#bulk')
  await expect(page.getByRole('heading',{name:'Thu thập hàng loạt',exact:true})).toBeVisible()
  const start=page.getByRole('button',{name:'Kiểm tra & xác nhận chiến dịch'})
  await expect(start).toBeEnabled()
  await expect(page.getByTestId('bulk-target-total')).toHaveText('100/100')
  await page.getByLabel('#gocmechon',{exact:true}).fill('26')
  await expect(start).toBeDisabled()
  await page.getByLabel('#gocmechon',{exact:true}).fill('25')
  await page.getByLabel('#mevabe',{exact:true}).fill('0')
  await expect(start).toBeDisabled()
  await page.getByLabel('#mevabe',{exact:true}).fill('25')
  await start.click()
  let dialog=page.getByRole('dialog')
  const submit=dialog.getByRole('button',{name:'Bắt đầu Bulk Collection'})
  await expect(submit).toBeDisabled()
  await expect(dialog.getByText('Tối đa 100 video, 20 comments/video, 118 data calls toàn chiến dịch, 354 HTTP requests.')).toBeVisible()
  await dialog.getByRole('checkbox').check()
  await submit.click()
  await expect(page.getByTestId('bulk-progress')).toHaveText('64/100')
  await expect(page.getByTestId('group-progress-gocmechon')).toHaveText('16/25')
  await page.getByRole('button',{name:'Tạm dừng sau lượt hiện tại'}).click()
  await expect(page.getByRole('button',{name:'Tiếp tục chiến dịch'})).toBeEnabled()
  await page.reload()
  await expect(page.getByTestId('bulk-progress')).toHaveText('64/100')
  await page.getByRole('button',{name:'Tiếp tục chiến dịch'}).click()
  dialog=page.getByRole('dialog')
  await expect(dialog.getByRole('button',{name:'Tiếp tục batch'})).toBeDisabled()
  await dialog.getByRole('checkbox').check()
  await dialog.getByRole('button',{name:'Tiếp tục batch'}).click()
  await expect(page.getByTestId('bulk-progress')).toHaveText('100/100')
  await expect(page.getByText('Đạt mục tiêu',{exact:true}).first()).toBeVisible()
  for(const tag of tags)await expect(page.getByTestId('group-progress-'+tag.slice(1))).toHaveText('25/25')
  expect([starts,pauses,resumes]).toEqual([1,1,1])
  await page.screenshot({path:'test-results/bulk-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844})
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await page.getByRole('button',{name:'Mở menu'}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Thu thập hàng loạt',exact:true}).click()
  await expect(page.getByTestId('bulk-progress')).toHaveText('100/100')
  await page.screenshot({path:'test-results/bulk-mobile.png',fullPage:true})
})
test('bulk quota exhaustion blocks starting without external calls',async({page})=>{
  await page.route('**/api/bulk/jobs',r=>r.fulfill({json:{items:[],quota_remaining:0}}))
  await page.goto('/#bulk')
  await expect(page.getByText('Đã hết quota cục bộ; tiếp tục thủ công khi khả dụng.')).toBeVisible()
  await expect(page.getByRole('button',{name:'Kiểm tra & xác nhận chiến dịch'})).toBeDisabled()
})
test('real bulk read endpoints and unconfirmed request safeguards',async({request})=>{
  const res=await request.get('/api/bulk/jobs')
  expect(res.status()).toBe(200)
  const data=await res.json()
  expect(Array.isArray(data.items)).toBe(true)
  expect(data.quota_remaining).toBeGreaterThanOrEqual(0)
  expect(data.quota_remaining).toBeLessThanOrEqual(40)
  expect((await request.get('/api/bulk/jobs/999999999')).status()).toBe(404)
  const input={hashtags:['#mevabe'],extra_queries:[],target:100,comments:20,detail_limit:0,confirmed:false}
  expect((await request.post('/api/bulk/jobs',{data:input,headers:{Origin:'https://bad.example'}})).status()).toBe(403)
  expect((await request.post('/api/bulk/jobs',{data:input,headers:{Origin:base}})).status()).toBe(expectLive?400:403)
  const invalid={...input,confirmed:true,tag_targets:{'#mevabe':99}}
  expect((await request.post('/api/bulk/jobs',{data:invalid,headers:{Origin:base}})).status()).toBe(expectLive?400:403)
  for(const action of ['pause','resume']){
    expect((await request.post('/api/bulk/jobs/999999999/'+action,{data:{confirmed:false},headers:{Origin:base}})).status()).toBe(expectLive?400:403)
  }
})
