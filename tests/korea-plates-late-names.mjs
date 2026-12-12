// [BLDG-B] gpu-a shots-1213-x (Gwangju Sangmu 35.1530,126.8500 facing 90 degrees; Daegu Beomeo 35.8605,128.6280 facing 0 degrees):
//  1. a navy '서울대로 / Seoul-daero' blade showed on regional signals: it is modelled into seoul-signal.glb Structure (scripts/blender/
//     gen_seoul_signal.py) inside the dynamic plate box, so it appeared wherever a plate is hidden. stripSignBlade drops it at load:
//     no Structure triangle left inside the blade box, the clamps and straps above stay, the dynamic plate box covers the old blade
//  2. regional plates took no OSM name in the browser (0 filled): a plate is picked when its head is placed, and heads are placed again
//     only when chunks commit or the player moves 100 m, so a plate placed before its vector tile loaded stayed hidden. korea-stream
//     nameRev now counts tiles that bring names and the traffic refresh key includes it: with names arriving after the heads were
//     placed (player still, no chunk commit) the plates fill with the OSM names. (real Gwangju chunks, tiles from a small MVT encoder)
//  3. lamp pools sized by road width (streetlights.js poolSize): Daegu Beomeo's c1 road is 8 m wide and got the 20 x 30 m c1 pool;
//     a c1 road narrower than 13 m takes the c2 pool, a c2 narrower than 10.5 m the default; wide roads keep theirs
// Run: node tests/korea-plates-late-names.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { CHUNK_SIZE, decodeChunk } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { loadTrafficPack, createTrafficManager } from '../src/traffic/index.js';
import { parseRoadNames } from '../src/traffic/road-names.js';
const ROOT = process.cwd(), PUB = path.join(ROOT, 'public');
const manifest = JSON.parse(fs.readFileSync(path.join(PUB, 'chunks/manifest.json'), 'utf8')), O = manifest.origin;
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const LAT = 35.1530, LON = 126.8500, PLACE = 'Gwangju Sangmu';
const X = (LON - O.lon) * O.kx, Z = (O.lat - LAT) * O.kz, TX = Math.floor(X / CHUNK_SIZE), TZ = Math.floor(Z / CHUNK_SIZE);
const fileFetch = async url => {
  const s = String(url).replace(/^file:\/\/.*?\/public\//, '').replace(/^\.?\//, ''), fp = path.join(PUB, s);
  if (s.includes('://') || !fs.existsSync(fp)) return { ok: false, status: 404, json: async () => { throw Error(s); }, arrayBuffer: async () => { throw Error(s); } };
  const b = fs.readFileSync(fp);
  return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => ab(b), text: async () => b.toString('utf8') };
};
globalThis.fetch = fileFetch;

// Seoul names
const meta = JSON.parse(fs.readFileSync(path.join(PUB, 'data/traffic-meta.json'), 'utf8'));
const SEOUL = new Set(meta.roadSigns.map(r => r[0]));
for (const f of fs.readdirSync(path.join(PUB, 'data/road-names'))) if (f.endsWith('.bin')) { const R = parseRoadNames(ab(fs.readFileSync(path.join(PUB, 'data/road-names', f)))); for (const n of R?.names || []) SEOUL.add(n[0]); }
assert.ok(SEOUL.has('남부순환로') && SEOUL.has('관악로28길'), 'the Seoul names gpu-a saw are in the Seoul set');

// regional roads around the site (korea streamer, no vector tiles)
const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() });
await kr.readyP;
const ways = new Map();
for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
  const tx = TX + dx, tz = TZ + dz;
  assert.ok(!manifest.chunks[`${tx},${tz}`], 'regional chunk');
  ways.set(tx + ',' + tz, decodeChunk((await kr.buildChunk(tx, tz)).raw).roads.map(q => { const pts = []; for (let i = 0; i < q.pts.length; i += 2) pts.push([q.pts[i], q.pts[i + 1]]); return { c: q.c, w: q.w, o: q.flags & 1 ? 1 : 0, pts }; }));
}
const streamerOf = k => ({
  korea: k, committedCount: 2,
  *roadWaysAround(x, z, r) { for (let tz = Math.floor((z - r) / CHUNK_SIZE); tz <= Math.floor((z + r) / CHUNK_SIZE); tz++) for (let tx = Math.floor((x - r) / CHUNK_SIZE); tx <= Math.floor((x + r) / CHUNK_SIZE); tx++) yield* ways.get(tx + ',' + tz) || []; },
  roadSegsAround: () => [], hasTerrainAt: () => true,
});

