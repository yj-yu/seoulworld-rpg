#!/usr/bin/env node
// [BLDG-A] V56 regional station and market parking lot gates for public/traffic-ext/lot-gates.js (cars driving in and out at peak times).
// Lots: OpenStreetMap amenity=parking outlines (ODbL) around the four big KTX stations (data/osm-station-lots.json: Busan, Dongdaegu,
//   Daejeon, Gwangju-Songjeong) and the four big traditional markets (data/osm-market-lots.json: Daegu Seomun, Busan Gukje, Gwangju
//   Yangdong, Daejeon Jungang). Roads and buildings: public/korea r_, m_ tiles (scripts/lib/korea-cells.mjs, read only). Parked cars
//   already there: the parked tiles of public/data/parked-tiles.json (read only).
// ESTIMATED: OSM has no gate positions for these lots. A gate is put where the lot outline comes nearest a road (0 to GAP_MAX m from the
//   carriageway, the side of the lot the road is on), with a straight aisle (AISLE_HW m each side) running into the lot square to the
//   road or turned up to 46 degrees (ROT; [BLDG-A] V59 also turned to run along or across the lot outline's longest edge, preferred by
//   ALIGN_BONUS: an aisle at an angle to the drawn asphalt left the cars looking parked at random, gpu-a shots-1213-p 2), and nose-in stalls (STALL_W x STALL_L m) on both sides of it. Every aisle point and stall corner lies inside the lot outline,
//   AISLE_HW / 0.5 m off buildings and 3 m off parked cars; the link from the kerb lane to the gate crosses no building and no parked car.
//   Then the runtime ways (lot-gates.js wayIn, wayOut) are walked every 1 m with a car body (rest-stops.js foot): a kerb lane is cut short
//   before a pose that touches a building or a parked car more than 20 m from the gate (at least 50 m kept), a stall whose ways touch one
//   is dropped.
// Per lot the kerb lane is traced along the road on the lot side (right-hand traffic: the carriageway with the lot on its right), APP m
//   upstream (the way in) and EXIT m downstream (the way out), at LANE m in from the carriageway edge.
// Output public/data/lot-gates.json:
//   { src, sites: [[id, kind, x, z], ...], lots: [[wayId, site, c, [gx, gz], [wx, wz], depth, [[x, z, yaw], ...] stalls,
//     [[x, z], ...] in (lane, first point APP m upstream, last point opposite the gate), [[x, z], ...] out (opposite the gate, then downstream)], ...] }
//   at most LOTS_PER lots per site (most stalls, nearer first), deterministic, values rounded to 0.1 m (yaw 0.001 rad).
// Usage: node scripts/bake-lot-gates.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { cellOf, inPoly, segD } from './lib/korea-cells.mjs';
import { lotOf, wayIn, wayOut, wayLen } from '../public/traffic-ext/lot-gates.js';
import { poseAt, foot } from '../public/traffic-ext/rest-stops.js';

const ROOT = path.resolve(import.meta.dirname, '..'), OUT = path.join(ROOT, 'public/data/lot-gates.json');
export const GAP_MAX = 20, AISLE_HW = 3, AISLE_MAX = 32, STALL_W = 2.5, STALL_L = 5, STALL_0 = 7, APP = 130, EXIT = 130, STEP = 5, LANE = 1.7, LOTS_PER = 3, MIN_STALLS = 6;
const STATIONS = [['busan-station', '부산역'], ['dongdaegu-station', '동대구역'], ['daejeon-station', '대전역'], ['gwangju-songjeong-station', '광주송정역']];
const ROT = [0, 0.4, -0.4, 0.8, -0.8], ALIGN_BONUS = 25;
const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;

