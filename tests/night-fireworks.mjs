// 밤바다 작은 불꽃 쇼(public/journey/fire-core.js, city-discovery.js checkFire,fireCard, quests.js J 카드): 게임 속 행사. 밤 19~23시 KST 15분마다
// 90초, 지방 바닷가,호숫가,강변 정원 위. 2 km 안에서 보이고(THREE.Points 1개, 쇼 중에만 프레임), 600 m 안에서 처음부터 끝까지 보면 자리마다 처음 +XP.
// 소리는 '도시 거리 소리' 켬일 때만, 거리/343 m/s 만큼 늦게(가짜 AudioContext 로 확인)
// Run: node tests/night-fireworks.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';

const rd = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const F = await import('../public/journey/fire-core.js');
const { createFire, fireSites, showAt, nextIn, showFor, spark, pointsAt, SHOW_H, SLOT_M, SHOW_S, BURSTS, RISE_S, FADE_S, SEE_R, WATCH_R, WATCH_LATE_S, FIRE_XP, SOUND_V } = F;

// 1. 규칙
const O = JSON.parse(rd('public/chunks/manifest.json')).origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const { CITY_DATA } = await import('../public/journey/city-data.js');
const sites = fireSites(CITY_DATA, toXZ);
{
  assert.ok(sites.length >= 8, 'sites ' + sites.length); assert.ok(sites.every(s => !/역$/.test(s.name))); assert.ok(sites.some(s => s.name === '부산 광안리'));
  // 시간표
  assert.deepEqual(showAt(19, 0, 0), { slot: 0, t: 0 }); assert.deepEqual(showAt(20, 15, 30), { slot: 5, t: 30 }); assert.equal(showAt(20, 16, 31), null, 'over after 90 s');
  assert.equal(showAt(18, 59, 59), null); assert.equal(showAt(SHOW_H[1], 0, 0), null); assert.deepEqual(showAt(22, 45, 89), { slot: 15, t: 89 });
  assert.equal(nextIn(20, 16, 31), 809); assert.equal(nextIn(18, 59, 0), 60); assert.equal(nextIn(22, 50, 0), null, 'no show after the last one'); assert.equal(nextIn(23, 10, 0), null);
  // 쇼: 같은 자리,날,회차면 같음, 불꽃 수, 끝은 몰아서, 높이
  const a = showFor('부산 광안리', '2026-12-14', 5), b = showFor('부산 광안리', '2026-12-14', 5), c = showFor('부산 광안리', '2026-12-14', 6);
  assert.deepEqual(a, b); assert.notDeepEqual(a, c); assert.equal(a.length, BURSTS);
  assert.ok(a.every(x => x.t >= RISE_S && x.t + FADE_S <= SHOW_S + .5 && x.y >= 60 && x.y <= 110 && x.n >= 50 && x.n < 90));
  assert.ok(a.filter(x => x.t > SHOW_S - 12).length >= 8, 'a finale');
  // 불티: 처음엔 터진 곳, 퍼지고 처짐, 고리는 수평
  const p0 = spark(a[0], 3, 0); assert.ok(Math.hypot(...p0) < 1e-9);
  const p1 = spark(a[0], 3, 1), p2 = spark(a[0], 3, 2); assert.ok(Math.hypot(...p2) > Math.hypot(...p1) * .9);
  const ring = { ...a[0], ring: true }; const rp = spark(ring, 5, .5); assert.ok(Math.abs(rp[1]) < Math.hypot(rp[0], rp[2]) * .3);
  // 보이는 점: 로켓은 오르는 점 하나, 터지면 n 개, 사라짐
  const out = []; assert.equal(pointsAt([a[0]], a[0].t - RISE_S - .1, out), 0); assert.equal(pointsAt([a[0]], a[0].t - .6, out), 1); assert.ok(out[0][1] < a[0].y && out[0][1] > 0);
  assert.equal(pointsAt([a[0]], a[0].t + .5, out), a[0].n); assert.ok(out[0][4] < 1 && out[0][4] > .7); assert.equal(pointsAt([a[0]], a[0].t + FADE_S + .1, out), 0);
  let mx = 0; for (let t = 0; t < SHOW_S; t += .05) mx = Math.max(mx, pointsAt(a, t, out)); assert.ok(mx > 150 && mx <= 600, 'peak points ' + mx);
  // 보기: 처음 10초 안부터 끝까지, 멀어지면 없음
  const sv = {}, f = createFire(sv), site = { name: '부산 광안리' };
  assert.equal(f.step({ site, key: 'k', t: WATCH_LATE_S + 1, d: 100, now: 0 }), null, 'too late to start watching');
  assert.equal(f.step({ site, key: 'k2', t: 2, d: 100, now: 0 }).type, 'watch');
  for (let t = 3; t < SHOW_S - 1; t += .5) assert.equal(f.step({ site, key: 'k2', t, d: 100, now: t }), null);
  const e = f.step({ site, key: 'k2', t: SHOW_S - .9, d: 100, now: 99 }); assert.ok(e.type === 'seen' && e.first && e.n === 1); assert.equal(sv.fire.sites['부산 광안리'], 99);
  f.step({ now: 100 }); f.step({ site, key: 'k3', t: 1, d: 100, now: 101 }); assert.equal(f.step({ site, key: 'k3', t: 20, d: WATCH_R + 1, now: 102 }).type, 'lost');
  assert.equal(f.step({ site, key: 'k3', t: SHOW_S - .5, d: 100, now: 103 }), null, 'lost means no stamp');
  // 마지막 폴이 쇼 끝 직전(89 초 아래)이어도 쇼가 끝난 순간 본 것으로
  f.step({ now: 104 }); f.step({ site, key: 'k4', t: 0, d: 100, now: 105 }); f.step({ site, key: 'k4', t: SHOW_S - 1.2, d: 100, now: 106 }); assert.equal(f.step({ now: 107 }).type, 'seen');
  assert.equal(sv.fire.shows, 2);
  const bad = { fire: { sites: [], shows: -1 } }; createFire(bad); assert.deepEqual(bad.fire, { sites: {}, shows: 0 });
}

