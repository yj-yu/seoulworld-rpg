// Seoul World RPG 500m×500m 바이너리 청크 & HLOD 코덱 (Node 빌더 / 브라우저 워커 공용)
import {
  CHUNK_SIZE, CHUNK_MAGIC, CHUNK_VERSION, QUANT, BFLAG_ROOF_SHIFT, BFLAG_ROOF_MASK, rnd,
  chunkOrigin, TERRAIN_TILE_SIZE, DEM_MAGIC, DEM_OVERVIEW_MAGIC, demBody,
} from './chunk-decode.js';
export * from './chunk-decode.js';

// moved from chunk-decode.js: the worker never decodes the overview (init sends it decoded), so it stays out of the worker's shared chunk
export function decodeTerrainOverview(buf) {
  const [dv, heights, cover, u16] = demBody(buf, 20, DEM_OVERVIEW_MAGIC, u => u(16) * u(18), u => u(16));
  return { version: CHUNK_VERSION, cell: u16(6), x0: dv.getFloat32(8, true), z0: dv.getFloat32(12, true), nx: u16(16), nz: u16(18), heights, cover };
}

export const HLOD_MAGIC = 0x444f4c48; // 'HLOD'

// 서울 옥상 대표색 팔레트 (sRGB 0..1, index 0 = v1 레거시 기본값)
export const ROOF_PALETTE = [
  null,                    // 0: legacy default (v1 backward-compatible)
  [0.290, 0.471, 0.400],   // 1: #4a7866 서울 대표 녹색 우레탄 방수 (자외선에 바랜 톤)
  [0.361, 0.529, 0.459],   // 2: #5c8775 풍화 녹색 우레탄 방수
  [0.541, 0.553, 0.561],   // 3: #8a8d8f 노출 콘크리트 회색
  [0.651, 0.659, 0.667],   // 4: #a6a8aa 밝은 콘크리트 슬래브
  [0.361, 0.376, 0.400],   // 5: #5c6066 짙은 아스팔트,콘크리트 옥상
  [0.549, 0.333, 0.259],   // 6: #8c5542 적갈색,테라코타 방수
  [0.659, 0.600, 0.510],   // 7: #a89982 베이지,황토 자갈
  [0.196, 0.212, 0.235],   // 8: #32363c 한옥 먹기와
  [0.302, 0.376, 0.451],   // 9: #4d6073 청회색 징크,금속 지붕
  [0.604, 0.639, 0.678],   // 10: #9aa3ad 은회색 고층 설비 데크
  [0.231, 0.412, 0.596],   // 11: #3b6998 청색 우레탄,공업 강판
  [0.310, 0.435, 0.333],   // 12: #4f6f55 옥상 조경,올리브 그린
  [0.451, 0.431, 0.408],   // 13: #736e68 어두운 석재,모르타르
  [0.710, 0.690, 0.655],   // 14: #b5b0a7 밝은 고층 콘크리트
  [0.380, 0.267, 0.227],   // 15: #61443a 짙은 갈색 기와,싱글
];

export function packRoofFlags(baseFlags, roofIdx) {
  const idx = Math.max(0, Math.min(63, roofIdx | 0));
  return (baseFlags & 0x03) | ((idx << BFLAG_ROOF_SHIFT) & BFLAG_ROOF_MASK);
}

export function nearestRoofPaletteIndex(r, g, b) {
  const r0 = Number.isFinite(r) ? r : 0;
  const g0 = Number.isFinite(g) ? g : 0;
  const b0 = Number.isFinite(b) ? b : 0;
  const scale = (r0 > 1 || g0 > 1 || b0 > 1) ? (1 / 255) : 1;
  const sr = Math.max(0, Math.min(1, r0 * scale));
  const sg = Math.max(0, Math.min(1, g0 * scale));
  const sb = Math.max(0, Math.min(1, b0 * scale));
  let bestIdx = 3;
  let bestDist = Infinity;
  for (let i = 1; i < ROOF_PALETTE.length; i++) {
    const p = ROOF_PALETTE[i];
    const dr = sr - p[0], dg = sg - p[1], db = sb - p[2];
    const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (d < bestDist) { bestDist = d; bestIdx = i; }
  }
  return bestIdx;
}


