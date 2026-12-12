// 둔산 지방 단지 놀이터가 gpu-a 길 높이 자리 가까이에 실제로 그려지는지(gpu-a shots-1213-p 3: "apt-playground 메시 두 자리 모두 0개")
//   apt-playground 메시 = 서울 청크 bake 모델 행(scripts/lib/apt-yards.mjs, bake-apt-yards.mjs)이라 서울 밖에선 늘 0개(설계대로).
//   지방 단지 놀이터는 public/props/apt-lots.js가 apt-lots 메시 안 상자로 그리고 자리를 mesh.userData.playgrounds(청크 키 → [{ x, z }])에 둠
//  지형: 개관 + 작은 기복을 10 m 격자 0.1 m 단위로 반올림해 삼각형으로 이은 것(실제 DEM 타일 꼴; 판 평면 맞춤 잔차 한도 0.08 m를 실제처럼 시험)
//  1. 각 자리 청크(3 × 3 빌드): 놀이터 ≥ 1이 자리 250 m 안, 놀이터 고무판(12 × 9 상자) 하나씩, 판 가장자리 윗면 − 지반 ≤ 0.25 m
//  2. 런타임 create(지형 같음): mesh.userData.playgrounds에 자리 250 m 안 놀이터 ≥ 1, 그 자리 고무판 상자가 실제 그림(instanceMatrix)에 있음,
//     메시 이름 apt-lots(apt-playground 아님). 놀이터 위경도를 찍을 자리로 출력
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { ChunkCollider } from '../src/streamer.js';
import { ROOF_PALETTE, CHUNK_SIZE } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';
const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
const O = manifest.origin, toXZ = (lat, lon) => [(lon - O.lon) * O.kx, -(lat - O.lat) * O.kz];
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
// gpu-a shots-1213-n 1 단지 위 두 자리(둔산), DISTRICTS 가운데(36.3545, 127.3835)는 동 없는 청크라 거기 서면 아무것도 안 보임
// gpu-a shots-1213-p 3 길 높이 자리
const SPOTS = [['dunsan-p-w', 36.35681, 127.37732], ['dunsan-p-e', 36.35153, 127.39037]].map(([id, la, lo]) => { const [x, z] = toXZ(la, lo); return [id, x, z, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)]; });
const SITES = SPOTS.map(([id, , , tx, tz]) => [id, tx, tz]);
const origFetch = globalThis.fetch;
globalThis.fetch = async url => { const s = String(url);
  if (s.endsWith('korea-overview.bin')) { const b = fs.readFileSync('public/data/korea-overview.bin'); return { ok: true, arrayBuffer: async () => ab(b) }; }
  if (s.endsWith('korea-atlas.json')) return { ok: true, json: async () => JSON.parse(fs.readFileSync('public/data/korea-atlas.json', 'utf8')) };
  const i = s.indexOf('korea/'); if (i >= 0) { const fp = path.join('public', s.slice(i)); if (!fs.existsSync(fp)) return { ok: false, status: 404 }; const b = fs.readFileSync(fp); return { ok: true, status: 200, arrayBuffer: async () => ab(b) }; }
  return new Response(null, { status: 404 }); };
