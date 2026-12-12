// 걷는 길 찾기 (번들 밖 모듈): 자동 생활, 소원 '알아서 하기'처럼 캐릭터가 스스로 걸을 때 쓴다.
//   예전에는 목적지 쪽으로 카메라를 돌리고 W를 누르기만 해서 건물 벽에 붙어 버티다가 2초 뒤 순간이동했다.
//   이제는 주변을 1m 칸으로 나눠 실제로 걸을 수 있는 곳을 그리고(A* 탐색) 보도를 따라 건물을 돌아간다.
//   칸 값: 건물 바닥(충돌 다각형, 벽에서 0.45m 안) 막힘, 물(cover 3) 막힘, 보도 1, 그 밖의 땅 1.25, 차도 4.5 (무단횡단은 드물다).
//   건너는 곳: 게임에 그려진 횡단보도 판(도로면 det 2: 교차로 팔마다, 길 중간 실제 OSM 횡단보도) 1.05,
//   OSM 횡단보도 자료(data/seoul-crossings.bin) 둘레 1.05, 신호 교차로(서울시 교차로 자료, data/intersections.json) 둘레 6~28m 차도 2.2
//   (판이 안 그려진 교차로 대비. 교차로 한가운데는 비싸서 모서리로 건넌다).
//   골목: 보도 없는 좁은 길(양쪽 가장자리까지 3.2m 안, 8m 안에 보도 없음)은 사람이 걷는 길이라 1.35.
//   경사: 한 칸에 0.7m 넘게 오르내리면 막힘(옹벽, 절벽), 그보다 완만하면 비탈만큼 비용을 더한다.
//   계산은 프레임마다 몇 ms씩 나눠 한다(끊김 없게). 길이 막히면 가장 가까이 갈 수 있는 곳까지 간다.
// API: plan(G, sx, sz, tx, tz, o) -> Promise<{ pts:[[x,z]...], ok, part, grid }>, walker(G) -> { go, stop, step, on }
const { floor, ceil, min, max, abs, hypot, sqrt, atan2, PI, SQRT2 } = Math;
const CS = 500, NOW = () => performance.now();
const tick = () => new Promise(r => (globalThis.requestAnimationFrame || setTimeout)(r));

// 막힘 칸을 그린다: 건물 다각형(지상), 랜드마크(extra), 옥상 소품은 빼고, 물. 비용: 도로 삼각형(보도 2, 차도 1)
//   lazy: 땅 높이와 물은 A*가 그 칸을 볼 때 잰다(hAt). bg: 뒤에서 미리 그리는 중이라 길 찾기가 돌면 매번 양보한다
async function buildGrid(G, x0, z0, x1, z1, C, budget, lazy = false, bg = false) {
  const nx = ceil((x1 - x0) / C) + 1, nz = ceil((z1 - z0) / C) + 1, N = nx * nz;
  const blk = new Uint8Array(N), kind = new Uint8Array(N), hgt = new Float32Array(N);
  const col = G.streamer?.collider, quads = col?.quads, R = .45;
  let t0 = NOW();
  const pause = async () => { if (NOW() - t0 > budget || (bg && PLANNING)) { await tick(); t0 = NOW(); } };
  const tA = NOW();
  // 1) 건물: 칸 중심이 다각형 안이거나 변에서 R 안이면 막힘
  const lists = [];
  for (let tx = floor(x0 / CS) - 1; tx <= floor(x1 / CS) + 1; tx++) for (let tz = floor(z0 / CS) - 1; tz <= floor(z1 / CS) + 1; tz++) { const l = col?.byChunk?.get(`${tx},${tz}`); if (l) lists.push(l); } // 옆 청크 건물이 경계를 넘어올 수 있다
  if (col?.extra?.length) lists.push(col.extra);
  for (const l of lists) {
    for (const b0 of l) {
      if (b0.bx !== undefined || b0.ledge || b0.x1 < x0 || b0.x0 > x1 || b0.z1 < z0 || b0.z0 > z1) continue;
      for (const q of quads ? quads(b0) : [b0]) {
        const P = q.pts, n = P.length / 2; if (n < 3) continue;
        fillPoly(blk, x0, z0, C, nx, nz, P, R);
      }
    }
    await pause();
  }
  const tB = NOW();
  // 2) 도로면: 보도(detail 1) 2, 차도 1. 머리 위 고가 상판(땅보다 2.5m 넘게 높음)은 빼고 그 아래 땅으로 본다
  const RP = col?._p;
  if (RP) for (const [nk, pk] of RP) {
    const tx = Math.round(nk / 65536), tz = nk - tx * 65536;
    if ((tx + 1) * CS < x0 || tx * CS > x1 || (tz + 1) * CS < z0 || tz * CS > z1) continue;
    const Pp = pk.pos, Nn = pk.norm, I = pk.idx, D = pk.detail;
    for (let t = 0; t < I.length; t += 3) {
      if (!(t % 3000)) await pause();
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, det = D ? D[I[t]] : 0;
      if (det < 0 || (Nn[a + 1] + Nn[b + 1] + Nn[c + 1]) / 3 <= .45) continue;
      const ax = Pp[a], az = Pp[a + 2], bx = Pp[b], bz = Pp[b + 2], cx = Pp[c], cz = Pp[c + 2];
      const mx0 = min(ax, bx, cx), mx1 = max(ax, bx, cx), mz0 = min(az, bz, cz), mz1 = max(az, bz, cz);
      if (mx1 < x0 || mx0 > x1 || mz1 < z0 || mz0 > z1) continue;
      const i0 = max(0, ceil((mx0 - x0) / C)), i1 = min(nx - 1, floor((mx1 - x0) / C)), j0 = max(0, ceil((mz0 - z0) / C)), j1 = min(nz - 1, floor((mz1 - z0) / C));
      if (i0 > i1 || j0 > j1) continue;
      const yTop = max(Pp[a + 1], Pp[b + 1], Pp[c + 1]), k = det === 1 ? 2 : det === 2 ? 3 : 1; // det 2 = 그려진 횡단보도 판
      if (yTop > (G.heightAt?.((ax + bx + cx) / 3, (az + bz + cz) / 3) ?? yTop) + 2.5) continue;
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (abs(den) < 1e-9) continue;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = x0 + i * C, z = z0 + j * C, l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
        if (l1 < -1e-6 || l2 < -1e-6 || l1 + l2 > 1 + 1e-6) continue;
        const id = j * nx + i; if (kind[id] !== 2 && (k !== 1 || !kind[id])) kind[id] = k; // 보도 > 횡단보도 > 차도 (연석 경계)
      }
    }
  }
  await pause();
  const tR = NOW();
  // 3) 땅 높이와 물
  const cov = G.coverAt;
  if (lazy) hgt.fill(NaN);
  else for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const id = j * nx + i, x = x0 + i * C, z = z0 + j * C;
      hgt[id] = G.heightAt ? G.heightAt(x, z) : 0;
      if (!kind[id] && cov && cov(x, z) === 3) blk[id] = 1; // 강, 호수 (다리 위는 도로면이 있어 열린다)
    }
    if (!(j & 15)) await pause();
  }
  const tH = NOW();
  const g = { x0, z0, C, nx, nz, blk, kind, hgt, dyn: [], G, tB: tB - tA, tR: tR - tB, tH: tH - tR };
  const tc = NOW(); await costLayer(g).catch(() => {}); g.tCost = NOW() - tc;
  return g;
}