export function chunkCoords(x, z) {
  return [Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)];
}

export function chunkKey(tx, tz) {
  return tx + ',' + tz;
}

const clampI16 = v => Math.max(-32767, Math.min(32767, Math.round(v)));
const clampU16 = v => Math.max(0, Math.min(65535, Math.round(v)));

/**
 * Node/Browser 공용 청크 인코더
 * buildings: [{ h, k, hEst, flags, pts: [x0,z0,...] }] (hEst: height is an estimate, kind byte bit 7)
 * roads:     [{ c, w, flags, pts: [x0,z0,...] }]
 */
export function encodeChunk(tx, tz, buildings, roads) {
  const [ox, oz] = chunkOrigin(tx, tz);
  let bytes = 20;
  for (const b of buildings) bytes += 6 + b.pts.length * 2;
  for (const r of roads) bytes += 6 + r.pts.length * 2;

  const buf = new ArrayBuffer(bytes);
  const dv = new DataView(buf);
  let o = 0;
  dv.setUint32(o, CHUNK_MAGIC, true); o += 4;
  dv.setUint16(o, CHUNK_VERSION, true); o += 2;
  dv.setInt16(o, tx, true); o += 2;
  dv.setInt16(o, tz, true); o += 2;
  dv.setUint16(o, buildings.length, true); o += 2;
  dv.setUint16(o, roads.length, true); o += 2;
  dv.setUint16(o, 0, true); o += 2;
  dv.setUint32(o, 0, true); o += 4;

  for (const b of buildings) {
    const nPts = b.pts.length >> 1;
    dv.setUint16(o, clampU16(b.h * 10), true); o += 2;
    dv.setUint8(o, (b.k & 127) | (b.hEst ? 128 : 0)); o += 1;
    dv.setUint8(o, b.flags & 255); o += 1;
    dv.setUint16(o, nPts, true); o += 2;
    for (let i = 0; i < b.pts.length; i += 2) {
      dv.setInt16(o, clampI16((b.pts[i] - ox) * QUANT), true); o += 2;
      dv.setInt16(o, clampI16((b.pts[i + 1] - oz) * QUANT), true); o += 2;
    }
  }

  for (const r of roads) {
    const nPts = r.pts.length >> 1;
    dv.setUint8(o, r.c & 255); o += 1;
    dv.setUint8(o, r.flags & 255); o += 1;
    dv.setUint16(o, clampU16(r.w * 10), true); o += 2;
    dv.setUint16(o, nPts, true); o += 2;
    for (let i = 0; i < r.pts.length; i += 2) {
      dv.setInt16(o, clampI16((r.pts[i] - ox) * QUANT), true); o += 2;
      dv.setInt16(o, clampI16((r.pts[i + 1] - oz) * QUANT), true); o += 2;
    }
  }
  return buf;
}

/**
 * 원거리 HLOD 스카이라인 블록 인코더/디코더 (2.5km~15km 단일 draw call)
 * blocks: [{ cx, cz, w, d, h, r, g, b, kind }]
 */
// [SENTINEL-11] 헤더 u16 flags bit0(HLOD_FLAG_YAW): kind 바이트 상위 5비트에 방위(0..π/2, 32단계) 패킹, 회전 최소 외접 사각형 블록
export const HLOD_FLAG_YAW = 1;
const HLOD_YAW_STEPS = 32;
export function normalizeHlodYaw(w, d, yaw) {
  let a = yaw % Math.PI; if (a < 0) a += Math.PI;
  if (a >= Math.PI / 2) { a -= Math.PI / 2; const t = w; w = d; d = t; }
  let step = Math.round(a / (Math.PI / 2) * HLOD_YAW_STEPS);
  if (step >= HLOD_YAW_STEPS) { step = 0; const t = w; w = d; d = t; }
  return { w, d, step, yaw: step * (Math.PI / 2) / HLOD_YAW_STEPS };
}

