// 물웅덩이 첨벙 (DOM 없음, three 없음, node 테스트 가능): 지방 도시에 비가 오면 빈 땅(차도,물,지붕 밑 아님)에 물웅덩이가 생기고, 밟고 지나가면 첨벙.
// 웅덩이 자리는 CELL m 칸마다 그날(KST) 정해짐(칸마다 P_PROB 확률, 반지름 R_MIN~R_MAX, 칸 안 자리 무작위). 비가 그치면 DRY_MIN 분 동안 줄어들다 마름.
// 폴(0.5초)마다 지난 자리에서 지금 자리까지의 선분이 웅덩이에 닿으면 첨벙(뛰면 크게). 같은 웅덩이는 SAME_S 초 안에 다시 세지 않음.
// COMBO_S 초 안에 이어 밟으면 연속. 도시마다 첨벙 GOAL 번이 처음 되면 +XP, 가장 긴 연속은 기록
// saved.puddle = { cities: { 도시: { n, best, t(GOAL 이룬 시각 또는 0) } }, total }
export const CELL = 7, P_PROB = .16, R_MIN = .45, R_MAX = 1.15, DRY_MIN = 15, SAME_S = 3, COMBO_S = 4, GOAL = 10, PUDDLE_XP = 10, HIT_PAD = .2, RIPPLE_S = .7;

export function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const u01 = (s, k) => (hash(s + '|' + k) % 100000) / 100000;

// 칸 하나의 웅덩이(없으면 null). ok(x, z): 빈 땅인가
export function puddleIn(cx, cz, day, ok) {
  const id = `${day}|${cx}|${cz}`;
  if (u01(id, 'p') >= P_PROB) return null;
  const r = R_MIN + (R_MAX - R_MIN) * u01(id, 'r'), x = (cx + .15 + .7 * u01(id, 'x')) * CELL, z = (cz + .15 + .7 * u01(id, 'z')) * CELL;
  if (ok && !ok(x, z)) return null;
  return { id, x, z, r, sq: .7 + .3 * u01(id, 'q'), yaw: u01(id, 'y') * Math.PI };
}
// R m 안 웅덩이들
export function puddlesNear(x, z, R, day, ok) {
  const out = [], c0 = Math.floor((x - R) / CELL), c1 = Math.floor((x + R) / CELL), d0 = Math.floor((z - R) / CELL), d1 = Math.floor((z + R) / CELL);
  for (let cx = c0; cx <= c1; cx++) for (let cz = d0; cz <= d1; cz++) {
    const p = puddleIn(cx, cz, day, ok);
    if (p && Math.hypot(p.x - x, p.z - z) <= R) out.push(p);
  }
  return out;
}
// 마름: 비 오는 중 1, 그친 뒤 DRY_MIN 분에 걸쳐 0으로(웅덩이 크기 배율)
export const wetK = (raining, lastRain, now) => raining ? 1 : lastRain == null ? 0 : Math.max(0, 1 - (now - lastRain) / (DRY_MIN * 6e4));
// 선분 a->b 가 웅덩이 p(크기 배율 k)에 닿는가: 닿으면 선분 위 비율 0~1, 아니면 -1
export function segHit(ax, az, bx, bz, p, k = 1) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz, R = p.r * k + HIT_PAD;
  let t = L2 > 0 ? ((p.x - ax) * dx + (p.z - az) * dz) / L2 : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(ax + dx * t - p.x, az + dz * t - p.z) <= R ? t : -1;
}

export function createPuddles(saved) {
  if (!saved.puddle || typeof saved.puddle !== 'object' || Array.isArray(saved.puddle)) saved.puddle = {};
  const S = saved.puddle;
  if (!S.cities || typeof S.cities !== 'object' || Array.isArray(S.cities)) S.cities = {};
  if (!Number.isInteger(S.total) || S.total < 0) S.total = 0;
  const seen = new Map();
  let combo = 0, lastT = -Infinity, run = 0;
  // 밟은 웅덩이들(시각 순): [{ p, t }] -> 첨벙 이벤트들
  function step(city, hits, now) {
    const out = [];
    for (const { p, t } of hits) {
      if (now - (seen.get(p.id) ?? -Infinity) < SAME_S * 1000) continue;
      seen.set(p.id, now);
      combo = t - lastT <= COMBO_S * 1000 ? combo + 1 : 1; lastT = t; run++;
      const c = S.cities[city] || (S.cities[city] = { n: 0, best: 0, t: 0 });
      c.n++; S.total++;
      const rec = combo > c.best && combo >= 2; if (combo > c.best) c.best = combo;
      const goal = c.n >= GOAL && !c.t; if (goal) c.t = now;
      out.push({ type: 'splash', p, t, combo, rec, goal, n: c.n, run });
    }
    if (seen.size > 400) for (const [k, v] of seen) if (now - v > SAME_S * 1000) seen.delete(k);
    return out;
  }
  // 비가 그치고 다 마르거나 도시를 떠나면 이번 판 수를 처음부터
  function reset() { combo = 0; lastT = -Infinity; run = 0; seen.clear(); }
  return { step, reset, get combo() { return combo; }, get run() { return run; }, comboLive: now => now - lastT <= COMBO_S * 1000 ? combo : 0, saved: S };
}
