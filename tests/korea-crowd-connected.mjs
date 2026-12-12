// Regional citizens reach the crosswalks (public/npc/npc.js: sideCross, deadHops, lvlOk, isoCh / isoW and the crowd re-placement, the
// steady walk light; src/traffic/index.js pedGo ahead). gpu-a 1213-o: at Seomyeon in the browser no citizen entered a crosswalk in 7
// min, while tests/korea-regional-ped-crossings.mjs (flat ground, all chunks at once) counted crossings. In the browser the chain heights
// follow the terrain, so the .75 m height check cut the links across sloped roads, the pavement broke at every lane mouth and junction
// corner into pieces with no link, and the crowd, placed while only the centre chunk was in, started on those pieces and paced them.
// Real regional scene (worker-built chunks, real ChunkCollider), real traffic and citizen managers, no browser (harness of
// tests/korea-regional-ped-crossings.mjs). Wednesday 18:00 at Seomyeon (35.1577, 129.0596), two runs:
//   flat: as the crossing test; slope: the ground and the pavement rise 12 % to the south and the 3 x 3 chunks come in one by one
//  1. walk graph: link ends a chain on the slope at least 85 % of flat; every hop (dead end) within 14 m over a line with no roof
//  2. 3 min: most of the crowd starts on connected pavement (at most 30 % on a chain with no link and no hop), crowd citizens move
//     from chain to chain and cross (at least 12 crossings), and a crossing under a light starts only on a steady walk light
// Run: node tests/korea-crowd-connected.mjs   (runs both; node tests/korea-crowd-connected.mjs slope|flat runs one)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { ChunkCollider, segProj, mkEl, ldJ, svJ, n3, getSh, assetUrl } from '../src/streamer.js';
import { ROOF_PALETTE, CHUNK_SIZE, decodeChunk } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { loadTrafficPack, createTrafficManager } from '../src/traffic/index.js';
import { loadGlbGeometries } from '../src/glb-lite.js';
import { wanted, lifeText } from '../src/traffic/street-life.js';
import { FleetSpecs } from '../src/fleet/specs.js';
import * as Dist from '../src/districts.js';
import '../scripts/lib/world-static.mjs';
import '../scripts/lib/han-river.mjs';

if (!process.argv[2]) {
  const { execFileSync } = await import('node:child_process');
  const R = {};
  for (const m of ['flat', 'slope']) {
    const o = execFileSync(process.execPath, [process.argv[1], m], { encoding: 'utf8', maxBuffer: 1 << 26 });
    process.stdout.write(o.split('\n').filter(l => /^\[(info|PASS)\]/.test(l)).join('\n') + '\n');
    R[m] = JSON.parse(o.split('\n').find(l => l.startsWith('[json] ')).slice(7));
  }
  const lpc = r => r.links / r.chains;
  assert.ok(lpc(R.slope) >= 0.85 * lpc(R.flat), `link ends a chain on the slope (${lpc(R.slope).toFixed(2)}) at least 85 % of flat (${lpc(R.flat).toFixed(2)})`);
  console.log(`[PASS] 1. walk graph on a slope: ${lpc(R.slope).toFixed(2)} link ends a chain (flat ${lpc(R.flat).toFixed(2)}), ${R.slope.hops} hops`);
  console.log(`[PASS] 2. crowd on connected pavement and crossing: flat ${R.flat.xg}, slope ${R.slope.xg} crossings in 3 min`);
  console.log('=== KOREA CROWD CONNECTED TESTS PASSED ===');
  process.exit(0);
}

const ROOT = process.cwd(), PUB = path.join(ROOT, 'public');
const manifest = JSON.parse(fs.readFileSync(path.join(PUB, 'chunks/manifest.json'), 'utf8')), O = manifest.origin;
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const SLOPE = process.argv[2] === 'slope', LAT = 35.1577, LON = 129.0596, PLACE = SLOPE ? 'Seomyeon, 12 % slope, chunks streamed in' : 'Seomyeon, flat', X = (LON - O.lon) * O.kx, Z = (O.lat - LAT) * O.kz, TX = Math.floor(X / CHUNK_SIZE), TZ = Math.floor(Z / CHUNK_SIZE);
// files from public/ for every fetch (relative, ./, or file:// under public)
const fileFetch = async url => {
  const s = String(url).replace(/^file:\/\/.*?\/public\//, '').replace(/^\.?\//, ''), fp = path.join(PUB, s);
  if (s.includes('://') || !fs.existsSync(fp)) return { ok: false, status: 404, json: async () => { throw Error(s); }, arrayBuffer: async () => { throw Error(s); } };
  const b = fs.readFileSync(fp);
  return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => ab(b), text: async () => b.toString('utf8') };
};
globalThis.fetch = fileFetch;

