// Regional cyclists and delivery scooters. (1) Riverside bike paths (public/traffic-ext/bike-paths.json, scripts/bake-regional-bike-paths.mjs,
// estimated from WorldCover water cells) along the Taehwa river (Ulsan), Geumho river (Daegu) and Gapcheon (Daejeon): the bake is
// deterministic, every path runs beside the river on land. (2) At Taehwagang National Garden (real public/korea tiles, offline), riders
// appear on those paths by the hour (evening peak, none at 03), only out of view, and ride along them. (3) The existing delivery
// scooters (traffic kind 'delivery', model scooter_125) thin out with the regional rush curve. Before, no cyclists rode anywhere.
// Run: node tests/korea-cyclists.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { CHUNK_SIZE, decodeChunk } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { loadTrafficPack } from '../src/fleet/models.js';
import { createTrafficManager } from '../src/traffic/index.js';
import '../scripts/lib/world-static.mjs';
import '../scripts/lib/han-river.mjs';
globalThis.postMessage = (...a) => globalThis.self?.postMessage(...a);

const ROOT = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chunks/manifest.json'), 'utf8')), O = manifest.origin;
globalThis.fetch = async url => {
  const u = String(url), s = u.startsWith('file:') ? '' : u.replace(/^\.?\//, ''), fp = u.startsWith('file:') ? new URL(u).pathname : path.join(ROOT, 'public', s);
  if (!s.includes('://') && fs.existsSync(fp)) { const b = fs.readFileSync(fp); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
  return { ok: false, status: 404 };
};

// Taehwagang National Garden, Ulsan
const LAT = 35.5487, LON = 129.2993, X = (LON - O.lon) * O.kx, Z = (O.lat - LAT) * O.kz;
const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p });
await kr.readyP;
const ctx = Math.floor(X / CHUNK_SIZE), ctz = Math.floor(Z / CHUNK_SIZE), full = new Map();
for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
  const d = decodeChunk((await kr.buildChunk(ctx + dx, ctz + dz)).raw);
  // streamer roadSegs shape: { c, w, o, pts: [[x, z], ...] }
  full.set((ctx + dx) + ',' + (ctz + dz), d.roads.map(r => { const pts = []; for (let i = 0; i < r.pts.length; i += 2) pts.push([r.pts[i], r.pts[i + 1]]); return { c: r.c, w: r.w, o: r.flags & 1 ? 1 : 0, pts }; }));
}
const nRoads = [...full.values()].reduce((s, a) => s + a.filter(r => r.c <= 4).length, 0);
assert.ok(nRoads > 200, `real near chunks carry city roads (${nRoads})`);
const order = [...full.keys()].sort((a, b) => { const d = k => { const [x, z] = k.split(',').map(Number); return (x - ctx) ** 2 + (z - ctz) ** 2; }; return d(a) - d(b); });

const loaded = new Map();
let cc = 1;
const streamer = {
  get committedCount() { return cc; },
  *roadWaysAround(x, z, r) { const x0 = Math.floor((x - r) / CHUNK_SIZE), x1 = Math.floor((x + r) / CHUNK_SIZE), z0 = Math.floor((z - r) / CHUNK_SIZE), z1 = Math.floor((z + r) / CHUNK_SIZE); for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) yield* loaded.get(tx + ',' + tz) || []; },
  roadSegsAround: () => [],
};
const coll = { hasRoad: () => false, roadAt: () => 0, sidewalkAt: () => -Infinity, kindAt: () => 1, push: () => null };
const trafficMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/traffic-meta.json'), 'utf8')), ws = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/world-static.json'), 'utf8'));
setTrafficMeta(trafficMeta);
await loadTrafficPack('models/traffic-pack.fmb');
globalThis.__game = { env: { tod: 'noon' } };
const st = { pos: new THREE.Vector3(0, 0, 0), mode: 'walk', yaw: 0, vy: 0, onGround: true };
// regional stops as public/props-ext/korea-stops.js hands them over (scene.userData.xs within 1.5 km, real public/korea/bs_*.json tiles)
const scene = new THREE.Scene(), xs = [];
for (const f of fs.readdirSync(path.join(ROOT, 'public/korea')).filter(f => /^bs_-?\d+_-?\d+\.json$/.test(f))) {
  const [gx, gz] = f.slice(3, -5).split('_').map(Number);
  if (Math.abs(gx * 16000 + 8000 - X) > 10000 || Math.abs(gz * 16000 + 8000 - Z) > 10000) continue;
  for (const s of JSON.parse(fs.readFileSync(path.join(ROOT, 'public/korea', f), 'utf8'))) { const x = s[0] / 10, z = s[1] / 10; if (Math.hypot(x - X, z - Z) < 1500) xs.push({ name: s[4], x, z, tx: s[2] / 1000, tz: s[3] / 1000, ref: s[5], routes: s[6] }); }
}

