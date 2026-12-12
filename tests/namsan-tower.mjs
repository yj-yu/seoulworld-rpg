import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../scripts/lib/world-static.mjs';

const id = 'namsan-tower';
const old = globalThis.fetch;
globalThis.fetch = async url => new Response(fs.readFileSync('public/' + url));
const { LandmarkAssembler, SEOUL_TOP15_META } = await import('../src/landmarks/index.js');
const region = await import('../src/landmarks/hero-regions/hero-namsan.js');
globalThis.fetch = old;
const A = new LandmarkAssembler();
region[id](A);
const buckets = Object.values(A.b).filter(b => b.pos.length);
const triangles = buckets.reduce((n, b) => n + b.pos.length / 9, 0);
assert.ok(SEOUL_TOP15_META.find(m => m.id === id)?.far);
assert.ok(buckets.length <= 5 && triangles <= 6500, 'near mesh budget');
for (const { pos, nor, uv, col } of buckets) {
  assert.ok([pos, nor, uv, col].every(a => a.every(Number.isFinite)));
  assert.equal(pos.length, nor.length);
  assert.equal(pos.length, col.length);
  assert.equal(pos.length * 2, uv.length * 3);
}

// Inspect actual emitted vertices, independent of which primitives made them.
function profile(mat) {
  const { pos } = A.b[mat], points = [];
  for (let i = 0; i < pos.length; i += 3) {
    points.push({ y: pos[i + 1], radius: Math.hypot(pos[i], pos[i + 2]) });
  }
  return points;
}
const glass = profile('glass'), metal = profile('metal'), glow = profile('glow');
const crown = glass.filter(p => p.y > 130);
const edges = [...new Set(crown.map(p => p.y))].sort((a, b) => a - b);
assert.equal(edges.length, 10, 'five separate panoramic window bands');
for (let i = 0; i < edges.length; i += 2) {
  const y = edges[i + 1];
  assert.ok(y - edges[i] >= 3);
  assert.ok(glow.some(p => p.y > y && p.y < y + 1 && p.radius > 13), 'lit cornice');
}
assert.ok(crown.every(p => p.radius > 12 && p.radius < 18));
assert.ok(crown.filter(p => p.y === edges.at(-1)).every(p => p.radius < 14));
for (const [y, mastRadius] of [[176, 3.95], [192, 2.95], [208, 1.95]]) {
  const panels = metal.filter(p => Math.abs(p.y - y - 4) < 1e-5 && p.radius > mastRadius + 0.5);
  assert.ok(panels.length >= 8 * 4, 'antenna panels');
  const feet = metal.filter(p => Math.abs(p.y - y - 0.7) < 1e-5);
  assert.ok(panels.every(p => feet.some(q => Math.abs(p.radius - q.radius) < 1e-5)), 'panel bases meet deck');
  assert.ok(glow.some(p => p.y > y && p.y < y + 1 && p.radius > 3), 'service deck lights');
}
assert.ok(Math.abs(Math.max(...glow.map(p => p.y)) - 236.7) < 1e-4, 'beacon height');
assert.equal(Math.max(...metal.map(p => p.y)), 236);
console.log('Namsan Tower OK', triangles, 'triangles,', buckets.length, 'materials');
