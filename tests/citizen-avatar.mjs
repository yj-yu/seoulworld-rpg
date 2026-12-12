// Shared identity through instanced crowd, near avatar and possession. No browser or network.
import * as THREE from 'three';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { citizenAvatar, lookFor } from '../public/npc/citizen-avatar.js';
import { createNearAvatars } from '../public/npc/npc-avatars.js';
import { setNpcTemplates, pickCitizenArchetype, hashString, realHs } from '../public/npc/core.js';
import { ARCH, WIDTH, baseHeight, heightScale, packLin } from '../public/avatar/look.js';
const data = path => JSON.parse(fs.readFileSync(new URL('../public/data/' + path, import.meta.url)));
setNpcTemplates(data('npc/templates.json'));
const citizens = data('npc/seoul-citizens.json').citizens;
const ui = data('world-static.json').avatarUi, meta = data('avatar-meta.json').style;
const faces = new Set();
for (const n of citizens) {
  const arch = pickCitizenArchetype(n), seed = hashString(n.uuid), h = realHs(n, seed, 1.68) * 1.68;
  const q = lookFor(n, arch, seed, h), p = q.avatar;
  assert.deepEqual(p, citizenAvatar(n));
  assert.deepEqual([p.body, p.head, p.top, p.legs, p.feet], ARCH[arch]);
  assert.equal(q.wf, WIDTH[p.bw + 2]);
  assert.ok(Math.abs(baseHeight(p.body) * heightScale(p) - h) < 1e-6);
  assert.equal(q.c, parseInt(p.colors.top.slice(1), 16));
  assert.deepEqual(q.lk, [packLin(p.colors.skin), packLin(p.colors.hair), (p.acc.glasses ? -1 : 1) * packLin(p.colors.bottom)]);
  for (const k of ['face', 'brow', 'cheek', 'mouth']) assert.ok(ui[k + 's'][p[k]]);
  assert.ok(meta.faceShape[p.fs] && meta.noseShape[p.ns] != null);
  faces.add([p.face, p.brow, p.cheek, p.mouth, p.fs, p.ns].join('.'));
}
assert.ok(faces.size > 100);
assert.equal(heightScale({ body: 'm', ht: -2 }), .92);
assert.equal(heightScale({ body: 'f', ht: 2, heightM: Infinity }), 1.08);

const scene = new THREE.Scene(), mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
const a = citizens.slice(0, 2).map((npc, i) => ({
  npc, avatar: citizenAvatar(npc), x: i + 1, z: 0, yaw: .7, _gy: 3, gaitSpeed: 1.3, arch: pickCitizenArchetype(npc), _idx: i,
}));
const queue = [];
let disposed = 0;
globalThis.__game = { avatar: { makeDouble(profile) {
  const obj = new THREE.Group();
  obj.scale.set(1.2, 1, 1.2);
  obj.position.y = .03;
  return new Promise(resolve => queue.push(() => resolve({
    profile, obj, step(dt, v, clip, source) { assert.equal(profile, source.avatar); assert.equal(v, source.gaitSpeed); },
    dispose() { disposed++; obj.removeFromParent(); },
  })));
} } };
const slots = new Map(a.map(person => [person.arch, { m: mesh }]));
const near = createNearAvatars({ scene, THREE, low: true, slots });
const tick = selected => {
  for (const item of a) mesh.setMatrixAt(item._idx, new THREE.Matrix4());
  near.step(.05, a, 0, 0, selected);
  for (const item of a) assert.equal(mesh.instanceMatrix.array[16 * item._idx], item._av ? 0 : 1, 'only the current avatar is hidden in the crowd');
  assert.equal(scene.children.filter(c => c.visible).length, near.count);
  assert.ok(near.count <= 1);
};
tick(); tick(); assert.equal(queue.length, 1); assert.equal(near.count, 0);
queue.shift()(); await Promise.resolve(); tick();
assert.equal(a[0]._av, 1);
assert.equal(scene.children[0].position.y, 3.03);
assert.equal(scene.children[0].scale.x, 1.2);
a[1].x = .8;
tick(); assert.equal(a[0]._av, 1, 'stable at distance ties');
tick(a[1].npc.uuid); assert.equal(near.count, 0);
queue.shift()(); await Promise.resolve(); tick(a[1].npc.uuid);
assert.equal(a[1]._av, 1);
a[1].sit = true; tick(); assert.equal(a[0]._av, 1); assert.equal(a[1]._av, 0);
a[0].ph = true; a[0].wt = 6; tick(); assert.equal(a[0]._av, 1, 'phone uses shared avatar');
a[0].ph = false; a[0].avatar = { ...a[0].avatar, face: 8 };
tick(); tick(); assert.equal(queue.length, 1);
near.dispose(); queue.shift()(); await Promise.resolve();
assert.equal(disposed, 3); assert.equal(scene.children.length, 0);
console.log('[PASS] shared avatar profiles', citizens.length, 'citizens,', faces.size, 'face combinations, same-frame swap and disposal');

