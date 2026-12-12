// node tests/traffic-led.mjs
import assert from 'node:assert/strict';
import * as T from '../src/three-ns.js';
import { headlamps } from '../public/traffic-ext/headlamps.js';

const root = new T.Group(), night = { value: 1 };
const car = x => ({ active: true, wid: 1.8, len: 4, motion: [0,0,0,0,x,0,0,0,1,0,0] });
for (const low of [true, false]) {
  const batch = headlamps(T, root, low, night);
  assert.equal(root.children.length, 1);
  const [mesh] = root.children, matrix = new T.Matrix4();
  const vehicles = Array.from({ length: 20 }, (_, i) => car(20 - i));
  batch.update(vehicles, 0, 0);
  assert.equal(mesh.count, low ? 4 : 12);
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    assert.equal(matrix.elements[12], i + 1);
    assert.equal(matrix.elements[14], 2);
  }
  const a = car(0);
  a.motion[7] = 1; a.motion[8] = 0; a.motion[9] = Math.PI / 2;
  a._who = 0; a._wr = car(7);
  batch.update([a, { ...car(2), active: false }, car(100)], 0, 0);
  assert.equal(mesh.count, 1);
  mesh.getMatrixAt(0, matrix);
  assert.equal(matrix.elements[12], 2);
  assert.equal(new T.Vector3(0,0,1).applyMatrix4(matrix).x, 5);
  night.value = 0;
  batch.update([a], 0, 0);
  assert.equal(mesh.visible, false);
  night.value = 1;
  batch.dispose();
  assert.equal(root.children.length, 0);
}
console.log('[PASS] Traffic beam batch, distance budget, brake queue, yaw, daylight and cleanup');
