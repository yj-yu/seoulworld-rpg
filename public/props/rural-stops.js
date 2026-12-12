// 지방 마을 버스정류장: 외딴 정류장(public/props-ext/korea-stops.js가 scene.userData.xs에 v = 1로 표시, 400 m 안 정류장이 맞은편 짝뿐)에
//   서울식 유리 쉘터,BIS 대신 작은 마을 쉘터(콘크리트 바닥, 기둥 4, 기운 색 강판 지붕, 반쯤 막힌 뒷벽,옆벽, 나무 의자) + 파란 정류장 표지 기둥.
//   절차적 추정(실측 아님: 실제 쉘터 모양,색 자료 없음, 한국 시골 정류장에 흔한 꼴을 본뜸). 글자,로고 없음
// 번들 밖 모듈(public/props, totalJS 밖): src/street-props-bundle.js가 처음 쓸 때 URL로 받아 make(L).create(o)
// 자리: 정류장 x,z = 쉘터 가운데(korea-stops 빌드 때 차도 밖, 정류장 쪽으로 정한 자리, 서울식 쉘터와 같은 자리), 로컬 x = 길 방향(tx,tz), 로컬 +z = 정류장 쪽(−tz, tx) = 뒷벽 쪽
//   yaw = atan2(−tz, tx)(src/props/bus-stops.js와 같음). 바닥 y = 네 모서리,가운데 지반 최고 + 0.15(바닥판은 최저 지반 − 0.1까지)
//   표지 기둥: 길 방향 −2.3m, 길 쪽 −0.9m(쉘터 앞 길가), 2.6m 기둥 + 0.6 × 0.45m 파란 판(흰 띠, 길 따라 오는 차를 봄)
//   지붕 색 = 정류장 좌표 해시로 파랑,초록,적갈,주황 중 하나
// 반경 420m(저사양 280m) 안, 110m 움직이거나 xsV, xsKV가 바뀌면 다시 놓음. 대도시 정류장 중 서울식 쉘터가 안 맞은 곳(scene.userData.xsK)도 같은 작은 쉘터(k 2 = 표지 기둥만). 메시 1개(DC +1, Lambert + instanceColor), 충돌체 없음
export function make(L) {
  const { THREE, mergeParts, warm, pip, isBldg } = L;
  const { atan2: Matan2, hypot: Mhypot, max: Mmax, min: Mmin, abs: Mabs, round: Mround } = Math;
  const lin = c => c.map(v => v ** 2.2);
  const CONC = lin([0.66, 0.65, 0.62]), POST = lin([0.85, 0.85, 0.83]), WOOD = lin([0.55, 0.38, 0.22]), BLUE = lin([0.1, 0.3, 0.7]), WHITE = lin([0.95, 0.95, 0.95]), STEEL = lin([0.6, 0.6, 0.62]);
  const ROOF = [[0.2, 0.42, 0.7], [0.3, 0.55, 0.32], [0.55, 0.25, 0.2], [0.85, 0.5, 0.2]].map(lin);
  const PANEL = ROOF.map(c => c.map(v => Mmin(1, v * 0.6 + 0.35)));
  // 반환 [{ x, y(가운데), z, yaw, p(로컬 x축 기울기), s, col }]. s.k === 2 = 표지 기둥만(src/props/bus-stops.js가 서울식 쉘터도 작은 쉘터도 안 맞는다고 본 대도시 정류장)
  function placeStop(s, H) {
    const tl = Mhypot(s.tx, s.tz) || 1, ux = s.tx / tl, uz = s.tz / tl, nx = -uz, nz = ux, yaw = Matan2(-uz, ux), out = [];
    const W = (a, d) => [s.x + ux * a + nx * d, s.z + uz * a + nz * d];
    if (s.k === 3) {
      // 벽붙이 얕은 쉘터(fitSlim 자리 s.cx, s.cz, 깊이 1 m): 바닥판, 뒤 기둥 2, 앞으로 내민 기운 지붕, 뒷벽, 의자. 표지 기둥은 원래 자리(k 2와 같음)
      const tw = (a, d) => [s.cx + ux * a + nx * d, s.cz + uz * a + nz * d];
      let lo = Infinity, hi = -Infinity;
      for (const [a, d] of SLIM_FP) { const y = H(...tw(a, d)); lo = Mmin(lo, y); hi = Mmax(hi, y); }
      const y0 = hi + 0.12, k = Mabs(Mround(s.x * 0.73 + s.z * 1.37)) % 4;
      const sb = (a, d, y, sz, col, p = 0) => { const [x, z] = tw(a, d); out.push({ x, y: y0 + y, z, yaw, p, s: sz, col }); };
      sb(0, 0, -(y0 - lo + 0.1) / 2, [SLIM_L, y0 - lo + 0.1, SLIM_D], CONC);
      for (const a of [-1.45, 1.45]) sb(a, 0.38, 1.15, [0.1, 2.3, 0.1], POST);
      sb(0, 0.05, 2.3 + 0.03, [SLIM_L + 0.1, 0.06, 1.2], ROOF[k], 0.1);
      sb(0, 0.42, 0.15 + 0.6, [2.8, 1.2, 0.04], PANEL[k]);
      sb(0, 0.18, 0.45, [2.2, 0.05, 0.34], WOOD);
      for (const a of [-0.9, 0.9]) sb(a, 0.18, 0.22, [0.06, 0.44, 0.3], STEEL);
    }
    if (s.k === 2 || s.k === 3) {
      const [px, pz] = W(-2.3, -0.9), g = H(px, pz), pb = (y, sz, col) => out.push({ x: px, y: g + y, z: pz, yaw, p: 0, s: sz, col });
      pb(1.3, [0.08, 2.6, 0.08], STEEL); pb(2.35, [0.03, 0.45, 0.6], BLUE); pb(2.35, [0.035, 0.08, 0.5], WHITE);
      return out;
    }
    let lo = Infinity, hi = -Infinity;
    for (const [a, d] of [[0, 0], [-1.9, -1], [1.9, -1], [-1.9, 1], [1.9, 1]]) { const y = H(...W(a, d)); lo = Mmin(lo, y); hi = Mmax(hi, y); }
    const y0 = hi + 0.15, k = Mabs(Mround(s.x * 0.73 + s.z * 1.37)) % 4;
    const box = (a, d, y, sz, col, p = 0, base = y0) => { const [x, z] = W(a, d); out.push({ x, y: base + y, z, yaw, p, s: sz, col }); };
    // 바닥판(최저 지반 − 0.1 ~ y0)
    box(0, 0, -(y0 - lo + 0.1) / 2, [3.8, y0 - lo + 0.1, 2], CONC);
    for (const a of [-1.6, 1.6]) for (const d of [-0.75, 0.75]) box(a, d, 1.15, [0.1, 2.3, 0.1], POST);
    // 지붕: 앞(길 쪽) 2.42m, 뒤 2.18m로 기울어짐(물매 0.11 rad), 0.06m 강판
    box(0, 0, 2.3 + 0.03, [3.9, 0.06, 2.25], ROOF[k], 0.11);
    box(0, 0.75, 0.15 + 0.6, [3.2, 1.2, 0.04], PANEL[k]);
    for (const a of [-1.6, 1.6]) box(a, 0.35, 0.15 + 0.6, [0.04, 1.2, 0.8], PANEL[k]);
    box(0, 0.5, 0.45, [2.6, 0.05, 0.38], WOOD);
    for (const a of [-1.1, 1.1]) box(a, 0.5, 0.22, [0.06, 0.44, 0.34], STEEL);
    // 표지 기둥(쉘터 앞 길가, 지반 높이는 그 자리)
    const [px, pz] = W(-2.3, -0.9), g = H(px, pz);
    box(-2.3, -0.9, 1.3, [0.08, 2.6, 0.08], STEEL, 0, g);
    box(-2.3, -0.9, 2.35, [0.03, 0.45, 0.6], BLUE, 0, g);
    box(-2.3, -0.9, 2.35, [0.035, 0.08, 0.5], WHITE, 0, g);
    return out;
  }
  // 얕은 쉘터(k 3): 서울식 쉘터도 작은 쉘터(깊이 2.3 m)도 안 맞아 표지 기둥만이던 대도시 정류장(광주,대전 700 m 안 약 13 %)은
  //   인도가 2 ~ 3.5 m(차도 끝 ~ 건물 벽)라서, 길이 3.4 m, 깊이 1 m 쉘터를 길 쪽 1.4 m ~ 벽 쪽 1.6 m 안으로,
  //   길 따라 0 ~ ±4.5 m 밀어 발자국(SLIM_FP)이 차도(등급 ≤ 5, 반폭 + 0.2 m),건물,물(coverAt 3) 밖이고 표지 기둥과 0.3 m 떨어진 첫 자리에 세움. 못 찾으면 그대로 기둥만
  const SLIM_L = 3.4, SLIM_D = 1, SLIM_FP = [];
  for (const a of [-1.7, -0.85, 0, 0.85, 1.7]) for (const d of [-0.5, 0, 0.5]) SLIM_FP.push([a, d]);
  const SLIM_TRY = [];
  // 깊이 쪽은 0.2 m 간격(길 쪽 1.4 m ~ 벽 쪽 1.6 m, 가까운 순서): 대구 도심처럼 건물 앞 띠가 1 m 남짓인 곳(0.4 m 간격이면 건너뜀)
  const SLIM_DV = [];
  for (let k = -7; k <= 8; k++) SLIM_DV.push(Math.round(k * 2) / 10);
  SLIM_DV.sort((a, b) => Mabs(a) - Mabs(b) || a - b);
  for (const ds of [0, -1.5, 1.5, -3, 3, -4.5, 4.5]) for (const dv of SLIM_DV) SLIM_TRY.push([ds, dv]);
  // bad(x, z): 차도,건물,물이면 true. 반환 { cx, cz } | null
  function fitSlim(s, bad) {
    const tl = Mhypot(s.tx, s.tz) || 1, ux = s.tx / tl, uz = s.tz / tl, nx = -uz, nz = ux;
    for (const [ds, dv] of SLIM_TRY) {
      const cx = s.x + ux * ds + nx * dv, cz = s.z + uz * ds + nz * dv;
      // 표지 기둥(원래 자리 기준 길 방향 −2.3, 길 쪽 −0.9)이 쉘터 틀 + 0.3 m 안이면 안 됨
      const pu = -2.3 - ds, pv = -0.9 - dv;
      if (Mabs(pu) < SLIM_L / 2 + 0.3 && Mabs(pv) < SLIM_D / 2 + 0.3) continue;
      if (SLIM_FP.every(([a, d]) => !bad(cx + ux * a + nx * d, cz + uz * a + nz * d))) return { cx, cz };
    }
    return null;
  }
  const MAX = 2400;
  const create = o => {
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), QP = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), RX = new THREE.Vector3(1, 0, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    const mesh = new THREE.InstancedMesh(mergeParts([[new THREE.BoxGeometry(1, 1, 1), [1, 1, 1]]]), new THREE.MeshLambertMaterial({ vertexColors: true }), MAX);
    mesh.name = 'rural-stops';
    mesh.count = 0; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.setColorAt(0, C.set(1, 1, 1)); o.scene.add(mesh); warm(mesh);
    let items = [], bx = Infinity, bz = 0, ver = -1, rad = 0, stops = [];
    // k 2 정류장 → 얕은 쉘터 자리(정류장 객체마다 한 번, 지형,청크가 아직이면 다음에 다시)
    const slim = new WeakMap();
    const slimOf = s => {
      if (slim.has(s)) return slim.get(s);
      const st = o.streamer, coll = o.coll;
      if (!st?.roadSegsAround || !coll?.byChunk || !st.hasTerrainAt?.(s.x, s.z) || !coll.byChunk.get(Math.floor(s.x / 500) + ',' + Math.floor(s.z / 500))) return null;
      const segs = st.roadSegsAround(s.x, s.z, 30, 5), blds = [];
      const keys = new Set();
      for (const dx of [-8, 8]) for (const dz of [-8, 8]) keys.add(Math.floor((s.x + dx) / 500) + ',' + Math.floor((s.z + dz) / 500));
      for (const k of keys) for (const b of coll.byChunk.get(k) || []) if (!b.bx && !b.tank && !b.ledge && b.x1 > s.x - 9 && b.x0 < s.x + 9 && b.z1 > s.z - 9 && b.z0 < s.z + 9) blds.push(...(coll.quads ? coll.quads(b) : [b]));
      const sd = (x, z, g) => { const dx = g.bx - g.ax, dz = g.bz - g.az, t = Mmax(0, Mmin(1, ((x - g.ax) * dx + (z - g.az) * dz) / (dx * dx + dz * dz || 1))); return Mhypot(x - g.ax - t * dx, z - g.az - t * dz); };
      const bad = (x, z) => segs.some(g => sd(x, z, g) < g.w / 2 + 0.2) || o.coverAt?.(x, z) === 3 || blds.some(b => isBldg(b) && pip(x, z, b.pts));
      const r = fitSlim(s, bad);
      slim.set(s, r);
      return r;
    };
    const rebuild = (x, z, r) => {
      const H = o.heightAt, xs = o.scene.userData.xs || [];
      items = []; stops = [];
      // 마을 정류장(v) + 대도시에서 서울식 쉘터가 안 맞은 정류장(scene.userData.xsK, src/props/bus-stops.js fitFixedStops: k 1 작은 쉘터, 2 표지 기둥만)
      for (const s0 of [...xs.filter(q => q.v), ...(o.scene.userData.xsK || [])]) if ((s0.x - x) ** 2 + (s0.z - z) ** 2 < r * r) { const f = s0.k === 2 ? slimOf(s0) : null, s = f ? { ...s0, k: 3, ...f } : s0, it = placeStop(s, H); if (items.length + it.length > MAX) break; items.push(...it); stops.push(s); }
      items.forEach((it, i) => {
        Q.setFromAxisAngle(UP, it.yaw); if (it.p) Q.multiply(QP.setFromAxisAngle(RX, it.p));
        mesh.setMatrixAt(i, M4.compose(V.set(it.x, it.y, it.z), Q, S.set(...it.s)));
        mesh.setColorAt(i, C.setRGB(...it.col));
      });
      mesh.count = items.length; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
      if (items.length) mesh.computeBoundingSphere();
      mesh.visible = items.length > 0;
      bx = x; bz = z;
    };
    return {
      mesh, placeStop,
      get items() { return items; }, get stops() { return stops; }, busy: false,
      update(dt, p) {
        if (!p) return;
        const r = o.isLowSpec?.() ? 280 : 420, v = (o.scene.userData.xsV | 0) + ',' + (o.scene.userData.xsKV | 0);
        if (v !== ver || r !== rad || !(Mhypot(p.x - bx, p.z - bz) < 110)) { ver = v; rad = r; rebuild(p.x, p.z, r); }
      },
      dispose() { o.scene.remove(mesh); mesh.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); items = []; },
    };
  };
  return { placeStop, fitSlim, create };
}
