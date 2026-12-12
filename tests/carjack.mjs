// 번들 밖 carjack 모듈 계약: 사양에 크기가 빠진 차, 교통 차, 길거리 물체와 부딪혀도 플레이어 위치가 유한해야 한다(NaN이면 화면이 검게 됨).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../src/three-ns.js';
import { Raycaster } from 'three';

const listeners = {};
const el = () => ({ style: {}, classList: { contains: () => false }, append() {}, appendChild() {}, blur() {}, set textContent(v) {}, get textContent() { return ''; } });
globalThis.document = { createElement: el, body: el(), activeElement: null, baseURI: 'http://x/', head: el() };
globalThis.addEventListener = (k, f) => { (listeners[k] ||= []).push(f); };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.fetch = () => Promise.reject(new Error('offline'));
const scene = new THREE.Scene();
const agent = { active: true, edge: {}, model: 'avante', len: 4.7, wid: 1.85, isBus: false, motion: new Float64Array(14) };
agent.motion.set([0, 0, 0, 0, 3, 0, 0, 1, 0, Math.PI / 2], 0);
const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.1, 9).translate(0, 4.5, 0), new THREE.MeshBasicMaterial(), 1);
pole.name = 'streetlights'; pole.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-2, 0, 0)); scene.add(pole);
// 로딩 전 대체 객체처럼 currentSpec에 길이,폭이 없다
const fleet = { currentSpec: { kind: 'car' }, currentId: 'avante', specs: {}, root: new THREE.Group() };
globalThis.window = { __game: { traffic: { agents: [agent] }, fleet, scene, manifest: { origin: { lat: 37.5, lon: 127, kx: 88000, kz: 111000 } } } };
const st = { mode: 'walk', pos: new THREE.Vector3(0.5, 0, 0), vy: 0, yaw: 0, onGround: true, camYaw: 0, camPitch: 0.3, car: { pos: new THREE.Vector3(0.3, 0, 0.2), yaw: 0, speed: 0 } };
const person = new THREE.Group();
const src = fs.readFileSync('public/carjack/carjack.js', 'utf8');
assert.ok(!/^import /m.test(src), 'carjack.js must not import bundled modules');
const { createCarjack } = await import('../public/carjack/carjack.js');
const camera = new THREE.PerspectiveCamera(65, 16 / 9, .3, 24000);
const cj = createCarjack({ THREE, st, keys: new Set(), camera, velVec: new THREE.Vector3(), toast() {}, getPerson: () => person, setMode: m => { st.mode = m; }, surfaceAt: () => 0, coll: { push: () => null } });
for (let i = 0; i < 120; i++) { cj.update(1 / 60); st.pos.x += 0.05; st.onWalk(person, true); }
assert.ok([st.pos.x, st.pos.y, st.pos.z, st.car.pos.x, st.car.pos.z].every(Number.isFinite), 'player/car position must stay finite');
// 정면으로 걸어 들어가도 교통 차 안으로 들어가지 않는다 (차 폭 절반 + 반지름)
st.pos.set(3, 0, -3);
for (let i = 0; i < 60; i++) { st.pos.z += 0.1; st.onWalk(person, true); }
assert.ok(Math.abs(st.pos.z) >= 0.92 + 0.35 || Math.abs(st.pos.x - 3) >= 2.3, `walked into a car: ${st.pos.toArray()}`);
// NaN이 들어와도 마지막 정상 위치로 되돌린다
st.pos.x = NaN; st.onWalk(person, false);
assert.ok(Number.isFinite(st.pos.x), 'NaN guard must restore position');
assert.ok(cj.obstacles.length >= 1, 'streetlight obstacle indexed');
console.log(`[PASS] carjack: finite positions with spec-less car, car blocks walking, NaN guard, ${cj.obstacles.length} prop obstacles`);


