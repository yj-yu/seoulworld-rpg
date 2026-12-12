#!/usr/bin/env node
// 한강변 고속화도로 감사 (강변북로, 올림픽대로, 내부순환로, 동부간선로와 그 램프): 실제 chunk-worker.js로 청크를 만들고
// 차가 달리는 면의 높이(고가는 ys, 지상은 런타임 지형)를 도로를 따라 3 m마다 재서 실제 도로와 다른 곳을 센다.
//   wave: 120 m 가우시안으로 고른 높이에서 .3 m 넘게 벗어난 표본 (실제 고속화도로 종단은 수백 m 곡선이라 출렁임이 없다)
//   steep: 9 m 구간 경사 > 7 % (본선 설계 최대 5 ~ 6 %, 램프 7 ~ 8 %)
//   kink: 이웃 9 m 구간끼리 경사가 4 %p 넘게 꺾임
//   step: 이어지는 두 조각의 끝(1.5 m 안, 같은 방향)의 높이가 .4 ~ 5 m 다름 (고가가 허공에서 끊겨 보이는 곳)
// 기준선: raw/overture/expressways.json (scripts/fetch-overture-expressways.py, 없으면 data/roads/expressway-ref.json)
//   node scripts/audit-expressways.mjs [--near=lat,lon,r] [--top=N] [--json=out] [--check=wave,steep,kink,step (per km, per km, per km, count)]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodeTerrainTile, decodeTerrainOverview, ROOF_PALETTE } from '../src/chunk-format.js';
import { quadFlip, quadH } from '../src/chunk-decode.js';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { setHanBridgePacked, HAN_BRIDGE_PROFILES } from '../src/han-geo.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CH = path.join(ROOT, 'public/chunks');
const arg = k => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1];
const ab = f => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const manifest = JSON.parse(fs.readFileSync(path.join(CH, 'manifest.json'), 'utf8'));
const O = manifest.origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz], toLL = (x, z) => [+(O.lat - z / O.kz).toFixed(5), +(O.lon + x / O.kx).toFixed(5)];
const OV = decodeTerrainOverview(ab(path.join(ROOT, 'public', manifest.terrain.overview)));
const hanData = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/han-river.json'), 'utf8'));
setHanBridgePacked(hanData.packed);
const hanBridges = HAN_BRIDGE_PROFILES.map(b => { const d = b.decks[0]; return { ...b, nx: -b.uz, nz: b.ux, sA: d.sA, sB: d.sB, sa: d.sa, sb: d.sb, D: d.D, yA: d.yA, yB: d.yB }; });

