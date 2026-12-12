#!/usr/bin/env node
/**
 * build-railways.mjs, 지상 철도 선로와 전차선 전주를 public/data/railways.json으로 만든다(런타임 public/props-ext/railways.js가 그림).
 *   입력: raw/overture/railways.json (scripts/fetch-overture-railways.py, OSM railway=rail/subway/light_rail via Overture, ODbL).
 *   뺌: 터널, 덮개(is_covered), 지하 층(level < 0), 폐선,버려진 선,공사 중 구간(between 범위째), 모노레일,강삭,노면전차,
 *       한강 다리 27개 축 45 m 안(다리 모델이 따로 있음), 청크 밖, 건물 안(고가는 건물 지붕이 상판 1 m 아래면 둠),
 *       지상 구간인데 점 30 % 넘게 차도 안인 덩어리(OSM에 터널 표시가 빠진 지하 구간으로 봄).
 *   높이: 지상은 청크 지형 높이(bake-props heightAt). 고가(is_bridge)는 앞뒤 50 m 안 가장 높은 땅 + 7 m(추정)를 넘지 않게,
 *         지상과 이어지는 곳에서 3.5 % 기울기로 올라간다(선로 그물망 위 다익스트라, 추정). 세 점 평균 두 번으로 다듬는다.
 *   전주: OSM catenary_mast(Overture) 실제 점을 6 m 안 선로에 붙이고(est 0), 실제 전주가 30 m 안에 없는 곳은 50 m마다 추정 전주(est 1).
 *         추정 전주는 옆 5 m 안 다른 선로가 없는 쪽에 세우고, 양쪽이 다 막히면(복선 사이) 세우지 않는다.
 *   승강장: OSM railway=platform 다각형(테두리 40 % 넘게가 선로 4.5 m 안), 윗면 = 선로 높이 + 1.6 m(고상홈), 지붕은 OSM covered/shelter=yes만.
 *   출력: { src, t: { "gx,gz": [[cls, [x, z, s, dx, dz, ds, ...]]] }, m: { "gx,gz": [[x, z, y, yaw, est], ...] },
 *           p: { "gx,gz": [[[x, z, ...] 0.1 m, 삼각형 번호, y 0.1 m, 선로 쪽 변 '0101..', 지붕, 고가]] } } (1 km 타일)
 *         선로 점: x,z 0.1 m 정수, s = y(0.1 m) * 4 + 상태(0 지상, 1 고가, 2 차도 안 건널목, 3 여러 선로가 함께 건너는 차도 안: 그리지 않음), 첫 점 뒤로는 차이값.
 *         cls 0 일반철도, 1 도시철도, 2 경전철, 3 모름.
 * 사용: node scripts/build-railways.mjs [--check] [--stats]
 */
import fs from 'node:fs';
import path from 'node:path';
import { heightAt } from './bake-props.mjs';
import { decodeChunk, RFLAG_BRIDGE } from '../src/chunk-decode.js';
import earcut from '../src/earcut.js';

const ROOT = path.resolve(import.meta.dirname, '..'), RAW = path.join(ROOT, 'raw/overture/railways.json'), OUT = path.join(ROOT, 'public/data/railways.json');
if (!fs.existsSync(RAW)) { console.log('[railways] raw/overture/railways.json 없음, python3 scripts/fetch-overture-railways.py 먼저 (건너뜀)'); process.exit(0); }
const O = { lat: 37.5665, lon: 126.978, kx: 88237.38064104556, kz: 110950 };
const xz = (lo, la) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const cache = new Map(), chunk = (tx, tz) => {
  const k = tx + '_' + tz;
  if (!cache.has(k)) { const f = path.join(ROOT, `public/chunks/c_${k}.bin`); cache.set(k, fs.existsSync(f) ? decodeChunk(new Uint8Array(fs.readFileSync(f)).buffer) : null); }
  return cache.get(k);
};
const pipF = (x, z, p) => { let c = false; for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) { const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const segD = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); return Math.hypot(x - ax - dx * t, z - az - dz * t); };
const st = {}, inc = (k, n = 1) => { st[k] = (st[k] || 0) + n; };

