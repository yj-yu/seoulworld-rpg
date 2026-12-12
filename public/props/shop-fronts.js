import { clockHour, closesAt, shopKey, isOpen } from './shop-hours.js';
// 상가 1층 앞: 셔터(밤에 닫힌 가게), 유리 출입문, 낮 진열대, 밤 플라스틱 탁자,의자(식당,편의점 앞), 배달 오토바이. 절차적 추정(실측 아님: 업종,영업시간,설비 데이터 없음)
// 번들 밖 모듈(public/props, totalJS 밖): src/street-props-bundle.js가 처음 쓸 때 URL로 받아 make(L).create(o), 노드 검사는 src/shop-fronts.js가 같은 L로 묶음
// 대상: 워커 상가 띠 면(projecting-signs facesFromShop: 띠 윗끝 st, 바깥 법선), 띠 칸 = 워커 띠 무늬,projecting-signs 차양과 같은 칸 폭 w = L / round(L / 4.5) 한 칸 = 가게 하나
// 가게 종류(칸 가운데 해시): 35% 식당, 12% 편의점,24시간, 53% 소매. 밤 = 상가 재질 발광(environment shopGlow: 낮 0.04, 노을 0.52, 밤 1.15) > 0.8
//   셔터 함(띠 윗끝 −1.8~−1.5m, 차양 밑, 칸 폭 −0.4m)과 유리문(0.95 × 2.1m, 칸 한쪽, 칸 폭 2.6m 이상)은 늘. 밤엔 소매 80%가 셔터를 내림(지면 ~ 함 밑; 게임 시계가 있으면 가게마다 닫는 시각부터, public/props/shop-hours.js)
//   낮: 소매 30% 앞 진열대(3단, 1.4 × 0.9m), 밤: 식당 45%,편의점 70% 앞 탁자 1~2벌(탁자 + 의자 4, 벽 앞 0.55~2.45m), 식당 40% 앞 배달 오토바이 1~2대(벽과 나란히, 벽 앞 0.75m)
// 지방 청크(kr = manifest에 없는 청크, 원도심 이른 마감,공실 추정): 소매 밤 셔터 95%, 식당 40%도 밤에 셔터(탁자 없음), 편의점 아닌 가게 15%는 빈 가게
//   (낮,밤 모두 셔터, 바랜 색 instanceColor, 진열대,탁자,오토바이 없음). 서울 청크는 그대로
// 생략: 셔터,문은 띠 밑(지면 ~ st − 1.8)이 1.8~3.2m가 아닐 때(경사,높은 띠), 바닥 소품은 바닥 점(네 모서리,가운데 + 바깥 여유 0.3m)이 길(c ≤ 9, 다리 제외) 위,
//   건물 안, 경사(바닥 차 > 0.25m, 공용 groundIndex), sidewalk-boards 입간판 1.2m 안. 그릴 때 facade 소품 충돌 영역(coll.propObstacles: 편의점 정면,캐노피 등) 0.5m 안이면 숨김
// 메시 4개(낮 DC 3, 밤 4): 0 셔터 함 / 문(거울), 1 셔터(밤) / 진열대(낮, 거울), 2 탁자 세트(밤만), 3 오토바이. 거울 = 인스턴스 z 크기 −1(wall-units 방범창 방식)
// 충돌체 없음(보행 통과). 색은 instanceColor(셔터 함,문 1, 플라스틱 세트,오토바이 색)
export function make({ THREE, createStreetProps, pip, hash, run, mergeParts, warm, isBldg, groundIndex, facesFromShop, placeBoardsSteps, lin }) {
  const { max: Mmax, min: Mmin, round: Mround, hypot: Mhypot, atan2: Matan2 } = Math;
  const PLASTIC = [[0.75, 0.12, 0.1], [0.12, 0.3, 0.7], [0.15, 0.5, 0.25], [0.92, 0.92, 0.9]].map(lin), BIKE = [[0.7, 0.1, 0.08], [0.9, 0.9, 0.88], [0.1, 0.1, 0.12], [0.15, 0.3, 0.6]].map(lin), ONE = [1, 1, 1], DULL = lin([0.86, 0.8, 0.74]);

  // 반환 [{ t: 메시, ph: 0 늘 / 1 밤 / 2 낮, x, y, z, yaw, s, col, r }], 로컬 +Z = 벽 바깥, +X = 면 방향
  function* placeSteps(ctx) {
    const { shop, rd, bAt, H, ter, rm, tx, tz, kr } = ctx, faces = facesFromShop(shop), out = [];
    const boards = (yield* placeBoardsSteps({ ...ctx, faces })).map(b => [b.x, b.z]);
    const G = yield* groundIndex(rm, H, tx, tz);
    const onRoad = (x, z) => rd(x, z, 0.3, 9, 0, 1), inB = (x, z) => bAt(x, z).some(b => isBldg(b) && pip(x, z, b.pts));
    const occ = []; // 놓인 바닥 소품 원 [x, z, r](칸,면 사이 겹침 방지)
    let k = 0;
    for (const f of faces) {
      if (++k % 8 === 0) yield;
      const L = Mhypot(f.bx - f.ax, f.bz - f.az), ux = (f.bx - f.ax) / L, uz = (f.bz - f.az) / L, nx = f.nx, nz = f.nz, yaw = Matan2(nx, nz);
      if (L < 2.4 || !ter(f.ax, f.az)) continue;
      const sb = Mmax(1, Mround(L / 4.5)), w = L / sb;
      // 로컬 (a: 면 방향, d: 벽 앞) → 세계
      const P = (t, a, d) => [f.ax + ux * (t + a) + nx * d, f.az + uz * (t + a) + nz * d];
      // 바닥 판정: 사각형(a0~a1, d0~d1) 네 모서리,가운데가 길,건물 밖이고 바깥 여유(d1 + 0.3) 점도 길 밖, 입간판 1.2m 밖 → 바닥 높이(경사면 NaN)
      const free = (t, a0, a1, d0, d1) => {
        const Q = [[a0, d0], [a1, d0], [a1, d1], [a0, d1], [(a0 + a1) / 2, (d0 + d1) / 2]].map(([a, d]) => P(t, a, d));
        if (Q.some(([x, z]) => onRoad(x, z) || inB(x, z)) || [a0, a1].some(a => onRoad(...P(t, a, d1 + 0.3))) || Q.some(([x, z]) => boards.some(([bx, bz]) => Mhypot(bx - x, bz - z) < 1.2))) return NaN;
        return G(Q);
      };
      for (let j = 0; j < sb; j++) {
        const t = (j + 0.5) * w, [cx, cz] = P(t, 0, 0.2), h = i => hash(cx * (0.71 + i * 0.13) + i, cz * (0.53 + i * 0.07) - i);
        const r = h(0), kind = r < 0.35 ? 1 : r < 0.47 ? 2 : 0, side = h(1) < 0.5 ? -1 : 1; // 1 식당, 2 편의점, 0 소매
        // 지방(kr): 빈 가게 vac(편의점 제외 15%, 낮에도 셔터, 바닥 소품 없음), 밤에 닫는 식당 rc(40%, 탁자 없음)
        const vac = kr && kind !== 2 && h(16) < 0.15, rc = kr && kind === 1 && h(17) < 0.4;
        // 벽 발치 지면 = 칸 양끝,가운데 벽 앞 0.2m 바닥 중 최저(경사면은 지형 최저)
        const W = [-w / 2 + 0.3, 0, w / 2 - 0.3].map(a => P(t, a, 0.2)), g0 = G(W) === G(W) ? G(W) : Mmin(...W.map(([x, z]) => H(x, z))), top = f.st - 1.8, hh = top - g0;
        const at = (a, d, y, o) => { const [x, z] = P(t, a, d); out.push({ x, y, z, yaw, ...o }); };
        // 바닥 소품 자리(a, d, 반경 r)가 놓인 소품과 안 겹치면 그 원을 등록하고 참
        const room = (a, d, r) => { const [x, z] = P(t, a, d); return occ.every(([p, q, e]) => Mhypot(p - x, q - z) > e + r) && occ.push([x, z, r]); };
        if (hh >= 1.8 && hh <= 3.2) {
          at(0, 0, top, { t: 0, ph: 0, s: [w - 0.4, 1, 1], col: ONE });
          if (w >= 2.6) at(side * (w / 2 - 0.8), 0, g0, { t: 0, ph: 0, s: [1, 1, -1], col: ONE });
          if (vac) at(0, 0, g0, { t: 1, ph: 0, s: [w - 0.45, hh, 1], col: DULL });
          else if (!kind && h(2) < (kr ? 0.95 : 0.8) || rc) at(0, 0, g0, { t: 1, ph: 1, s: [w - 0.45, hh, 1], col: ONE });
        }
        // 낮 진열대(소매): 벽 앞 0.05~0.95m, 칸 가운데 쪽
        let y;
        if (!vac && !kind && h(3) < 0.3 && w >= 2.2 && (y = free(t, -0.7, 0.7, 0.05, 0.95)) === y && room(0, 0.5, 0.85)) at(0, 0, y, { t: 1, ph: 2, s: [1, 1, -1], col: ONE, r: 160 });
        // 밤 탁자 세트: 문 쪽, 벽 앞 1.5m(세트 반경 0.95)
        let tables = 0;
        if (kind && !vac && !rc && h(4) < (kind === 1 ? 0.45 : 0.7)) for (let i = 0, m = 1 + (w >= 4 && h(5) < 0.5); i < m; i++) {
          const a = side * (w / 2 - 1.2 - i * 2);
          if (Math.abs(a) + 0.95 > w / 2 + 0.4 || (y = free(t, a - 0.95, a + 0.95, 0.55, 2.45)) !== y || !room(a, 1.5, 0.95)) continue; // 세트가 칸 밖 0.4m 넘으면 생략
          at(a, 1.5, y, { t: 2, ph: 1, yaw: yaw + h(6 + i) * 0.6 - 0.3, col: PLASTIC[Mround(h(8) * 3)], r: 160 });
          tables++;
        }
        // 배달 오토바이(식당): 문 반대쪽, 벽과 나란히 벽 앞 0.75m(1.8 × 0.7m), 칸이 좁으면 탁자 있을 때 생략
        if (kind === 1 && !vac && h(9) < 0.4 && (w >= 3.6 || !tables)) for (let i = 0, m = 1 + (h(10) < 0.35); i < m; i++) {
          const a = -side * (w / 2 - 1.1 - i * 0.9);
          if ((y = free(t, a - 0.45, a + 0.45, 0.2, 1.3)) !== y || !room(a, 0.75, 0.45)) continue;
          at(a, 0.75, y, { t: 3, ph: 0, yaw: yaw + Math.PI / 2 + (h(11 + i) - 0.5) * 0.2, col: BIKE[Mround(h(13 + i) * 3)], r: 200 });
        }
      }
    }
    return out;
  }

  // 로컬 지오메트리(y = 0 바닥, +Z 바깥). 거울 부품은 z 반전해서 붙임
  const bx = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
  const pl = (w, h, x, y, z) => new THREE.PlaneGeometry(w, h).translate(x, y + h / 2, z);
  const mirror = parts => parts.map(([g, c]) => [g.scale(1, 1, -1), c]);
  function buildGeometries() {
    const galv = lin([0.62, 0.63, 0.62]), alu = lin([0.22, 0.23, 0.24]), glass = lin([0.16, 0.2, 0.23]), steel = lin([0.75, 0.76, 0.77]), slat = lin([0.5, 0.51, 0.5]);
    // 0: 셔터 함(단위 폭 1, 높이 0.3, 깊이 0.26) / 유리문 0.95 × 2.1m(알루미늄 틀 + 유리 + 손잡이)
    const house = [[bx(1, 0.3, 0.26, 0, 0, 0.13), galv]];
    const door = [[pl(0.85, 2.0, 0, 0.05, 0.02), glass], ...[-0.45, 0.45].map(x => [bx(0.05, 2.1, 0.05, x, 0, 0.025), alu]), [bx(0.95, 0.06, 0.05, 0, 2.06, 0.025), alu], [bx(0.95, 0.05, 0.05, 0, 0, 0.025), alu], [bx(0.025, 0.6, 0.04, 0.33, 0.8, 0.07), steel]];
    // 1: 셔터(단위 1 × 1, 벽 앞 0.1m, 가로 골 12줄 + 밑 막대) / 3단 진열대(1.4 × 0.9m, 초록 단 + 상자 6개)
    const shut = [[pl(1, 1, 0, 0, 0.1), galv], ...[...Array(12)].map((_, i) => [pl(1, 0.012, 0, (i + 0.5) / 12, 0.105), slat]), [bx(1, 0.04, 0.05, 0, 0, 0.1), alu]];
    const tier = lin([0.2, 0.42, 0.24]), goods = [[0.8, 0.2, 0.1], [0.9, 0.55, 0.1], [0.85, 0.75, 0.2], [0.35, 0.6, 0.2]].map(lin);
    const stand = [[bx(1.4, 0.35, 0.3, 0, 0, 0.8), tier], [bx(1.4, 0.6, 0.3, 0, 0, 0.5), tier], [bx(1.4, 0.85, 0.3, 0, 0, 0.2), tier],
      ...[0, 1, 2].flatMap(i => [-0.35, 0.35].map((x, e) => [bx(0.5, 0.14, 0.24, x, [0.35, 0.6, 0.85][i], [0.8, 0.5, 0.2][i]), goods[(i * 2 + e) % 4]]))];
    // 2: 플라스틱 탁자(0.7m 각, 높이 0.72) + 의자 4(앉음판 0.42m 각 높이 0.42, 등판 0.4m, 앞뒤 다리 판), 흰색(instanceColor로 색)
    const chair = (x, z, ry) => [bx(0.42, 0.04, 0.42, 0, 0.4, 0), bx(0.42, 0.42, 0.04, 0, 0.44, -0.19), bx(0.38, 0.4, 0.03, 0, 0, 0.18), bx(0.38, 0.4, 0.03, 0, 0, -0.18)].map(g => [g.rotateY(ry).translate(x, 0, z), ONE]);
    const set = [[bx(0.7, 0.03, 0.7, 0, 0.7, 0), ONE], [bx(0.6, 0.7, 0.03), ONE], [bx(0.03, 0.7, 0.6), ONE], ...chair(0, 0.62, 0), ...chair(0, -0.62, Math.PI), ...chair(0.62, 0, Math.PI / 2), ...chair(-0.62, 0, -Math.PI / 2)];
    // 3: 배달 오토바이(길이 1.8m, 로컬 +Z = 앞): 바퀴 2, 발판, 앞 가림판, 안장, 핸들, 뒤 배달 상자(흰)
    const tyre = lin([0.06, 0.06, 0.06]), white = lin([0.88, 0.88, 0.86]);
    const wheel = z => new THREE.CylinderGeometry(0.22, 0.22, 0.1, 10).rotateZ(Math.PI / 2).translate(0, 0.22, z);
    const bike = [[wheel(0.62), tyre], [wheel(-0.62), tyre], [bx(0.3, 0.12, 0.8, 0, 0.3, 0), ONE], [bx(0.36, 0.7, 0.12, 0, 0.3, 0.5).rotateX(-0.25).translate(0, 0.15, 0.04), ONE],
      [bx(0.32, 0.25, 0.6, 0, 0.45, -0.3), ONE], [bx(0.3, 0.08, 0.55, 0, 0.72, -0.25), tyre], [bx(0.6, 0.04, 0.04, 0, 1.05, 0.55), alu], [bx(0.45, 0.42, 0.42, 0, 0.78, -0.62), white]];
    return [mergeParts([...house, ...mirror(door)]), mergeParts([...shut, ...mirror(stand)]), mergeParts(set), mergeParts(bike)];
  }

  const MAX = [3000, 2000, 800, 800];
  const create = o => {
    const G = buildGeometries(), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    const extra = G.slice(1).map((g, i) => {
      const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }), MAX[i + 1]);
      m.count = 0; m.receiveShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, C.set(1, 1, 1));
      o.scene.add(m); warm(m);
      return m;
    });
    let all, night = -1, last = [];
    const isNight = () => +(o.streamer.mats?.shop?.emissiveIntensity > 0.8);
    // facade 소품 충돌 영역(편의점 정면 등) 0.5m 안 항목은 숨김
    const blocked = it => (o.coll.propObstacles || []).some(b => it.x > b.x0 - 0.5 && it.x < b.x1 + 0.5 && it.z > b.z0 - 0.5 && it.z < b.z1 + 0.5);
    // [gpu-a shots-1213-y 충장로 2, 동성로 2] 게임 시계가 있으면 셔터(t 1, ph 1)는 그 가게가 닫힌 시각에만(public/props/shop-hours.js, 도심 시각), 없으면 예전처럼 밤에
    //   밤 탁자(t 2)는 밤이고 연 시각, 낮 진열대(ph 2)는 낮이고 연 시각. 시계 15분 단위가 바뀌면 다시 그림
    let hb = -1;
    const hbNow = () => { const h = clockHour(); return h === null ? -1 : Math.floor(h * 4); };
    const draw = placed => {
      const n = [0, 0, 0, 0];
      night = isNight(); last = placed; hb = hbNow();
      const h = clockHour();
      for (const it of placed) {
        const open = h === null || !it.ph || isOpen(h, closesAt(shopKey(it), true));
        if (h !== null && it.t === 1 && it.ph === 1 ? open : it.ph && (it.ph !== 2 - night || !open)) continue;
        if (n[it.t] >= MAX[it.t] || blocked(it)) continue;
        const m = all[it.t], i = n[it.t]++;
        m.setMatrixAt(i, M4.compose(V.set(it.x, it.y, it.z), Q.setFromAxisAngle(UP, it.yaw), it.s ? S.set(...it.s) : S.set(1, 1, 1)));
        m.setColorAt(i, C.setRGB(...it.col));
      }
      all.forEach((m, t) => { m.count = n[t]; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; if (n[t]) m.computeBoundingSphere(); if (t) m.visible = n[t] > 0 || !m.frustumCulled; });
    };
    const api = createStreetProps({
      ...o, geometry: G[0], maxCount: 6000, radius: [180, 110], move: 40, target: 'shop', ground: true, col: true,
      compute: ctx => placeSteps({ ...ctx, kr: !!o.manifest?.chunks && !o.manifest.chunks[ctx.tx + ',' + ctx.tz] }), write: () => {}, onRebuild: draw,
      onDispose: () => extra.forEach(m => { o.scene.remove(m); m.dispose(); m.geometry.dispose(); m.material.dispose(); }),
    });
    const up = api.update;
    api.update = (dt, p) => { up(dt, p); if (night >= 0 && (isNight() !== night || hbNow() !== hb)) draw(last); }; // 낮,밤이나 시계 15분이 바뀌면 같은 배치로 다시 그림
    api.meshes = all = [api.mesh, ...extra];
    // 메시 이름(gpu-a 촬영,__game 장면 검색용): shop-fronts, shop-fronts-1 … shop-fronts-3(종류 순서)
    all.forEach((m, i) => { m.name = i ? 'shop-fronts-' + i : 'shop-fronts'; });
    return api;
  };
  return { placeSteps, place: o => run(placeSteps(o)), buildGeometries, create };
}
