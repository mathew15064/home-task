'use strict';
// Original, short synthesized effects; no assets, audio engine or autoplay.
const ArenaAudio=(()=>{
 let ctx=null,master=null,active=0,volume=.65,muted=true;
 const profiles={
  electric:[[1050,180,.09,'sawtooth'],[530,260,.08,'triangle',.035]],
  blade:[[600,140,.12,'triangle'],[190,70,.1,'sine',.03]],
  wind:[[210,480,.16,'triangle'],[370,100,.15,'sine',.045]],
  fire:[[160,48,.17,'sawtooth'],[380,100,.09,'triangle']],
  ice:[[840,440,.12,'sine'],[1100,700,.1,'triangle',.035]],
  poison:[[270,170,.18,'sine'],[180,290,.09,'triangle',.04]],
  bomb:[[95,32,.27,'triangle'],[170,42,.16,'sawtooth']],
  shield:[[560,800,.13,'sine'],[830,550,.14,'triangle',.04]],
  heal:[[430,650,.13,'sine'],[660,900,.18,'sine',.09]],
  pickup:[[480,730,.09,'sine'],[730,1100,.13,'sine',.065]],
  hit:[[155,55,.1,'triangle']],
  kill:[[350,490,.12,'triangle'],[490,720,.13,'triangle',.09],[720,960,.18,'sine',.18]],
  death:[[330,110,.22,'triangle']],
  reject:[[135,95,.07,'sine']],
  join:[[310,480,.12,'sine'],[480,700,.13,'triangle',.08]]
 };
 const skillGroups=['','electric','blade','wind','blade','fire','wind','blade','ice','electric','wind','heal','poison','bomb','shield','wind','poison'];
 function configure(s){volume=Math.max(0,Math.min(1,s.volume));muted=!!s.muted;if(master)master.gain.setTargetAtTime(muted?0:volume,ctx.currentTime,.02);}
 async function enable(){
  try{if(!ctx){ctx=new (window.AudioContext||window.webkitAudioContext)();master=ctx.createGain();master.gain.value=muted?0:volume;master.connect(ctx.destination);}let timer;try{return await Promise.race([ctx.resume().then(()=>ctx.state==='running'),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),2500)})]);}finally{clearTimeout(timer);}}catch{return false;}
 }
 function play(group,strength=1){
  if(muted||!ctx||ctx.state!=='running'||!strength)return;
  const profile=profiles[group]||profiles.hit;
  for(const [f,to,d,type,delay=0] of profile){
   if(active>=16)break;
   const now=ctx.currentTime+delay,o=ctx.createOscillator(),g=ctx.createGain(),amp=Math.max(.001,.09*strength);
   o.type=type;o.frequency.setValueAtTime(f,now);o.frequency.exponentialRampToValueAtTime(to,now+d);
   g.gain.setValueAtTime(.001,now);g.gain.linearRampToValueAtTime(amp,now+.008);g.gain.exponentialRampToValueAtTime(.001,now+d);
   o.connect(g);g.connect(master);active++;o.onended=()=>{active--;o.disconnect();g.disconnect();};o.start(now);o.stop(now+d+.01);
  }
 }
 function event(e,me){
  const self=e.target===me.id||e.source===me.id,dist=Math.hypot(e.p.x-me.p.x,e.p.y-me.p.y),strength=self?1:Math.max(0,.55*(1-dist/700));
  if(e.kind==='reject'){if(self)play('reject',.6);return;}
  if(e.kind==='pickup'){if(self)play('pickup');return;}
  if(e.kind==='death'){if(e.source===me.id)play('kill');else if(e.target===me.id)play('death');return;}
  if(e.kind==='respawn'){if(self)play('join');return;}
  if(e.kind==='damage')play(e.absorbed&&!e.amount?'shield':'hit',strength);
  if(e.kind==='impact')play(skillGroups[e.skill],strength*.6);
  if(e.kind==='cast'&&![11,14,15].includes(e.skill))play(skillGroups[e.skill],strength*.75);
  if(e.kind==='heal'||e.kind==='shield'||e.kind==='boost')play(skillGroups[e.skill],strength);
 }
 return {configure,enable,play,event,state:()=>({muted,volume,active,context:ctx?.state||'none'})};
})();
