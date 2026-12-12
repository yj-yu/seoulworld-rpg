// 광장 비둘기(public/journey/pigeon-core.js, city-discovery.js checkPigeons,pigeonCard, quests.js J 카드): 낮에 지방 도시 명소,공원,번화가 가까이
// 비둘기 10마리(InstancedMesh 1개). 가만히 서 있으면 곁으로 다가와 '곁에 모였어요'(도시마다 처음 +XP), 뛰어 들면 날아올라 25~40 m 떨어진 곳에 내림
// Run: node tests/plaza-pigeons.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';

const rd = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const P = await import('../public/journey/pigeon-core.js');
const { createPigeons, BIRD_PARTS, N, SHOW_R, DROP_R, NEAR_R, CLOSE_R, FAST, SCARE_R, GATHER_S, FLY_S, DAY_H, PIGEON_XP } = P;

// 1. 규칙
{
  const sv = {}, p = createPigeons(sv, () => .3), site = { x: 0, z: 0 };
  const o = (x, z, now, e = {}) => ({ city: '부산', site, x, z, speed: 0, h: 14, onFoot: true, now, ok: null, ...e });
  assert.equal(p.step(o(5, 0, 0, { h: DAY_H[1] })), null, 'none at night');
  assert.equal(p.step(o(SHOW_R + 10, 0, 500)), null, 'too far');
  assert.equal(p.step(o(5, 0, 1000, { site: null })), null);
  assert.equal(p.step(o(5, 0, 1500, { ok: () => false })), null, 'no open ground');
  const sp = p.step(o(5, 0, 2000)); assert.equal(sp.type, 'spawn'); const f = sp.flock;
  assert.equal(f.birds.length, N); assert.ok(f.birds.every(b => Math.hypot(b.x - f.x, b.z - f.z) <= 4.01));
  // 가만히 서 있으면 한 뼘씩 다가와 8초 뒤 모임
  const px = f.x + 6, pz = f.z;
  let t = 2500, g = null, d0 = f.birds.reduce((s, b) => s + Math.hypot(b.x - px, b.z - pz), 0);
  for (let i = 0; i < 40 && !g; i++, t += 500) { const e = p.step(o(px, pz, t)); if (e?.type === 'gather') g = e; }
  assert.ok(g?.first && g.n === 1, 'gathered after standing still'); assert.ok(t - 2500 >= GATHER_S * 1000);
  assert.ok(f.birds.reduce((s, b) => s + Math.hypot(b.x - px, b.z - pz), 0) < d0 / 2, 'birds came closer');
  assert.ok(f.birds.filter(b => Math.hypot(b.x - px, b.z - pz) < CLOSE_R).length * 2 > N);
  assert.ok(sv.pigeons.cities['부산']);
  assert.equal(p.step(o(px, pz, t + 500))?.type === 'gather', false, 'once per flock');
  // 뛰어 들면 날아오름, 나는 동안은 조용
  const cx = f.x, cz = f.z, fl = p.step(o(f.x + 3, f.z, t + 1000, { speed: FAST + 2 }));
  assert.equal(fl.type, 'fly'); const moved = Math.hypot(f.x - cx, f.z - cz); assert.ok(moved >= 24 && moved <= 41, 'lands 25 to 40 m away: ' + moved);
  assert.ok(f.x < cx, 'flies away from the runner (who came from +x)'); assert.equal(fl.flock.fly.from.length, N);
  assert.equal(p.step(o(f.x, f.z, t + 1500, { speed: 9 })), null, 'quiet while flying');
  // 천천히 걸어 지나가면 발 앞만 비켜 섬(날지 않음)
  const b0 = f.birds[0], wx = b0.x + .3, wz = b0.z;
  const hop = p.step(o(wx, wz, t + 1000 + FLY_S * 1000 + 100, { speed: 1.4 }));
  assert.equal(hop?.type, 'hop'); assert.ok(Math.hypot(b0.x - wx, b0.z - wz) > 1.2 && f.fly === null, 'the bird in front steps aside, no take-off');
  // 걷는 길로 다른 도시에서 다시 모이면 도시 2
  assert.equal(p.step(o(DROP_R + f.x + 10, 0, t + 9000)).type, 'gone', 'gone when far');
  const s2 = p.step({ ...o(5, 0, t + 9500), city: '대구' }); assert.equal(s2.type, 'spawn');
  assert.equal(p.step({ ...o(5, 0, t + 10000, { h: 19 }), city: '대구' }).type, 'gone', 'gone at dusk');
  const bad = { pigeons: { cities: [1] } }; createPigeons(bad); assert.deepEqual(bad.pigeons, { cities: {} });
}