// 다각형 안쪽(줄마다 가로지르는 점 사이를 채운다, inPoly와 같은 홀짝 규칙)과 변에서 R 안 칸을 막는다.
//   예전에는 다각형 상자 안 모든 칸마다 inPoly + 모든 변 거리를 쟀다(큰 건물일수록 칸 x 변). 이제는 안쪽 칸 수 + 둘레 길이에 비례
const _xs = [];
function fillPoly(blk, x0, z0, C, nx, nz, P, R) {
  const n = P.length; let qz0 = Infinity, qz1 = -Infinity;
  for (let i = 1; i < n; i += 2) { qz0 = min(qz0, P[i]); qz1 = max(qz1, P[i]); }
  for (let j = max(0, ceil((qz0 - z0) / C)), j1 = min(nz - 1, floor((qz1 - z0) / C)); j <= j1; j++) {
    const z = z0 + j * C; _xs.length = 0;
    for (let i = 0, k = n - 2; i < n; k = i, i += 2) { const zi = P[i + 1], zk = P[k + 1]; if ((zi > z) !== (zk > z)) _xs.push((P[k] - P[i]) * (z - zi) / (zk - zi) + P[i]); }
    _xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < _xs.length; q += 2) for (let i = max(0, floor((_xs[q] - x0) / C)), i1 = min(nx - 1, ceil((_xs[q + 1] - x0) / C)); i <= i1; i++) { const x = x0 + i * C; if (x > _xs[q] && x < _xs[q + 1]) blk[j * nx + i] = 1; }
  }
  const st = C * .5, K = ceil(R / C + .5), R2 = R * R;
  for (let i = 0, k = n - 2; i < n; k = i, i += 2) {
    const ax = P[k], az = P[k + 1], bx = P[i], bz = P[i + 1], m = max(1, ceil(hypot(bx - ax, bz - az) / st));
    for (let t = 0; t <= m; t++) {
      const ci = Math.round((ax + (bx - ax) * t / m - x0) / C), cj = Math.round((az + (bz - az) * t / m - z0) / C);
      for (let dj = -K; dj <= K; dj++) { const j = cj + dj; if (j < 0 || j >= nz) continue; for (let di = -K; di <= K; di++) { const ii = ci + di; if (ii < 0 || ii >= nx) continue; const id = j * nx + ii; if (!blk[id] && segD2(x0 + ii * C, z0 + j * C, ax, az, bx, bz) < R2) blk[id] = 1; } }
    }
  }
}
function inPoly(x, z, P) {
  let c = false;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    const xi = P[i], zi = P[i + 1], xj = P[j], zj = P[j + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function segD2(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz, t = L ? max(0, min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0, qx = ax + dx * t - px, qz = az + dz * t - pz;
  return qx * qx + qz * qz;
}
function polyDist2(x, z, P) { let b = Infinity; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) b = min(b, segD2(x, z, P[j], P[j + 1], P[i], P[i + 1])); return b; }

const KC = [1.25, 4.5, 1, 1.05]; // 땅, 차도, 보도, 횡단보도 판
// g.cost는 값 x 20을 Uint8로 (1 -> 20, 1.05 -> 21, 1.25 -> 25, 1.35 -> 27, 2.2 -> 44, 4.5 -> 90): 칸 지도 캐시 메모리를 1/4로
const cellCost = (g, id) => g.cost ? g.cost[id] * .05 : KC[g.kind[id]];
// 늦게 재는 땅 높이와 물: 처음 볼 때 heightAt, coverAt을 부르고 물이면 막는다
function hAt(g, id) {
  let h = g.hgt[id];
  if (h !== h) {
    const i = id % g.nx, x = g.x0 + i * g.C, z = g.z0 + (id - i) / g.nx * g.C, G = g.G;
    h = g.hgt[id] = G?.heightAt ? G.heightAt(x, z) : 0;
    if (!g.kind[id] && G?.coverAt && G.coverAt(x, z) === 3) g.blk[id] = 1;
  }
  return h;
}
// 횡단보도와 교차로 자료 (한 번만 받는다)
let XW = null;
const xwData = () => XW ||= Promise.all([
  fetch(new URL('data/seoul-crossings.bin', document.baseURI)).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null),
  fetch(new URL('data/intersections.json', document.baseURI)).then(r => r.ok ? r.json() : null).catch(() => null),
]).then(([b, ij]) => {
  const xw = [], d = b && new DataView(b);
  for (let i = 0, n = d ? d.getUint32(6, true) : 0; i < n; i++) { const q = 10 + i * 14; xw.push([d.getInt32(q, true) / 10, d.getInt32(q + 4, true) / 10, d.getInt16(q + 8, true) / 1e4, d.getInt16(q + 10, true) / 1e4, d.getUint8(q + 12) / 10]); }
  return { xw, ix: (ij?.rows || []).map(r => [r[2], r[3]]) };
});
// 거리 마당(2번 훑기, 1과 1.414): mask 칸까지의 거리(m)
// 거리 마당 두 개를 한 번에(2번 훑기, 정수 5와 7 = 1과 1.4 칸, 255에서 멈춤): A = 차도가 아닌 칸까지, B = 보도까지. 단위는 칸/5
function chamfer2(g, kind) {
  const { nx, nz } = g, N = nx * nz, A = new Uint8Array(N), B = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const k = kind[i]; A[i] = k === 1 ? 255 : 0; B[i] = k === 2 ? 0 : 255; }
  const m = (v, w) => v < w ? v : w;
  for (let j = 0; j < nz; j++) for (let i = 0, k = j * nx; i < nx; i++, k++) {
    let a = A[k], b = B[k];
    if (i) { a = m(a, A[k - 1] + 5); b = m(b, B[k - 1] + 5); }
    if (j) { const u = k - nx; a = m(a, A[u] + 5); b = m(b, B[u] + 5); if (i) { a = m(a, A[u - 1] + 7); b = m(b, B[u - 1] + 7); } if (i < nx - 1) { a = m(a, A[u + 1] + 7); b = m(b, B[u + 1] + 7); } }
    A[k] = a > 255 ? 255 : a; B[k] = b > 255 ? 255 : b;
  }
  for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1, k = j * nx + i; i >= 0; i--, k--) {
    let a = A[k], b = B[k];
    if (i < nx - 1) { a = m(a, A[k + 1] + 5); b = m(b, B[k + 1] + 5); }
    if (j < nz - 1) { const u = k + nx; a = m(a, A[u] + 5); b = m(b, B[u] + 5); if (i < nx - 1) { a = m(a, A[u + 1] + 7); b = m(b, B[u + 1] + 7); } if (i) { a = m(a, A[u - 1] + 7); b = m(b, B[u - 1] + 7); } }
    A[k] = a > 255 ? 255 : a; B[k] = b > 255 ? 255 : b;
  }
  return [A, B];
}
async function costLayer(g) {
  const { nx, nz, C, kind } = g, N = nx * nz, cost = new Uint8Array(N), KQ = KC.map(v => Math.round(v * 20));
  const [dNon, dSw] = chamfer2(g, kind), q1 = 3.2 * 5 / C, q2 = 8 * 5 / C;
  for (let i = 0; i < N; i++) cost[i] = kind[i] === 1 ? (dNon[i] <= q1 && dSw[i] > q2 ? 27 : KQ[1]) : KQ[kind[i]];
  const X = await xwData(), x1 = g.x0 + (nx - 1) * C, z1 = g.z0 + (nz - 1) * C;
  const paint = (cx, cz, R, f) => { for (let j = max(0, floor((cz - R - g.z0) / C)), j1 = min(nz - 1, ceil((cz + R - g.z0) / C)); j <= j1; j++) for (let i = max(0, floor((cx - R - g.x0) / C)), i1 = min(nx - 1, ceil((cx + R - g.x0) / C)); i <= i1; i++) { const k = j * nx + i; if (kind[k] === 1) f(k, g.x0 + i * C - cx, g.z0 + j * C - cz); } };
  for (const [cx, cz] of X.ix) if (cx > g.x0 - 30 && cx < x1 + 30 && cz > g.z0 - 30 && cz < z1 + 30) paint(cx, cz, 28, (k, dx, dz) => { const r = hypot(dx, dz); if (r >= 6 && r <= 28) cost[k] = min(cost[k], 44); });
  for (const [cx, cz, ux, uz, hw] of X.xw) if (cx > g.x0 - 30 && cx < x1 + 30 && cz > g.z0 - 30 && cz < z1 + 30) paint(cx, cz, hw + 4, (k, dx, dz) => { const a = dx * ux + dz * uz, b = abs(dx * uz - dz * ux); if (abs(a) <= hw + 1.5 && b <= 2.2) cost[k] = 21; });
  g.cost = cost;
}
export const cellOf = (g, x, z) => { const i = Math.round((x - g.x0) / g.C), j = Math.round((z - g.z0) / g.C); return i < 0 || j < 0 || i >= g.nx || j >= g.nz ? -1 : j * g.nx + i; };
const free = (g, id) => id >= 0 && (hAt(g, id), !g.blk[id]);

