// [BLDG-A] V61 fuel station arrivals with the player looking at the forecourt (gpu-a shots-1213-q 1: at Busan Seomyeon
//   fuel-stations-osm:1367 and Dongdaegu osm:1203 no car came in 5 min while the player looked at the station: the traced upstream kerb
//   lane was 55 to 112 m, and an arrival starts only on it at a point out of view (and START_MIN m away) or START_FAR m away, so looking
//   at it left no start). public/traffic-ext/lot-gates.js now traces FUEL_BACK m upstream, goes on round a corner where no road goes
//   straight on (src/traffic/index.js kerbLane), traces again while the lane is short and slows to V_TURN at each bend; the stations,
//   visits and dwell stay estimated.
//  1. stand-in station whose kerb lane starts at a T junction 100 m upstream (the side road comes in at 90 degrees): the first trace is
//     short (roads still loading), a later one is kept; the lane then reaches FUEL_BACK m round the corner, the bend is found, arrivals
//     take it at V_TURN, cars come in with the camera 70 m across the road looking at the forecourt, none appears in view within START_FAR
//  2. runtime: real traffic manager on real tiles (harness of tests/regional-fuel-traffic.mjs part 4, copied) at the two stations of the
//     shot, the player 70 m across the road looking at the forecourt, 08:00, 6 min: upstream lane 250 m or more, 2 or more cars in,
//     none appearing in view within START_FAR, every shown actor drawn at its place, no traffic car overlapping a mover
//  3. drawn forecourts hold (the Dongdaegu canopy and pumps came and went between shots while its moving cars stayed): with the real
//     fuel-stations.js module and data, osm:1203 drawn once stays drawn (and in drawn()) while one corner's terrain sample is missing
//     for a while and with KEEP_SLOPE m of ground difference; a station not drawn yet still needs every sample and NEW_SLOPE m
// Run: node tests/regional-fuel-arrivals.mjs (part 2 in child processes: node tests/regional-fuel-arrivals.mjs runtime lat lon)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import * as LG from '../public/traffic-ext/lot-gates.js';
import * as FS from '../public/traffic-ext/fuel-stations.js';
import { poseAt, foot, sat } from '../public/traffic-ext/rest-stops.js';

if (process.argv[2] === 'runtime') { await runtime(+process.argv[3], +process.argv[4]); process.exit(0); }

// 1) stand-in station, kerb lane 3 m outside the front (model x = hd + 3), traffic along +z; 100 m upstream the lane starts at a T junction:
//    the side road runs out along model +x (away from the forecourt) and turns in
{
  const st = { key: 'sim:t', x: 1000, z: 2000, yaw: 0.6, sl: 1, sd: 12 / 14, cb: 0b010101, y: 5 };
  const G = LG.createLotGates({ sites: [], lots: [] }), L0 = LG.fuelLot(st), lx = L0.hd + 3;
  // upstream first: the side road (x from lx + 400 down to lx + 5 at z = -100), then the lane from z = -100 to + 140, every 5 m
  const full = [], shortL = [];
  for (let a = 400; a >= 5; a -= 5) full.push(L0.M(lx + a, -100));
  for (let c = -100; c <= 140; c += 5) full.push(L0.M(lx, c));
  for (let c = -55; c <= 140; c += 5) shortL.push(L0.M(lx, c));
  const [cx, cz] = L0.M(L0.hd + 70, 0), [tx, tz] = L0.M(0, 0), cl = Math.hypot(tx - cx, tz - cz), cam = [cx, cz, (tx - cx) / cl, (tz - cz) / cl];
  const unseen = (x, z) => { const dx = x - cam[0], dz = z - cam[1], d = Math.hypot(dx, dz); return d > 300 || dx * cam[2] + dz * cam[3] < 0.35 * d; }, dist = (x, z) => Math.hypot(x - cam[0], z - cam[1]);
  let now = 0, traces = 0;
  // the roads arrive after 12 s: earlier traces end 55 m upstream
  const ctx = { kerbLane: (x, z, yaw, back) => { traces++; const P = now < 12 ? shortL : full; let t = 0, i = P.length - 1; const k0 = P.findIndex(p => Math.hypot(p[0] - x, p[1] - z) < 6); for (i = k0; i > 0 && t + 5 <= back; i--) t += 5; return P.slice(i); }, unseen, dist, pose: () => {}, cars: () => [] };
  G.setFuel([st]);
  for (const a of G.want(cam[0], cam[1], now, 8)) a.im = {};
  const Lr = [...G.lots.values()][0], L = Lr.lot, len = P => { let t = 0; for (let i = 1; i < P.length; i++) t += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return t; };
  let firstLen = 0, seenPop = 0, bendV = 0, bendN = 0, bends = 0, prev = new Map();
  for (let k = 0; k < 20 * 600; k++) {
    now += 0.1; G.frame(0.1, now, 8, ctx);
    if (!firstLen && L.wIn) firstLen = len(L.wIn);
    for (const a of Lr.A) {
      const was = prev.get(a); prev.set(a, a.show);
      if (a.show && was === false && a.st === 'in' && !unseen(a.x, a.z) && dist(a.x, a.z) < LG.START_FAR) seenPop++;
      if (a.st === 'in' && a.way?.bends?.length) { bends = Math.max(bends, a.way.bends.length); for (const b of a.way.bends) if (Math.abs(a.s - b) < 2) { bendV = Math.max(bendV, a.v); bendN++; } }
    }
  }
  const S = G.stats, n = len(L.wIn);
  console.log(`[info] first trace ${firstLen.toFixed(0)} m, kept ${n.toFixed(0)} m after ${traces} traces; ${JSON.stringify(S)}; bends ${bends}, top speed at a bend ${bendV.toFixed(2)} m/s over ${bendN} samples, ${seenPop} seen appearing`);
  assert.ok(firstLen > 0 && firstLen < 60, 'the first trace (roads still loading) is short');
  assert.ok(n >= LG.FUEL_BACK - L.hl - LG.FUEL_LEAD - 10, `traced again and kept: the lane reaches round the corner (${n.toFixed(0)} m)`);
  assert.ok(!L.short, 'a full trace stops the retracing');
  assert.equal(bends, 1, 'the corner of the T junction is the one bend');
  assert.ok(bendN > 0 && bendV <= 4 + 0.3, `arrivals take the bend at V_TURN (${bendV.toFixed(2)} m/s)`);
  assert.ok(S.arrivals >= 4 && S.parks >= 4, `cars come in with the camera on the forecourt (${S.arrivals} in, ${S.parks} filled)`);
  assert.equal(seenPop, 0, 'no arrival appears in view within START_FAR');
  console.log(`[PASS] 1. stand-in T junction lane: first trace ${firstLen.toFixed(0)} m, kept ${n.toFixed(0)} m round the corner, bend at ${bendV.toFixed(1)} m/s, ${S.arrivals} in, ${S.parks} filled in 20 min looking at the forecourt, 0 seen appearing`);
}

