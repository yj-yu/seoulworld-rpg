// 왕십리역. 중심은 data/transit/wikidata-seoul-stations.csv Q17184.
// 선상역사 축은 public/rail/s_1_0.json의 남북 단절부를 잇는다. 건물 외관과 치수는 추정.
import { SEOUL_TOP15_META, localFrame } from '../index.js';

export function buildWangsimniStation(A) {
  const { ry, coll } = SEOUL_TOP15_META.find(e => e.id === 'wangsimni-station');
  const { P, V, box } = localFrame(A, ry);
  const silver = 0xd7e0e3, blue = 0x85b5c9, cream = 0xe3daca, gold = 0xffcf86;
  const slab = (mat, x, y, z, w, h, d, color) => {
    const [a, b] = P(x, z);
    A.box(mat, a, y, b, w, h, d, ry, color, 0, 0, true);
  };
  // 지상부 네 날개 사이로 선로와 지하철 12, 13번 출구를 잇는 동서 보행 통로를 비운다.
  for (const [l, r, b, t] of coll) {
    const x = (l + r) / 2, z = (b + t) / 2;
    box('glass', x, -4, z, r - l, 13, t - b, blue, 2, 4);
    box('stone', x, -4.2, z, r - l + .15, 4, t - b + .1, 0x66727c);
    for (let i = b + 1; i < t; i += 8) box('stone', x, -4, i, r - l + .4, 13, .8, cream);
  }
  slab('metal', -5, 9, -14, 65, 1.2, 221, 0x87989f);
  for (let z = -119; z < 95; z += 10) {
    slab('metal', -3.5, 8.3, z, 47, .7, .7, silver);
    slab('glow', -3.5, 8.12, z, 43, .18, .38, gold);
  }
  // 역 양 끝, 선로 쪽으로 내민 승강장 지붕. 움직이는 열차의 공간에 기둥을 세우지 않는다.
  for (const [s, z, length] of [[-1, -124, 38], [1, 96, 31]]) {
    const center = z + s * length / 2;
    slab('metal', -3.5, 8.6, center, 46, .55, length, silver);
    for (const x of [-24, -10, 3, 17]) {
      A.beam('metal', ...V(x, 16, z), ...V(x, 9.3, z + s * (length - 3)), .28, silver);
      slab('metal', x, 8.05, center, .65, .55, length, 0x657787);
      slab('glow', x, 7.94, center, .26, .11, length - 1, gold);
    }
    for (const x of [-17, -3.5, 10]) box('glass', x, 9.15, center, 4, .24, length - 2, blue, 2, 1);
  }
  // 두 상부 동의 석재 연속 띠, 외부 수직 차양, 옥상 설비 가림벽.
  for (const [z, d, h] of [[-78, 92, 31], [52, 88, 29]]) {
    box('glass', -5, 10.2, z, 64, 15.8, d, blue, 2.4, 3.95);
    for (const y of [14, 18, 22, 25.9]) slab('stone', -5, y, z, 65.2, y > 25 ? 1 : .46, d + .6, cream);
    box('stone', -5, 26.9, z, 59, h - 26.9, d - 5, 0xb6afa5);
    box('metal', -5, h, z, 60, .35, d - 4, silver);
    // 지붕 위 긴 채광창과 환기탑을 낮은 파라펫으로 감싼다.
    for (const s of [-1, 1]) {
      box('stone', -5 + s * 29.6, h + .35, z, .5, .85, d - 4, cream);
      box('glass', -5 + s * 14, h + .35, z, 6, .48, d - 18, blue, 2, 1);
      for (let j = -3; j <= 3; j++) box('metal', -5 + s * 14, h + .35, z + j * 10, 6.5, .56, .32, silver);
      for (let i = 2; i < d; i += 6) box('metal', -5 + s * 32.6, 10, z - d / 2 + i, .56, 16.9, .32, silver);
      box('glow', -5 + s * 32.87, 25.96, z, .32, .28, d, gold);
    }
  }
  // 중앙 유리 홀과 완만한 배럴 볼트. 양쪽 입면은 같은 곡선을 따른다.
  box('glass', -5, 10.2, -12, 66, 16.8, 40, 0x649cb7, 2, 4.2);
  const arch = i => 36 - i * i * .09;
  for (let i = -10; i < 10; i++) {
    const z = -12 + i * 2, a = arch(i), b = arch(i + 1);
    A.b.glass.pushQuad(...V(-38, a, z), ...V(-38, b, z + 2), ...V(28, b, z + 2), ...V(28, a, z), ...A.rgb(blue), .25, 5);
    for (const s of [-1, 1]) {
      const x = -5 + s * 33;
      A.b.glass.pushQuad(...V(x, 27, z + 1 + s), ...V(x, 27, z + 1 - s),
        ...V(x, s > 0 ? a : b, z + 1 - s), ...V(x, s > 0 ? b : a, z + 1 + s), ...A.rgb(blue), .25, .48);
      box('metal', x, 10.2, z, .52, a - 10.2, .18, silver);
      A.beam('metal', ...V(x, a, z), ...V(x, b, z + 2), .65, silver);
      A.beam('glow', ...V(x + s * .76, a, z), ...V(x + s * .76, b, z + 2), .32, gold);
    }
    if (!(i % 2)) box('metal', -5, a - .1, z, 66, .28, .3, silver);
  }
  // 겹차양, 보행 통로 옆 자동문.
  for (const s of [-1, 1]) {
    const x = -5 + s * 33;
    for (const [y, w] of [[7.3, 6], [11.5, 3.8]]) {
      slab('metal', x + s * w / 2, y, -13, w + 2, .55, 37, silver);
      slab('glow', x + s * (w + 1), y - .12, -13, .45, .41, 36, gold);
      for (let z = -29; z < 4; z += 4) A.beam('metal', ...V(x, y - 1.8, z), ...V(x + s * w, y, z), .2, silver);
    }
    for (const z of [-30, 4]) {
      box('glow', x - s * .7, -2, z + (z < 0 ? 2.65 : -2.65), .36, 7.5, .28, gold);
      box('glass', x - s * 1.48, -3, z, 1.6, 8.5, 5.4, 0xb4dce6, 1.35, 4.25);
      box('glow', x - s * .65, 5.5, z, .32, .48, 5.4, gold);
      for (const i of [-2.7, 0, 2.7]) box('metal', x - s * 1.1, -3, z + i, 1, 8.5, .12, silver);
    }
  }
}
