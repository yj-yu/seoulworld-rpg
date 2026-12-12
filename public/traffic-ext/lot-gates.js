// [BLDG-A] V56 regional station and market parking lots: cars drive in through the lot gate, park nose in, and later back out and drive
// off again, busiest at the station and market peak hours. ESTIMATED throughout: the lots are OpenStreetMap amenity=parking outlines
// (ODbL) at the big KTX stations (Busan, Dongdaegu, Daejeon, Gwangju-Songjeong) and markets (Daegu Seomun; Daejeon Jungang shares
// the Daejeon station lots next door), but the gate, aisle, stalls, kerb lanes (public/data/lot-gates.json, scripts/bake-lot-gates.mjs)
// and every number below (visits by hour, dwell, gaps) are guesses, not counts.
//
// Each lot within NEAR_R of the player gets N fixed actors (CAR_KINDS, generic parked models and colours). src/traffic/index.js binds
// every actor to one of its parked vehicle slots like the rest area actors (traffic-ext/rest-stops.js, whose way, pose and footprint
// helpers this module uses), calls frame() every frame and puts the movers on the road into its obstacle grid, so the traffic behind
// one slows and waits. An actor:
//   away    hidden; arrives when its gap is over: it starts on the kerb lane upstream of the gate, at the nearest point that is out of
//           view and START_MIN m from the player (or START_FAR m away), clear of traffic, drives along the lane, turns in at the gate,
//           up the aisle and nose first into a free stall (its two neighbours free too)
//   parked  stands for its dwell
//   out     backs out into the aisle (the tail towards the far end), drives back to the gate, waits there for a gap in the traffic and
//           turns onto the kerb lane downstream; hidden at the end, or sooner once out of view and HIDE m from the player
// One actor moves at a time per lot (an arrival from the gate to its stall, or a departure from its stall onto the road), so moves in
// the lot never meet. On the lane a mover holds while the front of its way over the stopping distance + 2 m would touch a traffic car.
// Visits follow the hour (SHARE_ST stations: morning and evening rush; SHARE_MK markets: late morning and afternoon, quiet at night):
// dwell and gap both scale with 1 / share, so the lot keeps about the same fill and moves about SHARE times as often.
//
// [BLDG-A] V58 fuel stations as drive-through lots (setFuel): the regional forecourts public/traffic-ext/fuel-stations.js draws now
// (generic white canopy, no brand marks; the stations and their standing cars are estimated there) within FUEL_R m, the FUEL_N nearest,
// get one actor per pump lane its standing cars leave free (model x = SLOT x * depth scale; lane 0 stops at the front pump). A car comes
// along the kerb lane (ctx.kerbLane: the live regional graph's kerb lane through the forecourt front, traffic heading model +z with the
// forecourt on its right), turns in at the upstream end, stops at its pump for FUEL_DWELL s, drives on out of the downstream end and
// back onto the kerb lane. Visits by hour SHARE_FU; dwell does not scale with the hour, the gap does.
//
// [BLDG-A] V59 bay lines (gpu-a shots-1213-p 2: the lot floor is plain asphalt, so the parked cars looked set down at random): with
// opts { THREE, scene, heightAt } the station and market lots near the player get generic white bay lines (bayLines: the two side lines
// of every stall, shared with its neighbour, STALL_LEN long, and the aisle edge line along each run), LINE_W wide, LINE_UP over the
// ground, in 1 m pieces; one merged mesh 'lot-bay-lines' (vertex colours, the same Lambert program as the road works mesh, no texture;
// draw call +1 only near a lot),
// rebuilt when the lots near the player change or the ground under them does (terrain loading).
import { poseAt, foot, sat } from './rest-stops.js';
import { SLOT, staticSlots } from './fuel-stations.js';

