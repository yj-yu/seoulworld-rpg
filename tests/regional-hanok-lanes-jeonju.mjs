// [BLDG-D] gpu-a shots-1213-z 2, 4: 전주 한옥마을(35.8160,127.1515 / 35.8178,127.1508) 한옥이 넓은 맨 회색 판에 드문드문(골목,돌담,대문 없음), 19시 마을 캄캄
//   public/props/hanok-lanes.js HERO_QUARTERS(전주): 집 = 히어로 GLB 다각형(palace-kr-hanok-jeonju-*, 경기전) + 히어로 배제 외곽 밖 워커 건물. 골목 자갈,돌담,대문 + 밤 등롱
//  1. 구역 청크 워커 빌드(3 × 3) + placeSteps(hero): 결정적, 유한, 골목,자갈,돌담,대문,등롱 수, 돌담,대문 기둥,등롱 기둥이 히어로 집,배제 밖 워커 건물 밖이고 길(등급 ≤ 6) 0.05 m 밖,
//     대문끼리 10 m 이상, 등롱은 구역 안, 같은 골목 줄 등롱 사이 ≥ LANT/2. hero 없는 호출은 전주에서 빈 결과(예전 그대로)
//  2. 런타임(o.hanokHeroes 주입): 상자 수 = 배치 수, 등롱 머리 = 밤(uGlow > 0)에만 보이고 수 = 등롱 수, 빛 웅덩이(streetlight-pools 재질 그대로), 발광 = GLOW × uGlow, dispose
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { ROOF_PALETTE, CHUNK_SIZE } from '../src/chunk-format.js';
import { ChunkCollider } from '../src/streamer.js';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createKoreaStreamer } from '../src/korea-stream.js';
import { HERO_QUARTERS, GATE_A, LANT } from '../public/props/hanok-lanes.js';
const QUARTERS = HERO_QUARTERS;

const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
const O = manifest.origin;
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
// 2. 구역 원이 닿는 청크 + 이웃
const siteKeys = new Set();
for (const [, la, lo, r] of QUARTERS) { const [x, z] = toXZ(la, lo); for (let tx = Math.floor((x - r) / 500); tx <= Math.floor((x + r) / 500); tx++) for (let tz = Math.floor((z - r) / 500); tz <= Math.floor((z + r) / 500); tz++) siteKeys.add(`${tx},${tz}`); }
const keys = [...new Set([...siteKeys].flatMap(k => { const [tx, tz] = k.split(',').map(Number), o = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) o.push(`${tx + a},${tz + b}`); return o; }))].sort();
const origFetch = globalThis.fetch;
globalThis.fetch = async url => {
  const s = String(url);
  if (s.endsWith('korea-overview.bin')) { const b = fs.readFileSync('public/data/korea-overview.bin'); return { ok: true, arrayBuffer: async () => ab(b) }; }
  if (s.endsWith('korea-atlas.json')) return { ok: true, json: async () => JSON.parse(fs.readFileSync('public/data/korea-atlas.json', 'utf8')) };
  const i = s.indexOf('korea/');
  if (i >= 0) { const fp = path.join('public', s.slice(i)); if (!fs.existsSync(fp)) return { ok: false, status: 404 }; const b = fs.readFileSync(fp); return { ok: true, status: 200, arrayBuffer: async () => ab(b) }; }
  return new Response(null, { status: 404 });
};
const raws = [];
try {
  const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() });
  await kr.readyP;
  for (const k of keys) { const [tx, tz] = k.split(',').map(Number); raws.push({ tx, tz, buf: (await kr.buildChunk(tx, tz)).raw }); }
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
  for (const r of raws) { last = null; self.onmessage({ data: { type: 'build', lod: 'near', buffer: r.buf.slice(0) } }); assert.equal(last?.type, 'built'); built.push({ ...r, coll: last.coll, roadSegs: last.roadSegs }); }
} finally { delete globalThis.self; globalThis.fetch = origFetch; }

