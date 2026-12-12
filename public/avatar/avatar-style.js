// 아바타 스타일: 소품 메시, 코디 평가(크리틱), 자동 다듬기, 평가를 거친 코디 생성기
// avatar.js가 부른다. 규칙과 문구는 data/avatar-meta.json의 style에 있다.
import { portraitFeatures } from './look.js';
const { THREE } = globalThis.__koopLib;
const { max: Mx, min: Mn, abs: Ma, random: Mrnd, floor: Mf, PI } = Math;

// ---------- 색 도구 ----------
const _c = new THREE.Color(), _h = {};
export const hsl = hex => { _c.set(hex); _c.getHSL(_h); return { h: _h.h * 360, s: _h.s, l: _h.l }; };
const hexOf = (h, s, l) => '#' + _c.setHSL(((h % 360) + 360) % 360 / 360, Mn(1, Mx(0, s)), Mn(1, Mx(0, l))).getHexString();
const hueD = (a, b) => { const d = Ma(a - b) % 360; return d > 180 ? 360 - d : d; };
const vivid = c => c && c.s > .38 && c.l > .18 && c.l < .86;
const ri = n => Mf(Mrnd() * n), pk = a => a[ri(a.length)];

// ---------- 소품 메시 ----------
// 머리 소품은 머리 뼈 공간(눈 사이 중점, 눈 간격 d 단위), 가방은 가슴 뼈 공간(윗옷 몸통 범위)에서 만든다.
const mkG = {
  sph: (w = 18, h = 12, t0 = 0, tl = PI) => new THREE.SphereGeometry(1, w, h, 0, PI * 2, t0, tl),
  half: () => new THREE.SphereGeometry(1, 16, 10, 0, PI, 0, PI),
  tor: (t, a = PI * 2, rs = 8, ts = 24) => new THREE.TorusGeometry(1, t, rs, ts, a),
  cyl: (t = 1, b = 1, s = 20, open = false) => new THREE.CylinderGeometry(t, b, 1, s, 1, open),
  box: () => new THREE.BoxGeometry(1, 1, 1),
  circ: (s = 20) => new THREE.CircleGeometry(1, s),
};
const GC = new Map(); const geo = (k, ...a) => GC.get(k + a.join()) || GC.set(k + a.join(), mkG[k](...a)).get(k + a.join());

function collector() {
  const P = [], N = [], C = [], m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3(), col = new THREE.Color();
  return {
    // basis: 축 rt,u,f와 원점 o(공간 좌표), 단위 k. pos/scale은 그 축 기준 값, rot은 Euler(축 기준)
    add(g, basis, pos, scl, rot, hex) {
      const { rt, u, f, o, k } = basis;
      const B = new THREE.Matrix4().makeBasis(rt, u, f);
      const L = new THREE.Matrix4().compose(new THREE.Vector3(...pos).multiplyScalar(k), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot || [0, 0, 0]))), new THREE.Vector3(...scl).multiplyScalar(k));
      m.copy(B).multiply(L); m.setPosition(v.set(pos[0], pos[1], pos[2]).multiplyScalar(k).applyMatrix4(B).add(o));
      nm.getNormalMatrix(m); col.set(hex);
      const pa = g.attributes.position, na = g.attributes.normal, ix = g.index, cnt = ix ? ix.count : pa.count;
      for (let i = 0; i < cnt; i++) {
        const j = ix ? ix.getX(i) : i;
        v.fromBufferAttribute(pa, j).applyMatrix4(m); P.push(v.x, v.y, v.z);
        v.fromBufferAttribute(na, j).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z);
        C.push(col.r, col.g, col.b);
      }
    },
    geo() {
      if (!P.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
      g.computeBoundingSphere(); return g;
    },
  };
}