// parked cars (all parked tile sets) around a point: [x, z]
const PK = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/parked-tiles.json'), 'utf8')), pkTile = new Map();
function parkedNear(x, z, r) {
  const out = [];
  for (const [D, list] of Object.entries(PK)) {
    const T = D === 'parking' ? 2000 : 6000, q = T / 4e4, have = new Set(list ? list.split(',') : []);
    for (let X = Math.floor((x - r) / T); X <= Math.floor((x + r) / T); X++) for (let Z = Math.floor((z - r) / T); Z <= Math.floor((z + r) / T); Z++) {
      const k = D + X + '_' + Z; if (!have.has(X + '_' + Z)) continue;
      if (!pkTile.has(k)) pkTile.set(k, fs.readFileSync(path.join(ROOT, `public/data/${D}/p_${X}_${Z}.bin`)));
      const b = pkTile.get(k);
      for (let i = 0, n = b.readUInt32LE(4); i < n; i++) { const o = 8 + i * 6, px = X * T + b.readUInt16LE(o) * q, pz = Z * T + b.readUInt16LE(o + 2) * q; if (Math.abs(px - x) < r && Math.abs(pz - z) < r) out.push([px, pz]); }
    }
  }
  return out;
}
// buildings and roads of the 500 m cells around a box
function around(x0, z0, x1, z1) {
  const B = [], R = [];
  for (let tx = Math.floor(x0 / 500); tx <= Math.floor(x1 / 500); tx++) for (let tz = Math.floor(z0 / 500); tz <= Math.floor(z1 / 500); tz++) {
    const c = cellOf(tx, tz); B.push(...c.b);
    for (const [hw, P, cl, br] of c.r) if (!br && cl >= 1 && cl <= 5 && hw >= 2.5) for (let i = 0; i + 3 < P.length; i += 2) R.push({ ax: P[i], az: P[i + 1], bx: P[i + 2], bz: P[i + 3], hw, c: cl });
  }
  return { B, R };
}
const inBld = (x, z, B, m) => B.some(P => inPoly(x, z, P) || m > 0 && (() => { for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) if (segD(x, z, P[j], P[j + 1], P[i], P[i + 1]) < m) return true; return false; })());
// the kerb lane traced from road point (x, z) heading (fx, fz), side sd (+1: lane on the right of the heading); len m, STEP apart
function trace(x, z, fx, fz, hw, R, len) {
  const out = [];
  for (let t = STEP; t <= len; t += STEP) {
    const qx = x + fx * STEP, qz = z + fz * STEP;
    let best = null, bd = Infinity;
    for (const g of R) {
      const dx = g.bx - g.ax, dz = g.bz - g.az, l = Math.hypot(dx, dz); if (l < 0.5) continue;
      const tx = dx / l, tz = dz / l; if (Math.abs(tx * fx + tz * fz) < 0.8) continue;
      const k = Math.max(0, Math.min(l, (qx - g.ax) * tx + (qz - g.az) * tz)), cx = g.ax + tx * k, cz = g.az + tz * k, d = Math.hypot(qx - cx, qz - cz);
      if (d < bd && d < 4) { bd = d; best = [cx, cz, tx, tz, g.hw]; }
    }
    if (!best) break;
    let [cx, cz, tx, tz, w] = best; if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
    if (Math.hypot(cx - x, cz - z) < STEP / 2) break;
    x = cx; z = cz; fx = tx; fz = tz; hw = w;
    out.push([x, z, fx, fz, hw]);
  }
  return out;
}
const laneOff = hw => Math.max(hw * 0.5, hw - LANE);

// walk the runtime ways with a car body: cut the lanes short before bad poses far from the gate, drop stalls with bad ways
function fitWays(cand, B, nearPk) {
  const bad = p => foot(p, 0).some(([x, z]) => inBld(x, z, B, 0)) || nearPk(p[0], p[1], 2.4);
  const row = () => [0, 0, cand.c, cand.g0, cand.w, cand.D, cand.S, cand.wIn, cand.wOut], sites = [['', 'station', 0, 0]];
  for (let it = 0; it < 20; it++) {
    const L = lotOf(row(), sites), st = L.stalls[0], wi = wayIn(L, st), wo = wayOut(L, st);
    let cut = false;
    for (let t = wi.sLane - 20; t >= 0; t -= 1) if (bad(poseAt(wi, t))) {
      // drop the lane points up to this pose (and 5 m more)
      const p = poseAt(wi, t); let j = 0, bd = Infinity; cand.wIn.forEach((q, n) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; j = n; } });
      cand.wIn = cand.wIn.slice(j + 2); cut = true; break;
    }
    for (let t = wo.sGate + 20, T = wayLen(wo); t <= T; t += 1) if (bad(poseAt(wo, t))) {
      const p = poseAt(wo, t); let j = 0, bd = Infinity; cand.wOut.forEach((q, n) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; j = n; } });
      cand.wOut = cand.wOut.slice(0, Math.max(1, j - 1)); cut = true; break;
    }
    if ((cand.wIn.length - 1) * STEP < 50 || (cand.wOut.length - 1) * STEP < 50) return null;
    if (!cut) break;
  }
  const L = lotOf(row(), sites);
  cand.S = cand.S.filter((s, k) => { const st = L.stalls[k]; for (const w of [wayIn(L, st), wayOut(L, st)]) for (let t = 0, T = wayLen(w); t <= T; t += 1) if (bad(poseAt(w, t))) return false; return true; });
  return cand.S.length >= MIN_STALLS ? cand : null;
}

