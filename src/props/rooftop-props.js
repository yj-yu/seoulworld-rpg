// Push 7..12: 서울 옥상,입면,도로,보도,따릉이,공원,문주,빌라현관 통합 인스턴서
import * as THREE from '../three-ns.js';
import { assetUrl, pointInPoly } from '../streamer.js';
import { loadGlbGeometries } from '../glb-lite.js';
import { createGuideSigns, createRoofBillboards, createAptNumbers, createBridgeNames, createTowerNames } from './guide-signs.js';
import { SEOUL_HERO_LANDMARKS, heroLandmarkExclusion, inHeroLandmarkExclusion } from '../districts.js';
const { abs: Mabs, max: Mmax, min: Mmin, hypot: Mhypot, sin: Msin, cos: Mcos, atan2: Matan2 } = Math; // [BLDG-A36b,A39 atan2 추가] Math 별칭(같은 내장 함수,상수, 출력 동일, gzip 절감)

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const d2 = (a, b, c, d) => (a - c) ** 2 + (b - d) ** 2;
const segD = (x, z, a, b, c, d) => {
  const dx = c - a, dz = d - b, L = dx * dx + dz * dz, t = L ? clamp(((x - a) * dx + (z - b) * dz) / L, 0, 1) : 0;
  return Mhypot(x - a - t * dx, z - b - t * dz);
};
const inRect = (P, cx, cz, ux, uz, hx, hz, edge) => {
  if (!pointInPoly(cx, cz, P)) return 0;
  for (let k = 0; k < 4; k++) {
    const a = k & 1 ? hx : -hx, b = k & 2 ? hz : -hz;
    if (!pointInPoly(cx + a * ux - b * uz, cz + a * uz + b * ux, P)) return 0;
  }
  if (edge) for (let n = P.length >> 1, i = 0, j = n - 1; i < n; j = i++)
    if (segD(cx, cz, P[j * 2], P[j * 2 + 1], P[i * 2], P[i * 2 + 1]) < hx + .4) return 0;
  return 1;
};

