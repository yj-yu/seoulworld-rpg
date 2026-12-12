import { WINDOW_LIGHT_RATES } from './night-windows.js';
import * as THREE from './three-ns.js';
import {
  CHUNK_SIZE, chunkCoords, chunkKey, decodeHLOD,
  TERRAIN_TILE_SIZE, terrainTileCoords, terrainTileKey,
  decodeTerrainTile, decodeTerrainOverview, COVER_COL, groundMottle, ROOF_PALETTE, rnd, quadFlip, quadH,
} from './chunk-format.js';
import { buildSignChunkMesh, createSignChunkTask, setSignBrands } from './signs.js';
import { SEOUL_HERO_LANDMARKS, SEOUL_ORIGIN, heroLandmarkExclusion, inHeroLandmarkExclusion } from './districts.js';
import { disposeObject3D, dropCpu } from './zero-hitch.js';
import { getWorkerBridges, bridgeSurfaceAt, bridgeCeilAt, pushBridgeWalls } from './han-geo.js';
import { HAN_RIVER_SPINE, HAN_PAL } from './hanriver.js';
import { inCgcBand, cgcFloorAt, cgcBBox, buildCgcMeshes } from './cheonggyecheon.js';
import { loadGlbGeometries } from './glb-lite.js';
import { createShellPool, planes, inSphere } from './shell-pool.js';
import { loadWorkerData } from './worker-init-data.js';
import { hypot as Mh } from './hyp.js';

import { treeSeason, seasonTint } from './season.js';
const { min: Mn, floor: Mf, round: Mr, max: Mx, ceil: Mc, PI: MPI, sin: Ms, cos: Mco, abs: Ma, sqrt: Msq, atan2: Mat } = Math;
const ASSET_BASE = (import.meta.env?.VITE_ASSET_BASE_URL || '').replace(/\/+$/, '');
export const assetUrl = p => (!p || /^https?:\/\//i.test(p) ? p : ASSET_BASE ? ASSET_BASE + '/' + String(p).replace(/^\/+/, '') : String(p).replace(/^\/+/, ''));
export const fmt = (s, v) => String(s || '').replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
export const lruG = (m, k) => { const v = m.get(k); if (v !== undefined) { m.delete(k); m.set(k, v); } return v; };
export const lruCap = (m, n) => { while (m.size > n) m.delete(m.keys().next().value); };
export const mkEl = (t, p, par) => { const e = document.createElement(t); if (p) Object.assign(e, p); par?.appendChild(e); return e; };
export const mkCv = (w, h, opt) => { const c = mkEl('canvas', { width: w, height: h }); return [c, c.getContext('2d', opt)]; };
export const ldJ = (k, fb) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? fb; } catch { return fb; } };
export const svJ = (k, v) => { try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch {} };
export const kd = (keys, a, b) => keys.has(a) || (b && keys.has(b));
export const n3 = fn => { for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) fn(x, z); };
export const axes = k => { const a = SH.ui.ax, w = kd(k, a[0], a[1]), s = kd(k, a[2], a[3]); return [+w - +s, +kd(k, a[4], a[5]) - +kd(k, a[6], a[7]), kd(k, a[8], a[9]), +k.has(a[10]) - +kd(k, a[11], a[12]), w, s]; };
const _cg = new THREE.Color();
export const colGeo = (raw, r, g, b, dropUv, keepIdx) => {
  const geo = !keepIdx && raw.index ? raw.toNonIndexed() : raw; if (geo !== raw) raw.dispose();
  if (g === undefined) { _cg.setHex(r, THREE.SRGBColorSpace); r = _cg.r; g = _cg.g; b = _cg.b; }
  const n = geo.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = r; a[i * 3 + 1] = g; a[i * 3 + 2] = b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (dropUv) geo.deleteAttribute('uv'); return geo;
};
const mkO = (ks, vs) => Object.fromEntries(ks.map((k, i) => [k, vs[i]]));

let G = null, OV = null, _kr = null, _ovRef = null, SH = null;
const tDataC = new Map(), tDataN = new Map(), tKey = (tx, tz) => tx * 65536 + tz, MAX_TD = 48;
let lTx = 1e9, lTz = 1e9, lTile = null;
export const KOREA_WORLD_BOUNDS = { x0: -220000, x1: 440000, z0: -124000, z1: 504000 };
export const getTerrainOverview = () => OV;
export const getSh = () => SH;
export const bounds = () => ({ x0: G.x0, z0: G.z0, x1: G.x0 + (G.nx - 1) * G.cell, z1: G.z0 + (G.nz - 1) * G.cell });
export { rnd };

const getCachedT = (x, z) => {
  const tx = Mf(x / TERRAIN_TILE_SIZE), tz = Mf(z / TERRAIN_TILE_SIZE);
  if (tx === lTx && tz === lTz) return lTile;
  const t = tDataN.get(tKey(tx, tz));
  if (t) { lTx = tx; lTz = tz; lTile = t; }
  return t;
};
export function initTerrainOverview(grid, buf) {
  G = grid; OV = decodeTerrainOverview(buf);
  tDataC.clear(); tDataN.clear(); lTx = lTz = 1e9; lTile = null;
}

const inOv = (x, z) => OV && x >= OV.x0 && z >= OV.z0 && x <= OV.x0 + (OV.nx - 1) * OV.cell && z <= OV.z0 + (OV.nz - 1) * OV.cell;
export function sampleTri(H, nx, nz, x0, z0, cell, x, z, CV) {
  const fx = Mn(Mx((x - x0) / cell, 0), nx - 1.0001), fz = Mn(Mx((z - z0) / cell, 0), nz - 1.0001);
  const i = Mf(fx), j = Mf(fz), u = fx - i, v = fz - j, o = j * nx + i;
  return quadH(H[o], H[o + 1], H[o + nx], H[o + nx + 1], u, v, quadFlip(H, CV, o, nx));
}
function readH(x, z, out, idx) {
  const t = getCachedT(x, z), cf = cgcFloorAt(x, z);
  const h = cf !== null ? cf : t && x >= t.x0 && z >= t.z0 && x <= t.x0 + (t.n - 1.0001) * t.cell && z <= t.z0 + (t.n - 1.0001) * t.cell
    ? sampleTri(t.heights, t.n, t.n, t.x0, t.z0, t.cell, x, z, t.cover)
    : inOv(x, z) || (OV && !_kr) ? sampleTri(OV.heights, OV.nx, OV.nz, OV.x0, OV.z0, OV.cell, x, z, OV.cover)
      : _kr ? _kr.macroHeightAt(x, z) : 0;
  if (out) { out[idx] = h; return; }
  return h;
}
// hOv: 지하차도 진입로처럼 땅을 판 자리의 높이 (public/structs/tunnels.js가 setHeightHook으로 건다)
let hOv;
export const heightAt = (x, z) => { const h = readH(x, z); return hOv ? hOv(x, z, h) : h; };
export const sampleTerrainPair = p => { readH(p[0], p[1], p, 0); readH(p[2], p[3], p, 1); };
export function coverAt(x, z) {
  const t = getCachedT(x, z);
  if (t) { const i = Mr((x - t.x0) / t.cell), j = Mr((z - t.z0) / t.cell); if (i >= 0 && j >= 0 && i < t.n && j < t.n) return t.cover[j * t.n + i]; }
  if (inOv(x, z)) { const i = Mr((x - OV.x0) / OV.cell), j = Mr((z - OV.z0) / OV.cell); return i < 0 || j < 0 || i >= OV.nx || j >= OV.nz ? 0 : OV.cover[j * OV.nx + i]; }
  return _kr ? _kr.macroCoverAt(x, z) : 0;
}

const _one = [null];
export const quadsOf = B => B.in ? B.q ||= Array.from({ length: B.pts.length / 8 }, (_, i) => ({ ...B, pts: B.pts.slice(i * 8, i * 8 + 8) })) : (_one[0] = B, _one);
export function pointInPoly(x, z, P) {
  let c = false;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    const xi = P[i], zi = P[i + 1], xj = P[j], zj = P[j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
export const _sp = [0, 0, 0, 0, 0];
// 청크 경계 35 m 안 간선(c0~c2, manifest.mapRoads) 조각 [ax, az, bx, bz, 반폭+1.5], 청크 파일은 구간 중점 기준이라
// 이웃 청크 도로를 워커가 못 봐서 경계 근처 수목이 차도에 서던 문제(scripts/audit-trees-on-roads.mjs)를 막는다.
export function haloRoadSegs(mapRoads) {
  const out = [], nr = v => { const r = ((v % 500) + 500) % 500; return r < 35 || r > 465; };
  for (const r of mapRoads || []) if (r[0] <= 2) for (let i = 2; i + 3 < r.length; i += 2) {
    const ax = r[i], az = r[i + 1], bx = r[i + 2], bz = r[i + 3];
    if (nr(ax) || nr(az) || nr(bx) || nr(bz) || Mf(ax / 500) != Mf(bx / 500) || Mf(az / 500) != Mf(bz / 500)) out.push(ax, az, bx, bz, r[1] / 2 + 1.5);
  }
  return new Float32Array(out);
}

export function segProj(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
  const t = L ? Mx(0, Mn(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0, cx = ax + t * dx, cz = az + t * dz;
  _sp[0] = t; _sp[1] = cx; _sp[2] = cz; _sp[3] = (x - cx) ** 2 + (z - cz) ** 2; _sp[4] = L;
  return _sp;
}

function setOvMask(tx, tz, masked) {
  const ov = _ovRef; if (!ov) return;
  const k = tKey(tx, tz); if (masked === ov.m.has(k)) return;
  masked ? ov.m.add(k) : ov.m.delete(k);
  const { nx, nz, x0, z0, cell, iA } = ov;
  const i0 = Mx(0, Mr((tx * TERRAIN_TILE_SIZE - x0) / cell)), i1 = Mn(nx - 1, Mr(((tx + 1) * TERRAIN_TILE_SIZE - x0) / cell));
  const j0 = Mx(0, Mr((tz * TERRAIN_TILE_SIZE - z0) / cell)), j1 = Mn(nz - 1, Mr(((tz + 1) * TERRAIN_TILE_SIZE - z0) / cell));
  for (let j = j0; j < j1; j++) {
    const r = (j * (nx - 1) + i0) * 6; ovSeg(ov, r, (i1 - i0) * 6, masked);
  }
  iA.needsUpdate = true;
}

export function tCol(col, k, cv, slp, y, x, z, gi, gj, jA, jB, gc, r0 = .55, r1 = 2.2, r2 = 450, r3 = 300, rc = .58) {
  const c = COVER_COL[cv] || COVER_COL[0], rk = cv == 1 ? Mx(0, Mn(1, (slp - r0) * r1 + (y - r2) / r3)) : 0, jit = cv == 3 ? 1 : jA + rnd(gi, gj) * jB;
  gc[0] = c[0]; gc[1] = c[1]; gc[2] = c[2]; groundMottle(cv, x, z, gc);
  for (let m = 0; m < 3; m++) col[k + m] = (gc[m] * (1 - rk) + rc * rk) * jit;
}
// flip(i, j): 물가 칸은 quadFlip 규칙대로 (i,j)-(i+1,j+1) 대각선으로 자름 (sampleTri와 같은 삼각형)
export function fillGridIdx(idx, w, h, flip) {
  for (let j = 0, p = 0; j < h; j++) for (let i = 0; i < w; i++, p += 6) {
    const a = j * (w + 1) + i, c = a + w + 1;
    if (flip && flip(i, j)) idx.set([a, c, c + 1, a, c + 1, a + 1], p); else idx.set([a, c, a + 1, a + 1, c, c + 1], p);
  }
}
const whOf = (CV, H, q) => CV[q] == 3 && H[q] < 5.8 ? Mn(H[q], 3.2) : H[q];

const mkTerrMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .96, metalness: .02, envMapIntensity: .22 });
const mkBs = a => new THREE.Sphere(new THREE.Vector3(a[0], a[1], a[2]), a[3]);
export function buildOvMesh(scene, ov, o = {}) {
  const mat = mkTerrMat();
  if (o.em) mat.emissive.setHex(o.em);
  (o.hook || installTerrainDetail)(mat);
  const { nx, nz, x0, z0, cell, heights: H, cover: CV } = ov, pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), gc = [0, 0, 0];
  const yOf = o.kr ? q => (CV[q] === 3 ? -1.2 : H[q]) : q => whOf(CV, H, q), sY = o.kr ? q => H[q] : yOf, dY = o.kr ? 3.2 : 1.5;
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k += 3) {
    const q = j * nx + i, y = yOf(q), x = x0 + i * cell, z = z0 + j * cell;
    pos[k] = x; pos[k + 1] = y - dY; pos[k + 2] = z;
    const sx = sY(j * nx + Mn(i + 1, nx - 1)) - sY(j * nx + Mx(i - 1, 0)), sz = sY(Mn(j + 1, nz - 1) * nx + i) - sY(Mx(j - 1, 0) * nx + i);
    tCol(col, k, CV[q], Mh(sx, sz) / (2 * cell), y, x, z, i, j, .94, .12, gc, ...(o.kr ? [.35, 2.4, 520, 380, .56] : []));
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); fillGridIdx(idx, nx - 1, nz - 1, o.kr ? null : (i, j) => quadFlip(H, CV, j * nx + i, nx));
  if (o.mask) o.mask(idx);
  const iA = new THREE.BufferAttribute(idx, 1), geo = makeGeo({ pos, col });
  geo.setIndex(iA); geo.computeVertexNormals(); dropCpu(geo); // 원거리 판 정점 CPU 사본(서울 약 8 MB)은 업로드 뒤 버린다, 가림은 인덱스로만
  const mesh = Object.assign(new THREE.Mesh(geo, mat), { name: o.name || SH.ui.stS.nm[0], renderOrder: 2, ...(o.kr && { frustumCulled: false }) });
  scene.add(mesh);
  return { mesh, mat, idx, sv: new Map(), iA, nx, nz, x0, z0, cell };
}
// 가린 구간만 원래 인덱스를 보관했다가 되돌린다 (전체 인덱스 사본을 두지 않음, 서울과 전국 판 합쳐 힙 약 5.6 MB 절약)
export function ovSeg(o, p, n, hide) {
  const { idx, sv } = o;
  if (hide) { sv.set(p, idx.slice(p, p + n)); idx.fill(0, p, p + n); } else if (sv.has(p)) { idx.set(sv.get(p), p); sv.delete(p); } else return;
  o.iA.addUpdateRange(p, n); // 바뀐 구간만 GPU로 (전에는 3 MB 인덱스 전체를 타일 하나 바뀔 때마다 다시 올렸다)
}

export function buildTerrainOverview(scene) {
  if (!OV) return null;
  const r = buildOvMesh(scene, OV);
  _ovRef = { ...r, m: new Set() };
  return { mesh: r.mesh, mat: r.mat };
}

export function makeLakeGeo(pk) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pk.pos, 3));
  g.setIndex(new THREE.BufferAttribute(pk.idx, 1));
  if (pk.bs) g.boundingSphere = mkBs(pk.bs); else g.computeBoundingSphere();
  return g;
}

const mkLakeMat = () => new THREE.ShaderMaterial({
  uniforms: {
    uTime: _px.uTime, uNight: _px.uNight, uSkyTint: _px.uSkyTint, uHC: { value: HAN_PAL },
    uSunDir: { value: new THREE.Vector3(.3, .85, .4).normalize() },
    uSunCol: { value: new THREE.Color(0xfff5e4) },
    uFogCol: { value: new THREE.Color(0xc8ddf0) },
    uFogNear: { value: 2200 }, uFogFar: { value: 11500 },
  },
  vertexShader: SH?.lake?.[0] || 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: SH?.lake?.[1] || 'void main(){gl_FragColor=vec4(.06,.22,.32,.95);}',
  transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
});

