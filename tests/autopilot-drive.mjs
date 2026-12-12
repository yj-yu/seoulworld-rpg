// 자동 주행(Z) 점검: 플레이어 차가 실제 청크 차도 안에서, 차로 가운데로, 신호를 지키고, 다른 차와 겹치지 않고 목적지까지 간다.
// Usage: node tests/autopilot-drive.mjs   (AP_ALL=1 8곳, AP_ONLY=이름 한 곳만, AP_DEBUG=1 자세히, AP_HB=1 급제동 위치, AP_PATH=1 경로)
// 차량 물리는 src/fleet/index.js updateGroundVehicle의 지상 주행 식을 그대로 옮겨 쓴다(경사,건물 충돌 제외).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { signalPhaseState, createTrafficManager } from '../src/traffic/index.js';
import { setTrafficMeta } from '../src/props/streetlights.js';
import { loadTrafficPack as loadFleetTrafficPack } from '../src/fleet/models.js';
import { setFleetSpecs, FleetSpecs } from '../src/fleet/specs.js';
import { CHUNK_SIZE } from '../src/chunk-format.js';
import { createRealChunkReader } from './helpers/real-chunks.mjs';
import '../scripts/lib/world-static.mjs';
import '../scripts/lib/han-river.mjs';
globalThis.postMessage = (...a) => globalThis.self?.postMessage(...a);

const trafficMeta = JSON.parse(fs.readFileSync('public/data/traffic-meta.json', 'utf8'));
const worldStatic = JSON.parse(fs.readFileSync('public/data/world-static.json', 'utf8'));
const manifest = JSON.parse(fs.readFileSync('public/chunks/manifest.json', 'utf8'));
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const files = { 'traffic-pack.fmb': 'public/models/traffic-pack.fmb', 'seoul-signal.glb': 'public/models/seoul-signal.glb', 'seoul-signals.bin': 'public/data/seoul-signals.bin' };

// 실제 Near 청크 도로(traffic-drive와 같은 판정): 1 차도, 2 보도, 0 그 밖
const CELL = 20, loaded = new Set();
const grid = new Map(), segs = [];
const chunkOf = await createRealChunkReader();
// 두 차체(방향 있는 직사각형)가 겹치나: 분리축 4개(각 차의 앞,옆 방향)로 본다. 길이,폭은 겹침 여유를 뺀 값.
function obbHit(dx, dz, ax, az, al, aw, bx, bz, bl, bw) {
  for (const [ux, uz] of [[ax, az], [az, -ax], [bx, bz], [bz, -bx]]) {
    const ra = Math.abs(ax * ux + az * uz) * al / 2 + Math.abs(az * ux - ax * uz) * aw / 2, rb = Math.abs(bx * ux + bz * uz) * bl / 2 + Math.abs(bz * ux - bx * uz) * bw / 2;
    if (Math.abs(dx * ux + dz * uz) >= ra + rb) return false;
  }
  return true;
}
function loadAround(x, z) {
  const tx0 = Math.floor(x / CHUNK_SIZE), tz0 = Math.floor(z / CHUNK_SIZE);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const key = (tx0 + dx) + ',' + (tz0 + dz);
    if (loaded.has(key)) continue;
    loaded.add(key);
    const c = chunkOf(tx0 + dx, tz0 + dz);
    if (c) for (const r of c.roads) if (r.c <= 5) for (let i = 1; i < r.pts.length; i++) {
      const sg = [r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1], r.w * 0.5, r.bridge ? 0 : r.sidewalkRuns?.length ? 4 : 0, !!r.bridge], pad = sg[4] + sg[5];
      const k0 = segs.push(sg) - 1;
      for (let gx = Math.floor((Math.min(sg[0], sg[2]) - pad) / CELL); gx <= Math.floor((Math.max(sg[0], sg[2]) + pad) / CELL); gx++)
        for (let gz = Math.floor((Math.min(sg[1], sg[3]) - pad) / CELL); gz <= Math.floor((Math.max(sg[1], sg[3]) + pad) / CELL); gz++) {
          const k = gx * 100003 + gz; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(k0);
        }
    }
  }
}
function classify(x, z) {
  const a = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  let walk = false;
  if (a) for (const k of a) {
    const [ax, az, bx, bz, hw, sw] = segs[k], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d <= hw) return 1;
    if (d <= hw + sw) walk = true;
  }
  return walk ? 2 : 0;
}
const coll = { hasRoad: () => true, roadAt: (x, z) => (classify(x, z) ? 0 : -Infinity), sidewalkAt: (x, z) => (classify(x, z) === 2 ? 0.16 : -Infinity), kindAt: classify, push(p, r) {
  // 시험용 고정 장애물(고가 기둥 같은 둥근 기둥): 겹치면 밀어내고 법선을 준다(게임 coll.push와 같은 꼴)
  let hit = null;
  for (const q of piers) { const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz); if (d < r + q.r) { const k = (r + q.r + 0.01) / (d || 1); p.x = q.x + dx * k; p.z = q.z + dz * k; hit = { nx: dx / (d || 1), nz: dz / (d || 1) }; } }
  return hit;
} };
const piers = [];

