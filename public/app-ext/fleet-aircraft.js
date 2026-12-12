// 번들 밖 모듈(public/app-ext, src/lazy-entry.js 가 URL로 불러 make(의존성)을 부름; node 테스트,스크립트는 src 의 같은 이름 파일이 같은 make 를 불러 같은 이름으로 내보냄)
// 경비행기(4인승 단발기), 헬리콥터(중형 기동헬기), 낙하산 3D 모델 및 공력 물리
export default function make(__lib) {
const { THREE, getFleetMeta, axes, makeGeo, getSh } = __lib;

const { sin, cos, abs, min, max, pow } = Math, { clamp, lerp } = THREE.MathUtils;
const mat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: .22, roughness: .42, side: THREE.DoubleSide });
const tc = new THREE.Color(), mk = () => ({ p: [], c: [] }), FACES = '457610232673401551370462';
const tri = (s, h, a, b, c) => { tc.setHex(h); s.p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) s.c.push(tc.r, tc.g, tc.b); };
const quad = (s, h, a, b, c, d) => (tri(s, h, a, b, c), tri(s, h, a, c, d));
const box = (s, h, x, y, z, w, ht, d) => {
  const xs = [x - w * .5, x + w * .5], ys = [y - ht * .5, y + ht * .5], zs = [z - d * .5, z + d * .5];
  const v = i => [xs[i & 1], ys[(i >> 1) & 1], zs[(i >> 2) & 1]];
  for (let f = 0; f < 24; f += 4) quad(s, h, v(+FACES[f]), v(+FACES[f + 1]), v(+FACES[f + 2]), v(+FACES[f + 3]));
};
const boxes = (s, a) => a.forEach(x => box(s, ...x));
const toMesh = (s, name, cast = true) => {
  const g = makeGeo({ pos: new Float32Array(s.p), col: new Float32Array(s.c) }); g.computeVertexNormals();
  const m = Object.assign(new THREE.Mesh(g, mat), { name, castShadow: cast, receiveShadow: true }); m.userData.sharedGeo = true; return m;
};
const part = (arr, name, pos) => { const s = mk(); boxes(s, arr); const m = toMesh(s, name, false); m.position.set(...pos); return m; };

let cPlane, cHeli, cPara;

function createPlane() {
  if (cPlane) return cPlane.clone(true);
  const FC = getSh().ui.fltC, root = Object.assign(new THREE.Group(), { name: FC[5] }), b = mk(), C = getFleetMeta().plane_4s, W = 0xf2f4f7;
  root.userData.fleetId = FC[5];
  const rings = C.rings.map(([z, w, y0, y1]) => [[-w * .7, y0, z], [w * .7, y0, z], [w, (y0 + y1) * .5, z], [w * .7, y1, z], [-w * .7, y1, z], [-w, (y0 + y1) * .5, z]]);
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < 6; k++) quad(b, W, rings[i - 1][k], rings[i][k], rings[i][(k + 1) % 6], rings[i - 1][(k + 1) % 6]);
  for (let k = 1; k < 5; k++) { tri(b, W, rings[0][0], rings[0][k + 1], rings[0][k]); tri(b, W, rings[5][0], rings[5][k], rings[5][k + 1]); }
  boxes(b, C.body); root.add(toMesh(b, 'body'), part(C.prop, FC[11], [0, 1.15, 3.92]));
  return (cPlane = root).clone(true);
}

function createHeli() {
  if (cHeli) return cHeli.clone(true);
  const FC = getSh().ui.fltC, root = Object.assign(new THREE.Group(), { name: FC[6] }), b = mk(), H = getFleetMeta().heli;
  root.userData.fleetId = FC[6];
  boxes(b, H.body); root.add(toMesh(b, 'body'), part(H.main, FC[12], [0, 3.22, .1]), part(H.tail, FC[13], [.24, 2.55, -5.25]));
  return (cHeli = root).clone(true);
}

