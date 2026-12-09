// Dev benchmark: isolated DB/server; reuses an already installed Playwright.
const {spawn,execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {performance}=require('node:perf_hooks');
const root=path.resolve(__dirname,'..');
const binary=process.env.ARENA_BINARY||path.join(root,'target/debug/ancient-arena');
const load=Number(process.env.ARENA_LOAD||30),loadOnly=process.env.ARENA_LOAD_ONLY==='1',duration=Number(process.env.ARENA_DURATION_MS||5000);
if(!Number.isInteger(load)||load<1||load>300||duration<5000||duration>60000)throw Error('Invalid benchmark size/duration');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const pct=(a,p)=>{const s=[...a].sort((x,y)=>x-y);return s.length?+s[Math.min(s.length-1,Math.floor(s.length*p))].toFixed(2):0;};
async function main(){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'arena-perf-'));
 const proc=spawn(binary,[],{cwd:root,env:{...process.env,ARENA_BIND:'127.0.0.1:0',ARENA_DB:path.join(temp,'game.db'),ARENA_BOTS:loadOnly?'0':'10',ARENA_MAX_ROOMS:'10',ARENA_PROFILE:'1'},stdio:['ignore','pipe','pipe']});
 let stderr='';proc.stderr.on('data',d=>stderr+=d);
 let browser,clients=[];
 try{
 const address=await new Promise((resolve,reject)=>{let buf='';const timer=setTimeout(()=>reject(Error('server start timeout')),5000);proc.once('exit',c=>reject(Error('server exit '+c)));proc.stdout.on('data',d=>{buf+=d;const m=buf.match(/listening on (127\.0\.0\.1:\d+)/);if(m){clearTimeout(timer);resolve(m[1]);}});});
 const base='http://'+address;
 if(!loadOnly){
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1600,height:900},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);
 await page.evaluate(()=>{window.__bench={frames:[],draw:[],sizes:[],gaps:[],last:0};const drawOriginal=draw;draw=function(t){const start=performance.now();if(snap&&window.__bench.last){window.__bench.frames.push(t-window.__bench.last);}window.__bench.last=t;drawOriginal(t);if(snap)window.__bench.draw.push(performance.now()-start);};});
 await page.fill('#name','Browser Bench');await page.click('#join');await page.waitForFunction(()=>typeof snap!=='undefined'&&snap?.me);
 await page.evaluate(()=>{ws.addEventListener('message',e=>{const b=window.__bench;const now=performance.now();if(b.lastPacket)b.gaps.push(now-b.lastPacket);b.lastPacket=now;b.sizes.push(typeof e.data==='string'?new TextEncoder().encode(e.data).length:e.data.byteLength);});});
 await sleep(1200);
 await page.evaluate(()=>{window.__bench.frames=[];window.__bench.draw=[];window.__bench.sizes=[];window.__bench.gaps=[];});
 const start=await page.evaluate(()=>({...snap.me.p}));
 for(const key of ['d','s','a','w']){await page.keyboard.down(key);await sleep(1250);await page.keyboard.up(key);}
 const browserResult=await page.evaluate(()=>({data:window.__bench,fps,ackMs,online:snap.online,shots:snap.shots.length,position:snap.me.p,net:document.querySelector('#net').textContent}));
 const d=browserResult.data;
 console.log(JSON.stringify({phase:'browser',frames:d.frames.length,fps:+(1000/(d.frames.reduce((a,b)=>a+b,0)/d.frames.length)).toFixed(2),frame_p95_ms:pct(d.frames,.95),draw_p95_ms:pct(d.draw,.95),snapshot_bytes_p50:pct(d.sizes,.5),snapshot_gap_p95_ms:pct(d.gaps,.95),ack_ms:+browserResult.ackMs.toFixed(2),position_before:start,position_after:browserResult.position,errors}));
 if(errors.length)throw Error('browser page errors: '+errors.join(';'));
 await page.click('#leave');await browser.close();browser=null;await sleep(1600);
 }
 // independent protocol clients, all enter one room, moving/casting at 30 Hz.
 const gaps=[],sizes=[],acks=[];let sent=0,closed=0,serverErrors=[];
 function connect(i){return new Promise((resolve,reject)=>{
  const w=new WebSocket('ws://'+address+'/ws/game');clients.push(w);
  const c={w,seq:0,last:0,times:new Map(),room:0,frames:0,first:null,lastTick:null,ack:0};
  const timer=setTimeout(()=>reject(Error('join timeout '+i)),10000);
  w.addEventListener('open',()=>w.send(JSON.stringify({type:'join',version:1,name:'Load '+String(i).padStart(3,'0'),class:i%4+1,color:i%7,compact:true})));
  w.addEventListener('error',()=>{clearTimeout(timer);reject(Error('socket error '+i));},{once:true});
  w.addEventListener('close',()=>{closed++;clearTimeout(timer);if(!c.room)reject(Error('socket closed before join '+i));});
  w.addEventListener('message',e=>{const now=performance.now(),data=JSON.parse(e.data);
   if(data.type==='error'){serverErrors.push(data.code||data.message);clearTimeout(timer);reject(Error('server error '+i));}
   if(data.type==='welcome'){c.room=data.room;clearTimeout(timer);resolve(c);}
   else if(data.me&&c.seq){if(c.last)gaps.push(now-c.last);c.last=now;sizes.push(Buffer.byteLength(e.data));
    const t=c.times.get(data.ack);if(t){acks.push(now-t);for(const k of c.times.keys())if(k<=data.ack)c.times.delete(k);}
    c.ack=Math.max(c.ack,data.ack);c.frames++;if(!c.first)c.first=[now,data.tick];c.lastTick=[now,data.tick];
   }
  });
 });}
 const cs=[],joinStart=performance.now();
 for(let i=0;i<load;i+=30){
  const group=await Promise.all(Array.from({length:Math.min(30,load-i)},(_,j)=>connect(i+j)));
  cs.push(...group);
 }
 const joinMs=performance.now()-joinStart;
 const counts={};for(const c of cs)counts[c.room]=(counts[c.room]||0)+1;
 if(Object.values(counts).some(n=>n>30)||Object.keys(counts).length!==Math.ceil(load/30))throw Error('unexpected room allocation '+JSON.stringify(counts));
 let startCpu=fs.readFileSync('/proc/'+proc.pid+'/stat','utf8').split(' '),startTime=performance.now();
 const interval=setInterval(()=>{for(const [i,c] of cs.entries()){
  if(c.w.readyState!==1)continue;
  let seq=++c.seq;c.times.set(seq,performance.now());
  c.w.send(JSON.stringify({seq,x:Math.cos(i+seq/30),y:Math.sin(i+seq/30),aim:i+seq/20,cast:seq%65===1?2:0,cast_id:Math.ceil(seq/65),distance:250}));sent++;
 }},1000/30);
 await sleep(duration);clearInterval(interval);
 const endCpu=fs.readFileSync('/proc/'+proc.pid+'/stat','utf8').split(' '),elapsed=performance.now()-startTime;
 const cpuTicks=(+endCpu[13]+ +endCpu[14])-(+startCpu[13]+ +startCpu[14]);
 const hz=cs.filter(c=>c.first&&c.lastTick[0]>c.first[0]).map(c=>(c.lastTick[1]-c.first[1])*1000/(c.lastTick[0]-c.first[0]));
 const minFrames=Math.min(...cs.map(c=>c.frames)),acked=cs.reduce((a,c)=>a+c.ack,0);
 console.log(JSON.stringify({phase:'load'+load,clients:cs.length,join_total_ms:+joinMs.toFixed(1),rooms:Object.keys(counts).length,room_sizes:Object.values(counts),duration_ms:+elapsed.toFixed(0),inputs:sent,acknowledged:acked,snapshots:sizes.length,min_frames:minFrames,disconnected:closed,server_errors:serverErrors,snapshot_bytes_p50:pct(sizes,.5),snapshot_bytes_p95:pct(sizes,.95),snapshot_gap_p95_ms:pct(gaps,.95),ack_p95_ms:pct(acks,.95),observed_tick_hz:pct(hz,.5),tick_hz_min:pct(hz,0),cpu_jiffies_per_second:+(cpuTicks*1000/elapsed).toFixed(2)}));
 if(closed||serverErrors.length||minFrames===0||hz.length!==load)throw Error('load clients lost or no snapshots');
 const leaveStart=performance.now();for(const c of cs){c.w.send(JSON.stringify({type:'leave'}));c.w.close();}
 let persisted=0;const expected=load+(loadOnly?0:1);
 do{await sleep(100);persisted=Number(execFileSync('python3',['-c','import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute("SELECT count(*) FROM game_sessions").fetchone()[0])',path.join(temp,'game.db')],{encoding:'utf8'}));}while(persisted<expected&&performance.now()-leaveStart<10000);
 const integrity=execFileSync('python3',['-c','import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute("PRAGMA integrity_check").fetchone()[0])',path.join(temp,'game.db')],{encoding:'utf8'}).trim();
 console.log(JSON.stringify({phase:'persistence',expected,persisted,flush_ms:+(performance.now()-leaveStart).toFixed(1),integrity}));
 if(persisted!==expected||integrity!=='ok')throw Error('persistence benchmark failed');
 }finally{for(const w of clients){try{w.send(JSON.stringify({type:'leave'}));w.close();}catch{}}if(browser)await browser.close();await sleep(150);proc.kill();await new Promise(r=>proc.once('exit',r));if(stderr)console.log(stderr.trim());fs.rmSync(temp,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