globalThis.__game = { hour: 10, weekday: 3, env: { tod: 'day' } };
setTrafficMeta(meta);
await loadTrafficPack('models/traffic-pack.fmb');
const ws = JSON.parse(fs.readFileSync(path.join(PUB, 'data/world-static.json'), 'utf8'));
const tcoll = { hasRoad: () => false, roadAt: () => 0, sidewalkAt: () => 0, kindAt: () => 1, push: () => null };
const plates = async streamer => {
  const st = { pos: new THREE.Vector3(X, 0, Z), mode: 'walk', yaw: 0, vy: 0, onGround: true, camYaw: 0 };
  const T = createTrafficManager({ scene: new THREE.Scene(), manifest, heightAt: () => 0, coverAt: () => 0, coll: tcoll, st, streamer, busLines: ws.busLines });
  await T.readySignals;
  T.onTeleport(st.pos);
  for (let k = 0; k < 240; k++) { T.update(1 / 30, st.pos, null, null); if (k % 30 === 29) await new Promise(r => setTimeout(r, 1)); }
  return T.getSignalState().heads.filter(h => !manifest.chunks[`${Math.floor(h.x / CHUNK_SIZE)},${Math.floor(h.z / CHUNK_SIZE)}`]);
};

const vint = n => { const o = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; o.push(b); } while (n); return o; };
const fld = (f, bytes) => [...vint(f * 8 + 2), ...vint(bytes.length), ...bytes], fv = (f, v) => [...vint(f * 8), ...vint(v)];
const zz = n => (n << 1) ^ (n >> 31), utf = s => [...Buffer.from(s, 'utf8')];
const l2x = (lo, z) => (lo + 180) / 360 * 2 ** z, l2y = (la, z) => { const r = la * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
const NAMES = [], LATIN = 'Test Street';
const roads = [...ways.values()].flat().filter(r => r.c <= 3 && r.pts.length >= 2);
roads.forEach((r, i) => { r.nm = `시험로${i + 1}`; NAMES.push(r.nm); });
const tile = (mx, my) => {
  const keys = ['name', 'name:en', 'class'], vals = [], vi = v => { let i = vals.indexOf(v); if (i < 0) { i = vals.length; vals.push(v); } return i; };
  const feats = [];
  const add = (pts, ko, en) => {
    const g = []; let cx = 0, cy = 0;
    pts.forEach(([x, z], i) => { const tx = Math.round((l2x(O.lon + x / O.kx, 14) - mx) * 4096), ty = Math.round((l2y(O.lat - z / O.kz, 14) - my) * 4096); if (i === 0) g.push(9); else if (i === 1) g.push(2 + ((pts.length - 1) << 3)); g.push(zz(tx - cx), zz(ty - cy)); cx = tx; cy = ty; });
    const tags = [0, vi(ko), 1, vi(en), 2, vi('primary')];
    feats.push([...fld(2, tags.flatMap(vint)), ...fv(3, 2), ...fld(4, g.flatMap(vint))]);
  };
  for (const r of roads) add(r.pts, r.nm, `Siheom-ro ${r.nm.slice(3)}`);
  add([[X - 300, Z], [X + 300, Z]], LATIN, LATIN);
  const layer = [...fv(15, 2), ...fld(1, utf('transportation_name')), ...feats.flatMap(f => fld(2, f)), ...keys.flatMap(k => fld(3, utf(k))), ...vals.flatMap(v => fld(4, fld(1, utf(v)))), ...fv(5, 4096)];
  return new Uint8Array(fld(3, layer));
};
const TPL = 'https://tiles.example.test/{z}/{x}/{y}.pbf';
globalThis.fetch = async url => {
  const s = String(url);
  if (s.startsWith('https://tiles.openfreemap.org/planet')) return { ok: true, status: 200, json: async () => ({ tiles: [TPL] }) };
  const m = s.match(/^https:\/\/tiles\.example\.test\/14\/(\d+)\/(\d+)\.pbf$/);
  if (m) { const b = tile(+m[1], +m[2]); return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
  return fileFetch(url);
};
const kr2 = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() });
await kr2.readyP;
for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) await kr2.buildChunk(TX + dx, TZ + dz);