// 3) drawn forecourts hold through a missing terrain sample or a ground difference between NEW_SLOPE and KEEP_SLOPE
{
  const THREE = await import('../src/three-ns.js'), b = fs.readFileSync('public/data/fuel-osm.bin'), buf = () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const data = FS.decodeFuel(buf()), i = 1203, D = FS.D, x = data.s[i * D], z = data.s[i * D + 1], yaw = data.s[i * D + 2], hl = 10 * data.s[i * D + 4], hd = 7 * data.s[i * D + 5];
  const corner = [x + Math.cos(yaw) * hd + Math.sin(yaw) * hl, z - Math.sin(yaw) * hd + Math.cos(yaw) * hl];
  let hole = false, slope = 0;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => buf() });
  globalThis.__game = { streamer: { hasTerrainAt: (a, c) => !(hole && Math.hypot(a - corner[0], c - corner[1]) < 0.5) }, heightAt: (a, c) => (Math.hypot(a - corner[0], c - corner[1]) < 0.5 ? slope : 0) };
  const mk = async () => { const api = FS.createOsmFuelStations({ THREE, scene: new THREE.Scene(), assetUrl: q => q }); await new Promise(r => setTimeout(r, 20)); return api; };
  const P = { x: x + 60, z }, has = api => api.drawn().some(f => f.key === 'fuel-stations-osm:' + i);
  const A = await mk(); A.update(1, P, 'noon'); assert.ok(has(A), 'drawn on flat ground with every sample');
  let kept = 0; hole = true; for (let k = 0; k < 10; k++) { A.update(1, P, 'noon'); if (has(A)) kept++; } hole = false;
  assert.equal(kept, 10, 'a drawn forecourt stays while a corner sample is missing (10 s)');
  slope = (FS.NEW_SLOPE + FS.KEEP_SLOPE) / 2; for (let k = 0; k < 3; k++) A.update(1, P, 'noon');
  assert.ok(has(A), `kept with ${slope} m of ground difference`);
  slope = FS.KEEP_SLOPE + 0.5; A.update(1, P, 'noon'); assert.ok(!has(A), 'left out past KEEP_SLOPE');
  const B = await mk(); hole = true; slope = 0; B.update(1, P, 'noon'); assert.ok(!has(B), 'a new forecourt needs every sample'); hole = false;
  const C = await mk(); slope = (FS.NEW_SLOPE + FS.KEEP_SLOPE) / 2; C.update(1, P, 'noon'); assert.ok(!has(C), 'a new forecourt needs NEW_SLOPE');
  for (const a of [A, B, C]) a.dispose(); delete globalThis.__game;
  console.log(`[PASS] 3. osm:${i} drawn stays drawn through 10 s of a missing corner sample and ${((FS.NEW_SLOPE + FS.KEEP_SLOPE) / 2).toFixed(1)} m of ground difference; new forecourts keep the old rule`);
}

