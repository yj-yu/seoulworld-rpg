#!/usr/bin/env node
// 고가 이음점 맞추기: 명시 교량 조각(RFLAG_EXPLICIT, 낮은 다리 제외) 둘 이상이 끝끼리 만나는 점에서 어떤 끝은 CONT(상판 높이로 이어짐)이고
// 어떤 끝은 CONT가 없으면(땅으로 내려감) 워커가 한쪽은 상판 높이, 한쪽은 지면에서 그려 4 ~ 5 m 단이 지고 고가가 허공에서 끊겨 보였다
// (염창동, 마포대교 북단 강변북로 연결로, 2026-12-12 제보). 모든 끝이 CONT가 없으면 고가 한가운데가 땅까지 V자로 꺼진다.
// 그 점이 실제로 공중인지 OSM으로 정한다 (Overture transportation/segment, motorway, trunk, primary와 연결로의 is_bridge 구간):
//   그 점에 닿는(3 m 안) 기준 도로가 모두 그 자리에서 교량이면 공중 -> 만나는 교량 끝 모두 CONT
//   기준 도로 하나라도 그 자리에서 교량이 아니면 교대(땅): 지금은 세기만 한다 (아래 주석)
//   기준 도로가 없으면 그대로 둔다
// 판정은 data/roads/deck-joints-osm.json에 저장해 raw 자료 없이도 다시 돌릴 수 있다 (raw/overture/expressways.json이 있으면 새로 판정).
// 청크 바이트 크기는 그대로, arch-inst 머리와 arch-map SHA를 같이 맞춘다. 이어서 build-deck-ends를 다시 돌린다.
//   node scripts/fix-deck-joints.mjs [--check]
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RFLAG_BRIDGE, RFLAG_CONT0, RFLAG_CONT1, RFLAG_EXPLICIT, RFLAG_LAYER_MASK, RFLAG_LAYER_SHIFT, CHUNK_MAGIC, QUANT, chunkOrigin } from '../src/chunk-decode.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'public/chunks'), CHECK = process.argv.includes('--check');
const INST = path.join(ROOT, 'public/data/arch-inst'), ARCH = path.join(ROOT, 'public/data/arch-map/index.json');
const RAW = path.join(ROOT, 'raw/overture/expressways.json'), SAVED = path.join(ROOT, 'data/roads/deck-joints-osm.json');
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8')), O = man.origin;
const toXZ = (lo, la) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
const G = 5, gk = (x, z) => Math.floor(x / G) + ',' + Math.floor(z / G), grid = new Map(), files = [], ends = [];

for (const f of fs.readdirSync(DIR).filter(f => /^c_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  const p = path.join(DIR, f), buf = fs.readFileSync(p), dv = new DataView(buf.buffer, buf.byteOffset, buf.length);
  if (dv.getUint32(0, true) !== CHUNK_MAGIC) throw new Error(f);
  const tx = dv.getInt16(6, true), tz = dv.getInt16(8, true), bC = dv.getUint16(10, true), rC = dv.getUint16(12, true), [ox, oz] = chunkOrigin(tx, tz);
  const file = { f, p, buf, dv, tx, tz, dirty: false };
  files.push(file);
  let q = 20;
  for (let i = 0; i < bC; i++) q += 6 + dv.getUint16(q + 4, true) * 4;
  for (let i = 0; i < rC; i++) {
    const c = dv.getUint8(q), fo = q + 1, fl = dv.getUint8(fo), n = dv.getUint16(q + 4, true), P = [];
    for (let j = 0; j < n; j++) P.push(ox + dv.getInt16(q + 6 + j * 4, true) / QUANT, oz + dv.getInt16(q + 8 + j * 4, true) / QUANT);
    q += 6 + n * 4;
    if (c > 5 || n < 2) continue;
    const br = !!(fl & RFLAG_BRIDGE) && !!(fl & RFLAG_EXPLICIT) && (fl & RFLAG_LAYER_MASK) >>> RFLAG_LAYER_SHIFT !== 3;
    for (const e of [0, 1]) {
      const x = e ? P[2 * n - 2] : P[0], z = e ? P[2 * n - 1] : P[1], ax = e ? P[2 * n - 4] : P[2], az = e ? P[2 * n - 3] : P[3];
      const L = Math.hypot(x - ax, z - az) || 1;
      const o = { file, fo, e, x, z, ux: (x - ax) / L, uz: (z - az) / L, br };
      ends.push(o);
      (grid.get(gk(x, z)) || grid.set(gk(x, z), []).get(gk(x, z))).push(o);
    }
  }
}
const near = (x, z, r) => { const out = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of grid.get((Math.floor(x / G) + a) + ',' + (Math.floor(z / G) + b)) || []) if (Math.hypot(o.x - x, o.z - z) < r) out.push(o); return out; };

// 이음점 모으기: 교량 끝 둘 이상, 서로 이어지는 방향(내적 .35 이하)인 쌍이 있는 점
const joints = [], used = new Set();
for (const o of ends) {
  if (!o.br || used.has(o)) continue;
  const grp = near(o.x, o.z, 2.5).filter(q => q.br);
  if (grp.length < 2 || !grp.some(q => q !== o && o.ux * q.ux + o.uz * q.uz <= .35)) continue;
  for (const q of grp) used.add(q);
  joints.push({ x: o.x, z: o.z, k: Math.round(o.x) + ',' + Math.round(o.z), grp });
}

