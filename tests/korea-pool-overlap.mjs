// Street lamp light pools do not stack into a white-out (src/props/streetlights.js poolOverlapDims). gpu-a shots-1213-t Daegu 3:
// at 19:00 the pools at Beomeo-dong 35.8605,128.6280 were wide and blown out white over the whole road, lanes barely visible. There a
// c1 road 8 m wide has lamps on both sides at the same stations: heads 5.4 m apart under pools 20 m by 30 m (traffic-meta pool c1),
// so the two pools lie almost on top of each other and the additive light doubles.
// Real regional chunks (korea tiles, worker-built near LOD), placement as the module calls it (requireSidewalk, R 250 m), pools as
// streetlights.js apply() lays them (head point, class size, lamp yaw); the light at a point is the sum of pool shader falloffs times
// each pool's factor:
//  1. unit cases: a lone pool, pools along a road 25 m apart and across a 22 m road keep 1; two stacked pools sum to about one
//  2. Daegu: the brightest point within 40 m of the audit point was above 1.2 (more than one pool), now at most 1.05
//  3. over the whole 250 m placement, pools 16 m or more from any other keep at least 0.95 (no dimming where it was already dark)
// Run: node tests/korea-pool-overlap.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { ROOF_PALETTE, CHUNK_SIZE } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';

const { poolOverlapDims, POOL_DIM_MIN } = await import('../src/props/streetlights.js');
const fall = r2 => (r2 >= 1 ? 0 : (1 - r2) ** 2.2 * (0.28 + 0.72 / (1 + 7.5 * r2)));
const lightAt = (pools, dims, x, z) => pools.reduce((s, p, i) => { const c = Math.cos(p.yaw), sn = Math.sin(p.yaw), dx = x - p.x, dz = z - p.z; return s + dims[i] * fall(((dx * c - dz * sn) / p.rx) ** 2 + ((dx * sn + dz * c) / p.rz) ** 2); }, 0);
const peak = (pools, dims, cx, cz, r) => { let m = 0; for (let x = cx - r; x <= cx + r; x += 1) for (let z = cz - r; z <= cz + r; z += 1) if (Math.hypot(x - cx, z - cz) <= r) m = Math.max(m, lightAt(pools, dims, x, z)); return m; };

// 1
const P = (x, z, yaw) => ({ x, z, yaw, rx: 10, rz: 15 }), d = ps => [...poolOverlapDims(ps)];
assert.deepEqual(d([P(0, 0, 0)]), [1], 'a lone pool keeps 1');
assert.ok(d([0, 25, 50].map(z => P(0, z, 0))).every(v => v > 0.98), 'pools 25 m apart along a road keep their light');
assert.ok(d([P(0, 0, 0), P(16, 0, Math.PI)]).every(v => v > 0.98), 'pools across a 22 m road keep their light');
const st2 = [P(0, 0, 0), P(0, 0, 1)], d2 = d(st2);
assert.ok(Math.abs(peak(st2, d2, 0, 0, 12) - 1) < 0.08, `two stacked pools sum to about one (${peak(st2, d2, 0, 0, 12).toFixed(2)})`);
assert.ok(d([P(0, 0, 0), P(0, 0, 0), P(0, 0, 0), P(0, 0, 0)]).every(v => v >= POOL_DIM_MIN), 'factor floor');
console.log(`[PASS] 1. unit cases (stacked pair ${d2.map(v => v.toFixed(2)).join(' ')})`);

// 2, 3: Daegu Beomeo-dong
const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8')), O = manifest.origin;
const LAT = 35.8605, LON = 128.6280, X = (LON - O.lon) * O.kx, Z = -(LAT - O.lat) * O.kz, TX = Math.floor(X / CHUNK_SIZE), TZ = Math.floor(Z / CHUNK_SIZE);
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), origFetch = globalThis.fetch, raws = [];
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
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { assert.ok(!manifest.chunks[`${TX + dx},${TZ + dz}`]); raws.push((await kr.buildChunk(TX + dx, TZ + dz)).raw); }
} finally { globalThis.fetch = origFetch; }
let last, rr;
const ready = new Promise(r => { rr = r; });
globalThis.self = { location: { href: 'https://example.test/src/chunk-worker.js' }, postMessage(v) { last = v; if (v.type === 'ready') rr(); } };
globalThis.postMessage = (...a) => globalThis.self.postMessage(...a);
globalThis.fetch = async () => ({ json: async () => ({ circles: [] }) });
let roads = [];
try {
  await import('../src/chunk-worker.js');
  self.onmessage({ data: { type: 'init', grid: { x0: -25000, z0: -25000, nx: 2, nz: 2, cell: 50000 }, tables: WORKER_TABLES, roofPalette: ROOF_PALETTE } });
  await ready;
  for (const r of raws) { last = null; self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.slice(0) } }); assert.equal(last?.type, 'built'); roads.push(...last.roadSegs); }
} finally { delete globalThis.self; globalThis.fetch = origFetch; }
const { placeStreetlights } = await import('../src/props/streetlight-placement.js');
const TM = JSON.parse(fs.readFileSync('public/data/traffic-meta.json', 'utf8'));
const lamps = placeStreetlights({ roads, cx: X, cz: Z, R: 250, maxCount: 4000, heightAt: () => 0, coverAt: () => 0, isBlocked: () => false, requireSidewalk: true }).map(l => ({ ...l }));
// as apply(): tee lamps light from the pole with the size times p.pool, the others from the head
const pools = lamps.map(p => { const [rx, rz] = TM.pool?.[p.c] || [7.5, 10], k = p.tee ? p.pool || 1 : 1; return p.tee ? { x: p.x, z: p.z, yaw: p.yaw, rx: rx * k, rz: rz * k } : { x: p.hx, z: p.hz, yaw: p.yaw, rx, rz }; });
const dims = [...poolOverlapDims(pools)], ones = pools.map(() => 1);
const was = peak(pools, ones, X, Z, 40), now = peak(pools, dims, X, Z, 40);
console.log(`[info] Daegu Beomeo-dong: ${lamps.length} lamps in 250 m (${lamps.filter(l => Math.hypot(l.x - X, l.z - Z) < 40).length} within 40 m); brightest point within 40 m ${was.toFixed(2)} -> ${now.toFixed(2)} (one pool peaks at 1)`);
assert.ok(lamps.filter(l => Math.hypot(l.x - X, l.z - Z) < 40).length >= 4, 'lamps at the audit point');
assert.ok(was > 1.2, `the stacked pools were brighter than one (${was.toFixed(2)})`);
assert.ok(now <= 1.05, `the brightest point is about one pool (${now.toFixed(2)})`);
console.log('[PASS] 2. Daegu: no stacked white-out');
// nearest other pool centre; pools 16 m or more from every other (as along a road, or across a wide one) keep about full light
const nn = pools.map((p, i) => Math.min(...pools.map((q, j) => (j === i ? 1e9 : Math.hypot(q.x - p.x, q.z - p.z)))));
const apart = dims.filter((v, i) => nn[i] >= 16), close = dims.filter((v, i) => nn[i] < 8);
console.log(`[info] factors: ${apart.length} pools 16 m or more apart ${Math.min(...apart).toFixed(2)} to ${Math.max(...apart).toFixed(2)}; ${close.length} pools within 8 m of another ${Math.min(...close).toFixed(2)} to ${Math.max(...close).toFixed(2)}`);
assert.ok(apart.length >= 10 && apart.every(v => v >= 0.95), 'pools 16 m or more apart keep their light');
console.log('[PASS] 3. pools apart keep their light');
console.log('=== KOREA POOL OVERLAP TESTS PASSED ===');
