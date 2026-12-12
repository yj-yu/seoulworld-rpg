// 자동 주행(Z, 번들 밖 모듈, src/traffic/index.js가 처음 운전할 때 불러온다).
// 구조는 실제 자율주행 차의 계층을 작게 옮겼다.
//  1) 경로: 간선 단위 A*(도로 등급, 회전 각도, 좌회전,유턴 벌점, OSM 회전 금지 제외). 지도 도로선에는 T자 교차로 노드가 빠진 곳이 많아
//     (막다른 간선이 그래프를 작은 조각으로 끊는다) 간선 끝이 다른 도로선 위(차도 폭 안)에 닿으면 그 지점에서 이어지는 길로 본다.
//     목적지에 닿지 못하면 가장 가까이 가는 길.
//  2) 차로 계획: 다음 회전에 맞는 차로(좌회전 1차로, 우회전 끝 차로, 직진은 2차로, 도착 전 끝 차로)로 옆 차로에 빈틈이 있을 때만 옮긴다.
//     비상등 켜고 선 차나 오래 멈춘 차가 길을 막으면 옆 차로로 비켜 간다.
//  3) 기준 경로: 차로 중심선, 교차로는 진입,진출 차로를 잇는 2차 베지어 곡선, 지금 차 위치에서 목표 차로로 부드럽게 붙는 횡 이동.
//  4) 속도 계획: 제한속도(앞 구간 제한이 낮으면 미리 감속), 곡률 x 속도² <= 편안한 횡가속, 신호(황색 딜레마 구간,
//     좌회전 화살표, 적색 우회전 일시정지), 도착점.
//  5) 차 따라가기: IDM(Intelligent Driver Model, Treiber, Hennecke, Helbing 2000). 기준 경로 띠 안의 차,보행자와 1,2초 뒤 예측 위치까지 본다.
//  6) 제어: pure pursuit 조향(곡률을 이 게임 차량 모델의 조향각으로 바꿈), 가속도 요구를 가속,제동 페달로 바꾸고 저크를 제한한다.
// 수치(편안한 가속 1.6 m/s², 감속 2.2 m/s², 횡가속 2.4 m/s², 차간 시간 1.3초)는 도심 운전 연구에서 흔한 범위로 고른 추정값이다.
export function createAutopilot(X) {
  const { min, max, abs, sqrt, hypot, sin, cos, atan2, acos, floor, ceil, sign } = Math;
  const FREE = [22, 19, 16, 13.5, 10], A_MAX = 1.6, B_COMF = 2.2, A_LAT = 2.4, T_GAP = 1.3, S0 = 2.2, STEP = 2.5;
  const AP = { on: false, path: [], off: [], ix: [], iz: [], k: 0, s: 0, lat: 0, lane: 0, pl: 0, dest: null, goalS: -1, t: 0, aD: 0, pw: 0, hold: null, rorT: 0, lvT: 0, ov: null, cte: 0, v: 0 };
  const o6 = new Float64Array(6), m1 = [0];
  const spec = () => X.spec(X.st.car.id) || { length: 4.6, width: 1.9, steer: 0.52, accel: 10, brake: 16, maxSpeed: 34 };
  const wid = () => spec().width || 1.9;
  const sm = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  // 간선 e 위 s 지점, 중심선에서 오른쪽으로 lo 떨어진 점: o6 = x, z, tx, tz
  const pt = (e, s, lo) => { m1[0] = s; X.sample(e, m1, o6); o6[0] -= o6[3] * lo; o6[1] += o6[2] * lo; };

  // ---- 이어지는 길: 끝 노드의 나가는 간선 + 끝점이 닿는 다른 도로선(노드 없는 T자 교차로). [간선, 들어서는 위치 s]
  let SG = null, SGn = 0, NB = new Map();
  const CELL = 16, ck = (i, j) => i * 100003 + j;
  function segGrid() {
    const E = X.edges;
    if (SG && SGn === E.length) return SG;
    SG = new Map(); SGn = E.length; NB = new Map();
    for (const e of E) {
      if (e.dead || e.ys) continue;
      const P = e.pts;
      for (let i = 0; i + 3 < P.length; i += 2) {
        for (let gx = floor(min(P[i], P[i + 2]) / CELL); gx <= floor(max(P[i], P[i + 2]) / CELL); gx++)
          for (let gz = floor(min(P[i + 1], P[i + 3]) / CELL); gz <= floor(max(P[i + 1], P[i + 3]) / CELL); gz++) {
            const k = ck(gx, gz); let a = SG.get(k); if (!a) SG.set(k, a = []); a.push(e.id, i);
          }
      }
    }
    return SG;
  }
  function uPartner(e) {
    if (!e.sep || e.ys || e.c < 1 || e.c > 3 || !(e.el >= 0)) return null;
    const n = e.pts.length, ex = e.pts[n - 2], ez = e.pts[n - 1];
    let best = null, bd = 1e9;
    X.edgesNear(ex, ez, id => {
      const c = X.edges[id];
      if (c === e || c.dead || c.ys || !c.sep || c.L < 30 || e.dx1 * c.dx0 + e.dz1 * c.dz0 > -0.85) return;
      const dx = c.pts[0] - ex, dz = c.pts[1] - ez, al = dx * e.dx1 + dz * e.dz1, lt = dx * e.dz1 - dz * e.dx1;
      if (abs(al) < 12 && lt > 8 && lt < 32 && lt < bd) { bd = lt; best = c; }
    }, 1);
    return best;
  }
  // 유턴 반원: e 끝 1차로에서 p 시작 바깥 차로까지. 최소 회전 반경(5.5 m)보다 좁으면 앞으로 길게 돈다.
  function uArc(e, p) {
    pt(e, e.L, LO(e, 0, wid(), e.L)); const ax = o6[0], az = o6[1];
    pt(p, 0, LO(p, X.laneCount(p) - 1, wid(), 0)); const bx = o6[0], bz = o6[1];
    const cx = (ax + bx) / 2, cz = (az + bz) / 2, r = hypot(bx - ax, bz - az) / 2, ux = (bx - ax) / (2 * r || 1), uz = (bz - az) / (2 * r || 1), b = max(r, 5.5), P = [];
    for (let k = 0; k <= 10; k++) { const a = k / 10 * Math.PI; P.push(cx - ux * r * cos(a) + e.dx1 * b * sin(a), cz - uz * r * cos(a) + e.dz1 * b * sin(a)); }
    const u = X.mkEdge(e.c, 6, P);
    if (u) { u.al = 1; u.ut = 1; u.vl = 4.5; }
    return u;
  }
  function nbrs(e) {
    segGrid();
    let r = NB.get(e.id);
    if (r) return r;
    r = [];
    const out = X.nodes[e.v]?.[3] || [];
    for (const id of out) { const c = X.edges[id]; if (!c.dead && !(c.v === e.u && out.length > 1)) r.push([c, 0]); }
    if (!e.ys) {
      const n = e.pts.length, ex = e.pts[n - 2], ez = e.pts[n - 1], best = new Map();
      for (let gx = floor((ex - 14) / CELL); gx <= floor((ex + 14) / CELL); gx++) for (let gz = floor((ez - 14) / CELL); gz <= floor((ez + 14) / CELL); gz++) {
        const a = SG.get(ck(gx, gz)); if (!a) continue;
        for (let q = 0; q < a.length; q += 2) {
          const c = X.edges[a[q]], i = a[q + 1], P = c.pts;
          if (c === e || c.u === e.v && c.v === e.u || c.v === e.u && c.u === e.v) continue;
          const dx = P[i + 2] - P[i], dz = P[i + 3] - P[i + 1], l2 = dx * dx + dz * dz || 1e-6, l = sqrt(l2), t = max(0, min(1, ((ex - P[i]) * dx + (ez - P[i + 1]) * dz) / l2));
          const d = hypot(ex - P[i] - dx * t, ez - P[i + 1] - dz * t), s = c.cumLen[i >> 1] + t * l;
          if (d > max(5, (c.w || 8) * 0.5 + 2.5) || s > c.L - 12 || (e.dx1 * dx + e.dz1 * dz) / l < -0.3) continue;
          const b = best.get(c); if (!b || d < b[1]) best.set(c, [s < 4 ? 0 : s, d]);
        }
      }
      for (const [c, [s]] of best) if (!r.some(q => q[0] === c)) r.push([c, s]);
    }
    // 유턴: 중앙분리 도로가 신호 교차로에서 끝나면 바로 왼쪽(8~32 m) 반대 방향 차도로 돌아 들어갈 수 있다(내비처럼 가까운 유턴을 경로에 넣는다).
    // 실제 유턴 허용 표시 자료가 없어 AI 유턴(street-traffic.js partnerOf)과 같은 규칙으로 추정한다. 고속,도시고속(c0)은 뺀다.
    const pu = uPartner(e);
    if (pu && !r.some(q => q[0] === pu)) r.push([pu, 0]);
    NB.set(e.id, r);
    return r;
  }
  // 들어서는 방향(간선 c의 s 지점 접선)
  const dirAt = (c, s) => { if (!s) return [c.dx0, c.dz0]; m1[0] = s + 0.5; X.sample(c, m1, o6); return [o6[2], o6[3]]; };
  const turnK = (e, dx, dz) => { const r = dx * -e.dz1 + dz * e.dx1; return r > 0.4 ? 2 : r < -0.4 ? 1 : 0; };
  const push = (c, s) => { const d = dirAt(c, s); AP.path.push(c); AP.off.push(s); AP.ix.push(d[0]); AP.iz.push(d[1]); };
  // 목적지 없이 달릴 때 다음 길: 가장 곧은 길, 막다른 곳이면 아무 길이나
  function pickNext(e) {
    let best = null, bs = -Infinity;
    for (const [c, s] of nbrs(e)) {
      const d = dirAt(c, s), sc = e.dx1 * d[0] + e.dz1 * d[1] + (c.c <= 2 ? 0.3 : 0) + (X.tb()?.has(e.id * 1048576 + c.id) ? -6 : 0) + Math.random() * 0.5;
      if (sc > bs) { bs = sc; best = [c, s]; }
    }
    return best;
  }
  const E = i => {
    const P = AP.path;
    while (i >= P.length && !AP.dest && P.length) { const n = pickNext(P[P.length - 1]); if (!n) break; push(n[0], n[1]); }
    return P[i];
  };
  const OFF = i => AP.off[i] || 0;
  const turnAt = i => { const e = E(i), n = E(i + 1); return n ? (n.ut ? 1 : turnK(e, AP.ix[i + 1], AP.iz[i + 1])) : 0; };
  // 간선 i의 목표 차로: 다음 회전에 맞춘다. 도착 간선(또는 도착 직전 간선)은 끝 차로(길가에 세우기).
  // 그 간선에서 차체가 차도 안에 드는 차로 범위 [lo, hi] (지도 차로 수가 그려진 차도보다 넓은 곳). 주변 청크가 있을 때 한 번 재서 둔다.
  // 골목(al) 간선은 차로가 없다: 그려진 길 가운데로 다닌다(좁은 이면도로에서 실제로 그렇게 다닌다).
  const LO = (e, l, w, s) => e.al ? 0 : X.laneOff(e, l, w, s);
  function laneRange(e) {
    if (e._lr) return e._lr;
    const n = X.laneCount(e), hw = wid() * 0.5 - 0.3;
    let lo = -1, hi = -1;
    for (let l = 0; l < n; l++) {
      let ok = true;
      for (const f of [0.3, 0.5, 0.7]) { const s = e.L * f; pt(e, s, LO(e, l, wid(), s)); const nx = -o6[3], nz = o6[2]; if (!X.road(o6[0] + nx * hw, o6[1] + nz * hw) || !X.road(o6[0] - nx * hw, o6[1] - nz * hw)) { ok = false; break; } }
      if (ok) { if (lo < 0) lo = l; hi = l; }
    }
    return lo < 0 ? [0, n - 1] : (e._lr = [lo, hi]);
  }
  const fitLane = (e, l) => { const r = laneRange(e); return max(r[0], min(r[1], l)); };
  // 버스전용차로(data/bus-lane-roads.json, scripts/build-bus-lane-roads.mjs, 서울 OA-22396): 중앙 버스차로(맨 왼쪽 차로)는 들어가지 않고,
  // 가로변 버스차로(맨 오른쪽)는 출퇴근 시간(게임 시간대 아침,저녁. 요일,구간별 시간은 자료가 없어 평일 07~10시, 17~21시로 추정)에 우회전,도착 직전에만 쓴다.
  let BL = null;
  fetch(new URL('../data/bus-lane-roads.json', import.meta.url)).then(r => r.json()).then(j => { const R = globalThis.__game?.manifest?.mapRoads; if (!R || R.length === j.n) BL = j.v; }, () => {});
  const busOf = e => (BL && e.ri >= 0 && e.ri < BL.length ? +BL[e.ri] : 0);
  const busRush = () => { const t = globalThis.__game?.env?.tod; return t === 'morning' || t === 'sunset'; };
  // 차로 l 이 버스차로라 못 쓰면 옆 일반 차로로. turnR: 우회전,도착 직전이라 가로변 버스차로를 써도 된다.
  function busFit(e, l, turnR) {
    const n = X.laneCount(e), b = busOf(e);
    if (n < 2 || !b) return l;
    if (b & 1 && l === 0) l = 1;
    if (b & 2 && l === n - 1 && !turnR && busRush() && n > (b & 1 ? 2 : 1)) l = n - 2;
    return l;
  }
  function wantLane(i) { const t = turnAt(i), n = X.laneCount(E(i)), w = wantLane0(i); return fitLane(E(i), busFit(E(i), w, w === n - 1 && (t === 2 || AP.dest && i >= AP.path.length - 2 || (E(i + 1) && E(i + 1).L - OFF(i + 1) < 70 && turnAt(i + 1) === 2)) && E(i).L - (i === AP.k ? AP.s : OFF(i)) < 60)); }
  function wantLane0(i) {
    const e = E(i), n = X.laneCount(e), t = turnAt(i);
    if (n < 2) return 0;
    if (AP.dest && (i === AP.path.length - 1 || i === AP.path.length - 2 && AP.goalS < 120)) return n - 1;
    if (t === 1) return 0;
    if (t === 2) return n - 1;
    const t2 = E(i + 1) && E(i + 1).L - OFF(i + 1) < 70 ? turnAt(i + 1) : 0;
    if (t2 === 1) return 0;
    if (t2 === 2) return n - 1;
    return min(n - 1, n > 2 ? 1 : 0);
  }
  // 간선 i(i > k)에 들어설 때의 차로: 돈 쪽 가장자리, 직진은 이어 받는다.
  function entryLane(i) {
    const n = X.laneCount(E(i)), t = turnAt(i - 1);
    // 교차로 안 짧은 간선을 끼고 두 번 좌회전(유턴)하면 바깥 차로로 크게 돈다(안쪽 차로끼리는 최소 회전 반경보다 좁다).
    if (t === 1 && i > 1 && turnAt(i - 2) === 1 && E(i - 1).L - OFF(i - 1) < 30) return fitLane(E(i), n - 1);
    return fitLane(E(i), busFit(E(i), t === 1 ? 0 : t === 2 ? n - 1 : min(n - 1, i - 1 === AP.k ? AP.lane : wantLane(i)), t === 2));
  }
  const laneAt = i => (i === AP.k ? AP.lane : i === AP.k - 1 ? AP.pl : entryLane(i));
  // 교차로 곡선 반경: 간선 i와 i+1이 꺾이는 곳(거의 직진이거나 유턴이면 0)
  function cornerR(i) {
    const e = E(i), n = E(i + 1);
    if (!e || !n || e.ys || n.ys) return 0;
    const dot = e.dx1 * AP.ix[i + 1] + e.dz1 * AP.iz[i + 1];
    return dot < 0.985 && dot > -0.5 ? min(11, (e.L - OFF(i)) * 0.45, (n.L - OFF(i + 1)) * 0.45) : 0;
  }
  // 기준 경로에서 차 위치(AP.s)부터 d 미터 앞 점: o6. W.i, W.s(그 간선 위 위치), W.end(경로 끝)
  const W = { i: 0, s: 0, end: false };
  function ref(d) {
    let i = AP.k, s = AP.s + d, w = 0;
    W.end = false;
    for (;;) {
      const e = E(i);
      if (!e) return null;
      const Rp = i > 0 && i >= AP.k ? cornerR(i - 1) : 0;
      if (Rp > 0 && s < OFF(i) + Rp) return bez(i - 1, (Rp + s - OFF(i)) / (2 * Rp), i, s);
      const n = E(i + 1), R = n ? cornerR(i) : 0;
      if (!n || s <= e.L - R) {
        if (s > e.L) { s = e.L; W.end = true; }
        const tgt = LO(e, laneAt(i), wid(), s) + (i === AP.k && AP.nud && s < AP.nud[1] ? AP.nud[0] : 0);
        // 지금 간선에서는 현재 횡 위치에서 목표 차로까지 부드럽게 옮긴다(차로 변경,복귀 궤적).
        // 다음 간선들은 앞 간선 끝 차로 위치에서 이어 받아 부드럽게 옮긴다(간선마다 폭,차로 수가 달라 차로 중심이 옆으로 뛰는 곳).
        let lo = tgt;
        if (i === AP.k) lo = AP.lat + (tgt - AP.lat) * sm((s - AP.s) / max(5, AP.v * 3.2));
        else if (!(i > 0 && cornerR(i - 1) > 0)) { const pe = E(i - 1), p0 = LO(pe, laneAt(i - 1), wid(), pe.L); lo = p0 + (tgt - p0) * sm((s - OFF(i)) / max(15, AP.v * 3)); }
        pt(e, s, lo); W.i = i; W.s = s;
        return W;
      }
      if (s < e.L) return bez(i, (s - (e.L - R)) / (2 * R), i, s);
      s = s - e.L + OFF(i + 1); i++;
      if (++w > 60) return null;
    }
  }
  // 간선 i 끝 R 앞(차로 오프셋)과 간선 i+1 들어선 곳에서 R 뒤를 잇는 2차 베지어, t는 0..1
  function bez(i, t, wi, ws) {
    const e = E(i), n = E(i + 1), R = cornerR(i), nx = AP.ix[i + 1], nz = AP.iz[i + 1], s1 = OFF(i + 1) + R;
    const la = i === AP.k ? AP.lat + (LO(e, AP.lane, wid(), e.L - R) - AP.lat) * sm((e.L - R - AP.s) / max(5, AP.v * 3.2)) : LO(e, laneAt(i), wid(), e.L - R);
    pt(e, e.L - R, la); const ax = o6[0], az = o6[1];
    pt(n, s1, LO(n, laneAt(i + 1), wid(), s1)); const qx = o6[0], qz = o6[1];
    const det = e.dx1 * nz - e.dz1 * nx, u = abs(det) > 0.05 ? ((qx - ax) * nz - (qz - az) * nx) / det : -1, ok = u > 0 && u < 3 * R;
    const cx = ok ? ax + e.dx1 * u : (ax + qx) / 2, cz = ok ? az + e.dz1 * u : (az + qz) / 2, k = 1 - t;
    const gx = k * (cx - ax) + t * (qx - cx), gz = k * (cz - az) + t * (qz - cz), gl = hypot(gx, gz) || 1;
    o6[0] = k * k * ax + 2 * t * k * cx + t * t * qx; o6[1] = k * k * az + 2 * t * k * cz + t * t * qz; o6[2] = gx / gl; o6[3] = gz / gl;
    W.i = wi; W.s = ws; W.end = false;
    return W;
  }
  // 간선 위로 투영: [s, 횡거리(오른쪽 +), 거리²]. from 이후 구간만 본다(들어선 위치 앞은 무시).
  function proj(e, x, z, from = 0) {
    const P = e.pts; let bd = Infinity, bs = 0, bl = 0;
    for (let i = 0; i + 3 < P.length; i += 2) {
      if (e.cumLen[(i >> 1) + 1] < from) continue;
      const ax = P[i], az = P[i + 1], dx = P[i + 2] - ax, dz = P[i + 3] - az, l2 = dx * dx + dz * dz || 1e-6, l = sqrt(l2);
      const t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / l2)), qx = ax + dx * t, qz = az + dz * t, d = (x - qx) ** 2 + (z - qz) ** 2;
      if (d < bd) { bd = d; bs = e.cumLen[i >> 1] + t * l; bl = ((z - az) * dx - (x - ax) * dz) / l; }
    }
    return [bs, bl, bd];
  }
  // 고정 장애물로 모든 차로가 막힌 간선: 5분 동안 경로에서 뺀다.
  const BAN = new Map(), banned = e => { const t = BAN.get(e.id); return t !== undefined && performance.now() - t < 3e5; };
  function nearestEdge(x, z, fx, fz) {
    let best = null, bd = 1600, bs = 0;
    X.edgesNear(x, z, id => {
      const e = X.edges[id], P = e.pts;
      if (e.ys || e.dead || banned(e)) return;
      for (let i = 0; i + 3 < P.length; i += 2) {
        const dx = P[i + 2] - P[i], dz = P[i + 3] - P[i + 1], l2 = dx * dx + dz * dz || 1e-6, l = sqrt(l2), t = max(0, min(1, ((x - P[i]) * dx + (z - P[i + 1]) * dz) / l2));
        const d = (x - P[i] - dx * t) ** 2 + (z - P[i + 1] - dz * t) ** 2 + (1 - (dx * fx + dz * fz) / l) * 120;
        if (d < bd) { bd = d; best = e; bs = e.cumLen[i >> 1] + t * l; }
      }
    });
    return best && [best, bs];
  }
  // 1) 경로: 간선 단위 A*. 목표는 목적지에서 가장 가까운 간선들(양방향). 못 닿으면 목적지에 가장 가까이 간 간선까지.
  function route(e0, s0, gx, gz, only) {
    const edges = X.edges, N = edges.length, goals = new Map();
    let gd = Infinity;
    if (only) { gd = 0; for (const h of only) if (!goals.has(h.e.id)) goals.set(h.e.id, [h.s, 0, 0, h]); }
    else X.edgesNear(gx, gz, id => { const e = edges[id]; if (e.ys || e.dead) return; const p = proj(e, gx, gz); if (p[2] < gd) gd = p[2]; goals.set(id, p); }, 2);
    for (const [id, p] of goals) if (sqrt(p[2]) > sqrt(gd) + 20) goals.delete(id);
    AP.gd = sqrt(gd);
    const cost = new Float64Array(N).fill(Infinity), via = new Int32Array(N).fill(-1), offA = new Float64Array(N), H = [];
    const hp = (f, id) => { let i = H.push([f, id]) - 1; while (i) { const p = (i - 1) >> 1; if (H[p][0] <= f) break; [H[i], H[p]] = [H[p], H[i]]; i = p; } };
    const pop = () => { const top = H[0], last = H.pop(); if (H.length) { let i = 0; H[0] = last; for (;;) { const a = i * 2 + 1, b = a + 1; let m = i; if (a < H.length && H[a][0] < H[m][0]) m = a; if (b < H.length && H[b][0] < H[m][0]) m = b; if (m === i) break; [H[i], H[m]] = [H[m], H[i]]; i = m; } } return top; };
    const hd = id => { const P = edges[id].pts, n = P.length; return hypot(P[n - 2] - gx, P[n - 1] - gz); };
    cost[e0.id] = 0; offA[e0.id] = s0; hp(hd(e0.id) * 0.75, e0.id);
    let bestId = e0.id, bestH = hd(e0.id), found = -1;
    const tb = X.tb();
    for (let it = 0; H.length && it < 300000; it++) {
      const [f, id] = pop(), e = edges[id];
      if (f > cost[id] + hd(id) * 0.75 + 1e-6) continue;
      if (goals.has(id) && goals.get(id)[0] >= offA[id] + (id === e0.id ? 8 : 0)) { found = id; break; }
      const h = hd(id); if (h < bestH) { bestH = h; bestId = id; }
      for (const [c, s] of nbrs(e)) {
        if (c.dead || banned(c) || tb?.has(e.id * 1048576 + c.id)) continue;
        const d = dirAt(c, s), t = turnK(e, d[0], d[1]), dot = e.dx1 * d[0] + e.dz1 * d[1];
        // 도로 등급(큰길 선호), 교차로마다 6(신호 대기 몫), 회전 각도, 좌회전은 더(신호가 길다), 유턴 크게
        // 짧은 간선(교차로 안 연결)을 끼고 두 번 꺾어 되돌아가는 것도 유턴으로 본다(반대 차로로 들어가 마주 오는 차와 맞선다).
        const pv = via[id] >= 0 && e.L < 30 ? edges[via[id]] : null, uu = dot < -0.5 || pv && pv.dx1 * d[0] + pv.dz1 * d[1] < -0.5;
        const nc = cost[id] + (c.L - s) * (c.c <= 1 ? 0.75 : c.c === 2 ? 0.88 : 1) + 6 + (1 - dot) * 14 + (t === 1 ? 18 : 0) + (uu ? 120 : 0);
        if (nc < cost[c.id]) { cost[c.id] = nc; via[c.id] = id; offA[c.id] = s; hp(nc + hd(c.id) * 0.75, c.id); }
      }
    }
    const end = found >= 0 ? found : bestId, ids = [];
    for (let k = end; k >= 0 && ids.length < 5000; k = k === e0.id ? -1 : via[k]) ids.push(k);
    ids.reverse();
    AP.path = []; AP.off = []; AP.ix = []; AP.iz = [];
    for (let i = 0; i < ids.length; i++) {
      const c = edges[ids[i]], pe = i ? edges[ids[i - 1]] : null;
      // 노드로 이어지지 않은 반대 방향 간선(가상 유턴)이면 사이에 반원 간선을 끼운다
      if (pe && c.u !== pe.v && pe.dx1 * c.dx0 + pe.dz1 * c.dz0 < -0.85 && uPartner(pe) === c) { const u = uArc(pe, c); if (u) push(u, 0); }
      push(c, i ? offA[ids[i]] : 0);
    }
    const last = edges[end], nl = AP.path.length - 1;
    AP.reach = found >= 0;
    AP.goalS = found >= 0 ? min(last.L - 2, max(nl > 0 ? OFF(nl) + 6 : s0 + 10, goals.get(end)[0])) : last.L - 2;
  }
  // ---- 골목: 큰길 그래프(지도 c0..2)에 없는 그려진 도로(c3,c4)로 출발지,목적지 근처에 즉석 그래프를 만든다(청크가 있는 곳만).
  // 꼭짓점이 같은 도로는 그 점에서, 끝점이 다른 도로 선분 3.5 m 안이면(T자) 그 선분 양끝과 잇는다. 골목은 양방향.
  const AC = 20;
  function alleyNet(cx, cz, R) {
    const key = new Map(), NX = [], NZ = [], ADJ = [], SEG = [], G = new Map(), R2 = (R + 60) ** 2, ends = [];
    const nid = (x, z) => { const k = Math.round(x * 2) * 4e6 + Math.round(z * 2); let i = key.get(k); if (i === undefined) { i = NX.length; key.set(k, i); NX.push(x); NZ.push(z); ADJ.push([]); } return i; };
    const link = (a, b, d) => { if (a !== b) { ADJ[a].push(b, d); ADJ[b].push(a, d); } };
    for (const w of X.ways(cx, cz, R)) {
      if (w.ys || w.c < 3 || w.c > 4 || !(w.w >= 2.8)) continue;
      let p = -1, first = -1;
      for (const [x, z] of w.pts) {
        if ((x - cx) ** 2 + (z - cz) ** 2 > R2) { p = -1; continue; }
        const i = nid(x, z);
        if (p >= 0 && p !== i) { link(p, i, hypot(NX[i] - NX[p], NZ[i] - NZ[p])); SEG.push(p, i); }
        if (first < 0) first = i;
        p = i;
      }
      if (first >= 0) ends.push(first, p);
    }
    for (let k = 0; k < SEG.length; k += 2) {
      const a = SEG[k], b = SEG[k + 1];
      for (let i = floor(min(NX[a], NX[b]) / AC); i <= floor(max(NX[a], NX[b]) / AC); i++) for (let j = floor(min(NZ[a], NZ[b]) / AC); j <= floor(max(NZ[a], NZ[b]) / AC); j++) { const c = ck(i, j), l = G.get(c); l ? l.push(k) : G.set(c, [k]); }
    }
    const net = { NX, NZ, ADJ, SEG, G };
    for (const i of ends) if (i >= 0 && ADJ[i].length <= 2) {
      const q = nearSeg(net, NX[i], NZ[i], 3.5, i);
      if (q) { const a = SEG[q.k], b = SEG[q.k + 1]; link(i, a, q.d + hypot(q.x - NX[a], q.z - NZ[a])); link(i, b, q.d + hypot(q.x - NX[b], q.z - NZ[b])); }
    }
    return net;
  }
  // 골목 선분 중 (x, z)에 가장 가까운 것: {k, d, x, z, i(가까운 끝 꼭짓점)}. skip 꼭짓점이 끝인 선분은 뺀다.
  function nearSeg(net, x, z, maxD, skip = -1) {
    const { NX, NZ, SEG, G } = net, r = ceil(maxD / AC); let best = null, bd = maxD;
    for (let i = floor(x / AC) - r; i <= floor(x / AC) + r; i++) for (let j = floor(z / AC) - r; j <= floor(z / AC) + r; j++) for (const k of G.get(ck(i, j)) || []) {
      const a = SEG[k], b = SEG[k + 1];
      if (a === skip || b === skip) continue;
      const dx = NX[b] - NX[a], dz = NZ[b] - NZ[a], l2 = dx * dx + dz * dz || 1e-6, t = max(0, min(1, ((x - NX[a]) * dx + (z - NZ[a]) * dz) / l2)), qx = NX[a] + dx * t, qz = NZ[a] + dz * t, d = hypot(x - qx, z - qz);
      if (d < bd) { bd = d; best = { k, d, x: qx, z: qz, i: t < 0.5 ? a : b }; }
    }
    return best;
  }
  function dijk(net, src) {
    const n = net.NX.length, D = new Float64Array(n).fill(Infinity), P = new Int32Array(n).fill(-1), H = [];
    const hp = (f, id) => { let i = H.push([f, id]) - 1; while (i) { const p = (i - 1) >> 1; if (H[p][0] <= f) break; [H[i], H[p]] = [H[p], H[i]]; i = p; } };
    const pop = () => { const top = H[0], last = H.pop(); if (H.length) { let i = 0; H[0] = last; for (;;) { const a = i * 2 + 1, b = a + 1; let m = i; if (a < H.length && H[a][0] < H[m][0]) m = a; if (b < H.length && H[b][0] < H[m][0]) m = b; if (m === i) break; [H[i], H[m]] = [H[m], H[i]]; i = m; } } return top; };
    D[src] = 0; hp(0, src);
    while (H.length) {
      const [d, i] = pop();
      if (d > D[i] || d > 2500) continue;
      const A = net.ADJ[i];
      for (let k = 0; k < A.length; k += 2) { const j = A[k], nd = d + A[k + 1]; if (nd < D[j]) { D[j] = nd; P[j] = i; hp(nd, j); } }
    }
    return { D, P };
  }
  // 큰길과 만나는 골목 꼭짓점: 큰길 간선 선에서 반폭 + 5 m 안. [{i, e, s, lat, d}]
  function handoffs(net, D, cx, cz) {
    const L = [], MG = new Map();
    X.edgesNear(cx, cz, id => {
      const e = X.edges[id]; if (e.ys || e.dead || e.c > 2 || banned(e)) return;
      const P = e.pts;
      for (let i = 0; i + 3 < P.length; i += 2) for (let a = floor(min(P[i], P[i + 2]) / AC); a <= floor(max(P[i], P[i + 2]) / AC); a++) for (let b = floor(min(P[i + 1], P[i + 3]) / AC); b <= floor(max(P[i + 1], P[i + 3]) / AC); b++) { const c = ck(a, b), l = MG.get(c); if (l) { if (l[l.length - 1] !== e) l.push(e); } else MG.set(c, [e]); }
    }, 4); // 간선은 중점 칸에 들어 있어 긴 간선까지 넉넉히(±1 km)
    for (let i = 0; i < D.length; i++) {
      if (!(D[i] < 2500)) continue;
      const x = net.NX[i], z = net.NZ[i], seen = new Set();
      for (let a = floor(x / AC) - 1; a <= floor(x / AC) + 1; a++) for (let b = floor(z / AC) - 1; b <= floor(z / AC) + 1; b++) for (const e of MG.get(ck(a, b)) || []) {
        if (seen.has(e)) continue; seen.add(e);
        const p = proj(e, x, z), d = sqrt(p[2]);
        if (d <= e.w * 0.5 + 5 && p[0] > 0.5 && p[0] < e.L - 0.5) L.push({ i, e, s: p[0], lat: p[1], d });
      }
    }
    return L;
  }
  // 목적지가 골목 안이면(큰길에서 20 m 넘게) 600 m 안에 들어왔을 때 큰길 경로 끝을 골목 입구에서 자르고 골목 길을 잇는다.
  // 골목 꺾이는 점(20도 넘게)은 앞뒤 최대 4 m(선분 반)에서 2차 베지어로 둥글린다: 좁은 골목에서 모서리를 가로질러 길 밖으로 나가지 않게.
  function fillet(a0) {
    const a = [a0[0], a0[1]];
    for (let i = 2; i < a0.length; i += 2) if (hypot(a0[i] - a[a.length - 2], a0[i + 1] - a[a.length - 1]) > 0.3) a.push(a0[i], a0[i + 1]);
    if (a.length < 4) return a;
    const o = [a[0], a[1]], n = a.length / 2;
    for (let i = 1; i < n - 1; i++) {
      const x = a[i * 2], z = a[i * 2 + 1], ax = x - a[i * 2 - 2], az = z - a[i * 2 - 1], bx = a[i * 2 + 2] - x, bz = a[i * 2 + 3] - z, la = hypot(ax, az), lb = hypot(bx, bz);
      if (la < 0.3 || lb < 0.3 || (ax * bx + az * bz) / (la * lb) > 0.94) { o.push(x, z); continue; }
      const d = min(4, la * 0.5, lb * 0.5), px = x - ax / la * d, pz = z - az / la * d, qx = x + bx / lb * d, qz = z + bz / lb * d;
      for (let k = 0; k <= 4; k++) { const t = k / 4, u = 1 - t; o.push(u * u * px + 2 * u * t * x + t * t * qx, u * u * pz + 2 * u * t * z + t * t * qz); }
    }
    o.push(a[a.length - 2], a[a.length - 1]);
    return o;
  }
  function tail() {
    const c = X.st.car, [gx, gz] = AP.dest, net = alleyNet(gx, gz, 450), g = nearSeg(net, gx, gz, 40);
    if (!g) return false;
    const { D, P } = dijk(net, g.i), H = handoffs(net, D, gx, gz);
    // 후보마다 골목 길이 + 차에서 거리 몫으로 점수를 매기고, 큰길 경로는 좋은 후보들 중 실제로 닿는 곳으로 찾는다(조각난 간선은 못 닿는다).
    const sc = h => D[h.i] + 0.25 * hypot(net.NX[h.i] - c.pos.x, net.NZ[h.i] - c.pos.z) + ((h.e.sep || h.e.ow) && h.lat < -2 ? 400 : 0);
    H.sort((a, b) => sc(a) - sc(b));
    if (!H.length || D[H[0].i] < 12) return !!H.length;
    const cand = H.filter(h => sc(h) <= sc(H[0]) + 250).map(h => ({ ...h, s: min(max(h.s, 1), h.e.L - 1) }));
    const old = [AP.path, AP.off, AP.ix, AP.iz, AP.goalS, AP.reach, AP.k], e = E(AP.k);
    route(e, AP.s, gx, gz, cand);
    if (!AP.reach) { [AP.path, AP.off, AP.ix, AP.iz, AP.goalS, AP.reach, AP.k] = old; return false; }
    const best = cand.find(h => h.e === AP.path[AP.path.length - 1]);
    AP.goalS = best.s;
    AP.k = 0;
    // 큰길 마지막 간선을 골목 입구 위치에서 자른다(신호,속도 성질은 그대로)
    const n = AP.path.length - 1, le = AP.path[n], s1 = AP.goalS, pts = [];
    for (let i = 0; i < le.cumLen.length && le.cumLen[i] < s1; i++) pts.push(le.pts[i * 2], le.pts[i * 2 + 1]);
    m1[0] = s1; X.sample(le, m1, o6); pts.push(o6[0], o6[1]);
    const cut = n > 0 || s1 - AP.s > 8 ? X.mkEdge(le.c, le.w, pts) : null;
    if (cut) { Object.assign(cut, { sep: le.sep, ow: le.ow, vl: le.vl, vo: le.vo }); AP.path[n] = cut; } else if (n > 0) { AP.path.pop(); AP.off.pop(); AP.ix.pop(); AP.iz.pop(); }
    const ap = [];
    for (let i = best.i, w = 0; i >= 0 && w < 5000; i = P[i], w++) { ap.push(net.NX[i], net.NZ[i]); if (i === g.i) break; }
    ap.push(g.x, g.z);
    const ae = X.mkEdge(3, 5, fillet(ap));
    if (!ae) return true;
    ae.vl = 6.9; ae.al = 1;
    push(ae, 0); AP.goalS = ae.L - 0.5; AP.reach = true;
    return true;
  }
  // 출발지가 골목이면(큰길 선에서 반폭 + 6 m 넘게) 골목으로 가장 가까운(목적지 쪽) 큰길 입구까지 가는 간선을 앞에 둔다.
  function head(c, gx, gz) {
    const net = alleyNet(c.pos.x, c.pos.z, 500), g = nearSeg(net, c.pos.x, c.pos.z, 25);
    if (!g) return null;
    const { D, P } = dijk(net, g.i), H = handoffs(net, D, c.pos.x, c.pos.z), dest = Number.isFinite(gx);
    let best = null, bs = Infinity;
    for (const h of H) {
      m1[0] = h.s; X.sample(h.e, m1, o6);
      const tg = dest ? hypot(gx - net.NX[h.i], gz - net.NZ[h.i]) || 1 : 1, dot = dest ? (o6[2] * (gx - net.NX[h.i]) + o6[3] * (gz - net.NZ[h.i])) / tg : 0;
      // 차가 보는 쪽으로 나가는 골목 길을 고른다(좁은 골목에서 돌려 나가기는 어렵다): 첫 2 m 넘는 점의 방향
      let ix = g.x, iz = g.z;
      for (let i = h.i, w = 0; i >= 0 && w < 5000; i = P[i], w++) { if (hypot(net.NX[i] - g.x, net.NZ[i] - g.z) > 2) { ix = net.NX[i]; iz = net.NZ[i]; } if (i === g.i) break; }
      const fd = ((ix - c.pos.x) * -sin(c.yaw) + (iz - c.pos.z) * -cos(c.yaw)) / (hypot(ix - c.pos.x, iz - c.pos.z) || 1);
      const sc = D[h.i] + (dest ? 0.5 * tg + 30 * (1 - dot) : 0) + ((h.e.sep || h.e.ow) && h.lat < -2 ? 400 : 0) + (fd < 0 ? 300 : 0);
      if (sc < bs) { bs = sc; best = h; }
    }
    if (!best) return null;
    const ap = [];
    for (let i = best.i, w = 0; i >= 0 && w < 5000; i = P[i], w++) ap.push(net.NZ[i], net.NX[i]);
    ap.push(g.z, g.x); ap.reverse();
    const ae = X.mkEdge(3, 5, fillet(ap));
    return ae ? (ae.vl = 6.9, ae.al = 1, [ae, best]) : null;
  }
  // 막힌 간선을 빼고 다시 짠다. 새 출발 간선이 차가 선 차도가 아니면(분리대 건너 반대 차도 등) 되돌리고 그대로 기다린다.
  function reroute(e) {
    const c = X.st.car, keep = { ...AP, path: AP.path.slice(), off: AP.off.slice(), ix: AP.ix.slice(), iz: AP.iz.slice() }, D = AP.dest;
    BAN.set(e.id, performance.now()); set(true, ...D);
    if (!AP.reach) { BAN.delete(e.id); set(true, ...D); }
    const n = AP.path[0], p = n && proj(n, c.pos.x, c.pos.z);
    if (!AP.on || !p || sqrt(p[2]) > n.w * 0.5 + 4) { BAN.delete(e.id); Object.assign(AP, keep); c.ai = c.ai || { st: 0, a: 0, b: 0 }; }
  }
  function set(on = !AP.on, gx, gz) {
    const c = X.st?.car;
    if (!on || !c || X.st.mode !== 'drive') { if (AP.on) X.toast(on ? 'apNo' : 'apOff'); AP.on = false; if (c) c.ai = null; return false; }
    const fx = -sin(c.yaw), fz = -cos(c.yaw);
    let hit = nearestEdge(c.pos.x, c.pos.z, fx, fz);
    AP.dest = Number.isFinite(gx) ? [gx, gz] : null;
    AP.tail = 0; AP.tT = 0; AP.tN = 0;
    // 큰길에서 떨어진 골목에서 켜면 골목 길로 큰길까지 나간다
    const hd = !hit || sqrt(proj(hit[0], c.pos.x, c.pos.z)[2]) > hit[0].w * 0.5 + 6 ? head(c, gx, gz) : null;
    if (hd) {
      const [ae, h] = hd;
      if (AP.dest) route(h.e, h.s, gx, gz); else { AP.path = []; AP.off = []; AP.ix = []; AP.iz = []; push(h.e, 0); }
      AP.off[0] = h.s; AP.ix[0] = (m1[0] = h.s + 0.5, X.sample(h.e, m1, o6), o6[2]); AP.iz[0] = o6[3];
      for (const a of [AP.path, AP.off, AP.ix, AP.iz]) a.unshift(0);
      AP.path[0] = ae; AP.ix[0] = ae.dx0; AP.iz[0] = ae.dz0;
      hit = [ae, 0];
    }
    if (!hit) { X.toast('apNo'); return (AP.on = false); }
    AP.s = hit[1]; AP.k = 0; AP.v = abs(c.speed);
    if (!hd) { if (AP.dest) route(hit[0], hit[1], gx, gz); else { AP.path = []; AP.off = []; AP.ix = []; AP.iz = []; push(hit[0], 0); } }
    if (AP.dest && AP.gd > 20) AP.tail = 1;
    const p = proj(hit[0], c.pos.x, c.pos.z), n = X.laneCount(hit[0]);
    if (hd) AP.s = p[0];
    AP.lat = p[1]; AP.lane = 0; let bd = Infinity;
    for (let l = 0; l < n; l++) { const d = abs(LO(hit[0], l, wid(), AP.s) - p[1]); if (d < bd) { bd = d; AP.lane = l; } }
    AP.pl = AP.lane;
    let len = -AP.s; for (let i = 0; i < AP.path.length; i++) len += AP.path[i].L - OFF(i);
    if (AP.dest) len -= AP.path[AP.path.length - 1].L - AP.goalS;
    Object.assign(AP, { rv: null, sbT: 0, sb: Infinity, sw: Infinity, on: true, nud: null, goL: null, done: 0, t: 0, aD: 0, pw: 0, hold: null, rorT: 0, rorK: -1, lvT: 0, ov: null, kt: null, ktN: 0, t0: 0 });
    c.ai = { st: 0, a: 0, b: 0 }; c.onTakeover = () => { AP.on = false; X.toast('apOff'); };
    X.toast(AP.dest ? 'apGo' : 'apOn', { d: (max(0, len) / 1000).toFixed(1) });
    return true;
  }
  // IDM 가속도: 속도 v, 앞 대상 속도 vl, 간격 gap(없으면 Infinity), 희망 속도 v0
  const idm = (v, vl, gap, v0) => { const ss = S0 + max(0, v * T_GAP + v * (v - vl) / (2 * sqrt(A_MAX * B_COMF))); return A_MAX * (1 - (v / max(0.1, v0)) ** 4 - (gap < 1e8 ? (ss / max(0.1, gap)) ** 2 : 0)); };
  // 차로 횡 위치 tOff(지금 내 위치 기준) 띠의 바로 앞차와 뒤차: [간격, 속도, 차]
  function nbLane(tOff, x, z, fx, fz, sp) {
    let f = null, b = null;
    X.obs(x, z, 70, o => {
      if (o.kind !== 0) return;
      const om = o.ref.motion; if (om[7] * fx + om[8] * fz < 0.6) return;
      const dx = o.x - x, dz = o.z - z, a = dx * fx + dz * fz, l = dx * -fz + dz * fx;
      if (abs(l - tOff) > (sp.width + o.ref.wid) * 0.5 + 0.2) return;
      const g = abs(a) - (sp.length + o.ref.len) * 0.5;
      if (a >= 0 ? !f || g < f[0] : !b || g < b[0]) (a >= 0 ? (f = [g, om[1], o.ref]) : (b = [g, om[1], o.ref]));
    });
    return [f, b];
  }
  // MOBIL(Kesting, Treiber, Helbing 2007) 차로 변경 판단. 안전: 옮긴 뒤 새 뒤차가 B_SAFE보다 세게 밟지 않고 앞뒤 간격이 남는다.
  // 이득: 내 가속 이득 + 공손함 p x (새 뒤차 손해 + 옛 뒤차 이득) > 문턱. 꼭 가야 하는 차로(회전,도착)는 안전만 본다.
  const B_SAFE = 3, POLITE = 0.3, A_TH = 0.25;
  function mobil(tOff, x, z, fx, fz, v, sp, v0, must, cur) {
    const [f, b] = nbLane(tOff, x, z, fx, fz, sp);
    if (f && f[0] < 1.5 || b && b[0] < 1.5) return false;
    const bNew = b ? idm(b[1], v, b[0], b[2].maxSpeed || v0) : 0;
    if (bNew < -B_SAFE) return false;
    if (must) return true;
    const aNew = idm(v, f ? f[1] : v0, f ? f[0] : 1e9, v0), aOld = idm(v, cur ? cur[1] : v0, cur ? cur[0] : 1e9, v0);
    const bOld = b ? idm(b[1], f ? f[1] : b[1], b[0] + (f ? f[0] + sp.length : 1e9), b[2].maxSpeed || v0) : 0;
    return aNew - aOld + POLITE * (bNew - bOld) > A_TH;
  }
  // 방향지시등: 내 차 모형 네 귀퉁이에 호박색 등(차 모형에는 등 부품이 없다). 모형 뼈대(fleet root) 자식 순서는 건드리지 않게 장면에 따로 두고 행렬만 따라간다.
  let LB = null;
  function lamps(sig, t) {
    const R = X.fleetRoot?.(), T = X.THREE;
    if (!R || !R.parent || !T) return;
    const m = R.children[R.children.length - 1];
    if (!LB || LB.m !== m) {
      if (LB) LB.g.removeFromParent();
      R.updateMatrixWorld(true);
      const inv = new T.Matrix4().copy(R.matrixWorld).invert(), bb = new T.Box3(), tb = new T.Box3(), mm = new T.Matrix4();
      m?.traverse(o => { if (!o.isMesh || !o.visible || !o.geometry || /door|mirror|wheel/i.test(o.name)) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); tb.copy(o.geometry.boundingBox).applyMatrix4(mm.multiplyMatrices(inv, o.matrixWorld)); bb.union(tb); });
      if (bb.isEmpty()) return;
      const g = new T.Group(), geo = new T.BoxGeometry(0.22, 0.12, 0.08), mat = new T.MeshBasicMaterial({ color: 0xffa31a }), y = bb.min.y + (bb.max.y - bb.min.y) * 0.5, cx = (bb.min.x + bb.max.x) / 2, hx = (bb.max.x - bb.min.x) * 0.36, L = [], Rr = [];
      // 차체 귀퉁이는 둥글어 상자 끝에 두면 차 밖에 뜬다: 폭의 72%, 높이 절반, 앞뒤 끝
      for (const [x, z, a] of [[cx - hx, bb.min.z + 0.02, L], [cx - hx, bb.max.z - 0.02, L], [cx + hx, bb.min.z + 0.02, Rr], [cx + hx, bb.max.z - 0.02, Rr]]) { const k = new T.Mesh(geo, mat); k.position.set(x, y, z); g.add(k); a.push(k); }
      g.matrixAutoUpdate = false; R.parent.add(g); LB = { g, m, L, R: Rr };
    }
    const on = sig && (t * 3) % 2 < 1.2;
    LB.g.visible = !!(R.visible && on);
    if (LB.g.visible) { LB.g.matrix.copy(R.matrixWorld); for (const k of LB.L) k.visible = sig !== 2; for (const k of LB.R) k.visible = sig !== 1; }
  }
  // 지금 켤 등: 후진은 비상등(3), 40 m 안(빠르면 더 앞) 회전이나 회전 중은 그쪽, 차로를 옮기는 중(목표까지 0.5 m 넘게 남음)이면 그쪽. 원인이 끝나도 1초 더 켠다.
  function signal(e, rem, spd, dt) {
    let s = 0;
    if (AP.rv || AP.kt) s = 3;
    else {
      const t0 = turnAt(AP.k), tp = AP.k > 0 && AP.s < OFF(AP.k) + cornerR(AP.k - 1) + 3 ? turnAt(AP.k - 1) : 0;
      if (tp) s = tp; else if (t0 && rem < 40 + spd * 2) s = t0;
      else { const d = LO(e, AP.lane, wid(), AP.s) + (AP.nud && AP.s < AP.nud[1] ? AP.nud[0] : 0) - AP.lat; if (abs(d) > 0.5) s = d > 0 ? 2 : 1; }
    }
    if (s) { AP.sig = s; AP.sigT = 1; } else if ((AP.sigT -= dt) <= 0) AP.sig = 0;
    AP.blk = (AP.blk || 0) + dt;
    lamps(AP.sig, AP.blk);
  }
  const rx = new Float64Array(80), rz = new Float64Array(80), rtx = new Float64Array(80), rtz = new Float64Array(80);
  function update(dt) {
    const c = X.st.car, sp = spec(), v = c.speed, fx = -sin(c.yaw), fz = -cos(c.yaw);
    if (!c.ai) { AP.on = false; return; }
    AP.v = abs(v); AP.t0 += dt;
    // --- 위치 추정: 지금 간선과 다음 간선에 투영, 다음 간선이 더 가깝고 그 위에 올라섰으면 넘어간다.
    let e = E(AP.k);
    if (!e) { set(false); return; }
    let p = proj(e, c.pos.x, c.pos.z, OFF(AP.k));
    // 부딪혀 뒤로 밀리면 앞서 간 간선 번호를 되돌린다(안 그러면 멀리 있는 목표를 향해 꺾다 엉킨다).
    for (let g = 0; g < 3 && AP.k > 0 && p[2] > 4; g++) {
      const b = E(AP.k - 1), q = proj(b, c.pos.x, c.pos.z, OFF(AP.k - 1));
      if (!(q[2] + 4 < p[2] && q[0] < b.L - 1.5)) break;
      AP.k--; e = b; p = q; AP.lane = min(X.laneCount(b) - 1, AP.pl); AP.ov = AP.nud = null;
      if (AP.rorK > AP.k) AP.rorK = -1;
    }
    for (let g = 0; g < 3; g++) {
      const n = E(AP.k + 1);
      if (!n) break;
      const q = proj(n, c.pos.x, c.pos.z, OFF(AP.k + 1));
      if (p[0] > e.L - 0.6 || q[0] > OFF(AP.k + 1) + 0.5 && q[2] <= p[2] + 0.25 && p[0] > e.L - cornerR(AP.k) - 2) {
        const t = turnAt(AP.k), nl = X.laneCount(n);
        AP.pl = AP.lane; AP.k++; e = n; p = q;
        AP.lane = fitLane(n, busFit(n, t === 1 ? 0 : t === 2 ? nl - 1 : min(nl - 1, AP.lane), t === 2));
        AP.ov = AP.nud = null;
        if (AP.goL && X.lights[E(AP.k - 1).el] === AP.goL) AP.goL = null;
        if (AP.k > 40 && !AP.dest) { for (const a of [AP.path, AP.off, AP.ix, AP.iz]) a.splice(0, 30); AP.k -= 30; if (AP.rorK >= 0) AP.rorK -= 30; }
      } else break;
    }
    AP.s = p[0]; AP.lat = p[1];
    // 골목 안 목적지: 600 m 안에 들어오면(그쪽 청크가 있을 때) 마지막 구간을 골목 길로 바꾼다. 실패하면 8초 뒤 다시(3번까지).
    if (AP.tail === 1 && (AP.tT -= dt) <= 0) {
      if (E(AP.k).id < 0 || hypot(c.pos.x - AP.dest[0], c.pos.z - AP.dest[1]) > 600) AP.tT = 2;
      else if (tail()) { AP.tail = 2; e = E(AP.k); p = proj(e, c.pos.x, c.pos.z, OFF(AP.k)); AP.s = p[0]; AP.lat = p[1]; }
      else { AP.tT = 8; if (++AP.tN > 3) AP.tail = 0; }
    }
    const nL = X.laneCount(e), rem = e.L - AP.s;
    AP.cte = AP.lat - LO(e, min(AP.lane, nL - 1), wid(), AP.s);
    // 길에서 많이 벗어나면(밀리거나 사고, 길 없는 곳에서 켬) 천천히 길로 돌아가고, 30 m 넘게 3초면 지금 자리에서 다시 경로를 짠다.
    const far = p[2] > 100;
    if (p[2] > 900) { AP.t += dt; if (AP.t > 3) set(true, ...(AP.dest || [])); } else AP.t = far ? AP.t + 1e-9 : 0;
    const spd = AP.v, len = sp.length || 4.6, hl = len * 0.5;
    const wm = globalThis.__game?.weather?.mode, wf = wm === 'rain' ? 0.88 : wm === 'snow' ? 0.7 : 1;
    const lim = ed => min(ed.vl || FREE[ed.c] || 12, (sp.maxSpeed || 30) * 0.92) * wf;
    // --- 차로 계획
    let want = AP.ov ? AP.ov.l : wantLane(AP.k);
    if (want > nL - 1) want = nL - 1;
    if (AP.lane > nL - 1) AP.lane = nL - 1;
    if (want !== AP.lane && rem > 18 && (AP.k === 0 || AP.s > OFF(AP.k) + cornerR(AP.k - 1) + 2)) {
      const step = AP.lane + (want > AP.lane ? 1 : -1), tOff = LO(e, step, wid(), AP.s) - AP.lat;
      if (mobil(tOff, c.pos.x, c.pos.z, fx, fz, spd, sp, lim(e), true)) AP.lane = step;
    }
    // --- 조향: pure pursuit, 앞을 볼 거리는 속도에 비례
    // 고정 장애물을 피해 여러 차로를 가로지를 때는 저속에서도 조향 여유가 필요하다.
    // 차가 아직 원래 차로에 있으면 옆 차로로 옮길 조향을 일찍 시작한다.
    const dodge = AP.ov?.st && abs(AP.cte) > 3 && AP.s < AP.ov.s;
    const Ld = dodge ? max(3.5, min(28, 2 + spd * .72)) : max(e.al ? 4 : 6, min(28, 4.5 + spd * 0.55));
    if (!ref(Ld)) return;
    const tx = o6[0], tz = o6[1];
    const yt = atan2(c.pos.x - tx, c.pos.z - tz) - c.yaw, al = atan2(sin(yt), cos(yt));
    const wb = max(3, len * 0.85), ms = sp.steer || 0.52;
    // 목표가 옆,뒤(90도 넘게)면 pure pursuit 식은 거의 안 꺾으므로(바로 뒤면 0) 그쪽으로 끝까지 꺾는다.
    const steer = v >= 0 && spd < 4 && abs(al) > 1.57 ? (al < 0 ? -ms : ms) : max(-ms, min(ms, 2 * sin(al) / Ld * wb * (1 + spd / 30) * (v < 0 ? -1 : 1)));
    // 골목 출발인데 길이 뒤쪽이면(좁아서 한 번에 못 돈다) 앞뒤로 끝까지 꺾으며 몇 번 나눠 돈다(3점 회전). 앞,뒤 범퍼 1.2 m 밖이 길이 아니거나 막히면 방향을 바꾼다.
    // (막혀서 경로를 다시 짠 뒤 첫 길이 반대 방향일 때도 같다.)
    if (AP.kt || AP.k === 0 && abs(al) > 2 && spd < 2 && !AP.ktN && AP.t0 < 4) {
      const kt = AP.kt ||= { ph: 0, x: c.pos.x, z: c.pos.z, n: 0, sg: al < 0 ? -1 : 1 };
      const ok = abs(al) < 0.35 || kt.n > 9;
      if (ok && abs(v) < 0.3) { AP.kt = null; AP.ktN = 1; }
      // (이 차 모델은 후진 중 브레이크가 안 들으므로 후진을 멈출 때는 앞으로 살짝 밟는다)
      else if (ok) { c.ai.st = 0; c.ai.a = v < -0.3 ? 0.4 : 0; c.ai.b = v > 0.3 ? 1 : 0; return; }
      else {
        const fw = !kt.ph, k = fw ? hl + 0.8 : -(hl + 0.8), nx = c.pos.x + fx * k, nz = c.pos.z + fz * k;
        const sw = wid() * 0.5, end = hypot(c.pos.x - kt.x, c.pos.z - kt.z) > (fw ? 4 : 3.5) || [0, sw, -sw].some(o => !X.road(nx - fz * o, nz + fx * o) || X.hit(nx - fz * o, nz + fx * o, c.pos.y + 0.6, 0.9));
        kt.t = (kt.t || 0) + dt;
        // 3초 넘게 한쪽으로 못 움직이면(뒤가 막힘 등) 방향을 바꾼다
        if (end && abs(v) < 0.3 || kt.t > 4 && abs(v) < 0.3) { kt.ph ^= 1; kt.n++; kt.x = c.pos.x; kt.z = c.pos.z; kt.t = 0; }
        signal(e, rem, spd, dt);
        c.ai.st = fw ? kt.sg * ms : -kt.sg * ms; c.ai.a = end ? (v < -0.3 ? 0.4 : 0) : fw ? 0.12 : -0.12; c.ai.b = end && v > 0.3 ? 1 : 0;
        return;
      }
    }
    // --- 속도 계획: 허용 속도 = min(제한, 곡선, 앞 구간 제한)에서 편안한 감속으로 거꾸로 계산
    let v0 = lim(e);
    const cap = (d, vc) => { v0 = min(v0, sqrt(vc * vc + 2 * B_COMF * max(0, d))); };
    if (abs(al) > 1.3 || far) v0 = min(v0, far ? 5 : 3);
    const H = min(150, max(45, spd * spd / (2 * B_COMF) + 30));
    // 골목으로 꺾어 들거나 골목에서 큰길로 나가는 곳은 15 km/h(좁은 입구, 보도 턱)
    { let d = rem; for (let i = AP.k + 1, ed = E(i); ed && d < H; ed = E(++i)) {
      // 간선이 꺾이는 각도로도 거른다(짧은 교차로 안 간선을 끼고 연달아 꺾는 곳은 기준 경로 곡률만으로 놓쳤다): 90도면 약 20 km/h
      const pe = E(i - 1), th = acos(max(-1, min(1, pe.dx1 * ed.dx0 + pe.dz1 * ed.dz0)));
      cap(d, min(!ed.al !== !pe.al ? 4 : lim(ed), th > 0.5 ? max(4, sqrt(A_LAT * (8 + 10 * (1 - th / Math.PI)))) : 1e9)); d += ed.L - OFF(i); } }
    // 기준 경로 점(STEP 간격): 곡률과 앞차 찾기에 같이 쓴다.
    let ns = 0, endAt = Infinity;
    for (let k = 0; k <= H / STEP && k < 80; k++) {
      if (!ref(k * STEP)) break;
      rx[k] = o6[0]; rz[k] = o6[1]; rtx[k] = o6[2]; rtz[k] = o6[3]; ns = k + 1;
      if (W.end) { endAt = k * STEP; break; }
    }
    // 곡률은 점 위치의 방향 변화로 잰다(차로 중심이 옆으로 옮겨 가는 곳도 잡힌다).
    for (let k = 2; k < ns; k++) {
      const ax = rx[k - 1] - rx[k - 2], az = rz[k - 1] - rz[k - 2], bx = rx[k] - rx[k - 1], bz = rz[k] - rz[k - 1], la = hypot(ax, az) || 1, lb = hypot(bx, bz) || 1;
      const kap = acos(max(-1, min(1, (ax * bx + az * bz) / (la * lb)))) / ((la + lb) * 0.5);
      if (kap > 1e-3) cap((k - 1) * STEP - hl * 0.5, max(3.5, sqrt(A_LAT / kap)));
    }
    // --- 정지 대상(IDM 가상 앞차): [앞 범퍼에서 거리, 그 대상 속도, 최소 간격]
    const stops = [];
    if (AP.dest) { let d = -AP.s; for (let i = AP.k; i < AP.path.length - 1; i++) d += AP.path[i].L - (i > AP.k ? OFF(i) : 0); d += AP.goalS - (AP.path.length - 1 > AP.k ? OFF(AP.path.length - 1) : 0) - hl; stops.push([d, 0, 0.3]); AP.goalD = d; }
    else if (endAt < Infinity) stops.push([endAt - hl - 2, 0, 0.5]);
    // 신호: 정지선(교차로 끝 노드에서 가장 넓은 팔 반폭 + 7 m 앞), 중간 횡단보도 신호
    let rr = -AP.s - hl, firstStop = Infinity;
    for (let i = AP.k, ed = E(i); ed && rr < 140; ed = E(++i)) {
      if (i > AP.k) rr -= OFF(i);
      const t = turnAt(i), chk = (Lt, ea, d) => {
        if (!Lt || d < -0.5) return;
        const s = X.sig(Lt, ea), arrow = ((Lt[6] ?? 1) & 1) === 1;
        let go = s === 0 || s === 0.25;
        if (arrow && t === 1) go = s === 0.25 || s === 0.75;
        if (go) { if (AP.hold === Lt) AP.hold = null; if (AP.goL === Lt) AP.goL = null; return; }
        // 황색: 2.8 m/s²로 못 서면(딜레마 구간) 지나간다. 이미 서기로 했으면 끝까지 선다.
        const need = spd * spd / (2 * max(0.1, d));
        // 황색에 지나가기로 했으면(goL) 적색으로 바뀌어도 그대로 지나간다(딜레마 구간 통과, 실제 신호는 전적색 시간이 있다).
        if (AP.goL === Lt || s === 0.5 && AP.hold !== Lt && need > 2.8) { AP.goL = Lt; return; }
        if (AP.hold !== Lt && d < 1.5 && need > 7) return;
        // 적색 우회전: 정지선에 2초 서 있었으면 천천히 돈다(보행자,차는 앞차 찾기가 본다).
        if (t === 2 && AP.rorL === Lt && AP.rorT > 2) { AP.rorK = i; return; }
        AP.hold = Lt; stops.push([d, 0, 0.6]); firstStop = min(firstStop, d);
        if (t === 2 && d < 3 && spd < 0.3) { if (AP.rorL !== Lt) AP.rorT = 0; AP.rorL = Lt; AP.rorT += dt; }
      };
      if (ed.el >= 0 && !X.inBox(ed)) chk(X.lights[ed.el], ed.ea, rr + ed.L - X.stopRem(ed));
      if (ed.ms) for (const [s, lid, ea] of ed.ms) if (s > OFF(i)) chk(X.lights[lid], ea, rr + s - 6.2);
      rr += ed.L;
    }
    // --- 앞차,보행자: 기준 경로 띠(내 폭 + 상대 폭) 안, 지금 위치와 1,2초 뒤 예측 위치.
    // 교차로 안(정지선을 넘었거나 곡선 구간)에 들어섰으면 비우고 나가는 게 먼저라 예측 위치로는 서지 않는다(지금 띠 안의 차,사람에는 선다).
    const inJ = AP.k > 0 && AP.s < OFF(AP.k) + cornerR(AP.k - 1) + hl + 2 || (e.el >= 0 && !X.inBox(e) ? rem < X.stopRem(e) - hl : rem < cornerR(AP.k) + hl);
    let lead = null;
    X.obs(c.pos.x, c.pos.z, ns * STEP + 10, o => {
      if (o.kind > 1) return;
      const car = o.kind === 0, om = car ? o.ref.motion : null, ov = car ? om[1] : 0, vx = car ? om[7] * ov : 0, vz = car ? om[8] * ov : 0;
      const ow = car ? o.ref.wid * 0.5 : o.r, olen = car ? o.ref.len * 0.5 : o.r;
      if (abs(o.y - c.pos.y) > 3.5) return;
      for (let tau = 0; tau <= (car && ov > 1 && !inJ ? 2 : 0); tau++) {
        const qx = o.x + vx * tau, qz = o.z + vz * tau;
        let bk = -1, bd = Infinity;
        for (let k = 0; k < ns; k++) { const d = (rx[k] - qx) ** 2 + (rz[k] - qz) ** 2; if (d < bd) { bd = d; bk = k; } }
        if (bk < 0) continue;
        const ddx = qx - rx[bk], ddz = qz - rz[bk], along = bk * STEP + ddx * rtx[bk] + ddz * rtz[bk], lat = abs(ddx * -rtz[bk] + ddz * rtx[bk]);
        if (lat > wid() * 0.5 + ow + (car ? 0.25 : 0.6) || along < hl * 0.3) continue;
        const vl = car ? vx * rtx[bk] + vz * rtz[bk] : 0;
        // 예측: 그 시각에 내가 그 지점 근처(1초 안)에 있을 때만. 같은 방향으로 띠 안에 있는 차는 tau 0이 본다.
        if (tau && (abs(along / max(spd, 2.5) - tau) > 1.1 || vl > ov * 0.8)) continue;
        const gap = along - hl - olen;
        // 옆이나 뒤에 붙은 것(차체가 이미 나란히 겹침)은 서도 소용없다: 앞에 있는 것만 본다.
        if (gap < -1) continue;
        if (!lead || gap < lead[0]) lead = [gap, max(-3, vl), S0, o.pk ? { ...o } : o, tau];
        break;
      }
    });
    if (lead) {
      stops.push(lead);
      // 꼬리 물기 금지: 정지선 너머에 거의 선 차가 있으면 초록이어도 정지선에서 기다린다.
      let sl = Infinity, r2 = -AP.s - hl;
      for (let i = AP.k, ed = E(i); ed && r2 < lead[0] + 5; ed = E(++i)) { if (i > AP.k) r2 -= OFF(i); if (ed.el >= 0 && !X.inBox(ed)) { const d = r2 + ed.L - X.stopRem(ed); if (d > 1) { sl = d; break; } } r2 += ed.L; }
      if (sl < lead[0] && lead[1] < 1.5 && lead[0] - sl < len + 6) stops.push([sl, 0, 0.6]);
      // 비켜 가기: 앞에서 멈춘 차(비상등 정차, 고장)가 5초 넘게 서 있고 신호 대기 줄이 아니면 옆 차로로
      const o = lead[3];
      const om = o.kind === 0 ? o.ref.motion : null, onc = om && om[7] * fx + om[8] * fz < -0.3;
      // 까닭 없이(신호,앞차 없이) 15초 넘게 서 있는 차(손님 기다리는 택시, 막다른 끝에서 멈춘 차)도 비켜 간다.
      if (om && om[1] < 0.3 && o.ref === AP.lsR) AP.lsT += dt; else { AP.lsR = om && om[1] < 0.3 ? o.ref : null; AP.lsT = 0; }
      if (om && om[1] < 0.3 && lead[0] < 25 && !(firstStop < lead[0] + 40) && (onc || o.pk || o.ref.sig === 3 || om[2] > 0 || o.ref.blockT > 5 || AP.lsT > 15 && o.ref._who < 0) || om && om[1] < 0.3 && lead[0] < 25 && AP.lsT > 150) AP.lvT += dt; else AP.lvT = 0; // (신호 한 주기(최대 약 150초)보다 오래 서 있으면 신호 대기가 아니다)
      // 그래도 못 비켜 40초 넘게 서 있으면 그 간선을 빼고 경로를 다시 짠다(돌아서 나간다).
      if ((AP.lsT > 40 && o.ref._who < 0 && !(firstStop < lead[0] + 40) || AP.lsT > 180) && spd < 0.3 && AP.dest && !AP.rv && !AP.kt) { AP.lsT = 0; AP.lsR = null; reroute(e); return; }
      // 마주 선 차(중앙선 넘어 비켜 오다 멈춘 차)나 한 차로 길의 정차 차: 내 차로 안에서 오른쪽으로 붙어 지나갈 틈이 있으면 비켜 간다.
      if (AP.lvT > 3 && !AP.nud && (onc || nL < 2)) {
        const dx = o.x - c.pos.x, dz = o.z - c.pos.z, lo = dx * -fz + dz * fx, need = lo + wid() * 0.5 + o.ref.wid * 0.5 + 0.35;
        const room = LO(e, nL - 1, wid(), AP.s) - LO(e, AP.lane, wid(), AP.s) + 0.8;
        if (lo < 0 && need > 0 && need <= room) AP.nud = [need, AP.s + lead[0] + len + 12];
      }
      if (AP.lvT > 4 && !AP.ov && nL > 1) {
        for (const l of [AP.lane - 1, AP.lane + 1]) if (l >= 0 && l < nL && mobil(LO(e, l, wid(), AP.s) - AP.lat, c.pos.x, c.pos.z, fx, fz, spd, sp, lim(e), true)) { AP.ov = { l, s: AP.s }; AP.lane = l; break; }
      }
      // 서로 기다림: 앞차가 나 때문에(내 차를 보고) 서 있고 나도 그 차 때문에 4초 넘게 서 있으면 내가 뒤로 조금 물러나 길을 내준다.
      if (o.kind === 0 && o.ref._who === 3 && om[1] < 0.3 && spd < 0.3 && !AP.rv) { if ((AP.mwT = (AP.mwT || 0) + dt) > 4) { AP.mwT = 0; AP.rv = { x: c.pos.x, z: c.pos.z, t: 0 }; } } else AP.mwT = 0;
    } else AP.lvT = 0;
    // --- 고정 장애물(고가 기둥, 길 위 구조물, 방호벽): 게임 충돌 원(차 폭 x 0.88)으로 기준 경로를 0.2초마다 훑는다.
    // 막혔으면 1) 그 자리가 비는 옆 차로로(MOBIL 필수 변경, 뒤차 안전 확인) 2) 차도 위에서 비켜 지날 횡 오프셋 3) 그래도 없으면 앞에 선다.
    const cr = max(1.1, min(2.6, (sp.width || 1.85) * 0.88)) + 0.15, cy = c.pos.y + 0.6;
    if ((AP.sT = (AP.sT || 0) + dt) > 0.2) {
      // 여유 0.15 m로 닿으면(sw) 비켜 갈 길을 찾고 천천히, 실제 충돌 원에 닿으면(sb) 그 앞에 선다.
      AP.sT = 0; AP.sb = AP.sw = Infinity;
      const kn = min(ns - 1, ceil((spd * spd / (2 * B_COMF) + 45) / STEP));
      for (let k = 1; k <= kn; k++) if (X.hit(rx[k], rz[k], cy, cr)) { if (AP.sw === Infinity) AP.sw = k * STEP; if (X.hit(rx[k], rz[k], cy, cr - 0.12)) { AP.sb = k * STEP; break; } }
      if (AP.sw < Infinity && (!AP.ov || !AP.ov.st || AP.ov.l === AP.lane) && !AP.nud && AP.s + AP.sw < e.L - 2) {
        const sb = AP.s + AP.sw, clear = (lo, hw = wid() * 0.5 - 0.15) => {
          for (let s = max(AP.s + 3, sb - 9); s <= min(e.L, sb + 12); s += 2) { pt(e, s, lo); const x = o6[0], z = o6[1], nx = -o6[3], nz = o6[2]; if (X.hit(x, z, cy, cr) || !X.road(x + nx * hw, z + nz * hw) || !X.road(x - nx * hw, z - nz * hw)) return false; }
          return true;
        };
        let done = false; AP.sp = 0;
        for (let dl = 1; dl < nL && !done; dl++) for (const l of [AP.lane + dl, AP.lane - dl]) {
          if (l < 0 || l >= nL || !clear(LO(e, l, wid(), sb))) continue;
          const l1 = AP.lane + sign(l - AP.lane); AP.sp = 1;
          if (mobil(LO(e, l1, wid(), AP.s) - AP.lat, c.pos.x, c.pos.z, fx, fz, spd, sp, lim(e), true)) { AP.ov = { l, s: sb, st: 1 }; AP.lane = l1; }
          done = true; break;
        }
        if (!done) {
          const base = LO(e, AP.lane, wid(), sb);
          // 차체가 다 차도에 드는 곳 먼저, 없으면 바퀴 한쪽이 길 가장자리에 걸치는 정도까지
          out: for (const hw of [wid() * 0.5 - 0.15, 0]) for (const o of [0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.4, -2.4]) if (clear(base + o, hw)) { AP.nud = [o, sb + 12]; AP.sp = 1; break out; }
        }
      }
    }
    // 앞길이 막혔으면 비켜 갈 핸들 여유(6 m)를 두고 선다. 비켜 갈 길이 없이 6초 서 있으면 그 간선을 빼고 경로를 다시 짠다.
    if (AP.sb < Infinity) {
      stops.push([max(min(AP.sb - STEP - hl, 1), AP.sb - STEP - hl - 6), 0, 0.4]);
      if (spd < 0.3 && !AP.sp && !AP.nud && !(AP.ov && AP.ov.st) && AP.dest) {
        if ((AP.bT = (AP.bT || 0) + dt) > 6) { AP.bT = 0; reroute(e); return; }
      } else AP.bT = 0;
    }
    else if (AP.sw < Infinity) cap(AP.sw - hl, 4);
    // 재량 차로 변경(MOBIL): 꼭 가야 할 차로가 없고(직진 구간, 다음 회전까지 150 m 넘게), 교차로 밖이며 0.5초마다. 오른쪽 차로에 약간 더 점수(우측 통행).
    if ((AP.mT = (AP.mT || 0) + dt) > 0.5 && !AP.ov && !inJ && nL > 1 && want === AP.lane && rem > 60 && spd > 4) {
      AP.mT = 0;
      const cur = lead && lead[3].kind === 0 && !lead[4] ? [lead[0], lead[1]] : null;
      for (const l of [AP.lane + 1, AP.lane - 1]) {
        if (l < 0 || l >= nL || fitLane(e, l) !== l || busFit(e, l, false) !== l) continue;
        if (mobil(LO(e, l, wid(), AP.s) - AP.lat, c.pos.x, c.pos.z, fx, fz, spd, sp, v0, false, cur)) { AP.ov = { l, s: AP.s - 1e9 }; AP.lane = l; AP.mobN = (AP.mobN || 0) + 1; break; }
      }
    }
    // 재량으로 옮긴 차로는 다음 간선이나 꼭 가야 할 차로가 생기면 풀린다.
    if (AP.ov && AP.ov.s < -1e8 && wantLane(AP.k) !== AP.ov.l) AP.ov = null;
    if (AP.ov && AP.s > AP.ov.s + 45 && AP.ov.s > -1e8) AP.ov = null;
    if (AP.nud && AP.s > AP.nud[1]) AP.nud = null;
    // --- IDM: 자유 주행 항 + 앞 대상마다 간격 항, 가장 작은 가속도
    // 희망 속도보다 빠르면 IIDM(Treiber, Kesting 2013)처럼 편안한 감속 B_COMF 안에서 줄인다(원래 IDM의 (v/v0)^4는 급제동이 된다).
    const vv = max(0, v), ab2 = 2 * sqrt(A_MAX * B_COMF), fr = vv > v0 ? 1 + B_COMF / A_MAX * (1 - (max(0.1, v0) / vv) ** (A_MAX * 4 / B_COMF)) : (vv / max(0.1, v0)) ** 4;
    let a = A_MAX * (1 - fr);
    AP.why = v0 < 1 ? 'v0' : '';
    for (const q of stops) {
      // 예측 위치(1,2초 뒤)로 잡은 대상은 불확실하므로 3.5 m/s² 넘게 세우지 않는다(그 사이 지금 위치로 다시 잡히면 그때 제대로 선다).
      const g = max(0.05, q[0]), ss = q[2] + max(0, vv * (q[2] === S0 ? T_GAP : 0.2) + vv * (vv - q[1]) / ab2), aq = max(q[4] ? -3.5 : -1e9, A_MAX * (1 - fr - (ss / g) ** 2));
      if (aq < a) { a = aq; AP.why = q; }
    }
    a = max(-8, min(A_MAX, a));
    // 저크 제한(편안함): 가속은 초당 2.5, 감속은 4 m/s³까지. 급한 상황(요구 감속 3.5 넘음)은 바로, 세게 밟은 브레이크는 빨리(12 m/s³) 뗀다.
    AP.aD = a < -3.5 && a < AP.aD ? a : AP.aD + max(-4 * dt, min((AP.aD < -1.5 ? 12 : 2.5) * dt, a - AP.aD));
    const aD = AP.aD;
    // --- 페달: 이 게임 차량 모델(가속 accel x (1 - .55 (v/vmax)²), 발 떼면 v x 0.25 + 0.35 감속, 제동 brake x 1.4)에 맞춰 바꾼다.
    const drag = vv > 0.3 ? 0.248 * vv + 0.35 : 0, f = (sp.accel || 10) * (1 - 0.55 * min(1, vv / (sp.maxSpeed || 34)) ** 2);
    let acc = 0, brk = 0;
    if (aD >= 0) acc = max(1e-3, aD / f);
    else if (aD > -drag) { AP.pw += -aD / drag; if (AP.pw >= 1) AP.pw -= 1; else acc = 1e-3; }
    else brk = min(1, (-aD - drag) / ((sp.brake || 16) * 1.4));
    if (vv < 0.3 && aD < 0) { acc = 0; brk = 1; }
    // 뒤로 밀리는 중(후진을 끝낸 뒤 등)이면 이 차 모델은 브레이크로 안 서므로 앞으로 살짝 밟아 세운다.
    if (v < -0.3) { acc = 0.4; brk = 0; }
    if (AP.dest && AP.goalD < 1.5 && vv < 0.3) { c.ai = null; AP.on = false; AP.done = 1; X.toast('apArr'); return; }
    // 고정 장애물 바로 앞에 서서 비켜 갈 길(옆 차로, 횡 오프셋)은 있는데 앞으로는 못 빠져나가면(차로를 바꾸다 기둥에 걸림)
    // 1.5초 뒤 뒤쪽이 비었는지 보고 최대 4 m 천천히 후진한다. 핸들은 반대로 꺾어 앞이 비켜 갈 쪽을 보게 한다.
    if (AP.rv) {
      AP.rv.t += dt;
      const bx = c.pos.x - fx * (hl + 2.5), bz = c.pos.z - fz * (hl + 2.5);
      let clr = true; X.obs(bx, bz, 30, o => { if (o.kind > 1) return; const m = o.kind === 0 && o.ref.motion, px = m ? o.x + m[7] * m[1] * 1.5 : o.x, pz = m ? o.z + m[8] * m[1] * 1.5 : o.z; if (hypot(o.x - bx, o.z - bz) < 3.5 || hypot(px - bx, pz - bz) < 4.5) clr = false; }); // 뒤쪽으로 1.5초 안에 들어올 차도 본다(교차로로 물러나다 달려오는 차에 받혔다)
      if (hypot(c.pos.x - AP.rv.x, c.pos.z - AP.rv.z) > 4 || AP.rv.t > 6 || !clr || X.hit(bx, bz, cy, 1.2) || !X.road(c.pos.x - fx * (hl + 0.5), c.pos.z - fz * (hl + 0.5))) AP.rv = null; // 뒤 범퍼 가운데가 차도를 벗어나기 전에 멈춘다(모서리까지 보면 교차로 안에서 물러날 수 없어 서로 기다림이 안 풀렸다)
      else { signal(e, rem, spd, dt); c.ai.st = v < 0 ? steer : -steer; c.ai.a = v < -1.5 ? 0 : -0.2; c.ai.b = 0; return; }
    }
    // 몸으로 막힘: 가속을 내는데 2초 넘게 못 나가면(옆에 선 차 범퍼나 기둥 모서리에 걸림) 걸린 차 반대쪽으로 비켜 가고, 그래도 안 되면 조금 후진한다.
    if (acc > 0.03 && vv < 0.3 && !AP.rv) AP.jT = (AP.jT || 0) + dt; else AP.jT = 0;
    if (AP.jT > 2) {
      AP.jT = 0;
      let bo = null, bd = 64;
      X.obs(c.pos.x, c.pos.z, 8, o => { if (o.kind !== 0) return; const d = (o.x - c.pos.x) ** 2 + (o.z - c.pos.z) ** 2; if (d < bd) { bd = d; bo = o; } });
      if (bo && !AP.nud) AP.nud = [(proj(e, bo.x, bo.z)[1] > AP.lat ? -1 : 1) * 1.2, AP.s + 15];
      else AP.rv = { x: c.pos.x, z: c.pos.z, t: 0 };
    }
    if (AP.sb < 7.5 && vv < 0.3 && (AP.nud || AP.ov?.st)) { if ((AP.sbT = (AP.sbT || 0) + dt) > 1.5) { AP.sbT = 0; AP.rv = { x: c.pos.x, z: c.pos.z, t: 0 }; } } else AP.sbT = 0;
    signal(e, rem, spd, dt);
    c.ai.st = steer; c.ai.a = min(1, acc); c.ai.b = brk;
  }
  return { set, update, nbrs, X, laneRange, busOf, idle() { if (LB?.g.visible) LB.g.visible = false; AP.sig = 0; }, get on() { return AP.on; }, AP };
}
