// Compact FMB1 binary runtime loader
import * as T from '../three-ns.js';
import { finishCar } from './exterior.js';
import { FleetSpecs as specs } from './specs.js';
import { getSh, mkCv, makeGeo } from '../streamer.js';
const { min: Mn, max: Mx, abs: Ma, sign: Ms, PI } = Math, SRGB_LUT = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
const clamp = v => (v < 0 ? 0 : v > 1 ? 1 : v);

let printMat = null, fleetMeta = null;
export const getFleetMeta = () => fleetMeta;
function markings() {
  if (printMat) return printMat;
  const [cv, c] = mkCv(1024, 512), M = fleetMeta?.markings, FC = getSh().ui.fltC;
  if (M) {
    const poly = (col, pts) => { c.fillStyle = col; c.beginPath(); c.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) c.lineTo(...pts[i]); c.closePath(); c.fill(); };
    c.save(); c.translate(128, 124);
    for (const [col, s] of M.shields) { c.save(); c.scale(s, s); c.fillStyle = col; c.beginPath(); c.moveTo(...M.shield[0]); for (let i = 1; i < M.shield.length; i++) c.bezierCurveTo(...M.shield[i]); c.fill(); c.restore(); }
    for (const s of [-1, 1]) { c.save(); c.scale(s, 1); for (const [col, pts] of M.symPolys) poly(col, pts); c.restore(); }
    poly(...M.crown);
    // [BLDG-A] V39 roundel 0 (scripts/patches/police-badge.mjs): generic badge, no Taegeuk roundel
    if (M.roundel !== 0) {
      for (const [col, r] of [[FC[0], 17], [FC[1], 12]]) { c.fillStyle = col; c.beginPath(); c.arc(0, -3, r, 0, PI * 2); c.fill(); }
      c.fillStyle = FC[2]; c.beginPath(); c.arc(0, -3, 12, 0, PI); c.bezierCurveTo(-8, -13, -1, -12, 1, -4); c.bezierCurveTo(4, 3, 9, 1, 12, -3); c.fill();
    }
    c.textAlign = 'center';
    for (const [col, font, txt, x, y, inSave] of M.texts) { if (!inSave && c.getTransform().e > 1) c.restore(); c.fillStyle = col; c.font = font; c.fillText(txt, x, y); }
  }
  const map = Object.assign(new T.CanvasTexture(cv), { colorSpace: T.SRGBColorSpace, anisotropy: 4 });
  return (printMat = new T.MeshStandardMaterial({ map, roughness: .59, alphaTest: .16, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
}

const MAT_CACHE = new Array(8);
function getMat(id) {
  if (id === 4) return markings();
  if (MAT_CACHE[id]) return MAT_CACHE[id];
  const d = getSh().ui.fltM[id] || getSh().ui.fltM[0];
  const o = { ...(d.vc && { vertexColors: true }), ...(d.c != null && { color: d.c }), ...(d.mt != null && { metalness: d.mt, roughness: d.r }), ...(d.tr && { transparent: true, opacity: d.op, depthWrite: false }), ...(d.ds && { side: T.DoubleSide }) };
  return (MAT_CACHE[id] = new (d.s ? T.MeshStandardMaterial : T.MeshBasicMaterial)(o));
}

function parsePack(ab) {
  const dv = new DataView(ab);
  if (dv.getUint32(0, true) !== 0x31424d46) throw Error('FMB1');
  const jl = dv.getUint32(4, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 8, jl))), body = 8 + jl, geos = new Array(meta.geos.length);
  const uF = (src, k, lut) => { const a = new Float32Array(src.length); for (let i = 0; i < a.length; i++) a[i] = lut ? lut[src[i]] : src[i] * k; return a; };
  function getGeo(idx) {
    if (geos[idx]) return geos[idx];
    const [vc, ic, fl, off] = meta.geos[idx]; let o = body + off;
    const pos = uF(new Int16Array(ab, o, vc * 3), 5e-4); o += vc * 6;
    const uv = fl & 2 ? (o += vc * 4, uF(new Uint16Array(ab, o - vc * 4, vc * 2), 1 / 65535)) : null;
    const idxArr = new Uint16Array(ab, o, ic).slice(); o += ic * 2;
    const norm = uF(new Int8Array(ab, o, vc * 3), 1 / 127); o += vc * 3;
    const col = fl & 1 ? uF(new Uint8Array(ab, o, vc * 3), 0, SRGB_LUT) : null;
    return (geos[idx] = makeGeo({ pos, norm, col, uv, idx: idxArr }));
  }
  return { models: meta.models, getGeo };
}

