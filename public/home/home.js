// 우리 집 3D 실내 (Vite 번들 밖 모듈). 폰 🏠 집 앱으로 계약한 건물 안, 실제 층 높이에 아파트 한 채를 만들어 걸어 다니고 가구를 쓴다.
//   평면: 수도권 아파트에 흔한 전용 84㎡ 안팎 3베이 판상형을 단순화한 예시(추정). 남향 거실과 발코니, 북쪽 주방, 현관 단차, 욕실, 안방, 작은방, 서재.
//     층고(바닥에서 천장) 2.35m, 층간 2.9m, 방문 폭 0.92~1.16m, 높이 2.05m, 강마루 판 0.19 x 1.2m 같은 치수는 국내 공동주택 일반값이며 특정 단지의 실측이 아니다.
//   그리기: 바깥 세상을 먼저 그린 뒤 깊이만 지우고 실내 장면을 덧그린다. 창문 구멍으로 그 자리, 그 높이의 실제 도시가 보인다.
//     실내 조명(천장 등, 창으로 드는 해, 하늘빛)은 실내 장면에만 있어서 바깥 셰이더와 조명 수는 그대로다.
//   가구: 붙박이(주방, 욕실, 붙박이장)와 기본 가구는 늘 있고, 나의 생활 창에서 산 물건(게임기, 기타, 러닝머신, 고양이 캣타워, 어항 등)은 정해진 자리에 놓인다.
//   가구를 쓰면 나의 생활 욕구가 찬다: 자기, 낮잠, 요리, 식사, 샤워, 세수, 소파와 TV, 공부, 독서, 연주, 운동, 고양이와 놀기.
//   API: window.__game.home = { enter(), exit(), get active, room }
const D = globalThis.document, U = p => new URL(p, D.baseURI).href;
const { abs, min, max, sin, cos, hypot, floor, round, random, PI, atan2, sign } = Math;
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const ldJ = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

// 평면 상수 (로컬 좌표: x 동쪽, z 남쪽, y 위. 바닥 위면 y = 0)
const H = 2.35, X0 = -6, X1 = 6, Z0 = -4.5, Z1 = 4.5, ET = 0.24, IT = 0.12, FLOOR_H = 2.9;

const rnd = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;