// 막히지 않은 가장 가까운 칸 (목적지가 가게 간판처럼 건물 벽 위에 있거나, 집 앵커처럼 건물 안일 때)
export function nearestFree(g, id, maxR = 40) {
  if (free(g, id)) return id;
  if (id < 0) return -1;
  const ci = id % g.nx, cj = (id - ci) / g.nx;
  for (let r = 1; r <= maxR; r++) {
    let best = -1, bd = Infinity;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (max(abs(di), abs(dj)) !== r) continue;
      const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) continue;
      const k = j * g.nx + i; hAt(g, k); if (g.blk[k]) continue;
      const d = di * di + dj * dj + (g.kind[k] === 1 ? 6 : 0); // 같은 거리면 보도, 땅 쪽 (차도 한가운데 말고)
      if (d < bd) { bd = d; best = k; }
    }
    if (best >= 0) return best;
  }
  return -1;
}

// A* (8방향, 대각선은 양옆 칸이 열려 있어야). 시간 예산마다 한 프레임 쉰다.
//   배열은 다시 쓰고(큰 길마다 수 MB를 새로 잡지 않게) 힙은 형식 배열. 어림값은 x1.3(길 값이 최적보다 3% 안에서 늘고 펼치는 칸은 1/2~1/4로. 강남, 미아 14개 길에서 잼:
//   비용 1인 보도를 기준으로 한 어림이라 차도, 땅 칸이 섞인 도시에서는 그대로 두면 너무 넓게 퍼진다. 끈 당기기가 남은 굽이를 편다)
let POOL = null, POOLB = false, PLANNING = 0;
const DI = [1, -1, 0, 0, 1, 1, -1, -1], DJ = [0, 0, 1, -1, 1, -1, 1, -1];
async function astar(g, s, t, budget, maxExp = 450000, W = 1.3) {
  if (!g.cost) { g.cost = new Uint8Array(g.nx * g.nz); for (let i = 0; i < g.cost.length; i++) g.cost[i] = Math.round(KC[g.kind[i]] * 20); } // 집 안 칸 지도처럼 값 없이 온 것
  const N = g.nx * g.nz, nx = g.nx, nz = g.nz, C = g.C, blk = g.blk, kind = g.kind, hgt = g.hgt, cost = g.cost, C2 = C * .025, CD = C2 * SQRT2;
  let P = POOL;
  const mine = !POOLB; if (mine) { if (!P || P.gs.length < N) P = POOL = { gs: new Float32Array(N), came: new Int32Array(N), shut: new Uint8Array(N), hi: new Int32Array(65536), hf: new Float64Array(65536) }; POOLB = true; }
  else P = { gs: new Float32Array(N), came: new Int32Array(N), shut: new Uint8Array(N), hi: new Int32Array(65536), hf: new Float64Array(65536) };
  try {
    const gs = P.gs, came = P.came, shut = P.shut; let hi = P.hi, hf = P.hf, hn = 0;
    gs.fill(Infinity, 0, N); came.fill(-1, 0, N); shut.fill(0, 0, N);
    const tI = t % nx, tJ = (t - tI) / nx, WC = W * C, K = SQRT2 - 2;
    const push = (id, f) => {
      if (hn === hi.length) { const a = new Int32Array(hn * 2), b = new Float64Array(hn * 2); a.set(hi); b.set(hf); hi = P.hi = a; hf = P.hf = b; }
      let i = hn++;
      while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hi[i] = hi[p]; hf[i] = hf[p]; i = p; }
      hi[i] = id; hf[i] = f;
    };
    const pop = () => {
      const top = hi[0], lid = hi[--hn], lf = hf[hn];
      let i = 0;
      for (;;) { let m = i * 2 + 1; if (m >= hn) break; if (m + 1 < hn && hf[m + 1] < hf[m]) m++; if (hf[m] >= lf) break; hi[i] = hi[m]; hf[i] = hf[m]; i = m; }
      hi[i] = lid; hf[i] = lf;
      return top;
    };
    const hOf = (i, j) => { const dx = abs(i - tI), dz = abs(j - tJ); return (dx + dz + K * min(dx, dz)) * WC; };
    hAt(g, s); gs[s] = 0; push(s, hOf(s % nx, (s - s % nx) / nx));
    let best = s, bh = Infinity, n = 0, t0 = NOW();
    while (hn) {
      const u = pop(); if (shut[u]) continue; shut[u] = 1;
      if (u === t) return { path: back(came, t), ok: true, gs };
      const ui = u % nx, uj = (u - ui) / nx, hu = hOf(ui, uj); if (hu < bh) { bh = hu; best = u; }
      if (++n > maxExp) break;
      if (!(n & 1023) && NOW() - t0 > budget) { await tick(); t0 = NOW(); }
      const hu0 = hgt[u], cu = cost[u], gu = gs[u];
      for (let d = 0; d < 8; d++) {
        const di = DI[d], dj = DJ[d], i = ui + di, j = uj + dj; if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
        const v = j * nx + i; if (shut[v]) continue;
        const hv = hgt[v] === hgt[v] ? hgt[v] : hAt(g, v); if (blk[v]) continue;
        if (d > 3) { // 모서리를 비스듬히 자르지 않는다
          const a = u + di, b = u + dj * nx; if (hgt[a] !== hgt[a]) hAt(g, a); if (hgt[b] !== hgt[b]) hAt(g, b);
          if (blk[a] || blk[b]) continue;
        }
        const dg = d > 3, L = dg ? SQRT2 * C : C, dh = abs(hv - hu0);
        if (dh > .7 * L + .1 && !(kind[v] && kind[u])) continue; // 옹벽, 절벽 (도로면끼리는 계단, 경사로로 이어져 있다고 본다)
        let c = (cu + cost[v]) * (dg ? CD : C2); // 두 칸 값의 평균 x 길이 (값은 x20 정수)
        if (dh) c *= 1 + 2.5 * min(1, dh / L);
        c += gu;
        if (c < gs[v]) { gs[v] = c; came[v] = u; push(v, c + hOf(i, j)); }
      }
    }
    return { path: back(came, best), ok: false, gs };
  } finally { if (mine) POOLB = false; }
}
function back(came, t) { const out = [t]; for (let u = came[t]; u >= 0; u = came[u]) out.push(u); return out.reverse(); }

