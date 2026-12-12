// [BLDG-D] gpu-a shots-1213-w 부산 센텀시티: block-yards(public/props/block-yards.js) plazas 켬(런타임 층)
//   1 센텀 35.1685,129.1345 큰 유리동 앞 돌 광장(덮개 6) = 5. 광장 격자(돌 화분 느티,의자,가로등), 35.1705,129.1325 등 마당 칸 줄이 안 들어간 남은 판,작은 속 = 앞마당 격자(10 m)
//   2 35.1675,129.1300 주차장 가 나무 섬: 한 덩이 밝은 판 대신 연석 고리 + 흙,풀(기운 땅에서도 바닥이 지반 아래, 위가 지반 위)
//   3 작은 잔디 조각(덮개 1,2, 10 ~ 299칸) 가장자리 연석: 한쪽 잔디, 한쪽 포장
//   plazas 끔(기본)은 켬의 부분집합(예전 호출은 광장,앞마당,연석 없음), 고층 한 동 TA1 규칙
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { ChunkCollider } from '../src/streamer.js';
import { ROOF_PALETTE, CHUNK_SIZE } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';
import { decodeTerrainTile } from '../src/chunk-decode.js';
const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
const O = manifest.origin, toXZ = (lat, lon) => [(lon - O.lon) * O.kx, -(lat - O.lat) * O.kz];
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const SPOTS = [['c1a', 35.1690, 129.1310], ['c1b', 35.1685, 129.1345], ['c2', 35.1675, 129.1300], ['c4a', 35.1705, 129.1325]].map(([id, la, lo]) => { const [x, z] = toXZ(la, lo); return [id, x, z, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)]; });
const SITES = SPOTS.map(([id, , , tx, tz]) => [id, tx, tz]);
const origFetch = globalThis.fetch;
globalThis.fetch = async url => { const s = String(url);
  if (s.endsWith('korea-overview.bin')) { const b = fs.readFileSync('public/data/korea-overview.bin'); return { ok: true, arrayBuffer: async () => ab(b) }; }
  if (s.endsWith('korea-atlas.json')) return { ok: true, json: async () => JSON.parse(fs.readFileSync('public/data/korea-atlas.json', 'utf8')) };
  const i = s.indexOf('korea/'); if (i >= 0) { const fp = path.join('public', s.slice(i)); if (!fs.existsSync(fp)) return { ok: false, status: 404 }; const b = fs.readFileSync(fp); return { ok: true, status: 200, arrayBuffer: async () => ab(b) }; }
  return new Response(null, { status: 404 }); };
const raws = new Map();
try {
  const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() }); await kr.readyP;
  for (const [, TX, TZ] of SITES) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const k = (TX + dx) + ',' + (TZ + dz); assert.ok(!manifest.chunks[k]); if (!raws.has(k)) raws.set(k, { tx: TX + dx, tz: TZ + dz, buf: (await kr.buildChunk(TX + dx, TZ + dz)).raw }); }
} finally { globalThis.fetch = origFetch; }
let last, rr; const ready = new Promise(r => { rr = r; });
globalThis.self = { location: { href: 'https://example.test/src/chunk-worker.js' }, postMessage(v) { last = v; if (v.type === 'ready') rr(); } };
globalThis.postMessage = (...a) => globalThis.self.postMessage(...a);
globalThis.fetch = async () => ({ json: async () => ({ circles: [] }) });
const built = new Map();
try {
  await import('../src/chunk-worker.js');
  self.onmessage({ data: { type: 'init', grid: { x0: -25000, z0: -25000, nx: 2, nz: 2, cell: 50000 }, tables: WORKER_TABLES, roofPalette: ROOF_PALETTE } }); await ready;
  for (const [k, r] of raws) { last = null; self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.buf.slice(0) } }); assert.equal(last?.type, 'built'); built.set(k, { ...r, coll: last.coll, roads: last.roadSegs, shop: last.shop }); }
} finally { delete globalThis.self; globalThis.fetch = origFetch; }
const sp = await import('../src/street-props.js');
const L = { THREE, createStreetProps: sp.createStreetProps, pip: sp.pip, run: sp.run, mergeParts: sp.mergeParts, warm: sp.warm, isBldg: sp.isBldg, ring: sp.ring, hash: sp.hash };
const cc = new ChunkCollider(); for (const [k, c] of built) cc.setChunk(k, c.coll);