export function homeGeometry(THREE, ITEMS, mat) {
  // ---------- 모서리가 둥근 상자 (상자를 홀수 칸으로 나눈 뒤 꼭짓점을 안쪽 상자 + 반지름 방향으로 민다) ----------
  const GC = new Map();
  function rbox(w, h, d, r = 0.008, s = 2) {
    const k = `${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)},${r},${s}`; if (GC.has(k)) return GC.get(k);
    r = min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
    let g;
    if (r < 0.003) g = new THREE.BoxGeometry(w, h, d);
    else {
      const n = s * 2 + 1, half = 0.5 / n; g = new THREE.BoxGeometry(1, 1, 1, n, n, n);
      const P = g.attributes.position, Nn = g.attributes.normal, v = new THREE.Vector3(), nv = new THREE.Vector3(), bx = w / 2 - r, by = h / 2 - r, bz = d / 2 - r;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i); nv.copy(v); nv.x -= sign(nv.x) * half; nv.y -= sign(nv.y) * half; nv.z -= sign(nv.z) * half; nv.normalize();
        P.setXYZ(i, bx * sign(v.x) + nv.x * r, by * sign(v.y) + nv.y * r, bz * sign(v.z) + nv.z * r); Nn.setXYZ(i, nv.x, nv.y, nv.z);
      }
    }
    GC.set(k, g); return g;
  }
  const cylG = (rt, rb, h, seg = 24) => { const k = `c${rt},${rb},${h},${seg}`; if (!GC.has(k)) GC.set(k, new THREE.CylinderGeometry(rt, rb, h, seg)); return GC.get(k); };
  const sphG = (seg = 16) => { const k = `s${seg}`; if (!GC.has(k)) GC.set(k, new THREE.SphereGeometry(0.5, seg, round(seg * 0.75))); return GC.get(k); };

  // ---------- 집 짓기 ----------
  function build(opt) {
    const own = new Set(opt.items), parts = {}, solid = [], walls = [], spots = [], lights = [], anim = [];
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    function put(mk, geo, x, y, z, ry = 0, col = '#ffffff', sc, rx = 0, rz = 0) {
      E.set(rx, ry, rz); Q.setFromEuler(E); (parts[mk] ||= []).push([geo, new THREE.Matrix4().compose(V.set(x, y, z), Q, sc ? S.set(...sc) : S.set(1, 1, 1)), C.set(col).getHex()]);
    }
    // 바닥 기준 상자: (x, z) 가운데, y0 바닥에서 h 높이
    const B = (mk, x, y0, z, w, h, d, col, r = 0.006, ry = 0) => put(mk, rbox(w, h, d, r), x, y0 + h / 2, z, ry, col);
    const Cy = (mk, x, y0, z, rt, rb, h, col, seg) => put(mk, cylG(rt, rb, h, seg), x, y0 + h / 2, z, 0, col);
    const Sp = (mk, x, y, z, sx, sy, sz, col, ry = 0) => put(mk, sphG(), x, y, z, ry, col, [sx, sy, sz]);
    const block = (x0, z0, x1, z1) => solid.push([min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1)]);
    const lamp = (x, y, z, col, I, dist = 0) => lights.push({ x, y, z, col, I, dist });

    // 벽: 축에 나란한 벽 하나를 구멍(문, 창)을 빼고 여러 조각으로. gaps = [[a, b, 아래턱, 위턱, 종류]]
    function wall(axis, c, a0, a1, t, gaps = [], mk = 'wall') {
      gaps = gaps.slice().sort((p, q) => p[0] - q[0]);
      const seg = (s0, s1, y0, y1) => {
        if (s1 - s0 < 0.005 || y1 - y0 < 0.005) return;
        const m = (s0 + s1) / 2, L = s1 - s0;
        if (axis === 'x') B(mk, m, y0, c, L, y1 - y0, t, '#fff', 0); else B(mk, c, y0, m, t, y1 - y0, L, '#fff', 0);
        if (y0 < 0.01) { // 벽 아래 걸레받이와 벽 위 몰딩
          if (axis === 'x') { B('trim', m, 0, c, L, 0.07, t + 0.024, '#f4f2ee', 0.002); } else B('trim', c, 0, m, t + 0.024, 0.07, L, '#f4f2ee', 0.002);
          if (axis === 'x') walls.push([s0, c - t / 2, s1, c + t / 2]); else walls.push([c - t / 2, s0, c + t / 2, s1]);
        }
        if (y1 > H - 0.01) { if (axis === 'x') B('trim', m, H - 0.045, c, L, 0.045, t + 0.03, '#f7f6f3', 0.002); else B('trim', c, H - 0.045, m, t + 0.03, 0.045, L, '#f7f6f3', 0.002); }
      };
      let p = a0;
      for (const [a, b, lo, hi, kind] of gaps) {
        seg(p, a, 0, H); seg(a, b, 0, lo); seg(a, b, hi, H + 0.001); p = b;
        if (lo > 0.01) { if (axis === 'x') walls.push([a, c - t / 2, b, c + t / 2]); else walls.push([c - t / 2, a, c + t / 2, b]); }
        if (kind === 'door') doorFrame(axis, c, a, b, hi, t);
        else if (kind) windowSet(axis, c, a, b, lo, hi, t, kind);
      }
      seg(p, a1, 0, H);
    }
    const at = (axis, c, s, off = 0) => (axis === 'x' ? [s, c + off] : [c + off, s]);
    function doorFrame(axis, c, a, b, hi, t) {
      for (const s of [a + 0.02, b - 0.02]) { const [x, z] = at(axis, c, s); B('trim', x, 0, z, axis === 'x' ? 0.04 : t + 0.03, hi, axis === 'x' ? t + 0.03 : 0.04, '#f1efe9', 0.003); }
      const [mx, mz] = at(axis, c, (a + b) / 2); B('trim', mx, hi - 0.04, mz, axis === 'x' ? b - a : t + 0.03, 0.045, axis === 'x' ? t + 0.03 : b - a, '#f1efe9', 0.003);
    }
    // 창: 흰 PVC 이중창(안쪽, 바깥쪽 미닫이 두 짝씩), 창틀, 대리석 창대. full = 바닥까지 내려오는 발코니 창
    function windowSet(axis, c, a, b, lo, hi, t, kind) {
      const w = b - a, m = (a + b) / 2, fr = 0.055;
      // 발코니는 유리문을 가운데로 모아 세탁기와 화분 앞 양쪽 통로를 연다.
      const open = lo === 0 && axis === 'x', center = open ? m - 0.25 : m;
      if (open) block(center - w / 5, c - t / 2, center + w / 5, c + t / 2);
      const frame = (off) => {
        const tt = 0.06, [x1, z1] = at(axis, c, m, off);
        const bar = (s, y0, len, hgt, along) => { const [x, z] = at(axis, c, s, off); B('trim', x, y0, z, along ? (axis === 'x' ? len : tt) : (axis === 'x' ? fr : tt), hgt, along ? (axis === 'x' ? tt : len) : (axis === 'x' ? tt : fr), '#f5f5f2', 0.004); };
        bar(m, lo, w, fr, 1); bar(m, hi - fr, w, fr, 1); bar(a + fr / 2, lo, 0, hi - lo, 0); bar(b - fr / 2, lo, 0, hi - lo, 0);
        for (const k of [-1, 1]) { // 미닫이 두 짝
          const pane = open ? w / 5 : w / 2;
          const s = center + k * pane / 2, [x, z] = at(axis, c, s, off + k * 0.018);
          bar(center + k * 0.02, lo + fr, 0, hi - lo - 2 * fr, 0);
          if (open) bar(center + k * pane, lo + fr, 0, hi - lo - 2 * fr, 0);
          put('glass', rbox(axis === 'x' ? pane - 0.04 : 0.008, hi - lo - 2 * fr - 0.02, axis === 'x' ? 0.008 : w / 2 - 0.04, 0), x, (lo + hi) / 2, z, 0, '#ffffff');
        }
        void x1; void z1;
      };
      frame(-t / 2 + 0.05); frame(t / 2 - 0.05);
      if (lo > 0.05) { const [x, z] = at(axis, c, m, 0); B('marble', x, lo - 0.02, z, axis === 'x' ? w + 0.1 : t + 0.08, 0.025, axis === 'x' ? t + 0.08 : w + 0.1, '#ece9e4', 0.004); }
      if (kind === 'full') { const [x, z] = at(axis, c, m, t / 2 + 0.03); B('metal', x, 0.95, z, axis === 'x' ? w : 0.03, 0.03, axis === 'x' ? 0.03 : w, '#c8ccd0', 0.01); }
    }
    // 방문: 열린 문짝(경첩 쪽 벽에 붙음), 레버 손잡이
    function doorLeaf(x, z, ry, w = 0.82) { B('door', x, 0.005, z, w, 2.03, 0.038, '#f4f2ec', 0.006, ry); const hx = x + cos(ry) * (w / 2 - 0.08), hz = z - sin(ry) * (w / 2 - 0.08); B('chrome', hx + sin(ry) * 0.04, 0.98, hz + cos(ry) * 0.04, 0.12, 0.02, 0.02, '#ffffff', 0.008, ry); }

    // ---- 바닥 ----
    const fl = (mk, x0, z0, x1, z1, y = 0) => B(mk, (x0 + x1) / 2, y - 0.05, (z0 + z1) / 2, x1 - x0, 0.05, z1 - z0, '#fff', 0);
    const floors = [];
    const fz = (x0, z0, x1, z1, y, mk) => { floors.push([x0, z0, x1, z1, y]); fl(mk, x0, z0, x1, z1, y); };
    let meta;
    // ===== 아파트 84㎡형 (3베이, 전용 약 84㎡) =====
    function apt84() {
    meta = { ext: [X0, X1, Z0, Z1], entry: { x: -5.15, z: -3.6, yaw: 0 }, table: { x: 0.3, z: -2.45, h: 0.735 }, envAt: [0.3, 1.4, 0.8], cat: [0.6, 0.6] };
    fz(-6, -4.5, -4.3, -2.9, -0.12, 'tileEnt'); // 현관(신발 벗는 곳, 한 단 낮음)
    fz(-4.3, -4.5, -2.0, -2.0, -0.03, 'tileBath'); // 욕실
    fz(-2.0, 3.0, 2.6, 4.5, -0.08, 'tileBal'); // 발코니
    fl('floor', -6, -2.9, -4.3, -2.0); fl('floor', -6, -2.0, -2.0, 4.5); fl('floor', -2.0, -4.5, 2.6, 3.0); fl('floor', 2.6, -4.5, 6, 4.5);
    B('marble', -5.15, -0.12, -2.92, 1.7, 0.12, 0.06, '#d9d6d0', 0.004); // 현관 턱(대리석 띠)
    // 천장(층 슬래브), 바깥 외벽
    B('ceil', 0, H, 0, 12.6, 0.2, 9.6, '#fff', 0);
    wall('x', Z0 - ET / 2, X0 - ET, X1 + ET, ET, [[-5.6, -4.7, 0, 2.1, 'door'], [0.25, 1.55, 1.05, 2.05, 'win']], 'wallW');
    wall('x', Z1 + ET / 2, X0 - ET, X1 + ET, ET, [[-5.3, -2.7, 0.45, 2.15, 'win'], [-1.95, 2.55, 0.15, 2.25, 'full'], [3.1, 5.5, 0.45, 2.15, 'win']], 'wallW');
    wall('z', X0 - ET / 2, Z0, Z1, ET, [], 'wallW');
    wall('z', X1 + ET / 2, Z0, Z1, ET, [[-3.6, -1.6, 0.9, 2.1, 'win']], 'wallW');
    // 안쪽 벽
    wall('z', -4.3, Z0, -2.0, IT, [], 'wallW'); // 현관 | 욕실
    wall('x', -2.0, -4.3, -2.0, IT, [[-3.85, -2.9, 0, 2.05, 'door']], 'wallW'); // 욕실 앞
    wall('z', -2.0, Z0, -2.0, IT, [], 'wallW'); // 욕실 | 주방
    wall('x', -0.9, X0, -2.0, IT, [[-3.1, -2.12, 0, 2.05, 'door']], 'wall'); // 복도 | 작은방
    wall('z', -2.0, -0.9, Z1, IT, [], 'wall'); // 작은방 | 거실(아트월)
    wall('z', 2.6, Z0, Z1, IT, [[-1.73, -0.72, 0, 2.05, 'door'], [-0.46, 0.54, 0, 2.05, 'door']], 'wall'); // 거실 | 서재, 안방
    wall('x', -0.6, 2.6, X1, IT, [], 'wall'); // 서재 | 안방
    // 거실 | 발코니: 바닥까지 내려오는 미닫이 유리문
    wall('x', 3.0, -2.0, 2.6, IT, [[-1.9, 2.5, 0.0, 2.2, 'win']], 'wall');
    doorLeaf(-2.45, -1.91, 0); doorLeaf(-2.12 - 0.02, -0.9 + 0.43, -PI / 2); doorLeaf(2.6 + 0.43, -0.72 - 0.02, 0); doorLeaf(2.6 + 0.49, 0.56, PI, 0.92);
    // 현관문: 짙은 철문, 디지털 도어록, 손잡이
    B('steel', -5.15, 0, Z0 - 0.02, 0.9, 2.08, 0.06, '#5d6166', 0.006); B('black', -4.87, 0.95, Z0 + 0.025, 0.07, 0.2, 0.03, '#1c1d20', 0.006); B('led', -4.87, 1.0, Z0 + 0.042, 0.04, 0.06, 0.004, '#7fd3ff', 0.001); B('chrome', -4.87, 0.9, Z0 + 0.06, 0.13, 0.02, 0.03, '#fff', 0.008);
    B('black', -4.36, 1.25, -2.6, 0.02, 0.18, 0.26, '#2a2c30', 0.006); B('led', -4.35, 1.27, -2.6, 0.004, 0.13, 0.2, '#9ec9e8', 0.001); // 월패드
    B('trim', -4.37, 1.2, -2.25, 0.015, 0.12, 0.08, '#f4f4f2', 0.004); // 스위치

    // ---- 현관: 높은 신발장(가운데 거울), 우산, 매트 ----
    B('cabW', -5.82, -0.12, -3.27, 0.36, 2.4, 2.3, '#efece6', 0.006); block(-6, -4.45, -5.62, -2.1);
    put('mirror', rbox(0.01, 1.4, 0.6, 0.002), -5.635, 1.2, -3.27, 0, '#ffffff');
    for (let i = 0; i < 4; i++) B('paint', -5.3 + i * 0.22, -0.12, -4.2 + (i % 2) * 0.1, 0.1, 0.09, 0.27, ['#222', '#e9e9e9', '#3b4b6b', '#9b6b45'][i], 0.03);
    B('rug', -5.15, -0.12, -3.3, 0.9, 0.012, 0.55, '#8b8f94', 0.004);
    spots.push({ id: 'door', x: -5.15, z: -3.9, r: 1.0, icon: '🚪', acts: ['exit', 'lights'] }, { id: 'mirror', x: -5.3, z: -3.0, r: 0.7, icon: '🪞', acts: ['dress'] });
    lamp(-5.15, H - 0.2, -3.3, '#fff2dc', 2.2);

    // ---- 욕실: 벽 타일, 세면대와 거울장, 변기, 샤워 부스나 욕조 ----
    for (const [x, z, w, d] of [[-3.15, -4.495, 2.3, 0.01], [-4.075, -2.065, 0.45, 0.01], [-2.45, -2.065, 0.9, 0.01], [-4.235, -3.25, 0.01, 2.5], [-2.065, -3.25, 0.01, 2.5]]) B('tileWall', x, -0.03, z, w, H, d, '#fff', 0);
    const tub = own.has('bath');
    if (tub) { B('porcelain', -3.45, -0.03, -4.1, 1.6, 0.55, 0.75, '#fbfbfa', 0.05); B('water', -3.45, 0.45, -4.1, 1.42, 0.02, 0.58, '#cfe9f3', 0.02); block(-4.3, -4.5, -2.6, -3.7); }
    else { B('porcelain', -3.7, -0.03, -3.95, 1.05, 0.05, 0.95, '#f2f2f0', 0.01); put('glass', rbox(0.01, 1.95, 0.9, 0), -3.17, 1.02, -4.0, 0); B('chrome', -3.17, 2.0, -4.0, 0.03, 0.03, 0.92, '#fff', 0.01); block(-4.3, -4.5, -3.15, -3.45); }
    Cy('chrome', -3.8, 1.85, -4.45, 0.012, 0.012, 0.35); put('chrome', cylG(0.09, 0.09, 0.015, 24), -3.8, 2.04, -4.33, 0, '#fff', null, PI / 2 * 0); B('chrome', -3.8, 0.95, -4.47, 0.06, 0.12, 0.04, '#fff', 0.01);
    B('cabW', -3.95, 0.45, -2.85, 0.48, 0.38, 0.75, '#f3f0ea', 0.01); B('marble', -3.95, 0.83, -2.85, 0.5, 0.03, 0.77, '#f2f0ec', 0.006); // 세면대 하부장, 상판
    put('porcelain', cylG(0.2, 0.17, 0.06, 28), -3.93, 0.84, -2.85, 0, '#ffffff', [1, 1, 0.8]); B('chrome', -4.13, 0.86, -2.85, 0.04, 0.16, 0.04, '#fff', 0.01); B('chrome', -4.07, 1.0, -2.85, 0.12, 0.02, 0.02, '#fff', 0.008);
    B('cabW', -4.17, 1.15, -2.85, 0.13, 0.75, 0.72, '#f3f0ea', 0.006); put('mirror', rbox(0.01, 0.7, 0.68, 0.002), -4.1, 1.52, -2.85, 0); block(-4.3, -3.25, -3.7, -2.45);
    // 변기(양변기): 몸통, 시트, 물탱크
    put('porcelain', cylG(0.2, 0.16, 0.38, 24), -2.3, -0.03 + 0.19, -3.05, 0, '#ffffff', [1, 1, 1.25]); put('porcelain', cylG(0.2, 0.2, 0.03, 24), -2.3, 0.37, -3.05, 0, '#ffffff', [1, 1, 1.3]); B('porcelain', -2.13, 0.33, -3.05, 0.17, 0.42, 0.45, '#ffffff', 0.03); B('chrome', -2.13, 0.77, -3.2, 0.04, 0.01, 0.06, '#fff', 0.005);
    block(-2.5, -3.35, -2.0, -2.75);
    B('chrome', -4.22, 1.3, -3.4, 0.03, 0.03, 0.55, '#fff', 0.01); B('towel', -4.2, 0.9, -3.4, 0.05, 0.45, 0.5, '#d7e4ef', 0.02); B('rug', -3.45, -0.03, -2.4, 0.7, 0.012, 0.45, '#c7d6e3', 0.01);
    spots.push({ id: 'shower', x: tub ? -3.4 : -3.7, z: tub ? -3.5 : -3.95, r: 0.85, icon: tub ? '🛁' : '🚿', acts: [tub ? 'bath' : 'shower'], at: tub ? { x: -3.45, z: -4.1, yaw: 0, h: 0.15 } : { x: -3.7, z: -3.95, yaw: PI }, steam: [-3.7, 1.6, -3.95, 0.7] }, { id: 'vanity', x: -3.55, z: -2.85, r: 0.7, icon: '🪥', acts: ['wash'], at: { x: -3.62, z: -2.85, yaw: -PI / 2 } });
    lamp(-3.15, H - 0.2, -3.25, '#ffffff', 2.4);

    // ---- 주방: 양문형 냉장고, 하부장, 인덕션, 개수대, 상부장, 후드, 타일 벽, 식탁 ----
    B('fridge', -1.5, 0, -4.12, 0.9, 1.82, 0.72, '#d9dcdf', 0.02); B('black', -1.5, 0.02, -3.755, 0.005, 1.78, 0.002, '#333', 0); // 문 사이 틈
    for (const s of [-1, 1]) B('chrome', -1.5 + s * 0.05, 0.75, -3.74, 0.02, 0.6, 0.03, '#fff', 0.008);
    B('led', -1.72, 1.25, -3.756, 0.12, 0.16, 0.002, '#bfe4ff', 0.001); block(-1.95, -4.5, -1.05, -3.7);
    B('cabW', 0.78, 0.1, -4.2, 3.55, 0.75, 0.58, '#e9e6df', 0.004); B('black', 0.78, 0, -4.16, 3.55, 0.1, 0.5, '#2a2a2a', 0); // 걸레받이(굽)
    B('counter', 0.78, 0.85, -4.19, 3.6, 0.03, 0.64, '#f0eeea', 0.004);
    for (let i = 0; i < 6; i++) B('black', -0.98 + i * 0.6, 0.12, -3.907, 0.004, 0.72, 0.004, '#555', 0); // 문짝 홈
    B('blackGlass', -0.3, 0.875, -4.18, 0.58, 0.006, 0.5, '#111', 0.004);
    const rings = [[-0.42, -4.07], [-0.18, -4.07], [-0.3, -4.3]];
    for (const [x, z] of rings) put('ringOff', cylG(0.095, 0.095, 0.002, 32), x, 0.882, z, 0, '#ffffff');
    B('metal', 1.0, 0.75, -4.2, 0.72, 0.13, 0.44, '#9aa0a5', 0.01); // 개수대(살짝 들어감)
    Cy('chrome', 1.0, 0.88, -4.43, 0.018, 0.022, 0.3); put('chrome', cylG(0.015, 0.015, 0.22, 12), 1.0, 1.17, -4.33, 0, '#fff', null, PI / 2);
    B('cabW', -0.45, 1.42, -4.33, 1.1, 0.75, 0.34, '#e9e6df', 0.004); B('cabW', 2.1, 1.42, -4.33, 0.9, 0.75, 0.34, '#e9e6df', 0.004);
    B('metal', -0.3, 1.28, -4.27, 0.62, 0.14, 0.46, '#b9bec2', 0.01); // 후드
    B('tileBack', 0.78, 0.88, -4.487, 3.6, 0.54, 0.01, '#fff', 0);
    Cy('chrome', 1.85, 0.88, -4.25, 0.08, 0.09, 0.2); put('black', cylG(0.01, 0.01, 0.1, 8), 1.93, 1.0, -4.25, 0, '#222', null, 0, PI / 3); // 주전자
    B('oak', 0.45, 0.88, -4.05, 0.4, 0.02, 0.26, '#c9a073', 0.006); // 도마
    put('leaf', sphG(), 1.4, 1.17, -4.47, 0, '#4f9a55', [0.22, 0.18, 0.08]); Cy('pot', 1.4, 1.05, -4.47, 0.06, 0.05, 0.09, '#e5dfd5');
    block(-1.05, -4.5, 2.6, -3.85);
    spots.push({ id: 'fridge', x: -1.5, z: -3.4, r: 0.7, icon: '🧊', acts: ['snack', 'water'] }, { id: 'stove', x: -0.3, z: -3.45, r: 0.75, icon: '🍳', acts: ['cook'], at: { x: -0.3, z: -3.62, yaw: PI }, steam: [-0.3, 0.95, -4.12, 0.25] }, { id: 'sink', x: 1.0, z: -3.45, r: 0.7, icon: '🚰', acts: ['dishes'], at: { x: 1.0, z: -3.62, yaw: PI } });
    // 식탁과 의자 4개, 펜던트 두 개
    B('oak', 0.3, 0.7, -2.45, 1.45, 0.035, 0.82, '#c79c6e', 0.01);
    for (const [a, b] of [[-0.6, -0.33], [0.6, -0.33], [-0.6, 0.33], [0.6, 0.33]]) B('black', 0.3 + a, 0, -2.45 + b, 0.04, 0.7, 0.04, '#2b2b2b', 0.01);
    block(-0.45, -2.88, 1.05, -2.02);
    const seats = [];
    for (const [cx, cz, yaw] of [[-0.05, -3.07, 0], [0.65, -3.07, 0], [-0.05, -1.83, PI], [0.65, -1.83, PI]]) {
      B('oak', cx, 0.43, cz, 0.44, 0.04, 0.42, '#b88a5c', 0.012); for (const [a, b] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]]) B('black', cx + a, 0, cz + b, 0.025, 0.43, 0.025, '#2b2b2b', 0.006);
      B('oak', cx, 0.47, cz - cos(yaw) * 0.19, 0.42, 0.42, 0.03, '#b88a5c', 0.01);
      seats.push({ x: cx, z: cz, yaw, h: 0.46 });
    }
    seats.forEach((s, i) => spots.push({ id: 'chair' + i, x: s.x, z: s.z, r: 0.55, icon: '🍽️', acts: ['eatHome', 'sit'], seat: s }));
    for (const dx of [-0.05, 0.65]) { put('black', cylG(0.004, 0.004, 0.75, 6), 0.3 + dx * 0 + dx - 0.3 + 0.3, H - 0.375, -2.45, 0); put('shade', cylG(0.06, 0.16, 0.18, 24), dx + 0.0, H - 0.84, -2.45, 0, '#1d1d1f'); Sp('bulb', dx, H - 0.93, -2.45, 0.07, 0.07, 0.07, '#ffe3b0'); lamp(dx, H - 0.98, -2.45, '#ffd9a8', 1.1, 4); }
    lamp(0.3, H - 0.2, -3.6, '#fff6ea', 2.6);

    // ---- 거실: 아트월, TV, 거실장, 소파, 테이블, 러그, 스탠드 에어컨, 스탠드 조명, 액자 ----
    B('marble', -1.925, 0, 0.95, 0.03, H - 0.06, 3.8, '#efece7', 0);
    put('black', rbox(0.035, 0.84, 1.46, 0.006), -1.89, 1.32, 0.95, 0); put('screen', new THREE.PlaneGeometry(1.42, 0.8), -1.87, 1.32, 0.95, PI / 2, '#ffffff');
    B('cabW', -1.73, 0, 0.95, 0.42, 0.36, 2.2, '#f1eee8', 0.01); B('oak', -1.73, 0.36, 0.95, 0.44, 0.02, 2.22, '#c79c6e', 0.006); block(-2.0, -0.2, -1.5, 2.1);
    if (own.has('console')) { B('black', -1.73, 0.38, 1.65, 0.24, 0.05, 0.28, '#1b1c22', 0.01); B('led', -1.6, 0.4, 1.65, 0.002, 0.008, 0.2, '#64d2ff', 0.001); }
    Cy('pot', -1.73, 0.38, 0.0, 0.07, 0.06, 0.14, '#efe8dc'); put('leaf', sphG(), -1.73, 0.6, 0.0, 0, '#3f8a4a', [0.26, 0.3, 0.26]);
    // 소파: 바닥 받침, 좌방석 3, 등쿠션 3, 팔걸이 2, 쿠션 2 (서쪽 TV를 봄)
    const sx = 2.1, z0 = 0.95, z1 = 2.75, sw = z1 - z0, sfc = '#9fa3a6';
    B('sofa', sx + 0.02, 0.06, (z0 + z1) / 2, 0.92, 0.2, sw, sfc, 0.04);
    for (const s of [-1, 1]) B('sofa', sx + 0.02, 0.06, (z0 + z1) / 2 + s * (sw / 2 - 0.11), 0.92, 0.55, 0.22, sfc, 0.07);
    for (let i = 0; i < 3; i++) { const cz = z0 + 0.22 + (i + 0.5) * ((sw - 0.44) / 3); B('sofa', sx - 0.06, 0.26, cz, 0.72, 0.17, (sw - 0.44) / 3 - 0.02, sfc, 0.06); B('sofa', sx + 0.36, 0.3, cz, 0.22, 0.5, (sw - 0.44) / 3 - 0.02, sfc, 0.08); }
    B('sofa', sx + 0.43, 0.06, (z0 + z1) / 2, 0.08, 0.66, sw, sfc, 0.03);
    put('cushion', rbox(0.12, 0.4, 0.4, 0.06, 3), sx + 0.17, 0.62, z0 + 0.42, 0.25, '#d9a066'); put('cushion', rbox(0.12, 0.4, 0.4, 0.06, 3), sx + 0.17, 0.62, z1 - 0.42, -0.3, '#5f7d8c');
    block(sx - 0.45, z0, sx + 0.5, z1);
    [1.35, 1.85, 2.35].forEach((z, i) => spots.push({ id: 'sofa' + i, x: sx - 0.18, z, r: 0.55, icon: '🛋️', acts: ['rest', 'tv', ...(own.has('console') ? ['console'] : [])], seat: { x: sx - 0.18, z, yaw: -PI / 2, h: 0.44 } }));
    B('oak', 0.35, 0.33, 1.85, 1.0, 0.035, 0.55, '#c49a6c', 0.01); B('oak', 0.35, 0.05, 1.85, 0.94, 0.02, 0.49, '#b88d60', 0.005); for (const [a, b] of [[-0.46, -0.23], [0.46, -0.23], [-0.46, 0.23], [0.46, 0.23]]) B('oak', 0.35 + a, 0, 1.85 + b, 0.04, 0.33, 0.04, '#b88d60', 0.008); B('paint', 0.2, 0.36, 1.8, 0.2, 0.03, 0.15, '#e9e2d0', 0.006); Cy('pot', 0.55, 0.36, 1.9, 0.045, 0.04, 0.1, '#f4f1ea'); block(-0.15, 1.57, 0.85, 2.13);
    const rugItem = own.has('rug') ? ITEMS.rug[7] : '#cbbfae';
    B('rug', 0.35, 0.0, 1.85, 2.6, 0.012, 1.9, rugItem, 0.004);
    B('cabW', -1.72, 0, 2.72, 0.34, 1.78, 0.3, '#f6f6f4', 0.05); B('black', -1.55, 1.2, 2.72, 0.005, 0.3, 0.2, '#3a3d42', 0.002); block(-1.95, 2.55, -1.5, 2.9); // 스탠드 에어컨
    Cy('black', 2.25, 0, 2.95, 0.12, 0.14, 0.02); Cy('black', 2.25, 0.02, 2.95, 0.012, 0.012, 1.45); put('shade', cylG(0.17, 0.2, 0.28, 28), 2.25, 1.55, 2.95, 0, '#efe6d6'); lamp(2.25, 1.45, 2.95, '#ffd9a8', 0.9, 4);
    if (own.has('lamp')) { Cy('chrome', 0.9, 0.36, 1.7, 0.06, 0.07, 0.02); Sp('bulb', 0.9, 0.5, 1.7, 0.16, 0.16, 0.16, '#fff1c9'); }
    put('frame', rbox(0.03, 0.6, 0.9, 0.006), 2.53, 1.55, 1.85, 0, '#2b2b2b'); put('art', new THREE.PlaneGeometry(0.82, 0.52), 2.51, 1.55, 1.85, -PI / 2, '#ffffff');
    put('frame', cylG(0.17, 0.17, 0.03, 32), -1.9, 1.95, -0.45, 0, '#f2f2f2', null, 0, PI / 2); put('black', rbox(0.006, 0.006, 0.12, 0), -1.88, 1.97, -0.45, 0.6); // 벽시계
    lamp(0.35, H - 0.2, 1.2, '#fff4e6', 3.4);
    for (const z of [0.2, 1.6]) put('led', cylG(0.06, 0.06, 0.01, 16), -1.2, H - 0.01, z, 0, '#fff6e8'); // 다운라이트

    // ---- 발코니: 세탁기와 건조기, 빨래 건조대, 화분, 바깥 창 ----
    B('fridge', 2.25, -0.08, 3.85, 0.62, 0.86, 0.62, '#eef0f1', 0.03); B('fridge', 2.25, 0.78, 3.85, 0.62, 0.86, 0.62, '#eef0f1', 0.03);
    for (const y of [0.38, 1.22]) { put('blackGlass', cylG(0.2, 0.2, 0.02, 32), 2.25, y, 3.53, 0, '#26292d', null, PI / 2); } block(1.9, 3.5, 2.6, 4.5);
    for (const dz of [-0.25, 0.25]) B('chrome', 0.4, 1.0, 3.75 + dz, 1.4, 0.012, 0.012, '#fff', 0.004);
    for (const dx of [-0.25, 0.95]) for (const dz of [-0.25, 0.25]) B('chrome', 0.4 + dx - 0.35, -0.08, 3.75 + dz, 0.015, 1.1, 0.015, '#fff', 0.004);
    for (let i = 0; i < 4; i++) B('towel', -0.1 + i * 0.32, 0.62, 3.5 + (i % 2) * 0.5, 0.22, 0.4, 0.01, ['#ffffff', '#cfe0ef', '#f3d9c9', '#d8e8d0'][i], 0.004);
    block(-0.4, 3.4, 1.2, 4.1);
    for (const [x, s] of [[-1.6, 1], [-1.2, 0.7]]) { Cy('pot', x, -0.08, 4.2, 0.13 * s, 0.1 * s, 0.26 * s, '#b8735a'); put('leaf', sphG(), x, 0.32 * s, 4.2, 0, '#4b8f4f', [0.36 * s, 0.4 * s, 0.36 * s]); }
    spots.push({ id: 'balcony', x: 1.55, z: 3.95, r: 0.45, icon: '🌤️', acts: ['air'], at: { x: 1.55, z: 4.1, yaw: 0 } }, { id: 'washer', x: 2.2, z: 3.25, r: 0.6, icon: '🧺', acts: ['laundry'], at: { x: 2.2, z: 3.3, yaw: 0 } });
    lamp(0.3, H - 0.25, 3.75, '#fff3e0', 0.8, 4);
    // 커튼: 안방, 작은방 창의 주름 커튼, 거실 유리문 옆 흰 속커튼
    const curtain = (x, z, w, h, col, mk = 'curtain') => { const g = new THREE.PlaneGeometry(w, h, 32, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, sin(p.getX(i) * 22) * 0.035); g.computeVertexNormals(); put(mk, g, x, h / 2 + 0.03, z, 0, col); };
    curtain(-4.95, 4.36, 0.75, 2.22, '#d7d0c4'); curtain(-3.05, 4.36, 0.75, 2.22, '#d7d0c4'); curtain(3.4, 4.36, 0.7, 2.22, '#b9c4cf'); curtain(5.25, 4.36, 0.7, 2.22, '#b9c4cf');
    curtain(-1.55, 2.86, 0.6, 2.26, '#ffffff', 'sheer'); curtain(2.2, 2.86, 0.6, 2.26, '#ffffff', 'sheer');
    for (const [a, b, z] of [[-5.4, -2.6, 4.4], [3.0, 5.6, 4.4], [-1.95, 2.55, 2.9]]) B('chrome', (a + b) / 2, H - 0.07, z, b - a, 0.025, 0.03, '#d8d8d8', 0.008);

    // ---- 안방: 퀸 침대(헤드보드, 매트리스, 이불, 베개), 협탁과 스탠드, 붙박이장, 화장대 ----
    const duvet = own.has('bed2') ? ITEMS.bed2[7] : '#eef0f3';
    B('wood', 5.95, 0, 2.05, 0.08, 1.05, 1.75, '#6e5240', 0.02); B('sofa', 5.88, 0.35, 2.05, 0.08, 0.62, 1.68, '#c9bfb3', 0.04);
    B('wood', 4.93, 0.08, 2.05, 2.06, 0.22, 1.62, '#6e5240', 0.02); B('linen', 4.93, 0.3, 2.05, 2.02, 0.24, 1.58, '#f7f7f5', 0.06);
    B('duvet', 4.7, 0.5, 2.05, 1.62, 0.12, 1.7, duvet, 0.06); B('duvet', 3.92, 0.2, 2.05, 0.06, 0.4, 1.7, duvet, 0.03);
    for (const dz of [-0.4, 0.4]) put('linen', rbox(0.38, 0.14, 0.62, 0.06, 3), 5.62, 0.6, 2.05 + dz, 0, '#ffffff');
    block(3.88, 1.22, 6.0, 2.88);
    for (const z of [0.95, 3.15]) { B('wood', 5.75, 0, z, 0.42, 0.5, 0.42, '#6e5240', 0.02); Cy('chrome', 5.75, 0.5, z, 0.06, 0.07, 0.02); Cy('chrome', 5.75, 0.52, z, 0.008, 0.008, 0.25); put('shade', cylG(0.09, 0.12, 0.17, 24), 5.75, 0.82, z, 0, '#f2e8d8'); lamp(5.75, 0.78, z, '#ffd2a0', 0.45, 3); block(5.54, z - 0.21, 5.96, z + 0.21); }
    B('cabW', 2.96, 0, 1.75, 0.6, H - 0.06, 2.3, '#eeebe5', 0.006); for (let i = 1; i < 4; i++) B('black', 3.262, 0.05, 0.6 + i * 0.575, 0.004, H - 0.16, 0.004, '#666', 0);
    for (let i = 0; i < 4; i++) B('chrome', 3.27, 0.85, 0.62 + i * 0.575 + 0.28 * (i % 2 ? -1 : 1) * 0.0 + (i % 2 ? 0.52 : 0.06), 0.015, 0.5, 0.015, '#fff', 0.006);
    block(2.6, 0.6, 3.27, 2.9);
    B('wood', 5.05, 0, -0.36, 1.0, 0.72, 0.42, '#7a5a45', 0.015); put('mirror', rbox(0.6, 0.85, 0.01, 0.003), 5.05, 1.25, -0.52, 0); block(4.55, -0.6, 5.55, -0.15);
    for (let i = 0; i < 3; i++) Cy('paint', 4.75 + i * 0.12, 0.72, -0.4, 0.025, 0.025, 0.09 + i * 0.03, ['#f4c2c2', '#e8e1d6', '#9b7fb0'][i], 12);
    spots.push({ id: 'bed', x: 4.6, z: 3.15, r: 0.75, icon: '🛏️', acts: ['sleep', 'nap'], lie: { x: 4.1, z: 2.05, yaw: -PI / 2, h: 0.62 } }, { id: 'wardrobe', x: 3.6, z: 1.75, r: 0.6, icon: '👔', acts: ['dress'] });
    lamp(4.3, H - 0.2, 1.9, '#fff7ee', 2.8);

    // ---- 서재: 책상과 모니터, 의자, 책장 ----
    B('oak', 5.62, 0.72, -2.6, 0.7, 0.03, 1.5, '#c9a378', 0.008); for (const dz of [-0.7, 0.7]) B('cabW', 5.62, 0, -2.6 + dz, 0.66, 0.72, 0.04, '#e8e6e1', 0.004); block(5.27, -3.35, 6.0, -1.85);
    put('black', rbox(0.03, 0.4, 0.66, 0.008), 5.82, 1.1, -2.6, 0); put('monitor', new THREE.PlaneGeometry(0.62, 0.36), 5.803, 1.1, -2.6, -PI / 2, '#ffffff'); B('black', 5.84, 0.75, -2.6, 0.12, 0.15, 0.04, '#222', 0.01);
    B('paint', 5.45, 0.75, -2.6, 0.16, 0.015, 0.44, '#2e3035', 0.004); B('paint', 5.47, 0.75, -2.22, 0.1, 0.02, 0.07, '#2e3035', 0.01);
    Cy('black', 4.95, 0, -2.6, 0.28, 0.28, 0.03, 10); Cy('chrome', 4.95, 0.03, -2.6, 0.025, 0.025, 0.4); B('sofa', 4.95, 0.43, -2.6, 0.5, 0.08, 0.5, '#3d4148', 0.03); B('sofa', 4.7, 0.5, -2.6, 0.07, 0.6, 0.46, '#3d4148', 0.03);
    spots.push({ id: 'desk', x: 4.98, z: -2.6, r: 0.6, icon: '💻', acts: ['pc', 'game'], seat: { x: 4.98, z: -2.6, yaw: PI / 2, h: 0.48 } });
    B('wood', 3.8, 0, -4.3, 1.6, 2.0, 0.34, '#7a5a45', 0.01); block(3.0, -4.5, 4.6, -4.1);
    const br = rnd(7);
    for (let r = 0; r < 5; r++) { B('wood', 3.8, 0.02 + r * 0.39, -4.3, 1.56, 0.02, 0.32, '#6a4c39', 0.002); let x = 3.05; while (x < 4.5) { const w = 0.025 + br() * 0.03, h = 0.24 + br() * 0.1; if (br() < 0.12) { x += 0.08; continue; } B('paint', x + w / 2, 0.04 + r * 0.39, -4.24, w, h, 0.2, hsl(floor(br() * 360), 25 + br() * 40, 30 + br() * 35), 0.003); x += w + 0.003; } }
    spots.push({ id: 'shelf', x: 3.8, z: -3.7, r: 0.6, icon: '📚', acts: ['read'] });
    lamp(4.3, H - 0.2, -2.6, '#ffffff', 2.4);
    put('leaf', sphG(), 2.9, 0.75, -4.2, 0, '#2f7d44', [0.5, 0.75, 0.5]); Cy('pot', 2.9, 0, -4.2, 0.17, 0.14, 0.34, '#e0dbd2'); block(2.7, -4.45, 3.1, -4.0);

    // ---- 작은방: 싱글 침대, 산 물건(러닝머신, 기타, 마이크, 이젤, 캣타워, 어항) ----
    B('oak', -5.45, 0, 0.85, 1.05, 0.3, 2.06, '#c9a378', 0.02); B('linen', -5.45, 0.3, 0.85, 1.0, 0.2, 2.0, '#fbfbf9', 0.05); B('duvet', -5.45, 0.47, 1.15, 1.04, 0.1, 1.4, own.has('bed') ? ITEMS.bed[7] : '#d9dfe6', 0.05);
    put('linen', rbox(0.6, 0.12, 0.36, 0.05, 3), -5.45, 0.56, 0.05, 0, '#ffffff'); B('oak', -5.45, 0, -0.2, 1.05, 0.85, 0.05, '#c9a378', 0.015); block(-6.0, -0.2, -4.92, 1.9);
    spots.push({ id: 'bed2', x: -4.6, z: 1.3, r: 0.6, icon: '🛌', acts: ['nap', 'read'], lie: { x: -5.45, z: 1.72, yaw: 0, h: 0.57 } });
    if (own.has('run')) { B('black', -2.55, 0, 1.6, 0.75, 0.2, 1.8, '#2b2e33', 0.02); B('paint', -2.55, 0.2, 1.65, 0.5, 0.01, 1.45, '#151618', 0.002); for (const s of [-1, 1]) B('chrome', -2.55 + s * 0.33, 0.2, 0.85, 0.03, 1.0, 0.03, '#fff', 0.01); B('black', -2.55, 1.2, 0.8, 0.7, 0.06, 0.2, '#222', 0.01); B('led', -2.55, 1.23, 0.88, 0.3, 0.04, 0.002, '#7ce0ff', 0.001); block(-2.95, 0.7, -2.15, 2.5); spots.push({ id: 'run', x: -3.2, z: 1.7, r: 0.5, icon: '🏃', acts: ['run'], stand: { x: -2.55, z: 1.7, yaw: PI, h: 0.21 } }); }
    if (own.has('guitar')) { put('wood', sphG(), -3.4, 0.38, -0.65, 0, '#c27a35', [0.36, 0.46, 0.1]); put('wood', sphG(), -3.4, 0.62, -0.65, 0, '#c27a35', [0.28, 0.32, 0.1]); B('wood', -3.4, 0.7, -0.65, 0.05, 0.55, 0.03, '#3b2a1e', 0.008); Cy('black', -3.4, 0.38, -0.6, 0.05, 0.05, 0.005); spots.push({ id: 'guitar', x: -3.4, z: -0.2, r: 0.55, icon: '🎸', acts: ['guitar'] }); }
    if (own.has('mic')) { Cy('black', -4.15, 0, -0.55, 0.14, 0.14, 0.02); Cy('black', -4.15, 0.02, -0.55, 0.01, 0.01, 1.4); Sp('chrome', -4.15, 1.47, -0.55, 0.06, 0.09, 0.06, '#cfd3d6'); spots.push({ id: 'mic', x: -4.15, z: -0.15, r: 0.5, icon: '🎤', acts: ['mic'] }); }
    if (own.has('easel')) { for (const s of [-1, 1]) B('wood', -2.9 + s * 0.22, 0, 3.9, 0.03, 1.6, 0.03, '#8a6a4b', 0.006); put('art', new THREE.PlaneGeometry(0.6, 0.45), -2.9, 1.1, 3.88, PI, '#ffffff'); spots.push({ id: 'easel', x: -2.9, z: 3.3, r: 0.6, icon: '🖼️', acts: ['art'] }); }
    if (own.has('fish')) { B('wood', -4.0, 0, 4.2, 0.8, 0.6, 0.38, '#7a5a45', 0.01); put('glass', rbox(0.7, 0.42, 0.3, 0.004), -4.0, 0.81, 4.2, 0); B('water', -4.0, 0.61, 4.2, 0.68, 0.36, 0.28, '#7cc8e8', 0.004); B('led', -4.0, 1.025, 4.2, 0.6, 0.01, 0.2, '#e6f7ff', 0.002); block(-4.4, 4.0, -3.6, 4.5); spots.push({ id: 'fish', x: -4.0, z: 3.6, r: 0.6, icon: '🐠', acts: ['watch'] }); anim.push({ k: 'fish', x: -4.0, z: 4.2 }); }
    if (own.has('cat')) { B('sofa', -5.6, 0, 3.95, 0.55, 0.05, 0.55, '#d9b48a', 0.02); Cy('rug', -5.6, 0.05, 3.95, 0.05, 0.05, 1.3, 16); B('sofa', -5.6, 0.7, 3.95, 0.45, 0.04, 0.45, '#d9b48a', 0.02); B('sofa', -5.6, 1.35, 3.95, 0.5, 0.05, 0.5, '#d9b48a', 0.02); block(-5.9, 3.65, -5.3, 4.25); anim.push({ k: 'cat' }); }
    if (own.has('monstera')) { Cy('pot', -1.45, 0, 2.15, 0.17, 0.14, 0.34, '#d8d2c8'); for (let i = 0; i < 7; i++) { const a = i * 0.9; const ly = 0.75 + (i % 3) * 0.18, lx = -1.45 + cos(a) * 0.22, lz = 2.15 + sin(a) * 0.22; put('leaf', sphG(), lx, ly, lz, -a, '#2f7d44', [0.32, 0.04, 0.22], 0, 0.35); put('leaf', cylG(0.006, 0.008, ly - 0.3, 5), (lx - 1.45) / 2, 0.3 + (ly - 0.3) / 2, (lz + 2.15) / 2, 0, '#3f6b35', null, 0, 0); } block(-1.65, 1.95, -1.25, 2.35); }
    if (own.has('plant')) { Cy('pot', 2.25, 0, -3.55, 0.1, 0.08, 0.2, '#e7e1d6'); put('leaf', sphG(), 2.25, 0.33, -3.55, 0, '#4f9a55', [0.28, 0.3, 0.28]); }
    if (own.has('shelf')) { B('wood', -5.45, 0, -0.69, 0.9, 1.2, 0.28, '#9c6b43', 0.01); for (let i = 0; i < 18; i++) B('paint', -5.83 + i * 0.045, 0.04 + (i % 2) * 0.4, -0.66, 0.035, 0.26, 0.18, hsl(i * 41 % 360, 35, 45), 0.003); }
    spots.push({ id: 'plantW', x: -1.4, z: 3.75, r: 0.55, icon: '🪴', acts: ['plant'] });
    lamp(-4.0, H - 0.2, 1.8, '#fff7ee', 2.6);
    }
    // 공통 가구: 소파(s = 1이면 등받이가 +x 쪽, 앉으면 -x를 봄), 식탁 의자, 침대, 커튼
    function sofaAt(sx, z0, z1, s, col, nSeat) {
      const sw = z1 - z0, zc = (z0 + z1) / 2, w = (sw - 0.44) / nSeat;
      B('sofa', sx + 0.02 * s, 0.06, zc, 0.92, 0.2, sw, col, 0.04);
      for (const e of [-1, 1]) B('sofa', sx + 0.02 * s, 0.06, zc + e * (sw / 2 - 0.11), 0.92, 0.55, 0.22, col, 0.07);
      for (let i = 0; i < nSeat; i++) { const cz = z0 + 0.22 + (i + 0.5) * w; B('sofa', sx - 0.06 * s, 0.26, cz, 0.72, 0.17, w - 0.02, col, 0.06); B('sofa', sx + 0.36 * s, 0.3, cz, 0.22, 0.5, w - 0.02, col, 0.08); }
      B('sofa', sx + 0.43 * s, 0.06, zc, 0.08, 0.66, sw, col, 0.03);
      put('cushion', rbox(0.12, 0.4, 0.4, 0.06, 3), sx + 0.17 * s, 0.62, z0 + 0.42, 0.25, '#d9a066'); put('cushion', rbox(0.12, 0.4, 0.4, 0.06, 3), sx + 0.17 * s, 0.62, z1 - 0.42, -0.3, '#5f7d8c');
      block(sx - 0.45, z0, sx + 0.5, z1);
      const out = [];
      for (let i = 0; i < nSeat; i++) { const z = z0 + 0.22 + (i + 0.5) * w; out.push({ x: sx - 0.18 * s, z, yaw: s > 0 ? -PI / 2 : PI / 2, h: 0.44 }); }
      return out;
    }
    function chairAt(cx, cz, yaw, col = '#b88a5c') {
      B('oak', cx, 0.43, cz, 0.44, 0.04, 0.42, col, 0.012); for (const [a, b] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]]) B('black', cx + a, 0, cz + b, 0.025, 0.43, 0.025, '#2b2b2b', 0.006);
      const bx = -sin(yaw) * 0.19, bz = -cos(yaw) * 0.19; B('oak', cx + bx, 0.47, cz + bz, abs(cos(yaw)) > 0.5 ? 0.42 : 0.03, 0.42, abs(cos(yaw)) > 0.5 ? 0.03 : 0.42, col, 0.01);
      return { x: cx, z: cz, yaw, h: 0.46 };
    }
    function tableAt(x, z, w, d, col = '#c79c6e') {
      B('oak', x, 0.7, z, w, 0.035, d, col, 0.01);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B('black', x + a * (w / 2 - 0.08), 0, z + b * (d / 2 - 0.08), 0.04, 0.7, 0.04, '#2b2b2b', 0.01);
      block(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
    }
    // 침대: 머리 쪽 방향 hd ('x+', 'x-', 'z-'), 가운데 (x, z), 너비 w, 길이 L
    function bedAt(x, z, w, L, hd, duvet, frame = '#6e5240') {
      const alongX = hd !== 'z-', sx = alongX ? L : w, sz = alongX ? w : L, sg = hd === 'x+' ? 1 : -1;
      B('wood', x, 0.08, z, sx, 0.22, sz, frame, 0.02); B('linen', x, 0.3, z, sx - 0.04, 0.24, sz - 0.04, '#f7f7f5', 0.06);
      if (alongX) {
        B('wood', x + sg * (L / 2 - 0.04), 0, z, 0.08, 1.0, w + 0.1, frame, 0.02);
        B('duvet', x - sg * L * 0.12, 0.5, z, L * 0.78, 0.12, w + 0.08, duvet, 0.06);
        for (const dz of w > 1.3 ? [-0.36, 0.36] : [0]) put('linen', rbox(0.36, 0.14, 0.58, 0.06, 3), x + sg * (L / 2 - 0.3), 0.6, z + dz, 0, '#ffffff');
      } else {
        B('wood', x, 0, z - L / 2 + 0.04, w + 0.1, 0.95, 0.08, frame, 0.02);
        B('duvet', x, 0.5, z + L * 0.12, w + 0.08, 0.12, L * 0.78, duvet, 0.06);
        put('linen', rbox(0.58, 0.14, 0.36, 0.06, 3), x, 0.6, z - L / 2 + 0.3, 0, '#ffffff');
      }
      block(x - sx / 2, z - sz / 2, x + sx / 2, z + sz / 2);
    }
    const curtainAt = (x, z, w, h, col, mk = 'curtain') => { const g = new THREE.PlaneGeometry(w, h, 32, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, sin(p.getX(i) * 22) * 0.035); g.computeVertexNormals(); put(mk, g, x, h / 2 + 0.03, z, 0, col); };
    const tvOn = (x, z, ry, w = 1.1) => { const hh = w * 0.5625; put('black', rbox(0.035, hh + 0.04, w + 0.04, 0.006), x, 1.25, z, ry); put('screen', new THREE.PlaneGeometry(w, hh), x + cos(ry) * 0.02, 1.25, z - sin(ry) * 0.02, ry + PI / 2, '#ffffff'); };
    const fridgeAt = (x, z, w, h, ry) => { B('fridge', x, 0, z, w, h, 0.68, '#d9dcdf', 0.02, ry); for (const s of [-1, 1]) B('chrome', x + s * 0.05 * cos(ry), 0.75, z + 0.35 * cos(ry) - s * 0.05 * sin(ry), 0.02, 0.55, 0.03, '#fff', 0.008, ry); };

    // ===== 오피스텔 원룸 (전용 약 26㎡: 3.8 x 6.8 m, 흔한 일자형 주방과 욕실 붙은 구조, 추정) =====
    function studio() {
      const A = -1.9, Bx = 1.9, N = -3.4, S = 3.4;
      meta = { ext: [A, Bx, N, S], entry: { x: -1.05, z: -2.85, yaw: 0 }, table: { x: -0.7, z: 0.9, h: 0.735 }, envAt: [0, 1.4, 1.2], cat: [0.2, 1.8] };
      fz(A, N, -0.5, -2.3, -0.1, 'tileEnt'); fz(-0.5, N, Bx, -1.6, -0.03, 'tileBath');
      fl('floor', A, -2.3, -0.5, -1.6); fl('floor', A, -1.6, Bx, S);
      B('marble', -1.2, -0.1, -2.32, 1.4, 0.1, 0.05, '#d9d6d0', 0.004);
      B('ceil', 0, H, 0, Bx - A + 0.6, 0.2, S - N + 0.6, '#fff', 0);
      wall('x', N - ET / 2, A - ET, Bx + ET, ET, [[-1.45, -0.6, 0, 2.1, 'door']], 'wallW');
      wall('x', S + ET / 2, A - ET, Bx + ET, ET, [[-1.55, 1.55, 0.5, 2.15, 'win']], 'wallW');
      wall('z', A - ET / 2, N, S, ET, [], 'wallW'); wall('z', Bx + ET / 2, N, S, ET, [], 'wallW');
      wall('z', -0.5, N, -1.6, IT, [[-2.6, -1.68, 0, 2.05, 'door']], 'wallW'); wall('x', -1.6, -0.5, Bx, IT, [], 'wallW');
      // 현관문, 신발장(거울), 월패드
      B('steel', -1.02, 0, N - 0.02, 0.85, 2.08, 0.06, '#5d6166', 0.006); B('black', -0.75, 0.95, N + 0.025, 0.07, 0.2, 0.03, '#1c1d20', 0.006); B('led', -0.75, 1.0, N + 0.042, 0.04, 0.06, 0.004, '#7fd3ff', 0.001); B('chrome', -0.75, 0.9, N + 0.06, 0.13, 0.02, 0.03, '#fff', 0.008);
      B('cabW', -1.74, -0.1, -2.9, 0.32, 2.3, 0.95, '#efece6', 0.006); put('mirror', rbox(0.01, 1.2, 0.5, 0.002), -1.575, 1.2, -2.9, 0, '#ffffff'); block(A, N, -1.56, -2.4);
      B('black', -0.56, 1.25, -2.84, 0.02, 0.18, 0.26, '#2a2c30', 0.006); B('led', -0.57, 1.27, -2.84, 0.004, 0.13, 0.2, '#9ec9e8', 0.001);
      for (let i = 0; i < 2; i++) B('paint', -1.2 + i * 0.25, -0.1, -3.1, 0.1, 0.09, 0.27, ['#222', '#e9e9e9'][i], 0.03);
      spots.push({ id: 'door', x: -1.05, z: -3.0, r: 0.6, icon: '🚪', acts: ['exit', 'lights'] }, { id: 'mirror', x: -1.3, z: -2.55, r: 0.35, icon: '🪞', acts: ['dress'] });
      lamp(-1.1, H - 0.2, -2.8, '#fff2dc', 1.8);
      // 욕실: 샤워 부스(유리), 변기, 세면대
      for (const [x, z, w, d] of [[0.7, N + 0.005, 2.4, 0.01], [0.7, -1.665, 2.4, 0.01], [-0.435, -3, 0.01, 0.8], [-0.435, -1.64, 0.01, 0.08], [1.895, -2.5, 0.01, 1.8]]) B('tileWall', x, -0.03, z, w, H, d, '#fff', 0);
      B('porcelain', 1.42, -0.03, -2.92, 0.95, 0.05, 0.95, '#f2f2f0', 0.01); put('glass', rbox(0.01, 1.95, 0.9, 0), 0.93, 1.02, -2.95, 0); block(0.93, N, Bx, -2.45);
      Cy('chrome', 1.42, 1.85, N + 0.05, 0.012, 0.012, 0.35); put('chrome', cylG(0.09, 0.09, 0.015, 24), 1.42, 2.04, N + 0.17, 0, '#fff');
      put('porcelain', cylG(0.2, 0.16, 0.38, 24), 1.55, -0.03 + 0.19, -1.98, 0, '#ffffff', [1.25, 1, 1]); put('porcelain', cylG(0.2, 0.2, 0.03, 24), 1.55, 0.37, -1.98, 0, '#ffffff', [1.3, 1, 1]); B('porcelain', 1.8, 0.33, -1.98, 0.17, 0.42, 0.45, '#ffffff', 0.03); block(1.3, -2.25, Bx, -1.7);
      B('cabW', 0.0, 0.45, -3.14, 0.75, 0.38, 0.48, '#f3f0ea', 0.01); B('marble', 0.0, 0.83, -3.14, 0.77, 0.03, 0.5, '#f2f0ec', 0.006); put('porcelain', cylG(0.19, 0.16, 0.06, 28), 0.0, 0.84, -3.12, 0, '#ffffff', [1, 1, 0.8]);
      B('chrome', 0.0, 0.86, -3.33, 0.04, 0.16, 0.04, '#fff', 0.01); put('mirror', rbox(0.66, 0.7, 0.01, 0.002), 0.0, 1.5, N + 0.02, 0); block(-0.4, N, 0.4, -2.88);
      B('towel', -0.38, 0.9, -2.91, 0.05, 0.45, 0.45, '#d7e4ef', 0.02);
      spots.push({ id: 'shower', x: 1.2, z: -2.55, r: 0.5, icon: '🚿', acts: ['shower'], at: { x: 1.42, z: -2.92, yaw: PI }, steam: [1.42, 1.6, -2.92, 0.6] }, { id: 'vanity', x: 0.0, z: -2.5, r: 0.45, icon: '🪥', acts: ['wash'], at: { x: 0.0, z: -2.62, yaw: PI } });
      lamp(0.7, H - 0.2, -2.5, '#ffffff', 2.0);
      // 일자형 주방(서쪽 벽): 붙박이 냉장고, 개수대, 빌트인 드럼 세탁기, 2구 인덕션, 상부장
      B('cabW', -1.62, 0, -1.9, 0.6, 2.2, 0.62, '#e9e6df', 0.004); B('chrome', -1.31, 0.75, -1.72, 0.03, 0.55, 0.02, '#fff', 0.008); B('black', -1.315, 0.02, -1.9, 0.002, 2.1, 0.004, '#555', 0);
      B('cabW', -1.62, 0.1, -0.8, 0.58, 0.75, 1.6, '#e9e6df', 0.004); B('black', -1.6, 0, -0.8, 0.5, 0.1, 1.6, '#2a2a2a', 0); B('counter', -1.6, 0.85, -0.8, 0.64, 0.03, 1.62, '#f0eeea', 0.004);
      B('metal', -1.62, 0.75, -1.25, 0.44, 0.13, 0.5, '#9aa0a5', 0.01); Cy('chrome', -1.84, 0.88, -1.25, 0.018, 0.022, 0.28);
      put('blackGlass', cylG(0.17, 0.17, 0.02, 32), -1.305, 0.42, -0.72, 0, '#26292d', null, 0, PI / 2); B('fridge', -1.33, 0.1, -0.72, 0.02, 0.62, 0.56, '#eceeef', 0.004);
      B('blackGlass', -1.6, 0.875, -0.25, 0.5, 0.006, 0.58, '#111', 0.004); for (const z of [-0.39, -0.11]) put('ringOff', cylG(0.09, 0.09, 0.002, 32), -1.62, 0.882, z, 0, '#ffffff');
      B('cabW', -1.73, 1.45, -0.8, 0.34, 0.72, 1.6, '#e9e6df', 0.004); B('metal', -1.7, 1.3, -0.25, 0.42, 0.12, 0.56, '#b9bec2', 0.01); B('tileBack', -1.895, 0.88, -0.8, 0.01, 0.56, 1.6, '#fff', 0);
      block(A, -2.2, -1.3, 0.0);
      spots.push({ id: 'fridge', x: -0.95, z: -1.9, r: 0.32, icon: '🧊', acts: ['snack', 'water'], at: { x: -0.95, z: -1.9, yaw: -PI / 2 } },
        { id: 'sink', x: -0.95, z: -1.3, r: 0.28, icon: '🚰', acts: ['dishes'], at: { x: -1.02, z: -1.25, yaw: -PI / 2 } },
        { id: 'washer', x: -0.95, z: -0.77, r: 0.25, icon: '🧺', acts: ['laundry'], at: { x: -1.02, z: -0.72, yaw: -PI / 2 } },
        { id: 'stove', x: -0.95, z: -0.25, r: 0.3, icon: '🍳', acts: ['cook'], at: { x: -1.02, z: -0.25, yaw: -PI / 2 }, steam: [-1.62, 0.95, -0.25, 0.25] });
      lamp(-1.0, H - 0.2, -1.0, '#fff6ea', 2.2);
      // 2인 식탁
      tableAt(-0.7, 0.9, 0.7, 0.7); const s0 = chairAt(-0.7, 0.42, 0), s1 = chairAt(-0.7, 1.38, PI);
      [s0, s1].forEach((s, i) => spots.push({ id: 'chair' + i, x: s.x, z: s.z, r: 0.35, icon: '🍽️', acts: ['eatHome', 'sit'], seat: s }));
      put('black', cylG(0.004, 0.004, 0.75, 6), -0.7, H - 0.375, 0.9, 0); put('shade', cylG(0.06, 0.16, 0.18, 24), -0.7, H - 0.84, 0.9, 0, '#1d1d1f'); Sp('bulb', -0.7, H - 0.93, 0.9, 0.07, 0.07, 0.07, '#ffe3b0'); lamp(-0.7, H - 0.98, 0.9, '#ffd9a8', 1.0, 4);
      // 붙박이장(동쪽 벽), 슈퍼싱글 침대, 벽걸이 TV와 낮은 장
      B('cabW', 1.6, 0, -0.55, 0.6, H - 0.06, 1.9, '#eeebe5', 0.006); for (let i = 1; i < 3; i++) B('black', 1.298, 0.05, -1.5 + i * 0.633, 0.004, H - 0.16, 0.004, '#666', 0); block(1.3, -1.5, Bx, 0.4);
      const duvet = own.has('bed2') ? ITEMS.bed2[7] : own.has('bed') ? ITEMS.bed[7] : '#eef0f3';
      bedAt(1.35, 1.6, 1.1, 2.0, 'z-', duvet, '#c9a378');
      tvOn(-1.87, 1.8, 0, 0.97); B('cabW', -1.7, 0, 1.8, 0.38, 0.4, 1.2, '#f1eee8', 0.01); B('oak', -1.7, 0.4, 1.8, 0.4, 0.02, 1.22, '#c79c6e', 0.006); block(A, 1.2, -1.5, 2.4);
      if (own.has('console')) { B('black', -1.7, 0.42, 2.2, 0.24, 0.05, 0.28, '#1b1c22', 0.01); B('led', -1.57, 0.44, 2.2, 0.002, 0.008, 0.2, '#64d2ff', 0.001); }
      spots.push({ id: 'bed', x: 0.55, z: 2.1, r: 0.55, icon: '🛏️', acts: ['sleep', 'nap', 'tv', ...(own.has('console') ? ['console'] : []), 'read'], seat: { x: 0.92, z: 1.8, yaw: -PI / 2, h: 0.5 }, lie: { x: 1.35, z: 2.45, yaw: 0, h: 0.62 } },
        { id: 'wardrobe', x: 0.95, z: -0.55, r: 0.4, icon: '👔', acts: ['dress'] });
      // 창가 책상과 의자, 모니터, 벽 선반
      B('oak', -1.3, 0.72, 3.07, 1.2, 0.03, 0.6, '#c9a378', 0.008); for (const dx of [-0.57, 0.57]) B('cabW', -1.3 + dx, 0, 3.07, 0.04, 0.72, 0.56, '#e8e6e1', 0.004); block(A, 2.77, -0.7, S);
      put('black', rbox(0.6, 0.38, 0.03, 0.008), -1.3, 1.1, 3.25, 0); put('monitor', new THREE.PlaneGeometry(0.56, 0.33), -1.3, 1.1, 3.233, PI, '#ffffff'); B('black', -1.3, 0.75, 3.28, 0.12, 0.15, 0.04, '#222', 0.01); B('paint', -1.3, 0.75, 2.95, 0.44, 0.015, 0.16, '#2e3035', 0.004);
      Cy('black', -1.3, 0, 2.45, 0.26, 0.26, 0.03, 10); Cy('chrome', -1.3, 0.03, 2.45, 0.025, 0.025, 0.4); B('sofa', -1.3, 0.43, 2.45, 0.48, 0.08, 0.48, '#3d4148', 0.03); B('sofa', -1.3, 0.5, 2.2, 0.44, 0.58, 0.07, '#3d4148', 0.03);
      spots.push({ id: 'desk', x: -1.1, z: 2.3, r: 0.4, icon: '💻', acts: ['pc', 'game'], seat: { x: -1.3, z: 2.45, yaw: 0, h: 0.48 } });
      B('wood', -1.75, 1.55, 2.4, 0.26, 0.02, 0.9, '#7a5a45', 0.004); const br = rnd(11); for (let i = 0; i < 14; i++) B('paint', -1.75, 1.57, 2.0 + i * 0.06, 0.18, 0.2 + br() * 0.08, 0.04, hsl(floor(br() * 360), 30, 45), 0.003);
      spots.push({ id: 'window', x: 0.2, z: 3.0, r: 0.45, icon: '🌤️', acts: ['air'], at: { x: 0.2, z: 3.1, yaw: 0 } });
      curtainAt(-1.25, 3.26, 0.6, 2.2, '#ffffff', 'sheer'); curtainAt(1.25, 3.26, 0.6, 2.2, '#ffffff', 'sheer'); B('chrome', 0, H - 0.07, 3.3, 3.3, 0.025, 0.03, '#d8d8d8', 0.008);
      if (own.has('rug')) B('rug', 0.0, 0.0, 1.9, 1.0, 0.012, 1.4, ITEMS.rug[7], 0.004);
      if (own.has('lamp')) { Cy('chrome', -0.85, 0.75, 3.15, 0.05, 0.06, 0.02); Sp('bulb', -0.85, 0.88, 3.15, 0.13, 0.13, 0.13, '#fff1c9'); }
      if (own.has('plant')) { Cy('pot', -1.75, 0.75, 2.95, 0.08, 0.07, 0.15, '#e7e1d6'); put('leaf', sphG(), -1.75, 1.0, 2.95, 0, '#4f9a55', [0.22, 0.25, 0.22]); }
      if (own.has('monstera')) { Cy('pot', 1.6, 0, 3.05, 0.16, 0.13, 0.32, '#d8d2c8'); put('leaf', sphG(), 1.6, 0.85, 3.05, 0, '#2f7d44', [0.5, 0.7, 0.5]); block(1.4, 2.85, Bx, S); }
      if (own.has('guitar')) { put('wood', sphG(), -0.15, 0.38, -1.45, 0, '#c27a35', [0.36, 0.46, 0.1]); put('wood', sphG(), -0.15, 0.62, -1.45, 0, '#c27a35', [0.28, 0.32, 0.1]); B('wood', -0.15, 0.7, -1.45, 0.05, 0.55, 0.03, '#3b2a1e', 0.008); spots.push({ id: 'guitar', x: -0.15, z: -1.0, r: 0.3, icon: '🎸', acts: ['guitar'] }); }
      if (own.has('cat')) anim.push({ k: 'cat' });
      spots.push({ id: 'plantW', x: 0.6, z: 3.0, r: 0.2, icon: '🪴', acts: ['plant'] });
      lamp(0.2, H - 0.2, 1.2, '#fff4e6', 3.0); for (const z of [0.0, 2.4]) put('led', cylG(0.06, 0.06, 0.01, 16), 0.5, H - 0.01, z, 0, '#fff6e8');
      B('cabW', 0.4, H - 0.36, -1.39, 0.9, 0.28, 0.28, '#f6f6f4', 0.03); B('black', 0.4, H - 0.33, -1.245, 0.8, 0.03, 0.01, '#3a3d42', 0.002); // 벽걸이 에어컨
    }

    // ===== 투룸: 빌라(다세대, 8.8 x 6.2 m)와 아파트 59㎡형(9.6 x 6.2 m에 발코니), 추정 =====
    function twoRoom(big) {
      const e = big ? 0.8 : 0, A = -4.2, Bx = 4.6 + e, N = -3.1, S = 3.1, Sb = big ? S + 1.3 : S, M = 1.8 + e; // M = 작은방 서쪽 벽
      meta = { ext: [A, Bx, N, Sb], entry: { x: -1.44, z: -2.6, yaw: 0 }, table: { x: 0.4 + e / 2, z: -1.15, h: 0.735 }, envAt: [0.4, 1.4, 0.8], cat: [0.4, 0.8] };
      fz(-2.2, N, -1.0, -2.0, -0.1, 'tileEnt'); fz(A, N, -2.2, -0.9, -0.03, 'tileBath');
      if (big) fz(-0.9, S, M - 0.1, Sb, -0.08, 'tileBal');
      fl('floor', -2.2, -2.0, -1.0, -0.9); fl('floor', A, -0.9, -1.0, S); fl('floor', -1.0, N, Bx, S);
      B('marble', -1.6, -0.1, -2.02, 1.2, 0.1, 0.05, '#d9d6d0', 0.004);
      B('ceil', (A + Bx) / 2, H, (N + Sb) / 2, Bx - A + 0.6, 0.2, Sb - N + 0.6, '#fff', 0);
      wall('x', N - ET / 2, A - ET, Bx + ET, ET, [[-2.05, -1.15, 0, 2.1, 'door'], [1.0, 2.0, 1.05, 2.05, 'win']], 'wallW');
      const lw = [-0.75, M - 0.25];
      if (big) {
        wall('x', S + ET / 2, A - ET, Bx + ET, ET, [[-3.8, -1.6, 0.45, 2.15, 'win'], [-1.0, M, 0, 2.2, 'win'], [M + 0.4, Bx - 0.4, 0.45, 2.15, 'win']], 'wallW');
        wall('x', Sb + ET / 2, -1.0 - ET, M + ET, ET, [[-0.8, M - 0.2, 0.15, 2.25, 'full']], 'wallW'); wall('z', -1.0 - ET / 2, S, Sb, ET, [], 'wallW'); wall('z', M + ET / 2, S, Sb, ET, [], 'wallW');
      } else wall('x', S + ET / 2, A - ET, Bx + ET, ET, [[-3.8, -1.6, 0.45, 2.15, 'win'], [lw[0], lw[1], 0.3, 2.2, 'win'], [M + 0.4, Bx - 0.4, 0.45, 2.15, 'win']], 'wallW');
      wall('z', A - ET / 2, N, S, ET, [], 'wallW'); wall('z', Bx + ET / 2, N, S, ET, [], 'wallW');
      wall('z', -2.2, N, -0.9, IT, [[-2.1, -1.12, 0, 2.05, 'door']], 'wallW'); wall('x', -0.9, A, -1.0, IT, [[-2.08, -1.08, 0, 2.05, 'door']], 'wall');
      wall('z', -1.0, -0.9, S, IT, [], 'wall'); wall('z', M, -1.1, S, IT, [[-0.64, 0.52, 0, 2.05, 'door']], 'wall'); wall('x', -1.1, M, Bx, IT, [], 'wall');
      doorLeaf(-1.09, -0.9 + 0.5, -PI / 2, 0.94);
      // 현관
      B('steel', -1.6, 0, N - 0.02, 0.88, 2.08, 0.06, '#5d6166', 0.006); B('black', -1.3, 0.95, N + 0.025, 0.07, 0.2, 0.03, '#1c1d20', 0.006); B('led', -1.3, 1.0, N + 0.042, 0.04, 0.06, 0.004, '#7fd3ff', 0.001); B('chrome', -1.3, 0.9, N + 0.06, 0.13, 0.02, 0.03, '#fff', 0.008);
      B('cabW', -2.0, -0.1, -2.75, 0.34, 2.3, 0.7, '#efece6', 0.006); put('mirror', rbox(0.01, 1.2, 0.45, 0.002), -1.825, 1.2, -2.75, 0, '#ffffff'); block(-2.2, N, -1.82, -2.4);
      B('rug', -1.6, -0.1, -2.6, 0.8, 0.012, 0.5, '#8b8f94', 0.004);
      spots.push({ id: 'door', x: -1.5, z: -2.85, r: 0.55, icon: '🚪', acts: ['exit', 'lights'] }, { id: 'mirror', x: -1.55, z: -2.3, r: 0.3, icon: '🪞', acts: ['dress'] });
      lamp(-1.6, H - 0.2, -2.5, '#fff2dc', 1.8);
      // 욕실: 욕조나 샤워, 세면대, 변기 (빌라는 욕실에 세탁기)
      for (const [x, z, w, d] of [[-3.2, N + 0.005, 2.0, 0.01], [-3.2, -0.965, 2.0, 0.01], [A + 0.005, -2.0, 0.01, 2.2], [-2.265, -2.6, 0.01, 1.0], [-2.265, -1.01, 0.01, 0.22]]) B('tileWall', x, -0.03, z, w, H, d, '#fff', 0);
      const tub = own.has('bath');
      if (tub) { B('porcelain', -3.45, -0.03, -2.75, 1.5, 0.55, 0.7, '#fbfbfa', 0.05); B('water', -3.45, 0.45, -2.75, 1.32, 0.02, 0.54, '#cfe9f3', 0.02); block(A, N, -2.7, -2.4); }
      else { B('porcelain', -3.65, -0.03, -2.7, 1.0, 0.05, 0.8, '#f2f2f0', 0.01); put('glass', rbox(0.9, 1.95, 0.01, 0), -3.7, 1.02, -2.3, 0); block(A, N, -3.15, -2.3); }
      Cy('chrome', -3.6, 1.85, N + 0.05, 0.012, 0.012, 0.35); put('chrome', cylG(0.09, 0.09, 0.015, 24), -3.6, 2.04, N + 0.17, 0, '#fff');
      B('cabW', -3.95, 0.45, -1.75, 0.46, 0.38, 0.68, '#f3f0ea', 0.01); B('marble', -3.95, 0.83, -1.75, 0.48, 0.03, 0.7, '#f2f0ec', 0.006); put('porcelain', cylG(0.18, 0.15, 0.06, 28), -3.93, 0.84, -1.75, 0, '#ffffff', [0.85, 1, 1]); put('mirror', rbox(0.01, 0.7, 0.6, 0.002), A + 0.02, 1.5, -1.75, 0); block(A, -2.1, -3.7, -1.4);
      put('porcelain', cylG(0.2, 0.16, 0.38, 24), -2.5, -0.03 + 0.19, -2.75, 0, '#ffffff', [1, 1, 1.25]); put('porcelain', cylG(0.2, 0.2, 0.03, 24), -2.5, 0.37, -2.75, 0, '#ffffff', [1, 1, 1.3]); B('porcelain', -2.5, 0.33, -2.97, 0.45, 0.42, 0.17, '#ffffff', 0.03); block(-2.75, N, -2.2, -2.45);
      if (!big) { B('fridge', -3.9, -0.03, -1.15, 0.6, 0.85, 0.55, '#eef0f1', 0.03); put('blackGlass', cylG(0.19, 0.19, 0.02, 32), -3.595, 0.4, -1.15, 0, '#26292d', null, 0, PI / 2); block(A, -1.45, -3.58, -0.9); spots.push({ id: 'washer', x: -3.2, z: -1.15, r: 0.3, icon: '🧺', acts: ['laundry'], at: { x: -3.3, z: -1.15, yaw: -PI / 2 } }); }
      B('towel', -2.28, 1.0, -2.42, 0.05, 0.45, 0.45, '#d7e4ef', 0.02);
      spots.push({ id: 'shower', x: -3.3, z: -2.2, r: 0.5, icon: tub ? '🛁' : '🚿', acts: [tub ? 'bath' : 'shower'], at: tub ? { x: -3.45, z: -2.75, yaw: 0, h: 0.15 } : { x: -3.65, z: -2.7, yaw: PI }, steam: [-3.6, 1.6, -2.7, 0.6] },
        { id: 'vanity', x: -3.35, z: -1.75, r: 0.32, icon: '🪥', acts: ['wash'], at: { x: -3.55, z: -1.75, yaw: -PI / 2 } });
      lamp(-3.2, H - 0.2, -2.0, '#ffffff', 2.0);
      // 주방: 북쪽 벽 일자 하부장, 인덕션, 개수대(창 아래), 냉장고
      const k0 = -0.85, k1 = 2.75 + e, kc = (k0 + k1) / 2, kl = k1 - k0;
      B('cabW', kc, 0.1, -2.81, kl, 0.75, 0.58, '#e9e6df', 0.004); B('black', kc, 0, -2.77, kl, 0.1, 0.5, '#2a2a2a', 0); B('counter', kc, 0.85, -2.8, kl + 0.04, 0.03, 0.64, '#f0eeea', 0.004);
      for (let i = 1; i < kl / 0.6; i++) B('black', k0 + i * 0.6, 0.12, -2.517, 0.004, 0.72, 0.004, '#555', 0);
      B('blackGlass', 0.0, 0.875, -2.8, 0.58, 0.006, 0.5, '#111', 0.004); for (const [x, z] of [[-0.12, -2.68], [0.12, -2.68], [0.0, -2.92]]) put('ringOff', cylG(0.09, 0.09, 0.002, 32), x, 0.882, z, 0, '#ffffff');
      B('metal', 1.5, 0.75, -2.82, 0.72, 0.13, 0.44, '#9aa0a5', 0.01); Cy('chrome', 1.5, 0.88, -3.04, 0.018, 0.022, 0.3);
      B('cabW', 0.0, 1.42, -2.93, 1.4, 0.75, 0.34, '#e9e6df', 0.004); B('metal', 0.0, 1.28, -2.87, 0.62, 0.14, 0.46, '#b9bec2', 0.01); B('tileBack', kc, 0.88, -3.087, kl, 0.54, 0.01, '#fff', 0);
      fridgeAt(3.3 + e, -2.76, 0.86, 1.82, 0); B('cabW', 4.17 + e, 0, -2.8, 0.82, H - 0.06, 0.6, '#e9e6df', 0.004); block(k0, N, Bx, -2.45);
      Cy('chrome', 2.3, 0.88, -2.85, 0.08, 0.09, 0.2); put('leaf', sphG(), 1.5, 1.2, -3.05, 0, '#4f9a55', [0.2, 0.16, 0.08]);
      spots.push({ id: 'fridge', x: 3.3 + e, z: -2.1, r: 0.45, icon: '🧊', acts: ['snack', 'water'], at: { x: 3.3 + e, z: -2.15, yaw: PI } },
        { id: 'stove', x: 0.0, z: -2.15, r: 0.45, icon: '🍳', acts: ['cook'], at: { x: 0.0, z: -2.28, yaw: PI }, steam: [0.0, 0.95, -2.8, 0.25] },
        { id: 'sink', x: 1.5, z: -2.15, r: 0.45, icon: '🚰', acts: ['dishes'], at: { x: 1.5, z: -2.28, yaw: PI } });
      lamp(1.2, H - 0.2, -2.3, '#fff6ea', 2.2);
      // 식탁: 빌라 2인, 아파트 4인
      const tx = 0.4 + e / 2, seats = [];
      if (big) { tableAt(tx, -1.15, 1.3, 0.78); for (const [dx, z, y] of [[-0.33, -1.68, 0], [0.33, -1.68, 0], [-0.33, -0.62, PI], [0.33, -0.62, PI]]) seats.push(chairAt(tx + dx, z, y)); }
      else { tableAt(tx, -1.15, 0.9, 0.7); seats.push(chairAt(tx, -1.62, 0), chairAt(tx, -0.68, PI)); }
      seats.forEach((s, i) => spots.push({ id: 'chair' + i, x: s.x, z: s.z, r: 0.35, icon: '🍽️', acts: ['eatHome', 'sit'], seat: s }));
      put('black', cylG(0.004, 0.004, 0.75, 6), tx, H - 0.375, -1.15, 0); put('shade', cylG(0.06, 0.16, 0.18, 24), tx, H - 0.84, -1.15, 0, '#1d1d1f'); Sp('bulb', tx, H - 0.93, -1.15, 0.07, 0.07, 0.07, '#ffe3b0'); lamp(tx, H - 0.98, -1.15, '#ffd9a8', 1.1, 4);
      // 거실: 소파(침실 벽), 맞은편 TV(작은방 벽), 테이블, 러그, 스탠드
      const so = sofaAt(-0.55, big ? 0.55 : 0.75, big ? 2.55 : 2.45, -1, '#9fa3a6', big ? 3 : 2);
      tvOn(M - 0.1, 1.6, PI, big ? 1.22 : 1.1); B('cabW', M - 0.26, 0, 1.6, 0.36, 0.36, 1.6, '#f1eee8', 0.01); B('oak', M - 0.26, 0.36, 1.6, 0.38, 0.02, 1.62, '#c79c6e', 0.006); block(M - 0.46, 0.8, M, 2.4);
      if (own.has('console')) { B('black', M - 0.26, 0.38, 2.1, 0.24, 0.05, 0.28, '#1b1c22', 0.01); B('led', M - 0.39, 0.4, 2.1, 0.002, 0.008, 0.2, '#64d2ff', 0.001); }
      so.forEach((s, i) => spots.push({ id: 'sofa' + i, x: s.x + 0.55, z: s.z, r: 0.4, icon: '🛋️', acts: ['rest', 'tv', ...(own.has('console') ? ['console'] : [])], seat: s }));
      const ct = (-0.1 + M - 0.46) / 2; B('oak', ct, 0.33, 1.6, 0.5, 0.035, 0.9, '#c49a6c', 0.01); for (const [a, b] of [[-0.2, -0.4], [0.2, -0.4], [-0.2, 0.4], [0.2, 0.4]]) B('oak', ct + a, 0, 1.6 + b, 0.04, 0.33, 0.04, '#b88d60', 0.008); block(ct - 0.25, 1.15, ct + 0.25, 2.05);
      B('rug', ct, 0.0, 1.6, 1.5, 0.012, 2.0, own.has('rug') ? ITEMS.rug[7] : '#cbbfae', 0.004);
      put('frame', rbox(0.03, 0.55, 0.85, 0.006), -0.93, 1.6, 1.6, 0, '#2b2b2b'); put('art', new THREE.PlaneGeometry(0.78, 0.48), -0.91, 1.6, 1.6, PI / 2, '#ffffff');
      Cy('black', -0.7, 0, 2.8, 0.12, 0.14, 0.02); Cy('black', -0.7, 0.02, 2.8, 0.012, 0.012, 1.45); put('shade', cylG(0.17, 0.2, 0.28, 28), -0.7, 1.55, 2.8, 0, '#efe6d6'); lamp(-0.7, 1.45, 2.8, '#ffd9a8', 0.9, 4);
      if (big) { B('cabW', M - 0.25, 0, 2.85, 0.32, 1.78, 0.3, '#f6f6f4', 0.05); block(M - 0.42, 2.68, M, S); }
      else { B('cabW', M - 0.2, H - 0.36, 2.55, 0.28, 0.28, 0.9, '#f6f6f4', 0.03); B('black', M - 0.34, H - 0.33, 2.55, 0.01, 0.03, 0.8, '#3a3d42', 0.002); } // 벽걸이 에어컨
      lamp(ct, H - 0.2, 1.2, '#fff4e6', 3.0); for (const z of [0.2, 2.3]) put('led', cylG(0.06, 0.06, 0.01, 16), ct, H - 0.01, z, 0, '#fff6e8');
      if (big) { // 발코니: 세탁기, 건조기, 빨래 건조대, 화분
        B('fridge', M - 0.45, -0.08, Sb - 0.42, 0.62, 0.86, 0.62, '#eef0f1', 0.03); B('fridge', M - 0.45, 0.78, Sb - 0.42, 0.62, 0.86, 0.62, '#eef0f1', 0.03);
        for (const y of [0.38, 1.22]) put('blackGlass', cylG(0.2, 0.2, 0.02, 32), M - 0.45, y, Sb - 0.74, 0, '#26292d', null, PI / 2); block(M - 0.8, Sb - 0.75, M, Sb);
        for (const dz of [-0.25, 0.25]) B('chrome', 0.3, 1.0, S + 0.65 + dz, 1.2, 0.012, 0.012, '#fff', 0.004);
        for (let i = 0; i < 3; i++) B('towel', -0.1 + i * 0.32, 0.62, S + 0.4 + (i % 2) * 0.5, 0.22, 0.4, 0.01, ['#ffffff', '#cfe0ef', '#f3d9c9'][i], 0.004); block(-0.35, S + 0.3, 0.95, S + 1.0);
        Cy('pot', -0.6, -0.08, Sb - 0.3, 0.13, 0.1, 0.26, '#b8735a'); put('leaf', sphG(), -0.6, 0.32, Sb - 0.3, 0, '#4b8f4f', [0.36, 0.4, 0.36]);
        spots.push({ id: 'balcony', x: 1.3, z: Sb - 0.4, r: 0.5, icon: '🌤️', acts: ['air'], at: { x: 1.3, z: Sb - 0.3, yaw: 0 } }, { id: 'washer', x: M - 0.45, z: Sb - 1.0, r: 0.35, icon: '🧺', acts: ['laundry'], at: { x: M - 0.45, z: Sb - 0.95, yaw: 0 } });
        lamp(0.4, H - 0.25, S + 0.65, '#fff3e0', 0.8, 4);
        curtainAt(-0.65, S - 0.12, 0.55, 2.24, '#ffffff', 'sheer'); curtainAt(M - 0.35, S - 0.12, 0.55, 2.24, '#ffffff', 'sheer');
      } else {
        spots.push({ id: 'window', x: 0.5 + e, z: 2.75, r: 0.4, icon: '🌤️', acts: ['air'], at: { x: 0.5 + e, z: 2.85, yaw: 0 } });
        curtainAt(lw[0] + 0.3, S - 0.12, 0.55, 2.22, '#ffffff', 'sheer'); curtainAt(lw[1] - 0.3, S - 0.12, 0.55, 2.22, '#ffffff', 'sheer');
      }
      // 안방: 더블이나 퀸 침대(머리 서쪽), 협탁, 붙박이장
      const duvet = own.has('bed2') ? ITEMS.bed2[7] : '#eef0f3', bw = big ? 1.5 : 1.4;
      bedAt(-3.2, 1.25, bw, 2.0, 'x-', duvet);
      B('wood', -3.95, 0, 2.45, 0.42, 0.5, 0.42, '#6e5240', 0.02); put('shade', cylG(0.09, 0.12, 0.17, 24), -3.95, 0.62, 2.45, 0, '#f2e8d8'); lamp(-3.95, 0.7, 2.45, '#ffd2a0', 0.45, 3); block(-4.16, 2.24, -3.74, 2.66);
      B('cabW', -3.25, 0, -0.6, 1.85, H - 0.06, 0.58, '#eeebe5', 0.006); for (let i = 1; i < 3; i++) B('black', -4.17 + i * 0.617, 0.05, -0.305, 0.004, H - 0.16, 0.004, '#666', 0); block(A, -0.9, -2.3, -0.3);
      curtainAt(-3.25, S - 0.12, 0.7, 2.22, '#d7d0c4'); curtainAt(-2.15, S - 0.12, 0.7, 2.22, '#d7d0c4');
      spots.push({ id: 'bed', x: -1.55, z: 1.25, r: 0.5, icon: '🛏️', acts: ['sleep', 'nap'], lie: { x: -2.35, z: 1.25, yaw: PI / 2, h: 0.62 } }, { id: 'wardrobe', x: -3.2, z: 0.05, r: 0.35, icon: '👔', acts: ['dress'] });
      lamp(-2.6, H - 0.2, 1.1, '#fff7ee', 2.4);
      // 작은방: 싱글 침대(머리 북쪽), 책상(북쪽 벽), 책장
      const rx = (M + Bx) / 2, deskX = Bx - 1.15; // 문 앞 회전 공간과 침대까지 이어지는 통로를 비운다.
      bedAt(Bx - 0.52, 2.05, 1.0, 2.0, 'z-', own.has('bed') ? ITEMS.bed[7] : '#d9dfe6', '#c9a378');
      spots.push({ id: 'bed2', x: Bx - 1.35, z: 2.4, r: 0.45, icon: '🛌', acts: ['nap', 'read'], lie: { x: Bx - 0.52, z: 2.85, yaw: 0, h: 0.57 } });
      B('oak', deskX, 0.72, -0.75, 1.1, 0.03, 0.55, '#c9a378', 0.008); for (const dx of [-0.52, 0.52]) B('cabW', deskX + dx, 0, -0.75, 0.04, 0.72, 0.5, '#e8e6e1', 0.004); block(deskX - 0.55, -1.04, deskX + 0.55, -0.47);
      put('black', rbox(0.6, 0.38, 0.03, 0.008), deskX, 1.1, -0.93, 0); put('monitor', new THREE.PlaneGeometry(0.56, 0.33), deskX, 1.1, -0.913, 0, '#ffffff'); B('paint', deskX, 0.75, -0.6, 0.44, 0.015, 0.16, '#2e3035', 0.004);
      Cy('black', deskX, 0, -0.1, 0.26, 0.26, 0.03, 10); Cy('chrome', deskX, 0.03, -0.1, 0.025, 0.025, 0.4); B('sofa', deskX, 0.43, -0.1, 0.48, 0.08, 0.48, '#3d4148', 0.03); B('sofa', deskX, 0.5, 0.15, 0.44, 0.58, 0.07, '#3d4148', 0.03);
      block(deskX - 0.26, -0.36, deskX + 0.26, 0.19);
      spots.push({ id: 'desk', x: deskX - 0.52, z: 0.2, r: 0.45, icon: '💻', acts: ['pc', 'game'], seat: { x: deskX, z: -0.1, yaw: PI, h: 0.48 } });
      B('wood', Bx - 0.17, 0, 0.3, 0.32, 1.8, 0.9, '#7a5a45', 0.01); block(Bx - 0.34, -0.15, Bx, 0.75); const br = rnd(13);
      for (let r = 0; r < 4; r++) { B('wood', Bx - 0.17, 0.02 + r * 0.44, 0.3, 0.3, 0.02, 0.86, '#6a4c39', 0.002); let z = -0.1; while (z < 0.7) { const w = 0.025 + br() * 0.03; B('paint', Bx - 0.2, 0.04 + r * 0.44, z + w / 2, 0.2, 0.22 + br() * 0.1, w, hsl(floor(br() * 360), 25 + br() * 40, 30 + br() * 35), 0.003); z += w + 0.004; } }
      spots.push({ id: 'shelf', x: Bx - 0.65, z: 0.3, r: 0.3, icon: '📚', acts: ['read'] });
      curtainAt(rx - 0.4, S - 0.12, 0.6, 2.22, '#b9c4cf'); curtainAt(rx + 0.4, S - 0.12, 0.6, 2.22, '#b9c4cf');
      lamp(rx, H - 0.2, 1.4, '#fff7ee', 2.2);
      // 산 물건 중 들어가는 것
      if (own.has('monstera')) { Cy('pot', -0.75, 0, 0.3, 0.16, 0.13, 0.32, '#d8d2c8'); put('leaf', sphG(), -0.75, 0.85, 0.3, 0, '#2f7d44', [0.5, 0.7, 0.5]); block(-0.95, 0.1, -0.55, 0.5); }
      if (own.has('plant')) { Cy('pot', tx + 0.25, 0.735, -1.15, 0.06, 0.05, 0.12, '#e7e1d6'); put('leaf', sphG(), tx + 0.25, 0.93, -1.15, 0, '#4f9a55', [0.18, 0.2, 0.18]); }
      if (own.has('lamp')) { Cy('chrome', ct, 0.36, 1.35, 0.06, 0.07, 0.02); Sp('bulb', ct, 0.5, 1.35, 0.16, 0.16, 0.16, '#fff1c9'); }
      if (own.has('guitar')) { put('wood', sphG(), M + 0.25, 0.38, 2.9, 0, '#c27a35', [0.1, 0.46, 0.36]); put('wood', sphG(), M + 0.25, 0.62, 2.9, 0, '#c27a35', [0.1, 0.32, 0.28]); spots.push({ id: 'guitar', x: M + 0.55, z: 2.75, r: 0.3, icon: '🎸', acts: ['guitar'] }); }
      if (own.has('fish')) { B('wood', -3.0, 0, 2.85, 0.7, 0.55, 0.36, '#7a5a45', 0.01); put('glass', rbox(0.6, 0.38, 0.28, 0.004), -3.0, 0.74, 2.85, 0); B('water', -3.0, 0.56, 2.85, 0.58, 0.32, 0.26, '#7cc8e8', 0.004); block(-3.35, 2.65, -2.65, S); spots.push({ id: 'fish', x: -3.0, z: 2.3, r: 0.35, icon: '🐠', acts: ['watch'] }); anim.push({ k: 'fish', x: -3.0, z: 2.85 }); }
      if (own.has('cat')) anim.push({ k: 'cat' });
      spots.push({ id: 'plantW', x: big ? -0.4 : -0.6, z: big ? S + 1.0 : 2.85, r: 0.25, icon: '🪴', acts: ['plant'] });
    }
    if (opt.type === 'studio') studio(); else if (opt.type === 'villa' || opt.type === 'apt59') twoRoom(opt.type === 'apt59'); else apt84();

    // ---- 기하 합치기: 재질마다 메시 하나 ----
    const g = new THREE.Group();
    for (const mk in parts) {
      const list = parts[mk]; let n = 0;
      const gs = list.map(([geo, m, col]) => { const ng = geo.index ? geo.toNonIndexed() : geo; n += ng.attributes.position.count; return [ng, m, col]; });
      const P = new Float32Array(n * 3), Nn = new Float32Array(n * 3), UV = new Float32Array(n * 2), CO = new Float32Array(n * 3), v = new THREE.Vector3(), nm = new THREE.Matrix3(), cc = new THREE.Color();
      let o = 0; const flatUv = /^(screen|monitor|art)$/.test(mk);
      for (const [geo, m, col] of gs) {
        nm.getNormalMatrix(m); cc.setHex(col); const p = geo.attributes.position, q = geo.attributes.normal, uv0 = geo.attributes.uv;
        for (let i = 0; i < p.count; i++, o++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m); P[o * 3] = v.x; P[o * 3 + 1] = v.y; P[o * 3 + 2] = v.z; const px = v.x, py = v.y, pz = v.z;
          v.fromBufferAttribute(q, i).applyMatrix3(nm).normalize(); Nn[o * 3] = v.x; Nn[o * 3 + 1] = v.y; Nn[o * 3 + 2] = v.z;
          const ax = abs(v.x), ay = abs(v.y), az = abs(v.z);
          if (flatUv && uv0) { UV[o * 2] = uv0.getX(i); UV[o * 2 + 1] = uv0.getY(i); } else if (ay >= ax && ay >= az) { UV[o * 2] = px; UV[o * 2 + 1] = pz; } else if (ax >= az) { UV[o * 2] = pz; UV[o * 2 + 1] = py; } else { UV[o * 2] = px; UV[o * 2 + 1] = py; }
          CO[o * 3] = cc.r; CO[o * 3 + 1] = cc.g; CO[o * 3 + 2] = cc.b;
        }
      }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.BufferAttribute(P, 3)); bg.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); bg.setAttribute('uv', new THREE.BufferAttribute(UV, 2)); bg.setAttribute('color', new THREE.BufferAttribute(CO, 3));
      bg.computeBoundingSphere();
      const mesh = new THREE.Mesh(bg, mat(mk, opt)); mesh.name = 'home-' + mk;
      const tr = mesh.material.transparent; mesh.castShadow = !tr && !/^(led|bulb|screen|monitor|floor|tile|rug|ceil)/.test(mk); mesh.receiveShadow = !/^(led|bulb|screen|monitor|glass)$/.test(mk);
      if (tr) mesh.renderOrder = 2;
      g.add(mesh);
    }
    return { group: g, solid, walls, spots, lights, floors, anim, ...meta };
  }

  return { build, cylG, sphG };
}

