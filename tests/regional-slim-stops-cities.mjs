// 얕은 쉘터(public/props/rural-stops.js fitSlim, k 3)를 광주,대전 밖 대도시에서도: 부산, 대구, 인천, 울산 중심 700 m(regional-bus-stop-fit 도시 중심)
//  검사는 tests/regional-slim-stops.mjs와 같음(발자국 0.25 m 격자 차도,건물 밖, 정류장 4.8 m 안, 표지 기둥 그대로, 런타임 그림 수), 도시마다 최소 수 MIN
//  깊이 쪽 자리 0.2 m 간격(대구 도심 1 m 띠 정류장 하나가 이걸로 쉘터를 얻음; 0.4 m 간격이면 0곳)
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
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
// regional-bus-stop-fit CITIES 중심, 도시마다 얕은 쉘터 최소 수(대구 도심은 건물이 차도 1 m 안까지 와서 대부분 기둥만이 맞음)
const MIN = { busan: 2, daegu: 1, incheon: 2, ulsan: 2 };
const SPOTS = [['busan', 35.1577, 129.0596], ['daegu', 35.8694, 128.596], ['incheon', 37.456, 126.705], ['ulsan', 35.5384, 129.3114]].map(([id, la, lo]) => { const [x, z] = toXZ(la, lo); return [id, x, z, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)]; });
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
  for (const [k, r] of raws) { last = null; self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.buf.slice(0) } }); assert.equal(last?.type, 'built'); built.set(k, { ...r, coll: last.coll, roads: last.roadSegs }); }
} finally { delete globalThis.self; globalThis.fetch = origFetch; }
const sp = await import('../src/street-props.js');
const L = { THREE, createStreetProps: sp.createStreetProps, pip: sp.pip, run: sp.run, mergeParts: sp.mergeParts, warm: sp.warm, isBldg: sp.isBldg, ring: sp.ring, hash: sp.hash };
const cc = new ChunkCollider(); for (const [k, c] of built) cc.setChunk(k, c.coll);

