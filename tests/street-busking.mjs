// 거리 버스킹(public/journey/busk-core.js, city-discovery.js checkBusk,buskClap,buskCard, quests.js J 카드): 저녁 지방 도시 명소,번화가 가운데
// 날마다 다른 자리에 버스커(InstancedMesh 1개), 15 m 안에서 한 곡을 끝까지 들으면 도시마다 처음 +XP. 소리는 메뉴 '도시 거리 소리'가 켜졌을 때만
// 공용 문맥에 폴마다 0.8초 앞까지 예약(가짜 AudioContext 로 확인). 키 없음
// Run: node tests/street-busking.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';

const rd = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const B = await import('../public/journey/busk-core.js');
const { createBusking, buskerOn, evening, songFor, notesBetween, midiHz, TITLES, SHARE, EVE_H, LISTEN_R, LEAVE_R, SONG_BEATS, BUSK_XP, BUSK_PARTS } = B;
const { jegiSites } = await import('../public/journey/jegi-core.js');

// 1. 곡과 규칙
{
  const a = songFor('대구 동성로|2026-12-14'), b = songFor('대구 동성로|2026-12-14'), c = songFor('대구 동성로|2026-12-15');
  assert.deepEqual(a, b, 'same spot and day, same song'); assert.notDeepEqual(a.notes, c.notes, 'another day, another song');
  assert.ok(TITLES.includes(a.title)); assert.equal(a.beats, SONG_BEATS); assert.ok(Math.abs(a.secs - SONG_BEATS * 60 / a.bpm) < 1e-9);
  const titles = new Set(), bpms = new Set();
  for (let i = 0; i < 200; i++) { const s = songFor('s' + i); titles.add(s.title); bpms.add(s.bpm); assert.ok(s.secs >= 30 && s.secs <= 50, 'song length ' + s.secs);
    const mel = s.notes.filter(n => n[4] === 'm'), bass = s.notes.filter(n => n[4] === 'b');
    assert.ok(mel.length >= 60 && bass.length === SONG_BEATS / 2); assert.ok(s.notes.every(n => n[0] >= 0 && n[0] < SONG_BEATS && n[2] > 0 && n[3] > 0 && n[3] <= 1));
    assert.ok(mel.every(n => n[1] >= 52 && n[1] <= 90) && bass.every(n => n[1] >= 36 && n[1] < 62));
    // A A B A: 1~4마디와 5~8마디가 같음
    const bar = (k) => mel.filter(n => n[0] >= k && n[0] < k + 16).map(n => [n[0] - k, n[1]]);
    assert.deepEqual(bar(0), bar(16)); assert.deepEqual(bar(0), bar(48));
    for (let k = 1; k < s.notes.length; k++) assert.ok(s.notes[k][0] >= s.notes[k - 1][0]);
  }
  assert.equal(titles.size, TITLES.length); assert.ok(bpms.size >= 4);
  assert.deepEqual(notesBetween(a, 0, 1).map(n => n[0]).every(t => t >= 0 && t < 1), true);
  assert.ok(Math.abs(midiHz(69) - 440) < 1e-9 && Math.abs(midiHz(81) - 880) < 1e-9);
  assert.ok(evening(EVE_H[0]) && evening(21.9) && !evening(EVE_H[1]) && !evening(17.99));
  let on = 0; for (let i = 0; i < 400; i++) on += buskerOn({ name: 'x' + i }, '2026-12-14') ? 1 : 0; assert.ok(Math.abs(on / 4 - SHARE) < 10, 'share ' + on / 4);
  // 듣기: 15 m 안에서 시작, 25 m 밖이면 처음부터, 한 곡 끝까지면 도장 한 번
  const sv = {}, k = createBusking(sv), site = { name: 'p' }, song = { title: TITLES[0], secs: 30 };
  assert.equal(k.step({ site, city: '대구', song, d: LISTEN_R + 1, now: 0 }), null, 'not close enough');
  assert.equal(k.step({ site, city: '대구', song, d: 5, now: 0 }).type, 'start');
  assert.equal(k.step({ site, city: '대구', song, d: LEAVE_R - 1, now: 10000 }), null, 'a few steps back is fine');
  assert.equal(k.step({ site, city: '대구', song, d: LEAVE_R + 1, now: 20000 }).type, 'leave');
  k.step({ site, city: '대구', song, d: 5, now: 30000 }); assert.equal(k.step({ site, city: '대구', song, d: 5, now: 59000 }), null);
  const h = k.step({ site, city: '대구', song, d: 5, now: 60000 }); assert.ok(h.type === 'heard' && h.first && h.n === 1);
  assert.equal(k.step({ site, city: '대구', song, d: 5, now: 99000 }), null, 'once per listen'); assert.deepEqual(sv.busk.cities['대구'], { t: 60000, title: TITLES[0] });
  assert.equal(k.step(null).type, 'leave'); k.step({ site, city: '대구', song, d: 5, now: 1e5 }); assert.equal(k.step({ site, city: '대구', song, d: 5, now: 1e5 + 30000 }).first, false);
  assert.equal(k.clap(), 1); assert.equal(sv.busk.heard, 2);
  const bad = { busk: { cities: [], heard: -1, claps: 'x' } }; createBusking(bad); assert.deepEqual(bad.busk, { cities: {}, heard: 0, claps: 0 });
}

