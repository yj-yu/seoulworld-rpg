// Quaternius 모듈러 아바타 매니저 & 커스터마이징 UI
// 번들 밖 모듈(src/lazy-entry.js가 extMod('avatar')로 부름). 쓰는 번들 함수와 three는 __koopLib로 받는다. CSS는 src/avatar/avatar.css(번들)
const { THREE, GLTFLoader, lruG, mkEl, ldJ, svJ, makeGeo, getSh } = globalThis.__koopLib;
import { buildHeadAcc, buildBackAcc, critique, improve, generate } from './avatar-style.js';
import { createMotion, PB, bindAnkles, switchClip as playClip, clipRateOf, stepCitizenMotion, restoreGrip } from './avatar-motion.js';
import * as LK from './look.js';
const { WIDTH } = LK;

let AM, amP, SKEY, PKEY, ADIR, MPATH, PARTS, COLORS, COP, PRULES, FGEO, AVC, AVRE;
const { max: Mx, min: Mn, abs: Ma, hypot: Mh, floor: Mf, round: Mr, random: Mrnd, sin: Ms, cos: Mc, PI } = Math;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z), M4 = () => new THREE.Matrix4(), Q4 = () => new THREE.Quaternion(), D = document;
const midOf = s => s.l.clone().add(s.r).multiplyScalar(.5), GMAP = { B: THREE.BoxGeometry, C: THREE.CircleGeometry, T: THREE.TorusGeometry, S: THREE.SphereGeometry };
const grps = g => g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : g.attributes.position.count, materialIndex: 0 }];
const onSk = (sc, fn) => sc.traverse(o => o.isSkinnedMesh && fn(o));
const dispFm = ins => { if (ins.fm) { ins.fm.removeFromParent(); ins.fm.geometry.dispose(); ins.fm = null; } };

let UI = { slotLabel: {}, colorLabel: {}, swatch: {}, lockLegs: new Set(), hairTargets: new Set(), hairStyles: [], faces: [], brows: [], mouths: [], cheeks: [], eyeCfg: {} };
export const setAvatarUi = u => { if (u) UI = { ...UI, ...u, lockLegs: new Set(u.lockLegs || []), hairTargets: new Set(u.hairTargets || []) }; };

// 피부색을 따로 고르지 않았을 때 쓰는 밝은 복숭아빛 기본 피부 (원본 Quaternius 황갈색보다 밝고, 툰 명암에서도 귤빛으로 뜨지 않게)
const DEF_SKIN = '#f7d3bd';
const reT = (i, n) => AVRE[i].test(n || '');
const isSkin = n => reT(0, n), isEye = n => reT(1, n), isFace = n => reT(2, n), isHair = n => reT(3, n);
export const loadAvatarMeta = () => (amP ||= fetch('data/avatar-meta.json').then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).then(d => {
  AM = d; [SKEY, PKEY, ADIR, MPATH] = d.keys; ({ parts: PARTS, colors: COLORS, colorOfPart: COP } = d);
  const av = getSh().ui.av; AVC = av.c; AVRE = av.re.map(s => new RegExp(s, 'i'));
  PRULES = d.propRules.map(([re, x, y, z]) => [new RegExp(re), V3(x, y, z)]);
  FGEO = Object.fromEntries(Object.entries(d.faceGeo).map(([k, [c, ...a]]) => [k, new GMAP[c](...a)]));
  return d;
}));

const faceMat = new THREE.MeshToonMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -24, side: THREE.DoubleSide });
const accMat = new THREE.MeshToonMaterial({ vertexColors: true });
const darkHex = h => '#' + new THREE.Color(h).multiplyScalar(.68).getHexString();
const LOOKS = 'seoulworld.avatar.looks.v1';
const hideMat = new THREE.MeshBasicMaterial({ visible: false }), sideMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), ray = new THREE.Raycaster();
const headSpace = src => { const hi = src.skeleton.bones.findIndex(b => b.name === AVC[23]); return hi < 0 ? null : M4().multiplyMatrices(src.skeleton.boneInverses[hi], src.bindMatrix); };
const xfPos = (pos, m, v) => { const a = new Float32Array(pos.count * 3); for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m); a[i * 3] = v.x; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z; } return a; };

// KHR_mesh_quantization GLB의 int16 정규화 위치, 법선이 interleaved로 들어오면 일부 iPhone GPU에서 정점이 뭉개져 피부와 옷이 얼룩덜룩하게 깨진다.
// 아바타 정점은 수천 개뿐이라 처음 한 번 Float32(관절 번호는 Uint16)로 풀어 둔다.
function* floatGeoG(g) {
  if (g.userData.f32) return;
  const done = [];
  for (const [k, a] of Object.entries(g.attributes)) {
    if (!a.isInterleavedBufferAttribute && !a.normalized && (a.array instanceof Float32Array || k === 'skinIndex')) continue;
    const n = a.count, s = a.itemSize, out = k === 'skinIndex' ? new Uint16Array(n * s) : new Float32Array(n * s), get = [a.getX, a.getY, a.getZ, a.getW];
    for (let i = 0; i < n; i++) { if (!(i & 1023)) yield; for (let c = 0; c < s; c++) out[i * s + c] = get[c].call(a, i); }
    done.push([k, out, s]);
  }
  if (g.userData.f32) return; g.userData.f32 = true;
  for (const [k, out, s] of done) g.setAttribute(k, new THREE.BufferAttribute(out, s));
}

// 셀 셰이딩: 3단 명암 툰 재질. 그늘 쪽 바닥값은 거리 시민(MeshStandard)의 역광 밝기에 맞춘다 (높으면 해를 등져도 아바타만 환하다).
let GRAD = null;
const gradMap = () => GRAD ||= Object.assign(new THREE.DataTexture(new Uint8Array([84, 186, 255]), 3, 1, THREE.RedFormat), { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, needsUpdate: true });
// 피부는 3단 명암이면 각진 면마다 얼룩이 져서 부드러운 단계(선형 보간)로 칠한다
let SGRAD = null;
const skinGrad = () => SGRAD ||= Object.assign(new THREE.DataTexture(new Uint8Array([40, 118, 204, 255]), 4, 1, THREE.RedFormat), { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, needsUpdate: true });
// 밤 채움빛: 툰 재질은 환경광(scene.environment)을 받지 않아, 밤(반구광 약함, 달빛은 툰 3단 명암)에는 옷,얼굴이 새까만 실루엣이 됐다
// (가로등 빛 웅덩이는 바닥에 그린 판이라 사람을 비추지 않음). 거리 시민 셰이더의 밤 자체광(templates.json ui.gl: 색 x (.2,.18,.14) x uN)에
// 환경광 몫을 더한 만큼, 재질 색 x NIGHT_FILL 을 emissive 로 준다(새 재질,셰이더 문자열 없이 값만 바꿈). 무늬(map)가 있으면 emissiveMap 도 같은 무늬라
// 빛이 무늬를 따름. 정점색 재질(얼굴 그림,소품)은 무늬가 씻기지 않게 뺀다. 세기: 밤 1, 노을 .35(npc.js uN 과 같음), 그 밖 0
export const NIGHT_FILL = [.3, .27, .21];
const nightMats = new Set();
let nightK = 0;
const nightSet = m => m.emissive.setRGB(m.color.r * NIGHT_FILL[0] * nightK, m.color.g * NIGHT_FILL[1] * nightK, m.color.b * NIGHT_FILL[2] * nightK);
const nightOf = m => {
  if (!m?.isMeshToonMaterial || m.vertexColors || !m.color || nightMats.has(m)) return m;
  if (m.map && !m.emissiveMap) m.emissiveMap = m.map;
  nightMats.add(m); m.addEventListener('dispose', () => nightMats.delete(m)); nightSet(m);
  return m;
};
export const todNightK = tod => ({ night: 1, sunset: .35 })[tod] || 0;
export function avatarNight(k) {
  if (k === nightK) return;
  nightK = k; for (const m of nightMats) nightSet(m);
}
export const avatarNightMats = () => nightMats;
const nightTick = () => avatarNight(todNightK(globalThis.__game?.env?.tod));
const toonC = new Map();
const toonOf = m => {
  if (!m || m.isMeshToonMaterial || !m.color) return m;
  let t = toonC.get(m.uuid);
  if (!t) {
    t = new THREE.MeshToonMaterial({ name: m.name, color: m.color.clone(), map: m.map || null, gradientMap: /^skin/i.test(m.name || '') ? skinGrad() : gradMap(), side: m.side, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest || 0 });
    t.color.multiplyScalar(.9).addScalar(.025);
    nightOf(t);
    toonC.set(m.uuid, t);
  }
  return t;
};
const toonAll = m => Array.isArray(m) ? m.map(toonOf) : toonOf(m);

