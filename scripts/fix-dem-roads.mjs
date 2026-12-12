#!/usr/bin/env node
/**
 * fix-dem-roads.mjs
 *
 * 1) 고지대 우물형 수계 싱크홀(Upland `c3` Sinkholes) 보수:
 *    과거 build-seoul-25gu.mjs가 한강 수위(5.5m) 아래인 3.2m로 고지대 연못,분수까지
 *    일괄 굴착하면서 생긴 도심 절벽 싱크홀(시청 서측, 여의도공원 등)을 실제 강/호수
 *    (경계 최저지반 <= 14m)와 분리해 주변 지반 높이로 라플라스 보간 복원한다.
 * 2) 고층 건물 SRTM DSM 레이더 혹 + 주요 간선도로 바닥 평탄화:
 *    - 여의도(최대 115m DSM 혹),잠실(40~67m),강남 등 고층 빌딩(h >= 15m) 주변과
 *      주요 도로(c <= 3, !bridge)에서 SRTM 레이더 반사로 솟은 가짜 언덕(+6m 초과 혹)을
 *      형태학적 열기(Morphological Opening, r=160m/90m, 수계,산림 마스크)로 제거한다.
 *    - 주요 도로(c <= 3, !bridge) 코어(<= 6m)에 80m 가우시안 스무딩 + 22m 페이드 적용.
 *
 * Usage:
 *   node scripts/fix-dem-roads.mjs --dry-run
 *   node scripts/fix-dem-roads.mjs
 */

import fs from 'fs';
import { execFileSync } from 'child_process';
import path from 'path';
import {
  RFLAG_BRIDGE,
  decodeChunk,
  decodeTerrainTile,
  encodeTerrainTile,
  decodeTerrainOverview,
  encodeTerrainOverview,
} from '../src/chunk-format.js';
import { SEOUL_ORIGIN, SEOUL_HERO_LANDMARKS } from '../src/districts.js';
import './lib/world-static.mjs'; // [JS-DIET] SEOUL_HERO_LANDMARKS ← public/data/world-static.json
import { HAN_RIVER_SPINE } from '../src/han-bridges-src.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHUNK_DIR = path.join(ROOT, 'public/chunks');
const DRY_RUN = process.argv.includes('--dry-run');
const COVER_ONLY = process.argv.includes('--cover-only');