const { fitFixedStops } = await import('../src/props/bus-stop-placement.js');
const RS = (await import('../public/props/rural-stops.js')).make(L);
const sd = (x, z, g) => { const dx = g.bx - g.ax, dz = g.bz - g.az, t = Math.max(0, Math.min(1, ((x - g.ax) * dx + (z - g.az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - g.ax - t * dx, z - g.az - t * dz); };
const res = {};
for (const [id, x, z, TX, TZ] of SPOTS) {
  const nb = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) nb.push(built.get((TX + dx) + ',' + (TZ + dz)));
  const blds = nb.flatMap(n => n.coll.filter(b => sp.isBldg(b)).flatMap(b => cc.quads(b)));
  const bAt = sp.gridIndex(blds, b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]);
  const inB = (px, pz) => bAt(px, pz).some(o => sp.isBldg(o) && sp.pip(px, pz, o.pts));
  const roads = nb.flatMap(n => n.roads).map(r => ({ c: r.c, w: r.w, pts: Array.isArray(r.pts[0]) ? r.pts : Array.from({ length: r.pts.length / 2 }, (_, k) => [r.pts[2 * k], r.pts[2 * k + 1]]) }));
  const segs = []; for (const r of roads) if (r.c <= 5) for (let k = 1; k < r.pts.length; k++) segs.push({ c: r.c, w: r.w, ax: r.pts[k - 1][0], az: r.pts[k - 1][1], bx: r.pts[k][0], bz: r.pts[k][1] });
  const onRoad = (px, pz) => segs.some(g => sd(px, pz, g) < g.w / 2 + 0.2), bad = (px, pz) => inB(px, pz) || onRoad(px, pz);
  const xs = [];
  for (const f of fs.readdirSync('public/korea').filter(f => /^bs_/.test(f))) { const [gx, gz] = f.slice(3, -5).split('_').map(Number); if (x < gx * 16000 - 2000 || x > gx * 16000 + 18000 || z < gz * 16000 - 2000 || z > gz * 16000 + 18000) continue;
    for (const s of JSON.parse(fs.readFileSync('public/korea/' + f))) { const sx = s[0] / 10, sz = s[1] / 10; if (Math.hypot(sx - x, sz - z) < 1200) xs.push({ name: s[4], x: sx, z: sz, tx: s[2] / 1000, tz: s[3] / 1000 }); } }
  for (const s of xs) { const n = xs.filter(q => Math.hypot(q.x - s.x, q.z - s.z) < 400).length; if (n <= 2) s.v = 1; }
  const fit = fitFixedStops(xs, { cx: x, cz: z, R: 700, roads, isBlocked: inB });
  const k2 = fit.compact.filter(c => c.k === 2);
  assert.ok(k2.length >= MIN[id], `${id}: pole-only stops to work on: ${k2.length}`);
  const slims = [];
  for (const c of k2) {
    const f = RS.fitSlim(c, bad);
    if (!f) continue;
    assert.ok(Math.hypot(f.cx - c.x, f.cz - c.z) <= 4.8 + 1e-6, 'slim shelter near its stop');
    const ux = c.tx, uz = c.tz, nx = -uz, nz = ux;
    for (let a = -1.7; a <= 1.7 + 1e-9; a += 0.25) for (let d = -0.5; d <= 0.5 + 1e-9; d += 0.25) assert.ok(!bad(f.cx + ux * a + nx * d, f.cz + uz * a + nz * d), `${id}: footprint off roads and buildings`);
    const s3 = { ...c, k: 3, ...f }, its = RS.placeStop(s3, () => 0), pole = RS.placeStop(c, () => 0);
    assert.deepEqual(its.slice(-3), pole, 'sign pole unchanged');
    for (const it of its.slice(0, -3)) { assert.ok(!bad(it.x, it.z), `${id}: shelter box centre clear`); assert.ok(it.y + it.s[1] / 2 > 0.1 || it.s[1] > 0.2, 'boxes above ground'); }
    slims.push({ c, f, n: its.length });
  }
  assert.ok(slims.length >= MIN[id], `${id}: slim shelters ${slims.length}/${k2.length}`);
  // 런타임
  const scene = new THREE.Scene(); scene.userData.xs = []; scene.userData.xsK = fit.compact; scene.userData.xsKV = 1;
  const byChunk = new Map(); for (const n of nb) byChunk.set(n.tx + "," + n.tz, n.coll);
  let ready = false;
  const o = { scene, heightAt: () => 0, coverAt: () => 0, isLowSpec: () => false, coll: { byChunk, quads: b => cc.quads(b) },
    streamer: { hasTerrainAt: () => ready, roadSegsAround: (px, pz, r) => segs.filter(g => sd(px, pz, g) < r) } };
  const api = RS.create(o);
  api.update(0, { x, z });
  const k1n = fit.compact.filter(c => c.k === 1 && Math.hypot(c.x - x, c.z - z) < 420).reduce((n, c) => n + RS.placeStop(c, () => 0).length, 0);
  const near = k2.filter(c => Math.hypot(c.x - x, c.z - z) < 420);
  assert.equal(api.mesh.count, k1n + near.length * 3, 'terrain not ready: pole only');
  ready = true; scene.userData.xsKV = 2; api.update(0, { x, z });
  const want = k1n + near.reduce((n, c) => n + (slims.find(q => q.c === c)?.n || 3), 0);
  assert.equal(api.mesh.count, want, `${id}: runtime draws the slim shelters`);
  assert.ok(api.mesh.count > k1n + near.length * 3 || !near.some(c => slims.some(q => q.c === c)), 'more boxes than pole-only');
  api.dispose();
  res[id] = `${slims.length}/${k2.length} pole-only stops get a slim shelter, runtime ${api.mesh.count} boxes`;
}
console.log('[PASS] regional-slim-stops-cities', JSON.stringify(res));
process.exit(0);
