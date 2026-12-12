// 물웅덩이 첨벙(public/journey/puddle-core.js, city-discovery.js checkPuddle,puddleCard, quests.js J 카드): 지방 도시에 비가 오면 빈 땅에
// 그날 정해진 물웅덩이, 걸어서 밟으면 첨벙(폴 사이 선분 판정), 연속, 도시마다 첨벙 10번이면 +XP. 비 그치면 15분 동안 줄어들다 마름.
// 실제 three 로 원판 InstancedMesh 1개, 물결 있을 때만 프레임, 소리는 소리 켬일 때만
// Run: node tests/puddle-splash.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';

const rd = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const { createPuddles, puddleIn, puddlesNear, segHit, wetK, CELL, P_PROB, R_MIN, R_MAX, DRY_MIN, SAME_S, COMBO_S, GOAL, PUDDLE_XP, HIT_PAD, RIPPLE_S } = await import('../public/journey/puddle-core.js');

// 1. 규칙
{
  // 같은 날,칸이면 같은 웅덩이, 날이 바뀌면 다름, 칸 안에
  const a = puddlesNear(500, 800, 60, '2026-12-14', null), b = puddlesNear(500, 800, 60, '2026-12-14', null), c = puddlesNear(500, 800, 60, '2026-12-15', null);
  assert.deepEqual(a, b); assert.notDeepEqual(a.map(p => p.id), c.map(p => p.id));
  assert.ok(a.every(p => p.r >= R_MIN && p.r <= R_MAX && Math.floor(p.x / CELL) === +p.id.split('|')[1] && Math.floor(p.z / CELL) === +p.id.split('|')[2]));
  // 밀도: 칸의 약 P_PROB
  let n = 0, m = 0; for (let cx = 0; cx < 200; cx++) for (let cz = 0; cz < 50; cz++) { m++; if (puddleIn(cx, cz, 'd', null)) n++; }
  assert.ok(Math.abs(n / m - P_PROB) < .02, 'density ' + n / m);
  // 빈 땅이 아니면 없음
  assert.equal(puddlesNear(500, 800, 60, '2026-12-14', () => false).length, 0);
  // 선분 판정: 가운데 지나면 비율, 옆으로 비껴가면 -1, 줄어든 웅덩이는 더 작게
  const p = { x: 10, z: 0, r: 1 };
  assert.ok(Math.abs(segHit(0, 0, 20, 0, p) - .5) < 1e-9); assert.equal(segHit(0, 1.3, 20, 1.3, p), -1); assert.ok(segHit(0, 1 + HIT_PAD - .01, 20, 1 + HIT_PAD - .01, p) >= 0);
  assert.equal(segHit(0, .8, 20, .8, p, .5), -1, 'a drying puddle is smaller');
  // 마름
  assert.equal(wetK(true, null, 0), 1); assert.equal(wetK(false, null, 0), 0); assert.equal(wetK(false, 0, DRY_MIN * 3e4), .5); assert.equal(wetK(false, 0, DRY_MIN * 6e4 + 1), 0);
  // 첨벙: 같은 웅덩이는 SAME_S 초 안에 다시 안 셈, 연속, GOAL 한 번, 기록
  const sv = {}, pd = createPuddles(sv), q = i => ({ id: 'q' + i, x: i, z: 0, r: 1 });
  let e = pd.step('busan', [{ p: q(1), t: 1000 }], 1000); assert.equal(e.length, 1); assert.equal(e[0].combo, 1);
  assert.equal(pd.step('busan', [{ p: q(1), t: 2000 }], 2000).length, 0, 'same puddle again too soon');
  e = pd.step('busan', [{ p: q(2), t: 2500 }, { p: q(3), t: 2700 }], 2800); assert.deepEqual(e.map(x => x.combo), [2, 3]); assert.ok(e[0].rec && e[1].rec);
  e = pd.step('busan', [{ p: q(1), t: 1000 + SAME_S * 1000 + 10 }], 1000 + SAME_S * 1000 + 10); assert.equal(e[0].combo, 4);
  e = pd.step('busan', [{ p: q(4), t: 20000 }], 20000); assert.equal(e[0].combo, 1, `combo broken after ${COMBO_S} s`); assert.equal(e[0].rec, false);
  let goals = 0; for (let i = 5; i < 20; i++) for (const x of pd.step('busan', [{ p: q(i), t: 30000 + i * 5000 }], 30000 + i * 5000)) goals += x.goal;
  assert.equal(goals, 1); assert.equal(sv.puddle.cities.busan.n, 20); assert.equal(sv.puddle.cities.busan.best, 4); assert.ok(sv.puddle.cities.busan.t > 0);
  pd.reset(); assert.equal(pd.run, 0);
  const bad = { puddle: { cities: [], total: -1 } }; createPuddles(bad); assert.deepEqual(bad.puddle, { cities: {}, total: 0 });
}

