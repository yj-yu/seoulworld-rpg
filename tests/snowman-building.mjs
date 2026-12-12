// 눈사람 만들기(public/journey/snow-core.js, city-discovery.js checkSnow,snowAct,snowCard, quests.js J 카드): 지방 도시에 눈이 올 때 빈 땅을 걸으며
// 눈을 굴려 몸통을 놓고 머리를 얹으면 완성(키 없음, 단추). 도시마다 처음 +XP, 48시간 뒤 녹음. 눈사람과 굴리는 공은 구 InstancedMesh 1개
// Run: node tests/snowman-building.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';

const rd = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SN = await import('../public/journey/snow-core.js');
const { createSnow, manParts, heightCm, R0, GROW, R_MAX, R_MIN, HEAD_R, JUMP_M, MELT_H, MAX_MEN, PARTS_PER_MAN, SNOW_XP } = SN;

// 1. 규칙
{
  assert.equal(manParts(.5, .3).length, PARTS_PER_MAN); assert.equal(heightCm(.5, .3), 154);
  const sv = {}, s = createSnow(sv);
  assert.equal(s.place(0, 0, 0, 0), null); assert.equal(s.start(null, 0, 0, 0), null);
  s.start('부산', 0, 0, 0); assert.equal(s.start('부산', 0, 0, 0), null, 'one ball at a time');
  assert.deepEqual(s.place(0, 0, 0, 0), { type: 'small' }, 'too small to place');
  assert.equal(s.move(5, 0, false), 0); assert.equal(s.roll.r, R0, 'no snow, no growth');
  assert.equal(s.move(5 + JUMP_M + 1, 0, true), 0, 'a teleport does not roll');
  const need = (R_MIN.body - R0) / GROW; let x = s.roll.x;
  for (let k = 0; k < Math.ceil(need) + 1; k++) { x += 1; s.move(x, 0, true); }
  assert.ok(s.canPlace()); for (let k = 0; k < 200; k++) { x += 1; s.move(x, 0, true); } assert.equal(s.roll.r, R_MAX.body, 'body capped');
  assert.equal(s.place(x, 0, 0, 1).type, 'body'); assert.equal(s.roll.phase, 'head'); assert.equal(s.roll.r, R0);
  for (let k = 0; k < 30; k++) { x += 1; s.move(x, 0, true); } assert.ok(s.canPlace());
  assert.deepEqual(s.place(x, 0, 0, 2), { type: 'far' }, 'the head goes on near the body');
  const d = s.place(s.roll.body.x + HEAD_R - .1, 0, 0, 3);
  assert.equal(d.type, 'done'); assert.ok(d.first && !d.rec && d.n === 1); assert.equal(d.h, heightCm(R_MAX.body, Math.min(R_MAX.head, R0 + 30 * GROW)), 'head capped too');
  assert.equal(sv.snow.made, 1); assert.equal(sv.snow.men.length, 1); assert.deepEqual(sv.snow.cities['부산'], { t: 3, h: d.h });
  // 녹기
  assert.equal(s.melted(sv.snow.men[0], 3 + MELT_H * 18e5), .5); assert.equal(s.melt(3 + MELT_H * 36e5 - 1), 0); assert.equal(s.melt(3 + MELT_H * 36e5), 1); assert.equal(sv.snow.men.length, 0);
  // 많이 만들면 오래된 것부터 지움
  for (let i = 0; i < MAX_MEN + 3; i++) { s.start('부산', 0, 0, i); s.roll.r = R_MAX.body; s.place(0, 0, 0, i); s.roll.r = R_MAX.head; s.place(0, 0, 0, i); }
  assert.equal(sv.snow.men.length, MAX_MEN); assert.equal(sv.snow.men[0].t, 3);
  const bad = { snow: { cities: [], made: -1, men: [{ city: 'x', x: 'a' }, { city: '부산', x: 1, z: 1, r1: .4, r2: .2, t: 5 }] } }; createSnow(bad);
  assert.deepEqual(bad.snow, { cities: {}, made: 0, men: [{ city: '부산', x: 1, z: 1, r1: .4, r2: .2, t: 5 }] });
}

