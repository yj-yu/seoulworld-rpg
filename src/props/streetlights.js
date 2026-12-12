// 서울 보도 가로등 + 야간 발광, 상세 Near 간선도로 보도 스냅, 추가 Draw Call ≤ 2
import * as THREE from '../three-ns.js';
import { pointInPoly } from '../streamer.js';
import { SEOUL_HERO_LANDMARKS, heroLandmarkExclusion, inHeroLandmarkExclusion, TIME_MACHINE_RECONSTRUCTIONS } from '../districts.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createStreetlightPlacementScratch, placeStreetlights, placeStreetlightsSteps } from './streetlight-placement.js';
import { warmHidden } from '../zero-hitch.js';

export { placeStreetlights };

const { abs: Mabs, max: Mmax, min: Mmin, hypot: Mhypot, cos: Mcos, sin: Msin, exp: Mexp, floor: Mfloor, PI } = Math;
const TOD_GLOW = { sunset: 0.6, night: 1 }, TEE_ARM = 0.5; // T 자형 한쪽 팔 길이 = 도로용 팔 길이 × TEE_ARM
const POOL_EDGE = Array.from({ length: 8 }, (_, i) => [Mcos(i * PI / 4), Msin(i * PI / 4)]);

let TM = {};
export const setTrafficMeta = m => { if (m) TM = m; };
export const getTrafficMeta = () => TM;
export const patchShader = (s, pairs) => pairs.reduce((a, [k, v]) => a.replace(`#include <${k}>`, v), s);

export function colorPart(g, x, y, z, rgb, kind) {
  g.translate(x, y, z);
  if (kind === undefined) g.deleteAttribute('uv');
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) col[i] = rgb[i % 3];
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (kind !== undefined) g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1));
  return g;
}

