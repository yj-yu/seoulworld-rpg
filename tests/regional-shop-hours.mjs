// [BLDG-D] gpu-a shots-1213-y 충장로 2, 동성로 2: 1층 가게 영업시간(public/props/shop-hours.js)과 밤 간판 글자 발광(public/props/town-fronts.js)
//   금요일 21시 번화가 1층이 거의 모두 셔터였음(두 층 다 '밤'이면 셔터). 이제 게임 시계(__game.clockH)가 있으면 가게마다 닫는 시각(도심 21.5 ~ 23.5시, 10 % 24시간)부터 셔터
//  1. shop-hours: 시계 없으면 null, 닫는 시각 분포(도심 24시간 약 10 %, 읍내 약 5 %, 나머지 범위 안), isOpen
//  2. 런타임 shop-fronts(충장로 35.1488,126.9158 / 동성로 35.8705,128.5965 청크): 21시 밤 셔터 = 빈 가게뿐, 탁자 다 나옴. 23:45,03시는 24시간 가게 말고 다 셔터,
//     12시 낮은 빈 가게 셔터 + 진열대. 그려진 수 = 규칙으로 센 수. 시계 없으면 예전 밤 셔터 수 그대로
//  3. 런타임 town-fronts('fullk', 공용부에 shop-fronts 헬퍼): 21시 유리(ph 2)가 셔터(ph 1)보다 많고 23:45엔 셔터가 대부분, 띠 칸 유리 부품(st)은 hk가 그 칸 shop-fronts 셔터 자리,
//     간판 글자 재질 = 같은 Lambert(emissiveMap = 아틀라스), 밤 발광 > 1, 낮 0. 시계 없으면 예전 낮,밤 규칙
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { ChunkCollider } from '../src/streamer.js';
import { ROOF_PALETTE, CHUNK_SIZE } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';

const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
const O = manifest.origin, toXZ = (lat, lon) => [(lon - O.lon) * O.kx, -(lat - O.lat) * O.kz];
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const origFetch = globalThis.fetch;
const raws = [];
globalThis.fetch = async url => {
  const s = String(url);
  if (s.endsWith('korea-overview.bin')) { const b = fs.readFileSync('public/data/korea-overview.bin'); return { ok: true, arrayBuffer: async () => ab(b) }; }
  if (s.endsWith('korea-atlas.json')) return { ok: true, json: async () => JSON.parse(fs.readFileSync('public/data/korea-atlas.json', 'utf8')) };
  const i = s.indexOf('korea/');
  if (i >= 0) { const fp = path.join('public', s.slice(i)); if (!fs.existsSync(fp)) return { ok: false, status: 404 }; const b = fs.readFileSync(fp); return { ok: true, status: 200, arrayBuffer: async () => ab(b) }; }
  return new Response(null, { status: 404 });
};
try {
  const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() });
  await kr.readyP;
  for (const [label, lat, lon] of [['chungjang', 35.1488, 126.9158], ['dongseong', 35.8705, 128.5965]]) {
    const [wx, wz] = toXZ(lat, lon), tx = Math.floor(wx / CHUNK_SIZE), tz = Math.floor(wz / CHUNK_SIZE);
    assert.ok(!manifest.chunks[`${tx},${tz}`], `${label} is not a Seoul chunk`);
    raws.push({ label, tx, tz, kr: true, buf: (await kr.buildChunk(tx, tz)).raw });
  }
} finally { globalThis.fetch = origFetch; }

