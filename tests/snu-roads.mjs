// Exercise the production decoder and verify every pavement triangle against the live Seoul DEM.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadGlbGeometries } from '../src/glb-lite.js';
import { decodeTerrainTile } from '../src/chunk-decode.js';
import { sampleTri } from '../src/streamer.js';
const root = new URL('../public/', import.meta.url);
const read = path => fs.readFileSync(new URL(path, root));
globalThis.document = { baseURI: root.href };
globalThis.fetch = async path => new Response(read(path));
const doc = JSON.parse(read('zones/snu.json'));
assert.equal(doc.roads.length, 688);
for (const [x, z] of [[33.3,1644.9],[94.1,383.9],[34.8,518.7],[33.1,547.9],[66.2,634.7],[-225.2,-534.4]])
  assert.ok(doc.roads.some(r=>r[2]===x && r[3]===z), 'missing campus link '+[x,z]);
assert.ok(doc.streetSurvey.ways.some(([id,w,n])=>id===390 && n===4 && w===14));
assert.equal(doc.streetSurvey.crossings,67);
const { roads } = await loadGlbGeometries(doc.pavement);
const { position:p, color:c } = roads.attributes;
const cells = new Map(), index = roads.index.array;
const [heights,n,nz,gx,gz,cell,water]=doc.relief, cover=new Uint8Array(heights.length);
for(const o of water) cover[o]=3;
const samples = new Map();
let peak=0, inverted=0;
for(let i=0;i<index.length;i+=3) {
  const [a,b,d]=index.subarray(i,i+3);
  const x=(p.getX(a)+p.getX(b)+p.getX(d))/3, z=(p.getZ(a)+p.getZ(b)+p.getZ(d))/3;
  const y=(p.getY(a)+p.getY(b)+p.getY(d))/3;
  const area=(p.getZ(b)-p.getZ(a))*(p.getX(d)-p.getX(a))-(p.getX(b)-p.getX(a))*(p.getZ(d)-p.getZ(a));
  if (area<-.001) inverted++;
  const tag=Math.round(c.getX(a)*255);
  samples.set(tag,(samples.get(tag)||0)+1);
  const key=Math.floor(x/1000)+'_'+Math.floor(z/1000);
  if(!cells.has(key)) cells.set(key,decodeTerrainTile(read('chunks/height_'+key+'.bin'),1));
  const t=cells.get(key);
  const h=sampleTri(t.heights,t.n,t.n,t.x0,t.z0,t.cell,x,z,t.cover);
  const local=sampleTri(heights,n,nz,gx,gz,cell,x,z,cover);
  assert.ok(Math.abs(local-h)<.001,'zone terrain disagrees with streamed terrain');
  const lift=tag>210?.14:tag>150?.08:.11;
  peak=Math.max(peak,Math.abs(y-h-lift));
}
console.log({triangles:index.length/3,peak,inverted,samples});
assert.ok(peak<.005);
assert.equal(inverted,0);
assert.ok([59,179,194,235,242].every(tag=>samples.get(tag)>300));
