// 돌탑 쌓기(public/journey/stone-core.js, city-discovery.js checkStone,stoneAct,stoneCard, quests.js J 카드): 지방 도시 숲,공원,바위 땅에서
// 흔들리는 돌을 '올리기' 단추로 하나씩 얹음(가운데 가까우면 얹히고 빗나가면 굴러떨어지고 끝). 돌 3개 넘는 탑은 세상에 남고 도시마다 처음 +XP.
// 실제 three 로 InstancedMesh 1개, 쌓는 동안,떨어지는 동안만 프레임
// Run: node tests/stone-towers.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';

const rd = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const { createStones, swayAt, swingOf, radiusOf, heightCm, R0, SHRINK, TOL, MAX_STONES, MIN_STONES, NEAR_M, MAX_TOWERS, STONE_XP, FALL_S, FLAT, STONE_COVER } = await import('../public/journey/stone-core.js');

// 흔들리는 돌이 가장 가운데(또는 가장 바깥)일 때의 시각
const bestAt = (b, worst = false) => { const w = swingOf(b.seed, b.s.length); let best = null; for (let t = b.t0; t < b.t0 + w.period * 1000; t += 2) { const o = Math.abs(swayAt(b, t)[2]); if (!best || (worst ? o > best[1] : o < best[1])) best = [t, o]; } return best[0]; };

// 1. 규칙
{
  assert.deepEqual([...STONE_COVER].sort(), [1, 2, 6], 'forest, park, rock');
  assert.ok(Math.abs(radiusOf(0) - R0) < 1e-12 && Math.abs(radiusOf(3) - R0 * SHRINK ** 3) < 1e-12);
  // 위로 갈수록 빠르게, 폭은 아래 돌 반지름에 비례(안전 구간은 늘 있음)
  for (let k = 1; k < MAX_STONES; k++) { const a = swingOf('s', k), b = swingOf('s', k + 1); assert.ok(b.period <= a.period); assert.ok(a.amp > radiusOf(k - 1) * TOL, 'missing is possible'); }
  assert.ok(swingOf('s', 1).period > 1.3 && swingOf('s', 11).period < .75);
  // 같은 씨앗이면 같은 흔들림
  const b0 = { seed: 'q', s: [[0, 0, R0, 0]], t0: 0 }; assert.deepEqual(swayAt(b0, 777), swayAt({ ...b0 }, 777));
  const sv = {}, st = createStones(sv);
  assert.equal(st.drop(0), null); assert.equal(st.start('busan', 10, 20, 1000).type, 'start'); assert.equal(st.start('busan', 0, 0, 1000), null, 'one at a time');
  assert.equal(st.build.s.length, 1, 'base stone laid');
  // 가운데에 맞춰 얹기
  let e = st.drop(bestAt(st.build)); assert.equal(e.type, 'on'); assert.equal(st.build.s.length, 2); assert.ok(Math.abs(e.off) <= radiusOf(0) * TOL);
  e = st.drop(bestAt(st.build)); assert.equal(e.type, 'on');
  // 바깥에서 누르면 떨어짐: 돌 3개라 탑은 남음
  const worst = bestAt(st.build, true); e = st.drop(worst);
  assert.equal(e.type, 'fell'); assert.ok(Math.abs(e.off) > radiusOf(2) * TOL); assert.ok(e.kept && e.first && e.n === 3); assert.equal(st.build, null);
  assert.equal(sv.stones.towers.length, 1); assert.deepEqual(sv.stones.cities.busan.n, 3);
  assert.equal(e.h, heightCm(e.tower.s)); assert.equal(e.h, Math.round((R0 + R0 * SHRINK + R0 * SHRINK ** 2) * 2 * FLAT * 100));
  // 돌 2개에서 떨어지면 안 남음
  st.start('busan', 0, 0, 5000); st.drop(bestAt(st.build)); e = st.drop(bestAt(st.build, true)); assert.equal(e.type, 'fell'); assert.equal(e.kept, false); assert.equal(sv.stones.towers.length, 1);
  // 끝까지(12개): 기록
  st.start('busan', 0, 0, 9000); for (let k = 1; k < MAX_STONES; k++) e = st.drop(bestAt(st.build));
  assert.equal(e.type, 'done'); assert.ok(e.kept && !e.first && e.rec && e.n === MAX_STONES); assert.equal(sv.stones.cities.busan.n, MAX_STONES);
  // 다 쌓았어요: 3개 아래면 안 남음
  st.start('daegu', 0, 0, 1); st.drop(bestAt(st.build)); assert.equal(st.finish(2).kept, false); assert.equal(sv.stones.cities.daegu, undefined);
  // 쌓는 중 어긋남은 아래 돌 기준으로 누적
  st.start('daegu', 0, 0, 1); const t1 = bestAt(st.build) + 40; const [dx1, dz1] = swayAt(st.build, t1); st.drop(t1); assert.deepEqual(st.build.s[1].slice(0, 2), [dx1, dz1]);
  st.cancel(); assert.equal(st.build, null);
  // 개수 한도, 저장 고치기
  for (let i = 0; i < MAX_TOWERS + 3; i++) { st.start('ulsan', i, 0, i); st.drop(bestAt(st.build)); st.drop(bestAt(st.build)); st.finish(i); }
  assert.equal(sv.stones.towers.length, MAX_TOWERS);
  const bad = { stones: { cities: [], made: -2, towers: [null, { city: 'x', x: 1, z: 2, s: [[0, 0, .3, 0]] }, { city: 'y', x: 1, z: 2, s: [[0, 0, .3, 0], [0, 0, .2, 0], [0, 0, .1, 0]] }] } };
  createStones(bad); assert.deepEqual(bad.stones.cities, {}); assert.equal(bad.stones.made, 0); assert.equal(bad.stones.towers.length, 1);
}

