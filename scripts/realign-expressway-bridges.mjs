#!/usr/bin/env node
// 고속화도로 고가 구간을 실제(OSM) 교량 구간에 맞추기 (강변북로, 올림픽대로, 내부순환로, 동부간선로와 400 m 안 연결로, 2026-12-12 제보).
// 청크의 명시 교량 조각(c <= 2, 낮은 다리 제외)이 실제보다 훨씬 길었다: 감사 구역 교량 304 km 중 91 km는 나란한 OSM 도로가 그 자리에서
// 교량이 아니다 (동부간선로 성수동 중랑천변 740 m, 올림픽대로 반포 550 m 등). 워커는 교량 조각을 지면 평균 + 6.5 m 상판으로 그리고,
// 이음점마다 땅으로 내려가거나 층이 달라 고가가 출렁이고 허공에서 끊겼다.
// 규칙 (자료만 따른다):
//   조각을 2 m마다 보고, 3.5 m 안 나란한(|cos| >= .85) OSM motorway/trunk/primary/연결로가 모두 그 자리에서 교량이 아니면 '땅' 표본.
//   나란한 OSM이 없거나 하나라도 교량이면 그대로 교량. 땅 구간이 30 m 미만이거나, 다른 지상 도로(c <= 5)를 가로지르거나,
//   물(cover 3) 위면 교량으로 둔다 (입체 교차와 물 위는 실제로 떠 있어야 한다).
//   땅 구간은 지상 차도로 떼어 낸다(교량, 명시, CONT, 층 비트를 지우고 일방 비트는 둔다). 남은 교량 토막의 잘린 끝은 CONT 없이 땅으로 내려간다.
// 쓰기: 청크(+ arch-inst SHA, arch-map, manifest 바이트와 도로 수). 다시 돌려도 바뀌지 않는다. 판정 구간은 data/roads/expressway-bridge-cuts.json에 남겨
//   raw 자료 없이 다시 돌릴 수 있게 한다. 이어서: fix-bridge-short-stubs, fix-deck-joints (build-deck-ends), 지형 단계.
//   node scripts/realign-expressway-bridges.mjs [--check] [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { encodeChunk, decodeChunk, decodeTerrainTile, RFLAG_BRIDGE, RFLAG_EXPLICIT, RFLAG_LAYER_SHIFT, RFLAG_LAYER_MASK, RFLAG_CONT0, RFLAG_CONT1, RFLAG_ONEWAY } from '../src/chunk-format.js';

const ROOT = path.resolve(import.meta.dirname, '..'), CH = path.join(ROOT, 'public/chunks'), MAN = path.join(CH, 'manifest.json');
const INST_DIR = path.join(ROOT, 'public/data/arch-inst'), ARCH_MAP = path.join(ROOT, 'public/data/arch-map/index.json');
const RAW = path.join(ROOT, 'raw/overture/expressways.json'), REF = path.join(ROOT, 'data/roads/expressway-ref.json'), SAVED = path.join(ROOT, 'data/roads/expressway-bridge-cuts.json');
const CHECK = process.argv.includes('--check'), DRY = process.argv.includes('--dry');
const manifest = JSON.parse(fs.readFileSync(MAN, 'utf8')), O = manifest.origin;
const toXZ = (lo, la) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const STEP = 2, R = 3.5, MIN_GROUND = 30;

// 감사 구역: 이름 있는 네 도로와 연결로 기준선(data/roads/expressway-ref.json, scripts/audit-expressways.mjs가 씀) 12 m 안
const ref = JSON.parse(fs.readFileSync(REF, 'utf8')).ways, RG = new Set(), rk = (x, z) => Math.floor(x / 25) + ',' + Math.floor(z / 25);
for (const w of ref) for (let i = 1; i < w.p.length; i++) { const [ax, az] = w.p[i - 1], [bx, bz] = w.p[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 5); for (let k = 0; k <= n; k++) RG.add(rk(ax + (bx - ax) * k / n, az + (bz - az) * k / n)); }
const inZone = (x, z) => { const a = Math.floor(x / 25), b = Math.floor(z / 25); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (RG.has((a + i) + ',' + (b + j))) return true; return false; };