export function encodeHLOD(blocks) {
  const withYaw = blocks.some(b => b.yaw !== undefined);
  const buf = new ArrayBuffer(12 + blocks.length * 24);
  const dv = new DataView(buf);
  let o = 0;
  dv.setUint32(o, HLOD_MAGIC, true); o += 4;
  dv.setUint16(o, CHUNK_VERSION, true); o += 2;
  dv.setUint16(o, withYaw ? HLOD_FLAG_YAW : 0, true); o += 2;
  dv.setUint32(o, blocks.length, true); o += 4;
  for (const b of blocks) {
    let w = b.w, d = b.d, kindByte = b.kind & 255;
    if (withYaw) {
      const n = normalizeHlodYaw(w, d, b.yaw || 0);
      w = n.w; d = n.d; kindByte = (b.kind & 7) | (n.step << 3);
    }
    dv.setFloat32(o, b.cx, true); o += 4;
    dv.setFloat32(o, b.cz, true); o += 4;
    dv.setFloat32(o, w, true); o += 4;
    dv.setFloat32(o, d, true); o += 4;
    dv.setFloat32(o, b.h, true); o += 4;
    dv.setUint8(o, b.r & 255); o += 1;
    dv.setUint8(o, b.g & 255); o += 1;
    dv.setUint8(o, b.b & 255); o += 1;
    dv.setUint8(o, kindByte); o += 1;
  }
  return buf;
}

export function decodeHLOD(buf) {
  let dv = new DataView(buf);
  let o = 0;
  // 'HLO2'(빌드가 dist에서 바꿈, scripts/pack-chunks-v2.mjs): 블록 24바이트의 각 바이트 자리를 따로 모아 둔 형식. 원래 배치로 되돌린다
  if (dv.getUint8(3) === 50) {
    const n = dv.getUint32(8, true), s = new Uint8Array(buf), t = s.slice(0, 12 + n * 24);
    for (let k = 0; k < 24; k++) for (let i = 0; i < n; i++) t[12 + i * 24 + k] = s[12 + k * n + i];
    t[3] = HLOD_MAGIC >>> 24; dv = new DataView(t.buffer);
  } else if (dv.getUint8(3) === 51) {
    // 'HLO3': cx, cz 4 mm 정수 차이(zigzag), w, d 4 mm 정수 3바이트, h 0.1 m 정수 2바이트, 색과 종류 4바이트. 바이트 자리마다 모아 둠
    const n = dv.getUint32(8, true), s = new Uint8Array(buf), t = new DataView(new ArrayBuffer(12 + n * 24));
    t.setUint32(0, HLOD_MAGIC, true); t.setUint32(4, dv.getUint32(4, true), true); t.setUint32(8, n, true);
    let q = 12; const rd = (i, nb) => { let v = 0; for (let j = 0; j < nb; j++) v += s[q + j * n + i] * 2 ** (8 * j); return v; };
    for (let f = 0, p = 0; f < 5; f++, p = 0) {
      const nb = f < 2 ? 4 : f < 4 ? 3 : 2;
      for (let i = 0; i < n; i++) { let v = rd(i, nb); if (f < 2) v = p += v % 2 ? -(v + 1) / 2 : v / 2; t.setFloat32(12 + i * 24 + f * 4, f < 4 ? v / 256 : v / 10, true); }
      q += nb * n;
    }
    for (let k = 0; k < 4; k++) for (let i = 0; i < n; i++) t.setUint8(32 + i * 24 + k, s[q + k * n + i]);
    dv = t;
  }
  if (dv.getUint32(o, true) !== HLOD_MAGIC) throw new Error('Invalid HLOD magic');
  const withYaw = !!(dv.getUint16(6, true) & HLOD_FLAG_YAW);
  o += 8;
  const count = dv.getUint32(o, true); o += 4;
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    const cx = dv.getFloat32(o, true); o += 4;
    const cz = dv.getFloat32(o, true); o += 4;
    const w = dv.getFloat32(o, true); o += 4;
    const d = dv.getFloat32(o, true); o += 4;
    const h = dv.getFloat32(o, true); o += 4;
    const r = dv.getUint8(o); o += 1;
    const g = dv.getUint8(o); o += 1;
    const b = dv.getUint8(o); o += 1;
    const kb = dv.getUint8(o); o += 1;
    out[i] = withYaw
      ? { cx, cz, w, d, h, r, g, b, kind: kb & 7, yaw: (kb >> 3) * (Math.PI / 2) / HLOD_YAW_STEPS }
      : { cx, cz, w, d, h, r, g, b, kind: kb, yaw: 0 };
  }
  return out;
}

