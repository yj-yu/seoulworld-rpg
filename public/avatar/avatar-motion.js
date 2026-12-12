// 아바타 절차 모션(점프, 낙하, 착지, 앉기, 걷기 기울기, 가만히 있을 때 잔동작)과 모션 크리틱
// avatar.js가 클립(Idle/Walk/Run)을 돌린 뒤 overlay(ins)로 덧입힌다. 브라우저 없이 tests/avatar-motion.mjs가 같은 코드를 시험한다.
const { max: Mx, min: Mn, abs: Ma, hypot: Mh, floor: Mf, random: Mrnd0, sin: Ms, cos: Mc, PI } = Math;
export const PB = ['UpperArmL', 'UpperArmR', 'LowerArmL', 'LowerArmR', 'UpperLegL', 'UpperLegR', 'LowerLegL', 'LowerLegR', 'Torso', 'Head', 'FootL', 'FootR', 'WristL', 'WristR'];

// Walk and Run contact the ground with the same foot at phases .10 and .50
// in both shipped animation sets. Match fractional cycles, including the fade.
export function switchClip(ins, key, rate = 1) {
  const next = ins.ac[key] || ins.ac.idle;
  if (!next) return;
  const name = ins.ac[key] ? key : 'idle';
  if (ins.cl === name) { next.setEffectiveTimeScale(rate); return; }
  const old = ins.ac[ins.cl];
  next.reset().setEffectiveTimeScale(rate).setEffectiveWeight(1).play();
  if (old && old !== next) {
    if ((ins.cl === 'walk' && name === 'run') || (ins.cl === 'run' && name === 'walk')) {
      const a = old.getClip().duration, b = next.getClip().duration;
      next.time = ((old.time / a + (name === 'run' ? .4 : .6)) % 1) * b;
      old.setEffectiveTimeScale(rate * a / b);
    }
    old.crossFadeTo(next, .16, false);
  }
  ins.cl = name;
}

// Quaternius feet have independent Root tracks. Preserve the bind-space
// ankle socket when blending clips and applying a crouch or landing pose.
export function bindAnkles(pb) {
  return [0, 1].map(i => {
    const shin = pb[6 + i], foot = pb[10 + i];
    return shin && foot ? shin.worldToLocal(foot.getWorldPosition(foot.position.clone())) : null;
  });
}

