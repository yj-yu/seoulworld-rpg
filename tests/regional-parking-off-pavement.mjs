// [BLDG-A] V62 regional kerbside parked cars off the pavement (scripts/bake-regional-parking.mjs, public/data/parking-kr; estimated
//   placement). gpu-a shots-1213-v Daejeon 1: at Dunsan 36.3505,127.3875 a parked traffic-kcar_box stood 1.44 m outside the carriageway
//   edge on the pavement (kindAt 2), wheels on the tactile strip, in all four directions. The chunk worker lays a pavement from the
//   carriageway edge on regional c3 (3 m) and c4 (1.8 m) roads, and the bake put the car centre at half width + 0.45 + 0.95 m. Cars now
//   stand beyond the pavement (half width + pavement + 0.35 m + half the car), clear of every road's carriageway and pavement.
// Real regional chunks (korea tiles, worker-built near LOD, real ChunkCollider; harness of tests/korea-c3-lamps.mjs, copied) around
// Daejeon Dunsan (the shot), Changwon Sangnam-dong, Gwangju, Ulsan Samsan-dong and Gongju (a smaller town):
//  1. every parked car in the 3 x 3 chunks around each point (1 m in from the edge of the built area): 9 body points (4.6 x 1.8 m) on
//     neither pavement (kindAt 2) nor carriageway (kindAt 1)
//  2. cars still stand at each point (the move did not empty the towns), and the whole set stays over 900000 cars
// Run: node tests/regional-parking-off-pavement.mjs [--dir public/data/parking-kr]   (--dir: measure another bake of the same format)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { ChunkCollider } from '../src/streamer.js';
import { ROOF_PALETTE, CHUNK_SIZE } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';

const di = process.argv.indexOf('--dir'), DIR = di > 0 ? process.argv[di + 1] : 'public/data/parking-kr', MEASURE = di > 0;
const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
const O = manifest.origin, toXZ = (lat, lon) => [(lon - O.lon) * O.kx, -(lat - O.lat) * O.kz];
const SITES = [['Daejeon Dunsan (shot)', 36.3505, 127.3875], ['Changwon Sangnam-dong', 35.2235, 128.6845], ['Gwangju', 35.153, 126.89], ['Ulsan Samsan-dong', 35.5375, 129.336], ['Gongju', 36.4555, 127.1247]].map(([id, la, lo]) => {
  const [x, z] = toXZ(la, lo);
  return { id, x, z, TX: Math.floor(x / CHUNK_SIZE), TZ: Math.floor(z / CHUNK_SIZE), raws: [] };
});
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const origFetch = globalThis.fetch;
globalThis.fetch = async url => {
  const s = String(url);
  if (s.endsWith('korea-overview.bin')) { const b = fs.readFileSync('public/data/korea-overview.bin'); return { ok: true, arrayBuffer: async () => ab(b) }; }
  if (s.endsWith('korea-atlas.json')) return { ok: true, json: async () => JSON.parse(fs.readFileSync('public/data/korea-atlas.json', 'utf8')) };
  const i = s.indexOf('korea/');
  if (i >= 0) { const fp = path.join('public', s.slice(i)); if (!fs.existsSync(fp)) return { ok: false, status: 404 }; const b = fs.readFileSync(fp); return { ok: true, status: 200, arrayBuffer: async () => ab(b) }; }
  return new Response(null, { status: 404 });
};
try {
  const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() });
  await kr.readyP;
  for (const st of SITES) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { assert.ok(!manifest.chunks[`${st.TX + dx},${st.TZ + dz}`]); st.raws.push({ tx: st.TX + dx, tz: st.TZ + dz, buf: (await kr.buildChunk(st.TX + dx, st.TZ + dz)).raw }); }
} finally { globalThis.fetch = origFetch; }
let last, rr;
const ready = new Promise(r => { rr = r; });
globalThis.self = { location: { href: 'https://example.test/src/chunk-worker.js' }, postMessage(v) { last = v; if (v.type === 'ready') rr(); } };
globalThis.postMessage = (...a) => globalThis.self.postMessage(...a);
globalThis.fetch = async () => ({ json: async () => ({ circles: [] }) });
try {
  await import('../src/chunk-worker.js');
  self.onmessage({ data: { type: 'init', grid: { x0: -25000, z0: -25000, nx: 2, nz: 2, cell: 50000 }, tables: WORKER_TABLES, roofPalette: ROOF_PALETTE } });
  await ready;
  for (const st of SITES) st.built = st.raws.map(r => { last = null; self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.buf.slice(0) } }); assert.equal(last?.type, 'built'); return { tx: r.tx, tz: r.tz, coll: last.coll, road: last.road }; });
} finally { delete globalThis.self; globalThis.fetch = origFetch; }

