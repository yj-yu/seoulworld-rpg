#!/usr/bin/env node
/**
 * build-tower-names.mjs, 고층 건물 꼭대기 이름 글자 → public/data/tower-names.json
 *   입력: raw/overture/tower-names.json (scripts/fetch-overture-tower-names.py, OSM 건물 이름, 높이 45 m 또는 15층 이상, ODbL).
 *   아파트 동(class apartments, 숫자,'N동' 이름)과 이름 없는 일반 명칭(본관 등)은 뺀다. 괄호,'A동' 꼬리는 지운다.
 *   대표점이 든 청크 건물(높이 40 m 이상) 풋프린트를 최소 외접 사각형으로 바꾼다. 건물 안에 옥상 간판 후보 상호(src/signs.js TOP_RE)가 있으면 겹치지 않게 뺀다.
 *   런타임(public/props-ext/sign-extras.js createTowerNames)이 넓은 벽 꼭대기 아래에 이름을 그린다. 실제 간판 글자,위치,색이 아닌 추정(estimated), 이름만 데이터.
 *   항목: [cx, cz, ux, uz, a(긴 축 반길이), b(짧은 축 반폭), h, "이름"]
 * 사용: node scripts/build-tower-names.mjs [--check]
 */
import fs from 'node:fs';
import path from 'node:path';
import { decodeChunk } from '../src/chunk-decode.js';

const ROOT = path.resolve(import.meta.dirname, '..'), RAW = path.join(ROOT, 'raw/overture/tower-names.json'), OUT = path.join(ROOT, 'public/data/tower-names.json');
if (!fs.existsSync(RAW)) { console.log('[tower-names] raw/overture/tower-names.json 없음, python3 scripts/fetch-overture-tower-names.py 먼저 (건너뜀)'); process.exit(0); }
const O = { lat: 37.5665, lon: 126.978, kx: 88237.38064104556, kz: 110950 };
const cache = new Map(), chunk = k => { if (!cache.has(k)) { const f = path.join(ROOT, `public/chunks/c_${k}.bin`); cache.set(k, fs.existsSync(f) ? decodeChunk(new Uint8Array(fs.readFileSync(f)).buffer) : null); } return cache.get(k); };
const pip = (x, z, p) => { let c = false; for (let i = 0, n = p.length / 2, j = n - 1; i < n; j = i++) { const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;
const TOP_RE = /(병원|호텔|빌딩|타워|프라자|플라자|웨딩홀|백화점|증권|컨벤션|교회)$|^.{2,4}은행$/;
const signs = new Map(), signsOf = k => { if (!signs.has(k)) { const f = path.join(ROOT, `public/chunks/s_${k}.json`); signs.set(k, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).filter(s => TOP_RE.test(s[4] || '')) : []); } return signs.get(k); };
const GENERIC = /^(본관|별관|신관|구관|본동|별동|현대|주차장|기숙사|연구동|업무동|판매동)$/;
const clean = n => n.replace(/\s*\([^)]*\)/g, '').replace(/\s*[A-Z0-9]{1,2}\s?동$/, '').replace(/([가-힣])\s?[A-Z]$/, '$1').replace(/\s+/g, ' ').trim();
const out = [], seen = new Set(); let miss = 0, small = 0, skip = 0, dupSign = 0;
for (const d of JSON.parse(fs.readFileSync(RAW, 'utf8')).rows.sort((a, b) => a.id < b.id ? -1 : 1)) {
  if (d.cls === 'apartments' || /아파트/.test(d.name) || /^[0-9]+\s?동?$/.test(d.name)) { skip++; continue; }
  const name = clean(d.ko || d.name);
  if (name.length < 2 || [...name].length > 12 || GENERIC.test(name) || /^[0-9A-Z\s-]+동?$/.test(name)) { skip++; continue; }
  const x = (d.lon - O.lon) * O.kx, z = -(d.lat - O.lat) * O.kz, ch = chunk(Math.floor(x / 500) + '_' + Math.floor(z / 500));
  const b = ch?.buildings.find(q => pip(x, z, q.pts));
  if (!b) { miss++; continue; }
  const p = b.pts, n = p.length / 2; let best = null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ex = p[j * 2] - p[i * 2], ez = p[j * 2 + 1] - p[i * 2 + 1], L = Math.hypot(ex, ez); if (L < .5) continue;
    const ux = ex / L, uz = ez / L; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (let k = 0; k < n; k++) { const a = p[k * 2] * ux + p[k * 2 + 1] * uz, c = -p[k * 2] * uz + p[k * 2 + 1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, c); b1 = Math.max(b1, c); }
    const A = (a1 - a0) * (b1 - b0); if (!best || A < best.A) best = { A, ux, uz, a0, a1, b0, b1 };
  }
  let { ux, uz, a0, a1, b0, b1 } = best;
  if (a1 - a0 < b1 - b0) { [ux, uz] = [-uz, ux]; [a0, a1, b0, b1] = [b0, b1, -a1, -a0]; }
  // The dedicated facade already carries the open rooftop sign.
  if (Math.hypot(x + 2282, z - 9493) < 30 && name === '에그옐로우') continue;
  if (b.h < 40 || b1 - b0 < 10) { small++; continue; }
  if (signsOf(Math.floor(x / 500) + '_' + Math.floor(z / 500)).some(s => pip(s[0], s[1], b.pts))) { dupSign++; continue; }
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2, cx = ca * ux - cb * uz, cz = ca * uz + cb * ux, key = (cx | 0) + ',' + (cz | 0);
  if (seen.has(key)) continue; seen.add(key);
  out.push([r1(cx), r1(cz), r3(ux), r3(uz), r1((a1 - a0) / 2), r1((b1 - b0) / 2), r1(b.h), name]);
}
const txt = JSON.stringify(out) + '\n';
if (process.argv.includes('--check')) { const same = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === txt; console.log(`[tower-names] ${out.length} ${same ? '같음' : '다름'}`); process.exit(same ? 0 : 1); }
fs.writeFileSync(OUT, txt);
console.log(`[tower-names] 건물 이름 ${out.length}개 (뺌 ${skip}, 청크 건물 못 찾음 ${miss}, 낮거나 좁음 ${small}, 옥상 간판과 겹침 ${dupSign}) → ${path.relative(ROOT, OUT)} ${txt.length} B`);
