// Regional signal street-name plates never show a Seoul name (src/traffic/index.js plate choice outside Seoul; src/korea-stream.js
// roadNamesAt, OSM transportation_name). gpu-a shots-1213-t: the plates at Daegu Beomeo-dong read 남부순환로 and at Gwangju Sangmu
// 관악로28길 / Gwanak-ro 28-gil. With no road-names tile there the plate fell back to the nearest of the 64 Seoul arterials
// (traffic-meta roadSigns, any distance), and that fixed atlas cell can also hold a name drawn earlier in Seoul.
// Real regional road graph and estimated signals (korea streamer chunks, traffic manager), per site in its own process:
//  A. no vector tiles (as in node): every regional plate is hidden (no name), none shows a Seoul name
//  B. vector tiles served from a small MVT encoder: transportation_name lines along the real regional roads, named 시험로N (Hangul),
//     plus one Latin-only name that must be skipped: plates show only those 시험로 names or nothing, at least some show one, and
//     the Latin name is never used
// Seoul names: the 64 roadSigns and every name in the Seoul road-names tiles (public/data/road-names/rn_*.bin).
// Run: node tests/korea-regional-road-plates.mjs   (both sites; node tests/korea-regional-road-plates.mjs <lat> <lon> <label> runs one)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { CHUNK_SIZE, decodeChunk } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { loadTrafficPack, createTrafficManager } from '../src/traffic/index.js';
import { parseRoadNames } from '../src/traffic/road-names.js';

const SITES = [['35.8595', '128.6245', 'Daegu Beomeo-dong'], ['35.1530', '126.8500', 'Gwangju Sangmu']];
if (!process.argv[2]) {
  const { execFileSync } = await import('node:child_process');
  for (const s of SITES) {
    const o = execFileSync(process.execPath, [process.argv[1], ...s], { encoding: 'utf8', maxBuffer: 1 << 26 });
    process.stdout.write(o.split('\n').filter(l => /^\[(info|PASS)\]/.test(l)).join('\n') + '\n');
  }
  console.log('=== KOREA REGIONAL ROAD PLATES TESTS PASSED ===');
  process.exit(0);
}

const ROOT = process.cwd(), PUB = path.join(ROOT, 'public');
const manifest = JSON.parse(fs.readFileSync(path.join(PUB, 'chunks/manifest.json'), 'utf8')), O = manifest.origin;
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const LAT = +process.argv[2], LON = +process.argv[3], PLACE = process.argv[4] || `${LAT}, ${LON}`;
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

// A
const hA = await plates(streamerOf(kr));
const shownA = hA.filter(h => h.plate), seoulA = hA.filter(h => SEOUL.has(h.roadKo));
console.log(`[info] ${PLACE} A (no vector tiles): ${hA.length} regional signal heads, ${shownA.length} plates shown, ${seoulA.length} with a Seoul name${seoulA.length ? ' (' + [...new Set(seoulA.map(h => h.roadKo))].slice(0, 4).join(', ') + ')' : ''}`);
assert.ok(hA.length >= 8, `${PLACE}: regional signal heads (${hA.length})`);
assert.equal(seoulA.length, 0, `${PLACE}: no regional plate shows a Seoul name`);
assert.equal(shownA.length, 0, `${PLACE}: with no road name data every regional plate is hidden`);
console.log(`[PASS] ${PLACE} A. no Seoul names, plates hidden without data`);

// B: vector tiles naming the real roads (MVT encoder: Tile.layers 3; Layer name 1, features 2, keys 3, values 4, extent 5, version 15;
// Feature tags 2, type 3, geometry 4; Value string 1)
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
const R = kr2.roadNamesAt(X, Z);
assert.ok(R && R.names.length > 0 && R.names.every(n => /[가-힣]/.test(n[0])), 'roadNamesAt: names from the vector tile, Hangul only');
assert.ok(!R.names.some(n => n[0] === LATIN), 'roadNamesAt: the Latin-only name is skipped');
const hB = await plates(streamerOf(kr2));
const shownB = hB.filter(h => h.plate), seoulB = hB.filter(h => SEOUL.has(h.roadKo)), other = shownB.filter(h => !NAMES.includes(h.roadKo));
console.log(`[info] ${PLACE} B (tiles naming the roads): ${hB.length} regional signal heads, ${shownB.length} plates shown (${[...new Set(shownB.map(h => h.roadKo))].length} names), ${seoulB.length} with a Seoul name, ${other.length} with another name; hidden plates have no name: ${hB.filter(h => !h.plate).every(h => !h.roadKo)}`);
assert.equal(seoulB.length, 0, `${PLACE}: no regional plate shows a Seoul name`);
assert.equal(other.length, 0, `${PLACE}: plates show only the OSM names of the roads`);
assert.ok(shownB.length >= 3, `${PLACE}: plates take the OSM road names (${shownB.length})`);
assert.ok(shownB.every(h => h.roadEn.startsWith('Siheom-ro')), `${PLACE}: the English name comes along`);
console.log(`[PASS] ${PLACE} B. plates show the OSM road names, never a Seoul one`);