// scene: 3x3 regional chunks (korea streamer), worker-built (collider buildings and road surfaces)
const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() });
await kr.readyP;
const raws = [];
for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
  assert.ok(!manifest.chunks[`${TX + dx},${TZ + dz}`], 'regional chunk');
  raws.push({ tx: TX + dx, tz: TZ + dz, buf: (await kr.buildChunk(TX + dx, TZ + dz)).raw });
}
let last, rr;
const ready = new Promise(r => { rr = r; });
globalThis.self = { location: { href: 'https://example.test/src/chunk-worker.js' }, postMessage(v) { last = v; if (v.type === 'ready') rr(); } };
globalThis.postMessage = (...a) => globalThis.self.postMessage(...a);
globalThis.fetch = async () => ({ json: async () => ({ circles: [] }) });
const built = [];
try {
  await import('../src/chunk-worker.js');
  self.onmessage({ data: { type: 'init', grid: { x0: -25000, z0: -25000, nx: 2, nz: 2, cell: 50000 }, tables: WORKER_TABLES, roofPalette: ROOF_PALETTE } });
  await ready;
  for (const r of raws) {
    last = null;
    self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.buf.slice(0) } });
    assert.equal(last?.type, 'built');
    built.push({ ...r, coll: last.coll, road: last.road });
  }
} finally { delete globalThis.self; globalThis.fetch = fileFetch; }
const coll = new ChunkCollider();
// slope: the ground and the pavement rise 12 % to the south (as on Seomyeon's slopes in the browser, where the chain heights follow the
// terrain: 1 to 1.5 m across a 12 m road), and the chunks come in one by one, the centre first (as the browser streams them)
const tilt = (x, z) => (SLOPE ? 0.12 * (z - Z) : 0);
if (SLOPE) { const sw = coll.sidewalkAt.bind(coll); coll.sidewalkAt = (x, z, d) => { const v = sw(x, z, d); return v > -1e8 ? v + tilt(x, z) : v; }; }
const setC = c => { coll.setChunk(`${c.tx},${c.tz}`, c.coll); coll.setRoad(`${c.tx},${c.tz}`, c.road); };
const ORDER = [4, 1, 3, 5, 7, 0, 2, 6, 8];
for (const i of SLOPE ? [4] : ORDER) setC(built[i]);
const ways = new Map();
for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) === 2 || Math.abs(dz) === 2) { const tx = TX + dx, tz = TZ + dz; ways.set(tx + ',' + tz, decodeChunk((await kr.buildChunk(tx, tz)).raw).roads.map(q => { const pts = []; for (let i = 0; i < q.pts.length; i += 2) pts.push([q.pts[i], q.pts[i + 1]]); return { c: q.c, w: q.w, o: q.flags & 1 ? 1 : 0, pts }; })); }
for (const r of raws) ways.set(r.tx + ',' + r.tz, decodeChunk(r.buf).roads.map(q => { const pts = []; for (let i = 0; i < q.pts.length; i += 2) pts.push([q.pts[i], q.pts[i + 1]]); return { c: q.c, w: q.w, o: q.flags & 1 ? 1 : 0, pts }; }));
let cc = 2;
const streamer = {
  korea: kr, get committedCount() { return cc; },
  *roadWaysAround(x, z, r) { for (let tz = Math.floor((z - r) / CHUNK_SIZE); tz <= Math.floor((z + r) / CHUNK_SIZE); tz++) for (let tx = Math.floor((x - r) / CHUNK_SIZE); tx <= Math.floor((x + r) / CHUNK_SIZE); tx++) yield* ways.get(tx + ',' + tz) || []; },
  roadSegsAround: () => [], hasTerrainAt: () => true,
};

globalThis.__game = { hour: 10, weekday: 3, env: { tod: 'day' } };
const st = { pos: new THREE.Vector3(X, 0, Z), mode: 'walk', yaw: 0, vy: 0, onGround: true, camYaw: 0 };
const scene = new THREE.Scene(), env = { tod: 'day' };
// traffic first: with a document it would draw its sign atlas on a canvas
setTrafficMeta(JSON.parse(fs.readFileSync(path.join(PUB, 'data/traffic-meta.json'), 'utf8')));
await loadTrafficPack('models/traffic-pack.fmb');
const ws = JSON.parse(fs.readFileSync(path.join(PUB, 'data/world-static.json'), 'utf8'));
const tcoll = { hasRoad: () => false, roadAt: () => 0, sidewalkAt: () => 0, kindAt: () => 1, push: () => null };
const T = createTrafficManager({ scene, manifest, heightAt: () => 0, coverAt: () => 0, coll: tcoll, st, streamer, busLines: ws.busLines });
await T.readySignals;
T.onTeleport(st.pos);
// browser stubs for the citizen manager (as scripts/bench-npc-traffic.mjs) and its bundle library (src/lazy-entry.js extMod)
const element = () => ({ style: {}, classList: { toggle() {} }, appendChild() {}, querySelector: element, remove() {}, addEventListener() {}, blur() {} });
globalThis.document = { body: element(), createElement: element, getElementById: () => element(), baseURI: pathToFileURL(PUB).href + '/', activeElement: null };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, k, { value: { getItem: () => null, setItem() {} }, configurable: true });
const { DataTexture, RGBAFormat, FloatType, NearestFilter, MeshDepthMaterial } = THREE;
globalThis.__koopLib = { THREE, SEOUL_DONGS: Dist.SEOUL_DONGS, assetUrl, segProj, mkEl, ldJ, svJ, n3, getSh, loadGlbGeometries, wanted, lifeText, FleetSpecs, T3: { DataTexture, RGBAFormat, FloatType, NearestFilter, MeshDepthMaterial } };
const { createNpcManager } = await import('../public/npc/npc.js');
// a camera for the citizens' out-of-view checks (borrowed people appear only where it does not look)
const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.3, 3000); camera.position.set(st.pos.x, 1.7, st.pos.z); camera.lookAt(st.pos.x, 1.7, st.pos.z - 10); camera.updateMatrixWorld();
const npc = createNpcManager(scene, camera, () => null, manifest, tilt, () => 0, streamer, coll, st, env, { mode: 'clear' }, () => false, () => {});
await npc.readyPromise;