// 2. 게임: 부산 해운대 근처, 비 오는 날, 실제 three
const O = JSON.parse(rd('public/chunks/manifest.json')).origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const [bx, bz] = toXZ(35.1631, 129.1636);
let T = Date.parse('2026-12-14T11:00:00+09:00'); Date.now = () => T;
const DAY = '2026-12-14';
const els = [];
const el = () => { const o = { classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, toggle() {}, contains(c) { return this.s.has(c); } }, setAttribute() {}, style: {}, innerHTML: '', appendChild() {}, remove() {}, addEventListener(t, f) { (o.on ||= {})[t] = f; } }; els.push(o); return o; };
globalThis.document = { createElement: el, getElementById: () => null, head: { appendChild() {} }, body: { appendChild() {}, classList: { toggle() {}, contains: () => false } }, documentElement: { style: { setProperty() {} } }, activeElement: null, hidden: false };
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {}; globalThis.setInterval = () => ({ unref() {} }); globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
const rafQ = []; globalThis.requestAnimationFrame = f => (rafQ.push(f), rafQ.length); globalThis.cancelAnimationFrame = () => { rafQ.length = 0; };
const starts = [];
class FakeAC { constructor() { this.currentTime = 0; this.state = 'running'; this.sampleRate = 8000; this.destination = {}; }
  createBuffer(c, len) { const d = new Float32Array(len); return { getChannelData: () => d }; }
  createGain() { return { gain: { value: 0 }, connect() {}, disconnect() {} }; }
  createBufferSource() { return { buffer: null, playbackRate: { value: 1 }, connect() {}, disconnect() {}, start: () => starts.push(1) }; } }
