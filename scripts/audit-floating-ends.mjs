#!/usr/bin/env node
// 허공에서 끊기는 고가 감사: 명시 교량 조각(c <= 5)의 끝이 '이어짐'(CONT 비트)으로 표시되어 있는데
// 그 끝 2 m 안에 다른 도로(교량 조각이든 지상 도로든, 이웃 청크 포함)가 닿지 않는 곳을 찾는다.
// 그런 끝은 워커가 상판 높이로 띄우므로 고가가 공중에서 뚝 끊겨 보인다 (염창동 2026-12-12 제보).
//   node scripts/audit-floating-ends.mjs [--near=lat,lon,r] [--json=out.json] [--top=20] [--check=MAX]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeChunk, RFLAG_BRIDGE, RFLAG_EXPLICIT, RFLAG_CONT0, RFLAG_CONT1, RFLAG_LAYER_MASK, RFLAG_LAYER_SHIFT } from '../src/chunk-decode.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), CH = path.join(ROOT, 'public/chunks');
const arg = k => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1];
const manifest = JSON.parse(fs.readFileSync(path.join(CH, 'manifest.json'), 'utf8'));
const O = manifest.origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz], toLL = (x, z) => [+(O.lat - z / O.kz).toFixed(6), +(O.lon + x / O.kx).toFixed(6)];
let keys = Object.keys(manifest.chunks), area = null;
if (arg('near')) {
  const [la, lo, r = 800] = arg('near').split(',').map(Number), [x, z] = toXZ(la, lo);
  area = [x, z, r];
  keys = keys.filter(k => { const [tx, tz] = k.split(',').map(Number); return Math.abs((tx + .5) * 500 - x) < r + 1000 && Math.abs((tz + .5) * 500 - z) < r + 1000; });
}
const ab = f => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const roads = [], seen = new Set();
for (const k of keys) {
  const f = path.join(CH, `c_${k.replace(',', '_')}.bin`);
  if (!fs.existsSync(f)) continue;
  let ch; try { ch = decodeChunk(ab(f)); } catch { continue; }
  for (const r of ch.roads) {
    if (r.pts.length < 4) continue;
    const P = Array.from(r.pts), sig = r.c + ':' + r.w + ':' + P.map(v => Math.round(v * 2)).join(',');
    if (seen.has(sig)) continue;
    seen.add(sig);
    const fl = r.flags;
    roads.push({ c: r.c, w: r.w, fl, P, chunk: k, exp: !!(fl & RFLAG_BRIDGE) && !!(fl & RFLAG_EXPLICIT), tier: (fl & RFLAG_LAYER_MASK) >>> RFLAG_LAYER_SHIFT });
  }
}
const G = new Map(), gk = (i, j) => i * 100003 + j, CELL = 20;
roads.forEach((r, ri) => {
  for (let i = 2; i < r.P.length; i += 2) {
    const ax = r.P[i - 2], az = r.P[i - 1], bx = r.P[i], bz = r.P[i + 1], pad = r.w / 2 + 3;
    for (let gi = Math.floor((Math.min(ax, bx) - pad) / CELL); gi <= Math.floor((Math.max(ax, bx) + pad) / CELL); gi++)
      for (let gj = Math.floor((Math.min(az, bz) - pad) / CELL); gj <= Math.floor((Math.max(az, bz) + pad) / CELL); gj++) {
        const q = gk(gi, gj); (G.get(q) || G.set(q, []).get(q)).push([ri, i]);
      }
  }
});
const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)); return Math.hypot(x - ax - dx * t, z - az - dz * t); };
const out = [];
let ends = 0;
roads.forEach((r, ri) => {
  if (!r.exp || r.c > 5 || r.tier == 3) return;
  for (const e of [0, 1]) {
    if (!(r.fl & (e ? RFLAG_CONT1 : RFLAG_CONT0))) continue; // 땅에 닿는 끝은 램프로 내려간다
    const n = r.P.length, x = r.P[e ? n - 2 : 0], z = r.P[e ? n - 1 : 1];
    if (area && Math.hypot(x - area[0], z - area[1]) > area[2]) continue;
    ends++;
    let best = Infinity, bc = -1, bexp = false;
    for (const [rj, i] of G.get(gk(Math.floor(x / CELL), Math.floor(z / CELL))) || []) {
      if (rj === ri) { const k = e ? n - 2 : 0; if (Math.abs(i - k) <= 4) continue; }
      const o = roads[rj], d = segD(x, z, o.P[i - 2], o.P[i - 1], o.P[i], o.P[i + 1]);
      if (d < best) best = d, bc = o.c, bexp = o.exp;
    }
    if (best <= 2) continue;
    out.push({ ll: toLL(x, z), x: Math.round(x), z: Math.round(z), c: r.c, w: r.w, tier: r.tier, chunk: r.chunk, nearest: +Math.min(best, 999).toFixed(1), nearC: bc, nearExp: bexp });
  }
});
out.sort((a, b) => a.c - b.c || b.nearest - a.nearest);
const sum = { roads: roads.length, contEnds: ends, floating: out.length, byClass: out.reduce((m, g) => (m[g.c] = (m[g.c] || 0) + 1, m), {}) };
console.log(JSON.stringify(sum));
for (const g of out.slice(0, +(arg('top') ?? 20))) console.log(JSON.stringify(g));
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ sum, out }));
if (arg('check') != null && out.length > +arg('check')) { console.error(`floating deck ends: ${out.length} > ${arg('check')}`); process.exit(1); }
