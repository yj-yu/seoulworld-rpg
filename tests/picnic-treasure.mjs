// 소풍 보물찾기(public/journey/picnic-core.js, city-discovery.js checkPicnic,picnicCard, quests.js J 카드): 낮에 지방 도시마다 그날의 소풍 자리 둘레
// 돌 밑 쪽지 5장(InstancedMesh 1개). 가장 가까운 쪽지까지 '차가워요 ~ 뜨거워요', 1.6 m 안이면 줍기(키 없음), 다 찾으면 그 도시 그날 한 번 +XP
// Run: node tests/picnic-treasure.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';

const rd = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const P = await import('../public/journey/picnic-core.js');
const { createPicnic, siteOf, slipsFor, heat, daytime, N, HIDE_R, SHOW_R, PICK_R, DAY_H, PICNIC_XP, PRIZES, KEEP_DAYS, SLIP_PARTS } = P;
const { jegiSites } = await import('../public/journey/jegi-core.js');

// 1. 규칙
const O = JSON.parse(rd('public/chunks/manifest.json')).origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const { CITY_DATA } = await import('../public/journey/city-data.js');
const sites = jegiSites(CITY_DATA, toXZ);
{
  assert.equal(heat(1), 'hot'); assert.equal(heat(4), 'warm'); assert.equal(heat(9.9), 'warm'); assert.equal(heat(15), 'mild'); assert.equal(heat(30), 'cold');
  assert.ok(daytime(DAY_H[0]) && daytime(16.9) && !daytime(DAY_H[1]) && !daytime(8.9));
  assert.equal(new Set(PRIZES).size, PRIZES.length); assert.ok(PRIZES.every(p => p.length >= 2), 'no one-syllable prize names');
  // 그날의 자리: 같은 날 같은 곳, 날마다 바뀜, 도시 밖 자리는 안 고름
  const a = siteOf(sites, '부산', '2026-12-14'); assert.equal(a, siteOf([...sites].reverse(), '부산', '2026-12-14'), 'order of the list does not matter'); assert.equal(a.city, '부산');
  const days = new Set(); for (let d = 1; d <= 28; d++) days.add(siteOf(sites, '부산', `2026-12-${String(d).padStart(2, '0')}`).name); assert.equal(days.size, sites.filter(s => s.city === '부산').length, 'with two Busan spots both come up over a month');
  assert.equal(siteOf(sites, '없는 도시', '2026-12-14'), null);
  // 쪽지: 5장, 40 m 안, 8 m 밖, 서로 3 m 넘게, 같은 날 같은 곳, 땅 아닌 곳은 피함
  const s1 = slipsFor(a, '2026-12-14'), s2 = slipsFor(a, '2026-12-14'), s3 = slipsFor(a, '2026-12-15');
  assert.equal(s1.length, N); assert.deepEqual(s1, s2); assert.notDeepEqual(s1, s3);
  for (const s of s1) { const d = Math.hypot(s.x - a.x, s.z - a.z); assert.ok(d >= 8 - 1e-9 && d <= HIDE_R + 1e-9); assert.ok(PRIZES.includes(s.prize)); }
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) assert.ok(Math.hypot(s1[i].x - s1[j].x, s1[i].z - s1[j].z) >= 3);
  const half = slipsFor(a, '2026-12-14', (x) => x > a.x); assert.ok(half.every(s => s.x > a.x), 'only on open ground');
  assert.equal(slipsFor(a, '2026-12-14', () => false), null, 'no ground, no hunt');
  // 줍기
  const sv = {}, p = createPicnic(sv);
  assert.equal(p.step({ city: '부산', day: 'd', slips: s1, x: a.x + 1000, z: a.z, now: 0 }), null);
  assert.ok(Math.abs(p.nearest('부산', 'd', s1, a.x, a.z) - Math.min(...s1.map(s => Math.hypot(s.x - a.x, s.z - a.z)))) < 1e-9);
  let all = null;
  for (const s of s1) { const e = p.step({ city: '부산', day: 'd', slips: s1, x: s.x + PICK_R - .1, z: s.z, now: 5 }); assert.equal(e.type, 'pick'); assert.equal(e.slip, s); if (e.all) all = e; assert.equal(p.step({ city: '부산', day: 'd', slips: s1, x: s.x, z: s.z, now: 6 }), null, 'a slip is picked once'); }
  assert.ok(all && all.left === 0); assert.equal(p.nearest('부산', 'd', s1, a.x, a.z), null);
  assert.equal(Object.values(sv.picnic.prizes).reduce((x, y) => x + y, 0), N); assert.deepEqual(p.doneCities(), ['부산']);
  // 오래된 날 지우기(다 찾은 기록은 남김)
  sv.picnic.days['부산|2026-11-01'] = [0]; sv.picnic.days['부산|2026-12-10'] = [1]; p.prune('2026-12-14');
  assert.ok(!sv.picnic.days['부산|2026-11-01'] && sv.picnic.days['부산|2026-12-10'], `days older than ${KEEP_DAYS} are dropped`);
  const bad = { picnic: { days: [], done: 3, prizes: null } }; createPicnic(bad); assert.deepEqual(bad.picnic, { days: {}, done: {}, prizes: {} });
}

