// [SENTINEL-10] 한강 교량 지형 접합 프로파일 런타임 질의 (three 무의존, 메인/워커/트래픽/노드 감사 공용)
// 데이터: public/data/han-river.json packed (scripts/build-han-bridges.mjs 생성, 상판 고도,경사는 추정치)
// 번들 상수 대신 부팅 시 setHanBridgePacked()로 주입 (main.js 매니페스트와 병렬 로드, 노드 테스트는 파일에서 주입)

export const HAN_RIVER_URL = 'data/han-river.json';
const STYLES = ['beam', 'arch', 'cable', 'truss', 'double'];
export let HAN_BRIDGE_PACKED = [];
export let HAN_BRIDGE_PROFILES = [];
let BR = [], surfaces = [];
// Centreline offsets in metres sampled between the two directed map roads.
// Axis and stations stay in the original local coordinates. Widths estimated.
export const bends = {
  5: [[-40,54],[252,4],[352,-4],[415,-4],[880,22],[1002,34]],
  11: [[0,-13],[449,4.5],[550,4.5],[1024,-13.275]],
  18: [[-132,60],[25,57],[80,25.5],[119,11],[151,3.7],[198,-2],[875,3]]
};
export function offsetAt(curve,s) {
  if (!curve) return 0;
  for (let i=1;i<curve.length;i++) {
    const [a,p] = curve[i-1], [b,q] = curve[i];
    if (s<=b) return p+(q-p)*Math.max(0,(s-a)/(b-a));
  }
  return curve.at(-1)[1];
}
// One-way U-turn links on the island, OSM 470195226 and 470195227.
// Leave turning clearance for the rear overhang of a city bus.
export const turnGaps = [[422,441],[520,540]];
export const inTurnGap = (b,s) => b.curve === bends[11] && turnGaps.some(([a,z])=>s>=a && s<=z);
export const nodeulOffset = s => offsetAt(bends[11],s);
export function getWorkerBridges() {
  return BR.map(b => {
    const d = b.decks[0], off = {};
    if (b.curve) for (let i=d.sA-20;i<=d.sB+20;i++) off[i] = offsetAt(b.curve,i);
    return {...b,...d,off};
  });
}
export let HAN_MASK_BBOX = [Infinity, Infinity, -Infinity, -Infinity];
const MASK_TOL = 80; // 수면 중복 도로 띠 마스킹 횡방향 여유 (m)

export function setHanBridgePacked(packed, rail) {
  HAN_BRIDGE_PACKED = packed || [];
  HAN_BRIDGE_PROFILES = HAN_BRIDGE_PACKED.map(unpackProfile);
  BR = HAN_BRIDGE_PROFILES.map(maskBounds);
  surfaces = BR.flatMap((b,i) => {
    if (!rail?.[i] || ![1,6,10,20].includes(i)) return [b];
    // Use the same graded slab for picking, underpass clearance and walls.
    return rail[i].flatMap((path,j) => path.slice(1).map(([x,z,h],k) => {
      const [x1,z1,y] = path[k], len = Math.hypot(x-x1,z-z1);
      const single = i===10 && j>=4, w = single ? 5.6 : 4.5;
      const d = { w, t:1.85, sA:0, sa:len, sb:len, sB:len, yA:y+.3, D:h+.3, yB:h+.3, side:single?0:j%2?1:-1 };
      return maskBounds({x1,z1,ux:(x-x1)/len,uz:(z-z1)/len,w,sw0:0,sw1:len,decks:[d]});
    }));
  });
  HAN_MASK_BBOX = BR.reduce((a, b) => [Math.min(a[0], b.x0), Math.min(a[1], b.z0), Math.max(a[2], b.x1b), Math.max(a[3], b.z1b)], [Infinity, Infinity, -Infinity, -Infinity]);
}

function unpackProfile(a, bi) {
  const [st, w, x1, z1, ux, uz, sw0, sw1] = a, decks = [];
  for (let i = 8, k = 0; i + 6 < a.length; i += 7, k++) {
    decks.push({ D: a[i], sA: a[i + 1], yA: a[i + 2], sa: a[i + 3], sb: a[i + 4], sB: a[i + 5], yB: a[i + 6], w: k ? Math.round(w * 8.2) / 10 : w, t: k ? 1.4 : 2.2, med: !k && w >= 26 && ![1, 6, 10, 12, 15, 20].includes(bi) });
  }
  return { curve:bends[bi], style: STYLES[st], w, x1, z1, ux, uz, sw0, sw1, decks };
}

// 상판 상면 고도 (선형 3구간: 시점램프 → 수평 상판 → 종점램프)
export function deckYAt(d, s) {
  if (s <= d.sa) return d.yA + (d.D - d.yA) * (s - d.sA) / Math.max(1e-6, d.sa - d.sA);
  if (s >= d.sb) return d.D + (d.yB - d.D) * (s - d.sb) / Math.max(1e-6, d.sB - d.sb);
  return d.D;
}

