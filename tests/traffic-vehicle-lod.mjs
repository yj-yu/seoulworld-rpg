// Reproduce a camera turn with all twelve detailed sedan slots occupied behind the camera.
// The next frame must show the foreground car once, with its own color and signal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { loadTrafficPack } from '../src/fleet/models.js';
import { createTrafficManager } from '../src/traffic/index.js';
import { WORLD_STATIC } from '../scripts/lib/world-static.mjs';
import '../scripts/lib/han-river.mjs';

const read = name => fs.readFileSync(new URL('../public/' + name, import.meta.url));
const json = name => JSON.parse(read(name));
const fetch0 = globalThis.fetch;
globalThis.fetch = async url => {
  try { return new Response(read(String(url).replace(/^\.?\//, ''))); }
  catch { return new Response('', { status: 404 }); }
};
setTrafficMeta(json('data/traffic-meta.json'));
await loadTrafficPack('models/traffic-pack.fmb');
const manifest = json('chunks/manifest.json');
const x = -2213, z = 9467;
const coll = { hasRoad: () => false, roadAt: () => 0, sidewalkAt: () => -Infinity, kindAt: () => 1, push: () => null };
const camera = new THREE.PerspectiveCamera(60, 16 / 9, .5, 4000);
camera.position.set(x, 2, z);
globalThis.__game = { env: { tod: 'noon' }, hour: 12, camera };
const st = { pos: new THREE.Vector3(x, 0, z), mode: 'walk', yaw: 0, vy: 0, onGround: true };
const scene = new THREE.Scene();
const traffic = createTrafficManager({ scene, manifest, heightAt: () => 0, coverAt: () => 0, coll, st, busLines: WORLD_STATIC.busLines });
try {
  await traffic.readySignals;
  traffic.onTeleport(st.pos);
  await new Promise(setImmediate);
  for (let i = 0; i < 40; i++) traffic.update(1 / 30, st.pos);
  const im = traffic.agents.find(a => a.kind === 'sedan').im;
  const hi = im.hiIM, lo = im.rIM;
  assert.ok(hi && im.count > 12, 'production sedan GLB and overflow slot required');
  const point = direction => {
    camera.lookAt(x, 2, z - direction);
    camera.updateMatrixWorld();
    scene.onBeforeRender(null, scene, camera);
  };
  const matrix = new THREE.Matrix4(), color = new THREE.Color(0x37aeca);
  const put = (i, d) => im.setMatrixAt(i, matrix.makeTranslation(x, 0, z - d));
  im.instanceMatrix.array.fill(0);
  for (let i = 0; i < 12; i++) put(i, -30 - 7 * i);
  im.sigA[12] = 3.25;
  im.setColorAt(12, color);
  put(12, 20);
  point(-1);
  assert.deepEqual([hi.count, lo.count], [12, 0]);
  // Zero-hitch hides a newly attached mesh until its shader is ready. During
  // that interval, an approaching car must stay visible in the low-detail batch.
  for (const ready of [true, false, false, true]) {
    hi.visible = ready;
    point(1);
    assert.deepEqual([hi.count, lo.count], ready ? [1, 0] : [0, 1]);
    const drawn = ready ? hi : lo;
    assert.ok(drawn.visible);
    assert.equal(drawn.instanceMatrix.array[14], z - 20);
    assert.equal(drawn.sigA[0], 12 * 32 + 3.25);
    assert.deepEqual(drawn.instanceColor.array.slice(0, 3), im.instanceColor.array.slice(36, 39));
  }
  for (const distance of [20, 139, 141, 200, 30]) {
    put(12, distance);
    point(1);
    assert.deepEqual([hi.count, lo.count], distance < 140 ? [1, 0] : [0, 1], 'visible sedan at ' + distance);
    const visible = hi.count ? hi : lo;
    assert.equal(visible.instanceMatrix.array[14], z - distance);
    assert.equal(visible.sigA[0], 12 * 32 + 3.25);
    assert.deepEqual(visible.instanceColor.array.slice(0, 3), im.instanceColor.array.slice(36, 39));
  }
  point(-1);
  assert.deepEqual([hi.count, lo.count], [12, 0]);
  console.log('[PASS] camera turn, 140 m vehicle LOD, signal and color continuity, high-detail triangles per sedan', hi.geometry.index.count / 3);
} finally {
  traffic.dispose();
  globalThis.fetch = fetch0;
  delete globalThis.__game;
}
