// 연날리기(public/journey/kite-core.js, city-discovery.js checkKite,kiteNow,kiteCard, quests.js J 카드): 낮에 지방 바닷가,강변,호숫가 공원과
// 언덕 위 공원 150 m 안을 걸으면(비,눈 아님) 왼쪽 칸. Shift+N(또는 단추)로 띄우고 바람이 약해지면 2.5초 안에 Shift+N 로 줄 당기기, 60초 버티면 도시마다 처음 +XP.
// Shift+N 은 칸이 떠 있을 때만 '맡은 키'(src/key-claims.js): 본 게임 N(날씨) 처리기가 먼저 등록된 나쁜 순서로 확인. Shift 없는 N 은 그대로
// Run: node tests/kite-flying.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';

const rd = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const K = await import('../public/journey/kite-core.js');
const { createKite, kiteSites, KITE_PARTS, KITE_R, DAY_H, TOP_H, RISE_S, DIP_EVERY, DIP_S, DROP_H, FALL_H, HOLD_S, KITE_XP } = K;
const { claimed } = await import('../src/key-claims.js');

// 1. 규칙
{
  const sv = {}, k = createKite(sv, () => 0);
  assert.equal(k.pull(0), null); assert.equal(k.step(0), null);
  assert.ok(k.launch('부산', 0)); assert.equal(k.launch('부산', 1), null, 'one kite at a time'); assert.equal(sv.kite.flights, 1);
  assert.ok(Math.abs(k.height(RISE_S * 1000) - TOP_H) < 1e-9, 'rises to the top');
  assert.ok(k.height(RISE_S * 500) > 1.5 && k.height(RISE_S * 500) < TOP_H);
  assert.deepEqual(k.pull(1000), { ok: false }, 'tugging in steady wind does nothing');
  const d0 = RISE_S * 1000 + 2000;
  assert.equal(k.step(d0 - 1), null); assert.equal(k.step(d0).type, 'dip', 'wind drops after the rise');
  assert.ok(k.height(d0 + 2000) < TOP_H, 'sinks a little while the wind is low');
  assert.equal(k.pull(d0 + 1000).ok, true, 'tug in time');
  assert.equal(k.kite.dip, null); assert.ok(Math.abs(k.height(d0 + 1000 + RISE_S * 1000) - TOP_H) < 1e-9, 'back up');
  // 다음 바람: rnd 0 이면 DIP_EVERY[0] 초 뒤. 못 당기면 DROP_H 내려감
  const d1 = d0 + 1000 + DIP_EVERY[0] * 1000;
  assert.equal(k.step(d1).type, 'dip');
  const e = k.step(d1 + DIP_S * 1000 + 1); assert.equal(e.type, 'drop');
  assert.ok(Math.abs(k.kite.goal - (k.kite.base - DROP_H)) < 1e-9);
  assert.equal(k.pull(d1 + DIP_S * 1000 + 2).ok, false, 'too late to tug');
  // 60초 버티면 도장 한 번
  let held = null, t = d1 + DIP_S * 1000 + 2;
  for (; t <= HOLD_S * 1000 + 100 && !held; t += 100) { const ev = k.step(t); if (ev?.type === 'dip') k.pull(t + 50); if (ev?.type === 'held') held = ev; }
  assert.ok(held?.first && held.n === 1); assert.ok(sv.kite.cities['부산']);
  // 계속 못 당기면 떨어짐
  let fall = null; for (let i = 0; i < 2000 && !fall; i++) { t += 100; const ev = k.step(t); if (ev?.type === 'fall') fall = ev; }
  assert.ok(fall && k.kite === null, 'falls after missed tugs'); assert.ok(fall.kite.goal + DROP_H >= FALL_H);
  assert.ok(k.launch('부산', t)); const h2 = k.step(t + HOLD_S * 1000 + 1);
  assert.ok(h2 === null || h2.type !== 'held' || h2.first === false);
  assert.ok(k.land()); assert.equal(k.kite, null);
  const bad = { kite: { cities: [1], flights: -2 } }; createKite(bad); assert.deepEqual(bad.kite, { cities: {}, flights: 0 });
}
// 자리: 바닷가,호숫가,강변 공원과 언덕 위 공원(국립공원,산 빼고), 광역시 6곳 모두
const O = JSON.parse(rd('public/chunks/manifest.json')).origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const { CITY_DATA } = await import('../public/journey/city-data.js');
const { VIEW_DATA } = await import('../public/journey/view-data.js');
const sites = kiteSites(CITY_DATA, VIEW_DATA, toXZ);
assert.ok(sites.length >= 18, 'sites ' + sites.length);
assert.ok(sites.every(s => !/국립공원|산$/.test(s.name)));
for (const c of ['부산', '대구', '인천', '광주', '대전', '울산']) assert.ok(sites.some(s => s.city === c), c);
assert.equal(new Set(sites.map(s => s.name)).size, sites.length);
const hd = sites.find(s => s.name === '부산 해운대해수욕장'); assert.ok(hd);

