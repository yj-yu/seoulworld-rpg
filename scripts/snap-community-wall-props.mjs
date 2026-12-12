#!/usr/bin/env node
// snap-community-wall-props.mjs: wall-mounted community props (public/data/seoul-community-props.json) whose wall contact point
// ended up inside a building after a footprint edit move out with their wall (data step, runtime JS 0 B).
//
// Why: scripts/setback-road-buildings.mjs (5bf3eaa2a) pushes roadside footprints up to 3 m away from the road and moves the shop
//   signs on a moved wall, but not the promoted wall props of seoul-community-props.json. At (878.2, 125.6) a B9 bus terminal sign
//   on the east wall of building 25 of chunk 1,0 ended up 0.31 m inside the wall when the building moved 0.4 m east
//   (tests/promote-local-assets.mjs: building intrusions=6).
// Rule (deterministic, idempotent): for every entry of a wall-mounted key (WALL below: mode and backZ, flipZ as the promoted
//   asset specs give them in tests/promote-local-assets.mjs), contact = anchor - backZ * d * (sin yaw, cos yaw) with d = -1 when
//   flipZ, else 1. If the contact is inside a building footprint, the anchor moves along d * (sin yaw, cos yaw) (out of the wall,
//   the way the prop faces) until the contact is GAP m outside that footprint (first exit along the ray). Nothing else changes;
//   an entry whose contact is outside every footprint is left as it is, so a second run changes nothing.
//   The setback also moves footprints away from a wall prop (a B0 broom 0.09 m off the moved east wall at (868.3, 59.8)):
//   a contact outside every footprint but more than FLOAT m from every footprint edge moves back against the facing direction
//   to the first footprint edge that ray meets (at most MAXMOVE m), ending GAP m outside it. Both moves leave the contact GAP m
//   from a wall, so a second run changes nothing.
//   Entries are written back with the precision of their lat, lon (7 decimals).
// Usage: node scripts/snap-community-wall-props.mjs [--check]   (after setback-road-buildings or any rebuild of chunk buildings)
import fs from 'node:fs';
import path from 'node:path';
import { decodeChunk } from '../src/chunk-decode.js';

