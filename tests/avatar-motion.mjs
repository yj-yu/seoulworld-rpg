// 아바타 절차 모션 시험과 모션 크리틱 (브라우저 없이): 실제 아바타 GLB 뼈대에 Idle 클립을 깔고 덧입힌 자세를 잰다
import fs from 'node:fs';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createMotion, PB, bindAnkles, switchClip, CLIP_V, clipRateOf, stepCitizenMotion, restoreGrip } from '../public/avatar/avatar-motion.js';

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const load = async f => { const b = fs.readFileSync(new URL('../public/avatar-assets/' + f, import.meta.url)); return new Promise((r, j) => new GLTFLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '', r, j)); };

for (const body of ['m', 'f']) {
  const g = await load(`anims-${body}.glb`), model = g.scene, byN = new Map();
  model.traverse(o => o.name && byN.set(o.name, o));
  // 몸이 아무 방향을 봐도 같은 결과여야 하므로 비스듬히 돌려 둔다
  const root = new THREE.Group(), w = new THREE.Group(); root.rotation.y = 2.3; root.add(w); w.add(model);
  const mx = new THREE.AnimationMixer(model), clip = n => mx.clipAction(g.animations.find(a => a.name === n));
  const ac = { idle: clip('Idle'), walk: clip('Walk'), run: clip('Run') };
  const ins = { ac, pb: PB.map(n => byN.get(n)), m: model, w, wy: 0 };
  assert.ok(ins.pb.every(Boolean), body + ': every motion bone exists');
  ins.ankles = bindAnkles(ins.pb);
  const mot = createMotion(THREE, { random: rnd });
  const pq = ins.pb.map(b => b.quaternion.clone());
  const st = { mode: 'walk', onGround: true, vy: 0, yaw: 2.3 };
  const frame = (dt, spd = 0) => {
    ins.pb.forEach((b, i) => b.quaternion.copy(pq[i]));
    restoreGrip(ins);
    const { hold } = mot.step(dt, st, null, spd, false);
    switchClip(ins, hold ? 'idle' : mot.mo.running ? 'run' : mot.mo.moving ? 'walk' : 'idle');
    mx.update(dt); ins.pb.forEach((b, i) => pq[i].copy(b.quaternion)); mot.overlay(ins);
    for (const b of ins.pb) assert.ok(Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w), 'finite rotation ' + b.name);
  };
  const run = (force, s, n = 30, spd = 0) => { mot.force = force; Object.assign(st, s); for (let i = 0; i < n; i++) frame(1 / 60, spd); return mot.critique(ins); };
  const ok = (c, what) => assert.deepEqual(c.issues, [], `${body} ${what}: ${JSON.stringify(c)}`);

  const idle = run(null, { onGround: true, vy: 0 }, 20);
  ok(idle, 'idle'); const sh = idle.shoulder;
  // 1) 점프에서 두 손이 같은 높이, 같은 앞뒤, 서로 반대쪽 (예전에는 한 손만 바깥으로 가고 다른 손은 몸 안으로 들어갔다)
  for (const v of [0, 2]) for (const [ph, vy] of [['takeoff', 6.5], ['apex', .3]]) {
    const c = run('jump:' + v, { onGround: false, vy }, 25);
    assert.ok(c.state.sym, `${body} jump${v} ${ph} is a symmetric pose`); ok(c, `jump${v} ${ph}`);
    const { L, R } = c.hands;
    assert.ok(Math.sign(L[0]) !== Math.sign(R[0]), `${body} jump${v} ${ph}: hands on both sides ${L} ${R}`);
    assert.ok(Math.min(Math.abs(L[0]), Math.abs(R[0])) > sh * .4, `${body} jump${v} ${ph}: no hand tucked into the body ${L} ${R}`);
    assert.ok(Math.abs(L[1] - R[1]) < sh * .4, `${body} jump${v} ${ph}: hands at the same height ${L} ${R}`);
    if (v === 2) assert.ok(L[1] > sh * 1.2 && R[1] > sh * 1.2, `${body} jump2: both hands up`);
    if (v === 0 && ph === 'takeoff') assert.ok(L[2] > sh * .6 && R[2] > sh * .6, `${body} jump0: arms swing forward`);
  }
  // 2) 달리며 뛰기: 앞발이 번갈아 바뀌고, 팔은 다리와 엇갈린다
  run(null, { onGround: true, vy: 0 }, 10, 7);
  let c = run(null, { onGround: false, vy: 6 }, 10, 7); const l0 = mot.mo.lead; assert.equal(mot.mo.jv, 1, 'running jump is a stride jump'); ok(c, 'stride jump');
  const fwdArm = mot.mo.lead === 0 ? c.hands.R : c.hands.L, backArm = mot.mo.lead === 0 ? c.hands.L : c.hands.R;
  assert.ok(fwdArm[2] > backArm[2] + sh * .4, `${body} stride: arm opposite the lead leg swings forward`);
  run(null, { onGround: true, vy: -6 }, 30, 0); run(null, { onGround: false, vy: 6 }, 5, 7);
  assert.notEqual(mot.mo.lead, l0, 'lead leg alternates'); run(null, { onGround: true, vy: 0 }, 40);
  // 3) 낙하, 착지, 앉기: 손이 몸통,머리에 파고들지 않는다
  for (const [f, s] of [['fall', { onGround: false, vy: -8 }], ['land', { onGround: true, vy: 0 }], ['sit', { onGround: true, vy: 0 }]]) {
    for (let k = 0; k < 4; k++) ok(run(f, s, 9), f);
    run(null, { onGround: true, vy: 0 }, 40);
  }
  // 4) 잔동작마다 처음부터 끝까지 크리틱 통과, 그리고 동작이 뜻한 대로
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const k of mot.fidgets) {
    run(null, { onGround: true, vy: 0 }, 60); mot.mo.fid = null;
    for (let i = 0; i < 10; i++) {
      c = run('fidget:' + k, { onGround: true, vy: 0 }, 12); ok(c, 'fidget ' + k + ' t' + i);
      if (i === 5) {
        const { L, R } = c.hands;
        if (k === 'stretch') assert.ok(L[1] > sh * 1.8 && R[1] > sh * 1.8, `${body} stretch: both hands high ${L} ${R}`);
        if (k === 'scratch') assert.ok(R[1] > sh * 1.1, `${body} scratch: right hand up at the head ${R}`);
        if (k === 'watch') assert.ok(L[2] > sh * .5 && L[1] > -sh * .3, `${body} watch: left wrist held up in front ${L}`);
        if (k === 'rub') assert.ok(near(L, R) < sh * .5 && L[2] > sh * .45, `${body} rub: hands together in front ${L} ${R}`);
      }
    }
  }
  // 5) 그냥 서 있으면 스스로 잔동작을 고르고, 같은 동작을 연달아 하지 않고, 걸으면 바로 멈춘다
  mot.force = null; mot.mo.fid = null; const seen = []; let last = null;
  for (let i = 0; i < 60 * 70; i++) { frame(1 / 60, 0); const k = mot.mo.fid?.k || null; if (k && k !== last) seen.push(k); last = k; }
  assert.ok(new Set(seen).size >= 4, `${body}: idle shows varied fidgets ${seen}`);
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1], 'no immediate repeat');
  for (let i = 0; i < 30; i++) frame(1 / 60, 1.4);
  assert.equal(mot.mo.fid, null, 'walking cancels a fidget');
  const before = ac.walk.time / ac.walk.getClip().duration;
  frame(0, 6);
  assert.ok(Math.abs(ac.run.time / ac.run.getClip().duration - (before + .4) % 1) < 1e-6);
  const foot = new THREE.Vector3(), ankle = new THREE.Vector3();
  for (const hz of [30, 60, 120]) for (let i = 0; i < hz * 4; i++) {
    frame(1 / hz, i < hz ? 6 : i < hz * 2 ? 2.7 : i < hz * 3 ? 1.4 : 0);
    if (i === hz + 1) assert.equal(ins.cl, 'run', 'no clip chatter near threshold');
    if (i === hz * 2 + 1) assert.equal(ins.cl, 'walk');
    for (let k = 0; k < 2; k++) {
      ins.pb[10 + k].getWorldPosition(foot);
      ins.pb[6 + k].localToWorld(ankle.copy(ins.ankles[k]));
      assert.ok(foot.distanceTo(ankle) < 1e-5, 'ankle stays connected through crossfade');
    }
  }
  // Exercise the real close-citizen path at street coordinates, including
  // the phone's alignment with the hand, screen movement, and interruption.
  Object.assign(ins, { mx, p: { body }, sh: [], sc0: 1 });
  w.position.set(2341, 28, -1081);
  const a = { gesture: 'phone', yaw: 2.3, gaitMode: 0 };
  const step = frames => {
    for (let j = 0; j < frames; j++) stepCitizenMotion(THREE, ins, 1 / 60, 0, undefined, a);
  };
  step(75);
  const phone = ins.phone, v = new THREE.Vector3();
  assert.ok(phone.visible && phone.parent === w && phone.userData.scroll === 0);
  const local = bone => phone.worldToLocal(bone.getWorldPosition(v)).clone();
  const tip = byN.get('Index3R'), start = local(tip);
  const head = local(ins.pb[9]);
  assert.ok(head.length() > .22 && head.length() < .5, 'screen at reading distance');
  assert.ok(head.z < 0 && local(ins.pb[12]).length() < .13, 'screen faces reader and sits in reach');
  const y0 = phone.geometry.attributes.position.getY(phone.userData.rows + 18);
  step(31);
  assert.ok(local(tip).y > start.y + .025, 'index scrolls up');
  step(115);
  assert.equal(phone.userData.scroll, 2);
  assert.ok(phone.geometry.attributes.position.getY(phone.userData.rows + 18) > y0 + .04, 'screen follows swipes');
  step(120);
  assert.equal(phone.visible, false, 'phone put away after one look');
  a.gesture = 'none'; step(3); a.gesture = 'phone'; step(50);
  assert.ok(phone === ins.phone && phone.visible, 'reuse the phone');
  a.gesture = 'none'; step(35);
  assert.ok(!phone.visible && !ins.citizenMotion.mo.fid, 'interrupt for conversation or crossing');
  console.log(`avatar-motion ${body}: ok (${new Set(seen).size} kinds of fidget in 70 s: ${[...new Set(seen)].join(", ")})`);
}