// ── 2-Tier 타일형 DEM 코덱 (HDEM 1000m 타일 + HDEO 전역 개요) ──

// ── 지표 피복 팔레트 (선형 RGB, worker 근거리 타일과 메인 원거리 개요가 공유) ──
// 기본 시가지(0)는 정오 햇빛에서도 하얗게 뜨지 않는 중명도 콘크리트,마당 톤을 바탕으로 두고,
// groundMottle로 구역마다 자연스러운 콘크리트,화강석 변화와 녹지,잔디 패치를 섞어 실제 도시 바닥처럼 표현한다.
export const COVER_COL = [
  [0.25, 0.245, 0.23], // 0 기본 도시 지면 (중명도 콘크리트,마당, groundMottle로 잔디,녹지 패치 혼합)
  [0.25, 0.36, 0.20], // 1 숲
  [0.40, 0.55, 0.30], // 2 공원,잔디
  [0.015, 0.048, 0.135], // 3 물 (선형 짙은 남청, 잔디,보도와 정점 보간 시 백청 띠 방지)
  [0.42, 0.28, 0.16], // 4 초,중,고 운동장 마사토 흙
  [0.33, 0.44, 0.27], // 5 캠퍼스 잔디,녹지
  [0.30, 0.295, 0.28], // 6 바위,석재 광장 (정오 직사광 백화 방지 중성 화강석 톤)
  [0.32, 0.43, 0.26], // 7 서울대 잔디,숲
  [0.46, 0.39, 0.25], // 8 해변,강변 모래 (OSM natural=beach/sand, 바다 30m 이내 낮은 땅)
  [0.155, 0.135, 0.105], // 9 갯벌 (OSM wetland=tidalflat, 젖은 회갈색 펄)
  [0.20, 0.25, 0.13], // 10 습지 (갈대밭, 염생습지, 늪)
  [0.24, 0.28, 0.12], // 11 농경지 (ESA WorldCover cropland, OSM farmland: 논밭 조각보, groundMottle로 초록,황토 섞음)
  [0.35, 0.30, 0.21], // 12 맨땅 (WorldCover bare: 공사장, 채석장, 하천 자갈; 바다 80m 이내는 모래로 바뀜)
  [0.40, 0.16, 0.12], // 13 육상 트랙 붉은 우레탄 (OSM surface tartan, 위성 지면 분류)
  [0.13, 0.13, 0.13], // 14 노천 주차장 아스팔트 (Overture parking 면, 위성 지면 분류; 어둡고 b >= r 이라 지형 셰이더가 콘크리트 줄눈을 빼고 아스팔트로 그림)
  [0.31, 0.43, 0.25], // 15 시가지 나무 무리 밑 그늘진 잔디 (위성 NDVI, 활엽수가 PROFILE[4][15] 밀도로 선다)
];

// 16~31 주차 칸 선이 있는 아스팔트: 칸 방향 k(0~15, 90도를 16등분)를 b/r 비 1.001 + 0.02 k/15로 담는다(지터는 세 채널에 같이 곱해져 비는 그대로).
//   b - r 이 0.004 미만이라 지형 셰이더의 물 판정(b - max(r, g))에 걸리지 않는다.
//   지형 셰이더(streamer-shaders terrain)가 비를 읽어 2.5 m 칸, 5 m 깊이, 6 m 통로(16 m 주기) 흰 선을 그린다. 칸 배치는 추정.
for (let k = 0; k < 16; k++) COVER_COL.push([0.13, 0.13, 0.13 * (1.001 + 0.02 * k / 15)]);

