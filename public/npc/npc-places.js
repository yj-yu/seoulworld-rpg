import { hypot } from '../lib/hyp.js';
// NPC 장소별 일상 (번들 밖 모듈, src/npc/index.js가 준비 뒤 한 번 불러옴. 실패하면 기존 군중 그대로)
//   mul: 출퇴근 시간 지하철역 주변, 등하교 시간 학교 주변, 밤 번화가(홍대, 이태원, 강남역, 신촌, 건대) 청크의 보행 인파 배율
//   ar : 새로 나오는 군중의 모습 (학교 앞 아이, 학생 / 역 앞 직장인 / 공원 어르신), 확률은 places.json k
//   seat, free: 쉬는 시민이 앉을 근처 빈 벤치 고르기, 비우기 (한 벤치 한 명)
//   ex : 걷지 않고 서 있는 사람 (초등학교 앞 하교 마중 보호자와 아이 / 노점, 라면 가판 뒤 상인 / 벤치 앞에서 이야기하는 어르신 2~3명 / 홍대, 신촌 거리 공연자와 관객)
// 데이터: public/data/npc/places.json (scripts/bake-npc-places.mjs). 시간대 규칙은 추정이다.
const { floor, PI, sin, cos, atan2, max, min } = Math;
const inW = (h, ws) => ws.some(([a, b]) => h >= a && h < b);
const hs = s => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return x >>> 0; };

