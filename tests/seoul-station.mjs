// 서울역 두 역사 사이의 광장과 선로를 열어 두고, 원경 전환 때 두 동 모두 유지한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Scene } from 'three';
import '../scripts/lib/world-static.mjs';
import { decodeTerrainTile } from '../src/chunk-format.js';

// 신역사 앞 차양에서 광장으로 나가는 곳은 공원이나 숲이 아니다.
const tile = decodeTerrainTile(fs.readFileSync('public/chunks/height_-1_1.bin'));
for (let x = -580; x <= -530; x += tile.cell) {
  for (let z = 1270; z <= 1320; z += tile.cell) {
    const i = ((z - tile.z0) * tile.n + x - tile.x0) / tile.cell;
    assert.equal(tile.cover[i], 0, 'east plaza pavement at ' + x + ',' + z);
  }
}

const id = 'seoul-station';
const meta = JSON.parse(fs.readFileSync('public/data/landmarks-meta.json'));
meta.meta = meta.meta.filter(m => m.id === id);
const { document, fetch } = globalThis;
globalThis.fetch = async () => Response.json(meta);
globalThis.document = { createElement: () => ({ getContext: () => ({
  fillRect() {}, createLinearGradient: () => ({ addColorStop() {} }),
}) }) };
const { createLandmarkManager } = await import('../src/landmarks/index.js');
const scene = new Scene();
let scale = 1;
const lm = createLandmarkManager({ scene, nearScale: () => scale });
globalThis.document = document;
globalThis.fetch = fetch;
const e = lm.get(id);
assert.ok(e.farMesh && e.footprints.length === 3);
const blocked = (x, z) => e.footprints.some(f => f.x0 < x && x < f.x1 && f.z0 < z && z < f.z1);
assert.ok(blocked(-560, 1178) && blocked(-696, 1254) && blocked(-594, 1254), 'historic station and KTX hall');
assert.ok(!blocked(-610, 1178) && !blocked(-616, 1254) && !blocked(-609, 1254), 'adjacent building and rail lines');
try {
  const at = d => lm.update({ x: e.x + d, z: e.z });
  at(20);
  assert.ok(!e.nearGroup.visible && e.farMesh.visible, 'placeholder during initial fetch');
  await e.nearPromise;
  assert.ok(e.nearLoaded);
  const n = e.nearGroup.children.reduce((count, mesh) => count + mesh.geometry.attributes.position.count / 3, 0);
  assert.ok(n < 9000 && e.nearGroup.children.length <= 7, 'shared materials and bounded triangles');
  // 원시 선로 좌표의 양옆 2 m는 하부 충돌체가 없어야 한다.
  const rail = JSON.parse(fs.readFileSync('public/rail/s_-1_0.json'));
  let points = 0;
  for (const group of Object.values(rail.t)) for (const [, path] of group) {
    let x = 0, z = 0;
    for (let i = 0; i < path.length; i += 3) {
      x += path[i]; z += path[i + 1];
      if (z < 12140 || z > 13880 || x < -7040 || x > -5890) continue;
      points++;
      for (const d of [-2, 0, 2]) assert.ok(!blocked(x / 10 + d, z / 10), 'rail clearance');
    }
  }
  assert.ok(points > 10);
  assert.ok(!blocked(-556, 1270) && !blocked(-705, 1245), 'east exit and west pedestrian path');
  for (scale of [1, .6]) {
    at(e.nearRadius * scale - 1);
    assert.ok(e.nearGroup.visible && !e.farMesh.visible);
    at(e.nearRadius * scale + 1);
    assert.ok(e.farMesh.visible && !e.nearGroup.visible);
  }
  for (const meshes of [e.nearGroup.children, [e.farMesh]]) {
    let dome = false, roof = false, link = false;
    for (const mesh of meshes) {
      const p = mesh.geometry.attributes.position;
      assert.ok(p.array.every(Number.isFinite));
      for (let i = 0; i < p.count; i++) {
        if (p.getZ(i) > 228 && p.getY(i) > 14) link = true;
        if (p.getY(i) > 27 && Math.abs(p.getX(i) - 24) < 10 && Math.abs(p.getZ(i)) < 10) dome = true;
        if (p.getY(i) > 35 && Math.abs(p.getX(i) + 61) <= 60 && Math.abs(p.getZ(i) - 120) < 20) roof = true;
      }
    }
    assert.ok(dome && roof && link, 'both roofs and the link survive the LOD switch');
  }
  console.log('[PASS] Seoul Station: historic dome, KTX hall, normal and low-end LOD, rail clearance', { points, triangles: n });
} finally { lm.dispose(); }