const origFetch = globalThis.fetch;
globalThis.dispatchEvent ??= () => true;
globalThis.fetch = async url => {
  const s = String(url);
  for (const k in files) if (s.includes(k)) { const b = fs.readFileSync(files[k]); return { ok: true, arrayBuffer: async () => ab(b) }; }
  if (s.includes('traffic-meta.json')) return { ok: true, json: async () => trafficMeta };
  if (s.includes('bus-lane-roads.json')) return { ok: true, json: async () => JSON.parse(fs.readFileSync(new URL('../public/data/bus-lane-roads.json', import.meta.url), 'utf8')) };
  return { ok: false, status: 404 };
};

// src/fleet/index.js updateGroundVehicle의 지상 주행 부분(자동 주행 입력만)
function stepCar(c, spec, dt) {
  const ai = c.ai;
  let steerIn = 0, acc = 0, brk = 0;
  if (ai) { steerIn = ai.st / spec.steer; acc = ai.a; brk = ai.b; }
  if (acc) c.speed += spec.accel * acc * (c.speed > 0 ? 1 - 0.55 * Math.min(1, c.speed / spec.maxSpeed) ** 2 : 1) * dt;
  if (brk) c.speed -= (c.speed > 0.3 ? spec.brake * 1.4 : ai ? 0 : spec.accel * 0.65) * brk * dt;
  if (!acc && !brk || ai && !acc) c.speed = Math.abs(c.speed) < 0.3 ? 0 : c.speed * Math.pow(0.78, dt) - Math.sign(c.speed) * 0.35 * dt;
  const spd = Math.abs(c.speed);
  c.speed = Math.max(-12, Math.min(spec.maxSpeed, c.speed));
  const sLim = Math.max(-1, Math.min(1, steerIn)) * spec.steer / (ai ? 1 : 1 + spd / 38);
  c.steer += (sLim - c.steer) * Math.min(1, dt * (steerIn ? 7.5 - Math.min(3.5, spd * 0.1) : 9));
  c.yaw += c.steer * c.speed / Math.max(3, spec.length * 0.85) / (1 + spd / 30) * dt;
  c.pos.x += -Math.sin(c.yaw) * c.speed * dt; c.pos.z += -Math.cos(c.yaw) * c.speed * dt;
  const hit = coll.push(c.pos, Math.max(1.1, Math.min(2.6, spec.width * 0.88)), 0.6);
  if (hit) { const dot = -Math.sin(c.yaw) * hit.nx - Math.cos(c.yaw) * hit.nz; c.speed *= dot < -0.3 ? -0.25 : 0.9; }
  return hit;
}