const T = createTrafficManager({ scene, manifest, heightAt: () => 0, coverAt: () => 0, coll, st, streamer, busLines: ws.busLines });
await T.readySignals;
T.update(1 / 30, st.pos, null, null);
const seoulBusCol = T.agents.filter(a => a.isBus).map(a => a.im.getColorAt(a.slot, new THREE.Color()).getHex()), seoulLines = T.agents.filter(a => a.isBus).map(a => a.l0?.no);


import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
// 0) the bake is deterministic and the paths run beside the rivers on land
{
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/bake-regional-bike-paths.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, 'bike-paths.json is what the bake makes: ' + r.stdout.slice(-300));
  const D = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/traffic-ext/bike-paths.json'), 'utf8')), tiles = new Map();
  const cls = (x, z) => { const S = 16000, gx = Math.floor(x / S), gz = Math.floor(z / S), k = gx + '_' + gz; if (!tiles.has(k)) { const f = path.join(ROOT, 'public/korea/lc_' + k + '.bin'); tiles.set(k, fs.existsSync(f) ? zlib.inflateRawSync(fs.readFileSync(f)) : null); } const u = tiles.get(k); if (!u) return 255; const n = u[4] | u[5] << 8, c = u[6] | u[7] << 8; return u[8 + Math.floor((z - gz * S) / c) * n + Math.floor((x - gx * S) / c)]; };
  const wet = (x, z) => cls(x, z) === 13 || cls(x, z) === 12;
  assert.ok(D.estimated && D.rivers.length === 3, 'three rivers, flagged estimated');
  for (const R of D.rivers) {
    let km = 0, pts = 0, inW = 0, far = 0;
    for (const p of R.paths) for (let i = 0; i < p.length; i += 2) {
      if (i) km += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 1000; pts++; if (wet(p[i], p[i + 1])) inW++;
      let nearW = false; for (let r = 0; r <= 240 && !nearW; r += 20) for (let a = 0; a < 8 && !nearW; a++) nearW = cls(p[i] + Math.sin(a * 0.785) * r, p[i + 1] + Math.cos(a * 0.785) * r) === 13;
      if (!nearW) far++;
    }
    console.log(`[info] ${R.name} (${R.city}): ${R.paths.length} bank paths, ${km.toFixed(1)} km, ${pts} points, ${(100 * inW / pts).toFixed(1)} % on water or wetland cells, ${far} more than 240 m from open water`);
    assert.ok(km > 5, `${R.name} has bank paths (${km.toFixed(1)} km)`);
    assert.ok(inW / pts < 0.06 && far / pts < 0.03, `${R.name} paths run beside the river on land`);
  }
  console.log('[PASS] 0. riverside paths: deterministic bake, beside the rivers on land');
}

