// 보행의 거리, 시간은 게임 추정값이다. 한 프레임의 시작 위치를 모두 저장한 뒤
// 같은 표본으로 서로의 최단 접근을 계산한다. 먼저 움직인 시민에게 유리하지 않게 한다.
const { abs, min, max, floor, sqrt, ceil } = Math;
const cell = (x, z) => floor(x / 4) * 1048576 + floor(z / 4);

export function pedestrianFlow(canStep) {
  const heads = new Map();
  let prevDt = 0;
  function frame(people, dt) {
    heads.clear();
    for (const a of people) {
      if (a.ab) continue;
      const w = a._walk ??= { x: a.x, z: a.z };
      const dx = a.x - w.x, dz = a.z - w.z, k = cell(a.x, a.z);
      const inv = prevDt > 0 && dx * dx + dz * dz <= 36 * prevDt * prevDt ? 1 / prevDt : 0;
      w.vx = dx * inv; w.vz = dz * inv;
      w.x = a.x; w.z = a.z; w.y = a.y;
      w.headingX = w.intentX; w.headingZ = w.intentZ;
      w.intentX = w.intentZ = 0;
      w.next = heads.get(k); heads.set(k, w);
    }
    prevDt = dt;
  }

  // 정면에서는 우측 통행, 이미 엇갈렸으면 가까운 쪽으로 통과한다.
  // 보도 밖으로 밀리거나 걸음을 멈춘 사람에게 다가가면 속도를 줄인다.
  function steer(a, fx, fz, speed, dt) {
    const me = a._walk, k = cell(me.x, me.z);
    me.intentX = fx; me.intentZ = fz;
    let turn = 0, brake = 1, offset = 0, facing = false;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (let q = heads.get(k + i * 1048576 + j); q; q = q.next) {
        if (q === me || q.y != null && me.y != null && abs(q.y - me.y) > 1.5) continue;
        const dx = q.x - me.x, dz = q.z - me.z, ahead = dx * fx + dz * fz;
        if (ahead <= 0 || dx * dx + dz * dz > 16) continue;
        const vx = fx * speed - q.vx, vz = fz * speed - q.vz;
        const approach = vx * dx + vz * dz;
        if (approach <= 0) continue;
        const t = min(1.25, approach / (vx * vx + vz * vz));
        const mx = dx - vx * t, mz = dz - vz * t;
        const miss = sqrt(mx * mx + mz * mz);
        if (miss >= .95) continue;
        const side = dz * fx - dx * fz;
        const strength = min(1, (.95 - miss) * 1.5) / (.45 + t);
        if (strength > abs(turn)) {
          turn = side > .1 ? -strength : strength;
          offset = abs(side);
          facing = q.headingX * fx + q.headingZ * fz < -.6;
        }
        if (abs(side) < .7) brake = min(brake, max(0, (ahead - .62) / .95));
      }
    }
    let side = 0;
    if (turn) {
      // 보도 가장자리에서는 옆걸음을 줄인다. 이미 비켜선 사람 쪽으로 방향을 뒤집지 않는다.
      const look = max(.15, speed * dt), forward = max(.25, brake);
      for (let s = turn; abs(s) > .02; s *= .5) {
        const d = look / sqrt(forward * forward + s * s);
        const x = me.x + fx * forward * d, z = me.z + fz * forward * d;
        if (canStep(x - fz * s * d, z + fx * s * d, a)) { side = s; break; }
        if (offset < .1 && canStep(x + fz * s * d, z - fx * s * d, a)) { side = -s; break; }
      }
    }
    // 나란히 설 수도 없는 좁은 길에서 서로 마주 보고 멈췄을 때만 한 사람이 돌아선다.
    me.blocked = !side && facing && brake < .08 ? (me.blocked || 0) + dt : 0;
    me.yielding = me.blocked > 2 && (abs(fx) > abs(fz) ? fx : fz) < 0;
    const forward = side ? max(.25, brake) : brake;
    const inv = 1 / (sqrt(forward * forward + side * side) || 1);
    me.fx = (fx * forward - fz * side) * inv;
    me.fz = (fz * forward + fx * side) * inv;
    me.scale = side ? .72 + .28 * brake : brake;
    return me;
  }
  return { frame, steer };
}

// A* 꼭짓점은 긴 직선 양끝에만 있을 수 있다. 진입 직전의 보도에서 대기하고,
// 횡단 중인 시민은 신호가 바뀌어도 길 한가운데에서 다시 서지 않는다.
// gates[i]는 꼭짓점 i로 향할 때 검사할 신호 중심과 횡단 방향이다.
export function pedestrianRoute(pts, grid, cellOf) {
  const path = [], gates = [];
  let start = -1;
  function push(x, z) {
    if (x !== path.at(-2) || z !== path.at(-1)) path.push(x, z);
  }
  function finish(x, z) {
    if (start >= 0) {
      const ax = path[start - 2], az = path[start - 1];
      gates[start / 2] = [(ax + x) / 2, (az + z) / 2, x - ax, z - az];
      start = -1;
    }
  }
  let [px, pz] = pts[0];
  const onRoad = (x, z) => {
    const c = cellOf(grid, x, z);
    return c >= 0 && (grid.kind[c] === 3 || grid.kind[c] === 1 && (grid.cost?.[c] ?? 90) !== 27);
  };
  push(px, pz);
  let crossing = onRoad(px, pz);
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const n = max(1, ceil(Math.hypot(bx - ax, bz - az) / .5));
    for (let j = 1; j <= n; j++) {
      const x = ax + (bx - ax) * j / n, z = az + (bz - az) * j / n;
      const road = onRoad(x, z);
      if (road && !crossing) {
        push(px, pz);
        start = path.length;
      }
      if (!road && crossing) finish(x, z);
      crossing = road;
      px = x; pz = z;
    }
    push(bx, bz);
  }
  finish(px, pz);
  return { path, gates };
}