// 2. 게임: 부산 광안리, 20:10 KST, 실제 three, 가짜 AudioContext
const site = sites.find(s => s.name === '부산 광안리');
let T = Date.parse('2026-12-14T20:10:00+09:00'); Date.now = () => T;
const els = [];
const el = () => { const o = { classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, toggle() {}, contains(c) { return this.s.has(c); } }, setAttribute() {}, style: {}, innerHTML: '', appendChild() {}, remove() {}, addEventListener(t, f) { (o.on ||= {})[t] = f; } }; els.push(o); return o; };
globalThis.document = { createElement: el, getElementById: () => null, head: { appendChild() {} }, body: { appendChild() {}, classList: { toggle() {}, contains: () => false } }, documentElement: { style: { setProperty() {} } }, activeElement: null, hidden: false };
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {}; globalThis.setInterval = () => ({ unref() {} }); globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
const rafQ = []; globalThis.requestAnimationFrame = f => (rafQ.push(f), rafQ.length); globalThis.cancelAnimationFrame = () => { rafQ.length = 0; };
const booms = [];
class FakeAC { constructor() { this.currentTime = 0; this.state = 'running'; this.sampleRate = 8000; this.destination = {}; FakeAC.made++; }
  createBuffer(c, len) { const d = new Float32Array(len); return { getChannelData: () => d }; }
  createGain() { return { gain: { value: 0 }, connect() {}, disconnect() {} }; }
  createBufferSource() { return { buffer: null, connect() {}, disconnect() {}, start: t => booms.push(t) }; } }