function valueNoise(x, z, cell, s) {
  const fx = x / cell, fz = z / cell, i = Math.floor(fx), j = Math.floor(fz);
  let u = fx - i, v = fz - j;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = rnd(i, j, s), ab = a + (rnd(i + 1, j, s) - a) * u, c = rnd(i, j + 1, s);
  return ab + (c + (rnd(i + 1, j + 1, s) - c) * u - ab) * v;
}

// 기본 도시 지면(0)과 광장(6)에 세계 좌표 기반(타일 경계 연속) 콘크리트 명암,색감 변화와 자연 잔디 패치를 섞는다. out=[r,g,b] 덮어쓰기.
export function groundMottle(cv, x, z, out) {
  if (cv === 11) {
    // 필지마다 다른 작물: 60m 노이즈로 초록 논과 누런 밭을 조각보처럼 섞는다
    const u = valueNoise(x, z, 60, 8), t = u * u * 1.2, k = 0.88 + valueNoise(x, z, 21, 9) * 0.2;
    out[0] = (0.19 + t * 0.09) * k; out[1] = (0.29 - t * 0.02) * k; out[2] = (0.10 + t * 0.03) * k;
    return out;
  }
  if (cv >= 8 && cv <= 12) {
    // 모래 결, 갯벌 물웅덩이 얼룩: 세계 좌표 노이즈로 명암만 살짝 바꾼다
    const k = 0.9 + (valueNoise(x, z, 18, 6) * 0.6 + valueNoise(x, z, 64, 7) * 0.4) * 0.2;
    out[0] *= k; out[1] *= k; out[2] *= k;
    return out;
  }
  if (cv !== 0 && cv !== 6) return out;
  const n40 = valueNoise(x, z, 40, 1), n110 = valueNoise(x, z, 110, 2);
  const k = 0.80 + (n40 * 0.62 + n110 * 0.38) * 0.34;
  if (cv === 0) {
    // 콘크리트 구역별 미묘한 온,냉 톤 차이 (따뜻한 보도블록 vs 짙은 아스팔트 마당)
    const warm = (valueNoise(x, z, 75, 4) - 0.5) * 0.03;
    const cR = out[0] + warm, cG = out[1], cB = out[2] - warm;
    // 도시 바닥(보도,광장)에 무작위 잔디 패치를 섞지 않는다: 보도가 풀밭처럼 보였다(사용자 확인 2026-12-11, 서울대입구,방배).
    //   실제 녹지는 cover 2(잔디),1(숲) 데이터로만 그린다.
    out[0] = cR * k; out[1] = Math.min(cG, Math.max(cR, cB)) * k; out[2] = cB * k;
    return out;
  }
  out[0] *= k; out[1] *= k; out[2] *= k;
  return out;
}

export function terrainTileCoords(x, z) {
  return [Math.floor(x / TERRAIN_TILE_SIZE), Math.floor(z / TERRAIN_TILE_SIZE)];
}

export function terrainTileKey(tx, tz) {
  return tx + ',' + tz;
}

/**
 * 1000m 타일형 DEM 인코더 (height_{tx}_{tz}.bin, 기본 n=105 → 33,091 B)
 * Header (16B LE): u32 magic('HDEM'), u16 version(1), i16 tx, i16 tz, u16 cell, u16 n, u16 halo
 * Payload: Int16Array(n*n) heights(0.1m) + Uint8Array(n*n) cover(0..7)
 */