function maskBounds(b) {
  let s0 = Math.min(b.sw0, ...b.decks.map(d => d.sA)), s1 = Math.max(b.sw1, ...b.decks.map(d => d.sB));
  const hw = b.w * 0.5 + MASK_TOL + Math.max(0,...(b.curve||[]).map(p=>Math.abs(p[1]))), nx = -b.uz, nz = b.ux;
  const xs = [], zs = [];
  for (const s of [s0, s1]) for (const o of [-hw, hw]) { xs.push(b.x1 + b.ux * s + nx * o); zs.push(b.z1 + b.uz * s + nz * o); }
  return { ...b, nx, nz, x0: Math.min(...xs), x1b: Math.max(...xs), z0: Math.min(...zs), z1b: Math.max(...zs) };
}

export function bboxTouchesHanBridges(x0, z0, x1, z1) {
  for (const b of BR) if (!(x1 < b.x0 || x0 > b.x1b || z1 < b.z0 || z0 > b.z1b)) return true;
  return false;
}

function forDecks(x, z, pad, fn) {
  for (const b of surfaces) {
    if (x < b.x0 - pad || x > b.x1b + pad || z < b.z0 - pad || z > b.z1b + pad) continue;
    const px = x - b.x1, pz = z - b.z1, s = px * b.ux + pz * b.uz, sl = px * b.nx + pz * b.nz - offsetAt(b.curve,s);
    for (const d of b.decks) fn(b, d, s, sl, Math.abs(sl));
  }
}

// 교량 상판 위(반폭 + latTol 이내, 램프 포함 구간)이면 maxY 이하 가장 높은 상판 상면 y, 아니면 null. 2층이면 상층 우선.
export function bridgeSurfaceAt(x, z, latTol = 1.5, maxY = Infinity) {
  let best = null;
  forDecks(x, z, 0, (_, d, s, _s, lat) => {
    if (s >= d.sA && s <= d.sB && lat <= d.w * 0.5 + latTol) {
      const y = deckYAt(d, s);
      if (y <= maxY && (best === null || y > best)) best = y;
    }
  });
  return best;
}

// 교량 상판 밑면(천장) 충돌: [y0, y1] 구간이 상판 슬래브 [top - d.t, top]를 아래에서 침범하면 최저 밑면 y, 아니면 Infinity
export function bridgeCeilAt(x, z, y0, y1) {
  let best = Infinity;
  forDecks(x, z, 0, (_, d, s, _s, lat) => {
    if (s >= d.sA && s <= d.sB && lat <= d.w * 0.5 + 0.35) {
      const top = deckYAt(d, s), bot = top - d.t;
      if (y0 < top - 0.35 && y1 > bot && bot < best) best = bot;
    }
  });
  return best;
}

// 교량 좌우 난간,중앙분리대,슬래브 측면 수평 충돌 (상판 주행 차량/보행자 이탈,관통 방지)
export function pushBridgeWalls(p, r, y, hitOut) {
  let hit = null;
  forDecks(p.x, p.z, r, (b, d, s, sl, lat) => {
    if (s < d.sA + 1.5 || s > d.sB - 1.5) return;
    const top = deckYAt(d, s), hw = d.w * 0.5, sg = sl < 0 ? -1 : 1, out = lat > hw + 0.18;
    if (d.side && sg!==d.side) return;
    if (y >= (out ? top - d.t : top - 0.35) && y <= top + 1.25 && lat > hw - r && lat < hw + r) {
      const dl = (out ? hw + r + 0.01 : hw - r - 0.01) - lat, dir = sg * (out ? 1 : -1);
      p.x += b.nx * sg * dl; p.z += b.nz * sg * dl;
      hit = hitOut; hit.nx = b.nx * dir; hit.nz = b.nz * dir; hit.b = d;
    } else if (d.med && !inTurnGap(b,s) && y >= top - 0.15 && y <= top + 0.95 && lat < 0.28 + r) {
      const dl = 0.29 + r - lat;
      p.x += b.nx * sg * dl; p.z += b.nz * sg * dl;
      hit = hitOut; hit.nx = b.nx * sg; hit.nz = b.nz * sg; hit.b = d;
    }
  });
  return hit;
}

// 27개 교량 수면 구간 회랑(본류 수면 위, 축 ± 반폭+80m) 내부 여부 → Overture/OSM 평면 교량 도로 띠, AI 차량 경로 마스킹
export function inHanBridgeWaterCorridor(x, z, tol = MASK_TOL) {
  for (const b of BR) {
    if (x < b.x0 || x > b.x1b || z < b.z0 || z > b.z1b) continue;
    const px = x - b.x1, pz = z - b.z1, s = px * b.ux + pz * b.uz;
    if (s < b.sw0 - 5 || s > b.sw1 + 5) continue;
    if (Math.abs(px * b.nx + pz * b.nz - offsetAt(b.curve,s)) <= b.w * 0.5 + tol) return true;
  }
  return false;
}

// 폴리라인 [[x,z],...]를 수면 회랑 구간에서 잘라 육상 run 배열로 분할 (최대 step m 재샘플링)
export function splitPolylineOutsideHanWater(pts, step = 8) {
  const runs = [];
  let run = [];
  const push = (x, z) => {
    if (inHanBridgeWaterCorridor(x, z)) { if (run.length > 1) runs.push(run); run = []; }
    else run.push([x, z]);
  };
  push(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const m = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= m; k++) push(ax + (bx - ax) * k / m, az + (bz - az) * k / m);
  }
  if (run.length > 1) runs.push(run);
  return runs;
}
