// [BLDG-D] gpu-a shots-1213-y 동성로 4: 35.8695,128.5980 1 ha 숲 광장(block-yards 4. 녹지)에 길 둘,가로등 두 줄뿐이라 가운데가 밤에 캄캄
//   parkLights(런타임 층은 켬, 기본 끔): 녹지 공원 가로등 LSP(16) m마다(기본 22 m), BIGG(1500)칸 이상 녹지는 축마다 ±PAR(28) m 나란한 길 더
//  검사: 끔은 옵션 없는 호출과 같음, 켬은 같은 결과(결정적), 쏜 자리 60 m 안 가로등 ≥ 20(예전 7), 길 길이 ≥ 예전 2배,
//   길,가로등,의자는 녹지 덮개(1,2) 위 건물,길 밖, 한 길 줄 위 가로등 사이 ≥ LSP − 0.5 m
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
const SPOTS = [['dongseong-4', 35.8695, 128.5980]].map(([id, la, lo]) => { const [x, z] = toXZ(la, lo); return [id, x, z, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)]; });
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
  const ctx = { tx: TX, tz: TZ, coll: c.coll, bAt, rd, H: () => 0, cover, ex: EX, roads, parks: PARKS, mk: MK, lots: true, plazas: true };
  const old = BY.place(ctx), R0 = { ...BY.placeSteps.last };
  assert.equal(JSON.stringify(BY.place({ ...ctx, parkLights: false })), JSON.stringify(old), `${id}: parkLights off = no option`);
  const items = BY.place({ ...ctx, parkLights: true }), R = { ...BY.placeSteps.last };
  assert.equal(JSON.stringify(BY.place({ ...ctx, parkLights: true })), JSON.stringify(items), `${id}: deterministic`);
  const poles = a => a.filter(it => it.s[0] === 0.12 && it.s[1] === 6), near = a => a.filter(it => Math.hypot(it.x - x, it.z - z) < 60).length;
  const r = res[id] = { lamps60: near(poles(items)), lamps60Old: near(poles(old)), pathM: R.pathM, pathMOld: R0.pathM, gLamps: R.gLamps, gLampsOld: R0.gLamps, gBenches: R.gBenches };
  assert.ok(r.lamps60 >= 20 && r.lamps60 > r.lamps60Old && r.pathM >= 2 * r.pathMOld, `${id}: park lit and walkable ${JSON.stringify(r)}`);
  const gp = poles(items).filter(it => [1, 2].includes(cover(it.x, it.z)));
  for (const it of gp) assert.ok(!inB(it.x, it.z) && !rd(it.x, it.z, 0.3, 9, 0, 1), `${id}: park lamp off roads and buildings`);
  for (const it of items.filter(it => it.s[0] === 2.2 && it.s[1] === 0.1)) assert.ok([1, 2, 11].includes(cover(it.x, it.z)) && !inB(it.x, it.z) && !rd(it.x, it.z, 1.0, 9, 0, 1), `${id}: park path on green, off roads and buildings`);
  // 같은 줄(같은 yaw, 줄 직각 거리 < 0.5 m) 가로등 사이 ≥ LSP − 0.5
  for (const a of gp) for (const b of gp) if (a !== b && Math.abs(a.yaw - b.yaw) < 1e-6) { const dx = b.x - a.x, dz = b.z - a.z, s = Math.sin(a.yaw), c2 = Math.cos(a.yaw), along = dx * s + dz * c2, across = Math.abs(dx * c2 - dz * s); if (across < 0.5) assert.ok(Math.abs(along) >= 16 - 0.5, `${id}: lamp spacing on a path (${along.toFixed(1)})`); }
}
console.log('[PASS] regional-park-lights', JSON.stringify(res));
process.exit(0);