export function encodeTerrainTile({ tx, tz, cell = 10, n = 105, halo = 2, heights, cover }) {
  const len = n * n;
  if (!heights || heights.length < len) throw new Error(`encodeTerrainTile: heights length ${heights?.length} < ${len}`);
  if (!cover || cover.length < len) throw new Error(`encodeTerrainTile: cover length ${cover?.length} < ${len}`);

  const buf = new ArrayBuffer(16 + len * 3);
  const dv = new DataView(buf);
  dv.setUint32(0, DEM_MAGIC, true);
  dv.setUint16(4, CHUNK_VERSION, true);
  dv.setInt16(6, tx, true);
  dv.setInt16(8, tz, true);
  dv.setUint16(10, cell, true);
  dv.setUint16(12, n, true);
  dv.setUint16(14, halo, true);

  let o = 16;
  for (let i = 0; i < len; i++, o += 2) {
    dv.setInt16(o, clampI16(heights[i] * QUANT), true);
  }
  const u8 = new Uint8Array(buf, 16 + len * 2, len);
  for (let i = 0; i < len; i++) u8[i] = cover[i] & 255;
  return buf;
}

/**
 * 저해상도 전역 지형 개요 인코더 (terrain_overview.bin, cell=80m 또는 100m)
 * Header (20B LE): u32 magic('HDEO'), u16 version(1), u16 cell, f32 x0, f32 z0, u16 nx, u16 nz
 * Payload: Int16Array(nx*nz) heights(0.1m) + Uint8Array(nx*nz) cover(0..7)
 */
export function encodeTerrainOverview({ cell, x0, z0, nx, nz, heights, cover }) {
  const len = nx * nz;
  if (!heights || heights.length < len) throw new Error(`encodeTerrainOverview: heights length ${heights?.length} < ${len}`);
  if (!cover || cover.length < len) throw new Error(`encodeTerrainOverview: cover length ${cover?.length} < ${len}`);

  const buf = new ArrayBuffer(20 + len * 3);
  const dv = new DataView(buf);
  dv.setUint32(0, DEM_OVERVIEW_MAGIC, true);
  dv.setUint16(4, CHUNK_VERSION, true);
  dv.setUint16(6, cell, true);
  dv.setFloat32(8, x0, true);
  dv.setFloat32(12, z0, true);
  dv.setUint16(16, nx, true);
  dv.setUint16(18, nz, true);

  let o = 20;
  for (let i = 0; i < len; i++, o += 2) {
    dv.setInt16(o, clampI16(heights[i] * QUANT), true);
  }
  const u8 = new Uint8Array(buf, 20 + len * 2, len);
  for (let i = 0; i < len; i++) u8[i] = cover[i] & 255;
  return buf;
}

// 지도 도로선(manifest.mapRoads)의 이진 형식 'map-roads.bin' (빌드가 dist에서만 만든다, scripts/pack-chunks-v2.mjs).
// 지그재그 LEB128: 도로 수, 그리고 도로마다 등급, 폭x10, 꼭짓점 수, 첫 점부터 앞 점과의 x,z 차이. JSON보다 gzip 약 28% 작다.
export function decodeMapRoads(u8) {
  let o = 0;
  const v = () => { let z = 0, s = 1, c; do z += ((c = u8[o++]) & 127) * s, s *= 128; while (c & 128); return z % 2 ? -(z + 1) / 2 : z / 2; };
  const out = new Array(v());
  for (let k = 0; k < out.length; k++) {
    const r = [v(), v() / 10], n = v(); let x = 0, z = 0;
    for (let i = 0; i < n; i++) r.push(x += v(), z += v());
    out[k] = r;
  }
  return out;
}

// dist manifest.json의 chunks 표(scripts/pack-chunks-v2.mjs가 열 7개로 접음: tx, tz 앞 값과의 차이, bytes, b, r, maxH,
//   f = sFile 있으면 1 + s 있으면 2 + 4s)를 원래 객체로 되돌린다. 키 순서, 값 모두 원래와 같다
export function unpackChunkIndex([X, Z, by, b, r, mh, f]) {
  const out = {};
  for (let i = 0, tx = 0, tz = 0; i < X.length; i++) {
    tx += X[i]; tz += Z[i];
    const e = out[tx + ',' + tz] = { tx, tz, file: `c_${tx}_${tz}.bin`, bytes: by[i], b: b[i], r: r[i], maxH: mh[i] };
    if (f[i] & 1) e.sFile = `s_${tx}_${tz}.json`;
    if (f[i] & 2) e.s = f[i] >> 2;
  }
  return out;
}
