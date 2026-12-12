// 워커 전용 입체 도로 구조물: 보행 육교 상판, 계단, 산악 터널 입구, 지하차도 진입로(옹벽)와 상자형 입구
// (scripts/build-road-structures.mjs가 굽는 public/data/road-structures.bin)
// Vite 번들 밖 모듈(public/structs): init에 데이터가 있을 때만 워커가 URL로 불러온다.
// 청크마다: 첫 점(터널은 각 입구)이 이 청크에 든 구조물만 그리고, 육교,계단 위로는 걸을 수 있게 길(ys) 목록을 돌려준다.
// 같은 자리의 평면 보행로(c >= 6)는 감춘다(차도 위를 납작하게 가로지르던 육교 띠 제거).
const { min, max, hypot, ceil, abs } = Math;
const dir = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = hypot(dx, dz) || 1; return [dx / L, dz / L, L]; };
const segD = (x, z, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, t = L ? max(0, min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0;
  return hypot(x - a[0] - t * dx, z - a[1] - t * dz);
};
// 점이 폴리라인 처음,끝 너머가 아니고 옆에 있는지 (처음,끝 선분의 수직선 안쪽)
const onPart = (x, z, P) => {
  const a = dir(P[0], P[1]), b = dir(P.at(-2), P.at(-1));
  return (x - P[0][0]) * a[0] + (z - P[0][1]) * a[1] >= -.5 && (x - P.at(-1)[0]) * b[0] + (z - P.at(-1)[1]) * b[1] <= .5;
};
const polyD = (x, z, P) => { let d = 1e9; for (let i = 1; i < P.length; i++) d = min(d, segD(x, z, P[i - 1], P[i])); return d; };

let box, ht, TB, han, curW = [], curIn = () => 0, curV = null;
// 교각 거부 목록(scripts/build-pier-veto.mjs): 기둥 자리가 이웃 청크에만 있는 지상 차도 위인 상판 꼭짓점. 워커는 자기 청크 도로만 알아서 따로 굽는다
// 램프 끝 높이 상한(scripts/build-deck-ends.mjs): 워커 sk 키(4 m 칸) -> 높이. 땅 끝에서 다리 줄기를 따라 잰 거리 x 기울기라 램프가 한 조각 안에서 급히 솟지 않는다
const DECK = await fetch(new URL('../data/deck-ends.json', import.meta.url)).then(r => r.ok ? r.json() : {})
  .catch(() => import('node:fs').then(fs => JSON.parse(fs.readFileSync(new URL('../data/deck-ends.json', import.meta.url), 'utf8')))).catch(() => ({}));
const VETO = await fetch(new URL('../data/pier-veto.json', import.meta.url)).then(r => r.ok ? r.json() : {}).catch(() => ({}));
// I: 워커 init 자료(structs, tables), box, ht: 워커 전역 함수(지연 모듈이라 순환 import 대신 init 때 받는다)
export function mk(I, b, h) {
  box = b; ht = h; TB = I.tables; han = I.hanBridges || [];
  const dv = new DataView(I.structs), items = [];
  for (let k = 0, n = dv.getUint32(4, true), o = 8; k < n; k++) {
    const t = dv.getUint8(o), w = dv.getUint8(o + 1) / 10, m = dv.getUint16(o + 2, true), P = [], Y = [];
    o += 4;
    for (let i = 0; i < m; i++, o += 10) { P.push([dv.getInt32(o, true) / 10, dv.getInt32(o + 4, true) / 10]); Y.push(dv.getInt16(o + 8, true) / 10); }
    items.push({ t, w, P, Y });
  }
  // 평지 입구의 산악 터널: 입구에서 덮개가 땅에 묻히는 곳까지는 열린 진입로(type 3)가 그린다. 진입로 땅쪽 끝은 터널 끝점과 같은 자리
  // (scripts/fix-tunnel-cover.mjs). 터널 입구벽과 속은 진입로 안쪽 끝부터
  for (const it of items) if (it.t == 2) it.op = [it.P[0], it.P.at(-1)].map(p => { const r = items.find(r => r.t == 3 && r.P.at(-1)[0] == p[0] && r.P.at(-1)[1] == p[1]); return r ? plen(r.P) : 0; });
  // SM 대입과 같은 작업 안에서 ready를 보내므로 첫 build 전에 준비가 끝난다
  self.postMessage({ type: 'ready' });
  const f = (ch, ...X) => build(items, ch, X);
  f.p = piers; f.e = k => DECK[k]; f.h = southOverpass;
  return f;
}

// 한강대교 남단 교차로를 가로지르는 고가차도 두 방향. 지형 평균에 따른
// 처짐으로 17.5 m 차도 위에 20 m짜리 상판이 걸렸다. 양 끝의 기존 이음 높이를
// 유지하면서 교차부 노면을 24.9 m로 올린다 (상판 밑 1.38 m 제외 순고 5 m 이상).
function southOverpass(P, Y) {
  const a = P[0][0] < P.at(-1)[0] ? 0 : P.length - 1, b = P.length - 1 - a;
  if (abs(P[a][0] + 1985) > 4 || abs(P[a][1] - 5832) > 4 ||
      abs(P[b][0] + 1712) > 12 || abs(P[b][1] - 6003) > 2) return;
  const [x,z] = P[a], [ux,uz,len] = dir(P[a], P[b]);
  for (let i = 1; i < Y.length - 1; i++) {
    const s = (P[i][0] - x) * ux + (P[i][1] - z) * uz;
    const t = max(0, min(1, (s - 140) / (len - 140)));
    // 서쪽은 짧은 접속로. 10% 경사 끝에서 16 m에 걸쳐 수평으로 전환.
    const rise = Y[a] + s * .1, end = 24.9 + (Y[b] - 24.9) * t*t*(3 - 2*t);
    const k = max(0, .8 - abs(rise - end));
    Y[i] = min(rise, end) - k*k / 3.2;
  }
}

// 폴리라인 위 거리 s의 점, 방향, 높이
function along(P, Y, s) {
  let i = 1, acc = 0;
  for (; i < P.length - 1; i++) { const L = dir(P[i - 1], P[i])[2]; if (acc + L >= s) break; acc += L; }
  const [ux, uz, L] = dir(P[i - 1], P[i]), t = min(1, max(0, (s - acc) / L));
  return [P[i - 1][0] + ux * L * t, P[i - 1][1] + uz * L * t, Y[i - 1] + (Y[i] - Y[i - 1]) * t, ux, uz];
}
// 터널 천장 높이: 땅까지 깊이 d에서 덮개 .7 m를 뺀 값, 2.9 m(작은 차가 지나는 높이) ~ 6.1 m
const tH = d => min(6.1, max(2.9, d - .7));
// 폴리라인의 거리 a ~ b 구간을 4 m 간격 점으로
function cut(P, Y, a, b) {
  const n = max(1, ceil((b - a) / 4)), Q = [], H = [];
  for (let k = 0; k <= n; k++) { const v = along(P, Y, a + (b - a) * k / n); Q.push([v[0], v[1]]); H.push(v[2]); }
  return [Q, H];
}
const plen = P => { let L = 0; for (let i = 1; i < P.length; i++) L += dir(P[i - 1], P[i])[2]; return L; };
// 상판,계단 점을 1 m 간격으로 (extrude, ribbon이 노면 높이를 점마다 읽음)
function dense(P, Y, step) {
  const L = plen(P), n = max(1, ceil(L / step)), Q = [], H = [];
  for (let k = 0; k <= n; k++) { const a = along(P, Y, L * k / n); Q.push([a[0], a[1]]); H.push(a[2]); }
  return [Q, H];
}

// 워커 extrude와 같은 정점 규약(B.v(x, y, z, 법선, 색, det, u, v), B.q)으로 점마다 높이 Y를 받는 판
const segN = (P, i) => { const [ux, uz] = dir(P[i ? i - 1 : 0], P[i + 1 < P.length ? i + 1 : i]); return [-uz, ux]; };
function extrude(B, P, Y, prof, col) {
  for (let e = 0; e + 1 < prof.length; e++) {
    // 높이(ya, yb)는 수 또는 점마다의 배열 (옹벽 윗선처럼 땅을 따라가는 단면)
    const [oa, ya] = prof[e], [ob, yb] = prof[e + 1], [ny, n0] = dir([oa, ya.at ? ya[0] : ya], [ob, yb.at ? yb[0] : yb]), no = -n0;
    let prev = -1, arc = 0;
    for (let i = 0; i < P.length; i++) {
      if (i) arc += dir(P[i - 1], P[i])[2];
      const [nx, nz] = segN(P, i), [px, pz] = P[i], fnx = nx * no, fnz = nz * no, k = .72 + .16 * ny + .1 * abs(fnx), sh = col.map(v => v * k);
      const V = (o, y, u) => B.v(px + nx * o, Y[i] + (y.at ? y[i] : y), pz + nz * o, fnx, ny, fnz, sh, -1, u, arc);
      const va = V(oa, ya, 0), vb = V(ob, yb, 1);
      if (prev >= 0) B.q(prev, prev + 1, vb, va);
      prev = va;
    }
  }
}

function build(items, ch, [B, ways]) {
  const near = !!ways, ext = (...a) => extrude(B, ...a);
  // 땅 위 차도(동네길 이상, 교량 제외) 위에는 육교 기둥을 세우지 않는다
  const onGround = (x, z, pad) => ways.some(r => r.c <= 4 && !r.b && r.pts.some((p, i) => i && segD(x, z, r.pts[i - 1], p) < r.w * .5 + pad));
  const cx0 = ch.tx * 500, cz0 = ch.tz * 500, inCh = p => p[0] >= cx0 && p[0] < cx0 + 500 && p[1] >= cz0 && p[1] < cz0 + 500;
  const mine = items.filter(it => polyD(cx0 + 250, cz0 + 250, it.P) < 360); // 긴 터널은 점이 멀어도 경로가 지나가면 포함
  const out = [];
  curW = []; curIn = inCh; // 방음벽(type 6)은 그리지 않는다
  const vv = VETO[ch.tx + ',' + ch.tz]; curV = null;
  if (vv) { curV = new Set(); for (let i = 0; i < vv.length; i += 2) curV.add(vv[i] + ',' + vv[i + 1]); }
  if (near) medianBarriers(B, ways, inCh);
  if (!mine.length || !near && mine.every(it => it.t != 2)) return;
  // 워커는 roadSegs를 ways.filter로 만든다: 이 청크의 ways 배열에서만 상판,계단 길을 덧붙여 돌려준다(본 루프가 평면 띠로 다시 그리지 않게 ways에는 넣지 않음)
  if (near) ways.filter = f => [...ways, ...out].filter(f);
  const steel = TB[11], rail = TB[9], conc = TB[15], dark = [.012, .012, .014], ASP = TB[4][1].map(v => v ** 2.2), WHT = [.78, .78, .74], TILE = [.62, .6, .52], UPW = [.2, .2, .21], CEIL = [.1, .1, .11], LAMP = [1, .9, .66];
  // 터널 속 (이 청크에 드는 구간만): 노면,차선, 아래 밝은 타일 벽과 위 어두운 벽, 천장, 천장 양쪽 조명 줄,
  // 바깥 덮개(땅이 천장보다 낮은 곳은 지형 구멍으로 위에서 보인다)
  // 천장은 땅 밑에 둔다(덮개 꼭대기가 땅 위로 솟아 도로와 건물을 덮지 않게): 땅까지 깊이에서 덮개 .7 m를 뺀 높이, 2.9 ~ H m
  const tube = (P, Y, W, H0) => {
    const [Q, Hs] = dense(P, Y, 4), h2 = W / 2, runs = [];
    let a = -1;
    for (let i = 1; i <= Q.length; i++) {
      const ok = i < Q.length && inCh([(Q[i][0] + Q[i - 1][0]) / 2, (Q[i][1] + Q[i - 1][1]) / 2]);
      if (ok && a < 0) a = i - 1;
      if (!ok && a >= 0) { runs.push([a, i]); a = -1; }
    }
    for (const [i0, i1] of runs) {
      const q = Q.slice(i0, i1), h = Hs.slice(i0, i1), H = q.map((p, i) => min(H0, tH(ht(...p) - h[i]))), H6 = H.map(v => v + .6), H26 = H.map(v => max(2.6, v));
      ext(q, h, [[-h2, 0], [h2, 0]], ASP);
      for (const o of [h2 - .45, .6 - h2]) ext(q, h, [[o - .15, .02], [o, .02]], WHT);
      ext(q, h, [[h2, 0], [h2, 2.6]], TILE); ext(q, h, [[h2, 2.6], [h2, H26]], UPW);
      ext(q, h, [[-h2, H26], [-h2, 2.6]], UPW); ext(q, h, [[-h2, 2.6], [-h2, 0]], TILE);
      ext(q, h, [[h2, H], [-h2, H]], CEIL);
      ext(q, h, [[-h2 - .5, -.5], [-h2 - .5, H6], [h2 + .5, H6], [h2 + .5, -.5]], conc);
      const L = plen(q), nL = max(1, Math.round((W - 1.1) / 3.5));
      for (let s = 4; s < L; s += 8) {
        const [x, z, y, ux, uz] = along(q, h, s);
        const hc = H[min(H.length - 1, Math.round(s / L * (H.length - 1)))];
        for (const o of [h2 - .5, .5 - h2]) box(B, x - uz * o, y + hc - .35, z + ux * o, 1.2, .14, .3, LAMP, ux, uz, -1);
        for (let k = 1; k < nL; k++) { const o = -h2 + .6 + (W - 1.2) * k / nL; box(B, x - uz * o, y + .01, z + ux * o, 3, .02, .14, WHT, ux, uz, -1); }
      }
    }
  };
  // 보행 지하보도 (type 8): 화강석 바닥, 계단 디딤판, 열린 구덩이는 땅 위 1 m 난간벽과 손잡이, 덮인 통로는 타일 벽, 천장, 조명, 입구 윗벽
  const pedTube = (P, Y, W) => {
    const [Q, Hs] = dense(P, Y, 1), G = Q.map(p => ht(...p)), h2 = W / 2, GR = [.46, .44, .41], runs = [];
    let a = -1;
    for (let i = 1; i <= Q.length; i++) {
      const ok = i < Q.length && inCh([(Q[i][0] + Q[i - 1][0]) / 2, (Q[i][1] + Q[i - 1][1]) / 2]);
      if (ok && a < 0) a = i - 1;
      if (!ok && a >= 0) { runs.push([a, i]); a = -1; }
    }
    for (const [i0, i1] of runs) {
      const q = Q.slice(i0, i1), h = Hs.slice(i0, i1), g = G.slice(i0, i1), cov = g.map((y, i) => y - h[i] >= 3.3);
      const top = g.map((y, i) => cov[i] ? 2.7 : y - h[i] + 1), gl = g.map((y, i) => max(top[i], y - h[i] - .3)), hr = top.map(t => t + .9);
      ext(q, h, [[-h2, 0], [h2, 0]], GR);
      for (let i = 0, c0 = -1; i <= q.length; i++) { if (i < q.length && cov[i]) { if (c0 < 0) c0 = i; } else if (c0 >= 0) { if (i - c0 > 1) ext(q.slice(c0, i), h.slice(c0, i), [[h2, 2.7], [-h2, 2.7]], CEIL); c0 = -1; } }
      for (const sd of [1, -1]) {
        const o = h2 * sd, f = v => sd > 0 ? v : v.slice().reverse();
        ext(q, h, f([[o, 0], [o, top]]), TILE);
        ext(q, h, f([[o, top], [o + .3 * sd, top], [o + .3 * sd, gl]]), conc);
        ext(q, h, f([[o + .08 * sd, hr], [o + .2 * sd, hr]]), steel);
      }
      for (let i = 0; i < q.length; i++) {
        const [ux, uz] = dir(q[max(0, i - 1)], q[min(q.length - 1, i + 1)]), nx = -uz, nz = ux;
        if (cov[i] && i % 6 == 3) box(B, q[i][0], h[i] + 2.55, q[i][1], 1.2, .12, .3, LAMP, ux, uz, -1);
        if (i && cov[i] != cov[i - 1]) { const k = cov[i] ? i : i - 1; box(B, q[k][0], h[k] + 2.7, q[k][1], W + .6, g[k] - h[k] - 2.6, .4, conc, nx, nz, -1); }
        if (!cov[i] && i % 2 == 0) for (const sd of [1, -1]) box(B, q[i][0] + nx * (h2 + .14) * sd, h[i] + top[i], q[i][1] + nz * (h2 + .14) * sd, .06, .9, .06, steel, ux, uz, -1);
        // 계단 디딤판 (0.17 m 단)
        const dy = i + 1 < q.length ? h[i + 1] - h[i] : 0;
        if (abs(dy) > .3) for (let k = 0; k < abs(dy) / .17; k++) { const t = (k + .5) / ceil(abs(dy) / .17), x = q[i][0] + (q[i + 1][0] - q[i][0]) * t, z = q[i][1] + (q[i + 1][1] - q[i][1]) * t, y = h[i] + dy * t; box(B, x, y - .17, z, W, .17, 1 / ceil(abs(dy) / .17) + .02, GR.map(v => v * (k % 2 ? 1 : 1.12)), nx, nz, -1); }
      }
    }
  };
  const rails = (P, Y, hw, h) => { for (const s of [1, -1]) { const a = s > 0 ? hw - .08 : -hw, b = s > 0 ? hw : .08 - hw; ext(P, Y, [[a, 0], [a, h], [b, h], [b, 0]], rail); } };

  if (near) {
    // 평면 보행로 감추기: 모든 구간 중점이 육교,계단 중심선 가까이
    const walk = mine.filter(it => it.t < 2 || it.t == 12);
    for (const r of ways) if (r.c >= 6 && r.pts.length > 1 && r.pts.every((p, i) => !i || walk.some(it => polyD((p[0] + r.pts[i - 1][0]) / 2, (p[1] + r.pts[i - 1][1]) / 2, it.P) < it.w * .5 + 1.4))) { r.c = 9; r.pts = [r.pts[0]]; }
  }
  if (near) {
    // 지하차도 진입로 자리의 땅 위 길(차도,보도)은 판 자리에서 끊는다 (4 m 간격으로 잘게 나눠 진입로 안 점을 뺀다)
    const ramps = mine.filter(it => it.t == 3);
    const inRamp = (x, z) => ramps.some(({ P, w }) => polyD(x, z, P) < w * .5 + .2 && onPart(x, z, P));
    if (ramps.length) for (const r of ways.slice()) {
      if (r.c > 7 || r.b || r.t || r.pts.length < 2) continue;
      const D = [r.pts[0]];
      for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i], n = ceil(dir(a, b)[2] / 4); for (let k = 1; k <= n; k++) D.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
      const ins = D.map(p => inRamp(...p));
      if (!ins.includes(true)) continue;
      const runs = []; let cur = [];
      D.forEach((p, i) => { if (!ins[i]) cur.push(p); else { if (cur.length > 1) runs.push(cur); cur = []; } });
      if (cur.length > 1) runs.push(cur);
      if (!runs.length) { r.c = 9; r.pts = [r.pts[0]]; continue; }
      r.pts = runs[0];
      for (const q of runs.slice(1)) ways.push({ ...r, pts: q });
    }
  }
  for (const it of mine) {
    const { t, w, P, Y } = it, hw = w * .5;
    if (t > 2) {
      if (!near || t == 5) continue;
      if (t == 8) { pedTube(P, Y, w); continue; }
      if (t == 9) continue;
      if (t == 12) {
        // 데크길: 땅 위 0.5 m 나무 데크(완만하게 다듬음), 2 m 간격 기둥, 1 m 난간, 걸을 수 있게 길(ys)로도 돌려준다. 이 청크 안 구간만
        const [Q] = dense(P, Y, 1), G = Q.map(p => ht(...p)), H = G.map(g => g + .5);
        for (let r = 0; r < 3; r++) for (let i = 1; i + 1 < H.length; i++) H[i] = max(G[i] + .3, (H[i - 1] + 2 * H[i] + H[i + 1]) / 4);
        const WD = [.4, .28, .18], WD2 = [.28, .19, .12];
        for (let i = 0, a = -1; i <= Q.length; i++) {
          const ok = i < Q.length && inCh(Q[i]);
          if (ok && a < 0) a = max(0, i - 1);
          if ((!ok || i == Q.length) && a >= 0) {
            const e = min(Q.length, i + 1), q = Q.slice(a, e), h = H.slice(a, e), g = G.slice(a, e);
            if (q.length > 1) {
              out.push({ c: 7, w, b: true, pts: q, ys: h });
              ext(q, h, [[-hw, 0], [hw, 0]], WD);
              ext(q, h, [[hw, -.02], [hw, -.2], [-hw, -.2], [-hw, -.02]], WD2);
              for (const sd of [1, -1]) { const o = (hw - .05) * sd; ext(q, h, sd > 0 ? [[o - .04, 1], [o - .04, 1.08], [o + .04, 1.08]] : [[o + .04, 1.08], [o - .04, 1.08], [o - .04, 1]], WD2); }
              for (let k = 0; k < q.length; k += 2) {
                const [ux, uz] = dir(q[max(0, k - 1)], q[min(q.length - 1, k + 1)]);
                for (const sd of [1, -1]) box(B, q[k][0] - uz * (hw - .05) * sd, g[k] - .2, q[k][1] + ux * (hw - .05) * sd, .09, h[k] - g[k] + 1.25, .09, WD2, ux, uz, -1);
              }
            }
            a = -1;
          }
        }
        continue;
      }
      if (t == 11) {
        // 가드레일: 2 m 간격 H형 기둥 + 두 면 W형 빔 (아연도금 강판 색), 방호벽: 뉴저지형 콘크리트. 이 청크 안 구간만
        const [Q] = dense(P, Y, 2), H = Q.map(p => ht(...p)), GV = [.6, .63, .64];
        for (let i = 0, a = -1; i <= Q.length; i++) {
          const ok = i < Q.length && inCh(Q[i]);
          if (ok && a < 0) a = max(0, i - 1);
          if ((!ok || i == Q.length) && a >= 0) {
            const e = min(Q.length, i + 1), q = Q.slice(a, e), h = H.slice(a, e);
            if (q.length > 1) {
              if (w > 1.5) ext(q, h, JB.map(([o, y]) => [o, y * .85]), conc);
              else {
                ext(q, h, [[-.07, .48], [-.07, .8], [.07, .8], [.07, .48], [-.07, .48]], GV);
                for (let k = 0; k < q.length; k++) { const [ux, uz] = dir(q[max(0, k - 1)], q[min(q.length - 1, k + 1)]); box(B, q[k][0] - uz * .14, h[k] - .2, q[k][1] + ux * .14, .12, 1, .12, steel, ux, uz, -1); }
              }
            }
            a = -1;
          }
        }
        continue;
      }
      if (t == 10) {
        // 옹벽: 오른쪽(낮은 쪽) 석축 면, 0.5 m 두께, 콘크리트 갓돌, 높은 쪽은 갓돌에서 땅으로 내려가는 흙 비탈 (지형이 매끈해 높은 쪽 땅을 비탈로 채움). 이 청크 안 구간만
        const [Q] = dense(P, Y, 2), H = Q.map(p => ht(...p));
        for (let i = 0, a = -1; i <= Q.length; i++) {
          const ok = i < Q.length && inCh(Q[i]);
          if (ok && a < 0) a = max(0, i - 1);
          if ((!ok || i == Q.length) && a >= 0) { const e = min(Q.length, i + 1); if (e - a > 1) { ext(Q.slice(a, e), H.slice(a, e), [[-.55, -.3], [-.55, w - .2], [.05, w - .2], [.05, -.3]], [.52, .48, .42]); ext(Q.slice(a, e), H.slice(a, e), [[-.6 - 1.3 * w, -.15], [-.62, w - .05]], [.17, .18, .13]); ext(Q.slice(a, e), H.slice(a, e), [[-.62, w - .2], [-.62, w], [.12, w], [.12, w - .2]], conc); } a = -1; }
        }
        continue;
      }
      if (t == 7) { const m = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2]; if (inCh(m)) tollPlaza(B, P, Y, w); continue; }
      if (t == 6) continue; // 방음벽은 그리지 않는다 (차로 위에 서거나 꼬이는 버그)
      if (t == 3) {
        // 지하차도 진입로: 판 노면(아스팔트, 차선), 양쪽 옹벽과 땅 위 1 m 방호벽
        if (!inCh(P[0])) continue;
        const [Q, H] = dense(P, Y, 2), G = Q.map(p => ht(...p)), top = H.map((y, i) => G[i] + 1 - y), gl = H.map((y, i) => G[i] - .3 - y);
        ext(Q, H, [[-hw - .3, 0], [hw + .3, 0]], ASP);
        for (const o of [hw - .35, .15 - hw]) ext(Q, H, [[o - .15, .02], [o, .02]], WHT);
        const nL = max(1, Math.round((w - .7) / 3.4)), L = plen(Q);
        for (let k = 1; k < nL; k++) {
          const o = -hw + .35 + (w - .7) * k / nL;
          for (let s = 2; s + 3 < L; s += 8) { const [Q2, H2] = dense([along(Q, H, s), along(Q, H, s + 3)].map(a => [a[0], a[1]]), [along(Q, H, s)[2], along(Q, H, s + 3)[2]], 3); ext(Q2, H2, [[o - .07, .02], [o + .07, .02]], WHT); }
        }
        ext(Q, H, [[hw + .25, -.15], [hw + .25, top], [hw + .65, top], [hw + .65, gl]], conc);
        ext(Q, H, [[-hw - .65, gl], [-hw - .65, top], [-hw - .25, top], [-hw - .25, -.15]], conc);
        continue;
      }
      // 지하차도 상자형 입구: 양 끝 각각 [입구, 안쪽]
      for (const [p, q, y] of [[P[0], P[1], Y[0]], [P.at(-1), P.at(-2), Y.at(-1)]]) {
        if (!inCh(p)) continue;
        const [ux, uz] = dir(p, q), g = ht(...p), hb = (s, o, y0, a, h, d, c) => box(B, p[0] + ux * s - uz * o, y0, p[1] + uz * s + ux * o, a, h, d, c, ux, uz, -1);
        hb(-.4, 0, y + 4.9, .8, max(.6, g + 1 - y - 4.9), w + 1.3, conc);       // 입구 위 면벽(덮개 앞면)
      }
      tube(P, Y, w + .5, 4.9);
      continue;
    }
    if (t == 2) {
      // 터널 입구: 양 끝 각각 [입구, 안쪽 12 m]. 열린 진입로가 붙은 끝은 진입로 안쪽 끝이 입구
      let P = it.P, Y = it.Y;
      if (it.op?.[0] || it.op?.[1]) { const L = plen(P); if (L - it.op[0] - it.op[1] < 8) continue; [P, Y] = cut(P, Y, it.op[0], L - it.op[1]); }
      for (const [p, q, y, e] of [[P[0], P[1], Y[0], 0], [P.at(-1), P.at(-2), Y.at(-1), 1]]) {
        if (!inCh(p)) continue;
        const [ux, uz] = dir(p, q), nx = -uz, nz = ux, W = w + 1.2, H = 6.4, at = (s, o) => [p[0] + ux * s + nx * o, p[1] + uz * s + nz * o];
        const hb = (s, o, y0, a, h, d, c) => { const [x, z] = at(s, o); box(B, x, y0, z, a, h, d, c, ux, uz, -1); };
        // 열린 진입로 끝: 산 입구벽 대신 상자형 입구(지하차도처럼 덮개 앞면만, 땅 위 1 m까지)
        if (it.op?.[e]) { const g = ht(...p), hc = tH(g - y); hb(-.4, 0, y + hc, .8, max(.6, g + 1 - y - hc), W + .6, conc); continue; }
        hb(-.3, 0, y + H, 1.4, 3.6, W + 9, conc);                  // 상부 면벽
        for (const s of [1, -1]) hb(-.3, s * (W / 2 + 2.25), y - 1.5, 1.4, H + 1.5, 4.5, conc); // 좌우 면벽
        hb(7, 0, y + H - .2, 13, 1.4, W + 2, TB[8]);               // 갱문 후드 지붕
        for (const s of [1, -1]) hb(7, s * (W / 2 + .5), y - 1, 13, H + .8, 1, TB[8]);
        if (!near) hb(7.4, 0, y - .5, 13.2, H + .3, W, dark); // 먼 곳은 어두운 갱 안
        else for (const s of [1, -1]) hb(-1.1, s * (W / 2 - .6), y + H - .9, .2, .35, .9, [.9, .78, .4]); // 입구 조명
      }
      if (near) tube(P, Y, w + 1.2, 6.1);
      continue;
    }
    if (!near || !inCh(P[0])) continue;
    const [Q, H] = dense(P, Y, t ? .5 : 1.2);
    out.push({ c: 7, w, b: true, pts: Q, ys: H });
    if (t == 0) {
      // 육교 상판: 노면, 강재 거더, 난간, 기둥
      ext(Q, H, [[-hw, 0], [hw, 0]], TB[6]); // 보행 노면(윗면)
      ext(Q, H, [[hw, -.02], [hw, -1], [-hw, -1], [-hw, -.02]], steel);
      rails(Q, H, hw, 1.3);
      const L = plen(Q), n = max(1, ceil((L - 1.6) / 24));
      for (let k = 0; k <= n; k++) {
        const [x, z, y, ux, uz] = along(Q, H, .8 + (L - 1.6) * k / n), g = ht(x, z);
        // 한강 교량의 도로는 청크 ways에서 빠진다. 휜 차도와 코핑의 횡방향 투영 폭까지 본다.
        if (y - g < 2.5 || onGround(x, z, .8) || han.some(b => {
          const dx = x - b.x1, dz = z - b.z1, s = dx * b.ux + dz * b.uz;
          const cap = hw * abs(ux*b.ux + uz*b.uz) + .8;
          return s >= b.sA && s <= b.sB && abs(dz * b.ux - dx * b.uz - (b.off?.[Math.round(s)+512] || 0)) < b.w * .5 + cap;
        })) continue;
        box(B, x, y - 1.45, z, .8, .45, w, steel, ux, uz, -1);
        for (const o of w >= 3.4 ? [-hw + .4, hw - .4] : [0]) box(B, x - uz * o, g - .3, z + ux * o, .55, y - 1.15 - g, .55, steel, ux, uz, -1);
      }
    } else {
      // 계단: 경사 받침보 + 디딤판(30 cm) + 난간
      ext(Q, H.map(y => y - .12), [[hw, 0], [hw, -.4], [-hw, -.4], [-hw, 0]], steel);
      const L = plen(Q);
      for (let s = .15; s < L; s += .3) {
        const [x, z, y, ux, uz] = along(Q, H, s);
        if (y - ht(x, z) > .1) box(B, x, y - .2, z, .32, .22, w, conc, ux, uz, -1);
      }
      rails(Q, H, hw, 1.1);
      const m = along(Q, H, L * .5), g = ht(m[0], m[1]);
      if (m[2] - g > 2.4) box(B, m[0], g - .3, m[1], .5, m[2] - .5 - g, .5, steel, m[3], m[4], -1);
    }
  }
}

