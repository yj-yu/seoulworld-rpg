// Actual worker geometry, collision wall and deck picking at the Nodeul Island footbridge.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeTerrainOverview, ROOF_PALETTE } from '../src/chunk-format.js';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { setHanBridgePacked, nodeulOffset, getWorkerBridges } from '../src/han-geo.js';
import { ChunkCollider, initTerrainOverview, pickY } from '../src/streamer.js';
import { heightAt } from '../scripts/bake-props.mjs';
const read = name => fs.readFileSync(new URL('../public/' + name, import.meta.url));
const ab = name => new Uint8Array(read(name)).buffer;
const m = JSON.parse(read('chunks/manifest.json'));
const river = JSON.parse(read('data/han-river.json'));
setHanBridgePacked(river.packed,river.rail);
const [,w,x1,z1,ux,uz,,,D,sA,,,,sB,yB] = river.packed[river.bridges.findIndex(b => b[0] === '한강대교')];
const at = (s,l) => ({ x:x1+ux*s-uz*l, z:z1+uz*s+ux*l });
const ov = ab(m.terrain.overview);
initTerrainOverview(m.grid, ov);
let res;
globalThis.self = {postMessage:r => {res=r;}};
globalThis.postMessage = self.postMessage;
await import('../src/chunk-worker.js');
await self.onmessage({data:{type:'init', grid:m.grid, overview:decodeTerrainOverview(ov), hanBridges:getWorkerBridges(), roofPalette:ROOF_PALETTE, tables:WORKER_TABLES, structs:ab('data/road-structures.bin'), sm:new URL('../public/structs/road-structs.js', import.meta.url).href}});
assert.equal(res.type, 'ready');
const coll = new ChunkCollider();
for (const [tx,tz] of [[-4,11],[-4,9],[-3,9],[-3,10],[-4,10]]) {
  const key = tx + ',' + tz;
  self.onmessage({data:{type:'build',id:1,key,lod:'near',buffer:ab('chunks/c_'+tx+'_'+tz+'.bin'),
    demBuf:ab('chunks/height_'+Math.floor(tx/2)+'_'+Math.floor(tz/2)+'.bin')}});
  assert.equal(res.type, 'built');
  coll.setRoad(key,res.road);
  coll.setChunk(key,res.coll);
}
// No support face or stair intrudes into the curved carriageway. The collision
// grid ignores some low-detail triangles, so also check the actual vertices.
const pos = res.road.pos;
for (let i = 0; i < pos.length; i += 3) {
  const x = pos[i] - x1, z = pos[i+2] - z1, y = pos[i+1];
  if (Math.abs(x*ux + z*uz - 498) > 8 || Math.abs(z*ux - x*uz - nodeulOffset(x*ux + z*uz)) > w/2) continue;
  assert.ok(y < D - 2.2 || y >= D + 5, 'clear bridge envelope');
}
const walk = res.roadSegs.filter(r => r.c===7 && r.ys);
const path = walk.find(r => r.pts.some(([x,z]) => Math.hypot(x-at(498,0).x,z-at(498,0).z)<1));
assert.ok(path && path.ys.every(h => h>=D+6.38), 'footbridge above the road slab and vehicle envelope');
for (const [x,z] of [path.pts[0],path.pts.at(-1)]) {
  const stair = walk.find(r => r !== path && Math.hypot(x-r.pts[0][0],z-r.pts[0][1]) < .01);
  assert.ok(stair && stair.ys[0]===path.ys[0] && stair.ys.at(-1)<D, 'connected stairs');
  for (let i=1; i<stair.pts.length; i++) {
    const [x,z] = stair.pts[i], [u,v] = stair.pts[i-1];
    assert.ok(Math.abs(stair.ys[i] - stair.ys[i-1]) <= Math.hypot(u-x, v-z)*.62, 'walkable grade');
  }
}
let count = 0;
for (let s=487; s<=509; s+=.5) for (let l=-w/2+2; l<=w/2-2; l+=.5) {
  const p = at(s,l+nodeulOffset(s));
  const y = coll.roadAt(p.x,p.z,D+2.8,D);
  assert.ok(Math.abs(y-D)<.05, 'road level unchanged');
  assert.ok(coll.roadCeilAt(p.x,p.z,D,D+5) >= D+5, '5 m overhead clearance');
  // Keep the existing centre divider. Only drive outside its collision radius.
  if (Math.abs(l) > 2) assert.ok(!coll.push(p,1.7,D+.6), 'car clear at '+s+','+l);
  count++;
}
// Match fleet drive step tolerances, using the full terrain tiles for picking.
for (const l of [-18,-14,-10,-6,6,10,14,18]) {
  const dir = Math.sign(l);
  let y = dir > 0 ? 17.5 : yB;
  for (let s=dir>0?sA:sB; s>=sA && s<=sB; s+=dir) {
    const p = at(s,l+nodeulOffset(s)), h = heightAt(p.x,p.z);
    const road = coll.roadAt(p.x,p.z,y+3.2,y);
    const point = ' at '+s+','+l;
    assert.ok(Number.isFinite(road), 'road gap'+point);
    assert.ok(coll.roadCeilAt(p.x,p.z,y,y+1.45) >= y+1.45, 'low deck'+point);
    assert.ok(!coll.push(p,1.7,y+.6), 'car blocked'+point);
    const next = pickY(h,road,y);
    assert.ok(Math.abs(next-y)<=1, 'grade discontinuity'+point);
    y = next + (next>h+.35 ? .02 : .09);
    count++;
  }
}
// Nodeul-ro passes above the main junction on the south bank.
let under = 0;
for (let s=-29;s<=-7;s++) for (let l=-38;l<=40;l+=2) {
  const p = at(s,l), h = heightAt(p.x,p.z);
  const y = coll.roadAt(p.x,p.z,h+.4,h);
  if (!Number.isFinite(y)) continue;
  const ceil = coll.roadCeilAt(p.x,p.z,y,y+9);
  if (!Number.isFinite(ceil)) continue;
  assert.ok(ceil-y >= 5, 'Nodeul-ro underpass headroom at '+s+','+l);
  assert.ok(!coll.push(p,1.7,y+.6), 'junction blocked at '+s+','+l);
  under++;
}
assert.ok(under>100,'Nodeul-ro deck over junction');
console.log('[PASS] Nodeul Island footbridge and both staircases, '+count+' road samples and '+under+' underpass samples');
