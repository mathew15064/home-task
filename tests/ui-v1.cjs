// Browser V1 integration; mobile input through Chromium touch events.
const {spawn}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..'),out=path.join(root,'target/artifacts/batch-5');
const binary=process.env.ARENA_BINARY||path.join(root,'target/debug/ancient-arena');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'arena-v1-ui-'));
 const proc=spawn(binary,[],{cwd:root,env:{...process.env,ARENA_BIND:'127.0.0.1:0',ARENA_DB:path.join(temp,'game.db'),ARENA_BOTS:'0'},stdio:['ignore','pipe','pipe']});
 let browser;const errors=[];proc.stderr.on('data',d=>process.stderr.write(d));
 try{
  const addr=await new Promise((resolve,reject)=>{let buf='';const timer=setTimeout(()=>reject(Error('server startup timeout')),5000);proc.once('exit',c=>reject(Error('server exit '+c)));proc.stdout.on('data',d=>{buf+=d;const m=buf.match(/listening on (127\.0\.0\.1:\d+)/);if(m){clearTimeout(timer);resolve(m[1]);}});});
  fs.mkdirSync(out,{recursive:true});
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  async function page(options){const ctx=await browser.newContext(options),p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});await p.goto('http://'+addr);return p;}
  const a=await page({viewport:{width:1600,height:900}});
  await a.selectOption('#roomMode','private_create');await a.fill('#roomCapacity','2');await a.fill('#name','Desktop Hero');
  await a.screenshot({path:path.join(out,'lobby-private.png')});await a.click('#join');await a.waitForFunction(()=>snap?.me);
  const code=await a.evaluate(()=>activeRoomCode);assert.match(code,/^[A-Z0-9]{6}$/);
  const b=await page({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await b.selectOption('#roomMode','private_join');await b.fill('#roomCode',code);await b.fill('#name','Mobile Hero');await b.click('#join');
  await b.waitForFunction(()=>snap?.me&&ArenaTouch.mobile&&!document.querySelector('#touchControls').hidden);
  assert.equal(await b.evaluate(()=>settings.quality),'low');
  assert.equal(await b.evaluate(()=>snap.room),await a.evaluate(()=>snap.room));
  await a.waitForFunction(()=>snap.online===2);await b.waitForFunction(()=>snap.online===2);
  const initial=await b.evaluate(()=>({...snap.me.p}));
  const joy=await b.locator('#joystick').boundingBox(),aim=await b.locator('#aimPad').boundingBox(),skill=await b.locator('#touchClass').boundingBox();
  const center=r=>({x:r.x+r.width/2,y:r.y+r.height/2});
  const j=center(joy),k=center(aim),s=center(skill);
  const cdp=await b.context().newCDPSession(b);
  const tp=(x,y,id)=>({x,y,id,radiusX:4,radiusY:4,force:1});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[tp(j.x,j.y,1),tp(k.x,k.y,2)]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[tp(j.x+32,j.y,1),tp(k.x+28,k.y-18,2)]});
  await sleep(650);
  const moving=await b.evaluate(()=>({move:ArenaTouch.move(),aim:ArenaTouch.aim(),position:snap.me.p}));
  assert(moving.move.x>.5);assert(moving.aim.angle<0);assert(Math.hypot(moving.position.x-initial.x,moving.position.y-initial.y)>10);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await b.waitForFunction(()=>ArenaTouch.move().x===0&&ArenaTouch.move().y===0);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[tp(s.x,s.y,3)]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await b.waitForFunction(()=>snap.cooldown>0);
  await b.screenshot({path:path.join(out,'mobile-arena.png')});
  await b.click('#leave');await b.waitForFunction(()=>!snap);await sleep(250);
  await b.click('#profileButton');await b.waitForFunction(()=>document.querySelector('#profileStatus').textContent.includes('Thống kê đã kết toán'));
  assert(await b.locator('#sessionHistory').innerText().then(t=>t.includes('Phòng riêng')));
  await b.screenshot({path:path.join(out,'mobile-profile.png')});
  await a.click('#leave');await a.waitForFunction(()=>!snap);await sleep(250);await a.click('#profileButton');
  await a.waitForFunction(()=>document.querySelector('#profileStatus').textContent.includes('Thống kê đã kết toán'));
  await a.screenshot({path:path.join(out,'desktop-profile.png')});
  assert.deepEqual(errors,[]);
  console.log('PASS private lobby, desktop/mobile same room, two simultaneous touch pointers, authoritative movement and cast, touchCancel, profile UI, no browser errors');
  console.log(JSON.stringify({mobile_viewport:'844x390',movement:Math.hypot(moving.position.x-initial.x,moving.position.y-initial.y),screenshots:out}));
 }finally{if(browser)await browser.close();if(proc.exitCode===null&&proc.signalCode===null){proc.kill();await new Promise(r=>proc.once('exit',r));}fs.rmSync(temp,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