// OSM 교량 구간
let osmAt = null;
if (fs.existsSync(RAW)) {
  const segs = JSON.parse(fs.readFileSync(RAW, 'utf8')).segments.map(s => { const P = s.pts.map(([lo, la]) => toXZ(lo, la)), D = [0]; for (let i = 1; i < P.length; i++) D.push(D[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return { P, D, br: s.br }; });
  const SG = new Map(), sk = (x, z) => Math.floor(x / 50) + ',' + Math.floor(z / 50);
  for (const s of segs) { const ks = new Set(); for (let i = 1; i < s.P.length; i++) { const n = Math.ceil((s.D[i] - s.D[i - 1]) / 25); for (let t = 0; t <= n; t++) ks.add(sk(s.P[i - 1][0] + (s.P[i][0] - s.P[i - 1][0]) * t / n, s.P[i - 1][1] + (s.P[i][1] - s.P[i - 1][1]) * t / n)); } for (const k of ks) (SG.get(k) || SG.set(k, []).get(k)).push(s); }
  osmAt = (x, z, ux, uz) => { // 1 교량, 0 땅, -1 모름
    const a = Math.floor(x / 50), b = Math.floor(z / 50), seen = new Set(); let res = -1;
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const s of SG.get((a + u) + ',' + (b + v)) || []) {
      if (seen.has(s)) continue; seen.add(s);
      for (let i = 1; i < s.P.length; i++) {
        const [ax, az] = s.P[i - 1], dx = s.P[i][0] - ax, dz = s.P[i][1] - az, L = Math.hypot(dx, dz) || 1;
        if (Math.abs(ux * dx + uz * dz) / L < .85) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (L * L)));
        if (Math.hypot(ax + t * dx - x, az + t * dz - z) >= R) continue;
        const f = (s.D[i - 1] + t * L) / (s.D.at(-1) || 1);
        if (s.br.some(([p, q]) => f >= p - .001 && f <= q + .001)) return 1;
        res = 0;
      }
    }
    return res;
  };
}
const saved = fs.existsSync(SAVED) ? JSON.parse(fs.readFileSync(SAVED, 'utf8')) : null;
if (!osmAt && !saved) { console.error('raw/overture/expressways.json (scripts/fetch-overture-expressways.py) 또는 ' + SAVED + ' 가 필요합니다'); process.exit(2); }

// 물 판정 (런타임 지형 cover)
const tiles = new Map();
const coverAt = (x, z) => { const tx = Math.floor(x / 1000), tz = Math.floor(z / 1000), k = tx + ',' + tz; if (!tiles.has(k)) { const f = path.join(CH, `height_${tx}_${tz}.bin`); tiles.set(k, fs.existsSync(f) ? decodeTerrainTile(ab(fs.readFileSync(f))) : null); } const t = tiles.get(k); if (!t) return 0; const i = Math.round((x - t.x0) / t.cell), j = Math.round((z - t.z0) / t.cell); return t.cover[j * t.n + i]; };

