// 지방 주유소 앞마당: 일반형 캐노피(흰 지붕, 회색 띠, 기둥 4), 주유기 섬 2줄(주유기 4), 콘크리트 앞마당, 낮에 주유 중인 차 0~2대 (Vite 번들 밖 모듈,
// public/hanriver/han-water.js가 port-boats.js, farm-vehicles.js와 같이 불러 같은 갱신 고리로 돌린다). 브랜드 색,로고 없음.
// 데이터: public/data/fuel-stations.bin (scripts/bake-fuel-stations.mjs). 자리와 크기, 차는 추정(estimated), 모양은 일반형.
// Draw call 1: 앞마당 세트(aPart 0)와 승용차(aPart 1)를 한 기하에 넣고 인스턴스 종류(iKind)와 다른 쪽은 꼭짓점 셰이더가 한 점으로 접는다.
// 지형 타일이 받아진 곳(streamer.hasTerrainAt)만, 1.5 km 안 가까운 40곳, 땅 높낮이(앞마당 네 귀와 가운데) 1.6 m 넘으면 뺌. 차는 낮에만 600 m 안.
// 모델 좌표: +z = 차 앞(길 방향, 우측 통행), +x = 길 쪽. 20 x 14 m 앞마당 기준, 인스턴스 축척으로 길이 16 m, 깊이 12, 10 m.
// 차 자리 x는 깊이 축척을 따르고 z(±2.6 m)는 그대로(16 m 앞마당에서도 가운데 두 대가 겹치지 않게).
// THREE here is src/three-ns.js (picked exports): a BufferAttribute flagged as instanced is the same thing to the renderer
const iba = (T, a, n) => { if (T.InstancedBufferAttribute) return new T.InstancedBufferAttribute(a, n); const b = new T.BufferAttribute(a, n); b.isInstancedBufferAttribute = true; b.meshPerAttribute = 1; return b; };
const { hypot, sin, cos, floor, min, max, PI } = Math;
// [BLDG-A] V61 ground difference over the forecourt corners and middle: a new forecourt drawn up to NEW_SLOPE m, a drawn one kept up to KEEP_SLOPE m
export const NEW_SLOPE = 1.6, KEEP_SLOPE = 2.4;

