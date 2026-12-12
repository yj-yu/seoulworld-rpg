// 버스정류장 쉘터 배치 회귀 테스트, 보도 안착, 차도/건물 침범 0건, 우측 보도, 가로등 이격, dispose
// 사용: node tests/bus-stops.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Scene } from 'three';
import { segD } from '../src/props/streetlight-placement.js';
import { placeBusStops, stopAnchors, SHELTER_LEN, SHELTER_DEPTH, SIGN_DX, SIGN_DV, SIDEWALK_LIFT } from '../src/props/bus-stop-placement.js';
import { createBusStops } from '../src/props/bus-stops.js';
import { buildRoadGraph, fuseRealBusStops } from '../src/traffic/index.js';
import { parseTransitPoints, TRANSIT_KIND } from '../src/transit-points.js';
import { CHUNK_SIZE } from '../src/chunk-format.js';
import { createRealChunkReader } from './helpers/real-chunks.mjs';
import { buildingQuery, roadQuery } from './helpers/prop-spatial.mjs';
import '../scripts/lib/world-static.mjs'; // [JS-DIET] SEOUL_HERO_LANDMARKS ← public/data/world-static.json
import '../scripts/lib/han-river.mjs'; // 한강 교량 프로파일 ← public/data/han-river.json

const footprint = p => {
  const ux = Math.cos(p.yaw), uz = -Math.sin(p.yaw), nx = Math.sin(p.yaw), nz = Math.cos(p.yaw), out = [];
globalThis.postMessage = (...a) => globalThis.self?.postMessage(...a); // [6c7b890f] 워커가 전역 postMessage 직접 호출
  const add = (u, v) => out.push([p.x + ux * u + nx * v, p.z + uz * u + nz * v]);
  for (let i = 0; i <= 32; i++) {
    const u = (SHELTER_LEN / 2 + 0.15) * (i / 16 - 1);
    for (const v of [-SHELTER_DEPTH / 2 - 0.35, -0.6, 0, 0.6, SHELTER_DEPTH / 2 + 0.08]) add(u, v);
  }
  for (const u of [SIGN_DX - 0.31, SIGN_DX, SIGN_DX + 0.31]) {
    for (const dv of [-0.065, 0, 0.065]) add(u, -SHELTER_DEPTH / 2 + SIGN_DV + dv);
  }
  return out;
};
// 차도 = c0~c5 (c6 보행자도로,c7 footway/sidewalk 은 보도 시설 공존 허용)
const segsOf = roads => roads.filter(r => r.c <= 5).flatMap(r => r.pts.slice(1).map((b, i) => ({ w: r.w, ax: r.pts[i][0], az: r.pts[i][1], bx: b[0], bz: b[1] })));