// e: 머리 범위 { x0,x1,y0,y1,z0,z1 (머리카락 포함 윗머리), sx0,sx1,sz0,sz1 (피부), fz (눈 앞면 깊이) } 단위 d
export function buildHeadAcc(sp, e, acc, dark) {
  // 눈 기준 축은 왼손 좌표계일 수 있다(삼각형 감김이 뒤집혀 한쪽 면만 그리는 재질에서 안 보임): 오른손 좌표계로 맞춘다
  const rh = new THREE.Vector3().crossVectors(sp.u, sp.f).dot(sp.rt) > 0, rt = rh ? sp.rt : sp.rt.clone().negate();
  const c = collector(), o = sp.l.clone().add(sp.r).multiplyScalar(.5), B = { rt, u: sp.u, f: sp.f, o, k: sp.d };
  if (!rh) e = { ...e, x0: -e.x1, x1: -e.x0, sx0: -e.sx1, sx1: -e.sx0, pts: e.pts.map((v, i) => i % 3 ? v : -v) };
  const cx = (e.x0 + e.x1) / 2, cz = (e.z0 + e.z1) / 2, rx = (e.x1 - e.x0) / 2, rz = (e.z1 - e.z0) / 2;
  const fz = e.fz, hw = Mx(Ma(e.sx0), Ma(e.sx1)), ez = (e.sz0 + e.sz1) / 2;
  const hat = acc.hat, gl = acc.glasses, mk = acc.mask, ear = acc.ear;
  if (hat?.[0]) {
    // 머리카락이 모자를 뚫지 않게: 모자선 위 머리카락 점이 모두 들어가는 만큼 키운다(너무 삐죽한 머리는 1.3배까지만)
    const y0 = .42, ry0 = Mx(.6, e.y1 - y0); let kk = 1;
    for (let i = 0; i < e.pts.length; i += 3) { const y = e.pts[i + 1] - y0; if (y > 0) kk = Mx(kk, Math.hypot((e.pts[i] - cx) / rx, y / ry0, (e.pts[i + 2] - cz) / rz)); }
    kk = Mn(1.3, kk * 1.03);
    const [id, hc] = hat, ry = ry0 * Mx(1.04, kk), R = [rx * Mx(1.05, kk), ry, rz * Mx(1.05, kk)];
    if (id === 'beanie') {
      c.add(geo('sph', 18, 10, 0, PI / 2), B, [cx, y0, cz], R, 0, hc);
      c.add(geo('cyl', 1, 1, 20, true), B, [cx, y0 + .1, cz], [R[0] * 1.03, .26, R[2] * 1.03], 0, dark(hc));
      c.add(geo('sph', 10, 8), B, [cx, y0 + ry + .08, cz], [.22, .2, .22], 0, dark(hc));
    } else if (id === 'cap') {
      c.add(geo('sph', 18, 10, 0, PI / 2), B, [cx, y0, cz], [R[0], ry * .9, R[2]], 0, hc);
      c.add(geo('cyl', 1, 1, 18), B, [cx, y0 + .02, Mx(e.z1, fz) + .35], [rx * .78, .07, .78], 0, dark(hc));
      c.add(geo('sph', 8, 6), B, [cx, y0 + ry * .9, cz], [.09, .06, .09], 0, dark(hc));
    } else if (id === 'bucket') {
      c.add(geo('cyl', .82, 1, 20), B, [cx, y0 + ry * .45, cz], [R[0], ry * .9, R[2]], 0, hc);
      c.add(geo('cyl', 1, 1.45, 22, true), B, [cx, y0 - .02, cz], [R[0] * 1.02, .22, R[2] * 1.02], 0, hc);
      c.add(geo('cyl', 1, 1, 20, true), B, [cx, y0 + .12, cz], [R[0] * 1.005, .12, R[2] * 1.005], 0, dark(hc));
    } else if (id === 'beret') {
      c.add(geo('sph', 18, 10, 0, PI / 2), B, [cx + rx * .12, y0 + ry * .55, cz - .05], [R[0] * 1.1, ry * .5, R[2] * 1.08], [0, 0, -.18], hc);
      c.add(geo('sph', 8, 6), B, [cx + rx * .1, y0 + ry * 1.05, cz - .05], [.07, .1, .07], 0, dark(hc));
    } else if (id === 'bow') {
      const bx = cx + rx * .55, by = y0 + ry * .72, bz = cz + rz * .2;
      for (const s of [-1, 1]) c.add(geo('sph', 12, 8), B, [bx + s * .2, by, bz], [.24, .17, .1], [0, 0, s * .35], hc);
      c.add(geo('sph', 10, 8), B, [bx, by, bz + .02], [.09, .09, .09], 0, dark(hc));
    }
  }
  if (gl?.[0]) {
    const [id, gc] = gl, z = fz + .16, r = id === 'square' ? .36 : .32;
    for (const s of [-1, 1]) {
      const x = s * .5;
      if (id === 'square') c.add(geo('tor', .1, PI * 2, 6, 4), B, [x, 0, z], [r * 1.25, r, .9], [0, 0, PI / 4], gc);
      else c.add(geo('tor', .12), B, [x, 0, z], [r, r, r], 0, gc);
      if (id === 'sun') c.add(geo('circ'), B, [x, 0, z - .01], [r * .97, r * .97, 1], 0, '#1b1f27');
      c.add(geo('box'), B, [s * (hw + .02) * .5 + s * .38, .1, (z + ez) / 2], [.05, .05, Mx(.2, z - ez)], [0, 0, 0], gc);
    }
    c.add(geo('box'), B, [0, .08, z], [.36, .05, .05], 0, gc);
  }
  if (mk?.[0]) {
    const [, mc] = mk;
    c.add(geo('half'), B, [0, -.66, fz - .32], [Mx(.95, hw * .8), .52, .55], 0, mc);
    c.add(geo('box'), B, [0, -.5, fz + .2], [Mx(.9, hw * .7), .025, .04], 0, dark(mc));
    for (const s of [-1, 1]) c.add(geo('box'), B, [s * hw * .93, -.45, (fz + ez) / 2 - .1], [.03, .03, Mx(.2, fz - ez)], [.35, 0, 0], dark(mc));
  }
  if (ear?.[0]) {
    const [id, ec] = ear;
    if (id === 'phones') {
      const top = e.y1 * 1.04 + .04, ry = top + .35;
      c.add(geo('tor', .07, PI, 6, 18), B, [cx, -.35, ez], [hw + .18, ry, .9], [0, PI / 2 * 0, 0], ec);
      for (const s of [-1, 1]) c.add(geo('cyl', 1, 1, 16), B, [s * (hw + .14), -.35, ez], [.34, .24, .34], [0, 0, PI / 2], ec);
    } else if (id === 'studs' || id === 'hoops') {
      for (const s of [-1, 1]) {
        if (id === 'studs') c.add(geo('sph', 8, 6), B, [s * (hw + .03), -.72, ez + .05], [.11, .11, .11], 0, ec);
        else c.add(geo('tor', .18, PI * 2, 6, 14), B, [s * (hw + .04), -.85, ez + .05], [.15, .15, .15], [0, PI / 2, 0], ec);
      }
    }
  }
  return c.geo();
}

