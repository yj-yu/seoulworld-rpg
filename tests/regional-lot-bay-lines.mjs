// [BLDG-A] V59 station and market lot bays and gate gaps (gpu-a shots-1213-p 2, Dongdaegu station lot at 08:00: plain asphalt, parked cars
//   looking set down at random, gateWaits 577 / held 812 in 6 min):
//  1. data: bake-lot-gates --check; the aisle of most kept lots (and both Dongdaegu lots that had a gate in V56 and were turned) runs along
//     or across its OSM outline's longest edge (stall heading within 1 degree of a multiple of 90 degrees from that edge)
//  2. bay lines (bayLines): every stall has its two side lines 1.1 to 1.4 m either side of its centre, spanning its 5 m depth, and an
//     end line; no car footprint at its stall touches a line; every line end lies inside the lot outline (0.3 m slack)
//  3. line mesh (createLotGates with THREE from src/three-ns.js, a stand-in scene and a sloping heightAt): built for the lots near the
//     player as one mesh 'lot-bay-lines' of plain Lambert vertex colours (no texture), every vertex LINE_UP over the ground under it;
//     built again when the ground under it changes, removed when the player leaves and on dispose
//  4. gate gaps (stand-in traffic at every lot, 30 min at 08:00): a car in the opposite direction at the join point never stops a
//     departure (V56 counted it); a car standing in the join lane 20 m back (the first 10 min) stops each departure at most until the gap behind shrinks
//     to GAP_MIN, then it goes; no mover touches either car
//  5. runtime (the real traffic manager on real Dongdaegu tiles at 08:00, the player 120 m north of the station lot as in the shot):
//     the line mesh is up, cars come and go, the longest gate wait and the seconds held are reported
// Run: node tests/regional-lot-bay-lines.mjs (part 5 runs in a child process: node tests/regional-lot-bay-lines.mjs runtime)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { inPoly } from '../scripts/lib/korea-cells.mjs';
import * as LG from '../public/traffic-ext/lot-gates.js';
import * as THREE from '../src/three-ns.js';
import { poseAt, foot, sat } from '../public/traffic-ext/rest-stops.js';

if (process.argv[2] === 'runtime') { await runtime(); process.exit(0); }