// 무거운 정점 작업은 생성기로: 아바타를 만들 때는 4 ms씩 나눠 돌리고(sliceG), 그 밖에서는 한 번에(runG). 결과는 같다.
// 완료 표시는 끝에서 세우고, 같은 지오메트리를 두 작업이 동시에 고치지 않게 진행 중 약속(once, WeakMap)을 함께 기다린다
const runG = it => { let r; while (!(r = it.next()).done); return r.value; };
const smoothNormals = g => runG(smoothNormalsG(g));
function* smoothNormalsG(g) {
  // 양자화 GLB는 위치,법선이 interleaved(stride)일 수 있어 .array 직접 인덱싱 금지, getX/Y/Z로 읽는다
  if (g.userData.smooth || !g.attributes.normal) return;
  const pos = g.attributes.position, nor = g.attributes.normal, n = pos.count, sum = new Map(), ks = new Array(n);
  for (let i = 0; i < n; i++) {
    if (!(i & 511)) yield;
    const k = `${Mr(pos.getX(i) * 2e3)},${Mr(pos.getY(i) * 2e3)},${Mr(pos.getZ(i) * 2e3)}`;
    ks[i] = k; const a = sum.get(k) || sum.set(k, [0, 0, 0]).get(k);
    a[0] += nor.getX(i); a[1] += nor.getY(i); a[2] += nor.getZ(i);
  }
  const out = new Float32Array(n * 3);
  yield;
  for (let i = 0, j = 0; i < n; i++, j += 3) { const a = sum.get(ks[i]), l = Mh(a[0], a[1], a[2]) || 1; out[j] = a[0] / l; out[j + 1] = a[1] / l; out[j + 2] = a[2] / l; }
  if (g.userData.smooth) return; g.userData.smooth = true;
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

// 머리 피부 매끈하게: 같은 자리 정점을 묶고, 삼각형을 4개로 나눈 뒤 Taubin 평활(부피가 줄지 않음)을 한다.
// 목 경계(열린 가장자리)는 그대로 둬서 몸과 틈이 생기지 않는다. 부품마다 처음 한 번만, 피부 하나만 쓰는 메시에만.
function* beautifyG(g) {
  if (g.userData.bty || !g.index || g.groups.length > 1) return;
  const pos = g.attributes.position, nor = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  if (!si || !sw) { g.userData.bty = true; return; }
  const key = new Map(), rep = [], idOf = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    if (!(i & 511)) yield;
    const k = `${Mr(pos.getX(i) * 2e4)},${Mr(pos.getY(i) * 2e4)},${Mr(pos.getZ(i) * 2e4)}`;
    let id = key.get(k); if (id == null) { id = rep.length; key.set(k, id); rep.push(i); } idOf[i] = id;
  }
  const P = [], W = [];
  yield;
  for (const i of rep) {
    P.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
    const m = new Map(); for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > 0) m.set(si.getComponent(i, c), w); } W.push(m);
  }
  const ix = g.index, T = [];
  for (let t = 0; t < ix.count; t += 3) { const a = idOf[ix.getX(t)], b = idOf[ix.getX(t + 1)], c = idOf[ix.getX(t + 2)]; if (a !== b && b !== c && a !== c) T.push(a, b, c); }
  const ec = new Map(), ek = (a, b) => a < b ? a * 1e6 + b : b * 1e6 + a;
  yield;
  for (let t = 0; t < T.length; t += 3) { if (!(t % 1536)) yield; for (const [a, b] of [[T[t], T[t + 1]], [T[t + 1], T[t + 2]], [T[t + 2], T[t]]]) ec.set(ek(a, b), (ec.get(ek(a, b)) || 0) + 1); }
  const mid = new Map(), mix = (a, b) => { const m = new Map(); for (const [j, w] of W[a]) m.set(j, w / 2); for (const [j, w] of W[b]) m.set(j, (m.get(j) || 0) + w / 2); return m; };
  const fixed = new Set();
  const mp = (a, b) => {
    const k = ek(a, b); let id = mid.get(k);
    if (id == null) { id = P.length; P.push(P[a].map((v, c) => (v + P[b][c]) / 2)); W.push(mix(a, b)); mid.set(k, id); if (ec.get(k) === 1) fixed.add(id); }
    return id;
  };
  for (const [k, n] of ec) if (n === 1) { fixed.add(Mf(k / 1e6)); fixed.add(k % 1e6); }
  const T2 = [];
  for (let t = 0; t < T.length; t += 3) {
    if (!(t % 768)) yield;
    const [a, b, c] = [T[t], T[t + 1], T[t + 2]], ab = mp(a, b), bc = mp(b, c), ca = mp(c, a);
    T2.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const nb = P.map(() => new Set());
  for (let t = 0; t < T2.length; t += 3) { if (!(t % 1536)) yield; for (const [a, b] of [[T2[t], T2[t + 1]], [T2[t + 1], T2[t + 2]], [T2[t + 2], T2[t]]]) { nb[a].add(b); nb[b].add(a); } }
  for (let it = 0; it < 6; it++) {
    yield;
    const lam = it % 2 ? -.53 : .5, Q = P.map(p => p.slice());
    for (let i = 0; i < P.length; i++) {
      if (!(i & 511)) yield;
      if (fixed.has(i) || !nb[i].size) continue;
      const av = [0, 0, 0]; for (const j of nb[i]) for (let c = 0; c < 3; c++) av[c] += Q[j][c] / nb[i].size;
      for (let c = 0; c < 3; c++) P[i][c] += lam * (av[c] - Q[i][c]);
    }
  }
  const n = P.length, pa = new Float32Array(n * 3), sa = new Uint16Array(n * 4), wa = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    if (!(i & 511)) yield;
    pa.set(P[i], i * 3);
    const top = [...W[i]].sort((x, y) => y[1] - x[1]).slice(0, 4), tot = top.reduce((s, x) => s + x[1], 0) || 1;
    top.forEach(([j, w], c) => { sa[i * 4 + c] = j; wa[i * 4 + c] = w / tot; });
  }
  yield;
  if (g.userData.bty) return; g.userData.bty = true;
  for (const k of Object.keys(g.attributes)) g.deleteAttribute(k);
  g.setAttribute('position', new THREE.BufferAttribute(pa, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(sa, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(wa, 4));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(T2) : new Uint16Array(T2), 1)); g.clearGroups();
  g.computeVertexNormals(); g.computeBoundingSphere(); g.userData.smooth = true;
  const bnd = new Uint8Array(n); for (const i of fixed) bnd[i] = 1; g.userData.bnd = bnd;
  void nor;
}

function mainMat(mesh) {
  const mats = [].concat(mesh.material); let best = -1, sz = -1;
  for (const gr of grps(mesh.geometry)) {
    const m = mats[gr.materialIndex];
    if (m && !isSkin(m.name) && !isFace(m.name) && gr.count > sz) { sz = gr.count; best = gr.materialIndex; }
  }
  return best;
}

function faceDepth(s, x, y) {
  if (!s.sf?.length) return null;
  const k = x.toFixed(2) + ',' + y.toFixed(2);
  if (s.dp.has(k)) return s.dp.get(k);
  ray.set(midOf(s).addScaledVector(s.rt, x * s.d).addScaledVector(s.u, y * s.d).addScaledVector(s.f, 3 * s.d), s.f.clone().negate());
  const hit = ray.intersectObjects(s.sf, false)[0], z = hit ? 3 - hit.distance / s.d : null;
  s.dp.set(k, z); return z;
}

function buildFaceMesh(s, fIdx, fx) {
  if (!s || !(fIdx || fx.brow || fx.mouth || fx.cheek || fx.beard)) return null;
  const P = [], N = [], C = [], { d, rt, u, f, l, r } = s, H = AM.hex;
  const q = Q4().setFromRotationMatrix(M4().makeBasis(rt.clone().negate(), u, f)).normalize();
  const tM = M4(), tP = V3(), tQ = Q4(), tS = V3(), tZ = Q4(), zA = V3(0, 0, 1), v = V3(), nr = V3(), nm = new THREE.Matrix3(), col = new THREE.Color(), tn = Q4();
  let ax = rt, af = f, qe = q;
  const eyeR = [], browR = [];
  const push = (sg, hex, c, sx, sy, sz, ox = 0, oy = 0, oz = 0, rz = 0) => {
    col.setHex(hex);
    tP.copy(c).addScaledVector(ax, ox * d).addScaledVector(u, oy * d).addScaledVector(af, (oz + .072) * d);
    tQ.copy(qe); if (rz) tQ.multiply(tZ.setFromAxisAngle(zA, rz)); tQ.normalize();
    tM.compose(tP, tQ, tS.set(sx * d, sy * d, sz * d)); nm.getNormalMatrix(tM);
    const pA = sg.attributes.position, nA = sg.attributes.normal, ix = sg.index, cnt = ix ? ix.count : pA.count;
    for (let k = 0; k < cnt; k++) {
      const vi = ix ? ix.getX(k) : k;
      v.fromBufferAttribute(pA, vi).applyMatrix4(tM); P.push(v.x, v.y, v.z);
      if (nA) { nr.fromBufferAttribute(nA, vi).applyMatrix3(nm).normalize(); N.push(nr.x, nr.y, nr.z); } else N.push(af.x, af.y, af.z);
      C.push(col.r, col.g, col.b);
    }
  };
  const bHex = new THREE.Color(fx.hair || AVC[29]).multiplyScalar(.8).getHex();
  for (const [sd, c] of [[-1, l], [1, r]]) {
    tn.setFromAxisAngle(u, sd * .32); ax = rt.clone().applyQuaternion(tn); af = f.clone().applyQuaternion(tn); qe = tn.clone().multiply(q).normalize();
    const dz = (qx, qy, bs) => { const fv = faceDepth(s, sd * .5 + qx, qy); return fv == null ? bs : Mx(bs, fv - .045); };
    const bz = dz(sd * .02, .37, .012), cz = dz(sd * .1, -.44, .014), wink = fIdx === 6 && sd > 0, e = UI.eyeCfg[fIdx] || (fIdx === 6 && !wink ? UI.eyeCfg[1] : null);
    const disc = (h, sx, sy, ox, oy) => push(FGEO.disc, h, c, sx, sy, 1, ox, oy, cz + .004), e0 = P.length / 3;
    if (e) {
      const M = [1, e.w, e.h, e.r, e.r * (e.shine || 1), sd * e.w, sd, (e.tilt || 0) * -sd];
      for (const [g, ck, xm, xk, ym, yk, sz, oxm, oxk, oym, oyk, oz, rzm, rzk, cond] of AM.stdEye)
        if (!(cond === 1 && !e.lash) && !(cond === 2 && !e.lower)) push(FGEO[g], ck ? H[ck] : e.iris, c, M[xm] * xk, M[ym] * yk, sz, M[oxm] * oxk, M[oym] * oyk, oz, M[rzm] * rzk);
      if (e.blush) disc(H.blush, .14, .075, sd * .1, -.44);
    } else {
      for (const a of AM.eyes[wink ? 4 : fIdx] || []) push(FGEO[a[0]], a[1], c, ...a.slice(2));
      if (fIdx === 4) disc(H.blush, .14, .075, sd * .1, -.42);
    }
    // 볼터치는 눈 블록 안에서 그려지므로 눈 범위에서 빼려고 눈 정점만 따로 센다(깜빡임은 eyeR 범위만 누른다)
    eyeR.push([e0, P.length / 3]);
    // 눈썹은 눈(속눈썹 포함) 위끝보다 확실히 위에: 큰 눈(e.h .25 이상)에서 고정 높이 .37이면 가까이서 눈썹이 윗눈꺼풀을 덮었다.
    // 눈 위끝 = 흰자 반지름 1.02h + 속눈썹 두께, 거기서 얼굴 크기의 .07 띄운다. 아치형(arc)은 중심이 아래끝이라 반 높이를 더하지 않는다
    const br = AM.brows[fx.brow], eT = e ? e.h * 1.02 + .04 : .3;
    const b0 = P.length / 3;
    if (br) { const by = Mx(br[5], eT + .07 + (br[0] === 'arc' ? 0 : br[2] / 2)); push(FGEO[br[0]], bHex, c, br[1], br[2], br[3], sd * br[4], by, by === br[5] ? bz : dz(sd * .02, by, .012), sd * br[6]); }
    browR.push([b0, P.length / 3]);
    if (fx.cheek === 1 && !e?.blush && fIdx !== 4) disc(H.blush, .14, .075, sd * .1, -.44);
    else if (fx.cheek === 2) for (const [xo, yo] of AM.freckles) disc(H.freckle, .026, .026, sd * (.06 + xo), yo);
    else if (fx.cheek === 3 && sd > 0) disc(H.mole, .022, .022, sd * .16, -.52);
    else if (fx.cheek === 4) { disc(H.blush, .2, .11, sd * .11, -.45); disc(H.white, .03, .03, sd * .17, -.4); }
  }
  // 수염(입보다 뒤에 그려 입이 늘 보이게): 1 수염 자국은 피부와 머리색을 섞은 옅은 색, 2 콧수염, 3 턱수염(+콧수염), 4 구레나룻까지 짙게
  if (fx.beard) {
    ax = rt; af = f; qe = q;
    const mid = midOf(s), b = fx.beard, hc = new THREE.Color(fx.hair || AVC[29]), sk = new THREE.Color(fx.skin || DEF_SKIN);
    const mix = k => sk.clone().lerp(hc, k).getHex(), dk = hc.clone().multiplyScalar(.85).getHex();
    const at = (y, sx, sy, hex, ox = 0, oz = -.012, rz = 0) => { const fv = faceDepth(s, ox, y); push(FGEO.disc, hex, mid, sx, sy, 1, ox, y, (fv == null ? -.04 : fv - .04) + oz, rz); };
    // 크리틱(2026-12-12): 짙은 턱 원 하나는 구멍이나 입마개처럼 보였다. 턱수염은 피부와 섞은 넓은 타원 위에 짙은 가운데, 구레나룻은 턱선 띠로
    if (b === 1 || b === 4) { const k = b === 4 ? .4 : .26; at(-.95, .6, .34, mix(k)); at(-.63, .3, .07, mix(k)); if (b === 4) for (const sd of [-1, 1]) at(-.5, .09, .3, mix(k), sd * .56); }
    if (b >= 2) for (const sd of [-1, 1]) at(-.62, .15, .045, mix(.85), sd * .1, -.006, sd * -.18);
    if (b >= 3) { at(-1.0, .24, .13, mix(.45), 0, -.009); at(-1.03, .13, .08, mix(.75), 0, -.008); }
  }
  const mp = AM.mouths[fx.mouth];
  if (mp) {
    ax = rt; af = f; qe = q;
    const mid = midOf(s), y = -.76, fv = faceDepth(s, 0, y), z = fv == null ? -.04 : fv - .04;
    for (const [g, hex, sx, sy, sz, ox, oy, oz, rz] of mp) push(FGEO[g], hex, mid, sx, sy, sz, ox, y + oy, z + oz, rz);
  }
  faceMat.gradientMap ||= gradMap();
  if (!P.length) return null;
  const fm = Object.assign(new THREE.Mesh(makeGeo({ pos: new Float32Array(P), norm: new Float32Array(N), col: new Float32Array(C) }), faceMat), { name: AVC[9], renderOrder: 2 });
  // 깜빡임 준비: 눈마다 정점 범위, 중심, 원래 위치. 볼터치(가운데가 눈보다 한참 아래)는 빼고 눈 높이 근처 정점만 누른다
  const pa = fm.geometry.attributes.position, eyes = [];
  for (const [a, b] of eyeR) {
    if (b <= a) continue;
    const ctr = V3(); let n = 0; for (let i = a; i < b; i++) { ctr.add(v.fromBufferAttribute(pa, i)); n++; } ctr.divideScalar(n);
    let vs = []; for (let i = a; i < b; i++) vs.push(i);
    for (let it = 0; it < 2; it++) {
      vs = vs.filter(i => Ma(v.fromBufferAttribute(pa, i).sub(ctr).dot(u)) < .36 * d); if (!vs.length) break;
      ctr.set(0, 0, 0); for (const i of vs) ctr.add(v.fromBufferAttribute(pa, i)); ctr.divideScalar(vs.length);
    }
    if (!vs.length) continue;
    eyes.push({ ctr, vs });
  }
  if (eyes.length) fm.userData.blink = { eyes, up: u.clone(), base: Float32Array.from(pa.array), k: 1 };
  // 얼굴 크리틱용: 눈썹 아래끝과 눈 위끝 사이 간격(얼굴 크기 d 단위). 음수면 눈썹이 눈을 덮는다
  fm.userData.face = { gap: () => { let g = 1 / 0; for (let k = 0; k < Math.min(eyes.length, browR.length); k++) { let lo = 1 / 0, hi = -1 / 0; for (let i = browR[k][0]; i < browR[k][1]; i++) lo = Mn(lo, v.fromBufferAttribute(pa, i).dot(u)); for (const i of eyes[k].vs) hi = Mx(hi, v.fromBufferAttribute(pa, i).dot(u)); if (browR[k][1] > browR[k][0]) g = Mn(g, (lo - hi) / d); } return g; } };
  return fm;
}