// 2. 게임: 오늘 버스커가 있는 대구 자리, 저녁 8시(KST), 실제 three, 가짜 AudioContext
const O = JSON.parse(rd('public/chunks/manifest.json')).origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const { CITY_DATA } = await import('../public/journey/city-data.js');
const sites = jegiSites(CITY_DATA, toXZ);
// 버스커가 나온 날과 자리 찾기(대구 먼저, 다른 자리와 260 m 넘게 떨어진 곳)
let day = null, site = null;
for (const city of ['대구', '부산', '광주', '대전', '울산', '인천']) {
  for (let dd = 14; dd <= 28 && !site; dd++) { const k = `2026-12-${dd}`; site = sites.filter(s => s.city === city).find(s => buskerOn(s, k) && sites.every(o => o === s || Math.hypot(o.x - s.x, o.z - s.z) > 260)) || null; if (site) day = k; }
  if (site) break;
}
assert.ok(site, 'a busker on some evening');
const CN = { 대구: '대구', 부산: '부산', 광주: '광주', 대전: '대전', 울산: '울산', 인천: '인천' }[site.city], EN = { 대구: 'Daegu', 부산: 'Busan', 광주: 'Gwangju', 대전: 'Daejeon', 울산: 'Ulsan', 인천: 'Incheon' }[site.city];
let T = Date.parse(`${day}T20:00:00+09:00`); Date.now = () => T;
const els = [];
const el = () => { const o = { classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, toggle() {}, contains(c) { return this.s.has(c); } }, setAttribute() {}, style: {}, innerHTML: '', appendChild() {}, remove() {}, addEventListener(t, f) { (o.on ||= {})[t] = f; } }; els.push(o); return o; };
globalThis.document = { createElement: el, getElementById: () => null, head: { appendChild() {} }, body: { appendChild() {}, classList: { toggle() {}, contains: () => false } }, documentElement: { style: { setProperty() {} } }, activeElement: null, hidden: false };
const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {}; globalThis.setInterval = () => ({ unref() {} }); globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
// 가짜 문맥: 예약한 음(시각, 주파수) 기록
const notes = [];
const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; }, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
class FakeAC { constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; FakeAC.made++; }
  createGain() { return { gain: param(), connect() {}, disconnect() {} }; }
  createOscillator() { const o = { type: '', frequency: { value: 0 }, connect() {}, disconnect() {}, start: t => notes.push([t, o.frequency.value, o.type]), stop() {} }; return o; } }