function createParachute() {
  const nm = getSh().ui.fltC[14];
  if (!cPara) {
    const s = mk(), cols = getFleetMeta().para;
    for (let i = 0; i < 7; i++) {
      const a0 = -1.05 + .3 * i, a1 = a0 + .3, x0 = sin(a0) * 2.15, y0 = 1.65 + cos(a0) * 1.45, x1 = sin(a1) * 2.15, y1 = 1.65 + cos(a1) * 1.45;
      quad(s, cols[i % 5], [x0, y0, -.95], [x1, y1, -.95], [x1, y1, .95], [x0, y0, .95]);
    }
    for (const sx of [-1.75, 1.75]) for (const sz of [-.75, .75])
      quad(s, 0xdbeafe, [sx * .14, 1.35, sz * .1], [sx * .14 + .03, 1.35, sz * .1], [sx, 2.38, sz], [sx - .03, 2.38, sz]);
    cPara = toMesh(s, nm, false).geometry;
  }
  const m = Object.assign(new THREE.Mesh(cPara, mat), { name: nm, visible: false }); m.userData.sharedGeo = true; return m;
}

function updateAircraft(mesh, id, c, keys, dt, heightAt, clampWorld, velVec, coll) {
  const FC = getSh().ui.fltC, [fb, side, boost, ud, acc, brk] = axes(keys), lr = -side;
  const g = heightAt(c.pos.x, c.pos.z), isC = id === FC[5];
  if (isC) {
    c.speed = acc ? min(boost ? 115 : 84, c.speed + (boost ? 36 : 25) * dt) : brk ? max(-4, c.speed - 24 * dt) : c.speed * pow(.94, dt);
    if (c.pos.y > g + .35) {
      c.pitch = clamp((c.pitch || 0) + (ud * .85 - (c.pitch || 0) * 1.3) * dt, -.55, .65);
      c.roll = clamp((c.roll || 0) + (-lr * 1.6 - (c.roll || 0) * 2.4) * dt, -.85, .85);
      c.yaw -= c.roll * 1.15 * dt;
    } else {
      c.roll = (c.roll || 0) * pow(.05, dt);
      c.pitch = clamp((c.pitch || 0) + (ud * .75 - (c.pitch || 0) * 3.5) * dt, -.1, .4);
      c.yaw += lr * (c.speed / 12) * dt;
    }
    c.vy = lerp(c.vy || 0, max(0, c.speed - 11) * (.42 + max(-.15, c.pitch || 0) * 1.8) - 5.5, min(1, dt * 3));
  } else {
    c.vy = lerp(c.vy || 0, ud * (boost ? 34 : 22), min(1, dt * 3.5));
    c.speed = lerp(c.speed, fb * (boost ? 92 : 66), min(1, dt * 2.4));
    c.yaw += lr * 1.45 * dt;
    const air = c.pos.y > g + .3;
    c.pitch = air ? clamp(-c.speed / 130, -.35, .28) : 0; c.roll = air ? clamp(-lr * .28, -.35, .35) : 0;
  }
  const fx = -sin(c.yaw), fz = -cos(c.yaw), py = c.pos.y;
  c.pos.x += fx * c.speed * dt; c.pos.z += fz * c.speed * dt; c.pos.y += c.vy * dt;
  if (c.pos.y < 200) coll?.push?.(c.pos, 1.8, c.pos.y + .8);
  const g1 = heightAt(c.pos.x, c.pos.z);
  if (c.pos.y <= g1) { c.pos.y = g1; if (c.vy < 0) c.vy = 0; if (!isC) c.speed *= pow(.2, dt); }
  const ceil = coll?.roadCeilAt ? coll.roadCeilAt(c.pos.x, c.pos.z, py, c.pos.y + 2.4) : Infinity;
  if (c.pos.y + 2.4 > ceil) { c.pos.y = max(g1, ceil - 2.4); if (c.vy > 0) c.vy = 0; }
  c.pos.y = min(c.pos.y, 2600); clampWorld(c.pos); velVec.set(fx * c.speed, c.vy, fz * c.speed);
  mesh.position.copy(c.pos); mesh.rotation.set(0, 0, 0); mesh.rotateY(c.yaw); mesh.rotateX(c.pitch || 0); mesh.rotateZ((isC ? -1 : 1) * (c.roll || 0));
  if (isC) { const prop = mesh.getObjectByName(FC[11]); if (prop) prop.rotation.z += (6 + abs(c.speed) * .9) * dt; }
  else {
    const air = c.pos.y > g + .3, mr = mesh.getObjectByName(FC[12]), tr = mesh.getObjectByName(FC[13]);
    if (mr) mr.rotation.y += (air ? 24 : 11) * dt; if (tr) tr.rotation.x += (air ? 32 : 16) * dt;
  }
}
return { createPlane, createHeli, createParachute, updateAircraft };
}