// 벽과 가구의 모서리를 반지름만큼 둥글게 돌아 나갈 수 있게 한다.
function overlaps(boxes, x, z, radius) {
  for (const box of boxes) {
    const dx = max(0, box[0] - x, x - box[2]), dz = max(0, box[1] - z, z - box[3]);
    if (dx * dx + dz * dz < radius * radius) return true;
  }
  return false;
}
export function homeHit(built, x, z, rr = 0.24) {
  const e = built.ext;
  return x < e[0] + rr || x > e[1] - rr || z < e[2] + rr || z > e[3] - rr ||
    overlaps(built.walls, x, z, rr) || overlaps(built.solid, x, z, rr - 0.06);
}

export async function createHome(G) {
  if (G.home) return G.home;
  const THREE = G.THREE, st = G.st;
  const LU = await fetch(U('data/life-ui.json')).then(r => r.json());
  const T = LU.home.t, USES = { ...LU.uses, ...LU.home.uses }, ITEMS = Object.fromEntries(LU.items.map(a => [a[0], a]));
  let cur = null; // 지금 들어와 있는 집

  // ---------- 텍스처 (캔버스로 그림, 파일 0) ----------
  const TX = {};
  const canvas = (w, h = w) => { const c = D.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  const tr = s => globalThis.__i18n?.tr?.(s) ?? s; // 실행 중 채우는 자리도 영어로 (게임 기본 언어)
  const mkTex = (c, mw, mh = mw) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / mw, 1 / mh); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const noise = (x, w, h, a, r) => { const d = x.getImageData(0, 0, w, h), p = d.data; for (let i = 0; i < p.length; i += 4) { const n = (r() - 0.5) * a; p[i] += n; p[i + 1] += n; p[i + 2] += n; } x.putImageData(d, 0, 0); };
  // 강마루, 장판: 0.19m 폭 판을 1.14m 길이로 엇갈려 깔고 결무늬, 옹이, 이음 홈
  function woodTex(key, base, dark, plankW = 0.19, plankL = 1.14, size = 2.28) {
    if (TX[key]) return TX[key];
    const N = 1024, [c, x] = canvas(N), r = rnd(hash(key) % 2147483646 + 1), px = N / size, bc = new THREE.Color(base), dc = new THREE.Color(dark);
    const rows = round(size / plankW), cols = round(size / plankL);
    for (let i = 0; i < rows; i++) for (let j = -1; j <= cols; j++) {
      const off = ((i * 0.37) % 1) * plankL, x0 = (j * plankL + off) * px, y0 = i * plankW * px, w = plankL * px, hh = plankW * px;
      const col = bc.clone().lerp(dc, r() * 0.7); x.fillStyle = `#${col.getHexString()}`; x.fillRect(x0, y0, w, hh);
      x.save(); x.beginPath(); x.rect(x0, y0, w, hh); x.clip();
      for (let k = 0; k < 26; k++) { // 결
        const yy = y0 + r() * hh, a = 0.04 + r() * 0.08; x.strokeStyle = `rgba(60,35,15,${a})`; x.lineWidth = 0.6 + r() * 1.4; x.beginPath(); x.moveTo(x0, yy);
        for (let s = 0; s <= 12; s++) x.lineTo(x0 + (w * s) / 12, yy + sin(s * 0.9 + k) * (1 + r() * 2.5));
        x.stroke();
      }
      if (r() < 0.25) { const kx = x0 + r() * w, ky = y0 + hh * (0.3 + r() * 0.4); const g = x.createRadialGradient(kx, ky, 0, kx, ky, 7); g.addColorStop(0, 'rgba(70,40,20,.45)'); g.addColorStop(1, 'rgba(70,40,20,0)'); x.fillStyle = g; x.fillRect(kx - 9, ky - 5, 18, 10); }
      x.restore();
      x.fillStyle = 'rgba(40,25,12,.55)'; x.fillRect(x0, y0, 1.5, hh); x.fillRect(x0, y0, w, 1.2);
    }
    noise(x, N, N, 10, r);
    return (TX[key] = mkTex(c, size));
  }
  // 타일: 가로 tw, 세로 th 미터, 줄눈 색, 얼룩 대리석 결
  function tileTex(key, size, tw, th, base, alt, grout, vein = 0) {
    if (TX[key]) return TX[key];
    const N = 1024, [c, x] = canvas(N), r = rnd(hash(key) % 2147483646 + 1), px = N / size, bc = new THREE.Color(base), ac = new THREE.Color(alt);
    x.fillStyle = grout; x.fillRect(0, 0, N, N);
    for (let i = 0; i < round(size / th); i++) for (let j = 0; j < round(size / tw); j++) {
      const col = bc.clone().lerp(ac, (i + j) % 2 && alt !== base && key.includes('check') ? 1 : r() * 0.25);
      x.fillStyle = `#${col.getHexString()}`; x.fillRect(j * tw * px + 1.5, i * th * px + 1.5, tw * px - 3, th * px - 3);
    }
    if (vein) for (let k = 0; k < 40 * vein; k++) { x.strokeStyle = `rgba(120,120,125,${0.05 + r() * 0.12})`; x.lineWidth = 0.5 + r() * 1.8; x.beginPath(); let a = r() * N, b = r() * N; x.moveTo(a, b); for (let s = 0; s < 8; s++) { a += (r() - 0.3) * 90; b += (r() - 0.5) * 60; x.lineTo(a, b); } x.stroke(); }
    noise(x, N, N, 6, r);
    return (TX[key] = mkTex(c, size));
  }
  // 실크 벽지: 바탕색에 고운 결, 고른 무늬(줄무늬, 땡땡이, 별)
  function wallTex(key, c1, c2, pat) {
    if (TX[key]) return TX[key];
    const N = 512, [c, x] = canvas(N), r = rnd(hash(key) % 2147483646 + 1);
    x.fillStyle = c1; x.fillRect(0, 0, N, N);
    x.fillStyle = c2;
    if (pat === 1) for (let i = 0; i < 8; i++) x.fillRect(i * 64, 0, 22, N);
    if (pat >= 2) for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const cx = i * 64 + (j % 2) * 32 + 16, cy = j * 64 + 16; x.beginPath(); if (pat === 3) { x.fillStyle = '#fff6b0'; x.fillRect(cx - 1.5, cy - 1.5, 3, 3); } else x.arc(cx, cy, 6, 0, 7); x.fill(); x.fillStyle = c2; }
    for (let k = 0; k < 2400; k++) { x.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.02 + r() * 0.03})`; x.fillRect(r() * N, r() * N, 1 + r() * 6, 1); }
    noise(x, N, N, 5, r);
    return (TX[key] = mkTex(c, 1));
  }
  // 천(소파, 커튼, 러그): 씨실과 날실이 보이는 고운 짜임
  function fabricTex(key, base, size = 0.25) {
    if (TX[key]) return TX[key];
    const N = 256, [c, x] = canvas(N), r = rnd(hash(key) % 2147483646 + 1);
    x.fillStyle = base; x.fillRect(0, 0, N, N);
    for (let i = 0; i < N; i += 2) { x.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.04})`; x.fillRect(0, i, N, 1); x.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.03})`; x.fillRect(i, 0, 1, N); }
    noise(x, N, N, 14, r);
    return (TX[key] = mkTex(c, size));
  }
  // 가구 나무(월넛, 오크): 길게 흐르는 결
  function grainTex(key, base, dark) {
    if (TX[key]) return TX[key];
    const N = 512, [c, x] = canvas(N), r = rnd(hash(key) % 2147483646 + 1);
    x.fillStyle = base; x.fillRect(0, 0, N, N);
    for (let k = 0; k < 90; k++) { const yy = r() * N; x.strokeStyle = dark.replace(')', `,${0.08 + r() * 0.2})`).replace('rgb', 'rgba'); x.lineWidth = 0.5 + r() * 2.5; x.beginPath(); x.moveTo(0, yy); for (let s = 0; s <= 16; s++) x.lineTo((N * s) / 16, yy + sin(s * 0.7 + k * 1.3) * (2 + r() * 4)); x.stroke(); }
    noise(x, N, N, 8, r);
    return (TX[key] = mkTex(c, 1));
  }

  const { build, cylG, sphG } = homeGeometry(THREE, ITEMS, mat);
  // ---------- 재질 ----------
  const MATS = {};
  function mat(mk, opt) {
    const key = mk === 'floor' ? 'floor' + opt.floor : mk === 'wall' ? 'wall' + opt.wall : mk;
    if (MATS[key]) return MATS[key];
    const S = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, ...o });
    const fl = LU.floors[opt.floor] || LU.floors[0], wl = LU.walls[opt.wall] || LU.walls[0];
    const m = {
      floor: () => opt.floor === 2 ? S({ map: tileTex('fl-white', 2.4, 0.6, 0.6, '#eceff3', '#e2e6eb', '#cfd3d8', 1), roughness: 0.22 })
        : opt.floor === 3 ? S({ map: tileTex('fl-check', 2.4, 0.3, 0.3, fl[1], fl[2], '#9aa0a6'), roughness: 0.35 })
        : opt.floor === 4 ? S({ map: fabricTex('fl-carpet', fl[1], 0.4), roughness: 1 })
        : S({ map: woodTex('fl-wood' + opt.floor, opt.floor === 1 ? '#b98256' : '#d7b98d', opt.floor === 1 ? '#8e5d3a' : '#b48f62'), roughness: opt.floor === 0 ? 0.42 : 0.5 }),
      wall: () => S({ map: wallTex('wl' + opt.wall, wl[1], wl[2], wl[3]), roughness: 0.92 }),
      wallW: () => S({ map: wallTex('wlw', '#f3f1ec', '#ebe8e2', 0), roughness: 0.92 }),
      ceil: () => S({ roughness: 0.95, color: '#fbfbfa', emissive: '#3a3936' }), trim: () => S({ roughness: 0.45 }), door: () => S({ roughness: 0.5 }),
      steel: () => S({ roughness: 0.55, metalness: 0.4 }), chrome: () => S({ roughness: 0.12, metalness: 1 }), metal: () => S({ roughness: 0.32, metalness: 0.9 }),
      black: () => S({ roughness: 0.45 }), blackGlass: () => S({ roughness: 0.08, metalness: 0.2 }), porcelain: () => S({ roughness: 0.12 }),
      mirror: () => new THREE.MeshStandardMaterial({ color: '#dfe6ea', roughness: 0.02, metalness: 1 }),
      glass: () => new THREE.MeshStandardMaterial({ color: '#dfeef2', roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.12, depthWrite: false }),
      water: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, transparent: true, opacity: 0.55, depthWrite: false }),
      tileEnt: () => S({ map: tileTex('t-ent', 2.4, 0.6, 0.6, '#5f6266', '#54575b', '#3e4043', 1), roughness: 0.35 }),
      tileBath: () => S({ map: tileTex('t-bath', 1.2, 0.3, 0.3, '#c9ccce', '#bec2c5', '#a9adb0'), roughness: 0.4 }),
      tileWall: () => S({ map: tileTex('t-bwall', 1.2, 0.3, 0.6, '#f1f1ef', '#e9e9e6', '#d2d3d0', 1), roughness: 0.18 }),
      tileBack: () => S({ map: tileTex('t-back', 1.2, 0.2, 0.1, '#f4f2ee', '#ebe7e0', '#d6d2cb'), roughness: 0.2 }),
      tileBal: () => S({ map: tileTex('t-bal', 1.2, 0.3, 0.3, '#c9b8a2', '#bba892', '#9e8f7d'), roughness: 0.7 }),
      marble: () => S({ map: tileTex('t-marble', 2.4, 0.6, 1.2, '#f1efea', '#e8e5df', '#d9d6d0', 3), roughness: 0.15 }),
      cabW: () => S({ roughness: 0.35 }), counter: () => S({ map: tileTex('t-quartz', 2, 2, 2, '#f2f0ec', '#efede8', '#f2f0ec', 1), roughness: 0.2 }),
      fridge: () => S({ roughness: 0.3, metalness: 0.35 }),
      oak: () => S({ map: grainTex('g-oak', '#c9a378', 'rgb(120,80,45)'), roughness: 0.55 }), wood: () => S({ map: grainTex('g-walnut', '#7a5a45', 'rgb(50,30,20)'), roughness: 0.5 }),
      sofa: () => S({ map: fabricTex('f-sofa', '#ffffff', 0.18), roughness: 1 }), cushion: () => S({ map: fabricTex('f-cush', '#ffffff', 0.12), roughness: 1 }),
      linen: () => S({ map: fabricTex('f-linen', '#ffffff', 0.3), roughness: 0.95 }), duvet: () => S({ map: fabricTex('f-duvet', '#ffffff', 0.22), roughness: 0.95 }),
      towel: () => S({ map: fabricTex('f-towel', '#ffffff', 0.08), roughness: 1 }), rug: () => S({ map: fabricTex('f-rug', '#ffffff', 0.15), roughness: 1 }),
      curtain: () => S({ map: fabricTex('f-curt', '#ffffff', 0.2), roughness: 0.95, side: THREE.DoubleSide }),
      sheer: () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
      leaf: () => S({ roughness: 0.6 }), pot: () => S({ roughness: 0.5 }), paint: () => S({ roughness: 0.6 }), frame: () => S({ roughness: 0.4 }),
      shade: () => S({ roughness: 0.8, side: THREE.DoubleSide, emissive: '#000000' }),
      led: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), bulb: () => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      ringOff: () => new THREE.MeshBasicMaterial({ color: '#2b2b2e' }),
      screen: () => new THREE.MeshBasicMaterial({ color: '#0b0c0e', toneMapped: false }), monitor: () => new THREE.MeshBasicMaterial({ color: '#0b0c0e', toneMapped: false }),
      art: () => new THREE.MeshStandardMaterial({ map: artTex(), roughness: 0.7 }),
    }[mk]?.() || S({});
    return (MATS[key] = m);
  }
  // 액자 그림: 추상 풍경(색면과 산 능선)
  function artTex() {
    if (TX.art) return TX.art;
    const [c, x] = canvas(512, 320), r = rnd(31), gr = x.createLinearGradient(0, 0, 0, 320); gr.addColorStop(0, '#f2d9c4'); gr.addColorStop(1, '#9fb7c9'); x.fillStyle = gr; x.fillRect(0, 0, 512, 320);
    for (let k = 0; k < 4; k++) { x.fillStyle = ['#6f8fa8', '#4f6f86', '#d9a17f', '#2f4a5c'][k]; x.beginPath(); x.moveTo(0, 320); let y = 150 + k * 40; for (let i = 0; i <= 16; i++) x.lineTo(i * 32, y + sin(i * 0.8 + k) * 20 + r() * 12); x.lineTo(512, 320); x.fill(); }
    x.fillStyle = '#fff3d6'; x.beginPath(); x.arc(380, 90, 28, 0, 7); x.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return (TX.art = t);
  }

  // ---------- 화면 (TV, 모니터): 켜면 캔버스 영상, 끄면 검은 화면 ----------
  const scr = { tv: null, pc: null };
  function screenTex(kind) {
    const [c, x] = canvas(256, 144), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return { c, x, t, kind, draw(time, mode) {
      if (kind === 'tv') { // 자연 다큐: 바다 위 노을, 흐르는 구름, 물결
        const sky = x.createLinearGradient(0, 0, 0, 90); sky.addColorStop(0, '#3b6fa8'); sky.addColorStop(1, '#f2b880'); x.fillStyle = sky; x.fillRect(0, 0, 256, 90);
        x.fillStyle = '#ffe2a8'; x.beginPath(); x.arc(170, 78, 14, 0, 7); x.fill();
        x.fillStyle = 'rgba(255,255,255,.75)'; for (let i = 0; i < 4; i++) { const cx = ((time * 8 + i * 80) % 300) - 30; x.beginPath(); x.ellipse(cx, 22 + i * 9, 26, 6, 0, 0, 7); x.fill(); }
        for (let y = 90; y < 144; y += 3) { x.fillStyle = `hsl(205,55%,${22 + (y - 90) * 0.25 + sin(time * 2 + y) * 4}%)`; x.fillRect(0, y, 256, 3); }
        x.fillStyle = 'rgba(255,220,160,.5)'; for (let i = 0; i < 12; i++) x.fillRect(150 + sin(time * 3 + i) * 10, 92 + i * 4, 40 - i * 2, 1.5);
        if (mode === 'game') { x.fillStyle = 'rgba(10,10,30,.85)'; x.fillRect(0, 0, 256, 144); for (let i = 0; i < 6; i++) { x.fillStyle = `hsl(${(i * 60 + time * 80) % 360},80%,60%)`; x.fillRect(((time * 60 + i * 50) % 290) - 20, 30 + i * 16, 18, 10); } x.fillStyle = '#ffd166'; x.fillRect(120 + sin(time * 4) * 60, 120, 16, 12); }
      } else { // 모니터: 공부(문서 줄), 게임(색 블록)
        x.fillStyle = mode === 'game' ? '#10131c' : '#f5f6f8'; x.fillRect(0, 0, 256, 144);
        if (mode === 'game') for (let i = 0; i < 8; i++) { x.fillStyle = `hsl(${(i * 45 + time * 90) % 360},75%,60%)`; x.fillRect(((time * 70 + i * 40) % 290) - 20, 20 + i * 14, 14, 9); }
        else { x.fillStyle = '#2f6fdd'; x.fillRect(0, 0, 256, 12); x.fillStyle = '#9aa3ad'; const s = floor(time * 3) % 20; for (let i = 0; i < 14; i++) x.fillRect(14, 20 + i * 8, 60 + ((i * 37 + s * 13) % 160), 3); }
      }
      t.needsUpdate = true;
    } };
  }

  // ---------- 장소 찾기: 집이 있는 건물, 층 ----------
  function placeHome(h) {
    const C = G.streamer?.collider, gy0 = G.heightAt(h.x, h.z);
    const roofAt = (x, z) => C?.roofAt?.(x, z, Infinity) ?? -Infinity;
    let bx = null, bz = null;
    for (let r = 0; r <= 40 && bx == null; r += 2) for (let k = 0; k < max(1, floor(r * 1.2)); k++) { const a = (k / max(1, floor(r * 1.2))) * 2 * PI, x = h.x + cos(a) * r, z = h.z + sin(a) * r; if (roofAt(x, z) > G.heightAt(x, z) + 5) { bx = x; bz = z; break; } }
    let cx = h.x, cz = h.z, top = gy0 + FLOOR_H * 3;
    if (bx != null) {
      top = roofAt(bx, bz);
      const ext = (dx, dz) => { let d = 0; while (d < 80 && roofAt(bx + dx * (d + 1), bz + dz * (d + 1)) > top - 6) d += 1; return d; };
      const e = ext(1, 0), w = ext(-1, 0), s = ext(0, 1), n = ext(0, -1);
      cx = bx + (e - w) / 2; cz = bz + (s - n) / 2;
    }
    const gy = G.heightAt(cx, cz), floors = max(1, floor((top - gy) / FLOOR_H)), fl = floors <= 2 ? 1 : 2 + (hash(h.name) % max(1, floors - 2));
    // 집 종류(추정): 이름, 건물 종류(지도 k: 1 아파트, 2 주택), 층수, 바닥 넓이로 흔한 평면 하나를 고른다
    let bk = 0, area = 0;
    if (bx != null) for (const list of C?.byChunk?.values?.() || []) for (const b of list) if (b.k && bx >= b.x0 && bx <= b.x1 && bz >= b.z0 && bz <= b.z1 && b.top >= top - 1) { bk = b.k; area = (b.x1 - b.x0) * (b.z1 - b.z0); }
    const nm = h.name || '';
    let type = /오피스텔|레지던스|스튜디오/.test(nm) ? 'studio' : /빌라|맨션|연립|다세대|하우스|주택|빌$/.test(nm) ? 'villa'
      : /아파트|\d+동$|캐슬|자이|래미안|힐스테이트|푸르지오|편한세상|아이파크|더샵|VIEW|뷰|위브|센트레빌|하이츠|팰리스|타운/i.test(nm) || bk === 1 ? 'apt'
      : bk === 2 || floors <= 5 ? 'villa' : 'studio';
    if (type === 'apt') type = area && area < 450 ? 'apt59' : area > 900 ? 'apt84' : hash(nm + 'sz') % 100 < 45 ? 'apt59' : 'apt84';
    const fy = gy + (fl - 1) * FLOOR_H + (fl > 1 ? 0.1 : 0.35);
    // 나갈 때 서는 곳: 건물 북쪽(현관 쪽) 바깥 땅
    let ex = cx, ez = cz - 4; for (let d = 4; d < 90; d += 2) { ez = cz - d; if (roofAt(ex, ez) < G.heightAt(ex, ez) + 1.5) { ez -= 1.5; break; } }
    return { cx, cz, fy, fl, floors, type, bk, area: round(area), out: { x: ex, z: ez } };
  }

  // ---------- 들어가기, 나가기, 걷기, 그리기 ----------
  const R = G.renderer, origRender = R.render;
  const fade = D.createElement('div'); fade.id = 'hm-fade'; D.body.appendChild(fade);
  const css = D.createElement('style'); css.textContent = `#hm-fade{position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .45s;z-index:60;display:flex;align-items:center;justify-content:center;color:#fff;font:600 28px system-ui}#hm-fade.on{opacity:1}
