// Pure (three.js-free) sidewalk streetlight placement.
export const POLE_H = 10, ARM = 2.2, HEAD_HALF_WIDTH = 0.33;
export const CURB = 0.9, PAD = 0.5, CROSS = 3.5, GAP = 12, CELL = 16;
export const SPACING = [0, 32, 36];
// 빈 구간 채우기에서 같은 쪽 등 사이 최소 거리(c 0 고속,간선 40, 1 주간선 30, 2 보조간선 32, 3 집산 38)
export const FILL = [40, 30, 32, 38], FOOT_CLEAR = 0.9;
const { min: Mmin, max: Mmax, abs: Mabs, hypot: Mhypot, floor: Mfloor, round: Mround, ceil: Mceil, sqrt: Msqrt, atan2: Matan2 } = Math;
export const key = (i, j) => i * 100003 + j;

export function segD(x, z, s) {
  const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz;
  const t = L2 ? Mmax(0, Mmin(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2)) : 0;
  return [Mhypot(x - s.ax - t * dx, z - s.az - t * dz), L2, dx, dz];
}
// segD(...)[0]만(같은 식, 배열,객체 할당 없이). 후보마다 수만 번 불려 GC 튐을 만들던 곳에 쓴다
export function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Mmax(0, Mmin(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
  return Mhypot(x - ax - t * dx, z - az - t * dz);
}

function hasSidewalkAt(px, pz, runs) {
  return runs.some(run => {
    const [sx, sz] = run[0], [ex, ez] = run.at(-1);
    if (Mhypot(px - sx, pz - sz) < PAD || Mhypot(px - ex, pz - ez) < PAD) return false;
    for (let i = 1; i < run.length; i++) if (segDist(px, pz, run[i - 1][0], run[i - 1][1], run[i][0], run[i][1]) < 1e-4) return true;
    return false;
  });
}

function fixtureBlocked(x, z, rx, rz, isBlocked, lit) {
  const reach = ARM + HEAD_HALF_WIDTH, steps = Mceil(reach / 0.5);
  for (let i = 0; i <= steps; i++) { const d = reach * i / steps; if (isBlocked(x + rx * d, z + rz * d, undefined, lit)) return true; }
  return false;
}

export function createStreetlightPlacementScratch() {
  return { grid: new Map(), buckets: [], segments: [], fixtures: [], lamps: [] };
}

// 생성기 판: 후보 자리 16개마다 멈춘다(yield). 가로등 모듈이 여러 프레임에 나눠 돌린다. 결과는 한 번에 돌린 것과 같다
export function placeStreetlights(o, scratch) { const g = placeStreetlightsSteps(o, scratch); let r; while (!(r = g.next()).done); return r.value; }
// pavedAt(x, z) (optional): true on pavement in the chunk collider. [BLDG-B] Sidewalk ribbons (sidewalkRuns) exist only on c1/c2, so
//   with requireSidewalk a c3 road never got a lamp, not even in the gap fill below that lists c3. A c3 road of 7 m or more with no
//   ribbon data now takes a fill lamp where its foot stands on pavement (regional chunks have pavement along c3 roads; Seoul c3
//   streets mostly have none, so Seoul keeps its lamps). gpu-a 1213-s: Ulsan Samsan-dong and Changwon Sangnam-dong streets were dark.
export const C3_LIT_W = 7;
export function* placeStreetlightsSteps({ roads, cx, cz, R, maxCount, heightAt, coverAt, isBlocked, requireSidewalk = false, pavedAt = null },
  { grid, buckets, segments, fixtures, lamps } = createStreetlightPlacementScratch()) {
  let work = 0;
  grid.clear();
  let bucketCount = 0, segmentCount = 0, lampCount = 0;
  const reach = R + 60;
  for (const { c, w, pts, lit } of roads) {
    if (c > 7 || lit?.path) continue; // path: 차도가 아니라 가로등 줄만 나타내는 선
    const margin = w / 2 + CROSS;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const x0 = Mmin(ax, bx) - margin, z0 = Mmin(az, bz) - margin, x1 = Mmax(ax, bx) + margin, z1 = Mmax(az, bz) + margin;
      if (x0 > cx + reach || x1 < cx - reach || z0 > cz + reach || z1 < cz - reach) continue;
      const seg = segments[segmentCount] ?? (segments[segmentCount] = {});
      segmentCount++;
      seg.c = c; seg.w = w; seg.ax = ax; seg.az = az; seg.dx = bx - ax; seg.dz = bz - az; seg.lengthSquared = seg.dx ** 2 + seg.dz ** 2;
      for (let gi = Mfloor(x0 / CELL); gi <= Mfloor(x1 / CELL); gi++) for (let gj = Mfloor(z0 / CELL); gj <= Mfloor(z1 / CELL); gj++) {
        const id = key(gi, gj);
        let b = grid.get(id);
        if (!b) { b = buckets[bucketCount] ?? (buckets[bucketCount] = { segments: [], count: 0 }); bucketCount++; b.count = 0; grid.set(id, b); }
        b.segments[b.count++] = seg;
      }
    }
  }
  // foot: 보행로(c >= 6, 보도 선)는 가운데 0.9 m만 막음(빈 구간 채우기용, 가로등은 보도 가장자리에 선다)
  const clear = (x, z, tx, tz, foot) => {
    const b = grid.get(key(Mfloor(x / CELL), Mfloor(z / CELL)));
    if (!b) return true;
    for (let i = 0; i < b.count; i++) {
      const { c, w, ax, az, dx, dz, lengthSquared: L2 } = b.segments[i];
      const t = L2 ? Mmax(0, Mmin(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
      const d = Mhypot(x - ax - t * dx, z - az - t * dz), hw = w / 2;
      if (foot && c >= 6) { if (d < FOOT_CLEAR) return false; continue; }
      if (d < hw + PAD || (d < hw + CROSS && L2 > 1 && Mabs(dx * tx + dz * tz) / Msqrt(L2) < 0.866)) return false;
    }
    return true;
  };
  // 보도 리본 정보가 아예 없는(undefined) 큰길 조각(교차로 앞뒤 등)은 보도 검사를 건너뛴다. 차도,다른 길,건물,물 검사는 그대로라
  //   등은 차도 밖에만 선다. 없으면 강남역 같은 큰 교차로 앞뒤 50~90 m가 통째로 어두웠다. 빈 배열([])은 '보도 없음'이라 계속 막는다.
  const needSw = (c, w, runs) => runs ? true : requireSidewalk && !(c >= 1 && c <= 2 && w >= 14);
  const crowded = (x, z) => { for (let i = 0; i < lampCount; i++) if ((fixtures[i].x - x) ** 2 + (fixtures[i].z - z) ** 2 < GAP * GAP) return true; return false; };
  // lit: 캠퍼스 존이 내준 가로등 줄(zones.litRoads). 청크 보도 정보가 없으므로 보도 검사를 건너뛰고, 연석이 없어 지면에 바로 세운다.
  //   { sp 간격, start 첫 등까지 거리, count 자리 수, side 한쪽만(+1 진행 방향 왼쪽, -1 오른쪽), tee 양쪽으로 비추는 T 자형, pool 바닥 빛 범위 배율, dim 바닥 빛 세기 배율 } 는 모두 선택. 없으면 도로 등급 기본값.
  for (const { c, w, pts, bridge, sidewalkRuns, lit } of roads) {
    if (bridge || (c !== 1 && c !== 2)) continue;
    const sp = lit?.sp ?? SPACING[c], off = w / 2 + CURB;
    let s = 0, next = lit?.start ?? sp / 2, left = lit?.count ?? Infinity;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Mhypot(bx - ax, bz - az);
      if (L < 1e-3) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L;
      for (; next <= s + L && left > 0; next += sp) {
        left--;
        const px = ax + tx * (next - s), pz = az + tz * (next - s);
        if ((px - cx) ** 2 + (pz - cz) ** 2 > R * R) continue;
        if (!(++work & 15)) yield;
        if (!lit && needSw(c, w, sidewalkRuns) && !hasSidewalkAt(px, pz, sidewalkRuns ?? [])) continue;
        const firstSide = lit?.side || (c === 1 || (Mround(next / sp) & 1) ? 1 : -1);
        for (let si = 0; si < (c === 1 && !lit?.side ? 2 : 1); si++) {
          const side = si === 0 ? firstSide : -firstSide, rx = tz * side, rz = -tx * side;
          const x = px - rx * off, z = pz - rz * off;
          if (!clear(x, z, tx, tz) || coverAt(x, z) === 3 || crowded(x, z) || fixtureBlocked(x, z, rx, rz, isBlocked, lit)) continue;
          const lamp = fixtures[lampCount] ?? (fixtures[lampCount] = {});
          lamp.x = x; lamp.z = z; lamp.c = c; lamp.w = w; lamp.tee = !!lit?.tee; lamp.pool = lit?.pool; lamp.dim = lit?.dim; lamp.y = heightAt(x, z) + (lit ? 0.12 : c === 1 ? 0.44 : 0.42);
          lamp.yaw = Matan2(-rz, rx); lamp.hx = x + rx * ARM; lamp.hz = z + rz * ARM;
          lamps[lampCount++] = lamp;
          if (lampCount >= maxCount) { lamps.length = lampCount; return lamps; }
        }
      }
      s += L;
    }
  }
  // 빈 구간 채우기: 위 고정 간격 배치는 도로 조각마다 다시 시작하고 교차로,겹친 차로에서 등이 빠져 큰길에 100 m 넘는 빈 곳이 생긴다.
  //   큰길(c 0~3, 다리 제외) 양쪽(c 3은 한쪽)을 4 m씩 훑어, 같은 쪽 FILL[c] 안에 등이 없고 놓을 수 있으면 하나 더 둔다. 간격은 서울 간선도로 일반값 근사(estimated)
  const H = new Map(), hk = (x, z) => key(Mfloor(x / 24), Mfloor(z / 24));
  for (let i = 0; i < lampCount; i++) { const f = fixtures[i], k = hk(f.x, f.z); (H.get(k) ?? H.set(k, []).get(k)).push(f); }
  // 같은 쪽(옆 방향 거리 < lat) 등만 셈: 길 건너편 등은 간격에 넣지 않는다. 다른 길의 등도 3 m 안이면 막음
  const near = (x, z, r, rx, rz, lat) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const f of H.get(key(Mfloor(x / 24) + a, Mfloor(z / 24) + b)) ?? []) { const dx = f.x - x, dz = f.z - z, d2 = dx * dx + dz * dz; if (d2 < 9 || d2 < r * r && Mabs(dx * rx + dz * rz) < lat) return true; } return false; };
  for (const { c, w, pts, bridge, sidewalkRuns, lit } of roads) {
    if (bridge || lit || c > 3 || lampCount >= maxCount) continue;
    const sp = FILL[c], off = w / 2 + CURB;
    let s = 0;
    for (let i = 1; i < pts.length && lampCount < maxCount; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Mhypot(bx - ax, bz - az);
      if (L < 1e-3) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L;
      for (let t = 2; t < L && lampCount < maxCount; t += 4) {
        const px = ax + tx * t, pz = az + tz * t;
        if ((px - cx) ** 2 + (pz - cz) ** 2 > R * R) continue;
        if (!(++work & 15)) yield;
        // pv: a c3 road with no ribbon data checks the pavement at each lamp foot instead
        const pv = c === 3 && !sidewalkRuns && pavedAt && w >= C3_LIT_W;
        if (c && !pv && needSw(c, w, sidewalkRuns) && !hasSidewalkAt(px, pz, sidewalkRuns ?? [])) continue;
        for (const side of c === 3 ? [1] : [1, -1]) {
          const rx = tz * side, rz = -tx * side, x = px - rx * off, z = pz - rz * off;
          if (pv && !pavedAt(x, z)) continue;
          if (near(x, z, sp, rx, rz, off) || !clear(x, z, tx, tz, 1) || coverAt(x, z) === 3 || fixtureBlocked(x, z, rx, rz, isBlocked)) continue;
          const lamp = fixtures[lampCount] ?? (fixtures[lampCount] = {});
          lamp.x = x; lamp.z = z; lamp.c = Mmax(1, Mmin(2, c)); lamp.w = w; lamp.tee = false; lamp.pool = lamp.dim = undefined; lamp.y = heightAt(x, z) + (c ? 0.42 : 0.12);
          lamp.yaw = Matan2(-rz, rx); lamp.hx = x + rx * ARM; lamp.hz = z + rz * ARM;
          lamps[lampCount++] = lamp;
          const k = hk(x, z); (H.get(k) ?? H.set(k, []).get(k)).push(lamp);
        }
      }
      s += L;
    }
  }
  lamps.length = lampCount;
  return lamps;
}
