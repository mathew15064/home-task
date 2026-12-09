// Real Chromium visual and multiplayer checks on an isolated dev server.
const {spawn}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..');
const binary=process.env.ARENA_BINARY||path.join(root,'target/debug/ancient-arena');
const output=path.join(root,'target/artifacts/batch-4.6');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'arena-ui-'));
 const proc=spawn(binary,[],{cwd:root,env:{...process.env,ARENA_BIND:'127.0.0.1:0',ARENA_DB:path.join(temp,'game.db'),ARENA_BOTS:'0'},stdio:['ignore','pipe','pipe']});
 let stderr='';proc.stderr.on('data',d=>stderr+=d);
 let browser;
 const errors=[];
 try{
 const address=await new Promise((resolve,reject)=>{let buf='';const timer=setTimeout(()=>reject(Error('server start timeout')),5000);proc.once('exit',c=>reject(Error('server exit '+c)));proc.stdout.on('data',d=>{buf+=d;const m=buf.match(/listening on (127\.0\.0\.1:\d+)/);if(m){clearTimeout(timer);resolve(m[1]);}});});
 fs.mkdirSync(output,{recursive:true});
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 async function newPage(){
  const page=await browser.newPage({viewport:{width:1600,height:900},deviceScaleFactor:1});
  page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
  await page.goto('http://'+address);await page.waitForFunction(()=>typeof ArenaArt!=='undefined');
  return page;
 }
 const a=await newPage();
 assert.equal(await a.evaluate(()=>ArenaFX.cacheCount()),16);
 const glyphs=await a.evaluate(()=>Array.from({length:16},(_,i)=>ArenaFX.iconUrl(i+1)));
 assert.equal(new Set(glyphs).size,16);
 const gallery=await browser.newPage({viewport:{width:1080,height:780}});
 await gallery.setContent('<html><body style="margin:0;background:#faf5e6;font:16px Arial,sans-serif;color:#473a28"><h2 style="padding:0 22px">Ancient Arena | 16 skill sprites</h2><div id="grid" style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:0 22px"></div></body></html>');
 await gallery.evaluate(images=>{const names=['Sét Zeus','Lao Pilum','Bão Cát Anubis','Rìu Bão Tố','Cầu Lửa','Sóng Thần','Đá Tảng','Băng Giá','Sấm Sét','Lốc Xoáy','Hồi Máu','Khí Độc','Bom Nổ','Khiên Thần','Tăng Tốc','Hắc Ám'];images.forEach((src,i)=>{const div=document.createElement('div');div.style.cssText='background:#34553c;color:white;text-align:center;border-radius:10px;padding:8px';const img=new Image();img.src=src;img.style.cssText='width:90px;height:90px;display:block;margin:auto';div.append(img,document.createTextNode((i+1)+'. '+names[i]));document.querySelector('#grid').append(div);});},glyphs);
 await gallery.waitForFunction(()=>[...document.images].every(i=>i.complete&&i.naturalWidth));
 await gallery.screenshot({path:path.join(output,'skills.png')});await gallery.close();
 console.log('PASS 16 distinct cached Canvas skill sprites');
 const variants=new Set(),cells=[];
 for(let k=0;k<4;k++){
  await a.locator('.class').nth(k).click();
  for(let c=0;c<7;c++){
   await a.locator('.color').nth(c).click();
   const state=await a.evaluate(()=>({choice,color,png:preview.toDataURL(),counts:ArenaArt.cacheCounts()}));
   assert.equal(state.choice,k);assert.equal(state.color,c);variants.add(state.png);cells.push(state.png);
   assert.deepEqual(state.counts,{bodies:28,terrain:5});
  }
 }
 assert.equal(variants.size,28);
 console.log('PASS all 28 class/color combinations are visually distinct; sprite caches bounded (28 + 5)');
 await a.locator('.class').nth(0).click();await a.locator('.color').nth(0).click();
 await a.screenshot({path:path.join(output,'lobby.png')});
 // Contact sheet of actual lobby preview pixels, not a mocked character drawing.
 const sheet=await browser.newPage({viewport:{width:1000,height:630}});
 await sheet.setContent('<html><body style="margin:0;background:#f8f3e7;font:16px system-ui;color:#463525"><h2 style="padding:0 24px">Ancient Arena | 4 class × 7 màu</h2><div id="sheet" style="display:grid;grid-template-columns:repeat(7,1fr);gap:6px;padding:0 20px"></div></body></html>');
 await sheet.evaluate(images=>{for(const [i,src] of images.entries()){const cell=document.createElement('div');cell.style.cssText='background:#80c66a;border:1px solid #c3b083;border-radius:8px;text-align:center';const img=new Image();img.src=src;img.style.width='100%';cell.append(img,document.createTextNode(['Hy Lạp','La Mã','Ai Cập','Viking'][Math.floor(i/7)]+' · '+(i%7+1)));document.querySelector('#sheet').append(cell);}},cells);
 await sheet.waitForFunction(()=>[...document.images].every(i=>i.complete&&i.naturalWidth));await sheet.screenshot({path:path.join(output,'characters.png')});await sheet.close();
 await a.fill('#name','Loki Cười Khẩy');await a.click('#join');await a.waitForFunction(()=>snap?.me);
 const b=await newPage();await b.locator('.class').nth(1).click();await b.locator('.color').nth(2).click();await b.fill('#name','Caesar Béo');await b.click('#join');await b.waitForFunction(()=>snap?.me);
 const aid=await a.evaluate(()=>snap.me.id),bid=await b.evaluate(()=>snap.me.id);
 console.log(JSON.stringify({phase:"spawn",a:await a.evaluate(()=>({p:snap.me.p,online:snap.online,room:snap.room,players:snap.players.map(p=>p.id)})),b:await b.evaluate(()=>({p:snap.me.p,online:snap.online,room:snap.room,players:snap.players.map(p=>p.id)}))}));
 await a.waitForFunction(bid=>snap.online===2&&snap.players.some(p=>p.id===bid),bid,{timeout:5000,polling:100});
 await b.waitForFunction(aid=>snap.online===2&&snap.players.some(p=>p.id===aid),aid,{timeout:5000,polling:100});
 const scene=await a.evaluate(()=>({room:snap.room,online:snap.online,obstacles:[...new Set(snap.obstacles.map(o=>o.kind))],fountains:snap.obstacles.filter(o=>o.kind===4),cache:ArenaArt.cacheCounts(),me:snap.me.p,cam:{...cam}}));
 assert(scene.fountains.length>0,'No fountain in authoritative AOI');
 assert(scene.fountains.every(f=>f.r===72));
 const collision=await a.evaluate(()=>{const f=snap.obstacles.find(o=>o.kind===4);const start={x:f.p.x+f.r+22+2,y:f.p.y};const p=simulate(start,-1,0,1/30,{hp:100,class:1});return Math.hypot(p.x-f.p.x,p.y-f.p.y);});
 assert(collision>=94-0.001);
 assert.equal(scene.room,await b.evaluate(()=>snap.room));
 await a.bringToFront();await sleep(250);
 await a.screenshot({path:path.join(output,'arena.png')});
 const start=await a.evaluate(()=>({...snap.me.p}));
 await a.keyboard.down('d');await sleep(350);await a.keyboard.up('d');
 const end=await a.evaluate(()=>({...snap.me.p}));
 if(Math.hypot(end.x-start.x,end.y-start.y)<10){await a.keyboard.down('s');await sleep(450);await a.keyboard.up('s');}
 await a.waitForFunction(start=>Math.hypot(snap.me.p.x-start.x,snap.me.p.y-start.y)>10,start);
 await a.keyboard.press('Space');await a.waitForFunction(()=>snap.cooldown>0);
 await sleep(180);await a.keyboard.press('Space');await a.waitForFunction(()=>document.querySelector('#combatMessage').textContent==='Kỹ năng đang hồi',{},{timeout:2500});
 assert.equal(await a.evaluate(()=>eventMode),true);
 await a.screenshot({path:path.join(output,'combat.png')});
 await a.click('#settingsButton');await a.selectOption('#quality','low');await a.waitForFunction(()=>canvas.width*canvas.height<=900800);
 await a.locator('#volume').fill('25');await a.locator('#shake').uncheck();
 assert.deepEqual(await a.evaluate(()=>({quality:settings.quality,volume:settings.volume,shake:settings.shake})),{quality:'low',volume:.25,shake:false});
 await a.screenshot({path:path.join(output,'settings.png')});
 await a.selectOption('#quality','high');await a.waitForFunction(()=>canvas.width===1600&&canvas.height===900);
 await a.selectOption('#quality','balanced');await a.click('#closeSettings');
 await a.click('#sound');await a.waitForFunction(()=>!ArenaAudio.state().muted&&ArenaAudio.state().context==='running');
 await a.click('#sound');await a.waitForFunction(()=>ArenaAudio.state().muted);
 assert.equal(await a.evaluate(()=>JSON.parse(localStorage.getItem('arenaSettings')).volume),.25);
 console.log('PASS authoritative cooldown rejection, graphics presets, volume/mute, shake settings and persistence');
 await b.bringToFront();await b.screenshot({path:path.join(output,'arena-client-b.png')});
 console.log('PASS two browser clients see each other, authoritative fountain and client collision, keyboard movement and class cast');
 console.log(JSON.stringify(scene));
 await a.click('#leave');await b.click('#leave');await a.waitForFunction(()=>!snap);await b.waitForFunction(()=>!snap);
 assert.deepEqual(errors,[]);
 console.log('PASS browser errors: 0; screenshots: '+output);
 }finally{if(browser)await browser.close();proc.kill();if(proc.exitCode===null&&proc.signalCode===null)await new Promise(r=>proc.once('exit',r));fs.rmSync(temp,{recursive:true,force:true});if(stderr)console.log(stderr.trim());}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