// the parked cars of a 6 km tile (format of scripts/bake-regional-parking.mjs: u16 x, z in 0.15 m, u8 yaw / 256 turn, u8 model)
const tiles = new Map(), tile = (X, Z) => {
  const k = X + ',' + Z; if (tiles.has(k)) return tiles.get(k);
  const f = path.join(DIR, `p_${X}_${Z}.bin`), out = [];
  if (fs.existsSync(f)) { const b = fs.readFileSync(f), n = b.readUInt32LE(4); for (let i = 0; i < n; i++) { const o = 8 + i * 6; out.push([X * 6000 + b.readUInt16LE(o) * 0.15, Z * 6000 + b.readUInt16LE(o + 2) * 0.15, b[o + 4] * Math.PI / 128]); } }
  tiles.set(k, out); return out;
};
let total = 0;
for (const f of fs.readdirSync(DIR)) if (/^p_-?\d+_-?\d+\.bin$/.test(f)) total += fs.readFileSync(path.join(DIR, f)).readUInt32LE(4);
const res = [];
for (const st of SITES) {
  const coll = new ChunkCollider();
  for (const c of st.built) { coll.setChunk(`${c.tx},${c.tz}`, c.coll); coll.setRoad(`${c.tx},${c.tz}`, c.road ?? c.coll); }
  const x0 = (st.TX - 1) * CHUNK_SIZE + 1, x1 = (st.TX + 2) * CHUNK_SIZE - 1, z0 = (st.TZ - 1) * CHUNK_SIZE + 1, z1 = (st.TZ + 2) * CHUNK_SIZE - 1;
  const cars = [];
  for (let X = Math.floor(x0 / 6000); X <= Math.floor(x1 / 6000); X++) for (let Z = Math.floor(z0 / 6000); Z <= Math.floor(z1 / 6000); Z++) for (const c of tile(X, Z)) if (c[0] > x0 + 2.5 && c[0] < x1 - 2.5 && c[1] > z0 + 2.5 && c[1] < z1 - 2.5) cars.push(c);
  let onPave = 0, onRoad = 0, near = 0;
  for (const [x, z, yaw] of cars) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw); let k2 = false, k1 = false;
    for (const a of [2.3, 0, -2.3]) for (const s of [0.9, 0, -0.9]) { const k = coll.kindAt(x + fx * a + fz * s, z + fz * a - fx * s); if (k === 2) k2 = true; else if (k === 1) k1 = true; }
    onPave += k2; onRoad += k1; if (Math.hypot(x - st.x, z - st.z) < 250) near++;
  }
  res.push({ id: st.id, cars: cars.length, near, onPave, onRoad });
}
for (const r of res) console.log(`[info] ${r.id}: ${r.cars} cars in 3 x 3 chunks (${r.near} within 250 m), ${r.onPave} touching pavement, ${r.onRoad} touching a carriageway`);
console.log(`[info] ${DIR}: ${total} cars in all`);
if (MEASURE) process.exit(0);
for (const r of res) {
  assert.equal(r.onPave, 0, `${r.id}: ${r.onPave} of ${r.cars} parked cars touch the pavement (nearly all of them: public/data/parking-kr not rebaked; merge step node scripts/bake-regional-parking.mjs --jobs 8)`);
  assert.equal(r.onRoad, 0, `${r.id}: ${r.onRoad} of ${r.cars} parked cars touch a carriageway`);
  assert.ok(r.cars >= 20, `${r.id}: cars still parked (${r.cars})`);
}
assert.ok(total > 900000, `regional parked cars ${total}`);
console.log(`[PASS] regional parking off the pavement: ${res.map(r => `${r.id} ${r.cars}`).join(', ')} cars, 0 on pavement or carriageway (real worker chunks and collider); ${total} cars in all`);
console.log('=== REGIONAL PARKING OFF PAVEMENT TESTS PASSED ===');