export function createMotion(THREE, opt = {}) {
  const Mrnd = opt.random || Mrnd0;
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const _m = new THREE.Matrix4(), _r = [new THREE.Matrix4(), new THREE.Matrix4()], _pq = new THREE.Quaternion(), _aq = new THREE.Quaternion(), _iq = new THREE.Quaternion();
  // 부모 기준으로 바꾼 월드 축 회전: 뼈 로컬 축이 어떻게 놓였든 몸 기준으로 같은 방향으로 돈다
  const rotW = (b, axis, ang) => { if (!ang || !b) return; b.parent.getWorldQuaternion(_pq); _aq.setFromAxisAngle(axis, ang); b.quaternion.premultiply(_iq.copy(_pq).invert().multiply(_aq).multiply(_pq)); };
  // 절차 모션: 클립(Idle/Walk/Run) 위에 몸의 앞,옆,위 축(월드)으로 덧입힌다. 팔다리 로컬 축은 좌우와 체형마다 달라서
  // 로컬 오일러 부호만 뒤집으면 한쪽 팔이 몸 안으로 파고든다. 그래서 팔, 몸통, 머리, 다리 모두 몸 기준 축으로 돌린다.
  // mo: air 공중 시간, vy 수직 속도, jv 점프 종류, lead 앞발, landS 착지 세기, still 가만히 선 시간, fid 지금 하는 잔동작
  const mo = { air: 0, vy: 0, fallW: 0, jumpW: 0, landT: 0, landD: .32, landS: 1, hitT: 0, t: 0, force: null, sitT: 0, sitW: 0, jv: 0, lead: 0,
    still: 0, idleW: 0, swW: 0, swB: 0, swC: 0, swPh: 0, pit: 0, fid: null, fidN: 5, fid0: '', look: [0, 0], lookC: [0, 0], lookN: 2, moveW: 0, runW: 0, yaw: null, turn: 0, sym: false };
  const ease = (a, b, k) => a + (b - a) * Mn(1, k), sm = x => (x = Mn(1, Mx(0, x)), x * x * (3 - 2 * x)), cl1 = x => Mn(1, Mx(-1, x));
  const _Fw = V3(), _Rt = V3(), _Up = V3(0, 1, 0), _d = V3(), _ax = V3(), _p1 = V3(), _p2 = V3(), _tg = V3();
  // 포즈: a 팔 [바깥으로, 앞으로, 팔꿈치, 아래팔 목표 위쪽, 안쪽, 뒤쪽] (0 왼팔, 1 오른팔), to,hd [숙임, 돌림, 기울임], F 허벅지 앞, K 무릎, dy 엉덩이 높이
  const P = { a: [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]], to: [0, 0, 0], hd: [0, 0, 0], F: [0, 0], K: [0, 0], dy: 0 };
  const clrP = () => { for (const a of P.a) a.fill(0); P.to.fill(0); P.hd.fill(0); P.F.fill(0); P.K.fill(0); P.dy = 0; };
  function addP(w, q) {
    if (!(w > 1e-3)) return;
    if (q.a) for (let i = 0; i < 2; i++) if (q.a[i]) for (let j = 0; j < 6; j++) P.a[i][j] += (q.a[i][j] || 0) * w;
    for (const k of ['to', 'hd']) if (q[k]) for (let j = 0; j < 3; j++) P[k][j] += (q[k][j] || 0) * w;
    for (const k of ['F', 'K']) if (q[k]) for (let j = 0; j < 2; j++) P[k][j] += (q[k][j] || 0) * w;
    if (q.dy) P.dy += q.dy * w;
  }
  const both = a => [a, a];
  // 가만히 서 있을 때 가끔 하는 잔동작: 이름: [길이 초, 포즈(u 진행 0~1, t 시간, s 좌우 +-1)]
  const swipe = t => {
    const x = t < 2.5 ? t - 1.55 : t - 3.05;
    return sm(x / .21) * sm((.53 - x) / .32);
  };
  const FIDS = {
    phone: [5.2, (u, t) => {
      const scroll = swipe(t), read = sm((t - .3) * 2) * sm((4.9 - t) * 2);
      return { a: [[.02, .83, 1.84, .44, .64], [.01, .62 + scroll * .08, 1.9, .28 + scroll * .31, 1.01]],
        hd: [.38 * read - scroll * .045, .08, -.035], to: [.1, .035, 0] };
    }],
    shade: [3.1, (u, t, s) => {
      const turn = s * .28 * Ms(PI * 2 * u);
      return { a: [[.4, 2.58, 2.4, 2.95, 3.1], null], hd: [-.21, turn, -.06], to: [-.04, .6 * turn, 0] };
    }],
    sleeve: [2.6, (u, t) => {
      const pull = .5 - .5 * Mc(10 * t);
      return { a: [[.06, .57, 1.65, -.12, .68], [.08, .63 + .19 * pull, 1.8, .12, 1.82 - .35 * pull]],
        hd: [.48, .19, .09], to: [.08, .12, 0] };
    }],
    breathe: [3.5, u => {
      const lift = Ms(PI * u) ** 2;
      return { a: both([.15 * lift, -.16 * lift, .1]), to: [-.12 * lift, 0, 0], hd: [-.23 * lift, 0, 0] };
    }],
    watch: [2.6, (u, t) => ({ a: [[.25, .65, 1.9, .3, 1.3, .1], null], hd: [.45, .3, 0], to: [.06, .08, 0] })],
    scratch: [2.3, (u, t) => ({ a: [null, [1.7, .45, 2.4, 1.6, 1.1 + Ms(t * 17) * .25]], hd: [.12, 0, -.14] })],
    stretch: [2.8, (u, t) => ({ a: both([2.75, .15, .12]), to: [-.12, 0, 0], hd: [-.32, 0, 0] })],
    look: [3.2, (u, t, s) => ({ to: [0, .3 * s, 0], hd: [-.04, .65 * s * sm(u * 3), 0] })],
    neck: [2.6, u => ({ hd: [.06, 0, Ms(u * PI * 2) * .34] })],
    rub: [2.2, (u, t) => ({ a: [[.05, .35 + Ms(t * 15) * .05, 1.9, .1, 1.2], [.05, .35 - Ms(t * 15) * .05, 1.9, .1, 1.2]], hd: [.22, 0, 0] })],
    hips: [2.8, () => ({ a: both([.58, -.15, 1.6, -.4, 1, 1.4]), to: [-.04, 0, .04] })],
    bounce: [1.9, (u, t) => { const b = .5 - .5 * Mc(t * 9); return { F: [.09 * b, .09 * b], K: [.2 * b, .2 * b], dy: -.04 * b, a: both([.08, .05 * b, .1]) }; }],
    shrug: [1.6, u => { const b = Ms(PI * Mn(1, u * 1.6)); return { a: both([.3 * b, .2 * b, .9 * b, 0, .3]), hd: [-.05 * b, 0, .08 * b] }; }],
  };
  const FIDK = Object.keys(FIDS);
  // 점프 종류: 0 힘껏(두 팔 앞위로 휘두르고 무릎 당김), 1 달리며 한 발 앞(팔은 다리와 엇갈림), 2 만세(두 팔 위로, 발뒤꿈치 엉덩이 쪽)
  function jumpP(v, ph, ld) {
    if (v === 1) {
      const F = [0, 0], K = [0, 0], a = [[.2, 0, .45], [.2, 0, .45]];
      F[ld] = 1.05; K[ld] = .55; F[1 - ld] = -.35; K[1 - ld] = 1.15; a[ld][1] = -.55; a[1 - ld][1] = 1.05; a[1 - ld][2] = .75;
      return { a, F, K, to: [.14, 0, 0], hd: [-.1, 0, 0] };
    }
    if (v === 2) return { a: both([2.35 - .25 * ph, .4, .25]), to: [-.08, 0, 0], hd: [-.3, 0, 0], F: [.18, .18], K: [1.35 - .5 * ph, 1.35 - .5 * ph] };
    const q = 1 - ph; return { a: both([.2 + .6 * q, .45 + 1.6 * ph, .35 + .2 * q]), to: [.08 * ph - .04, 0, 0], hd: [-.12, 0, 0], F: [.2 + .65 * q, .2 + .65 * q], K: [.25 + 1.05 * q, .25 + 1.05 * q] };
  }
  const startJump = (spd, v) => { mo.lead ^= 1; mo.jv = v != null ? v : spd > 2.9 ? 1 : Mrnd() < .3 && mo.jv !== 2 ? 2 : 0; };
  const startFid = (k, s) => {
    if (!k) {
      const game = globalThis.__game;
      const sun = !['night', 'sunset'].includes(game?.env?.tod) && !['rain', 'snow'].includes(game?.weather?.mode);
      const pool = FIDK.filter(x => x !== mo.fid0 && (sun || x !== 'shade'));
      k = pool[Mf(Mrnd() * pool.length)];
    }
    mo.fid = { k, t: 0, s: s || (Mrnd() < .5 ? -1 : 1) }; mo.fid0 = k; };

  // 헤엄 자세. 몸을 눕힌 뒤라 '앞으로 든 팔'(f)은 몸 기준 머리 위쪽이고, 몸통 숙임 축(Rt)은 그대로라 팔돌리기는 f 하나로 된다.
  // 키프레임 [진행, 값] 사이를 부드럽게 잇는다
  const kf = (u, K) => { for (let i = 1; i < K.length; i++) if (u <= K[i][0]) { const [u0, a] = K[i - 1], [u1, b] = K[i]; return a + (b - a) * sm((u - u0) / Mx(1e-3, u1 - u0)); } return K[K.length - 1][1]; };
  function swimP(w, wb, wc, ph, t) {
    // 입영(제자리에서 떠 있기): 팔은 옆으로 벌려 물을 누르듯 앞뒤로 젓고, 다리는 번갈아 자전거 페달
    const wt = Mx(0, w - wb - wc);
    if (wt > .01) {
      const a = Ms(t * 4.2), l = Ms(t * 3.1);
      addP(wt, { a: [[1.05, .25 + a * .35, .55, -.4, .2], [1.05, .25 - a * .35, .55, -.4, .2]], F: [.55 + l * .3, .55 - l * .3], K: [1.05 - l * .4, 1.05 + l * .4], hd: [-.12, 0, 0], to: [.04, 0, 0] });
    }
    // 평영: 0~.3 팔을 벌려 바깥으로, .3~.5 가슴 쪽으로 끌어모으고, .5~.7 앞으로 쭉 뻗으며 무릎 접기, .7~.85 발차기, 나머지는 미끄러지기
    if (wb > .01) {
      const f = kf(ph, [[0, 3], [.3, 2.65], [.5, 1.8], [.7, 3], [1, 3]]), o = kf(ph, [[0, .12], [.3, .85], [.5, .35], [.7, .12], [1, .12]]);
      const e = kf(ph, [[0, 0], [.3, .45], [.5, 1.9], [.7, 0], [1, 0]]), K = kf(ph, [[0, .05], [.45, .1], [.68, 1.85], [.84, .05], [1, .05]]), F = kf(ph, [[0, 0], [.45, .05], [.68, .75], [.84, 0], [1, 0]]);
      addP(wb, { a: both([o, f, e, -1, .9]), F: [F, F], K: [K, K], hd: [kf(ph, [[0, -.55], [.4, -.95], [.7, -.5], [1, -.55]]), 0, 0], to: [kf(ph, [[0, 0], [.45, -.22], [.7, 0], [1, 0]]), 0, 0] });
    }
    // 자유형: 두 팔이 반 바퀴 엇갈려 계속 돈다(물속에서 당기고, 등 위로 팔꿈치를 높여 되돌림). 몸은 당기는 팔 쪽으로 구르고, 두 번 저을 때 한 번 숨쉬기로 고개를 돌린다
    if (wc > .01) {
      const arm = u => { const r = u > .5 ? Ms(PI * (2 * u - 1)) : 0; return [.12 + .3 * r, PI - 2 * PI * u, .35 + 1.25 * r, -1, 0]; };
      const kk = Ms(t * 9.5), br = Ms(PI * Mx(0, Mn(1, (ph - .1) / .35))) * (Mf(t * .625) % 2 ? 0 : 1);
      addP(wc, { a: [arm(ph), arm((ph + .5) % 1)], F: [.22 * kk, -.22 * kk], K: [.25 + .2 * kk, .25 - .2 * kk], to: [0, 0, .38 * Ms(2 * PI * ph)], hd: [.1, 0, .9 * br] });
    }
  }

  function buildP(S) {
    clrP();
    const { fallW: fw, jumpW: jw, sitW: sw, t } = mo, lw = mo.landT > 0 ? Ms(PI * Mn(1, mo.landT / mo.landD)) : 0;
    if (fw > .01) {
      const sL = Ms(t * 13) * .45, sR = Ms(t * 13 + 2.1) * .45, pL = Ms(t * 9) * .55;
      // 낙하: 팔은 옆으로 번쩍 들고 허우적, 다리는 자전거 페달처럼 번갈아
      addP(fw, { a: [[1.25 + sL, .25 * Ms(t * 7), .5 + sR], [1.25 + sR, .25 * Ms(t * 7 + 1.3), .5 + sL]], F: [.35 - pL, .35 + pL], K: [.7 - pL * .6, .7 + pL * .6], to: [-.18, 0, 0], hd: [-.25, Ms(t * 5) * .2, 0] });
    }
    if (jw > .01) addP(jw * (1 - fw), jumpP(mo.jv, Mn(1, Mx(0, mo.vy / 7)), mo.lead));
    // 앉기: 허벅지 앞으로 90도, 정강이 아래로, 손은 무릎 쪽(벤치,의자, city-interact가 매 프레임 sit()을 부름)
    if (sw > .01) addP(sw, { F: [1.5, 1.5], K: [1.5, 1.5], a: both([.1, .45, .7]), dy: -.45 });
    // 착지: 무릎 굽혀 웅크리고 몸통 앞으로, 팔은 앞으로 내밀어 균형
    if (lw > .01) addP(lw * mo.landS, { a: both([.3, .55, .55]), F: [.7, .7], K: [1.25, 1.25], to: [.32, 0, 0], hd: [-.2, 0, 0], dy: -.2 });
    if (mo.swW > .01) swimP(mo.swW, mo.swB, mo.swC, mo.swPh, t);
    // 걷기,달리기: 빠를수록 앞으로 기울고, 돌 때는 도는 쪽으로 몸을 눕히고 고개를 먼저 돌린다
    const tr = mo.turn * (1 - fw);
    addP(1, { to: [.03 * mo.moveW + .09 * mo.runW, .12 * tr, -.16 * tr * (.4 + mo.runW)], hd: [-.02 * mo.runW, .3 * tr, 0] });
    // 가만히: 숨쉬기, 몸무게 옮기기, 가끔 두리번, 잔동작
    const iw = mo.idleW;
    if (iw > .01) {
      addP(iw, { to: [Ms(t * 1.7) * .018, Ms(t * .31) * .035, Ms(t * .43) * .03], hd: [mo.lookC[1], mo.lookC[0], Ms(t * .37) * .02], a: both([.03 + Ms(t * 1.7) * .02, 0, .08]) });
      const fd = mo.fid && FIDS[mo.fid.k];
      if (fd) { const u = mo.fid.t / fd[0]; addP(iw * sm(mo.fid.t / .45) * sm((fd[0] - mo.fid.t) / .5), fd[1](u, mo.fid.t, mo.fid.s, S)); }
    }
    let n = P.dy * P.dy; for (const a of P.a) for (const v of a) n += v * v; for (const v of [...P.to, ...P.hd, ...P.F, ...P.K]) n += v * v;
    return n > 1e-6;
  }

  // Turn the hand toward a world-space target without assuming the wrist bind axes.
  const aimHand = (wrist, tip, target, weight) => {
    if (!tip) return;
    wrist.getWorldPosition(_p1);
    _d.subVectors(tip.getWorldPosition(_p2), _p1).normalize();
    target.sub(_p1).normalize();
    _ax.crossVectors(_d, target);
    if (_ax.lengthSq() > 1e-6) rotW(wrist, _ax.normalize(), _d.angleTo(target) * weight);
  };

  function overlay(ins, citizen) {
    const [aL, aR, fL, fR, uL, uR, lL, lR, to, hd, ftL, ftR, wL, wR] = ins.pb;
    for (const f of [ftL, ftR]) if (f) f.matrixAutoUpdate = true;
    // 헤엄: 발을 축으로 몸 전체를 앞으로 눕히고(평영 66도, 자유형 80도), 몸 가운데가 제자리에 오게 뒤로 민다
    if (!citizen) { ins.w.rotation.x = mo.pit; ins.w.position.z = -.9 * Ms(mo.pit); }
    ins.m.updateMatrixWorld(true);
    ins.w.getWorldDirection(_Fw); _Fw.y = 0; _Fw.normalize(); _Rt.crossVectors(_Up, _Fw).normalize();
    // 팔이 몸 어느 쪽에 붙었는지(+1 오른쪽 축, -1 반대): 좌우 대칭은 이 부호로만 만든다
    const S = [aL, aR].map((u, i) => u && to ? Math.sign(u.getWorldPosition(_p1).sub(to.getWorldPosition(_p2)).dot(_Rt)) || (i ? -1 : 1) : (i ? -1 : 1));
    ins.S = S;
    const on = buildP(S);
    if (citizen) {
      // 거리 인물의 루트는 길 위의 월드 좌표다. 군중 셰이더와 같은 자세와 시선을 뼈에만 더한다.
      const q = citizen.pq || 0, lean = q < .5 ? -q * .14 : (q - .5) * .44;
      P.to[0] += lean;
      P.hd[0] += lean * .25;
      if (Ma(citizen.hdY || 0) > .01) P.hd[1] = citizen.hdY;
    } else ins.w.position.y = ins.wy + P.dy;
    if (ins.phone) ins.phone.visible = false;
    if (!on && !ins.ankles && !citizen) return;
    // 발 뼈는 Root에 붙은 IK식이라 무릎을 굽혀도 안 따라온다: 덧입히기 전 정강이 기준 상대 행렬을 재 두었다가 다시 붙인다
    const feet = ins.feet ||= [[lL, ftL, ins.ankles?.[0]], [lR, ftR, ins.ankles?.[1]]].filter(([l, f]) => l && f);
    ins.w.updateMatrixWorld(true);
    feet.forEach(([l, f, socket], i) => {
      _r[i].copy(l.matrixWorld).invert().multiply(f.matrixWorld);
      if (socket) _r[i].setPosition(socket);
    });
    if (to) { rotW(to, _Rt, P.to[0]); rotW(to, _Up, P.to[1]); rotW(to, _Fw, P.to[2]); to.updateMatrixWorld(true); }
    if (hd) { rotW(hd, _Rt, P.hd[0]); rotW(hd, _Up, P.hd[1]); rotW(hd, _Fw, P.hd[2]); }
    [[aL, fL, wL], [aR, fR, wR]].forEach(([u, l, wr], i) => {
      if (!u) return; const [o, f, e, tu, ti, tb] = P.a[i], s = S[i];
      u.parent.updateMatrixWorld(true);
      rotW(u, _Fw, s * o); rotW(u, _Rt, -f);
      if (!l || Ma(e) < 1e-3) return;
      // 팔꿈치: 아래팔이 목표 방향(앞 + 위 tu + 안쪽 ti - 뒤 tb) 쪽으로 접히게 축을 그때그때 구하고, 목표를 지나쳐 꺾이지 않게 e는 최대치로만 쓴다
      u.updateMatrixWorld(true); l.getWorldPosition(_p1); (wr || l.children[0])?.getWorldPosition(_p2);
      _d.subVectors(_p2, _p1).normalize();
      _tg.copy(_Fw).multiplyScalar(1 - tb).addScaledVector(_Up, tu).addScaledVector(_Rt, -s * ti).normalize();
      _ax.crossVectors(_d, _tg); if (_ax.lengthSq() < 1e-4) _ax.crossVectors(_d, _Up);
      if (_ax.lengthSq() > 1e-6) rotW(l, _ax.normalize(), Mn(e, _d.angleTo(_tg)));
    });
    if (mo.fid?.k === 'phone' && wL && mo.idleW > .05) {
      const t = mo.fid.t, lift = sm(t * 4) * sm((FIDS.phone[0] - t) * 4) * mo.idleW;
      if (lift > .01) {
        const phone = ins.phone ||= makePhone(THREE, ins.w);
        phone.visible = true;
        ins.w.worldToLocal(wL.getWorldPosition(phone.position));
        phone.position.x -= .045 * S[0];
        phone.position.y += .075;
        phone.position.z += .037;
        phone.scale.setScalar(lift);
        const stroke = swipe(t);
        phone.rotation.set(.58 - stroke * .06, -.08, -.03);
        const grip = sm((lift - .7) / .3);
        aimHand(wL, wL.getObjectByName('Index3L'), phone.localToWorld(_tg.set(-.035, .05, .024)), grip);
        aimHand(wR, wR?.getObjectByName('Index3R'), phone.localToWorld(_tg.set(.007, -.032 + stroke * .05, -.026)), grip);
        // Curl the supporting hand around the back, leaving the other index free.
        if (!ins.grip) {
          ins.grip = [];
          for (const side of ['L', 'R']) for (const name of ['Index', 'Middle', 'Ring', 'Pinky']) {
            if (side === 'R' && name === 'Index') continue;
            const joint = (side === 'L' ? wL : wR)?.getObjectByName(name + '2' + side);
            if (joint?.children[0]) ins.grip.push([joint, joint.quaternion.clone(), side === 'L']);
          }
        }
        for (const [joint, saved, holding] of ins.grip) {
          saved.copy(joint.quaternion);
          aimHand(joint, joint.children[0], phone.localToWorld(_tg.set(holding ? -.02 : -.1, -.05, holding ? .01 : -.05)), grip * .55);
        }
        const scroll = sm((t - 1.56) / .32) + sm((t - 3.06) / .32);
        if (phone.userData.scroll !== scroll) {
          const pos = phone.geometry.attributes.position;
          for (let i = 0; i < 7; i++) for (let j = 0; j < 6; j++) {
            const y = -.098 + (i + scroll) * .023 + (j === 1 || j >= 4 ? .012 : 0);
            pos.setY(phone.userData.rows + i * 6 + j, Mn(.064, Mx(-.06, y)));
          }
          pos.needsUpdate = true;
          phone.userData.scroll = scroll;
        }
      }
    }
    if (mo.fid?.k === 'sleeve' && wL && wR) {
      const t = mo.fid.t, weight = sm(t / .45) * sm((FIDS.sleeve[0] - t) / .5) * mo.idleW;
      aimHand(wR, wR.getObjectByName('Index3R'), wL.getWorldPosition(_tg).addScaledVector(_Up, .078), weight);
    }
    // 다리는 체형마다 로컬 축이 달라 몸 기준 좌우축(월드)으로 돌린다: 허벅지는 앞으로, 정강이는 뒤로 접기
    [[uL, lL], [uR, lR]].forEach(([u, l], i) => { if (!u || !l || (!P.F[i] && !P.K[i])) return; rotW(u, _Rt, -P.F[i]); u.updateMatrixWorld(true); rotW(l, _Rt, P.K[i]); });
    // 오른발 뼈는 거울 행렬이라 decompose하면 뒤집힌다: 행렬을 그대로 넣는다
    feet.forEach(([l, f], i) => { l.updateWorldMatrix(true, false); f.matrix.copy(_m.copy(f.parent.matrixWorld).invert().multiply(l.matrixWorld).multiply(_r[i])); f.matrixAutoUpdate = false; f.matrixWorldNeedsUpdate = true; });
  }

  // 모션 크리틱: 지금 자세를 몸 기준 좌표로 재서 손이 몸통,머리에 파고들었는지, 대칭이어야 할 자세가 한쪽으로 쏠렸는지 본다
  function critique(act) {
    if (!act) return null;
    const [aL, aR, , , , , , , to, hd, , , wL, wR] = act.pb, out = [];
    act.m.updateMatrixWorld(true);
    const o = to.getWorldPosition(V3()), loc = b => { const v = b.getWorldPosition(V3()).sub(o); return [v.dot(_Rt), v.y, v.dot(_Fw)]; };
    const sc = act.w.getWorldScale(V3()).y || 1, hL = wL && loc(wL), hR = wR && loc(wR), H = hd && loc(hd), sh = aL && aR ? Ma(loc(aL)[0] - loc(aR)[0]) : .3 * sc;
    for (const [n, h] of [['L', hL], ['R', hR]]) {
      if (!h) continue;
      // 몸통: 어깨 폭 절반보다 안쪽, 엉덩이에서 가슴 위까지, 앞뒤 두께 안
      if (Ma(h[0]) < sh * .32 && h[1] > -sh * .9 && h[1] < sh * .75 && h[2] > -sh * .3 && h[2] < sh * .28) out.push({ k: 'handInBody', side: n });
      if (H && Math.hypot(h[0] - H[0], h[1] - H[1] - sh * .3, h[2] - H[2]) < sh * .32) out.push({ k: 'handInHead', side: n });
    }
    if (mo.sym && hL && hR) { const dx = Ma(hL[0] + hR[0]), dy = Ma(hL[1] - hR[1]), dz = Ma(hL[2] - hR[2]); if (Mx(dx, dy, dz) > sh * .45) out.push({ k: 'asym', d: +Mx(dx, dy, dz).toFixed(3) }); }
    return { issues: out, hands: { L: hL?.map(v => +v.toFixed(3)), R: hR?.map(v => +v.toFixed(3)) }, shoulder: +sh.toFixed(3), state: { jv: mo.jv, fid: mo.fid?.k || null, sym: mo.sym } };
  }


  // 상태 갱신: 공중, 착지, 앉기, 돌기, 가만히 선 시간과 잔동작. 반환 hold는 Idle 클립을 깔아야 하는지
  function step(dt, state, fleet, spd, busy) {
    const f = mo.force;
    // 시험용 강제 모션: 'jump' 'jump:2' 'fall' 'land' 'sit' 'hit' 'fidget:watch' 'swim:0'(입영) 'swim:1'(평영) 'swim:2'(자유형)
    const [fm, fa] = typeof f === 'string' ? f.split(':') : [];
    mo.t += dt;
    // 헤엄(public/swim이 st.swimP를 채운다): k 0 입영, 1 평영, 2 자유형, ph 젓기 진행 0~1
    const sw = fm === 'swim' ? { on: true, k: +fa || 0, ph: (mo.t * [.45, .714, .625][+fa || 0]) % 1 } : state.swimP, inW = !!sw?.on;
    mo.swW = ease(mo.swW, inW ? 1 : 0, dt * 4); mo.swB = ease(mo.swB, inW && sw.k === 1 ? 1 : 0, dt * 2.5); mo.swC = ease(mo.swC, inW && sw.k === 2 ? 1 : 0, dt * 2.5);
    if (sw) mo.swPh = sw.ph;
    mo.pit = mo.swW * (.08 + 1.07 * mo.swB + 1.32 * mo.swC);
    const walkAir = state.mode === 'walk' && !state.onGround && !fleet?.paraOpen && !inW;
    if (walkAir) { if (mo.air === 0) startJump(spd); mo.air += dt; mo.vy = state.vy ?? 0; }
    else if (mo.air > 0) {
      // 짧게 뛰면 살짝, 오래 떨어질수록 깊게 웅크린다
      if (mo.air > .15 && mo.vy < -2.5) { mo.landS = Mn(1.15, .4 + mo.air * .5); mo.landD = mo.landT = .22 + Mn(.2, mo.air * .12); }
      if (mo.vy < -17) mo.hitT = .7; mo.air = 0;
    }
    if (fm === 'jump' && fa != null && mo.jv !== +fa) startJump(0, +fa);
    if (fm === 'land') { mo.landS = 1; mo.landD = .32; mo.landT = .16; }
    mo.landT = Mx(0, mo.landT - (fm === 'land' ? 0 : dt)); mo.hitT = fm === 'hit' ? .3 : Mx(0, mo.hitT - dt);
    const falling = fm === 'fall' || (walkAir && mo.air > .3 && mo.vy < -3), jumping = fm === 'jump' || (walkAir && !falling && mo.vy > 0);
    mo.sitT = fm === 'sit' ? .2 : Mx(0, mo.sitT - dt); mo.sitW = ease(mo.sitW, mo.sitT > 0 ? 1 : 0, dt * 9);
    mo.fallW = ease(mo.fallW, falling ? 1 : 0, dt * 8); mo.jumpW = ease(mo.jumpW, jumping ? 1 : 0, dt * 10);
    // 돌기: 몸 방향 변화량(라디안/초)
    const yw = state.yaw ?? 0; let dy = mo.yaw == null ? 0 : yw - mo.yaw; mo.yaw = yw;
    dy = Math.atan2(Ms(dy), Mc(dy)) / Mx(dt, 1e-3);
    const grounded = state.mode === 'walk' && !walkAir && !fleet?.paraOpen && !inW && mo.swW < .5;
    mo.moving = spd > (mo.moving ? .22 : .35);
    mo.running = spd > (mo.running ? 2.5 : 2.9); // 걷기 1.4, 달리기 5 m/s 사이(Run 클립 제 속도 약 3 m/s)
    mo.moveW = ease(mo.moveW, grounded && mo.moving ? 1 : 0, dt * 5); mo.runW = ease(mo.runW, grounded && mo.running ? 1 : 0, dt * 4);
    mo.turn = ease(mo.turn, grounded ? cl1(dy * .25) * (.35 + .65 * mo.moveW) : 0, dt * 6);
    // 가만히 선 시간이 쌓이면 잔동작을 고르고, 움직이면 바로 풀어 준다
    const idle = grounded && !busy && !mo.moving && !mo.sitT && !mo.landT && !mo.hitT && !jumping && !falling;
    mo.still = idle ? mo.still + dt : 0;
    if (state.gesture !== mo.hint) {
      mo.hint = state.gesture;
      if (idle && Object.hasOwn(FIDS, mo.hint)) {
        startFid(mo.hint);
        mo.still = 1;
        mo.idleW = 1;
      }
    }
    if (fm === 'fidget' && Object.hasOwn(FIDS, fa) && (!mo.fid || mo.fid.k !== fa)) { startFid(fa, 1); mo.still = Mx(mo.still, 1); mo.idleW = 1; }
    mo.idleW = ease(mo.idleW, mo.still > .5 ? 1 : 0, dt * (idle ? 2.5 : 8));
    if (mo.idleW < .05) mo.fid = null;
    else if (mo.fid) { mo.fid.t += dt; if (mo.fid.t > FIDS[mo.fid.k][0]) mo.fid = fm === 'fidget' ? (mo.fid.t = 0, mo.fid) : null; }
    else if (!mo.hint && mo.idleW > .9 && (mo.fidN -= dt) <= 0) { startFid(); mo.fidN = 5 + Mrnd() * 8; }
    if ((mo.lookN -= dt) <= 0) { mo.lookN = 2.2 + Mrnd() * 4; mo.look = Mrnd() < .35 ? [0, 0] : [(Mrnd() - .5) * 1.1, (Mrnd() - .5) * .22]; }
    const lk = mo.fid ? 0 : 1; for (let i = 0; i < 2; i++) mo.lookC[i] = ease(mo.lookC[i], mo.look[i] * lk, dt * 2.2);
    mo.sym = mo.idleW < .1 && mo.moveW < .02 && Ma(mo.turn) < .05 && ((mo.jumpW > .9 && mo.jv !== 1) || mo.landT > 0 || mo.sitW > .9) && mo.fallW < .05;
    return { hold: inW || mo.swW > .05 || walkAir || falling || jumping || mo.landT > 0 || mo.sitT > 0, fly: !!fleet?.paraOpen };
  }
  return { mo, step, overlay, critique, fidgets: FIDK, set force(v) { mo.force = v || null; }, sit() { mo.sitT = .2; } };
}