function lotGate(P, cls) {
  // the outline's longest edge direction (lx0, lz0)
  let lx0 = 1, lz0 = 0; for (let i = 0, bl = 0; i < P.length; i++) { const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length], l = Math.hypot(bx - ax, bz - az); if (l > bl) { bl = l; lx0 = (bx - ax) / l; lz0 = (bz - az) / l; } }
  const F = P.flat(), xs = P.map(p => p[0]), zs = P.map(p => p[1]), { B, R } = around(Math.min(...xs) - 150, Math.min(...zs) - 150, Math.max(...xs) + 150, Math.max(...zs) + 150);
  const pk = parkedNear((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 160);
  const nearPk = (x, z, d) => pk.some(([a, b]) => Math.hypot(a - x, b - z) < d);
  const okPt = (x, z, m) => inPoly(x, z, F) && !inBld(x, z, B, m) && !nearPk(x, z, 3);
  let best = null; const why = {}, no = k => { why[k] = (why[k] || 0) + 1; };
  for (let i = 0; i < P.length; i++) {
    const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length], L = Math.hypot(bx - ax, bz - az);
    for (let s = 1; s < L - 1; s += 2) {
      const qx = ax + (bx - ax) * s / L, qz = az + (bz - az) * s / L;
      // nearest road
      let g = null, gd = Infinity, gk = 0;
      for (const r of R) { const dx = r.bx - r.ax, dz = r.bz - r.az, l2 = dx * dx + dz * dz || 1, k = Math.max(0, Math.min(1, ((qx - r.ax) * dx + (qz - r.az) * dz) / l2)), d = Math.hypot(r.ax + dx * k - qx, r.az + dz * k - qz); if (d < gd) { gd = d; g = r; gk = k; } }
      // (a projection on a segment end is fine: road lines are cut into short segments; the lane traces check the road goes on)
      if (!g || gd - g.hw > GAP_MAX || gd - g.hw < -0.5) { no('road'); continue; }
      const l = Math.hypot(g.bx - g.ax, g.bz - g.az); let tx = (g.bx - g.ax) / l, tz = (g.bz - g.az) / l;
      const rx = g.ax + (g.bx - g.ax) * gk, rz = g.az + (g.bz - g.az) * gk;
      // the lot on the right of the heading t: right = (-tz, tx)
      if ((qx - rx) * -tz + (qz - rz) * tx < 0) { tx = -tx; tz = -tz; }
      // the gate: on the outline (at least 0.5 m off the carriageway); the aisle heads into the lot, square to the road or turned by ROT
      const nx = -tz, nz = tx, g0x = rx + nx * Math.max(gd, g.hw + 0.5), g0z = rz + nz * Math.max(gd, g.hw + 0.5);
      // the turns that line the aisle up with the outline's longest edge (along or across it), within 46 degrees of the road normal
      const ea = Math.atan2(lx0, lz0), na = Math.atan2(nx, nz), AL = [];
      for (let k = 0; k < 4; k++) { let d = ea + k * Math.PI / 2 - na; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) <= 0.81) AL.push(Math.round(d * 1e4) / 1e4); }
      for (const rot of [...ROT, ...AL]) {
      const wx = nx * Math.cos(rot) + tx * Math.sin(rot), wz = nz * Math.cos(rot) + tz * Math.sin(rot), lx = -wz, lz = wx;
      // aisle depth: from 2 m in, both aisle edges and the centre inside the lot, off buildings and parked cars
      let D = 0;
      for (let k = 2; k <= AISLE_MAX; k += 1) { const cx = g0x + wx * k, cz = g0z + wz * k; if (![-AISLE_HW, 0, AISLE_HW].every(o => okPt(cx + lx * o, cz + lz * o, o ? 0 : AISLE_HW))) break; D = k; }
      if (D < STALL_0 + 6) { no('aisle'); continue; }
      // the link from the kerb lane to 2 m in: no building, no parked car (every 1 m, centre and 1 m each side)
      const lo = laneOff(g.hw), lnx = rx + nx * lo, lnz = rz + nz * lo, ex = g0x + wx * 2, ez = g0z + wz * 2, ll = Math.hypot(ex - lnx, ez - lnz), ux = (ex - lnx) / ll, uz = (ez - lnz) / ll;
      let bad = false;
      for (let k = 0; k <= ll && !bad; k += 1) for (const o of [-1, 0, 1]) { const x = lnx + ux * k - uz * o, z = lnz + uz * k + ux * o; if (inBld(x, z, B, 0) || nearPk(x, z, 2.6)) { bad = true; break; } }
      if (bad) { no('link'); continue; }
      const S = [];
      for (const sd of [-1, 1]) for (let d = STALL_0; d + 5 <= D; d += STALL_W) {
        const cx = g0x + wx * d + lx * sd * (AISLE_HW + STALL_L / 2), cz = g0z + wz * d + lz * sd * (AISLE_HW + STALL_L / 2);
        const pts = [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => [cx + wx * a * STALL_W * 0.48 + lx * b * STALL_L * 0.5, cz + wz * a * STALL_W * 0.48 + lz * b * STALL_L * 0.5]);
        if (pts.every(([x, z]) => inPoly(x, z, F) && !inBld(x, z, B, 0.5)) && !nearPk(cx, cz, 3)) S.push([cx, cz, Math.atan2(lx * sd, lz * sd)]);
      }
      if (S.length < MIN_STALLS) { no('stalls'); continue; }
      const up = trace(rx, rz, -tx, -tz, g.hw, R, APP), dn = trace(rx, rz, tx, tz, g.hw, R, EXIT);
      if (up.length * STEP < 50 || dn.length * STEP < 50) { no('trace'); continue; }
      // lane points: right of the travel heading (the way in travels +t: its heading at a traced point is minus the trace direction)
      const lane = (pts, sg) => pts.map(([x, z, fx, fz, hw]) => { const hx = fx * sg, hz = fz * sg, o = laneOff(hw); return [x - hz * o, z + hx * o]; });
      const wIn = [...lane(up, -1).reverse(), [lnx, lnz]], wOut = [[lnx, lnz], ...lane(dn, 1)];
      if ([...wIn, ...wOut].some(([x, z]) => inBld(x, z, B, 0))) { no('lane'); continue; }
      const cand = fitWays({ c: g.c, g0: [g0x, g0z], w: [wx, wz], D, S, wIn, wOut }, B, nearPk);
      if (!cand) { no('ways'); continue; }
      cand.score = cand.S.length * 10 - (gd - g.hw) - g.c + (AL.includes(rot) ? ALIGN_BONUS : 0); cand.aligned = AL.includes(rot);
      if (!best || cand.score > best.score) best = cand;
      }
    }
  }
  if (process.env.LOT_DEBUG) console.log('[lot-gates] debug', JSON.stringify(why), best ? best.S.length + ' stalls' : 'none');
  return best;
}