// 청크 건물,차도 격자(20 m 칸)
const bGrid = new Map(), rGrid = new Map(), G = 20, gk = (x, z) => Math.floor(x / G) + ',' + Math.floor(z / G);
const loaded = new Set();
const loadChunk = (tx, tz) => {
  const k = tx + '_' + tz; if (loaded.has(k)) return; loaded.add(k);
  const ch = chunk(tx, tz); if (!ch) return;
  for (const b of ch.buildings) {
    if (b.pts.length < 6) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < b.pts.length; i += 2) { x0 = Math.min(x0, b.pts[i]); x1 = Math.max(x1, b.pts[i]); z0 = Math.min(z0, b.pts[i + 1]); z1 = Math.max(z1, b.pts[i + 1]); }
    let g = 0; for (let i = 0; i < b.pts.length; i += 2) g += heightAt(b.pts[i], b.pts[i + 1]);
    const e = { p: b.pts, top: g / (b.pts.length / 2) + b.h };
    for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gz = Math.floor(z0 / G); gz <= Math.floor(z1 / G); gz++) { const kk = gx + ',' + gz; (bGrid.get(kk) || bGrid.set(kk, []).get(kk)).push(e); }
  }
  for (const r of ch.roads) {
    if (r.c > 5 || (r.flags & RFLAG_BRIDGE)) continue;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], e = [ax, az, bx, bz, r.w / 2];
      for (let gx = Math.floor((Math.min(ax, bx) - r.w) / G); gx <= Math.floor((Math.max(ax, bx) + r.w) / G); gx++)
        for (let gz = Math.floor((Math.min(az, bz) - r.w) / G); gz <= Math.floor((Math.max(az, bz) + r.w) / G); gz++) { const kk = gx + ',' + gz; (rGrid.get(kk) || rGrid.set(kk, []).get(kk)).push(e); }
    }
  }
};
const inBuilding = (x, z, y) => { for (const e of bGrid.get(gk(x, z)) || []) if ((y === undefined || e.top > y - 1) && pipF(x, z, e.p)) return true; return false; };
const inRoad = (x, z) => { for (const e of rGrid.get(gk(x, z)) || []) if (segD(x, z, e[0], e[1], e[2], e[3]) < e[4]) return true; return false; };

// 한강 다리 축(다리 모델이 철교까지 그림)
// Dedicated rail spans take over at the surveyed anchors in tileApproach.
// Do not cut their approaches 45 m before the deck during a fresh bake.
const HAN = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/han-river.json'), 'utf8')).bridges.filter((_, i) => ![1,6,10,20].includes(i)).map(b => [...xz(b[2], b[1]), ...xz(b[4], b[3])]);
const nearHan = (x, z) => HAN.some(b => segD(x, z, ...b) < 45);