// 6) 발 미끄러짐 크리틱: 클립의 제 속도를 다시 재서 CLIP_V와 맞는지, 플레이어 걷기 1.4, 달리기 5 m/s에서 재생 속도를 곱한 발 속도가 실제 속도와 5% 안인지
for (const body of ['m', 'f']) {
  const g = await load(`anims-${body}.glb`), model = g.scene; model.updateMatrixWorld(true);
  const hv = new THREE.Vector3(); model.getObjectByName('Head').getWorldPosition(hv); const sc = (body === 'f' ? 1.61 : 1.74) * .87 / hv.y;
  ['Walk', 'Run'].forEach((name, run) => {
    const cl = g.animations.find(a => a.name === name), mx = new THREE.AnimationMixer(model); mx.clipAction(cl).play();
    const N = 240, dt = cl.duration / N, S = [];
    for (const fn of ['FootL', 'FootR']) {
      const f = model.getObjectByName(fn), P = [];
      for (let i = 0; i <= N; i++) { mx.setTime(i * dt); model.updateMatrixWorld(true); const v = new THREE.Vector3(); f.getWorldPosition(v); P.push(v.multiplyScalar(sc)); }
      const lo = Math.min(...P.map(p => p.y)); for (let i = 0; i < N; i++) if (P[i].y < lo + .015 && P[i + 1].y < lo + .015) S.push(-(P[i + 1].z - P[i].z) / dt);
    }
    S.sort((a, b) => a - b); const v = S[S.length >> 1];
    assert.ok(Math.abs(v / CLIP_V[body][run] - 1) < .05, `${body} ${name} natural speed ${v.toFixed(2)} vs CLIP_V ${CLIP_V[body][run]}`);
    const spd = run ? 5 : 1.4, foot = v * clipRateOf(body, spd, run);
    assert.ok(Math.abs(foot / spd - 1) < .05, `${body} ${name}: feet ${foot.toFixed(2)} m/s at body ${spd} m/s (sliding)`);
  });
}
console.log('avatar-motion foot slip: walk 1.4 and run 5 m/s within 5%');
