// [BLDG-D] gpu-a shots-1213-t: block-yards(public/props/block-yards.js)를 대구 범어동,광주 상무로
//   대구 2(35.8595,128.6245 / 35.8575,128.6235), 광주 2(35.1505,126.8560 / 35.1520,126.8520): 마당 칸 선,나무,가로등. 상무는 apt-lots 원 안이라 전엔 원 전체가 빠졌음:
//   이제 apt-lots가 실제로 놓는 소품,칸 3 m만 빼므로 상무 상업 블록 마당이 잡히고, 상무 아파트 청크(−24,535)에선 마당 칸이 apt-lots 소품,칸과 안 겹침
//   school-yards 운동장 판,트랙 위엔 아무것도 안 놓음. 대구 5(35.8585,128.6265): 숲,잔디 덮개 도심 녹지에 곧은 길,의자,공원 가로등(4. 녹지). 부품은 녹지 칸 위,길,건물 밖. 숲 나무 줄기(가짜 10 m 격자)를 피함
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { ChunkCollider } from '../src/streamer.js';
import { ROOF_PALETTE, CHUNK_SIZE } from '../src/chunk-format.js';
import { createKoreaStreamer } from '../src/korea-stream.js';
import { decodeTerrainTile } from '../src/chunk-decode.js';
const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
const O = manifest.origin, toXZ = (lat, lon) => [(lon - O.lon) * O.kx, -(lat - O.lat) * O.kz];
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const SPOTS = [['daegu-2a', 35.8595, 128.6245], ['daegu-2b', 35.8575, 128.6235], ['daegu-5', 35.8585, 128.6265], ['gwangju-2a', 35.1505, 126.8560], ['gwangju-2b', 35.1520, 126.8520], ['sangmu-apt', O.lat - (535 * 500 + 250) / O.kz, O.lon + (-24 * 500 + 250) / O.kx]].map(([id, la, lo]) => { const [x, z] = toXZ(la, lo); return [id, x, z, Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)]; });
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




