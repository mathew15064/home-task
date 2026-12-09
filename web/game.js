'use strict';
const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,document.getElementById(id));return nodes.get(id);}, canvas=$('world'),ctx=canvas.getContext('2d'),preview=$('preview'),pc=preview.getContext('2d');
const colors=['#24afe7','#ef5350','#62b967','#ffa426','#a24bc0','#ed4083','#1ac3cf'];
const classes=[{n:'Hy Lạp',icon:'🏛️',hp:100,speed:290,skill:'Sét Zeus',si:'⚡',desc:'Nhanh nhẹn · Choáng nhẹ'},{n:'La Mã',icon:'🛡️',hp:115,speed:250,skill:'Lao Pilum',si:'🗡️',desc:'Cứng cáp · Đẩy lùi'},{n:'Ai Cập',icon:'🏺',hp:105,speed:265,skill:'Bão Cát Anubis',si:'🌪️',desc:'Phép thuật · Nổ lan'},{n:'Viking',icon:'🪓',hp:125,speed:230,skill:'Rìu Bão Tố',si:'🪓',desc:'Siêu trâu · Nảy tường'}];
const skills=[null,...classes.map(a=>[a.skill,a.si]),['Cầu Lửa','🔥'],['Sóng Thần','🌊'],['Đá Tảng','🪨'],['Băng Giá','❄️'],['Sấm Sét','⚡'],['Lốc Xoáy','🌪️'],['Hồi Máu','💚'],['Khí Độc','☠️'],['Bom Nổ','💣'],['Khiên Thần','🛡️'],['Tăng Tốc','👟'],['Hắc Ám','🔮']];
const shotColors=['','#ffe24b','#d7e4eb','#deb773','#dd7164','#fa7733','#25bfee','#b2a296','#8eeaff','#fff360','#dce4dc','#69d384','#85b443','#e74c3c','#63b9fa','#eab047','#9b56d4'];
let choice=0,color=0,ws=null,id=0,snap=null,old=null,received=0,seq=0,castId=0,local=null,history=[],keys=new Set(),aim=0,mouse={x:800,y:450},seenHits=new Set(),scale=1,offsetX=0,offsetY=0,cam={x:0,y:0},fps=60,lastFrame=performance.now(),lastSent=0;
const STEP=1000/30;let frameDebt=0,correction={x:0,y:0},renderLocal=null,timeline=[],renderTick=null,lastHud=0,lastMap=0,lastNet=0,ackMs=0,lastScoreKey="",lastPing=0,frameSamples=[],packetGap=0,frameP95=0;
function circle(c,x,y,r,fill,stroke,w=2){c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=fill;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=w;c.stroke();}}
function text(c,s,x,y,size=14,fill='#fff',outline=true){c.font='bold '+size+'px system-ui';c.textAlign='center';if(outline){c.lineWidth=3;c.strokeStyle='#273729';c.strokeText(s,x,y);}c.fillStyle=fill;c.fillText(s,x,y);}
let eventMode=false,combatUntil=0,requestUntil=0;
const settings={quality:ArenaTouch.mobile?'low':'balanced',volume:.65,muted:true,shake:!matchMedia('(prefers-reduced-motion: reduce)').matches};
try{const saved=JSON.parse(localStorage.getItem('arenaSettings')||'{}');if(['low','balanced','high'].includes(saved.quality))settings.quality=saved.quality;if(Number.isFinite(saved.volume))settings.volume=Math.max(0,Math.min(1,saved.volume));if(typeof saved.muted==='boolean')settings.muted=saved.muted;if(typeof saved.shake==='boolean')settings.shake=saved.shake;}catch{}
function applySettings(){
 ArenaFX.configure(settings);ArenaAudio.configure(settings);
 $('quality').value=settings.quality;$('volume').value=Math.round(settings.volume*100);
 $('volumeText').textContent=Math.round(settings.volume*100)+'%';$('shake').checked=settings.shake;
 $('sound').textContent=settings.muted?'Âm: Tắt':'Âm: Bật';$('sound').setAttribute('aria-pressed',String(!settings.muted));
 try{localStorage.setItem('arenaSettings',JSON.stringify(settings));}catch{}
}
$('quality').onchange=()=>{settings.quality=$('quality').value;applySettings();};
$('volume').oninput=()=>{settings.volume=Number($('volume').value)/100;applySettings();};
$('shake').onchange=()=>{settings.shake=$('shake').checked;applySettings();};
$('sound').onclick=async()=>{settings.muted=!settings.muted;applySettings();if(!settings.muted){if(await ArenaAudio.enable())ArenaAudio.play('pickup',.65);else{settings.muted=true;applySettings();combatMessage('Không bật được âm thanh. Thử lại.');}}document.activeElement?.blur();};
function toggleSettings(show){$('settings').hidden=!show;$('settingsButton').setAttribute('aria-expanded',String(show));keys.clear();castQueue=[];ArenaTouch.reset();ArenaTouch.show(!!snap&&!show);if(!show)document.activeElement?.blur();}
$('settingsButton').onclick=()=>toggleSettings($('settings').hidden);$('closeSettings').onclick=()=>toggleSettings(false);
ArenaFX.warm();applySettings();
const skillUrls=[null,...Array.from({length:16},(_,i)=>ArenaFX.iconUrl(i+1))];
function skillIcon(node,id){if(node.dataset.skill===String(id))return;node.dataset.skill=id;if(id>0){const img=new Image();img.src=skillUrls[id];img.alt='';node.replaceChildren(img);}else node.textContent='?';}
function combatMessage(msg,t=performance.now()){ $('combatMessage').textContent=msg;combatUntil=t+900; }
function processEvents(data,prior,t){
 const actors=new Map([...(prior?.players||[]),...(data.players||[]),data.me].map(p=>[p.id,p]));
 const names=new Map((data.scores||[]).map(p=>[p.id,p.name]));
 for(const e of data.events||[]){
  if(seenHits.has(e.id))continue;seenHits.add(e.id);
  ArenaFX.event(e,t,data.me.id,actors);ArenaAudio.event(e,data.me);
  if(e.kind==='reject'&&e.target===data.me.id){
   combatMessage(({dead:'Đang hồi sinh',stunned:'Đang bị choáng',busy:'Chờ một chút',cooldown:'Kỹ năng đang hồi',empty:'Chưa có kỹ năng nhặt',full_hp:'HP đã đầy',capacity:'Thử lại sau'})[e.reason]||'Chưa thể dùng kỹ năng',t);
  }
  if(e.kind==='death'){
   const row=document.createElement('div');row.textContent=(names.get(e.source)||'Đòn đánh')+' → '+(names.get(e.target)||'Đối thủ');
   $('killFeed').prepend(row);while($('killFeed').children.length>4)$('killFeed').lastElementChild.remove();setTimeout(()=>row.remove(),4500);
   if(e.source===data.me.id)combatMessage('HẠ GỤC!',t);
  }
 }
 if(seenHits.size>2048){const keep=[...seenHits].slice(-512);seenHits=new Set(keep);}
}
function avatarLabel(c,p,x,y){
 const top=p.class===4?-51:-44;
 text(c,p.name+(p.bot?' · BOT':''),x,y+top,13,p.id===id?'#ffe56a':'#fff');
 c.fillStyle='#32462c';c.fillRect(x-23,y+top+6,46,5);
 c.fillStyle=p.hp/p.max_hp>.3?'#9add61':'#ef5955';
 c.fillRect(x-23,y+top+6,46*p.hp/p.max_hp,5);
 if(p.stunned){const t=performance.now();for(let i=0;i<3;i++)text(c,'✦',x+Math.cos(t*.009+i*2.094)*15,y+top-13+Math.sin(t*.009+i*2.094)*4,12,'#ffe64a');}
}
function avatar(c,p,x,y,show=true){
 ArenaArt.characterShadow(c,x,y);
 ArenaArt.character(c,p,x,y);
 if(show)avatarLabel(c,p,x,y);
}
ArenaArt.warm();
function previewFrame(t=0){
 pc.clearRect(0,0,240,170);pc.save();pc.translate(120,91);pc.scale(1.66,1.66);
 ArenaArt.characterShadow(pc,0,0);
 ArenaArt.character(pc,{color,class:choice+1,aim:.3},0,0,{bob:t?Math.sin(t*.004)*1.1:0});
 pc.restore();
}
function lobby(){
 if(!$('classes').children.length){
  $('classes').replaceChildren(...classes.map((a,i)=>{
   const b=document.createElement('button');b.className='class';b.type='button';
   const cv=document.createElement('canvas');cv.width=cv.height=96;ArenaArt.character(cv.getContext('2d'),{class:i+1,color:i,aim:.3},48,53);
   const img=new Image();img.className='class-art';img.src=cv.toDataURL();img.alt='';
   const title=document.createElement('b');title.textContent=a.n;
   const info=document.createElement('small');info.textContent=a.hp+' HP · '+a.desc;
   const skill=document.createElement('span'),si=new Image();si.src=skillUrls[i+1];si.alt='';skill.append(si,document.createTextNode(a.skill));
   b.append(img,title,info,skill);b.onclick=()=>{choice=i;lobby();};return b;
  }));
  $('colors').replaceChildren(...colors.map((c,i)=>{const b=document.createElement('button');b.className='color';b.type='button';b.style.background=c;b.setAttribute('aria-label','Màu '+(i+1));b.onclick=()=>{color=i;lobby();};return b;}));
 }
 [...$('classes').children].forEach((b,i)=>{b.classList.toggle('active',i===choice);b.setAttribute('aria-pressed',String(i===choice));});
 [...$('colors').children].forEach((b,i)=>{b.classList.toggle('active',i===color);b.setAttribute('aria-pressed',String(i===color));});
 $('previewCaption').textContent=classes[choice].n+' · '+classes[choice].hp+' HP';
 try{localStorage.setItem('arenaChoice',String(choice));localStorage.setItem('arenaColor',String(color));}catch{}
 previewFrame();
}
$('random').onclick=()=>{$('name').value=['Thor Quên Búa','Caesar Béo','Pharaoh Ngủ Gật','Cleopatra Chill','Loki Cười Khẩy'][Math.floor(Math.random()*5)]};try{$('name').value=localStorage.getItem('arenaName')||$('name').value;const c=Number(localStorage.getItem('arenaChoice')),k=Number(localStorage.getItem('arenaColor'));if(Number.isInteger(c)&&c>=0&&c<4)choice=c;if(Number.isInteger(k)&&k>=0&&k<7)color=k;}catch{}lobby();
let guestToken=null,reconnectUntil=0,retryTimer=null,leaving=false,activeName=null;
try{guestToken=localStorage.getItem('arenaGuest')}catch{}
let activeRoomCode=null;
$('roomMode').onchange=()=>{$('createOptions').hidden=$('roomMode').value!=='private_create';$('joinOptions').hidden=$('roomMode').value!=='private_join';};
$('roomInfo').onclick=()=>{if(activeRoomCode)combatMessage('Mã mời: '+activeRoomCode);};
let profileOffset=0;
async function loadProfile(offset=0){
 $('profileStatus').textContent='Đang tải...';$('profileStats').replaceChildren();$('sessionHistory').replaceChildren();$('profilePrev').disabled=$('profileNext').disabled=true;
 if(!guestToken){$('profileStatus').textContent='Chơi một phiên để tạo hồ sơ.';return;}
 try{
  const res=await fetch('/api/me?limit=20&offset='+offset,{headers:{Authorization:'Bearer '+guestToken},cache:'no-store'});
  if(!res.ok)throw Error(res.status===401?'Phiên khách không còn hợp lệ':'Chưa đọc được hồ sơ');
  const data=await res.json(),p=data.profile;profileOffset=offset;
  $('profileStatus').textContent=(p.name||'Chiến binh')+' · Thống kê đã kết toán';
  for(const [label,value] of [['Kills',p.kills],['Deaths',p.deaths],['K/D',p.deaths?(p.kills/p.deaths).toFixed(2):'—'],['Assists',p.assists],['Chuỗi hạ gục',p.best_streak],['Phút chơi',Math.floor(p.playtime_seconds/60)]]){
   const d=document.createElement('div'),b=document.createElement('b');b.textContent=value;d.append(document.createTextNode(label),b);$('profileStats').append(d);
  }
  for(const s of data.sessions){const d=document.createElement('div');d.textContent=(s.private?'Phòng riêng':'Công khai')+' · '+s.kills+' K / '+s.deaths+' D / '+s.assists+' A · '+Math.max(0,Math.floor((s.ended-s.started)/60))+' phút · '+new Date(s.ended*1000).toLocaleDateString('vi-VN');$('sessionHistory').append(d);}
  if(!data.sessions.length)$('sessionHistory').textContent='Chưa có phiên chơi.';
  $('profilePrev').disabled=offset===0;$('profileNext').disabled=data.sessions.length<20;
 }catch(e){$('profileStatus').textContent=e.message||'Không đọc được hồ sơ';}
}
$('profileButton').onclick=()=>{$('profileDialog').showModal();void loadProfile();};
$('profileClose').onclick=()=>$('profileDialog').close();$('profilePrev').onclick=()=>loadProfile(Math.max(0,profileOffset-20));$('profileNext').onclick=()=>loadProfile(profileOffset+20);
function connect(retry=false){if(ws)return;if(!settings.muted)void ArenaAudio.enable();let name=retry&&activeName?activeName:$('name').value.trim();if(name.length<3){$('message').textContent='Tên cần ít nhất 3 ký tự';return;}const mode=retry?'resume':$('roomMode').value,code=$('roomCode').value.trim().toUpperCase(),capacity=Number($('roomCapacity').value);
if(!retry&&mode==='private_join'&&!/^[A-Z0-9]{6}$/.test(code)){$('message').textContent='Nhập mã mời 6 ký tự';return;}
if(!retry&&mode==='private_create'&&(!Number.isInteger(capacity)||capacity<2||capacity>30)){$('message').textContent='Số người phải từ 2 đến 30';return;}
activeName=name;leaving=false;$('join').disabled=true;$('message').textContent=retry?'Đang kết nối lại...':'Đang kết nối...';try{localStorage.setItem('arenaName',name)}catch{}ws=new WebSocket((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/ws/game');ws.binaryType='arraybuffer';ws.onopen=()=>ws.send(JSON.stringify({type:'join',version:1,name,class:choice+1,color,guest_token:guestToken,compact:true,mode,code,capacity,bots:$('roomBots').checked}));ws.onmessage=e=>{let data;try{data=JSON.parse(typeof e.data==='string'?e.data:new TextDecoder().decode(e.data))}catch{return;}if(data.type==='welcome'){eventMode=data.events===1;ArenaAudio.play('join');guestToken=data.guest_token;try{localStorage.setItem('arenaGuest',guestToken)}catch{}reconnectUntil=0;id=data.id;activeRoomCode=data.room_code||null;$('roomInfo').hidden=!activeRoomCode;$('roomInfo').textContent=activeRoomCode?'Mã mời: '+activeRoomCode:'';$('message').textContent='';$('lobby').hidden=true;$('hud').hidden=false;ArenaTouch.show(true);document.activeElement?.blur();seq=0;castId=0;return;}if(data.type==='error'){if(data.guest_token){guestToken=data.guest_token;try{localStorage.setItem('arenaGuest',guestToken)}catch{}}$('message').textContent=data.message;leaving=true;if(data.code==='AUTH_INVALID'){guestToken=null;try{localStorage.removeItem('arenaGuest')}catch{}}return;}if(!data.me)return;if(snap&&data.tick<=snap.tick)return;if(!Array.isArray(data.obstacles))data.obstacles=snap?.obstacles||[];if(!Array.isArray(data.scores))data.scores=snap?.scores||[];old=snap;snap=data;const arrived=performance.now();if(old)packetGap=packetGap?packetGap*.85+Math.abs(arrived-received-(data.tick-old.tick)*STEP)*.15:0;received=arrived;
let acknowledged=history.find(h=>h.seq===data.ack);
if(acknowledged){let sample=received-acknowledged.sent;ackMs=ackMs?ackMs*.85+sample*.15:sample;}
const reset=!local||!old||old.me.hp===0||data.me.hp===0;
history=history.filter(h=>h.seq>data.ack);
let predicted={...data.me.p};
if(!reset)for(const h of history)predicted=simulate(predicted,h.dx,h.dy,1/30,data.me);
if(reset||Math.hypot(local.x-predicted.x,local.y-predicted.y)>140){local=predicted;correction={x:0,y:0};if(reset){history=[];frameDebt=0;}renderLocal={...local};}
else{correction.x+=local.x-predicted.x;correction.y+=local.y-predicted.y;let n=Math.hypot(correction.x,correction.y);if(n>80){correction.x*=80/n;correction.y*=80/n;}local=predicted;}
timeline.push({tick:data.tick,players:new Map(data.players.map(p=>[p.id,p])),shots:new Map(data.shots.map(p=>[p.id,p]))});if(timeline.length>20)timeline.shift();if(eventMode)processEvents(data,old,received);else{
 for(const h of data.hits||[])if(!seenHits.has(h.id)){seenHits.add(h.id);ArenaFX.event({...h,kind:'damage',amount:h.damage},received,data.me.id,new Map());}
 if(seenHits.size>2048)seenHits.clear();
}
if(!old||old.me.hp!==data.me.hp||old.pickup!==data.pickup||received-lastHud>100){updateHud();lastHud=received;}};ws.onclose=()=>{let wasPlaying=!!id||reconnectUntil>0;ws=null;id=0;snap=null;ArenaTouch.show(false);activeRoomCode=null;$('roomInfo').hidden=true;old=null;local=null;history=[];timeline=[];renderTick=null;renderLocal=null;correction={x:0,y:0};frameDebt=0;ackMs=0;packetGap=0;frameSamples=[];frameP95=0;lastScoreKey='';keys.clear();castQueue=[];seenHits.clear();ArenaFX.reset();$('killFeed').replaceChildren();$('combatMessage').textContent='';toggleSettings(false);eventMode=false;$('hud').hidden=true;$('death').hidden=true;$('lobby').hidden=false;$('join').disabled=false;if(!leaving&&wasPlaying&&guestToken){if(!reconnectUntil)reconnectUntil=Date.now()+14000;if(Date.now()<reconnectUntil){$('message').textContent='Mất kết nối, đang thử kết nối lại...';$('join').disabled=true;retryTimer=setTimeout(()=>connect(true),1000);return;}}reconnectUntil=0;if(!leaving)$('message').textContent='Đã ngắt kết nối. Vào lại đấu trường.';else if(!$('message').textContent||$('message').textContent==='Đang kết nối...')$('message').textContent='';};ws.onerror=()=>{$('message').textContent='Không kết nối được server.';};}
$('join').onclick=()=>connect();$('leave').onclick=()=>{leaving=true;reconnectUntil=0;clearTimeout(retryTimer);if(ws?.readyState===1){ws.send(JSON.stringify({type:'leave'}));ws.close();}};
function moveInput(){let x=Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft')),y=Number(keys.has('s')||keys.has('arrowdown'))-Number(keys.has('w')||keys.has('arrowup'));const t=ArenaTouch.move();x+=t.x;y+=t.y;let l=Math.max(1,Math.hypot(x,y));return [x/l,y/l];}
function simulate(p,x,y,dt,me){if(!me.hp||me.stunned)return p;let speed=classes[me.class-1].speed*(me.slowed?.65:1)*(me.boosted?1.3:1);p={x:Math.max(22,Math.min(3978,p.x+x*speed*dt)),y:Math.max(22,Math.min(3978,p.y+y*speed*dt))};for(let i=0;i<3;i++){for(const o of snap.obstacles){if(o.kind===3)continue;let dx=p.x-o.p.x,dy=p.y-o.p.y,min=o.r+22;if(dx*dx+dy*dy<min*min){let l=Math.hypot(dx,dy);p.x=o.p.x+(l?dx/l:1)*min;p.y=o.p.y+(l?dy/l:0)*min;}}p.x=Math.max(22,Math.min(3978,p.x));p.y=Math.max(22,Math.min(3978,p.y));}return p;}
let castQueue=[];
function cast(slot){
 if(ws?.readyState===1&&snap?.me.hp&&$('settings').hidden&&castQueue.length<3){castQueue.push(slot);requestUntil=performance.now()+110;$('slots').children[slot-1].classList.add('request');}
}
ArenaTouch.init(cast);
function send(){if(ws?.readyState!==1||!snap||!local||ws.bufferedAmount>65536)return;let [x,y]=moveInput();const touchAim=ArenaTouch.aim();aim=touchAim?.angle??Math.atan2(mouse.y+cam.y-local.y,mouse.x+cam.x-local.x);let slot=castQueue.shift()||0;let next=++seq;ws.send(JSON.stringify({seq:next,x,y,aim,distance:touchAim?.distance??Math.min(350,Math.hypot(mouse.x+cam.x-local.x,mouse.y+cam.y-local.y)),cast:slot,cast_id:slot?++castId:0}));history.push({seq:next,dx:x,dy:y,sent:performance.now()});if(history.length>90)history.shift();local=simulate(local,x,y,1/30,snap.me);lastSent=performance.now();}
// Network uses fixed steps, but the displayed position advances every frame.
function advanceLocal(dt){
 if(!snap||!local)return;
 frameDebt+=Math.min(dt,100);
 let steps=0;
 while(frameDebt>=STEP&&steps++<3){send();frameDebt-=STEP;}
 frameDebt=Math.min(frameDebt,STEP);
 const [x,y]=moveInput(),p=simulate(local,x,y,frameDebt/1000,snap.me);
 const decay=Math.exp(-dt/75);
 correction.x*=decay;correction.y*=decay;
 renderLocal={x:p.x+correction.x,y:p.y+correction.y};
 aim=ArenaTouch.aim()?.angle??Math.atan2(mouse.y+cam.y-renderLocal.y,mouse.x+cam.x-renderLocal.x);
}
// Advance on server ticks, not on arrival times: packet jitter no longer resets interpolation.
function interpolation(dt){
 if(!timeline.length)return null;
 const newest=timeline[timeline.length-1].tick,target=newest-4;
 if(renderTick===null||Math.abs(renderTick-target)>10)renderTick=target;
 else renderTick=Math.min(newest+2,renderTick+dt*0.03*Math.max(.85,Math.min(1.15,1+(target-renderTick)*.04)));
 while(timeline.length>2&&timeline[1].tick<=renderTick)timeline.shift();
 const a=timeline[0],b=timeline[1]||a,span=b.tick-a.tick;
 return {a,b,f:span?Math.max(0,Math.min(1.5,(renderTick-a.tick)/span)):0};
}
function remotePos(p,interp,key){
 if(!interp)return p.p;
 const a=interp.a[key].get(p.id),b=interp.b[key].get(p.id);
 if(!a||!b)return p.p;
 if(Math.hypot(a.p.x-b.p.x,a.p.y-b.p.y)>180)return b.p;
 return {x:a.p.x+(b.p.x-a.p.x)*interp.f,y:a.p.y+(b.p.y-a.p.y)*interp.f};
}
addEventListener('keydown',e=>{if(!snap||!$('settings').hidden||['INPUT','SELECT','BUTTON'].includes(e.target?.tagName))return;let k=e.key.toLowerCase();if([' ','arrowup','arrowdown','arrowleft','arrowright'].includes(k))e.preventDefault();if(k===' '&&!e.repeat)cast(2);keys.add(k)});addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));addEventListener('blur',()=>{keys.clear();castQueue=[];});document.addEventListener('visibilitychange',()=>{keys.clear();castQueue=[];frameDebt=0;if(document.hidden)send();});setInterval(()=>{if(document.hidden)send();},1000);canvas.addEventListener('mousemove',e=>{mouse.x=(e.clientX-offsetX)/scale;mouse.y=(e.clientY-offsetY)/scale;});canvas.addEventListener('mousedown',e=>{if(ArenaTouch.mobile)return;if(e.button===0)cast(1);if(e.button===2)cast(2);});canvas.addEventListener('contextmenu',e=>e.preventDefault());
function updateHud(){let m=snap.me;if(activeRoomCode)$('roomInfo').textContent=(snap.owner===id?'Chủ phòng · ':'')+'Mã mời: '+activeRoomCode;$('playerName').textContent=m.name;$('kills').textContent='Hạ '+m.kills;$('hpFill').style.width=(m.hp/m.max_hp*100)+'%';$('hpText').textContent=m.hp+' / '+m.max_hp+(m.shield?' +'+m.shield:'');skillIcon($('pickupIcon'),snap.pickup);$('pickupName').textContent=skills[snap.pickup]?.[0]||'Nhặt skill trên map';skillIcon($('classIcon'),m.class);$('className').textContent=classes[m.class-1].skill;$('cd').textContent=snap.cooldown?(snap.cooldown/30).toFixed(1)+'s':'OK';
 const [pick,klass]=$('slots').children;
 pick.classList.toggle('ready',!!snap.pickup&&!m.stunned&&!!m.hp);klass.classList.toggle('ready',!snap.cooldown&&!m.stunned&&!!m.hp);
 pick.classList.toggle('blocked',m.stunned);klass.classList.toggle('blocked',m.stunned);klass.classList.toggle('cooling',!!snap.cooldown);
 klass.style.setProperty('--cool',Math.min(100,snap.cooldown/[60,90,105,120][m.class-1]*100)+'%');let scoreKey=JSON.stringify(snap.scores.slice(0,8));if(scoreKey!==lastScoreKey){lastScoreKey=scoreKey;$('scores').replaceChildren(...snap.scores.slice(0,8).map((s,i)=>{let d=document.createElement('div');if(s.id===id)d.className='self';let a=document.createElement('span'),b=document.createElement('span');a.textContent=(i+1)+'. '+s.name+(s.bot&&!s.name.includes('[Bot]')?' · BOT':'');b.textContent=String(s.kills);d.append(a,b);return d;}));}$('death').hidden=m.hp!==0;$('respawn').textContent='Hồi sinh sau '+Math.ceil(snap.respawn/30)+' giây';}
