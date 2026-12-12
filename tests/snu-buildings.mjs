// Check baked campus assets without the source checkout or a GPU.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validateBytes } from 'gltf-validator';

const campus = JSON.parse(fs.readFileSync('public/zones/snu.json'));
const { model, names, sha } = campus.detail;
assert.equal(model, 'zones/snu-buildings.glb');
const bytes = fs.readFileSync('public/' + model);
const result = await validateBytes(bytes);
assert.equal(result.issues.numErrors, 0);
assert.equal(result.issues.numWarnings, 0);
const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
assert.equal(gltf.asset.extras.source, 'yj-yu/gwanak-rpg@' + sha);
assert.ok(gltf.images.length > 10 && gltf.images.every(i => i.bufferView != null));
assert.ok(!gltf.extensionsRequired);
const expected = {
  '60': ['행정관', 21.1, 219.9, 23.41],
  '151': ['미술관', -113.6, -490.8, 14.82],
  '62': ['중앙도서관 본관', 92.8, 303.2, 34.65],
  '62-1': ['관정관', 126.6, 339.2, 41.04],
  '70': ['박물관', 98.2, -266.5, 15.35],
  '103': ['규장각', -73.1, -43.1, 26.33],
};
assert.deepEqual(names.slice().sort(), Object.values(expected).map(row => row[0]).sort());
const bounds = new Map();
for (const node of gltf.nodes) {
  const { dong, at } = node.extras;
  const [, x, z] = expected[dong];
  assert.deepEqual(at, [x, z]);
  assert.ok(!node.matrix && !node.translation && !node.scale && !node.rotation);
  const mesh = gltf.meshes[node.mesh];
  assert.equal(mesh.primitives.length, 1, 'GLTFLoader must keep node extras on each mesh');
  const prim = mesh.primitives[0], pos = gltf.accessors[prim.attributes.POSITION];
  assert.equal(pos.componentType, 5126, 'placeZoneModel needs float coordinates');
  assert.equal(gltf.accessors[prim.indices].componentType, 5123);
  const list = bounds.get(dong) || [];
  list.push(pos);
  bounds.set(dong, list);
}
for (const [dong, [n, x, z, height]] of Object.entries(expected)) {
  assert.equal(campus.buildings.filter(b => b.n === n).length, 1);
  const list = bounds.get(dong);
  for (const [axis, value] of [[0, x], [1, 0], [2, z]]) {
    assert.ok(list.some(p => p.min[axis] <= value) && list.some(p => p.max[axis] >= value), n);
  }
  assert.ok(Math.abs(Math.max(...list.map(p => p.max[1])) - height) < .1, n);
}
console.log('[PASS] SNU detailed buildings', bounds.size, 'meshes', gltf.nodes.length, 'triangles', result.info.totalTriangleCount);