// ── 기준선 (OSM via Overture): 이름 있는 네 도로 + 400 m 안의 연결로 ──
export const NAMES = ['강변북로', '올림픽대로', '내부순환로', '동부간선로', '동부간선도로'];
const RAW = path.join(ROOT, 'raw/overture/expressways.json'), REF = path.join(ROOT, 'data/roads/expressway-ref.json');
let ref;
if (fs.existsSync(RAW)) {
  const seg = JSON.parse(fs.readFileSync(RAW, 'utf8')).segments.filter(s => s.cls == 'motorway' || s.cls == 'trunk');
  const main = seg.filter(s => NAMES.includes(s.name)), G = new Map(), gk = (x, z) => Math.floor(x / 200) + ',' + Math.floor(z / 200);
  for (const s of main) for (const [lo, la] of s.pts) { const [x, z] = toXZ(la, lo); (G.get(gk(x, z)) || G.set(gk(x, z), []).get(gk(x, z))).push([x, z]); }
  const nearMain = (x, z) => { const a = Math.floor(x / 200), b = Math.floor(z / 200); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const p of G.get((a + i) + ',' + (b + j)) || []) if (Math.hypot(p[0] - x, p[1] - z) < 400) return true; return false; };
  ref = [...main, ...seg.filter(s => !NAMES.includes(s.name) && s.sub == 'link' && s.pts.some(([lo, la]) => nearMain(...toXZ(la, lo))))]
    .map(s => ({ n: s.name, l: s.sub == 'link' ? 1 : 0, p: s.pts.map(([lo, la]) => toXZ(la, lo).map(v => Math.round(v * 10) / 10)) }));
  if (!fs.existsSync(REF) || process.argv.includes('--write-ref')) fs.writeFileSync(REF, JSON.stringify({ src: 'Overture Maps 2026-11-18.0 transportation/segment (OpenStreetMap, ODbL), motorway/trunk named ' + NAMES.join(', ') + ' and links within 400 m', ways: ref }));
} else ref = JSON.parse(fs.readFileSync(REF, 'utf8')).ways;
const RG = new Map(), rk = (x, z) => Math.floor(x / 25) + ',' + Math.floor(z / 25);
for (const w of ref) for (let i = 1; i < w.p.length; i++) {
  const [ax, az] = w.p[i - 1], [bx, bz] = w.p[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 10);
  for (let k = 0; k <= n; k++) { const key = rk(ax + (bx - ax) * k / n, az + (bz - az) * k / n); const a = RG.get(key) || RG.set(key, new Set()).get(key); a.add(w); }
}
const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0; return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
export function refAt(x, z, r = 12) { // 가장 가까운 기준선 [way, d]
  let best = null, bd = r; const a = Math.floor(x / 25), b = Math.floor(z / 25);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const w of RG.get((a + i) + ',' + (b + j)) || []) for (let k = 1; k < w.p.length; k++) { const d = segD(x, z, w.p[k - 1], w.p[k]); if (d < bd) { bd = d; best = w; } }
  return best && [best, bd];
}
const chunkList = () => { const s = new Set(); for (const key of RG.keys()) { const [a, b] = key.split(',').map(Number); for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) s.add(Math.floor((a + dx) * 25 / 500) + ',' + Math.floor((b + dz) * 25 / 500)); } return [...s].filter(k => manifest.chunks[k]).map(k => k.split(',').map(Number)); };

// ── 런타임 지형 높이 (streamer buildTerrainTileMesh와 같은 whOf + quadFlip 삼각형) ──
const tiles = new Map();
const tile = (tx, tz) => { const k = tx + ',' + tz; if (!tiles.has(k)) { const f = path.join(CH, `height_${tx}_${tz}.bin`); tiles.set(k, fs.existsSync(f) ? decodeTerrainTile(ab(f), 1) : null); } return tiles.get(k); };
const whOf = (CV, H, q) => CV[q] == 3 && H[q] < 5.8 ? Math.min(H[q], 3.2) : H[q];
function terrainY(x, z) {
  const t = tile(Math.floor(x / 1000), Math.floor(z / 1000)); if (!t) return null;
  const fx = (x - t.x0) / t.cell, fz = (z - t.z0) / t.cell, i = Math.floor(fx), j = Math.floor(fz), n = t.n, o = j * n + i, H = t.heights, C = t.cover;
  return quadH(whOf(C, H, o), whOf(C, H, o + 1), whOf(C, H, o + n), whOf(C, H, o + n + 1), fx - i, fz - j, quadFlip(H, C, o, n));
}

let lastMsg = null;
globalThis.self = { postMessage: m => { lastMsg = m; }, location: { href: pathToFileURL(path.join(ROOT, 'src/chunk-worker.js')).href } };
await import(pathToFileURL(path.join(ROOT, 'src/chunk-worker.js')).href);
const send = m => { lastMsg = null; self.onmessage({ data: m }); return lastMsg; };
const sbuf = ab(path.join(ROOT, 'public/data/road-structures.bin'));
send({ type: 'init', grid: manifest.grid, overview: OV, hanBridges, roofPalette: ROOF_PALETTE, tables: WORKER_TABLES, structs: sbuf, sm: pathToFileURL(path.join(ROOT, 'public/structs/road-structs.js')).href });
for (let i = 0; i < 100 && lastMsg?.type !== 'ready'; i++) await new Promise(r => setTimeout(r, 20));
function build(tx, tz) {
  const f = path.join(CH, `c_${tx}_${tz}.bin`); if (!fs.existsSync(f)) return null;
  const ttx = Math.floor(tx / 2), ttz = Math.floor(tz / 2), ndx = tx & 1 ? 1 : -1, ndz = tz & 1 ? 1 : -1;
  const lt = (a, b) => { const p = path.join(CH, `height_${ttx + a}_${ttz + b}.bin`); return fs.existsSync(p) ? ab(p) : null; };
  const nbBufs = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) { const p = path.join(CH, `c_${tx + a}_${tz + b}.bin`); if (fs.existsSync(p)) nbBufs.push(ab(p)); }
  const res = send({ type: 'build', id: 1, key: `${tx},${tz}`, lod: 'near', buffer: ab(f), demBuf: lt(0, 0), extraDemBufs: [[ndx, 0], [0, ndz], [ndx, ndz]].map(([a, b]) => lt(a, b)).filter(Boolean), nbBufs });
  return res?.type == 'built' ? res : null;
}