// 두 칸 사이를 곧게 걸어도 되는지: 지나는 칸이 모두 열려 있고, 곧은 길의 값(칸 값 x 길이)이 A* 길 값보다 크지 않다
//   (차도를 비스듬히 오래 가로지르거나 보도를 버리고 질러가는 곧은 선을 막는다). lim이 없으면 두 끝 칸 값까지만 허용
export function los(g, a, b, lim) {
  const nx = g.nx, ai = a % nx, aj = (a - ai) / nx, bi = b % nx, bj = (b - bi) / nx, cm = max(cellCost(g, a), cellCost(g, b));
  const n = max(abs(bi - ai), abs(bj - aj)) * 2; if (!n) return true;
  const step = hypot(bi - ai, bj - aj) * g.C / n; let sum = 0;
  for (let k = 1; k < n; k++) {
    const fi = ai + (bi - ai) * k / n, fj = aj + (bj - aj) * k / n, id0 = Math.round(fj) * nx + Math.round(fi);
    for (const id of [id0, floor(fj) * nx + floor(fi), ceil(fj) * nx + ceil(fi)]) { hAt(g, id); if (g.blk[id]) return false; }
    const c = cellCost(g, id0); sum += c * step;
    if (lim == null ? c > cm + .01 : sum > lim) return false;
  }
  return true;
}
// 칸 경로를 꺾이는 곳만 남긴 점 목록으로 (값을 아는 끈 당기기)
function pull(g, P, gs) {
  if (P.length < 3) return P;
  const out = [P[0]]; let a = 0;
  while (a < P.length - 1) { let b = P.length - 1; while (b > a + 1 && !los(g, P[a], P[b], gs ? (gs[P[b]] - gs[P[a]]) * 1.03 + .5 : void 0)) b--; out.push(P[b]); a = b; }
  return out;
}
const xzOf = (g, id) => { const i = id % g.nx; return [g.x0 + i * g.C, g.z0 + (id - i) / g.nx * g.C]; };