// 1) riders by the hour, out of view only, on the path
const frame = () => T.update(1 / 30, st.pos, null, null);
st.pos.set(X, 0, Z); T.onTeleport(st.pos); scene.userData.xs = xs; scene.userData.xsV = 1;
for (const k of order) loaded.set(k, full.get(k)); cc++;
globalThis.__game = { hour: 18 };
for (let k = 0; k < 60; k++) { frame(); if (k % 10 === 0) await new Promise(r => setTimeout(r, 20)); }
const cyMesh = () => scene.getObjectByName('regional-cyclists');
const inView = (x, z) => { const ca = (st.camYaw ?? st.yaw - Math.PI) + Math.PI, dx = x - X, dz = z - Z, d = Math.hypot(dx, dz); return d < 300 && dx * Math.sin(ca) + dz * Math.cos(ca) > 0.35 * d; };
const M4 = new THREE.Matrix4(), V3 = new THREE.Vector3();
const res = {};
for (const h of [18, 12, 3]) {
  globalThis.__game = { hour: h };
  const seen = new Map(); let popIn = 0, sum = 0, n = 0, offPath = 0, moved = 0;
  for (let k = 0; k < 90 * 30; k++) {
    frame();
    if (k % 30 === 0) await new Promise(r => setTimeout(r, 1));
    const m = cyMesh(); if (!m) continue;
    let c = 0;
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, M4); V3.setFromMatrixPosition(M4); const on = V3.y > -9000;
      if (on) { c++; const p = seen.get(i); if (!p) { if (inView(V3.x, V3.z)) popIn++; seen.set(i, [V3.x, V3.z, k]); } else if (k - p[2] === 300 && Math.hypot(V3.x - p[0], V3.z - p[1]) > 30) moved++; }
      else seen.delete(i);
    }
    if (k >= 30 * 30 && k % 15 === 0) { sum += c; n++; }
  }
  const s = T.stats().cyclists;
  res[h] = sum / n;
  console.log(`[info] Taehwa river ${String(h).padStart(2, '0')}:00: mean ${res[h].toFixed(1)} riders (30 to 90 s), spawns ${s?.spawns}, appeared in view ${popIn}, riders more than 30 m on 10 s after appearing ${moved}`);
  assert.equal(popIn, 0, 'riders appear only out of view');
}
// riders sit on a path, 0.9 m right of its line
{
  globalThis.__game = { hour: 18 }; for (let k = 0; k < 60 * 30; k++) { frame(); if (k % 30 === 0) await new Promise(r => setTimeout(r, 1)); }
  const m = cyMesh();
  const D = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/traffic-ext/bike-paths.json'), 'utf8')), segs = D.rivers.flatMap(r => r.paths);
  let worst = 0, cnt = 0;
  for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, M4); V3.setFromMatrixPosition(M4); if (V3.y < -9000) continue; cnt++;
    let b = Infinity; for (const p of segs) for (let j = 0; j + 3 < p.length; j += 2) { const dx = p[j + 2] - p[j], dz = p[j + 3] - p[j + 1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((V3.x - p[j]) * dx + (V3.z - p[j + 1]) * dz) / L2)); b = Math.min(b, Math.hypot(V3.x - p[j] - dx * t, V3.z - p[j + 1] - dz * t)); }
    worst = Math.max(worst, b); }
  console.log(`[info] ${cnt} riders, farthest from a path line ${worst.toFixed(2)} m`);
  assert.ok(cnt > 0 && worst < 1.2, 'riders ride on the paths');
}
assert.ok(res[18] >= 4 && res[3] < 0.5 && res[18] > res[12] * 0.9, `more riders in the evening, none at 03 (${JSON.stringify(res)})`);
console.log('[PASS] 1. riverside riders by the hour, placed out of view, on the paths');

// 2) Compare independent arrivals at each hour. Otherwise scooters visible at
// 18:00 survive the jump to 02:00 because despawning in view is forbidden.
// Exercise both rush curves regardless of the date of the CI runner.
for (const weekday of [3, 6]) {
  const sc = () => T.agents.filter(a => a.kind === 'delivery' && a.active && Math.hypot(a.motion[4] - X, a.motion[6] - Z) < 600).length, tot = T.agents.filter(a => a.kind === 'delivery').length, out = {};
  for (const h of [8, 13, 18, 2]) {
    globalThis.__game = { hour: h, weekday };
    T.onTeleport(st.pos);
    let s = 0, n = 0;
    for (let k = 0; k < 120 * 30; k++) { frame(); if (k % 30 === 0) await new Promise(r => setTimeout(r, 1)); if (k >= 60 * 30 && k % 15 === 0) { s += sc(); n++; } }
    out[h] = s / n;
  }
  console.log(`[info] weekday ${weekday}, delivery scooters within 600 m (of ${tot} in the pool): ` + Object.entries(out).map(([h, v]) => `${String(h).padStart(2, '0')}h ${v.toFixed(1)}`).join(', '));
  assert.ok(out[2] < out[18] && out[2] < out[8], 'fewer scooters at 02 than at the peaks');
  console.log('[PASS] 2. delivery scooters thin out at night with the rush curve');
}
console.log('=== KOREA CYCLISTS TESTS PASSED ===');