// 고가도로 교각 (가까운 청크, 워커 본체가 고가 상판마다 부른다): 32 m 간격, 땅에서 3.4 m 넘게 뜬 곳
// 망치머리 모양 코핑(위 넓고 아래 좁은 육각 단면), 팔각 기둥(넓은 상판은 둘), 받침(교좌) 4개
// openFn(x, z, y, ux, uz, 1): 다른 상판,한강 다리와 겹치는 자리면 참, onGround(x, z, pad): 땅 위 차도 위면 참
// 고속도로,도시고속도로(c 0, 땅 위) 양쪽 끝 콘크리트 방호벽 (뉴저지형 단면, 높이 1 m: 국내 고속도로 방호울타리 SB 등급 형태를 본뜬 추정치)
// 2 m 간격 표본마다, 다른 차도(진출입로, 교차로, 나란한 반대편 차도 포함)가 닿는 곳은 끊어 출입구를 연다
const JB = [[-.3, 0], [-.24, .26], [-.09, 1], [.09, 1], [.24, .26], [.3, 0]];
export function medianBarriers(B, ways, inCh) {
  const hw0 = ways.filter(r => r.c == 0 && !r.b && !r.ys && r.pts.length > 1);
  if (!hw0.length) return;
  const others = ways.filter(r => r.c <= 7 && !r.b && !r.ys && r.pts.length > 1);
  for (const q of others) { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of q.pts) { x0 = min(x0, x); x1 = max(x1, x); z0 = min(z0, z); z1 = max(z1, z); } const e = q.w * .5 + 1.3; q.bb = [x0 - e, z0 - e, x1 + e, z1 + e]; }
  const col = TB[15].map(v => v * 1.08);
  for (const r of hw0) {
    const hw = r.w * .5, [Q] = dense(r.pts, r.pts.map(() => 0), 2);
    const [x0,z0,x1,z1] = r.bb;
    const bridges = han.filter(b => x0 <= b.x1b && x1 >= b.x0 && z0 <= b.z1b && z1 >= b.z0);
    for (const sd of [1, -1]) {
      const o = (hw + .35) * sd, run = [];
      const flush = () => { if (run.length > 2) extrude(B, run, run.map(p => ht(...p) - .05), JB.map(([a, y]) => [o + a, y]), col); run.length = 0; };
      for (let i = 0; i < Q.length; i++) {
        const [nx, nz] = segN(Q, i), x = Q[i][0] + nx * o, z = Q[i][1] + nz * o;
        // 나란한 고속도로 차도(반대편 차도, 같은 길 이어진 조각)는 방호벽이 그 차선 안에 들 때만 끊는다
        // 한강 교량 접속부는 others에 없는 독립 노면이다. 폭 전체에서 차단벽을 끊는다.
        const open = !inCh(Q[i]) || bridges.some(b => {
          const dx = x - b.x1, dz = z - b.z1, s = dx * b.ux + dz * b.uz;
          if (s < b.sA - 4 || s > b.sB + 4 || abs(dz*b.ux - dx*b.uz - (b.off?.[Math.round(s)+512] || 0)) > b.w*.5 + 2) return false;
          const dy = s < b.sa ? b.yA + (b.D-b.yA)*max(0,s-b.sA)/max(1,b.sa-b.sA)
            : s > b.sb ? b.yB + (b.D-b.yB)*max(0,b.sB-s)/max(1,b.sB-b.sb) : b.D;
          return abs(ht(x,z) - dy) < 2;
        }) || others.some(q => q !== r && x > q.bb[0] && z > q.bb[1] && x < q.bb[2] && z < q.bb[3] && q.pts.some((p, k) => {
          if (!k) return 0;
          const d = segD(x, z, q.pts[k - 1], p);
          if (q.c == 0 && abs(dir(q.pts[k - 1], p)[0] * nz - dir(q.pts[k - 1], p)[1] * nx) > .96) return d < q.w * .5 - .3;
          return d < q.w * .5 + 1.2;
        }));
        if (open) { if (run.length && !inCh(Q[i])) run.push([x, z]); flush(); } else run.push([x, z]);
      }
      flush();
    }
  }
}
// 요금소 (type 7): P = 차도 가로 양 끝, w = 지붕 깊이. 차로 경계마다 부스 섬(콘크리트 섬, 노랑,검정 머리, 부스), 섬 위 기둥과 흰 지붕
const TB_ROOF = [.82, .84, .85], TB_EDGE = [.1, .32, .2], TB_YEL = [.85, .62, .08], TB_BOOTH = [.7, .76, .8], TB_GLASS = [.2, .28, .33];
function tollPlaza(B, P, Y, d) {
  const [ax, az] = P[0], [bx, bz] = P[1], [nx, nz, W] = dir(P[0], P[1]), ux = nz, uz = -nx, y = min(Y[0], Y[1]);
  const n = max(1, Math.round(W / 3.7)), lw = W / n, cx = (ax + bx) / 2, cz = (az + bz) / 2;
  for (let k = 0; k <= n; k++) {
    const o = k * lw, x = ax + nx * o, z = az + nz * o, h = ht(x, z);
    box(B, x, h, z, .9, .25, d + 8, TB_EDGE.map(v => v * 2.6), nx, nz, -1);
    for (const s of [1, -1]) box(B, x + ux * s * (d / 2 + 4.6), h, z + uz * s * (d / 2 + 4.6), .9, .9, 1.2, TB_YEL, nx, nz, -1);
    if (k && k < n) { box(B, x, h + .25, z, .9, 2.3, 2.4, TB_BOOTH, nx, nz, -1); box(B, x, h + 1.2, z, .94, .9, 1.6, TB_GLASS, nx, nz, -1); box(B, x, h + 2.55, z, 1.2, .18, 2.8, TB_ROOF, nx, nz, -1); }
    for (const s of [1, -1]) column(B, x + ux * s * d * .3, z + uz * s * d * .3, .22, h + .25, y + 6.2, TB_ROOF.map(v => v * .8));
  }
  box(B, cx, y + 6.2, cz, W + 2, 1.1, d, TB_ROOF, nx, nz, -1);
  box(B, cx, y + 6.15, cz, W + 2.1, .25, d + .1, TB_EDGE, nx, nz, -1);
}
const P8 = Array.from({ length: 8 }, (_, k) => [Math.cos((k + .5) * Math.PI / 4), Math.sin((k + .5) * Math.PI / 4)]);
function column(B, x, z, r, y0, y1, c) {
  for (let k = 0; k < 8; k++) {
    const [ax, az] = P8[k], [bx, bz] = P8[(k + 1) & 7], nx = ax + bx, nz = az + bz, nl = hypot(nx, nz), sh = c.map(v => v * (.78 + .18 * nx / nl));
    const v = (cx, cz, y, u) => B.v(x + cx * r, y, z + cz * r, nx / nl, 0, nz / nl, sh, -1, u, y - y0);
    const a = v(ax, az, y0, 0), b = v(bx, bz, y0, 1), d = v(bx, bz, y1, 1), e = v(ax, az, y1, 0);
    B.q(a, b, d, e);
  }
}
// 단면 Q(가로 o, 높이 y)를 진행 방향 (ux, uz)로 길이 L만큼 민 기둥 (양 끝면 포함)
function prism(B, x, z, ux, uz, y, Q, L, c) {
  const nx = -uz, nz = ux, h = L / 2;
  extrude(B, [[x - ux * h, z - uz * h], [x + ux * h, z + uz * h]], [y, y], Q.concat([Q[0]]), c);
  for (const s of [1, -1]) {
    const sh = c.map(v => v * (s > 0 ? .86 : .7)), vs = Q.map(([o, yy]) => B.v(x + ux * h * s + nx * o, y + yy, z + uz * h * s + nz * o, ux * s, 0, uz * s, sh, -1, o, yy));
    for (let i = 1; i + 1 < vs.length; i++) s > 0 ? B.q(vs[0], vs[i], vs[i + 1], vs[i + 1]) : B.q(vs[0], vs[i + 1], vs[i], vs[i]);
  }
}
function piers(B, P, ys, w, openFn, onGround) {
  if (curW.length) deckWalls(B, P, ys, w);
  const conc = TB[8], cap = TB[8].map(v => min(1, v * 1.08)), brg = [.16, .16, .17];
  for (let i = 1, acc = 0, nextP = 18; i + 1 < P.length; i++) {
    acc += dir(P[i - 1], P[i])[2];
    const [px, pz] = P[i];
    if (acc < nextP || ys[i] - ht(px, pz) < 3.4) continue;
    nextP = acc + 32;
    const [ux, uz] = dir(P[i - 1], P[i + 1]), nx = -uz, nz = ux, capY = ys[i] - 2.45, two = w > 16, cols = two ? [-w * .22, w * .22] : [0];
    const op = (x, z) => openFn(x, z, capY, nz, -nx, 1);
    // 기둥은 아래 차도(지상 도로 c<=4) 위에 세우지 않는다. 기둥 둘짜리(넓은 상판)도 기둥마다 본다 (서울로7017 아래 차로 한가운데 기둥)
    if (curV?.has(Math.round(px * 2) + ',' + Math.round(pz * 2)) || op(px, pz) || (two ? cols.some(co => onGround?.(px + nx * co, pz + nz * co, 1.4)) : onGround?.(px, pz, 1.4))) continue;
    // 코핑: 윗면 폭 W, 아래 기둥 쪽으로 좁아짐 (높이 1.5 m, 깊이 1.9 m)
    const W = min(w * .78, 13.5) / 2, bw = two ? W : min(W, 1.6);
    prism(B, px, pz, ux, uz, capY - .4, [[-W, 1.5], [-W, .9], [-bw, 0], [bw, 0], [W, .9], [W, 1.5]].reverse(), 1.9, cap);
    for (const o of [-W * .6, -W * .2, W * .2, W * .6]) box(B, px + nx * o, capY + 1.1, pz + nz * o, .55, .25, .55, brg, ux, uz, -1);
    for (const co of cols) {
      const cx = px + nx * co, cz = pz + nz * co;
      if (op(cx, cz)) continue;
      column(B, cx, cz, two ? .85 : 1.05, ht(cx, cz) - 2.5, capY - .3, conc);
    }
  }
}