// Load actual seat coordinates. Each change of exterior also simulates the
// asynchronous replacement of a placeholder during first-person driving.
const pack = fs.readFileSync('public/models/fleet-pack.fmb');
const models = JSON.parse(pack.toString('utf8', 8, 8 + pack.readUInt32LE(4))).models;
const { fleetSpecs } = JSON.parse(fs.readFileSync('public/data/world-static.json'));
const dt = 1 / 60, v = new THREE.Vector3(), root = fleet.root;
st.mode = 'drive'; st.camYaw = 1.8; st.camPitch = 1.1;
root.position.set(123, 12, 345);
const step = () => { cj.update(dt); root.updateMatrixWorld(true); camera.updateMatrixWorld(true); };
const localDirection = () => camera.getWorldDirection(v).applyQuaternion(root.quaternion.clone().invert());
cj.setFp(true); step();
assert.ok(camera.position.toArray().every(Number.isFinite), 'no spec or model yet');
let old = null, count = 0;
for (const [id, , length, width, height, , , kind] of fleetSpecs) {
  if (kind !== 'car' && kind !== 'bus') continue;
  const model = new THREE.Group();
  model.userData = models[id].u;
  if (old) root.remove(old);
  root.add(model);
  fleet.currentSpec = { kind, length, width, height }; fleet.currentId = id;
  st.car.yaw += .8;
  root.rotation.set(.13, st.car.yaw, -.05, 'YXZ');
  step();
  if (old) assert.ok(old.visible, 'released the previous exterior');
  old = model;
  const cabin = root.getObjectByName('driver-cabin');
  assert.ok(cabin.visible && !model.visible);
  assert.equal(root.children.filter(c => c.name === 'driver-cabin').length, 1);
  const seat = model.userData.seats[0], eye = root.worldToLocal(camera.position.clone());
  assert.ok(eye.x < 0 && Math.abs(eye.x + Math.abs(seat[0])) < 1e-6 && Math.abs(eye.z + seat[2]) < 1e-6);
  assert.ok(eye.y > seat[1] && eye.y < height);
  assert.ok(localDirection().z < -.995, 'looks down the road on a sloping turn');
  const ray = new Raycaster();
  for (const x of [-.28, 0, .28]) {
    ray.setFromCamera({ x, y: 0 }, camera);
    assert.equal(ray.intersectObject(cabin, true).length, 0, id + ' clear view');
  }
  const panel = cabin.getObjectByName('instrument-panel');
  // 중앙점만 검사하면 림이 숫자 상단이나 기어 표시를 가려도 통과한다.
  const { width: w, height: h } = panel.geometry.parameters;
  for (const steer of [0, -.5, .5, 1]) {
    st.car.steer = steer; step();
    for (const u of [.1, .3, .5, .7, .9]) for (const t of [.12, .25, .5, .75, .88]) {
      const ndc = panel.localToWorld(v.set((u - .5) * w, (.5 - t) * h, 0)).project(camera);
      const label = [id, steer, u, t].join('/');
      assert.ok(Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1, label + ' in view');
      ray.setFromCamera(ndc, camera);
      assert.equal(ray.intersectObject(cabin, true)[0]?.object.name, panel.name, label + ' readable panel');
    }
  }
  st.car.steer = 0;
  count++;
}
st.lastMouse = performance.now(); st.camYaw += .6; step();
assert.ok(localDirection().x < -.5, 'manual shoulder check');
st.lastMouse = -2000;
for (let i = 0; i < 80; i++) { st.car.yaw += .015; root.rotation.y = st.car.yaw; step(); }
assert.ok(Math.abs(localDirection().x) < .005, 'returns to road as vehicle turns');
fleet.currentSpec = { kind: 'moto' }; step();
assert.ok(old.visible && !root.getObjectByName('driver-cabin').visible);
fleet.currentSpec = { kind: 'car' }; step();
cj.setFp(false);
assert.ok(old.visible && !root.getObjectByName('driver-cabin').visible);
cj.setFp(true); step(); st.mode = 'walk'; step();
assert.ok(old.visible && !root.getObjectByName('driver-cabin').visible);
console.log('[PASS] driver view, steering and view transitions for', count, 'road vehicles');
