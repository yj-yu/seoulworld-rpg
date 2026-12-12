// 서울 핵심 랜드마크 히어로 모델 Top 15 (7종 공유 PBR 재질 버킷, 테이퍼/돔/처마/트러스 복합 조형, 2-Tier LOD, Zero-GC, 무누수)
import * as THREE from '../three-ns.js';
import { warmObj } from '../zero-hitch.js';
import { tex } from '../shell-pool.js'; // 멀티 드로우 텍스처 공유(부팅 streamer 청크)
import { SEOUL_ORIGIN, SEOUL_HERO_LANDMARKS, GOCHEOK_DOME_FOOTPRINT, GOCHEOK_DOME_PLINTH_SCALE, LANDMARK_DEM_Y } from '../districts.js';

const LM = await fetch('data/landmarks-meta.json').then(r => {
  if (!r.ok) throw new Error('landmarks-meta.json HTTP ' + r.status);
  return r.json();
});

const BUCKETS = ['stone', 'glass', 'metal', 'heritage', 'accent', 'glow', 'dark'];

// 10m DEM 타일 사전 샘플링 기준 지반 고도 (m), 근접 진입 시 실시간 heightAt()로 자동 정밀 동기화
// 표(랜드마크별 HDEM 샘플값,근거)는 public/data/world-static.json `landmarkDemY`, districts.js LANDMARK_DEM_Y live binding

// 좌표,이름,높이는 districts.js SEOUL_HERO_LANDMARKS 단일 출처 (값이 다른 항목만 landmarks-meta.json에 명시)
const hero = id => SEOUL_HERO_LANDMARKS.find(l => l.id === id);
export const SEOUL_TOP15_META = LM.meta.map(({ inline, ...m }) => (inline ? m : { ...hero(m.id), ...m }));

// The model and the exclusion share the surveyed OSM outline.
const GOCHEOK_META = SEOUL_HERO_LANDMARKS.find(l => l.id === 'gocheok-dome');
export const GOCHEOK_DOME_OUTLINE = GOCHEOK_DOME_FOOTPRINT.map(([lat, lon]) => [
  (lon - GOCHEOK_META.lon) * SEOUL_ORIGIN.kx,
  -(lat - GOCHEOK_META.lat) * SEOUL_ORIGIN.kz,
]);

// ── 공유 커튼월 PBR 텍스처 + 야간 오피스 발광 아틀라스 (단 2 텍스처) ──────────
const GLASS_TEX_N = 4;
const glassPaneSeed = (r, c) => ((r * 31 + c * 17 + 9) * 1103515245) >>> 0;
const glassPaneLit = seed => (seed % 100) < 30; // 밤 불 켜진 패널 9/16 → 5/16 (2026-12-10 사용자: 밤 창문이 너무 많이 켜짐)
// 수면: 소등(발광 0) 유리 패널 중앙 텍셀 고정 UV, UV 미분 0 → 밉 0,탄젠트 0(노멀맵 무효) → 매끈한 반사면 (추가 재질,Draw Call 0)
export const WATER_UV = (() => {
  for (let r = 0; r < GLASS_TEX_N; r++) for (let c = 0; c < GLASS_TEX_N; c++) {
    if (!glassPaneLit(glassPaneSeed(r, c))) return [(c + 0.5) / GLASS_TEX_N, 1 - (r * 64 + 39) / 256];
  }
  return [0.0, 0.0];
})();

function createGlassFacadeTextures() {
  const S = 256, N = GLASS_TEX_N, B = S / N;
  const dc = document.createElement('canvas'); dc.width = S; dc.height = S;
  const dg = dc.getContext('2d', { alpha: false });
  const ec = document.createElement('canvas'); ec.width = S; ec.height = S;
  const eg = ec.getContext('2d', { alpha: false });

  dg.fillStyle = '#a2b2c0';
  dg.fillRect(0, 0, S, S);
  eg.fillStyle = '#000000';
  eg.fillRect(0, 0, S, S);

  for (let r = 0; r < N; r++) {
    const y = r * B;
    // 층간 스팬드럴 대역
    dg.fillStyle = '#6c7c8c';
    dg.fillRect(0, y, S, 13);
    dg.fillStyle = '#d4dde6';
    dg.fillRect(0, y + 13, S, 2);

    for (let c = 0; c < N; c++) {
      const x = c * B;
      const seed = glassPaneSeed(r, c);
      const tone = (seed % 3 === 0) ? ['#b2cce0', '#84a4bf'] : (seed % 3 === 1 ? ['#c2d8ea', '#94b2cc'] : ['#a8c0d6', '#7b98b2']);
      const grd = dg.createLinearGradient(0, y + 16, 0, y + B - 2);
      grd.addColorStop(0, tone[0]);
      grd.addColorStop(1, tone[1]);
      dg.fillStyle = grd;
      dg.fillRect(x + 3, y + 16, B - 6, B - 18);

      // 상단 유리 하이라이트 + 멀리언
      dg.fillStyle = 'rgba(255,255,255,0.22)';
      dg.fillRect(x + 3, y + 16, B - 6, 7);
      dg.fillStyle = '#dbe4ec';
      dg.fillRect(x, y, 3, B);
      dg.fillRect(x + B - 2, y, 2, B);

      if (glassPaneLit(seed)) {
        eg.fillStyle = (seed % 7 === 0) ? '#bfe2ff' : (seed % 3 === 0 ? '#ffe8b5' : '#ffd28a');
        eg.fillRect(x + 5, y + 18, B - 10, B - 22);
      }
    }
  }

  const map = new THREE.CanvasTexture(dc);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const emissiveMap = new THREE.CanvasTexture(ec);
  emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

// Push 5: World-space Korean granite ashlar masonry (장대석/화강석) + mortar normal/roughness relief + base weathering AO (0 extra textures, 0 extra DC)
function installLandmarkStoneAshlar(mat) {
  const S = LM.ashlar;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', S.vCommon)
      .replace('#include <project_vertex>', S.vProj);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', S.fCommon)
      .replace('#include <color_fragment>', S.fColor)
      .replace('#include <roughnessmap_fragment>', S.fRough)
      .replace('#include <normal_fragment_maps>', S.fNorm);
  };
  mat.customProgramCacheKey = () => 'seoul-landmark-granite-ashlar-v1';
  mat.clone = function () {
    const c = Object.getPrototypeOf(this).clone.call(this);
    c.onBeforeCompile = this.onBeforeCompile;
    c.customProgramCacheKey = this.customProgramCacheKey;
    return c;
  };
}

function createSharedMaterials(glassTex) {
  const out = {};
  for (const k of BUCKETS) {
    const [em, ei, roughness, metalness, ns, env] = LM.matCfg[k];
    const o = { vertexColors: true, roughness, metalness };
    if (em != null) { o.emissive = new THREE.Color(em); o.emissiveIntensity = ei; }
    if (ns != null) o.normalScale = new THREE.Vector2(ns, ns);
    if (env != null) o.envMapIntensity = env;
    if (k === 'glass') { o.map = glassTex.map; o.emissiveMap = glassTex.emissiveMap; }
    out[k] = new THREE.MeshStandardMaterial(o);
  }
  installLandmarkStoneAshlar(out.stone);
  return out;
}

// ── 단일 BufferGeometry 버킷 빌더 (선형 RGB 정점색 + 복합 조형 프리미티브) ──────
const _tmpCol = new THREE.Color();

class BucketGeo {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
  }
  pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, u0 = 0, v0 = 0, u1 = 0, v1 = 0, u2 = 0, v2 = 0) {
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return;
    nx /= len; ny /= len; nz /= len;
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.uv.push(u0, v0, u1, v1, u2, v2);
    this.col.push(r, g, b, r, g, b, r, g, b);
  }
  pushQuad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, r, g, b, uMax = 0, vMax = 0) {
    this.pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, r, g, b, 0, 0, uMax, 0, uMax, vMax);
    this.pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz, r, g, b, 0, 0, uMax, vMax, 0, vMax);
  }
  // 정점별 법선,색 사각형 (곡면 셸 스무드 셰이딩용), P=[a,b,c,d] 각 [x,y,z], N 동일, C 각 [r,g,b]
  pushQuadSmooth(P, N, C, uMax = 0, vMax = 0) {
    const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2];
    const vx = P[2][0] - P[0][0], vy = P[2][1] - P[0][1], vz = P[2][2] - P[0][2];
    if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) < 1e-8) return;
    const UV = [0, 0, uMax, 0, uMax, vMax, 0, vMax];
    for (const t of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(P[t][0], P[t][1], P[t][2]);
      this.nor.push(N[t][0], N[t][1], N[t][2]);
      this.uv.push(UV[t * 2], UV[t * 2 + 1]);
      this.col.push(C[t][0], C[t][1], C[t][2]);
    }
  }
  toGeometry() {
    if (!this.pos.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.computeBoundingSphere();
    return geo;
  }
}

export const UV_METRIC = 6; // PBR 노멀/거칠기 1타일 = 6m