const ROOT = path.resolve(import.meta.dirname, '..'), FILE = path.join(ROOT, 'public/data/seoul-community-props.json');
const CHECK = process.argv.includes('--check'), GAP = 0.01, MAXMOVE = 3.5, FLOAT = 0.04;
// key: [backZ, flipZ] of the wall-mounted ('wall', 'wall-ground', 'corner') promoted assets
const WALL = {
  a: [0, 0], h: [0, 0], x: [0.185, 0], i: [0, 0], m: [0.125, 0], F: [0, 0], S: [0, 0], K: [0, 0], H: [0, 0], R: [0, 0], G: [0, 0],
  E: [0.06, 0], A: [0, 1], Z: [0, 0], V: [0.10, 0], X: [0, 0], E6: [0, 0], W6: [0, 0], D6: [0, 0], H7: [0, 0], C7: [0, 0],
  T8: [0.065, 0], G8: [0, 0], S8: [0, 0], M8: [0.225, 0], B9: [0.075, 0], Q0: [0.325, 0], B0: [0.045, 0], D0: [0.175, 0],
  N1: [0.058, 0], H1: [0, 0], S2: [0, 0],
};
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chunks/manifest.json'), 'utf8'));
const { lat: LAT, lon: LON, kx, kz } = man.origin;
const toX = lo => (lo - LON) * kx, toZ = la => (LAT - la) * kz, toLon = x => LON + x / kx, toLat = z => LAT - z / kz;
const r7 = v => Math.round(v * 1e7) / 1e7;
const cache = new Map();
const chunk = (cx, cz) => {
  const k = cx + ',' + cz; if (cache.has(k)) return cache.get(k);
  const m = man.chunks[k], f = m && path.join(ROOT, 'public/chunks', m.file);
  let d = null; if (f && fs.existsSync(f)) { const b = fs.readFileSync(f); d = decodeChunk(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
  cache.set(k, d); return d;
};
const pip = (x, z, P) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) if ((P[i + 1] > z) !== (P[j + 1] > z) && x < (P[j] - P[i]) * (z - P[i + 1]) / (P[j + 1] - P[i + 1]) + P[i]) c = !c; return c; };
const around = (x, z) => { const out = []; for (let cx = Math.floor((x - 40) / 500); cx <= Math.floor((x + 40) / 500); cx++) for (let cz = Math.floor((z - 40) / 500); cz <= Math.floor((z + 40) / 500); cz++) { const d = chunk(cx, cz); if (d) out.push(...d.buildings); } return out; };
// distance along the ray (x, z) + t (ux, uz) to the first crossing of P's boundary
const exitT = (x, z, ux, uz, P) => {
  let best = Infinity;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    const ax = P[j], az = P[j + 1], ex = P[i] - ax, ez = P[i + 1] - az, den = ux * ez - uz * ex; if (Math.abs(den) < 1e-12) continue;
    const t = ((ax - x) * ez - (az - z) * ex) / den, s = ((ax - x) * uz - (az - z) * ux) / den;
    if (t > 0 && s >= 0 && s <= 1) best = Math.min(best, t);
  }
  return best;
};
const seg = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz; let t = l ? ((px - ax) * dx + (pz - az) * dz) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - ax - t * dx, pz - az - t * dz); };
const edgeDist = (x, z, P) => { let m = Infinity; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) m = Math.min(m, seg(x, z, P[j], P[j + 1], P[i], P[i + 1])); return m; };
const J = JSON.parse(fs.readFileSync(FILE, 'utf8'));
let checked = 0; const moved = [];
for (const site of J) for (const [key, [backZ, flip]] of Object.entries(WALL)) for (const e of site[key] || []) {
  checked++;
  const d = flip ? -1 : 1, ux = d * Math.sin(e[2]), uz = d * Math.cos(e[2]);
  let x = toX(e[1]), z = toZ(e[0]), cx = x - backZ * ux, cz = z - backZ * uz, total = 0;
  // a contact can sit in two overlapping footprints: step out of each in turn
  for (let k = 0; k < 4; k++) {
    const b = around(cx, cz).find(q => pip(cx, cz, q.pts)); if (!b) break;
    const t = exitT(cx, cz, ux, uz, b.pts) + GAP; if (!(t < MAXMOVE)) { total = Infinity; break; }
    x += ux * t; z += uz * t; cx += ux * t; cz += uz * t; total += t;
  }
  if (!total) {
    // floating: no footprint within FLOAT m of the contact; step back onto the nearest wall behind it
    const bs = around(cx, cz);
    if (bs.length && bs.every(q => edgeDist(cx, cz, q.pts) > FLOAT)) {
      const t = Math.min(...bs.map(q => exitT(cx, cz, -ux, -uz, q.pts)));
      if (t < MAXMOVE) { const m = t - GAP; x -= ux * m; z -= uz * m; total = -m; }
    }
  }
  if (!total || total === Infinity) { if (total === Infinity) console.warn(`[snap-wall-props] ${site.id} ${key} ${e[0]},${e[1]}: inside a building deeper than ${MAXMOVE} m, left`); continue; }
  const n = [r7(toLat(z)), r7(toLon(x))];
  moved.push(`${site.id} ${key} ${toX(e[1]).toFixed(2)},${toZ(e[0]).toFixed(2)} ${total > 0 ? '+' : ''}${total.toFixed(2)} m`);
  e[0] = n[0]; e[1] = n[1];
}
console.log(`[snap-wall-props] ${checked} wall-mounted entries, ${moved.length} moved onto their wall${moved.length ? ': ' + moved.join('; ') : ''}`);
if (CHECK) { if (moved.length) { console.error('[snap-wall-props] --check: run node scripts/snap-community-wall-props.mjs'); process.exit(1); } }
else if (moved.length) fs.writeFileSync(FILE, JSON.stringify(J));
