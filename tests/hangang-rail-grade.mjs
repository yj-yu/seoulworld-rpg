// Use the original station approach tiles. Check both loaded directions,
// including the short joint north of the B span and the road underpasses.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crossings, tileApproach, approachPier } from '../public/props-ext/han-tracks.js';
import { decodeTerrainTile } from '../src/chunk-format.js';
import { sampleTri } from '../src/streamer.js';

const dem = new Map(), ends = new Map();
function ground(x,z) {
  const key = Math.floor(x/1000)+'_'+Math.floor(z/1000);
  if (!dem.has(key)) {
    const b = readFileSync('public/chunks/height_'+key+'.bin');
    dem.set(key,decodeTerrainTile(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)));
  }
  const t = dem.get(key);
  return sampleTri(t.heights,t.n,t.n,t.x0,t.z0,t.cell,x,z,t.cover);
}
let elevated = 0, worst = 0, joins = 0;
for (const id of ['-1_1','-1_0']) {
  const rows = JSON.parse(readFileSync('public/rail/s_'+id+'.json')).t;
  for (const [cls, raw] of Object.values(rows).flat()) {
    if (cls !== 0) continue;
    let x = 0, z = 0, h = 0;
    const points = [];
    for (let k = 0; k < raw.length; k += 3) {
      x += raw[k]; z += raw[k+1]; h += raw[k+2];
      points.push([x/10,z/10,(h >> 2)/10,h & 3]);
    }
    const path = tileApproach(0,points);
    if (!path.approach) continue;
    let changes = 0;
    for (const [i,q] of path.entries()) {
      const key = q[0]+','+q[1];
      if (ends.has(key)) assert.deepEqual(q,ends.get(key));
      ends.set(key,q);
      const a = path[i-1];
      if (!a || a[3] !== 1 && q[3] !== 1) continue;
      if (a[3] !== q[3]) changes++;
      worst = Math.max(worst,Math.abs(q[2]-a[2])/Math.hypot(q[0]-a[0],q[1]-a[1]));
      elevated++;
    }
    assert.ok(changes <= 1, 'no repeated rise and dip within an approach');
    joins += changes;
  }
}
assert.ok(joins >= 12 && worst < .07, 'bounded grade from both ends to terrain');
for (const p of tileApproach(0,[[-1853.3,4714.7,16.5,0],[-1860.8,4723.8,15.2,0]])) {
  assert.equal(p[3],1);
  assert.deepEqual(p,ends.get(p[0]+','+p[1]));
}
let clearance = Infinity;
for (const line of crossings[10]) {
  for (const [x,z,h] of [line[0],line.at(-1)]) {
    assert.deepEqual(ends.get(x+','+z),[x,z,h,1]);
    assert.equal(approachPier(x,z),false);
  }
  for (let k = 1; k < line.length; k++) {
    const [x,z,h] = line[k-1], [X,Z,H] = line[k], length = Math.hypot(X-x,Z-z);
    for (let d = 0; d <= length; d += .5) {
      const f = d/length, px = x+(X-x)*f, pz = z+(Z-z)*f;
      const station = (px+2638.2)*.66036 - (pz-5584.4)*.75095;
      if (station > 99 && station < 1052) continue;
      // Deck underside 1.55 m below track base, road crown 0.115 m above DEM.
      clearance = Math.min(clearance,h+(H-h)*f-1.55-ground(px,pz)-.115);
    }
  }
}
console.log({elevated,joins,worst,clearance});
assert.ok(clearance >= 5);