// OSM 판정
let saved = fs.existsSync(SAVED) ? JSON.parse(fs.readFileSync(SAVED, 'utf8')) : { src: '', air: [], ground: [] };
const decide = new Map();
for (const k of saved.air) decide.set(k, 1);
for (const k of saved.ground) decide.set(k, 0);
if (fs.existsSync(RAW)) {
  const segs = JSON.parse(fs.readFileSync(RAW, 'utf8')).segments.map(s => {
    const P = s.pts.map(([lo, la]) => toXZ(lo, la)), D = [0];
    for (let i = 1; i < P.length; i++) D.push(D[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    return { P, D, br: s.br };
  });
  const SG = new Map(), sk = (x, z) => Math.floor(x / 50) + ',' + Math.floor(z / 50);
  for (const s of segs) { const ks = new Set(); for (let i = 1; i < s.P.length; i++) { const n = Math.ceil((s.D[i] - s.D[i - 1]) / 25); for (let t = 0; t <= n; t++) ks.add(sk(s.P[i - 1][0] + (s.P[i][0] - s.P[i - 1][0]) * t / n, s.P[i - 1][1] + (s.P[i][1] - s.P[i - 1][1]) * t / n)); } for (const k of ks) (SG.get(k) || SG.set(k, []).get(k)).push(s); }
  decide.clear();
  for (const j of joints) {
    const a = Math.floor(j.x / 50), b = Math.floor(j.z / 50), seen = new Set(); let any = 0, air = 1;
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const s of SG.get((a + u) + ',' + (b + v)) || []) {
      if (seen.has(s)) continue; seen.add(s);
      let bd = 3, bs = 0;
      for (let i = 1; i < s.P.length; i++) {
        const [ax, az] = s.P[i - 1], dx = s.P[i][0] - ax, dz = s.P[i][1] - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((j.x - ax) * dx + (j.z - az) * dz) / L2));
        const d = Math.hypot(ax + t * dx - j.x, az + t * dz - j.z); if (d < bd) { bd = d; bs = s.D[i - 1] + t * (s.D[i] - s.D[i - 1]); }
      }
      if (bd >= 3) continue;
      // 밑을 지나는 지상 도로나 교차하는 길은 빼고, 이음점에 닿는 교량 조각과 나란한 기준 도로만 본다
      let i0 = 1; while (i0 < s.P.length - 1 && s.D[i0] < bs) i0++;
      const sx = s.P[i0][0] - s.P[i0 - 1][0], sz = s.P[i0][1] - s.P[i0 - 1][1], sl = Math.hypot(sx, sz) || 1;
      if (!j.grp.some(o => Math.abs(o.ux * sx + o.uz * sz) / sl > .85)) continue;
      any = 1;
      const f = bs / (s.D.at(-1) || 1), tol = 2 / (s.D.at(-1) || 1);
      if (!s.br.some(([b0, b1]) => f >= b0 - tol && f <= b1 + tol)) air = 0;
    }
    if (any) decide.set(j.k, air);
  }
  saved = { src: 'Overture Maps transportation/segment 2026-11-18.0 (OpenStreetMap, ODbL): deck joints where every motorway/trunk/primary within 3 m is a bridge (air) or not (ground)', air: [], ground: [] };
  for (const [k, v] of [...decide].sort()) (v ? saved.air : saved.ground).push(k);
}

let setN = 0, clrN = 0, nAir = 0, nGround = 0;
for (const j of joints) {
  // 땅 판정은 세지만 고치지 않는다: 청크 교량이 실제보다 길게 남은 곳(scripts/realign-expressway-bridges.mjs, 미완)에서 CONT를 지우면 고가 한가운데가 땅으로 꺼진다
  const v = decide.get(j.k); if (v == null) continue;
  if (!v) { nGround++; continue; }
  nAir++;
  for (const o of j.grp) {
    const bit = o.e ? RFLAG_CONT1 : RFLAG_CONT0, cur = o.file.dv.getUint8(o.fo), nf = v ? cur | bit : cur & ~bit;
    if (nf === cur) continue;
    o.file.dv.setUint8(o.fo, nf); o.file.dirty = true; v ? setN++ : clrN++;
  }
}
const archTxt = fs.existsSync(ARCH) ? fs.readFileSync(ARCH, 'utf8') : '', archMap = archTxt ? JSON.parse(archTxt) : null;
let nFiles = 0;
for (const file of files) {
  if (!file.dirty) continue;
  nFiles++;
  if (CHECK) continue;
  fs.writeFileSync(file.p, file.buf);
  const dg = createHash('sha256').update(file.buf).digest(), inst = path.join(INST, `${file.tx}_${file.tz}.bin`);
  if (fs.existsSync(inst)) { const ib = fs.readFileSync(inst); dg.copy(ib, 16, 0, 32); fs.writeFileSync(inst, ib); }
  if (archMap?.chunks[file.f]) archMap.chunks[file.f].chunkSha256 = dg.toString('hex');
}
if (archMap && nFiles && !CHECK) fs.writeFileSync(ARCH, JSON.stringify(archMap, null, archTxt.startsWith('{\n  ') ? 2 : 0) + (archTxt.endsWith('\n') ? '\n' : ''));
if (!CHECK && fs.existsSync(RAW)) fs.writeFileSync(SAVED, JSON.stringify(saved) + '\n');
console.log(`[deck-joints] 교량 이음점 ${joints.length}곳 중 OSM 판정 공중 ${nAir}, 땅 ${nGround}; CONT 세움 ${setN}, 해제 ${clrN} (청크 ${nFiles}개)`);
if (CHECK && nFiles) { console.error('[deck-joints] node scripts/fix-deck-joints.mjs 를 실행하세요.'); process.exit(1); }
if (!CHECK && nFiles) execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-deck-ends.mjs')], { stdio: 'inherit' });
