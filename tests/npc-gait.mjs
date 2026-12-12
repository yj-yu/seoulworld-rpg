import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { idleCue, stepGait, writeFade, blendPoses } from '../public/npc/gait.js';
import { getArchetypeCadence } from '../public/npc/core.js';
import { PB, bindAnkles, stepCitizenMotion } from '../public/avatar/avatar-motion.js';
import { create } from '../public/npc/npc-geo.js';

const tpl = JSON.parse(fs.readFileSync('public/data/npc/templates.json'));
const previous = new THREE.InstancedBufferAttribute(new Float32Array(3), 3);
for (const [index, arch] of tpl.ar.entries()) for (const hz of [30, 60, 120]) {
  const a = { p: .25, arch, hs: 1.07, wf: .95 }, dt = 1 / hz;
  const stride = getArchetypeCadence(arch).strideLen * a.hs * a.wf;
  for (let i = 0; i < hz; i++) stepGait(a, stride * dt, dt, true);
  assert.ok(Math.abs(a.p - .25) < 1e-6);
  assert.equal(a.gaitMode, 1);
  stepGait(a, 3 * dt, dt, true);
  assert.equal(a.gaitMode, 2);
  stepGait(a, 2.4 * dt, dt, true);
  assert.equal(a.gaitMode, 2, 'no chatter around the walk/run threshold');
  const foot = a.p;
  for (const mode of [-3, -2, -1, 0]) {
    let last = 1;
    for (let i = 0; i < hz; i++) {
      stepGait(a, 0, dt, false, mode);
      assert.equal(a.p, foot, 'idle poses keep support leg phase');
      assert.equal(a.gaitSpeed, 0);
      writeFade(a, previous, 0, index);
      const weight = previous.getZ(0);
      assert.ok(weight <= last && weight >= 0);
      if (!i) assert.ok(weight > .8 && weight < 1);
      if (weight) for (const row of [previous.getX(0), previous.getY(0)]) {
        assert.ok(row >= index * 48 && row < (index + 1) * 48, 'never sample another skeleton');
      }
      last = weight;
    }
    assert.equal(last, 0);
  }
}
const sh = { vertexShader: THREE.ShaderLib.standard.vertexShader };
for (const [key, value] of tpl.ui.gl.slice(0, 4)) sh.vertexShader = sh.vertexShader.replace(key, value);
const geo = create(THREE);
blendPoses(sh); geo.blink(sh); geo.look(sh);
const shader = sh.vertexShader;
assert.match(shader, /attribute vec3 aFade;/);
assert.ok(shader.indexOf('if(aFade.z>0.') > shader.indexOf('bM(_b0,_y0'));
assert.ok(shader.indexOf('if(aFade.z>0.') < shader.indexOf('float _hq='));
assert.ok(shader.includes('float _pq=') && shader.includes('if(uv.y>5.)'));

for (const body of ['m', 'f']) {
  const buf = fs.readFileSync('public/avatar-assets/anims-' + body + '.glb');
  const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), '');
  const w = new THREE.Group(), m = gltf.scene, mx = new THREE.AnimationMixer(m);
  w.add(m); w.position.set(1320, 15, -211); w.rotation.y = 1.7;
  const pos = w.position.clone(), rot = w.quaternion.clone();
  const ac = Object.fromEntries(gltf.animations.map(c => [c.name.toLowerCase(), mx.clipAction(c)]));
  const pb = PB.map(name => m.getObjectByName(name));
  const ins = { m, w, mx, ac, pb, ankles: bindAnkles(pb), p: { body }, sh: [], sc0: 1 };
  const foot = new THREE.Vector3(), ankle = new THREE.Vector3();
  for (const [key, gaitMode, speed] of [['idle', 0, 0], ['walk', 1, 1.35], ['run', 2, 3.4], ['wave', -3, 0]]) {
    const agent = { hdY: .62, pq: .82, yaw: 1.7, gaitMode };
    for (let i = 0; i < 45; i++) {
      stepCitizenMotion(THREE, ins, 1 / 60, speed, key === 'wave' ? key : undefined, agent);
      assert.equal(ins.cl, key);
      assert.ok(w.position.equals(pos) && w.quaternion.equals(rot), 'preserve street transform');
      for (let k = 0; k < 2; k++) {
        pb[10 + k].getWorldPosition(foot);
        pb[6 + k].localToWorld(ankle.copy(ins.ankles[k]));
        assert.ok(foot.distanceTo(ankle) < 1e-5, 'feet stay connected through a fade');
      }
    }
  }
}
console.log('npc-gait ok: 9 crowd rigs at 30/60/120 Hz, both close avatar rigs');

for (const hz of [30, 60, 120]) {
  const a = { hs0: 413, wt: 8, ph: true, npc: { age: 35 } };
  const cue = (busy = false) => a.gesture = idleCue(a, 1 / hz, busy, false, 13);
  for (let i = 0; i < hz * 5; i++) assert.equal(cue(), 'phone');
  for (let i = 0; i < hz; i++) cue();
  assert.equal(a.gesture, 'none');
  assert.equal(a.wt, 8);
  cue(true);
  assert.notEqual(cue(), 'phone');
  a.xg = 1;
  assert.equal(cue(), 'none');
}
const rest = (data, wet = false) => idleCue({ wt: 7, hs0: 1, ...data }, .02, false, wet, 13);
assert.equal(rest({ ph: true, wt: 1 }), 'none');
assert.equal(rest({ activity: 'park_leisure' }), 'shade');
assert.equal(rest({ activity: 'commute_transit' }), 'watch');
assert.notEqual(rest({ ph: true }, true), 'phone');
assert.notEqual(rest({ ph: true, npc: { age: 8 } }), 'phone');
assert.equal(rest({ sit: true }), 'none');
const arrivals = new Set();
for (let i = 0; i < 32; i++) {
  const a = { hs0: i, wt: 1e9, ph: true };
  assert.equal(idleCue(a, .01, false, false, 13), 'none');
  arrivals.add(a.restIn);
}
assert.ok(arrivals.size > 15);
console.log('[PASS] staggered rest cues, interruptions, weather, daylight and age');