// 지형 덮개(런타임 buildTerrain, 오프라인 자료): 1 km 타일을 미리 지어 동기 조회
const ROOT = process.cwd(), f1 = globalThis.fetch;
globalThis.fetch = async url => { const s = String(url); if (!/^https?:/.test(s)) { const fp = path.join(ROOT, 'public', s.replace(/^\.?\//, '')); if (fs.existsSync(fp)) { const b = fs.readFileSync(fp); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } } return new Response(null, { status: 404 }); };
const krT = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() }); await krT.readyP;
const TT = new Map();
for (const [, , , TX, TZ] of SPOTS) for (let a = Math.floor((TX * 500 - 60) / 1000); a <= Math.floor((TX * 500 + 560) / 1000); a++) for (let b = Math.floor((TZ * 500 - 60) / 1000); b <= Math.floor((TZ * 500 + 560) / 1000); b++) if (!TT.has(a + ',' + b)) TT.set(a + ',' + b, decodeTerrainTile(await krT.buildTerrain(a, b, undefined, false), 1));
globalThis.fetch = f1;
const cover = (x, z) => { const t = TT.get(Math.floor(x / 1000) + ',' + Math.floor(z / 1000)); return t ? t.cover[Math.round((z - t.z0) / t.cell) * t.n + Math.round((x - t.x0) / t.cell)] : 0; };
const BY = (await import('../public/props/block-yards.js')).make(L);
const EX = [...BY.exOf(['public/props-ext/ktx-stations.json', 'public/data/lot-gates.json', 'public/props/rest-areas.json'].map(f => JSON.parse(fs.readFileSync(f, 'utf8'))))];
const MK = (await import('../public/props/apt-lots.js')).make(L).circlesOf({ manifest });


const SPDATA = (await import('../public/props/small-parks-data.js')).SMALL_PARKS, PARKS = BY.parksOf(SPDATA);
const res = {};
const lin = c => c.map(v => v ** 2.2);
const near = (a, x, z) => a.length ? Math.min(...a.map(y => Math.hypot(y.x - x, y.z - z))) : Infinity;
for (const [id, x, z, TX, TZ] of SPOTS) {
  const nb = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) nb.push(built.get((TX + dx) + ',' + (TZ + dz)));
  const c = built.get(TX + ',' + TZ), blds = nb.flatMap(n => n.coll.filter(b => !b.bx && !b.tank && !b.ledge).flatMap(b => cc.quads(b))), roads = nb.flatMap(n => n.roads);
  const rd = sp.run(sp.roadIndex(roads, 9, undefined, 0.3)), bAt = sp.gridIndex(blds, b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]);
  const inB = (px, pz) => bAt(px, pz).some(o => sp.isBldg(o) && sp.pip(px, pz, o.pts));
  const ctx = { tx: TX, tz: TZ, coll: c.coll, bAt, rd, H: () => 0, cover, ex: EX, roads, parks: PARKS, mk: MK, lots: true };
  const items = BY.place({ ...ctx, plazas: true }), R = { ...BY.placeSteps.last };
  assert.equal(JSON.stringify(BY.place({ ...ctx, plazas: true })), JSON.stringify(items), `${id}: deterministic`);
  const old = BY.place(ctx), R0 = { ...BY.placeSteps.last };
  assert.ok(!R0.plazas.length && !R0.forecourts.length && !R0.curbs && !R0.pTrees, `${id}: plazas off adds nothing new`);
  // 켬 - 끔 = 더해진 것(끔 항목은 모두 그대로)
  const cnt = new Map(); for (const it of old) { const k = JSON.stringify(it); cnt.set(k, (cnt.get(k) || 0) + 1); }
  const add = items.filter(it => { const k = JSON.stringify(it), v = cnt.get(k); if (v) { cnt.set(k, v - 1); return false; } return true; });
  assert.ok([...cnt.values()].every(v => v === 0), `${id}: plazas on keeps every old item`);
  const r = res[id] = { yards: R.yards.length, stalls: R.stalls.length, plazas: R.plazas.length, nearestPlaza: +near(R.plazas, x, z).toFixed(0), forecourts: R.forecourts.length, nearestForecourt: +near(R.forecourts, x, z).toFixed(0), pTrees: R.pTrees, pLamps: R.pLamps, pBenches: R.pBenches, curbs: R.curbs, patches: R.patches, added: add.length };
  // 1 광장(c1b), 앞마당(c4a)
  if (id === 'c1b') assert.ok(r.nearestPlaza < 80 && R.pTrees >= 10 && R.pLamps >= 2 && R.pBenches >= 10, `${id}: stone plaza dressed at the shot ${JSON.stringify(r)}`);
  if (id === 'c4a') assert.ok(r.nearestForecourt < 80 && R.pTrees >= 5, `${id}: forecourt at the shot ${JSON.stringify(r)}`);
  const planters = add.filter(it => it.s[0] === 1.8 && it.s[2] === 1.8), trees = add.filter(it => it.tree), poles = add.filter(it => it.s[0] === 0.12 && it.s[1] === 6);
  const curbs = add.filter(it => it.s[1] === 0.15 && (it.s[0] === 0.12 || it.s[2] === 0.12));
  assert.equal(planters.length, R.pTrees, `${id}: one planter per plaza tree`); assert.equal(curbs.length, R.curbs, `${id}: curb count`);
  assert.equal(poles.length, R.pLamps, `${id}: lamp count`);
  for (const it of [...planters, ...poles]) {
    assert.ok(!inB(it.x, it.z) && !rd(it.x, it.z, 1.9, 9, 0, 1), `${id}: plaza part off roads and buildings`);
    assert.ok([0, 6].includes(cover(it.x, it.z)), `${id}: plaza part on paving or stone plaza (${cover(it.x, it.z)})`);
    assert.ok(R.stalls.every(s => Math.hypot(s.x - it.x, s.z - it.z) > 4), `${id}: plaza part clear of yard stalls`);
  }
  for (const t of trees) assert.ok(planters.some(p => Math.hypot(p.x - t.x, p.z - t.z) < 1e-6 && Math.abs(t.y - (p.y + p.s[1] / 2)) < 1e-6), `${id}: plaza tree stands on its planter`);
  // 3 연석: 건물,길 밖, 한쪽 잔디(1,2) 다른 쪽 포장(0)
  for (const it of curbs) {
    const nrm = it.s[0] === 0.12 ? [1, 0] : [0, 1], sides = [-1, 1].map(sg => cover(it.x + nrm[0] * sg * 0.3, it.z + nrm[1] * sg * 0.3));
    assert.ok(!inB(it.x, it.z) && !rd(it.x, it.z, 0.2, 9, 0, 1), `${id}: curb off roads and buildings`);
    assert.ok(sides.includes(0) && sides.some(v => v === 1 || v === 2), `${id}: curb between grass and paving (${sides})`);
  }
  if (id === 'c2') assert.ok(R.curbs >= 20, `${id}: grass patch curbs (${R.curbs})`);
  // 2 나무 섬: 연석 고리 4 + 흙, 기운 땅(H = 0.04 x + 0.03 z)에서 바닥 ≤ 네 모서리 최저, 위 ≥ 최고 + 0.1
  const HS = (px, pz) => 0.04 * (px - x) + 0.03 * (pz - z);
  const sl = BY.place({ ...ctx, H: HS, plazas: true }), CURBC = JSON.stringify(lin([0.62, 0.62, 0.6]));
  const soils = sl.filter(it => it.s[0] === 4.3 && it.s[2] === 2.0);
  assert.ok(id === 'c4a' || soils.length >= 3, `${id}: tree islands (${soils.length})`);
  for (const so of soils) {
    // 이 섬 고리: 같은 yaw, 섬 로컬 (v 쪽 ±1.075 또는 u 쪽 ±2.225) 자리
    const ring = sl.filter(it => { if (JSON.stringify(it.col) !== CURBC || Math.abs(it.yaw - so.yaw) > 1e-9) return false; const dx = it.x - so.x, dz = it.z - so.z, lx = dx * Math.cos(so.yaw) - dz * Math.sin(so.yaw), lz = dx * Math.sin(so.yaw) + dz * Math.cos(so.yaw); return Math.abs(Math.abs(lx) + Math.abs(lz) - 1.075) < 1e-6 && Math.min(Math.abs(lx), Math.abs(lz)) < 1e-6 || Math.abs(Math.abs(lx) + Math.abs(lz) - 2.225) < 1e-6 && Math.min(Math.abs(lx), Math.abs(lz)) < 1e-6; });
    assert.equal(ring.length, 4, `${id}: island curb ring`);
    const cy = Math.cos(so.yaw), sy = Math.sin(so.yaw), hs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => HS(so.x + cy * p * 2.3 + sy * q * 1.15, so.z - sy * p * 2.3 + cy * q * 1.15));
    for (const rg of ring) { assert.ok(rg.y - rg.s[1] / 2 <= Math.min(...hs) + 1e-6, `${id}: island ring bottom below the ground`); assert.ok(rg.y + rg.s[1] / 2 >= Math.max(...hs) + 0.1 - 1e-6, `${id}: island ring top above the ground`); }
    assert.ok(so.y - so.s[1] / 2 <= Math.min(...hs) + 1e-6 && so.y + so.s[1] / 2 < Math.max(...ring.map(q => q.y + q.s[1] / 2)), `${id}: island soil inside the ring`);
    r.islands = soils.length;
  }
}
console.log('[PASS] regional-centum-yards', JSON.stringify(res));
process.exit(0);
