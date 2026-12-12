#!/usr/bin/env node
/**
 * add-seoul-gap-buildings.mjs, 서울 청크에 빠진 큰 건물을 전국 건물 데이터(public/korea/m_*.bin)에서 채운다.
 *
 * 근거: 사용자(2026-12-13 KST) "서울역이랑 왕십리역 근처 랜드마크가 사라졌다". 서울역 KTX 역사(32 m, 2.3만 m²),
 *   왕십리역 민자역사(66 m) 같은 큰 복합 건물은 서울 OSM 청크에 처음부터 없었고, 전국 모듈(src/korea-stream.js patchChunk)이
 *   켜질 때 전국 건물이 그 빈자리를 메웠다. 광화문 자리 33 m 상자 문제(main e48563192)로 서울 안 전국 건물을 통째로 빼면서
 *   이 건물들도 함께 사라졌다. 전국 건물을 다시 다 넣으면 서울 건물과 겹치고 히어로 배제 구역을 모르므로,
 *   서울 청크 건물,차로,히어로,캠퍼스와 겹치지 않는 빈자리 건물만 골라 청크 끝에 덧붙인다(기존 건물 순번은 그대로).
 * 고르는 규칙 (모두 만족):
 *   서울 구 안(detectSeoulDistrictStrict), 넓이 MIN_A m² 이상, 슬리버 아님,
 *   보이는 청크 건물이 다각형의 5% 미만만 덮고 서로의 중심이 서로 안에 없음, 지면 피복이 마사토 운동장(4)이나 물(3)인 곳이 10% 이하,
 *   차도(c<=4) 중심선이 지나가지 않고 차로 위 비율(carriageway-buildings) 5% 미만(뒤에 setback이 벽을 보도선으로 민다), 캠퍼스 밖,
 *   히어로 배제 밖 (일부만 걸치면 히어로 끝 + 3 m에서 잘라 바깥만, 원래 넓이 30% 이상 남을 때),
 *   지상 선로(public/rail 상태 0, 2) 점이 안에 있으면 선로 줄기에서 4 m 떨어진 큰 쪽만 (상자가 선로를 벽으로 막지 않게, 30% 이상 남을 때),
 *   운동장(manifest.playgrounds 중심, 모서리), 구운 소품(bake.json 행), 구운 주차,공사장 차량(public/data 아래 폴더의 p_X_Z.bin)을 덮지 않음 (가장자리 몇 점이면 그 앞 3 m에서 잘라 절반 이상 남을 때), 이미 고른 다른 후보와 중심이 겹치지 않음.
 * 높이는 전국 데이터(Overture, 층수 없으면 용도별 추정)라 모두 추정 플래그(hEst)를 단다.
 * 북촌 한옥 청크(worker-tables 19번 건물 순번 마스크)는 건너뛴다.
 * 덧붙인 뒤: arch-inst 머리(건물 수, SHA), arch-map 색인(SHA, 건물 수, 배정 표에 0 = 미배정 끼우기)과 manifest(bytes, b, maxH, stats.buildings)를 고친다.
 * 사용: node scripts/add-seoul-gap-buildings.mjs [--check]   (멱등: 이미 넣은 건물은 겹침 규칙으로 다시 안 들어감)
 *   이어서 node scripts/hlod-add-tall.mjs && node scripts/recolor-hlod.mjs && node scripts/audit-conflicts.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { decodeChunk, encodeChunk, decodeTerrainTile, decodeTerrainOverview, terrainTileCoords } from '../src/chunk-format.js';
import { sliverReason } from '../src/footprint-metrics.js';
import { detectSeoulDistrictStrict, SEOUL_HERO_LANDMARKS, overlapsHeroLandmark } from '../src/districts.js';
import { heroConflictExclusions, isAuditedRoad } from './lib/conflict-geometry.mjs';
import { carriageIndex, carriageFraction, isHiddenFootprint } from './lib/carriageway-buildings.mjs';
import './lib/world-static.mjs';

const ROOT = path.resolve(import.meta.dirname, '..'), DIR = path.join(ROOT, 'public/chunks'), MAN = path.join(DIR, 'manifest.json');
const INST = path.join(ROOT, 'public/data/arch-inst'), ARCH = path.join(ROOT, 'public/data/arch-map/index.json');
const CHECK = process.argv.includes('--check');
const MIN_A = 300, MAX_COVER = 0.05, MAX_CW = 0.05;
const manTxt = fs.readFileSync(MAN, 'utf8'), manifest = JSON.parse(manTxt), O = manifest.origin;
const toLL = (x, z) => [O.lat - z / O.kz, O.lon + x / O.kx];

const area = P => { let a = 0; for (let i = 0; i < P.length; i += 2) { const j = (i + 2) % P.length; a += P[i] * P[j + 1] - P[j] * P[i + 1]; } return Math.abs(a / 2); };
const pip = (x, z, P) => { let c = false; for (let i = 0, n = P.length / 2, j = n - 1; i < n; j = i++) { const xi = P[i * 2], zi = P[i * 2 + 1], xj = P[j * 2], zj = P[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / ((zj - zi) || 1e-9) + xi) c = !c; } return c; };
const bbox = P => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, cx = 0, cz = 0; for (let i = 0; i < P.length; i += 2) { x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); z0 = Math.min(z0, P[i + 1]); z1 = Math.max(z1, P[i + 1]); cx += P[i]; cz += P[i + 1]; } const n = P.length / 2; return { x0, z0, x1, z1, cx: cx / n, cz: cz / n }; };

// 반평면 자르기: (p - o),d >= e 인 쪽만 남김 (Sutherland-Hodgman), 0.1 m로 반올림
function clipHalf(P, ox, oz, dx, dz, e) {
  const out = [], n = P.length / 2, f = i => (P[i * 2] - ox) * dx + (P[i * 2 + 1] - oz) * dz - e;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, fi = f(i), fj = f(j);
    if (fi >= 0) out.push(P[i * 2], P[i * 2 + 1]);
    if ((fi >= 0) !== (fj >= 0)) { const t = fi / (fi - fj); out.push(P[i * 2] + (P[j * 2] - P[i * 2]) * t, P[i * 2 + 1] + (P[j * 2 + 1] - P[i * 2 + 1]) * t); }
  }
  return out.map(v => Math.round(v * 10) / 10);
}

// 전국 건물 (src/korea-stream.js readSlot과 같은 해독)
const macro = new Map();
function nationalSlot(tx, tz) {
  const k = `${tx >> 5}_${tz >> 5}`;
  if (!macro.has(k)) { const f = path.join(ROOT, `public/korea/m_${k}.bin`); macro.set(k, fs.existsSync(f) ? zlib.inflateRawSync(fs.readFileSync(f)) : null); }
  const ab = macro.get(k); if (!ab) return [];
  const u8 = new Uint8Array(ab.buffer, ab.byteOffset, ab.byteLength), dv = new DataView(ab.buffer, ab.byteOffset, ab.byteLength);
  const sl = ((tz & 31) << 5) | (tx & 31), o0 = dv.getUint32(4 + sl * 4, true), o1 = dv.getUint32(8 + sl * 4, true);
  if (o1 <= o0 + 2) return [];
  let o = o0; const cx0 = tx * 500, cz0 = tz * 500, dc = (q, b) => Math.round((b - 250 + q / 64) * 10) * .1;
  const nb = dv.getUint16(o, true), out = []; o += 2;
  for (let n = 0; n < nb; n++) {
    const hd = dv.getUint16(o, true), h8 = u8[o + 2], ay = u8[o + 3], nv = hd & 15; o += 4;
    const h = h8 <= 180 ? Math.max(3.5, h8 * .5) : 90 + (h8 - 180) * 5, k = hd >>> 4 & 7, glass = hd >>> 7 & 1, roof = hd >>> 8 & 15;
    let P;
    if (!nv) {
      const cx = dc(dv.getUint16(o, true), cx0), cz = dc(dv.getUint16(o + 2, true), cz0), hw = u8[o + 4] * .25, hd2 = u8[o + 5] * .25, a = ay * Math.PI / 256;
      const ux = Math.cos(a) * hw, uz = Math.sin(a) * hw, nx = -Math.sin(a) * hd2, nz = Math.cos(a) * hd2; o += 6;
      P = [cx - ux - nx, cz - uz - nz, cx + ux - nx, cz + uz - nz, cx + ux + nx, cz + uz + nz, cx - ux + nx, cz - uz + nz];
    } else { P = []; for (let i = 0; i < nv; i++, o += 4) P.push(dc(dv.getUint16(o, true), cx0), dc(dv.getUint16(o + 2, true), cz0)); }
    out.push({ h, k, flags: (glass ? 2 : 0) | (roof << 2), P });
  }
  return out;
}

// 서울 청크
const chunks = new Map();
for (const [ck, meta] of Object.entries(manifest.chunks)) {
  const buf = fs.readFileSync(path.join(DIR, meta.file));
  chunks.set(ck, { ck, meta, dec: decodeChunk(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)) });
}
const G = 50, gk = (i, j) => i * 100003 + j, bGrid = new Map(), rGrid = new Map();
const put = (grid, b, rec) => { for (let i = Math.floor(b.x0 / G); i <= Math.floor(b.x1 / G); i++) for (let j = Math.floor(b.z0 / G); j <= Math.floor(b.z1 / G); j++) (grid.get(gk(i, j)) || grid.set(gk(i, j), []).get(gk(i, j))).push(rec); };
const query = (grid, b) => { const s = new Set(); for (let i = Math.floor(b.x0 / G); i <= Math.floor(b.x1 / G); i++) for (let j = Math.floor(b.z0 / G); j <= Math.floor(b.z1 / G); j++) for (const r of grid.get(gk(i, j)) || []) s.add(r); return [...s]; };
for (const c of chunks.values()) {
  for (const b of c.dec.buildings) { if (isHiddenFootprint(b.pts) || area(b.pts) < 1) continue; const bb = bbox(b.pts); put(bGrid, bb, { P: b.pts, ...bb }); }
  for (const r of c.dec.roads) { if (!isAuditedRoad(r)) continue; for (let k = 0; k + 3 < r.pts.length; k += 2) { const ax = r.pts[k], az = r.pts[k + 1], bx = r.pts[k + 2], bz = r.pts[k + 3]; put(rGrid, { x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) }, [ax, az, bx, bz]); } }
}
const cwGrid = carriageIndex([...chunks.values()].map(c => c.dec.roads));
const heroes = heroConflictExclusions(O, SEOUL_HERO_LANDMARKS);
const campus = (manifest.zones || []).filter(z => z.poly?.length >= 6).map(z => ({ P: z.poly, ...bbox(z.poly) }));
// 지상 선로 점 (상태 0 지상, 2 건널목)
const railGrid = new Map();
for (const f of fs.readdirSync(path.join(ROOT, 'public/rail'))) {
  if (!/^s_.*\.json$/.test(f)) continue;
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/rail', f), 'utf8'));
  for (const list of Object.values(j.t || {})) for (const [, a] of list) {
    let x = 0, z = 0, s = 0;
    for (let i = 0; i < a.length; i += 3) { x += a[i]; z += a[i + 1]; s += a[i + 2]; const st = s & 3; if (st === 0 || st === 2) put(railGrid, { x0: x / 10, x1: x / 10, z0: z / 10, z1: z / 10 }, [x / 10, z / 10]); }
  }
}

// 이미 구운 자리(운동장 manifest.playgrounds, 소품 bake.json 행)를 덮는 후보는 뺀다: 학교 운동장 위 상자, 건물 속 소화전,벤치를 막고
//   긴 다시 굽기(regen-bldg-derived) 없이 끝나게
const fixedGrid = new Map();
for (const list of Object.values(manifest.playgrounds || {})) for (const [x, z, yaw, L, W] of list) {
  const c = Math.cos(yaw || 0), s = Math.sin(yaw || 0), hl = Math.abs(L || 0) / 2, hw = Math.abs(W || 0) / 2;
  for (const [u, v] of [[0, 0], [hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]]) { const px = x + u * c - v * s, pz = z + u * s + v * c; put(fixedGrid, { x0: px, x1: px, z0: pz, z1: pz }, [px, pz]); }
}
const BAKE = path.join(DIR, 'bake.json');
if (fs.existsSync(BAKE)) for (const r of JSON.parse(fs.readFileSync(BAKE, 'utf8'))) put(fixedGrid, { x0: r[1], x1: r[1], z0: r[3], z1: r[3] }, [r[1], r[3]]);
// 구운 주차,공사장,차고 차량 자리(public/data 아래 p_X_Z.bin, 'ALPK' 6 km 타일, 좌표 0.15 m): 중심과 큰 차(기중기 트럭) 차체 모서리 5 x 2.6 m
for (const d of fs.readdirSync(path.join(ROOT, 'public/data'), { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  for (const f of fs.readdirSync(path.join(ROOT, 'public/data', d.name))) {
    const m = f.match(/^p_(-?\d+)_(-?\d+)\.bin$/); if (!m) continue;
    const b = fs.readFileSync(path.join(ROOT, 'public/data', d.name, f));
    if (b.length < 8 || b.readUInt32LE(0) !== 0x4b504c41 || b.length !== 8 + b.readUInt32LE(4) * 6) continue;
    for (let i = 0, n = b.readUInt32LE(4); i < n; i++) {
      const o = 8 + i * 6, x = +m[1] * 6000 + b.readUInt16LE(o) * 0.15, z = +m[2] * 6000 + b.readUInt16LE(o + 2) * 0.15, a = b[o + 4] * Math.PI / 128;
      const fx = Math.sin(a), fz = Math.cos(a);
      for (const [u, v] of [[0, 0], [5, 2.6], [5, -2.6], [-5, 2.6], [-5, -2.6]]) { const px = x + fx * u + fz * v, pz = z + fz * u - fx * v; put(fixedGrid, { x0: px, x1: px, z0: pz, z1: pz }, [px, pz]); }
    }
  }
}

// 지면 피복(scripts/build-playgrounds.mjs, 런타임 coverAt과 같은 식): 3 물, 4 마사토 운동장
const tbuf = p => { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const OV = decodeTerrainOverview(tbuf(path.join(ROOT, 'public', manifest.terrain.overview))), TL = new Map();
const coverAt = (x, z) => {
  const [tx, tz] = terrainTileCoords(x, z), key = tx + ',' + tz;
  if (!TL.has(key)) { const f = path.join(ROOT, 'public', manifest.terrain.template.replace('{tx}', tx).replace('{tz}', tz)); TL.set(key, fs.existsSync(f) ? decodeTerrainTile(tbuf(f)) : null); }
  const t = TL.get(key);
  if (t) { const i = Math.round((x - t.x0) / t.cell), j = Math.round((z - t.z0) / t.cell); if (i >= 0 && j >= 0 && i < t.n && j < t.n) return t.cover[j * t.n + i]; }
  const i = Math.round((x - OV.x0) / OV.cell), j = Math.round((z - OV.z0) / OV.cell);
  return i < 0 || j < 0 || i >= OV.nx || j >= OV.nz ? 0 : OV.cover[j * OV.nx + i];
};

const picked = [], why = {};
const no = r => { why[r] = (why[r] || 0) + 1; return false; };
// The station models span the tracks. Their ground collision footprints
// deliberately omit the halls and platforms. Do not fill those openings
// with the duplicate nationwide building outlines (estimated centroids).
const stationHalls = [
  [-686.26,1351.46], // Seoul KTX
  [5322.30,484.90],[5333.13,599.84], // Wangsimni
  [-1261.70,4085.64],[-1098.87,4134.68], // Yongsan
];
function accept(b) {
  const P = b.P, A = area(P), bb = bbox(P);
  if (A < MIN_A) return false;
  if (!detectSeoulDistrictStrict(...toLL(bb.cx, bb.cz))) return false;
  if (sliverReason(P)) return no('sliver');
  if (stationHalls.some(([x,z]) => Math.hypot(bb.cx-x,bb.cz-z) < 2)) return no('stationHall');
  for (const o of query(bGrid, bb)) {
    if (o.x1 < bb.x0 || o.x0 > bb.x1 || o.z1 < bb.z0 || o.z0 > bb.z1) continue;
    if (pip(bb.cx, bb.cz, o.P) || pip(o.cx, o.cz, P)) return no('overlapCenter');
  }
  let s = 0, hit = 0, field = 0, water = 0;
  const near = query(bGrid, bb).filter(o => !(o.x1 < bb.x0 || o.x0 > bb.x1 || o.z1 < bb.z0 || o.z0 > bb.z1));
  for (let x = bb.x0 + 1; x <= bb.x1; x += 2) for (let z = bb.z0 + 1; z <= bb.z1; z += 2) {
    if (!pip(x, z, P)) continue; s++; if (near.some(o => pip(x, z, o.P))) hit++;
    const cv = coverAt(x, z); if (cv === 4) field++; else if (cv === 3) water++;
  }
  if (!s || hit / s >= MAX_COVER) return no('covered');
  if (field / s > 0.1) return no('schoolField');
  if (water / s > 0.1) return no('water');
  for (const [ax, az, bx, bz] of query(rGrid, bb)) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
    for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; if (x >= bb.x0 && x <= bb.x1 && z >= bb.z0 && z <= bb.z1 && pip(x, z, P)) return no('roadThrough'); }
  }
  if (carriageFraction(cwGrid, P) >= MAX_CW) return no('carriageway');
  for (const ex of heroes) if (overlapsHeroLandmark(ex, bb.cx, bb.cz, P, bb.x0, bb.z0, bb.x1, bb.z1)) {
    // 히어로 외곽에 일부만 걸치면(서울역 KTX 역사와 구 역사 히어로) 히어로 중심에서 건물 쪽 방향으로 히어로 끝 + 3 m 에서 잘라 바깥만 쓴다
    if (b.clipped) return no('hero');
    let dx = bb.cx - ex.x, dz = bb.cz - ex.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    let e = ex.r + ex.margin;
    if (ex.poly) { e = -Infinity; for (let i = 0; i < ex.poly.length; i += 2) e = Math.max(e, (ex.poly[i] - ex.x) * dx + (ex.poly[i + 1] - ex.z) * dz); e += ex.margin; }
    const C = clipHalf(P, ex.x, ex.z, dx, dz, e + 3);
    if (C.length < 6 || area(C) < Math.max(MIN_A, A * 0.3)) return no('hero');
    return accept({ ...b, P: C, clipped: 1 });
  }
  for (const z of campus) if (!(z.x1 < bb.x0 || z.x0 > bb.x1 || z.z1 < bb.z0 || z.z0 > bb.z1) && (pip(bb.cx, bb.cz, z.P) || P.some((v, i) => !(i & 1) && pip(v, P[i + 1], z.P)))) return no('campus');
  // 지상 선로가 지나가면 선로 줄기(주성분 방향)에서 4 m 떨어진 쪽 중 큰 쪽만 남긴다 (청크 상자는 선로를 벽으로 막으므로)
  const railPts = query(railGrid, bb).filter(([x, z]) => pip(x, z, P));
  if (railPts.length) {
    if (b.railCut) return no('rail');
    let mx = 0, mz = 0; for (const [x, z] of railPts) { mx += x; mz += z; } mx /= railPts.length; mz /= railPts.length;
    let sxx = 0, szz = 0, sxz = 0; for (const [x, z] of railPts) { sxx += (x - mx) ** 2; szz += (z - mz) ** 2; sxz += (x - mx) * (z - mz); }
    const th = 0.5 * Math.atan2(2 * sxz, sxx - szz), nx = -Math.sin(th), nz = Math.cos(th);
    let s0 = Infinity, s1 = -Infinity; for (const [x, z] of railPts) { const t = (x - mx) * nx + (z - mz) * nz; s0 = Math.min(s0, t); s1 = Math.max(s1, t); }
    const sides = [clipHalf(P, mx, mz, nx, nz, s1 + 4), clipHalf(P, mx, mz, -nx, -nz, -s0 + 4)].filter(C => C.length >= 6).sort((a, c) => area(c) - area(a));
    if (!sides.length || area(sides[0]) < Math.max(MIN_A, A * 0.3)) return no('rail');
    return accept({ ...b, P: sides[0], railCut: 1 });
  }
  const F = query(fixedGrid, bb).filter(([x, z]) => pip(x, z, P));
  if (F.length) {
    // 가장자리 몇 점이면(서울역 KTX 역사 앞 지하철 기둥 표지) 중심에서 그 점들 쪽으로 가장 가까운 점 3 m 앞에서 자른다
    if (b.spotCut) return no('bakedSpot');
    let dx = 0, dz = 0; for (const [x, z] of F) { dx += x - bb.cx; dz += z - bb.cz; }
    const L = Math.hypot(dx, dz); if (L < 1) return no('bakedSpot'); dx /= L; dz /= L;
    const e = Math.min(...F.map(([x, z]) => (x - bb.cx) * dx + (z - bb.cz) * dz)) - 3;
    const C = clipHalf(P, bb.cx, bb.cz, -dx, -dz, -e);
    if (C.length < 6 || area(C) < Math.max(MIN_A, A * 0.5)) return no('bakedSpot');
    return accept({ ...b, P: C, spotCut: 1 });
  }
  for (const o of picked) if (!(o.x1 < bb.x0 || o.x0 > bb.x1 || o.z1 < bb.z0 || o.z0 > bb.z1) && (pip(bb.cx, bb.cz, o.P) || pip(o.cx, o.cz, P))) return no('dupCandidate');
  picked.push({ ...b, ...bb, A });
  return true;
}

// 북촌 한옥 청크(worker-tables 19번 표, 건물 순번 마스크)는 건드리지 않는다
const HANOK_MASK = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/worker-tables.json'), 'utf8'))[19] || {};
for (const m of Object.values(manifest.chunks)) {
  if (m.kr || HANOK_MASK[`${m.tx},${m.tz}`]) continue;
  for (const b of nationalSlot(m.tx, m.tz)) accept(b);
}
picked.sort((a, b) => b.A - a.A);
console.log(`[gap-buildings] picked ${picked.length} (>= ${MIN_A} m2), total ${Math.round(picked.reduce((a, b) => a + b.A, 0))} m2; rejected`, why);
for (const p of picked.slice(0, 12)) console.log(`  h ${p.h} A ${Math.round(p.A)} at ${toLL(p.cx, p.cz).map(v => v.toFixed(5)).join(',')}`);
if (CHECK) process.exit(picked.length ? 1 : 0);
if (!picked.length) process.exit(0);

// 청크(중심이 든 청크) 끝에 덧붙이기
const byCk = new Map();
for (const p of picked) { const ck = `${Math.floor(p.cx / 500)},${Math.floor(p.cz / 500)}`; if (!chunks.has(ck) || HANOK_MASK[ck]) continue; (byCk.get(ck) || byCk.set(ck, []).get(ck)).push(p); }
const archTxt = fs.existsSync(ARCH) ? fs.readFileSync(ARCH, 'utf8') : '', archMap = archTxt ? JSON.parse(archTxt) : null;
let added = 0;
const extra = new Map(); // 청크 파일 -> 덧붙인 건물 수 (arch-map 배정 표에 0 = 미배정으로 늘림)
for (const [ck, list] of byCk) {
  const c = chunks.get(ck), d = c.dec;
  if (d.buildings.length + list.length > 65535) continue;
  const blds = [...d.buildings, ...list.map(p => ({ h: p.h, k: p.k, hEst: 1, flags: p.flags, pts: p.P }))];
  const buf = Buffer.from(encodeChunk(d.tx, d.tz, blds, d.roads));
  fs.writeFileSync(path.join(DIR, c.meta.file), buf);
  added += list.length;
  c.meta.bytes = buf.length; c.meta.b = blds.length;
  c.meta.maxH = Math.max(c.meta.maxH || 0, ...list.map(p => Math.round(p.h)));
  const dg = createHash('sha256').update(buf).digest(), ip = path.join(INST, `${d.tx}_${d.tz}.bin`);
  if (fs.existsSync(ip)) { const ib = fs.readFileSync(ip); ib.writeUInt16LE(blds.length, 14); dg.copy(ib, 16, 0, 32); fs.writeFileSync(ip, ib); }
  extra.set(c.meta.file, list.length);
  if (archMap?.chunks[c.meta.file]) archMap.chunks[c.meta.file].chunkSha256 = dg.toString('hex');
}
// arch-map 배정 표(건물마다 1바이트, 청크 순서대로 이어 붙임): 덧붙인 건물 자리에 0을 끼우고 offset, total, sha256을 다시 맞춘다
if (archMap) {
  const AS = path.join(path.dirname(ARCH), 'assignments.bin'), old = fs.readFileSync(AS), parts = [];
  let off = 0;
  for (const [file, ref] of Object.entries(archMap.chunks).sort(([, a], [, b]) => a.offset - b.offset || a.count - b.count)) {
    const n = extra.get(file) || 0;
    parts.push(old.subarray(ref.offset, ref.offset + ref.count), Buffer.alloc(n));
    ref.offset = off; ref.count += n; off += ref.count;
  }
  const nb = Buffer.concat(parts);
  fs.writeFileSync(AS, nb);
  archMap.total = nb.length; archMap.unassigned = (archMap.unassigned || 0) + [...extra.values()].reduce((a, b) => a + b, 0);
  archMap.sha256 = createHash('sha256').update(nb).digest('hex');
}
if (archMap) fs.writeFileSync(ARCH, JSON.stringify(archMap, null, archTxt.startsWith('{\n') ? 2 : 0) + (archTxt.endsWith('\n') ? '\n' : ''));
if (manifest.stats && 'buildings' in manifest.stats) manifest.stats.buildings += added;
fs.writeFileSync(MAN, JSON.stringify(manifest, null, manTxt.startsWith('{\n') ? (manTxt.startsWith('{\n  ') ? 2 : 1) : 0) + (manTxt.endsWith('\n') ? '\n' : ''));
console.log(`[gap-buildings] added ${added} buildings in ${byCk.size} chunks`);
