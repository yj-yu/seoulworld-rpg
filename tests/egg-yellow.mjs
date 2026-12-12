import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeChunk, decodeHLOD } from '../src/chunk-format.js';

const bytes = p => readFileSync('public/' + p);
const read = p => JSON.parse(bytes('data/' + p + '.json'));
const info = read('landmarks-meta').meta.find(m => m.id === 'egg-yellow');
assert.ok(info.inline && info.approxDims && info.approxFacade && !info.coll.length);
const height = info.h;
assert.equal(height, 60);
const near = decodeChunk(new Uint8Array(bytes('chunks/c_-5_18.bin')).buffer).buildings.filter(
  b => b.pts.length === 18 && b.pts.every((v,i) => Math.abs(v - (i % 2 ? 9492.88 : -2281.82)) < 32));
assert.equal(near.length, 1);
assert.equal(near[0].h, height);
assert.equal(near[0].hEst, 1);
const far = decodeHLOD(new Uint8Array(bytes('chunks/hlod.bin')).buffer).filter(
  b => Math.hypot(b.cx + 2282, b.cz - 9492.62) < 1);
assert.equal(far.length, 1);
assert.equal(far[0].h, height);
const panel = read('building-colors').buildings.find(b => b.n.startsWith(info.name));
assert.equal(panel.style, 'stone');
assert.equal(panel.wall, read('community').buildings.find(b => b.id === 'seoul-snu-eggyellow').wall);
assert.deepEqual([far[0].r,far[0].g,far[0].b], [1,3,5].map(i => Math.round(parseInt(panel.wall.slice(i,i+2),16)*.86)));
assert.ok(!read('tower-names').some(r => r[7] === info.name), 'no duplicate automatic lettering');
const glb = bytes(info.glb);
const model = JSON.parse(glb.toString('utf8',20,20 + glb.readUInt32LE(12)));
const triangles = model.meshes.flatMap(m => m.primitives).reduce((n,p) => n + model.accessors[p.indices].count/3, 0);
assert.equal(model.meshes.length, 2);
assert.ok(triangles <= 2600 && glb.length < 34000);
console.log('[PASS] Egg Yellow height, cladding, skyline, rooftop lettering and facade budget', triangles);
