// 대한민국 전국 실시간 스트리밍 엔진 (1-Tier 2km HDEO, 2-Tier 10m HDEM, 3-Tier SKRB 브이월드+위성+상가 + OpenFreeMap 도로 → 500m SEOU)
import { ShapeUtils, Vector2 } from 'three';
import {
  CHUNK_SIZE, TERRAIN_TILE_SIZE, rnd,
  encodeChunk, decodeChunk, encodeTerrainTile, decodeTerrainOverview,
  RFLAG_BRIDGE, RFLAG_ONEWAY, BFLAG_GLASS, packRoofFlags, nearestRoofPaletteIndex,
} from './chunk-format.js';
import { pointInPoly as pip, segProj, sampleTri, lruG, lruCap, buildOvMesh, ovSeg, mkCv, KOREA_WORLD_BOUNDS } from './streamer.js';
import { detectSeoulDistrictStrict, SEOUL_HERO_LANDMARKS, heroLandmarkExclusion, overlapsHeroLandmark } from './districts.js';
export { KOREA_WORLD_BOUNDS };
export const KOREA_ATLAS_URL = 'data/korea-atlas.json';
export const KOREA_OVERVIEW_URL = 'data/korea-overview.bin';

const { min: Mn, max: Mx, floor: Mf, ceil: Mc, round: Mr, abs: Ma, hypot: Mh, PI, atan, exp, log, tan, cos, sin } = Math;
const TD = new TextDecoder();
const l2x = (lo, z) => (lo + 180) / 360 * (1 << z), l2y = (la, z) => { const r = la * PI / 180; return (1 - log(tan(r) + 1 / cos(r)) / PI) / 2 * (1 << z); };
const t2lo = (x, z) => x / (1 << z) * 360 - 180, t2la = (y, z) => { const n = PI - 2 * PI * y / (1 << z); return 180 / PI * atan(.5 * (exp(n) - exp(-n))); };
const rArea = r => { let s = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j] * r[i + 1] - r[i] * r[j + 1]; return s; };
const lruS = (m, k, v, c) => (m.delete(k), m.set(k, v), lruCap(m, c), v);
const ovl = (a, x0, z0, x1, z1, p = 0) => a.x1 >= x0 - p && a.x0 <= x1 + p && a.z1 >= z0 - p && a.z0 <= z1 + p;
const LAKE_CLS = new Set(['lake', 'pond', 'reservoir', 'basin']);
export const REGIONAL_BLDG_CAP = 1000;

export function computeLakeLevel(samples) {
  const v = [];
  for (let i = 0; i < samples.length; i++) { const h = samples[i]; if (h > .25 && h < 2500) v.push(h); }
  if (!v.length) return 1.6;
  v.sort((a, b) => a - b);
  const n = v.length, q25 = v[Mf(n * .25)], q50 = v[Mf(n * .5)], lo = q25 - Mx(2.2, (q50 - q25) * 1.4);
  let s = 0; while (s < n - 1 && v[s] < lo) s++;
  const m = n - s;
  return Mr(Mx(.6, v[Mn(n - 1, s + Mf(m * .25))] - .15) * 10) * .1;
}

export function clipTriRect(ax, az, bx, bz, cx, cz, x0, z0, x1, z1) {
  let poly = [ax, az, bx, bz, cx, cz];
  const edges = [
    [v => v >= x0, (a, b, c, d) => [x0, b + (d - b) * (x0 - a) / (c - a)], 0],
    [v => v <= x1, (a, b, c, d) => [x1, b + (d - b) * (x1 - a) / (c - a)], 0],
    [v => v >= z0, (a, b, c, d) => [a + (c - a) * (z0 - b) / (d - b), z0], 1],
    [v => v <= z1, (a, b, c, d) => [a + (c - a) * (z1 - b) / (d - b), z1], 1],
  ];
  for (const [inside, isect, k] of edges) {
    if (poly.length < 6) return null;
    const out = [];
    for (let i = 0, n = poly.length; i < n; i += 2) {
      const j = (i + 2) % n, sx = poly[i], sz = poly[i + 1], ex = poly[j], ez = poly[j + 1];
      const sIn = inside(k ? sz : sx), eIn = inside(k ? ez : ex);
      if (sIn && eIn) out.push(ex, ez);
      else if (sIn) out.push(...isect(sx, sz, ex, ez));
      else if (eIn) { out.push(...isect(sx, sz, ex, ez)); out.push(ex, ez); }
    }
    poly = out;
  }
  return poly.length >= 6 ? poly : null;
}

export function triangulateLakePoly(outers, holes, lakeY, clipRect, outPos = [], outIdx = []) {
  const [rx0, rz0, rx1, rz1] = clipRect;
  const toV2 = pts => {
    const a = [];
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i], z = pts[i + 1];
      if (!a.length || a[a.length - 1].x !== x || a[a.length - 1].y !== z) a.push(new Vector2(x, z));
    }
    if (a.length > 2 && a[0].x === a[a.length - 1].x && a[0].y === a[a.length - 1].y) a.pop();
    return a;
  };
  for (const or of outers) {
    if (or.x1 < rx0 || or.x0 > rx1 || or.z1 < rz0 || or.z0 > rz1) continue;
    const contour = toV2(or.pts);
    if (contour.length < 3) continue;
    const hList = [];
    for (const hr of holes || []) {
      if (hr.x0 < or.x0 - .2 || hr.x1 > or.x1 + .2 || hr.z0 < or.z0 - .2 || hr.z1 > or.z1 + .2) continue;
      let ok = false;
      for (let k = 0; k < hr.pts.length; k += 2) if (pip(hr.pts[k], hr.pts[k + 1], or.pts)) { ok = true; break; }
      if (ok) { const hv = toV2(hr.pts); if (hv.length >= 3) hList.push(hv); }
    }
    const faces = ShapeUtils.triangulateShape(contour, hList);
    if (!faces.length) continue;
    const all = hList.length ? contour.concat(...hList) : contour;
    for (let f = 0; f < faces.length; f++) {
      const tri = faces[f], A = all[tri[0]], B = all[tri[1]], C = all[tri[2]];
      if (!A || !B || !C) continue;
      let ax = A.x, az = A.y, bx = B.x, bz = B.y, cx = C.x, cz = C.y;
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (Ma(ny) < 1e-4) continue;
      if (ny < 0) { const tx = bx, tz = bz; bx = cx; bz = cz; cx = tx; cz = tz; }
      const clipped = clipTriRect(ax, az, bx, bz, cx, cz, rx0, rz0, rx1, rz1);
      if (!clipped) continue;
      const base = outPos.length / 3, nv = clipped.length >> 1;
      for (let i = 0; i < clipped.length; i += 2) outPos.push(clipped[i], lakeY, clipped[i + 1]);
      for (let i = 1; i + 1 < nv; i++) outIdx.push(base, base + i, base + i + 1);
    }
  }
  return { pos: outPos, idx: outIdx };
}
const fetchR = async (u, s, ms) => {
  let r = await fetch(u, s ? { signal: s } : undefined);
  if (!r.ok && r.status !== 404) { await new Promise(f => setTimeout(f, ms)); r = await fetch(u, s ? { signal: s } : undefined); }
  return r;
};

export function decodeMVT(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = 0;
  const vr = () => { let v = 0, s = 0, b; do { b = u8[p++]; v += (b & 127) * 2 ** s; s += 7; } while (b & 128); return v; };
  const zz = n => (n >>> 1) ^ -(n & 1), str = n => TD.decode(u8.subarray(p, p += n));
  const skip = w => { if (w === 0) vr(); else if (w === 1) p += 8; else if (w === 2) { const n = vr(); p += n; } else if (w === 5) p += 4; };
  const rdV = end => {
    let v = null;
    while (p < end) {
      const t = vr(), f = t >>> 3;
      if (f === 1) v = str(vr());
      else if (f === 2) { v = dv.getFloat32(p, true); p += 4; }
      else if (f === 3) { v = dv.getFloat64(p, true); p += 8; }
      else if (f === 4 || f === 5) v = vr();
      else if (f === 6) v = zz(vr());
      else if (f === 7) v = !!vr();
      else skip(t & 7);
    }
    return v;
  };
  const layers = {};
  while (p < u8.length) {
    const t = vr(); if (t >>> 3 !== 3) { skip(t & 7); continue; }
    const lEnd = vr() + p, keys = [], vals = [], feats = []; let name = '', extent = 4096;
    while (p < lEnd) {
      const lt = vr(), lf = lt >>> 3;
      if (lf === 1) name = str(vr()); else if (lf === 2) { const fe = vr() + p; feats.push([p, fe]); p = fe; }
      else if (lf === 3) keys.push(str(vr())); else if (lf === 4) vals.push(rdV(vr() + p)); else if (lf === 5) extent = vr(); else skip(lt & 7);
    }
    layers[name] = { extent, keys, vals, feats };
  }
  return name => (layers[name]?.feats || []).map(([f0, fEnd]) => {
    const L = layers[name]; p = f0; let type = 0, t0 = 0, t1 = 0, g0 = 0, g1 = 0;
    while (p < fEnd) {
      const ft = vr(), ff = ft >>> 3;
      if (ff === 2) { const n = vr(); t0 = p; t1 = p += n; } else if (ff === 3) type = vr(); else if (ff === 4) { const n = vr(); g0 = p; g1 = p += n; } else skip(ft & 7);
    }
    const props = {}, rings = [];
    for (p = t0; p < t1;) props[L.keys[vr()]] = L.vals[vr()];
    for (let cx = 0, cy = 0, cur = null, _ = (p = g0); p < g1; void _) {
      const ci = vr(), cmd = ci & 7, cnt = ci >>> 3;
      if (cmd === 1 || cmd === 2) for (let i = 0; i < cnt; i++) { cx += zz(vr()); cy += zz(vr()); if (cmd === 1) rings.push(cur = [cx, cy]); else cur.push(cx, cy); }
      else if (cmd === 7 && cur?.length >= 4 && (cur[0] !== cur.at(-2) || cur[1] !== cur.at(-1))) cur.push(cur[0], cur[1]);
    }
    return { type, props, rings, extent: L.extent };
  });
}