// 청크 읽기
const chunks = [];
for (const ck of Object.keys(manifest.chunks)) {
  const [tx, tz] = ck.split(',').map(Number), f = `c_${tx}_${tz}.bin`, p = path.join(CH, f);
  if (!fs.existsSync(p)) continue;
  chunks.push({ ck, f, dec: decodeChunk(ab(fs.readFileSync(p))), dirty: false });
}
// 지상 도로 격자 (가로지름 판정)
const GG = new Map(), gk = (x, z) => Math.floor(x / 20) + ',' + Math.floor(z / 20);
for (const c of chunks) for (const r of c.dec.roads) {
  if (r.c > 5 || r.flags & RFLAG_BRIDGE) continue;
  const P = r.pts;
  for (let j = 2; j < P.length; j += 2) { const s = [P[j - 2], P[j - 1], P[j], P[j + 1], r]; const ks = new Set(); const n = Math.ceil(Math.hypot(P[j] - P[j - 2], P[j + 1] - P[j - 1]) / 10); for (let t = 0; t <= n; t++) ks.add(gk(P[j - 2] + (P[j] - P[j - 2]) * t / n, P[j - 1] + (P[j + 1] - P[j - 1]) * t / n)); for (const k of ks) (GG.get(k) || GG.set(k, []).get(k)).push(s); }
}
const cross = (ax, az, bx, bz, cx, cz, dx, dz) => { const d = (bx - ax) * (dz - cz) - (bz - az) * (dx - cx); if (Math.abs(d) < 1e-9) return false; const t = ((cx - ax) * (dz - cz) - (cz - az) * (dx - cx)) / d, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / d; return t > .02 && t < .98 && u > .02 && u < .98; };
const crossesGround = (Q) => { for (let i = 1; i < Q.length; i++) { const [ax, az] = Q[i - 1], [bx, bz] = Q[i]; for (const k of new Set([gk(ax, az), gk(bx, bz)])) for (const s of GG.get(k) || []) if (cross(ax, az, bx, bz, s[0], s[1], s[2], s[3])) return true; } return false; };

// 폴리라인 자르기
const arc = P => { const D = [0]; for (let j = 2; j < P.length; j += 2) D.push(D.at(-1) + Math.hypot(P[j] - P[j - 2], P[j + 1] - P[j - 1])); return D; };
function at(P, D, s) { let i = 1; while (i < D.length - 1 && D[i] < s) i++; const t = Math.max(0, Math.min(1, (s - D[i - 1]) / ((D[i] - D[i - 1]) || 1))); return [P[2 * i - 2] + (P[2 * i] - P[2 * i - 2]) * t, P[2 * i - 1] + (P[2 * i + 1] - P[2 * i - 1]) * t]; }
function slice(P, D, s0, s1) { const out = [...at(P, D, s0)]; for (let i = 1; i < D.length - 1; i++) if (D[i] > s0 + .3 && D[i] < s1 - .3) out.push(P[2 * i], P[2 * i + 1]); out.push(...at(P, D, s1)); return out; }