export class LandmarkAssembler {
  constructor() {
    this.b = {};
    for (const k of BUCKETS) this.b[k] = new BucketGeo();
  }
  rgb(hex, shade = 1) {
    _tmpCol.setHex(hex, THREE.SRGBColorSpace);
    return [
      Math.min(1, _tmpCol.r * shade),
      Math.min(1, _tmpCol.g * shade),
      Math.min(1, _tmpCol.b * shade),
    ];
  }
  // 회전 가능한 직육면체 (bottom y0 ~ y0+h)
  box(bucket, cx, y0, cz, w, h, d, ry, hex, bayW = 0, floorH = 0, capBottom = false) {
    const g = this.b[bucket];
    const hx = w * 0.5, hz = d * 0.5, y1 = y0 + h;
    const cs = Math.cos(ry), sn = Math.sin(ry);
    const pt = (lx, y, lz) => [cx + lx * cs + lz * sn, y, cz - lx * sn + lz * cs];
    const p00 = pt(-hx, y0, -hz), p10 = pt(hx, y0, -hz), p11 = pt(hx, y0, hz), p01 = pt(-hx, y0, hz);
    const q00 = pt(-hx, y1, -hz), q10 = pt(hx, y1, -hz), q11 = pt(hx, y1, hz), q01 = pt(-hx, y1, hz);
    const uW = bayW > 0 ? w / (bayW * 4) : w / UV_METRIC;
    const uD = bayW > 0 ? d / (bayW * 4) : d / UV_METRIC;
    const vH = floorH > 0 ? h / (floorH * 4) : h / UV_METRIC;

    const [rF, gF, bF] = this.rgb(hex, 1.0);
    const [rB, gB, bB] = this.rgb(hex, 0.94);
    const [rL, gL, bL] = this.rgb(hex, 0.89);
    const [rR, gR, bR] = this.rgb(hex, 0.92);
    const [rT, gT, bT] = this.rgb(hex, 1.05);

    g.pushQuad(...p01, ...p11, ...q11, ...q01, rF, gF, bF, uW, vH);
    g.pushQuad(...p10, ...p00, ...q00, ...q10, rB, gB, bB, uW, vH);
    g.pushQuad(...p00, ...p01, ...q01, ...q00, rL, gL, bL, uD, vH);
    g.pushQuad(...p11, ...p10, ...q10, ...q11, rR, gR, bR, uD, vH);
    g.pushQuad(...q01, ...q11, ...q10, ...q00, rT, gT, bT, w / UV_METRIC, d / UV_METRIC);
    if (capBottom) g.pushQuad(...p00, ...p10, ...p11, ...p01, rB, gB, bB, w / UV_METRIC, d / UV_METRIC);
  }
  // 테이퍼 다각기둥 / 원통 / 팔각 타워
  frustum(bucket, cx, y0, cz, rx0, rz0, rx1, rz1, h, segs, ry, hex, bayW = 0, floorH = 0, capTop = true, capBot = false) {
    const g = this.b[bucket];
    const y1 = y0 + h;
    const cs = Math.cos(ry), sn = Math.sin(ry);
    const ring = (rx, rz, y) => {
      const out = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2 + Math.PI / segs;
        const lx = Math.cos(a) * rx, lz = Math.sin(a) * rz;
        out.push([cx + lx * cs + lz * sn, y, cz - lx * sn + lz * cs]);
      }
      return out;
    };
    const bPts = ring(rx0, rz0, y0);
    const tPts = ring(rx1, rz1, y1);
    const vH = floorH > 0 ? h / (floorH * 4) : h / UV_METRIC;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      const p0 = bPts[i], p1 = bPts[j], q1 = tPts[j], q0 = tPts[i];
      const segLen = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
      const uS = bayW > 0 ? segLen / (bayW * 4) : segLen / UV_METRIC;
      const shade = 0.88 + 0.12 * Math.abs(Math.cos((i / segs) * Math.PI * 2));
      const [r, gr, bl] = this.rgb(hex, shade);
      g.pushQuad(...p1, ...p0, ...q0, ...q1, r, gr, bl, uS, vH);
    }
    if (capTop) {
      const [rT, gT, bT] = this.rgb(hex, 1.04);
      const uR = rx1 / UV_METRIC, vR = rz1 / UV_METRIC;
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        const a0 = (i / segs) * Math.PI * 2, a1 = (j / segs) * Math.PI * 2;
        g.pushTri(cx, y1, cz, ...tPts[j], ...tPts[i], rT, gT, bT, 0, 0, Math.cos(a1) * uR, Math.sin(a1) * vR, Math.cos(a0) * uR, Math.sin(a0) * vR);
      }
    }
    if (capBot) {
      const [rB, gB, bB] = this.rgb(hex, 0.78);
      const uR = rx0 / UV_METRIC, vR = rz0 / UV_METRIC;
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        const a0 = (i / segs) * Math.PI * 2, a1 = (j / segs) * Math.PI * 2;
        g.pushTri(cx, y0, cz, ...bPts[i], ...bPts[j], rB, gB, bB, 0, 0, Math.cos(a0) * uR, Math.sin(a0) * vR, Math.cos(a1) * uR, Math.sin(a1) * vR);
      }
    }
  }
  // 분할 테이퍼 날개(롯데월드타워 상부 분할 크라운 등)
  splitArcWall(bucket, cx, y0, cz, rx0, rz0, rx1, rz1, h, aStart, aEnd, segs, thick, ry, hex, bayW = 0, floorH = 0) {
    const g = this.b[bucket];
    const y1 = y0 + h;
    const cs = Math.cos(ry), sn = Math.sin(ry);
    const pt = (r0, r1, a, y) => {
      const lx = Math.cos(a) * r0, lz = Math.sin(a) * r1;
      return [cx + lx * cs + lz * sn, y, cz - lx * sn + lz * cs];
    };
    const vH = floorH > 0 ? h / (floorH * 4) : h / UV_METRIC;
    for (let i = 0; i < segs; i++) {
      const t0 = aStart + (aEnd - aStart) * (i / segs);
      const t1 = aStart + (aEnd - aStart) * ((i + 1) / segs);
      const bo0 = pt(rx0, rz0, t0, y0), bo1 = pt(rx0, rz0, t1, y0);
      const to0 = pt(rx1, rz1, t0, y1), to1 = pt(rx1, rz1, t1, y1);
      const bi0 = pt(Math.max(1, rx0 - thick), Math.max(1, rz0 - thick), t0, y0);
      const bi1 = pt(Math.max(1, rx0 - thick), Math.max(1, rz0 - thick), t1, y0);
      const ti0 = pt(Math.max(1, rx1 - thick), Math.max(1, rz1 - thick), t0, y1);
      const ti1 = pt(Math.max(1, rx1 - thick), Math.max(1, rz1 - thick), t1, y1);
      const segLen = Math.hypot(bo1[0] - bo0[0], bo1[2] - bo0[2]);
      const uS = bayW > 0 ? segLen / (bayW * 4) : segLen / UV_METRIC;
      const [r, gr, bl] = this.rgb(hex, 0.95);
      const [ri, gi, bi] = this.rgb(hex, 0.85);
      g.pushQuad(...bo1, ...bo0, ...to0, ...to1, r, gr, bl, uS, vH);
      g.pushQuad(...bi0, ...bi1, ...ti1, ...ti0, ri, gi, bi, uS, vH);
      g.pushQuad(...to1, ...to0, ...ti0, ...ti1, r, gr, bl, segLen / UV_METRIC, thick / UV_METRIC);
      if (i === 0) g.pushQuad(...bi0, ...bo0, ...to0, ...ti0, ri, gi, bi, thick / UV_METRIC, h / UV_METRIC);
      if (i === segs - 1) g.pushQuad(...bo1, ...bi1, ...ti1, ...to1, ri, gi, bi, thick / UV_METRIC, h / UV_METRIC);
    }
  }
  // 중공 타원/원형 그릇,캔틸레버 링 (잠실,상암 스타디움, 예술의전당)
  ringShell(bucket, cx, y0, cz, rIn0, rOut0, rIn1, rOut1, h, segs, aspectZ, ry, hex) {
    const g = this.b[bucket];
    const y1 = y0 + h;
    const cs = Math.cos(ry), sn = Math.sin(ry);
    const pt = (rad, a, y) => {
      const lx = Math.cos(a) * rad, lz = Math.sin(a) * rad * aspectZ;
      return [cx + lx * cs + lz * sn, y, cz - lx * sn + lz * cs];
    };
    const [rO, gO, bO] = this.rgb(hex, 0.96);
    const [rI, gI, bI] = this.rgb(hex, 0.86);
    const [rT, gT, bT] = this.rgb(hex, 1.04);
    const vH = h / UV_METRIC;
    const uTh = Math.max(0.2, Math.abs(rOut1 - rIn1) / UV_METRIC);
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const bo0 = pt(rOut0, a0, y0), bo1 = pt(rOut0, a1, y0);
      const to0 = pt(rOut1, a0, y1), to1 = pt(rOut1, a1, y1);
      const bi0 = pt(rIn0, a0, y0), bi1 = pt(rIn0, a1, y0);
      const ti0 = pt(rIn1, a0, y1), ti1 = pt(rIn1, a1, y1);
      const uS = Math.hypot(bo1[0] - bo0[0], bo1[2] - bo0[2]) / UV_METRIC;
      g.pushQuad(...bo1, ...bo0, ...to0, ...to1, rO, gO, bO, uS, vH);
      g.pushQuad(...bi0, ...bi1, ...ti1, ...ti0, rI, gI, bI, uS, vH);
      g.pushQuad(...to1, ...to0, ...ti0, ...ti1, rT, gT, bT, uS, uTh);
      g.pushQuad(...bi1, ...bi0, ...bo0, ...bo1, rI, gI, bI, uS, uTh);
    }
  }
  // 타원 돔 + 선택적 스탠딩심 리브,큐폴라 랜턴 (국회의사당, 구 서울역, 시청 도서관, 더현대 아트리움)
  dome(bucket, cx, y0, cz, rx, ryH, rz, segs, rings, hex, opts = null) {
    const g = this.b[bucket];
    const [rC, gC, bC] = this.rgb(hex, 1.0);
    const uStep = (Math.PI * 2 * rx) / (segs * UV_METRIC);
    const vStep = (Math.PI * 0.5 * ryH) / (rings * UV_METRIC);
    // 선택적 평면 회전 opts.ry (box/frustum/ringShell과 동일 규약, ry=0이면 기존 정점과 동일)
    const rot = opts?.ry || 0, cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (ox, y, oz) => [cx + ox * cs + oz * sn, y, cz - ox * sn + oz * cs];
    for (let j = 0; j < rings; j++) {
      const phi0 = (j / rings) * (Math.PI * 0.5);
      const phi1 = ((j + 1) / rings) * (Math.PI * 0.5);
      const yA = y0 + Math.sin(phi0) * ryH, yB = y0 + Math.sin(phi1) * ryH;
      const cA = Math.cos(phi0), cB = Math.cos(phi1);
      const sh = 0.88 + 0.14 * (j / rings);
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2;
        const a1 = ((i + 1) / segs) * Math.PI * 2;
        const p00 = P(Math.cos(a0) * rx * cA, yA, Math.sin(a0) * rz * cA);
        const p10 = P(Math.cos(a1) * rx * cA, yA, Math.sin(a1) * rz * cA);
        const p11 = P(Math.cos(a1) * rx * cB, yB, Math.sin(a1) * rz * cB);
        const p01 = P(Math.cos(a0) * rx * cB, yB, Math.sin(a0) * rz * cB);
        if (j === rings - 1) {
          g.pushTri(...p10, ...p00, cx, y0 + ryH, cz, rC * sh, gC * sh, bC * sh, uStep, 0, 0, 0, uStep * 0.5, vStep);
        } else {
          g.pushQuad(...p10, ...p00, ...p01, ...p11, rC * sh, gC * sh, bC * sh, uStep * cA, vStep);
        }
      }
    }
    if (opts?.ribs > 0) {
      const ribBucket = opts.ribBucket || 'metal';
      const ribHex = opts.ribHex ?? 0x2a6156;
      const ribThick = opts.ribThick ?? Math.max(0.14, rx * 0.018);
      for (let i = 0; i < opts.ribs; i++) {
        const a = (i / opts.ribs) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        for (let j = 0; j < rings; j++) {
          const p0 = (j / rings) * (Math.PI * 0.5);
          const p1 = ((j + 1) / rings) * (Math.PI * 0.5);
          this.beam(
            ribBucket,
            ...P(ca * (rx + ribThick * 0.5) * Math.cos(p0), y0 + Math.sin(p0) * ryH, sa * (rz + ribThick * 0.5) * Math.cos(p0)),
            ...P(ca * (rx + ribThick * 0.5) * Math.cos(p1), y0 + Math.sin(p1) * ryH, sa * (rz + ribThick * 0.5) * Math.cos(p1)),
            ribThick, ribHex
          );
        }
      }
    }
    if (opts?.lantern) {
      const lr = Math.max(0.9, rx * 0.18), lh = Math.max(1.8, ryH * 0.24);
      const topY = y0 + ryH - 0.2;
      this.frustum('stone', cx, topY, cz, lr * 1.15, lr * 1.15, lr, lr, lh * 0.65, 8, 0, 0xe4ddd0);
      this.frustum('glow', cx, topY + lh * 0.12, cz, lr * 0.92, lr * 0.92, lr * 0.92, lr * 0.92, lh * 0.42, 8, 0, 0xffe4a8, 0, 0, false, false);
      this.dome(bucket, cx, topY + lh * 0.65, cz, lr * 1.05, lh * 0.55, lr * 1.05, 8, 3, opts.lanternHex ?? hex);
      this.frustum('metal', cx, topY + lh * 1.15, cz, lr * 0.14, lr * 0.14, 0.06, 0.06, lh * 0.75, 6, 0, 0xc8d2dc);
    }
  }
  // 한국 전통 곡선 팔작지붕 (현수선 처마 반전 + 단청 공포 3단 + 용마루,추녀마루 + 취두)
  koreanRoof(cx, y0, cz, w, d, h, ry, tileHex, eaveHex, ridgeHex) {
    const hw = w * 0.5, hd = d * 0.5;
    const cs = Math.cos(ry), sn = Math.sin(ry);
    const pt = (lx, y, lz) => [cx + lx * cs + lz * sn, y, cz - lx * sn + lz * cs];

    // 3단 단청 공포,서까래 띠 (녹청 평방 + 주홍 창방 + 금빛 공포 포인트)
    this.box('heritage', cx, y0 - 0.85, cz, w * 0.80, 0.34, d * 0.76, ry, 0x9c2c20);
    this.box('heritage', cx, y0 - 0.52, cz, w * 0.84, 0.38, d * 0.80, ry, eaveHex);
    this.box('heritage', cx, y0 - 0.16, cz, w * 0.88, 0.20, d * 0.84, ry, 0xc89d4c);

    const g = this.b.heritage;
    const [rt, gt, bt] = this.rgb(tileHex, 1.02);
    const [rs, gs, bs] = this.rgb(tileHex, 0.90);
    // 처마 밑면: 서까래,부연에 칠한 녹청 단청(eaveHex). 예전 0x2a1f1a(짙은 밤색)는 아래를 보는 면이라 낮에도 새까맸음
    const [ru, gu, bu] = this.rgb(eaveHex, 1.3);
    const rw = Math.max(2.2, w * 0.44);
    const rhw = rw * 0.5;
    const lift = Math.min(1.6, Math.max(0.55, h * 0.26)); // 추녀 처마 반전 곡률
    const nx = 4, ny = 4;

    // 처마-용마루 곡면 사면 샘플러 (t=0 처마 ~ t=1 용마루, s=-1..+1 좌우)
    const slopePt = (sideZ, s, t) => {
      const eaveX = s * hw;
      const ridgeX = s * rhw;
      const lx = eaveX + (ridgeX - eaveX) * t;
      const eaveZ = sideZ * hd * (0.96 + 0.04 * s * s);
      const lz = eaveZ * (1 - t);
      const cornerLift = lift * Math.pow(Math.abs(s), 2.1) * (1 - t);
      const sag = Math.pow(t, 1.55) * h; // 전통 기와 현수선 곡률
      return pt(lx, y0 + sag + cornerLift, lz);
    };

    const uTile = w / (nx * 4.5), vTile = h / (ny * 3.0);
    // 전면(+Z), 후면(-Z) 곡면 기와 사면
    for (const sideZ of [1, -1]) {
      const [cr, cg, cb] = sideZ > 0 ? [rt, gt, bt] : [rs, gs, bs];
      for (let ix = 0; ix < nx; ix++) {
        const s0 = -1 + (2 * ix) / nx, s1 = -1 + (2 * (ix + 1)) / nx;
        for (let iy = 0; iy < ny; iy++) {
          const t0 = iy / ny, t1 = (iy + 1) / ny;
          const p00 = slopePt(sideZ, s0, t0), p10 = slopePt(sideZ, s1, t0);
          const p11 = slopePt(sideZ, s1, t1), p01 = slopePt(sideZ, s0, t1);
          const sh = 0.92 + 0.10 * t1;
          if (sideZ > 0) {
            g.pushQuad(...p00, ...p10, ...p11, ...p01, cr * sh, cg * sh, cb * sh, uTile, vTile);
          } else {
            g.pushQuad(...p10, ...p00, ...p01, ...p11, cr * sh, cg * sh, cb * sh, uTile, vTile);
          }
        }
      }
    }

    // 좌(-1), 우(+1) 합각 사면 및 박공 합각벽
    for (const sideX of [-1, 1]) {
      for (let iy = 0; iy < ny; iy++) {
        const t0 = iy / ny, t1 = (iy + 1) / ny;
        const f0 = slopePt(1, sideX, t0), b0 = slopePt(-1, sideX, t0);
        const f1 = slopePt(1, sideX, t1), b1 = slopePt(-1, sideX, t1);
        const sh = 0.86 + 0.12 * t1;
        if (sideX < 0) {
          g.pushQuad(...b0, ...f0, ...f1, ...b1, rs * sh, gs * sh, bs * sh, d / 4.5, vTile);
        } else {
          g.pushQuad(...f0, ...b0, ...b1, ...f1, rs * sh, gs * sh, bs * sh, d / 4.5, vTile);
        }
      }
    }

    // 처마 밑면 (서까래 그늘)
    const e00 = slopePt(-1, -1, 0), e10 = slopePt(-1, 1, 0);
    const e11 = slopePt(1, 1, 0), e01 = slopePt(1, -1, 0);
    g.pushQuad(...e11, ...e01, ...e00, ...e10, ru, gu, bu, w / 4, d / 4);

    // 용마루 + 양단 취두 장식 + 4개 추녀마루(내림마루) 리브
    this.box('heritage', cx, y0 + h - 0.12, cz, rw + 1.0, 0.62, 0.78, ry, ridgeHex);
    const rL = pt(-rhw - 0.35, y0 + h + 0.25, 0), rR = pt(rhw + 0.35, y0 + h + 0.25, 0);
    this.box('heritage', rL[0], rL[1], rL[2], 0.85, 0.95, 0.85, ry, ridgeHex);
    this.box('heritage', rR[0], rR[1], rR[2], 0.85, 0.95, 0.85, ry, ridgeHex);
    // 추녀마루를 기와 사면과 같은 구간으로 나누어 곡면에서 뜨지 않도록 한다.
    for (const sideZ of [-1, 1]) {
      for (const sideX of [-1, 1]) {
        let prev = slopePt(sideZ, sideX, 0);
        for (let i = 1; i <= ny; i++) {
          const next = slopePt(sideZ, sideX, i / ny);
          this.beam('heritage', ...prev, ...next, 0.26, ridgeHex);
          prev = next;
        }
      }
    }
  }
  // 3D 구조 트러스,케이블,다이아그리드 빔
  beam(bucket, x0, y0, z0, x1, y1, z1, thick, hex) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return;
    const g = this.b[bucket];
    const [r, gr, bl] = this.rgb(hex, 0.96);
    const ux = dx / len, uy = dy / len, uz = dz / len;
    let ax = 0, ay = 1, az = 0;
    if (Math.abs(uy) > 0.92) { ax = 1; ay = 0; az = 0; }
    let px = uy * az - uz * ay, py = uz * ax - ux * az, pz = ux * ay - uy * ax;
    const pl = Math.hypot(px, py, pz) || 1;
    px = (px / pl) * thick; py = (py / pl) * thick; pz = (pz / pl) * thick;
    let qx = uy * pz - uz * py, qy = uz * px - ux * pz, qz = ux * py - uy * px;
    const ql = Math.hypot(qx, qy, qz) || 1;
    qx = (qx / ql) * thick; qy = (qy / ql) * thick; qz = (qz / ql) * thick;

    const a0 = [x0 + px, y0 + py, z0 + pz], a1 = [x0 + qx, y0 + qy, z0 + qz];
    const a2 = [x0 - px, y0 - py, z0 - pz], a3 = [x0 - qx, y0 - qy, z0 - qz];
    const b0 = [x1 + px, y1 + py, z1 + pz], b1 = [x1 + qx, y1 + qy, z1 + qz];
    const b2 = [x1 - px, y1 - py, z1 - pz], b3 = [x1 - qx, y1 - qy, z1 - qz];

    const uB = (thick * 2) / UV_METRIC, vB = len / UV_METRIC;
    g.pushQuad(...a0, ...a1, ...b1, ...b0, r, gr, bl, uB, vB);
    g.pushQuad(...a1, ...a2, ...b2, ...b1, r * 0.9, gr * 0.9, bl * 0.9, uB, vB);
    g.pushQuad(...a2, ...a3, ...b3, ...b2, r * 0.85, gr * 0.85, bl * 0.85, uB, vB);
    g.pushQuad(...a3, ...a0, ...b0, ...b3, r * 0.95, gr * 0.95, bl * 0.95, uB, vB);
  }
  // 파라메트릭 곡면 셸 (DDP, 서울시청 웨이브, COEX 웨이브, KTX 역 지붕)
  curvedShell(bucket, cx, y0, cz, lenX, lenZ, thick, segX, segZ, ry, hFn, hex, thickFn = null, panelled = false) {
    const g = this.b[bucket];
    const cs = Math.cos(ry), sn = Math.sin(ry);
    const pt = (lx, y, lz) => [cx + lx * cs + lz * sn, y, cz - lx * sn + lz * cs];
    const [rT, gT, bT] = this.rgb(hex, 1.03);
    const [rB, gB, bB] = this.rgb(hex, 0.78);
    const [rE, gE, bE] = this.rgb(hex, 0.91);
    const uStep = (lenX / segX) / UV_METRIC;
    const vStep = (lenZ / segZ) / UV_METRIC;
    const th = (u, v) => (thickFn ? thickFn(u, v) : thick);
    const stride = segZ + 1;
    const surfaceNormals = height => Array.from({ length: (segX + 1) * stride }, (_, i) => {
      const u = Math.floor(i / stride) / segX - 0.5, v = (i % stride) / segZ - 0.5;
      const u0 = Math.max(-0.5, u - 0.5 / segX), u1 = Math.min(0.5, u + 0.5 / segX);
      const v0 = Math.max(-0.5, v - 0.5 / segZ), v1 = Math.min(0.5, v + 0.5 / segZ);
      const dx = (height(u0, v) - height(u1, v)) / ((u1 - u0) * lenX);
      const dz = (height(u, v0) - height(u, v1)) / ((v1 - v0) * lenZ);
      return new THREE.Vector3(dx * cs + dz * sn, 1, -dx * sn + dz * cs).normalize();
    });
    const roofNormals = panelled ? surfaceNormals(hFn) : null;
    const soffitNormals = panelled ? surfaceNormals((u, v) => hFn(u, v) - th(u, v)) : null;
    const panelNormal = new THREE.Vector3(), cornerNormal = new THREE.Vector3();
    // Shared vertex normals remove the triangle seam while retaining each aluminum panel’s tilt.
    const panelNormals = (normals, corners, side) => {
      panelNormal.set(0, 0, 0);
      for (const index of corners) panelNormal.add(normals[index]);
      panelNormal.normalize();
      return corners.map(index => cornerNormal.copy(normals[index]).lerp(panelNormal, 0.45)
        .normalize().multiplyScalar(side).toArray());
    };
    // [SENTINEL-14a] 윗면 해석적 정점 법선(중앙차분) + 정점별 음영 → 삼각 패싯 대신 매끈한 알루미늄 곡면
    const eps = 1e-3;
    const nrm = (u, v) => {
      const dydx = (hFn(u + eps, v) - hFn(u - eps, v)) / (2 * eps * lenX);
      const dydz = (hFn(u, v + eps) - hFn(u, v - eps)) / (2 * eps * lenZ);
      const il = 1 / Math.hypot(dydx, 1, dydz);
      const lx = -dydx * il, lz = -dydz * il;
      return [lx * cs + lz * sn, il, -lx * sn + lz * cs];
    };
    const soffitColors = Array(4).fill([rB, gB, bB]);
    const tc = (u, v, tint = 0) => {
      const sh = 0.96 + 0.06 * Math.cos((u + v) * 3.2) + tint;
      return [rT * sh, gT * sh, bT * sh];
    };
    for (let ix = 0; ix < segX; ix++) {
      const u0 = ix / segX - 0.5, u1 = (ix + 1) / segX - 0.5;
      for (let iz = 0; iz < segZ; iz++) {
        const v0 = iz / segZ - 0.5, v1 = (iz + 1) / segZ - 0.5;
        const x0 = u0 * lenX, x1 = u1 * lenX, z0 = v0 * lenZ, z1 = v1 * lenZ;
        const y00 = y0 + hFn(u0, v0), y10 = y0 + hFn(u1, v0), y11 = y0 + hFn(u1, v1), y01 = y0 + hFn(u0, v1);
        const t00 = pt(x0, y00, z0), t10 = pt(x1, y10, z0), t11 = pt(x1, y11, z1), t01 = pt(x0, y01, z1);
        const d00 = pt(x0, y00 - th(u0, v0), z0), d10 = pt(x1, y10 - th(u1, v0), z0);
        const d11 = pt(x1, y11 - th(u1, v1), z1), d01 = pt(x0, y01 - th(u0, v1), z1);
        if (panelled) {
          const i00 = ix * stride + iz, i10 = i00 + stride;
          const tint = ((ix * 3 + iz * 5) % 7 - 3) * 0.008;
          g.pushQuadSmooth([t01, t11, t10, t00],
            panelNormals(roofNormals, [i00 + 1, i10 + 1, i10, i00], 1),
            [tc(u0, v1, tint), tc(u1, v1, tint), tc(u1, v0, tint), tc(u0, v0, tint)], uStep, vStep);
          g.pushQuadSmooth([d00, d10, d11, d01],
            panelNormals(soffitNormals, [i00, i10, i10 + 1, i00 + 1], -1), soffitColors, uStep, vStep);
        } else {
          g.pushQuadSmooth([t01, t11, t10, t00],
            [nrm(u0, v1), nrm(u1, v1), nrm(u1, v0), nrm(u0, v0)],
            [tc(u0, v1), tc(u1, v1), tc(u1, v0), tc(u0, v0)], uStep, vStep);
          g.pushQuad(...d00, ...d10, ...d11, ...d01, rB, gB, bB, uStep, vStep);
        }
        if (iz === 0) g.pushQuad(...d00, ...t00, ...t10, ...d10, rE, gE, bE, uStep, thick / UV_METRIC);
        if (iz === segZ - 1) g.pushQuad(...d11, ...t11, ...t01, ...d01, rE, gE, bE, uStep, thick / UV_METRIC);
        if (ix === 0) g.pushQuad(...d01, ...t01, ...t00, ...d00, rE, gE, bE, vStep, thick / UV_METRIC);
        if (ix === segX - 1) g.pushQuad(...d10, ...t10, ...t11, ...d11, rE, gE, bE, vStep, thick / UV_METRIC);
      }
    }
  }
  // 보행 통과형 다중 반원 홍예문 석축 (6분할 반원 아치 스팬드럴 + 천장 볼트 + 이맛돌 키스톤)
  archPortalWall(cx, y0, cz, w, h, d, ry, openings, stoneHex, darkHex) {
    const cs = Math.cos(ry), sn = Math.sin(ry), hz = d * 0.5;
    const pt = (lx, y, lz) => [cx + lx * cs + lz * sn, y, cz - lx * sn + lz * cs];
    const gs = this.b.stone, gd = this.b.dark;
    const [rS, gS, bS] = this.rgb(stoneHex, 1.0);
    const [rB, gB, bB] = this.rgb(stoneHex, 0.93);
    // 홍예 천장: 예전엔 거의 검은 darkHex(선형 0.7 %)라 낮에도 구멍처럼 새까맸음. 실제 홍예 안은 그늘진 화강석이라 석재색의 절반 밝기로(아래를 보는 면이라 조명이 더 어둡게 함)
    const [rD, gD, bD] = this.rgb(stoneHex, 0.5);
    let cursor = -w * 0.5;

    for (const op of openings) {
      if (op.x0 > cursor + 0.05) {
        const pw = op.x0 - cursor;
        const pcx = (cursor + op.x0) * 0.5;
        this.box('stone', cx + pcx * cs, y0, cz - pcx * sn, pw, h, d, ry, stoneHex);
      }
      const ow = op.x1 - op.x0;
      const ocx = (op.x0 + op.x1) * 0.5;
      const rArch = Math.min(ow * 0.5, op.h * 0.42);
      const springY = y0 + op.h - rArch;
      const crownY = y0 + op.h;
      const topY = y0 + h;

      // 아치 상부 인방 석축
      if (h > op.h + 0.15) {
        this.box('stone', cx + ocx * cs, crownY, cz - ocx * sn, ow, h - op.h, d, ry, stoneHex);
      }
      // 6분할 반원 홍예 스팬드럴 + 어두운 홍예 천장 볼트
      const segs = 6;
      for (let i = 0; i < segs; i++) {
        const a0 = Math.PI - (i / segs) * Math.PI;
        const a1 = Math.PI - ((i + 1) / segs) * Math.PI;
        const ax0 = ocx + Math.cos(a0) * (ow * 0.5), ay0 = springY + Math.sin(a0) * rArch;
        const ax1 = ocx + Math.cos(a1) * (ow * 0.5), ay1 = springY + Math.sin(a1) * rArch;
        const segU = Math.abs(ax1 - ax0) / UV_METRIC;
        // 전면(+hz) & 후면(-hz) 곡선 스팬드럴
        const f0 = pt(ax0, ay0, hz), f1 = pt(ax1, ay1, hz), ft1 = pt(ax1, crownY, hz), ft0 = pt(ax0, crownY, hz);
        const k0 = pt(ax0, ay0, -hz), k1 = pt(ax1, ay1, -hz), kt1 = pt(ax1, crownY, -hz), kt0 = pt(ax0, crownY, -hz);
        gs.pushQuad(...f0, ...f1, ...ft1, ...ft0, rS, gS, bS, segU, rArch / UV_METRIC);
        gs.pushQuad(...k1, ...k0, ...kt0, ...kt1, rB, gB, bB, segU, rArch / UV_METRIC);
        // 홍예 천장 볼트 (내부 아치 곡면)
        gd.pushQuad(...f1, ...f0, ...k0, ...k1, rD, gD, bD, segU, d / UV_METRIC);
      }
      // 중앙 이맛돌(키스톤) 돌출 강조
      this.box('stone', cx + ocx * cs, crownY - 0.35, cz - ocx * sn, 0.95, 1.15, d + 0.38, ry, 0xddd6ca);
      cursor = op.x1;
    }
    if (w * 0.5 > cursor + 0.05) {
      const pw = w * 0.5 - cursor;
      const ocx = (cursor + w * 0.5) * 0.5;
      this.box('stone', cx + ocx * cs, y0, cz - ocx * sn, pw, h, d, ry, stoneHex);
    }
  }
  // ── OSM 실측 다각형 외곽 프리미티브 (A03 고척스카이돔 등, 중심 기준 별모양 다각형) ──
  // 외곽 [[x,z],...]을 음의 부호 면적(= pushQuad 외향 법선) 순서로 정렬하고 k배 등방 스케일
  static orientPoly(P, k = 1) {
    let s = 0;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      s += a[0] * b[1] - b[0] * a[1];
    }
    const out = P.map(([x, z]) => [x * k, z * k]);
    return s > 0 ? out.reverse() : out;
  }
  // 다각형 직립 압출 (측벽 외향 + 선택적 상단 팬 캡), P는 orientPoly 결과
  polyPrism(bucket, P, y0, h, hex, capTop = true) {
    const g = this.b[bucket];
    const y1 = y0 + h, n = P.length, vH = h / UV_METRIC;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      const sh = 0.88 + 0.12 * Math.abs(Math.cos(Math.atan2(b[1] - a[1], b[0] - a[0])));
      const [r, gr, bl] = this.rgb(hex, sh);
      const uS = Math.hypot(b[0] - a[0], b[1] - a[1]) / UV_METRIC;
      g.pushQuad(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1], r, gr, bl, uS, vH);
    }
    if (capTop) {
      const [rT, gT, bT] = this.rgb(hex, 1.04);
      for (let i = 0; i < n; i++) {
        const a = P[i], b = P[(i + 1) % n];
        g.pushTri(0, y1, 0, a[0], y1, a[1], b[0], y1, b[1], rT, gT, bT,
          0, 0, a[0] / UV_METRIC, a[1] / UV_METRIC, b[0] / UV_METRIC, b[1] / UV_METRIC);
      }
    }
  }
  // 다각형 기반 비대칭 셸 돔: 처마 외곽 P → 편심 정점(ax, az)으로 수렴, y = y0 + H,(1 − s^expo)
  domeRing(P, ax, az, s, y0, H, expo = 2.2) {
    const y = y0 + H * (1 - Math.pow(s, expo));
    return P.map(([x, z]) => [ax + (x - ax) * s, y, az + (z - az) * s]);
  }
  polyDome(bucket, P, y0, H, ax, az, rings, hex, hexTop = hex, expo = 2.2) {
    const g = this.b[bucket];
    const n = P.length;
    let prev = this.domeRing(P, ax, az, 1, y0, H, expo);
    for (let k = 1; k <= rings; k++) {
      const t = k / rings;
      const cur = this.domeRing(P, ax, az, 1 - t, y0, H, expo);
      _tmpCol.setHex(hex, THREE.SRGBColorSpace);
      const c0 = [_tmpCol.r, _tmpCol.g, _tmpCol.b];
      _tmpCol.setHex(hexTop, THREE.SRGBColorSpace);
      const mix = Math.min(1, t * 1.25), sh = 0.9 + 0.12 * t;
      const r = Math.min(1, (c0[0] + (_tmpCol.r - c0[0]) * mix) * sh);
      const gr = Math.min(1, (c0[1] + (_tmpCol.g - c0[1]) * mix) * sh);
      const bl = Math.min(1, (c0[2] + (_tmpCol.b - c0[2]) * mix) * sh);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = prev[i], b = prev[j], c = cur[j], d = cur[i];
        const uS = Math.hypot(b[0] - a[0], b[2] - a[2]) / UV_METRIC;
        const vS = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / UV_METRIC;
        if (k === rings) {
          g.pushTri(...a, ...b, ...c, r, gr, bl, 0, 0, uS, 0, uS * 0.5, vS);
        } else {
          g.pushQuad(...a, ...b, ...c, ...d, r, gr, bl, uS, vS);
        }
      }
      prev = cur;
    }
  }
  run(list) {
    for (const [op, ...a] of list) this[op](...a);
  }
  buildGroup(mats, name, castShadow = true) {
    const group = new THREE.Group();
    group.name = name;
    for (const k of BUCKETS) {
      const geo = this.b[k].toGeometry();
      if (!geo) continue;
      const m = new THREE.Mesh(geo, mats[k]);
      m.castShadow = castShadow && k !== 'glow' && k !== 'dark';
      m.receiveShadow = k !== 'glow';
      group.add(m);
    }
    return group;
  }
}

