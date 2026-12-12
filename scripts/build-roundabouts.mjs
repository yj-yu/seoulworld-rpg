// 서울 청크의 일방통행 고리 중 지도 간선에서 누락된 짧은 호도 보존한다.
// 좌표는 청크와 같은 0.1 m 단위. 실제 회전교차로 표지가 아닌 형상 기반 추정이다.
import fs from 'node:fs';
import { decodeChunk, RFLAG_ONEWAY, RFLAG_BRIDGE } from '../src/chunk-decode.js';
const dir = new URL('../public/chunks/', import.meta.url);
const file = new URL('../src/traffic/roundabouts.json', import.meta.url);
const { mapRoads } = JSON.parse(fs.readFileSync(new URL('manifest.json', dir)));
const rings = new Map();
const endpoint = (q, end) => end ? q.slice(-2) : q.slice(2, 4);
const same = ([x, z], [a, b]) => Math.hypot(x - a, z - b) < 1.3;
for (const name of fs.readdirSync(dir).sort()) {
  if (!/^c_-?\d+_-?\d+\.bin$/.test(name)) continue;
  const b = fs.readFileSync(new URL(name, dir));
  const graph = new Map();
  for (const { c, w, flags, pts } of decodeChunk(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)).roads) {
    if (c > 2 || !(flags & RFLAG_ONEWAY) || flags & RFLAG_BRIDGE || pts.length < 4) continue;
    const p = Array.from(pts, x => Math.round(x * 10) / 10);
    if (Math.hypot(p[0] - p.at(-2), p[1] - p.at(-1)) > 110) continue;
    const a = p.slice(0, 2).join(), z = p.slice(-2).join();
    if (!graph.has(a)) graph.set(a, []);
    graph.get(a).push({ a, z, road: [c, +w.toFixed(1), ...p] });
  }
  function visit(path) {
    const end = path.at(-1).z, start = path[0].a;
    if (end !== start) {
      if (path.length < 12 && end > start && !path.some(r => r.a === end))
        for (const r of graph.get(end) || []) visit([...path, r]);
      return;
    }
    const p = path.flatMap(r => r.road.slice(2, -2));
    if (p.length < 12) return;
    let x = 0, z = 0, area = 0, len = 0;
    for (let i = 0; i < p.length; i += 2) {
      x += p[i]; z += p[i + 1];
      area += p.at(i - 2) * p[i + 1] - p.at(i - 1) * p[i];
      len += Math.hypot(p.at(i - 2) - p[i], p.at(i - 1) - p[i + 1]);
    }
    // 우측통행 반시계 회전만. 가늘고 긴 분리도로, 사각 블록 제외.
    if (-2 * Math.PI * area < .89 * len * len) return;
    x /= p.length / 2; z /= p.length / 2;
    const radii = [];
    for (let i = 0; i < p.length; i += 2) radii.push(Math.hypot(x - p[i], z - p[i + 1]));
    const radius = len / (2 * Math.PI);
    if (radius < 7 || radius > 55 || Math.min(...radii) < .72 * Math.max(...radii)) return;
    const arcs = path.map(({ road: a }) => {
      const i = mapRoads.findIndex(q => Math.hypot(q[2] - a[2], q[3] - a[3]) < 1.3 &&
        Math.hypot(q.at(-2) - a.at(-2), q.at(-1) - a.at(-1)) < 1.3);
      return [i, ...a];
    });
    if (!arcs.some(a => a[0] >= 0)) return;
    // 고리와 기존 간선을 실제로 잇는 청크의 일방 진입로, 진출로만 보충한다.
    const links = [];
    const onRing = k => path.some(r => r.a === k);
    for (const rows of graph.values()) for (const { a, z, road } of rows) {
      if (onRing(a) === onRing(z)) continue;
      const from = endpoint(road, false), to = endpoint(road, true);
      if (mapRoads.some(q => same(endpoint(q, false), from) && same(endpoint(q, true), to))) continue;
      const outside = onRing(a) ? to : from;
      if (mapRoads.some(q => same(endpoint(q, false), outside) || same(endpoint(q, true), outside))) links.push(road);
    }
    rings.set(start, [Math.round(radius), links, ...arcs]);
  }
  for (const rows of graph.values()) for (const r of rows) visit([r]);
}
const out = JSON.stringify([...rings.values()]) + '\n';
console.log('Seoul roundabouts', rings.size, out.length);
if (process.argv.includes('--check')) {
  if (fs.readFileSync(file, 'utf8') !== out) throw Error('Rebuild with node scripts/build-roundabouts.mjs');
} else fs.writeFileSync(file, out);
