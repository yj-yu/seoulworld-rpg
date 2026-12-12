import assert from 'node:assert/strict';
import { createPace } from '../public/npc/will.js';
import { SECONDS_PER_HOUR } from '../public/npc/daily-life.js';
import { walker } from '../public/nav/nav.js';

globalThis.document = { baseURI: 'https://example.invalid/' };
globalThis.fetch = async () => ({ ok: false });
globalThis.requestAnimationFrame = f => setTimeout(f, 0);
const need = { ene: 75 };
const st = { mode: 'walk', pos: { x: 0, y: 0, z: 0 }, camYaw: -Math.PI };
const g = { keys: new Set(), st, life: { state: { n: need } }, weather: { mode: 'clear' }, npc: { crowd: [] } };
const c = { n: {}, b: [8, 9, 'commute_transit'], h: 8 };
const task = { ph: 'go', q: { plan: 1 } };
const route = { canRun: true, remaining: 140 };
const decide = createPace(g, SECONDS_PER_HOUR);
const tick = (dt, actors = []) => decide(dt, c, task, route, actors);
assert.equal(tick(1), false);
assert.equal(tick(.6), true, '140m at 1.4 m/s exceeds 90s');
route.remaining = 60;
assert.equal(tick(2), true, 'minimum run interval');
route.remaining = 115;
assert.equal(tick(1.1), true, 'moderate slack does not cause oscillation');
route.remaining = 80;
assert.equal(tick(.05), false);
route.remaining = 160;
assert.equal(tick(1), false, 'minimum walk interval');
assert.equal(tick(.6), true);
assert.equal(tick(.1, [{ x: 0, z: -1 }, { x: 0, y: 6, z: 1 }]), true);
assert.equal(tick(.1, [{ x: .5, z: 3 }]), false, 'slow immediately for a walker');
g.npc.crowd = [{ x: .5, z: 3 }];
assert.equal(tick(2), false);
g.npc.crowd = [];
need.ene = 15;
assert.equal(tick(2), false);
need.ene = 75;
g.weather.mode = 'snow';
assert.equal(tick(2), false);
g.weather.mode = 'rain';
route.remaining = 128;
assert.equal(tick(2), false, 'avoid running for minor delays on wet pavement');
g.weather.mode = 'clear';
st.walkMul = 1.5;
assert.equal(tick(2), false, 'fast walker has enough time');
st.walkMul = 1;
st.bike = true;
assert.equal(tick(2), false);
st.bike = false;
c.b[2] = 'dog_walk';
assert.equal(tick(2), false);
c.b[2] = 'exercise_run';
task.ph = 'stroll';
route.remaining = 60;
assert.equal(tick(2), true);
const rests = Array.from({ length: 42 }, () => tick(1));
assert.ok(rests.includes(false) && rests.at(-1), 'exercise alternates effort and recovery');
route.remaining = 4;
assert.equal(tick(.1), false, 'slow on approach');

// Drive the real walker with an open path, then add a crossing to the live grid.
const collider = { byChunk: new Map(), extra: [], quads: b => [b], _p: new Map() };
Object.assign(g, { streamer: { collider }, heightAt: () => 0, coverAt: () => 0, traffic: { pedGo: () => false } });
const w = walker(g, { pace: true, budget: 1e9 });
const ready = async walker => {
  for (let i = 0; i < 100 && walker.job?.busy; i++) await new Promise(r => setTimeout(r, 1));
  assert.ok(walker.job?.grid && !walker.job.busy);
};
const arrival = w.go(0, 110, { r: 2 });
await ready(w);
const grid = w.job.grid;
for (let j = 0; j < grid.nz; j++) {
  const z = grid.z0 + j * grid.C;
  if (z >= 32 && z <= 43) grid.kind.fill(3, j * grid.nx, (j + 1) * grid.nx);
}
const pace = createPace(g, SECONDS_PER_HOUR);
let sprinted = false, waited = false, resumed = false;
for (let f = 0; f < 2000 && w.on; f++) {
  const dt = 1 / 30;
  w.step(dt);
  w.run(pace(dt, c, task, w.job, []));
  const run = g.keys.has('ShiftRight');
  if (st.pos.z < 25 && run) sprinted = true;
  if (st.pos.z > 28 && st.pos.z < 43) assert.ok(!run, 'walk into and across the road');
  if (w.waiting) {
    waited = true;
    assert.equal(g.keys.size, 0);
    g.traffic.pedGo = () => true;
  }
  if (st.pos.z > 45 && run) resumed = true;
  if (g.keys.has('KeyW')) st.pos.z += (run ? 5 : 1.4) * dt;
}
assert.ok(sprinted && waited && resumed && !w.on);
assert.equal(await arrival, 'arrived');
assert.equal(g.keys.size, 0);
for (const physical of [[], ['ShiftLeft'], ['ShiftRight'], ['KeyW']]) {
  g.keys = new Set(physical);
  const next = walker(g, { pace: true, budget: 1e9 });
  const stopped = next.go(0, 180);
  await ready(next);
  next.step(.1); next.run(true);
  if (!physical.length) assert.ok(g.keys.has('ShiftRight'));
  next.stop();
  assert.equal(await stopped, 'stopped');
  assert.deepEqual([...g.keys], physical, 'release only owned inputs');
}
// The direct 100 m walk would fit within one hour, but this wall forces a much longer path.
const wall = { pts: [645, 420, 655, 420, 655, 549, 645, 549], x0: 645, z0: 420, x1: 655, z1: 549, top: 30 };
for (const cell of ['1,0', '1,1']) collider.byChunk.set(cell, [wall]);
st.pos = { x: 600, y: 0, z: 500 };
g.keys = new Set();
const detour = walker(g, { pace: true, budget: 1e9 });
const stopped = detour.go(700, 500);
await ready(detour);
const [x, z] = detour.job.pts[1];
st.camYaw = Math.atan2(x - st.pos.x, z - st.pos.z) - Math.PI;
detour.step(.05);
assert.ok(detour.job.remaining > 135, 'path length includes the detour');
c.b[2] = 'commute_transit';
task.ph = 'go';
detour.run(createPace(g, SECONDS_PER_HOUR)(2, c, task, detour.job, []));
assert.ok(detour.running);
st.mode = 'drive';
detour.step(.05);
assert.equal(await stopped, 'stopped');
assert.equal(g.keys.size, 0);
console.log('[PASS] Auto-life pace, fatigue, pedestrian and signal safety, input cleanup');
