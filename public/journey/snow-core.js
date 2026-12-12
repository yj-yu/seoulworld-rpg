// 눈사람 만들기 (DOM 없음, three 없음, node 테스트 가능): 지방 도시(서울 빼고)에 눈이 올 때(날씨 snow) 빈 땅을 걸으며 눈을 굴림.
// 굴린 거리만큼 공이 커지고(R0 에서 m 마다 GROW, 몸통 R_MAX.body 까지, 머리 R_MAX.head 까지), 몸통을 놓은 뒤 머리를 굴려 몸통 HEAD_R 안에서 얹으면 완성.
// 한 폴에 JUMP_M 넘게 움직이면(순간 이동, 탈것) 그만큼은 굴린 것으로 치지 않음. 만든 눈사람은 MELT_H 시간 뒤 녹음(눈이 그쳐도 그 사이엔 남음).
// 도시마다 처음 완성하면 XP. 모양은 npc-places.js 눈사람 소품(공 두 개 + 코)의 비율을 따름
// saved.snow = { cities: { 도시: { t: 처음 만든 시각, h: 가장 큰 키 cm } }, made: 만든 수, men: [{ city, x, z, yaw, r1, r2, t }] }
export const R0 = .12, GROW = .01, R_MAX = { body: .55, head: .38 }, R_MIN = { body: .3, head: .2 }, HEAD_R = 4, JUMP_M = 15, MELT_H = 48, MAX_MEN = 20, SNOW_XP = 15;

// 키(cm): 몸통 지름 + 머리 지름(조금 눌려 얹힘 0.9)
export const heightCm = (r1, r2) => Math.round((r1 * 2 + r2 * 2 * .9) * 100);

export function createSnow(saved) {
  if (!saved.snow || typeof saved.snow !== 'object' || Array.isArray(saved.snow)) saved.snow = {};
  const S = saved.snow;
  if (!S.cities || typeof S.cities !== 'object' || Array.isArray(S.cities)) S.cities = {};
  if (!Number.isInteger(S.made) || S.made < 0) S.made = 0;
  if (!Array.isArray(S.men)) S.men = [];
  S.men = S.men.filter(m => m && typeof m.city === 'string' && [m.x, m.z, m.r1, m.r2, m.t].every(Number.isFinite));
  let roll = null;
  // 굴리기 시작(몸통부터)
  function start(city, x, z, now) {
    if (roll || !city) return null;
    roll = { city, phase: 'body', r: R0, x, z, body: null, t0: now };
    return roll;
  }
  // 폴마다: 눈이 오고 빈 땅이면(snowy) 움직인 거리만큼 굴림. 돌려줌 굴린 m
  function move(x, z, snowy) {
    if (!roll) return 0;
    const d = Math.hypot(x - roll.x, z - roll.z); roll.x = x; roll.z = z;
    if (!snowy || d > JUMP_M) return 0;
    roll.r = Math.min(R_MAX[roll.phase], roll.r + d * GROW);
    return d;
  }
  const canPlace = () => !!roll && roll.r >= R_MIN[roll.phase] - 1e-9;
  // 놓기: 몸통이면 그 자리(x, z)에 두고 머리 굴리기, 머리면 몸통 HEAD_R 안에서 얹어 완성
  function place(x, z, yaw, now) {
    if (!roll) return null;
    if (!canPlace()) return { type: 'small' };
    if (roll.phase === 'body') { roll.body = { x, z, r: roll.r, yaw }; roll.phase = 'head'; roll.r = R0; roll.x = x; roll.z = z; return { type: 'body' }; }
    if (Math.hypot(x - roll.body.x, z - roll.body.z) > HEAD_R) return { type: 'far' };
    const b = roll.body, man = { city: roll.city, x: b.x, z: b.z, yaw: b.yaw, r1: b.r, r2: roll.r, t: now }, h = heightCm(man.r1, man.r2);
    roll = null;
    S.men.push(man); if (S.men.length > MAX_MEN) S.men.splice(0, S.men.length - MAX_MEN);
    S.made++;
    const prev = S.cities[man.city], first = !prev, rec = !!prev && h > prev.h;
    if (first) S.cities[man.city] = { t: now, h }; else if (rec) prev.h = h;
    return { type: 'done', man, h, first, rec, n: Object.keys(S.cities).length };
  }
  const cancel = () => { const r = roll; roll = null; return r; };
  // 녹기: MELT_H 시간 지난 눈사람 지움. 돌려줌 지운 수
  function melt(now) { const n = S.men.length; S.men = S.men.filter(m => now - m.t < MELT_H * 36e5); return n - S.men.length; }
  // 녹는 정도 0(갓 만듦)~1(다 녹음): 크기를 조금씩 줄여 그림
  const melted = (m, now) => Math.min(1, Math.max(0, (now - m.t) / (MELT_H * 36e5)));
  const near = (x, z, R) => S.men.filter(m => Math.hypot(m.x - x, m.z - z) < R);
  return { start, move, canPlace, place, cancel, melt, melted, near, get roll() { return roll; }, saved: S };
}

// 눈사람 한 개를 구(반지름 1) InstancedMesh 칸으로: [크기 x, y, z, 가운데 x, y, z, 색 키] (r1 몸통, r2 머리 반지름에 맞춰 계산)
export function manParts(r1, r2) {
  const hy = r1 * 2 + r2 * .9, fz = r2 * .92;
  return [
    [r1, r1 * .96, r1, 0, r1 * .96, 0, 'snow'],
    [r2, r2, r2, 0, hy, 0, 'snow'],
    [.035, .035, .035, -r2 * .35, hy + r2 * .25, fz * .93, 'coal'],
    [.035, .035, .035, r2 * .35, hy + r2 * .25, fz * .93, 'coal'],
    [.04, .04, .16, 0, hy, fz + .1, 'carrot'],
    [.45, .025, .025, -(r1 + .3), r1 * 1.45, 0, 'twig'],
    [.45, .025, .025, r1 + .3, r1 * 1.45, 0, 'twig'],
  ];
}
export const PARTS_PER_MAN = 7;
export const SNOW_COL = { snow: 0xf4f7fb, coal: 0x1f2328, carrot: 0xe8772e, twig: 0x5a3d26 };
