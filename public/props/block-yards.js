// 지방 계획 도심 큰 블록 안 넓은 맨 포장 마당(gpu-a shots-1213-s 울산 1: 삼산동 35.5385,129.3400 / 35.5405,129.3350, 창원 1: 상남동 35.2245,128.6825):
//   블록 안 길,주차장 자료가 없어 건물 사이 수십 ~ 백 m가 맨 회색 판(cover 0)이고 밤엔 통째로 캄캄했음. 절차적 추정(실측 아님: 주차 칸,나무,가로등 위치 자료 없음)
// 마당 찾기(지방 청크 = manifest에 없는 청크): 청크 + 40 m 둘레를 2 m 칸으로, 막힘 = 건물 안, 길(등급 ≤ 9) 0.5 m 안, 포장 아닌 땅(cover ≠ 0, ctx.cover 없으면 늘 포장)
//   막힘까지 거리(chamfer) 9 m 이상인 칸이 4방향으로 60칸(240 m²) 이상 이어진 덩어리 = 마당 속, 거리 3 m 이상 칸으로 넓힌 것 = 마당. 덩어리 100 m 안 건물 4동 이상(도심)
// 배치(마당 칸 주축 u = 칸 좌표 주성분, v = 직각, 원점 = 속 가운데):
//   두 줄 주차(16 m 주기: 칸 줄 A v0 ~ v0 + 5, 줄 B v0 + 5 ~ v0 + 10, 통로 v0 + 10 ~ v0 + 16), 칸 2.5 × 5 m. 칸은 네 모서리,가운데가 마당이고 막힘 1.2 m 밖, 가운데 3.5 m 밖
//   한 줄에 이어진 칸 3개 이상만. 칸 선 = 흰 0.1 × 0.02 × 5 m(칸 경계마다, 윗면 = 양끝 지반 최고 + 0.03). 9번째 칸마다 나무 섬(연석 고리 2.3 × 4.6 m, 폭 0.15 m, 지반 최고 + 0.12 + 안쪽 흙,풀 + 느티)
//   줄 양끝 1.6 m 밖 나무(느티, 자리 막힘 1.5 m 밖) + 그 옆 의자(나무 섬 쪽 아님, 통로를 봄)
//   통로 가운데 24 m마다 가로등(기둥 0.16 × 6.5 m, 팔 1.2 m, 머리): 밤 머리 발광 + 빛 웅덩이(promenades.js 밤 층 그대로: 길 가로등 streetlight-pools 재질, uGlow)
//   칸 자리는 scene.userData.aptStalls(키 = 청크 + '#yards')로 교통에 넘김(세운 차, src/traffic/index.js refreshParked)
// 다른 층 몫은 뺌: school-yards 운동장 판,트랙 둘레 3 m, apt-grounds가 실제로 놓는 소품(칸 줄,놀이터,경비실 등, 같은 ctx로 다시 셈) 둘레 3 m, apt-lots가 둔산,상무 원 안에 놓는 소품,칸 둘레 3 m(원 전체가 아님), KTX 역 300 m(ktx-forecourts, 역 주차장), 역,시장 주차장 자리 300 m(lot-gates.json),
//   고속도로 휴게소 250 m(rest-areas.json), 작은 공원 면(small-parks-data.js OSM leisure=park 고리) 안과 3 m 둘레(small-parks 몫). 세 자료는 이 모듈 URL 기준으로 받고, 받기 전엔 빈 층(compute가 기다림)
// 외딴 작은 건물(울산 3: 35.54055,129.33487, 17 m² 빨간 지붕 건물만 빈 판 가운데): 면적 ≤ 30 m², 높이 ≤ 4.5 m, 둘레 12 m 안 다른 건물 없음, 둘레 5 m 8점이 건물,길 밖 = 주차 관리실 추정
//   긴 변 방향 u, 길이 가까운 쪽 v(없으면 해시) 1.4 m 앞에 차단기(노란 기둥 + 4.5 m 빨강,흰 줄무늬 팔, 높이 0.95 m), 반대쪽 1.0 m 뒤 낮은 철망 울타리(1.2 m, 양쪽 4 m 더)
//   공원 면(+3 m) 안이면 화장실,정자로 보고 뺌. 부품마다 바닥 점이 건물 안이거나 길 0.3 m 안이면 그 부품 없음
// 메시: 단위 상자 block-yards(Lambert + instanceColor, DC +1), 나무 = streamer.addTrees(가로수 풀,재질), 밤 가로등 머리 block-yard-lamp-heads + 빛 웅덩이 block-yard-light-pools(밤에만)
// 번들 밖 모듈(public/props, totalJS 밖): src/street-props-bundle.js가 처음 쓸 때 URL로 받아 make(L).create(o)
import { make as makeGrounds } from './apt-grounds.js';
import { make as makeLots } from './apt-lots.js';
import { make as makeSchools } from './school-yards.js';
export function make(L) {
  const { THREE, createStreetProps, pip, isBldg, mergeParts, hash, run } = L;
  const { max: Mmax, min: Mmin, floor: Mfloor, round: Mround, hypot: Mhypot, atan2: Matan2, abs: Mabs, sqrt: Msqrt, ceil: Mceil, PI } = Math;
  const lin = c => c.map(v => v ** 2.2);
  const LINE = lin([0.92, 0.92, 0.88]), CURB = lin([0.62, 0.62, 0.6]), WOOD = lin([0.56, 0.4, 0.25]), IRON = lin([0.2, 0.21, 0.22]), POLE = lin([0.45, 0.47, 0.5]), HEAD = lin([0.96, 0.93, 0.82]);
  const PATH = lin([0.74, 0.72, 0.67]), YEL = lin([0.92, 0.72, 0.1]), RED = lin([0.78, 0.12, 0.1]), WHITE = lin([0.95, 0.95, 0.95]), MESH = lin([0.3, 0.45, 0.32]), SOIL = lin([0.2, 0.24, 0.13]), STONE = lin([0.52, 0.5, 0.47]);
  // 아파트 마당은 그 모듈 배치 그대로(apt-grounds placeSteps, apt-lots 구역 원)
  const AG = makeGrounds(L), AL = makeLots(L), SY = makeSchools(L);
  const isKr = (o, { tx, tz }) => !!o.manifest?.chunks && !o.manifest.chunks[tx + ',' + tz];
  const C0 = 500, G = 2, PAD = 40, CORE = 9, WIDE = 3, MINC = 60, TALL = 20, TR = 200, TA = 4000, TA1 = 10000, LOTMAX = 20000, FCD = 5, FCMIN = 30, FCMAX = 2000, FCMIN2 = 40, BIGG = 1500, PAR = 28, LSP = 16;
  // 반환 [{ x, y(가운데), z, yaw, s, col, p?, tree?: [종류 0 느티, 높이, 돌림], lh?(밤 머리) }]
  //   기록 placeSteps.last = { yards: [{ x, z, cells }], stalls: [{ x, z, y, yaw }], lines, trees, benches, lamps, huts: [{ x, z }] }
  // ex = [[x, z, 반경]](뺄 둘레), parks = [[x0, z0, x1, z1, 고리(세계 x, z, ...)]](뺄 공원 면)
  // mk = apt-lots 구역 원(circlesOf 형식 [{ x, z, r }])
  // trunks = [x, z, ...](청크 숲 나무 줄기 자리, 4. 녹지 길이 피함; 없으면 안 피함)
  // parkLights = 4. 녹지 공원 가로등 LSP m마다(기본 22 m), BIGG칸 이상 녹지는 ±PAR m 나란한 길 더(런타임 층은 켬, 기본 끔)
  // plazas = 5. 돌 광장(덮개 6) 화분 나무,의자,가로등 + 6. 작은 잔디 조각 연석(런타임 층은 켬, 기본 끔: 예전 호출은 예전 그대로)
  // lots = 농경지 덮개(11) 빈 땅도 녹지로(4. lot: 나무 줄,울타리; 런타임 층은 켬, 기본 끔이라 예전 호출은 예전 녹지 그대로)
  function* placeSteps({ tx, tz, coll: own = [], bAt, rd, H, cover, ex = [], roads = [], parks = [], mk = [], trunks = [], lots = false, plazas = false, parkLights = false }) {
    const out = [], rec = { yards: [], stalls: [], lines: 0, trees: 0, benches: 0, lamps: 0, huts: [], greens: [], paths: 0, pathM: 0, gBenches: 0, gLamps: 0, gTrees: 0, fence: 0, plazas: [], forecourts: [], pTrees: 0, pLamps: 0, pBenches: 0, curbs: 0, patches: 0, rej: { small: 0, few: 0, gSize: 0, gEx: 0, gFew: 0 } };
    const inB = (x, z) => bAt(x, z).some(o => isBldg(o) && pip(x, z, o.pts));
    const x0 = tx * C0 - PAD, z0 = tz * C0 - PAD, n = (C0 + 2 * PAD) / G, N = n * n;
    // 1. 막힘 칸과 거리(m, chamfer 2 / 2.83)
    // GR = 숲(1),잔디(2) 덮개(값 1), 농경지(11) 덮개(값 2: 도심 빈 땅 잔디, 송도)이고 건물,길 아닌 칸(4. 도심 녹지)
    const D = new Float32Array(N), GR = new Uint8Array(N), PZ = new Uint8Array(N);
    for (let j = 0; j < n; j++) {
      if (j % 16 === 0) yield;
      for (let i = 0; i < n; i++) {
        const x = x0 + (i + 0.5) * G, z = z0 + (j + 0.5) * G, b = inB(x, z) || rd(x, z, 0.5, 9, 0, 1), c = cover ? cover(x, z) : 0;
        D[j * n + i] = b || c !== 0 ? 0 : 1e9;
        GR[j * n + i] = b ? 0 : c === 1 || c === 2 ? 1 : lots && c === 11 ? 2 : 0;
        PZ[j * n + i] = !b && c === 6 ? 1 : 0;
      }
    }
    const DG = G * Math.SQRT2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const q = j * n + i; let d = D[q]; if (!d) continue;
      if (i) d = Mmin(d, D[q - 1] + G); if (j) { d = Mmin(d, D[q - n] + G); if (i) d = Mmin(d, D[q - n - 1] + DG); if (i < n - 1) d = Mmin(d, D[q - n + 1] + DG); }
      D[q] = d;
    }
    for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) {
      const q = j * n + i; let d = D[q]; if (!d) continue;
      if (i < n - 1) d = Mmin(d, D[q + 1] + G); if (j < n - 1) { d = Mmin(d, D[q + n] + G); if (i < n - 1) d = Mmin(d, D[q + n + 1] + DG); if (i) d = Mmin(d, D[q + n - 1] + DG); }
      D[q] = d;
    }
    yield;
    // 뺄 칸: 아파트 상자 25 m 안, ex 둘레 안
    const EXM = new Uint8Array(N);
    const mark = (a0, b0, a1, b1, f) => { for (let j = Mmax(0, Mfloor((b0 - z0) / G)); j <= Mmin(n - 1, Mfloor((b1 - z0) / G)); j++) for (let i = Mmax(0, Mfloor((a0 - x0) / G)); i <= Mmin(n - 1, Mfloor((a1 - x0) / G)); i++) if (!f || f(x0 + (i + 0.5) * G, z0 + (j + 0.5) * G)) EXM[j * n + i] = 1; };
    // apt-grounds가 실제로 놓는 것(칸 줄,놀이터,경비실,정자,분리수거장) 둘레 3 m(같은 ctx로 그 배치를 다시 셈)
    // apt-lots(둔산,상무 원 안에서만 놓음, 원 밖이면 빈 배열) 소품과 칸도 같은 3 m 둘레. 원 전체를 빼면 상무 상업 블록 마당까지 빠졌음(gpu-a shots-1213-t 광주 2)
    const ag = yield* AG.placeSteps({ coll: own, bAt, rd, H, roads }), al = mk.length ? yield* AL.placeSteps({ tx, tz, coll: own, bAt, rd, H, roads, mk }) : [];
    // school-yards 운동장 판,트랙(잔디 덮개 2라 4. 녹지로 잡힐 수 있음)도 같은 3 m 둘레
    const sy = yield* SY.placeSteps({ coll: own, bAt, rd, H });
    for (const it of [...ag, ...al, ...sy]) { const r = Mmax(Mabs(it.s?.[0] || 0), Mabs(it.s?.[2] || 0)) / 2 + 3; mark(it.x - r, it.z - r, it.x + r, it.z + r); }
    for (const [a0, b0, a1, b1, ring] of parks) if (a1 + 3 > x0 && a0 - 3 < x0 + n * G && b1 + 3 > z0 && b0 - 3 < z0 + n * G) mark(a0 - 3, b0 - 3, a1 + 3, b1 + 3, (x, z) => [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].some(([a, b]) => pip(x + a, z + b, ring)));
    for (const [ex0, ez0, r] of ex) if (ex0 + r > x0 && ex0 - r < x0 + n * G && ez0 + r > z0 && ez0 - r < z0 + n * G) mark(ex0 - r, ez0 - r, ex0 + r, ez0 + r, (x, z) => (x - ex0) ** 2 + (z - ez0) ** 2 < r * r);
    // 칸 거리(밖은 0): 세계 점 → 칸
    const dAt = (x, z) => { const i = Mfloor((x - x0) / G), j = Mfloor((z - z0) / G); return i < 0 || j < 0 || i >= n || j >= n ? 0 : D[j * n + i]; };
    const own0 = i => { const x = x0 + (i % n + 0.5) * G, z = z0 + (Mfloor(i / n) + 0.5) * G; return Mfloor(x / C0) === tx && Mfloor(z / C0) === tz; };
    // 2. 속 덩어리(이 청크 칸만), 마당 = 속에서 거리 3 m 이상 칸으로 넓힘
    const lab = new Int32Array(N), yardOf = new Int32Array(N), fcs = [];
    let nl = 0;
    const blds = own.filter(b => isBldg(b) && b.pts?.length >= 6).map(b => [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, b.top - H((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2) >= TALL ? (b.x1 - b.x0) * (b.z1 - b.z0) : 0]);
    // 도심: 가운데 r m 안 건물 4동 이상, 또는 [gpu-a shots-1213-v 송도 1,2] 고층(TALL m 이상) 2동 이상이 TR m 안에 바닥 상자 합 TA m² 이상(큰 탑 몇 동이 수백 m 띄어 선 신도시)
    //   또는 [gpu-a shots-1213-w 부산 센텀 1] 고층 한 동 바닥 상자 TA1 m² 이상(백화점,전시장 같은 큰 동 하나 옆 빈 판)
    const dense = (cx, cz, r) => { let k = 0, t = 0, a = 0, big = false; for (const [bx, bz, f] of blds) { const d = Mhypot(bx - cx, bz - cz); if (d < r) k++; if (f && d < TR) { t++; a += f; if (f >= TA1) big = true; } } return k >= 4 || t >= 2 && a >= TA || big; };
    for (let s = 0; s < N; s++) {
      if (lab[s] || D[s] < CORE || EXM[s] || !own0(s)) continue;
      const id = ++nl, st = [s], cells = [];
      lab[s] = id;
      while (st.length) { const q = st.pop(); cells.push(q); const i = q % n, j = (q - i) / n; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; const r = jj * n + ii; if (!lab[r] && D[r] >= CORE && !EXM[r] && own0(r)) { lab[r] = id; st.push(r); } } }
      let cx = 0, cz = 0;
      for (const q of cells) { cx += x0 + (q % n + 0.5) * G; cz += z0 + (Mfloor(q / n) + 0.5) * G; }
      cx /= cells.length; cz /= cells.length;
      if (cells.length < MINC) {
        rec.rej.small++;
        continue;
      }
      if (!dense(cx, cz, 100)) { rec.rej.few++; continue; }
      // 넓힘
      const wide = [...cells];
      for (const q of cells) yardOf[q] = id;
      for (let k = 0; k < wide.length; k++) { const q = wide[k], i = q % n, j = (q - i) / n; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; const r = jj * n + ii; if (!yardOf[r] && D[r] >= WIDE && !EXM[r] && own0(r)) { yardOf[r] = id; wide.push(r); } } }
      // 주축(속 칸 좌표 주성분)
      let sxx = 0, szz = 0, sxz = 0;
      for (const q of cells) { const dx = x0 + (q % n + 0.5) * G - cx, dz = z0 + (Mfloor(q / n) + 0.5) * G - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
      const th = 0.5 * Matan2(2 * sxz, sxx - szz), ux = Math.cos(th), uz = Math.sin(th), vx = -uz, vz = ux;
      rec.yards.push({ x: cx, z: cz, cells: cells.length });
      yield* layout(id, cx, cz, ux, uz, vx, vz, wide);
    }
    // 앞마당 속(plazas): 마당 칸 아니고 거리 FCD m 이상인 칸 덩어리 FCMIN칸 이상, 도심(100 m)
    if (plazas) {
      const lb = new Uint8Array(N);
      for (let s0 = 0; s0 < N; s0++) {
        if (lb[s0] || yardOf[s0] || D[s0] < FCD || EXM[s0] || !own0(s0)) continue;
        const st = [s0], cells = [];
        lb[s0] = 1;
        while (st.length) { const q = st.pop(); cells.push(q); const i = q % n, j = (q - i) / n; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; const r = jj * n + ii; if (!lb[r] && !yardOf[r] && D[r] >= FCD && !EXM[r] && own0(r)) { lb[r] = 1; st.push(r); } } }
        if (cells.length < FCMIN) continue;
        let cx = 0, cz = 0;
        for (const q of cells) { cx += x0 + (q % n + 0.5) * G; cz += z0 + (Mfloor(q / n) + 0.5) * G; }
        if (dense(cx / cells.length, cz / cells.length, 100)) fcs.push([cells]);
      }
    }
    // 앞마당 넓힘: 마당 칸(yardOf > 0) 아닌, 거리 WIDE m 이상 칸으로 FCMAX칸까지, yardOf = −번호
    fcs.forEach((f, k) => {
      const fid = -(k + 1), wide = f[0].filter(q => !yardOf[q]);
      for (const q of wide) yardOf[q] = fid;
      for (let m = 0; m < wide.length && wide.length < FCMAX; m++) { const q = wide[m], i = q % n, j = (q - i) / n; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; const r = jj * n + ii; if (!yardOf[r] && D[r] >= WIDE && !EXM[r] && own0(r)) { yardOf[r] = fid; wide.push(r); } } }
      f.unshift(fid); f[1] = wide;
    });
    const nY = out.length;
    function* layout(id, cx, cz, ux, uz, vx, vz, wide) {
      const W = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
      let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
      for (const q of wide) { const dx = x0 + (q % n + 0.5) * G - cx, dz = z0 + (Mfloor(q / n) + 0.5) * G - cz, u = dx * ux + dz * uz, v = dx * vx + dz * vz; umin = Mmin(umin, u); umax = Mmax(umax, u); vmin = Mmin(vmin, v); vmax = Mmax(vmax, v); }
      const inY = (x, z) => { const i = Mfloor((x - x0) / G), j = Mfloor((z - z0) / G); return i >= 0 && j >= 0 && i < n && j < n && yardOf[j * n + i] === id; };
      // 상자 로컬 z = u(yaw = atan2(ux, uz)), 로컬 x = −v: 크기 s = [v 쪽, 높이, u 쪽]
      const yaw = Matan2(ux, uz);
      const box = (u, v, y, s, col, o = {}) => { const [x, z] = W(u, v); out.push({ x, y, z, yaw: o.yaw ?? yaw, s, col, ...o }); };
      const tree = (u, v) => { const [x, z] = W(u, v); if (dAt(x, z) < 1.5 || !inY(x, z)) return false; const h = 6.5 + hash(x * 0.71, z * 1.13) * 2.5; out.push({ x, y: H(x, z), z, yaw: 0, s: [0, 0, 0], col: WOOD, tree: [0, h, hash(x, z) * 2 * PI] }); rec.trees++; return true; };
      const lampAt = [];
      for (let v0 = Mfloor((vmin - 0.5) / 16) * 16; v0 <= vmax; v0 += 16) {
        yield;
        for (const [ra, sv] of [[v0 + 2.5, -1], [v0 + 7.5, 1]]) {
          // 이 줄 칸 자리(u 2.5 m 간격) 되는지
          const ok = [];
          for (let u = Mfloor(umin / 2.5) * 2.5; u <= umax; u += 2.5) {
            const pts = [[u, ra], [u - 1.1, ra - 2.3], [u + 1.1, ra - 2.3], [u - 1.1, ra + 2.3], [u + 1.1, ra + 2.3]].map(([a, b]) => W(a + 1.25, b));
            ok.push([u, pts.every(([x, z]) => inY(x, z) && dAt(x, z) >= 1.2) && dAt(...pts[0]) >= 3.5]);
          }
          // 이어진 칸 3개 이상
          for (let a = 0; a < ok.length;) {
            if (!ok[a][1]) { a++; continue; }
            let b = a; while (b + 1 < ok.length && ok[b + 1][1]) b++;
            const cnt = b - a + 1;
            if (cnt >= 3) {
              const uA = ok[a][0], uB = ok[b][0] + 2.5;
              const gy = (u, v) => { const [x, z] = W(u, v); return H(x, z); };
              for (let k = 0; k <= cnt; k++) {
                const u = uA + k * 2.5, y = Mmax(gy(u, ra - 2.5), gy(u, ra + 2.5)) + 0.03;
                box(u, ra, y, [5, 0.02, 0.1], LINE); rec.lines++;
              }
              for (let k = 0; k < cnt; k++) {
                const u = uA + k * 2.5 + 1.25, [x, z] = W(u, ra);
                if (k % 9 === 8 && k < cnt - 1) {
                  // 나무 섬: 연석 고리(폭 0.15 m, 네 모서리 지반 최저 − 0.05 ~ 최고 + 0.12) + 안쪽 흙,풀(최고 + 0.05)
                  // [gpu-a shots-1213-w 부산 센텀 2] 예전 한 덩이 밝은 판(2.3 × 0.15 × 4.6 m, 가운데 지반 기준)은 주차장 가에서 바닥보다 뜬 판처럼 보였음
                  const gs = [[-1.15, -2.3], [1.15, -2.3], [-1.15, 2.3], [1.15, 2.3]].map(([a, b]) => gy(u + a, ra + b)), lo = Mmin(...gs) - 0.05, hi = Mmax(...gs) + 0.12;
                  for (const sg of [-1, 1]) { box(u + sg * 1.075, ra, (lo + hi) / 2, [4.6, hi - lo, 0.15], CURB); box(u, ra + sg * 2.225, (lo + hi) / 2, [0.15, hi - lo, 2.0], CURB); }
                  box(u, ra, (lo + hi - 0.07) / 2, [4.3, hi - 0.07 - lo, 2.0], SOIL);
                  tree(u, ra);
                  continue;
                }
                rec.stalls.push({ x, z, y: H(x, z) + 0.03, yaw: Matan2(vx * sv, vz * sv) });
              }
              // 줄 양끝 나무 + 의자(통로 쪽을 봄)
              for (const [ue, e] of [[uA - 1.6, -1], [uB + 1.6, 1]]) {
                if (!tree(ue, ra)) continue;
                const ub = ue + e * 1.3, vb = ra + sv * 1.2, [bx, bz] = W(ub, vb);
                if (dAt(bx, bz) < 1.2 || !inY(bx, bz)) continue;
                const g = H(bx, bz);
                const bb = (du, dv, y, s, col) => { const [x, z] = W(ub + du, vb + dv); out.push({ x, y: g + y, z, yaw: Matan2(ux, uz), s, col }); };
                bb(0, 0, 0.45, [0.4, 0.06, 1.6], WOOD);
                bb(0, sv * 0.2, 0.7, [0.05, 0.4, 1.6], WOOD);
                for (const du of [-0.6, 0.6]) bb(du, 0, 0.22, [0.36, 0.44, 0.06], IRON);
                rec.benches++;
              }
            }
            a = b + 1;
          }
        }
        // 통로 가운데 가로등
        const va = v0 + 13;
        for (let u = Mfloor(umin / 24) * 24 + 12; u <= umax; u += 24) {
          const [x, z] = W(u, va);
          if (!inY(x, z) || dAt(x, z) < 2) continue;
          lampAt.push([u, va]);
        }
      }
      for (const [u, v] of lampAt) {
        const [x, z] = W(u, v), g = H(x, z);
        box(u, v, g + 3.25, [0.16, 6.5, 0.16], POLE);
        box(u + 0.6, v, g + 6.45, [0.08, 0.08, 1.2], POLE);
        const [hx, hz] = W(u + 1.15, v);
        out.push({ x: hx, y: g + 6.37, z: hz, yaw, s: [0.42, 0.16, 0.28], col: HEAD, lh: 1 });
        rec.lamps++;
      }
    }
    // 3. 외딴 작은 건물(주차 관리실 추정)
    const area = P => { let a = 0; for (let i = 0, m = P.length >> 1; i < m; i++) { const k = (i + 1) % m; a += P[i * 2] * P[k * 2 + 1] - P[k * 2] * P[i * 2 + 1]; } return Mabs(a) / 2; };
    for (const b of own) {
      if (!isBldg(b) || !(b.pts?.length >= 6)) continue;
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      if (Mfloor(cx / C0) !== tx || Mfloor(cz / C0) !== tz || area(b.pts) > 30 || b.top - H(cx, cz) > 4.5) continue;
      // 공원 면(+3 m) 안 작은 건물은 화장실,정자(small-parks 몫), 관리실 아님
      if (parks.some(q => [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].some(([u, v]) => pip(cx + u, cz + v, q[4])))) continue;
      if ([[12, 0], [-12, 0], [0, 12], [0, -12], [8.5, 8.5], [-8.5, 8.5], [8.5, -8.5], [-8.5, -8.5]].some(([a, c]) => bAt(cx + a, cz + c).some(o => o !== b && isBldg(o) && pip(cx + a, cz + c, o.pts)))) continue;
      if (![...Array(8)].every((_, k) => { const a = k * PI / 4, x = cx + Math.cos(a) * 5, z = cz + Math.sin(a) * 5; return !inB(x, z) && !rd(x, z, 0, 9, 0, 1); })) continue;
      // 긴 변 방향
      const P = b.pts, m = P.length >> 1;
      let L = 0, hu = [1, 0];
      for (let i = 0; i < m; i++) { const k = (i + 1) % m, dx = P[k * 2] - P[i * 2], dz = P[k * 2 + 1] - P[i * 2 + 1], l = Mhypot(dx, dz); if (l > L) { L = l; hu = [dx / l, dz / l]; } }
      const [ux, uz] = hu, vx = -uz, vz = ux;
      let hw = 0;
      for (let i = 0; i < m; i++) hw = Mmax(hw, Mabs((P[i * 2] - cx) * vx + (P[i * 2 + 1] - cz) * vz));
      // 길 가까운 쪽
      let side = 0;
      for (let d = 4; d <= 40 && !side; d += 4) { const a = rd(cx + vx * d, cz + vz * d, 0, 9, 0, 1), c = rd(cx - vx * d, cz - vz * d, 0, 9, 0, 1); if (a !== c) side = a ? 1 : -1; }
      if (!side) side = hash(cx * 0.3, cz * 0.7) < 0.5 ? 1 : -1;
      const yaw = Matan2(ux, uz), W = (u, v) => [cx + ux * u + vx * v * side, cz + uz * u + vz * v * side];
      const part = (u, v, y, s, col, o = {}) => { const [x, z] = W(u, v); if (inB(x, z) || rd(x, z, 0.3, 9, 0, 1)) return false; out.push({ x, y: H(x, z) + y, z, yaw, s, col, ...o }); return true; };
      // 차단기: 기둥(u = −L/2) + 팔(+u 쪽 4.5 m, 0.5 m 줄무늬)
      const va = hw + 1.4, ua = -L / 2;
      if (part(ua, va, 0.5, [0.3, 1.0, 0.3], YEL)) for (let k = 0; k < 9; k++) part(ua + 0.25 + k * 0.5, va, 0.95, [0.1, 0.1, 0.5], k % 2 ? WHITE : RED);
      // 울타리: 반대쪽 1.0 m 뒤, 양쪽 4 m 더, 2 m 판 + 기둥
      const vf = -(hw + 1.0);
      for (let u = -L / 2 - 4; u < L / 2 + 4 - 1e-9; u += 2) { if (part(u + 1, vf, 0.6, [0.04, 1.2, 2], MESH)) part(u, vf, 0.62, [0.06, 1.24, 0.06], IRON); }
      rec.huts.push({ x: cx, z: cz });
    }
    // 4. 도심 녹지(gpu-a shots-1213-t 대구 5: 범어동 35.8585,128.6265 잔디,숲 덮개 땅에 나무만, 길,의자,가로등 없음, 밤엔 캄캄; small-parks 자료(OSM 공원 면) 밖)
    //   숲,잔디 칸(GR) 4방향 덩어리 300 ~ 5000칸(1200 m² ~ 2 ha, 큰 캠퍼스 잔디,강변 띠는 뺌), 이 청크 칸, 가운데 150 m 안 건물 4동 이상(도심), 뺄 칸(EXM: 아파트 마당,공원 면,역 등) 30 % 미만
    //   주축 u(칸 주성분)와 직각 v로 곧은 길(폭 2.2 m 옅은 돌, 6 m 조각, 윗면 = 조각 양끝,가운데 지반 최고 + 0.04), 덩어리 폭(v 쪽)이 30 m 이상일 때만 v 길도
    //   길 줄은 가운데에서 0, ±3, ±6 m 옮긴 것 중 숲 나무 줄기(trunks) 1.6 m 안 점이 가장 적은 것. 1 m 점마다 덩어리 칸이고 길(등급 ≤ 9) 1.2 m 밖이어야 이어짐, 12 m 이상 이어진 것만
    //   의자 14 m마다(길 옆 1.9 m, 좌우 번갈아, 길을 봄), 공원 가로등 22 m마다(옆 1.6 m, 기둥 0.12 × 6 m(머리 6.08 m: 마당 가로등과 같은 6 ~ 7 m 머리 높이), 머리 밤 발광 + 빛 웅덩이: 마당 가로등과 같은 층). 줄기 1.2 m 안이면 그 자리 없음
    {
      const TG = new Map(), tk = (x, z) => Mfloor(x / 4) * 65536 + Mfloor(z / 4);
      for (let k = 0; k + 1 < trunks.length; k += 2) { const q = tk(trunks[k], trunks[k + 1]); (TG.get(q) || TG.set(q, []).get(q)).push(trunks[k], trunks[k + 1]); }
      const trunkNear = (x, z, r) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const L = TG.get(tk(x + a * 4, z + b * 4)); if (L) for (let k = 0; k < L.length; k += 2) if (Mhypot(L[k] - x, L[k + 1] - z) < r) return true; } return false; };
      const gl = new Int32Array(N);
      let gn = 0;
      for (let s0 = 0; s0 < N; s0++) {
        if (!GR[s0] || gl[s0] || !own0(s0)) continue;
        const id = ++gn, st = [s0], cells = [];
        gl[s0] = id;
        while (st.length) { const q = st.pop(); cells.push(q); const i = q % n, j = (q - i) / n; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; const r = jj * n + ii; if (GR[r] === GR[s0] && !gl[r] && own0(r)) { gl[r] = id; st.push(r); } } }
        // 빈 땅(lot): 농경지 덮개(GR 2) 칸끼리만 이은 덩어리(숲,잔디 덩어리와 따로 이어 예전 녹지 모양 그대로). 도심 안 농경지 덮개는 송도 같은 신도시 빈 필지 잔디라 2 ha 넘어도 LOTMAX칸(8 ha)까지
        const lot = GR[s0] === 2;
        if (cells.length < 300 || cells.length > (lot ? LOTMAX : 5000)) { rec.rej.gSize++; continue; }
        if (cells.filter(q => EXM[q]).length > 0.3 * cells.length) { rec.rej.gEx++; continue; }
        let cx = 0, cz = 0;
        for (const q of cells) { cx += x0 + (q % n + 0.5) * G; cz += z0 + (Mfloor(q / n) + 0.5) * G; }
        cx /= cells.length; cz /= cells.length;
        if (!dense(cx, cz, 150)) { rec.rej.gFew++; continue; }
        yield;
        let sxx = 0, szz = 0, sxz = 0;
        for (const q of cells) { const dx = x0 + (q % n + 0.5) * G - cx, dz = z0 + (Mfloor(q / n) + 0.5) * G - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
        const th = 0.5 * Matan2(2 * sxz, sxx - szz), ux = Math.cos(th), uz = Math.sin(th);
        // 녹지 칸이고 그 점 덮개도 숲,잔디(칸 가운데 덮개와 점 덮개가 경계에서 다를 수 있음)
        const inG = (x, z) => { const i = Mfloor((x - x0) / G), j = Mfloor((z - z0) / G); if (!(i >= 0 && j >= 0 && i < n && j < n && gl[j * n + i] === id && !EXM[j * n + i])) return false; const c = cover ? cover(x, z) : 1; return c === 1 || c === 2 || lot && c === 11; };
        let vmin = Infinity, vmax = -Infinity;
        for (const q of cells) { const v = (x0 + (q % n + 0.5) * G - cx) * -uz + (z0 + (Mfloor(q / n) + 0.5) * G - cz) * ux; vmin = Mmin(vmin, v); vmax = Mmax(vmax, v); }
        rec.greens.push({ x: cx, z: cz, cells: cells.length, lot });
        // 빈 땅 울타리 후보: 덩어리 칸 4방향 이웃이 덩어리 밖 포장 땅(건물 아님, 덮개 0)이면 그 칸 변 안쪽(칸 가운데에서 0.7 m)에 2 m 철망(높이 1.2 m)
        //   송도,둔산 큰 블록 안은 길 자료가 없어 길 쪽 변만 고를 수 없음: 포장과 맞닿은 둘레 전부. 철망 바닥 점이 건물 안이거나 길 0.3 m 안이면 없음, 길 끝 3 m 안은 틈, 길 조각 옆 1.4 m 안도 없음(아래)
        const fc = [], ends = [], segs = [];
        if (lot) for (const q of cells) {
          const i = q % n, j = (q - i) / n, x = x0 + (i + 0.5) * G, z = z0 + (j + 0.5) * G;
          for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ii = i + a, jj = j + b;
            if (ii < 0 || jj < 0 || ii >= n || jj >= n || gl[jj * n + ii] === id || GR[jj * n + ii]) continue;
            const nx2 = x + a * G, nz2 = z + b * G;
            if (inB(nx2, nz2) || cover && cover(nx2, nz2) !== 0) continue;
            const fx = x + a * 0.7, fz = z + b * 0.7;
            if (inB(fx, fz) || rd(fx, fz, 0.3, 9, 0, 1)) continue;
            fc.push({ x: fx, y: H(fx, fz) + 0.6, z: fz, yaw: 0, s: a ? [0.05, 1.2, G] : [G, 1.2, 0.05], col: MESH });
          }
        }
        // 축(ax, az) 길, 직각(bx, bz)으로 옮김
        // [gpu-a shots-1213-y 동성로 4] 큰 녹지(parkLights, BIGG칸 이상: 35.8695,128.5980 1 ha 숲 광장에 길 둘, 가로등 두 줄뿐이라 가운데가 캄캄): 축마다 ±PAR m 나란한 길 더(옆 폭이 2 × PAR 이상일 때)
        let umin = Infinity, umax = -Infinity;
        for (const q of cells) { const u = (x0 + (q % n + 0.5) * G - cx) * ux + (z0 + (Mfloor(q / n) + 0.5) * G - cz) * uz; umin = Mmin(umin, u); umax = Mmax(umax, u); }
        const big = parkLights && cells.length >= BIGG;
        for (const [ax, az, wide, span] of [[ux, uz, true, vmax - vmin], [-uz, ux, vmax - vmin >= 30, umax - umin]]) for (const base of big && span >= 2 * PAR ? [0, PAR, -PAR] : [0]) {
          if (!wide) continue;
          const bx = -az, bz = ax;
          let best = null;
          for (const off of [0, 3, -3, 6, -6].map(o => o + base)) {
            const runs = [];
            let cur = null, hits = 0;
            for (let t = -400; t <= 400; t += 1) {
              const x = cx + ax * t + bx * off, z = cz + az * t + bz * off;
              const ok = inG(x, z) && !rd(x, z, 1.2, 9, 0, 1) && !inB(x, z);
              if (ok) { if (!cur) runs.push(cur = [t, t]); cur[1] = t; if (trunkNear(x, z, 1.6)) hits++; } else cur = null;
            }
            const keep = runs.filter(([a, b]) => b - a >= 12), len = keep.reduce((a, [p, q]) => a + q - p, 0);
            if (len && (!best || hits < best.hits || hits === best.hits && len > best.len)) best = { off, keep, hits, len };
          }
          if (!best) continue;
          const P = (t, o) => [cx + ax * t + bx * (best.off + o), cz + az * t + bz * (best.off + o)];
          const pyaw = Matan2(ax, az);
          for (const [a, b] of best.keep) {
            rec.paths++; rec.pathM += b - a; ends.push(P(a, 0), P(b, 0));
            for (let t = a; t < b - 1e-9; t += 6) {
              const e = Mmin(b, t + 6), [p0, q0] = P(t, 0), [p1, q1] = P(e, 0), [pm, qm] = P((t + e) / 2, 0);
              const top = Mmax(H(p0, q0), H(p1, q1), H(pm, qm)) + 0.04;
              out.push({ x: pm, y: top - 0.05, z: qm, yaw: pyaw, s: [2.2, 0.1, e - t], col: PATH });
              if (lot) segs.push([pm, qm, ax, az, (e - t) / 2]);
            }
            // 빈 땅: 길 양옆 3.2 m 나무 12 m마다(좌우 6 m 어긋남, 느티, 줄기 2 m,건물,길 1.5 m 밖)
            if (lot) for (const sd of [-1, 1]) for (let t = a + (sd > 0 ? 3 : 9); t <= b - 3; t += 12) {
              const [x, z] = P(t, sd * 3.2);
              if (!inG(x, z) || trunkNear(x, z, 2) || inB(x, z) || rd(x, z, 1.5, 9, 0, 1)) continue;
              out.push({ x, y: H(x, z), z, yaw: 0, s: [0, 0, 0], col: WOOD, tree: [0, 6.5 + hash(x * 0.71, z * 1.13) * 2.5, hash(x, z) * 2 * PI] });
              rec.gTrees++;
            }
            // 의자, 가로등
            let side = 1;
            for (let t = a + 7; t <= b - 4; t += 14, side = -side) {
              const [x, z] = P(t, side * 1.9);
              if (!inG(x, z) || trunkNear(x, z, 1.2) || inB(x, z)) continue;
              const g = H(x, z);
              const bb = (du, dv, y, sz, col) => { const [qx, qz] = P(t + du, side * (1.9 + dv)); out.push({ x: qx, y: g + y, z: qz, yaw: pyaw, s: sz, col }); };
              bb(0, 0, 0.45, [0.4, 0.06, 1.6], WOOD);
              bb(0, 0.2, 0.7, [0.05, 0.4, 1.6], WOOD);
              for (const du of [-0.6, 0.6]) bb(du, 0, 0.22, [0.36, 0.44, 0.06], IRON);
              rec.gBenches++;
            }
            side = -1;
            for (let t = a + 11; t <= b - 3; t += parkLights ? LSP : 22, side = -side) {
              const [x, z] = P(t, side * 1.6);
              if (!inG(x, z) || trunkNear(x, z, 1.2) || inB(x, z)) continue;
              const g = H(x, z);
              out.push({ x, y: g + 3, z, yaw: pyaw, s: [0.12, 6, 0.12], col: POLE });
              out.push({ x, y: g + 6.08, z, yaw: pyaw, s: [0.42, 0.16, 0.28], col: HEAD, lh: 1 });
              rec.gLamps++;
            }
          }
        }
        for (const f of fc) if (!ends.some(([x, z]) => Mhypot(f.x - x, f.z - z) < 3) && !segs.some(([x, z, a, b, h]) => { const dx = f.x - x, dz = f.z - z; return Mabs(dx * a + dz * b) < h + 0.3 && Mabs(dx * b - dz * a) < 1.4; })) { out.push(f); rec.fence++; }
      }
    }
    // 5. 돌 광장(plazas, gpu-a shots-1213-w 부산 센텀 1: 35.1685,129.1345 큰 유리동 앞 돌 광장 판(덮개 6)이 소품 없이 비고 밤엔 캄캄)
    //   덮개 6 칸(건물,길 아님) 4방향 덩어리 150 ~ 20000칸, 이 청크 칸, 도심(dense 150 m), 뺄 칸 30 % 미만. 주축 u,v 12 m 격자(가운데 기준) 점마다:
    //   (iu + iv) 짝수 = 돌 화분(1.8 × 1.8 m, 네 모서리 지반 최저 − 0.05 ~ 최고 + 0.45, 위 흙 1.5 m) + 느티(화분 위) + 의자(화분 v − 1.6 m, u 방향),
    //   홀수이고 iu 짝수 = 가로등(마당 가로등과 같은 6 m 기둥,머리,밤 웅덩이). 점 둘레 ±2.5 m 여덟 점이 광장 칸,덮개 6, 건물 밖, 길 2 m 밖, 숲 줄기 2.5 m 밖
    //   앞마당(센텀 1: 35.1690,129.1310 큰 백화점 동과 길 사이 30 ~ 40 m 쐐기 판): 마당 칸 아니고 막힘에서 FCD m 이상인 칸 덩어리가 FCMIN칸 이상이고 도심(100 m)이면 마당을 다 놓은 뒤 남은 거리 3 m 이상 칸으로 FCMAX칸까지 넓힌 곳, 그리고 마당 칸 가운데 마당 소품 6 m 밖 남은 칸(칸 줄이 안 들어간 쐐기)에 같은 격자(10 m, 덮개 0)
    // 6. 작은 잔디 조각 연석(plazas, 센텀 3: 포장 판 안 잔디 조각이 경계석 없이 번진 가장자리): 숲,잔디 칸(GR 1) 덩어리 10 ~ 299칸(녹지보다 작음), 도심, 뺄 칸 30 % 미만:
    //   칸 4방향 이웃이 포장(덮개 0, 건물 아님, 길 0.5 m 밖)이면 그쪽으로 덮개가 0이 되는 곳 바로 안쪽에 연석(0.12 × 0.15 m, 길이 2 m, 지반 − 0.05 ~ + 0.1)
    if (plazas) {
      const lab2 = new Int32Array(N);
      let pn = 0;
      const flood = (s0, m, v) => { const id = ++pn, st = [s0], cells = []; lab2[s0] = id; while (st.length) { const q = st.pop(); cells.push(q); const i = q % n, j = (q - i) / n; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue; const r = jj * n + ii; if (m[r] === v && !lab2[r] && own0(r)) { lab2[r] = id; st.push(r); } } } return [id, cells]; };
      const centre = cells => { let cx = 0, cz = 0; for (const q of cells) { cx += x0 + (q % n + 0.5) * G; cz += z0 + (Mfloor(q / n) + 0.5) * G; } return [cx / cells.length, cz / cells.length]; };
      const TGp = [];
      for (let k = 0; k + 1 < trunks.length; k += 2) TGp.push(trunks[k], trunks[k + 1]);
      const tNear = (x, z, r) => { for (let k = 0; k < TGp.length; k += 2) if (Mabs(TGp[k] - x) < r && Mabs(TGp[k + 1] - z) < r && Mhypot(TGp[k] - x, TGp[k + 1] - z) < r) return true; return false; };
      // 격자 배치: cells(덩어리 칸), inP(점이 그 덩어리), 간격 step m, 기록 kind
      function* plazaGrid(cells, cx, cz, inP, step, kind) {
        yield;
        let sxx = 0, szz = 0, sxz = 0, umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
        for (const q of cells) { const dx = x0 + (q % n + 0.5) * G - cx, dz = z0 + (Mfloor(q / n) + 0.5) * G - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
        const th = 0.5 * Matan2(2 * sxz, sxx - szz), ux = Math.cos(th), uz = Math.sin(th), vx = -uz, vz = ux, yaw = Matan2(ux, uz);
        for (const q of cells) { const dx = x0 + (q % n + 0.5) * G - cx, dz = z0 + (Mfloor(q / n) + 0.5) * G - cz, u = dx * ux + dz * uz, v = dx * vx + dz * vz; umin = Mmin(umin, u); umax = Mmax(umax, u); vmin = Mmin(vmin, v); vmax = Mmax(vmax, v); }
        const W = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
        const ok = (u, v) => { for (const [a, b] of [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5], [2.5, 2.5], [-2.5, 2.5], [2.5, -2.5], [-2.5, -2.5]]) { const [x, z] = W(u + a, v + b); if (!inP(x, z) || inB(x, z) || rd(x, z, 2, 9, 0, 1)) return false; } const [x, z] = W(u, v); return !tNear(x, z, 2.5); };
        kind.push({ x: cx, z: cz, cells: cells.length });
        for (let iu = Mceil(umin / step); iu * step <= umax; iu++) for (let iv = Mceil(vmin / step); iv * step <= vmax; iv++) {
          const u = iu * step, v = iv * step;
          if (!ok(u, v)) continue;
          const [x, z] = W(u, v);
          if ((iu + iv) % 2 === 0) {
            const gs = [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]].map(([a, b]) => { const [p, q] = W(u + a, v + b); return H(p, q); }), lo = Mmin(...gs) - 0.05, hi = Mmax(...gs) + 0.45;
            out.push({ x, y: (lo + hi) / 2, z, yaw, s: [1.8, hi - lo, 1.8], col: STONE });
            out.push({ x, y: hi + 0.01, z, yaw, s: [1.5, 0.02, 1.5], col: SOIL });
            out.push({ x, y: hi, z, yaw: 0, s: [0, 0, 0], col: WOOD, tree: [0, 6.5 + hash(x * 0.71, z * 1.13) * 2.5, hash(x, z) * 2 * PI] });
            rec.pTrees++;
            const [bx, bz] = W(u, v - 1.6), g = H(bx, bz);
            if (!inB(bx, bz)) {
              const bb = (dv, y, sz, col, du = 0) => { const [qx, qz] = W(u + du, v - 1.6 - dv); out.push({ x: qx, y: g + y, z: qz, yaw: Matan2(vx, vz), s: sz, col }); };
              bb(0, 0.45, [1.6, 0.06, 0.4], WOOD);
              bb(0.2, 0.7, [1.6, 0.4, 0.05], WOOD);
              for (const du of [-0.6, 0.6]) bb(0, 0.22, [0.06, 0.44, 0.36], IRON, du);
              rec.pBenches++;
            }
          } else if (iu % 2 === 0) {
            const g = H(x, z);
            out.push({ x, y: g + 3, z, yaw, s: [0.12, 6, 0.12], col: POLE });
            out.push({ x, y: g + 6.08, z, yaw, s: [0.42, 0.16, 0.28], col: HEAD, lh: 1 });
            rec.pLamps++;
          }
        }
      }
      for (let s0 = 0; s0 < N; s0++) {
        if (!PZ[s0] || lab2[s0] || !own0(s0)) continue;
        const [id, cells] = flood(s0, PZ, 1);
        if (cells.length < 150 || cells.length > 20000 || cells.filter(q => EXM[q]).length > 0.3 * cells.length) continue;
        const [cx, cz] = centre(cells);
        if (!dense(cx, cz, 150)) continue;
        yield* plazaGrid(cells, cx, cz, (x, z) => { const i = Mfloor((x - x0) / G), j = Mfloor((z - z0) / G); return i >= 0 && j >= 0 && i < n && j < n && lab2[j * n + i] === id && !EXM[j * n + i] && (!cover || cover(x, z) === 6); }, 12, rec.plazas);
      }
      // 앞마당: 마당,앞마당 칸(yardOf ≠ 0) 가운데 마당 소품(칸 선,나무,가로등 등) 6 m 밖 남은 칸 덩어리 FCMIN2칸 이상, 도심(100 m): 10 m 격자, 점이 그 덩어리 칸이고 덮개 0
      const used = new Uint8Array(N);
      for (let k = 0; k < nY; k++) { const it = out[k], i0 = Mfloor((it.x - x0) / G), j0 = Mfloor((it.z - z0) / G); for (let j = j0 - 3; j <= j0 + 3; j++) for (let i = i0 - 3; i <= i0 + 3; i++) if (i >= 0 && j >= 0 && i < n && j < n && Mhypot(x0 + (i + 0.5) * G - it.x, z0 + (j + 0.5) * G - it.z) < 6) used[j * n + i] = 1; }
      const LF = new Uint8Array(N);
      for (let q = 0; q < N; q++) LF[q] = yardOf[q] && !used[q] ? 1 : 0;
      for (let s0 = 0; s0 < N; s0++) {
        if (!LF[s0] || lab2[s0] || !own0(s0)) continue;
        const [id, cells] = flood(s0, LF, 1);
        if (cells.length < FCMIN2) continue;
        const [cx, cz] = centre(cells);
        if (!dense(cx, cz, 100)) continue;
        yield* plazaGrid(cells, cx, cz, (x, z) => { const i = Mfloor((x - x0) / G), j = Mfloor((z - z0) / G); return i >= 0 && j >= 0 && i < n && j < n && lab2[j * n + i] === id && (!cover || cover(x, z) === 0); }, 10, rec.forecourts);
      }
      for (let s0 = 0; s0 < N; s0++) {
        if (GR[s0] !== 1 || lab2[s0] || !own0(s0)) continue;
        const [, cells] = flood(s0, GR, 1);
        if (cells.length < 10 || cells.length >= 300 || cells.filter(q => EXM[q]).length > 0.3 * cells.length) continue;
        const [cx, cz] = centre(cells);
        if (!dense(cx, cz, 150)) continue;
        const L0 = lab2[s0], done = new Set();
        for (const q of cells) {
          const i = q % n, j = (q - i) / n, x = x0 + (i + 0.5) * G, z = z0 + (j + 0.5) * G;
          for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ii = i + a, jj = j + b;
            if (ii < 0 || jj < 0 || ii >= n || jj >= n || lab2[jj * n + ii] === L0) continue;
            const ox = x + a * G, oz = z + b * G;
            if (inB(ox, oz) || rd(ox, oz, 0.5, 9, 0, 1) || cover && cover(ox, oz) !== 0) continue;
            // 덮개 경계(10 m 덮개 칸이라 2 m 칸 변과 안 맞을 수 있음): 칸 가운데에서 바깥으로 0.25 m씩 덮개가 0이 되는 곳 바로 안쪽
            let t = 0.94;
            if (cover) { const k = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3].find(d => cover(x + a * d, z + b * d) === 0); if (k === undefined) continue; t = k - 0.125; }
            const fx = x + a * t, fz = z + b * t;
            if (inB(fx, fz) || rd(fx, fz, 0.2, 9, 0, 1) || done.has(Mround(fx * 4) + ',' + Mround(fz * 4))) continue;
            done.add(Mround(fx * 4) + ',' + Mround(fz * 4));
            const g = H(fx, fz);
            out.push({ x: fx, y: g + 0.025, z: fz, yaw: 0, s: a ? [0.12, 0.15, G] : [G, 0.15, 0.12], col: CURB });
            rec.curbs++;
          }
        }
        rec.patches++;
      }
    }
    placeSteps.last = rec;
    return out;
  }
  const MAX = 16000, LMAX = 800, LED = [1, 0.82, 0.64], GLOW = 9, PX = 9, PZ = 9, LIFT = 0.29;
  const RING = Array.from({ length: 8 }, (_, i) => [Math.cos(i * PI / 4), Math.sin(i * PI / 4)]);
  // 웅덩이 자리 또는 null(promenades.js poolAt 그대로, 크기만 주차장 등 9 × 9 m)
  const poolAt = (H, it) => {
    const g = H(it.x, it.z), c = Math.cos(it.yaw), s = Math.sin(it.yaw);
    for (const k of [1, 0.8, 0.6, 0.45]) if (RING.every(([u, v]) => { const lx = u * PX * k, lz = v * PZ * k; return Mabs(H(it.x + lx * c + lz * s, it.z - lx * s + lz * c) - g) <= 0.35; })) return { x: it.x, y: g + LIFT, z: it.z, yaw: it.yaw, k };
    return null;
  };
  // 뺄 둘레 자료 셋 → [[x, z, 반경]]
  // 작은 공원 자료(small-parks-data.js SMALL_PARKS) → [[x0, z0, x1, z1, 고리]]
  const parksOf = data => (data || []).map(([x, z, , , , G = []]) => { const r = []; for (let i = 0; i + 1 < G.length; i += 2) r.push(x + G[i] / 10, z + G[i + 1] / 10); let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity; for (let i = 0; i < r.length; i += 2) { a0 = Mmin(a0, r[i]); a1 = Mmax(a1, r[i]); b0 = Mmin(b0, r[i + 1]); b1 = Mmax(b1, r[i + 1]); } return [a0, b0, a1, b1, r]; }).filter(q => q[4].length >= 6);
  const exOf = ([ktx, lots, rest]) => [...(ktx?.s || []).map(q => [q[1], q[2], 300]), ...(lots?.sites || []).map(q => [q[2], q[3], 300]), ...(rest?.sites || []).map(q => [q.o[0], q.o[1], 250])];
  const create = o => {
    const { scene } = o, H = o.heightAt, st = o.streamer, mk = AL.circlesOf(o);
    let ex = o.blockYardsEx || null, parks = o.blockYardsParks || null;
    if (!parks) import('./small-parks-data.js').then(m => { parks = parksOf(m.SMALL_PARKS); }).catch(() => { parks = []; });
    if (!ex) {
      const get = u => fetch(new URL(u, import.meta.url)).then(r => (r.ok ? r.json() : null)).catch(() => null);
      Promise.all([get('../props-ext/ktx-stations.json'), get('../data/lot-gates.json'), get('./rest-areas.json')]).then(a => { ex = exOf(a); });
    }
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), QP = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), RX = new THREE.Vector3(1, 0, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    let freeT = [];
    // 나무(small-parks.js plant 그대로: 느티 한 묶음)
    const plant = placed => {
      for (const f of freeT) f(); freeT = [];
      const T = placed.filter(it => it.tree);
      if (!st?.addTrees || !T.length) return;
      const m = new Float32Array(T.length * 16);
      let a0 = Infinity, a1 = -Infinity, y0 = Infinity, y1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      T.forEach((it, i) => { M4.compose(V.set(it.x, it.y, it.z), Q.setFromAxisAngle(UP, it.tree[2]), S.set(it.tree[1], it.tree[1], it.tree[1])).toArray(m, i * 16); a0 = Mmin(a0, it.x); a1 = Mmax(a1, it.x); b0 = Mmin(b0, it.z); b1 = Mmax(b1, it.z); y0 = Mmin(y0, it.y); y1 = Mmax(y1, it.y + it.tree[1]); });
      freeT.push(st.addTrees('zelk', m, [(a0 + a1) / 2, (y0 + y1) / 2, (b0 + b1) / 2, Mhypot(a1 - a0, y1 - y0, b1 - b0) / 2 + 5]));
    };
    // 밤 층(promenades.js nightLayer 그대로)
    const hm = new THREE.MeshLambertMaterial({ color: new THREE.Color(...HEAD), emissive: new THREE.Color(...LED), emissiveIntensity: 0 });
    const hg = new THREE.BoxGeometry(0.42, 0.16, 0.28);
    const heads = new THREE.InstancedMesh(hg, hm, LMAX);
    heads.name = 'block-yard-lamp-heads'; heads.count = 0; heads.visible = false; heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(heads);
    const pg = new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2);
    pg.deleteAttribute('uv'); pg.deleteAttribute('normal');
    let pools = null, src = null, lit = [], dirty = false;
    const glow = () => src?.material?.uniforms?.uGlow?.value || 0;
    const fill = () => {
      heads.count = 0;
      for (const it of lit) { if (heads.count >= LMAX) break; heads.setMatrixAt(heads.count++, M4.compose(V.set(it.x, it.y, it.z), Q.setFromAxisAngle(UP, it.yaw), S.set(1, 1, 1))); }
      heads.instanceMatrix.needsUpdate = true; heads.computeBoundingSphere();
      if (pools) {
        pools.count = 0;
        for (const it of lit) { const p = pools.count < LMAX && H && poolAt(H, it); if (p) pools.setMatrixAt(pools.count++, M4.compose(V.set(p.x, p.y, p.z), Q.setFromAxisAngle(UP, p.yaw), S.set(PX * p.k, 1, PZ * p.k))); }
        pools.instanceMatrix.needsUpdate = true; pools.computeBoundingSphere();
      }
      dirty = false;
    };
    const inner = createStreetProps({
      ...o, geometry: mergeParts([[new THREE.BoxGeometry(1, 1, 1), [1, 1, 1]]]), maxCount: MAX, radius: [420, 260], move: 60, target: 'coll', col: true,
      // 칸 자리를 scene.userData.aptStalls(키 = 청크 + '#yards')에, 3 km 밖 '#yards' 기록은 지움
      compute: function* (ctx) {
        if (!isKr(o, ctx)) return [];
        while (!ex || !parks) yield;
        // 숲 나무 줄기 자리: streamer 나무 풀 중 줄기 재질(mats.trunk) 인스턴스의 위치(청크 + 40 m)
        const trunks = [], tm = st?.mats?.trunk, X0 = ctx.tx * 500 - 40, Z0 = ctx.tz * 500 - 40;
        if (tm) for (const c of st.root?.children || []) {
          if (!c.isInstancedMesh || c.material !== tm) continue;
          const A = c.instanceMatrix.array;
          for (let i = 0; i < c.count; i++) { const x = A[i * 16 + 12], z = A[i * 16 + 14]; if (x >= X0 && x < X0 + 580 && z >= Z0 && z < Z0 + 580) trunks.push(x, z); }
        }
        const out = yield* placeSteps({ ...ctx, cover: o.coverAt, ex, parks, mk, trunks, lots: true, plazas: true, parkLights: true }), ud = scene?.userData;
        if (ud) {
          const A = ud.aptStalls ||= new Map();
          for (const q of A.keys()) { if (!q.endsWith('#yards')) continue; const [a, b] = q.slice(0, -6).split(',').map(Number); if (Mhypot(a - ctx.tx, b - ctx.tz) * 500 > 3000) A.delete(q); }
          A.set(ctx.tx + ',' + ctx.tz + '#yards', placeSteps.last.stalls); ud.aptStallsV = (ud.aptStallsV | 0) + 1;
        }
        return out;
      },
      write: (it, i, m) => { Q.setFromAxisAngle(UP, it.yaw); if (it.p) Q.multiply(QP.setFromAxisAngle(RX, it.p)); m.setMatrixAt(i, M4.compose(V.set(it.x, it.y, it.z), Q, S.set(...it.s))); m.setColorAt(i, C.setRGB(...it.col)); },
      onRebuild: placed => { plant(placed); lit = placed.filter(it => it.lh); dirty = true; },
      onDispose: () => { for (const f of freeT) f(); freeT = []; },
    });
    inner.mesh.name = 'block-yards';
    return {
      get items() { return inner.items; }, get busy() { return inner.busy; }, mesh: inner.mesh, heads, get pools() { return pools; }, get trees() { return freeT.length; },
      update(t, p) {
        inner.update(t, p);
        if (!src) {
          src = scene.getObjectByName?.('streetlight-pools') || null;
          if (src?.material) { pools = new THREE.InstancedMesh(pg, src.material, LMAX); pools.name = 'block-yard-light-pools'; pools.count = 0; pools.visible = false; pools.renderOrder = src.renderOrder; pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(pools); dirty = true; }
        }
        const gl = glow();
        if (dirty && gl > 0.01) fill();
        hm.emissiveIntensity = GLOW * gl;
        heads.visible = heads.count > 0 && gl > 0.01;
        if (pools) pools.visible = pools.count > 0 && gl > 0.01;
      },
      dispose() { inner.dispose(); scene.remove(heads); hg.dispose(); hm.dispose(); if (pools) { scene.remove(pools); pools.dispose?.(); } pg.dispose(); },
    };
  };
  // lotCircles: apt-lots 구역 원 [[x, z, r]](예전 ex 형식, 검사용; 런타임은 원 전체 대신 mk로 apt-lots 실제 소품만 뺌)
  return { placeSteps, place: o => run(placeSteps(o)), exOf, parksOf, lotCircles: o => AL.circlesOf(o).map(c => [c.x, c.z, c.r]), create };
}
