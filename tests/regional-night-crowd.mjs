// [BLDG-B] Friday and Saturday nights in the regional downtowns (public/traffic-ext/nightlife.js NIGHT_PED, public/npc/regional-crowd.js;
//   gpu-a shots-1213-y, Friday 21 h: Chungjang-ro 35.1478,126.9168 and Dongseong-ro 35.8680,128.5970 nearly empty, 0 to 6 citizens within
//   80 m). The night lift held the crowd at 0.8 of the plain-street 18:00 peak, below the downtown's own 19:00 crowd (1.3), so the night
//   emptied the streets. Estimated levels. The real citizen manager (worker-built chunks, real collider; harness of
//   tests/korea-crowd-time.mjs) at both places, a Wednesday at 14:00 and a Friday at 19, 21 and 23 h and a Saturday at 21 h:
//  1. the Friday and Saturday night crowd at the nightlife level (f = NIGHT_PED, more people allowed in view than at 19:00), as many or
//     more people placed at 21 and 23 h as at 19 h, and more within 80 m (before: about a quarter fewer);
//  2. the Wednesday afternoon unchanged; citizens under 1 ms a frame.
// Run: node tests/regional-night-crowd.mjs (both places, as child processes); node tests/regional-night-crowd.mjs lat lon (one place)
import { spawnSync } from 'node:child_process';
if (!process.argv[2]) {
  const assert = (await import('node:assert/strict')).default;
  const { NIGHT_PED } = await import('../public/traffic-ext/nightlife.js');
  const out = {};
  for (const [name, la, lo] of [['Chungjang-ro', 35.1478, 126.9168], ['Dongseong-ro', 35.8680, 128.5970]]) {
    const r = spawnSync(process.execPath, [new URL(import.meta.url).pathname, String(la), String(lo)], { encoding: 'utf8', timeout: 900000 });
    const line = (r.stdout || '').split('\n').find(l => l.startsWith('RES '));
    assert.ok(line, `${name}: ran (${(r.stderr || '').slice(-400)})`);
    const R = JSON.parse(line.slice(4)), N = k => R[k].people, I = k => R[k].in80;
    out[name] = Object.fromEntries(Object.entries(R).map(([k, v]) => [k, `${v.people}/${v.in80} f ${v.f} cap ${v.cap}`]));
    for (const k of ['5 21', '5 23', '6 21']) {
      assert.ok(Math.abs(R[k].f - NIGHT_PED) < 0.01 && R[k].night === name, `${name} ${k}: night out crowd at ${NIGHT_PED} (${R[k].f}, ${R[k].night})`);
      assert.ok(R[k].cap > R['5 19'].cap, `${name} ${k}: more people allowed in view than at 19:00 (${R[k].cap} against ${R['5 19'].cap})`);
      assert.ok(N(k) >= N('5 19') * 0.95 && I(k) >= I('5 19') * 0.95, `${name} ${k}: the night keeps the evening crowd (${N(k)}, ${I(k)} in 80 m against ${N('5 19')}, ${I('5 19')} at 19:00)`);
      assert.ok(I(k) >= 8, `${name} ${k}: people within 80 m (${I(k)})`);
    }
    assert.ok(Math.abs(R['3 14'].f - 0.64) < 0.02, `${name}: Wednesday 14:00 unchanged (${R['3 14'].f})`);
    assert.ok(Object.values(R).every(v => v.ms < 1), `${name}: citizens under 1 ms a frame (${Object.values(R).map(v => v.ms)})`);
  }
  console.log('[PASS] people placed / within 80 m: ' + JSON.stringify(out));
  console.log('=== REGIONAL NIGHT CROWD TESTS PASSED ===');
  process.exit(0);
}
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

const ROOT = process.cwd(), PUB = path.join(ROOT, 'public');
const manifest = JSON.parse(fs.readFileSync(path.join(PUB, 'chunks/manifest.json'), 'utf8')), O = manifest.origin;
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const LAT = +(process.argv[2] || 35.1565), LON = +(process.argv[3] || 129.0590), X = (LON - O.lon) * O.kx, Z = (O.lat - LAT) * O.kz, TX = Math.floor(X / CHUNK_SIZE), TZ = Math.floor(Z / CHUNK_SIZE);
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
for (const c of built) { coll.setChunk(`${c.tx},${c.tz}`, c.coll); coll.setRoad(`${c.tx},${c.tz}`, c.road); }
const ways = new Map();
for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) === 2 || Math.abs(dz) === 2) { const tx = TX + dx, tz = TZ + dz; ways.set(tx + ',' + tz, decodeChunk((await kr.buildChunk(tx, tz)).raw).roads.map(q => { const pts = []; for (let i = 0; i < q.pts.length; i += 2) pts.push([q.pts[i], q.pts[i + 1]]); return { c: q.c, w: q.w, o: q.flags & 1 ? 1 : 0, pts }; })); }
for (const r of raws) ways.set(r.tx + ',' + r.tz, decodeChunk(r.buf).roads.map(q => { const pts = []; for (let i = 0; i < q.pts.length; i += 2) pts.push([q.pts[i], q.pts[i + 1]]); return { c: q.c, w: q.w, o: q.flags & 1 ? 1 : 0, pts }; }));
let cc = 2;
const streamer = {
  korea: kr, get committedCount() { return cc; },
  *roadWaysAround(x, z, r) { for (let tz = Math.floor((z - r) / CHUNK_SIZE); tz <= Math.floor((z + r) / CHUNK_SIZE); tz++) for (let tx = Math.floor((x - r) / CHUNK_SIZE); tx <= Math.floor((x + r) / CHUNK_SIZE); tx++) yield* ways.get(tx + ',' + tz) || []; },
  roadSegsAround: () => [],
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
let lowSpec = process.env.NPC_LOW_BOOT === '1';
const npc = createNpcManager(scene, camera, () => null, manifest, () => 0, () => 0, streamer, coll, st, env, { mode: 'clear' }, () => lowSpec, () => {});
await npc.readyPromise;
// 3) the citizen manager at the scene
let tNpc = 0, nNpc = 0;
const frames = async (n) => { for (let k = 0; k < n; k++) { const t0 = performance.now(); npc.update(1 / 30, st.pos, env.tod, 'clear'); tNpc += performance.now() - t0; nNpc++; T.update(1 / 30, st.pos, null, null); if (k % 30 === 29) await new Promise(r => setTimeout(r, 1)); } };

const res = {};
for (const [wd, h] of [[3, 14], [5, 19], [5, 21], [5, 23], [6, 21]]) {
  globalThis.__game.weekday = wd; globalThis.__game.hour = h; env.tod = h >= 19 || h < 6 ? 'night' : 'noon';
  await frames(30 * 12);
  tNpc = nNpc = 0;
  let s = 0, s80 = 0, n = 0; for (let k = 0; k < 6; k++) { await frames(30); const L = npc.crowd.filter(a => !a.ab); s += L.length; s80 += L.filter(a => Math.hypot(a.x - st.pos.x, a.z - st.pos.z) < 80).length; n++; }
  const r = npc.countInView().regional;
  res[wd + ' ' + h] = { people: Math.round(s / n), in80: Math.round(s80 / n), ms: +(tNpc / nNpc).toFixed(3), f: +r?.f?.toFixed(2), cap: r?.cap, night: r?.night, down: r?.down };
}
console.log('RES ' + JSON.stringify(res));
process.exit(0);