const { floor: Mfloor, hypot: Mhypot, min: Mmin, max: Mmax, sqrt: Msqrt, sin: Msin, cos: Mcos, atan2: Matan2 } = Math;
// parked kind numbers (src/traffic/index.js PK_K): 0 sedan, 1 sedan_l, 2 suv, 3 suv_mid, 4 kcar_box, 5 ev
export const CAR_KINDS = [0, 2, 1, 3, 5, 0, 4, 2], NEAR_R = 260, START_MIN = 45, START_FAR = 160, HIDE = 90, ACTORS_PER_STALL = 3;
// seconds at share 1 (scaled by 1 / share): dwell 2.5 to 7 min, gap 20 s to 1.5 min
export const DWELL = [150, 420], GAP = [20, 90], SHARE_MIN = 0.03;
// relative visits by hour (estimated): stations peak 07 to 09 and 17 to 20, markets 10 to 12 and 14 to 17 (closed at night)
export const SHARE_ST = [0.05, 0.03, 0.03, 0.03, 0.05, 0.15, 0.45, 0.9, 1, 0.7, 0.5, 0.5, 0.55, 0.5, 0.5, 0.5, 0.65, 0.9, 1, 0.9, 0.6, 0.4, 0.25, 0.1];
export const SHARE_MK = [0.03, 0.03, 0.03, 0.03, 0.03, 0.05, 0.1, 0.25, 0.5, 0.8, 1, 1, 0.85, 0.7, 0.9, 1, 1, 0.8, 0.5, 0.3, 0.15, 0.05, 0.03, 0.03];
// fuel stations (estimated): busiest 07 to 09 and 17 to 20, open but quiet at night; filling 50 to 130 s, gap 40 s to 2.5 min at share 1
export const LINE_W = 0.1, LINE_UP = 0.05, LINE_COL = [0.83, 0.83, 0.79], STALL_LEN = 5;
export const GAP_BACK = 30, GAP_MIN = 14, GAP_WAIT = 6, LANE_LAT = 2.2;
export const FUEL_R = 180, FUEL_N = 3, FUEL_DWELL = [50, 130], FUEL_GAP = [40, 150], FUEL_LEAD = 12, FUEL_BACK = 320, FUEL_FWD = 140;
export const SHARE_FU = [0.1, 0.06, 0.05, 0.05, 0.08, 0.2, 0.45, 0.8, 0.9, 0.7, 0.6, 0.6, 0.65, 0.6, 0.6, 0.65, 0.75, 0.9, 1, 0.8, 0.55, 0.35, 0.25, 0.15];
const V_ROAD = 9, V_TURN = 4, V_LOT = 3.5, V_REV = 1.3, ACC = 2, BEND_A = 0.5;
const rh = (a, b, c = 0) => { const s = Msin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Mfloor(s); };
export const shareAt = (kind, h) => { const T = kind === 'market' ? SHARE_MK : kind === 'fuel' ? SHARE_FU : SHARE_ST, a = ((h % 24) + 24) % 24, i = Mfloor(a), f = a - i; return T[i] * (1 - f) + T[(i + 1) % 24] * f; };