// 청크 칸 지도 캐시: 500m 청크마다 1m 칸(막힘, 도로 종류, 값, 땅 높이)을 한 번 그려 두고 길 찾기는 줄만 복사해 붙인다.
//   그리기는 둘레 12m를 더 그려 골목, 보도 거리 값이 청크 경계에서 끊기지 않게 한 뒤 잘라 낸다. 걷는 동안 뒤에서(프레임당 2ms) 미리 그린다.
//   청크나 이웃 청크의 건물, 도로가 다시 실리면(다른 객체) 다시 그린다. 내려간(없어진) 청크는 그려 둔 그대로 쓴다. 최근 6장(약 10MB)만 둔다
const TILES = new Map(), TQ = [], AP = 12, TMAX = 6;
let pumping = false;
const tkey = (tx, tz) => tx * 65536 + tz;
function depsOf(G, tx, tz) {
  const col = G.streamer?.collider, d = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) d.push(col?.byChunk?.get(`${tx + a},${tz + b}`) || null, col?._p?.get(tkey(tx + a, tz + b)) || null);
  return d;
}
// 이 청크나 이웃 청크에 실린 자료가 있나 (이웃 건물이 경계를 넘어올 수 있다)
const loaded = (G, tx, tz) => { const col = G.streamer?.collider; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (col?._p?.get(tkey(tx + a, tz + b)) || col?.byChunk?.get(`${tx + a},${tz + b}`)) return true; return false; };
function tileOk(G, T) {
  if (!T) return false;
  const d = depsOf(G, T.tx, T.tz);
  for (let i = 0; i < d.length; i++) if (d[i] && d[i] !== T.deps[i]) return false; // 새로 실렸거나 바뀌었다 (없어진 건 괜찮다)
  return true;
}
async function buildTile(G, tx, tz) {
  const deps = depsOf(G, tx, tz), X = tx * CS, Z = tz * CS;
  const g = await buildGrid(G, X - AP, Z - AP, X + CS + AP, Z + CS + AP, 1, 2, false, true);
  const M = CS * CS, blk = new Uint8Array(M), kind = new Uint8Array(M), cost = new Uint8Array(M), hgt = new Float32Array(M);
  for (let j = 0; j < CS; j++) { const o = (j + AP) * g.nx + AP, e = o + CS, d = j * CS; blk.set(g.blk.subarray(o, e), d); kind.set(g.kind.subarray(o, e), d); cost.set(g.cost.subarray(o, e), d); hgt.set(g.hgt.subarray(o, e), d); }
  return { tx, tz, deps, blk, kind, cost, hgt, t: NOW() };
}
async function pump(G) {
  if (pumping) return; pumping = true;
  try {
    while (TQ.length) {
      const [tx, tz] = TQ.shift(), k = tkey(tx, tz);
      if (tileOk(G, TILES.get(k)) || !loaded(G, tx, tz)) continue;
      const t0 = NOW(), T = await buildTile(G, tx, tz).catch(e => { console.warn('[nv] tile', e); return null; }); if (!T) continue;
      if (globalThis.__navDbg) console.log('[nv] tile', tx, tz, Math.round(NOW() - t0));
      TILES.delete(k); TILES.set(k, T);
      while (TILES.size > TMAX) TILES.delete(TILES.keys().next().value);
    }
  } finally { pumping = false; }
}
/** 이 범위를 덮는 청크 칸 지도를 뒤에서 미리 그린다 */
export function warm(G, x0, z0, x1 = x0, z1 = z0) {
  for (let tx = floor(x0 / CS); tx <= floor(x1 / CS); tx++) for (let tz = floor(z0 / CS); tz <= floor(z1 / CS); tz++) {
    if (!tileOk(G, TILES.get(tkey(tx, tz))) && loaded(G, tx, tz) && !TQ.some(q => q[0] === tx && q[1] === tz)) TQ.push([tx, tz]);
  }
  if (TQ.length) void pump(G);
}
let E0 = null;
const EMPTY = () => E0 ||= { blk: new Uint8Array(CS * CS), kind: new Uint8Array(CS * CS), cost: new Uint8Array(CS * CS).fill(25), hgt: new Float32Array(CS * CS).fill(NaN) };
// 캐시만으로 1m 칸 지도를 붙인다. 모자라는 청크가 있으면 null
function assemble(G, x0, z0, x1, z1) {
  x0 = floor(x0); z0 = floor(z0); x1 = ceil(x1); z1 = ceil(z1);
  const T = new Map();
  for (let tx = floor(x0 / CS); tx <= floor(x1 / CS); tx++) for (let tz = floor(z0 / CS); tz <= floor(z1 / CS); tz++) {
    const k = tkey(tx, tz), t = TILES.get(k);
    if (!tileOk(G, t)) { if (loaded(G, tx, tz)) return null; T.set(k, EMPTY()); continue; } // 둘레까지 실린 자료가 없는 청크는 빈 땅(바로 그려도 같다)
    T.set(k, t); TILES.delete(k); TILES.set(k, t); // 최근에 쓴 것으로
  }
  const nx = x1 - x0 + 1, nz = z1 - z0 + 1, N = nx * nz;
  const blk = new Uint8Array(N), kind = new Uint8Array(N), cost = new Uint8Array(N), hgt = new Float32Array(N);
  for (let j = 0; j < nz; j++) {
    const z = z0 + j, tz = floor(z / CS), lz = z - tz * CS;
    for (let x = x0; x <= x1;) {
      const tx = floor(x / CS), lx = x - tx * CS, n = min(CS - lx, x1 - x + 1), t = T.get(tkey(tx, tz)), o = lz * CS + lx, d = j * nx + (x - x0);
      blk.set(t.blk.subarray(o, o + n), d); kind.set(t.kind.subarray(o, o + n), d); cost.set(t.cost.subarray(o, o + n), d); hgt.set(t.hgt.subarray(o, o + n), d);
      x += n;
    }
  }
  return { x0, z0, C: 1, nx, nz, blk, kind, cost, hgt, dyn: [], G, tiles: true };
}