// 걷기, 달리기 클립의 제 속도(디딘 발이 뒤로 밀리는 속도, 키 1.74/1.61 m 기준으로 잰 값, tests/avatar-motion.mjs가 다시 잰다): 남 걷기 1.34, 달리기 3.02,
// 여 걷기 .97, 달리기 2.23 m/s. 재생 속도 = 실제 속도 / 제 속도라야 발이 미끄러지지 않는다. 범위 밖은 보폭이 달라야 하므로 자른다
export const CLIP_V = { m: [1.34, 3.02], f: [.97, 2.23] };
export const clipRateOf = (body, spd, run) => Math.min(run ? 2.4 : 1.7, Math.max(run ? .8 : .55, spd / (CLIP_V[body] || CLIP_V.m)[run]));

// 한 시민의 클립 위에 플레이어와 같은 회전, 발목 고정, 호흡과 잔동작을 입힌다.
// 배율은 이동축(z) 기준이다. 짧은 보폭의 인물이 같은 거리를 가려면 발을 더 자주 디딘다.
export function stepCitizenMotion(THREE, ins, dt, spd, clip, a) {
  const motion = ins.citizenMotion ||= createMotion(THREE);
  const state = ins.citizenState ||= { mode: 'walk', onGround: true };
  state.yaw = a.yaw;
  state.gesture = a.gesture;
  const busy = a.gesture === 'none' || !!clip || a.talkT > 0 || a.chat || a.grT > 0;
  motion.step(dt, state, null, spd, busy);
  const run = a.gaitMode === 2 || (a.gaitMode == null && motion.mo.running);
  const moving = a.gaitMode == null ? motion.mo.moving : a.gaitMode > 0;
  const key = clip || (moving ? run ? 'run' : 'walk' : 'idle');
  const scale = ins.w.scale.z / ins.sc0;
  const rate = !clip && moving ? clipRateOf(ins.p.body, spd / Mx(.4, scale), +run) : 1;
  const pq = ins.pq ||= ins.pb.map(b => b?.quaternion.clone());
  for (let i = 0; i < pq.length; i++) ins.pb[i]?.quaternion.copy(pq[i]);
  restoreGrip(ins);
  switchClip(ins, key, rate);
  ins.mx.update(dt);
  for (const [bone, v] of ins.sh) bone.scale.copy(v);
  for (let i = 0; i < pq.length; i++) pq[i]?.copy(ins.pb[i].quaternion);
  motion.overlay(ins, a);
}

