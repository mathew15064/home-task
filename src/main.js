import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {createDragon} from './dragon.js';
import {createWestern} from './western.js';
import {createWorld} from './world.js';
import {createFire} from './fire.js';
import {createFlock} from './flock.js';
import {createWind} from './wind.js';
import {shotAt,cinematic,autoFire} from './cinematic.js';
import './style.css';
const $=id=>document.getElementById(id),scene=new T.Scene(),mobile=()=>innerWidth<700;
let renderer;try{renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});}catch(e){$('fallback').hidden=false;$('status').textContent='WebGL unavailable';throw e;}
renderer.info.autoReset=false;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;renderer.setSize(innerWidth,innerHeight);$('scene').appendChild(renderer.domElement);
const camera=new T.PerspectiveCamera(45,innerWidth/innerHeight,.1,300);camera.position.set(-10,8,28);
const controls=new OrbitControls(camera,renderer.domElement);controls.target.set(-9,3,0);controls.enableDamping=true;controls.enablePan=false;controls.minDistance=5;controls.maxDistance=70;controls.enabled=false;controls.update();
const world=createWorld(scene),fire=createFire(scene),flight=new T.Group();scene.add(flight);
const dragons={eastern:createDragon(flight)},wind=createWind(scene);let species="eastern",dragon=dragons.eastern;const flock=createFlock(flight);
const composer=new EffectComposer(renderer),renderPass=new RenderPass(scene,camera),bloom=new UnrealBloomPass(new T.Vector2(innerWidth,innerHeight),.42,.48,.95);composer.addPass(renderPass);composer.addPass(bloom);
const heat=new ShaderPass({uniforms:{tDiffuse:{value:null},origin:{value:new T.Vector2()},direction:{value:new T.Vector2(1,0)},power:{value:0},time:{value:0}},vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform sampler2D tDiffuse;uniform vec2 origin;uniform vec2 direction;uniform float power;uniform float time;varying vec2 vUv;void main(){vec2 d=vUv-origin;float a=dot(d,direction);float b=abs(dot(d,vec2(-direction.y,direction.x)));float m=smoothstep(0.,.04,a)*(1.-smoothstep(.25,.65,a))*(1.-smoothstep(.02,.16,b));vec2 shift=vec2(sin(vUv.y*83.+time*19.),cos(vUv.x*104.-time*13.))*.004*power*m;gl_FragColor=texture2D(tDiffuse,vUv+shift);}'});
composer.addPass(heat);composer.addPass(new OutputPass());
let high=!mobile(),paused=matchMedia('(prefers-reduced-motion: reduce)').matches,mode='orbit',elapsed=0,frames=0,last=performance.now(),manualAt=-100,keys=new Set(),steer={yaw:0,pitch:0},lastFrameMS=16,travel=0,airTime=0,speed=6.5;
function resize(){const dpr=high?Math.min(devicePixelRatio,1.5):Math.min(devicePixelRatio,1);renderer.setPixelRatio(dpr);renderer.setSize(innerWidth,innerHeight);composer.setPixelRatio(dpr);composer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();bloom.enabled=high||!mobile();}
function pause(v){paused=v;$('pause').textContent=v?'▶ Play':'Ⅱ Pause';$('pause').setAttribute('aria-label',v?'Resume animation':'Pause animation');$('pause').setAttribute('aria-pressed',String(v));}
function setMode(v){mode=v;controls.enabled=v==='orbit';$('camera').textContent=v==='orbit'?'◉ Orbit':'◉ Cinematic';$('camera').setAttribute('aria-pressed',String(v==='orbit'));}
function breathe(){manualAt=elapsed;pause(false);}
function resetOrbitView(){
 const h=dragon.headPosition(),portrait=mobile(),west=species==='western';
 controls.target.copy(h).add(new T.Vector3(portrait?-3:west?-4:-8,portrait?-1:1,0));
 camera.position.copy(controls.target).add(new T.Vector3(west?5:-1,5,portrait?44:33));
 controls.update();
}
function selectDragon(next,focus=false){
 if(!['eastern','western'].includes(next))return;
 if(next!==species){dragon.root.visible=false;if(!dragons[next])dragons[next]=createWestern(flight);dragon=dragons[next];dragon.root.visible=true;species=next;elapsed=0;manualAt=-100;wind.reset();keys.clear();steer.yaw=steer.pitch=0;dragon.update(0,0,0,steer);fire.update(0,0,0,dragon);setMode('orbit');resetOrbitView();}
 flock.select(species);const east=species==='eastern';for(const [id,active] of [['east-tab',east],['west-tab',!east]]){const el=$(id);el.setAttribute('aria-selected',String(active));el.tabIndex=active?0:-1;if(active&&focus)el.focus();}
 $('scene').setAttribute('aria-labelledby',east?'east-tab':'west-tab');$('scene').setAttribute('aria-label',east?'Flying Eastern dragon':'Flying European dragon');$('experience').dataset.dragon=species;
 document.querySelector('.eyebrow').textContent=east?'CELESTIAL WHITE':'CRIMSON SKY';
 document.querySelector('h1').innerHTML=east?'Rise of the<br><em>White Dragon.</em>':'Rise of the<br><em>Crimson Flight.</em>';
 document.querySelector('.intro p').innerHTML=east?'The silver host awakens above the clouds.<br>Follow the celestial dragon.':'A crimson legion takes to the skies.<br>Follow the dragon of flame.';
 if(location.hash!=='#'+species)history.replaceState(null,'','#'+species);
}
for(const id of ['east-tab','west-tab']){const el=$(id);el.onclick=()=>selectDragon(el.dataset.dragon);el.onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();selectDragon(e.key==='Home'?'eastern':e.key==='End'?'western':species==='eastern'?'western':'eastern',true);}};}
addEventListener('hashchange',()=>selectDragon(location.hash==='#western'?'western':'eastern'));
function hide(v){$('interface').hidden=v;$('show').hidden=!v;$('experience').classList.toggle('clean',v);}
$('pause').onclick=()=>pause(!paused);$('camera').onclick=()=>setMode(mode==='cinematic'?'orbit':'cinematic');$('fire').onclick=breathe;$('quality').onclick=()=>{high=!high;$('quality').textContent=high?'HD':'SD';resize();};$('hide').onclick=()=>hide(true);$('show').onclick=()=>hide(false);
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('experience').requestFullscreen();}catch(e){$('status').hidden=false;$('status').textContent='Fullscreen unavailable';}};
addEventListener('resize',resize);addEventListener('keydown',e=>{if(e.code==='Escape'){hide(false);return;}if(['KeyW','KeyA','KeyS','KeyD','Space'].includes(e.code)&&!['BUTTON','A','INPUT'].includes(document.activeElement?.tagName)){e.preventDefault();keys.add(e.code);if(e.code==='Space')breathe();}});addEventListener('keyup',e=>keys.delete(e.code));addEventListener('blur',()=>keys.clear());
pause(paused);setMode(mode);$('quality').textContent=high?'HD':'SD';resize();selectDragon(location.hash==='#western'?'western':'eastern');dragon.update(0,0,0,steer);resetOrbitView();
function frame(now){requestAnimationFrame(frame);let raw=(now-last)/1000,dt=Math.min(raw,.5);last=now;lastFrameMS=T.MathUtils.lerp(lastFrameMS,raw*1000,.05);if(!paused){elapsed+=dt;airTime+=dt;frames++;steer.yaw=T.MathUtils.lerp(steer.yaw,(Number(keys.has('KeyA'))-Number(keys.has('KeyD')))*.40,.06);steer.pitch=T.MathUtils.lerp(steer.pitch,(Number(keys.has('KeyW'))-Number(keys.has('KeyS')))*.12,.06);}
 const t=elapsed%30,auto=autoFire(t),m=elapsed-manualAt,manualCharge=m>=0&&m<1.1?T.MathUtils.smoothstep(m,0,1.1):0,manualPower=m>=1.1&&m<5.5?T.MathUtils.smoothstep(m,1.1,1.6)*(1-T.MathUtils.smoothstep(m,4.6,5.5)):0,charge=Math.max(auto.charge,manualCharge),power=Math.max(auto.power,manualPower);
 const previousTravel=travel;
 if(!paused){const targetSpeed=6.8+1.35*Math.sin(airTime*.31)+(keys.has('KeyW')?2.2:0)-(keys.has('KeyS')?1.8:0);speed=T.MathUtils.lerp(speed,targetSpeed,1-Math.exp(-dt*1.5));travel+=speed*dt;}
 const advance=travel-previousTravel;
 flight.position.x=travel;flight.updateMatrixWorld(true);
 // Preserve the user's Orbit angle and zoom while the target travels through the world.
 camera.position.x+=advance;controls.target.x+=advance;
 dragon.update(t,charge,power,steer);const dragonCount=flock.update(t,dragon,high,mobile());
 const cloudSplit=world.update(airTime,travel,dragon.headPosition());
 fire.update(elapsed,charge,power,dragon);if(mode==='cinematic')cinematic(camera,controls,dragon,t,power,mobile(),paused?0:dt);else controls.update();
 const windCount=wind.update(airTime,dragon,camera,high,mobile(),speed);
 renderer.info.reset();if(high){const mouth=dragon.mouth.getWorldPosition(new T.Vector3()).project(camera),end=dragon.head.localToWorld(new T.Vector3(0,0,15)).project(camera);heat.uniforms.origin.value.set(mouth.x*.5+.5,mouth.y*.5+.5);heat.uniforms.direction.value.set(end.x-mouth.x,end.y-mouth.y).normalize();heat.uniforms.power.value=power;heat.uniforms.time.value=elapsed;heat.enabled=power>.01;composer.render();}else renderer.render(scene,camera);
 $('experience').classList.toggle('action-shot',power>.12||(t>11&&t<20));$('shot').textContent=shotAt(t).label;$('progress').style.width=t/30*100+'%';$('status').hidden=true;
 document.querySelector('.live').textContent='●  '+dragonCount+' DRAGONS IN FLIGHT';
 window.__alive={version:6,species,dragonCount,travel,speed,windCount,cloudSplit,palettes:flock.palettes(),flock:flock.positions(),flockLOD:flock.detail(),wingAngle:dragon.wingAngle?.()??null,ready:true,frames,elapsed,t,paused,charge,power,fire:power>.01,mode,cameraPosition:camera.position.toArray(),quality:high,shot:shotAt(t).label,head:dragon.headPosition().toArray(),triangles:renderer.info.render.triangles,drawCalls:renderer.info.render.calls,frameMS:lastFrameMS};
}
requestAnimationFrame(frame);
