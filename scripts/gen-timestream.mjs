// 신림역 타임스트림 (옛 포도몰), 신림로 330.
// OSM way 468665993 (OpenStreetMap contributors, ODbL 1.0), 15층, 66m.
// 게임에 이미 있는 외곽선을 따르고 외장 재료와 패널 간격은 근사한다.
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
const silver='#c0bcb0', bronze='#ab926b', graphite='#202937';
const buckets = [[], []];
for (let i=0; i<p.length; i+=2) {
  const j = (i+2)%p.length, x = p[i]-ox, z = p[i+1]-oz;
  const dx = p[j]-p[i], dz = p[j+1]-p[i+1], w = Math.hypot(dx,dz);
  if (w<1) continue;
  const u=dx/w, v=dz/w;
  const rect = (l,r,b,t,d,hex,lit=0) => {
    const pt = (a,y) => [x+u*a+v*d,y,z+v*a-u*d];
    buckets[lit].push([[pt(l,b),pt(l,t),pt(r,t),pt(r,b)], [v,0,-u], new Color(hex).toArray()]);
  };
  // 서북측 교차로를 감싸는 곡면. 저층 상가와 북측 옥상 명판의 공간을 남긴다.
  const arc=i>=26;
  const n=Math.ceil(w/1.75), pitch=w/n;
  rect(-.04,w+.04,4.65,62.3,.12,arc?silver:'#a6a39d');
  for(let f=0;f<13;f++) {
    const y=5+f*4.38;
    rect(0,w,y,y+.09,.16,'#777675');
    if (arc && (f<3 || f===8 || f===12)) {
      rect(0,w,y+.1,y+4.32,.18,graphite);
      for(let a=0;a<n;a++) {
        const l=a*pitch, r=l+pitch;
        rect(l+.065,r-.065,y+.35,y+3.55,.21,['#334757','#41596a','#344b5c'][(a+i+f)%3]);
        rect(l+.065,r-.065,y+3.63,y+4.16,.21,'#536170');
        rect(l,l+.055,y+.1,y+4.32,.24,'#c0bdb4');
        if(f<3) rect(l+.12,r-.12,y+3.39,y+3.47,.26,'#f6d6a2',1);
      }
    }
  }
  if(!arc) continue;
  for(let a=0;a<n;a++) {
    const l=a*pitch;
    for(const [bottom,top] of [[18.25,40],[44.55,57.5]]) {
      rect(l,l+.07,bottom,top,.19,'#807b72');
      rect(l+.07,l+.16,bottom,top,.23,'#e4ded4');
    }
  }
  for(const y of [4.65,18.1,40,44.38,57.52,61.98]) {
    rect(-.04,w+.04,y,y+.35,.27,bronze);
    rect(-.04,w+.04,y,y+.09,.31,'#efc085',+(y===4.65||y===61.98));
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
  if(lit) mat.setEmissiveFactor([.65,.48,.31]);
  const prim=doc.createPrimitive().setMaterial(mat).setIndices(attr(new Uint16Array(idx),'SCALAR'));
  for(const [k,a] of Object.entries({POSITION:pos,NORMAL:norm,COLOR_0:color}))prim.setAttribute(k,attr(new Float32Array(a)));
  scene.addChild(doc.createNode(lit?'TimesStream_window_glow':'TimesStream_panel').setMesh(doc.createMesh().addPrimitive(prim)));
}
const tmp=mkdtempSync(join(tmpdir(),'timestream-'));
try {
  const file=join(tmp,'raw.glb');
  await new NodeIO().write(file,doc);
  execFileSync('node_modules/.bin/gltf-transform',['meshopt',file,'public/models/heroes/timestream.glb','--level','medium']);
} finally { rmSync(tmp,{recursive:true,force:true}); }