globalThis.AudioContext = FakeAC; delete globalThis.__koopAC;
const scene = new THREE.Scene();
let road = () => false;
const G = { THREE, scene, st: { pos: { x: bx, z: bz }, mode: 'walk' }, env: { tod: 'noon' }, weather: { mode: 'clear' }, heightAt: () => 2, coverAt: () => 1, streamer: { collider: { kindAt: (x, z) => (road(x, z) ? 1 : 0), roofAt: () => -Infinity } }, traffic: { riding: null, agents: [] } };
const all = [], paid = [];
const { createCityDiscovery } = await import('../public/journey/city-discovery.js');
const cd = createCityDiscovery({ toast: m => all.push(m), toXZ, G, reward: (x, w) => paid.push([x, w]), teleport: () => {} });
const box = els.find(o => o.id === 'journey-puddle'); assert.ok(box);
const at = (x, z, ms = 600) => { G.st.pos = { x, z }; T += ms; return cd.checkPuddle(x, z, T); };
const mesh = () => scene.getObjectByName('journey-puddle');
// 맑으면 없음
at(bx, bz); assert.equal(mesh(), undefined); assert.ok(!box.classList.contains('on'));
// 비: 상자, 웅덩이(40 m 안), 프레임 없음
G.weather.mode = 'rain'; at(bx, bz);
const near = puddlesNear(bx, bz, 40, DAY, null).sort((a, b) => Math.hypot(a.x - bx, a.z - bz) - Math.hypot(b.x - bx, b.z - bz));
assert.ok(near.length >= 5, 'puddles near ' + near.length);
const m = mesh(); assert.ok(m?.isInstancedMesh); assert.equal(m.count, Math.min(60, near.length)); assert.equal(rafQ.length, 0, 'no frames without ripples');
assert.ok(m.material.transparent && !m.material.depthWrite && m.material.roughness < .2);
assert.ok(box.innerHTML.includes('☔ 물웅덩이 첨벙') && box.innerHTML.includes('웅덩이를 밟아 보세요'));
// 웅덩이를 가로질러 걷기: 첨벙, 물결(밟은 순간부터), 프레임
const cross = (q, ms = 800) => { at(q.x - q.r - 1.5, q.z, 3000); const t0 = T; const ev = at(q.x + q.r + 1.5, q.z, ms); return { ev, t0 }; };
const p0 = near[0], { ev, t0 } = cross(p0);
assert.equal(ev.length >= 1 && ev.some(e => e.p.id === p0.id), true); const e0 = ev.find(e => e.p.id === p0.id);
assert.ok(e0.t > t0 && e0.t < T, 'hit time inside the step');
assert.equal(m.count, Math.min(60, puddlesNear(G.st.pos.x, G.st.pos.z, 40, DAY, null).length) + ev.length, 'ripple drawn'); assert.equal(rafQ.length, 1, 'frames while rippling');
assert.ok(box.innerHTML.includes('첨벙 ') && box.innerHTML.includes(`이 도시 첨벙 ${ev.length}/${GOAL}`));
const rip = m.count - 1, sc = () => { const M = new THREE.Matrix4(), s = new THREE.Vector3(); m.getMatrixAt(rip, M); M.decompose(new THREE.Vector3(), new THREE.Quaternion(), s); return s.x; };
const s0 = sc(); T += 200; rafQ.shift()(T); assert.ok(sc() > s0, 'ripple spreads');
T += RIPPLE_S * 1000; rafQ.shift()(T); assert.equal(rafQ.length, 0, 'no frames after the ripple');
// 프레임이 멈춰도(숨은 탭 등) 물결이 끝나면 다음 폴에서 지움
{ T += 5000; const r = cross(near[3]); assert.ok(r.ev.length >= 1); const c1 = mesh().count; rafQ.length = 0; at(G.st.pos.x, G.st.pos.z, 1000); assert.equal(mesh().count, c1 - r.ev.length, 'stale ripple cleared without frames'); }
// 차 타면 첨벙 없음
G.traffic.riding = { id: 1 }; const p1 = near[1]; assert.equal(cross(p1).ev.length, 0); G.traffic.riding = null;
// 차도 위엔 웅덩이 없음
road = () => true; T += 3600e3; G.weather.mode = 'rain'; at(bx + 30, bz); assert.equal(mesh(), undefined, 'no puddles on the carriageway'); road = () => false; at(bx, bz);
// 첨벙 10번: 토스트, XP, 저장
const pool = puddlesNear(bx, bz, 120, DAY, null);
for (const q of pool) { if (all.length) break; cross(q); }
assert.deepEqual(all, [`☔ 부산 물웅덩이 첨벙 ${GOAL}번 +${PUDDLE_XP} XP`]); assert.deepEqual(paid, [[PUDDLE_XP, 0]]);
assert.ok(JSON.parse([...mem.values()].find(v => v.includes('"puddle"'))).puddle.cities['부산'].n >= GOAL);
assert.ok(!box.innerHTML.includes('이 도시 첨벙'), 'progress line gone after the goal');
// 연속: 붙은 웅덩이 둘을 빠르게
const pair = (() => { for (const a of pool) for (const b of pool) if (a !== b && Math.abs(a.z - b.z) < .3 && b.x > a.x && b.x - a.x < 9) return [a, b]; return null; })();
// 시작점까지는 15 m 넘게 건너뛰어(걷기 아님) 첫 웅덩이를 미리 밟지 않게
if (pair) { T += 10000; at(pair[0].x - 2, pair[0].z + 30, 4000); at(pair[0].x - 2, pair[0].z, 4000); const e2 = at(pair[1].x + 2, pair[1].z, 1500); assert.deepEqual(e2.map(e => [e.p.id, e.combo]), [[pair[0].id, 1], [pair[1].id, 2]]); assert.ok(box.innerHTML.includes('연속 2번')); }
// 소리: 켬일 때만
assert.equal(starts.length, 0);
mem.set('seoulworld.ui.v1', JSON.stringify({ snd: 1 })); T += 10000; const n0 = cd.puddles.saved.total; cross(near[2]); assert.equal(starts.length, cd.puddles.saved.total - n0); assert.ok(starts.length >= 1); mem.delete('seoulworld.ui.v1');
// 비 그침: 마르는 중(줄어듦), 15분이면 사라짐
T += 5000; rafQ.length = 0; G.st.pos = { x: bx, z: bz }; at(bx, bz); at(bx, bz, 2000); const big = mesh().count; assert.equal(big, Math.min(60, near.length), 'ripples settled');
const sumScale = () => { let s = 0; const M = new THREE.Matrix4(), v = new THREE.Vector3(); for (let i = 0; i < mesh().count; i++) { mesh().getMatrixAt(i, M); M.decompose(new THREE.Vector3(), new THREE.Quaternion(), v); s += v.x; } return s; };
const full = sumScale();
G.weather.mode = 'clear'; at(bx, bz, DRY_MIN * 3e4); assert.ok(box.innerHTML.includes('비가 그쳤어요: 웅덩이가 마르는 중'));
assert.equal(mesh().count, big); assert.ok(Math.abs(sumScale() / full - .5) < .03, 'half size halfway');
at(bx, bz, DRY_MIN * 3e4 + 1000); assert.equal(mesh(), undefined, 'dried'); assert.ok(!box.classList.contains('on'));
// 서울에서는 없음
G.weather.mode = 'rain'; at(0, 0); assert.equal(mesh(), undefined);
const card = cd.puddleCard(); assert.ok(card.title === '☔ 물웅덩이 첨벙 (도시 1곳)' && card.desc.includes('<span>부산</span> <small>연속 '));

