// [BLDG-B] Regional downtown lane lamps (public/props/downtown-lamps.js; gpu-a shots-1213-y, Friday 21 h): estimated.
//  1. real chunks (worker-built, as tests/regional-block-yards.mjs): at Chungjang-ro 35.1478,126.9168 and Dongseong-ro 35.8680,128.5970
//     (no lamp within 80 m before) 4+ lamps within 80 m; every foot outside buildings and 0.3 m from carriageways, heads outside buildings,
//     lamps 14 m apart, inside a downtown, on the narrow lanes only (none within 10 m of a lit road); the same layout twice; none outside
//     the downtowns (Ulsan Samsan);
//  2. synthetic lane: one lamp every 20 m, sides alternating, the same lamps when the way is split in two, none on a wide c3 road;
//  3. runtime: dark by day, heads and pools at night with the street pool material, nothing in Seoul chunks; dispose;
//  4. bundle wiring.
// Run: node tests/regional-downtown-lamps.mjs (offline)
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
const SPOTS = [['chungjang-3', 35.1478, 126.9168], ['dongseong-5', 35.8680, 128.5970], ['dongseong-1', 35.8700, 128.5950], ['ulsan-out', 35.5385, 129.3400]].map(([id, la, lo]) => { const [x, z] = toXZ(la, lo); return [id, x, z, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)]; });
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
const DL = (await import('../public/props/downtown-lamps.js'));
const DM = DL.make(L), SPOTS_W = DM.spotsOf(O);
const res = {};
for (const [id, x, z, TX, TZ] of SPOTS) {
  const nb = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) nb.push(built.get((TX + dx) + ',' + (TZ + dz)));
  const blds = nb.flatMap(n => n.coll.filter(b => !b.bx && !b.tank && !b.ledge).flatMap(b => cc.quads(b))), roads = nb.flatMap(n => n.roads);
  const rd = sp.run(sp.roadIndex(roads, 9, undefined, 0.3)), bAt = sp.gridIndex(blds, b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]);
  const inB = (px, pz) => bAt(px, pz).some(o => sp.isBldg(o) && sp.pip(px, pz, o.pts));
  // all 9 chunks, so the lamps within 80 m count those of the neighbours too
  let items = [], lamps = [];
  for (const n of nb) { const it = DM.place({ tx: n.tx, tz: n.tz, bAt, rd, H: () => 0, roads, spots: SPOTS_W }); items.push(...it); lamps.push(...DM.placeSteps.last.lamps.map(l => ({ ...l, ch: n.tx + ',' + n.tz }))); }
  const again = DM.place({ tx: TX, tz: TZ, bAt, rd, H: () => 0, roads, spots: SPOTS_W }), first = DM.place({ tx: TX, tz: TZ, bAt, rd, H: () => 0, roads, spots: SPOTS_W });
  assert.equal(JSON.stringify(again), JSON.stringify(first), `${id}: same input, same layout`);
  const in80 = lamps.filter(l => Math.hypot(l.x - x, l.z - z) < 80).length;
  if (id === 'ulsan-out') { assert.equal(lamps.length, 0, 'no lamps outside the downtowns'); res[id] = 0; continue; }
  // the two spots with no lamp at all before: 4+; Dongseong-ro 35.8700,128.5950 is on the pedestrian street (ped-streets.js lights it
  // with its own lamps and pools), so this layer may add none there
  if (id !== 'dongseong-1') assert.ok(in80 >= 4, `${id}: lamps within 80 m (${in80})`);
  assert.ok(lamps.every(l => !DL.onPed(l.x, l.z)), `${id}: no lamp on a pedestrian street of ped-streets.js (its own lamps and pools)`);
  for (let i = 0; i < lamps.length; i++) {
    const a = lamps[i];
    assert.ok(!inB(a.x, a.z) && !rd(a.x, a.z, 0.3, 5, 0, 1), `${id}: foot outside buildings and carriageways`);
    assert.ok(SPOTS_W.some(s => Math.hypot(s.x - a.x, s.z - a.z) < s.r + 12), `${id}: lamp in a downtown`);
    for (let j = i + 1; j < lamps.length; j++) assert.ok(lamps[j].ch !== a.ch || Math.hypot(lamps[j].x - a.x, lamps[j].z - a.z) >= DL.GAP - 1e-6, `${id}: lamps of a chunk ${DL.GAP} m apart`);
  }
  for (const it of items.filter(it => it.lh)) assert.ok(!inB(it.x, it.z) && it.y > 4 && it.y < 4.6, `${id}: head outside buildings at 4 to 4.6 m`);
  res[id] = { lamps: lamps.length, in80 };
}
console.log('[PASS] 1. real downtown chunks: ' + JSON.stringify(res));

