// 물가 낚시(public/journey/fish-core.js, city-discovery.js checkFish,fishNow,fishCard, quests.js J 카드): 지방 도시 물가에서 Shift+F 로 찌를 던지고
// 찌가 움직이면(입질) 1.3초 안에 Shift+F 로 챔질. 처음 잡은 고기마다 +XP, 모두 놓아 줌. Shift+F 는 칸이 떠 있을 때만 '맡은 키'(src/key-claims.js):
// 본 게임 F(차 타기) 처리기가 먼저 등록된 나쁜 순서로 확인. Shift 없는 F 와 물수제비 Shift+K 는 그대로
// Run: node tests/water-fishing.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';

const rd = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const F = await import('../public/journey/fish-core.js');
const { createFishing, waterKind, fishIn, pickFish, FISH, FISH_KEY, WAIT_S, BITE_S, MAX_S, FISH_XP, WIDE_R, FLOAT_PARTS } = F;
const { claimed } = await import('../src/key-claims.js');

// 1. 규칙
{
  assert.equal(FISH_KEY.code, 'KeyF'); assert.equal(new Set(FISH.map(f => f[0])).size, FISH.length);
  for (const f of FISH) { assert.ok(['sea', 'fresh'].includes(f[1])); assert.ok(f[2].every(m => m >= 1 && m <= 12)); assert.ok(f[3][0] < f[3][1] && f[4] > 0); }
  for (let m = 1; m <= 12; m++) for (const k of ['sea', 'fresh']) assert.ok(fishIn(k, m).length >= 3, `${k} ${m}`);
  assert.ok(fishIn('fresh', 1).some(f => f[0] === '빙어') && !fishIn('fresh', 7).some(f => f[0] === '빙어'), 'smelt in winter only');
  assert.ok(fishIn('sea', 9).some(f => f[0] === '전어') && !fishIn('sea', 3).some(f => f[0] === '전어'), 'gizzard shad in autumn');
  assert.equal(pickFish('fresh', 7, () => 0)[0], '붕어'); assert.equal(pickFish('fresh', 7, () => .9999)[0], '배스');
  // 물 종류: 둘레 고리의 물 비율
  assert.equal(waterKind(() => true, 0, 0), 'sea'); assert.equal(waterKind((x) => x > 5, 0, 0), 'fresh'); assert.equal(waterKind(null, 0, 0), 'fresh');
  assert.equal(waterKind((x, z) => Math.hypot(x, z) > WIDE_R - 1, 0, 0), 'sea');
  const sv = {}, f = createFishing(sv, () => 0);
  assert.equal(f.hook(0), null); assert.equal(f.cast({}, 0), null, 'needs a city');
  assert.ok(f.cast({ city: '부산', kind: 'fresh', month: 7 }, 0)); assert.equal(f.cast({ city: '부산', kind: 'fresh', month: 7 }, 1), null, 'one line at a time');
  assert.equal(f.hook(1000).type, 'early', 'empty hook before the bite'); assert.equal(f.line, null);
  f.cast({ city: '부산', kind: 'fresh', month: 7 }, 0);
  assert.equal(f.step(WAIT_S[0] * 1000 - 1), null); assert.equal(f.step(WAIT_S[0] * 1000).type, 'bite'); assert.equal(f.step(WAIT_S[0] * 1000 + 10), null, 'bite reported once');
  assert.ok(f.biting(WAIT_S[0] * 1000 + 500));
  const c = f.hook(WAIT_S[0] * 1000 + BITE_S * 1000);
  assert.equal(c.type, 'catch'); assert.equal(c.name, '붕어'); assert.equal(c.cm, 10); assert.ok(c.first && !c.rec && c.n === 1);
  assert.deepEqual(sv.fish.log['붕어'], { n: 1, best: 10, first: WAIT_S[0] * 1000 + BITE_S * 1000, city: '부산' });
  f.cast({ city: '부산', kind: 'fresh', month: 7 }, 1e5); assert.equal(f.step(1e5 + WAIT_S[0] * 1000 + BITE_S * 1000 + 1).type, 'late', 'got away');
  f.cast({ city: '부산', kind: 'fresh', month: 7 }, 2e5); assert.equal(f.hook(2e5 + WAIT_S[0] * 1000 + BITE_S * 1000 + 1).type, 'late');
  const g = createFishing(sv, (() => { let i = 0; const q = [0, 0, .9]; return () => q[i++ % 3]; })());
  g.cast({ city: '대구', kind: 'fresh', month: 7 }, 0); const c2 = g.hook(WAIT_S[0] * 1000 + 1);
  assert.equal(c2.name, '붕어'); assert.ok(!c2.first && c2.rec && c2.cm === 33, 'a bigger one is a record'); assert.equal(sv.fish.log['붕어'].n, 2);
  assert.equal(sv.fish.casts, 5); assert.deepEqual(g.caught('fresh'), ['붕어']); assert.deepEqual(g.caught('sea'), []);
  const bad = { fish: { log: [1], casts: 'x' } }; createFishing(bad); assert.deepEqual(bad.fish, { log: {}, casts: 0 });
  assert.ok(MAX_S > WAIT_S[1] + BITE_S);
}

