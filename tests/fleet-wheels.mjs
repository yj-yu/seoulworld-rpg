// Drive every shipped ground model using the real pack and fleet update, without WebGL.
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
const car = { pos: new T.Vector3(), yaw: 0 };
let blocked = false;
const fleet = createFleetManager({ scene: new T.Scene(), st: { mode: 'drive', pos: new T.Vector3(), car },
  coll: { push: pos => { if (blocked) pos.z = 0; } }, heightAt: () => 0, clampWorld: () => {} });
const step = (...keys) => fleet.update(1 / 30, new Set(keys), new T.Vector3());
const indices = { sedan_l: 594, police_ev: 522, roadster: 600, sedan_mid: 528, pickup_ev: 300, cab_2s: 594 };
const radii = { sedan_c: .343, sedan_l: .355, police_ev: .371, roadster: .355, shuttle: .49, scooter_125: .252,
  sedan_mid: .35, suv_c: .377, suv_mid: .39, kcar_box: .276, truck_1t: .325, suv_ev: .365,
  pickup_ev: .45, cab_2s: .34, roadster_open: .348, ambulance: .325, firetruck: .52 };
const body = root => root.getObjectByName('body').geometry;
assert.deepEqual(Object.keys(pack.models).sort(), Object.keys(radii).sort());
for (const [id, r] of Object.entries(radii)) {
  car.pos.set(0, 0, 0);
  car.yaw = 0;
  fleet.selectVehicle(id, true);
  const original = fleet.model(id), base = body(original), g = body(fleet.root);
  const {front, rear} = original.userData.wheelContact;
  assert.notEqual(g, base, id);
  assert.equal(g.groups.length, base.groups.length);
  const p = base.attributes.position, q = g.attributes.position;
  const changed = i => Math.hypot(q.getX(i) - p.getX(i), q.getY(i) - p.getY(i), q.getZ(i) - p.getZ(i)) > 1e-6;
  const moved = () => {
    const a = g.index.array;
    let n = 0;
    for (let i = 0; i < a.length; i += 3) if (changed(a[i]) || changed(a[i + 1]) || changed(a[i + 2])) n += 3;
    return n;
  };
  const perWheel = indices[id] || 480;
  assert.equal(moved(), 0, id);
  blocked = true;
  car.speed = 3;
  step();
  assert.equal(moved(), 0, id + ' blocked');
  blocked = false;
  car.speed = 3;
  step();
  assert.equal(moved(), perWheel * (id === 'firetruck' ? 6 : 4), id + ' rolling');
  const angle = -car.pos.z / r;
  assert.ok(angle > 0);
  for (let i = 0; i < p.count; i++) if (changed(i)) {
    const z = p.getZ(i), y = p.getY(i);
    const n = base.attributes.normal;
    assert.ok(Math.abs(g.attributes.normal.getY(i) - n.getY(i) * Math.cos(angle) + n.getZ(i) * Math.sin(angle)) < .0001, id + ' normal');
    const axles = id === 'firetruck' ? [front, rear, -1.806] : [front, rear];
    assert.equal(q.getX(i), p.getX(i));
    assert.ok(axles.some(a => Math.abs(q.getY(i) - (r + (y - r) * Math.cos(angle) - (z - a) * Math.sin(angle))) < .001), id + ' rotation ' + i);
  }
  car.speed = -3;
  step();
  assert.equal(moved(), 0, id + ' reverse');
  car.speed = 0;
  step('KeyA');
  assert.ok(car.steer > 0);
  assert.equal(moved(), perWheel * 2, id + ' steering');
  for (let i = 0; i < p.count; i++) if (changed(i)) {
    const dz = p.getZ(i) - front;
    assert.ok(Math.abs(dz) <= r + .001);
    if (Math.abs(dz) > .8 * r) assert.ok((q.getX(i) - p.getX(i)) * dz > 0, id + ' left turn');
  }
  let disposed = false;
  g.addEventListener('dispose', () => { disposed = true; });
  fleet.selectVehicle(id, true);
  assert.ok(disposed);
  assert.ok(body(fleet.root).attributes.position.array.every((v, i) => v === p.array[i]));
}
fleet.dispose();
console.log('Fleet wheels OK', Object.keys(radii).length);