// 2. 게임: 실제 city-discovery, 해운대 14시(KST), 실제 three
const O = JSON.parse(rd('public/chunks/manifest.json')).origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const { CITY_DATA } = await import('../public/journey/city-data.js');
const { jegiSites } = await import('../public/journey/jegi-core.js');
const site = jegiSites(CITY_DATA, toXZ).find(s => s.name === '부산 해운대해수욕장'); assert.ok(site);
let T = Date.parse('2026-12-14T14:00:00+09:00'); Date.now = () => T;
const el = () => ({ classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, setAttribute() {}, style: {}, innerHTML: '', appendChild() {}, remove() {}, addEventListener() {} });
globalThis.document = { createElement: el, getElementById: () => null, head: { appendChild() {} }, body: { appendChild() {}, classList: { toggle() {}, contains: () => false } }, documentElement: { style: { setProperty() {} } }, activeElement: null };
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {}; globalThis.setInterval = () => ({ unref() {} });
globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
const rafQ = []; globalThis.requestAnimationFrame = f => (rafQ.push(f), rafQ.length); globalThis.cancelAnimationFrame = () => {};
const scene = new THREE.Scene();
const G = { THREE, scene, st: { pos: { x: site.x, z: site.z }, mode: 'walk' }, env: { tod: 'noon' }, weather: { mode: 'clear' }, heightAt: () => 2, coverAt: () => 1, streamer: { collider: { kindAt: () => 0, roofAt: () => -Infinity } }, traffic: { riding: null, agents: [] } };
const all = [], paid = [];
const { createCityDiscovery } = await import('../public/journey/city-discovery.js');
const cd = createCityDiscovery({ toast: m => all.push(m), toXZ, G, reward: (x, w) => paid.push([x, w]), teleport: () => {} });
let ev = null, p = [site.x + 40, site.z];
const tick = (x = p[0], z = p[1]) => { T += 500; p = [x, z]; return cd.checkPigeons(x, z, T); };
ev = tick(); assert.equal(ev?.type, 'spawn');
const f = cd.pigeons.flock, mesh = scene.getObjectByName('journey-pigeons');
assert.ok(mesh?.isInstancedMesh && mesh.count === N * BIRD_PARTS.length, 'one instanced mesh, 4 boxes a bird');
const m4 = new THREE.Matrix4(), v = new THREE.Vector3();
mesh.getMatrixAt(0, m4); v.setFromMatrixPosition(m4); assert.ok(Math.abs(v.y - (2 + BIRD_PARTS[0][4])) < 1e-6, 'on the ground');
// 무리 곁 5 m 에 가만히
const sx = f.x + 5, sz = f.z;
// 걸어서(2 m/s) 다가감: 뛰어 들면 날아가므로
for (let k = 20; k >= 0; k--) { const e = tick(sx + k, sz); assert.notEqual(e?.type, 'fly', 'walking up does not scare them'); }
let g = null; for (let i = 0; i < 40 && !g; i++) { const e = tick(sx, sz); if (e?.type === 'gather') g = e; }
assert.ok(g?.first);
assert.deepEqual(all, [`🕊️ 부산 비둘기들이 곁에 모였어요 (비둘기 도시 1곳) +${PIGEON_XP} XP`]); assert.deepEqual(paid, [[PIGEON_XP, 0]]);
assert.ok(JSON.parse(mem.get([...mem.keys()].find(k => mem.get(k).includes('"pigeons"')))).pigeons.cities['부산']);
// 뛰어 들기(0.5 초에 3.5 m = 7 m/s): 날아오름, 프레임마다 그림, 가운데쯤 공중, 끝에 내린 자리
const c0 = [f.x, f.z]; let fly = null;
for (let i = 0; i < 10 && !fly; i++) { const e = tick(p[0] - 3.5, p[1]); if (e?.type === 'fly') fly = e; }
assert.ok(fly && rafQ.length === 1, 'flight drawn by frames');
const t0 = T; let mid = null, frames = 0;
while (rafQ.length && frames < 400) { T += 16; frames++; rafQ.shift()(T); if (!mid && T - t0 > FLY_S * 500) { mesh.getMatrixAt(0, m4); mid = new THREE.Vector3().setFromMatrixPosition(m4).y; } }
assert.ok(frames > 100 && frames < 200 && rafQ.length === 0, 'frames only during the 2.5 s flight: ' + frames);
assert.ok(mid > 2 + 3, 'in the air mid-flight: ' + mid);
mesh.getMatrixAt(0, m4); v.setFromMatrixPosition(m4); assert.ok(Math.abs(v.y - (2 + BIRD_PARTS[0][4])) < 1e-6 && Math.hypot(v.x - f.birds[0].x, v.z - f.birds[0].z) < .5, 'landed');
assert.ok(Math.hypot(f.x - c0[0], f.z - c0[1]) > 20);
assert.equal(all.length, 1, 'no toast for chasing');
// 저녁이면 떠남(메시 치움)
T = Date.parse('2026-12-14T19:00:00+09:00'); assert.equal(tick()?.type, 'gone'); assert.equal(scene.getObjectByName('journey-pigeons'), undefined);
// 서울은 없음
T = Date.parse('2026-12-15T14:00:00+09:00'); const [qx, qz] = toXZ(37.5665, 126.978); for (let i = 0; i < 6; i++) assert.equal(tick(qx, qz), null);
const card = cd.pigeonCard(); assert.equal(card.title, '🕊️ 광장 비둘기 (도시 1곳)'); assert.ok(card.desc.includes('<span>부산</span>'));

