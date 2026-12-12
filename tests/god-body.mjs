// 신과 몸 분리 (public/god/body.js): 깃들기와 돌아오기에서 몸 상태와 신 상태가 섞이지 않는지 본다.
import assert from 'node:assert/strict';
import { swap, seedOf, walletOf, skillsOf, SCOPE, STORE, load, KEEP } from '../public/god/body.js';

class Mem { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
const J = (ls, k) => JSON.parse(ls.getItem(k));
const ls = new Mem();
const LIFE = 'seoulworld-rpg.life.v1', PH = 'seoulworld-rpg.phone.v1', QK = 'seoulworld.quests.v1', MEM = 'seoulsim.nim.key.mem';

// 나의 캐릭터: 욕구, 돈, 연락처, 집 + 신의 것(경험치, 탐험, 폰 설정)
ls.setItem(LIFE, JSON.stringify({ n: { hun: 11 }, sk: { cook: 999 } }));
ls.setItem(PH, JSON.stringify({ ct: [{ u: 'x', n: '가' }], home: { name: '내 집', x: 1, z: 2 }, wall: 3, shots: [1, 2] }));
ls.setItem(QK, JSON.stringify({ xp: 500, won: 77000, visited: { a: 1 } }));
ls.setItem(MEM, JSON.stringify({ x: { a: 0.9, m: [], c: [] } }));

const A = { uuid: 'aaaa', displayName: '김가람', age: 44, occupation: '조리사', education_level: '4년제 대학교', anchors: { home: { lat: 37.5, lon: 127, label: '마포구 망원동' } }, rel: [['bbbb', 'f', 0.9], ['cccc', 'c', 0.5], ['gone', 'n', 0.5]] };
const people = { bbbb: { displayName: '이보라' }, cccc: { displayName: '박철' } };
const ctx = { find: u => people[u], toXZ: (la, lo) => [lo * 10, la * 10] };

// 1) 처음 깃들기: 시민 몸의 시작값이 풀리고, 신의 것은 그대로
let r = swap(ls, A.uuid, () => seedOf(A, ctx, 1e12), 1e12);
assert.equal(r.fresh, true); assert.equal(r.prev, 'me');
assert.equal(J(ls, QK).xp, 500, '경험치는 신의 것'); assert.deepEqual(J(ls, QK).visited, { a: 1 }, '탐험 기록은 신의 것');
assert.equal(J(ls, QK).won, walletOf(A, 1e12), '지갑은 시민 몸의 것');
assert.equal(J(ls, PH).wall, 3, '폰 배경은 신의 설정'); assert.equal(J(ls, PH).shots.length, 2, '사진은 신의 것');
assert.deepEqual(J(ls, PH).ct.map(c => [c.u, c.r]), [['bbbb', 'f'], ['cccc', 'c']], '연락처는 그 시민의 실제 관계 (못 찾는 사람은 뺀다)');
assert.equal(J(ls, PH).home.name, '마포구 망원동', '집은 그 시민의 집');
assert.ok(J(ls, MEM).bbbb.a > J(ls, MEM).cccc.a && J(ls, MEM).cccc.a > 0, '친구가 동료보다 더 반긴다');
assert.equal(J(ls, MEM).x, undefined, '나의 캐릭터와 친했던 시민이 이 몸을 알아보지 않는다');
assert.equal(J(ls, LIFE).n, undefined, '욕구는 새로 (psyche 시작값은 npc-ui가 넣는다)');
assert.ok(J(ls, LIFE).sk.cook >= 320 && J(ls, LIFE).sk.cook !== 999, '능력은 그 시민의 직업에서');

// 2) 시민 몸에서 돈을 쓰고 욕구가 바뀐 뒤 돌아오기: 나의 캐릭터 것이 그대로 돌아온다
const q = J(ls, QK); q.won -= 5000; q.xp += 40; ls.setItem(QK, JSON.stringify(q));
ls.setItem(LIFE, JSON.stringify({ ...J(ls, LIFE), n: { hun: 55 } }));
r = swap(ls, 'me', null, 1e12 + 36e5);
assert.equal(r.fresh, false);
assert.equal(J(ls, QK).won, 77000, '나의 지갑'); assert.equal(J(ls, QK).xp, 540, '시민 몸으로 번 경험치도 신에게 남는다');
assert.equal(J(ls, LIFE).n.hun, 11); assert.equal(J(ls, LIFE).sk.cook, 999);
assert.equal(J(ls, PH).home.name, '내 집'); assert.equal(J(ls, PH).ct[0].u, 'x'); assert.equal(J(ls, MEM).x.a, 0.9);

// 3) 같은 시민에게 다시: 떠날 때 그대로 (fresh 아님), 떠나 있던 시간
r = swap(ls, A.uuid, () => { throw Error('다시 깃들 때 seed 하면 안 된다'); }, 1e12 + 3 * 36e5);
assert.equal(r.fresh, false); assert.equal(Math.round(r.away), 2);
assert.equal(J(ls, LIFE).n.hun, 55); assert.equal(J(ls, QK).won, walletOf(A, 1e12) - 5000);

// 4) 같은 몸으로 바꾸기는 아무것도 하지 않는다
assert.equal(swap(ls, A.uuid, null).same, true);

// 5) 오래된 시민 몸은 KEEP 개까지만, 'me' 는 늘 남는다
for (let i = 0; i < KEEP + 5; i++) swap(ls, 'u' + i, () => ({}), 2e12 + i);
const s = load(ls);
assert.ok(s.by.me, 'me 는 지우지 않는다'); assert.ok(Object.keys(s.by).length <= KEEP + 2);
assert.equal(s.cur, 'u' + (KEEP + 4));
// 한 몸의 값은 한 곳에만: 지금 몸 칸은 비워 두고 저장 키에 둔다
assert.equal(s.by[s.cur].d, null);
assert.ok(STORE && Object.keys(SCOPE).length === 8);

// 6) 지갑, 능력 추정의 범위
assert.ok(walletOf({ uuid: 'z', age: 22, occupation: '대학생' }) <= 260000);
{ const w = walletOf({ uuid: 'z', age: 45, occupation: '사무원', family_type: '혼자 거주' }); assert.ok(w >= 3e5 && w <= 2.2e6, '1인 가구 직장인의 생활비 통장'); }
{ const { monthOf, hhSpend } = await import('../public/god/body.js');
  assert.ok(Math.abs(hhSpend(1) / 1e4 - 168) < 3, '1인 가구 소비지출 (2023 163만원을 2024로)');
  const one = monthOf({ age: 41, occupation: '사무원', family_type: '혼자 거주' }), fam = monthOf({ age: 41, occupation: '사무원', family_type: '배우자,자녀와 거주' });
  assert.ok(one.C <= fam.C, '혼자 사는 사람이 가족 가구보다 더 쓰지 않는다');
  /* 맞벌이: 확률은 연령대 비율, 맞벌이면 배우자와 나눠서 외벌이보다 덜 낸다, 벌지 않는 쪽은 용돈만큼 */
  let dual = 0, dC = 0, sC = 0, nd = 0, ns = 0;
  for (let i = 0; i < 2000; i++) { const m = monthOf({ uuid: 'u' + i, age: 41, occupation: '사무원', family_type: '배우자,자녀와 거주' }); if (m.sp.work) { dual++; dC += m.C; nd++; } else { sC += m.C; ns++; } }
  assert.ok(Math.abs(dual / 2000 - 0.592) < 0.04, '40대 맞벌이 비율 ' + dual / 2000);
  assert.ok(dC / nd < sC / ns, '맞벌이 가구의 한 사람은 외벌이 가장보다 생활비를 덜 낸다');
  const hm = monthOf({ uuid: 'h', age: 41, occupation: '주부', family_type: '배우자,자녀와 거주' });
  assert.ok(hm.sp.work && hm.C < 6e5, '벌지 않는 배우자 몸은 가구 생활비를 다 내지 않는다');
  assert.equal(one.sp, null); }
assert.deepEqual(Object.keys(skillsOf({ age: 40, occupation: '사무 보조원' })), []);
console.log('god-body: ok');

// 7) 가족(가구 유형 추정)과 떠나 있던 동안의 지갑
const { familyOf, settleWallet } = await import('../public/god/body.js');
const fam = (ft, age, sex = '남자') => familyOf({ family_type: ft, age, sex }).map(x => x.l).join(',');
assert.equal(fam('혼자 거주', 30), '');
assert.equal(fam('자녀와 거주 (한부모)', 51, '여자'), '첫째', '한부모를 부모로 읽지 않는다');
assert.equal(fam('배우자,자녀와 거주', 41), '아내,첫째');
assert.equal(fam('배우자와 거주', 70, '여자'), '남편');
assert.equal(fam('부모와 동거', 26), '엄마,아빠');
assert.equal(fam('손자녀와 거주', 77, '여자'), '손주', '손자녀를 자녀로 세지 않는다');
const C = { uuid: 'w1', age: 45, occupation: '사무원' };
const day = (m, d) => Date.UTC(2026, m, d, 3); // KST 정오
const noPay = settleWallet(C, 500000, 48, day(10, 12));
assert.equal(noPay.pay, 0); assert.equal(noPay.inc, 0); assert.ok(noPay.out > 0 && noPay.w < 500000, '월급날이 없으면 생활비만 나간다');
const pay = settleWallet(C, 100000, 72, day(10, 26));
assert.equal(pay.pay, 1, '25일을 지나면 월급이 한 번'); assert.ok(pay.w > 100000 && pay.save > 0 && pay.inc > pay.save);
const broke = settleWallet(C, 1000, 24 * 10, day(10, 12));
assert.equal(broke.w, 0, '바닥나면 더 쓰지 않는다'); assert.ok(broke.out <= 1000 + 1);
assert.ok(walletOf(C, day(10, 26)) > walletOf(C, day(10, 23)), '월급 직후 지갑이 월급 직전보다 두둑하다');
console.log('god-body family and wallet: ok');

// 8) 가족 시민 (family.js): 이름, 일과, 집에 있는 시간이 한 가지 일과에서
{
  const F = await import('../public/god/family.js');
  const fs = await import('node:fs');
  const C = JSON.parse(fs.readFileSync(new URL('../public/data/npc/seoul-citizens.json', import.meta.url))).citizens;
  const R = JSON.parse(fs.readFileSync(new URL('../public/data/npc/routines.json', import.meta.url)));
  for (const c of C) { c.plan = c.planW = R.plans?.[c.uuid]; c.planR = R.plansRest?.[c.uuid]; }
  const n = { uuid: 'tst', displayName: '김승익', age: 41, sex: '남자', family_type: '배우자,자녀와 거주', anchors: { home: { lat: 37.59, lon: 126.96, label: '집' }, shelter: { lat: 37.58, lon: 126.96, label: '역' }, leisure: { lat: 37.58, lon: 126.97, label: '공원' } } };
  const L = F.famCitizens(n, C), L2 = F.famCitizens(n, [...C, ...L]);
  assert.equal(L.length, 2);
  assert.deepEqual(L.map(c => c.displayName), L2.map(c => c.displayName), '가족 시민이 섞인 목록으로 다시 만들어도 같은 사람');
  const [sp, ch] = L;
  assert.ok(sp.displayName[0] !== '김', '배우자는 다른 성');
  assert.equal(ch.displayName[0], '김', '아이는 아버지 성');
  assert.ok(ch.age < 13 && ch.occupation === '학생' && ch.anchors.home.lat === 37.59, '아이는 같은 집에서 학교에 다닌다');
  assert.ok(!F.famHomeAt(ch, 10) && F.famHomeAt(ch, 22) && F.famHomeAt(ch, 3), '아이는 오전에 학교, 밤에 집');
  const w = F.homeWins(ch); assert.ok(w.length === 2 && w[0][0] === 0 && w[1][1] === 24, '집에 있는 시간대 둘 (밤, 저녁)');
  const rest = F.famCitizens(n, C, { rest: true })[1]; assert.ok(F.famHomeAt(rest, 9) && !F.famHomeAt(rest, 11), '쉬는 날 아이는 아침 집, 오전 공원');
  const mom = F.famCitizens({ ...n, uuid: 'tst2', displayName: '박지영', sex: '여자' }, C)[1]; assert.equal(mom.displayName[0], F.famCitizens({ ...n, uuid: 'tst2', displayName: '박지영', sex: '여자' }, C)[0].displayName[0], '엄마 몸의 아이는 남편 성');
  assert.ok(sp.rel.some(r => r[0] === ch.uuid) && ch.rel.some(r => r[0] === n.uuid), '가족끼리, 그리고 그 몸과 아는 사이');
  /* 자기 마음: 거리 시민과 같은 psyche 모형이 가족 시민에도 돈다 (성격은 그 사람 uuid에서, 일과에서 근로, 통근 시간) */
  const PS = await import('../public/npc/psyche.js'), P = JSON.parse(fs.readFileSync(new URL('../public/data/npc/psyche.json', import.meta.url)));
  const d = PS.fromNpc(sp), pr = PS.profile(P, d);
  assert.ok(Number.isFinite(pr.ls) && pr.b5?.length === 5 || Number.isFinite(pr.ls), '배우자 시민의 마음 상태');
  assert.notDeepEqual(PS.bigFive(P, PS.hashStr(sp.uuid), sp.age, 1), PS.bigFive(P, PS.hashStr(ch.uuid), sp.age, 1), '사람마다 다른 성격');
  console.log('god-body family citizens: ok');
}

// 9) 내가 한 일(시민의 기억)과 동네 소문은 몸의 것, 몸 저장에는 크기 상한
{
  const { BUDGET } = await import('../public/god/body.js');
  const L2 = new Mem(), DEED = 'seoulsim.nim.key.deed', REP = 'seoulsim.nim.key.rep';
  L2.setItem(DEED, JSON.stringify({ u1: ['x', '', 1] })); L2.setItem(REP, JSON.stringify({ 마포구: { k: 'x', t: 1 } }));
  swap(L2, 'p1', () => ({}), 1e12);
  assert.equal(L2.getItem(DEED), null, '새 몸은 내가 차로 친 일을 모른다'); assert.equal(L2.getItem(REP), null, '새 몸에는 동네 소문이 없다');
  swap(L2, 'me', null, 1e12 + 1);
  assert.deepEqual(J(L2, DEED), { u1: ['x', '', 1] }, '돌아오면 내 몸의 기억이 그대로');
  /* 큰 몸 저장: 상한을 넘으면 오래된 시민 몸부터 잊는다 */
  const L3 = new Mem(), big = 'ㄱ'.repeat(150000);
  for (let i = 0; i < 6; i++) { L3.setItem('seoulworld-rpg.psy.v1', JSON.stringify({ b: big })); swap(L3, 'q' + i, () => ({ 'seoulworld-rpg.psy.v1': { b: big } }), 1e12 + i * 10); }
  const S3 = L3.getItem(STORE);
  assert.ok(S3.length <= BUDGET, '몸 저장 크기 ' + S3.length);
  assert.ok(J(L3, STORE).by.me && J(L3, STORE).by.q5, '나와 지금 몸은 남는다');
  console.log('god-body deeds and budget: ok');
}
