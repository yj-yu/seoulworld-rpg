// Load the actual Seoul rail tiles without a rooftop-props update, as on phones.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Scene } from 'three';
import * as THREE from '../src/three-ns.js';
import { createRailways } from '../public/props-ext/railways.js';

const frames = new Map(), timers = new Map(), requests = [];
let id = 0;
Object.assign(globalThis, {
  window: globalThis, document: { baseURI: new URL('../public/', import.meta.url).href },
  fetch: async url => {
    requests.push(url.pathname);
    return { ok: true, json: async () => JSON.parse(fs.readFileSync(url)) };
  },
  setInterval: cb => (timers.set(++id, cb), id), clearInterval: key => timers.delete(key),
  requestAnimationFrame: cb => (frames.set(++id, cb), id), cancelAnimationFrame: key => frames.delete(key),
});
async function settle() {
  await new Promise(resolve => setImmediate(resolve));
  for (let i = 0; frames.size && i < 500; i++) {
    assert.equal(frames.size, 1, 'one rail generation slice per frame');
    for (const [key, cb] of [...frames]) { frames.delete(key); cb(); }
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(frames.size, 0);
}
const pos = { x: -659, z: 1254 };
globalThis.__game = { st: { pos }, mobile: { lowSpecActive: false } };
const scene = new Scene();
function measure() {
  const track = scene.getObjectByName('railways'), wire = scene.getObjectByName('railway-wires'), posts = scene.getObjectByName('railway-masts');
  assert.ok(track?.visible && wire?.visible && posts?.visible);
  assert.equal(scene.children.length, 3);
  const { position, aR } = track.geometry.attributes;
  let south = 0, north = 0, station = 0;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    assert.ok(Number.isFinite(x + y + z));
    if (x < -720 || x > -530) continue;
    if (z > 1407 && z < 1571 && y > 46) station++;
    if (Math.abs(aR.getY(i)) > 2) continue;
    if (z > 1400 && z < 1700) south++;
    if (z > 900 && z < 1100) north++;
  }
  assert.ok(north > 100 && south > 100 && station > 0, JSON.stringify({ north, south, station }));
  return track.geometry.index.count / 3 + posts.count * posts.geometry.attributes.position.count / 3;
}
const rw = createRailways({ THREE }, scene, () => 29);
await settle();
assert.ok(requests.some(p => p.endsWith('/rail/s_-1_0.json')));
const desktop = measure();
__game.mobile.lowSpecActive = true;
const follow = async () => { for (const cb of timers.values()) cb(); await settle(); };
await follow();
const mobile = measure();
assert.ok(mobile < desktop);
const old = scene.getObjectByName('railways');
pos.x = 5346; pos.z = 568;
await follow();
assert.ok(requests.some(p => p.endsWith('/rail/s_1_0.json')));
assert.notEqual(scene.getObjectByName('railways'), old);
assert.ok(scene.getObjectByName('railways')?.geometry.index.count);
rw.dispose();
assert.equal(scene.children.length + timers.size + frames.size, 0);

globalThis.location = { search: '?lowspec=1' };
__game.mobile.lowSpecActive = false;
pos.x = -659; pos.z = 1254;
// Start outside the station's local rail tile. The hall must still meet the
// concourse while the landmark is visible, without drawing the entire railyard.
requests.length = 0;
pos.x = 1700;
const forced = createRailways({ THREE }, scene, () => 29);
await settle();
assert.ok(requests.some(p => p.endsWith('/rail/s_-1_0.json')));
const roof = () => {
  const attr = scene.getObjectByName('railways').geometry.attributes.position;
  let north = 0, south = 0;
  for (let i = 0; i < attr.count; i++) {
    if (Math.abs(attr.getX(i) + 634.5) > 1 || Math.abs(attr.getY(i) - 51.4) > .01) continue;
    if (Math.abs(attr.getZ(i) - 1411) < .01) north++;
    if (Math.abs(attr.getZ(i) - 1567) < .01) south++;
  }
  assert.ok(north && south, 'station skylight from north to south');
};
roof();
pos.x = -659;
await follow();
roof();
assert.equal(measure(), mobile);
forced.dispose();
console.log('[PASS] Seoul Station rails and elevated station house, mobile, teleport, disposal', { desktop, mobile });
