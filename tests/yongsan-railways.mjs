// 용산역을 가로지르는 OSM 일반철도 17개. 두 타일 양쪽이 있어야 선로를 잇는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Scene } from 'three';
import * as THREE from '../src/three-ns.js';
import { createRailways, YONGSAN_RAIL, yongsanGaps, wangsimniGaps } from '../public/props-ext/railways.js';

const read = id => JSON.parse(fs.readFileSync('public/rail/s_' + id + '.json'));
const a = read('-1_0').t, b = read('-1_1').t;
const gaps = yongsanGaps({ ...a, ...b });
assert.equal(yongsanGaps(a).length + yongsanGaps(b).length, 0);
assert.deepEqual(yongsanGaps({ ...b, ...a }), gaps);
assert.equal(gaps.length, 14);
assert.equal(wangsimniGaps(read('1_0')).length, 3);
const ids = new Set(YONGSAN_RAIL.gaps.flatMap(([ways]) => ways));
for (const id of YONGSAN_RAIL.present) assert.ok(!ids.has(id));
assert.ok(gaps.every(([cls, pts]) => !cls && pts.est && !pts.kr));

const c = Math.cos(.728), s = Math.sin(.728);
const local = (x, z) => [c * (x + 1154) - s * (z - 4049), s * (x + 1154) + c * (z - 4049)];
function crossing([a, b], [x, z], u) {
  if (Math.min(a, x) <= u && Math.max(a, x) > u) return b + (z - b) * (u - a) / (x - a);
}
// Independently projected OSM cross-section at local x=0, including three intact sidings.
const expected = [-79.3, -73.6, -67.4, -51.8, -47.6, -43.5, -30.4, -26.8, -11.7, -7.7, 6, 11.1, 22.1, 27.3, 39.8, 42.6, 46.7];
for (let u = -190; u <= 130; u += 2) {
  let previous = -Infinity;
  for (const [, pts] of gaps) {
    const section = pts.slice(1).map((p, i) => crossing(local(...pts[i]), local(...p), u)).filter(Number.isFinite);
    assert.equal(section.length, 1);
    assert.ok(section[0] - previous > 2.6, 'distinct tracks at x=' + u);
    previous = section[0];
  }
}

const frames = new Map(), loaded = new Set();
let id = 0;
Object.assign(globalThis, {
  window: globalThis, document: { baseURI: new URL('../public/', import.meta.url).href },
  fetch: async url => {
    loaded.add(url.pathname.split('/').pop());
    return { ok: true, json: async () => JSON.parse(fs.readFileSync(url)) };
  },
  requestAnimationFrame: cb => (frames.set(++id, cb), id), cancelAnimationFrame: key => frames.delete(key),
});
async function settle() {
  await new Promise(resolve => setImmediate(resolve));
  for (let n = 0; frames.size && n < 500; n++) {
    for (const [key, cb] of [...frames]) { frames.delete(key); cb(); }
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(frames.size, 0);
}
for (const low of [false, true]) {
  loaded.clear();
  const scene = new Scene();
  globalThis.__game = { mobile: { lowSpecActive: low } };
  const rw = createRailways({ THREE }, scene, () => 13);
  try {
    rw.update(-1154, 3200);
    await settle();
    assert.ok(loaded.has('s_-1_0.json') && loaded.has('s_-1_1.json'));
    rw.update(-1154, 4049);
    await settle();
    const { position, aR } = scene.getObjectByName('railways').geometry.attributes;
    const tracks = [];
    // The first two vertices span one end of a ballast quad, the next two the other.
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(aR.getY(i) + 1.4) > .001 || aR.getY(i + 1) < 1) continue;
      const mid = j => local((position.getX(j) + position.getX(j + 1)) / 2, (position.getZ(j) + position.getZ(j + 1)) / 2);
      const z = crossing(mid(i), mid(i + 2), 0);
      if (z > -81 && z < 57) tracks.push(z); // outside the hall, cls 3 tracks also cross at +79 and +85
    }
    tracks.sort((x, y) => x - y);
    assert.equal(tracks.length, expected.length, JSON.stringify(tracks));
    tracks.forEach((z, i) => assert.ok(Math.abs(z - expected[i]) < .16, z + ' vs ' + expected[i]));
    assert.equal(scene.children.length, 3);
    assert.equal(rw.trains, null);
    console.log('[PASS] Yongsan Station', { low, tracks: tracks.length, vertices: position.count });
  } finally { rw.dispose(); }
}