let fleetPack = null, fleetP = null, trafficPack = null, trafficP = null;
const cache = new Map(), parkedC = new Map(), thrustRigs = new WeakMap();
const getAb = u => fetch(u).then(r => { if (!r.ok) throw Error(r.status); return r.arrayBuffer(); }).then(ab => (new DataView(ab).getUint32(0, true) === 0x32424d46 ? import(/* @vite-ignore */ new URL('lib/fmb2.js', document.baseURI).href).then(m => m.unpack(ab)) : ab));
// 시작할 때는 기본 차 1대만 든 fleet-core.fmb(빌드가 dist에 만듦, scripts/meshopt-lite-glbs.mjs)를 받고, 다른 차는 처음 필요할 때(차고, 차 탈취, 바꾸기)
//   전체 팩을 받는다. 코어가 없거나(개발 서버) 못 읽으면 전체 팩을 바로 받는다. 받는 동안 그 차는 교통 팩의 같은 차종 저폴리 형상으로 보인다
let fullU = '', fullP = null;
const full = u => (fullP = getAb(u).then(parsePack));
export const loadFleetPack = u => fleetPack ? Promise.resolve(fleetPack) : (fullU = u, fleetP ??= Promise.all([getAb(u.replace('fleet-pack', 'fleet-core')).then(parsePack).catch(() => full(u)), fetch('data/fleet-meta.json').then(r => (r.ok ? r.json() : null)).catch(() => null)]).then(([pk, m]) => { if (m) fleetMeta = m; return (fleetPack = pk); }));
export const loadFleetFull = () => (fullP || (fleetP || Promise.reject(Error('fleet'))).then(() => fullP || full(fullU))).then(pk => (fleetPack = pk), e => { fullP = null; throw e; });
export const hasFleetModel = id => !!fleetPack?.models[id];
export const loadTrafficPack = u => trafficPack ? Promise.resolve(trafficPack) : (trafficP ??= getAb(u).then(ab => (trafficPack = parsePack(ab))));

function buildNode(n, pack, id = n.n) {
  const o = n.g !== undefined ? new T.Mesh(pack.getGeo(n.g), getMat(n.m || 0)) : new T.Group();
  if (n.n) o.name = n.n; if (n.v === 0) o.visible = false;
  if (o.isMesh) { o.material = finishCar(o.material, o.geometry, id, n); o.castShadow = !!n.cs; o.receiveShadow = true; o.userData.sharedGeo = true; }
  if (n.p) o.position.set(...n.p); if (n.r) o.rotation.set(...n.r); if (n.s) o.scale.set(...n.s);
  if (n.u) Object.assign(o.userData, n.u);
  if (n.c) for (const ch of n.c) o.add(buildNode(ch, pack, id));
  return o;
}

let phMat = null;
export const create = id => {
  if (!specs[id]) throw RangeError(id);
  if (!fleetPack.models[id]) { // 아직 안 받은 차: 전체 팩을 받기 시작하고 저폴리 대신 모습(userData.ph)을 돌려준다
    loadFleetFull().catch(() => {});
    const g = new T.Group(), k = trafficPack && Object.keys(trafficPack.models).find(q => q.startsWith(id + ':'));
    g.userData.ph = id;
    if (k) { const m = new T.Mesh(trafficPack.getGeo(trafficPack.models[k]), phMat ||= new T.MeshStandardMaterial({ vertexColors: true, roughness: .55 })); m.castShadow = m.receiveShadow = true; m.userData.sharedGeo = true; g.add(m); }
    return g;
  }
  const root = cache.get(id) || cache.set(id, buildNode(fleetPack.models[id], fleetPack)).get(id);
  return root.clone(true);
};
export const parkedGeometry = (id, fin) => {
  const k = id + ':' + (fin ?? 'default');
  return parkedC.get(k) || parkedC.set(k, trafficPack.getGeo(trafficPack.models[k])).get(k);
};

export function thrust(root, lift, boost = false, dt) {
  if (!root) return;
  let r = thrustRigs.get(root);
  if (!r) {
    const [assembly, wing, boosters, links, rotors, seal] = getSh().ui.fltN.split(',').map(n => root.getObjectByName(n));
    if (!assembly) return;
    r = { assembly, boosters, wing, links, rotors, seal, wy: wing?.position.y || 0, wz: wing?.position.z || 0, ft: 0, ang: 0, dep: 0, last: performance.now() };
    thrustRigs.set(root, r);
  }
  const now = performance.now(), el = dt ?? Mn(.1, (now - r.last) / 1e3), tgt = lift > 0 ? 1 : 0; r.last = now;
  if (r.wing && (tgt || r.ft)) {
    const ch = Mx(0, Mn(el, .1));
    r.ft += Ms(tgt - r.ft) * Mn(Ma(tgt - r.ft), ch * 2.75);
    const f = r.ft * r.ft * (3 - 2 * r.ft);
    r.wing.position.y = r.wy + .27 * f; r.wing.position.z = r.wz - .034 * f; r.wing.rotation.x = -.085 * f;
    if (r.links) { r.links.visible = f > .012; r.links.scale.y = Mx(.015, f); }
    if (r.seal) { r.seal.visible = f > .012; r.seal.scale.y = f; }
    r.ang = (r.ang + ch * 36 * f) % (PI * 2);
    r.rotors?.children.forEach((it, i) => { it.rotation.z = (i & 1 ? 1 : -1) * r.ang; });
  }
  r.dep = clamp(r.dep + Ms(tgt - r.dep) * Mn(Ma(tgt - r.dep), el * 3.4));
  r.assembly.visible = r.dep > 0;
  for (const bell of r.assembly.children) {
    bell.rotation.z = bell.userData.side * (-1.47 + 1.82 * r.dep);
    const j = bell.children[0]; j.visible = lift > 0 && r.dep > .15; j.scale.y = (.3 + .85 * lift) * r.dep;
  }
  if (r.boosters) for (const bell of r.boosters.children) { const j = bell.children[0]; j.visible = boost; j.scale.y = 1.75; }
}

export { specs };
export default { specs, loadFleetPack, loadFleetFull, hasFleetModel, loadTrafficPack, create, parkedGeometry, thrust };
