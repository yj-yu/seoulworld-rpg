// [BLDG-D] gpu-a shots-1213-v 송도 5: 신도시 고층 사무동 1층(public/props/town-fronts.js isDowntownEdgeX 탑 규칙 DT_TH, DT_TA; mode 'dtx', 런타임 'full')
//   송도 37.3900,126.6380 상업(k 3) 30 ~ 70 m 탑 둘레엔 워커 상가 띠가 하나도 없어 띠 면 수 규칙(isDowntownEdge, 밀집 k 2)으로는 1층이 위층과 같은 유리였음
//  워커 빌드(자리마다 3 × 3, 가운데 청크): 송도 둘(37.3900,126.6380 / 37.3920,126.6400)
//  1. 모든 dtx 항목은 isDowntownEdgeX인 변(길,마당,골목) 앞 1.3 m 안, 상자 모서리가 다른 건물 밖, 차양 끝이 차도 밖, 낱말은 도심 낱말
//  2. 예전 dt 항목은 dtx에 모두 그대로, 'full' = 읍내 + dtx, 쏜 자리 70 m 탑(가운데 150 m 안 k 3, 25 m 이상, 1500 m² 이상)에 항목 ≥ 50
//  3. corner-stores는 탑 변에 가게를 안 냄. 4. 런타임(송도 1, 'full'): 탑 변 위 항목 ≥ 50, 상자,글자 수가 MAX 안(잘림 없음)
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
const SPOTS = [['songdo-5', 37.3900, 126.6380], ['songdo-5b', 37.3920, 126.6400]].map(([id, la, lo]) => { const [x, z] = toXZ(la, lo); return [id, x, z, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)]; });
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
  for (const [k, r] of raws) { last = null; self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.buf.slice(0) } }); assert.equal(last?.type, 'built'); built.set(k, { ...r, coll: last.coll, roads: last.roadSegs, shop: last.shop }); }
} finally { delete globalThis.self; globalThis.fetch = origFetch; }
const sp = await import('../src/street-props.js');
const L = { THREE, createStreetProps: sp.createStreetProps, pip: sp.pip, run: sp.run, mergeParts: sp.mergeParts, warm: sp.warm, isBldg: sp.isBldg, ring: sp.ring, hash: sp.hash };
const cc = new ChunkCollider(); for (const [k, c] of built) cc.setChunk(k, c.coll);



