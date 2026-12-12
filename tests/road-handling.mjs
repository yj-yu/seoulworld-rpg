import assert from 'node:assert/strict';
import fs from 'node:fs';
import { steerRoad } from '../src/fleet/handling.js';
import { setFleetSpecs } from '../src/fleet/specs.js';

const specs = setFleetSpecs(JSON.parse(fs.readFileSync('public/data/world-static.json')).fleetSpecs);
let count = 0;
for (const spec of Object.values(specs).filter(s => ['car', 'bus'].includes(s.kind))) {
  for (const speed of [-5, 0, 5, 16, 32, 55]) {
    let reference;
    for (const hz of [30, 60, 120]) {
      const car = { speed, steer: 0 };
      let rate = 0;
      for (let i = 0; i < hz; i++) rate = steerRoad(car, spec, 1, 1 / hz, false);
      assert.equal(Math.sign(rate), Math.sign(speed));
      assert.ok(rate * speed <= (spec.kind === 'bus' ? 5.2 : 9.5));
      if (reference != null) assert.ok(Math.abs(reference - rate) < 1e-8);
      reference = rate;
      const wheel = car.steer;
      if (speed === 5) assert.ok(speed / rate < spec.length * 3, spec.id + ' low-speed turn');
      for (let i = 0; i < hz / 3; i++) steerRoad(car, spec, 0, 1 / hz, false);
      assert.ok(car.steer < wheel * .04, 'wheel recenters');
      for (let i = 0; i < hz; i++) rate = steerRoad(car, spec, -.3, 1 / hz, false);
      assert.ok(Math.abs(rate) <= Math.abs(reference) && car.steer < 0);
      const small = { speed, steer: 0 };
      for (let i = 0; i < hz; i++) rate = steerRoad(small, spec, .1, 1 / hz, false);
      assert.ok(Math.abs(rate) <= Math.abs(reference) * .25, 'small steering inputs stay controllable');
      count++;
    }
  }
}
assert.ok(count >= 16 * 6 * 3);
console.log('[PASS] road handling, turn and recovery at 30/60/120 Hz', count);
