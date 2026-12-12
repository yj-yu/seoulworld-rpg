// [BLDG-D] gpu-a shots-1213-t 광주 5(상무 35.1530,126.8500 / 35.1500,126.8510): 지방 워커 상가 띠 1층이 칸마다 같은 회색 셔터,유리 무늬
//   public/props/town-fronts.js 'strip' 모드(런타임 'full'에 들어감; 'town','dt','all'엔 없음): shop-fronts 칸마다 해시로 통유리 앞 40 %, 타일 벽 + 창 25 %, 그대로 35 %
//   검사: 칸 수,비율, 부품이 제 칸 안,셔터 함 밑,벽 앞 0.02 ~ 0.09 m, 문 자리 안 덮음, 빈 가게(낮 셔터) 칸엔 없음, 낮만(ph 2) 유리 = 밤 셔터 칸,
//   색 조합 다양, 같은 입력 같은 결과, 'town','dt','all' 항목은 그대로(L에 shop-fronts 공용부가 없으면 strip 없음), 런타임 층이 그림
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
const SPOTS = [['sangmu-a', 35.1530, 126.8500], ['sangmu-b', 35.1500, 126.8510], ['chungjang', 35.1488, 126.9160]].map(([id, la, lo]) => { const [x, z] = toXZ(la, lo); return [id, x, z, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)]; });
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
const { facesFromShop } = await import('../src/projecting-signs.js'), { placeBoardsSteps } = await import('../src/sidewalk-boards.js'), { lin } = await import('../src/rooftop-props.js');
const LF = { ...L, facesFromShop, placeBoardsSteps, groundIndex: sp.groundIndex, lin };
const TFM = await import('../public/props/town-fronts.js'), TF = TFM.make(LF), TF0 = TFM.make(L), SFM = (await import('../public/props/shop-fronts.js')).make(LF);

