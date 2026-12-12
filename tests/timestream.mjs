import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeChunk } from '../src/chunk-decode.js';

const bytes = path => readFileSync('public/' + path);
const chunk = decodeChunk(new Uint8Array(bytes('chunks/c_-9_18.bin')).buffer);
const matches = chunk.buildings.filter(b => b.pts.length === 50 &&
  b.pts.every((v, i) => Math.abs(v - (i%2 ? 9168.55 : -4219.82)) < 32));
assert.equal(matches.length, 1);
const footprint = matches[0];
assert.ok(Math.abs(footprint.h - 66.1) < .1);

const glb = bytes('models/heroes/timestream.glb');
const model = JSON.parse(glb.toString('utf8',20,20 + glb.readUInt32LE(12)));
const draws = model.meshes.flatMap(m => m.primitives);
const triangles = draws.reduce((n,p) => n + model.accessors[p.indices].count/3, 0);
assert.equal(draws.length, 2);
assert.ok(triangles < 3000 && glb.length < 45000);
assert.equal(model.materials.filter(m => m.emissiveFactor?.some(v => v > 0)).length, 1);
for(const node of model.nodes) {
  const a = model.accessors[model.meshes[node.mesh].primitives[0].attributes.POSITION];
  const height = y => node.translation[1] + node.scale[1] * y / (a.normalized ? 32767 : 1);
  assert.ok(height(a.min[1]) > 4.5, 'leave storefronts visible');
  assert.ok(height(a.max[1]) < footprint.h - 3, 'leave crown lettering visible');
}
console.log('[PASS] Times Stream footprint, storefronts, lighting and triangle budget', triangles);
