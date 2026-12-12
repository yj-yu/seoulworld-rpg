// [BLDG-B] Regional downtown lane lamps (gpu-a shots-1213-y, Friday 21 h: Chungjang-ro 35.1478,126.9168 and Dongseong-ro 35.8680,128.5970
//   had no lamp within 80 m, the lanes lit by shop windows only). Street lamps (src/props/streetlight-placement.js) stand on c1 and c2
//   roads and on c3 roads of C3_LIT_W (7 m) or more; the narrow shopping lanes of the old downtowns (c3 under 7 m, alleys c4 and c5,
//   pedestrian streets c6) got none. Procedural ESTIMATE (no lamp positions in any data set): regional chunks only (not in the Seoul
//   manifest), inside the nightlife downtowns (public/traffic-ext/nightlife.js NIGHT_SPOTS, full radius).
// Lamps: on those ways, stations every 20 m of the world projection of each segment on its own direction (the same spots when a way is
//   split at a chunk edge), sides alternating by station; the foot at half width + 0.4 m (on a pedestrian street also tried 0.5 m inside
//   its edge), the arm 0.6 m back over the way. Not where a lit road (c1, c2, or c3 of 7 m or more) runs within 10 m (the street lamps light
//   it), 14 m or more apart; dropped if the foot is in a building or 0.3 m from a carriageway (class <= 5), or the head is in a building,
//   or on a pedestrian street of ped-streets.js (its own lamps and pools; PED_CLR).
//   Pedestrian-scale pole 0.12 x 4.5 m, head; pool 9 m across (POOL half sizes; the street lamp pool material, shared like
//   promenades.js), less than the 14 m between lamps, so no two pools of this layer add up (the white pools of 1213-x and 1213-y).
// Meshes: unit boxes downtown-lamps (Lambert + instanceColor, DC +1); at night heads downtown-lamp-heads and pools downtown-lamp-pools
// (DC +2 at night only). No collider. Outside the bundle (public/props, outside totalJS): src/street-props-bundle.js loads it on first use.
import { NIGHT_SPOTS } from '../traffic-ext/nightlife.js';
import { PED_STREETS } from './ped-streets-data.js';
export const SPACING = 20, GAP = 14, LIT_CLR = 10, C3_LIT_W = 7, POLE_H = 4.5, ARM = 0.6, POOL = [4.5, 4.5];
// the ways this layer lights: c3 narrower than C3_LIT_W, alleys c4 and c5, pedestrian streets c6
export const laneOf = r => (r.c === 3 && r.w < C3_LIT_W) || r.c === 4 || r.c === 5 || r.c === 6;
const litRoad = r => r.c <= 2 || (r.c === 3 && r.w >= C3_LIT_W);
// the pedestrian streets of public/props/ped-streets.js (Chungjang-ro, Dongseong-ro, Gwangbok-ro, Eunhaeng-dong) have their own lamps
// with pools: no lamp of this layer on a piece of them or within PED_CLR m of its edge (two pool layers on one street added up white)
export const PED_CLR = 3;
let PG = null;
const pedGrid = () => {
  if (PG) return PG;
  PG = new Map();
  for (const q of PED_STREETS.p) { const k = Math.floor(q[0] / 25) * 100003 + Math.floor(q[1] / 25); let l = PG.get(k); if (!l) PG.set(k, l = []); l.push(q); }
  return PG;
};
export const onPed = (x, z) => {
  const G = pedGrid(), i0 = Math.floor(x / 25), j0 = Math.floor(z / 25);
  for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const [px, pz, yaw, len, hw] of G.get(i * 100003 + j) || []) {
    const ux = Math.sin(yaw), uz = Math.cos(yaw), dx = x - px, dz = z - pz;
    if (Math.abs(dx * ux + dz * uz) <= len / 2 + PED_CLR && Math.abs(dx * uz - dz * ux) <= hw + PED_CLR) return true;
  }
  return false;
};
export function make(L) {
  const { THREE, createStreetProps, pip, isBldg, mergeParts, run } = L;
  const { max: Mmax, min: Mmin, floor: Mfloor, hypot: Mhypot, atan2: Matan2, abs: Mabs, cos: Mcos, sin: Msin, round: Mround, PI } = Math;
  const lin = c => c.map(v => v ** 2.2);
  const POLE = lin([0.24, 0.25, 0.27]), HEAD = lin([0.96, 0.93, 0.82]);
  const isKr = (o, { tx, tz }) => !!o.manifest?.chunks && !o.manifest.chunks[tx + ',' + tz];
  const C0 = 500;
  // downtowns in world x, z: [{ name, x, z, r }]
  const spotsOf = O => NIGHT_SPOTS.map(([name, la, lo, r]) => ({ name, x: (lo - O.lon) * O.kx, z: (O.lat - la) * O.kz, r }));
  // returns [{ x, y (middle), z, yaw, s, col, lh? (night head) }]; record placeSteps.last = { lamps: [{ x, z }], ways: n }
  // spots: downtowns [{ x, z, r }] (world)
  function* placeSteps({ tx, tz, bAt, rd, H, roads = [], spots = [] }) {
    const out = [], rec = { lamps: [], ways: 0 };
    placeSteps.last = rec;
    const X0 = tx * C0, Z0 = tz * C0;
    const S = spots.filter(s => s.x + s.r > X0 && s.x - s.r < X0 + C0 && s.z + s.r > Z0 && s.z - s.r < Z0 + C0);
    if (!S.length) return out;
    const inSpot = (x, z) => S.some(s => Mhypot(s.x - x, s.z - z) < s.r);
    const inB = (x, z) => bAt(x, z).some(o => isBldg(o) && pip(x, z, o.pts));
    // lit roads within LIT_CLR (own 25 m grid of segments)
    const RG = new Map(), RC = 25, rk = (i, j) => i * 100003 + j;
    for (const r of roads) if (litRoad(r) && r.pts?.length > 1) for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], m = r.w / 2 + LIT_CLR, a = [ax, az, bx, bz, r.w / 2];
      for (let gi = Mfloor((Mmin(ax, bx) - m) / RC); gi <= Mfloor((Mmax(ax, bx) + m) / RC); gi++) for (let gj = Mfloor((Mmin(az, bz) - m) / RC); gj <= Mfloor((Mmax(az, bz) + m) / RC); gj++) { const k = rk(gi, gj); let l = RG.get(k); if (!l) RG.set(k, l = []); l.push(a); }
    }
    const litNear = (x, z) => (RG.get(rk(Mfloor(x / RC), Mfloor(z / RC))) || []).some(([ax, az, bx, bz, hw]) => { const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz, t = l2 ? Mmax(0, Mmin(1, ((x - ax) * vx + (z - az) * vz) / l2)) : 0; return Mhypot(x - ax - vx * t, z - az - vz * t) < hw + LIT_CLR; });
    const lamps = [];
    const clear = (x, z) => lamps.every(l => Mhypot(l.x - x, l.z - z) >= GAP);
    // one lamp at (x, z), arm toward (ax, az)
    const lamp = (x, z, ax, az) => {
      const hx = x + ax * ARM, hz = z + az * ARM;
      if (inB(x, z) || rd(x, z, 0.3, 5, 0, 1) || inB(hx, hz) || !clear(x, z) || onPed(x, z) || onPed(hx, hz)) return false;
      const g = H(x, z), yaw = Matan2(ax, az);
      out.push({ x, y: g + POLE_H / 2, z, yaw, s: [0.12, POLE_H, 0.12], col: POLE });
      out.push({ x: x + ax * ARM / 2, y: g + POLE_H - 0.05, z: z + az * ARM / 2, yaw, s: [0.07, 0.07, ARM], col: POLE });
      out.push({ x: hx, y: g + POLE_H - 0.18, z: hz, yaw, s: [0.34, 0.14, 0.26], col: HEAD, lh: 1 });
      lamps.push({ x, z });
      return true;
    };
    let k = 0;
    for (const r of roads) {
      if (!laneOf(r) || r.bridge || !(r.pts?.length > 1)) continue;
      if (!r.pts.some(([a, b]) => inSpot(a, b))) continue;
      rec.ways++;
      if (++k % 16 === 0) yield;
      const offs = r.c === 6 ? [r.w / 2 + 0.4, Mmax(0.3, r.w / 2 - 0.5)] : [r.w / 2 + 0.4];
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], Ls = Mhypot(bx - ax, bz - az); if (Ls < 1) continue;
        const dx = (bx - ax) / Ls, dz = (bz - az) / Ls, g0 = ax * dx + az * dz;
        for (let s = ((SPACING - (g0 % SPACING)) % SPACING + SPACING) % SPACING; s <= Ls; s += SPACING) {
          const px = ax + dx * s, pz = az + dz * s;
          if (Mfloor(px / C0) !== tx || Mfloor(pz / C0) !== tz || !inSpot(px, pz) || litNear(px, pz)) continue;
          // the side by station (world projection), the other side if that one is blocked
          const sd = Mround((g0 + s) / SPACING) % 2 ? 1 : -1;
          let done = false;
          for (const side of [sd, -sd]) { for (const off of offs) { const nx = -dz * side, nz = dx * side; if (lamp(px + nx * off, pz + nz * off, -nx, -nz)) { done = true; break; } } if (done) break; }
        }
      }
    }
    rec.lamps = lamps;
    return out;
  }
  const MAX = 3000, LMAX = 800, LED = [1, 0.82, 0.64], GLOW = 9, LIFT = 0.29;
  const RING = Array.from({ length: 8 }, (_, i) => [Mcos(i * PI / 4), Msin(i * PI / 4)]);
  // pool spot or null (promenades.js poolAt): shrink until the ground around is flat
  const poolAt = (Hf, it) => {
    const g = Hf(it.x, it.z), c = Mcos(it.yaw), s = Msin(it.yaw), [PX, PZ] = POOL;
    for (const k of [1, 0.8, 0.6, 0.45]) if (RING.every(([u, v]) => { const lx = u * PX * k, lz = v * PZ * k; return Mabs(Hf(it.x + lx * c + lz * s, it.z - lx * s + lz * c) - g) <= 0.35; })) return { x: it.x, y: g + LIFT, z: it.z, yaw: it.yaw, sx: PX * k, sz: PZ * k };
    return null;
  };
  const create = o => {
    const { scene } = o, Hf = o.heightAt, spots = o.manifest?.origin ? spotsOf(o.manifest.origin) : [];
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    const hm = new THREE.MeshLambertMaterial({ color: new THREE.Color(...HEAD), emissive: new THREE.Color(...LED), emissiveIntensity: 0 });
    const hg = new THREE.BoxGeometry(0.34, 0.14, 0.26);
    const heads = new THREE.InstancedMesh(hg, hm, LMAX);
    heads.name = 'downtown-lamp-heads'; heads.count = 0; heads.visible = false; heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(heads);
    const pg = new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2);
    pg.deleteAttribute('uv'); pg.deleteAttribute('normal');
    let pools = null, src = null, lit = [], dirty = false;
    const glow = () => src?.material?.uniforms?.uGlow?.value || 0;
    const fill = () => {
      heads.count = 0;
      for (const it of lit) { if (heads.count >= LMAX) break; heads.setMatrixAt(heads.count++, M4.compose(V.set(it.x, it.y, it.z), Q.setFromAxisAngle(UP, it.yaw), S.set(1, 1, 1))); }
      heads.instanceMatrix.needsUpdate = true; heads.computeBoundingSphere();
      if (pools) {
        pools.count = 0;
        for (const it of lit) { const p = pools.count < LMAX && Hf && poolAt(Hf, it); if (p) pools.setMatrixAt(pools.count++, M4.compose(V.set(p.x, p.y, p.z), Q.setFromAxisAngle(UP, p.yaw), S.set(p.sx, 1, p.sz))); }
        pools.instanceMatrix.needsUpdate = true; pools.computeBoundingSphere();
      }
      dirty = false;
    };
    const inner = createStreetProps({
      ...o, geometry: mergeParts([[new THREE.BoxGeometry(1, 1, 1), [1, 1, 1]]]), maxCount: MAX, radius: [420, 260], move: 60, target: 'coll', col: true,
      compute: function* (ctx) {
        if (!isKr(o, ctx)) return [];
        return yield* placeSteps({ ...ctx, spots });
      },
      write: (it, i, m) => { m.setMatrixAt(i, M4.compose(V.set(it.x, it.y, it.z), Q.setFromAxisAngle(UP, it.yaw), S.set(...it.s))); m.setColorAt(i, C.setRGB(...it.col)); },
      onRebuild: placed => { lit = placed.filter(it => it.lh); dirty = true; },
    });
    inner.mesh.name = 'downtown-lamps';
    return {
      get items() { return inner.items; }, get busy() { return inner.busy; }, mesh: inner.mesh, heads, get pools() { return pools; },
      update(t, p) {
        inner.update(t, p);
        if (!src) {
          src = scene.getObjectByName?.('streetlight-pools') || null;
          if (src?.material) { pools = new THREE.InstancedMesh(pg, src.material, LMAX); pools.name = 'downtown-lamp-pools'; pools.count = 0; pools.visible = false; pools.renderOrder = src.renderOrder; pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(pools); dirty = true; }
        }
        const gl = glow();
        if (dirty && gl > 0.01) fill();
        hm.emissiveIntensity = GLOW * gl;
        heads.visible = heads.count > 0 && gl > 0.01;
        if (pools) pools.visible = pools.count > 0 && gl > 0.01;
      },
      dispose() { inner.dispose(); scene.remove(heads); hg.dispose(); hm.dispose(); if (pools) { scene.remove(pools); pools.dispose?.(); } pg.dispose(); },
    };
  };
  return { placeSteps, place: o => run(placeSteps(o)), spotsOf, create };
}
