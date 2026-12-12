#!/usr/bin/env node
/**
 * realign-alley-centerlines.mjs, move alley (class 4) centrelines to the middle of the gap between buildings (data step on chunk roads).
 *
 * Problem (user 2026-12-12, "길가 건물이 도로 위"): after setback-road-buildings about 3,000 buildings still had walls inside
 *   a lane, 92 % of them on class 4 alleys, reaching on average 40 % of the road width toward the centreline. Buildings on
 *   only one side of the road: the OSM alley line sits off the real gap between the Overture footprints, the width is fine.
 * Rule, per ground (not bridge) class 4 road with a wall inside its ribbon (wall closer than w/2 - TOL to the centreline):
 *   1. Measure free space left/right (rays across the road every 1 m, up to 10 m, against chunk building walls).
 *   2. Width: where the two sides together are narrower than w somewhere (away from the road ends), w becomes that
 *      narrowest gap (not below MINW). Real alleys are this narrow; class 4 default widths 5.2/7.2 m are estimates.
 *   3. Shift: per vertex offset along the vertex normal (long segments split every SEG m), interpolated linearly, solved so that
 *      every sample has wall distance >= w/2 on both sides where possible. Road ends and vertices shared with another road stay
 *      put; offset at most MAXS, slope at most SLOPE (no zigzag).
 *   4. Other roads whose end touches this road's interior move with it (stays connected).
 *   5. Kept only if the result has fewer samples with walls in the lane and the centreline enters no building.
 * Writes: chunk files, arch-inst SHA headers, arch-map chunkSha256, manifest bytes. Idempotent (a fixed road has no wall in its lane).
 * Afterwards: setback-road-buildings passes, close-road-gaps, build-playgrounds, levee/grade steps, regen-bldg-derived, audits.
 * Usage: node scripts/realign-alley-centerlines.mjs [--check] [--dry-run] [--near=lat,lon,r] [--list]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { encodeChunk, decodeChunk, decodeTerrainTile, RFLAG_BRIDGE } from '../src/chunk-format.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CH = path.join(ROOT, 'public/chunks'), MAN = path.join(CH, 'manifest.json');
const INST_DIR = path.join(ROOT, 'public/data/arch-inst'), ARCH_MAP = path.join(ROOT, 'public/data/arch-map/index.json');
const argv = process.argv.slice(2), CHECK = argv.includes('--check'), DRY = CHECK || argv.includes('--dry-run');
const NEAR = argv.find(a => a.startsWith('--near='))?.slice(7).split(',').map(Number);
const TOL = .3, MINW = 3, MAXS = 3, SEG = 8, SLOPE = .45, R = 10, END_KEEP = 4, JOIN = .5;
const manifest = JSON.parse(fs.readFileSync(MAN, 'utf8')), O = manifest.origin;
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const H = Math.hypot, r1 = v => Math.round(v * 10) / 10;

const chunks = [];
for (const ck of Object.keys(manifest.chunks)) {
  const f = `c_${ck.replace(',', '_')}.bin`, p = path.join(CH, f);
  if (fs.existsSync(p)) chunks.push({ ck, f, dec: decodeChunk(ab(fs.readFileSync(p))) });
}
let nearXZ = null;
if (NEAR) nearXZ = [(NEAR[1] - O.lon) * O.kx, -(NEAR[0] - O.lat) * O.kz, NEAR[2] || 300];

// 건물 벽 격자, 다각형 격자
const G = 20, gk = (i, j) => i * 100003 + j, put = (m, i, j, v) => { const k = gk(i, j); let a = m.get(k); if (!a) m.set(k, a = []); a.push(v); };
const walls = new Map(), polys = new Map();
for (const c of chunks) for (const b of c.dec.buildings) {
  const P = b.pts; if (P.every((v, i) => v === P[i & 1])) continue;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    const s = [P[j], P[j + 1], P[i], P[i + 1]];
    for (let x = Math.floor(Math.min(s[0], s[2]) / G); x <= Math.floor(Math.max(s[0], s[2]) / G); x++)
      for (let z = Math.floor(Math.min(s[1], s[3]) / G); z <= Math.floor(Math.max(s[1], s[3]) / G); z++) put(walls, x, z, s);
    x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); z0 = Math.min(z0, P[i + 1]); z1 = Math.max(z1, P[i + 1]);
  }
  const e = { P, x0, z0, x1, z1 };
  for (let x = Math.floor(x0 / G); x <= Math.floor(x1 / G); x++) for (let z = Math.floor(z0 / G); z <= Math.floor(z1 / G); z++) put(polys, x, z, e);
}
const ray = (px, pz, dx, dz) => {
  let best = R; const seen = new Set();
  for (let x = Math.floor((px - R) / G); x <= Math.floor((px + R) / G); x++) for (let z = Math.floor((pz - R) / G); z <= Math.floor((pz + R) / G); z++)
    for (const s of walls.get(gk(x, z)) || []) {
      if (seen.has(s)) continue; seen.add(s);
      const ex = s[2] - s[0], ez = s[3] - s[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue;
      const t = ((s[0] - px) * ez - (s[1] - pz) * ex) / den, u = ((s[0] - px) * dz - (s[1] - pz) * dx) / den;
      if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
    }
  return best;
};
const pip = (x, z, P) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { const xi = P[i], zi = P[i + 1], xj = P[j], zj = P[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-9) + xi) c = !c; } return c; };
// 선분이 건물 벽을 가로지르거나 건물 안에서 시작하는가 (audit-conflicts 3의 1.5 m 표본보다 엄격)
const segHits = (ax, az, bx, bz) => {
  if (inBld(ax, az) || inBld(bx, bz)) return true;
  const dx = bx - ax, dz = bz - az, seen = new Set();
  for (let x = Math.floor(Math.min(ax, bx) / G); x <= Math.floor(Math.max(ax, bx) / G); x++) for (let z = Math.floor(Math.min(az, bz) / G); z <= Math.floor(Math.max(az, bz) / G); z++)
    for (const s of walls.get(gk(x, z)) || []) {
      if (seen.has(s)) continue; seen.add(s);
      const ex = s[2] - s[0], ez = s[3] - s[1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-12) continue;
      const t = ((s[0] - ax) * ez - (s[1] - az) * ex) / den, u = ((s[0] - ax) * dz - (s[1] - az) * dx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
    }
  return false;
};
const inBld = (x, z) => (polys.get(gk(Math.floor(x / G), Math.floor(z / G))) || []).some(e => x >= e.x0 && x <= e.x1 && z >= e.z0 && z <= e.z1 && pip(x, z, e.P));

// 지형: 옮긴 길이 계단 지형(학교 운동장 평탄화, 축대)이나 물에 올라가면 도로가 땅에 묻히므로 버린다
const tiles = new Map(), tileOf = (x, z) => {
  const tx = Math.floor(x / 1000), tz = Math.floor(z / 1000), k = tx + ',' + tz;
  if (!tiles.has(k)) { const p = path.join(CH, `height_${tx}_${tz}.bin`); tiles.set(k, fs.existsSync(p) ? decodeTerrainTile(ab(fs.readFileSync(p))) : null); }
  return tiles.get(k);
};
const hAt = (x, z) => {
  const t = tileOf(x, z); if (!t) return 0;
  const fx = (x - t.x0) / t.cell, fz = (z - t.z0) / t.cell, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, H0 = t.heights, n = t.n;
  return (H0[j * n + i] * (1 - u) + H0[j * n + i + 1] * u) * (1 - v) + (H0[(j + 1) * n + i] * (1 - u) + H0[(j + 1) * n + i + 1] * u) * v;
};
const wetAt = (x, z) => { const t = tileOf(x, z); return t ? t.cover[Math.round((z - t.z0) / t.cell) * t.n + Math.round((x - t.x0) / t.cell)] === 3 : false; };
// 표본마다 차로 폭 안 지형 높이 차(가운데, 양 끝)의 최댓값
const crossStep = (S, hw) => S.reduce((m, s) => { const a = hAt(s.x, s.z), b = hAt(s.x + s.nx * hw, s.z + s.nz * hw), c = hAt(s.x - s.nx * hw, s.z - s.nz * hw); return Math.max(m, Math.max(a, b, c) - Math.min(a, b, c)); }, 0);
const STEP_ADD = .4;
// 도로 꼭짓점 색인 (공유 꼭짓점, 다른 도로 끝이 닿는 곳)
const allRoads = [];
for (const c of chunks) for (const r of c.dec.roads) allRoads.push({ r, c });
const vtx = new Map(), segs = new Map(), vk = (x, z) => Math.round(x * 2) + ':' + Math.round(z * 2);
for (const [ri, { r }] of allRoads.entries()) {
  const P = r.pts;
  for (let k = 0; k < P.length; k += 2) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const q = vk(P[k] + dx * .5, P[k + 1] + dz * .5); let a = vtx.get(q); if (!a) vtx.set(q, a = new Set()); a.add(ri); }
  for (let k = 0; k + 3 < P.length; k += 2) {
    const s = { ri, ax: P[k], az: P[k + 1], bx: P[k + 2], bz: P[k + 3] };
    for (let x = Math.floor((Math.min(s.ax, s.bx) - 1) / G); x <= Math.floor((Math.max(s.ax, s.bx) + 1) / G); x++)
      for (let z = Math.floor((Math.min(s.az, s.bz) - 1) / G); z <= Math.floor((Math.max(s.az, s.bz) + 1) / G); z++) put(segs, x, z, s);
  }
}
const segD = (x, z, s) => { const dx = s.bx - s.ax, dz = s.bz - s.az, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L)) : 0; return H(x - s.ax - t * dx, z - s.az - t * dz); };
// 이 꼭짓점이 다른 도로와 맞닿는가 (다른 도로 꼭짓점이나 선분 위)
const shared = (x, z, ri) => [...(vtx.get(vk(x, z)) || [])].some(o => o !== ri) ||
  (segs.get(gk(Math.floor(x / G), Math.floor(z / G))) || []).some(s => s.ri !== ri && segD(x, z, s) < JOIN);

// 표본 만들기: 선분마다 1 m, 각 표본의 (꼭짓점 a, b, t), 법선
function samples(V) {
  const S = [];
  for (let i = 0; i + 1 < V.length; i++) {
    const [ax, az] = V[i], [bx, bz] = V[i + 1], L = H(bx - ax, bz - az); if (L < .01) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L, n = Math.max(1, Math.round(L));
    for (let q = 0; q <= n; q++) { if (q === n && i + 2 < V.length) continue; const t = q / n; S.push({ i, t, x: ax + (bx - ax) * t, z: az + (bz - az) * t, nx: -uz, nz: ux }); }
  }
  return S;
}
const measure = S => { for (const s of S) { s.dl = ray(s.x, s.z, s.nx, s.nz); s.dr = ray(s.x, s.z, -s.nx, -s.nz); } return S; };
const badCount = (S, hw) => S.filter(s => s.dl < hw - TOL || s.dr < hw - TOL).length;

const stat = { terrain: 0, cand: 0, moved: 0, narrowed: 0, worse: 0, intoBld: 0, fixedAll: 0, badBefore: 0, badAfter: 0, ends: 0 };
const changes = [];
for (const [ri, { r, c }] of allRoads.entries()) {
  if (r.c !== 4 || r.flags & RFLAG_BRIDGE) continue;
  const P = r.pts;
  if (nearXZ && !P.some((v, i) => !(i & 1) && H(v - nearXZ[0], P[i + 1] - nearXZ[1]) < nearXZ[2])) continue;
  let V = []; for (let k = 0; k < P.length; k += 2) V.push([P[k], P[k + 1]]);
  const hw0 = r.w / 2, S0 = measure(samples(V)), b0 = badCount(S0, hw0);
  if (!b0) continue;
  stat.cand++;
  if (CHECK) continue;
  // 폭: 끝에서 END_KEEP m 밖의 가장 좁은 틈
  let along = 0, minSum = Infinity; const Ltot = V.slice(1).reduce((a, p, i) => a + H(p[0] - V[i][0], p[1] - V[i][1]), 0);
  for (let i = 0, k = 0; i < S0.length; i++) {
    const s = S0[i]; along = V.slice(1, s.i + 1).reduce((a, p, j) => a + H(p[0] - V[j][0], p[1] - V[j][1]), 0) + s.t * H(V[s.i + 1][0] - V[s.i][0], V[s.i + 1][1] - V[s.i][1]);
    if (along > END_KEEP && along < Ltot - END_KEEP) minSum = Math.min(minSum, s.dl + s.dr);
  }
  let w = r.w; if (minSum < w) w = Math.max(MINW, Math.floor((minSum - .1) * 10) / 10);
  const hw = w / 2;
  // 긴 선분 나누기
  const fixedV = [];
  const V2 = [];
  for (let i = 0; i < V.length; i++) {
    const f = i === 0 || i === V.length - 1 || shared(V[i][0], V[i][1], ri);
    V2.push(V[i]); fixedV.push(f);
    if (i + 1 < V.length) { const [ax, az] = V[i], [bx, bz] = V[i + 1], L = H(bx - ax, bz - az), n = Math.ceil(L / SEG); for (let q = 1; q < n; q++) { V2.push([ax + (bx - ax) * q / n, az + (bz - az) * q / n]); fixedV.push(false); } }
  }
  V = V2;
  const S = measure(samples(V)), n = V.length, o = new Float64Array(n);
  // 꼭짓점 법선
  const vn = V.map((p, i) => { let nx = 0, nz = 0; for (const [a, b] of [[i - 1, i], [i, i + 1]]) { if (a < 0 || b >= n) continue; const dx = V[b][0] - V[a][0], dz = V[b][1] - V[a][1], L = H(dx, dz) || 1; nx += -dz / L; nz += dx / L; } const L = H(nx, nz) || 1; return [nx / L, nz / L]; });
  for (const s of S) { s.lo = hw - s.dr; s.hi = s.dl - hw; if (s.lo > s.hi) s.lo = s.hi = (s.dl - s.dr) / 2; }
  for (let it = 0; it < 300; it++) {
    let mx = 0;
    for (const s of S) {
      const a = s.i, b = s.i + 1, cur = o[a] * (1 - s.t) + o[b] * s.t;
      const need = cur < s.lo ? s.lo - cur : cur > s.hi ? s.hi - cur : 0; if (!need) continue;
      const wa = fixedV[a] ? 0 : 1 - s.t, wb = fixedV[b] ? 0 : s.t, ww = wa * wa + wb * wb; if (!ww) continue;
      o[a] += need * wa / ww * .5; o[b] += need * wb / ww * .5; mx = Math.max(mx, Math.abs(need));
    }
    for (let i = 0; i < n; i++) { if (fixedV[i]) o[i] = 0; o[i] = Math.max(-MAXS, Math.min(MAXS, o[i])); }
    for (let i = 0; i + 1 < n; i++) { const L = H(V[i + 1][0] - V[i][0], V[i + 1][1] - V[i][1]), lim = SLOPE * L, d = o[i + 1] - o[i]; if (Math.abs(d) > lim) { const ex = (Math.abs(d) - lim) * Math.sign(d); if (fixedV[i]) o[i + 1] -= ex; else if (fixedV[i + 1]) o[i] += ex; else { o[i + 1] -= ex / 2; o[i] += ex / 2; } } }
    for (let i = 0; i < n; i++) if (fixedV[i]) o[i] = 0;
    if (mx < .02) break;
  }
  const NV = V.map((p, i) => [r1(p[0] + vn[i][0] * o[i]), r1(p[1] + vn[i][1] * o[i])]);
  // 같은 점이 남은 꼭짓점 정리 (0.1 m 양자화로 겹친 것)
  const NV2 = NV.filter((p, i) => !i || H(p[0] - NV[i - 1][0], p[1] - NV[i - 1][1]) > .05);
  const S1 = measure(samples(NV2)), b1 = badCount(S1, hw);
  if (NV2.some((p, i) => i && segHits(NV2[i - 1][0], NV2[i - 1][1], p[0], p[1]))) { stat.intoBld++; continue; }
  if (S1.some(s => wetAt(s.x, s.z)) || crossStep(S1, hw) > Math.max(1, crossStep(S0, hw0) + STEP_ADD)) { stat.terrain++; continue; }
  if (b1 >= b0 && w === r.w) { stat.worse++; continue; }
  if (b1 > b0) { stat.worse++; continue; }
  stat.badBefore += b0; stat.badAfter += b1; if (!b1) stat.fixedAll++;
  const mv = o.some(v => Math.abs(v) > .05); if (mv) stat.moved++; if (w !== r.w) stat.narrowed++;
  changes.push({ ri, r, c, V, o, vn, NV: NV2, w, w0: r.w, b0, b1 });
}
// 적용: 이 도로 안쪽에 끝이 닿은 다른 도로의 끝도 함께 옮긴다
const moveEnd = [];
for (const ch of changes) {
  const { V, o, vn, ri } = ch;
  for (let i = 0; i + 1 < V.length; i++) {
    const s = { ax: V[i][0], az: V[i][1], bx: V[i + 1][0], bz: V[i + 1][1] };
    for (const t of segs.get(gk(Math.floor((s.ax + s.bx) / 2 / G), Math.floor((s.az + s.bz) / 2 / G))) || []) {
      if (t.ri === ri) continue;
      const tr = allRoads[t.ri].r, Q = tr.pts;
      for (const e of [0, Q.length - 2]) {
        const x = Q[e], z = Q[e + 1]; if (segD(x, z, s) >= JOIN) continue;
        const dx = s.bx - s.ax, dz = s.bz - s.az, L = dx * dx + dz * dz, u = L ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L)) : 0;
        const off = o[i] * (1 - u) + o[i + 1] * u, nx = vn[i][0] * (1 - u) + vn[i + 1][0] * u, nz = vn[i][1] * (1 - u) + vn[i + 1][1] * u;
        if (Math.abs(off) <= .05) continue;
        const nx2 = r1(x + nx * off), nz2 = r1(z + nz * off), q = e ? e - 2 : 2;
        if (!segHits(Q[q], Q[q + 1], nx2, nz2)) moveEnd.push({ tri: t.ri, e, x: nx2, z: nz2 });
      }
    }
  }
}
const dirty = new Set();
for (const ch of changes) { ch.r.pts = ch.NV.flat(); ch.r.w = ch.w; dirty.add(ch.c); }
const seenEnd = new Set();
for (const m of moveEnd) { const k = m.tri + ':' + m.e; if (seenEnd.has(k)) continue; seenEnd.add(k); const { r, c } = allRoads[m.tri]; r.pts[m.e] = m.x; r.pts[m.e + 1] = m.z; dirty.add(c); stat.ends++; }
console.log(`[realign-alley-centerlines] ${stat.cand} alleys with walls in the lane; changed ${changes.length} (moved ${stat.moved}, narrowed ${stat.narrowed}, all clear ${stat.fixedAll}); samples in lane ${stat.badBefore} -> ${stat.badAfter}; skipped: ${stat.intoBld} would enter a building, ${stat.terrain} onto a terrain step or water, ${stat.worse} no better; ${stat.ends} attached road ends moved; ${dirty.size} chunks`);
if (argv.includes('--list')) for (const ch of changes.slice(0, 30)) console.log(JSON.stringify({ lat: +(O.lat - ch.V[0][1] / O.kz).toFixed(5), lon: +(O.lon + ch.V[0][0] / O.kx).toFixed(5), w0: ch.w0, w: ch.w, maxO: +Math.max(...ch.o.map(Math.abs)).toFixed(2), b0: ch.b0, b1: ch.b1 }));
if (CHECK) { console.log(`[realign-alley-centerlines] --check: ${stat.cand} alleys with walls in the lane (informational)`); process.exit(0); }
if (DRY || !dirty.size) process.exit(0);
const archMap = JSON.parse(fs.readFileSync(ARCH_MAP, 'utf8'));
for (const ch of dirty) {
  const raw = Buffer.from(encodeChunk(ch.dec.tx, ch.dec.tz, ch.dec.buildings, ch.dec.roads));
  fs.writeFileSync(path.join(CH, ch.f), raw);
  const dg = createHash('sha256').update(raw).digest();
  const inst = path.join(INST_DIR, `${ch.dec.tx}_${ch.dec.tz}.bin`);
  if (fs.existsSync(inst)) { const ib = fs.readFileSync(inst); dg.copy(ib, 16, 0, 32); fs.writeFileSync(inst, ib); }
  if (archMap.chunks[ch.f]) archMap.chunks[ch.f].chunkSha256 = dg.toString('hex');
  manifest.chunks[ch.ck] = { ...manifest.chunks[ch.ck], bytes: raw.byteLength };
}
fs.writeFileSync(ARCH_MAP, JSON.stringify(archMap));
fs.writeFileSync(MAN, JSON.stringify(manifest));