// [JS-DIET-7/8] 히어로 스펙 테이블은 public/data/landmarks-meta.json `specs`로 이전 (기존 export 심볼,값 동일)
export const {
  HANYANG_GATE_SPECS, DOKRIPMUN_SPEC, GOCHEOK_SPEC, PEACE_GATE_SPEC, CGP_GATE_SPEC,
  BOTANIC_SPEC, DAEHANMUN_SPEC, SEOKJOJEON_SPEC, MYEONGDONG_SPEC, HYPERION_TOWERS,
  DREAM_FOREST_SPEC, SEOUL_FOREST_SPEC, NMK_SPEC, BOSINGAK_SPEC,
  WAR_MEMORIAL_SPEC, DONHWAMUN_SPEC, INJEONGJEON_SPEC, KSPO_DOME_SPEC, NODEUL_SPEC, DMC_MBC_SPEC, TOWER_PALACE_SPEC,
  SEONGSU_TOWERS_SPEC, EUNPYEONG_HANOK_SPEC,
} = LM.specs;

export function peaceGateBlockPts(s, inset = 0) {
  const o = PEACE_GATE_SPEC, hd = o.halfD - inset, x0 = o.passHW + inset;
  const pts = [[s * x0, -hd]];
  for (let k = 0; k <= 8; k++) {
    const lz = -hd + (2 * hd * k) / 8;
    pts.push([s * (o.tipIn + (o.halfL - o.tipIn) * (lz / o.halfD) ** 2 - inset), lz]);
  }
  pts.push([s * x0, hd]);
  return pts;
}

