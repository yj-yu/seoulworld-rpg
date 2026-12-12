// Fragment hook costs are source-level bounds, not counts of machine instructions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const sh = JSON.parse(readFileSync(new URL('../public/data/streamer-shaders.json', import.meta.url)));
const src = ['wall', 'px', 'hlod', 'road'].map(k => JSON.stringify(sh[k])).join('\n');
const count = re => src.match(re)?.length || 0;
assert.ok(count(/\btexture(?:Grad|Lod)?\(/g) <= 8);
assert.ok(count(/\b(?:pow|exp)\(/g) <= 3);
assert.ok(count(/\bfwidth\(/g) <= 11);

const mix = (a, b, f) => a + (b - a) * f;
const clamp = x => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fract = x => x - Math.floor(x);
const mean = values => values.reduce((a, v) => a + v, 0) / values.length;
const sample = f => Array.from({ length: 1024 }, (_, i) => f((i + .5) / 1024));
const variance = values => { const m = mean(values); return mean(values.map(x => (x - m) ** 2)); };

// On a vertical pane the reflected upward component equals minus the eye vector's y.
for (const [hook, eye] of [['wall', 'wEye'], ['px', 'gEye']]) {
  assert.ok(sh[hook][1][1].includes('(.62+.56*S(-.16,.4,-' + eye + '.y))'));
}
assert.ok(sh.px[4][1].includes('pmd*(.78-fr*.5)'), 'keep a glass layer on near interiors');
assert.ok(sh.hlod[1].includes('mix(.3808,hG,hA)') && sh.hlod[1].includes('(hR-.5)*hA'));
assert.ok(Math.abs(.68 * .56 - .3808) < 1e-6, 'resolved and averaged window area match');
assert.ok(sh.wall[2][1].includes('.58,wLod)') && sh.wall[4][1].includes('.65*(1.-wLod)'));

// Integrate an entire marking period at different pixel footprints. Distant dashes
// should converge to the paint fraction without changing average brightness.
const road = sh.road[1][1], helpers = sh.road[0][1];
assert.ok(road.includes('rdDash(al,pt,du,rdAz)') && helpers.includes('du,S(.32,1.,f)'));
assert.ok(helpers.includes('if(fw<.5)') && helpers.includes('if(fw<.12)'));
for (const duty of [.375, .45]) {
  let prev = 1;
  for (const f of [.001, .1, .3, .6, 1, 2]) {
    const a = Math.max(.002, Math.min(.18, f * .5));
    const pixels = sample(u => {
      const d = Math.abs(fract(u - .5 * duty + .5) - .5);
      return mix(1 - smooth(.5 * duty - a, .5 * duty + a, d), duty, smooth(.32, 1, f));
    });
    assert.ok(Math.abs(mean(pixels) - duty) < 1e-4);
    const v = variance(pixels);
    assert.ok(v <= prev + 1e-6);
    prev = v;
  }
  assert.ok(prev < 1e-8);
}

// Match the former pair of Gaussian wheel tracks without pow on negative inputs.
assert.ok(road.includes('track*track*track,.54,S(.22,.82,rdAx)'));
const tracks = sample(u => Math.max(0, 1 - ((Math.abs(u - .5) - .23) * 3.38) ** 2) ** 3);
const original = sample(u => [.27, .73].reduce((s, v) => s + Math.exp(-(((u - v) * 6.5) ** 2)), 0));
assert.ok(Math.abs(mean(tracks) - mean(original)) < .01);
assert.ok(Math.abs(mean(tracks) - .54) < .01);
assert.ok(tracks[276] > .99 && tracks[747] > .99 && tracks[512] < .1);
console.log('[PASS] city materials, window LOD, paint coverage, wheel tracks and shader budget');