// b: 가슴 공간 몸통 범위 { rt,u,f,o, w,h,dz (반폭, 높이, 앞뒤 반깊이), back (등 면까지 거리) }
export function buildBackAcc(b, acc, dark) {
  const bk = acc.back; if (!bk?.[0]) return null;
  const c = collector(), B = { rt: b.rt, u: b.u, f: b.f, o: b.o, k: 1 }, [id, bc] = bk, W = b.w, H = b.h;
  if (id === 'backpack') {
    c.add(geo('box'), B, [0, -H * .05, -b.back - W * .22], [W * 1.05, H * .78, W * .48], 0, bc);
    c.add(geo('box'), B, [0, -H * .22, -b.back - W * .5], [W * .8, H * .32, W * .12], 0, dark(bc));
    for (const s of [-1, 1]) c.add(geo('box'), B, [s * W * .32, H * .05, 0], [W * .14, H * .95, (b.back + b.dz) * 1.02], 0, dark(bc));
  } else if (id === 'cross') {
    c.add(geo('box'), B, [0, 0, 0], [W * .13, H * 1.45, (b.back + b.dz) * 1.04], [0, 0, .78], dark(bc));
    c.add(geo('box'), B, [W * .55, -H * .5, b.dz + W * .06], [W * .55, H * .36, W * .2], [0, 0, .1], bc);
  }
  return c.geo();
}

// ---------- 평가 ----------
// ctx: { S (style 메타), part(id)->{outfit,slot,body}, list(body,slot), hairTargets:Set, orig(id)->hex|null, nFace,nBrow,nMouth,nCheek, swatch }
const themeOf = (S, o) => Object.keys(S.themes).find(t => S.themes[t].includes(o)) || 'street';

export function effColors(p, ctx) {
  const o = id => ctx.orig(id), cl = p.colors || {};
  return {
    top: cl.top || o(p.top), bottom: cl.bottom || o(p.legs), shoes: cl.shoes || o(p.feet),
    hair: cl.hair || ctx.origHair?.(p) || null, skin: cl.skin || ctx.defSkin,
  };
}

const neutralFor = (S, l) => l > .55 ? pk(S.neutral.dark) : pk(S.neutral.light);

