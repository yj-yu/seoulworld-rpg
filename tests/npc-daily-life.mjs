import assert from 'node:assert/strict';
import fs from 'node:fs';
import { create } from '../public/npc/npc-sim.js';
import { daySchedule, ACT, ROLE } from '../public/npc/citizen-sim.js';
import { dailyNeeds, planOutings } from '../public/npc/daily-life.js';
import { createWill } from '../public/npc/will.js';

const raw = fs.readFileSync('public/data/citizens/capacity.bin');
const S = create(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), {
  count: 2500, econ: false, toLL: (x, z) => [37.5665 - z / 110950, 126.978 + x / 88200],
});
const P = S.P, seg = new Float32Array(70), seen = new Set();
let shortTrips = 0, nightOut = 0;
for (let i = 0; i < P.N; i++) {
  const { npc } = S.person(i, 0, 12, false, []);
  const plan = npc.plan, size = daySchedule(P, i, S.day, false, seg);
  assert.equal(plan[0][0], 0);
  assert.equal(plan.at(-1)[1], 24);
  for (const [a, b, act, anchor] of plan) {
    assert.ok(b > a && npc.anchors[anchor]);
    seen.add(act);
  }
  for (let j = 0; j < size; j++) {
    const [a, b, code, from, to] = seg.subarray(j * 5, j * 5 + 5);
    const r = plan.find(row => a >= row[0] && a < row[1]);
    assert.ok(r[1] >= b);
    if (code === ACT.TRANSIT) {
      assert.equal(r[2], 'commute_transit');
      if (b - a < .25) shortTrips++;
      const dest = npc.anchors[r[3]];
      assert.deepEqual([dest.lat, dest.lon], S.chunkLL(to));
      if (P.role[i] === ROLE.NIGHT && to === P.work[i]) assert.equal(from, P.home[i]);
    }
    if (P.role[i] === ROLE.NIGHT && code === ACT.OUT) {
      nightOut++;
      assert.ok(a >= 15 && b < 20);
    }
  }
}
assert.ok(shortTrips && nightOut);
for (const key of ['cafe_break', 'lunch_local', 'social_chat', 'park_leisure', 'exercise_run', 'errand_shop']) assert.ok(seen.has(key), key);

const n = { plan: [[0, 7, 'home_rest'], [7, 12, 'work_focus'], [12, 12.5, 'lunch_local'], [12.5, 14, 'social_chat']] };
assert.ok(dailyNeeds(n, 7).ene > dailyNeeds(n, 12).ene);
assert.ok(dailyNeeds(n, 12.5).hun > dailyNeeds(n, 12).hun);
assert.ok(dailyNeeds(n, 14).soc > dailyNeeds(n, 12.5).soc);
const night = { plan: [[0, 7, 'work_focus'], [7, 15, 'home_rest']] };
assert.ok(dailyNeeds(night, 7).ene < dailyNeeds(night, 15).ene);
const rows = [[0, 7, 'home_rest'], [7, 12, 'work_focus'], [12, 13, 'errand_shop']];
assert.equal(planOutings(rows, 1, 1, 25)[2][2], 'lunch_local');
const peer = { npc: { age: 35, uuid: 'peer' }, x: 10, z: 12 };
const will = await createWill({ n: { uuid: 'me' }, g: {}, active: () => [peer] });
const context = { b: [13, 14, 'social_chat'], h: 13.2, tx: 10, tz: 10 }, state = { won: 30000, p: { x: 0, z: 0 } };
assert.equal(will.choose(context, state).do.talk, peer);
will.talked('peer');
assert.ok(!will.choose(context, state).do.talk);
console.log('NPC daily life passed', { people: P.N, shortTrips, nightOut, activities: seen.size });

const ci = { re: [['food', /meal/]], open: { food: [10, 13] }, menu: {}, meal: { food: ['meal', 8000] } };
const g = { streamer: { root: { children: [{ children: [{ userData: { signInfo: [[20, 0, 0, 'meal', 1]] } }] }] } } };
const diner = await createWill({ g, n: { uuid: 'diner' }, ci });
const lunch = h => diner.choose({ b: [12, 13, 'lunch_local'], h, tx: 0, tz: 0 }, state);
assert.equal(lunch(12).do.shop.name, 'meal');
assert.ok(!lunch(12.8).do.shop, 'avoids a restaurant closing before the meal ends');
