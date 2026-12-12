// 용산역. 지상 상가 세 동의 회전 충돌체와 개방된 선상 구간을 실제 출구, 차도, 건물에 대조한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DoubleSide, Raycaster, Scene, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../public/lib/meshopt_decoder.js';
import { decodeTerrainOverview, decodeTerrainTile } from '../src/chunk-format.js';
import { ChunkCollider, sampleTri } from '../src/streamer.js';
import { SEOUL_ORIGIN as origin } from '../src/districts.js';
import { createRealChunkReader } from './helpers/real-chunks.mjs';
import '../scripts/lib/world-static.mjs';

const read = name => JSON.parse(fs.readFileSync('public/data/' + name + '.json'));
const id = 'yongsan-station', meta = read('landmarks-meta');
meta.meta = meta.meta.filter(m => m.id === id);
const { document, fetch } = globalThis;
globalThis.fetch = async () => Response.json(meta);
globalThis.document = { createElement: () => ({ getContext: () => ({
  fillRect() {}, createLinearGradient: () => ({ addColorStop() {} }),
}) }) };
const { createLandmarkManager } = await import('../src/landmarks/index.js');
const coll = new ChunkCollider();
const lm = createLandmarkManager({ scene: new Scene(), coll });
globalThis.document = document;
globalThis.fetch = fetch;

try {
  const station = lm.get(id);
  const { x, z, ry } = station, c = Math.cos(ry), s = Math.sin(ry);
  const world = (u, v) => ({ x: x + c * u + s * v, z: z - s * u + c * v });
  assert.ok(station.farMesh && station.approxDims && station.footprints.length);
  // 충돌체만 열고 GLB 바닥이 출구를 덮는 경우도 검사한다.
  const bytes = fs.readFileSync('public/' + station.glb);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  scene.rotation.y = ry;
  scene.position.set(x, 0, z);
  scene.updateMatrixWorld(true);
  scene.traverse(o => { if (o.isMesh) o.material.side = DoubleSide; });
  const exits = read('subway-stations').stations.find(st => st.id === 'yongsan').exits;
  assert.deepEqual(exits.map(a => a[3]).sort(), ['1', '2', '3']);
  for (const [lat, lon, , n] of exits) {
    const p = { x: (lon - origin.lon) * origin.kx, z: (origin.lat - lat) * origin.kz };
    assert.equal(coll.push(p, 2), null, 'exit ' + n);
    const down = new Raycaster(new Vector3(p.x, 5, p.z), new Vector3(0, -1, 0), 0, 7);
    assert.equal(down.intersectObject(scene, true).length, 0, 'roof over exit ' + n + ' below 5 m');
  }
  // 상가 내부에서는 막히고, 두 고가 날개 아래와 2번 출구 앞 횡단 동선은 열린다.
  for (const [u, v] of [[-105, 78], [-22, 90], [36, 83]]) {
    assert.ok(coll.push(world(u, v), .4), 'ground shop ' + [u, v]);
  }
  for (const u of [-130, -6, 100]) {
    for (let v = -44; v <= 32; v++) assert.ok(!coll.hits(world(u, v), .4), 'underpass ' + [u, v]);
  }

  // 0.5 m마다 도로 반폭에 표본 사이 간격의 절반을 더해 모서리도 검사한다.
  let roads = 0, buildings = 0;
  function check(a, b, dx, dz, radius, kind) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) * 2));
    for (let i = 0; i <= n; i++) {
      const p = { x: a + dx * i / n, z: b + dz * i / n };
      assert.ok(!coll.hits(p, radius + .25), kind + ' at ' + [p.x, p.z]);
    }
  }
  // 지상 충돌체가 없는 북동쪽 고가도로는 실제 DEM 상판 높이에서 차량 위 공간을 검사한다.
  const file = name => {
    const b = fs.readFileSync('public/chunks/' + name + '.bin');
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  const overview = decodeTerrainOverview(file('terrain_overview'));
  const load = await createRealChunkReader({ init: { overview }, variant: 'yongsan' });
  const t = decodeTerrainTile(file('height_-2_4'));
  const base = sampleTri(t.heights, t.n, t.n, t.x0, t.z0, t.cell, x, z, t.cover);
  const up = new Raycaster(new Vector3(), new Vector3(0, 1, 0), 0, 3);
  const ahead = new Raycaster();
  let ramp = 0;

  for (const tx of [-3, -2]) for (const tz of [7, 8]) {
    const tile = (i, j) => file('height_' + (Math.floor(tx / 2) + i) + '_' + (Math.floor(tz / 2) + j));
    const a = tx & 1 ? 1 : -1, b = tz & 1 ? 1 : -1;
    const chunk = load(tx, tz, { demBuf: tile(0, 0), extraDemBufs: [tile(a, 0), tile(0, b), tile(a, b)] });
    for (const { pts, w, ys, bridge } of chunk.roads) {
      if (bridge && ys) for (let i = 0; i < pts.length; i++) {
        const [px, pz] = pts[i], u = (px - x) * c - (pz - z) * s, v = (px - x) * s + (pz - z) * c;
        if (u < 70 || u > 135 || v < -62 || v > 55) continue;
        up.ray.origin.set(px, ys[i] - base, pz);
        assert.equal(up.intersectObject(scene, true).length, 0, 'station slab above ramp ' + [u, v]);
        // 수직 광선 사이의 기둥도 놓치지 않게 운전자 눈높이에서 다음 표본까지 쏜다.
        if (i + 1 < pts.length) {
          ahead.ray.origin.copy(up.ray.origin);
          ahead.ray.origin.y += 1.3;
          ahead.ray.direction.set(pts[i + 1][0] - px, ys[i + 1] - ys[i], pts[i + 1][1] - pz);
          ahead.far = ahead.ray.direction.length();
          ahead.ray.direction.normalize();
          assert.equal(ahead.intersectObject(scene, true).length, 0, 'pier on ramp ' + [u, v]);
        }
        ramp++;
      }
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = pts[i - 1];
        check(a, b, pts[i][0] - a, pts[i][1] - b, w / 2, 'road');
      }
      roads++;
    }
    for (const { pts } of chunk.coll) {
      for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
        check(pts[j], pts[j + 1], pts[i] - pts[j], pts[i + 1] - pts[j + 1], 0, 'building');
      }
      buildings++;
    }
  }
  assert.ok(roads && buildings && ramp > 30);
  console.log('[PASS] Yongsan Station', { exits: exits.length, roads, buildings, ramp });
} finally { lm.dispose(); }
