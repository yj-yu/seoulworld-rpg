// Web Worker: 500m 바이너리 청크 오프스레드 지오메트리 빌더 (Zero-copy Transferable, 무의존 경량 코어)
import earcut from './earcut.js';
import {
  decodeChunk, decodeTerrainTile,
  BFLAG_FILL, RFLAG_BRIDGE, RFLAG_ONEWAY, RFLAG_BUSLANE,
  RFLAG_CONT0, RFLAG_CONT1, RFLAG_LAYER_SHIFT, RFLAG_LAYER_MASK, RFLAG_EXPLICIT,
  FACADE_PILOTI, FACADE_GABLE, FACADE_HIP,
  unpackRoofIndex, rnd, procGlass, quadFlip, quadH, eraPalette, eraNoCurtain,
} from './chunk-decode.js';
import { windowBuildingSeed, windowUvOffset } from './night-windows.js';
const { min, max, hypot, round, abs, floor: fl, ceil, sin: Msin, cos: Mcos, PI } = Math, INF = 1e9;
const clamp = (v, a, b) => max(a, min(b, v)), seq = n => [...Array(n + 1).keys()];
const lin = c => c.map(v => v ** 2.2), mul = (c, k) => c.map(v => v * k);
const hitC = (A, x, z) => A.find(c => (x - c[0]) ** 2 + (z - c[1]) ** 2 < c[2]);
const overlaps = (x0, z0, x1, z1, ax, az, bx, bz) => x1 >= ax && x0 <= bx && z1 >= az && z0 <= bz;
const sdir = (ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L = hypot(dx, dz), q = L || 1; return [dx / q, dz / q, L]; };
const dst = (a, b) => hypot(a[0] - b[0], a[1] - b[1]), mix = (a, b, t) => a + (b - a) * t;
const lp = (a, b, t, d = 1) => [a[0] + (b[0] - a[0]) * t / d, a[1] + (b[1] - a[1]) * t / d];
const eachPt = (A, f) => A.every((x, i) => i & 1 || f(x, A[i + 1]));
const mkC = (pts, x0, z0, x1, z1, top, o) => ({ pts, x0, z0, x1, z1, top, ...o });
const bMid = b => [(b[0] + b[3]) * .5, (b[1] + b[4]) * .5, (b[2] + b[5]) * .5];
let I = { hanBridges: [], roofPalette: [], bldgColors: [], treeClear: [] }, activeTiles = [], TB = [], PALETTE, PROFILE, KC, AR, SM;

function polyBB(P, ax = 1, az = 0) {
  let x0 = INF, z0 = INF, x1 = -INF, z1 = -INF;
  for (let i = 0; i < P.length; i += 2) {
    const x = P[i] * ax + P[i + 1] * az, z = -P[i] * az + P[i + 1] * ax;
    x0 = min(x0, x); x1 = max(x1, x); z0 = min(z0, z); z1 = max(z1, z);
  }
  return [x0, z0, x1, z1];
}
function hanHit(x, z, ux, uz, m) {
  for (const b of I.hanBridges) {
    if (x < b.x0 || x > b.x1b || z < b.z0 || z > b.z1b || m != 3 && abs(ux * b.ux + uz * b.uz) <= (m == 1 ? .3 : .72)) continue;
    const px = x - b.x1, pz = z - b.z1, s = px * b.ux + pz * b.uz, sA = b.sA ?? b.s0, sB = b.sB ?? b.s1;
    if (abs(px * b.nx + pz * b.nz) > b.w * .5 + [s > b.sw0 + 120 && s < b.sw1 - 120 ? 8 : -.5, 10, 18, 2.2][m]) continue;
    if (!(m & 1)) { if (s >= sA + 4 && s <= sB - 4) return 1; continue; }
    const { D, sa, sb } = b, mg = m == 3 ? 4 : 16;
    if (D == null || s < sA - mg || s > sB + mg) continue;
    const sc = clamp(s, sA, sB), r = (y0, y1, a, e) => y0 + (y1 - y0) * (sc - a) / max(1e-6, e - a);
    return sc <= sa ? r(b.yA, D, sA, sa) : sc >= sb ? r(D, b.yB, sb, b.sB) : D;
  }
  return null;
}
function sampleT(t, x, z, cov, cl) {
  let fx = (x - t.x0) / t.cell, fz = (z - t.z0) / t.cell, nx = t.n || t.nx, nz = t.n || t.nz;
  if (cov) { fx = round(fx); fz = round(fz); return fx >= 0 && fz >= 0 && fx < nx && fz < nz ? t.cover[fz * nx + fx] : null; }
  const e = KC[2];
  if (cl) fx = clamp(fx, 0, nx - e), fz = clamp(fz, 0, nz - e);
  else if (fx < 0 || fz < 0 || fx > nx - e || fz > nz - e) return null;
  const i = fl(fx), j = fl(fz), u = fx - i, v = fz - j, H = t.heights, o = j * nx + i;
  return quadH(H[o], H[o + 1], H[o + nx], H[o + nx + 1], u, v, quadFlip(H, t.cover, o, nx));
}
function ht(x, z, cov) {
  for (let k = 0; k <= activeTiles.length; k++) {
    const t = k < activeTiles.length ? activeTiles[k] : I.overview, v = t && sampleT(t, x, z, cov, k == activeTiles.length);
    if (v != null) return v;
  }
  return 0;
}

function geo(d) {
  const p = [], n = [], c = [], u = [], i = [], dt = d === undefined ? null : [];
  const t = (a, b, e) => {
    const A = a * 3, B = b * 3, C = e * 3,
      ax = p[B] - p[A], ay = p[B + 1] - p[A + 1], az = p[B + 2] - p[A + 2],
      bx = p[C] - p[A], by = p[C + 1] - p[A + 1], bz = p[C + 2] - p[A + 2],
      f = (ay * bz - az * by) * n[C] + (az * bx - ax * bz) * n[C + 1] + (ax * by - ay * bx) * n[C + 2];
    f && i.push(a, f < 0 ? e : b, f < 0 ? b : e); // f == 0: zero area (or normal in its plane) → nothing to draw
  };
  return {
    p, t,
    v: (x, y, z, nx, ny, nz, col, D = d, s = .06, w = .06) => (p.push(x, y, z), n.push(nx, ny, nz), c.push(...col), u.push(s, w), dt?.push(D), p.length / 3 - 1),
    q: (a, b, e, f) => (t(a, b, e), t(a, e, f)),
    k: tr => {
      if (!i.length) return null;
      const mk = (v, T = Float32Array) => { const a = new T(v); tr.push(a.buffer); return a; }, pos = mk(p);
      const b = [INF, INF, INF, -INF, -INF, -INF]; let k = 0, r = 0;
      for (; k < pos.length; k++) { const j = k % 3; b[j] = min(b[j], pos[k]); b[j + 3] = max(b[j + 3], pos[k]); }
      const [cx, cy, cz] = bMid(b);
      for (k = 0; k < pos.length; k += 3) r = max(r, hypot(pos[k] - cx, pos[k + 1] - cy, pos[k + 2] - cz));
      return { pos, norm: mk(n), col: mk(c), uv: mk(u), idx: mk(i, Uint32Array), bs: [cx, cy, cz, r], detail: dt && mk(dt) };
    },
  };
}

function quad(B, V, nx, ny, nz, c, d) {
  const I = V.map(([x, y, z, u, w]) => B.v(x, y, z, nx, ny, nz, c, d, u, w));
  if (V[3]) B.q(I[0], I[1], I[2], I[3]); else B.t(I[0], I[1], I[2]);
}
const wq = (B, xa, za, xb, zb, y0, y1, nx, nz, c, d, u1, v0, v1 = v0, u0) =>
  quad(B, [[xa, y0, za, u0, v0], [xb, y0, zb, u1, v0], [xb, y1, zb, u1, v1], [xa, y1, za, u0, v1]], nx, 0, nz, c, d);

function box(B, cx, y, cz, w, h, d, c, ux = 1, uz = 0, det) {
  const C = rect4(cx, cz, w / 2, d / 2, ux, uz), N = [-uz, ux, ux, uz, uz, -ux, -ux, -uz], y1 = y + h;
  for (let k = 0; k < 4; k++) {
    const a = ((5 - k) & 3) * 2, b = ((4 - k) & 3) * 2;
    wq(B, C[a], C[a + 1], C[b], C[b + 1], y, y1, N[k * 2], N[k * 2 + 1], c, det);
  }
  const cp = (cy, ny, f) => quad(B, AR[0].map(i => [C[i * 2], cy, C[i * 2 + 1]]), 0, ny, 0, mul(c, f), det);
  cp(y1, 1, .8);
  if (det < 0) cp(y, -1, .56);
}