// ── 공원 진입 상징 조형 공용 헬퍼 ─────────────────────────────────────
// 원하는 법선 n 방향으로 정점 순서를 자동 정렬하는 사각형 (pushTri 권선 = 법선)
export function orientedQuad(g, a, b, c, d, n, r, gr, bl, u = 0, v = 0) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  if (cx * n[0] + cy * n[1] + cz * n[2] >= 0) g.pushQuad(...a, ...b, ...c, ...d, r, gr, bl, u, v);
  else g.pushQuad(...b, ...a, ...d, ...c, r, gr, bl, u, v);
}
// 불규칙 로컬 지반 격자(xs × zs, 행 = z) 쌍선형 보간
export function gridGround(xs, zs, H) {
  const seek = (arr, v) => {
    let i = 0;
    while (i < arr.length - 2 && v > arr[i + 1]) i++;
    return [i, Math.max(0, Math.min(1, (v - arr[i]) / (arr[i + 1] - arr[i])))];
  };
  return (x, z) => {
    const [i, fx] = seek(xs, x), [j, fz] = seek(zs, z);
    const a = H[j][i] + (H[j][i + 1] - H[j][i]) * fx;
    const b = H[j + 1][i] + (H[j + 1][i + 1] - H[j + 1][i]) * fx;
    return a + (b - a) * fz;
  };
}

export function pointInLocalPoly(x, z, P) {
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i], [xj, zj] = P[j];
    if ((zi > z) !== (zj > z) && x < xi + (xj - xi) * (z - zi) / (zj - zi)) inside = !inside;
  }
  return inside;
}

// 수면 테 화강석 호안 & 사전 삼각분할 수평면 (A09 석조전, 서울숲 공용)
export function poolRim(A, P, bot, top, w, hexIn = 0x8f8a80, hexTop = 0xcfc9bd, hexOut = 0xb4aea2, eps = 0.05) {
  const g = A.b.stone, [ir, ig, ib] = A.rgb(hexIn, 1.0), [tr, tg, tb] = A.rgb(hexTop, 1.0), [or, og, ob] = A.rgb(hexOut, 1.0);
  for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length];
    const ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez);
    let nx = ez / L, nz = -ex / L;
    if (pointInLocalPoly((a[0] + b[0]) / 2 + nx * eps, (a[1] + b[1]) / 2 + nz * eps, P)) { nx = -nx; nz = -nz; }
    const uS = L / UV_METRIC, a2 = [a[0] + nx * w, a[1] + nz * w], b2 = [b[0] + nx * w, b[1] + nz * w];
    orientedQuad(g, [a[0], bot, a[1]], [b[0], bot, b[1]], [b[0], top, b[1]], [a[0], top, a[1]], [-nx, 0, -nz], ir, ig, ib, uS, 0.3);
    orientedQuad(g, [a[0], top, a[1]], [b[0], top, b[1]], [b2[0], top, b2[1]], [a2[0], top, a2[1]], [0, 1, 0], tr, tg, tb, uS, 0.1);
    orientedQuad(g, [a2[0], bot, a2[1]], [b2[0], bot, b2[1]], [b2[0], top, b2[1]], [a2[0], top, a2[1]], [nx, 0, nz], or, og, ob, uS, 0.3);
  }
}
export function flatPoly(A, bucket, P, tri, y, hex, uv = null) {
  const g = A.b[bucket], [r, gr, bl] = A.rgb(hex, 1.0), T = i => P[tri.charCodeAt(i) - 48];
  for (let i = 0; i < tri.length; i += 3) {
    let a = T(i), b = T(i + 1), c = T(i + 2);
    if ((b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0) [b, c] = [c, b];
    if (uv) g.pushTri(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1], r, gr, bl, uv[0], uv[1], uv[0], uv[1], uv[0], uv[1]);
    else g.pushTri(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1], r, gr, bl, a[0] / UV_METRIC, a[1] / UV_METRIC, b[0] / UV_METRIC, b[1] / UV_METRIC, c[0] / UV_METRIC, c[1] / UV_METRIC);
  }
}

// ── 덕수궁 대한문, 석조전 (중구 정동) ───────────────────────────────────
// 공용: 로컬 프레임(ry) 박스, 직선 계단(z0에서 dir 방향으로 하강, 단마다 지반 스커트)
export function localFrame(A, ry) {
  const cs = Math.cos(ry), sn = Math.sin(ry);
  const P = (lx, lz) => [lx * cs + lz * sn, -lx * sn + lz * cs];
  const V = (lx, y, lz) => { const [x, z] = P(lx, lz); return [x, y, z]; };
  const box = (b, lx, y, lz, w, h, d, hex, bayW = 0, floorH = 0) => { const [x, z] = P(lx, lz); A.box(b, x, y, z, w, h, d, ry, hex, bayW, floorH); };
  const boxes = list => { for (const a of list) box(...a); };
  const col = (lx, y0, lz, r, h, hex = 0xa22d20) => { const [x, , z] = V(lx, 0, lz); A.frustum('heritage', x, y0, z, r, r, r * 0.9, r * 0.9, h, 10, 0, hex, 0, 0, false, false); };
  const stairs = (lx0, lx1, z0, dir, yTop, yBot, run, hex) => {
    const n = Math.max(1, Math.ceil((yTop - yBot) / 0.24)), h = (yTop - yBot) / n;
    for (let i = 0; i < n; i++) box('stone', (lx0 + lx1) / 2, yBot - 0.8, z0 + dir * (i + 0.5) * run, lx1 - lx0, yTop - (i + 1) * h - yBot + 0.8, run + 0.02, i % 2 ? hex : 0xd2ccc0);
    return n * run;
  };
  const R = pts => pts.map(([lx, lz]) => P(lx, lz)); // 로컬 다각형 → 그룹 좌표(ry 회전)
  return { P, V, box, boxes, col, stairs, R };
}

// 축정렬 수평 단면(w×d)을 유지한 채 하단 중심(bx,bz)→상단 중심(tx,tz)으로 기울어진 사선 평행육면체 (box()와 동일 감기 순서)
export function skewBox(A, bucket, bx, bz, tx, tz, y0, y1, w, d, hex, bayW = 0, floorH = 0, capTop = true) {
  const g = A.b[bucket], hx = w * 0.5, hz = d * 0.5;
  const P = (cx, cz, y, sx, sz) => [cx + sx * hx, y, cz + sz * hz];
  const p00 = P(bx, bz, y0, -1, -1), p10 = P(bx, bz, y0, 1, -1), p11 = P(bx, bz, y0, 1, 1), p01 = P(bx, bz, y0, -1, 1);
  const q00 = P(tx, tz, y1, -1, -1), q10 = P(tx, tz, y1, 1, -1), q11 = P(tx, tz, y1, 1, 1), q01 = P(tx, tz, y1, -1, 1);
  const L = Math.hypot(tx - bx, y1 - y0, tz - bz);
  const uW = bayW > 0 ? w / (bayW * 4) : w / UV_METRIC, uD = bayW > 0 ? d / (bayW * 4) : d / UV_METRIC;
  const vH = floorH > 0 ? L / (floorH * 4) : L / UV_METRIC;
  const c = s => A.rgb(hex, s);
  g.pushQuad(...p01, ...p11, ...q11, ...q01, ...c(1.0), uW, vH);
  g.pushQuad(...p10, ...p00, ...q00, ...q10, ...c(0.94), uW, vH);
  g.pushQuad(...p00, ...p01, ...q01, ...q00, ...c(0.89), uD, vH);
  g.pushQuad(...p11, ...p10, ...q10, ...q11, ...c(0.92), uD, vH);
  if (capTop) g.pushQuad(...q01, ...q11, ...q10, ...q00, ...c(1.05), w / UV_METRIC, d / UV_METRIC);
}

