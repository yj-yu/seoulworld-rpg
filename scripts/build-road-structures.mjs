#!/usr/bin/env node
// 입체 도로 구조물 베이크: 보행 육교(상판+계단)와 산악 터널 입구
// 입력: raw/overture/structures.json (scripts/fetch-overture-structures.py, Overture Maps/OSM ODbL)
//       public/chunks/c_*.bin (땅 위 차도, 건물), public/chunks/height_*.bin + overview (DEM)
// 출력: public/data/road-structures.bin (RSTR)
//   헤더: u32 magic 'RSTR', u32 개수
//   항목: u8 type (0 육교 상판, 1 계단, 2 터널), u8 폭*10, u16 점 수, 점마다 i32 x*10, i32 z*10, i16 y*10
//   type 2 산악 터널, 4 지하차도 덮인 구간: 전체 경로 (y = 노면), 3 지하차도 진입로, 5 지형 구멍 자리(천장보다 땅이 낮은 구간), 6 방음벽(폭 칸 = 높이)
// 높이: 육교 순수 높이 4.8 m + 상판 0.9 m (도로교 설계기준의 보도육교 최소 4.5 m 위, 추정치). 터널 노면은 양 끝 지면 선형 보간.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeChunk, decodeTerrainTile, decodeTerrainOverview, terrainTileCoords, RFLAG_BRIDGE } from '../src/chunk-format.js';
import { SEOUL_ORIGIN } from '../src/districts.js';
import { stationUnderpassItems } from './lib/station-underpasses.mjs';
import { nodeulFootbridge } from './nodeul-footbridge.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CH = path.join(ROOT, 'public/chunks');
const SRC = path.join(ROOT, 'raw/overture/structures.json');
const OUT = path.join(ROOT, 'public/data/road-structures.bin');
const { lat: LAT0, lon: LON0, kx: KX, kz: KZ } = SEOUL_ORIGIN;
const toXZ = ([lon, lat]) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

// DEM (워커 ht와 같은 삼각 보간)
const manifest = JSON.parse(fs.readFileSync(path.join(CH, 'manifest.json'), 'utf8'));
const OV = decodeTerrainOverview(ab(fs.readFileSync(path.join(CH, path.basename(manifest.terrain.overview)))));
const tiles = new Map();
const tri = (H, nx, nz, x0, z0, cell, x, z) => {
  const fx = Math.min(Math.max((x - x0) / cell, 0), nx - 1.0001), fz = Math.min(Math.max((z - z0) / cell, 0), nz - 1.0001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const ha = H[j * nx + i], hb = H[j * nx + i + 1], hc = H[(j + 1) * nx + i], hd = H[(j + 1) * nx + i + 1];
  return u + v <= 1 ? ha + (hb - ha) * u + (hc - ha) * v : hd + (hc - hd) * (1 - u) + (hb - hd) * (1 - v);
};
function ht(x, z) {
  const [tx, tz] = terrainTileCoords(x, z), k = tx + ',' + tz;
  if (!tiles.has(k)) {
    const f = path.join(CH, `height_${tx}_${tz}.bin`);
    tiles.set(k, fs.existsSync(f) ? decodeTerrainTile(ab(fs.readFileSync(f)), true) : null);
  }
  const t = tiles.get(k);
  if (t && x >= t.x0 && z >= t.z0 && x <= t.x0 + (t.n - 1.0001) * t.cell && z <= t.z0 + (t.n - 1.0001) * t.cell)
    return tri(t.heights, t.n, t.n, t.x0, t.z0, t.cell, x, z);
  return tri(OV.heights, OV.nx, OV.nz, OV.x0, OV.z0, OV.cell, x, z);
}

// 청크 차도(c <= 4, 교량 제외), 교량 차도(c <= 5), 건물을 25 m 격자로
const G = 25, gk = (i, j) => i * 100003 + j;
const mkGrid = () => {
  const m = new Map();
  return {
    add(x0, z0, x1, z1, o) {
      for (let i = Math.floor(x0 / G); i <= Math.floor(x1 / G); i++)
        for (let j = Math.floor(z0 / G); j <= Math.floor(z1 / G); j++) { const k = gk(i, j); (m.get(k) || m.set(k, []).get(k)).push(o); }
    },
    at: (x, z) => m.get(gk(Math.floor(x / G), Math.floor(z / G))) || [],
  };
};
const roadG = mkGrid(), brG = mkGrid(), bldG = mkGrid(), hwG = mkGrid(); // hwG: 고속도로,도시고속도로 차도(c 0, 교량 포함)
for (const f of fs.readdirSync(CH)) {
  if (!/^c_-?\d+_-?\d+\.bin$/.test(f)) continue;
  const c = decodeChunk(ab(fs.readFileSync(path.join(CH, f))));
  for (const r of c.roads) {
    if (r.c > 5) continue;
    const br = !!(r.flags & RFLAG_BRIDGE);
    if (!br && r.c > 4) continue;
    for (let i = 2; i < r.pts.length; i += 2) {
      const s = [r.pts[i - 2], r.pts[i - 1], r.pts[i], r.pts[i + 1], r.w * .5, r.c];
      (br ? brG : roadG).add(Math.min(s[0], s[2]) - s[4], Math.min(s[1], s[3]) - s[4], Math.max(s[0], s[2]) + s[4], Math.max(s[1], s[3]) + s[4], s);
      if (r.c == 0) hwG.add(Math.min(s[0], s[2]) - s[4], Math.min(s[1], s[3]) - s[4], Math.max(s[0], s[2]) + s[4], Math.max(s[1], s[3]) + s[4], [...s, br]);
    }
  }
  for (const b of c.buildings) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < b.pts.length; i += 2) { x0 = Math.min(x0, b.pts[i]); x1 = Math.max(x1, b.pts[i]); z0 = Math.min(z0, b.pts[i + 1]); z1 = Math.max(z1, b.pts[i + 1]); }
    bldG.add(x0, z0, x1, z1, b.pts);
  }
}
const segD = (x, z, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0;
  return Math.hypot(x - ax - t * dx, z - az - t * dz);
};
const inPoly = (x, z, P) => {
  let ins = false;
  for (let n = P.length >> 1, i = 0, j = n - 1; i < n; j = i++) {
    const xi = P[i * 2], zi = P[i * 2 + 1], xj = P[j * 2], zj = P[j * 2 + 1];
    if ((zi > z) != (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
};
const onCarriage = (x, z, pad = 0) => roadG.at(x, z).some(s => segD(x, z, s[0], s[1], s[2], s[3]) < s[4] + pad);
const inBldg = (x, z) => bldG.at(x, z).some(P => inPoly(x, z, P));

// 폴리라인 도구
const len = P => { let L = 0; for (let i = 1; i < P.length; i++) L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return L; };
function slice(P, a, b) { // 길이 비율 a..b 부분
  const L = len(P), A = a * L, B = b * L, out = [];
  let acc = 0;
  for (let i = 1; i < P.length; i++) {
    const p = P[i - 1], q = P[i], l = Math.hypot(q[0] - p[0], q[1] - p[1]), at = t => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    if (acc + l >= A && acc <= B) {
      if (!out.length) out.push(at(l ? Math.max(0, (A - acc) / l) : 0));
      out.push(at(l ? Math.min(1, (B - acc) / l) : 1));
    }
    acc += l;
  }
  return out;
}
function resample(P, step) {
  const out = [P[0]];
  for (let i = 1; i < P.length; i++) {
    const p = P[i - 1], q = P[i], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step));
    for (let k = 1; k <= n; k++) out.push([p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n]);
  }
  return out;
}
const dir = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L]; };
const smooth = (a, k) => { for (; k--;) for (let i = 1; i + 1 < a.length; i++) a[i] = .25 * a[i - 1] + .5 * a[i] + .25 * a[i + 1]; };

