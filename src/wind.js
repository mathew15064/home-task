import * as T from 'three';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const hash=i=>((Math.sin(i*127.1+13.7)*43758.5453)%1+1)%1;

// Thin tapered ribbons, depth-tested in world space. One geometry for all wind
// strokes, and one for the three short wakes left by the moving dragon.
function ribbons(scene,count,segments,color){
 const vertices=count*(segments+1)*2,positions=new Float32Array(vertices*3),alpha=new Float32Array(vertices),indices=[];
 for(let n=0;n<count;n++)for(let i=0;i<segments;i++){const k=(n*(segments+1)+i)*2;indices.push(k,k+1,k+2,k+1,k+3,k+2);}
 const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage));geo.setAttribute('alpha',new T.BufferAttribute(alpha,1).setUsage(T.DynamicDrawUsage));geo.setIndex(indices);
 const mesh=new T.Mesh(geo,new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,uniforms:{tint:{value:new T.Color(color)}},vertexShader:'attribute float alpha; varying float vAlpha; void main(){vAlpha=alpha;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform vec3 tint; varying float vAlpha; void main(){gl_FragColor=vec4(tint,vAlpha);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'}));
 mesh.frustumCulled=false;scene.add(mesh);
 const side=V(),dir=V(),view=V();
 function write(n,points,camera,width,opacity){
  for(let i=0;i<=segments;i++){const u=i/segments,p=points[i],k=(n*(segments+1)+i)*2;
   dir.subVectors(points[Math.min(i+1,segments)],points[Math.max(i-1,0)]);view.subVectors(camera.position,p);side.crossVectors(dir,view).normalize().multiplyScalar(width*Math.sin(Math.PI*u));
   positions.set([p.x-side.x,p.y-side.y,p.z-side.z,p.x+side.x,p.y+side.y,p.z+side.z],k*3);
   alpha[k]=alpha[k+1]=opacity*Math.sin(Math.PI*u);
  }
 }
 return {write,clear(n){alpha.fill(0,n*(segments+1)*2,(n+1)*(segments+1)*2);},commit(){geo.attributes.position.needsUpdate=true;geo.attributes.alpha.needsUpdate=true;},mesh};
}
export function createWind(scene){
 const count=24,segments=8,air=ribbons(scene,count,segments,0xcde7eb),wake=ribbons(scene,3,12,0xc7e1e6);
 const points=Array.from({length:segments+1},()=>V()),wakePoints=Array.from({length:13},()=>V());
 let history=[[],[],[]],lastSample=-Infinity,active=0;
 function reset(){history=[[],[],[]];lastSample=-Infinity;for(let i=0;i<3;i++)wake.clear(i);wake.commit();}
 function update(t,hero,camera,high,portrait,speed){
  const h=hero.headPosition(),visible=high&&!portrait?count:14;
  for(let n=0;n<count;n++){
   if(n>=visible){air.clear(n);continue;}
   const f=hash(n*5+1),u=(t*(.12+f*.08)+hash(n*5+2))%1;
   const x=h.x+23-u*51, y=h.y+(hash(n*5+3)-.5)*19, z=h.z+(hash(n*5+4)-.5)*32;
   const length=2.0+f*4.1,fade=T.MathUtils.smoothstep(u,0,.13)*(1-T.MathUtils.smoothstep(u,.80,1));
   for(let i=0;i<=segments;i++){const a=i/segments;points[i].set(x-a*length,y+.17*Math.sin(a*3+n+t),z+.24*Math.sin(a*3+n));}
   air.write(n,points,camera,.035+f*.024,.21*fade*Math.min(1,speed/5));
  }
  air.commit();
  if(t-lastSample>=.055||!Number.isFinite(lastSample)){
   hero.wakePoints().forEach((p,i)=>{history[i].unshift({p,t});history[i]=history[i].filter(v=>t-v.t<1.1).slice(0,18);});lastSample=t;
  }
  for(let i=0;i<3;i++){
   const list=history[i];if(list.length<3){wake.clear(i);continue;}
   for(let j=0;j<=12;j++){const q=j/12*(list.length-1),a=Math.floor(q),b=Math.min(a+1,list.length-1);wakePoints[j].copy(list[a].p).lerp(list[b].p,q-a);}
   wake.write(i,wakePoints,camera,i===0?.07:.052,i===0?.27:.20);
  }
  wake.commit();active=visible;return active;
 }
 return {reset,update,active:()=>active};
}
