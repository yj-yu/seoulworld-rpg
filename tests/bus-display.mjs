import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { busDisplay } from '../src/traffic/bus-display.js';
import { createTrafficManager } from '../src/traffic/index.js';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { loadTrafficPack } from '../src/fleet/models.js';

const text = [], canvas = { getContext: () => ({ clearRect() {}, fillText: (...args) => text.push(args) }) };
const board = busDisplay(12, canvas);
assert.equal(canvas.width * canvas.height * 4, 258048);
board.update(0, '150', '도봉산↔시흥대로');
const uploaded = board.tex.version;
board.update(0, '150', '도봉산↔시흥대로');
assert.equal(board.tex.version, uploaded);
board.update(6, '5511', '서울대↔중앙대');
board.update(0, 'N15', '심야');
assert.deepEqual(text.map(t => [t[0], t[2]]), [['150',15],['도봉산↔시흥대로',15],['5511',183],['서울대↔중앙대',183],['N15',15],['심야',15]]);
board.tex.dispose();

const read = p => JSON.parse(fs.readFileSync('public/data/' + p + '.json'));
const tm = read('traffic-meta'), ws = read('world-static');
setTrafficMeta(tm);
const original = globalThis.fetch, requests = [];
globalThis.fetch = async url => {
  const path = 'public/' + String(url).replace(/^\.\//,'');
  requests.push(path);
  if (!fs.existsSync(path)) return { ok:false, status:404 };
  const b = fs.readFileSync(path);
  return { ok:true, arrayBuffer:async () => b.buffer.slice(b.byteOffset,b.byteOffset+b.length), json:async () => JSON.parse(b) };
};
try {
  await loadTrafficPack('models/traffic-pack.fmb');
  const st = {pos:new THREE.Vector3(),mode:'walk',yaw:0,vy:0,onGround:true};
  const create = (scene, low) => createTrafficManager({scene, isLowSpec: () => low, manifest:{mapRoads:[[1,18,-120,0,0,0,120,0],[2,12,0,-120,0,0,0,120]],places:[],zones:[]},heightAt:()=>0, st, busLines:ws.busLines});
  const tr = create(new THREE.Scene(), false);
  await new Promise(resolve => setImmediate(resolve));
  const models = () => requests.filter(p => /seoul-(bus|traffic(-2)?)\.glb$/.test(p)).map(p => p.split('/').pop()).sort();
  assert.deepEqual(models(), ['seoul-bus.glb','seoul-traffic-2.glb','seoul-traffic.glb']);
  for (let i = 0; i < 45; i++) tr.update(.016,st.pos,null);
  const shader = mesh => {
    const s = {uniforms:{}, vertexShader:'#include <common>\n#include <color_vertex>', fragmentShader:'#include <common>\n#include <emissivemap_fragment>'};
    mesh.material.onBeforeCompile(s);
    assert.match(s.fragmentShader,/busInk/);
    return s.uniforms;
  };
  let texture;
  for (const [kind,start] of [['blueBus',0],['greenBus',6]]) {
    const obj = tr.root.getObjectByName('traffic-' + kind);
    assert.equal(obj.hiIM.material.defines.TGLB,1);
    for (const mesh of [obj.rIM,obj.hiIM]) {
      const u = shader(mesh);
      assert.deepEqual(u.uBusRows.value,[start,6]);
      texture ??= u.uBusText.value;
      assert.equal(u.uBusText.value,texture);
    }
  }
  let disposed=0;
  texture.addEventListener('dispose',()=>disposed++);
  tr.dispose();
  assert.equal(disposed,1);

  // Render from a camera detached from the player. Drive both livery groups
  // through the same 2-slot detailed mesh, including signal and atlas indices.
  requests.length = 0;
  const scene = new THREE.Scene(), low = create(scene, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(models(), ['seoul-bus.glb']);
  for (let i = 0; i < 4; i++) low.update(.016, st.pos, null);
  const blue = low.root.getObjectByName('traffic-blueBus'), green = low.root.getObjectByName('traffic-greenBus');
  const high = blue.hiIM;
  const paint = new THREE.Color();
  for (const im of [blue, green]) {
    const colors = Array.from({length:6}, (_, i) => im.getColorAt(i, paint).getHex());
    assert.deepEqual(new Set(colors), new Set([0xd42930, 0x165cc7]));
    const length = g => { g.computeBoundingBox(); return g.boundingBox.max.z - g.boundingBox.min.z; };
    assert.ok(Math.abs(length(im.rIM.geometry) - length(high.geometry)) < .1);
  }
  assert.equal(high, green.hiIM);
  assert.deepEqual(low.root.children.filter(m => m.name.endsWith('-hi')), [high]);
  assert.equal(high.instanceMatrix.count, 2);
  assert.equal(high.geometry.groups.length, 0);
  assert.ok(high.geometry.index.count / 3 * high.instanceMatrix.count <= 40000);
  assert.equal(high.material.map, null);
  assert.equal(high.material.defines.TGLB, 1);
  const u = shader(high);
  assert.deepEqual(u.uBusRows.value, [0, 12]);
  for (const im of [blue, green]) assert.equal(shader(im.rIM).uBusText.value, u.uBusText.value);
  const camera = new THREE.PerspectiveCamera(65, 1, .1, 500);
  camera.position.set(200, 1.5, 0); camera.updateMatrixWorld();
  const render = () => scene.onBeforeRender(null, scene, camera);
  const place = (im, i, z) => {
    im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(200, 0, z));
    im.sigA[i] = 4.25;
  };
  const rows = mesh => [...mesh.sigA.slice(0, mesh.count)].map(s => (s - 4.25) / 32);
  for (const a of low.agents) if (a.isBus) a.active = true;
  for (const im of [blue, green]) im.instanceMatrix.array.fill(0);
  place(blue, 0, -38); place(blue, 1, 18); place(blue, 4, -30);
  place(green, 2, -19); place(green, 5, -60);
  render();
  assert.deepEqual(rows(high), [4, 8]);
  assert.deepEqual(rows(blue.rIM), [0]);
  assert.deepEqual(rows(green.rIM), [5]);
  assert.deepEqual(high.instanceColor.array.slice(3, 6), green.instanceColor.array.slice(6, 9));
  place(blue, 0, -12); place(green, 2, -56);
  render();
  assert.deepEqual(rows(high), [0, 4]);
  place(blue, 4, -55);
  render();
  assert.deepEqual(rows(high), [0]);
  st.mode = 'fly'; st.pos.y = 61; st.flyVel = new THREE.Vector3(0, 0, 50);
  low.update(.016, st.pos, null); render();
  assert.equal(high.count, 0);
  assert.deepEqual(rows(blue.rIM), [0, 4]);
  st.pos.y = 0; low.update(.016, st.pos, null); render();
  assert.deepEqual(rows(high), [0]);
  let freed = 0;
  high.geometry.addEventListener('dispose', () => freed++);
  low.dispose();
  assert.equal(freed, 1);

  // A missing detail asset must leave the normal city buses drawable.
  const fetchAsset = globalThis.fetch;
  globalThis.fetch = url => String(url).endsWith('seoul-bus.glb')
    ? Promise.resolve({ ok: false, status: 404 }) : fetchAsset(url);
  const fallbackScene = new THREE.Scene(), fallback = create(fallbackScene, true);
  await new Promise(resolve => setImmediate(resolve));
  fallback.update(.016, st.pos, null);
  const bus = fallback.root.getObjectByName('traffic-blueBus');
  assert.ok(!bus.hiIM);
  place(bus, 0, -15);
  fallbackScene.onBeforeRender(null, fallbackScene, camera);
  assert.ok(rows(bus.rIM).includes(0));
  fallback.dispose();
} finally { globalThis.fetch = original; }
console.log('[PASS] shared route atlas, number changes, desktop and mobile bus LOD, nearest two, flight, disposal');
