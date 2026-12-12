// 가게 영업시간의 요일 차이 (public/lib/shop-hours.js, city-interact.json openDay): 은행은 토, 일, 공휴일 휴무, 의원은 토요일 오전,
// 약국은 일요일과 공휴일 휴무(단순화), 나머지는 평일 시간 그대로. 가게 카드(city-interact.js)와 자동 생활(will.js)이 같은 규칙.
// Run: node tests/shop-hours.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dayType, hoursFor, isOpenAt } from '../public/lib/shop-hours.js';

const J = JSON.parse(fs.readFileSync(new URL('../public/data/city-interact.json', import.meta.url)));
const at = s => Date.parse(s + 'T12:00:00+09:00');
const WED = at('2026-12-16'), SAT = at('2026-12-19'), SUN = at('2026-12-20'), XMAS = at('2026-12-25'), SAT_HOL = at('2026-08-15');
assert.deepEqual([WED, SAT, SUN, XMAS, SAT_HOL].map(t => dayType(t)), ['wd', 'sat', 'rest', 'rest', 'rest']);
assert.ok(isOpenAt('bank', 11, J, WED) && !isOpenAt('bank', 11, J, SAT) && !isOpenAt('bank', 11, J, XMAS));
assert.ok(isOpenAt('hosp', 11, J, SAT) && !isOpenAt('hosp', 14, J, SAT) && !isOpenAt('hosp', 11, J, SUN) && isOpenAt('hosp', 14, J, WED));
assert.ok(!isOpenAt('pharm', 11, J, SUN) && isOpenAt('pharm', 11, J, SAT));
assert.ok(isOpenAt('cafe', 11, J, SUN) && isOpenAt('pub', 0.5, J, SUN) && !isOpenAt('cafe', 23, J, WED));
assert.equal(hoursFor('bank', J, SUN), null); assert.deepEqual(hoursFor('bank', J, WED), J.open.bank);
assert.ok(isOpenAt('nothing-listed', 3, J, SUN));
globalThis.__game = { weekday: 0 }; assert.equal(dayType(WED), 'rest'); delete globalThis.__game;
for (const day of Object.values(J.openDay)) for (const k in day) assert.ok(k in J.open, k + ' 평일 시간이 있는 업종');
assert.ok(J.t.closedDay);
// 설날, 추석 당일: 동네 식당, 미용실은 쉬고, 편의점(시간 없음)과 PC방은 그대로, 연휴 앞뒤 날은 보통 휴일
const { lunarDay } = await import('../public/lib/shop-hours.js');
const SEOL = at('2027-02-07'), SEOL_EVE = at('2027-02-06'), CHU_GAE = at('2028-10-03');
assert.ok(lunarDay(SEOL) && !lunarDay(SEOL_EVE) && lunarDay(CHU_GAE) && !lunarDay(XMAS));
assert.ok(!isOpenAt('food', 13, J, SEOL) && !isOpenAt('hair', 13, J, SEOL) && isOpenAt('pc', 13, J, SEOL) && isOpenAt('conv', 13, J, SEOL));
assert.ok(isOpenAt('food', 13, J, SEOL_EVE) && isOpenAt('hair', 13, J, SEOL_EVE) && !isOpenAt('chicken', 13, J, SEOL) && isOpenAt('chicken', 19, J, SEOL));
globalThis.__game = { weekday: 0 }; assert.equal(lunarDay(SEOL), false, 'checks with a set weekday: no lunar holiday'); delete globalThis.__game;
const src = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
assert.match(src('public/interact/city-interact.js'), /isOpenAt\(k, hourNow\(\), J[,)]/);
assert.match(src('public/npc/will.js'), /isOpenAt\(k, h, ci[,)]/);
assert.match(src('public/npc/npc-life.js'), /openDay: cj\.openDay/);
console.log('ok: 은행, 의원, 약국의 요일별 영업, 가게 카드와 자동 생활이 같은 규칙');
// 당번 약국: 일요일, 공휴일에 약국 몇 곳(DUTY.share 안팎)은 가게 열쇠와 날짜로 돌아가며 연다. 평일, 토요일은 원래 시간
{
  const { dutyPharm, DUTY } = await import('../public/lib/shop-hours.js');
  const sun = Date.parse('2027-03-07T03:00:00Z'), sun2 = Date.parse('2027-03-14T03:00:00Z'), ids = Array.from({ length: 2000 }, (_, i) => '약국' + i + '@' + i * 7 + ',3');
  const open = ids.filter(id => isOpenAt('pharm', 12, J, sun, id)).length;
  assert.ok(Math.abs(open / ids.length - DUTY.share) < 0.03, `duty share ${open}`);
  assert.ok(!isOpenAt('pharm', 12, J, sun), 'without a shop id the pharmacy is closed on Sunday');
  assert.ok(ids.some(id => dutyPharm(id, sun) !== dutyPharm(id, sun2)), 'the duty rotates by date');
  const d = ids.find(id => dutyPharm(id, sun)); assert.ok(isOpenAt('pharm', 10, J, sun, d) && !isOpenAt('pharm', 22, J, sun, d));
  assert.match(fs.readFileSync('public/interact/city-interact.js', 'utf8'), /isOpen = \(k, c\) => isOpenAt\(k, hourNow\(\), J, Date\.now\(\), c \? c\.name/);
  assert.match(fs.readFileSync('public/npc/will.js', 'utf8'), /isOpenAt\(k, h, ci, Date\.now\(\), name \+ '@'/);
  console.log('[PASS] duty pharmacies on Sundays and holidays');
}
// 의원 점심시간: 평일 13~14시 진료 쉼 (토요일 오전 진료, 다른 업종은 그대로), 가게 카드 문구
{
  const { LUNCH } = await import('../public/lib/shop-hours.js');
  const wed = Date.parse('2027-03-03T03:00:00Z'), sat = Date.parse('2027-03-06T03:00:00Z');
  assert.deepEqual(LUNCH.hosp, [13, 14]);
  assert.ok(isOpenAt('hosp', 11, J, wed) && !isOpenAt('hosp', 13.5, J, wed) && isOpenAt('hosp', 14.2, J, wed));
  assert.ok(isOpenAt('pharm', 13.5, J, wed) && isOpenAt('hosp', 12.5, J, sat));
  assert.ok(J.t.closedLunch.includes('{a}'));
  assert.match(fs.readFileSync('public/interact/city-interact.js', 'utf8'), /fmt\(LUNCH\[k\] \? T\.closedLunch : T\.closedBreak, \{ a: lb\[0\], b: lb\[1\] \}\)/);
  console.log('[PASS] clinic lunch break');
}
// 식당 브레이크 타임: 밥집, 고깃집, 면집 약 30%가 15~17시 쉼 (가게 열쇠로), 카페와 열쇠 없는 가게는 그대로
{
  const { BREAK } = await import('../public/lib/shop-hours.js');
  const wed = Date.parse('2027-03-03T03:00:00Z'), ids = Array.from({ length: 2000 }, (_, i) => '식당' + i + '@' + i * 5 + ',9');
  const shut = ids.filter(id => !isOpenAt('food', 16, J, wed, id)).length;
  assert.ok(Math.abs(shut / ids.length - BREAK.share) < 0.03, `break share ${shut}`);
  assert.ok(ids.every(id => isOpenAt('food', 18, J, wed, id)) && ids.every(id => isOpenAt('cafe', 16, J, wed, id)) && isOpenAt('food', 16, J, wed));
  assert.ok(J.t.closedBreak.includes('{b}'));
  console.log('[PASS] restaurant break time');
}