// 2) runtime at the two stations of the shot (fuel-stations-osm:1367 Busan Seomyeon, osm:1203 Dongdaegu)
{
  const res = [];
  for (const [nm, la, lo] of [['seomyeon', 35.1496, 129.06305], ['dongdaegu', 35.88581, 128.62849]]) {
    const r = spawnSync(process.execPath, [new URL(import.meta.url).pathname, 'runtime', String(la), String(lo)], { encoding: 'utf8', maxBuffer: 1 << 24 });
    assert.equal(r.status, 0, r.stdout.slice(-2000) + r.stderr.slice(-2000));
    const line = r.stdout.split('\n').find(l => l.startsWith('[result]')).slice(9);
    console.log(`[info] ${nm}: ${r.stdout.split('\n').find(l => l.startsWith('[info]'))?.slice(7)}`); res.push(`${nm} ${line}`);
  }
  console.log(`[PASS] 2. runtime, player 70 m across the road looking at the forecourt: ${res.join('; ')}`);
  console.log('=== REGIONAL FUEL ARRIVALS TESTS PASSED ===');
}

async function runtime(LAT, LON) {
  const path = await import('node:path'), THREE = await import('three'), T3 = await import('../src/three-ns.js');
  const { CHUNK_SIZE, decodeChunk } = await import('../src/chunk-format.js'), { createKoreaStreamer } = await import('../src/korea-stream.js');
  const { setTrafficMeta } = await import('../src/props/streetlights.js'), { loadTrafficPack } = await import('../src/fleet/models.js'), { createTrafficManager } = await import('../src/traffic/index.js');
  await import('../scripts/lib/world-static.mjs'); await import('../scripts/lib/han-river.mjs');
  globalThis.postMessage = (...a) => globalThis.self?.postMessage(...a);
  const ROOT = process.cwd(), manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chunks/manifest.json'), 'utf8')), O = manifest.origin;
  globalThis.fetch = async url => {
    const s = String(url).replace(/^\.?\//, '').replace(/^file:\/\/.*?\/public\//, ''), fp = path.join(ROOT, 'public', s);
    if (!s.includes('://') && fs.existsSync(fp)) { const b = fs.readFileSync(fp); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
    return { ok: false, status: 404 };
  };
  const X = (LON - O.lon) * O.kx, Z = (O.lat - LAT) * O.kz;
  const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p });
  await kr.readyP;
  const ctx = Math.floor(X / CHUNK_SIZE), ctz = Math.floor(Z / CHUNK_SIZE), full = new Map();
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
    const d = decodeChunk((await kr.buildChunk(ctx + dx, ctz + dz)).raw);
    full.set((ctx + dx) + ',' + (ctz + dz), d.roads.map(r => { const pts = []; for (let i = 0; i < r.pts.length; i += 2) pts.push([r.pts[i], r.pts[i + 1]]); return { c: r.c, w: r.w, o: r.flags & 1 ? 1 : 0, pts }; }));
  }
  const loaded = new Map(); let cc = 1;
  const streamer = {
    get committedCount() { return cc; },
    *roadWaysAround(x, z, r) { const x0 = Math.floor((x - r) / CHUNK_SIZE), x1 = Math.floor((x + r) / CHUNK_SIZE), z0 = Math.floor((z - r) / CHUNK_SIZE), z1 = Math.floor((z + r) / CHUNK_SIZE); for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) { const a = loaded.get(tx + ',' + tz); if (a) yield* a; } },
    roadSegsAround: () => [],
  };
  const coll = { hasRoad: () => false, roadAt: () => 0, sidewalkAt: () => 0, kindAt: () => 1, push: () => null };
  setTrafficMeta(JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/traffic-meta.json'), 'utf8')));
  const ws = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/world-static.json'), 'utf8'));
  await loadTrafficPack('models/traffic-pack.fmb');
  globalThis.__game = { env: { tod: 'noon' }, hour: 8, streamer: { hasTerrainAt: () => true }, heightAt: () => 0 };
  // the real forecourt modules (both station sets), updated around the player as han-water.js does
  const fsc = new T3.Scene(), FA = [FS.createFuelStations({ THREE: T3, scene: fsc, assetUrl: p => p }), FS.createOsmFuelStations({ THREE: T3, scene: fsc, assetUrl: p => p })];
  await new Promise(r => setTimeout(r, 50));
  const st = { pos: new THREE.Vector3(X, 0, Z), mode: 'walk', yaw: 0, vy: 0, onGround: true, camYaw: 0 };
  for (const a of FA) a.update(1, st.pos, 'noon');
  const S0 = [...FA[0].drawn(), ...FA[1].drawn()].sort((a, b) => Math.hypot(a.x - X, a.z - Z) - Math.hypot(b.x - X, b.z - Z))[0];
  assert.ok(S0 && Math.hypot(S0.x - X, S0.z - Z) < 1, 'the station is drawn');
  const L0 = LG.fuelLot(S0);
  if (!L0.stalls.length) { console.log('[result] no free pump lane'); process.exit(3); }
  // stand across the road, 70 m out from the forecourt front, looking at it (gpu-a shots-1213-q 1: no car came)
  const [px, pz] = L0.M(L0.hd + 70, 0); st.pos.set(px, 0, pz); st.camYaw = Math.atan2(S0.x - px, S0.z - pz) - Math.PI;
  const scene = new THREE.Scene();
  const T = createTrafficManager({ scene, manifest, heightAt: () => 0, coverAt: () => 0, coll, st, streamer, busLines: ws.busLines });
  await T.readySignals;
  T.onTeleport(st.pos);
  for (const k of full.keys()) loaded.set(k, full.get(k)); cc++;
  const M = new THREE.Matrix4(), V = new THREE.Vector3();
  let hit = 0, onRoad = 0, slotOff = 0, outside = 0, lot = null, seenPop = 0; const shown = new Map();
  for (let k = 0; k < 360 * 30; k++) {
    T.update(1 / 30, st.pos, null, null);
    if (k % 30 === 29) { for (const a of FA) a.update(1, st.pos, 'noon'); await new Promise(r => setTimeout(r, 1)); }
    const G = T.lotGates; if (!G || k % 3) continue;
    lot ||= [...G.lots.values()].find(Lr => Lr.lot.key === S0.key);
    if (k === 60 * 30 && !lot?.lot.wIn) { console.log('[result] no kerb lane traced (' + (lot ? 'lot there' : 'no lot') + ')'); process.exit(3); }
    if (!lot) continue;
    for (const a of lot.A) {
      const was = shown.get(a); shown.set(a, a.show);
      if (a.show && was === false && a.st === 'in') { const ca = st.camYaw + Math.PI, dx = a.x - st.pos.x, dz = a.z - st.pos.z, d = Math.hypot(dx, dz); if (d < LG.START_FAR && dx * Math.sin(ca) + dz * Math.cos(ca) >= 0.35 * d) seenPop++; }
      if (!a.show || !a.im) continue;
      a.im.getMatrixAt(a.i, M); V.setFromMatrixPosition(M); if (Math.hypot(V.x - a.x, V.z - a.z) > 0.05) slotOff++;
      if (!(a.st === 'in' || a.st === 'out')) continue;
      if (a.n < 0.2) { const dx = a.x - S0.x, dz = a.z - S0.z, mx = dx * L0.fz - dz * L0.fx, mz = dx * L0.fx + dz * L0.fz; if (mx < -L0.hd - 0.5 || mx > L0.hd + 6 || Math.abs(mz) > L0.hl + LG.FUEL_LEAD) outside++; continue; }
      onRoad++;
      const F = foot([a.x, a.z, a.yaw], a.j);
      for (const g of T.agents) if (g.active && g.edge && Math.hypot(g.motion[4] - a.x, g.motion[6] - a.z) < 12 && sat(F, foot([g.motion[4], g.motion[6], Math.atan2(g.motion[7], g.motion[8])], 0), 0.2)) hit++;
    }
  }
  const wl = P => { let t = 0; for (let i = 1; i < (P?.length || 0); i++) t += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return t; };
  const S = T.stats().lotGates;
  console.log(`[info] ${JSON.stringify(S)}; upstream lane ${wl(lot?.lot.wIn).toFixed(0)} m, ${seenPop} arrivals appearing in view within START_FAR`);
  assert.ok(lot?.lot.wIn && wl(lot.lot.wIn) >= 250, `upstream kerb lane traced 250 m or more (${wl(lot?.lot.wIn).toFixed(0)} m)`);
  assert.ok(S.arrivals >= 2 && S.parks >= 2, `cars come in while the player looks at the forecourt (${S.arrivals} in, ${S.parks} filled)`);
  assert.equal(seenPop, 0, 'no arrival appears in view within START_FAR');
  assert.equal(slotOff, 0, 'every shown actor drawn at its place');
  assert.equal(hit, 0, 'no traffic car overlaps a mover on the road');
  console.log(`[result] ${LAT.toFixed(5)},${LON.toFixed(5)} ${S0.key}: lane ${wl(lot.lot.wIn).toFixed(0)} m, ${S.arrivals} in, ${S.parks} filled, ${S.gone} gone in 6 min, waits ${S.waits}`);
}