// Use the actual avatar manager and all nine sets of GLBs. Only DOM, file loading and GPU rendering are stubbed.
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeGeo, getSh, lruG } from '../src/streamer.js';
const element = () => ({ style: {}, classList: { toggle() {} }, querySelector: element, remove() {}, appendChild() {}, addEventListener() {} });
globalThis.document = { getElementById: element, body: element(), head: element(), createElement: element };
const read = p => fs.readFileSync(new URL('../public/' + p, import.meta.url));
globalThis.fetch = async p => new Response(read(p));
class FileLoader extends GLTFLoader {
  async loadAsync(p) {
    const b = read(p);
    return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '');
  }
}
globalThis.__koopLib = { THREE, GLTFLoader: FileLoader, lruG, getSh, makeGeo, ldJ: () => null, mkEl: element };
const AV = await import('../public/avatar/avatar.js');
await AV.loadAvatarMeta();
AV.setAvatarUi(ui);
const skins = { casual: new THREE.Group() }, mgr = AV.createAvatarManager({ st: {}, skins });
assert.ok(await mgr.ensureReady());
const defaultProfile = mgr.profile;
const boneScale = root => root.getObjectByName('Head').scale.toArray();
assert.deepEqual(boneScale(skins.casual.children.at(-1)), [1, 1, 1]);
for (const hs of [-2, 0, 2]) {
  const custom = { ...defaultProfile, hs };
  assert.ok(await mgr.apply(custom, false));
  const twin = await mgr.makeDouble(custom);
  assert.deepEqual(boneScale(twin.obj), Array(3).fill(1 + .07 * hs));
  assert.deepEqual(boneScale(twin.obj), boneScale(skins.casual.children.at(-1)));
  twin.dispose();
}
for (const face of [1, 2, 8, 9, 10, 11, 14, 15]) for (let brow = 0; brow < ui.brows.length; brow++) {
  assert.ok(await mgr.apply({ ...defaultProfile, face, brow }, false));
  const gap = mgr.critiqueFace();
  if (gap != null) assert.ok(gap >= .015, 'eye and brow clearance ' + [face, brow, gap]);
}
console.log('[PASS] shared head proportions, manual adjustments and eye clearance');
for (const [arch, [sex]] of Object.entries(ARCH)) {
  const n = { uuid: 'test-' + arch, age: arch.includes('child') ? 9 : 50, sex: sex === 'f' ? '여자' : '남자' };
  const p = citizenAvatar(n, arch), d = await mgr.makeDouble(p);
  d.obj.position.x = 17; d.obj.position.z = 13;
  d.step(.02, 1.4, undefined, { yaw: 0, hdY: .1, gaitSpeed: 1.4, gaitMode: 1, pq: .3 });
  d.obj.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(d.obj, true);
  assert.ok(Math.abs(bb.min.y) < .04 && Math.abs(bb.max.y - p.heightM) < .04, arch + ' height in first stride');
  assert.ok(Math.abs(d.obj.scale.x / d.obj.scale.y - WIDTH[p.bw + 2]) < 1e-6);
  assert.deepEqual([d.obj.position.x, d.obj.position.z], [17, 13]);
  assert.ok(await mgr.apply(p, false));
  assert.deepEqual(mgr.profile, d.profile, arch + ' identical normalized profile when possessed');
  assert.deepEqual(skins.casual.children.at(-1).scale.toArray(), d.obj.scale.toArray());
  d.dispose();
}
console.log('[PASS] all nine GLB bodies, height, proportions, world position and possession');