const sp = await import('../src/street-props.js');
const L = { THREE, createStreetProps: sp.createStreetProps, pip: sp.pip, hash: sp.hash, run: sp.run, ring: sp.ring, edge: sp.edge, mergeParts: sp.mergeParts, warm: sp.warm, isBldg: sp.isBldg };
const HL = (await import('../public/props/hanok-lanes.js')).make(L);
const LM = JSON.parse(fs.readFileSync('public/data/landmarks-meta.json', 'utf8')), ws = JSON.parse(fs.readFileSync('public/data/world-static.json', 'utf8'));
const hero = HL.heroesOf(O, ws, LM);
assert.ok(hero.houses.length >= 500 && hero.ex.length >= 9, `hero houses ${hero.houses.length}, outlines ${hero.ex.length}`);
const pipF = (x, z, P) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { const xi = P[i], zi = P[i + 1], xj = P[j], zj = P[j + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const inHero = (x, z) => hero.houses.some(b => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && pipF(x, z, b.pts));
const excluded = o => { let cx = 0, cz = 0; const m = o.pts.length / 2; for (let i = 0; i < o.pts.length; i += 2) { cx += o.pts[i]; cz += o.pts[i + 1]; } return hero.ex.some(P => pipF(cx / m, cz / m, P)); };
const byKey = new Map(built.map(c => [`${c.tx},${c.tz}`, c]));
const [qx, qz] = toXZ(QUARTERS[0][1], QUARTERS[0][2]), qr = QUARTERS[0][3];
const N = { lanes: 0, gravel: 0, walls: 0, gates: 0, lanterns: 0 };
for (const c of built) {
  if (!siteKeys.has(`${c.tx},${c.tz}`)) continue;
  const nb = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = byKey.get(`${c.tx + a},${c.tz + b}`); if (q) nb.push(q); }
  const blds = nb.flatMap(q => q.coll.filter(b => sp.isBldg(b) && b.pts)), roads = nb.flatMap(q => q.roadSegs || []);
  const rd = sp.run(sp.roadIndex(roads, 9, undefined, 0.3)), bAt = sp.gridIndex(blds, b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]);
  const inB = (x, z) => inHero(x, z) || bAt(x, z).some(o => sp.isBldg(o) && sp.pip(x, z, o.pts) && !excluded(o));
  const ox = c.tx * 500, oz = c.tz * 500, H = (x, z) => 0.003 * (x - ox) - 0.002 * (z - oz);
  const ctx = { tx: c.tx, tz: c.tz, bAt, rd, H, roads, coll: c.coll, Q: HL.quartersOf(O) };
  assert.deepEqual(HL.place(ctx), [], 'no hero option: Jeonju empty as before');
  const out = HL.place({ ...ctx, hero }), st = HL.placeSteps.last;
  assert.deepEqual(HL.place({ ...ctx, hero }), out, 'deterministic');
  for (const k of Object.keys(N)) N[k] += st[k];
  for (let i = 0; i < st.gateAt.length; i++) for (let j = i + 1; j < st.gateAt.length; j++) assert.ok(Math.hypot(st.gateAt[i][0] - st.gateAt[j][0], st.gateAt[i][1] - st.gateAt[j][1]) >= 10 - 1e-6, 'gates 10 m apart');
  for (const it of out) {
    assert.ok([it.x, it.y, it.z, it.yaw, it.p || 0, ...it.s, ...it.col].every(Number.isFinite) && it.s.every(v => v > 0), 'finite');
    if (it.s[0] === 0.45 || (it.s[0] === 0.28 && it.s[2] === 0.28)) assert.ok(!inB(it.x, it.z) && !rd(it.x, it.z, 0.05, 6), 'wall, gate post clear of hero houses, buildings and roads');
    if (it.s[0] === 0.12 && it.s[1] === 2.4) assert.ok(!inB(it.x, it.z) && !rd(it.x, it.z, 0.3, 6), 'lantern post clear');
    if (it.lh) { assert.ok(Math.hypot(it.x - qx, it.z - qz) <= qr + 15 && !inHero(it.x, it.z), 'lantern in the quarter, outside houses'); assert.ok(it.y > H(it.x, it.z) + 1.5 && it.y < H(it.x, it.z) + 2.6, 'lantern height'); }
  }
}
assert.ok(N.lanes >= 30 && N.gravel >= 100 && N.walls >= 150 && N.gates >= 15 && N.lanterns >= 60, `jeonju ${JSON.stringify(N)}`);
// 2. 런타임
const cc = new ChunkCollider();
for (const c of built) cc.setChunk(`${c.tx},${c.tz}`, c.coll);
function* ways(x, z) { const c = byKey.get(`${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`); if (c) yield* c.roadSegs; }
const streamerOf = () => ({ root: { children: [] }, mats: { shop: new THREE.MeshBasicMaterial(), road: new THREE.MeshBasicMaterial() }, committedCount: 1, hasTerrainAt: () => true, roadWaysAround: ways, korea: { buildChunk: async () => ({ signs: [] }) } });
const scene = new THREE.Scene(), srcMat = new THREE.ShaderMaterial({ uniforms: { uGlow: { value: 0 } } }), srcMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), srcMat);
srcMesh.name = 'streetlight-pools'; scene.add(srcMesh);
const layer = HL.create({ scene, streamer: streamerOf(), coll: cc, isLowSpec: () => false, heightAt: () => 0, manifest: { origin: O, chunks: {} }, hanokHeroes: hero });
const p0 = { x: qx, y: 0, z: qz };
for (let f = 0; f < 4000 && (f < 10 || layer.busy || (!layer.items.length && f < 600)); f++) { layer.update(1 / 60, p0); await new Promise(r => setImmediate(r)); }
const lit = layer.items.filter(it => it.lh).length;
assert.ok(layer.mesh.count === layer.items.length && layer.items.length > 500 && lit >= 40, `runtime boxes ${layer.mesh.count} items ${layer.items.length} lanterns ${lit}`);
assert.ok(!layer.heads.visible, 'lanterns dark by day');
srcMat.uniforms.uGlow.value = 1; layer.update(1 / 60, p0);
assert.ok(layer.heads.visible && layer.heads.count === Math.min(lit, 1200) && layer.heads.material.emissiveIntensity > 1, 'lanterns glow at night');
assert.ok(layer.pools && layer.pools.material === srcMat && layer.pools.visible && layer.pools.count > 0.5 * lit, `light pools ${layer.pools?.count}`);
assert.ok(layer.heads.material instanceof THREE.MeshLambertMaterial && !layer.heads.material.onBeforeCompile.toString().includes('replace'), 'plain Lambert emissive, no shader edit');
const rt = { boxes: layer.mesh.count, lanterns: lit, pools: layer.pools.count };
layer.dispose();
assert.deepEqual(scene.children, [srcMesh], 'dispose');
console.log('[PASS] regional-hanok-lanes-jeonju', JSON.stringify(N), '| runtime', JSON.stringify(rt));
process.exit(0);
