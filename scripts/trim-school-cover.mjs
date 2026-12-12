#!/usr/bin/env node
/**
 * trim-school-cover.mjs, Trim the terrain cover-4 (school masato) blotch to the school-yard plate rectangle (data step, runtime JS 0 B).
 *   gpu-a school1 ①: the cover-4 dirt (fix-dem-roads 2a-school, flood fill on the 10 m grid) spreads 10 m+ beyond the plate as a blurry blotch.
 * Rule: for each plate in chunks/bake.json (slot school-yard; the plate rectangle itself, cell-based rows included).
 *     A cell-based row's size comes from the cover cells, so a trim changes the row, which changes the plate. The script repeats trim → build-playgrounds → bake until it reaches a fixed point (see the end).
 *     Starting from the cover-4 tile vertices inside the plate rectangle, flood-fill the connected cover-4 component (4-neighbour, 10 m).
 *     Vertices of that component farther than 5 m outside the rectangle (box distance, local axes) become cover 0 (urban).
 *     Inside + 5 m stays 4, so the vertex-colour blend ends under the plate's curb.
 *   Components without a plate are left as they are (their blotch is the only yard visual). The overview (80~100 m, fallback outside tiles) is unchanged.
 *   Cover 0 and 4 both have tree probability 0 in the worker, and buildings and roads don't read cover, so only ground colour and the minimap change.
 *   Deterministic. After the loop reaches its fixed point, a second run changes nothing (--check exit 0).
 * Order: fix-dem-roads → build-playgrounds → flatten-school-yards → build-playgrounds → bake-school-yard → this → build-playgrounds --check → bake-school-yard --check.
 *   This script runs build-playgrounds and bake-school-yard itself while converging, so the final --checks of both pass.
 * Usage: node scripts/trim-school-cover.mjs [--check]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { decodeTerrainTile, encodeTerrainTile, terrainTileCoords } from '../src/chunk-format.js';

const ROOT = path.resolve(import.meta.dirname, '..'), PUB = path.join(ROOT, 'public'), CHECK = process.argv.includes('--check');
const man = JSON.parse(fs.readFileSync(path.join(PUB, 'chunks/manifest.json'), 'utf8'));
const FILES = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/rooftop-props-meta.json'), 'utf8')).files, SLOT = FILES.indexOf('school-yard'), SLOT_T = FILES.indexOf('school-yard-turf');
// Plate rectangles straight from chunks/bake.json (A50; formerly manifest.bake) (centre x, z; yaw = −t; half-sizes 42,sx, 24,sz), including cell-based rows.
//   The rest of the script treats [x, z, t, L, g] with half-length L + 3 and half-width |g| + 3, so L = 42,sx − 3 and |g| = 24,sz − 3.
const BAKE = path.join(PUB, 'chunks/bake.json'), rows = (fs.existsSync(BAKE) ? JSON.parse(fs.readFileSync(BAKE, 'utf8')) : []).filter(r => r[0] === SLOT || r[0] === SLOT_T).sort((a, b) => a[1] - b[1] || a[3] - b[3]).map(([, x, , z, yaw, sx = 1, , sz = 1]) => [x, z, -yaw, 42 * sx - 3, 24 * sz - 3]);

const buf = p => { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const TL = new Map(), tfile = (tx, tz) => path.join(PUB, man.terrain.template.replace('{tx}', tx).replace('{tz}', tz));
const tile = k => { if (!TL.has(k)) { const [tx, tz] = k.split(',').map(Number), f = tfile(tx, tz); TL.set(k, fs.existsSync(f) ? { tx, tz, f, d: decodeTerrainTile(buf(f)), ch: 0 } : null); } return TL.get(k); };
// world vertex (10 m grid, as the tiles store it): all tiles that hold it (own + halo copies)
const cell = man.terrain.cell || 10, holders = (gx, gz) => {
  const x = gx * cell, z = gz * cell, out = [], [tx, tz] = terrainTileCoords(x, z);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const t = tile((tx + a) + ',' + (tz + b)); if (!t) continue;
    const i = Math.round((x - t.d.x0) / t.d.cell), j = Math.round((z - t.d.z0) / t.d.cell);
    if (i >= 0 && j >= 0 && i < t.d.n && j < t.d.n && Math.abs(t.d.x0 + i * t.d.cell - x) < 1e-3 && Math.abs(t.d.z0 + j * t.d.cell - z) < 1e-3) out.push([t, j * t.d.n + i]);
  }
  return out;
};
const coverOf = (gx, gz) => { const h = holders(gx, gz); return h.length ? h[0][0].d.cover[h[0][1]] : -1; };
let comps = 0, trimmed = 0;
const done = new Set();
for (const [x, z, t, L, g] of rows) {
  const ux = Math.cos(t), uz = Math.sin(t), P = L + 3, Q = Math.abs(g) + 3;
  const out = (gx, gz) => { const dx = gx * cell - x, dz = gz * cell - z, p = Math.abs(dx * ux + dz * uz) - P, q = Math.abs(dz * ux - dx * uz) - Q; return Math.hypot(Math.max(p, 0), Math.max(q, 0)); };
  const R = Math.ceil((Math.hypot(P, Q) + 10) / cell), cx = Math.round(x / cell), cz = Math.round(z / cell), seed = [];
  for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) if (out(cx + a, cz + b) === 0 && coverOf(cx + a, cz + b) === 4) seed.push([cx + a, cz + b]);
  if (!seed.length) continue;
  comps++;
  const V = new Set(seed.map(([a, b]) => a + ',' + b)), Qu = [...seed];
  while (Qu.length) {
    const [a, b] = Qu.pop();
    for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (a + da) + ',' + (b + db); if (!V.has(k) && Math.abs(a + da - cx) < 400 && coverOf(a + da, b + db) === 4) { V.add(k); Qu.push([a + da, b + db]); } }
  }
  for (const k of V) {
    if (done.has(k)) continue;
    const [a, b] = k.split(',').map(Number);
    if (out(a, b) <= 5) continue;
    // keep it if another plate rectangle (+ 5 m) holds this vertex
    if (rows.some(([x2, z2, t2, L2, g2]) => { const u2 = Math.cos(t2), w2 = Math.sin(t2), dx = a * cell - x2, dz = b * cell - z2; return Math.max(Math.abs(dx * u2 + dz * w2) - L2 - 3, 0) ** 2 + Math.max(Math.abs(dz * u2 - dx * w2) - Math.abs(g2) - 3, 0) ** 2 <= 25; })) continue;
    done.add(k); trimmed++;
    for (const [T, q] of holders(a, b)) { T.d.cover[q] = 0; T.ch++; }
  }
}
const changed = [...TL.values()].filter(t => t && t.ch);
console.log(`[trim-school-cover] plates ${rows.length}, components ${comps}, vertices 4→0 ${trimmed}, tiles ${changed.length}, estimated`);
if (CHECK) process.exit(changed.length ? 1 : 0);
for (const t of changed) fs.writeFileSync(t.f, Buffer.from(encodeTerrainTile({ tx: t.tx, tz: t.tz, cell: t.d.cell, n: t.d.n, halo: t.d.halo, heights: t.d.heights, cover: t.d.cover })));
// Converge: trimming changes cell-based rows (their size comes from the cover cells), and that changes the plates. So rebuild
//   build-playgrounds and bake-school-yard, then trim again until nothing changes (6 rounds on df210683; capped at 12).
if (changed.length) {
  const depth = +(process.env.TRIM_DEPTH || 0), run = f => execFileSync(process.execPath, [path.join(ROOT, 'scripts', f)], { stdio: 'inherit', env: { ...process.env, TRIM_DEPTH: String(depth + 1) } });
  if (depth >= 12) { console.error('[trim-school-cover] no fixpoint after 12 rounds'); process.exit(1); }
  run('build-playgrounds.mjs'); run('bake-school-yard.mjs'); run('trim-school-cover.mjs');
}