globalThis.__game.traffic = T;
globalThis.__game.hour = 18;
const { SIGNAL_FLAG } = await import('../src/traffic/index.js');

globalThis.__game.traffic = T;
globalThis.__game.hour = 18;
const step = () => { npc.update(1 / 30, st.pos, env.tod, 'clear'); T.update(1 / 30, st.pos, null, npc); };
const frames = async n => { for (let k = 0; k < n; k++) { step(); if (k % 30 === 29) await new Promise(r => setTimeout(r, 1)); } };
if (SLOPE) for (const i of ORDER.slice(1)) { await frames(20); setC(built[i]); }
for (let i = 0; i < 10; i++) { await frames(30); await new Promise(r => setTimeout(r, 20)); }
const E = (c, e) => (e ? [c.p.at(-2), c.p.at(-1)] : [c.p[0], c.p[1]]);
const iso = c => !!c && !c.n0.length && !c.n1.length && !c.hp0 && !c.hp1;
const chs = npc.walkNets.flatMap(n => n.chs);
let links = 0, hops = 0, isoN = 0;
for (const c of chs) {
  links += c.n0.length + c.n1.length; if (iso(c)) isoN++;
  for (const e of [0, 1]) {
    const hp = e ? c.hp1 : c.hp0; if (!hp) continue;
    hops++;
    const [x, z] = E(c, e), bx = hp[0].p[hp[1] * 2], bz = hp[0].p[hp[1] * 2 + 1], d = Math.hypot(bx - x, bz - z), n = Math.ceil(d / 1.5);
    assert.ok(d <= 14.01, `hop within 14 m (${d.toFixed(1)})`);
    for (let k = 1; k < n; k++) assert.ok(!(coll.roofAt(x + (bx - x) * k / n, z + (bz - z) * k / n, 1 / 0) > -1e8), 'hop line not under a roof');
  }
}
// 2) 3 min
const S = new Map();
let xg = 0, lit = 0, bad = 0, sw = 0;
for (let k = 0; k < 30 * 180; k++) {
  step(); if (k % 30 === 29) await new Promise(r => setTimeout(r, 1));
  for (const a of npc.crowd || []) {
    let s = S.get(a); if (!s) S.set(a, s = { xg: 0, ch: a.ch });
    if (a.ch && s.ch && a.ch !== s.ch) sw++;
    if (a.ch) s.ch = a.ch;
    const tx = a._tx, tz = a._tz, mx = (a.x + tx) / 2, mz = (a.z + tz) / 2;
    if (a.xg && !s.xg) xg++;
    if (!a.xg && s.xg && T.pedLight(mx, mz)) { lit++; if (!T.pedGo(mx, mz, tx - a.x, tz - a.z)) bad++; }
    s.xg = a.xg ? 1 : 0;
  }
}
const cr = (npc.crowd || []).filter(a => !a.ab), onIso = cr.filter(a => iso(a.ch)).length, onCh = cr.filter(a => a.ch).length;
console.log(`[info] ${PLACE}: ${chs.length} chains, ${links} link ends, ${hops} hops, ${isoN} chains with no link and no hop; crowd ${cr.length} (${onCh} on chains, ${onIso} on such chains); 3 min: ${sw} chain changes, ${xg} crossings started, ${lit} under a light, ${bad} not on walk`);
console.log(`[json] ${JSON.stringify({ chains: chs.length, links, hops, isoN, crowd: cr.length, onCh, onIso, sw, xg, lit, bad })}`);
assert.equal(bad, 0, `${PLACE}: a crossing under a light starts only on walk`);
assert.ok(onIso <= 0.3 * Math.max(1, onCh), `${PLACE}: most of the crowd on connected pavement (${onIso} of ${onCh} on cut-off pieces)`);
assert.ok(xg >= 12, `${PLACE}: citizens cross (${xg} in 3 min)`);
console.log(`[PASS] ${PLACE}`);