// 상자(가운데 x, 바닥 y, 가운데 z, 크기, 색, 부분)
function box(G, x, y, z, sx, sy, sz, col, part) {
  const X = [x - sx / 2, x + sx / 2], Y = [y, y + sy], Z = [z - sz / 2, z + sz / 2], v = (i, j, k) => [X[i], Y[j], Z[k]];
  const quad = (a, b, c, d) => { G.p.push(...a, ...b, ...c, ...a, ...c, ...d); for (let k = 0; k < 6; k++) { G.c.push(...col); G.k.push(part); } };
  quad(v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)); quad(v(1, 0, 0), v(0, 0, 0), v(0, 1, 0), v(1, 1, 0));
  quad(v(1, 0, 1), v(1, 0, 0), v(1, 1, 0), v(1, 1, 1)); quad(v(0, 0, 0), v(0, 0, 1), v(0, 1, 1), v(0, 1, 0));
  quad(v(0, 1, 1), v(1, 1, 1), v(1, 1, 0), v(0, 1, 0)); quad(v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1));
}
// 바퀴: x축 8각 기둥(가운데 x, 축 높이 r, z, 반지름, 폭)
function wheel(G, x, z, r, w, part) {
  const T = [0.05, 0.05, 0.055], H = [0.5, 0.5, 0.52], n = 8, ring = s => Array.from({ length: n }, (_, i) => [x + s * w / 2, r + r * sin(i / n * 2 * PI), z + r * cos(i / n * 2 * PI)]);
  const A = ring(-1), B = ring(1), tri = (a, b, c, col) => { G.p.push(...a, ...b, ...c); for (let k = 0; k < 3; k++) { G.c.push(...col); G.k.push(part); } };
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(A[i], A[j], B[j], T); tri(A[i], B[j], B[i], T); }
  const hub = s => [x + s * (w / 2 + 0.01), r, z];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(hub(1), B[i], B[j], H); tri(hub(-1), A[j], A[i], H); }
}
// 앞마당 세트(20 x 14 m): 콘크리트 판(땅 기울기를 덮게 1.2 m 아래까지), 차선 페인트 띠, 지붕 15 x 9 m(밑면 5 m, 회색 띠 + 흰 윗면), 기둥 4,
// 섬 2줄(x = ±2, 길이 6 m), 섬마다 주유기 2(회백 몸체, 짙은 화면, 호스 걸이)
export const SLOT = [[-3.9, 0], [3.9, 0], [0, -2.6], [0, 2.6]];
// [BLDG-A] V58 the SLOT indices the standing cars of a station take (car bits cb: count cb & 3, first (cb >> 2) & 3, second (cb >> 4) & 3),
//   the same rule as update() below; public/traffic-ext/lot-gates.js keeps its moving cars to the pump lanes these leave free
export const staticSlots = cb => [(cb >> 2) & 3, (cb >> 4) & 3].slice(0, cb & 3);
function forecourt(G) {
  const C = [0.42, 0.42, 0.4], L = [0.75, 0.75, 0.72], W = [0.88, 0.88, 0.86], B = [0.3, 0.31, 0.33], P = [0.78, 0.79, 0.8], D = [0.05, 0.06, 0.08], I = [0.55, 0.55, 0.53];
  box(G, 0, -1.2, 0, 14, 1.32, 20, C, 0);
  for (const x of [-5.6, 5.6]) box(G, x, 0.12, 0, 0.15, 0.005, 18, L, 0);
  box(G, 0, 5.0, 0, 9.2, 0.55, 15.2, B, 0); box(G, 0, 5.55, 0, 9, 0.25, 15, W, 0); box(G, 0, 4.98, 0, 8.6, 0.03, 14.6, W, 0);
  for (const x of [-2, 2]) for (const z of [-4.5, 4.5]) box(G, x, 0, z, 0.45, 5.0, 0.45, P, 0);
  for (const x of [-2, 2]) {
    box(G, x, 0.12, 0, 1.0, 0.2, 6.4, I, 0);
    for (const z of [-1.6, 1.6]) { box(G, x, 0.32, z, 0.55, 1.55, 0.85, P, 0); for (const s of [-1, 1]) { box(G, x + s * 0.28, 1.15, z, 0.02, 0.35, 0.55, D, 0); box(G, x + s * 0.28, 0.7, z + 0.3, 0.06, 0.25, 0.08, D, 0); } box(G, x, 1.87, z, 0.6, 0.12, 0.9, B, 0); }
  }
}
// 승용차(약 4.5 m): 흰 몸체(인스턴스 색), 짙은 유리 캐빈, 바퀴 4. 앞 = +z
function car(G) {
  const W = [1, 1, 1], D = [0.06, 0.07, 0.09], K = [0.12, 0.12, 0.13];
  box(G, 0, 0.3, 0, 1.78, 0.62, 4.5, W, 1); box(G, 0, 0.92, -0.25, 1.55, 0.55, 2.3, W, 1);
  box(G, 0, 0.95, 0.92, 1.45, 0.45, 0.04, D, 1); box(G, 0, 0.95, -1.42, 1.45, 0.42, 0.04, D, 1); for (const s of [-1, 1]) box(G, s * 0.785, 0.97, -0.25, 0.02, 0.4, 2.0, D, 1);
  box(G, 0, 0.22, 2.24, 1.7, 0.2, 0.06, K, 1); box(G, 0, 0.22, -2.24, 1.7, 0.2, 0.06, K, 1);
  for (const s of [-1, 1]) { wheel(G, s * 0.8, 1.4, 0.32, 0.22, 1); wheel(G, s * 0.8, -1.4, 0.32, 0.22, 1); }
}
// 길가 전기차 충전 칸(상표,글자 없음): 콘크리트 판, 초록 칸 페인트 + 흰 선, 칸마다 충전기(흰 몸체, 청록 띠, 짙은 화면, 선), 차 막이, 표지 기둥(청록 판, 글자 없음).
//   모델 +x = 길 쪽, 칸은 길에 직각(차는 길에서 들어와 앞이 충전기 쪽 −x). 2칸: 길 방향 6 x 깊이 7 m(부분 2), 4칸: 11 x 7.5 m + 외팔 지붕(부분 3)
export const EV_CAR_X = -0.25;
export const EV_BAYS = { 2: [-1.4, 1.4], 3: [-3.9, -1.3, 1.3, 3.9] }, EV_HALF = { 2: [3, 3.5], 3: [5.5, 3.75] };
function evBays(G, part) {
  const C = [0.42, 0.42, 0.4], GR = [0.08, 0.3, 0.16], L = [0.85, 0.85, 0.82], P = [0.82, 0.83, 0.84], T = [0.03, 0.42, 0.42], D = [0.05, 0.06, 0.08], K = [0.15, 0.15, 0.16];
  const bays = EV_BAYS[part], [hl, hd] = EV_HALF[part];
  box(G, 0, -1.2, 0, hd * 2, 1.32, hl * 2, C, part);
  for (const z of bays) {
    box(G, 0.2, 0.12, z, 5.0, 0.006, 2.3, GR, part);
    box(G, -2.7, 0, z, 0.3, 0.15, 1.6, K, part);
    box(G, -3.1, 0.12, z + 0.55, 0.55, 1.55, 0.38, P, part); box(G, -3.1, 1.3, z + 0.55, 0.57, 0.14, 0.4, T, part); box(G, -2.83, 1.0, z + 0.55, 0.02, 0.3, 0.26, D, part); box(G, -2.95, 0.6, z + 0.8, 0.06, 0.6, 0.06, D, part);
  }
  for (let j = 0; j <= bays.length; j++) { const z = bays[0] - 1.3 + j * 2.6; box(G, 0.2, 0.12, z, 5.0, 0.007, 0.1, L, part); }
  box(G, hd - 0.4, 0, -hl + 0.3, 0.08, 2.5, 0.08, P, part); box(G, hd - 0.4, 2.05, -hl + 0.3, 0.04, 0.45, 0.45, T, part);
  if (part === 3) {
    // 외팔 지붕: 뒤 기둥 2, 지붕 x −3.6 ~ 0.8, 밑면 3.0 m, 윗면 짙은 판(태양광 판 모양)
    for (const z of [-4.6, 4.6]) box(G, -3.5, 0, z, 0.3, 3.2, 0.3, P, part);
    box(G, -1.4, 3.0, 0, 4.4, 0.25, 10.4, P, part); box(G, -1.4, 3.25, 0, 4.2, 0.06, 10.2, [0.04, 0.06, 0.12], part); box(G, 0.82, 2.95, 0, 0.06, 0.3, 10.4, T, part);
  }
}
// 파일 읽기: 'FUEL', 11 B씩 [x, z, 방향, 차 비트, 크기 비트] → D개씩 [x, z, 방향, 차 비트, 길이 축척, 깊이 축척, 종류(0 주유소, 2 충전 2칸, 3 충전 4칸 지붕)]
//   크기 바이트 비트 3 = 충전소(public/data/fuel-osm.bin, scripts/bake-regional-osm-fuel.mjs), 비트 0 = 4칸 지붕형. 충전소는 축척 1
export const D = 7;
export function decodeFuel(b) {
  const v = new DataView(b); if (v.getUint32(0, true) !== 0x4c455546) return null;
  const n = v.getUint32(8, true), s = new Float32Array(n * D);
  for (let i = 0; i < n; i++) { const o = 12 + i * 11, k = v.getUint8(o + 10); s[i * D] = v.getInt32(o, true) / 10; s[i * D + 1] = v.getInt32(o + 4, true) / 10; s[i * D + 2] = v.getUint8(o + 8) * PI / 128; s[i * D + 3] = v.getUint8(o + 9); const ev = k & 8; s[i * D + 4] = ev ? 1 : k & 1 ? 0.8 : 1; s[i * D + 5] = ev ? 1 : (14 - 2 * (k >> 1 & 3)) / 14; s[i * D + 6] = ev ? (k & 1 ? 3 : 2) : 0; }
  return { n, s };
}