// 2. 게임: 부산 해운대 근처 숲 땅, 실제 three
const O = JSON.parse(rd('public/chunks/manifest.json')).origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const [bx, bz] = toXZ(35.1631, 129.1636);
let T = Date.parse('2026-12-14T11:00:00+09:00'); Date.now = () => T;
const els = [];
const el = () => { const o = { classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, toggle() {}, contains(c) { return this.s.has(c); } }, setAttribute() {}, style: {}, innerHTML: '', appendChild() {}, remove() {}, addEventListener(t, f) { (o.on ||= {})[t] = f; } }; els.push(o); return o; };
globalThis.document = { createElement: el, getElementById: () => null, head: { appendChild() {} }, body: { appendChild() {}, classList: { toggle() {}, contains: () => false } }, documentElement: { style: { setProperty() {} } }, activeElement: null };
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {}; globalThis.setInterval = () => ({ unref() {} }); globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
const rafQ = []; globalThis.requestAnimationFrame = f => (rafQ.push(f), rafQ.length); globalThis.cancelAnimationFrame = () => { rafQ.length = 0; };
const scene = new THREE.Scene();
let road = () => false, cover = 1;
const G = { THREE, scene, st: { pos: { x: bx, z: bz }, mode: 'walk' }, env: { tod: 'noon' }, weather: { mode: 'clear' }, heightAt: () => 2, coverAt: () => cover, streamer: { collider: { kindAt: (x, z) => (road(x, z) ? 1 : 0), roofAt: () => -Infinity } }, traffic: { riding: null, agents: [] } };
const all = [], paid = [];
const { createCityDiscovery } = await import('../public/journey/city-discovery.js');
const cd = createCityDiscovery({ toast: m => all.push(m), toXZ, G, reward: (x, w) => paid.push([x, w]), teleport: () => {} });
const box = els.find(o => o.id === 'journey-stone'); assert.ok(box);
const walk = (dx, dz) => { G.st.pos = { x: G.st.pos.x + dx, z: G.st.pos.z + dz }; T += 1000; return cd.checkStone(G.st.pos.x, G.st.pos.z, T); };
const mesh = () => scene.getObjectByName('journey-stone');
// 콘크리트(0),물(3) 땅이나 차도면 안 뜸
cover = 0; assert.equal(walk(0, 1), false); assert.ok(!box.classList.contains('on'));
cover = 3; assert.equal(walk(0, 1), false);
cover = 1; road = () => true; assert.equal(walk(0, 1), false); road = () => false;
cover = 6; assert.equal(walk(0, 1), true); assert.ok(box.classList.contains('on') && box.innerHTML.includes('data-stone="start"'));
cover = 2; assert.equal(walk(0, 1), true);
// 시작: 발 앞 1.2 m(북쪽으로 걷는 중: +z)에 바닥 돌, 프레임
box.on.click({ target: { dataset: { stone: 'start' } } });
const b = cd.stones.build; assert.ok(b); assert.ok(Math.abs(b.x - G.st.pos.x) < 1e-6 && Math.abs(b.z - (G.st.pos.z + 1.2)) < 1e-6);
assert.equal(rafQ.length, 1, 'frames while stacking'); const m = mesh(); assert.ok(m?.isInstancedMesh); assert.equal(m.count, 2, 'base + swaying stone');
assert.ok(box.innerHTML.includes('🪨 돌탑 쌓는 중: 돌 1개') && box.innerHTML.includes('data-stone="finish" disabled'));
// 프레임마다 흔들리는 돌이 움직임
const pos = i => { const M = new THREE.Matrix4(); m.getMatrixAt(i, M); return new THREE.Vector3().setFromMatrixPosition(M); };
T += 200; rafQ.shift()(T); const p1 = pos(1); T += 300; rafQ.shift()(T); const p2 = pos(1); assert.ok(p1.distanceTo(p2) > .01, 'the stone sways');
assert.ok(Math.abs(p2.y - (2 + R0 * 2 * FLAT + radiusOf(1) * FLAT)) < 1e-4, 'swaying stone on top of the base');
// 가운데에서 두 번 올리기
T = bestAt(b); assert.equal(cd.stoneAct('drop', T).type, 'on'); T = bestAt(b); assert.equal(cd.stoneAct('drop', T).type, 'on');
assert.equal(m.count, 4); assert.ok(box.innerHTML.includes('🪨 돌탑 쌓는 중: 돌 3개') && !box.innerHTML.includes('data-stone="finish" disabled'));
// 돌 크기: 위로 갈수록 작음
const sc = i => { const M = new THREE.Matrix4(), s = new THREE.Vector3(); m.getMatrixAt(i, M); M.decompose(new THREE.Vector3(), new THREE.Quaternion(), s); return s; };
assert.ok(sc(0).z > sc(1).z && sc(1).z > sc(2).z); assert.ok(Math.abs(sc(0).y - R0 * FLAT) < 1e-5);
// 빗나가게 누름: 떨어지는 돌, 탑(돌 3개)은 남고 첫 XP
T = bestAt(b, true); const ev = cd.stoneAct('drop', T); assert.equal(ev.type, 'fell'); assert.ok(ev.kept && ev.first);
assert.deepEqual(all, [`🪨 부산 첫 돌탑: 돌 3개 +${STONE_XP} XP`]); assert.deepEqual(paid, [[STONE_XP, 0]]);
assert.ok(box.innerHTML.includes('🪨 돌이 굴러떨어졌어요') && box.innerHTML.includes(`돌 3개`));
assert.equal(m.count, 4, 'tower 3 + falling stone'); assert.equal(rafQ.length, 1, 'frames while it falls');
const f0 = pos(3); T += 400; rafQ.shift()(T); const f1 = pos(3); assert.ok(f1.y < f0.y, 'falls down');
T += (FALL_S * 1000); rafQ.shift()(T); assert.equal(m.count, 3, 'fallen stone gone'); assert.equal(rafQ.length, 0, 'no frames after');
assert.ok(JSON.parse([...mem.values()].find(v => v.includes('"stones"'))).stones.towers.length === 1, 'saved');
// 탑은 남음: 멀어지면 치우고 돌아오면 다시
T += 6000; walk(0, 1); assert.equal(mesh()?.count, 3); assert.ok(!box.innerHTML.includes('굴러떨어졌어요'));
G.st.pos = { x: bx + 400, z: bz }; walk(0, 0); assert.equal(mesh(), undefined, 'disposed when far');
G.st.pos = { x: bx, z: bz }; walk(0, 1); assert.equal(mesh()?.count, 3);
// 두 번째 탑: 다 쌓았어요(돌 4개), 처음이 아니라 토스트 없음, 기록
cd.stoneAct('start'); const b2 = cd.stones.build; for (let i = 0; i < 3; i++) { T = bestAt(b2); cd.stoneAct('drop', T); }
const e2 = cd.stoneAct('finish', T + 10); assert.ok(e2.kept && !e2.first && e2.rec && e2.n === 4); assert.equal(all.length, 1);
assert.ok(box.innerHTML.includes('🪨 돌탑 완성!') && box.innerHTML.includes('이 도시 가장 높은 돌탑')); assert.equal(rafQ.length, 0); assert.equal(mesh().count, 7);
// 멀리 가면 두고 옴(돌 3개 넘으면 남음), 차 타면 두고 옴
T += 6000; walk(0, 1); cd.stoneAct('start'); const b3 = cd.stones.build; for (let i = 0; i < 2; i++) { T = bestAt(b3); cd.stoneAct('drop', T); }
G.st.pos = { x: G.st.pos.x + NEAR_M * 2 + 1, z: G.st.pos.z }; walk(0, 0); assert.equal(cd.stones.build, null); assert.ok(box.innerHTML.includes('🪨 쌓던 돌탑을 두고 왔어요')); assert.equal(rafQ.length, 0);
T += 6000; walk(0, 1); cd.stoneAct('start'); G.traffic.riding = { id: 1 }; walk(0, 0); assert.equal(cd.stones.build, null); assert.ok(box.innerHTML.includes('🪨 쌓던 돌을 두고 왔어요')); G.traffic.riding = null;
// 그만두기
T += 6000; walk(0, 1); cd.stoneAct('start'); box.on.click({ target: { dataset: { stone: 'stop' } } }); assert.equal(cd.stones.build, null); assert.equal(rafQ.length, 0);
assert.equal(cd.stones.saved.towers.length, 3);
// 서울에서는 안 됨
G.st.pos = { x: 0, z: 0 }; assert.equal(walk(0, 1), false);
const card = cd.stoneCard(); assert.equal(card.title, '🪨 돌탑 (도시 1곳)'); assert.ok(card.desc.includes('<span>부산</span> <small>돌 4개</small>'));