FakeAC.made = 0; globalThis.AudioContext = FakeAC; delete globalThis.__koopAC;
const scene = new THREE.Scene();
const G = { THREE, scene, st: { pos: { x: site.x + 300, z: site.z }, mode: 'walk' }, env: { tod: 'night' }, weather: { mode: 'clear' }, heightAt: () => 3, coverAt: () => 1, streamer: { collider: { kindAt: () => 0, roofAt: () => -Infinity } }, traffic: { riding: null, agents: [] } };
const all = [], paid = [];
const { createCityDiscovery } = await import('../public/journey/city-discovery.js');
const cd = createCityDiscovery({ toast: m => all.push(m), toXZ, G, reward: (x, w) => paid.push([x, w]), teleport: () => {} });
const box = els.find(o => o.id === 'journey-busk'); assert.ok(box);
const song = songFor(`${site.name}|${day}`);
const poll = (ms = 500) => { T += ms; if (globalThis.__koopAC) globalThis.__koopAC.currentTime += ms / 1000; return cd.checkBusk(G.st.pos.x, G.st.pos.z, T); };
// 멀리: 없음
poll(); assert.equal(scene.getObjectByName('journey-busk'), undefined); assert.ok(!box.classList.contains('on'));
// 150 m: 버스커가 보이지만 칸은 아직(60 m 밖)
G.st.pos = { x: site.x + 150, z: site.z }; poll();
const mesh = scene.getObjectByName('journey-busk'); assert.ok(mesh?.isInstancedMesh && mesh.count === BUSK_PARTS.length, 'one instanced mesh for the busker');
const m4 = new THREE.Matrix4(), v = new THREE.Vector3(); mesh.getMatrixAt(0, m4); v.setFromMatrixPosition(m4); assert.ok(Math.abs(v.y - (3 + BUSK_PARTS[0][4])) < 1e-6, 'on the ground');
const bx = v.x, bz = v.z;
assert.ok(!box.classList.contains('on'));
G.st.pos = { x: bx + 40, z: bz }; poll(); assert.ok(box.innerHTML.includes('가까이 가서 들어 보세요'));
assert.equal(notes.length, 0, 'no sound before listening'); assert.equal(FakeAC.made, 0);
// 소리 꺼짐(기본): 곡은 시작, 음은 없음, 켜는 곳 안내
G.st.pos = { x: bx + 6, z: bz }; poll(); assert.ok(cd.busk.cur, 'a new song starts when you come close');
assert.ok(box.innerHTML.includes(`🎸 〈${song.title}〉`) && box.innerHTML.includes('끝까지 듣기 0/') && box.innerHTML.includes('🔇'));
poll(); assert.equal(notes.length, 0, 'street sound off by default: silent'); assert.equal(FakeAC.made, 0);
// 소리 켬: 폴마다 0.8초 앞까지만 예약, 같은 음 두 번 예약 없음
mem.set('seoulworld.ui.v1', JSON.stringify({ snd: 1 }));
poll(); assert.equal(FakeAC.made, 1); assert.ok(!box.innerHTML.includes('🔇'));
const ac = globalThis.__koopAC, spb = 60 / song.bpm;
for (let i = 0; i < 6; i++) { poll(); assert.ok(notes.every(n => n[0] <= ac.currentTime + .8 + 1e-6), 'only 0.8 s ahead'); }
const keyset = notes.map(n => n[0].toFixed(4) + '|' + n[1] + '|' + n[2]); assert.equal(new Set(keyset).size, keyset.length, 'no note scheduled twice');
const exp = notesBetween(song, (3 * 500 / 1000) / spb, (ac.currentTime - 1 + .8) / spb).length; assert.ok(notes.length >= exp - 2 && notes.length > 5, `notes ${notes.length} / ${exp}`);
assert.ok(notes.every(n => song.notes.some(s => Math.abs(midiHz(s[1]) - n[1]) < 1e-6)), 'notes are from the song');
assert.ok(notes.some(n => n[2] === 'sine') && notes.some(n => n[2] === 'triangle'), 'bass and melody');
// 박수(단추): XP 없음
box.on.click({ target: { dataset: { busk: 'clap' }, closest: () => null } }); assert.ok(box.innerHTML.includes('고개 숙여')); assert.equal(paid.length, 0);
// 끝까지: 도장
for (let i = 0; i < 200 && !all.length; i++) poll();
assert.deepEqual(all, [`🎸 ${CN} 거리 공연 〈${song.title}〉 끝까지 들었어요 (버스킹 도시 1곳) +${BUSK_XP} XP`]); assert.deepEqual(paid, [[BUSK_XP, 0]]);
assert.ok(box.innerHTML.includes('끝까지 들었어요'));
assert.ok(JSON.parse(mem.get([...mem.keys()].find(k => k !== 'seoulworld.ui.v1' && mem.get(k).includes('"busk"')))).busk.cities[site.city]);
const n0 = notes.length; poll(); poll(); assert.ok(notes.length > n0, 'the busker keeps playing (song loops)');
// 멀어지면 끊김, 다시 오면 처음부터, 두 번째는 알림 없음
G.st.pos = { x: bx + LEAVE_R + 5, z: bz }; poll(); assert.equal(cd.busk.cur, null); const n1 = notes.length; poll(); assert.equal(notes.length, n1, 'silent once you walk off');
G.st.pos = { x: bx + 5, z: bz }; poll(); assert.ok(cd.busk.cur && !cd.busk.cur.done);
// 차 타면 끊김, 비 오면 버스커 없음(메시 치움), 낮,22시 뒤 없음
G.st.mode = 'car'; poll(); assert.equal(cd.busk.cur, null); G.st.mode = 'walk';
G.weather.mode = 'rain'; poll(); assert.equal(scene.getObjectByName('journey-busk'), undefined); assert.ok(!box.classList.contains('on')); G.weather.mode = 'clear';
T = Date.parse(`${day}T22:30:00+09:00`); poll(); assert.equal(scene.getObjectByName('journey-busk'), undefined, 'gone after 22 h');
T = Date.parse(`${day}T14:00:00+09:00`); poll(); assert.equal(scene.getObjectByName('journey-busk'), undefined, 'none in the daytime');
// 서울은 없음
T = Date.parse(`${day}T20:00:00+09:00`); const [sx, sz] = toXZ(37.5563, 126.9236); G.st.pos = { x: sx, z: sz }; for (let i = 0; i < 3; i++) poll(); assert.equal(scene.getObjectByName('journey-busk'), undefined);
const card = cd.buskCard(); assert.equal(card.title, '🎸 거리 공연 (도시 1곳)'); assert.ok(card.desc.includes(`<span>${CN}</span> <small>〈<span>${song.title}</span>〉</small>`));