// 길가 소품(벤치, 기둥, 정류장, 자전거 거치대 등 collider.propObstacles)은 둘레 그림이 자주 바뀌어 캐시에 넣지 않고, 길을 찾을 때마다 얹는다.
//   빼 두면 소품 둘레에서 미끄러지며 제자리를 맴돈다 (움직이긴 해서 막힘으로도 안 잡힌다)
//   길거리 물체(가로수 줄기, 가로등, 신호등 기둥, 정류장 벽, 지하철 출입구 캐노피 벽: carjack obstacles, 플레이어 둘레 55m)와
//   골목에 세워 둔 차(traffic.parked)도 같은 까닭으로 얹는다. 출구에 내리자마자 캐노피 벽, 세운 차 둘레를 맴돌던 것
function props(G, g) {
  const col = G.streamer?.collider, L = col?.propObstacles || [];
  const { x0, z0, C, nx, nz, blk } = g, x1 = x0 + (nx - 1) * C, z1 = z0 + (nz - 1) * C, R = .35;
  const cap = (ax, az, bx, bz, r) => { // 선분 둘레 r
    const i0 = max(0, floor((min(ax, bx) - r - x0) / C)), i1 = min(nx - 1, ceil((max(ax, bx) + r - x0) / C)), j0 = max(0, floor((min(az, bz) - r - z0) / C)), j1 = min(nz - 1, ceil((max(az, bz) + r - z0) / C));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (segD2(x0 + i * C, z0 + j * C, ax, az, bx, bz) < r * r) blk[j * nx + i] = 1;
  };
  let ob = null; try { ob = G.cj?.obstacles; } catch { /* 아직 안 실림 */ }
  for (const o of ob || []) if (max(o.ax, o.bx) > x0 - 2 && min(o.ax, o.bx) < x1 + 2 && max(o.az, o.bz) > z0 - 2 && min(o.az, o.bz) < z1 + 2) cap(o.ax, o.az, o.bx, o.bz, o.r + R);
  const mc = G.st?.car; // 내가 세워 둔 차
  if (G.st?.mode === 'walk' && mc?.pos && isFinite(mc.pos.x) && mc.pos.x > x0 - 6 && mc.pos.x < x1 + 6 && mc.pos.z > z0 - 6 && mc.pos.z < z1 + 6) { const yw = (mc.yaw || 0) + PI, fx = Math.sin(yw), fz = Math.cos(yw); cap(mc.pos.x - fx * 2.3, mc.pos.z - fz * 2.3, mc.pos.x + fx * 2.3, mc.pos.z + fz * 2.3, .95 + R); }
  for (const q of G.traffic?.parked || []) {
    const m = q.motion; if (!m || m[4] < x0 - 6 || m[4] > x1 + 6 || m[6] < z0 - 6 || m[6] > z1 + 6) continue;
    const fx = Math.sin(m[9]), fz = Math.cos(m[9]), hl = (q.len || 4.5) * .5, hw = (q.wid || 1.8) * .5;
    cap(m[4] - fx * hl, m[6] - fz * hl, m[4] + fx * hl, m[6] + fz * hl, hw + R); // 차 몸통을 끝이 둥근 막대로
  }
  for (const b0 of L) {
    if (b0.ledge || b0.x1 < x0 || b0.x0 > x1 || b0.z1 < z0 || b0.z0 > z1) continue;
    for (const q of col.quads ? col.quads(b0) : [b0]) {
      const P = q.pts; if (!P || P.length < 6) continue;
      const i0 = max(0, floor((b0.x0 - R - x0) / C)), i1 = min(nx - 1, ceil((b0.x1 + R - x0) / C)), j0 = max(0, floor((b0.z0 - R - z0) / C)), j1 = min(nz - 1, ceil((b0.z1 + R - z0) / C));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = x0 + i * C, z = z0 + j * C; if (inPoly(x, z, P) || polyDist2(x, z, P) < R * R) blk[j * nx + i] = 1; }
    }
  }
}

// 칸 지도를 그릴 때 실려 있던 청크 표시: 먼 청크는 길을 찾은 뒤에야 건물, 도로가 실린다. 새로 실린 청크가 있으면 지도를 다시 그린다
//   (없던 건물을 모르고 곧게 걸어 벽에 붙던 것: 디지털미디어시티역까지 1km 길)
function sigOf(G, x0, z0, x1, z1) {
  const col = G.streamer?.collider; let s = '';
  for (let tx = floor(x0 / CS); tx <= floor(x1 / CS); tx++) for (let tz = floor(z0 / CS); tz <= floor(z1 / CS); tz++) s += (col?.byChunk?.get(`${tx},${tz}`) ? 1 : 0) + (col?._p?.get(tkey(tx, tz)) ? 2 : 0);
  return s;
}
/** 지도를 그린 뒤 새로 실린 청크가 있나 (내려간 청크는 그대로 둔다) */
export function stale(G, g) {
  if (!g?.sig) return false;
  const n = sigOf(G, ...g.sb);
  for (let i = 0; i < n.length; i++) if ((+n[i] & ~+g.sig[i]) !== 0) return true;
  return false;
}

