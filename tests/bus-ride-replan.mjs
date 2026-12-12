// 지방 버스 타기 카드 흠(gpu-a shots-1213-l 2절): 탄 직후 노선 계획을 다시 짜면(정류장 묶음 xsV, 터미널,시외 모듈 도착, 도로 다시 만들기)
// 노선이 새 순서의 새 물건이 되는데 버스는 옛 번호(ag.krt)를 들고 있어 다른 노선 차례를 읽음: 카드가 '노선 정류장 정보 없음'(약 15초),
// 그리고 nbWas 를 비워 모든 버스 이름을 다시 붙이며 같은 버스가 다른 번호(1 > 2). 실제 서면 도로,정류장으로 타고 다시 짜기를 일으켜 봄
// 함께: 다음 정류장은 서로 다른 이름(일반 말 '공공시설' 두 줄 잇따름), 영어 화면에서 노선 이름 'A ~ B' 가 양쪽 따로 번역,로마자
// Run: node tests/bus-ride-replan.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { CHUNK_SIZE, decodeChunk } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { loadTrafficPack } from '../src/fleet/models.js';
const { createTrafficManager } = await import(process.env.TRAFFIC_JS || '../src/traffic/index.js');
import '../scripts/lib/world-static.mjs';
import '../scripts/lib/han-river.mjs';
globalThis.postMessage = (...a) => globalThis.self?.postMessage(...a);

const ROOT = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chunks/manifest.json'), 'utf8')), O = manifest.origin;
globalThis.fetch = async url => {
  const s = String(url).replace(/^\.?\//, ''), fp = path.join(ROOT, 'public', s);
  if (!s.includes('://') && fs.existsSync(fp)) { const b = fs.readFileSync(fp); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
  return { ok: false, status: 404 };
};

// Seomyeon, Busan (the browser shot that had 0 cars 5 s after arrival)
const LAT = 35.1578, LON = 129.0597, X = (LON - O.lon) * O.kx, Z = (O.lat - LAT) * O.kz;
const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p });
await kr.readyP;
const ctx = Math.floor(X / CHUNK_SIZE), ctz = Math.floor(Z / CHUNK_SIZE), full = new Map();
for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
  const d = decodeChunk((await kr.buildChunk(ctx + dx, ctz + dz)).raw);
  // streamer roadSegs shape: { c, w, o, pts: [[x, z], ...] }
  full.set((ctx + dx) + ',' + (ctz + dz), d.roads.map(r => { const pts = []; for (let i = 0; i < r.pts.length; i += 2) pts.push([r.pts[i], r.pts[i + 1]]); return { c: r.c, w: r.w, o: r.flags & 1 ? 1 : 0, pts }; }));
}
const nRoads = [...full.values()].reduce((s, a) => s + a.filter(r => r.c <= 4).length, 0);
assert.ok(nRoads > 1000, `real Seomyeon near chunks carry city roads (${nRoads})`);
const order = [...full.keys()].sort((a, b) => { const d = k => { const [x, z] = k.split(',').map(Number); return (x - ctx) ** 2 + (z - ctz) ** 2; }; return d(a) - d(b); });

