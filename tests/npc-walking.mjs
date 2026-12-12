import assert from 'node:assert/strict';
import { pedestrianFlow, pedestrianRoute } from '../public/npc/walking.js';
import { cellOf } from '../public/nav/nav.js';

const grid = { x0: 0, z0: 0, C: 1, nx: 30, nz: 1, kind: new Uint8Array(30).fill(2), cost: new Uint8Array(30).fill(20) };
// One pulled A* segment over two roads, a narrow lane and a mapped crossing on the second road.
grid.kind.fill(3, 4, 10); grid.kind.fill(1, 14, 22);
grid.cost.fill(27, 14, 16); grid.cost.fill(21, 16, 22);
const route = xs => pedestrianRoute(xs.map(x => [x, 0]), grid, cellOf);
const { path, gates } = route([0, 29]);
assert.deepEqual(path, [0, 0, 3, 0, 15, 0, 29, 0]);
assert.deepEqual(gates[2], [6.25, 0, 6.5, 0]);
assert.deepEqual(gates[3], [18.25, 0, 6.5, 0]);
assert.equal(route([0, 4, 7, 10, 12]).gates.filter(Boolean).length, 1);
assert.equal(route([6, 11]).gates.filter(Boolean).length, 0);
assert.equal(route([3, 4, 7, 10]).gates[1][0], 6.25);
assert.equal(route([12, 15]).gates.filter(Boolean).length, 0);
assert.equal(route([29, 2]).gates.filter(Boolean).length, 2);

function pass(fps, mode, reverse = false) {
  const dt = 1 / fps, a = { x: -3, y: 0, z: 0 }, b = { x: mode === 'head' ? 3 : 0, y: mode === 'bridge' ? 5 : 0, z: 0 };
  const flow = pedestrianFlow((x, z) => mode !== 'blocked' && Math.abs(z) < 1.15);
  const crowd = reverse ? [b, a] : [a, b];
  let gap = Infinity, drift = 0;
  for (let i = 0; i < fps * 5; i++) {
    flow.frame(crowd, dt);
    for (const p of crowd) {
      if (p === b && mode !== 'head') continue;
      const dx = (p === a ? 6 : -6) - p.x, dz = -p.z, len = Math.hypot(dx, dz);
      const s = flow.steer(p, dx / len, dz / len, 1.4, dt);
      p.x += s.fx * s.scale * dt * 1.4; p.z += s.fz * s.scale * dt * 1.4;
      drift = Math.max(drift, Math.abs(p.z));
    }
    gap = Math.min(gap, Math.hypot(a.x - b.x, a.z - b.z));
  }
  return { gap, drift, end: a.x };
}
for (const fps of [15, 30, 60]) {
  for (const mode of ['head', 'idle', 'blocked', 'bridge']) {
    const result = pass(fps, mode), { gap, drift, end } = result;

    assert.deepEqual(result, pass(fps, mode, true));
    if (mode === 'bridge') assert.equal(drift, 0);
    else assert.ok(gap >= .56, 'pedestrian separation');
    if (mode === 'blocked') assert.ok(end <= -.61 && drift === 0);
    else assert.ok(end > 2 && drift < 1.15);
  }
}
for (const width of [.4, .28]) {
  const flow = pedestrianFlow((x, z) => Math.abs(z) < width);
  const pair = [{ x: -3, z: 0, dir: 1 }, { x: 3, z: 0, dir: -1 }];
  for (let t = 0; t < 300; t++) {
    flow.frame(pair, 1 / 30);
    for (const p of pair) {
      const x = p.dir * 60 - p.x, z = -p.z, len = Math.hypot(x, z);
      const s = flow.steer(p, x / len, z / len, 1.4, 1 / 30);
      if (s.yielding) p.dir *= -1;
      p.x += s.fx * s.scale * 1.4 / 30; p.z += s.fz * s.scale * 1.4 / 30;
    }
    const [a, b] = pair;
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > .6);
  }
  assert.ok(pair[0].x > 3 && Math.abs(pair[1].x) > 3);
  assert.equal(pair[1].dir, width === .4 ? -1 : 1);
}
console.log('[PASS] NPC pedestrian avoidance and signal gates');