/** 길 찾기. o.grid가 이 구간을 덮으면 다시 쓰고(막힘 표시가 남아 있다), 아니면 캐시에서 붙이거나 새로 그린다. */
export async function plan(G, sx, sz, tx, tz, o = {}) {
  PLANNING++;
  try { return await plan0(G, sx, sz, tx, tz, o); } finally { PLANNING--; }
}
async function plan0(G, sx, sz, tx, tz, o) {
  const d = hypot(tx - sx, tz - sz), M = 30 + min(90, d * .25);
  let g = o.grid;
  const covers = g && !stale(G, g) && min(sx, tx) - 8 >= g.x0 && min(sz, tz) - 8 >= g.z0 && max(sx, tx) + 8 <= g.x0 + (g.nx - 1) * g.C && max(sz, tz) + 8 <= g.z0 + (g.nz - 1) * g.C;
  const T0 = NOW(), ST = o.stats;
  if (!covers) {
    const x0 = min(sx, tx) - M, z0 = min(sz, tz) - M, x1 = max(sx, tx) + M, z1 = max(sz, tz) + M, sig = sigOf(G, x0, z0, x1, z1); // 그리기 전에 (그리는 동안 실린 청크는 다음에 다시)
    g = o.cache === false ? null : assemble(G, x0, z0, x1, z1);
    if (!g) {
      // 캐시가 없으면 이번 구간만 바로 그린다(높이는 A*가 볼 때 잰다). 1m 칸을 70만 칸까지(대각 700m 길) 지키고, 그 위로만 칸을 키운다
      const C = max(1, sqrt((x1 - x0) * (z1 - z0) / 700000));
      g = await buildGrid(G, x0, z0, x1, z1, C, o.budget ?? 4, true);
      if (o.cache !== false) warm(G, x0, z0, x1, z1);
    }
    g.sig = sig; g.sb = [x0, z0, x1, z1];
  }
  if (!covers && g.G) props(G, g);
  for (const [x, z, r] of g.dyn) { const c = cellOf(g, x, z); if (c < 0) continue; const ci = c % g.nx, cj = (c - ci) / g.nx, k = ceil(r / g.C); for (let j = cj - k; j <= cj + k; j++) for (let i = ci - k; i <= ci + k; i++) if (i >= 0 && j >= 0 && i < g.nx && j < g.nz && (i - ci) ** 2 + (j - cj) ** 2 <= k * k) g.blk[j * g.nx + i] = 1; }
  const s = nearestFree(g, cellOf(g, sx, sz), 12), t = nearestFree(g, cellOf(g, tx, tz), o.goalR ?? 40);
  if (s < 0 || t < 0) return { pts: [[tx, tz]], ok: false, part: true, grid: g };
  if (ST) { ST.grid = NOW() - T0; ST.cached = !!g.tiles; }
  const T1 = NOW(), r = await astar(g, s, t, o.budget ?? 4, o.maxExp, o.w);
  if (ST) { ST.astar = NOW() - T1; ST.cells = g.nx * g.nz; ST.C = g.C; }
  const pts = pull(g, r.path, r.gs).map(id => xzOf(g, id));
  pts[0] = [sx, sz];
  return { pts, ok: r.ok, part: !r.ok, grid: g, end: xzOf(g, t) };
}

// 다가오는 차: 건널 길(연석에서 길 건너편까지 W m)에 차 몸통이 2.2m 안으로 들어오는 때가, 사람 걸음(초속 1.4m)으로 다 건너기 전이면 기다린다
function carComing(G, x, z, ux, uz, W) {
  const A = G.traffic?.agents; if (!A) return false;
  const H = min(8, W / 1.4 + 1), bx = x + ux * W, bz = z + uz * W;
  for (const a of A) {
    const m = a.motion; if (!a.active || !m) continue;
    const cx = m[4], cz = m[6]; if (abs(cx - x) > 70 || abs(cz - z) > 70) continue;
    const v = m[2] > 0 ? 0 : m[1] || 0; if (v < .5) continue; // 멈춘 차(정지선, 신호 대기)는 보내지 않는다
    const fx = Math.sin(m[9]), fz = Math.cos(m[9]), hl = (a.len || 4.5) * .5 + 2.2;
    for (let t = 0; t <= H; t += .25) {
      const qx = cx + fx * v * t, qz = cz + fz * v * t;
      if (segD2(qx, qz, x, z, bx, bz) < hl * hl) return true; // 몸통을 원 하나(반지름 반 길이 + 2.2m)로
    }
  }
  return false;
}

/**
 * 걷기 도우미: 경로를 따라 가상 W 키와 카메라 방향으로 걷는다. 막히면(사람, 차, 소품) 그 자리를 막힘으로 표시하고 다시 찾는다.
 * go(x, z, { r }) -> Promise<'arrived'|'stopped'|'failed'>, step(dt)는 프레임마다 부른다.
 */
