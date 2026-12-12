// 광장 비둘기 (DOM 없음, three 없음, node 테스트 가능): 지방 도시 명소,공원,번화가(jegi-core jegiSites) 가까이 낮(KST DAY_H)에
// 비둘기 N 마리가 빈 땅(ok(x, z))에 앉아 있음. 가만히(STILL 미만) NEAR_R 안에 서 있으면 폴마다 한 뼘씩 곁으로 다가오고, GATHER_S 초가 지나
// 절반 넘게 CLOSE_R 안이면 '곁에 모였어요'(도시마다 처음 한 번 도장). 뛰어서(FAST 넘게) SCARE_R 안으로 오면 모두 날아올라 25~40 m 떨어진 곳에 내림.
// 천천히 걸어 지나가면 발 앞(DODGE_R) 비둘기만 비켜 섬. 먹이 주기는 없음(지방자치단체가 비둘기 먹이 주기를 막는 곳이 많음). 거리,시간은 게임 추정
// saved.pigeons = { cities: { 도시: 처음 모인 시각 } }
export const N = 10, SHOW_R = 150, DROP_R = 220, NEAR_R = 10, CLOSE_R = 3, DODGE_R = 1.2, STILL = .5, FAST = 4, SCARE_R = 8, GATHER_S = 8, HOP = .4, FLY_S = 2.5, DAY_H = [7, 18], DT_MAX = 2;
export const PIGEON_XP = 10;
const RINGS = [0, 10, 20, 30], TAKE = [25, 32, 40];

export function createPigeons(saved, rnd = () => Math.random()) {
  if (!saved.pigeons || typeof saved.pigeons !== 'object' || Array.isArray(saved.pigeons)) saved.pigeons = {};
  const S = saved.pigeons;
  if (!S.cities || typeof S.cities !== 'object' || Array.isArray(S.cities)) S.cities = {};
  let flock = null, last = null;
  // 자리 둘레 첫 빈 땅
  function spot(x, z, ok, rings = RINGS) {
    const a0 = rnd() * Math.PI * 2;
    for (const r of rings) for (let k = 0; k < (r ? 8 : 1); k++) { const a = a0 + k * Math.PI / 4, cx = x + Math.cos(a) * r, cz = z + Math.sin(a) * r; if (!ok || ok(cx, cz)) return [cx, cz]; }
    return null;
  }
  function birdsAt(cx, cz, ok) {
    const b = [];
    for (let i = 0; i < N * 3 && b.length < N; i++) { const a = rnd() * Math.PI * 2, r = .5 + rnd() * 3.5, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; if (!ok || ok(x, z)) b.push({ x, z, yaw: rnd() * Math.PI * 2 }); }
    return b;
  }
  // o: { city, site: { x, z } | null, x, z, speed, h(KST 시), onFoot, now, ok }. 돌려줌 null 또는 { type: spawn|gone|fly|gather|hop }
  function step(o) {
    const dt = last == null ? 0 : Math.min(DT_MAX, Math.max(0, (o.now - last) / 1000)); last = o.now;
    const day = o.h >= DAY_H[0] && o.h < DAY_H[1];
    if (flock) {
      if (!day || !o.city || flock.city !== o.city || Math.hypot(flock.x - o.x, flock.z - o.z) > DROP_R) { const f = flock; flock = null; return { type: 'gone', flock: f }; }
      if (flock.fly && o.now < flock.fly.until) return null;
      if (flock.fly) { flock.fly = null; flock.still = 0; }
      const d = Math.hypot(flock.x - o.x, flock.z - o.z);
      if (o.onFoot && d < SCARE_R && o.speed > FAST) {
        const away = Math.atan2(flock.z - o.z, flock.x - o.x), r = TAKE[Math.floor(rnd() * TAKE.length) % TAKE.length];
        const to = spot(flock.x + Math.cos(away) * r, flock.z + Math.sin(away) * r, o.ok, [0, 6, 12]) || [flock.x, flock.z];
        const from = flock.birds.map(b => ({ ...b })), dx = to[0] - flock.x, dz = to[1] - flock.z;
        flock.birds = flock.birds.map(b => ({ x: b.x + dx, z: b.z + dz, yaw: Math.atan2(dx, dz) }));
        flock.x = to[0]; flock.z = to[1]; flock.still = 0;
        flock.fly = { t: o.now, until: o.now + FLY_S * 1000, from };
        return { type: 'fly', flock };
      }
      if (!o.onFoot) { flock.still = 0; return null; }
      let moved = false;
      if (d < NEAR_R && o.speed < STILL) {
        flock.still += dt;
        // 곁으로 한 뼘(CLOSE_R 안 1.5 m 고리까지), 서로 겹치지 않게 조금 흩음
        for (const b of flock.birds) {
          const bd = Math.hypot(b.x - o.x, b.z - o.z);
          if (bd > 1.6) { const s = Math.min(HOP, bd - 1.5) / bd, nx = b.x + (o.x - b.x) * s, nz = b.z + (o.z - b.z) * s; if (!o.ok || o.ok(nx, nz)) { b.x = nx; b.z = nz; b.yaw = Math.atan2(o.x - b.x, o.z - b.z); moved = true; } }
        }
        const close = flock.birds.filter(b => Math.hypot(b.x - o.x, b.z - o.z) < CLOSE_R).length;
        if (flock.still >= GATHER_S && close * 2 > flock.birds.length && !flock.gathered) {
          flock.gathered = true;
          const first = !S.cities[flock.city];
          if (first) S.cities[flock.city] = o.now;
          return { type: 'gather', flock, first, n: Object.keys(S.cities).length };
        }
      } else {
        flock.still = 0;
        // 발 앞 비둘기는 비켜 섬
        for (const b of flock.birds) { const bd = Math.hypot(b.x - o.x, b.z - o.z); if (bd < DODGE_R) { const s = (DODGE_R + .4 - bd) / Math.max(bd, .01), nx = b.x + (b.x - o.x) * s, nz = b.z + (b.z - o.z) * s; if (!o.ok || o.ok(nx, nz)) { b.x = nx; b.z = nz; moved = true; } } }
      }
      return moved ? { type: 'hop', flock } : null;
    }
    if (!day || !o.city || !o.site || Math.hypot(o.site.x - o.x, o.site.z - o.z) > SHOW_R) return null;
    const c = spot(o.site.x, o.site.z, o.ok);
    if (!c) return null;
    const birds = birdsAt(c[0], c[1], o.ok);
    if (birds.length < N / 2) return null;
    flock = { city: o.city, x: c[0], z: c[1], birds, still: 0, fly: null, gathered: false };
    return { type: 'spawn', flock };
  }
  const clear = () => { flock = null; };
  const cities = () => Object.keys(S.cities);
  return { step, clear, cities, get flock() { return flock; }, saved: S };
}

// 비둘기 한 마리 상자: [가로, 높이, 길이, x, y, z, 색 키, 날개(-1 왼쪽, 1 오른쪽, 0 아님)]
export const BIRD_PARTS = [
  [.13, .12, .24, 0, .11, 0, 'body', 0],
  [.08, .08, .08, 0, .2, .12, 'head', 0],
  [.18, .02, .12, -.12, .14, -.01, 'wing', -1],
  [.18, .02, .12, .12, .14, -.01, 'wing', 1],
];
export const BIRD_COL = { body: 0x8e9299, head: 0x4f5d6e, wing: 0xa3a8b0 };
