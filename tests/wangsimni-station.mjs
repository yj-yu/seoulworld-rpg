// 왕십리 선상역사. 실제 청크와 출구 좌표를 읽고 로컬 좌표계에서 통행 폭을 검사한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Matrix4, Scene } from 'three';
import { createRealChunkReader } from './helpers/real-chunks.mjs';
import { SEOUL_ORIGIN as origin } from '../src/districts.js';
import '../scripts/lib/world-static.mjs';

const read = p => JSON.parse(fs.readFileSync('public/data/' + p + '.json'));
const id = 'wangsimni-station', data = read('landmarks-meta');
const old = globalThis.fetch;
globalThis.fetch = async url => new Response(fs.readFileSync('public/' + url));
const { LandmarkAssembler, SEOUL_TOP15_META, createLandmarkManager } = await import('../src/landmarks/index.js');
const region = await import('../src/landmarks/hero-regions/hero-northeast.js');
globalThis.fetch = old;
const station = SEOUL_TOP15_META.find(s => s.id === id);
assert.ok(station.approxDims && station.approxFacade && station.far && data.farShapes[id].length);
const { lat, lon, ry, coll } = station;
assert.ok(fs.readFileSync('data/transit/wikidata-seoul-stations.csv', 'utf8').includes(`왕십리,${lat},${lon},`));
const x = (lon - origin.lon) * origin.kx, z = (origin.lat - lat) * origin.kz;
const c = Math.cos(ry), s = Math.sin(ry);
const local = (a, b) => [c * (a - x) - s * (b - z), s * (a - x) + c * (b - z)];
const outside = ([u, v], pad) => coll.every(([l, r, b, t]) => u < l - pad || u > r + pad || v < b - pad || v > t + pad);

const A = new LandmarkAssembler();
region[id](A);
const buckets = Object.values(A.b).filter(b => b.pos.length);
const triangles = buckets.reduce((n, b) => n + b.pos.length / 9, 0);
assert.ok(buckets.length <= 4 && triangles < 5000 && A.b.glass.pos.length && A.b.glow.pos.length);
for (const { pos } of buckets) {
  assert.ok(pos.every(Number.isFinite));
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i + 1] > 5) continue;
    const q = local(pos[i] + x, pos[i + 2] + z);
    assert.ok(q[0] <= -26 || q[0] >= 19, 'clear railway');
    assert.ok(q[1] <= -26.5 || q[1] >= .5, 'cross-station passage');
    assert.ok(!outside(q, .5), 'ground geometry by a collision footprint ' + q);
  }
}
const exits = read('subway-stations').stations.find(s => s.id === 'wangsimni').exits;
for (const [la, lo, , n] of exits) {
  assert.ok(outside(local((lo - origin.lon) * origin.kx, (origin.lat - la) * origin.kz), 4), 'exit ' + n);
}
// 철도 타일의 좌표는 0.1 m 단위 차분이다. 남북 단절부의 선로를 향해 하부 공간을 연다.
const rail = JSON.parse(fs.readFileSync('public/rail/s_1_0.json'));
let north = 0, south = 0;
for (const group of Object.values(rail.t)) {
  for (const [, points] of group) {
    let a = 0, b = 0;
    for (let i = 0; i < points.length; i += 3) {
      a += points[i]; b += points[i + 1];
      const [u, v] = local(a / 10, b / 10);
      if (Math.abs(u) > 45 || v < -170 || v > 130) continue;
      assert.ok(u > -26 && u < 19, 'track aligned with clear span');
      if (v < 0) north++; else south++;
    }
  }
}
assert.ok(north && south, 'rail data on both sides');
const circles = read('landmark-tree-clear').circles.map(([la, lo, r]) =>
  [...local((lo - origin.lon) * origin.kx, (origin.lat - la) * origin.kz), r]);
for (let i = -37; i <= 27; i += 4) for (let j = -124; j <= 96; j += 4) {
  assert.ok(circles.some(([u, v, r]) => Math.hypot(i - u, j - v) < r), 'tree-free station');
}
// visible만으로는 멀티 드로우 행렬 오류를 찾을 수 없다. 실제 셰이더 입력을 비교한다.
const doc = globalThis.document;
globalThis.document = { createElement: () => ({ getContext: () => ({
  fillRect() {}, createLinearGradient: () => ({ addColorStop() {} }),
}) }) };
const scene = new Scene();
const lm = createLandmarkManager({ scene });
globalThis.document = doc;
const batch = scene.getObjectByName('lm-far-batch');
const far = lm.entries.filter(e => e.farMesh);
const index = far.findIndex(e => e.id === id);
assert.ok(index >= 0);
far[index].farMesh.visible = true;
batch.onBeforeRender();
assert.equal(batch._multiDrawCount, 1);
assert.equal(batch._indirectTexture.image.data[0], index);
for (const [i, { farMesh }] of far.entries()) {
  const matrix = new Matrix4().makeTranslation(farMesh.position);
  assert.deepEqual(batch._matricesTexture.image.data.slice(i * 16, i * 16 + 16), new Float32Array(matrix.elements));
}
lm.dispose();
const load = await createRealChunkReader();
for (const tile of [0, 1]) {
  const chunk = load(10, tile);
  for (const { x0, z0, pts } of chunk.coll) {
    const corners = Array.from({ length: pts.length / 2 }, (_, i) => local(pts[2 * i], pts[2 * i + 1]));
    for (const [l, r, b, t] of coll) {
      assert.ok(corners.every(p => p[0] < l) || corners.every(p => p[0] > r) ||
        corners.every(p => p[1] < b) || corners.every(p => p[1] > t), 'existing building ' + [x0, z0]);
    }
  }
  for (const { pts, w } of chunk.roads) {
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = pts[i - 1], dx = pts[i][0] - a, dz = pts[i][1] - b;
      const count = Math.max(1, Math.ceil(Math.hypot(dx, dz)));
      for (let j = 0; j <= count; j++) {
        assert.ok(outside(local(a + dx * j / count, b + dz * j / count), w / 2 + .5), 'road clearance');
      }
    }
  }
}
console.log('[PASS] Wangsimni station', { triangles, draws: buckets.length, exits: exits.length });
