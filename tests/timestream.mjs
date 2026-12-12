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

const entries = JSON.parse(bytes('data/landmarks-meta.json')).meta.filter(e => e.id === 'timestream');
assert.equal(entries.length, 1);
const [asset] = entries;
assert.ok(asset.inline && asset.approxFacade && !asset.far && asset.coll.length === 0);
assert.ok(Math.abs(asset.h - footprint.h) < .1);
const origin = JSON.parse(bytes('chunks/manifest.json')).origin;
assert.ok(Math.abs((asset.lon - origin.lon) * origin.kx + 4219.816) < .01);
assert.ok(Math.abs((origin.lat - asset.lat) * origin.kz - 9168.548) < .01);
const glb = bytes(asset.glb);
const model = JSON.parse(glb.toString('utf8',20,20 + glb.readUInt32LE(12)));
const draws = model.meshes.flatMap(m => m.primitives);
const triangles = draws.reduce((n,p) => n + model.accessors[p.indices].count/3, 0);
assert.equal(draws.length, 2);
assert.ok(triangles < 2000 && glb.length < 28000);
assert.equal(model.materials.filter(m => m.emissiveFactor?.some(v => v > 0)).length, 1);
for(const node of model.nodes) {
  const a = model.accessors[model.meshes[node.mesh].primitives[0].attributes.POSITION];
  const height = y => node.translation[1] + node.scale[1] * y / (a.normalized ? 32767 : 1);
  assert.ok(height(a.min[1]) > 4.5, 'leave storefronts visible');
  assert.ok(height(a.max[1]) < footprint.h - 3, 'leave crown lettering visible');
}
console.log('[PASS] Times Stream footprint, storefronts, lighting and triangle budget', triangles);
