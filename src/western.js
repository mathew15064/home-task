import * as T from 'three';
import {batchRigidMeshes} from './dragon-lod.js';
import {scaleTexture,tube,ball} from './dragon.js';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const mat=(color,roughness=.5,metalness=.25)=>new T.MeshStandardMaterial({color,roughness,metalness});
export function createWestern(scene,{lod=0,palette="ruby"}={}){
 const detail=lod===2?.36:lod===1?.60:1;
 const sphere=(p,m,xyz,s)=>ball(p,m,xyz,s,detail);
 const tapered=(p,m,pts,rs,N=28,K=10)=>tube(p,m,pts,rs,Math.max(5,Math.round(N*detail)),Math.max(5,Math.round(K*detail)));
 const root=new T.Group();scene.add(root);
 const tex=scaleTexture(palette==="violet"||palette==="obsidian"||palette==="ember"?"white":"red");const skin=mat(0xffb0a1,.46,.24);skin.map=tex;skin.bumpMap=tex;skin.bumpScale=.052;skin.side=T.DoubleSide;
 const armor=mat(0x68222c,.39,.35),bone=mat(0xe1b17a,.47,.24),dark=mat(0x451b25,.67,.15),belly=mat(0xae633b,.62,.16);
 const eyes=new T.MeshStandardMaterial({color:0xffb24a,emissive:0xff6a15,emissiveIntensity:2.7});
 // A tapered continuous torso, heavy shoulders, and a long muscular neck.
 tapered(root,skin,[[0,0,-2.8],[0,.0,-1.8],[0,.05,0],[0,.16,1.65],[0,.4,2.4]],[.39,.87,1.15,.94,.56],48,32);
 sphere(root,belly,[0,-.65,.15],[.74,.45,1.96]);
 const neck=new T.Group();neck.position.set(0,.4,1.75);root.add(neck);
 tapered(neck,skin,[[0,0,0],[0,.38,.62],[0,.95,1.23],[0,1.22,2.04]],[.77,.66,.5,.47],32,22);
 for(let i=0;i<7;i++){const z=.22+i*.26;sphere(neck,belly,[0,.22+i*.13-.43,z],[.44-i*.019,.14,.24]);}
 const head=new T.Group();head.position.set(0,1.22,2.04);neck.add(head);
 sphere(head,skin,[0,.08,0],[.69,.61,.80]);sphere(head,armor,[0,.31,.28],[.65,.26,.76]);sphere(head,skin,[0,-.12,.82],[.47,.29,.8]);
 sphere(head,dark,[0,-.25,.86],[.43,.08,.66]);
 const jaw=new T.Group();jaw.position.set(0,-.29,.03);head.add(jaw);sphere(jaw,skin,[0,-.12,.76],[.45,.17,.73]);sphere(jaw,belly,[0,-.22,.71],[.33,.10,.62]);
 for(const s of [-1,1]){
  sphere(head,dark,[s*.52,.19,.48],[.26,.22,.31]);sphere(head,eyes,[s*.67,.2,.56],[.08,.10,.13]);sphere(head,dark,[s*.724,.20,.59],[.015,.075,.032]);
  tapered(head,armor,[[s*.31,.4,.96],[s*.60,.4,.47],[s*.65,.29,-.05]],[.12,.17,.05],17,10);
  tapered(head,bone,[[s*.40,.40,-.38],[s*.59,.78,-.84],[s*.65,.92,-1.45]],[.23,.15,.004],25,12);
  tapered(head,bone,[[s*.53,.04,-.39],[s*.94,.2,-.82],[s*1.13,.26,-1.08]],[.18,.09,.004],20,10);
  sphere(head,dark,[s*.29,-.02,1.36],[.10,.055,.07]);
  for(let i=0;i<(lod?3:5);i++){const z=.42+i*.20;tapered(head,bone,[[s*.34,-.24,z],[s*.31,-.45,z+.03]],[.07,.002],6,7);tapered(jaw,bone,[[s*.31,.03,z],[s*.30,.18,z]],[.06,.002],6,7);}
  for(let i=0;i<3;i++)tapered(head,armor,[[s*.55,-.06,-i*.20],[s*.9,.13,-.52-i*.19],[s*1.05,.22,-.9-i*.19]],[.16,.10,.002],14,8);
 }
 for(let i=0;i<11;i++){let z=-2.55+i*.39;let y=.82+.24*Math.sin(i/10*Math.PI);tapered(root,armor,[[0,y,z],[0,y+.47,z-.13],[0,y+.63,z-.48]],[.18,.11,.003],12,8);}
 const legs=[];
 for(const s of [-1,1])for(const z of [1.05,-1.42]){const g=new T.Group();g.position.set(s*.69,-.42,z);root.add(g);
 tapered(g,skin,[[0,0,0],[s*.62,-.55,-.05],[s*.54,-1.14,-.61],[s*.42,-1.42,-.3]],[.38,.30,.20,.13],23,14);
 sphere(g,skin,[s*.42,-1.42,-.22],[.24,.15,.30]);for(let k=-1;k<=1;k++){const x=s*.42+k*.14;tapered(g,bone,[[x,-1.46,-.08],[x,-1.58,.23],[x,-1.73,.29]],[.09,.065,.002],12,8);}legs.push({g,s,z});}
 const tail=new T.Group();tail.position.z=-2.65;root.add(tail);
 // A continuously skinned tail, deformed along its own spine.
 const N=lod===2?24:lod===1?40:65,K=lod===2?7:lod===1?10:16,p=new Float32Array((N+1)*(K+1)*3),uv=[],ix=[];
 for(let i=0;i<=N;i++)for(let j=0;j<=K;j++){uv.push(j/K,i/N*3);if(i<N&&j<K){let a=i*(K+1)+j;ix.push(a,a+K+1,a+1,a+1,a+K+1,a+K+2);}}
 const tg=new T.BufferGeometry();tg.setAttribute('position',new T.BufferAttribute(p,3).setUsage(T.DynamicDrawUsage));tg.setAttribute('uv',new T.Float32BufferAttribute(uv,2));tg.setIndex(ix);const tm=new T.Mesh(tg,skin);tm.frustumCulled=false;tail.add(tm);
 const fin=new T.Group();tail.add(fin);tapered(fin,armor,[[0,0,0],[0,.22,-.40],[0,0,-.98]],[.15,.20,.003],20,10);
 const membrane=new T.MeshStandardMaterial({color:0xb3413e,side:T.DoubleSide,roughness:.8,metalness:.06,vertexColors:true});
 const wings=[];
 for(const s of [-1,1]){
  const wing=new T.Group();wing.position.set(s*.78,.45,1.0);root.add(wing);
  const A=[0,0,0],B=[s*2.25,.48,.62],C=[s*3.72,.63,.22],D=[s*7.75,.03,-.95],E=[s*6.7,-.12,-3.25],F=[s*4.8,-.15,-4.0],G=[s*2.65,-.18,-3.55],H=[s*.28,-.2,-2.3];
  tapered(wing,skin,[A,B,C],[.39,.25,.16],24,12);tapered(wing,bone,[C,[s*3.8,.82,.64],[s*3.78,.9,.96]],[.14,.09,.002],12,8);
  for(const end of [D,E,F,G,H])tapered(wing,armor,[C,[(C[0]+end[0])*.5,.14,(C[2]+end[2])*.5],end],[.14,.09,.016],22,8);
  const edges=[D,E,F,G,H,A];const v=[],ci=[],id=[];const c1=new T.Color(palette==="violet"||palette==="obsidian"?0xc9bacd:0xf1a08a),c2=new T.Color(palette==="violet"||palette==="obsidian"?0x514459:0x752337);
  for(let k=0;k<edges.length-1;k++){const a=V(...edges[k]),b=V(...edges[k+1]),o=V(...C),n=lod===2?5:lod===1?9:16,base=v.length/3;
   for(let i=0;i<=n;i++){let u=i/n;const e=a.clone().lerp(b,u);e.z+=Math.sin(Math.PI*u)*.65;
    for(let j=0;j<=n;j++){let t=j/n,q=o.clone().lerp(e,t);const fold=Math.sin(Math.PI*u)*Math.sin(Math.PI*t);q.y-=fold*.43;v.push(q.x,q.y,q.z);let col=c1.clone().lerp(c2,.38+.52*t-.23*fold);ci.push(col.r,col.g,col.b);if(i<n&&j<n){let m=base+i*(n+1)+j;id.push(m,m+1,m+n+1,m+1,m+n+2,m+n+1);}}}
  }const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(v,3));geo.setAttribute('color',new T.Float32BufferAttribute(ci,3));geo.setIndex(id);geo.computeVertexNormals();wing.add(new T.Mesh(geo,membrane));wings.push({wing,s});
 }
 const mouth=new T.Object3D();mouth.position.set(0,-.23,1.52);head.add(mouth);const light=new T.PointLight(0xff6815,0,35,2);if(!lod)mouth.add(light);
 if(lod){
  const colors={
   ember:[0xd67c39,0xa45c30,0xd57945,0x98582c,0xe0ac69],
   violet:[0x745b9d,0x413653,0x66518b,0x352b43,0x9382a6],
   obsidian:[0x75404b,0x40232c,0x71313e,0x39212c,0x9b7164]
  }[palette]||[0xe2968c,0x702735,0xa54340,0x451b25,0xae633b];
  skin.color.setHex(colors[0]);armor.color.setHex(colors[1]);membrane.color.setHex(colors[2]);dark.color.setHex(colors[3]);belly.color.setHex(colors[4]);
  skin.bumpScale=lod===2?0:.025;batchRigidMeshes(root);
 }
 function update(t,charge,fire,steer={yaw:0,pitch:0}){const a=t*Math.PI*2/30;
  // A slower recovery stroke and a faster downstroke, with the body following the lift.
  const cycle=(t/2.5)%1,stroke=cycle<.62?T.MathUtils.smoothstep(cycle,0,.62):1-T.MathUtils.smoothstep(cycle,.62,1);
  const lift=Math.sin((cycle-.18)*Math.PI*2);
  root.position.set(3.9*Math.sin(a)-3,3.5+.50*lift+.37*Math.sin(a*3),1.5*Math.cos(a));
  root.rotation.set(-.06+.10*Math.sin(a*3),Math.PI/2+.21*Math.sin(a)+steer.yaw,.12*Math.sin(a*3)+steer.pitch);
  wings.forEach(({wing,s})=>{wing.rotation.z=s*(-.46+1.15*stroke);wing.rotation.y=s*(.12+.23*Math.sin(cycle*Math.PI*2-.8));});
  neck.rotation.x=.09*Math.sin(t*2.094)-charge*.12;head.rotation.y=.09*Math.sin(a*3);jaw.rotation.x=.04+.33*charge+.42*fire;legs.forEach(({g,s,z})=>g.rotation.x=.09*Math.sin(t*2.513+z));
  for(let i=0;i<=N;i++){let u=i/N,r=.43*Math.pow(1-u,.75)+.018,x=Math.sin(u*4.8-t*2.094)*u*u*1.5,y=Math.sin(u*5.3-t*2.094)*u*.65,z=-u*6.8;for(let j=0;j<=K;j++){let q=(i*(K+1)+j)*3,b=j/K*Math.PI*2;p[q]=x+r*Math.cos(b);p[q+1]=y+r*Math.sin(b);p[q+2]=z;}}tg.attributes.position.needsUpdate=true;tg.computeVertexNormals();fin.position.set(Math.sin(4.8-t*2.094)*1.5,Math.sin(5.3-t*2.094)*.65,-6.8);eyes.emissiveIntensity=2.7+charge*2;light.intensity=charge*25+fire*100;root.updateMatrixWorld(true);
 }
 return {root,head,mouth,update,headPosition:()=>head.getWorldPosition(V()),type:'western',wakePoints:()=>[fin.getWorldPosition(V()),...wings.map(({wing,s})=>wing.localToWorld(V(s*7.75,.03,-.95)))],wingAngle:()=>wings[0].wing.rotation.z};
}