export function dreamForestElevatorY(el, z) {
  return el.y0 + (el.y1 - el.y0) * (z - el.z0) / (el.z1 - el.z0);
}


// [SENTINEL-08] 히어로 빌더는 랜드마크별 동적 import 청크, 근접(Near 반경 + 프리페치) 시에만 내려받는다.
// 정적 문자열 경로라 Vite/rolldown이 랜드마크마다 별도 lazy 청크를 만든다.
const loadCityHall = () => import('./hero-regions/hero-city-hall.js');
const loadJongno = () => import('./hero-regions/hero-jongno.js');
const loadNamsan = () => import('./hero-regions/hero-namsan.js');
const loadCentralHan = () => import('./hero-regions/hero-central-han.js');
const loadSoutheast = () => import('./hero-regions/hero-southeast.js');
const loadWest = () => import('./hero-regions/hero-west.js');
const loadNortheast = () => import('./hero-regions/hero-northeast.js');
const HERO_REGIONS = {
  'city-hall': loadCityHall,
  'gwanghwamun': loadCityHall,
  'seokjojeon': loadCityHall,
  'daehanmun': loadCityHall,
  'cheongwadae': loadCityHall,
  'changdeokgung-donhwamun': loadJongno,
  'changdeokgung': loadJongno,
  'bosingak': loadJongno,
  'ddp': loadJongno,
  'cgp-gate': loadJongno,
  'myeongdong-cathedral': loadNamsan,
  'namsan-tower': loadNamsan,
  'seoul-station': () => import('./hero-regions/hero-station.js'),
  'sungnyemun': loadNamsan,
  'heunginjimun': loadNamsan,
  'national-museum': loadCentralHan,
  'war-memorial': loadCentralHan,
  'nodeul-island': loadCentralHan,
  '63-building': loadCentralHan,
  'assembly': loadCentralHan,
  'parc1': loadCentralHan,
  'ifc-parc1': loadCentralHan,
  'peace-gate': loadSoutheast,
  'kspo-dome': loadSoutheast,
  'lotte-tower': loadSoutheast,
  'jamsil-stadium': loadSoutheast,
  'coex': loadSoutheast,
  'sac': loadSoutheast,
  'tower-palace': loadSoutheast,
  'sebit': loadSoutheast,
  'dmc-mbc': loadWest,
  'worldcup': loadWest,
  'dokripmun': loadCityHall,
  'eunpyeong-hanok': loadWest,
  'hyperion': loadWest,
  'gocheok-dome': loadWest,
  'botanic-greenhouse': loadWest,
  'dream-forest-tower': loadNortheast,
  'wangsimni-station': loadNortheast,
  'seoul-forest': loadNortheast,
  'seongsu-towers': loadNortheast,
};

// 원거리(2.4km~24km) 서울 스카이라인 전용 1-Draw-Call 경량 실루엣 빌더
const FAR_OP = { f: 'frustum', b: 'box', r: 'ringShell' };
function buildFarSilhouette(id, mat) {
  const A = new LandmarkAssembler();
  const shapes = LM.farShapes[id];
  if (shapes) {
    for (const [op, ...args] of shapes) A[FAR_OP[op]]('glass', ...args);
  } else if (id === 'hyperion') {
    for (const [cx, cz, w, d, h, dy, ry] of HYPERION_TOWERS) A.box('glass', cx, dy - 5, cz, w, h + 5, d, ry, 0x9db2c6);
  } else if (id === 'gocheok-dome') {
    const o = GOCHEOK_SPEC;
    const R = LandmarkAssembler.orientPoly(GOCHEOK_DOME_OUTLINE, o.wallK);
    A.polyPrism('glass', R, o.skirt, o.eaveY - o.skirt, 0xc6ccd3, false);
    A.polyDome('glass', R, o.eaveY, o.top - o.eaveY, o.apex[0], o.apex[1], 5, 0xc3cbd4, 0xeef2f6, o.expo);
  } else if (id === 'dream-forest-tower') {
    // 사선 코어 + 2단 캔틸레버 매스 + 경사 엘리베이터 샤프트만 (1 call)
    const o = DREAM_FOREST_SPEC, co = o.core, el = o.elev, dk = o.deck2;
    skewBox(A, 'glass', 0, 0, 0, co.leanZ, co.y0, co.y1, co.w, co.d, 0xc9c6bf);
    for (const d of [o.deck1, dk]) {
      A.box('glass', 0, d.y0 - 0.8, (d.z0 + d.z1) * 0.5, d.w, d.y1 - d.y0 + 0.8, d.z1 - d.z0, d.ry, 0xb7cfdf, 0, 0, true);
    }
    skewBox(A, 'glass', el.x, el.z0, el.x, el.z1, el.y0, el.y1, el.w, el.d, 0xc3d8e6);
    A.box('glass', 0, dk.y1, (dk.z0 + dk.z1) * 0.5, dk.w, o.roofTop - dk.y1, dk.z1 - dk.z0, dk.ry, 0xe4e7ea);
    A.frustum('glass', 0, o.roofTop, co.leanZ, 0.3, 0.3, 0.1, 0.1, o.mastTop - o.roofTop, 4, 0, 0xd8dde2);
  } else if (id === 'national-museum') {
    const o = NMK_SPEC, { box } = localFrame(A, o.ry);
    for (const w of [o.east, o.west]) box('glass', (w.x0 + w.x1) * 0.5, o.skirt, (w.z0 + w.z1) * 0.5, w.x1 - w.x0, w.h - o.skirt, w.z1 - w.z0, 0xd4cec2);
    box('glass', -30, 30.0, 6, 76, 5.2, 62, 0xdcd6ca);
  } else if (id === 'kspo-dome') {
    const o = KSPO_DOME_SPEC;
    A.frustum('glass', 0, o.skirt, 0, o.drumR, o.drumR, o.eaveR, o.eaveR, o.eaveY - o.skirt, 16, 0, 0xd4d0c8, 0, 0, false);
    A.dome('glass', 0, o.eaveY, 0, o.eaveR, o.topY - o.eaveY, o.eaveR, 16, 4, 0xf2f6fa);
  } else {
    return null;
  }
  const geo = A.b.glass.toGeometry();
  if (!geo) return null;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

// ── 동적 충돌 폴리곤 생성 (광화문 3홍예문 보행 통과 포함) ────────────────
function makeRectFootprint(cx, cz, hw, hd, top) {
  const pts = new Float32Array([
    cx - hw, cz - hd,
    cx + hw, cz - hd,
    cx + hw, cz + hd,
    cx - hw, cz + hd,
  ]);
  return { pts, x0: cx - hw, z0: cz - hd, x1: cx + hw, z1: cz + hd, top, _landmark: true };
}

// 로컬 직사각형(lx0..lx1, lz0..lz1)을 ry 회전 후 세계 AABB 충돌 박스로 변환 (ry = k,π/2이면 정확)
function rotRectFootprint(x, z, lx0, lx1, lz0, lz1, ry, top) {
  const cs = Math.cos(ry), sn = Math.sin(ry);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [lx, lz] of [[lx0, lz0], [lx1, lz0], [lx1, lz1], [lx0, lz1]]) {
    const wx = lx * cs + lz * sn, wz = -lx * sn + lz * cs;
    if (wx < x0) x0 = wx; if (wx > x1) x1 = wx;
    if (wz < z0) z0 = wz; if (wz > z1) z1 = wz;
  }
  return makeRectFootprint(x + (x0 + x1) * 0.5, z + (z0 + z1) * 0.5, (x1 - x0) * 0.5, (z1 - z0) * 0.5, top);
}

// 임의 ry 회전 사각형 → 정확한 폴리곤 pts + 세계 AABB (A02 독립문 39.6° 사선 배치용)
function rotPolyFootprint(x, z, lx0, lx1, lz0, lz1, ry, top) {
  const cs = Math.cos(ry), sn = Math.sin(ry);
  const pts = new Float32Array(8);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  [[lx0, lz0], [lx1, lz0], [lx1, lz1], [lx0, lz1]].forEach(([lx, lz], j) => {
    const wx = pts[j * 2] = x + lx * cs + lz * sn;
    const wz = pts[j * 2 + 1] = z - lx * sn + lz * cs;
    if (wx < x0) x0 = wx; if (wx > x1) x1 = wx;
    if (wz < z0) z0 = wz; if (wz > z1) z1 = wz;
  });
  return { pts, x0, x1, z0, z1, top, _landmark: true };
}

// 임의 ry 회전 로컬 다각형 [[lx,lz],...] → 세계 폴리곤 pts + AABB (A04 세계평화의문 오목 날개 끝 본체)
function localPolyFootprint(x, z, local, ry, top) {
  const cs = Math.cos(ry), sn = Math.sin(ry);
  const pts = new Float32Array(local.length * 2);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  local.forEach(([lx, lz], j) => {
    const wx = pts[j * 2] = x + lx * cs + lz * sn;
    const wz = pts[j * 2 + 1] = z - lx * sn + lz * cs;
    if (wx < x0) x0 = wx; if (wx > x1) x1 = wx;
    if (wz < z0) z0 = wz; if (wz > z1) z1 = wz;
  });
  return { pts, x0, x1, z0, z1, top, _landmark: true };
}

// 숭례문,흥인지문: 홍예문 통로(-passW/2..+passW/2)를 비우고 좌우 육축,성곽 날개,옹성 호만 충돌 처리
function buildHanyangGateFootprints(x, z, gy, o) {
  const ry = o.ry, hw = o.baseW * 0.5, hd = o.baseD * 0.5, hp = o.passW * 0.5;
  const top = gy + o.baseTop;
  const out = [
    rotRectFootprint(x, z, -hw, -hp, -hd, hd, ry, gy + o.roof2.y + o.roof2.h),
    rotRectFootprint(x, z, hp, hw, -hd, hd, ry, gy + o.roof2.y + o.roof2.h),
  ];
  for (const wg of o.wings) {
    const a = wg.dir * (hw - 0.2), b = wg.dir * (hw + wg.len - 0.2);
    out.push(rotRectFootprint(x, z, Math.min(a, b), Math.max(a, b), -3.8, 2.2, ry, top - 0.4));
  }
  if (o.ongseong) {
    const og = o.ongseong;
    const cs = Math.cos(ry), sn = Math.sin(ry);
    for (let i = 0; i < og.segs; i++) {
      const a = og.a0 + (og.a1 - og.a0) * (i / og.segs);
      const b = og.a0 + (og.a1 - og.a0) * ((i + 1) / og.segs);
      const pts = new Float32Array(8);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [j, angle, radius] of [
        [0, a, og.r], [1, b, og.r], [2, b, og.r - 0.25 - og.thick], [3, a, og.r - 0.25 - og.thick],
      ]) {
        const lx = Math.cos(angle) * radius, lz = hd + Math.sin(angle) * radius;
        const wx = pts[j * 2] = x + lx * cs + lz * sn;
        const wz = pts[j * 2 + 1] = z - lx * sn + lz * cs;
        x0 = Math.min(x0, wx); x1 = Math.max(x1, wx);
        z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
      }
      out.push({ pts, x0, x1, z0, z1, top: gy + og.h + 0.75, _landmark: true });
    }
  }
  return out;
}

let gltfLoaderP = null;
// 공유 텍스처(scripts/palaces/share-textures.mjs, 이미지 uri tex/*): 첫 GLB에서 한 번 읽고 모든 GLB가 같은 Source(GPU 텍스처 1장)를 쓴다
const shareTex = {};
// meshopt 압축 GLB(EXT_meshopt_compression, scripts/compress-heroes.mjs): 해독기(public/lib, meshoptimizer MIT, 번들 밖)는 WASM이라 빠르고 Pages gzip 위에서 전송량이 35~70% 준다
// 한옥 마을 GLB 집마다 런타임 지형에 앉힘(public/props/landmark-ground.js, 번들 밖, gpu-a shots-1213-i 1 하회 뜬 집)
const FIT_ID = /^palace-kr-hanok-/;
let groundFitP = null, groundFitErr = '';
// 받기 실패는 기억하지 않음(다음 시도 때 다시 받음), 까닭은 groundFitErr(항목 e.fitErr로 보임)
const groundFit = () => (groundFitP ||= Promise.resolve().then(() => import(/* @vite-ignore */ new URL('props/landmark-ground.js', document.baseURI).href)).then(m => m.make(THREE)).catch(err => { groundFitErr = String(err?.message || err); return (groundFitP = null); }));
const getGltfLoader = () => (gltfLoaderP ||= Promise.all([import('three/addons/loaders/GLTFLoader.js'), import(/* @vite-ignore */ new URL('lib/meshopt_decoder.js', document.baseURI).href)]).then(([{ GLTFLoader }, { MeshoptDecoder }]) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).register(p => ({
  name: 'shareTex',
  loadTexture(i) {
    const t = p.json.textures[i], u = p.json.images[t.source].uri;
    if (!/^tex\//.test(u || '')) return null;
    return (shareTex[u] ||= p.loadTextureImage(i, t.source, p.textureLoader).then(x => x || Promise.reject(delete shareTex[u])));
  },
}))));
function disposeGlb(obj) {
  const res = new Set();
  obj.traverse(o => {
    o.geometry?.dispose?.();
    for (const m of o.material ? [].concat(o.material) : []) {
      if (!m || res.has(m)) continue;
      res.add(m);
      for (const v of Object.values(m)) if (v?.isTexture) res.add(v);
    }
  });
  for (const r of res) r.dispose();
}