let last, rr;
const ready = new Promise(r => { rr = r; });
globalThis.self = { location: { href: 'https://example.test/src/chunk-worker.js' }, postMessage(v) { last = v; if (v.type === 'ready') rr(); } };
globalThis.postMessage = (...a) => globalThis.self.postMessage(...a);
globalThis.fetch = async () => ({ json: async () => ({ circles: [] }) });
const built = [];
try {
  await import('../src/chunk-worker.js');
  self.onmessage({ data: { type: 'init', grid: { x0: -25000, z0: -25000, nx: 2, nz: 2, cell: 50000 }, tables: WORKER_TABLES, roofPalette: ROOF_PALETTE } });
  await ready;
  for (const r of raws) {
    last = null;
    self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.buf.slice(0) } });
    assert.equal(last?.type, 'built', `${r.label} build`);
    built.push({ ...r, ...last });
  }
} finally {
  delete globalThis.self;
  globalThis.fetch = origFetch;
}
const sp = await import('../src/street-props.js');
const sf = await import('../src/shop-fronts.js');
const ps = await import('../src/projecting-signs.js');
const makeGeo = p => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(p.norm, 3)); g.setAttribute('color', new THREE.BufferAttribute(p.col, 3)); if (p.idx) g.setIndex(new THREE.BufferAttribute(p.idx, 1)); return g; };
const HR = await import('../public/props/shop-hours.js');
// 1
delete globalThis.__game;
assert.equal(HR.clockHour(), null, 'no clock');
globalThis.__game = { clockH: () => 21.25 }; assert.equal(HR.clockHour(), 21.25); delete globalThis.__game;
for (const dense of [true, false]) {
  let inf = 0; const N = 4000, [a, b] = dense ? HR.DT_CL : HR.TOWN_CL;
  for (let i = 0; i < N; i++) { const cl = HR.closesAt((i + 0.5) / N, dense); if (cl === Infinity) inf++; else assert.ok(cl >= a && cl <= b, 'closing hour in range'); }
  assert.ok(Math.abs(inf / N - (dense ? 0.1 : 0.05)) < 0.01, `24 h share ${inf / N}`);
}
assert.ok(!HR.isOpen(9.5, 22) && HR.isOpen(21, 21.5) && !HR.isOpen(22, 21.5) && HR.isOpen(3, Infinity) && !HR.isOpen(3, 23));
const res = {};
const { facesFromShop } = ps, { placeBoardsSteps } = await import('../src/sidewalk-boards.js'), { lin } = await import('../src/rooftop-props.js');
const L = { THREE, createStreetProps: sp.createStreetProps, pip: sp.pip, run: sp.run, mergeParts: sp.mergeParts, warm: sp.warm, isBldg: sp.isBldg, ring: sp.ring, hash: sp.hash, facesFromShop, placeBoardsSteps, groundIndex: sp.groundIndex, lin };
const TFM = await import('../public/props/town-fronts.js'), TF = TFM.make(L);
const cvs = { getContext: () => new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ({ data: new Uint8ClampedArray(4), width: 1 }), set: (t, k, v) => { t[k] = v; return true; } }), width: 0, height: 0 };
const step = async (layer, p) => { for (let f = 0; f < 4000 && (f < 5 || layer.busy || (!layer.items.length && f < 400)); f++) { layer.update(1 / 60, p); await new Promise(r => setImmediate(r)); } };
for (const c of built) {
  const coll = new ChunkCollider(); coll.setChunk(`${c.tx},${c.tz}`, c.coll);
  const cx = c.tx * 500, cz = c.tz * 500, p = { x: cx + 250, y: 0, z: cz + 250 };
  const shopMat = new THREE.MeshBasicMaterial(), roadMat = new THREE.MeshBasicMaterial(), grp = new THREE.Group();
  grp.add(new THREE.Mesh(makeGeo(c.shop), shopMat)); if (c.road) grp.add(new THREE.Mesh(makeGeo(c.road), roadMat));
  for (const m of grp.children) m.geometry.computeBoundingSphere();
  const streamer = { root: { children: [grp] }, mats: { shop: shopMat, road: roadMat }, committedCount: 1, hasTerrainAt: () => true, *roadWaysAround(x, z, r) { if (x - r < cx + 500 && x + r > cx && z - r < cz + 500 && z + r > cz) yield* c.roadSegs; } };
  const r = res[c.label] = {};
  const at = (layer, h, ei) => { if (h === null) delete globalThis.__game; else globalThis.__game = { clockH: () => h }; shopMat.emissiveIntensity = ei; layer.update(1 / 60, p); return layer.meshes.map(m => m.count); };
  // 2 shop-fronts
  {
    const layer = sf.createShopFronts({ scene: new THREE.Scene(), streamer, coll, isLowSpec: () => false, heightAt: () => 0, manifest: { chunks: {} } });
    delete globalThis.__game; shopMat.emissiveIntensity = 0.04; await step(layer, p);
    const I = layer.items, vac = I.filter(it => it.t === 1 && it.ph === 0).length, sh = I.filter(it => it.t === 1 && it.ph === 1), tabs = I.filter(it => it.t === 2).length, stands = I.filter(it => it.t === 1 && it.ph === 2);
    assert.ok(sh.length >= 30, `${c.label}: night shutter items (${sh.length})`);
    const old = at(layer, null, 1.15);
    assert.equal(old[1], vac + sh.length, `${c.label}: no clock = old night shutters`);
    const closed = h => sh.filter(it => !HR.isOpen(h, HR.closesAt(HR.shopKey(it), true))).length, openOf = (h, a) => a.filter(it => HR.isOpen(h, HR.closesAt(HR.shopKey(it), true))).length;
    const n21 = at(layer, 21, 1.15);
    assert.equal(n21[1], vac + closed(21), `${c.label}: 21 h shutters by hour`); assert.equal(closed(21), 0, 'downtown shops open at 21 h');
    assert.equal(n21[2], openOf(21, I.filter(it => it.t === 2)), `${c.label}: 21 h tables of open shops`); assert.equal(n21[2], tabs);
    const n23 = at(layer, 23.75, 1.15), n03 = at(layer, 3, 1.15);
    assert.equal(n23[1], vac + closed(23.75)); assert.equal(n03[1], vac + closed(3));
    assert.ok(closed(23.75) >= 0.8 * sh.length && closed(23.75) < sh.length, `${c.label}: late night mostly shut, 24 h stores open (${closed(23.75)}/${sh.length})`);
    const n12 = at(layer, 12, 0.04);
    assert.equal(n12[1], vac + openOf(12, stands), `${c.label}: noon = vacant shutters + stands`);
    Object.assign(r, { shutters: sh.length, vacant: vac, at21: n21[1] - vac, at2345: n23[1] - vac, at03: n03[1] - vac, tables21: n21[2], tables2345: n23[2] });
    layer.dispose();
  }
  // 3 town-fronts
  {
    globalThis.document = { createElement: () => cvs };
    const layer = TF.create({ scene: new THREE.Scene(), streamer, coll, isLowSpec: () => false, heightAt: () => 0, manifest: { chunks: {} } });
    delete globalThis.document;
    delete globalThis.__game; shopMat.emissiveIntensity = 0.04; await step(layer, p);
    const I = layer.items, ph1 = I.filter(it => it.ph === 1), ph2 = I.filter(it => it.ph === 2), st2 = ph2.filter(it => it.st);
    const txt = layer.meshes[1], mat = txt.material;
    assert.ok(mat instanceof THREE.MeshLambertMaterial && mat.emissiveMap === mat.map && mat.map, `${c.label}: sign letters glow through the same Lambert material`);
    // 띠 칸 유리 부품 열쇠 = shop-fronts 셔터 자리
    const sfi = sf.placeShopFronts({ tx: c.tx, tz: c.tz, coll: c.coll, bAt: sp.gridIndex(c.coll.filter(b => !b.bx && !b.tank && !b.ledge).flatMap(b => coll.quads(b)), b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]), rd: sp.run(sp.roadIndex(c.roadSegs, 9, undefined, 0.3)), H: () => 0, ter: () => true, shop: makeGeo(c.shop), rm: c.road ? [makeGeo(c.road)] : [], kr: true });
    const shK = new Set(sfi.filter(it => it.t === 1 && it.ph === 1).map(it => HR.shopKey(it)));
    assert.ok(st2.length > 0 && st2.every(it => typeof it.hk === 'number' && shK.has(HR.shopKey(it))), `${c.label}: strip glass keyed to its shop-fronts shutter (${st2.length})`);
    const day = at(layer, null, 0.04), night = at(layer, null, 1.15);
    assert.equal(day[0] - ph2.length, night[0] - ph1.length, `${c.label}: no clock = old day glass / night shutters`);
    assert.ok(mat.emissiveIntensity > 1, `${c.label}: signs glow at night (${mat.emissiveIntensity})`);
    at(layer, 12, 0.04); assert.equal(mat.emissiveIntensity, 0, 'no sign glow by day');
    const vis = h => { const CL = HR.closingTimes(I, it => !it.st && (it.ph === 1 || it.ph === 2), it => it.t === 0 && (it.st || Math.abs(it.s[1] - 2.5) < 1e-9)), op = it => HR.isOpen(h, it.st ? HR.closesAt(HR.shopKey(it), true) : CL.get(it)); return { g: ph2.filter(op).length, own: ph2.filter(it => !it.st && op(it)).length, s: ph1.filter(it => !op(it)).length }; };
    const base = I.filter(it => it.t === 0 && !it.ph).length;
    const n21 = at(layer, 21, 1.15), v21 = vis(21), n23 = at(layer, 23.75, 1.15), v23 = vis(23.75);
    assert.equal(n21[0], Math.min(8000, base + v21.g + v21.s), `${c.label}: 21 h boxes by hour`); assert.equal(n23[0], Math.min(8000, base + v23.g + v23.s));
    assert.ok(v21.own > 2 * v21.s && v23.s > 2 * v23.own, `${c.label}: open at 21 h, shut at 23:45 (${JSON.stringify([v21, v23])})`);
    Object.assign(r, { tfGlass21: v21.own, tfShut21: v21.s, tfGlass2345: v23.own, stripGlass21: v21.g - v21.own, stripGlass2345: v23.g - v23.own, tfShut2345: v23.s, strip: st2.length, glow: +mat.emissiveIntensity.toFixed(2) });
    layer.dispose();
  }
}
delete globalThis.__game;
console.log('[PASS] regional-shop-hours', JSON.stringify(res));
process.exit(0);
