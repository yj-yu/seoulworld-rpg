// 배포본 랜드마크 충돌 외곽 나누기(collF)와 하회 지형 맞춤(gpu-a shots-1213-m 1b: 브라우저에서 하회 1,2,4,5 항목에 coll 없이 collF: 1, 맞춤 안 됨)
//   scripts/pack-chunks-v2.mjs가 dist/data/landmarks-meta.json의 coll(JSON 1500자+)을 data/lm-coll/<id>.json으로 빼고 collF = 1을 단다.
//   이를 받던 src/landmarks/index.js 코드가 7d8762e2d에서 빠져 coll이 끝내 없었음
//  0. 이 테스트의 나누기 규칙이 스크립트와 같음(소스 문자열), 나눈 메타를 fetch가 내줌(lm-coll 응답은 붙잡아 둠)
//  1. 처음: 나눈 항목(하회 1,2,4,5 포함)은 coll 없음 + collF 1, 충돌 상자 0개(기본 28 m 상자 안 만듦). 안 나눈 하회 3,6은 coll 그대로
//  2. 하회 길 높이 컷 자리(36.5391, 128.518)에서 ensureNear + update: lm-coll 받기 요청, 응답 전에는 near 적재돼도 e.fit 없음 + fitErr 'coll loading', 꼭짓점 그대로
//  3. 응답을 풀면: 받은 coll = 원래 coll, 충돌 상자 수 = coll 수(충돌체에 더함), 여섯 항목 모두 e.fit + fitRuns ≥ 1, 150 m 안 땅 위 12 m+ 표본이 처음의 5 % 밑
//  4. 받기 실패(404)면 collF 1로 돌아가 10초 뒤 다시 받음(그동안 다시 요청 없음)
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import * as THREE from 'three';