const res = {}, combos = new Set();
let tot = 0, glz = 0, til = 0, none = 0, rt = null;
for (const [id, x, z, TX, TZ] of SPOTS) {
  const nb = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) nb.push(built.get((TX + dx) + ',' + (TZ + dz)));
  const c = built.get(TX + ',' + TZ), blds = nb.flatMap(n => n.coll.filter(b => !b.bx && !b.tank && !b.ledge).flatMap(b => cc.quads(b))), roads = nb.flatMap(n => n.roads);
  const rd = sp.run(sp.roadIndex(roads, 9, undefined, 0.3)), bAt = sp.gridIndex(blds, b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]);
  const shop = c.shop ? makeGeo(c.shop) : null, ctx = { tx: TX, tz: TZ, coll: c.coll, bAt, rd, H: () => 0, shop, ter: () => true };
  const all = sp.run(TF.placeSteps({ ...ctx, mode: 'full' })), rec = { ...TF.placeSteps.last }, all0 = sp.run(TF0.placeSteps({ ...ctx, mode: 'full' }));
  assert.deepEqual(sp.run(TF.placeSteps({ ...ctx, mode: 'full' })), all, `${id}: deterministic`);
  for (const m of ['town', 'dt', 'all']) assert.deepEqual(sp.run(TF.placeSteps({ ...ctx, mode: m })), sp.run(TF0.placeSteps({ ...ctx, mode: m })), `${id}: mode ${m} has no strip items`);
  assert.deepEqual(sp.run(TF.placeSteps({ ...ctx, mode: 'strip' })), all.filter(it => it.st), `${id}: mode strip = the strip part of full`);
  const st = all.filter(it => it.st), rest = all.filter(it => !it.st);
  assert.deepEqual(rest, all0, `${id}: town and downtown items unchanged`);
  const sfi = sp.run(SFM.placeSteps({ ...ctx, rm: [], kr: true }));
  const hs = sfi.filter(it => it.t === 0 && it.s[2] > 0), doors = sfi.filter(it => it.t === 0 && it.s[2] < 0), sh = sfi.filter(it => it.t === 1 && it.ph !== 2);
  assert.ok(rec.stripCells >= 30, `${id}: strip cells ${JSON.stringify(rec)}`);
  let gl = 0, tl = 0;
  for (const h of hs) {
    const ux = Math.cos(h.yaw), uz = -Math.sin(h.yaw), nx = Math.sin(h.yaw), nz = Math.cos(h.yaw), w = h.s[0] + 0.4;
    const mine = st.filter(it => Math.abs(it.yaw - h.yaw) < 1e-9 && Math.abs((it.x - h.x) * ux + (it.z - h.z) * uz) <= w / 2 + 1e-6 && Math.abs((it.x - h.x) * nx + (it.z - h.z) * nz) < 0.2);
    const vac = sh.find(q => Math.hypot(q.x - h.x, q.z - h.z) < 1e-3 && q.ph === 0), night = sh.find(q => Math.hypot(q.x - h.x, q.z - h.z) < 1e-3 && q.ph === 1);
    if (vac) { assert.equal(mine.length, 0, `${id}: nothing in front of a vacant shutter`); continue; }
    if (!mine.length) { none++; continue; }
    const glass = mine.some(it => it.s[1] > 1.2 && it.s[2] === 0.02);
    glass ? gl++ : tl++;
    combos.add(mine.map(it => it.col.map(v => v.toFixed(3)).join(',')).sort().join('|'));
    const dr = doors.find(q => Math.hypot(q.x - h.x, q.z - h.z) < w / 2 && Math.abs(q.yaw - h.yaw) < 1e-6), ad = dr ? (dr.x - h.x) * ux + (dr.z - h.z) * uz : null;
    for (const it of mine) {
      const a = (it.x - h.x) * ux + (it.z - h.z) * uz, d = (it.x - h.x) * nx + (it.z - h.z) * nz;
      assert.ok(Math.abs(a) + it.s[0] / 2 <= w / 2 - 0.15 + 1e-6, `${id}: inside its cell`);
      assert.ok(it.y + it.s[1] / 2 <= h.y - 0.04 + 1e-6 && it.y - it.s[1] / 2 >= -1e-6, `${id}: below the shutter housing, above ground`);
      assert.ok(d - it.s[2] / 2 >= 0.02 - 1e-6 && d + it.s[2] / 2 <= 0.09 + 1e-6, `${id}: 2 to 9 cm off the wall (${d}, ${it.s[2]})`);
      if (ad !== null) assert.ok(a + it.s[0] / 2 <= ad - 0.5 || a - it.s[0] / 2 >= ad + 0.5, `${id}: door left open`);
      if (it.ph === 2) assert.ok(night, `${id}: day-only glass only where a shutter comes down at night`);
      assert.ok(it.ph === 0 || it.ph === 2, 'no night-only strip part');
    }
  }
  tot += gl + tl; glz += gl; til += tl;
  res[id] = { housings: hs.length, cells: rec.stripCells, glazed: gl, tiled: tl, items: st.length };
  if (id === 'sangmu-a') rt = { TX, TZ, n: st.length };
}
const share = glz / (tot + none);
assert.ok(share > 0.28 && share < 0.52 && til / (tot + none) > 0.15 && til / (tot + none) < 0.35, `variant shares ${glz} ${til} ${none}`);
assert.ok(combos.size >= 12, `colour combinations ${combos.size}`);
// 런타임: town-fronts 층이 strip 부품도 그림(공용부 L에 shop-fronts 공용부가 있을 때)
{
  const { TX, TZ } = rt, cx = TX * 500, cz = TZ * 500;
  const coll = new ChunkCollider(), shopMat = new THREE.MeshBasicMaterial(), grp = new THREE.Group();
  for (const c of built.values()) { coll.setChunk(`${c.tx},${c.tz}`, c.coll); if (c.shop) { const g = makeGeo(c.shop); g.computeBoundingSphere(); grp.add(new THREE.Mesh(g, shopMat)); } }
  shopMat.emissiveIntensity = 0.04;
  const segs = [...built.values()].flatMap(c => c.roads);
  const streamer = { root: { children: [grp] }, mats: { shop: shopMat }, committedCount: 1, hasTerrainAt: () => true, *roadWaysAround() { yield* segs; } };
  const cvs = { getContext: () => new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ({ data: new Uint8ClampedArray(4), width: 1 }), set: (t, k, v) => { t[k] = v; return true; } }), width: 0, height: 0 };
  globalThis.document = { createElement: () => cvs };
  const scene = new THREE.Scene(), layer = TF.create({ scene, streamer, coll, isLowSpec: () => false, heightAt: () => 0, manifest: { chunks: {} } });
  delete globalThis.document;
  const p = { x: cx + 250, y: 0, z: cz + 250 };
  for (let f = 0; f < 4000 && (f < 5 || layer.busy || (!layer.items.length && f < 400)); f++) { layer.update(1 / 60, p); await new Promise(r => setImmediate(r)); }
  const n = layer.items.filter(it => it.st).length, day = layer.meshes[0].count;
  shopMat.emissiveIntensity = 1.15; layer.update(1 / 60, p);
  const night = layer.meshes[0].count;
  assert.ok(n >= 300, `runtime draws strip parts (${n} within the 220 m radius, ${rt.n} in the whole chunk)`);
  assert.ok(day <= 8000 && layer.items.filter(it => it.t === 0).length <= 8000, 'within the box budget');
  res.runtime = { strip: n, day, night };
  layer.dispose();
}
res.share = { glazed: +(glz / (tot + none)).toFixed(2), tiled: +(til / (tot + none)).toFixed(2), combos: combos.size };
console.log('[PASS] regional-strip-fronts', JSON.stringify(res));
process.exit(0);