FakeAC.made = 0; globalThis.AudioContext = FakeAC; delete globalThis.__koopAC;
const scene = new THREE.Scene();
const G = { THREE, scene, st: { pos: { x: site.x + 300, z: site.z }, mode: 'walk' }, env: { tod: 'night' }, weather: { mode: 'clear' }, heightAt: () => 1, coverAt: () => 1, streamer: { collider: { kindAt: () => 0, roofAt: () => -Infinity } }, traffic: { riding: null, agents: [] } };
const all = [], paid = [];
const { createCityDiscovery } = await import('../public/journey/city-discovery.js');
const cd = createCityDiscovery({ toast: m => all.push(m), toXZ, G, reward: (x, w) => paid.push([x, w]), teleport: () => {} });
const box = els.find(o => o.id === 'journey-fire'); assert.ok(box);
const poll = (ms = 500) => { T += ms; if (globalThis.__koopAC) globalThis.__koopAC.currentTime += ms / 1000; return cd.checkFire(G.st.pos.x, G.st.pos.z, T); };
// 5분 전: 안내만, 불꽃 없음
poll(0); assert.ok(box.innerHTML.includes('5분 0초 뒤 시작')); assert.equal(scene.getObjectByName('journey-fire'), undefined); assert.equal(rafQ.length, 0);
// 쇼 시작(20:15): 점 구름 1개, 프레임
T = Date.parse('2026-12-14T20:15:00+09:00'); poll(0);
const pts = scene.getObjectByName('journey-fire'); assert.ok(pts?.isPoints, 'one Points object'); assert.equal(rafQ.length, 1, 'frames during the show');
assert.ok(pts.material.blending === THREE.AdditiveBlending && pts.material.vertexColors && !pts.material.depthWrite);
assert.ok(pts.material.sizeAttenuation === false && pts.material.size === 3, 'fixed 3 px sparks, seen from 2 km');
const show = showFor('부산 광안리', '2026-12-14', 5);
// 첫 불꽃이 터진 뒤 0.5초: 점들이 자리 위 높이에
T = Date.parse('2026-12-14T20:15:00+09:00') + (show[0].t + .5) * 1000; rafQ.shift()(T);
const n = pts.geometry.drawRange.count, P = pts.geometry.attributes.position.array; assert.ok(n >= show[0].n, 'sparks drawn: ' + n);
const cx = site.x + show[0].x, cy = 1 + show[0].y, cz = site.z + show[0].z;
assert.ok(Math.hypot(P[0] - cx, P[1] - cy, P[2] - cz) < show[0].v * .6 + 1, 'spark near the burst (float32 at world scale)');
assert.ok(box.innerHTML.includes('🎆 밤바다 작은 불꽃 쇼') && box.innerHTML.includes('끝까지 보는 중'));
// 소리 꺼짐(기본): 펑 없음
for (let i = 0; i < 4; i++) poll(); assert.equal(booms.length, 0); assert.equal(FakeAC.made, 0);
// 소리 켬: 거리만큼 늦게, 한 번씩
mem.set('seoulworld.ui.v1', JSON.stringify({ snd: 1 }));
const d = 300, t0 = Date.parse('2026-12-14T20:15:00+09:00');
for (let i = 0; i < 175 && T - t0 < (SHOW_S - 1.5) * 1000; i++) {
  const nb = booms.length; poll(); const ctx = globalThis.__koopAC;
  for (const s of booms.slice(nb)) assert.ok(s >= ctx.currentTime - 1e-6 && s <= ctx.currentTime + .8 + 1e-6, 'only 0.8 s ahead');
}
const ctx = globalThis.__koopAC; assert.equal(FakeAC.made, 1);
const heardBy = show.filter(b => b.t + d / SOUND_V <= (T - t0) / 1000 + .8).length; assert.ok(Math.abs(booms.length - heardBy) <= 2 && booms.length > 10, `booms ${booms.length} / ${heardBy}`);
assert.equal(new Set(booms.map(b => b.toFixed(4))).size, booms.length, 'no boom twice');
// 첫 펑은 불꽃이 터진 뒤 거리/343 초(약 0.87 초) 늦게: 첫 불꽃의 소리 시각 = 소리 켠 뒤 지나간 문맥 시각에 맞춤
assert.ok(booms.every(b => b > 0));
// 끝까지: 도장
for (let i = 0; i < 20 && !all.length; i++) poll();
assert.deepEqual(all, [`🎆 부산 광안리 작은 불꽃 쇼 끝까지 봤어요 (불꽃 쇼 1곳) +${FIRE_XP} XP`]); assert.deepEqual(paid, [[FIRE_XP, 0]]);
assert.ok(JSON.parse(mem.get([...mem.keys()].find(k => k !== 'seoulworld.ui.v1' && mem.get(k).includes('"fire"')))).fire.sites['부산 광안리']);
// 쇼가 끝나면 점 구름 치움
T = Date.parse('2026-12-14T20:17:00+09:00'); poll(0); assert.equal(scene.getObjectByName('journey-fire'), undefined); assert.equal(rafQ.length, 0);
// 다음 쇼: 멀리(1.5 km)서는 보이지만 도장 없음, 멀어지면(2 km 밖) 안 보임
mem.delete('seoulworld.ui.v1');
G.st.pos = { x: site.x + 1500, z: site.z }; T = Date.parse('2026-12-14T20:30:00+09:00'); poll(0); assert.ok(scene.getObjectByName('journey-fire'), 'visible from 1.5 km'); assert.ok(box.innerHTML.includes(`가까이(${WATCH_R} m 안)`));
// 서쪽으로(동쪽은 해운대 쇼가 2 km 안)
G.st.pos = { x: site.x - SEE_R - 100, z: site.z }; poll(); assert.equal(scene.getObjectByName('journey-fire'), undefined, 'not beyond 2 km');
// 늦게 오면(10초 뒤) 이번 쇼는 도장 없음
G.st.pos = { x: site.x + 100, z: site.z }; T = Date.parse('2026-12-14T20:45:20+09:00'); poll(0); assert.equal(cd.fire.watch, null); assert.ok(box.innerHTML.includes('다음 쇼는 처음부터 보세요'));
// 비 오면 쉼, 11시 뒤 없음
G.weather.mode = 'rain'; T = Date.parse('2026-12-14T21:00:10+09:00'); poll(0); assert.equal(scene.getObjectByName('journey-fire'), undefined, 'no show in the rain'); G.weather.mode = 'clear';
T = Date.parse('2026-12-14T23:00:10+09:00'); poll(0); assert.equal(scene.getObjectByName('journey-fire'), undefined); assert.ok(!box.classList.contains('on'));
const card = cd.fireCard(); assert.equal(card.title, `🎆 밤바다 작은 불꽃 쇼 (1/${sites.length}곳)`); assert.ok(card.desc.includes('<span>부산 광안리</span>') && card.desc.includes('게임 속 행사'));

