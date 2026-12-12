// 한강 본류 실시간 물결 셰이더 + 서울 한강 교량 27개 실형상 3D (주간 3, 노을/야간 5 Draw Calls)
// 교량 야간 경관 라인 조명(1 call, 주간 숨김) + 수면 교량 조명 반사 띠,노을 윤슬 강화(셰이더, 0 call)
// [SENTINEL-10] public/data/han-river.json 지형 접합 프로파일 스윕, [Push8] 27개 교량 고유 공학 구조(주탑,아치,트러스,복층,분수,차선)
import * as THREE from './three-ns.js';
import { dropCpu } from './zero-hitch.js';
import { bridgeSurfaceAt, inTurnGap, turnGaps, offsetAt, HAN_BRIDGE_PROFILES, deckYAt, setHanBridgePacked, HAN_RIVER_URL } from './han-geo.js';
import { warmHidden } from './zero-hitch.js';

// 스파인,교량 27개 원천 좌표,지형 접합 packed 프로파일은 public/data/han-river.json (scripts/build-han-bridges.mjs 생성,
// 원천은 노드 전용 src/han-bridges-src.js), main.js가 매니페스트와 병렬로 받아 setHanRiverData()로 주입
export { HAN_RIVER_URL };
export let HAN_RIVER_SPINE = [];
export let HAN_BRIDGES = [];
let _hanWater = null, railSpans;
// 한강 물 팔레트(시간대마다 update가 바꿈). 호수, 지천 물 셰이더도 같은 색을 써서 한강과 지천 경계에서 색이 튀지 않게 한다.
export const HAN_PAL = [0x3a5f62, 0x52787a, 0xb3c8d2, 0xfff3db].map(x => new THREE.Color(x));
export const setHanWaterShader = s => { _hanWater = s; };
export function setHanRiverData(d) {
  HAN_RIVER_SPINE = d.spine;
  HAN_BRIDGES = d.bridges;
  railSpans = d.rail;
  setHanBridgePacked(d.packed,d.rail);
}

// 교량 인덱스별 야간 경관 조명 색 (상,하위 12-bit RGB 쌍, 철교 1,6,10,20 제외, 13 반포=무지개)
const BL = { 0: 0xf846df, 2: 0x39f7cf, 3: 0xfff8cf, 4: 0xfc78ed, 7: 0xf55fba, 8: 0xeff9cf, 11: 0xfc6fea, 12: 0xfb5fd9, 13: 1, 15: 0xfa4feb, 16: 0xb6f3df, 17: 0xf6afcd, 18: 0x5eacfe, 19: 0xf85fda, 21: 0xfd7ffd, 24: 0xdeffff };
const c12 = h => ((h & 0xf00) * 0x1100) | ((h & 0xf0) * 0x110) | ((h & 0xf) * 0x11);
const S = [1, -1], _lc = new THREE.Color(), _lc2 = new THREE.Color();
const brCol = (bi, s, l) => {
  const p = BL[bi];
  return p === 1 ? _lc.setHSL((s / Math.max(1, l)) * 0.85 % 1, 0.9, 0.6)
    : p ? _lc.setHex(c12(p >> 12)).lerp(_lc2.setHex(c12(p & 0xfff)), 0.5 + 0.5 * Math.sin(s * 0.02)) : _lc.setHex(0xffe3b0);
};
const X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const NV = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const mkGeo = (p, ix, n, c, u) => {
  const g = new THREE.BufferGeometry();
  [['position', p, 3], ['normal', n, 3], ['color', c, 3], ['uv', u, 2]].forEach(([k, v, s]) => v && g.setAttribute(k, new THREE.Float32BufferAttribute(v, s)));
  g.setIndex(ix); if (!n && !c && !u) g.computeVertexNormals(); g.computeBoundingSphere(); return dropCpu(g); // 정적 한강 메시, 업로드 뒤 CPU 사본 해제
};