export function createAvatarManager({ st, camera, coll, skins, getPerson, setSkinMode, setMode, assetUrl, onToast }) {
  const loader = new GLTFLoader(), gltfC = new Map(), paintC = new Map(), eyeS = new Map(), meas = new Map(), tuck = new WeakSet(), hairC = new Map();
  const bodies = new Map(), parts = new Map(), presets = new Map(), order = [], origC = new Map(), origH = new Map();
  let tab = 'look', genOpt = { vibe: '', theme: '' }, genMsg = null, critMsg = null, realMsg = null;
  let clipN = { ...AM.clips }, act = null, prof = null, status = AVC[25], readyP = null, lGen = 0, waveT = 0;
  let shCast = true;
  let wOpen = false, draft = null, before = null, camR = null, prevSk = 'suit', panelEl = null, bodyEl = null, topBtn = null;

  // 플레이어 말고 따로 사는 몸(분신 등). 캐시를 비울 때 이 몸들이 쓰는 지오메트리도 지킨다
  const live = new Set(), inUse = f => (act && f(act)) || [...live].some(f);
  const resA = p => (assetUrl ? assetUrl(p) : p);
  const fGltf = u => gltfC.get(u) || gltfC.set(u, loader.loadAsync(u).catch(e => { gltfC.delete(u); throw e; })).get(u);
  const paintFor = (src, hex, dk) => {
    const k = `${src.uuid}|${hex || ''}${dk ? 'd' : ''}`;
    let m = paintC.get(k);
    if (!m) { m = src.clone(); if (hex && m.color) { m.color.set(hex); if (dk) m.color.multiplyScalar(.72); } nightOf(m); paintC.set(k, m); }
    return m;
  };

  function findEyes(pid, src) {
    if (eyeS.has(pid)) return eyeS.get(pid);
    let out = null;
    try {
      const g = src.geometry, pos = g.attributes.position, ms = [].concat(src.material), m = headSpace(src);
      const gr = grps(g).filter(x => isEye(ms[x.materialIndex]?.name)).sort((a, b) => a.count - b.count)[0];
      if (m && gr && gr.count <= 600) {
        const v = V3(), L = [], R = [];
        for (let k = gr.start; k < gr.start + gr.count; k++) { v.fromBufferAttribute(pos, g.index ? g.index.getX(k) : k).applyMatrix4(m); (v.x >= 0 ? L : R).push(v.clone()); }
        const mn = a => a.reduce((s, x) => s.add(x), V3()).multiplyScalar(1 / a.length);
        if (L.length && R.length) {
          const l = mn(L), r = mn(R), rt = r.clone().sub(l), d = rt.length(); rt.normalize();
          const f = V3(0, 0, 1).transformDirection(m); f.addScaledVector(rt, -f.dot(rt)).normalize();
          const u = V3().crossVectors(f, rt).normalize(); if (u.y < 0) u.negate();
          if (d > 1e-4) out = { l, r, rt, f, u, d };
        }
      }
    } catch {}
    if (out) eyeS.set(pid, out); return out;
  }

  function tuckBangs(src, s, mm) {
    const g = src.geometry; if (tuck.has(g)) return; tuck.add(g);
    const m = mm || headSpace(src); if (!m) return;
    const inv = m.clone().invert(), pos = g.attributes.position, v = V3(), q = V3(), { d, rt, u, f } = s; let ch = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      for (const e of [s.l, s.r]) {
        q.copy(v).sub(e); const x = q.dot(rt), y = q.dot(u), z = q.dot(f);
        if (Ma(x) < .34 * d && y > -.3 * d && y < .4 * d && z > -.25 * d) { v.addScaledVector(f, -.35 * d - z).applyMatrix4(inv); pos.setXYZ(i, v.x, v.y, v.z); ch++; break; }
      }
    }
    if (ch) pos.needsUpdate = true;
  }

  function getHairGeos(sid, hSc, did, dst) {
    const k = sid + '>' + did, hit = lruG(hairC, k); if (hit) return hit;
    let ss = null; const list = [], out = [];
    onSk(hSc, o => { ss ||= findEyes(sid, o); if (isHair(o.material?.name)) list.push(o); });
    if (ss) {
      const bas = s => M4().makeBasis(s.rt, s.u, s.f).scale(V3(s.d, s.d, s.d)).setPosition(midOf(s));
      const M = bas(dst).multiply(bas(ss).invert()), v = V3(), n = V3(), nm = new THREE.Matrix3(), mid = midOf(dst);
      for (const o of list) {
        const g = o.geometry, m = M4().multiplyMatrices(M, headSpace(o)), pos = g.attributes.position, nor = g.attributes.normal; nm.getNormalMatrix(m);
        const P = xfPos(pos, m, v), N = nor ? new Float32Array(pos.count * 3) : null, kp = new Uint8Array(pos.count);
        for (let i = 0; i < pos.count; i++) {
          if (nor) { n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); N[i * 3] = n.x; N[i * 3 + 1] = n.y; N[i * 3 + 2] = n.z; }
          v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).sub(mid);
          kp[i] = v.dot(dst.u) < -.45 * dst.d && v.dot(dst.f) > -.1 * dst.d && Ma(v.dot(dst.rt)) < .95 * dst.d ? 0 : 1;
        }
        const ix = [], src = g.index?.array, cnt = src ? src.length : pos.count;
        for (let t = 0; t < cnt; t += 3) { const a = src ? src[t] : t, b = src ? src[t + 1] : t + 1, c = src ? src[t + 2] : t + 2; if (kp[a] && kp[b] && kp[c]) ix.push(a, b, c); }
        if (!ix.length) continue;
        const geo = makeGeo({ pos: P, norm: N, idx: new Uint32Array(ix) }); if (!nor) geo.computeVertexNormals();
        smoothNormals(geo); tuckBangs({ geometry: geo }, dst, M4()); out.push({ geo, mat: toonOf(o.material) });
      }
    }
    hairC.set(k, out);
    while (hairC.size > 10) {
      const ok = [...hairC.keys()].find(x => !inUse(i => hairC.get(x).some(it => i.pc.some(p => p.m.geometry === it.geo))));
      if (!ok) break;
      for (const it of hairC.get(ok) || []) it.geo.dispose();
      hairC.delete(ok);
    }
    return out;
  }

  const listFor = (b, s) => order.map(id => parts.get(id)).filter(p => p.body === b && p.slot === s);
  const firstPre = b => [...presets.values()].find(p => !b || p.body === b);
  const hairIdOf = p => p?.hair && p.hair !== p.head && UI.hairTargets.has(p.head) && UI.hairStyles.some(h => h[0] === p.hair) && parts.has(p.hair) ? p.hair : null;

  function normalize(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    let base = presets.get(raw.outfit) || presets.get(raw.preset) || null;
    const body = bodies.has(raw.body) ? raw.body : base?.body || firstPre()?.body || [...bodies.keys()][0] || 'm';
    if (!base || base.body !== body) base = firstPre(body) || {};
    const out = { version: 2, body, preset: presets.has(raw.preset) ? raw.preset : base.id || null, colors: {} };
    for (const s of PARTS) {
      const w = parts.get(raw[s]), fb = parts.get(base[s]);
      out[s] = w?.body === body && w.slot === s ? w.id : fb?.body === body && fb.slot === s ? fb.id : listFor(body, s)[0]?.id;
    }
    const lo = parts.get(out.legs)?.outfit;
    if (UI.lockLegs.has(body + '-' + lo) && parts.get(out.feet)?.outfit !== lo) { const mf = listFor(body, AVC[34]).find(p => p.outfit === lo); if (mf) out.feet = mf.id; }
    out.hair = typeof raw.hair === 'string' && UI.hairStyles.some(h => h[0] === raw.hair) && UI.hairTargets.has(out.head) ? raw.hair : null;
    const cl = (v, a, d) => Number.isInteger(v) && v >= 0 && v < a.length ? v : d;
    out.face = cl(raw.face, UI.faces, 1); out.brow = cl(raw.brow, UI.brows, 0); out.mouth = cl(raw.mouth, UI.mouths, 1); out.cheek = cl(raw.cheek, UI.cheeks, 1);
    const SA = AM.style.acc, hx = x => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
    out.acc = {};
    for (const [k, v] of Object.entries(raw.acc || {})) if (SA[k] && Array.isArray(v) && SA[k].items.some(it => it[0] === v[0])) out.acc[k] = [v[0], hx(v[1]) ? v[1].toLowerCase() : SA[k].items.find(it => it[0] === v[0])[2]];
    const ci = v => Number.isInteger(v) && v >= -2 && v <= 2 ? v : 0; out.ht = ci(raw.ht); out.hs = ci(raw.hs); out.bw = ci(raw.bw); out.bd = Number.isInteger(raw.bd) && raw.bd >= 0 && raw.bd <= 4 ? raw.bd : 0;
    if (Number.isFinite(raw.heightM) && raw.heightM >= .8 && raw.heightM <= 2.3) {
      out.heightM = raw.heightM;
      out.ht = Mx(-2, Mn(2, Mr((LK.heightScale(out) - 1) / .04)));
    }
    out.fs = Number.isInteger(raw.fs) && raw.fs >= 0 && raw.fs < AM.style.faceShape.length ? raw.fs : 1; out.ns = Number.isInteger(raw.ns) && raw.ns >= 0 && raw.ns < AM.style.noseShape.length ? raw.ns : 1;
    for (const k of COLORS) { const x = raw.colors?.[k] ?? (raw.preset && base.id === raw.preset ? base.colors?.[k] : null); if (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x)) out.colors[k] = x.toLowerCase(); }
    return out;
  }

  // 코디,부품 이름은 [한국어, 영어] 쌍: 영어 화면에선 영어를 쓴다 (로마자로 바뀌어 'Jeongjang A'가 되던 문제)
  const lbl = p => p.label?.[globalThis.__i18n?.on ? 1 : 0] || p.label?.[0] || p.id;
  const sameP = (a, b) => a && b && a.body === b.body && PARTS.every(s => a[s] === b[s]) && (hairIdOf(a) || null) === (hairIdOf(b) || null);
  const dispInst = ins => {
    if (!ins) return;
    if (ins.phone) { ins.phone.geometry.dispose(); ins.phone.material.dispose(); }
    ins.mx.stopAllAction(); ins.mx.uncacheRoot(ins.m); ins.w.removeFromParent();
    dispFm(ins); dispAcc(ins); if (ins.ft) { ins.ft.rt.dispose(); for (const m of ins.ft.mats.values()) m.dispose(); ins.ft = null; }
    for (const pc of ins.pc) pc.m.skeleton?.dispose();
  };
  // 머리 소품 자리: 머리 뼈 공간에서 눈 사이 중점 기준, 눈 간격 단위로 잰 윗머리(머리카락 포함)와 피부 범위
  function* headExtG(pc, s) {
    const mid = midOf(s), v = V3(), pts = [], e = { x0: 9, x1: -9, y0: 9, y1: -9, z0: 9, z1: -9, sx0: 9, sx1: -9, sz0: 9, sz1: -9 };
    for (const x of pc) {
      if (x.sl !== AVC[32] || !x.m.visible) continue;
      const g = x.m.geometry, pos = g.attributes.position, ix = g.index, M = x.m.isSkinnedMesh ? headSpace(x.m) : null;
      for (const gr of grps(g)) {
        const sk = isSkin(x.src[gr.materialIndex]?.name || x.src[0]?.name);
        for (let k = gr.start, n = Mn(gr.start + gr.count, ix ? ix.count : pos.count), c = 0; k < n; k += 2) {
          if (!(++c & 511)) yield;
          v.fromBufferAttribute(pos, ix ? ix.getX(k) : k); if (M) v.applyMatrix4(M); v.sub(mid);
          const X = v.dot(s.rt) / s.d, Y = v.dot(s.u) / s.d, Z = v.dot(s.f) / s.d;
          if (sk) { e.sx0 = Mn(e.sx0, X); e.sx1 = Mx(e.sx1, X); e.sz0 = Mn(e.sz0, Z); e.sz1 = Mx(e.sz1, Z); }
          if (Y > .3 && pts.length < 4500) pts.push(X, Y, Z);
          if (Y > -.3) { e.x0 = Mn(e.x0, X); e.x1 = Mx(e.x1, X); e.y1 = Mx(e.y1, Y); e.z0 = Mn(e.z0, Z); e.z1 = Mx(e.z1, Z); }
        }
      }
    }
    if (e.sx1 < e.sx0) return null;
    e.pts = pts;
    yield;
    const f1 = faceDepth(s, .5, 0) ?? -9; yield; const fz = Mx(f1, faceDepth(s, -.5, 0) ?? -9); e.fz = fz > -9 ? fz : e.sz1 * .85;
    return e;
  }
  // 가방 자리: 윗옷 중 몸통 뼈(배,몸통,가슴)에 붙은 정점을 가슴 뼈 공간으로 옮겨 잰 범위
  function chestFrame(pc, chb) {
    const x = pc.filter(c => c.sl === 'top' && c.m.isSkinnedMesh && !c.src.every(m => isSkin(m.name))).sort((a, b) => b.m.geometry.attributes.position.count - a.m.geometry.attributes.position.count)[0];
    if (!x) return null;
    const sk = x.m.skeleton, ci = sk.bones.indexOf(chb); if (ci < 0) return null;
    // 팔,손,목,머리에 주로 붙은 정점은 빼고 남는 몸통 정점만 잰다
    const keep = new Set(sk.bones.map((b, i) => /Arm|Wrist|Index|Middle|Ring|Pinky|Thumb|Shoulder|Neck|Head|Leg|Foot|^PT/.test(b.name) ? -1 : i).filter(i => i >= 0));
    const M = M4().multiplyMatrices(sk.boneInverses[ci], x.m.bindMatrix), g = x.m.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const f = V3(0, 0, 1).transformDirection(M), u = V3(0, 1, 0).transformDirection(M), rt = V3().crossVectors(u, f).normalize(), v = V3();
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, n = 0;
    for (let i = 0; i < pos.count; i++) {
      let bi = 0, bw = -1; for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > bw) { bw = w; bi = si.getComponent(i, c); } }
      if (!keep.has(bi)) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(M); const X = v.dot(rt), Y = v.dot(u), Z = v.dot(f); n++;
      x0 = Mn(x0, X); x1 = Mx(x1, X); y0 = Mn(y0, Y); y1 = Mx(y1, Y); z0 = Mn(z0, Z); z1 = Mx(z1, Z);
    }
    if (n < 20) return null;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    return { rt, u, f, o: V3().addScaledVector(rt, cx).addScaledVector(u, cy).addScaledVector(f, cz), w: (x1 - x0) / 2, h: y1 - y0, dz: z1 - cz, back: cz - z0 };
  }
  // 얼굴형과 코: 피부 정점만 머리 공간(눈 사이 중점, 눈 간격 단위)에서 옮긴 복제본. 드로콜, 텍스처 추가 없음
  const shapeC = new Map(), sstep = (a, b, x) => { const t = Mn(1, Mx(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const shapedGeo = (m, g0, s, fs, ns) => runG(shapedGeoG(m, g0, s, fs, ns));
  function* shapedGeoG(m, g0, s, fs, ns) {
    const k = g0.uuid + '|' + fs + '|' + ns; let g = shapeC.get(k); if (g) return g;
    const F = AM.style.faceShape[fs] || [0, 0, 0, 0], N = AM.style.noseShape[ns] || 0, M = headSpace(m), Mi = M.clone().invert(), mid = midOf(s), v = V3();
    g = g0.clone(); const pos = g.attributes.position, n = pos.count, X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n);
    let chin = 0, base = 0, bn = 0, zf = -9;
    for (let i = 0; i < n; i++) {
      if (!(i & 511)) yield;
      v.fromBufferAttribute(pos, i).applyMatrix4(M).sub(mid); X[i] = v.dot(s.rt) / s.d; Y[i] = v.dot(s.u) / s.d; Z[i] = v.dot(s.f) / s.d;
      zf = Mx(zf, Z[i]);
    }
    const bnd = g0.userData.bnd; let bY = -9;
    if (bnd) for (let i = 0; i < n; i++) if (bnd[i] && Y[i] < -.4) bY = Mx(bY, Y[i]); // 목 쪽 열린 가장자리(위쪽 가장자리는 머리카락 속)
    for (let i = 0; i < n; i++) {
      if (!(i & 1023)) yield;
      if (Z[i] > zf - 1.2 && Y[i] > bY + .3) chin = Mn(chin, Y[i]);
      if (Ma(X[i]) > .38 && Ma(X[i]) < .55 && Y[i] < -.15 && Y[i] > -.7 && Z[i] > zf - .8) { base += Z[i]; bn++; }
    }
    base = bn ? base / bn : zf - .2;
    const [slim, round, short, egg] = F;
    for (let i = 0; i < n; i++) {
      if (!(i & 511)) yield;
      let x = X[i], y = Y[i], z = Z[i];
      // 앞쪽(얼굴) 정점만, 눈 아래부터 턱까지 점점 세게. 목 아래와 뒤통수는 그대로
      const front = sstep(zf - 2, zf - .9, z), jw = sstep(-.2, chin, y) * front * (bY > -9 ? sstep(bY, bY + .3, y) : 1);
      if (jw > 0) {
        const cheek = 4 * jw * (1 - jw);
        x *= 1 - slim * jw * jw - egg * jw + round * cheek;
        y += short * jw * jw - slim * .08 * jw;
        z -= short * .25 * jw * jw;
      }
      if (N) { const nw = (1 - sstep(.12, .38, Ma(x))) * sstep(-.05, -.25, y) * (1 - sstep(-.6, -.85, y)); if (nw > 0 && z > base) z = base + (z - base) * (1 + N * nw); }
      if (x === X[i] && y === Y[i] && z === Z[i]) continue;
      v.copy(mid).addScaledVector(s.rt, x * s.d).addScaledVector(s.u, y * s.d).addScaledVector(s.f, z * s.d).applyMatrix4(Mi);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    yield; g.computeVertexNormals(); yield; g.computeBoundingSphere();
    shapeC.set(k, g);
    while (shapeC.size > 12) { const old = [...shapeC.keys()].find(q => !inUse(i => i.pc.some(x => x.m.geometry === shapeC.get(q)))); if (!old) break; shapeC.get(old).dispose(); shapeC.delete(old); }
    return g;
  }
  const dispAcc = ins => { for (const m of ins.am) { m.removeFromParent(); m.geometry.dispose(); } ins.am = []; ins.ak = ''; };
  function dressInst(ins, p) {
    // 체형 bw: 키는 그대로 두고 몸 너비만(대표 BMI 비의 제곱근, public/avatar/look.js WIDTH). 거리 시민도 같은 표로 넓힌다
    const k = LK.heightScale(p), hk = 1 + .07 * (p.hs | 0), wk = WIDTH[(p.bw | 0) + 2] || 1;
    ins.w.scale.set(ins.sc0 * k * wk, ins.sc0 * k, ins.sc0 * k * wk); ins.w.position.y = ins.wy = -ins.minY * ins.sc0 * k;
    ins.sh.forEach((e, i) => { e[1] = ins.sh0[i][1].clone(); if (e[0].name === AVC[23]) e[1].multiplyScalar(hk); e[0].scale.copy(e[1]); });
    const fk = (p.fs ?? 1) + '|' + (p.ns ?? 1);
    if (ins.fsk !== fk && ins.sp) {
      ins.fsk = fk;
      for (const x of ins.pc) if (x.sl === AVC[32] && x.m.isSkinnedMesh && x.src.length === 1 && isSkin(x.src[0].name) && x.m.geometry.userData.bty !== undefined || x.g0) {
        x.g0 ||= x.m.geometry; x.m.geometry = (p.fs ?? 1) || (p.ns ?? 1) ? shapedGeo(x.m, x.g0, ins.sp, p.fs ?? 1, p.ns ?? 1) : x.g0;
      }
    }
    const ak = JSON.stringify(p.acc || {}); if (ins.ak === ak) return;
    dispAcc(ins); ins.ak = ak;
    const add = (g, par) => { if (!g || !par) return; const m = Object.assign(new THREE.Mesh(g, accMat), { name: 'avatar-acc', castShadow: shCast, frustumCulled: false }); par.add(m); ins.am.push(m); };
    accMat.gradientMap ||= gradMap();
    if (ins.hx) add(buildHeadAcc(ins.sp, ins.hx, p.acc || {}, darkHex), ins.hb);
    if (ins.cb) add(buildBackAcc(ins.cb, p.acc || {}, darkHex), ins.chb);
  }

  const nf = () => new Promise(r => setTimeout(r, 0));
  // 아바타 만들기 시간 예산: 4 ms를 넘으면 다음 태스크로 넘긴다(폰에서 한 번에 수백 ms 멈추던 것). 결과는 같다
  let bT = 0;
  const gap = async () => { if (performance.now() - bT > 4) { await nf(); bT = performance.now(); } };
  const sliceG = async it => { for (;;) { await gap(); const r = it.next(); if (r.done) return r.value; } };
  // 같은 지오메트리를 두 작업이 함께 고치지 않게 진행 중 약속을 나눠 기다린다
  const inF = new WeakMap(), once = (g, k, mk) => { let m = inF.get(g); if (!m) inF.set(g, m = {}); return m[k] ||= sliceG(mk(g)); };
  // 키 재기(Box3.setFromObject(model, true)와 같은 계산, 정점 256개마다 쉬어 감)
  function* measG(model) {
    const L = []; let ok = true;
    model.traverse(o => { if (o.geometry !== undefined) { if (!o.geometry.getAttribute('position') || o.isInstancedMesh || o.isBatchedMesh) ok = false; L.push(o); } });
    if (!ok) return new THREE.Box3().setFromObject(model, true);
    const b = new THREE.Box3(), v = V3();
    for (const o of L) {
      o.updateWorldMatrix(false, false);
      const pa = o.geometry.getAttribute('position');
      for (let i = 0; i < pa.count; i++) { if (!(i & 255)) yield; if (o.isMesh === true) o.getVertexPosition(i, v); else v.fromBufferAttribute(pa, i); v.applyMatrix4(o.matrixWorld); b.expandByPoint(v); }
    }
    return b;
  }
  async function buildInst(p) {
    const body = bodies.get(p.body), hId = hairIdOf(p);
    const [base, hGltf, ...pg] = await Promise.all([fGltf(body.url), hId ? fGltf(parts.get(hId).url) : null, ...PARTS.map(s => fGltf(parts.get(p[s]).url))]);
    // 무거운 정점 작업은 프레임을 나눠 한다(한 프레임에 몰려 멈칫하지 않게): 머리 피부 다듬기는 부품마다 처음 한 번
    await nf(); bT = performance.now();
    const model = base.scene.clone(true), byN = new Map(), pc = []; let sp = null;
    model.traverse(o => { if (o.name) byN.set(o.name, o); });
    for (let i = 0; i < PARTS.length; i++) {
      const sl = PARTS[i], L = []; onSk(pg[i].scene, o => L.push(o));
      for (const src of L) {
        await once(src.geometry, 'f32P', floatGeoG);
        if (sl === AVC[32] && !Array.isArray(src.material) && isSkin(src.material?.name)) await once(src.geometry, 'btyP', beautifyG);
        await once(src.geometry, 'smP', smoothNormalsG); src.material = toonAll(src.material);
      const m = new THREE.SkinnedMesh(src.geometry, src.material); m.name = src.name; m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale);
      (byN.get(src.parent?.name) || model).add(m);
      const bones = src.skeleton.bones.map(b => byN.get(b.name)); if (bones.some(b => !b)) throw Error(p[sl]);
      m.bind(new THREE.Skeleton(bones, src.skeleton.boneInverses), src.bindMatrix); m.castShadow = shCast; m.receiveShadow = m.frustumCulled = false;
      pc.push({ m, src: [].concat(src.material), sl, mn: mainMat(src) });
      if (sl === AVC[32]) sp ||= findEyes(p.head, src);
      }
    }
    await gap();
    if (sp) {
      const tb = []; onSk(pg[0].scene, src => { if (!isSkin(src.material?.name) && !isFace(src.material?.name)) tb.push(src); });
      for (const src of tb) { await gap(); tuckBangs(src, sp); }
      if (!sp.sf) {
        const list = [], v = V3();
        onSk(pg[0].scene, o => {
          if (!isSkin(o.material?.name)) return;
          const m = headSpace(o); if (!m) return;
          list.push(new THREE.Mesh(makeGeo({ pos: xfPos(o.geometry.attributes.position, m, v), idx: o.geometry.index?.array.slice() }), sideMat));
        });
        sp.sf = list; sp.dp = new Map();
      }
    }
    const hb = byN.get(AVC[23]);
    await nf();
    if (hId && sp && hb) {
      const hg = getHairGeos(hId, hGltf.scene, p.head, sp);
      if (hg.length) {
        for (const x of pc) if (x.sl === AVC[32] && x.src.some(m => isHair(m.name))) x.m.visible = false;
        for (const { geo, mat } of hg) { const m = Object.assign(new THREE.Mesh(geo, mat), { name: AVC[10], castShadow: shCast }); hb.add(m); pc.push({ m, src: [mat], sl: AVC[32], mn: 0 }); }
      }
    }
    await nf();
    // 원래 옷,머리 색(평가용)
    for (const x of pc) {
      const m0 = x.src[x.mn];
      if (x.sl !== AVC[32] && m0?.color) origC.set(p[x.sl], '#' + m0.color.getHexString());
      if (x.sl === AVC[32] && x.m.visible) { const hm = x.src.find(s => isHair(s.name) && s.color); if (hm) origH.set(hId || p.head, '#' + hm.color.getHexString()); }
    }
    const hx = sp && hb ? await sliceG(headExtG(pc, sp)) : null; await gap();
    // 얼굴 그리기(buildFaceMesh)가 쓰는 얼굴 깊이를 미리 재 둔다(같은 인자, 같은 캐시 열쇠). 광선 하나가 약 1 ms
    if (sp) { for (const sd of [-1, 1]) { await gap(); faceDepth(sp, sd * .5 + sd * .02, .37); await gap(); faceDepth(sp, sd * .5 + sd * .1, -.44); } await gap(); faceDepth(sp, 0, -.76); }
    const chb = byN.get('Chest'), cb = chb ? chestFrame(pc, chb) : null;
    const pb = PB.map(n => byN.get(n)), ankles = bindAnkles(pb);
    const sh = []; model.traverse(o => { if (!o.isMesh) for (const [re, v] of PRULES) if (re.test(o.name)) { sh.push([o, v]); break; } });
    for (const [b, v] of sh) b.scale.copy(v);
    // 의상과 머리 높이를 포함해 같은 부품 조합은 플레이어와 시민 모두 같은 기준으로 잰다.
    const measureKey = PARTS.map(k => p[k]).join('|');
    if (!meas.has(measureKey)) {
      model.updateMatrixWorld(true);
      const b = await sliceG(measG(model));
      meas.set(measureKey, [b.max.y - b.min.y, b.min.y]);
    }
    await gap();
    // 키: 사이즈코리아 8차 20~30대 평균(남 1.74 m, 여 1.61 m, 반올림 추정). 키 옵션 ht는 단계마다 4%
    const [ht, minY] = meas.get(measureKey), sc = LK.baseHeight(p.body) / Mx(.8, ht), w = Object.assign(new THREE.Group(), { name: AVC[8] });
    w.scale.setScalar(sc); w.position.set(0, -minY * sc, 0); w.add(model);
    const mx = new THREE.AnimationMixer(model), ac = {};
    for (const [k, n] of Object.entries(clipN)) {
      const cl = base.animations.find(x => x.name === n); if (!cl) continue;
      const a = mx.clipAction(cl); if (k === AVC[24]) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } else if (reT(6, k)) a.setLoop(THREE.LoopOnce, 1);
      ac[k] = a;
    }
    return { sc0: sc, minY, hx, chb, cb, sh0: sh.map(([b, v]) => [b, v.clone()]), ak: '', am: [], pb, ankles, wy: w.position.y, p: { body: p.body, head: p.head, top: p.top, legs: p.legs, feet: p.feet, hair: hId }, hId: p.head, sp, hb, sh, w, m: model, mx, ac, pc, cl: null, fk: '', fm: null, lk: '' };
  }

  function paintInst(ins, p) {
    dressInst(ins, p);
    // 원래 눈썹(0)은 모델 눈썹이라 큰 눈(eyeCfg)과 겹친다. 그때는 눈 크기에 맞춰 올린 일자 눈썹(1)을 대신 그린다
    const bw = p.brow || (p.face && UI.eyeCfg[p.face] ? 1 : 0), bd = p.bd | 0;
    let hh = bw || bd ? p.colors?.hair || '' : '';
    if ((bw || bd) && !hh) {
      let b = null, bc = -1;
      for (const x of ins.pc) if (x.sl === AVC[32] && x.m.visible) { const m = x.src.find(s => isHair(s.name) && s.color), cnt = x.m.geometry.attributes.position.count; if (m && cnt > bc) { bc = cnt; b = m; } }
      hh = b ? '#' + b.color.getHexString() : AVC[29];
    }
    const sk = p.colors?.skin || DEF_SKIN, fk = `${p.face}|${ins.hId}|${bw}|${p.mouth}|${p.cheek}|${hh}|${bd}|${bd ? sk : ''}`;
    if (ins.fk !== fk) {
      ins.fk = fk; dispFm(ins);
      if (ins.sp && ins.hb && (ins.fm = buildFaceMesh(ins.sp, p.face, { brow: bw, mouth: p.mouth, cheek: p.cheek, hair: hh, beard: bd, skin: sk }))) ins.hb.add(ins.fm);
      ins.lk = ''; ins.ftOn = 0;
    }
    const lk = `${JSON.stringify(p.colors)}|${p.face}|${bw}`; if (ins.lk === lk) return; ins.lk = lk;
    const hasH = ins.pc.some(x => x.sl === AVC[32] && x.src.some(s => isHair(s.name)));
    for (const x of ins.pc) {
      const hex = p.colors[COP[x.sl]], sk = p.colors.skin || DEF_SKIN;
      const ms = x.src.map((s, i) => isSkin(s.name) ? paintFor(s, sk, reT(4, s.name))
        : (x.sl === AVC[32] ? hasH && isHair(s.name) : i === x.mn) ? paintFor(s, hex, 0)
          : (x.sl === AVC[32] && ins.sp && ((p.face && isEye(s.name) && i !== x.mn) || (bw && reT(5, s.name)))) ? hideMat : s);
      x.m.material = ms.length > 1 ? ms : ms[0];
    }
    faceTex(ins);
  }

  async function wear(p) {
    const gen = ++lGen; status = 'loading';
    try {
      const reuse = act && sameP(act.p, p), ins = reuse ? act : await buildInst(p);
      if (!reuse) {
        // 얼굴형 다듬기는 미리 잘게 나눠 만들어 캐시에 넣고(dressInst가 같은 열쇠로 꺼내 씀), 옷 입히기와 색칠은 따로 쉬어 가며
        const fs = p.fs ?? 1, ns = p.ns ?? 1;
        if (ins.sp && (fs || ns)) for (const x of ins.pc) if (x.sl === AVC[32] && x.m.isSkinnedMesh && x.src.length === 1 && isSkin(x.src[0].name) && x.m.geometry.userData.bty !== undefined || x.g0) await sliceG(shapedGeoG(x.m, x.g0 || x.m.geometry, ins.sp, fs, ns));
        await gap(); if (gen === lGen) dressInst(ins, p); await gap();
      }
      if (gen !== lGen) { if (!reuse) dispInst(ins); return false; }
      paintInst(ins, p);
      if (!reuse) {
        playClip(ins, AVC[25], 1); ins.mx.update(0); for (const [b, v] of ins.sh) b.scale.copy(v);
        const old = act; act = ins; const host = skins.casual;
        if (host) { for (const c of host.children) if (c.name !== AVC[22] && c !== ins.w) c.visible = false; if (ins.w.parent !== host) host.add(ins.w); ins.w.visible = true; }
        if (old) dispInst(old);
      }
      prof = p; status = 'ready'; return true;
    } catch (e) { if (gen === lGen) { status = act ? 'ready' : 'error'; console.warn(e); } return false; }
  }

  const ensureReady = () => (readyP ||= (async () => {
    const res = await fetch(resA(MPATH)); if (!res.ok) throw Error(res.status);
    const m = await res.json(); clipN = { ...clipN, ...m.clips };
    for (const [id, b] of Object.entries(m.bodies || {})) bodies.set(id, { id, ...b, url: resA(ADIR + b.anims) });
    for (const p of m.parts || []) if (p.id && p.file && PARTS.includes(p.slot)) { if (!parts.has(p.id)) order.push(p.id); parts.set(p.id, { ...p, url: resA(ADIR + p.file) }); }
    for (const p of m.presets || []) if (p.id) presets.set(p.id, p);
    // 저장된 코디가 안 입혀지면(부품 받기 실패, 깨진 저장값) 기본 코디로, 그것도 안 되면 실패로 보고 잠시 뒤 다시 시도
    // 처음 온 사람의 기본 옷: 후드 + 반바지인데, 11월~3월(서울 월평균 7도 아래)엔 같은 후드에 긴바지
    const mo = new Date(Date.now() + 9 * 36e5).getUTCMonth() + 1, cold = mo >= 11 || mo <= 3;
    if (!await wear(normalize(ldJ(SKEY) || { preset: AVC[21], face: 1, mouth: 1, ...(cold && parts.has('m-casual2-legs') && { legs: 'm-casual2-legs' }) })) && !act && !await wear(normalize({ preset: AVC[21], face: 1, mouth: 1 })) && !act) throw Error('avatar wear failed');
    fails = 0; return true;
  })().catch(e => {
    readyP = null; status = 'error'; console.warn(e);
    // 휴대폰 데이터망에서 GLB 한두 개가 끊기면 파란 기본 몸으로 굳던 문제: 간격을 늘려 가며 다시 시도
    clearTimeout(retryT); if (fails < 8) retryT = setTimeout(() => { if (!act) ensureReady(); }, 1500 * 2 ** Mn(5, fails++));
    return false;
  }));
  let fails = 0, retryT = 0;

  async function apply(raw, persist = true) {
    await ensureReady(); const ok = await wear(normalize(raw));
    if (ok && wOpen) { draft = normalize(prof); renderWardrobe(); }
    if (ok && persist) { svJ(SKEY, prof); svJ(PKEY, 'avatar'); }
    return ok;
  }

  const c3 = h => h ? h.slice(1).match(/../g).map(x => (parseInt(x, 16) >> 4).toString(16)).join('') : 'zzz';
  const encode = (p = prof) => !p || !order.length ? [] : ['a' + p.body + PARTS.map(s => Mx(0, order.indexOf(p[s])).toString(36).padStart(2, '0')).join('') + c3(p.colors?.top) + c3(p.colors?.hair), 'aw' + (p.face | 0).toString(36) + c3(p.colors?.bottom) + c3(p.colors?.skin) + c3(p.colors?.shoes)];

  // 함께하기 외형 토큰: 서버가 look을 [a-z0-9]{2,16} 세 개까지만 받아서(자리 칸, 모드가 둘을 쓴다) 한 토큰 16자에 담는다.
  // v + 몸(남녀 x 몸집) + 머리, 상의, 하의, 신발 (부위별 순번) + 피부, 머리색, 상의색, 하의색 (2자씩, RGB 10x10x12 단계, zz는 기본색) + 얼굴 + 안경 x 수염
  const B36 = '0123456789abcdefghijklmnopqrstuvwxyz', GL = [null, 'square', 'round'];
  const slotIds = s => order.filter(id => parts.get(id)?.slot === s);
  const cq = h => { if (!/^#[0-9a-f]{6}$/i.test(h || '')) return 'zz'; const n = parseInt(h.slice(1), 16), v = ((Mr((n >> 16 & 255) / 255 * 9) * 10 + Mr((n >> 8 & 255) / 255 * 9)) * 12 + Mr((n & 255) / 255 * 11)); return B36[v / 36 | 0] + B36[v % 36]; };
  const dq = t => { const v = B36.indexOf(t[0]) * 36 + B36.indexOf(t[1]); if (v >= 1200 || v < 0) return undefined; const b = v % 12, rg = v / 12 | 0, f = (x, k) => Mr(x / k * 255).toString(16).padStart(2, '0'); return '#' + f(rg / 10 | 0, 9) + f(rg % 10, 9) + f(b, 11); };
  function tok(p = prof) {
    if (!p || !order.length) return '';
    const g = Mx(0, GL.indexOf(p.acc?.glasses?.[0] || null)), bd = Mn(4, Mx(0, p.bd | 0));
    return 'v' + B36[(p.body === 'f' ? 5 : 0) + Mn(4, Mx(0, (p.bw | 0) + 2))] + PARTS.map(s => B36[Mn(35, Mx(0, slotIds(s).indexOf(p[s])))]).join('') + ['skin', 'hair', 'top', 'bottom'].map(k => cq(p.colors?.[k])).join('') + B36[Mn(35, Mx(0, p.face | 0))] + B36[g * 5 + bd];
  }
  function untok(t) {
    if (!/^v[0-9a-z]{15}$/.test(t || '') || !order.length) return null;
    const i = k => B36.indexOf(t[k]), bb = i(1), p = { body: bb >= 5 ? 'f' : 'm', bw: bb % 5 - 2, colors: {}, acc: {} };
    PARTS.forEach((s, k) => { const L = slotIds(s); p[s] = L[i(2 + k)] ?? L[0]; });
    ['skin', 'hair', 'top', 'bottom'].forEach((k, j) => { const c = dq(t.slice(6 + j * 2, 8 + j * 2)); if (c) p.colors[k] = c; });   // zz: 고르지 않은 색(기본색)
    p.face = i(14); const gb = i(15), gl = GL[gb / 5 | 0]; p.bd = gb % 5; if (gl) p.acc.glasses = [gl, '#1d1d1d'];
    return p;
  }

  function ensureUI() {
    const tb = D.getElementById(AVC[18]), AU = AM.ui;
    if (tb && !D.getElementById(AVC[11])) {
      topBtn = mkEl('button', { id: AVC[11], textContent: AU.btn, title: AU.title, onclick: () => { toggleWardrobe(); topBtn.blur(); } });
      tb.insertBefore(topBtn, tb.children[1] || null);
    }
    if (!D.getElementById('avatar-style-css')) mkEl('link', { id: 'avatar-style-css', rel: 'stylesheet', href: new URL('avatar-style.css', import.meta.url).href }, D.head);
    if (!panelEl) {
      panelEl = mkEl('div', { id: AVC[7], className: 'glass', innerHTML: AU.panelHtml }, D.body);
      const $ = s => panelEl.querySelector(s); bodyEl = $(AVC[17]);
      $(AVC[12]).onclick = () => toggleWardrobe(false); $(AVC[13]).onclick = () => closeW(false); // 닫기는 지금 모습을 지키고, 취소만 되돌린다
      $(AVC[14]).onclick = () => { waveT = 1.6; };
      $(AVC[15]).onclick = () => runGen();
      $(AVC[16]).onclick = async () => { if (await apply(draft, true)) { waveT = 1.6; closeW(true); onToast?.(AU.saved); } };
    }
  }

  const sCtx = () => ({
    S: AM.style, part: id => parts.get(id), list: listFor, hairTargets: UI.hairTargets, hairStyles: UI.hairStyles.filter(h => parts.has(h[0])),
    orig: id => origC.get(id) || null, origHair: p => origH.get(hairIdOf(p) || p.head) || null, defSkin: DEF_SKIN, swatch: UI.swatch,
    nFace: UI.faces.length, nBrow: UI.brows.length, nMouth: UI.mouths.length, nCheek: UI.cheeks.length,
  });
  const fill = (t, ...a) => a.reduce((s, v, i) => s.replace('{' + i + '}', v), t);
  function runGen() {
    const r = generate(sCtx(), normalize, { vibe: genOpt.vibe, theme: genOpt.theme }), T = AM.style.txt;
    genMsg = { line: fill(T.genRes, r.n, r.avg, r.best, r.final), fixed: r.fixed }; critMsg = null;
    draft = r.p; tab = 'look'; wear(draft); renderWardrobe();
  }

  function renderWardrobe() {
    if (!bodyEl || !draft) return; bodyEl.replaceChildren();
    const AU = AM.ui, S = AM.style, T = S.txt, dc = draft.colors, mk = (t, c, tx, p = bodyEl) => mkEl(t, { ...(c && { className: c }), ...(tx != null && { textContent: tx }) }, p);
    const btn = (c, tx, p, on, fn) => { const b = mk('button', c, tx, p); b.type = 'button'; if (on != null) b.setAttribute(AVC[20], String(on)); b.onclick = fn; return b; };
    const setD = nx => { draft = normalize(nx); critMsg = null; wear(draft); renderWardrobe(); };
    const sec = (l, p = bodyEl) => { const r = mk('div', 'aw-sec', null, p); mk('b', '', l, r); return mk('div', AVC[1], null, r); };
    const chips = (l, opts, cur, fn) => { const c = sec(l); for (const [v, tx] of opts) btn(AVC[2], tx, c, cur === v, () => fn(v)); return c; };
    const swRow = (l, cur, list, fn, orig) => {
      const r = mk('div', AVC[0]); mk('b', '', l, r); const sw = mk('div', AVC[5], null, r);
      if (orig) btn(AVC[6], '', sw, !cur, () => fn(null)).title = AU.origColor;
      for (const hex of list) btn('', '', sw, cur === hex, () => fn(hex)).style.background = hex;
      const pc = mkEl('input', { type: 'color', value: cur || AVC[31], onchange: () => fn(pc.value.toLowerCase()) }, sw);
    };
    const setC = (k, v) => { const c = { ...dc }; if (v) c[k] = v; else delete c[k]; setD({ ...draft, colors: c }); };
    // 평가 상자
    const cr = critique(draft, sCtx()), cb = mk('div', 'aw-crit');
    const ch = mk('div', 'aw-crit-h', null, cb); mk('b', '', T.critic, ch); mk('span', 'aw-score', fill(T.score, cr.score), ch); mk('span', 'aw-grade', cr.grade, ch);
    for (const g of cr.good) mk('div', 'aw-good', g, cb);
    for (const n of cr.notes.slice(0, 3)) mk('div', 'aw-bad', n.msg, cb);
    if (critMsg) for (const m of critMsg) mk('div', 'aw-done', m, cb);
    if (cr.notes.length) btn('aw-fix', T.fix, cb, null, () => { const r = improve(draft, sCtx(), normalize); critMsg = r.fixed.length ? r.fixed : [T.noIssue]; draft = r.p; wear(draft); renderWardrobe(); });
    mk('div', 'aw-fine', T.fiction, cb);
    // 탭
    const tb = mk('div', 'aw-tabs');
    for (const [id, l] of S.tabs) btn('aw-tab', l, tb, tab === id, () => { tab = id; renderWardrobe(); });
    const fB = () => ({ face: draft.face, brow: draft.brow, mouth: draft.mouth, cheek: draft.cheek, acc: draft.acc, ht: draft.ht, hs: draft.hs, fs: draft.fs, ns: draft.ns, bw: draft.bw, bd: draft.bd });
    const partChips = (sl, l) => {
      const lo = parts.get(draft.legs)?.outfit, rawL = listFor(draft.body, sl), list = sl === AVC[34] && UI.lockLegs.has(draft.body + '-' + lo) ? rawL.filter(p => p.id === draft.feet) : rawL;
      chips(l, list.map(p => [p.id, lbl(p)]), draft[sl], v => setD({ ...draft, preset: null, [sl]: v }));
    };
    if (tab === 'look') {
      const g = mk('div', 'aw-gen');
      chips(T.genMood, S.vibeLabel, genOpt.vibe, v => { genOpt.vibe = v; renderWardrobe(); });
      chips(T.genTheme, S.themeLabel, genOpt.theme, v => { genOpt.theme = v; renderWardrobe(); });
      btn('aw-genb', T.gen, g, null, runGen); bodyEl.appendChild(g);
      // 실제 같은 사람: 한국 인구 분포(피부 실측, 흰머리, 안경, 체형, 수염, 계절 옷색)에서 한 사람을 뽑아 지금 옷 부품에 입힌다
      if (LK) btn('aw-genb', T.real, g, null, () => {
        const r = LK.rngOf((Math.random() * 2 ** 32) >>> 0), age = LK.randAge(r), lk = LK.citizenLook({ uuid: 'r' + Math.random(), age, sex: draft.body }, {});
        realMsg = fill(T.realRes, age, lk.glasses ? T.yes : T.no, S.buildLabel[1][lk.bw + 2]);
        setD(LK.toAvatar(lk, { ...draft, ...LK.portraitFeatures(r), preset: null }));
      });
      if (realMsg) mk('div', 'aw-genr', realMsg, g);
      if (genMsg) { mk('div', 'aw-genr', genMsg.line, g); for (const m of genMsg.fixed) mk('div', 'aw-done', m, g); }
      const pC = sec(T.presets);
      for (const pr of presets.values()) btn(AVC[2], lbl(pr), pC, draft.preset === pr.id && PARTS.every(s => draft[s] === pr[s]), () => setD({ ...pr, preset: pr.id, ...fB(), colors: { ...(pr.colors || {}), hair: dc.hair || AVC[30], ...(dc.skin && { skin: dc.skin }) } }));
      const L = ldJ(LOOKS, []), lc = sec(T.looks);
      for (let i = 0; i < 4; i++) {
        const r = mk('div', 'aw-look', null, lc), has = L[i] && typeof L[i] === 'object';
        const lb = btn(AVC[2], has ? fill(T.lookN, i + 1) : T.empty, r, null, () => has && setD(L[i])); lb.disabled = !has;
        btn('aw-save', T.save, r, null, () => { L[i] = structuredClone(draft); svJ(LOOKS, L); onToast?.(fill(T.savedLook, i + 1)); renderWardrobe(); });
      }
    } else if (tab === 'face') {
      const fA = { face: UI.faces, brow: UI.brows, mouth: UI.mouths, cheek: UI.cheeks };
      chips(S.faceLabel, S.faceShapeLabel.map((n, i) => [i, n]), draft.fs ?? 1, v => setD({ ...draft, fs: v }));
      chips(S.noseLabel, S.noseShapeLabel.map((n, i) => [i, n]), draft.ns ?? 1, v => setD({ ...draft, ns: v }));
      for (const [k, l] of AU.faceRows) chips(l, fA[k].map((n, i) => [i, n]), draft[k] | 0, v => setD({ ...draft, [k]: v }));
      chips(S.beardLabel[0], S.beardLabel[1].map((n, i) => [i, n]), draft.bd | 0, v => setD({ ...draft, bd: v }));
      swRow(UI.colorLabel.skin, dc.skin, UI.swatch.skin, v => setC('skin', v), true);
      if (LK) swRow(T.realSkin, dc.skin, LK.REAL_SKIN, v => setC('skin', v), true);
    } else if (tab === 'hair') {
      partChips(AVC[32], UI.slotLabel.head);
      if (UI.hairTargets.has(draft.head)) {
        const opts = [[null, AU.origHair], ...UI.hairStyles.filter(h => parts.has(h[0]) && h[0] !== draft.head)];
        chips(AU.hair, opts, draft.hair || null, v => setD({ ...draft, hair: v }));
      }
      swRow(UI.colorLabel.hair, dc.hair, UI.swatch.hair, v => setC('hair', v), true);
    } else if (tab === 'outfit') {
      for (const sl of ['top', 'legs', 'feet']) partChips(sl, UI.slotLabel[sl]);
      for (const k of ['top', 'bottom', 'shoes']) swRow(UI.colorLabel[k], dc[k], UI.swatch[k], v => setC(k, v), true);
    } else if (tab === 'acc') {
      for (const [k, a] of Object.entries(S.acc)) {
        const cur = draft.acc?.[k];
        chips(a.label, [[null, T.none], ...a.items.map(it => [it[0], it[1]])], cur?.[0] || null, v => setD({ ...draft, acc: { ...draft.acc, [k]: v ? [v, cur?.[1] && cur[0] ? cur[1] : a.items.find(it => it[0] === v)[2]] : null } }));
        if (cur?.[0]) swRow(a.cl, cur[1], S.accSwatch, v => setD({ ...draft, acc: { ...draft.acc, [k]: [cur[0], v || a.items.find(it => it[0] === cur[0])[2]] } }));
      }
    } else if (tab === 'body') {
      chips(AU.body, [...bodies].map(([id, b]) => [id, lbl({ ...b, id })]), draft.body, v => v !== draft.body && setD({ body: v, ...fB(), colors: dc }));
      for (const [k, l] of S.shapeLabel) chips(l, S.shapeOpt.map((n, i) => [i - 2, n]), draft[k] | 0, v => setD({ ...draft, [k]: v, ...(k === 'ht' && { heightM: null }) }));
      chips(S.buildLabel[0], S.buildLabel[1].map((n, i) => [i - 2, n]), draft.bw | 0, v => setD({ ...draft, bw: v }));
    }
  }

  // 휴대폰: 아래 시트가 화면 아래쪽을 덮으니 화면 중심을 위(세로)나 왼쪽(가로)으로 옮겨 캐릭터가 시트 위에 보이게 한다.
  // 다른 HUD는 숨기고(CSS body.aw-open), 캔버스를 끌면 캐릭터 둘레로 돌려 본다.
  let drag = null;
  const touchUI = () => D.body.classList.contains('mb-touch');
  function frameCam() {
    if (!camera?.setViewOffset) return;
    const w = innerWidth, h = innerHeight;
    if (!wOpen || !touchUI()) { if (camera.view?.enabled) { camera.clearViewOffset(); } return; }
    const pan = panelEl?.getBoundingClientRect(), port = h >= w;
    if (port) camera.setViewOffset(w, h, 0, Mx(0, (pan ? h - pan.top : h * .5) * .5), w, h);
    else camera.setViewOffset(w, h, Mx(0, (pan ? w - pan.left : w * .45) * .5), 0, w, h);
  }
  const onDown = e => { if (wOpen && touchUI() && e.target?.id === 'c') drag = [e.clientX, e.clientY]; };
  const onMove = e => { if (!drag || !wOpen) return; st.camYaw -= (e.clientX - drag[0]) * .012; st.camPitch = Mn(.7, Mx(-.25, st.camPitch + (e.clientY - drag[1]) * .006)); drag = [e.clientX, e.clientY]; st.lastMouse = performance.now(); };
  const onUp = () => { drag = null; };
  function closeW(kept) {
    wOpen = false; if (panelEl) panelEl.style.display = 'none';
    D.body.classList.remove('aw-open'); drag = null; frameCam(); removeEventListener('resize', frameCam);
    removeEventListener('pointerdown', onDown, true); removeEventListener('pointermove', onMove, true); removeEventListener('pointerup', onUp, true);
    for (const id of [AVC[19], 'mini']) { const j = D.getElementById(id); if (j) j.style.display = ''; }
    if (!kept && before) { wear(before); if (prevSk === 'suit') setSkinMode?.('suit', true); }
    if (camR) { Object.assign(st, camR); camR = null; }
    before = null;
  }

  async function toggleWardrobe(force) {
    ensureUI(); const nx = force != null ? !!force : !wOpen; if (nx === wOpen) return wOpen;
    // 닫기, Esc, 집이나 가게 들어가기처럼 옷장이 닫히면 보이던 새 모습을 저장한다. 예전엔 되돌려서 '들어갔다 나오니 옛날 모습'이 됐다 (취소 버튼만 되돌림)
    if (!nx) { const ch = draft && before && JSON.stringify(normalize(draft)) !== JSON.stringify(normalize(before)); if (ch) { svJ(SKEY, normalize(draft)); svJ(PKEY, 'avatar'); onToast?.(AM.ui.saved); } closeW(true); return false; }
    D.pointerLockElement && D.exitPointerLock(); if (st.mode === 'drive') setMode?.(AVC[26]);
    prevSk = getPerson?.() === skins.suit ? 'suit' : 'avatar'; setSkinMode?.('avatar', true); wOpen = true;
    for (const id of [AVC[19], 'mini']) { const j = D.getElementById(id); if (j) j.style.display = 'none'; }
    panelEl.style.display = 'flex'; bodyEl.textContent = AM.ui.loading;
    D.body.classList.add('aw-open'); addEventListener('resize', frameCam);
    addEventListener('pointerdown', onDown, true); addEventListener('pointermove', onMove, true); addEventListener('pointerup', onUp, true);
    camR = { camYaw: st.camYaw, camPitch: st.camPitch, camDist: st.camDist };
    const hit = coll?.push(V3(st.pos.x + Ms(st.yaw) * 2.8, st.pos.y + 1, st.pos.z + Mc(st.yaw) * 2.8), .4, st.pos.y + 1);
    const tu = touchUI(); st.camYaw = hit ? st.yaw + PI : st.yaw; st.camPitch = tu ? .14 : .1; st.camDist = tu ? 2.5 : 2.8; genMsg = critMsg = null; st.lastMouse = performance.now(); frameCam();
    await ensureReady(); if (!wOpen) return false;
    before = prof ? structuredClone(prof) : null; draft = normalize(before || {}); renderWardrobe(); frameCam(); return true;
  }

  const motion = createMotion(THREE);
  // 눈 깜빡임: 2~6초마다 감는 데 0.05초, 뜨는 데 0.11초. 다섯 번에 한 번쯤 두 번 연달아. 눈 정점을 눈 중심 높이로 눌렀다 되돌린다
  // 얼굴 텍스처: 눈, 눈썹, 입, 볼 조각(fm)을 얼굴 정면 직교 카메라로 512px 렌더 타깃에 그리고, 머리 피부 셰이더가 그 그림을 정면 투영으로 입힌다.
  // 조각이 피부 앞에 떠 있지 않아 가까이, 비스듬히 봐도 눈썹과 눈이 겹치거나 떠 보이지 않는다. 그림은 얼굴이 바뀔 때와 깜빡일 때만 다시 그린다(작은 그림 1번).
  // 렌더러가 없거나 WebGL1이면 예전처럼 조각을 그린다
  const ftMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  function faceTex(ins) {
    const R = globalThis.__game?.renderer, fm = ins.fm;
    if (!fm || !R?.capabilities?.isWebGL2 || !ins.sp || globalThis.__koopFaceDecal) { if (fm) fm.visible = true; ins.ftOn = 0; return; }
    const sp = ins.sp, d = sp.d, mid = midOf(sp);
    let F = ins.ft;
    if (!F) {
      F = ins.ft = { rt: new THREE.WebGLRenderTarget(512, 512, { samples: 4 }), sc: new THREE.Scene(), px: new THREE.Mesh(fm.geometry, ftMat), cam: new THREE.OrthographicCamera(-1.1 * d, 1.1 * d, .85 * d, -1.25 * d, 0, 8 * d), mats: new Map() };
      F.sc.add(F.px); F.cam.position.copy(mid).addScaledVector(sp.f, 4 * d); F.cam.up.copy(sp.u); F.cam.lookAt(mid); F.cam.updateMatrixWorld(); F.cam.updateProjectionMatrix();
      F.pv = M4().multiplyMatrices(F.cam.projectionMatrix, F.cam.matrixWorldInverse);
    }
    F.px.geometry = fm.geometry; fm.visible = false; ins.ftOn = 1;
    faceSkin(ins); drawFT(ins);
  }
  function faceSkin(ins) {
    const F = ins.ft, sp = ins.sp;
    for (const x of ins.pc) {
      if (x.sl !== AVC[32] || !x.m.isSkinnedMesh) continue;
      const hs = headSpace(x.m); if (!hs) continue;
      const ms = [].concat(x.m.material); let ch = 0;
      const out = ms.map((m, i) => {
        if (!m || m.userData.ft || !isSkin(x.src[i]?.name ?? m.name)) return m;
        const k = m.uuid + x.m.uuid; let c = F.mats.get(k); ch = 1; if (c) return c;
        c = m.clone(); c.userData.ft = 1; nightOf(c); const fM = M4().multiplyMatrices(F.pv, hs), fF = sp.f.clone().transformDirection(hs.clone().invert());
        c.onBeforeCompile = sh => {
          Object.assign(sh.uniforms, { uFT: { value: F.rt.texture }, uFM: { value: fM }, uFF: { value: fF } });
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uFM;uniform vec3 uFF;varying vec3 vFP;varying float vFN;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 _fp=uFM*vec4(transformed,1.);vFP=_fp.xyz/_fp.w;vFN=dot(normalize(normal),uFF);');
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uFT;varying vec3 vFP;varying float vFN;')
            .replace('#include <map_fragment>', '#include <map_fragment>\nif(vFN>.2&&abs(vFP.x)<1.&&abs(vFP.y)<1.){vec4 _ft=texture2D(uFT,vFP.xy*.5+.5);diffuseColor.rgb=mix(diffuseColor.rgb,_ft.rgb/max(_ft.a,1e-3),_ft.a);}');
        };
        c.customProgramCacheKey = () => 'koop-ft'; F.mats.set(k, c); return c;
      });
      if (ch) x.m.material = out.length > 1 ? out : out[0];
    }
  }
  function drawFT(ins) {
    const F = ins.ft, R = globalThis.__game?.renderer; if (!F || !R) return; F.dirty = 0;
    const rt0 = R.getRenderTarget(), cc = R.getClearColor(new THREE.Color()), ca = R.getClearAlpha(), ac = R.autoClear, sm = R.shadowMap.autoUpdate;
    R.shadowMap.autoUpdate = false; R.setRenderTarget(F.rt); R.setClearColor(0, 0); R.autoClear = true; R.clear(); R.render(F.sc, F.cam);
    R.setRenderTarget(rt0); R.setClearColor(cc, ca); R.autoClear = ac; R.shadowMap.autoUpdate = sm;
  }
  const bl = { t: 1.5, p: -1, n: 0 };
  const blink = dt => blinkI(act, bl, dt);
  function blinkI(ins, bl, dt) {
    const B = ins?.fm?.userData.blink; if (!B) return;
    if (bl.p < 0) { if ((bl.t -= dt) > 0) return; bl.p = 0; if (bl.n <= 0) bl.n = Mrnd() < .2 ? 2 : 1; }
    bl.p += dt; let c = bl.p < .05 ? bl.p / .05 : Mx(0, 1 - (bl.p - .05) / .11);
    if (bl.p > .16) { c = 0; bl.p = -1; bl.t = --bl.n > 0 ? .08 : 2 + Mrnd() * 4; }
    const k = 1 - .9 * Mx(0, c); if (Ma(k - B.k) < 1e-3) return; B.k = k;
    const pa = ins.fm.geometry.attributes.position, A = pa.array, bs = B.base, up = B.up;
    for (const { ctr, vs } of B.eyes) for (const i of vs) {
      const j = i * 3, o = (bs[j] - ctr.x) * up.x + (bs[j + 1] - ctr.y) * up.y + (bs[j + 2] - ctr.z) * up.z, m = o * (k - 1);
      A[j] = bs[j] + up.x * m; A[j + 1] = bs[j + 1] + up.y * m; A[j + 2] = bs[j + 2] + up.z * m;
    }
    pa.needsUpdate = true; if (ins.ft) ins.ft.dirty = 1;
  }
  // 두 번째 몸: 플레이어와 같은 부품, 같은 툰 셰이더, 같은 얼굴 텍스처로 만든다(분신 NPC 등). 거리 시민은 플레이어의 절차 모션도 공유한다.
  // raw를 안 주면 저장된 내 꾸미기(빙의 중이어도 내 원래 모습)
  // 클립의 제 속도(디딘 발이 뒤로 밀리는 속도, 키 1.74/1.61 m 기준으로 잰 값): 남 걷기 1.34, 달리기 3.02, 여 걷기 .97, 달리기 2.23 m/s.
  // 재생 속도 = 실제 속도 / 제 속도라야 발이 미끄러지지 않는다. 너무 빠르거나 느리면 보폭을 바꾸는 게 맞으므로 범위를 둔다
  const clipRate = (ins, spd, run) => clipRateOf(ins?.p?.body, spd, run);
  // 근접 시민과 함께하기 캐릭터도 플레이어와 같은 뼈 비율과 꾸미기 값을 사용한다.
  async function makeDouble(raw) {
    await ensureReady();
    const p = normalize(raw ?? ldJ(SKEY) ?? prof), ins = await buildInst(p), fs = p.fs ?? 1, ns = p.ns ?? 1;
    if (ins.sp && (fs || ns)) for (const x of ins.pc) if (x.sl === AVC[32] && x.m.isSkinnedMesh && x.src.length === 1 && isSkin(x.src[0].name) && x.m.geometry.userData.bty !== undefined || x.g0) await sliceG(shapedGeoG(x.m, x.g0 || x.m.geometry, ins.sp, fs, ns));
    live.add(ins); await gap(); dressInst(ins, p); paintInst(ins, p);
    playClip(ins, AVC[25], 1); ins.mx.update(0); for (const [b, v] of ins.sh) b.scale.copy(v);
    ins.w.traverse(o => { if (o.isMesh) o.castShadow = false; });
    const b = { t: 1 + Mrnd() * 2, p: -1, n: 0 };
    return {
      obj: ins.w, profile: p, key: JSON.stringify(p),
      // spd m/s: 0 서기, 걷기 0.1~2.6, 그 위는 뛰기. cl로 동작(Wave 등)을 직접 고를 수도 있다
      step(dt, spd = 0, cl, citizen) {
        nightTick();
        if (cl === 'Wave') cl = AVC[28];
        if (citizen) stepCitizenMotion(THREE, ins, dt, spd, cl, citizen);
        else {
          const run = spd > 2.6, k = cl || (run ? AVC[27] : spd > .1 ? AVC[26] : AVC[25]);
          playClip(ins, k, cl ? 1 : run ? clipRate(ins, spd, 1) : spd > .1 ? clipRate(ins, spd, 0) : 1);
          ins.mx.update(dt); for (const [bn, v] of ins.sh) bn.scale.copy(v);
        }
        blinkI(ins, b, dt); if (ins.ft?.dirty && ins.ftOn) drawFT(ins);
      },
      dispose() { live.delete(ins); dispInst(ins); },
    };
  }

  function update(dt, state, fleet, velVec) {
    nightTick();
    if (wOpen) st.lastMouse = performance.now(); // 꾸미는 동안 카메라가 등 뒤로 자동으로 돌아가지 않게
    if (!act || getPerson?.() !== skins.casual || !skins.casual.visible) return;
    const spd = velVec ? Mh(velVec.x, velVec.z) : 0; let cl = AVC[25], rt = 1;
    if (waveT > 0) waveT = Mx(0, waveT - dt);
    const ms = motion.step(dt, state, fleet, spd, waveT > 0 || state.mode === 'fly' || state.lifeChat);
    if (waveT > 0) cl = AVC[28];
    else if (motion.mo.hitT > 0) cl = 'hit';
    else if (state.mode === 'fly' || ms.fly) { cl = AVC[27]; rt = .72; }
    else if (ms.hold) cl = AVC[25];
    else if (motion.mo.running) { cl = AVC[27]; rt = clipRate(act, spd, 1); }
    else if (motion.mo.moving) { cl = AVC[26]; rt = clipRate(act, spd, 0); }
    // 덧입힌 회전이 쌓이지 않게: 클립이 안 쓰는 뼈는 지난 프레임의 깨끗한 값으로 되돌린 뒤 믹서를 돌린다
    const pq = act.pq ||= act.pb.map(b => b?.quaternion.clone());
    act.pb.forEach((b, i) => b && b.quaternion.copy(pq[i]));
    restoreGrip(act);
    playClip(act, cl, rt); act.mx.update(dt); for (const [b, v] of act.sh) b.scale.copy(v);
    act.pb.forEach((b, i) => b && pq[i].copy(b.quaternion)); motion.overlay(act); blink(dt); if (act?.ft?.dirty && act.ftOn) drawFT(act);
  }
  ensureUI();
  return {
    get status() { return status; }, get ready() { return status === 'ready'; }, get wardrobeOpen() { return wOpen; },
    get profile() { return prof ? structuredClone(prof) : null; },
    get presets() { return [...presets.values()].map(p => ({ id: p.id, body: p.body, label: lbl(p) })); },
    get parts() { return order.map(id => { const p = parts.get(id); return { id, body: p.body, slot: p.slot, label: lbl(p) }; }); },
    get clip() { return act?.cl || null; },
    setShadowCast(v) { shCast = !!v; for (const x of act?.pc || []) x.m.castShadow = shCast; },
    ensureReady, apply, makeDouble, toggleWardrobe, wave: () => { waveT = 1.6; }, encode, tok, untok, update, set motion(v) { motion.force = v; }, critiqueMotion: () => motion.critique(act), critiqueFace: () => act?.fm?.userData.face?.gap() ?? null, blinkNow() { bl.p = -1; bl.t = 0; bl.n = 1; }, get fidgets() { return motion.fidgets; }, sit: () => motion.sit(),
    dispose() {
      closeW(true); dispInst(act); act = null;
      for (const l of hairC.values()) for (const it of l) it.geo.dispose(); hairC.clear();
      for (const m of paintC.values()) m.dispose(); paintC.clear();
      panelEl?.remove(); topBtn?.remove();
    },
  };
}