// a lot from a public/data/lot-gates.json row: gate g0, aisle direction w, its left l, stalls with side and depth, kerb lanes
export function lotOf(row, sites) {
  const [id, si, c, g0, w, D, S, wIn, wOut] = row, l = [-w[1], w[0]], site = sites[si];
  const stalls = S.map(([x, z, yaw], k) => { const dx = x - g0[0], dz = z - g0[1]; return { k, x, z, yaw, d: dx * w[0] + dz * w[1], sd: Math.sign(dx * l[0] + dz * l[1]) }; });
  return { id, site: site[0], kind: site[1], c, g0, w, l, D, stalls, wIn, wOut, cx: g0[0] + w[0] * D / 2, cz: g0[1] + w[1] * D / 2 };
}
// a fuel lot from a drawn station ({ key, x, z, yaw, sl, sd, cb, y }): model frame (+z forward = traffic heading, +x = road side), pump
// lanes free of standing cars, a stall per lane (lane x = 0 stops at the front pump), ways traced later (frame, ctx.kerbLane)
const keyId = k => { let h = 7; for (let i = 0; i < k.length; i++) h = (Math.imul(h, 31) + k.charCodeAt(i)) >>> 0; return h % 1e6 + 1e6; };
export function fuelLot(st) {
  const fx = Msin(st.yaw), fz = Mcos(st.yaw), hl = 10 * st.sl, hd = 7 * st.sd, used = new Set(staticSlots(st.cb).map(i => SLOT[i][0]));
  const M = (a, c) => [st.x + fz * a + fx * c, st.z - fx * a + fz * c];
  const stalls = [[1, 0], [3, 2.6], [0, 0]].filter(([i]) => !used.has(SLOT[i][0])).map(([i, mz], k) => { const mx = SLOT[i][0] * st.sd, [x, z] = M(mx, mz); return { k, mx, mz, x, z, yaw: st.yaw, sd: 0, d: 0 }; });
  return { id: keyId(st.key), key: st.key, kind: 'fuel', through: true, st, fx, fz, hl, hd, M, y: st.y + 0.12, stalls, wIn: null, wOut: null, cx: st.x, cz: st.z, tr: -1e9 };
}
// model coordinates of a world point
const toModel = (L, x, z) => { const dx = x - L.st.x, dz = z - L.st.z; return [dx * L.fz - dz * L.fx, dx * L.fx + dz * L.fz]; };
// trace the kerb lane through the forecourt front: lane points upstream (model z < -hl - FUEL_LEAD) and downstream (> hl + FUEL_LEAD)
// V61: FUEL_BACK m upstream (was 140, which left no start out of view or START_FAR away with the player looking at the forecourt), and
// traced again every FUEL_RETRACE s while the upstream part is short (the roads around were still loading), keeping the longer trace
export const FUEL_RETRACE = 10;
const lineLen = P => { let t = 0; for (let i = 1; i < P.length; i++) t += Mhypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); return t; };
export function traceFuel(L, ctx) {
  const P = ctx.kerbLane?.(...L.M(L.hd + 2, 0), L.st.yaw, FUEL_BACK, FUEL_FWD);
  if (!P) return false;
  const m = P.map(([x, z]) => toModel(L, x, z));
  // the lane is on the road side (model x beyond the forecourt front) and runs along +z; from the point nearest the forecourt middle back
  // to the last point FUEL_LEAD m before its upstream end and on to the first one FUEL_LEAD m past its downstream end (a trace round a
  // corner upstream can come back within the forecourt's z range on the side road)
  let ic = -1; for (let i = 0; i < m.length; i++) if (m[i][0] > L.hd + 0.5 && m[i][0] < L.hd + 25 && (ic < 0 || Math.abs(m[i][1]) < Math.abs(m[ic][1]))) ic = i;
  if (ic < 0) return false;
  let i0 = ic, i1 = ic; while (i0 > 0 && m[i0][1] > -L.hl - FUEL_LEAD) i0--; while (i1 < m.length - 1 && m[i1][1] <= L.hl + FUEL_LEAD) i1++;
  if (i0 < 4 || m[i0][1] > -L.hl - FUEL_LEAD || m[i1][1] <= L.hl + FUEL_LEAD || P.length - i1 < 5) return false;
  if (!m.slice(i0, i1 + 1).every(([a]) => a > L.hd + 0.5 && a < L.hd + 25)) return false;
  const wIn = P.slice(0, i0 + 1), n = lineLen(wIn);
  if (L.wIn && n <= L.wInLen) return false;
  L.wIn = wIn; L.wOut = P.slice(i1); L.wInLen = n; L.short = n < FUEL_BACK - L.hl - FUEL_LEAD - 30;
  return true;
}
// round the corners of a polyline (points rc m either side of each corner), then Chaikin-smooth it; [x, z, road flag]
const round = (P, rc) => {
  const Q = [P[0]];
  for (let i = 1; i < P.length - 1; i++) {
    const [a, b, c] = [P[i - 1], P[i], P[i + 1]], l0 = Mhypot(b[0] - a[0], b[1] - a[1]), l1 = Mhypot(c[0] - b[0], c[1] - b[1]);
    if (l0 > 2 * rc) Q.push([b[0] + (a[0] - b[0]) * rc / l0, b[1] + (a[1] - b[1]) * rc / l0, b[2]]);
    Q.push(b);
    if (l1 > 2 * rc) Q.push([b[0] + (c[0] - b[0]) * rc / l1, b[1] + (c[1] - b[1]) * rc / l1, b[2]]);
  }
  Q.push(P.at(-1));
  for (let k = 0; k < 3; k++) {
    const R = [Q[0]];
    for (let i = 0; i + 1 < Q.length; i++) { const [a, b] = [Q[i], Q[i + 1]]; R.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]); }
    R.push(Q.at(-1)); Q.length = 0; Q.push(...R);
  }
  return Q;
};
const piece = (pts, rev = false, rc = 3) => { const P = round(pts, rc), S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Mhypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return { P, S, L: S.at(-1), rev }; };
export const wayLen = way => way.reduce((t, w) => t + w.L, 0);
const A = (L, k, o = 0) => [L.g0[0] + L.w[0] * k + L.l[0] * o, L.g0[1] + L.w[1] * k + L.l[1] * o, 0];
// in: kerb lane (road flag 1) to the lane point opposite the gate, the gate, up the aisle and round into the stall; sLane: way metres
// at the lane point opposite the gate (where it turns in)
export function wayIn(L, st) {
  if (L.through) {
    const w = [piece([...L.wIn.map(([x, z]) => [x, z, 1]), [...L.M(st.mx, -L.hl + 1.5), 0], [...L.M(st.mx, st.mz), 0]], false, 5)];
    let bd = Infinity; const [lx, lz] = L.wIn.at(-1), P = w[0].P;
    for (let i = 0; i < P.length; i++) { const d = Mhypot(P[i][0] - lx, P[i][1] - lz); if (d < bd) { bd = d; w.sLane = w[0].S[i]; } }
    // V61 bends of the traced lane before the turn in (a corner the trace went round): the heading turns over BEND_A within 8 m
    const S = w[0].S, dir = i => Matan2(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); w.bends = [];
    for (let i = 0, j = 0; i + 1 < P.length && S[i] < w.sLane - 15; i++) {
      while (j + 1 < P.length - 1 && S[j] < S[i] + 8) j++;
      let da = Math.abs(dir(j) - dir(i)); if (da > Math.PI) da = 2 * Math.PI - da;
      if (da > BEND_A && !(w.bends.at(-1) > S[i] - 8)) w.bends.push(S[i] + 4);
    }
    return w;
  }
  const lane = L.wIn.map(([x, z]) => [x, z, 1]), w = [piece([...lane, A(L, 0), A(L, 2), A(L, st.d - 5.5), A(L, st.d, st.sd * 1), [st.x, st.z, 0]], false, 3.5)];
  let sLane = 0, bd = Infinity; const [lx, lz] = L.wIn.at(-1), P = w[0].P;
  for (let i = 0; i < P.length; i++) { const d = Mhypot(P[i][0] - lx, P[i][1] - lz); if (d < bd) { bd = d; sLane = w[0].S[i]; } }
  w.sLane = sLane; return w;
}
// out: back out of the stall to the aisle 5 m deeper (nose towards the gate), drive to the gate and onto the lane downstream; sGate: way
// metres where it reaches the lane
// the join pose of a way out: the lane's first point, heading along the lane (to its first point 5 m or more on)
export function joinOf(wOut) {
  const [x, z] = wOut[0]; let k = 1; while (k < wOut.length - 1 && Mhypot(wOut[k][0] - x, wOut[k][1] - z) < 5) k++;
  return [x, z, Math.atan2(wOut[k][0] - x, wOut[k][1] - z)];
}
export function wayOut(L, st) {
  const w = wayOut0(L, st); w.join = joinOf(L.wOut); return w;
}
function wayOut0(L, st) {
  if (L.through) {
    const w = [piece([[...L.M(st.mx, st.mz), 0], [...L.M(st.mx, L.hl - 1.5), 0], ...L.wOut.map(([x, z]) => [x, z, 1])], false, 5)];
    let bd = Infinity; const [lx, lz] = L.wOut[0], P = w[0].P;
    for (let i = 0; i < P.length; i++) { const d = Mhypot(P[i][0] - lx, P[i][1] - lz); if (d < bd) { bd = d; w.sGate = w[0].S[i]; } }
    return w;
  }
  const back = piece([[st.x, st.z, 0], A(L, st.d, st.sd * 1), A(L, st.d + 5)], true, 2.5);
  const fwd = piece([A(L, st.d + 5), A(L, 2), A(L, 0), ...L.wOut.map(([x, z]) => [x, z, 1])], false, 3.5);
  const w = [back, fwd]; let bd = Infinity; const [lx, lz] = L.wOut[0];
  for (let i = 0; i < fwd.P.length; i++) { const d = Mhypot(fwd.P[i][0] - lx, fwd.P[i][1] - lz); if (d < bd) { bd = d; w.sGate = back.L + fwd.S[i]; } }
  return w;
}