const raws = new Map();
try {
  const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() }); await kr.readyP;
  for (const [, TX, TZ] of SITES) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const k = (TX + dx) + ',' + (TZ + dz); assert.ok(!manifest.chunks[k]); if (!raws.has(k)) raws.set(k, { tx: TX + dx, tz: TZ + dz, buf: (await kr.buildChunk(TX + dx, TZ + dz)).raw }); }
} finally { globalThis.fetch = origFetch; }
let last, rr; const ready = new Promise(r => { rr = r; });
globalThis.self = { location: { href: 'https://example.test/src/chunk-worker.js' }, postMessage(v) { last = v; if (v.type === 'ready') rr(); } };
globalThis.postMessage = (...a) => globalThis.self.postMessage(...a);
globalThis.fetch = async () => ({ json: async () => ({ circles: [] }) });
const built = new Map();
try {
  await import('../src/chunk-worker.js');
  self.onmessage({ data: { type: 'init', grid: { x0: -25000, z0: -25000, nx: 2, nz: 2, cell: 50000 }, tables: WORKER_TABLES, roofPalette: ROOF_PALETTE } }); await ready;
  for (const [k, r] of raws) { last = null; self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.buf.slice(0) } }); assert.equal(last?.type, 'built'); built.set(k, { ...r, coll: last.coll, roads: last.roadSegs }); }
} finally { delete globalThis.self; globalThis.fetch = origFetch; }
const sp = await import('../src/street-props.js');
const L = { THREE, createStreetProps: sp.createStreetProps, pip: sp.pip, run: sp.run, mergeParts: sp.mergeParts, warm: sp.warm, isBldg: sp.isBldg, ring: sp.ring, hash: sp.hash };
const cc = new ChunkCollider(); for (const [k, c] of built) cc.setChunk(k, c.coll);
const kr2 = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() });
{ const f0 = globalThis.fetch; globalThis.fetch = async url => { const s = String(url);
  if (s.endsWith('korea-overview.bin')) { const b = fs.readFileSync('public/data/korea-overview.bin'); return { ok: true, arrayBuffer: async () => ab(b) }; }
  if (s.endsWith('korea-atlas.json')) return { ok: true, json: async () => JSON.parse(fs.readFileSync('public/data/korea-atlas.json', 'utf8')) };
  return new Response(null, { status: 404 }); }; try { await kr2.readyP; } finally { globalThis.fetch = f0; } }
const H = (x, z) => kr2.macroHeightAt(x, z) + 0.15 * Math.sin(x / 3.7) * Math.cos(z / 4.9);
// 실제 지방 지형처럼: 10 m 격자 DEM 점(0.1 m 단위로 반올림, korea-stream getH16과 같은 양자화)을 삼각형으로 잇기
const DC = 10, dq = (i, j) => Math.round(H(i * DC, j * DC) * 10) / 10;
const HD = (x, z) => { const i = Math.floor(x / DC), j = Math.floor(z / DC), u = x / DC - i, v = z / DC - j; return u + v <= 1 ? dq(i, j) + (dq(i + 1, j) - dq(i, j)) * u + (dq(i, j + 1) - dq(i, j)) * v : dq(i + 1, j + 1) + (dq(i, j + 1) - dq(i + 1, j + 1)) * (1 - u) + (dq(i + 1, j) - dq(i + 1, j + 1)) * (1 - v); };
const AL = (await import('../public/props/apt-lots.js')).make(L), mk = AL.circlesOf({ manifest });

