import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
const AMB='#F2A93B',INK='#17191B',BONE='#E6E3DB';
const mat=(c,rough=.55,o={})=>new THREE.MeshPhysicalMaterial({color:c,roughness:rough,metalness:0,...o});
const lit=(c,i=.9)=>mat(c,.45,{emissive:c,emissiveIntensity:i*.3});
const G=()=>new THREE.Group();
function add(g,geo,m,x,y,z){const o=new THREE.Mesh(geo,m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;g.add(o);return o}
const box=(g,w,h,d,r,m,x,y,z)=>add(g,new RoundedBoxGeometry(w,h,d,5,r),m,x,y,z);
function knob(g,x,y,z,r,v,body,mark,h=1.1){
  add(g,new THREE.CylinderGeometry(r*1.16,r*1.2,.12,64),mat('#0b0c0d',.8),x,y+.06,z);
  const p=[[0,0],[r,0],[r*.98,h*.2],[r*.9,h*.92],[r*.84,h],[0,h]].map(a=>new THREE.Vector2(...a));
  const k=G();k.position.set(x,y+.1,z);k.rotation.y=-(-135+270*v)*Math.PI/180;
  add(k,new THREE.LatheGeometry(p,72),mat(body,.42),0,0,0);
  add(k,new THREE.BoxGeometry(r*.13,.05,r*.62),lit(mark,.35),0,h+.01,-r*.48);
  for(let i=0;i<28;i++){const a=i/28*Math.PI*2;const b=add(k,new THREE.BoxGeometry(r*.05,h*.62,r*.06),mat(body,.5),Math.sin(a)*r*.955,h*.46,Math.cos(a)*r*.955);b.rotation.y=a}
  g.add(k)}
function print(g,w,d,y,draw){const s=90,c=document.createElement('canvas');c.width=w*s;c.height=d*s;const x=c.getContext('2d');x.scale(s,s);x.translate(w/2,d/2);x.textAlign='center';x.textBaseline='middle';draw(x);
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;const m=new THREE.Mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshStandardMaterial({map:t,transparent:true,roughness:.6}));m.rotation.x=-Math.PI/2;m.position.y=y+.012;m.receiveShadow=true;g.add(m)}
const T=(x,s,px,pz,size,col,al='center',wt=600)=>{x.fillStyle=col;x.font=`${wt} ${size}px Inter`;x.textAlign=al;x.fillText(s,px,pz)};
function screenTex(w,d,round,syn){const s=110,c=document.createElement('canvas');c.width=w*s;c.height=d*s;const x=c.getContext('2d');x.scale(s,s);x.fillStyle='#0B0C0D';x.fillRect(0,0,w,d);
  const n=9,x0=w*(round?.2:.05),x1=w*(round?.8:.95);for(let k=n-1;k>=0;k--){x.beginPath();for(let i=0;i<=300;i++){const u=i/300,px=x0+u*(x1-x0),am=Math.exp(-u*(3.4+k*.12))*d*(round?.13:.2);const ph=(u*3)%1,m=k/(n-1),wv=syn?((1-m)*Math.sin(2*Math.PI*ph)+m*(1-2*ph))*d*.1:Math.sin(2*Math.PI*Math.pow(u,.6)*7.5)*am;const y=d*(round?.63:syn?.8:.72)-k*d*(round?.035:.05)-wv;i?x.lineTo(px,y):x.moveTo(px,y)}
   x.strokeStyle=k?`rgba(242,244,247,${.12+.4*Math.pow(1-k/n,2)})`:AMB;x.lineWidth=k?.022:.06;x.stroke()}
  if(round){T(x,'124',w/2,d*.79,d*.09,'#F2F4F7');T(x,'swing 58%',w/2,d*.87,d*.045,'#A3ABB5','center',500)}else{T(x,syn?'110 Hz':'124 BPM',w*.95,d*.13,d*.11,'#F2F4F7','right');T(x,syn?'A2':'Kick',w*.05,d*.13,d*.11,AMB,'left')}
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return new THREE.MeshBasicMaterial({map:t,toneMapped:false})}
function screen(g,w,d,x,y,z,syn){box(g,w+.35,.16,d+.35,.07,mat('#050606',.25),x,y+.06,z);const m=new THREE.Mesh(new THREE.PlaneGeometry(w,d),screenTex(w,d,false,syn));m.rotation.x=-Math.PI/2;m.position.set(x,y+.15,z);g.add(m)}
const KICK=[0,4,8,12],ON=[0,3,4,8,11,12];
const V=['Kick','Clap','Closed','Open'],P=['Tone','Decay','Level'];
const vals=[[.42,.6,.85],[.5,.35,.7],[.7,.2,.6],[.62,.55,.45]];
function play(g,x,y,z,r,bodyc,icon){add(g,new THREE.CylinderGeometry(r,r*1.03,.5,64),mat(bodyc,.45),x,y+.28,z);const s=new THREE.Shape();s.moveTo(-.3*r,-.4*r);s.lineTo(-.3*r,.4*r);s.lineTo(.45*r,0);const m=new THREE.Mesh(new THREE.ShapeGeometry(s),lit(icon,.2));m.rotation.x=-Math.PI/2;m.position.set(x,y+.54,z);g.add(m)}
const D={
 A(){const g=G(),W=34,Z=13,H=1.8,y=H;box(g,W,H,Z,.45,mat('#34383C',.62),0,H/2,0);
  screen(g,7.4,4,-12.1,y,-3.3);
  for(let v=0;v<4;v++)for(let p=0;p<3;p++)knob(g,-5.6+v*5.1+(p-1)*1.52,y,-3.6,.62,vals[v][p],'#101214',v===0?AMB:'#F2F4F7',.95);
  knob(g,14.6,y,-5.1,.85,.5,AMB,INK);knob(g,14.6,y,-.7,.85,.58,AMB,INK);
  for(let i=0;i<16;i++){const on=ON.includes(i);box(g,1.45,.55,2.5,.14,on?lit(AMB,.55):mat(i%4?'#3A3E42':'#565B60',.6),-12.05+i*1.72+Math.floor(i/4)*.22,y+.27,3.7)}
  play(g,-14.9,y,3.7,1.05,'#E6E3DB',INK);
  print(g,W,Z,y,x=>{V.forEach((n,v)=>{const cx=-5.6+v*5.1;T(x,n,cx,-.55,.66,v?'#F2F4F7':AMB);T(x,'Tone',cx-1.52,-2.1,.46,'#A3ABB5','center',500);T(x,'Level',cx+1.52,-2.1,.46,'#A3ABB5','center',500);T(x,'Decay',cx,-2.1,.46,'#A3ABB5','center',500);if(v){x.fillStyle='#3A3E42';x.fillRect(cx-2.57,-5,.04,5)}});
   T(x,'Tempo',14.6,-3.45,.5,'#A3ABB5','center',500);T(x,'Swing',14.6,.95,.5,'#A3ABB5','center',500);for(let i=0;i<16;i++)T(x,String(i+1),-12.05+i*1.72+Math.floor(i/4)*.22,2.02,.38,'#A3ABB5','center',500)});return g},
 B(){const g=G(),W=16,Z=24,H=1.9,y=H;box(g,W,H,Z,.8,mat(BONE,.6),0,H/2,0);
  screen(g,7.4,4.6,-3.4,y,-8.7);play(g,5.4,y,-10.3,.95,INK,AMB);knob(g,5.4,y,-7.1,1.05,.5,INK,AMB,1.35);
  [[-5.4,.42],[-1.8,.6],[1.8,.85],[5.4,.58]].forEach(([x,v],i)=>knob(g,x,y,-3.2,1,v,i===3?AMB:'#C9C5BB',INK,1.05));
  for(let i=0;i<4;i++)box(g,3.1,.4,1.35,.18,i?mat('#C9C5BB',.6):lit(AMB,.35),-5.4+i*3.6,y+.19,.75);
  for(let i=0;i<16;i++){const on=ON.includes(i);box(g,3.1,.62,1.75,.2,on?lit(AMB,.35):mat(i<16&&Math.floor(i/4)%2?'#34383B':'#26292C',.6),-5.4+(i%4)*3.6,y+.3,3.35+Math.floor(i/4)*2.12)}
  // play in de zijkant boven: ronde knop rechts naast scherm
  print(g,W,Z,y,x=>{['Tone','Decay','Level','Swing'].forEach((n,i)=>T(x,n,-5.4+i*3.6,-1.35,.5,'#4A4E52'));T(x,'Tempo',5.4,-5.25,.5,'#4A4E52')});
  print(g,W,Z,y+.4,x=>V.forEach((n,i)=>T(x,n,-5.4+i*3.6,.75,.56,INK)));
  return g},
 C(){const g=G(),H=1.7,y=H,R=11;const pr=[[0,0],[R-.3,0],[R,.3],[R,H-.35],[R-.35,H],[0,H]].map(a=>new THREE.Vector2(...a));add(g,new THREE.LatheGeometry(pr,160),mat(AMB,.5),0,0,0);
  const r=4.15;add(g,new THREE.CylinderGeometry(r+.35,r+.35,.2,128),mat('#050606',.25),0,y+.06,0);const m=new THREE.Mesh(new THREE.CircleGeometry(r,128),screenTex(r*2,r*2,true));m.rotation.x=-Math.PI/2;m.position.y=y+.17;g.add(m);
  for(let i=0;i<16;i++){const a=i/16*Math.PI*2,on=ON.includes(i),k=G();k.rotation.y=-a;const s=new THREE.Shape(),h=.165,r0=7.75,r1=10.25;s.absarc(0,0,r1,Math.PI/2-h,Math.PI/2+h,false);s.absarc(0,0,r0,Math.PI/2+h*.98,Math.PI/2-h*.98,true);const e=new THREE.ExtrudeGeometry(s,{depth:.4,bevelEnabled:true,bevelSize:.09,bevelThickness:.09,bevelSegments:4,curveSegments:16});const o=new THREE.Mesh(e,on?lit('#FFF6E4',.5):mat(i%4?'#26292C':'#474C50',.6));o.rotation.x=-Math.PI/2;o.position.y=y+.05;o.castShadow=o.receiveShadow=true;k.add(o);g.add(k)}
  // vaste basis met regelaars
  const bz=17.2;box(g,22,H,9.6,.8,mat('#34383C',.6),0,H/2,bz);
  [[-8.6,.42],[-5.2,.6],[-1.8,.85],[4.2,.5],[7.6,.58]].forEach(([x,v],i)=>knob(g,x-0,y,bz-1.75,1.05,v,i>2?AMB:'#101214',i>2?INK:AMB,1.05));
  V.forEach((n,i)=>box(g,3.1,.42,1.7,.2,i?mat('#474C50',.6):lit(AMB,.35),-8.6+i*3.5,y+.2,bz+3));play(g,8,y,bz+3,1.15,BONE,INK);
  print(g,22,9.6,y,()=>{});const pg=G();pg.position.z=bz;g.add(pg);
  print(pg,22,9.6,y,x=>{['Tone','Decay','Level'].forEach((n,i)=>T(x,n,-8.6+i*3.4,.05,.5,'#C9CED4'));T(x,'Tempo',4.2,.05,.5,'#C9CED4');T(x,'Swing',7.6,.05,.5,'#C9CED4')});
  print(pg,22,9.6,y+.43,x=>V.forEach((n,i)=>T(x,n,-8.6+i*3.5,3,.56,i?'#F2F4F7':INK)));
  g.position.z=-6;const w=G();w.add(g);return w}
};
D.D=()=>{const g=G(),W=31,Z=14.5,H=1.7,y=H;box(g,W,H,Z,.5,mat('#34383C',.6),0,H/2,0);
  box(g,W-1.2,.3,7.7,.12,mat('#0d0e0f',.7),0,y,2.9);
  screen(g,9.6,4,-9.4,y,-4.3,true);
  [[-1.6,.62],[1.9,.35],[5.4,.5],[8.9,.7]].forEach(([x,v],i)=>knob(g,x,y,-4.7,1.05,v,i?'#101214':AMB,i?'#F2F4F7':INK,1.05));
  play(g,12.9,y,-5.3,.8,BONE,INK);add(g,new THREE.CylinderGeometry(.8,.83,.5,64),mat('#E5534B',.45),12.9,y+.28,-3);
  const n=15,kw=(W-1.8)/n;for(let i=0;i<n;i++){const d=[0,4].includes(i);box(g,kw-.09,.95,7.1,.14,d?lit(AMB,.5):mat(BONE,.45),-(W-1.8)/2+kw*(i+.5),y+(d?.22:.4),2.95)}
  for(let i=0;i<n-1;i++)if([0,1,3,4,5].includes(i%7))box(g,kw*.56,1.1,4.3,.14,mat('#17191B',.4),-(W-1.8)/2+kw*(i+1),y+.95,1.5);
  print(g,W,Z,y,x=>['Shape','Filter','Decay','Space'].forEach((t,i)=>T(x,t,-1.6+i*3.5,-2.6,.56,i?'#C9CED4':AMB)));return g};
