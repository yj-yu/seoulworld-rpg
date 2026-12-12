// 에그옐로우. 기존 청크의 실측 외벽에만 프레임을 덧댄다. 충돌, 상점과 옥상은 그대로 쓴다.
// OSM way 475187413 (OpenStreetMap contributors, ODbL 1.0): 15층, 72m.
// 기여 사진에서 본 입면과 상단 프레임을 반영. 게임 내 지붕 높이 60m, 패널 색과 치수는 추정.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { Color } from 'three';
import { decodeChunk, encodeChunk, decodeHLOD, encodeHLOD } from '../src/chunk-format.js';
const raw = readFileSync('public/chunks/c_-5_18.bin');
const chunk = decodeChunk(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const { lat, lon, building } = JSON.parse(readFileSync('contributions/places/seoul-snu-eggyellow.json'));
const o = JSON.parse(readFileSync('public/chunks/manifest.json')).origin;
const ox = (lon-o.lon)*o.kx, oz = (o.lat-lat)*o.kz;
const [target, extra] = chunk.buildings.filter(b => b.pts.length === 18 && b.pts.every((v,i) => Math.abs(v-(i%2?oz:ox))<32));
const hlod = readFileSync('public/chunks/hlod.bin');
const blocks = decodeHLOD(new Uint8Array(hlod).buffer);
const [far, duplicate] = blocks.filter(b=>Math.hypot(b.cx-ox,b.cz-oz)<1);
const encode = () => Buffer.from(encodeChunk(chunk.tx,chunk.tz,chunk.buildings,chunk.roads));
const pack = () => Buffer.from(encodeHLOD(blocks));
if (extra || duplicate || ![target,far].every(b=>b && [718,600].includes(Math.round(b.h*10))) ||
    !raw.equals(encode()) || !hlod.equals(pack())) throw Error('Egg Yellow source geometry changed');
far.h = target.h = 60;
target.hEst = 1;
[far.r,far.g,far.b] = [1,3,5].map(i=>Math.round(parseInt(building.wall.slice(i,i+2),16)*.86));
const p = target.pts, doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
const ivory = building.wall, graphite = building.accent, trim = '#bcb39f';
const buckets = [[], []];
for (let i=0; i<p.length; i+=2) {
  const j = (i+2)%p.length, x = p[i]-ox, z = p[i+1]-oz;
  const dx = p[j]-p[i], dz = p[j+1]-p[i+1], w = Math.hypot(dx,dz);

  const u=dx/w, v=dz/w;
  const rect = (l,r,b,t,d,hex,lit=0) => {
    const pt = (a,y) => [x+u*a+v*d,y,z+v*a-u*d];
    buckets[lit].push([[pt(l,b),pt(l,t),pt(r,t),pt(r,b)], [v,0,-u], new Color(hex).toArray()]);
  };
  // Warm stone panels, recessed bands between the shops and the mostly blind cinema wall.
  rect(0,w,4.1,60,.13,ivory);
  for(let y=4.8;y<60;y+=1.2) rect(0,w,y,y+.035,.155,trim);
  const cols=Math.ceil(w/3.6);
  for(let k=1;k<cols;k++) rect(k*w/cols,k*w/cols+.035,4.2,59.9,.16,trim);
  function ribbon(l,r,y,h,n) {
    rect(l,r,y,y+h,.18,graphite);
    for(let k=0;k<n;k++) {
      const g=l+(r-l)*k/n;
      rect(g+.06,g+(r-l)/n-.06,y+.12,y+h-.14,.21,k%3?'#31516b':'#395f7d');
    }
    rect(l,r,y-.14,y,.24,'#a59982');
  }
  rect(0,w,4.1,7.8,.17,'#303741');
  rect(0,w,4.14,4.5,.45,'#686c6a');
  rect(0,w,4.17,4.26,.47,'#ffdfac',1);
  if(w>12){
    for(const y of [9.9,13.7,17.5]) {
      for(const t of [.05,.76]) rect(w*t,w*(t+.19),y,y+.68,.18,graphite);
    }
    ribbon(.3*w,.7*w,7.8,12,Math.ceil(w/5));
    for(const y of [11.7,15.6]) rect(.3*w,.7*w,y,y+.17,.24,graphite);
    for(const y of [20.3,24.2]) ribbon(.03*w,.97*w,y,3.6,Math.ceil(w/2.1));
    ribbon(0,w,28.7,2.5,Math.ceil(w/3.6));
    // Two diagonals of narrow slit windows. Keep the crossing single.
    for(let k=0;k<5;k++) for(const side of k===2?[1]:[-1,1]) {
      const c=w*(.5+side*(k-2)*.15), y=33.2+k*4.53;
      rect(c-.32,c+.32,y,y+2.5,.19,trim);
      rect(c-.23,c+.23,y+.07,y+2.37,.22,graphite);
    }
  }
  ribbon(0,w,55.5,3.4,Math.max(1,Math.round(w/2.8)));
  rect(0,w,59.7,60.1,.23,'#c5baa1');
  if(w>30 || i===12) {
    const frame='#958b76';
    for(let k=0;k<=8;k++){
      const a=w*(.06+.88*k/8);
      rect(a-.085,a+.085,60,63.7,.03,frame);
    }
    for(const y of [60.1,63.6])rect(w*.05,w*.95,y,y+.15,.05,frame);
    // Lowercase gold rooftop lettering built from strokes on the frame.
    const stroke=(a,b,c,d)=>{
      const L=Math.hypot(c-a,d-b),dx=(b-d)*.078/L,dy=(c-a)*.078/L;
      const point=(s,t)=>[x+u*(w/2+5.28-s)+v*.36,61.23+t,z+v*(w/2+5.28-s)-u*.36];
      buckets[1].push([[point(a+dx,b+dy),point(a-dx,b-dy),point(c-dx,d-dy),point(c+dx,d+dy)],[v,0,-u],new Color('#ffbe40').toArray()]);
    };
    for(const [k,c] of [...'egg yellow'].entries()){
      const a=k*1.12;
      if('ego'.includes(c)){
        const end=c==='e'?14:16;
        for(let j=0;j<end;j++){
          const P=q=>[a+.51+.46*Math.cos(q*Math.PI/8),.6+.57*Math.sin(q*Math.PI/8)];
          stroke(...P(j),...P(j+1));
        }
        if(c==='e')stroke(a+.06,.6,a+.98,.6);
        if(c==='g'){stroke(a+.97,1.2,a+.97,-.39);stroke(a+.97,-.39,a+.74,-.56);stroke(a+.74,-.56,a+.19,-.56);}
      }
      if(c==='l')stroke(a+.55,0,a+.55,1.83);
      if(c==='y'){stroke(a+.1,1.2,a+.53,.06);stroke(a+.97,1.2,a+.3,-.59);}
      if(c==='w')for(let j=0;j<4;j++)stroke(a+.27*j,j%2?0:1.15,a+.27*(j+1),j%2?1.15:0);
    }
  }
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
  if(lit) mat.setEmissiveFactor([.61,.34,.08]);
  const prim=doc.createPrimitive().setMaterial(mat).setIndices(attr(new Uint16Array(idx),'SCALAR'));
  for(const [k,a] of Object.entries({POSITION:pos,NORMAL:norm,COLOR_0:color}))prim.setAttribute(k,attr(new Float32Array(a)));
  scene.addChild(doc.createNode(lit?'Egg_window_glow':'Egg_panel').setMesh(doc.createMesh().addPrimitive(prim)));
}
const tmp=mkdtempSync(join(tmpdir(),'egg-yellow-'));
try {
  const file=join(tmp,'raw.glb');
  await new NodeIO().write(file,doc);
  execFileSync('node_modules/.bin/gltf-transform',['meshopt',file,'public/models/heroes/egg-yellow.glb','--level','medium']);
} finally { rmSync(tmp,{recursive:true,force:true}); }
// ARCH covers other buildings in this tile. Refresh the source fingerprint only.
const archFile='public/data/arch-inst/-5_18.bin', mapFile='public/data/arch-map/index.json';
const arch=readFileSync(archFile), index=readFileSync(mapFile,'utf8');
const id=chunk.buildings.indexOf(target), sha=b=>createHash('sha256').update(b).digest('hex');
const old=arch.toString('hex',16,48), next=sha(encode());
if (old!==JSON.parse(index).chunks['c_-5_18.bin'].chunkSha256) throw Error('ARCH map mismatch');
for (let i=48; i<arch.length; i+=28) if(arch.readUInt16LE(i+26)===id) throw Error('Rebake ARCH first');
arch.write(next,16,32,'hex');
writeFileSync(archFile,arch);
writeFileSync(mapFile,index.replace(old,next));
writeFileSync('public/chunks/c_-5_18.bin',encode());
writeFileSync('public/chunks/hlod.bin',pack());
