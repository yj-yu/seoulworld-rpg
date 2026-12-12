#!/usr/bin/env node
// 고가 램프 끝 높이 상한: public/data/deck-ends.json { "워커 sk 키(4 m 칸)": 높이 m }
// 워커는 명시 교량 조각마다 따로 높이를 잡아, 땅에서 시작하는 램프가 한 조각(수십 m) 안에서 층 높이(6.5 m 이상)까지
// 솟고 다음 조각에서 꺾였다(가양동 2026-12-12 제보, 경사 20 ~ 30%). 여기서는 청크 전체의 명시 교량 조각(c <= 5, 낮은 다리 제외)을
// 끝점으로 이은 그래프에서, 땅에 닿는 끝(CONT 비트 없는 끝)부터 줄기를 따라 잰 거리 d로 끝 높이를 G x d로 묶는다.
// 워커(src/chunk-worker.js)는 이 값을 이음 끝 높이와 조각 상판 높이(두 끝 평균)의 상한으로 쓰고, 램프 길이는 140 m까지.
//   node scripts/build-deck-ends.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeChunk, RFLAG_BRIDGE, RFLAG_EXPLICIT, RFLAG_CONT0, RFLAG_CONT1, RFLAG_LAYER_MASK, RFLAG_LAYER_SHIFT } from '../src/chunk-decode.js';
import { WORKER_TABLES } from '../src/worker-tables.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), CH = path.join(ROOT, 'public/chunks'), OUT = path.join(ROOT, 'public/data/deck-ends.json');
const G = .05, TIER_H = WORKER_TABLES[17][1];
const sk = (x, z) => Math.round(x * .25) + ',' + Math.round(z * .25);
// OSM 지상 판정과 실제 청크의 고속화도로 지상 끝점이 함께 있는 곳만 교대로 쓴다.
// 입체교차로 한복판의 교량끼리 만나는 점은 지상 판정만으로 내리지 않는다.
const osmGround = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/roads/deck-joints-osm.json'))).ground);
const approaches = new Set(), deckEnds = new Map();
const pieces = new Map();
for (const f of fs.readdirSync(CH)) {
  if (!/^c_-?\d+_-?\d+\.bin$/.test(f)) continue;
  const b = fs.readFileSync(path.join(CH, f));
  for (const r of decodeChunk(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).roads) {
    const fl = r.flags, tier = (fl & RFLAG_LAYER_MASK) >>> RFLAG_LAYER_SHIFT;
    if (r.c <= 2 && r.pts.length >= 4) for (const i of [0, r.pts.length - 2]) {
      const x = r.pts[i], z = r.pts[i + 1], key = x + ',' + z;
      if (!osmGround.has(Math.round(x) + ',' + Math.round(z))) continue;
      if (!(fl & RFLAG_BRIDGE)) approaches.add(key);
      else if (r.c === 0 && (fl & RFLAG_EXPLICIT) && tier !== 3) deckEnds.set(key, sk(x, z));
    }
    if (!(fl & RFLAG_BRIDGE) || !(fl & RFLAG_EXPLICIT) || r.c > 5 || tier == 3 || r.pts.length < 4) continue;
    const p = r.pts, n = p.length;
    let L = 0; for (let i = 2; i < n; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    const a = sk(p[0], p[1]), z = sk(p[n - 2], p[n - 1]), key = [a, z].sort().join('|') + '|' + Math.round(L);
    pieces.set(key, { a, z, L, ca: !!(fl & RFLAG_CONT0), cz: !!(fl & RFLAG_CONT1), dh: TIER_H[tier] });
  }
}
const adj = new Map(), ground = new Set(), dhMin = new Map(), dhMax = new Map();
const link = (u, v, L) => { (adj.get(u) || adj.set(u, []).get(u)).push([v, L]); };
for (const q of pieces.values()) {
  link(q.a, q.z, q.L); link(q.z, q.a, q.L);
  if (!q.ca) ground.add(q.a); if (!q.cz) ground.add(q.z);
  for (const k of [q.a, q.z]) { dhMin.set(k, Math.min(dhMin.get(k) ?? 99, q.dh)); dhMax.set(k, Math.max(dhMax.get(k) ?? 0, q.dh)); }
}
for (const key of approaches) if (deckEnds.has(key)) ground.add(deckEnds.get(key));
// 여러 출발점 다익스트라 (작은 그래프라 단순 배열 큐)
const dist = new Map(), Q = [];
for (const g of ground) { dist.set(g, 0); Q.push([0, g]); }
while (Q.length) {
  let bi = 0; for (let i = 1; i < Q.length; i++) if (Q[i][0] < Q[bi][0]) bi = i;
  const [d, u] = Q[bi]; Q[bi] = Q[Q.length - 1]; Q.pop();
  if (d > dist.get(u)) continue;
  for (const [v, L] of adj.get(u) || []) if (d + L < (dist.get(v) ?? Infinity)) { dist.set(v, d + L); Q.push([d + L, v]); }
}
const out = {};
// 이음점 높이는 그 점에 닿는 모든 조각이 같은 값을 써야 한다: 거리 상한이 걸리거나, 층이 다른 조각이 만나는 점(13 m 조각과 6.5 m 조각)은
// 낮은 쪽 min(층 높이, G x d)를 적는다. 워커는 이음 끝을 이 값 그대로 쓴다 (조각마다 따로 잡으면 4 ~ 5 m 단이 진다, 염창동 2026-12-12)
for (const [k, d] of [...dist].sort((a, b) => a[0] < b[0] ? -1 : 1)) if (G * d < dhMax.get(k) - .05) out[k] = +Math.min(G * d, dhMin.get(k)).toFixed(2);
const txt = JSON.stringify(out) + '\n';
console.log(`[build-deck-ends] ${pieces.size} explicit deck pieces, ${ground.size} ground ends, ${Object.keys(out).length} end heights capped (grade ${G * 100}%)`);
if (process.argv.includes('--check')) { const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === txt; console.log(same ? '[build-deck-ends] --check: same' : '[build-deck-ends] --check: WOULD CHANGE'); process.exit(same ? 0 : 1); }
fs.writeFileSync(OUT, txt);