// 2. 게임: 부산 해운대 근처 물가(가짜 덮개: x > 강둑이면 물), 12월 14시(KST), 실제 three
const O = JSON.parse(rd('public/chunks/manifest.json')).origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const [bx, bz] = toXZ(35.1587, 129.1604);
let water = (x) => x > bx + 4;
const win = new EventTarget(), car = [], avatar = [];
globalThis.addEventListener = (t, fn, o) => win.addEventListener(t, fn, o); globalThis.removeEventListener = (t, fn, o) => win.removeEventListener(t, fn, o);
win.addEventListener('keydown', e => { if (e.repeat) return; if (claimed(e)) return; if (e.code === 'KeyF') car.push(1); if (e.code === 'KeyK') avatar.push(1); });
let T = Date.parse('2026-12-14T14:00:00+09:00'); Date.now = () => T;
Math.random = () => 0;
const els = [];
const el = () => { const o = { classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, toggle() {}, contains(c) { return this.s.has(c); } }, setAttribute() {}, style: {}, innerHTML: '', appendChild() {}, remove() {}, addEventListener(t, f) { (o.on ||= {})[t] = f; } }; els.push(o); return o; };
globalThis.document = { createElement: el, getElementById: () => null, head: { appendChild() {} }, body: { appendChild() {}, classList: { toggle() {}, contains: () => false } }, documentElement: { style: { setProperty() {} } }, activeElement: null };
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {}; globalThis.setInterval = () => ({ unref() {} });
const rafQ = []; globalThis.requestAnimationFrame = f => (rafQ.push(f), rafQ.length); globalThis.cancelAnimationFrame = () => { rafQ.length = 0; };
const scene = new THREE.Scene();
const G = { THREE, scene, st: { pos: { x: bx - 40, z: bz }, mode: 'walk' }, env: { tod: 'noon' }, weather: { mode: 'clear' }, heightAt: (x) => (water(x, 0) ? 0 : 2), coverAt: (x, z) => (water(x, z) ? 3 : 1), streamer: { collider: { kindAt: () => 0, roofAt: () => -Infinity } }, traffic: { riding: null, agents: [] } };
const all = [], paid = [];
const { createCityDiscovery } = await import('../public/journey/city-discovery.js');
const cd = createCityDiscovery({ toast: m => all.push(m), toXZ, G, reward: (x, w) => paid.push([x, w]), teleport: () => {} });
const box = els.find(o => o.id === 'journey-fish'); assert.ok(box);
const key = (o = {}) => win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'KeyF', key: 'F', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, repeat: false }, o));
// 게임 폴처럼 물수제비도 함께(물가에서 둘 다 뜸)
const poll = () => { T += 500; cd.checkSkip(G.st.pos.x, G.st.pos.z, T); return cd.checkFish(G.st.pos.x, G.st.pos.z, T); };
// 물가 아님: Shift+F 는 본 게임
assert.equal(poll(), null); key(); assert.equal(car.length, 1, 'Shift+F is the game away from water'); assert.ok(!box.classList.contains('on'));
// 물가(강둑 2 m 앞)
G.st.pos = { x: bx, z: bz };
const here = poll(); assert.deepEqual(here, { city: '부산', name: '부산', kind: 'fresh' }, 'a narrow water edge is fresh water');
assert.ok(box.classList.contains('on') && box.innerHTML.includes('🎣 낚시') && box.innerHTML.includes('민물') && box.innerHTML.includes('Shift+F 로 찌 던지기'));
key({ shiftKey: false }); assert.equal(car.length, 2, 'plain F still gets in the car');
key({ code: 'KeyK', key: 'K' }); assert.equal(avatar.length, 0, 'Shift+K stays stone skipping at the water edge'); assert.equal(cd.fishing.line, null);
key(); assert.ok(cd.fishing.line, 'Shift+F casts'); assert.equal(car.length, 2, 'and does not touch the car');
assert.equal(cd.fishing.line.kind, 'fresh'); assert.equal(cd.fishing.line.month, 12);
const mesh = scene.getObjectByName('journey-fish'); assert.ok(mesh?.isInstancedMesh && mesh.count === FLOAT_PARTS.length + 1, 'float and line: one instanced mesh');
const m4 = new THREE.Matrix4(), v = new THREE.Vector3();
mesh.getMatrixAt(1, m4); v.setFromMatrixPosition(m4); assert.ok(water(v.x, v.z) && v.x > bx + 4, 'float on the water'); assert.ok(Math.abs(v.y - 1.1) < .05, 'float at the estimated water surface: ' + v.y);
assert.equal(rafQ.length, 1, 'drawn by frames while the line is out');
// 프레임: 입질 전 찌는 거의 가만, 입질에 쑥
let frames = 0; const run = ms => { const end = T + ms; while (T < end && rafQ.length) { T += 16; frames++; rafQ.shift()(T); } };
run(WAIT_S[0] * 1000 - 600); mesh.getMatrixAt(1, m4); const calmY = v.setFromMatrixPosition(m4).y; assert.ok(Math.abs(calmY - 1.1) < .03);
poll(); assert.ok(box.innerHTML.includes('찌를 지켜보는 중'));
run(800); assert.ok(cd.fishing.biting(T)); mesh.getMatrixAt(1, m4); assert.ok(v.setFromMatrixPosition(m4).y < calmY - .08, 'float dips on a bite');
poll(); assert.ok(box.innerHTML.includes('🐟 입질! Shift+F 로 챔질'));
key(); assert.equal(cd.fishing.line, null);
assert.deepEqual(all, [`🎣 부산 첫 붕어 10cm (도감 1/${FISH.length}) +${FISH_XP} XP`]); assert.deepEqual(paid, [[FISH_XP, 0]]);
assert.ok(box.innerHTML.includes('🎣 붕어 10cm') && box.innerHTML.includes('놓아 주었어요'));
assert.equal(scene.getObjectByName('journey-fish'), undefined); assert.equal(rafQ.length, 0, 'no frames after landing');
assert.ok(JSON.parse(mem.get([...mem.keys()].find(k => mem.get(k).includes('"fish"')))).fish.log['붕어']);
// 같은 고기 또 잡아도 알림 없음, 일찍 당기면 빈 바늘, 늦으면 놓침
poll(); key(); run(WAIT_S[0] * 1000 + 100); key(); assert.equal(all.length, 1, 'no toast for a second crucian carp');
poll(); key(); run(500); key(); assert.ok(box.innerHTML.includes('빈 바늘')); assert.equal(cd.fishing.line, null);
poll(); key(); run(WAIT_S[0] * 1000 + BITE_S * 1000 + 300); assert.equal(cd.fishing.line, null); assert.ok(box.innerHTML.includes('놓쳤어요'));
assert.equal(all.length, 1);
// 단추로 던지고 걷기, 물가를 벗어나면 거둠, 차 타면 거둠
poll(); box.on.click({ target: { dataset: { fish: 'cast' }, closest: () => null } }); assert.ok(cd.fishing.line, 'button cast');
box.on.click({ target: { dataset: { fish: 'reel' }, closest: () => null } }); assert.equal(cd.fishing.line, null, 'reel-in button'); assert.equal(scene.getObjectByName('journey-fish'), undefined);
poll(); key(); G.st.pos = { x: bx - 40, z: bz }; poll(); assert.equal(cd.fishing.line, null, 'leaving the water edge reels in'); assert.ok(box.innerHTML.includes('줄을 거뒀어요'));
for (let i = 0; i < 8; i++) poll(); key(); assert.equal(car.length, 3, 'claim released after leaving');
G.st.pos = { x: bx, z: bz }; poll(); key(); assert.ok(cd.fishing.line); G.st.mode = 'car'; poll(); assert.equal(cd.fishing.line, null, 'driving reels in'); G.st.mode = 'walk';
// 넓은 물(둘레가 거의 다 물): 바다 고기
// (줄을 거뒀다는 안내 3초가 지난 뒤)
water = (x, z) => Math.hypot(x - bx + 2, z - bz) > 4; G.st.pos = { x: bx - 2, z: bz }; T += 3000;
assert.equal(poll().kind, 'sea'); assert.ok(box.innerHTML.includes('넓은 물'));
key(); run(WAIT_S[0] * 1000 + 100); key();
assert.equal(all[1], `🎣 부산 첫 우럭 18cm (도감 2/${FISH.length}) +${FISH_XP} XP`);
// 입력칸, 서울
water = (x) => x > bx + 4; G.st.pos = { x: bx, z: bz }; poll(); document.activeElement = { tagName: 'INPUT' }; key(); assert.equal(cd.fishing.line, null, 'typing is ignored'); document.activeElement = null;
const [sx, sz] = toXZ(37.5283, 126.9326); water = (x) => x > sx + 4; G.st.pos = { x: sx, z: sz }; assert.equal(poll(), null, 'none in Seoul');
const card = cd.fishCard(); assert.equal(card.title, `🎣 물고기 도감 (2/${FISH.length})`);
assert.ok(card.desc.includes('<span>붕어</span> <small>10cm</small>') && card.desc.includes('<span>우럭</span>') && card.desc.includes('Shift+F'));

