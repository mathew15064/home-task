"use strict";
const ArenaTouch=(()=>{
 const mobile=matchMedia("(pointer: coarse)").matches||navigator.maxTouchPoints>0;
 let move={x:0,y:0},target={angle:0,distance:250},enabled=false;
 const controls=document.getElementById("touchControls");
 function pad(node,knob,update,reset){
  let pointer=null;
  const sample=e=>{const r=node.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2,l=Math.hypot(x,y),max=r.width*.36,k=l>max?max/l:1;knob.style.transform="translate("+x*k+"px,"+y*k+"px)";update(x*k/max,y*k/max);};
  function end(){const old=pointer;pointer=null;if(old!==null){try{if(node.hasPointerCapture(old))node.releasePointerCapture(old)}catch{}}knob.style.transform="";reset();}
  node.addEventListener("pointerdown",e=>{if(!enabled||pointer!==null)return;e.preventDefault();pointer=e.pointerId;node.setPointerCapture(pointer);sample(e);});
  node.addEventListener("pointermove",e=>{if(e.pointerId===pointer)sample(e);});
  for(const event of ["pointerup","pointercancel","lostpointercapture"])node.addEventListener(event,e=>{if(e.pointerId===pointer)end();});
  return end;
 }
 const stopMove=pad(document.getElementById("joystick"),document.getElementById("stick"),(x,y)=>{move=Math.hypot(x,y)>.12?{x,y}:{x:0,y:0};},()=>{move={x:0,y:0};});
 const stopAim=pad(document.getElementById("aimPad"),document.getElementById("aimStick"),(x,y)=>{const m=Math.hypot(x,y);if(m>.12)target={angle:Math.atan2(y,x),distance:Math.min(350,Math.max(40,m*350))};},()=>{});
 function reset(){stopMove();stopAim();move={x:0,y:0};}
 function show(on){enabled=mobile&&on;controls.hidden=!enabled;document.body.classList.toggle("touch-game",enabled);if(!enabled){reset();document.body.classList.remove("show-ranking");}}
 function init(cast){for(const [id,slot] of [["touchPickup",1],["touchClass",2]])document.getElementById(id).addEventListener("pointerdown",e=>{if(enabled){e.preventDefault();cast(slot);}});document.getElementById("touchRanking").onclick=()=>document.body.classList.toggle("show-ranking");}
 addEventListener("blur",reset);document.addEventListener("visibilitychange",reset);
 return {mobile,show,reset,init,move:()=>enabled?move:{x:0,y:0},aim:()=>enabled?target:null};
})();