// 구간 사슬 만들기: 끝점 0.5 m 격자로 이어 붙임 (분기점에서 끊음)
function chains(pieces) {
  const key = p => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2), ends = new Map();
  pieces.forEach((pc, i) => { for (const e of [0, 1]) { const k = key(e ? pc.P.at(-1) : pc.P[0]); (ends.get(k) || ends.set(k, []).get(k)).push([i, e]); } });
  const used = new Set(), out = [];
  const walk = (i, fromEnd) => { // pieces[i]를 fromEnd 끝에서 시작해 이어가기
    const seq = [];
    for (let cur = i, e0 = fromEnd; cur != null && !used.has(cur);) {
      used.add(cur);
      const pc = pieces[cur], P = e0 ? pc.P.slice().reverse() : pc.P;
      seq.push({ ...pc, P });
      const nx = ends.get(key(P.at(-1))).filter(([j]) => !used.has(j));
      if (nx.length !== 1 || ends.get(key(P.at(-1))).length !== 2) break;
      cur = nx[0][0]; e0 = nx[0][1];
    }
    return seq;
  };
  pieces.forEach((pc, i) => {
    if (used.has(i)) return;
    // 사슬의 시작점까지 거슬러 올라간 뒤 앞으로
    let s = i, se = 0; const seen = new Set([i]);
    for (;;) {
      const at = ends.get(key(se ? pieces[s].P.at(-1) : pieces[s].P[0]));
      if (at.length !== 2) break;
      const [j, je] = at.find(([j]) => j !== s) || [];
      if (j == null || seen.has(j)) break;
      seen.add(j); s = j; se = 1 - je;
    }
    const seq = walk(s, se);
    const P = [];
    for (const q of seq) for (const p of q.P) if (!P.length || Math.hypot(p[0] - P.at(-1)[0], p[1] - P.at(-1)[1]) > .05) P.push(p);
    if (P.length > 1) out.push({ P, seq, cls: seq.map(q => q.cls), nm: seq.find(q => q.nm)?.nm || '', tn: seq.find(q => q.tn)?.tn || '' });
  });
  return out;
}

const raw = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const FOOT = new Set(['footway', 'path', 'cycleway', 'pedestrian', 'steps']);
const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified']);
const footBr = [], tun = [], walkways = [], pedTun = [];
for (const r of raw.rows) {
  const P = r.c.map(toXZ);
  const part = flag => r.fl.filter(([v]) => v.includes(flag)).map(([, bt]) => bt ? slice(P, bt[0], bt[1]) : P).filter(q => q.length > 1);
  if (FOOT.has(r.cls)) {
    for (const q of part('is_bridge')) footBr.push({ P: q, cls: r.cls, nm: r.nm });
    if (r.cls != 'path' || /나들목/.test(r.nm)) for (const q of part('is_tunnel')) pedTun.push({ P: q, cls: r.cls, nm: r.nm });
    // 교량 아닌 나머지 구간(계단,접속 보도)도 계단 찾기 후보
    const iv = r.fl.filter(([v]) => v.includes('is_bridge')).map(([, bt]) => bt || [0, 1]).sort((a, b) => a[0] - b[0]);
    let c0 = 0;
    for (const [a, b] of [...iv, [1, 1]]) { if (a - c0 > 1e-4) { const q = slice(P, c0, a); if (q.length > 1) walkways.push({ P: q, cls: r.cls }); } c0 = Math.max(c0, b); }
  } else if (CAR.has(r.cls)) for (const [v, bt] of r.fl) {
    if (!v.includes('is_tunnel')) continue;
    const q = bt ? slice(P, bt[0], bt[1]) : P, [a0, a1] = bt || [0, 1];
    // 구간 이름 규칙 중 이 터널 구간과 겹치는 '...터널', '...지하차도' 이름 (없으면 이름판 없음)
    const tn = (r.nr || []).find(([, b]) => !b || (b[0] < a1 - 1e-6 && b[1] > a0 + 1e-6))?.[0] || (/터널|지하차도|지하도로/.test(r.nm) ? r.nm : '');
    if (q.length > 1) tun.push({ P: q, cls: r.cls, nm: r.nm, tn });
  }
}
const walkEnds = mkGrid();
walkways.forEach(w => { for (const e of [0, 1]) { const p = e ? w.P.at(-1) : w.P[0]; walkEnds.add(p[0], p[1], p[0], p[1], [w, e]); } });