export function critique(p, ctx) {
  const S = ctx.S, T = S.txt, notes = [], good = [];
  let score = 100;
  const bad = (pen, k, fix) => { score -= pen; notes.push({ pen, msg: T[k], fix }); };
  const out = s => ctx.part(p[s])?.outfit;
  const th = { head: themeOf(S, out('head')), top: themeOf(S, out('top')), legs: themeOf(S, out('legs')), feet: themeOf(S, out('feet')) };
  const topO = out('top');
  // 1) 옷 장르 섞임
  const costume = ['head', 'top', 'legs', 'feet'].filter(s => th[s] === 'costume'), cosOutfits = new Set(costume.map(out));
  const hairHead = ctx.hairTargets.has(p.head);
  if (costume.length && (costume.length < 4 || cosOutfits.size > 1) && !(costume.length === 3 && th.head !== 'costume' && hairHead && cosOutfits.size === 1)) {
    bad(22, 'mixCostume', q => {
      const o = th.top === 'costume' ? topO : [...cosOutfits][0];
      for (const s of ['top', 'legs', 'feet']) { const m = ctx.list(q.body, s).find(x => x.outfit === o); if (m) q[s] = m.id; }
      if (!ctx.hairTargets.has(q.head) || themeOf(S, ctx.part(q.head)?.outfit) === 'costume') { const m = ctx.list(q.body, 'head').find(x => x.outfit === o); if (m) q.head = m.id; }
    });
  } else if (!costume.length) {
    const set = new Set([th.top, th.legs, th.feet]);
    if (set.has('office') && set.size > 1 && !(th.top === 'street' && th.legs === 'office')) bad(8, 'mixOffice', q => {
      const o = ctx.part(q.top)?.outfit;
      for (const s of ['legs', 'feet']) { const m = ctx.list(q.body, s).find(x => x.outfit === o); if (m) q[s] = m.id; }
    });
    if (set.size === 1 && set.has('office')) good.push(T.goodSet);
  } else good.push(T.goodCostume);
  // 2) 색
  const ec = effColors(p, ctx), C = Object.fromEntries(Object.entries(ec).map(([k, v]) => [k, v ? hsl(v) : null]));
  const { top: t, bottom: b, shoes: sh, hair: hr, skin: sk } = C;
  const isCos = costume.length === 4;
  if (!isCos && t && b) {
    const d = hueD(t.h, b.h);
    if (vivid(t) && vivid(b) && d > 35 && d < 140) bad(15, 'clashTB', q => { q.colors = { ...q.colors, bottom: neutralFor(S, t.l) }; });
    else if (Ma(t.l - b.l) < .1 && (d < 25 || (t.s < .18 && b.s < .18) || (t.l > .72 && b.l > .72))) bad(8, 'blob', q => { q.colors = { ...q.colors, bottom: hexOf(b.h, b.s * .9, t.l > .5 ? Mx(.12, t.l - .38) : Mn(.88, t.l + .38)) }; });
    else if (vivid(t) && vivid(b) && d >= 150) good.push(T.goodComp);
    else if (d < 30 && Ma(t.l - b.l) > .15) good.push(T.goodTone);
    else if (!vivid(t) && !vivid(b)) good.push(T.goodCalm);
  }
  if (!isCos && sh && vivid(sh) && t && b && !(vivid(t) && hueD(sh.h, t.h) < 35) && !(vivid(b) && hueD(sh.h, b.h) < 35)) {
    bad(7, 'shoesOff', q => { q.colors = { ...q.colors, shoes: b && b.l < .4 ? '#f2f2f2' : '#1d1d1d' }; });
  }
  if (hr && sk && Ma(hr.l - sk.l) < .13) bad(9, 'hairSkin', q => { q.colors = { ...q.colors, hair: sk.l > .45 ? hexOf(hr.h, Mn(.6, hr.s), Mx(.1, sk.l - .42)) : hexOf(hr.h, hr.s, Mn(.85, sk.l + .4)) }; });
  // 강한 색 개수
  const acc = p.acc || {}, accC = Object.entries(acc).filter(([, v]) => v?.[0]).map(([k, v]) => [k, hsl(v[1])]);
  const strong = [];
  for (const c of [t, b, sh, ...accC.map(x => x[1])]) if (vivid(c) && !strong.some(h => hueD(h, c.h) < 40)) strong.push(c.h);
  if (!isCos && strong.length >= 3) bad(10, 'tooVivid', q => {
    const n = { ...q.acc };
    for (const [k, v] of Object.entries(n)) if (v?.[0] && vivid(hsl(v[1]))) n[k] = [v[0], t ? (vivid(t) ? neutralFor(S, .3) : ec.top) : '#2b2f36'];
    q.acc = n; if (sh && vivid(sh)) q.colors = { ...q.colors, shoes: '#f2f2f2' };
  });
  if (Ma(p.ht | 0) === 2 && Ma(p.hs | 0) === 2 && Math.sign(p.ht) !== Math.sign(p.hs)) bad(5, 'shape', q => { q.hs = Math.sign(q.hs); });
  // 3) 얼굴
  if (!p.mouth) bad(6, 'noMouth', q => { q.mouth = 1; });
  if (sk && sk.l < .38 && S.thinEyes.includes(p.face)) bad(5, 'darkEyes', q => { q.face = 2; });
  // 4) 소품
  const nAcc = accC.length;
  if (nAcc > 3) bad(10, 'tooMany', q => { const n = { ...q.acc }; for (const k of ['back', 'ear', 'mask']) if (Object.values(n).filter(v => v?.[0]).length > 3 && n[k]?.[0]) n[k] = null; q.acc = n; });
  if (acc.hat?.[0] && S.headwear.includes(p.head)) bad(14, 'hatOnHat', q => { q.acc = { ...q.acc, hat: null }; });
  if (acc.glasses?.[0] === 'sun' && acc.mask?.[0]) bad(9, 'hidden', q => { q.acc = { ...q.acc, mask: null }; });
  if (isCos && nAcc) bad(6, 'accCostume', q => { q.acc = {}; });
  for (const [k, c] of accC) if (vivid(c) && !(t && hueD(c.h, t.h) < 35) && !(b && hueD(c.h, b.h) < 35) && !(hr && hueD(c.h, hr.h) < 30) && strong.length < 3) {
    bad(4, 'accOff', q => { q.acc = { ...q.acc, [k]: [q.acc[k][0], ec.top && vivid(t) ? ec.top : neutralFor(S, .3)] }; }); break;
  }
  if (nAcc >= 1 && nAcc <= 2 && !notes.some(n => n.msg === T.accOff)) good.push(T.goodAcc);
  score = Mx(0, Mn(100, score));
  const grade = S.grades.find(([min]) => score >= min) || S.grades[S.grades.length - 1];
  return { score, grade: grade[1], notes: notes.sort((a, b) => b.pen - a.pen), good: [...new Set(good)].slice(0, 2) };
}

