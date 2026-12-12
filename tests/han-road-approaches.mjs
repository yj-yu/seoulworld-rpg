// 원본 일방통행과 차도 폭을 적용해 양쪽 강변에서 실제로 이어지는 경로를 찾는다.
// 수면 위에 남은 간선만 검사하면 양방향이 모두 삭제된 교량도 통과할 수 있다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HAN_RIVER } from '../scripts/lib/han-river.mjs';
import { pushBridgeWalls, HAN_BRIDGE_PROFILES, bridgeSurfaceAt, offsetAt } from '../src/han-geo.js';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { buildRoadGraph } from '../src/traffic/index.js';

const json = file => JSON.parse(fs.readFileSync(new URL('../public/' + file, import.meta.url)));
setTrafficMeta(json('data/traffic-meta.json'));
const { mapRoads, places, zones, mapOW, mapW } = json('chunks/manifest.json');
const { edges, nodes } = buildRoadGraph(mapRoads, places, zones, mapOW, mapW);
const incoming = nodes.map(() => []);
for (const e of edges) incoming[e.v].push(e.id);

for (const name of ['동호대교', '양화대교', '청담대교', '한강대교']) {
  const b = HAN_BRIDGE_PROFILES[HAN_RIVER.bridges.findIndex(row => row[0] === name)];
  const deck = b.decks[0], middle = (b.sw0 + b.sw1) / 2;
  const along = (x, z) => (x - b.x1) * b.ux + (z - b.z1) * b.uz;
  const across = (x, z) => (z - b.z1) * b.ux - (x - b.x1) * b.uz;

  // 가운데를 지나는 간선에서 양쪽 접속부 바깥 80m까지 추적한다. 역주행과 유턴은 제외.
  function pathToBank(start, direction, forward) {
    const sign = forward ? direction : -direction;
    const bank = sign > 0 ? deck.sB : deck.sA;
    const queue = [start], previous = new Map([[start, null]]);
    for (const e of queue) {
      const id = forward ? e.v : e.u;
      const [x, z] = nodes[id];
      if (sign * (along(x, z) - bank) >= 80) {
        const path = [];
        for (let p = e; p; p = previous.get(p)) path.push(p);
        return path;
      }
      if (Math.abs(across(x, z)) > 500 || sign * (along(x, z) - middle) < 0) continue;
      for (const j of forward ? nodes[id][3] : incoming[id]) {
        const next = edges[j];
        if (previous.has(next)) continue;
        const a = forward ? e : next, c = forward ? next : e;
        if (a.dx1 * c.dx0 + a.dz1 * c.dz0 < -0.5) continue;
        previous.set(next, e);
        queue.push(next);
      }
    }
    return null;
  }

  for (const dir of [1, -1]) {
    const label = name + (dir > 0 ? ' 북행' : ' 남행');
    const crossing = edges.find(e => {
      if (!e.bridge) return false;
      const p = e.pts;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const a = along(p[i], p[i + 1]), c = along(p[i + 2], p[i + 3]);
        if (dir * (middle - a) < 0 || dir * (c - middle) <= 0) continue;
        const f = (middle - a) / (c - a);
        const x = p[i] + f * (p[i + 2] - p[i]), z = p[i + 1] + f * (p[i + 3] - p[i + 1]);
        if (Math.abs(across(x, z)) < b.w && bridgeSurfaceAt(x, z, 0) !== null) return true;
      }
      return false;
    });
    assert.ok(crossing, label + ' 중앙 횡단 간선 누락');
    const entry = pathToBank(crossing, dir, false), exit = pathToBank(crossing, dir, true);
    assert.ok(entry, label + ' 진입로 단절');
    assert.ok(exit, label + ' 진출로 단절');
    // mapW 기준 등간격 차로에서 폭 2m 승용차의 양끝과 중앙분리대, 난간 간격을 1m마다 검사.
    let clearance = Infinity;
    for (const e of new Set([...entry, ...exit])) {
      const p = e.pts, lanes = Math.max(1, Math.min(4, Math.round(e.w / 3.4)));
      const reach = e.w * (1 - 1 / lanes) / 2 + 1;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz)));
        for (let k = 0; k <= steps; k++) {
          const x = p[i] + dx * k / steps, z = p[i + 1] + dz * k / steps;
          const s = along(x, z);
          if (s < b.sw0 || s > b.sw1) continue;
          const side = dir * (across(x, z) - offsetAt(b.curve, s));
          clearance = Math.min(clearance, side - reach - (deck.med ? 0.28 : 0), deck.w / 2 - side - reach);
        }
      }
    }
    assert.ok(Number.isFinite(clearance) && clearance > 0, label + ' 차로 여유 ' + clearance);
    console.log('PASS', label, clearance.toFixed(2) + 'm');
  }
}

// Both surveyed links should pass through openings in the physical divider.
for (const [x,z] of [[-1670,5366],[-1708,5491]]) {
  assert.ok(edges.some(e=>e.pts[0]===x && e.pts[1]===z && e.w>=11), "keep main lanes");
  const turn = edges.find(e=>e.pts[0]===x && e.pts[1]===z && e.w<5);
  assert.ok(turn && turn.ow && turn.bridge);
  const p = turn.pts;
  for (let i=2;i<p.length;i+=2) for(let k=0;k<=20;k++) {
    const pos={x:p[i-2]+k*(p[i]-p[i-2])/20,z:p[i-1]+k*(p[i+1]-p[i-1])/20};
    const h=bridgeSurfaceAt(pos.x,pos.z,0);
    assert.ok(h && !pushBridgeWalls(pos,1.7,h+.6,{}),'Nodeul turn blocked');
  }
}