function buildLandmarkFootprints(lm, gy) {
  const { id, x, z, h } = lm;
  if (lm.coll) {
    const ry = lm.ry || 0;
    return lm.coll.map(c => Array.isArray(c)
      ? rotPolyFootprint(x, z, c[0], c[1], c[2], c[3], c[5] ?? ry, gy + (c[4] ?? h))
      : localPolyFootprint(x, z, c.pts, c.ry ?? ry, gy + (c.h ?? h)));
  }
  if (HANYANG_GATE_SPECS[id]) return buildHanyangGateFootprints(x, z, gy, HANYANG_GATE_SPECS[id]);
  if (id === 'dokripmun') {
    // 홍예문 통로(-passW/2..+passW/2)를 비우고 좌우 육축 + 영은문 주초만 충돌 처리
    // ry=0.691(비직교)이므로 AABB가 아닌 회전 사각 폴리곤(pts)으로 통로를 정확히 개방
    const o = DOKRIPMUN_SPEC, hw = o.W * 0.5 + 0.2, hd = o.D * 0.5 + 0.2, hp = o.passW * 0.5;
    const out = [
      rotPolyFootprint(x, z, -hw, -hp, -hd, hd, o.ry, gy + h),
      rotPolyFootprint(x, z, hp, hw, -hd, hd, o.ry, gy + h),
    ];
    const pr = o.pillarR + 0.25;
    for (const p of o.pillars) out.push(rotPolyFootprint(x, z, p.lx - pr, p.lx + pr, p.lz - pr, p.lz + pr, o.ry, gy + o.pillarH + 0.15));
    return out;
  }
  if (id === 'peace-gate') {
    // 중앙 통로(|lx| < passHW − 0.35)와 양면 진입 홈을 비우고 오목 끝단 본체 2동 + 성화대 기단만 충돌 처리
    const o = PEACE_GATE_SPEC, f = o.flame;
    return [
      localPolyFootprint(x, z, peaceGateBlockPts(-1, -0.35), o.ry, gy + o.bodyTop + 0.65),
      localPolyFootprint(x, z, peaceGateBlockPts(1, -0.35), o.ry, gy + o.bodyTop + 0.65),
      rotPolyFootprint(x, z, -3.1, 3.1, f.lz - 3.1, f.lz + 3.1, o.ry, gy + f.y0 + 7.5),
    ];
  }
  if (id === 'national-museum') {
    // 중앙 열린마당(lx=-64..+4) 통경축을 완전 개방해 보행 통과 허용, 동관/서관 본체 및 청자정 기단만 충돌 처리
    const o = NMK_SPEC, p = o.pav;
    return [
      rotPolyFootprint(x, z, o.east.x0, o.east.x1, o.east.z0, o.east.z1, o.ry, gy + o.east.h),
      rotPolyFootprint(x, z, o.west.x0, o.west.x1, o.west.z0, o.west.z1, o.ry, gy + o.west.h),
      makeRectFootprint(x + p.wx, z + p.wz, p.r, p.r, gy + 9.8),
    ];
  }
  if (id === 'bosingak') {
    // 화강석 기단 회전 폴리곤 충돌 (전면 계단 앞 광장은 보행 개방)
    const o = BOSINGAK_SPEC, hw = o.baseW * 0.5 + 0.25, hd = o.baseD * 0.5 + 0.25;
    return [rotPolyFootprint(x, z, -hw, hw, -hd, hd, o.ry, gy + h)];
  }
  if (id === 'war-memorial') {
    // 평화의 광장을 완전 보행 개방하고 본관,북측 별관,좌우 회랑 날개,6.25 조형탑 기단만 충돌 처리
    const o = WAR_MEMORIAL_SPEC;
    return [
      rotPolyFootprint(x, z, -76, 76, -90, 2, o.ry, gy + h),
      rotPolyFootprint(x, z, -18, 18, -123, -90, o.ry, gy + 24),
      rotPolyFootprint(x, z, -73, -62, -2, 101, o.ry, gy + 12),
      rotPolyFootprint(x, z, 62, 73, -2, 101, o.ry, gy + 12),
      rotPolyFootprint(x, z, -7.5, 7.5, 76.5, 91.5, o.ry, gy + 19),
    ];
  }
  if (id === 'changdeokgung-donhwamun') {
    // -1: 돈화문 중앙 3칸 통로(lx=-6.4..+6.4) 보행 통과 개방, 좌우 외곽 기단 및 내부 원기둥만 분할 충돌
    const o = DONHWAMUN_SPEC;
    const out = [
      rotPolyFootprint(x, z, -12.8, -6.4, -6.2, 6.2, o.ry, gy + h),
      rotPolyFootprint(x, z, 6.4, 12.8, -6.2, 6.2, o.ry, gy + h),
    ];
    for (const lx of [-2.2, 2.2]) for (const lz of o.c1z) out.push(rotPolyFootprint(x, z, lx - 0.36, lx + 0.36, lz - 0.36, lz + 0.36, o.ry, gy + 5.2));
    return out;
  }
  if (id === 'changdeokgung') {
    // -2: 인정전 2단 월대 회전 폴리곤 충돌 (남측 조정,품계석 어도는 보행 개방)
    const o = INJEONGJEON_SPEC;
    return [rotPolyFootprint(x, z, -17.0, 17.0, -14.0, 14.0, o.ry, gy + h)];
  }
  if (id === 'kspo-dome') {
    // 원형 아레나 본체(r = 63.5m) 32각 폴리곤 충돌, 외곽 진입 계단,올림픽공원 광장은 보행 개방
    const o = KSPO_DOME_SPEC, r = o.drumR + 0.5, pts = new Float32Array(o.segs * 2);
    for (let i = 0; i < o.segs; i++) {
      const a = (i / o.segs) * Math.PI * 2;
      pts[i * 2] = x + Math.cos(a) * r;
      pts[i * 2 + 1] = z + Math.sin(a) * r;
    }
    return [{ pts, x0: x - r, x1: x + r, z0: z - r, z1: z + r, top: gy + o.topY, _landmark: true }];
  }
  if (id === 'nodeul-island') {
    // 중앙 통경광장,남측 노들마당,북측 한강 보드워크 완전 개방, 동측 라이브하우스,서측 노들서가 본체만 충돌 처리
    const o = NODEUL_SPEC;
    return [
      rotPolyFootprint(x, z, o.east.x0, o.east.x1, o.east.z0, o.east.z1, o.ry, gy + o.east.h),
      rotPolyFootprint(x, z, o.west.x0, o.west.x1, o.west.z0, o.west.z1, o.ry, gy + o.west.h),
    ];
  }
  if (id === 'dmc-mbc') {
    const o = DMC_MBC_SPEC;
    return [
      ...o.towers.map(([cx, cz, w, d, , h2]) => rotPolyFootprint(x, z, cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, o.ry, gy + h2)),
      rotPolyFootprint(x, z, -18.5, 16.5, -10, 14, o.ry, gy + 25),
    ];
  }
  if (id === 'tower-palace') {
    const o = TOWER_PALACE_SPEC;
    return [0, 1, 2].map(k => rotPolyFootprint(x, z, 0, 38, -8.8, 8.8, -(o.a0 + (k * Math.PI * 2) / 3), gy + h));
  }
  if (id === 'seongsu-towers') {
    // 갤러리아포레,아크로 주거,디타워,아트센터 본체만 충돌 처리 (서울숲2길 차도 및 중앙 아크로 광장은 보행 개방)
    const o = SEONGSU_TOWERS_SPEC, a = o.art, cs = Math.cos(o.ry), sn = Math.sin(o.ry);
    const ax = x + a.lx * cs + a.lz * sn, az = z - a.lx * sn + a.lz * cs;
    return [
      rotPolyFootprint(x, z, -225.5, -81.5, -105.1, -47.1, o.ry, gy + 170),
      rotPolyFootprint(x, z, -32, 26, 10, 86, o.ry, gy + 199),
      rotPolyFootprint(x, z, -35, 15, -65, -17, o.ry, gy + 152),
      rotPolyFootprint(ax, az, -18, 18, -10, 10, a.ry, gy + 18),
    ];
  }
  if (id === 'eunpyeong-hanok') {
    // 진관사 일주문 중앙 통로(lx = cx-2.0..cx+2.0) 보행 통과 개방, 좌우 기둥/담장 + 한옥 미술관 본관 + 동측 별채만 분할 충돌
    const o = EUNPYEONG_HANOK_SPEC, cx = o.cx;
    return [
      rotPolyFootprint(x, z, cx - 8.0, cx + 8.0, o.mz - 5.5, o.mz + 5.5, o.ry, gy + h),
      rotPolyFootprint(x, z, cx + 4.0, cx + 9.4, 2.4, 8.6, o.ry, gy + 7.2),
      rotPolyFootprint(x, z, cx - 9.8, cx - 2.0, o.gz - 0.9, o.gz + 0.9, o.ry, gy + 7.0),
      rotPolyFootprint(x, z, cx + 2.0, cx + 9.8, o.gz - 0.9, o.gz + 0.9, o.ry, gy + 7.0),
    ];
  }
  if (id === 'daehanmun') {
    // 3칸 판문 통로를 열어 두고 원기둥 12본만 충돌 처리 (기단,계단은 보행)
    const o = DAEHANMUN_SPEC, out = [];
    for (const lx of o.colX) for (const lz of o.colZ) out.push(rotPolyFootprint(x, z, lx - 0.38, lx + 0.38, lz - 0.38, lz + 0.38, o.ry, gy + o.D + o.colH));
    return out;
  }
  if (id === 'myeongdong-cathedral') {
    const o = MYEONGDONG_SPEC, r = ([x0, x1, z0, z1], h) => rotPolyFootprint(x, z, x0 - 0.5, x1 + 0.5, z0 - 0.5, z1 + 0.5, o.ry, gy + h);
    return [r(o.nave, 23), r(o.tran, 23), r(o.choir, 23), r(o.tower, 47)];
  }
  if (id === 'seokjojeon') {
    // 석조전 본체(베란다 열주선 포함),측면/정면 포티코,서관(OSM 기반 41점 다각형),서단 통로 (정면 계단,분수 정원은 보행)
    const o = SEOKJOJEON_SPEC, t = gy + 17.5, r = ([x0, x1, z0, z1], top) => rotPolyFootprint(x, z, x0, x1, z0, z1, o.ry, top);
    return [r(o.ver, t), r(o.porS, t), r(o.porW, t), r(o.porE, t), r(o.corr, gy + 4.5), localPolyFootprint(x, z, o.mus, o.ry, gy + o.musTop)];
  }
  if (id === 'cgp-gate') {
    // 중앙 아치 통로(받침대 사이 ±10.6m)를 비우고 아치 받침대,매표 키오스크,양단 화단만 회전 폴리곤 충돌 처리
    const o = CGP_GATE_SPEC, pd = o.pedestal, kk = o.kiosk, pl = o.planter, out = [];
    for (const s of [-1, 1]) {
      const fx = s * o.footX, kx = s * kk.x;
      out.push(rotPolyFootprint(x, z, fx - pd.w / 2, fx + pd.w / 2, -pd.d / 2, pd.d / 2, o.ry, gy + pd.top + 0.22));
      out.push(rotPolyFootprint(x, z, kx - kk.w / 2 - 0.1, kx + kk.w / 2 + 0.1, kk.z - kk.d / 2 - 0.1, kk.z + kk.d / 2 + 0.1, o.ry, gy + kk.h + 0.6));
      out.push(rotPolyFootprint(x, z, Math.min(s * pl.x0, s * pl.x1), Math.max(s * pl.x0, s * pl.x1), -pl.d / 2, pl.d / 2, o.ry, gy + pl.h + 0.6));
    }
    return out;
  }
  if (id === 'dream-forest-tower') {
    // 사선 코어 기단부 로비, 경사 엘리베이터 하부 승강장, 교각 3기만 충돌 (기단 광장 0.3m 단차는 보행)
    const o = DREAM_FOREST_SPEC, co = o.core, el = o.elev, lb = o.lobby;
    const out = [
      makeRectFootprint(x, z, co.w * 0.5 + 0.8, co.d * 0.5, gy + co.y1),
      makeRectFootprint(x + lb.x, z + (lb.z0 + lb.z1) * 0.5, lb.w * 0.5, (lb.z1 - lb.z0) * 0.5, gy + el.y0 + lb.h + 0.35),
    ];
    for (const pz of o.piers) out.push(makeRectFootprint(x + el.x, z + pz, 0.45, 0.45, gy + dreamForestElevatorY(el, pz) - 1.1));
    return out;
  }
  // 서울숲 보행교,호안은 보행 데크/지형 추종이라 충돌 없음 (기본 28m 박스 차단 방지)
  if (id === 'seoul-forest') return [];
  if (id === 'botanic-greenhouse') {
    // 원형 기단(R0 + 1.4m) 48각 폴리곤 충돌, 외곽 광장,호수원 보행로는 그대로 개방
    const o = BOTANIC_SPEC, r = o.R0 + 1.4, pts = new Float32Array(o.segs * 2);
    for (let i = 0; i < o.segs; i++) {
      const a = (i / o.segs) * Math.PI * 2;
      pts[i * 2] = x + Math.cos(a) * r;
      pts[i * 2 + 1] = z + Math.sin(a) * r;
    }
    return [{ pts, x0: x - r, x1: x + r, z0: z - r, z1: z + r, top: gy + o.rimY, _landmark: true }];
  }
  if (id === 'gocheok-dome') {
    // OSM 외곽 34점 폴리곤(기단 k=1.03) 그대로 충돌 처리 (타원 AABB 대비 외곽 광장 보행 공간 보존)
    const R = LandmarkAssembler.orientPoly(GOCHEOK_DOME_OUTLINE, GOCHEOK_DOME_PLINTH_SCALE);
    const pts = new Float32Array(R.length * 2);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    R.forEach(([lx, lz], j) => {
      const wx = pts[j * 2] = x + lx, wz = pts[j * 2 + 1] = z + lz;
      if (wx < x0) x0 = wx; if (wx > x1) x1 = wx;
      if (wz < z0) z0 = wz; if (wz > z1) z1 = wz;
    });
    return [{ pts, x0, x1, z0, z1, top: gy + h, _landmark: true }];
  }
  if (id === 'hyperion') return HYPERION_TOWERS.map(([cx, cz, w, d, h, dy, ry]) => rotRectFootprint(x + cx, z + cz, -w / 2 - 2.5, w / 2 + 2.5, -d / 2 - 2.5, d / 2 + 2.5, ry, gy + dy + h));
  const rects = LM.fpRects[id];
  if (rects) return rects.map(([dx, dz, hw, hd, dh]) => makeRectFootprint(x + dx, z + dz, hw, hd, gy + (dh ?? h)));
  const [hw, hd] = LM.radMap[id] || [28, 28];
  return [makeRectFootprint(x, z, hw, hd, gy + h)];
}