// 2. 게임: 오늘 대구 소풍 자리, 14시(KST), 실제 three
let T = Date.parse('2026-12-14T14:00:00+09:00'); Date.now = () => T;
const day = '2026-12-14', site = siteOf(sites, '대구', day); assert.ok(site);
const els = [];
const el = () => { const o = { classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, toggle() {}, contains(c) { return this.s.has(c); } }, setAttribute() {}, style: {}, innerHTML: '', appendChild() {}, remove() {}, addEventListener(t, f) { (o.on ||= {})[t] = f; } }; els.push(o); return o; };
globalThis.document = { createElement: el, getElementById: () => null, head: { appendChild() {} }, body: { appendChild() {}, classList: { toggle() {}, contains: () => false } }, documentElement: { style: { setProperty() {} } }, activeElement: null };
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {}; globalThis.setInterval = () => ({ unref() {} }); globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
const scene = new THREE.Scene();
const G = { THREE, scene, st: { pos: { x: site.x + 400, z: site.z }, mode: 'walk' }, env: { tod: 'noon' }, weather: { mode: 'clear' }, heightAt: () => 2, coverAt: () => 1, streamer: { collider: { kindAt: () => 0, roofAt: () => -Infinity } }, traffic: { riding: null, agents: [] } };
const all = [], paid = [];
const { createCityDiscovery } = await import('../public/journey/city-discovery.js');
const cd = createCityDiscovery({ toast: m => all.push(m), toXZ, G, reward: (x, w) => paid.push([x, w]), teleport: () => {} });
const box = els.find(o => o.id === 'journey-picnic'); assert.ok(box);
const poll = () => { T += 500; return cd.checkPicnic(G.st.pos.x, G.st.pos.z, T); };
const slips = slipsFor(site, day, () => true);
// 멀리: 없음
poll(); assert.equal(scene.getObjectByName('journey-picnic'), undefined); assert.ok(!box.classList.contains('on'));
// 자리 가운데: 돌 5개와 쪽지, 칸
G.st.pos = { x: site.x, z: site.z }; poll();
const mesh = scene.getObjectByName('journey-picnic'); assert.ok(mesh?.isInstancedMesh && mesh.count === N * SLIP_PARTS.length, 'stones and slips: one instanced mesh');
const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), sc = new THREE.Vector3(), at = i => { mesh.getMatrixAt(i, m4); m4.decompose(v, new THREE.Quaternion(), sc); return { p: v.clone(), s: sc.clone() }; };
// 크기 0 행렬은 decompose 가 크기 1 을 돌려주므로 첫 열 길이로 봄
const colLen = i => { mesh.getMatrixAt(i, m4); const e = m4.elements; return Math.hypot(e[0], e[1], e[2]); };
for (let i = 0; i < N; i++) { const st = at(i * 2).p; assert.ok(Math.hypot(st.x - slips[i].x, st.z - slips[i].z) < .5 && Math.abs(st.y - (2 + SLIP_PARTS[0][4])) < 1e-6, 'stone on its spot'); }
assert.ok(box.classList.contains('on') && box.innerHTML.includes('🎒 소풍 보물찾기') && box.innerHTML.includes(`쪽지 0/${N}`));
// 뜨거워요/차가워요: 가장 가까운 쪽지 거리
const s0 = slips[0]; G.st.pos = { x: s0.x + 3, z: s0.z }; poll(); assert.ok(box.innerHTML.includes('🔥 뜨거워요!'), 'hot within 4 m');
// 모두 줍기
for (const s of slips) { G.st.pos = { x: s.x + .5, z: s.z }; const e = poll(); assert.equal(e?.type, 'pick'); assert.ok(box.innerHTML.includes(`〈${s.prize}〉 당첨!`)); assert.ok(colLen(s.i * 2 + 1) === 0 && colLen(s.i * 2) > 0, 'slip gone, stone stays'); }
assert.deepEqual(all, [`🎒 대구 소풍 보물찾기 쪽지 ${N}장 모두 찾았어요 +${PICNIC_XP} XP`]); assert.deepEqual(paid, [[PICNIC_XP, 0]]);
T += 5000; poll(); assert.ok(box.innerHTML.includes(`쪽지 ${N}/${N}`) && box.innerHTML.includes('오늘 쪽지를 모두 찾았어요'));
assert.ok(JSON.parse(mem.get([...mem.keys()].find(k => mem.get(k).includes('"picnic"')))).picnic.done[`대구|${day}`]);
// 같은 날 다시 와도 알림 없음, 다음 날은 새 자리(또는 새 쪽지)
G.st.pos = { x: site.x + 400, z: site.z }; poll(); assert.equal(scene.getObjectByName('journey-picnic'), undefined, 'mesh dropped when far');
G.st.pos = { x: site.x, z: site.z }; poll(); for (const s of slips) { G.st.pos = { x: s.x, z: s.z }; assert.equal(poll(), null); } assert.equal(all.length, 1);
T = Date.parse('2026-12-15T10:00:00+09:00'); const site2 = siteOf(sites, '대구', '2026-12-15'), slips2 = slipsFor(site2, '2026-12-15', () => true);
G.st.pos = { x: site2.x, z: site2.z }; poll(); assert.ok(box.innerHTML.includes(`쪽지 0/${N}`), 'a new day, a new hunt');
G.st.pos = { x: slips2[0].x, z: slips2[0].z }; assert.equal(poll()?.type, 'pick');
// 탈것, 저녁, 서울
G.st.mode = 'car'; poll(); assert.ok(!box.classList.contains('on')); assert.equal(scene.getObjectByName('journey-picnic'), undefined); G.st.mode = 'walk';
T = Date.parse('2026-12-15T17:30:00+09:00'); poll(); assert.ok(!box.classList.contains('on'), 'not after 17 h');
T = Date.parse('2026-12-16T12:00:00+09:00'); const [qx, qz] = toXZ(37.5512, 126.9882); G.st.pos = { x: qx, z: qz }; poll(); assert.ok(!box.classList.contains('on'), 'none in Seoul');
const card = cd.picnicCard(); assert.equal(card.title, '🎒 소풍 보물찾기 (도시 1곳)'); assert.ok(card.desc.includes('<span>대구</span>') && card.desc.includes(`<span>${slips[0].prize}</span>`));

