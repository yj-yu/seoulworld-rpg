// 물가 낚시 (DOM 없음, three 없음, node 테스트 가능): 지방 도시(서울 빼고) 물가(skip-core nearWater)를 걸을 때 Shift+F(또는 단추)로 찌를 던지면
// WAIT_S 초 안팎 뒤 찌가 움직이고(입질), BITE_S 초 안에 Shift+F 로 챔질하면 한 마리. 너무 일찍 당기면 빈 바늘, 늦으면 놓침.
// 물 종류는 둘레 WIDE_R m 고리 WIDE_N 곳 가운데 물이 WIDE_MIN 곳 넘으면 '넓은 물'(바다,큰 하구), 아니면 '민물'(강,호수,저수지) 추정.
// 고기는 물 종류와 달(KST)에 맞는 것 가운데 무게(흔함)대로 고름. 크기는 범위 안 무작위. 모두 잡아 놓아 줌(가져가지 않음).
// 물고기 철,크기는 낚시 상식 수준의 게임 추정이며 실제 어종 분포,금어기와 다를 수 있음
// saved.fish = { log: { 이름: { n: 잡은 수, best: 가장 큰 cm, first: 처음 잡은 시각, city } }, casts: 던진 수 }
export const FISH_KEY = { label: 'Shift+F', code: 'KeyF', shift: true };
export const WAIT_S = [3, 11], BITE_S = 1.3, MAX_S = 40, FISH_XP = 10, WIDE_R = 250, WIDE_N = 16, WIDE_MIN = 10;
// [이름, 물(sea 넓은 물, fresh 민물), 잡히는 달(빈 배열은 늘), 크기 cm [작은, 큰], 흔함]
export const FISH = [
  ['고등어', 'sea', [6, 7, 8, 9, 10, 11], [20, 40], 3],
  ['전어', 'sea', [8, 9, 10, 11], [15, 28], 3],
  ['우럭', 'sea', [], [18, 45], 3],
  ['볼락', 'sea', [12, 1, 2, 3, 4, 5], [12, 28], 2],
  ['숭어', 'sea', [], [30, 70], 2],
  ['감성돔', 'sea', [9, 10, 11, 12, 1, 2], [25, 50], 1],
  ['학꽁치', 'sea', [10, 11, 12, 1, 2, 3], [20, 35], 2],
  ['망둥어', 'sea', [8, 9, 10, 11], [10, 25], 3],
  ['노래미', 'sea', [], [15, 35], 2],
  ['붕어', 'fresh', [], [10, 35], 4],
  ['잉어', 'fresh', [3, 4, 5, 6, 7, 8, 9, 10, 11], [30, 80], 2],
  ['피라미', 'fresh', [4, 5, 6, 7, 8, 9, 10], [8, 15], 4],
  ['끄리', 'fresh', [3, 4, 5, 6, 7, 8, 9, 10], [20, 40], 2],
  ['누치', 'fresh', [4, 5, 6, 7, 8, 9, 10], [20, 50], 2],
  ['메기', 'fresh', [5, 6, 7, 8, 9], [30, 70], 1],
  ['배스', 'fresh', [], [20, 50], 3],
  ['빙어', 'fresh', [12, 1, 2], [7, 13], 3],
];
export const WATER_NAME = { sea: '넓은 물', fresh: '민물' };

// 물 종류: 둘레 고리의 물 비율
export function waterKind(isWater, x, z) {
  if (typeof isWater !== 'function') return 'fresh';
  let n = 0;
  for (let k = 0; k < WIDE_N; k++) { const a = k * Math.PI * 2 / WIDE_N; if (isWater(x + Math.cos(a) * WIDE_R, z + Math.sin(a) * WIDE_R)) n++; }
  return n >= WIDE_MIN ? 'sea' : 'fresh';
}
export const fishIn = (kind, month) => FISH.filter(f => f[1] === kind && (!f[2].length || f[2].includes(month)));
export function pickFish(kind, month, rnd = () => Math.random()) {
  const L = fishIn(kind, month), tot = L.reduce((s, f) => s + f[4], 0);
  let r = rnd() * tot;
  for (const f of L) { r -= f[4]; if (r < 0) return f; }
  return L[L.length - 1];
}

export function createFishing(saved, rnd = () => Math.random()) {
  if (!saved.fish || typeof saved.fish !== 'object' || Array.isArray(saved.fish)) saved.fish = {};
  const S = saved.fish;
  if (!S.log || typeof S.log !== 'object' || Array.isArray(S.log)) S.log = {};
  if (!Number.isInteger(S.casts) || S.casts < 0) S.casts = 0;
  let line = null;
  // 던지기: { city, kind(sea|fresh), month }
  function cast(o, now) {
    if (line || !o?.city) return null;
    S.casts++;
    line = { city: o.city, kind: o.kind === 'sea' ? 'sea' : 'fresh', month: o.month, t0: now, bite: now + (WAIT_S[0] + rnd() * (WAIT_S[1] - WAIT_S[0])) * 1000, shown: false };
    return line;
  }
  function land(f, cm, now, city) {
    const [name] = f, prev = S.log[name], first = !prev;
    const e = prev || (S.log[name] = { n: 0, best: 0, first: now, city });
    e.n++; const rec = cm > e.best; if (rec) e.best = cm;
    return { first, rec: rec && !first, n: Object.keys(S.log).length };
  }
  // 챔질: 입질 전이면 early(빈 바늘), 입질 BITE_S 안이면 catch, 지나면 late
  function hook(now) {
    if (!line) return null;
    const l = line; line = null;
    if (now < l.bite) return { type: 'early', line: l };
    if (now > l.bite + BITE_S * 1000) return { type: 'late', line: l };
    const f = pickFish(l.kind, l.month, rnd), cm = Math.round(f[3][0] + rnd() * (f[3][1] - f[3][0]));
    return { type: 'catch', line: l, name: f[0], cm, ...land(f, cm, now, l.city) };
  }
  // 폴(또는 프레임)마다: 입질 시작이면 bite, 입질을 놓치면 late, 너무 오래면 끝
  function step(now) {
    if (!line) return null;
    if (now > line.bite + BITE_S * 1000) { const l = line; line = null; return { type: 'late', line: l }; }
    if (now >= line.bite && !line.shown) { line.shown = true; return { type: 'bite', line }; }
    if (now - line.t0 > MAX_S * 1000) { const l = line; line = null; return { type: 'late', line: l }; }
    return null;
  }
  const cancel = () => { const l = line; line = null; return l; };
  const biting = now => !!line && now >= line.bite && now <= line.bite + BITE_S * 1000;
  const caught = kind => FISH.filter(f => (!kind || f[1] === kind) && S.log[f[0]]).map(f => f[0]);
  return { cast, hook, step, cancel, biting, caught, get line() { return line; }, saved: S };
}

// 찌와 줄(InstancedMesh 3칸): [가로, 높이, 두께, x, y, 색 키]
export const FLOAT_PARTS = [[.06, .08, .06, 0, .06, 'top'], [.08, .06, .08, 0, 0, 'body']];
export const FLOAT_COL = { top: 0xe0443a, body: 0xf3f4f6, line: 0xd1d5db };