// 평가가 짚은 문제를 순서대로 고친다. 고친 내용 문구 목록을 돌려준다.
export function improve(p, ctx, norm, max = 10) {
  let q = norm(structuredClone(p)); const done = [];
  for (let i = 0; i < max; i++) {
    const r = critique(q, ctx), n = r.notes.find(x => x.fix);
    if (!n) break;
    const nx = structuredClone(q); n.fix(nx); const nn = norm(nx);
    if (critique(nn, ctx).score <= r.score) break;
    q = nn; done.push(n.msg);
  }
  return { p: q, fixed: done };
}

// ---------- 생성 ----------
// 장르와 배색 규칙으로 후보를 여러 개 만들고, 평가해서 가장 좋은 것을 고른 뒤 다듬는다.
function palette(S, vibe) {
  const h = ri(360);
  switch (vibe) {
    case 'mono': { const l = .14 + Mrnd() * .12; return { top: hexOf(h, .08, l + .1), bottom: hexOf(h, .06, l), shoes: pk(['#f2f2f2', '#1d1d1d']), acc: hexOf(h, .05, .2) }; }
    case 'pastel': return { top: hexOf(h, .55, .84), bottom: hexOf(h + pk([0, 180, 30]), .4, .78), shoes: '#fff6e0', acc: hexOf(h + 15, .45, .8) };
    case 'point': { const n = pk(S.neutral.dark.concat(S.neutral.light)), nl = hsl(n).l; return { top: hexOf(h, .65, .5), bottom: n, shoes: nl < .4 ? '#f2f2f2' : '#1d1d1d', acc: hexOf(h, .6, .45) }; }
    case 'tone': return { top: hexOf(h, .35, .62), bottom: hexOf(h, .35, .28), shoes: hexOf(h, .2, .2), acc: hexOf(h, .3, .45) };
    case 'comp': return { top: hexOf(h, .55, .55), bottom: hexOf(h + 180, .45, .32), shoes: '#f2f2f2', acc: hexOf(h, .5, .5) };
    default: return { top: hexOf(h, .3, .4), bottom: hexOf(h + 30, .25, .3), shoes: hexOf(h + 20, .35, .3), acc: hexOf(h + 30, .35, .35) };
  }
}