const items = [];
// 3차원 더글라스-포이커 단순화 (허용 5 cm)
function simp(P, Y, tol = .05) {
  const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
  const rec = (a, b) => {
    let m = -1, md = tol;
    for (let i = a + 1; i < b; i++) {
      const t = i - a, n = b - a, f = t / n; // 매개변수 대신 거리 비율
      const ux = P[b][0] - P[a][0], uz = P[b][1] - P[a][1], L2 = ux * ux + uz * uz;
      const q = L2 ? Math.max(0, Math.min(1, ((P[i][0] - P[a][0]) * ux + (P[i][1] - P[a][1]) * uz) / L2)) : f;
      const dx = P[a][0] + ux * q - P[i][0], dz = P[a][1] + uz * q - P[i][1], dy = Y[a] + (Y[b] - Y[a]) * q - Y[i];
      const d = Math.hypot(dx, dz, dy);
      if (d > md) { md = d; m = i; }
    }
    if (m > 0) { keep[m] = 1; rec(a, m); rec(m, b); }
  };
  rec(0, P.length - 1);
  return [P.filter((_, i) => keep[i]), Y.filter((_, i) => keep[i])];
}
const push = (type, w, P, Y, nm) => { if (type < 5) [P, Y] = simp(P, Y, type == 2 || type == 4 ? .25 : .05); items.push({ type, w, P, Y, nm }); };
// 터널 속 천장(+H, 덮개 .6 m)보다 땅이 낮은 구간: 지형 구멍 자리(type 5, 점만), 위에서는 덮개 윗면이 보인다
const holesOf = (P, Y, w, H) => {
  let run = [];
  const flush = () => { if (run.length > 1) { const [Q, Z] = simp(run, run.map(() => 0), .4); items.push({ type: 5, w: w + 1.4, P: Q, Y: Z }); } run = []; };
  P.forEach((p, i) => { if (ht(...p) < Y[i] + H + .6) run.push(p); else flush(); });
  flush();
};

// 1) 육교
let nFb = 0, nSt = 0, nSyn = 0;
const CL = 5.7;
for (const ch of chains(footBr)) {
  // 교량 표시가 붙은 계단 구간은 상판에서 떼어 계단 시작 경로로 쓴다
  const sq = ch.seq.slice(), head = [], tail = [];
  while (sq.length > 1 && sq[0].cls === 'steps') head.push(sq.shift());
  while (sq.length > 1 && sq.at(-1).cls === 'steps') tail.unshift(sq.pop());
  const DP = []; for (const q of sq) for (const p of q.P) if (!DP.length || Math.hypot(p[0] - DP.at(-1)[0], p[1] - DP.at(-1)[1]) > .05) DP.push(p);
  if (DP.length < 2) continue;
  const lead = [head.reverse().flatMap(q => q.P.slice().reverse()), tail.flatMap(q => q.P)];
  const P = resample(DP, 1.5), L = len(P);
  if (L < 8 || L > 160) continue;
  let crossG = -Infinity, nHit = 0, side = 0;
  for (let i = 0; i < P.length; i++) {
    const [x, z] = P[i], u = dir(P[Math.max(0, i - 1)], P[Math.min(P.length - 1, i + 1)]);
    for (const s of roadG.at(x, z)) {
      if (segD(x, z, s[0], s[1], s[2], s[3]) >= s[4]) continue;
      const v = dir([s[0], s[1]], [s[2], s[3]]);
      if (Math.abs(u[0] * v[0] + u[1] * v[1]) < .8) { crossG = Math.max(crossG, ht(x, z)); nHit++; }
    }
    if (brG.at(x, z).some(s => segD(x, z, s[0], s[1], s[2], s[3]) < s[4] + 6)) side++;
  }
  if (!nHit || side > P.length * .2) continue;
  const g = P.map(p => ht(...p)), H = crossG + CL;
  const Y = P.map((p, i) => Math.max(H, g[i] + .3));
  smooth(Y, 3);
  for (let i = 0; i < P.length; i++) Y[i] = Math.max(Y[i], g[i] + .3);
  const w = Math.max(3.2, Math.min(5, ch.cls.includes('pedestrian') ? 5 : 3.6));
  push(0, w, P, Y); nFb++;

  // 계단: 끝에서 이어지는 계단/보행로 (최대 3 구간, 45 m), 없으면 차도,건물을 피해 곧게 내림
  for (const e of [0, 1]) {
    const end = e ? P.at(-1) : P[0], prev = e ? P.at(-2) : P[1], top = e ? Y.at(-1) : Y[0], rise = top - ht(...end);
    if (rise < .8) continue;
    const path = [end]; const used = new Set();
    for (const p of lead[e]) if (Math.hypot(p[0] - path.at(-1)[0], p[1] - path.at(-1)[1]) > .05) path.push(p);
    let tip = path.at(-1);
    for (let k = 0; k < 3 && len(path) < 45; k++) {
      const c = walkEnds.at(tip[0], tip[1]).filter(([w, we]) => !used.has(w) && Math.hypot((we ? w.P.at(-1) : w.P[0])[0] - tip[0], (we ? w.P.at(-1) : w.P[0])[1] - tip[1]) < .6)
        .sort((a, b) => (b[0].cls === 'steps') - (a[0].cls === 'steps'))[0];
      if (!c || (k && c[0].cls !== 'steps' && len(path) >= rise / 1.0)) break;
      const [w, we] = c; used.add(w);
      const Q = we ? w.P.slice().reverse() : w.P;
      for (const p of Q.slice(1)) path.push(p);
      tip = path.at(-1);
    }
    let SP = null;
    const T = len(path);
    if (T >= rise / 1.0) {
      SP = resample(path, .8);
    } else {
      const u = dir(prev, end), run = rise / .62;
      const cands = [[u, 0], [[-u[1], u[0]], 1.6], [[u[1], -u[0]], 1.6]].map(([v, land]) => {
        const s0 = [end[0] + u[0] * land, end[1] + u[1] * land], s1 = [s0[0] + v[0] * run, s0[1] + v[1] * run];
        const Q = land ? [end, s0, s1] : [end, s1], R = resample(Q, .8);
        return [Q, R.filter(([x, z]) => onCarriage(x, z, 1.2) || inBldg(x, z)).length];
      }).sort((a, b) => a[1] - b[1]);
      SP = resample(cands[0][0], .8); nSyn++;
    }
    const d = [0]; for (let i = 1; i < SP.length; i++) d.push(d[i - 1] + Math.hypot(SP[i][0] - SP[i - 1][0], SP[i][1] - SP[i - 1][1]));
    const slope = rise / Math.min(d.at(-1), rise / .62);
    const SY = SP.map((p, i) => Math.max(ht(...p) + .05, top - d[i] * slope));
    let n = SY.findIndex((y, i) => i && y <= ht(...SP[i]) + .06);
    if (n < 0) n = SY.length - 1;
    if (n < 2) continue;
    push(1, 2.6, SP.slice(0, n + 1), SY.slice(0, n + 1)); nSt++;
  }
}

