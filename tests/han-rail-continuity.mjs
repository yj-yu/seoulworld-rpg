// Cross-check the baked beams against the live Seoul and regional rail tiles.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { airportRun, tileApproach, spans } from '../public/props-ext/han-tracks.js';
import { heightAt } from '../scripts/bake-props.mjs';
import { bends, offsetAt, bridgeCeilAt, bridgeSurfaceAt } from '../src/han-geo.js';
import { HAN_RIVER as river } from '../scripts/lib/han-river.mjs';

const key = ([x,z]) => x+','+z;
const ends = new Map();
let airport = 0;
for (const file of [...readdirSync('public/rail').map(f=>'rail/'+f),'korea/rw_-1_-1.json']) {
  const rows = JSON.parse(readFileSync('public/'+file)).t;
  const regional = file.startsWith('korea');
  for (const [cls,a] of regional ? rows : Object.values(rows).flat()) {
    let x=0,z=0,h=0;
    const points = [];
    for (let j=0;j<a.length;j+=3) {
      x+=a[j]; z+=a[j+1]; h+=a[j+2];
      points.push([x/10,z/10,(h>>2)/10,h&3]);
    }
    const p = tileApproach(cls,points);
    if (p.length<2) continue;
    for (const q of [p[0],p.at(-1)]) {
      if (q[3]===1) ends.set(key(q),q[2]+(regional ? heightAt(q[0],q[1]) : 0));
    }
    if (regional && cls===0) {
      const run = airportRun(p);
      if (run!==p) {
        assert.ok(river.rail[1].some(l=>[run[0],run.at(-1)].some(e=>key(e)===key(l[0]))));
        airport++;
      }
    }
    for (const [x,z] of p) assert.ok(!(x>-2650 && x< -1950 && z>4920 && z<5530),
      'duplicate tile railway on water '+[x,z]);
  }
}
assert.equal(airport,2);
assert.deepEqual(river.rail,spans(river.packed,bends,offsetAt));
assert.deepEqual(Object.keys(river.rail),['1','6','10','12','15','18','20']);
assert.equal(river.rail[10].length,6);
let matched=0, portals=0;
for (const [id,paths] of Object.entries(river.rail)) for (const path of paths) {
  for (const p of [path[0],path.at(-1)]) {
    if (id==='18' && p===path[0]) {
      assert.ok(p[2]<heightAt(p[0],p[1]),'Cheongdam tunnel portal');
      portals++;
    } else {
      assert.ok(Math.abs(ends.get(key(p))-p[2])<.01,'missing approach '+[id,...p]);
      matched++;
    }
  }
  for (let j=1;j<path.length;j++) {
    const [x,z,y] = path[j-1], [X,Z,Y] = path[j];
    assert.ok(Math.abs(y-Y)<.09*Math.hypot(X-x,Z-z),'steep approach '+id);
    if (['1','6','10','20'].includes(id)) {
      const u=(x+X)/2, v=(z+Z)/2, level=(y+Y)/2+.3;
      assert.ok(Math.abs(bridgeSurfaceAt(u,v,0)-level)<.01);
      assert.ok(Math.abs(bridgeCeilAt(u,v,level-3,level)-level+1.85)<.01);
    }
  }
}
assert.equal(matched,34);
assert.equal(portals,2);
console.log('[PASS] Han rail spans, 34 elevated approaches and 2 tunnel portals');
