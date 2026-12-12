import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { skyLock } from '../src/environment.js';

const presets = JSON.parse(readFileSync('public/data/world-static.json')).todPresets;
let index = 0, state = 'offline', draws = 0;
function draw(i) { draws++; index = i; return presets[i]; }
const sky = skyLock(presets, () => index, draw, () => state === 'offline');
assert.equal(sky.pinnedTod, '');
for (const { id } of presets) {
  sky.pinTod(id);
  assert.equal(sky.pinnedTod, id);
  assert.equal(presets[index].id, id);
}
sky.pinTod('');
assert.equal(index, 0);
sky.pinTod('night');
const count = draws;
for (let i = 0; i < 300; i++) assert.equal(sky.applyTod(i % 4, true).id, 'night');
assert.equal(sky.applyTod(0).id, 'night');
assert.equal(draws, count, 'ignore automatic updates without rebaking the sky');
sky.pinTod('');
assert.equal(index, 3, 'restore latest automatic update');
sky.pinTod('sunset');
draw(2); // T key or map clock
assert.equal(sky.pinnedTod, 'night');
state = 'connecting';
sky.pinTod('');
assert.equal(index, 3);
for (state of ['connecting', 'online']) {
  sky.pinTod('night');
  assert.equal(sky.pinnedTod, '');
  assert.equal(sky.applyTod(1).id, 'sunset');
}
const html = readFileSync('index.html', 'utf8');
assert.deepEqual([...html.matchAll(/data-sky="(\w*)"/g)].map(m => m[1]).sort(), ['', ...presets.map(p => p.id)].sort());
assert.match(readFileSync('public/npc/npc-ui.js', 'utf8'), /env\.applyTod\(ti, true\)/);
assert.match(readFileSync('public/twin/twin.js', 'utf8'), /env\.applyTod\(want, true\)/);
console.log('[PASS] Solo sky presets, deferred sync, manual cycle, online guard');