// 3. 연결
const cdSrc = rd('public/journey/city-discovery.js'), qs = rd('public/quests/quests.js');
assert.ok(cdSrc.includes('safe.checkJegi(G.st.pos.x, G.st.pos.z); safe.checkPigeons(G.st.pos.x, G.st.pos.z);'));
assert.ok(qs.includes('if (cd.pigeonCard) { const v = cd.pigeonCard(); addCard(v.got, v.title, v.desc, []); }'));
assert.ok(!/먹이/.test(rd('public/i18n/en.json').split('\n').filter(l => l.includes('비둘기')).join('')), 'no feeding text');
for (const s of [rd('public/journey/pigeon-core.js'), cdSrc, qs]) assert.ok(!/[\u00b7\u2013\u2014]/.test(s));

// 4. 영어
const dict = JSON.parse(rd('public/i18n/en.json'));
const w2 = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const ctx = vm.createContext({ window: w2, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => w2.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(rd('public/i18n/i18n.js'), ctx);
await w2.__i18n.enable();
const tr = s => w2.__i18n.tr(s);
assert.equal(tr(all[0]), `🕊️ Pigeons gathered around you in Busan (pigeon cities 1) +${PIGEON_XP} XP`);
assert.equal(tr('🕊️ 광장 비둘기 (도시 1곳)'), '🕊️ Plaza pigeons (cities 1)');
for (const s of ['(뛰면 날아가요)', '낮에 지방 도시 명소나 공원에서 가만히 서 있으면 비둘기들이 곁으로 와요']) assert.ok(!/[가-힣]/.test(tr(s)), s);

console.log(`[PASS] plaza pigeons: ${N} birds (one instanced mesh) near regional sights and parks in the daytime (${DAY_H[0]} to ${DAY_H[1]} h); standing still within ${NEAR_R} m they hop closer and gather after ${GATHER_S} s (+${PIGEON_XP} XP first time per city); running in (> ${FAST} m/s within ${SCARE_R} m) they fly ${FLY_S} s to a spot 25 to 40 m away, drawn by frames only then; slow walkers only make the nearest step aside; gone far away or at dusk; real city-discovery at Haeundae; J card; English`);
process.exit(0);