// 합성: 동서 간선(30m, 보도 4m) 중앙 교차로 컷 + 남북 이면도로
const slope = (x, z) => 15 + 0.02 * x + 0.01 * z;
const arterial = { c: 1, w: 30, pts: [[-200, 0], [200, 0]], sidewalkRuns: [[[-200, 0], [-24, 0]], [[24, 0], [200, 0]]] };
const cross = { c: 4, w: 8, pts: [[0, -200], [0, 200]] };
const roads = [arterial, cross];
// 동행(+x) 정류장은 우측 법선 (−tz, tx) = (0, +1) 쪽 보도 / 서행(−x)은 z<0 쪽. 교차로 위 앵커는 미끄러뜨려야 한다.
const anchors = [
  { name: 'E', x: 80, z: 5, tx: 1, tz: 0 },
  { name: 'W', x: -80, z: -5, tx: -1, tz: 0 },
  { name: 'J', x: 14, z: 5, tx: 1, tz: 0 },
  { name: 'far', x: 900, z: 0, tx: 1, tz: 0 },
];
const base = { anchors, roads, cx: 0, cz: 0, R: 300, heightAt: slope, coverAt: () => 0, isBlocked: () => false };
const got = placeBusStops(base);
assert.deepEqual(got.map(p => p.name), ['E', 'W', 'J']);
const byName = Object.fromEntries(got.map(p => [p.name, p]));
assert.ok(byName.E.z > 15 && byName.E.z < 19, `E on +z sidewalk: ${byName.E.z}`);
assert.ok(byName.W.z < -15 && byName.W.z > -19, `W on −z sidewalk: ${byName.W.z}`);
assert.ok(byName.J.x - SHELTER_LEN / 2 >= 24, `J slid past junction cut: ${byName.J.x}`);
const synthSegs = segsOf(roads);
for (const p of got) {
  for (const [x, z] of footprint(p)) for (const s of synthSegs) assert.ok(segD(x, z, s)[0] >= s.w / 2, `${p.name} 차도 침범`);
  // 로컬 −Z(승차면)가 차도 쪽: 정면 방향으로 1m 가면 도로 중심선에 가까워진다
  const fz = p.z - Math.cos(p.yaw);
  assert.ok(Math.abs(fz) < Math.abs(p.z), `${p.name} faces the road`);
  const dy = p.y - SIDEWALK_LIFT[1];
  assert.ok(dy <= slope(p.x, p.z) + 1e-9 && slope(p.x, p.z) - dy < 0.35, `${p.name} ground snap ${dy}`);
}
// A rotated road far from the origin must not depend on floating-point contact at ROAD_PAD.
{
  const ox = 314159.25, oz = -271828.75, tx = Math.cos(0.73), tz = Math.sin(0.73);
  const at = (u, v = 0) => [ox + tx * u - tz * v, oz + tz * u + tx * v];
  const pts = [at(-100), at(100)];
  const road = { c: 2, w: 14, pts, sidewalkRuns: [pts] };
  const [x, z] = at(0, 3);
  const [p] = placeBusStops({ ...base, anchors: [{ name: 'rotated', x, z, tx, tz }], roads: [road], cx: ox, cz: oz, heightAt: () => 0 });
  assert.ok(p && !p.flipped, 'rotated arterial has a right-side shelter');
  for (const [px, pz] of footprint(p)) {
    const d = segD(px, pz, segsOf([road])[0])[0];
    assert.ok(d >= 7.25 && d <= 9.9, 'canopy stays clear of carriageway and inside sidewalk');
  }
}
assert.equal(placeBusStops({ ...base, coverAt: () => 3 }).length, 0, 'water blocks');
assert.equal(placeBusStops({ ...base, isBlocked: () => true }).length, 0, 'buildings block');
assert.equal(placeBusStops({ ...base, heightAt: (x, z) => z * 0.5 }).length, 0, 'steep cross slope rejected');
// 가로등 폴이 쉘터 자리에 있으면 다른 미끄럼 후보로 이동
const lamp = { x: byName.E.x, z: byName.E.z };
const moved = placeBusStops({ ...base, avoid: [lamp] }).find(p => p.name === 'E');
assert.ok(moved && Math.abs(moved.x - byName.E.x) >= 4.75, 'shelter moves off a streetlight pole');
const fasciaObstacle = (x, z) => Math.abs(x - 80) < 0.25 && z > 15.15 && z < 15.3;
const clearFascia = placeBusStops({ ...base, isBlocked: fasciaObstacle }).find(p => p.name === 'E');
assert.ok(clearFascia && !footprint(clearFascia).some(([x, z]) => fasciaObstacle(x, z)), 'front overhang clears obstacle');
console.log(`[PASS] R03 bus stops synthetic: ${got.length} shelters, 차도 침범 0건, 교차로 컷 회피, 가로등 이격`);

// A nearby parallel road can have a cut sidewalk. The next aligned road must be tried.
{
  const close = { c: 2, w: 4, pts: [[-100, 0], [100, 0]], sidewalkRuns: [[[80, 0], [100, 0]]] };
  const next = { c: 2, w: 4, pts: [[-100, 5], [100, 5]], sidewalkRuns: [[[-100, 5], [100, 5]]] };
  const result = placeBusStops({ ...base, roads: [close, next], anchors: [{ name: 'parallel', x: 0, z: 0, tx: 1, tz: 0 }], heightAt: () => 0 });
  assert.equal(result.length, 1, 'tries another aligned road when nearest sidewalk is cut');
  assert.ok(result[0].z > 7, 'prefers the usable right-hand sidewalk');
}

// 렌더 모듈: Draw Call 2(쉘터 + 광원 풀), TOD, dispose 1회
{
  const scene = new Scene();
  let lowSpec = false;
  const graph = { busStops: [{ name: 'E', edgeId: 0 }], edges: [{ pts: new Float32Array([0, 5, 200, 5]), cumLen: new Float32Array([0, 200]), stopS: 80 }] };
  const stops = createBusStops({
    scene, graph, manifest: { origin: { lat: 37.56, lon: 126.97, kx: 88000, kz: 111000 } },
    heightAt: slope, coverAt: () => 0, isLowSpec: () => lowSpec,
    streamer: { hasTerrainAt: () => true, roadWaysAround: () => roads, committedCount: 1 },
    coll: { push: () => null }, streetlights: { lamps: [], version: 1 },
  });
  assert.equal(scene.children.length, 2, 'two InstancedMesh draw calls');
  stops.update(1, { x: 0, z: 0 }, 'day');
  assert.equal(stops.shelters.count, 1);
  assert.equal(stops.pools.visible, false);
  for (let i = 0; i < 10; i++) stops.update(1, { x: 0, z: 0 }, 'night');
  assert.equal(stops.pools.visible, true);
  assert.ok(stops.glow > 0.99);
  lowSpec = true;
  stops.update(1, { x: 0, z: 0 }, 'night');
  assert.equal(stops.shelters.count, 1);
  assert.equal(stops.pools.count, 0);
  assert.equal(stops.pools.visible, false);
  let released = 0;
  for (const mesh of [stops.shelters, stops.pools]) for (const r of [mesh, mesh.geometry, mesh.material]) r.addEventListener('dispose', () => released++);
  stops.dispose();
  stops.dispose();
  assert.equal(scene.children.length, 0);
  assert.equal(released, 6, 'meshes, geometries and materials released exactly once');
}

