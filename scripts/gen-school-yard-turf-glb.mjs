#!/usr/bin/env node
/**
 * gen-school-yard-turf-glb.mjs, public/models/school-yard.glb(마사토 운동장 판)를 복사해 윗면 흙색만 인조잔디 초록으로 바꾼
 *   public/models/school-yard-turf.glb를 만든다. 흰 트랙,선, 조회대,골대 색과 모양은 그대로(정점색 COLOR_0, float VEC3, 선형 색).
 *   Sentinel-2 위성 분류에서 운동장이 인조잔디로 나온 서울 학교에 쓴다(scripts/bake-school-yard.mjs).
 * 사용: node scripts/gen-school-yard-turf-glb.mjs [--check]
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..'), SRC = path.join(ROOT, 'public/models/school-yard.glb'), OUT = path.join(ROOT, 'public/models/school-yard-turf.glb');
const DIRT_TOP = [0.509, 0.342, 0.178], TURF = [0.052, 0.17, 0.045]; // 인조잔디 sRGB 약 (64, 115, 60)
const b = Buffer.from(fs.readFileSync(SRC)), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl)), bin = 20 + jl + 8;
const a = j.accessors[j.meshes[0].primitives[0].attributes.COLOR_0], bv = j.bufferViews[a.bufferView];
if (a.componentType !== 5126 || a.type !== 'VEC3') throw new Error('school-yard.glb COLOR_0 is not float VEC3');
const st = bv.byteStride || 12, off = bin + (bv.byteOffset || 0) + (a.byteOffset || 0);
let n = 0;
for (let i = 0; i < a.count; i++) {
  const o = off + i * st, c = [0, 1, 2].map(k => b.readFloatLE(o + k * 4));
  if (c.every((v, k) => Math.abs(v - DIRT_TOP[k]) < 2e-3)) { TURF.forEach((v, k) => b.writeFloatLE(v, o + k * 4)); n++; }
}
if (!n) throw new Error('dirt top colour not found');
if (process.argv.includes('--check')) { const same = fs.existsSync(OUT) && Buffer.compare(fs.readFileSync(OUT), b) === 0; console.log(`[school-yard-turf] ${same ? 'up to date' : 'differs'}`); process.exit(same ? 0 : 1); }
fs.writeFileSync(OUT, b);
console.log(`[school-yard-turf] ${OUT} ${n} top vertices recoloured, ${b.length} B`);