function toAB(buf) {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

// 1D sliding window min/max (monotonic deque, O(N))
function erode1D(src, n, stride, offset, r, out) {
  const dqIdx = new Int32Array(n);
  const dqVal = new Float32Array(n);
  let head = 0, tail = 0;
  for (let k = 0; k < n + r; k++) {
    if (k < n) {
      const v = src[offset + k * stride];
      while (tail > head && dqVal[tail - 1] >= v) tail--;
      dqIdx[tail] = k;
      dqVal[tail] = v;
      tail++;
    }
    const outIdx = k - r;
    if (outIdx >= 0) {
      if (dqIdx[head] < outIdx - r) head++;
      out[offset + outIdx * stride] = dqVal[head];
    }
  }
}

function dilate1D(src, n, stride, offset, r, out) {
  const dqIdx = new Int32Array(n);
  const dqVal = new Float32Array(n);
  let head = 0, tail = 0;
  for (let k = 0; k < n + r; k++) {
    if (k < n) {
      const v = src[offset + k * stride];
      while (tail > head && dqVal[tail - 1] <= v) tail--;
      dqIdx[tail] = k;
      dqVal[tail] = v;
      tail++;
    }
    const outIdx = k - r;
    if (outIdx >= 0) {
      if (dqIdx[head] < outIdx - r) head++;
      out[offset + outIdx * stride] = dqVal[head];
    }
  }
}

function morphOpening2D(grid, nx, nz, r) {
  const tmp1 = new Float32Array(grid.length);
  const tmp2 = new Float32Array(grid.length);
  for (let j = 0; j < nz; j++) erode1D(grid, nx, 1, j * nx, r, tmp1);
  for (let i = 0; i < nx; i++) erode1D(tmp1, nz, nx, i, r, tmp2);
  for (let j = 0; j < nz; j++) dilate1D(tmp2, nx, 1, j * nx, r, tmp1);
  for (let i = 0; i < nx; i++) dilate1D(tmp1, nz, nx, i, r, tmp2);
  return tmp2;
}

function morphClosing2D(grid, nx, nz, r) {
  const tmp1 = new Float32Array(grid.length);
  const tmp2 = new Float32Array(grid.length);
  for (let j = 0; j < nz; j++) dilate1D(grid, nx, 1, j * nx, r, tmp1);
  for (let i = 0; i < nx; i++) dilate1D(tmp1, nz, nx, i, r, tmp2);
  for (let j = 0; j < nz; j++) erode1D(tmp2, nx, 1, j * nx, r, tmp1);
  for (let i = 0; i < nx; i++) erode1D(tmp1, nz, nx, i, r, tmp2);
  return tmp2;
}

function boxBlur2D(src, nx, nz, rad) {
  const T = new Float32Array(src.length);
  for (let j = 0; j < nz; j++) {
    const row = j * nx;
    let s = 0;
    for (let i = -rad; i < nx + rad; i++) {
      if (i + rad >= 0 && i + rad < nx) s += src[row + i + rad];
      if (i - rad - 1 >= 0 && i - rad - 1 < nx) s -= src[row + i - rad - 1];
      if (i >= 0 && i < nx) T[row + i] = s;
    }
  }
  const U = new Float32Array(src.length);
  for (let i = 0; i < nx; i++) {
    let s = 0;
    for (let j = -rad; j < nz + rad; j++) {
      if (j + rad >= 0 && j + rad < nz) s += T[(j + rad) * nx + i];
      if (j - rad - 1 >= 0 && j - rad - 1 < nz) s -= T[(j - rad - 1) * nx + i];
      if (j >= 0 && j < nz) U[j * nx + i] = s;
    }
  }
  return U;
}

function main() {
  const t0 = Date.now();
  const tileFiles = fs.readdirSync(CHUNK_DIR).filter(f => /^height_-?\d+_-?\d+\.bin$/.test(f)).sort();
  const tiles = [];
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const CELL = 10;

  for (const f of tileFiles) {
    const raw = fs.readFileSync(path.join(CHUNK_DIR, f));
    const t = decodeTerrainTile(raw);
    tiles.push({ file: f, raw, t });
    minX = Math.min(minX, t.x0);
    minZ = Math.min(minZ, t.z0);
    maxX = Math.max(maxX, t.x0 + (t.n - 1) * t.cell);
    maxZ = Math.max(maxZ, t.z0 + (t.n - 1) * t.cell);
  }

  const nx = Math.round((maxX - minX) / CELL) + 1;
  const nz = Math.round((maxZ - minZ) / CELL) + 1;
  const totalCells = nx * nz;
  const H = new Float32Array(totalCells).fill(NaN);
  const C = new Uint8Array(totalCells);
  const Valid = new Uint8Array(totalCells);

  for (const { t } of tiles) {
    const ox = Math.round((t.x0 - minX) / CELL);
    const oz = Math.round((t.z0 - minZ) / CELL);
    for (let lj = 0; lj < t.n; lj++) {
      const gj = oz + lj;
      for (let li = 0; li < t.n; li++) {
        const gi = ox + li;
        const gq = gj * nx + gi;
        const lq = lj * t.n + li;
        const inCore = li >= t.halo && li < t.n - t.halo && lj >= t.halo && lj < t.n - t.halo;
        if (!Valid[gq] || inCore) {
          H[gq] = t.heights[lq];
          C[gq] = t.cover[lq];
          Valid[gq] = 1;
        }
      }
    }
  }
  for (let q = 0; q < totalCells; q++) if (!Valid[q]) H[q] = 18.0;

  console.log(`[dem-fix] Global grid ${nx}x${nz} (${tiles.length} tiles, ${(Date.now() - t0)}ms)`);

  // ── 1) 고지대 우물형 수계 싱크홀 복구 (c === 3 && H <= 4.5m && 인접 비수계 최저 > 14m) ──
  const queue = new Int32Array(totalCells);
  if (!COVER_ONLY) {
  const visited = new Uint8Array(totalCells);
  const sinkMask = new Uint8Array(totalCells);
  let sinkComps = 0, sinkCells = 0, riverComps = 0, riverCells = 0;

  for (let start = 0; start < totalCells; start++) {
    if (!Valid[start] || visited[start] || C[start] !== 3 || H[start] > 4.5) continue;
    let qh = 0, qt = 0;
    queue[qt++] = start;
    visited[start] = 1;
    const comp = [];
    let minBoundaryH = Infinity;
    let boundaryCount = 0;

    while (qh < qt) {
      const q = queue[qh++];
      comp.push(q);
      const gi = q % nx, gj = (q / nx) | 0;
      const nbrs = [
        gi > 0 ? q - 1 : -1,
        gi + 1 < nx ? q + 1 : -1,
        gj > 0 ? q - nx : -1,
        gj + 1 < nz ? q + nx : -1,
      ];
      for (const nq of nbrs) {
        if (nq < 0 || !Valid[nq]) continue;
        if (C[nq] === 3 && H[nq] <= 4.5) {
          if (!visited[nq]) {
            visited[nq] = 1;
            queue[qt++] = nq;
          }
        } else if (C[nq] !== 3) {
          boundaryCount++;
          if (H[nq] < minBoundaryH) minBoundaryH = H[nq];
        }
      }
    }

    if (boundaryCount > 0 && minBoundaryH > 14.0) {
      sinkComps++;
      sinkCells += comp.length;
      for (const q of comp) sinkMask[q] = 1;
    } else {
      riverComps++;
      riverCells += comp.length;
    }
  }

  if (sinkCells > 0) {
    const fixed = new Float32Array(H);
    const sinkList = [];
    for (let q = 0; q < totalCells; q++) if (sinkMask[q]) sinkList.push(q);
    for (const q of sinkList) {
      const gi = q % nx, gj = (q / nx) | 0;
      let s = 0, c = 0;
      for (let rad = 1; rad <= 12 && c === 0; rad++) {
        for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) {
          const ii = gi + di, jj = gj + dj;
          if (ii < 0 || ii >= nx || jj < 0 || jj >= nz) continue;
          const nq = jj * nx + ii;
          if (Valid[nq] && !sinkMask[nq] && C[nq] !== 3) { s += H[nq]; c++; }
        }
      }
      fixed[q] = c > 0 ? s / c : 20.0;
    }
    const scratch = new Float32Array(sinkList.length);
    for (let iter = 0; iter < 24; iter++) {
      for (let idx = 0; idx < sinkList.length; idx++) {
        const q = sinkList[idx];
        const gi = q % nx, gj = (q / nx) | 0;
        let s = 0, c = 0;
        if (gi > 0 && Valid[q - 1]) { s += fixed[q - 1]; c++; }
        if (gi + 1 < nx && Valid[q + 1]) { s += fixed[q + 1]; c++; }
        if (gj > 0 && Valid[q - nx]) { s += fixed[q - nx]; c++; }
        if (gj + 1 < nz && Valid[q + nx]) { s += fixed[q + nx]; c++; }
        scratch[idx] = c > 0 ? s / c : fixed[q];
      }
      for (let idx = 0; idx < sinkList.length; idx++) fixed[sinkList[idx]] = scratch[idx];
    }
    for (const q of sinkList) H[q] = fixed[q];
  }
  console.log(`[dem-fix] Water components: kept low rivers=${riverComps} (${riverCells} cells), repaired upland sinkholes=${sinkComps} (${sinkCells} cells)`);

  // 1a-2) SRTM Void 음(-)의 저지대 함몰 복구: 물(c=3)은 최소 3.2m, 육지(c!=3 && H<3.2m)는 주변 정상 육지 지반 평균으로 라플라스 복원
  {
    for (let q = 0; q < totalCells; q++) if (Valid[q] && C[q] === 3 && H[q] < 3.2) H[q] = 3.2;
    const negMask = new Uint8Array(totalCells);
    const negList = [];
    for (let q = 0; q < totalCells; q++) {
      if (Valid[q] && C[q] !== 3 && H[q] < 3.2) { negMask[q] = 1; negList.push(q); }
    }
    if (negList.length > 0) {
      const fixed = new Float32Array(H);
      for (const q of negList) {
        const gi = q % nx, gj = (q / nx) | 0;
        let s = 0, c = 0;
        for (let rad = 2; rad <= 20 && c === 0; rad += 2) {
          for (let dj = -rad; dj <= rad; dj += 2) for (let di = -rad; di <= rad; di += 2) {
            const ii = gi + di, jj = gj + dj;
            if (ii < 0 || ii >= nx || jj < 0 || jj >= nz) continue;
            const nq = jj * nx + ii;
            if (Valid[nq] && !negMask[nq] && C[nq] !== 3 && H[nq] >= 3.5) { s += H[nq]; c++; }
          }
        }
        fixed[q] = c > 0 ? Math.max(4.0, s / c) : 8.0;
      }
      const scratch = new Float32Array(negList.length);
      for (let iter = 0; iter < 16; iter++) {
        for (let idx = 0; idx < negList.length; idx++) {
          const q = negList[idx], gi = q % nx, gj = (q / nx) | 0;
          let s = 0, c = 0;
          if (gi > 0 && Valid[q - 1] && C[q - 1] !== 3) { s += fixed[q - 1]; c++; }
          if (gi + 1 < nx && Valid[q + 1] && C[q + 1] !== 3) { s += fixed[q + 1]; c++; }
          if (gj > 0 && Valid[q - nx] && C[q - nx] !== 3) { s += fixed[q - nx]; c++; }
          if (gj + 1 < nz && Valid[q + nx] && C[q + nx] !== 3) { s += fixed[q + nx]; c++; }
          scratch[idx] = c > 0 ? Math.max(4.0, s / c) : fixed[q];
        }
        for (let idx = 0; idx < negList.length; idx++) fixed[negList[idx]] = scratch[idx];
      }
      for (const q of negList) H[q] = fixed[q];
    }
    console.log(`[dem-fix] Clamped/repaired void lowland craters: ${negList.length} land cells`);
  }

  // 1b) 고지대 지류 하천(한강 본류 밖, 안양천,도림천 등 9~12m 제방 하천 포함)의 3.2m 협곡 침하 복구
  {
    const HanMainMask = new Uint8Array(totalCells);
    for (let s = 0; s + 1 < HAN_RIVER_SPINE.length; s++) {
      const [la0, lo0, w0] = HAN_RIVER_SPINE[s];
      const [la1, lo1, w1] = HAN_RIVER_SPINE[s + 1];
      const ax = (lo0 - SEOUL_ORIGIN.lon) * SEOUL_ORIGIN.kx, az = -(la0 - SEOUL_ORIGIN.lat) * SEOUL_ORIGIN.kz;
      const bx = (lo1 - SEOUL_ORIGIN.lon) * SEOUL_ORIGIN.kx, bz = -(la1 - SEOUL_ORIGIN.lat) * SEOUL_ORIGIN.kz;
      const pad = Math.max(w0, w1) * 0.5 + 160;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad - minX) / CELL));
      const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + pad - minX) / CELL));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - pad - minZ) / CELL));
      const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + pad - minZ) / CELL));
      const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      for (let j = j0; j <= j1; j++) {
        const z = minZ + j * CELL;
        for (let i = i0; i <= i1; i++) {
          const x = minX + i * CELL;
          let t = ((x - ax) * dx + (z - az) * dz) / L;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          if (Math.hypot(x - ax - t * dx, z - az - t * dz) <= (w0 + (w1 - w0) * t) * 0.5 + 160) {
            HanMainMask[j * nx + i] = 1;
          }
        }
      }
    }
    const tribH = new Float32Array(H);
    const tribList = [];
    const tribBankMax = new Float32Array(totalCells);
    const dryBuf = [];
    for (let q = 0; q < totalCells; q++) {
      if (!Valid[q] || C[q] !== 3 || H[q] > 6.5 || HanMainMask[q]) continue;
      const gi = q % nx, gj = (q / nx) | 0;
      dryBuf.length = 0;
      for (let dj = -11; dj <= 11; dj++) {
        const jj = gj + dj;
        if (jj < 0 || jj >= nz) continue;
        for (let di = -11; di <= 11; di++) {
          const ii = gi + di;
          if (ii < 0 || ii >= nx) continue;
          const nq = jj * nx + ii;
          if (Valid[nq] && C[nq] !== 3) dryBuf.push(H[nq]);
        }
      }
      if (dryBuf.length > 0) {
        dryBuf.sort((a, b) => a - b);
        const p10 = dryBuf[Math.floor(dryBuf.length * 0.10)];
        const p25 = dryBuf[Math.floor(dryBuf.length * 0.25)];
        if (p25 > 12.0 || (p25 > 9.0 && p10 > 8.0)) {
          tribList.push(q);
          tribBankMax[q] = Math.max(4.5, p25 - 1.5);
          tribH[q] = Math.max(4.5, p25 - 2.6);
        }
      }
    }
    if (tribList.length > 0) {
      const scratch = new Float32Array(tribList.length);
      for (let iter = 0; iter < 24; iter++) {
        for (let idx = 0; idx < tribList.length; idx++) {
          const q = tribList[idx];
          const gi = q % nx, gj = (q / nx) | 0;
          let s = 0, c = 0;
          for (const nq of [gi > 0 ? q - 1 : -1, gi + 1 < nx ? q + 1 : -1, gj > 0 ? q - nx : -1, gj + 1 < nz ? q + nx : -1]) {
            if (nq >= 0 && Valid[nq] && C[nq] === 3) { s += tribH[nq]; c++; }
          }
          if (c > 0) {
            const avg = (tribH[q] * 0.35 + (s / c) * 0.65);
            scratch[idx] = Math.min(tribBankMax[q], Math.max(4.0, avg));
          } else scratch[idx] = tribH[q];
        }
        for (let idx = 0; idx < tribList.length; idx++) tribH[tribList[idx]] = scratch[idx];
      }
      for (const q of tribList) H[q] = tribH[q];
    }
    console.log(`[dem-fix] Upland tributary creeks smoothed: ${tribList.length} cells`);

    // 1c) 경사진 공원 저수지(서서울호수공원 등 고도>=15m, 면적 12~450셀 고립 호수) 수면 평탄화
    const pondVis = new Uint8Array(totalCells);
    let flatPonds = 0, flatPondCells = 0;
    for (let start = 0; start < totalCells; start++) {
      if (!Valid[start] || pondVis[start] || C[start] !== 3 || H[start] < 15.0) continue;
      let qh = 0, qt = 0;
      queue[qt++] = start;
      pondVis[start] = 1;
      const comp = [];
      let minH = Infinity, maxH = -Infinity, minB = Infinity;
      while (qh < qt) {
        const q = queue[qh++];
        comp.push(q);
        if (H[q] < minH) minH = H[q];
        if (H[q] > maxH) maxH = H[q];
        const gi = q % nx, gj = (q / nx) | 0;
        for (const nq of [gi > 0 ? q - 1 : -1, gi + 1 < nx ? q + 1 : -1, gj > 0 ? q - nx : -1, gj + 1 < nz ? q + nx : -1]) {
          if (nq < 0 || !Valid[nq]) continue;
          if (C[nq] === 3 && H[nq] >= 12.0) {
            if (!pondVis[nq]) { pondVis[nq] = 1; queue[qt++] = nq; }
          } else if (C[nq] !== 3 && H[nq] < minB) {
            minB = H[nq];
          }
        }
      }
      if (comp.length >= 12 && comp.length <= 450 && maxH - minH > 1.8 && minH >= 15.0) {
        const targetWaterH = Number.isFinite(minB) ? Math.min(minH + 0.5, Math.max(15.0, minB - 0.6)) : minH;
        for (const q of comp) H[q] = targetWaterH;
        flatPonds++;
        flatPondCells += comp.length;
      }
    }
    console.log(`[dem-fix] Leveled tilted upland park lakes: ${flatPonds} ponds (${flatPondCells} cells)`);
  }
  }

  // ── 2) 모든 청크 도로(c<=4 + c===6 광장) + 건물(b.pts 기반) UrbanMask/TallMask 산출 & 토지피복 C[q] 복원 ──
  const R = new Float32Array(totalCells).fill(Infinity);
  const RUrban = new Float32Array(totalCells).fill(Infinity);
  const TallMask = new Uint8Array(totalCells);
  const UrbanMask = new Uint8Array(totalCells);
  const DirectBldgMask = new Uint8Array(totalCells);
  const SchoolBldgMask = new Uint8Array(totalCells);
  const PlazaMask = new Uint8Array(totalCells);
  const PedMask = new Uint8Array(totalCells);
  const ParkPreserveMask = new Uint8Array(totalCells);
  // 4개 전용 캠퍼스 존(zones.js/GLB 전용 구역)은 초,중,고 운동장 자동 분류에서 제외
  const UNIV_EXCL = [
    [37.4598, 126.9519, 620], // 서울대
    [37.6317, 127.0775, 360], // 서울과기대
    [37.5838, 127.0588, 340], // 서울시립대
    [37.5194, 127.1310, 260], // 한국체대
  ].map(([lat, lon, r]) => [
    (lon - SEOUL_ORIGIN.lon) * SEOUL_ORIGIN.kx,
    -(lat - SEOUL_ORIGIN.lat) * SEOUL_ORIGIN.kz,
    r * r,
  ]);
  const inUnivExcl = (x, z) => UNIV_EXCL.some(([ux, uz, r2]) => (x - ux) ** 2 + (z - uz) ** 2 < r2);
  const chunkFiles = fs.readdirSync(CHUNK_DIR).filter(f => /^c_-?\d+_-?\d+\.bin$/.test(f));
  let roadCount = 0, tallCount = 0, schoolBldgCount = 0;

  for (const f of chunkFiles) {
    const ch = decodeChunk(toAB(fs.readFileSync(path.join(CHUNK_DIR, f))));
    for (const b of ch.buildings) {
      const P = b.pts;
      const n = P.length >> 1;
      if (n < 3) continue;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < n; i++) {
        const x = P[i * 2], z = P[i * 2 + 1];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
      }
      const di0 = Math.max(0, Math.floor((x0 - 1 - minX) / CELL));
      const di1 = Math.min(nx - 1, Math.ceil((x1 + 1 - minX) / CELL));
      const dj0 = Math.max(0, Math.floor((z0 - 1 - minZ) / CELL));
      const dj1 = Math.min(nz - 1, Math.ceil((z1 + 1 - minZ) / CELL));
      const bw = x1 - x0, bd = z1 - z0;
      const isSchool = b.k === 4 && bw * bd >= 180 && b.h <= 32 && !inUnivExcl((x0 + x1) * 0.5, (z0 + z1) * 0.5);
      if (isSchool) schoolBldgCount++;
      for (let j = dj0; j <= dj1; j++) for (let i = di0; i <= di1; i++) {
        DirectBldgMask[j * nx + i] = 1;
        if (isSchool) SchoolBldgMask[j * nx + i] = 1;
      }
      const bPad = (bw * bd < 250 && b.h < 12) ? 4 : (b.h >= 15 || bw * bd >= 500) ? 16 : 9;
      const ui0 = Math.max(0, Math.floor((x0 - bPad - minX) / CELL));
      const ui1 = Math.min(nx - 1, Math.ceil((x1 + bPad - minX) / CELL));
      const uj0 = Math.max(0, Math.floor((z0 - bPad - minZ) / CELL));
      const uj1 = Math.min(nz - 1, Math.ceil((z1 + bPad - minZ) / CELL));
      for (let j = uj0; j <= uj1; j++) for (let i = ui0; i <= ui1; i++) {
        UrbanMask[j * nx + i] = 1;
      }
      if (b.h >= 15) {
        tallCount++;
        const cx = (x0 + x1) * 0.5, cz = (z0 + z1) * 0.5;
        const rad = Math.max(bw, bd) * 0.5 + 85;
        const ti0 = Math.max(0, Math.floor((cx - rad - minX) / CELL));
        const ti1 = Math.min(nx - 1, Math.ceil((cx + rad - minX) / CELL));
        const tj0 = Math.max(0, Math.floor((cz - rad - minZ) / CELL));
        const tj1 = Math.min(nz - 1, Math.ceil((cz + rad - minZ) / CELL));
        for (let j = tj0; j <= tj1; j++) for (let i = ti0; i <= ti1; i++) {
          TallMask[j * nx + i] = 1;
        }
      }
    }
    for (const r of ch.roads) {
      if (r.flags & RFLAG_BRIDGE) continue;
      if (r.c === 6) {
        const P = r.pts;
        const pad = Math.max(r.w * 0.5, 3) + 6;
        for (let k = 0; k + 3 < P.length; k += 2) {
          const ax = P[k], az = P[k + 1], bx = P[k + 2], bz = P[k + 3];
          const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad - minX) / CELL));
          const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + pad - minX) / CELL));
          const j0 = Math.max(0, Math.floor((Math.min(az, bz) - pad - minZ) / CELL));
          const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + pad - minZ) / CELL));
          const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
          for (let j = j0; j <= j1; j++) {
            const z = minZ + j * CELL;
            for (let i = i0; i <= i1; i++) {
              const x = minX + i * CELL;
              let t = ((x - ax) * dx + (z - az) * dz) / L;
              if (t < 0) t = 0; else if (t > 1) t = 1;
              if (Math.hypot(x - ax - t * dx, z - az - t * dz) <= pad) {
                PedMask[j * nx + i] = 1;
              }
            }
          }
        }
        continue;
      }
      if (r.c > 4) continue;
      const isMajor = r.c <= 3;
      if (isMajor) roadCount++;
      const P = r.pts;
      const pad = r.w * 0.5 + 32;
      for (let k = 0; k + 3 < P.length; k += 2) {
        const ax = P[k], az = P[k + 1], bx = P[k + 2], bz = P[k + 3];
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad - minX) / CELL));
        const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + pad - minX) / CELL));
        const j0 = Math.max(0, Math.floor((Math.min(az, bz) - pad - minZ) / CELL));
        const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + pad - minZ) / CELL));
        const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
        for (let j = j0; j <= j1; j++) {
          const z = minZ + j * CELL;
          for (let i = i0; i <= i1; i++) {
            const x = minX + i * CELL;
            let t = ((x - ax) * dx + (z - az) * dz) / L;
            if (t < 0) t = 0; else if (t > 1) t = 1;
            const d = Math.hypot(x - ax - t * dx, z - az - t * dz) - r.w * 0.5;
            const q = j * nx + i;
            if (d < RUrban[q]) RUrban[q] = d;
            if (isMajor && d < R[q]) R[q] = d;
          }
        }
      }
    }
  }
  console.log(`[dem-fix] Mapped ${roadCount} major roads + ${tallCount} tall buildings (${(Date.now() - t0)}ms)`);

  // 20m 형태학적 닫기(Morphological Closing r=2)로 도심 블록/골목 내부 공백은 메우되 대규모 공원(서울숲,보라매,용산가족공원 등)은 녹지 보존
  {
    const umF = new Float32Array(totalCells);
    for (let q = 0; q < totalCells; q++) umF[q] = (UrbanMask[q] || RUrban[q] <= 8) ? 1 : 0;
    const umClosed = morphClosing2D(umF, nx, nz, 2);
    for (let q = 0; q < totalCells; q++) if (umClosed[q] > 0.5) UrbanMask[q] = 1;
  }

  // 히어로 랜드마크 및 광화문광장,서울광장,남산팔각광장 무수목 광장 마당 명시적 보존 (남산 산사면 r>46m은 산림 유지)
  {
    const stampPlaza = (lat, lon, rad) => {
      const px = (lon - SEOUL_ORIGIN.lon) * SEOUL_ORIGIN.kx;
      const pz = -(lat - SEOUL_ORIGIN.lat) * SEOUL_ORIGIN.kz;
      const i0 = Math.max(0, Math.floor((px - rad - minX) / CELL));
      const i1 = Math.min(nx - 1, Math.ceil((px + rad - minX) / CELL));
      const j0 = Math.max(0, Math.floor((pz - rad - minZ) / CELL));
      const j1 = Math.min(nz - 1, Math.ceil((pz + rad - minZ) / CELL));
      for (let j = j0; j <= j1; j++) {
        const z = minZ + j * CELL;
        for (let i = i0; i <= i1; i++) {
          const x = minX + i * CELL;
          if (Math.hypot(x - px, z - pz) <= rad) {
            const q = j * nx + i;
            UrbanMask[q] = 1;
            PlazaMask[q] = 1;
          }
        }
      }
    };
    const plazaRadii = {
      'namsan-tower': 46,
      'gwanghwamun': 62,
      'city-hall': 55,
      'sac': 55,
      'ddp': 72,
      'seoul-station': 70,
      'coex': 122,
      'ifc-parc1': 110,
      'parc1': 90,
      'lotte-tower': 88,
      'cheongwadae': 62,
      'assembly': 76,
      '63-building': 55,
      'jamsil-stadium': 108,
      'worldcup': 102,
    };
    for (const lm of SEOUL_HERO_LANDMARKS || []) {
      const r = plazaRadii[lm.id];
      if (r) stampPlaza(lm.lat, lm.lon, r);
    }
    // 서울역 동광장. 구역사 중심 반경 밖의 신역사 출입구에서 광장 보행로까지 포장한다.
    for (let z = 1240; z <= 1380; z += CELL) {
      for (let x = -590; x <= -520; x += CELL) {
        const q = (z - minZ) / CELL * nx + (x - minX) / CELL;
        UrbanMask[q] = PlazaMask[q] = 1;
      }
    }
    // 광화문광장 중앙 남북축
    stampPlaza(37.5724, 126.9769, 55);
    stampPlaza(37.5712, 126.9768, 50);
    // 김포공항 여객터미널 계류장 및 14L/32R, 14R/32L 활주로 비포장 수목 제거 (cv=0)
    const stampStrip = (la0, lo0, la1, lo1, halfW) => {
      const ax = (lo0 - SEOUL_ORIGIN.lon) * SEOUL_ORIGIN.kx, az = -(la0 - SEOUL_ORIGIN.lat) * SEOUL_ORIGIN.kz;
      const bx = (lo1 - SEOUL_ORIGIN.lon) * SEOUL_ORIGIN.kx, bz = -(la1 - SEOUL_ORIGIN.lat) * SEOUL_ORIGIN.kz;
      const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - halfW - minX) / CELL));
      const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + halfW - minX) / CELL));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - halfW - minZ) / CELL));
      const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + halfW - minZ) / CELL));
      for (let j = j0; j <= j1; j++) {
        const z = minZ + j * CELL;
        for (let i = i0; i <= i1; i++) {
          const x = minX + i * CELL;
          let t = ((x - ax) * dx + (z - az) * dz) / L;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          if (Math.hypot(x - ax - t * dx, z - az - t * dz) <= halfW) {
            const q = j * nx + i;
            UrbanMask[q] = 1;
            PlazaMask[q] = 1;
          }
        }
      }
    };
    stampPlaza(37.5620, 126.8012, 210);
    stampPlaza(37.5585, 126.7948, 220);
    stampStrip(37.5482, 126.8035, 37.5680, 126.7845, 95);
    stampStrip(37.5495, 126.7985, 37.5715, 126.7805, 85);
  }

  // 보행자도로/광장(c=6)은 도심 건물(20m 이내),차도(RUrban<=20),명시적 광장(PlazaMask) 인접 구역만 포장(cv=0), 공원 산책로는 잔디(cv=2) 유지
  {
    const baseUrban = Uint8Array.from(UrbanMask);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const q = j * nx + i;
        if (!PedMask[q] || UrbanMask[q]) continue;
        if (PlazaMask[q] || RUrban[q] <= 20) {
          UrbanMask[q] = 1;
          continue;
        }
        let near = false;
        for (let dj = -2; dj <= 2 && !near; dj++) {
          const nj = j + dj;
          if (nj < 0 || nj >= nz) continue;
          for (let di = -2; di <= 2; di++) {
            const ni = i + di;
            if (ni >= 0 && ni < nx && baseUrban[nj * nx + ni]) { near = true; break; }
          }
        }
        if (near) UrbanMask[q] = 1;
      }
    }
  }

  // 주요 도시공원 내부(어린이대공원,서울식물원,푸른수목원,서서울호수공원 등)는 20m 형태학적 닫기 콘크리트 팽창 배제하고 공원 녹지(cv=2) 복원
  {
    const PARK_BOXES = [
      [37.5446, 127.0762, 37.5542, 127.0872], // 어린이대공원
      [37.5718, 126.9535, 37.5768, 126.9588], // 서대문독립공원
      [37.5710, 127.0872, 37.5762, 127.0925], // 용마폭포공원
      [37.6065, 127.0705, 37.6175, 127.0742], // 중랑천 장미공원
      [37.5425, 126.9570, 37.5468, 126.9625], // 효창공원
      [37.5678, 126.8332, 37.5732, 126.8378], // 서울식물원 (강서구)
      [37.5502, 126.8410, 37.5560, 126.8475], // 우장산공원 (강서구)
      [37.4806, 126.8226, 37.4840, 126.8254], // 푸른수목원 (구로구)
      [37.4988, 126.8868, 37.5012, 126.8886], // 구로거리공원 (구로구)
      [37.5262, 126.8288, 37.5295, 126.8322], // 서서울호수공원 (양천구)
      [37.5338, 126.8758, 37.5360, 126.8780], // 파리공원 (양천구)
      [37.5150, 126.8634, 37.5176, 126.8662], // 양천공원 (양천구)
      [37.5118, 126.8478, 37.5158, 126.8535], // 계남근린공원 (양천구)
      [37.6190, 127.0375, 37.6242, 127.0438], // 북서울꿈의숲 (강북구)
      [37.6510, 127.0115, 37.6536, 127.0148], // 솔밭근린공원 (강북구)
      [37.6612, 127.0366, 37.6626, 127.0384], // 발바닥공원 (도봉구)
      [37.5600, 127.1305, 37.5665, 127.1370], // 암사생태공원 (강동구)
      [37.5392, 127.1525, 37.5432, 127.1568], // 길동생태공원 (강동구)
      [37.5290, 127.1540, 37.5385, 127.1605], // 일자산도시자연공원 (강동구)
    ];
    for (const [lat0, lon0, lat1, lon1] of PARK_BOXES) {
      const px0 = (lon0 - SEOUL_ORIGIN.lon) * SEOUL_ORIGIN.kx;
      const pz1 = -(lat0 - SEOUL_ORIGIN.lat) * SEOUL_ORIGIN.kz;
      const px1 = (lon1 - SEOUL_ORIGIN.lon) * SEOUL_ORIGIN.kx;
      const pz0 = -(lat1 - SEOUL_ORIGIN.lat) * SEOUL_ORIGIN.kz;
      const i0 = Math.max(0, Math.floor((Math.min(px0, px1) - minX) / CELL));
      const i1 = Math.min(nx - 1, Math.ceil((Math.max(px0, px1) - minX) / CELL));
      const j0 = Math.max(0, Math.floor((Math.min(pz0, pz1) - minZ) / CELL));
      const j1 = Math.min(nz - 1, Math.ceil((Math.max(pz0, pz1) - minZ) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const q = j * nx + i;
        ParkPreserveMask[q] = 1;
        if (!DirectBldgMask[q] && RUrban[q] > 5.0 && !PlazaMask[q]) {
          UrbanMask[q] = 0;
          PedMask[q] = 0;
        }
      }
    }
  }

  // 전역 토지 피복 재분류: 0=시가,광장(무수목), 1=산림(36% 수목), 2=저지대 공원,녹지(12% 수목), 3=수계, 4=초,중,고 운동장(마사토)
  // 고도 > 105m 자연 산 정상부(북한산,관악산,남산 사면)는 도로(RUrban<=8) 또는 정상 광장(PlazaMask) 외 산림 보호
  const coverCounts = [0, 0, 0, 0, 0];
  for (let j = 0; j < nz; j++) {
    const jU = Math.max(0, j - 1), jD = Math.min(nz - 1, j + 1);
    for (let i = 0; i < nx; i++) {
      const q = j * nx + i;
      if (!Valid[q]) continue;
      if (C[q] === 3 || C[q] >= 5) {
        if (C[q] < 4) coverCounts[C[q]]++;
        continue;
      }
      if (C[q] === 4) C[q] = 0;
      const iL = Math.max(0, i - 1), iR = Math.min(nx - 1, i + 1);
      const ddx = (H[j * nx + iR] - H[j * nx + iL]) / (2 * CELL);
      const ddz = (H[jD * nx + i] - H[jU * nx + i]) / (2 * CELL);
      const slope = Math.hypot(ddx, ddz);
      const isPeak = H[q] > 105 && RUrban[q] > 8 && !PlazaMask[q];
      const isParkUrban = ParkPreserveMask[q] ? (DirectBldgMask[q] || RUrban[q] <= 5.0) : (UrbanMask[q] || RUrban[q] <= 8 || R[q] <= 12);
      if (PlazaMask[q] || (!isPeak && isParkUrban)) {
        C[q] = 0;
      } else {
        C[q] = (H[q] > 90 || (H[q] > 55 && slope > 0.16) || slope > 0.22) ? 1 : 2;
      }
      coverCounts[C[q]]++;
    }
  }

  // 2a-school) 초,중,고 학교 건물(b.k===4) 인접 평탄 개활지 운동장 자동 분류 (cv=4, 마사토 흙 + 무수목)
  {
    const YardCand = new Uint8Array(totalCells);
    const NearSchool = new Uint8Array(totalCells);
    // 1) 학교 건물 외곽에서 평탄 개활지 후보 마킹 (도로,건물,광장,대형공원,수계,급경사 제외)
    for (let j = 1; j + 1 < nz; j++) {
      for (let i = 1; i + 1 < nx; i++) {
        const q = j * nx + i;
        if (!Valid[q] || DirectBldgMask[q] || PlazaMask[q] || ParkPreserveMask[q] || C[q] === 3 || C[q] === 1 || C[q] >= 5) continue;
        if (RUrban[q] <= 3.0 || H[q] > 115) continue;
        const ddx = (H[q + 1] - H[q - 1]) / (2 * CELL);
        const ddz = (H[q + nx] - H[q - nx]) / (2 * CELL);
        if (Math.hypot(ddx, ddz) > 0.12) continue;
        YardCand[q] = 1;
      }
    }
    // 2) 학교 건물로부터 최대 70m(7셀) 거리까지 BFS로 도달 가능한 후보만 유지
    const distS = new Int8Array(totalCells).fill(-1);
    let qh = 0, qt = 0;
    for (let q = 0; q < totalCells; q++) {
      if (SchoolBldgMask[q]) { distS[q] = 0; queue[qt++] = q; }
    }
    while (qh < qt) {
      const q = queue[qh++];
      const d = distS[q];
      if (d >= 7) continue;
      const gi = q % nx, gj = (q / nx) | 0;
      const nbrs = [gi > 0 ? q - 1 : -1, gi + 1 < nx ? q + 1 : -1, gj > 0 ? q - nx : -1, gj + 1 < nz ? q + nx : -1];
      for (const nq of nbrs) {
        if (nq < 0 || distS[nq] !== -1 || !YardCand[nq]) continue;
        distS[nq] = d + 1;
        NearSchool[nq] = 1;
        queue[qt++] = nq;
      }
    }
    // 3) 연결 요소 분석: 8~190셀(800~19,000m²), 내부 코어 >= 2셀(좁은 골목 제외), bbox 충실도 >= 0.35, 학교 인접 >= 2셀
    const visS = new Uint8Array(totalCells);
    let yardCount = 0, yardCells = 0;
    const sampleYards = [];
    const gwanakYards = [];
    for (let start = 0; start < totalCells; start++) {
      if (!NearSchool[start] || visS[start]) continue;
      qh = 0; qt = 0;
      queue[qt++] = start;
      visS[start] = 1;
      const comp = [];
      let minI = nx, maxI = 0, minJ = nz, maxJ = 0, touchSchool = 0, sumI = 0, sumJ = 0;
      while (qh < qt) {
        const q = queue[qh++];
        comp.push(q);
        const gi = q % nx, gj = (q / nx) | 0;
        if (gi < minI) minI = gi; if (gi > maxI) maxI = gi;
        if (gj < minJ) minJ = gj; if (gj > maxJ) maxJ = gj;
        sumI += gi; sumJ += gj;
        if (distS[q] === 1) touchSchool++;
        const nbrs = [gi > 0 ? q - 1 : -1, gi + 1 < nx ? q + 1 : -1, gj > 0 ? q - nx : -1, gj + 1 < nz ? q + nx : -1];
        for (const nq of nbrs) {
          if (nq >= 0 && NearSchool[nq] && !visS[nq]) { visS[nq] = 1; queue[qt++] = nq; }
        }
      }
      if (comp.length < 8 || comp.length > 190 || touchSchool < 2) continue;
      const fill = comp.length / ((maxI - minI + 1) * (maxJ - minJ + 1));
      if (fill < 0.35) continue;
      let coreCells = 0;
      for (const q of comp) {
        const gi = q % nx, gj = (q / nx) | 0;
        if (gi > 0 && gi + 1 < nx && gj > 0 && gj + 1 < nz &&
            NearSchool[q - 1] && NearSchool[q + 1] && NearSchool[q - nx] && NearSchool[q + nx]) coreCells++;
      }
      if (coreCells < 2) continue;
      for (const q of comp) {
        coverCounts[C[q]]--;
        C[q] = 4;
        coverCounts[4]++;
      }
      yardCount++;
      yardCells += comp.length;
      const cx = minX + (sumI / comp.length) * CELL;
      const cz = minZ + (sumJ / comp.length) * CELL;
      const lat = SEOUL_ORIGIN.lat - cz / SEOUL_ORIGIN.kz;
      const lon = SEOUL_ORIGIN.lon + cx / SEOUL_ORIGIN.kx;
      if (sampleYards.length < 8) sampleYards.push(`${lat.toFixed(4)},${lon.toFixed(4)}(${comp.length * 100}m²)`);
      if (lat >= 37.468 && lat <= 37.492 && lon >= 126.925 && lon <= 126.970 && gwanakYards.length < 6) {
        gwanakYards.push(`${lat.toFixed(4)},${lon.toFixed(4)}(${comp.length * 100}m²)`);
      }
    }
    console.log(`[dem-fix] School playgrounds (cv=4): ${yardCount} yards (${yardCells} cells, from ${schoolBldgCount} school bldgs)`);
    console.log(`[dem-fix]   samples: ${sampleYards.slice(0, 6).join(' | ')}`);
    console.log(`[dem-fix]   Gwanak/SNU nearby: ${gwanakYards.join(' | ')}`);
  }
  console.log(`[dem-fix] Cover classified: urban=${coverCounts[0]}, forest=${coverCounts[1]}, park=${coverCounts[2]}, water=${coverCounts[3]}, playground=${coverCounts[4]}`);

  if (!COVER_ONLY) {
    // 2a-0) 도심 도로,대지 내 국소 pinpoint 함몰(폭 <= 30m, 깊이 > 4m)만 보수, 산림,수계 보호
    {
      const cleanSrc = new Float32Array(totalCells);
      for (let q = 0; q < totalCells; q++) cleanSrc[q] = (!Valid[q] || C[q] === 3 || C[q] === 1) ? -1e6 : H[q];
      const closed2 = morphClosing2D(cleanSrc, nx, nz, 2);
      for (let q = 0; q < totalCells; q++) {
        if (Valid[q] && C[q] === 0 && closed2[q] > -1000 && closed2[q] - H[q] > 4.0) H[q] = closed2[q] - 1.0;
      }
    }

    // 2a) Morphological Opening (r=90m 도로용 + r=160m 고층용 + r=240m 저지대 메가블록용)
    //     수계(C===3), 산림(C===1)은 침식 기준에서 제외해 강물,자연산 지형이 깎이지 않게 함
    const maskedForErode = new Float32Array(totalCells);
    for (let q = 0; q < totalCells; q++) {
      maskedForErode[q] = (!Valid[q] || C[q] === 3 || C[q] === 1) ? 1e6 : H[q];
    }
    const open90 = morphOpening2D(maskedForErode, nx, nz, 9);
    const open160 = morphOpening2D(maskedForErode, nx, nz, 16);
    const open240 = morphOpening2D(maskedForErode, nx, nz, 24);

    // 고층 빌딩 밀집지,도로 위 양(+)의 SRTM 건물 반사 혹 제거 (고지대 산능선 보호: open160 < 75m 제한)
    let spikeCells = 0, maxSpikeDrop = 0;
    for (let q = 0; q < totalCells; q++) {
      if (!Valid[q] || C[q] === 3 || C[q] === 1) continue;
      const inRoad = R[q] <= 30;
      const inUrban = TallMask[q] === 1 || C[q] === 0 || RUrban[q] <= 24;

      let nextH = H[q];
      if (inRoad || inUrban) {
        let targetBase = open90[q];
        if (Number.isFinite(open160[q]) && open160[q] < 75 && H[q] - open160[q] > 4.5) {
          targetBase = open160[q];
        }
        // 한강 저지대 평야(<28m) 내 COEX/GBC,여의도,잠실급 메가블록 반사 혹만 r=240m로 추가 평탄화 (자연 언덕 보호)
        if (C[q] === 0 && Number.isFinite(open240[q]) && open240[q] < 28 && H[q] - open240[q] > 5.5) {
          targetBase = Math.min(targetBase, open240[q]);
        }
        if (Number.isFinite(targetBase) && targetBase < 120) {
          const excess = nextH - targetBase;
          const thresh = inRoad ? 2.5 : 3.2;
          if (excess > thresh) {
            const w = inRoad ? (R[q] <= 8 ? 1.0 : Math.max(0.85, 1 - (R[q] - 8) / 22 * 0.15)) : 0.94;
            nextH -= (excess - (inRoad ? 1.5 : 1.8)) * w;
          }
        }
      } else if (Number.isFinite(open160[q]) && open160[q] < 75) {
        // 도로,건물 마스킹 바깥 광장/단지 공터에 남은 +9m 이상 대형 DSM 돌출 혹도 경계 단차 없이 복원
        const excess160 = nextH - open160[q];
        if (excess160 > 9.0) {
          nextH -= (excess160 - 4.0) * 0.9;
        }
      }

      const drop = H[q] - nextH;
      if (drop > 0.5) spikeCells++;
      if (drop > maxSpikeDrop) maxSpikeDrop = drop;
      H[q] = nextH;
    }
    console.log(`[dem-fix] DSM opening despike: ${spikeCells} urban/road cells >0.5m (max drop ${maxSpikeDrop.toFixed(1)}m)`);

    // 2b) 주요 도로(R <= 6m, C !== 3 && C !== 7) 가우시안 2회 분리 평균(≈ 80m 반경) + 22m 주변 블렌드
    const S = new Float32Array(totalCells);
    const N = new Float32Array(totalCells);
    for (let q = 0; q < totalCells; q++) {
      if (Valid[q] && R[q] <= 6 && C[q] !== 3 && C[q] !== 7) {
        S[q] = H[q];
        N[q] = 1;
      }
    }
    const s1 = boxBlur2D(boxBlur2D(S, nx, nz, 4), nx, nz, 4);
    const n1 = boxBlur2D(boxBlur2D(N, nx, nz, 4), nx, nz, 4);
    let roadSmoothed = 0, maxRoadDelta = 0;
    for (let q = 0; q < totalCells; q++) {
      if (!Valid[q] || R[q] > 28 || C[q] === 3 || C[q] === 7 || n1[q] < 1) continue;
      const target = s1[q] / n1[q];
      const w = R[q] <= 6 ? 1.0 : 1.0 - (R[q] - 6) / 22;
      const d = (target - H[q]) * w;
      H[q] += d;
      if (Math.abs(d) > 0.5) roadSmoothed++;
      if (Math.abs(d) > maxRoadDelta) maxRoadDelta = Math.abs(d);
    }
    console.log(`[dem-fix] Road grade smooth: ${roadSmoothed} cells >0.5m (max ${maxRoadDelta.toFixed(1)}m)`);
  }

  // 샘플 진단 출력 (SEOUL_ORIGIN.kz = 110950 일치)
  const KX = SEOUL_ORIGIN.kx, KZ = SEOUL_ORIGIN.kz;
  const toXZ = (lat, lon) => [(lon - SEOUL_ORIGIN.lon) * KX, (SEOUL_ORIGIN.lat - lat) * KZ];
  const sampleGrid = (x, z) => {
    const i = Math.max(0, Math.min(nx - 1, Math.round((x - minX) / CELL)));
    const j = Math.max(0, Math.min(nz - 1, Math.round((z - minZ) / CELL)));
    return +H[j * nx + i].toFixed(1);
  };
  const sampleCover = (x, z) => {
    const i = Math.max(0, Math.min(nx - 1, Math.round((x - minX) / CELL)));
    const j = Math.max(0, Math.min(nz - 1, Math.round((z - minZ) / CELL)));
    return C[j * nx + i];
  };
  for (const [label, lat, lon] of [
    ['COEX_Samseong', 37.5088, 127.0630],
    ['Gwanghwamun_Plaza', 37.5716, 126.9768],
    ['CityHall_Plaza', 37.5656, 126.9780],
    ['Myeongdong', 37.5608, 126.9854],
    ['Gangnam_Stn', 37.4979, 127.0276],
    ['SAC_Seocho', 37.4791, 127.0118],
    ['Sebit_Banpo', 37.5105, 126.9958],
    ['Jamsil_Stn', 37.5133, 127.1001],
    ['IFC_Parc1', 37.5256, 126.9255],
    ['Namsan_Summit', 37.5512, 126.9882],
    ['Namsan_Slope', 37.5498, 126.9882],
    ['Seoul_Forest', 37.5443, 127.0375],
    ['Boramae_Park', 37.4932, 126.9195],
    ['Yongsan_Park', 37.5236, 126.9825],
    ['Yeouido_Park', 37.5250, 126.9210],
    ['Gwanak_SNU_Gate', 37.4660, 126.9482],
  ]) {
    const [cx, cz] = toXZ(lat, lon);
    const ew = [];
    for (let d = -80; d <= 80; d += 20) ew.push(sampleGrid(cx + d, cz));
    console.log(`  [${label}] center=${sampleGrid(cx, cz)}m cv=${sampleCover(cx, cz)} | EW(-80..+80): ${ew.join(', ')}`);
  }
  for (const [pname, lat, lon] of [
    ['SeoulForest_240m', 37.5443, 127.0375],
    ['Boramae_240m', 37.4922, 126.9192],
    ['Yongsan_240m', 37.5236, 126.9825],
    ['Hyochang_240m', 37.5446, 126.9595],
    ['Yeouido_240m', 37.5250, 126.9210],
    ['WorldCup_240m', 37.5655, 126.8973],
  ]) {
    const [cx, cz] = toXZ(lat, lon);
    const cnt = [0, 0, 0, 0];
    for (let dx = -120; dx <= 120; dx += 10) for (let dz = -120; dz <= 120; dz += 10) {
      cnt[sampleCover(cx + dx, cz + dz)]++;
    }
    console.log(`  [PARK ${pname}] cv0=${cnt[0]} cv1=${cnt[1]} cv2=${cnt[2]} cv3=${cnt[3]}`);
  }

  if (DRY_RUN) {
    console.log('[dem-fix] --dry-run complete (no files modified).');
    return;
  }

  // ── 3) 모든 869개 DEM 타일 재슬라이싱 (변경분만 저장) ──
  let updatedTiles = 0;
  for (const { file, raw, t } of tiles) {
    const ox = Math.round((t.x0 - minX) / CELL);
    const oz = Math.round((t.z0 - minZ) / CELL);
    const newH = new Float32Array(t.n * t.n);
    const newC = new Uint8Array(t.n * t.n);
    for (let lj = 0; lj < t.n; lj++) {
      const gj = oz + lj;
      for (let li = 0; li < t.n; li++) {
        const gi = ox + li;
        const gq = gj * nx + gi;
        const lq = lj * t.n + li;
        newH[lq] = H[gq];
        newC[lq] = C[gq];
      }
    }
    const buf = Buffer.from(encodeTerrainTile({
      tx: t.tx, tz: t.tz, cell: t.cell, n: t.n, halo: t.halo, heights: newH, cover: newC,
    }));
    if (!buf.equals(raw)) {
      fs.writeFileSync(path.join(CHUNK_DIR, file), buf);
      updatedTiles++;
    }
  }

  // ── 4) terrain_overview.bin 동기화 ──
  const ovPath = path.join(CHUNK_DIR, 'terrain_overview.bin');
  const ovRaw = fs.readFileSync(ovPath);
  const ov = decodeTerrainOverview(toAB(ovRaw));
  const newOvH = new Float32Array(ov.nx * ov.nz);
  const newOvC = new Uint8Array(ov.nx * ov.nz);
  for (let j = 0; j < ov.nz; j++) {
    const z = ov.z0 + j * ov.cell;
    const fz = Math.min(Math.max((z - minZ) / CELL, 0), nz - 1.0001);
    const gj = Math.floor(fz), v = fz - gj;
    const nj = Math.min(nz - 1, Math.max(0, Math.round((z - minZ) / CELL)));
    for (let i = 0; i < ov.nx; i++) {
      const x = ov.x0 + i * ov.cell;
      const fx = Math.min(Math.max((x - minX) / CELL, 0), nx - 1.0001);
      const gi = Math.floor(fx), u = fx - gi;
      const ni = Math.min(nx - 1, Math.max(0, Math.round((x - minX) / CELL)));
      const ha = H[gj * nx + gi], hb = H[gj * nx + gi + 1];
      const hc = H[(gj + 1) * nx + gi], hd = H[(gj + 1) * nx + gi + 1];
      const idx = j * ov.nx + i;
      newOvH[idx] = (ha * (1 - u) + hb * u) * (1 - v) + (hc * (1 - u) + hd * u) * v;
      newOvC[idx] = Valid[nj * nx + ni] ? C[nj * nx + ni] : ov.cover[idx];
    }
  }
  const ovOut = Buffer.from(encodeTerrainOverview({
    cell: ov.cell, x0: ov.x0, z0: ov.z0, nx: ov.nx, nz: ov.nz, heights: newOvH, cover: newOvC,
  }));
  fs.writeFileSync(ovPath, ovOut);

  console.log(`[dem-fix DONE] Updated ${updatedTiles}/${tiles.length} DEM tiles + terrain_overview.bin in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  // 운동장 표(manifest.playgrounds)는 피복 4(위 2a-school)에서 계산 → 피복을 바꾼 뒤 다시 굽는다(결정적, 학교 골대,조회대,철봉 자리, 절차적 추정)
  execFileSync(process.execPath, [path.join(path.dirname(new URL(import.meta.url).pathname), 'build-playgrounds.mjs'), '--dir', CHUNK_DIR], { stdio: 'inherit' });
}

main();