// bay line centre lines of a lot (not a fuel lot): [[x0, z0, x1, z1], ...]. Per aisle side, stalls in order along the aisle: a side
// line between neighbours (at their midpoint when they are under 3.5 m apart, else 1.25 m past each), STALL_LEN long from the aisle edge
// (AISLE_HALF from the aisle line, or the stall's own offset less half its length), and one aisle edge line along each run of stalls
export function bayLines(L) {
  if (L.through) return [];
  const out = [], P = (d, o) => [L.g0[0] + L.w[0] * d + L.l[0] * o, L.g0[1] + L.w[1] * d + L.l[1] * o];
  for (const sd of [-1, 1]) {
    const S = L.stalls.filter(s => s.sd === sd).sort((a, b) => a.d - b.d); if (!S.length) continue;
    const off = S.reduce((t, s) => t + ((s.x - L.g0[0]) * L.l[0] + (s.z - L.g0[1]) * L.l[1]) * sd, 0) / S.length, o0 = sd * (off - STALL_LEN / 2), o1 = sd * (off + STALL_LEN / 2);
    const cuts = [], runs = []; let r0 = S[0].d - 1.25;
    cuts.push(r0);
    for (let i = 1; i < S.length; i++) {
      if (S[i].d - S[i - 1].d < 3.5) cuts.push((S[i].d + S[i - 1].d) / 2);
      else { cuts.push(S[i - 1].d + 1.25, S[i].d - 1.25); runs.push([r0, S[i - 1].d + 1.25]); r0 = S[i].d - 1.25; }
    }
    cuts.push(S[S.length - 1].d + 1.25); runs.push([r0, S[S.length - 1].d + 1.25]);
    for (const d of cuts) out.push([...P(d, o0), ...P(d, o1)]);
    for (const [a, b] of runs) out.push([...P(a, o0), ...P(b, o0)]);
  }
  return out;
}
export function createLotGates(data, opts = {}) {
  const lots = new Map(), stats = { lots: 0, placed: 0, arrivals: 0, parks: 0, departures: 0, gone: 0, waits: 0, held: 0, gateWaits: 0, gateS: 0, heldS: 0, gateN: 0, gateMax: 0, lines: 0 };
  const rows = (data?.lots || []).map(r => lotOf(r, data.sites));
  let fuel = [];
  function addLot(lot, now, hour) {
    const n = lot.through ? lot.stalls.length : Mmin(CAR_KINDS.length, Mfloor(lot.stalls.length / ACTORS_PER_STALL)), A0 = [];
    for (let k = 0; k < n; k++) A0.push({ lot, lg: true, j: CAR_KINDS[k], k, st: 'away', next: 0, way: null, s: 0, v: 0, L: 0, stall: null, x: 0, z: 0, yaw: 0, n: 0, show: false, im: null, i: -1, foot: null });
    const Lr = { lot, A: A0, take: new Set() };
    // steady state: parked with the chance its visits fill (dwell / (dwell + gap)), by a hash
    const sh = Mmax(SHARE_MIN, shareAt(lot.kind, hour)), fill = lot.through ? (FUEL_DWELL[0] + FUEL_DWELL[1]) / (FUEL_DWELL[0] + FUEL_DWELL[1] + (FUEL_GAP[0] + FUEL_GAP[1]) / sh) : (DWELL[0] + DWELL[1]) / (DWELL[0] + DWELL[1] + GAP[0] + GAP[1]);
    for (const a of A0) {
      if (rh(lot.id % 1e6, a.k, 3) < fill * (lot.through ? 1 : Mmin(1, sh * 3)) && park(Lr, a, now, rh(lot.id % 1e6, a.k, 4), sh)) { a.st = 'parked'; a.show = true; stats.placed++; }
      else a.next = now + gapOf(sh, rh(lot.id % 1e6, a.k, 5), lot.through);
    }
    lots.set(lot.id, Lr); stats.lots = lots.size;
    return Lr;
  }
  const gapOf = (sh, u, f) => (f ? FUEL_GAP[0] + u * (FUEL_GAP[1] - FUEL_GAP[0]) : GAP[0] + u * (GAP[1] - GAP[0])) / sh;
  const dwellOf = (sh, u, f) => (f ? FUEL_DWELL[0] + u * (FUEL_DWELL[1] - FUEL_DWELL[0]) : (DWELL[0] + u * (DWELL[1] - DWELL[0])) / sh);
  // a free stall whose neighbours in the row (STALL_W 2.5 m on) are free too, picked by u
  function pickStall(Lr, u) {
    const S = Lr.lot.stalls, key = s => s.sd + ':' + Math.round(s.d * 2), has = new Map(S.map(s => [key(s), s]));
    const free = S.filter(s => !Lr.take.has(s.k) && [-2.5, 2.5].every(o => { const nb = has.get(s.sd + ':' + Math.round((s.d + o) * 2)); return !nb || !Lr.take.has(nb.k); }));
    if (!free.length) return null;
    const s = free[Mfloor(u * free.length) % free.length]; Lr.take.add(s.k); return s;
  }
  function park(Lr, a, now, u, sh) {
    const s = pickStall(Lr, u); if (!s) return false;
    a.stall = s; a.x = s.x; a.z = s.z; a.yaw = s.yaw; a.n = 0; a.until = now + dwellOf(sh, rh(Lr.lot.id % 1e6, a.k + now, 6), Lr.lot.through); a.foot = null;
    return true;
  }
  const busy = Lr => Lr.A.some(b => b.st === 'in' || b.st === 'out');
  // bay line mesh of the lots kept now (key = their ids; gy = ground heights it was built on, at each lot's gate and aisle end)
  const { THREE, scene, heightAt } = opts; let lineMesh = null, lineKey = '', lineMat = null, lineGY = [], lineT = 0;
  const lineLots = () => [...lots.values()].map(Lr => Lr.lot).filter(L => !L.through);
  const groundKey = () => lineLots().flatMap(L => [heightAt(L.g0[0], L.g0[1]), heightAt(L.cx, L.cz)]);
  function buildLines() {
    if (!THREE || !scene || !heightAt) return;
    const LL = lineLots(), key = LL.map(L => L.id).join(',');
    if (lineMesh) { scene.remove(lineMesh); lineMesh.geometry.dispose(); lineMesh = null; }
    lineKey = key; lineGY = groundKey(); stats.lines = 0;
    if (!LL.length) return;
    const Pp = [], C = [];
    for (const L of LL) for (const [x0, z0, x1, z1] of bayLines(L)) {
      const len = Mhypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(len)), ux = (x1 - x0) / len, uz = (z1 - z0) / len, hx = -uz * LINE_W / 2, hz = ux * LINE_W / 2;
      for (let k = 0; k < n; k++) {
        const ax = x0 + (x1 - x0) * k / n, az = z0 + (z1 - z0) * k / n, bx = x0 + (x1 - x0) * (k + 1) / n, bz = z0 + (z1 - z0) * (k + 1) / n;
        const v = [[ax - hx, az - hz], [ax + hx, az + hz], [bx + hx, bz + hz], [bx - hx, bz - hz]].map(([x, z]) => [x, heightAt(x, z) + LINE_UP, z]);
        for (const i of [0, 2, 1, 0, 3, 2]) { Pp.push(...v[i]); C.push(...LINE_COL); }
      }
      stats.lines++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(Pp, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals(); g.computeBoundingSphere();
    lineMat ||= new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    lineMesh = Object.assign(new THREE.Mesh(g, lineMat), { name: 'lot-bay-lines' });
    scene.add(lineMesh);
  }
  // want(px, pz, now, hour): actors of lots within NEAR_R of the player, in a fixed order (index.js binds them to parked slots)
  function want(px, pz, now, hour) {
    const out = [];
    // (a fuel lot goes too once its forecourt is no longer drawn)
    const fk = new Set(fuel.map(f => f.key));
    for (const Lr of lots.values()) if ((Mhypot(Lr.lot.cx - px, Lr.lot.cz - pz) > 900 || Lr.lot.through && !fk.has(Lr.lot.key)) && !busy(Lr)) lots.delete(Lr.lot.id);
    for (const lot of rows) {
      if (Mhypot(lot.cx - px, lot.cz - pz) > NEAR_R) continue;
      out.push(...(lots.get(lot.id) || addLot(lot, now, hour)).A);
    }
    // the FUEL_N nearest drawn forecourts within FUEL_R
    for (const f of fuel.map(f => [Mhypot(f.x - px, f.z - pz), f]).filter(([d]) => d < FUEL_R).sort((a, b) => a[0] - b[0]).slice(0, FUEL_N)) {
      const L = fuelLot(f[1]); if (!L.stalls.length) continue;
      out.push(...(lots.get(L.id) || addLot(L, now, hour)).A);
    }
    for (const Lr of lots.values()) for (const a of Lr.A) a.im = null;
    stats.lots = lots.size;
    if (lineLots().map(L => L.id).join(',') !== lineKey) buildLines();
    return out;
  }
  // a traffic car's footprint (ctx.cars: [{ x, z, yaw, len, wid }])
  const carFoot = c => { const fx = Msin(c.yaw), fz = Mcos(c.yaw), hl = c.len / 2, hw = c.wid / 2; return [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([l, w]) => [c.x + fx * l + fz * w, c.z + fz * l - fx * w]); };
  // the front of a's way over d m touches a traffic car (0.4 m clearance)
  function trafficAhead(a, d, ctx) {
    const C = ctx.cars?.(a.x, a.z, d + 12) || []; if (!C.length) return false;
    const F = []; for (let t = a.s + 1; t <= Mmin(a.L, a.s + d); t += 1.5) F.push(foot(poseAt(a.way, t), a.j));
    return C.some(c => { const Q = carFoot(c); return F.some(P => sat(P, Q, -0.4)); });
  }
  // the lane where a departure joins is clear: no traffic car in that lane (within LANE_LAT of the lane line through the join pose
  // way.join, heading the same way) from GAP_BACK m behind the join point to 8 m ahead of it. [BLDG-A] V59 (gpu-a shots-1213-p 2: gateWaits 577, held 812 frames in
  // 6 min at Dongdaegu): V56 also counted cars in the other lanes and in the opposite direction (lat < 5 m, any heading) over 35 m,
  // so a car at the gate of a busy road waited for a gap in every lane at once; the gap behind now shrinks after GAP_WAIT s of waiting
  // (a driver edging out into a shorter gap) to GAP_MIN m
  function laneClear(a, ctx) {
    const p = a.way.join, C = ctx.cars?.(p[0], p[1], GAP_BACK + 5) || [], hx = Msin(p[2]), hz = Mcos(p[2]);
    const back = a.gw > GAP_WAIT ? Mmax(GAP_MIN, GAP_BACK - (a.gw - GAP_WAIT) * 2) : GAP_BACK;
    return !C.some(c => { const dx = c.x - p[0], dz = c.z - p[1], al = dx * hx + dz * hz, lat = Math.abs(dx * hz - dz * hx); return lat < LANE_LAT && Msin(c.yaw) * hx + Mcos(c.yaw) * hz > 0.5 && al > -back && al < 8; });
  }
  // ctx: { unseen(x, z), dist(x, z), pose(a), cars?(x, z, r) }
  function frame(dt, now, hour, ctx) {
    // the ground under the lines changed (terrain tiles arrived): build them again, checked every 2 s
    if (lineMesh && heightAt && now - lineT > 2) { lineT = now; const gy = groundKey(); if (gy.some((y, i) => Math.abs(y - lineGY[i]) > 0.05)) buildLines(); }
    for (const Lr of lots.values()) {
      const lot = Lr.lot, sh = Mmax(SHARE_MIN, shareAt(lot.kind, hour)), f = lot.through;
      // a fuel lot traces its kerb lanes once the roads are there (every 5 s until it has them)
      if (f && (!lot.wIn && now - lot.tr > 5 || lot.short && now - lot.tr > FUEL_RETRACE)) { lot.tr = now; traceFuel(lot, ctx); }
      for (const a of Lr.A) {
        if (a.st === 'away') {
          if (now < a.next || !a.im || busy(Lr)) continue;
          if (f && !lot.wIn) { a.next = now + 5; continue; }
          const s = pickStall(Lr, rh(lot.id % 1e6 + now, a.k, 7)); if (!s) { a.next = now + 20; continue; }
          const w = wayIn(lot, s), clear = q => !(ctx.cars?.(q[0], q[1], 14) || []).length;
          let s0 = -1, p = null;
          for (let t = Mmax(0, w.sLane - 30); t >= 0; t -= 10) { const q = poseAt(w, t), d = ctx.dist(q[0], q[1]); if ((ctx.unseen(q[0], q[1]) && d >= START_MIN || d >= START_FAR) && clear(q)) { s0 = t; p = q; break; } }
          if (s0 < 0) { Lr.take.delete(s.k); a.next = now + 4; stats.waits++; continue; }
          a.stall = s; a.way = w; a.L = wayLen(w); a.s = s0; a.v = V_ROAD; a.st = 'in'; a.show = true; a.x = p[0]; a.z = p[1]; a.yaw = p[2]; a.n = p[3]; a.foot = foot(p, a.j); stats.arrivals++;
        } else if (a.st === 'parked') {
          if (now < a.until || !a.im) continue;
          if (busy(Lr) || f && !lot.wOut) { a.until = now + 2; stats.waits++; continue; }
          a.way = wayOut(lot, a.stall); a.L = wayLen(a.way); a.s = 0; a.v = 0; a.gw = 0; a.st = 'out'; stats.departures++;
        }
        if (a.st !== 'in' && a.st !== 'out') continue;
        const p = poseAt(a.way, a.s), k = p[4], w = a.way[k];
        let rest = 0; for (let i = 0, t = a.s; i <= k; i++) { if (i < k) t -= a.way[i].L; else rest = a.way[i].L - t; }
        // speed: on the lane V_ROAD, slowing to V_TURN over the 20 m before the turn in; V_LOT in the lot, V_REV backing; brake to each piece end
        const turnIn = a.st === 'in' ? a.way.sLane - a.s : Infinity, vmax = w.rev ? V_REV : p[3] > 0.5 && turnIn > 0 ? Mmin(V_ROAD, V_TURN + Mmax(0, turnIn - 5) * 0.35) : a.st === 'out' && p[3] > 0.5 ? V_ROAD : V_LOT;
        let vt = a.st === 'in' || k < a.way.length - 1 ? Mmin(vmax, Msqrt(2 * ACC * Mmax(0, rest)) + 0.3) : vmax;
        // V61 round a bend of the lane (a fuel trace round a corner) at V_TURN, slowing over the metres before it as before the turn in
        if (a.st === 'in' && a.way.bends) for (const b of a.way.bends) if (b - a.s > -6) { vt = Mmin(vt, V_TURN + Mmax(0, b - 5 - a.s) * 0.35); break; }
        // a departure waits at the gate for a gap in the traffic; on the lane a mover holds behind traffic
        // gateWaits and held count frames (as V56); gateS, heldS the seconds and gateN the departures that had to stop at the gate
        if (a.st === 'out' && a.s < a.way.sGate - 2 && a.s + 6 + a.v * a.v / (2 * ACC) >= a.way.sGate - 2 && !laneClear(a, ctx)) { vt = Mmin(vt, Mmax(0, (a.way.sGate - 4 - a.s) * 0.8)); stats.gateWaits++; stats.gateS += dt; if (!a.gw) stats.gateN++; a.gw = (a.gw || 0) + dt; }
        else if (a.st === 'out' && a.gw && a.s >= a.way.sGate - 2) { stats.gateMax = Mmax(stats.gateMax, a.gw); a.gw = 0; }
        if (p[3] > 0.2 && !w.rev && trafficAhead(a, 2 + a.v * a.v / (2 * ACC) + a.v * 0.5, ctx)) { vt = 0; stats.held++; stats.heldS += dt; }
        a.v = vt < a.v ? Mmax(vt, a.v - ACC * 2.5 * dt) : Mmin(vt, a.v + ACC * dt);
        a.s = Mmin(a.L, a.s + a.v * dt);
        const q = poseAt(a.way, a.s); a.x = q[0]; a.z = q[1]; a.yaw = q[2]; a.n = q[3]; a.foot = foot(q, a.j);
        if (a.st === 'in' && a.s >= a.L - 0.05) { a.st = 'parked'; a.until = now + dwellOf(sh, rh(lot.id % 1e6, a.k + now, 6), f); a.way = null; a.v = 0; a.n = 0; a.foot = null; stats.parks++; }
        else if (a.st === 'out' && (a.s >= a.L - 0.05 || a.s > a.way.sGate + 10 && ctx.unseen(a.x, a.z) && ctx.dist(a.x, a.z) > HIDE)) {
          Lr.take.delete(a.stall.k); a.stall = null; a.way = null; a.foot = null; a.st = 'away'; a.show = false; a.next = now + gapOf(sh, rh(lot.id % 1e6 + now, a.k, 8), f); stats.gone++;
        }
      }
      for (const a of Lr.A) if (a.im) ctx.pose(a);
    }
  }
  // movers on the road (index.js puts them in its obstacle grid): [x, z, yaw, j]
  function* onRoad() { for (const Lr of lots.values()) for (const a of Lr.A) if ((a.st === 'in' || a.st === 'out') && a.show && a.n > 0.2) yield a; }
  // setFuel(list): the forecourts fuel-stations.js draws now (api.drawn(), both station sets), before want()
  const setFuel = list => { fuel = list || []; };
  const dispose = () => { if (lineMesh) { scene.remove(lineMesh); lineMesh.geometry.dispose(); lineMesh = null; } lineMat?.dispose(); };
  return { want, frame, onRoad, setFuel, dispose, stats, rows, get lots() { return lots; }, get lineMesh() { return lineMesh; } };
}
