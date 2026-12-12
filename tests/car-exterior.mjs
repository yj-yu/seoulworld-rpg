// Exercise all production passenger car meshes. No renderer, additional draw groups or network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { finishCar, fleetBrake } from '../src/fleet/exterior.js';
import { loadFleetPack, loadTrafficPack, parkedGeometry, create } from '../src/fleet/models.js';
import { parseGlbGeometries } from '../src/glb-lite.js';
import { setFleetSpecs } from '../src/fleet/specs.js';
import { minifyGLSLInCode, minifyGLSL } from '../scripts/vite-glsl-minify.mjs';

const read = p => fs.readFileSync(new URL('../public/' + p, import.meta.url));
globalThis.fetch = async url => new Response(read(url.replace('fleet-core', 'fleet-pack')));
setFleetSpecs(JSON.parse(read('data/world-static.json')).fleetSpecs);
const pack = await loadFleetPack('models/fleet-pack.fmb');
await loadTrafficPack('models/traffic-pack.fmb');

const check = (geos, id) => {
  const counts = [0, 0, 0, 0, 0];
  for (const g of geos) {
    const { position: p, aCoat: k } = g.attributes;
    assert.equal(k.count, p.count);
    assert.equal(k.array.byteLength, p.count);
    for (let i = 0; i < k.count; i++) {
      const part = k.getX(i);
      counts[part]++;
      if (part === 3) assert.ok(p.getZ(i) > 1.4, id + ' front LEDs');
      if (part === 4) assert.ok(p.getZ(i) < -1.4, id + ' rear LEDs');
    }
  }
  assert.ok(counts.every(n => n > 0), id + ' surfaces ' + counts);
};
const ids = ['sedan_c', 'sedan_l', 'sedan_mid', 'roadster', 'roadster_open', 'suv_c', 'suv_mid', 'suv_ev', 'pickup_ev', 'kcar_box', 'cab_2s'];
for (const id of ids) {
  const root = create(id), geos = [];
  assert.equal(root.children.length, pack.models[id].c.length, 'no extra draws');
  root.traverse(o => {
    if (!o.geometry?.attributes.aCoat) return;
    assert.equal(o.material.defines.CAR_FINISH, 1);
    geos.push(o.geometry);
  });
  check(geos, id);
}
const mat = () => new THREE.MeshStandardMaterial({ vertexColors: true });
for (const [key, id, finish] of JSON.parse(read('data/traffic-meta.json')).agentSpec) {
  if (!['sedan', 'taxi', 'hatch', 'sedan_l', 'suv', 'suv_mid', 'kcar_box', 'ev'].includes(key)) continue;
  const g = parkedGeometry(id, finish).clone();
  finishCar(mat(), g, 'traffic-' + key);
  check([g], key);
}
for (const suffix of ['', '-2']) {
  const buf = await (await fetch('models/seoul-traffic' + suffix + '.glb')).arrayBuffer();
  for (const [key, g] of Object.entries(parseGlbGeometries(buf))) {
    const m = mat();
    finishCar(m, g, 'traffic-' + key);
    if (['bus', 'police', 'firetruck', 'truck'].includes(key)) assert.ok(!g.attributes.aCoat, 'non-car unchanged');
    else check([g], 'GLB ' + key);
  }
}

// The production plugin trims GLSL literals, including trailing newlines. Keep directives on their own lines.
const src = fs.readFileSync(new URL('../src/fleet/exterior.js', import.meta.url), 'utf8');
const code = (minifyGLSLInCode(src) || src).replace("'../three-ns.js'", JSON.stringify(new URL('../src/three-ns.js', import.meta.url).href));
const built = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const g = create('sedan_c').getObjectByName('body').geometry;
for (const part of [null, { n: 'body' }]) {
  const m = built.finishCar(mat(), g, 'sedan_c', part), sh = { uniforms: {} };
  for (const key of ['vertexShader', 'fragmentShader']) sh[key] = minifyGLSL(THREE.ShaderLib.standard[key], false);
  m.onBeforeCompile(sh);
  for (const text of [sh.vertexShader, sh.fragmentShader]) {
    assert.doesNotMatch(text, /\S[ \t]*#/, 'preprocessor newline');
    assert.match(text, /flat varying float vCoat;/);
  }
  assert.equal(sh.uniforms.fleetBrake === built.fleetBrake, !!part, 'player braking does not light parked cars');
}
assert.equal(fleetBrake.value, 0);
console.log('[PASS] car exterior, fleet, traffic, GLBs, minified shaders');