// 지형 덮개(런타임 buildTerrain, 오프라인 자료): 1 km 타일을 미리 지어 동기 조회
const ROOT = process.cwd(), f1 = globalThis.fetch;
globalThis.fetch = async url => { const s = String(url); if (!/^https?:/.test(s)) { const fp = path.join(ROOT, 'public', s.replace(/^\.?\//, '')); if (fs.existsSync(fp)) { const b = fs.readFileSync(fp); return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } } return new Response(null, { status: 404 }); };
const krT = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() }); await krT.readyP;
const TT = new Map();
for (const [, , , TX, TZ] of SPOTS) for (let a = Math.floor((TX * 500 - 60) / 1000); a <= Math.floor((TX * 500 + 560) / 1000); a++) for (let b = Math.floor((TZ * 500 - 60) / 1000); b <= Math.floor((TZ * 500 + 560) / 1000); b++) if (!TT.has(a + ',' + b)) TT.set(a + ',' + b, decodeTerrainTile(await krT.buildTerrain(a, b, undefined, false), 1));
globalThis.fetch = f1;
const cover = (x, z) => { const t = TT.get(Math.floor(x / 1000) + ',' + Math.floor(z / 1000)); return t ? t.cover[Math.round((z - t.z0) / t.cell) * t.n + Math.round((x - t.x0) / t.cell)] : 0; };
const BY = (await import('../public/props/block-yards.js')).make(L);
const EX = [...BY.exOf(['public/props-ext/ktx-stations.json', 'public/data/lot-gates.json', 'public/props/rest-areas.json'].map(f => JSON.parse(fs.readFileSync(f, 'utf8'))))];
const MK = (await import('../public/props/apt-lots.js')).make(L).circlesOf({ manifest });


const SPDATA = (await import('../public/props/small-parks-data.js')).SMALL_PARKS, PARKS = BY.parksOf(SPDATA);
const res = {};
const ALM = (await import('../public/props/apt-lots.js')).make(L), SYM = (await import('../public/props/school-yards.js')).make(L);
for (const [id, x, z, TX, TZ] of SPOTS) {
  const nb = []; for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) nb.push(built.get((TX + dx) + ',' + (TZ + dz)));
  const c = built.get(TX + ',' + TZ), blds = nb.flatMap(n => n.coll.filter(b => !b.bx && !b.tank && !b.ledge).flatMap(b => cc.quads(b))), roads = nb.flatMap(n => n.roads);
  const rd = sp.run(sp.roadIndex(roads, 9, undefined, 0.3)), bAt = sp.gridIndex(blds, b => [b.x0 - 0.4, b.z0 - 0.4, b.x1 + 0.4, b.z1 + 0.4]);
  const inB = (px, pz) => bAt(px, pz).some(o => sp.isBldg(o) && sp.pip(px, pz, o.pts));
  const ctx = { tx: TX, tz: TZ, coll: c.coll, bAt, rd, H: () => 0, cover, ex: EX, roads, parks: PARKS, mk: MK };
  const items = BY.place(ctx), R = { ...BY.placeSteps.last };
  assert.equal(JSON.stringify(BY.place(ctx)), JSON.stringify(items), `${id}: deterministic`);
  const near = a => Math.min(...a.map(y => Math.hypot(y.x - x, y.z - z)));
  const r = res[id] = { yards: R.yards.length, nearestYard: +near(R.yards).toFixed(0), stalls: R.stalls.length, greens: R.greens.length, nearestGreen: +near(R.greens).toFixed(0), pathM: R.pathM, gBenches: R.gBenches, gLamps: R.gLamps };
  // 1. 마당
  if (id.startsWith('daegu-2') || id.startsWith('gwangju-2')) {
    const around = R.stalls.filter(s => Math.hypot(s.x - x, s.z - z) < 150).length;
    assert.ok(r.nearestYard < 100 && around >= 40, `${id}: yard at the shot ${JSON.stringify(r)} (${around} stalls in 150 m)`);
    r.stallsIn150m = around;
  }
  if (id.startsWith('gwangju-2')) assert.ok(MK.some(m => Math.hypot(m.x - x, m.z - z) < m.r), `${id}: inside the apt-lots Sangmu circle`);
  // 2. apt-lots 소품,칸과 안 겹침(상무 아파트 청크)
  const al = ALM.place({ tx: TX, tz: TZ, coll: c.coll, bAt, rd, H: () => 0, roads, mk: MK }), alSt = ALM.placeSteps.last.stalls;
  if (id === 'sangmu-apt') assert.ok(al.length > 100 && alSt.length > 50, `apt-lots places here (${al.length}, ${alSt.length})`);
  for (const s of R.stalls) {
    assert.ok(!al.some(a => Math.abs(a.x - s.x) < Math.max(a.s[0], a.s[2]) / 2 + 2.5 && Math.abs(a.z - s.z) < Math.max(a.s[0], a.s[2]) / 2 + 2.5), `${id}: yard stall clear of apt-lots props`);
    assert.ok(!alSt.some(a => Math.hypot(a.x - s.x, a.z - s.z) < 2.5), `${id}: yard stall not on an apt-lots stall`);
  }
  r.aptLots = al.length;
  const sy = SYM.place({ coll: c.coll, bAt, rd, H: () => 0 });
  assert.ok(!items.some(it => sy.some(q => Math.abs(q.x - it.x) < Math.max(q.s[0], q.s[2]) / 2 + 1 && Math.abs(q.z - it.z) < Math.max(q.s[0], q.s[2]) / 2 + 1)), `${id}: nothing on a school yard`);
  r.schoolProps = sy.length;
  // 3. 녹지 부품
  const paths = items.filter(it => it.s[0] === 2.2 && it.s[1] === 0.1), poles = items.filter(it => it.s[0] === 0.12 && it.s[1] === 6);
  for (const it of paths) {
    const yaw = it.yaw, ax = Math.sin(yaw), az = Math.cos(yaw);
    for (const t of [-it.s[2] / 2, 0, it.s[2] / 2]) { const px = it.x + ax * t, pz = it.z + az * t; assert.ok(!inB(px, pz) && !rd(px, pz, 1.0, 9, 0, 1), `${id}: path off roads and buildings`); }
    assert.ok([1, 2].includes(cover(it.x, it.z)), `${id}: path on green cover`);
  }
  for (const it of poles) assert.ok(!inB(it.x, it.z) && !rd(it.x, it.z, 0.3, 9, 0, 1) && [1, 2].includes(cover(it.x, it.z)), `${id}: park lamp on the green`);
  if (id === 'daegu-5') {
    assert.ok(r.nearestGreen < 40, `daegu 5: green found at the shot ${JSON.stringify(r)}`);
    const g = R.greens.reduce((p, q) => Math.hypot(q.x - x, q.z - z) < Math.hypot(p.x - x, p.z - z) ? q : p);
    const nearPaths = paths.filter(it => Math.hypot(it.x - g.x, it.z - g.z) < 90), nearLamps = poles.filter(it => Math.hypot(it.x - g.x, it.z - g.z) < 90);
    assert.ok(nearPaths.reduce((a, it) => a + it.s[2], 0) >= 60 && nearLamps.length >= 2, `daegu 5: paths and lamps in the green (${nearPaths.length}, ${nearLamps.length})`);
    // 숲 나무 줄기(가짜: 녹지 칸 10 m 격자 ± 4.5 m 흔들림, 워커 숲과 같은 식)를 주면 의자,가로등은 1.2 m 밖, 길 점이 녹지 평균보다 줄기에 덜 닿음
    const trunks = [];
    for (let i = Math.floor((g.x - 150) / 10); i <= Math.floor((g.x + 150) / 10); i++) for (let j = Math.floor((g.z - 150) / 10); j <= Math.floor((g.z + 150) / 10); j++) {
      const tx2 = i * 10 + (sp.hash(i, j) - 0.5) * 9, tz2 = j * 10 + (sp.hash(j + 5, i) - 0.5) * 9;
      if ([1, 2].includes(cover(tx2, tz2)) && !inB(tx2, tz2) && sp.hash(i + 3, j - 2) < 0.6) trunks.push(tx2, tz2);
    }
    const it2 = BY.place({ ...ctx, trunks }), R2 = { ...BY.placeSteps.last };
    const tn = (px, pz, d) => { for (let k = 0; k < trunks.length; k += 2) if (Math.hypot(trunks[k] - px, trunks[k + 1] - pz) < d) return true; return false; };
    const benches = it2.filter(it => it.s[1] === 0.06 && it.s[2] === 1.6), poles2 = it2.filter(it => it.s[0] === 0.12 && it.s[1] === 6);
    for (const it of [...poles2]) assert.ok(!tn(it.x, it.z, 1.2), 'park lamp clear of trunks');
    const gb = benches.filter(it => [1, 2].includes(cover(it.x, it.z)));
    for (const it of gb) assert.ok(!tn(it.x, it.z, 0.9), 'park bench clear of trunks');
    let ph = 0, pn = 0, gh2 = 0, gn = 0;
    for (const it of it2.filter(it => it.s[0] === 2.2 && it.s[1] === 0.1)) for (let t = -it.s[2] / 2; t <= it.s[2] / 2; t += 1) { pn++; if (tn(it.x + Math.sin(it.yaw) * t, it.z + Math.cos(it.yaw) * t, 1.6)) ph++; }
    for (let a = -80; a <= 80; a += 2) for (let b = -80; b <= 80; b += 2) { const px = g.x + a, pz = g.z + b; if ([1, 2].includes(cover(px, pz)) && !inB(px, pz)) { gn++; if (tn(px, pz, 1.6)) gh2++; } }
    assert.ok(pn > 50 && ph / pn <= gh2 / gn, `paths dodge trunks (${ph}/${pn} vs ${gh2}/${gn} green points)`);
    r.trunks = { n: trunks.length / 2, pathHit: +(ph / pn).toFixed(3), greenHit: +(gh2 / gn).toFixed(3), lamps: R2.gLamps, benches: R2.gBenches };
  }
}
console.log('[PASS] regional-block-yards-greens', JSON.stringify(res));
process.exit(0);
