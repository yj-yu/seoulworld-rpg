// 가게 영업시간(지방 1층 가게 셔터,유리를 시각으로): town-fronts.js, shop-fronts.js가 그릴 때 씀. 절차적 추정(실측 아님: 업종별 영업시간 자료 없음)
// [gpu-a shots-1213-y 충장로 2, 동성로 2] 금요일 21시 번화가 1층이 거의 모두 셔터였음: 두 층이 '밤'(상가 재질 발광 > 0.8)이면 셔터를 내렸기 때문
// 시각 = 게임 시계 globalThis.__game.clockH()(src/weather.js와 같은 시계). 없으면(노드 검사, 시계 전) null: 부르는 쪽은 예전 밤 규칙 그대로
// 가게 열쇠 = 벽 방향 자리(yaw에 직각인 좌표 x cos yaw − z sin yaw, 0.25 m 반올림)와 yaw: 같은 칸 유리,셔터는 벽에서 떨어진 거리만 달라 같은 열쇠(같은 영업시간)
//   town-fronts 띠 칸 유리 부품(st)은 그 칸 shop-fronts 셔터의 그 좌표를 hk로 가짐(부품이 벽 따라 흩어져도 셔터와 같은 열쇠)
// shop-fronts 칸과 town-fronts 띠 칸 부품은 늘 도심 시각(closesAt(r, true)): 두 층이 같은 칸에서 같은 시각에 열고 닫음
// 영업: OPEN시 ~ 닫는 시각. 도심(같은 층 가게 칸 흔적이 60 m 네모 안 DENSE개 이상): ALLDAY(10 %)는 24시간, 나머지 21.5 ~ 23.5시(열쇠 해시로 고르게)
//   읍내(그보다 성김): 5 %만 24시간, 나머지 19.5 ~ 21.5시. 자정 넘어 OPEN시 전은 24시간 가게만 염
// 번들 밖 모듈(public/props, totalJS 밖): 두 층이 import로 같이 받음
export const OPEN = 10, DT_CL = [21.5, 23.5], TOWN_CL = [19.5, 21.5], ALLDAY = [0.1, 0.05], DENSE = 24, CELL = 20;

// 게임 시각(0 ~ 24) 또는 null
export function clockHour() {
  const h = globalThis.__game?.clockH?.();
  return typeof h === 'number' && h >= 0 && h <= 24 ? h % 24 : null;
}

const fract = v => v - Math.floor(v);
// 가게 열쇠 해시(0 ~ 1)
export function shopKey(it) {
  const s = Math.sin(it.yaw), c = Math.cos(it.yaw), a = Math.round((it.hk ?? it.x * c - it.z * s) * 4) / 4;
  return fract(Math.sin(a * 12.9898 + it.yaw * 78.233 + 3.1) * 43758.5453);
}

// 닫는 시각: 24시간 가게는 Infinity
export function closesAt(r, dense) {
  const p = dense ? ALLDAY[0] : ALLDAY[1], [a, b] = dense ? DT_CL : TOWN_CL;
  return r < p ? Infinity : a + (r - p) / (1 - p) * (b - a);
}
export const isOpen = (h, cl) => cl === Infinity || h >= OPEN && h < cl;

// items 가운데 pick(it)인 가게 칸 항목마다 닫는 시각 Map(it → cl). 도심 = 그 칸 CELL m 격자 3 × 3(60 m) 안 dense(it) 항목(가게 칸 흔적) DENSE개 이상
export function closingTimes(items, pick, dense = pick) {
  const P = items.filter(pick), g = new Map(), k = (i, j) => i * 65536 + j;
  for (const it of items.filter(dense)) { const q = k(Math.floor(it.x / CELL), Math.floor(it.z / CELL)); g.set(q, (g.get(q) || 0) + 1); }
  const out = new Map();
  for (const it of P) {
    const i = Math.floor(it.x / CELL), j = Math.floor(it.z / CELL);
    let n = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) n += g.get(k(i + a, j + b)) || 0;
    out.set(it, closesAt(shopKey(it), n >= DENSE));
  }
  return out;
}
