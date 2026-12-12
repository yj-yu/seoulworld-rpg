// [BLDG-D] gpu-a shots-1213-v 송도 1,2, 둔산 2: block-yards(public/props/block-yards.js)를 신도시 큰 블록으로
//   송도 1(37.3900,126.6380): 30 ~ 70 m 탑 몇 동만 띄어 서 '100 m 안 4동' 규칙에 안 걸리던 맨 회색 판 = 고층 바닥 상자 규칙(TALL, TR, TA)으로 마당(칸 줄,나무,가로등)
//   송도 2(37.3930,126.6370): 농경지 덮개(11) 빈 땅 잔디 = lots 녹지(길,나무 줄,가로등,의자, 포장과 맞닿은 둘레 철망, 길 끝 틈). 둔산 2(36.3510,127.3840): 마당
//   lots 끔(기본)은 예전 녹지 그대로(농경지 녹지 없음, 길은 숲,잔디 덮개 위)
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
const SPOTS = [['songdo-1', 37.3900, 126.6380], ['songdo-2', 37.3930, 126.6370], ['dunsan-2', 36.3510, 127.3840]].map(([id, la, lo]) => { const [x, z] = toXZ(la, lo); return [id, x, z, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)]; });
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
for (const [id, x, z, TX, TZ] of SPOTS) {
  const nb = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) nb.push(built.get((TX + dx) + ',' + (TZ + dz)));
  const c = built.get(TX + ',' + TZ), blds = nb.flatMap(n => n.coll.filter(b => !b.bx && !b.tank && !b.ledge).flatMap(b => cc.quads(b))), roads = nb.flatMap(n => n.roads);
  const rd = sp.run(sp.roadIndex(roads, 9, undefined, 0.3)), bAt = sp.gridIndex(blds, b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]);
  const inB = (px, pz) => bAt(px, pz).some(o => sp.isBldg(o) && sp.pip(px, pz, o.pts));
  const ctx = { tx: TX, tz: TZ, coll: c.coll, bAt, rd, H: () => 0, cover, ex: EX, roads, parks: PARKS, mk: MK };
  const items = BY.place({ ...ctx, lots: true }), R = { ...BY.placeSteps.last };
  assert.equal(JSON.stringify(BY.place({ ...ctx, lots: true })), JSON.stringify(items), `${id}: deterministic`);
  const old = BY.place(ctx), R0 = { ...BY.placeSteps.last };
  // lots 끔 = 예전 녹지: 농경지 녹지 없음, 길은 숲,잔디 덮개
  assert.ok(!R0.greens.some(g => g.lot) && R0.gTrees === 0 && R0.fence === 0, `${id}: lots off keeps the old greens`);
  for (const it of old.filter(it => it.s[0] === 2.2 && it.s[1] === 0.1)) assert.ok([1, 2].includes(cover(it.x, it.z)), `${id}: lots off: path on forest or grass cover`);
  // 켬 - 끔 = 더해진 것(앞 마당 부분은 같음)
  const cnt = new Map(); for (const it of old) { const k = JSON.stringify(it); cnt.set(k, (cnt.get(k) || 0) + 1); }
  const add = items.filter(it => { const k = JSON.stringify(it), v = cnt.get(k); if (v) { cnt.set(k, v - 1); return false; } return true; });
  assert.ok([...cnt.values()].every(v => v === 0), `${id}: lots on keeps every old item`);
  const near = a => a.length ? Math.min(...a.map(y => Math.hypot(y.x - x, y.z - z))) : Infinity;
  const lotG = R.greens.filter(g => g.lot);
  const r = res[id] = { yards: R.yards.length, nearestYard: +near(R.yards).toFixed(0), stallsIn150m: R.stalls.filter(s => Math.hypot(s.x - x, s.z - z) < 150).length, lotGreens: lotG.length, nearestLot: +near(lotG).toFixed(0), added: add.length, gTrees: R.gTrees, fence: R.fence, pathM: R.pathM, gLamps: R.gLamps };
  // 1. 마당(송도 1: 고층 바닥 상자 규칙, 둔산 2)
  if (id !== 'songdo-2') assert.ok(r.nearestYard < 100 && r.stallsIn150m >= 40, `${id}: yard at the shot ${JSON.stringify(r)}`);
  // 2. 빈 땅 녹지(송도 2)
  if (id === 'songdo-2') assert.ok(r.nearestLot < 150 && R.gTrees >= 20 && R.fence >= 100 && add.some(it => it.lh), `${id}: lot green at the shot ${JSON.stringify(r)}`);
  const paths = add.filter(it => it.s[0] === 2.2 && it.s[1] === 0.1), trees = add.filter(it => it.tree), fences = add.filter(it => it.s[1] === 1.2 && (it.s[0] === 0.05 || it.s[2] === 0.05)), poles = add.filter(it => it.s[0] === 0.12 && it.s[1] === 6);
  assert.equal(trees.length, R.gTrees - R0.gTrees, `${id}: tree count`); assert.equal(fences.length, R.fence, `${id}: fence count`);
  for (const it of paths) {
    const ax = Math.sin(it.yaw), az = Math.cos(it.yaw);
    for (const t of [-it.s[2] / 2, 0, it.s[2] / 2]) { const px = it.x + ax * t, pz = it.z + az * t; assert.ok(!inB(px, pz) && !rd(px, pz, 1.0, 9, 0, 1), `${id}: lot path off roads and buildings`); }
    assert.ok([1, 2, 11].includes(cover(it.x, it.z)), `${id}: lot path on green or lot cover`);
  }
  for (const it of trees) assert.ok(!inB(it.x, it.z) && !rd(it.x, it.z, 1.4, 9, 0, 1) && [1, 2, 11].includes(cover(it.x, it.z)), `${id}: lot tree on the lot, off roads and buildings`);
  for (const it of poles) assert.ok(!inB(it.x, it.z) && !rd(it.x, it.z, 0.3, 9, 0, 1), `${id}: lot lamp off roads and buildings`);
  // 철망: 건물,차도 밖, 덮개 경계(안쪽 0.7 m 칸은 녹지 덮개, 바깥 1.3 m는 포장 0), 길 조각 위 아님
  for (const it of fences) {
    const along = it.s[0] === 0.05 ? [0, 1] : [1, 0], nrm = [along[1], along[0]];
    assert.ok(!inB(it.x, it.z) && !rd(it.x, it.z, 0.3, 9, 0, 1), `${id}: fence off roads and buildings`);
    const sides = [-1, 1].map(sg => cover(it.x + nrm[0] * sg * 1.3, it.z + nrm[1] * sg * 1.3));
    assert.ok(sides.includes(0), `${id}: fence on the lot edge facing paving (${sides})`);
    for (const p of paths) { const ax = Math.sin(p.yaw), az = Math.cos(p.yaw), dx = it.x - p.x, dz = it.z - p.z, u = dx * ax + dz * az, v = dx * az - dz * ax; assert.ok(!(Math.abs(u) < p.s[2] / 2 + 0.2 && Math.abs(v) < 1.2), `${id}: fence not across or on a path`); }
  }
  // 마당 칸과 안 겹침
  for (const s of R.stalls) assert.ok(!add.some(it => Math.hypot(it.x - s.x, it.z - s.z) < 1.5), `${id}: lot props clear of yard stalls`);
}
console.log('[PASS] regional-block-yards-lots', JSON.stringify(res));
process.exit(0);