// 1) data
execFileSync(process.execPath, ['scripts/bake-lot-gates.mjs', '--check'], { stdio: 'pipe' });
const D = JSON.parse(fs.readFileSync('public/data/lot-gates.json', 'utf8')), rows = D.lots.map(r => LG.lotOf(r, D.sites));
const OSM = new Map(); for (const f of ['data/osm-station-lots.json', 'data/osm-market-lots.json']) for (const l of JSON.parse(fs.readFileSync(f, 'utf8')).lots) OSM.set(l[0], l[4]);
const edgeYaw = P => { let a = 0, bl = 0; for (let i = 0; i < P.length; i++) { const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length], l = Math.hypot(bx - ax, bz - az); if (l > bl) { bl = l; a = Math.atan2(bx - ax, bz - az); } } return a; };
const off90 = d => { const r = ((d % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2); return Math.min(r, Math.PI / 2 - r); };
const aligned = rows.filter(L => L.stalls.every(s => off90(s.yaw - edgeYaw(OSM.get(L.id))) < Math.PI / 180));
for (const id of [459132154, 1218810147]) assert.ok(aligned.some(L => L.id === id), `Dongdaegu lot ${id} runs along its outline`);
assert.ok(aligned.length * 3 >= rows.length * 2, `most lots run along their outline (${aligned.length} of ${rows.length})`);
console.log(`[PASS] 1. data: ${aligned.length} of ${rows.length} lots with the aisle along or across the outline's longest edge (both Dongdaegu lots 459132154, 1218810147)`);

// 2) bay lines
const quad = ([x0, z0, x1, z1], w = LG.LINE_W) => { const l = Math.hypot(x1 - x0, z1 - z0), hx = -(z1 - z0) / l * w / 2, hz = (x1 - x0) / l * w / 2; return [[x0 - hx, z0 - hz], [x0 + hx, z0 + hz], [x1 + hx, z1 + hz], [x1 - hx, z1 - hz]]; };
const segD = (x, z, [ax, az, bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return [Math.hypot(x - ax - t * dx, z - az - t * dz), t]; };
let nLines = 0, nStalls = 0;
for (const L of rows) {
  const B = LG.bayLines(L), F = OSM.get(L.id), Fl = F.flat(); nLines += B.length;
  for (const s of L.stalls) {
    nStalls++;
    // side lines: perpendicular distance 1.25 m from the centre, the foot of the perpendicular strictly inside the line
    // side lines: 1.1 to 1.4 m from the centre, the foot of the perpendicular in the middle of a STALL_LEN line
    const side = B.filter(b => { const [d, t] = segD(s.x, s.z, b); return d > 1.1 && d < 1.4 && t > 0.3 && t < 0.7 && Math.abs(Math.hypot(b[2] - b[0], b[3] - b[1]) - LG.STALL_LEN) < 0.01; });
    assert.equal(side.length, 2, `lot ${L.id} stall ${s.k}: two side lines`);
    assert.ok([1, -1].some(g => B.some(b => segD(s.x + g * Math.sin(s.yaw) * 2.5, s.z + g * Math.cos(s.yaw) * 2.5, b)[0] < 0.15)), `lot ${L.id} stall ${s.k}: an end line`);
    const C = foot([s.x, s.z, s.yaw], 0);
    for (const b of B) assert.ok(!sat(C, quad(b), 0), `lot ${L.id} stall ${s.k}: the car clear of the lines`);
  }
  for (const b of B) for (const [x, z] of [[b[0], b[1]], [b[2], b[3]]]) assert.ok(inPoly(x, z, Fl) || [0, 1, 2, 3].some(i => inPoly(x + 0.3 * Math.cos(i * Math.PI / 2), z + 0.3 * Math.sin(i * Math.PI / 2), Fl)), `lot ${L.id}: line end ${x.toFixed(1)},${z.toFixed(1)} inside the outline`);
}
console.log(`[PASS] 2. bay lines: ${nLines} lines over ${nStalls} stalls in ${rows.length} lots; two side lines and an end line per stall, cars clear of them, all inside the outlines`);

// 3) line mesh
{
  const L = rows.find(r => r.id === 459132154), scene = new THREE.Group();
  let tilt = 0.02;
  const heightAt = (x, z) => 40 + (x - L.cx) * tilt + (z - L.cz) * 0.01;
  const G = LG.createLotGates(D, { THREE, scene, heightAt });
  G.want(L.cx, L.cz, 0, 8);
  const m = G.lineMesh; assert.ok(m && m.parent === scene && m.name === 'lot-bay-lines', 'line mesh built for the lots near the player');
  assert.ok(m.material.isMeshLambertMaterial && m.material.vertexColors && !m.material.map, 'plain Lambert vertex colours, no texture');
  const P = m.geometry.attributes.position.array, nIn = [...G.lots.values()].filter(Lr => !Lr.lot.through).length;
  let off = 0; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i + 1] - heightAt(P[i], P[i + 2]) - LG.LINE_UP) > 1e-3) off++;
  assert.equal(off, 0, 'every vertex LINE_UP over the ground');
  assert.ok(G.stats.lines >= L.stalls.length, `lines drawn (${G.stats.lines})`);
  tilt = -0.02; G.frame(0.1, 5, 8, { unseen: () => true, dist: () => 1e4, pose: () => {} });
  const m2 = G.lineMesh, P2 = m2.geometry.attributes.position.array; let off2 = 0;
  for (let i = 0; i < P2.length; i += 3) if (Math.abs(P2[i + 1] - heightAt(P2[i], P2[i + 2]) - LG.LINE_UP) > 1e-3) off2++;
  assert.ok(m2 !== m && !m.parent && off2 === 0, 'built again on the new ground');
  G.want(L.cx + 5000, L.cz, 10, 8); assert.ok(!G.lineMesh && scene.children.length === 0, 'removed when the player leaves');
  G.want(L.cx, L.cz, 20, 8); assert.ok(G.lineMesh); G.dispose(); assert.equal(scene.children.length, 0, 'removed on dispose');
  console.log(`[PASS] 3. line mesh: ${nIn} lots near the Dongdaegu lot, ${G.stats.lines} lines, ${P.length / 3} vertices LINE_UP over a sloping ground, rebuilt when it changes, removed on leaving and dispose`);
}

