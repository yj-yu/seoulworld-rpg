import { detectSeoulDistrictStrict } from './districts.js';
import { axes, fmt, ldJ, svJ as svS } from './streamer.js';
import { setThrust } from './suit.js';
import { Mn, Mx, Ma, Mr, Mh, Ms, Mc, Mat, PI } from './player-math.js';

export function createWalking(
  [coll, st, fleet, env, keys, velVec],
  [heightAt, surfaceAt, clampW, getPerson, toLL, toast, onVista],
  { t: T, lsK: LSK },
) {
  const P = st.pos;
  let coyoteT = 0;
  let roofStamps = null, hopN = 0, hopY = NaN, hopB = null, hopBest = null, hopDrop = 0, nightStamps = null, roofRecs = null, roofTitles = null;
  const stores = {};
  const ldS = (k, arr) => {
    const v = ldJ(k);
    if (arr) return Array.isArray(v) ? v : [];
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  };
  const loadHop = () => (hopBest ??= +ldJ(LSK[1], 0) || 0);
  const endHop = () => { hopN = hopDrop = 0; hopY = NaN; };

  function recordRoofLanding(roof, terrain) {
    const b = coll.lastRoof; if (b?.ledge) return;
    if (!(hopN && b && hopB && (b.bx ?? b.x0) === (hopB.bx ?? hopB.x0) && (b.bz ?? b.z0) === (hopB.bz ?? hopB.z0))) {
      if (hopY > roof) hopDrop += hopY - roof;
      hopY = roof; hopB = b;
      if (++hopN >= 2) {
        const rec = hopN > loadHop();
        if (rec) { hopBest = hopN; svS(LSK[1], String(hopN)); }
        toast(fmt(T[12], { n: hopN, d: Mr(hopDrop) }) + (rec ? (hopN >= 3 ? T[13] : '') : fmt(T[14], { b: hopBest })));
      }
    }
    const rel = roof - terrain;
    if (rel >= 8) {
      const gu = detectSeoulDistrictStrict(...toLL(P.x, P.z))?.name;
      if (gu) {
        roofStamps ??= ldS(LSK[0]); const { x, z } = P;
        (roofRecs ||= fetch('data/roof-records.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}))).then(rec => {
          const r = rec[gu]; if (!r || Ma(rel - r[0]) > 3 || Mh(x - r[1], z - r[2]) > 40) return;
          const got = (roofTitles ??= ldS(LSK[4])); if (got[gu]) return;
          got[gu] = 1; svS(LSK[4], got); toast(fmt(T[11], { g: gu, h: Mr(r[0]), c: Object.keys(got).length })); onVista();
        });
        const prev = roofStamps[gu] || 0, h = Mr(rel);
        if (h > prev) { roofStamps[gu] = h; svS(LSK[0], roofStamps); toast(fmt(T[prev ? 15 : 16], { g: gu, p: prev, h, c: Object.keys(roofStamps).length })); }
      }
    }
    if (b?.tank || b?.gw) {
      const g = b.gw, K = LSK[g ? 5 : 2], a = (stores[K] ||= ldS(K, 1)), k = Mr(b.x0) + ',' + Mr(b.z0);
      if (!a.includes(k)) { a.push(k); if (a.length > 500) a.shift(); svS(K, a); toast(fmt(T[a.length % 10 ? 19 : 20], { s: T[g ? 17 : 18], n: a.length })); }
    }
    if (env.tod === 'night' && b?.win) {
      let top = 1; for (const l of coll.byChunk.values()) for (const e of l) if (e.win > b.win) { top = 0; break; }
      if (top) {
        const got = (nightStamps ||= ldS(LSK[3], 1)), k = Mr(b.x0) + ',' + Mr(b.z0);
        if (!got.includes(k)) { got.push(k); svS(LSK[3], got); toast(fmt(T[21], { w: b.win, c: got.length })); }
      }
    }
  }

  const getRoofProgress = () => ({ roofs: (roofStamps ??= ldS(LSK[0])), titles: (roofTitles ??= ldS(LSK[4])), hopBest: loadHop(), tankN: (stores[LSK[2]] ||= ldS(LSK[2], 1)).length });

  function updateWalk(dt) {
    const person = getPerson();
    if (fleet.paraOpen) {
      const y0 = P.y;
      if (fleet.updateParachuteMotion(person, keys, dt, velVec)) {
        const roof = coll.roofAt(P.x, P.z, y0), road = coll.roadAt(P.x, P.z, y0 + .6), top = Mx(roof, road);
        if (top > -Infinity && P.y <= top) {
          P.y = top; st.vy = 0; st.onGround = true; fleet.stowParachute(true); person.position.copy(P);
          if (top === roof) recordRoofLanding(roof, heightAt(P.x, P.z));
        } else if (!fleet.paraOpen) endHop();
        return;
      }
    }
    if (st.seat?.(dt)) return; // 벤치 등에 앉음(public/interact), 움직이면 일어남
    // 사람 속도: 걷기 1.4 m/s(성인 평균 1.34~1.43, Bohannon and Andrews 2011), 달리기 5 m/s(시속 18 km). 예전 4.2와 9는 실제의 3배, 2배였다
    const [fwd, side, run] = axes(keys), sp = st.bike ? (run ? 10.5 : 6.5) : (run ? 5 : 1.4) * (st.walkMul || 1), mv = fwd || side;
    if (st.swim?.(dt, fwd, side, run)) return; // 물에서는 헤엄(public/swim)
    velVec.set(0, 0, 0);
    if (mv) {
      const a = st.camYaw + PI - Mat(side, fwd), tx = Ms(a), tz = Mc(a), d = a - st.yaw;
      P.x += tx * sp * dt; P.z += tz * sp * dt; velVec.set(tx * sp, 0, tz * sp);
      st.yaw += Mat(Ms(d), Mc(d)) * Mn(1, dt * 12); st.walkPhase += dt * sp * 1.7;
    } else st.walkPhase *= .85;
    coll.push(P, .35, P.y + .5);
    const terrain = heightAt(P.x, P.z), road = coll.roadAt(P.x, P.z, P.y + .85, P.y);
    const deck = Mx(road, surfaceAt(P.x, P.z, P.y, 1.2)), roof = P.y > terrain + 1 ? coll.roofAt(P.x, P.z, P.y) : -Infinity;
    const g = Mx(roof, deck), wasAir = !st.onGround;
    coyoteT = st.onGround ? .12 : Mx(0, coyoteT - dt);
    if (keys.has('Space') && (st.onGround || coyoteT > 0)) {
      st.vy = g === roof && (coll.lastRoof?.tank || coll.lastRoof?.gw) ? 10 : coll.roofAt(P.x, P.z, P.y + 3.6) > P.y + .5 && coll.lastRoof.ledge ? 12 : 7;
      st.onGround = false; coyoteT = 0;
    }
    const pY = P.y; st.vy -= 20 * dt; P.y += st.vy * dt;
    if (st.vy > 0) { const cl = coll.roadCeilAt(P.x, P.z, pY, P.y + 1.7); if (P.y + 1.7 > cl) { P.y = Mx(g, cl - 1.7); st.vy = 0; } }
    if (P.y <= g) {
      P.y = g; st.vy = 0; st.onGround = true; coyoteT = .12;
      if (wasAir && g === roof && roof - terrain > 2) recordRoofLanding(roof, terrain);
      if (g !== roof) endHop();
    } else if (st.onGround && st.vy <= 0 && P.y > g + .3) st.onGround = false;
    clampW(P); person.position.copy(P); person.rotation.set(0, st.yaw, 0);
    const u = person.userData, s = Ms(st.walkPhase) * (mv ? (run ? .9 : .6) : 0);
    setThrust(person, st.onGround ? 0 : .25, performance.now() / 1e3);
    u.la.rotation.x = s; u.ra.rotation.x = -s; u.ll.rotation.x = -s * .9; u.rl.rotation.x = s * .9; u.la.rotation.z = u.ra.rotation.z = 0; st.onWalk?.(person, mv);
  }

  return { updateWalk, getRoofProgress, get coyoteT() { return coyoteT; } };
}