const sites = [], lots = [], used = new Set();
const ST = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/osm-station-lots.json'), 'utf8')), MK = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/osm-market-lots.json'), 'utf8'));
const src = [];
for (const [id, name] of STATIONS) { const i = ST.stations.findIndex(s => s[0] === name), s = ST.stations[i]; src.push([id, 'station', s[1], s[2], ST.lots.filter(l => l[1] === i)]); }
MK.markets.forEach((m, i) => src.push([m[0] + '-market', 'market', m[1], m[2], MK.lots.filter(l => l[1] === i)]));
for (const [id, kind, x, z, L] of src) {
  const si = sites.length; sites.push([id, kind, r1(x), r1(z)]);
  const got = [];
  for (const [way, , , parking, P] of L) {
    if (parking === 'rooftop' || used.has(way)) continue;
    const cx = P.reduce((a, p) => a + p[0], 0) / P.length, cz = P.reduce((a, p) => a + p[1], 0) / P.length, d = Math.hypot(cx - x, cz - z);
    if (d > 550) continue;
    const g = lotGate(P); if (g) got.push({ way, d, g });
  }
  got.sort((a, b) => b.g.S.length / (1 + b.d / 300) - a.g.S.length / (1 + a.d / 300) || a.way - b.way);
  for (const { way, g } of got.slice(0, LOTS_PER)) used.add(way), lots.push([way, si, g.c, g.g0.map(r1), g.w.map(r3), g.D, g.S.map(([a, b, y]) => [r1(a), r1(b), r3(y)]), g.wIn.map(p => p.map(r1)), g.wOut.map(p => p.map(r1))]);
  console.log(`[lot-gates] ${id}: ${L.length} lots, ${got.length} with a gate, kept ${Math.min(LOTS_PER, got.length)} (${got.slice(0, LOTS_PER).map(o => `${o.way} ${o.g.S.length} stalls c${o.g.c} ${Math.round(o.d)} m${o.g.aligned ? ' aligned' : ''}`).join(', ')})`);
}
const out = JSON.stringify({ src: 'OpenStreetMap amenity=parking (ODbL) at the big KTX stations and markets; gate, aisle, stalls and lanes estimated (scripts/bake-lot-gates.mjs)', sites, lots }) + '\n';
if (process.argv.includes('--check')) { const ok = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === out; console.log(`[lot-gates] --check: ${ok ? 'same' : 'MISMATCH'}`); process.exit(ok ? 0 : 1); }
fs.writeFileSync(OUT, out);
console.log(`[lot-gates] ${sites.length} sites, ${lots.length} lots, ${lots.reduce((s, l) => s + l[6].length, 0)} stalls -> ${path.relative(ROOT, OUT)} ${out.length} B`);
