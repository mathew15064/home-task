import * as T from 'three';
const noiseGLSL=`
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=noise(p)*a;p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return v;}`;
const rng=(()=>{let s=421;return()=>((s=(s*1664525+1013904223)>>>0)/4294967296)})();
export function createWorld(scene){
 scene.fog=new T.FogExp2(0x596f73,.013);
 const sky=new T.Mesh(new T.SphereGeometry(180,40,24),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,fog:false,uniforms:{time:{value:0}},vertexShader:`varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`varying vec3 vDir;uniform float time;${noiseGLSL}
 void main(){vec3 d=normalize(vDir);float h=d.y;vec3 sun=normalize(vec3(-.48,.31,-.84));float a=max(dot(d,sun),0.);vec3 col=mix(vec3(.27,.37,.39),vec3(.012,.038,.065),smoothstep(-.12,.82,h));col+=vec3(.55,.28,.065)*pow(a,8.);col+=vec3(2.1,1.35,.55)*smoothstep(.9981,.999,a);col+=vec3(.5,.24,.07)*pow(a,80.);vec2 p=d.xz/(.32+max(h,0.))*3.;float n=fbm(p+vec2(time*.018,0));float wisps=smoothstep(.43,.72,n)*smoothstep(-.06,.2,h);col=mix(col,vec3(.08,.14,.19)+vec3(.38,.20,.07)*pow(a,9.),wisps*.75);gl_FragColor=vec4(col,1.);#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`.replace(';#include',';\n#include')}));scene.add(sky);
 scene.add(new T.HemisphereLight(0xc9e4e4,0x59422e,2.5));const sun=new T.DirectionalLight(0xffd4a0,4.5);sun.position.set(-35,26,18);scene.add(sun);const rim=new T.DirectionalLight(0xffa951,3.5);rim.position.set(10,12,-26);scene.add(rim);const fill=new T.DirectionalLight(0x9edbe0,1.8);fill.position.set(22,9,26);scene.add(fill);
 const mountains=[];
 function peak(x,z,r,h,base,seed,far=false){
  const seg=far?24:60,rings=far?15:34,v=[],idx=[],c=[];const rock=new T.Color(),top=new T.Color(0x647e70);
  for(let i=0;i<=rings;i++){let u=i/rings;for(let j=0;j<=seg;j++){let a=j/seg*Math.PI*2;let ridge=1+.22*Math.sin(a*5+seed)+.14*Math.cos(a*9-seed)+.09*Math.sin(a*17+u*13)+.055*Math.sin(a*29+u*31);let profile=Math.pow(Math.max(0,1-Math.pow(u,2.4)),.48)*(1-.42*u);let rr=r*profile*ridge*(1+.12*Math.sin(u*18+a*2)+.075*Math.sin(u*41+a*7));let yy=h*u+Math.sin(a*6+u*14)*Math.sin(u*Math.PI)*h*.052;v.push(x+Math.cos(a)*rr+u*u*r*.25*Math.sin(seed),base+yy+Math.sin(a*11+u*20)*Math.sin(u*Math.PI)*h*.022,z+Math.sin(a)*rr+u*u*r*.22*Math.cos(seed));rock.setHSL(.48+(seed%1)*.05,.12,.08+u*.09+.045*Math.sin(a*9+u*14));rock.lerp(top,Math.max(0,Math.sin(a*5+seed)*.18+u*.18));c.push(rock.r,rock.g,rock.b);if(i<rings&&j<seg){let k=i*(seg+1)+j;idx.push(k,k+1,k+seg+1,k+1,k+seg+2,k+seg+1);}}}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('color',new T.Float32BufferAttribute(c,3));g.setIndex(idx);g.computeVertexNormals();const o=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.96,side:T.DoubleSide}));scene.add(o);mountains.push({o,x});
 }
 for(let i=0;i<40;i++){let x=(rng()-.5)*210,z=-25-rng()*98;peak(x,z,5+rng()*11,17+rng()*32,-27,rng()*100);}
 for(const [x,z,r,h] of [[-36,12,10,19],[33,-8,13,21],[-29,-22,11,29],[25,-24,10,27],[-7,-37,9,32],[12,-48,11,40],[-42,-23,15,47],[39,-32,13,46]])peak(x,z,r,h,-25,rng()*100);
 // A low distant ridge prevents a flat horizon from appearing through gaps.
 for(let i=0;i<11;i++){const x=-100+i*20,z=-125-rng()*16;peak(x,z,17+rng()*5,22+rng()*16,-30,rng()*100,true);}
 const ground=new T.Mesh(new T.PlaneGeometry(340,340),new T.MeshStandardMaterial({color:0x586667,roughness:1}));ground.rotation.x=-Math.PI/2;ground.position.y=-29;scene.add(ground);
 const canvas=document.createElement('canvas');canvas.width=256;canvas.height=128;const ctx=canvas.getContext('2d');for(let i=0;i<42;i++){let x=30+rng()*196,y=32+rng()*64,r=12+rng()*38,g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,'rgba(255,255,255,.16)');g.addColorStop(.5,'rgba(255,255,255,.10)');g.addColorStop(1,'rgba(255,255,255,0)');ctx.fillStyle=g;ctx.fillRect(0,0,256,128);}const cloudTex=new T.CanvasTexture(canvas),clouds=[];
 for(let i=0;i<85;i++){const m=new T.SpriteMaterial({map:cloudTex,color:i%5===0?0xd8bc92:0xb5c3bd,opacity:.43,transparent:true,depthWrite:false});const s=new T.Sprite(m);s.position.set((rng()-.5)*125,-18+rng()*9,-60+rng()*74);s.scale.set(22+rng()*32,5+rng()*8,1);scene.add(s);clouds.push({s,x:s.position.x,y:s.position.y,z:s.position.z,opacity:.43,near:false});}
 // Sparse high-altitude wisps cross the flight corridor and separate around the dragon.
 for(let i=0;i<14;i++){const s=new T.Sprite(new T.SpriteMaterial({map:cloudTex,color:0xd1e0df,opacity:.21,transparent:true,depthWrite:false}));s.position.set((rng()-.5)*155,1+rng()*9,-5+rng()*12);s.scale.set(14+rng()*12,2.3+rng()*2.8,1);scene.add(s);clouds.push({s,x:s.position.x,y:s.position.y,z:s.position.z,opacity:.21,near:true});}
 const dust=new Float32Array(420*3);for(let i=0;i<420;i++)dust.set([(rng()-.5)*90,-7+rng()*30,(rng()-.5)*70],i*3);const dg=new T.BufferGeometry();dg.setAttribute('position',new T.BufferAttribute(dust,3));const dustMesh=new T.Points(dg,new T.PointsMaterial({color:0xf1c68a,size:.05,transparent:true,opacity:.4}));scene.add(dustMesh);
 const wrap=(x,center,span)=>center+T.MathUtils.euclideanModulo(x-center+span/2,span)-span/2;
 return {update(t,travel=0,head=null){
  sky.position.x=travel;ground.position.x=travel;dustMesh.position.x=travel;
  sky.material.uniforms.time.value=t;
  for(const {o,x} of mountains)o.position.x=wrap(x,travel,220)-x;
  let displaced=0;
  for(const cloud of clouds){
   const {s,x,y,z,near,opacity}=cloud;
   const wx=wrap(x-t*(near?1.7:.45),travel,near?160:190);
   let spread=0;
   if(near&&head){const dx=wx-(head.x-5),dz=z-head.z;spread=Math.exp(-dx*dx/170-dz*dz/36);if(spread>.25)displaced++;}
   s.position.set(wx,y+spread*(z>0?1.4:-1.0),z+Math.sign(z+.1)*spread*5.0);
   s.material.opacity=opacity*(1-.55*spread);
  }
  return displaced;
 }};
}