// 4) gate gaps: one manager per lot, a stand-in camera 12 m inside the lot looking up the aisle
const BEH_T = 600;
function simGap(row, cars) {
  const G = LG.createLotGates({ sites: D.sites, lots: [row] }), L = G.rows[0], cam = [L.g0[0] + L.w[0] * 12, L.g0[1] + L.w[1] * 12, L.w[0], L.w[1]];
  const j = LG.wayOut(L, L.stalls[0]).join, hx = Math.sin(j[2]), hz = Math.cos(j[2]);
  // opposite: heading the other way, one lane over on the side away from the lot (sg: the lot's side of the lane, as (-hz, hx));
  // behind: standing in the join lane 20 m back
  const sg = Math.sign((L.cx - j[0]) * -hz + (L.cz - j[1]) * hx) || 1;
  const opp = { x: j[0] + sg * hz * 3.3, z: j[1] - sg * hx * 3.3, yaw: j[2] + Math.PI, len: 4.6, wid: 1.85 }, beh = { x: j[0] - hx * 20, z: j[1] - hz * 20, yaw: j[2], len: 4.6, wid: 1.85 };
  // the standing car stays the first BEH_T s (arrivals along the lane queue behind it meanwhile, as they should)
  let now = 0; const Cs = () => (cars === 'opp' || now > BEH_T ? [opp] : [opp, beh]);
  const unseen = (x, z) => { const dx = x - cam[0], dz = z - cam[1], d = Math.hypot(dx, dz); return d > 300 || dx * cam[2] + dz * cam[3] < 0.35 * d; };
  const ctx = { unseen, dist: (x, z) => Math.hypot(x - cam[0], z - cam[1]), pose: () => {}, cars: (x, z, r) => Cs().filter(c => Math.hypot(c.x - x, c.z - z) < r) };
  for (const a of G.want(cam[0], cam[1], 0, 8)) a.im = {};
  let hit = 0;
  for (let k = 0; k < 30 * 60 * 10; k++) {
    now += 0.1; G.frame(0.1, now, 8, ctx);
    for (const a of G.lots.get(L.id).A) if ((a.st === 'in' || a.st === 'out') && a.show) { const F = foot([a.x, a.z, a.yaw], a.j); for (const c of Cs()) if (sat(F, foot([c.x, c.z, c.yaw], 0), 0.15)) hit++; }
  }
  return { ...G.stats, hit };
}
{
  const sum = (R, k) => R.reduce((t, r) => t + r[k], 0), A = D.lots.map(r => simGap(r, 'opp')), B = D.lots.map(r => simGap(r, 'both'));
  const maxB = Math.max(...B.map(r => r.gateMax)), bound = LG.GAP_WAIT + (LG.GAP_BACK - LG.GAP_MIN) / 2 + 3;
  console.log(`[info] opposite car only: ${sum(A, 'gone')} gone, ${sum(A, 'gateN')} stopped at the gate, ${sum(A, 'gateS').toFixed(1)} s; standing car 20 m back: ${sum(B, 'gone')} gone, ${sum(B, 'gateN')} stopped, ${sum(B, 'gateS').toFixed(1)} s, longest ${maxB.toFixed(1)} s (bound ${bound} s)`);
  assert.equal(sum(A, 'gateN'), 0, 'a car going the other way does not stop a departure');
  assert.ok(sum(A, 'gone') >= rows.length && sum(B, 'gone') >= rows.length, 'cars leave every lot');
  assert.ok(sum(B, 'gateN') * 2 >= rows.length, 'a car in the join lane close behind stops departures');
  assert.ok(maxB <= bound && maxB > LG.GAP_WAIT, `each waits until the gap shrinks, then goes (longest ${maxB.toFixed(1)} s)`);
  assert.equal(sum(A, 'hit') + sum(B, 'hit'), 0, 'no mover touches the stand-in cars');
  console.log(`[PASS] 4. gate gaps over ${rows.length} lots, 30 min at 08:00: a car going the other way stops none (${sum(A, 'gone')} gone); a car standing 20 m back in the join lane for 10 min stops ${sum(B, 'gateN')} departures, longest ${maxB.toFixed(1)} s, all go (${sum(B, 'gone')} gone); 0 touching`);
}

