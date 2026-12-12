// 가게 안 사람들: 손님과 직원을 거리 시민과 같은 모델(public/npc/npc.js guests 인스턴스)로 그린다.
//   손님과 직원은 이 동네 시민 명단(npc.pool)에서 온 실제 시민이다. 직원은 가게 이름으로 정해져 다시 와도 같은 사람이고,
//   손님은 지금 시각의 일과(routines plan)가 밥, 카페, 여가인 사람을 더 자주 고른다. 말을 걸면 거리에서처럼 시민 대화 창이 열린다.
//   붐비는 정도는 업종별 시간대 곡선(city-interact.json crowd, 추정)을 따르고, 손님은 문으로 들어와 자리에 앉고, 음식을 받고, 계산하고 나간다.
//   머무는 시간은 실제(식사 30~60분)보다 짧게 줄였다(단순화: 가게 안에 몇 분 있는 동안 드나듦이 보이도록).
const { sin, cos, atan2, hypot, min, max, floor, random, PI, abs, round } = Math;
const h32 = t => { let x = 2166136261; for (let i = 0; i < t.length; i++) x = Math.imul(x ^ t.charCodeAt(i), 16777619); return x >>> 0; };
const ang = a => atan2(sin(a), cos(a));
let FM = null;

export function shopPeople({ G, N, room, O, name, kind, sk, J, hourNow, T, fmt, THREE, LAYER, low }) {
  const C = J.crowd || {}, curve = C[sk] || C[kind] || C.def || [[0, 24, 0.3]], stayR = (C.stay || {})[sk] || (C.stay || {})[kind] || [120, 300];
  const ageW = (C.age || {})[sk] || (C.age || {})[kind];
  const party = (C.party || {})[sk] || (C.party || {})[kind] || [1];
  let clock = 0;
  const me = N.life?.n?.uuid, used = new Set(me ? [me] : []), out = [], P = [];
  const pool = (N.pool?.(O.x, O.z) || N.citizens || []).filter(c => c && c.uuid);
  const ageOk = { pc: [13, 45], pub: [20, 80], bank: [19, 90], cafe: [14, 85], kara: [14, 70], gym: [16, 75], hair: [6, 90] }[sk === 'pub' ? 'pub' : kind] || [4, 95];
  const hourAt = () => hourNow();
  // 지금 시각의 일과 한 칸: [시작, 끝, 활동, 장소 ...]. 밥, 카페, 여가 칸이면 가게에 올 만하다
  const planNow = (c, h) => (c.plan || []).find(b => h >= b[0] && h < b[1]);
  const fitW = (c, h) => {
    const a = +c.age || 40; if (a < ageOk[0] || a > ageOk[1]) return 0;
    const ag = ageW ? Math.exp(-(((a - ageW[0]) / ageW[1]) ** 2) / 2) + 0.08 : 1; // 업종별 손님 나이대 (crowd.age, 추정)
    const b = planNow(c, h); if (!b) return ag;
    const s = b.join(' ');
    if (/lunch|meal|dinner|cafe|social|leisure|errand|shop/.test(s)) return 3.2 * ag;
    if (/sleep|home_rest/.test(s)) return 0.15 * ag;
    if (/work|school|commute/.test(s)) return 0.5 * ag;
    return ag;
  };
  // 시민 고르기: 명단에서 무게(일과, 나이)대로. seed가 있으면 같은 사람이 나온다(직원)
  function pickCit(wf, seed) {
    if (!pool.length) return null;
    if (seed != null) { const n = pool.length, s = h32(seed); for (let i = 0; i < n; i++) { const c = pool[(s + i * 7919) % n]; if (!used.has(c.uuid) && wf(c) > 0) { used.add(c.uuid); return c; } } return null; }
    let best = null, bw = 0;
    for (let i = 0; i < 48; i++) { const c = pool[floor(random() * pool.length)]; if (used.has(c.uuid)) continue; const w = wf(c) * (0.3 + random()); if (w > bw) { bw = w; best = c; } }
    if (best) used.add(best.uuid); return best;
  }
  const mkQ = (c, extra) => ({ id: c ? c.uuid : 'shop:' + name + ':' + P.length, age: +c?.age || 35, sex: c?.sex || (random() < 0.5 ? '여자' : '남자'), kid: (+c?.age || 35) < 13, x: 0, y: 0, z: 0, yaw: 0, mode: 'stand', p: random(), ...extra });
  function add(c, o) { const p = { c, q: mkQ(c, o.q), x: o.x, z: o.z, yaw: o.yaw || 0, y0: o.y0 || 0, mode: o.mode || 'stand', an: o.an, role: o.role, st: o.st || 'idle', t: 0, ...o.p }; P.push(p); out.push(p.q); pose(p, 0); return p; }

  // 방 지도(0.2m 칸): 벽과 가구 밖, 길 찾기(public/nav/nav.js A*)에 쓴다
  const hw = room.W / 2 - 0.3, hd = room.D / 2 - 0.3;
  const hit = (x, z, r = 0.2) => abs(x) > hw - r + 0.2 || abs(z) > hd - r + 0.2 || room.solid.some(([a, b, c, d]) => x > a - r && x < c + r && z > b - r && z < d + r);
  let grid = null, NAV = null;
  function roomGrid() {
    if (grid) return grid;
    const Cc = 0.2, Pd = 9, x0 = -room.W / 2 - Pd, z0 = -room.D / 2 - Pd, nx = Math.ceil((room.W + 2 * Pd) / Cc) + 1, nz = Math.ceil((room.D + 2 * Pd) / Cc) + 1, blk = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) blk[j * nx + i] = hit(x0 + i * Cc, z0 + j * Cc) ? 1 : 0;
    return grid = { x0, z0, C: Cc, nx, nz, blk, kind: new Uint8Array(nx * nz), hgt: new Float32Array(nx * nz), dyn: [] };
  }
  async function route(sx, sz, tx, tz) {
    try { NAV ||= import(new URL('nav/nav.js', document.baseURI).href); const m = await NAV, r = await m.plan(G, sx, sz, tx, tz, { grid: roomGrid(), goalR: 8 }); const pts = r.pts.slice(1); pts.push([tx, tz]); return pts; } catch { return [[tx, tz]]; }
  }
  function go(p, tx, tz, then) {
    const tok = p.goT = {}; p.mode = 'walk'; p.pts = null; p.k = 0; p.then = then;
    route(p.x, p.z, tx, tz).then(pts => { if (p.goT === tok) p.pts = pts; });
  }

  // 자리: 같은 탁자 자리끼리 묶는다(일행이 같은 탁자에 앉게)
  const seats = room.seats.map(([x, z, yaw], i) => ({ x, z, yaw, i, who: null, g: i }));
  const th = kind === 'cafe' ? 1.8 : 1.35, root = i => (seats[i].g === i ? i : (seats[i].g = root(seats[i].g)));
  for (const a of seats) for (const b of seats) if (a.i < b.i && hypot(a.x - b.x, a.z - b.z) < th) seats[root(b.i)].g = root(a.i);
  const groups = new Map(); for (const s of seats) { const r = root(s.i); groups.get(r)?.push(s) || groups.set(r, [s]); }
  const tableOf = s => groups.get(root(s.i));
  const door = room.door, inDoor = [door[0], door[1] - 0.3];

  // 음식: 앉은 손님 앞 탁자에 그릇(식당), 잔(카페). 인스턴스 하나
  const FOOD = kind === 'rest' ? [[0, 0.03, 0.065, 0.06, '#f4f1ea'], [0.14, 0.035, 0.08, 0.07, '#3a2a22'], [0.14, 0.072, 0.07, 0.004, sk === 'meat' ? '#a0522d' : '#c0632f'], [-0.13, 0.015, 0.04, 0.02, '#e8e2d6'], [-0.13, 0.027, 0.032, 0.004, '#5b8c3a']]
    : kind === 'cafe' ? [[0, 0.008, 0.08, 0.012, '#f3efe8'], [0, 0.055, 0.042, 0.09, '#f8f6f2'], [0, 0.1, 0.037, 0.004, '#5a3a22']] : [];
  const fm = FOOD.length ? new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 14), FM ||= new THREE.MeshStandardMaterial({ roughness: 0.5 }), seats.length * FOOD.length) : null;
  if (fm) { fm.count = 0; fm.frustumCulled = false; fm.layers.set(LAYER); room.group.add(fm); }
  // 숟가락: 식당에서 먹는 손님마다 하나, 한 입(bite)에 맞춰 그릇과 입 사이를 오간다. 매 프레임 행렬만 바꾼다
  const sm = kind === 'rest' ? new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), FM, seats.length) : null;
  if (sm) { sm.count = 0; sm.frustumCulled = false; sm.layers.set(LAYER); sm.setColorAt(0, new THREE.Color('#c9ccd0')); for (let i = 1; i < seats.length; i++) sm.setColorAt(i, new THREE.Color('#c9ccd0')); room.group.add(sm); }
  const M4 = new THREE.Matrix4(), V = new THREE.Vector3(), S3 = new THREE.Vector3(), Qn = new THREE.Quaternion(), Cl = new THREE.Color();
  let foodDirty = true;
  const Eu = new THREE.Euler();
  function drawSpoons() {
    if (!sm) return; let k = 0;
    for (const p of P) {
      if (p.st !== 'eat' || p.mode !== 'sit' || !p.seat) continue;
      const s = p.seat, fy = sin(s.yaw), fz = cos(s.yaw), sc = (+p.c?.age || 30) < 13 ? 0.82 : 1;
      const b = Math.pow(max(0, sin(clock * 1.5 + (p.ph || 0))), 2.2), l = p.q.lean || 0; // b: 손 위치 0 그릇, 1 입
      const bx = s.x + fy * 0.42, bz = s.z + fz * 0.42, by = 0.84, mx = s.x + fy * (0.16 + l * 0.55) * sc, mz = s.z + fz * (0.16 + l * 0.55) * sc, my = 1.13 * sc - l * 0.25;
      V.set(bx + (mx - bx) * b, by + (my - by) * b, bz + (mz - bz) * b);
      Qn.setFromEuler(Eu.set(-0.35 - 0.6 * b, s.yaw, 0, 'YXZ')); // 그릇에서는 눕히고, 입 쪽에서는 손잡이가 아래로
      sm.setMatrixAt(k++, M4.compose(V, Qn, S3.set(0.028, 0.006, 0.19)));
    }
    sm.count = k; sm.instanceMatrix.needsUpdate = true; Qn.identity();
  }
  function drawFood() {
    if (!fm) return; let k = 0;
    for (const s of seats) {
      const p = s.who; if (!p || p.st !== 'eat' || p.mode !== 'sit') continue;
      const fx = s.x + sin(s.yaw) * 0.42, fz = s.z + cos(s.yaw) * 0.42, cx = cos(s.yaw), cz = -sin(s.yaw), ty = kind === 'cafe' && room.seats.length > 0 ? 0.77 : 0.755;
      for (const [u, y, r, h, col] of FOOD) { V.set(fx + cx * u, ty + y, fz + cz * u); fm.setMatrixAt(k, M4.compose(V, Qn, S3.set(r, h, r))); fm.setColorAt(k, Cl.set(col)); k++; }
    }
    fm.count = k; fm.instanceMatrix.needsUpdate = true; if (fm.instanceColor) fm.instanceColor.needsUpdate = true; foodDirty = false;
  }

  // 직원과 고정 손님(약국, 은행 ATM, 편의점 둘러보기, 헬스 러닝머신 등): buildInterior의 cast
  const staffCol = parseInt(String(room.c1 || '#555555').slice(1), 16);
  room.cast.forEach((cs, i) => {
    const staff = cs.role !== 'cust', c = staff ? pickCit(c => { const a = +c.age || 40; return a >= 20 && a <= 64 ? 1 : 0; }, name + ':staff:' + i) : pickCit(c => fitW(c, hourAt()));
    const run = cs.m === 'run', sit = cs.m === 'sit' || cs.m === 'eat' || cs.m === 'type';
    add(c, { x: cs.x, z: cs.z, yaw: cs.yaw, y0: cs.y0, role: cs.role, mode: run ? 'walk' : sit ? 'sit' : 'stand', an: run ? 2 : cs.m === 'stand' && random() < 0.4 ? -1 : undefined, st: staff ? (cs.role === 'cook' ? 'cook' : 'work') : run ? 'run' : cs.path ? 'browse' : 'wait',
      q: staff ? { col: cs.role === 'cook' ? 0x34404a : staffCol } : {}, p: { base: cs.yaw, path: cs.path, ph: random() * 6.28 } });
  });
  // 식당 홀 직원: 주문 받고 음식 나르기 (배식 창구 앞에서 기다린다)
  const pass = kind === 'rest' ? [-1.4, -room.D / 2 + 2.15] : null;
  const server = pass && add(pickCit(c => { const a = +c.age || 40; return a >= 19 && a <= 66 ? 1 : 0; }, name + ':server'), { x: pass[0], z: pass[1], yaw: 0, role: 'server', st: 'work', q: { col: staffCol }, p: { base: 0 } });

  // 손님 무리: 같은 탁자의 빈자리에 1~4명
  const occ = h => { for (const [a, b, v] of curve) if (h >= a && h < b) return v; return 0; };
  const pickN = () => { let r = random(), s = 0; for (let i = 0; i < party.length; i++) if ((s += party[i]) >= r) return i + 1; return 1; };
  function freeTable(n) {
    const tbs = [...groups.values()].filter(t => t.every(s => !s.who) && t.length >= n);
    const any = tbs.length ? tbs : [...groups.values()].filter(t => t.filter(s => !s.who).length >= n && t.length > 3);
    return any.length ? any[floor(random() * any.length)] : null;
  }
  function seatParty(now) {
    const n = pickN(), tb = freeTable(n) || freeTable(1); if (!tb) return 0;
    const free = tb.filter(s => !s.who).slice(0, min(n, tb.length)), h = hourAt(), stay = stayR[0] + random() * (stayR[1] - stayR[0]);
    const grp = { left: stay * (now ? 0.25 + random() * 0.75 : 1), served: now && random() < 0.8, tb };
    free.forEach((s, i) => {
      const c = pickCit(c => fitW(c, h)); if (!c && pool.length) return;
      const p = add(c, { x: now ? s.x : inDoor[0], z: now ? s.z : inDoor[1], yaw: now ? s.yaw : PI, role: 'cust', mode: now ? 'sit' : 'stand', st: now ? (grp.served || !FOOD.length ? 'eat' : 'wait') : 'in', p: { seat: s, grp, delay: now ? 0 : i * 1.1 } });
      s.who = p;
    });
    foodDirty = true; return free.length;
  }
  const seated = () => P.filter(p => p.seat).length;
  let target = 0, arrT = 2 + random() * 4, tgtT = 0;
  const reTarget = () => { target = min(low ? 8 : 40, round(seats.length * occ(hourAt()) * (0.75 + random() * 0.5))); }; // 폰은 앉은 손님 8명까지 (시민 한 명이 삼각형 수천 개)
  reTarget();
  for (let guard = 0; seated() < target && guard < 20; guard++) if (!seatParty(true)) break;

  // 걷기와 자세
  function pose(p, dt) {
    const q = p.q; q.x = O.x + p.x; q.z = O.z + p.z; q.y = O.y + (p.y0 || 0); q.yaw = p.yaw;
    const walking = p.mode === 'walk' && (p.pts || p.st === 'run');
    q.mode = p.mode === 'sit' ? 'sit' : walking ? 'walk' : 'stand';
    q.an = p.an; q.lean = 0;
    if (walking && dt) q.p = ((q.p || 0) + dt * (p.st === 'run' ? 1.6 : 0.8)) % 1;
    if (p.mode === 'sit' && p.seat) {
      // 먹기: 몇 초마다 그릇 쪽으로 몸을 숙였다 편다(한 입). 카페는 잔을 들 때처럼 얕게. 일행이 있으면 서로 쪽으로 고개, 몸을 조금 돌린다
      const ph = p.ph ?? (p.ph = random() * 6.28), bite = p.st === 'eat' ? Math.pow(max(0, sin(clock * (kind === 'cafe' ? 0.7 : 1.5) + ph)), 6) : 0;
      q.lean = bite * (kind === 'cafe' ? 0.07 : kind === 'rest' ? 0.16 : 0.05);
      const n = p.grp ? p.grp.n || (p.grp.n = P.filter(o => o.grp === p.grp).length) : 1;
      q.yaw = p.yaw + (n > 1 ? 0.28 : 0.08) * sin(clock * 0.31 + ph * 3) * (1 - bite);
    }
    // 서서 주문 받기(수첩), 계산하기(카드, 폰): 폰 보는 동작을 쓴다
    if (p.mode === 'stand' && p.wait > 0 && (p.st === 'take' || p.st === 'pay')) q.an = -1;
  }
  function step(p, dt) {
    if (!p.pts) return false;
    const last = p.k >= p.pts.length - 1, Tg = p.pts[min(p.k, p.pts.length - 1)], dx = Tg[0] - p.x, dz = Tg[1] - p.z, d = hypot(dx, dz);
    if (d < 0.08) { if (!last) { p.k++; return false; } p.pts = null; p.mode = 'stand'; const f = p.then; p.then = null; f?.(); return true; }
    const sp = (p.role === 'server' ? 1.1 : 0.85) * dt, m = min(sp, d); p.x += dx / d * m; p.z += dz / d * m;
    p.yaw += ang(atan2(dx, dz) - p.yaw) * min(1, dt * 8); return false;
  }
  function leave(p) {
    const s = p.seat; p.st = 'out'; p.mode = 'stand'; if (s) { s.who = null; p.seat = null; foodDirty = true; }
    const pay = p.payer && room.counter.length ? [room.counter[0], room.counter[1]] : null;
    const toDoor = () => go(p, inDoor[0], inDoor[1], () => { p.gone = true; });
    if (pay) { p.st = 'pay'; go(p, pay[0], pay[1], () => { p.st = 'pay'; p.wait = 3 + random() * 3; p.after = () => { p.st = 'out'; toDoor(); }; }); }
    else toDoor();
  }
  // 플레이어 주문: 직원이 자리로 와서 받고(take), 조리(cook) 뒤 가져온다(bring). 직원이 없는 가게면 false (부른 쪽이 잠시 뒤 처리)
  let porder = null;
  function orderFor(x, z, cb) {
    if (!server) return false;
    let best = seats[0], bd = 1e9; for (const s of seats) { const d = hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
    const tb = tableOf(best), cx = tb.reduce((a, s) => a + s.x, 0) / tb.length, cz = tb.reduce((a, s) => a + s.z, 0) / tb.length;
    if (porder) { const prev = porder.cb; porder.cb = () => { prev(); cb(); }; return true; } // 더 시키면 같이 가져온다
    porder = { cx, cz, stage: 'take', cb }; return true;
  }
  function goTable(p, cx, cz, after) { const sx = cx + (cx >= 0 ? -1 : 1) * 0.98; go(p, sx, cz, () => { p.yaw = atan2(cx - sx, 0); p.wait = 2.5 + random() * 1.5; p.after = after; }); }
  // 홀 직원 일: 플레이어 주문 먼저, 주문을 기다리는 탁자 -> 주문 받기, 준비된 탁자 -> 음식 나르기, 없으면 창구 앞
  function serverJob() {
    const p = server; if (!p || p.mode === 'walk' || p.wait > 0) return;
    if (porder && porder.stage === 'take') { porder.stage = 'taking'; p.st = 'take'; const o = porder; goTable(p, o.cx, o.cz, () => { o.stage = 'cook'; o.t = 14 + random() * 10; }); return; }
    if (porder && porder.stage === 'ready') { porder.stage = 'bringing'; p.st = 'bring'; const o = porder; goTable(p, o.cx, o.cz, () => { porder = null; o.cb(); }); return; }
    const wait = P.filter(q => q.st === 'wait' && q.mode === 'sit' && q.seat && !q.grp.taking);
    const ready = P.filter(q => q.st === 'wait' && q.grp.ready && !q.grp.bring);
    const g = ready[0]?.grp || wait[0]?.grp;
    if (!g) { if (hypot(p.x - pass[0], p.z - pass[1]) > 0.3) { p.st = 'work'; go(p, pass[0], pass[1], () => { p.yaw = PI; p.wait = 2; }); } return; }
    const tb = g.tb, cx = tb.reduce((a, s) => a + s.x, 0) / tb.length, cz = tb.reduce((a, s) => a + s.z, 0) / tb.length, sx = cx + (cx >= 0 ? -1 : 1) * 0.98;
    const bring = !!g.ready; if (bring) g.bring = 1; else g.taking = 1;
    p.st = bring ? 'bring' : 'take';
    go(p, sx, cz, () => { p.yaw = atan2(cx - sx, 0); p.wait = 2.5 + random() * 2;
      p.after = () => { if (bring) { for (const q of P) if (q.grp === g) q.st = 'eat'; foodDirty = true; g.left = max(g.left, stayR[0] * 0.6); } else g.orderT = 18 + random() * 15; }; });
  }


  function update(dt, lx, lz) {
    clock += dt;
    if (porder?.stage === 'cook' && (porder.t -= dt) <= 0) porder.stage = 'ready';
    if ((tgtT -= dt) <= 0) { tgtT = 20; reTarget(); }
    if ((arrT -= dt) <= 0) { arrT = 5 + random() * 9; if (seated() < target) seatParty(false); }
    const groupsSeen = new Set();
    for (const p of P) {
      if (p.delay > 0) { p.delay -= dt; if (p.delay > 0) { p.q.y = -1e4; continue; } }
      if (p.st === 'in' && !p.goT) go(p, p.seat.x + sin(p.seat.yaw) * -0.05, p.seat.z, () => { p.x = p.seat.x; p.z = p.seat.z; p.yaw = p.seat.yaw; p.mode = 'sit'; p.st = FOOD.length && kind === 'rest' && server ? 'wait' : FOOD.length ? 'wait' : 'eat'; foodDirty = true; });
      if (p.mode === 'walk') step(p, dt);
      else if (p.wait > 0) { if ((p.wait -= dt) <= 0) { const f = p.after; p.after = null; f?.(); } }
      // 고정 역할 움직임
      if (p.path && p.mode !== 'walk') { // 편의점 진열대 사이를 오가며 가끔 멈춰 본다
        const [ax, az, bx, bz] = p.path, L = hypot(bx - ax, bz - az), cyc = (clock * 0.45 + p.ph * 3) % (2 * L + 6), s = cyc < L ? cyc : cyc < L + 3 ? L : cyc < 2 * L + 3 ? 2 * L + 3 - cyc : 0, mv = cyc < L || (cyc > L + 3 && cyc < 2 * L + 3);
        p.x = ax + (bx - ax) * s / L; p.z = az + (bz - az) * s / L; if (mv) { p.yaw = atan2((bx - ax) * (cyc < L ? 1 : -1), (bz - az) * (cyc < L ? 1 : -1)); p.q.p = ((p.q.p || 0) + dt * 0.36) % 1; }
        p.q.mode = mv ? 'walk' : 'stand'; pose(p, 0); p.q.mode = mv ? 'walk' : 'stand'; continue;
      }
      if ((p.st === 'work' || p.st === 'cook') && p.mode !== 'walk' && p.role !== 'server') { // 직원은 가까이 온 손님(플레이어) 쪽으로 몸을 돌린다. 요리사는 화구를 오간다
        if (p.st === 'cook') { if ((p.t -= dt) <= 0) { p.t = 6 + random() * 8; p.tx = -3.3 + floor(random() * 3) * 0.9; } p.x += max(-dt * 0.6, min(dt * 0.6, (p.tx ?? p.x) - p.x)); p.q.mode = abs((p.tx ?? p.x) - p.x) > 0.02 ? 'walk' : 'stand'; if (p.q.mode === 'walk') p.q.p = ((p.q.p || 0) + dt * 0.7) % 1; pose(p, 0); p.q.mode = abs((p.tx ?? p.x) - p.x) > 0.02 ? 'walk' : 'stand'; continue; }
        const want = hypot(lx - p.x, lz - p.z) < 5 ? atan2(lx - p.x, lz - p.z) : p.base + sin(clock * 0.3 + p.ph) * 0.4;
        const d = max(-1.2, min(1.2, ang(want - p.base))); p.yaw += ang(p.base + d - p.yaw) * min(1, dt * 3);
      }
      if (p.talkT > 0 && p.mode === 'stand') { p.talkT -= dt; p.yaw += ang(atan2(lx - p.x, lz - p.z) - p.yaw) * min(1, dt * 5); }
      // 앉은 손님: 음식 기다리기, 먹기, 무리가 함께 일어나기
      if (p.seat && p.mode === 'sit' && p.grp && !groupsSeen.has(p.grp)) {
        const g = p.grp; groupsSeen.add(g);
        if (g.orderT > 0 && (g.orderT -= dt) <= 0) g.ready = 1;
        if (!server && p.st === 'wait' && (g.w = (g.w || 0) + dt) > 20) { for (const q of P) if (q.grp === g) q.st = 'eat'; foodDirty = true; }
        if (P.some(q => q.grp === g && q.st === 'eat') && (g.left -= dt) <= 0) { let first = true; for (const q of P) if (q.grp === g && q.seat) { q.payer = first; first = false; leave(q); } }
      }
      pose(p, dt);
    }
    serverJob();
    for (let i = P.length - 1; i >= 0; i--) if (P[i].gone) { const p = P[i]; P.splice(i, 1); out.splice(out.indexOf(p.q), 1); if (p.c) used.delete(p.c.uuid); }
    if (foodDirty) drawFood();
    drawSpoons();
  }

  // E 후보: 가까운 사람에게 말 걸기 (시민 대화 창, 직원도 실제 시민)
  function near(lx, lz, list) {
    let best = null, bd = 1.25;
    for (const p of P) { if (!p.c || p.delay > 0) continue; const d = hypot(lx - p.x, lz - p.z); if (d < bd) { bd = d; best = p; } }
    if (!best) return;
    const p = best;
    list.push({ kind: 'talk', d: bd, r: 1.25, icon: '💬', label: fmt(T.talkTo, { n: p.c.displayName || p.c.name || '' }), run: () => { p.talkT = 6; N.openDrawer?.(p.c.uuid); } });
  }
  // 이름표: 가장 가까운 사람(3m 안) 머리 위에 이름, 나이, 지금 하는 일
  const tag = document.createElement('div'); tag.className = 'ci-tag'; document.body.appendChild(tag);
  const V2 = new THREE.Vector3();
  function label(cam, lx, lz) {
    let best = null, bd = 3.2;
    for (const p of P) { if (!p.c || p.delay > 0) continue; const d = hypot(lx - p.x, lz - p.z); if (d < bd) { bd = d; best = p; } }
    if (!best || !cam || N.open) { tag.style.display = 'none'; return; }
    const p = best, k = { eat: { cafe: 'drink', pc: 'game', book: 'read', rest: 'eat' }[kind] || 'wait', wait: kind === 'rest' ? 'waitFood' : 'wait', work: 'work', cook: 'cook', take: 'take', bring: 'bring', pay: 'pay', out: 'out', in: 'in', browse: 'browse', run: 'run' }[p.st] || 'wait';
    V2.set(p.q.x, p.q.y + (p.mode === 'sit' ? 1.45 : 1.95) * (p.q.kid ? 0.78 : 1), p.q.z).project(cam);
    if (abs(V2.z) > 1 || abs(V2.x) > 0.95 || abs(V2.y) > 0.95) { tag.style.display = 'none'; return; }
    const tr = s => globalThis.__i18n?.tr?.(s) ?? s;
    tag.textContent = fmt(tr(T.tagF), { n: p.c.displayName || '', a: +p.c.age || '', s: tr((T.tagS || {})[k] || '') });
    tag.style.display = 'block'; tag.style.left = ((V2.x * 0.5 + 0.5) * innerWidth | 0) + 'px'; tag.style.top = ((-V2.y * 0.5 + 0.5) * innerHeight | 0) + 'px';
  }

  N.guests = out; N.guestOnly = true;
  return {
    update, near, label, orderFor,
    thank() { const c = P.find(p => p.role === 'staff' && p.c); if (c) { c.talkT = 3; } }, // 계산대 직원이 플레이어 쪽을 본다
    taken: (x, z) => seats.some(s => s.who && hypot(s.x - x, s.z - z) < 0.2) || P.some(p => p.mode !== 'sit' && hypot(p.x - x, p.z - z) < 0.35),
    info: () => ({ o: [O.x, O.y, O.z], n: P.length, seated: seated(), target, seats: seats.length, staff: P.filter(p => p.role !== 'cust').map(p => p.c?.displayName), list: P.map(p => [p.c?.displayName, p.c?.age, p.role, p.st, p.mode, +p.x.toFixed(2), +p.z.toFixed(2)]) }),
    dispose() { if (N.guests === out) N.guests = []; N.guestOnly = false; tag.remove(); if (fm) { room.group.remove(fm); fm.geometry.dispose(); } if (sm) { room.group.remove(sm); sm.geometry.dispose(); } /* 재질은 다음 가게에서 다시 쓴다 (셰이더 다시 컴파일 안 함) */ },
  };
}
