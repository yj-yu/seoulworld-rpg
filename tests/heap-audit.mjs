// [HEAP-AUDIT] 청크 LRU 해제 누수 회귀: 노드에서 실제 streamer(createChunkStreamer)와 실제 청크 워커(chunk-worker.js, 같은 스레드 모의 Worker)를 돌려
// 두 지점(신림, 창동)을 오가며 청크를 반복 로드, 언로드한 뒤, 사이클 동안 만들어진 BufferGeometry, Texture, InstancedMesh 가운데 dispose되지 않고 남은 것이 0인지 확인한다.
// 공유 자원(재질 텍스처, 가로수 GLB 지오메트리, 셸 풀 페이지, 가로수 전역 풀)은 워밍업 뒤 전부 언로드한 시점의 기준선에 들어가고, 사이클 뒤 다시 전부 언로드했을 때 L0에 없는 자원 = 누수.
// 기본은 ?pool=0(청크별 메시) 경로와 셸 풀(기본) 경로를 모두 돈다. HEAP_AUDIT_LOADS로 목표 로드 수 조절(기본 2000).
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as THREE from 'three';
import v8 from 'node:v8';
import { runInNewContext } from 'node:vm';
v8.setFlagsFromString('--expose_gc'); const gc = runInNewContext('gc');
import { registerHooks } from 'node:module';
registerHooks({ load: (u, c, n) => (u.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : n(u, c)) }); // 지연 청크의 CSS import

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const TARGET = +(process.env.HEAP_AUDIT_LOADS || 2000);

// ---- 브라우저 모의: canvas, Image, fetch, Worker ----
const ctx2d = new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'getImageData' || k === 'createImageData') return (x, y, w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) });
    if (k === 'measureText') return () => ({ width: 8, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
    if (/^create(Linear|Radial|Conic)Gradient$|^createPattern$/.test(k)) return () => ({ addColorStop() {} });
    return () => {};
  },
  set(t, k, v) { t[k] = v; return true; },
});
const mkCanvas = () => ({ width: 1, height: 1, style: {}, getContext: () => ctx2d, toDataURL: () => '', addEventListener() {}, appendChild() {} });
// baseURI: 번들 밖 모듈(public/structs 등) URL을 만들 기준 (브라우저에서는 페이지 주소)
globalThis.document ||= { createElement: () => mkCanvas(), body: { appendChild() {} }, baseURI: new URL('../public/', import.meta.url).href };
globalThis.Image ||= class { set src(_) { setTimeout(() => this.onerror?.(new Error('no image in node')), 0); } };
if (!globalThis.localStorage?.getItem) Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} }, configurable: true });
globalThis.location ||= { search: '' };

