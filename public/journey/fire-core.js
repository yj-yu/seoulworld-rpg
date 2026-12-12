// 밤바다 작은 불꽃 쇼 (DOM 없음, three 없음, WebAudio 없음, node 테스트 가능): 게임 속 행사(실제 일정 아님, 부산 바다 불꽃 축제와는 다른 것).
// 지방 바닷가,호숫가,강변 정원(city-data 이름: 해수욕장,해변,광안리,호수,둔치,태화강,정원, 역 빼고) 위에서 밤(KST SHOW_H) SLOT_M 분마다 SHOW_S 초 동안.
// 쇼 하나는 자리+시각으로 정해지는 불꽃 BURSTS 발(마지막 10초는 몰아서). 불꽃 하나: 로켓이 RISE_S 초 오르고 터져 불티 n 개가 둥글게 퍼지며
// 중력과 공기 저항을 받다 FADE_S 초에 사라짐. 위치는 시각만으로 계산(상태 없음): 프레임마다 그려도, 시험해도 같음.
// SEE_R 안이면 보이고, WATCH_R 안에서 시작 WATCH_LATE_S 초 안부터 끝까지 보면 자리마다 처음 한 번 도장
// saved.fire = { sites: { 자리 이름: 처음 끝까지 본 시각 }, shows: 끝까지 본 수 }
export const SHOW_H = [19, 23], SLOT_M = 15, SHOW_S = 90, BURSTS = 26, RISE_S = 1.2, FADE_S = 2.2, SEE_R = 2000, WATCH_R = 600, WATCH_LATE_S = 10, FIRE_XP = 10, SOUND_V = 343;
export const FIRE_RE = /해수욕장|해변|광안리|호수|둔치|태화강|정원/;
const G = 9.8, DRAG = 1.1;
// 불꽃 색(불티 색, 끝으로 갈수록 어두워짐)
export const PALETTE = [0xff5a5a, 0xffc94a, 0x7ee787, 0x58a6ff, 0xd2a8ff, 0xffffff, 0xff9bd2, 0x56d4dd];

export function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const rng = seed => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export function fireSites(cityData, toXZ) {
  const out = [];
  for (const c of cityData?.cities || []) for (const [name, , la, lo] of c.spots || []) {
    if (!FIRE_RE.test(name) || /역$/.test(name)) continue;
    const [x, z] = toXZ(la, lo); out.push({ x, z, name, city: c.id });
  }
  return out;
}

// 지금(KST 시 h, 분 m, 초 s) 쇼 중인가: { slot(그날 몇 번째), t(쇼 시작 뒤 초) } 또는 null. 다음 쇼까지 초는 nextIn
export function showAt(h, m, s) {
  if (h < SHOW_H[0] || h >= SHOW_H[1]) return null;
  const into = (m % SLOT_M) * 60 + s;
  return into < SHOW_S ? { slot: Math.floor(((h - SHOW_H[0]) * 60 + m) / SLOT_M), t: into } : null;
}
export function nextIn(h, m, s) {
  if (h >= SHOW_H[1]) return null;
  if (h < SHOW_H[0]) return ((SHOW_H[0] - h) * 60 - m) * 60 - s;
  const into = (m % SLOT_M) * 60 + s, left = SLOT_M * 60 - into;
  return h * 60 + m + Math.ceil(left / 60) >= SHOW_H[1] * 60 ? null : left;
}