export function createRooftopProps({ scene, manifest, heightAt, streamer, coll, isLowSpec }) {
  const { lat, lon, kx, kz } = manifest.origin;
  const toX = v => (v - lon) * kx, toZ = v => (lat - v) * kz;
  const lms = SEOUL_HERO_LANDMARKS.map(l => heroLandmarkExclusion(l, toX, toZ));
  const zones = (manifest.zones || []).map(z => z.poly).filter(p => p?.length > 5);
  const streams = [], guide = createGuideSigns(() => meshes[7], toX, toZ), gInfo = [], roofBb = createRoofBillboards(() => meshes[19]), aptN = createAptNumbers(scene, heightAt), brN = createBridgeNames(scene), twN = createTowerNames(scene, heightAt), bInfo = [], sNames = [];

  let meta = { files: [], obstacles: {}, frag: '' }; // fac,swY,gr,shade,kit,offs는 빌드 모듈(scripts/lib/street-props-place.mjs)만 씀
  const uN = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: .85 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uN = uN;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vLY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLY=position.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uN;varying float vLY;')
      .replace('#include <emissivemap_fragment>', meta.frag || '#include <emissivemap_fragment>');
  };

  const meshes = [];
  const obstacles = [], bk = [], ix = new Set(); // bk: 빌드 단계 배치 행, ix: 아직 안 받은 행 있는 1km 타일 키(chunks/bake-tiles.json)
  let ready = 0, disposed = 0, nf = 0, lastC = -1, lastA = -1, lastX = 1e9, lastZ = 1e9, dtSum = 9, avT = 9;
  const m4 = new THREE.Matrix4(), scl = new THREE.Vector3();

  const getJ = async (url, apply) => {
    try {
      const response = await fetch(url);
      if (response.ok && !disposed) {
        const rows = await response.json();
        if (!disposed && Array.isArray(rows)) rows.forEach(apply);
      }
    } catch (error) {
      if (!disposed) console.warn('[rooftop props] optional data load failed', url, error);
    }
  };
  const readyPromise = (async () => {
    try {
      const r = await fetch('data/rooftop-props-meta.json');
      if (r.ok && !disposed) {
        const d = await r.json();
        if (d && Array.isArray(d.files)) meta = d;
      }
    } catch (error) {
      if (!disposed) console.warn('[rooftop props] meta load failed', error);
    }
    if (disposed) return;
    meshes.length = meta.files.length;
    meshes.fill(null);
    await Promise.all([
      ...meta.files.map((f, i) => loadGlbGeometries(assetUrl(`models/${f}.glb`)).then(l => {
        const [g, ...unused] = Object.values(l);
        unused.forEach(geometry => geometry.dispose());
        if (!g) return;
        if (disposed) return g.dispose();
        // 빌라 현관 캐노피 사선 지지대 2개(모델 정점 32개: |x| ≈ 1.28, 높이 2.48~3.08, 벽에서 0.42~1.18m, 이 조건에 드는 정점은 막대뿐, 검사로 확인)의 높이를 2.5m 기준 절반으로:
        //   위 끝(벽돌 기둥 앞면 z 0.44, 높이 3.06) → 2.78, 아래 끝(캐노피 윗면 안 2.5)은 그대로. 깊이 축소(C81b, 최소 0.5배)에서도 기둥 앞면,캐노피와 함께 줄어 붙어 있고 기울기 21°(1배)~38°(0.5배), 축소 시 거의 수직으로 솟던 막대 수정. 위 끝은 띠돌림(2.45~2.67m) 위
        if (i == 17) for (let a = g.attributes.position.array, v = 0; v < a.length; v += 3) if (Mabs(Mabs(a[v]) - 1.28) < .03 && a[v + 1] > 2.47 && a[v + 2] > .4) a[v + 1] = 1.25 + a[v + 1] / 2;
        const im = new THREE.InstancedMesh(g, mat, i == 17 ? 400 : 200); // 빌라 현관(17)만 상한 400, C82*C83로 편의점,차양 자리가 현관으로 바뀌어 밀집 다세대 지역(망원,성북)에서 200을 넘음. 아래 상한 검사는 버퍼 크기(instanceMatrix.count)로
        im.name = f; im.count = 0; im.frustumCulled = true; im.visible = false;
        scene.add(meshes[i] = im);
      }, () => {})),
      // 빌드 단계 배치 행 [slot, x, y, z, yaw, sx?, sy?, sz?], 부팅 manifest 밖 별도 파일 chunks/bake.json(청크 데이터와 같은 자산 경로 assetUrl, rooftop-props는 로딩 화면 뒤에 생성), 실패하면 getJ가 조용히 무시
      // 행은 1km 타일 파일 chunks/bake_{tx}_{tz}.json(rebuild에서 받음), 여기선 행 있는 타일 키 목록만(빈 타일 요청 0 → 404 없음)
      getJ(assetUrl('chunks/bake-tiles.json'), k => ix.add(k)),
      getJ('data/seoul-streams.json', k => [k.s, k.l].forEach((a, gi) => a.forEach(([la, lo, y]) => streams.push([38 + gi, toX(lo), toZ(la), y])))),
      getJ('data/seoul-markets.json', k => [k.a, k.m, k.s].forEach((a, gi) => a.forEach(([la, lo, y]) => streams.push([40 + gi, toX(lo), toZ(la), y])))),
      getJ('data/seoul-community-props.json', k => meta.ck?.forEach((c, gi) => k[c]?.forEach(([la, lo, y, o = 0]) => streams.push([43 + gi, toX(lo), toZ(la), y, o])))),
    ]);
    ready = !disposed; lastC = -1;
  })();

  // 놓기는 그림자 배열(shM, 칸 수 shN)에 먼저 쓰고, 다 되면 한 프레임에 복사해 바꾼다(행렬 계산을 여러 프레임에 나눔)
  const shM = [], shN = [];
  const put = (obs, bis, i, x, y, z, yaw, sx = 1, sy = 1, sz = 1) => {
    const m = meshes[i];
    if (!m) return;
    const cap = m.instanceMatrix.count, n = shN[i] | 0;
    if (n >= cap) return;
    let A = shM[i]; if (!A || A.length !== cap * 16) A = shM[i] = new Float32Array(cap * 16);
    m4.makeRotationY(yaw).scale(scl.set(sx, sy, sz)).setPosition(x, y, z).toArray(A, n * 16); shN[i] = n + 1;
    i == 19 && bis.push({ x, y, z, yaw, s: sx });
    const boxes = meta.obstacles[i];
    if (!boxes) return;
    const e = m4.elements;
    for (const [cx, cz, hx, hz, h] of boxes) {
      const pts = [];
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let k = 0; k < 4; k++) {
        const u = cx + (k % 3 ? hx : -hx), v = cz + (k < 2 ? -hz : hz);
        const wx = x + e[0] * u + e[8] * v, wz = z + e[2] * u + e[10] * v;
        pts.push(wx, wz);
        x0 = Mmin(x0, wx); x1 = Mmax(x1, wx);
        z0 = Mmin(z0, wz); z1 = Mmax(z1, wz);
      }
      obs.push({ pts, x0, x1, z0, z1, top: y + h * sy });
    }
  };

  // 다시 놓기는 생성기: 계산은 프레임마다 4 ms씩 나눠 하고(놓을 자리는 S에 모음), 다 모이면 한 프레임에 한꺼번에 바꿔 넣는다(반쯤 놓인 모습 없음).
  //   글자판(옥상 광고판, 아파트 동 번호, 고층 이름)은 그다음 프레임들에 하나씩. 첫 배치와 브라우저가 아닌 곳(node 테스트)은 한 번에 끝까지.
  let gen = null, sliceT = 0;
  const over = () => performance.now() - sliceT > 4;
  function* rebuildGen(px, pz) {
    if (!ready) return;
    const S = [], stage = (...a) => S.push(a);
    gInfo.length = 0;
    let n19 = 0;
    const seen = new Set();
    sNames.length = 0; // 거리 소품은 빌드 단계로, 옥상 광고판용 상호 목록만 모음
    for (const g of streamer.root?.children || []) for (const c of g.children) c.userData.signInfo && sNames.push(...c.userData.signInfo);
    // 아래에서 보는 건물은 모두 플레이어 900 m 안이라, 그 밖의 캠퍼스 다각형은 미리 뺀다 (결과 같음, 건물마다 전 다각형을 돌던 비용 제거)
    const zN = []; zones.forEach(p => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = 0; i + 1 < p.length; i += 2) { const x = p[i], z = p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } if (x1 > px - 900 && x0 < px + 900 && z1 > pz - 900 && z0 < pz + 900) zN.push([p, x0, x1, z0, z1]); });
    const lN = lms.filter(l => Mabs(l.x - px) < 900 + l.r + (l.margin || 0) + 8 && Mabs(l.z - pz) < 900 + l.r + (l.margin || 0) + 8);
    const blk = (x, z, r = 8) => lN.some(l => inHeroLandmarkExclusion(l, x, z, r)) || zN.some(q => x >= q[1] && x <= q[2] && z >= q[3] && z <= q[4] && pointInPoly(x, z, q[0]));
    const allSegs = streamer.roadSegsAround?.(px, pz, 460, 5) || [];
    // 병합: 통합본 충돌체 목록엔 파라펫 띠(in),옥상 부속(옥탑방,물탱크 등, 둘 다 소속 건물 표식 bx 보유, streamer _gNum과 같은 기준)이 건물과 따로 들어 있음 → 동 루프에서 빼야 입면 소품(villa-stair-entry 등)이 띠마다 중복,200개 상한 선점하지 않음
    let it = 0;
    for (const list of [...coll.byChunk.values()]) for (const b of list) {
      if (!(++it & 15) && over()) yield;
      const P = b.pts;
      if (b.tank || b.ledge || b.bx !== undefined || !P || P.length < 6 || Mabs(P[0] - px) > 880 || Mabs(P[1] - pz) > 880) continue;
      const n = P.length >> 1;
      let cx = 0, cz = 0, bestL = 0, ux = 1, uz = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, x = P[i * 2], z = P[i * 2 + 1], ex = P[j * 2] - x, ez = P[j * 2 + 1] - z, L = Mhypot(ex, ez);
        cx += x; cz += z;
        if (L > bestL) { bestL = L; ux = ex / L; uz = ez / L; }
      }
      cx /= n; cz /= n;
      const d = Mhypot(cx - px, cz - pz);
      if (d > 850) continue;
      const bk = (cx | 0) * 1e5 + (cz | 0);
      // 에그옐로우 전용 옥상 프레임과 간판을 가리는 임의 광고판을 만들지 않는다.
      if (seen.has(bk) || blk(cx, cz) || Mabs(cx + 2282) < 1 && Mabs(cz - 9493) < 1) continue;
      seen.add(bk);

      const h = b.top - heightAt(cx, cz);
      if (h < 2.6) continue;
      const hv = Mabs(Msin(cx + cz * 7) * 997) % 1;

      if (b.ridge || h < 22) continue;
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (let i = 0; i < n; i++) {
        const u = P[i * 2] * ux + P[i * 2 + 1] * uz, v = -P[i * 2] * uz + P[i * 2 + 1] * ux;
        u0 = Mmin(u0, u); u1 = Mmax(u1, u); v0 = Mmin(v0, v); v1 = Mmax(v1, v);
      }
      let uS = u1 - u0, vS = v1 - v0;
      if (vS > uS) { [uS, vS] = [vS, uS]; [ux, uz] = [-uz, ux]; }
      const yaw = Matan2(-uz, ux);

      if (vS >= 10 && uS >= 18 && uS / vS >= 1.6 && h <= 92 && hv < .85) {
        const sX = clamp(uS * .032, .7, 2.2), sZ = clamp(vS * .064, .6, 1.5);
        if (inRect(P, cx, cz, ux, uz, 10 * sX, 5 * sZ, 0)) {
          stage(3, cx, b.top, cz, yaw, sX, clamp(.85 + sZ * .2, .95, 1.22), sZ); continue;
        }
      }
      if (d < 640 && h <= 65 && vS >= 8 && uS >= 12 && !b.pil && !(cx > -550 && cx < 420 && cz > -950 && cz < 400) && meshes[19] && n19 < 200 && (h < 34 ? hv < .45 : hv >= .72)) {
        const rs = clamp(uS * .046, .85, 1.32);
        let ry = yaw, fx = Msin(ry), fz = Mcos(ry);
        const ns = allSegs.find(s => s.w >= 10 && Mabs((s.ax + s.bx) * .5 - cx) < 70 && Mabs((s.az + s.bz) * .5 - cz) < 70);
        if (ns && ((ns.ax + ns.bx) * .5 - cx) * fx + ((ns.az + ns.bz) * .5 - cz) * fz < 0) { ry += Math.PI; fx = -fx; fz = -fz; }
        const off = Mmax(0, vS * .5 - 2.3 * rs), sx = cx + fx * off, sz = cz + fz * off;
        if (inRect(P, sx, sz, ux, uz, 4.8 * rs, 1.75 * rs, 0)) { stage(19, sx, b.top, sz, ry, rs, rs, rs); n19++; continue; }
        if (inRect(P, cx, cz, ux, uz, 4.8 * rs, 1.9 * rs, 1)) { stage(19, cx, b.top, cz, ry, rs, rs, rs); n19++; continue; }
      }
      if (h < 34 || vS < 14) continue;
      const s = clamp(vS * .058, .85, 2.1);
      if (inRect(P, cx, cz, ux, uz, 5 * s, 5 * s, 1))
        stage(((hv * 3 | 0) + (h >= 65 ? 2 : 0)) % 3,
          cx, b.top, cz, yaw + (hv * 4 | 0) * 1.57, s, clamp(.85 + s * .2, .95, 1.22), s);
    }

    // [BLDG-A48*A50] 빌드 단계 배치(chunks/bake.json 행, scripts/bake-props.mjs가 구움, 형식 .agent-shots/a48-format.md, 별도 파일):
    //   기존 배치를 다 끝낸 뒤 반경 400m 안 행만 put(기존 슬롯,장애물,결과 불변). 판정 코드는 빌드 스크립트에만, 런타임은 넣기만
    // 1km 타일 행(bk)은 update에서 받음([BLDG-A56], 아래 update 첫머리)
    // 가까운 순: 입면,도로변 소품도 bake 행이 되어 400m 안 행이 슬롯 상한(200, 현관 400)을 넘을 수 있음, 먼 행부터 빠지게
    if (over()) yield;
    // 거리는 한 번만 재서 정렬(같은 비교값, 안정 정렬이라 순서 같음)
    const bD = [];
    for (const r of bk) { const d = d2(r[1], r[3], px, pz); if (d < 16e4) bD.push([d, r]); }
    bD.sort((a, b) => a[0] - b[0]);
    for (const e of bD) S.push(e[1]);
    if (over()) yield;
    // 문형 안내표지판(guide-signs) 행선지: 갠트리(7)도 bake 행이라 행에서 위치,방향,폭 배율을 받음(옛 런타임 gInfo와 같은 값)
    for (const r of bk) r[0] == 7 && d2(r[1], r[3], px, pz) < 16e4 && gInfo.push({ x: r[1], y: r[2], z: r[3], yaw: r[4], sx: r[5] ?? 1 });
    let si = 0;
    for (const [sl, x, z, yaw, o = 0] of streams) {
      if (!(++si & 63) && over()) yield;
      if (d2(x, z, px, pz) > 302500 || !meshes[sl]) continue;
      const r = meta.cr[sl - 38], c = Mcos(yaw) * r, s = Msin(yaw) * r, h0 = heightAt(x, z), h1 = heightAt(x + c, z - s), h2 = heightAt(x - c, z + s);
      stage(sl, x, (sl > 42 ? Mmin(h0, h1, h2) - .015 : Mmin(Mmax(h0, h1, h2), Mmin(h0, h1, h2) + .25)) + o, z, yaw);
    }
    // 행렬,장애물은 여러 프레임에 걸쳐 그림자 배열에 만들고, 바꿔 넣기는 한 프레임에 복사로(반쯤 놓인 모습 없음)
    yield 1;
    shN.length = 0;
    const obS = [], biS = [];
    let k = 0;
    for (const a of S) { if (!(++k & 63) && over()) yield; put(obS, biS, ...a); }
    yield 1;
    obstacles.length = 0; for (const o of obS) obstacles.push(o);
    bInfo.length = 0;
    meshes.forEach((m, i) => {
      if (!m) return;
      const n = Mmin(shN[i] | 0, m.instanceMatrix.count);
      m.count = n; if (n) m.instanceMatrix.array.set(shM[i].subarray(0, n * 16));
      m.instanceMatrix.needsUpdate = true; if (n) m.computeBoundingSphere();
    });
    guide.update(gInfo.splice(0));
    lastX = px; lastZ = pz;
    const bi = biS, sn = sNames.slice();
    yield 1; roofBb.update(bi, sn);
    yield 1; aptN.update(px, pz);
    yield 1; twN.update(px, pz);
  }
  const rebuild = (px, pz, sync) => { gen = rebuildGen(px, pz); step(sync); };
  function step(sync) {
    sliceT = performance.now();
    while (gen) { const r = gen.next(); if (r.done) { gen = null; break; } if (!sync) break; }
  }

  return {
    readyPromise,
    get busy() { return nf + (ready && lastC < 0 && !isLowSpec?.()) + !!gen; }, // 촬영 대기(main shot): 받는 중인 타일 수 + 도착 뒤 아직 안 한 rebuild
    update(dt, p, tod) {
      if (!p) return;
      // 플레이어 ±500m 상자가 걸치는 1km 타일(항상 2×2)을 처음 한 번만 받음(ix에서 지움, 색인에 없는 빈 타일은 요청 0).
      // 500m: put 반경 400m를 덮음(옛 런타임 소품 간격 판정 far(bikes) 440m는 빌드 단계 scripts/bake-street-props.mjs로)
      // gpu-a b76: 요청이 rebuild(0.75초 간격 제한) 안에 있어 순간이동,로딩 뒤 요청이 늦고, 도착 뒤에도 다시 0.75초를 기다려 운동장 판,시계탑,소화전,봉투가
      //   0.8~2.3초 비었다 튀어나옴 → 매 프레임(색인 도착,GLB 준비 전에도) 요청하고, 도착하면 간격 제한 없이 다음 update에 rebuild(dtSum = 9)
      for (const a of [-500, 0, 500]) for (const c of [-500, 0, 500]) { const k = Math.floor((p.x + a) / 1e3) + '_' + Math.floor((p.z + c) / 1e3); ix.delete(k) && (nf++, getJ(assetUrl(`chunks/bake_${k}.json`), r => bk.push(r)).then(() => --nf || (dtSum = 9, lastC = -1))); }
      // 받는 중 타일이 0이 될 때 한 번만 rebuild, 타일 경계에서 2~3개가 거의 함께 오면 rebuild가 연달아 2~3번 돌던 것(A5cq nit 3)
      if (!ready) return;
      const low = isLowSpec?.();
      if (!low) {
        const c = streamer.committedCount;
        dtSum += dt;
        // [BLDG-B] the spot and stop count (two whole-scene name searches and a walk over every chunk group) runs every 0.75 s, not every
        // frame (dtSum only resets on a rebuild, so it stayed past 0.75 between rebuilds; perf check 1212: about 5 % of the world step).
        // A change is seen within 0.75 s; a rebuild for new chunks or a move counts first, so lastA is current
        let av = lastA; avT += dt;
        const mv = Mhypot(p.x - lastX, p.z - lastZ) > 140;
        if (dtSum > .75 && (avT > .75 || c != lastC || mv)) { avT = 0; let sgN = 0; for (const g of streamer.root?.children || []) for (const o of g.children) o.userData.spots && sgN++; av = sgN * 7 + (scene.getObjectByName('bus-stops')?.count || 0) + (scene.getObjectByName('seoul-metro-network') ? 1000 : 0); }
        if (dtSum > .75 && (c != lastC || av != lastA || mv)) {
          lastC = c; lastA = av; dtSum = 0; rebuild(p.x, p.z, lastX > 1e8 || !globalThis.requestAnimationFrame);
        } else if (gen) step(!globalThis.requestAnimationFrame);
        uN.value = tod == 'night' ? 1 : tod == 'sunset' ? .65 : 0;
      }
      meshes.forEach(m => m && (m.visible = !low && m.count > 0));
      coll.propObstacles = low ? null : obstacles;
    },
    dispose() {
      if (disposed) return;
      disposed = 1; ready = 0; gen = null;
      if (coll.propObstacles == obstacles) coll.propObstacles = null;
      obstacles.length = 0;
      meshes.forEach((m, i) => m && (scene.remove(m), m.geometry.dispose(), m.dispose(), meshes[i] = null));
      guide.dispose(); roofBb.dispose(); aptN.dispose(); brN.dispose(); twN.dispose();
      mat.dispose();
    },
  };
}
