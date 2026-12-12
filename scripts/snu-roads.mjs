// node scripts/snu-roads.mjs ../kw-gwanak-src [--check]
// yj-yu/gwanak-rpg @ 59334698, campus.json and CampusRoadSurvey (OSM contributors, ODbL).
// Port of roads.js attrOf / finishes and road-engineering-details.js sections.
// Width, paint and crossings marked as photo estimates are visual approximations, not measurements.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import { Document, NodeIO, VertexLayout } from '@gltf-transform/core';
import { gzipSync } from 'node:zlib';
import { sampleTri } from '../src/streamer.js';
import { decodeTerrainTile, quadFlip } from '../src/chunk-decode.js';
import { applySnuGatePlaza } from './lib/snu-gate-plaza.mjs';

const dir = process.argv[2], pub = path.join(import.meta.dirname, '../public');
const file = path.join(pub, 'zones/snu.json'), doc = JSON.parse(fs.readFileSync(file));
const source = name => fs.readFileSync(path.join(dir, name), 'utf8');
const data = JSON.parse(source('campus.json')), survey = source('road-survey.js'), design = source('roads.js');
assert.deepEqual(data.origin, doc.origin);
assert.deepEqual(data.campus[0].flat(), doc.poly);
const tags = JSON.parse(survey.match(/const tags = (\[.*\]);/)[1]), ways = {};
let idx = 0, osm = 0;
for (const [di, dn, ti] of JSON.parse(survey.match(/of (\[\[.*\]\])\) \{/)[1])) ways[idx += di] = { ...tags[ti], id: osm += dn };
const finishes = new Map();
for (const [, index, fields] of design.split('const finishes=new Map([')[1].split(']);')[0].matchAll(/\[(\d+),(\{[^}]+\})\]/g))
  finishes.set(+index, JSON.parse(fields.replace(/(\w+):/g, '"$1":')));
const crossings = JSON.parse(survey.match(/crossings: (\[.*\]),/)[1]);
crossings.push({ p: [86.4,1338.3], roads:[225], markings:'marked', dir:[1,.13] },
  { p:[-36,897.9], roads:[284], dir:[0,1], markings:'marked', width:5.6 });

const round = v => Math.round(v * 100) / 100;
const key = p => p.join(',');
const dist = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
function segment([x,z], [a,b], [c,d]) {
  const dx = c-a, dz = d-b, len = Math.hypot(dx,dz) || 1;
  const t = Math.min(1, Math.max(0, ((x-a)*dx+(z-b)*dz)/(len*len)));
  return [Math.hypot(x-a-t*dx,z-b-t*dz), dx/len, dz/len, a+t*dx, b+t*dz];
}
// Use the existing campus importer margin. The surrounding Seoul road chunks own the outer streets.
function inside(p) {
  const ring = data.campus[0], [x,z] = p;
  let hit = false, prev = ring.at(-1);
  for (const q of ring) {
    if (segment(p,prev,q)[0] <= 6) return true;
    if ((q[1] > z) !== (prev[1] > z) && x < (prev[0]-q[0])*(z-q[1])/(prev[1]-q[1])+q[0]) hit = !hit;
    prev = q;
  }
  return hit;
}
// The 4.1 m one-way connector is a local link, outside the class 1-2 plaza grading corridor.
const cls = { primary:1, primary_link:3, secondary:2, tertiary:3, residential:4, unclassified:4, living_street:5, service:5,
  pedestrian:6, footway:7, cycleway:7, path:7, steps:8, track:6 };
