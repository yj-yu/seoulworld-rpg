#!/usr/bin/env node
// 서울 밖 길가 주차 차량 자리 (전국 도로 타일 public/korea/r_*.bin c3,c4 + 건물 타일 m_*.bin, 읽기만; OSM,V-World 가공에서 절차적 추정).
// 서울 골목 주차(scripts/bake-alley-parking.mjs, 청크만)는 차로 안 한쪽에 세우지만, 서울 밖은 교통 AI가 c4까지 달리고 세운 차를 피하지 않아
// 차로 밖 갓길(반폭 + 0.45 m부터)에 세운다. 실제 주차 자료는 없음(추정 배치, 실측 아님):
//   건물 20동 이상인 500m 칸(마을,읍내)만, 같은 쪽 14 m 안에 건물이 있는 자리(집,가게 앞)만, 6.5 m 간격에서 해시로 약 40 %만 채움.
//   뺌: 다리, 서울 청크 칸, 가게 앞(간판 점이 차 옆 10 m 안), 차체(길이,바깥쪽 여유 0.3 m, 차도쪽 면은 반폭 + 0.45 m, 0.15 m 맞춤 뒤에도 0.3 m 넘게)가 건물 안이거나 어느 도로든 반폭 + 0.3 m 안(교차로 포함).
// [BLDG-A] V62 (gpu-a shots-1213-v 대전 1: 둔산 36.3505,127.3875에서 길가 차가 차도 가장자리 1.44 m 밖 보도와 점자 블록 위에 섬): 지방
//   c3,c4 도로엔 청크 워커가 차도 가장자리(반폭)부터 보도(PROFILE[5]: c3 3 m, c4 1.8 m)를 까는데 갓길 차를 반폭 + 0.45 m에 세워 보도
//   위였다. 교통 AI 차로(laneOffset)는 이 도로들에서 차도 안에 차 한 대 둘 틈을 남기지 않으므로(차를 피하지 않음) 차를 보도 바깥으로
//   옮긴다: 차 가운데 반폭 + 보도 폭 + SW_GAP + 차 폭/2 (집,가게 앞 마당), 차체(+0.3 m)가 어느 c4 이하 도로든 반폭 + 보도 폭 + 0.2 m,
//   그 밖 도로 반폭 + 0.3 m 안이면 뺀다(다른 길의 보도 위에도 세우지 않음). 추정 배치 그대로.
// 출력: public/data/parking-kr/p_{X}_{Z}.bin, 6km 타일, 골목 주차와 같은 형식(좌표 단위만 0.15 m), 차종 0..6 같은 순서(런타임 PK_K).
// 사용: node scripts/bake-regional-parking.mjs [--check] [--jobs N](기본 8, 매크로 타일 단위 병렬)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { writeParkedTiles } from './lib/parked-tiles.mjs';
import { hash, inPoly, segD, cellOf, seoulChunk, near } from './lib/korea-cells.mjs';
import { WORKER_TABLES } from '../src/worker-tables.js';

const ROOT = path.resolve(import.meta.dirname, '..'), OUT = path.join(ROOT, 'public/data/parking-kr'), argv = process.argv.slice(2);
const PITCH = 6.5, LEN = 4.7, WID = 1.9, FILL = 0.4, MIN_BLD = 20, FRONT = 14;
const MODEL = [0.26, 0.40, 0.56, 0.66, 0.80, 0.88, 1];
// 도로 등급별 보도 폭(청크 워커 PROFILE[5], c0..c4; c5 이상 보도 없음), 보도 바깥 끝에서 차까지 SW_GAP
const SW = WORKER_TABLES[17][5], SW_GAP = 0.35, swOf = c => (c <= 4 ? SW[c] || 0 : 0);
// 차체 점들이 건물 안이거나, 어느 도로든 차도와 보도(반폭 + 보도 폭 + 0.2 m, 보도 없는 길은 반폭 + 0.3 m) 안이면 막힘
const blockedSw = pts => near(pts[0][0], pts[0][1], c =>
  c.b.some(B => pts.some(([x, z]) => inPoly(x, z, B))) ||
  c.r.some(([hw, P, rc]) => { const lim = hw + (swOf(rc) ? swOf(rc) + 0.2 : 0.3); for (let i = 0; i + 3 < P.length; i += 2) if (pts.some(([x, z]) => segD(x, z, P[i], P[i + 1], P[i + 2], P[i + 3]) < lim)) return true; return false; }));