function inPoly(x, z, P, m = 0) {
  let inside = false;
  for (let n = P.length >> 1, i = 0, j = n - 1; i < n; j = i++) {
    const xi = P[i * 2], zi = P[i * 2 + 1], xj = P[j * 2], zj = P[j * 2 + 1];
    if ((zi > z) != (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
    if (m && segDist(x, z, xi, zi, xj, zj) < m) return false;
  }
  return inside;
}

function grid25() {
  const m = {}, f = x => fl(x / 25), S = KC[1];
  return [
    (ax, az, bx, bz, o, p = 0) => {
      for (let i = f(min(ax, bx) - p); i <= f(max(ax, bx) + p); i++)
        for (let j = f(min(az, bz) - p); j <= f(max(az, bz) + p); j++) (m[i * S + j] ||= []).push(o);
    },
    (x, z) => m[f(x) * S + f(z)] || [],
  ];
}

// 이웃 청크 간선 (init haloRoads), 첫 사용 때 25 m 격자로 색인
let HG = null; // init은 워커마다 한 번(streamer), 다시 보낼 일이 생기면 여기서 비울 것
// 구간 목록 H([ax, az, bx, bz, 반폭] 5개씩)의 25 m 격자 판정, own: [px, pz, ux, uz, 반폭] 주면 이 길 자신이 이웃 청크로 이어지는 구간(나란하고 중심선 3 m 안, 더 넓지 않음)은 뺀다
const segHits = (H, pd) => {
  const [add, at] = grid25();
  for (let i = 0; i < H.length; i += 5) add(H[i], H[i + 1], H[i + 2], H[i + 3], i, H[i + 4] + pd);
  return (x, z, pad, own) => at(x, z).some(i => segDist(x, z, H[i], H[i + 1], H[i + 2], H[i + 3]) < H[i + 4] + pad && !(own &&
    abs((H[i + 2] - H[i]) * own[2] + (H[i + 3] - H[i + 1]) * own[3]) > .85 * hypot(H[i + 2] - H[i], H[i + 3] - H[i + 1]) &&
    H[i + 4] < own[4] + .3 && segDist(own[0], own[1], H[i], H[i + 1], H[i + 2], H[i + 3]) < 3));
};
// 바이트 상쇄: haloHit은 if 안 || 사슬에서만 쓰여(참,거짓만) ?.length > 0 → ?.length 같은 동작
const haloHit = (x, z, pad) => I.haloRoads?.length && (HG ||= segHits(I.haloRoads, 12))(x, z, pad);

let _st = 0;
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
  const t = _st = L ? clamp(((x - ax) * dx + (z - az) * dz) / L, 0, 1) : 0;
  return hypot(x - ax - t * dx, z - az - t * dz);
}

const sl = (P, i) => dst(P[i], P[i - 1]);
function segN(P, i) {
  const a = P[i ? i - 1 : 0], b = P[i + 1 < P.length ? i + 1 : i], [ux, uz] = sdir(a[0], a[1], b[0], b[1]);
  return [-uz, ux];
}
const rect4 = (x, z, a, b, ux, uz) => PROFILE[9].flatMap(([s, t]) => [x + s * a * ux - t * b * uz, z + s * a * uz + t * b * ux]);

function buildChunkMesh(buf, lod, skip, nbBufs, xw) {
  const isNear = lod == 'near', ch = decodeChunk(buf), noWallDetail = 1e4;
  const wallB = geo(noWallDetail), glassB = geo(), shopB = geo(), detB = geo(noWallDetail), roadB = geo(0);
  const dbox = (...a) => box(detB, ...a), yAt = (Y, i, x, z) => Y[i] ?? ht(x, z) + Y;
  const ribbon = (P, w, dy, col, det, jFn, off = 0, uvS = .2, u0 = 0) => {
    const hw = w * .5, cols = dy[0] != null ? 1 : w > 16 ? 4 : w > 7 ? 2 : 1;
    let prev = -1, arc = 0;
    for (let i = 0; i < P.length; i++) {
      if (i) arc += sl(P, i);
      const [nx, nz] = segN(P, i), [px, pz] = P[i], row0 = roadB.p.length / 3;
      for (let k = 0; k <= cols; k++) {
        const frac = 1 - 2 * k / cols, d = off + hw * frac, vx = px + nx * d, vz = pz + nz * d;
        roadB.v(vx, yAt(dy, i, vx, vz), vz, 0, 1, 0, [col[0], jFn ? jFn(vx, vz, i) : det >= 10 ? 1 : col[1], col[2]],
          det, det == 1 ? (1 + frac * uvS) * hw + u0 : hw * frac * uvS, arc * abs(uvS));
      }
      if (prev >= 0) for (let k = 0; k < cols; k++) roadB.q(prev + k + 1, row0 + k + 1, row0 + k, prev + k);
      prev = row0;
    }
  };
  const cap = (P, y, ny, c, d, T = earcut(P)) => {
    const o = wallB.p.length / 3;
    for (let i = 0; i < P.length >> 1; i++) wallB.v(P[i * 2], y, P[i * 2 + 1], 0, ny, 0, c, d);
    for (let t = 0; t < T.length; t += 3) wallB.t(o + T[t], o + T[t + 1], o + T[t + 2]);
    return T;
  };
  const extrude = (P, ys, prof, col, det = -1) => {
    for (let e = 0; e + 1 < prof.length; e++) {
      const [oa, ya] = prof[e], [ob, yb] = prof[e + 1];
      const [ny, n0] = sdir(oa, ya, ob, yb), no = -n0;
      let prev = -1, arc = 0;
      for (let i = 0; i < P.length; i++) {
        if (i) arc += sl(P, i);
        const [nx, nz] = segN(P, i), [px, pz] = P[i];
        const fnx = nx * no, fnz = nz * no, sh = mul(col, .72 + .16 * ny + .1 * abs(fnx));
        const V = (o, y, u) => { const x = px + nx * o, z = pz + nz * o; return roadB.v(x, yAt(ys, i, x, z) + y, z, fnx, ny, fnz, sh, det, u, arc); };
        const va = V(oa, ya, 0), vb = V(ob, yb, 1);
        if (prev >= 0) roadB.q(prev, prev + 1, vb, va);
        prev = va;
      }
    }
  };
  const hcx0 = ch.tx * 500, hcz0 = ch.tz * 500;
  // 이웃 청크(nbBufs)의 차도(동네길 이상, 교량 제외), 이 청크 길이 경계 밖으로 뻗기도 해서 범위로 자르지 않는다
  const nbS = [];
  if (isNear) for (const b of nbBufs || []) for (const { c, flags, w, pts: Q } of decodeChunk(b).roads) if (c <= 4 && !(flags & RFLAG_BRIDGE))
    for (let j = 2; j < Q.length; j += 2) nbS.push(Q[j - 2], Q[j - 1], Q[j], Q[j + 1], w * .5);
  const nbHit = segHits(nbS, 6);
  const maskHan = I.hanBridges.some(b => overlaps(hcx0 - 120, hcz0 - 120, hcx0 + 620, hcz0 + 620, b.x0, b.z0, b.x1b, b.z1b));
  const ways = [], [gAdd, gAt] = grid25();
  for (const r of ch.roads) {
    const pts = [], f = r.flags;
    for (let i = 0; i < r.pts.length; i += 2) pts.push([r.pts[i], r.pts[i + 1]]);
    let parts = [pts];
    if (maskHan && r.c != 8 && pts.length > 1) {
      const m = r.c > 4 ? 2 : 0; let run = []; parts = [];
      const fls = () => { if (run.length > 1) parts.push(run); run = []; };
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], [ux, uz, L] = sdir(...a, ...b), n = max(1, ceil((L || 1) / 8));
        // 간선은 상판이 지면 위로 나온 곳부터만 지운다: 끝단 지중 매입 구간(최대 40 m)에서 지상 도로가 사라져 풀밭 틈이 보이던 문제
        const hit = p => { if (!hanHit(p[0], p[1], ux, uz, m)) return false; if (m) return true; const y = hanHit(p[0], p[1], ux, uz, 3); return y == null || y >= ht(p[0], p[1]) - .25; };
        let prev = a, ph = hit(prev);
        if (i == 1 && !ph) run.push(prev);
        for (let k = 1; k <= n; k++) {
          const cur = lp(a, b, k, n), h = hit(cur);
          if (h != ph) {
            let lo = 0, hi = 1, j = 6;
            for (; j--; ) { const md = (lo + hi) * .5; if (hit(lp(prev, cur, md)) == ph) lo = md; else hi = md; }
            const cp = lp(prev, cur, ph ? hi : lo);
            if (ph) run = [cp]; else run.push(cp), fls();
          }
          if (!h) run.push(cur);
          prev = cur; ph = h;
        }
      }
      fls();
    }
    for (const p of parts) ways.push({ c: r.c, w: r.w, f, b: !!(f & RFLAG_BRIDGE), o: f >> 1 & 1, u: f & RFLAG_BUSLANE, v: f < 128 && f & 8, pts: p });
  }
  if (isNear) ways.forEach((r, wi) => {
    if (r.c > 7) return;
    const P = r.pts, hw = r.w * .5, pad = hw + (r.c <= 4 && !r.b ? 14 : 7);
    for (let i = 0; i + 1 < P.length; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1], [ux, uz] = sdir(ax, az, bx, bz);
      gAdd(ax, az, bx, bz, [ax, az, bx, bz, hw, ux, uz, wi, r.c, +r.b], pad);
    }
  });
  const onRoad = (x, z, pad = 0, mc = 7, skp = -2) =>
    gAt(x, z).some(s => s[8] <= mc && (skp < -1 || !s[9] && s[7] !== skp) && segDist(x, z, s[0], s[1], s[2], s[3]) < s[4] + pad);
  const coll = [], veto = [], aroof = [], DQ = [], atCh = a => ch.tx == a[0] && ch.tz == a[1];
  const hanok = TB[19]?.[ch.tx + ',' + ch.tz];
  let bIdx = -1;
  // 준공연도 연대,구조(public/data/bldg-era.bin을 메인이 푼 Map, 건물 순서대로 1바이트). 청크 건물 수가 다르면 쓰지 않음(src/building-era.js eraRows와 같은 규칙)
  let ERA = I.bldgEra?.get(ch.tx + ',' + ch.tz); if (ERA?.length != ch.buildings.length) ERA = 0;
  const street = (x, z, p, skp) => onRoad(x, z, p, 4, skp);
  const [bgAdd, bgAt] = grid25(), inB = (x, z, S, H) => bgAt(x, z).some(Q => Q !== S && !(Q.h < H) && inPoly(x, z, Q));
  const inR = (x, z, r, S) => [-r, 0, r].some(a => [-r, 0, r].some(b => inB(x + a, z + b, S)));
  if (isNear) for (const { pts: Q, h } of ch.buildings) { Q.h = h; bgAdd(...polyBB(Q), Q); }
  const ST = PROFILE[6], PG0 = PROFILE[7], TR0 = PROFILE[8], RP = PROFILE[15];
  for (const b of ch.buildings) {
    bIdx++;
    const { h, k, flags, pts: P } = b, isFill = !!(flags & BFLAG_FILL), n = P.length >> 1;
    if (n < 3) continue;
    if (hanok?.length == ch.buildings.length && hanok[bIdx] == 1 && h <= 5.5) { veto.push(bIdx); continue; }
    let gmin = INF, gmax = -INF, gsum = 0, cx = 0, cz = 0, s = 0, bl = 0, ax = 0, az = 0, EL = [];
    const [x0, z0, x1, z1] = polyBB(P);
    for (let i = 0; i < n; i++) {
      const x = P[i * 2], z = P[i * 2 + 1], g = ht(x, z);
      gmin = min(gmin, g); gmax = max(gmax, g); gsum += g; cx += x; cz += z;
      const j = (i + 1) % n, [ex, ez, L] = sdir(x, z, P[j * 2], P[j * 2 + 1]);
      s += x * P[j * 2 + 1] - P[j * 2] * z;
      gmin = min(gmin, ...seq(8).map(t => ht(x + (P[j * 2] - x) * t / 8, z + (P[j * 2 + 1] - z) * t / 8)));
      EL[i] = L; if (L > bl) { bl = L; ax = ex; az = ez; }
    }
    const [a0, w0, a1, w1] = polyBB(P, ax, az);
    cx /= n; cz /= n;
    const bA = (x1 - x0) * (z1 - z0), bM = min(x1 - x0, z1 - z0);
    const rR = (a, b) => rnd(round(a), round(b)), hr = (a, b) => rR(cx * a, cz * b);
    const inP = (x, z, m) => inPoly(x, z, P, m);
    const tv = (i, f) => [mix(cx, P[i * 2], f), mix(cz, P[i * 2 + 1], f)];
    const cb = (pts, x, z, r, y, o) => coll.push(mkC(pts, x - r, z - r, x + r, z + r, y, { ...o, bx: x0, bz: z0 }));
    const cl = atCh(ST[0]) && z0 >= ST[0][2] && z1 <= ST[0][3] && z1 >= ST[0][4] ? ST.slice(1).find(([a, b, c, d]) => x0 >= a && x1 <= b && z1 - z0 > c && z1 - z0 < d)?.[4] : 0;
    if (cl) {
      const ry = gmax + cl, rc = PALETTE[cl == 4 ? 1 : 2], ori = s < 0 ? -1 : 1;
      cap(P, ry, -1, rc, undefined, cap(P, ry + .3, 1, rc));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = P[i * 2], az = P[i * 2 + 1], bx = P[j * 2], bz = P[j * 2 + 1], [ux, uz, L] = sdir(ax, az, bx, bz);
        if (L >= .05) wq(wallB, ax, az, bx, bz, ry, ry + .3, ori * uz, -ori * ux, rc);
      }
      for (let z = z0 + 8; z < z1 - 5; z += isNear ? 16 : 32) {
        let lo = INF, hi = -INF;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const az = P[j * 2 + 1], bz = P[i * 2 + 1];
          if ((az > z) != (bz > z)) { const x = mix(P[j * 2], P[i * 2], (z - az) / (bz - az)); lo = min(lo, x); hi = max(hi, x); }
        }
        if (hi - lo < 1) continue;
        for (const f of cl == 6 ? AR[10] : [.5]) {
          const x = mix(lo, hi, f);
          if (!inP(x, z)) continue;
          const y = ht(x, z) - .2;
          box(wallB, x, y, z, .4, ry - y, .4, PALETTE[3]);
          if (isNear) coll.push(mkC(rect4(x, z, .2, .2, 1, 0), x - .2, z - .2, x + .2, z + .2, ry));
        }
      }
      continue;
    }
    const palaceGate = atCh(PG0) && abs(cx + PG0[2]) < 2 && abs(cz + PG0[3]) < 2 &&
      abs(x1 - x0 - PG0[4]) < 1 && abs(z1 - z0 - PG0[5]) < 1;
    const gc = ht(cx, cz), base = gmin - 1.2, top = max(min(gsum / n, gc) + h, gmax + 2.6);
    const r = hr(3, 3), r2 = rR(cz * 5, cx * 2), norm = !palaceGate && !isFill, jt = x => .93 + x * .14;
    const ov = norm && hitC(I.bldgColors, cx, cz), os = i => ov.slice(i, i + 3);
    const era = ERA ? ERA[bIdx] : 0;
    const glass = ov ? ov[12] == 4 : norm && procGlass(flags, k, eraNoCurtain(era) ? 0 : h, r2); // 높이 0: 절차적 유리 규칙(h ≥ 20, 40)만 끄고 데이터 유리 플래그는 그대로
    const pal = glass ? TB[0] : norm && eraPalette(TB[18], era, k) || TB[2][k] || TB[2][0];
    const roofIdx = unpackRoofIndex(flags), rp = roofIdx && I.roofPalette[roofIdx];
    const roofIsGiwa = palaceGate || (k == 2 && KC[0] >> roofIdx & 1);
    const gA = (a1 - a0) / 2, gB = (w1 - w0) / 2, wm = w0 + gB, gw = roofIsGiwa && !palaceGate && h <= 8 && abs(s) > 6.4 * gA * gB && gA >= gB && gB <= 5 && gB >= 1.5;
    const tw = (hr(17, 19) - .5) * -.04, tv0 = jt(r2), ac0 = ov && os(9), dm = ov ? ov[13] : 0;
    const wc = ov ? os(3) : lin(palaceGate ? PALETTE[4] : gw ? PALETTE[15].map(v => v - r * .05) : pal[fl(r * pal.length)].map((v, i) => clamp(v * tv0 + (i - 1) * tw, 0, 1)));
    const ovDet = ov && ov[12] < 4 ? (5 + ov[12]) * 1e3 : 0;
    let rc = ov && ov[6] >= 0 ? os(6) : lin(palaceGate ? PALETTE[5] : rp ? rp.map(v => min(1, v * jt(hr(7, 7)))) : TB[3][k == 2 && r > .35 ? 1 + fl(rnd(round(cz), 7) * 2) : r > .7 ? 3 : 0]);
    const W = glass && isNear ? glassB : wallB, b0w = PROFILE[12][k];
    const bay = glass || k == 6 && h >= 12 ? 1.6 : b0w < 0 ? -b0w : b0w * (.8 + .35 * hr(13, 13));
    const floor = glass ? 3.8 : PROFILE[3][k], h9 = h >= 9 && h < 20;
    // 단층(3 m 이상, 30 m2 넘는) 길가 건물도 1층 가게 앞면: 위층 창 한 줄만 있으면 반쯤 묻힌 건물처럼 보였다 (왕십리동, 2026-12-12)
    const shopOK = !palaceGate && isNear && (h >= 6.5 || h >= 3 && abs(s) > 30 || k == 3 && abs(s) > 60) && (k & 3) > 1;
    const detailFacade = isNear && !isFill && !roofIsGiwa && h >= 6 && top - base > 6, dfN = detailFacade && !glass;
    const facadeTop = detailFacade ? top - .9 : top, facadeH = facadeTop - gc;
    const rows = max(1, round(facadeH / floor));
    const floorA = k == 2 && h < 6 && facadeH < 3.96 && facadeH > 2.4 ? floor : facadeH > floor * .6 ? facadeH / rows : floor;
    const slabW = k == 1 && h >= 15 && !glass && n >= 4 && gB > 2 && gA / gB >= 1.8 ? gB * 2 : 0;
    const balc = dfN && k == 1 && h >= 15;
    let hipRise = 0;
    const q4 = !glass && !isFill && n == 4, gable = q4 && k == 6 && isNear && h > 3 && h < 12;
    if ((gable || q4 && k == 2 && !roofIsGiwa && top - base > 6 && h9 && hr(5, 5) < .3) &&
      seq(3).every(i => { const a = i + 3 & 3, b = i + 1 & 3; return EL[i] >= 4 && abs((P[i * 2] - P[a * 2]) * (P[b * 2] - P[i * 2]) + (P[i * 2 + 1] - P[a * 2 + 1]) * (P[b * 2 + 1] - P[i * 2 + 1])) <= .17 * EL[a] * EL[i]; }))
      hipRise = min(gable ? 2 : 2.4, min(EL[0], EL[1]) * (gable ? .15 : .3));
    if (k == 2 && h < 15 && !hipRise && !roofIsGiwa && (r * 9 % 1 < .28 || roofIdx < 3)) rc = lin(TB[3][roofIdx % 2 + 1]);
    const piloti = dfN && k == 2 && r2 < .5 && h9;
    if (skip?.[bIdx >> 3] >> (bIdx & 7) & 1) {
      if (!ov && !glass && norm && !gw && !hipRise && !balc && !piloti) { if (isNear) coll.push(mkC(P, x0, z0, x1, z1, top, { k, gw })); aroof.push(bIdx, max(1, rc.reduce((a, v) => a * 64 + round(min(1, v) ** (1 / 2.2) * 63), 0))); continue; }
      veto.push(bIdx);
    }
    const lr = !hipRise && (k == 2 || k == 1 && h < 15) && h < 20, para = dfN && !hipRise && h >= 9; // 옥상 난간: 평지붕 9 m 이상 상자 건물 모두 (사무실, 상가도, 2026-12-12)
    let proceduralFacade = hipRise ? gable ? FACADE_GABLE : FACADE_HIP : 0;

    const lightV = windowUvOffset(windowBuildingSeed(cx, cz), k != 1 && k != 2 && (glass || k == 3 || k == 7));
    let per = 0, win = 0, sh = 0, q0 = DQ.length, PG, SG;
    for (let i = 0; i < n; i++) {
      let j = (i + 1) % n, xi = P[i * 2], zi = P[i * 2 + 1], xj = P[j * 2], zj = P[j * 2 + 1];
      const dx = xj - xi, dz = zj - zi, L = hypot(dx, dz);
      if (L < .05) continue;
      const ux = dx / L, uz = dz / L, ep = (t, o) => [xi + dx * t + nx * o, zi + dz * t + nz * o];
      let nx = uz, nz = -ux; if (s < 0) nx = -nx, nz = -nz;
      if (isNear && PROFILE[13].every(t => inB(...ep(t, -.2), P, h))) xi -= nx * .05, zi -= nz * .05, xj -= nx * .05, zj -= nz * .05;
      const shade = .9 + .1 * abs(nx);
      // 절차적 추정: 다세대/단독(k 2)의 창 한 칸도 안 되는 짧은 변(곡선,모따기 모서리를 쪼갠 1~1.5m 변, 1/4 표본 k 2 변 81만 중 약 12만)은 창 1칸이 변 폭에 눌려 실 같은 틈 창이 됨(survey 이화동 컷, A5az nit 1).
      //   그런 변은 창 칸 u를 정수로 끊지 않고 둘레 따라 이어서(per ~ per + L/bay), 이어진 짧은 변들(곡면 입면)에 창,벽돌이 끊김 없이 흐름
      // (bldg-d A5di) 짧은 변의 66%는 홀로 있는 모따기 모서리라 u를 정수 칸 끝(per)에서 시작하면 창(칸 u 0.17~0.83)이 모서리에서 잘림.
      //   → 정수 per에서 시작하는 짧은 변(홀로, 또는 이어진 곡면의 첫 변)은 칸 경계 가운데로(u0 = per − bays/2): 칸 경계 벽 ±0.17칸(±0.52m)만 보임. 이어진 곡면 변은 앞 변 끝 u를 그대로 이어감.
      //   짧은 변 문턱 0.5 → 0.34칸(1.03m): 그보다 긴 변(1.03~1.5m)은 가운데로 놓아도 양끝에 창 조각이 남으니 예전처럼 창 1칸(폭 0.68~0.98m, 틈 창 아님).
      //   per = u1(정수 칸 변 뒤 per 정수 유지, 예전 per += bays는 곡면 뒤 per가 소수로 남아 뒤 홀로 변 위치가 어긋남), 창 수(win)는 창 없는 짧은 변을 0으로(bays | 0)
      const bR = L / (k == 4 && nz < -.5 ? 1.6 : bay) * (gw + 1), bays = k == 2 && bR < .34 ? bR : max(1, round(bR)), u0 = bays % 1 ? per % 1 ? per : per - bays / 2 : round(per), u1 = per = u0 + bays;
      const edgeQuad = (B, a, b, o, y0, y1, c, ...r) => wq(B, ...ep(a, o), ...ep(b, o), y0, y1, nx, nz, c, ...r);
      const eq = (B, y0, y1, c, ...r) => wq(B, xi, zi, xj, zj, y0, y1, nx, nz, c, ...r);
      let lo = base;
      const pw = k == 2 && [2, 4].some(o => inB(...ep(.25, o)) && inB(...ep(.75, o)));
      if (shopOK && L >= 3 && !pw) {
        const mx = (xi + xj) * .5, mz = (zi + zj) * .5;
        const fr = (d, c = k == 3 ? 6 : 4, p = 2) => onRoad(mx + nx * d, mz + nz * d, p, c);
        if ((k != 2 || fr(4, 3) || fr(10, 3) || hr(11, 11) < .22) && (fr(4) || fr(10) || fr(16, 4, 1))) {
          let c = fl(rR(mx, mz) * 7);
          const sc = lin(TB[1][c]), eg = min(ht(xi, zi), ht(xj, zj)), G = eg > gc + 4.2 && eg < facadeTop - 4.3 ? eg : gc, st = min(G + 4.2, top - .6, facadeTop), b0 = max(base, G), sb = max(1, round(L / 4.5)), vb = (b0 - st) / 4.2 + 1 + lightV;
          if (k == 6) {
            eq(wallB, base, st - 1.1, PALETTE[7]); eq(wallB, st - 1.1, st, PALETTE[8]);
            for (let f = 1; f < sb; f++) edgeQuad(wallB, f / sb - .18 / L, f / sb + .18 / L, .03, base, st - 1.1, PALETTE[9]);
          } else {
            quad(shopB, [[xi, b0, zi, u0, vb], [xj, b0, zj, u0 + sb, vb], [xj, st, zj, u0 + sb, 1 + lightV], [xi, st, zi, u0, 1 + lightV]], nx, L / sb / 500, nz, sc);
            const sa = max(1.6 / L, .5 - 6 / L), sp = .2 - sa * .4;
            // 지방 벽돌 상가(scripts/patches/regional-walls.mjs r12Rg: 서울 상자 밖, 회청색 rb < −.075, 씨앗 해시 t45Sample(sd,−29,−31) < .6 = 씨앗 비트표 0x6578bc8,
            //   k=3은 lightV >> 10 = 씨앗 + 1이라 한 칸 민 표 0xcaf1790)로 셰이더가 벽돌로 바꾸는 건물엔 유리 외벽용 2~4층 색 가로 간판 없음
            if (k == 3 && L > 5.2 && r2 < .5 && !glass && !((abs(cx + 250) > 19050 || abs(cz - 700) > 15600) && wc[2] - wc[0] > .075 * (wc[0] + wc[1] + wc[2]) && 0xcaf1790 >> (lightV >> 10) & 1) && !seq(48).some(q => inB(...ep(sa + (1 - 2 * sa) * q / 48, .15)))) {
              (SG ||= []).push(i);
              for (let f = 1; f < 4 && f < rows - 1; f++) {
                const y = gc + (f + .8) * floorA, h = rR(mx * f, mz) * 7;
                const a = sa + h % 1 * sp, b = 1 - sa - rR(mz, mx * f) * sp;
                const D = b - a, g = rR(mz * f, mx) * 3, w = D * (.35 + g % 1 * .45);
                const e = a + D * .1 + (D * .8 - w) * fl(g) / 2;
                if (y <= max(...[a, b, (a + b) / 2].map(t => ht(...ep(t, .1)))) + 2.6) continue;
                c = (c + 1 + fl(h) % 6) % 7;
                edgeQuad(detB, a, b, .1, y, y + .4 * floorA, lin(TB[1][c]));
                edgeQuad(detB, e, e + w, .13, y + .08 * floorA, y + .32 * floorA, lin(TB[1][c % 6 > 2 ? 6 : 4]), noWallDetail, w * L, -2, -1);
              }
            }
            eq(wallB, base, b0, mul(wc, shade), 0);
          }
          lo = st;
          // 옥상 간판틀 판(2.4m) 앞면에 글자 줄(폭 70%,높이 1m, 판 앞 3cm), uv 표식(v -2~-1, u = 줄 길이 × 0.625)이라 벽 셰이더 글자가 정사각형 글자로 오려 냄(셰이더 수정 없음). 글자색 규칙은 판과 같음
          if (k == 3 && h >= 12 && h < 26 && n < 6 && r2 > .8) {
            const w = min(L * .6, 8), px = mx - nx * .6, pz = mz - nz * .6;
            if (eachPt(rect4(px, pz, w * .5, .1, ux, uz), (x, z) => inP(x, z) && !inB(x, z, P))) { dbox(px, top + .8, pz, w, 2.4, .2, sc, ux, uz); const q = w * .35, ex = px + nx * .13, ez = pz + nz * .13; wq(detB, ex - ux * q, ez - uz * q, ex + ux * q, ez + uz * q, top + 1.5, top + 2.5, nx, nz, lin(TB[1][c % 6 > 2 ? 6 : 4]), noWallDetail, q * 1.25, -2, -1); for (const f of AR[8]) dbox(px + ux * w * f, top, pz + uz * w * f, .15, .8, .15, TB[15]); }
          }
        }
      }
      const sideWall = pw || slabW > 0 && abs(dx * ax + dz * az) / L < .5 && L <= slabW * 1.25, nw = palaceGate || sideWall;
      const c0 = mul(wc, shade * (sideWall ? .94 : 1));
      const uLo = nw ? sideWall && c0[0] - c0[2] > (c0[0] + c0[1] + c0[2]) / 8 ? -.06 : .06 : u0, uHi = nw ? .06 : u1;
      const gi = W == wallB ? ht(xi, zi) : 0, gj = W == wallB ? ht(xj, zj) : 0, gL = min(gi, gj) || gc;
      const aoY = gc + 3.2, ao = detailFacade && lo == base && aoY < facadeTop - .5;
      const lb = ao && glass && h >= 20, fA = ao ? lb || .62 : 1, pil = ao && piloti;
      const wv = (j, y, f = 1) => W.v(j ? xj : xi, y, j ? zj : zi, nx, 0, nz, mul(c0, f), ovDet || (y - (j ? gj : gi)), j ? uHi : uLo, (f === true ? 1.26 : (y - gc) / floorA) + lightV);
      const A = pil ? -1 : wv(0, lo, fA), Bv = pil ? -1 : wv(1, lo, fA);
      let A2 = A, B2 = Bv;
      if (ao) {
        const y = min(pil ? gL + max(2.6, floorA * .77) : lb ? gc + 1.8 * floorA : aoY, facadeTop); // uphill piloti edge: never above the top band (an upside-down facade quad lay on it, 0 cm)
        A2 = wv(0, y); B2 = wv(1, y);
        if (pil) {
          proceduralFacade |= FACADE_PILOTI;
          const pc = mul(TB[12], shade), kc = mul(c0, .86);
          const cuts = L < 2.5 ? [L] : L > 9 ? [.8, L * .5 - .25, L * .5 + .25, L - .8, L] : [.8, L - .8, L];
          for (let c = 0, a, e = 0, j; e < 1; c++) {
            a = e; e = cuts[c] / L; j = c & 1 && [a, e].every(t => inP(...ep(t, -.8), .7)) && .8;
            edgeQuad(W, a, e, -j, lo, j ? facadeTop : y, c & 1 ? pc : kc, 2);
            if (j) for (const [t, sg] of [[a, 1], [e, -1]]) wq(W, ...ep(t, 0), ...ep(t, -j), lo, facadeTop, ux * sg, uz * sg, kc, 2);
          }
        } else W.q(A, Bv, B2, A2);
      }
      W.q(A2, B2, wv(1, facadeTop), wv(0, facadeTop));
      if (balc && !sideWall && L >= 6 && (m => seq(m).every(t => AR[4].every(o => !inB(...ep((.05 + t * (L - .1) / m) / L, o)))))(ceil(L * 2))) {
        const bc = wc.map((v, i) => min(1, v * .3 + (i > 1 ? .6 : .62)) * shade), bu = mul(bc, .6), q = .2 / L, m2 = ceil(L / 2);
        const ge = max(...seq(m2).map(t => (t = ep(t / m2, .2), ht(...t) + (street(...t, .1) ? 2.5 : 2.2))));
        let lb = 0, lt = 0;
        for (let f = 1; f < rows; f++) {
          const y0 = gc + f * floorA, y1 = y0 + 1.2;
          if (y1 > facadeTop - .2) break;
          if (y0 < ge) continue;
          lb ||= y1; lt = y1;
          edgeQuad(detB, q, 1 - q, .2, y0, y1, bc, 2);
          edgeQuad(glassB, 0, 1, .1, y1, min(y0 + floorA - .35, facadeTop), PALETTE[10], undefined, round(L / 1.6), .2, .96, 0);
          quad(detB, [ep(q, 0), ep(1 - q, 0), ep(1 - q, .2), ep(q, .2)].map(([x, z]) => [x, y0, z]), 0, -1, 0, bu, 2);
        }
        if (lb) {
          const sx = nx * .6, sz = nz * .6, pts = [xi, zi, xj, zj, xj + sx, zj + sz, xi + sx, zi + sz];
          coll.push(mkC(pts, ...polyBB(pts), lt, { lb, ledge: floorA }));
        }
      }
      if (detailFacade) {
        const cc = (dm & 1 ? ac0 : glass ? TB[11] : wc).map(v => min(1, v * (glass || ov ? 1 : 1.12)) * shade);
        eq(wallB, facadeTop, top, cc);
        if (dm) {
          const ac = mul(ac0, shade), ew = (a, b, o, y0, y1) => edgeQuad(wallB, a, b, o, y0, y1, ac);
          if (dm & 1) ew(0, 1, 0, top, top + 1.35);
          if (dm & 2 && h >= 18 && L >= 4) for (const f of AR[3]) { const y = gc + facadeH * f; if (y > gc + 5 && y + 1.1 < facadeTop) ew(0, 1, .05, y, y + 1.05); }
          if (dm & 4 && L >= 6) { const w = .55 / L, y = max(lo, gc + 4.2); for (const a of [0, 1 - w]) ew(a, a + w, .05, y, top); }
        }
        if (para) L < 1.2 && sh++, PROFILE[11].every(t => AR[6].every(o => inP(...ep(t, o)))) && P.every((v, i, _, d = (xi - v) * nx + (zi - P[i + 1]) * nz, t = (v - xi) * ux + (P[i + 1] - zi) * uz) => i & 1 || d < 1e-3 || d > .15 || t < 0 || t > L) && DQ.push([PROFILE[10].map(t => ep(t, -.05)), () => {
          const pts = AR[1].flatMap((t, i) => ep(t, i < 2 ? .01 : -.15)), t1 = top + 1, qP = [xi, zi, xj, zj, ...AR[5].flatMap(t => ep(t, -.15))];
          wq(detB, ...pts.slice(0, 4), top - .1, t1, nx, nz, cc);
          wq(detB, ...pts.slice(4), top, t1, -nx, -nz, cc);
          quad(detB, AR[2].map(i => [pts[i], t1, pts[i + 1]]), 0, 1, 0, mul(cc, 1.1 / shade));
          PG ? PG.pts.push(...qP) : coll.push(PG = mkC(qP, x0, z0, x1, z1, t1, { bx: x0, bz: z0, in: 1 }));
        }, top]);
      }
      win += nw ? 0 : bays | 0;
    }
    if (isNear && dm & 8 && inP(cx, cz, 4)) {
      const w = min(bM * .44, 14);
      dbox(cx, top + .7, cz, w, 2.2, .55, wc, ax, az);
      dbox(cx, top + 2.9, cz, w + .4, .35, .75, ac0, ax, az);
      for (const f of AR[7]) dbox(cx + ax * w * f, top, cz + az * w * f, .3, .7, .3, ac0);
    }
    if (sh >= n * .4) DQ.length = q0;
    if (!gw) cap(P, top, 1, rc, roofIsGiwa ? -noWallDetail : noWallDetail);

    const core = isNear && !isFill && !hipRise && bA > 250 && h >= 12 && n >= 4;
    if (core) {
      const oc = wc.map((v, i) => v * (i > 1 ? .9 : .88));
      if (slabW > 0) {
        const len = gA * 2, cores = max(1, round(len / 24)), cd = slabW * .55;
        for (let c = 0; c < cores; c++) {
          const a = a0 + len * (c + .5) / cores, ox = a * ax - wm * az, oz = a * az + wm * ax;
          if (inP(ox, oz, min(3, cd * .5))) dbox(ox, top, oz, 6, 3.2, cd, oc, ax, az);
        }
      } else if (inP(cx, cz, bM * .16)) box(wallB, cx, top, cz, bM * .22, 3, bM * .22, oc);
    }

    if (isNear && !isFill && !roofIsGiwa && lr && h >= 6 && abs(s) >= 80) {
      const hv = hr(11, 13), O = [[cx, cz, bM * .16 + 1]], fr = (x, z, r) => O.every(([a, b, q]) => hypot(x - a, z - b) > q + r);
      if (hv < .7) {
        const [px, pz] = tv(fl(rR(cz * 17, cx * 19) * n), .45), sz = 1.2 + hv * .8, hs = sz * .5;
        if (inP(px, pz, hs + .4) && eachPt(rect4(px, pz, hs, hs, 1, 0), (x, z) => inP(x, z, .25)) && !inR(px, pz, hs, P)) {
          const th = .8 + hv * .4;
          dbox(px, top, pz, sz, th, sz, TB[14][fl(hv * 97) % TB[14].length]);
          O.push([px, pz, sz]);
          cb(rect4(px, pz, hs, hs, -1, 0), px, pz, hs, top + th, { tank: 1 });
        }
      }
      if (k == 2 && h >= 9 && hv >= .7) {
        const v = fl(hv * 7) % n, [ux, uz] = sdir(P[0], P[1], P[2], P[3]), w = 3 + (hv - .7) * 3.3;
        for (const f of AR[9]) {
          const [qx, qz] = tv(v, f), R = rect4(qx, qz, w / 2, 1.5, ux, uz);
          if ([w / 2, 0].every(a => [1.5, 0].every(b => eachPt(rect4(qx, qz, a, b, ux, uz), (x, z) => inP(x, z, .3) && !inB(x, z, P)))) && (!core || fr(qx, qz, 1.6))) {
            O.push([qx, qz, 2.6]);
            dbox(qx, top, qz, w, 2.4, 3, wc.map(c => min(1, c * 1.15)), ux, uz);
            const D = (cz - qz) * ux > (cx - qx) * uz ? 1 : -1, vx = -uz * D, vz = ux * D, ex = qx + vx * 1.56, ez = qz + vz * 1.56;
            wq(detB, ex - ux * .45, ez - uz * .45, ex + ux * .45, ez + uz * .45, top, top + 2, vx, vz, PALETTE[11]);
            cb(R, qx, qz, 2.6, top + 2.4);
            break;
          }
        }
      }
      if (hr(23, 29) < .35) {
        const [qx, qz] = tv(fl(hr(31, 37) * n), .7);
        if (inP(qx, qz, .8) && !inR(qx, qz, .45, P) && fr(qx, qz, .6)) dbox(qx, top, qz, .9, .65, .45, TB[15]);
      }
      const g = hr(41, 43);
      if (k == 2 && g < .2) {
        const e = fl(g * 5 * n), f = (e + 1) % n, ax = P[e * 2], az = P[e * 2 + 1], [ux, uz, L] = sdir(ax, az, P[f * 2], P[f * 2 + 1]);
        const D = s < 0 ? -1 : 1, ok = (t, d, r) => (t = [ax + ux * t - uz * D * d, az + uz * t + ux * D * d], inP(...t, r + .25) && !inR(...t, r, P) && fr(...t, r)) && t;
        for (let t = 1, i = 0, q; t < min(L - .6, 6); t += 1.1, i++) if (q = ok(t, .9, .5)) dbox(q[0], top, q[1], ...RP[i % 4 > 2 ? 0 : 1], ux, uz);
        const q = g < .1 && ok(L / 2, 2.4, 1.1);
        if (q) dbox(q[0], top, q[1], ...RP[2], ux, uz);
      }
    }

    let ridge;
    const Q = gw ? rect4((a0 + gA) * ax - wm * az, (a0 + gA) * az + wm * ax, gA + .6, gB + .6, ax, az) : P;
    if (gw) hipRise = gB * .6;
    if (hipRise) {
      const [ax, az, bx, bz, qx, qz, dx2, dz2] = !gw && EL[0] < EL[1] ? [...Q.slice(2), ...Q.slice(0, 2)] : Q;
      const yb = top - gw * .18, [ux, uz, LL] = sdir(ax, az, bx, bz);
      const run = hypot(qx - bx, qz - bz) * .5, ins = gable ? 0 : min(run, LL * .5 - .1);
      const mx = (ax + bx + qx + dx2) * .25, mz = (az + bz + qz + dz2) * .25, ry = top + hipRise, hl = LL * .5 - ins;
      const R = gable ? [[(ax + dx2) * .5, ry, (az + dz2) * .5], [(bx + qx) * .5, ry, (bz + qz) * .5]] : [[mx - ux * hl, ry, mz - uz * hl], [mx + ux * hl, ry, mz + uz * hl]];
      ridge = [R[0][0], R[0][2], R[1][0], R[1][2], hipRise, run, ins];
      const hc = gable ? TB[13][r * 2 | 0] : rc;
      const face = (pts, wall, f = 1) => {
        const [x0e, , z0e] = pts[0], [x1e, , z1e] = pts[1];
        let [uz0, ux0] = sdir(x0e, z0e, x1e, z1e), ex = ux0, ez = -uz0;
        if (((x0e + x1e) * .5 - mx) * ex + ((z0e + z1e) * .5 - mz) * ez < 0) ex = -ex, ez = -ez;
        const nl = hypot(ex * hipRise, run, ez * hipRise) * f, fy = run / nl;
        const [fnx, fny, fnz, c, sh] = wall ? [ex, 0, ez, wc, 1] : [ex * hipRise / nl, fy, ez * hipRise / nl, f < 0 ? PALETTE[6] : hc, .82 + .18 * fy];
        quad(wallB, pts, fnx, fny, fnz, mul(c, sh), gw && f > 0 ? -noWallDetail : undefined);
        gw && f > 0 && face(pts, 0, -1);
      };
      const y = yb + gw * .3, K = [[ax, y, az], [bx, y, bz], [qx, y, qz], [dx2, y, dz2]];
      if (gw) {
        for (let i = 0; i < 4; i++) { const a = K[i], e = K[i + 1 & 3], m = [(a[0] + e[0]) / 2, yb, (a[2] + e[2]) / 2], p = R[i + 1 >> 1 & 1], o = R[+(i < 2)], c = p.map((v, j) => (v + o[j]) / 2); face([a, m, c, p]); face([m, e, o, c]); } // odd i: p === o, so half of each quad has zero area; geo t() drops zero-area triangles
        box(wallB, mx, ry - .1, mz, hl * 2 + .3, .3, .3, PALETTE[0], ux, uz); box(wallB, mx, ry + .2, mz, hl * 2 + .4, .12, .22, mul(hc, .7), ux, uz);
      } else {
        face([K[0], K[1], R[1], R[0]]); face([K[2], K[3], R[0], R[1]]); face([K[1], K[2], R[1]], gable); face([K[3], K[0], R[0]], gable);
      }
    }

    if (isNear) coll.push(mkC(P, x0, z0, x1, z1, top + hipRise, { ridge, k, gw, proceduralFacade, pil: piloti, win: win * rows, sg: SG }));
  }

  const [giAdd, giAt] = grid25();
  for (const b of coll) giAdd(b.x0, b.z0, b.x1, b.z1, b);
  for (const [T, f, Y] of DQ) if (!T.some(([x, z]) => giAt(x, z).some(b => b.top > Y && inPoly(x, z, b.pts)))) f();

  const rbts = [], sk = (p, s = .25) => round(p[0] * s) + ',' + round(p[1] * s), RY = TB[5], R0 = RY[0] + .02;
  const tryRbt = (pts, list) => {
    const n = pts.length, w = max(...list.map(r => r.w));
    if (n < 6) return;
    let cx = 0, cz = 0, rMin = INF, rMax = 0, rSum = 0;
    for (const [x, z] of pts) cx += x, cz += z;
    cx /= n; cz /= n;
    for (const [x, z] of pts) { const d = hypot(x - cx, z - cz); rMin = min(rMin, d); rMax = max(rMax, d); rSum += d; }
    const rAvg = rSum / n, inR = rAvg - w * .5;
    if (rAvg < 7 || rAvg > 55 || rMin / (rMax || 1) < .72) return;
    for (const r of list) r.t = [cx, cz];
    rbts.push([cx, cz, rAvg + w * .5 + 2]);
    const R = inR + 1.2;
    if (isNear && inR >= 2.2 && !coll.some(b => overlaps(cx - R, cz - R, cx + R, cz + R, b.x0, b.z0, b.x1, b.z1))) {
      const r1 = max(.8, inR - .55), pt = (i, r, a = i * PI / 16) => [cx + Mcos(a) * r, cz + Msin(a) * r];
      extrude(seq(32).map(i => pt(i, inR)), R0, PROFILE[0], TB[7]);
      const ctr = roadB.v(cx, ht(cx, cz) + R0 + min(.85, .38 + r1 * .04), cz, 0, 1, 0, TB[10], -1);
      for (let i = 0; i <= 32; i++) {
        const [x, z] = pt(i, r1), v = roadB.v(x, ht(x, z) + R0 + .24, z, 0, 1, 0, mul(TB[10], .88), -1);
        if (i) roadB.t(ctr, v, v - 1);
      }
    }
  };
  const oe = isNear ? {} : null;
  for (const r of ways) {
    const P = r.pts, n = P.length;
    if (r.b || n < 2) continue;
    if (r.c <= 5 && n >= 6 && dst(P[0], P[n - 1]) < 20) { tryRbt(P, [r]); if (r.t) continue; }
    if (oe && r.c <= 4 && r.o) {
      const k0 = sk(P[0], .5), k1 = sk(P[n - 1], .5);
      if (k0 !== k1) (oe[k0] ||= []).push([r, k1]);
    }
  }
  if (oe) for (const k0 in oe) for (const e0 of oe[k0]) {
    if (e0[0].t) continue;
    const st = [[e0]]; let steps = 0;
    while (st.length && ++steps < 400) {
      const cur = st.pop(), last = cur.at(-1);
      if (last[1] === k0 && cur.length >= 2) {
        tryRbt(cur.flatMap(e => e[0].pts.slice(0, -1)), cur.map(e => e[0]));
        if (e0[0].t) break;
        continue;
      }
      if (cur.length < 12) for (const nx of oe[last[1]] || [])
        if (!nx[0].t && !cur.some(x => x[0] === nx[0])) st.push([...cur, nx]);
    }
  }

  const [, TIER_H, DEFAULT_BRIDGE_H] = PROFILE, brE = {}, isLandBr = r => r.b && r.c <= 5 && r.pts.length > 1;
  for (const r of ways) if (isLandBr(r)) {
    const exp = r.x = !!(r.f & RFLAG_EXPLICIT), tier = r.l = (r.f & RFLAG_LAYER_MASK) >>> RFLAG_LAYER_SHIFT;
    const dh = r.dh = exp ? tier == 3 ? 0 : TIER_H[tier] : DEFAULT_BRIDGE_H[r.c] ?? 5.8;
    if (dh) for (const p of [r.pts[0], r.pts.at(-1)]) { const e = brE[sk(p)] ||= [0, 99]; e[0]++; e[1] = min(e[1], dh); }
  }

  const hitsBldg = (x, z) => giAt(x, z).some(b => inPoly(x, z, b.pts));
  const ryOf = wi => { const r = ways[wi]; if (r.y0 == null) { let L = 0; for (let i = 1; i < r.pts.length; i++) L += sl(r.pts, i); r.y0 = r.t ? R0 : RY[r.c] + (r.c <= 5 ? min(.0025, L * KC[4]) + ((wi * 7) & 15) * KC[5] : 0); } return r.y0; };
  const ovW = (o, wi) => ryOf(o) > ryOf(wi) || (ryOf(o) == ryOf(wi) && o > wi);
  const jAt = (x, z, wi, ux, uz) => {
    let d = 18;
    for (const [rx, rz, rr] of rbts) d = min(d, hypot(rx - x, rz - z) - rr);
    for (const s of gAt(x, z)) {
      if (s[9] || s[8] > 4 || s[7] === wi) continue;
      const sd = segDist(x, z, s[0], s[1], s[2], s[3]);
      const dt = abs(ux * s[5] + uz * s[6]), o = ways[s[7]], me = ways[wi];
      // 고속,도시고속 일방 램프가 얕게(약 60도 안) 합류,분기하는 곳은 교차로가 아니므로 위에 그려지는 쪽 차선은 그대로 둔다
      if (dt < .85) { if (!(dt > .5 && s[8] < 2 && me.c < 2 && o.o && me.o && !ovW(s[7], wi))) d = min(d, sd - (s[4] + 1.5)); }
      // 나란히 겹친 차도는 위에 그려지는 쪽(ry 큰 쪽)만 차선을 남긴다: 둘 다 지우면 올림픽대로 합류부처럼 넓은 민짜 아스팔트가 된다
      else if (_st > .02 && _st < .98 && sd < s[4] + 1.2 && ovW(s[7], wi)) d = min(d, (sd - s[4]) * 4);
    }
    return d;
  };
  const datumAt = (x, z) => {
    const ov = I.overview && sampleT(I.overview, x, z, 0, 0) != null ? I.overview : null;
    let s = 0;
    for (let a = -30; a <= 30; a += 30) for (let b = -30; b <= 30; b += 30) s += ov ? sampleT(ov, x + a, z + b, 0, 1) : ht(x + a, z + b);
    return s / 9;
  };
  const onGround = isNear ? (x, z, pad) => street(x, z, pad, -1) : null;
  const roadStep = isNear ? 3 : 12, sm = t => (t = clamp(t, 0, 1)) * t * (3 - 2 * t), elevList = [], [eAdd, eAt] = grid25();
  // 지도 꼭짓점이 몰린 곳에서도 일정한 거리로 상판을 고른다. 양 끝의 접속 높이는 고정한다.
  const smoothDeck = (ys, dist, length, low) => {
    if (ys.length < 3 || !length) return;
    const n = ceil(length / 3), a = new Float64Array(n + 1);
    a[0] = ys[0]; a[n] = ys.at(-1);
    for (let i = 1, j = 1; i < n; i++) {
      const s = length * i / n;
      while (dist[j] < s) j++;
      a[i] = mix(ys[j - 1], ys[j], (s - dist[j - 1]) / (dist[j] - dist[j - 1]));
    }
    for (let k = low ? 16 : 160; k--; ) {
      let prev = a[0];
      for (let i = 1; i < n; i++) {
        const y = a[i];
        a[i] = .25 * (prev + a[i + 1]) + .5 * y;
        prev = y;
      }
    }
    for (let i = 1; i + 1 < ys.length; i++) {
      const u = dist[i] * n / length, j = min(n - 1, fl(u));
      ys[i] = mix(a[j], a[j + 1], u - j);
    }
  };
  const extPt = (a, b, e) => { const l = dst(a, b) || 1; return [...lp(a, b, -e, l), e / l]; };
  // 입체 도로 구조물(public/structs/road-structs.js, 번들 밖): 육교,계단,터널 입구를 그리고, 걸을 수 있는 상판,계단 길은 아래 roadSegs의 ways.filter에 더한다
  SM?.(ch, roadB, isNear && ways);
  for (let wi = 0; wi < ways.length; wi++) {
    const r = ways[wi];
    if (!isNear && r.c > 3 && r.c != 8) continue;
    const c = r.c, w = r.w, pts = r.pts, P = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], segL = dst(a, b), m = max(1, ceil(segL / (r.t ? 2.2 : roadStep)));
      if (r.t && m > 1) {
        const [rcx, rcz] = r.t, A = p => Math.atan2(p[1] - rcz, p[0] - rcx), a0 = A(a), r0 = dst(a, r.t), r1 = dst(b, r.t);
        let da = A(b) - a0;
        if (da > PI) da -= KC[3]; else if (da < -PI) da += KC[3];
        for (let k = 1; k <= m; k++) { const t = k / m, ang = a0 + da * t, rad = mix(r0, r1, t); P.push([rcx + Mcos(ang) * rad, rcz + Msin(ang) * rad]); }
      } else for (let k = 1; k <= m; k++) P.push(lp(a, b, k, m));
    }
    if (P.length < 2) continue;
    const rCol = lin(TB[4][atCh(TR0) && c == 7 && pts.every(([x, z]) => x >= TR0[2] && x <= TR0[3] && z >= TR0[4] && z <= TR0[5]) ? 6 : c == 7 && pts.every(([x, z]) => ht(x, z, 1) % 6 != 1 || ht(x, z) < 15) ? 5 : c]); // 숲(cover 1, 7) 밖 보행로(도시, DDP,여의도공원 같은 도심 공원)와 강변 둔치(해발 15m 미만)는 흙색 대신 포장색, 산길만 흙
    const bz = r.u ? 2 : r.v ? 6 : 0, rFlg = r.o | bz | (r.t ? 4 : 0) | (c == 0 && !bz || r.b) * 8; // 버스 2 = 중앙, 2|4 = 가로변(회전교차로와 겹치지 않음)
    const rCode = c <= 4 && w >= 5 ? clamp(round(w * 5), 10, 200) * 16 + rFlg : 0;
    const ry = r.y = ryOf(wi);

    if (isLandBr(r)) {
      let tot = 0; const dist = [0], n = P.length, last = n - 1;
      for (let i = 1; i < n; i++) dist.push(tot += sl(P, i));
      const exp = r.x, tier = r.l;
      const endC = [0, last].map((idx, e) => {
        const p = P[idx], a = P[e ? idx - 1 : 0], b = P[e ? idx : 1], [ux, uz] = sdir(...a, ...b);
        const hy = maskHan ? hanHit(p[0], p[1], ux, uz, 1) : null;
        return [exp ? !!(r.f & (e ? RFLAG_CONT1 : RFLAG_CONT0)) || hy != null : max(abs(p[0] - hcx0 - 250), abs(p[1] - hcz0 - 250)) > 228 || brE[sk(p)]?.[0] > 1, hy];
      });
      const E = [0, last].map(i => SM?.e?.(sk(P[i])));
      // 높이 상한 0인 교대는 주변 평균 지형 대신 접속 차로와 같은 지면에서 시작한다.
      if (exp) for (const e of [0, 1]) if (E[e] === 0 && endC[e][1] == null) endC[e][0] = false;
      const c0 = endC[0][0], c1 = endC[1][0], isLow = exp ? tier == 3 && !c0 && !c1 : c > 0 && !(c0 && c1) && tot <= 45;
      if (exp ? (isLow ? tot >= 6 : tot >= 4 || c0 || c1) : (tot >= 22 || c0 || c1)) {
        const g = P.map(p => ht(...p)), d0 = P.map(p => datumAt(...p)), dy = isLow ? RY[c] : RY[0], wf = 3.55 + (isLow ? 1.5 : 4.5);
        // 램프 끝 높이 상한(public/data/deck-ends.json, scripts/build-deck-ends.mjs): 땅 끝에서 다리 줄기를 따라 잰 거리 x 기울기
        const deckH = isLow ? .45 : min(r.dh || .45, (E[0] ?? E[1] ?? 99) / 2 + (E[1] ?? E[0] ?? 99) / 2);
        const eh = endC.map(([on, hy], e) => {
          const i = e ? last : 0, bh = E[e] ?? brE[sk(P[i])]?.[1] ?? deckH;
          return !on || isLow ? 0 : hy != null ? max(0, hy - d0[i] - dy) : bh;
        });
        const one = c0 != c1, rampL = min(140, tot * (one ? .95 : .48)) || 1, minCl = min(deckH, 4.5);
        const ys = P.map((p, i) => {
          const u = dist[i] / (tot || 1), wtr = ht(...p, 1) == 3;
          if (isLow) { const y = mix(g[0], g[last], u) + dy + deckH * Msin(PI * u); return max(y, wtr ? wf : g[i] + dy); }
          const w0 = sm(dist[i] / rampL), w1 = sm((tot - dist[i]) / rampL), env = min(c0 ? 1 : w0, c1 ? 1 : w1);
          const b0 = c0 ? d0[i] : mix(g[0], d0[i], w0), base = c1 ? b0 : mix(g[last], b0, w1);
          const y = max(base + dy + deckH + (eh[0] - deckH) * (1 - w0) + (eh[1] - deckH) * (1 - w1), g[i] + dy + minCl * env);
          return wtr ? max(y, mix(g[i], wf, env)) : y;
        });
        [0, last].forEach((i, e) => {
          const on = endC[e][0];
          ys[i] = max((on && !isLow ? d0[i] : g[i]) + dy + eh[e], on && ht(...P[i], 1) == 3 ? wf : -INF);
        });
        smoothDeck(ys, dist, tot, isLow);
        if (isNear) { r.pts = P; r.ys = ys; }
        for (let i = 0; i < last; i++) { const [ax, az] = P[i], [bx, bz] = P[i + 1]; eAdd(ax, az, bx, bz, [ax, az, bx, bz, ys[i], ys[i + 1], w * .5, wi], w * .5 + 3); }
        const vp = P.slice(), vy = ys.slice();
        if (!isLow) [0, last].forEach((a, e) => {
          if (!endC[e][0] || endC[e][1] != null) return;
          const b = e ? last - 1 : 1, q = extPt(P[a], P[b], min(w * .06, .75)), k = e ? vp.length : 0;
          vp.splice(k, 0, q); vy.splice(k, 0, ys[a] + (ys[a] - ys[b]) * q[2]);
        });
        elevList.push([vp, vy, w, c, isLow, wi, rCol, rCode]);
        continue;
      }
    }

    if (isNear && c <= 4 && !r.b && !r.t) {
      const norms = P.map((_, i) => segN(P, i)), ji = (x, z, i) => jAt(x, z, wi, norms[i][1], -norms[i][0]), jc = P.map(([px, pz], i) => ji(px, pz, i));
      const rp = P.slice(), ext = min(w * .28, 2.2);
      for (const [a, b] of [[0, 1], [P.length - 1, P.length - 2]]) {
        if (street(...P[a], .5, wi)) rp[a] = extPt(P[a], P[b], ext);
        else if (abs(P[a][0] - hcx0 - 250) > 249.2 || abs(P[a][1] - hcz0 - 250) > 249.2) rp[a] = extPt(P[a], P[b], .35);
      }
      ribbon(rp, w, ry, rCol, rCode, rCode ? (ex, ez, i) => clamp((min(jc[i], ji(ex, ez, i)) + 6) / 24, 0, 1) : 0);
      // 고속화도로(c0)와, 끝이 고속화도로에 닿고 건물 없는 일방 램프(c1, c2)에는 보도를 깔지 않는다: 비탈을 따라 흰 띠(벽처럼 보임)가 생기던 것 (성수JC 2026-12-12)
      const hw = w * .5, noSw = c == 0 || (r.o && c <= 2 && [P[0], P[P.length - 1]].some(p => gAt(...p).some(q => q[8] == 0 && segDist(p[0], p[1], q[0], q[1], q[2], q[3]) < q[4] + 3)) && !P.some((p, i) => i % 3 == 0 && [1, -1].some(s => [8, 16].some(d => hitsBldg(p[0] + norms[i][0] * s * (hw + d), p[1] + norms[i][1] * s * (hw + d))))));
      const swFull = noSw ? 0 : PROFILE[5][c], runs = [], offsets = [], cands = swFull > 1.8 ? [swFull, 1.8] : [swFull];
      for (const s of swFull ? [1, -1] : []) {
        let q = [], qLen = 0, qW = 0;
        const flush = () => {
          if (q.length > 1 && qLen >= 3) {
            const start = roadB.p.length, e = AR[11].map(([a, b]) => [s * (hw + a), b]);
            ribbon(q, qW, ry + .13, TB[6], 1, 0, s * (hw + qW * .5), s);
            extrude(q, ry, s > 0 ? e : e.reverse(), TB[7]);
            if ((c == 1 || c == 2) && s > 0 && qW === swFull) runs.push(q), offsets.push(start);
          }
          q = []; qLen = qW = 0;
        };
        for (let i = 0; i < P.length; i++) {
          const [px, pz] = P[i], [nx, nz] = norms[i], pt = d => [px + nx * s * d, pz + nz * s * d];
          let wOk = 0;
          const med = r.o && s < 0 && c <= 3 && gAt(...pt(hw + 7)).some(g => g[7] !== wi && !g[9] && g[8] <= 3 && abs(nz * g[5] - nx * g[6]) > .85 && segDist(...pt(hw + 7), g[0], g[1], g[2], g[3]) < g[4] + 8);
          // 이웃 청크의 차도(nbBufs) 위에는 보도를 깔지 않는다: 청크 경계 교차로에서 보도 띠가 차로를 가로지르던 문제
          const own = [px, pz, nz, -nx, hw], hx = (p, q) => nbHit(p[0], p[1], q, own);
          if (!med && jc[i] >= 1 && !street(...pt(hw + .35), .15, -1) && !hx(pt(hw + .35), .15)) for (const sw of cands) {
            const m = pt(hw + sw * .5), o = pt(hw + sw);
            if ([m, o].every(p => !street(...p, .35, -1) && !hx(p, .35) && ji(...p, i) >= .5) && !hitsBldg(...o)) { wOk = sw; break; }
          }
          if (wOk) {
            if (qW && qW !== wOk) flush();
            qW = wOk;
            if (q.length) qLen += dst(P[i], q.at(-1));
            q.push(P[i]);
          } else flush();
        }
        flush();
      }
      if (runs.length) { r.s = runs; r.so = offsets; }
    } else if (isNear && c == 6 && w >= 4) ribbon(P, w, ry, rCol, 1, 0, 0, 1, 2); // 넓은 보행가(명동 등)는 아스팔트 대신 보도블록, 연석,점자 띠 없이
    else ribbon(P, w, ry, rCol, c > 6 ? pts.some(p => ht(...p, 1)) && w / 50 : isNear || c < 3 ? rCode : 0); // 산책로: det 0 안에 폭(w*.02)을 실어 셰이더가 가장자리를 잔디에 녹임
  }
  for (const [P, ys, w, c, lowBr, wi, rCol, rCode] of elevList) {
    const openFn = (x, z, y, ux, uz, pier) => {
      const hit = sy => pier ? sy <= y + 2.6 : abs(sy - y) < 3.4;
      if (eAt(x, z).some(s => s[7] != wi && segDist(x, z, s[0], s[1], s[2], s[3]) < s[6] + (pier ? 1.6 : _st % 1 ? .25 : -.25) && hit(mix(s[4], s[5], _st)))) return 1;
      const hy = maskHan ? hanHit(x, z, ux, uz, 3) : null;
      return hy != null && hit(hy);
    };
    ribbon(P, w, ys, rCol, rCode);
    const hw = w * .5, bw = hw * .64, d1 = lowBr ? -.58 : -1.38;
    extrude(P, ys, [[hw, 0], [hw, -.48], [bw, d1], [-bw, d1], [-hw, -.48], [-hw, 0]], TB[8]);
    // 난간,방음벽은 그리지 않는다 (차로를 막거나 꼬이는 버그가 잦아 빼기로 함)
    if (!isNear || lowBr) continue;
    SM?.p(roadB, P, ys, w, openFn, onGround); // 교각: 입체 구조물 모듈(public/structs)
  }

  // 횡단보도,정지선 노면 판(det 2): 교차로 팔마다, 그리고 길 중간 실제 횡단보도(xw: 판 시작점 x, z, 방향 ux, uz, 반폭, 등급)
  const pad = (p0x, p0z, dx, dz, hw, dy, dLen, col) => {
    const rx = dz, rz = -dx, nxC = hw > 7 ? 4 : 2;
    for (let iz = 0; iz <= 3; iz++) for (let ix = 0; ix <= nxC; ix++) {
      const wv = dLen * iz / 3, u = -hw + 2 * hw * ix / nxC, vx = p0x + dx * wv + rx * u, vz = p0z + dz * wv + rz * u;
      const v = roadB.v(vx, ht(vx, vz) + dy, vz, 0, 1, 0, col, 2, u, wv);
      if (iz && ix) { const a = v - nxC - 2; roadB.q(a, a + 1, v, v - 1); }
    }
  };
  for (let i = 0; i < xw?.length; i += 6) { const [x, z, dx, dz, hw, c] = xw.subarray(i, i + 6); pad(x, z, dx, dz, hw, RY[c] + .022, 3.6, [hw / 30, 0, 0]); }
  if (isNear) {
    const node = {};
    ways.forEach((r, wi) => {
      if (r.c <= 4 && !r.b && !r.t) r.pts.forEach((p, i) => (node[sk(p, 2)] ||= [p[0], p[1], []])[2].push([wi, i]));
    });
    for (const k in node) {
      const [jx, jz, arms] = node[k], dirs = []; let maxHW = 0, minDot = 1;
      for (const [wi, i] of arms) {
        const P = ways[wi].pts, hw = ways[wi].w * .5;
        maxHW = max(maxHW, hw);
        for (const d of [-1, 1]) {
          const p = P[i + d]; if (!p) continue;
          const [dx, dz, L] = sdir(jx, jz, ...p);
          dirs.push([dx, dz, wi, hw, L || 1, d]);
        }
      }
      for (let a = 0; a < dirs.length; a++) for (let b = a + 1; b < dirs.length; b++)
        minDot = min(minDot, abs(dirs[a][0] * dirs[b][0] + dirs[a][1] * dirs[b][1]));
      if (minDot >= .85 || dirs.length < 3 && arms.length < 2) continue;
      for (const [dx, dz, wi, hw, len, dir] of dirs) {
        const r = ways[wi]; if (r.w < 6) continue;
        let chW = 0;
        for (const [vx, vz, wj, hwj] of dirs) if (wj != wi && abs(dx * vx + dz * vz) < .85 && hwj > chW) chW = hwj;
        const at = clamp((chW || maxHW * .6) + 1.5, 5.5, 22) + .5, dLen = min(12.2, len - at - 1);
        if (dLen < 3.6) continue;
        const p0x = jx + dx * at, p0z = jz + dz * at, pt = t => [p0x + dx * t, p0z + dz * t], m = pt(1.8);
        if (street(...m, .4, wi) || jAt(...m, wi, dx, dz) < .2) continue;
        pad(p0x, p0z, dx, dz, hw, (r.y || RY[r.c]) + .022, dLen, [hw / 30, r.o, +((!r.o || dir < 0) && dLen >= 6 && jAt(...pt(7.5), wi, dx, dz) >= 4)]);
      }
    }
  }

  // Mid 청크도 40% 밀도로 나무를 낸다(모두 trees0, streamer가 가벼운 원뿔로 그림): 가까운 반경 밖에서 숲이 직선으로 끊기지 않게
  const trees0 = [], trees1 = [];
  if (activeTiles.length || I.overview) {
    const { cell = 10, x0: gX0 = hcx0, z0: gZ0 = hcz0 } = I.grid || {}, fi = (v, o) => fl((v - o) / cell);
    for (let j = fi(hcz0, gZ0), j1 = fi(hcz0 + 500, gZ0); j <= j1; j++) for (let i = fi(hcx0, gX0), i1 = fi(hcx0 + 500, gX0); i <= i1; i++) {
      const gx = gX0 + i * cell, gz = gZ0 + j * cell, cv = ht(gx, gz, 1);
      if (!(rnd(i, j) < PROFILE[4][cv] * (isNear ? 1 : .4))) continue;
      const x = gx + (rnd(j, i) - .5) * 9, z = gz + (rnd(i + 7, j) - .5) * 9;
      // 수관이 차도에 걸리지 않게: 소나무 원뿔 밑면 0.28h, 느티,은행 구 0.38h (streamer-shaders tGeo)
      const f1 = cv == 1, pine = f1 && rnd(i + 1, j) < .55, th = (f1 ? 10 : 6.5) + rnd(i, j + 1) * (f1 ? 8 : 5), cr = max(2, th * (pine ? .28 : .38));
      if (x < hcx0 || x >= hcx0 + 500 || z < hcz0 || z >= hcz0 + 500 || hitC(I.treeClear, x, z) || onRoad(x, z, cr) || haloHit(x, z, cr) || hitsBldg(x, z)) continue;
      if (ht(x, z, 1) == 3 || ht(x + 4, z, 1) == 3 || ht(x - 4, z, 1) == 3 || ht(x, z + 4, 1) == 3 || ht(x, z - 4, 1) == 3) continue;
      const y = ht(x, z);
      if (y > 560 && rnd(i, j + 3) < .6) continue;
      (pine || !isNear ? trees0 : trees1).push(x, y, z, th, rnd(i + 2, j) * 6.28);
    }
  }

  const transfers = [], pk = b => b.k(transfers), nz = a => a.length ? a : null;
  let trees0Mats = null, trees1Mats = null, treeBs = null;
  if (trees0.length + trees1.length) {
    const tb = [INF, INF, INF, -INF, -INF, -INF];
    const fillKind = src => {
      const count = src.length / 5;
      if (!count) return null;
      const mats = new Float32Array(count * 16);
      for (let k = 0; k < count; k++) {
        const o = k * 5, x = src[o], y = src[o + 1], z = src[o + 2], h = src[o + 3], rot = src[o + 4];
        const c = Mcos(rot) * h, sn = Msin(rot) * h, pad = h * .65 + 2;
        mats.set([c, 0, -sn, 0, 0, h, 0, 0, sn, 0, c, 0, x, y, z, 1], k * 16);
        [x - pad, y - h * .15, z - pad, x + pad, y + h + 2, z + pad].forEach((v, j) => tb[j] = (j < 3 ? min : max)(tb[j], v));
      }
      transfers.push(mats.buffer);
      return mats;
    };
    trees0Mats = fillKind(trees0); trees1Mats = fillKind(trees1);
    const [cx, cy, cz] = bMid(tb);
    treeBs = [cx, cy, cz, hypot(tb[3] - cx, tb[4] - cy, tb[5] - cz)];
  }

  const road = pk(roadB);
  const roadSegs = isNear ? ways.filter(w => w.c <= 7).map(({ c, w, b: bridge, pts, ys, s: sidewalkRuns, so, o }) => ({
    c, w, o, bridge, pts, ys, sidewalkRuns, sidewalkSide: 1,
    sidewalkSurfaces: so?.map((start, i) => road.pos.subarray(start, start + sidewalkRuns[i].length * 6)),
  })) : null;

  return [{
    tx: ch.tx, tz: ch.tz, lod,
    wall: pk(wallB), det: pk(detB), glass: pk(glassB), shop: pk(shopB), road,
    archVeto: nz(veto), archRoof: nz(aroof), trees0Mats, trees1Mats, treeBs, coll: isNear ? coll : null, roadSegs,
  }, transfers];
}

self.onmessage = ({ data: m }) => {
  const { type: tp, id, key } = m, pm = (o, t) => self.postMessage(o, t);
  if (tp == 'init') {
    for (const k in m) if (m[k] != null) I[k] = m[k];
    if (m.tables) { TB = m.tables; PALETTE = TB[16]; PROFILE = TB[17]; KC = PROFILE[14]; AR = PROFILE[16]; }
    // m.sm: road-structs.js 모듈 URL(streamer가 넘김, 데이터 있을 때만)
    return m.sm ? import(/* @vite-ignore */ m.sm).then(x => SM = x.mk(I, box, ht)) : pm({ type: 'ready' }); // mk가 ready를 보낸다
  }
  if (tp != 'build') return;
  try {
    activeTiles = [m.demBuf, ...(m.extraDemBufs || [])].filter(Boolean).map(b => decodeTerrainTile(b, 1));
    const [res, tr] = buildChunkMesh(m.buffer, m.lod, m.arch, m.nbBufs, m.xw);
    pm({ type: 'built', id, key, ...res }, tr);
  } catch (err) {
    pm({ type: 'error', id, key, message: err.message });
  }
};
