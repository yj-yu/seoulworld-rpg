// 차량 충돌, 오픈월드식 차량 탈취, 1인칭 시점, 차 지붕 타기, 뛰어내리기, 차 라디오
// Vite 번들 밖 모듈(public/interact와 같은 방식): 시작 버튼 뒤 한 번 받으므로 400KB JS 예산에 들어가지 않습니다.
// 탈취 동작 단계(접근, 문 열기, 손 뻗기, 끌어내기, 타기, 문 닫기)와 끌려 나온 운전자가 넘어지는 흐름은
// yj-yu/kaist-rpg vehicles.js beginEntry/animateEntry, combat.js ejectDriver (@de93cb56) 를 옮겨
// 이 게임의 교통 인스턴스 차량(src/traffic agents)과 플레이어 차(src/fleet)에 맞게 다시 썼습니다.
export function createCarjack(g) {
  const { THREE, st, keys, camera, velVec, toast } = g, P = st.pos, C = st.car, D = document;
  const { sin, cos, atan2, hypot, abs, min, max, random, PI, exp } = Math;
  const G = () => window.__game || {}, tr = () => G().traffic, fl = () => G().fleet;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, f) => a + (b - a) * f, ease = f => f * f * (3 - 2 * f);
  const wrap = a => atan2(sin(a), cos(a)), face = (a, b, f) => a + wrap(b - a) * f;
  const LS = 'seoulworld-rpg.carjack.v1';
  let save = {}; try { save = JSON.parse(localStorage.getItem(LS) || '{}'); } catch {}
  const store = () => { try { localStorage.setItem(LS, JSON.stringify(save)); } catch {} };
  const pick = a => a[(random() * a.length) | 0];
  const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

  // ---- 문구 ----
  const T = {
    take: '빼앗기', takeCop: '순찰차 빼앗기', jacked: '🚗 차량 탈취! ({n}대째)', bail: '🤸 달리는 차에서 뛰어내렸습니다',
    fpOn: '👁 1인칭 시점 (C 키로 되돌리기)', fpOff: '🎥 3인칭 시점', hit: '😵 차에 치였습니다!', cash: '💰 글러브박스에서 {w}원을 찾았습니다',
    radioOff: '📻 라디오 끔', theft: '차량 탈취', copTheft: '순찰차 탈취', witness: '목격자 신고', punch: '👊 퍽! 운전자가 반격했습니다', bang: '✊ 쾅쾅! 운전자가 창문을 두드립니다',
    helpT: '차량 탈취, 시점',
    help: [['가까운 차 빼앗기, 내리기 (달리는 중이면 뛰어내리기)', 'F'], ['1인칭, 3인칭 시점 바꾸기 (걷기, 운전)', 'C'], ['운전 중 라디오 채널 바꾸기', 'R'], ['운전 중 높이 뛰어 0.7초 넘게 날면 스턴트 보너스', ''], ['운전 중 도색 (3,000원, 경찰 없으면 수배 해제)', 'P'], ['택시를 몰면 손님이 노란 기둥에서 기다림', ''], ['차고(V)에서 구급차, 소방차를 고르면 119 출동 임무', ''], ['운전 중 네온 언더글로우 (2,000원, 색 바꾸기)', 'Shift+P'], ['차 지붕에 뛰어올라 타고 가기', 'Space']],
  };
  const FLEE = ['으악! 내 차!', '경찰 불러요!!', '할부도 안 끝났는데!', '보험 처리 되나...', '거기 서!', '오늘 세차했단 말이야!', '블랙박스 다 찍혔어!'];
  const ANGRY = ['너 거기 안 서?!', '내 차 내놔!', '내려! 당장 내려!', '번호판 외웠어!'];
  const COP = ['공무집행 방해야!', '정지! 순찰차 돌려놔!', '본부, 순찰차 탈취 발생!'];
  const ITEMS = ['🧾 주차 위반 딱지 세 장이 나왔습니다', '🍬 글러브박스에 사탕 한 봉지', '🗺️ 2009년판 서울 지도가 있습니다', '🕶️ 선글라스를 찾았습니다', '📼 트로트 메들리 카세트테이프'];
  const fmt = (s, o) => s.replace(/\{(\w)\}/g, (_, k) => o[k] ?? '');

  // ---- 화면 요소: 탈취 안내 버튼(모바일은 눌러서 실행), 말풍선 ----
  const css = 'position:fixed;z-index:45;font:600 14px/1.3 system-ui,sans-serif;color:#fff;';
  const prompt = Object.assign(D.createElement('button'), { type: 'button', id: 'cj-prompt' }); // 창이 열리면 숨김 (ui.css body.ui-modal)
  prompt.style.cssText = css + 'left:50%;bottom:168px;transform:translateX(-50%);display:none;padding:8px 14px;border-radius:18px;border:1px solid #ffd23f;background:rgba(20,22,28,.82);cursor:pointer';
  prompt.onclick = () => { f(); prompt.blur(); };
  const bubble = D.createElement('div');
  bubble.style.cssText = css + 'display:none;pointer-events:none;padding:5px 10px;border-radius:12px;background:#fff;color:#111;transform:translate(-50%,-100%);white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.35)';
  D.body.append(prompt, bubble);

  // ---- 차 크기 ----
  // 사양에 길이,폭,높이가 빠진 차(기본 차, 로딩 전 대체 객체)도 승용차 크기로 채운다. 빠지면 위치가 NaN이 되어 화면이 검게 된다.
  const curSpec = () => { const s0 = fl()?.currentSpec; return s0 ? { ...s0, length: +s0.length || 4.6, width: +s0.width || 1.85, height: +s0.height || 1.5, kind: s0.kind || 'car' } : null; };
  const specOf = id => fl()?.specs?.[id];
  const agDims = ag => { const s = specOf(ag.model); return [(+ag.len || 4.6) * 0.5, (+ag.wid || 1.85) * 0.5, ag.isBus ? 3.1 : +s?.height || 1.5]; };
  const agents = () => tr()?.agents || [];

  // ---- 1. 차는 통과할 수 없음 + 지붕 위에 서서 타고 가기 + 빠른 차에 치이면 날아감 ----
  let lastDt = 1 / 60, fling = null, roofCar = null;
  function solidBox(cx, cy, cz, yaw, hl, hw, h, spd, who) {
    const fx = sin(yaw), fz = cos(yaw), dx = P.x - cx, dz = P.z - cz;
    if (abs(dx) > hl + hw + 1 || abs(dz) > hl + hw + 1) return;
    const a = dx * fx + dz * fz, s = dx * -fz + dz * fx, R = 0.36, top = cy + h;
    const pa = hl + R - abs(a), ps = hw + R - abs(s);
    if (!(pa > 0 && ps > 0) || P.y + 1.7 < cy || P.y > top + 0.3) return;
    if (abs(a) < hl + 0.05 && abs(s) < hw + 0.05 && P.y > top - 0.5) {
      // 지붕: 내려오는 중이면 지붕 위에 서고, 차가 움직인 만큼 같이 간다
      if (st.vy <= 0.01) {
        P.y = top; st.vy = 0; st.onGround = true; P.x += fx * spd * lastDt; P.z += fz * spd * lastDt;
        if (roofCar !== who && spd > 1) toast('🏄 차 지붕 서핑!');
        roofCar = who;
      }
      return;
    }
    let nx, nz, pen;
    if (pa < ps) { const sg = a >= 0 ? 1 : -1; nx = fx * sg; nz = fz * sg; pen = pa; }
    else { const sg = s >= 0 ? 1 : -1; nx = -fz * sg; nz = fx * sg; pen = ps; }
    P.x += nx * pen; P.z += nz * pen;
    if (spd > 6 && !fling && !jack) {
      fling = { vx: fx * spd * 0.55 + nx * 4, vz: fz * spd * 0.55 + nz * 4, t: 0, spin: random() < 0.5 ? -1 : 1 };
      st.vy = 5.5; st.onGround = false; toast(T.hit); shake = 0.35;
    }
  }
  function solid(person) {
    roofCar = null;
    for (const ag of agents()) {
      if (!ag.active || !ag.edge) continue;
      const m = ag.motion;
      if (abs(P.x - m[4]) > 20 || abs(P.z - m[6]) > 20) continue; // 먼 차는 크기 배열을 만들기 전에 거른다(solidBox도 hl + hw + 1 밖은 무시)
      const [hl, hw, h] = agDims(ag);
      solidBox(m[4], m[5], m[6], m[9], hl, hw, h, m[2] > 0 ? 0 : m[1], ag);
    }
    // 골목에 세워 둔 차(traffic.parked)도 통과할 수 없고 지붕에 올라설 수 있다.
    for (const q of tr()?.parked || []) { const m = q.motion; solidBox(m[4], m[5], m[6], m[9], q.len * 0.5, q.wid * 0.5, 1.5, 0, q); }
    const F = fl(), sp = curSpec();
    if (sp && st.mode === 'walk' && !(jack && jack.swapped)) {
      const air = sp.kind === 'plane' || sp.kind === 'heli';
      solidBox(C.pos.x, C.pos.y - 0.1, C.pos.z, C.yaw + PI, sp.length * (air ? 0.3 : 0.5), sp.width * (air ? 0.3 : 0.5), sp.height || 1.5, coast ? coast.v : 0, 'me'); // 사양에 길이,폭이 없는 차(기본 차 등)는 승용차 크기로: 없으면 위치가 NaN이 되어 화면이 검게 됨
    }
    pushProps(P, 0.36, P.y);
    if (fling) {
      const k = lastDt; fling.t += k;
      P.x += fling.vx * k; P.z += fling.vz * k; const d = exp(-2.2 * k); fling.vx *= d; fling.vz *= d;
      person.rotation.set(fling.spin * min(1.4, fling.t * 4), st.yaw, 0, 'YXZ');
      if (fling.t > 0.25 && st.onGround) { fling = null; person.rotation.set(0, st.yaw, 0); }
    }
    person.position.copy(P);
  }
  // ---- 1b. 길거리 물체 충돌: 가로수 줄기, 가로등, 신호등, 전신주 기둥, 버스 정류장 벽, 지하철 출입구 벽 ----
  // 옥상,보도 소품(rooftop-props)과 건물은 이미 coll.push가 막는다. 나머지 InstancedMesh는 0.4초마다 플레이어 주변 50m만
  // 인스턴스 행렬을 읽어 원기둥(c)과 선분 벽(s)으로 4m 칸 색인에 넣고, 매 프레임 플레이어와 NPC를 밀어낸다.
  const SHELTER = [[-3.68, 0.68, 3.55, 0.68, 0.1], [3.55, -0.42, 3.55, 0.68, 0.08], [-3.68, -0.6, -3.68, 0.7, 0.12], [4.65, -0.45, 4.65, -0.45, 0.15]];
  const CANOPY = [[-2, -2.9, -2, 2.9, 0.1], [2, -2.9, 2, 2.9, 0.1], [-2, 2.9, 2, 2.9, 0.1]];
  const kindOf = o => {
    if (o.userData.cjK !== undefined) return o.userData.cjK;
    let k = 0;
    const n = o.name, pn = o.parent?.name || '', g = o.geometry; g.computeBoundingBox?.(); const b = g.boundingBox;
    if (!b) k = 0;
    else if (n === 'streetlights' || n === 'streetlights-tee' || n === 'traffic-light-poles') k = 1;
    else if (n === 'bus-stops') k = 2;
    else if (pn === 'chunk-streamer' && !n && b.min.y < 0 && b.max.y < 0.9 && b.max.x < 0.36 && b.max.x - b.min.x < 0.7) k = 3; // 가로수 줄기
    else if (pn === 'seoul-metro-network' && b.max.x - b.min.x > 3.5 && b.max.z - b.min.z > 5 && b.min.y < 0) k = 4; // 출입구 캐노피
    else if (pn === 'seoul-metro-network' && b.max.y > 3.5 && b.max.x - b.min.x < 1) k = 5; // 출입구 기둥 안내판
    else if (!n && !pn && o.material?.type === 'MeshLambertMaterial' && b.max.y > 8 && b.max.z - b.min.z < 1.4 && b.min.y < 0) k = 1; // 전신주
    o.userData.cjK = k; return k;
  };
  const CELL = 4, grid = new Map(), obs = [];
  let obsT = 0, obsX = 1e9, obsZ = 1e9;
  const cellK = (x, z) => (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;
  function addOb(o) {
    obs.push(o);
    const x0 = Math.floor((min(o.ax, o.bx) - o.r) / CELL), x1 = Math.floor((max(o.ax, o.bx) + o.r) / CELL), z0 = Math.floor((min(o.az, o.bz) - o.r) / CELL), z1 = Math.floor((max(o.az, o.bz) + o.r) / CELL);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = (x + 4096) * 8192 + z + 4096; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(o); }
  }
  function rebuildObs() {
    grid.clear(); obs.length = 0; obsX = P.x; obsZ = P.z;
    const R = 55, sc = G().scene; if (!sc) return;
    sc.traverse(o => {
      if (!o.isInstancedMesh || !o.count || !o.visible && o.name !== 'bus-stops' && o.name !== 'traffic-light-poles') return;
      const k = kindOf(o); if (!k) return;
      const a = o.instanceMatrix.array, segs = k === 2 ? SHELTER : k === 4 ? CANOPY : null;
      for (let i = 0; i < o.count; i++) {
        const j = i * 16, x = a[j + 12], y = a[j + 13], z = a[j + 14];
        if (abs(x - P.x) > R || abs(z - P.z) > R || !(a[j] || a[j + 2])) continue;
        if (!segs) { addOb({ ax: x, az: z, bx: x, bz: z, r: k === 3 ? 0.32 : k === 5 ? 0.3 : 0.2, y0: y - 0.5, y1: y + (k === 3 ? 3.2 : 4) }); continue; }
        // 인스턴스 회전(크기 제거)으로 지역 좌표 벽을 월드로
        const sx = hypot(a[j], a[j + 2]) || 1, c0 = a[j] / sx, s0 = a[j + 2] / sx, sz = hypot(a[j + 8], a[j + 10]) || 1, c2 = a[j + 8] / sz, s2 = a[j + 10] / sz;
        const W = (u, v) => [x + c0 * u * sx + c2 * v * sz, z + s0 * u * sx + s2 * v * sz];
        for (const [u0, v0, u1, v1, r] of segs) { const [ax, az] = W(u0, v0), [bx, bz] = W(u1, v1); addOb({ ax, az, bx, bz, r, y0: y - 0.5, y1: y + 2.6 }); }
      }
    });
  }
  // 한 점(원 반지름 rr)을 물체 밖으로 밀어낸다. 밀었으면 [nx, nz] 반환
  const _n = [0, 0];
  function pushProps(p, rr, y) {
    const list = grid.get(cellK(p.x, p.z)); if (!list) return null;
    let hit = null;
    for (const o of list) {
      if (y < o.y0 - 1.6 || y > o.y1) continue;
      const ex = o.bx - o.ax, ez = o.bz - o.az, L2 = ex * ex + ez * ez, t = L2 ? clamp(((p.x - o.ax) * ex + (p.z - o.az) * ez) / L2, 0, 1) : 0;
      const qx = o.ax + ex * t, qz = o.az + ez * t; let dx = p.x - qx, dz = p.z - qz; const d = hypot(dx, dz), need = o.r + rr;
      if (d >= need) continue;
      if (d < 1e-4) { dx = -ez || 1; dz = ex; } const k = (need - d) / (hypot(dx, dz) || 1);
      p.x += dx * k; p.z += dz * k; _n[0] = dx; _n[1] = dz; hit = _n;
    }
    return hit;
  }
  // NPC 길 비켜 가기: 가는 방향 1.4m 앞에 물체가 있으면 옆으로 미리 돌아가고(멈추지 않음), 닿으면 밀어낸다.
  function steerNpcs(dt) {
    const npcM = G().npc; if (!npcM) return;
    for (const list of [npcM.active, npcM.crowd]) if (list) for (let i = 0; i < list.length; i++) avoid(list[i], dt);
  }
  function avoid(a, dt) {
    {
      if (!a || a.ab || a.sit || a.kdT > 0 || !(abs(a.x - P.x) < 70 && abs(a.z - P.z) < 70)) { if (a) { a._cx = a.x; a._cz = a.z; } return; }
      const vx = a.x - (a._cx ?? a.x), vz = a.z - (a._cz ?? a.z), sp = hypot(vx, vz);
      if (sp > 1e-3 && sp < 0.5) {
        const fx = vx / sp, fz = vz / sp, ay = a.y ?? P.y;
        let side = 0, best = 9;
        const look = (list2) => { if (list2) for (const o of list2) {
          if (ay < o.y0 - 1.6 || ay > o.y1) continue;
          const ex = o.bx - o.ax, ez = o.bz - o.az, L2 = ex * ex + ez * ez, px = a.x + fx * 0.9, pz = a.z + fz * 0.9;
          const t = L2 ? clamp(((px - o.ax) * ex + (pz - o.az) * ez) / L2, 0, 1) : 0, qx = o.ax + ex * t - a.x, qz = o.az + ez * t - a.z;
          const ahead = qx * fx + qz * fz, lat = qx * -fz + qz * fx;
          if (ahead > 0 && ahead < 1.6 && abs(lat) < o.r + 0.45 && ahead < best) { best = ahead; side = lat >= 0 ? -1 : 1; }
        } };
        look(grid.get(cellK(a.x, a.z))); look(grid.get(cellK(a.x + fx * 1.6, a.z + fz * 1.6)));
        // 플레이어도 비켜 간다
        const qx = P.x - a.x, qz = P.z - a.z, ah = qx * fx + qz * fz, lt = qx * -fz + qz * fx;
        if (st.mode === 'walk' && ah > 0 && ah < 1.8 && abs(lt) < 0.8 && ah < best) { best = ah; side = lt >= 0 ? -1 : 1; }
        // 고른 쪽을 잠시 기억해 좌우로 흔들리지 않게 한다
        if (side) { if (a._sdT > 0) side = a._sd; else { a._sd = side; } a._sdT = 1.2; }
        else a._sdT = (a._sdT || 0) - dt;
        if (side) { const k = (1.6 - best) * 1.3 * dt + 0.6 * dt; a.x += -fz * side * k * 2; a.z += fx * side * k * 2; }
        // 막힘 탈출: 1초 동안 0.35m도 못 나가면 1.5초 동안 옆으로 크게 돌아간다
        if ((a._st = (a._st || 0) + dt) > 1) { if (hypot(a.x - (a._sx ?? a.x + 9), a.z - (a._sz ?? 0)) < 0.35 && !a._esc) { a._esc = 1.5; a._ed = a._sd || (random() < 0.5 ? 1 : -1); a._ex = -fz; a._ez = fx; } a._st = 0; a._sx = a.x; a._sz = a.z; }
        if (a._esc > 0) { a._esc -= dt; const k = 1.3 * dt; a.x += a._ex * a._ed * k - fx * 0.4 * k; a.z += a._ez * a._ed * k - fz * 0.4 * k; if (a._esc <= 0) a._esc = 0; }
      }
      pushProps(a, 0.3, a.y ?? P.y);
      if (st.mode === 'walk') { const dx = a.x - P.x, dz = a.z - P.z, d = hypot(dx, dz); if (d < 0.62 && d > 1e-3 && abs((a.y ?? P.y) - P.y) < 1.5) { a.x += dx / d * (0.62 - d); a.z += dz / d * (0.62 - d); } }
      a._cx = a.x; a._cz = a.z;
    }
  }

  // st.onWalk는 휴대폰 따릉이도 쓰므로, 덮어써도 함께 불리게 감쌉니다.
  let otherWalk = st.onWalk || null;
  Object.defineProperty(st, 'onWalk', {
    configurable: true, get: () => onWalk, set: fn => { otherWalk = fn === onWalk ? otherWalk : fn; },
  });
  // NaN 방지: 위치가 유한하지 않게 되면 마지막 정상 위치로 되돌린다
  const goodP = P.clone(), goodC = C.pos.clone();
  const finite3 = v => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
  function guardNaN() {
    if (finite3(P)) goodP.copy(P); else { P.copy(goodP); st.vy = 0; fling = null; g.getPerson()?.position.copy(P); console.warn('[carjack] player position was NaN, restored'); }
    if (finite3(C.pos)) goodC.copy(C.pos); else { C.pos.copy(goodC); C.speed = 0; coast = null; }
  }
  function onWalk(person, mv) { otherWalk?.(person, mv); solid(person); guardNaN(); }

  // ---- 2. 탈취할 차 찾기 ----
  function nearest(r = 3.4) {
    let best = null, bd = r;
    if (st.mode !== 'walk' || jack || G().traffic?.riding) return null;
    // 내 차가 더 가까우면 F는 원래대로 내 차에 탄다
    const sp = curSpec();
    if (sp) { const fx = -sin(C.yaw), fz = -cos(C.yaw), dx = P.x - C.pos.x, dz = P.z - C.pos.z, a = dx * fx + dz * fz, s = dx * -fz + dz * fx; bd = min(bd, hypot(max(0, abs(a) - sp.length / 2), max(0, abs(s) - sp.width / 2))); }
    for (const ag of agents()) {
      if (!ag.active || !ag.edge || !ag.model) continue;
      const m = ag.motion; if (abs(m[5] - P.y) > 2.2) continue;
      const [hl, hw] = agDims(ag), fx = sin(m[9]), fz = cos(m[9]), dx = P.x - m[4], dz = P.z - m[6];
      if (abs(dx) > 9 || abs(dz) > 9) continue;
      const a = dx * fx + dz * fz, s = dx * -fz + dz * fx, d = hypot(max(0, abs(a) - hl), max(0, abs(s) - hw));
      if (d < bd) { bd = d; best = ag; }
    }
    return best;
  }

  // ---- 운전자 인형 (끌려 나와 넘어졌다가 일어나 도망가거나 쫓아옴) ----
  const mats = {};
  const mat = c => (mats[c] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
  const box = (w, h, d, c, x, y, z, par) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c)); o.position.set(x, y, z); o.castShadow = true; par.add(o); return o; };
  function makeDriver(cop) {
    const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
    const shirt = cop ? 0x1c2c4c : pick([0xd9d4c7, 0x3b5d8a, 0x8a3b3b, 0x5a6b3b, 0x2b2b2b, 0xc79a4b]), pants = cop ? 0x16213a : pick([0x2a2f3a, 0x4a4136, 0x1d1d1d]);
    box(0.44, 0.58, 0.26, shirt, 0, 1.2, 0, body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), mat(0xe0b896)); head.position.y = 1.63; body.add(head);
    box(0.28, 0.08, 0.3, cop ? 0x101828 : pick([0x1a1a1a, 0x4b3621, 0x777777]), 0, 1.74, 0, body);
    const limb = (x, y, w, l, c) => { const p = new THREE.Group(); p.position.set(x, y, 0); box(w, l, w, c, 0, -l / 2, 0, p); body.add(p); return p; };
    const u = { la: limb(-0.29, 1.46, 0.11, 0.56, shirt), ra: limb(0.29, 1.46, 0.11, 0.56, shirt), ll: limb(-0.11, 0.92, 0.15, 0.9, pants), rl: limb(0.11, 0.92, 0.15, 0.9, pants), body };
    root.userData = u; G().scene?.add(root); return root;
  }
  let npc = null;
  function dropNpc() {
    if (!npc) return;
    npc.o.removeFromParent();
    npc.o.traverse(o => o.geometry?.dispose());
    npc = null; bubble.style.display = 'none';
  }
  function say(text, t = 2.2) { if (npc) { npc.say = text; npc.sayT = t; } }

  // ---- 3. 탈취 연출 ----
  let jack = null, door = null, coast = null, shake = 0;
  function doorLeaf() {
    if (door) return door;
    const hinge = new THREE.Group(), leaf = new THREE.Group(); hinge.add(leaf);
    door = { hinge, low: box(0.06, 0.55, 1, 0x888888, 0, 0.42, 0.5, leaf), win: box(0.04, 0.42, 0.9, 0x1d232b, 0, 0.92, 0.48, leaf) };
    door.win.material = new THREE.MeshStandardMaterial({ color: 0x1d232b, roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.75 });
    return door;
  }
  // 문짝: 차 왼쪽(운전석) 앞문. 차 모델의 몸체색을 따라 칠하고, 열린 각도만큼 경첩을 돈다.
  function showDoor(spec, ang) {
    const F = fl(); if (!F?.root) return;
    const d = doorLeaf();
    if (d.hinge.parent !== F.root) {
      F.root.add(d.hinge);
      let col = null, big = 0;
      F.root.traverse(o => { if (o.isMesh && o.material?.color && o.geometry && o !== d.low && o !== d.win) { o.geometry.computeBoundingBox?.(); const b = o.geometry.boundingBox, v = b ? (b.max.x - b.min.x) * (b.max.z - b.min.z) : 0; if (v > big) { big = v; col = o.material.color; } } });
      if (col) { d.low.material = d.low.material.clone(); d.low.material.color.copy(col); }
    }
    const len = spec.length, w = spec.width, h = spec.height || 1.5, dl = min(1.15, len * 0.24);
    d.hinge.position.set(-w * 0.5 - 0.01, max(0.05, h * 0.12), -len * 0.12);
    d.hinge.scale.set(1, clamp(h / 1.5, 0.8, 1.25), dl);
    d.hinge.rotation.y = -ang; d.hinge.visible = ang > 0.02;
  }
  function hideDoor() { if (door) { door.hinge.visible = false; door.hinge.removeFromParent(); } }

  // 차 좌표계: along = 앞(+), lat = 왼쪽(+) (운전석)
  const W = (j, along, lat) => ({ x: j.cx + j.fx * along + j.fz * lat, z: j.cz + j.fz * along - j.fx * lat });
  const ground = p => g.surfaceAt(p.x, p.z, P.y + 1);

  function begin(ag) {
    const m = ag.motion, [hl, hw, h] = agDims(ag), moto = specOf(ag.model)?.kind === 'moto';
    m[2] = 30; m[1] = 0;
    const j = { ag, cx: m[4], cy: m[5], cz: m[6], yaw: m[9], fx: sin(m[9]), fz: cos(m[9]), hl, hw, h, moto, bus: ag.isBus, cop: ag.police, ph: 'approach', t: 0, swapped: false };
    const doorA = j.bus ? hl * 0.72 : moto ? 0 : hl * 0.08;
    j.stance = W(j, doorA, hw + (moto ? 0.45 : 0.62));
    j.retreat = W(j, doorA - 0.35, hw + 0.95);
    j.drop = W(j, doorA - (moto ? 0.3 : 1.3), hw + 1.25);
    j.seat = W(j, j.bus ? hl * 0.78 : moto ? 0 : hl * 0.02, j.bus ? hw * 0.5 : moto ? 0 : hw * 0.42);
    j.seatY = j.cy + (j.bus ? 1.0 : moto ? 0.55 : 0.32);
    // 조수석 쪽에 있으면 가까운 범퍼를 돌아 운전석 쪽으로 간다
    const dx = P.x - j.cx, dz = P.z - j.cz, a = dx * j.fx + dz * j.fz, s = dx * j.fz - dz * j.fx;
    const pts = [{ x: P.x, z: P.z }];
    if (s < 0 && !moto) { const e = a >= 0 ? hl + 0.8 : -(hl + 0.8); pts.push(W(j, e, s - 0.2 < -(hw + 0.6) ? s : -(hw + 0.7)), W(j, e, hw + 0.7)); }
    pts.push(j.stance);
    let L = 0; for (let i = 1; i < pts.length; i++) L += hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    j.path = pts; j.L = L; j.dur = clamp(L / 4.6, 0.12, 2.2); j.yaw0 = st.yaw;
    j.inside = atan2(j.cx - j.stance.x, j.cz - j.stance.z);
    jack = j; prompt.style.display = 'none'; dropNpc(); coast = null;
    st.seat = control; velVec.set(0, 0, 0);
    if (C.ai) C.ai = null;
  }
  // walking.js가 매 프레임 부름: 연출 중에는 기본 걷기를 건너뜀
  function control() {
    if (!jack && !exitA) { st.seat = null; return false; }
    st.vy = 0; st.onGround = true; return true;
  }
  function swapIn(j) {
    // 교통 인스턴스 차를 지우고(다음 프레임에 먼 곳에 다시 생김) 같은 자리에 플레이어 차를 같은 모델로 놓는다
    const F = fl(), k = j.ag.kind, id = (k === 'ambulance' || k === 'firetruck') && specOf(k) ? k : specOf(j.ag.model) ? j.ag.model : 'sedan_c';
    C.pos.set(j.cx, j.cy, j.cz); C.yaw = j.yaw + PI; C.speed = 0; C.pitch = C.roll = 0;
    F.selectVehicle(id, true); dressAs(j.ag);
    j.ag.respawn = 3; j.ag.motion[2] = 0; j.swapped = true; j.spec = curSpec();
    npc = { o: makeDriver(j.cop), ph: 'pulled', t: 0, cop: j.cop, kind: j.cop ? 'chase' : random() < 0.3 ? 'chase' : 'flee', say: '', sayT: 0 };
    npc.o.position.set(j.seat.x, j.seatY, j.seat.z); npc.o.rotation.y = j.yaw;
    seated(npc.o.userData, 1);
  }
  // 버스, 청소차처럼 플릿 모델이 교통 모습과 다른 차종은 교통 GLB 형상(같은 셰이더, 같은 도색)을 1칸짜리 InstancedMesh로 입히고 플릿 모델은 숨긴다
  const SKIN = new Set(['blueBus', 'greenBus', 'garbage']);
  let skin = null;
  function undress() { if (!skin) return; skin.m.parent?.remove(skin.m); skin.m.geometry.dispose(); skin.m.dispose(); if (skin.hid) skin.hid.visible = true; skin = null; }
  function dressAs(ag) {
    undress();
    const im = ag?.im, F = fl();
    // 고정밀 재질의 바퀴 판별이 끝나기 전에는 준비된 저사양 재질을 쓴다.
    const hi = im?.hi?.[1]?.wR ? im.hi : im && [im.geometry, im.rIM?.material || im.material];
    if (!SKIN.has(ag?.kind) || !hi?.[0] || !F?.root?.children) return;
    const hid = F.root.children[F.root.children.length - 1], geo = hi[0].clone(), sa = geo.attributes.aSig;
    if (sa) geo.setAttribute('aSig', new sa.constructor(new Float32Array(1), 1));
    const m = new THREE.InstancedMesh(geo, hi[1], 1); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
    m.setMatrixAt(0, new THREE.Matrix4()); m.rotation.y = PI;
    if (im.instanceColor) { const c = new THREE.Color(); im.getColorAt(ag.slot ?? 0, c); m.setColorAt(0, c); }
    hid.visible = false; F.root.add(m); skin = { m, hid, sa: geo.attributes.aSig, ag, id: F.currentId,
      slot: (ag.bi != null && hi[0].busRows ? ag.bi - hi[0].busRows[0] : ag.slot) || 0, x: C.pos.x, z: C.pos.z, phase: ag.wp || 0 };
  }
  function stepSkin() {
    if (!skin) return;
    const F = fl();
    // 수리, 차고 선택 등으로 플릿 모델이 새로 만들어지면 같은 차일 때 다시 입히고 다른 차면 벗긴다
    if (skin.hid.parent !== F?.root) { const { ag, id } = skin; skin.hid = null; undress(); if (F?.currentId === id) dressAs(ag); return; }
    const a = skin.sa;
    if (!a) return;
    // 실제 진행 방향에 투영해 후진과 하차 후 관성도 반영한다. 순간 이동은 제외한다.
    const dx = C.pos.x - skin.x, dz = C.pos.z - skin.z;
    skin.x = C.pos.x; skin.z = C.pos.z;
    if (dx * dx + dz * dz < 64) {
      const distance = -dx * sin(C.yaw) - dz * cos(C.yaw);
      skin.phase = (skin.phase + distance / (2 * PI * (skin.m.material.wR || .33))) % 1;
      if (skin.phase < 0) skin.phase += 1;
    }
    const brake = st.mode === 'drive' && C.speed > .5 && (keys.has('KeyS') || keys.has('ArrowDown') || st.touchDrive?.brake);
    const steer = Math.round(30 * clamp(C.steer || 0, -.5, .5));
    const v = 32 * skin.slot + (brake ? 4 : 0) + (Math.floor(skin.phase * 64) + (steer + 16) / 32) / 64;
    if (a.array[0] !== v) { a.array[0] = v; a.needsUpdate = true; }
  }
  function seated(u, f) { u.ll.rotation.x = u.rl.rotation.x = -1.45 * f; u.body.position.y = -0.42 * f; }
  function limbs(person, la, ra, ll, rl) {
    const u = person.userData; if (!u?.la) return;
    u.la.rotation.x = la; u.ra.rotation.x = ra; u.ll.rotation.x = ll; u.rl.rotation.x = rl;
  }
  function poseAt(person, p, y, yaw, lean = 0) {
    P.set(p.x, y, p.z); st.yaw = yaw; person.position.copy(P); person.rotation.set(lean, yaw, 0, 'YXZ'); person.visible = true;
  }
  const seg = (a, b, f) => ({ x: mix(a.x, b.x, f), z: mix(a.z, b.z, f) });

  function stepJack(dt) {
    const j = jack, person = g.getPerson(); if (!person) return;
    j.t += dt; const f = clamp(j.t / j.dur, 0, 1), e = ease(f);
    const next = (ph, dur) => { j.ph = ph; j.t = 0; j.dur = dur; };
    switch (j.ph) {
      case 'approach': {
        // 경로를 따라 달려가 마지막에 차 쪽으로 돈다
        let d = j.L * f, p = j.path[j.path.length - 1], hd = j.yaw0;
        for (let i = 1; i < j.path.length; i++) {
          const a = j.path[i - 1], b = j.path[i], l = hypot(b.x - a.x, b.z - a.z);
          if (d <= l || i === j.path.length - 1) { p = seg(a, b, l ? clamp(d / l, 0, 1) : 1); if (l > 0.05) hd = atan2(b.x - a.x, b.z - a.z); break; }
          d -= l;
        }
        poseAt(person, p, ground(p), face(hd, j.inside, ease(clamp((f - 0.7) / 0.3, 0, 1))));
        const sw = sin(j.t * 11) * 0.8 * (1 - f); limbs(person, sw, -sw, -sw, sw);
        velVec.set(sin(hd) * 4.6 * (1 - f * f), 0, cos(hd) * 4.6 * (1 - f * f));
        if (f >= 1) { velVec.set(0, 0, 0); swapIn(j); next('open', j.moto ? 0.15 : 0.42); }
        break;
      }
      case 'open':
        if (!j.moto && !j.bus) showDoor(j.spec, 1.15 * ease(clamp((f - 0.2) / 0.8, 0, 1)));
        poseAt(person, j.stance, ground(j.stance), j.inside, 0.12 * e); limbs(person, -1.2 * e, -0.5 * e, 0, 0);
        if (f >= 1) { say(pick(j.cop ? COP : FLEE.slice(0, 3)), 1.6); next('reach', 0.3); }
        break;
      case 'reach': {
        const p = seg(j.stance, j.seat, 0.35 * e);
        poseAt(person, p, ground(j.stance), j.inside, 0.12 + 0.4 * e); limbs(person, -1.2 - 0.4 * e, -1.2 - 0.4 * e, 0, 0);
        if (f >= 1) next('pull', 0.62);
        break;
      }
      case 'pull': {
        // 운전자의 멱살을 잡고 뒤로 물러나며 끌어내린다
        const p = seg(seg(j.stance, j.seat, 0.35), j.retreat, e);
        const dp = seg(j.seat, j.drop, e), dyaw = atan2(dp.x - p.x, dp.z - p.z);
        poseAt(person, p, ground(p), face(j.inside, dyaw, ease(clamp(f / 0.3, 0, 1))), 0.52 - 0.7 * e); limbs(person, -1.6 + 0.6 * e, -1.6 + 0.6 * e, 0.3 * e, -0.2 * e);
        if (npc) {
          const o = npc.o, gy = ground(dp);
          o.position.set(dp.x, mix(j.seatY, gy, e) + sin(f * PI) * 0.35, dp.z); o.rotation.set(-1.5 * ease(clamp((f - 0.45) / 0.55, 0, 1)), j.yaw + PI / 2 * e, 0, 'YXZ');
          seated(o.userData, 1 - e); o.userData.la.rotation.x = o.userData.ra.rotation.x = -2 * (1 - e);
        }
        if (f >= 1) { if (npc) { npc.ph = 'down'; npc.t = 0; } next('enter', j.moto ? 0.45 : 0.75); }
        break;
      }
      case 'enter': {
        const sill = W(j, j.bus ? j.hl * 0.72 : j.hl * 0.08, j.hw + 0.05);
        const p = j.moto ? seg(j.retreat, j.seat, e) : f < 0.45 ? seg(j.retreat, sill, ease(f / 0.45)) : seg(sill, j.seat, ease((f - 0.45) / 0.55));
        const cr = ease(clamp(f / 0.5, 0, 1));
        poseAt(person, p, mix(ground(j.retreat), j.seatY - 0.1, cr), f < 0.35 ? face(j.inside, j.inside, 1) : face(j.inside, j.yaw, ease((f - 0.35) / 0.65)), 0.15 + 0.3 * sin(f * PI));
        limbs(person, 0.6 - 0.4 * e, 0.6 - 0.4 * e, -1.3 * cr, -1.3 * cr);
        if (f >= 1) { person.visible = j.moto; next('close', j.moto ? 0.05 : 0.36); }
        break;
      }
      case 'close':
        if (!j.moto && !j.bus) showDoor(j.spec, 1.15 * (1 - e));
        if (f >= 1) finish(j, person);
        break;
    }
  }
  function finish(j, person) {
    hideDoor(); limbs(person, 0, 0, 0, 0); person.rotation.set(0, j.yaw, 0); jack = null; st.seat = null;
    g.setMode('drive');
    save.n = (save.n || 0) + 1; store();
    toast(fmt(T.jacked, { n: save.n })); dispatchEvent(new CustomEvent('koop:log', { detail: { k: 'jack' } })); // 플레이 기록(public/god/playlog.js)
    // 신고: 순찰차는 바로 ★★, 일반 차는 근처 경찰이 보거나 목격자가 신고하면 ★
    const w = tr()?.wanted;
    if (w) {
      if (j.cop) w.add(2, T.copTheft);
      else if (agents().some(a => a.police && a.active && hypot(a.motion[4] - P.x, a.motion[6] - P.z) < 160)) w.add(1, T.theft);
      else if (random() < 0.35) w.add(1, T.witness);
    }
    setTimeout(() => {
      if (st.mode !== 'drive') return;
      const r = random();
      if (r < 0.45) { const won = 1000 * (1 + ((random() * 30) | 0)); G().quests?.addWon?.(won); toast(fmt(T.cash, { w: won.toLocaleString() })); }
      else if (r < 0.7) toast(pick(ITEMS));
      radioOn(-2);
    }, 1400);
  }

  // ---- 4. 내리기: 천천히면 문 열고 내림, 빠르면 굴러 뛰어내리고 차는 굴러간다 ----
  let exitA = null;
  function exitCar() {
    const F = fl(), sp = curSpec();
    if (!sp || sp.kind === 'plane' || sp.kind === 'heli' || C.raceLock || C.raceMode) return false;
    const v = C.speed, yaw = C.yaw, root = F.root;
    const seat = root.localToWorld(new THREE.Vector3(-sp.width * 0.21, 0.35, sp.kind === 'bus' ? -sp.length * 0.38 : 0));
    g.setMode('walk'); radioOn(-1);
    const out = { x: P.x, z: P.z }, person = g.getPerson();
    if (abs(v) > 9 && sp.kind !== 'bus') {
      coast = { v };
      const lx = -cos(yaw), lz = sin(yaw), fx = -sin(yaw), fz = -cos(yaw);
      exitA = { t: 0, dur: 0.85, dive: true, a: { x: seat.x, z: seat.z }, b: { x: out.x + lx * 1.8 + fx * v * 0.12, z: out.z + lz * 1.8 + fz * v * 0.12 }, y0: seat.y, yaw: yaw + PI, spin: lx };
      toast(T.bail); shake = 0.25;
    } else exitA = { t: 0, dur: sp.kind === 'moto' ? 0.3 : 0.75, a: { x: seat.x, z: seat.z }, b: out, y0: seat.y, yaw: yaw + PI / 2 + PI, spec: sp, door: sp.kind === 'car' };
    st.seat = control; person.visible = true;
    return true;
  }
  function stepExit(dt) {
    const x = exitA, person = g.getPerson(); x.t += dt;
    const f = clamp(x.t / x.dur, 0, 1), e = ease(f), p = seg(x.a, x.b, e), gy = ground(p);
    if (x.dive) {
      poseAt(person, p, mix(x.y0, gy, e) + sin(f * PI) * 0.6, x.yaw, 0);
      person.rotation.set(0, x.yaw, f * PI * 2 * (x.spin > 0 ? 1 : -1), 'YXZ');
      limbs(person, -1.2, -1.2, -1.2, -1.2);
    } else {
      if (x.door) showDoor(x.spec, 1.15 * (f < 0.7 ? ease(f / 0.4 > 1 ? 1 : f / 0.4) : 1 - ease((f - 0.7) / 0.3)));
      poseAt(person, p, mix(x.y0, gy, ease(clamp(f * 1.6, 0, 1))), x.yaw);
      const cr = 1 - ease(clamp(f * 1.5, 0, 1)); limbs(person, 0, 0, -1.3 * cr, -1.3 * cr);
    }
    if (f >= 1) { exitA = null; hideDoor(); person.rotation.set(0, x.yaw, 0); limbs(person, 0, 0, 0, 0); st.seat = null; st.yaw = x.yaw; }
  }
  function stepCoast(dt) {
    if (!coast || st.mode === 'drive') { coast = null; return; }
    const F = fl(), sp = curSpec(); if (!sp) { coast = null; return; }
    const fx = -sin(C.yaw), fz = -cos(C.yaw);
    C.pos.x += fx * coast.v * dt; C.pos.z += fz * coast.v * dt;
    const hit = g.coll?.push?.(C.pos, clamp(sp.width * 0.88, 1.1, 2.6), C.pos.y + 0.6);
    if (hit) { C.onHit?.(abs(coast.v), -hit.nx, -hit.nz); coast.v *= -0.2; shake = 0.15; }
    coast.v = coast.v * exp(-0.5 * dt) - Math.sign(coast.v) * 2.5 * dt;
    C.pos.y = g.surfaceAt(C.pos.x, C.pos.z, C.pos.y + 1, 3.2);
    F.root.position.copy(C.pos);
    if (abs(coast.v) < 0.4) coast = null;
  }

  // ---- 끌려 나온 운전자 ----
  function stepNpc(dt) {
    const n = npc; if (!n) return;
    n.t += dt; const o = n.o, u = o.userData;
    if (n.sayT > 0) n.sayT -= dt;
    if (n.ph === 'pulled') { /* stepJack이 자세를 정함 */ }
    else if (n.ph === 'down') {
      const gy = ground(o.position); o.position.y = gy;
      if (n.t > 1.1) {
        const f = clamp((n.t - 1.1) / 0.5, 0, 1); o.rotation.x = -1.5 * (1 - ease(f));
        if (f >= 1) { n.ph = n.kind; n.t = 0; say(pick(n.cop ? COP : n.kind === 'chase' ? ANGRY : FLEE), 2.4); }
      }
    } else {
      // 도망: 플레이어 반대쪽으로 달리다 사라짐. 추격: 플레이어나 차를 쫓아가 주먹질, 창문 두드리기
      const tgt = st.mode === 'drive' ? C.pos : P, dx = tgt.x - o.position.x, dz = tgt.z - o.position.z, d = hypot(dx, dz) || 1;
      const away = n.ph === 'flee', speed = away ? 5.6 : st.mode === 'drive' ? 6.2 : 5;
      let mv = 1, yaw = away ? atan2(-dx, -dz) : atan2(dx, dz);
      if (!away) {
        const reach = st.mode === 'drive' ? (curSpec()?.width || 1.8) * 0.5 + 0.9 : 1.1;
        if (d < reach) {
          mv = 0; n.hitT = (n.hitT || 0) - dt;
          u.ra.rotation.x = -1.5 + sin(n.t * 18) * 0.6;
          if (n.hitT <= 0) {
            n.hitT = 0.9; shake = 0.2;
            if (st.mode === 'drive') { if (abs(C.speed) < 3) { C.onHit?.(2.5, -dx / d, -dz / d); toast(T.bang); } }
            else if (!jack && !exitA) { P.x += dx / d * 1.2; P.z += dz / d * 1.2; st.vy = 3; st.onGround = false; toast(T.punch); }
          }
        }
        if (n.t > 9 || d > 45) { n.ph = 'flee'; n.t = 0; say(n.cop ? '지원 요청!' : '두고 보자!', 2); }
      }
      if (mv) {
        o.position.x += sin(yaw) * speed * dt; o.position.z += cos(yaw) * speed * dt;
        const s = sin(n.t * 12) * 0.9; u.la.rotation.x = s; u.ra.rotation.x = -s; u.ll.rotation.x = -s; u.rl.rotation.x = s;
      }
      o.position.y = ground(o.position); o.rotation.set(0, yaw, 0);
      if (away && n.t > 7) { dropNpc(); return; }
    }
    if (hypot(o.position.x - P.x, o.position.z - P.z) > 160) { dropNpc(); return; }
    // 말풍선
    if (n.sayT > 0 && n.say) {
      const v = new THREE.Vector3(o.position.x, o.position.y + 2.1, o.position.z).project(camera);
      if (v.z < 1 && abs(v.x) < 1.1 && abs(v.y) < 1.1) {
        bubble.textContent = n.say; bubble.style.display = 'block';
        bubble.style.left = ((v.x + 1) * 50) + '%'; bubble.style.top = ((1 - v.y) * 50) + '%';
      } else bubble.style.display = 'none';
    } else bubble.style.display = 'none';
  }

  // ---- 5. 1인칭 시점 (C) ----
  let fp = false, hidMe = false, cockpit = null;
  const eye = new THREE.Vector3(), look = new THREE.Vector3();
  // 운전석은 차의 로컬 좌표(-Z 전방)에 고정한다. 차체 팩의 좌석을 기준으로 눈높이와 실내 치수를 추정한다.
  const seatModel = o => o.userData?.fleetId || o.userData?.ph;
  const head = new THREE.Euler(0, 0, 0, 'YXZ'), turnQ = new THREE.Quaternion();
  function makeCockpit() {
    const grp = new THREE.Group(), shell = new THREE.Group();
    grp.name = 'driver-cabin'; grp.add(shell);
    // 한 번만 묶어 만드는 내장재와 조향계. 밝기 차를 정점에 넣어 야간에도 계기판을 읽을 수 있다.
    const parts = () => {
      const p = [], c = [], color = new THREE.Color();
      const add = (g, tint, x, y, z, tilt = 0) => {
        g.rotateX(tilt).translate(x, y, z); color.setHex(tint);
        const { position: a, normal: n } = g.attributes;
        for (const i of g.index.array) {
          const l = .56 + .28 * n.getY(i) + .16 * n.getZ(i);
          p.push(a.getX(i), a.getY(i), a.getZ(i)); c.push(color.r * l, color.g * l, color.b * l);
        }
        g.dispose();
      };
      const block = (w, h, d, ...rest) => add(new THREE.BoxGeometry(w, h, d), ...rest);
      function mesh(name) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }));
        m.name = name; return m;
      }
      return { add, block, mesh };
    };
    const a = parts(), b = parts();
    a.block(1, .43, .51, 0x343940, 0, -.567, -.86);
    a.block(1, .021, .48, 0x545b65, 0, -.35, -.856);
    a.block(1, .012, .015, 0xb2bec9, 0, -.401, -.602);
    a.block(1, .075, .17, 0x303139, 0, .36, -.54);
    for (const s of [-1, 1]) {
      a.block(.037, .86, .065, 0x383c44, s * .487, .014, -.79, .6);
      a.block(.06, .48, 1.44, 0x282e36, s * .47, -.52, -.22);
      a.block(.064, .014, 1.4, 0x929ba6, s * .47, -.319, -.22);
      for (let j = 0; j < 4; j++) a.block(.082, .005, .018, 0x131821, s * .069, -.42 - .01 * j, -.599);
    }
    shell.add(a.mesh('dashboard'));
    b.add(new THREE.TorusGeometry(.18, .019, 10, 44), 0x24272c, 0, 0, 0);
    b.block(.021, .023, .04, 0xbcc4cc, 0, .18, 0);
    b.block(.34, .034, .028, 0x343840, 0, -.015, 0);
    b.block(.31, .006, .03, 0xa9b7c1, 0, -.028, 0);
    b.block(.029, .155, .024, 0x60656a, 0, -.1, 0);
    b.add(new THREE.CylinderGeometry(.064, .078, .058, 16), 0x333840, 0, 0, .002, PI / 2);
    const wheel = b.mesh('steering-wheel');
    // 눈에서 계기판 아래 모서리로 향하는 시선보다 림과 조향 표식을 낮게 둔다.
    wheel.position.set(0, -.422, -.474);
    const display = D.createElement('canvas'); display.width = 384; display.height = 128;
    const ctx = display.getContext?.('2d'), map = ctx && new THREE.CanvasTexture(display);
    if (map) { map.colorSpace = THREE.SRGBColorSpace; map.generateMipmaps = false; map.minFilter = THREE.LinearFilter; }
    const cluster = new THREE.Mesh(new THREE.PlaneGeometry(.332, .111), new THREE.MeshBasicMaterial(map ? { map } : { color: 0x171d27 }));
    cluster.name = 'instrument-panel'; cluster.position.set(0, -.224, -.692); cluster.rotation.x = -.33;
    const frame = parts(); frame.block(.35, .129, .035, 0x10161f, 0, -.231, -.715, -.33);
    frame.block(.326, .082, .08, 0x242a33, 0, -.314, -.718);
    grp.add(wheel, frame.mesh('instrument-housing'), cluster);
    let lastSpeed;
    function gauges(v) {
      const speed = Math.round(v * 3.6);
      if (!ctx || speed === lastSpeed) return;
      lastSpeed = speed;
      ctx.fillStyle = '#0b111a'; ctx.fillRect(0, 0, 384, 128);
      ctx.textAlign = 'center'; ctx.fillStyle = '#eefaff'; ctx.font = 'bold 78px system-ui';
      ctx.fillText(abs(speed), 192, 79);
      ctx.font = 'bold 25px system-ui'; ctx.fillStyle = '#afbdcc'; ctx.fillText('km/h', 192, 110);
      ctx.font = 'bold 42px system-ui'; ctx.fillStyle = speed < 0 ? '#ffad60' : '#67eacb';
      ctx.fillText(speed < 0 ? 'R' : 'D', 66, 76);
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = abs(speed) > i * 25 ? '#67eacb' : '#2c4054';
        ctx.fillRect(281 + 9 * i, 85 - 6 * i, 6, 14 + 6 * i);
      }
    }
    return { grp, wheel, shell, gauges, yaw: 0, prev: 0 };
  }
  function leaveCabin() {
    if (!cockpit) return;
    const c = cockpit;
    if (c.hidden) c.hidden.visible = c.wasVisible;
    c.hidden = null; c.grp.visible = false; c.id = null;
  }
  function driveView(F, sp, dt) {
    const root = F.root, model = root.children.find(seatModel), exterior = skin?.m || model;
    const c = cockpit ||= makeCockpit();
    if (c.hidden !== exterior) {
      if (c.hidden) c.hidden.visible = c.wasVisible;
      c.hidden = exterior;
      if (exterior) { c.wasVisible = exterior.visible; exterior.visible = false; }
    }
    if (!c.grp.visible || c.id !== F.currentId || c.grp.parent !== root) {
      if (c.grp.parent !== root) root.add(c.grp);
      c.id = F.currentId; c.yaw = 0; st.camYaw = c.prev = C.yaw; st.camPitch = .22;
    }
    const seat = model?.userData?.seats?.[0], bus = sp.kind === 'bus';
    const x = seat ? -abs(seat[0]) : -.21 * sp.width;
    const y = seat ? min(sp.height - .13, seat[1] + (bus ? .86 : .76)) : bus ? 1.78 : sp.height * .78;
    const z = seat ? -seat[2] : bus ? -.4 * sp.length : -.06 * sp.length;
    c.grp.visible = true; c.grp.position.set(x, y, z);
    c.shell.position.x = -x; c.shell.scale.x = sp.width;
    c.wheel.rotation.set(-.36, 0, (C.steer || 0) * 3.2);
    c.gauges(C.speed);
    // 차를 따라가는 3인칭 카메라의 회전 지연이 운전석에 겹치지 않게 입력 변화만 더한다.
    // 고개를 돌렸다 놓으면 전방으로 복귀한다. 시선을 위아래로 돌려도 차체를 뚫고 나가지 않는다.
    const manual = performance.now() - st.lastMouse < 1200;
    c.yaw = manual ? clamp(c.yaw + wrap(st.camYaw - c.prev), -1.57, 1.57) : c.yaw * exp(-dt * 5);
    st.camYaw = c.prev = C.yaw + c.yaw;
    const pit = clamp(st.camPitch - .17, -.38, .43);
    root.localToWorld(camera.position.set(x, y, z));
    root.getWorldQuaternion(camera.quaternion);
    camera.quaternion.multiply(turnQ.setFromEuler(head.set(-pit, c.yaw, 0, 'YXZ')));
  }
  function setFp(on) {
    if (st.mode === 'fly' || jack) return;
    fp = on; toast(!fp ? T.fpOff : D.body.classList.contains('mb-touch') ? '1인칭 시점 (시점 버튼으로 되돌리기)' : T.fpOn);
    if (!fp) restoreFp();
  }
  function restoreFp() {
    if (hidMe) { const p = g.getPerson(); if (p) p.visible = st.mode !== 'drive'; hidMe = false; }
    leaveCabin();
  }
  // 오토바이(스쿠터)를 몰 때는 내 아바타를 안장에 앉힌다. 1인칭이면 숨긴다.
  let riding = false; const rv = new THREE.Vector3(), rq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), PI);
  function stepRider() {
    const p = g.getPerson(), F = fl(); if (!p || !F?.root) return;
    const on = st.mode === 'drive' && !jack && !exitA && !fp && curSpec()?.kind === 'moto';
    const u = p.userData;
    if (on) {
      rv.set(0, RIDE[0], RIDE[1]); F.root.localToWorld(rv);
      p.position.copy(rv); F.root.getWorldQuaternion(p.quaternion).multiply(rq); p.visible = true; riding = true;
      // 골격 아바타(Quaternius): 다리는 앉은 각도로 덮어쓰고, 팔은 애니메이션 위에 앞으로 뻗는 회전을 더해 손잡이를 잡는다
      let b = rideBones.get(p);
      if (!b?.[0]) rideBones.set(p, b = ['UpperLeg.L', 'UpperLeg.R', 'LowerLeg.L', 'LowerLeg.R', 'UpperArm.L', 'UpperArm.R', 'LowerArm.L', 'LowerArm.R', 'Foot.L', 'Foot.R', 'Torso'].map(n => p.getObjectByName(n) || p.getObjectByName(n.replace('.', ''))));
      if (b[0]) {
        // 발(FootL/R)은 다리 사슬이 아니라 Root에 붙은 IK 목표라 정강이 끝으로 직접 옮긴다
        if (b[8] && !b.shin) { p.updateMatrixWorld(true); b.shin = b[2].getWorldPosition(rv).distanceTo(b[8].getWorldPosition(new THREE.Vector3())); }
        // 팔, 몸통은 처음 본 자세(q0)에 회전을 곱해 매 프레임 같은 값으로 둔다(애니메이션이 안 건드리는 뼈도 누적되지 않게)
        if (!b.q0) { b.q0 = b.map(o => o?.quaternion.clone()); b.p0 = b.map(o => o?.position.clone()); }
        for (let i = 0; i < 4; i++) b[i].quaternion.copy(b.q0[i]).multiply(rq2.setFromEuler(re.set(i < 2 ? RIDE[2] : RIDE[3], 0, (i & 1 ? -1 : 1) * (i < 2 ? RIDE[9] : RIDE[10]))));
        if (b[10]) b[10].quaternion.copy(b.q0[10]).multiply(rq2.setFromEuler(re.set(RIDE[8], 0, 0)));
        if (b[8] && b.shin) { p.updateMatrixWorld(true); for (const i of [2, 3]) { const ft = b[i + 6]; b[i].localToWorld(rv.set(0, b.shin, 0)); ft.position.copy(ft.parent.worldToLocal(rv)); } }
        for (let i = 4; i < 8; i++) if (b[i]) b[i].quaternion.copy(b.q0[i]).multiply(rq2.setFromEuler(re.set(i < 6 ? RIDE[4] : RIDE[7], (i & 1 ? -1 : 1) * (i < 6 ? RIDE[5] : 0), (i & 1 ? -1 : 1) * (i < 6 ? RIDE[6] : 0))));
      } else if (u?.la) { u.la.rotation.set(-1.05, 0, 0.12); u.ra.rotation.set(-1.05, 0, -0.12); u.ll.rotation.x = u.rl.rotation.x = -1.25; if (u.body) u.body.position.y = -0.42; }
    } else if (riding) {
      riding = false;
      const b = rideBones.get(p); if (b?.q0) b.forEach((o, i) => { if (o) { o.quaternion.copy(b.q0[i]); o.position.copy(b.p0[i]); } });
      if (u?.la) { u.la.rotation.set(0, 0, 0); u.ra.rotation.set(0, 0, 0); u.ll.rotation.x = u.rl.rotation.x = 0; if (u.body) u.body.position.y = 0; }
      p.rotation.set(0, st.yaw, 0);
      if (st.mode === 'drive') p.visible = false;
    }
  }
  // 안장 높이,앞뒤, 허벅지, 무릎x, 위팔 xyz, 아래팔, 몸통 숙임, 허벅지 벌림, 무릎z (헤드리스 측면 렌더로 맞춘 값)
  const RIDE = [-0.07, 0.1, 1.6, 1.5, -1.5, 0.6, -0.8, 0.6, 0.3, 0, -1.5], rideBones = new WeakMap(), rq2 = new THREE.Quaternion(), re = new THREE.Euler();
  function stepFp(dt) {
    if (!fp || jack || exitA || st.mode === 'fly' || G().traffic?.riding) { restoreFp(); return; }
    if (st.mode !== 'drive') leaveCabin();
    const cp = cos(st.camPitch);
    if (st.mode === 'walk') {
      const p = g.getPerson(); if (p) { p.visible = false; hidMe = true; }
      const bob = velVec.lengthSq() > 1 ? sin(st.walkPhase || 0) * 0.035 : 0;
      look.set(-sin(st.camYaw) * cp, -sin(st.camPitch), -cos(st.camYaw) * cp);
      eye.set(P.x, P.y + 1.62 + bob, P.z).addScaledVector(look, 0.18);
    } else if (st.mode === 'drive') {
      const F = fl(), sp = curSpec();
      if (!sp || !F?.root) { restoreFp(); return; }
      const moto = sp.kind === 'moto';
      if (!moto && sp.kind !== 'plane' && sp.kind !== 'heli') { driveView(F, sp, dt); return; }
      leaveCabin();
      eye.set(moto ? 0 : -sp.width * .21, moto ? 1.5 : sp.height * .55, moto ? .1 : -sp.length * .18);
      F.root.localToWorld(eye);
      const pit = st.camPitch - .17;
      look.set(-sin(st.camYaw) * cos(pit), -sin(pit), -cos(st.camYaw) * cos(pit));
    } else return;
    camera.position.copy(eye); camera.lookAt(look.add(eye));
  }

  // ---- 6. 차 라디오 (R): 웹오디오로 그 자리에서 만드는 짧은 반복곡, 외부 음원 없음 ----
  const STATIONS = [
    { n: '📻 남산 시티팝 FM 95.3', bpm: 106, root: 50, prog: [[0, 4, 7, 11], [-3, 0, 4, 7], [2, 5, 9, 12], [-5, -1, 2, 5]], scale: [0, 2, 4, 7, 9, 11], lead: 'triangle', drums: 1 },
    { n: '📻 한강 트로트 104.1', bpm: 132, root: 45, prog: [[0, 3, 7], [5, 8, 12], [7, 11, 14], [0, 3, 7]], scale: [0, 3, 5, 7, 10], lead: 'square', drums: 2 },
    { n: '📻 관악 로파이 88.8', bpm: 78, root: 48, prog: [[0, 3, 7, 10], [5, 8, 12, 15], [-2, 2, 5, 9], [3, 7, 10, 14]], scale: [0, 3, 5, 7, 10], lead: 'sine', drums: 3 },
  ];
  let ac = null, out = null, noise = null, station = -1, nextT = 0, step = 0, melody = null, timer = null;
  const hz = n => 440 * 2 ** ((n - 69) / 12);
  function tone(type, n, t, len, vol, dest = out) {
    const o = ac.createOscillator(), gn = ac.createGain();
    o.type = type; o.frequency.value = hz(n); gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(vol, t + 0.012); gn.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(gn).connect(dest); o.start(t); o.stop(t + len + 0.02);
  }
  function hit(kind, t) {
    if (kind === 'k') { const o = ac.createOscillator(), gn = ac.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14); gn.gain.setValueAtTime(0.5, t); gn.gain.exponentialRampToValueAtTime(0.001, t + 0.22); o.connect(gn).connect(out); o.start(t); o.stop(t + 0.25); return; }
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), gn = ac.createGain();
    s.buffer = noise; f.type = 'highpass'; f.frequency.value = kind === 'h' ? 7000 : 1500;
    gn.gain.setValueAtTime(kind === 'h' ? 0.07 : 0.22, t); gn.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'h' ? 0.05 : 0.16));
    s.connect(f).connect(gn).connect(out); s.start(t); s.stop(t + 0.2);
  }
  function schedule() {
    if (!ac || station < 0) return;
    const S = STATIONS[station], q = 60 / S.bpm / 4;
    while (nextT < ac.currentTime + 0.25) {
      const bar = (step >> 4) & 3, s16 = step & 15, ch = S.prog[bar], t = nextT;
      if (s16 === 0 || (S.drums !== 2 && s16 === 8)) for (const c of ch) tone(S.drums === 3 ? 'sine' : 'triangle', S.root + 12 + c, t, q * 7, 0.05);
      if (S.drums === 2 ? s16 % 4 === 0 : [0, 6, 8, 14].includes(s16)) tone('sawtooth', S.root - 12 + ch[S.drums === 2 && s16 % 8 ? 2 : 0], t, q * 2.5, 0.09);
      if (S.drums === 2) { if (s16 % 4 === 0) hit('k', t); if (s16 % 4 === 2) hit('h', t); }
      else { if (s16 === 0 || s16 === 10) hit('k', t); if (s16 === 4 || s16 === 12) hit('s', t); if (s16 % 2 === 0 && S.drums === 1) hit('h', t); if (S.drums === 3 && s16 % 4 === 2) hit('h', t); }
      const mn = melody[step & 63]; if (mn != null) tone(S.lead, S.root + 24 + mn, t, q * (S.drums === 3 ? 3 : 1.8), S.lead === 'square' ? 0.03 : 0.05);
      nextT += q; step++;
    }
  }
  function radioOn(i) {
    if (i === -1 || (i === -2 && station >= 0)) { if (i === -1 && station >= 0) { station = -1; clearInterval(timer); timer = null; } return; }
    try {
      ac ||= globalThis.__koopAC ||= new (window.AudioContext || window.webkitAudioContext)();
      if (!out) {
        out = ac.createGain(); out.gain.value = 0.16; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; out.connect(lp).connect(ac.destination); out.lp = lp;
        noise = ac.createBuffer(1, ac.sampleRate * 0.3, ac.sampleRate); const d = noise.getChannelData(0); for (let k = 0; k < d.length; k++) d[k] = random() * 2 - 1;
      }
      ac.resume?.();
    } catch { return; }
    station = i === -2 ? (random() * STATIONS.length) | 0 : i;
    if (station >= STATIONS.length) { station = -1; clearInterval(timer); timer = null; toast(T.radioOff); return; }
    const S = STATIONS[station];
    out.lp.frequency.value = S.drums === 3 ? 1400 : 5200;
    melody = Array.from({ length: 64 }, (_, k) => (random() < (k % 4 === 0 ? 0.7 : 0.3) ? S.scale[(random() * S.scale.length) | 0] + (random() < 0.2 ? 12 : 0) : null));
    nextT = ac.currentTime + 0.05; step = 0;
    if (!timer) timer = setInterval(schedule, 60);
    toast(S.n);
  }

  // ---- 모바일 버튼: 1인칭(C), 라디오(R). 탈취(F)는 화면 안내 버튼과 기존 차 버튼이 맡는다 ----
  const mbtn = (txt, bottom, fn, cap) => { const b = Object.assign(D.createElement('button'), { type: 'button' }, cap ? { innerHTML: `<b>${txt}</b><small>${cap}</small>`, className: 'mb-ext mb-cap', ariaLabel: cap } : { textContent: txt, className: 'mb-ext' }); /* 5차 비평: 이름 없는 단추는 작은 글을 단다 */ b.style.cssText = css + `display:none;right:12px;bottom:${bottom}px;width:46px;height:46px;border-radius:23px;border:1px solid rgba(255,255,255,.35);background:rgba(20,22,28,.72);font-size:20px;touch-action:manipulation`; b.onclick = e => { e.stopPropagation(); fn(); b.blur(); }; (D.getElementById?.('mb-ctx') || D.body).appendChild(b); return b; }; // 처음부터 오른쪽 세로 줄에 (나중에 옮겨지며 자리가 뛰지 않게)
  const mbFp = mbtn('👁', 300, () => setFp(!fp), '시점'), mbRadio = mbtn('📻', 352, () => radioOn(station + 1), '라디오');
  mbFp.id = 'mb-btn-view';
  const syncMb = () => { const cx = D.getElementById?.('mb-ctx'), t = D.body.classList.contains('mb-touch') && !!cx; if (cx && mbFp.parentElement !== cx) cx.append(mbFp, mbRadio); /* 6차: 터치 모듈보다 먼저 오면 body에 붙어 미니맵 위에 보이던 것 (오른쪽 줄이 생기면 옮기고 그 전에는 숨김) */ mbFp.style.display = t && (st.mode === 'walk' || st.mode === 'drive') ? 'block' : 'none'; mbRadio.style.display = t && st.mode === 'drive' ? 'block' : 'none'; };

  // ---- 스턴트 점프: 운전 중 0.7초 넘게 공중에 떠 있다 착지하면 보너스 ----
  let air = 0, airMax = 0;
  function stepStunt(dt) {
    const sp = curSpec();
    if (st.mode !== 'drive' || !sp || sp.kind === 'plane' || sp.kind === 'heli') { air = airMax = 0; return; }
    const gy = g.surfaceAt(C.pos.x, C.pos.z, C.pos.y, 3.2), h = C.pos.y - gy;
    if (h > 0.6 && abs(C.vy || 0) > 0.01) { air += dt; airMax = max(airMax, h); return; }
    if (air > 0.7) {
      const won = Math.round(air * 10 + airMax * 4) * 500;
      G().quests?.addWon?.(won); save.stunt = max(save.stunt || 0, +air.toFixed(1)); store();
      toast(`🚀 스턴트 점프! ${air.toFixed(1)}초, 높이 ${airMax.toFixed(1)}m, +${won.toLocaleString()}원` + (air >= save.stunt ? ' (최고 기록)' : ''));
      shake = 0.3;
    }
    air = airMax = 0;
  }

  // ---- 택시 영업: 택시(중형 택시)를 몰면 근처 길가에 손님이 손을 들고, 태워서 목적지에 내려 주면 요금 ----
  // 요금은 2025 서울 중형택시 기본 4,800원(1.6km) + 131m마다 100원, 빨리 도착하면 팁.
  let taxi = null, taxiT = 3, beacon = null;
  const roadNear = (x, z, r) => G().streamer?.nearestRoad?.(x, z, r);
  function mkBeacon() {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 60, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = 3; G().scene?.add(m); return m;
  }
  function taxiEnd(msg) {
    if (taxi?.pax) { taxi.pax.removeFromParent(); taxi.pax.traverse(o => o.geometry?.dispose()); }
    if (taxi && G().map && G().map.dest === taxi.dest) G().map.dest = taxi.prevDest || null;
    taxi = null; if (beacon) beacon.visible = false; if (msg) toast(msg); taxiT = 6;
  }
  function stepTaxi(dt) {
    const isTaxi = st.mode === 'drive' && fl()?.currentId === 'sedan_mid' && !C.raceMode;
    if (!isTaxi) { if (taxi) taxiEnd(taxi.onboard ? '🚕 손님이 화를 내며 내렸습니다' : ''); return; }
    const spd = abs(C.speed);
    if (!taxi) {
      if ((taxiT -= dt) > 0) return;
      const a = random() * PI * 2, r = roadNear(C.pos.x + sin(a) * 90, C.pos.z + cos(a) * 90, 60);
      if (!r) { taxiT = 3; return; }
      const lx = -r.dz, lz = r.dx, ll = hypot(lx, lz) || 1, side = (r.w || 8) / 2 + 1.4;
      const pax = makeDriver(false), x = r.x + lx / ll * side, z = r.z + lz / ll * side;
      pax.position.set(x, g.surfaceAt(x, z, C.pos.y + 3), z);
      pax.userData.ra.rotation.x = -2.8; // 손 들기
      taxi = { pax, x, z, onboard: false, t: 0 };
      beacon ||= mkBeacon(); beacon.visible = true; beacon.material.color.setHex(0xffd23f); beacon.position.set(x, pax.position.y + 30, z);
      taxi.prevDest = G().map?.dest || null; if (G().map) G().map.dest = taxi.dest = { x, z, label: '택시 손님' };
      toast('🚕 손님이 택시를 부릅니다 (노란 기둥)');
      return;
    }
    taxi.t += dt;
    if (!taxi.onboard) {
      const d = hypot(C.pos.x - taxi.x, C.pos.z - taxi.z);
      taxi.pax.lookAt(C.pos.x, taxi.pax.position.y, C.pos.z);
      if (d > 260 || taxi.t > 120) { taxiEnd('🚕 손님이 다른 택시를 탔습니다'); return; }
      if (d < 9 && spd < 1.5) {
        // 목적지: 350~1000m 떨어진 길
        let r = null;
        for (let k = 0; k < 6 && !r; k++) { const a = random() * PI * 2, L = 350 + random() * 650; r = roadNear(C.pos.x + sin(a) * L, C.pos.z + cos(a) * L, 120); }
        if (!r) { taxiEnd('🚕 손님이 갈 곳을 못 정했습니다'); return; }
        taxi.pax.visible = false; taxi.onboard = true; taxi.t = 0; taxi.gx = r.x; taxi.gz = r.z;
        taxi.dist = hypot(r.x - C.pos.x, r.z - C.pos.z); taxi.limit = 25 + taxi.dist / 9;
        beacon.position.set(r.x, g.surfaceAt(r.x, r.z, C.pos.y + 50) + 30, r.z);
        if (G().map) G().map.dest = taxi.dest = { x: r.x, z: r.z, label: '택시 목적지' };
        toast(`🚕 "${pick(['서울대입구역이요, 아니 저기 노란 기둥까지요', '빨리 좀 가 주세요!', '안전운전 부탁해요', '기사님, 라디오 좀 켜 주세요'])}" 목적지 ${(taxi.dist / 1000).toFixed(1)}km, 제한 ${Math.round(taxi.limit)}초`);
      }
      return;
    }
    const d = hypot(C.pos.x - taxi.gx, C.pos.z - taxi.gz);
    if (d < 14 && spd < 2) {
      const fare = 4800 + Math.max(0, Math.ceil((taxi.dist - 1600) / 131)) * 100, tip = taxi.t < taxi.limit ? Math.round((taxi.limit - taxi.t) * 40 / 100) * 100 + 1000 : 0;
      G().quests?.addWon?.(fare + tip); save.fares = (save.fares || 0) + 1; store();
      taxiEnd(`🚕 운행 완료! 요금 ${fare.toLocaleString()}원${tip ? ', 팁 ' + tip.toLocaleString() + '원' : ''} (누적 ${save.fares}회)`);
      return;
    }
    if (taxi.t > taxi.limit * 2.2) taxiEnd('🚕 너무 늦어서 손님이 내렸습니다');
  }

  // ---- 경찰 따돌림 보상: 수배가 단계별로 식어서 풀리면(체포가 아니면) 현금 ----
  let wPrev = 0, wMax = 0;
  function stepWanted() {
    const w = tr()?.wanted; if (!w) return;
    const L = w.level;
    if (L > 0) wMax = max(wMax, L);
    if (wPrev > 0 && L === 0) {
      const cop = agents().some(a => a.police && a.active && hypot(a.motion[4] - P.x, a.motion[6] - P.z) < 14);
      if (!(wPrev > 1 || cop) && wMax) { const won = wMax * 8000; G().quests?.addWon?.(won); save.escapes = (save.escapes || 0) + 1; store(); toast(`🚨 경찰을 따돌렸습니다! 최고 ★${wMax}, +${won.toLocaleString()}원`); }
      wMax = 0;
    }
    wPrev = L;
  }

  // ---- 도색소 (운전 중 P): 3,000원에 차 색을 바꾸고, 근처에 경찰이 없으면 수배를 지운다 ----
  const PAINT = [0xc8102e, 0x0b3d91, 0x111111, 0xf4f4f4, 0xffc20e, 0x2e8b57, 0xff6f00, 0x6a0dad, 0x7fb3d5, 0xb8860b];
  function repaint() {
    const F = fl(), sp = curSpec(); if (st.mode !== 'drive' || !sp || abs(C.speed) > 3) { toast('🎨 차를 세운 뒤 P를 누르세요'); return; }
    const q = G().quests;
    if (q?.addWon && q.addWon(-3000) === false) { toast('🎨 도색비 3,000원이 부족합니다'); return; }
    let big = 0, body = null;
    F.root.traverse(o => { if (o.isMesh && o.material?.color && o.geometry && o !== door?.low && o !== door?.win && !cockpit?.grp.getObjectById(o.id)) { o.geometry.computeBoundingBox?.(); const b = o.geometry.boundingBox, v = b ? (b.max.x - b.min.x) * (b.max.z - b.min.z) : 0; if (v > big) { big = v; body = o; } } });
    if (!body) return;
    const col = pick(PAINT), old = body.material.color.getHex();
    F.root.traverse(o => { if (o.isMesh && !cockpit?.grp.getObjectById(o.id) && o.material?.color?.getHex?.() === old && !Array.isArray(o.material)) { if (!o.material._cjOwn) { o.material = o.material.clone(); o.material._cjOwn = 1; } o.material.color.setHex(col); } });
    const w = tr()?.wanted, cop = agents().some(a => a.police && a.active && hypot(a.motion[4] - P.x, a.motion[6] - P.z) < 150);
    if (w?.level && !cop) { w.clear(); wMax = 0; wPrev = 0; toast('🎨 새 색으로 도색! 경찰이 차를 못 알아봅니다 (-3,000원)'); }
    else toast('🎨 새 색으로 도색했습니다 (-3,000원)');
  }

  // ---- 네온 언더글로우 (운전 중 Shift+P): 2,000원, 색을 차례로 바꾸고 마지막에 끔. 가산 혼합 판 하나(조명 추가 없음) ----
  const NEON = [0xff2bd6, 0x00e5ff, 0x39ff14, 0xffe600, 0xff3b30];
  let neon = null, neonI = -1;
  // 가장자리가 부드럽게 사라지는 둥근 빛 무늬(캔버스 한 장)
  function glowTex() {
    const c = D.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 4, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  }
  function cycleNeon() {
    const F = fl(), sp = curSpec();
    if (st.mode !== 'drive' || !sp || sp.kind === 'plane' || sp.kind === 'heli') return;
    if (neonI + 1 < NEON.length) { const q = G().quests; if (q?.addWon && q.addWon(-2000) === false) { toast('💡 네온 값 2,000원이 부족합니다'); return; } }
    neonI = neonI + 1 >= NEON.length ? -1 : neonI + 1;
    if (!neon) {
      neon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ map: glowTex(), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
      neon.renderOrder = 2;
    }
    if (neonI < 0) { neon.visible = false; toast('💡 네온 끔'); return; }
    if (neon.parent !== F.root) F.root.add(neon);
    neon.scale.set(sp.width * 1.6, 1, sp.length * 1.25); neon.position.set(0, 0.06, 0); neon.material.color.setHex(NEON[neonI]); neon.visible = true;
    toast('💡 네온 언더글로우 장착 (-2,000원, Shift+P로 색 바꾸기)');
  }

  // ---- 119 출동: 구급차(환자를 가까운 병원으로), 소방차(불난 곳에 물 뿌리기) ----
  // 병원,소방서 위치는 data/seoul-emergency.json (Overture Maps places, scripts/fetch-overture-emergency.py)
  let EM = null; fetch(new URL('data/seoul-emergency.json', D.baseURI)).then(r => r.json()).then(j => { EM = j; }).catch(() => {});
  const toXZ = (lat, lon) => { const O = G().manifest?.origin; return O ? [(lon - O.lon) * O.kx, (O.lat - lat) * O.kz] : [0, 0]; };
  const nearestOf = (list, x, z) => { let b = null, bd = Infinity; for (const [n, la, lo] of list || []) { const [px, pz] = toXZ(la, lo), d = hypot(px - x, pz - z); if (d < bd) { bd = d; b = { n, x: px, z: pz, d }; } } return b; };
  const mhud = D.createElement('div');
  mhud.style.cssText = css + 'display:none;left:12px;top:118px;padding:7px 11px;border-radius:10px;background:rgba(20,22,28,.8);border:1px solid rgba(255,80,80,.6);pointer-events:none';
  D.body.appendChild(mhud);
  let em = null, emT = 4, emBlink = 0, emParts = null, emModel = null;
  function emLights(dt, on) {
    const F = fl(), m = F?.root?.children?.find?.(o => o.userData?.fleetId || o.name === F.currentId);
    if (m !== emModel) { emModel = m; emParts = m ? [m.getObjectByName('em-red'), m.getObjectByName('em-blue')] : null; }
    if (!emParts?.[0]) return;
    emBlink += dt * 7; const ph = (emBlink | 0) & 1;
    emParts[0].visible = !on || ph === 0; if (emParts[1]) emParts[1].visible = !on || ph === 1;
  }
  function fireFx(x, y, z) {
    const grp = new THREE.Group(), flames = [];
    const fm = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    const fm2 = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    const sm = new THREE.MeshBasicMaterial({ color: 0x3a3a3a, transparent: true, opacity: 0.35, depthWrite: false });
    const cone = new THREE.CylinderGeometry(0, 0.9, 3, 7).translate(0, 1.5, 0), puff = new THREE.SphereGeometry(1.2, 8, 6);
    for (let i = 0; i < 7; i++) { const f = new THREE.Mesh(cone, i % 2 ? fm2 : fm); f.position.set((random() - 0.5) * 4, 0, (random() - 0.5) * 4); f.userData.ph = random() * 9; grp.add(f); flames.push(f); }
    const smoke = []; for (let i = 0; i < 8; i++) { const p = new THREE.Mesh(puff, sm); p.userData.t = i / 8; grp.add(p); smoke.push(p); }
    const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 6, 4), new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, opacity: 0.8 }), 40); drops.count = 0; drops.frustumCulled = false; G().scene?.add(drops);
    grp.position.set(x, y, z); G().scene?.add(grp);
    return { grp, flames, smoke, drops, mats: [fm, fm2, sm, drops.material], geos: [cone, puff, drops.geometry] };
  }
  function emEnd(msg) {
    if (em?.fx) { em.fx.grp.removeFromParent(); em.fx.drops.removeFromParent(); em.fx.mats.forEach(m => m.dispose()); em.fx.geos.forEach(g2 => g2.dispose()); }
    if (em?.pax) { em.pax.removeFromParent(); em.pax.traverse(o => o.geometry?.dispose()); }
    if (em && G().map && G().map.dest === em.dest) G().map.dest = em.prevDest || null;
    em = null; mhud.style.display = 'none'; if (beacon) beacon.visible = false; if (msg) toast(msg); emT = 8;
  }
  const setDest = (x, z, label, color) => {
    beacon ||= mkBeacon(); beacon.visible = true; beacon.material.color.setHex(color); beacon.position.set(x, g.surfaceAt(x, z, C.pos.y + 60) + 30, z);
    if (!em.prevDest) em.prevDest = G().map?.dest || null; if (G().map) G().map.dest = em.dest = { x, z, label };
  };
  function stepEm(dt) {
    const id = fl()?.currentId, on = st.mode === 'drive' && (id === 'ambulance' || id === 'firetruck') && !C.raceMode;
    emLights(dt, !!em);
    if (!on) { if (em) emEnd(em.kind === 'amb' && em.onboard ? '🚑 환자를 두고 내려 이송이 취소됐습니다' : em ? '🚒 출동이 취소됐습니다' : ''); return; }
    if (em && em.kind !== (id === 'ambulance' ? 'amb' : 'fire')) emEnd();
    const spd = abs(C.speed);
    if (!em) {
      if ((emT -= dt) > 0 || taxi) return;
      const a = random() * PI * 2, R = 130 + random() * 170, r = roadNear(C.pos.x + sin(a) * R, C.pos.z + cos(a) * R, 70);
      if (!r) { emT = 2; return; }
      const lx = -r.dz, lz = r.dx, ll = hypot(lx, lz) || 1, sd = random() < 0.5 ? 1 : -1;
      if (id === 'ambulance') {
        const off = (r.w || 8) / 2 + 1.6, x = r.x + lx / ll * off * sd, z = r.z + lz / ll * off * sd, y = g.surfaceAt(x, z, C.pos.y + 5);
        const pax = makeDriver(false); pax.position.set(x, y + 0.15, z); pax.rotation.set(-1.5, random() * 6, 0, 'YXZ');
        em = { kind: 'amb', x, z, pax, t: 0, hp: 100, onboard: false };
        setDest(x, z, '응급 환자', 0xff3030);
        toast(`🚑 119 출동! ${pick(['길에서 쓰러진 시민', '자전거 사고 부상자', '계단에서 넘어진 어르신', '열사병 환자'])}이 있습니다 (빨간 기둥)`);
      } else {
        const off = (r.w || 8) / 2 + 5, x = r.x + lx / ll * off * sd, z = r.z + lz / ll * off * sd, y = g.surfaceAt(x, z, C.pos.y + 5);
        const st0 = nearestOf(EM?.fire, x, z);
        em = { kind: 'fire', x, z, y, t: 0, fire: 100, fx: fireFx(x, y, z) };
        setDest(x, z, '화재 현장', 0xff8a1a);
        toast(`🚒 화재 출동!${st0 ? ' ' + st0.n + ' 관할,' : ''} ${pick(['상가 쓰레기 더미', '주차된 오토바이', '음식점 주방 덕트', '가로수 옆 적치물'])}에 불이 났습니다 (주황 기둥)`);
      }
      return;
    }
    em.t += dt;
    if (em.kind === 'amb') {
      if (!em.onboard) {
        em.hp -= dt * 0.6;
        const d = hypot(C.pos.x - em.x, C.pos.z - em.z);
        mhud.style.display = 'block'; mhud.textContent = `🚑 환자 상태 ${Math.max(0, em.hp | 0)}%  현장까지 ${d | 0}m`;
        if (d < 10 && spd < 1.5) {
          em.load = (em.load || 0) + dt; mhud.textContent = `🚑 환자를 싣는 중... ${Math.min(100, em.load / 2 * 100 | 0)}%`;
          if (em.load >= 2) {
            const h = nearestOf(EM?.hospitals, C.pos.x, C.pos.z);
            if (!h || h.d > 6000) { emEnd('🚑 근처에 병원 정보가 없습니다'); return; }
            em.pax.visible = false; em.onboard = true; em.h = h; em.t = 0; em.limit = 30 + h.d / 9;
            setDest(h.x, h.z, h.n, 0xff3030);
            toast(`🚑 환자 탑승! ${h.n}까지 ${(h.d / 1000).toFixed(1)}km, 서둘러요`);
          }
        } else em.load = 0;
        if (em.hp <= 0 || d > 600) emEnd('🚑 다른 구급차가 먼저 도착했습니다');
        return;
      }
      em.hp -= dt * (em.t > em.limit ? 1.2 : 0.35);
      const d = hypot(C.pos.x - em.h.x, C.pos.z - em.h.z);
      mhud.textContent = `🚑 환자 상태 ${Math.max(0, em.hp | 0)}%  ${em.h.n} ${d | 0}m`;
      if (d < 35 && spd < 2) {
        const won = 15000 + Math.round(Math.max(0, em.hp) * 150 / 100) * 100;
        G().quests?.addWon?.(won); save.rescues = (save.rescues || 0) + 1; store(); dispatchEvent(new CustomEvent('koop:log', { detail: { k: 'help' } }));
        emEnd(`🏥 ${em.h.n} 도착! 환자를 무사히 이송했습니다 +${won.toLocaleString()}원 (누적 ${save.rescues}명)`);
      } else if (em.hp <= 0) emEnd('🚑 이송이 너무 늦었습니다');
      return;
    }
    // 화재: 소방차가 22m 안에 서면 사다리 끝에서 물줄기가 날아가 불을 줄인다
    const fx = em.fx, d = hypot(C.pos.x - em.x, C.pos.z - em.z), k = em.fire / 100;
    for (const f of fx.flames) { const s2 = (0.6 + 0.5 * sin(em.t * 9 + f.userData.ph) * 0.4 + 0.4) * (0.2 + 0.8 * k); f.scale.set(s2, s2 * (1 + 0.25 * sin(em.t * 13 + f.userData.ph)), s2); f.visible = k > 0.02; }
    for (const p of fx.smoke) { p.userData.t = (p.userData.t + dt * 0.18) % 1; const t = p.userData.t; p.position.set(sin(t * 7) * 1.5, 2 + t * 14, cos(t * 5) * 1.5); p.scale.setScalar((0.6 + t * 2.2) * (0.3 + 0.7 * k)); }
    let spray = false;
    if (d < 22 && spd < 1.2 && em.fire > 0) {
      spray = true; em.fire -= dt * 100 / 7;
      const F = fl(), top = F.root.localToWorld(new THREE.Vector3(0, 3.1, -2)), M = new THREE.Matrix4(); let n = 0;
      for (let i = 0; i < 40; i++) {
        const t = ((em.t * 1.6 + i / 40) % 1), px = mix(top.x, em.x, t), pz = mix(top.z, em.z, t), py = mix(top.y, em.y + 2, t) + sin(t * PI) * 4;
        M.makeTranslation(px + (random() - 0.5) * 0.3, py, pz + (random() - 0.5) * 0.3); fx.drops.setMatrixAt(n++, M);
      }
      fx.drops.count = n; fx.drops.instanceMatrix.needsUpdate = true;
    } else fx.drops.count = 0;
    mhud.style.display = 'block';
    mhud.textContent = em.fire > 0 ? `🚒 불길 ${em.fire | 0}%  ${spray ? '물 뿌리는 중!' : d < 22 ? '차를 세우면 물을 뿌립니다' : '현장까지 ' + (d | 0) + 'm'}` : '';
    if (em.fire <= 0) {
      const won = 20000 + Math.max(0, Math.round((90 - em.t) * 2)) * 100;
      G().quests?.addWon?.(won); save.fires = (save.fires || 0) + 1; store(); dispatchEvent(new CustomEvent('koop:log', { detail: { k: 'help' } }));
      emEnd(`🚒 화재 진압 완료! +${won.toLocaleString()}원 (누적 ${save.fires}건)`);
    } else if (em.t > 240 || d > 700) emEnd('🚒 다른 소방대가 불을 껐습니다');
  }

  // ---- 키 ----
  addEventListener('keydown', e => {
    if (e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement?.tagName || '')) return;
    if (e.code === 'KeyC' && st.mode !== 'fly') setFp(!fp);
    else if (e.code === 'KeyR' && st.mode === 'drive' && !C.raceMode) radioOn(station + 1);
    else if (e.code === 'KeyP' && st.mode === 'drive') { if (e.shiftKey) cycleNeon(); else repaint(); }
  });

  G().ensureUi?.()?.then?.(u => u?.addHelp?.(T.helpT, T.help));

  // F 키, 모바일 차 버튼: 근처 차를 빼앗거나 내리면 true (main.js toggleCar가 먼저 부름)
  function f() {
    if (jack || exitA) return true;
    if (st.mode === 'drive') return exitCar();
    const ag = nearest(); if (!ag || !fl()?.selectVehicle) return false;
    begin(ag); return true;
  }
  let scanT = 0, scanT2 = 0, near = null;
  // 거리 교통 생활(택시 승강장, 버스 승차, 배달 오토바이 가게 앞 정차): 같은 폴더의 번들 밖 모듈
  let street = null; import('./street-traffic.js').then(m => { street = m.createStreetTraffic(); }).catch(() => {});
  return {
    f,
    get busy() { return !!(jack || exitA); }, get fp() { return fp; }, setFp, radio: radioOn, repaint, cycleNeon, get taxi() { return taxi; }, get street() { return street; }, get em() { return em; }, get stats() { return { ...save }; },
    nearest, pushProps, avoid, get obstacles() { return obs; },
    update(dt) {
      lastDt = min(dt, 0.05);
      guardNaN();
      if (jack) { if (st.mode !== 'walk') { hideDoor(); jack = null; st.seat = null; } else stepJack(lastDt); }
      if (exitA) { if (st.mode !== 'walk') { exitA = null; hideDoor(); } else stepExit(lastDt); }
      // 빠르게 날 때(30 m/s 넘게)는 18 m마다가 아니라 0.4 초마다만 다시 모은다: 매 프레임 장면 전체를 훑어 비행 중 끊겼다.
      // 하늘에서는 몸을 밀어낼 일이 없고, 내려와 느려지면 바로 거리 조건으로 다시 모인다
      const fast = st.mode === 'fly' && st.flyVel && st.flyVel.lengthSq() > 900;
      if ((obsT -= dt) <= 0 || !fast && hypot(P.x - obsX, P.z - obsZ) > 18) { obsT = 0.4; rebuildObs(); }
      steerNpcs(lastDt);
      stepCoast(lastDt); stepNpc(lastDt);
      if (st.mode !== 'drive' && station >= 0) radioOn(-1);
      if ((scanT -= dt) <= 0) {
        scanT = 0.15; near = st.mode === 'walk' && !st.seat ? nearest() : null;
        prompt.style.display = near ? 'block' : 'none';
        if (near) prompt.textContent = (D.body.classList.contains('mb-touch') ? '' : 'F  ') + (near.police ? T.takeCop : T.take); // 터치: 키 글자 없이
      }
      guardNaN(); stepSkin(); stepFp(lastDt); stepRider();
      stepTaxi(lastDt); stepEm(lastDt); stepWanted();
      street?.update(lastDt); stepStunt(lastDt); if ((scanT2 -= dt) <= 0) { scanT2 = 0.5; syncMb(); }
      if (shake > 0) { shake = max(0, shake - dt); const k = shake * 0.25; camera.position.x += (random() - 0.5) * k; camera.position.y += (random() - 0.5) * k; }
      // 걷는 동안 실제로 밀어내는 건 onWalk(walking.js 끝)에서, 여기서는 자세 유지만
      if (MOVE.some(k => keys.has(k)) && exitA && !exitA.dive && exitA.t > exitA.dur * 0.6) exitA.t = exitA.dur;
    },
  };
}
