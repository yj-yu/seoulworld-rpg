// Replay the menu's 2 second samples without needing a GPU.
import assert from 'node:assert/strict';
import { adaptiveDpr } from '../src/environment.js';

function rig(initial) {
  let ratio = initial;
  const changes = [];
  const control = adaptiveDpr({
    getPixelRatio: () => ratio,
    setPixelRatio(value) { changes.push(ratio = value); },
  });
  return { ...control, changes, get ratio() { return ratio; } };
}

for (const start of [1, 1.15, 1.5, 2]) {
  const r = rig(start);
  for (const f of [22, 27, 20, 0, 17, undefined, 25, 26]) assert.equal(r.sample(f), false);
  assert.deepEqual(r.changes, []);
  assert.equal(r.sample(24), false);
  assert.equal(r.sample(25), false);
  assert.equal(r.ratio, start * .85);
  const pixels = d => Math.floor(1920 * d) * Math.floor(1080 * d);
  assert.ok(pixels(r.ratio) <= pixels(start) * .725);
  for (const f of [42, 60, 42, 60, 41, 60, 60, 60, 60, 0, 60, 60, 60, 60]) r.sample(f);
  assert.equal(r.changes.length, 1, 'short recovery or background time does not trigger a resize');
  r.sample(42);
  assert.equal(r.ratio, start);
  for (let n = 0; n < 60; n++) r.sample(60);
  assert.equal(r.changes.length, 2);
}

const r = rig(1);
r.sample(20); r.sample(20);
assert.equal(r.sample(19), false);
assert.equal(r.sample(19), true, 'persistent load still permits lowering preset');
r.set(1, true);
assert.deepEqual(r.changes, [.85], 'preset fallback cannot increase resolution under load');
for (let n = 0; n < 5; n++) r.sample(50);
assert.equal(r.ratio, 1);
r.sample(21); r.sample(21);
r.set(1.15);
for (let n = 0; n < 6; n++) r.sample(60);
assert.equal(r.ratio, 1.15, 'manual choice cancels pending restoration');

for (const start of [.72, .85, .9]) {
  const low = rig(start);
  for (let i = 0; i < 120; i++) low.sample(12);
  assert.equal(low.ratio, Math.min(start, .85));
  assert.ok(low.changes.length <= 1);
}
console.log('ok: stable DPR, burst filtering, overload, restoration, preset and low-resolution limits');

// Run the actual menu callback. No frame statistics or sorted percentile buffers are needed.
const el = { addEventListener() {}, classList: { toggle() {} }, style: { setProperty() {} } };
let poll, onNetworkChange;
const network = {}, sky = { querySelectorAll: () => [] };
Object.assign(globalThis, {
  document: { body: el, getElementById: id => id === 'net-btn' ? network : id === 'ui-sky' ? sky : el },
  window: { __fps: 20 },
  MutationObserver: class {
    constructor(callback) { this.callback = callback; }
    observe(target, options) { if (target === network && options.childList) onNetworkChange = this.callback; }
  },
  addEventListener() {}, setInterval(fn, ms) { if (ms === 2000) poll ??= fn; },
});
const { createUi } = await import('../public/ui/menu.js');
const gpu = rig(1.5), st = {}, presets = [];
const env = {
  sampleFps: gpu.sample, quality: 'high',
  get perf() { throw Error('unexpected percentile sort'); },
  setQuality(q, automatic) { assert.equal(automatic, true); presets.push(q); gpu.set(1.15, automatic); },
};
const ui = createUi({ env, st, toast() {} });
for (const [obj, key, value] of [[document, 'hidden', true], [ui.settings, 'q', 'high'], [st, 'fpsCap', 30]]) {
  poll(); obj[key] = value; poll(); poll(); obj[key] = 0;
}
assert.deepEqual(gpu.changes, []);
poll(); poll();
assert.deepEqual(gpu.changes, [1.5 * .85]);
assert.deepEqual(presets, []);
poll(); poll();
assert.deepEqual(presets, ['med']);
console.log('ok: automatic mode only, no extra statistics sampling');

// Joining a room must clear the solo override without changing the DPR or quality preset.
let state = 'connecting';
window.__game = { online: { status: () => ({ state }) } };
env.pinnedTod = 'night';
env.pinTod = id => { env.pinnedTod = id; };
onNetworkChange();
assert.equal(sky.hidden, true);
assert.equal(env.pinnedTod, '');
state = 'offline';
onNetworkChange();
assert.equal(sky.hidden, false);
assert.equal(env.pinnedTod, '');
assert.deepEqual(presets, ['med']);
assert.deepEqual(gpu.changes, [1.5 * .85, 1.15]);
console.log('ok: network transitions release the sky override and preserve display quality');