// url, name, key: 두 번째 묶음(createOsmFuelStations: OSM 주유소 더 + 충전소)
export function createFuelStations({ THREE, scene, assetUrl, url = 'data/fuel-stations.bin', name = 'fuel-stations', key = 'fuelStations' }) {
  const api = { stations: 0, shown: [0, 0], update() {}, dispose() {} };
  let disposed = false, data = null; const grid = new Map();
  fetch(assetUrl(url)).then(r => (r.ok ? r.arrayBuffer() : null)).then(b => {
    if (disposed || !b) return; data = decodeFuel(b); if (!data) return; api.stations = data.n;
    for (let i = 0; i < data.n; i++) { const k = floor(data.s[i * D] / 1000) + ',' + floor(data.s[i * D + 1] / 1000); (grid.get(k) || grid.set(k, []).get(k)).push(i); }
  }).catch(e => console.warn('[fuel-stations]', e));

  const G = { p: [], c: [], k: [] }; forecourt(G); car(G); evBays(G, 2); evBays(G, 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(G.c, 3)); geo.setAttribute('aPart', new THREE.Float32BufferAttribute(G.k, 1));
  geo.computeVertexNormals();
  const NS = 40, CAP = NS + 80, kindA = iba(THREE, new Float32Array(CAP), 1);
  geo.setAttribute('iKind', kindA);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05 });
  mat.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPart;\nattribute float iKind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nif (abs(aPart - iKind) > .5) transformed = vec3(0.);');
  };
  mat.customProgramCacheKey = () => 'fuel-st-part';
  const mesh = new THREE.InstancedMesh(geo, mat, CAP);
  mesh.name = name; mesh.count = 0; mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = iba(THREE, new Float32Array(CAP * 3).fill(1), 3);
  scene.add(mesh);
  // 차 색: 흰색, 은색, 검정, 짙은 회색, 파랑, 빨강, 흰색, 은색 (선형 색, 흔한 차 색 비율 근사)
  const CAR = [[0.85, 0.85, 0.85], [0.5, 0.52, 0.54], [0.03, 0.03, 0.035], [0.18, 0.19, 0.2], [0.06, 0.12, 0.35], [0.45, 0.04, 0.04], [0.82, 0.82, 0.8], [0.6, 0.61, 0.62]];
  const QE = new THREE.Quaternion(), QR = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -PI / 2);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);
  let near = [], lx = NaN, lz = NaN, tSel = 0;
  const ground = (x, z) => { const Gm = globalThis.__game; return Gm?.streamer?.hasTerrainAt?.(x, z) && Gm.heightAt ? Gm.heightAt(x, z) : null; };
  api.update = (dt, P, tod) => {
    if (!data || !P) return;
    tSel -= dt;
    if (tSel <= 0 || hypot(P.x - lx, P.z - lz) > 40) {
      tSel = 1; lx = P.x; lz = P.z; const cand = [];
      for (let a = floor(P.x / 1000) - 2; a <= floor(P.x / 1000) + 2; a++) for (let b = floor(P.z / 1000) - 2; b <= floor(P.z / 1000) + 2; b++) for (const i of grid.get(a + ',' + b) || []) { const d = hypot(data.s[i * D] - P.x, data.s[i * D + 1] - P.z); if (d < 1500) cand.push([d, i]); }
      // [BLDG-A] V61 keep what is drawn (gpu-a shots-1213-q 1: the Dongdaegu canopy and pumps came and went between shots while its
      //   moving cars stayed): a forecourt drawn now stays while a ground sample is missing for a moment (terrain tile reloading: its last
      //   height kept) and up to KEEP_SLOPE m of ground difference; a new one still needs every sample and NEW_SLOPE m
      const was = new Map(near.map(([, i, y]) => [i, y]));
      cand.sort((p, q) => p[0] - q[0]); near = [];
      for (const [d, i] of cand) {
        if (near.length >= NS) break;
        const s = data.s, x = s[i * D], z = s[i * D + 1], yaw = s[i * D + 2], fx = sin(yaw), fz = cos(yaw), kd = s[i * D + 6], hl = kd ? EV_HALF[kd][0] : 10 * s[i * D + 4], hd = kd ? EV_HALF[kd][1] : 7 * s[i * D + 5];
        // 네 귀와 가운데 땅 높이(모델 +x = (fz, -fx))
        const hs = [[0, 0], [hd, hl], [hd, -hl], [-hd, hl], [-hd, -hl]].map(([a, c]) => ground(x + fz * a + fx * c, z - fx * a + fz * c));
        const y0 = was.get(i);
        if (hs.some(h => h === null)) { if (y0 !== undefined) near.push([d, i, y0]); continue; }
        const lo = min(...hs), hi = max(...hs); if (hi - lo > (y0 === undefined ? NEW_SLOPE : KEEP_SLOPE)) continue;
        near.push([d, i, hs.reduce((a, b) => a + b, 0) / 5]);
      }
    }
    let n = 0, nc = 0; const day = tod !== 'night';
    for (const [d, i, y] of near) {
      const s = data.s, x = s[i * D], z = s[i * D + 1], yaw = s[i * D + 2], sl = s[i * D + 4], sd = s[i * D + 5], cb = s[i * D + 3], kd = s[i * D + 6];
      Q.setFromAxisAngle(Y, yaw); V.set(x, y, z); Sc.set(sd, 1, sl); M.compose(V, Q, Sc); mesh.setMatrixAt(n, M); kindA.setX(n, kd); mesh.instanceColor.setXYZ(n, 1, 1, 1); n++;
      if (!day || d > 600) continue;
      const fx = sin(yaw), fz = cos(yaw);
      // 충전 칸: 차 가운데 x EV_CAR_X(차 앞 끝 −2.5 m, 차 막이 −2.55 바로 앞), 앞(모델 +z)이 −x(충전기)를 보게 −90° 돌림
      if (kd) {
        const bays = EV_BAYS[kd];
        QE.copy(Q).multiply(QR);
        for (let c = 0; c < (cb & 3); c++) {
          const az = bays[(c ? cb >> 4 & 3 : cb >> 2 & 3) % bays.length], ax = EV_CAR_X, col = CAR[((cb >> 6) * 3 + c * 5 + i) & 7];
          V.set(x + fz * ax + fx * az, y + 0.12, z - fx * ax + fz * az); M.compose(V, QE, ONE); mesh.setMatrixAt(n, M); kindA.setX(n, 1); mesh.instanceColor.setXYZ(n, col[0], col[1], col[2]); n++; nc++;
        }
        continue;
      }
      for (let c = 0; c < (cb & 3); c++) {
        const [lx0, lz0] = SLOT[c ? cb >> 4 & 3 : cb >> 2 & 3], ax = lx0 * sd, az = lz0, col = CAR[((cb >> 6) * 3 + c * 5 + i) & 7];
        V.set(x + fz * ax + fx * az, y + 0.12, z - fx * ax + fz * az); M.compose(V, Q, ONE); mesh.setMatrixAt(n, M); kindA.setX(n, 1); mesh.instanceColor.setXYZ(n, col[0], col[1], col[2]); n++; nc++;
      }
    }
    api.shown = [near.length, nc]; api.near = near;
    mesh.count = n; mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; kindA.needsUpdate = true;
  };
  api.mesh = mesh;
  // [BLDG-A] V58 the forecourts drawn now (terrain there, ground flat enough), for the moving cars (src/traffic/index.js, lot-gates.js):
  //   [{ key, x, z, yaw, sl, sd, cb, y }], pump stations only (EV bays left out)
  api.drawn = () => (data ? near.filter(([, i]) => !data.s[i * D + 6]).map(([, i, y]) => ({ key: name + ':' + i, x: data.s[i * D], z: data.s[i * D + 1], yaw: data.s[i * D + 2], sl: data.s[i * D + 4], sd: data.s[i * D + 5], cb: data.s[i * D + 3], y })) : []);
  api.dispose = () => { disposed = true; scene.remove(mesh); geo.dispose(); mat.dispose(); };
  if (globalThis.__game) globalThis.__game[key] = api;
  return api;
}
// 두 번째 묶음: OSM 주유소 더 + 길가 전기차 충전 칸(public/data/fuel-osm.bin), 같은 기하,재질 코드, 메시 이름 fuel-stations-osm(draw call +1, 근처에 있을 때만)
export const createOsmFuelStations = o => createFuelStations({ ...o, url: 'data/fuel-osm.bin', name: 'fuel-stations-osm', key: 'fuelStationsOsm' });