// 3. 연결
const cdSrc = rd('public/journey/city-discovery.js'), qs = rd('public/quests/quests.js');
assert.ok(cdSrc.includes('safe.checkSnow(G.st.pos.x, G.st.pos.z); safe.checkFire(G.st.pos.x, G.st.pos.z);'));
assert.ok(qs.includes('if (cd.fireCard) { const v = cd.fireCard(); addCard(v.got, v.title, v.desc, []); }'));
assert.ok(rd('public/journey/fire-core.js').includes('실제 일정 아님'), 'marked as an in-game event');
for (const s of [rd('public/journey/fire-core.js'), cdSrc, qs]) assert.ok(!/[\u00b7\u2013\u2014]/.test(s));

// 4. 영어
const dict = JSON.parse(rd('public/i18n/en.json'));
const w2 = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const vctx = vm.createContext({ window: w2, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => w2.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(rd('public/i18n/i18n.js'), vctx);
await w2.__i18n.enable();
const tr = s => w2.__i18n.tr(s);
assert.ok(/^🎆 Watched the small fireworks show at .+ to the end \(fireworks spots 1\) \+10 XP$/.test(tr(all[0])) && !/[가-힣]/.test(tr(all[0])), tr(all[0]));
for (const s of ['🎆 밤바다 작은 불꽃 쇼', '5분 0초 뒤 시작', '끝까지 보는 중', '다음 쇼는 처음부터 보세요', '가까이(600 m 안) 가서 끝까지 보면 도장', '(게임 속 행사)']) assert.ok(!/[가-힣]/.test(tr(s)), s + ' -> ' + tr(s));

console.log(`[PASS] night fireworks: an in-game show every ${SLOT_M} min (${SHOW_S} s) from ${SHOW_H[0]} to ${SHOW_H[1]} h KST over ${sites.length} regional beaches, lakes and river gardens (not in rain or snow); ${BURSTS} bursts per show with a finale, sparks computed from time (rise ${RISE_S} s, fade ${FADE_S} s), one Points object with frames only during a show, visible within ${SEE_R} m; watching from within ${WATCH_R} m from the first ${WATCH_LATE_S} s to the end stamps the spot (+${FIRE_XP} XP); booms only with street sound on, delayed by distance / ${SOUND_V} m/s, never twice; J card; English`);
process.exit(0);