// 3. 연결
const cdSrc = rd('public/journey/city-discovery.js'), qs = rd('public/quests/quests.js');
assert.ok(cdSrc.includes('safe.checkFire(G.st.pos.x, G.st.pos.z); safe.checkStone(G.st.pos.x, G.st.pos.z);'));
assert.ok(qs.includes('if (cd.stoneCard) { const v = cd.stoneCard(); addCard(v.got, v.title, v.desc, []); }'));
for (const s of [rd('public/journey/stone-core.js'), cdSrc, qs]) assert.ok(!/[\u00b7\u2013\u2014]/.test(s));

// 4. 영어
const dict = JSON.parse(rd('public/i18n/en.json'));
const w2 = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const vctx = vm.createContext({ window: w2, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => w2.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(rd('public/i18n/i18n.js'), vctx);
await w2.__i18n.enable();
const tr = s => w2.__i18n.tr(s);
assert.ok(/^🪨 First stone tower in .+: 3 stones \+12 XP$/.test(tr(all[0])) && !/[가-힣]/.test(tr(all[0])), tr(all[0]));
for (const s of ['🪨 돌탑 쌓는 중: 돌 3개', '흔들리는 돌이 가운데 올 때 올리세요', '🪨 올리기', '다 쌓았어요', '🪨 돌이 굴러떨어졌어요', '돌탑 키 54cm, 돌 3개', '돌 3개는 쌓아야 탑이 남아요']) assert.ok(!/[가-힣]/.test(tr(s)), s + ' -> ' + tr(s));

console.log(`[PASS] stone towers: on regional forest, park and rock ground (not road, water or roofs), a base stone then swaying stones set down with a button (hit within ${TOL} of the stone below, smaller and faster going up, up to ${MAX_STONES}); a miss rolls the stone off and ends the tower; towers of ${MIN_STONES}+ stay (up to ${MAX_TOWERS}), first per city +${STONE_XP} XP, records; one InstancedMesh, frames only while stacking or falling; left behind when far or in a vehicle; J card; English`);
process.exit(0);