export async function create({ getJ, toX, toZ, scene, ar, THREE, ok: ok0, now = () => new Date(), pg: pgF = () => null, wx = () => '', bl = () => null }) {
  const [P, HR, SW] = await Promise.all([getJ('data/npc/places.json'), getJ('data/hanriver-parks.json').catch(() => []), getJ('data/subway-stations.json').catch(() => ({}))]), K = P.k, G = 300, grid = new Map();
  const han = HR.map(p => [toX(p.c[1]), toZ(p.c[0])]), nts = (P.nt || []).map(([la, lo]) => [toX(lo), toZ(la)]);
  // 낮 번화가 보행가 (명동, 인사동, 남대문시장, 동대문, 가로수길): K.day 시간 인파 배율 K.dyMul
  const dys = (P.dy || []).map(([la, lo]) => [toX(lo), toZ(la)]), dayHot = (x, z, h) => inW(h, [K.day]) && dys.some(([a, b]) => hypot(a - x, b - z) < K.dyR);
  const nite = (x, z, h, r = K.ntR) => inW(h, K.night) && nts.some(([a, b]) => hypot(a - x, b - z) < r);
  // 한강 공원 근처 아침(5:30~8:30), 저녁(18:30~22) 러너: 새로 나오는 군중 중 K.runP 비율
  const runner = (x, z, h, seed) => inW(h, K.run) && (seed >>> 7) % 100 < K.runP * 100 && han.some(([a, b]) => hypot(a - x, b - z) < K.runR);
  const put = (x, z, v) => { const k = floor(x / G) + ',' + floor(z / G); (grid.get(k) || grid.set(k, []).get(k)).push(v); };
  for (const [la, lo] of P.st) put(toX(lo), toZ(la), [toX(lo), toZ(la), -1]);
  for (const [la, lo, l] of P.sc) put(toX(lo), toZ(la), [toX(lo), toZ(la), l]);
  // (x, z)에서 r 안의 가장 가까운 역(t=-1) 또는 학교(t=0~2) 중 조건 f를 만족하는 것
  const near = (x, z, r, f) => {
    let best = null, bd = r;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of grid.get(floor(x / G + i) + ',' + floor(z / G + j)) || []) {
      const d = hypot(p[0] - x, p[1] - z); if (d < bd && f(p)) { bd = d; best = p; }
    }
    return best;
  };
  const rush = (h, we) => !we && inW(h, K.rush), sch = (h, we) => p => !we && p[2] >= 0 && inW(h, K.school[p[2]]);
  // [BLDG-B] the named meshes (benches, vending machines, bus stops) are looked up once and kept while they are still in the scene: a
  // whole-scene name search per call, several calls per frame, was about 2 % of the world step (perf check 1212). A missing or
  // removed mesh is searched again on the next call.
  const named = new Map(), inScene = o => { while (o && o !== scene) o = o.parent; return !!o; };
  const byName = name => { let m = named.get(name); if (!m || !inScene(m)) { m = scene.getObjectByName(name); if (m) named.set(name, m); else named.delete(name); } return m; };
  const inst = (name, px, pz, r, cb) => {
    const m = byName(name), e = m?.visible && m.instanceMatrix.array;
    for (let i = 0; e && i < m.count; i++) { const o = i * 16; if (hypot(e[o + 12] - px, e[o + 14] - pz) < r) cb(e, o, i); }
  };
  // 학교 앞 보도 한 점: 학교 점에서 바깥으로 나선형으로 찾은 가장 가까운 보도 (없으면 null). 한 번 찾으면 기억
  // 지하철 출입구 덮개(subway.js가 그림, 충돌 없음) 3.2m 안에는 세우지 않는다
  const exG = new Map(); for (const st of SW.stations || []) for (const [la, lo] of st.exits || []) { const x = toX(lo), z = toZ(la), k = floor(x / 50) + ',' + floor(z / 50); (exG.get(k) || exG.set(k, []).get(k)).push([x, z]); }
  const ok = (x, z) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of exG.get(floor(x / 50 + i) + ',' + floor(z / 50 + j)) || []) if (hypot(a - x, b - z) < 3.2) return false; return !!ok0?.(x, z); };
  const gates = new Map(), gate = (sx, sz, R = 70) => {
    const k = sx + ',' + sz; if (gates.has(k)) return gates.get(k);
    let g = null;
    for (let r = 4; !g && r <= R; r += 3) for (let a = 0; a < 12; a++) { const x = sx + sin(a * PI / 6) * r, z = sz + cos(a * PI / 6) * r; if (ok(x, z)) { g = [x, z]; break; } }
    return gates.set(k, g), g;
  };
  // 생활 장면 자리 (Overture places, 정수 좌표 평평한 배열): 편의점 cv, 식당 밀집 거리 lu, 시장 mk, 교회와 성당(0), 절(1) ch
  const pg = (a = [], st = 2) => { const g = new Map(); for (let i = 0; i < a.length; i += st) { const x = toX((a[i + 1] + 12676000) / 1e5), z = toZ((a[i] + 3742000) / 1e5), k = floor(x / G) + ',' + floor(z / G); (g.get(k) || g.set(k, []).get(k)).push([x, z, a[i + 2] | 0]); } return g; };
  const SG = { cv: pg(P.cv), lu: pg(P.lu), mk: pg(P.mk), ch: pg(P.ch, 3) };
  const around = (g, px, pz, r, cb) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of g.get(floor(px / G + i) + ',' + floor(pz / G + j)) || []) if (hypot(p[0] - px, p[1] - pz) < r) cb(p); };
  // 장면 하나: 자리(가장 가까운 보도) 둘레 후보 오프셋 중 보도이고 남과 0.75m 떨어진 곳에 한 명씩. f(k, u) -> [모습 번호, 로컬 x(옆), 로컬 z(앞, 가게 쪽 +), 바라보는 방향 더하기, 덧붙일 값]
  const grp = (out, id, p, n, f) => {
    const g = gate(p[0], p[1], K.scGate); if (!g) return;
    const fy = atan2(p[0] - g[0], p[1] - g[1]), used = [], c = cos(fy), sn = sin(fy);
    for (let k = 0; k < n; k++) {
      const u = hs(id + k), [ai, lx, lz, dy, o] = f(k, u);
      for (const [mx, mz] of [[1, 1], [1, -1], [-1, 1], [.5, .5], [1.6, 1], [-1.6, 1], [0, 0]]) {
        const ax = lx * mx, az = lz * mz, x = g[0] + c * ax + sn * az, z = g[1] - sn * ax + c * az;
        if (ok(x, z) && used.every(([a, b]) => hypot(a - x, b - z) > .75)) { used.push([x, z]); out.push({ i: id + ':' + k, a: ar[ai], x, z, y: fy + (mz < 0 ? PI : 0) + (mx * mz < 0 ? -dy : dy), ac: 'social_chat', ...o }); break; }
      }
    }
  };
  const seats = new Map(), m4 = new THREE.Matrix4(), col = new THREE.Color();
  let pr = null;
  const sgM = new Map(), NO = [], sgP = []; // sgP: 칸 배열 재사용(프레임마다 새 배열을 만들지 않게)
  // 부품 상자,원기둥을 정점 색과 함께 하나의 지오메트리로 합친다 (인덱스 없이)
  const merge = parts => {
    const pos = [], nor = [], cl = [];
    for (const [g, x, y, z, c] of parts) {
      const n = g.index ? g.toNonIndexed() : g; n.translate(x, y, z);
      pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array);
      for (let i = 0; i < n.attributes.position.count; i++) cl.push(c, c, c);
      g.dispose(); n !== g && n.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
    return g;
  };
  const mkProps = () => {
    const C = THREE.CylinderGeometry, B = THREE.BoxGeometry, mk = (g, n) => {
      const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }), n);
      m.count = 0; m.frustumCulled = false; m.castShadow = true; m.setColorAt(0, col.setHex(0xffffff)); scene.add(m); return m;
    };
    // 우산: 꼭짓점이 위인 덮개(원뿔대) + 손잡이 대 (원점 = 덮개 꼭대기)
    const u = mk(merge([[new C(.03, .56, .2, 10, 1, true), 0, -.1, 0, 1], [new C(.012, .012, .82, 5), 0, -.41, 0, .15]]), 96);
    u.material.side = THREE.DoubleSide;
    // 강아지: 몸통, 머리, 주둥이, 귀 대신 꼬리, 다리 4개 (원점 = 발바닥 가운데, +z 앞)
    const L = .17, d = mk(merge([[new B(.17, .15, .4), 0, .27, 0, 1], [new B(.14, .14, .15), 0, .38, .24, 1], [new B(.08, .07, .09), 0, .35, .34, .8], [new B(.03, .03, .14), 0, .34, -.24, 1],
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => [new B(.045, L + .02, .045), sx * .06, L / 2, sz * .14, .85])]), 24);
    // 자선냄비: 다리 3개 + 빨간 냄비 + 위 팻말 (원점 = 바닥 가운데). 인스턴스 색이 빨강, 다리는 어둡게
    // 마스크: 얼굴 앞 납작한 상자 (원점 = 마스크 가운데). 눈사람: 공 두 개 + 코 (원점 = 바닥)
    const S = THREE.SphereGeometry, ms = mk(merge([[new B(.11, .07, .03), 0, 0, 0, 1]]), 120), sm = mk(merge([[new S(.42, 10, 8), 0, .4, 0, 1], [new S(.28, 10, 8), 0, 1.02, 0, 1], [new C(.02, .045, .16, 6).rotateX(PI / 2), 0, 1.04, .3, .9]]), 8);
    // 배달 기사 장비: 헬멧(원점 = 머리 위) + 등 배달 상자. 오토바이: 바퀴 둘, 발판, 앞 기둥과 핸들, 안장, 뒤 상자 (원점 = 바닥, +z 앞)
    const rk = mk(merge([[new S(.15, 10, 8), 0, 0, 0, 1], [new B(.36, .34, .3), 0, -.62, -.27, 1.1]]), 8);
    const sc = mk(merge([[new C(.2, .2, .1, 12).rotateZ(PI / 2), 0, .2, .55, .15], [new C(.2, .2, .1, 12).rotateZ(PI / 2), 0, .2, -.55, .15], [new B(.3, .12, .8), 0, .3, 0, 1], [new B(.12, .7, .12), 0, .7, .5, 1], [new B(.6, .05, .05), 0, 1.05, .5, .3], [new B(.32, .14, .5), 0, .66, -.25, .35], [new B(.42, .38, .38), 0, .92, -.55, 1.1]]), 8);
    const kt = mk(merge([...[0, 2.09, 4.19].map(a => [new C(.015, .015, .95, 4), Math.sin(a) * .22, .47, Math.cos(a) * .22, .2]), [new C(.2, .17, .28, 12), 0, .78, 0, 1], [new B(.34, .2, .03), 0, 1.06, 0, 1.15]]), 8);
    return { u, d, kt, ms, sm, rk, sc };
  };
  return {
    seat(a) {
      if (!P.sbAct.includes(a.activity)) return 0;
      let best = 0, bd = P.sbR; const now = performance.now() / 1e3;
      for (const [nm, ox, oz] of P.bn) inst(nm, a.x, a.z, bd, (e, o, i) => {
        const x = e[o + 12] + e[o] * ox + e[o + 8] * oz, z = e[o + 14] + e[o + 2] * ox + e[o + 10] * oz, d = hypot(x - a.x, z - a.z), k = nm + i;
        if (d < bd && !(seats.get(k) > now)) { bd = d; best = { k, x, z, y: e[o + 13], yaw: atan2(e[o + 8], e[o + 10]) }; }
      });
      if (best) seats.set(best.k, now + 60);
      return best;
    },
    free: k => seats.delete(k),
    // 밤에 집으로 (K.home 시간): 길을 걷던 사람 일부(K.homeP)가 14m 안 아파트, 주택(종류 1, 2) 벽 앞까지 걸어가 들어가 사라진다
    door(a, h) {
      if (!inW(h, K.home) || a.ab || hs(a._cid || a.npc?.uuid || '') % 100 >= K.homeP * 100) return 0;
      let best = 0, bd = 14;
      for (const b of bl(a.x, a.z) || []) {
        if (b.k !== 1 && b.k !== 2 || b.bx !== undefined) continue;
        const cx = Math.max(b.x0, Math.min(b.x1, a.x)), cz = Math.max(b.z0, Math.min(b.z1, a.z)), d = hypot(cx - a.x, cz - a.z);
        if (d < bd && d > .5) { bd = d; best = { k: 'home', x: cx + (a.x - cx) / d * .35, z: cz + (a.z - cz) / d * .35, y: a.y, yaw: atan2(cx - a.x, cz - a.z), s: 1, h: 1 }; }
      }
      return best;
    },
    mul(x, z, h, we) {
      return (globalThis.__game?.news?.crowd?.(x, z) ?? 1) * (rush(h, we) && near(x, z, K.stR, p => p[2] < 0) ? K.stMul : 1) * (near(x, z, K.scR, sch(h, we)) ? K.scMul : 1) * (nite(x, z, h) ? K.ntMul * (we ? K.ntWe : 1) : 1) * (dayHot(x, z, h) ? K.dyMul * (we ? K.ntWe : 1) : 1);
    },
    act: (x, z, h, seed) => runner(x, z, h, seed) ? 'exercise_run' : null,
    ar(x, z, h, we, seed, zone) {
      if (runner(x, z, h, seed)) return ar[2 + (seed & 1)];
      const u = (seed >>> 5) % 1000 / 1000, g = seed & 1, s = near(x, z, K.scR * .7, sch(h, we));
      if (s && u < K.scAr) return ar[s[2] ? 2 + g : 5 + g];
      if (u < K.ntAr && nite(x, z, h, K.ntR * .8)) return ar[2 + g];
      if (rush(h, we) && u < K.stAr && near(x, z, K.stR * .6, p => p[2] < 0)) return ar[g];
      if (zone === 'park' && inW(h, K.park) && u < K.parkAr) return ar[7 + g];
      return null;
    },
    ex(px, pz, h, rain, we) {
      const out = [];
      // 거리 공연: 저녁(주말은 오후부터), 비 오지 않을 때. 공연자는 손짓(wv), 관객은 반원으로 서서 보고 일부는 휴대폰으로 찍는다.
      if (!rain && inW(h, we ? K.buskWe : K.busk)) for (const [la, lo, yw] of P.bk) {
        const bx = toX(lo), bz = toZ(la); if (hypot(bx - px, bz - pz) > 160) continue;
        const id = 'bk:' + la; out.push({ i: id, a: ar[2 + (hs(id) & 1)], x: bx, z: bz, y: yw, ac: 'social_chat', wv: 1e9 });
        for (let k = 0; k < K.buskN; k++) {
          const q = hs(id + k), a = yw + (k / (K.buskN - 1) - .5) * 2.3, r = 3.4 + (q % 9) * .12, x = bx + sin(a) * r, z = bz + cos(a) * r;
          out.push({ i: id + ':' + k, a: ar[[0, 1, 2, 3, 3, 2, 5, 7][q % 8]], x, z, y: atan2(bx - x, bz - z), ac: 'social_chat', ph: q % 3 === 0 });
        }
      }
      if (h >= K.vend[0] && h < K.vend[1]) for (const [nm, ox, oz, dy] of P.vd) inst(nm, px, pz, K.vendR, (e, o, i) => {
        const id = 'vd:' + nm + i, q = hs(id), yaw = atan2(e[o + 8], e[o + 10]) + dy;
        out.push({ i: id, a: ar[[4, 8, 7, 1][q % 4]], x: e[o + 12] + e[o] * ox + e[o + 8] * oz, z: e[o + 14] + e[o + 2] * ox + e[o + 10] * oz, y: yaw, ac: 'work_focus', ph: 0 });
      });
      if (!rain && inW(h, [K.circle])) for (const [nm] of P.bn) inst(nm, px, pz, K.circleR, (e, o, i) => {
        const id = 'cc:' + nm + i, q = hs(id); if (q % 3) return;
        const fx = e[o + 8], fz = e[o + 10], n = 2 + (q >>> 3) % 2, cx = e[o + 12] + fx * 2.3, cz = e[o + 14] + fz * 2.3;
        for (let k = 0; k < n; k++) {
          const a = (q % 628) / 100 + k * 2 * PI / n, x = cx + sin(a) * .8, z = cz + cos(a) * .8;
          out.push({ i: id + ':' + k, a: ar[7 + ((q >> k) & 1)], x, z, y: atan2(cx - x, cz - z), ac: 'social_chat', ph: 0 });
        }
      });
      // 버스 정류장 대기줄: 쉘터(InstancedMesh 'bus-stops', 도로 쪽 열린 면이 -z) 앞에 출퇴근 시간 3~6명, 낮 1~2명, 밤 0~1명이 도로 쪽을 보고 선다
      if (h >= 5.5) inst('bus-stops', px, pz, K.stopR, (e, o, i) => {
        const id = 'bq:' + i, q = hs(id), n = rush(h, we) ? 3 + q % 4 : h < 21 ? 1 + q % 2 : q % 2, yaw = atan2(e[o + 8], e[o + 10]) + PI;
        for (let k = 0; k < n; k++) {
          const lx = (k - (n - 1) / 2) * .85 + ((q >>> k) % 3 - 1) * .12, lz = -.65 - ((q >>> (k + 3)) & 1) * .45;
          out.push({ i: id + ':' + k, a: ar[[0, 1, 2, 3, 0, 1, 7, 8, 5][(q >>> (k * 2)) % 9]], x: e[o + 12] + e[o] * lx + e[o + 8] * lz, z: e[o + 14] + e[o + 2] * lx + e[o + 10] * lz, y: yaw + ((q >>> k) % 5 - 2) * .25, ac: 'commute_transit', ph: (q >>> k) % 3 === 0 });
        }
      });
      // 하교 마중: 평일 초등학교 하교 시간(K.pick), 학교에서 가장 가까운 보도에 보호자 3~7명이 학교 쪽을 보고 기다린다.
      // 시간이 지나면 아이가 하나둘 나와 보호자 옆에서 손을 흔든다. 보호자는 엄마, 아빠, 조부모, 일하다 온 사람
      if (!we && !rain && inW(h, [K.pick])) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [sx, sz, t] of grid.get(floor(px / G + i) + ',' + floor(pz / G + j)) || []) {
        if (t || hypot(sx - px, sz - pz) > K.pickR) continue;
        const id = 'pk:' + (sx | 0) + ',' + (sz | 0), q = hs(id), g = gate(sx, sz); if (!g || q % 5 > 2) continue;
        const n = 3 + q % 5, fy = atan2(sx - g[0], sz - g[1]), used = [], free = (x, z) => ok(x, z) && used.every(([a, b]) => hypot(a - x, b - z) > .75) && used.push([x, z]), fr = (h - K.pick[0]) / (K.pick[1] - K.pick[0]);
        for (let k = 0; k < n; k++) {
          // 보도 폭이 좁으니 기본 자리(학교 반대편 반원)가 보도가 아니면 옆, 뒤, 가까운 자리를 차례로 본다
          const u = hs(id + k), a0 = fy + PI + (k / max(1, n - 1) - .5) * 1.9, r0 = 1.6 + (u % 7) * .2;
          let x, z, f = 0;
          for (const [da, rm] of [[0, 1], [PI / 2, 1], [-PI / 2, 1], [0, .5], [PI, .6], [PI / 2, 1.8], [-PI / 2, 1.8]]) { x = g[0] + sin(a0 + da) * r0 * rm; z = g[1] + cos(a0 + da) * r0 * rm; if (free(x, z)) { f = 1; break; } }
          if (!f) continue;
          out.push({ i: id + ':' + k, a: ar[[1, 3, 0, 8, 7, 1, 4, 3][u % 8]], x, z, y: fy + ((u >>> 4) % 5 - 2) * .2, ac: 'social_chat', ph: u % 3 === 0 });
          if ((u >>> 9) % 100 < fr * 130 && free(x + sin(fy) * .7 + cos(fy) * .35, z + cos(fy) * .7 - sin(fy) * .35)) { const kx = x + sin(fy) * .7 + cos(fy) * .35, kz = z + cos(fy) * .7 - sin(fy) * .35; out.push({ i: id + ':c' + k, a: ar[5 + ((u >>> 3) & 1)], x: kx, z: kz, y: fy + PI, ac: 'social_chat', wv: (u >>> 12) % 3 ? 0 : 1e9 }); }
        }
      }
      // 점심시간 직장인: 평일 식당 밀집 거리의 식당 세 곳 중 한 곳 앞에 11:40~12:25 2~5명 줄(가게 쪽을 보고 일부는 휴대폰),
      // 12:25~13:15엔 밥 먹고 나온 동료 2~4명이 둥글게 서서 이야기한다 (손짓 일부)
      if (!we && inW(h, [K.lunch])) around(SG.lu, px, pz, K.luR, p => {
        const id = 'lu:' + (p[0] | 0) + ',' + (p[1] | 0), q = hs(id); if (q % 3) return;
        const ar0 = u => [0, 1, 0, 1, 2, 3, 4][u % 7];
        if (h < K.lunch[0] + .75) grp(out, id, p, 2 + q % 4, (k, u) => [ar0(u), (k - .5) * .85, .5 + (u % 3) * .1, ((u >>> 5) % 3 - 1) * .3, { ac: 'lunch_local', ph: u % 3 === 0 }]);
        else { const n = 2 + q % 3; grp(out, id + 'c', p, n, (k, u) => { const a = k * 2 * PI / n; return [ar0(u), -2 + sin(a) * .75, -1.2 + cos(a) * .75, PI + a, { ac: 'lunch_local', wv: u % 4 ? 0 : 1e9 }]; }); }
      });
      // 심야 편의점: 22시~새벽 3시 반, 편의점 두 곳 중 한 곳 앞에 1~3명 (청년, 일 끝난 사람). 대부분 휴대폰을 보거나 마주 보고 이야기
      if (inW(h, K.late)) around(SG.cv, px, pz, K.cvR, p => {
        const id = 'cv:' + (p[0] | 0) + ',' + (p[1] | 0), q = hs(id); if (q & 1 || rain && q % 3) return;
        const n = 1 + q % 3; grp(out, id, p, n, (k, u) => [[2, 3, 4, 2, 0][u % 5], k * .9 - .45, -.9 - (k & 1) * .5, k ? -PI / 2 : n < 2 ? PI : PI / 2, { ac: 'social_chat', ph: u % 4 > 0 }]);
      });
      // 시장 흥정: 9시~19시 반, 시장 앞 보도에 상인(일하는 사람, 할머니)과 손님이 마주 서서 손짓한다. 2~4쌍, 비 오면 1쌍
      if (inW(h, [K.mkH])) around(SG.mk, px, pz, K.mkR, p => {
        const id = 'mk:' + (p[0] | 0) + ',' + (p[1] | 0), q = hs(id), n = rain ? 1 : 2 + q % 3;
        grp(out, id, p, n * 2, (k, u) => { const j = k >> 1, sx = (j - (n - 1) / 2) * 2.6, v = k & 1; return v ? [[1, 8, 7, 3, 1][u % 5], sx, -.75, 0, { ac: 'errand_shop', wv: u % 3 ? 1e9 : 0 }] : [[4, 8, 4, 7][u % 4], sx, .25, PI, { ac: 'work_focus', wv: u % 2 ? 1e9 : 0 }]; });
      });
      // 주말 교회와 성당(10:30~13:30 예배 뒤), 절(9~16시): 세 곳 중 두 곳 앞에 2~3명씩 작은 무리로 서서 인사하고 이야기한다. 어르신이 많다
      if (we && !rain) around(SG.ch, px, pz, K.chR, p => {
        if (!inW(h, [K.chH[p[2]]])) return;
        const id = 'ch:' + (p[0] | 0) + ',' + (p[1] | 0), q = hs(id); if (q % 3 > 1) return;
        const m = 2 + q % 2; grp(out, id, p, m * 3 - (q >>> 4) % 2, (k, u) => {
          const gi = k / 3 | 0, a = (k % 3) * 2 * PI / 3 + gi, cx = (gi - (m - 1) / 2) * 3;
          return [p[2] ? [7, 8, 8, 7, 1][u % 5] : [8, 7, 0, 1, 8, 5, 6, 1][u % 8], cx + sin(a) * .7, -1.2 + cos(a) * .7, PI + a, { ac: 'social_chat', wv: u % 5 ? 0 : 1e9 }];
        });
      });
      // 학교 운동장 축구 (manifest.playgrounds [중심 x, z, 주축 각, 반길이, 조회대 쪽 반폭]): 평일 방과 후, 주말 낮에 비 오지 않으면
      // 운동장 셋 중 둘(주말 둘 중 하나)에서 6~12명이 축을 따라 앞뒤로 뛰고(달리기 동작, 2점 경로를 오감), 양쪽 골대 앞에 골키퍼가 선다. 주말엔 청년도 섞인다
      const PG = pgF();
      if (PG && !rain && inW(h, [we ? K.fbWe : K.fb])) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [mx, mz, t, L, g] of PG[(floor(px / 500) + i) + ',' + (floor(pz / 500) + j)] || []) {
        if (hypot(mx - px, mz - pz) > K.fbR || L < 14) continue;
        const id = 'fb:' + (mx | 0) + ',' + (mz | 0), q = hs(id); if (q % (we ? 2 : 3) > (we ? 0 : 1)) continue;
        const ux = cos(t), uz = sin(t), W = max(4, Math.abs(g)), at = (a, b) => [mx + a * ux - b * uz, mz + a * uz + b * ux], n = 6 + q % 7;
        for (let k = 0; k < n; k++) {
          const u = hs(id + k), r = v => ((u >>> v) % 1000) / 500 - 1, a1 = r(0) * (L - 8), b1 = r(10) * W * .8, a2 = max(8 - L, min(L - 8, a1 + (r(20) > 0 ? 1 : -1) * (8 + (u % 12)))), b2 = b1 * .6 + r(5) * W * .3;
          const [x1, z1] = at(a1, b1), [x2, z2] = at(a2, b2);
          out.push({ i: id + ':' + k, a: ar[we && u % 3 === 0 ? 2 + (u & 1) : 5 + (u % 5 === 0)], x: x1, z: z1, y: atan2(x2 - x1, z2 - z1), ac: 'exercise_run', pts: [x1, z1, x2, z2] });
        }
        for (const e of [-1, 1]) { const [x, z] = at(e * (L - 5), 0), u = hs(id + e); out.push({ i: id + ':g' + e, a: ar[5 + (u & 1)], x, z, y: atan2(mx - x, mz - z), ac: 'social_chat', wv: u % 3 ? 0 : 1e9 }); }
      }
      // 눈 오는 날 눈사람: 운동장 가운데 쪽에 눈사람(소품)을 둘러싼 아이 2~4명 (손짓 일부). 7~18시, 운동장 둘 중 하나
      if (wx() === 'snow' && h >= 7 && h < 18 && PG) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [mx, mz, t, L] of PG[(floor(px / 500) + i) + ',' + (floor(pz / 500) + j)] || []) {
        if (hypot(mx - px, mz - pz) > K.fbR) continue;
        const id = 'sn:' + (mx | 0) + ',' + (mz | 0), q = hs(id); if (q & 1) continue;
        const cx = mx + cos(t) * L * .3, cz = mz + sin(t) * L * .3, n = 2 + q % 3;
        for (let k = 0; k < n; k++) { const a = k * 2 * PI / n + (q % 7), x = cx + sin(a) * 1.1, z = cz + cos(a) * 1.1; out.push({ i: id + ':' + k, a: ar[5 + ((q >>> k) & 1)], x, z, y: atan2(cx - x, cz - z), ac: 'social_chat', wv: (q >>> (k + 3)) % 3 ? 0 : 1e9 }); }
      }
      // 배달 기사: 점심, 저녁, 밤 배달 시간(K.dlv)에 플레이어 근처 아파트, 주택 몇 곳(15분마다 바뀜) 앞 보도에 오토바이를 세우고
      // 헬멧과 배달 상자를 멘 기사가 건물 벽(현관)까지 뛰어갔다 돌아오기를 되풀이한다 (2점 경로, 달리기). 최대 K.dlMax명
      if (inW(h, K.dlv) && !rain) { let nd = 0; const sl = floor(h * 4);
        for (const b of bl(px, pz) || []) {
          if (nd >= K.dlMax || b.k !== 1 && b.k !== 2 || b.bx !== undefined) continue;
          const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2; if (hypot(cx - px, cz - pz) > K.dlR) continue;
          const id = 'dl:' + (b.x0 | 0) + ',' + (b.z0 | 0), q = hs(id + sl); if (q % K.dlN) continue;
          const g = gate(cx, cz, 45); if (!g) continue;
          const dx = max(b.x0, min(b.x1, g[0])), dz = max(b.z0, min(b.z1, g[1])), L = hypot(g[0] - dx, g[1] - dz); if (L < 4 || L > 30) continue;
          const ex = dx + (g[0] - dx) / L * .45, ez = dz + (g[1] - dz) / L * .45; nd++;
          out.push({ i: id + ':r', a: ar[[4, 2, 4, 0][q % 4]], x: g[0], z: g[1], y: atan2(ex - g[0], ez - g[1]), ac: 'exercise_run', pts: [g[0], g[1], ex, ez] });
        } }
      // 평일 오전, 오후 커피 타임(K.cof): 바닥 면적 K.cfA㎡ 이상 큰 상업 건물(오피스로 추정) 앞 보도에 직장인 2~4명이 둥글게 서서
      // 잠깐 이야기한다 (일부 휴대폰). 15분마다 바뀌고 최대 K.cfMax무리. 아파트 단지(종류 1, 큰 바닥) 앞에는 작업복 차림 경비원 한 명(K.grd 시간)
      if (!rain && (!we && inW(h, K.cof) || inW(h, [K.grd]))) { let nc = 0, ng = 0; const sl = floor(h * 4);
        for (const b of bl(px, pz) || []) {
          if (b.bx !== undefined || b.k !== 1 && b.k !== 3) continue;
          const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, A = (b.x1 - b.x0) * (b.z1 - b.z0); if (hypot(cx - px, cz - pz) > K.cfR) continue;
          const id = (b.k === 3 ? 'cf:' : 'gd:') + (b.x0 | 0) + ',' + (b.z0 | 0), q = hs(id + (b.k === 3 ? sl : ''));
          if (b.k === 3 && !we && inW(h, K.cof) && A >= K.cfA && nc < K.cfMax && !(q % K.cfN)) {
            nc++; const n = 2 + q % 3; grp(out, id, [cx, cz], n, (k, u) => { const a = k * 2 * PI / n; return [u % 3 ? (u & 1) : 2 + (u & 1), sin(a) * .7, -1.6 + cos(a) * .7, PI + a, { ac: 'cafe_break', ph: u % 4 === 0 }]; });
          } else if (b.k === 1 && inW(h, [K.grd]) && A >= K.gdA && ng < K.gdMax && !(q % K.gdN)) { ng++; grp(out, id, [cx, cz], 1, () => [4, 1.4, -.6, PI, { ac: 'work_focus' }]); }
        } }
      // 12월 1~24일 자선냄비(K.sa 시간): 큰 역 앞 보도에 종을 흔드는 봉사자 1명(손짓)과 빨간 냄비(소품), 3분마다 바뀌는 0~2명이 멈춰 서서 넣는다
      const dn = now();
      if (dn.getMonth() === 11 && dn.getDate() <= 24 && inW(h, [K.sa])) for (const [la, lo] of P.sa || []) {
        const x0 = toX(lo), z0 = toZ(la); if (hypot(x0 - px, z0 - pz) > K.saR) continue;
        const id = 'sa:' + la, sl = floor(h * 20), nd = hs(id + sl) % 3;
        grp(out, id, [x0, z0], 2 + nd, (k, u) => k ? [[1, 8, 0, 3, 7, 5][(u + sl) % 6], ((k & 1) - .5) * .9, -1.4, 0, { ac: 'errand_shop', ph: 0 }] : [[0, 1, 2][u % 3], 0, 0, PI, { ac: 'work_focus', wv: 1e9 }]);
      }
      // 도시 뉴스 행사(public/news/news.js gather): 축제 관객, 장날 손님이 행사 중심을 보고 선다. 보도, 빈자리만
      let nn = 0; const nw = [];
      // 통제 지점 수신호 경찰과 마라톤 주자(rd)는 차도 위라 보도 검사 없이, 주자(rn)는 젊은 사람 모습으로 코스(pts)를 따라 달린다
      for (const g of globalThis.__game?.news?.gather?.(px, pz) || []) if (nn < 44 && (g.rd || ok(g.x, g.z))) { nn++; nw.push({ i: g.i, a: (g.rn ? ar[2 + (g.q & 1)] : ar[[0, 1, 2, 3, 5, 6, 7, 8, 4][g.q % 9]]) || ar[0], x: g.x, z: g.z, y: g.y, ac: g.ac, ph: g.ph, wv: g.wv, pts: g.pts }); }
      // 사건 사람을 앞에 두어 자리 한도에 먼저 든다 (정류장 대기줄 같은 평소 사람은 뒤)
      return nw.concat(out);
    },
    // 소품: 비 올 때 우산(모든 시민), 반려견 산책 중인 사람 옆의 강아지. InstancedMesh 2개 (draw call 2)
    props(all, rain) {
      if (!pr) pr = mkProps();
      // 서로 비켜 걷기: 0.6m 안으로 겹친 두 사람(앉은 사람, 넘어진 사람, 보호자와 아이 짝 제외)을 서로 옆으로 조금씩 밀어낸다 (프레임마다 겹친 거리의 30%)
      if (all?.length > 1) {
        // 1 m 칸 열쇠는 숫자로 (문자열 열쇠는 사람마다 프레임마다 10개씩 만들어 갱신 시간의 큰 몫이었다). 칸,순서는 그대로
        const sg = sgM.clear() || sgM, ck = (fx, fz) => (fx + 524288) * 1048576 + fz + 524288; let pI = 0;
        for (const a of all) if (!a.ab && !a.sit && !(a.kdT > 0) && a.y != null) { const k = ck(floor(a.x), floor(a.z)); let c = sg.get(k); if (!c) { c = sgP[pI++] ||= []; c.length = 0; sg.set(k, c); } c.push(a); }
        for (const a of all) {
          // 횡단 대기자는 뒤에서 밀어도 차도로 밀려나지 않는다.
          if (a.ab || a.xg || a.sit || a.kdT > 0 || a.y == null) continue;
          for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of sg.get(ck(floor(a.x) + i, floor(a.z) + j)) || NO) {
            if (b === a || Math.abs(a.y - b.y) > 1.5 || b.npc?.guardianUuid === a.npc?.uuid || a.npc?.guardianUuid === b.npc?.uuid || a.cmp === b.npc?.uuid || b.cmp === a.npc?.uuid) continue;
            const dx = a.x - b.x, dz = a.z - b.z, d = hypot(dx, dz); if (d >= .6) continue;
            let ux = d > 1e-3 ? dx / d : sin(a.yaw + PI / 2), uz = d > 1e-3 ? dz / d : cos(a.yaw + PI / 2);
            const m = (.6 - d) * .3 * (a.wt > 9 ? .2 : 1);
            // [BLDG-B] someone waiting at the kerb to cross (xg, target a._tx/_tz across the road) is not pushed forward: a queue
            // behind them nudged the front waiter step by step into the road during a long red (korea-regional-ped-crossings
            // "people stand at the kerb on red"); only the sideways and backward part of the push applies
            if (a.xg && a._tx !== undefined) {
              const fx = a._tx - a.x, fz = a._tz - a.z, fl = hypot(fx, fz), f = fl > 1e-3 ? (ux * fx + uz * fz) / fl : 0;
              if (f > 0) { ux -= f * fx / fl; uz -= f * fz / fl; }
            }
            a.x += ux * m; a.z += uz * m;
          }
        }
      }
      const w = wx(), sn = w === 'snow'; let nu = 0, nd = 0, nk = 0, nm = 0, ns = 0, nr = 0;
      for (const a of all || []) {
        if (a.y == null || a.kdT > 0 || a.ab) continue;
        const sy = Math.sin(a.yaw), cy = Math.cos(a.yaw), q = hs(a._cid || a.npc?.uuid || 'x');
        if (nr < 8 && a._cid?.startsWith('dl:') && a.pts?.length === 4) {
          const c = K.dlC[q % K.dlC.length], P = a.pts, sy2 = atan2(P[2] - P[0], P[3] - P[1]) + PI / 2;
          m4.makeRotationY(a.yaw).setPosition(a.x, a.y + (a.hM || 1.7) * .97, a.z); pr.rk.setMatrixAt(nr, m4); pr.rk.setColorAt(nr, col.setHex(c));
          m4.makeRotationY(sy2).setPosition(P[0] + Math.sin(sy2 - PI / 2) * -.9, a.y, P[1] + Math.cos(sy2 - PI / 2) * -.9); pr.sc.setMatrixAt(nr, m4); pr.sc.setColorAt(nr++, col.setHex(c));
          continue;
        }
        // 마스크는 끔 (2026-12-11 사용자: 걷는 동작에서 얼굴에 안 붙고 떠 보임, 아이는 눈을 가림). 머리 본을 따라가게 만들기 전까지 0
        if (nm < 120 && q % 100 < K.mask) { const hy = a.y + (a.hM || 1.6) * (a.sit ? .675 : .868), f = (a.hM || 1.6) * .06; m4.makeRotationY(a.yaw).setPosition(a.x + sy * f, hy, a.z + cy * f); pr.ms.setMatrixAt(nm, m4); pr.ms.setColorAt(nm++, col.setHex([0xf4f4f5, 0x18181b, 0xf4f4f5, 0x93c5fd][q % 4])); }
        if (ns < 8 && a._cid?.startsWith('sn:') && a._cid.endsWith(':0')) { m4.makeRotationY(a.yaw + PI).setPosition(a.x + sy * 1.1, a.y, a.z + cy * 1.1); pr.sm.setMatrixAt(ns, m4); pr.sm.setColorAt(ns++, col.setHex(0xf8fafc)); }
        if ((rain || sn && q % 10 < 3 && !a._cid?.startsWith('sn:')) && nu < 96) { m4.makeRotationY(a.yaw).setPosition(a.x + cy * .12, a.y + (a.hM || 1.6) * (a.sit ? .72 : 1) + .3, a.z - sy * .12); pr.u.setMatrixAt(nu, m4); pr.u.setColorAt(nu++, col.setHex(K.umb[q % K.umb.length])); }
        if (nk < 8 && a._cid?.startsWith('sa:') && a._cid.endsWith(':0')) { m4.makeRotationY(a.yaw).setPosition(a.x + sy * .65, a.y, a.z + cy * .65); pr.kt.setMatrixAt(nk, m4); pr.kt.setColorAt(nk++, col.setHex(0xc8102e)); }
        if (a.activity === 'dog_walk' && nd < 24) {
          const bob = Math.abs(Math.sin((a.p || 0) * PI * 4)) * .03;
          m4.makeRotationY(a.yaw).setPosition(a.x + cy * .55 + sy * .6, a.y + bob, a.z - sy * .55 + cy * .6); pr.d.setMatrixAt(nd, m4); pr.d.setColorAt(nd++, col.setHex(K.dog[q % K.dog.length]));
        }
      }
      for (const [m, n] of [[pr.u, nu], [pr.d, nd], [pr.kt, nk], [pr.ms, nm], [pr.sm, ns], [pr.rk, nr], [pr.sc, nr]]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    },
    dispose() { if (pr) for (const m of [pr.u, pr.d, pr.kt, pr.ms, pr.sm, pr.rk, pr.sc]) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); } pr = null; },
  };
}