// 쇼의 불꽃 목록: [{ t(터지는 시각, 쇼 시작 뒤 초), x, z(자리에서 m), y(터지는 높이 m), n(불티 수), v(퍼지는 빠르기 m/s), col, ring(고리 모양) }]
export function showFor(siteName, dayKey, slot) {
  const r = rng(hash(`fire|${siteName}|${dayKey}|${slot}`)), out = [];
  for (let i = 0; i < BURSTS; i++) {
    const fin = i >= BURSTS - 8, t = fin ? SHOW_S - 10 + (i - (BURSTS - 8)) * .6 + r() * .4 : 2 + (i / (BURSTS - 8)) * (SHOW_S - 16) + r() * 1.5;
    out.push({ t: t + RISE_S, x: (r() - .5) * 120, z: (r() - .5) * 60, y: 60 + r() * 50, n: 50 + Math.floor(r() * 40), v: 14 + r() * 10, col: PALETTE[Math.floor(r() * PALETTE.length)], ring: r() < .25 });
  }
  return out.sort((a, b) => a.t - b.t);
}
// 불티 k 의 τ 초 뒤 자리(터진 곳 기준 m): 방향은 피보나치 구(고리는 수평 원), 저항으로 느려지고 중력으로 처짐
export function spark(b, k, tau) {
  let dx, dy, dz;
  if (b.ring) { const a = k / b.n * Math.PI * 2; dx = Math.cos(a); dy = .15; dz = Math.sin(a); }
  else { const y = 1 - (k + .5) / b.n * 2, rr = Math.sqrt(Math.max(0, 1 - y * y)), a = k * 2.399963; dx = Math.cos(a) * rr; dy = y; dz = Math.sin(a) * rr; }
  const s = b.v * (1 - Math.exp(-DRAG * tau)) / DRAG;
  return [dx * s, dy * s - .5 * G * .35 * tau * tau, dz * s];
}
// 쇼 시각 t 에 보이는 점들(자리 기준 m): out 배열에 [x, y, z, 색, 밝기 0~1] 를 넣고 수를 돌려줌. 로켓(오르는 꼬리)도 점 하나
export function pointsAt(show, t, out = [], max = 4000) {
  let n = 0;
  for (const b of show) {
    const tau = t - b.t;
    if (tau < -RISE_S || tau > FADE_S) continue;
    if (tau < 0) { if (n < max) out[n++] = [b.x, b.y * (1 + tau / RISE_S), b.z, 0xffe8b0, .9]; continue; }
    const fade = 1 - tau / FADE_S;
    for (let k = 0; k < b.n && n < max; k++) { const [x, y, z] = spark(b, k, tau); out[n++] = [b.x + x, b.y + y, b.z + z, b.col, fade]; }
  }
  return n;
}

export function createFire(saved) {
  if (!saved.fire || typeof saved.fire !== 'object' || Array.isArray(saved.fire)) saved.fire = {};
  const S = saved.fire;
  if (!S.sites || typeof S.sites !== 'object' || Array.isArray(S.sites)) S.sites = {};
  if (!Number.isInteger(S.shows) || S.shows < 0) S.shows = 0;
  let w = null;
  // 폴마다: o = { site, key(쇼 구분), t(쇼 시각 초 또는 null), d(자리까지 m), now }. 돌려줌 null 또는 { type: watch|lost|seen }
  function step(o) {
    if (!o?.site || o.t == null) {
      // 쇼가 끝난 순간(끝까지 본 경우): 마지막 폴이 SHOW_S - 1 초 넘었으면 본 것
      if (w && !w.done && w.last >= SHOW_S - 1.5) { const r = seen(w, o?.now ?? 0); w = null; return r; }
      w = null; return null;
    }
    if (w && w.key !== o.key) w = null;
    if (o.d > WATCH_R) { if (w && !w.lost) { w.lost = true; return { type: 'lost', w }; } return null; }
    if (!w) { if (o.t > WATCH_LATE_S) return null; w = { key: o.key, site: o.site.name, lost: false, done: false, last: o.t }; return { type: 'watch', w }; }
    if (w.lost) return null;
    w.last = o.t;
    if (!w.done && o.t >= SHOW_S - 1) return seen(w, o.now);
    return null;
  }
  function seen(x, now) {
    x.done = true; S.shows++;
    const first = !S.sites[x.site]; if (first) S.sites[x.site] = now;
    return { type: 'seen', w: x, first, n: Object.keys(S.sites).length };
  }
  return { step, get watch() { return w; }, saved: S };
}
