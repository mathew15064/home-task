'use strict';
// Visual-only sprites in world units. No gameplay state is owned by this module.
const ArenaArt = (() => {
  const bodies = new Map(), terrain = new Map();
  const palette = ['#24afe7','#ef5350','#62b967','#ffa426','#a24bc0','#ed4083','#1ac3cf'];
  const ink = '#303a30';
  const TAU = Math.PI*2;
  function disk(c,x,y,r,fill,stroke,width=2) {
    c.beginPath(); c.arc(x,y,r,0,TAU); c.fillStyle=fill; c.fill();
    if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
  }
  function oval(c,x,y,rx,ry,fill) {
    c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.fillStyle=fill;c.fill();
  }
  function shape(c,fill,stroke,width,build) {
    c.beginPath();build(c);c.closePath();c.fillStyle=fill;c.fill();
    if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke();}
  }
  function line(c,color,width,build) {
    c.beginPath();build(c);c.strokeStyle=color;c.lineWidth=width;
    c.lineCap='round';c.lineJoin='round';c.stroke();
  }
  function cachedCanvas(size,paint) {
    const canvas=document.createElement('canvas');canvas.width=canvas.height=size*2;
    const c=canvas.getContext('2d');c.scale(2,2);c.translate(size/2,size/2);
    paint(c);return canvas;
  }
  function helmet(c,kind) {
    if(kind===1){
      // Golden laurel, matching the compact smiling Greek silhouette.
      line(c,'#b48229',5,c=>c.arc(0,-2,21,Math.PI*1.14,Math.PI*1.86));
      line(c,'#ffd65b',3,c=>c.arc(0,-3,21,Math.PI*1.14,Math.PI*1.86));
      for(const d of [-1,1]){
        for(let i=0;i<3;i++){
          c.save();c.translate(d*(7+i*4),-25+i*3);c.rotate(d*(.7+i*.18));
          oval(c,0,0,2.8,5.3,i===1?'#fff0a0':'#f9cf45');c.restore();
        }
      }
    } else if(kind===2){
      shape(c,'#a8b5bb','#56636a',2,c=>{c.moveTo(-21,-9);c.quadraticCurveTo(-25,-27,0,-29);c.quadraticCurveTo(25,-27,21,-9);c.lineTo(12,-17);c.lineTo(-12,-17);});
      line(c,'#e1e7e7',2,c=>{c.moveTo(-15,-22);c.quadraticCurveTo(-5,-28,8,-25);});
      oval(c,0,-30,15,6,'#8f2e30');oval(c,0,-32,14,5,'#e84945');oval(c,-4,-34,8,1.7,'#ff7c64');
    } else if(kind===3){
      shape(c,'#dcb139','#5d481c',2,c=>{c.moveTo(-22,15);c.lineTo(-28,-14);c.lineTo(-16,-30);c.lineTo(16,-30);c.lineTo(28,-14);c.lineTo(22,15);c.lineTo(15,7);c.lineTo(17,-19);c.lineTo(-17,-19);c.lineTo(-15,7);});
      line(c,'#2856a0',5,c=>{c.moveTo(-20,-20);c.lineTo(-20,7);c.moveTo(20,-20);c.lineTo(20,7);c.moveTo(-11,-26);c.lineTo(11,-26);});
      disk(c,0,-29,5.5,'#e84c4b','#ad7928',1.5);disk(c,-1.5,-31,1.6,'#ffb07a');
    } else {
      for(const d of [-1,1]){
        c.save();c.scale(d,1);
        shape(c,'#f3e4bd','#817760',1.8,c=>{c.moveTo(16,-19);c.quadraticCurveTo(36,-18,35,-39);c.quadraticCurveTo(29,-29,19,-29);c.lineTo(12,-25);});c.restore();
      }
      shape(c,'#aeb8be','#566168',2,c=>{c.moveTo(-21,-10);c.quadraticCurveTo(-25,-31,0,-31);c.quadraticCurveTo(25,-31,21,-10);c.lineTo(12,-16);c.lineTo(-12,-16);});
      shape(c,'#e2e7e9','#66747b',1,c=>{c.moveTo(-4,-31);c.lineTo(4,-31);c.lineTo(5,-16);c.lineTo(-5,-16);});
      disk(c,0,-20,2,'#69777e');
    }
  }
  function body(kind,color){
    const key=kind+':'+color;
    if(!bodies.has(key))bodies.set(key,cachedCanvas(96,c=>{
      // Radius 22: match the existing authoritative circle.
      disk(c,0,0,22,palette[color]||palette[0],ink,3);
      oval(c,0,6,17,13,'#173b3f15');
      oval(c,-8,-10,10,5,'#ffffff2c');
      line(c,'#f5f8ef',3.4,c=>{c.moveTo(-11,7);c.quadraticCurveTo(0,22,12,7);});
      helmet(c,kind);
    }));
    return bodies.get(key);
  }
  function characterShadow(c,x,y){
    oval(c,x+3,y+19,23,8,'#365c2b60');
  }
  function character(c,p,x,y,pose={}){
    const a=p.aim||0,dx=Math.cos(a),dy=Math.sin(a);
    c.save();c.translate(x,y);
    c.globalAlpha*=pose.alpha??1;
    if(p.protected||p.shield)disk(c,0,0,29,'#bdf8ff35','#e5ffff',2);
    if(p.boosted)disk(c,0,0,31,'#ffd74b18','#ffe25a',2);
    if(p.poisoned)disk(c,0,0,27,'#95e84a35','#a5e85b',2);
    if(p.slowed)disk(c,0,0,25,'#bcf2ff35','#b0e8f4',1.5);
    c.translate(0,pose.bob||0);c.rotate(pose.tilt||0);
    const stretch=pose.stretch||0;c.scale(1+stretch,1-stretch*.7);
    c.drawImage(body(p.class,p.color),-48,-48,96,96);
    if(pose.flash)disk(c,0,0,20,'#ffffff88');
    for(const ex of [-5,9]){
      if(pose.blink){line(c,'#263946',2.5,c=>{c.moveTo(ex-5,-4);c.lineTo(ex+5,-4);});continue;}
      disk(c,ex,-4,6,'#fff');disk(c,ex+dx*2.6,-4+dy*2.6,2.8,'#273b48');
      disk(c,ex+dx*2.6-.8,-5+dy*2.6,.8,'#fff');
    }
    const reach=24+(pose.reach||0);
    disk(c,dx*reach,dy*reach,6,'#ffdb94','#5a4932',1.8);
    disk(c,dx*reach-1.4,dy*reach-1.7,2,'#fff0b8');
    c.restore();
  }
  function prop(kind){
    if(!terrain.has(kind))terrain.set(kind,cachedCanvas(160,c=>{
      // All dimensions use a nominal radius of 40, scaled to the server radius.
      if(kind===2||kind===4){
        disk(c,0,0,40,'#c6bfae','#a9a38e',1.5);
        disk(c,0,0,36,'#f0ebd9');
        if(kind===2){
          disk(c,0,0,25,'#ede8d6','#d7cfb9',2);
          line(c,'#fff9e8',1.8,c=>c.arc(0,0,34,Math.PI*1.05,Math.PI*1.75));
        }else{
          disk(c,0,0,32,'#25b4e7','#a8e1e9',1.2);
          disk(c,0,0,23,'#25b4e7','#9de6fa',1.3);
          disk(c,0,0,9,'#f8f2dc','#d8d1bc',.7);
        }
      }else if(kind===1){
        oval(c,0,31,12,10,'#79573e');
        oval(c,0,-1,24,43,'#2c7834');oval(c,-7,-5,12,30,'#439a42');
        oval(c,-10,-17,5,12,'#5ba849');
      }else if(kind===0){
        oval(c,0,27,12,12,'#846442');
        disk(c,-22,7,24,'#538d32');disk(c,20,8,25,'#538d32');
        disk(c,0,-13,29,'#558c32');disk(c,-6,-16,18,'#85b644');
        shape(c,'#7bb14d',null,0,c=>{c.moveTo(19,-7);c.lineTo(37,9);c.lineTo(18,9);});
      }else{
        disk(c,-17,8,23,'#388438');disk(c,18,8,23,'#388438');
        disk(c,0,-11,27,'#388438');disk(c,-5,-14,15,'#4da447');
        for(const [x,y] of [[10,0],[21,7],[9,13]]){
          disk(c,x,y,3,'#e75b55');disk(c,x-.7,y-.8,1,'#ffaaa0');
        }
      }
    }));
    return terrain.get(kind);
  }
  function propShadow(c,o){
    const r=o.r;oval(c,o.p.x+r*.18,o.p.y+r*.62,r*(o.kind===1?.92:1.04),r*.52,'#355d2c45');
  }
  function obstacle(c,o,t=0){
    const {x,y}=o.p,r=o.r;
    c.drawImage(prop(o.kind),x-r*2,y-r*2,r*4,r*4);
    if(o.kind===4){
      // Fountain water only; collision remains the stone rim at server radius.
      const phase=(t%1800)/1800;
      c.save();c.globalAlpha=(1-phase)*.65;
      c.beginPath();c.arc(x,y,r*(.26+phase*.52),0,TAU);c.strokeStyle='#d7f7ff';c.lineWidth=1.5;c.stroke();c.restore();
    }
  }
  function warm(){for(let k=1;k<=4;k++)for(let c=0;c<7;c++)body(k,c);for(let k=0;k<=4;k++)prop(k);}
  return {character,characterShadow,obstacle,propShadow,warm,cacheCounts:()=>({bodies:bodies.size,terrain:terrain.size})};
})();
