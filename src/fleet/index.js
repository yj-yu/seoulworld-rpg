// 통합 차량, 항공 플릿 & 낙하산 매니저
import * as THREE from '../three-ns.js';
import { FleetSpecs, FLEET_ORDER, setFleetSpecs } from './specs.js';
import { wheelRig } from './wheels.js';
import { steerRoad } from './handling.js';
import { fleetBrake } from './exterior.js';
import * as FleetModels from './models.js';
import { createPlane, createHeli, createParachute, updateAircraft } from './aircraft.js';
import { disposeObject3D } from '../zero-hitch.js';
import { createCarDamage } from './damage.js';
import { getSh, axes, fmt } from '../streamer.js';

export { FleetSpecs, FLEET_ORDER, setFleetSpecs };
export { loadFleetPack, loadFleetFull } from './models.js';

const { sin, cos, abs, min, max, atan2, pow, floor, PI } = Math, { clamp } = THREE.MathUtils, D = document;

export function createFleetManager({ scene, st, coll, heightAt, surfaceAt, clampWorld, onToast, onModeChange }) {
  const sAt = surfaceAt || heightAt, UI = getSh()?.ui || {}, FT = UI.fltT || [], FC = UI.fltC;
  const root = Object.assign(new THREE.Group(), { name: FC[20] });
  scene.add(root);
  let currentId = FC[4], activeModel = null, sirenOn = false, sirenPhase = 0, paraMesh = null, paraOpen = false, garageOpen = false;
  const damage = createCarDamage({ scene, st, onToast, onWreck: () => onModeChange?.('wreck') });
  damage.onRepair = () => selectVehicle(currentId, true);
  st.car.onHit = (imp, nx, nz) => { if (!isAir(currentId)) damage.hit(imp, nx, nz); };
  const isAir = id => { const k = FleetSpecs[id]?.kind; return k === 'plane' || k === 'heli'; };
  // 전조등 (2026-12-10): 차 앞 좌우 대칭 두 렌즈 발광 + 도로 앞쪽에 가산 혼합 빛 웅덩이(조명 개수를 늘리지 않아 셰이더 재컴파일,추가 광원 비용 없음).
  const LAMP_N = { night: 1, sunset: .7, morning: .15, noon: 0 };
  const poolMat = new THREE.MeshBasicMaterial({ color: 0x6a5c48, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4 });
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1, 24).scale(3.4, 8, 1).rotateX(-PI / 2), poolMat);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff6e8 });
  const lampGeo = new THREE.SphereGeometry(.09, 10, 6).scale(1.6, .55, .4), lamps = [new THREE.Mesh(lampGeo, lampMat), new THREE.Mesh(lampGeo, lampMat)];
  pool.renderOrder = 2; pool.visible = false; root.add(pool, ...lamps);
  lamps.forEach(l => { l.visible = false; });
  let lampOk = false;
  function placeLamps(id) {
    // selectVehicle가 넘기는 id는 늘 사양에 있다(없으면 기본 차로 바꾼 뒤)
    const sp = FleetSpecs[id], hl = sp.length * .5, hw = sp.width * .5, ly = Math.min(.82, sp.height * .44);
    lampOk = !isAir(id);
    pool.position.set(0, .09, -hl - 8.2);
    lamps.forEach((l, i) => { l.position.set((i ? 1 : -1) * Math.max(.3, hw * .72), ly, -hl - .02); });
  }
  function updateLamps() {
    const n = st.mode === 'drive' && lampOk && !st.car.wrecked ? LAMP_N[globalThis.__game?.env?.tod] ?? 0 : 0;
    poolMat.opacity = n * .55; pool.visible = n > .1; lamps.forEach(l => { l.visible = n > .5; });
  }
  const garageEl = D.getElementById(FC[15]);
  const renderGarage = () => garageEl?.querySelectorAll(FC[17]).forEach(b => b.classList.toggle('active', b.dataset.veh === currentId));

  let wheels;
  function attach(model) {
    wheels = wheelRig(model);
    model.rotation.y = PI;
    root.add(activeModel = model);
  }
  function selectVehicle(id, silent = false) {
    // 옛 실제 차명 id(테스트,저장 호환)는 data ui.fltA로 새 일반 id로 바꾼다
    if (!FleetSpecs[id]) id = UI.fltA[id] || FC[4];
    currentId = id;
    if (activeModel) { root.remove(activeModel); disposeObject3D(activeModel); }
    const model = id === FC[5] ? createPlane() : id === FC[6] ? createHeli() : FleetModels.create(id);
    attach(model);
    // 아직 안 받은 차(저폴리 대신 모습)면 전체 팩을 받은 뒤 모델만 바꾼다(속도, 내구도, 자리는 그대로, 멈춤 없음)
    if (model.userData.ph) FleetModels.loadFleetFull().then(() => {
      if (activeModel !== model || currentId !== id) return;
      root.remove(model); disposeObject3D(model);
      attach(FleetModels.create(id));
    }, () => {});
    const c = st.car; Object.assign(c, { id, speed: 0, steer: 0, pitch: 0, roll: 0, vy: 0 });
    const g = sAt(c.pos.x, c.pos.z, c.pos.y);
    if (!isAir(id) || c.pos.y < g) c.pos.y = g;
    root.position.copy(c.pos); root.rotation.set(0, c.yaw, 0);
    placeLamps(id); damage.reset(); renderGarage();
    if (!silent) { const sp = FleetSpecs[id]; onToast?.(`${sp.icon} ${sp.name} 선택`); }
    return FleetSpecs[id];
  }

  function toggleSiren() {
    if (currentId !== FC[7]) { onToast?.(FT[0]); return false; }
    onToast?.(FT[(sirenOn = !sirenOn) ? 1 : 2]); return sirenOn;
  }

  function deployParachute(person, force = false) {
    if (paraOpen) return true;
    if (!force && (st.onGround || st.pos.y - sAt(st.pos.x, st.pos.z, st.pos.y) < 5.5)) return false;
    paraMesh ||= createParachute();
    if (paraMesh.parent !== person) person.add(paraMesh);
    paraMesh.visible = paraOpen = true; st.vy = max(st.vy, -4.5); onToast?.(FT[3]); return true;
  }

  function stowParachute(silent = false) {
    if (!paraOpen) return false;
    paraOpen = false; if (paraMesh) paraMesh.visible = false; if (!silent) onToast?.(FT[4]); return true;
  }

  function updateParachuteMotion(person, keys, dt, velVec) {
    if (!paraOpen) return false;
    const g = sAt(st.pos.x, st.pos.z, st.pos.y), [fwd, side, sh] = axes(keys);
    const glide = fwd || side ? (sh ? 16 : 11) : 5.5, a = fwd || side ? st.camYaw + PI - atan2(side, fwd) : st.yaw, tx = sin(a), tz = cos(a);
    st.pos.x += tx * glide * dt; st.pos.z += tz * glide * dt;
    if (fwd || side) { const d = a - st.yaw; st.yaw += atan2(sin(d), cos(d)) * min(1, dt * 8); }
    st.vy = max(-4.6, st.vy - 9.8 * dt); st.pos.y += st.vy * dt; velVec.set(tx * glide, st.vy, tz * glide);
    coll.push(st.pos, .45, st.pos.y + .5); clampWorld(st.pos);
    if (st.pos.y <= g + .05) { st.pos.y = g; st.vy = 0; st.onGround = true; stowParachute(true); onToast?.(FT[5]); }
    person.position.copy(st.pos); person.rotation.set(0, st.yaw, 0);
    const u = person.userData;
    if (u?.la) { u.la.rotation.set(0, 0, -.45); u.ra.rotation.set(0, 0, .45); u.ll.rotation.x = .25; u.rl.rotation.x = -.15; }
    return true;
  }

  function updateGroundVehicle(dt, keys, velVec) {
    const c = st.car, spec = FleetSpecs[currentId]; c.nitro ??= 1;
    if (c.raceLock) { c.speed = c.drift = 0; c.boosting = false; velVec.set(0, 0, 0); root.position.copy(c.pos); root.rotation.set(0, c.yaw, 0); return; }
    let [, side, sh, , acc, brk] = c.wrecked ? [0, 0, 0, 0, 0, 0] : axes(keys), steerIn = -side, hand = keys.has('Space');
    const touch = !c.wrecked && st.touchDrive;
    if (touch) {
      if (touch.steer) { side = touch.steer; steerIn = -side; }
      if (touch.gas) acc = touch.throttle ?? 1;
      if (touch.brake) { acc = 0; brk = touch.brakePressure ?? 1; }
    }
    const weak = (c.hp ?? 100) < 30 ? .62 : 1, ai = c.ai;
    // 자동 주행(traffic autopilot): 조향,가속,제동을 아날로그 값으로 넣는다. 방향키를 누르면 즉시 수동으로 돌아간다.
    if (ai) { if (acc || brk || side || hand) { c.ai = null; c.onTakeover?.(); } else { steerIn = ai.st / spec.steer; acc = ai.a; brk = ai.b; } }
    if (!c.wrecked && (hand || brk && !touch?.reverse && c.speed >= 0)) fleetBrake.value = 1;
    const boost = (sh || (c.raceMode && keys.has('KeyN'))) && c.nitro > .03 && !c.ai;
    c.boosting = !!(boost && acc);
    const fx = -sin(c.yaw), fz = -cos(c.yaw), halfL = max(1, spec.length * .38), halfW = max(.4, spec.width * .45), cy = c.pos.y;
    const hSf = sAt(c.pos.x + fx * 2, c.pos.z + fz * 2, cy), hSb = sAt(c.pos.x - fx * 2, c.pos.z - fz * 2, cy), slope = abs(hSf - hSb) < 3.5 ? (hSf - hSb) / 4 : 0;
    // 최고속에 가까울수록 가속이 줄고, 발을 떼면 엔진 브레이크와 구름 저항으로 서서히 준다.
    if (acc) c.speed += spec.accel * acc * (boost ? 1.98 : 1) * (c.speed > 0 ? 1 - .55 * min(1, c.speed / spec.maxSpeed) ** 2 : 1) * dt;
    if (brk) c.speed -= (c.speed > .3 ? spec.brake * 1.4 : ai ? 0 : spec.accel * .65) * brk * dt;
    if (!acc && !brk || ai && !acc) c.speed = abs(c.speed) < .3 ? 0 : c.speed * pow(.78, dt) - Math.sign(c.speed) * .35 * dt;
    const spd = abs(c.speed), dr = hand && spd > 9;
    c.nitro = c.boosting ? max(0, c.nitro - dt * .24) : min(1, c.nitro + dt * (dr ? .24 : .14));
    if (hand) c.speed *= pow(dr ? (acc ? .62 : .36) : .15, dt);
    c.speed = clamp(c.speed - slope * 5.88 * dt, -12, (boost ? spec.boostSpeed * 1.08 : spec.maxSpeed) * weak);
    if (touch?.brake && !touch.reverse && c.speed < .3) c.speed = 0;
    // 자동운전 조향기는 기존 속도별 회전 반경에 맞춰져 있다.
    const manual = !c.ai && (spec.kind === 'car' || spec.kind === 'bus');
    const yawRate = manual ? steerRoad(c, spec, steerIn, dt, dr) : 0;
    if (!manual) {
      const sLim = clamp(steerIn, -1, 1) * spec.steer / (ai ? 1 : 1 + spd / 38);
      c.steer += (sLim - c.steer) * min(1, dt * (steerIn ? 7.5 - min(3.5, spd * .1) : 9));
    }
    const tgtD = dr ? clamp(c.steer * min(1, spd / 24) * .56, -.44, .44) : 0;
    c.drift = (c.drift || 0) + (tgtD - (c.drift || 0)) * min(1, dt * (dr ? 6.5 : steerIn * (c.drift || 0) < 0 ? 9.5 : 5.5));
    if (spd < 2) c.drift *= .8;
    c.yaw += manual ? yawRate * dt : c.steer * c.speed / max(3, spec.length * .85) / (1 + spd / 30) * (dr ? 1.52 : hand ? 1.35 : 1) * dt;
    const my = c.yaw - c.drift * .58, mx = -sin(my), mz = -cos(my), ox = c.pos.x, oz = c.pos.z;
    c.pos.x += mx * c.speed * dt; c.pos.z += mz * c.speed * dt;
    const hit = coll.push(c.pos, clamp(spec.width * .88, 1.1, 2.6), c.pos.y + .6);
    if (hit) { const dot = fx * hit.nx + fz * hit.nz; if (dot < -.3 && spd > 3) onToast?.(FT[6]); damage.hit(spd * max(.25, -dot), -hit.nx, -hit.nz); c.speed *= dot < -.3 ? -.25 : .9; c.drift *= .3; }
    if (c.pos.y + 1.45 > (coll?.roadCeilAt ? coll.roadCeilAt(c.pos.x, c.pos.z, c.pos.y, c.pos.y + 1.45) : Infinity)) { c.pos.x = ox; c.pos.z = oz; c.speed *= -.25; }
    clampWorld(c.pos);
    wheels?.((c.pos.x - ox) * mx + (c.pos.z - oz) * mz, c.steer);
    const rx = cos(c.yaw), rz = -sin(c.yaw), hC = sAt(c.pos.x, c.pos.z, cy, 3.2);
    const wy = (dx, dz) => { const h = sAt(c.pos.x + dx, c.pos.z + dz, cy, 3.2); return abs(h - hC) > 2.4 ? hC : max(hC - .35, h); };
    const hF = wy(fx * halfL, fz * halfL), hB = wy(-fx * halfL, -fz * halfL), hL = wy(-rx * halfW, -rz * halfW), hR = wy(rx * halfW, rz * halfW);
    const tgtY = max(hC, (hF + hB + hL + hR) * .25) + (hC > heightAt(c.pos.x, c.pos.z) + .35 ? .02 : .09);
    if (tgtY >= c.pos.y || c.pos.y - tgtY <= .35) { c.pos.y = tgtY; c.vy = 0; }
    else { c.vy = max(-45, (c.vy || 0) - 22 * dt); if ((c.pos.y += c.vy * dt) <= tgtY) { c.pos.y = tgtY; c.vy = 0; } }
    velVec.set(mx * c.speed, c.vy || 0, mz * c.speed);
    const damp = min(1, dt * 11), lean = spec.kind === 'moto' ? clamp(-c.steer * (c.speed / 24) * .65, -.45, .45) : clamp(-c.steer * min(1, spd / 34) * .055 - c.drift * .08, -.09, .09);
    const loadPitch = manual && spd > 1 ? (acc * .019 - brk * .036) * min(1, spd / 4) : 0;
    c.pitch += (atan2(hF - hB, halfL * 2) + loadPitch - c.pitch) * damp;
    c.roll += (atan2(hR - hL, halfW * 2) + lean - c.roll) * damp;
    root.position.copy(c.pos); root.rotation.set(0, 0, 0); root.rotateY(c.yaw); root.rotateX(c.pitch); root.rotateZ(c.roll);
    if (currentId === FC[8] && activeModel) FleetModels.thrust(activeModel, boost && spd > 8 ? min(1, spd / 45) : 0, boost && acc, dt);
  }

  function update(dt, keys, velVec) {
    fleetBrake.value = 0;
    updateLamps(); damage.update(dt);
    if (activeModel && currentId === FC[7]) {
      const r = activeModel.getObjectByName(FC[9]), b = activeModel.getObjectByName(FC[10]);
      if (r && b) {
        if (!sirenOn) r.visible = b.visible = false;
        else { sirenPhase += dt * 11; const t = !(floor(sirenPhase) & 1); r.visible = t; b.visible = !t; }
      }
    }
    // 세워 둔 차가 멀리(1.2 km 밖) 있으면 그리지 않는다. 시청에서 9 km 밖 주차 차가 모바일 draw call 7개를 쓰고 있었다
    if (st.mode !== 'drive') { root.position.copy(st.car.pos); root.visible = (st.car.pos.x - st.pos.x) ** 2 + (st.car.pos.z - st.pos.z) ** 2 < 1.44e6; return; }
    root.visible = true;
    if (isAir(currentId) && activeModel) updateAircraft(root, currentId, st.car, keys, dt, (x, z) => sAt(x, z, st.car.pos.y, 1.8), clampWorld, velVec, coll);
    else updateGroundVehicle(dt, keys, velVec);
    st.pos.copy(st.car.pos); st.yaw = st.car.yaw + PI;
  }

  function toggleGarage(force) {
    garageOpen = force != null ? !!force : !garageOpen;
    if (garageOpen) FleetModels.loadFleetFull().catch(() => {}); // 차고를 열면 다른 차들을 미리 받는다
    if (garageEl) { garageEl.style.display = garageOpen ? 'flex' : 'none'; if (garageOpen && D.pointerLockElement) D.exitPointerLock(); }
    return garageOpen;
  }

  const listEl = garageEl?.querySelector(FC[16]);
  if (listEl) {
    listEl.innerHTML = FLEET_ORDER.map(id => { const s = FleetSpecs[id]; return fmt(UI.fltCard, { i: id, c: s.icon, n: s.name, d: s.desc }); }).join('');
    listEl.onclick = e => { const b = e.target.closest(FC[17]); if (!b) return; selectVehicle(b.dataset.veh); toggleGarage(false); if (st.mode !== 'drive') onModeChange?.('summon'); b.blur(); };
  }
  const fb = D.getElementById(FC[18]), cb = D.getElementById(FC[19]);
  if (fb) fb.onclick = () => { toggleGarage(); fb.blur(); };
  if (cb) cb.onclick = () => toggleGarage(false);
  selectVehicle(FC[4], true);

  return {
    root, specs: FleetSpecs, order: FLEET_ORDER,
    get currentId() { return currentId; }, get currentSpec() { return FleetSpecs[currentId]; }, get isAircraft() { return isAir(currentId); },
    get paraOpen() { return paraOpen; }, get garageOpen() { return garageOpen; }, get sirenOn() { return sirenOn; },
    model: id => (FleetSpecs[id] ? id === FC[5] ? createPlane() : id === FC[6] ? createHeli() : FleetModels.create(id) : null),
    selectVehicle, toggleGarage, toggleSiren, deployParachute, stowParachute, updateParachuteMotion, update,
    dispose() { scene.remove(root); damage.dispose(); lampGeo.dispose(); lampMat.dispose(); poolMat.dispose(); pool.geometry.dispose(); disposeObject3D(root); paraMesh?.removeFromParent(); disposeObject3D(paraMesh); },
  };
}