const loaded = new Map();
let cc = 1;
const streamer = {
  get committedCount() { return cc; },
  *roadWaysAround(x, z, r) { const x0 = Math.floor((x - r) / CHUNK_SIZE), x1 = Math.floor((x + r) / CHUNK_SIZE), z0 = Math.floor((z - r) / CHUNK_SIZE), z1 = Math.floor((z + r) / CHUNK_SIZE); for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) yield* loaded.get(tx + ',' + tz) || []; },
  roadSegsAround: () => [],
};
const coll = { hasRoad: () => false, roadAt: () => 0, sidewalkAt: () => -Infinity, kindAt: () => 1, push: () => null };
const trafficMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/traffic-meta.json'), 'utf8')), ws = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/world-static.json'), 'utf8'));
setTrafficMeta(trafficMeta);
await loadTrafficPack('models/traffic-pack.fmb');
globalThis.__game = { env: { tod: 'noon' } };
const st = { pos: new THREE.Vector3(0, 0, 0), mode: 'walk', yaw: 0, vy: 0, onGround: true };
// regional stops as public/props-ext/korea-stops.js hands them over (scene.userData.xs within 1.5 km, real public/korea/bs_*.json tiles)
const scene = new THREE.Scene(), xs = [];
for (const f of fs.readdirSync(path.join(ROOT, 'public/korea')).filter(f => /^bs_-?\d+_-?\d+\.json$/.test(f))) {
  const [gx, gz] = f.slice(3, -5).split('_').map(Number);
  if (Math.abs(gx * 16000 + 8000 - X) > 10000 || Math.abs(gz * 16000 + 8000 - Z) > 10000) continue;
  for (const s of JSON.parse(fs.readFileSync(path.join(ROOT, 'public/korea', f), 'utf8'))) { const x = s[0] / 10, z = s[1] / 10; if (Math.hypot(x - X, z - Z) < 1500) xs.push({ name: s[4], x, z, tx: s[2] / 1000, tz: s[3] / 1000, ref: s[5], routes: s[6] }); }
}
assert.ok(xs.length > 30, `real Seomyeon bus stops (${xs.length})`);
const T = createTrafficManager({ scene, manifest, heightAt: () => 0, coverAt: () => 0, coll, st, streamer, busLines: ws.busLines });
await T.readySignals;
T.update(1 / 30, st.pos, null, null);
const seoulBusCol = T.agents.filter(a => a.isBus).map(a => a.im.getColorAt(a.slot, new THREE.Color()).getHex()), seoulLines = T.agents.filter(a => a.isBus).map(a => a.l0?.no);


const frame = () => T.update(1 / 30, st.pos, null, null);
st.pos.set(X, 0, Z); T.onTeleport(st.pos); scene.userData.xs = xs; scene.userData.xsV = 1;
for (const k of order) loaded.set(k, full.get(k)); cc++;
for (let k = 0; k < 60; k++) frame();
const E = T.graph.edges.filter(e => e.kr && !e.dead), stopE = E.filter(e => e.stopS > 0), served = stopE.filter(e => e.b), rb = T.stats().regionalBus;
console.log(`[info] ${xs.length} stops within 1.5 km, ${stopE.length} snapped to an edge, ${served.length} on an estimated route; ${rb.routes} routes, planning ${rb.ms.toFixed(1)} ms`);
assert.ok(stopE.length >= 30 && served.length >= stopE.length * 0.9, 'estimated routes reach nearly every snapped stop');
console.log('[PASS] 1. routes cover the snapped stops');


