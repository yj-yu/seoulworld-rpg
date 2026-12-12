// PC near traffic. Split only the palette seams on the original indexed surfaces.
// Keep positions, triangle ordering, lamps, wheels and the taxi roof sign intact.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const path = 'public/models/seoul-traffic.glb';
const b = fs.readFileSync(path), len = b.readUInt32LE(12);
const glb = JSON.parse(b.subarray(20, 20 + len));
const chunks = glb.bufferViews.map(v => b.subarray(28 + len + v.byteOffset, 28 + len + v.byteOffset + v.byteLength));
for (const m of glb.meshes) {
  if (!['sedan', 'suv', 'taxi'].includes(m.name) || m.extras.passengerTrim) continue;
  const p = m.primitives[0], a = glb.accessors[p.attributes.POSITION], idx = glb.accessors[p.indices];
  assert.equal(a.componentType, 5122);
  assert.equal(idx.componentType, 5123);
  const buf = chunks[a.bufferView], ib = chunks[idx.bufferView], { q, pal } = m.extras;
  const v = Array.from(new Int16Array(buf.buffer, buf.byteOffset, 4 * a.count));
  const ids = new Uint16Array(ib.buffer, ib.byteOffset, idx.count);
  const suv = m.name === 'suv', glass = suv ? 13 : 12;
  assert.ok(pal[glass * 3] === .01 && pal[33] === .014);
  const split = new Map();
  for (let i = 0; i < ids.length; i += 3) {
    const face = [ids[i], ids[i + 1], ids[i + 2]];
    const material = v[face[0] * 4 + 3];
    if (!face.every(j => v[j * 4 + 3] === material)) continue;
    let finish;
    if (material === 0 && m.name !== 'taxi' && face.every(j =>
      Math.abs(v[j * 4] * q) < (suv ? .57 : .50) && v[j * 4 + 1] * q > (suv ? 1.53 : 1.34))) {
      finish = glass;
    } else if (material === 11) {
      // Alternating fluted folds for the grille. Mirror the pattern at the centre.
      const x = Math.abs(face.reduce((n, j) => n + v[j * 4], 0) * q / 3);
      const y = face.reduce((n, j) => n + v[j * 4 + 1], 0) * q / 3;
      if (suv ? y > .79 : y > .63) finish = 7;
      else if (Math.floor(x * 13 + y * 4) % 2) finish = 5;
    }
    if (finish === undefined) continue;
    face.forEach((j, k) => {
      const key = j + ':' + finish;
      if (!split.has(key)) {
        split.set(key, v.length / 4);
        v.push(...v.slice(j * 4, j * 4 + 3), finish);
      }
      ids[i + k] = split.get(key);
    });
  }
  assert.ok(split.size > 20 && split.size < 450 && v.length / 4 < 65536);
  a.count = v.length / 4;
  chunks[a.bufferView] = Buffer.from(new Int16Array(v).buffer);
  m.extras.passengerTrim = 1;
  console.log(m.name, split.size, 'seam vertices');
}
let bytes = 0;
glb.bufferViews.forEach((view, i) => {
  view.byteOffset = bytes;
  view.byteLength = chunks[i].length;
  chunks[i] = Buffer.concat([chunks[i], Buffer.alloc(-view.byteLength & 3)]);
  bytes += chunks[i].length;
});
glb.buffers[0].byteLength = bytes;
const data = Buffer.from(JSON.stringify(glb));
const json = Buffer.concat([data, Buffer.alloc(-data.length & 3, 32)]);
const out = Buffer.concat([b.subarray(0, 20), json, b.subarray(20 + len, 28 + len), ...chunks]);
out.writeUInt32LE(out.length, 8);
out.writeUInt32LE(json.length, 12);
out.writeUInt32LE(bytes, 20 + json.length);
fs.writeFileSync(path, out);