const J = JSON.parse(fs.readFileSync(RAW, 'utf8'));
// 선로 위 역 건물(선상역사, scripts/build-rail-station-houses.mjs가 청크에서 숨기고 적은 것): 그 안 선로는 덮개(is_covered)라도 지상으로 그리고,
// 건물은 레일 타일 h 칸으로 넘겨 railways.js가 기둥 위에 띄워 그린다
const HSF = path.join(ROOT, 'data/transit/rail-station-houses.json');
const HOUSES = (fs.existsSync(HSF) ? JSON.parse(fs.readFileSync(HSF, 'utf8')).houses : []).map(h => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < h.P.length; i += 2) { x0 = Math.min(x0, h.P[i]); x1 = Math.max(x1, h.P[i]); z0 = Math.min(z0, h.P[i + 1]); z1 = Math.max(z1, h.P[i + 1]); }
  return { ...h, x0, x1, z0, z1 };
});
const edgeDist = (x, z, p) => { let d = Infinity; for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) d = Math.min(d, segD(x, z, p[j * 2], p[j * 2 + 1], p[i * 2], p[i * 2 + 1])); return d; };
const inHouse = (x, z, pad = 0) => HOUSES.find(h => x >= h.x0 - pad && x <= h.x1 + pad && z >= h.z0 - pad && z <= h.z1 + pad && (pipF(x, z, h.P) || (pad && edgeDist(x, z, h.P) < pad)));
const CLS = { standard_gauge: 0, subway: 1, light_rail: 2, unknown: 3 };
const BAD = new Set(['is_tunnel', 'is_covered', 'is_disused', 'is_abandoned', 'is_under_construction']);
const inR = (f, bw) => !bw || (f >= bw[0] && f <= bw[1]);
// 1) 선로마다 8 m 이하 간격 점, 상태(-1 뺌, 0 지상, 1 고가)
const segs = [];
for (const r of J.rails) {
  const cls = CLS[r.cls]; if (cls === undefined) { inc('cls ' + r.cls); continue; }
  const P = r.pts.map(([lo, la]) => xz(lo, la));
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = cum[cum.length - 1]; if (L < 1) continue;
  const S = [];
  for (let i = 0; i < P.length; i++) {
    if (i) { const n = Math.ceil((cum[i] - cum[i - 1]) / 8); for (let k = 1; k < n; k++) { const f = k / n; S.push({ x: P[i - 1][0] + (P[i][0] - P[i - 1][0]) * f, z: P[i - 1][1] + (P[i][1] - P[i - 1][1]) * f, d: cum[i - 1] + (cum[i] - cum[i - 1]) * f }); } }
    S.push({ x: P[i][0], z: P[i][1], d: cum[i] });
  }
  for (const s of S) {
    const f = s.d / L;
    let bad = false, br = false;
    for (const [vals, bw] of r.fl) if (inR(f, bw)) { if (vals.some(v => BAD.has(v) && (v !== 'is_covered' || !inHouse(s.x, s.z, 3)))) bad = true; if (vals.includes('is_bridge')) br = true; }
    for (const [v, bw] of r.lv) if (v < 0 && inR(f, bw)) bad = true;
    s.st = bad ? -1 : br ? 1 : 0;
    if (s.st < 0) { inc('flag'); continue; }
    if (nearHan(s.x, s.z)) { s.st = -1; inc('han'); continue; }
    const tx = Math.floor(s.x / 500), tz = Math.floor(s.z / 500);
    if (!chunk(tx, tz)) { s.st = -1; inc('outside'); continue; }
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) loadChunk(tx + a, tz + b);
    s.g = heightAt(s.x, s.z);
  }
  segs.push({ cls, S, id: r.osm || r.id });
}
// 2) 지상 덩어리 검사(차도 안 30 % 넘으면 지하로 봄), 지상 건물 안 점 뺌
const runs = S => { const o = []; let cur = null; for (let i = 0; i < S.length; i++) { if (S[i].st >= 0) { if (!cur) o.push(cur = [i, i]); cur[1] = i; } else cur = null; } return o; };
for (const sg of segs) {
  for (const s of sg.S) if (s.st === 0 && inBuilding(s.x, s.z)) { s.st = -1; inc('building'); }
  for (const [a, b] of runs(sg.S)) {
    let n = 0, rd = 0; for (let i = a; i <= b; i++) if (sg.S[i].st === 0) { n++; if (inRoad(sg.S[i].x, sg.S[i].z)) { rd++; sg.S[i].road = 1; } }
    if (n >= 4 && rd > n * .3) { for (let i = a; i <= b; i++) sg.S[i].st = -1; inc('roadRun'); inc('roadRunPts', b - a + 1); }
  }
}
// 2b) 세 선로 넘게 한 차도를 함께 건너는 곳(차량기지, 역 구내: 상암 DMC 수색기지 앞 8차로)은 실제로 지하차도나 고가차도라 건널목이 아님.
//     청크 차도는 땅 위에 있으니 그 차도 안 선로 점은 그리지 않는다(선로가 차도,횡단보도 위에 깔리던 것). 서울의 실제 건널목은 1~2선.
//     열차가 이어 달리도록 점은 남기고 상태 3(차도 밑으로 지나는 선로, 그리지 않음)으로 둔다.
{
  const xG = new Map();
  segs.forEach((sg, si) => { for (const s of sg.S) if (s.road && s.st === 0) { const k = gk(s.x, s.z); (xG.get(k) || xG.set(k, []).get(k)).push([s, si]); } });
  const drop = [];
  for (const L of xG.values()) for (const [s] of L) {
    const seen = new Set(), gx = Math.floor(s.x / G), gz = Math.floor(s.z / G);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const [t, si] of xG.get((gx + a) + ',' + (gz + b)) || []) if (Math.hypot(t.x - s.x, t.z - s.z) < 30) seen.add(si);
    if (seen.size >= 3) drop.push(s);
  }
  for (const s of drop) s.road = 3; // 상태 3: 선은 이어 두고(열차 경로) 그리지만 않음
  inc('multiTrackCrossingPts', drop.length);
}
// 3) 고가 높이: 선로 그물망(같은 선로 이웃 점 + 끝점 같은 자리) 위 지상 점에서 3.5 % 기울기 다익스트라
const nodes = [], key = new Map();
for (const sg of segs) sg.S.forEach((s, i) => { if (s.st < 0) return; s.id = nodes.length; nodes.push(s); s.adj = []; if (i && sg.S[i - 1].st >= 0) { const p = sg.S[i - 1], d = Math.hypot(s.x - p.x, s.z - p.z); s.adj.push([p.id, d]); p.adj.push([s.id, d]); } });
for (const sg of segs) for (const s of [sg.S[0], sg.S[sg.S.length - 1]]) {
  if (s.st < 0) continue;
  const k = Math.round(s.x * 2) + ',' + Math.round(s.z * 2), o = key.get(k);
  if (o !== undefined && o !== s.id) { s.adj.push([o, 0]); nodes[o].adj.push([s.id, 0]); } else key.set(k, s.id);
}
const GR = .035, CL = 7, f = new Float64Array(nodes.length).fill(Infinity), heap = [];
const push = (v, i) => { heap.push([v, i]); let c = heap.length - 1; while (c) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let c = 0; for (;;) { const a = c * 2 + 1, b = a + 1; let m = c; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m == c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return t; };
nodes.forEach((s, i) => { if (s.st === 0) { f[i] = s.g; push(s.g, i); } });
while (heap.length) { const [v, i] = pop(); if (v > f[i]) continue; for (const [j, d] of nodes[i].adj) { const w = v + d * GR; if (w < f[j]) { f[j] = w; push(w, j); } } }
for (const sg of segs) {
  const S = sg.S;
  for (let i = 0; i < S.length; i++) {
    const s = S[i]; if (s.st < 0) continue;
    if (s.st === 0) { s.y = s.g; continue; }
    let mx = s.g; for (let j = i; j >= 0 && s.d - S[j].d < 50; j--) if (S[j].g !== undefined) mx = Math.max(mx, S[j].g);
    for (let j = i; j < S.length && S[j].d - s.d < 50; j++) if (S[j].g !== undefined) mx = Math.max(mx, S[j].g);
    s.y = Math.max(s.g + .5, Math.min(mx + CL, f[s.id]));
  }
  for (let pass = 0; pass < 2; pass++) { const Y = S.map(s => s.y); for (let i = 1; i + 1 < S.length; i++) if (S[i].st === 1 && S[i - 1].st >= 0 && S[i + 1].st >= 0) S[i].y = Math.max(S[i].g + .5, (Y[i - 1] + Y[i] + Y[i + 1]) / 3); }
  for (const s of S) if (s.st === 1 && inBuilding(s.x, s.z, s.y)) { s.st = -1; inc('bridgeBuilding'); }
}
// 4) 덩어리를 200 m 안팎 조각으로 잘라 1 km 타일에(조각 첫 점 기준)
const T = {}, tracks = [];
const q = v => Math.round(v * 10);
for (const sg of segs) for (const [a, b] of runs(sg.S)) {
  if (sg.S[b].d - sg.S[a].d < 12) { inc('short'); continue; }
  for (let i = a; i < b;) {
    let j = i; while (j < b && sg.S[j + 1].d - sg.S[i].d <= 200) j++; if (j == i) j = i + 1;
    const arr = [], pts = [];
    let px = 0, pz = 0, ps = 0;
    for (let k = i; k <= j; k++) {
      const s = sg.S[k], x = q(s.x), z = q(s.z), sv = q(s.y) * 4 + (s.st === 1 ? 1 : s.road === 3 ? 3 : s.road ? 2 : 0);
      arr.push(x - px, z - pz, sv - ps); px = x; pz = z; ps = sv; pts.push(s);
    }
    const g = Math.floor(sg.S[i].x / 1000) + ',' + Math.floor(sg.S[i].z / 1000);
    (T[g] ||= []).push([sg.cls, arr]); tracks.push(pts);
    i = j;
  }
}
// 5) 전주: 실제 점은 6 m 안 선로에, 나머지는 50 m마다 추정
const tGrid = new Map(), tk = (x, z) => Math.floor(x / 10) + ',' + Math.floor(z / 10);
tracks.forEach((pts, ti) => { for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], b = pts[k + 1]; for (const s of [a, b]) { const kk = tk(s.x, s.z); (tGrid.get(kk) || tGrid.set(kk, []).get(kk)).push([ti, k]); } } });
const nearTrack = (x, z, r, skip) => {
  let best = null, bd = r;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [ti, k] of tGrid.get((Math.floor(x / 10) + i) + ',' + (Math.floor(z / 10) + j)) || []) {
    if (ti === skip) continue;
    const a = tracks[ti][k], b = tracks[ti][k + 1], d = segD(x, z, a.x, a.z, b.x, b.z); if (d < bd) { bd = d; best = [ti, k, d]; }
  }
  return best;
};
const M = {}, real = [];
const addMast = (x, z, y, yaw, est) => { const g = Math.floor(x / 1000) + ',' + Math.floor(z / 1000); (M[g] ||= []).push([Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(y * 10) / 10, Math.round(yaw * 1000) / 1000, est]); };
for (const [lo, la] of J.masts) {
  const [x, z] = xz(lo, la), n = nearTrack(x, z, 6); if (!n) { inc('mastFar'); continue; }
  const [ti, k] = n, a = tracks[ti][k], b = tracks[ti][k + 1], dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (L * L)));
  const cx = a.x + dx * t, cz = a.z + dz * t, y = a.y + (b.y - a.y) * t, br = a.st === 1 || b.st === 1;
  // 팔(로컬 +Z)이 선로 가운데를 향하게. 고가 위 전주는 상판 높이에
  const ox = x - cx, oz = z - cz, od = Math.hypot(ox, oz);
  let mx = x, mz = z;
  if (od < 2.4) { const nx = od > .05 ? ox / od : dz / L, nz = od > .05 ? oz / od : -dx / L; mx = cx + nx * 2.6; mz = cz + nz * 2.6; }
  const yaw = Math.atan2(cx - mx, cz - mz);
  addMast(mx, mz, br ? y : heightAt(mx, mz), yaw, 0); real.push([mx, mz]); inc('mastReal');
}
const rGrid2 = new Map(); for (const [x, z] of real) { const kk = Math.floor(x / 30) + ',' + Math.floor(z / 30); (rGrid2.get(kk) || rGrid2.set(kk, []).get(kk)).push([x, z]); }
const nearReal = (x, z) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of rGrid2.get((Math.floor(x / 30) + i) + ',' + (Math.floor(z / 30) + j)) || []) if ((a - x) ** 2 + (b - z) ** 2 < 900) return true; return false; };
tracks.forEach((pts, ti) => {
  // 조각 사이 이음매에서 겹치지 않게 조각 안 25 m부터 50 m마다(조각 길이 200 m)
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k], b = pts[k + 1], d0 = a.d - pts[0].d, d1 = b.d - pts[0].d;
    for (let m = Math.ceil((d0 - 25) / 50) * 50 + 25; m < d1; m += 50) {
      if (m < d0) continue;
      const t = (m - d0) / (d1 - d0 || 1), x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
      if (a.road || b.road) continue;
      if (nearReal(x, z)) { inc('mastSkipReal'); continue; }
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, nx = dz / L, nz = -dx / L;
      let side = 0;
      for (const sd of [1, -1]) { const ex = x + nx * sd * 2.6, ez = z + nz * sd * 2.6; if (!nearTrack(x + nx * sd * 3.6, z + nz * sd * 3.6, 3.4, ti) && !inBuilding(ex, ez)) { side = sd; break; } }
      if (!side) { inc('mastSkipBoth'); continue; }
      const mx = x + nx * side * 2.6, mz = z + nz * side * 2.6, br = a.st === 1 || b.st === 1;
      if (!br && inRoad(mx, mz)) { inc('mastSkipRoad'); continue; }
      addMast(mx, mz, br ? y : heightAt(mx, mz), Math.atan2(x - mx, z - mz), 1); inc('mastEst');
    }
  }
});
// 6) 승강장: OSM railway=platform 다각형 중 테두리 40 % 넘게가 남은 선로 4.5 m 안인 것. 윗면 = 가까운 선로 높이 + 1.6 m(레일 윗면 + 1,135 mm, 고상홈)
//    건물 지붕이 승강장보다 높게 덮으면(역 건물 안) 뺀다. 선로 쪽 변은 노란 안전선. 지붕은 OSM covered/shelter=yes일 때만
const PL = {};
for (const pl of J.platforms || []) {
  const P = pl.pts.map(([lo, la]) => xz(lo, la)); if (P.length > 2 && P[0][0] == P[P.length - 1][0] && P[0][1] == P[P.length - 1][1]) P.pop();
  if (P.length < 3) continue;
  let A = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) A += P[j][0] * P[i][1] - P[i][0] * P[j][1];
  if (A < 0) P.reverse();
  A = Math.abs(A) / 2; if (A < 20) { inc('platSmall'); continue; }
  let tot = 0, near = 0; const ys = [], edges = []; let elev = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    tot += L; const n = nearTrack(mx, mz, 4.5);
    if (n) { near += L; const t = tracks[n[0]], s0 = t[n[1]], s1 = t[n[1] + 1]; ys.push((s0.y + s1.y) / 2); if (s0.st === 1 || s1.st === 1) elev++; }
    edges.push(n && n[2] < 3.2 ? 1 : 0);
  }
  if (near < tot * .4 || !ys.length) { inc('platNoTrack'); continue; }
  ys.sort((a, b) => a - b);
  const Y = ys[ys.length >> 1] + 1.6;
  let cx = 0, cz = 0; for (const p of P) { cx += p[0]; cz += p[1]; } cx /= P.length; cz /= P.length;
  if (inBuilding(cx, cz, Y + 2)) { inc('platInBuilding'); continue; }
  const tri = earcut(P.flat()); if (!tri.length) { inc('platTri'); continue; }
  const g = Math.floor(cx / 1000) + ',' + Math.floor(cz / 1000);
  (PL[g] ||= []).push([P.flat().map(v => Math.round(v * 10)), tri, Math.round(Y * 10), edges.join(''), pl.covered ? 1 : 0, elev * 2 > ys.length ? 1 : 0]);
  inc('platform');
}
// 7) 선로 위 역 건물: [다각형(0.1 m), 삼각형, 바닥판 밑 높이, 지붕 높이, 기둥 자리(0.1 m), 땅 높이, 높이 추정]. 바닥판은 안을 지나는 선로 중 가장 높은 곳 + 7.8 m
//    (전차선 조가선 6.6 m 위, 추정). 지붕은 청크 높이(땅 + h), 바닥판 + 4 m보다 낮으면 올리고 추정 표시. 기둥은 긴 축 12 m 격자와 꼭짓점 안쪽, 선로 3.2 m 안은 뺀다
const HS = {};
for (const h of HOUSES) {
  const P = h.P, n = P.length / 2;
  let g = 0; for (let i = 0; i < n; i++) g += heightAt(P[i * 2], P[i * 2 + 1]); g /= n;
  let ty = -Infinity;
  for (const pts of tracks) for (const s of pts) if (s.x >= h.x0 && s.x <= h.x1 && s.z >= h.z0 && s.z <= h.z1 && pipF(s.x, s.z, P)) ty = Math.max(ty, s.y);
  if (!Number.isFinite(ty)) { inc('houseNoTrack'); continue; }
  const deck = ty + 7.8, top0 = g + h.h, top = Math.max(top0, deck + 4), est = top > top0 + .05 ? 1 : 0;
  const tri = earcut(P); if (!tri.length) { inc('houseTri'); continue; }
  let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += P[i * 2]; cz += P[i * 2 + 1]; } cx /= n; cz /= n;
  let sxx = 0, sxz = 0, szz = 0; for (let i = 0; i < n; i++) { const dx = P[i * 2] - cx, dz = P[i * 2 + 1] - cz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
  const th = .5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(th), uz = Math.sin(th);
  const cand = [];
  for (let a = -400; a <= 400; a += 12) for (let b = -400; b <= 400; b += 12) { const x = cx + ux * a - uz * b, z = cz + uz * a + ux * b; if (x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1 && pipF(x, z, P) && edgeDist(x, z, P) > 1.5) cand.push([x, z]); }
  for (let i = 0; i < n; i++) {
    const j = (i + n - 1) % n, k = (i + 1) % n, x = P[i * 2], z = P[i * 2 + 1];
    const mx = (P[j * 2] + P[k * 2]) / 2 - x, mz = (P[j * 2 + 1] + P[k * 2 + 1]) / 2 - z, L = Math.hypot(mx, mz) || 1;
    for (const sd of [1, -1]) { const qx = x + mx / L * .8 * sd, qz = z + mz / L * .8 * sd; if (pipF(qx, qz, P)) { cand.push([qx, qz]); break; } }
  }
  const cols = [];
  for (const [x, z] of cand) if (!nearTrack(x, z, 3.2)) { if (cols.some((c, i) => !(i & 1) && Math.hypot(c - x * 10, cols[i + 1] - z * 10) < 40)) continue; cols.push(Math.round(x * 10), Math.round(z * 10)); }
  const gk2 = Math.floor(cx / 1000) + ',' + Math.floor(cz / 1000);
  (HS[gk2] ||= []).push([P.map(v => Math.round(v * 10)), tri, Math.round(deck * 10), Math.round(top * 10), cols, Math.round(g * 10), est]);
  inc('stationHouse');
}
const sortObj = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
// k: 서울 밖 전국 타일 목록(build-korea-railways.mjs가 채움), 그대로 둔다
const prevK = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')).k : undefined;
// 4 km 타일(public/rail/s_{gx}_{gz}.json, 안은 1 km 칸 그대로)로 나눠 런타임이 근처만 받는다. 목록은 railways.json s
const TD = path.join(ROOT, 'public/rail'), tiles = new Map();
for (const [f, O] of [['t', T], ['m', M], ['p', PL], ['h', HS]]) for (const k of Object.keys(O)) {
  const [gx, gz] = k.split(',').map(Number), tk = Math.floor(gx / 4) + '_' + Math.floor(gz / 4);
  const e = tiles.get(tk) || tiles.set(tk, { t: {}, m: {}, p: {}, h: {} }).get(tk); e[f][k] = O[k];
}
const tkeys = [...tiles.keys()].sort(), want = new Map(tkeys.map(k => { const e = tiles.get(k); return [`s_${k}.json`, JSON.stringify({ t: sortObj(e.t), m: sortObj(e.m), p: sortObj(e.p), ...(Object.keys(e.h).length ? { h: sortObj(e.h) } : {}) })]; }));
const out = JSON.stringify({ src: 'OSM via Overture ' + J.release + ' (ODbL); viaduct heights, mast est=1 estimated; Seoul tiles in public/rail', s: tkeys.flatMap(k => k.split('_').map(Number)), ...(prevK ? { k: prevK } : {}) });
let len = 0; for (const p of tracks) len += p[p.length - 1].d - p[0].d;
console.log('[railways]', JSON.stringify(st), `조각 ${tracks.length}, 길이 ${(len / 1000).toFixed(1)} km, 고가 점 ${tracks.flat().filter(s => s.st === 1).length}, 타일 ${tkeys.length}`);
let diff = 0;
if (!fs.existsSync(TD)) fs.mkdirSync(TD);
for (const f of fs.readdirSync(TD).filter(f => /^s_-?\d+_-?\d+\.json$/.test(f))) if (!want.has(f)) { diff++; if (!process.argv.includes('--check')) fs.unlinkSync(path.join(TD, f)); }
for (const [f, v] of want) { const q = path.join(TD, f); if (!fs.existsSync(q) || fs.readFileSync(q, 'utf8') !== v) { diff++; if (!process.argv.includes('--check')) fs.writeFileSync(q, v); } }
if (!fs.existsSync(OUT) || fs.readFileSync(OUT, 'utf8') !== out) { diff++; if (!process.argv.includes('--check')) fs.writeFileSync(OUT, out); }
if (process.argv.includes('--check')) { if (diff) { console.log(`[railways] --check: 다른 파일 ${diff}`); process.exit(1); } console.log('[railways] --check 같음'); }
else console.log(`[railways] ${OUT} ${out.length} B, public/rail 타일 ${want.size}`);