const fileFor = u => path.join(PUB, String(u).split('?')[0].replace(/^\.?\/+/, ''));
globalThis.fetch = async (u, opt) => {
  if (opt?.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  const f = fileFor(u), ok = existsSync(f);
  const buf = () => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  return { ok, status: ok ? 200 : 404, json: async () => JSON.parse(readFileSync(f, 'utf8')), arrayBuffer: async () => buf(), text: async () => readFileSync(f, 'utf8') };
};

// 실제 청크 워커를 같은 스레드에서: 모듈 싱글턴 self.onmessage는 동기 처리 → 호출 중인 모의 Worker로 응답을 돌려준다.
let replyTo = null;
const buildCache = new Map();
// init에 입체 도로 구조물 모듈(m.sm)이 있으면 워커가 import 뒤 비동기로 ready를 보낸다: init을 보낸 순서대로 돌려준다
const initWait = [];
globalThis.self = { location: { href: 'file:///src/chunk-worker.js' }, postMessage: m => (replyTo || (m.type === 'ready' ? initWait.shift() : null))?._emit(m) };
globalThis.postMessage = m => globalThis.self.postMessage(m);
await import('../src/chunk-worker.js');
const workerOnMessage = globalThis.self.onmessage;
globalThis.Worker = class {
  constructor() { this.ls = new Set(); }
  addEventListener(t, f) { if (t === 'message') this.ls.add(f); }
  removeEventListener(t, f) { this.ls.delete(f); }
  _emit(m) { setImmediate(() => { for (const f of [...this.ls]) f({ data: m }); }); }
  postMessage(m) {
    setImmediate(() => {
      // 같은 (청크, LOD) 빌드는 첫 실제 워커 출력을 구조 복제로 재생(새 ArrayBuffer, 전송과 같은 소유권). 실제 빌드 2,000회는 수 분이라 회귀 테스트로 과함
      const ck = m.type === 'build' && `${m.key}|${m.lod}`, hit = ck && buildCache.get(ck);
      if (hit) return this._emit({ ...structuredClone(hit), id: m.id });
      replyTo = ck ? { _emit: r => { if (r.type === 'built') buildCache.set(ck, structuredClone(r)); this._emit(r); } } : this;
      if (m.type === 'init' && m.sm) initWait.push(this);
      try { workerOnMessage({ data: m }); } finally { replyTo = null; }
    });
  }
  terminate() {}
};

// ---- GPU 자원 추적: uuid 대입(생성자) 시점에 등록, dispose 이벤트로 해제 ----
const live = new Map(); // obj → { kind, run }
const tag = { run: 0 };
for (const [kind, C] of [['geometry', THREE.BufferGeometry], ['texture', THREE.Texture], ['instanced', THREE.InstancedMesh]]) {
  Object.defineProperty(C.prototype, 'uuid', {
    configurable: true,
    get() { return undefined; },
    set(v) {
      Object.defineProperty(this, 'uuid', { value: v, writable: true, enumerable: true, configurable: true });
      if (kind === 'instanced' || !this.isObject3D) {
        live.set(this, { kind, ...tag });
        this.addEventListener('dispose', () => live.delete(this));
      }
    },
  });
}

{ // 추적기 자체 점검: 생성은 잡히고 dispose는 빠진다(InstancedMesh 포함)
  const g = new THREE.BoxGeometry(), t = new THREE.DataTexture(new Uint8Array(4), 1, 1), im = new THREE.InstancedMesh(g, null, 1);
  assert.ok(live.has(g) && live.has(t) && live.has(im) && live.get(im).kind === 'instanced', 'tracker create');
  g.dispose(); t.dispose(); im.dispose();
  assert.ok(!live.has(g) && !live.has(t) && !live.has(im), 'tracker dispose');
}

// ---- streamer 부팅(main.js 순서) ----
const S = await import('../src/streamer.js');
const getJ = async (u, m = 'json') => (await fetch(u))[m]();
const manifest = await getJ('chunks/manifest.json');
S.setStreamerShaders(await getJ('data/streamer-shaders.json'));
const overviewBuf = await getJ(manifest.terrain.overview, 'arrayBuffer');
S.initTerrainOverview(manifest.grid, overviewBuf);
const D = await import('../src/districts.js'), HR = await import('../src/hanriver.js'), O = D.SEOUL_ORIGIN;
{ const j = await getJ(D.WORLD_STATIC_URL); D.setSeoulDistricts(j.districts); D.setLandmarkDemY(j.landmarkDemY); D.setSeoulHeroLandmarks(j.heroLandmarks); HR.setHanBridgeNames?.(j.hanBridgeNames); }
HR.setHanRiverData(await getJ(HR.HAN_RIVER_URL));
const xz = (lat, lon) => ({ x: (lon - O.lon) * O.kx, z: (O.lat - lat) * O.kz });
const SPOTS = [xz(37.4842, 126.9297), xz(37.6505, 127.0440)]; // 신림, 창동 (≈ 22km 간격 > evictR)

const kindCount = pred => { const c = { geometry: 0, texture: 0, instanced: 0 }; for (const [, v] of live) if (pred(v)) c[v.kind]++; return c; };
const tick = () => new Promise(r => setImmediate(r));
const heapMB = () => { gc(); return process.memoryUsage().heapUsed / 1048576; };
// 렌더 흉내: 셸 풀은 three가 GL 버퍼를 만든 직후(onUploadCallback) 용량을 잡고 렌더 직전(onBeforeRender) 대기 업로드를 비운다 → 가짜 GL로 같은 순서를 밟는다
const fakeGL = { COPY_WRITE_BUFFER: 36663, getParameter: () => ({}), bufferData() {}, bindBuffer() {}, bufferSubData() {} }, fakeR = { getContext: () => fakeGL };
const uploaded = new WeakSet();
function fakeRender(scene, root, cam) {
  scene.onBeforeRender(fakeR, scene, cam);
  root.traverse(o => {
    if (!o.isBatchedMesh) return;
    for (const at of [...Object.values(o.geometry.attributes), o.geometry.index]) if (at && !uploaded.has(at)) { uploaded.add(at); at.onUploadCallback?.(); }
    o.onBeforeRender(fakeR, scene, cam);
  });
}

async function run(label, search) {
  globalThis.location.search = search;
  tag.run++;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 16 / 9, 1, 30000);
  const st = S.createChunkStreamer(scene, manifest, overviewBuf, null, null);
  let loads = 0, cycles = 0;
  const settle = async p => {
    // 작업 큐가 빌 때까지 프레임(update, 커밋, 디스포즈, 렌더)을 돈다
    for (let i = 0, calm = 0; i < 4000; i++) {
      cam.position.set(p.x, S.heightAt(p.x, p.z) + 60, p.z); cam.lookAt(p.x + 300, S.heightAt(p.x, p.z), p.z + 300); cam.updateMatrixWorld();
      st.update({ x: p.x, y: cam.position.y, z: p.z }, null, true, cam);
      st.flushCommits(0); st.drainDisposals(); fakeRender(scene, st.root, cam);
      await tick();
      const s = st.stats(), z = s.zeroHitch || {};
      calm = i > 8 && !s.queued && !s.inFlight && !s.commitQueueLen && !z.signQueue && !z.pendingDisposals && !z.signFetching ? calm + 1 : 0;
      if (calm > 3) return;
    }
    throw new Error('settle 시간 초과');
  };
  const visit = async p => {
    const c0 = st.committedCount;
    await st.ensureInitial(p.x, p.z);
    await settle(p);
    loads += st.committedCount - c0;
    if (process.env.HEAP_AUDIT_DEBUG) console.log('visit', p.x | 0, 'heapMB', heapMB() | 0, 'live', live.size, 'commits', st.committedCount - c0);
  };
  const pools = () => st.root.children.filter(o => o.isBatchedMesh || o.isInstancedMesh);
  // 워밍업: 두 지점을 오간 뒤 전부 언로드 → 이때 살아 있는 자원(공유 재질 텍스처, GLB 수목, 셸 풀 페이지, 가로수 전역 풀) = 기준선 L0
  // 서울 격자 구석도 전국 지도 청크가 생기므로 서쪽 지도 범위 밖으로 이동한다.
  // 첫 측정 전에 전국 스트리머 초기화를 끝내 지연 로딩을 누수로 세지 않는다.
  const FAR = { x: manifest.grid.x0 - 500000, z: manifest.grid.z0 };
  const kr = await st.enableKorea();
  assert.ok(!kr.inKoreaTile(Math.floor(FAR.x / 1000), Math.floor(FAR.z / 1000)));
  await visit(SPOTS[0]); await visit(SPOTS[1]); await visit(SPOTS[0]); await visit(SPOTS[1]); await settle(FAR);
  const L0 = new Set(live.keys()), pages0 = pools().length, heap0 = heapMB(), t0 = Date.now();
  loads = 0;
  while (loads < TARGET || cycles < 4) { await visit(SPOTS[cycles & 1]); cycles++; }
  await settle(FAR);
  const heap1 = heapMB();
  // 사이클 뒤 전부 언로드했을 때 기준선에 없던 자원 = 누수
  const leftover = [...live].filter(([o, v]) => v.run === tag.run && !L0.has(o)), byCtor = {};
  for (const [o, v] of leftover) { const k = `${v.kind}:${o.constructor?.name}${o.name ? ':' + o.name : ''}`; byCtor[k] = (byCtor[k] || 0) + 1; }
  const s = st.stats(), pl = pools(), drawn = pl.reduce((n, o) => n + (o.isBatchedMesh ? o._multiDrawCount : o.count), 0);
  console.log(`[HEAP-AUDIT] ${label}: 커밋 ${loads}회(${cycles} 사이클, ${((Date.now() - t0) / 1000).toFixed(1)}s), 기준선 밖 잔존 ${leftover.length} ${JSON.stringify(byCtor)}, ` +
    `언로드 후 청크 ${s.totalLoaded}, 지형 ${s.terrainLoaded}, 풀 메시 ${pages0}→${pl.length}(남은 드로우 ${drawn}), 힙 ${heap0.toFixed(1)}→${heap1.toFixed(1)}MB, 실행 전체 잔존 ${JSON.stringify(kindCount(v => v.run === tag.run))}`);
  assert.ok(loads >= TARGET, 'loads');
  assert.equal(s.totalLoaded, 0, `${label}: 언로드 후 청크가 남음`);
  assert.equal(leftover.length, 0, `${label}: 언로드 뒤 기준선 밖 GPU 자원 미해제 ${JSON.stringify(byCtor)}`);
  assert.equal(pl.length, pages0, `${label}: 풀 페이지/메시가 사이클마다 늘어남(재사용 실패)`);
  assert.equal(drawn, 0, `${label}: 언로드 후에도 풀에 그릴 범위가 남음`);
  assert.ok(heap1 - heap0 < 24, `${label}: JS 힙이 ${(heap1 - heap0).toFixed(1)}MB 증가`);
}

await run('?pool=0 청크별 메시', '?pool=0');
await run('기본(셸 풀 + 가로수 전역 풀)', '');
console.log(`[PASS] HEAP-AUDIT: 청크 ${TARGET}회+ 로드, 언로드 × 2경로 후 geometry, texture, InstancedMesh 잔존 0, 풀 재사용, 힙 평탄`);
process.exit(0);