// 2. 게임: 부산 해운대, 14시(KST), 실제 three
const win = new EventTarget(), weather = [];
globalThis.addEventListener = (t, fn, o) => win.addEventListener(t, fn, o); globalThis.removeEventListener = (t, fn, o) => win.removeEventListener(t, fn, o);
win.addEventListener('keydown', e => { if (e.repeat) return; if (claimed(e)) return; if (e.code === 'KeyN') weather.push(1); });
let T = Date.parse('2026-12-14T14:00:00+09:00'); Date.now = () => T;
const els = [];
const el = () => { const o = { classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, toggle() {}, contains(c) { return this.s.has(c); } }, setAttribute() {}, style: {}, innerHTML: '', appendChild() {}, remove() {}, addEventListener(t, f) { (o.on ||= {})[t] = f; } }; els.push(o); return o; };
globalThis.document = { createElement: el, getElementById: () => null, head: { appendChild() {} }, body: { appendChild() {}, classList: { toggle() {}, contains: () => false } }, documentElement: { style: { setProperty() {} } }, activeElement: null };
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {}; globalThis.setInterval = () => ({ unref() {} });
const rafQ = []; globalThis.requestAnimationFrame = f => (rafQ.push(f), rafQ.length); globalThis.cancelAnimationFrame = () => { rafQ.length = 0; };
const scene = new THREE.Scene();
const G = { THREE, scene, st: { pos: { x: hd.x + 30, z: hd.z }, mode: 'walk' }, env: { tod: 'noon' }, weather: { mode: 'clear' }, heightAt: () => 2, coverAt: () => 1, streamer: { collider: { kindAt: () => 0, roofAt: () => -Infinity } }, traffic: { riding: null, agents: [] } };
const all = [], paid = [];
const { createCityDiscovery } = await import('../public/journey/city-discovery.js');
const cd = createCityDiscovery({ toast: m => all.push(m), toXZ, G, reward: (x, w) => paid.push([x, w]), teleport: () => {} });
const box = els.find(o => o.id === 'journey-kite'); assert.ok(box);
const key = (o = {}) => win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'KeyN', key: 'N', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, repeat: false }, o));
const poll = () => { T += 500; return cd.checkKite(G.st.pos.x, G.st.pos.z, T); };
// 칸 없을 때 Shift+N 은 본 게임으로
G.st.pos = { x: hd.x + KITE_R + 50, z: hd.z }; poll(); key(); assert.equal(weather.length, 1, 'Shift+N is the game away from a site'); assert.ok(!box.classList.contains('on'));
G.st.pos = { x: hd.x + 30, z: hd.z }; assert.ok(poll()); assert.ok(box.classList.contains('on')); assert.ok(box.innerHTML.includes('🪁 연날리기') && box.innerHTML.includes('Shift+N 로 연을 띄워 보세요'));
key({ shiftKey: false }); assert.equal(weather.length, 2, 'plain N still cycles the weather'); assert.equal(cd.kite.kite, null);
key(); assert.ok(cd.kite.kite, 'Shift+N launches'); assert.equal(weather.length, 2, 'and does not change the weather');
const mesh = scene.getObjectByName('journey-kite'); assert.ok(mesh?.isInstancedMesh && mesh.count === KITE_PARTS.length + 1, 'kite and line: one instanced mesh');
assert.equal(rafQ.length, 1, 'drawn by frames while aloft');
// 프레임 6초: 연이 오름(줄은 손에서 연까지)
const m4 = new THREE.Matrix4(), v = new THREE.Vector3(), kiteY = () => (mesh.getMatrixAt(0, m4), v.setFromMatrixPosition(m4).y);
const y0 = kiteY(); let frames = 0;
const run = ms => { const end = T + ms; while (T < end && rafQ.length) { T += 16; frames++; rafQ.shift()(T); } };
run(RISE_S * 1000); assert.ok(kiteY() - 2 > TOP_H - 1 && kiteY() > y0 + 10, 'up near the top: ' + kiteY());
mesh.getMatrixAt(KITE_PARTS.length, m4); const ls = new THREE.Vector3(); m4.decompose(v, new THREE.Quaternion(), ls); assert.ok(ls.z > TOP_H, 'line reaches the kite: ' + ls.z);
// 바람 약함: 칸에 💨, 제때 Shift+N
run(2100); assert.ok(cd.kite.kite.dip, 'wind drops'); poll(); assert.ok(box.innerHTML.includes('💨'));
key(); assert.equal(cd.kite.kite.dip, null, 'tugged'); assert.equal(weather.length, 2);
// 계속 당기며 60초: 도장, 칸 문구, XP
for (let i = 0; i < 200 && !all.length; i++) { run(500); poll(); if (cd.kite.kite?.dip && T >= cd.kite.kite.dip.t) key(); }
assert.deepEqual(all, [`🪁 부산 하늘에 연을 ${HOLD_S}초 띄웠어요 (연날리기 도시 1곳) +${KITE_XP} XP`]); assert.deepEqual(paid, [[KITE_XP, 0]]);
assert.ok(JSON.parse(mem.get([...mem.keys()].find(k => mem.get(k).includes('"kite"')))).kite.cities['부산']);
assert.ok(cd.kite.kite, 'keeps flying after the stamp');
// 안 당기면 떨어짐: 칸 안내, 메시 치움, 프레임 멈춤
for (let i = 0; i < 400 && cd.kite.kite; i++) { run(500); poll(); }
assert.equal(cd.kite.kite, null); assert.equal(scene.getObjectByName('journey-kite'), undefined); assert.equal(rafQ.length, 0);
assert.ok(box.innerHTML.includes('연이 떨어졌어요') && box.innerHTML.includes('Shift+N'));
assert.equal(all.length, 1, 'no toast for falling');
// 단추로 띄우고 비가 오면 내림, 차 타면 내림, 벗어나면 내림
T += 5000; poll(); box.on.click({ target: { dataset: { kite: 'go' }, closest: () => null } }); assert.ok(cd.kite.kite, 'button launch');
G.weather.mode = 'rain'; poll(); assert.equal(cd.kite.kite, null, 'rain brings it down'); assert.ok(box.innerHTML.includes('비가 와서'));
poll(); poll(); poll(); poll(); poll(); poll(); poll(); poll(); poll(); assert.ok(!box.classList.contains('on'), 'no box in the rain'); key(); assert.equal(weather.length, 3, 'Shift+N released in the rain');
G.weather.mode = 'clear'; poll(); key(); assert.ok(cd.kite.kite); G.st.mode = 'car'; poll(); assert.equal(cd.kite.kite, null, 'driving lands it'); G.st.mode = 'walk';
poll(); key(); assert.ok(cd.kite.kite); box.on.click({ target: { dataset: { kite: 'land' }, closest: () => null } }); assert.equal(cd.kite.kite, null, 'reel in button');
poll(); key(); assert.ok(cd.kite.kite); G.st.pos = { x: hd.x + KITE_R + 40, z: hd.z }; poll(); assert.equal(cd.kite.kite, null); assert.ok(box.innerHTML.includes('감아 내렸어요'));
for (let i = 0; i < 10; i++) poll(); key(); assert.equal(weather.length, 4, 'claim released after leaving');
// 저녁, 입력칸, 서울
G.st.pos = { x: hd.x + 30, z: hd.z }; T = Date.parse('2026-12-14T19:00:00+09:00'); assert.equal(poll(), null, 'not after dusk');
T = Date.parse('2026-12-15T10:00:00+09:00'); assert.ok(poll()); document.activeElement = { tagName: 'INPUT' }; key(); assert.equal(cd.kite.kite, null, 'typing is ignored'); document.activeElement = null;
G.st.pos.x = toXZ(37.5283, 126.9326)[0]; G.st.pos.z = toXZ(37.5283, 126.9326)[1]; assert.equal(poll(), null, 'none in Seoul');
const card = cd.kiteCard(); assert.equal(card.title, '🪁 연날리기 (도시 1곳)'); assert.ok(card.desc.includes('<span>부산</span>') && card.desc.includes('Shift+N'));