const makeGeo = p => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(p.norm, 3)); g.setAttribute('color', new THREE.BufferAttribute(p.col, 3)); if (p.idx) g.setIndex(new THREE.BufferAttribute(p.idx, 1)); return g; };
const TFM = await import('../public/props/town-fronts.js'), TF = TFM.make(L), CS = (await import('../public/props/corner-stores.js')).make(L);
const DTW = new Set([0, 2, 5, 9, 10, 14]), res = {};
let seo = null;
for (const [id, x, z, TX, TZ] of SPOTS) {
  const nb = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) nb.push(built.get((TX + dx) + ',' + (TZ + dz)));
  const c = built.get(TX + ',' + TZ), blds = nb.flatMap(n => n.coll.filter(b => !b.bx && !b.tank && !b.ledge).flatMap(b => cc.quads(b))), roads = nb.flatMap(n => n.roads);
  const rd = sp.run(sp.roadIndex(roads, 9, undefined, 0.3)), bAt = sp.gridIndex(blds, b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]);
  const shop = c.shop ? makeGeo(c.shop) : null, ctx = { tx: TX, tz: TZ, coll: c.coll, bAt, rd, H: () => 0, shop };
  const P0 = shop?.attributes.position.array || [], N0 = shop?.attributes.normal.array || [], bf = [];
  for (let v = 0; v + 3 < P0.length / 3; v += 4) bf.push([(P0[v * 3] + P0[v * 3 + 3]) / 2, (P0[v * 3 + 2] + P0[v * 3 + 5]) / 2, N0[v * 3], N0[v * 3 + 2], Math.hypot(P0[v * 3 + 3] - P0[v * 3], P0[v * 3 + 5] - P0[v * 3 + 2])]);
  const dt = TF.placeDowntownX(ctx), rec = { ...TF.placeSteps.last };
  assert.deepEqual(TF.placeDowntownX(ctx), dt, 'deterministic');
  const old = TF.placeDowntown(ctx), DX = new Set(dt.map(it => JSON.stringify(it)));
  assert.ok(old.every(it => DX.has(JSON.stringify(it))), `${id}: every old downtown item kept`);
  // 쏜 자리 둘레 탑(k 3, 25 m 이상, 1500 m² 이상) 항목
  const towers = c.coll.filter(b => sp.isBldg(b) && b.k === 3 && b.top >= TFM.DT_TH && (b.x1 - b.x0) * (b.z1 - b.z0) >= TFM.DT_TA && Math.hypot((b.x0 + b.x1) / 2 - x, (b.z0 + b.z1) / 2 - z) < 150);
  const onT = dt.filter(it => towers.some(b => it.x > b.x0 - 2 && it.x < b.x1 + 2 && it.z > b.z0 - 2 && it.z < b.z1 + 2)).length;
  if (id === 'songdo-5') assert.ok(towers.length >= 2 && onT >= 50 && old.length < onT, `${id}: office towers get ground-floor fronts (${towers.length} towers, ${onT} items, old ${old.length})`);
  assert.ok(rec.dtEdges >= 10 && rec.dtCells >= 25, `${id}: downtown edges ${JSON.stringify(rec)}`);
  // 도심 변(테스트가 다시 셈: 같은 판정 함수)
  const edges = [], inO = (b, px, pz) => bAt(px, pz).some(o => o !== b && sp.isBldg(o) && sp.pip(px, pz, o.pts));
  for (const b of c.coll) {
    if (!sp.isBldg(b) || !(b.pts?.length >= 6)) continue;
    const P = b.pts, n = P.length >> 1; let s2 = 0;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; s2 += P[i * 2] * P[j * 2 + 1] - P[j * 2] * P[i * 2 + 1]; }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = P[i * 2], az = P[i * 2 + 1], dx = P[j * 2] - ax, dz = P[j * 2 + 1] - az, l = Math.hypot(dx, dz);
      if (l < 4) continue;
      const ux = dx / l, uz = dz / l, sg = s2 < 0 ? -1 : 1, nx = uz * sg, nz = -ux * sg, mx = ax + dx / 2, mz = az + dz / 2;
      if (!TFM.isDowntownEdgeX(b, b.top, mx, mz, bf, sp.hash)) continue;
      const onRoad = [1.5, 3, 4.5, 6].some(d => rd(mx + nx * d, mz + nz * d, 0, 4, 1, 1));
      if (bf.some(([fx0, fz0, fx, fz, fl]) => Math.hypot(fx0 - mx, fz0 - mz) < l / 2 + fl / 2 + 0.5 && fx * nx + fz * nz > 0.9 && Math.abs((fx0 - mx) * nx + (fz0 - mz) * nz) < 0.6)) continue;
      let clear = true;
      if (onRoad) { const dr = [1.5, 3, 4.5, 6].find(d => rd(mx + nx * d, mz + nz * d, 0, 4, 1, 1)); for (let d = 0.5; d <= dr + 1e-9; d += 0.5) if (inO(b, mx + nx * d, mz + nz * d)) clear = false; }
      // 길 없는 변은 블록 안 마당 변(town-fronts clearPlaza: 벽 앞 0.5 ~ PLAZA m 다른 건물 밖, 길 0.5 m 밖; tests/regional-downtown-fronts-plaza.mjs)
      else for (let d = 0.5; d <= TFM.PLAZA + 1e-9; d += 0.5) { const px = mx + nx * d, pz = mz + nz * d; if (inO(b, px, pz) || rd(px, pz, 0.5, 9, 0, 1)) clear = false; }
      // 마당이 막혔으면 골목 변(town-fronts lane: 등급 1 ~ 9 길 TFM.LANE 앞, 벽에서 그 길까지 다른 건물 밖; gpu-a shots-1213-t)
      if (!onRoad && !clear) { const dl = TFM.LANE.find(d => rd(mx + nx * d, mz + nz * d, 0, 9, 1, 1)); if (dl !== undefined) { clear = true; for (let d = 0.5; d <= dl + 1e-9; d += 0.5) if (inO(b, mx + nx * d, mz + nz * d)) clear = false; } }
      edges.push({ b, ax, az, ux, uz, nx, nz, l, clear });
    }
  }
  // 항목의 변 = 같은 방향(yaw = 바깥 법선)이고 벽 거리 d가 가장 작은 변(맞벽 건물이 0.7 m 앞에 같은 방향 변을 가질 수 있음)
  const onEdge = it => { let best = null, bd = Infinity; for (const e of edges) { if (!e.clear || Math.abs(Math.sin(it.yaw) - e.nx) > 1e-3 || Math.abs(Math.cos(it.yaw) - e.nz) > 1e-3) continue; const px = it.x - e.ax, pz = it.z - e.az, a = px * e.ux + pz * e.uz, d = px * e.nx + pz * e.nz; if (a > -0.6 && a < e.l + 0.6 && d > -0.1 && d < 1.3 && d < bd) { bd = d; best = e; } } return best; };
  let vac = 0, words = 0;
  for (const it of dt) {
    const e = onEdge(it);
    assert.ok(e, `${id}: item on a downtown edge at ${it.x.toFixed(1)},${it.z.toFixed(1)}`);
    assert.ok((e.b.k === 3 || e.b.k === 2 && e.b.top <= TFM.DT_K2MAX) && e.b.top > 8.5, 'tall commercial building (k 2 mid-rise up to DT_K2MAX in dense shop areas)');
    assert.ok(e.clear, `${id}: open frontage from the wall to the road (not a gap between buildings)`);
    if (it.t === 1) { assert.ok(DTW.has(it.g), `downtown word only (${it.g})`); words++; continue; }
    const cy = Math.cos(it.yaw), sy = Math.sin(it.yaw), hx = Math.abs(it.s[0]) / 2, hz = it.s[2] * Math.cos(it.p || 0) / 2;
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const px = it.x + cy * p * hx + sy * q * hz, pz = it.z - sy * p * hx + cy * q * hz; assert.ok(!inO(e.b, px, pz), `${id}: box corner not in another building`); }
    if (it.p) for (const p of [-1, 1]) { const ox = it.x + cy * p * hx + sy * hz, oz = it.z - sy * p * hx + cy * hz; assert.ok(!rd(ox, oz, -0.3, 5, 0, 1), `${id}: awning outer edge off the carriageway`); }
    if (it.ph === 0 && Math.abs(it.s[1] - 2.5) < 1e-9 && Math.abs(it.s[2] - 0.06) < 1e-9) vac++;
  }
  // 2
  const town = TF.place(ctx);
  // 읍내 항목 가운데가 도심 변 안쪽(양 끝 0.3 m 안쪽, 벽 앞 1.3 m 안)이면 안 됨(이웃 저층 건물이 같은 줄이면 끝에서 닿을 수 있어 끝은 뺌)
  const inside = it => edges.filter(e => e.clear).some(e => { const px = it.x - e.ax, pz = it.z - e.az, a = px * e.ux + pz * e.uz, d = px * e.nx + pz * e.nz; return a > 0.3 && a < e.l - 0.3 && d > -0.1 && d < 1.3; });
  // 가게 전면(틀,셔터: 높이 2.5 m 상자)만 본다. 읍내 돌출 세로 간판,철물은 이웃 저층 건물 끝 0.8 m 안에 서서 맞벽 높은 건물 앞까지 나올 수 있음(가게 둘이 겹치는 것은 아님)
  assert.ok(!town.filter(it => it.t === 0 && Math.abs(it.s[1] - 2.5) < 1e-9).some(inside), `${id}: the town rule puts no shop front on downtown edges`);
  const all = sp.run(TF.placeSteps({ ...ctx, mode: 'full' }));
  assert.equal(all.length, town.length + dt.length, 'runtime layer = town + widened downtown');
  // 3
  CS.place(ctx);
  for (const s0 of CS.placeSteps.last.stores || []) assert.ok(!edges.filter(e => e.clear).some(e => { const px = s0.x - e.ax, pz = s0.z - e.az, a = px * e.ux + pz * e.uz, d = px * e.nx + pz * e.nz; return a > 0.3 && a < e.l - 0.3 && d > -0.1 && d < 1.3; }), `${id}: no corner store on a downtown edge`);
  res[id] = { towerItems: onT, oldItems: old.length, items: dt.length, edges: rec.dtEdges, cells: rec.dtCells, vacant: rec.dtVacant, words, boxes: dt.length - words, town: town.length };
  if (id === 'songdo-5') seo = { TX, TZ, onEdge, dtN: dt.length };
}
// 4 런타임(송도 1)
{
  const { TX, TZ, onEdge } = seo, cx = TX * 500, cz = TZ * 500;
  const coll = new ChunkCollider(), shopMat = new THREE.MeshBasicMaterial(), grp = new THREE.Group();
  for (const c of built.values()) { coll.setChunk(`${c.tx},${c.tz}`, c.coll); if (c.shop) { const g = makeGeo(c.shop); g.computeBoundingSphere(); grp.add(new THREE.Mesh(g, shopMat)); } }
  shopMat.emissiveIntensity = 0.04;
  const segs = [...built.values()].flatMap(c => c.roads);
  const streamer = { root: { children: [grp] }, mats: { shop: shopMat }, committedCount: 1, hasTerrainAt: () => true, *roadWaysAround(x, z, r) { yield* segs; } };
  const cvs = { getContext: () => new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ({ data: new Uint8ClampedArray(4), width: 1 }), set: (t, k, v) => { t[k] = v; return true; } }), width: 0, height: 0 };
  globalThis.document = { createElement: () => cvs };
  const scene = new THREE.Scene(), layer = TF.create({ scene, streamer, coll, isLowSpec: () => false, heightAt: () => 0, manifest: { chunks: {} } });
  delete globalThis.document;
  const p = { x: cx + 250, y: 0, z: cz + 250 };
  for (let f = 0; f < 4000 && (f < 5 || layer.busy || (!layer.items.length && f < 400)); f++) { layer.update(1 / 60, p); await new Promise(r => setImmediate(r)); }
  const n0 = layer.items.filter(i => i.t === 0).length, n1 = layer.items.filter(i => i.t === 1).length;
  const day = layer.meshes.map(m => m.count), dayGlass = layer.items.filter(it => it.ph === 2).length;
  shopMat.emissiveIntensity = 1.15; layer.update(1 / 60, p);
  const night = layer.meshes.map(m => m.count), nightShut = layer.items.filter(it => it.ph === 1).length;
  assert.equal(day[1], n1, 'every letter plate drawn (no cap)');
  assert.equal(day[0], n0 - layer.items.filter(it => it.t === 0 && it.ph === 1).length, 'every day box drawn (no cap)');
  assert.equal(day[0] - dayGlass, night[0] - nightShut, 'day glass swapped for night shutters');
  // 도심 항목이 실제 런타임 층에 들어감(송도 가운데 청크 넓힌 도심 변 위 항목)
  const onDt = layer.items.filter(it => onEdge(it)).length;
  assert.ok(onDt >= 50, `runtime draws the downtown fronts (${onDt})`);
  res.runtime = { day, night, items: layer.items.length, onDowntownEdges: onDt };
  layer.dispose();
}
console.log('[PASS] regional-tower-fronts', JSON.stringify(res));
process.exit(0);
