'use strict';
// Presentation only. Damage, cooldown, inventory and visibility come from Rust.
const ArenaFX=(()=>{
 const palette=['','#ffe24b','#d7e4eb','#deb773','#dd7164','#fa7733','#25bfee','#b2a296','#8eeaff','#fff360','#dce4dc','#69d384','#85b443','#e74c3c','#63b9fa','#eab047','#9b56d4'];
 const radii={3:100,5:110,10:100,12:90,13:140,16:110};
 const caps={low:{pixels:900000,particles:80},balanced:{pixels:1600000,particles:180},high:{pixels:2073600,particles:300}};
 const sprites=new Map(),particles=[],rings=[],labels=[],motions=new Map(),deaths=[];
 let shake=-1000,settings={quality:'balanced',shake:true},last=0;
 function configure(s){settings=s;}
 function budget(){return caps[settings.quality]||caps.balanced;}
 function circle(c,x,y,r,fill,stroke,w=2){c.beginPath();c.arc(x,y,r,0,Math.PI*2);if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=w;c.stroke();}}
 function path(c,fill,stroke,points,w=2){c.beginPath();for(const [i,p] of points.entries()){if(!i)c.moveTo(...p);else c.lineTo(...p);}c.closePath();if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=w;c.stroke();}}
 function stroke(c,color,width,build){c.beginPath();build(c);c.strokeStyle=color;c.lineWidth=width;c.lineCap='round';c.lineJoin='round';c.stroke();}
 function glyph(c,id){
  const col=palette[id],white='#fff5db',dark='#394c43';
  switch(id){
   case 1:case 9:
    path(c,col,'#d99b1d',[[-18,-6],[-1,-17],[-4,-4],[18,-10],[3,16],[6,3],[-15,9]],1.7);
    stroke(c,white,2.5,c=>{c.moveTo(-13,-3);c.lineTo(-1,-12);c.lineTo(-3,0);c.lineTo(11,-5);});if(id===9)circle(c,0,0,20,null,'#fff5b280',2);break;
   case 2:
    stroke(c,'#9a7045',5,c=>{c.moveTo(-23,0);c.lineTo(10,0);});
    path(c,'#dce8eb','#657f8b',[[8,-8],[23,0],[8,8],[12,0]],2);stroke(c,'#fff',1.6,c=>{c.moveTo(11,-4);c.lineTo(20,0);});break;
   case 3:case 10:case 16:
    for(let i=0;i<3;i++)stroke(c,i===1?white:col,4.5,c=>{c.ellipse(-6+i*5,7-i*7,17-i*3,6+i, -.15,0,Math.PI*1.8);});
    if(id===16){circle(c,0,0,7,'#4b286d','#dc99ff');}break;
   case 4:
    stroke(c,'#a98052',5,c=>{c.moveTo(-18,0);c.lineTo(18,0);});
    path(c,'#dbe3e5','#a15c57',[[0,-5],[-8,-18],[10,-17],[15,-8],[10,0],[15,8],[10,17],[-8,18],[0,5]],2);break;
   case 5:
    path(c,'#f36b27','#b64422',[[-20,6],[-11,-11],[-4,-7],[4,-18],[15,-10],[20,0],[12,13],[-4,15]],2);circle(c,7,0,9,'#ffcd4b');circle(c,10,-2,5,white);break;
   case 6:
    stroke(c,'#118ab9',10,c=>{c.arc(0,0,17,-1.35,1.35);});stroke(c,'#a8f0ff',5,c=>{c.arc(0,0,17,-1.25,1.25);});stroke(c,'#d7fcff',2,c=>{c.arc(-5,0,13,-1.1,1.1);});break;
   case 7:
    path(c,'#a99e8a','#716b5e',[[-17,-9],[-6,-18],[11,-15],[19,-2],[12,13],[-6,17],[-18,7]],2);path(c,'#cfc4ab',null,[[-14,-8],[-5,-14],[10,-10],[3,0],[-8,2]]);stroke(c,'#726b5d',2,c=>{c.moveTo(3,0);c.lineTo(7,8);c.lineTo(12,13);});break;
   case 8:
    path(c,'#b0f5ff','#4389b6',[[-18,0],[-2,-8],[2,-16],[21,0],[2,16],[-2,8]],2);path(c,'#eefcff',null,[[-10,0],[2,-10],[17,0]]);break;
   case 11:
    circle(c,0,0,17,'#47bd62','#227c46');path(c,white,null,[[-5,-12],[5,-12],[5,-5],[12,-5],[12,5],[5,5],[5,12],[-5,12],[-5,5],[-12,5],[-12,-5],[-5,-5]]);break;
   case 12:
    circle(c,-9,4,11,'#779f40','#557b31');circle(c,6,-6,12,'#96c34c','#557b31');circle(c,9,8,9,'#63863d');circle(c,3,-9,4,'#d3ec83');break;
   case 13:
    circle(c,0,3,15,'#363e43','#202d33');circle(c,-5,-2,6,'#66757b');stroke(c,'#bc9d65',3,c=>{c.moveTo(4,-11);c.quadraticCurveTo(9,-19,15,-16);});circle(c,15,-16,4,'#ffb52f');circle(c,15,-16,1.7,'#fff4b3');break;
   case 14:
    path(c,'#6bcaf7','#27679e',[[-16,-12],[0,-18],[16,-12],[13,6],[0,19],[-13,6]],2);path(c,'#b3ebff',null,[[0,-12],[10,-8],[8,4],[0,12]]);break;
   case 15:
    path(c,'#f6ba4a','#a16f27',[[-18,3],[-7,-5],[-7,-15],[5,-15],[9,-4],[20,0],[20,10],[-18,10]],2);stroke(c,white,2,c=>{c.moveTo(-3,-9);c.lineTo(6,-9);c.moveTo(-2,-4);c.lineTo(8,-4);});break;
  }
 }
 function sprite(id){
  if(!sprites.has(id)){const cv=document.createElement('canvas');cv.width=cv.height=112;const c=cv.getContext('2d');c.scale(2,2);c.translate(28,28);glyph(c,id);sprites.set(id,cv);}
  return sprites.get(id);
 }
 function icon(c,id,x,y,size=36){if(id>0&&id<=16)c.drawImage(sprite(id),x-size/2,y-size/2,size,size);}
 function iconUrl(id){return sprite(id).toDataURL();}
 function warm(){for(let i=1;i<=16;i++)sprite(i);}
 function projectile(c,shot,x,y,t,tick){
  const id=shot.skill,angle=Math.atan2(shot.v?.y||0,shot.v?.x||0);
  if(id===13){
   const remaining=shot.explode_at?Math.max(0,Math.min(36,shot.explode_at-tick)):18;
   circle(c,x,y,140,'#e4572625','#ffd388',2);
   circle(c,x,y,140*(1-remaining/36),null,'#ed873a',2);
   icon(c,id,x,y,48);return;
  }
  c.save();c.translate(x,y);c.rotate(angle);
  const col=palette[id];
  if(settings.quality!=='low'){stroke(c,col+'65',id===6?12:6,c=>{c.moveTo(-35,0);c.lineTo(-5,0);});}
  if([4,7,10,16].includes(id))c.rotate(t*.009);
  icon(c,id,0,0,[3,6,10,16].includes(id)?72:58);
  c.restore();
 }
 function pickup(c,item,t){
  const {x,y}=item.p,col=palette[item.skill],bob=Math.sin(t*.004+item.id)*2;
  circle(c,x,y,27,col+'35');circle(c,x,y+bob,20,'#fff9e8',col,3);
  icon(c,item.skill,x,y+bob,36);
 }
 function addRing(e,t){const max=radii[e.skill]||30;if(rings.length>=64)rings.shift();rings.push({p:e.p,skill:e.skill,t,max,life:e.kind==='impact'?420:330,kind:e.kind});}
 function burst(e,t){
  const cap=budget().particles,n=Math.min(settings.quality==='low'?5:settings.quality==='high'?14:9,cap-particles.length);
  for(let i=0;i<n;i++){const a=(i/n)*Math.PI*2+e.id*.73,s=45+(i%4)*24;particles.push({x:e.p.x,y:e.p.y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,t,life:280+i%3*50,c:palette[e.skill]||'#fff0ab'});}
 }
 function label(e,t,txt,color){if(labels.length>=48)labels.shift();labels.push({p:e.p,t,txt,color});}
 function motion(id){if(!motions.has(id))motions.set(id,{last:0,x:0,y:0,moving:0,cast:-1000,hit:-1000,spawn:0});return motions.get(id);}
 function event(e,t,me,visibleActors){
  const self=e.target===me,source=e.source===me;
  switch(e.kind){
   case 'cast':if(e.source&&visibleActors.has(e.source))motion(e.source).cast=t;break;
   case 'damage':
    if(e.target&&visibleActors.has(e.target))motion(e.target).hit=t;
    if(e.amount)label(e,t,'-'+e.amount,'#ff6458');
    if(e.absorbed)label(e,t,'KHIÊN '+e.absorbed,'#9ce9ff');
    burst(e,t);if(self||source)shake=t;break;
   case 'impact':addRing(e,t);burst(e,t);break;
   case 'heal':label(e,t,'+'+e.amount,'#a1ff8d');addRing(e,t);burst(e,t);break;
   case 'pickup':label(e,t,'NHẶT SKILL','#fff0a5');burst(e,t);break;
   case 'shield':case 'boost':addRing(e,t);break;
   case 'respawn':if(visibleActors.has(e.target))motion(e.target).spawn=t;addRing(e,t);break;
   case 'death':burst(e,t);addRing(e,t);{const p=visibleActors.get(e.target);if(p){if(deaths.length>=12)deaths.shift();deaths.push({p:{...p},x:e.p.x,y:e.p.y,t});}}break;
  }
 }
 function pose(p,x,y,t){
  const m=motion(p.id);if(m.last){const moved=Math.hypot(x-m.x,y-m.y);m.moving=m.moving*.75+Math.min(1,moved*.35)*.25;}
  m.x=x;m.y=y;m.last=t;const cast=Math.max(0,1-(t-m.cast)/150),hit=Math.max(0,1-(t-m.hit)/120),spawn=m.spawn?Math.max(0,1-(t-m.spawn)/450):0;
  return {bob:Math.sin(t*(.005+m.moving*.012)+p.id)*(.8+2*m.moving),tilt:Math.sin(t*.015+p.id)*m.moving*.065,stretch:cast*.10+hit*.09,flash:t-m.hit<80,blink:(t+p.id*197)%3900<100,alpha:spawn?1-spawn*.4:1,reach:cast*7};
 }
 function draw(c,t,drawDead){
  for(let i=rings.length-1;i>=0;i--){const e=rings[i],f=(t-e.t)/e.life;if(f>=1){rings.splice(i,1);continue;}c.save();c.globalAlpha=(1-f)*.8;circle(c,e.p.x,e.p.y,Math.max(5,e.max*f),null,palette[e.skill]||'#fff8da',3);c.restore();}
  for(let i=particles.length-1;i>=0;i--){const p=particles[i],f=(t-p.t)/p.life;if(f>=1||i>=budget().particles){particles.splice(i,1);continue;}c.save();c.globalAlpha=1-f;circle(c,p.x+p.vx*(t-p.t)/1000,p.y+p.vy*(t-p.t)/1000,3*(1-f)+1,p.c);c.restore();}
  for(let i=labels.length-1;i>=0;i--){const l=labels[i],f=(t-l.t)/700;if(f>=1){labels.splice(i,1);continue;}c.save();c.globalAlpha=Math.min(1,(1-f)*3);c.font='bold 19px system-ui';c.textAlign='center';c.lineWidth=3;c.strokeStyle='#34442e';c.strokeText(l.txt,l.p.x,l.p.y-39-38*f);c.fillStyle=l.color;c.fillText(l.txt,l.p.x,l.p.y-39-38*f);c.restore();}
  for(let i=deaths.length-1;i>=0;i--){const e=deaths[i],f=(t-e.t)/350;if(f>=1){deaths.splice(i,1);continue;}c.save();c.translate(e.x,e.y);c.globalAlpha=1-f;c.scale(1-f*.8,1-f*.8);drawDead(c,e.p);c.restore();}
  if(t-last>1000){last=t;for(const [id,m] of motions)if(t-m.last>1000)motions.delete(id);}
 }
 function camera(t){if(!settings.shake||settings.quality==='low'||t-shake>=140)return {x:0,y:0};const a=(1-(t-shake)/140)*4;return {x:Math.sin(t*.12)*a,y:Math.cos(t*.15)*a};}
 function reset(){particles.length=rings.length=labels.length=deaths.length=0;motions.clear();shake=-1000;}
 return {configure,budget,warm,icon,iconUrl,projectile,pickup,event,pose,draw,camera,reset,cacheCount:()=>sprites.size};
})();
