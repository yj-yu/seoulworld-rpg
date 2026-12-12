// 돌탑 쌓기 (DOM 없음, three 없음, node 테스트 가능): 지방 도시 숲,공원,바위 땅(coverAt 1,2,6)에서 돌을 하나씩 올려 탑을 쌓음.
// 첫 돌(바닥)은 그냥 놓이고, 다음 돌은 탑 위에서 좌우로 흔들림(돌마다 방향,빠르기 다름, 위로 갈수록 빠르고 작아짐).
// '올리기'를 누른 순간의 어긋남이 아래 돌 반지름의 TOL 배 안이면 얹히고, 넘으면 그 돌만 굴러떨어지고 쌓기 끝(아래 돌들은 그대로).
// 돌 MIN_STONES 개 넘게 쌓은 탑은 세상에 남음(MAX_TOWERS 개까지). 도시마다 처음 탑이면 +XP, 더 높으면 기록.
// 흔들림은 시각만으로 정해짐(swayAt): 화면에 그리는 자리와 누른 순간 판정이 같음
// saved.stones = { cities: { 도시: { t, n } }, made, towers: [{ city, x, z, t, s: [[dx, dz, r, yaw], ...] }] }  (dx,dz 는 탑 바닥 기준 누적 어긋남)
export const R0 = .3, SHRINK = .88, TOL = .45, MAX_STONES = 12, MIN_STONES = 3, NEAR_M = 4, MAX_TOWERS = 30, STONE_XP = 12, FALL_S = .7;
export const STONE_COVER = new Set([1, 2, 6]);
// 돌 모양: 납작한 정이십면체(높이 = 반지름 * FLAT)
export const FLAT = .55;
export const STONE_COL = [0x8b8680, 0x9a948c, 0x77726c, 0xa39d93, 0x6e6a66, 0x8f8a7f];

export function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const unit = (s, k) => (hash(s + '|' + k) % 100000) / 100000;

// k 번째 돌(바닥 0)의 반지름, 흔들림 폭(m), 주기(s), 방향(rad)
export const radiusOf = k => R0 * SHRINK ** k;
export function swingOf(seed, k) {
  const rb = radiusOf(k - 1);
  return { amp: rb * Math.min(1.4, .9 + .05 * k), period: Math.max(.6, 1.5 * .93 ** k), dir: unit(seed, 'd' + k) * Math.PI, phase: unit(seed, 'p' + k) * Math.PI * 2 };
}
// 쌓는 중 b 의 지금 흔들리는 돌 어긋남(아래 돌 중심 기준, m): [dx, dz, off(부호 있는 거리)]
export function swayAt(b, now) {
  const k = b.s.length, w = swingOf(b.seed, k), t = (now - b.t0) / 1000, off = w.amp * Math.sin(t / w.period * Math.PI * 2 + w.phase);
  return [Math.cos(w.dir) * off, Math.sin(w.dir) * off, off];
}
// 탑 높이(cm): 납작한 돌 높이의 합
export const heightCm = s => Math.round(s.reduce((a, x) => a + x[2] * 2 * FLAT, 0) * 100);

export function createStones(saved) {
  if (!saved.stones || typeof saved.stones !== 'object' || Array.isArray(saved.stones)) saved.stones = {};
  const S = saved.stones;
  if (!S.cities || typeof S.cities !== 'object' || Array.isArray(S.cities)) S.cities = {};
  if (!Number.isInteger(S.made) || S.made < 0) S.made = 0;
  if (!Array.isArray(S.towers)) S.towers = [];
  S.towers = S.towers.filter(t => t && typeof t.city === 'string' && Number.isFinite(t.x) && Number.isFinite(t.z) && Array.isArray(t.s) && t.s.length >= MIN_STONES).slice(-MAX_TOWERS);
  let b = null;
  function start(city, x, z, now) {
    if (b) return null;
    const seed = `${city}|${Math.round(x)}|${Math.round(z)}|${now}`;
    b = { city, x, z, seed, s: [[0, 0, radiusOf(0), unit(seed, 'y0') * Math.PI * 2]], t0: now, fell: null };
    return { type: 'start', b };
  }
  // '올리기': 지금 흔들리는 돌을 얹음. 돌려줌 { type: on|fell|done, ... }
  function drop(now) {
    if (!b) return null;
    const k = b.s.length, [dx, dz, off] = swayAt(b, now), below = b.s[k - 1], r = radiusOf(k);
    if (Math.abs(off) > below[2] * TOL) {
      b.fell = { dx: below[0] + dx, dz: below[1] + dz, r, t: now, dir: Math.sign(off) || 1 };
      const fell = b.fell, ev = finish(now);
      return { type: 'fell', k, off, fell, ...(ev || { kept: false, n: b?.s.length ?? k }) };
    }
    b.s.push([below[0] + dx, below[1] + dz, r, unit(b.seed, 'y' + k) * Math.PI * 2]);
    b.t0 = now;
    if (b.s.length >= MAX_STONES) return { type: 'done', ...finish(now) };
    return { type: 'on', k, off, n: b.s.length };
  }
  // 그만 쌓기: 돌 MIN_STONES 개 넘으면 탑으로 남김
  function finish(now) {
    if (!b) return null;
    const x = b; b = null;
    if (x.s.length < MIN_STONES) return { kept: false, n: x.s.length };
    const tower = { city: x.city, x: x.x, z: x.z, t: now, s: x.s.map(a => a.map(v => Math.round(v * 1000) / 1000)) };
    S.towers.push(tower); if (S.towers.length > MAX_TOWERS) S.towers.splice(0, S.towers.length - MAX_TOWERS);
    S.made++;
    const n = x.s.length, h = heightCm(tower.s), prev = S.cities[x.city], first = !prev, rec = !!prev && n > prev.n;
    if (first || rec) S.cities[x.city] = { t: now, n };
    return { kept: true, tower, n, h, first, rec };
  }
  function cancel() { const had = !!b; b = null; return had; }
  const near = (x, z, R) => S.towers.filter(t => Math.hypot(t.x - x, t.z - z) <= R);
  return { start, drop, finish, cancel, near, get build() { return b; }, saved: S };
}