let grassPattern=null;
function ground(){
 if(grassPattern)return grassPattern;
 const tile=document.createElement('canvas');tile.width=tile.height=1000;const c=tile.getContext('2d');
 for(let x=0;x<1000;x+=100)for(let y=0;y<1000;y+=100){
 c.fillStyle=((x+y)/100)%2?'#73bf5b':'#79c263';c.fillRect(x,y,100,100);
 const seed=((x/100)*73+(y/100)*137+19)%97;
 if(seed%3!==0){
  const gx=x+13+seed%54,gy=y+30+(seed*3)%56;
  c.strokeStyle='#4b9b3c';c.lineWidth=2.5;c.lineCap='round';c.beginPath();
  for(let i=0;i<4;i++){c.moveTo(gx+i*5,gy);c.lineTo(gx+2+i*5,gy-8-(seed+i)%7);}
  c.stroke();
 }
 if(seed%4===0){
  const dx=x+20+(seed*7)%60,dy=y+14+(seed*11)%65;
  // Tiny flowers, deliberately unlike the large interactive pickups.
  circle(c,dx,dy,3.1,['#ffe9a2','#f8d4e2','#eef5d9','#e3c8f8'][Math.floor(seed/4)%4]);
  circle(c,dx,dy,1.1,'#fff7d6');
 }
 }
 grassPattern=ctx.createPattern(tile,'repeat');return grassPattern;
}
function draw(t){requestAnimationFrame(draw);let dt=Math.max(1,t-lastFrame);fps=fps*.95+(1000/dt)*.05;lastFrame=t;if(snap){frameSamples.push(dt);if(frameSamples.length>120)frameSamples.shift();}advanceLocal(dt);const interp=interpolation(dt);let w=innerWidth,h=innerHeight,dpr=Math.min(devicePixelRatio||1,1.5,Math.sqrt(ArenaFX.budget().pixels/(w*h)));if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}scale=Math.min(w/1600,h/900);offsetX=(w-1600*scale)/2;offsetY=(h-900*scale)/2;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#315d34';ctx.fillRect(0,0,w,h);ctx.save();ctx.translate(offsetX,offsetY);ctx.scale(scale,scale);ctx.beginPath();ctx.rect(0,0,1600,900);ctx.clip();if(renderLocal){cam.x=Math.max(0,Math.min(2400,renderLocal.x-800));cam.y=Math.max(0,Math.min(3100,renderLocal.y-450));}else{cam.x=1200;cam.y=1550;}const shake=ArenaFX.camera(t);ctx.translate(-cam.x+shake.x,-cam.y+shake.y);ctx.fillStyle=ground();ctx.fillRect(cam.x-8,cam.y-8,1616,916);
if(snap){const visible=p=>p.x>=cam.x-180&&p.x<=cam.x+1780&&p.y>=cam.y-180&&p.y<=cam.y+1080;
const props=snap.obstacles.filter(o=>visible(o.p));
const actors=[];
for(const p of snap.players){const q=remotePos(p,interp,'players');if(visible(q))actors.push({p,x:q.x,y:q.y});}
if(snap.me.hp&&renderLocal)actors.push({p:{...snap.me,aim},x:renderLocal.x,y:renderLocal.y});
for(const o of props)ArenaArt.propShadow(ctx,o);
for(const a of actors)ArenaArt.characterShadow(ctx,a.x,a.y);
for(const o of props)if(o.kind>=2)ArenaArt.obstacle(ctx,o,t);
for(const p of snap.pickups){if(!visible(p.p))continue;let {x,y}=p.p;ArenaFX.pickup(ctx,p,t);text(ctx,skills[p.skill]?.[0]||'',x,y+35,12);}
// Tree canopy depth uses world Y; bushes and round stone/fountain are ground layer.
const depth=props.filter(o=>o.kind<2).map(o=>({y:o.p.y,o}));
for(const a of actors)depth.push(a);
depth.sort((a,b)=>a.y-b.y);
for(const item of depth){if(item.o)ArenaArt.obstacle(ctx,item.o,t);else ArenaArt.character(ctx,item.p,item.x,item.y,ArenaFX.pose(item.p,item.x,item.y,t));}
for(const shot of snap.shots){const {x,y}=remotePos(shot,interp,'shots');if(visible({x,y}))ArenaFX.projectile(ctx,shot,x,y,t,renderTick??snap.tick);}
ArenaFX.draw(ctx,t,(c,p)=>ArenaArt.character(c,p,0,0));for(const a of actors)avatarLabel(ctx,a.p,a.x,a.y);
if(t>combatUntil&&$('combatMessage').textContent)$('combatMessage').textContent='';
if(requestUntil&&t>requestUntil){for(const slot of $('slots').children)slot.classList.remove('request');requestUntil=0;}
ctx.strokeStyle='#ded1ac';ctx.lineWidth=14;ctx.strokeRect(0,0,4000,4000);if(t-lastMap>100){lastMap=t;let mc=$('minimap').getContext('2d');mc.clearRect(0,0,170,120);mc.fillStyle='#244b30';mc.fillRect(0,0,170,120);for(const p of snap.pickups){mc.fillStyle='#ffdc4b';mc.fillRect(p.p.x/4000*170,p.p.y/4000*120,2,2);}for(const p of snap.players){const x=p.p.x/4000*170,y=p.p.y/4000*120;if(p.bot){mc.fillStyle='#f9b466';mc.fillRect(x-1.5,y-1.5,3,3);}else circle(mc,x,y,2.5,'#ff6262');}mc.strokeStyle='#cde8b999';mc.strokeRect(cam.x/4000*170,cam.y/4000*120,1600/4000*170,900/4000*120);if(renderLocal)circle(mc,renderLocal.x/4000*170,renderLocal.y/4000*120,3.5,'#b0ff48');}if(t-lastNet>500){lastNet=t;let ordered=[...frameSamples].sort((a,b)=>a-b);frameP95=ordered[Math.floor((ordered.length-1)*.95)]||0;$('net').textContent=Math.round(fps)+' FPS · p95 '+frameP95.toFixed(1)+'ms · ACK '+Math.round(ackMs)+'ms · jitter '+Math.round(packetGap)+'ms · '+snap.online+' người thật · '+snap.scores.filter(p=>p.bot).length+' bot · Phòng '+snap.room;}}else{if(!$('lobby').hidden)previewFrame(t);for(let i=0;i<18;i++){let x=cam.x+((i*293)%1500)+50,y=cam.y+((i*179)%850)+20;const o={p:{x,y},r:i%5===4?72:30+i%5*4,kind:i%5};ArenaArt.propShadow(ctx,o);ArenaArt.obstacle(ctx,o,t);}}
ctx.restore();}
requestAnimationFrame(draw);