export function makePoolMat(uGlow, rgb, fragBody) {
  return new THREE.ShaderMaterial({
    uniforms: { uGlow, uColor: { value: new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2]) } },
    vertexShader: TM.poolVert || 'void main(){gl_Position=vec4(0.);}',
    fragmentShader: `uniform float uGlow;uniform vec3 uColor;varying vec2 vP;varying vec3 vW;void main(){${fragBody || 'discard;'}\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}

// tee: 팔,등기구,LED(기둥 축에서 벗어난 부재)를 반대쪽에도 달아 양쪽으로 비추는 T 자형. 같은 부재 정의(traffic-meta.json)에서 파생한다.
function buildPoleGeometry(tee) {
  if (!TM.poleParts) return new THREE.BoxGeometry(1, 1, 1);
  const C = TM.polePal, arm = q => q[5] ? q.map((v, i) => i === 5 || (i === 1 && Mabs(q[1] - 2 * q[5]) < 1e-6) ? v * TEE_ARM : v) : q; // 팔(폭 = 2 × 중심 거리)과 그 끝 부재를 안쪽으로 당긴다
  const src = tee ? [...TM.poleParts.map(arm), ...TM.poleParts.filter(q => q[5]).map(q => arm(q).map((v, i) => i === 5 ? -v : v))] : TM.poleParts;
  const parts = src.map(([cyl, a, b, c, d, x, y, z, ci]) =>
    colorPart(cyl ? new THREE.CylinderGeometry(a, b, c, d) : new THREE.BoxGeometry(a, b, c), x, y, z, C[ci]));
  const merged = mergeGeometries(parts, false);
  parts.forEach(g => g.dispose());
  return merged;
}

export function createPropBlocker({ manifest, streamer, coll }) {
  const { lat, lon, kx, kz } = manifest.origin;
  const toX = v => (v - lon) * kx, toZ = v => (lat - v) * kz;
  const lms = SEOUL_HERO_LANDMARKS.map(l => heroLandmarkExclusion(l, toX, toZ));
  // 캠퍼스 다각형은 상자 먼저 보고 안일 때만 점-다각형 검사
  const camps = (manifest.zones || []).map(z => z.poly).filter(p => p?.length >= 6).map(p => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Mmin(a, p[i]); b = Mmax(b, p[i]); c = Mmin(c, p[i + 1]); d = Mmax(d, p[i + 1]); } return [p, a, b, c, d]; });
  const gates = TIME_MACHINE_RECONSTRUCTIONS.map(g => ({ x: toX(g.lon), z: toZ(g.lat) }));
  const probe = { x: 0, z: 0 };
  // lit: 캠퍼스 존이 내준 간선 차도의 가로등. 캠퍼스 경계 안이라는 이유로는 막지 않는다.
  return (x, z, c = 0.45, lit = false) => {
    if (!streamer.hasTerrainAt(x, z) || lms.some(l => inHeroLandmarkExclusion(l, x, z, c)) ||
        (!lit && camps.some(([p, a, b, c, d]) => x >= a && x <= b && z >= c && z <= d && pointInPoly(x, z, p))) || gates.some(g => Mabs(x - g.x) < 14 && Mabs(z - g.z) < 6)) return true;
    probe.x = x; probe.z = z;
    return coll.hits ? coll.hits(probe, Mmax(0.45, c)) : !!coll.push(probe, Mmax(0.45, c));
  };
}

export function createTiltPool({ streamer, heightAt, coverAt }) {
  const m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3();
  const pos = new THREE.Vector3(), scl = new THREE.Vector3(), smp = new THREE.Vector3();
  const qT = new THREE.Quaternion(), qY = new THREE.Quaternion(), q = new THREE.Quaternion();
  return (x, z, yaw, e, lift, rx, rz, pts, tol, dy = 0) => {
    if (!streamer.hasTerrainAt(x + e, z) || !streamer.hasTerrainAt(x - e, z) ||
        !streamer.hasTerrainAt(x, z + e) || !streamer.hasTerrainAt(x, z - e)) return null;
    nrm.set(-(heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), 1, -(heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e)).normalize();
    qT.setFromUnitVectors(up, nrm); qY.setFromAxisAngle(up, yaw); q.multiplyQuaternions(qT, qY);
    pos.set(x, heightAt(x, z) + lift + dy, z);
    for (const [u, v] of pts) {
      smp.set(u * rx, 0, v * rz).applyQuaternion(q).add(pos);
      if (!streamer.hasTerrainAt(smp.x, smp.z) || coverAt(smp.x, smp.z) === 3 || Mabs(smp.y - lift - heightAt(smp.x, smp.z)) > tol) return null;
    }
    return m.compose(pos, q, scl.set(rx, 1, rz));
  };
}

// [BLDG-B] Light pools add up (additive blending): two lamps facing each other across a narrow road put two pools of the same size
// almost on top of each other, and that road reads twice as bright, blown out white (gpu-a 1213-t Daegu 3, Beomeo-dong 35.8605,128.6280:
// a c1 road 8 m wide, heads 5.4 m apart, pools 20 m by 30 m). poolOverlapDims gives each pool a brightness factor 1 / (1 + k), k the
// share of its light (the pool shader falloff, sampled on a 5 x 5 grid) that the other pools already put there, so a stack of pools
// sums to about one pool, and pools that do not overlap (along the road, or across a wide road) keep 1.
// pools: [{ x, z, yaw, rx, rz }] (centre, plane yaw, half sizes in m); returns a Float32Array of factors (at least POOL_DIM_MIN)
export const POOL_DIM_MIN = 0.4;
const poolFall = r2 => (r2 >= 1 ? 0 : (1 - r2) ** 2.2 * (0.28 + 0.72 / (1 + 7.5 * r2)));
// [BLDG-B] pool size for a lamp: the traffic-meta pool of its class sized for a road of that class (c1 about 17 m, c2 about 14 m); a
// narrower road steps down (c1 below 13 m takes the c2 pool, c2 below 10.5 m the default 7.5 x 10). gpu-a shots-1213-x Daegu
// Beomeo 35.8605,128.6280: a c1 road only 8 m wide with lamps on both sides every 32 m had 20 x 30 m pools that flooded the road and
// both pavements end to end, still blown white after the overlap factor. Lamps with no width (older callers) keep their class pool
export const POOL_MIN_W = { 1: 13, 2: 10.5 };
export function poolSize(c, w, pool = TM.pool) {
  let k = c;
  if (Number.isFinite(w)) { if (k === 1 && w < POOL_MIN_W[1]) k = 2; if (k === 2 && w < POOL_MIN_W[2]) k = 0; }
  return pool?.[k] || [7.5, 10, pool?.[c]?.[2] ?? 0.29];
}
export function poolOverlapDims(pools) {
  const n = pools.length, out = new Float32Array(n).fill(1), G = 32, grid = new Map();
  pools.forEach((p, i) => { const k = Mfloor(p.x / G) * 65536 + Mfloor(p.z / G); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  // local plane axes (the pool plane turned by yaw about +y): u = (cos, -sin), v = (sin, cos)
  const loc = (p, x, z) => { const c = Mcos(p.yaw), s = Msin(p.yaw), dx = x - p.x, dz = z - p.z; return ((dx * c - dz * s) / p.rx) ** 2 + ((dx * s + dz * c) / p.rz) ** 2; };
  for (let i = 0; i < n; i++) {
    const p = pools[i], R = Mmax(p.rx, p.rz), nb = [];
    for (let gx = Mfloor((p.x - R - 24) / G); gx <= Mfloor((p.x + R + 24) / G); gx++) for (let gz = Mfloor((p.z - R - 24) / G); gz <= Mfloor((p.z + R + 24) / G); gz++)
      for (const j of grid.get(gx * 65536 + gz) || []) if (j !== i && Mhypot(pools[j].x - p.x, pools[j].z - p.z) < R + Mmax(pools[j].rx, pools[j].rz)) nb.push(pools[j]);
    if (!nb.length) continue;
    const c = Mcos(p.yaw), s = Msin(p.yaw);
    let own = 0, other = 0;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const u = a * 0.4, v = b * 0.4, f = poolFall(u * u + v * v); if (!f) continue;
      const x = p.x + u * p.rx * c + v * p.rz * s, z = p.z - u * p.rx * s + v * p.rz * c;
      own += f * f; for (const q of nb) other += f * poolFall(loc(q, x, z));
    }
    out[i] = Mmax(POOL_DIM_MIN, 1 / (1 + other / own));
  }
  return out;
}

export function stepTodGlow(uGlow, tod, dt) {
  const t = TOD_GLOW[tod] || 0;
  uGlow.value += (t - uGlow.value) * (1 - Mexp(-1.5 * dt));
  if (Mabs(t - uGlow.value) < 1e-3) uGlow.value = t;
}

export function makePoolMesh(maxCount, poolMat, name) {
  const g = new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const im = new THREE.InstancedMesh(g, poolMat, maxCount);
  im.name = name; im.count = 0; im.renderOrder = 2; im.visible = false;
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return { poolGeo: g, pools: im };
}

export function createStreetlights({ scene, manifest, heightAt, coverAt, streamer, coll, isLowSpec, zones, getPoles }) {
  const maxCount = 600, geo = buildPoleGeometry(), uGlow = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.55 });
  mat.onBeforeCompile = s => {
    s.uniforms.uGlow = uGlow;
    s.fragmentShader = patchShader(s.fragmentShader, [['common', '#include <common>\nuniform float uGlow;'], ['emissivemap_fragment', TM.poleEmissive || '#include <emissivemap_fragment>']]);
  };
  const poles = new THREE.InstancedMesh(geo, mat, maxCount);
  poles.name = 'streetlights'; poles.count = 0; poles.receiveShadow = true;
  poles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // T 자형(lamp.tee)은 쓰는 곳이 생길 때만 만든다. 재질은 공유, Draw Call +1.
  const TEE_MAX = 64; let tees = null, teeGeo = null;
  const teeMesh = () => { if (!tees) { tees = new THREE.InstancedMesh(teeGeo = buildPoleGeometry(true), mat, TEE_MAX); tees.name = 'streetlights-tee'; tees.count = 0; tees.receiveShadow = true; scene.add(tees); } return tees; };
  const poolMat = makePoolMat(uGlow, TM.led || [1, 0.82, 0.64], TM.lightPoolFrag);
  // 등마다 바닥 빛 세기를 달리한다(lamp.dim): 평평한 웅덩이라 쓰이지 않는 인스턴스 행렬의 y 축 길이에 세기를 싣는다. 기본 1.
  poolMat.vertexShader = poolMat.vertexShader.replace('void main(){', 'varying float vK;void main(){vK=1.;').replace('p=instanceMatrix*p;', 'p=instanceMatrix*p;vK=length(instanceMatrix[1].xyz);');
  poolMat.fragmentShader = poolMat.fragmentShader.replace('void main(){', 'varying float vK;void main(){').replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb*=vK;\n#include <tonemapping_fragment>');
  const { poolGeo, pools } = makePoolMesh(maxCount, poolMat, 'streetlight-pools');
  pools.frustumCulled = true;
  // 골목 보안등: 골목 전봇대(street-poles, 35 m 간격 추정 배치)의 약 60%에 작은 빛 웅덩이(밤에만, 같은 재질, Draw Call +1).
  //   서울 이면도로는 전봇대에 보안등을 다는 경우가 많다(위치는 추정, 실측 아님). 전봇대 목록이 바뀔 때만 다시 쓴다.
  const AL_MAX = 900, { poolGeo: alGeo, pools: alPools } = makePoolMesh(AL_MAX, poolMat, 'alley-light-pools');
  alPools.frustumCulled = true; scene.add(alPools); warmHidden(pools); warmHidden(alPools);
  let alItems = null;
  const alleyRebuild = items => {
    alItems = items; let n = 0;
    for (const q of items || []) {
      if (n >= AL_MAX) break;
      if (((Math.sin(q.x * 12.9898 + q.z * 78.233) * 43758.5453) % 1 + 1) % 1 > 0.6) continue;
      const nx = Mcos(q.yaw), nz = -Msin(q.yaw), pm = tiltPool(q.x - nx * 1.6, q.z - nz * 1.6, q.yaw, 2, 0.27, 4.2, 6, POOL_EDGE, 0.35);
      if (!pm) continue;
      const e = pm.elements; e[4] *= .62; e[5] *= .62; e[6] *= .62;
      alPools.setMatrixAt(n++, pm);
    }
    alPools.count = n; alPools.instanceMatrix.needsUpdate = true; alPools.computeBoundingSphere();
  };
  scene.add(poles, pools);

  // 작업 공간 둘을 번갈아 쓴다: 계산이 여러 프레임에 걸치는 동안 지금 세운 등(placedLamps, 같은 등 객체)을 건드리지 않게
  const matrix = new THREE.Matrix4(), scratches = [createStreetlightPlacementScratch(), createStreetlightPlacementScratch()];
  let scrI = 0, job = null;
  const isBlocked = createPropBlocker({ manifest, streamer, coll }), tiltPool = createTiltPool({ streamer, heightAt, coverAt });
  // [BLDG-B] pavement at a lamp foot (collider kind 2), for c3 roads with no sidewalk ribbon (streetlight-placement.js pavedAt)
  const pavedAt = coll?.kindAt ? (x, z) => coll.kindAt(x, z) === 2 : null;
  let bx, bz, lastCommit, lastLit, sinceRebuild = Infinity, disposed = false, radius = 0, placedLamps = [], version = 0;

  // 다시 놓기는 여러 프레임(프레임당 3 ms)에 나눠 계산하고 다 되면 한 프레임에 바꿔 단다(차 속도로 달리면 0.5 초마다 40 ms쯤 멈췄다).
  // requestAnimationFrame이 없거나(node 시험) 처음이면 바로 끝낸다
  function rebuild(x, z, sync) {
    scrI ^= 1;
    job = { x, z, g: placeStreetlightsSteps({ roads: [...streamer.roadWaysAround(x, z, radius + 60), ...(zones?.litRoads?.() ?? [])], cx: x, cz: z, R: radius, maxCount, heightAt, coverAt, isBlocked, requireSidewalk: true, pavedAt }, scratches[scrI]) };
    stepJob(sync ? Infinity : 3);
  }
  function stepJob(ms) {
    const t0 = performance.now(); let r;
    while (!(r = job.g.next()).done) if (performance.now() - t0 > ms) return;
    const { x, z } = job; job = null; apply(r.value, x, z);
  }
  function apply(lamps, x, z) {
    let poolCount = 0, poleCount = 0, teeCount = 0;
    const od = poolOverlapDims(lamps.map(p => { const [rx, rz] = poolSize(p.c, p.w), k = p.tee ? p.pool || 1 : 1; return p.tee ? { x: p.x, z: p.z, yaw: p.yaw, rx: rx * k, rz: rz * k } : { x: p.hx, z: p.hz, yaw: p.yaw, rx, rz }; }));
    lamps.forEach((p, li) => {
      matrix.makeRotationY(p.yaw).setPosition(p.x, p.y, p.z);
      if (p.tee && teeCount < TEE_MAX) teeMesh().setMatrixAt(teeCount++, matrix); else poles.setMatrixAt(poleCount++, matrix);
      const [rx, rz, lift] = poolSize(p.c, p.w);
      let pm = null;
      // T 자형: 두 등이 1 m 남짓 떨어져 있어 빛 웅덩이를 둘 그리면 겹쳐서 두 배로 밝아진다. 기둥 밑에 하나만, 넓게(p.pool 배) 그린다.
      // 광장 가장자리처럼 둘레 지형이 오르내리는 곳은 큰 웅덩이가 지형에서 뜨므로, 맞을 때까지 줄여 본다.
      if (p.tee) for (const k of [1, .88, .75, .62, .5, .32]) { if ((pm = tiltPool(p.x, p.z, p.yaw, 2.5, lift, rx * (p.pool || 1) * k, rz * (p.pool || 1) * k, POOL_EDGE, 0.45))) break; }
      else pm = tiltPool(p.hx, p.hz, p.yaw, 2.5, lift, rx, rz, POOL_EDGE, 0.16);
      const dm = (p.dim || 1) * od[li];
      if (pm && dm !== 1) { const e = pm.elements; e[4] *= dm; e[5] *= dm; e[6] *= dm; }
      if (pm && poolCount < maxCount) pools.setMatrixAt(poolCount++, pm);
    });
    poles.count = poleCount; placedLamps = lamps; version++; pools.count = poolCount;
    if (tees) { tees.count = teeCount; tees.visible = teeCount > 0; tees.instanceMatrix.needsUpdate = true; tees.computeBoundingSphere(); }
    poles.instanceMatrix.needsUpdate = pools.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere(); pools.computeBoundingSphere();
    bx = x; bz = z;
  }

  function update(dt, p, tod) {
    if (disposed || !p) return;
    const nextRadius = isLowSpec() ? 280 : 420, commit = streamer.committedCount;
    sinceRebuild += dt;
    if (job) stepJob(3);
    else if (!streamer?.isFastFlight?.() && (nextRadius !== radius || !(Mhypot(p.x - bx, p.z - bz) < 110) || (commit !== lastCommit && sinceRebuild >= 0.5) || zones?.litVersion !== lastLit)) {
      lastCommit = commit; lastLit = zones?.litVersion; sinceRebuild = 0; radius = nextRadius; rebuild(p.x, p.z, typeof requestAnimationFrame === 'undefined' || bx === undefined);
    }
    stepTodGlow(uGlow, tod, dt);
    poles.visible = poles.count > 0;
    pools.visible = pools.count > 0 && uGlow.value > 0.01;
    const it = getPoles?.();
    if (it && it !== alItems && uGlow.value > 0.01) alleyRebuild(it);
    alPools.visible = alPools.count > 0 && uGlow.value > 0.01;
  }

  return {
    poles, pools, update,
    get glow() { return uGlow.value; },
    get lamps() { return placedLamps; },
    get version() { return version; },
    dispose() {
      if (disposed) return;
      disposed = true; job = null; scene.remove(poles, pools, alPools); alPools.dispose(); alGeo.dispose();
      if (tees) { scene.remove(tees); tees.dispose(); teeGeo.dispose(); }
      for (const o of [poles, pools, geo, poolGeo, mat, poolMat]) o.dispose();
      poles.count = pools.count = 0; poles.visible = pools.visible = false;
      placedLamps = []; version++;
    },
  };
}