export function createLandmarkManager({
  scene,
  origin = SEOUL_ORIGIN,
  heightAt,
  hasTerrainAt = null,
  coll = null,
  // 저사양(모바일)에서는 상세 메시 반경을 줄여 draw call과 메모리를 아낀다. 밖은 원거리 실루엣(배치 1개)
  nearScale = null,
  zeroHitch = null,
  pbrSource = null,
  onToast = null,
} = {}) {
  const curOrigin = origin || SEOUL_ORIGIN;
  const toX = lon => (lon - curOrigin.lon) * curOrigin.kx;
  const toZ = lat => -(lat - curOrigin.lat) * curOrigin.kz;

  const glassTex = createGlassFacadeTextures();
  const mats = createSharedMaterials(glassTex);
  // Restore the authored LED and floodlight colors in the existing shared glow pass.
  const nightGlowTint = { value: 0 };
  mats.glow.onBeforeCompile = shader => {
    shader.uniforms.uNightGlowTint = nightGlowTint;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNightGlowTint;')
      .replace('#include <emissivemap_fragment>', LM.ashlar.glowFrag);
  };
  const farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 });
  const allMats = [...Object.values(mats), farMat];

  // Poly Haven CC0 PBR 노멀/거칠기 아틀라스 공유 바인딩 (추가 VRAM 0, 추가 Draw Call 0, 무누수 분리)
  const borrowedBindings = new Set();
  const bindSharedPbr = (mat, slot, tex) => {
    if (!tex) return;
    mat[slot] = tex;
    mat.needsUpdate = true;
    const detach = () => {
      tex.removeEventListener('dispose', detach);
      borrowedBindings.delete(detach);
      if (mat[slot] === tex) {
        mat[slot] = null;
        mat.needsUpdate = true;
      }
    };
    borrowedBindings.add(detach);
    tex.addEventListener('dispose', detach);
  };
  const srcMats = pbrSource?.mats;
  if (srcMats) {
    for (const [k, sk] of [['stone', 'wall'], ['heritage', 'shop'], ['accent', 'wall'], ['glass', 'glass'], ['metal', 'glass']]) {
      bindSharedPbr(mats[k], 'normalMap', srcMats[sk]?.normalMap);
      bindSharedPbr(mats[k], 'roughnessMap', srcMats[sk]?.roughnessMap);
    }
  }

  const root = new THREE.Group();
  root.name = 'seoul-hero-landmarks';
  scene.add(root);

  // 같은 지오메트리 버킷을 쓰고, 청기와와 역광 누각에만 별도 채움색을 적용한다.
  const blueRoofMaterial = mats.heritage.clone();
  blueRoofMaterial.emissive.setHex(0x193d78);
  const gateTimberMaterial = mats.heritage.clone();
  for (const mat of [blueRoofMaterial, gateTimberMaterial]) {
    for (const slot of ['normalMap', 'roughnessMap']) bindSharedPbr(mat, slot, mat[slot]);
  }
  gateTimberMaterial.emissive.setHex(0xffffff);
  gateTimberMaterial.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', LM.ashlar.gateTimberFrag);
  };
  allMats.push(blueRoofMaterial, gateTimberMaterial);
  const heritageById = {
    cheongwadae: blueRoofMaterial,
    gwanghwamun: gateTimberMaterial,
    'myeongdong-cathedral': gateTimberMaterial,
  };

  // Zero-GC 프러스텀 컬링 스크래치
  const _projMat = new THREE.Matrix4();
  const _frustum = new THREE.Frustum();
  const _sphere = new THREE.Sphere();

  const entries = [];
  const footprints = [];

  for (const meta of SEOUL_TOP15_META) {
    const loadRegion = HERO_REGIONS[meta.id];
    if (!loadRegion && !meta.glb) continue;
    const x = toX(meta.lon);
    const z = toZ(meta.lat);
    const demY = LANDMARK_DEM_Y[meta.id] ?? 24;
    const yOff = meta.yOff || 0;

    // Near 메시는 근접 시 loadNear()가 채운다 (그룹,좌표,충돌 풋프린트는 즉시 확정)
    const nearGroup = new THREE.Group();
    nearGroup.name = `lm-near-${meta.id}`;
    nearGroup.position.set(x, demY + yOff, z);
    nearGroup.visible = false;
    root.add(nearGroup);

    const farMesh = meta.far ? buildFarSilhouette(meta.id, farMat) : null;
    if (farMesh) {
      farMesh.name = `lm-far-${meta.id}`;
      farMesh.position.set(x, demY + yOff, z);
      farMesh.visible = false; // 장면 밖 상태 프록시(visible*position), 그리기는 아래 farBatch
    }

    const entry = {
      ...meta,
      x,
      z,
      demY,
      y: demY,
      demSynced: !!meta.water,
      nearRadius: meta.near ?? 2300,
      pre: meta.pre ?? 700, ev: meta.ev ?? 1500, // 거리 소품 히어로는 짧게 미리 받고 빨리 비운다 (메모리, 로드 몰림 완화)
      farRadius: 24000,
      boundR: Math.max(meta.r, meta.h * 0.55) + 30,
      nearGroup,
      farMesh,
      heritageMaterial: heritageById[meta.id] ?? mats.heritage,
      loadRegion,
      nearLoaded: false,
      nearFetched: false, // 한 번이라도 빌더를 받아 조립했는지 (LRU 해제 후에도 유지, 지연 로딩 검증용)
      nearPromise: null,
      nearGen: 0,         // 해제 세대: 해제 전 시작된 지연 조립 결과가 늦게 도착해도 다시 붙지 않게 한다
      evictions: 0,
    };
    entries.push(entry);

    // 배포본은 큰 충돌 외곽(coll, JSON 1500자+)을 data/lm-coll/<id>.json으로 빼 두고 collF = 1을 단다(scripts/pack-chunks-v2.mjs): 가까워지면 loadColl이 받아 만든다
    // [BLDG-D 1213-m 1b] 7d8762e2d에서 이 받기가 빠져 배포본 하회 1,2,4,5 등은 coll 없이 기본 28 m 상자 충돌 + 지형 맞춤 안 됨이었음. 받기 전에는 충돌 없음(기본 상자 안 만듦)
    entry.footprints = meta.collF ? [] : buildLandmarkFootprints(entry, demY);
    footprints.push(...entry.footprints);
  }

  if (coll && footprints.length) {
    coll.addExtra(footprints);
  }

  // 원거리 실루엣(전부 farMat,비인덱스,같은 속성)을 멀티 드로우 메시 1개로: DC 17~21 → 1(보이는 실루엣 0이면 0).
  // 렌더러 isBatchedMesh 경로, 실루엣 i의 행렬 = 이동(farMesh.position), 그리기 목록 = update()가 정한 farMesh.visible(기존 거리,절두체 규칙 그대로).
  const fars = entries.filter(e => e.farMesh);
  let farBatch = null;
  if (fars.length) {
    const n = fars.length, G = new THREE.BufferGeometry(), S = [], C = [];
    let nv = 0;
    for (const e of fars) { const c = e.farMesh.geometry.attributes.position.count; S.push(nv); C.push(c); nv += c; }
    for (const k of ['position', 'normal', 'uv', 'color']) {
      const sz = fars[0].farMesh.geometry.attributes[k].itemSize, A = new Float32Array(nv * sz);
      fars.forEach((e, i) => A.set(e.farMesh.geometry.attributes[k].array, S[i] * sz));
      G.setAttribute(k, new THREE.BufferAttribute(A, sz));
    }
    for (const e of fars) e.farMesh.geometry.dispose();
    const mT = tex(n, 4), idT = tex(n, 1, 1), MD = mT.image.data, ids = idT.image.data;
    // tex()는 모든 원소를 1로 채운다. 이동 이외의 열은 최초 한 번 단위 행렬로 고정한다.
    MD.fill(0);
    for (let o = 0; o < n * 16; o += 16) MD[o] = MD[o + 5] = MD[o + 10] = MD[o + 15] = 1;
    const fb = farBatch = new THREE.Mesh(G, farMat);
    root.add(Object.assign(fb, {
      name: 'lm-far-batch', isBatchedMesh: true, frustumCulled: false, raycast() {},
      _matricesTexture: mT, _indirectTexture: idT, _colorsTexture: null, _multiDrawStarts: new Int32Array(n), _multiDrawCounts: new Int32Array(n), _multiDrawCount: 0,
      onBeforeRender() {
        let k = 0;
        // 매 프레임 배열을 만들지 않고 이동 성분만 쓴다(회전,크기 칸은 처음 한 번 단위 행렬로 채움)
        for (let i = 0; i < fars.length; i++) {
          const f = fars[i].farMesh, p = f.position, o = i * 16;
          MD[o + 12] = p.x; MD[o + 13] = p.y; MD[o + 14] = p.z;
          if (f.visible) { fb._multiDrawStarts[k] = S[i]; fb._multiDrawCounts[k] = C[i]; ids[k++] = i; }
        }
        fb._multiDrawCount = k; mT.needsUpdate = idT.needsUpdate = true;
      },
    }));
  }

  // 부팅/지연 로드 시 반투명 Cutaway 셰이더 변형 사전 예열 (런타임 토글 히치 0)
  if (zeroHitch?.prewarmShaders) {
    zeroHitch.prewarmShaders(allMats, [glassTex.map, glassTex.emissiveMap], allMats);
  }

  // [SENTINEL-08] 히어로 빌더 지연 로드: 청크 도착 → 기존과 동일한 조립,머티리얼,그림자 규칙으로 nearGroup을 채운다.
  let disposed = false;
  // 프리페치 반경(e.pre, 기본 700): Near 반경 진입 전 미리 받아 팝인 없이 전환
  // LRU 메모리 해제: 프리페치 반경 + 히스테리시스 밖으로 벗어난 히어로 Near 지오메트리는 VRAM/힙에서 회수한다.
  // (빌더 JS 모듈은 브라우저 모듈 캐시에 남으므로 재접근 시 네트워크 없이 즉시 재조립, 머티리얼은 공유라 해제하지 않음)
  // 해제 여유(e.ev, 기본 1500)
  let cutaway = false;
  let lastTodId = 'noon';

  function syncGlb(e) {
    if (!e.glbMats) return;
    const k = lastTodId === 'night' ? 1 : lastTodId === 'sunset' ? 0.55 : 0;
    for (const m of e.glbMats) {
      if (m._em) m.emissiveIntensity = m._em * k;
      const tr = cutaway || !!m._oTr;
      if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
      m.opacity = cutaway ? 0.34 : (m._oOp ?? 1);
      m.depthWrite = !cutaway && !m._oTr;
    }
  }
  function clearNear(e) {
    e.treeFree?.(); e.treeFree = null;
    if (e.glb) { disposeGlb(e.nearGroup); e.glbMats = null; }
    else for (const child of e.nearGroup.children) child.geometry.dispose();
    e.nearGroup.clear();
    e.fit = null;
    e.fitMs = null;
    e.nearGroup.visible = false;
    e.nearLoaded = false;
    e.nearPromise = null;
    e.nearGen++;
  }
  // 한옥 GLB 지형 맞춤 준비(G.prepare). e.fitPending 동안 다시 부르지 않음
  // 빠진 충돌 외곽 받기(collF 1 → 받는 중 2 → 다 받으면 3). 실패하면 10초 뒤 다시. 받으면 충돌 상자를 만들고, near GLB가 기다리고 있으면(e.fitMs) 맞춤 시작
  function loadColl(e, now) {
    e.collF = 2;
    fetch('data/lm-coll/' + e.id + '.json').then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(c => {
      if (disposed) return;
      if (!Array.isArray(c)) throw new Error('lm-coll ' + e.id + ': not an array');
      e.coll = c; e.collF = 3;
      const f = e.footprints = buildLandmarkFootprints(e, e.y);
      footprints.push(...f); coll?.addExtra(f);
      if (e.fitMs && !e.fit && e.nearLoaded) tryFit(e, e.nearGen);
    }).catch(err => { if (disposed) return; e.collF = 1; e.collRetry = now + 10000; e.collErr = String(err?.message || err); });
  }
  function tryFit(e, gen) {
    if (e.fitPending) return;
    // 충돌 외곽을 아직 받는 중이면 e.fitMs를 남겨 두고 기다림(loadColl 또는 update가 다시 부름)
    if (!(e.coll?.length > 1)) { e.fitErr = e.collF ? 'coll loading (data/lm-coll)' : 'coll < 2'; return; }
    e.fitPending = true;
    groundFit().then(G => {
      e.fitPending = false;
      if (disposed || gen !== e.nearGen || !e.fitMs) return;
      if (!G) { e.fitErr = 'landmark-ground.js: ' + (groundFitErr || 'load failed'); return; }
      const ms = e.fitMs;
      try { e.fit = G.prepare(e, ms); e.fitRuns = 0; e.fitErr = e.fit ? '' : 'prepare: no house polygons'; e.fitMs = null; } catch (err) { e.fitErr = String(err); e.fitMs = null; }
    });
  }
  function loadNear(e) {
    if (!e.nearPromise) {
      const gen = e.nearGen;
      e.nearPromise = (e.glb
        ? getGltfLoader().then(l => l.loadAsync(e.glb)).then(gltf => warmObj(gltf.scene).then(() => gltf)).then(gltf => {
          const g = gltf.scene;
          if (disposed || gen !== e.nearGen) { disposeGlb(g); return e; }
          g.updateMatrixWorld(true);
          if (e.ry) e.nearGroup.rotation.y = e.ry;
          if (e.scale) e.nearGroup.scale.setScalar(e.scale);
          const gMats = new Set(), ms = [];
          g.traverse(o => { if (o.isMesh) ms.push(o); });
          for (const o of ms) {
            o.matrixWorld.decompose(o.position, o.quaternion, o.scale);
            let glow = /emissive|glow/i.test(o.name);
            for (const m of [].concat(o.material)) {
              if (!m) continue;
              if (!gMats.has(m)) { m._oTr = m.transparent; m._oOp = m.opacity; gMats.add(m); }
              const hasEm = m.emissive && m.emissive.r + m.emissive.g + m.emissive.b > 0.01;
              if (glow || /emissive|glow/i.test(m.name || '') || hasEm) {
                glow = true;
                if (m.emissive && !hasEm) m.emissive.setHex(0xffd28a);
                m._em ||= e.emissiveNight ?? (m.emissiveIntensity || 1.6);
              } else if (m.emissiveIntensity) m.emissiveIntensity = 0;
            }
            o.castShadow = o.receiveShadow = !glow;
            e.nearGroup.add(o);
          }
          e.glbMats = gMats;
          syncGlb(e);
          // meta fitProps(전주 한옥마을 거리 소품, gpu-a shots-1213-z 1)는 소품마다 앉힘(landmark-ground.js prepareProps)
          // e.fitRuns = 지형에 다시 앉힌 횟수(gpu-a 확인용), prepare 오류는 e.fitErr
          // [BLDG-D 1213-m] 못 맞춘 까닭도 e.fitErr에 남기고(맞춤 모듈 받기 실패, coll 없음, prepare 빈 결과), 모듈 받기 실패면 가까이 있는 동안 update가 120프레임마다 다시 시도(e.fitMs)
          if (FIT_ID.test(e.id) || e.id.startsWith('palace-hanok-bukchon-') || e.fitProps) { if (e.coll?.length > 1 || e.collF) { e.fitMs = ms; tryFit(e, gen); } else e.fitErr = 'coll < 2'; }
          // 거리 히어로의 나무(meta.treePts = [x, z, 높이] 지역 좌표, meta.trees = 수종, scripts/gwanghwamun/street-trees-to-engine.mjs)는 엔진 가로수 풀에 세운다 (Draw Call 증가 없음)
          if (e.treePts?.length && pbrSource?.addTrees) {
            const n = e.treePts.length, m = new Float32Array(n * 16), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
            e.treePts.forEach(([lx, lz, th], i) => { const x = e.x + lx, z = e.z + lz, y = heightAt(x, z), h = (th + 1.5) * (.94 + (i * 7 % 5) * .03), r = i * 2.4, cs = Math.cos(r) * h, sn = Math.sin(r) * h;
              m.set([cs, 0, -sn, 0, 0, h, 0, 0, sn, 0, cs, 0, x, y, z, 1], i * 16); [x, y, z].forEach((v, k) => { lo[k] = Math.min(lo[k], v - h); hi[k] = Math.max(hi[k], v + h); }); });
            e.treeFree = pbrSource.addTrees(e.trees || 'zelk', m, [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2]);
          }
          e.nearLoaded = e.nearFetched = true;
          e.fails = 0;
          return e;
        })
        : e.loadRegion().then(builders => {
          if (disposed || gen !== e.nearGen) return e;
          const asm = new LandmarkAssembler();
          builders[e.id](asm);
          const built = asm.buildGroup({ ...mats, heritage: e.heritageMaterial }, e.nearGroup.name, true);
          return warmObj(built).then(() => {
          if (disposed || gen !== e.nearGen) { built.traverse(o => o.geometry?.dispose()); return e; }
          for (const mesh of [...built.children]) e.nearGroup.add(mesh);
          if (e.id === 'peace-gate') {
            for (const mesh of e.nearGroup.children) mesh.castShadow = mesh.material === mats.stone;
          }
          if (e.id === 'botanic-greenhouse' || e.id === 'dream-forest-tower') {
            for (const mesh of e.nearGroup.children) mesh.castShadow = mesh.material === mats.accent;
          }
          e.nearLoaded = true;
          e.nearFetched = true;
          e.fails = 0;
          return e;
          });
        })
      ).catch(err => {
        if (disposed || gen !== e.nearGen) return e;
        e.nearPromise = null; // 네트워크 실패 시 다음 접근에서 재시도 (2s, 4s, ... 최대 60s 간격: 매 프레임 재요청 폭주 방지)
        e.retryAt = performance.now() + Math.min(60000, 2000 * 2 ** (e.fails = (e.fails || 0) + 1) / 2);
        console.warn('[landmarks] near builder load failed', e.id, e.fails, err);
        return e;
      });
    }
    return e.nearPromise;
  }
  // 촬영,텔레포트용: pos 기준 프리페치 반경 안 히어로 메시가 모두 준비될 때까지 대기
  function ensureNear(pos) {
    if (disposed || !pos) return Promise.resolve([]);
    const jobs = [];
    for (const e of entries) {
      if (Math.hypot(e.x - pos.x, e.z - pos.z) < e.nearRadius * nk() + e.pre) jobs.push(loadNear(e));
    }
    return Promise.all(jobs);
  }

  function setTod(preset) {
    if (!preset) return;
    lastTodId = preset.id || 'noon';
    nightGlowTint.value = lastTodId === 'night' ? 1 : 0;
    mats.glass.emissiveIntensity = (preset.glassGlow ?? 0.06) * 1.15;
    mats.stone.emissiveIntensity = lastTodId === 'night' ? 0.14 : lastTodId === 'sunset' ? 0.04 : 0.0;
    mats.metal.emissiveIntensity = lastTodId === 'night' ? 0.09 : lastTodId === 'sunset' ? 0.03 : 0.0;
    mats.heritage.emissiveIntensity = lastTodId === 'night' ? 0.24 : lastTodId === 'sunset' ? 0.12 : 0.0;
    blueRoofMaterial.emissiveIntensity = lastTodId === 'night' ? 0.32 : lastTodId === 'sunset' ? 0.14 : 0;
    gateTimberMaterial.emissiveIntensity = lastTodId === 'night' ? 0.42 : 0.32;
    mats.glow.emissiveIntensity = lastTodId === 'night' ? 1.85 : lastTodId === 'sunset' ? 1.15 : lastTodId === 'morning' ? 0.35 : 0.18;
    for (const e of entries) syncGlb(e);
  }

  function setCutaway(on) {
    const next = !!on;
    if (cutaway === next) return cutaway;
    cutaway = next;
    for (const m of allMats) {
      if (m.transparent !== cutaway) {
        m.transparent = cutaway;
        m.needsUpdate = true;
      }
      m.opacity = cutaway ? 0.34 : 1.0;
      m.depthWrite = !cutaway;
    }
    for (const e of entries) syncGlb(e);
    return cutaway;
  }

  function nk() { return nearScale?.() || 1; }
  let fitTick = 0;
  function update(pos, camera = null, elapsed = 0) {
    fitTick++;
    if (disposed || !pos) return;
    let frustum = null;
    if (camera?.isCamera) {
      if (zeroHitch) {
        frustum = zeroHitch.updateFrustum(camera);
      } else {
        camera.updateMatrixWorld();
        _projMat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum = _frustum.setFromProjectionMatrix(_projMat);
      }
    }

    const px = pos.x, pz = pos.z, now = performance.now(), k = nk();
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const dx = e.x - px, dz = e.z - pz;
      const distanceSquared = dx * dx + dz * dz;
      const nr = e.nearRadius * k, isNear = distanceSquared < nr * nr;
      if (e.collF === 1 && distanceSquared < (e.nearRadius + 1500) ** 2 && !(e.collRetry > now)) loadColl(e, now);

      if (isNear && !e.water && !e.demSynced && heightAt) {
        if (!hasTerrainAt || hasTerrainAt(e.x, e.z)) {
          const liveY = heightAt(e.x, e.z);
          const deltaY = liveY - e.y;
          for (const fp of e.footprints) fp.top += deltaY;
          e.y = liveY;
          e.nearGroup.position.y = liveY + (e.yOff || 0);
          if (e.farMesh) e.farMesh.position.y = liveY + (e.yOff || 0);
          e.demSynced = true;
        }
      }
      // 한옥 마을 GLB: 30프레임마다 집 바닥 지형 표본이 바뀌었으면 다시 앉힘
      // 지형 타일 유무(hasTerrainAt)는 보지 않음: DEM이 없거나 안 오는 곳(gpu-a shots-1213-k 1 하회)은 타일이 끝내 안 생겨 맞춤이 한 번도 안 돌았음.
      //   개관 지형(macroHeightAt)에 먼저 앉히고 타일이 오면 표본 서명이 바뀌어 다시 앉힘
      if (e.fit && heightAt && isNear && (fitTick + i) % 30 === 0 && e.fit.conform(e, heightAt, e.nearGroup.position.y, e.footprints, e.y)) e.fitRuns++;
      else if (e.fitMs && !e.fit && isNear && e.nearLoaded && (fitTick + i) % 120 === 0) tryFit(e, e.nearGen);
      if (e.water && isNear) {
        e.nearGroup.position.y = e.demY + Math.sin(elapsed * 1.3) * 0.06;
      }

      const pre = nr + e.pre;
      const evictR = pre + e.ev;
      if (e.nearPromise && distanceSquared > evictR * evictR) {
        if (e.nearLoaded) e.evictions++;
        clearNear(e);
      } else if (!e.nearLoaded && distanceSquared < pre * pre && !(e.retryAt > now)) {
        loadNear(e);
      }
      // 히어로 청크 도착 전에는 원거리 실루엣을 유지해 빈 화면(팝 홀)을 막는다
      const showNear = isNear && e.nearLoaded;
      let inView = true;
      const isFar = !showNear && e.farMesh && distanceSquared < e.farRadius * e.farRadius;
      if (frustum && (showNear || isFar)) {
        _sphere.center.set(e.x, e.y + e.h * 0.5, e.z);
        _sphere.radius = e.boundR;
        inView = frustum.intersectsSphere(_sphere);
      }

      e.nearGroup.visible = showNear && inView;
      if (e.farMesh) {
        e.farMesh.visible = isFar && inView;
      }
    }
  }

  function stats() {
    let nearVis = 0, farVis = 0, nearResident = 0, evictions = 0;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].nearGroup.visible) nearVis++;
      if (entries[i].farMesh?.visible) farVis++;
      if (entries[i].nearGroup.children.length) nearResident++;
      evictions += entries[i].evictions;
    }
    return { total: entries.length, nearVis, farVis, nearResident, evictions, cutaway, tod: lastTodId };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    scene.remove(root);
    for (const e of entries) {
      clearNear(e);
      if (e.farMesh) e.farMesh.geometry?.dispose?.();
    }
    if (farBatch) for (const r of [farBatch.geometry, farBatch._matricesTexture, farBatch._indirectTexture]) r.dispose();
    root.clear();
    // 공유 차용한 streamer PBR 텍스처는 소유권이 streamer에 있으므로 슬롯만 분리(dispose 금지)
    for (const detach of borrowedBindings) detach();
    glassTex.map?.dispose?.();
    glassTex.emissiveMap?.dispose?.();
    for (const m of allMats) m.dispose();
    if (coll?.extra) {
      for (const fp of footprints) {
        const index = coll.extra.indexOf(fp);
        if (index !== -1) coll.extra.splice(index, 1);
      }
    }
  }

  // 보행 단(meta.plat): 광화문 월대, 화단 앉음턱, 벤치 상면. 로컬 다각형(ry 0), slope면 남북 기울기 [y0, dy/dz, 앵커 z], d면 지형 + d (광장 판석)
  const platE = entries.filter(e => e.plat);
  function platformAt(x, z, curY = Infinity, step = 2.8) {
    let best = -Infinity;
    for (const e of platE) {
      const lx = x - e.x, lz = z - e.z;
      if (lx * lx + lz * lz > e.r * e.r) continue;
      for (const { pts, h, slope: s, d } of e.plat) {
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [ax, az] = pts[i], [bx, bz] = pts[j];
          if ((az > lz) !== (bz > lz) && lx < (bx - ax) * (lz - az) / (bz - az) + ax) inside = !inside;
        }
        if (!inside) continue;
        const y = d != null ? heightAt(x, z) + d : e.y + (s ? s[0] + s[1] * (lz + s[2]) : h);
        if (y <= curY + step && y > best) best = y;
      }
    }
    return best;
  }

  return {
    root,
    entries,
    mats,
    platformAt,
    setTod,
    setCutaway,
    update,
    stats,
    dispose,
    ensureNear,
    get(id) { return entries.find(e => e.id === id) || null; },
  };
}