function extractSeoulLakes(H, CV, n, halo, stp, cell, bX, bZ, edgeY, lyg) {
  let any = 0;
  for (let q = 0; q < CV.length; q++) if (CV[q] === 3 && H[q] >= 5.8) { any = 1; break; }
  if (!any) return null;
  const vis = new Uint8Array(n * n);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let hasLake = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q0 = j * n + i; if (vis[q0] || CV[q0] !== 3) continue;
    const st = [q0], cells = [], ch = [], shore = [], shoreQ = [], eKeys = []; vis[q0] = 1;
    let low = 0, minI = n, maxI = 0, minJ = n, maxJ = 0, interior = 0;
    while (st.length) {
      const c = st.pop(), ci = c % n, cj = (c / n) | 0, h = H[c];
      cells.push(c); ch.push(h); if (h < 5.8) low = 1;
      if (ci < minI) minI = ci; if (ci > maxI) maxI = ci; if (cj < minJ) minJ = cj; if (cj > maxJ) maxJ = cj;
      if (ci === halo) eKeys.push(`x:${bX}:${Mf((bZ + (cj - halo) * cell) / 100)}`);
      else if (ci === stp + halo) eKeys.push(`x:${bX + TERRAIN_TILE_SIZE}:${Mf((bZ + (cj - halo) * cell) / 100)}`);
      if (cj === halo) eKeys.push(`z:${bZ}:${Mf((bX + (ci - halo) * cell) / 100)}`);
      else if (cj === stp + halo) eKeys.push(`z:${bZ + TERRAIN_TILE_SIZE}:${Mf((bX + (ci - halo) * cell) / 100)}`);
      let wn = 0;
      for (const [di, dj] of dirs) {
        const ni = ci + di, nj = cj + dj; if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const nq = nj * n + ni;
        if (CV[nq] === 3) { wn++; if (!vis[nq]) { vis[nq] = 1; st.push(nq); } } else { shore.push(H[nq]); shoreQ.push(nq); }
      }
      if (wn === 4) interior++;
    }
    if (low || cells.length < 24) continue;
    const span = Mx(maxI - minI, maxJ - minJ) * cell;
    const fill = cells.length / Mx(1, (maxI - minI + 1) * (maxJ - minJ + 1));
    ch.sort((a, b) => a - b); shore.sort((a, b) => a - b);
    const P = (a, f) => a[Mn(a.length - 1, Mf(a.length * f))];
    if (span > 700 || P(ch, .8) - P(ch, .2) > 3.8 || fill < .22 || interior < cells.length * .3) continue;
    let ly;
    if (edgeY) for (const ek of eKeys) if (edgeY.has(ek)) { ly = edgeY.get(ek); break; }
    if (ly === undefined) {
      ly = Mr((shore.length ? Mx(P(ch, .25), Mn(P(shore, .15) - .2, P(ch, .7) + .35)) : P(ch, .5)) * 10) * .1;
      if (edgeY) { for (const ek of eKeys) edgeY.set(ek, ly); lruCap(edgeY, 256); }
    }
    for (const c of cells) { H[c] = Mn(H[c], ly - .95); lyg[c] = ly; }
    for (const sq of shoreQ) {
      if (H[sq] < ly + .25) H[sq] = ly + .25;
      else if (H[sq] > ly + 2) H[sq] = ly + 2 + (H[sq] - ly - 2) * .35;
    }
    hasLake = 1;
  }
  if (!hasLake) return null;
  const lPos = [], lIdx = [];
  let bx0 = 1e9, by0 = 1e9, bz0 = 1e9, bx1 = -1e9, by1 = -1e9, bz1 = -1e9;
  const emitTri = (qa, qb, qc, xa, za, xb, zb, xc, zc) => {
    const la = lyg[qa], lb = lyg[qb], lc = lyg[qc];
    const ly = Mx(la, lb, lc); if (ly < -1e8) return;
    if ((la < -1e8 && H[qa] < ly - .15) || (lb < -1e8 && H[qb] < ly - .15) || (lc < -1e8 && H[qc] < ly - .15)) return;
    const o = lPos.length / 3;
    lPos.push(xa, ly, za, xb, ly, zb, xc, ly, zc);
    lIdx.push(o, o + 1, o + 2);
    bx0 = Mn(bx0, xa, xb, xc); bx1 = Mx(bx1, xa, xb, xc);
    by0 = Mn(by0, ly); by1 = Mx(by1, ly);
    bz0 = Mn(bz0, za, zb, zc); bz1 = Mx(bz1, za, zb, zc);
  };
  for (let j = 0; j < stp; j++) for (let i = 0; i < stp; i++) {
    const li = i + halo, lj = j + halo, q00 = lj * n + li, q10 = q00 + 1, q01 = q00 + n, q11 = q01 + 1;
    if (lyg[q00] < -1e8 && lyg[q10] < -1e8 && lyg[q01] < -1e8 && lyg[q11] < -1e8) continue;
    const x = bX + i * cell, z = bZ + j * cell, x2 = x + cell, z2 = z + cell;
    emitTri(q00, q01, q10, x, z, x, z2, x2, z);
    emitTri(q10, q01, q11, x2, z, x, z2, x2, z2);
  }
  if (!lPos.length) return null;
  const cx = (bx0 + bx1) * .5, cy = (by0 + by1) * .5, cz = (bz0 + bz1) * .5; let r2 = 0;
  for (let k = 0; k < lPos.length; k += 3) r2 = Mx(r2, (lPos[k] - cx) ** 2 + (lPos[k + 1] - cy) ** 2 + (lPos[k + 2] - cz) ** 2);
  return { pos: new Float32Array(lPos), idx: new Uint32Array(lIdx), bs: [cx, cy, cz, r2 ** .5] };
}

// [STREAM-BANKS] 소하천 수면: 물 정점(cover 3, 호수,한강 제외)에 whOf 높이 + 0.25 m 수면 삼각형을 호수 메시에 합쳐 그린다(추가 Draw Call 0~1).
// 둑 높이는 scripts/smooth-stream-banks.mjs가 가장자리 거리로 미리 다듬어 두었으므로 수면과 지형의 교선(물가선)이 격자 계단 대신 매끈하다.
// 물 정점 색은 둑 지면을 어둡게(젖은 바닥) 칠해 지형 셰이더의 파란 물 판정이 계단 모양으로 번지지 않게 한다.
const STREAM_DY = .25;
let _hanS = null;
function hanSegs() {
  if (_hanS && _hanS.n === HAN_RIVER_SPINE.length) return _hanS.a;
  const O = SEOUL_ORIGIN, p = HAN_RIVER_SPINE.map(([la, lo, w]) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz, w * .5 + 150]), a = [];
  for (let i = 0; i + 1 < p.length; i++) a.push([p[i][0], p[i][1], p[i + 1][0], p[i + 1][1], Mx(p[i][2], p[i + 1][2])]);
  _hanS = { n: HAN_RIVER_SPINE.length, a }; return a;
}
// [HAN-DUNCHI] 한강 띠 안의 물 칸(cover 3)인데 5.8 m 이상인 곳은 강물(3.2 m)이 아니라 둔치 공원과 제방 비탈이다(OSM 하천 구역이 둔치까지 덮음).
// 물로 칠하면 강 위로 비탈진 물 덩어리처럼 보이므로 잔디로, 강물에 닿는 첫 칸은 호안 돌로 바꾼다(약 3.6 km², 추정). 렌더와 coverAt 이 같은 디코드를 쓴다.
function dryHanBank(d) {
  const { n, cell, heights: H, cover: CV, x0, z0 } = d, ext = (n - 1) * cell; if (!HAN_RIVER_SPINE.length) return d;
  const near = hanSegs().filter(([ax, az, bx, bz, r]) => Mx(ax, bx) + r >= x0 && Mn(ax, bx) - r <= x0 + ext && Mx(az, bz) + r >= z0 && Mn(az, bz) - r <= z0 + ext);
  if (!near.length) return d;
  const Z = new Uint8Array(n * n), W = new Uint8Array(n * n), wf = d.wf = new Float32Array(n * n);
  for (let q = 0; q < n * n; q++) {
    const x = x0 + (q % n) * cell, z = z0 + Mf(q / n) * cell;
    let e = 1e9; for (const [ax, az, bx, bz, r] of near) e = Mn(e, Math.sqrt(segProj(x, z, ax, az, bx, bz)[3]) - r + 150); // 강물 띠 가장자리에서 거리(m)
    if (e > 150) continue; Z[q] = 1;
    if (e >= 0 && CV[q] == 3 && H[q] >= 5.8) CV[q] = 2; // 강물 띠(스파인 폭) 안은 물로 두고 streamWaterMask가 수면 아래로 누른다
    W[q] = CV[q] == 3 && H[q] < 5.8;
  }
  // 물가가 10 m 칸 계단이 되지 않게: 반경 40 m 물 비율 f로 물과 땅을 다시 나누고, 높이를 f=.5 선에서 수면(3.55 m)을 지나게 둬서 물 경계가 칸 사이를 매끄럽게 지난다
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = j * n + i; if (!Z[q]) continue; let s = 0, c = 0;
    for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) if (a * a + b * b <= 16 && i + a >= 0 && i + a < n && j + b >= 0 && j + b < n) { s += W[q + b * n + a]; c++; }
    const f = s / c, k = CV[q], nat = k == 2 || k == 6 || k == 8;
    if (!f) { if (k == 6) CV[q] = 2; continue; } wf[q] = f;
    if (f >= .5) { if (W[q] || nat) CV[q] = 3, H[q] = Mn(H[q], 3.55 - (f - .5) * 8); }
    else if (W[q]) CV[q] = 2, H[q] = 3.55 + (.5 - f) * 16;
    else if (nat) H[q] = Mn(H[q], 3.55 + (.5 - f) * 16), k == 6 && (CV[q] = 2);
  }
  return d;
}
function streamWaterMask(CV, lyg, n, halo, stp, cell, bX, bZ, H) {
  if (!HAN_RIVER_SPINE.length) return null; // 한강 스파인 전에는 한강 물가와 구분할 수 없으므로 기존 지형 물색만
  let any = 0;
  for (let j = halo; j <= stp + halo && !any; j++) for (let i = halo; i <= stp + halo; i++) { const q = j * n + i; if (CV[q] == 3 && lyg[q] < -1e8) { any = 1; break; } }
  if (!any) return null;
  const x0 = bX - halo * cell, z0 = bZ - halo * cell, ext = (n - 1) * cell, near = hanSegs().filter(([ax, az, bx, bz, r]) => Mx(ax, bx) + r >= x0 && Mn(ax, bx) - r <= x0 + ext && Mx(az, bz) + r >= z0 && Mn(az, bz) - r <= z0 + ext);
  const m = new Uint8Array(n * n); let cnt = 0;
  for (let q = 0; q < n * n; q++) {
    if (CV[q] != 3 || lyg[q] > -1e8) continue;
    const x = x0 + (q % n) * cell, z = z0 + Mf(q / n) * cell;
    let han = inCgcBand(x, z, 12) ? 1 : 0;
    if (!han) for (const [ax, az, bx, bz, r] of near) if (segProj(x, z, ax, az, bx, bz)[3] < r * r) { han = 1; break; }
    m[q] = han ? H[q] < 15 ? 2 : 0 : 1; cnt++; // 2: 한강 물 칸, 강바닥 고도 잡음(5.8 m 넘는 칸)이 수면 위로 회색 섬처럼 튀지 않게 수면 아래로 누른다
  }
  return cnt ? m : null;
}
const streamBankCv = (CV, q, n) => { for (const o of [-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1]) { const c = CV[q + o]; if (c !== undefined && c != 3) return c; } return 0; };
// 물가 쪽 꼭짓점(물 아닌 칸)은 그 땅보다 15 cm 아래까지만: 예전엔 물 높이 평균으로 평평히 뻗어 물보다 낮은 둑길,횡단보도를 10 m 띠로 덮었다 (대림역 도림천, 2026-12-12)
function buildStreamWater(H, CV, sw, n, halo, stp, cell, bX, bZ) {
  // 둑 위 DEM 때문에 물 칸이 옆 땅보다 높으면 물판이 잔디 위에 떠 네모 타일처럼 보인다(양재천 둔치): 물높이를 옆 땅보다 높지 않게
  const tY = q => whOf(CV, H, q), pos = [], idx = [], vm = new Map(), wy = q => [1, -1, n, -n].reduce((y, o) => sw[q + o] === 0 ? Mn(y, tY(q + o) + .05) : y, tY(q) + STREAM_DY);
  for (let j = 0; j < stp; j++) for (let i = 0; i < stp; i++) {
    const q00 = (j + halo) * n + i + halo, qs = [q00, q00 + 1, q00 + n, q00 + n + 1];
    let s = 0, c = 0;
    for (const q of qs) if (sw[q]) { s += wy(q); c++; }
    if (!c) continue;
    const yl = s / c, vi = qs.map((q, e) => {
      const key = sw[q] ? q : -(q * 4 + e) - 1;
      let v = vm.get(key);
      if (v === undefined) { v = pos.length / 3; vm.set(key, v); pos.push(bX + (i + (e & 1)) * cell, sw[q] ? wy(q) : Mn(yl, whOf(CV, H, q) - .15), bZ + (j + (e >> 1)) * cell); }
      return v;
    });
    idx.push(vi[0], vi[2], vi[1], vi[1], vi[2], vi[3]);
  }
  return idx.length ? { pos, idx } : null;
}
function mergeWaterPk(a, b) {
  if (!b) return a;
  const pos = a ? [...a.pos, ...b.pos] : b.pos, o = a ? a.pos.length / 3 : 0, idx = a ? [...a.idx, ...b.idx.map(v => v + o)] : b.idx;
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (let k = 0; k < pos.length; k += 3) { x0 = Mn(x0, pos[k]); x1 = Mx(x1, pos[k]); y0 = Mn(y0, pos[k + 1]); y1 = Mx(y1, pos[k + 1]); z0 = Mn(z0, pos[k + 2]); z1 = Mx(z1, pos[k + 2]); }
  const cx = (x0 + x1) * .5, cy = (y0 + y1) * .5, cz = (z0 + z1) * .5; let r2 = 0;
  for (let k = 0; k < pos.length; k += 3) r2 = Mx(r2, (pos[k] - cx) ** 2 + (pos[k + 1] - cy) ** 2 + (pos[k + 2] - cz) ** 2);
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx), bs: [cx, cy, cz, r2 ** .5] };
}

async function buildTerrainTileMesh(buf, imm, isSeoul = false, edgeY = null) {
  const { tx, tz, cell, n, halo, heights: H, cover: CV, wf } = isSeoul ? dryHanBank(decodeTerrainTile(buf, 1)) : decodeTerrainTile(buf, 1);
  const stp = Mr(TERRAIN_TILE_SIZE / cell), bX = tx * TERRAIN_TILE_SIZE, bZ = tz * TERRAIN_TILE_SIZE, v3 = (stp + 1) ** 2 * 3;
  const lyg = isSeoul ? new Float32Array(n * n).fill(-1e9) : null;
  const lk = isSeoul ? extractSeoulLakes(H, CV, n, halo, stp, cell, bX, bZ, edgeY, lyg) : null;
  const sw = isSeoul ? streamWaterMask(CV, lyg, n, halo, stp, cell, bX, bZ, H) : null;
  const lake = sw ? mergeWaterPk(lk, buildStreamWater(H, CV, sw.map(v => v & 1), n, halo, stp, cell, bX, bZ)) : lk;
  const pos = new Float32Array(v3), norm = new Float32Array(v3), col = new Float32Array(v3), gc = [0, 0, 0];
  const yq = q => sw?.[q] == 2 ? Mn(H[q], 3.2) : whOf(CV, H, q), hc = (x, y) => yq(Mx(0, Mn(n - 1, y)) * n + Mx(0, Mn(n - 1, x)));
  let k = 0, x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (let j = 0; j <= stp; j++) {
    const lj = j + halo, z = bZ + j * cell, gj = Mr(z / cell);
    for (let i = 0; i <= stp; i++, k += 3) {
      const li = i + halo, x = bX + i * cell, q = lj * n + li, y = yq(q);
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      x0 = Mn(x0, x); x1 = Mx(x1, x); y0 = Mn(y0, y); y1 = Mx(y1, y); z0 = Mn(z0, z); z1 = Mx(z1, z);
      const dx = (hc(li + 1, lj) - hc(li - 1, lj)) / (2 * cell), dz = (hc(li, lj + 1) - hc(li, lj - 1)) / (2 * cell), inv = 1 / Mh(-dx, 1, -dz);
      norm[k] = -dx * inv; norm[k + 1] = inv; norm[k + 2] = -dz * inv;
      tCol(col, k, CV[q], Mh(dx, dz), y, x, z, Mr(x / cell), gj, .92, .16, gc);
      if (sw?.[q] == 1) { tCol(col, k, streamBankCv(CV, q, n), Mh(dx, dz), y, x, z, Mr(x / cell), gj, .92, .16, gc); for (let m = 0; m < 3; m++) col[k + m] *= .58; }
      const t = wf?.[q] > 0 ? Mx(0, Mn(1, .85 + (wf[q] - .5) * 4)) : 1; // 한강 물가: 물 비율로 물색을 섞어 셰이더 물 경계가 칸 계단 대신 매끄러운 선을 따른다
      if (t < 1) { if (CV[q] == 3) tCol(col, k, 2, Mh(dx, dz), y, x, z, Mr(x / cell), gj, .92, .16, gc); for (let m = 0; m < 3; m++) col[k + m] += (COVER_COL[3][m] - col[k + m]) * t; }
    }
    if (!imm && !((j + 1) % 25)) await new Promise(r => setTimeout(r, 0));
  }
  // 땅 종류 경계(잔디,숲,맨땅,도시)가 10 m 칸 톱니로 보이지 않게 경계 꼭짓점 색만 이웃과 섞는다 (물은 제외)
  if (isSeoul) {
    const c0 = col.slice(), w = stp + 1;
    for (let j = 0; j <= stp; j++) for (let i = 0; i <= stp; i++) {
      const q = (j + halo) * n + i + halo, cv = CV[q]; if (cv == 3) continue;
      if (![1, -1, n, -n].some(o => CV[q + o] !== undefined && CV[q + o] != cv && CV[q + o] != 3)) continue;
      const k = (j * w + i) * 3; let c = 2, r = c0[k] * 2, g = c0[k + 1] * 2, b = c0[k + 2] * 2;
      for (const [a, e] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const x = i + a, y = j + e; if (x < 0 || y < 0 || x > stp || y > stp || CV[q + e * n + a] == 3) continue;
        const m = (y * w + x) * 3; r += c0[m]; g += c0[m + 1]; b += c0[m + 2]; c++;
      }
      col[k] = r / c; col[k + 1] = g / c; col[k + 2] = b / c;
    }
  }
  const idx = new Uint16Array(stp * stp * 6); fillGridIdx(idx, stp, stp, (i, j) => quadFlip(H, CV, (j + halo) * n + i + halo, n));
  const cb = isSeoul && cgcBBox();
  if (cb && bX + TERRAIN_TILE_SIZE >= cb[0] && bX <= cb[2] && bZ + TERRAIN_TILE_SIZE >= cb[1] && bZ <= cb[3]) { // [CGC] 청계천 수로 띠 안 지형 삼각형 제외
    const inb = new Uint8Array((stp + 1) ** 2);
    for (let v = 0; v < inb.length; v++) inb[v] = inCgcBand(pos[v * 3], pos[v * 3 + 2]) ? 1 : 0;
    for (let p = 0; p < idx.length; p += 3) if (inb[idx[p]] || inb[idx[p + 1]] || inb[idx[p + 2]]) idx[p] = idx[p + 1] = idx[p + 2] = 0;
  }
  const cx = (x0 + x1) * .5, cy = (y0 + y1) * .5, cz = (z0 + z1) * .5; let r2 = 0;
  for (k = 0; k < pos.length; k += 3) r2 = Mx(r2, (pos[k] - cx) ** 2 + (pos[k + 1] - cy) ** 2 + (pos[k + 2] - cz) ** 2);
  return { tx, tz, empty: false, pos, norm, col, idx, bs: [cx, cy, cz, r2 ** .5], lake };
}