// 3. 연결
const cdSrc = rd('public/journey/city-discovery.js'), qs = rd('public/quests/quests.js');
assert.ok(cdSrc.includes('safe.checkStone(G.st.pos.x, G.st.pos.z); safe.checkPuddle(G.st.pos.x, G.st.pos.z);'));
assert.ok(qs.includes('if (cd.puddleCard) { const v = cd.puddleCard(); addCard(v.got, v.title, v.desc, []); }'));
for (const s of [rd('public/journey/puddle-core.js'), cdSrc, qs]) assert.ok(!/[\u00b7\u2013\u2014]/.test(s));

// 4. 영어
const dict = JSON.parse(rd('public/i18n/en.json'));
const w2 = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const vctx = vm.createContext({ window: w2, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => w2.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(rd('public/i18n/i18n.js'), vctx);
await w2.__i18n.enable();
const tr = s => w2.__i18n.tr(s);
assert.ok(/^☔ 10 puddle splashes in .+ \+10 XP$/.test(tr(all[0])) && !/[가-힣]/.test(tr(all[0])), tr(all[0]));
for (const s of ['☔ 물웅덩이 첨벙', '웅덩이를 밟아 보세요', '첨벙 3번', '첨벙 4번, 연속 2번', '이 도시 첨벙 3/10', '비가 그쳤어요: 웅덩이가 마르는 중']) assert.ok(!/[가-힣]/.test(tr(s)), s + ' -> ' + tr(s));

console.log(`[PASS] puddle splashing: in regional rain, puddles on open ground fixed per day and ${CELL} m cell (${P_PROB} of cells, ${R_MIN} to ${R_MAX} m, none on the carriageway), splashes found on the path between polls, not twice within ${SAME_S} s, combos within ${COMBO_S} s, ${GOAL} per city +${PUDDLE_XP} XP once; one InstancedMesh, frames only for ripples (${RIPPLE_S} s); not in a vehicle; sound only when on; puddles shrink for ${DRY_MIN} min after the rain then go; J card; English`);
process.exit(0);
