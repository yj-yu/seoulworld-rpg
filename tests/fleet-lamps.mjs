// Validate player LEDs against the actual packed models and real manager state changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
const dir = new URL(process.argv.includes('--dist') ? '../dist/' : '../public/', import.meta.url);
const read = p => fs.readFileSync(new URL(p, dir));
globalThis.fetch = async url => new Response(read(url.replace('fleet-core', 'fleet-pack')));
globalThis.document = {
  baseURI: dir.href,
  getElementById: () => null,
  createElement: () => ({ getContext: () => new Proxy({ getTransform: () => ({e: 0}) }, { get: (o, k) => o[k] || (() => {}) }) })
};
const { createFleetManager, setFleetSpecs, loadFleetPack } = await import('../src/fleet/index.js');
setFleetSpecs(JSON.parse(read('data/world-static.json')).fleetSpecs);
const pack = await loadFleetPack('models/fleet-pack.fmb');
const { fleetBrake, fleetNight } = await import('../src/fleet/exterior.js');
globalThis.__game = { env: { tod: 'night' } };
const car = { pos: new T.Vector3(), yaw: 0 };
const st = { mode: 'drive', pos: new T.Vector3(), car };
const fleet = createFleetManager({ scene: new T.Scene(), st, coll: { push: () => null }, heightAt: () => 0, clampWorld: () => {} });
const step = (...keys) => fleet.update(1 / 30, new Set(keys), new T.Vector3());
const pools = fleet.root.children.filter(o => o.material?.uniforms?.night === fleetNight);
assert.equal(pools.length, 1, 'all road lighting in one draw');
const [pool] = pools;
assert.equal(pool.geometry.index.count, 12);
assert.equal(pool.material.uniforms.brake, fleetBrake);
assert.equal(fleet.root.children.filter(o => o.geometry?.isBufferGeometry && o !== pool).length, 0, 'no separate lamp meshes');
for (const id of Object.keys(pack.models)) {
  const spec = fleet.selectVehicle(id, true);
  const body = fleet.root.getObjectByName('body');
  assert.equal(body.material.defines.FLEET_LED, 1);
  const { position, aCoat } = body.geometry.attributes;
  const sides = new Set();
  for (let i = 0; i < position.count; i++) {
    const lens = aCoat.getX(i);
    if (lens < 3) continue;
    const front = lens % 2;
    assert.ok((front ? 1 : -1) * position.getZ(i) > .55 * spec.length / 2, id + ' lamp on wrong end');
    if (position.getX(i)) sides.add(front + ':' + Math.sign(position.getX(i)));
  }
  assert.equal(sides.size, 4, id + ' front and rear LED coverage');
  assert.equal(pool.visible, false, id + ' reset');
  assert.equal(fleetBrake.value, 0);
  step();
  assert.ok(pool.visible);
  assert.equal(fleetNight.value, 1);
  assert.equal(fleetBrake.value, 0);
  car.speed = 9;
  step('KeyS');
  assert.equal(fleetBrake.value, 1, id + ' braking');
  pool.updateWorldMatrix(true, false);
  for (let i = 0; i < 8; i++) {
    const p = new T.Vector3().fromBufferAttribute(pool.geometry.attributes.position, i).applyMatrix4(pool.matrixWorld);
    assert.ok(p.y > 0 && p.y < .15, id + ' beams follow road while braking');
  }
}
__game.env.tod = 'noon';
step();
assert.equal(fleetNight.value, 0);
assert.equal(pool.visible, false);
step('Space');
assert.equal(fleetBrake.value, 1);
__game.env.tod = 'night';
st.mode = 'walk';
step();
assert.equal(fleetNight.value, 0);
assert.equal(fleetBrake.value, 0);
assert.equal(pool.visible, false);
fleet.dispose();
console.log('[PASS] Fleet lamps', Object.keys(pack.models).length);
