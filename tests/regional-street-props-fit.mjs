// [BLDG-D] gpu-a shots-1213-z 1: 전주 한옥마을 35.817676,127.150383 초록 덤불 회색 화분이 지면 10 m 위에 뜸(lm-near-jeonju-hanok-street mesh_0)
//   지방 거리 소품 히어로 GLB(전주 한옥마을, 대구 동성로, 부산 서면)는 소품마다 만든 쪽 지형 높이에 올라가 있는데 런타임이 모델을 가운데 한 높이에 둠
//   public/props/landmark-ground.js prepareProps(meta fitProps): 면 조각을 겹침으로 소품마다 묶어 소품 바닥 = 상자 꼭짓점,가운데 지형 최저 − PSINK
//  1. 맞춤 전(그룹 y = 가운데 지형): 소품 바닥이 지형에서 5 m 넘게 뜬 소품 있음(고장 재현), 전주 화분 자리 소품은 5 m 넘게 뜸
//  2. 맞춤 뒤: 모든 소품 바닥 = 지형 최저 − PSINK(± 0.02 m), 꼭짓점 이동 = 소품 이동(모양 그대로), 화분 자리 소품 0.1 m 안,
//     같은 지형 다시 맞춤은 안 씀, 지형이 바뀌면 다시 씀, 상자 충돌 윗면 = 기준 + h + 옮긴 양
//  3. meta: 세 히어로만 fitProps(해운대 등 나머지 거리 히어로 없음), 생성 스크립트가 같은 셋을 씀, src/landmarks/index.js가 fitProps면 맞춤
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createKoreaStreamer } from '../src/korea-stream.js';
import { make, SINK, PSINK } from '../public/props/landmark-ground.js';
import { decodeTerrainTile } from '../src/chunk-decode.js';

