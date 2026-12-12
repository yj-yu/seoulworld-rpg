// 지방 전통 한옥 마을(전주 밖: 경주 교촌, 경주 황남(황리단길 둘레), 안동 하회): 자갈 골목, 낮은 돌담(기와 갓), 기와 지붕 대문. 모두 절차적 추정(실측 아님)
// 구역(저장소 추정 원, korea-atlas cfg.hanok 원보다 좁게 한옥 많은 곳만): QUARTERS [id, 위도, 경도, 반경 m]
// 골목: 런타임 길(배치 ctx.roads) 중 등급 4 ~ 6, 폭 ≤ 6 m, 다리 아님, 토막 가운데가 구역 안이고 이 청크인 것
//   자갈 바닥: 토막을 4 m 이하 조각으로, 판 (폭) × 0.3 × (len + 0.2), 윗면 = 양끝 가로 세 점 최고 지반 + 도로 높이(src/worker-tables.js ROAD_Y[c]) + 0.03, 앞뒤 기울기,
//     자갈색 × 조각 해시 0.94 ~ 1.06. 가운데가 큰길(등급 ≤ 3) 차도 위면 없음
//   돌담: 골목 양쪽 반폭 + 0.35 m에 4 m 조각(두께 0.45, 높이 1.3 ~ 1.7 m, 돌색) + 기와 갓(0.7 × 0.14, 먹기와색). 조각 양끝,가운데가 건물 안(0.3 m 둘레 포함)이거나
//     다른 길(등급 ≤ 6) 0.05 m 안이면 없음, 담 뒤 0.8 / 1.5 m가 건물 안이면(건물 앞면이 골목에 바로 닿음) 없음
//   대문: 구역 안 낮은 집(k 2, 높이 ≤ 8.5 m, 이 청크)마다 집 가운데에서 14 m 안, 담 바깥쪽에 집이 있는 가장 가까운 담 조각을 대문으로 바꿈(대문끼리 10 m 이상):
//     기둥 둘(±1.2 m, 0.28 × 2.65 m, 지붕 밑에 닿음), 인방, 나무 문짝(2.1 × 2.1 m), 맞배 기와 지붕(두 판 ±0.5 rad, 3.4 × 1.0 m) + 용마루
// 메시 1개(DC +1): 단위 상자(Lambert + instanceColor, 로컬 x축 기울기 p). 충돌체 없음. 지방 청크(manifest에 없는 청크)만
// 번들 밖 모듈(public/props, totalJS 밖): src/street-props-bundle.js가 처음 쓸 때 URL로 받아 make(L).create(o)
export const QUARTERS = [['gyochon', 35.8296, 129.2153, 260], ['hwangnam', 35.8368, 129.2112, 380], ['hahoe', 36.5391, 128.518, 600]];
// [gpu-a shots-1213-z 2, 4] 히어로 한옥 마을(전주): 집이 워커 건물이 아니라 히어로 GLB(palace-kr-hanok-jeonju-*, 경기전)라 넓은 회색 판에 집만 드문드문, 밤엔 캄캄
//   HERO_QUARTERS [id, 위도, 경도, 반경 m, 히어로 id 정규식]: 같은 골목,돌담,대문 규칙에 '건물' = 히어로 집 다각형(landmarks-meta coll, 세계 좌표) + 히어로 배제 외곽 밖 워커 건물
//   (배제 외곽 안 워커 건물은 런타임에 지워짐), 대문은 히어로 집(면적 ≥ GATE_A m²)마다. 이 구역만 밤 등롱: 골목 LANT m마다 번갈아 담 줄에 나무 기둥 + 등롱,
//   대문 기둥마다 등롱(머리 = block-yards 밤 층과 같은 Lambert 발광 + 길 가로등 streetlight-pools 재질 빛 웅덩이, uGlow)
//   자료: create가 ../data/world-static.json, ../data/landmarks-meta.json을 받음(게임이 이미 받는 파일, 브라우저 캐시). 받기 전 히어로 구역 청크는 기다림, 실패면 히어로 없이
export const HERO_QUARTERS = [['jeonju', 35.8140, 127.1530, 420, /^palace-kr-(?:hanok-jeonju-\d+|gyeonggijeon)$/]];
export const GATE_A = 30, LANT = 15;
export function make(L) {
  const { THREE, createStreetProps, pip, isBldg, mergeParts, hash, run } = L;
  const { max: Mmax, min: Mmin, hypot: Mhypot, atan2: Matan2, floor: Mfloor, ceil: Mceil, round: Mround, PI } = Math;
  const lin = c => c.map(v => v ** 2.2);
  // src/worker-tables.js ROAD_Y
  const RY = [0.115, 0.110, 0.105, 0.100, 0.095, 0.090, 0.075, 0.065, 0.060];
  // 먹기와색 = public/props/hanok-roofs.js GIWA
  const LANTC = lin([0.86, 0.3, 0.2]), GRAVEL = lin([0.64, 0.6, 0.53]), STONE = lin([0.58, 0.55, 0.5]), GIWA = lin([0.196, 0.212, 0.235]), TIMBER = lin([0.42, 0.27, 0.16]), DOOR = lin([0.35, 0.22, 0.13]);
  const isKr = (o, tx, tz) => !!o.manifest?.chunks && !o.manifest.chunks[tx + ',' + tz];
  const quartersOf = O => QUARTERS.map(([id, la, lo, r]) => ({ id, x: (lo - O.lon) * O.kx, z: -(la - O.lat) * O.kz, r }));
  const quarterAt = (Q, x, z) => Q.find(q => Mhypot(x - q.x, z - q.z) <= q.r) || null;
  // 히어로 자료 → { Q: 히어로 구역, houses: [{ pts(평평 배열), x0, z0, x1, z1, cx, cz, A }], ex: [배제 외곽 평평 배열] }
  const heroesOf = (O, ws, lm) => {
    const Q = HERO_QUARTERS.map(([id, la, lo, r, re]) => ({ id, x: (lo - O.lon) * O.kx, z: -(la - O.lat) * O.kz, r, re }));
    const houses = [], ex = [], meta = new Map((lm?.meta || []).map(m => [m.id, m]));
    for (const l of ws?.heroLandmarks || []) {
      if (!Q.some(q => q.re.test(l.id))) continue;
      const x = (l.lon - O.lon) * O.kx, z = -(l.lat - O.lat) * O.kz, m = meta.get(l.id) || {}, ry = m.ry || 0, sc = m.scale || 1, cs = Math.cos(ry), sn = Math.sin(ry);
      if (Array.isArray(l.exclusionPoly) && l.exclusionPoly.length >= 3) ex.push(l.exclusionPoly.flatMap(([la, lo]) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz]));
      for (const c of m.coll || []) {
        if (!c?.pts || c.pts.length < 3) continue;
        const pts = c.pts.flatMap(([lx, lz]) => [x + (lx * cs + lz * sn) * sc, z + (-lx * sn + lz * cs) * sc]);
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, cx = 0, cz = 0, A = 0;
        for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) { x0 = Mmin(x0, pts[i]); x1 = Mmax(x1, pts[i]); z0 = Mmin(z0, pts[i + 1]); z1 = Mmax(z1, pts[i + 1]); cx += pts[i]; cz += pts[i + 1]; A += pts[j] * pts[i + 1] - pts[i] * pts[j + 1]; }
        houses.push({ pts, x0, z0, x1, z1, cx: cx / (pts.length / 2), cz: cz / (pts.length / 2), A: Math.abs(A) / 2 });
      }
    }
    return { Q, houses, ex };
  };
  // 반환 [{ x, y, z, yaw, s, col, p }], 기록 placeSteps.last = { lanes, gravel, walls, gates, gateAt: [[x, z]], quarters: Set }
  // hero = heroesOf 결과(히어로 구역 모드: Q 대신 hero.Q, 집 = 히어로 다각형 + 배제 밖 워커 건물, 등롱 st.lanterns)
  function* placeSteps({ tx, tz, bAt, rd, H, roads = [], coll = [], Q, hero = null }) {
    const out = [], st = { lanes: 0, gravel: 0, walls: 0, gates: 0, gateAt: [], quarters: new Set(), ...(hero ? { lanterns: 0 } : {}) };
    const x0 = tx * 500, z0 = tz * 500;
    if (hero) Q = hero.Q;
    if (!Q.some(q => q.x + q.r > x0 && q.x - q.r < x0 + 500 && q.z + q.r > z0 && q.z - q.r < z0 + 500)) { placeSteps.last = st; return out; }
    const hs = hero ? hero.houses.filter(b => b.x1 > x0 - 40 && b.x0 < x0 + 540 && b.z1 > z0 - 40 && b.z0 < z0 + 540) : [];
    const pipF = (x, z, P) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { const xi = P[i], zi = P[i + 1], xj = P[j], zj = P[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const exd = o => { if (!hero) return false; let cx = 0, cz = 0; const m = o.pts.length / 2; for (let i = 0; i < o.pts.length; i += 2) { cx += o.pts[i]; cz += o.pts[i + 1]; } cx /= m; cz /= m; return hero.ex.some(P => pipF(cx, cz, P)); };
    const exC = new Map(), exOf = o => { let v = exC.get(o); if (v === undefined) exC.set(o, v = exd(o)); return v; };
    const inH = (x, z) => hs.some(b => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && pipF(x, z, b.pts));
    const inB = hero ? (x, z) => inH(x, z) || bAt(x, z).some(o => isBldg(o) && !exOf(o) && pip(x, z, o.pts)) : (x, z) => bAt(x, z).some(o => isBldg(o) && pip(x, z, o.pts));
    const lanes = [];
    const box = (x, y, z, yaw, s, col, p) => out.push(p ? { x, y, z, yaw, s, col, p } : { x, y, z, yaw, s, col });
    const walls = [];
    let n = 0;
    for (const r of roads) {
      if (r.c < 4 || r.c > 6 || r.w > 6 || r.bridge || !(r.pts?.length > 1)) continue;
      const hw = r.w / 2, ry = (RY[r.c] ?? 0.06) + 0.03;
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], l = Mhypot(bx - ax, bz - az);
        if (l < 0.5) continue;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (Mfloor(mx / 500) !== tx || Mfloor(mz / 500) !== tz) continue;
        const q = quarterAt(Q, mx, mz); if (!q) continue;
        if (++n % 16 === 0) yield;
        st.lanes++; st.quarters.add(q.id);
        const ux = (bx - ax) / l, uz = (bz - az) / l, nx = -uz, nz = ux, yaw = Matan2(ux, uz);
        if (hero) lanes.push({ ax, az, ux, uz, nx, nz, l, hw, yaw });
        // 자갈 바닥
        const k = Mceil(l / 4);
        for (let j = 0; j < k; j++) {
          const s0 = l * j / k, s1 = l * (j + 1) / k, cx = ax + ux * (s0 + s1) / 2, cz = az + uz * (s0 + s1) / 2;
          if (rd(cx, cz, 0, 3)) continue;
          const top = s => { const px = ax + ux * s, pz = az + uz * s; return Mmax(H(px, pz), H(px + nx * hw, pz + nz * hw), H(px - nx * hw, pz - nz * hw)) + ry; };
          const y0 = top(s0), y1 = top(s1), t = 0.94 + 0.12 * hash(Math.round(cx * 2), Math.round(cz * 2));
          box(cx, (y0 + y1) / 2 - 0.15, cz, yaw, [r.w, 0.3, s1 - s0 + 0.2], GRAVEL.map(v => v * t), -Matan2(y1 - y0, s1 - s0));
          st.gravel++;
        }
        // 돌담 조각(양쪽)
        const kw = Mceil(l / 4);
        for (const sd of [1, -1]) {
          const d = hw + 0.35, ex = nx * sd, ez = nz * sd;
          for (let j = 0; j < kw; j++) {
            const s0 = l * j / kw, s1 = l * (j + 1) / kw, sm = (s0 + s1) / 2, P = [s0 + 0.1, sm, s1 - 0.1].map(s => [ax + ux * s + ex * d, az + uz * s + ez * d]);
            if (!P.every(([x, z]) => !inB(x, z) && !inB(x + ex * 0.3, z + ez * 0.3) && !inB(x - ex * 0.3, z - ez * 0.3) && !rd(x, z, 0.05, 6))) continue;
            const [cx, cz] = P[1];
            if (inB(cx + ex * 0.8, cz + ez * 0.8) || inB(cx + ex * 1.5, cz + ez * 1.5)) continue;
            walls.push({ x: cx, z: cz, yaw, ex, ez, ux, uz, len: s1 - s0, lo: Mmin(...P.map(([x, z]) => H(x, z))), hi: Mmax(...P.map(([x, z]) => H(x, z))) });
          }
        }
      }
    }
    // 대문: 낮은 집마다 가장 가까운 담 조각(집이 담 바깥쪽)
    const gateOf = new Set();
    for (const b of coll) {
      if (b.k !== 2 || !isBldg(b) || !(b.pts?.length >= 8) || exOf(b)) continue;
      let cx = 0, cz = 0; const m = b.pts.length / 2; for (let i = 0; i < b.pts.length; i += 2) { cx += b.pts[i]; cz += b.pts[i + 1]; } cx /= m; cz /= m;
      if (Mfloor(cx / 500) !== tx || Mfloor(cz / 500) !== tz || !quarterAt(Q, cx, cz) || b.top - H(cx, cz) > 8.5) continue;
      let best = null, bd = 14;
      for (const w of walls) { const d = Mhypot(w.x - cx, w.z - cz); if (d < bd && (cx - w.x) * w.ex + (cz - w.z) * w.ez > 0 && !gateOf.has(w)) { bd = d; best = w; } }
      if (!best || st.gateAt.some(([x, z]) => Mhypot(x - best.x, z - best.z) < 10)) continue;
      gateOf.add(best); st.gateAt.push([best.x, best.z]);
    }
    // 히어로 집 대문(히어로 구역): 이 청크 가운데, 면적 GATE_A m² 이상 집마다 같은 규칙
    for (const b of hs) {
      if (b.A < GATE_A || Mfloor(b.cx / 500) !== tx || Mfloor(b.cz / 500) !== tz || !quarterAt(Q, b.cx, b.cz)) continue;
      let best = null, bd = 14;
      for (const w of walls) { const d = Mhypot(w.x - b.cx, w.z - b.cz); if (d < bd && (b.cx - w.x) * w.ex + (b.cz - w.z) * w.ez > 0 && !gateOf.has(w)) { bd = d; best = w; } }
      if (!best || st.gateAt.some(([x, z]) => Mhypot(x - best.x, z - best.z) < 10)) continue;
      gateOf.add(best); st.gateAt.push([best.x, best.z]);
    }
    // 등롱(히어로 구역): it.lh = 머리 자리(밤 층), 기둥은 상자
    const lantern = (x, z, yaw, g, top) => { out.push({ x, y: top, z, yaw, s: [0.3, 0.42, 0.3], col: LANTC, lh: 1 }); st.lanterns++; };
    if (hero) {
      const near = (x, z, r) => st.gateAt.some(([gx, gz]) => Mhypot(gx - x, gz - z) < r);
      for (const L of lanes) {
        const k = Mfloor(L.l / LANT);
        for (let j = 0; j < k; j++) {
          const s = (j + 0.5) * L.l / k, sd = (Mround(L.ax * 0.37 + L.az * 0.61) + j) % 2 ? 1 : -1, d = L.hw + 0.35 + 0.45;
          const x = L.ax + L.ux * s + L.nx * sd * d, z = L.az + L.uz * s + L.nz * sd * d;
          if (inB(x, z) || rd(x, z, 0.3, 6) || near(x, z, 4)) continue;
          const g = H(x, z);
          box(x, g + 1.2, z, L.yaw, [0.12, 2.4, 0.12], TIMBER);
          box(x - L.nx * sd * 0.25, g + 2.35, z - L.nz * sd * 0.25, L.yaw, [0.5, 0.06, 0.06], TIMBER);
          lantern(x - L.nx * sd * 0.45, z - L.nz * sd * 0.45, L.yaw, g, g + 2.05);
        }
      }
    }
    for (const w of walls) {
      const hh = 1.3 + 0.4 * hash(Math.round(w.x * 3), Math.round(w.z * 3)), g = w.hi;
      if (!gateOf.has(w)) {
        const base = w.lo - 0.2, t = 0.92 + 0.16 * hash(Math.round(w.x * 5) + 3, Math.round(w.z * 5));
        box(w.x, (base + g + hh) / 2, w.z, w.yaw, [0.45, g + hh - base, w.len + 0.05], STONE.map(v => v * t));
        box(w.x, g + hh + 0.07, w.z, w.yaw, [0.7, 0.14, w.len + 0.1], GIWA);
        st.walls++;
        continue;
      }
      // 대문(로컬: a = 골목 방향, b = 바깥(집) 쪽)
      const at = (a, b) => [w.x + w.ux * a + w.ex * b, w.z + w.uz * a + w.ez * b], base = w.lo - 0.2;
      for (const a of [-1.2, 1.2]) { const [x, z] = at(a, 0); box(x, (base + g + 2.65) / 2, z, w.yaw, [0.28, g + 2.65 - base, 0.28], TIMBER); }
      box(w.x, g + 2.45, w.z, w.yaw, [0.3, 0.25, 2.7], TIMBER);
      { const [x, z] = at(0, 0.05); box(x, g + 1.08, z, w.yaw, [0.08, 2.1, 2.1], DOOR); }
      // 맞배 지붕: 용마루는 골목 방향, 두 판은 바깥,안쪽으로 내려감(로컬 z = b 쪽이 되게 yaw2)
      const yaw2 = Matan2(w.ex, w.ez);
      for (const sb of [1, -1]) { const [x, z] = at(0, sb * 0.42); box(x, g + 2.85, z, yaw2, [3.4, 0.12, 1.0], GIWA, sb * 0.5); }
      box(w.x, g + 3.08, w.z, w.yaw, [0.22, 0.2, 3.5], GIWA);
      if (hero) for (const a of [-1.2, 1.2]) { const [x, z] = at(a, -0.35); lantern(x, z, w.yaw, g, g + 2.1); }
      st.gates++;
    }
    placeSteps.last = st;
    return out;
  }
  const LMAX = 1200, LED = [1, 0.62, 0.38], GLOW = 6, PX = 7, PZ = 7, LIFT = 0.29;
  const RING = Array.from({ length: 8 }, (_, i) => [Math.cos(i * PI / 4), Math.sin(i * PI / 4)]);
  // 웅덩이 자리(block-yards poolAt 그대로, 7 × 7 m), 등롱 아래 땅
  const poolAt = (H, it) => {
    const g = H(it.x, it.z), c = Math.cos(it.yaw), s = Math.sin(it.yaw);
    for (const k of [1, 0.8, 0.6, 0.45]) if (RING.every(([u, v]) => { const lx = u * PX * k, lz = v * PZ * k; return Math.abs(H(it.x + lx * c + lz * s, it.z - lx * s + lz * c) - g) <= 0.35; })) return { x: it.x, y: g + LIFT, z: it.z, yaw: it.yaw, k };
    return null;
  };
  const create = o => {
    const { scene } = o, O = o.manifest?.origin, Q = O ? quartersOf(O) : [], H = o.heightAt;
    // 히어로 자료(히어로 구역 청크만 기다림; 받기 실패면 null = 히어로 구역 없음)
    let hero, heroP = null;
    const HQ = O ? HERO_QUARTERS.map(([, la, lo, r]) => ({ x: (lo - O.lon) * O.kx, z: -(la - O.lat) * O.kz, r })) : [];
    const touchesHero = (tx, tz) => HQ.some(q => q.x + q.r > tx * 500 && q.x - q.r < tx * 500 + 500 && q.z + q.r > tz * 500 && q.z - q.r < tz * 500 + 500);
    const loadHero = () => (heroP ||= (o.hanokHeroes ? Promise.resolve(o.hanokHeroes) : Promise.all(['../data/world-static.json', '../data/landmarks-meta.json'].map(u => fetch(new URL(u, import.meta.url)).then(r => (r.ok ? r.json() : null)))).then(([ws, lm]) => (ws && lm ? heroesOf(O, ws, lm) : null)))
      .then(h => { hero = h; }, () => { hero = null; }));
    const M4 = new THREE.Matrix4(), QQ = new THREE.Quaternion(), QP = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), RX = new THREE.Vector3(1, 0, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), CC = new THREE.Color();
    // 밤 층(block-yards 그대로: 등롱 머리 Lambert 발광 + streetlight-pools 재질 웅덩이)
    const hm = new THREE.MeshLambertMaterial({ color: new THREE.Color(...LANTC), emissive: new THREE.Color(...LED), emissiveIntensity: 0 });
    const hg = new THREE.BoxGeometry(1, 1, 1);
    const heads = new THREE.InstancedMesh(hg, hm, LMAX);
    heads.name = 'hanok-lanterns'; heads.count = 0; heads.visible = false; heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(heads);
    const pg = new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2);
    pg.deleteAttribute('uv'); pg.deleteAttribute('normal');
    let pools = null, src = null, lit = [], dirty = false;
    const glow = () => src?.material?.uniforms?.uGlow?.value || 0;
    const fill = () => {
      heads.count = 0;
      for (const it of lit) { if (heads.count >= LMAX) break; heads.setMatrixAt(heads.count++, M4.compose(V.set(it.x, it.y, it.z), QQ.setFromAxisAngle(UP, it.yaw), S.set(...it.s))); }
      heads.instanceMatrix.needsUpdate = true; heads.computeBoundingSphere();
      if (pools) {
        pools.count = 0;
        for (const it of lit) { const p = pools.count < LMAX && H && poolAt(H, it); if (p) pools.setMatrixAt(pools.count++, M4.compose(V.set(p.x, p.y, p.z), QQ.setFromAxisAngle(UP, p.yaw), S.set(PX * p.k, 1, PZ * p.k))); }
        pools.instanceMatrix.needsUpdate = true; pools.computeBoundingSphere();
      }
      dirty = false;
    };
    const inner = createStreetProps({
      ...o, geometry: mergeParts([[new THREE.BoxGeometry(1, 1, 1), [1, 1, 1]]]), maxCount: 12000, radius: [380, 240], move: 60, target: 'coll', col: true,
      compute: function* (ctx) {
        if (!isKr(o, ctx.tx, ctx.tz)) return [];
        if (!touchesHero(ctx.tx, ctx.tz)) return yield* placeSteps({ ...ctx, Q });
        loadHero();
        while (hero === undefined) yield;
        const a = yield* placeSteps({ ...ctx, Q }), b = hero ? yield* placeSteps({ ...ctx, Q, hero }) : [];
        return a.length ? a.concat(b) : b;
      },
      // 등롱 머리(lh)는 상자 메시에선 0 크기(자리만 차지), 밤 층이 그림
      write: (it, i, m) => { QQ.setFromAxisAngle(UP, it.yaw); if (it.p) QQ.multiply(QP.setFromAxisAngle(RX, it.p)); m.setMatrixAt(i, M4.compose(V.set(it.x, it.y, it.z), QQ, it.lh ? S.set(1e-4, 1e-4, 1e-4) : S.set(...it.s))); m.setColorAt(i, CC.setRGB(...it.col)); },
      onRebuild: placed => { lit = placed.filter(it => it.lh); dirty = true; },
    });
    // 메시 이름(gpu-a 촬영,__game 장면 검색용)
    inner.mesh.name = 'hanok-lanes';
    return {
      get items() { return inner.items; }, get busy() { return inner.busy; }, mesh: inner.mesh, heads, get pools() { return pools; }, get hero() { return hero; },
      update(t, p) {
        inner.update(t, p);
        if (!src && lit.length) {
          src = scene.getObjectByName?.('streetlight-pools') || null;
          if (src?.material) { pools = new THREE.InstancedMesh(pg, src.material, LMAX); pools.name = 'hanok-lantern-pools'; pools.count = 0; pools.visible = false; pools.renderOrder = src.renderOrder; pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(pools); dirty = true; }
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
  return { QUARTERS, HERO_QUARTERS, quartersOf, heroesOf, placeSteps, place: o => run(placeSteps(o)), create };
}