// 경량 직접 버퍼 빌더, [quad, prism(균일/테이퍼 공용), toGeo]
const Q4 = [[-1, 1], [1, 1], [1, -1], [-1, -1]], NG = v => [-v[0], -v[1], -v[2]];
function mkBuf(hasUv, hasN) {
  let p = [], n = hasN ? [] : 0, c = [], u = hasUv ? [] : 0, ix = [];
  const q = (A, B, C, D, col, h, uv) => {
    let N = NV(X([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [D[0] - A[0], D[1] - A[1], D[2] - A[2]])), Q = [A, B, C, D], U = uv;
    if (h && N[0] * h[0] + N[1] * h[1] + N[2] * h[2] < 0) {
      Q = [A, D, C, B]; N = NG(N);
      if (uv) U = [uv[0], uv[1], uv[6], uv[7], uv[4], uv[5], uv[2], uv[3]];
    }
    const r = ((col >> 16) & 255) / 255, g = ((col >> 8) & 255) / 255, b = (col & 255) / 255, o = p.length / 3;
    for (let i = 0; i < 4; i++) {
      p.push(...Q[i]); c.push(r, g, b);
      if (n) n.push(...N);
      if (u) u.push(U ? U[i * 2] : 0.025, U ? U[i * 2 + 1] : 0.025);
    }
    ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
  };
  const pr = (P0, P1, w0, h0, col, caps, up, w1 = w0, h1 = h0) => {
    const dv = [P1[0] - P0[0], P1[1] - P0[1], P1[2] - P0[2]], L = Math.hypot(...dv);
    if (L < 1e-4) return;
    const T = [dv[0] / L, dv[1] / L, dv[2] / L], R = NV(X(T, up || (Math.abs(T[1]) > 0.96 ? [1, 0, 0] : [0, 1, 0]))), U = X(R, T);
    const rg = (P, hw, hh) => Q4.map(([a, b]) => [P[0] + R[0] * hw * a + U[0] * hh * b, P[1] + R[1] * hw * a + U[1] * hh * b, P[2] + R[2] * hw * a + U[2] * hh * b]);
    const a = rg(P0, w0 * 0.5, h0 * 0.5), b = rg(P1, w1 * 0.5, h1 * 0.5), H = [U, R, NG(U), NG(R)];
    for (let i = 0; i < 4; i++) q(a[i], b[i], b[(i + 1) & 3], a[(i + 1) & 3], col, H[i]);
    if (caps) { q(a[0], a[1], a[2], a[3], col, NG(T)); q(b[0], b[3], b[2], b[1], col, T); }
  };
  // 끝 인자로 배열 참조를 끊는다: 빌드 뒤 반환 객체의 클로저가 이 배열들을 붙잡아 힙에 약 20MB가 남던 것을 해제
  return [q, pr, () => p.length ? mkGeo(p, ix, n, c, u, p = ix = n = c = u = 0) : null];
}

export function buildHanRiverSystem(scene, origin, waterY = 3.55) {
  const group = new THREE.Group(); group.name = 'han-river-system';
  const brA = [], brB = [], brC = [], isRail = i => (1 << i) & 0x100442;
  HAN_BRIDGE_PROFILES.forEach((b, bi) => {
    if (isRail(bi)) return;
    const U = b.decks[0], c = brCol(bi, (U.sa + U.sb) * 0.5, U.sB - U.sA);
    brA.push(b.x1, b.z1, b.ux, b.uz); brB.push(U.sa, U.sb, b.w * 0.5, BL[bi] === 1 ? 1 : 0); brC.push(c.r, c.g, c.b);
  });
  const litN = brA.length / 4;

  // 1) 한강 본류 실시간 물결 셰이더 (3옥타브 회전 가치노이즈 풍파 + 양안 알파 페더링, 1 Draw Call)
  const pts = HAN_RIVER_SPINE.map(([la, lo, w]) => [(lo - origin.lon) * origin.kx, -(la - origin.lat) * origin.kz, w]);
  const rPos = [], rUv = [], rIdx = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const hw = pts[i][2] * 0.5;
    rPos.push(pts[i][0] - dz * hw, waterY, pts[i][1] + dx * hw, pts[i][0] + dz * hw, waterY, pts[i][1] - dx * hw);
    rUv.push(0, i, 1, i);
    if (i > 0) { const k = i * 2; rIdx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
  }
  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      uF: { value: new THREE.Vector3(0, 0.85, 0) },
      uL: { value: new THREE.Vector3(0.3, 0.7, 0.5).normalize() },
      uC: { value: HAN_PAL },
      uA: { value: new Float32Array(brA) }, uB: { value: new Float32Array(brB) }, uP: { value: new Float32Array(brC) },
    },
    defines: { NB: litN },
    vertexShader: _hanWater?.v || 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: _hanWater?.f || 'void main(){gl_FragColor=vec4(.18,.38,.52,.94);}',
    transparent: true, depthWrite: false,
  });
  const riverMesh = new THREE.Mesh(mkGeo(rPos, rIdx, 0, 0, rUv), waterMat); riverMesh.renderOrder = 1; riverMesh.name = 'han-water'; group.add(riverMesh);

  const C = 0x9ea4ac, CD = 0x7c828b, WD = 0x5d646d, W = 0xe0e6ee, ST = 0x52728a, DK = 0x484f58, GD = 0xd9a844;
  const [Dq, Dp, Dg] = mkBuf(1, 1), [, Ap, Ag] = mkBuf(0, 1), [, Gp, Gg] = mkBuf(0, 0);
  const as = (A, B, s, c) => Ap(A, B, s, s, c), gs = (A, B, s, c) => Gp(A, B, s, s, c);
  const gl = (A, B, dy, c) => gs([A[0], A[1] + dy, A[2]], [B[0], B[1] + dy, B[2]], 0.25, c);
  const oct = (pr, x, z, y0, y1, r, c) => { const s = r * 1.84; pr([x, y0, z], [x, y1, z], s, s, c, 1, [1, 0, 0]); pr([x, y0, z], [x, y1, z], s, s, c, 1, [0.7, 0, 0.7]); };
  const run = (a, z, sp, fn) => { for (let s = a; s < z; s += sp) fn(s); };
  let fountainGeo = null;

  HAN_BRIDGE_PROFILES.forEach((b, bi) => {
    const rail = isRail(bi), lights = !rail, nx = -b.uz, nz = b.ux, ax = [b.ux, 0, b.uz];
    const pt = (s, l, y) => { l += offsetAt(b.curve,s); return [b.x1 + b.ux * s + nx * l, y, b.z1 + b.uz * s + nz * l]; };
    const vp = (P, s, l, y0, y1, w0, h0, c, w1 = w0, h1 = h0) => P(pt(s, l, y0), pt(s, l, y1), w0, h0, c, 1, ax, w1, h1);
    const U = b.decks[0], L = b.decks[1], sm = (U.sa + U.sb) * 0.5, span = Math.max(60, U.sb - U.sa);
    const deckY = U.D, dBot = deckY - U.t, hw = U.w * 0.5, lenU = U.sB - U.sA, cS = bi === 23 ? 0xb0a99d : C;
    const lc = s => brCol(bi, s, lenU).getHex();
    // Include every bend in the deck, barrier and light sweeps in station order.
    const dk = d => [...new Set([d.sA,d.sa,d.sb,d.sB,...(bi===11 ? turnGaps.flat() : []),...(b.curve || []).map(p=>p[0])])]
      .filter(s=>s>=d.sA && s<=d.sB).sort((a,b)=>a-b).map(s=>[s,deckYAt(d,s)]);
    const st = (P, K, w, t, l, c, dy = 0) => {
      for (let i = 0; i + 1 < K.length; i++) P(pt(K[i][0], l, K[i][1] + dy - t * 0.5), pt(K[i + 1][0], l, K[i + 1][1] + dy - t * 0.5), w * 2, t, typeof c === 'function' ? c((K[i][0] + K[i + 1][0]) * 0.5) : c);
    };
    // Both the running rails and their supports follow the same endpoints.
    // Keep the full crossing in the existing river batches, independent of
    // the approach tiles and their shorter viewing radius on phones.
    const lines = railSpans?.[bi];
    if (lines) for (const [j, path] of lines.entries()) {
      for (let i = 1; i < path.length; i++) {
        const [x,z,y] = path[i-1], [X,Z,Y] = path[i], dx = X-x, dz = Z-z;
        const len = Math.hypot(dx,dz), ux = dx/len, uz = dz/len;
        const pos = (s,l,h) => [x+ux*s-uz*l, y+(Y-y)*s/len+h, z+uz*s+ux*l];
        const bar = (P,l,h,w,t,col) => P(pos(-.1,l,h),pos(len+.1,l,h),w,t,col,1);
        const single = bi === 10 && j >= 4, side = j%2 ? 1 : -1;
        // The centre of a shared road bridge already has a deck.
        const depth = !rail && i > 1 && i < path.length-1 ? .28 : 1.85;
        bar(Dp,0,.3-depth/2,single ? 5.6 : 4.5,depth,DK);
        for (const s of S) bar(Ap,s*.7175,.385,.09,.17,0x87827b);
        if (rail) {
          const col = bi === 10 ? (j < 2 || j === 5 ? 0x387865 : 0x98ada8) : ST;
          // Leave both banks free of trusses over crossing roads. Align
          // pier rows across parallel tracks by station on the common axis.
          const start = (x-b.x1)*b.ux+(z-b.z1)*b.uz, rate = ux*b.ux+uz*b.uz;
          const lo = Math.max(0,((bi===10 ? 140 : U.sa)-start)/rate), hi = Math.min(len,(U.sb-start)/rate);
          // Continue the shorter girder spans across the north bank as far as
          // station 1025. Gangbyeon Expressway starts at station 1053.
          const lastPier = bi===10 ? Math.min(len,(1040-start)/rate) : hi;
          for (let s = (Math.ceil((start-U.sa)/40)*40+U.sa-start)/rate; s < lastPier; s += 40/rate) {
            if (s < lo-1e-5) continue;
            const p = pos(s,0,-1.55);
            Dp([p[0],waterY-3,p[2]],p,2.8,2.2,C,1,[ux,0,uz]);
          }
          for (const l of single ? [-2.55,2.55] : [side*2.15]) {
            bar(Ap,l,.7,.28,.9,col);
            if (bi !== 10 && bi !== 6) continue;
            const n = Math.ceil((hi-lo)/14);
            for (let k = 0; k < n; k++) {
              const a = lo+k*(hi-lo)/n, b = lo+(k+1)*(hi-lo)/n;
              const top = s => pos(s,l,bi === 10 ? 8+4*Math.abs(Math.sin((start+s*rate-U.sa)*Math.PI/112)) : 8);
              const t = top(a), u = top(b), v = pos(a,l,.4);
              as(t,u,.52,col); as(v,t,.4,col);
              as(k%2 ? v : t,k%2 ? u : pos(b,l,.4),.32,col);
              if (k === n-1) as(u,pos(b,l,.4),.4,col);
            }
          }
        }
      }
    }
    if (rail && lines) return;
    const railBed = (K, bw, bh, tr) => { if (bw) st(Dp, K, bw, bh, 0, DK, bh); if (lines) return; [-tr, -tr * 0.5, tr * 0.5, tr].forEach(l => st(Ap, K, 0.12, 0.16, l, DK, bh + 0.16)); };

    const arch = (s0, s1, hA, col, segs = 12, lean = 0, niel, midLane = 0) => {
      const l0 = hw - 0.7 - Math.abs(midLane), rW = lean ? 1.5 : 1.2, rH = lean ? 1.8 : 1.4, mid = (s0 + s1) * 0.5;
      const ap = (sg, t) => { const p = 4 * t * (1 - t); return pt(s0 + (s1 - s0) * t, midLane + sg * (l0 - lean * p), deckYAt(U,s0+(s1-s0)*t) + hA * p); };
      for (const sg of S) {
        for (let i = 0; i < segs; i++) {
          const P0 = ap(sg, i / segs), P1 = ap(sg, (i + 1) / segs); Ap(P0, P1, rW, rH, col);
          if (lights && i && i < segs - 1) gl(P0, P1, rH * 0.55, lc(mid));
        }
        const nH = Math.max(4, (s1 - s0) / 12 | 0);
        for (let k = 1; k < nH; k++) {
          const t = k / nH, s = s0 + (s1 - s0) * t, top = ap(sg, t);
          if (niel) { if (k + 1 < nH) as(top, pt(s + 10, sg * l0, deckY), 0.2, W); if (k > 1) as(top, pt(s - 10, sg * l0, deckY), 0.2, W); }
          else as(top, pt(s, midLane + sg * l0, deckYAt(U,s)), 0.2, W);
        }
      }
      for (let i = 2; i <= segs - 2; i += 2) {
        const Lp = ap(1, i / segs), Rp = ap(-1, i / segs);
        if (Lp[1] > deckY + 8.5) {
          as(Lp, Rp, 0.7, col);
          if (i + 2 <= segs - 2) { const Lp2 = ap(1, (i + 2) / segs), Rp2 = ap(-1, (i + 2) / segs); if (Lp2[1] > deckY + 8.5) { as(Lp, Rp2, 0.35, col); as(Rp, Lp2, 0.35, col); } }
        }
      }
    };

    const truss = (s0, s1, yB, yT, lat, col, bay = 14, ptls, litT) => {
      const nB = Math.max(2, Math.round((s1 - s0) / bay)), ds = (s1 - s0) / nB;
      for (const sg of S) {
        for (let i = 0; i < nB; i++) {
          const sa = s0 + i * ds, sb = sa + ds, T0 = pt(sa, sg * lat, yT(sa)), T1 = pt(sb, sg * lat, yT(sb)), B0 = pt(sa, sg * lat, yB), B1 = pt(sb, sg * lat, yB);
          Ap(T0, T1, 0.9, 1, col); as(B0, B1, 0.85, col); as(B0, T0, 0.55, col); as(i & 1 ? T0 : B0, i & 1 ? B1 : T1, 0.5, col);
          if (litT && lights) gl(T0, T1, 0.55, lc((sa + sb) * 0.5));
        }
        as(pt(s1, sg * lat, yB), pt(s1, sg * lat, yT(s1)), 0.6, col);
      }
      if (ptls) for (let i = 1; i < nB; i += 2) {
        const s = s0 + i * ds, yt = yT(s), yt2 = i + 2 < nB ? yT(s + 2 * ds) : 0;
        if (yt > yB + 6.5) { const Lp = pt(s, lat, yt); as(Lp, pt(s, -lat, yt), 0.6, col); if (yt2 > yB + 6.5) as(Lp, pt(s + 2 * ds, -lat, yt2), 0.35, col); }
      }
    };

    const pier = (s, yT, pw, tw, ha = 0) => {
      const bot = waterY - 4, h = yT - bot; if (h < 1.2) return;
      const capH = Math.min(1.6, h * 0.18), wT = Math.min(yT - capH, waterY + 1.8), sB = Math.max(bot, wT - 0.1), sT = yT - capH;
      if (wT > bot + 0.5) vp(Dp, s, 0, bot, wT, pw * 0.88, 5, WD, pw * 0.82, 4.4);
      if (sT > sB + 0.4) {
        if (tw) for (const sg of S) vp(Dp, s, sg * pw * 0.3, sB, sT, 3, 3.8, cS, 2.6, 3.2);
        else vp(Dp, s, 0, sB, sT, pw * 0.55, 3.8, cS, pw * 0.65, 3.4);
      }
      vp(Dp, s, 0, sT, yT, pw * 0.7, 3.4, CD, pw * 0.94, 4.4);
      if (ha > 0.2 && yT > waterY + 5) for (const sg of S) Dp(pt(s + sg * 14, 0, yT - 0.1), pt(s, 0, yT - ha * 0.5), pw * 0.86, 0.3, CD, 0, 0, pw * 0.86, ha);
    };
    const rPiers = (d, tw, ha) => { const f = s => pier(s, deckYAt(d, s) - d.t, d.w * 0.72, tw, ha); run(d.sA + 14, d.sa - 20, 42, f); run(d.sb + 40, d.sB - 12, 42, f); };

    const hD = bi === 9 ? 2.4 : b.style === 'beam' && !rail ? 1.3 : 0.6;
    b.decks.forEach((d, di) => {
      const K = dk(d), dhw = d.w * 0.5, road = !rail && !(bi === 18 && di);
      // 사다리꼴 박스거더 스윕 (상면=차선 아스팔트 UV, 경사 복부 + 하면)
      const prof = [[dhw, 0], [-dhw, 0], [-dhw * 0.7, -d.t], [dhw * 0.7, -d.t]], cols = [road ? 0xffffff : DK, cS, CD, cS];
      // 도로 상판은 양 끝을 8 m 같은 높이로 연장한다: 지상 도로 마스크 끝과 상판 시작 사이 틈을 덮고, 겹치는 곳은 폴리곤 오프셋으로 지상 도로가 위에 그려진다
      const KR = road ? [[d.sA - 8, d.yA - 0.06], ...K, [d.sB + 8, d.yB - 0.06]] : K;
      const R = KR.map(([s, y]) => prof.map(([l, dy]) => pt(s, l, y + dy)));
      for (let i = 0; i + 1 < R.length; i++) {
        const v0 = KR[i][0] / 20, v1 = KR[i + 1][0] / 20;
        const u0 = bi===11 ? .53125 : .03125, u1 = u0+.46875;
        for (let j = 0; j < 4; j++) {
          const k = (j + 1) & 3;
          Dq(R[i][j], R[i + 1][j], R[i + 1][k], R[i][k], cols[j], [nx * (prof[j][0] + prof[k][0]), prof[j][1] + prof[k][1] + d.t, nz * (prof[j][0] + prof[k][0])], road && !j ? [u0,v0,u0,v1,u1,v1,u1,v0] : 0);
        }
      }
      for (const [ri, dr] of [[0, -1], [R.length - 1, 1]]) Dq(R[ri][0], R[ri][1], R[ri][2], R[ri][3], cS, [b.ux * dr, 0, b.uz * dr]);

      if (!road) railBed(K, 0, 0, 3.2);
      for (const sg of S) { st(Ap, K, 0.25, 0.55, sg * (dhw - 0.25), cS, 0.55); st(Ap, K, 0.1, 0.15, sg * (dhw - 0.25), W, 1.15); }
      if (road && d.med) for (let k=1;k<K.length;k++) {
        if (!inTurnGap(b,(K[k-1][0]+K[k][0])/2)) st(Ap, [K[k-1],K[k]], .28,.8,0,C,.8);
        else {
          // Reuse the asphalt texel so the median opening matches the road.
          const a = K[k-1][0], z = K[k][0], h = d.D+.018;
          Dq(pt(a,4,h),pt(z,4,h),pt(z,-4,h),pt(a,-4,h),0xffffff,[0,1,0],Array(8).fill(.64));
          const dir = a < 500 ? 1 : -1;
          const turn = t => pt((a+z)/2 + dir*(9*Math.cos(t)-8),dir*9*Math.sin(t),h+.025);
          for (let t=-1.4;t<1.4;t+=.35) Dp(turn(t),turn(t+.16),.17,.02,W);
        }
      }
      if (lights && !di) run(d.sa + 18, d.sb - 14, 52, s => {
        const y0 = deckYAt(d, s);
        for (const sg of S) { const pl = sg * (dhw - 0.35), tp = pt(s, pl - sg * 2.2, y0 + 8.3); Ap(pt(s, pl, y0 + 0.5), pt(s, pl, y0 + 7.8), 0.22, 0.22, DK, 0, 0, 0.14, 0.14); as(pt(s, pl, y0 + 7.6), tp, 0.12, DK); Gp(tp, pt(s, pl - sg * 2.8, y0 + 8.2), 0.35, 0.2, 0xffedbc); }
      });
      if (lights && (!di || bi === 13)) {
        const fk = []; for (let i = 0; i + 1 < K.length; i++) { const [s0, y0] = K[i], [s1, y1] = K[i + 1], n = Math.max(1, Math.ceil((s1 - s0) / 40)); for (let j = 0; j < n; j++) fk.push([s0 + (s1 - s0) * j / n, y0 + (y1 - y0) * j / n]); } fk.push(K[K.length - 1]);
        for (const sg of S) { st(Gp, fk, 0.12, 0.2, sg * (dhw - 0.25), lc, 1.25); st(Gp, fk, 0.1, Math.min(0.75, d.t * 0.4), sg * (dhw + 0.1), lc, -0.25); }
      }
      if (bi === 11) {
        for (const s of [80,144,208,272,336,400,568,640,712,784,856,928]) pier(s,deckYAt(d,s)-d.t,d.w*.86,1,hD);
      } else if (!di && !L) { run(d.sa + 24, d.sb - 16, bi === 4 ? 120 : 88, s => pier(s, deckYAt(d, s) - d.t, d.w * 0.72, d.w >= 26, hD)); rPiers(d, d.w >= 26, hD); }
    });

    // 복층 교량: 13 반포,잠수교(+달빛무지개분수), 18 청담대교(+7호선 워렌 트러스)
    if (L) {
      rPiers(U, 1, 0.8);
      if (bi === 13) {
        run(L.sa + 14, L.sb - 10, 28, s => {
          const yU = deckYAt(U, s) - U.t; pier(s, deckYAt(L, s) - L.t, L.w * 0.82, 1);
          for (const sg of S) vp(Dp, s, sg * L.w * 0.36, L.D, yU, 2, 2.4, cS, 1.8, 2.2);
          vp(Dp, s, 0, yU - 1.2, yU, L.w * 0.86, 2.2, CD, U.w * 0.86, 2.4);
        });
        const f0 = U.sa + 45, f1 = U.sb - 45, fp = [], fu = [], fi = [];
        for (const sg of S) {
          const bs = fp.length / 3;
          for (let i = 0; i <= 44; i++) for (let j = 0; j <= 8; j++) {
            const u = i / 44, t = j / 8, y0 = U.D - 0.7;
            fp.push(...pt(f0 + (f1 - f0) * u, sg * (hw + 0.35 + 19 * t), y0 + 1.5 * t - (y0 - waterY + 1.5) * t * t)); fu.push(u, t);
          }
          for (let i = 0; i < 44; i++) for (let j = 0; j < 8; j++) { const a = bs + i * 9 + j; fi.push(a, a + 9, a + 1, a + 1, a + 9, a + 10); }
        }
        fountainGeo = mkGeo(fp, fi, 0, 0, fu);
      } else {
        const tl = L.w * 0.45; truss(L.sa + 6, L.sb - 6, L.D + 0.1, () => dBot - 0.1, tl, ST, 13);
        run(L.sa + 18, L.sb - 14, 26, s => as(pt(s, tl, dBot - 0.3), pt(s, -tl, dBot - 0.3), 0.7, ST));
        run(L.sa + 24, L.sb - 16, 68, s => pier(s, deckYAt(L, s) - L.t, L.w * 0.85, 1, 0.5));
      }
    }

    // 27개 교량 고유 상징 구조물
    if (bi === 3) { // 월드컵대교: 78° 경사 96m 단일 주탑 + 비대칭 사장 케이블
      const sp = U.sa + span * 0.57, H = 96, lS = -H / Math.tan(1.361), wp = (t, l = 0, dy = 0) => pt(sp + lS * t, l, deckY + H * t + dy);
      vp(Dp, sp, 0, waterY - 4, waterY + 2.4, 12, 10, WD, 10, 8.5);
      vp(Dp, sp, 0, waterY + 2.4, dBot, 9.5, 8, cS, 8, 7);
      for (let i = 0; i < 6; i++) {
        const t0 = i / 6, t1 = (i + 1) / 6;
        Ap(wp(t0, 0, -1), wp(t1, 0, -1), 3.5 - 1.2 * t0, 5.8 - 2.8 * t0, W, 1, ax, 3.5 - 1.2 * t1, 5.8 - 2.8 * t1);
        for (const sg of S) gs(wp(t0, sg * (1.8 - 0.5 * t0)), wp(t1, sg * (1.8 - 0.5 * t1)), 0.25, lc(sp));
      }
      gs(wp(1, 0, -1), pt(sp + lS - 0.6, 0, deckY + H + 3), 1.4, 0xffffff);
      for (const [cnt, dir, sL, t0, tS] of [[14, -1, 188, 0.42, 0.52], [10, 1, 102, 0.46, 0.46]]) for (let k = 0; k < cnt; k++) {
        const f = k / (cnt - 1), anc = wp(t0 + f * tS);
        for (const sg of S) as(anc, pt(sp + dir * (26 + f * sL), sg * (hw - 0.8), deckY + 0.5), 0.25, W);
      }
    } else if (bi === 21) { // 올림픽대교: 88m 4각 성화 주탑 + 대칭 방사형 사장 케이블
      vp(Dp, sm, 0, waterY - 4, waterY + 2.6, U.w + 9, 25, WD, U.w + 7, 22);
      vp(Dp, sm, 0, waterY + 2.6, dBot, U.w + 6, 20, cS, U.w + 7, 22);
      for (const sx of S) for (const sl of S) {
        const Q = [pt(sm + sx * 13, sl * (hw + 2.6), deckY - 2), pt(sm + sx * 4.5, sl * 4.8, deckY + 30), pt(sm + sx * 2.2, sl * 2.4, deckY + 74), pt(sm + sx * 3.6, sl * 3.8, deckY + 82)], WW = [3.6, 2.8, 2.1, 1.5];
        for (let i = 0; i < 3; i++) { Ap(Q[i], Q[i + 1], WW[i], WW[i], W, 1, 0, WW[i + 1], WW[i + 1]); if (i < 2) gs(Q[i], Q[i + 1], 0.25, 0xffdb85); }
      }
      vp(Ap, sm, 0, deckY + 72, deckY + 79, 7.8, 7.8, W, 9.8, 9.8);
      vp(Ap, sm, 0, deckY + 79, deckY + 89, 6.2, 6.2, GD, 1.4, 1.4);
      vp(Gp, sm, 0, deckY + 79.5, deckY + 90, 5.6, 5.6, 0xffe073, 1.6, 1.6);
      for (const dir of S) for (let k = 0; k < 12; k++) {
        const f = k / 11; for (const sg of S) as(pt(sm + dir * 2.2, sg * 2.6, deckY + 52 + f * 20), pt(sm + dir * (24 + f * 136), sg * (hw - 0.8), deckY + 0.5), 0.25, W);
      }
    } else if (bi === 0) { // 방화대교: 540m 오렌지레드 3경간 연속 아치 트러스
      truss(sm - 270, sm + 270, deckY + 0.3, s => { const d = Math.abs(s - sm); return d <= 90 ? deckY + 16 + 32 * Math.cos(d / 90 * 1.57) : deckY + 6 + 10 * (0.5 + 0.5 * Math.cos(Math.min(1, (d - 90) / 180) * 3.14)); }, hw - 0.7, 0xc84628, 15, 1, 1);
    } else if (bi === 4) { // 성산대교: 다경간 반달(초승달) 강철 아치 리브 + 방사형 브레이싱
      const cl = dBot - waterY - 2, yl = p => waterY + 1.4 + cl * (p ** 0.72), yu = p => dBot - 4.2 + 3.2 * p;
      run(U.sa + 24, U.sb - 132, 120, s0 => {
        for (const sg of S) for (let i = 0; i < 12; i++) {
          const t0 = i / 12, t1 = (i + 1) / 12, sa = s0 + 120 * t0, sb = s0 + 120 * t1, lt = sg * (hw - 1.2), p0 = 4 * t0 * (1 - t0), p1 = 4 * t1 * (1 - t1);
          const L0 = pt(sa, lt, yl(p0)), L1 = pt(sb, lt, yl(p1)), U0 = pt(sa, lt, yu(p0)), U1 = pt(sb, lt, yu(p1));
          Ap(L0, L1, 1, 1.1, W); Ap(U0, U1, 0.65, 0.7, W); as(L0, pt(sa, lt, dBot), 0.4, W); as(i & 1 ? U0 : L0, i & 1 ? L1 : U1, 0.35, W); gl(L0, L1, -0.55, lc((sa + sb) * 0.5));
        }
      });
    } else if (bi === 7) arch(sm - 78, sm + 78, 34, 0xbd262f, 16, 2.8, 1);
    else if (bi === 5) { arch(sm - 122, sm, 24, W); arch(sm, sm + 122, 24, W); }
    else if (bi === 24) arch(sm - 90, sm + 90, 36, W, 16, 3.4);
    // 노들섬 남쪽 수로에만 백색 아치. 공식 전경 nodeul.org/about/ 및 지형 기준, 간격과 높이는 추정.
    else if (bi === 11) { for (const sg of S) run(16, 400, 64, s => arch(s, s + 64, 12, W, 10, 0, false, sg*13.6)); }
    else if (bi === 12) { // 동작대교: 6연속 아치 + 4호선 중앙트러스 + 남단 노을,구름카페
      run(U.sa + 60, U.sb - 172, 132, s0 => arch(s0, s0 + 132, 20, ST));
      railBed(dk(U), 4.4, 0.85, 2.4); truss(U.sa + 40, U.sb - 40, deckY + 0.9, () => deckY + 4.2, 4.4, ST, 14);
      const sC = U.sa + 44;
      for (const sg of S) {
        const [cx, , cz] = pt(sC, sg * (hw + 5.2), 0);
        for (const [P, y0, y1, r, c] of [[Dp, waterY - 4 - deckY, -1.5, 4, CD], [Dp, -1.5, 3.5, 5.5, cS], [Ap, 3.5, 11.8, 5.3, ST], [Ap, 11.8, 13.4, 6.5, W], [Gp, 4.6, 7.2, 5.5, 0xffc770], [Gp, 8.4, 10.6, 5.5, 0xffd68c]]) oct(P, cx, cz, deckY + y0, deckY + y1, r, c);
        Dp(pt(sC, sg * hw, deckY + 0.4), pt(sC, sg * (hw + 4.5), deckY + 0.4), 3.6, 1.2, cS, 1);
      }
    } else if (bi === 16) truss(sm - 180, sm + 180, deckY + 0.3, s => { const d = Math.min(Math.abs(s - sm + 60), Math.abs(s - sm - 60)); return deckY + 7.5 + 10.5 * Math.exp(-d * d / 1450); }, hw - 0.7, 0x6ba699, 15, 1, 1);
    else if (bi === 15) { railBed(dk(U), 5.4, 0.45, 2.8); truss(U.sa + 36, U.sb - 36, deckY + 0.5, () => deckY + 10.5, 5.5, ST, 15, 1, 1); }
    else if (bi === 10) run(U.sa + 30, U.sb - 132, 112, s0 => truss(s0, s0 + 112, deckY + 0.2, s => deckY + 7.5 + 6.5 * Math.cos((s - s0 - 56) / 56 * 1.45), hw - 0.6, WD, 14, 1));
    else if (bi === 6 || bi === 1) truss(U.sa + 26, U.sb - 26, deckY + 0.2, () => deckY + 10, hw - 0.6, bi === 6 ? ST : C, 15, 1);
    else if (bi === 23) for (const sg of S) vp(Dp, sm, sg * (hw + 2.2), deckY - 1.2, deckY, 5, 26, cS, 5.2, 26);
  });

  // 아스팔트,황색복선 중앙선,백색점선 차선,보도 절차 텍스처 (x<8 순백 = 정점색 콘크리트/교각 공용)
  let deckTex = null;
  if (typeof document !== 'undefined') {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
    const g = cv.getContext('2d');
    // 아스팔트는 지상 청크 도로와 같은 톤(접속부 이음새 제거), 차선은 서울 일반도로 규격에 가깝게 6 m 칠,14 m 띄움(텍스처 v 1 = 20 m)
    for (const [c, w, xs] of [['#fff', 8, [0]], ['#a9abb3', 120, [8]], ['#34383f', 100, [18]], ['#6c6f78', 1, [17, 118]], ['#d9dbe0', 1, [20, 116]], ['#e3b23a', 1, [66, 69]]]) { g.fillStyle = c; xs.forEach(a => g.fillRect(a, 0, w, 256)); }
    g.fillStyle = '#d9dbe0'; for (const a of [34, 50, 85, 101]) g.fillRect(a, 40, 1, 77);
    // A second 120 px strip for Hangang Bridge, four lanes per direction.
    g.drawImage(cv,0,0,128,256,128,0,128,256);
    g.fillStyle = '#34383f'; g.fillRect(150,0,92,256);
    g.fillStyle = '#e3b23a'; for (const a of [189,202]) g.fillRect(a,0,1,256);
    g.fillStyle = '#d9dbe0'; for (const a of [160,170,180,211,221,231]) g.fillRect(a,40,1,77);
    deckTex = new THREE.CanvasTexture(cv);
    deckTex.wrapS = deckTex.wrapT = THREE.RepeatWrapping; deckTex.colorSpace = THREE.SRGBColorSpace; deckTex.anisotropy = 4;
  }

  const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, vertexColors: true, roughness: 0.94, metalness: 0.02, envMapIntensity: 0.25 }); // 청크 도로 mats.road와 같은 반사(r .94, mt .02, ev .25)
  const accentMat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: new THREE.Color(0xffe4b8), emissiveIntensity: 0, roughness: 0.42, metalness: 0.36 });
  const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const fountainMat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: 0.85 } },
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: _hanWater?.ff || 'void main(){gl_FragColor=vec4(1.);}',
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });

  const addM = (g, m, o) => { if (!g) return null; const x = Object.assign(new THREE.Mesh(g, m), o); group.add(x); return x; };
  addM(Dg(), deckMat, { receiveShadow: true });
  addM(Ag(), accentMat);
  const lightMesh = addM(Gg(), lightMat, { name: 'han-bridge-lights', visible: false });
  const fountainMesh = addM(fountainGeo, fountainMat, { name: 'banpo-rainbow-fountain', visible: false, renderOrder: 2 });
  scene.add(group); warmHidden(lightMesh); warmHidden(fountainMesh);

  let disposed = false;
  return {
    group, bridgeCount: HAN_BRIDGES.length, litBridgeCount: litN, lightMesh, fountainMesh, deckHeightAt, spine: pts, waterY, // spine [x, z, 폭]: public/swim 한강 판정
    dispose() {
      if (disposed) return;
      disposed = true;
      group.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
      [deckTex, waterMat, deckMat, accentMat, lightMat, fountainMat].forEach(x => x?.dispose());
      scene.remove(group);
    },
    update(elapsed, sunDir, todId, lowSpec = false) {
      const u = waterMat.uniforms, night = todId === 'night', dusk = todId === 'sunset', lv = lowSpec ? 0 : night ? 1 : dusk ? 0.55 : 0;
      u.uF.value.set(elapsed, dusk ? 1.85 : night ? 0.6 : 1.05, lv); fountainMat.uniforms.uT.value = elapsed;
      if (lightMesh) { lightMesh.visible = lv > 0; lightMat.color.setScalar(night ? 1 : 0.72); }
      if (fountainMesh) { fountainMesh.visible = lv > 0; fountainMat.uniforms.uA.value = night ? 0.86 : 0.56; }
      if (sunDir) u.uL.value.copy(sunDir);
      const pal = night ? [0x071324, 0x102542, 0x1c365c, 0x8ab2eb, 0.14] : dusk ? [0x2c3644, 0x41505f, 0xa9b0bc, 0xffd280, 0.08] : [0x3a5f62, 0x52787a, 0xb3c8d2, 0xfff7e2, 0]; // 낮: 실제 한강처럼 탁한 청회녹색(예전 남색은 바다 같았음)
      for (let i = 0; i < 4; i++) u.uC.value[i].setHex(pal[i]);
      accentMat.emissiveIntensity = pal[4];
    },
  };
}

export function deckHeightAt(x, z, curY = Infinity, maxStep = 2.8) {
  return bridgeSurfaceAt(x,z,1,curY+maxStep) ?? -Infinity;

}

// [JS-DIET 호환] main.js가 world-static.json의 교량 이름을 넘기지만, Push8 구현은 HAN_BRIDGES 이름을 직접 사용하므로 무시한다.
export function setHanBridgeNames() {}