const res = {};
const Mt = new THREE.Matrix4(), Qa = new THREE.Quaternion(), Qb = new THREE.Quaternion(), Vt = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), RX = new THREE.Vector3(1, 0, 0), RZ = new THREE.Vector3(0, 0, 1);
// 상자 윗면 점(로컬 u, v는 -0.5 ~ 0.5), apt-lots write와 같은 회전(yaw, p 로컬 x, ro 로컬 z)
const topPt = (it, u, v) => { Qa.setFromAxisAngle(UP, it.yaw); if (it.p) Qa.multiply(Qb.setFromAxisAngle(RX, it.p)); if (it.ro) Qa.multiply(Qb.setFromAxisAngle(RZ, it.ro)); Mt.compose(new THREE.Vector3(it.x, it.y, it.z), Qa, new THREE.Vector3(...it.s)); return Vt.set(u, 0.5, v).applyMatrix4(Mt); };
for (const [id, x, z, TX, TZ] of SPOTS) {
  const nb = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) nb.push(built.get((TX + dx) + ',' + (TZ + dz)));
  const c = built.get(TX + ',' + TZ), blds = nb.flatMap(n => n.coll.filter(b => sp.isBldg(b)).flatMap(b => cc.quads(b))), roads = nb.flatMap(n => n.roads);
  const ctx = { tx: TX, tz: TZ, coll: c.coll, H: HD, roads, rd: sp.run(sp.roadIndex(roads, 9, undefined, 0.3)), bAt: sp.gridIndex(blds, b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]), mk };
  const items = AL.place(ctx), R = AL.placeSteps.last;
  const rub = items.filter(it => it.s[0] === 12 && it.s[2] === 9);
  assert.equal(rub.length, R.playgrounds.length, 'one rubber pad per playground');
  const near = R.playgrounds.filter(p => Math.hypot(p.x - x, p.z - z) < 250);
  assert.ok(near.length >= 1, `${id}: a playground within 250 m (${R.playgrounds.map(p => Math.hypot(p.x - x, p.z - z).toFixed(0))})`);
  let worst = 0;
  for (const it of rub) for (let k = 0; k <= 24; k++) for (const [u, v] of [[k / 24 - 0.5, -0.5], [k / 24 - 0.5, 0.5], [-0.5, k / 24 - 0.5], [0.5, k / 24 - 0.5]]) { const q = topPt(it, u, v); worst = Math.max(worst, q.y - HD(q.x, q.z)); }
  assert.ok(worst <= 0.25, `${id}: rubber pad edge at most 0.25 m over the ground (${worst.toFixed(3)})`);
  res[id] = { playgrounds: R.playgrounds.length, edgeMax: +worst.toFixed(3), within250: near.map(p => `${(O.lat - p.z / O.kz).toFixed(5)},${(O.lon + p.x / O.kx).toFixed(5)} (${Math.hypot(p.x - x, p.z - z).toFixed(0)} m)`) };
}
// 2
const near = [...built.values()];
const cc2 = new ChunkCollider(); for (const c of near) cc2.setChunk(`${c.tx},${c.tz}`, c.coll);
function* ways(x, z) { const c = near.find(c => c.tx === Math.floor(x / CHUNK_SIZE) && c.tz === Math.floor(z / CHUNK_SIZE)); if (c) yield* c.roads; }
const streamerOf = () => ({ root: { children: [] }, mats: { shop: new THREE.MeshBasicMaterial(), road: new THREE.MeshBasicMaterial() }, committedCount: 1, hasTerrainAt: () => true, roadWaysAround: ways, korea: { buildChunk: async () => ({ signs: [] }) } });
const M4 = new THREE.Matrix4(), P = new THREE.Vector3(), Qq = new THREE.Quaternion(), S = new THREE.Vector3();
for (const [id, x, z] of SPOTS) {
  const scene = new THREE.Scene(), st = { x, z }, layer = AL.create({ scene, streamer: streamerOf(), coll: cc2, isLowSpec: () => false, heightAt: HD, manifest: { origin: O, chunks: {} } });
  for (let f = 0; f < 4000 && (f < 10 || layer.busy); f++) { layer.update(1 / 60, st); await new Promise(r => setImmediate(r)); }
  const m = layer.mesh;
  assert.equal(m.name, 'apt-lots');
  assert.ok(!scene.getObjectByName('apt-playground'), 'no apt-playground mesh outside Seoul');
  const pg = [...(m.userData.playgrounds?.values() || [])].flat().filter(p => Math.hypot(p.x - x, p.z - z) < 250);
  assert.ok(pg.length >= 1, `${id}: runtime playground within 250 m`);
  for (const p of pg) {
    let hit = false;
    for (let i = 0; i < m.count && !hit; i++) { m.getMatrixAt(i, M4); M4.decompose(P, Qq, S); hit = Math.hypot(P.x - p.x, P.z - p.z) < 0.01 && Math.abs(S.x - 12) < 1e-6 && Math.abs(S.z - 9) < 1e-6; }
    assert.ok(hit, `${id}: rubber pad drawn at the playground`);
  }
  res[id].runtime = { boxes: m.count, playgroundsWithin250: pg.length };
  layer.dispose();
}
console.log(`[PASS] regional-apt-lots-playgrounds ${JSON.stringify(res)}`);
process.exit(0);
