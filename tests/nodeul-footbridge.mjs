// Actual worker geometry, collision wall and deck picking at the Nodeul Island footbridge.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeTerrainOverview, ROOF_PALETTE } from '../src/chunk-format.js';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { setHanBridgePacked } from '../src/han-geo.js';
import { ChunkCollider, initTerrainOverview } from '../src/streamer.js';
const read = name => fs.readFileSync(new URL('../public/' + name, import.meta.url));
const ab = name => new Uint8Array(read(name)).buffer;
const m = JSON.parse(read('chunks/manifest.json'));
const river = JSON.parse(read('data/han-river.json'));
setHanBridgePacked(river.packed);
const [,w,x1,z1,ux,uz,sw0,sw1,D,sA,yA,sa,sb,sB,yB] = river.packed[river.bridges.findIndex(b => b[0] === '한강대교')];
const br = { w,x1,z1,ux,uz,sw0,sw1,D,sA,yA,sa,sb,sB,yB,nx:-uz,nz:ux,x0:-2100,x1b:-1300,z0:4800,z1b:6000 };
const at = (s,l) => ({ x:x1+ux*s-uz*l, z:z1+uz*s+ux*l });
const ov = ab(m.terrain.overview);
initTerrainOverview(m.grid, ov);
let res;
globalThis.self = {postMessage:r => {res=r;}};
globalThis.postMessage = self.postMessage;
await import('../src/chunk-worker.js');
await self.onmessage({data:{type:'init', grid:m.grid, overview:decodeTerrainOverview(ov), hanBridges:[br], roofPalette:ROOF_PALETTE, tables:WORKER_TABLES, structs:ab('data/road-structures.bin'), sm:new URL('../public/structs/road-structs.js', import.meta.url).href}});
assert.equal(res.type, 'ready');
self.onmessage({data:{type:'build',id:1,key:'-4,10',lod:'near',buffer:ab('chunks/c_-4_10.bin'),demBuf:ab('chunks/height_-2_5.bin')}});
assert.equal(res.type, 'built');
const coll = new ChunkCollider();
coll.setRoad('-4,10',res.road);
coll.setChunk('-4,10',res.coll);
// No support face or stair intrudes into the 34 m carriageway. The collision
// grid ignores some low-detail triangles, so also check the actual vertices.
const pos = res.road.pos;
for (let i = 0; i < pos.length; i += 3) {
  const x = pos[i] - x1, z = pos[i+2] - z1, y = pos[i+1];
  if (Math.abs(x*ux + z*uz - 498) > 8 || Math.abs(z*ux - x*uz) > w/2) continue;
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
for (let s=487; s<=509; s+=.5) for (let l=-15; l<=15; l+=.5) {
  const p = at(s,l);
  const y = coll.roadAt(p.x,p.z,D+2.8,D);
  assert.ok(Math.abs(y-D)<.05, 'road level unchanged');
  assert.ok(coll.roadCeilAt(p.x,p.z,D,D+5) >= D+5, '5 m overhead clearance');
  // Keep the existing centre divider. Only drive outside its collision radius.
  if (Math.abs(l) > 1.3) assert.ok(!coll.push(p,1,D), 'car clear at '+s+','+l);
  count++;
}
console.log('[PASS] Nodeul Island footbridge and both staircases, '+count+' road clearance samples');