const foot = { pedestrian:6.2, footway:2.8, cycleway:2.6, path:2.2, steps:3.2, track:4 };
const roads = [], attrs = new Map();
for (const [i,r] of data.r.entries()) {
  if (!cls[r.t] || r.tu) continue;
  const p = r.displayPath || r.p, g = ways[i] || {}, f = finishes.get(i) || {};
  const one = ['-1','yes'].includes(g.oneway), park = ['parking_aisle','driveway'].includes(g.service) || r.t === 'living_street';
  const tagged = f.lanes || parseInt(g.lanes,10), lanes = tagged || (r.t === 'primary' ? (one?3:6) : one?1:2);
  const major = !park && (tagged >= 2 || tagged && one || cls[r.t] <= 3 || g.maxspeed);
  const parking = [457001535,347806724].includes(g.id) ? 4.3 : 0;
  const base = foot[r.t] || parseFloat(g.width) || (major ? lanes*3.3+.8+parking : park ? 5 : cls[r.t]===4 ? 6.5 : 5.5);
  let line;
  for (let j=1; j<p.length; j++) {
    const a=p[j-1], b=p[j];
    if (!inside(a) || !inside(b) || dist(a,b)<.01) { line=null; continue; }
    const z=(a[1]+b[1])/2;
    const w=round(g.id===37929015 && (a[0]+b[0])/2<96.1 ? 9.2 : g.id===457001563 && z>=887.8 && z<=932.5 ? 8.1 : base);
    if (!line || line[1]!==w) {
      line=[cls[r.t],w,...a]; roads.push(line);

    }
    if (line[0]<6) attrs.set(key([...a,...b]), { i, lanes, major, one, f, parking });
    line.push(...b);
  }
}
// Preserve the existing plaza exclusion, including its deliberately omitted access strip.
const site = applySnuGatePlaza({ roads, areas:[], monuments:[] });
doc.roads = site.roads;
const point = (r,j) => [r[j],r[j+1]];
const lines = [], lanesByWay = [], routes = [], junctions = new Map();
for (const r of site.roads) if (r[0]<6) {
  const a = attrs.get(key(r.slice(2,6)));
  assert.ok(a, 'missing source '+r.slice(0,6));
  routes.push({r,...a});
  for (let j=2;j<r.length;j+=2) {
    const k=key(point(r,j));
    junctions.set(k,(junctions.get(k)||0)+(j===2||j===r.length-2?1:2));
  }
}
const marks=[];
for (const rec of crossings) {
  if (rec.markings!=='marked' && rec.node!==14050337774) continue;
  let hit, best=3;
  for (const {i,r,lanes} of routes) if (rec.roads.includes(i)) for (let j=2;j+3<r.length;j+=2) {
    const [d,tx,tz,x,z]=segment(rec.p,point(r,j),point(r,j+2));
    if (d<best || d===best && r[1]>hit?.width) {
      hit={x,z,tx,tz,width:r[1],lanes}; best=d;
    }
  }
  if (!hit) continue;
  const {x,z,tx,tz,width,lanes}=hit, h=width/2, w=rec.width || (lanes>=4 ? 5 : 3.6);
  const [dx,dz]=rec.dir || [-tz,tx], across=tz*-dx+tx*dz, skew=Math.abs(across)>.35 ? (tx*dx+tz*dz)/across : 0;
  marks.push([x,z,w/2+1]);
  for (let k=-h+.7;k<=h-.6;k++) {
    const cx=x-tz*k+tx*k*skew, cz=z+tx*k+tz*k*skew;
    lines.push([9,.5,...[cx-tx*w/2,cz-tz*w/2,cx+tx*w/2,cz+tz*w/2].map(round)]);
  }
}
for (const {r,i,one,major,lanes,f,parking} of routes) {
  if (!major && !f.centre && !f.throughEdges || r[0]<=3) continue;
  const h=(r[1]-parking)/2-.3;
  lanesByWay.push([i,r[1],lanes,Number(one)]);
  for (let j=2;j+3<r.length;j+=2) {
    const a=point(r,j), b=point(r,j+2), len=dist(a,b), tx=(b[0]-a[0])/len, tz=(b[1]-a[1])/len;
    const lo=junctions.get(key(a))>2 ? 4 : 0, hi=len-(junctions.get(key(b))>2 ? 4 : 0);
    let parts=[[lo,hi]];
    for (const [x,z,w] of marks) {
      const s=(x-a[0])*tx+(z-a[1])*tz;
      if (Math.abs((z-a[1])*tx-(x-a[0])*tz)>h || s<lo-w || s>hi+w) continue;
      parts=parts.flatMap(([u,v])=>[[u,Math.min(v,s-w)],[Math.max(u,s+w),v]]).filter(([u,v])=>v-u>.1);
    }
    const paint=(off,color,dashed=false)=>{
      for(const [u,v] of parts) for(let d=u;d<v-.1;d+=dashed?8:len+1) {
        const from=a[0]-tz*off, start=a[1]+tx*off, end=dashed?Math.min(d+3.2,v):v;
        lines.push([color,.14,...[from+tx*d,start+tz*d,from+tx*end,start+tz*end].map(round)]);
      }
    };
    if (major || f.throughEdges) for (const side of [-1,1]) paint(side*h,f.throughEdges==='yellow'?10:9);
    const center=f.centre ?? (!one && lanes>=2 ? lanes>=4?2:1 : 0);
    if (center===2) { paint(-.15,10); paint(.15,10); }
    else if (center) paint(0,10,f.dashed);
    if (major) for(let k=1;k<lanes;k++) if(one || 2*k!==lanes) paint(h*(2*k/lanes-1),9,true);
  }
}
delete doc.paint;
doc.streetSurvey={sha:'59334698cfcbbf3de5cf08cb9cbe03aa84f7d5fa',ways:lanesByWay,crossings:marks.length};