// 자유 후보: 예전 무작위처럼 아무 부품, 아무 색. 평가가 걸러 내고 다듬는 몫이 된다
function freeCand(ctx, body) {
  const S = ctx.S, p = { body, colors: {}, acc: {} };
  for (const s of ['head', 'top', 'legs', 'feet']) p[s] = pk(ctx.list(body, s))?.id;
  for (const k of ['top', 'bottom', 'shoes', 'skin']) if (Mrnd() < .7) p.colors[k] = pk(ctx.swatch[k]);
  p.colors.hair = pk(ctx.swatch.hair);
  if (ctx.hairTargets.has(p.head) && Mrnd() < .6) p.hair = pk(ctx.hairStyles)?.[0] || null;
  for (const k of Object.keys(S.acc)) if (Mrnd() < .35) p.acc[k] = [pk(S.acc[k].items)[0], pk(S.accSwatch)];
  p.face = ri(ctx.nFace); p.brow = ri(ctx.nBrow); p.mouth = ri(ctx.nMouth); p.cheek = ri(ctx.nCheek); p.ht = ri(5) - 2; p.hs = ri(5) - 2;
  return p;
}

function candidate(ctx, opt) {
  const S = ctx.S, body = opt.body || pk(['m', 'f']), r = Mrnd();
  if (!opt.vibe && !opt.theme && Mrnd() < .5) return freeCand(ctx, body);
  const theme = opt.theme || (r < .55 ? 'street' : r < .75 ? 'office' : r < .88 ? 'work' : 'costume');
  const outs = o => ctx.list(body, 'top').map(x => x.outfit).filter(x => themeOf(S, x) === o && (!ctx.locked || !ctx.locked(x)));
  const pool = outs(theme).length ? outs(theme) : outs('street');
  const main = pk(pool), p = { body, colors: {}, acc: {} };
  for (const s of ['top', 'legs', 'feet', 'head']) {
    const same = ctx.list(body, s).find(x => x.outfit === main);
    const alt = ctx.list(body, s).filter(x => themeOf(S, x.outfit) === theme && (!ctx.locked || !ctx.locked(x.outfit)));
    p[s] = (theme === 'costume' || Mrnd() < .6 || !alt.length ? same : pk(alt))?.id || same?.id;
  }
  if (theme !== 'costume' && Mrnd() < .7) {
    const hs = ctx.list(body, 'head').filter(x => ctx.hairTargets.has(x.id) && themeOf(S, x.outfit) !== 'costume');
    if (hs.length) p.head = pk(hs).id;
    if (ctx.hairTargets.has(p.head) && Mrnd() < .6) p.hair = pk(ctx.hairStyles.filter(h => h[0].startsWith(body + '-') || Mrnd() < .3))?.[0] || null;
  }
  if (theme !== 'costume') {
    const pal = palette(S, opt.vibe || pk(S.vibes));
    p.colors = { top: pal.top, bottom: pal.bottom, shoes: pal.shoes };
    const nA = pk([0, 1, 1, 2, 2, 3]), slots = Object.keys(S.acc).sort(() => Mrnd() - .5).slice(0, nA);
    for (const k of slots) { const it = pk(S.acc[k].items); p.acc[k] = [it[0], Mrnd() < .5 ? pal.acc : it[2]]; }
  }
  p.colors.skin = pk(ctx.swatch.skin);
  p.colors.hair = Mrnd() < .7 ? pk(S.hairNatural) : pk(ctx.swatch.hair);
  Object.assign(p, portraitFeatures(Mrnd));
  p.ht = pk([-1, 0, 0, 1]); p.hs = pk([-1, 0, 0, 0]);
  return p;
}

export function generate(ctx, norm, opt = {}) {
  const n = opt.n || 12; let best = null, bs = -1, sum = 0;
  for (let i = 0; i < n; i++) { const c = norm(candidate(ctx, opt)), s = critique(c, ctx).score; sum += s; if (s > bs) { bs = s; best = c; } }
  const im = improve(best, ctx, norm), fin = critique(im.p, ctx);
  return { p: im.p, n, avg: Math.round(sum / n), best: bs, final: fin.score, fixed: im.fixed };
}