// 2. 게임: 부산 해운대 근처 빈 땅, 눈 오는 날, 실제 three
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
let road = () => false;
const G = { THREE, scene, st: { pos: { x: bx, z: bz }, mode: 'walk' }, env: { tod: 'noon' }, weather: { mode: 'clear' }, heightAt: () => 2, coverAt: () => 1, streamer: { collider: { kindAt: (x, z) => (road(x, z) ? 1 : 0), roofAt: () => -Infinity } }, traffic: { riding: null, agents: [] } };
const all = [], paid = [];
const { createCityDiscovery } = await import('../public/journey/city-discovery.js');
const cd = createCityDiscovery({ toast: m => all.push(m), toXZ, G, reward: (x, w) => paid.push([x, w]), teleport: () => {} });
const box = els.find(o => o.id === 'journey-snow'); assert.ok(box);
const poll = () => { T += 500; return cd.checkSnow(G.st.pos.x, G.st.pos.z, T); };
const click = a => box.on.click({ target: { dataset: { snow: a }, closest: () => null } });
const walk = (n, step = 1) => { for (let i = 0; i < n; i++) { G.st.pos = { x: G.st.pos.x + step, z: G.st.pos.z }; poll(); } };
// 맑은 날: 칸 없음
assert.equal(poll(), false); assert.ok(!box.classList.contains('on'));
// 눈, 하지만 차도 위: 없음
G.weather.mode = 'snow'; road = () => true; assert.equal(poll(), false); road = () => false;
assert.equal(poll(), true); assert.ok(box.classList.contains('on') && box.innerHTML.includes('⛄ 눈사람 만들기'));
click('start'); assert.ok(cd.snow.roll); assert.equal(rafQ.length, 1, 'ball drawn by frames while rolling');
const mesh = scene.getObjectByName('journey-snow'); assert.ok(mesh?.isInstancedMesh); assert.equal(mesh.count, 1, 'just the rolling ball');
assert.ok(box.innerHTML.includes('⛄ 몸통 굴리는 중 24cm') && box.innerHTML.includes('disabled'), 'too small to place yet');
// 걸으며 굴림(1.4 m 걸음): 공이 발 앞에, 커짐
walk(14, 1.4); const r1 = cd.snow.roll.r; assert.ok(r1 > R_MIN.body && !box.innerHTML.includes('disabled'));
const m4 = new THREE.Matrix4(), v = new THREE.Vector3(); mesh.getMatrixAt(0, m4); v.setFromMatrixPosition(m4);
assert.ok(v.x > G.st.pos.x + r1 && Math.abs(v.z - G.st.pos.z) < .05, 'the ball rolls in front of you (float32 matrix at large world coordinates)'); assert.ok(Math.abs(v.y - (2 + r1 * .96)) < 1e-6);
click('place'); assert.equal(cd.snow.roll.phase, 'head'); const body = cd.snow.roll.body; assert.ok(Math.abs(body.x - v.x) < .05, 'the body is set down where the ball was');
assert.equal(mesh.count, 2); assert.ok(box.innerHTML.includes('⛄ 머리 굴리는 중'));
// 머리: 굴리면 멀어짐, 몸통 가까이 와서 얹기
walk(12, 1.4); assert.ok(box.innerHTML.includes('몸통 가까이 가서 얹어요') && box.innerHTML.includes('disabled'));
click('place'); assert.ok(cd.snow.roll, 'cannot place far away');
G.st.pos = { x: body.x - 1.5, z: body.z }; poll(); click('place');
assert.equal(cd.snow.roll, null);
const h = heightCm(body.r, cd.snow.saved.men[0].r2);
assert.deepEqual(all, [`⛄ 부산 첫 눈사람 완성: 키 ${h}cm +${SNOW_XP} XP`]); assert.deepEqual(paid, [[SNOW_XP, 0]]);
assert.ok(box.innerHTML.includes(`⛄ 눈사람 완성! 키 ${h}cm`) && box.innerHTML.includes(`${MELT_H}시간 뒤 녹아요`));
assert.equal(mesh.count, PARTS_PER_MAN, 'the snowman: body, head, eyes, nose, arms'); assert.equal(rafQ.length, 0, 'no frames once built');
mesh.getMatrixAt(0, m4); v.setFromMatrixPosition(m4); assert.ok(Math.abs(v.x - body.x) < .05 && Math.abs(v.y - (2 + body.r * .96)) < 1e-6, 'body on the ground');
mesh.getMatrixAt(1, m4); assert.ok(new THREE.Vector3().setFromMatrixPosition(m4).y > v.y + body.r, 'head on top');
assert.ok(JSON.parse(mem.get([...mem.keys()].find(k => mem.get(k).includes('"snow"')))).snow.men.length === 1);
// 눈이 그쳐도 남음, 멀어지면 메시 치움, 돌아오면 다시
G.weather.mode = 'clear'; T += 5000; poll(); assert.ok(scene.getObjectByName('journey-snow') && !box.classList.contains('on'), 'stays after the snow stops');
G.st.pos = { x: body.x + 400, z: body.z }; poll(); assert.equal(scene.getObjectByName('journey-snow'), undefined, 'dropped when far');
G.st.pos = { x: body.x + 10, z: body.z }; poll(); assert.ok(scene.getObjectByName('journey-snow'));
// 두 번째(같은 도시): 알림 없음. 탈것에 타면 굴리던 공을 두고 옴
G.weather.mode = 'snow'; poll(); click('start'); G.st.mode = 'car'; poll(); assert.equal(cd.snow.roll, null); assert.ok(box.innerHTML.includes('눈덩이를 두고 왔어요')); G.st.mode = 'walk';
T += 4000; poll(); click('start'); click('stop'); assert.equal(cd.snow.roll, null, 'stop button');
// 녹음: 48시간 뒤 사라짐
T += MELT_H * 36e5; poll(); assert.equal(cd.snow.saved.men.length, 0); assert.equal(scene.getObjectByName('journey-snow'), undefined, 'melted');
// 서울은 없음
const [sx, sz] = toXZ(37.5796, 126.977); G.st.pos = { x: sx, z: sz }; assert.equal(poll(), false);
const card = cd.snowCard(); assert.equal(card.title, '⛄ 눈사람 (도시 1곳)'); assert.ok(card.desc.includes(`<span>부산</span> <small>${h}cm</small>`));