// 방음벽: 3 m 간격 H형강 기둥, 아래 1.4 m 금속 흡음판(회녹색), 위는 투명판 느낌의 옅은 청회색, 맨 위 마감대
// Q, H: 벽 선과 바닥 높이, h: 높이
const NW_LOW = [.4, .47, .45], NW_UP = [.6, .7, .76], NW_POST = [.22, .23, .25];
function noiseWall(B, Q, H, h) {
  if (Q.length < 2) return;
  const [D, Hd] = dense(Q, H, 3);
  extrude(B, D, Hd, [[-.09, 0], [-.09, 1.4], [.09, 1.4], [.09, 0]], NW_LOW);
  extrude(B, D, Hd, [[-.05, 1.4], [-.05, h], [.05, h], [.05, 1.4]], NW_UP);
  extrude(B, D, Hd, [[-.1, h], [-.1, h + .15], [.1, h + .15], [.1, h]], NW_POST);
  for (let i = 0; i < D.length; i++) { const [ux, uz] = dir(D[max(0, i - 1)], D[min(D.length - 1, i + 1)]); box(B, D[i][0], Hd[i] - .3, D[i][1], .22, h + .4, .3, NW_POST, ux, uz, -1); }
}
// 조건 ok인 점이 이어지는 구간 중 이 청크에 드는 선분들만 (선분 중점 기준)
function wallRuns(P, Y, ok, inCh) {
  const runs = []; let q = [], y = [];
  const flush = () => { if (q.length > 1) runs.push([q, y]); q = []; y = []; };
  for (let i = 1; i < P.length; i++) {
    const good = ok(Y[i - 1]) && ok(Y[i]) && inCh([(P[i][0] + P[i - 1][0]) / 2, (P[i][1] + P[i - 1][1]) / 2]);
    if (!good) { flush(); continue; }
    if (!q.length) { q.push(P[i - 1]); y.push(Y[i - 1]); }
    q.push(P[i]); y.push(Y[i]);
  }
  flush();
  return runs;
}
// 고가 상판 위 방음벽: 교각 고리에서 상판(P, ys)마다, 그 상판 반폭 + 3.5 m 안의 상판 표시 점을 상판 높이에 얹는다
function deckWalls(B, P, ys, w) {
  for (const it of curW) {
    if (!it.Y.some(y => y < -900)) continue;
    const Y = it.P.map((p, i) => {
      if (it.Y[i] > -900) return -1e9;
      let bd = w / 2 + 3.5, by = -1e9;
      for (let k = 1; k < P.length; k++) {
        const a = P[k - 1], b = P[k], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz, t = l2 ? max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2)) : 0, d = hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
        if (d < bd) { bd = d; by = ys[k - 1] + (ys[k] - ys[k - 1]) * t; }
      }
      return by;
    });
    for (const [Q, H] of wallRuns(it.P, Y, y => y > -1e8, curIn)) noiseWall(B, Q, H, it.w);
  }
}