// 실데이터: traffic buildRoadGraph 53개 정류장 앵커 × 주변 3×3 Near 청크(OSM ODbL) 도로,건물, 차도,건물 침범 0건
const chunk = await createRealChunkReader();
async function checkRealAnchors(all, label, minRatio) {
  const placedAll = [];
  for (const a of all) {
    const tx0 = Math.floor(a.x / CHUNK_SIZE), tz0 = Math.floor(a.z / CHUNK_SIZE);
    const ways = [], blds = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const c = chunk(tx0 + dx, tz0 + dz);
      if (c) { ways.push(...c.roads); blds.push(...c.coll); }
    }
    const inBld = buildingQuery(blds);
    const [p] = placeBusStops({ anchors: [a], roads: ways, cx: a.x, cz: a.z, R: 50, heightAt: () => 0, coverAt: () => 0, isBlocked: inBld });
    if (!p) continue;
    const inRoad = roadQuery(segsOf(ways), segD);
    let bad = 0;
    for (const [x, z] of footprint(p)) {
      if (inRoad(x, z)) bad++;
      if (inBld(x, z)) bad++;
    }
    assert.equal(bad, 0, `${a.name}: 차도/건물 침범 ${bad}건`);
    // 정류장 앵커(정차 지점)에서 56m 이내
    assert.ok(Math.hypot(p.x - a.x, p.z - a.z) < 56, `${a.name}: shelter drifted ${Math.hypot(p.x - a.x, p.z - a.z).toFixed(1)}m`);
    placedAll.push(p);
  }
  assert.ok(placedAll.length >= Math.ceil(all.length * minRatio), `${label}: only ${placedAll.length}/${all.length} stops placed on sidewalks`);
  console.log(`[PASS] R03 bus stops real chunks (${label}): ${placedAll.length}/${all.length} 정류장 쉘터 보도 안착, 차도,건물 침범 0건`);
}
{
  const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
  const graph = buildRoadGraph(manifest.mapRoads, manifest.places, manifest.zones);
  const all = stopAnchors(graph);
  assert.equal(all.length, graph.busStops.length);
  assert.equal(all.length, 53, `expected 53 traffic bus stops, got ${all.length}`);
  await checkRealAnchors(all, '역,구청 임시', 0.6);

  // 실제 서울 버스정류장(Overture ODbL, public/data/seoul-transit-points.bin) 융합: 우측 진행 엣지, 엣지당 1곳
  const pts = parseTransitPoints(fs.readFileSync('public/data/seoul-transit-points.bin'));
  let nBus = 0;
  for (let i = 0; i < pts.count; i++) if (pts.kinds[i] === TRANSIT_KIND.BUS) nBus++;
  assert.ok(nBus >= 8000, `expected 8000+ real Seoul bus stops, got ${nBus}`);
  const fused = fuseRealBusStops(graph, pts);
  assert.equal(fused, graph.busStops.length);
  assert.ok(fused >= 2500, `only ${fused} real stops fused onto bus edges`);
  assert.ok(graph.busStops.every(s => s.real && graph.edges[s.edgeId].stopS >= 18), 'synthetic stops replaced');
  // 정류장 점은 진행 방향 오른쪽 (엣지 끝 18 m 클램프,곡선 구간 예외 허용)
  const rightSide = graph.busStops.filter(s => { const a = stopAnchors({ busStops: [s], edges: graph.edges })[0]; return (s.x - a.x) * -a.tz + (s.z - a.z) * a.tx > 0; }).length;
  assert.ok(rightSide >= fused * 0.95, `right-hand side ${rightSide}/${fused}`);
  const realAnchors = stopAnchors(graph), sample = realAnchors.filter((_, i) => i % 25 === 0);
  await checkRealAnchors(sample, `실제 ${fused}곳 중 표본`, 0.45);
}
