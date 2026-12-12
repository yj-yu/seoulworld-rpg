// 신림역 타임스트림 (옛 포도몰), 신림로 330.
// OSM way 468665993 (OpenStreetMap contributors, ODbL 1.0), 15층, 66m.
// 전경 https://blog.naver.com/kkaarraa/223133539159
// 야간 조명 https://blog.naver.com/jaeyeong_1000/223312303463
// 입구 https://blog.naver.com/dalbodeure_bydanmi/222580302263
// 게임의 기존 외곽선에 맞춰 사진 속 유리 곡면과 대각 루버를 근사한다.
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { Color } from 'three';
import { decodeChunk } from '../src/chunk-decode.js';
const raw = readFileSync('public/chunks/c_-9_18.bin');
const { buildings } = decodeChunk(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const lat=37.483863245, lon=126.930176549;
const o = JSON.parse(readFileSync('public/chunks/manifest.json')).origin;
const ox = (lon-o.lon)*o.kx, oz = (o.lat-lat)*o.kz;
const target = buildings.find(b => Math.abs(b.h-66.1)<.1 && b.pts.every((v,i) => Math.abs(v-(i%2?oz:ox))<32));
if (!target) throw new Error('Times Stream footprint changed');
const p = target.pts, doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene();
const silver='#dfdcd2', mullion='#34434d';
let along=0;
const buckets = [[], []];
for (let i=0; i<p.length; i+=2) {
  const j = (i+2)%p.length, x = p[i]-ox, z = p[i+1]-oz;
  const dx = p[j]-p[i], dz = p[j+1]-p[i+1], w = Math.hypot(dx,dz);
  if (w<1) continue;
  const u=dx/w, v=dz/w;
  const rect = (l,r,b,t,d,hex,lit=0,rise=0) => {
    const pt = (a,y) => [x+u*a+v*d,y,z+v*a-u*d];
    buckets[lit].push([[pt(l,b),pt(l,t),pt(r,t+rise),pt(r,b+rise)], [v,0,-u], new Color(hex).toArray()]);
  };
  // 서북측 교차로를 감싸는 곡면. 저층 상가와 북측 옥상 명판의 공간을 남긴다.
  if (i<26) {
    rect(-.04,w+.04,4.65,62.3,.12,'#a6a39d');
    for(let f=1;f<13;f++) rect(0,w,5+f*4.38,5.09+f*4.38,.16,'#777675');
    continue;
  }

  // 중간 유리면은 가는 격자, 양옆은 층마다 엇갈리는 흰색 패널.
  const curve=i>=32 && i<=42, fin=i===32 || i===34;
  const n=Math.ceil(w/(curve?1.22:2.5)), pitch=w/n;
  const base=4.65, stride=4.43, top=base+13*stride;
  rect(-.05,w+.05,base,top,.12,curve?'#7395a5':'#4c7b86');
  for(let a=0;a<n;a++) {
    const l=a*pitch;
    rect(l,l+.067,base,top,.16,mullion);
    if(!curve) rect(l+.07,l+.22,base,top,.18,silver);
  }
  for(let f=0;f<13;f++) {
    const y=base+f*stride;
    rect(-.04,w+.04,y,y+(curve ? .16 : .36),.2,curve?mullion:silver);
    if (!curve) {
      for(let a=0;a<n;a++) {
        const l=a*pitch;
        if((a+i+f)%3===0) rect(l+.21,l+pitch*.62,y+.33,y+stride,.19,silver);
        if((a*7+f+i)%5===0) rect(l+pitch*.65,l+pitch-.04,y+.37,y+stride,.18,'#254857');
      }
    } else if(f<12) {
      // 누적 호 길이로 이웃 패널의 대각선을 이어 준다.
      const phase=-along/6.05;
      const y0=y+stride*(phase-Math.floor(phase));
      const rise=-stride*w/6.05;
      for(let slat=0;slat<4;slat++) {
        const y1=y0+slat*.37;
        if(y1+rise<base || y1+.18>top) continue;
        rect(-.06,w+.06,y1,y1+.15,.32,slat===3?'#e8edf3':'#405263',+(slat===3),rise);
      }
    }
  }
  if(curve) along+=w;
  if(fin||i===42) rect(.02,.34,base,top,.35,silver);
  if(i===26||i===28||i===46||i===48) {
    rect(0,w,base,base+.66,.33,silver);
    rect(0,w,base,base+.09,.36,'#f3d8ad',1);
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
  if(lit) mat.setEmissiveFactor([.55,.58,.62]);
  const prim=doc.createPrimitive().setMaterial(mat).setIndices(attr(new Uint16Array(idx),'SCALAR'));
  for(const [k,a] of Object.entries({POSITION:pos,NORMAL:norm,COLOR_0:color}))prim.setAttribute(k,attr(new Float32Array(a)));
  scene.addChild(doc.createNode(lit?'TimesStream_strip_glow':'TimesStream_panel').setMesh(doc.createMesh().addPrimitive(prim)));
}
const tmp=mkdtempSync(join(tmpdir(),'timestream-'));
try {
  const file=join(tmp,'raw.glb');
  await new NodeIO().write(file,doc);
  execFileSync('node_modules/.bin/gltf-transform',['meshopt',file,'public/models/heroes/timestream.glb','--level','medium']);
} finally { rmSync(tmp,{recursive:true,force:true}); }
