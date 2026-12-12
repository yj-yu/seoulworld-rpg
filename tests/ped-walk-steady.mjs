// A crossing under a light starts only on a steady walk light (public/npc/npc.js crossing gate: pedGo(.., 0, 1) and pedGo(.., .5, 1);
// src/traffic/index.js pedGo ahead and steady, signalFlash). In its flashing stretches the walk light is green and off
// every .25 s, so one look could pass on a green flash with the next frame off: tests/korea-regional-ped-crossings.mjs then failed
// "a crossing under a light starts only on walk" now and then, depending on worker timing (once under full-suite load). Looking
// again .25 and .5 s on (bldg-b-48) still let one through on the no-arrow lights, whose walk light flashes 7 to 10.5 s and is then
// steady again to 12 s: a green flash just before 10.5 s passed all three looks with the next frame off.
// Pure check over the signal phases, no scene, well under a second:
//  1. at every frame (1/30 s) of 3 cycles, for every light kind, both axes and 7 offsets: when the steady rule passes (walk light
//     green and not flashing now and .5 s on), the walk light is green for every frame of the next .5 s
//  2. the 3-look rule and a single look both have frames where the light is off one frame after they pass (the race), and the
//     steady rule still lets people start in every steady walk stretch
//  3. npc.js uses the steady rule; pedGo takes ahead and steady
// Run: node tests/ped-walk-steady.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { signalPhaseState, signalFlash, SIGNAL_FLAG } from '../src/traffic/index.js';

const F = 1 / 30, out = {};
const KINDS = [
  ['4-way with left arrow', SIGNAL_FLAG.LEFT_ARROW | SIGNAL_FLAG.MAJOR_4WAY | SIGNAL_FLAG.PED_LIGHT, 42],
  ['no arrow', SIGNAL_FLAG.MAJOR_4WAY | SIGNAL_FLAG.PED_LIGHT, 42],
  ['diagonal', SIGNAL_FLAG.LEFT_ARROW | SIGNAL_FLAG.DIAGONAL | SIGNAL_FLAG.PED_LIGHT, 55],
];
const OFFS = [0, 0.1, 3.37, 7.9, 13.13, 20.55, 31.71];
let frames = 0, steadyN = 0, raceOne = 0, raceThree = 0;
for (const [name, flags, cyc] of KINDS) {
  for (const off of OFFS) {
    const L = [0, 0, 0, 0, off, 0, flags, 12];
    for (const ax of [0, 1]) {
      // go: as pedGo (ped over .9: green, not the off half of a flash); calm: as pedGo with steady (green and not flashing)
      const go = t => signalPhaseState(L, t, ax, out).ped > 0.9;
      const calm = t => signalPhaseState(L, t, ax, out).ped > 0.9 && !signalFlash();
      const steady = t => calm(t) && calm(t + 0.5);
      const three = t => go(t) && go(t + 0.25) && go(t + 0.5);
      let inCalm = false, started = false, t0 = 0, stretches = 0, withStart = 0;
      for (let k = 0; k < Math.round((3 * cyc) / F); k++) {
        const t = 1000 + k * F;
        frames++;
        if (steady(t)) {
          steadyN++;
          for (let j = 1; j <= 15; j++) assert.ok(go(t + j * F), `${name}, offset ${off}, axis ${ax}: walk light on ${j} frames after a steady start (t ${t.toFixed(3)})`);
        }
        if (go(t) && !go(t + F)) raceOne++;
        if (three(t) && !go(t + F)) raceThree++;
        // steady walk stretches of 1 s or more that start and end inside the run, and whether the rule lets anyone start in them
        const c = calm(t);
        if (c && !inCalm) { inCalm = k > 0; started = false; t0 = t; }
        if (inCalm && steady(t)) started = true;
        if (!c && inCalm) { inCalm = false; if (t - t0 >= 1) { stretches++; if (started) withStart++; } }
      }
      assert.ok(stretches >= 2 && withStart === stretches, `${name}, offset ${off}, axis ${ax}: people can start in every steady walk stretch (${withStart} of ${stretches})`);
    }
  }
}
console.log(`[info] ${frames} frames: steady starts allowed on ${steadyN}; light off one frame after a pass: single look ${raceOne}, 3 looks (now, .25, .5 s) ${raceThree}, steady 0`);
console.log('[PASS] 1. a steady start always has .5 s of walk light left');
assert.ok(raceOne > 0 && raceThree > 0, 'single and 3-look rules can pass on the last green flash (the race the steady rule closes)');
console.log('[PASS] 2. single and 3-look rules race the flash; the steady rule starts people in every steady walk stretch');
const npcSrc = fs.readFileSync(new URL('../public/npc/npc.js', import.meta.url), 'utf8');
const trSrc = fs.readFileSync(new URL('../src/traffic/index.js', import.meta.url), 'utf8');
assert.match(npcSrc, /pedGo\(mx, mz, dx, dz, 0, 1\) && pedGo\(mx, mz, dx, dz, \.5, 1\)/, 'npc.js crossing gate uses the steady rule');
assert.match(trSrc, /const pedGo = \(x, z, dx, dz, ahead = 0, steady = 0\) =>/, 'pedGo takes ahead and steady');
console.log('[PASS] 3. npc.js uses the steady rule; pedGo takes ahead and steady');
console.log('=== PED WALK STEADY TESTS PASSED ===');