const PUB = path.resolve('public') + '/';
const keep = { document: globalThis.document, fetch: globalThis.fetch, Request: globalThis.Request, ProgressEvent: globalThis.ProgressEvent, self: globalThis.self };
// 0
const packSrc = fs.readFileSync('scripts/pack-chunks-v2.mjs', 'utf8');
assert.ok(packSrc.includes("if (!e.coll || JSON.stringify(e.coll).length < 1500) continue;") && packSrc.includes("delete e.coll; e.collF = 1;") && packSrc.includes("path.join(DIST, 'data', 'lm-coll')"), 'split rule matches scripts/pack-chunks-v2.mjs');
const meta = JSON.parse(fs.readFileSync('public/data/landmarks-meta.json', 'utf8')), split = new Map();
for (const e of meta.meta) { if (!e.coll || JSON.stringify(e.coll).length < 1500) continue; split.set(e.id, JSON.stringify(e.coll)); delete e.coll; e.collF = 1; }
const META = JSON.stringify(meta), asked = [];
let hold = true, fail404 = new Set();
const waiters = [];
const gate = () => hold ? new Promise(r => waiters.push(r)) : Promise.resolve();
globalThis.document = { baseURI: pathToFileURL(PUB).href, createElement: () => ({ getContext: () => ({ fillRect() {}, createLinearGradient: () => ({ addColorStop() {} }), drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }) }), width: 0, height: 0, style: {} }), createElementNS: () => { const L = {}; return { style: {}, width: 1, height: 1, addEventListener(k, f) { (L[k] ||= []).push(f); }, removeEventListener() {}, set src(v) { setTimeout(() => (L.load || []).forEach(f => f.call(this, {})), 0); } }; } };
globalThis.self ||= globalThis;
globalThis.ProgressEvent = class { constructor(t, o) { Object.assign(this, o); } };
globalThis.Request = class { constructor(u) { this.url = String(u); } };
globalThis.fetch = async u => {
  let s = String(u?.url || u);
  if (/(^|\/)data\/landmarks-meta\.json$/.test(s)) return new Response(META);
  const m = /(?:^|\/)data\/lm-coll\/([\w-]+)\.json$/.exec(s);
  if (m) { asked.push(m[1]); await gate(); return fail404.has(m[1]) || !split.has(m[1]) ? new Response(null, { status: 404 }) : new Response(split.get(m[1])); }
  s = s.startsWith('file:') ? fileURLToPath(s) : path.join(PUB, s);
  return fs.existsSync(s) ? new Response(fs.readFileSync(s)) : new Response(null, { status: 404 });
};
let lm;
try {
  const { loadSeoulBootData } = await import('../src/seoul-boot.js');
  await loadSeoulBootData({});
  const { createKoreaStreamer } = await import('../src/korea-stream.js');
  const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
  const kr = createKoreaStreamer({ scene: null, manifest, assetUrl: p => p, seoulOv: null, seoulTilesByNum: new Map() });
  await kr.readyP;
  const H = (x, z) => kr.macroHeightAt(x, z);
  const extra = [], coll = { addExtra(list) { extra.push(...list); } };
  const { createLandmarkManager } = await import('../src/landmarks/index.js');
  lm = createLandmarkManager({ scene: { add() {}, remove() {} }, heightAt: H, hasTerrainAt: () => false, coll });
  const ids = [1, 2, 3, 4, 5, 6].map(k => 'palace-kr-hanok-hahoe-' + k), E = ids.map(id => lm.get(id));
  // 1
  const S = E.filter(e => split.has(e.id));
  assert.deepEqual(S.map(e => e.id.slice(-1)), ['1', '2', '4', '5'], 'runtime-converted entries as gpu-a saw them (hahoe-1, 2, 4, 5)');
  assert.ok(S.every(e => !e.coll && e.collF === 1 && e.footprints.length === 0), 'split entries start without coll and without a fallback box');
  assert.ok(E.filter(e => !split.has(e.id)).every(e => e.coll?.length > 1 && e.footprints.length === e.coll.length), 'inline coll entries keep their footprints');
  const extra0 = extra.length;
  // 2
  const O = manifest.origin, c = { x: (128.518 - O.lon) * O.kx, z: -(36.5391 - O.lat) * O.kz }, pos = { x: c.x, y: 0, z: c.z };
  const V = new THREE.Vector3();
  const floating = () => { let n = 0, tot = 0; for (const e of E) { e.nearGroup.updateMatrixWorld(true); e.nearGroup.traverse(o => { if (!o.isMesh) return; const pa = o.geometry.attributes.position; for (let i = 0; i < pa.count; i += 7) { V.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); if (Math.hypot(V.x - c.x, V.z - c.z) > 150) continue; tot++; if (V.y - H(V.x, V.z) > 12) n++; } }); } return [n, tot]; };
  const run = async n => { for (let f = 0; f < n; f++) { lm.update(pos, null, f / 60); if (f % 20 === 0) await new Promise(r => setTimeout(r, 2)); } };
  await lm.ensureNear(pos);
  await run(200);
  assert.ok(S.every(e => asked.includes(e.id) && e.collF === 2), 'lm-coll requested once near: ' + asked.join());
  assert.equal(asked.filter(a => a === S[0].id).length, 1, 'one request while pending');
  assert.ok(S.every(e => e.nearLoaded && !e.fit && /coll loading/.test(e.fitErr || '')), 'fit waits for the outline: ' + S.map(e => `${!!e.fit}:${e.fitErr}`).join(' | '));
  const [b0, tot] = floating();
  assert.ok(b0 > 300, `unfitted while waiting: ${b0}/${tot}`);
  // 3
  hold = false; waiters.splice(0).forEach(r => r());
  await run(300);
  for (const e of S) {
    assert.equal(JSON.stringify(e.coll), split.get(e.id), e.id + ' outline restored');
    assert.ok(e.collF === 3 && e.footprints.length === e.coll.length, e.id + ' footprints built');
  }
  assert.equal(extra.length - extra0, S.reduce((s, e) => s + e.coll.length, 0), 'outline footprints added to the collider');
  assert.ok(E.every(e => e.fit && !e.fitErr && e.fitRuns >= 1), 'all six fitted: ' + E.map(e => `${!!e.fit}:${e.fitRuns}:${e.fitErr}`).join(' | '));
  const [a1] = floating();
  assert.ok(a1 < b0 * 0.05, `float after the outline arrived ${a1} (before ${b0})`);
  // 4
  const far = lm.entries.find(e => e.collF === 1 && !/hahoe/.test(e.id));
  assert.ok(far, 'another split landmark still unloaded');
  fail404.add(far.id); hold = false;
  // GLB 해독에 걸리는 실제 시간이 10초를 넘기도 한다. 충돌 외곽만 받는 거리에서
  // 같은 60프레임을 가상 시계로 진행하고 10초 직전과 정확히 10초에 재요청도 검증한다.
  const fpos = { x: far.x, y: 0, z: far.z - far.nearRadius - 1400 }, n0 = asked.length;
  const requests = () => asked.slice(n0).filter(a => a === far.id).length;
  const start = performance.now();
  let elapsed = 0;
  const clock = mock.method(performance, 'now', () => start + elapsed);
  const frame = async ms => {
    elapsed = ms;
    lm.update(fpos, null, ms / 1000);
    await new Promise(r => setImmediate(r));
  };
  try {
    for (let f = 0; f < 60; f++) await frame(f * 1000 / 60);
    assert.ok(far.collF === 1 && far.collRetry > performance.now() && /404/.test(far.collErr || ''), `404 backs off: ${far.collF} ${far.collErr}`);
    await frame(9999);
    assert.equal(requests(), 1, 'no refetch before the 10 s backoff');
    await frame(10000);
    assert.equal(requests(), 2, 'retry at 10 s');
  } finally { clock.mock.restore(); }
  console.log(`[PASS] regional-landmark-coll-split ${split.size} split outlines; Hahoe ${S.map(e => e.id.slice(-1) + ':' + e.coll.length).join(' ')} fetched near 36.5391,128.518, fit waited then ran; samples > 12 m over the ground ${b0}/${tot} -> ${a1}; 404 backs off`);
} finally {
  lm?.dispose();
  for (const [k, v] of Object.entries(keep)) if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
}