// 노선 위 버스 하나 골라 옆에 서서 타기
const { nextStops } = await import('../public/journey/bus-ride-core.js');
for (let k = 0; k < 10 * 30; k++) frame();
const cand = T.agents.filter(a => a.isBus && a.active && a.edge?.kr && a.edge.nbs && a.motion[2] <= 0);
assert.ok(cand.length > 0, 'a regional bus on a route');
let rode = false;
for (const a of cand) { st.pos.set(a.motion[4], 0, a.motion[6]); st.mode = 'walk'; if (T.toggleBusRide()) { rode = true; break; } }
assert.ok(rode, 'boarded');
const r0 = T.riding;
assert.ok(r0 && r0.seq && r0.seq.includes(r0.e), 'on boarding the riding bus reads its own route order');
const no0 = r0.showNo, name0 = r0.showName;
const log = [];
for (let k = 0; k < 40 * 30; k++) {
  // 3 s 와 20 s 에 노선 다시 짜기(정류장 묶음이 바뀐 것처럼)
  // 플레이어(버스)가 움직이면 1.5 km 안 정류장 묶음이 바뀜: 순서가 달라지고 먼 정류장 몇 개가 빠짐
  if (k === 90 || k === 600) {
    const px = st.pos.x, pz = st.pos.z, far = xs.map((q, i) => [Math.hypot(q.x - px, q.z - pz), i]).sort((p, q) => q[0] - p[0]).slice(0, 6).map(v => v[1]);
    scene.userData.xs = (k === 90 ? xs.filter((_, i) => i % 3) : xs.filter((_, i) => !far.includes(i))).reverse(); scene.userData.xsV = (scene.userData.xsV | 0) + 1;
  }
  frame();
  const r = T.riding; if (!r) break;
  if (k % 15 === 0) log.push({ t: k / 30, no: r.showNo, name: r.showName, inSeq: !!r.seq?.includes(r.e), n: nextStops(r).length });
}
const bad = log.filter(l => l.n === 0), flip = log.filter(l => l.no !== no0 || l.name !== name0);
console.log(`[info] rode ${no0} (${name0}) 40 s with 2 re-plans: frames without next stops ${bad.length}/${log.length}, label changes ${flip.length}` + (bad.length ? ' first at ' + bad[0].t + ' s' : '') + (flip.length ? ', ' + flip[0].no + ' at ' + flip[0].t + ' s' : ''));
assert.equal(flip.length, 0, 'the riding bus keeps its number and name through re-plans');
assert.ok(bad.length <= 2, 'next stops stay known through re-plans (' + bad.length + ' samples without)');
assert.equal(T.stats().regionalBus.routes > 0, true);
assert.ok(log.length >= 75, 'rode the whole 40 s (' + log.length + ' samples)');

// 다음 정류장: 같은 이름은 건너뜀
const mk = (sn, L = 100) => ({ stopS: 50, sn, L });
const S = [mk('시민회관'), mk('구민회관'), mk('중앙병원'), mk('서면역')];
const ns = nextStops({ seq: S, i: 0, e: S[0], s: 0, loop: 0 });
assert.deepEqual(ns.map(v => v.name), ['공공시설', '병원', '서면역'], JSON.stringify(ns));
assert.deepEqual(ns.map(v => v.d), [50, 250, 350]);

// 영어: 노선 이름(첫 ~ 끝 정류장)과 타기 알림
const vm = await import('node:vm');
const dict = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/i18n/en.json'), 'utf8'));
const win = { __i18nStrict: false, __i18nDict: Promise.resolve({ ok: true, json: async () => dict }) };
const vctx = vm.createContext({ window: win, document: { documentElement: { lang: 'en', nodeType: 0 }, baseURI: 'http://x/' }, MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } }, URL, fetch: () => win.__i18nDict, console, setTimeout: () => 0, clearTimeout() {}, Promise });
vm.runInContext(fs.readFileSync(path.join(ROOT, "public/i18n/i18n.js"), "utf8"), vctx);
await win.__i18n.enable();
const tr = s => win.__i18n.tr(s), HAN = /[가-힣]/;
const board = trafficMeta.toast.board;
for (const nm of ['경상감영공원 ~ 경대사대부설고등학교', name0, '심야 진양교차로 ~ 서면역', '공공시설 ~ 병원']) {
  const a = tr(nm), b = tr(board.replace('{no}', '1').replace('{name}', nm));
  assert.ok(!HAN.test(a) && / ~ /.test(a), nm + ' => ' + a);
  assert.ok(!HAN.test(b) && b.includes(a.replace(/^Night /, '')), b);
}
assert.equal(tr('공공시설 ~ 병원'), 'Public facility ~ Hospital');
assert.match(tr('부전시장 ~ 경남공고'), / ~ Gyeongnam Technical High School$/);
// 이름이 아닌 글은 그대로(로마자로 바꾸지 않음)
assert.equal(tr('내리기 ~ 타기'), '내리기 ~ 타기');
console.log('[PASS] bus ride re-plan: the riding bus keeps its route label and its next stops through regional route re-plans; next stops have distinct names; route names translate in English');
process.exit(0);

