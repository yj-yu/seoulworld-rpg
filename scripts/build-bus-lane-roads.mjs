#!/usr/bin/env node
// 교통 그래프 지도 도로(manifest.mapRoads)마다 버스전용차로 종류를 매겨 public/data/bus-lane-roads.json 으로 쓴다.
// 입력: data/roads/seoul-bus-lanes-oa22396.bin (서울 열린데이터광장 OA-22396 버스전용차로 위치정보, scripts/build-seoul-bus-lanes.mjs 와 같은 형식).
//   code bit0 = 중앙버스전용차로(017), 0 = 가로변(005).
// 지도 도로를 10 m 마다 재서, 나란한(cos >= .9) 버스차로 선이 차도 반폭 + 4 m 안에 있는 표본이 40% 넘으면 그 종류를 단다.
// 출력: { n, sig, v } v 는 지도 도로마다 한 글자: '0' 없음, '1' 중앙, '2' 가로변, '3' 둘 다. sig 는 build-speed-limits 와 같은 지도 도로 지문.
// 쓰는 곳: public/traffic-ext/autopilot.js (자동 주행이 중앙 버스차로에 들어가지 않고, 출퇴근 시간 가로변 버스차로는 우회전 직전에만 쓴다).
// 사용: node scripts/build-bus-lane-roads.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const SRC = path.join(ROOT, 'data/roads/seoul-bus-lanes-oa22396.bin'), OUT = path.join(ROOT, 'public/data/bus-lane-roads.json');
if (!fs.existsSync(SRC)) { console.log('[skip] data/roads/seoul-bus-lanes-oa22396.bin 없음'); process.exit(0); }
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chunks/manifest.json'), 'utf8'));
const roads = man.mapRoads;
const roadSig = rs => { let h = 2166136261; for (const r of rs) for (let i = 0; i < r.length; i += 7) h = Math.imul(h ^ Math.round(r[i] * 10), 16777619); return (h >>> 0).toString(36) + ':' + rs.length; };

const b = fs.readFileSync(SRC);
let o = 0;
const vr = () => { let r = 0, s = 0, c; do { c = b[o++]; r += (c & 127) * 2 ** s; s += 7; } while (c & 128); return r; };
const zz = v => (v % 2 ? -(v + 1) / 2 : v / 2);
const G = 40, grid = new Map(), gk = (i, j) => i * 100003 + j;
for (let lx = 0, lz = 0; o < b.length;) {
  const code = vr(), n = vr(), pts = [];
  for (let i = 0; i < n; i++) { lx += zz(vr()); lz += zz(vr()); pts.push(lx, lz); }
  for (let i = 2; i < pts.length; i += 2) {
    const s = [pts[i - 2], pts[i - 1], pts[i], pts[i + 1], code & 1];
    for (let a = Math.floor(Math.min(s[0], s[2]) / G); a <= Math.floor(Math.max(s[0], s[2]) / G); a++)
      for (let c = Math.floor(Math.min(s[1], s[3]) / G); c <= Math.floor(Math.max(s[1], s[3]) / G); c++) { const k = gk(a, c); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(s); }
  }
}
// 점 근처(lim 안) 나란한 버스차로 선 종류: bit0 중앙, bit1 가로변
function kinds(x, z, ux, uz, lim) {
  let f = 0;
  for (let a = Math.floor((x - lim) / G); a <= Math.floor((x + lim) / G); a++) for (let c = Math.floor((z - lim) / G); c <= Math.floor((z + lim) / G); c++) for (const s of grid.get(gk(a, c)) || []) {
    const dx = s[2] - s[0], dz = s[3] - s[1], L = Math.hypot(dx, dz); if (L < 0.5) continue;
    if (Math.abs((dx * ux + dz * uz) / L) < 0.9) continue;
    const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / (L * L)));
    if (Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t) <= lim) f |= s[4] ? 1 : 2;
  }
  return f;
}
let nC = 0, nK = 0;
const v = roads.map(r => {
  if (r[0] > 3 || r.length < 6) return '0';
  const lim = (r[1] || 14) / 2 + 4;
  let n = 0, c = 0, k = 0;
  for (let i = 2; i + 3 < r.length; i += 2) {
    const ax = r[i], az = r[i + 1], L = Math.hypot(r[i + 2] - ax, r[i + 3] - az); if (L < 1) continue;
    const ux = (r[i + 2] - ax) / L, uz = (r[i + 3] - az) / L;
    for (let s = Math.min(5, L / 2); s < L; s += 10) { const f = kinds(ax + ux * s, az + uz * s, ux, uz, lim); n++; if (f & 1) c++; if (f & 2) k++; }
  }
  const t = (n && c / n >= 0.4 ? 1 : 0) | (n && k / n >= 0.4 ? 2 : 0);
  if (t & 1) nC++; if (t & 2) nK++;
  return String(t);
}).join('');
const out = JSON.stringify({ n: roads.length, sig: roadSig(roads), v }) + '\n';
if (CHECK) { const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : ''; if (cur !== out) { console.error('[bus-lane-roads] 다시 만들어야 함: node scripts/build-bus-lane-roads.mjs'); process.exit(1); } console.log('[bus-lane-roads] 최신'); }
else { fs.writeFileSync(OUT, out); console.log(`[bus-lane-roads] 지도 도로 ${roads.length}개 중 중앙 버스차로 ${nC}, 가로변 ${nK}`); }