// 1
{
  const { stripSignBlade } = await import('../src/traffic/index.js');
  const { loadGlbGeometries } = await import('../src/glb-lite.js');
  const b = fs.readFileSync(path.join(PUB, 'models/seoul-signal.glb')), f0 = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => ab(b) });
  const g = await loadGlbGeometries('models/seoul-signal.glb');
  globalThis.fetch = f0;
  const S = g.Structure, P = S.attributes.position;
  const inB = i => Math.abs(P.getX(i) - 1.62) <= 0.99 && Math.abs(P.getY(i) - 5.26) <= 0.29 && Math.abs(P.getZ(i)) <= 0.06;
  const tris = () => { const I = S.index, o = []; for (let t = 0; t < I.count; t += 3) o.push([I.getX(t), I.getX(t + 1), I.getX(t + 2)]); return o; };
  const before = tris(), blade = before.filter(t => t.every(inB));
  // the blade spans the dynamic plate box (1.96 x 0.57 x 0.096 m at 1.62, 5.26) or less
  for (const t of blade) for (const i of t) assert.ok(Math.abs(P.getX(i) - 1.62) <= 0.98 && Math.abs(P.getY(i) - 5.26) <= 0.285 && Math.abs(P.getZ(i)) <= 0.048, 'blade inside the dynamic plate box');
  assert.ok(blade.length >= 100, `the GLB blade is there (${blade.length} triangles)`);
  const n = stripSignBlade(S), after = tris();
  assert.equal(n, blade.length, 'all blade triangles dropped');
  assert.equal(after.filter(t => t.every(inB)).length, 0, 'no Structure triangle left in the blade box');
  assert.equal(after.length, before.length - blade.length, 'everything else kept');
  assert.ok(after.some(t => t.some(i => P.getY(i) > 5.6 && Math.abs(P.getX(i) - 1.06) < 0.1)), 'clamps above the plate kept');
  assert.equal(stripSignBlade(S), 0, 'stripping twice changes nothing');
  console.log(`[PASS] 1. signal GLB: ${n} blade triangles dropped, ${after.length} kept`);
}
// 2
const ON = { names: false, rev: 0 };
const late = { roadNamesAt: (x, z) => (ON.names ? kr2.roadNamesAt(x, z) : null), get nameRev() { return ON.rev; } };
assert.ok(kr2.nameRev > 0, `korea-stream counts tiles with road names (${kr2.nameRev})`);
{
  const st = { pos: new THREE.Vector3(X, 0, Z), mode: 'walk', yaw: 0, vy: 0, onGround: true, camYaw: 0 };
  const T = createTrafficManager({ scene: new THREE.Scene(), manifest, heightAt: () => 0, coverAt: () => 0, coll: tcoll, st, streamer: streamerOf(late), busLines: ws.busLines });
  await T.readySignals;
  T.onTeleport(st.pos);
  const run = async n => { for (let k = 0; k < n; k++) { T.update(1 / 30, st.pos, null, null); if (k % 30 === 29) await new Promise(r => setTimeout(r, 1)); } };
  const reg = () => T.getSignalState().heads.filter(h => !manifest.chunks[`${Math.floor(h.x / CHUNK_SIZE)},${Math.floor(h.z / CHUNK_SIZE)}`]);
  await run(240);
  const h0 = reg();
  assert.ok(h0.length >= 8 && h0.every(h => !h.plate), `before the names: ${h0.length} regional heads, all plates hidden`);
  ON.names = true; ON.rev = 1;
  await run(240);
  const h1 = reg(), shown = h1.filter(h => h.plate);
  console.log(`[info] names arrive late: ${h1.length} regional heads, ${shown.length} plates shown (${[...new Set(shown.map(h => h.roadKo))].length} names)`);
  assert.ok(shown.length >= 3 && shown.every(h => NAMES.includes(h.roadKo)), 'plates take the OSM names once they arrive, with no move and no chunk commit');
}
console.log('[PASS] 2. late road names fill the regional plates');
// 3
{
  const { poolSize, POOL_MIN_W } = await import('../src/props/streetlights.js');
  const TP = meta.pool, eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  assert.ok(eq(poolSize(1, 22, TP), TP[1]) && eq(poolSize(1, POOL_MIN_W[1], TP), TP[1]), 'a wide c1 keeps the c1 pool');
  assert.ok(eq(poolSize(1, 11, TP), TP[2]), 'c1 11 m takes the c2 pool');
  assert.ok(eq(poolSize(1, 8, TP).slice(0, 2), [7.5, 10]) && eq(poolSize(2, 9, TP).slice(0, 2), [7.5, 10]), 'c1 8 m and c2 9 m take the default pool');
  assert.ok(eq(poolSize(2, 14, TP), TP[2]) && eq(poolSize(1, undefined, TP), TP[1]), 'c2 14 m and lamps with no width keep their class pool');
  const { placeStreetlights } = await import('../src/props/streetlight-placement.js');
  const lamps = placeStreetlights({ roads: [...ways.values()].flat(), cx: X, cz: Z, R: 250, maxCount: 4000, heightAt: () => 0, coverAt: () => 0, isBlocked: () => false, requireSidewalk: true });
  assert.ok(lamps.length > 10 && lamps.every(l => Number.isFinite(l.w)), 'placed lamps carry their road width');
}
console.log('[PASS] 3. pool size follows the road width');
console.log('=== KOREA PLATES LATE NAMES TESTS PASSED ===');
process.exit(0);