export function restoreGrip(ins) {
  if (ins.phone?.visible && ins.grip) for (const [joint, saved] of ins.grip) joint.quaternion.copy(saved);
}

// One small opaque mesh, built only on first use. Screen faces the owner (-Z).
function makePhone(T, parent) {
  const g = new T.BoxGeometry(.074, .15, .009).toNonIndexed();
  const p = Array.from(g.attributes.position.array), c = p.map((_, i) => [.018, .023, .035][i % 3]);
  g.dispose();
  const rect = (x, y, z, w, h, rgb) => {
    for (const i of [0, 2, 1, 1, 2, 3]) {
      p.push(x + (i & 1) * w, y + (i >> 1) * h, z);
      c.push(...rgb);
    }
  };
  rect(-.033, -.068, -.0046, .066, .136, [.04, .12, .19]);
  const rows = p.length / 3;
  for (let i = 0; i < 7; i++) rect(i % 2 ? -.028 : -.014, -.052, -.0048, .042, .012, i % 2 ? [.48, .64, .8] : [.31, .83, .61]);
  rect(-.011, -.065, -.0048, .022, .002, [.8, .8, .8]);
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  const phone = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true }));
  phone.name = 'handheld-phone';
  phone.userData.rows = rows;
  parent.add(phone);
  return phone;
}
