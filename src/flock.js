import * as T from 'three';
import {createDragon} from './dragon.js';
import {createWestern} from './western.js';

// The same articulated dragons as the hero, with lower tessellation and merged
// rigid detail. Keep two readable silhouettes and one distant, mist-softened dragon.
const formation=[
 {x:-6,y:10.8,z:-17,scale:.56,yaw:-.42,phase:5.2,lod:1},
 {x:17,y:12.5,z:-22,scale:.53,yaw:.38,phase:13.1,lod:1},
 {x:3,y:19.8,z:-48,scale:.47,yaw:-.6,phase:20.8,lod:2}
];
const portrait=[
 {x:-3,y:8.8,z:-24,scale:.48},
 {x:10,y:14.5,z:-31,scale:.49},
 {x:1,y:20.8,z:-49,scale:.43}
];
function mistTexture(){
 const c=document.createElement('canvas');c.width=256;c.height=128;
 const ctx=c.getContext('2d');
 for(let i=0;i<19;i++){const x=27+(i*71)%202,y=40+(i*29)%48,r=19+(i*13)%31;
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,'rgba(205,221,226,.13)');g.addColorStop(1,'rgba(205,221,226,0)');
  ctx.fillStyle=g;ctx.fillRect(0,0,256,128);
 }
 return new T.CanvasTexture(c);
}
const palettes={eastern:["champagne","ice","ivory"],western:["ember","violet","obsidian"]};
export function createFlock(scene){
 const root=new T.Group();scene.add(root);
 const sets={};let active='eastern';
 const texture=mistTexture(),mist=[];
 for(let i=0;i<3;i++){
  const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,color:0xc0d1d3,opacity:.50,transparent:true,depthWrite:false}));
  root.add(sprite);mist.push(sprite);
 }
 function select(species){
  active=species;
  for(const set of Object.values(sets))set.root.visible=false;
  if(!sets[species]){
   const group=new T.Group();root.add(group);
   const build=species==='eastern'?createDragon:createWestern;
   const items=formation.map((config,i)=>{
    const anchor=new T.Group();group.add(anchor);
    const model=build(anchor,{lod:config.lod,palette:palettes[species][i]});
    return {anchor,model,config,lastTime:-Infinity};
   });
   sets[species]={root:group,items};
  }
  sets[species].root.visible=true;
 }
 function update(t,hero,high,mobile){
  const items=sets[active].items,h=scene.worldToLocal(hero.headPosition());
  items.forEach(({anchor,model,config},i)=>{
   const pose=mobile?portrait[i]:config;
   const a=t*Math.PI*2/30+config.phase;
   anchor.position.set(h.x*.30+pose.x+3.1*Math.sin(a),pose.y+1.35*Math.sin(a*2),pose.z+2.8*Math.cos(a));
   anchor.scale.setScalar(pose.scale);
   anchor.rotation.set(.11*Math.sin(a),config.yaw+.18*Math.sin(a),.16*Math.sin(a*2));
   const item=items[i],interval=config.lod===2?1/16:high?1/30:1/24;
   if(Math.abs(t-item.lastTime)>=interval||!Number.isFinite(item.lastTime)){
    model.update((t+config.phase)%30,0,0,{yaw:.15*Math.sin(a),pitch:.04*Math.cos(a)});
    item.lastTime=t;
   }
   // Keep cloud wisps between the observer and the distant formation, never on the hero.
   const cloud=mist[i];
   cloud.position.set(anchor.position.x-(active==='eastern'?3:1),anchor.position.y-1.35,anchor.position.z+4.5);
   cloud.scale.set(i===2?24:17,i===2?6:4,1);
   cloud.material.opacity=i===2?.69:.34;
  });
  return items.length+1;
 }
 select(active);
 return {select,update,positions:()=>sets[active].items.map(({anchor})=>anchor.position.toArray()),detail:()=>sets[active].items.map(({config})=>config.lod),palettes:()=>palettes[active]};
}