// 3. 연결
const cdSrc = rd('public/journey/city-discovery.js'), qs = rd('public/quests/quests.js');
assert.ok(cdSrc.includes('safe.checkPicnic(G.st.pos.x, G.st.pos.z); safe.checkSnow(G.st.pos.x, G.st.pos.z);'));
assert.ok(qs.includes('if (cd.snowCard) { const v = cd.snowCard(); addCard(v.got, v.title, v.desc, []); }'));
for (const s of [rd('public/journey/snow-core.js'), cdSrc, qs]) assert.ok(!/[\u00b7\u2013\u2014]/.test(s));

// 4. 영어
const dict = JSON.parse(rd('public/i18n/en.json'));
const w2 = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const ctx = vm.createContext({ window: w2, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => w2.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(rd('public/i18n/i18n.js'), ctx);
await w2.__i18n.enable();
const tr = s => w2.__i18n.tr(s);
assert.equal(tr(all[0]), `⛄ First snowman in Busan: ${h} cm tall +${SNOW_XP} XP`);
assert.equal(tr('⛄ 머리 굴리는 중 30cm'), '⛄ Rolling the head: 30 cm', 'head, not hair');
assert.equal(tr('⛄ 몸통 굴리는 중 30cm'), '⛄ Rolling the body: 30 cm');
for (const s of ['⛄ 눈사람 만들기', '눈이 와요! 눈을 굴려 눈사람을 만들어 보세요', '⛄ 몸통 놓기', '⛄ 머리 얹기', '그만두기', '몸통 가까이 가서 얹어요']) assert.ok(!/[가-힣]/.test(tr(s)), s + ' -> ' + tr(s));

console.log(`[PASS] snowman building: when it snows in a regional city, on open ground (not road), start rolling with a button; the ball grows ${GROW * 100} cm per metre walked (body up to ${Math.round(R_MAX.body * 200)} cm across, head up to ${Math.round(R_MAX.head * 200)} cm, teleports do not count), set the body down where the ball was and put the head on within ${HEAD_R} m; first snowman per city +${SNOW_XP} XP; it stays after the snow stops and melts after ${MELT_H} h (up to ${MAX_MEN} kept); snowmen and the ball one instanced mesh, frames only while rolling; leaving in a vehicle drops the ball; none in Seoul; J card; English (head, not hair)`);
process.exit(0);