// 3. 연결
const cdSrc = rd('public/journey/city-discovery.js'), qs = rd('public/quests/quests.js');
assert.ok(cdSrc.includes('safe.checkKite(G.st.pos.x, G.st.pos.z); safe.checkFish(G.st.pos.x, G.st.pos.z);'));
assert.ok(qs.includes('if (cd.fishCard) { const v = cd.fishCard(); addCard(v.got, v.title, v.desc, []); }'));
assert.ok(!/code: 'KeyF', shift: true/.test(rd('public/journey/skip-core.js') + rd('public/journey/kite-core.js') + rd('public/journey/jegi-core.js')));
for (const s of [rd('public/journey/fish-core.js'), cdSrc, qs]) assert.ok(!/[\u00b7\u2013\u2014]/.test(s));

// 4. 영어: 고기 이름은 사전(로마자 아님)
const dict = JSON.parse(rd('public/i18n/en.json'));
for (const f of FISH) assert.ok(dict[f[0]] && !/[가-힣]/.test(dict[f[0]]), f[0]);
const w2 = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const ctx = vm.createContext({ window: w2, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => w2.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(rd('public/i18n/i18n.js'), ctx);
await w2.__i18n.enable();
const tr = s => w2.__i18n.tr(s);
assert.equal(tr(all[0]), `🎣 First Crucian carp in Busan: 10 cm (fish log 1/${FISH.length}) +${FISH_XP} XP`);
assert.equal(tr(`🎣 물고기 도감 (2/${FISH.length})`), `🎣 Fish log (2/${FISH.length})`);
assert.equal(tr('🐟 입질! Shift+F 로 챔질'), '🐟 A bite! Strike with Shift+F');
for (const s of ['넓은 물', '민물', '🪝 빈 바늘', '찌를 지켜보는 중', '사진 찍고 놓아 주었어요', '🎣 걷기']) assert.ok(!/[가-힣]/.test(tr(s)), s + ' -> ' + tr(s));

console.log(`[PASS] water fishing: ${FISH.length} fish (open water and fresh water, by month); at a regional water edge Shift+F casts (claimed only there, plain F and Shift+K untouched), the float bites after ${WAIT_S[0]} to ${WAIT_S[1]} s and Shift+F within ${BITE_S} s lands a fish (first of each kind +${FISH_XP} XP, all released), early gives an empty hook and late lets it go; water width picks open or fresh water; float and line one instanced mesh drawn by frames only while cast; leaving, driving or the button reel in; none in Seoul; real city-discovery near Haeundae; J card fish log; English names from the dictionary`);
process.exit(0);