// 3. 연결
const cdSrc = rd('public/journey/city-discovery.js'), qs = rd('public/quests/quests.js');
assert.ok(cdSrc.includes('safe.checkPigeons(G.st.pos.x, G.st.pos.z); safe.checkKite(G.st.pos.x, G.st.pos.z);'));
assert.ok(qs.includes('if (cd.kiteCard) { const v = cd.kiteCard(); addCard(v.got, v.title, v.desc, []); }'));
assert.ok(/e\.code === 'KeyY' && e\.shiftKey/.test(rd('public/whatif/whatif.js')) && !/code: 'KeyY', shift: true/.test(cdSrc), 'Shift+Y stays with whatif');
for (const s of [rd('public/journey/kite-core.js'), cdSrc, qs]) assert.ok(!/[\u00b7\u2013\u2014]/.test(s));

// 4. 영어
const dict = JSON.parse(rd('public/i18n/en.json'));
const w2 = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const ctx = vm.createContext({ window: w2, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => w2.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(rd('public/i18n/i18n.js'), ctx);
await w2.__i18n.enable();
const tr = s => w2.__i18n.tr(s);
assert.equal(tr(all[0]), `🪁 Kept a kite up for ${HOLD_S} s over Busan (kite cities 1) +${KITE_XP} XP`);
assert.equal(tr('🪁 연날리기 (도시 1곳)'), '🪁 Kite flying (cities 1)');
assert.equal(tr('💨 바람이 약해요! Shift+N 로 줄 당기기'), '💨 The wind is dropping! Tug the line with Shift+N');
for (const s of ['🪁 높이 22m', 'Shift+N 로 연을 띄워 보세요', '연날리기 하는 곳을 벗어났어요', '버틴 시간 12/60초', '🪢 줄 당기기', '🪁 내리기', '🪁 띄우기']) assert.ok(!/[가-힣]/.test(tr(s)), s + ' -> ' + tr(s));

console.log(`[PASS] kite flying: ${sites.length} sites (beach, lake and riverside parks plus hilltop parks; all 6 metro cities) in the daytime (${DAY_H[0]} to ${DAY_H[1]} h, not in rain or snow); Shift+N launches (claimed only near a site, plain N keeps the weather key), the kite rises to ${TOP_H} m, the wind drops every ${DIP_EVERY[0]} to ${DIP_EVERY[1]} s and a tug within ${DIP_S} s lifts it again, else it sinks ${DROP_H} m and falls below ${FALL_H} m; ${HOLD_S} s aloft stamps the city (+${KITE_XP} XP); kite and line one instanced mesh drawn by frames only while aloft; rain, driving, leaving or the button bring it down; real city-discovery at Haeundae; J card; English`);
process.exit(0);