await MeshoptDecoder.ready;
const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8')), O = manifest.origin;
const ws = JSON.parse(fs.readFileSync('public/data/world-static.json', 'utf8')), LM = JSON.parse(fs.readFileSync('public/data/landmarks-meta.json', 'utf8'));
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
// glTF(EXT_meshopt_compression, KHR_mesh_quantization) → 노드마다 THREE.Mesh(위치,배율 = 노드)
function readGlb(file) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(20 + n + 8);
  const views = j.bufferViews.map(v => { const e = v.extensions?.EXT_meshopt_compression; if (!e) return bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); const out = new Uint8Array(e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(out, e.count, e.byteStride, bin.subarray(e.byteOffset || 0, (e.byteOffset || 0) + e.byteLength), e.mode, e.filter); return out; });
  const acc = i => { const a = j.accessors[i], v = views[a.bufferView], T = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType], nc = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], st = j.bufferViews[a.bufferView].byteStride || T.BYTES_PER_ELEMENT * nc, out = new Float32Array(a.count * nc);
    for (let k = 0; k < a.count; k++) { const src = new T(v.buffer.slice(v.byteOffset + (a.byteOffset || 0) + k * st, v.byteOffset + (a.byteOffset || 0) + k * st + T.BYTES_PER_ELEMENT * nc)); for (let c = 0; c < nc; c++) out[k * nc + c] = a.normalized ? Math.max(-1, src[c] / { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType]) : src[c]; }
    return out; };
  const ms = [];
  for (const nd of j.nodes) { if (nd.mesh == null) continue; for (const p of j.meshes[nd.mesh].primitives) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(acc(p.attributes.POSITION), 3)); if (p.indices != null) g.setIndex(Array.from(acc(p.indices)));
    const m = new THREE.Mesh(g); m.position.fromArray(nd.translation || [0, 0, 0]); m.scale.fromArray(nd.scale || [1, 1, 1]); ms.push(m); } }
  return ms;
}
const ROOT = process.cwd(), origFetch = globalThis.fetch;
globalThis.fetch = async url => { const s = String(url);
  if (s.endsWith('korea-overview.bin')) { const b = fs.readFileSync('public/data/korea-overview.bin'); return { ok: true, arrayBuffer: async () => ab(b) }; }
  if (s.endsWith('korea-atlas.json')) return { ok: true, json: async () => JSON.parse(fs.readFileSync('public/data/korea-atlas.json', 'utf8')) };
  const fp = path.join(ROOT, 'public', s.replace(/^\.?\//, '')); if (fs.existsSync(fp)) { const b = fs.readFileSync(fp); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => ab(b) }; }
  return { ok: false, status: 404 }; };
const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() }); await kr.readyP;
const TT = new Map();
const IDS = ['jeonju-hanok-street', 'dongseongno-street', 'seomyeon-street'];
const heroes = new Map(ws.heroLandmarks.map(l => [l.id, l]));
try {
  for (const id of IDS) { const l = heroes.get(id), m = LM.meta.find(q => q.id === id), x = (l.lon - O.lon) * O.kx, z = -(l.lat - O.lat) * O.kz;
    for (let a = Math.floor((x - m.r - 50) / 1000); a <= Math.floor((x + m.r + 50) / 1000); a++) for (let b = Math.floor((z - m.r - 50) / 1000); b <= Math.floor((z + m.r + 50) / 1000); b++) if (!TT.has(a + ',' + b)) TT.set(a + ',' + b, decodeTerrainTile(await kr.buildTerrain(a, b, undefined, false), 1)); }
} finally { globalThis.fetch = origFetch; }
// 런타임 지방 지형(같은 DEM 타일, 쌍선형)
const H0 = (x, z) => { const t = TT.get(Math.floor(x / 1000) + ',' + Math.floor(z / 1000)); assert.ok(t, 'terrain tile loaded'); const fx = (x - t.x0) / t.cell, fz = (z - t.z0) / t.cell, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, g = (a, b) => t.heights[b * t.n + a]; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
const G = make(THREE), res = {};
const lowOf = (e, b, H) => G.lowGround(e, { pts: [[b[0], b[2]], [b[3], b[2]], [b[3], b[5]], [b[0], b[5]]] }, H);
for (const id of IDS) {
  const l = heroes.get(id), m = LM.meta.find(q => q.id === id);
  const e = { ...m, x: (l.lon - O.lon) * O.kx, z: -(l.lat - O.lat) * O.kz, h: l.h };
  assert.equal(m.fitProps, 1, `${id}: meta fitProps`);
  const ms = readGlb('public/' + m.glb), gy = H0(e.x, e.z);
  const F = G.prepare(e, ms);
  assert.ok(F && F.props >= 300, `${id}: props grouped (${F?.props})`);
  // 소품 상자(그룹 좌표, 맞춤 전)
  const box = () => { const B = Array.from({ length: F.props }, () => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]), V = new THREE.Vector3();
    for (const [pi, p] of F.parts.entries()) { const o = ms[pi]; o.updateMatrix(); for (let i = 0; i < p.n; i++) { V.fromArray(p.arr, i * 3).applyMatrix4(o.matrix); const b = B[p.own[p.cid[i]]]; if (V.x < b[0]) b[0] = V.x; if (V.y < b[1]) b[1] = V.y; if (V.z < b[2]) b[2] = V.z; if (V.x > b[3]) b[3] = V.x; if (V.y > b[4]) b[4] = V.y; if (V.z > b[5]) b[5] = V.z; } }
    return B; };
  const B0 = box(), gap0 = B0.map(b => gy + b[1] - lowOf(e, b, H0));
  const r = res[id] = { props: F.props, floatBefore: gap0.filter(g => g > 1).length, maxFloatBefore: +Math.max(...gap0).toFixed(1), minBefore: +Math.min(...gap0).toFixed(1) };
  assert.ok(r.maxFloatBefore > 5, `${id}: repro, a prop floats > 5 m before the fit`);
  // 충돌 상자 위
  const fps = e.coll.map(c => ({ top: gy + (c[4] ?? e.h) }));
  const orig = F.parts.map(p => Float32Array.from(p.arr));
  assert.equal(F.conform(e, H0, gy, fps, gy), true, `${id}: first fit writes`);
  const B1 = box(), gap1 = B1.map(b => gy + b[1] - lowOf(e, b, H0));
  const worst = Math.max(...gap1.map(g => Math.abs(g + PSINK)));
  assert.ok(worst < 0.02, `${id}: every prop sits on the terrain (worst ${worst})`);
  // 모양 그대로: 같은 소품 꼭짓점은 같은 y만큼 옮김, x,z 그대로
  for (const [pi, p] of F.parts.entries()) { const o = ms[pi], sy = o.scale.y; for (let i = 0; i < p.n; i++) { const d = F.delta[p.own[p.cid[i]]];
    assert.ok(Math.abs(p.arr[i * 3] - orig[pi][i * 3]) < 1e-6 && Math.abs(p.arr[i * 3 + 2] - orig[pi][i * 3 + 2]) < 1e-6 && Math.abs((p.arr[i * 3 + 1] - orig[pi][i * 3 + 1]) * sy - d) < 1e-3, `${id}: rigid move`); } }
  // 상자 충돌 윗면
  let moved = 0;
  e.coll.forEach((c, k) => { const b = F.boxOwn[k]; if (b < 0) return; moved++; assert.ok(Math.abs(fps[k].top - (gy + (c[4] ?? e.h) + F.delta[b])) < 1e-6, `${id}: collision top follows its prop`); });
  assert.ok(moved >= 0.9 * e.coll.length, `${id}: collision boxes matched to props (${moved}/${e.coll.length})`);
  assert.equal(F.conform(e, H0, gy, fps, gy), false, `${id}: same terrain, no rewrite`);
  const H1 = (x, z) => H0(x, z) + 0.002 * (x - e.x);
  assert.equal(F.conform(e, H1, gy, fps, gy), true, `${id}: terrain changed, rewrite`);
  const gap2 = box().map(b => gy + b[1] - lowOf(e, b, H1));
  assert.ok(Math.max(...gap2.map(g => Math.abs(g + PSINK))) < 0.02, `${id}: refit on the new terrain`);
  // 소품 크기(넓은 덩어리가 지형 최저로 묻히지 않게): 가장 넓은 소품 대각선
  r.widest = +Math.max(...B0.map(b => Math.hypot(b[3] - b[0], b[5] - b[2]))).toFixed(1);
  assert.ok(r.widest < 25, `${id}: props are single objects (widest ${r.widest} m)`);
  if (id === 'jeonju-hanok-street') {
    const tx = (127.150383 - O.lon) * O.kx - e.x, tz = -(35.817676 - O.lat) * O.kz - e.z;
    const near = B0.map((b, k) => [k, Math.hypot(Math.max(b[0] - tx, 0, tx - b[3]), Math.max(b[2] - tz, 0, tz - b[5]))]).filter(([, d]) => d < 1.5).map(([k]) => k);
    assert.ok(near.length > 0 && near.some(k => gap0[k] > 5), `jeonju planter floats before (${near.map(k => gap0[k].toFixed(1))})`);
    for (const k of near) assert.ok(Math.abs(gap1[k]) < 0.1, 'jeonju planter on the ground after the fit');
    r.planterBefore = +Math.max(...near.map(k => gap0[k])).toFixed(1);
  }
  F.conform(e, H0, gy, fps, gy);
}
// 3. 메타,생성 스크립트,연결
const flagged = LM.meta.filter(m => m.fitProps).map(m => m.id).sort();
assert.deepEqual(flagged, [...IDS].sort(), 'only the three regional street heroes fit per prop');
const gen = fs.readFileSync('scripts/gwanghwamun/apply_streets_meta.py', 'utf8');
assert.ok(IDS.every(id => new RegExp(`FIT_PROPS = \\{[^}]*'${id}'`).test(gen)) && /\*\*\(\{'fitProps': 1\} if k in FIT_PROPS/.test(gen), 'generator keeps the flag');
const src = fs.readFileSync('src/landmarks/index.js', 'utf8');
assert.ok(/\|\| e\.fitProps\) \{ if \(e\.coll\?\.length > 1/.test(src), 'index.js fits fitProps heroes');
console.log('[PASS] regional-street-props-fit', JSON.stringify(res));
process.exit(0);
