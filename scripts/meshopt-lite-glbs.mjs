#!/usr/bin/env node
/**
 * 빌드 뒤 dist/models 안에서 glb-lite(src/glb-lite.js)로만 읽는 GLB의 버퍼 뷰를 meshoptimizer로 부호화한다 (EXT_meshopt_compression).
 *   대상은 scripts/gzip-lite-glbs.mjs와 같다. 이 스크립트가 먼저 돌고 gzip-lite가 뒤에 gzip을 씌운다.
 *   정점 배치와 extras(pal, q)는 그대로 두고 바이트만 부호화하므로 glb-lite가 풀면 원본과 같은 바이트가 된다(파일마다 되풀어 비교).
 *   gzip 기준 전송량이 2.60 MB에서 약 2.0 MB로 준다(차량 GLB 두 개가 대부분). 원본(public/models)은 그대로.
 *   근거: meshoptimizer 버텍스, 인덱스 코덱(Kapoulkine), glTF EXT_meshopt_compression 확장.
 *   사용: vite build 뒤 node scripts/meshopt-lite-glbs.mjs [distDir]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';

const ROOT = path.resolve(import.meta.dirname, '..'), DIST = path.resolve(process.argv[2] || path.join(ROOT, 'dist'));
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
// 정점은 meshoptimizer 1.0의 버텍스 코덱 v1(레벨 3)로: v0보다 gzip 뒤 약 4% 작고 푸는 속도는 같거나 빠르다(meshoptimizer.org/v1).
//   이 파일들은 우리 디코더(public/lib/meshopt_decoder.js, 1.1, v0과 v1 모두 읽음)로만 푼다. 인덱스 코덱은 그대로
const EGB = (s, c, z, m) => m === 'ATTRIBUTES' ? MeshoptEncoder.encodeVertexBufferLevel(s, c, z, 3, 1) : MeshoptEncoder.encodeGltfBuffer(s, c, z, m);
const TS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, CS = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
function encode(raw) {
  const dv = new DataView(raw.buffer, raw.byteOffset), jLen = dv.getUint32(12, true);
  const J = JSON.parse(Buffer.from(raw.subarray(20, 20 + jLen)).toString());
  const bin = raw.subarray(28 + jLen, 28 + jLen + dv.getUint32(20 + jLen, true));
  const parts = [], fb = []; let off = 0, fo = 0;
  const idxViews = new Set(); for (const m of J.meshes || []) for (const p of m.primitives || []) if (p.indices != null && (p.mode ?? 4) === 4) idxViews.add(J.accessors[p.indices].bufferView);
  J.bufferViews.forEach((bv, i) => {
    const src = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    const accs = J.accessors.filter(a => a.bufferView === i);
    let stride = bv.byteStride, count, mode;
    if (idxViews.has(i)) { stride = CS[accs[0].componentType]; mode = 'TRIANGLES'; }
    else { if (!stride) { const a = accs[0]; stride = a.componentType === 5122 && a.type === 'VEC3' ? 8 : TS[a.type] * CS[a.componentType]; } mode = 'ATTRIBUTES'; }
    count = bv.byteLength / stride;
    const ok = accs.length && Number.isInteger(count) && (mode === 'TRIANGLES' ? count % 3 === 0 : stride % 4 === 0 && stride <= 256);
    if (!ok) { // keep raw
      const pad = (4 - src.length % 4) % 4; parts.push(src, Buffer.alloc(pad)); bv.byteOffset = off; off += src.length + pad; return; }
    const enc = EGB(src, count, stride, mode);
    const pad = (4 - enc.length % 4) % 4; parts.push(Buffer.from(enc), Buffer.alloc(pad));
    bv.extensions = { EXT_meshopt_compression: { buffer: 0, byteOffset: off, byteLength: enc.length, byteStride: stride, count, mode } };
    off += enc.length + pad; bv.byteOffset = fo; fo += bv.byteLength; fo += (4 - fo % 4) % 4; bv.buffer = 1;
  });
  // buffer 0 = compressed data in GLB, buffer 1 = fallback (no data, decoded size)
  J.buffers = [{ byteLength: off }, { byteLength: fo, extensions: { EXT_meshopt_compression: { fallback: true } } }];
  J.bufferViews.forEach(bv => { if (!bv.extensions) bv.buffer = 0; });
  J.extensionsUsed = [...new Set([...(J.extensionsUsed || []), 'EXT_meshopt_compression'])]; J.extensionsRequired = [...new Set([...(J.extensionsRequired || []), 'EXT_meshopt_compression'])];
  let js = Buffer.from(JSON.stringify(J)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const B = Buffer.concat(parts), h = Buffer.alloc(12); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + 8 + js.length + 8 + B.length, 8);
  const c = n => { const b = Buffer.alloc(8); b.writeUInt32LE(n.length, 0); return b; };
  const jh = c(js); jh.writeUInt32LE(0x4e4f534a, 4); const bh = c(B); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([h, jh, js, bh, B]);
}

// 되풀기: glb-lite unpack과 같은 방식으로 풀어 원래 bin의 각 버퍼 뷰 바이트와 비교
function same(raw, packed) {
  const parse = b => { const dv = new DataView(b.buffer, b.byteOffset), jl = dv.getUint32(12, true); return [JSON.parse(Buffer.from(b.subarray(20, 20 + jl)).toString()), b.subarray(28 + jl, 28 + jl + dv.getUint32(20 + jl, true))]; };
  const [J0, b0] = parse(raw), [J, b] = parse(packed), out = new Uint8Array(J.buffers[1].byteLength);
  return J.bufferViews.every((bv, i) => {
    const e = bv.extensions?.EXT_meshopt_compression, v0 = J0.bufferViews[i], want = b0.subarray(v0.byteOffset || 0, (v0.byteOffset || 0) + v0.byteLength);
    let got;
    if (e) { got = out.subarray(bv.byteOffset, bv.byteOffset + e.count * e.byteStride); MeshoptDecoder.decodeGltfBuffer(got, e.count, e.byteStride, b.subarray(e.byteOffset, e.byteOffset + e.byteLength), e.mode, e.filter); }
    else got = b.subarray(bv.byteOffset, bv.byteOffset + bv.byteLength);
    if (Buffer.compare(Buffer.from(got.buffer, got.byteOffset, got.byteLength), Buffer.from(want)) === 0) return true;
    if (e?.mode !== 'TRIANGLES') return false;
    // 인덱스 코덱은 삼각형 안의 꼭짓점 순서를 감기 방향 그대로 돌릴 수 있다: 같은 회전이면 같은 삼각형
    const A = e.byteStride === 2 ? Uint16Array : Uint32Array, g = new A(got.buffer, got.byteOffset, e.count), w = new A(want.buffer.slice(want.byteOffset, want.byteOffset + want.byteLength));
    for (let t = 0; t < e.count; t += 3) { let ok = false; for (let r = 0; r < 3 && !ok; r++) ok = g[t] === w[t + r] && g[t + 1] === w[t + (r + 1) % 3] && g[t + 2] === w[t + (r + 2) % 3]; if (!ok) return false; }
    return true;
  });
}

const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/rooftop-props-meta.json'), 'utf8'));
const archDir = path.join(DIST, 'models/arch');
const names = [...new Set([...meta.files, 'seoul-traffic', 'seoul-bus', 'seoul-traffic-2', 'seoul-signal', 'wall-ac-unit-polyhaven', ...['child-boy', 'child-girl', 'office-f', 'office-m', 'senior-f', 'senior-m', 'worker', 'youth-f', 'youth-m'].map(n => 'citizens/kr-' + n)])];
if (fs.existsSync(archDir)) for (const f of fs.readdirSync(archDir)) if (f.endsWith('.glb')) names.push('arch/' + f.slice(0, -4));
let n = 0, a = 0, b = 0;
for (const f of names) {
  const p = path.join(DIST, 'models', f + '.glb');
  if (!fs.existsSync(p)) continue;
  const raw = fs.readFileSync(p);
  if (raw[0] !== 0x67 || raw.includes('EXT_meshopt_compression')) continue; // gzip이거나 이미 부호화됨
  const out = encode(raw), ga = zlib.gzipSync(raw, { level: 9 }).length, gb = zlib.gzipSync(out, { level: 9 }).length;
  if (gb > ga * .95) continue; // 이득 적으면 그대로
  if (!same(raw, out)) throw new Error('meshopt round trip mismatch: ' + f);
  fs.writeFileSync(p, out); n++; a += ga; b += gb;
}
// 차량 팩(FMB1, scripts/bake-fleet-models.mjs)도 같은 코덱으로 FMB2를 만든다. 풀기는 public/lib/fmb2.js
const { unpack } = await import(new URL('../public/lib/fmb2.js', import.meta.url).href);
function fmb2(b) {
  const jl = b.readUInt32LE(4), J = JSON.parse(b.subarray(8, 8 + jl)), base = 8 + jl, out = [], mo = [];
  for (const [v, n, fl, off] of J.geos) {
    let o = base + off; const take = len => { const s = b.subarray(o, o + len); o += len; return s; };
    const wide = (src, s0, s1) => { const r = Buffer.alloc(v * s1); for (let i = 0; i < v; i++) src.copy(r, i * s1, i * s0, i * s0 + s0); return r; };
    const put = x => { out.push(Buffer.from(x)); return x.length; };
    const L = [put(EGB(wide(take(v * 6), 6, 8), v, 8, 'ATTRIBUTES')), 0, 0, 0, 0];
    if (fl & 2) L[1] = put(EGB(take(v * 4), v, 4, 'ATTRIBUTES'));
    const ix = take(n * 2); L[2] = n % 3 ? -put(ix) : put(EGB(ix, n, 2, 'TRIANGLES'));
    L[3] = put(EGB(wide(take(v * 3), 3, 4), v, 4, 'ATTRIBUTES'));
    if (fl & 1) L[4] = put(EGB(wide(take(v * 3), 3, 4), v, 4, 'ATTRIBUTES'));
    mo.push(L);
  }
  let js = Buffer.from(JSON.stringify({ ...J, mo, sz: b.length - base })); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const h = Buffer.from('FMB2xxxx'); h.writeUInt32LE(js.length, 4);
  return Buffer.concat([h, js, ...out]);
}
// 되풀기 비교: 몸통은 바이트가 같아야 하고, 인덱스는 삼각형 안 회전만 허용
async function fmbSame(b, enc) {
  const u = Buffer.from(await unpack(enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.length))), jl0 = b.readUInt32LE(4), jl = u.readUInt32LE(4);
  if (u.subarray(0, 4).toString() !== 'FMB1') return false;
  const J = JSON.parse(b.subarray(8, 8 + jl0)), A = b.subarray(8 + jl0), B = u.subarray(8 + jl);
  if (A.length !== B.length) return false;
  for (const [v, n, fl, off] of J.geos) {
    const io = off + v * 6 + (fl & 2 ? v * 4 : 0), end = io + n * 2 + v * 3 + (fl & 1 ? v * 3 : 0);
    if (Buffer.compare(A.subarray(off, io), B.subarray(off, io)) || Buffer.compare(A.subarray(io + n * 2, end), B.subarray(io + n * 2, end))) return false;
    for (let t = 0; t < n; t += 3) { const w = [0, 1, 2].map(k => A.readUInt16LE(io + (t + k) * 2)), g = [0, 1, 2].map(k => B.readUInt16LE(io + (t + k) * 2)); if (![0, 1, 2].some(r => g[0] === w[r] && g[1] === w[(r + 1) % 3] && g[2] === w[(r + 2) % 3])) return false; }
  }
  return true;
}
// 시작용 코어 팩: 전체 차량 팩(17대)에서 기본 차(streamer-shaders ui.fltC[4]) 1대의 지오메트리만 담은 fleet-core.fmb.
//   src/fleet/models.js가 처음엔 이것만 받고 다른 차는 필요할 때 fleet-pack을 받는다. 같은 바이트를 그대로 옮기고 번호만 다시 매긴다
{
  const p = path.join(DIST, 'models/fleet-pack.fmb'), sh = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/streamer-shaders.json'), 'utf8'));
  const raw = fs.existsSync(p) && fs.readFileSync(p), id = sh.ui?.fltC?.[4];
  if (raw && raw.subarray(0, 4).toString() === 'FMB1' && id) {
    const jl = raw.readUInt32LE(4), J = JSON.parse(raw.subarray(8, 8 + jl)), body = raw.subarray(8 + jl), sz = ([v, n, fl]) => v * 6 + (fl & 2 ? v * 4 : 0) + n * 2 + v * 3 + (fl & 1 ? v * 3 : 0);
    if (!J.models[id]) throw new Error('fleet-core: no model ' + id);
    const map = new Map(), geos = [], parts = []; let off = 0;
    const walk = nd => { const c = { ...nd }; if (nd.g !== undefined) { if (!map.has(nd.g)) { const g = J.geos[nd.g], len = sz(g); map.set(nd.g, geos.length); geos.push([g[0], g[1], g[2], off]); const pad = (4 - len % 4) % 4; parts.push(body.subarray(g[3], g[3] + len), Buffer.alloc(pad)); off += len + pad; } c.g = map.get(nd.g); } if (nd.c) c.c = nd.c.map(walk); return c; };
    const models = { [id]: walk(J.models[id]) };
    let js = Buffer.from(JSON.stringify({ ...J, geos, models })); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
    const h = Buffer.from('FMB1xxxx'); h.writeUInt32LE(js.length, 4);
    const core = Buffer.concat([h, js, ...parts]);
    // 확인: 코어의 각 지오메트리 바이트가 전체 팩의 같은 지오메트리와 같다
    for (const [g0, g1] of map) if (Buffer.compare(body.subarray(J.geos[g0][3], J.geos[g0][3] + sz(J.geos[g0])), core.subarray(8 + js.length + geos[g1][3], 8 + js.length + geos[g1][3] + sz(geos[g1])))) throw new Error('fleet-core mismatch');
    fs.writeFileSync(path.join(DIST, 'models/fleet-core.fmb'), core);
  }
}
for (const f of ['fleet-core', 'fleet-pack', 'traffic-pack']) {
  const p = path.join(DIST, 'models', f + '.fmb');
  if (!fs.existsSync(p)) continue;
  const raw = fs.readFileSync(p); if (raw.subarray(0, 4).toString() !== 'FMB1') continue;
  const out = fmb2(raw), ga = zlib.gzipSync(raw, { level: 9 }).length, gb = zlib.gzipSync(out, { level: 9 }).length;
  if (gb > ga * .95) continue;
  if (!(await fmbSame(raw, out))) throw new Error('fmb2 round trip mismatch: ' + f);
  fs.writeFileSync(p, out); n++; a += ga; b += gb;
}
console.log(`[meshopt-lite-glbs] ${n}개 GLB, 차량 팩 gzip 기준 ${(a / 1e6).toFixed(2)} MB -> ${(b / 1e6).toFixed(2)} MB`);
