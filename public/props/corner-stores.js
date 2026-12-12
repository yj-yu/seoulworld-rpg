// 지방 주택가 골목 편의점,24시간 가게 앞(밤에도 켜진 가게): 알루미늄 틀 유리 전면, 가로 간판 함, 낮,밤 늘 켜진 실내 빛과 간판 면, 편의점 앞 냉동고.
//   절차적 추정(실측 아님: 업종,상호,영업시간 데이터 없음). 상호,상표,글자 없음: 간판 면은 일반 두 색 띠/점 무늬(어느 회사 색 조합도 본뜨지 않은 추상 무늬)
// 번들 밖 모듈(public/props, totalJS 밖): src/street-props-bundle.js가 처음 쓸 때 URL로 받아 make(L).create(o)
// 지금: 지방 상가 띠 면은 shop-fronts(편의점 12 % 칸, 밤 탁자), 읍내 큰길(등급 1~4)은 town-fronts(밤 셔터 85 %, 켜진 실내 없음), 4~6층 다세대 1층과 town-fronts가 비운 골목 집엔 가게 앞이 없고 밤에 켜진 가게도 없음
// 대상(지방 청크 = manifest에 없는 청크, Near 충돌체): 용도 k=2 다세대,주택, k=3 상업,미분류(필로티 주차층 b.pil, 경사 지붕 b.ridge, 유리 b.gw 제외), 높이(옥상 − 벽 앞 지반) 3.6~20m 건물의 5m 이상 변 중
//   바깥 1.5/3/4.5m 중 한 점이 골목(지방 도로 등급 4 이면도로, 폭 3~6m, 다리 제외; 지방 청크엔 등급 5~6이 없음) 위이고 등급 ≤ 3 길 위인 점은 없는 변, 워커 상가 띠 면이 없는 변, 바깥 0.5m가 다른 건물 안이 아님
//   town-fronts가 가게를 단 변(높이 8.5m 이하, 그쪽 변 해시 < 0.75)은 제외: 남는 곳 = 4~6층 다세대 1층(골목 편의점 흔한 자리)과 town-fronts가 비운 저층 25 %
//   125m 칸(청크 4 × 4)마다 후보 변 중 해시가 가장 작은 하나, 칸 해시 55 %만, 앞서 고른 가게와 60m 안이면 생략(골목 가게 간격 약 150 ~ 250m 추정). 칸 해시로 편의점 65 % / 그 밖 24시간 가게 35 %(빨래방,무인 가게 같은 작은 가게)
// 가게 앞(변 가운데, 로컬 a = 변 방향, d = 벽 앞): 폭 W = min(변 − 1, 편의점 9 / 작은 가게 4.5)m
//   틀(벽 앞 0.03m, 지반 ~ 2.7m), 유리 기둥(1.5m 간격), 간판 함(W + 0.2, 0.75 × 0.32m, 지반 + 2.7 ~ 3.45m, 처마가 낮으면 옥상 − 0.1까지 줄이고 0.5m 못 되면 간판 없음)
//   바닥 판(앞 0.8m, 높이 0.12m), 편의점 60 %: 냉동고(1.2 × 0.85 × 0.7m, 가게 한쪽 끝 앞 0.5m). 바닥 판,냉동고 바닥 점이 차도(등급 ≤ 6) 안이거나 다른 건물 안이면 생략
// 면(메시 1, 단위 사각형 8장을 원점에 접고 per-instance morph k가 k번만 펼침, town-fronts 글자 판 방식): 0 실내 빛(따뜻한 흰색, 유리 뒤), 1~4 편의점 간판 두 색 띠, 5~6 작은 가게 점 무늬
//   재질: Lambert map = emissiveMap = 같은 팔레트 캔버스(512 × 64, 8칸), emissive = 상가 재질 발광(environment shopGlow: 낮 0.04, 노을 0.52, 밤 1.15, 최대 1.4) → 낮엔 보통 간판, 밤엔 야간 창,간판과 같이 빛남
//   실내 빛 낮 instanceColor 0.55(유리 너머로 어둡게), 간판 1
// 메시 2개(DC +2, 빈 동안 숨김): 0 단위 상자(틀,기둥,간판 함,바닥,냉동고, instanceColor), 1 면. 충돌체 없음. 셰이더 고침 없음
// 올린 뒤에는 캔버스 픽셀을 놓는다(다시 그리지 않는 고정 아틀라스, iOS에서는 캔버스가 GPU 메모리를 따로 잡는다)
const relCv = t => (t && (t.onUpdate = () => { t.onUpdate = null; if (t.image) t.image.width = t.image.height = 1; }), t);
import { isDowntownEdgeX } from './town-fronts.js';
export function make(L) {
  const { THREE, createStreetProps, pip, hash, isBldg, mergeParts, warm, run } = L;
  const { max: Mmax, min: Mmin, hypot: Mhypot, atan2: Matan2, floor: Mfloor } = Math;
  const lin = c => c.map(v => v ** 2.2);
  const ALU = lin([0.6, 0.62, 0.63]), DARK = lin([0.18, 0.2, 0.22]), WHITE = lin([0.9, 0.9, 0.88]), PAVE = lin([0.55, 0.55, 0.53]), FRZ = lin([0.92, 0.93, 0.94]);
  // 팔레트 칸(캔버스 sRGB): 0 실내 빛, 1~4 [위 흰 띠, 가운데 색, 아래 둘째 색] 두 색 띠, 5~6 [바탕, 점]
  const CELLS = [null, ['#f4f4ef', '#2f8f5a', '#e3a92c'], ['#f4f4ef', '#2b5fae', '#d94a3a'], ['#f4f4ef', '#7a3fa0', '#4bb3c8'], ['#f4f4ef', '#d2672a', '#3f8f3f'], ['#2c6fb8', '#f6f2e6'], ['#3d9a6e', '#f6f2e6']];
  const NC = 8;
  const isKr = (o, { tx, tz }) => !!o.manifest?.chunks && !o.manifest.chunks[tx + ',' + tz];
  const bandFaces = shop => {
    if (!shop) return [];
    const P = shop.attributes.position.array, N = shop.attributes.normal.array, out = [];
    for (let v = 0; v + 3 < P.length / 3; v += 4) out.push([(P[v * 3] + P[v * 3 + 3]) / 2, (P[v * 3 + 2] + P[v * 3 + 5]) / 2, N[v * 3], N[v * 3 + 2], Mhypot(P[v * 3 + 3] - P[v * 3], P[v * 3 + 5] - P[v * 3 + 2])]);
    return out;
  };
  const CELL = 125;
  // 반환 [{ t: 0 상자 / 1 면, x, y(가운데), z, yaw, s, col, g(면 칸) }], 기록 placeSteps.last = { cand, cells, stores: [{ kind 0 편의점 / 1 작은 가게, x, z, nx, nz, w, g, sign }] }
  function* placeSteps({ tx, tz, coll: own, bAt, rd, H, shop }) {
    const out = [], bf = bandFaces(shop), best = new Map(), st = { cand: 0, cells: 0, stores: [] };
    const inO = (b, x, z) => bAt(x, z).some(o => o !== b && isBldg(o) && pip(x, z, o.pts));
    let k = 0;
    for (const b of own) {
      if (++k % 32 === 0) yield;
      if (!isBldg(b) || (b.k !== 2 && b.k !== 3) || !(b.pts?.length >= 6) || b.ridge || b.gw || b.pil) continue;
      const P = b.pts, n = P.length >> 1;
      let s2 = 0;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; s2 += P[i * 2] * P[j * 2 + 1] - P[j * 2] * P[i * 2 + 1]; }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = P[i * 2], az = P[i * 2 + 1], dx = P[j * 2] - ax, dz = P[j * 2 + 1] - az, L0 = Mhypot(dx, dz);
        if (L0 < 5) continue;
        const ux = dx / L0, uz = dz / L0, sg = s2 < 0 ? -1 : 1, nx = uz * sg, nz = -ux * sg, mx = ax + dx / 2, mz = az + dz / 2;
        // 이 청크 칸만(가운데가 이 청크)
        if (Mfloor(mx / 500) !== tx || Mfloor(mz / 500) !== tz) continue;
        if (pip(mx + nx * 0.5, mz + nz * 0.5, P) || inO(b, mx + nx * 0.5, mz + nz * 0.5)) continue;
        const D = [1.5, 3, 4.5];
        if (!D.some(d => rd(mx + nx * d, mz + nz * d, 0, 4, 4, 1)) || D.some(d => rd(mx + nx * d, mz + nz * d, 0, 3, 0, 1))) continue;
        if (bf.some(([x, z, fx, fz, l]) => Mhypot(x - mx, z - mz) < L0 / 2 + l / 2 + 0.5 && fx * nx + fz * nz > 0.9 && Math.abs((x - mx) * nx + (z - mz) * nz) < 0.6)) continue;
        const g = Mmin(H(mx + nx * 0.6, mz + nz * 0.6), H(ax + nx * 0.6, az + nz * 0.6), H(P[j * 2] + nx * 0.6, P[j * 2 + 1] + nz * 0.6)), hh = b.top - g;
        if (hh < 3.6 || hh > 20) continue;
        // town-fronts가 가게를 단 변(같은 판정: 높이 2.8~8.5m, 바깥 1.5~6m에 등급 1~4 길, 변 해시 < 0.75)은 그쪽 몫
        // town-fronts 도심 상가 거리 1층(넓힌 판정 isDowntownEdgeX, 같은 길 판정)도 그쪽 몫
        if ((hh <= 8.5 && hash(mx * 1.37 + 3, mz * 1.91 - 5) < 0.75 || isDowntownEdgeX(b, hh, mx, mz, bf, hash)) && [1.5, 3, 4.5, 6].some(d => rd(mx + nx * d, mz + nz * d, 0, 4, 1, 1))) continue;
        st.cand++;
        const ck = Mfloor(mx / CELL) + ',' + Mfloor(mz / CELL), hv = hash(mx * 1.13 + 7, mz * 0.87 - 3), cur = best.get(ck);
        if (!cur || hv < cur.hv) best.set(ck, { hv, b, ax, az, ux, uz, nx, nz, L0, g, hh, mx, mz });
      }
    }
    for (const [ck, c] of [...best].sort((p, q) => (p[0] < q[0] ? -1 : 1))) {
      const [ci, cj] = ck.split(',').map(Number), hc = q => hash(ci * (7.3 + q) + q * 13, cj * (5.1 + q) - q * 7);
      if (hc(1) >= 0.55) continue;
      const { b, ax, az, ux, uz, nx, nz, L0, g, mx, mz } = c;
      // 이웃 칸 가게와 60m 안이면 생략(칸 경계 양쪽에 붙어 서는 것 방지)
      if (st.stores.some(q => Mhypot(q.x - mx, q.z - mz) < 60)) continue;
      st.cells++;
      const cvs = hc(2) < 0.65, W = Mmin(L0 - 1, cvs ? 9 : 4.5), a0 = L0 / 2, yaw = Matan2(nx, nz);
      const put = (t, a, d, y, s, col, o = {}) => out.push({ t, x: ax + ux * a + nx * d, y, z: az + uz * a + nz * d, yaw, s, col, ...o });
      const blocked = (a, d, hw, hd) => [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd], [0, 0]].some(([p, q]) => { const x = ax + ux * (a + p) + nx * (d + q), z = az + uz * (a + p) + nz * (d + q); return rd(x, z, -0.2, 6, 0, 1) || inO(b, x, z); });
      put(0, a0, 0.03, g + 1.35, [W, 2.7, 0.06], DARK);
      for (let m = 0, nm = Mmax(2, Math.round(W / 1.5)); m <= nm; m++) put(0, a0 - W / 2 + (W * m) / nm, 0.09, g + 1.35, [0.07, 2.7, 0.08], ALU);
      put(0, a0, 0.09, g + 2.67, [W, 0.07, 0.08], ALU);
      // 실내 빛(유리 뒤 면): 낮 0.55
      put(1, a0, 0.065, g + 1.3, [W - 0.15, 2.5, 1], [0.55, 0.55, 0.55], { g: 0 });
      const y0 = g + 2.72, y1 = Mmin(g + 3.47, b.top - 0.1), sign = cvs ? 1 + Mfloor(hc(3) * 4) : 5 + Mfloor(hc(3) * 2);
      const hasSign = y1 - y0 >= 0.5;
      if (hasSign) {
        put(0, a0, 0.16, (y0 + y1) / 2, [W + 0.2, y1 - y0, 0.32], WHITE);
        put(1, a0, 0.325, (y0 + y1) / 2, [W + 0.1, (y1 - y0) - 0.12, 1], [1, 1, 1], { g: sign });
      }
      if (!blocked(a0, 0.45, W / 2, 0.4)) put(0, a0, 0.45, g + 0.06, [W, 0.12, 0.8], PAVE);
      if (cvs && hc(4) < 0.6) { const af = a0 + (hc(5) < 0.5 ? -1 : 1) * (W / 2 - 0.8); if (!blocked(af, 0.85, 0.6, 0.35)) put(0, af, 0.85, g + 0.12 + 0.425, [1.2, 0.85, 0.7], FRZ); }
      st.stores.push({ kind: cvs ? 0 : 1, x: mx, z: mz, nx, nz, w: W, g, sign: hasSign ? sign : -1, b });
    }
    placeSteps.last = st;
    return out;
  }
  // 면 8장(크기 1 × 1, +z 향함), 원점에 접고 morph k가 k번만 펼침(상대값). uv = 팔레트 k번 칸
  function buildFaceGeometry() {
    const pos = [], uv = [], idx = [];
    for (let k = 0; k < NC; k++) {
      const u0 = k / NC + 0.004, u1 = (k + 1) / NC - 0.004, v = pos.length / 3;
      pos.push(-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0);
      uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
    const g = new THREE.PlaneGeometry(1, 1);
    const p = new THREE.BufferAttribute(new Float32Array(pos), 3);
    g.setAttribute('position', p); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    g.setIndex(idx);
    g.morphAttributes.position = [...Array(NC)].map((_, k) => { const a = p.clone(); for (let i = 0; i < a.count; i++) if ((i >> 2) !== k) a.setXYZ(i, 0, 0, 0); return a; });
    p.array.fill(0); g.morphTargetsRelative = true;
    return g;
  }
  // 팔레트 캔버스(8칸 × 64px, 위 = v 1)
  const drawPalette = gx => {
    const cw = 64, H0 = 64;
    for (let k = 0; k < NC; k++) {
      const x0 = k * cw, c = CELLS[k];
      if (k === 0) { gx.fillStyle = '#fff4dc'; gx.fillRect(x0, 0, cw, H0); gx.fillStyle = '#fffbf0'; gx.fillRect(x0, 0, cw, H0 * 0.45); continue; }
      if (!c) { gx.fillStyle = '#888'; gx.fillRect(x0, 0, cw, H0); continue; }
      if (c.length === 3) { gx.fillStyle = c[0]; gx.fillRect(x0, 0, cw, H0); gx.fillStyle = c[1]; gx.fillRect(x0, H0 * 0.3, cw, H0 * 0.45); gx.fillStyle = c[2]; gx.fillRect(x0, H0 * 0.8, cw, H0 * 0.12); }
      else { gx.fillStyle = c[0]; gx.fillRect(x0, 0, cw, H0); gx.fillStyle = c[1]; for (let d = 0; d < 3; d++) { gx.beginPath(); gx.arc(x0 + cw * (0.2 + d * 0.3), H0 / 2, H0 * 0.13, 0, 2 * Math.PI); gx.fill(); } }
    }
  };
  const MAX = [3000, 600];
  const create = o => {
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    let cv = null;
    try { cv = globalThis.document?.createElement('canvas'); if (cv) { cv.width = 64 * NC; cv.height = 64; const gx = cv.getContext('2d'); if (gx) drawPalette(gx); else cv = null; } } catch { cv = null; }
    const tex = relCv(cv ? new THREE.CanvasTexture(cv) : null);
    if (tex) tex.colorSpace = 'srgb';
    const fmat = new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0 });
    const mo = { morphTargetInfluences: Array(NC).fill(0) };
    const face = new THREE.InstancedMesh(buildFaceGeometry(), fmat, MAX[1]);
    face.name = 'corner-stores-faces'; face.setColorAt(0, C.set(1, 1, 1)); face.setMorphAt(0, mo); face.morphTexture.needsUpdate = true; face.count = 0; face.visible = false;
    face.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.scene.add(face); warm(face);
    const glow = () => Mmin(1.4, o.streamer.mats?.shop?.emissiveIntensity ?? 0);
    let all;
    const api = createStreetProps({
      ...o, geometry: mergeParts([[new THREE.BoxGeometry(1, 1, 1), [1, 1, 1]]]), maxCount: MAX[0], radius: [480, 300], move: 60, target: 'coll', withShop: true, col: true,
      compute: function* (ctx) { return isKr(o, ctx) ? yield* placeSteps(ctx) : []; }, write: () => {},
      onRebuild: placed => {
        const n = [0, 0];
        for (const it of placed) {
          if (n[it.t] >= MAX[it.t]) continue;
          const m = all[it.t], i = n[it.t]++;
          m.setMatrixAt(i, M4.compose(V.set(it.x, it.y, it.z), Q.setFromAxisAngle(UP, it.yaw), S.set(...it.s)));
          m.setColorAt(i, C.setRGB(...it.col));
          if (it.t) { mo.morphTargetInfluences.fill(0)[it.g] = 1; m.setMorphAt(i, mo); }
        }
        all.forEach((m, t) => { m.count = n[t]; m.visible = n[t] > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; if (m.morphTexture) m.morphTexture.needsUpdate = true; if (n[t]) m.computeBoundingSphere(); });
      },
      onDispose: () => { o.scene.remove(face); face.dispose(); face.geometry.dispose(); fmat.dispose(); tex?.dispose(); },
    });
    const up = api.update;
    api.update = (dt, p) => { up(dt, p); fmat.emissiveIntensity = glow(); };
    api.mesh.name = 'corner-stores';
    api.meshes = all = [api.mesh, face];
    api.faceMat = fmat; api.palette = cv;
    return api;
  };
  return { CELLS, NC, placeSteps, place: o => run(placeSteps(o)), buildFaceGeometry, drawPalette, create };
}