// 3. 연결
const cdSrc = rd('public/journey/city-discovery.js'), qs = rd('public/quests/quests.js');
assert.ok(cdSrc.includes('safe.checkFish(G.st.pos.x, G.st.pos.z); safe.checkBusk(G.st.pos.x, G.st.pos.z);'));
assert.ok(qs.includes('if (cd.buskCard) { const v = cd.buskCard(); addCard(v.got, v.title, v.desc, []); }'));
assert.ok(!/addEventListener\?\.\('keydown'[^\n]*bk|bkKd|bkClaim/.test(cdSrc), 'no key for busking');
for (const s of [rd('public/journey/busk-core.js'), cdSrc, qs]) assert.ok(!/[\u00b7\u2013\u2014]/.test(s));

// 4. 영어: 곡 제목은 사전
const dict = JSON.parse(rd('public/i18n/en.json'));
for (const t of TITLES) assert.ok(dict[t] && !/[가-힣]/.test(dict[t]), t);
const w2 = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const ctx = vm.createContext({ window: w2, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => w2.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(rd('public/i18n/i18n.js'), ctx);
await w2.__i18n.enable();
const tr = s => w2.__i18n.tr(s);
assert.equal(tr(all[0]), `🎸 Listened to '${dict[song.title]}' by a busker in ${EN} (busking cities 1) +${BUSK_XP} XP`);
assert.equal(tr('🎸 거리 공연 (도시 1곳)'), '🎸 Street music (cities 1)');
for (const s of ['가까이 가서 들어 보세요', '끝까지 듣기 12/40초', '👏 박수', '🔇 메뉴 설정에서 도시 거리 소리를 켜면 들려요', '🎸 버스커가 고개 숙여 인사해요']) assert.ok(!/[가-힣]/.test(tr(s)), s + ' -> ' + tr(s));

console.log(`[PASS] street busking: evenings ${EVE_H[0]} to ${EVE_H[1]} h, about ${SHARE}% of regional sights and streets get a busker each day; songs are made from the spot and day (pentatonic melody A A B A over I-V-vi-IV bass, ${SONG_BEATS} beats, 30 to 50 s, ${TITLES.length} titles); listening within ${LISTEN_R} m to the end (not past ${LEAVE_R} m) stamps the city (+${BUSK_XP} XP); sound only with the street-sound setting on, scheduled 0.8 s ahead per poll on the shared context, never twice; busker one instanced mesh; rain, night, driving, leaving; none in Seoul; J card; English titles from the dictionary`);
process.exit(0);
