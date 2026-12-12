// 학교,운동장 지면 위성 분류(scripts/build-korea-school-grounds.py, public/korea/sg_*.bin)와 korea-stream 반영 점검.
// 청주 청석고,원봉중 운동장은 실제로 마사토 흙이므로 흙 점이 1 ha 넘게 있어야 하고, 목록의 모든 타일이 읽혀야 한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';

const atlas = JSON.parse(fs.readFileSync('public/data/korea-atlas.json', 'utf8'));
const O = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8')).origin;
const st = atlas.sgTiles;
assert.ok(Array.isArray(st) && st.length >= 400 && st.length % 2 === 0, 'sgTiles listed');
const load = (gx, gz) => {
  const u8 = zlib.inflateRawSync(fs.readFileSync(`public/korea/sg_${gx}_${gz}.bin`));
  const dv = new DataView(u8.buffer, u8.byteOffset);
  assert.equal(dv.getUint32(0, true), 0x47534b53, 'magic SKSG');
  assert.equal(dv.getUint16(4, true), 1600); assert.equal(dv.getUint16(6, true), 10);
  assert.equal(u8.length, 8 + 1600 * 1600);
  return u8;
};
let bytes = 0;
for (let i = 0; i < st.length; i += 2) bytes += fs.statSync(`public/korea/sg_${st[i]}_${st[i + 1]}.bin`).size;
assert.ok(bytes < 14e6, `sg tiles total ${bytes} B`);
const files = fs.readdirSync('public/korea').filter(f => f.startsWith('sg_'));
assert.equal(files.length, st.length / 2, 'no unlisted sg tiles');

// 청석고,원봉중 (청주 상당구): 반경 350 m 안 흙(1) 점 수
const x = (127.5035 - O.lon) * O.kx, z = -(36.6145 - O.lat) * O.kz;
const counts = new Array(11).fill(0), cache = new Map();
for (let wz = Math.round((z - 350) / 10) * 10; wz <= z + 350; wz += 10) for (let wx = Math.round((x - 350) / 10) * 10; wx <= x + 350; wx += 10) {
  if (Math.hypot(wx - x, wz - z) > 350) continue;
  const gx = Math.floor(wx / 16000), gz = Math.floor(wz / 16000), k = gx + '_' + gz;
  if (!cache.has(k)) cache.set(k, load(gx, gz));
  counts[cache.get(k)[8 + ((wz - gz * 16000) / 10) * 1600 + (wx - gx * 16000) / 10]]++;
}
assert.ok(counts[1] >= 150, `Cheongseok/Wonbong dirt points ${counts}`);
assert.ok(counts[1] > counts[2] + counts[3], 'school fields there are mostly dirt, not green');

// korea-stream: 위성 분류가 지도 학교,운동장 구역 뒤에 덮어쓰고, 흙은 cover 4(마사토)로 그린다
const src = fs.readFileSync('src/korea-stream.js', 'utf8');
assert.match(src, /const SG_COV = \[0, 4, 2, 5, 0, 13, 14, 6, 2, 12, 15\]/);
const cf = fs.readFileSync('src/chunk-format.js', 'utf8');
assert.match(cf, /\/\/ 13 육상 트랙/); assert.match(cf, /\/\/ 14 노천 주차장/);
assert.match(src, /korea\/sg_\$\{mk\}\.bin/);
assert.match(src, /if \(!mvts\.length\) sgApply\(\)/);
assert.match(src, /if \(v >= 20\) cover\[q\] = v - 4; else if \(v !== 8 && v !== 10\) cover\[q\] = SG_COV\[v\]; else if \(!cover\[q\]\) \{ cover\[q\] = SG_COV\[v\]; sgG\[q\] = 1; \}/);
assert.match(src, /if \(sgG\[q\]\) \{/, 'built-up green kept off roads');
console.log('korea-school-grounds ok', counts, (bytes / 1e6).toFixed(2) + ' MB');

// 주차 칸 방향 색: 물 판정(b - max(r, g) >= 0.004, 지터 1.08배 포함)에 안 걸리고, 아스팔트 표지(어둡고 b >= r)는 유지
const { COVER_COL } = await import('../src/chunk-format.js');
assert.equal(COVER_COL.length, 32);
for (let c = 14; c < 32; c++) if (c !== 15) {
  const [r, g, b] = COVER_COL[c].map(v => v * 1.08);
  assert.ok(b - Math.max(r, g) < 0.004, `cover ${c} not water`); assert.ok(b >= r && Math.max(r, g, b) < 0.152 * 1.08 + 0.01, `cover ${c} asphalt marker`);
}
const sh = fs.readFileSync('public/data/streamer-shaders.json', 'utf8');
assert.ok(sh.includes('pT=clamp((pR-1.001)/.02,0.,1.)') && sh.includes('step(1.0005,pR)'), 'stall direction decode matches COVER_COL');
