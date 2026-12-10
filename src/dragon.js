import * as T from 'three';
import {batchRigidMeshes} from './dragon-lod.js';
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const M=(color,roughness=.5,metalness=.3)=>new T.MeshStandardMaterial({color,roughness,metalness});
function mesh(p,g,m){const o=new T.Mesh(g,m);p.add(o);return o;}
export function ball(p,m,xyz,s,detail=1){const o=mesh(p,new T.SphereGeometry(1,Math.max(8,Math.round(24*detail)),Math.max(6,Math.round(16*detail))),m);o.position.set(...xyz);o.scale.set(...s);return o;}
export function tube(p,m,pts,rs,N=28,K=10){
 const c=new T.CatmullRomCurve3(pts.map(a=>V(...a))),f=c.computeFrenetFrames(N,false),v=[],idx=[],uv=[];
 for(let i=0;i<=N;i++){let u=i/N,h=u*(rs.length-1),k=Math.min(rs.length-2,Math.floor(h)),r=T.MathUtils.lerp(rs[k],rs[k+1],h-k),a=c.getPointAt(u);for(let j=0;j<=K;j++){let th=j/K*6.283,b=a.clone().addScaledVector(f.normals[i],Math.cos(th)*r).addScaledVector(f.binormals[i],Math.sin(th)*r);v.push(b.x,b.y,b.z);uv.push(j/K,u);if(i<N&&j<K){let q=i*(K+1)+j;idx.push(q,q+1,q+K+1,q+1,q+K+2,q+K+1);}}}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return mesh(p,g,m);
}
const textures=new Map();
export function scaleTexture(palette="white"){if(textures.has(palette))return textures.get(palette);const red=palette==="red";const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');x.fillStyle=red?'#541521':'#83929e';x.fillRect(0,0,512,512);let seed=83;const rnd=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 for(let y=-1;y<17;y++)for(let i=-1;i<9;i++){let a=i*64+(y%2)*32,b=y*32,g=x.createLinearGradient(a,b,a,b+45);g.addColorStop(0,red?'#45101d':'#86949f');g.addColorStop(.35,red?'hsl('+(350+rnd()*10)+',72%,'+(36+rnd()*13)+'%)':'hsl('+(195+rnd()*18)+',12%,'+(81+rnd()*10)+'%)');g.addColorStop(1,red?'#f27d5e':'#f7f2e7');x.beginPath();x.moveTo(a-32,b);x.quadraticCurveTo(a-31,b+27,a,b+44);x.quadraticCurveTo(a+31,b+27,a+32,b);x.quadraticCurveTo(a,b-7,a-32,b);x.fillStyle=g;x.fill();x.strokeStyle=red?'#4b1021':'#87949e';x.lineWidth=3;x.stroke();x.beginPath();x.moveTo(a-22,b+15);x.quadraticCurveTo(a,b+36,a+23,b+15);x.strokeStyle=red?'rgba(255,148,94,.60)':'rgba(255,255,255,.75)';x.lineWidth=1.6;x.stroke();}
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;textures.set(palette,t);return t;}
export function createDragon(scene,{lod=0,palette="silver"}={}){
 const detail=lod===2?.37:lod===1?.60:1;
 const sphere=(p,m,xyz,s)=>ball(p,m,xyz,s,detail);
 const tapered=(p,m,pts,rs,N=28,K=10)=>tube(p,m,pts,rs,Math.max(5,Math.round(N*detail)),Math.max(5,Math.round(K*detail)));
 const plateCount=lod===2?30:lod===1?52:90,spineCount=lod===2?26:lod===1?44:70;
 const root=new T.Group();scene.add(root);const tex=scaleTexture(),skin=M(0xf4f3ee,.38,.24);skin.map=tex;skin.bumpMap=tex;skin.bumpScale=.038;skin.side=T.DoubleSide;
 const gold=M(0xc4ad83,.40,.40),bone=M(0xece0ca,.51,.18),dark=M(0xa5aeb6,.46,.23),mane=M(0xe3e2dc,.56,.20),belly=M(0xdacfc0,.58,.18),mouthMat=M(0x2d100d,.8,0),eyes=new T.MeshStandardMaterial({color:0xffc55c,emissive:0xff8e15,emissiveIntensity:2.5});
 const N=lod===2?40:lod===1?72:120,K=lod===2?9:lod===1?14:24,pos=new Float32Array((N+1)*(K+1)*3),uv=[],idx=[];
 for(let i=0;i<=N;i++)for(let j=0;j<=K;j++){uv.push(j/K*2,i/N*10);if(i<N&&j<K){let k=i*(K+1)+j;idx.push(k,k+K+1,k+1,k+1,k+K+1,k+K+2);}}
 const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(pos,3).setUsage(T.DynamicDrawUsage));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(idx);const body=mesh(root,geo,skin);body.frustumCulled=false;
 const plates=new T.InstancedMesh(new T.SphereGeometry(1,lod?8:12,lod?5:7),belly,plateCount),spines=new T.InstancedMesh(new T.ConeGeometry(1,1,5),gold,spineCount);root.add(plates,spines);plates.frustumCulled=spines.frustumCulled=false;
 const head=new T.Group();root.add(head);sphere(head,dark,[0,.04,.03],[.77,.71,.93]);sphere(head,skin,[0,.15,.43],[.72,.61,.77]);sphere(head,skin,[0,-.04,1.13],[.55,.34,.81]);sphere(head,dark,[0,.08,1.63],[.48,.25,.31]);
 const jaw=new T.Group();jaw.position.set(0,-.29,.15);head.add(jaw);sphere(jaw,mouthMat,[0,.02,.71],[.48,.12,.77]);sphere(jaw,skin,[0,-.13,.72],[.52,.19,.78]);sphere(jaw,gold,[0,-.22,.52],[.36,.1,.54]);const whiskers=[],tufts=[];
 for(const s of [-1,1]){
 sphere(head,dark,[s*.56,.26,.62],[.28,.31,.39]);tapered(head,gold,[[s*.4,.44,1.03],[s*.65,.54,.72],[s*.75,.5,.37]],[.12,.15,.03],16,8);sphere(head,eyes,[s*.73,.28,.75],[.08,.13,.19]);sphere(head,mouthMat,[s*.785,.28,.8],[.015,.11,.04]);sphere(head,gold,[s*.49,.49,.65],[.29,.11,.42]).rotation.z=s*.24;sphere(head,mouthMat,[s*.28,.09,1.82],[.12,.065,.055]);tapered(head,dark,[[s*.19,.22,1.8],[s*.43,.25,1.38],[s*.49,.36,.98]],[.1,.13,.06],14,8);
 tapered(head,bone,[[s*.43,.48,-.28],[s*.68,1.02,-.51],[s*.71,1.56,-.75],[s*.98,1.94,-1.17]],[.24,.19,.10,.006]);tapered(head,bone,[[s*.69,1.14,-.6],[s*1.03,1.43,-.42],[s*1.24,1.62,-.2]],[.13,.08,.003]);tapered(head,bone,[[s*.75,1.55,-.81],[s*.62,1.89,-.74],[s*.72,2.12,-.52]],[.09,.055,.003]);tapered(head,gold,[[s*.56,.12,-.05],[s*1.02,.38,-.62],[s*1.2,.6,-1.04]],[.27,.19,.004]);
 for(let i=0;i<(lod===2?4:lod===1?6:8);i++){const g=new T.Group();g.position.set(s*.47,.68-i*.17,-.34);head.add(g);tapered(g,i%2?mane:gold,[[0,0,0],[s*.38,.14,-.46],[s*(.45+i*.07),.05,-1.04],[s*.65,-.25,-1.58]],[.17,.12,.065,.005],18,7);tufts.push(g);}
 for(let i=0;i<(lod?3:5);i++){let z=.55+i*.23;tapered(head,bone,[[s*.41,-.25,z],[s*.39,-.46,z+.02]],[.065,.001],7,7);tapered(jaw,bone,[[s*.37,.07,z],[s*.36,.25,z]],[.06,.001],7,7);}
 const g=new T.Group();g.position.set(s*.47,.02,1.54);head.add(g);tapered(g,gold,[[0,0,0],[s*.75,.08,.32],[s*1.54,.42,.03],[s*2.13,.14,-.81],[s*2.46,-.25,-1.8]],[.065,.052,.037,.019,.002],42,8);whiskers.push(g);
 }
 for(let i=0;i<5;i++)tapered(head,gold,[[0,.58,-.52+i*.2],[0,.91,-.85+i*.2],[0,.76,-1.11+i*.2]],[.15,.095,.002],14,7);
 tapered(jaw,mane,[[0,-.18,.6],[0,-.63,.45],[.08,-1.12,-.06],[0,-1.36,-.5]],[.21,.16,.08,.003],24,9);
 const legs=[];for(const u of [.19,.60])for(const s of [-1,1]){const g=new T.Group();root.add(g);tapered(g,skin,[[0,0,0],[s*.62,-.48,.08],[s*.94,-1.02,-.25],[s*.7,-1.42,.16]],[.27,.25,.17,.13],24,12);sphere(g,dark,[s*.7,-1.42,.2],[.22,.15,.3]);for(let i=-1;i<=1;i++){let x=s*.7+i*.15;tapered(g,skin,[[x,-1.43,.25],[x+s*.05,-1.57,.59],[x+s*.08,-1.7,.78]],[.095,.07,.04],12,8);tapered(g,bone,[[x+s*.08,-1.7,.78],[x+s*.09,-1.82,.94],[x+s*.07,-1.94,.9]],[.065,.035,.002],10,8);}legs.push({g,u,s});}
 const fin=new T.Group();root.add(fin);for(let i=-2;i<=2;i++)tapered(fin,i%2?gold:mane,[[0,0,0],[i*.13,.17,-.6],[i*.25,.18,-1.3],[i*.34,.06,-2]],[.10,.085,.05,.001],22,7);
 const light=new T.PointLight(0xff6e16,0,35,2);if(!lod)head.add(light);light.position.set(0,-.02,1.8);const mouth=new T.Object3D();mouth.position.set(0,-.21,1.9);head.add(mouth);
 if(lod){
  // Keep the characteristic face, antlers, whiskers and four clawed legs even at distance.
  head.scale.setScalar(lod===2?1.24:1.18);
  for(const {g} of legs)g.scale.setScalar(1.12);
  skin.color.setHex(lod===2?0xc5d0d9:0xe1e5e6);gold.color.setHex(lod===2?0xa8adb3:0xc6bda8);
  mane.color.setHex(lod===2?0xb9c4cd:0xd2dce3);belly.color.setHex(lod===2?0xb1bdc4:0xd4d0c5);
  const colors={
   ivory:[0xffe8c8,0xd6b78c,0xe0caaa,0xffe5be],
   ice:[0x86c7ed,0x9ecde2,0x7dabc9,0xc3e7f3],
   champagne:[0xeac17c,0xbd8a45,0xb68d55,0xffe2a9]
  }[palette];
  if(colors){skin.color.setHex(colors[0]);gold.color.setHex(colors[1]);dark.color.setHex(colors[2]);mane.color.setHex(colors[3]);belly.color.setHex(colors[3]);}
  skin.bumpScale=lod===2?0:.025;
  for(const g of tufts){for(const child of [...g.children])head.attach(child);head.remove(g);}
  tufts.length=0;
  batchRigidMeshes(root);
 }
 const dummy=new T.Object3D(),up=V(0,1,0),q=new T.Quaternion(),center=V(),tangent=V(),normal=V(),binormal=V(),basis=new T.Matrix4(),a=V(),b=V(),side=V();
 function path(u,t,out){
 const phase=t*Math.PI*2/30,bend=u*(1-Math.exp(-u*20));
 if(lod){
  // Broad, slower arcs keep the neck, head and limbs readable from a distance.
  const wave=phase*3+bend*5.7;
  return out.set(3.3*Math.sin(phase)-u*17,3.8+1.8*Math.sin(wave)+.42*Math.sin(bend*9-phase*4),2.0*Math.cos(phase)+1.8*Math.sin(bend*6.2-phase*2));
 }
 return out.set(6*Math.sin(phase)-u*20,3.8+2.4*Math.sin(phase+bend*5.4)+1.65*Math.sin(bend*12-t*1.256637),3.2*Math.cos(phase)+3*Math.sin(bend*9-t*.837758));
}
 function frame(u,t){path(u,t,center);tangent.copy(path(Math.max(0,u-.001),t,a)).sub(path(Math.min(1,u+.001),t,b)).normalize();binormal.crossVectors(tangent,up).normalize();normal.crossVectors(binormal,tangent).normalize();q.setFromRotationMatrix(basis.makeBasis(side.copy(binormal).negate(),normal,tangent));}
 function radius(u){return ((.64+.30*Math.sin(Math.PI*Math.min(1,u*1.6)))*Math.pow(1-u,.65)+.035)*(lod?1.12:1);}
 function update(t,charge,flame,steer={yaw:0,pitch:0}){root.rotation.set(.13*Math.sin(t*Math.PI*2/10)+steer.yaw*.22,steer.yaw+.10*Math.sin(t*Math.PI*2/15),steer.pitch+.055*Math.sin(t*Math.PI*2/6));
 for(let i=0;i<=N;i++){let u=i/N;frame(u,t);let r=radius(u);for(let j=0;j<=K;j++){let h=j/K*Math.PI*2,k=(i*(K+1)+j)*3,c=Math.cos(h)*r*.92,s=Math.sin(h)*r;pos[k]=center.x+normal.x*c+binormal.x*s;pos[k+1]=center.y+normal.y*c+binormal.y*s;pos[k+2]=center.z+normal.z*c+binormal.z*s;}}
 geo.attributes.position.needsUpdate=true;geo.computeVertexNormals();
 for(let i=0;i<plateCount;i++){let u=.018+i/plateCount*.95;frame(u,t);let r=radius(u);dummy.position.copy(center).addScaledVector(normal,-r*.88);dummy.quaternion.copy(q);dummy.scale.set(r*.81,.10+r*.025,.16*90/plateCount);dummy.updateMatrix();plates.setMatrixAt(i,dummy.matrix);}
 for(let i=0;i<spineCount;i++){let u=.022+i/spineCount*.94;frame(u,t);let r=radius(u);dummy.position.copy(center).addScaledVector(normal,r*1.10);dummy.quaternion.copy(q);dummy.rotateX(-.53);dummy.scale.set(r*.25,r*(lod?1.05:.78),r*.22*70/spineCount);dummy.updateMatrix();spines.setMatrixAt(i,dummy.matrix);}
 plates.instanceMatrix.needsUpdate=spines.instanceMatrix.needsUpdate=true;
 for(const {g,u,s} of legs){frame(u,t);g.position.copy(center).addScaledVector(binormal,-s*radius(u)*.75);g.quaternion.copy(q);g.rotateZ(s*.16*Math.sin(t*1.9+u*9));}
 frame(1,t);fin.position.copy(center);fin.quaternion.copy(q);frame(0,t);head.position.copy(center);head.quaternion.copy(q);head.rotateX(-.10*charge);jaw.rotation.x=.06+.28*charge+.38*flame;
 whiskers.forEach((g,i)=>{g.rotation.y=Math.sin(t*2.2+i)*.21+(i===0?-.13:.13);g.rotation.x=Math.sin(t*2.9+i)*.15-.08;});tufts.forEach((g,i)=>g.rotation.y=.17*Math.sin(t*3+i*.65));eyes.emissiveIntensity=2.5+charge*3;light.intensity=charge*22+flame*110;root.updateMatrixWorld(true);}
 return {root,head,mouth,update,body,wakePoints:()=>[fin.getWorldPosition(V()),head.localToWorld(V(-.85,-.55,-.35)),head.localToWorld(V(.85,-.55,-.35))],headPosition:()=>head.getWorldPosition(V())};
}