// 2) 산악 터널 (지붕 흙 두께 7 m 이상이 절반 넘는 사슬)
// 3) 지하차도 (나머지 차도 터널): 덮인 구간 양 끝에 상자형 입구(type 4), 그 밖으로 이어지는 땅 위 차도를 따라 판 진입로(type 3, 옹벽)
//    덮인 구간 노면 깊이 UD = 6.3 m (높이 제한 4.7 m 안팎 + 상판,포장, 추정치), 진입로 경사 6.5 % (가파르면 10 %까지, 넘으면 만들지 않음)
const UD = 6.3, GR = .065, GRMAX = .1;
// 끝점에서 바깥 방향 u로 이어지는 땅 위 차도(roadG)를 따라 최대 maxL m
function follow(p, u, maxL) {
  const path = [p]; let tip = p, ud = u, L = 0, w = 0;
  for (let k = 0; k < 60 && L < maxL; k++) {
    let best = null, bs = .5;
    for (const s of roadG.at(tip[0], tip[1])) {
      if (segD(tip[0], tip[1], s[0], s[1], s[2], s[3]) > 2.5) continue;
      for (const [a, b] of [[[s[0], s[1]], [s[2], s[3]]], [[s[2], s[3]], [s[0], s[1]]]]) {
        const v = dir(a, b), ahead = (b[0] - tip[0]) * ud[0] + (b[1] - tip[1]) * ud[1];
        if (v[0] * ud[0] + v[1] * ud[1] > .85 && ahead > bs) { bs = ahead; best = [b, s[4]]; }
      }
    }
    if (!best) break;
    const q = best[0]; L += Math.hypot(q[0] - tip[0], q[1] - tip[1]); ud = dir(tip, q); tip = q; w = Math.max(w, best[1] * 2); path.push(q);
  }
  return { path, L, w };
}
function ramp(end, u, y0) {
  const need = (ht(...end) + 2 - y0) / GR + 20, { path, w } = follow(end, u, need);
  if (path.length < 2) return null;
  const R = resample(path, 2), d = [0];
  for (let i = 1; i < R.length; i++) d.push(d[i - 1] + Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]));
  let n = R.findIndex((p, i) => y0 + d[i] * GR >= ht(...p) - .02), g = GR;
  if (n < 0) { n = R.length - 1; g = (ht(...R[n]) - y0) / d[n]; if (!(g <= GRMAX) || d[n] < 25) return null; }
  if (n < 2) return null;
  const P = R.slice(0, n + 1);
  const Y = P.map((p, i) => Math.min(y0 + d[i] * g, ht(...p)));
  // 입구 쪽 땅이 둑처럼 높아 몇 m 만에 땅에 닿는 곳(진입로라 보기 어려움)은 빼고
  if (Y.at(-1) - Y[0] < 3 || d[n] < 20) return null;
  if (P.some(p => inBldg(...p))) return null;
  // 1 m 넘게 판 자리를 가로지르는 땅 위 차도가 있으면 (실제로는 덮인 구간이어야 함) 만들지 않는다
  for (let i = 1; i < P.length; i++) {
    if (ht(...P[i]) - Y[i] < 1) continue;
    const u = dir(P[i - 1], P[i]);
    if (roadG.at(...P[i]).some(s => { const v = dir([s[0], s[1]], [s[2], s[3]]); return Math.abs(u[0] * v[0] + u[1] * v[1]) < .5 && segD(P[i][0], P[i][1], s[0], s[1], s[2], s[3]) < s[4]; })) return null;
  }
  return { P, Y, w };
}
let nTu = 0, nUp = 0, nNm = 0;
for (const ch of chains(tun)) {
  const P = resample(ch.P, 4), L = len(P);
  if (L < 15) continue;
  const g0 = ht(...P[0]), g1 = ht(...P.at(-1));
  const d = [0]; for (let i = 1; i < P.length; i++) d.push(d[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const Y = d.map(s => g0 + (g1 - g0) * s / L);
  const cover = P.filter((p, i) => ht(...p) - Y[i] > 7).length / P.length;
  const at = (s, Yv) => { let i = 1; while (i < d.length - 1 && d[i] < s) i++; const t = (s - d[i - 1]) / (d[i] - d[i - 1] || 1); return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t, Yv[i - 1] + (Yv[i] - Yv[i - 1]) * t]; };
  const cls = ch.cls, nm = ch.tn;
  const w0 = cls.some(c => c === 'motorway' || c === 'trunk') ? 11 : cls.some(c => c === 'primary' || c === 'secondary') ? 9.5 : 7.5;
  if (cover >= .5) {
    if (L < 80) continue;
    // 터널 전체 경로 (노면은 양 끝 지면 사이 직선 경사), 안을 지나갈 수 있게
    push(2, w0, P, Y, nm); holesOf(P, Y, w0 + 1.2, 6.4); nTu++; if (nm) nNm++;
    console.log(`[tunnel] ${nm || ch.nm || '(이름 없음)'} ${Math.round(L)} m cover ${(cover * 100).toFixed(0)}%`);
    continue;
  }
  // 지하차도: 양 끝 진입로가 모두 있어야 만든다
  const ya = g0 - UD, yb = g1 - UD;
  const ra = ramp(P[0], dir(P[1], P[0]), ya), rb = ramp(P.at(-1), dir(P.at(-2), P.at(-1)), yb);
  if (!ra || !rb) continue;
  const w = Math.max(6, Math.min(16, ra.w || rb.w || w0));
  // 덮인 구간 노면: 양 끝 깊이 사이 직선, 땅이 낮아지는 곳은 땅 아래 6.4 m 밑으로 (덮개가 땅 위로 솟지 않게)
  const UY = d.map((s, i) => Math.min(ya + (yb - ya) * s / L, ht(...P[i]) - 6.4));
  smooth(UY, 4); UY[0] = ya; UY[UY.length - 1] = yb;
  push(4, w, P, UY, nm); holesOf(P, UY, w + .5, 4.9);
  push(3, w, ra.P, ra.Y); push(3, w, rb.P, rb.Y);
  nUp++; if (nm) nNm++;
  console.log(`[underpass] ${nm || ch.nm || '(이름 없음)'} ${Math.round(L)} m, ramps ${Math.round(len(ra.P))}/${Math.round(len(rb.P))} m, w ${w.toFixed(1)}`);
}

// 4) 방음벽 (OSM wall=noise_barrier, type 6): 폭 칸 = 높이*10 (OSM height, 없으면 4 m 추정, 8 m에서 자름)
//    y = 땅 높이, 고가 상판 옆(교량 차도 반폭 + 3 m 안)이면 -999 (워커가 상판 높이에 얹는다)
let nNb = 0;
for (const b of raw.nb || []) {
  const P = resample(b.c.map(toXZ), 6);
  if (len(P) < 10) continue;
  const h = Math.min(8, b.h > 1.5 ? b.h : 4);
  const onDeck = p => brG.at(...p).some(s => segD(p[0], p[1], s[0], s[1], s[2], s[3]) < s[4] + 3);
  const Y = P.map(p => onDeck(p) ? -999 : ht(...p));
  const [Q, Z] = simp(P, Y.map(y => y < -900 ? -999 : y), .5);
  items.push({ type: 6, w: h, P: Q, Y: Z }); nNb++;
}
// 5) 나들목,분기점 표지 문형 (OSM highway=motorway_junction, Overture): 실제 이름이 있는 점마다 가장 가까운 고속도로 차도(25 m 안)를 가로질러
//    public/data/junction-gantries.json: [이름, x, z, ux, uz(차도 방향), 차도 폭, y(땅, 고가 상판 위면 null)]
//    같은 이름 60 m 안 중복은 하나로. 표지 글자는 이름만 (출구 번호, 행선지는 확인한 자료가 없어 넣지 않음)
const GJ = [];
for (const j of raw.mj || []) {
  const [x, z] = toXZ(j.c);
  if (GJ.some(g => g[0] == j.nm && Math.hypot(g[1] - x, g[2] - z) < 60)) continue;
  let best = null, bd = 25;
  for (const s of hwG.at(x, z)) { const d = segD(x, z, s[0], s[1], s[2], s[3]); if (d < bd) { bd = d; best = s; } }
  if (!best) continue;
  const dx = best[2] - best[0], dz = best[3] - best[1], L = Math.hypot(dx, dz) || 1, t = Math.max(0, Math.min(1, ((x - best[0]) * dx + (z - best[1]) * dz) / (L * L)));
  const px = best[0] + dx * t, pz = best[1] + dz * t, r1 = v => Math.round(v * 10) / 10;
  GJ.push([j.nm, r1(px), r1(pz), Math.round(dx / L * 1000) / 1000, Math.round(dz / L * 1000) / 1000, r1(Math.min(28, best[4] * 2)), best[6] ? null : r1(ht(px, pz))]);
}
fs.writeFileSync(path.join(ROOT, 'public/data/junction-gantries.json'), JSON.stringify(GJ));
console.log(`[gantries] ${GJ.length} of ${(raw.mj || []).length} junction points on expressway lanes`);
// 7) 보행 지하보도 (OSM footway,steps 등 is_tunnel, type 8): 땅 위 간선 차도(c <= 3)를 가로지르는 14~140 m 사슬만
//    양 끝 8 m는 보도 위(차도 밖)여야 하고, 건물 밑을 지나는 역 통로는 뺀다. 노면 = 양 끝에서 0.6 기울기 계단으로 내려가
//    땅 아래 4.6 m 통로 (천장 2.7 m, 덮개 1.9 m: 국내 지하보도 형태를 본뜬 추정치), 폭 3.6 m 추정
// 한강 나들목: 둑(scripts/raise-han-levee.mjs, data/hangang/han-levee.json 마루선)을 지나는 OSM 터널 구간은 둑 마루선을 가로지르는 점에서
//   마루선에 수직인 곧은 통로로 다시 잡는다 (실제 나들목은 둑을 직각으로 꿰뚫는 상자형 통로). 양쪽으로 1 m씩 나가며 땅이 마루보다
//   LEV_DROP m 이상 낮고 차도,건물 밖인 첫 점(최대 110 m)이 입구. 한쪽이라도 못 찾으면 OSM 선 그대로 (아래 일반 규칙)
const LEV = fs.existsSync(path.join(ROOT, 'data/hangang/han-levee.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/hangang/han-levee.json'), 'utf8')).lines : [];
const levG = mkGrid(), LEV_DROP = 4;
for (const a of LEV) for (let i = 4; i < a.length; i += 3) { const s = [a[i - 3], a[i - 2], a[i], a[i + 1], a[0], a[i - 1], a[i + 2]]; levG.add(Math.min(s[0], s[2]) - s[4], Math.min(s[1], s[3]) - s[4], Math.max(s[0], s[2]) + s[4], Math.max(s[1], s[3]) + s[4], s); }
function throughLevee(P) {
  let best = null;
  for (const p of resample(P, 1)) for (const s of levG.at(...p)) {
    const d = segD(p[0], p[1], s[0], s[1], s[2], s[3]);
    if (d < s[4] && (!best || d < best.d)) best = { d, p, s };
  }
  if (!best) return null;
  const { s } = best, crest = Math.max(s[5], s[6]), u = dir([s[0], s[1]], [s[2], s[3]]);
  let n = [-u[1], u[0]];
  const o = dir(P[0], P.at(-1)); if (n[0] * o[0] + n[1] * o[1] < 0) n = [-n[0], -n[1]];
  // 입구: 땅이 마루보다 LEV_DROP 낮고 차도,건물 밖이며, 그 점에서 안쪽으로 덮개(땅 - 입구 높이)가 3.3 m 못 되는 열린 구간에도 차도가 없는 첫 점
  const foot = (sg, c) => {
    const Q = [], G = [], R = [];
    for (let k = 0; k <= 110; k++) { const q = [c[0] + n[0] * k * sg, c[1] + n[1] * k * sg]; Q.push(q); G.push(ht(...q)); R.push(onCarriage(q[0], q[1], .5)); }
    for (let k = Math.ceil(s[4]); k <= 110; k++) {
      if (G[k] > crest - LEV_DROP || R[k] || inBldg(...Q[k])) continue;
      let ok = true;
      for (let j = k - 1; j >= 0 && G[j] - G[k] < 3.3; j--) if (R[j]) { ok = false; break; }
      if (ok) return Q[k];
    }
    return null;
  };
  // 마루선을 따라 0, ±8, ±16, ±24 m 옮겨 가며 열린 구간(덮개 3.3 m 미만)이 차도에 걸리지 않는 첫 자리
  for (const sh of [0, 8, -8, 16, -16, 24, -24]) {
    const c = [best.p[0] + u[0] * sh, best.p[1] + u[1] * sh];
    if (segD(c[0], c[1], s[0], s[1], s[2], s[3]) > s[4] + 1 && !levG.at(...c).some(q => segD(c[0], c[1], q[0], q[1], q[2], q[3]) < q[4])) continue;
    const A = foot(-1, c), B = foot(1, c);
    if (!A || !B) continue;
    const Q = resample([A, c, B], 1), L = len(Q), gA = ht(...A), gB = ht(...B);
    let acc = 0;
    if (Q.every((q, i) => { if (i) acc += Math.hypot(q[0] - Q[i - 1][0], q[1] - Q[i - 1][1]); return ht(...q) - (gA + (gB - gA) * acc / L) >= 3.3 || !onCarriage(q[0], q[1], .5); })) return [A, c, B];
  }
  return null;
}
let nPu = 0;
for (const ch of chains(pedTun)) {
  const nd = /나들목/.test(ch.nm), lv = nd && throughLevee(ch.P), P = resample(lv || ch.P, 1), L = len(P), dbg = process.env.DEBUG_PU && /나들목/.test(ch.nm) ? m => console.log(`[pu-reject] ${ch.nm} ${Math.round(L)} m: ${m}`) : () => {};
  if (L < 14 || L > (nd ? 220 : 140)) { dbg('length'); continue; }
  const d = [0]; for (let i = 1; i < P.length; i++) d.push(d[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  if (!lv && P.filter(p => inBldg(...p)).length > P.length * .1) { dbg('building'); continue; }
  let nHit = 0;
  for (let i = 1; i < P.length; i++) {
    const u = dir(P[i - 1], P[i]);
    if (roadG.at(...P[i]).some(s => s[5] <= 3 && segD(P[i][0], P[i][1], s[0], s[1], s[2], s[3]) < s[4] && Math.abs(u[0] * (s[2] - s[0]) + u[1] * (s[3] - s[1])) / (Math.hypot(s[2] - s[0], s[3] - s[1]) || 1) < .7)) nHit++;
  }
  if (nHit < 3 && !lv) { dbg('no road crossed'); continue; }
  const g = P.map(p => ht(...p)), g0 = g[0], g1 = g.at(-1);
  // 둑(강변 도로 둑, 성토) 밑을 땅 높이로 지나는 통로: 가운데 대부분이 양 끝 직선보다 3.3 m 이상 높으면 계단 없이 평지 통로
  const lin = d.map(s => g0 + (g1 - g0) * s / L), cov = g.filter((h, i) => h - lin[i] > 3.3).length / g.length;
  const flat = cov > .35;
  // 자전거길,나들목(한강 진입 통로)은 경사로 0.15, 나머지는 계단 0.6
  const bike = ch.cls.includes('cycleway') || /나들목|자전거|Bicycle/i.test(ch.nm), k = bike ? .15 : .6;
  const Y = flat ? lin : d.map((s, i) => Math.max(Math.min(g0 - 4.6 + (g1 - g0) * s / L, g[i] - 4.6), g0 - s * k, g1 - (L - s) * k));
  // 열린 구덩이(천장 덮개가 땅 위로 나오는 곳)는 차도 밖이어야 한다
  if (P.some((p, i) => g[i] - Y[i] < 3.3 && onCarriage(p[0], p[1], .5))) { dbg(`pit on carriage (ends ${g0.toFixed(1)} ${g1.toFixed(1)}, max ${Math.max(...g).toFixed(1)}, cover ${(cov * 100).toFixed(0)}%)`); continue; }
  Y[0] = g0; Y[Y.length - 1] = g1;
  const [Q, Z] = simp(P, Y, .05), nm = /지하보도|지하도|나들목/.test(ch.nm) ? ch.nm : '';
  items.push({ type: 8, w: flat || bike ? 4.6 : 3.6, P: Q, Y: Z, nm });
  // 바로 뒤 type 9: 덮인 통로의 처음,끝 점 (본 스레드가 이 사이를 터널처럼 들어가 지나가고, 바깥 구덩이는 땅 높이 고리로 걷는다)
  const ia = g.findIndex((h, i) => h - Y[i] >= 3.3), ib = g.findLastIndex((h, i) => h - Y[i] >= 3.3);
  if (ia >= 0 && ib > ia) items.push({ type: 9, w: 3.6, P: [P[ia], P[ib]], Y: [Y[ia], Y[ib]] }); holesOf(P.slice(1, -1), Y.slice(1, -1), (flat || bike ? 4.6 : 3.6) - 1, 2.7); nPu++; // 구멍은 난간벽 바깥면 안쪽, 양 끝 1 m는 남김
  console.log(`[ped-underpass] ${nm || ch.nm || '(이름 없음)'} ${Math.round(L)} m cover ${(cov * 100).toFixed(0)}% ${flat ? 'at grade' : bike ? 'ramps' : 'stairs'}`);
}
// 8) 옹벽 (OSM barrier=retaining_wall, type 10): 폭 칸 = 높이 (OSM height, 없으면 2.5 m 추정, 8 m에서 자름), 선 오른쪽이 낮은 쪽
//    차도 위(반폭 안)에 드는 점에서 끊는다
let nRw = 0;
for (const b of raw.rw || []) {
  const P = resample(b.c.map(toXZ), 4), h = Math.min(8, Math.max(1.2, b.h > .8 ? b.h : 2.5));
  let run = [];
  const flush = () => { if (len(run) >= 6) { const [Q] = simp(run, run.map(() => 0), .3); items.push({ type: 10, w: h, P: Q, Y: Q.map(p => ht(...p)) }); nRw++; } run = []; };
  for (const p of P) { if (onCarriage(p[0], p[1], .2) || inBldg(...p)) flush(); else run.push(p); }
  flush();
}
// 9) 가드레일,콘크리트 방호벽 (OSM barrier=guard_rail/jersey_barrier, type 11): 폭 칸 = 종류 (1.2 가드레일, 2 방호벽), 차도 한가운데(반폭 - 1 m 안)나 건물 안은 끊는다
let nGr = 0;
for (const b of raw.gr || []) {
  const P = resample(b.c.map(toXZ), 3), mid = (x, z) => roadG.at(x, z).some(s => segD(x, z, s[0], s[1], s[2], s[3]) < s[4] - 1);
  let run = [];
  const flush = () => { if (len(run) >= 6) { const [Q] = simp(run, run.map(() => 0), .2); items.push({ type: 11, w: b.k == 2 ? 2 : 1.2, P: Q, Y: Q.map(p => ht(...p)) }); nGr++; } run = []; };
  for (const p of P) { if (mid(...p) || inBldg(...p) || brG.at(...p).some(s => segD(p[0], p[1], s[0], s[1], s[2], s[3]) < s[4] + 2)) flush(); else run.push(p); } // 고가 옆은 난간이 이미 있음
  flush();
}
// 10) 데크길 (OSM bridge=boardwalk 보행로, type 12): 폭 = OSM width (없으면 2 m 추정, 1.2~4 m), 지도 청크 안만, 차도,건물 위는 끊는다
let nBw = 0;
const hasCh = p => fs.existsSync(path.join(CH, `c_${Math.floor(p[0] / 500)}_${Math.floor(p[1] / 500)}.bin`));
for (const b of raw.bw || []) {
  const P = resample(b.c.map(toXZ), 2), w = Math.max(1.2, Math.min(4, b.w > .5 ? b.w : 2));
  if (!hasCh(P[0]) && !hasCh(P.at(-1))) continue;
  let run = [];
  const flush = () => { if (len(run) >= 4) { const [Q] = simp(run, run.map(() => 0), .4); items.push({ type: 12, w, P: Q, Y: Q.map(p => ht(...p)) }); nBw++; } run = []; };
  for (const p of P) { if (onCarriage(p[0], p[1], .3) || inBldg(...p)) flush(); else run.push(p); }
  flush();
}
// 6) 요금소 (OSM barrier=toll_booth, type 7): 120 m 안 부스를 한 곳으로 묶어 가장 가까운 땅 위 간선 차도(c <= 2, 30 m 안)를 가로질러
//    P = 차도 가로 양 끝(부스 위치가 차도 밖으로 퍼지면 그만큼 넓힘), w = 지붕 깊이 16 m, 이름은 묶음에서 가장 많이 붙은 이름
//    부스 섬, 지붕 높이,깊이는 국내 요금소 형태를 본뜬 추정치
const tbs = (raw.tb || []).map(b => ({ ...b, p: toXZ(b.c) })), used = new Set();
let nTb = 0;
for (const b of tbs) {
  if (used.has(b)) continue;
  const cl = tbs.filter(q => !used.has(q) && Math.hypot(q.p[0] - b.p[0], q.p[1] - b.p[1]) < 120);
  cl.forEach(q => used.add(q));
  const cx = cl.reduce((a, q) => a + q.p[0], 0) / cl.length, cz = cl.reduce((a, q) => a + q.p[1], 0) / cl.length;
  let best = null, bd = 30;
  for (const s of roadG.at(cx, cz)) { if (s[5] > 2) continue; const d = segD(cx, cz, s[0], s[1], s[2], s[3]); if (d < bd) { bd = d; best = s; } }
  if (!best) continue;
  const dx = best[2] - best[0], dz = best[3] - best[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L, t = ((cx - best[0]) * ux + (cz - best[1]) * uz);
  const px = best[0] + ux * t, pz = best[1] + uz * t, nx = -uz, nz = ux;
  let lo = -best[4], hi = best[4];
  for (const q of cl) { const o = (q.p[0] - px) * nx + (q.p[1] - pz) * nz; lo = Math.min(lo, o - 2); hi = Math.max(hi, o + 2); }
  if (hi - lo > 60) continue;
  // 그려진 차도 폭으로 자름: 가운데에서 양옆으로 차도가 이어지는 데까지 (중앙분리대 같은 4 m 이하 틈은 건넘)
  const reach = sg => { let e = 0, gap = 0; for (let o = .5; o <= 40; o += .5) { if (onCarriage(px + nx * o * sg, pz + nz * o * sg)) { e = o; gap = 0; } else if ((gap += .5) > 4) break; } return e; };
  lo = Math.max(lo, -reach(-1) - .6); hi = Math.min(hi, reach(1) + .6);
  if (hi - lo < 6) continue;
  const cnt = {}; for (const q of cl) if (q.nm) cnt[q.nm] = (cnt[q.nm] || 0) + 1;
  const nm = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const P = [[px + nx * lo, pz + nz * lo], [px + nx * hi, pz + nz * hi]];
  items.push({ type: 7, w: 16, P, Y: P.map(p => ht(...p)), nm }); nTb++;
  console.log(`[toll] ${nm || '(이름 없음)'} ${cl.length} booths, ${(hi - lo).toFixed(0)} m wide, class ${best[5]}`);
}
// underpasses under rail station houses on piloti (estimated, not in the Overture input): last, as scripts/add-station-underpasses.mjs appends them
for (const it of stationUnderpassItems(ht)) items.push(it);
nodeulFootbridge(items, ht);
const named = items.map((it, i) => [i, Buffer.from(it.nm || '')]).filter(([, b]) => b.length && b.length < 256);
let bytes = 8;
for (const it of items) bytes += 4 + it.P.length * 10;
bytes += 2 + named.reduce((n, [, b]) => n + 3 + b.length, 0);
const buf = Buffer.alloc(bytes);
let o = buf.writeUInt32LE(0x52545352, 0);
o = buf.writeUInt32LE(items.length, o);
for (const it of items) {
  o = buf.writeUInt8(it.type, o); o = buf.writeUInt8(Math.round(it.w * 10), o); o = buf.writeUInt16LE(it.P.length, o);
  it.P.forEach((p, i) => { o = buf.writeInt32LE(Math.round(p[0] * 10), o); o = buf.writeInt32LE(Math.round(p[1] * 10), o); o = buf.writeInt16LE(Math.round(it.Y[i] * 10), o); });
}
// 이름 부록: u16 개수, (u16 항목 번호, u8 길이, UTF-8) (Overture 구간 이름 규칙의 실제 터널,지하차도 이름만)
o = buf.writeUInt16LE(named.length, o);
for (const [i, b] of named) { o = buf.writeUInt16LE(i, o); o = buf.writeUInt8(b.length, o); o += b.copy(buf, o); }
fs.writeFileSync(OUT, buf);
console.log(`[road-structures] footbridges ${nFb}, stairs ${nSt} (synthetic ${nSyn}), tunnels ${nTu}, underpasses ${nUp}, named ${nNm}, noise walls ${nNb}, toll plazas ${nTb}, pedestrian underpasses ${nPu}, retaining walls ${nRw}, guard rails ${nGr}, boardwalks ${nBw}, ${(bytes / 1024).toFixed(1)} KB -> ${path.relative(ROOT, OUT)}`);