// ── 감사 ──
let list = chunkList();
if (arg('near')) { const [la, lo, r = 600] = arg('near').split(',').map(Number), [x, z] = toXZ(la, lo); list = list.filter(([tx, tz]) => Math.abs(tx * 500 + 250 - x) < r + 250 && Math.abs(tz * 500 + 250 - z) < r + 250); }
const t0 = Date.now(), st = { km: 0, deckKm: 0, wave: 0, steep: 0, kink: 0, step: 0 }, bad = [], ends = [];
const gauss = (Y, D, sig) => Y.map((_, i) => { let s = 0, w = 0; for (let j = 0; j < Y.length; j++) { const d = D[j] - D[i]; if (Math.abs(d) > 2.5 * sig) continue; const k = Math.exp(-d * d / (2 * sig * sig)); s += k * Y[j]; w += k; } return s / w; });
let done = 0;
for (const [tx, tz] of list) {
  const r = build(tx, tz); if (!r?.roadSegs) continue;
  if (++done % 50 == 0) process.stderr.write(`\r${done}/${list.length}`);
  const x0 = tx * 500, z0 = tz * 500, inC = (x, z) => x >= x0 && x < x0 + 500 && z >= z0 && z < z0 + 500;
  for (const s of r.roadSegs) {
    if (s.c > 2 || s.pts.length < 2) continue;
    // 기준선 위의 조각만 (중앙 표본 둘 이상이 12 m 안)
    const P = [], Y = [], D = [0];
    for (let i = 0; i < s.pts.length; i++) {
      if (i) { const [ax, az] = s.pts[i - 1], [bx, bz] = s.pts[i], L = Math.hypot(bx - ax, bz - az), n = s.ys ? 1 : Math.max(1, Math.ceil(L / 3)); for (let k = 1; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; D.push(D.at(-1) + L / n); P.push([x, z]); Y.push(s.ys ? s.ys[i - 1] + (s.ys[i] - s.ys[i - 1]) * k / n : terrainY(x, z)); } }
      else { P.push(s.pts[0]); Y.push(s.ys ? s.ys[0] : terrainY(...s.pts[0])); }
    }
    if (Y.some(v => v == null)) continue;
    const hit = P.filter((p, i) => i % 3 == 0 && refAt(...p)).length;
    if (hit < 2) continue;
    const rw = refAt(...P[P.length >> 1], 20)?.[0];
    for (const [e, i, j] of [[0, 0, 1], [1, P.length - 1, P.length - 2]]) ends.push({ x: P[i][0], z: P[i][1], y: Y[i], ux: P[i][0] - P[j][0], uz: P[i][1] - P[j][1], s, deck: !!s.ys, c: s.c });
    const sm = gauss(Y, D, 40);
    for (let i = 0; i < P.length; i++) {
      if (!inC(...P[i])) continue; // 청크 밖으로 나간 부분은 이웃 청크가 센다
      const dl = i ? D[i] - D[i - 1] : 0; st.km += dl / 1000; if (s.ys) st.deckKm += dl / 1000;
      if (i % 3) continue; // 표본 간격 약 9 m
      const ll = toLL(...P[i]), nm = rw?.n || '';
      if (Math.abs(Y[i] - sm[i]) > .3 && D[i] > 20 && D.at(-1) - D[i] > 20) { st.wave++; bad.push(['wave', +(Y[i] - sm[i]).toFixed(2), ll, nm, s.ys ? 'deck' : 'ground', s.c]); }
      let b = i; while (b < P.length - 1 && D[b] - D[i] < 9) b++;
      if (D[b] - D[i] < 8) continue;
      const g1 = (Y[b] - Y[i]) / (D[b] - D[i]);
      if (Math.abs(g1) > .07) { st.steep++; bad.push(['steep', +g1.toFixed(3), ll, nm, s.ys ? 'deck' : 'ground', s.c]); }
      let c = b; while (c < P.length - 1 && D[c] - D[b] < 9) c++;
      if (D[c] - D[b] >= 8 && Math.abs((Y[c] - Y[b]) / (D[c] - D[b]) - g1) > .04) { st.kink++; bad.push(['kink', +((Y[c] - Y[b]) / (D[c] - D[b]) - g1).toFixed(3), ll, nm, s.ys ? 'deck' : 'ground', s.c]); }
    }
  }
}
// 끝끼리: 1.5 m 안, 이어지는 방향(한쪽은 들어오고 한쪽은 나감), 높이 차 .4 ~ 5 m. 같은 조각이 이웃 청크에서 다시 만들어진 것은 같은 높이라 걸리지 않는다
const EG = new Map(), ek = (x, z) => Math.floor(x / 3) + ',' + Math.floor(z / 3);
for (const e of ends) { const L = Math.hypot(e.ux, e.uz) || 1; e.ux /= L; e.uz /= L; (EG.get(ek(e.x, e.z)) || EG.set(ek(e.x, e.z), []).get(ek(e.x, e.z))).push(e); }
const seenStep = new Set();
for (const e of ends) {
  const a = Math.floor(e.x / 3), b = Math.floor(e.z / 3);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const f of EG.get((a + i) + ',' + (b + j)) || []) {
    if (f === e || f.s === e.s || Math.hypot(f.x - e.x, f.z - e.z) > 1.5 || e.ux * f.ux + e.uz * f.uz > -.7) continue;
    const dy = Math.abs(e.y - f.y), k = [Math.round(e.x), Math.round(e.z)].join();
    if (dy < .4 || dy > 5 || seenStep.has(k)) continue;
    seenStep.add(k); st.step++; bad.push(['step', +dy.toFixed(2), toLL(e.x, e.z), refAt(e.x, e.z, 20)?.[0].n || '', (e.deck ? 'deck' : 'ground') + '/' + (f.deck ? 'deck' : 'ground'), e.c]);
  }
}
const per = v => +(v / (st.km || 1)).toFixed(2);
const sum = { chunks: done, km: +st.km.toFixed(1), deckKm: +st.deckKm.toFixed(1), wavePerKm: per(st.wave), steepPerKm: per(st.steep), kinkPerKm: per(st.kink), steps: st.step, sec: Math.round((Date.now() - t0) / 1000) };
process.stderr.write('\r');
console.log(JSON.stringify(sum));
const order = { step: 0, wave: 1, kink: 2, steep: 3 };
bad.sort((a, b) => order[a[0]] - order[b[0]] || Math.abs(b[1]) - Math.abs(a[1]));
const shown = []; for (const w of bad) { if (shown.length >= +(arg('top') ?? 15)) break; if (!shown.some(s => s[0] == w[0] && Math.abs(s[2][0] - w[2][0]) + Math.abs(s[2][1] - w[2][1]) < .001)) shown.push(w); }
for (const w of shown) console.log(JSON.stringify(w));
if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ sum, bad }));
if (arg('check')) {
  const [W, S, K, P] = arg('check').split(',').map(Number), fail = [];
  if (sum.wavePerKm > W) fail.push(`wave ${sum.wavePerKm}/km > ${W}`); if (sum.steepPerKm > S) fail.push(`steep ${sum.steepPerKm}/km > ${S}`);
  if (sum.kinkPerKm > K) fail.push(`kink ${sum.kinkPerKm}/km > ${K}`); if (sum.steps > P) fail.push(`steps ${sum.steps} > ${P}`);
  if (fail.length) { console.error('[expressways] ' + fail.join(', ')); process.exit(1); }
}
