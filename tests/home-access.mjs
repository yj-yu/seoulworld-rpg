import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { homeGeometry, homeHit } from '../public/home/home.js';

const catalog = JSON.parse(readFileSync(new URL('../public/data/life-ui.json', import.meta.url)));
const ITEMS = Object.fromEntries(catalog.items.map(row => [row[0], row]));
const { build } = homeGeometry(THREE, ITEMS, () => new THREE.MeshBasicMaterial());

// Traverse the same collision boxes as keyboard and touch controls, starting at the actual spawn.
function reachable(home) {
  const { x, z } = home.entry;
  assert(!homeHit(home, x, z));
  const seen = new Set([0]), queue = [[0, 0]], remaining = new Set(home.spots);
  for (const [i, j] of queue) {
    const px = x + i / 20, pz = z + j / 20;
    let best, distance = Infinity;
    for (const spot of home.spots) {
      const d = Math.hypot(px - spot.x, pz - spot.z);
      if (d < spot.r && d < distance) { best = spot; distance = d; }
    }
    remaining.delete(best);
    if (!remaining.size) break;
    for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      const key = u * 1024 + v;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!homeHit(home, x + u / 20, z + v / 20)) queue.push([u, v]);
    }
  }
  return [...remaining].map(s => s.id);
}

function checkOpening(home, x, z, dx, dz, length = 0.6) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(dx, 0, dz), 0, length);
  const hits = ray.intersectObject(home.group);
  assert.deepEqual(hits.map(h => h.object.name), [], 'Geometry obstructs doorway');
}

for (const type of ['studio', 'villa', 'apt59', 'apt84']) {
  for (const items of [[], Object.keys(ITEMS)]) {
    const home = build({ type, items });
    assert.deepEqual(reachable(home), [], `${type} with ${items.length} items has unreachable interactions`);
    if (type === 'apt84' || type === 'apt59') checkOpening(home, 1.85, 2.8, 0, 1, 0.58);
    if (type === 'studio') checkOpening(home, -0.8, -2.1, 1, 0);
    else if (type === 'apt84') {
      checkOpening(home, -3.4, -1.7, 0, -1);
      checkOpening(home, -2.6, -1.2, 0, 1);
      checkOpening(home, 2.3, -1.24, 1, 0);
      checkOpening(home, 2.3, 0, 1, 0);
    } else {
      checkOpening(home, -1.9, -1.6, -1, 0);
      checkOpening(home, -1.55, -1.2, 0, 1);
      const wall = type === 'villa' ? 1.8 : 2.6;
      checkOpening(home, wall - 0.4, 0, 1, 0, 1.45);
      for (let i = -8; i <= 16; i++) assert(!homeHit(home, wall + i / 20, 0, 0.4));
      for (let i = 0; i <= 48; i++) assert(!homeHit(home, wall + 0.7, i / 20, 0.4));
    }
  }
}
console.log('[PASS] Home access, 4 floor plans with default and full furnishings');