window.shot=(n,W,H,cam,look,fov=26)=>{document.body.innerHTML='';const r=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});r.setSize(W,H);r.setPixelRatio(1.5);r.shadowMap.enabled=true;r.shadowMap.type=THREE.PCFSoftShadowMap;r.toneMapping=THREE.NeutralToneMapping;r.toneMappingExposure=.8;document.body.appendChild(r.domElement);
 const s=new THREE.Scene();s.background=new THREE.Color('#1A1C1E');const pm=new THREE.PMREMGenerator(r);s.environment=pm.fromScene(new RoomEnvironment(),.04).texture;s.environmentIntensity=.55;
 const l=new THREE.DirectionalLight('#fff1dc',2.6);l.position.set(-16,30,-12);l.castShadow=true;l.shadow.mapSize.set(2048,2048);Object.assign(l.shadow.camera,{left:-28,right:28,top:28,bottom:-28,far:90});l.shadow.radius=6;l.shadow.bias=-.0004;l.shadow.normalBias=.03;s.add(l);
 const f=new THREE.Mesh(new THREE.PlaneGeometry(400,400),new THREE.MeshStandardMaterial({color:'#4A4D50',roughness:.95}));f.rotation.x=-Math.PI/2;f.receiveShadow=true;s.add(f);
 s.add(D[n]());const c=new THREE.PerspectiveCamera(fov,W/H,1,300);c.position.set(...cam);c.lookAt(...look);r.render(s,c)};
window.ready=document.fonts.load('600 20px Inter').then(()=>1);