function recipeTex(k) {
  const [sz, ops] = SH.tex[k], [c, g] = mkCv(sz, sz);
  for (const op of ops) {
    if (op[0] === 'r') for (let a = 1; a < op.length; a++) { const [f, ...r] = op[a]; g.fillStyle = f; for (let i = 0; i < r.length; i += 4) g.fillRect(r[i], r[i + 1], r[i + 2], r[i + 3]); }
    else { const gr = g.createLinearGradient(op[1], op[2], op[3], op[4]); for (const [s, v] of op[5]) gr.addColorStop(s, v); g.fillStyle = gr; for (const r of op[6]) g.fillRect(...r); }
  }
  return Object.assign(new THREE.CanvasTexture(c), { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, colorSpace: THREE.SRGBColorSpace, anisotropy: 8 });
}

function folTex(pine, sz = treeSeason()) {
  const F = SH.tex.fol, S = 512, bg = F.bg[+!pine], [c, g] = mkCv(S, S), fc = F.c[+!pine]; let seed = F.s[+!pine];
  const pr = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const qc = (x0, y0, cx, cy, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke(); };
  const rgb = tn => `rgb(${Mr(fc[0] + tn * fc[1])},${Mr(fc[2] + tn * fc[3])},${Mr(fc[4] + tn * fc[5])})`;
  g.lineCap = 'round'; g.strokeStyle = F.st[+!pine];
  if (pine) {
    const hb = SH.tex.hubs; g.lineWidth = 4.2;
    for (let i = 1; i < hb.length; i++) qc(256, 268, 256 + (hb[i][0] - 256) * .45, 268 + (hb[i][1] - 268) * .55, hb[i][0], hb[i][1]);
    for (let p = 0; p < 2; p++) for (const [hx, hy] of hb) for (let i = 0, n = p ? 16 : 18; i < n; i++) {
      const a = i / n * MPI * 2 + pr() * .32, l = (p ? 36 : 44) + pr() * 44, tn = p ? .5 + pr() * .48 : .14 + pr() * .35, ma = a + (pr() - .5) * .16;
      g.strokeStyle = rgb(tn); g.lineWidth = (p ? 2.1 : 3) + pr() * (p ? 1.1 : 1.4);
      qc(hx, hy, hx + Mco(ma) * l * .52, hy + Ms(ma) * l * .52, hx + Mco(a) * l, hy + Ms(a) * l);
    }
  } else {
    const st = SH.tex.stems;
    if (sz.k === 'bare') g.strokeStyle = 'rgba(205,198,186,.97)'; // 잎 없는 겨울: 밝은 가지를 그려 두고 재질 색 배율로 회갈색을 낸다
    for (const [x0, y0, x1, y1, w] of st) { g.lineWidth = w; qc(x0, y0, (x0 + x1) * .5 + (pr() - .5) * 26, (y0 + y1) * .5 + (pr() - .5) * 18, x1, y1); }
    if (sz.k === 'bare') { // 잎 자리에 잔가지만: 가지마다 갈라지는 잔가지 두 단
      for (const [x0, y0, x1, y1, w] of st) for (let i = 0; i < 7; i++) {
        const t = .25 + i / 6 * .75, bx = x0 + (x1 - x0) * t, by = y0 + (y1 - y0) * t, a = Mat(y1 - y0, x1 - x0) + (i & 1 ? -1 : 1) * (.5 + pr() * .6), l = 26 + pr() * 30;
        const ex = bx + Mco(a) * l, ey = by + Ms(a) * l; g.lineWidth = Math.max(1.1, w * .42); qc(bx, by, bx + Mco(a) * l * .5 + (pr() - .5) * 8, by + Ms(a) * l * .5 + (pr() - .5) * 8, ex, ey);
        for (let j = 0; j < 2; j++) { const b = a + (j ? .55 : -.55) + (pr() - .5) * .3, m = 10 + pr() * 14; g.lineWidth = 1; qc(ex, ey, ex + Mco(b) * m * .5, ey + Ms(b) * m * .5, ex + Mco(b) * m, ey + Ms(b) * m); }
      }
    } else {
    const leaf = (cx, cy, a, l, w, tn) => {
      g.save(); g.translate(cx, cy); g.rotate(a); g.fillStyle = rgb(tn);
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * .46, -w, l, 0); g.quadraticCurveTo(l * .46, w, 0, 0); g.fill();
      g.strokeStyle = F.st[2]; g.lineWidth = 1.3; g.beginPath(); g.moveTo(2, 0); g.lineTo(l * .86, 0); g.stroke(); g.restore();
    };
    for (let p = 0; p < 2; p++) for (const [x0, y0, x1, y1] of st) {
      const dx = x1 - x0, dy = y1 - y0, ba = Mat(dy, dx), n = p ? 4 : 5;
      for (let i = 0; i < n; i++) {
        const t = .22 + i / (n - 1) * .78 + (pr() - .5) * .08, l = (p ? 38 : 46) + pr() * 28;
        leaf(x0 + dx * t + (pr() - .5) * 28, y0 + dy * t + (pr() - .5) * 24, ba + (i & 1 ? -1 : 1) * (.42 + pr() * .65), l, l * (.34 + pr() * .14), p ? .5 + pr() * .48 : .12 + pr() * .38);
      }
      if (p) leaf(x1, y1, ba + (pr() - .5) * .35, 40 + pr() * 20, 16 + pr() * 6, .72 + pr() * .26);
    }
    }
  }
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 16) { d[i] = bg[0]; d[i + 1] = bg[1]; d[i + 2] = bg[2]; }
  g.putImageData(img, 0, 0);
  return Object.assign(new THREE.CanvasTexture(c), { colorSpace: THREE.SRGBColorSpace, anisotropy: 4 });
}

const loadPbr = (rel, srgb, ry = 1) => new Promise(res => {
  if (typeof Image > 'u') return res(null);
  const img = new Image(); img.crossOrigin = 'anonymous'; let done = 0;
  const fin = t => { if (!done) { done = 1; clearTimeout(tm); res(t); } }, tm = setTimeout(() => fin(null), 4e3);
  img.onload = () => { if (done) return; const t = new THREE.Texture(img); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, ry); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; fin(t); };
  img.onerror = () => fin(null); img.src = assetUrl(rel);
});

const _px = { uTime: { value: 0 }, uNight: { value: 0 }, uFacadeFill: { value: 0 }, uSkyTint: { value: new THREE.Color(0x7bb2e2) }, uWindowRates: { value: WINDOW_LIGHT_RATES.noon }, uWet: { value: 0 }, uSnow: { value: 0 }, uHo: { value: new Float32Array(128) }, uSZ: { value: new Float32Array(96) }, uLn: { value: null }, uLnO: { value: new Float32Array(4) }, uR01O: { value: new THREE.Vector3() } };
// uR01O: 8192 m grid anchor near the camera. Fine world-space detail (wall, roof, road, terrain, ground, shop) reads world position minus this
// (vR01L, v*L in wvV, vGdW) with an exact anchor phase (r03 in data/streamer-shaders.json), so float precision holds 300 km from the Seoul origin.
const cl01 = v => (v > 0 ? (v < 1 ? v : 1) : 0);
export const setParallaxNight = v => { _px.uNight.value = cl01(v); };
export const nightUniform = _px.uNight; // 0(낮)~1(밤). 밤에만 켜지는 소품이 같은 값을 읽는다.
export const setWeatherPbr = (w, s) => { _px.uWet.value = cl01(w); _px.uSnow.value = cl01(s); };
export function setStreamerShaders(d) { SH = d; }
if (!import.meta.env?.PROD) {
  const g = typeof process < 'u' && process.getBuiltinModule;
  if (g) try { const f = g('node:fs'), p = g('node:path'), u = g('node:url'); SH = JSON.parse(f.readFileSync(p.resolve(p.dirname(u.fileURLToPath(import.meta.url)), '../public/data/streamer-shaders.json'), 'utf8')); } catch {}
}

const pFrag = (s, pairs) => { for (const [k, v] of pairs || []) s = s.replace(`#include <${k}>`, `#include <${k}>\n${v}`); return s; };
// t45Cell(data/streamer-shaders.json 창 GLSL 3벌)이 vT45를 정수로 다시 더함: ivec2(floor(vMapUv)) + 반올림 블록*512, 합 약 32,784를 float로 만들지 않아
//   highp(층 경계 0.4% 반올림),mediump(±16층) 모두 정확. 그래서 여기 float 재조합 replaceAll은 뺌. misc.t45v의 vEmissiveMapUv도 #ifdef 가드(bldg-d A5cq 검토 nit ①②)
// 밤 간판(tex.s1): 띠 가운데 작은 상자만 빛나던 것 → 띠 전체 어둑한 아크릴 판. 글자는 shop color_fragment shT가 가게 칸(t45Cell bay)마다 해시로
//, 글자 수 3~7,폭 30~72%,위치,글자색(어두운 판엔 흰/노랑, 밝은 판엔 검정),획 6종 조합, 먼 곳은 fwidth로 가는 줄. 밤엔 판의 3배 발광. `estimated`
const t45Uv = sh => { sh.vertexShader = pFrag(sh.vertexShader, SH?.misc?.t45v); sh.fragmentShader = pFrag(sh.fragmentShader, [['common', SH.misc.gl[0]]]).replace('vMapUv.y>=512.', 'vT45>=256.'); };
// v*L: world position minus the uR01O anchor, built from the model matrix translation so fine detail keeps float precision far from Seoul
const wvV = (s, p, h = SH.misc.gl[6]) => pFrag(s, [['common', `varying vec3 v${p}W,v${p}N,v${p}L;${SH.misc.r03u}`], [h, `v${p}W=(modelMatrix*vec4(transformed,1.)).xyz;v${p}N=normalize(mat3(modelMatrix)*objectNormal);v${p}L=mat3(modelMatrix)*transformed+(modelMatrix[3].xyz-uR01O);`]]);
const hookM = (m, k, fn) => { m.onBeforeCompile = fn; m.customProgramCacheKey = () => k; return m; };
const pTerr = (sh, c = '', col = '', rgh = '', nrm = '') => {
  const T = SH?.terrain || ['', '', '', ''], gl = SH.misc.gl; Object.assign(sh.uniforms ||= {}, _px);
  sh.vertexShader = wvV(sh.vertexShader, 'Tr');
  sh.fragmentShader = pFrag(sh.fragmentShader, [['common', T[0] + c], [gl[7], T[1] + col], [gl[8], T[2] + rgh], [gl[9], T[3] + nrm], [gl[10], gl[1]]]);
};
// 땅의 철: 풀과 숲(초록이 도는 땅색)만 겨울엔 마른 잔디와 낙엽 숲의 누런 갈색으로, 단풍철엔 조금 누렇게. 소나무 숲이 섞여 있어 다 바꾸지 않는다(겨울 75%).
// 날짜 규칙은 treeSeason(추정). 상수로 구워 넣어 프레임 비용 없음
const seasonGlsl = (z = treeSeason()) => { const [t, a] = z.k === 'bare' ? ['1.25,1.05,.68', .75] : z.k === 'autumn' ? ['1.35,1.,.55', .35 * z.a] : [null, 0];
  return t && a > .01 ? `{float sgN=clamp((diffuseColor.g-max(diffuseColor.r,diffuseColor.b))/max(diffuseColor.g,1e-3)*4.,0.,1.);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(dot(diffuseColor.rgb,vec3(.42,.42,.16)))*vec3(${t}),sgN*${a.toFixed(3)});}\n` : ''; };