#hm-menu{position:fixed;left:50%;bottom:128px;transform:translateX(-50%);display:none;gap:8px;z-index:40;padding:10px;border-radius:18px;background:#111827e0;box-shadow:0 10px 30px #0006;backdrop-filter:blur(8px)}#hm-menu.on{display:flex}
#hm-menu button{display:flex;flex-direction:column;align-items:center;gap:3px;min-width:86px;padding:10px 8px;border:0;border-radius:12px;background:#ffffff14;color:#fff;font:600 13px system-ui;cursor:pointer}#hm-menu button:hover{background:#ffffff2e}#hm-menu button span{font-size:24px}#hm-menu button small{opacity:.65;font-weight:500}
#hm-action{position:fixed;bottom:calc(116px + var(--mb-b,0px));right:calc(12px + var(--mb-r,0px));width:132px;display:flex;flex-direction:column;align-items:center;gap:6px;z-index:41;pointer-events:none}
#hm-bar{width:100%;height:8px;border-radius:9px;background:#ffffff30;display:none;z-index:40;overflow:hidden}#hm-bar.on{display:block}#hm-bar i{display:block;height:100%;background:linear-gradient(90deg,#38bdf8,#a78bfa);width:0}#hm-up{pointer-events:auto;min-height:42px;display:none;z-index:41;padding:9px 18px;border:0;border-radius:20px;background:#111827e0;color:#fff;font:600 14px system-ui;cursor:pointer}#hm-up.on{display:block}`;
  D.head.appendChild(css);
  const menu = D.createElement('div'); menu.id = 'hm-menu'; D.body.appendChild(menu);
  const action = D.createElement('div'); action.id = 'hm-action'; D.body.appendChild(action);
  const bar = D.createElement('div'); bar.id = 'hm-bar'; bar.innerHTML = '<i></i>';
  const upB = D.createElement('button'); upB.id = 'hm-up'; upB.textContent = T.up; action.append(upB, bar);
  upB.addEventListener('click', e => { e.stopPropagation(); if (cur?.act) endAct(false); });
  let menuActs = null;
  menu.addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) { e.stopPropagation(); pickAct(+b.dataset.i); } });
  // 집 안 전용 화면(public/interact/indoor-ui.js 공용): 바깥 전용 버튼과 키를 숨기고 막고, 아래 줄에 밖으로 나가기
  const IU = await import(U('interact/indoor-ui.js'));
  const ind = IU.indoorUi({ D, cls: 'hm-in', id: 'hm-ui', active: () => !!cur, isBusy: () => !!menuActs, toast: m => G.toast?.(m), noOut: T.ui.noOut });
  const drawUi = () => ind.draw(cur ? fill(T.ui.here, { f: cur.pl.fl }) : '', [['x', T.ui.out, () => exit()], ['', T.ui.lights, () => cur && (setLights(!cur.lightsOn), envMap())], ['', T.ui.dress, () => G.avatar?.toggleWardrobe?.(true)], ['', T.ui.phone, () => { for (const t of ['keydown', 'keyup']) D.body.dispatchEvent(new KeyboardEvent(t, { code: 'KeyI', key: 'i', bubbles: true })); }]]);
  const critic = () => ind.critic(['#hm-menu', '#hm-bar', '#hm-up', '#life-pill', '.ci-prompt']);
  addEventListener('keydown', e => {
    if (!cur || !menuActs) return;
    const n = +e.key; if (n >= 1 && n <= menuActs.length) { e.preventDefault(); e.stopImmediatePropagation(); pickAct(n - 1); }
    else if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); }
  }, true);
  function openMenu(sp) {
    menuActs = sp.acts.map(k => [k, sp]);
    menu.innerHTML = menuActs.map(([k], i) => { const a = T.acts[k]; return `<button data-i=${i}><span>${a[0]}</span>${a[1]}<small>${i + 1}</small></button>`; }).join('');
    menu.classList.add('on'); D.exitPointerLock?.();
  }
  function closeMenu() { menuActs = null; menu.classList.remove('on'); }
  function pickAct(i) { const m = menuActs?.[i]; closeMenu(); if (m) doAct(m[0], m[1]); }

  // 효과음: 물(샤워), 지글지글(요리), 문 (WebAudio, 소리 파일 0)
  let snd = null;
  function noiseSnd(kind, dur) {
    try {
      const ac = (globalThis.__koopAC ||= new AudioContext()); if (ac.state === 'suspended') ac.resume();
      const len = ac.sampleRate * 2, b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (random() * 2 - 1) * (kind === 'fry' && random() < 0.002 ? 4 : 1);
      const src = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain(); src.buffer = b; src.loop = true;
      f.type = kind === 'fry' ? 'highpass' : 'lowpass'; f.frequency.value = kind === 'fry' ? 2200 : 1400; v.gain.value = 0.0001;
      v.gain.exponentialRampToValueAtTime(kind === 'fry' ? 0.05 : 0.08, ac.currentTime + 0.4); v.gain.setValueAtTime(kind === 'fry' ? 0.05 : 0.08, ac.currentTime + dur - 0.5); v.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
      src.connect(f).connect(v).connect(ac.destination); src.start(); src.stop(ac.currentTime + dur + 0.05); snd = src;
    } catch {}
  }
  function tone(seq) { try { const ac = (globalThis.__koopAC ||= new AudioContext()); for (const [f, t0, len, type = 'triangle', vol = 0.08] of seq) { const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + t0; o.type = type; o.frequency.value = f; v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + 0.02); v.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(v).connect(ac.destination); o.start(t); o.stop(t + len + 0.02); } } catch {} }

  // 생활 효과 적용 (public/life/life.js 의 apply)
  async function apply(k, label) {
    const u = USES[k]; if (!u) return;
    if (!G.life) await import(U('life/life.js')).then(m => m.createLife({})).catch(() => {});
    G.life?.apply?.(u, label);
  }

  let entering = null; // 들어가는 중 한 번 더 부르면 같은 약속을 돌려준다(집이 두 번 만들어져 그리기가 꼬이지 않게)
  function enter(opts = {}) { if (cur) return Promise.resolve(true); return (entering ||= enter0(opts).finally(() => { entering = null; })); }
  async function enter0(opts = {}) {
    if (cur) return true;
    const ph = ldJ('seoulworld-rpg.phone.v1', {}), h = ph.home; if (!h) { G.toast?.(T.noHome); return false; }
    if (st.mode !== 'walk') G.setMode?.('walk');
    const lsv = ldJ('seoulworld-rpg.life.v1', {}), room = lsv.room || {};
    fade.classList.add('on'); await new Promise(r => setTimeout(r, 480));
    const pl = placeHome(h); if (opts.type) pl.type = opts.type; const built = build({ type: pl.type, items: (room.it || []).map(o => o[0]), wall: room.w || 0, floor: room.f || 0 });
    const scene = new THREE.Scene(), O = new THREE.Vector3(pl.cx, pl.fy, pl.cz);
    built.group.position.copy(O); scene.add(built.group); built.group.updateMatrixWorld(true);
    // 조명: 천장 등(점광원), 창으로 드는 해(그림자), 하늘빛(반구광)
    const low = /lowspec|touch/.test(location.search) || D.body.classList.contains('mb-touch');
    const pls = built.lights.filter((l, i) => !low || l.I >= 2.4 || i < 4).map(l => { const p = new THREE.PointLight(l.col, 0, l.dist || 9, 2); p.position.set(O.x + l.x, O.y + l.y, O.z + l.z); p.userData.I = l.I; scene.add(p); return p; });
    const sun = new THREE.DirectionalLight('#fff1dc', 0); sun.castShadow = true; sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.5, far: 60 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    sun.target.position.copy(O); scene.add(sun, sun.target);
    const hemi = new THREE.HemisphereLight('#f1f5fb', '#e4ddd4', 0); scene.add(hemi);
    const tvS = screenTex('tv'), pcS = screenTex('pc'); scr.tv = tvS; scr.pc = pcS;
    const scrM = built.group.getObjectByName('home-screen'), monM = built.group.getObjectByName('home-monitor');
    const ent = { x: st.pos.x, y: st.pos.y, z: st.pos.z };
    cur = { pl, built, scene, O, pls, sun, hemi, ent, lightsOn: null, tod: null, act: null, lx: built.entry.x, lz: built.entry.z, yaw: PI, scrM, monM, tvS, pcS, steam: null, cat: null, fish: null, meal: false, t: 0 };
    cur.yaw = built.entry.yaw; // 현관에서 집 안(남쪽)을 봄
    makeSteam(); makeCritters(); await BODYP; makeFamily(ph.fam);
    setLights(null); envMap();
    st.pos.set(O.x + cur.lx, O.y, O.z + cur.lz); st.yaw = 0; st.camYaw = PI; st.camPitch = 0.3; cur.camDist0 = st.camDist; st.camDist = 2.2;
    st.home = api; st.seat = control; G.velVec?.set(0, 0, 0);
    R.render = render;
    D.body.classList.add('hm-in'); drawUi();
    setTimeout(() => { fade.classList.remove('on'); tone([[660, 0, 0.12, 'sine'], [880, 0.1, 0.16, 'sine']]); G.toast?.(fill(T.welcome2, { f: pl.fl, k: tr(T.kinds[pl.type]) })); }, 150);
    G.ui?.addBusy && !api._busy && (api._busy = 1, G.ui.addBusy(() => !!menuActs));
    void opts; return true;
  }
  function envMap() { // 방 안을 비추는 반사광(환경맵): 지금 조명으로 한 번 굽는다
    try { const pm = new THREE.PMREMGenerator(R); cur.env?.dispose(); cur.env = pm.fromScene(cur.scene, 0.04, 0.1, 40, { size: 128, position: cur.O.clone().add(new THREE.Vector3(...cur.built.envAt)) }); pm.dispose(); cur.scene.environment = cur.env.texture; cur.scene.environmentIntensity = 0.85; } catch {}
  }
  // 낮밤: 바깥 해의 방향, 색, 세기를 실내 창 빛으로. 밤과 노을엔 천장 등을 켠다(직접 끄고 켤 수 있음)
  function setLights(on) {
    const c = cur, tod = G.env?.tod || 'noon', day = { noon: 1, morning: 0.8, sunset: 0.5, night: 0.03 }[tod] ?? 0.8;
    if (on == null) on = c.lightsOn ?? (tod === 'night' || tod === 'sunset');
    c.lightsOn = on; c.tod = tod;
    let ws = null; G.scene.traverse(o => { if (!ws && o.isDirectionalLight && o.castShadow) ws = o; });
    const dir = ws ? ws.position.clone().sub(ws.target.position).normalize() : new THREE.Vector3(0.3, 0.8, 0.5);
    if (dir.y < 0.12) dir.y = 0.12; dir.normalize();
    c.sun.position.copy(c.O).addScaledVector(dir, 25); c.sun.color.copy(ws?.color || new THREE.Color('#fff1dc'));
    c.sun.intensity = (ws?.intensity ?? 3) * 1.15 * (tod === 'night' ? 0 : 1);
    c.hemi.intensity = 1.05 * day + (on ? 0.45 : 0.04); c.hemi.color.set(tod === 'sunset' ? '#f6dcc4' : tod === 'night' ? '#46507a' : '#f1f5fb'); c.hemi.groundColor.set(on && day < 0.6 ? '#e8d6bf' : '#e4ddd4');
    for (const p of c.pls) p.intensity = on ? p.userData.I * 1.8 : 0;
    const led = c.built.group.getObjectByName('home-led'), bulb = c.built.group.getObjectByName('home-bulb');
    for (const m of [led, bulb]) if (m) m.material.color.set(on ? '#ffffff' : '#8a8a8a');
    G.renderer.toneMappingExposure; // 노출은 바깥 하늘 설정을 그대로 쓴다
  }

  // 수증기(샤워, 요리), 고양이, 물고기
  function makeSteam() {
    const n = 60, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.PointsMaterial({ color: '#ffffff', size: 0.09, transparent: true, opacity: 0.35, depthWrite: false });
    const pts = new THREE.Points(g, m); pts.visible = false; pts.frustumCulled = false; cur.scene.add(pts);
    cur.steam = { pts, life: new Float32Array(n).map(() => random()), at: null };
  }
  function stepSteam(dt) {
    const s = cur.steam; if (!s.at) { s.pts.visible = false; return; } s.pts.visible = true;
    const p = s.pts.geometry.attributes.position, O = cur.O;
    for (let i = 0; i < s.life.length; i++) {
      s.life[i] += dt * 0.5; if (s.life[i] > 1) { s.life[i] = 0; p.setXYZ(i, O.x + s.at[0] + (random() - 0.5) * s.at[3], O.y + s.at[1], O.z + s.at[2] + (random() - 0.5) * s.at[3]); }
      p.setY(i, p.getY(i) + dt * 0.35); p.setX(i, p.getX(i) + sin(cur.t * 2 + i) * dt * 0.05);
    }
    p.needsUpdate = true;
  }
  function makeCritters() {
    const c = cur, anim = c.built.anim, O = c.O, m = mat('paint', {});
    if (anim.some(a => a.k === 'cat')) { // 고양이: 몸통, 머리, 귀, 꼬리를 구로 만들고 집 안을 천천히 돌아다니다 앉아서 쉰다
      const g = new THREE.Group(), fur = new THREE.MeshStandardMaterial({ color: '#e0a86a', roughness: 0.95 }), wht = new THREE.MeshStandardMaterial({ color: '#fbf6ee', roughness: 0.95 });
      const add = (geo, mm, x, y, z, sx, sy, sz) => { const o = new THREE.Mesh(geo, mm); o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.castShadow = true; g.add(o); return o; };
      const sp = sphG(); add(sp, fur, 0, 0.17, 0, 0.2, 0.18, 0.38); add(sp, wht, 0, 0.13, 0.08, 0.16, 0.12, 0.22); const head = add(sp, fur, 0, 0.3, 0.2, 0.17, 0.15, 0.15);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(cylG(0, 0.035, 0.07, 4), fur); e.position.set(s * 0.045, 0.06, 0); head.add(e); e.scale.set(1 / 0.17, 1 / 0.15, 1 / 0.15); e.position.set(s * 0.28, 0.45, 0); const ey = new THREE.Mesh(sp, new THREE.MeshBasicMaterial({ color: '#2a3a1a' })); ey.scale.set(0.12, 0.14, 0.05); ey.position.set(s * 0.2, 0.08, 0.46); head.add(ey); }
      const tail = add(cylG(0.015, 0.02, 0.3, 6), fur, 0, 0.27, -0.24, 1, 1, 1); tail.rotation.x = -0.6;
      const legs = [[-0.07, 0.12], [0.07, 0.12], [-0.07, -0.12], [0.07, -0.12]].map(([x, z]) => add(cylG(0.025, 0.025, 0.12, 6), fur, x, 0.06, z, 1, 1, 1));
      const [k0, k1] = c.built.cat; g.position.set(O.x + k0, O.y, O.z + k1); c.scene.add(g);
      c.cat = { g, head, tail, legs, x: k0, z: k1, yaw: 0, tx: k0, tz: k1, wait: 2, sit: 0 };
    }
    if (anim.some(a => a.k === 'fish')) {
      const f = anim.find(a => a.k === 'fish'), list = [];
      for (let i = 0; i < 5; i++) { const o = new THREE.Mesh(sphG(8), new THREE.MeshStandardMaterial({ color: ['#ff7f3f', '#ffd23f', '#3fa7ff', '#ff4f7a', '#7fff6a'][i], roughness: 0.4 })); o.scale.set(0.05, 0.035, 0.018); c.scene.add(o); list.push(o); }
      c.fish = { list, x: f.x, z: f.z };
    }
    void m;
  }
  // 함께 사는 가족 (public/god/family.js 가족 시민, 가구 유형에서 추정): 그 사람의 일과(거리 시민과 같은 일과)에서 지금 집에 있을 사람만 나온다.
  //   소파, 식탁 의자에 앉아 쉬다가 가끔 부엌(냉장고, 싱크대, 가스레인지)에 다녀온다. 밥을 차리면 식탁으로 모이고, 같이 먹으면 친구 욕구가 더 찬다.
  //   E로 말을 걸면 그 시각다운 한마디와 함께 친구 욕구가 찬다. 가족이 앉은 자리에는 앉을 수 없다.
  const SIT_Y = 0; // 거리 시민 앉기 동작은 엉덩이를 스스로 내린다 (벤치와 같은 기준)
  const ATE = new Map(); /* 가족 시민이 같이 저녁을 먹은 게임 시각 (이번 실행 동안) */
  const needOf = f => FAM && f.c ? FAM.famNeeds(f.c, famH(), ATE.get(f.q.id)) : { ene: 70, hun: 70 };
  let FAM = null; const BODYP = import(U('god/family.js')).then(m => { FAM = m; }, () => {});
  const famH = () => { const n = typeof G.npc === 'function' ? G.npc() : G.npc; return n?.simH ?? (+G.hour >= 0 ? +G.hour : (Date.now() / 36e5 + 9) % 24); };
  function makeFamily(fam) {
    const c = cur, me = (typeof G.npc === 'function' ? G.npc() : G.npc)?.life?.n; c.fam = [];
    if (!fam?.length || !G.makePerson || !me) return;
    const h = famH(), F = FAM; if (!F) return;
    const NPC0 = typeof G.npc === 'function' ? G.npc() : G.npc;
    /* 가족 시민(family.js): 거리 일과와 같은 일과에서 지금 집에 있는 사람만. 이름, 나이, 성별도 거리의 그 사람과 같다 */
    const FC = F.famCitizens(me, NPC0?.citizens || [], { rest: NPC0?.rest });
    const seats = c.built.spots.filter(sp => sp.seat).sort((a, b) => (/^sofa/.test(b.id) - /^sofa/.test(a.id)));
    const NPC = typeof G.npc === 'function' ? G.npc() : G.npc; if (!NPC?.meshes?.length) return; // 거리 시민 모델이 아직 없으면 가족도 없다
    FC.forEach(fc => {
      if (!F.famHomeAt(fc, h)) return;
      const sp = seats.shift(); if (!sp) return;
      const m = { k: fc.fam.k, l: fc.fam.l, name: fc.displayName };
      const q = { id: fc.uuid, age: fc.age, sex: fc.sex, kid: fc.age < 13, x: 0, y: 0, z: 0, yaw: 0, mode: 'sit', p: random() };
      const f = { m, q, c: fc, x: sp.seat.x, z: sp.seat.z, yaw: sp.seat.yaw, seat: sp, mode: 'sit', wait: 8 + random() * 20, t: -1e9 };
      c.fam.push(f); poseFamily(f, 0);
    });
    NPC.guests = c.fam.map(f => f.q); c.npcMeshes = NPC.meshes; // 거리 시민과 같은 인스턴스 메시에 같이 그린다 (npc.js drawGuests)
  }
  const taken = (sp, me) => (cur?.fam || []).some(f => f !== me && (f.seat === sp || f.goal?.sp === sp)) || cur?.act?.at === sp.seat;
  function goFamily(f, sp, stand) { // 자리(앉을 곳) 또는 서서 하는 곳(부엌)으로 걸어간다
    const at = stand ? sp.at || { x: sp.x, z: sp.z, yaw: PI } : sp.seat;
    /* 앉은 자리에서는 앞으로 일어나 나오고, 앉을 자리는 앞에 선 다음 앉는다 (소파, 의자 상자를 비스듬히 지나가지 않게) */
    const from = f.seat ? front(f.seat.seat) : null, to = stand ? null : front(at);
    const g = f.goal = { sp, at, stand, pts: null, k: 0 }; f.seat = null; f.mode = 'walk';
    /* 가구를 돌아서 간다: 길 찾기 모듈(nav.js A*)을 0.2m 칸 방 지도로 쓴다. 찾는 동안은 제자리 */
    const a = from || [f.x, f.z], b = to || [at.x, at.z];
    navTo(a[0], a[1], b[0], b[1]).then(P => { if (f.goal !== g) return; P = P || [b]; if (from) P.unshift(from); if (to) P.push([at.x, at.z]); g.pts = P; });
  }
  function front(se) { /* 앉은 사람이 보는 쪽으로 0.4 ~ 0.75m, 막혔으면 옆으로 */
    const y = se.yaw ?? 0;
    for (const w of [0, PI / 2, -PI / 2]) for (const d of [0.55, 0.75, 0.4]) { const x = se.x + sin(y + w) * d, z = se.z + cos(y + w) * d; if (!hit(x, z, 0.2)) return [x, z]; }
    return null;
  }
  let NAV = null;
  function roomGrid(c) {
    if (c.navG) return c.navG;
    const e = c.built.ext, C = 0.2, P = 9, x0 = e[0] - P, z0 = e[2] - P, nx = Math.ceil((e[1] - e[0] + 2 * P) / C) + 1, nz = Math.ceil((e[3] - e[2] + 2 * P) / C) + 1, N = nx * nz;
    const blk = new Uint8Array(N);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) blk[j * nx + i] = hit(x0 + i * C, z0 + j * C, 0.2) ? 1 : 0;
    return c.navG = { x0, z0, C, nx, nz, blk, kind: new Uint8Array(N), hgt: new Float32Array(N), dyn: [] };
  }
  async function navTo(sx, sz, tx, tz) {
    const c = cur; if (!c) return null;
    try { NAV ||= import(U('nav/nav.js')); const m = await NAV, r = await m.plan(G, sx, sz, tx, tz, { grid: roomGrid(c), goalR: 8 }); if (cur !== c) return null; const pts = r.pts.slice(1); pts.push([tx, tz]); return pts; } catch { return null; }
  }
  function stepFamily(dt) {
    const c = cur; if (!c?.fam?.length) return;
    const seats = c.built.spots.filter(sp => sp.seat), kitchen = c.built.spots.filter(sp => /^(fridge|sink|stove)/.test(sp.id));
    for (const f of c.fam) {
      if (f.mode === 'walk') {
        const g = f.goal; if (!g.pts) { poseFamily(f, dt); continue; }
        const last = g.k >= g.pts.length - 1, T = g.pts[min(g.k, g.pts.length - 1)], dx = T[0] - f.x, dz = T[1] - f.z, d = hypot(dx, dz);
        if (d < 0.08 && !last) { g.k++; poseFamily(f, dt); continue; }
        if (d < 0.08) { f.x = g.at.x; f.z = g.at.z; f.yaw = g.at.yaw ?? f.yaw; f.mode = g.stand ? 'stand' : 'sit'; if (!g.stand) f.seat = g.sp; f.lastK = g.sp.id; f.goal = null; f.wait = g.stand ? 5 + random() * 7 : 15 + random() * 30; }
        else {
          const sp = 0.75 * dt, nx = f.x + (dx / d) * min(sp, d), nz = f.z + (dz / d) * min(sp, d);
          if (hitWall(nx, nz, 0.15)) { f.mode = 'stand'; f.goal = null; f.wait = 1; } // 벽에 막히면 그 자리에 서서 다시 고른다
          else { f.x = nx; f.z = nz; const w = atan2(dx, dz) - f.yaw; f.yaw += atan2(sin(w), cos(w)) * min(1, dt * 8); }
        }
      } else if ((f.wait -= dt) <= 0) {
        // 밥상이 차려졌으면 식탁으로, 아니면 쉬던 자리를 바꾸거나 부엌에 다녀온다
        const chairs = seats.filter(sp => /^chair/.test(sp.id) && !taken(sp, f));
        if (c.meal && chairs.length && !/^chair/.test(f.seat?.id || '')) goFamily(f, chairs[floor(random() * chairs.length)]);
        else if (c.meal) f.wait = 4;
        else if (f.mode === 'sit' && needOf(f).ene < 30) f.wait = 20 + random() * 20; /* 지친 사람은 앉아 쉰다 */
        else if (f.mode === 'sit' && kitchen.length && random() < (needOf(f).hun < 35 ? 0.7 : 0.35) && (f.m.k === 'sp' || f.m.k === 'mo' || f.m.k === 'gm' || random() < 0.3)) goFamily(f, kitchen[floor(random() * kitchen.length)], 1); /* 배고프면 부엌을 더 자주 */
        else { const free = seats.filter(sp => !taken(sp, f) && !/^chair/.test(sp.id)); if (free.length && (f.mode === 'stand' || random() < 0.5)) goFamily(f, free[floor(random() * free.length)]); else f.wait = 10 + random() * 20; }
      }
      poseFamily(f, dt);
    }
  }
  function poseFamily(f, dt = 0) {
    const c = cur, q = f.q, fy = c.O.y + floorY(f.x, f.z);
    if (f.mode === 'sit') { const se = f.seat.seat; q.x = c.O.x + se.x; q.z = c.O.z + se.z; q.y = fy + SIT_Y; q.yaw = se.yaw; }
    else { q.x = c.O.x + f.x; q.z = c.O.z + f.z; q.y = fy; q.yaw = f.yaw; }
    const go = f.mode === 'walk' && !!f.goal?.pts; /* 길 찾는 동안은 서 있는 모습 */
    if (go) q.p = ((q.p || 0) + dt * 0.75 * 0.75) % 1; // 걸음 위상 (거리 시민 보폭 약 0.75m)
    q.mode = f.mode === 'walk' && !go ? 'stand' : f.mode;
  }
  // 같이 밥 먹기: 내가 식탁에서 밥을 다 먹었을 때 식탁 의자에 앉은 가족 수만큼
  function familyMeal() {
    const c = cur, n = (c?.fam || []).filter(f => /^chair/.test(f.seat?.id || f.goal?.sp?.id || '')).length; /* 식탁에 앉았거나 오는 중인 가족 */ if (!n) return;
    G.life?.apply?.([T.famMeal, { soc: 12 * n }, 'family', null, 0], T.famMeal);
    G.toast?.(tr(T.famMealT)); dispatchEvent(new CustomEvent('koop:act', { detail: { fx: 'talk', icon: '👪' } }));
    const h = famH(); for (const f of c.fam) if (/^chair/.test(f.seat?.id || f.goal?.sp?.id || '')) ATE.set(f.q.id, h); /* 같이 먹은 가족은 배가 부르다 (famNeeds) */
    for (const f of c.fam) f.wait = 3 + random() * 6; // 다 먹고 나면 흩어진다
  }
  function talkFamily(f) {
    const c = cur, now = performance.now(), me = (typeof G.npc === 'function' ? G.npc() : G.npc)?.life?.n, h = (typeof G.npc === 'function' ? G.npc() : G.npc)?.simH ?? (+G.hour >= 0 ? +G.hour : (Date.now() / 36e5 + 9) % 24);
    const L = (LU.home.fam?.[f.m.k] || []).filter(([a, b]) => h >= a && h < b), fem = /여/.test(me?.sex || ''), old = +me?.age >= 60;
    const call = tr(f.m.k === 'gc' ? (fem ? '할머니' : '할아버지') : old ? (fem ? '어머니' : '아버지') : (fem ? '엄마' : '아빠'));
    const nd = needOf(f), NL = nd.hun < 35 ? LU.home.famNeed?.hungry : nd.ene < 30 ? LU.home.famNeed?.tired : null; /* 배고프거나 지쳤으면 그 말부터 */
    const line = NL && random() < 0.7 ? tr(NL[floor(random() * NL.length)]) : L.length ? fill(tr(L[floor(random() * L.length)][2]), { me: call }) : tr('응?');
    G.toast?.(`👪 ${tr(f.m.l)} ${tr(f.m.name || '')}: ${line}`);
    if (now - f.t > 3e5) { f.t = now; dispatchEvent(new CustomEvent('koop:act', { detail: { fx: 'talk', icon: '👪', n: tr(f.m.l) } })); } // 5분에 한 번만 욕구가 찬다
    void c;
  }
  function stepCritters(dt) {
    const c = cur, O = c.O, t = c.t;
    if (c.fish) c.fish.list.forEach((o, i) => { const a = t * (0.6 + i * 0.13) + i * 2; o.position.set(O.x + c.fish.x + sin(a) * 0.28, O.y + 0.72 + sin(a * 1.7 + i) * 0.1, O.z + c.fish.z + cos(a * 0.8) * 0.08); o.rotation.y = cos(a) > 0 ? 0 : PI; });
    const k = c.cat; if (!k) return;
    const free = (x, z) => !hit(x, z, 0.18);
    if (k.wait > 0) { k.wait -= dt; k.sit = min(1, k.sit + dt * 2); }
    else {
      k.sit = max(0, k.sit - dt * 3); const dx = k.tx - k.x, dz = k.tz - k.z, d = hypot(dx, dz);
      if (d < 0.1) { k.wait = 3 + random() * 6; for (let i = 0; i < 20; i++) { const e = c.built.ext, x = e[0] + 0.4 + random() * (e[1] - e[0] - 0.8), z = e[2] + 0.4 + random() * (e[3] - e[2] - 0.8); if (free(x, z) && floorY(x, z) > -0.02 && hypot(x - k.x, z - k.z) < 6) { k.tx = x; k.tz = z; break; } } }
      else { const sp = 0.55, nx = k.x + (dx / d) * sp * dt, nz = k.z + (dz / d) * sp * dt; if (free(nx, nz)) { k.x = nx; k.z = nz; } else { k.tx = k.x; k.tz = k.z; } const w = atan2(dx, dz) - k.yaw; k.yaw += atan2(sin(w), cos(w)) * min(1, dt * 6); }
    }
    // 사람이 다가오면 그쪽을 본다
    const pd = hypot(c.lx - k.x, c.lz - k.z);
    k.g.position.set(O.x + k.x, O.y + floorY(k.x, k.z) - k.sit * 0.05, O.z + k.z); k.g.rotation.y = k.yaw;
    k.head.rotation.y = pd < 2 ? max(-0.8, min(0.8, atan2(c.lx - k.x, c.lz - k.z) - k.yaw)) : sin(t * 0.5) * 0.3;
    k.tail.rotation.z = sin(t * 3) * 0.4; const walk = k.wait > 0 ? 0 : 1;
    k.legs.forEach((l, i) => { l.rotation.x = walk * sin(t * 10 + (i % 3 ? PI : 0)) * 0.5; });
  }

  // 충돌: 벽, 가구 상자 (플레이어 반지름 rr)
  const hit = (x, z, rr) => homeHit(cur.built, x, z, rr);
  const hitWall = (x, z, rr, e = cur.built.ext) => x < e[0] + rr || x > e[1] - rr || z < e[2] + rr || z > e[3] - rr || cur.built.walls.some(a => x > a[0] - rr && x < a[2] + rr && z > a[1] - rr && z < a[3] + rr);
  const floorY = (x, z) => { for (const [a, b, c2, d, y] of cur.built.floors) if (x >= a && x <= c2 && z >= b && z <= d) return y; return 0; };

  // 활동: 앉기, 눕기, 서서 하기. 움직이면 일어난다(잠과 샤워는 끝날 때까지)
  const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
  function doAct(k, sp) {
    const c = cur, a = T.acts[k]; if (!c) return;
    const seat = sp.seat, lie = sp.lie, stand = sp.stand;
    const startPose = (pose, at, dur, opt2 = {}) => {
      c.act = { k, pose, at, t: 0, t0: performance.now(), dur, lock: opt2.lock, done: opt2.done, fx: opt2.fx, steam: opt2.steam, label: a[1] }; if (dur) bar.classList.add('on'); upB.classList.toggle('on', pose !== 'stand' || !!opt2.lock);
      // 카메라: 화면을 보는 일은 어깨 뒤에서, 눕기는 위에서, 나머지는 얼굴이 보이게 비스듬히 앞에서
      const behind = /^(tv|console|pc|game|cook|dishes|wash|air|art|watch|run)$/.test(k);
      st.camYaw = at.yaw + (behind ? PI - 0.55 : 0.75); st.camPitch = pose === 'lie' ? 0.85 : behind ? 0.3 : 0.22;
    };
    const finish = (msg) => { if (msg) G.toast?.(msg); };
    switch (k) {
      case 'exit': return exit();
      case 'lights': setLights(!c.lightsOn); envMap(); tone([[1500, 0, 0.04, 'square', 0.04]]); return;
      case 'dress': G.avatar?.toggleWardrobe?.(true); apply('dress', a[0] + ' ' + a[1]); return;
      case 'sit': return startPose('sit', seat, 0);
      case 'rest': startPose('sit', seat, 6, { done: () => { apply('rest', a[0] + ' ' + a[1]); finish(T.done.rest); } }); return;
      case 'tv': case 'console': startPose('sit', seat, 8, { fx: k === 'console' ? 'tvgame' : 'tv', done: () => { apply(k, a[0] + ' ' + a[1]); finish(T.done[k]); } }); return;
      case 'pc': case 'game': startPose('sit', seat, 8, { fx: k === 'game' ? 'pcgame' : 'pc', done: () => { apply(k === 'game' ? 'console' : 'pc', a[0] + ' ' + a[1]); finish(T.done[k]); } }); return;
      case 'sleep': startPose('lie', lie, 3.2, { lock: 1, fx: 'sleep', done: () => { G.env?.applyTod?.(3); apply('sleep', a[0] + ' ' + a[1]); setLights(false); envMap(); finish(T.done.sleep); } }); return;
      case 'nap': startPose('lie', lie, 5, { done: () => { apply('nap', a[0] + ' ' + a[1]); finish(T.done.nap); } }); return;
      case 'read': startPose(lie ? 'sit' : 'stand', lie ? { x: lie.x + 0.15, z: lie.z - 0.7, yaw: 0, h: 0.5 } : { x: sp.x, z: sp.z, yaw: PI }, 6, { fx: 'read', done: () => { apply('read', a[0] + ' ' + a[1]); finish(T.done.read); } }); return;
      case 'cook': {
        const cost = LU.cookCost; startPose('stand', sp.at, 6, { lock: 1, fx: 'cook', steam: sp.steam, done: async () => { const q = await G.ensureQuests?.().catch(() => null); if (q?.addWon && q.addWon(-cost) === false) return G.toast?.(LU.t.noMoney); apply('cook', a[0] + ' ' + a[1]); c.meal = true; serveMeal(); for (const f of c.fam || []) if (f.mode !== 'walk') f.wait = min(f.wait, 0.5 + random()); /* 밥 다 됐다 부르면 바로 온다 */ finish(fill(T.done.cook, { p: cost.toLocaleString() })); } });
        noiseSnd('fry', 6); return;
      }
      case 'eatHome': if (!c.meal) { G.toast?.(T.noMeal); return startPose('sit', seat, 0); } startPose('sit', seat, 5, { fx: 'eat', done: () => { c.meal = false; clearMeal(); apply('eat', a[0] + ' ' + a[1]); finish(T.done.eatHome); familyMeal(); } }); return;
      case 'snack': case 'water': startPose('stand', { x: sp.x, z: sp.z, yaw: PI }, 2.5, { fx: 'fridge', done: () => { apply(k, a[0] + ' ' + a[1]); finish(T.done[k]); } }); return;
      case 'dishes': startPose('stand', sp.at, 4, { fx: 'sink', done: () => { apply('dishes', a[0] + ' ' + a[1]); finish(T.done.dishes); } }); noiseSnd('water', 4); return;
      case 'shower': case 'bath': startPose('stand', sp.at, 6, { lock: 1, fx: 'shower', steam: sp.steam, done: () => { apply(k, a[0] + ' ' + a[1]); finish(T.done[k]); } }); noiseSnd('water', 6); return;
      case 'wash': startPose('stand', sp.at, 3, { fx: 'sink', done: () => { apply('wash', a[0] + ' ' + a[1]); finish(T.done.wash); } }); noiseSnd('water', 3); return;
      case 'air': startPose('stand', sp.at, 5, { done: () => { apply('air', a[0] + ' ' + a[1]); finish(T.done.air); } }); return;
      case 'laundry': startPose('stand', sp.at, 4, { done: () => { apply('laundry', a[0] + ' ' + a[1]); finish(T.done.laundry); } }); return;
      case 'plant': startPose('stand', { x: sp.x, z: sp.z - 0.1, yaw: PI }, 3, { done: () => { apply('plant', a[0] + ' ' + a[1]); finish(T.done.plant); } }); return;
      case 'run': startPose('run', stand, 8, { done: () => { apply('run', a[0] + ' ' + a[1]); finish(T.done.run); } }); return;
      case 'guitar': case 'mic': startPose('stand', { x: sp.x, z: sp.z, yaw: PI }, 6, { fx: k, done: () => { apply(k, a[0] + ' ' + a[1]); finish(T.done[k]); } }); return;
      case 'art': case 'watch': startPose('stand', { x: sp.x, z: sp.z, yaw: k === 'art' ? 0 : 0 }, 5, { done: () => { apply(k, a[0] + ' ' + a[1]); finish(T.done[k]); } }); return;
      case 'pet': { const ct = c.cat; if (ct) { ct.wait = 7; ct.tx = ct.x; ct.tz = ct.z; } startPose('stand', { x: ct ? ct.x - sin(ct.yaw) * -0.55 : sp.x, z: ct ? ct.z + 0.55 : sp.z, yaw: PI }, 5, { done: () => { apply('pet', a[0] + ' ' + a[1]); finish(T.done.pet); } }); return; }
    }
  }
  let mealMesh = null;
  function serveMeal() { // 식탁에 밥, 국, 반찬 셋 (한식 한 상)
    clearMeal(); const c = cur, g = new THREE.Group(), m = mat('porcelain', {}), O = c.O, tb = c.built.table;
    const it = [[0, 0, 0.06, 0.06, '#f4f1ea'], [0, 0.045, 0.055, 0.01, '#fafafa'], [0.16, 0, 0.07, 0.06, '#3a2a22'], [0.16, 0.045, 0.065, 0.01, '#c0632f'], [-0.15, 0, 0.045, 0.025, '#e8e2d6'], [-0.15, 0.022, 0.04, 0.006, '#c23b22'], [0.02, 0, 0.045, 0.025, '#e8e2d6', 0.15], [0.02, 0.022, 0.04, 0.006, '#5b8c3a', 0.15], [0.18, 0, 0.045, 0.025, '#e8e2d6', 0.15], [0.18, 0.022, 0.04, 0.006, '#d9b45a', 0.15]];
    for (const [u, y, r, h, col, w = 0] of it) { const o = new THREE.Mesh(cylG(r, r * 0.85, h, 20), m.clone()); o.material.vertexColors = false; o.material.color.set(col); o.position.set(O.x + tb.x + u, O.y + tb.h + y + h / 2, O.z + tb.z - 0.22 + w); o.castShadow = true; g.add(o); }
    const st0 = [tb.x + 0.16, tb.h + 0.07, tb.z - 0.22, 0.08]; c.steam.at = st0;
    setTimeout(() => { if (cur && cur.steam.at === st0) cur.steam.at = null; }, 9000);
  }
  function clearMeal() { if (mealMesh) { mealMesh.parent?.remove(mealMesh); mealMesh.traverse(o => { o.material?.dispose?.(); }); mealMesh = null; } }

  // walking.js가 매 프레임 부른다. true면 기본 걷기를 건너뛴다
  function control(dt) {
    const c = cur; if (!c) { st.seat = null; return false; }
    if (st.mode !== 'walk') { exit(true); return false; }
    if (c.px != null && hypot(st.pos.x - c.px, st.pos.z - c.pz) > 12) { exit(true, true); return false; } // 폰 순간이동, 택시 등으로 집 밖에 옮겨졌다
    dt = min(dt || 1 / 60, 0.25); c.t += dt;
    const k = G.keys, mv = G.mobile?.axes?.(), moving = MOVE.some(q => k.has(q)) || !!(mv && (abs(mv[0]) > 0.3 || abs(mv[1]) > 0.3));
    if (c.act) {
      const a = c.act;
      if (moving && !a.lock) { endAct(false); }
      else {
        const now = performance.now(); a.t += min(0.25, (now - a.t0) / 1000); a.t0 = now; if (a.dur) // 프레임이 잠깐 멈춰도 활동이 건너뛰지 않게 한 번에 0.25초까지만 bar.firstChild.style.width = min(100, (a.t / a.dur) * 100) + '%';
        if (a.dur && a.t >= a.dur) endAct(true);
        if (c.act) { G.velVec?.set(0, 0, 0); if (c.act.pose === 'run') G.velVec?.set(0, 0, 5.5); place(); return true; }
      }
    }
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0), sd = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const mob = G.mobile?.axes?.() || null; let fx = f, fs = sd; if (mob && (abs(mob[0]) > 0.1 || abs(mob[1]) > 0.1)) { fs = mob[0]; fx = -mob[1]; }
    const sp = k.has('ShiftLeft') || k.has('ShiftRight') ? 3.4 : 1.9;
    G.velVec?.set(0, 0, 0);
    if (fx || fs) {
      const a = st.camYaw + PI - atan2(fs, fx), vx = sin(a) * sp, vz = cos(a) * sp;
      const x0 = c.lx, z0 = c.lz, steps = max(1, Math.ceil(sp * dt / 0.08));
      for (let i = 0; i < steps; i++) {
        if (!hit(c.lx + vx * dt / steps, c.lz)) c.lx += vx * dt / steps;
        if (!hit(c.lx, c.lz + vz * dt / steps)) c.lz += vz * dt / steps;
      }
      if (dt > 0) G.velVec?.set((c.lx - x0) / dt, 0, (c.lz - z0) / dt);
      const d = a - c.yaw; c.yaw += atan2(sin(d), cos(d)) * min(1, dt * 12);
    }
    const y = floorY(c.lx, c.lz); c.fy = (c.fy ?? y) + (y - (c.fy ?? y)) * min(1, dt * 14);
    st.pos.set(c.O.x + c.lx, c.O.y + c.fy, c.O.z + c.lz); st.yaw = c.yaw; st.vy = 0; st.onGround = true; c.px = st.pos.x; c.pz = st.pos.z;
    return true;
  }
  function place() { // 활동 자세 자리
    const c = cur, a = c.act, at = a.at;
    st.pos.set(c.O.x + at.x, c.O.y + floorY(at.x, at.z), c.O.z + at.z); c.px = st.pos.x; c.pz = st.pos.z; st.yaw = at.yaw; st.vy = 0; st.onGround = true;
  }
  function endAct(done) {
    const c = cur, a = c.act; if (!a) return; c.act = null; bar.classList.remove('on'); upB.classList.remove('on'); bar.firstChild.style.width = '0';
    if (a.fx === 'cook' || a.fx === 'shower' || a.fx === 'sink') { c.steam.at = null; try { snd?.stop(); } catch {} }
    if (a.fx === 'sleep') { fade.classList.remove('on'); fade.textContent = ''; }
    // place는 렌더링 좌표만 바꾸므로 활동 직전의 통로 위치가 그대로 남아 있다.
    // 가구 안에서 임의 방향으로 빈자리를 찾으면 벽 반대쪽에서 일어날 수 있다.
    c.yaw = a.at?.yaw ?? c.yaw;
    if (done) a.done?.();
  }

  // 실내 키 안전장치: 아바타는 실제 성인 키(남 1.74 m, 여 1.61 m)로 맞춰져 있다. 머리카락까지 잰 겉 키가 1.76 m를 넘으면(큰 머리 비율 때문에 겉으로 더 커 보임) 줄여 문(2.05 m), 천장(2.35 m)과 어울리게 한다
  const REAL_H = 1.76, _bb = new THREE.Box3(), _bs = new THREE.Vector3();
  function personScale(p) {
    p.scale.setScalar(1); p.rotation.set(0, 0, 0); p.updateMatrixWorld(true); _bb.setFromObject(p); _bb.getSize(_bs);
    return _bs.y > 1.2 && _bs.y < 3 ? min(1, REAL_H / _bs.y) : 0;
  }
  // 그리기: 바깥 세상 → 깊이 지움 → 실내(사람 포함). 그리기 직전에 자세, 카메라, 화면, 수증기를 맞춘다
  const _v = new THREE.Vector3(), _d = new THREE.Vector3();
  function render(scene, camera) {
    const c = cur; if (!c || scene !== G.scene) return origRender.call(R, scene, camera);
    const dt = min(0.05, (performance.now() - (c.lastT || performance.now())) / 1000); c.lastT = performance.now();
    if (c.tod !== (G.env?.tod || 'noon')) { const t2 = G.env?.tod; setLights(t2 === 'night' || t2 === 'sunset'); envMap(); } // 해가 지면 불을 켠다
    const person = G.scene.children.find(o => o.name === 'player') || null;
    // 자세
    const a = c.act;
    if (person && a) {
      const at = a.at, fy = c.O.y + floorY(at.x, at.z);
      if (a.pose === 'sit') { person.position.set(c.O.x + at.x, fy + (at.h ?? 0.45) - 0.45, c.O.z + at.z); person.rotation.set(0, at.yaw, 0); G.avatar?.sit?.(); }
      else if (a.pose === 'lie') { person.position.set(c.O.x + at.x, fy + (at.h ?? 0.5) + 0.13, c.O.z + at.z); person.rotation.set(0, 0, 0); person.quaternion.setFromEuler(new THREE.Euler(-PI / 2, at.yaw, 0, 'YXZ')); }
      else { person.position.set(c.O.x + at.x, fy + (at.h ?? 0), c.O.z + at.z); person.rotation.set(0, at.yaw, 0); }
      if (a.fx === 'sleep' && a.t > 0.8) { fade.classList.add('on'); fade.textContent = '💤'; }
    } else if (person) { person.position.copy(st.pos); person.rotation.set(0, st.yaw, 0); }
    if (person) { if (!a && !(c.t - (c.pkT ?? -9) < 2)) { c.pkT = c.t; const k = personScale(person); if (k) c.pk = k; person.rotation.set(0, st.yaw, 0); } if (c.pk) person.scale.setScalar(c.pk); }
    // 효과: 수증기, 화면, 인덕션 불, 노래
    const fx = a?.fx;
    if (fx === 'cook' || fx === 'shower') c.steam.at = a.steam || null; else if (fx === 'sink') c.steam.at = null;
    stepSteam(dt); stepCritters(dt); stepFamily(dt);
    const ring = c.built.group.getObjectByName('home-ringOff'); if (ring) ring.material.color.set(fx === 'cook' ? `hsl(8,90%,${42 + sin(c.t * 6) * 6}%)` : '#2b2b2e');
    const tvOn = fx === 'tv' || fx === 'tvgame', pcOn = fx === 'pc' || fx === 'pcgame';
    if (c.scrM) { if (tvOn) { if ((c.scrT = (c.scrT || 0) + dt) > 1 / 15) { c.scrT = 0; c.tvS.draw(c.t, fx === 'tvgame' ? 'game' : 'doc'); } if (c.scrM.material.map !== c.tvS.t) { c.scrM.material.map = c.tvS.t; c.scrM.material.color.set('#ffffff'); c.scrM.material.needsUpdate = true; } } else if (c.scrM.material.map) { c.scrM.material.map = null; c.scrM.material.color.set('#0b0c0e'); c.scrM.material.needsUpdate = true; } }
    if (c.monM) { if (pcOn) { if ((c.pcT = (c.pcT || 0) + dt) > 1 / 12) { c.pcT = 0; c.pcS.draw(c.t, fx === 'pcgame' ? 'game' : 'doc'); } if (c.monM.material.map !== c.pcS.t) { c.monM.material.map = c.pcS.t; c.monM.material.color.set('#ffffff'); c.monM.material.needsUpdate = true; } } else if (c.monM.material.map) { c.monM.material.map = null; c.monM.material.color.set('#0b0c0e'); c.monM.material.needsUpdate = true; } }
    if ((fx === 'guitar' || fx === 'mic') && (c.noteT = (c.noteT || 0) + dt) > 0.4) { c.noteT = 0; const sc = [262, 294, 330, 392, 440, 523]; tone([[sc[floor(random() * 6)], 0, 0.5, fx === 'mic' ? 'sine' : 'triangle', 0.07]]); }
    // 카메라: 머리 뒤에서 방 벽, 천장에 막히면 당겨 온다
    const piv = _v.set(st.pos.x, st.pos.y + (a?.pose === 'lie' ? (a.at.h ?? 0.5) + 0.3 : a?.pose === 'sit' ? (a.at.h ?? 0.45) + 0.7 : 1.55), st.pos.z);
    if (a?.pose === 'lie') { piv.x -= sin(a.at.yaw) * 0.8; piv.z -= cos(a.at.yaw) * 0.8; } // 누우면 몸 가운데(발에서 머리 쪽으로 0.8m)
    const cp = cos(st.camPitch); _d.set(sin(st.camYaw) * cp, sin(st.camPitch), cos(st.camYaw) * cp);
    let dist = a?.pose === 'lie' ? 2.8 : st.camDist;
    for (let s = 0.2; s <= dist; s += 0.05) { const x = piv.x + _d.x * s - c.O.x, z = piv.z + _d.z * s - c.O.z, y = piv.y + _d.y * s - c.O.y; if (y > H - 0.12 || y < floorY(x, z) + 0.12 || hitWall(x, z, 0.14)) { dist = max(0.25, s - 0.1); break; } }
    camera.position.set(piv.x + _d.x * dist, piv.y + _d.y * dist, piv.z + _d.z * dist); camera.lookAt(piv); camera.updateMatrixWorld();
    if (person) person.visible = dist > 0.32 || a?.pose === 'lie';
    // 두 번 그리기
    const ac = R.autoClear;
    if (person) c.scene.add(person);
    origRender.call(R, scene, camera);
    const nm = c.fam?.length ? c.npcMeshes || [] : []; for (const m of nm) c.scene.add(m); // 가족(거리 시민과 같은 메시)을 실내 그리기에 잠깐 옮긴다
    R.autoClear = false; R.clearDepth(); origRender.call(R, c.scene, camera); R.autoClear = ac;
    for (const m of nm) G.scene.add(m);
    if (person) { G.scene.add(person); person.visible = true; person.scale.setScalar(1); }
  }

  // E 키 후보: 집 안에서는 가구, 밖에서는 집 건물 앞 '들어가기'
  function near(out) {
    const c = cur; if (!c || menuActs) return;
    if (c.act) { out.push({ kind: 'home', d: 0, r: 1, icon: '⏹️', label: fill(T.stop, { a: tr(c.act.label) }), run: () => endAct(false) }); return; }
    let best = null, bd = 9;
    for (const sp of c.built.spots) { if (sp.seat && (c.fam || []).some(f => f.seat === sp || f.goal?.sp === sp)) continue; /* 가족이 앉은 자리 */ const d = hypot(c.lx - sp.x, c.lz - sp.z); if (d < sp.r && d < bd) { bd = d; best = sp; } }
    for (const f of c.fam || []) { const d = hypot(c.lx - f.x, c.lz - f.z); if (d < 0.95 && d < bd) { bd = d; best = { id: 'fam', fam: f, r: 0.95 }; } }
    if (best?.fam) { const f = best.fam; out.push({ kind: 'home', d: bd, r: 0.95, icon: '👪', label: fill(tr(T.famTalk), { l: `${tr(f.m.l)} ${tr(f.m.name || '')}`.trim() }), run: () => talkFamily(f) }); return; }
    if (c.cat) { const d = hypot(c.lx - c.cat.x, c.lz - c.cat.z); if (d < 0.8 && d < bd) { bd = d; best = { id: 'cat', x: c.cat.x, z: c.cat.z, r: 0.8, icon: '🐈', acts: ['pet'] }; } }
    if (!best) return;
    const sp = best, acts = sp.acts.filter(k => k !== 'eatHome' || c.meal || !sp.acts.includes('sit'));
    const label = acts.length === 1 ? T.acts[acts[0]][1] : fill(T.many, { s: tr(T.spot[sp.id.replace(/\d+$/, '')] || ''), n: acts.length });
    out.push({ kind: 'home', d: bd, r: sp.r, icon: acts.length === 1 ? T.acts[acts[0]][0] : sp.icon, label, run: () => (acts.length === 1 ? doAct(acts[0], sp) : openMenu({ ...sp, acts })) });
  }
  function exit(silent, keepPos) {
    const c = cur; if (!c) return; if (c.act) { const a = c.act; c.act = null; if (a.fx === 'sleep') { fade.classList.remove('on'); fade.textContent = ''; } }
    closeMenu(); bar.classList.remove('on'); upB.classList.remove('on'); try { snd?.stop(); } catch {}
    { const N = typeof G.npc === 'function' ? G.npc() : G.npc; if (N && c.fam?.length) N.guests = []; for (const m of c.npcMeshes || []) G.scene.add(m); c.npcMeshes = null; } // 가족은 집에만 있다
    cur = null; R.render = origRender; st.home = null; if (st.seat === control) st.seat = null;
    clearMeal(); c.scene.traverse(o => { o.geometry?.dispose?.(); if (o.material && !Object.values(MATS).includes(o.material)) o.material.dispose?.(); });
    c.sun.shadow.map?.dispose(); c.env?.dispose(); c.tvS.t.dispose(); c.pcS.t.dispose();
    for (const m of Object.values(MATS)) { if (/^(screen|monitor)$/.test(m.name)) m.map = null; }
    MATS.screen && (MATS.screen.map = null, MATS.screen.color.set('#0b0c0e')); MATS.monitor && (MATS.monitor.map = null, MATS.monitor.color.set('#0b0c0e'));
    D.body.classList.remove('hm-in'); st.camDist = c.camDist0 || st.camDist;
    if (!keepPos) { const gx = c.pl.out.x, gz = c.pl.out.z; st.pos.set(gx, G.heightAt(gx, gz) + 0.1, gz); st.vy = 0; }
    const person = G.scene.children.find(o => o.name === 'player'); if (person) { person.visible = true; person.rotation.set(0, st.yaw, 0); }
    if (!silent) { fade.classList.add('on'); setTimeout(() => fade.classList.remove('on'), 380); tone([[880, 0, 0.12, 'sine'], [660, 0.1, 0.16, 'sine']]); G.toast?.(T.bye); }
  }
  const api = {
    enter, exit, near, critic, get active() { return !!cur; }, get room() { return cur; },
    // 시험용: 활동 하나를 바로 실행, 걷기 자리 옮기기
    act: (k, id) => { const sp = cur?.built.spots.find(s => s.id === id) || { acts: [k], x: cur?.lx, z: cur?.lz }; doAct(k, sp); },
    fam: () => (cur?.fam || []).map(f => ({ name: f.m.name, k: f.m.k, ...needOf(f) })),
    talk: i => cur?.fam?.[i] && talkFamily(cur.fam[i]),
    moveTo: (x, z, yaw = cur?.yaw) => { if (!cur) return; cur.lx = x; cur.lz = z; cur.yaw = yaw; },
  };
  return (G.home = api);
}