// 2) synthetic lane: a c4 alley 5 m wide inside Chungjang-ro, nothing around
{
  const sC = SPOTS_W.find(s => s.name === 'Chungjang-ro'), tx = Math.floor(sC.x / 500), tz = Math.floor(sC.z / 500), x0 = tx * 500 + 100, z0 = tz * 500 + 250;
  const base = { tx, tz, bAt: () => [], rd: () => false, H: () => 0, spots: SPOTS_W };
  const one = { c: 4, w: 5, pts: [[x0, z0], [x0 + 200, z0]] }, two = [{ c: 4, w: 5, pts: [[x0, z0], [x0 + 77, z0]] }, { c: 4, w: 5, pts: [[x0 + 77, z0], [x0 + 200, z0]] }];
  DM.place({ ...base, roads: [one] }); const A = DM.placeSteps.last.lamps.map(l => [+l.x.toFixed(3), +l.z.toFixed(3)]);
  DM.place({ ...base, roads: two }); const B = DM.placeSteps.last.lamps.map(l => [+l.x.toFixed(3), +l.z.toFixed(3)]);
  assert.ok(A.length >= 9 && A.length <= 11, `one lamp every 20 m on 200 m (${A.length})`);
  assert.deepEqual(B, A, 'the same lamps when the way is split');
  assert.ok(A.some(([, z]) => z > z0) && A.some(([, z]) => z < z0), 'both sides');
  DM.place({ ...base, roads: [{ c: 3, w: 8, pts: one.pts }] }); assert.equal(DM.placeSteps.last.lamps.length, 0, 'no lamps on a lit (wide c3) road');
  DM.place({ ...base, roads: [one, { c: 2, w: 16, pts: [[x0, z0 + 12], [x0 + 200, z0 + 12]] }] }); assert.equal(DM.placeSteps.last.lamps.length, 0, 'no lamps within 10 m of a lit road');
  console.log(`[PASS] 2. synthetic lane: ${A.length} lamps on 200 m, split-safe, none by lit roads`);
}

// 3) runtime
{
  const [, x, z] = SPOTS[0];
  const coll = new ChunkCollider(); for (const [k, c] of built) coll.setChunk(k, c.coll);
  const segs = [...built.values()].flatMap(c => c.roads);
  const glow = { value: 0 };
  const streamer = { root: { children: [] }, mats: {}, committedCount: 1, hasTerrainAt: () => true, *roadWaysAround() { yield* segs; } };
  const scene = new THREE.Scene(), pools = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: { uGlow: glow } }));
  pools.name = 'streetlight-pools'; scene.add(pools);
  const run = async manifest2 => {
    const layer = DM.create({ scene, streamer, coll, isLowSpec: () => false, heightAt: () => 0, coverAt: () => 0, manifest: manifest2 });
    const p = { x, y: 0, z };
    glow.value = 0;
    for (let f = 0; f < 6000 && (f < 10 || layer.busy); f++) { layer.update(1 / 60, p); await new Promise(r => setImmediate(r)); }
    return layer;
  };
  const layer = await run({ origin: O, chunks: {} });
  assert.ok(layer.mesh.count >= 30, `runtime draws lamps (${layer.mesh.count} boxes)`);
  assert.ok(!layer.heads.visible, 'heads dark by day');
  glow.value = 1; layer.update(1 / 60, { x, y: 0, z });
  assert.ok(layer.heads.visible && layer.heads.count >= 10 && layer.pools?.visible && layer.pools.count >= 10, `night lamps (${layer.heads.count} heads, ${layer.pools?.count} pools)`);
  assert.equal(layer.pools.material, pools.material, 'pools share the street light pool material');
  { const e = layer.pools.instanceMatrix.array; for (let i = 0; i < layer.pools.count; i++) assert.ok(Math.hypot(e[i * 16], e[i * 16 + 2]) * 2 <= DL.GAP, 'pools narrower than the lamp gap (no overlap)'); }
  const r3 = { boxes: layer.mesh.count, heads: layer.heads.count, pools: layer.pools.count };
  layer.dispose();
  assert.ok(!scene.children.some(c => c.name === 'downtown-lamp-heads' || c.name === 'downtown-lamp-pools'), 'disposed');
  // the same chunks as Seoul manifest chunks: nothing
  const chunks = {}; for (const k of built.keys()) chunks[k] = 1;
  const seoul = await run({ origin: O, chunks });
  assert.equal(seoul.mesh.count, 0, 'nothing in Seoul chunks');
  seoul.dispose();
  console.log('[PASS] 3. runtime ' + JSON.stringify(r3));
}
// 4) wiring
const bundle = fs.readFileSync('src/street-props-bundle.js', 'utf8');
assert.match(bundle, /both\(ext\(o, 'corner-stores\.js'\), ext\(o, 'downtown-lamps\.js'\)\)/, 'wired after corner-stores in the fronts chain');
console.log('[PASS] 4. bundle wiring');
console.log('=== REGIONAL DOWNTOWN LAMPS TESTS PASSED ===');
process.exit(0);