const cuts = [], savedSet = saved ? new Set(saved.cuts.map(c => c.k)) : null;
let nPieces = 0, kmGround = 0;
for (const c of chunks) {
  const out = [];
  for (const r of c.dec.roads) {
    const fl = r.flags, tier = (fl & RFLAG_LAYER_MASK) >>> RFLAG_LAYER_SHIFT;
    if (r.c > 2 || !(fl & RFLAG_BRIDGE) || !(fl & RFLAG_EXPLICIT) || tier == 3 || r.pts.length < 4) { out.push(r); continue; }
    const P = Array.from(r.pts), D = arc(P), L = D.at(-1);
    if (L < MIN_GROUND) { out.push(r); continue; }
    const n = Math.max(1, Math.round(L / STEP)), st = [];
    for (let k = 0; k <= n; k++) {
      const s = L * k / n, [x, z] = at(P, D, s), [x2, z2] = at(P, D, Math.min(L, s + 1)), [x1, z1] = at(P, D, Math.max(0, s - 1)), ul = Math.hypot(x2 - x1, z2 - z1) || 1;
      st.push(!inZone(x, z) || coverAt(x, z) == 3 ? 1 : osmAt ? osmAt(x, z, (x2 - x1) / ul, (z2 - z1) / ul) : -1);
    }
    // 땅 구간 (연속 0) 찾기
    const runs = [];
    for (let k = 0; k <= n;) { if (st[k] !== 0) { k++; continue; } let e = k; while (e < n && st[e + 1] === 0) e++; runs.push([L * k / n, L * e / n]); k = e + 1; }
    const keep = [];
    for (let [s0, s1] of runs) {
      if (s0 < STEP * 1.5) s0 = 0; if (s1 > L - STEP * 1.5) s1 = L;
      if (s1 - s0 < MIN_GROUND) continue;
      const Q = []; const m = Math.ceil((s1 - s0) / 4); for (let t = 0; t <= m; t++) Q.push(at(P, D, s0 + (s1 - s0) * t / m));
      const key = Q[0].map(Math.round).join() + '|' + Q.at(-1).map(Math.round).join();
      if (savedSet && !osmAt ? !savedSet.has(key) : crossesGround(Q)) continue;
      keep.push([s0, s1]); cuts.push({ k: key, f: c.f, L: Math.round(s1 - s0) });
    }
    if (!keep.length) { out.push(r); continue; }
    // 조각 나누기: 교량 토막과 땅 토막 번갈아
    let s = 0; const parts = [];
    for (const [s0, s1] of keep) { if (s0 - s > .5) parts.push([s, s0, 1]); parts.push([s0, s1, 0]); s = s1; }
    if (L - s > .5) parts.push([s, L, 1]);
    for (const [a, b, isBr] of parts) {
      const pts = slice(P, D, a, b);
      if (pts.length < 4) continue;
      let f;
      if (isBr) f = (fl & ~(RFLAG_CONT0 | RFLAG_CONT1)) | (a < .01 ? fl & RFLAG_CONT0 : 0) | (b > L - .01 ? fl & RFLAG_CONT1 : 0);
      else { f = fl & RFLAG_ONEWAY; kmGround += (b - a) / 1000; }
      out.push({ ...r, flags: f, pts });
      nPieces++;
    }
    c.dirty = true;
  }
  c.dec.roads = out;
}
console.log(`[expressway-bridges] 실제 교량이 아닌 고가 구간 ${cuts.length}곳 ${kmGround.toFixed(1)} km를 지상 차도로 (조각 ${nPieces}개, 청크 ${chunks.filter(c => c.dirty).length}개)`);
if (CHECK) { if (cuts.length) { console.error('[expressway-bridges] node scripts/realign-expressway-bridges.mjs 를 실행하세요'); process.exit(1); } process.exit(0); }
if (DRY) { for (const c of cuts.slice(0, 20)) console.log(c); process.exit(0); }
const archMap = JSON.parse(fs.readFileSync(ARCH_MAP, 'utf8')), archTxt = fs.readFileSync(ARCH_MAP, 'utf8');
for (const c of chunks) {
  if (!c.dirty) continue;
  const raw = Buffer.from(encodeChunk(c.dec.tx, c.dec.tz, c.dec.buildings, c.dec.roads));
  fs.writeFileSync(path.join(CH, c.f), raw);
  const dg = createHash('sha256').update(raw).digest(), inst = path.join(INST_DIR, `${c.dec.tx}_${c.dec.tz}.bin`);
  if (fs.existsSync(inst)) { const ib = fs.readFileSync(inst); dg.copy(ib, 16, 0, 32); fs.writeFileSync(inst, ib); }
  if (archMap.chunks[c.f]) archMap.chunks[c.f].chunkSha256 = dg.toString('hex');
  manifest.chunks[c.ck] = { ...manifest.chunks[c.ck], bytes: raw.byteLength, r: c.dec.roads.length };
}
fs.writeFileSync(ARCH_MAP, JSON.stringify(archMap, null, archTxt.startsWith('{\n  ') ? 2 : 0) + (archTxt.endsWith('\n') ? '\n' : ''));
fs.writeFileSync(MAN, JSON.stringify(manifest));
if (osmAt) { const prev = saved?.cuts || []; const all = new Map([...prev, ...cuts].map(c => [c.k, c])); fs.writeFileSync(SAVED, JSON.stringify({ src: 'Overture Maps 2026-11-18.0 transportation/segment is_bridge (OpenStreetMap, ODbL): deck runs on Seoul expressways where no parallel OSM road is a bridge', cuts: [...all.values()] }) + '\n'); }