export function walker(G, wo = {}) {
  const st = G.st, keys = G.keys;
  let job = null, w = false, running = false;
  // 자동생활만 속도를 선택한다. 모바일의 ShiftLeft와 이미 누르고 있던 실제 키는 건드리지 않는다.
  const run = v => {
    if (v && w && job?.canRun) {
      if (!keys.has('ShiftRight')) { keys.add('ShiftRight'); running = true; }
    } else if (running) { keys.delete('ShiftRight'); running = false; }
  };
  const press = v => {
    if (v) {
      if (!keys.has('KeyW')) { keys.add('KeyW'); w = true; }
    } else {
      run(false);
      if (w) { keys.delete('KeyW'); w = false; }
    }
  };
  const end = res => { const j = job; job = null; press(false); j?.done(res); };
  async function replan(j) {
    j.busy = true; j.canRun = false;
    press(false);
    const p = st.pos, r = await plan(G, p.x, p.z, j.x, j.z, { grid: j.grid, goalR: j.goalR, budget: wo.budget });
    if (job !== j) return;
    j.grid = r.grid; j.pts = r.pts.length > 1 ? r.pts : [r.pts[0], r.end || [j.x, j.z]]; j.i = 1; j.part = r.part; j.end = r.part ? j.pts[j.pts.length - 1] : r.end; j.busy = false; j.lp = [p.x, p.z]; j.st = 0; j.wi = -1; // 끝까지 못 가는 길이면 갈 수 있는 마지막 점이 끝
    // 미리 각 꺾임점에서 끝까지의 길이를 합산한다. 직선 단축과 재탐색 뒤에도 남은 길은 O(1).
    if (wo.pace) {
      const a = j.pts, tail = j.tail = new Float32Array(a.length);
      for (let i = a.length - 2; i > 0; i--) tail[i] = tail[i + 1] + hypot(a[i][0] - a[i + 1][0], a[i][1] - a[i + 1][1]);
    }
  }
  return {
    run, get running() { return running; },
    get on() { return !!job; }, get job() { return job; }, get waiting() { return job?.wait === 1; }, get yielding() { return job?.wait === 2; },
    go(x, z, o = {}) {
      if (job) end('stopped');
      return new Promise(done => { job = { x, z, r: o.r ?? 2, goalR: o.goalR, done, pts: null, i: 1, st: 0, stuck: 0, lp: null, busy: false, grid: null }; void replan(job); });
    },
    stop() { if (job) end('stopped'); },
    step(dt) {
      const j = job; if (!j) return;
      j.canRun = false;
      if (st.mode !== 'walk') return end('stopped');
      const p = st.pos, dGoal = hypot(j.x - p.x, j.z - p.z);
      if (dGoal <= j.r) return end('arrived');
      if ((j.wm = (j.wm || 0) - dt) <= 0) { j.wm = 3; warm(G, p.x - 120, p.z - 120, p.x + 120, p.z + 120); if (!j.busy && j.grid && stale(G, j.grid)) { j.grid = null; void replan(j); } } // 다음 길 찾기가 캐시로 바로 되게, 새로 실린 건물이 있으면 다시 찾기
      if (j.busy || !j.pts) { press(false); return; }
      // 갈 수 있는 끝(목적지가 건물 안이면 그 앞 칸)에 닿으면 도착으로 친다
      if (j.end && hypot(j.end[0] - p.x, j.end[1] - p.z) < 1.4 && j.i >= j.pts.length - 1) return end(j.part ? 'failed' : 'arrived');
      while (j.i < j.pts.length - 1 && hypot(j.pts[j.i][0] - p.x, j.pts[j.i][1] - p.z) < 1.3) j.i++;
      // 다음 꺾임점이 곧게 보이면 바로 그쪽으로 (지나쳐 되돌아오지 않게)
      if (j.i < j.pts.length - 1 && j.grid) { const a = cellOf(j.grid, p.x, p.z), b = cellOf(j.grid, ...j.pts[j.i + 1]); if (a >= 0 && b >= 0 && free(j.grid, a) && los(j.grid, a, b)) j.i++; }
      const [wx, wz] = j.pts[j.i], want = atan2(wx - p.x, wz - p.z) - PI;
      let dy = want - st.camYaw; dy = atan2(Math.sin(dy), Math.cos(dy));
      st.camYaw += max(-1, min(1, dy)) * min(1, dt * 7); // 사람처럼 부드럽게 돈다
      // 보행 신호: 보도에서 찻길(횡단보도 판 포함)로 막 들어서려 할 때, 건너는 방향의 보행등이 빨강이면 연석에서 기다린다.
      //   신호는 교통 모듈의 그 교차로 신호(시민 보행자와 같은 규칙, traffic.pedGo). 이미 건너는 중이면 깜빡여도 마저 건넌다. 신호 없는 곳은 그냥 건넌다
      if (j.grid) {
        const g = j.grid, here = cellOf(g, p.x, p.z), fx = -Math.sin(st.camYaw), fz = -Math.cos(st.camYaw), ahead = cellOf(g, p.x + fx * 1.4, p.z + fz * 1.4), onR = k => k === 1 || k === 3, car = id => g.kind[id] === 3 || g.kind[id] === 1 && cellCost(g, id) > 2; // 골목(값 1.35)은 신호를 보지 않는다
        if (j.tail && j.end && !j.part && abs(dy) < .42 && !j.stuck) {
          const leg = hypot(wx - p.x, wz - p.z);
          // 건물 안을 찍은 경우 실제 도달 가능한 끝점, 그 외에는 진입 반경까지.
          j.remaining = leg + j.tail[j.i] - max(1.4, j.r - hypot(j.end[0] - j.x, j.end[1] - j.z));
          j.canRun = leg > 3.5 && dGoal > j.r + 4;
          for (let d = 0; d <= 4 && j.canRun; d++) {
            const id = cellOf(g, p.x + fx * d, p.z + fz * d);
            if (id < 0 || car(id)) j.canRun = false;
          }
        }
        if (here >= 0 && ahead >= 0 && !onR(g.kind[here]) && onR(g.kind[ahead])) {
          const dx = wx - p.x, dz = wz - p.z, L = hypot(dx, dz) || 1, mx = p.x + dx / L * min(L, 10), mz = p.z + dz / L * min(L, 10);
          const tr = G.traffic, go = !car(ahead) || typeof tr?.pedGo !== 'function' || tr.pedGo(mx, mz, dx / L, dz / L);
          if (!go && (j.wt = (j.wt || 0) + dt) < 75) { press(false); j.wait = 1; j.st = 0; j.lp = [p.x, p.z]; j.wi = -1; return; }
          // 초록불이거나 신호 없는 길(골목 포함)이어도 다가오는 차가 3초 안에 건널 자리를 지나면 보내고 건넌다 (한 번에 15초까지)
          let Wd = 1.4; for (; Wd < 40; Wd += 1) { const c = cellOf(g, p.x + dx / L * Wd, p.z + dz / L * Wd); if (c < 0 || !onR(g.kind[c])) break; }
          if (carComing(G, p.x, p.z, dx / L, dz / L, Wd) && (j.wc = (j.wc || 0) + dt) < 15) { press(false); j.wait = 2; j.st = 0; j.lp = [p.x, p.z]; j.wi = -1; return; }
        } else if (onR(g.kind[here] ?? 0)) j.wt = j.wc = 0;
        j.wait = 0;
      }
      if (!j.canRun) run(false);
      press(abs(dy) < 1.3); // 뒤로 돌 때는 멈춰서 돈다
      if ((j.st += dt) > 1.2) {
        const mv = j.lp ? hypot(p.x - j.lp[0], p.z - j.lp[1]) : 9; j.lp = [p.x, p.z]; j.st = 0;
        // 움직이긴 하는데 다음 꺾임점에 가까워지지 않는 것(무언가 둘레를 미끄러지며 맴돌기)도 막힘으로 친다
        const wd = hypot(j.pts[j.i][0] - p.x, j.pts[j.i][1] - p.z), noGain = j.wi === j.i && j.wd - wd < .35; j.wi = j.i; j.wd = wd;
        if (w && (mv < .5 || noGain)) {
          // 막혔다: 바로 앞(1.2m)을 잠시 막힘으로 표시하고 다시 찾는다. 네 번 넘게 막히면 실패로 돌려준다(부른 쪽이 정한다)
          if (++j.stuck > 4) return end('failed');
          j.grid?.dyn.push([p.x - Math.sin(st.camYaw) * 1.2, p.z - Math.cos(st.camYaw) * 1.2, .9]);
          void replan(j);
        } else if (mv > 1.2) j.stuck = max(0, j.stuck - 1); /* 1.2초에 1.2 m: 걷기 1.4 m/s면 잘 가고 있다 */
      }
    },
  };
}
export const _q = () => ({ n: TQ.length, p: pumping, tiles: TILES.size }); // 시험용
