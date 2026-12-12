// The traffic truck is an open flatbed at both levels, distinct from the player box van.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { loadTrafficPack } from '../src/fleet/models.js';
import { createTrafficManager } from '../src/traffic/index.js';
const read = url => fs.readFileSync(new URL('../public/' + url, import.meta.url));
const original = globalThis.fetch;
globalThis.fetch = async url => {
  try { return new Response(read(url)); } catch { return new Response('', { status: 404 }); }
};
setTrafficMeta(JSON.parse(read('data/traffic-meta.json')));
await loadTrafficPack('models/traffic-pack.fmb');
const scene = new THREE.Scene(), st = {pos:new THREE.Vector3(), mode:'walk', yaw:0, vy:0, onGround:true};
const traffic = createTrafficManager({scene, st, heightAt:()=>0, busLines:JSON.parse(read('data/world-static.json')).busLines,
  manifest:{mapRoads:[[1,18,-120,0,0,0,120,0],[2,12,0,-120,0,0,0,120]], places:[], zones:[]}});
try {
  await new Promise(setImmediate);
  for (let i=0;i<45;i++) traffic.update(.016, st.pos, null);
  const im = traffic.agents.find(a=>a.kind==='truck').im;
  const h = im.hiIM, g = h.geometry, m = h.material;
  assert.equal(m.defines.TGLB, 1);
  assert.ok(g.index.count/3 <= 4500 && !g.groups.length);
  assert.ok(Math.abs(m.wR-.325)<.001);
  assert.ok(Math.abs(m.wB-im.rIM.material.wB)<.002);
  const {position:p,color:c} = g.attributes;
  const wheels = new Set(), lamps = new Set();
  for(let i=0;i<p.count;i++){
    const x=Math.sign(p.getX(i)), z=p.getZ(i), r=c.getX(i), v=c.getY(i), b=c.getZ(i);
    if (z<0) assert.ok(p.getY(i)<1.31, 'open bed');
    if (b<0) wheels.add(x+':'+Math.sign(z));
    else if(z>.66 && b>.62 && b>r*1.1) lamps.add('front'+x);
    else if(z<-.6 && r>v*3 && b>v*.6) lamps.add('rear'+x);
    else if(r>.9 && v>.2 && v<.45 && b<.05) lamps.add('amber'+x);
  }
  assert.equal(wheels.size,4);
  assert.equal(lamps.size,6);
  im.instanceMatrix.array.fill(0);
  im.count=1; im.sigA[0]=5;
  const camera=new THREE.PerspectiveCamera(60,1,.1,500);
  for (const d of [20,160]){
    im.setMatrixAt(0,new THREE.Matrix4().makeTranslation(0,0,-d));
    scene.onBeforeRender(null,scene,camera);
    assert.deepEqual([h.count,im.rIM.count], d===20 ? [1,0] : [0,1]);
    assert.equal((h.count?h:im.rIM).sigA[0],5);
  }
  console.log('[PASS] truck LOD, open bed, wheelbase, 4 wheels, lamps, signals',g.index.count/3,'triangles');
} finally {
  traffic.dispose();
  globalThis.fetch=original;
}