// Freeze the live 10 m Seoul terrain under the campus. At a 3.5 km preload distance
// heightAt otherwise samples the coarse overview, leaving the baked roads stranded.
const O=JSON.parse(fs.readFileSync(path.join(pub,'chunks/manifest.json'))).origin;
const [lon,lat]=doc.origin, ox=(lon-O.lon)*O.kx, oz=(O.lat-lat)*O.kz;
const sx=111320*Math.cos(lat*Math.PI/180)/O.kx, sz=111327.28/O.kz;
const extent=(i,base,scale)=>{
  const values=doc.poly.filter((_,j)=>j%2===i).map(d=>base+d*scale);
  return [Math.floor(Math.min(...values)/10)-4, Math.ceil(Math.max(...values)/10)+4];
};
const [ax,bx]=extent(0,ox,sx), [az,bz]=extent(1,oz,sz), tiles=new Map(), heights=[],water=[];
for(let z=az;z<=bz;z++) for(let x=ax;x<=bx;x++){
  const tx=Math.floor(x/100), tz=Math.floor(z/100), k=tx+'_'+tz;
  if(!tiles.has(k)) tiles.set(k,decodeTerrainTile(fs.readFileSync(path.join(pub,'chunks/height_'+k+'.bin')),1));
  const tile=tiles.get(k), at=(z*10-tile.z0)/10*tile.n+(x*10-tile.x0)/10;
  if(tile.cover[at]===3) water.push(heights.length);
  heights.push(round(tile.heights[at]));
}
doc.relief=[heights,bx-ax+1,bz-az+1,ax*10,az*10,10,water];
doc.pavement='zones/snu-roads.glb';
const roadFile=path.join(pub,doc.pavement);
const positions=[], indices=[], colors=[];
function bake() {
  const {min:Mn,max:Mx,ceil:Mc,floor:Mf,hypot:Mh}=Math;
  const toWorld=(x,z)=>[ox+x*sx,oz+z*sz];
  const cover=new Uint8Array(heights.length);
  for(const i of water) cover[i]=3;
  const sampleY=(x,z)=>sampleTri(heights,bx-ax+1,bz-az+1,ax*10,az*10,10,x,z,cover);
  const verts=new Map();
  function vertex(p) {
    const coord=p.map(v=>Math.round(v*1000)*.001), name=coord.join()+','+col[0];
    if(!verts.has(name)){
      verts.set(name,positions.length/3); positions.push(...coord);
      colors.push(...col.map(c=>Math.round(c*255)),255);
    }
    return verts.get(name);
  }
  // 차도, 차선, 횡단보도를 모두 실제 DEM의 같은 삼각형에서 자른다. 급경사에서도 띠가 땅을 뚫지 않는다.
  const grid = doc.relief;
  let lift, col;
  const put = ([x,z]) => [x, sampleY(x,z) + lift, z];
  function pave(p, axis = 0) {
    if (axis < 3) {
      const [h,n,,x0,z0,cell] = grid;
      const flip = axis === 2 && quadFlip(h, cover, Mf((Mn(...p.map(v=>v[1])) - z0 + .0001) / cell) * n + Mf((Mn(...p.map(v=>v[0])) - x0 + .0001) / cell), n);
      const at = a => axis < 2 ? a[axis] : a[0] + (flip ? -a[1] : a[1]);
      const q = p.map(at), lo = Mn(...q), hi = Mx(...q), cut = Mc((lo + .0001) / cell) * cell;
      if (cut < hi - .0001) {
        const a = [], b = [];
        let u = p.at(-1), d = at(u) - cut;
        for (const v of p) {
          const e = at(v) - cut;
          if (d * e < 0) {
            const t = d / (d - e), w = [u[0] + t * (v[0] - u[0]), u[1] + t * (v[1] - u[1])];
            a.push(w); b.push(w);
          }
          if (e <= 0) a.push(v);
          if (e >= 0) b.push(v);
          d = e; u = v;
        }
        pave(a, axis + 1); pave(b, axis);
      } else pave(p, axis + 1);
    } else {
      const a = put(p[0]);
      let b = put(p[1]);
      for (let i = 2; i < p.length; i++) {
        const c = put(p[i]);
        const area=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);
        if(Math.abs(area)>.00001) {
          const i=vertex(a), j=vertex(b), k=vertex(c);
          if(i!==j && j!==k && i!==k) indices.push(i,area>0?j:k,area>0?k:j);
        }
        b = c;
      }
    }
  }
  for (const r of (doc.roads || []).concat(lines)) {
    const cls = r[0], hw = r[1] * .5;
    lift = cls > 8 ? .14 : cls >= 6 ? .08 : .11;
    col = cls === 10 ? [.95,.58,.06] : cls === 9 ? [.92,.91,.85] : cls === 8 ? [.76,.74,.7] : cls >= 6 ? [.7,.66,.6] : [.23,.25,.28];
    let a = toWorld(r[2], r[3]), last, prev;
    for (let i = 4; i <= r.length; i += 2) {
      const b = i < r.length ? toWorld(r[i], r[i+1]) : null;
      const dx = b && b[0] - a[0], dz = b && b[1] - a[1], len = Mh(dx, dz);
      if (b && len < .01) continue;
      const next = b ? [-dz/len, dx/len] : last;
      if (!next) break;
      last ||= next;
      const k = hw / Mx(.7, 1 + last[0]*next[0] + last[1]*next[1]);
      const x = (last[0]+next[0])*k, z = (last[1]+next[1])*k;
      const row = [[a[0]-x,a[1]-z],[a[0]+x,a[1]+z]];
      if (prev) {
        pave([prev[0], prev[1], row[1], row[0]]);
      }
      prev = row; a = b; last = next;
    }
  }
}
bake();
const gltf=new Document(), buffer=gltf.createBuffer();
const access=(a,t)=>gltf.createAccessor().setType(t).setArray(a).setBuffer(buffer);
const primitive=gltf.createPrimitive()
  .setAttribute('POSITION',access(new Float32Array(positions),'VEC3'))
  .setAttribute('COLOR_0',access(new Uint8Array(colors),'VEC4').setNormalized(true))
  .setIndices(access(positions.length/3<65536?new Uint16Array(indices):new Uint32Array(indices),'SCALAR'));
gltf.createScene().addChild(gltf.createNode().setMesh(gltf.createMesh('roads').addPrimitive(primitive)));
await MeshoptEncoder.ready;
gltf.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
const io = new NodeIO().setVertexLayout(VertexLayout.SEPARATE).registerExtensions([EXTMeshoptCompression]).registerDependencies({'meshopt.encoder':MeshoptEncoder});
const bytes=gzipSync(await io.writeBinary(gltf),{level:9});
if(process.argv.includes('--check')) assert.ok(bytes.equals(fs.readFileSync(roadFile)), 'SNU pavement changed');
else fs.writeFileSync(roadFile,bytes);
console.log({vertices:positions.length/3, triangles:indices.length/3, packed:bytes.length});
const json=JSON.stringify(doc);
if(process.argv.includes('--check')) assert.ok(json===fs.readFileSync(file,'utf8'),'SNU road data changed');
else fs.writeFileSync(file,json);
console.log({roads:doc.roads.length,paint:lines.length,lanes:lanesByWay.length,crossings:marks.length,dem:heights.length,bytes:json.length});
