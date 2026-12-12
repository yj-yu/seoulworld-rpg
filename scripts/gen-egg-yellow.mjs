// 에그옐로우. 기존 청크의 실측 외벽에만 프레임을 덧댄다. 충돌, 상점과 옥상은 그대로 쓴다.
// OSM way 475187413 (OpenStreetMap contributors, ODbL 1.0): 15층, 72m.
// 패널색은 seoul-snu-eggyellow 기여 자료, 창 분할과 입면 깊이는 추정.
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { Color } from 'three';
import { decodeChunk } from '../src/chunk-decode.js';
const raw = readFileSync('public/chunks/c_-5_18.bin');
const { buildings } = decodeChunk(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const { lat, lon, building } = JSON.parse(readFileSync('contributions/places/seoul-snu-eggyellow.json'));
const o = JSON.parse(readFileSync('public/chunks/manifest.json')).origin;
const ox = (lon-o.lon)*o.kx, oz = (o.lat-lat)*o.kz;
const target = buildings.find(b => Math.abs(b.h-71.8)<.1 && b.pts.every((v,i) => Math.abs(v-(i%2?oz:ox))<32));
if (!target) throw new Error('Egg Yellow footprint changed');
const p = target.pts, doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
const yellow = building.wall, graphite = building.accent, silver = '#bbc2c5';
const buckets = [[], []];
for (let i=0; i<p.length; i+=2) {
  const j = (i+2)%p.length, x = p[i]-ox, z = p[i+1]-oz;
  const dx = p[j]-p[i], dz = p[j+1]-p[i+1], w = Math.hypot(dx,dz);
  if (w<5) continue;
  const u=dx/w, v=dz/w;
  const rect = (l,r,b,t,d,hex,lit=0) => {
    const pt = (a,y) => [x+u*a+v*d,y,z+v*a-u*d];
    buckets[lit].push([[pt(l,b),pt(l,t),pt(r,t),pt(r,b)], [v,0,-u], new Color(hex).toArray()]);
  };
  // Keep the shop fascia at street level and the existing tower lettering at the crown.
  const count = Math.max(2,Math.round(w/2.6)), step=w/count;
  for (let floor=0;floor<13;floor++) {
    const y=5.3+floor*4.62;
    rect(0,w,y,y+4.62,.115, floor===2 || floor===8 ? graphite : yellow);
    rect(0,w,y+.1,y+.24,.15,'#91621a');
    rect(.27,w-.27,y+1.37,y+4.11,.16,graphite);
    for(let k=0;k<count;k++) {
      const l=k*step, r=l+step;
      const on = (floor*7+k*3+i)%13<3;
      rect(l+.34,r-.26,y+1.57,y+3.95,.19, ['#244357','#355464','#233848'][(k+floor)%3],+on);
      rect(l+.07,l+.29,y+.01,y+4.62,.23,k%3 ? '#fac83c' : silver);
    }
  }
  rect(.05,w-.05,4.6,5.3,.26,graphite);
  rect(.07,w-.07,4.66,4.77,.29,'#ffcb68',1);
  rect(.05,w-.05,70.65,71.51,.21,yellow);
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
  scene.addChild(doc.createNode(lit?'Egg_window_glow':'Egg_panel').setMesh(doc.createMesh().addPrimitive(prim)));
}
const tmp=mkdtempSync(join(tmpdir(),'egg-yellow-'));
try {
  const file=join(tmp,'raw.glb');
  await new NodeIO().write(file,doc);
  execFileSync('node_modules/.bin/gltf-transform',['meshopt',file,'public/models/heroes/egg-yellow.glb','--level','medium']);
} finally { rmSync(tmp,{recursive:true,force:true}); }