// 3. 연결
const cdSrc = rd('public/journey/city-discovery.js'), qs = rd('public/quests/quests.js');
assert.ok(cdSrc.includes('safe.checkBusk(G.st.pos.x, G.st.pos.z); safe.checkPicnic(G.st.pos.x, G.st.pos.z);'));
assert.ok(qs.includes('if (cd.picnicCard) { const v = cd.picnicCard(); addCard(v.got, v.title, v.desc, []); }'));
for (const s of [rd('public/journey/picnic-core.js'), cdSrc, qs]) assert.ok(!/[\u00b7\u2013\u2014]/.test(s));

// 4. 영어: 상품 이름은 사전
const dict = JSON.parse(rd('public/i18n/en.json'));
for (const p of PRIZES) assert.ok(dict[p] && !/[가-힣]/.test(dict[p]), p);
const w2 = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const ctx = vm.createContext({ window: w2, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => w2.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(rd('public/i18n/i18n.js'), ctx);
await w2.__i18n.enable();
const tr = s => w2.__i18n.tr(s);
assert.equal(tr(all[0]), `🎒 Found all ${N} picnic treasure slips in Daegu +${PICNIC_XP} XP`);
assert.equal(tr('📜 쪽지 발견: 〈크레파스〉 당첨!'), "📜 Found a slip: you won 'Crayons'!");
for (const s of ['🔥 뜨거워요!', '❄️ 차가워요', '미지근해요', '따뜻해요', '쪽지 2/5', '돌 밑에 숨은 쪽지를 찾아보세요']) assert.ok(!/[가-힣]/.test(tr(s)), s + ' -> ' + tr(s));

console.log(`[PASS] picnic treasure hunt: daytime ${DAY_H[0]} to ${DAY_H[1]} h, one picnic spot per regional city per day (most cities have one spot; the slips move every day); ${N} slips under stones within ${HIDE_R} m on open ground, hot/cold hints, picked within ${PICK_R} m without a key, each with a prize (${PRIZES.length} kinds); all ${N} once per city per day +${PICNIC_XP} XP; stones and slips one instanced mesh, slips vanish when picked; old days pruned; vehicles, evening, Seoul; J card; English prizes from the dictionary`);
process.exit(0);