// Smooth value noise in [-1, 1] with wavelength L metres (land cover edge warp; deterministic so tiles agree at seams).
const lcH = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 2147483648 - 1; };
export function lcWarp(x, z, L) {
  const u = x / L, v = z / L, i = Mf(u), j = Mf(v), fu = u - i, fv = v - j, su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
  const a = lcH(i, j), b = lcH(i + 1, j), c = lcH(i, j + 1), d = lcH(i + 1, j + 1);
  return (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv;
}
// MVT land use/cover code (korea-atlas cfg lu, lc, lcs) -> terrain cover. 3 commercial, 6 industrial, 7 civic, 11 residential stay paved (0).
// Satellite ground class (scripts/build-korea-school-grounds.py) -> cover: 1 masato, 2 turf, 3 plants, 4 paved yard, 5 tartan,
// 6 asphalt parking, 7 stone plaza, 8 built-up lawn, 9 gravel or dirt parking, 10 built-up tree group (8 and 10 only over plain urban ground),
// 20 + k asphalt parking with stall lines in direction k -> cover 16 + k (chunk-format COVER_COL)
const SG_COV = [0, 4, 2, 5, 0, 13, 14, 6, 2, 12, 15];
const ZK_COV = { 1: 1, 2: 2, 4: 5, 8: 8, 9: 9, 10: 10, 21: 11 };
// Shore ground: low land within 30 m of open sea (beaches) and natural grass within 10 m of rivers becomes sand (cover 8).
// Cells within 6 m of a building footprint stay paved (ports, seawall promenades); steep coastal cells keep rock/forest.
// River banks on the 10 m grid followed 10 m to 40 m map/WorldCover cells, so banks and bars read as stair steps from the air.
// A majority vote over the 5x5 disk (radius 20 m) rounds them into curves: river cells (inland, not lakes) with too few river
// neighbours go back to grass, natural land cells mostly surrounded by river join it. Urban ground and buildings never flood.
// [BLDG-A] V57 only open ground floods (SMOOTH_FLOOD: grass, sand, bare; the stair steps sit there): forest, wetland and crop bars are
//   WorldCover land, and the vote ate their tips (Gapcheon 36.44801,127.39029: 13 forest and 20 crop cells of a bar under the
//   estimated riverside path, a 28 m run off the bank; tests/regional-river-parks-bank.mjs). Cells the neighbour tile also holds
//   (index < SMOOTH_EDGE or > n - 1 - SMOOTH_EDGE: the halo 0, 1 and the shared drawn cells 2 to 4) never change, so both tiles keep
//   the same water on their drawn shared edge (the halo inputs differ between tiles; tests/korea-offline-rivers.mjs, Gapcheon seam), and
//   every vote reads only this tile's drawn cells.
export const SMOOTH_FLOOD = new Set([2, 8, 12]), SMOOTH_EDGE = 5;
export function smoothRiver(n, cover, heights, inlandW, lakeYG, bltM) {
  const N = n * n, R = new Uint8Array(N);
  for (let q = 0; q < N; q++) R[q] = cover[q] === 3 && inlandW[q] && lakeYG[q] < -1e8 ? 1 : 0;
  for (let j = SMOOTH_EDGE; j < n - SMOOTH_EDGE; j++) for (let i = SMOOTH_EDGE; i < n - SMOOTH_EDGE; i++) {
    const q = j * n + i; let c = 0, t = 0, hw = 0, hl = 0;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
      if (a * a + b * b > 5) continue;
      const p = q + b * n + a; t++;
      if (R[p]) { c++; hw += heights[p]; } else hl += heights[p];
    }
    if (R[q] && c * 2 < t && c < t) { cover[q] = 2; inlandW[q] = 0; heights[q] = Math.max(heights[q], hl / (t - c)); }
    else if (!R[q] && c * 2 > t && !bltM[q] && SMOOTH_FLOOD.has(cover[q])) { cover[q] = 3; inlandW[q] = 1; heights[q] = Math.min(heights[q], hw / c); }
  }
}
export function shoreSand(n, cover, heights, inlandW, lakeYG, bltM, lcW = null, R = 3) {
  const N = n * n, dS = new Uint8Array(N).fill(255), dR = new Uint8Array(N).fill(255), dW = new Uint8Array(N).fill(255), qu = new Int32Array(N);
  const bfs = (d, seed, lim) => {
    let h = 0, t = 0;
    for (let q = 0; q < N; q++) if (seed(q)) { d[q] = 0; qu[t++] = q; }
    while (h < t) {
      const q = qu[h++], i = q % n, nd = d[q] + 1; if (nd > lim) continue;
      for (const p of [i > 0 ? q - 1 : -1, i < n - 1 ? q + 1 : -1, q - n, q + n]) if (p >= 0 && p < N && d[p] > nd && cover[p] !== 3) { d[p] = nd; qu[t++] = p; }
    }
  };
  bfs(dS, q => cover[q] === 3 && !inlandW[q], 8);
  bfs(dR, q => cover[q] === 3 && inlandW[q] && lakeYG[q] < -1e8, 1);
  if (lcW) bfs(dW, q => lcW[q] || cover[q] === 3, 8);
  for (let q = 0; q < N; q++) {
    if (bltM[q]) continue;
    const c = cover[q];
    if ((dS[q] <= R && heights[q] < 7 && (c === 0 || c === 2 || c === 12)) || (c === 12 && Mn(dS[q], dW[q]) <= 8 && heights[q] < 12) || (dR[q] <= 1 && (c === 2 || c === 12))) cover[q] = 8;
  }
  return cover;
}

// Regional roads (r_*.bin, Juso road-name map) carry no alleys, service lanes or footpaths; Seoul chunks have them from OSM.
// Add the OSM vector-tile ways of class 4..7 (already fetched for buildings) only where no official road ribbon lies (width = class default, estimated).
// A run that meets an official road keeps its first covered point so the alley still joins the street.
export function minorRoadsFill(base, mvts, tx, tz) {
  const C = 32, G = new Map(), gk = (x, z) => Mf(x / C) * 100003 + Mf(z / C), out = [], seen = new Set();
  for (const { w, pts: P } of base) for (let i = 0; i + 3 < P.length; i += 2) {
    const ax = P[i], az = P[i + 1], bx = P[i + 2], bz = P[i + 3], e = w * .5 + 9;
    for (let gx = Mf((Mn(ax, bx) - e) / C); gx <= Mf((Mx(ax, bx) + e) / C); gx++)
      for (let gz = Mf((Mn(az, bz) - e) / C); gz <= Mf((Mx(az, bz) + e) / C); gz++) { const k = gx * 100003 + gz; (G.get(k) || G.set(k, []).get(k)).push([ax, az, bx, bz, w * .5]); }
  }
  // footways get a wider margin: OSM sidewalks drawn beside a road would double the worker's own sidewalk strip
  const cov = (x, z, hw, m) => (G.get(gk(x, z)) || []).some(s => segProj(x, z, s[0], s[1], s[2], s[3])[3] < (s[4] + hw + m) ** 2);
  for (const m of mvts) for (const r of m.r) {
    if (r.c < 4 || r.c > 7) continue;
    const P = r.pts, hw = r.w * .5, mg = r.c > 5 ? 4.5 : 1.5;
    let run = null, last = null;
    const flush = () => {
      if (run?.length >= 4) { let L = 0; for (let i = 2; i < run.length; i += 2) L += Mh(run[i] - run[i - 2], run[i + 1] - run[i - 1]); if (L >= 6) out.push({ c: r.c, w: r.w, flags: r.fl, pts: run }); }
      run = null;
    };
    for (let i = 0; i + 3 < P.length; i += 2) {
      const ax = P[i], az = P[i + 1], bx = P[i + 2], bz = P[i + 3], mx = (ax + bx) * .5, mz = (az + bz) * .5, sk = `${r.c}:${Mr(mx * 2)},${Mr(mz * 2)}`;
      if (Mf(mx / CHUNK_SIZE) !== tx || Mf(mz / CHUNK_SIZE) !== tz || seen.has(sk)) { flush(); last = null; continue; }
      seen.add(sk);
      for (let k = last ? 1 : 0, st = Mx(1, Mc(Mh(bx - ax, bz - az) / 3)); k <= st; k++) {
        const px = ax + (bx - ax) * k / st, pz = az + (bz - az) * k / st, c = cov(px, pz, hw, mg);
        if (!c) { if (!run) run = last?.c ? [last.x, last.z, px, pz] : [px, pz]; else if (k === st) run.push(px, pz); }
        else if (run) { run.push(px, pz); flush(); }
        last = { x: px, z: pz, c };
      }
    }
    flush();
  }
  return out;
}

