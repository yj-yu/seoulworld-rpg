// 홍대입구역 양화로 188 AK&홍대, OSM 618134177 (OpenStreetMap contributors, ODbL).
// 현장 사진 참조: https://holiday-inn-express-hongdae.seoulhotelspage.com/en/
// 객실 자주색 격자와 유리 상층, 쇼핑몰 분할 패널. 사진을 모델에 넣지 않는다.
// 지상부는 청크 외곽과 높이를 유지한다. 객실동 사이 빈 공간은 어두운 유리로 근사.
// 층별 높이, 패널색, 야간 조명과 창 개수는 추정. 간판 추가 없음.
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { Color } from 'three';
import { decodeChunk } from '../src/chunk-decode.js';
const raw = readFileSync('public/chunks/c_-10_1.bin');
const { buildings } = decodeChunk(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const target = buildings.find(b => Math.abs(b.h-60.3)<.02 && b.pts.length===30 && Math.abs(b.pts[0]+4508.7)<.1);
if (!target) throw new Error('AK& Hongdae footprint changed');
const p = target.pts, points = Array.from({length:p.length/2}, (_,i)=>[p[2*i],p[2*i+1]]).reverse();
const avg = k => points.reduce((s,q)=>s+q[k],0)/points.length;
const ox=avg(0), oz=avg(1), doc=new Document(), buffer=doc.createBuffer(), scene=doc.createScene();
const buckets=[[],[]];
const glass=['#326477','#355469','#3c7081','#355769','#557887'], mullion='#35424b';
for (let i=0; i<points.length; i++) {
  const [x,z]=points[i], [bx,bz]=points[(i+1)%points.length];
  const w=Math.hypot(bx-x,bz-z), u=(bx-x)/w, v=(bz-z)/w;
  const point=(a,y,d)=>[x-ox+u*a+v*d,y,z-oz+v*a-u*d];
  function rect(l,r,b,t,d,color,lit=0) {
    if (!(l<r && b<t)) throw new Error('Invalid panel');
    buckets[lit].push([[point(l,b,d),point(l,t,d),point(r,t,d),point(r,b,d)], [v,0,-u], new Color(color).toArray()]);
  }
  function ledge(y,d) {
    rect(0,w,y,y+.18,d,'#d4d3ce');
    buckets[0].push([[point(0,y+.18,d),point(0,y+.18,.07),point(w,y+.18,.07),point(w,y+.18,d)], [0,1,0], new Color('#b9bebb').toArray()]);
    buckets[0].push([[point(w,y,d),point(w,y,.07),point(0,y,.07),point(0,y,d)], [0,-1,0], new Color('#565862').toArray()]);
  }
  // Cladding starts above shop doors. The broad apertures follow the two-storey shop windows.
  rect(-.09,w+.09,4.75,25.6,.11,'#767e81');
  const n=Math.max(1,Math.round(w/2.1)), step=w/n;
  for(let k=0;k<n;k++){
    const l=k*step, r=l+step;
    rect(l+.025,r-.025,4.8,25.25,.15,['#a6aaab','#a4a9a8','#acb1b3','#a3a9ad'][(k+2*i)%4]);
    const a=(x+u*(l+r)/2-ox)*.751 + (z+v*(l+r)/2-oz)*.66;
    if(Math.abs(u)>.68 && (a>31 || (a<-2 && a>-29))){
      const low=a>31?6:13;
      rect(l+.065,r-.065,low,low+7,.2,glass[k%5],+(k%4<2));
      rect(l,r,low+3.6,low+3.81,.22,mullion);
    }
  }
  for(let y=9;y<25;y+=4)rect(0,w,y,y+.06,.18,'#81898b');
  ledge(25.35,.39);
  rect(-.07,w+.07,25.53,29.5,.13,'#1c3542');
  rect(0,w,25.68,25.8,.21,'#e3d8a9',1);
  rect(0,w,28.48,29.43,.18,'#2a3e58');
  // Six rose-grey room tiers. The centre bay is recessed optically, behind denser mullions.
  const cols=Math.max(1,Math.round(w/3.75)), c=w/cols;
  rect(-.09,w+.09,29.5,51.1,.13,'#78616b');
  for(let k=0;k<cols;k++){
    const l=k*c,r=l+c,a=(x+u*(l+r)/2-ox)*.751 + (z+v*(l+r)/2-oz)*.66;
    const gap=Math.abs(a+8)<7.8;
    for(let f=0;f<6;f++){
      const y=29.5+f*3.6;
      const on=!gap && (k*11 + f*7 + i*3)%17<4;
      rect(l+.02,r-.02,y+.03,y+3.57,.15,gap?'#2e3b44':(f+k)%3?'#b29ca2':'#a79099');
      rect(l+c*.1,r-c*.1,y+.31,y+3.3,.18,'#ded7cd');
      rect(l+c*.13,r-c*.13,y+.43,y+3.26,.21,glass[(i+f+k)%5],+on);
      rect(l+c*.13,r-c*.13,y+2.9,y+3.26,.24,'#68989a');
      rect(l+c*.63,l+c*.66,y+.43,y+3.26,.24,mullion);
      rect(l+c*.13,r-c*.13,y+.9,y+1,.25,mullion);
    }
  }
  ledge(51,.39);
  // Wraparound top glazing and roof screen.
  rect(-.13,w+.13,51.18,60.27,.17,mullion);
  for(let k=0;k<n;k++){
    const l=k*step,r=l+step;
    rect(l+.04,r-.04,51.24,54.28,.2,glass[k%5],+((k+i)%9<2));
    rect(l+.04,r-.04,54.32,55.51,.2,'#c1d1d1');
    rect(l+.04,r-.04,55.55,58.71,.2,glass[(k+2)%5]);
    rect(l+.04,r-.04,58.75,60.12,.2,'#2f4058');
    rect(l,l+.075,25.62,29.5,.24,'#849397');
  }
  ledge(60.12,.33);
}
for(const [lit,faces] of buckets.entries()) {
  const pos=[],norm=[],color=[],idx=[];
  for(const [pts,n,c] of faces) {
    const k=pos.length/3;
    for(const q of pts){pos.push(...q);norm.push(...n);color.push(...c)}
    idx.push(k,k+1,k+2,k,k+2,k+3);
  }
  const attr=(array,type='VEC3')=>doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);
  const mat=doc.createMaterial().setRoughnessFactor(.48).setMetallicFactor(.14);
  if(lit) mat.setEmissiveFactor([.65,.48,.31]);
  const prim=doc.createPrimitive().setMaterial(mat).setIndices(attr(new Uint16Array(idx),'SCALAR'));
  for(const [k,a] of Object.entries({POSITION:pos,NORMAL:norm,COLOR_0:color}))prim.setAttribute(k,attr(new Float32Array(a)));
  scene.addChild(doc.createNode(lit?'AK_glow':'AK_panel').setMesh(doc.createMesh().addPrimitive(prim)));
}
const tmp=mkdtempSync(join(tmpdir(),'ak-hongdae-'));
try {
  const file=join(tmp,'raw.glb');
  await new NodeIO().write(file,doc);
  execFileSync('node_modules/.bin/gltf-transform',['meshopt',file,'public/models/heroes/ak-hongdae.glb','--level','medium']);
} finally { rmSync(tmp,{recursive:true,force:true}); }