// 5) runtime
const rt = execFileSync(process.execPath, [new URL(import.meta.url).pathname, 'runtime'], { encoding: 'utf8', maxBuffer: 1 << 24 });
for (const l of rt.split('\n').filter(l => l.startsWith('[info]'))) console.log(l);
const line = rt.split('\n').find(l => l.startsWith('[PASS] 5.')); assert.ok(line, rt.slice(-2000)); console.log(line);
console.log('=== REGIONAL LOT BAY LINES TESTS PASSED ===');

// the harness of tests/regional-lot-gates.mjs part 3 (copied), the player 120 m north of 35.88071,128.62978 looking south
async function runtime() {
  const path = await import('node:path'), T3 = await import('three');
  const { CHUNK_SIZE, decodeChunk } = await import('../src/chunk-format.js'), { createKoreaStreamer } = await import('../src/korea-stream.js');
  const { setTrafficMeta } = await import('../src/props/streetlights.js'), { loadTrafficPack } = await import('../src/fleet/models.js'), { createTrafficManager } = await import('../src/traffic/index.js');
  await import('../scripts/lib/world-static.mjs'); await import('../scripts/lib/han-river.mjs');
  globalThis.postMessage = (...a) => globalThis.self?.postMessage(...a);
  const ROOT = process.cwd(), manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chunks/manifest.json'), 'utf8'));
  globalThis.fetch = async url => {
    const s = String(url).replace(/^\.?\//, '').replace(/^file:\/\/.*?\/public\//, ''), fp = path.join(ROOT, 'public', s);
    if (!s.includes('://') && fs.existsSync(fp)) { const b = fs.readFileSync(fp); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; }
    return { ok: false, status: 404 };
  };
  const o = manifest.origin, X = (128.62978 - o.lon) * o.kx, Z = (o.lat - 35.88071) * o.kz - 120;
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
  globalThis.__game = { env: { tod: 'noon' }, hour: 8 };
  const st = { pos: new T3.Vector3(X, 0, Z), mode: 'walk', yaw: 0, vy: 0, onGround: true, camYaw: -Math.PI };
  const scene = new T3.Scene();
  const T = createTrafficManager({ scene, manifest, heightAt: () => 0, coverAt: () => 0, coll, st, streamer, busLines: ws.busLines });
  await T.readySignals;
  T.onTeleport(st.pos);
  for (const k of full.keys()) loaded.set(k, full.get(k)); cc++;
  let lineMax = 0;
  for (let k = 0; k < 360 * 30; k++) {
    T.update(1 / 30, st.pos, null, null);
    if (k % 30 === 29) { await new Promise(r => setTimeout(r, 1)); let m = null; scene.traverse(q => { if (q.name === 'lot-bay-lines') m = q; }); if (m) lineMax = Math.max(lineMax, m.geometry.attributes.position.count); }
  }
  const S = T.stats().lotGates;
  console.log(`[info] ${JSON.stringify(S)}; line mesh up to ${lineMax} vertices`);
  assert.ok(S && S.lots >= 1 && S.lines > 0 && lineMax > 0, 'bay lines drawn at the lots near the player');
  assert.ok(S.parks + S.gone >= 2, 'cars come and go');
  assert.ok(S.gateMax <= LG.GAP_WAIT + (LG.GAP_BACK - LG.GAP_MIN) / 2 + 3, `no departure waits at the gate past the shrinking gap (${S.gateMax.toFixed(1)} s)`);
  console.log(`[PASS] 5. runtime 120 m north of the Dongdaegu station lot, 08:00, 6 min: ${S.lots} lots, ${S.lines} bay lines, ${S.arrivals} in, ${S.parks} parked, ${S.departures} out, ${S.gone} gone; gate: ${S.gateN} stopped, ${S.gateS.toFixed(1)} s in all (${S.gateWaits} frames), longest ${S.gateMax.toFixed(1)} s; held ${S.heldS.toFixed(1)} s (${S.held} frames)`);
}