export const installTerrainDetail = m => { const sg = seasonGlsl(); return hookM(m, 'seoul-natural-terrain-v2' + (sg ? '-' + treeSeason().k : ''), s => { pTerr(s); if (sg) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', sg + '#include <emissivemap_fragment>'); }); };
export function installGroundDetail(mat) {
  const pH = mat.onBeforeCompile, pK = mat.customProgramCacheKey;
  mat.onBeforeCompile = (s, r) => {
    pH?.call(mat, s, r); const G2 = SH?.ground || ['', '', ''], gl = SH.misc.gl;
    s.vertexShader = pFrag(s.vertexShader, [['common', gl[2]], [gl[6], gl[3]]]);
    s.fragmentShader = pFrag(s.fragmentShader, [['common', G2[0]], [gl[7], G2[1]]]).replace(gl[11], G2[2] + '\n' + gl[11]);
  };
  mat.customProgramCacheKey = () => (pK ? pK.call(mat) + '+' : '') + 'sentinel14c-ground-detail-v1';
}
const keepHook = mat => { mat.clone = function () { const c = Object.getPrototypeOf(this).clone.call(this); c.onBeforeCompile = this.onBeforeCompile; c.customProgramCacheKey = this.customProgramCacheKey; return c; }; };

export function installTerrainHooks(mat) {
  installTerrainDetail(mat);
  installGroundDetail(mat);
  keepHook(mat);
}

export function makeGeo(pk) {
  const g = new THREE.BufferGeometry();
  for (const [k, a, n] of SH.ui.stS.ga) if (pk[k]) g.setAttribute(a, new THREE.BufferAttribute(pk[k], n));
  if (pk.idx) g.setIndex(new THREE.BufferAttribute(pk.idx, 1));
  if (pk.bs) g.boundingSphere = mkBs(pk.bs); else g.computeBoundingSphere();
  return g;
}
const pkBytes = p => p ? SH.ui.stS.ak.reduce((s, k) => s + (p[k]?.byteLength || 0), 0) : 0;
const upBytes = b => !b || b.empty ? 0 : b.pos ? pkBytes(b) : SH.ui.stS.pk.reduce((s, k) => s + pkBytes(b[k]), (b.trees0Mats?.byteLength || 0) + (b.trees1Mats?.byteLength || 0));
function collectDisp(root, out) {
  root.traverse(o => {
    if (!o.isMesh && !o.isSprite) return;
    if (!o.userData?.sharedGeo && o.geometry) out.push(o.geometry);
    if (o.isInstancedMesh && typeof o.dispose === 'function') out.push(o);
    if (o.userData?.ownMat && o.material) for (const m of [].concat(o.material)) if (m) {
      for (const t of [m.map, m.emissiveMap, m.normalMap, m.roughnessMap, m.metalnessMap, m.alphaMap]) if (t) out.push(t);
      out.push(m);
    }
  });
}

// bcK: 32 m 칸 열쇠를 작은 정수(Smi) 범위로(15비트씩, 1,048 km마다 겹치지만 건물 상자 검사로 걸러져 결과 같음). 큰 수 열쇠는 조회마다 힙 숫자를 만들었다
const bcK = (i, j) => ((i & 0x7fff) << 15) | (j & 0x7fff), NOB = [];
const cKey = (tx, tz) => tx * 65536 + tz, RCELL = 20, rcKey = (x, z) => x * 131072 + z;
function slopeTop(b, x, z) {
  const r = b.ridge; if (!r) return b.top;
  const dx = r[2] - r[0], dz = r[3] - r[1], L = Mh(dx, dz) || 1, ux = dx / L, uz = dz / L, qx = x - r[0], qz = z - r[1], a = qx * ux + qz * uz;
  const perp = Ma(qx * uz - qz * ux) / r[5], end = r[6] ? Mx(0, -a, a - L) / r[6] : 0, e = Mn(1, Mx(perp, end)), h = L / 2, u = Ma(a - h), U = h + r[6];
  if (!b.gw) return b.top - r[4] * e;
  return b.top - (r[4] + .18) * e + .3 * (end > perp ? perp : (qx * uz - qz * ux) * (a - h) < 0 ? Mn(u / U, perp) : Mx(0, u - h * (1 - perp)) / U) + (perp * r[5] < .15 && a > -.15 && a < L + .15 ? .3 : 0);
}
function triHitY(P, a, b, c, x, z) {
  const ax = P[a], az = P[a + 2], bx = P[b], bz = P[b + 2], cx = P[c], cz = P[c + 2], d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Ma(d) < 1e-8) return NaN;
  const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
  if (u < -1e-3 || u > 1.001) return NaN;
  const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
  return v < -1e-3 || u + v > 1.001 ? NaN : u * P[a + 1] + v * P[b + 1] + (1 - u - v) * P[c + 1];
}

export const pickY = (b, y, c = Infinity) => {
  if (!(y > -1e8)) return b;
  if (!(b > -1e8) || c >= 1e8) return Mx(b, y);
  const db = Ma(b - c), dy = Ma(y - c);
  return dy <= 1.4 ? (db <= 1.4 ? Mx(b, y) : y) : db <= 1.4 ? b : dy < db + (y > b ? .3001 : -.3) ? y : b;
};

export class ChunkCollider {
  constructor() {
    this.quads = quadsOf; this.byChunk = new Map(); this._n = new Map(); this._gn = new Map();
    this._p = new Map(); this._g = new Map(); this._pg = new Map(); this._wq = []; this._c = []; this._rh = {};
    this._l = []; this._bg = new WeakMap(); this._h = { nx: 0, nz: 0, b: null }; this.extra = []; this.propObstacles = null; this.lastRoof = null;
  }
  _nk(k) { const c = k.indexOf(','); return cKey(+k.slice(0, c), +k.slice(c + 1)); }
  setChunk(key, list) {
    const nk = this._nk(key); this._gn.delete(nk);
    if (list?.length) { this.byChunk.set(key, list); this._n.set(nk, list); } else { this.byChunk.delete(key); this._n.delete(nk); }
  }
  setRoad(key, pk) {
    const nk = this._nk(key); this._g.delete(nk); this._pg.delete(nk);
    if (pk?.idx?.length) { this._p.set(nk, pk); this._wq.push(nk); } else this._p.delete(nk);
  }
  // 도로 충돌 격자는 처음 물을 때 청크 하나를 통째로 만들어 수십 ms 걸렸다. 붙은 청크부터 프레임마다 조금씩(warm) 미리 만들고,
  // 다 안 된 청크를 물으면 이어서 끝까지 만든다(결과 같음)
  warm(ms, x, z) {
    let end = performance.now() + ms; const q = this._wq;
    // 플레이어와 가까운 청크부터(차가 나타나고 플레이어가 밟는 곳이 먼저 필요하다)
    if (x === x && q.length) { let bi = 0, bd = Infinity; for (let i = 0; i < q.length; i++) { const tx = Math.round(q[i] / 65536), tz = q[i] - tx * 65536, d = (tx * CHUNK_SIZE + CHUNK_SIZE / 2 - x) ** 2 + (tz * CHUNK_SIZE + CHUNK_SIZE / 2 - z) ** 2; if (d < bd) bd = d, bi = i; } if (bi) q.unshift(q.splice(bi, 1)[0]); if (bd < (CHUNK_SIZE * .5 + 250) ** 2 * 2) end += 4; }
    while (this._wq.length && performance.now() < end) { const nk = this._wq[0]; if (this._g.has(nk) || !this._p.has(nk) || this._rb(nk, end)) this._wq.shift(); }
  }
  _rg(nk) { const g = this._g.get(nk); return g !== undefined ? g : this._p.has(nk) ? (this._rb(nk, Infinity), this._g.get(nk)) : null; }
  _rb(nk, end) {
    const pk = this._p.get(nk); let st = this._pg.get(nk);
    if (!st) this._pg.set(nk, st = { g: new Map(), i: 0 });
    const g = st.g, P = pk.pos, N = pk.norm, I = pk.idx, D = pk.detail;
    const h2 = (u, v) => (P[u] - P[v]) ** 2 + (P[u + 2] - P[v + 2]) ** 2, vE = (u, v) => h2(u, v) < .04 && Ma(P[u + 1] - P[v + 1]) > .44;
    for (let i = st.i; i < I.length; i += 3) {
      if (!(i % 768) && i > st.i && performance.now() > end) { st.i = i; return false; }
      const i0 = I[i], a = i0 * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, det = D ? D[i0] : 0;
      const ny = (N[a + 1] + N[b + 1] + N[c + 1]) / 3, y0 = Mn(P[a + 1], P[b + 1], P[c + 1]), y1 = Mx(P[a + 1], P[b + 1], P[c + 1]);
      const d0 = h2(a, b), d1 = h2(b, c), d2 = h2(c, a);
      const surf = ny > .45 && (det >= 0 || Mn(d0, d1, d2) > .15 && y1 < heightAt((P[a] + P[b] + P[c]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3) + .95);
      const wall = !surf && det < 0 && Ma(ny) <= .45 && (vE(a, b) || vE(b, c) || vE(c, a));
      if (!surf && !wall) continue;
      let nh, e;
      if (wall) { nh = Mh(N[a], N[a + 2]); if (nh < .5) continue; e = d0 >= d1 && d0 >= d2 ? [a, b] : d1 >= d2 ? [b, c] : [c, a]; }
      const pad = wall ? 2.8 : .05;
      for (let ix = Mf((Mn(P[a], P[b], P[c]) - pad) / RCELL), x1 = Mf((Mx(P[a], P[b], P[c]) + pad) / RCELL); ix <= x1; ix++)
        for (let iz = Mf((Mn(P[a + 2], P[b + 2], P[c + 2]) - pad) / RCELL), z1 = Mf((Mx(P[a + 2], P[b + 2], P[c + 2]) + pad) / RCELL); iz <= z1; iz++) {
          const ck = rcKey(ix, iz), cl = g.get(ck) || g.set(ck, { p: P, d: D, s: [], w: [] }).get(ck);
          if (surf) cl.s.push(a, b, c); else cl.w.push(P[e[0]], P[e[0] + 2], P[e[1]], P[e[1] + 2], y0, y1, N[a] / nh, N[a + 2] / nh);
        }
    }
    this._pg.delete(nk); this._g.set(nk, g); return true;
  }
  hasRoad(tx, tz) { return this._p.get(cKey(tx, tz)) || null; }
  // 반경 r 안의 도로 충돌 격자가 다 만들어졌는지. 아니면 그 청크를 warm 줄 맨 앞으로 당긴다(물으면 한 번에 만들어 수십 ms 걸리므로 급하지 않은 쪽은 기다린다)
  roadReady(x, z, r = 40) {
    let ok = true;
    for (let tx = Mf((x - r) / CHUNK_SIZE), x1 = Mf((x + r) / CHUNK_SIZE); tx <= x1; tx++)
      for (let tz = Mf((z - r) / CHUNK_SIZE), z1 = Mf((z + r) / CHUNK_SIZE); tz <= z1; tz++) {
        const nk = cKey(tx, tz);
        if (this._p.has(nk) && !this._g.has(nk)) { ok = false; const i = this._wq.indexOf(nk); if (i > 0) this._wq.splice(i, 1), this._wq.unshift(nk); else if (i < 0) this._wq.unshift(nk); }
      }
    return ok;
  }
  _rc(x, z) {
    const out = this._c, tx = Mf(x / CHUNK_SIZE), tz = Mf(z / CHUNK_SIZE), lx = x - tx * CHUNK_SIZE, lz = z - tz * CHUNK_SIZE, ck = rcKey(Mf(x / RCELL), Mf(z / RCELL));
    out.length = 0;
    for (let dx = lx < 28 ? -1 : 0, x1 = lx > CHUNK_SIZE - 28 ? 1 : 0; dx <= x1; dx++)
      for (let dz = lz < 28 ? -1 : 0, z1 = lz > CHUNK_SIZE - 28 ? 1 : 0; dz <= z1; dz++) { const cl = this._rg(cKey(tx + dx, tz + dz))?.get(ck); if (cl) out.push(cl); }
    return out;
  }
  _sc(x, z, fn) { for (const cl of this._rc(x, z)) for (let i = 0, P = cl.p, S = cl.s; i < S.length; i += 3) { const y = triHitY(P, S[i], S[i + 1], S[i + 2], x, z); if (y === y) fn(y, cl, S[i]); } }
  roadAt(x, z, maxY = Infinity, refY = Infinity) {
    let best = bridgeSurfaceAt(x, z, 1.5, maxY) ?? -Infinity;
    for (const { p, s } of this._rc(x, z)) for (let i = 0; i < s.length; i += 3) {
      const y = triHitY(p, s[i], s[i + 1], s[i + 2], x, z);
      if (y <= maxY) best = pickY(best, y, refY);
    }
    return best;
  }
  sidewalkAt(x, z, maxD = 1) {
    let best = -Infinity;
    for (const { p, s, d } of this._rc(x, z)) for (let i = 0; i < s.length; i += 3) {
      const a = s[i], dt = d?.[a / 3];
      if (dt >= 1 && dt <= maxD) {
        const y = triHitY(p, a, s[i + 1], s[i + 2], x, z);
        if (y > best) best = y;
      }
    }
    return best;
  }
  // 보도 2, 차도 1, 없음 0: sidewalkAt(x, z) + roadAt(x, z)를 칸 한 번 훑기로 (br이면 한강 교량 상판도 차도)
  kindAt(x, z, br) {
    let k = 0;
    for (const { p, s, d } of this._rc(x, z)) for (let i = 0, y; i < s.length; i += 3) if ((y = triHitY(p, s[i], s[i + 1], s[i + 2], x, z)) === y) { if (d?.[s[i] / 3] === 1) return 2; k = 1; }
    return k || (br && bridgeSurfaceAt(x, z, 1.5) !== null ? 1 : 0);
  }
  surfaceAt(x, z, refY = Infinity, step = 1.6) { return pickY(heightAt(x, z), this.roadAt(x, z, refY + step, refY), refY); }
  roadCeilAt(x, z, y0, y1) {
    let best = bridgeCeilAt(x, z, y0, y1), gh = NaN;
    this._sc(x, z, y => { const bot = y - 1.38; if (y0 < y - .35 && y1 > bot && bot < best) { if (gh !== gh) gh = heightAt(x, z); if (y > gh + 1.8) best = bot; } }); return best;
  }
  addExtra(list) { this.extra.push(...list); }
  // 건물 목록(청크별, extra)이 크면 32m 칸 격자(상자 + 8m)로 나눠 p가 든 칸의 건물만 본다(목록 순서 유지, 길이나 처음,끝 항목이 바뀌면 다시 만든다, 반경 3m 넘으면 전체)
  _bc(list, p, r) {
    if (list.length < 48 || r > 3) return list;
    let G = this._bg.get(list);
    if (!G || G.n !== list.length || G.f !== list[0] || G.l !== list[list.length - 1]) {
      G = { n: list.length, f: list[0], l: list[list.length - 1], m: new Map() };
      for (const b of list) for (let i = Mf((b.x0 - 8) / 32), i1 = Mf((b.x1 + 8) / 32); i <= i1; i++) for (let j = Mf((b.z0 - 8) / 32), j1 = Mf((b.z1 + 8) / 32); j <= j1; j++) { const k = bcK(i, j), a = G.m.get(k); a ? a.push(b) : G.m.set(k, [b]); }
      this._bg.set(list, G);
    }
    return G.m.get(bcK(Mf(p.x / 32), Mf(p.z / 32))) || NOB;
  }
  push(p, r, y = -Infinity) {
    let hit = null; const tx = Mf(p.x / CHUNK_SIZE), tz = Mf(p.z / CHUNK_SIZE), lists = this._l, gOnly = y === -Infinity;
    lists.push(this.extra); if (this.propObstacles) lists.push(this.propObstacles);
    const k0 = lists.length;
    n3((dx, dz) => {
      const nk = cKey(tx + dx, tz + dz);
      let l = gOnly ? this._gn.get(nk) : this._n.get(nk);
      if (gOnly && !l) { const raw = this._n.get(nk); if (raw) this._gn.set(nk, l = raw.filter(b => b.bx === undefined)); }
      if (l) lists.push(l);
    });
    for (let it = 0; it < 3; it++) {
      let moved = false;
      for (let li = 0; li < lists.length; li++) for (const b0 of li && li < k0 ? lists[li] : this._bc(lists[li], p, r)) {
        if (p.x < b0.x0 - r || p.x > b0.x1 + r || p.z < b0.z0 - r || p.z > b0.z1 + r || y > b0.top || b0.ledge || b0.bx !== undefined && y < (b0.rt ?? b0.top - 3) || y > slopeTop(b0, p.x, p.z)) continue;
        for (const b of quadsOf(b0)) {
          const P = b.pts, n = P.length / 2; let inside = pointInPoly(p.x, p.z, P), best = Infinity, qx = 0, qz = 0;
          for (let i = 0, j = n - 1; i < n; j = i++) { segProj(p.x, p.z, P[i * 2], P[i * 2 + 1], P[j * 2], P[j * 2 + 1]); if (_sp[3] < best) { best = _sp[3]; qx = _sp[1]; qz = _sp[2]; } }
          if (inside || Msq(best) < r) {
            let nx = p.x - qx, nz = p.z - qz; const L = Mh(nx, nz) || 1; nx /= L; nz /= L;
            if (inside) { nx = -nx; nz = -nz; }
            if (b.in) {
              const ix = P[4] + P[6] - P[0] - P[2], iz = P[5] + P[7] - P[1] - P[3], M = Mh(ix, iz) || 1, ux = ix / M, uz = iz / M;
              if ((p.x - P[0]) * ux + (p.z - P[1]) * uz >= 0) { const s = (p.x - P[4]) * ux + (p.z - P[5]) * uz; nx = ux; nz = uz; qx = p.x - s * ux; qz = p.z - s * uz; }
            }
            p.x = qx + nx * (r + .01); p.z = qz + nz * (r + .01); hit = this._h; hit.nx = nx; hit.nz = nz; hit.b = b; moved = true;
          }
        }
      }
      if (!gOnly) {
        const bh = pushBridgeWalls(p, r, y, this._h); if (bh) { hit = bh; moved = true; }
        for (const cl of this._rc(p.x, p.z)) for (let wi = 0, W = cl.w; wi < W.length; wi += 8) {
          if (y < W[wi + 4] - .15 || y > W[wi + 5] + .25) continue;
          const [t, cx, cz, d2] = segProj(p.x, p.z, W[wi], W[wi + 1], W[wi + 2], W[wi + 3]), rx = p.x - cx, rz = p.z - cz, d = Msq(d2);
          const nx = W[wi + 6], nz = W[wi + 7], s = rx * nx + rz * nz, mid = t > 0 && t < 1;
          if (d < r && (mid ? s >= -.17 : s > 0)) {
            const k = mid ? r + .01 - s : (r + .01 - d) / (d || 1);
            p.x += (mid ? nx : rx) * k; p.z += (mid ? nz : rz) * k; hit = this._h; hit.nx = nx; hit.nz = nz; hit.b = this._rh; moved = true;
          }
        }
      }
      if (!moved) break;
    }
    lists.length = 0; this._h.b = hit ? hit.b : null; return hit;
  }
  // 땅 높이 막힘 검사(소품 자리 고르기): push(p, r)가 무언가를 밀었을지만 답한다. 첫 겹침에서 바로 끝내고 p를 옮기지 않는다
  // (push는 첫 바퀴에서 겹침이 없으면 끝나고, 있으면 그 자리에서 hit이 정해지므로 답이 같다. 버스 정류장,가로등 배치 시간의 대부분이었다)
  hits(p, r) {
    const tx = Mf(p.x / CHUNK_SIZE), tz = Mf(p.z / CHUNK_SIZE), lists = this._l;
    lists.push(this.extra); if (this.propObstacles) lists.push(this.propObstacles);
    const k0 = lists.length;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { // n3과 같은 순서, 호출마다 클로저를 만들지 않게
      const nk = cKey(tx + dx, tz + dz);
      let l = this._gn.get(nk);
      if (!l) { const raw = this._n.get(nk); if (raw) this._gn.set(nk, l = raw.filter(b => b.bx === undefined)); }
      if (l) lists.push(l);
    }
    let hit = false;
    out: for (let li = 0; li < lists.length; li++) for (const b0 of li && li < k0 ? lists[li] : this._bc(lists[li], p, r)) {
      if (p.x < b0.x0 - r || p.x > b0.x1 + r || p.z < b0.z0 - r || p.z > b0.z1 + r || b0.ledge || b0.bx !== undefined && (b0.rt ?? b0.top - 3) > -Infinity) continue;
      for (const b of quadsOf(b0)) {
        const P = b.pts, n = P.length / 2;
        if (pointInPoly(p.x, p.z, P)) { hit = true; break out; }
        let best = Infinity;
        for (let i = 0, j = n - 1; i < n; j = i++) { segProj(p.x, p.z, P[i * 2], P[i * 2 + 1], P[j * 2], P[j * 2 + 1]); if (_sp[3] < best) best = _sp[3]; }
        if (Msq(best) < r) { hit = true; break out; }
      }
    }
    lists.length = 0; return hit;
  }
  roofAt(x, z, y, step = .6) {
    const tx = Mf(x / CHUNK_SIZE), tz = Mf(z / CHUNK_SIZE), q0 = { x, z }; let best = -Infinity; this.lastRoof = null;
    n3((dx, dz) => {
      for (const b of this._bc(this._n.get(cKey(tx + dx, tz + dz)) || [], q0, 0)) {
        if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1 || b.ledge && (y === Infinity || y + step < b.lb)) continue;
        const top = b.ledge ? Mn(b.top, b.lb + Mf((y + step - b.lb) / b.ledge) * b.ledge) : slopeTop(b, x, z);
        if (top > y + step || top <= best || b.in && y < Infinity) continue;
        for (const q of quadsOf(b)) if (pointInPoly(x, z, q.pts)) { best = top; this.lastRoof = q; break; }
      }
    });
    return best;
  }
}

function buildHLODMesh(scene, buf) {
  const blocks = decodeHLOD(buf);
  if (!blocks.length) return null;
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), mat = new THREE.MeshStandardMaterial({ roughness: .94, metalness: .04, envMapIntensity: .22 });
  if (SH?.hlod) hookM(mat, 'hlod-facade-v1', sh => { // 원거리 상자: 층,창 띠(해상 안 되면 평균 톤)로 파스텔 상자 대신 건물처럼, 밤엔 약 25% 창 불빛 카펫
    sh.uniforms.uNight = _px.uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHw,vHn;').replace('#include <project_vertex>', SH.hlod[0] + '\n#include <project_vertex>');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;varying vec3 vHw,vHn;').replace('#include <color_fragment>', '#include <color_fragment>\n' + SH.hlod[1]).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + SH.hlod[2]);
  });
  const im = Object.assign(new THREE.InstancedMesh(geo, mat, blocks.length), { frustumCulled: false });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  const byC = new Map(), refs = new Uint8Array(blocks.length), msk = new Uint8Array(blocks.length), cMsk = new Set();
  const ckOf = (tx, tz) => (tx + 32768) * 65536 + tz + 32768;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i], yaw = b.yaw || 0;
    m4.compose(p.set(b.cx, heightAt(b.cx, b.cz) - 1.5, b.cz), q.setFromAxisAngle(Y, -yaw), s.set(b.w, b.h + 1.5, b.d));
    im.setMatrixAt(i, m4); im.setColorAt(i, c.setRGB(b.r / 255, b.g / 255, b.b / 255, THREE.SRGBColorSpace));
    const cs = Ma(Mco(yaw)), sn = Ma(Ms(yaw)), ex = Mx(0, cs * b.w * .5 + sn * b.d * .5 - .5), ez = Mx(0, sn * b.w * .5 + cs * b.d * .5 - .5);
    for (let tx = Mf((b.cx - ex) / CHUNK_SIZE); tx <= Mf((b.cx + ex) / CHUNK_SIZE); tx++)
      for (let tz = Mf((b.cz - ez) / CHUNK_SIZE); tz <= Mf((b.cz + ez) / CHUNK_SIZE); tz++) { const ck = ckOf(tx, tz); (byC.get(ck) || byC.set(ck, []).get(ck)).push(i); }
  }
  im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
  const baseM = im.instanceMatrix.array.slice(); let fullP = false;
  im.instanceMatrix.onUpload(() => { fullP = false; }); scene.add(im);
  function setChunkMasked(tx, tz, hide) {
    const ck = ckOf(tx, tz), wh = !!hide; if (wh === cMsk.has(ck)) return false;
    wh ? cMsk.add(ck) : cMsk.delete(ck);
    const list = byC.get(ck); if (!list) return false;
    const arr = im.instanceMatrix.array; let ch = false;
    for (const idx of list) {
      const f = (refs[idx] = wh ? refs[idx] + 1 : Mx(0, refs[idx] - 1)) > 0 ? 1 : 0;
      if (msk[idx] === f) continue; msk[idx] = f;
      const o = idx * 16; for (let e = 0; e < 12; e++) if (!f || e % 4 !== 3) arr[o + e] = f ? 0 : baseM[o + e];
      ch = true; if (!fullP) im.instanceMatrix.addUpdateRange(o, 16);
    }
    if (ch) { const a = im.instanceMatrix; if (!fullP && a.updateRanges.length > 64) { a.clearUpdateRanges(); fullP = true; } a.needsUpdate = true; }
    return ch;
  }
  // 블록 객체 2만 4천 개와 블록별 청크 목록(힙 약 4.5 MB)은 그린 뒤 들고 있지 않는다. 검사 도구가 읽을 때만 잠깐 다시 만든다.
  let cB = null, cC = null; const tmp = () => setTimeout(() => { cB = cC = null; }, 3e3);
  return {
    mesh: im, mat, setChunkMasked,
    get blocks() { if (!cB) { cB = decodeHLOD(buf); tmp(); } return cB; },
    get blockChunks() { if (!cC) { cC = Array.from({ length: refs.length }, () => []); for (const [ck, l] of byC) for (const i of l) cC[i].push(ck); tmp(); } return cC; },
  };
}

