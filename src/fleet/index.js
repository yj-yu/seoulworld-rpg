// 통합 차량, 항공 플릿 & 낙하산 매니저
import * as THREE from '../three-ns.js';
import { FleetSpecs, FLEET_ORDER, setFleetSpecs } from './specs.js';
import { wheelRig } from './wheels.js';
import { steerRoad } from './handling.js';
import { fleetBrake, fleetNight } from './exterior.js';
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
  // 두 하향등과 후미등의 노면 반사를 한 번에 그린다. 우측 갓길 쪽을 조금 더 멀리 비추고 가장자리를 서서히 감쇠한다.
  const LAMP_N = { night: 1, sunset: .7, morning: .15, noon: 0 };
  const gap = { value: 0 }, nose = { value: 0 };
  const poolMat = new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    uniforms: { night: fleetNight, brake: fleetBrake, gap, nose },
    vertexShader: `varying vec2 road; uniform float nose;
      void main(){
        road=vec2(position.x,-position.z+sign(position.z)*nose);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `varying vec2 road;
      uniform float night,gap,brake;
      void main(){
        float x=road.x,d=road.y,w=.47+d*.29;
        if(d<0.){
          float tail=(1.-smoothstep(.0,.39-.2*d,abs(abs(x)-gap)))*smoothstep(0.,.72,-d)*(1.-smoothstep(.65,4.,-d));
          gl_FragColor=vec4(1.,.045,.025,night*(.075+.20*brake)*tail);
          return;
        }
        vec2 t=abs(vec2(x-gap,x+gap))/w;
        vec2 beam=1.-smoothstep(vec2(.04),vec2(1.),t);
        float reach=d-clamp(x,-1.,2.)*1.25;
        float light=dot(beam,vec2(.52))*smoothstep(.12,2.6,d)*(1.-smoothstep(3.,23.,reach));
        gl_FragColor=vec4(.91,.96,1.,night*.33*light);
      }`
  });
  // 앞은 사다리꼴, 뒤는 짧은 띠로 한정해 모바일에서 불필요한 투명 픽셀을 줄인다.
  const beams = new THREE.BufferGeometry(), vertices = new THREE.Float32BufferAttribute(new Float32Array(24), 3);
  beams.setAttribute('position', vertices);
  beams.setIndex([0, 2, 1, 1, 2, 3, 4, 6, 5, 5, 6, 7]);
  const pool = new THREE.Mesh(beams, poolMat);
  pool.renderOrder = 2; pool.visible = false; root.add(pool);
  function placeLamps(id) {
    gap.value = FleetSpecs[id].kind === 'moto' ? .1 : FleetSpecs[id].width * .36;
    const l = nose.value = FleetSpecs[id].length * .5;
    vertices.array.set([-9,0,-l-26, 9,0,-l-26, -1.6,0,-l, 1.6,0,-l, -2,0,l, 2,0,l, -2.3,0,l+4, 2.3,0,l+4]);
    vertices.needsUpdate = true;
    beams.computeBoundingSphere();
    pool.visible = false;
    fleetNight.value = fleetBrake.value = 0;
  }
  function updateLamps() {
    fleetNight.value = st.mode === 'drive' && !isAir(currentId) && !st.car.wrecked ? LAMP_N[globalThis.__game?.env?.tod] ?? 0 : 0;
    pool.visible = fleetNight.value > .1;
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
    const slopePitch = atan2(hF - hB, halfL * 2), slopeRoll = atan2(hR - hL, halfW * 2);
    c.pitch += (slopePitch + loadPitch - c.pitch) * damp;
    c.roll += (slopeRoll + lean - c.roll) * damp;
    if (pool.visible) {
      // 차체가 가감속으로 기울어도 조사면은 노면의 경사를 따른다.
      pool.rotation.set(slopePitch - c.pitch, 0, slopeRoll - c.roll);
      pool.position.y = .015;
    }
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
    dispose() { scene.remove(root); damage.dispose(); poolMat.dispose(); disposeObject3D(root); paraMesh?.removeFromParent(); disposeObject3D(paraMesh); },
  };
}