// [BLDG-B] Regional chunk roads cross without a shared vertex (Juso lines), so chunk-worker painted crosswalk pads and stop lines only at
// the few junctions that happened to share one (21 % of estimated signal junctions at Seomyeon, 32 % at Banwoldang). Citizens cross a road
// only over sidewalk or crosswalk pads (sidewalkAt(x, z, 2), public/npc/npc.js), so they could not cross at most regional junctions.
// Put a shared vertex where at-grade roads of class 1..4 cross and snap T junction ends, with the same noderizeWays the traffic graph uses
// (public/traffic-ext/regional.js, outside the bundle, loaded once). Bridges, class 0 and minor ways (class 5+) are left as they are.
let rxK = null;
// line points from offset o without vertices closer than 0.25 m to the previous kept one; the exact end point is kept (it may be a
// junction vertex shared with other lines); a line that collapses to one point comes back with 2 coordinates (dropped by the caller)
const dropTiny = (a, o = 0) => {
  const p = [a[o], a[o + 1]], n = a.length;
  for (let j = o + 2; j + 1 < n; j += 2) if (Mh(a[j] - p[p.length - 2], a[j + 1] - p[p.length - 1]) >= .25) p.push(a[j], a[j + 1]);
  if (p.length > 2 && (p[p.length - 2] !== a[n - 2] || p[p.length - 1] !== a[n - 1])) {
    p.length -= 2;
    while (p.length > 2 && Mh(a[n - 2] - p[p.length - 2], a[n - 1] - p[p.length - 1]) < .25) p.length -= 2;
    p.push(a[n - 2], a[n - 1]);
  }
  return p;
};
const nodeRoads = async roads => {
  rxK ||= import(/* @vite-ignore */ (typeof document < 'u' ? new URL('traffic-ext/regional.js', document.baseURI) : new URL(['..', 'public', 'traffic-ext', 'regional.js'].join('/'), import.meta.url)).href).catch(() => null);
  const rx = await rxK, J = [], keep = [];
  if (!rx) return roads;
  for (const r of roads) (r.c >= 1 && r.c <= 4 && !(r.flags & RFLAG_BRIDGE) && r.pts.length >= 4 ? J : keep).push(r);
  if (J.length < 2) return roads;
  const [A, O] = rx.noderizeWays(J.map(r => [r.c, r.w, ...r.pts]), J);
  // [BLDG-B] drop a vertex within 0.25 m of the previous one: noderizeWays puts a crossing or T junction point on a vertex the line
  // already has (the other line's segment ends there), and the zero-length segments gave the worker degenerate ribbon and junction
  // triangles (patchy junction surface, Seomyeon 35.15767,129.05908, gpu-a 1211-d)
  return keep.concat(A.map((a, i) => ({ ...O[i], pts: dropTiny(a, 2) })).filter(r => r.pts.length >= 4));
};
export function createKoreaStreamer({ scene, manifest, assetUrl, seoulOv, seoulTilesByNum, terrainDetailInstaller }) {
  const O = manifest.origin, KB = KOREA_WORLD_BOUNDS;
  const toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz], toLL = (x, z) => [O.lat - z / O.kz, O.lon + x / O.kx];
  let kov = null, atlas = null, horizon = null, mvtTpl = null, tplP = null, gHex = 0, sCtx = null;
  let hanokXZ = [], roadR = [], poiR = [], luR = [], urls = ['', ''], roofP = [[1, 2, 6, 8, 9, 15], [1, 3, 4, 5, 10, 14]];
  const demC = new Map(), demI = new Map(), mvtC = new Map(), mvtI = new Map(), chC = new Map(), chI = new Map(), mC = new Map(), mI = new Map(), mSet = new Set(), rC = new Map(), rI = new Map(), rSet = new Set(), lakeC = new Map(), lakeYC = new Map(), regXZ = [], placeXZ = [], lcSet = new Set(), lcC = new Map(), lcI = new Map(), sgSet = new Set(), sgC = new Map(), sgI = new Map();

  const getCtx = () => sCtx ||= typeof OffscreenCanvas < 'u'
    ? new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true })
    : typeof document < 'u' ? mkCv(256, 256, { willReadFrequently: true })[1] : null;

  const roadSpec = (c = '', s = '', r) => {
    const t = `${c} ${s}`.toLowerCase();
    for (const [re, cls, w, rw] of roadR) if (re.test(t)) return cls < 0 ? null : [cls, r ? rw : w];
    return [4, 6.8];
  };
  const poiCat = (c = '', s = '') => { const i = poiR.findIndex(r => r.test(`${c} ${s}`.toLowerCase())); return i < 0 ? 5 : i; };

  // 2 km 격자 원거리 판은 해안 꼭짓점이 바다 쪽으로 1 km 넘게 번져, 섬,해안 앞바다에 평평한 초록 판이 깔렸다.
  // 낮은 해안 꼭짓점(바다 이웃 3칸 이상, 15 m 미만)은 원거리 판에서만 바다로 내린다 (가까운 해안선은 상세 타일이 그린다).
  function horizonOv(ov) {
    const { nx, nz } = ov, cv = ov.cover.slice(), h = ov.heights.slice();
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const q = j * nx + i; if (ov.cover[q] === 3 || ov.heights[q] >= 15) continue;
      let n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if ((di || dj) && a >= 0 && b >= 0 && a < nx && b < nz && ov.cover[b * nx + a] === 3) n++; }
      if (n >= 3) { cv[q] = 3; h[q] = 0; }
    }
    return { ...ov, cover: cv, heights: h };
  }
  function buildHorizon(ov) {
    if (!scene || !ov) return null;
    ov = horizonOv(ov);
    const qW = ov.nx - 1, qH = ov.nz - 1, sq = new Uint8Array(qW * qH);
    const r = buildOvMesh(scene, ov, {
      kr: 1, em: gHex, hook: terrainDetailInstaller, name: atlas?.cfg?.k?.[17] || 'korea-horizon-skirt',
      mask: seoulOv && (idx => {
        const sX0 = seoulOv.x0 + 1e3, sX1 = seoulOv.x0 + (seoulOv.nx - 1) * seoulOv.cell - 1e3, sZ0 = seoulOv.z0 + 1e3, sZ1 = seoulOv.z0 + (seoulOv.nz - 1) * seoulOv.cell - 1e3;
        for (let j = 0; j < qH; j++) for (let i = 0; i < qW; i++) {
          const qx = ov.x0 + i * ov.cell, qz = ov.z0 + j * ov.cell;
          if (qx >= sX0 && qx + ov.cell <= sX1 && qz >= sZ0 && qz + ov.cell <= sZ1) { const q = j * qW + i; sq[q] = 1; idx.fill(0, q * 6, q * 6 + 6); }
        }
      }),
    });
    return { ...r, qW, qH, sq, mT: new Set(), qC: new Uint8Array(qW * qH) };
  }

  function setTileMasked(tx, tz, masked) {
    const h = horizon; if (!h) return;
    const k = tx * 65536 + tz; if (masked === h.mT.has(k)) return;
    masked ? h.mT.add(k) : h.mT.delete(k);
    const qi = Mf((tx * TERRAIN_TILE_SIZE + 500 - h.x0) / h.cell), qj = Mf((tz * TERRAIN_TILE_SIZE + 500 - h.z0) / h.cell);
    if (qi < 0 || qi >= h.qW || qj < 0 || qj >= h.qH) return;
    const q = qj * h.qW + qi; if (h.sq[q]) return;
    const prev = h.qC[q], next = h.qC[q] = Mx(0, prev + (masked ? 1 : -1));
    if ((prev >= 4) === (next >= 4)) return;
    ovSeg(h, q * 6, 6, next >= 4);
    h.iA.needsUpdate = true;
  }

  const readyP = Promise.all([
    fetch(assetUrl(KOREA_OVERVIEW_URL)).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
    fetch(assetUrl(KOREA_ATLAS_URL)).then(r => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([ovBuf, at]) => {
    if (at) {
      atlas = at; const C = at.cfg;
      if (C) {
        hanokXZ = C.hanok.map(([la, lo, r]) => [...toXZ(la, lo), r * r]); urls = C.urls; roofP = C.roof;
        roadR = C.road.map(([re, ...a]) => [new RegExp(re), ...a]); poiR = C.poi.map(re => new RegExp(re)); luR = C.lu.map(([re, k]) => [new RegExp(re), k]);
      }
      for (const [sido, sigungu, la, lo, rKm] of at.regions || []) { const [x, z] = toXZ(la, lo); regXZ.push({ sido, sigungu, lat: la, lon: lo, x, z, rM: (rKm || 8) * 1e3 }); }
      for (const [name, sub, kind, la, lo] of at.places || []) { const [x, z] = toXZ(la, lo); placeXZ.push({ name, sub, kind, lat: la, lon: lo, x, z }); }
      const mt = at.mTiles || []; for (let i = 0; i < mt.length; i += 2) mSet.add(`${mt[i]}_${mt[i + 1]}`);
      const lt = at.lcTiles || []; for (let i = 0; i < lt.length; i += 2) lcSet.add(`${lt[i]}_${lt[i + 1]}`);
      const st = at.sgTiles || []; for (let i = 0; i < st.length; i += 2) sgSet.add(`${st[i]}_${st[i + 1]}`);
      const rt = at.rTiles || []; for (let i = 0; i < rt.length; i += 2) rSet.add(`${rt[i]}_${rt[i + 1]}`);
    }
    if (ovBuf) horizon = buildHorizon(kov = decodeTerrainOverview(ovBuf));
    return { kov, atlas };
  });

  const macroHeightAt = (x, z) => !kov || x < kov.x0 || z < kov.z0 || x > kov.x0 + (kov.nx - 1) * kov.cell || z > kov.z0 + (kov.nz - 1) * kov.cell ? 0 : sampleTri(kov.heights, kov.nx, kov.nz, kov.x0, kov.z0, kov.cell, x, z);
  const macroCoverAt = (x, z) => { if (!kov) return 3; const i = Mr((x - kov.x0) / kov.cell), j = Mr((z - kov.z0) / kov.cell); return i < 0 || j < 0 || i >= kov.nx || j >= kov.nz ? 3 : kov.cover[j * kov.nx + i]; };
  const inKoreaTile = (tx, tz) => { const x = tx * TERRAIN_TILE_SIZE, z = tz * TERRAIN_TILE_SIZE; return x >= KB.x0 && x < KB.x1 && z >= KB.z0 && z < KB.z1; };
  const hasLandChunk = (tx, tz) => {
    const cx = tx * CHUNK_SIZE + 250, cz = tz * CHUNK_SIZE + 250;
    if (cx < KB.x0 || cx > KB.x1 || cz < KB.z0 || cz > KB.z1) return false;
    if (!kov) return true;
    const ci = Mr((cx - kov.x0) / kov.cell), cj = Mr((cz - kov.z0) / kov.cell);
    for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
      const i = ci + di, j = cj + dj; if (i >= 0 && j >= 0 && i < kov.nx && j < kov.nz && kov.cover[j * kov.nx + i] !== 3) return true;
    }
    const mc = mC.get(`${tx >> 5}_${tz >> 5}`), sl = ((tz & 31) << 5) | (tx & 31);
    return !!(mc && mc.dv.getUint32(8 + sl * 4, true) > mc.dv.getUint32(4 + sl * 4, true));
  };

  const cached = (cMap, iMap, k, fn) => {
    const h = lruG(cMap, k); if (h !== undefined) return Promise.resolve(h);
    let p = iMap.get(k); if (!p) iMap.set(k, p = fn().finally(() => iMap.delete(k))); return p;
  };
  const fetchMacro = (cMap, iMap, set, pfx, magic, gx, gz) => {
    const mk = `${gx}_${gz}`;
    return !set.has(mk) ? Promise.resolve(null) : cached(cMap, iMap, mk, async () => {
      try {
        const r = await fetchR(assetUrl(`korea/${pfx}_${mk}.bin`), null, 240);
        if (!r.ok) return r.status === 404 ? lruS(cMap, mk, null, 18) : null;
        const ab = await new Response(new Blob([await r.arrayBuffer()]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
        const dv = new DataView(ab);
        return dv.byteLength >= 4104 && dv.getUint32(0, true) === magic ? lruS(cMap, mk, { u8: new Uint8Array(ab), dv }, 18) : null;
      } catch { return null; }
    });
  };
  // ESA WorldCover 2021 (CC BY 4.0) land cover baked to 16 km tiles at 40 m (scripts/build-korea-landcover.py), 255 = no data
  const getLc = (gx, gz) => {
    const mk = `${gx}_${gz}`;
    return !lcSet.has(mk) ? Promise.resolve(null) : cached(lcC, lcI, mk, async () => {
      try {
        const r = await fetchR(assetUrl(`korea/lc_${mk}.bin`), null, 240); if (!r.ok) return r.status === 404 ? lruS(lcC, mk, null, 12) : null;
        const u8 = new Uint8Array(await new Response(new Blob([await r.arrayBuffer()]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        return u8.length >= 8 && new DataView(u8.buffer).getUint32(0, true) === 0x434c4b53 ? lruS(lcC, mk, { gx, gz, n: u8[4] | u8[5] << 8, cell: u8[6] | u8[7] << 8, u8 }, 12) : null;
      } catch { return null; }
    });
  };
  // School and pitch ground classes read from Sentinel-2 (scripts/build-korea-school-grounds.py): 16 km tiles, 10 m points, 0 = none
  const getSg = (gx, gz) => {
    const mk = `${gx}_${gz}`;
    return !sgSet.has(mk) ? Promise.resolve(null) : cached(sgC, sgI, mk, async () => {
      try {
        const r = await fetchR(assetUrl(`korea/sg_${mk}.bin`), null, 240); if (!r.ok) return r.status === 404 ? lruS(sgC, mk, null, 6) : null;
        const u8 = new Uint8Array(await new Response(new Blob([await r.arrayBuffer()]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
        return u8.length >= 8 && new DataView(u8.buffer).getUint32(0, true) === 0x47534b53 ? lruS(sgC, mk, { gx, gz, n: u8[4] | u8[5] << 8, u8 }, 6) : null;
      } catch { return null; }
    });
  };
  const getMacro = (gx, gz) => fetchMacro(mC, mI, mSet, 'm', 0x42524b53, gx, gz);
  const getRoadMacro = (gx, gz) => fetchMacro(rC, rI, rSet, 'r', 0x52524b53, gx, gz);
  const readRoadSlot = async (tx, tz) => {
    await readyP;
    const m = await getRoadMacro(tx >> 5, tz >> 5); if (!m) return null;
    const { u8, dv } = m, sl = ((tz & 31) << 5) | (tx & 31), o0 = dv.getUint32(4 + sl * 4, true), o1 = dv.getUint32(8 + sl * 4, true);
    if (o1 <= o0 + 2) return null;
    let o = o0; const ox = tx * CHUNK_SIZE + 250, oz = tz * CHUNK_SIZE + 250, nr = dv.getUint16(o, true), out = new Array(nr); o += 2;
    for (let k = 0; k < nr; k++) {
      const c = u8[o++], flags = u8[o++], w = dv.getUint16(o, true) * .1, np = dv.getUint16(o + 2, true), pts = new Array(np * 2); o += 4;
      for (let i = 0; i < np * 2; i += 2, o += 4) { pts[i] = ox + dv.getInt16(o, true) * .1; pts[i + 1] = oz + dv.getInt16(o + 2, true) * .1; }
      out[k] = { c, w, flags, pts };
    }
    return out;
  };
  const readSlot = async (tx, tz) => {
    await readyP;
    const m = await getMacro(tx >> 5, tz >> 5); if (!m) return null;
    const { u8, dv } = m, sl = ((tz & 31) << 5) | (tx & 31), o0 = dv.getUint32(4 + sl * 4, true), o1 = dv.getUint32(8 + sl * 4, true);
    if (o1 <= o0 + 2) return null;
    let o = o0; const cx0 = tx * CHUNK_SIZE, cz0 = tz * CHUNK_SIZE, dc = (q, b) => Mr((b - 250 + q / 64) * 10) * .1;
    const nb = dv.getUint16(o, true), blds = new Array(nb); o += 2;
    for (let k = 0; k < nb; k++) {
      const hd = dv.getUint16(o, true), h8 = u8[o + 2], ay = u8[o + 3], nv = hd & 15, kd = hd >>> 4 & 7; o += 4;
      const h = h8 <= 180 ? Mx(3.5, h8 * .5) : 90 + (h8 - 180) * 5, flags = packRoofFlags(hd >>> 7 & 1 ? BFLAG_GLASS : 0, hd >>> 8 & 15);
      let pts, cx = 0, cz = 0, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      if (!nv) {
        cx = dc(dv.getUint16(o, true), cx0); cz = dc(dv.getUint16(o + 2, true), cz0);
        const hw = u8[o + 4] * .25, hd2 = u8[o + 5] * .25, a = ay * PI / 256, ux = cos(a) * hw, uz = sin(a) * hw, nx = -sin(a) * hd2, nz = cos(a) * hd2; o += 6;
        pts = [cx - ux - nx, cz - uz - nz, cx + ux - nx, cz + uz - nz, cx + ux + nx, cz + uz + nz, cx - ux + nx, cz - uz + nz];
        for (let i = 0; i < 8; i += 2) { x0 = Mn(x0, pts[i]); x1 = Mx(x1, pts[i]); z0 = Mn(z0, pts[i + 1]); z1 = Mx(z1, pts[i + 1]); }
      } else {
        pts = new Array(nv * 2);
        for (let i = 0; i < nv * 2; i += 2, o += 4) {
          const px = pts[i] = dc(dv.getUint16(o, true), cx0), pz = pts[i + 1] = dc(dv.getUint16(o + 2, true), cz0);
          cx += px; cz += pz; x0 = Mn(x0, px); x1 = Mx(x1, px); z0 = Mn(z0, pz); z1 = Mx(z1, pz);
        }
        cx /= nv; cz /= nv;
      }
      blds[k] = { h, k: kd, flags, pts, cx, cz, x0, z0, x1, z1, a: (x1 - x0) * (z1 - z0) };
    }
    const ns = o < o1 ? u8[o++] : 0, signs = [];
    for (let k = 0; k < ns && o + 6 <= o1; k++) {
      const sx = dc(dv.getUint16(o, true), cx0), sz = dc(dv.getUint16(o + 2, true), cz0), ct = u8[o + 4], ln = u8[o + 5]; o += 6;
      if (o + ln <= o1) signs.push([sx, sz, 0, ct, TD.decode(u8.subarray(o, o += ln))]);
    }
    return { blds, signs };
  };

  const tileLoop = (x0, z0, x1, z1, z, fn) => {
    const [laN, loW] = toLL(x0, z0), [laS, loE] = toLL(x1, z1), out = [];
    for (let mx = Mf(l2x(loW, z)), m1 = Mf(l2x(loE, z)); mx <= m1; mx++)
      for (let my = Mf(l2y(laN, z)), y1 = Mf(l2y(laS, z)); my <= y1; my++) out.push(fn(mx, my));
    return out;
  };

  const getH16 = (z, mx, my, sig) => cached(demC, demI, `${z}/${mx}/${my}`, async () => {
    try {
      const ctx = getCtx(); if (!ctx || typeof createImageBitmap > 'u' || !urls[1]) return null;
      const res = await fetchR(`${urls[1]}${z}/${mx}/${my}.png`, sig, 220);
      if (!res.ok) return res.status === 404 ? lruS(demC, `${z}/${mx}/${my}`, null, 96) : null;
      const bmp = await createImageBitmap(await res.blob());
      ctx.clearRect(0, 0, 256, 256); ctx.drawImage(bmp, 0, 0); bmp.close?.();
      const d = ctx.getImageData(0, 0, 256, 256).data, h16 = new Int16Array(65536);
      for (let i = 0, p = 0; i < 65536; i++, p += 4) h16[i] = Mx(-500, Mn(32700, Mr((d[p] * 256 + d[p + 1] + d[p + 2] / 256 - 32768) * 10)));
      return lruS(demC, `${z}/${mx}/${my}`, h16, 96);
    } catch (e) { if (e?.name === 'AbortError') throw e; return null; }
  });

  const sampleH16 = (tm, z, la, lo) => {
    const fx = l2x(lo, z), fy = l2y(la, z), mx = Mf(fx), my = Mf(fy), h16 = tm.get(`${mx}_${my}`); if (!h16) return null;
    const px = Mn(255, Mx(0, (fx - mx) * 256 - .5)), py = Mn(255, Mx(0, (fy - my) * 256 - .5));
    const x0 = Mf(px), y0 = Mf(py), x1 = Mn(255, x0 + 1), y1 = Mn(255, y0 + 1), u = px - x0, v = py - y0, g = (x, y) => h16[y * 256 + x] * .1;
    return (g(x0, y0) * (1 - u) + g(x1, y0) * u) * (1 - v) + (g(x0, y1) * (1 - u) + g(x1, y1) * u) * v;
  };

  // [BLDG-B] nameRev: count of loaded tiles that brought road names; src/traffic/index.js re-picks the regional signal plates when it
  // changes (a plate placed before its tile loaded stayed hidden: gpu-a shots-1213-x, 0 OSM-named plates in the browser)
  let nameRev = 0;
  const getMvt = (mx, my, sig) => cached(mvtC, mvtI, `${mx}_${my}`, async () => {
    try {
      const tpl = mvtTpl || await (tplP ||= urls[0] ? fetch(urls[0]).then(r => (r.ok ? r.json() : null)).then(j => (mvtTpl = j?.tiles?.[0] || null)).catch(() => null) : null);
      if (!tpl) return null;
      const res = await fetchR(tpl.replace('{z}', 14).replace('{x}', mx).replace('{y}', my), sig, 250);
      if (!res.ok) return res.status === 404 ? lruS(mvtC, `${mx}_${my}`, null, 64) : null;
      const rd = decodeMVT(await res.arrayBuffer()), C = atlas?.cfg || {}, K = C.k;
      const proj = (r, ext, cl) => {
        const n = r.length - (cl && r.length >= 4 && r[0] === r.at(-2) && r[1] === r.at(-1) ? 2 : 0); if (n < (cl ? 6 : 4)) return null;
        const pts = new Float32Array(n); let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, cx = 0, cz = 0;
        for (let i = 0; i < n; i += 2) {
          const wx = Mr((t2lo(mx + r[i] / ext, 14) - O.lon) * O.kx * 10) * .1, wz = Mr(-(t2la(my + r[i + 1] / ext, 14) - O.lat) * O.kz * 10) * .1;
          pts[i] = wx; pts[i + 1] = wz; cx += wx; cz += wz; x0 = Mn(x0, wx); x1 = Mx(x1, wx); z0 = Mn(z0, wz); z1 = Mx(z1, wz);
        }
        return { pts, x0, z0, x1, z1, cx: cx / (n >> 1), cz: cz / (n >> 1) };
      };
      const r0 = [], b0 = [], w0 = [], ww0 = [], z0 = [], p0 = [];
      for (const f of rd(K[0])) {
        const P = f.props; if (f.type !== 2 || P[K[8]] === K[9]) continue;
        const sp = roadSpec(P.class, P[K[16]], !!P.ramp); if (!sp) continue;
        const fl = (P[K[8]] === K[10] ? RFLAG_BRIDGE : 0) | (P[K[11]] ? RFLAG_ONEWAY : 0);
        for (const r of f.rings) { const pr = proj(r, f.extent, 0); if (pr) r0.push({ c: sp[0], w: sp[1], fl, ...pr }); }
      }
      for (const f of rd(K[1])) {
        const P = f.props; if (f.type !== 3 || P[K[12]]) continue;
        const rh = +(P[K[13]] || 0), c = /^#[\da-f]{6}$/i.test(P[K[14]]) ? P[K[14]] : null;
        for (const r of f.rings) {
          if (rArea(r) <= 0) continue;
          const pr = proj(r, f.extent, 1); if (!pr || pr.x1 - pr.x0 > 460 || pr.z1 - pr.z0 > 460) continue;
          const Q = pr.pts, nv = Q.length >> 1, a = Ma(rArea(Q)) * .5; if (a < 13) continue;
          let maxE = 0, ax = 1, az = 0, u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
          for (let i = 0; i < nv; i++) { const j = (i + 1) % nv, dx = Q[j * 2] - Q[i * 2], dz = Q[j * 2 + 1] - Q[i * 2 + 1], L = Mh(dx, dz); if (L > maxE) { maxE = L; ax = dx / L; az = dz / L; } }
          for (let i = 0; i < nv; i++) { const u = Q[i * 2] * ax + Q[i * 2 + 1] * az, v = -Q[i * 2] * az + Q[i * 2 + 1] * ax; u0 = Mn(u0, u); u1 = Mx(u1, u); v0 = Mn(v0, v); v1 = Mx(v1, v); }
          const ow = Mx(.5, u1 - u0), od = Mx(.5, v1 - v0), md = Mn(ow, od), as = Mx(ow, od) / md;
          if (md >= 2.3 && as <= 16) b0.push({ ...pr, rh, c, a, md, as });
        }
      }
      for (const f of rd(K[2])) {
        if (f.type !== 3) continue;
        const P = f.props, cls = String(P.class || ''), sea = cls === 'ocean' || cls === 'sea', lake = LAKE_CLS.has(cls), inter = !!P.intermittent, id = P.id || 0;
        const o = [], h = []; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
        for (const r of f.rings) { const sa = rArea(r), pr = proj(r, f.extent, 1); if (!pr) continue; x0 = Mn(x0, pr.x0); x1 = Mx(x1, pr.x1); z0 = Mn(z0, pr.z0); z1 = Mx(z1, pr.z1); (sa >= 0 ? o : h).push(pr); }
        if (o.length) w0.push({ o, h, x0, z0, x1, z1, cls, sea, lake, inter, id });
      }
      for (const f of rd(K[3])) {
        const P = f.props; if (f.type !== 2 || P[K[8]] === K[9]) continue;
        const w = C.ww?.[P.class] || 9;
        for (const r of f.rings) { const pr = proj(r, f.extent, 0); if (pr) ww0.push({ ...pr, w }); }
      }
      const addZ = (i, fn) => { for (const f of rd(K[i])) { const zk = f.type === 3 && fn(f.props.class, f.props); if (zk) for (const r of f.rings) if (rArea(r) > 0) { const pr = proj(r, f.extent, 1); if (pr) z0.push({ zk, ...pr }); } } };
      addZ(4, c => luR.find(([re]) => re.test(c))?.[1] || 0);
      addZ(5, (c, P) => C.lcs?.[P[K[16]]] || C.lc?.[c] || 0);
      addZ(6, () => 2);
      for (const f of rd(K[7])) {
        const P = f.props, nm = f.type === 1 && f.rings.length && (P[K[15]] || P.name); if (!nm || nm.length < 2) continue;
        const r = f.rings[0], [wx, wz] = toXZ(t2la(my + r[1] / f.extent, 14), t2lo(mx + r[0] / f.extent, 14));
        p0.push([Mr(wx * 10) * .1, Mr(wz * 10) * .1, poiCat(P.class, P[K[16]]), nm, P.class === 'place_of_worship' && P[K[16]] === 'christian']);
      }
      // [BLDG-B] road names for the regional signal plates: OSM name:ko (else name) and name:en of each way (OpenMapTiles layer
      // transportation_name, ODbL), only names with Hangul; c: class as the plate picker ranks it (1 motorway to primary, 2 secondary,
      // 3 tertiary, 4 other). Indexed on first use by roadNamesAt below
      const n0 = [], NC = { motorway: 1, trunk: 1, primary: 1, secondary: 2, tertiary: 3 };
      for (const f of rd('transportation_name')) {
        const P = f.props, ko = f.type === 2 && (P[K[15]] || P.name); if (!ko || !/[\uac00-\ud7a3]/.test(ko)) continue;
        for (const r of f.rings) { const pr = proj(r, f.extent, 0); if (pr) n0.push({ ko, en: P['name:en'] || P.name_en || '', c: NC[P.class] || 4, pts: pr.pts }); }
      }
      if (n0.length) nameRev++;
      const tx0 = (t2lo(mx, 14) - O.lon) * O.kx, tx1 = (t2lo(mx + 1, 14) - O.lon) * O.kx;
      const tz0 = -(t2la(my, 14) - O.lat) * O.kz, tz1 = -(t2la(my + 1, 14) - O.lat) * O.kz;
      return lruS(mvtC, `${mx}_${my}`, { x0: Mn(tx0, tx1), x1: Mx(tx0, tx1), z0: Mn(tz0, tz1), z1: Mx(tz0, tz1), r: r0, b: b0, w: w0, ww: ww0, z: z0, p: p0, n: n0 }, 56);
    } catch (e) { if (e?.name === 'AbortError') throw e; return null; }
  });
  const mvtBox = (x0, z0, x1, z1, sig) => Promise.all(tileLoop(x0, z0, x1, z1, 14, (mx, my) => getMvt(mx, my, sig))).then(a => a.filter(Boolean));

  async function buildTerrain(tx, tz, sig, fast = false) {
    await readyP;
    const n = 105, cell = 10, halo = 2, x0 = tx * TERRAIN_TILE_SIZE - 20, z0 = tz * TERRAIN_TILE_SIZE - 20, x1 = x0 + 1040, z1 = z0 + 1040, zm = fast ? 12 : 14;
    const land = !fast && hasLandChunk(tx * 2, tz * 2);
    const LM = 16e3, lcs = [];
    for (let gz = Mf((z0 - 80) / LM); gz <= Mf((z1 + 80) / LM); gz++) for (let gx = Mf((x0 - 80) / LM); gx <= Mf((x1 + 80) / LM); gx++) lcs.push(getLc(gx, gz));
    const sgs = []; if (land) for (let gz = Mf(z0 / LM); gz <= Mf(z1 / LM); gz++) for (let gx = Mf(x0 / LM); gx <= Mf(x1 / LM); gx++) sgs.push(getSg(gx, gz));
    const [dEnt, mvts, sks, rSlots, lcT, sgT] = await Promise.all([
      Promise.all(tileLoop(x0, z0, x1, z1, zm, (mx, my) => getH16(zm, mx, my, sig).then(v => [`${mx}_${my}`, v]))),
      land ? mvtBox(x0, z0, x1, z1, sig) : [],
      land ? Promise.all([[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => readSlot(tx * 2 + a, tz * 2 + b))) : [],
      land ? Promise.all([[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => readRoadSlot(tx * 2 + a, tz * 2 + b))) : [],
      Promise.all(lcs),
      Promise.all(sgs),
    ]);
    // 40 m WorldCover cells drawn on the 10 m terrain grid: a nearest lookup gave stair-step blocks. Each sample now takes a
    // tent-weighted vote (radius 1.25 cells) over the 4x4 nearby cells at a gently warped point, so class edges follow smooth, organic curves.
    const lcRaw = (gi, gj) => {
      for (const t of lcT) if (t) { const i = gi - t.gx * t.n, j = gj - t.gz * t.n; if (i >= 0 && j >= 0 && i < t.n && j < t.n) return t.u8[8 + j * t.n + i]; }
      return 255;
    };
    const lcCell = lcT.find(Boolean)?.cell || 40, lcV = new Float32Array(16);
    const lcAt = (wx, wz) => {
      const w1 = lcWarp(wx, wz, 23.7), w2 = lcWarp(wx + 517, wz - 331, 23.7);
      const u = (wx + w1 * 13) / lcCell - .5, v = (wz + w2 * 13) / lcCell - .5;
      const i0 = Mf(u), j0 = Mf(v); lcV.fill(0); let best = 255, bw = 0;
      for (let dj = -1; dj <= 2; dj++) { const wz_ = 1 - Ma(j0 + dj - v) / 1.25; if (wz_ <= 0) continue;
        for (let di = -1; di <= 2; di++) { const wx_ = 1 - Ma(i0 + di - u) / 1.25; if (wx_ <= 0) continue;
          const c = lcRaw(i0 + di, j0 + dj); if (c > 13) continue; const w = lcV[c] += wx_ * wz_; if (w > bw) { bw = w; best = c; } } }
      return best;
    };
    const hasL = new Uint8Array(n * n), lcW = new Uint8Array(n * n);
    const dMap = new Map(dEnt.filter(([, v]) => v)), heights = new Float32Array(n * n), cover = new Uint8Array(n * n);
    // Without a DEM sample the height is the 2 km overview mean (about 50 to 90 m at Busan Jagalchi), which says nothing about a harbour:
    // there a 2 km sea cell within 4 km lets WorldCover water stand in for the sea instead of the h < 4 test.
    const noDem = new Uint8Array(n * n); let anyNoDem = false;
    const seaN = new Map(), seaNear = (wx, wz) => { const k = Mr(wx / 2000) * 4096 + Mr(wz / 2000); let v = seaN.get(k); if (v === undefined) { v = false; for (let b = -2; b <= 2 && !v; b++) for (let a = -2; a <= 2; a++) if (macroCoverAt(wx + a * 2000, wz + b * 2000) === 3) { v = true; break; } seaN.set(k, v); } return v; };
    for (let j = 0; j < n; j++) for (let i = 0, wz = z0 + j * cell; i < n; i++) {
      const wx = x0 + i * cell, q = j * n + i, [la, lo] = toLL(wx, wz), dh = sampleH16(dMap, zm, la, lo), h = dh ?? macroHeightAt(wx, wz), mc = macroCoverAt(wx, wz);
      if (dh === null) { noDem[q] = 1; anyNoDem = true; }
      if (h <= .12 && mc === 3) cover[q] = 3; else { heights[q] = Mx(0, h); /* no OSM map tiles (offline, blocked): WorldCover water near sea level stands in for the sea */ const l = lcAt(wx, wz); if (l === 13) { lcW[q] = 1; if (!mvts.length && land && (h < 4 || dh === null && seaNear(wx, wz))) { cover[q] = 3; heights[q] = 0; continue; } } cover[q] = l < 13 ? (hasL[q] = 1, l) : mc === 3 ? 2 : mc; }
    }
    // Same offline case: overview heights left the land 50 m above that sea. Ease no-DEM land down to 2 m over 800 m from the fallback sea,
    // with the distance taken on the global 40 m WorldCover grid (margin 880 m), so neighbouring tiles agree at their seams.
    // Every offline coastal tile runs it, also one with no fallback sea of its own: easing only the tiles that had sea left 50 m cliffs
    // at the edges of their inland neighbours (ground missing behind the Nampo-dong buildings, shots-1211-i section 2).
    if (anyNoDem && !mvts.length && land) {
      const R = 800, g0 = Mf((x0 - R - 80) / 40), h0 = Mf((z0 - R - 80) / 40), gn = Mc((x1 + R + 80) / 40) - g0 + 1, hn = Mc((z1 + R + 80) / 40) - h0 + 1, ext = [];
      for (let gz = Mf(h0 * 40 / LM); gz <= Mf((h0 + hn) * 40 / LM); gz++) for (let gx = Mf(g0 * 40 / LM); gx <= Mf((g0 + gn) * 40 / LM); gx++) ext.push(getLc(gx, gz));
      const lcE = (await Promise.all(ext)).filter(Boolean), raw = (gi, gj) => { for (const t of lcE) { const i = gi - t.gx * t.n, j = gj - t.gz * t.n; if (i >= 0 && j >= 0 && i < t.n && j < t.n) return t.u8[8 + j * t.n + i]; } return 255; };
      const D = new Float32Array(gn * hn).fill(1e9), dg = 56.57;
      for (let b = 0; b < hn; b++) for (let a = 0; a < gn; a++) if (raw(g0 + a, h0 + b) === 13 && seaNear((g0 + a + .5) * 40, (h0 + b + .5) * 40)) D[b * gn + a] = 0;
      for (let b = 0; b < hn; b++) for (let a = 0; a < gn; a++) { const q = b * gn + a; if (a) D[q] = Mn(D[q], D[q - 1] + 40); if (b) { D[q] = Mn(D[q], D[q - gn] + 40); if (a) D[q] = Mn(D[q], D[q - gn - 1] + dg); if (a < gn - 1) D[q] = Mn(D[q], D[q - gn + 1] + dg); } }
      for (let b = hn - 1; b >= 0; b--) for (let a = gn - 1; a >= 0; a--) { const q = b * gn + a; if (a < gn - 1) D[q] = Mn(D[q], D[q + 1] + 40); if (b < hn - 1) { D[q] = Mn(D[q], D[q + gn] + 40); if (a < gn - 1) D[q] = Mn(D[q], D[q + gn + 1] + dg); if (a) D[q] = Mn(D[q], D[q + gn - 1] + dg); } }
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const q = j * n + i; if (!noDem[q] || cover[q] === 3 || heights[q] <= 2) continue;
        const u = (x0 + i * cell) / 40 - .5 - g0, v = (z0 + j * cell) / 40 - .5 - h0, a = Mf(u), b = Mf(v), fu = u - a, fv = v - b, Q = b * gn + a;
        const d = Mx(0, (D[Q] * (1 - fu) + D[Q + 1] * fu) * (1 - fv) + (D[Q + gn] * (1 - fu) + D[Q + gn + 1] * fu) * fv - 20);
        if (d < R) { const t = d / R; heights[q] = 2 + (heights[q] - 2) * t * t * (3 - 2 * t); }
      }
    }
    // No map tiles (offline, blocked): inland rivers come from WorldCover water too (online they are MVT water drawn at h - 1.1 as inland water).
    // River class per 40 m WorldCover cell: no water within 1 km lies more than 200 m from land (Taehwa, Geumho, Gapcheon reach 40 to 120 m;
    // Soyang lake, 520 m, and its arms stay land, as the offline lake rule had it). Taken on the global grid with a 1,240 m margin, so tiles agree.
    // Cells near buildings and roads go back to land in the reclaim pass below.
    const lcRiv = new Uint8Array(n * n);
    if (!mvts.length && land) {
      const M = 1240, g0 = Mf((x0 - M) / 40), h0 = Mf((z0 - M) / 40), gn = Mc((x1 + M) / 40) - g0 + 1, hn = Mc((z1 + M) / 40) - h0 + 1, ext = [];
      let any = false; for (let q = 0; q < n * n && !any; q++) any = lcW[q] && cover[q] !== 3;
      if (any) {
        for (let gz = Mf(h0 * 40 / LM); gz <= Mf((h0 + hn) * 40 / LM); gz++) for (let gx = Mf(g0 * 40 / LM); gx <= Mf((g0 + gn) * 40 / LM); gx++) ext.push(getLc(gx, gz));
        const lcE = (await Promise.all(ext)).filter(Boolean), raw = (gi, gj) => { for (const t of lcE) { const i = gi - t.gx * t.n, j = gj - t.gz * t.n; if (i >= 0 && j >= 0 && i < t.n && j < t.n) return t.u8[8 + j * t.n + i]; } return 255; };
        const W = new Uint8Array(gn * hn), D = new Float32Array(gn * hn), dg = 56.57;
        for (let b = 0; b < hn; b++) for (let a = 0; a < gn; a++) { const q = b * gn + a; W[q] = raw(g0 + a, h0 + b) === 13; D[q] = W[q] ? 1e9 : 0; }
        for (let b = 0; b < hn; b++) for (let a = 0; a < gn; a++) { const q = b * gn + a; if (a) D[q] = Mn(D[q], D[q - 1] + 40); if (b) { D[q] = Mn(D[q], D[q - gn] + 40); if (a) D[q] = Mn(D[q], D[q - gn - 1] + dg); if (a < gn - 1) D[q] = Mn(D[q], D[q - gn + 1] + dg); } }
        for (let b = hn - 1; b >= 0; b--) for (let a = gn - 1; a >= 0; a--) { const q = b * gn + a; if (a < gn - 1) D[q] = Mn(D[q], D[q + 1] + 40); if (b < hn - 1) { D[q] = Mn(D[q], D[q + gn] + 40); if (a < gn - 1) D[q] = Mn(D[q], D[q + gn + 1] + dg); if (a) D[q] = Mn(D[q], D[q + gn - 1] + dg); } }
        const riv = new Map(), rivAt = (a, b) => {
          if (a < 25 || b < 25 || a >= gn - 25 || b >= hn - 25 || !W[b * gn + a]) return false;
          const k = b * gn + a; let v = riv.get(k); if (v !== undefined) return v; v = true;
          for (let db = -25; db <= 25 && v; db++) for (let da = -25; da <= 25; da++) if (da * da + db * db <= 625 && D[(b + db) * gn + a + da] > 200) { v = false; break; }
          riv.set(k, v); return v;
        };
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const q = j * n + i; if (!lcW[q] || cover[q] === 3) continue;
          const a = Mf((x0 + i * cell) / 40) - g0, b = Mf((z0 + j * cell) / 40) - h0;
          let ok = rivAt(a, b); if (!ok && !W[b * gn + a]) for (let db = -1; db <= 1 && !ok; db++) for (let da = -1; da <= 1; da++) if (rivAt(a + da, b + db)) { ok = true; break; }
          if (ok) { lcRiv[q] = 1; cover[q] = 3; heights[q] = Mx(0, heights[q] - 1.1); }
        }
      }
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = j * n + i; if (cover[q] === 3 || hasL[q] && cover[q] !== 2) continue;
      const sx = heights[j * n + Mn(n - 1, i + 1)] - heights[j * n + Mx(0, i - 1)], sz = heights[Mn(n - 1, j + 1) * n + i] - heights[Mx(0, j - 1) * n + i];
      if (heights[q] > 95 || Mh(sx, sz) / 20 > .13) cover[q] = 1;
    }
    const scan = (b, fn) => {
      if (!ovl(b, x0, z0, x1, z1)) return;
      for (let j = Mx(0, Mc((b.z0 - z0) / cell)), j1 = Mn(n - 1, Mf((b.z1 - z0) / cell)); j <= j1; j++)
        for (let i = Mx(0, Mc((b.x0 - x0) / cell)), i1 = Mn(n - 1, Mf((b.x1 - x0) / cell)); i <= i1; i++) fn(j * n + i, x0 + i * cell, z0 + j * cell);
    };
    const stamp = (wx, wz, hr, v, keepW, minH = 0, markIn = null) => {
      const ci = Mr((wx - x0) / cell), cj = Mr((wz - z0) / cell);
      for (let dj = -hr; dj <= hr; dj++) for (let di = -hr; di <= hr; di++) {
        const ii = ci + di, jj = cj + dj; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const q = jj * n + ii;
        if (!keepW || cover[q] !== 3) cover[q] = v;
        if (markIn) markIn[q] = 1;
        if (minH > 0 && heights[q] < minH) heights[q] = minH;
      }
    };
    const scanP = (b, pad, fn) => {
      if (!ovl(b, x0, z0, x1, z1, pad)) return;
      for (let j = Mx(0, Mc((b.z0 - pad - z0) / cell)), j1 = Mn(n - 1, Mf((b.z1 + pad - z0) / cell)); j <= j1; j++)
        for (let i = Mx(0, Mc((b.x0 - pad - x0) / cell)), i1 = Mn(n - 1, Mf((b.x1 + pad - x0) / cell)); i <= i1; i++) fn(j * n + i, x0 + i * cell, z0 + j * cell);
    };
    const inR = (o, x, z) => x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1;
    const hitP = (arr, x, z) => arr.some(o => inR(o, x, z) && pip(x, z, o.pts));
    const inlandW = new Uint8Array(n * n), shoreB = new Uint8Array(n * n), lakeYG = new Float32Array(n * n); lakeYG.fill(-1e9);
    for (let q = 0; q < n * n; q++) if (lcRiv[q]) inlandW[q] = 1;
    const lakes = [];
    for (const m of mvts) for (const w of m.w) if (!w.sea && w.lake && !w.inter) lakes.push(w);
    const nL = lakes.length, par = Array.from({ length: nL }, (_, i) => i);
    const find = i => (par[i] === i ? i : (par[i] = find(par[i])));
    const unite = (a, b) => { a = find(a); b = find(b); if (a !== b) par[b] = a; };
    const sampleW = (w, ds, fb) => {
      const gx0 = Mx(w.x0, x0), gx1 = Mn(w.x1, x1), gz0 = Mx(w.z0, z0), gz1 = Mn(w.z1, z1);
      if (gx1 >= gx0 && gz1 >= gz0) {
        scan(w, (q, wx, wz) => { if (hitP(w.o, wx, wz) && !hitP(w.h, wx, wz)) ds.push(heights[q]); });
      }
      for (const or of w.o) {
        const sx = (or.x1 - or.x0) / 8, sz = (or.z1 - or.z0) / 8;
        for (let gy = 1; gy < 8; gy++) for (let gx = 1; gx < 8; gx++) {
          const px = or.x0 + sx * gx, pz = or.z0 + sz * gy;
          if (!pip(px, pz, or.pts) || hitP(w.h, px, pz)) continue;
          const [la, lo] = toLL(px, pz), dh = sampleH16(dMap, zm, la, lo);
          if (dh !== null) ds.push(dh); else fb.push(macroHeightAt(px, pz));
        }
        if (!ds.length) {
          const P = or.pts, step = Mx(2, (P.length >> 5) & ~1);
          for (let k = 0; k < P.length; k += step) {
            const [la, lo] = toLL(P[k], P[k + 1]), dh = sampleH16(dMap, zm, la, lo);
            if (dh !== null) ds.push(dh); else fb.push(macroHeightAt(P[k], P[k + 1]));
          }
        }
      }
    };
    const rawY = new Float32Array(nL);
    for (let i = 0; i < nL; i++) { const ds = [], fb = []; sampleW(lakes[i], ds, fb); rawY[i] = computeLakeLevel(ds.length ? ds : fb); }
    const polyNear = (a, b) => {
      for (const oa of a.o) for (const ob of b.o) {
        if (!ovl(oa, ob.x0, ob.z0, ob.x1, ob.z1, 10)) continue;
        const P = oa.pts, Q = ob.pts, sp = Mx(2, (P.length >> 6) & ~1), sq = Mx(2, (Q.length >> 6) & ~1);
        for (let i = 0; i < P.length; i += sp) {
          const px = P[i], pz = P[i + 1];
          if (inR(ob, px, pz) && pip(px, pz, Q)) return 1;
          for (let j = 0; j < Q.length; j += sq) if ((px - Q[j]) ** 2 + (pz - Q[j + 1]) ** 2 <= 100) return 1;
        }
      }
      return 0;
    };
    const idFirst = new Map();
    for (let i = 0; i < nL; i++) {
      const id = lakes[i].id;
      if (id) { if (idFirst.has(id)) unite(idFirst.get(id), i); else idFirst.set(id, i); }
    }
    for (let i = 0; i < nL; i++) for (let j = i + 1; j < nL; j++) {
      if (find(i) === find(j) || Ma(rawY[i] - rawY[j]) > 9.5) continue;
      if (ovl(lakes[i], lakes[j].x0, lakes[j].z0, lakes[j].x1, lakes[j].z1, 10) && (polyNear(lakes[i], lakes[j]) || polyNear(lakes[j], lakes[i]))) unite(i, j);
    }
    const groups = new Map();
    for (let i = 0; i < nL; i++) { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(lakes[i]); }
    const lakeLvl = new Map();
    for (const ws of groups.values()) {
      let ly;
      for (const w of ws) if (w.id && lakeYC.has(w.id)) { ly = lruG(lakeYC, w.id); break; }
      if (ly === undefined) {
        const ds = [], fb = [];
        for (const w of ws) sampleW(w, ds, fb);
        ly = computeLakeLevel(ds.length ? ds : fb);
      }
      for (const w of ws) { lakeLvl.set(w, ly); if (w.id) lruS(lakeYC, w.id, ly, 512); }
    }

    const sgq = new Uint8Array(n * n), sgG = new Uint8Array(n * n); let sgOn = false;
    for (const t of sgT || []) if (t) for (let j = 0; j < n; j++) {
      const gj = (z0 + j * cell - t.gz * LM) / 10; if (gj < 0 || gj >= t.n) continue;
      for (let i = 0; i < n; i++) { const gi = (x0 + i * cell - t.gx * LM) / 10; if (gi >= 0 && gi < t.n) { const v = t.u8[8 + gj * t.n + gi]; if (v) { sgq[j * n + i] = v; sgOn = true; } } }
    }
    const sgApply = () => { if (sgOn) for (let q = 0; q < n * n; q++) { const v = sgq[q]; if (v && cover[q] !== 3) { if (v >= 20) cover[q] = v - 4; else if (v !== 8 && v !== 10) cover[q] = SG_COV[v]; else if (!cover[q]) { cover[q] = SG_COV[v]; sgG[q] = 1; } } } };
    if (!mvts.length) sgApply(); // no map tiles (offline, blocked): satellite ground still applies
    for (const m of mvts) {
      for (const z of m.z) { const cv = ZK_COV[z.zk] || 0; if (z.zk === 11) { /* residential land use keeps WorldCover gardens, fields and woods */ scan(z, (q, wx, wz) => { if (cover[q] !== 3 && !hasL[q] && pip(wx, wz, z.pts)) cover[q] = cv; }); continue; } scan(z, (q, wx, wz) => { if (cover[q] !== 3 && pip(wx, wz, z.pts)) cover[q] = cv; }); }
      // Satellite ground classes win over the map's school, pitch, parking and plaza zones; built-up green only greens plain urban ground
      sgApply();
      for (const b of m.b) stamp(b.cx, b.cz, 1, 0, 1);
      for (const w of m.w) {
        const ly = lakeLvl.get(w);
        if (ly !== undefined) {
          const inL = (px, pz) => hitP(w.o, px, pz) && !hitP(w.h, px, pz);
          scanP(w, cell, (q, wx, wz) => {
            if (inL(wx, wz)) {
              cover[q] = 3; inlandW[q] = 1; shoreB[q] = 0; heights[q] = ly - 1.15; lakeYG[q] = ly;
            } else if (!inlandW[q]) {
              let hits = 0;
              if (inL(wx + 4.8, wz)) hits++;
              if (inL(wx - 4.8, wz)) hits++;
              if (inL(wx, wz + 4.8)) hits++;
              if (inL(wx, wz - 4.8)) hits++;
              if (hits >= 2) {
                cover[q] = 3; inlandW[q] = 1; shoreB[q] = 0; heights[q] = ly - .65; lakeYG[q] = ly;
              } else if (hits === 1 || inL(wx + 4.2, wz + 4.2) || inL(wx - 4.2, wz + 4.2) || inL(wx + 4.2, wz - 4.2) || inL(wx - 4.2, wz - 4.2)) {
                shoreB[q] = 1;
                heights[q] = Mn(Mx(heights[q], ly + .25), ly + .65);
              }
            }
          });
        } else {
          scan(w, (q, wx, wz) => {
            if (!hitP(w.o, wx, wz) || hitP(w.h, wx, wz)) return;
            cover[q] = 3;
            if (!w.sea) inlandW[q] = 1;
            heights[q] = heights[q] < 6 ? 0 : heights[q] - 1.1;
          });
        }
      }
      for (const ww of m.ww) {
        if (!ovl(ww, x0, z0, x1, z1) || ww.w < 14) continue;
        const P = ww.pts, hr = Mx(1, Mr(ww.w / 20));
        for (let k = 0; k + 3 < P.length; k += 2) {
          const ax = P[k], az = P[k + 1], bx = P[k + 2], bz = P[k + 3], st = Mx(1, Mc(Mh(bx - ax, bz - az) / 8));
          for (let s = 0; s <= st; s++) stamp(ax + (bx - ax) * s / st, az + (bz - az) * s / st, hr, 3, 0, 0, inlandW);
        }
      }
    }
    // Tidal flats (OSM wetland=tidalflat) lie seaward of the coastline, so they replace open sea water after the water pass.
    for (const m of mvts) for (const z of m.z) if (z.zk === 9) scan(z, (q, wx, wz) => { if (cover[q] === 3 && !inlandW[q] && pip(wx, wz, z.pts)) { cover[q] = 9; heights[q] = .35; } });
    // Retain low shoreline/dam embankment cells and ease SRTM hillside spikes bordering flat inland lakes
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = j * n + i;
      if (inlandW[q]) continue;
      let maxLy = -1e9;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < n && jj < n) { const ly = lakeYG[jj * n + ii]; if (ly > maxLy) maxLy = ly; }
      }
      if (maxLy > -1e8) {
        if (heights[q] < maxLy + .35 && maxLy - heights[q] < 32) heights[q] = maxLy + .35;
        else if (!shoreB[q] && heights[q] > maxLy + 2.6) heights[q] = maxLy + 2.6 + (heights[q] - maxLy - 2.6) * .35;
      }
    }
    const bltM = new Uint8Array(n * n);
    // Reclaim coastal sea/tidal land under buildings (+25m) and non-bridge Juso roads (+30m) without erasing inland MVT lakes.
    for (const sk of sks) if (sk) for (const b of sk.blds) {
      const i0 = Mx(0, Mf((b.x0 - 25 - x0) / cell)), i1 = Mn(n - 1, Mc((b.x1 + 25 - x0) / cell));
      const j0 = Mx(0, Mf((b.z0 - 25 - z0) / cell)), j1 = Mn(n - 1, Mc((b.z1 + 25 - z0) / cell));
      for (let jj = j0; jj <= j1; jj++) for (let ii = i0; ii <= i1; ii++) {
        const q = jj * n + ii;
        if (!inlandW[q]) {
          const minH = shoreB[q] ? 2.25 : 2.6;
          if ((cover[q] === 3 && heights[q] < 4.5) || heights[q] < minH) { if (cover[q] < 8) cover[q] = 0; heights[q] = Mx(minH, heights[q]); }
          const bx = x0 + ii * cell, bz = z0 + jj * cell;
          if (bx >= b.x0 - 6 && bx <= b.x1 + 6 && bz >= b.z0 - 6 && bz <= b.z1 + 6) bltM[q] = 1;
        } else if (lcRiv[q]) {
          // offline WorldCover river: built land (building box + 6 m) stays land
          const wx = x0 + ii * cell, wz = z0 + jj * cell;
          if (wx >= b.x0 - 6 && wx <= b.x1 + 6 && wz >= b.z0 - 6 && wz <= b.z1 + 6) { cover[q] = 0; inlandW[q] = 0; lcRiv[q] = 0; heights[q] += 1.1; }
        } else if (b.a >= 120) {
          const wx = x0 + ii * cell, wz = z0 + jj * cell;
          if (wx >= b.x0 && wx <= b.x1 && wz >= b.z0 && wz <= b.z1 && pip(wx, wz, b.pts)) {
            cover[q] = 0; inlandW[q] = 0;
            if (lakeYG[q] > -1e8) heights[q] = Mx(heights[q], lakeYG[q] + .35);
          }
        }
      }
    }
    for (const rs of rSlots) if (rs) for (const r of rs) {
      if (r.flags & RFLAG_BRIDGE) continue;
      const P = r.pts;
      for (let k = 0; k + 3 < P.length; k += 2) {
        const ax = P[k], az = P[k + 1], bx = P[k + 2], bz = P[k + 3];
        const rx0 = Mn(ax, bx), rx1 = Mx(ax, bx), rz0 = Mn(az, bz), rz1 = Mx(az, bz);
        if (rx1 < x0 - 30 || rx0 > x1 + 30 || rz1 < z0 - 30 || rz0 > z1 + 30) continue;
        const i0 = Mx(0, Mf((rx0 - 30 - x0) / cell)), i1 = Mn(n - 1, Mc((rx1 + 30 - x0) / cell));
        const j0 = Mx(0, Mf((rz0 - 30 - z0) / cell)), j1 = Mn(n - 1, Mc((rz1 + 30 - z0) / cell));
        for (let jj = j0; jj <= j1; jj++) for (let ii = i0; ii <= i1; ii++) {
          const q = jj * n + ii;
          // satellite built-up green stays 3 m off the road edge (street tree canopy over sidewalks is not lawn)
          if (sgG[q]) { const wx = x0 + ii * cell, wz = z0 + jj * cell; if (segProj(wx, wz, ax, az, bx, bz)[3] <= (r.w * .5 + 3) ** 2) { cover[q] = 0; sgG[q] = 0; } }
          // offline WorldCover river: the road and its nearest 10 m cells (half width + 6 m, bridges skipped above) stay land
          if (lcRiv[q]) { const wx = x0 + ii * cell, wz = z0 + jj * cell; if (segProj(wx, wz, ax, az, bx, bz)[3] <= (r.w * .5 + 6) ** 2) { cover[q] = 0; inlandW[q] = 0; lcRiv[q] = 0; heights[q] += 1.1; } continue; }
          if (inlandW[q]) continue;
          const wx = x0 + ii * cell, wz = z0 + jj * cell;
          const minH = shoreB[q] ? 2.25 : 2.6;
          if (segProj(wx, wz, ax, az, bx, bz)[3] <= 900 && ((cover[q] === 3 && heights[q] < 4.5) || heights[q] < minH)) { if (cover[q] < 8) cover[q] = 0; heights[q] = Mx(minH, heights[q]); }
        }
      }
    }
    // Offline WorldCover river cells also clear for roads and buildings stored in the 12 neighbouring 500 m slots (a road can cross into this tile from them).
    if (lcRiv.some(v => v)) {
      const ring = []; for (let b = -1; b <= 2; b++) for (let a = -1; a <= 2; a++) if (a < 0 || a > 1 || b < 0 || b > 1) ring.push([tx * 2 + a, tz * 2 + b]);
      const [rr, bb] = await Promise.all([Promise.all(ring.map(([a, b]) => readRoadSlot(a, b))), Promise.all(ring.map(([a, b]) => readSlot(a, b)))]);
      const dry = q => { cover[q] = 0; inlandW[q] = 0; lcRiv[q] = 0; heights[q] += 1.1; };
      for (const rs of rr) if (rs) for (const r of rs) {
        if (r.flags & RFLAG_BRIDGE) continue;
        const P = r.pts, m = r.w * .5 + 6;
        for (let k = 0; k + 3 < P.length; k += 2) {
          const ax = P[k], az = P[k + 1], bx = P[k + 2], bz = P[k + 3];
          if (Mx(ax, bx) < x0 - m || Mn(ax, bx) > x1 + m || Mx(az, bz) < z0 - m || Mn(az, bz) > z1 + m) continue;
          for (let jj = Mx(0, Mf((Mn(az, bz) - m - z0) / cell)); jj <= Mn(n - 1, Mc((Mx(az, bz) + m - z0) / cell)); jj++) for (let ii = Mx(0, Mf((Mn(ax, bx) - m - x0) / cell)); ii <= Mn(n - 1, Mc((Mx(ax, bx) + m - x0) / cell)); ii++) {
            const q = jj * n + ii; if (lcRiv[q] && segProj(x0 + ii * cell, z0 + jj * cell, ax, az, bx, bz)[3] <= m * m) dry(q);
          }
        }
      }
      for (const sk of bb) if (sk) for (const b of sk.blds) {
        if (b.x1 + 6 < x0 || b.x0 - 6 > x1 || b.z1 + 6 < z0 || b.z0 - 6 > z1) continue;
        for (let jj = Mx(0, Mf((b.z0 - 6 - z0) / cell)); jj <= Mn(n - 1, Mc((b.z1 + 6 - z0) / cell)); jj++) for (let ii = Mx(0, Mf((b.x0 - 6 - x0) / cell)); ii <= Mn(n - 1, Mc((b.x1 + 6 - x0) / cell)); ii++) { const q = jj * n + ii; if (lcRiv[q]) dry(q); }
      }
    }
    smoothRiver(n, cover, heights, inlandW, lakeYG, bltM);
    shoreSand(n, cover, heights, inlandW, lakeYG, bltM, lcW);
    // Build clipped flat polygonal reflective lake water mesh for this 1km terrain tile (1 Draw Call)
    const tx0 = tx * TERRAIN_TILE_SIZE, tz0 = tz * TERRAIN_TILE_SIZE, tx1 = tx0 + TERRAIN_TILE_SIZE, tz1 = tz0 + TERRAIN_TILE_SIZE;
    const lPos = [], lIdx = [];
    for (const m of mvts) {
      const cx0 = Mx(m.x0, tx0), cz0 = Mx(m.z0, tz0), cx1 = Mn(m.x1, tx1), cz1 = Mn(m.z1, tz1);
      if (cx1 <= cx0 || cz1 <= cz0) continue;
      const clip = [cx0, cz0, cx1, cz1];
      for (const w of m.w) {
        const ly = lakeLvl.get(w);
        if (ly === undefined || !ovl(w, cx0, cz0, cx1, cz1)) continue;
        triangulateLakePoly(w.o, w.h, ly, clip, lPos, lIdx);
      }
    }
    if (lPos.length) {
      let bx0 = 1e9, by0 = 1e9, bz0 = 1e9, bx1 = -1e9, by1 = -1e9, bz1 = -1e9;
      for (let k = 0; k < lPos.length; k += 3) {
        const px = lPos[k], py = lPos[k + 1], pz = lPos[k + 2];
        bx0 = Mn(bx0, px); bx1 = Mx(bx1, px); by0 = Mn(by0, py); by1 = Mx(by1, py); bz0 = Mn(bz0, pz); bz1 = Mx(bz1, pz);
      }
      const lcx = (bx0 + bx1) * .5, lcy = (by0 + by1) * .5, lcz = (bz0 + bz1) * .5; let r2 = 0;
      for (let k = 0; k < lPos.length; k += 3) r2 = Mx(r2, (lPos[k] - lcx) ** 2 + (lPos[k + 1] - lcy) ** 2 + (lPos[k + 2] - lcz) ** 2);
      lruS(lakeC, `${tx},${tz}`, { pos: new Float32Array(lPos), idx: new Uint32Array(lIdx), bs: [lcx, lcy, lcz, r2 ** .5] }, 128);
    } else lruS(lakeC, `${tx},${tz}`, null, 128);

    if (seoulTilesByNum) {
      for (const [dx, dz, fl, vt] of atlas?.cfg?.nb || []) {
        const nb = seoulTilesByNum.get((tx + dx) * 65536 + (tz + dz)); if (!nb || nb.n !== n) continue;
        for (let a = 0; a < n; a++) for (let b = 0; b <= 8; b++) {
          const dst = fl ? n - 1 - b : b, src = fl ? Mx(0, 4 - b) : Mn(104, 100 + b), w = b <= 3 ? 1 : (9 - b) / 6;
          const dq = vt ? dst * n + a : a * n + dst, sq = vt ? src * n + a : a * n + src;
          heights[dq] = nb.heights[sq] * w + heights[dq] * (1 - w); if (b <= 3) cover[dq] = nb.cover[sq];
        }
      }
    }
    return encodeTerrainTile({ tx, tz, cell, n, halo, heights, cover });
  }

  let hEx = null;
  const heroEx = () => hEx ||= SEOUL_HERO_LANDMARKS.filter(l => l.kr).map(l => heroLandmarkExclusion(l, lo => (lo - O.lon) * O.kx, la => (O.lat - la) * O.kz));
  const buildChunk = (tx, tz, sig) => cached(chC, chI, `${tx},${tz}`, async () => {
    await readyP;
    const cx0 = tx * CHUNK_SIZE, cz0 = tz * CHUNK_SIZE, cx1 = cx0 + CHUNK_SIZE, cz1 = cz0 + CHUNK_SIZE;
    const [mvts, sk, rSlot] = await Promise.all([mvtBox(cx0 - 25, cz0 - 25, cx1 + 25, cz1 + 25, sig), readSlot(tx, tz), readRoadSlot(tx, tz)]);
    const roads = [], rGrid = new Map(), seenS = new Set(), rgK = (x, z) => x * 100003 + z;
    const regRoadSeg = (ax, az, bx, bz, c, fl) => {
      if (!(fl & RFLAG_BRIDGE) && c <= 4) for (let gx = Mf(Mn(ax, bx) / 28), x1 = Mf(Mx(ax, bx) / 28); gx <= x1; gx++)
        for (let gz = Mf(Mn(az, bz) / 28), z1 = Mf(Mx(az, bz) / 28); gz <= z1; gz++) { const k = rgK(gx, gz); (rGrid.get(k) || rGrid.set(k, []).get(k)).push([ax, az, bx, bz, c]); }
    };
    if (rSlot?.length) {
      for (const r of rSlot) {
        roads.push(r);
        for (let i = 0; i + 3 < r.pts.length; i += 2) regRoadSeg(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3], r.c, r.flags);
      }
      for (const r of minorRoadsFill(rSlot, mvts, tx, tz)) {
        roads.push(r);
        for (let i = 0; i + 3 < r.pts.length; i += 2) regRoadSeg(r.pts[i], r.pts[i + 1], r.pts[i + 2], r.pts[i + 3], r.c, r.flags);
      }
    } else if (mvts.length) {
      for (const m of mvts) for (const r of m.r) {
        if (!ovl(r, cx0, cz0, cx1, cz1, 30)) continue;
        const P = r.pts; let run = null;
        const flush = () => { if (run?.length >= 4) roads.push({ c: r.c, w: r.w, flags: r.fl, pts: run }); run = null; };
        for (let i = 0; i + 3 < P.length; i += 2) {
          const ax = P[i], az = P[i + 1], bx = P[i + 2], bz = P[i + 3], mx = (ax + bx) * .5, mz = (az + bz) * .5;
          if (Mf(mx / CHUNK_SIZE) === tx && Mf(mz / CHUNK_SIZE) === tz) {
            const sk2 = `${r.c}:${Mr(mx * 2)},${Mr(mz * 2)}`; if (seenS.has(sk2)) { flush(); continue; } seenS.add(sk2);
            regRoadSeg(ax, az, bx, bz, r.c, r.fl);
            if (!run) run = [ax, az, bx, bz]; else run.push(bx, bz);
          } else flush();
        }
        flush();
      }
    } else if (atlas?.roads) {
      for (const ar of atlas.roads) for (let i = 2; i + 3 < ar.length; i += 2) {
        const ax = ar[i], az = ar[i + 1], bx = ar[i + 2], bz = ar[i + 3];
        if (Mx(ax, bx) < cx0 - 60 || Mn(ax, bx) > cx1 + 60 || Mx(az, bz) < cz0 - 60 || Mn(az, bz) > cz1 + 60) continue;
        roads.push({ c: ar[0], w: ar[1], flags: 0, pts: [Mn(cx1 + 120, Mx(cx0 - 120, ax)), Mn(cz1 + 120, Mx(cz0 - 120, az)), Mn(cx1 + 120, Mx(cx0 - 120, bx)), Mn(cz1 + 120, Mx(cz0 - 120, bz))] });
      }
    }
    const hitsRoad = (b, maxCls, coreOnly) => {
      const r2Max = Mn(36, b.a * .2);
      for (let gx = Mf(b.x0 / 28), x1 = Mf(Mx(b.x0, b.x1) / 28); gx <= x1; gx++)
        for (let gz = Mf(b.z0 / 28), z1 = Mf(Mx(b.z0, b.z1) / 28); gz <= z1; gz++)
          for (const [ax, az, bx, bz, rc] of rGrid.get(rgK(gx, gz)) || []) {
            if (rc > maxCls || Mx(ax, bx) < b.x0 || Mn(ax, bx) > b.x1 || Mx(az, bz) < b.z0 || Mn(az, bz) > b.z1) continue;
            const st = Mx(1, Mc(Mh(bx - ax, bz - az) / 2));
            for (let s = 0; s <= st; s++) {
              const qx = ax + (bx - ax) * s / st, qz = az + (bz - az) * s / st;
              if (qx >= b.x0 && qx <= b.x1 && qz >= b.z0 && qz <= b.z1 && (!coreOnly || (qx - b.cx) ** 2 + (qz - b.cz) ** 2 <= r2Max) && pip(qx, qz, b.pts)) return 1;
            }
          }
      return 0;
    };
    const bCands = [], seenB = new Set(), markB = (x, z) => seenB.add(`${Mr(x / 5)},${Mr(z / 5)}`);
    for (const b of sk?.blds || []) {
      if (hitsRoad(b, 2, 1)) continue;
      markB(b.cx, b.cz);
      bCands.push({ h: b.h, k: b.k, flags: b.flags, pts: b.pts, cx: b.cx, cz: b.cz, x0: b.x0, z0: b.z0, x1: b.x1, z1: b.z1, score: b.h * 4 + Mn(700, b.a) + 25 });
    }
    const zP = []; for (const m of mvts) for (const z of m.z) if (ovl(z, cx0, cz0, cx1, cz1) && z.zk >= 3) zP.push(z);
    const inH = hanokXZ.some(([hx, hz, r2]) => (cx0 + 250 - hx) ** 2 + (cz0 + 250 - hz) ** 2 <= r2);
    for (const m of mvts) for (const b of m.b) {
      if (b.cx < cx0 || b.cx >= cx1 || b.cz < cz0 || b.cz >= cz1) continue;
      if (seenB.has(`${Mr(b.cx / 5)},${Mr(b.cz / 5)}`)) continue;
      if (bCands.some(o => ovl(o, b.x0 - 2, b.z0 - 2, b.x1 + 2, b.z1 + 2) && ((b.cx - o.cx) ** 2 + (b.cz - o.cz) ** 2 < 20 || pip(b.cx, b.cz, o.pts)))) continue;
      if (hitsRoad(b, 4, 0)) continue;
      markB(b.cx, b.cz);
      const zk = zP.find(zp => ovl(zp, b.cx, b.cz, b.cx, b.cz) && pip(b.cx, b.cz, zp.pts))?.zk || 0;
      const hs = rnd(Mr(b.cx * 3), Mr(b.cz * 3)), rs = rnd(Mr(b.cz * 5), Mr(b.cx * 2));
      let kind = zk === 4 || zk === 6 || zk === 7 || zk === 3 ? zk : 0, h = b.rh;
      if (h > 6.5) kind ||= h >= 28 && b.as >= 1.9 && zk !== 3 ? 1 : h <= 11 && b.a < 210 ? 2 : 3;
      else if (inH && b.a < 360) { kind = 2; h = 4.6 + hs * 2.2; }
      else if (kind === 4 || kind === 6) h = (kind === 4 ? 13.5 : 8.5) + hs * 5;
      else if (zk === 11 && b.a >= 340 && b.as >= 2.15 && b.md >= 9 && b.md <= 22) { kind = 1; h = 38 + Mf(hs * 12) * 2.9; }
      else if (zk === 3 || (b.a >= 175 && rs < .52)) { kind = 3; h = 10.5 + Mf(hs * 5) * 3.4; }
      else { kind = 2; h = 6.8 + Mf(hs * 3) * 2.8; }
      h = Mx(3.6, Mn(560, Mr(h * 10) * .1));
      const rc = b.c ? parseInt(b.c.slice(1), 16) : -1;
      const ri = rc >= 0 ? nearestRoofPaletteIndex(rc >> 16, rc >> 8 & 255, rc & 255)
        : inH && h < 10 ? 8 : kind === 6 ? (rs < .6 ? 11 : 9) : roofP[kind === 2 ? 0 : 1][Mf(rs * 6)];
      bCands.push({ h, k: kind, hEst: b.rh > 6.5 ? 0 : 1, flags: packRoofFlags(kind === 3 && h >= 28 && rs < .55 ? BFLAG_GLASS : 0, ri), pts: [...b.pts], score: h * 4 + Mn(600, b.a) });
    }
    // 서울 밖 히어로(불국사, 화성행궁 등 kr 전용 GLB) 배제 구역 안 전국 건물은 뺀다 (서울 청크의 audit-conflicts --fix와 같은 판정)
    const hx = heroEx().filter(e => e.x + e.r > cx0 && e.x - e.r < cx1 && e.z + e.r > cz0 && e.z - e.r < cz1);
    if (hx.length) for (let i = bCands.length; i--;) {
      const b = bCands[i], P = b.pts; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, mx = 0, mz = 0;
      for (let k = 0; k < P.length; k += 2) { x0 = Mn(x0, P[k]); x1 = Mx(x1, P[k]); z0 = Mn(z0, P[k + 1]); z1 = Mx(z1, P[k + 1]); mx += P[k]; mz += P[k + 1]; }
      mx /= P.length / 2; mz /= P.length / 2;
      if (hx.some(e => overlapsHeroLandmark(e, mx, mz, P, x0, z0, x1, z1))) bCands.splice(i, 1);
    }
    // OSM 기독교 예배소(교회,성당) 점이 든 주거,공공 건물(전국 자료엔 종교시설이 k 4)은 종교 k 5로: 옥상 첨탑,십자가(civic-props)와 종교 외벽색. 상가(k 3) 안 교회는 상가 그대로
    for (const m of mvts) for (const p of m.p) if (p[4]) { const b = bCands.find(o => (o.k === 4 || o.k === 2 || o.k === 7 || !o.k) && o.h >= 6 && o.h <= 30 && pip(p[0], p[1], o.pts)); if (b) b.k = 5; }
    // 청크당 건물 상한: m_ 타일 900동(scripts/patch-korea-buildings-overture.mjs M_CAP) + OSM 빈틈. 서울 청크는 같은 워커로 1,449동까지 짓는다
    if (bCands.length > REGIONAL_BLDG_CAP) bCands.sort((a, b) => b.score - a.score).length = REGIONAL_BLDG_CAP;
    const signs = [], seenP = new Set(), addSign = (px, pz, cat, nm) => {
      if (signs.length >= 96 || px < cx0 - 8 || px > cx1 + 8 || pz < cz0 - 8 || pz > cz1 + 8) return;
      const pk = `${Mr(px / 4)},${Mr(pz / 4)}:${nm}`; if (!seenP.has(pk)) { seenP.add(pk); signs.push([px, pz, 0, cat, nm]); }
    };
    for (const s of sk?.signs || []) addSign(s[0], s[1], s[3], s[4]);
    for (const m of mvts) for (const [px, pz, cat, nm] of m.p) addSign(px, pz, cat, nm);
    return lruS(chC, `${tx},${tz}`, { raw: encodeChunk(tx, tz, bCands, await nodeRoads(roads)), signs }, 96);
  });

  const patchChunk = async (tx, tz, raw) => {
    // 서울 청크에는 서울 밖(경계 청크의 경기도 쪽) 건물만 덧붙인다. 서울 안 전국 건물은 서울 데이터와 겹치고
    // 궁궐, 광화문 같은 히어로 배제 구역을 모른다 (광화문 자리 33 m 상자, 경복궁 안 건물 더미)
    const blds = (await readSlot(tx, tz))?.blds.filter(b => !detectSeoulDistrictStrict(...toLL(b.cx, b.cz)));
    if (!blds?.length) return raw.slice(0);
    const ch = decodeChunk(raw);
    return encodeChunk(tx, tz, [...ch.buildings, ...blds], ch.roads);
  };

  // [BLDG-B] roadNamesAt(x, z): the OSM road names of the loaded z14 vector tile under (x, z), in the form src/traffic/road-names.js
  // pickRoadName takes ({ names: [[ko, en, class]], segs: [ax, az, bx, bz, name, -1] (no address numbers), grid of 64 m cells, skip });
  // null while that tile is not loaded (the regional chunks fetch it before they are built). Built once per tile
  const RN_CELL = 64;
  function roadNamesAt(x, z) {
    const [la, lo] = toLL(x, z), m = mvtC.get(`${Mf(l2x(lo, 14))}_${Mf(l2y(la, 14))}`);
    if (!m?.n) return null;
    if (m.rn) return m.rn;
    const names = [], ix = new Map(), segs = [], grid = new Map();
    for (const { ko, en, c, pts } of m.n) {
      const k = ko + '|' + en; let id = ix.get(k);
      if (id === undefined) { ix.set(k, id = names.length); names.push([ko, en, c]); }
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3]; if (Mh(bx - ax, bz - az) <= .5) continue;
        const si = segs.length / 6; segs.push(ax, az, bx, bz, id, -1);
        for (let gx = Mf(Mn(ax, bx) / RN_CELL); gx <= Mf(Mx(ax, bx) / RN_CELL); gx++) for (let gz = Mf(Mn(az, bz) / RN_CELL); gz <= Mf(Mx(az, bz) / RN_CELL); gz++) { const g = gx * 65536 + gz; (grid.get(g) || grid.set(g, []).get(g)).push(si); }
      }
    }
    return (m.rn = { names, numbers: false, segs: new Float32Array(segs), grid, skip: null });
  }

  function detectRegion(lat, lon) {
    if (!regXZ.length) return null;
    const [x, z] = toXZ(lat, lon); let best = null, bd = 1e9, nearP = null, pd = 18e3;
    for (const r of regXZ) { const d = Mh(x - r.x, z - r.z); if (d < bd) { bd = d; best = r; } }
    if (!best) return null;
    for (const p of placeXZ) { const d = Mh(x - p.x, z - p.z); if (d < pd) { pd = d; nearP = p; } }
    return { sido: best.sido, sigungu: best.sigungu, label: `${best.sido} ${best.sigungu}`, nearPlace: nearP, nearDistM: pd };
  }

  return {
    readyP, get kov() { return kov; }, get atlas() { return atlas; }, get places() { return placeXZ; }, get regions() { return regXZ; },
    macroHeightAt, macroCoverAt, inKoreaTile, hasLandChunk, setTileMasked,
    setGroundFill: hex => { gHex = hex; horizon?.mat?.emissive.setHex(hex); },
    buildTerrain, buildChunk, patchChunk, detectRegion,
    getLakeData: (tx, tz) => lruG(lakeC, `${tx},${tz}`) || null,
    roadNamesAt, get nameRev() { return nameRev; },
    hasLakeEntry: (tx, tz) => lakeC.has(`${tx},${tz}`),
  };
}
