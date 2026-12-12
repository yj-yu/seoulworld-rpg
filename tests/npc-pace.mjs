import assert from 'node:assert/strict';
import { streetPace, schedulePace } from '../public/npc/pace.js';
import { stepGait } from '../public/npc/gait.js';
import { pedestrianFlow } from '../public/npc/walking.js';

const commute = [8, 9, 'commute_transit'];
const person = () => ({ npc: { age: 28 }, spd: 1.32, hs0: 10, p: .1, hs: 1, arch: 'kr-casual-m', x: 0, z: 0 });
const distances = [];
for (const hz of [30, 60, 120]) {
  const a = person(), dt = 1 / hz;
  function advance(seconds, wet = false, nearby = false) {
    for (let i = 0; i < seconds * hz; i++) {
      const prev = a._pace ?? a.spd;
      const v = streetPace(a, dt, wet, nearby, 1, 0);
      assert.ok(v - prev <= 1.55 * dt + 1e-8 && prev - v <= 3.6 * dt + 1e-8);
      a.x += v * dt;
      stepGait(a, v * dt, dt, true);
    }
  }
  schedulePace(a, commute, 8.25, 150);
  advance(3);
  assert.equal(a._pace, a.spd);
  schedulePace(a, commute, 8.74, 140);
  advance(2);
  assert.ok(a._pace > a.spd && a.gaitMode === 1);
  schedulePace(a, commute, 8.95, 98);
  advance(3);
  assert.equal(a.gaitMode, 2);
  distances.push(a.x);
  schedulePace(a, commute, 8.97, 56);
  assert.equal(a._rush, true);
  schedulePace(a, commute, 8.98, 50);
  advance(1);
  assert.equal(a.gaitMode, 1);
  schedulePace(a, commute, 8.99, 57);
  assert.equal(a._rush, false);
  schedulePace(a, [9, 10, 'exercise_run'], 9.2);
  a.activity = 'exercise_run';
  advance(3);
  assert.equal(a.gaitMode, 2);
  stepGait(a, 0, dt, true);
  assert.equal(a.gaitMode, 2, 'a waypoint handoff does not switch gait');
  streetPace(a, dt, false, false, 0, 1);
  assert.equal(a._clear, 0, 'tight turns reset the acceleration timer');
  advance(1, true);
  assert.equal(a.gaitMode, 1);
  advance(.5);
  assert.equal(a._pace, a.spd, 'brief clearance does not start another run');
  advance(3, false, true);
  assert.equal(a._pace, a.spd);
  for (const flag of ['_crossWalk', 'xg', '_escort', 'cmp', '_rd', '_cp']) {
    a[flag] = true; advance(3); assert.equal(a._pace, a.spd, flag); a[flag] = false;
  }
  for (const age of [9, 72]) {
    a.npc.age = age; advance(3); assert.equal(a._pace, a.spd);
  }
  a.npc.age = 30;
  schedulePace(a, [10, 11, 'park_leisure'], 10.99, 180);
  advance(4);
  assert.equal(a._pace, a.spd, 'the live plan supersedes an old exercise tag');
}
assert.ok(Math.max(...distances) - Math.min(...distances) < .1);

// A runner approaching a queue on a narrow pavement must physically brake.
const a = person(), queue = {x:12,z:0}, flow = pedestrianFlow(() => false);
a.activity = 'exercise_run';
let fastest = 0;
for (let i = 0; i < 600; i++) {
  flow.frame([a,queue], 1 / 60);
  const v = streetPace(a, 1 / 60, false, false, 1, 0);
  fastest = Math.max(v, fastest);
  a.x += flow.steer(a, 1, 0, v, 1 / 60).scale * v / 60;
}
assert.ok(fastest > 2.65 && a.x < 11.4 && a.x > 11 && a._pace === a.spd);
console.log('[PASS] NPC pace, schedules, safe crossings, companions, queue and weather at 30/60/120 Hz');
