// 노들섬 보행육교. OSM 중심선(기존 RSTR)의 한강대교 교차점은 유지한다.
// 높이와 양쪽 계단은 시각화용 추정. 차도 위에는 지형 대신 교량 상판 기준으로
// 5 m 순고 + 1.38 m 충돌 두께를 확보하고, 계단은 도로와 건물 사이로 내린다.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function nodeulFootbridge(items, ht) {
  const river = JSON.parse(fs.readFileSync(new URL('../public/data/han-river.json', import.meta.url)));
  const [, , x0, z0, ux, uz, , , road] = river.packed[river.bridges.findIndex(b => b[0] === '한강대교')];
  const pt = (s, l) => [x0 + ux * s - uz * l, z0 + uz * s + ux * l].map(v => Math.round(v * 10) / 10);
  const [cx, cz] = pt(498, 0);
  const deck = items.find(d => d.type === 0 && d.P.some(([x,z]) => Math.hypot(x - cx, z - cz) < 70));
  if (!deck) throw Error('Nodeul footbridge missing');
  const stairs = [deck.P[0], deck.P.at(-1)].map(([x,z]) => items.find(d => d.type === 1 && Math.hypot(d.P[0][0] - x, d.P[0][1] - z) < .5));
  const y = road + 6.4;
  // 동측은 확장한 차도 가장자리(+30.5)와 기존 건물 벽(+35.2) 사이 4.7 m가 남는다.
  Object.assign(deck, { P: [pt(497, -30), pt(499, 32.4)], Y: [y,y], w: 4.2 });
  for (const [i, sign] of [-1,1].entries()) {
    const s = 497 + i * 2, edge = deck.P[i];
    const side = i ? 33 : 32;
    const base = pt(s - 29, sign * (i ? side : 42));
    const g = ht(...base);
    // 각 3분의 1 높이마다 1.5 m 계단참, 꺾이는 곳에 평평한 착지대.
    stairs[i].P = [edge, pt(s, sign * side)];
    stairs[i].Y = [y,y];
    for (const d of [9, 10.5, 18.5, 20, 29]) {
      stairs[i].P.push(pt(s - d, sign * (side + (i ? 0 : 10 * d / 29))));
      stairs[i].Y.push(y + (g - y) * (d < 11 ? 1 : d < 21 ? 2 : 3) / 3);
    }
  }
}

// 원본 Overture 파일 없이도 현재 구조물 파일을 갱신한다. 항목 순서와 이름 부록은 보존.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { heightAt } = await import('./bake-props.mjs');
  const file = new URL('../public/data/road-structures.bin', import.meta.url), buf = fs.readFileSync(file);
  const items = [];
  let off = 8;
  for (let i = 0; i < buf.readUInt32LE(4); i++) {
    const type = buf[off], w = buf[off+1] / 10, n = buf.readUInt16LE(off+2), P = [], Y = [];
    off += 4;
    for (let j = 0; j < n; j++, off += 10) {
      P.push([buf.readInt32LE(off)/10, buf.readInt32LE(off+4)/10]);
      Y.push(buf.readInt16LE(off+8)/10);
    }
    items.push({type,w,P,Y});
  }
  nodeulFootbridge(items, heightAt);
  const parts = items.map(({type,w,P,Y}) => {
    const b = Buffer.alloc(4 + P.length * 10);
    b[0] = type; b[1] = Math.round(w * 10); b.writeUInt16LE(P.length, 2);
    P.forEach(([x,z], i) => {
      b.writeInt32LE(Math.round(x*10), 4+i*10); b.writeInt32LE(Math.round(z*10), 8+i*10); b.writeInt16LE(Math.round(Y[i]*10), 12+i*10);
    });
    return b;
  });
  const out = Buffer.concat([buf.subarray(0,8), ...parts, buf.subarray(off)]);
  if (!out.equals(buf)) {
    if (process.argv.includes('--check')) throw Error('Rebuild Nodeul footbridge');
    fs.writeFileSync(file,out);
  }
}
