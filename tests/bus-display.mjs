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
const original = globalThis.fetch;
globalThis.fetch = async url => {
  const path = 'public/' + String(url).replace(/^\.\//,'');
  if (!fs.existsSync(path)) return { ok:false, status:404 };
  const b = fs.readFileSync(path);
  return { ok:true, arrayBuffer:async () => b.buffer.slice(b.byteOffset,b.byteOffset+b.length), json:async () => JSON.parse(b) };
};
try {
  await loadTrafficPack('models/traffic-pack.fmb');
  const st = {pos:new THREE.Vector3(),mode:'walk',yaw:0,vy:0,onGround:true};
  const tr = createTrafficManager({scene:new THREE.Scene(), manifest:{mapRoads:[[1,18,-120,0,0,0,120,0],[2,12,0,-120,0,0,0,120]],places:[],zones:[]},heightAt:()=>0, st, busLines:ws.busLines});
  await new Promise(resolve => setImmediate(resolve));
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
} finally { globalThis.fetch = original; }
console.log('[PASS] shared route atlas, number changes, both detailed and distant bus fleets, disposal');
