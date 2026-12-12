import assert from 'node:assert/strict';
import manifest from '../public/chunks/manifest.json' with { type: 'json' };
import rings from '../src/traffic/roundabouts.json' with { type: 'json' };
import { buildRoadGraph, turnOf, viaductEdges } from '../src/traffic/index.js';

const deck = { c: 0, w: 10, o: 1, pts: [[0, 0], [10, 0], [20, 0]], ys: [10, 11, 12] };
const [forward, wrongWay] = viaductEdges(deck);
assert.equal(wrongWay, undefined);
assert.equal(forward.ow, 1);
assert.equal(turnOf(forward, forward), 0, 'negative graph IDs must not signal a U-turn');
const both = viaductEdges({ ...deck, o: 0 });
assert.equal(both.length, 2);
assert.deepEqual([...both[1].ys], [12, 11, 10]);
assert.equal(both[1].dx0, -1);

const { mapRoads, mapOW, mapW } = manifest;
const { edges, nodes } = buildRoadGraph(mapRoads, [], [], mapOW, mapW);
const seen = new Set(), entries = new Set(edges.filter(e => !e.ring).map(e => e.v));
let count = 0;
for (const first of edges) {
  if (!first.ring || seen.has(first)) continue;
  let e = first, incoming = false, outgoing = false, area = 0;
  do {
    assert.ok(!seen.has(e), 'no repeated arc before closing');
    seen.add(e);
    assert.equal(e.ow, 1);
    const p = e.pts;
    for (let j = 2; j < p.length; j += 2) area += p[j - 2] * p[j + 1] - p[j] * p[j - 1];
    const next = nodes[e.v][3].map(i => edges[i]);
    incoming ||= entries.has(e.u);
    outgoing ||= next.some(n => !n.ring);
    const arcs = next.filter(n => n.ring);
    assert.equal(arcs.length, 1);
    assert.equal(turnOf(e, arcs[0]), 0);
    e = arcs[0];
  } while (e !== first);
  assert.ok(area < 0 && incoming && outgoing, 'counterclockwise ring with entry and exit');
  count++;
}
assert.equal(count, rings.length);
assert.ok(count >= 9);
assert.equal(seen.size, rings.reduce((n, r) => n + r.length - 2, 0));
assert.equal(buildRoadGraph([[1, 8, 0, 0, 50, 0]]).edges.length, 2);
console.log('PASS', count, 'roundabouts,', seen.size, 'arcs, deck direction and turns');
