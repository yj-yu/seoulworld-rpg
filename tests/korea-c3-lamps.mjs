// Street lamps along regional c3 streets (src/props/streetlight-placement.js pavedAt, C3_LIT_W; src/props/streetlights.js passes
// coll.kindAt === 2). gpu-a shots-1213-s: Changwon Sangnam-dong streets were dark at 19:00 and Ulsan Samsan-dong had few lamps.
// Sidewalk ribbons (sidewalkRuns) exist only on c1/c2 roads, so with requireSidewalk (the module's setting) a c3 road never got a
// lamp, not even in the gap fill that lists c3; around these points most streets are c3 (7 to 14 m). Now a c3 road of 7 m or more
// with no ribbon data takes fill lamps where the lamp foot is on pavement in the chunk collider.
// Real regional chunks (korea tiles, worker-built near LOD, real ChunkCollider), placement as the module calls it (requireSidewalk,
// R 250 m around each audit point; heightAt, coverAt and isBlocked flat):
//  1. Changwon: at least 12 lamps within 120 m of each dark point (was 2 to 7), Ulsan more than before
//  2. no lamp foot on a carriageway; every lamp added by pavedAt stands on pavement; Seomyeon (no c3 pavement near) unchanged
//  3. the module's 420 m radius stays under its 600 lamp cap
// Run: node tests/korea-c3-lamps.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { ChunkCollider } from '../src/streamer.js';
import { ROOF_PALETTE, CHUNK_SIZE } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';

const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
const O = manifest.origin, toXZ = (lat, lon) => [(lon - O.lon) * O.kx, -(lat - O.lat) * O.kz];
const SITES = [['Ulsan Samsan-dong us3', 35.5375, 129.336], ['Ulsan Samsan-dong us4', 35.5410, 129.3395], ['Changwon Sangnam-dong cw1', 35.2235, 128.6845], ['Changwon Sangnam-dong cw2', 35.2225, 128.6870], ['Changwon Sangnam-dong cw3', 35.2215, 128.6850], ['Busan Seomyeon', 35.1577, 129.0596]].map(([id, la, lo]) => {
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
  for (const st of SITES) st.built = st.raws.map(r => { last = null; self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.buf.slice(0) } }); assert.equal(last?.type, 'built'); return { tx: r.tx, tz: r.tz, coll: last.coll, road: last.road, roads: last.roadSegs }; });
} finally { delete globalThis.self; globalThis.fetch = origFetch; }

const { placeStreetlights, C3_LIT_W } = await import('../src/props/streetlight-placement.js');
assert.equal(C3_LIT_W, 7);
const key = l => `${l.x.toFixed(2)},${l.z.toFixed(2)}`;
for (const st of SITES) {
  const roads = st.built.flatMap(c => c.roads), coll = new ChunkCollider();
  for (const c of st.built) { coll.setChunk(`${c.tx},${c.tz}`, c.coll); coll.setRoad(`${c.tx},${c.tz}`, c.road ?? c.coll); }
  const pavedAt = (x, z) => coll.kindAt(x, z) === 2;
  const place = (pv, R = 250) => placeStreetlights({ roads, cx: st.x, cz: st.z, R, maxCount: 4000, heightAt: () => 0, coverAt: () => 0, isBlocked: () => false, requireSidewalk: true, pavedAt: pv }).map(l => ({ ...l }));
  const before = place(null), after = place(pavedAt), n = (ls, r) => ls.filter(l => Math.hypot(l.x - st.x, l.z - st.z) < r).length;
  const old = new Set(before.map(key)), added = after.filter(l => !old.has(key(l)));
  const onRoad = after.filter(l => coll.kindAt(l.x, l.z) === 1).length, addedOff = added.filter(l => !pavedAt(l.x, l.z)).length;
  const wide = place(pavedAt, 420).length;
  console.log(`[info] ${st.id}: lamps within 60/120/250 m ${n(before, 60)}/${n(before, 120)}/${n(before, 250)} -> ${n(after, 60)}/${n(after, 120)}/${n(after, 250)}; added ${added.length} (off pavement ${addedOff}); on a carriageway ${onRoad}; within 420 m ${wide}`);
  assert.equal(onRoad, 0, `${st.id}: no lamp foot on a carriageway`);
  assert.equal(addedOff, 0, `${st.id}: every added lamp stands on pavement`);
  assert.ok(wide < 600, `${st.id}: under the module's 600 lamp cap at 420 m (${wide})`);
  if (/Changwon/.test(st.id)) assert.ok(n(after, 120) >= 12 && n(after, 120) > n(before, 120), `${st.id}: lit streets (${n(after, 120)} within 120 m, was ${n(before, 120)})`);
  else if (/Ulsan/.test(st.id)) assert.ok(n(after, 250) > n(before, 250), `${st.id}: more lamps (${n(after, 250)} within 250 m, was ${n(before, 250)})`);
  else assert.deepEqual(after.map(key), before.map(key), `${st.id}: unchanged`);
}
console.log('[PASS] 1. Changwon and Ulsan c3 streets lit');
console.log('[PASS] 2. lamps off the carriageway, added ones on pavement; Seomyeon unchanged');
console.log('[PASS] 3. under the 600 lamp cap');
console.log('=== KOREA C3 LAMPS TESTS PASSED ===');
