// 번들 밖 모듈(public/app-ext, src/lazy-entry.js 가 URL로 불러 make(의존성)을 부름; node 테스트,스크립트는 src 의 같은 이름 파일이 같은 make 를 불러 같은 이름으로 내보냄)
// 플레이어 차량 파손 (2026-12-10): 내구도, 흰 연기 → 검은 연기 → 불 → 폭발, 폭발 뒤 탈출.
// 입자는 InstancedMesh 1개(구 20면), 폭발 섬광은 메시 1개. 둘 다 쓸 때만 보인다. 외부 에셋 없음.
export default function make(__lib) {
const { THREE, lifeText } = __lib;

const { min, max, random, sin, cos, PI, abs } = Math;
const N = 72;

function createCarDamage({ scene, st, onToast, onWreck }) {
  const geo = new THREE.SphereGeometry(0.5, 7, 5), mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.62, depthWrite: false });
  const puffs = Object.assign(new THREE.InstancedMesh(geo, mat, N), { frustumCulled: false, name: 'car-damage-fx' });
  puffs.count = 0; puffs.setColorAt(0, new THREE.Color()); scene.add(puffs);
  const P = Array.from({ length: N }, () => ({ t: 0, life: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s0: 1, s1: 2, c: new THREE.Color() }));
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  let next = 0, emitT = 0, warned = 0, lastX = NaN, lastZ = NaN, wreckT = 0, burnT = 0;
  const car = () => st.car;

  function emit(x, y, z, hex, s0, s1, life, vy = 1.6, spread = 0.6) {
    const p = P[next]; next = (next + 1) % N;
    Object.assign(p, { t: 0, life, x, y, z, vx: (random() - 0.5) * spread, vy: vy * (0.7 + random() * 0.6), vz: (random() - 0.5) * spread, s0, s1 });
    p.c.setHex(hex);
  }

  function reset() {
    warned = 0; wreckT = 0; burnT = 0;
    const c = car(); if (!c) return;
    c.hp = 100; c.wrecked = false;
  }

  // 충돌 세기 imp(m/s)와 부딪힌 방향(nx,nz: 차에서 바깥쪽, 월드)으로 내구도를 깎고 그 자리에 파편 먼지를 날린다.
  function hit(imp, nx = 0, nz = 0) {
    const c = car(); if (!c || c.wrecked || imp < 3.5) return;
    c.hp = max(0, (c.hp ?? 100) - (imp - 3) * 2.4);
    if (c.hp < 35 && !warned) { warned = 1; onToast?.(lifeText('fire')); }
  }

  function explode() {
    const c = car();
    c.wrecked = true; c.hp = 0; c.speed = 0; wreckT = 0;
    for (let i = 0; i < 40; i++) emit(c.pos.x, c.pos.y + 0.8, c.pos.z, i < 8 ? 0xfff0a0 : i % 3 ? 0xff7a1a : 0x2a2522, i < 8 ? 2 : 0.5, i < 8 ? 7 : 2.6, i < 8 ? 0.35 : 1.4 + random(), 4.5, i < 8 ? 1 : 7);
    c.vy = 6; // 차체가 들썩인다
    onToast?.(lifeText('boom'));
  }

  function update(dt) {
    const c = car(); if (!c?.pos) return;
    // 멀리 순간 이동(차 다시 부르기)하거나 폭발한 차에 다시 타면 수리
    const moved = Number.isFinite(lastX) && (abs(c.pos.x - lastX) > 15 || abs(c.pos.z - lastZ) > 15);
    lastX = c.pos.x; lastZ = c.pos.z;
    if ((moved && (c.hp ?? 100) < 100) || (c.wrecked && st.mode === 'drive' && wreckT > 1.5)) { onToast?.(lifeText('fixed')); reset(); onRepair?.(); return; }
    const hp = c.hp ?? 100;
    if (!c.wrecked && hp < 15 && hp > 0) { burnT += dt; c.hp = max(0, hp - dt * 4.5); }
    if (!c.wrecked && hp <= 0 && burnT > 0) explode();
    if (c.wrecked) { wreckT += dt; if (wreckT > 0.6 && wreckT - dt <= 0.6 && st.mode === 'drive') onWreck?.(); }
    // 엔진룸(차 앞쪽)에서 연기,불
    if (hp < 60 || c.wrecked) {
      emitT -= dt;
      if (emitT <= 0) {
        emitT = c.wrecked ? 0.09 : hp < 15 ? 0.05 : hp < 35 ? 0.1 : 0.2;
        const fx = -sin(c.yaw), fz = -cos(c.yaw), x = c.pos.x + fx * 1.5, z = c.pos.z + fz * 1.5, y = c.pos.y + 1.05;
        if (hp < 15 && !c.wrecked || (c.wrecked && wreckT < 12 && random() < 0.5)) emit(x, y, z, random() < 0.5 ? 0xff8c1a : 0xffc23a, 0.35, 0.1, 0.5, 2.2, 0.5);
        emit(x, y + 0.2, z, hp < 35 || c.wrecked ? 0x26282b : 0xcfd2d4, 0.3, 1.8, 2.2, 1.4, 0.9);
      }
    }
    let n = 0;
    for (const p of P) {
      if (p.t >= p.life) continue;
      p.t += dt; if (p.t >= p.life) continue;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy *= 1 - dt * 0.4;
      const f = p.t / p.life, sc = p.s0 + (p.s1 - p.s0) * f;
      puffs.setMatrixAt(n, m4.makeScale(sc, sc, sc).setPosition(p.x, p.y, p.z));
      puffs.setColorAt(n, col.copy(p.c).multiplyScalar(1 - f * 0.35));
      n++;
    }
    puffs.count = n; puffs.visible = n > 0;
    if (n) { puffs.instanceMatrix.needsUpdate = true; puffs.instanceColor.needsUpdate = true; }
  }

  let onRepair = null;
  return {
    hit, update, reset,
    set onRepair(fn) { onRepair = fn; },
    dispose() { scene.remove(puffs); puffs.dispose(); geo.dispose(); mat.dispose(); },
  };
}
return { createCarDamage };
}
