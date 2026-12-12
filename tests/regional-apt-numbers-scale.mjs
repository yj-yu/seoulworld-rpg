// [BLDG-D] gpu-a shots-1213-s 창원 5: 지방 5~9층 판상 동 번호('114동')가 서울 고층과 같은 2.6 m 글자라 너무 컸음
//   src/apt-numbers.js: 30 m 미만 동은 글자 높이 = 동 높이 × 0.085(1.1 ~ 2.6 m), 칸 간격도 같은 배율(sc), 높이 y = top − 4.8 그대로.
//   30 m 이상(서울 kr false 포함)은 sc 없음, 자리 그대로. 런타임 write가 행렬에 sc를 곱함(가로,세로 sc, 두께 1)
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ChunkCollider } from '../src/streamer.js';
import * as an from '../src/apt-numbers.js';

// 판상 동 하나: 60 × 14 m, 높이 h, 가운데 (cx, cz)
const slab = (cx, cz, h) => { const pts = [cx - 30, cz - 7, cx + 30, cz - 7, cx + 30, cz + 7, cx - 30, cz + 7]; return { k: 1, pts, x0: cx - 30, x1: cx + 30, z0: cz - 7, z1: cz + 7, top: h }; };
const H = () => 0, bAt = () => [];
const res = {};
for (const h of [13, 17, 22, 28, 29.9, 30, 45]) {
  const b = slab(100, 100, h), on = an.placeNumbers({ coll: [b], bAt, H, kr: true }), off = an.placeNumbers({ coll: [b], bAt, H, kr: false });
  if (h < 30) {
    assert.ok(on.length >= 8, `${h} m: numbers on both long faces (${on.length})`);
    const sc = Math.max(1.1, Math.min(2.6, h * 0.085)) / 2.6;
    for (const it of on) { assert.ok(Math.abs(it.sc - sc) < 1e-12, `${h} m: sc ${it.sc} = ${sc}`); assert.equal(it.y, h - 4.8, 'height unchanged'); assert.equal(it.r, 300); }
    const glyph = 2.6 * on[0].sc;
    assert.ok(glyph >= 1.1 - 1e-9 && glyph <= 2.6 + 1e-9 && glyph <= Math.max(1.1, h * 0.085) + 1e-9, `${h} m: glyph ${glyph.toFixed(2)} m`);
    // 한 면 글자 간격 = 1.7 × sc
    const face = on.filter(it => it.yaw === on[0].yaw), gap = Math.hypot(face[1].x - face[0].x, face[1].z - face[0].z);
    assert.ok(Math.abs(gap - 1.7 * sc) < 1e-9, `${h} m: spacing ${gap}`);
    assert.equal(off.length, 0, `${h} m: Seoul rule (30 m) skips it`);
    res[h] = +glyph.toFixed(2);
  } else {
    assert.ok(on.length >= 8 && on.every(it => !('sc' in it) && !('r' in it)), `${h} m: no scale above 30 m`);
    assert.deepEqual(on, off, `${h} m: same as Seoul rule`);
    const face = on.filter(it => it.yaw === on[0].yaw);
    assert.ok(Math.abs(Math.hypot(face[1].x - face[0].x, face[1].z - face[0].z) - 1.7) < 1e-9, `${h} m: spacing 1.7`);
    res[h] = 2.6;
  }
}
// 런타임 write: 행렬 열 길이 = sc, sc, 1
{
  const cvs = { getContext: () => new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ({ data: new Uint8ClampedArray(4), width: 1 }), set: (t, k, v) => { t[k] = v; return true; } }), width: 0, height: 0 };
  globalThis.document = { createElement: () => cvs };
  const coll = new ChunkCollider(), lo = slab(100, 100, 17), hi = slab(100, 160, 45);
  coll.setChunk('0,0', [lo, hi]);
  const streamer = { root: { children: [] }, mats: {}, committedCount: 1, hasTerrainAt: () => true, *roadWaysAround() {} };
  const layer = an.createAptNumbers({ scene: new THREE.Scene(), streamer, coll, isLowSpec: () => false, heightAt: H, manifest: { chunks: {} } });
  delete globalThis.document;
  const p = { x: 100, y: 0, z: 130 };
  for (let f = 0; f < 2000 && (f < 5 || layer.busy || !layer.mesh.count); f++) { layer.update(1 / 60, p); await new Promise(r => setImmediate(r)); }
  const M = layer.mesh.instanceMatrix.array, sc = 17 * 0.085 / 2.6;
  let small = 0, big = 0;
  for (let i = 0; i < layer.mesh.count; i++) {
    const o = i * 16, sx = Math.hypot(M[o], M[o + 1], M[o + 2]), sy = Math.hypot(M[o + 4], M[o + 5], M[o + 6]), sz = Math.hypot(M[o + 8], M[o + 9], M[o + 10]), y = M[o + 13];
    assert.ok(Math.abs(sz - 1) < 1e-6, 'depth not scaled');
    if (Math.abs(y - (17 - 4.8)) < 1e-6) { assert.ok(Math.abs(sx - sc) < 1e-6 && Math.abs(sy - sc) < 1e-6, `low slab glyph scaled ${sx} ${sy}`); small++; }
    else { assert.ok(Math.abs(y - (45 - 4.8)) < 1e-6 && Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6, 'tall slab glyph unscaled'); big++; }
  }
  assert.ok(small >= 8 && big >= 8, `runtime draws both (${small}, ${big})`);
  res.runtime = { small, big };
  layer.dispose?.();
}
console.log('[PASS] regional-apt-numbers-scale', JSON.stringify(res));
process.exit(0);