function bakeMacro(gx, gz) {
  const rows = [];
  for (let sl = 0; sl < 1024; sl++) {
    const tx = gx * 32 + (sl & 31), tz = gz * 32 + (sl >> 5);
    if (seoulChunk(tx, tz)) continue;
    const c = cellOf(tx, tz); if (c.b.length < MIN_BLD) continue;
    c.r.forEach(([hw, P, rc, br], ri) => {
      if (br || rc < 3 || rc > 4) return;
      const side = hash(ri * 7 + tx * 131, tz * 977 + P.length) < 0.5 ? 1 : -1, off = hw + swOf(rc) + SW_GAP + WID / 2;
      for (let i = 0; i + 3 < P.length; i += 2) {
        const ax = P[i], az = P[i + 1], dx = P[i + 2] - ax, dz = P[i + 3] - az, L = Math.hypot(dx, dz); if (L < PITCH) continue;
        const ux = dx / L, uz = dz / L, nx = -uz * side, nz = ux * side;
        for (let s = PITCH * 0.5 + 1; s + LEN * 0.5 < L - 1; s += PITCH) {
          if (hash(Math.round(ax * 10) + s * 13, Math.round(az * 10) + ri) > FILL) continue;
          const cx = Math.round((ax + ux * s + nx * off) / .15) * .15, cz = Math.round((az + uz * s + nz * off) / .15) * .15;
          if (Math.floor(cx / 500) !== tx || Math.floor(cz / 500) !== tz) continue;
          // 저장 방향(1/256 바퀴)으로 맞춘 앞 방향으로 차체 점을 잡는다(꼭짓점 그대로 + 바깥 여유 0.3 m)
          // 우측 통행: 갓길 쪽 법선 n이 차 오른쪽(-fz, fx)이 되게 앞 방향 f = (nz, -nx) = side * (ux, uz) (V13 택시 승강장 규칙, 무작위로 반이 역방향이던 것)
          const flip = side < 0, qa = Math.round(((Math.atan2(ux, uz) + (flip ? Math.PI : 0)) / (2 * Math.PI)) * 256) * Math.PI / 128, gx = Math.sin(qa), gz = Math.cos(qa);
          const pts = [[cx, cz]]; for (const a of [LEN / 2 + .3, LEN / 2, 0, -LEN / 2, -LEN / 2 - .3]) for (const w of [WID / 2 + .3, WID / 2, -WID / 2]) pts.push([cx + gx * a + nx * w, cz + gz * a + nz * w]);
          // 같은 쪽 앞 FRONT m 안에 건물(집,가게 앞에 세운 차)
          const fx = cx + nx * FRONT * 0.5, fz = cz + nz * FRONT * 0.5;
          if (!c.b.some(B => { for (let k = 0; k + 1 < B.length; k += 2) if (Math.hypot(B[k] - fx, B[k + 1] - fz) < FRONT * 0.6) return true; return inPoly(fx, fz, B); })) continue;
          // 가게 앞(간판 점이 차 옆 10 m 안, 길이 방향 반 차 + 1 m 안)은 비운다
          if (near(cx, cz, n => n.s.some(([sx, sz]) => { const u = (sx - cx) * gx + (sz - cz) * gz, v = Math.abs(-(sx - cx) * gz + (sz - cz) * gx); return Math.abs(u) < LEN / 2 + 1 && v > 1 && v < 10; }))) continue;
          if (blockedSw(pts)) continue;
          const h = hash(Math.round(cx), Math.round(cz));
          rows.push([cx, cz, qa, MODEL.findIndex(v => h < v)]);
        }
      }
    });
  }
  return rows;
}

if (!isMainThread) { parentPort.postMessage(workerData.macros.map(([gx, gz]) => bakeMacro(gx, gz)).flat()); }
else {
  const CHECK = argv.includes('--check'), ji = argv.indexOf('--jobs'), jobs = Math.max(1, Math.min(10, os.cpus().length, ji >= 0 ? +argv[ji + 1] : 8));
  const macros = fs.readdirSync(path.join(ROOT, 'public/korea')).map(f => f.match(/^r_(-?\d+)_(-?\d+)\.bin$/)).filter(Boolean).map(m => [+m[1], +m[2]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const parts = Array.from({ length: jobs }, (_, i) => macros.filter((_, k) => k % jobs === i));
  const rows = (await Promise.all(parts.map(p => new Promise((res, rej) => { const w = new Worker(new URL(import.meta.url), { workerData: { macros: p } }); w.on('message', res); w.on('error', rej); })))).flat();
  const tiles = new Map();
  for (const [x, z, yaw, m] of rows) {
    const X = Math.floor(x / 6000), Z = Math.floor(z / 6000), k = X + ',' + Z;
    (tiles.get(k) || tiles.set(k, []).get(k)).push([Math.min(65535, Math.round((x - X * 6000) / 0.15)), Math.min(65535, Math.round((z - Z * 6000) / 0.15)), Math.round(((yaw / (2 * Math.PI)) % 1 + 1) % 1 * 256) & 255, m]);
  }
  const bufs = [...tiles].sort().map(([k, t]) => {
    t.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const b = Buffer.alloc(8 + t.length * 6); b.writeUInt32LE(0x4b504c41, 0); b.writeUInt32LE(t.length, 4);
    t.forEach(([x, z, y, m], i) => { const o = 8 + i * 6; b.writeUInt16LE(x, o); b.writeUInt16LE(z, o + 2); b.writeUInt8(y, o + 4); b.writeUInt8(m, o + 5); });
    const [X, Z] = k.split(','); return [`p_${X}_${Z}.bin`, b];
  });
  const bytes = bufs.reduce((a, [, b]) => a + b.length, 0);
  if (CHECK) {
    const have = fs.existsSync(OUT) ? fs.readdirSync(OUT).sort() : [], diff = have.length !== bufs.length || bufs.some(([f, b]) => !have.includes(f) || !fs.readFileSync(path.join(OUT, f)).equals(b));
    console.log(`[parking-kr] --check: ${rows.length} cars, ${bufs.length} tiles, ${diff ? 'MISMATCH' : 'same'}`); process.exit(diff ? 1 : 0);
  }
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  for (const [f, b] of bufs) fs.writeFileSync(path.join(OUT, f), b); writeParkedTiles();
  console.log(`[parking-kr] ${rows.length} cars in ${bufs.length} tiles, ${(bytes / 1048576).toFixed(1)} MB`);
}