try {
  setTrafficMeta(trafficMeta);
  setFleetSpecs(worldStatic.fleetSpecs);
  await loadFleetTrafficPack('models/traffic-pack.fmb');
  globalThis.__game = { env: { tod: 'noon' } };
  const place = n => { const p = manifest.places.find(q => q.name === n); assert.ok(p, `place ${n}`); return [p.x, p.z]; };
  const st = { pos: new THREE.Vector3(), mode: 'drive', yaw: 0, vy: 0, onGround: true, car: null };
  // 골목 경로용: 실제 Near 청크의 그려진 도로선(고가 제외, 시험에서는 고가 간선을 따로 만들지 않는다)
  const wayCache = new Map();
  const streamer = { *roadWaysAround(x, z, r) {
    for (let tz = Math.floor((z - r) / CHUNK_SIZE); tz <= Math.floor((z + r) / CHUNK_SIZE); tz++) for (let tx = Math.floor((x - r) / CHUNK_SIZE); tx <= Math.floor((x + r) / CHUNK_SIZE); tx++) {
      const k = tx + ',' + tz; let l = wayCache.get(k);
      if (!l) wayCache.set(k, l = (chunkOf(tx, tz)?.roads || []).filter(w => !w.ys));
      yield* l;
    }
  } };
  const traffic = createTrafficManager({ scene: new THREE.Scene(), manifest, heightAt: () => 0, coverAt: () => 0, coll, st, streamer, busLines: worldStatic.busLines });
  await traffic.readySignals;
  const G = traffic.graph;
  const spec = FleetSpecs.sedan_c;
  // 출발지 이름, 목적지 방향(m). CI는 앞 4곳, AP_ALL=1이면 8곳(약 10분).
  // 다섯째 값 'in'은 목적지가 골목 안(큰길에서 50 m 넘게), 'out'은 골목 안에서 출발.
  const all = [['강남역', [4377, 7606], 1200, 1500], ['신촌', 1300, -700], ['종로3가', 1800, 300], ['광화문', -900, 1700], ['골목 도착', [4377, 7606], 900, 700, 'in'], ['골목 출발', 'place:신촌', 900, -400, 'out'],
    ['서울대입구', 1400, -900], ['여의도', 1500, 900], ['잠실', -1600, 600], ['사당', -1200, -1100]]
    .map(t => t.length === 3 ? [t[0], place(t[0]), t[1], t[2]] : typeof t[1] === 'string' ? [t[0], place(t[1].slice(6)), ...t.slice(2)] : t);
  const trips = all.filter(t => process.env.AP_ONLY ? t[0] === process.env.AP_ONLY : process.env.AP_ALL || all.indexOf(t) < 6);
  // 큰길(교통 그래프 c0..2)에서 minD..minD+80 m 떨어진 골목(c3,c4) 꼭짓점 중 (cx, cz)에 가장 가까운 것: [x, z, 방향x, 방향z]
  const alleyPoint = (cx, cz, minD) => {
    const X = traffic.apm.X, C = [];
    for (const w of streamer.roadWaysAround(cx, cz, 400)) if (w.c >= 3 && w.c <= 4 && w.w >= 3.5) for (let i = 1; i + 1 < w.pts.length; i++) {
      const [x, z] = w.pts[i]; let md = Infinity;
      X.edgesNear(x, z, id => { const e = G.edges[id]; if (e.ys || e.dead || e.c > 2) return; for (let j = 0; j + 3 < e.pts.length; j += 2) { const ax = e.pts[j], az = e.pts[j + 1], dx = e.pts[j + 2] - ax, dz = e.pts[j + 3] - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); md = Math.min(md, Math.hypot(x - ax - dx * t, z - az - dz * t)); } }, 1);
      if (md >= minD && md < minD + 80) { const [nx, nz] = w.pts[i + 1], l = Math.hypot(nx - x, nz - z) || 1; C.push([Math.hypot(x - cx, z - cz), x, z, (nx - x) / l, (nz - z) / l]); }
    }
    C.sort((a, b) => a[0] - b[0]);
    return C[0] ? C[0].slice(1) : null;
  };
  const rows = [];
  for (const [name, [x0, z0], ddx, ddz, mode] of trips) {
    // 출발,도착 간선은 큰 도로망(3000개 넘는 간선에 닿는 조각)에서 고른다. 교통 그래프는 큰길만 있어 동떨어진 짧은 도로 조각이 있다.
    if (!traffic.apm) { st.car = { id: 'sedan_c', pos: new THREE.Vector3(x0, 0, z0), yaw: 0, speed: 0 }; traffic.update(1 / 30, st.pos, st.car.pos, { active: [], crowd: [] }); await new Promise(r => setTimeout(r, 50)); }
    const M = traffic.apm, big = e => { if (e._big == null) { const seen = new Set([e.id]), q = [e]; while (q.length && seen.size < 3000) { const x = q.pop(); for (const [c] of M.nbrs(x)) if (!seen.has(c.id)) { seen.add(c.id); q.push(c); } } e._big = seen.size >= 3000; } return e._big; };
    const nearBig = (x, z, minL) => { let best = null, bd = Infinity; for (const e of G.edges) { if (e.c > 2 || e.L < minL || e.ys || e.dead) continue; const d = Math.hypot(e.pts[0] - x, e.pts[1] - z); if (d < bd && d < 2000 && big(e)) { bd = d; best = e; } } return best; };
    const e0 = nearBig(x0, z0, 60), ge = nearBig(x0 + ddx, z0 + ddz, 40), gm = ge.pts.length >> 2 << 1;
    const lo = traffic.graph.laneOff ? traffic.graph.laneOff(e0, 0, 10) : 0;
    let sx = e0.pts[0] + e0.dx0 * 10 - e0.dz0 * lo, sz = e0.pts[1] + e0.dz0 * 10 + e0.dx0 * lo, syaw = Math.atan2(-e0.dx0, -e0.dz0);
    if (mode === 'out') { const a = alleyPoint(x0, z0, 40); assert.ok(a, `${name}: no alley start`); [sx, sz] = a; syaw = Math.atan2(-a[2], -a[3]); }
    const car = { id: 'sedan_c', pos: new THREE.Vector3(sx, 0, sz), yaw: syaw, speed: 0, steer: 0 };
    st.car = car; st.pos.copy(car.pos);
    loaded.clear(); grid.clear(); segs.length = 0; loadAround(sx, sz);
    traffic.onTeleport?.(st.pos);
    for (let k = 0; k < 30; k++) traffic.update(1 / 30, st.pos, car.pos, { active: [], crowd: [] });
    let gx = ge.pts[gm], gz = ge.pts[gm + 1];
    if (mode === 'in') { const a = alleyPoint(x0 + ddx, z0 + ddz, 50); assert.ok(a, `${name}: no alley goal`); [gx, gz] = a; }
    await new Promise(r => setTimeout(r, 30));
    assert.ok(traffic.autopilot(true, gx, gz), `${name}: autopilot refused`);
    const AP = traffic.apm.AP, route = AP.path.reduce((a, e) => a + e.L, 0);
    // 길 위 고정 장애물: 경로 150 m, 700 m 뒤쯤 여러 차로 간선 가운데에 기둥(반지름 0.8 m)을 세운다.
    // 한 번은 차도 안 차로 중 맨 오른쪽만 남기고 모두 막고, 한 번은 맨 오른쪽만 막는다(옆 차로로 비켜 가야 한다).
    piers.length = 0;
    if (process.env.AP_PATH) console.log(name, 'PATH', AP.path.slice(0, 14).map((e, i) => `${e.id}(${Math.round(e.L)},${Math.round(AP.off[i])},${Math.round(Math.atan2(e.dx0, e.dz0) * 57)}>${Math.round(Math.atan2(e.dx1, e.dz1) * 57)},sep${e.sep | 0},c${e.c})`).join(' '));
    if (process.env.AP_PIERS) setTimeout(() => console.log(name, 'piers', JSON.stringify(piers.map(p => [Math.round(p.x), Math.round(p.z)]))), 0);
    { const XX = traffic.apm.X; let acc = 0, want = 150, pat = process.env.AP_PAT ? +process.env.AP_PAT : trips.indexOf(trips.find(t => t[0] === name)) % 2;
      for (let i = 1; i < AP.path.length - 1 && want < 1e9; i++) {
        const e = AP.path[i], nl = XX.laneCount(e);
        const [la, lb] = traffic.apm.laneRange(e);
        if (acc > want && lb > la && e.L - AP.off[i] > 90 && !e.ys) {
          const s = AP.off[i] + 50, pierAt = (e, s, lo) => { const o = []; XX.sample(e, [s], o); return [o[0] - o[3] * lo, o[1] + o[2] * lo]; };
          const loB = XX.laneOff(e, lb, 1.9, s);
          // 차도가 좁아 차로 위치가 겹치는 곳(laneOff가 같은 값으로 모임)은 비워 둘 차로까지 막지 않게 3 m 넘게 떨어진 차로만 막는다
          for (let l = la; l <= lb; l++) if (pat ? l === lb : l < lb && Math.abs(XX.laneOff(e, l, 1.9, s) - loB) > 3) { const lo = XX.laneOff(e, l, 1.9, s); const P = pierAt(e, s, lo); piers.push({ x: P[0], z: P[1], r: 0.8 }); if (process.env.AP_PIERS) console.log(name, 'pier', e.id, l, la, lb, nl, +lo.toFixed(1), Math.round(s)); }
          want = want < 600 ? 700 : 1e9; pat ^= 1;
        }
        acc += e.L - AP.off[i];
      }
    }
    let sHits = 0, inHit = false;
    let busT = 0, alT = 0, t = 0, n = 0, off = 0, walk = 0, ovl = 0, latSum = 0, latMax = 0, jerk = 0, prevSt = 0, reds = 0, crosses = 0, stopped = 0, hard = 0, prevV = 0, errs = 0, maxLatAcc = 0;
    let arrived = false, prevK = -1, prevEdge = 0, dist = 0;
    const dt = 1 / 30, T0 = traffic.getSignalState().simTime;
    const ovSet = new Set();
    const why = {};
    const hb = {};
    const cap = Math.max(900, route / 2.8); // 평균 10 km/h(서울 도심 막힘 포함)까지 기다린다
    for (let k = 0; k < 30 * cap; k++) {
      const bx = car.pos.x, bz = car.pos.z, bv = car.speed;
      try { traffic.update(dt, st.pos, car.pos, { active: [], crowd: [] }); } catch (err) { errs++; if (errs < 3) console.log(name, 'update threw', err.message); }
      const pushed = Math.hypot(car.pos.x - bx, car.pos.z - bz) > 0.02 || car.speed !== bv;
      if (!traffic.autopiloting) { arrived = AP.done === 1; break; }
      const px = car.pos.x, pz = car.pos.z;
      { const ce = AP.path[AP.k]; if (ce?.ys) { const o = []; traffic.apm.X.sample(ce, [AP.s], o); car.pos.y = o[4]; } else car.pos.y = 0; } // 고가(ys) 위에서는 차 높이도 고가 높이(게임은 지면 높이를 따른다)
      if (AP.path[AP.k]?.al && Math.abs(car.speed) > 0.5) alT += dt; // 골목 길(즉석 간선)로 달린 시간
      if (process.env.AP_TRACE && k % 120 === 0) console.log(name, 'tr', Math.round(t), Math.round(car.pos.x), Math.round(car.pos.z), car.yaw.toFixed(2), car.speed.toFixed(1), AP.path[AP.k]?.id, Math.round(AP.s), AP.k, AP.path.length, JSON.stringify(AP.kt));
      { const h = stepCar(car, spec, dt); if (h && !inHit) { sHits++; if (process.env.AP_DEBUG) console.log(name, 'pierhit', Math.round(car.pos.x), Math.round(car.pos.z), AP.path[AP.k]?.id, Math.round(AP.s), car.speed.toFixed(1), JSON.stringify(AP.rv), AP.nud, AP.ov, JSON.stringify(AP.kt), JSON.stringify(car.ai), AP.sb); } inHit = !!h; } st.pos.copy(car.pos); t += dt; dist += Math.hypot(car.pos.x - px, car.pos.z - pz);
      if (k % 15 === 0) loadAround(car.pos.x, car.pos.z);
      const v = car.speed, a = (v - prevV) / dt; prevV = v;
      if (a < -6 && Math.abs(v - a * dt) > 1) { const w = AP.why, kk = pushed ? 'push' : !w || !w.length ? String(w) : w[2] === 0.6 ? 'signal' : w[2] === 0.3 ? 'dest' : w[3] ? 'lead' + (w[4] ? 'Pred' : '') + (w[3].kind ? 'P' : '') : 'other'; hb[kk] = (hb[kk] || 0) + 1; if (!pushed) hard++; if (process.env.AP_HB) console.log(name, "HB", kk, Math.round(car.pos.x), Math.round(car.pos.z), v.toFixed(1), a.toFixed(1), "e", AP.path[AP.k].id, Math.round(AP.s), "goalD", AP.goalD | 0, JSON.stringify(AP.why?.slice?.(0, 3)), JSON.stringify(car.ai), spec.accel, spec.brake, !!AP.rv); }
      const yr = car.steer * v / Math.max(3, spec.length * 0.85) / (1 + Math.abs(v) / 30);
      if (Math.abs(yr * v) > maxLatAcc) { maxLatAcc = Math.abs(yr * v); if (process.env.AP_DEBUG && maxLatAcc > 8) console.log(name, 'latacc', maxLatAcc.toFixed(1), Math.round(car.pos.x), Math.round(car.pos.z), v.toFixed(1), AP.path[AP.k]?.id, Math.round(AP.s), pushed, 'st', car.steer.toFixed(2), JSON.stringify(car.ai), 'lat', AP.lat.toFixed(1), AP.lane, JSON.stringify(AP.ov), AP.nud, AP.path.slice(Math.max(0, AP.k - 1), AP.k + 2).map(q => q.id + ':' + Math.round(q.L) + ':' + q.c), AP.k, AP.path.length, AP.tail); }
      jerk += Math.abs(car.steer - prevSt); prevSt = car.steer;
      // 서 있던 이유(신호, 도착, 앞차가 섬/막힘/움직임, 예측)별 시간
      if (Math.abs(v) < 0.3) { const w = AP.why, kk = !w || !w.length ? String(w) : w[2] === 0.6 ? 'signal' : w[2] === 0.3 ? 'dest' : w[3] ? 'lead' + (w[3].kind ? 'P' : w[3].ref.motion[1] < 0.3 ? (w[3].ref.blockT > 5 ? 'Blocked' : 'Stopped') : 'Moving') + (w[4] ? 'Pred' : '') : 'other'; why[kk] = (why[kk] || 0) + dt; stopped += dt; if (process.env.AP_DEBUG && stopped % 60 < dt) if (process.env.AP_CHAIN && w && w[3] && w[3].ref) { const ch = []; let q = w[3].ref; for (let j = 0; j < 8 && q && q.motion; j++) { ch.push([q.kind, q.edge?.id, Math.round(q.motion[0]), q._who, +(q.blockT || 0).toFixed(0), Math.round(q.motion[4]), Math.round(q.motion[6]), q.motion[1].toFixed(1)]); q = q._who === 3 ? 'ME' : q._wr; if (q === 'ME') { ch.push('ME'); break; } } console.log(name, 'chain', JSON.stringify(ch)); } console.log(name, 'stuck', 'mw', AP.mwT?.toFixed(1), JSON.stringify(AP.rv), JSON.stringify(AP.kt), AP.lvT?.toFixed(1), AP.lsT?.toFixed(0), JSON.stringify(AP.ov), AP.nud, kk, w && w[3] && w[3].ref && w[3].ref.motion ? JSON.stringify([w[3].ref.kind, w[3].ref.edge?.id, Math.round(w[3].ref.motion[0]), +(w[3].ref.blockT || 0).toFixed(1), w[3].ref._who, +(w[3].ref.stuckT || 0).toFixed(1), +(w[3].ref.m2 ?? w[3].ref.motion[2]).toFixed?.(1), Math.round(w[0])]) : '', Math.round(t), Math.round(car.pos.x), Math.round(car.pos.z), 'edge', AP.path[AP.k].id, Math.round(AP.s), 'lane', AP.lane, 'lat', AP.lat.toFixed(1), 'blocked ahead', AP.sb); }
      // 신호: 앞 범퍼가 정지선을 넘는 순간 그 방향 신호가 지금과 1초 전 모두 적색이면 위반(적색 우회전 일시정지 후 통과는 뺀다)
      {
        const e = AP.path[AP.k], X = traffic.apm.X;
        if (e && e.el >= 0 && !X.inBox(e)) {
          const d = e.L - X.stopRem(e) - AP.s - spec.length * 0.5, key = e.id;
          if (prevK === key && prevEdge > 0 && d <= 0) {
            crosses++;
            const L = G.lights[e.el], T = traffic.getSignalState().simTime;
            if (AP.rorK !== AP.k && signalPhaseState(L, T, e.ea, {}).veh === 1 && signalPhaseState(L, T - 1, e.ea, {}).veh === 1) { reds++; if (process.env.AP_DEBUG) console.log(name, 'red', e.id, Math.round(car.pos.x), Math.round(car.pos.z), v.toFixed(1)); }
          }
          prevK = key; prevEdge = d;
        } else prevK = -1;
      }
      if (k % 6) continue;
      // 차로 중심에서 벗어난 정도와 차도 이탈(교차로 노드 20m 안은 빼고)
      const e = AP.path[AP.k];
      if (!e) continue;
      const nearNode = AP.s - (AP.off[AP.k] || 0) < (AP.off[AP.k] > 0 ? 25 : 20) || e.L - AP.s < 20 || AP.goalD < 25; // 골목 입구에서 꺾어 드는 곳, 목적지에 대는 곳도 뺀다 // 간선 중간에서 들어선 곳(골목 입구)도 교차로로 본다
      const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
      let bad = 0, side = 0;
      for (const [u, w] of [[0.45, 0.5], [0.45, -0.5], [-0.45, 0.5], [-0.45, -0.5]]) {
        const cx = car.pos.x + fx * spec.length * u + fz * spec.width * w, cz = car.pos.z + fz * spec.length * u - fx * spec.width * w, c = classify(cx, cz);
        if (c !== 1) bad++; if (c === 2) side++;
      }
      n++;
      if (!nearNode && Math.abs(v) > 1 && AP.lane === 0 && traffic.apm.X.laneCount(e) > 1 && traffic.apm.busOf(e) & 1) busT += 0.2; // 중앙 버스전용차로 주행(표본 0.2초마다, 막힌 길 비켜 가기 포함, 보고만 한다)
      if (bad && !nearNode) { off++; if (side) walk++; if (process.env.AP_DEBUG && off < 8) console.log(name, 'off', e.id, Math.round(car.pos.x), Math.round(car.pos.z), Math.round(AP.s), Math.round(e.L), v.toFixed(1), JSON.stringify(AP.kt), JSON.stringify(AP.rv), AP.ktN); }
      if (!nearNode && Math.abs(v) > 2) {
        const dev = Math.abs(AP.cte); latSum += dev; latMax = Math.max(latMax, dev);
      }
      for (const ag of traffic.agents) {
        if (!ag.active) continue;
        const dx = ag.motion[4] - car.pos.x, dz = ag.motion[6] - car.pos.z;
        if (Math.abs(ag.motion[5] - car.pos.y) < 3.5 && obbHit(dx, dz, fx, fz, spec.length - 0.6, spec.width - 0.5, ag.motion[7], ag.motion[8], ag.len - 0.6, ag.wid - 0.5)) { if (!ovSet.has(ag.slot)) { ovSet.add(ag.slot); ovl++; if (process.env.AP_DEBUG) console.log(name, 'hit', ag.kind, Math.round(car.pos.x), Math.round(car.pos.z), v.toFixed(1), ag.motion[1].toFixed(1), 'along', (dx * fx + dz * fz).toFixed(1), 'lat', (dx * fz - dz * fx).toFixed(1), 'dot', (fx * ag.motion[7] + fz * ag.motion[8]).toFixed(2), 'ag', ag.edge?.id, ag.swT?.toFixed(1), ag._who, ag._whoH, ag.stuckT?.toFixed(1), ag.blockT?.toFixed(1), ag.lo?.toFixed(1), 'me', AP.path[AP.k]?.id, Math.round(AP.s), JSON.stringify(AP.rv), AP.path[AP.k]?.al, t.toFixed(0)); } }
      }
    }
    if (traffic.autopiloting) traffic.autopilot(false);
    const r = { name, route: Math.round(route), reach: AP.reach, km: +(dist / 1000).toFixed(2), arrived, sec: Math.round(t), kmh: +(dist / Math.max(1, t) * 3.6).toFixed(1), stoppedSec: Math.round(stopped), offPct: +(100 * off / Math.max(1, n)).toFixed(1), laneDevAvg: +(latSum / Math.max(1, n)).toFixed(2), maxLatAcc: +maxLatAcc.toFixed(1), hardBrakesPerKm: +(hard / 30 / Math.max(0.1, dist / 1000)).toFixed(2), reds, crosses, hits: ovl, alley: Math.round(alT), busLane: Math.round(busT), tail: [AP.tail, AP.tN, +(AP.gd || 0).toFixed(0)], goalM: +Math.hypot(car.pos.x - gx, car.pos.z - gz).toFixed(1), piers: piers.length, pierHits: sHits, errs, hb, why: Object.fromEntries(Object.entries(why).map(([a, b]) => [a, Math.round(b)])) };
    rows.push(r);
    console.log('[autopilot-drive]', JSON.stringify(r));
  }
  traffic.dispose();
  // 급제동은 AI 차에 받혀 밀린 프레임(push)을 빼고 센다.
  // 기준(2026-12-12 고치기 전 같은 경로): 켜면 교통 갱신이 매 프레임 오류(앞차 판단에서 ag.edge 없음), 코너 횡가속 최대 21 m/s², 신호 위반 경로당 0~4.
  // 앞 AI 차들의 신호 대기,교착 줄은 시간마다 달라 도착은 대부분(75% 이상)만 본다.
  const arrived = rows.filter(r => r.arrived).length;
  for (const r of rows) {
    assert.equal(r.errs, 0, `${r.name}: traffic update threw while on autopilot`);
    assert.ok(r.offPct <= 1.5, `${r.name}: ${r.offPct}% of samples with a corner off the carriageway`);
    assert.ok(r.laneDevAvg <= 0.4, `${r.name}: average ${r.laneDevAvg} m off the lane centre`);
    assert.ok(r.maxLatAcc <= 9, `${r.name}: lateral acceleration ${r.maxLatAcc} m/s2`);
    assert.ok(r.hardBrakesPerKm <= 1.5, `${r.name}: ${r.hardBrakesPerKm} s of braking over 6 m/s2 per km`);
  }
  assert.equal(rows.reduce((a, r) => a + r.pierHits, 0), 0, 'autopilot hit a fixed obstacle on the road');
  for (const r of rows) if (/골목/.test(r.name)) assert.ok(r.arrived && r.alley > 0 && r.goalM < 8, `${r.name}: alley route not driven (arrived ${r.arrived}, ${r.alley} s on alley roads, ${r.goalM} m from the goal)`);
  assert.ok(arrived >= Math.ceil(rows.length * 0.75), `only ${arrived} of ${rows.length} trips arrived`);
  assert.ok(rows.reduce((a, r) => a + r.reds, 0) <= 1, 'autopilot ran red lights');
  assert.ok(rows.reduce((a, r) => a + r.hits, 0) <= rows.length, 'autopilot car overlapped traffic cars');
  console.log(`[PASS] autopilot-drive: ${arrived}/${rows.length} arrived; ${rows.map(r => `${r.name} ${r.km} km ${r.kmh} km/h`).join(', ')}`);
} finally {
  globalThis.fetch = origFetch;
  delete globalThis.__game;
}