export function createChunkStreamer(scene, manifest, overviewBuf, hlodBuf, zeroHitch = null) {
  const UI = SH.ui, SS = UI.stS, NM = SS.nm;
  const root = Object.assign(new THREE.Group(), { name: NM[1] }), tGrp = Object.assign(new THREE.Group(), { name: NM[2] });
  scene.add(root, tGrp);
  const terrainMat = mkTerrMat(), lakeMat = mkLakeMat(), seoulLakeY = new Map();
  const cgc = buildCgcMeshes(root, lakeMat);
  const stn = SEOUL_HERO_LANDMARKS.find(l => l.id === NM[3]), stnO = new THREE.Vector2((stn.lon - SEOUL_ORIGIN.lon) * SEOUL_ORIGIN.kx, (SEOUL_ORIGIN.lat - stn.lat) * SEOUL_ORIGIN.kz);
  // 지면은 불투명 패스에서 건물,도로 뒤(ro 1, 셸 풀 페이지가 이어받음), 원거리 개관 지형은 그 뒤(renderOrder 2)에 그려
  // 가려질 픽셀을 조기 깊이 테스트로 버린다. 결과 화면은 같고 겹쳐 그리기만 준다(강남 GPU 프레임 약 19% 감소).
  terrainMat.userData.ro = 1;
  const plazaMat = terrainMat.clone();
  installTerrainHooks(terrainMat);

  const pTex = folTex(1), lTex = folTex(0), fT = [pTex, lTex];
  const mats = Object.fromEntries(Object.entries(UI.mats).map(([k, d]) => [k, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: d.r, metalness: d.mt, envMapIntensity: d.ev,
    ...(d.m && { map: recipeTex(d.m) }), ...(d.em && { emissiveMap: recipeTex(d.em), emissive: new THREE.Color(d.e), emissiveIntensity: d.ei }),
    ...(d.ns && { normalScale: new THREE.Vector2(d.ns, d.ns) }), ...(d.po && { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    ...(d.c != null && { color: d.c }), ...(d.tx != null && { map: fT[d.tx], alphaTest: d.at, side: THREE.DoubleSide }),
  })]));
  { const tt = seasonTint(treeSeason()); mats.tree1.color.setRGB(tt[0], tt[1], tt[2]); } // 활엽 가로수 철 색 (치는 비용 없음: 재질 색 하나)
  const [r01W, r01R] = UI.r01.map(s => Object.fromEntries(s.split(',').map(k => [k, { value: k[0] === 'u' ? 0 : null }])));
  const uS = [{ uRS: { value: new THREE.Vector2(.5, 1) }, uRD: { value: .72 } }, r01W, null, r01R];
  for (const [mk, ck, ui, vp, vh, fk, t4] of UI.hk) hookM(mats[mk], ck, s => {
    Object.assign(s.uniforms, uS[ui], _px);
    s.vertexShader = vp === 'r01v' ? pFrag(s.vertexShader, SH?.misc?.r01v) : wvV(s.vertexShader, vp, vh || undefined);
    if (vh === 'rd') s.vertexShader = pFrag(s.vertexShader, [['common', SH.misc.gl[4]], [SH.misc.gl[6], SH.misc.gl[5]]]);
    s.fragmentShader = pFrag(s.fragmentShader, SH?.[fk]); if (t4) t45Uv(s);
  });
  [mats.tree0, mats.tree1].forEach(m => hookM(m, UI.hk2[0], s => { s.uniforms.uNight = _px.uNight; s.fragmentShader = pFrag(s.fragmentShader, SH?.misc?.fol); }));
  hookM(plazaMat, UI.hk2[1], s => { Object.assign(s.uniforms, r01R, _px, { uPlazaOrigin: { value: stnO } }); pTerr(s, ...(SH?.plaza || [])); });
  [mats.wall, mats.shop, mats.road, mats.glass, mats.tree0, mats.tree1, plazaMat].forEach(keepHook);

  const pbrTexs = [pTex, lTex]; pbrTexs.forEach(t => zeroHitch?.initTexture?.(t));
  const pbrP = Promise.all(UI.pbr.map(n => loadPbr(`textures/${n}.webp`, n.endsWith('o'), n[0] === 'b' ? 2.5 : 1))).then(L => {
    const r0 = [r01W, r01R], bd = (m, sl, t) => t && (m[sl] = t, m.needsUpdate = true, pbrTexs.push(t));
    for (const [ri, fl, ak, nk, ia, in2] of UI.pbrB) { const a = L[ia], n = L[in2], u = r0[ri]; a && n ? (u[ak].value = a, u[nk].value = n, u[fl].value = 1, pbrTexs.push(a, n)) : (a?.dispose(), n?.dispose()); }
    for (const [mk, sl, i] of UI.pbrM) bd(mats[mk], sl, L[i]);
    if (L[11] && L[12]) { mats.trunk.color.setRGB(1.55, 1.5, 1.44); mats.trunk.normalScale.set(.9, .9); bd(mats.trunk, 'map', L[11]); bd(mats.trunk, NM[8], L[12]); } else { L[11]?.dispose(); L[12]?.dispose(); }
    pbrTexs.forEach(t => zeroHitch?.initTexture?.(t)); return pbrTexs;
  }).catch(() => pbrTexs);

  const tGeos = Object.fromEntries(UI.tGeo.map(([k, sp, a, b, c, d, e, ty, r, gv, bv]) => [k, colGeo((sp ? new THREE.SphereGeometry(a, b, c) : new THREE.CylinderGeometry(a, b, c, d, e)).translate(0, ty, 0), r, gv, bv, 0, 1)]));
  tGeos.ginkC = tGeos.zelkC; tGeos.ginkT = tGeos.zelkT;
  // Mid 청크 숲용 가벼운 원뿔 나무(삼각형 10개, 줄기 없음)
  { const cn = (r, h, y) => new THREE.CylinderGeometry(0, r, h, 5, 1, true).translate(0, y, 0).toNonIndexed(), A = cn(.27, .55, .45), B = cn(.19, .45, .74).rotateY(.63), G = new THREE.BufferGeometry();
    for (const k of ['position', 'normal']) G.setAttribute(k, new THREE.BufferAttribute(Float32Array.from([...A.attributes[k].array, ...B.attributes[k].array]), 3));
    tGeos.farC = colGeo(G, .03, .062, .026, 1, 1); A.dispose(); B.dispose(); } mats.far = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: .25, flatShading: true });
  const tSwap = []; let tGlbDone = false;
  const tGlbP = Promise.all(SS.tr.map(n => loadGlbGeometries(assetUrl(`${NM[5]}${n}.glb`)).catch(() => null))).then(glbs => {
    // 줄기 모델 밑동 반지름이 높이의 7%라 10 m 가로수 줄기가 1.4 m 굵기였다. 밑동은 절반, 가지 끝은 거의 그대로 가늘게 (서울 가로수 흉고 지름 30~50 cm 안팎)
    const thin = (G, ds) => { const a = G.attributes.position; for (let i = 0; i < a.count; i++) { const y = a.getY(i), t = y < .12 ? 0 : y > .55 ? 1 : (y - .12) / .43, f = .5 + .38 * t * t * (3 - 2 * t); a.setX(i, a.getX(i) * f); a.setZ(i, a.getZ(i) * f); } a.needsUpdate = true; G.boundingSphere = null; const c = G.attributes.color; if (c) { for (let i = 0; i < c.count; i++) { const l = (c.getX(i) + c.getY(i) + c.getZ(i)) / 3, k = l > 0 && l < .12 ? Mn(5, .12 / l) : 1; if (k > 1) c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k); if (ds) { const m = (c.getX(i) + c.getY(i) + c.getZ(i)) / 3; c.setXYZ(i, m + (c.getX(i) - m) * .6, m + (c.getY(i) - m) * .6, m + (c.getZ(i) - m) * .6); } } c.needsUpdate = true; } };
    const old = new Set(), sw = (sl, g) => g && (tGeos[sl] && old.add(tGeos[sl]), tGeos[sl] = g);
    glbs.forEach((g, i) => { const k = SS.tk[i]; if (g?.Canopy && g?.Trunk) { thin(g.Trunk, k === 'pine'); sw(k + 'C', g.Canopy); sw(k + 'T', g.Trunk); } });
    tGlbDone = true; for (const { im, sl } of tSwap) if (im && tGeos[sl]) im.geometry = tGeos[sl]; tSwap.length = 0;
    const live = new Set(Object.values(tGeos)); for (const g of old) if (!live.has(g)) g.dispose();
  }).catch(() => { tGlbDone = true; tSwap.length = 0; });

  const hlod = hlodBuf ? buildHLODMesh(scene, hlodBuf) : null;
  const poolSize = Mx(2, Mn(4, navigator.hardwareConcurrency || 2)), workers = [], pendingJobs = new Map(); let nextJobId = 1;

  const initDataP = loadWorkerData(assetUrl);

  const readyPromises = [];
  for (let i = 0; i < poolSize; i++) {
    const w = new Worker(new URL('./chunk-worker.js', import.meta.url), { type: 'module' }), sl = { w, busy: 0 };
    readyPromises.push(new Promise(res => { const f = e => { if (e.data?.type === 'ready') { w.removeEventListener('message', f); res(); } }; w.addEventListener('message', f); }));
    w.addEventListener('message', e => {
      const m = e.data; if (m.type !== 'built' && m.type !== 'error') return;
      sl.busy = Mx(0, sl.busy - 1); const j = pendingJobs.get(m.id);
      if (j) { pendingJobs.delete(m.id); m.type === 'error' ? j.reject(Error(m.message)) : j.resolve(m); }
      pumpQ();
    });
    workers.push(sl);
  }
  const hanB = getWorkerBridges();
  let communityData = null, commSignsMap = new Map(), treeClearC = [];
  const O = SEOUL_ORIGIN, toX = lo => (lo - O.lon) * O.kx, toZ = la => (O.lat - la) * O.kz;
  const lmEx = SEOUL_HERO_LANDMARKS.map(l => heroLandmarkExclusion(l, toX, toZ));
  const zPolys = (manifest.zones || []).map(z => z.poly).filter(p => p?.length >= 6);
  initDataP.then(({ bldgColors, treeClear, tables, community, commSigns, structs, bldgEra }) => {
    communityData = community; if (commSigns) commSignsMap = commSigns;
    treeClearC = (treeClear || []).map(([x, z, r2]) => [x, z, Msq(r2)]); bvCmt = -1;
    const haloRoads = haloRoadSegs(manifest.mapRoads);
    workers.forEach(sl => sl.w.postMessage({ type: 'init', grid: manifest.grid, overview: overviewBuf ? OV : null, hanBridges: hanB, roofPalette: ROOF_PALETTE, bldgColors, treeClear, tables, haloRoads, structs, bldgEra, sm: structs && new URL('structs/road-structs.js', document.baseURI).href }));
  });
  const workersReady = Promise.all(readyPromises);

  const loaded = new Map(), rawC = new Map(), inFl = new Map(), cQ = [];
  const tSet = new Set(manifest.terrain?.tiles || []), tKeys = new Map(), cKeys = new Map();
  for (const k of tSet) { const c = k.indexOf(','); tKeys.set(tKey(+k.slice(0, c), +k.slice(c + 1)), k); }
  for (const k in manifest.chunks) { const { tx, tz } = manifest.chunks[k]; cKeys.set(cKey(tx, tz), k); }
  const tTpl = manifest.terrain?.template || NM[4] + NM[6];
  const tRawC = new Map(), tFetch = new Map(), tLoaded = new Map(), tInFl = new Map(), tFast = new Set(), tQ = [], ctrls = new Map(), cmtQ = [], signQ = new Map(), signC = new Map();
  let sgRev = 0, flTok = 1, ctrlId = 1, abF = 0, spLbl = null, lCmt = 0, totCmt = 0, lPX = 0, lPZ = 0, hasP = false, lSpd = 0, lAlt = 0, lCam = null, totBF = 0, shEn = true, sgI = .08, actJ = 0, pDets = 0, lUpT = -1, cmtNx = false, upSer = 0;
  // P: 0:lCMs, 1:mCMs, 2:ovBF, 3:skFS, 4:mUpB, 5:cmtF, 6:defB, 7:dispI, 8:ovCM, 9:cMsN
  const P = new Float64Array(10), MAX_UP = 1572864, cMsRing = new Float32Array(1024), _cDir = new THREE.Vector3(), collider = new ChunkCollider(), MAX_J = poolSize * 2, pins = new Set(), pDisp = [];
  const QS = globalThis.location?.search || '', shell = /[?&]pool=0/.test(QS) ? null : createShellPool(root, scene);
  const shellFree = g => { for (const h of g.userData.shell || []) h.p ? (h.p.hs.delete(h), h.p.d = 1) : shell.free(h); };
  const ARCH_ON = /[?&]arch=1/.test(QS), archC = new Map();
  let archD = false, archM = null, krMod = null, krProm = null, lGFill = 0, lodCfg = UI.lods.high;
  const archP = ARCH_ON && import('./arch-instancing.js').then(m => (archM = m.createArchPool({ root, mats, assetUrl, heightAt, shadows: () => shEn }))).catch(() => null);
  const archSet = (k, a) => { if (a?.length ? archC.set(k, a) : archC.delete(k)) archD = true; };
  const krMetas = new Map(), nearKr = (x, z) => !G || x < G.x0 + 2600 || x > G.x0 + (G.nx - 1) * G.cell - 2600 || z < G.z0 + 2600 || z > G.z0 + (G.nz - 1) * G.cell - 2600
    // 서울 경계가 사각형이 아니라 안쪽 경계(강동, 광명, 부천 쪽)에서도 1.4 km 안에 서울 밖 칸이 있으면 전국 도로,지형을 켠다 (경계에서 도로가 끊겨 보이던 것)
    || [[1400, 0], [-1400, 0], [0, 1400], [0, -1400], [1000, 1000], [-1000, 1000], [1000, -1000], [-1000, -1000]].some(([a, b]) => !cKeys.has(cKey(Mf((x + a) / 500), Mf((z + b) / 500))));
  const getMeta = (tx, tz) => {
    let k = cKeys.get(cKey(tx, tz)), meta = k !== undefined ? manifest.chunks[k] : null;
    if (!meta && krMod?.hasLandChunk(tx, tz)) { k = chunkKey(tx, tz); meta = krMetas.get(k) || krMetas.set(k, { tx, tz, kr: 1, sFile: 1 }).get(k); }
    return meta ? [k, meta] : null;
  };
  const enableKorea = () => krMod ? Promise.resolve(krMod) : (krProm ||= import('./lazy-entry.js').then(async ({ createKoreaStreamer }) => {
    const k = createKoreaStreamer({ scene, manifest, assetUrl, seoulOv: OV, seoulTilesByNum: tDataN, terrainDetailInstaller: installTerrainDetail });
    k.setGroundFill(lGFill); await k.readyP; _kr = krMod = k; k.setGroundFill(lGFill); lUpT = -1; return k;
  }));

  const cMid = t => (t + .5) * CHUNK_SIZE, tMid = t => (t + .5) * TERRAIN_TILE_SIZE, isFast = () => lSpd > 28 || lAlt > 90;
  const distL = (x, z) => Mh(x - lPX, z - lPZ), isPin = (cx, cz, r) => { for (const p of pins) if (Mh(cx - p.x, cz - p.z) <= r) return true; return false; };
  const farUnp = (cx, cz, r) => distL(cx, cz) > r && !isPin(cx, cz, r);
  const withCtrl = async (cx, cz, ab, fn) => {
    if (!ab) return fn(undefined);
    const id = ctrlId++, ctrl = new AbortController(); ctrls.set(id, { ctrl, cx, cz });
    try { return await fn(ctrl.signal); } finally { ctrls.delete(id); }
  };
  // 길 중간 실제 횡단보도(OSM, scripts/build-seoul-crossings.mjs): 청크별 [판 시작점 x, z, ux, uz, 반폭, 등급]을 워커에 넘긴다
  // 어린이보호구역 근사 사각형(public/data/school-zones.json, scripts/build-school-zones.mjs): 플레이어 가까운 12곳만 도로 셰이더 uSZ로
  let szA = [], szX = 1e9, szZ = 0; fetch(assetUrl('data/school-zones.json')).then(r => r.json()).then(a => { szA = a; }, () => {});
  const xwP = fetch(assetUrl('data/seoul-crossings.bin')).then(r => r.ok ? r.arrayBuffer() : null).then(b => {
    const X = new Map(), d = b && new DataView(b);
    for (let i = 0, n = d ? d.getUint32(6, true) : 0; i < n; i++) {
      const q = 10 + i * 14, x = d.getInt32(q, true) / 10, z = d.getInt32(q + 4, true) / 10, k = Math.floor(x / 500) + ',' + Math.floor(z / 500);
      const ux = d.getInt16(q + 8, true) / 1e4, uz = d.getInt16(q + 10, true) / 1e4;
      (X.get(k) || X.set(k, []).get(k)).push(x - ux * 1.8, z - uz * 1.8, ux, uz, d.getUint8(q + 12) / 10, d.getUint8(q + 13));
    }
    return X;
  }).catch(() => new Map());
  const trFetch = (u, cx, cz, ab = true) => withCtrl(cx, cz, ab, sig => fetch(u, sig ? { signal: sig } : undefined));
  const fetchBuf = (u, cx, cz, ab) => trFetch(assetUrl(u), cx, cz, ab).then(r => { if (!r.ok) throw Error(u); return r.arrayBuffer(); });

  const tPools = new Map(), I4 = new THREE.Matrix4();
  const getTPool = (sl, m) => {
    let p = tPools.get(sl);
    if (!p) {
      const im = Object.assign(new THREE.InstancedMesh(tGeos[sl], m, sl === 'farC' ? 24576 : 8192), { count: 0, frustumCulled: false, receiveShadow: m !== mats.trunk });
      im.userData.sharedGeo = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (!tGlbDone) tSwap.push({ im, sl });
      root.add(im); tPools.set(sl, p = { im, hs: new Set() });
    }
    return p;
  };
  let nChunks;
  // [BLDG-B] bvReal starts as (and falls back to) an all-estimated Seoul grid, so a failed Seoul street tree grid load never drops the 25 building
  // rule for regional chunks (realTrees used to be null then, and every arterial, rural ones included, got estimated trees; reviewer 1211 nit)
  const BV_EST = { at: () => -1 };
  let bvX = 1e9, bvZ = 1e9, bvCmt = -1, bvAv = [], bvList = [], bvH = null, bvFn = null, bvReal = BV_EST;
  let bvJob = null;
  // 가로수 배치는 생성기로 프레임마다 3 ms까지만 돌린다 (빠른 비행 중 한 번에 20 ms 걸렸다). 다 끝나면 한꺼번에 바꿔 끼우고, 그 전엔 이전 가로수를 그대로 둔다
  const syncBv = (px, pz) => {
    if (!shell || !bvFn || !treeClearC.length) return;
    const cmt = totCmt + loaded.size * 100003;
    if (cmt !== bvCmt || Mh(px - bvX, pz - bvZ) >= 60) startBv(px, pz, cmt);
    if (!bvJob) return;
    const t0 = performance.now(); let r;
    while (!(r = bvJob.g.next()).done) if (performance.now() - t0 > 3) return;
    const { px: jx, pz: jz } = bvJob; bvJob = null; applyBv(r.value, jx, jz);
  };
  const startBv = (px, pz, cmt) => {
    bvX = px; bvZ = pz; bvCmt = cmt;
    const R = 360, roads = [...roadWaysAround(px, pz, R + 60)], blds = [];
    const [x0, z0] = chunkCoords(px - R - 60, pz - R - 60), [x1, z1] = chunkCoords(px + R + 60, pz + R + 60);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      const a = collider.byChunk?.get(chunkKey(tx, tz)); if (a) blds.push(...a);
    }
    if (!roads.length) { bvJob = null; applyBv([], px, pz); return; }
    const args = ({
      roads, blds, cx: px, cz: pz, R, heightAt, coverAt,
      treeClear: treeClearC, landmarks: lmEx, inLandmark: inHeroLandmarkExclusion,
      zones: zPolys, pointInPoly, avoid: bvAv,
      // 서울시 가로수 격자는 서울 청크에서만. 전국 청크는 자료가 없어 건물 25동 넘는(시가지) 청크의 간선 양쪽에 추정 배치(-1), 들판 국도는 비움
      realTrees: { at: (x, z) => { const c = chunkCoords(x, z); return cKeys.has(cKey(...c)) ? bvReal.at(x, z) : collider.byChunk?.get(chunkKey(...c))?.length > 25 ? -1 : 0; } },
    });
    bvJob = { px, pz, g: bvFn.steps ? bvFn.steps(args) : (function* () { return bvFn(args); })() };
  };
  const applyBv = (list, px, pz) => {
    bvList = list; const R = 360;
    const gArr = [], zArr = [], pArr = [];
    for (const t of bvList) {
      const a = [gArr, zArr, pArr][t.k], w = t.h * [.92, .84, 1][t.k], c = Mco(t.rot) * w, sn = Ms(t.rot) * w;
      a.push(c, 0, -sn, 0, 0, t.h, 0, 0, sn, 0, c, 0, t.x, t.y, t.z, 1);
    }
    const b = [px, heightAt(px, pz), pz, R + 30];
    if (!bvH) {
      bvH = [['ginkC', mats.tree1, 0], ['ginkT', mats.trunk, 0], ['zelkC', mats.tree1, 1], ['zelkT', mats.trunk, 1], ['pineC', mats.tree0, 2], ['pineT', mats.trunk, 2]].map(([sl, m, k]) => {
        const p = getTPool(sl, m), h = { p, a: new Float32Array(0), b, on: true, k };
        p.hs.add(h); return h;
      });
    }
    const A = [gArr, zArr, pArr].map(a => new Float32Array(a));
    for (const h of bvH) { h.a = A[h.k]; h.b = b; h.p.d = 1; }
  };
  const treeFill = cam => {
    const P2 = planes(cam, I4);
    for (const p of tPools.values()) {
      let ch = p.d, o = 0;
      for (const h of p.hs) { const v = inSphere(P2, ...h.b); if (v !== h.on) h.on = v, ch = 1; }
      if (!ch) continue;
      const M2 = p.im.instanceMatrix, A = M2.array;
      for (const h of p.hs) if (h.on && o + h.a.length <= A.length) A.set(h.a, o), o += h.a.length;
      p.d = 0; p.im.count = o >> 4; M2.clearUpdateRanges(); if (o) M2.addUpdateRange(0, o), M2.needsUpdate = true; // o = 0이면 올릴 것이 없다 (길이 0 범위는 WebGL에서 배열 끝까지 올라가 512 KB를 매번 보냈다)
    }
  };

  function* assemble(built, skipDet, sliced) {
    const g = new THREE.Group(), near = built.lod === 'near', sh = shEn, sn = sh && near;
    function* add(k, mat, cs, rs) {
      if (!built[k]) return null;
      if (shell) {
        const ro = k === 'shop' || k === 'road', px = ro ? new THREE.Mesh(makeGeo(built[k]), mat) : new THREE.Object3D();
        px.visible = false; g.add(px);
        const h = yield* shell.prepare(k === 'det' ? 'wall' : k, mat, !!rs, cs, built[k], px, sliced);
        if (h) { // 그리기는 풀이 맡고 프록시는 CPU 조회용(도로: 위치+인덱스 groundIndex, 상가 띠: 위치,법선,색 facesFromShop,간판)만, 나머지 속성 사본은 버린다
          if (ro) for (const a in px.geometry.attributes) if (a !== 'position' && (k === 'road' || a !== 'normal' && a !== 'color')) px.geometry.deleteAttribute(a);
          return px.layers.mask = 0, (g.userData.shell ||= []).push(h), px;
        }
        if (ro) { px.visible = true; px.castShadow = !!cs; px.receiveShadow = !!rs; return px; }
        g.remove(px);
      }
      const m = new THREE.Mesh(makeGeo(built[k]), mat); m.castShadow = !!cs; m.receiveShadow = !!rs; g.add(m); return m;
    }
    let complete = false;
    try {
      yield* add('wall', mats.wall, sn, sn);
      if (sliced && built.wall) yield;
      if (!skipDet && built.det) { g.userData.det = yield* add('det', mats.wall, sh, sh); if (sliced) yield; }
      yield* add('glass', mats.glass, sn, sn);
      if (sliced && built.glass) yield;
      const sp = yield* add('shop', mats.shop, 0, sh); if (sp) g.userData.shopGeo = sp.geometry;
      if (sliced && sp) yield;
      yield* add('road', mats.road, 0, sn);
      if (sliced && built.road) yield;
      if (built.trees0Mats || built.trees1Mats) {
        const tk = (built.tx * 31 + built.tz * 17) & 1 ? 'gink' : 'zelk';
        for (let [sl, m, arr, rs] of [['pineC', mats.tree0, built.trees0Mats, sh], ['pineT', mats.trunk, built.trees0Mats, false], [tk + 'C', mats.tree1, built.trees1Mats, sh], [tk + 'T', mats.trunk, built.trees1Mats, false]]) {
          if (!near && sl[0] == 'p') { if (sl == 'pineC') sl = 'farC', m = mats.far; else continue; } // Mid 청크 나무는 원뿔 하나
          if (!arr?.length) continue;
          if (shell) {
            const p = getTPool(sl, m), h = { p, a: arr, b: built.treeBs || [0, 0, 0, 1e9] };
            p.hs.add(h); p.d = 1; (g.userData.shell ||= []).push(h);
            continue;
          }
          const im = new THREE.InstancedMesh(tGeos[sl], m, arr.length >> 4); im.userData.sharedGeo = true; im.instanceMatrix.array.set(arr); im.instanceMatrix.needsUpdate = true; im.receiveShadow = rs;
          if (built.treeBs) im.boundingSphere = mkBs(built.treeBs); else im.computeBoundingSphere();
          if (!tGlbDone) tSwap.push({ im, sl }); g.add(im);
        }
      }
      for (const range of g.userData.shell || []) if (range.vis) range.vis.visible = true;
      complete = true;
      return g;
    } finally {
      if (!complete) { shellFree(g); defDisp(g, false); }
    }
  }

  function cacheTD(k, buf, force = false) {
    let d = !force && lruG(tDataC, k);
    if (d) { if (d._nk !== undefined) tDataN.set(d._nk, d); return d; }
    d = dryHanBank(decodeTerrainTile(buf, 1)); const nk = d._nk = tKey(d.tx, d.tz);
    tDataC.set(k, d); tDataN.set(nk, d);
    if (lTx === d.tx && lTz === d.tz) lTile = d;
    if (tDataC.size > MAX_TD) for (const [ck, v] of tDataC) {
      if (tDataC.size <= MAX_TD) break;
      if (!tLoaded.has(ck)) { tDataC.delete(ck); if (v?._nk !== undefined) tDataN.delete(v._nk); if (v === lTile) { lTx = lTz = 1e9; lTile = null; } }
    }
    return d;
  }

  async function fetchTRaw(tx, tz, ab = true) {
    const k = terrainTileKey(tx, tz), isS = tSet.has(k); if (!isS && !krMod?.inKoreaTile(tx, tz)) return null;
    const fast = !isS && ab && lSpd > 28;
    const hit = lruG(tRawC, k);
    if (hit && (isS || fast || (!tFast.has(k) && krMod?.hasLakeEntry?.(tx, tz)))) { if (!tDataC.has(k)) cacheTD(k, hit); return hit; }
    if (tFetch.has(k)) {
      const ex = await tFetch.get(k); if (ex && (isS || fast || !tFast.has(k))) return ex;
      if (ab && fast) return ex;
      const rc = tRawC.get(k); if (rc && (isS || fast || !tFast.has(k))) { if (!tDataC.has(k)) cacheTD(k, rc); return rc; }
      if (tFetch.has(k)) return tFetch.get(k);
    }
    const cx = tMid(tx), cz = tMid(tz);
    const pr = (async () => {
      try {
        const buf = isS ? await fetchBuf(tTpl.replace('{tx}', tx).replace('{tz}', tz), cx, cz, ab) : await withCtrl(cx, cz, ab, s => krMod.buildTerrain(tx, tz, s, fast));
        if (!buf) return null;
        const upgraded = tFast.has(k) && !fast;
        if (fast) tFast.add(k); else tFast.delete(k);
        totBF += buf.byteLength; tRawC.set(k, buf); lruCap(tRawC, MAX_TD); cacheTD(k, buf, upgraded); return buf;
      } catch (e) { if (e?.name === NM[7]) return null; throw e; }
      finally { if (tFetch.get(k) === pr) tFetch.delete(k); }
    })();
    tFetch.set(k, pr); return pr;
  }

  async function fetchRaw(k, meta, ab = true) {
    const hit = lruG(rawC, k); if (hit) return hit;
    let buf;
    if (meta.kr) { const o = await withCtrl(cMid(meta.tx), cMid(meta.tz), ab, s => krMod.buildChunk(meta.tx, meta.tz, s)); buf = o.raw; signC.set(k, o.signs || []); lruCap(signC, lodCfg.cap); }
    else buf = await fetchBuf(NM[4] + meta.file, cMid(meta.tx), cMid(meta.tz), ab);
    totBF += buf.byteLength; rawC.set(k, buf); lruCap(rawC, lodCfg.cap); return buf;
  }

  async function fetchSigns(k, meta, ab = true) {
    const cs = commSignsMap.get(k);
    if (!meta.sFile && !cs) return null;
    if (signC.has(k)) return signC.get(k);
    if (!meta.sFile) { signC.set(k, cs); return cs; }
    try {
      const raw = meta.kr ? (await withCtrl(cMid(meta.tx), cMid(meta.tz), ab, s => krMod.buildChunk(meta.tx, meta.tz, s)))?.signs || []
        : await trFetch(assetUrl(NM[4] + meta.sFile), cMid(meta.tx), cMid(meta.tz), ab).then(r => (r.ok ? r.json() : null));
      const d = raw ? (cs ? [...cs, ...raw] : raw) : (cs || null);
      if (d) { signC.set(k, d); lruCap(signC, lodCfg.cap); }
      return d;
    } catch { return cs || null; }
  }

  const cCur = (k, lod, tok) => { const f = inFl.get(k); return !!f && f.lod === lod && f.tok === tok; };
  const cClr = (k, tok) => { if (inFl.get(k)?.tok === tok) inFl.delete(k); };
  const tCur = (k, tok) => tInFl.get(k) === tok, tClr = (k, tok) => { if (tInFl.get(k) === tok) tInFl.delete(k); };
  const skipC = (cur, inf, lod, cx, cz) => (cur && !cur.staleT && (cur.lod === lod || (cur.lod === 'near' && lod === 'mid' && isPin(cx, cz, lodCfg.evictR)))) || (inf && (inf.lod === lod || inf.imm || (inf.lod === 'near' && lod === 'mid')));
  const disp1 = d => { d.isObject3D && !d.isInstancedMesh ? disposeObject3D(d) : d.dispose(); P[7]++; };
  const defDisp = (t, imm) => { if (!t) return; if (imm) (typeof t.dispose === 'function' && !t.isObject3D ? t.dispose() : disposeObject3D(t)); else t.isObject3D ? collectDisp(t, pDisp) : pDisp.push(t); };
  const drainDisposals = () => { while (pDisp.length) disp1(pDisp.pop()); };
  const cancelSign = k => { const j = signQ.get(k); if (!j) return; if (j.pm) { j.pm.geometry?.dispose?.(); if (j.pm.userData.ownMat) { j.pm.material?.map?.dispose?.(); j.pm.material?.dispose?.(); } } j.task?.dispose?.(); signQ.delete(k); };
  fetch(assetUrl('data/sign-brands.json')).then(r => r.ok && r.json()).then(j => j && setSignBrands(j.brands)).catch(() => 0);
  const sCtx = (g, b) => ({ shop: g.userData.shopGeo, blds: b, pip: pointInPoly, maxSigns: shEn ? 1200 : 400 }); // 저사양(그림자 끔)은 청크당 간판 400개
  const enqSign = (k, tx, tz, sg) => {
    if (signQ.has(k)) return;
    const e = loaded.get(k); if (!e || e.lod !== 'near' || e.signMesh || e.ps === null) return;
    const task = createSignChunkTask(sg, heightAt, sgI, sCtx(e.group, collider.byChunk.get(k)));
    if (!task) { e.ps = null; return; }
    signQ.set(k, { k, tx, tz, task });
  };
  const attSign = (e, sm) => { sgRev++; zeroHitch?.initTexture?.(sm.material?.map); e.group.add(sm); e.signMesh = sm; e.ps = null; };
  const reqDefSigns = (k, e) => {
    if (e.sf || !(e.m?.sFile || commSignsMap.has(k))) return; e.sf = true;
    fetchSigns(k, e.m, true).then(sg => {
      e.sf = false; const cur = loaded.get(k); if (!cur || cur !== e || cur.lod !== 'near' || cur.signMesh || cur.ps === null) return;
      cur.ps = sg || []; if (lSpd <= 28 && lAlt <= 160 && (!hasP || distL(cMid(cur.tx), cMid(cur.tz)) <= 640)) enqSign(k, cur.tx, cur.tz, cur.ps);
    }).catch(() => { e.sf = false; });
  };

  // A queued job keeps its iterator and token until its replacement is ready.
  const resumeCommit = (it, deadline) => {
    let step;
    do step = it.prep.next(); while (!step.done && performance.now() < deadline);
    return step;
  };
  const dropCommit = it => it.prep?.return();

  function cmtChunk(e, deadline = Infinity) {
    const { k, m, lod, b, sg, tk, i } = e, cur = cCur(k, lod, tk);
    if (!i && !cur) return false; if (i && !cur && loaded.get(k)?.lod === lod) return false;
    const cx = cMid(m.tx), cz = cMid(m.tz);
    if (!i && ((lod === 'mid' && loaded.get(k)?.lod === 'near' && isPin(cx, cz, lodCfg.evictR)) || (hasP && farUnp(cx, cz, lodCfg.evictR)))) { cClr(k, tk); return false; }
    const fast = !i && isFast();
    if (!e.prep) { e.deferDet = fast && lod === 'near' && !!b.det; e.prep = assemble(b, e.deferDet, deadline !== Infinity); }
    const step = resumeCommit(e, deadline);
    if (!step.done) return null;
    cClr(k, tk); cancelSign(k);
    const prev = loaded.get(k), defD = e.deferDet, group = step.value;
    let signMesh = null, ps = null;
    if (lod === 'near') {
      if ((m.sFile || commSignsMap.has(k)) && sg === null) ps = undefined;
      else if (sg?.length || group.userData.shopGeo) {
        if (i) { signMesh = buildSignChunkMesh(sg, heightAt, sgI, sCtx(group, b.coll)); if (signMesh) { zeroHitch?.initTexture?.(signMesh.material?.map); group.add(signMesh); } }
        else ps = sg || [];
      }
    }
    root.add(group);
    if (prev) {
      if (prev.pd) { prev.pd = null; pDets = Mx(0, pDets - 1); }
      root.remove(prev.group); shellFree(prev.group); defDisp(prev.group, i);
      if (!b.roadSegs) for (const r of prev.rs || []) r.sidewalkSurfaces = undefined;
    }
    if (defD) pDets++;
    loaded.set(k, { key: k, tx: m.tx, tz: m.tz, m, lod, group, signMesh, ps, sf: false, pd: defD ? b.det : null, rs: b.roadSegs || prev?.rs || null, wu: 0 });
    hlod?.setChunkMasked(m.tx, m.tz, true); collider.setChunk(k, lod === 'near' ? b.coll || [] : null); collider.setRoad(k, b.road);
    if (ARCH_ON) archSet(k, b.arch);
    if (!i && lod === 'near' && ps !== null) { if (fast) P[3]++; else if (ps && (!hasP || distL(cx, cz) <= 640)) enqSign(k, m.tx, m.tz, ps); }
    e._dd = defD ? pkBytes(b.det) : 0; return true;
  }

  function cmtTerr(e, deadline = Infinity) {
    const { k, tx, tz, b, tk, i } = e, cur = tCur(k, tk);
    if (!i && !cur) return false; if (i && !cur && tLoaded.has(k)) return false;
    if (b.empty || (!i && hasP && farUnp(tMid(tx), tMid(tz), lodCfg.evictR + 500))) { tClr(k, tk); return false; }
    const plazaTile = tx === Mf(stnO.x / TERRAIN_TILE_SIZE) && tz === Mf(stnO.y / TERRAIN_TILE_SIZE), mat = plazaTile ? plazaMat : terrainMat;
    let mesh;
    if (shell) {
      if (!e.prep) e.prep = shell.prepare(plazaTile ? 'plaza' : 'terrain', mat, 1, 0, b, new THREE.Object3D(), deadline !== Infinity);
      const step = resumeCommit(e, deadline);
      if (!step.done) return null;
      if (step.value) { mesh = step.value.vis; mesh.userData.shell = [step.value]; }
    }
    tClr(k, tk);
    const prev = tLoaded.get(k);
    mesh ||= new THREE.Mesh(makeGeo(b), mat);
    mesh.receiveShadow = shEn; mesh.castShadow = false; tGrp.add(mesh);
    const lakePk = b.lake || (!tSet.has(k) ? krMod?.getLakeData?.(tx, tz) : null);
    let lakeMesh = null;
    if (lakePk?.pos?.length) {
      lakeMesh = new THREE.Mesh(makeLakeGeo(lakePk), lakeMat); lakeMesh.name = 'water';
      lakeMesh.renderOrder = 1; lakeMesh.receiveShadow = false; lakeMesh.castShadow = false;
      tGrp.add(lakeMesh);
    }
    const isFastT = !tSet.has(k) && tFast.has(k);
    if (prev) {
      tGrp.remove(prev.mesh); shellFree(prev.mesh); defDisp(prev.mesh.geometry, i);
      if (prev.lakeMesh) { tGrp.remove(prev.lakeMesh); defDisp(prev.lakeMesh.geometry, i); }
      if (prev.fast && !isFastT) {
        for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) {
          const ch = loaded.get(chunkKey(tx * 2 + dx, tz * 2 + dz));
          if (ch) ch.staleT = true;
        }
      }
    }
    tLoaded.set(k, { key: k, tx, tz, mesh, lakeMesh, fast: isFastT, wu: 0 }); setOvMask(tx, tz, true); krMod?.setTileMasked(tx, tz, true); return true;
  }

  function flushCommits(budget = 1.8) {
    const fast = budget > 0 && isFast(), canS = (budget <= 0 || (lSpd <= 28 && lAlt <= 160)) && signQ.size > 0, canD = !fast && pDets > 0;
    if (!cmtQ.length && !canS && !canD && !pDisp.length) { P[0] = lCmt = 0; return 0; }
    const t0 = performance.now(); let cmt = 0, sw = false, sa = false, nearC = false, fB = 0, preparing = false;
    const deadline = budget > 0 ? t0 + budget * .65 : Infinity;
    while (cmtQ.length) {
      if (cmt > 0 && budget > 0 && (nearC || fast || performance.now() - t0 >= budget * .32)) break;
      let bi = 0, bs = Infinity;
      for (let i = 0; i < cmtQ.length; i++) { const s = (cmtQ[i].s ?? 0) - (cmtQ[i].t ? 50 : 0); if (s < bs) { bs = s; bi = i; } }
      const by = cmtQ[bi].y || 0;
      if (budget > 0 && cmt > 0 && fB + by > MAX_UP) { P[6]++; break; }
      const it = cmtQ[bi], result = it.t ? cmtTerr(it, deadline) : cmtChunk(it, deadline);
      if (result === null) { preparing = true; break; }
      const last = cmtQ.pop(); if (bi < cmtQ.length) cmtQ[bi] = last;
      if (!result) dropCommit(it);
      if (result) { fB += Mx(0, by - (it._dd || 0)); if (!it.t && it.lod === 'near') nearC = true; }
      cmt++; totCmt++;
      if (budget > 0 && performance.now() - t0 >= budget) break;
    }
    if (budget <= 0) drainDisposals();
    else if (pDisp.length && !cmt && !preparing) { if (fast) disp1(pDisp.pop()); else do disp1(pDisp.pop()); while (pDisp.length && performance.now() - t0 < budget * .35); }
    const idleOk = budget <= 0 || (!cmt && !cmtQ.length && performance.now() - t0 < budget * .4);
    if (canD && idleOk) {
      for (const r of loaded.values()) if (r.pd) {
        const m = new THREE.Mesh(makeGeo(r.pd), mats.wall); m.castShadow = m.receiveShadow = shEn;
        r.group.add(m); r.group.userData.det = m; r.pd = null; pDets = Mx(0, pDets - 1); sa = true; if (budget > 0) break;
      }
    }
    if (canS && idleOk) {
      const dl = budget > 0 ? t0 + budget * .78 : Infinity;
      while (signQ.size && (budget <= 0 || performance.now() < dl)) {
        let bk = null, bj = null, bd = Infinity;
        for (const [k, j] of signQ) { const d = hasP ? distL(cMid(j.tx), cMid(j.tz)) : 0; if (d < bd) { bd = d; bk = k; bj = j; } }
        if (!bj) break;
        const e = loaded.get(bk); if (!e || e.lod !== 'near' || e.signMesh || (budget > 0 && hasP && bd > 660)) { cancelSign(bk); continue; }
        sw = true;
        if (bj.pm) { const m = bj.pm; bj.pm = null; attSign(e, m); sa = true; cancelSign(bk); if (budget <= 0) continue; break; }
        if (budget <= 0) {
          while (!bj.task.done) { const m = bj.task.step(Infinity, 32, () => sgI); if (m) { attSign(e, m); sa = true; break; } }
          cancelSign(bk);
        } else { const m = bj.task.step(dl, 3, () => sgI); if (m) bj.pm = m; else if (bj.task.done) { e.ps = null; cancelSign(bk); } break; }
      }
    }
    const el = performance.now() - t0; P[0] = +el.toFixed(2);
    if (spLbl && budget > 0 && el > budget) performance.measure(spLbl, { start: t0, end: t0 + el });
    lCmt = cmt;
    if (budget > 0 && budget < 50 && (cmt || sw || preparing)) {
      if (el > P[1]) P[1] = P[0]; if (el > budget * 1.5) P[2]++; if (fB > P[4]) P[4] = fB;
      if (cmt > 1 && fB > MAX_UP) P[8]++;
      cMsRing[P[9]++ & 1023] = el; P[5]++;
    }
    if (cmt || sa) { if (zeroHitch && lCam) zeroHitch.cullChunkDetails(loaded, lCam, 520, fast); if (cmt) pumpQ(); }
    return cmt;
  }

  const runW = (msg, xf) => {
    let b = workers[0]; for (let i = 1; i < workers.length; i++) if (workers[i].busy < b.busy) b = workers[i];
    b.busy++; const id = nextJobId++;
    return new Promise((resolve, reject) => { pendingJobs.set(id, { resolve, reject }); b.w.postMessage({ ...msg, id }, xf); });
  };
  const runJob = async (k, tk, i, clr, fn) => {
    try { await fn(); } catch (e) { clr(k, tk); if (e?.name !== NM[7]) console.warn(k, e); if (/^(chunk|DEM)$/.test(e?.message)) dispatchEvent(new Event('koop:skew')); }
    finally { if (!i) { actJ = Mx(0, actJ - 1); pumpQ(); } }
  };
  const runTJ = (it, i = false, tk = it.tk) => runJob(it.k, tk, i, tClr, async () => {
    const { k, tx, tz } = it, dr = await fetchTRaw(tx, tz, !i); if (!dr) return tClr(k, tk);
    if (!i && !tCur(k, tk)) return;
    const b = await buildTerrainTileMesh(dr, i, tSet.has(k), seoulLakeY);
    if (!i && (!tCur(k, tk) || (hasP && farUnp(tMid(tx), tMid(tz), lodCfg.evictR + 500)))) return tClr(k, tk);
    const p = { t: 1, k, tx, tz, b, i, tk, s: it.s ?? it.d ?? 0, y: upBytes(b) };
    i ? cmtTerr(p) : cmtQ.push(p);
  });
  const runCJ = (it, i = false, tk = it.tk) => runJob(it.k, tk, i, cClr, async () => {
    const { k, m, lod } = it; await workersReady;
    const ttx = Mf(m.tx / 2), ttz = Mf(m.tz / 2), tKey2 = terrainTileKey(ttx, ttz), ndx = m.tx & 1 ? 1 : -1, ndz = m.tz & 1 ? 1 : -1;
    // 근경 청크는 이웃 8칸 원본도 넘겨 청크 경계 교차로에서 보도 띠가 옆 청크 차로 위에 깔리지 않게 한다 (이웃은 어차피 중경 반경 안이라 곧 받는 파일)
    // 전국(kr) 청크도 같은 규칙: 이웃은 buildChunk 캐시(같은 매크로타일,벡터 타일)라 추가 내려받기가 거의 없다
    const nbP = lod === 'near' ? Promise.all([-1, 0, 1].flatMap(a => [-1, 0, 1].map(b => {
      const g = (a || b) && getMeta(m.tx + a, m.tz + b);
      return g ? fetchRaw(g[0], g[1], !i).catch(() => null) : null;
    }))) : null;
    const [raw, dr, dX, dZ, dXZ, sg] = await Promise.all([
      fetchRaw(k, m, !i), ...[[0, 0], [ndx, 0], [0, ndz], [ndx, ndz]].map(([a, b]) => fetchTRaw(ttx + a, ttz + b, !i)),
      lod === 'near' && (i || !isFast()) ? fetchSigns(k, m, !i) : null,
    ]);
    if ((tSet.has(tKey2) || m.kr) && !dr) return cClr(k, tk);
    if (!i && !cCur(k, lod, tk)) return;
    const am = ARCH_ON && await archP.then(x => x?.prep(m, raw)).catch(() => null);
    if (!i && !cCur(k, lod, tk)) return;
    const cp = !m.kr && krMod ? await krMod.patchChunk(m.tx, m.tz, raw) : raw.slice(0), dc = dr ? dr.slice(0) : null, ex = [dX, dZ, dXZ].filter(Boolean).map(x => x.slice(0)), xf = dc ? [cp, dc, ...ex] : [cp, ...ex];
    if (am) xf.push(am.mask.buffer);
    const nb = nbP ? (await nbP).filter(Boolean).map(x => x.slice(0)) : [], xa = nbP && (await xwP).get(m.tx + ',' + m.tz), xw = xa && Float32Array.from(xa);
    if (!i && !cCur(k, lod, tk)) return;
    xf.push(...nb);
    const b = await runW({ type: 'build', key: k, lod, buffer: cp, demBuf: dc, extraDemBufs: ex, arch: am?.mask, nbBufs: nb, xw }, xf);
    if (am) b.arch = am.drop(b.archVeto, b.archRoof);
    if (!i && (!cCur(k, lod, tk) || (hasP && farUnp(cMid(m.tx), cMid(m.tz), lodCfg.evictR)))) return cClr(k, tk);
    const p = { t: 0, k, m, lod, b, sg, i, tk, s: it.s ?? it.d ?? 0, y: upBytes(b) };
    i ? cmtChunk(p) : cmtQ.push(p);
  });

  function pumpQ() {
    while (actJ + cmtQ.length < MAX_J && (tQ.length || cQ.length)) {
      if (tQ.length && (!cQ.length || tQ[0].s <= cQ[0].s)) {
        const it = tQ.shift(); const curT = tLoaded.get(it.k); if ((curT && !curT.fast) || tInFl.has(it.k)) continue;
        const tk = flTok++; tInFl.set(it.k, tk); actJ++; runTJ(it, false, tk);
      } else {
        const it = cQ.shift();
        if (skipC(loaded.get(it.k), inFl.get(it.k), it.lod, cMid(it.m.tx), cMid(it.m.tz))) continue;
        const tk = flTok++; inFl.set(it.k, { lod: it.lod, tok: tk }); actJ++; runCJ(it, false, tk);
      }
    }
  }

  function preempt(x, z) {
    lPX = x; lPZ = z; hasP = true; const cut = lodCfg.evictR;
    for (const [id, e] of ctrls) if (distL(e.cx, e.cz) > cut && !isPin(e.cx, e.cz, cut + 500)) { e.ctrl.abort(); ctrls.delete(id); abF++; }
    cQ.length = tQ.length = 0;
    for (let i = cmtQ.length - 1; i >= 0; i--) {
      const it = cmtQ[i]; if (it.i) continue;
      if (farUnp(it.t ? tMid(it.tx) : cMid(it.m.tx), it.t ? tMid(it.tz) : cMid(it.m.tz), cut + 500)) { (it.t ? tClr : cClr)(it.k, it.tk); dropCommit(it); cmtQ.splice(i, 1); }
    }
    for (const [k, j] of signQ) if (distL(cMid(j.tx), cMid(j.tz)) > 660) cancelSign(k);
  }

  function update(pos, vel = null, force = false, fwdCam = null) {
    if (typeof force === 'object' && force !== null) { fwdCam = force; force = false; }
    if (archM) try { if (archD) { archD = false; archM.flush(archC); } archM.sync(); } catch (e) { archM = null; console.warn(e); }
    let fwd = fwdCam; if (fwdCam?.isCamera) lCam = fwdCam;
    collider.warm(2, pos.x, pos.z);
    syncBv(pos.x, pos.z);
    if (szA.length && Mh(pos.x - szX, pos.z - szZ) > 60) { szX = pos.x; szZ = pos.z; const u = _px.uSZ.value.fill(0); szA.map(z => [Mh(z[0] - szX, z[1] - szZ), z]).sort((a, b) => a[0] - b[0]).slice(0, 12).forEach(([, z], i) => u.set(z, i * 8)); }
    if (lCam) lCam.updateMatrixWorld(), treeFill(lCam);
    lPX = pos.x; lPZ = pos.z; hasP = true; lSpd = vel ? Mh(vel.x || 0, vel.y || 0, vel.z || 0) : 0; lAlt = pos.y - heightAt(pos.x, pos.z);
    const now = performance.now(), due = force || now - lUpT >= 160, fast = !force && isFast();
    _px.uTime.value = now * .001;
    { const o = _px.uR01O.value; if (Mh(pos.x - o.x, pos.z - o.z) > 6e3) o.set(Mr(pos.x / 8192) * 8192, 0, Mr(pos.z / 8192) * 8192); }
    if (due && fast && !cmtNx) cmtNx = true;
    else { cmtNx = false; flushCommits(1.8); if (due && fast) return; }
    if (!due) return;
    lUpT = now; const wu = ++upSer;
    if (fwdCam?.isCamera) { fwdCam.getWorldDirection(_cDir); fwd = _cDir; }
    if (zeroHitch && lCam) { zeroHitch.updateFrustum(lCam); zeroHitch.cullChunkDetails(loaded, lCam, 520, isFast()); }
    if (lSpd <= 28 && lAlt <= 160) for (const e of loaded.values()) {
      if (e.lod !== 'near' || e.signMesh || e.ps === null || signQ.has(e.key) || distL(cMid(e.tx), cMid(e.tz)) > 620) continue;
      e.ps ? enqSign(e.key, e.tx, e.tz, e.ps) : (e.m?.sFile || commSignsMap.has(e.key)) && !e.sf && reqDefSigns(e.key, e);
    }
    let fX = 0, fZ = 0, hF = false; const fv = fwd || vel, fl = fv ? Mh(fv.x || 0, fv.z || 0) : 0;
    if (fl > (fwd ? 1e-3 : 1)) { fX = fv.x / fl; fZ = fv.z / fl; hF = true; }
    const lx = pos.x + (vel ? vel.x * 2.5 : 0), lz = pos.z + (vel ? vel.z * 2.5 : 0);
    const scOf = (cx, cz, lim) => {
      const dx = cx - pos.x, dz = cz - pos.z, dn = Mh(dx, dz), d = Mn(dn, Mh(cx - lx, cz - lz));
      return d > lim ? null : { d, s: d / (1 + 1.2 * (hF && dn >= 1 ? Mx(0, Mn(1, (dx * fX + dz * fZ) / Mx(1, dn))) : 0)) };
    };
    if (!krProm && nearKr(pos.x, pos.z)) void enableKorea();

    const pttx = Mf(pos.x / TERRAIN_TILE_SIZE), pttz = Mf(pos.z / TERRAIN_TILE_SIZE), tR = lodCfg.midR + 500, tEv = lodCfg.evictR + 500, tSp = Mc(tR / TERRAIN_TILE_SIZE) + 1;
    tQ.length = 0;
    for (let dz = -tSp; dz <= tSp; dz++) for (let dx = -tSp; dx <= tSp; dx++) {
      const tx = pttx + dx, tz = pttz + dz, k = tKeys.get(tKey(tx, tz)) ?? (krMod?.inKoreaTile(tx, tz) ? terrainTileKey(tx, tz) : undefined);
      if (k === undefined) continue; const s = scOf(tMid(tx), tMid(tz), tR); if (!s) continue;
      const cur = tLoaded.get(k); if (cur) { cur.wu = wu; if (!cur.fast || lSpd > 28) continue; }
      if (!tInFl.has(k)) tQ.push({ k, tx, tz, ...s });
    }
    tQ.sort((a, b) => a.s - b.s);
    for (const e of tLoaded.values()) if (e.wu !== wu && farUnp(tMid(e.tx), tMid(e.tz), tEv)) {
      tGrp.remove(e.mesh); shellFree(e.mesh); defDisp(e.mesh.geometry);
      if (e.lakeMesh) { tGrp.remove(e.lakeMesh); defDisp(e.lakeMesh.geometry); }
      tLoaded.delete(e.key); tInFl.delete(e.key); setOvMask(e.tx, e.tz, false); krMod?.setTileMasked(e.tx, e.tz, false);
    }

    const ptx = Mf(pos.x / CHUNK_SIZE), ptz = Mf(pos.z / CHUNK_SIZE), sp = Mc(lodCfg.midR / CHUNK_SIZE) + 1;
    cQ.length = 0;
    for (let dz = -sp; dz <= sp; dz++) for (let dx = -sp; dx <= sp; dx++) {
      const tx = ptx + dx, tz = ptz + dz, gm = getMeta(tx, tz); if (!gm) continue;
      const [k, m] = gm, cx = cMid(tx), cz = cMid(tz), s = scOf(cx, cz, lodCfg.midR); if (!s) continue;
      const lod = s.d <= lodCfg.nearR ? 'near' : 'mid', cur = loaded.get(k); if (cur) cur.wu = wu;
      if (!skipC(cur, inFl.get(k), lod, cx, cz)) cQ.push({ k, m, lod, ...s });
    }
    cQ.sort((a, b) => a.s - b.s); pumpQ();
    for (const e of loaded.values()) if (e.wu !== wu && farUnp(cMid(e.tx), cMid(e.tz), lodCfg.evictR)) {
      cancelSign(e.key); if (e.pd) { e.pd = null; pDets = Mx(0, pDets - 1); }
      root.remove(e.group); shellFree(e.group); defDisp(e.group); loaded.delete(e.key); hlod?.setChunkMasked(e.tx, e.tz, false);
      collider.setChunk(e.key, null); collider.setRoad(e.key, null); if (ARCH_ON) archSet(e.key, null); inFl.delete(e.key);
    }
  }

  async function ensureInitial(x, z, onP) {
    const pin = { x, z }; pins.add(pin);
    try {
      if (nearKr(x, z)) await enableKorea();
      await workersReady;
      if (hasP && Mh(x - lPX, z - lPZ) > lodCfg.evictR) preempt(x, z);
      lPX = x; lPZ = z; hasP = true;
      const [stx, stz] = chunkCoords(x, z), tJ = [], seenT = new Set(), cJ = [], cKs = new Set(), sH = [];
      n3((dx, dz) => {
        const cx = stx + dx, cz = stz + dz, ttx = Mf(cx / 2), ttz = Mf(cz / 2), tk2 = terrainTileKey(ttx, ttz);
        if ((tSet.has(tk2) || krMod?.inKoreaTile(ttx, ttz)) && !seenT.has(tk2)) {
          seenT.add(tk2);
          if (!tLoaded.has(tk2) || tLoaded.get(tk2).fast) { const tk = flTok++; tInFl.set(tk2, tk); tJ.push({ k: tk2, tx: ttx, tz: ttz, tk, d: Mh(tMid(ttx) - x, tMid(ttz) - z) }); }
        }
        const gm = getMeta(cx, cz); if (!gm) return;
        const [k, m] = gm; cKs.add(k); const cur = loaded.get(k);
        if (cur?.lod === 'near') {
          if (inFl.get(k)?.lod === 'mid') inFl.delete(k);
          if (!cur.signMesh && cur.ps !== null) sH.push((async () => {
            const sg = cur.ps ?? await fetchSigns(k, m, false);
            if (loaded.get(k) === cur && !cur.signMesh && cur.ps !== null) {
              cancelSign(k); const sm = buildSignChunkMesh(sg, heightAt, sgI, sCtx(cur.group, collider.byChunk.get(k)));
              sm ? attSign(cur, sm) : (cur.ps = null);
            }
          })());
          return;
        }
        const tk = flTok++; inFl.set(k, { lod: 'near', tok: tk, imm: true }); cJ.push({ k, m, lod: 'near', tk, d: Mh(dx, dz) });
      });
      const prQ = (q, s) => { for (let i = q.length - 1; i >= 0; i--) if (s.has(q[i].k)) q.splice(i, 1); };
      prQ(tQ, seenT); prQ(cQ, cKs);
      for (let i = cmtQ.length - 1; i >= 0; i--) { const it = cmtQ[i]; if (!it.i && (it.t ? seenT : cKs).has(it.k)) { (it.t ? tClr : cClr)(it.k, it.tk); dropCommit(it); cmtQ.splice(i, 1); } }
      tJ.sort((a, b) => a.d - b.d); cJ.sort((a, b) => a.d - b.d);
      const tot = Mx(1, tJ.length + cJ.length); let done = 0;
      await Promise.all(tJ.map(j => runTJ(j, true).then(() => onP?.(++done / tot))));
      await Promise.all(cJ.map(j => runCJ(j, true).then(() => onP?.(++done / tot))));
      if (sH.length) await Promise.all(sH);
      flushCommits(0);
    } finally { pins.delete(pin); }
  }

  // 청크 하나의 도로(roadWaysAround(청크 중심, 1)과 같은 목록, 복사 없이 원본 배열). 없으면 빈 배열
  const NOR = [], roadsOfChunk = (tx, tz) => { const e = loaded.get(chunkKey(tx, tz)); return e?.lod === 'near' && e.rs || NOR; };
  function* roadWaysAround(x, z, r) {
    const [x0, z0] = chunkCoords(x - r, z - r), [x1, z1] = chunkCoords(x + r, z + r);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) { const e = loaded.get(chunkKey(tx, tz)); if (e?.lod === 'near' && e.rs) yield* e.rs; }
  }
  const eachSeg = (P, x, z, r, fn) => {
    for (let i = 0; i + 1 < P.length; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1];
      if (Mn(ax, bx) <= x + r && Mx(ax, bx) >= x - r && Mn(az, bz) <= z + r && Mx(az, bz) >= z - r) fn(ax, az, bx, bz, i);
    }
  };
  function nearestRoad(x, z, maxD = 80) {
    const [tx, tz] = chunkCoords(x, z); let best = null, bd = maxD;
    n3((dx, dz) => {
      for (const s of loaded.get(chunkKey(tx + dx, tz + dz))?.rs || [])
        if (s.c <= 5) eachSeg(s.pts, x, z, bd, (ax, az, bx, bz) => {
          const [, cx, cz, d2, L] = segProj(x, z, ax, az, bx, bz), d = Msq(d2);
          if (d < bd) { bd = d; const l = Msq(L) || 1; best = { x: cx, z: cz, dx: (bx - ax) / l, dz: (bz - az) / l, w: s.w }; }
        });
    });
    return best;
  }
  function roadSegsAround(x, z, maxR = 80, maxC = 5) {
    const out = [];
    for (const s of roadWaysAround(x, z, maxR)) if (s.c <= maxC) eachSeg(s.pts, x, z, maxR, (ax, az, bx, bz) => out.push({ c: s.c, w: s.w, ax, az, bx, bz }));
    return out;
  }
  const ysW = new WeakMap();
  const lnum = new Map(); let lnumK = -1;
  function deckHeightAt(x, z, curY = Infinity, maxS = 2.8, tx = 0, tz = 0, pad = 0) {
    let best = -Infinity;
    const lim = curY + maxS, x0 = Mf((x - 250) / CHUNK_SIZE), z0 = Mf((z - 250) / CHUNK_SIZE), x1 = Mf((x + 250) / CHUNK_SIZE), z1 = Mf((z + 250) / CHUNK_SIZE);
    // 고가(ys) 길만 청크별로 한 번 골라 두고, 길 전체 상자 밖이면 건너뛴다(차마다 매 프레임 부르므로)
    // 청크 찾기는 숫자 키 표로: 문자열 키를 차마다 매 프레임 만들던 할당을 없앰
    const lk = totCmt + loaded.size * 100003;
    if (lk !== lnumK) { lnumK = lk; lnum.clear(); for (const e of loaded.values()) lnum.set((e.tx + 2048) * 4096 + e.tz + 2048, e); }
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) { const e = lnum.get((tx + 2048) * 4096 + tz + 2048); if (e?.lod !== 'near' || !e.rs) continue; let L = ysW.get(e.rs);
    if (!L) ysW.set(e.rs, L = e.rs.filter(s => s.ys).map(s => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const [px, pz] of s.pts) { a = Mn(a, px); b = Mx(b, px); c = Mn(c, pz); d = Mx(d, pz); } s.bb = [a - s.w, b + s.w, c - s.w, d + s.w]; return s; }));
    for (const s of L) {
      const B = s.bb; if (x < B[0] - pad || x > B[1] + pad || z < B[2] - pad || z > B[3] + pad) continue;
      let bd = Infinity, wy = -Infinity; const Y = s.ys, r = s.w * .5 + .6 + pad, r2 = r * r;
      // eachSeg + segProj를 풀어 씀(차마다 매 프레임: 콜백 클로저와 구조 분해 할당 없이). tx, tz는 바깥 반복 변수 그대로(기존 동작 유지)
      const Pp = s.pts;
      for (let i = 0; i + 1 < Pp.length; i++) {
        const pa = Pp[i], pb = Pp[i + 1], ax = pa[0], az = pa[1], bx = pb[0], bz = pb[1];
        if (!(Mn(ax, bx) <= x + r && Mx(ax, bx) >= x - r && Mn(az, bz) <= z + r && Mx(az, bz) >= z - r)) continue;
        const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz, t = L ? Mx(0, Mn(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0, ex = x - (ax + t * dx), ez = z - (az + t * dz), d2 = ex * ex + ez * ez;
        if (d2 <= r2 && (!(tx || tz) || (tx * dx + tz * dz) ** 2 >= .49 * L)) {
          const y = Y[i] + (Y[i + 1] - Y[i]) * t;
          if (y <= lim && (y > wy + 2.5 || wy <= y + 2.5 && d2 < bd)) { bd = d2; wy = y; }
        }
      }
      best = pickY(best, wy, curY);
    } }
    return best;
  }
  const p95 = () => { const n = Mn(P[9], 1024); return n ? +Array.from(cMsRing.subarray(0, n)).sort((a, b) => a - b)[Mn(n - 1, Mf(.95 * n))].toFixed(2) : 0; };

  return {
    root, mats, hlod, collider,
    shopsAt: (tx, tz) => { const m = getMeta(tx, tz); return m ? fetchSigns(m[0], m[1], false) : Promise.resolve(null); }, // 청크의 실제 가게 목록 [x, z, 방향, 분류, 이름] (자동 생활 가게 고르기)
    archNear: (cam, normalNear) => archM?.cameraNear(cam, normalNear) ?? normalNear,
    arch: () => ({ chunks: archC.size, ...(archM?.stats() || { on: ARCH_ON }) }),
    isChunkLoaded: (tx, tz) => loaded.has(chunkKey(tx, tz)),
    hasTerrainAt: (x, z) => !!getCachedT(x, z),
    isFastFlight: isFast, get committedCount() { return totCmt; }, get terrainLoaded() { return tLoaded.size; }, get signRev() { return sgRev; }, get korea() { return krMod; }, enableKorea,
    getCommunity: () => communityData,
    addLiveCommunityPlace(p) {
      if (!p) return;
      communityData ||= { version: 1, places: [], buildings: [], signs: [], contributors: [] };
      const idx = (communityData.places ||= []).findIndex(x => x.id === p.id);
      if (idx >= 0) communityData.places[idx] = p; else communityData.places.unshift(p);
    },
    // 청크 밖(캠퍼스 존 등)에서 청크 가로수와 같은 나무를 세운다. kind: 'pine' | 'zelk' | 'gink', mats: 인스턴스 행렬(16 × n, 배율 = 나무 높이 m),
    // bs: 경계 구 [x, y, z, r]. 반환: 해제 함수. 청크 나무와 같은 풀,재질을 쓰므로 Draw Call 이 늘지 않는다.
    addTrees(kind, mats, bs) {
      const it = assemble({ lod: 'near', tx: kind === 'gink' ? 1 : 0, tz: 0, [kind === 'pine' ? 'trees0Mats' : 'trees1Mats']: mats, treeBs: bs }); // tx 홀짝이 은행/느티를 고른다
      let st; do st = it.next(); while (!st.done); // assemble 은 프레임 예산용 제너레이터다. 나무 몇 그루라 한 번에 끝까지 돌린다.
      const g = st.value;
      root.add(g);
      return () => { shellFree(g); root.remove(g); g.traverse(o => o.isInstancedMesh && o.dispose()); };
    },
    setSpikeLabel: l => { spLbl = l || null; }, drainDisposals,
    setTreePlacer: fn => { bvFn = fn; bvCmt = -1; }, get treePlacer() { return bvFn; }, setTreeGrid: g => { bvReal = g || BV_EST; bvCmt = -1; }, setTreeAvoid: a => { bvAv = a || []; bvCmt = -1; }, get boulevardTrees() { return bvList; },
    update, ensureInitial, preempt, flushCommits, nearestRoad, roadSegsAround, roadWaysAround, roadsOfChunk, deckHeightAt,
    holes: _px.uHo.value, lnU: [_px.uLn, _px.uLnO], setHeightHook: f => { hOv = f; },
    setQuality: lv => { lodCfg = UI.lods[lv] || UI.lods.high; shEn = lv !== 'low'; for (const e of tLoaded.values()) e.mesh.receiveShadow = shEn; },
    setSignGlow: v => { sgI = v; root.traverse(o => { if (o.isMesh && o.userData.isSign && o.material) o.material.emissiveIntensity = v; }); },
    setGroundFill: hex => { lGFill = hex; [mats.road, terrainMat, plazaMat].forEach(m => m.emissive.setHex(hex)); krMod?.setGroundFill(hex); },
    setTod: p => {
      setParallaxNight(p?.nightFactor ?? 0); _px.uWindowRates.value = WINDOW_LIGHT_RATES[p?.id] ?? WINDOW_LIGHT_RATES.noon; _px.uFacadeFill.value = p?.facadeFill ?? 0; _px.uSkyTint.value.setHex(UI.tod[p?.id] ?? 0x7bb2e2);
      const u = lakeMat.uniforms;
      if (p?.phi != null && p?.theta != null) { const ph = p.phi * MPI / 180, th = p.theta * MPI / 180, sp = Ms(ph); u.uSunDir.value.set(sp * Ms(th), Mco(ph), sp * Mco(th)).normalize(); }
      if (p?.sunColor != null) u.uSunCol.value.setHex(p.sunColor);
      if (p?.fogColor != null) u.uFogCol.value.setHex(p.fogColor);
      if (p?.fogNear != null) u.uFogNear.value = p.fogNear;
      if (p?.fogFar != null) u.uFogFar.value = p.fogFar;
    },
    setWeatherPbr, ensurePbrTextures: () => Promise.all([pbrP, tGlbP]).then(() => pbrTexs), getPbrTextures: () => pbrTexs,
    resetPerfCounters: () => P.fill(0),
    stats() {
      let near = 0, mid = 0, sf = 0; for (const e of loaded.values()) { e.lod === 'near' ? near++ : mid++; if (e.sf) sf++; }
      const zh = mkO(UI.zhK, [cmtQ.length, signQ.size, P[0], P[1], P[2], lCmt, totCmt, P[3], P[4], P[5], P[6], P[8], P[7], pDisp.length, sf, p95()]);
      return mkO(UI.stK, [near, mid, loaded.size, nChunks ??= Object.keys(manifest.chunks).length, cQ.length + tQ.length, inFl.size + tInFl.size, MAX_J, cmtQ.length, abF, poolSize, totBF, hlod ? hlod.mesh.count : 0, tLoaded.size, tDataC.size, tSet.size, zh]);
    },
  };
}
