// 소풍 보물찾기 (DOM 없음, three 없음, node 테스트 가능): 학교 소풍 때 돌 밑에 숨긴 쪽지 찾기. 지방 도시마다 날(KST)마다 명소,공원,번화가
// (jegi-core jegiSites) 가운데 한 곳이 오늘의 소풍 자리, 낮(DAY_H)에 그 둘레 HIDE_R m 안 빈 땅에 쪽지 N 장(자리+날짜 해시로 같은 곳).
// 가까이(SHOW_R) 오면 가장 가까운 쪽지까지 거리로 '차가워요 ~ 뜨거워요', PICK_R 안에 들어가면 줍기(키 없음). 쪽지마다 상품 이름(지어낸 옛 소풍 상품).
// 다 찾으면 그 도시 그날 한 번 XP. 상품은 모아 둠
// saved.picnic = { days: { '도시|날짜': [찾은 쪽지 번호] }, done: { '도시|날짜': 다 찾은 시각 }, prizes: { 상품: 받은 수 } }
export const N = 5, HIDE_R = 40, SHOW_R = 120, PICK_R = 1.6, DAY_H = [9, 17], PICNIC_XP = 20, KEEP_DAYS = 14;
export const PRIZES = ['공책 한 권', '연필 세 자루', '지우개', '크레파스', '줄넘기', '사탕 한 봉지', '색종이', '필통', '30cm 자', '스케치북', '구슬 한 줌', '딱지 열 장'];
// 거리(m) 문턱: 이 밑이면 그 말. 마지막은 그 밖
export const HEAT = [[4, 'hot'], [10, 'warm'], [22, 'mild'], [Infinity, 'cold']];

export function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const rng = seed => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const heat = d => HEAT.find(([m]) => d < m)[1];
export const daytime = h => h >= DAY_H[0] && h < DAY_H[1];

// 오늘 이 도시의 소풍 자리(이름순으로 줄 세운 뒤 도시+날짜 해시)
export function siteOf(sites, city, dayKey) {
  const L = sites.filter(s => s.city === city).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return L.length ? L[hash(`${city}|${dayKey}`) % L.length] : null;
}
// 쪽지 자리: 자리 둘레 HIDE_R 안, ok(x, z) 인 땅(없으면 null), 서로 6 m 넘게 떨어지게(안 되면 3 m)
export function slipsFor(site, dayKey, ok = null) {
  const r = rng(hash(`slip|${site.name}|${dayKey}`)), out = [];
  for (const gap of [6, 3]) {
    for (let i = 0; i < 200 && out.length < N; i++) {
      const a = r() * Math.PI * 2, d = 8 + r() * (HIDE_R - 8), x = site.x + Math.cos(a) * d, z = site.z + Math.sin(a) * d;
      if (ok && !ok(x, z)) continue;
      if (out.some(s => Math.hypot(s.x - x, s.z - z) < gap)) continue;
      out.push({ i: out.length, x, z, yaw: r() * Math.PI, prize: PRIZES[Math.floor(r() * PRIZES.length)] });
    }
    if (out.length === N) break;
  }
  return out.length === N ? out : null;
}

export function createPicnic(saved) {
  if (!saved.picnic || typeof saved.picnic !== 'object' || Array.isArray(saved.picnic)) saved.picnic = {};
  const S = saved.picnic;
  for (const k of ['days', 'done', 'prizes']) if (!S[k] || typeof S[k] !== 'object' || Array.isArray(S[k])) S[k] = {};
  const key = (city, day) => `${city}|${day}`;
  const found = (city, day) => (Array.isArray(S.days[key(city, day)]) ? S.days[key(city, day)] : []);
  // 오래된 날 지우기(KEEP_DAYS 넘게 지난 days 칸; done 은 남김)
  function prune(today) {
    const t = Date.parse(today + 'T00:00:00Z');
    for (const k of Object.keys(S.days)) { const d = Date.parse(k.split('|')[1] + 'T00:00:00Z'); if (!(t - d <= KEEP_DAYS * 864e5)) delete S.days[k]; }
  }
  // 폴마다: o = { city, day, slips, x, z, now }. 돌려줌 null 또는 { type: pick, slip, left, all }
  function step(o) {
    if (!o?.city || !o.slips) return null;
    const got = found(o.city, o.day);
    for (const s of o.slips) {
      if (got.includes(s.i) || Math.hypot(s.x - o.x, s.z - o.z) > PICK_R) continue;
      const arr = S.days[key(o.city, o.day)] = [...got, s.i];
      S.prizes[s.prize] = (S.prizes[s.prize] || 0) + 1;
      const left = N - arr.length, all = left === 0 && !S.done[key(o.city, o.day)];
      if (all) S.done[key(o.city, o.day)] = o.now;
      return { type: 'pick', slip: s, left, all };
    }
    return null;
  }
  // 남은 쪽지 가운데 가장 가까운 것까지 m(없으면 null)
  function nearest(city, day, slips, x, z) {
    const got = found(city, day); let best = null;
    for (const s of slips || []) { if (got.includes(s.i)) continue; const d = Math.hypot(s.x - x, s.z - z); if (best == null || d < best) best = d; }
    return best;
  }
  const doneCities = () => [...new Set(Object.keys(S.done).map(k => k.split('|')[0]))];
  return { step, nearest, found, prune, doneCities, saved: S };
}

// 쪽지 하나 = 납작한 돌 + 밑에 삐져나온 흰 쪽지(InstancedMesh 칸 둘): [가로, 높이, 길이, x, y, z, 색 키]
export const SLIP_PARTS = [[.34, .12, .26, 0, .06, 0, 'stone'], [.16, .01, .12, .14, .005, .1, 'paper']];
export const SLIP_COL = { stone: 0x8b8d87, paper: 0xfafaf5 };
