#!/usr/bin/env node
// 교통 고정밀 GLB(public/models/seoul-traffic*.glb)를 traffic-pack(bake-fleet-models.mjs) 차종과 맞춘다. 여러 번 돌려도 같은 결과(결정적).
// 1) 메시 이름을 일반 차종 id로(실제 차명 id 제거): grandeur -> sedan_l, sorento -> suv_mid, ray -> kcar_box
// 2) 저폴리 팩 모양이 바뀐 차종(ev 승합차, truck 낮은 적재함, delivery 배달통, ambulance 승합 구급차, garbage 압축 수거차)의
//    옛 고정밀 메시를 뺀다. 그러면 가까이서도 팩 모양을 그대로 그린다(차종당 고정밀 DC 하나씩 줄어듦).
// 3) taxi 차체 팔레트 0번(주황)을 흰색으로: 팩 택시처럼 인스턴스 색(주황,은색,흰색,검정)이 차체 색이 된다.
// glb-lite.js 형식(int16 xyz + 팔레트 번호, extras.q/pal)을 그대로 두고 남는 bufferView만 순서대로 다시 붙인다.
import fs from 'node:fs';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
const RENAME = { grandeur: 'sedan_l', sorento: 'suv_mid', ray: 'kcar_box' };
const DROP = new Set(['bus', 'ev', 'truck', 'delivery', 'ambulance', 'garbage']);
const WHITE = [0.888, 0.905, 0.93];
for (const f of ['public/models/seoul-traffic.glb', 'public/models/seoul-traffic-2.glb']) {
  if (process.argv.includes('--truck') && !f.endsWith('-2.glb')) continue;
  const b = fs.readFileSync(f), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl).toString()), bin = b.subarray(20 + jl + 8, 20 + jl + 8 + b.readUInt32LE(20 + jl));
  const meshes = j.meshes.filter(m => !DROP.has(m.name));
  for (const m of meshes) {
    m.name = RENAME[m.name] || m.name;
    if (m.name === 'taxi' && m.extras?.pal) m.extras.pal.splice(0, 3, ...WHITE);
  }
  const acc = [], bvs = [], bufs = [], aMap = new Map(), vMap = new Map(); let off = 0;
  const useAcc = i => {
    if (aMap.has(i)) return aMap.get(i);
    const a = { ...j.accessors[i] }, v = a.bufferView;
    if (!vMap.has(v)) {
      const bv = j.bufferViews[v], s = bv.byteOffset || 0, d = bin.subarray(s, s + bv.byteLength);
      vMap.set(v, bvs.length); bvs.push({ ...bv, buffer: 0, byteOffset: off }); bufs.push(d);
      const pad = (4 - d.length % 4) % 4; if (pad) bufs.push(Buffer.alloc(pad)); off += d.length + pad;
    }
    a.bufferView = vMap.get(v); aMap.set(i, acc.length); acc.push(a); return aMap.get(i);
  };
  for (const m of meshes) for (const p of m.primitives) {
    for (const k of Object.keys(p.attributes)) p.attributes[k] = useAcc(p.attributes[k]);
    if (p.indices != null) p.indices = useAcc(p.indices);
  }
  const nodes = j.nodes.filter(n => !DROP.has(j.meshes[n.mesh]?.name)).map(n => ({ ...n, name: RENAME[n.name] || n.name, mesh: meshes.indexOf(j.meshes[n.mesh]) }));
  // Replace the old dry van with a low-sided bed matching truck_1t/open.
  if (f.endsWith('-2.glb')) {
    const { stdout: bytes } = await promisify(execFile)('python3', ['scripts/blender/gen_seoul_truck.py'], { encoding: 'buffer' });
    const end = 20 + bytes.readUInt32LE(12), truck = JSON.parse(bytes.subarray(20, end));
    const mesh = truck.meshes[0], p = mesh.primitives[0];
    p.attributes.POSITION += acc.length;
    p.indices += acc.length;
    nodes.push({ ...truck.nodes[0], mesh: meshes.length, translation: [10, 0, 0] });
    meshes.push(mesh);
    for (const a of truck.accessors) acc.push({ ...a, bufferView: a.bufferView + bvs.length });
    for (const v of truck.bufferViews) bvs.push({ ...v, byteOffset: v.byteOffset + off });
    bufs.push(bytes.subarray(end + 8));
    off += bytes.length - end - 8;
  }
  const out = { ...j, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, accessors: acc, bufferViews: bvs, buffers: [{ byteLength: off }] };
  let js = Buffer.from(JSON.stringify(out)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const nb = Buffer.concat(bufs), h = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); bh.writeUInt32LE(nb.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + 8 + js.length + 8 + nb.length, 8);
  const o = Buffer.concat([h, jh, js, bh, nb]); fs.writeFileSync(f, o);
  console.log(`${f}: ${b.length} -> ${o.length} B, meshes ${meshes.map(m => m.name).join(',')}`);
}
