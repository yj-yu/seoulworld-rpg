// 서울시 버스 노선,배차 기반 AI 시내버스 + 도로 그래프 기반 AI 차량 및 신호등 연동
import roundabouts from './roundabouts.json' with { type: 'json' };
import { busDisplay } from './bus-display.js';
import * as THREE from '../three-ns.js';
import { InstancedBufferAttribute } from 'three';
import { finishCar } from '../fleet/exterior.js';
import { parkedGeometry, loadTrafficPack as _loadTrafficPack } from '../fleet/models.js';
export { setFleetSpecs } from '../fleet/specs.js';
import { setTrafficMeta, getTrafficMeta, patchShader, colorPart } from '../props/streetlights.js';
import { key as cellKey } from '../props/streetlight-placement.js';
export { createStreetlights } from '../props/streetlights.js';
export { createBusStops } from '../props/bus-stops.js';
import { inHanBridgeWaterCorridor, bridgeSurfaceAt } from '../han-geo.js';
import { loadGlbGeometries } from '../glb-lite.js';
import { warmHidden } from '../zero-hitch.js';
import { assetUrl, pointInPoly, fmt, segProj } from '../streamer.js';
import { loadTransitPoints, TRANSIT_KIND } from '../transit-points.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { parseRoadNames, pickRoadName, signNumbers } from './road-names.js';
import { CHUNK_SIZE } from '../chunk-format.js';
import { wanted, honk, siren, lifeText } from './street-life.js';
import { createBreakables } from './breakables.js';
import { FleetSpecs } from '../fleet/specs.js';
import { hypot as Mhypot } from '../hyp.js';
export { wanted } from './street-life.js';

export const loadTrafficPack = async url => {
  const [r, m] = await Promise.all([
    _loadTrafficPack(url),
    fetch(assetUrl('data/traffic-meta.json')).then(x => (x.ok ? x.json() : null)).catch(() => null),
  ]);
  if (m) setTrafficMeta(m);
  return r;
};

const { min: Mmin, max: Mmax, abs: Mabs, floor: Mfloor, round: Mround, ceil: Mceil, sin: Msin, cos: Mcos, atan2: Matan2, sqrt: Msqrt, acos: Macos, PI } = Math;
const BRIDGE_LAT_TOL = 1.5;

function classifyHanEdge(pts) {
  // [BLDG-B] every Han bridge corridor lies within about 30 km of the origin: regional edges far from Seoul skip the 10 m sampling
  if (Mabs(pts[0]) > 45e3 || Mabs(pts[1]) > 45e3) return 0;
  let cr = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], dx = pts[i + 2] - ax, dz = pts[i + 3] - az, m = Mmax(1, Mceil(Mhypot(dx, dz) / 10));
    for (let k = 0; k <= m; k++) {
      const x = ax + dx * k / m, z = az + dz * k / m;
      if (!inHanBridgeWaterCorridor(x, z)) continue;
      cr = 1;
      if (bridgeSurfaceAt(x, z, BRIDGE_LAT_TOL) === null) return 2;
    }
  }
  return cr;
}

let SEOUL_BUS_LINES = { blue: [], green: [] };

const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _pos = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1), _zeroScale = new THREE.Vector3(0, 0, 0);
const _euler = new THREE.Euler(0, 0, 0, 'YXZ'), _col = new THREE.Color(), _sigCol = new THREE.Color(), _lvC = new THREE.Color();
// [BLDG-A] 버스 도색 칸 색: 채널마다 2 + 몸(0~255) + 띠(0~255)/256, 파랑 정수부에 무늬 x 256(셰이더 veh가 풂, scripts/patches/bus-livery.mjs)
const packLiv = (im, i, [body, band, pat]) => {
  _col.setHex(body); _lvC.setHex(band); const q = v => Mmin(255, Mmax(0, Mround(v * 255)));
  im.setColorAt(i, _col.setRGB(2 + q(_col.r) + q(_lvC.r) / 256, 2 + q(_col.g) + q(_lvC.g) / 256, 2 + 256 * pat + q(_col.b) + q(_lvC.b) / 256));
};
const TOD_N = { night: 1, sunset: 0.6, morning: 0.15, noon: 0 };

// Korean 4-phase signal aspect encodings (match public/data/traffic-meta.json lensFrag):
// veh (instanceColor.r): 0.00=Green, 0.25=Green+LeftArrow, 0.50=Yellow, 0.75=Red+LeftArrow, 1.00=Red
// ped (instanceColor.g): 0.00=PedRed, 0.50=PedGreenBlinkOff, 1.00=PedGreenOn
export const SIGNAL_VEH = { GREEN: 0, GREEN_LEFT: 0.25, YELLOW: 0.5, RED_LEFT: 0.75, RED: 1 };
export const SIGNAL_PED = { RED: 0, BLINK_OFF: 0.5, GREEN: 1 };
export const SIGNAL_FLAG = { LEFT_ARROW: 1, DIAGONAL: 2, MAJOR_4WAY: 4, PED_LIGHT: 8 };

const CYCLE_STD = 42, CYCLE_DIAG = 55;

function hashSeed(a, b) {
  let h = Math.imul((a * 73856093) ^ (b * 19349663), 2654435761);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

// Smooth avenue green-wave phase offset so driving down major Seoul corridors feels alive
function corridorOffset(cx, cz, flags) {
  const cyc = (flags & SIGNAL_FLAG.DIAGONAL) ? CYCLE_DIAG : CYCLE_STD;
  const wave = Mfloor(cx / 180) * 5.5 + Mfloor(cz / 180) * 7.0 + hashSeed(Mround(cx), Mround(cz)) * 2.5;
  return ((wave % cyc) + cyc) % cyc;
}

export function parseSeoulSignals(buf) {
  if (!buf || buf.byteLength < 16) return null;
  const dv = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
  if (dv.getUint8(0) !== 83 || dv.getUint8(1) !== 83 || dv.getUint8(2) !== 73 || dv.getUint8(3) !== 71) return null;
  if (dv.getUint16(4, true) !== 1) return null;
  const stepM = dv.getUint16(6, true) / 1000, count = dv.getUint32(8, true);
  if (!count || dv.byteLength < 16 + count * 6) return null;
  const offX = 16, offZ = offX + count * 2, offF = offZ + count * 2, offY = offF + count;
  const xs = new Float32Array(count), zs = new Float32Array(count), flags = new Uint8Array(count), yaws = new Float32Array(count);
  const kAng = PI / 256;
  for (let i = 0; i < count; i++) {
    xs[i] = dv.getInt16(offX + i * 2, true) * stepM;
    zs[i] = dv.getInt16(offZ + i * 2, true) * stepM;
    flags[i] = dv.getUint8(offF + i);
    yaws[i] = dv.getUint8(offY + i) * kAng;
  }
  return { count, xs, zs, flags, yaws };
}

function boxParts(specs, base) {
  const parts = base ? [base] : [];
  for (const [w, h, d, x, y, z, hex, sym] of specs) {
    _col.setHex(hex);
    for (const s of sym ? [-1, 1] : [1]) parts.push(colorPart(new THREE.BoxGeometry(w, h, d), x * s, y, z, [_col.r, _col.g, _col.b]));
  }
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  geo.computeBoundingSphere();
  return geo;
}

function eachNear(m, gx, gz, fn, r = 1) {
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++)
    for (const v of m.get(cellKey(gx + dx, gz + dz)) || []) fn(v);
}

function buildSeoulBusGeometry() {
  const geo = parkedGeometry('shuttle').clone(), p = geo.attributes.position, col = geo.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const r = col.getX(i), b = col.getZ(i);
    if ((b > 0.22 && b > r * 3) || (p.getY(i) < 1.7 && r > 0.7 && (Mabs(p.getX(i)) > 1.2 || Mabs(p.getZ(i)) > 4.8))) col.setXYZ(i, 1, 1, 1);
  }
  const bus = boxParts([
    [1.84, 0.3, 0.04, 0, 2.66, 4.9, 0x04f808],
    [0.46, 0.18, 0.05, 0.9, 0.78, 4.9, 0xd0e0f0, 1],
    [0.26, 0.58, 0.05, 1.04, 0.96, -4.93, 0xd02028, 1],
  ], geo);
  // 축간 거리와 타이어는 보존하고 앞뒤 오버행을 상세 모델에 맞춘다.
  const pos = bus.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    pos.setZ(i, z + Math.sign(z) * Mmax(0, Mabs(z) - 3.6) * .55);
  }
  return bus;
}

const buildTrafficPoleGeometry = () => boxParts(getTrafficMeta().trafficPoleSpecs || [[0.22, 5.7, 0.22, 0, 2.85, 0, 0x2b313a]]);

// [BLDG-B] seoul-signal.glb Structure carries a fixed road-name blade '서울대로 / SEOUL-DAERO' (scripts/blender/gen_seoul_signal.py,
// 1.92 x 0.54 m at x 1.62, y 5.26) inside the box of the dynamic plate (traffic-road-signs 1.96 x 0.57 x 0.096 m), so it only showed
// where a plate is hidden: regional heads with no OSM name (gpu-a shots-1213-x, Gwangju Sangmu facing 90 degrees). Its triangles (all
// three corners inside that box) are dropped from the index; the clamps and hanger straps above stay. Returns the count dropped
export function stripSignBlade(geo) {
  const P = geo?.attributes?.position, I = geo?.index;
  if (!P || !I) return 0;
  const inBox = i => Mabs(P.getX(i) - 1.62) <= 0.99 && Mabs(P.getY(i) - 5.26) <= 0.29 && Mabs(P.getZ(i)) <= 0.06;
  const keep = [];
  for (let t = 0; t < I.count; t += 3) { const a = I.getX(t), b = I.getX(t + 1), c = I.getX(t + 2); if (!(inBox(a) && inBox(b) && inBox(c))) keep.push(a, b, c); }
  const n = (I.count - keep.length) / 3;
  if (n) geo.setIndex(keep);
  return n;
}

export function pickRoadSignIdx(x, z, yaw, signs = getTrafficMeta().roadSigns) {
  if (!signs?.length) return 0;
  const hasYaw = Number.isFinite(yaw), ax = hasYaw ? Mcos(yaw) : 0, az = hasYaw ? -Msin(yaw) : 0;
  let best = 0, bestS = Infinity;
  for (let i = 0; i < signs.length; i++) {
    const r = signs[i];
    for (let j = 2; j + 3 < r.length; j += 2) {
      const p = segProj(x, z, r[j], r[j + 1], r[j + 2], r[j + 3]), d = Msqrt(p[3]);
      let sc = d;
      if (hasYaw && d < 120 && p[4] > 1) sc -= Mabs((r[j + 2] - r[j]) * ax + (r[j + 3] - r[j + 1]) * az) / Msqrt(p[4]) * 45 * (1 - d / 120);
      if (sc < bestS) { bestS = sc; best = i; }
    }
  }
  return best;
}

// 교차로 도로명판 아틀라스(2048x2048, 512x128 칸 64개). 칸 내용은 지금 보이는 신호등 머리의 실제 도로명으로 바꿔 그립니다.
const RS_FONT = '"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
function drawRoadSignCell(ctx, i, ko, en, nums) {
  const ox = (i & 3) * 512, oy = (i >> 2) * 128;
  ctx.fillStyle = '#004C97';
  ctx.fillRect(ox, oy, 512, 128);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(ox + 8, oy + 8, 496, 112, 8); else ctx.rect(ox + 8, oy + 8, 496, 112);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // nums === false: 교차로명판(화살표,번호 없음, 이름만 크게)
  if (nums !== false) for (const s of [-1, 1]) {
    const tip = ox + (s < 0 ? 22 : 490), mid = tip - s * 22, end = tip - s * 44;
    ctx.beginPath();
    ctx.moveTo(tip, oy + 64); ctx.lineTo(mid, oy + 46); ctx.lineTo(mid, oy + 56);
    ctx.lineTo(end, oy + 56); ctx.lineTo(end, oy + 72); ctx.lineTo(mid, oy + 72); ctx.lineTo(mid, oy + 82);
    ctx.closePath(); ctx.fill();
  }
  let tx0 = ox + (nums === false ? 26 : 70), tx1 = ox + (nums === false ? 486 : 442);
  if (nums) {
    ctx.font = `700 30px ${RS_FONT}`;
    ctx.fillText(String(nums[0]), ox + 92, oy + 64, 52);
    ctx.fillText(String(nums[1]), ox + 420, oy + 64, 52);
    tx0 = ox + 124; tx1 = ox + 388;
  }
  const cx = (tx0 + tx1) / 2, w = tx1 - tx0;
  ctx.font = `800 ${ko.length > 7 ? 40 : 50}px ${RS_FONT}`;
  ctx.fillText(ko, cx, en ? oy + 50 : oy + 66, w);
  if (!en) return;
  ctx.fillStyle = '#eef5ff';
  ctx.font = '700 25px "Noto Sans","Inter",Arial,sans-serif';
  ctx.fillText(en, cx, oy + 96, w);
}

// 아틀라스는 GPU에만 둔다(2048x2048 캔버스 16 MB를 들고 있지 않음, iOS에서는 캔버스도 GPU 메모리를 따로 잡는다).
// 칸은 512x128 작은 캔버스에 같은 좌표계(정수 평행이동)로 그려 그 자리에 올리므로 칸 안 픽셀은 큰 캔버스에 그리던 때와 같다.
function buildRoadSignAtlas(signs) {
  if (typeof document === 'undefined') return new THREE.CanvasTexture({ width: 1, height: 1 });
  const t = Object.assign(new THREE.DataTexture(null, 2048, 2048, THREE.RGBAFormat), { colorSpace: THREE.SRGBColorSpace, anisotropy: 8, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
  t.source.dataReady = false; t.needsUpdate = true;
  const q = t.userData.q = new Map();
  for (let i = 0; i < 64; i++) q.set(i, i < signs.length ? [signs[i][0], signs[i][1], null] : null);
  return t;
}

// 짧은 Float32Array 수만 개(간선 점, 역방향 점, 누적 길이)는 배열마다 버퍼를 따로 잡으면 개당 약 200 B가 붙는다.
// 큰 풀의 subarray 보기로 나눠 주면 그래프 힙이 약 4 MB 준다 (값과 길이는 같다).
let fPool = null, fAt = 0;
const fArr = n => {
  if (!fPool || fAt + n > fPool.length) { fPool = new Float32Array(Math.max(65536, n)); fAt = 0; }
  return fPool.subarray(fAt, fAt += n);
};
// 청크의 일방통행 방향은 점 순서다. 양방향 상판만 역방향 경로를 만든다.
export function viaductEdges(s, id = -1) {
  const out = [], n = s.pts.length;
  for (let rev = 0; rev < (s.o ? 1 : 2); rev++) {
    const pts = new Float32Array(n * 2), ys = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = rev ? n - 1 - i : i;
      pts[i * 2] = s.pts[k][0]; pts[i * 2 + 1] = s.pts[k][1]; ys[i] = s.ys[k];
    }
    const e = mkEdge(id - out.length, -1, -1, s.c, s.w, pts, ys);
    if (e) { e.ow = +!!s.o; out.push(e); }
  }
  return out;
}

// 횡가속도 2 m/s²를 가정한 추정 속도, 최대 30 km/h.
const ringSpeed = e => Mmin(8.33, Msqrt(2 * e.ring));
export function turnOf(e, n) {
  if (e.ring && n?.ring) return 0;
  const r = n ? n.dx0 * -e.dz1 + n.dz0 * e.dx1 : 0;
  return r > 0.4 ? 2 : r < -0.4 || (e.u >= 0 && n?.v === e.u) ? 1 : 0;
}

function mkEdge(id, u, v, c, w, pts, ys, ring = 0) {
  const n = pts.length >> 1, cumLen = fArr(n);
  let L = 0;
  for (let i = 1; i < n; i++) cumLen[i] = (L += Mhypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]));
  if (L < (ring ? 1 : ys ? 12 : 6)) return null;
  const k = n * 2, l0 = cumLen[1] || 1, l1 = L - cumLen[n - 2] || 1;
  return {
    id, u, v, c, w, pts, ys, ring, cumLen, L, mx: (pts[0] + pts[k - 2]) * 0.5, mz: (pts[1] + pts[k - 1]) * 0.5,
    dx0: (pts[2] - pts[0]) / l0, dz0: (pts[3] - pts[1]) / l0, dx1: (pts[k - 2] - pts[k - 4]) / l1, dz1: (pts[k - 1] - pts[k - 3]) / l1,
    b: c <= 2 && (!ys || w >= 6.5), bridge: false, el: -1, ea: 0, stopS: -1, sn: '',
    ri: -1, sep: 0, ow: 0, crA: null, clA: null, cr: 0, cl: 0, ib: false, ibL: null, ibR: 0, icr: null, // 나중에 붙는 필드를 미리 두어 모든 간선이 한 모양(객체 안 슬롯)을 쓴다
  };
}

// 모퉁이 인도까지 바깥으로 넓혀 찾는다(넓은 간선 교차로는 모퉁이가 중심에서 40m 넘게 떨어진다).
const HEAD_ORD = [];
for (let i = 0; i < 15; i++) for (let j = 0; j < 12; j++) HEAD_ORD.push([i * 3.4, j * 3.4]);
HEAD_ORD.sort((p, q) => p[0] + p[1] - q[0] - q[1]);
function placeIntersectionHeads(cx, cz, ang0, spanM, major4Way, clearFn, out = []) {
  out.length = 0;
  const bA = Mmax(8.5, Mmin(24, spanM * 0.76)), bS = Mmax(5.8, Mmin(18, spanM * 0.48));
  for (const ax of major4Way ? [0, 1] : [0]) for (const fl of [0, PI]) {
    const ang = ang0 + ax * (PI * 0.5) + fl, fx = Msin(ang), fz = Mcos(ang);
    for (const [da, ds] of HEAD_ORD) {
      const a = bA + da, s = bS + ds, mx = cx + fx * a - fz * s, mz = cz + fz * a + fx * s;
      if (Mhypot(a, s) > 64 || out.some(o => (o[1] - mx) ** 2 + (o[2] - mz) ** 2 < 12.25) || !clearFn(mx, mz)) continue;
      out.push([ax, mx, mz, ang]); break;
    }
  }
  return out;
}

export function buildRoadGraph(mapRoads, places, zones, mapOW, mapW) {
  const roads = [], rOW = [], rI = [], cellTouch = new Map(), nodes = [], nodeGrid = new Map(), edges = [];
  const pushMap = (m, k, ...v) => { let a = m.get(k); if (!a) m.set(k, a = []); a.push(...v); };
  const kF = (x, z, s) => cellKey(Mfloor(x / s), Mfloor(z / s)), k4 = (x, z) => cellKey(Mround(x / 4), Mround(z / 4));
  // 청크에 남은 원호를 복원한다. 다른 지역이나 버전의 그래프에는 적용하지 않는다.
  const arcs = new Map(), extra = [], links = [], ringOf = new Map();
  for (const [radius, approaches, ...rows] of roundabouts) {
    if (!rows.every(([i, , , x, z]) => i < 0 || (mapRoads?.[i] && Mhypot(mapRoads[i][2] - x, mapRoads[i][3] - z) < 1.3))) continue;
    links.push(...approaches);
    for (const [i, ...road] of rows) {
      ringOf.set(road, radius);
      if (i < 0) extra.push(road);
      else arcs.set(i, road);
    }
  }
  (mapRoads || []).forEach((r, i) => { if (r[0] <= 4 && r.length >= 6) {
    if (arcs.has(i)) { roads.push(arcs.get(i)); rOW.push('1'); rI.push(i); return; }
    // 일방 선의 지도 폭이 등급 기본값(18,22m)이라 실제 청크 차도보다 넓은 곳은 청크 폭(manifest.mapW)을 쓴다(고가 램프 등).
    roads.push(mapW?.[i] ? [r[0], mapW[i], ...r.slice(2)] : r); rOW.push(mapOW?.[i]); rI.push(i);
    const seen = new Set();
    for (let i = 2; i + 1 < r.length; i += 2) { const k = k4(r[i], r[i + 1]); if (!seen.has(k)) { seen.add(k); cellTouch.set(k, (cellTouch.get(k) || 0) + 1); } }
  } });
  for (const road of extra) { roads.push(road); rOW.push('1'); rI.push(-1); }
  for (const road of links) { roads.push(road); rOW.push('1'); rI.push(-2); }
  const nodeAt = (x, z, cls, ring = 0) => {
    const gx = Mround(x / 5), gz = Mround(z / 5);
    let bi = -1, bd = 49;
    eachNear(nodeGrid, gx, gz, id => { const n = nodes[id], d = (n[0] - x) ** 2 + (n[1] - z) ** 2; if (d < bd && (!(ring || n.ring) || d < 2.25)) { bd = d; bi = id; } });
    if (bi >= 0) { nodes[bi][2] = Mmin(nodes[bi][2], cls); return bi; }
    const id = nodes.length;
    nodes.push([x, z, cls, [], -1, id]);
    if (ring) nodes[id].ring = ring;
    pushMap(nodeGrid, cellKey(gx, gz), id);
    return id;
  };
  let maskedHanEdges = 0;
  // 분리 차로(중앙분리대 양쪽에 따로 그린 일방 도로): 같은 등급의 나란한 선이 4m~폭 안에 있으면 그 선은 일방이다.
  // 우측 통행이라 짝 선이 왼쪽에 오는 방향만 달리고, 차로는 두 선 사이 중앙선(sep/2)부터 바깥 가장자리까지 나눈다.
  const segG = new Map();
  roads.forEach((r, ri) => { if (r[0] <= 3 && r[1] >= 7) for (let i = 2; i + 3 < r.length; i += 2) pushMap(segG, kF((r[i] + r[i + 2]) / 2, (r[i + 1] + r[i + 3]) / 2, 40), ri, i); });
  // 청크 도로의 OSM 일방 표시(manifest.mapOW: '1' 선 방향, '2' 반대, '0' 양방향)가 있으면 그것을 따르고, 짝 선 거리는
  // 차로 나눔에만 쓴다(폭의 1.8배까지). 짝이 없는 일방로(ow 1)는 선 중심 폭 w 안에서만 왼쪽 차로를 두어 붙어 그린 반대 차도로 넘어가지 않는다. 표시가 없는 선만 위 추정을 쓴다.
  const oneWay = roads.map((r, ri) => {
    const f = rOW[ri], k = f === '1' ? 1 : f === '2' ? -1 : 0;
    if (f === '0' || r[0] > 3 || (r[1] < 7 && !k)) return k ? [k, 0] : null;
    let n = 0, hit = 0, left = 0, sep = 0;
    for (let i = 2; i + 3 < r.length; i += 2) {
      const mx = (r[i] + r[i + 2]) / 2, mz = (r[i + 1] + r[i + 3]) / 2, l = Mhypot(r[i + 2] - r[i], r[i + 3] - r[i + 1]) || 1, dx = (r[i + 2] - r[i]) / l, dz = (r[i + 3] - r[i + 1]) / l;
      let bd = Infinity, side = 0;
      n++;
      for (let gx = Mfloor(mx / 40) - 1; gx <= Mfloor(mx / 40) + 1; gx++) for (let gz = Mfloor(mz / 40) - 1; gz <= Mfloor(mz / 40) + 1; gz++) {
        const a = segG.get(cellKey(gx, gz));
        if (a) for (let q = 0; q < a.length; q += 2) {
          const o = roads[a[q]], j = a[q + 1];
          if (a[q] === ri || o[0] !== r[0]) continue;
          if (Mabs((o[j + 2] - o[j]) * dx + (o[j + 3] - o[j + 1]) * dz) < 0.94 * Mhypot(o[j + 2] - o[j], o[j + 3] - o[j + 1])) continue;
          const p = segProj(mx, mz, o[j], o[j + 1], o[j + 2], o[j + 3]), d = Msqrt(p[3]);
          if (p[0] > 0 && p[0] < 1 && d > 4 && d < Mmax(r[1], o[1]) * (k ? 1.8 : 1) && d < bd) { bd = d; side = (p[1] - mx) * -dz + (p[2] - mz) * dx; }
        }
      }
      if (bd < Infinity) { hit++; sep += bd; if (side < 0) left++; }
    }
    return k ? [k, hit >= n * 0.6 ? sep / hit : 0] : hit >= n * 0.6 ? [left * 2 >= hit ? 1 : -1, sep / hit] : null;
  });
  const pushPair = (u, v, cls, w, arr, ow, ri, ring) => {
    if (u === v || arr.length < 4) return;
    // 30m 안에서 되돌아가는(130도 넘게 꺾이는) 꼭짓점이 있는 구간은 지도 선 오류(교차로 고리 등)라 차가 서로 겹쳐 달리므로 뺀다.
    for (let i = 2; i + 3 < arr.length; i += 2) {
      const ax = arr[i] - arr[i - 2], az = arr[i + 1] - arr[i - 1], bx = arr[i + 2] - arr[i], bz = arr[i + 3] - arr[i + 1], la = Mhypot(ax, az), lb = Mhypot(bx, bz);
      if (ax * bx + az * bz < -0.64 * la * lb && Mmin(la, lb) < 30) return;
    }
    const pts = fArr(arr.length), h = classifyHanEdge(pts.set(arr) || pts);
    if (h === 2) { maskedHanEdges += 2; return; }
    // The two one-lane U-turns on Nodeul Island inherit the 18 m
    // carriageway width in mapRoads. Match their start coordinates, not IDs.
    if (h && arr.length>=10 && (arr[0]===-1670 && arr[1]===5366 || arr[0]===-1708 && arr[1]===5491)) w = 3.8;
    const n = arr.length, rev = fArr(n);
    for (let i = 0; i < n; i += 2) { rev[n - 2 - i] = arr[i]; rev[n - 1 - i] = arr[i + 1]; }
    for (const [a, b, P, s] of [[u, v, pts, 1], [v, u, rev, -1]]) {
      if (ow && ow[0] !== s) continue;
      const e = mkEdge(edges.length, a, b, cls, w, P, null, ring);
      if (!e) return;
      e.bridge = h === 1; e.ri = ri; if (ow) ow[1] ? e.sep = ow[1] : e.ow = 1;
      edges.push(e); nodes[e.u][3].push(e.id);
    }
  };
  // 회전부는 7 m보다 짧은 호가 있어 일반 노드 병합 전에 등록한다.
  for (const [p, radius] of ringOf) nodeAt(p[2], p[3], p[0], radius);
  roads.forEach((P, ri) => {
    const i = rI[ri], ring = ringOf.get(P);
    if (ring || i === -2) {
      const u = nodeAt(P[2], P[3], P[0], ring), v = nodeAt(P.at(-2), P.at(-1), P[0], ring);
      pushPair(u, v, P[0], P[1], P.slice(2), [1, 0], i, ring);
      return;
    }
    let run = [P[2], P[3]], u = nodeAt(P[2], P[3], P[0]);
    for (let i = 4; i + 1 < P.length; i += 2) {
      const x = P[i], z = P[i + 1];
      run.push(x, z);
      if (i + 2 >= P.length || (cellTouch.get(k4(x, z)) || 0) >= 2) {
        const v = nodeAt(x, z, P[0]);
        pushPair(u, v, P[0], P[1], run, oneWay[ri], rI[ri]);
        u = v; run = [x, z];
      }
    }
  });
  const inCampus = (x, z) => (zones || []).some(({ poly: P }) => {
    if (!P || P.length < 6 || !pointInPoly(x, z, P)) return false;
    for (let i = 0; i < P.length; i += 2) if (segProj(x, z, P[i], P[i + 1], P[(i + 2) % P.length], P[(i + 3) % P.length])[3] <= 900) return false;
    return true;
  });
  const candNodes = [], candGrid = new Map();
  for (const n of nodes) {
    if (n.ring || n[2] > 2 || n[3].length < 3 || inCampus(n[0], n[1])) continue;
    let md = 1, e0 = edges[n[3][0]];
    for (let i = 1; i < n[3].length; i++) md = Mmin(md, Mabs(e0.dx0 * edges[n[3][i]].dx0 + e0.dz0 * edges[n[3][i]].dz0));
    if (md < 0.72) { candNodes.push(n); pushMap(candGrid, kF(n[0], n[1], 40), n); }
  }
  const lights = [], used = new Uint8Array(nodes.length), poleB = new Map();
  for (let ri = 0; ri < roads.length; ri++) for (let P = roads[ri], i = 2; i + 3 < P.length; i += 2) {
    for (let gx = Mfloor((Mmin(P[i], P[i + 2]) - 24) / 100), gx1 = Mfloor((Mmax(P[i], P[i + 2]) + 24) / 100); gx <= gx1; gx++)
      for (let gz = Mfloor((Mmin(P[i + 1], P[i + 3]) - 24) / 100), gz1 = Mfloor((Mmax(P[i + 1], P[i + 3]) + 24) / 100); gz <= gz1; gz++)
        pushMap(poleB, cellKey(gx, gz), ri, i);
  }
  const clearRoad = (px, pz) => {
    const a = poleB.get(kF(px, pz, 100));
    if (!a) return true;
    for (let q = 0; q < a.length; q += 2) { const P = roads[a[q]], i = a[q + 1]; if (segProj(px, pz, P[i], P[i + 1], P[i + 2], P[i + 3])[3] < (P[1] * 0.5 + 1.25) ** 2) return false; }
    return true;
  };
  for (const nd of candNodes) {
    if (used[nd[5]]) continue;
    let sx = nd[0], sz = nd[1], cnt = 1, maxW = 8; used[nd[5]] = 1;
    const cl = [nd];
    eachNear(candGrid, Mfloor(nd[0] / 40), Mfloor(nd[1] / 40), o => {
      if (!used[o[5]] && (o[0] - nd[0]) ** 2 + (o[1] - nd[1]) ** 2 < 1444) { used[o[5]] = 1; cl.push(o); sx += o[0]; sz += o[1]; cnt++; }
    });
    const cx = sx / cnt, cz = sz / cnt, e0 = edges[nd[3][0]], ang0 = Matan2(e0.dx0, e0.dz0), lid = lights.length;
    for (const c of cl) { c[4] = lid; for (const eid of c[3]) maxW = Mmax(maxW, edges[eid].w); }
    const flags = SIGNAL_FLAG.LEFT_ARROW | SIGNAL_FLAG.MAJOR_4WAY | SIGNAL_FLAG.PED_LIGHT;
    const spanM = Mmax(11, maxW * 0.65 + 4);
    const heads = placeIntersectionHeads(cx, cz, ang0, spanM, true, clearRoad);
    lights.push([cx, cz, Msin(ang0), Mcos(ang0), corridorOffset(cx, cz, flags), heads, flags, spanM, -1]);
  }
  const BUCKET = 250, edgeBuckets = new Map(), busStops = [];
  for (const e of edges) {
    const lid = nodes[e.v][4];
    if (lid >= 0) { const L = lights[lid]; e.el = lid; e.ea = Mabs(e.dx1 * L[2] + e.dz1 * L[3]) >= 0.65 ? 0 : 1; }
    pushMap(edgeBuckets, kF(e.mx, e.mz, BUCKET), e.id);
  }
  for (const st of places || []) if (st.kind === 'station' || st.kind === 'gu') {
    let best = null, bs = 0, bd = 9025;
    eachNear(edgeBuckets, Mfloor(st.x / BUCKET), Mfloor(st.z / BUCKET), eid => {
      const e = edges[eid], P = e.pts;
      if (!e.b || e.L < 35) return;
      for (let i = 0; i + 3 < P.length; i += 2) { const p = segProj(st.x, st.z, P[i], P[i + 1], P[i + 2], P[i + 3]); if (p[3] < bd) { bd = p[3]; best = e; bs = e.cumLen[i >> 1] + p[0] * Msqrt(p[4]); } }
    });
    if (best && best.stopS < 0) {
      best.stopS = Mmin(best.L - 18, Mmax(18, bs));
      best.sn = `${st.name}${st.kind === 'station' ? '역' : ''} 정류소`;
      busStops.push({ name: best.sn, edgeId: best.id, x: st.x, z: st.z });
    }
  }
  // 빌드 전용 격자는 반환되는 clearRoad 클로저가 같은 스코프를 붙잡아 남으므로 비운다(약 4MB)
  [cellTouch, nodeGrid, segG, candGrid].map(m => m.clear());
  return { nodes, edges, lights, busStops, edgeBuckets, maskedHanEdges, clearRoad };
}

// motion[0..13]: 0:distance 1:speed 2:dwell 3:stopCooldown 4:x 5:y 6:z 7:tx 8:tz 9:yaw 10:pitch 11:pitchRise 12:matrixPitch 13:matrixYaw
// 실제 서울 버스정류장(Overture, ODbL)을 버스 통행 간선(e.b)의 우측 진행 방향 엣지에 붙인다.
// 매칭이 하나라도 되면 역,구청 기반 임시 정류장을 실제 정류장으로 교체한다. 엣지당 정류장 1개(가장 가까운 것).
export function fuseRealBusStops(graph, pts) {
  if (!graph || !pts?.count) return 0;
  const { edges, edgeBuckets, busStops } = graph, BUCKET = 250, best = new Map();
  for (let i = 0; i < pts.count; i++) {
    if (pts.kinds[i] !== TRANSIT_KIND.BUS) continue;
    const x = pts.xs[i], z = pts.zs[i];
    let be = null, bd = Infinity, bs = 0;
    eachNear(edgeBuckets, Mfloor(x / BUCKET), Mfloor(z / BUCKET), eid => {
      const e = edges[eid], P = e.pts;
      if (!e.b || e.bridge || e.L < 40) return;
      const lim = e.w / 2 + 9;
      for (let j = 0; j + 3 < P.length; j += 2) {
        const ax = P[j], az = P[j + 1], dx = P[j + 2] - ax, dz = P[j + 3] - az, L2 = dx * dx + dz * dz;
        if (L2 < 1) continue;
        const t = Mmax(0, Mmin(1, ((x - ax) * dx + (z - az) * dz) / L2)), px = x - ax - dx * t, pz = z - az - dz * t, d2 = px * px + pz * pz;
        // 우측통행: 정류장은 진행 방향 오른쪽 법선 (−dz, dx) 쪽에 있어야 한다
        if (d2 >= bd || d2 > lim * lim || px * -dz + pz * dx <= 0) continue;
        bd = d2; be = e; bs = e.cumLen[j >> 1] + t * Msqrt(L2);
      }
    });
    if (!be) continue;
    const prev = best.get(be.id);
    if (!prev || bd < prev.d2) best.set(be.id, { d2: bd, s: bs, i });
  }
  if (!best.size) return 0;
  for (const e of edges) { e.stopS = -1; e.sn = ''; }
  busStops.length = 0;
  for (const [eid, m] of best) {
    const e = edges[eid];
    e.stopS = Mmax(18, Mmin(e.L - 30, Mmax(30, m.s)));
    e.sn = pts.nameOf(m.i) || '정류소';
    busStops.push({ name: e.sn, edgeId: eid, x: pts.xs[m.i], z: pts.zs[m.i], real: 1 });
  }
  graph.busStopsVersion = (graph.busStopsVersion || 0) + 1;
  return busStops.length;
}

function sampleEdgeAt(e, motion, out) {
  const s = motion[0], P = e.pts, C = e.cumLen, clamped = Mmax(0, Mmin(e.L, s));
  let idx = 0;
  for (let i = 1; i < C.length; i++) { idx = i - 1; if (C[i] >= clamped) break; }
  const s0 = C[idx], seg = Mmax(0.01, C[idx + 1] - s0), t = (clamped - s0) / seg;
  const ax = P[idx * 2], az = P[idx * 2 + 1], bx = P[idx * 2 + 2], bz = P[idx * 2 + 3];
  out[0] = ax + (bx - ax) * t; out[1] = az + (bz - az) * t; out[2] = (bx - ax) / seg; out[3] = (bz - az) / seg;
  if (e.ys) { out[4] = e.ys[idx] + (e.ys[idx + 1] - e.ys[idx]) * t; out[5] = (e.ys[idx + 1] - e.ys[idx]) / seg; }
}

// Authentic Korean 4-phase intersection signal controller:
// Standard 42s cycle (Axis 0: 0..21s, Axis 1: 21..42s); Diagonal Scramble 55s cycle (+13s All-Ped Scramble 42..55s).
// Per-axis 21s sequence:
//   0.0..10.5s: Straight Green + Parallel Ped Green (0..7.0s steady, 7.0..10.5s 2Hz blink)
//  10.5..14.5s: Green + Protected Left-Turn Arrow (if hasLeftArrow) + Ped Red
//  14.5..17.0s: Red + Protected Left-Turn Arrow (if hasLeftArrow) + Ped Red
//  17.0..19.5s: Yellow + Ped Red
//  19.5..21.0s: All-Red Safety Clearance
const _phaseScratch = { veh: 1, ped: 0 };
// [BLDG-B] phaseFlash: after each signalPhaseState call, 1 while the walk light is in a flashing stretch (green and off every .25 s),
// whichever half of the flash it is in (ped alone cannot tell a green flash from a steady walk light); 0 otherwise. Flashing stretches
// last 2.5 s or more. Kept out of `out`, whose { veh, ped } shape the signal tests compare whole.
let phaseFlash = 0;
export const signalFlash = () => phaseFlash;
export function signalPhaseState(L, t, ax, out = _phaseScratch) {
  phaseFlash = 0;
  const flags = L[6] ?? (SIGNAL_FLAG.LEFT_ARROW | SIGNAL_FLAG.MAJOR_4WAY | SIGNAL_FLAG.PED_LIGHT);
  const hasArrow = (flags & SIGNAL_FLAG.LEFT_ARROW) !== 0;
  const isDiag = (flags & SIGNAL_FLAG.DIAGONAL) !== 0;
  const cyc = isDiag ? CYCLE_DIAG : CYCLE_STD;
  const u = (((t + L[4]) % cyc) + cyc) % cyc;
  const blinkOn = (Mfloor(t * 4) & 1) === 0;

  if (isDiag && u >= 42) {
    const w = u - 42;
    out.veh = SIGNAL_VEH.RED;
    out.ped = w < 7.5 ? SIGNAL_PED.GREEN : w < 11.5 ? (blinkOn ? SIGNAL_PED.GREEN : SIGNAL_PED.BLINK_OFF) : SIGNAL_PED.RED;
    phaseFlash = w >= 7.5 && w < 11.5 ? 1 : 0;
    return out;
  }

  const activeAx = u < 21 ? 0 : 1;
  if (ax !== activeAx) {
    out.veh = SIGNAL_VEH.RED;
    out.ped = SIGNAL_PED.RED;
    return out;
  }

  const v = activeAx === 0 ? u : u - 21;
  if (v < 10.5) {
    out.veh = SIGNAL_VEH.GREEN;
    out.ped = v < 7.0 ? SIGNAL_PED.GREEN : (blinkOn ? SIGNAL_PED.GREEN : SIGNAL_PED.BLINK_OFF);
    phaseFlash = v < 7.0 ? 0 : 1;
  } else if (v < 14.5) {
    if (hasArrow) { out.veh = SIGNAL_VEH.GREEN_LEFT; out.ped = SIGNAL_PED.RED; }
    else { out.veh = SIGNAL_VEH.GREEN; out.ped = v < 12.0 ? SIGNAL_PED.GREEN : (blinkOn ? SIGNAL_PED.GREEN : SIGNAL_PED.BLINK_OFF); phaseFlash = v < 12.0 ? 0 : 1; }
  } else if (v < 17.0) {
    if (hasArrow) { out.veh = SIGNAL_VEH.RED_LEFT; out.ped = SIGNAL_PED.RED; }
    else { out.veh = SIGNAL_VEH.GREEN; out.ped = blinkOn ? SIGNAL_PED.GREEN : SIGNAL_PED.BLINK_OFF; phaseFlash = 1; }
  } else if (v < 19.5) {
    out.veh = SIGNAL_VEH.YELLOW;
    out.ped = SIGNAL_PED.RED;
  } else {
    out.veh = SIGNAL_VEH.RED;
    out.ped = SIGNAL_PED.RED;
  }
  return out;
}

export function createTrafficManager({ scene, manifest, heightAt, sampleTerrainPair, coverAt, streamer, coll, st, onToast, onRideChange, busLines, isLowSpec }) {
  if (busLines) SEOUL_BUS_LINES = busLines;
  if (onToast) wanted.setToast(onToast);
  const breakables = createBreakables({ scene, st, onHit: spd => st?.car?.onHit?.(Math.min(6, spd * 0.3)) });
  const lowSpec = !!isLowSpec?.();
  const TM = getTrafficMeta(), graph = buildRoadGraph(manifest?.mapRoads, manifest?.places, manifest?.zones, manifest?.mapOW, manifest?.mapW);
  if (TM.help) globalThis.__game?.ui?.addHelp?.(...TM.help);
  const { nodes, edges, lights, busStops, edgeBuckets } = graph, ROAD_SURF_Y = TM.roadY || [];
  const motionFields = Object.fromEntries((TM.motion || []).map((name, i) => [name, { enumerable: true, get() { return this.motion[i]; }, set(v) { this.motion[i] = v; } }]));
  const _bulbs = (TM.bulbs || [0x1e242c, 0xff3b30, 0xffb703, 0x22c55e]).map(c => new THREE.Color(c));
  const roadLift = e => (e && !e.bridge ? (ROAD_SURF_Y[e.c] ?? 0.1) : 0);
  const surfY = (e, x, z, r = Infinity, tx = 0, tz = 0, cx = x, cz = z) => {
    const tn = e?.tun?.(x, z); if (tn != null) return tn; // 터널 안 차로: public/structs/tunnels.js가 단 노면
    const gh = heightAt(x, z), f = r < 1e8;
    let y = e?.bridge ? bridgeSurfaceAt(x, z, 4.7, f ? r + 2.8 : Infinity) : null;
    if (y !== null) return y;
    y = streamer?.deckHeightAt?.(cx, cz, r, 2.8, tx, tz, f && r > gh + 2 ? 7 : 1.5);
    if (y > -1e8) return y;
    y = coll?.roadAt(x, z, f ? r + 2.4 : gh + 1.5, r);
    if (!(y > -1e8)) y = gh + roadLift(e);
    return coverAt?.(x, z) === 3 && y < 5.05 ? 5.05 : y;
  };
  // 같은 청크를 다시 훑어도 기존 차의 경로와 새 차의 합류 판정은 같은 간선을 참조한다.
  const vEdges = [], decks = new WeakMap();
  let deckId = -1;
  let lastVC = -1;
  // 플레이어 시야 밖인가(300m 밖이거나 카메라 뒤쪽). 차를 없애거나 옮기는 일은 시야 밖에서만 한다(눈앞에서 사라지지 않게).
  const unseen = (x, z, px, pz) => { const ca = (st?.camYaw ?? (st?.yaw ?? 0) - PI) + PI, dx = x - px, dz = z - pz, d2 = dx * dx + dz * dz; return d2 > 9e4 || dx * Msin(ca) + dz * Mcos(ca) < 0.35 * Msqrt(d2); };
  const refreshViaducts = (px, pz, force) => {
    const cc = streamer?.committedCount ?? 0, had = vEdges.length;
    if (!streamer?.roadWaysAround || (!force && cc === lastVC)) return;
    lastVC = cc; vEdges.length = 0;
    for (const s of streamer.roadWaysAround(px, pz, 550)) if (s.ys && s.c <= 4 && s.w >= 4.5) {
      let list = decks.get(s);
      if (!list) {
        list = viaductEdges(s, deckId);
        deckId -= list.length;
        decks.set(s, list);
      }
      for (const e of list) vEdges.push(e);
    }
    if (!force && !had && vEdges.length) for (let i = 1; i < agents.length; i += 2) { const a = agents[i]; if (a !== ridingAgent && !a.edge?.ys && (!a.active || canRetire(a, px, pz))) spawnAgent(a, px, pz, i + 1); }
  };
  const root = Object.assign(new THREE.Group(), { name: 'seoul-ai-traffic' });
  scene.add(root);
  // [BLDG-A] the drawn instances (rIM, poleR) are culled against the camera that renders: update runs before the camera follows the player, and a
  // camera placed by a tool (gpu-a 1212-c: 10 to 22 m behind an ambulance 300 m from the player) rendered the list culled for the player's view,
  // so the ambulance was never drawn. The scene hook runs inside renderer.render after the camera matrix update and before buffers upload.
  const sceneBR = scene.onBeforeRender;
  scene.onBeforeRender = function (r, s, c, ...a) { if (!disposed && c?.isCamera && Number.isFinite(syX)) syncHi(syX, syZ, c); return sceneBR.call(this, r, s, c, ...a); };

  // 비,눈이 오면 낮에도 전조등,미등을 켠다.
  const todN = (g = globalThis.__game) => Mmax(TOD_N[g?.env?.tod] ?? +(scene?.fog?.color?.r < 0.15), /rain|snow/.test(g?.weather?.mode) ? 0.3 : 0), uNight = { value: todN() };
  const ps = (s, v, f) => { s.vertexShader = patchShader(s.vertexShader, v); s.fragmentShader = patchShader(s.fragmentShader, f); };
  const inc = a => a.map(([k, b]) => [k, `#include <${k}>\n${b}`]);
  const displays = busDisplay((TM.agentSpec || []).reduce((n, a) => n + (a[4] ? a[3] : 0), 0));
  const trafficMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.17, roughness: 0.43, side: THREE.DoubleSide });
  // 차량 셰이더(전조등,미등,버스 LED,방향지시등,제동등)는 traffic-meta.json veh에 둔다(JS 용량). aSig: 1 왼쪽, 2 오른쪽 깜빡이, 4 제동.
  trafficMat.onBeforeCompile = s => {
    s.uniforms.uNight = uNight;
    s.uniforms.uBusText = { value: displays.tex };
    s.uniforms.uBusRows = { value: [0, 0] };
    const V = TM.veh;
    ps(s, inc([['common', V[0]], ['color_vertex', V[1]]]), inc([['common', V[2]], ['emissivemap_fragment', V[3]]]));
    s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + V[5]).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + V[4] + '\n#ifndef TGLB\ntransformed*=1.-aHid;\n#endif').replace('void main', '#ifndef TGLB\nattribute float aHid;\n#endif\nvoid main');
  };
  // 바퀴 굴림: 차종 정점에서 바퀴(바닥 근처 어두운 정점, 축마다 z로 묶음)를 찾아 축 z(최대 5개), 중심 높이, 반지름, 앞바퀴 중심 x를
  // 재질 uniform으로 두고, 셰이더가 aSig 소수부(바퀴 위상)만큼 바퀴 정점을 돌리고 휠에 바큇살 무늬를 그린다. 새 버퍼,텍스처 없음.
  const wheelMat = (base, g, name) => {
    const P = g.attributes.position, C = g.attributes.color, dk = i => !C || Mmax(C.getX(i), C.getY(i), C.getZ(i)) < 0.15, W = [];
    // 저폴리 타이어는 아래와 위 정점 사이가 비어 있다. 접지면의 색만 골라 펜더를 지름에 넣지 않는다.
    const tire = new Set(), colorKey = i => C && (Mround(C.getX(i) * 4096) * 1024 + Mround(C.getY(i) * 4096)) * 1024 + Mround(C.getZ(i) * 4096);
    for (let i = 0; i < P.count; i++) if (P.getY(i) < .05 && dk(i)) {
      W.push([P.getZ(i), Mabs(P.getX(i))]); if (P.getY(i) < .01) tire.add(colorKey(i));
    }
    W.sort((p, q) => p[0] - q[0]);
    const A = [], R = [], uB = [0, 0, 9];
    let xO = 0, frontX = 0;
    for (let i = 0, j; i < W.length; i = j) {
      for (j = i + 1; j < W.length && W[j][0] - W[j - 1][0] < 0.3; j++);
      const z = (W[i][0] + W[j - 1][0]) / 2; let xi = 9, xo = 0, top = 0;
      for (let k = i; k < j; k++) xi = Mmin(xi, W[k][1]), xo = Mmax(xo, W[k][1]);
      for (let k = 0; k < P.count; k++) {
        if (Mabs(P.getZ(k) - z) > .1 || P.getY(k) > 1.2) continue;
        const x = Mabs(P.getX(k));
        if (x >= xi - .002 && x <= xo + .002 && tire.has(colorKey(k))) top = Mmax(top, P.getY(k));
      }
      if (A.length < 5 && top > .3) A.push(z), R.push(top / 2), uB[2] = Mmin(uB[2], xi), xO = Mmax(xO, xo), frontX = (xi + xo) / 2;
    }
    R.sort((p, q) => p - q); uB[0] = uB[1] = R.length ? R[R.length >> 1] : 0;
    // 바퀴 정점 표시: 정점 위치로 이은 덩어리(타이어, 휠, 허브 같은 부품) 중 상자 중심이 축 중심에서 반지름의 20% 안이고
    // 상자가 바퀴 지름 안인 것만 고른다(캘리퍼, 펜더, 옆 표시등은 중심이 어긋나 빠짐). 표시는 색 파랑 값을 -(b+0.001)로 바꿔 두고
    // 셰이더가 abs로 되돌린다(메모리 그대로).
    if (C && A.length) {
      // 바퀴 둘레 상자 안 정점만 본다(불러올 때 차종당 수 ms). 상자 밖 정점과 이어진 덩어리는 차체라 뺀다.
      const N = P.count, par = new Int32Array(N).fill(-1), key = new Map(), I = g.index, n = I ? I.count : N, Rr = uB[1], bad = [];
      const f = v => { while (par[v] !== v) v = par[v] = par[par[v]]; return v; }, u = (a, b) => { a = f(a); b = f(b); if (a !== b) par[a] = b; };
      for (let v = 0; v < N; v++) {
        const x = Mabs(P.getX(v)), y = P.getY(v), z = P.getZ(v);
        if (x < uB[2] - 0.1 || x > xO + 0.1 || y > Rr * 2.3 || !A.some(a => Mabs(z - a) < Rr * 1.15)) continue;
        par[v] = v;
        const k = ((Mround(P.getX(v) * 500) + 2048) * 4096 + Mround(y * 500) + 2048) * 8192 + Mround(z * 500) + 4096, q = key.get(k);
        q === undefined ? key.set(k, v) : u(v, q);
      }
      for (let t = 0; t < n; t += 3) {
        const v0 = I ? I.getX(t) : t, v1 = I ? I.getX(t + 1) : t + 1, v2 = I ? I.getX(t + 2) : t + 2, c = (par[v0] >= 0) + (par[v1] >= 0) + (par[v2] >= 0);
        if (c === 3) u(v0, v1), u(v0, v2); else if (c) bad.push(v0, v1, v2);
      }
      const bb = new Map(), no = new Set();
      for (const v of bad) if (par[v] >= 0) no.add(f(v));
      // 바큇살과 볼트는 중심에서 벗어난 별도 조각이다. 휠 바깥 면 안에 완전히 든 조각만 같이 돌린다.
      for (let v = 0; v < N; v++) if (par[v] >= 0) {
        const r = f(v), x = Mabs(P.getX(v)), y = P.getY(v), z = P.getZ(v);
        let b = bb.get(r); if (!b) bb.set(r, b = [9, -9, 99, -99]);
        b[0] = Mmin(b[0], y); b[1] = Mmax(b[1], y); b[2] = Mmin(b[2], z); b[3] = Mmax(b[3], z);
        if (Mabs(x - xO) > .04) b[4] = 1;
      }
      const ok = new Set();
      for (const [r, b] of bb) if (!no.has(r)) {
        const center = Mabs((b[0] + b[1]) / 2 - uB[0]) < Rr * .2;
        const face = !b[4] && Mmax(uB[0] - b[0], b[1] - uB[0]) < Rr * .72;
        if (A.some(z => center && Mabs((b[2] + b[3]) / 2 - z) < Rr * .2 || face && Mmax(z - b[2], b[3] - z) < Rr * .72)) ok.add(r);
      }
      for (let v = 0; v < N; v++) if (par[v] >= 0 && ok.has(f(v))) C.setZ(v, -C.getZ(v) - 0.001);
      C.needsUpdate = true;
    }
    const wb = A.length > 1 ? Mmax(...A) - Mmin(...A) : 0;
    // 앞바퀴 조향축은 타이어 안쪽 모서리가 아니라 접지면의 가운데에 있다.
    uB[2] = frontX < .1 ? 0 : frontX;
    while (A.length < 5) A.push(99);
    // [BLDG-A] lamp cut uZ (traffic-meta veh[1] Z): vehicles under 4.6 m (small car, hatchback, scooters) use half length - 0.3 m, as the
    // fixed 2 m cut left their head and tail lamps dark at night; 0 = the old 2 m (scripts/patches/small-lamps.mjs)
    let zM = 0; for (let i = 0; i < P.count; i++) zM = Mmax(zM, Mabs(P.getZ(i)));
    const m = base.clone(), uA = { value: A }, uW = { value: uB }, uZ = { value: zM < 2.3 ? zM - 0.3 : 0 }, f = base.onBeforeCompile;
    // MeshStandardMaterial.copy resets defines. Preserve the GLB paint mask on detailed vehicle trim.
    if (base.defines.TGLB) m.defines.TGLB = base.defines.TGLB;
    m.onBeforeCompile = s => { f(s); s.uniforms.uA = uA; s.uniforms.uW = uW; s.uniforms.uZ = uZ; if (g.busRows) s.uniforms.uBusRows.value = g.busRows; };
    m.uZ = uZ.value;
    m.wR = uB[1] || 0.33; m.wA = A; m.wB = wb;
    return finishCar(m, g, name);
  };
  const busG = buildSeoulBusGeometry(), lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const signalPoleMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.4, envMapIntensity: 1.15 });
  const glbLensMat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
  glbLensMat.onBeforeCompile = s => { if (TM.lensVert) ps(s, [['common', TM.lensVert[0]], ['begin_vertex', TM.lensVert[1]]], [['common', TM.lensFrag[0]], ['color_fragment', TM.lensFrag[1]]]); };

  const makeIM = (g, m, n, name, recv) => {
    const im = Object.assign(new THREE.InstancedMesh(g, m, n), { name, frustumCulled: false });
    if (recv) im.receiveShadow = true;
    root.add(im); return im;
  };
  let glbSignalReady = false, disposed = false;
  const CAR_PALETTE = TM.carPalette || [0xf4f6f8], meshList = [], agents = [];
  // 차종별 InstancedMesh 1개(종류당 +1 DC). 저사양은 승용차 대수를 절반만 움직이고 그리는 수도 줄인다.
  const setM = (im, i, x, y, z, p = 0, yaw = 0, sc = _scale, r = 0) => im.setMatrixAt(i, _m4.compose(_pos.set(x, y, z), _q.setFromEuler(_euler.set(p, yaw, r)), sc));
  // 골목 주차 차량은 같은 차종 InstancedMesh 뒤쪽 칸을 쓴다(DC 추가 없음).
  // [BLDG-A] 11 coach (V32): tour coaches parked in the coach lots of big regional sights (public/data/tour-veh, day only), generic two-tone
  // liveries. Appended after the kind order the parking and rest-veh bakes share (0..10)
  // [BLDG-A] 12 mixer, 13 crane (V44): concrete mixers and mobile crane trucks at big construction sites (public/data/site-big, scripts/bake-site-vehicles.mjs)
  // [BLDG-A] 15 schoolvan (V48): hagwon shuttle vans at regional roadside spots near hagwon streets in the evening (refreshParked)
  // [BLDG-A] 14 blueBus (V46): city buses parked in rows at regional bus depots at night (public/data/depot-veh, scripts/bake-bus-depots.mjs)
  const PK_K = ['sedan', 'sedan_l', 'suv', 'suv_mid', 'kcar_box', 'ev', 'truck', 'dump', 'excav', 'taxi', 'delivery'].concat('coach', 'mixer', 'crane', 'blueBus', 'schoolvan'), PK_N = lowSpec ? 3 : 10, PK_A = lowSpec ? 0 : 12, pkIM = [], pkT = new Map(), parked = [], PKE = { L: 1 };
  let pkX = NaN, pkZ = NaN, pkL, pkN, pkAV = 0, pkAN = 0, pkAP = 0;
  // [BLDG-A] V48 school buses and hagwon vans (refreshParked): hour band key, school-yards mesh (looked up every 2 s), hagwon hubs
  //   (public/data/hagwon-hubs.bin, scripts/bake-hagwon-hubs.mjs) in 1 km cells
  let pkKB = -1, pkYT = -1e9, pkYM = null, pkHG = null, pkHGP = null;
  // [BLDG-B] rest area traffic (public/traffic-ext/rest-stops.js, lazy): the module, its import, the lot count it last saw
  let tolls, tollLoad;
  let RST = null, rstP = null, pkRL = -1, rsPX = 0, rsPZ = 0;
  // [BLDG-A] V56 station and market lot traffic (public/traffic-ext/lot-gates.js + data/lot-gates.json, lazy), the player position it last saw
  let LG = null, lgP = null, lgPX = 0, lgPZ = 0;
  const SCHOOL_LIV = [0xf5c400, 0x2b2e33, 1];
  const hagwonNear = (x, z) => { if (!pkHG) return false; const X = Mfloor(x / 1000), Z = Mfloor(z / 1000); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const h of pkHG.get((X + a) + ',' + (Z + b)) || []) if ((h[0] - x) ** 2 + (h[1] - z) ** 2 < 22500) return true; return false; };
  let busOrd = 0;
  const icLate = [];
  for (const [k, model, fin, cnt, isBus, busCat, pal0, vmax] of TM.agentSpec || []) {
    // [BLDG-A] regional freight kinds: zone and size from TM.freightSpec (scripts/patches/freight-agents.mjs)
    const fx = TM.freightSpec?.[k];
    // [BLDG-A] car kinds 0..5 carry PK_A more parked slots, used only where regional apartment stalls are handed over (refreshParked);
    // taxis (9) too, used in regional cities, where a big station's ranks and a nearby terminal hold 15 to 25 rank taxis (V30)
    const pk = PK_K.indexOf(k), tot = cnt + (pk < 0 ? 0 : PK_N + (pk <= 5 || pk === 9 ? PK_A : 0));
    const im = makeIM(isBus ? busG.clone() : parkedGeometry(model, fin).clone(), trafficMat, tot, 'traffic-' + k, 1);
    im.geometry.setAttribute('aSig', new InstancedBufferAttribute(im.sigA = new Float32Array(tot).fill(16 / 2048), 1));
    im.geometry.setAttribute('aHid', new InstancedBufferAttribute(im.hidA = new Float32Array(tot), 1));
    const cap = isBus || !lowSpec ? cnt : Mmax(1, Mceil(cnt * 0.5)), pal = pal0 === 'body' ? CAR_PALETTE : pal0;
    im.count = cap < cnt || pk < 0 ? cap : tot;
    if (pk >= 0) { pkIM[pk] = im; im.pk0 = cnt; for (let i = cnt; i < tot; i++) setM(im, i, 0, -9999, 0, 0, 0, _zeroScale); }
    // 그리는 것은 im.rIM(같은 정점 버퍼 공유): 매 프레임 살아 있고 시야(여유 각) 안이며 고정밀로 옮겨지지 않은 차만 앞에서부터 채운다.
    // im은 차 칸별 자료(행렬, 색, aSig)로만 쓰고 그리지 않는다(빈 칸, 뒤쪽 차의 삼각형을 그리지 않음, DC 같음).
    const rg = new THREE.BufferGeometry(), rs = new Float32Array(tot);
    for (const n in im.geometry.attributes) if (n !== 'aSig' && n !== 'aHid') rg.setAttribute(n, im.geometry.attributes[n]);
    rg.setIndex(im.geometry.index); rg.setAttribute('aSig', new InstancedBufferAttribute(rs, 1));
    if (isBus) rg.busRows = [busOrd, cnt];
    im.rIM = makeIM(rg, wheelMat(trafficMat, rg, im.name), tot, im.name + '-lo', 1); im.wR = im.rIM.material.wR; im.wB = im.rIM.material.wB; im.rIM.sigA = rs; im.rIM.count = 0; im.visible = false;
    meshList.push(im);
    // 색 없는 차종도 흰색 instanceColor를 둔다: 같은 재질을 쓰는 메시끼리 셰이더 조건이 달라 매 그리기마다 프로그램을 다시 고르던 것(프레임당 할당)을 막음. 흰색이라 화면은 같다.
    for (let i = 0; i < tot; i++) im.setColorAt(i, _col.setHex(isBus ? ((i + (busCat === 'green' ? 1 : 0)) % 2 ? 0xd42930 : 0x165cc7) : pal ? pal[(i * 3 + k.length) % pal.length] : 0xffffff));
    // [BLDG-A] 고속,시외 코치: 일반 투톤(위 흰색, 아래 짙은 색, 추정), traffic-meta busLivery.coach
    if (k === 'coach' && TM.busLivery?.coach) for (let i = 0; i < tot; i++) packLiv(im, i, [...TM.busLivery.coach[i % TM.busLivery.coach.length], 5]);
    // [BLDG-A] V42 kind liveries [body, stripe, pattern] per slot (traffic-meta kindLivery: parking enforcement cars, white with a blue side stripe)
    const kL = TM.kindLivery?.[k]; if (kL) for (let i = 0; i < tot; i++) packLiv(im, i, kL[i % kL.length]);
    // [BLDG-A] parked slot colours kept to restore a slot after a share car (V34, livery packed per slot in refreshParked)
    if (pk >= 0) im.pkC = im.instanceColor.array.slice();
    im.instanceColor.needsUpdate = true; im.rIM.setColorAt(0, _col.setHex(0xffffff));
    const routePool = busCat ? SEOUL_BUS_LINES[busCat] : null, fs = FleetSpecs[model], hw = k === 'coach', len = fx?.len || (hw ? 12 : isBus ? 11 : fs?.length || 4.7), wid = fx?.wid || (isBus || hw ? 2.5 : fs?.width || 1.85);
    for (let i = 0; i < cnt; i++) {
      const r = routePool?.[i % routePool.length], motion = new Float64Array(14);
      // [BLDG-A] bi: order among the city bus agents (V36 night service keeps the first RX.NIGHT_BUS_N)
      if (isBus) busOrd++;
      motion[8] = 1; motion[11] = motion[12] = motion[13] = NaN;
      const ag = {
        kind: k, model, slot: i, im, isBus, bi: isBus ? busOrd - 1 : -1, lineNo: r?.no || '', lineName: r?.name || '', headwayMin: r?.headwayMin || 0, l0: r || null, edge: null,
        maxSpeed: (vmax || 13) + (isBus ? 0 : ((i * 7) % 5) * 0.6), active: false, off: i >= cap, c0: i >= cap, police: k === 'police', hw, fz: fx?.z || 0, emg: k === 'ambulance' || k === 'firetruck', len, wid,
        lane: 0, otT: 0, otL: 0, otE: null, lo: NaN, sa: 0, bp: 0, br: 0, _br: 0, pv: NaN, py: NaN, blockT: 0, blockRecycle: 0, honkCd: 0, pursuit: false, swT: 0, stuckT: 0, sig: 0, sigT: 0, rtW: 0, turn: 0, pt: 0, cv: null, brk: false,
        jrT: 0, jrF: 0, // [BLDG-B] rush hour recycle time and queue start flag (declared here so the agents keep one shape)
        // [BLDG-B] intercity express coach (traffic-ext/intercity.js): coach slots 4 and up run only the estimated routes between the metro
        //   cities on the expressways; icK route direction, icX / icZ its destination city (steering at junctions)
        ic: hw && i >= 4, icK: -1, icX: 0, icZ: 0,
      };
      Object.defineProperty(ag, 'motion', { value: motion });
      Object.defineProperties(ag, motionFields);
      // [BLDG-B] the intercity coaches go after all other agents, so no other agent's index (spawn salts, hashes) moves
      (ag.ic ? icLate : agents).push(ag);
    }
  }
  agents.push(...icLate);
  // [BLDG-B] city bus agents (bi 0 .. busN - 1): the regional day service by hour keeps the first RX.busesOut(busN, hour)
  const cityBuses = agents.filter(a => a.isBus && !a.c0), busN = cityBuses.length;

  // 신호등 기둥(약 1,300 삼각형)도 차처럼 poleMesh는 자료(충돌용 행렬), 그리는 것은 시야 안 기둥만 채우는 poleR('-lo', 같은 정점 버퍼).
  const MAX_HEADS = 120, poleMesh = makeIM(buildTrafficPoleGeometry(), signalPoleMat, MAX_HEADS, 'traffic-light-poles'), lampMesh = makeIM(new THREE.BoxGeometry(0.28, 0.26, 0.3), lampMat, MAX_HEADS * 3, 'traffic-light-lamps');
  const poleR = makeIM(poleMesh.geometry, signalPoleMat, MAX_HEADS, 'traffic-light-poles-lo'); poleR.count = 0; poleMesh.visible = false;
  const roadSigns = TM.roadSigns || [], signTex = buildRoadSignAtlas(roadSigns);
  const signGeo = new THREE.BoxGeometry(1.96, 0.57, 0.096).translate(1.62, 5.26, 0);
  const MAX_SIGN = MAX_HEADS + 48, signCells = new Float32Array(MAX_SIGN * 2), signCellAttr = new InstancedBufferAttribute(signCells, 2);
  signGeo.setAttribute('aSignCell', signCellAttr);
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.34, metalness: 0.12 });
  signMat.onBeforeCompile = s => {
    s.uniforms.uNight = uNight;
    if (TM.signVert) ps(s, [['common', TM.signVert[0]], ['uv_vertex', TM.signVert[1]]], [['common', TM.signFrag[0]], ['map_fragment', TM.signFrag[1]], ['emissivemap_fragment', TM.signFrag[2]]]);
  };
  const signMesh = makeIM(signGeo, signMat, MAX_SIGN, 'traffic-road-signs');
  // 새로 그린 도로명 칸(512x128)만 GPU에 올린다. 예전에는 칸 하나가 바뀌어도 2048 아틀라스 전체를 다시 올려(16MB + 밉맵) 비행 중 끊겼다.
  // 아직 GPU 텍스처가 없으면 첫 업로드가 캔버스 전체를 올리므로 건너뛴다. 결과 텍스처는 전체 업로드와 픽셀 단위로 같다.
  const sQ = signTex.userData.q, sCv = sQ && Object.assign(document.createElement('canvas'), { width: 512, height: 128 });
  signMesh.onBeforeRender = r => {
    if (!sQ?.size) return;
    let w = r.properties.get(signTex).__webglTexture;
    const first = !w;
    if (first) { r.initTexture(signTex); w = r.properties.get(signTex).__webglTexture; if (!w) return; }
    const gl = r.getContext(), cx = sCv.getContext('2d');
    r.state.bindTexture(3553, w); r.state.pixelStorei(37440, true); r.state.pixelStorei(37441, false);
    // 한 프레임에 칸 3개까지만(새 이름이 몰려도 글자 그리기, 업로드, 밉맵을 여러 프레임에 나눈다). 처음 한 번은 64칸 모두
    let n = 0;
    for (const [c, v] of sQ) {
      if (!first && n++ >= 3) break;
      sQ.delete(c);
      const x = (c & 3) * 512, y = (c >> 2) * 128;
      cx.setTransform(1, 0, 0, 1, -x, -y);
      if (v) drawRoadSignCell(cx, c, v[0], v[1], v[2]); else { cx.fillStyle = '#004C97'; cx.fillRect(x, y, 512, 128); }
      gl.texSubImage2D(3553, 0, x, 1920 - y, 6408, 5121, sCv);
    }
    gl.generateMipmap(3553);
  };
  // 교차로명판(서울시 교차로 관리번호별 이름, public/data/intersections.json): 교차로마다 첫 신호등 도로명판 아래에 같은 메시 인스턴스로(DC 0 추가)
  let ixGrid = null, plateN = 0;
  const readyIntersections = fetch(assetUrl('data/intersections.json')).then(r => (r.ok ? r.json() : null)).then(j => {
    if (!j?.rows?.length && !j?.k) return false;
    ixGrid = new Map();
    // 배포본은 2km 타일(data/ix/i_*.json, scripts/pack-chunks-v2.mjs)로 나뉘어 근처만 받는다
    if (j.k) { ixIdx = { T: j.tile, has: new Set(j.k), got: new Set() }; if (Number.isFinite(lastLightPx)) ensureIx(lastLightPx, lastLightPz); } else ixAdd(j.rows);
    return true;
  }).catch(() => false);
  let ixIdx = null;
  function ixAdd(rows) {
    for (const r of rows) { const k = Mfloor(r[2] / 100) * 65536 + Mfloor(r[3] / 100); let a = ixGrid.get(k); if (!a) ixGrid.set(k, a = []); a.push(r); }
    if (Number.isFinite(lastLightPx)) { lastLightCommit = -2; refreshNearbyLights(lastLightPx, lastLightPz); }
  }
  function ensureIx(px, pz) {
    if (!ixIdx) return;
    const T = ixIdx.T;
    for (let tx = Mfloor((px - 700) / T); tx <= Mfloor((px + 700) / T); tx++) for (let tz = Mfloor((pz - 700) / T); tz <= Mfloor((pz + 700) / T); tz++) {
      const k = `${tx}_${tz}`;
      if (ixIdx.got.has(k) || !ixIdx.has.has(k)) continue;
      ixIdx.got.add(k);
      fetch(assetUrl('data/ix/i_' + k + '.json')).then(r => r.json()).then(ixAdd, () => ixIdx.got.delete(k));
    }
  }
  const ixAt = (x, z, maxD = 50) => {
    let best = null, bd = maxD;
    for (let gx = Mfloor((x - maxD) / 100); gx <= Mfloor((x + maxD) / 100); gx++) for (let gz = Mfloor((z - maxD) / 100); gz <= Mfloor((z + maxD) / 100); gz++) for (const r of ixGrid.get(gx * 65536 + gz) || []) { const d = Math.hypot(r[2] - x, r[3] - z); if (d < bd) { bd = d; best = r; } }
    return best;
  };
  const _plM = new THREE.Matrix4(), _plT = new THREE.Matrix4().makeTranslation(1.62, 4.66, 0).multiply(new THREE.Matrix4().makeScale(.8, .72, 1)).multiply(new THREE.Matrix4().makeTranslation(-1.62, -5.26, 0));
  // 실제 도로명판: road-names.bin 을 받으면 칸을 동적으로 배정(같은 도로명,번호는 칸 공유), 없으면 기존 64개 간선도로 표로 대체
  // 2km 타일(public/data/road-names/rn_{tx}_{tz}.bin)을 신호등 반경(650m) 안만 받아 씁니다
  let roadNames = null, rnIdx = null;
  const rnTiles = new Map(), rnCells = new Map(), rnHead = new Array(MAX_SIGN).fill(null);
  const rnAt = (x, z) => rnIdx ? rnTiles.get(`${Mfloor(x / rnIdx.tile)}_${Mfloor(z / rnIdx.tile)}`) || null : null;
  const readyRoadNames = fetch(assetUrl('data/road-names/index.json')).then(r => (r.ok ? r.json() : null)).then(j => {
    if (!j?.tiles) return false;
    rnIdx = { tile: j.tile, has: new Set(j.tiles) };
    roadNames = { numbers: true };
    if (Number.isFinite(lastLightPx)) ensureRoadTiles(lastLightPx, lastLightPz);
    return true;
  }).catch(() => false);
  function ensureRoadTiles(px, pz) {
    if (!rnIdx) return;
    const T = rnIdx.tile;
    for (let tx = Mfloor((px - 700) / T); tx <= Mfloor((px + 700) / T); tx++) for (let tz = Mfloor((pz - 700) / T); tz <= Mfloor((pz + 700) / T); tz++) {
      const k = `${tx}_${tz}`;
      if (rnTiles.has(k) || !rnIdx.has.has(k)) continue;
      rnTiles.set(k, null);
      fetch(assetUrl(`data/road-names/rn_${k}.bin`)).then(r => (r.ok ? r.arrayBuffer() : null)).then(ab => {
        const R = ab ? parseRoadNames(ab) : null;
        if (!R) return;
        rnTiles.set(k, R);
        if (rnTiles.size > 12) for (const key of rnTiles.keys()) { if (rnTiles.size <= 12) break; if (key !== k) rnTiles.delete(key); }
        if (Number.isFinite(lastLightPx)) { lastLightCommit = -2; refreshNearbyLights(lastLightPx, lastLightPz); updateLightColors(); }
      }).catch(() => rnTiles.delete(k));
    }
  }
  // rnReg: a regional plate took an OSM road name (its cell is drawn by assignRoadCells as the Seoul names are)
  let rnMore = false, rnReg = false;
  const assignRoadCells = () => {
    const sQ = signTex.userData.q;
    if (!sQ) return;
    const want = new Map();
    for (let h = 0; h < activeHeadCount + plateN; h++) { const r = rnHead[h]; if (r) { const k = r.key; if (!want.has(k)) want.set(k, r); } }
    for (const k of [...rnCells.keys()]) if (!want.has(k)) rnCells.delete(k);
    const used = new Set(rnCells.values());
    // 새 이름 글자 그리기(캔버스 fillText)는 한 번에 6칸까지. 남은 이름판은 잠깐 숨겼다가 다음 갱신(곧바로)에 그린다
    let free = 0, drawn = 0; rnMore = false;
    for (const [k, r] of want) {
      if (rnCells.has(k)) continue;
      if (drawn++ >= 6) { rnMore = true; break; }
      while (free < 64 && used.has(free)) free++;
      if (free >= 64) break;
      rnCells.set(k, free); used.add(free);
      sQ.delete(free); sQ.set(free, [r.ko, r.en, r.nums]);
    }
    for (let h = 0; h < activeHeadCount + plateN; h++) {
      const c = rnHead[h] ? rnCells.get(rnHead[h].key) : undefined;
      if (c !== undefined) { signCells[h * 2] = c & 3; signCells[h * 2 + 1] = c >> 2; }
      else if (h >= activeHeadCount || rnMore) signMesh.setMatrixAt(h, _plM.makeScale(0, 0, 0)); // 칸이 모자라거나 아직 안 그렸으면 숨김(엉뚱한 이름 방지)
    }
  };
  poleMesh.count = lampMesh.count = signMesh.count = 0;
  for (let i = 0; i < MAX_HEADS * 3; i++) lampMesh.setColorAt(i, _bulbs[0]);
  lampMesh.instanceColor.needsUpdate = true;

  const _candEdges = [], _sampleOut = new Float64Array(6), terrainPair = new Float64Array(4);
  const headL = new Array(MAX_HEADS), headA = new Uint8Array(MAX_HEADS), headHide = new Uint8Array(MAX_HEADS), headSign = new Uint8Array(MAX_HEADS), headPose = new Float32Array(MAX_HEADS * 4);
  const _sigOut = { veh: 1, ped: 0 }, _probe = { x: 0, z: 0 }, _nearLights = [];
  let simTime = 0, ridingAgent = null, lightRefreshT = 0, lastLightPx = NaN, lastLightPz = NaN, lastLightCommit = -1, lastLightNight = -1, activeHeadCount = 0, realSignalsLoaded = 0;

  const readySignalGlb = loadGlbGeometries(assetUrl('models/seoul-signal.glb')).then(glb => {
    if (disposed || !glb?.Structure || !glb?.Lenses) return glb && Object.values(glb).forEach(g => g.dispose()), false;
    poleMesh.geometry.dispose(); lampMesh.geometry.dispose();
    stripSignBlade(glb.Structure);
    poleR.geometry = poleMesh.geometry = glb.Structure; lampMesh.geometry = glb.Lenses;
    lampMesh.material = glbLensMat; glbSignalReady = true;
    if (Number.isFinite(lastLightPx)) { refreshNearbyLights(lastLightPx, lastLightPz); updateLightColors(); }
    return true;
  }).catch(() => false);
  // 고정밀 차종의 바퀴 찾기는 불러온 직후 한꺼번에 하지 않고 프레임마다 한 차종씩(끊김 방지)
  let glbVehMat, farLod = false; const wheelQ = [];
  // 거리 LOD (2026-12-11): 차 1대 GLB가 8천~1만6천 삼각형이라 전부 고정밀로 그리면 지상 장면 삼각형의 절반(약 170만)이었다.
  // PC는 차종별로 12칸, 저사양은 청색/녹색 노선이 고정밀 버스 한 메시(2칸, 최대 1 draw call)를 공유한다.
  // 원거리 목록에서는 고정밀로 그린 칸을 뺀다. 60 m 넘게 날면 고정밀은 0대.
  const HI_R2 = 140 * 140, HI_N = lowSpec ? 2 : 12;
  let busBatch;
  const setFarLod = (f, x, z) => { if (f !== farLod) { farLod = f; syncHi(x, z); } };
  for (const f of lowSpec ? ['bus'] : ['bus', 'traffic', 'traffic-2']) loadGlbGeometries(assetUrl(`models/seoul-${f}.glb`)).then(g => {
    if (disposed) return;
    if (!glbVehMat) glbVehMat = trafficMat.clone(), glbVehMat.defines.TGLB = 1, glbVehMat.onBeforeCompile = trafficMat.onBeforeCompile;
    for (const im of meshList) {
      const n = g[im.name.slice(8).replace(/.+Bus/, 'bus')]; if (!n || im.hiIM) continue;
      if (lowSpec && !im.rIM.geometry.busRows) continue;
      im.lo = [im.geometry, im.material];
      if (busBatch) { im.hi = busBatch.hi; im.hiIM = busBatch.hiIM; continue; }
      const q = lowSpec ? n : n.clone(), sa = new Float32Array(HI_N), h = makeIM(q, glbVehMat, HI_N, im.name + '-hi', 1);
      q.busRows = lowSpec ? [0, busN] : im.rIM.geometry.busRows;
      if (lowSpec) busBatch = im;
      wheelQ.push(im);
      q.setAttribute('aSig', new InstancedBufferAttribute(sa, 1)); h.count = 0; h.sigA = sa;
      h.setColorAt(0, _col.setHex(0xffffff));
      im.hi = [q, h.material]; im.hiIM = h;
    }
  }).catch(() => {});
  // aSig에는 칸 번호 x 32를 더해 넘긴다(앞 5비트 = 깜빡이,브레이크,경광등). 셰이더 vP.w = floor(aSig / 32)로 차마다 무늬가 칸을 따라간다.
  // 시야 검사: 카메라 절두체를 구(반경 12 m + 거리의 25 %, 약 14도 여유)로 본다. 카메라가 빨리 돌아도 가장자리 차가 늦게 나타나지 않게.
  const _fr = new THREE.Frustum(), _fm = new THREE.Matrix4(), _sp = new THREE.Sphere();
  let syX = NaN, syZ = NaN, viewTime = -1;
  // 시점과 플레이어의 위치는 다르다. 재배치 후보만 마지막 카메라로 검사한다.
  // 멀리 날아가도 풀을 소진하지 않도록 900m 밖은 회수한다.
  const inShot = a => {
    const m = a.motion;
    return simTime - viewTime < .5 && _fr.intersectsSphere(_sp.set(_pos.set(m[4], m[5] + 1, m[6]), a.len * .5 + 2));
  };
  const canRetire = (a, x, z) => unseen(a.motion[4], a.motion[6], x, z) && !inShot(a);
  function syncHi(cx, cz, cam = globalThis.__game?.camera) {
    syX = cx; syZ = cz;
    if (cam) viewTime = simTime, _fr.setFromProjectionMatrix(_fm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const vx = cam ? cam.matrixWorld.elements[12] : cx, vz = cam ? cam.matrixWorld.elements[14] : cz;
    // 저사양은 주차 슬롯과 카메라 뒤 차량을 제외한 실제 운행 버스 중 가까운 두 대만 고른다.
    // 노선별로 나누지 않아 한 종류의 버스만 보일 때도 두 칸을 쓸 수 있다.
    let first, second;
    if (busBatch) {
      busBatch.hiIM.count = 0;
      let d1 = 55 * 55, d2 = d1;
      if (!farLod && busBatch.hiIM.material !== glbVehMat) for (const a of cityBuses) {
        const m = a.im.instanceMatrix.array, o = a.slot * 16;
        if (!a.active || a.slot >= a.im.count || m[o] ** 2 + m[o + 2] ** 2 < 1e-6) continue;
        const x = m[o + 12], y = m[o + 13] + 1.5, z = m[o + 14];
        const d = (x - vx) ** 2 + (z - vz) ** 2 + (cam ? (y - cam.matrixWorld.elements[13]) ** 2 : 0);
        if (d >= d2 || cam && !_fr.intersectsSphere(_sp.set(_pos.set(x, y, z), 6))) continue;
        if (d < d1) { second = first; d2 = d1; first = a; d1 = d; }
        else { second = a; d2 = d; }
      }
    }
    for (const im of meshList) {
      const h = im.hiIM, r = im.rIM, M = im.instanceMatrix.array, C = im.instanceColor?.array, HC = h?.instanceColor?.array, RM = r.instanceMatrix.array, RC = r.instanceColor?.array;
      if (C && !RC) r.setColorAt(0, _col.setHex(0xffffff));
      let j = lowSpec && h ? h.count : 0, n = 0;
      for (let i = 0; i < im.count; i++) {
        const o = i * 16, dx = M[o + 12] - cx, dz = M[o + 14] - cz, live = M[o] * M[o] + M[o + 2] * M[o + 2] > 1e-6;
        // 카메라 뒤 차량이 앞쪽 차량의 고정밀 슬롯까지 차지하지 않게 두 단계에 같은 시야 검사를 쓴다.
        if (!live || cam && !_fr.intersectsSphere(_sp.set(_pos.set(M[o + 12], M[o + 13], M[o + 14]), 12 + 0.25 * Mhypot(M[o + 12] - vx, M[o + 14] - vz)))) continue;
        // 상세 모델이 비동기 셰이더 준비로 숨겨진 동안은 기존 모델을 계속 그린다.
        const near = h?.visible && !farLod && j < HI_N && (lowSpec
          ? first?.im === im && first.slot === i || second?.im === im && second.slot === i
          : dx * dx + dz * dz < HI_R2);
        if (near) {
          const HM = h.instanceMatrix.array;
          for (let k = 0; k < 16; k++) HM[j * 16 + k] = M[o + k];
          if (C && HC) HC[j * 3] = C[i * 3], HC[j * 3 + 1] = C[i * 3 + 1], HC[j * 3 + 2] = C[i * 3 + 2];
          h.sigA[j++] = im.sigA[i] + 32 * (i + (lowSpec ? r.geometry.busRows[0] : 0));
        } else {
          for (let k = 0; k < 16; k++) RM[n * 16 + k] = M[o + k];
          if (C) { const RC2 = r.instanceColor.array; RC2[n * 3] = C[i * 3]; RC2[n * 3 + 1] = C[i * 3 + 1]; RC2[n * 3 + 2] = C[i * 3 + 2]; }
          r.sigA[n++] = im.sigA[i] + 32 * i;
        }
      }
      r.count = n; r.instanceMatrix.needsUpdate = true; r.geometry.attributes.aSig.needsUpdate = true; if (C) r.instanceColor.needsUpdate = true;
      if (h && (j || h.count)) { h.count = j; h.instanceMatrix.needsUpdate = true; h.geometry.attributes.aSig.needsUpdate = true; if (HC) h.instanceColor.needsUpdate = true; }
    }
    const PM = poleMesh.instanceMatrix.array, QM = poleR.instanceMatrix.array;
    let n = 0;
    for (let i = 0; i < poleMesh.count; i++) {
      const o = i * 16;
      if (cam && !_fr.intersectsSphere(_sp.set(_pos.set(PM[o + 12], PM[o + 13] + 3, PM[o + 14]), 9 + 0.15 * Mhypot(PM[o + 12] - vx, PM[o + 14] - vz)))) continue;
      for (let k = 0; k < 16; k++) QM[n * 16 + k] = PM[o + k];
      n++;
    }
    poleR.count = n; poleR.instanceMatrix.needsUpdate = true;
  }

  function fuseRealSignals(parsed) {
    if (disposed || !parsed?.count) return 0;
    const CELL = 50, grid = new Map();
    const put = (x, z, lid) => { const k = cellKey(Mfloor(x / CELL), Mfloor(z / CELL)); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(lid); };
    for (let i = 0; i < lights.length; i++) put(lights[i][0], lights[i][1], i);
    const { count, xs, zs, flags, yaws } = parsed;
    let added = 0;
    for (let i = 0; i < count; i++) {
      const rx = xs[i], rz = zs[i], fl = flags[i], yaw = yaws[i], spanM = 6 + (fl >> 4) * 2;
      let match = -1, bestD2 = 1024;
      eachNear(grid, Mfloor(rx / CELL), Mfloor(rz / CELL), lid => {
        const L = lights[lid], d2 = (L[0] - rx) ** 2 + (L[1] - rz) ** 2;
        if (d2 < bestD2) { bestD2 = d2; match = lid; }
      });
      if (match >= 0) {
        const L = lights[match];
        L[6] = (L[6] & ~(SIGNAL_FLAG.LEFT_ARROW | SIGNAL_FLAG.DIAGONAL)) | (fl & (SIGNAL_FLAG.LEFT_ARROW | SIGNAL_FLAG.DIAGONAL | SIGNAL_FLAG.MAJOR_4WAY | SIGNAL_FLAG.PED_LIGHT));
        L[4] = corridorOffset(L[0], L[1], L[6]);
        L[7] = Mmax(L[7] || 10, spanM);
        L[8] = -2; L.real = 1;
      } else {
        const lid = lights.length;
        const f = fl & 15;
        lights.push(Object.assign([rx, rz, Msin(yaw), Mcos(yaw), corridorOffset(rx, rz, f), null, f, spanM, -2], { real: 1 }));
        put(rx, rz, lid);
        added++;
      }
    }
    // 실데이터와 짝이 없는 추정 신호(큰 교차로의 군더더기)는 80m 안 실제 신호로 합친다.
    for (const L of lights) if (!L.real) eachNear(grid, Mfloor(L[0] / CELL), Mfloor(L[1] / CELL), lid => { const R = lights[lid]; if (R.real && !(L.dup >= 0) && (R[0] - L[0]) ** 2 + (R[1] - L[1]) ** 2 < 6400) L.dup = lid; }, 2);
    // Bind unlinked road edges ending near newly fused real intersections so AI obeys them
    if (added && edges.length) {
      const bound = new Set();
      for (const e of edges) {
        if (e.el >= 0 && !(lights[e.el].dup >= 0)) { bound.add(e.el); continue; }
        const v = nodes[e.v];
        if (!v) continue;
        let match = e.el >= 0 ? lights[e.el].dup : -1, bestD2 = 784;
        eachNear(grid, Mfloor(v[0] / CELL), Mfloor(v[1] / CELL), lid => {
          const L = lights[lid], d2 = (L[0] - v[0]) ** 2 + (L[1] - v[1]) ** 2;
          if (d2 < bestD2) { bestD2 = d2; match = L.dup >= 0 ? L.dup : lid; }
        });
        if (match >= 0) { const L = lights[match]; e.el = match; e.ea = Mabs(e.dx1 * L[2] + e.dz1 * L[3]) >= 0.65 ? 0 : 1; bound.add(match); }
      }
      // 교차로가 아닌 길 중간 횡단보도 신호: 지나가는 엣지에 정지 지점(e.ms)을 단다.
      for (let lid = 0; lid < lights.length; lid++) {
        const L = lights[lid];
        if (!L.real || bound.has(lid)) continue;
        eachNear(edgeBuckets, Mfloor(L[0] / 250), Mfloor(L[1] / 250), eid => {
          const e = edges[eid], P = e.pts;
          if (e.ys) return;
          for (let j = 0; j + 3 < P.length; j += 2) {
            const p = segProj(L[0], L[1], P[j], P[j + 1], P[j + 2], P[j + 3]), s = e.cumLen[j >> 1] + p[0] * Msqrt(p[4]);
            if (p[3] < (e.w * 0.5 + 9) ** 2 && s > 12 && s < e.L - 4) { (e.ms ||= []).push([s, lid, Mabs((P[j + 2] - P[j]) * L[2] + (P[j + 3] - P[j + 1]) * L[3]) >= 0.65 * Msqrt(p[4]) ? 0 : 1]); break; }
          }
        });
      }
    }
    realSignalsLoaded = count;
    if (Number.isFinite(lastLightPx)) { refreshNearbyLights(lastLightPx, lastLightPz); updateLightColors(); }
    return count;
  }

  // [BLDG-B] regional graph helpers live outside the bundle (public/traffic-ext/regional.js, totalJS budget); loaded with the signals
  let RX = null, FX = null, fxP = null, EM = null, emP = null, wetK = 1, jamL = 0, jamK = 0, jamP = false, _jamSp = 0, _jamF = 0;
  let beams, beamsP;
  const rxUrl = typeof document < 'u' ? new URL('traffic-ext/regional.js', document.baseURI).href : new URL(['..', '..', 'public', 'traffic-ext', 'regional.js'].join('/'), import.meta.url).href;
  // [BLDG-B] 어린이보호구역 30 km/h (도로교통법 제12조): 서울은 붉은 노면과 같은 근사 사각형(public/data/school-zones.json, 학교 면 + 18 m),
  // 반폭 8 m 미만 차도이고 간선 표본의 30% 넘게 들면 구역. 지방은 school-runs.js가 학교 앞 길(정문까지 260 m)에 e.szR을 단다. 모두 추정 경계
  const SZ_V = 30 / 3.6, szG = new Map(), _szp = [0, 0, 0, 0];
  let szV = 0, szN = 0;
  fetch(assetUrl('data/school-zones.json')).then(r => (r.ok ? r.json() : null)).then(a => {
    for (const z of a || []) { const r = Mhypot(z[4], z[5]); for (let gx = Mfloor((z[0] - r) / 250); gx <= Mfloor((z[0] + r) / 250); gx++) for (let gz = Mfloor((z[1] - r) / 250); gz <= Mfloor((z[1] + r) / 250); gz++) { const k = gx + ',' + gz; (szG.get(k) || szG.set(k, []).get(k)).push(z); } }
    szV++;
  }, () => {});
  const inZoneRect = (x, z) => { for (const q of szG.get(Mfloor(x / 250) + ',' + Mfloor(z / 250)) || []) { const dx = x - q[0], dz = z - q[1]; if (Mabs(dx * q[2] + dz * q[3]) <= q[4] && Mabs(dz * q[2] - dx * q[3]) <= q[5]) return true; } return false; };
  function schoolZone(e) {
    if (e.szR) return true;
    if (!szV || e.kr || e.ys) return false;
    if (e.szV === szV) return e.sz;
    let n = 0, k = 0;
    if (!(e.w >= 16)) for (let sv = 0; sv <= e.L; sv += 10) { _szp[0] = sv; sampleEdgeAt(e, _szp, _szp); n++; if (inZoneRect(_szp[0], _szp[1])) k++; }
    e.szV = szV; e.sz = n > 0 && k / n > 0.3; if (e.sz) szN++; return e.sz;
  }
  const readySignals = Promise.all([fetch(assetUrl('data/seoul-signals.bin'))
    .then(r => (r.ok ? r.arrayBuffer() : null))
    .then(ab => (ab ? fuseRealSignals(parseSeoulSignals(ab)) : 0))
    .catch(() => 0), import(/* @vite-ignore */ rxUrl).then(m => { RX = m; }, () => {})]).then(([v]) => v);
  // 서울 밖(전국 청크): 근경 청크 도로(주소 도로 + OSM 골목)로 같은 규칙의 그래프를 만들어 서울 그래프 뒤에 붙인다. 신호는 간선(c 1, 2)
  // 교차로에 추정(서울 같은 실제 신호 자료 없음), 일방은 OSM 표시(roadSegs o)와 나란한 짝 선 추정. 버스는 서울 노선뿐이라 붙이지 않는다.
  // 900 m 움직이거나 도로가 15 % 넘게 늘면 다시 만들고, 옛 간선은 dead로 남겨 그 위 차는 끝에서 가까운 새 간선으로 넘어간다.
  const E0 = edges.length, N0 = nodes.length, KB = new Set();
  let L0 = -1, krX = NaN, krZ = NaN, krN = 0, krC = -1, kqX = NaN, kqZ = NaN, krF = 0, krR = [], krV = -1, krLiv = '', krW = new Set();
  // [BLDG-B] regional estimated bus routes (planRegionalBuses) from the stops korea-stops.js puts in scene.userData.xs, re-planned when the
  // regional graph is rebuilt or the stop set changes (xsV). Generic livery by city (two body colours picked by the sigungu name, no operator
  // or logo); Seoul colours come back with the Seoul graph.
  // [BLDG-A] colour-band liveries (traffic-meta busLivery, scripts/patches/bus-livery.mjs): one per metro city by sido, provinces hash the
  // sigungu over the generic set; a third of the fleet runs the reversed variant (band colour body, body colour band). Estimated, no marks.
  const LIV = TM.busLivery || { metro: {}, generic: [[0xf2f2ee, 0x2f6fd0, 2]] };
  // [BLDG-A] V46 the regional city's livery, also painted on the depot buses parked at night (refreshParked kind 14); null in Seoul
  let krBL = null;
  const busCol = new Map();
  // [BLDG-A] regional taxi body colours by city (traffic-meta taxiPal, scripts/patches/taxi-colours.mjs): plain instance colours on the taxi
  // kind (moving and parked slots), the same tint path as the Seoul palette, no shader change. Generic common colours, estimated, no marks.
  // Seoul (no regional graph) gets its own palette back.
  const txOrig = [];
  let krTx = '';
  const taxiColours = sido => {
    const im = meshList.find(m => m.name === 'traffic-taxi'), P = sido ? TM.taxiPal?.[sido] || TM.taxiPal?.generic : null, k = P ? sido : '';
    if (!im || k === krTx) return;
    krTx = k;
    const n = im.instanceColor.count;
    if (!txOrig.length) for (let i = 0; i < n; i++) txOrig.push(im.getColorAt(i, _col).getHex());
    for (let i = 0; i < n; i++) im.setColorAt(i, _col.setHex(P ? P[(i * 7 + 3) % P.length] : txOrig[i]));
    im.instanceColor.needsUpdate = true;
  };
  // [BLDG-B] work counters for tests/perf-guard-regional.mjs: regional graph rebuilds, regional bus plans, agent (re)spawns
  const perfN = { graph: 0, buses: 0, spawns: 0 };
  const regionalBuses = () => {
    perfN.buses++;
    const ud = scene?.userData, xs = krN ? ud?.xs : null, t0 = performance.now();
    krV = ud?.xsV | 0;
    const o = RX ? RX.planRegionalBuses(graph, E0, xs) : { routes: [], stops: 0, edges: 0 };
    krR = o.routes; krB = { ...o, ms: performance.now() - t0 };
    // [BLDG-A] V36 night lines among the planned routes (traffic-ext/regional.js nightRoutes)
    krNR = RX?.nightRoutes ? RX.nightRoutes(krR) : null; nbWas = null;
    // [BLDG-C] a re-plan makes new route objects in a new order, and buses kept their old index (ag.krt): they read another route's order
    // (the bus ride card lost its next stops for ~15 s) and the relabel below renamed the bus the player rode. Re-pick each regional bus's
    // route on its edge, the route with its shown name first (gpu-a shots-1213-l)
    // The bus the player rides keeps the route object it boarded (ag.kro) until a route with its label covers its edge again, so it
    // does not wander off route for a while (the card had no next stops for ~15 s)
    for (const a of agents) if (a.isBus && a.active && a.edge?.kr && !a.edge.dead) rebindBus(a);
    // [BLDG-B] the regional intercity terminals (traffic-ext/terminals.js) join the stops the coach planner reads, first, so their loops win
    const oc = RX?.planRegionalCoaches?.(graph, E0, TB && krN ? [...TB.stops(manifest.origin), ...(xs || [])] : xs, krX, krZ); krCS = oc?.spawn || []; krCo = oc;
    TB?.plan(edges, E0);
    IC?.plan(edges, E0);
    let key = '';
    // [BLDG-A] region of the regional graph centre (z is the latitude axis; it used krX before, so cities resolved to the wrong region)
    const O = manifest.origin, R = krN ? streamer?.korea?.detectRegion?.(O.lat - krZ / O.kz, O.lon + krX / O.kx) : null, sido = krR.length ? R?.sido || '' : '';
    if (krR.length) key = R ? R.sido + R.sigungu.split(' ')[0] : 'kr';
    taxiColours(krN ? R?.sido || 'kr' : '');
    if (key === krLiv) return;
    krLiv = key;
    let h = 0; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const L = LIV.metro[sido] || LIV.generic[h % LIV.generic.length];
    krBL = key ? L : null; pkX = NaN;
    for (const a of agents) if (a.isBus) {
      if (!busCol.has(a)) busCol.set(a, a.im.getColorAt(a.slot, _col).getHex());
      if (key) packLiv(a.im, a.slot, a.slot % 3 ? L : [L[1], L[0], L[2]]); else a.im.setColorAt(a.slot, _col.setHex(busCol.get(a)));
      a.im.instanceColor.needsUpdate = true;
    }
  };
  let krB = null, krCS = [], krJC = [], krJB = [], krCo = null, krNR = null, nbOn = false, nbWas = null, bhWas = -1;
  readySignals.then(() => { L0 = lights.length; lastLightCommit = -2; });
  const refreshRegional = (px, pz) => {
    const cc = streamer?.committedCount;
    if (L0 < 0 || !RX || !streamer?.roadWaysAround || cc === krC && Mhypot(px - kqX, pz - kqZ) < 100) return;
    krC = cc; kqX = px; kqZ = pz;
    let seoul = 0;
    eachNear(edgeBuckets, Mfloor(px / 250), Mfloor(pz / 250), id => { if (id < E0) seoul = 1; }, 6);
    const W = seoul ? [] : [...streamer.roadWaysAround(px, pz, 1200)].filter(s => s.c <= 4 && !s.ys && s.pts.length > 1), n = W.length;
    // [BLDG-B] rebuild on road turnover, not only growth: near chunks unloading and loading within 900 m can keep the count equal or smaller
    // (reviewer 1211 item 2). Ways are the streamer's per-chunk road objects, so a set of the last build's ways tells added and removed ones.
    let add = 0;
    for (const s of W) add += !krW.has(s);
    if (n ? Mhypot(px - krX, pz - krZ) < 900 && add + krW.size - (n - add) <= krN * 0.15 + 4 : edges.length === E0) return;
    const k0 = krN;
    perfN.graph++;
    krX = px; krZ = pz; krN = n; krW = new Set(W);
    for (let i = E0; i < edges.length; i++) Object.assign(edges[i], { dead: 1, u: N0, v: N0, el: -1, ms: null });
    for (const k of KB) { const a = edgeBuckets.get(k).filter(id => id < E0); a.length ? edgeBuckets.set(k, a) : edgeBuckets.delete(k); }
    KB.clear(); edges.length = E0; nodes.length = N0; lights.length = L0; krJC.length = krJB.length = 0;
    nodes.push([0, 0, 9, [], -1, N0]);
    if (!n) return regionalBuses();
    const [WR, WO] = RX.noderizeWays(W.map(s => [s.c, s.w, ...s.pts.flat()]), W.map(s => s.o ? '1' : 0)), g = buildRoadGraph(WR, null, null, WO), E1 = edges.length, N1 = nodes.length, by = g.lights.map(() => []), map = [];
    // 서울 규칙(간선이 닿는 3갈래 이상)은 실제 신호와 합쳐 군더더기를 지우지만 여기는 자료가 없어, 간선(c 1, 2)과 집산로(c 3 이하)가 엇갈리는 곳만 둔다
    for (const e of g.edges) if (e.el >= 0) by[e.el].push(e);
    g.lights.forEach((L, i) => { if (by[i].some(a => a.c <= 2 && by[i].some(b => b.c <= 3 && Mabs(a.dx1 * b.dx1 + a.dz1 * b.dz1) < 0.72))) map[i] = lights.push(Object.assign(L, { est: 1 })) - 1; });
    for (const d of g.nodes) { d[3] = d[3].map(i => i + E1); d[4] = map[d[4]] ?? -1; d[5] += N1; nodes.push(d); }
    for (const e of g.edges) {
      e.id += E1; e.u += N1; e.v += N1; e.b = false; e.kr = 1; e.el = map[e.el] ?? -1;
      // [BLDG-B] rush hour congestion zone weight of this edge (traffic-ext/regional.js jamZone)
      e.jw = RX.jamZone ? RX.jamZone(e.mx, e.mz, manifest.origin) : 0;
      e.jc = e.jw && e.el >= 0 && e.L >= 30 && RX.jamCore ? RX.jamCore(e.pts[e.pts.length - 2], e.pts[e.pts.length - 1], manifest.origin) : 0;
      if (e.jc) krJC.push(e);
      const k = cellKey(Mfloor(e.mx / 250), Mfloor(e.mz / 250)); (edgeBuckets.get(k) || edgeBuckets.set(k, []).get(k)).push(e.id); KB.add(k); edges.push(e);
    }
    // [BLDG-B] The first regional graph after arrival is built here, after the teleport spawn already ran on an empty graph, and the
    // respawn path never places a car within 220 m in front of the camera: city streets stayed empty for many seconds (Seomyeon 0 cars
    // 5 s after arrival). Place every car like a teleport does (in view allowed), and for 6 s, while near chunks keep arriving and the graph
    // grows, fill the cars that found no edge yet the same way.
    // [BLDG-B] busiest core approaches per junction (regional.js JAM_BUSY) and the edge a full approach spills back onto (e.jup)
    if (krJC.length && RX.JAM_BUSY) {
      const byJ = new Map(); for (const e of krJC) (byJ.get(e.jc) || byJ.set(e.jc, []).get(e.jc)).push(e);
      for (const A of byJ.values()) { A.sort((a, b) => a.c - b.c || b.w - a.w || b.L - a.L); for (const e of A.slice(0, RX.JAM_BUSY)) { e.jb = 1; krJB.push(e); } }
      for (const e of krJB) {
        let best = null, bd = 0.5;
        for (let i = E1; i < edges.length; i++) { const f = edges[i]; if (f.v !== e.u || f.u === e.v || f.L < 30 || f.c > 4) continue; const d = f.dx1 * e.dx0 + f.dz1 * e.dz0; if (d > bd) { bd = d; best = f; } }
        e.jup = best;
      }
    }
    regionalBuses(); pkX = NaN;
    // [BLDG-B] cars on retired edges (reviewer 1211 item 1): the old edge is dead with its signal binding cleared, and a cached next edge
    // (ag.nx) could still lead into another dead edge and run the junction. Move each such car onto the new edge under it going the same
    // way (keeps its place, takes the new signals) and drop its cached next edge, turn and hold line. A car with no match keeps rolling to
    // the end of its dead edge, where chooseNextEdge hops to the nearest new edge, and is replaced once out of view.
    for (const a of agents) {
      const e0 = a.edge, m = a.motion;
      if (!a.active || !e0?.dead) continue;
      const x = m[4], z = m[6];
      let be = null, bd = 25, bs = 0;
      eachNear(edgeBuckets, Mfloor(x / 250), Mfloor(z / 250), id => {
        const c = edges[id], P = c.pts;
        if (id < E1) return;
        for (let j = 0; j + 3 < P.length; j += 2) { const p = segProj(x, z, P[j], P[j + 1], P[j + 2], P[j + 3]), L = Msqrt(p[4]) || 1; if (p[3] < bd && (P[j + 2] - P[j]) * m[7] + (P[j + 3] - P[j + 1]) * m[8] > 0.7 * L) { bd = p[3]; be = c; bs = c.cumLen[j >> 1] + p[0] * L; } }
      });
      dropHail(a); a.nf = a.nx = a.n2 = a.n2e = a.rc = null; a.turn = 0;
      if (be && (!a.isBus || be.b)) {
        a.edge = be; m[0] = bs; a.lane = pickLane(a, be);
        if (a.isBus && be.kr) rebindBus(a);
      } else a.respawn = 1;
    }
    if (!k0 || simTime < krF) {
      if (!k0) krF = simTime + 6;
      anyView = true;
      for (let i = 0; i < agents.length; i++) { const a = agents[i]; if (a !== ridingAgent && (!k0 || !a.active || a.edge?.dead)) spawnAgent(a, px, pz, i + 1); }
      anyView = false;
    }
  };
  let realBusStops = 0;
  const readyBusStops = loadTransitPoints(assetUrl('data/seoul-transit-points.bin'))
    .then(p => (disposed ? 0 : (realBusStops = fuseRealBusStops(graph, p))))
    .catch(() => 0);

  // 오픈월드식 스폰 고리: 승용차는 플레이어 60~420m(버스 700m) 안의 도로에만 둔다. 카메라 앞 220m 안에는 새로 나타나지 않게 한다.
  // [BLDG-B] BUS_RK: regional city buses start within 450 m (not 700 m; they still go back to the pool beyond 700 m). The 12 buses spread
  // over 12 estimated routes and a 700 m ring passed a given downtown shelter once in 6 min or less (Daejeon Dunsan 1, Gwangju 0;
  // tests/korea-bus-shelters.mjs); started nearer, 5 to 7 pass. (Sending them back beyond 450 m too gave more, but every return is an
  // edge change off the route order that tests/korea-regional-bus-stops.mjs counts.)
  const SPAWN_R = [60, 420], BUS_R = [75, 700], BUS_RK = [75, 450], PURSUIT_R = [150, 360];
  let anyView = true;
  function pickSpawnEdge(px, pz, wantBus, salt, ring = wantBus ? (krN && krR.length ? BUS_RK : BUS_R) : SPAWN_R, hw, zn) {
    _candEdges.length = 0;
    const lo2 = ring[0] ** 2, hi2 = ring[1] ** 2, ca = (st?.camYaw ?? (st?.yaw ?? 0) - PI) + PI, fx = Msin(ca), fz = Mcos(ca);
    const ok = e => {
      const dx = e.mx - px, dz = e.mz - pz, d2 = dx * dx + dz * dz;
      if (d2 < lo2 || d2 > hi2) return false;
      return anyView || d2 > 48400 || (dx * fx + dz * fz) < 0.35 * Msqrt(d2);
    };
    // [BLDG-B] rush hour queues: most cars that respawn near a congestion zone start in the queue of an approach into its centre that
    // is red now (regional.js JAM_SPAWN, JAM_CORE; krJC lists those approaches, so this skips the edge scan below)
    if (jamP && !wantBus && !hw && !zn && krJC.length && (_jamF || hashSeed(salt, 31) < jamL * RX.JAM_SPAWN)) {
      for (const e of krJB) if (!e.dead && ok(e)) _candEdges.push(e);
      if (!_candEdges.length) for (const e of krJC) if (!e.dead && ok(e) && signalPhaseState(lights[e.el], simTime, e.ea, _sigOut).veh >= 0.45) _candEdges.push(e);
      if (_candEdges.length) { _jamSp = 1; return _candEdges[Mfloor(hashSeed(Mround(px) + salt * 97, Mround(pz) + salt * 53) * _candEdges.length)]; }
    }
    // [BLDG-B] regional coaches start on their terminal loops (planRegionalCoaches spawn edges) when one is out of view
    if (hw && krCS.length) { for (const e of krCS) if (!e.dead && ok(e)) _candEdges.push(e); if (_candEdges.length) return _candEdges[Mfloor(hashSeed(Mround(px) + salt * 97, Mround(pz) + salt * 53) * _candEdges.length)]; }
    if (vEdges.length && (salt & 1)) for (const e of vEdges) if ((!wantBus || e.b) && !(hw && e.c) && (!zn || FX?.edgeOk(zn, e)) && ok(e)) _candEdges.push(e);
    if (!_candEdges.length && edges.length) {
      const r = Mceil(ring[1] / 250);
      const scan = fn => eachNear(edgeBuckets, Mfloor(px / 250), Mfloor(pz / 250), id => { const e = edges[id]; if (fn(e)) { _candEdges.push(e); if (e.c <= 2 && !wantBus) _candEdges.push(e); } }, r);
      scan(e => (!wantBus || e.b) && !(hw && e.c) && (!zn || FX?.edgeOk(zn, e)) && e.L >= 22 && ok(e) && (e.bridge || coverAt?.(e.mx, e.mz) !== 3));
      if (!_candEdges.length && wantBus) scan(e => e.c <= 3 && !e.kr && e.L >= 20 && ok(e));
    }
    // [BLDG-B] a regional city bus starts on the route with fewest buses among those in reach (krPick then takes it), so every estimated
    // route runs (the 12 buses had gone to the routes with the most edges in reach)
    // [BLDG-A] V36 night service: a bus starts only on a night line's edge
    if (wantBus && nbOn) { let w = 0; for (const e of _candEdges) if (e.nbs && Object.keys(e.nbs).some(k => krNR.has(+k))) _candEdges[w++] = e; _candEdges.length = w; }
    if (wantBus && krN && _candEdges.length > 1) {
      const cnt = new Map(); let rb = -1, rn = Infinity;
      for (const a of agents) if (a.isBus && a.active && a.edge?.kr) cnt.set(a.krt, (cnt.get(a.krt) || 0) + 1);
      for (const e of _candEdges) if (e.nbs) for (const k in e.nbs) { if (nbOn && !krNR.has(+k)) continue; const n = cnt.get(+k) || 0; if (n < rn) { rn = n; rb = +k; } }
      if (rb >= 0) { let w = 0; for (const e of _candEdges) if (e.nbs && rb in e.nbs) _candEdges[w++] = e; _candEdges.length = w; }
    }
    return _candEdges.length ? _candEdges[Mfloor(hashSeed(Mround(px) + salt * 97, Mround(pz) + salt * 53) * _candEdges.length)] : null;
  }

  // 넓은 도로는 방향마다 차로를 여러 개 둔다(차로 폭 약 3.4m, 최대 4차로). 차로는 그려진 차도 안에서만 나누고,
  // 차체 폭의 절반+30cm를 가장자리에서 띄워 보도,연석,중앙분리대 너머로 나가지 않는다. 분리 차로는 짝 선과의 중간까지 쓴다.
  // 차도 가장자리: 렌더된 Near 청크에서 보도가 아닌 도로면 구간을 간선 15m마다 한 번 재서 쓴다(지도 선 폭 w,위치와
  // 실제 그려진 차도가 다른 곳이 많다). 청크가 안 올라온 곳은 w/2를 쓰고, 한 프레임에 정해진 만큼만 잰다.
  const _cp = new Float64Array(6);
  let curbBudget = 0;
  const curbOf = e => {
    if (e.cr || e.ys || !coll?.hasRoad || curbBudget <= 0) return;
    const N = Mmax(1, Mceil(e.L / 15)), R = new Float32Array(N + 1), Lf = new Float32Array(N + 1);
    for (let k = 0; k <= N; k++) {
      // 교차로 끝 12m는 옆길 보도가 걸리므로 안쪽 값을 쓴다.
      _cp[0] = e.L > 30 ? Mmax(12, Mmin(e.L - 12, e.L * k / N)) : e.L * 0.5; sampleEdgeAt(e, _cp, _cp);
      const x = _cp[0], z = _cp[1], tx = _cp[2], tz = _cp[3];
      if (!coll.hasRoad(Mfloor(x / 500), Mfloor(z / 500)) || coll.roadReady?.(x, z, e.w * 0.5 + 40) === false) return;
      // 가로로 0.5m씩 훑어 보도가 아닌 도로면(차도) 구간을 찾고, 선에 가장 가까운 구간의 양 끝을 연석으로 본다.
      const W = e.w * 0.5 + 10;
      let best = null, bd = 1e9, a0 = NaN, near2 = -1, bR = null, bL = 0, onC = 0;
      for (let o = -W; o <= W + 1e-6; o += 0.5) {
        const px = x - tz * o, pz = z + tx * o, kd = coll.kindAt(px, pz, e.bridge), sw = kd > 1, cw = kd === 1;
        if ((sw || cw) && o > -2 && o < 2) near2 = 1;
        if (cw && o > -0.6 && o < 0.6) onC = 1;
        if (cw && a0 !== a0) a0 = o;
        if (a0 === a0 && (!cw || o + 0.5 > W + 1e-6)) {
          const b0 = cw ? o : o - 0.5, d = b0 < 0 ? -b0 : a0 > 0 ? a0 : 0;
          if (b0 - a0 >= 2 && d < bd) { bd = d; best = [a0, b0]; }
          if (b0 - a0 >= 5 && a0 >= 0 && a0 < 10 && !bR) bR = [a0, b0];
          if (b0 - a0 >= 5 && b0 <= 0 && b0 > -10) bL = 1;
          a0 = NaN;
        }
      }
      // 지도 선이 차도 밖으로 비껴 있으면(가까운 구간 4.5m 이내, 선 위가 빈 땅이면 16m 이내) 그 구간을 따른다. 한쪽 끝이 w/2보다 더 나가는 것은
      // 반대쪽이 그만큼 모자랄 때(선이 어긋남)만 허용해 옆 주차면,골목까지 차로로 넓히지 않는다.
      // 일방(분리) 차로인데 선이 중앙분리대 위에 있으면 오른쪽 첫 차도를 따른다.
      // 양방향 길인데 선이 가운데 교통섬(분리대) 위면 오른쪽 차도만 이 방향 차로로 쓴다(laneLeft가 음수 = 분리대 폭).
      if (bR && (e.sep ? !(bd < 3) : !onC && bL)) best = bR, bd = 0;
      const hw = e.w * 0.5, ok = best && (bd < 3 || bd < 4.5 && best[1] - best[0] >= 5 || bd < 16 && best[1] - best[0] >= 6 && near2 < 0), r0 = ok ? best[1] + 0.25 : hw, l0 = ok ? 0.25 - best[0] : hw;
      R[k] = Mmin(r0, hw + 1 + Mmax(0, hw - l0)); Lf[k] = Mmin(l0, hw + 1 + Mmax(0, hw - r0));
    }
    // 오른쪽 연석 15m 표본 하나만 튀는 값(버스베이,횡단보도 섬 등으로 한 번만 잘못 잰 곳)은 앞뒤 값의 중간값으로 바꾼다.
    for (const A of [R]) for (let k = 1; k < N; k++) { const p = A[k - 1], q = A[k + 1], v = A[k]; if (Mabs(p - q) < 2 && Mabs(v - p) > 4 && Mabs(v - q) > 4) A[k] = (p + q) * 0.5; }
    // 길 가운데 교통섬(분리대)이 시작,끝나는 표본 사이(앞뒤로 같은 쪽 값이 이어지는 안정된 전환)는 섬 쪽 값을 써서 섬 머리를 넘지 않는다.
    for (let k = 0; k < N; k++) { const a = Lf[k], b = Lf[k + 1]; if ((a < 0) !== (b < 0) && (k < 1 || (Lf[k - 1] < 0) === (a < 0)) && (k + 2 > N || (Lf[k + 2] < 0) === (b < 0))) { if (a < 0) Lf[k + 1] = a; else Lf[k] = b; k++; } }
    curbBudget -= N;
    const med = a => Array.from(a).sort((p, q) => p - q)[a.length >> 1];
    e.crA = R; e.clA = Lf; e.cr = med(R); e.cl = med(Lf);
  };
  const curbAt = (A, e, s) => { const f = Mmax(0, Mmin(1, s / e.L)) * (A.length - 1), i = Mmin(A.length - 2, Mfloor(f)); return A.length < 2 ? A[0] : A[i] + (A[i + 1] - A[i]) * (f - i); };
  // s(간선 위 거리)를 주면 그 지점의 실제 차도 폭, 없으면 간선 대표값. 양방향 도로는 지도 선과 그려진 차도 중심이
  // 어긋난 곳이 있어 실제 양쪽 보도 사이 가운데를 중앙선으로 본다.
  // 짝 없는 일방로는 청크 도로선(차도 중심)과 3m 안에서 맞춘 선이라 오른쪽도 w/2+1m를 넘지 않는다(합류부 옆 램프까지 재는 것 방지).
  const laneRight = (e, s) => Mmin(e.ow ? e.w * 0.5 + 1 : 1e9, s >= 0 && e.crA ? curbAt(e.crA, e, s) : e.cr || e.w * 0.5);
  const laneLeft = (e, s) => (s >= 0 && e.clA ? curbAt(e.clA, e, s) : e.cl || e.w * 0.5);
  const laneSpan = (e, s, L = laneLeft(e, s)) => (e.ys ? -e.w * 0.5 : e.sep || e.ow ? Mmax(-L, -(e.sep || e.w) * 0.5) : L < 0 ? -L : (laneRight(e, s) - L) * 0.5);
  const tlS = [0, 0];
  // e.nl: OSM 차로 수(public/carjack/street-traffic.js가 채움). 그린 차도 폭보다 많을 수는 없다
  const laneCount = e => (e.ys && !e.ow ? 1 : Mmax(1, Mmin(e.nl || 4, 4, Mround((laneRight(e) - laneSpan(e)) / 3.4))));
  const laneMin = (e, wid, s) => (e.sep || e.ys || e.ow ? laneSpan(e, s) : -laneLeft(e, s)) + wid * 0.5 + 0.3;
  const laneOffset = (e, lane, wid = 1.9, s = -1) => {
    const a = laneSpan(e, s), b = s < 0 ? laneRight(e, s) : Mmin(laneRight(e, Mmax(0, s - 5)), laneRight(e, s), laneRight(e, s + 5)), h = wid * 0.5 + 0.3, n0 = laneCount(e);
    // 차도가 좁아지는 곳은 차로 수를 줄여(바깥 차로가 안쪽으로 합류) 나란히 겹치지 않는다.
    const n = s >= 0 && n0 > 1 ? Mmax(1, Mmin(n0, Mfloor((b - a) / 3))) : n0;
    lane = Mmin(lane, n - 1);
    const o = e.ys && !e.ow ? Mmin(3.1, Mmax(0.8, e.w * (e.w < 9 ? 0.15 : 0.22))) : n === 1 && !e.sep && !e.ow ? a + Mmin(3.1, Mmax(0.8, (b - a) * 0.44)) : a + (b - a) * (lane + 0.5) / n;
    const lo = laneMin(e, wid, s), hi = b - h;
    return lo > hi ? (lo + hi) * 0.5 : Mmax(lo, Mmin(hi, o));
  };
  // 다음 간선 차로: 직진은 타던 차로를 이어 가고(새로 나타날 때만 무작위), 회전 직후는 돈 쪽 가장자리 차로.
  const _lp = new Float64Array(8);
  const laneP = (ag, e, s, lane) => { _lp[0] = s; sampleEdgeAt(e, _lp, _lp); const l = laneOffset(e, lane, ag.wid, s); _lp[6] = _lp[0] - _lp[3] * l; _lp[7] = _lp[1] + _lp[2] * l; };
  function pickLane(ag, e, keep) {
    const n = laneCount(e);
    if (n === 1) return 0;
    if (ag.pursuit || ag.sr) return 0;
    if (keep && ag.turn) return ag.turn === 2 ? n - 1 : 0;
    if (ag.isBus || ag.kind === 'truck' || ag.fz || ag.kind === 'delivery') return n - 1;
    if (keep) return Mmin(n - 1, ag.lane);
    return Mmin(n - 1, Mfloor(hashSeed(ag.slot * 31 + ag.kind.length, e.id) * n));
  }

  // [BLDG-B] a taxi dropping its hail (gave up, drove past, respawned or retired) releases the citizen it called to its door: the door point is on
  // the carriageway next to the taxi, and a citizen left with that target walked out and stood at the outer lane edge for 10 s (gpu-a 1211)
  const dropHail = ag => { const a = ag.hl?.a; if (a?.st?.tx && !a.ab) { a.st = 0; a.wt = 0; } ag.hl = null; };
  // at = [edge, s]: start there, standing, at the kerb for 3 s (a rank taxi pulling out, regional taxiRanks launch)
  // [BLDG-B] intercity coach start: a due departure (traffic-ext/intercity.js) with an entry edge whose start is out of view and 150 m or
  // more away (IC.entryFor); the coach takes its route direction and destination
  const icStart = (ag, px, pz) => {
    for (const d of icDue || []) {
      const e = IC.entryFor(d.k, px, pz, (x, z) => (x - px) ** 2 + (z - pz) ** 2 >= 22500 && unseen(x, z, px, pz));
      if (!e) continue;
      IC.took(d.k); icDue.splice(icDue.indexOf(d), 1); ag.icK = d.k; ag.icX = d.to[0]; ag.icZ = d.to[1]; ag.icS = IC.entryS ?? 2;
      return e;
    }
    return null;
  };
  function spawnAgent(ag, px, pz, salt, ring, tries = 4, at = null) {
    dropHail(ag); ag.run = null; ag.sch = null; ag.ns = null; ag.pT = null; perfN.spawns++;
    _jamF = ag.jrF; ag.jrF = 0;
    // [BLDG-A] V53 evening parcel rounds near Busan and Daegu homes: most box vans and 1 t trucks start on a residential street (zone 'home')
    const hs = vanEve > 0 && (ag.kind === 'kcar_box' || ag.kind === 'truck') && hashSeed(salt, 11) < 0.7 * vanEve;
    const e = at ? at[0] : ag.off ? null : ag.ic ? icStart(ag, px, pz) : (hs && pickSpawnEdge(px, pz, false, salt, ring, false, 'home')) || pickSpawnEdge(px, pz, ag.isBus, salt, ring, ag.hw, ag.fz);
    if (!e) { ag.active = false; ag.edge = null; return writeInstanceMatrix(ag); }
    const m = ag.motion;
    if (ag.isBus) { if (e.kr) { ag.krt = krPick(e, ag); ag.kri = krR[ag.krt]?.seq?.indexOf(e) ?? -1; } busLine(ag, e); }
    // [BLDG-A] V51 container truck trip from where it is placed, the way its road points
    if (ag.fz === 'port') { const k = e.pts.length; FX?.portTrip?.(ag, e.mx, e.mz, e.pts[k - 2] - e.pts[0], e.pts[k - 1] - e.pts[1]); }
    ag.edge = e; ag.active = true; ag._u = !e.ys; ag.spawnN = (ag.spawnN || 0) + 1; ag.lane = pickLane(ag, e); ag.turn = ag.pt = ag.sig = 0; ag.cv = ag.hl = null; ag.sr = ag.emg && !anyView && hashSeed(salt, 7) < 0.3; ag.lo = NaN; ag.sa = ag.bp = ag.br = 0; ag.pv = ag.py = NaN; ag.blockT = ag.respawn = ag.blockRecycle = 0; ag.bx = -1; ag.bt = 1e9;
    m[0] = e.L * (0.15 + 0.65 * hashSeed(salt, e.id)); m[1] = ag.maxSpeed * 0.6; m[2] = 0; m[3] = 5; m[11] = NaN;
    const jq = _jamSp && !at && e.el >= 0 && !inBox(e);
    _jamSp = 0;
    // [BLDG-B] a coach starting on its terminal's stop edge starts short of the stop, so it pulls in and calls
    if (ag.hw && !ag.ic && e.ts > 0) { m[0] = Mmax(0, Mmin(m[0], e.ts - 25 - (ag.slot % 3) * 15)); m[1] = 6; m[3] = 0; }
    // [BLDG-B] an intercity coach comes in at its entry point (IC.entryS m along the entry edge; the edge start before), at speed
    if (ag.ic) { m[0] = Mmin(e.L - 1, Mmax(0, ag.icS ?? 2)); m[1] = ag.maxSpeed * 0.8; }
    // [BLDG-B] a coach placed on a city road starts within the 14 m/s city cap (advanceAgentSpeed), not at 0.6 or 0.8 of its expressway
    // speed (it showed 14.6 m/s on city roads after a respawn; on busy weekdays the cars ahead hid it)
    if (ag.hw && e.c) m[1] = Mmin(m[1], 14);
    if (e.ring) m[1] = Mmin(m[1], ringSpeed(e));
    if (at) { m[0] = at[1]; m[1] = 0; ag.kb = simTime + 3; }
    if (e.rw) RW.spawn(ag, e, m[0]);
    // 신호 교차로 앞에 나타나면 정지선보다 앞에, 정지선 앞에서 설 수 있는 속도로 시작한다(나타나자마자 적신호를 지나치지 않게).
    if (!at && e.el >= 0 && !inBox(e)) { m[0] = Mmin(m[0], Mmax(0, e.L - stopRem(e) - ag.len * 0.5 - 3)); m[1] = Mmin(m[1], Msqrt(6 * Mmax(0, e.L - stopRem(e) - m[0] - 3))); }
    // [BLDG-B] rush hour queue start (regional.js JAM_SPAWN): standing at the tail of the queue in its lane on a signal approach (at the
    // stop line when the lane is empty), bumper to bumper (1.6 m less JAM_GAP); the overlap check below then skips the cars of this queue
    // a spill edge is used only out of view and 60 m or more away at its end (where its queue stands)
    const ok2 = (f, px, pz) => { const n = f.pts.length, x = f.pts[n - 2], z = f.pts[n - 1]; return Mhypot(x - px, z - pz) > 60 && unseen(x, z, px, pz); };
    // [BLDG-B] on a busy approach (e.jb) the shorter queue of its two outer lanes (the queue grows deep rather than wide, as a jam at the
    // kerb lanes reads); full to its start, the queue goes on one block back (e.jup)
    let qe = e;
    if (jq) {
      const tailOf = (E, ln) => { let t = (E.el >= 0 ? Mmax(0, E.L - stopRem(E) - ag.len * 0.5 - 0.5) : E.L - 1) + ag.len * 0.5 + 1.6 - RX.JAM_GAP; for (const o of agents) if (o !== ag && o.active && o.edge === E && o.lane === ln) t = Mmin(t, o.motion[0] - o.len * 0.5); return t - 1.6 + RX.JAM_GAP - ag.len * 0.5; };
      let s0 = tailOf(e, ag.lane);
      if (e.jb) { const n = laneCount(e); s0 = -Infinity; for (let ln = Mmax(0, n - 2); ln < n; ln++) { const t = tailOf(e, ln); if (t > s0 + 0.5) { s0 = t; ag.lane = ln; } } }
      const up = e.jup;
      if (s0 <= ag.len && up && !up.dead && !up.rw && !e.rw) { const ln = Mmin(ag.lane, laneCount(up) - 1), t = tailOf(up, ln); if (t > ag.len && ok2(up, px, pz)) { qe = up; s0 = t; ag.lane = ln; ag.edge = up; ag.lo = NaN; } }
      if (s0 > ag.len) { m[0] = s0; m[1] = 0; } else if (tries) return spawnAgent(ag, px, pz, salt + 17, ring, tries - 1);
    }
    updateAgentPose(ag, 1);
    // 다른 차와 겹치는 자리에는 나타나지 않는다.
    for (const o of agents) if (o !== ag && o.active && o.edge && !(jq && o.edge === qe && (o.lane !== ag.lane || o.motion[0] - o.len * 0.5 > m[0])) && Mabs(o.motion[4] - m[4]) < 10 && Mabs(o.motion[6] - m[6]) < 10 && (!o.edge.ys && !e.ys || Mabs(o.motion[5] - m[5]) < 3.5)) {
      if (tries && !at) return spawnAgent(ag, px, pz, salt + 17, ring, tries - 1);
      ag.active = false; ag.edge = null; writeInstanceMatrix(ag); return false;
    }
    return true;
  }
  // [BLDG-B] a regional rank taxi pulls out: a taxi agent that is idle or out of sight 200 m away starts on the nearest edge running the
  // rank's way (within its half width + 6 m), at the rank head
  let rkPX = 0, rkPZ = 0;
  // [BLDG-B] regional road works (traffic-ext/roadworks.js): kerb-lane closures with cones near construction sites; cars merge in
  let RW = null, rwP = null, rwX = 0, rwZ = 0;
  // [BLDG-B] regional school runs (traffic-ext/school-runs.js): school vans and parents' cars stop at the school gates on weekday mornings
  // and afternoons. launch: a school van (or a car in use) out of sight 200 m away starts at path[0], s and drives the path to the gate
  // [BLDG-B] a start point on an edge is free when no active car on it is within the two half lengths plus 4 m (a run launched on top of a car
  // standing there, e.g. a site mixer queued at the edge start, stayed overlapped until one drove off)
  const freeAt = (e, s, len) => !agents.some(b => b.active && b.edge === e && Mabs(b.motion[0] - s) < (b.len + len) * 0.5 + 4);
  // [BLDG-B] regional terminals: timetable stands for coaches and bays for the boarding queues (traffic-ext/terminals.js)
  let TB = null, tbP = null, IC = null, icP = null, icDue = null;
  let SR = null, srM = null, srP = null, srX = 0, srZ = 0;
  const SR_CARS = new Set(['sedan', 'sedan_l', 'suv', 'suv_mid', 'hatch', 'kcar_box']);
  const srCtx = {
    get scene() { return scene; },
    edgesNear: (x, z, r) => { const out = []; eachNear(edgeBuckets, Mfloor(x / 250), Mfloor(z / 250), id => { const e = edges[id]; if (e?.kr) out.push(e); }, Mceil(r / 250)); return out; },
    laneCount, laneOff: (e, l, s) => laneOffset(e, l, 1.9, s),
    at: (e, s, o) => { _lp[0] = s; sampleEdgeAt(e, _lp, _lp); return [_lp[0] - _lp[3] * o, _lp[1] + _lp[2] * o]; },
    unseen: (x, z) => unseen(x, z, srX, srZ),
    // the kerb lane beside and just behind s is clear of other cars (a school run pulls in to the kerb only then)
    kerbFree: (ag, e, s) => { const k = laneCount(e) - 1; return !agents.some(b => b !== ag && b.active && b.edge === e && b.lane === k && b.motion[0] > s - (b.len + ag.len) * 0.5 - 8 && b.motion[0] < s + (b.len + ag.len) * 0.5 + 1); },
    launch: (kind, path, s, run) => {
      const C = agents.filter(a => (kind === 'van' ? a.kind === 'schoolvan' : SR_CARS.has(a.kind) && !a.off) && !a.c0 && a !== ridingAgent && !a.sch && !a.pursuit && (!a.active || (a.motion[4] - srX) ** 2 + (a.motion[6] - srZ) ** 2 > 40000 && canRetire(a, srX, srZ))), ag = C[Mfloor(hashSeed(run.t0 * 7 | 0, C.length) * C.length)];
      if (ag && !freeAt(path[0], s, ag.len)) return null;
      if (!ag || spawnAgent(ag, srX, srZ, 1, null, 0, [path[0], s]) === false) return null;
      ag.motion[1] = 7; ag.kb = 0; ag.sch = run; ag.nf = null;
      return ag;
    },
  };
  // [BLDG-B] regional night services (traffic-ext/night-services.js): garbage trucks on local streets 02:00 to 05:00, sweepers on the
  // arterials 04:30 to 07:00. place: start an agent standing at e, s (out of sight)
  let NS = null, nsP = null, nsX = 0, nsZ = 0;
  const nsCtx = {
    edgesNear: (x, z, r) => { const out = []; eachNear(edgeBuckets, Mfloor(x / 250), Mfloor(z / 250), id => { const e = edges[id]; if (e?.kr) out.push(e); }, Mceil(r / 250)); return out; },
    unseen: (x, z) => unseen(x, z, nsX, nsZ), get agents() { return agents; },
    place: (ag, e, s) => { if (!freeAt(e, s, ag.len) || spawnAgent(ag, nsX, nsZ, 1, null, 0, [e, s]) === false) return false; ag.motion[1] = 2; ag.kb = 0; return true; },
  };
  const rwCtx = {
    edgesNear: (x, z, r) => { const out = []; eachNear(edgeBuckets, Mfloor(x / 250), Mfloor(z / 250), id => { const e = edges[id]; if (e?.kr) out.push(e); }, Mceil(r / 250)); return out; },
    out: e => (nodes[e.v]?.[3] || []).map(id => edges[id]).filter(Boolean), laneCount, laneOff: (e, l, s) => laneOffset(e, l, 1.9, s), kerbOff: (e, s) => laneRight(e, s),
    at: (e, s, o) => { _lp[0] = s; sampleEdgeAt(e, _lp, _lp); return [_lp[0] - _lp[3] * o, _lp[1] + _lp[2] * o]; },
    yAt: (e, x, z) => surfY(e, x, z), agentsOn: e => agents.filter(a => a.active && a.edge === e), unseen: (x, z) => unseen(x, z, rwX, rwZ),
  };
  const rankEdge = (x, z, yaw) => {
    const fx = Msin(yaw), fz = Mcos(yaw);
    let be = null, bs = 0, bd = Infinity;
    eachNear(edgeBuckets, Mfloor(x / 250), Mfloor(z / 250), id => {
      const e = edges[id], P = e.pts; if (e.dead || e.ys || e.c > 4 || e.L < 25) return;
      for (let j = 0; j + 3 < P.length; j += 2) { const p = segProj(x, z, P[j], P[j + 1], P[j + 2], P[j + 3]), L = Msqrt(p[4]) || 1; if ((fx * (P[j + 2] - P[j]) + fz * (P[j + 3] - P[j + 1])) / L > 0.7 && p[3] < bd && p[3] < (e.w / 2 + 6) ** 2) { bd = p[3]; be = e; bs = e.cumLen[j >> 1] + p[0] * L; } }
    });
    return be && [be, bs];
  };
  const launchTaxi = (x, z, yaw) => {
    const [be, bs] = rankEdge(x, z, yaw) || [];
    if (!be || bs > be.L - 8) return false;
    const ag = agents.find(a => a.kind === 'taxi' && !a.off && a !== ridingAgent && (!a.active || (a.motion[4] - rkPX) ** 2 + (a.motion[6] - rkPZ) ** 2 > 40000 && canRetire(a, rkPX, rkPZ)));
    return !!ag && spawnAgent(ag, rkPX, rkPZ, 1, null, 0, [be, bs]) !== false;
  };
  // [BLDG-A] an emergency run starts at the kerb of the nearest regional road within 120 m of the base, on an agent of that kind that is idle
  // or out of sight 200 m away, with its lights on (sr) until it next respawns
  const launchEmg = (r, px, pz) => {
    let be = null, bs = 0, bd = 14400;
    eachNear(edgeBuckets, Mfloor(r.x / 250), Mfloor(r.z / 250), id => {
      const e = edges[id], P = e.pts; if (e.dead || e.ys || !e.kr || e.c > 4 || e.L < 25) return;
      for (let j = 0; j + 3 < P.length; j += 2) { const p = segProj(r.x, r.z, P[j], P[j + 1], P[j + 2], P[j + 3]), L = Msqrt(p[4]) || 1; if (p[3] < bd) { bd = p[3]; be = e; bs = e.cumLen[j >> 1] + p[0] * L; } }
    });
    if (!be) return 0;
    const ag = agents.find(a => a.kind === r.kind && a !== ridingAgent && !a.sr && (!a.active || (a.motion[4] - px) ** 2 + (a.motion[6] - pz) ** 2 > 40000 && canRetire(a, px, pz)));
    if (!ag) return false;
    // the kerb spot may hold a queue: try 0, +-15, +-30 m along the edge
    if (![0, 15, -15, 30, -30].some(o => spawnAgent(ag, px, pz, 1, null, 0, [be, Mmax(5, Mmin(bs + o, be.L - 10))]) !== false)) return false;
    ag.sr = true; ag.run = r;
    return true;
  };
  const rkCtx = {
    launch: launchTaxi,
    // a taxi coming along the rank's road 25 to 200 m before the tail spot is called to stop there (hail stop, kerb side)
    capture: (x, z, yaw) => {
      const [be, bs] = rankEdge(x, z, yaw) || []; if (!be) return null;
      let ag = agents.find(a => a.kind === 'taxi' && a.active && a.edge === be && !a.hl && a !== ridingAgent && a.motion[0] < bs - 25 && a.motion[0] > bs - 200);
      // none on the way: an idle or out-of-sight taxi starts 120 to 380 m before the spot, on this road or one of the two leading into it
      // (straightest, not the U-turn), at the first such point the player cannot see, and is sent on to this road
      if (!ag) {
        const pre = e => { let pb = null, pd = 0.5; eachNear(edgeBuckets, Mfloor(e.pts[0] / 250), Mfloor(e.pts[1] / 250), id => { const c = edges[id]; if (c.v === e.u && c.u !== e.v && !c.dead && !c.ys && c.L > 15) { const d = c.dx1 * e.dx0 + c.dz1 * e.dz0; if (d > pd) { pd = d; pb = c; } } }); return pb; };
        const ch = [be], p1 = pre(be), p2 = p1 && pre(p1); if (p1) ch.unshift(p1); if (p2) ch.unshift(p2);
        let at = null;
        for (const back of [120, 200, 300, 380]) {
          let k = ch.length - 1, sv = bs - back;
          while (sv < 0 && k > 0) { k--; sv += ch[k].L; }
          if (sv < 0) break;
          _cp[0] = sv; sampleEdgeAt(ch[k], _cp, _cp);
          if (unseen(_cp[0], _cp[1], rkPX, rkPZ)) { at = [k, sv]; break; }
        }
        const fr = at && agents.find(a => a.kind === 'taxi' && !a.off && a !== ridingAgent && (!a.active || (a.motion[4] - rkPX) ** 2 + (a.motion[6] - rkPZ) ** 2 > 40000 && canRetire(a, rkPX, rkPZ)));
        if (fr && spawnAgent(fr, rkPX, rkPZ, 1, null, 0, [ch[at[0]], at[1]]) !== false) {
          ag = fr; ag.kb = 0; ag.motion[1] = 8;
          const e0 = ch[at[0]], e1 = ch[at[0] + 1], e2 = ch[at[0] + 2];
          if (e1) { ag.nf = e0; ag.nx = e1; ag.turn = turnOf(e0, e1); ag.n2 = e2 || null; ag.n2e = e1; }
        }
      }
      if (ag) ag.rkE = be, ag.rkS = bs;
      return ag || null;
    },
    // the called taxi stands at the tail spot: it becomes the rank's parked taxi
    // the hail stop is set once the called taxi is on the rank's road (a stop point behind it would halt it at once)
    stopIfOn: ag => { if (ag.edge === ag.rkE && !ag.hl && ag.motion[0] < ag.rkS - 2) ag.hl = { a: null, s: ag.rkS, t: 0 }; },
    park: ag => { dropHail(ag); ag.active = false; ag.edge = null; ag.motion[2] = 0; writeInstanceMatrix(ag); },
    side: (x, z, yaw) => {
      const fx = Msin(yaw), fz = Mcos(yaw); let bd = 900, sd = 0;
      eachNear(edgeBuckets, Mfloor(x / 250), Mfloor(z / 250), id => {
        const e = edges[id], P = e.pts; if (e.dead || e.ys || e.c > 4) return;
        for (let j = 0; j + 3 < P.length; j += 2) { const p = segProj(x, z, P[j], P[j + 1], P[j + 2], P[j + 3]), L = Msqrt(p[4]) || 1; if (Mabs(fx * (P[j + 2] - P[j]) + fz * (P[j + 3] - P[j + 1])) / L > 0.8 && p[3] < bd) { bd = p[3]; sd = (x - p[1]) * -fz + (z - p[2]) * fx; } }
      });
      return Math.sign(sd);
    },
    unseen: (x, z) => unseen(x, z, rkPX, rkPZ),
    nearCitizen: (x, z, r) => {
      let b = null, bd = r * r; const g = Mceil(r / OB);
      for (let i = -g; i <= g; i++) for (let j = -g; j <= g; j++) for (const o of obGrid.get(obKey(Mfloor(x / OB) + i, Mfloor(z / OB) + j)) || []) {
        const a = o.ref, d = (o.x - x) ** 2 + (o.z - z) ** 2;
        if (o.kind === 4 && a?.isCrowd && !a.ab && !a.st && !(a.wt > 0) && !a.hl && d < bd) { bd = d; b = a; }
      }
      return b;
    },
    setSlot: (i, x, z, yaw, show) => {
      const im = pkIM[9]; if (!im) return;
      if (!show) setM(im, im.pk0 + i, 0, -9999, 0, 0, 0, _zeroScale);
      else { const r = coll?.roadAt?.(x, z, heightAt(x, z) + 1.5); setM(im, im.pk0 + i, x, r > -1e8 ? r : heightAt(x, z), z, 0, yaw); }
      im.instanceMatrix.needsUpdate = true;
    },
  };
  let taxiRk = null;
  // [BLDG-B] pose a rest area actor's parked slot (hidden while away): road height on the road edge, lot asphalt top (+0.1 m) in the lot;
  // its parked entry moves with it (player car collisions)
  const restPose = a => {
    const im = a.im, m = a.pk?.motion; if (!im) return;
    if (!a.show) { setM(im, a.i, 0, -9999, 0, 0, 0, _zeroScale); if (m) m[4] = m[6] = 1e9; }
    else {
      // [BLDG-A] V56 lot-gates actors (a.lg) carry a road flag in a.n (1 on the kerb lane, 0 in the lot)
      const inLot = a.lg ? a.n < 0.5 : a.n >= a.lot.nA - 2, r = inLot ? -1e9 : coll?.roadAt?.(a.x, a.z, heightAt(a.x, a.z) + 1.5), y = r > -1e8 ? r : inLot && a.lot.y !== undefined ? a.lot.y : heightAt(a.x, a.z) + (inLot ? 0.1 : 0);
      setM(im, a.i, a.x, y, a.z, 0, a.yaw);
      if (m) { m[4] = a.x; m[5] = y; m[6] = a.z; m[7] = Msin(a.yaw); m[8] = Mcos(a.yaw); m[9] = a.yaw; }
    }
    im.instanceMatrix.needsUpdate = true;
  };
  // roads: the expressway (class 0) segments around a lot, for its road edge beyond the ramps (rest-stops.js traceEdge)
  const rsCtx = { unseen: (x, z) => unseen(x, z, rsPX, rsPZ), dist: (x, z) => Mhypot(x - rsPX, z - rsPZ), pose: restPose, roads: (x, z, r) => streamer?.roadSegsAround?.(x, z, r, 0) || [] };
  // [BLDG-A] V58 kerb lane polyline through a point (x, z) for traffic heading yaw: the nearest regional edge heading that way (rankEdge),
  //   then straight on (within 45 degrees, not the way back, c <= 5) back `back` m over the edges ending where it starts and on `fwd` m,
  //   the kerb lane (laneOffset of the last lane) every 5 m, upstream first; null without such an edge
  //   [BLDG-A] V61 upstream, where no edge goes straight on (a road starting at a T junction: Busan Seomyeon fuel-stations-osm:1367 traced
  //   only 55 to 85 m, so with the player looking at the forecourt no point of it was out of view or START_FAR away and no car came), the
  //   trace goes on round the corner along the straightest edge turning in (cosine over -0.3, so up to about 107 degrees)
  const kerbLane = (x, z, yaw, back, fwd) => {
    const r = rankEdge(x, z, yaw); if (!r) return null;
    const ok = c => c && !c.dead && !c.ys && c.c <= 5, kl = (e, s) => rwCtx.at(e, s, laneOffset(e, laneCount(e) - 1, 1.9, s));
    const prev = e => { let b = null, bd = 0.7, t = null, td = -0.3; eachNear(edgeBuckets, Mfloor(e.pts[0] / 250), Mfloor(e.pts[1] / 250), id => { const c = edges[id]; if (ok(c) && c.v === e.u && c.u !== e.v && c !== e) { const d = c.dx1 * e.dx0 + c.dz1 * e.dz0; if (d > bd) { bd = d; b = c; } else if (d > td) { td = d; t = c; } } }, 1); return b || t; };
    const next = e => { let b = null, bd = 0.7; for (const id of nodes[e.v]?.[3] || []) { const c = edges[id]; if (ok(c) && c.v !== e.u && c !== e) { const d = e.dx1 * c.dx0 + e.dz1 * c.dz0; if (d > bd) { bd = d; b = c; } } } return b; };
    const B = [], F = [];
    for (let e = r[0], s = r[1], left = back, k = 0; e && left > 0 && k < 20; k++) { for (; s >= 0 && left > 0; s -= 5, left -= 5) B.push(kl(e, s)); const p = prev(e); if (!p) break; e = p; s = p.L + s; }
    for (let e = r[0], s = r[1] + 5, left = fwd, k = 0; e && left > 0 && k < 20; k++) { for (; s <= e.L && left > 0; s += 5, left -= 5) F.push(kl(e, s)); const n = next(e); if (!n) break; s -= e.L; e = n; }
    return [...B.reverse(), ...F];
  };
  // [BLDG-A] V56 lot-gates ctx: cars = the traffic cars (obstacle grid kind 0) within r of a point, as { x, z, yaw, len, wid }
  const lgCtx = { kerbLane, unseen: (x, z) => unseen(x, z, lgPX, lgPZ), dist: (x, z) => Mhypot(x - lgPX, z - lgPZ), pose: restPose, cars: (x, z, r) => {
    const out = [], g = Mceil(r / OB);
    for (let i = -g; i <= g; i++) for (let j = -g; j <= g; j++) for (const o of obGrid.get(obKey(Mfloor(x / OB) + i, Mfloor(z / OB) + j)) || []) {
      if (o.kind || (o.x - x) ** 2 + (o.z - z) ** 2 > r * r) continue;
      const m = o.ref.motion; out.push({ x: m[4], z: m[6], yaw: Matan2(m[7], m[8]), len: o.ref.len, wid: o.ref.wid });
    }
    return out;
  } };

  // [BLDG-A] rural motorbikes (fz 'rural', public/traffic-ext/freight.js) keep to village roads (c4) like coaches keep to c0: other roads only when no c4 road goes on
  // [BLDG-B] the estimated route a regional bus runs: of the routes through edge e (e.nbs), the one with fewest buses (ties by bus slot).
  // A bus took e.rt, the first route planned through the edge, at spawn and whenever it was off its route, so the first routes drew
  // every bus and a later route sharing their streets ran none (Ulsan 시청앞, route 9: no bus in 6 min; tests/korea-bus-shelters.mjs).
  // bus line number and name of its route (V36: N / 심야 on a night line during night service)
  function busLine(ag, e) { const r = e.kr ? krR[ag.krt] : ag.l0, nl = e.kr && nbOn && krNR?.has(ag.krt) ? RX.nightLine(r) : r; ag.lineNo = nl?.no || ''; ag.lineName = nl?.name || ''; ag.headwayMin = e.kr && !nbOn && RX?.busHeadway ? RX.busHeadway(r?.headwayMin || 0, rushH, RX.weekdayNow?.()) : r?.headwayMin || 0;
    // [BLDG-A] V38 player-facing label (regional: no estimate words; Seoul: none, so the shown label is lineNo / lineName, which street-traffic may renumber)
    const sh = e.kr && RX?.routeShow ? (nl !== r ? RX.nightShow(r) : RX.routeShow(r)) : null; ag.showNo = sh?.no; ag.showName = sh?.name;
  }
  const shNo = ag => ag.showNo ?? ag.lineNo, shName = ag => ag.showName ?? ag.lineName;
  // route on edge e with the bus's shown number and name (after a re-plan the same line is a new object at another index), else null
  function krSame(e, ag) {
    if (!e.nbs || !RX?.routeShow) return null;
    const no = shNo(ag), nm = shName(ag);
    for (const k of Object.keys(e.nbs)) { const r = krR[+k], s = r && RX.routeShow(r); if (s && s.no === no && s.name === nm) return +k; }
    for (const k of Object.keys(e.nbs)) { const r = krR[+k], s = r && RX.routeShow(r); if (s && s.name === nm) return +k; }
    return null;
  }
  // A stop-only re-plan can retain the boarded sequence. After a graph rebuild the old
  // edge objects are retired, so resolve the route only after moving to the new road.
  function rebindBus(a) {
    const k = krSame(a.edge, a);
    a.krt = k ?? krPick(a.edge, a);
    const route = krR[a.krt];
    a.kri = route?.seq?.indexOf(a.edge) ?? -1;
    if (a !== ridingAgent || !a.kro) return;
    if (a.kri >= 0 && (k != null || a.kro.seq?.[0]?.dead)) a.kro = route;
    else a.kri = a.kro.seq?.indexOf(a.edge) ?? -1;
  }
  function krPick(e, ag) {
    // [BLDG-A] V36: on night service only the night lines of this edge (it starts on one, see pickSpawnEdge)
    let ks = e.nbs ? Object.keys(e.nbs) : [];
    if (nbOn && ks.some(k => krNR.has(+k))) ks = ks.filter(k => krNR.has(+k));
    if (ks.length < 2) return ks.length ? +ks[0] : e.rt;
    let best = e.rt, bn = Infinity;
    for (let i = 0; i < ks.length; i++) {
      const k = +ks[(i + ag.slot) % ks.length];
      let n = 0; for (const a of agents) if (a !== ag && a.isBus && a.active && a.edge?.kr && a.krt === k) n++;
      if (n < bn) { bn = n; best = k; }
    }
    return best;
  }
  function chooseNextEdge(ag, cur, ok) {
    if (ag.sch) { const nx = SR.next(ag, cur); if (nx && (!ok || ok(nx))) return nx; }
    if (ag.ns && NS) { const nx = NS.next(ag, cur, (nodes[cur.v]?.[3] || []).map(id => edges[id])); if (nx && (!ok || ok(nx))) return nx; }
    // [BLDG-B] regional bus: next edge of its estimated route (planRegionalBuses e.nbs), so it calls at the route's stops in order
    if (ag.hw && !ag.ic && cur.hn && !cur.hn.dead && (!ok || ok(cur.hn))) return cur.hn;
    // the ridden bus on the route it boarded (kept through a re-plan, see regionalBuses), back on the planned routes once one with its label covers cur
    if (ag.isBus && ag.kro && ag === ridingAgent) {
      const k = krSame(cur, ag);
      if (k != null && krR[k] !== ag.kro && krR[k].seq?.includes(cur)) { ag.kro = krR[k]; ag.krt = k; ag.kri = -1; }
      const R = ag.kro.seq;
      if (R) {
        let i = R[ag.kri] === cur ? ag.kri : R.indexOf(cur, Mmax(0, ag.kri ?? 0));
        if (i < 0) i = R.indexOf(cur);
        if (i >= 0) {
          if (cur === ag.edge) ag.kri = i;
          const nx = i + 1 < R.length ? R[i + 1] : R[ag.kro.loop | 0];
          if (nx && !nx.dead && (!ok || ok(nx))) return nx;
        }
      }
    }
    if (ag.isBus && cur.nbs) {
      if (!(ag.krt in cur.nbs)) { ag.krt = krSame(cur, ag) ?? krPick(cur, ag); ag.kri = -1; }
      // the route's own order (planRegionalBuses seq): the next place of cur in it from where the bus is (ag.kri, its current edge),
      // then the edge after it; after the last edge the route goes on at its loop start
      const R = krR[ag.krt]?.seq;
      if (R) {
        let i = R[ag.kri] === cur ? ag.kri : R.indexOf(cur, Mmax(0, ag.kri ?? 0));
        if (i < 0) i = R.indexOf(cur);
        if (i >= 0) {
          if (cur === ag.edge) ag.kri = i;
          const nx = i + 1 < R.length ? R[i + 1] : R[krR[ag.krt].loop | 0];
          if (nx && !nx.dead && (!ok || ok(nx))) return nx;
        }
      }
      const nx = cur.nbs[ag.krt]; if (nx && !nx.dead && (!ok || ok(nx))) return nx;
    }
    const m = ag.motion, n = cur.pts.length, ex = cur.pts[n - 2], ez = cur.pts[n - 1], ey = cur.ys ? cur.ys[cur.ys.length - 1] : m[5];
    let best = null, bs = -Infinity;
    const tryC = (c, maxD, minDot, cy, maxDy) => {
      if (c === cur || (ag.isBus && !c.b)) return;
      const d = Mhypot(c.pts[0] - ex, c.pts[1] - ez), dot = cur.dx1 * c.dx0 + cur.dz1 * c.dz0, sc = dot - d * 0.08;
      if (d < maxD && dot > minDot && Mabs(cy - ey) <= maxDy && sc > bs) { bs = sc; best = c; }
    };
    if (cur.dead) { eachNear(edgeBuckets, Mfloor(ex / 250), Mfloor(ez / 250), id => tryC(edges[id], 9, -1.01, ey, 9)); return best; }
    if (cur.ys || (vEdges.length && !ag._u && m[5] > heightAt(ex, ez) + 1.8)) {
      for (const c of vEdges) tryC(c, 8, cur.ys ? 0.2 : 0.55, c.ys[0], 1.6);
      if (best || cur.ys) {
        if (!best) eachNear(edgeBuckets, Mfloor(ex / 250), Mfloor(ez / 250), id => { const c = edges[id]; tryC(c, 15, 0.35, surfY(c, c.pts[0], c.pts[1], ey, c.dx0, c.dz0), 2.2); });
        return best;
      }
    }
    const nd = nodes[cur.v];
    if (!nd?.[3].length) return null;
    // [BLDG-A] V51 container truck trip (traffic-ext/freight.js portTrip: terminal to an expressway IC and back), null until loaded
    const pT = ag.fz === 'port' ? FX?.portTrip?.(ag, ex, ez) : null;
    for (const eid of nd[3]) {
      const c = edges[eid];
      if (c.v === cur.u && nd[3].length > 1 && !ag.pursuit || ok && !ok(c)) continue;
      let sc = cur.dx1 * c.dx0 + cur.dz1 * c.dz0 + (ag.isBus ? (c.b ? 1.8 : -1.5) : ag.hw ? (c.c ? -2 : 2) : ag.fz === 'rural' ? (c.c >= 4 ? 2 : -2) : c.c <= 3 ? 0.35 : 0) + (hashSeed(c.id, ag.slot + Mfloor(simTime)) - 0.5) * 0.55;
      // [BLDG-B] intercity coach: the edge heading most towards its destination city
      if (ag.ic) { const k = c.pts.length, hx = c.pts[k - 2] - c.pts[0], hz = c.pts[k - 1] - c.pts[1], tx = ag.icX - c.pts[0], tz = ag.icZ - c.pts[1]; sc += 1.5 * (hx * tx + hz * tz) / ((Mhypot(hx, hz) || 1) * (Mhypot(tx, tz) || 1)); }
      // [BLDG-A] V53 evening parcel rounds: a box van or 1 t truck near Busan and Daegu homes leans to the residential streets
      if (vanEve > 0 && (ag.kind === 'kcar_box' || ag.kind === 'truck') && c.kr) { if (c.c >= 3 && FX?.nearHome?.(c.mx, c.mz, 150)) sc += 2 * vanEve; else if (c.c <= 2 && cur.kr && cur.c >= 3 && FX?.nearHome?.(cur.mx, cur.mz, 150)) sc -= vanEve; }
      // [BLDG-A] V51 container truck: keeps to regional c 0..2 roads and takes the edge heading most towards its trip target
      if (ag.fz === 'port') {
        sc += c.kr && c.c <= 2 ? 1 : -4;
        if (pT) { const k = c.pts.length, hx = c.pts[k - 2] - c.pts[0], hz = c.pts[k - 1] - c.pts[1], tx = pT[0] - c.pts[0], tz = pT[1] - c.pts[1]; sc += 1.5 * (hx * tx + hz * tz) / ((Mhypot(hx, hz) || 1) * (Mhypot(tx, tz) || 1)); }
      }
      if (ag.pursuit) {
        // 추격 순찰차: 플레이어 쪽으로 향하는 길을 고른다(유턴 허용).
        const k = c.pts.length, ox = pursueX - c.pts[0], oz = pursueZ - c.pts[1], od = Mhypot(ox, oz) || 1;
        sc += 2.6 * ((c.pts[k - 2] - c.pts[0]) * ox + (c.pts[k - 1] - c.pts[1]) * oz) / ((c.L || 1) * od) - (c.v === cur.u ? 0.6 : 0);
      } else if (graph.tb?.has(cur.id * 1048576 + c.id)) sc -= 6; // OSM 회전 금지(public/carjack/street-traffic.js가 채움)
      if (!ag._u && streamer?.deckHeightAt && Mabs(surfY(c, c.pts[0] + c.dx0 * 6, c.pts[1] + c.dz0 * 6, Infinity, c.dx0, c.dz0) - m[5]) > 2.8) sc -= 10;
      if (sc > bs) { bs = sc; best = c; }
    }
    return best;
  }

  // [BLDG-B] heads are re-placed when chunks commit or when regional road names arrive (korea-stream nameRev): a regional plate placed
  // before its vector tile loaded stayed hidden for good (gpu-a shots-1213-x)
  const lightTag = () => (streamer?.committedCount ?? 0) + (streamer?.korea?.nameRev ?? 0) * 1e9;
  function refreshNearbyLights(px, pz, budget = 8) {
    ensureRoadTiles(px, pz);
    ensureIx(px, pz);
    activeHeadCount = 0;
    const R2 = 422500, commitTag = lightTag();
    _nearLights.length = 0;
    for (let i = 0; i < lights.length; i++) {
      const L = lights[i], d2 = (L[0] - px) ** 2 + (L[1] - pz) ** 2;
      if (d2 <= R2 && !(L.dup >= 0)) _nearLights.push([d2, L]);
    }
    _nearLights.sort((a, b) => a[0] - b[0]);

    // Build local road segment spatial grid once per refresh for 0-intrusion shoulder snapping
    let localGrid = null;
    const localSegs = streamer?.roadSegsAround?.(px, pz, 680, 4);
    if (localSegs?.length) {
      localGrid = new Map();
      for (let i = 0; i < localSegs.length; i++) {
        const s = localSegs[i];
        const gx0 = Mfloor((Mmin(s.ax, s.bx) - 24) / 80), gx1 = Mfloor((Mmax(s.ax, s.bx) + 24) / 80);
        const gz0 = Mfloor((Mmin(s.az, s.bz) - 24) / 80), gz1 = Mfloor((Mmax(s.az, s.bz) + 24) / 80);
        for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
          const k = cellKey(gx, gz); let a = localGrid.get(k); if (!a) localGrid.set(k, a = []); a.push(s);
        }
      }
    }
    const clearPole = (mx, mz) => {
      if (coverAt?.(mx, mz) === 3) return false;
      if (graph.clearRoad && !graph.clearRoad(mx, mz)) return false;
      if (localGrid) {
        const segs = localGrid.get(cellKey(Mfloor(mx / 80), Mfloor(mz / 80)));
        if (segs) for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          if (segProj(mx, mz, s.ax, s.az, s.bx, s.bz)[3] < (s.w * 0.5 + 1.05) ** 2) return false;
        }
      }
      if (coll?.push) { _probe.x = mx; _probe.z = mz; if (coll.push(_probe, 0.55)) return false; }
      return true;
    };

    for (let i = 0; i < _nearLights.length && activeHeadCount < MAX_HEADS; i++) {
      const L = _nearLights[i][1];
      // 한 번에 몇 곳만 다시 배치하고 나머지는 다음 갱신(0.25초 뒤)으로 미뤄 프레임 끊김을 막는다.
      if ((!L[5] || L[8] !== commitTag) && budget-- > 0) {
        L[5] = placeIntersectionHeads(L[0], L[1], Matan2(L[2], L[3]), L[7] || 12, (L[6] & SIGNAL_FLAG.MAJOR_4WAY) !== 0, clearPole, L[5] || []);
        L[8] = commitTag;
      }
      const hs = L[5];
      if (!hs?.length) continue;
      for (let hi = 0; hi < hs.length && activeHeadCount < MAX_HEADS; hi++) {
        const [ax, mx, mz, yaw] = hs[hi], gh = heightAt(mx, mz);
        const sw = coll?.sidewalkAt?.(mx, mz), my = (sw > -1e8 && Mabs(sw - gh) < 2.2) ? sw : gh;
        const h = activeHeadCount++;
        headL[h] = L; headA[h] = ax;
        // [BLDG-B] outside Seoul (no Seoul chunk here) the plate shows the OSM name of the crossing way (korea-stream roadNamesAt) or
        // nothing: the fallback below picks the nearest of the 64 Seoul arterials at any distance, and its fixed cell can hold a name
        // drawn earlier in Seoul (gpu-a 1213-t: Daegu Beomeo showed 남부순환로, Gwangju Sangmu 관악로28길)
        const reg = !manifest.chunks?.[`${Mfloor(mx / CHUNK_SIZE)},${Mfloor(mz / CHUNK_SIZE)}`];
        const rn = reg ? pickRoadName(streamer?.korea?.roadNamesAt?.(mx, mz) || null, mx, mz, yaw) : roadNames ? pickRoadName(rnAt(mx, mz), mx, mz, yaw) : null;
        let hide = false;
        if (rn) {
          const nums = !reg && rnAt(mx, mz).numbers ? signNumbers(rn) : null;
          rnHead[h] = { ko: rn.ko, en: rn.en, nums, key: rn.ko + (nums ? '|' + nums.join('|') : '') };
          headSign[h] = 255; if (reg) rnReg = true;
        } else if (reg) {
          rnHead[h] = null; headSign[h] = 255; hide = true;
        } else {
          rnHead[h] = null;
          const si = pickRoadSignIdx(mx, mz, yaw, roadSigns);
          headSign[h] = si; signCells[h * 2] = si & 3; signCells[h * 2 + 1] = si >> 2;
        }
        const p4 = h * 4; headPose[p4] = mx; headPose[p4 + 1] = my; headPose[p4 + 2] = mz; headPose[p4 + 3] = yaw;
        setM(poleMesh, h, mx, my, mz, 0, yaw);
        headHide[h] = hide ? 1 : 0;
        signMesh.setMatrixAt(h, hide ? _plM.makeScale(0, 0, 0) : _m4);
        if (glbSignalReady) lampMesh.setMatrixAt(h, _m4);
        else for (let b = 0, cY = Mcos(yaw), sY = Msin(yaw); b < 3; b++) { const lx = 1.95 + b * 0.4; setM(lampMesh, h * 3 + b, mx + lx * cY - 0.16 * sY, my + 5.45, mz - lx * sY - 0.16 * cY, 0, yaw); }
      }
    }
    lastLightCommit = budget < 0 ? -3 : commitTag;
    plateN = 0;
    if (ixGrid) for (let h = 0, last = null; h < activeHeadCount && plateN < 48; h++) {
      const L = headL[h];
      if (L === last) continue;
      last = L;
      const r = ixAt(L[0], L[1]);
      if (!r) continue;
      const i = activeHeadCount + plateN++, p4 = h * 4;
      rnHead[i] = { ko: r[0], en: r[1], nums: false, key: 'X|' + r[0] };
      setM(poleMesh, h, headPose[p4], headPose[p4 + 1], headPose[p4 + 2], 0, headPose[p4 + 3]);
      signMesh.setMatrixAt(i, _plM.multiplyMatrices(_m4, _plT));
    }
    if (roadNames || plateN || rnReg) { assignRoadCells(); if (rnMore) lastLightCommit = -3; }
    poleMesh.count = activeHeadCount; signMesh.count = activeHeadCount + plateN; lampMesh.count = glbSignalReady ? activeHeadCount : activeHeadCount * 3;
    poleMesh.instanceMatrix.needsUpdate = lampMesh.instanceMatrix.needsUpdate = signMesh.instanceMatrix.needsUpdate = signCellAttr.needsUpdate = true;
  }

  function updateLightColors() {
    if (!activeHeadCount) return;
    const nt = uNight.value;
    lastLightNight = nt;
    for (let i = 0; i < activeHeadCount; i++) {
      const ph = signalPhaseState(headL[i], simTime, headA[i], _sigOut);
      if (glbSignalReady) lampMesh.setColorAt(i, _sigCol.setRGB(ph.veh, ph.ped, nt));
      else {
        const c = ph.veh < 0.45 ? 0 : ph.veh < 0.65 ? 1 : 2;
        for (let b = 0; b < 3; b++) lampMesh.setColorAt(i * 3 + b, _bulbs[c === 2 - b ? b + 1 : 0]);
      }
    }
    lampMesh.instanceColor.needsUpdate = true;
  }

  function writeInstanceMatrix(ag) {
    const im = ag.im, m = ag.motion;
    if (!ag.active) { m[12] = m[13] = NaN; return setM(im, ag.slot, 0, -9999, 0, 0, 0, _zeroScale); }
    const p = m[10] + ag.bp;
    if (p === m[12] && m[9] === m[13] && ag.br === ag._br) { const o = ag.slot * 16 + 12, a = im.instanceMatrix.array; a[o] = m[4]; a[o + 1] = m[5]; a[o + 2] = m[6]; return; }
    m[12] = p; m[13] = m[9]; ag._br = ag.br; setM(im, ag.slot, m[4], m[5], m[6], p, m[9], _scale, ag.br);
  }

  function initSpawn(px, pz) {
    refreshViaducts(px, pz, 1);
    anyView = true;
    for (let i = 0; i < agents.length; i++) spawnAgent(agents[i], px, pz, i + 1);
    anyView = false; tpFresh = 2;
    for (const im of meshList) im.instanceMatrix.needsUpdate = true;
    lastLightPx = px; lastLightPz = pz;
    refreshNearbyLights(px, pz, 24); updateLightColors();
  }

  function nearestBus(pos, maxDist = 200) {
    let best = null, bd = maxDist;
    for (const ag of agents) if (ag.active && ag.isBus) {
      const d = Mhypot(ag.motion[4] - pos.x, ag.motion[6] - pos.z);
      if (d < bd) { bd = d; best = { agent: ag, dist: d, lineNo: ag.lineNo, lineName: ag.lineName, showNo: shNo(ag), showName: shName(ag), headwayMin: ag.headwayMin }; }
    }
    return best;
  }

  const T = TM.toast || {};
  function toggleBusRide(forceOff = false) {
    if (!st) return false;
    if (ridingAgent) {
      const ag = ridingAgent, m = ag.motion; ridingAgent = null; ag.kro = null;
      const gx = m[4] - m[8] * 2.5, gz = m[6] + m[7] * 2.5;
      st.pos.set(gx, ag.edge?.ys ? m[5] : surfY(ag.edge, gx, gz, m[5], m[7], m[8]), gz); st.vy = 0; st.onGround = true;
      onRideChange?.(false); if (!forceOff) onToast?.(fmt(T.alight, { no: shNo(ag) }));
      return false;
    }
    if (forceOff || st.mode !== 'walk') return false;
    const hit = nearestBus(st.pos, 16);
    if (!hit) { const far = nearestBus(st.pos, 600); onToast?.(far ? fmt(T.near, { no: far.showNo, name: far.showName, dist: Mround(far.dist), hw: far.headwayMin }) : T.none); return false; }
    ridingAgent = hit.agent; ridingAgent.kro = ridingAgent.edge?.kr ? krR[ridingAgent.krt] || null : null; onRideChange?.(true); onToast?.(fmt(T.board, { no: shNo(ridingAgent), name: shName(ridingAgent) }));
    return true;
  }



  // 앞을 막는 것들(다른 차, 보행자, 플레이어, 플레이어 차)을 10m 격자에 넣고, 차마다 진행 방향 부채꼴 안만 본다.
  // 장애물 격자 키는 Smi(작은 정수) 범위로 접는다: i * 100003 + j는 서울 밖에서 2^30을 넘어 조회마다 숫자 상자를 만들었다.
  // 327 km마다 같은 칸이 되지만, 쓰는 곳마다 실제 거리로 다시 거르므로 결과는 같다.
  const OB = 10, obGrid = new Map(), obPool = [], obKey = (i, j) => ((i & 0x7fff) << 15) | (j & 0x7fff);
  let obN = 0, pursueX = 0, pursueZ = 0;
  function addOb(x, y, z, r, kind, ref, vx = 0, vz = 0) {
    const o = obPool[obN] ||= { x: 0, y: 0, z: 0, r: 0, kind: 0, ref: null, vx: 0, vz: 0 };
    obN++; o.x = x; o.y = y; o.z = z; o.r = r; o.kind = kind; o.ref = ref; o.vx = vx; o.vz = vz;
    const k = obKey(Mfloor(x / OB), Mfloor(z / OB));
    let a = obGrid.get(k); if (!a) obGrid.set(k, a = []); a.push(o);
  }
  // kind: 0 AI 차, 1 차도 위 보행자, 2 걷는 플레이어, 3 플레이어 차, 4 인도 위 보행자(차를 막지 않는다)
  // 같은 쪽으로 가는 플레이어 차보다 이 차가 앞서 있으면(합류,나란히 달리다 앞선 차) 플레이어 차 때문에 서지 않는다(서로 기다리는 교착 방지).
  const aheadOfPlayer = (x, z, tx, tz) => { const c = st?.car; if (!c) return false; const fx = -Msin(c.yaw), fz = -Mcos(c.yaw); return fx * tx + fz * tz > 0.3 && (x - c.pos.x) * fx + (z - c.pos.z) * fz > 0; };
  function aheadLimit(ag, sp) {
    const m = ag.motion, x = m[4], z = m[6], y = m[5], tx = m[7], tz = m[8], look = Mmin(30, 7 + m[1] * 1.25 + ag.len * 0.5);
    const cx = Mfloor((x + tx * look * 0.5) / OB), cz = Mfloor((z + tz * look * 0.5) / OB), rr = look > 14 ? 2 : 1;
    let who = -1, whoV = 0;
    for (let gx = cx - rr; gx <= cx + rr; gx++) for (let gz = cz - rr; gz <= cz + rr; gz++) {
      const arr = obGrid.get(obKey(gx, gz));
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const o = arr[i];
        if (o.ref === ag || o.kind > 3 || Mabs(o.y - y) > 3.5) continue;
        const dx = o.x - x, dz = o.z - z;
        let along = dx * tx + dz * tz;
        const lat = Mabs(dx * tz - dz * tx);
        // 플레이어 차는 원(반지름 2.2)이 아니라 차체 직사각형을 이 차 진행 방향에 비춰 본 반폭,반길이로 잰다(옆에 나란히 선 내 차를 앞길 막는 차로 보고 서로 기다렸다).
        let pR = o.r, pL = o.r;
        if (o.kind === 3) { const pf = -Msin(st.car.yaw), pz = -Mcos(st.car.yaw), cs = Mabs(pf * tx + pz * tz), sn = Mabs(pf * tz - pz * tx); pR = sn * PCB.len * 0.5 + cs * PCB.wid * 0.5; pL = cs * PCB.len * 0.5 + sn * PCB.wid * 0.5; }
        const lim = ag.wid * 0.5 + (o.kind === 0 ? o.ref.wid * 0.5 + 0.35 : o.kind === 3 ? pR + 0.35 : o.r + 0.55);
        // 나란히 겹친 두 차(합류 직후)는 번호 큰 쪽이 서서 떨어진다. 교차로 노드에서 겹치면 다음 간선에 먼저 올라선 차가 간다.
        if (along <= 0.3) { const oe = o.ref?.edge; if (o.kind || along < -0.3 || lat > lim || o.ref.motion[7] * tx + o.ref.motion[8] * tz < 0.5 || (oe && oe !== ag.edge ? oe.v === ag.edge.u : ag.slot < o.ref.slot)) continue; along = 0.31; }
        if (along > look + o.r + 8) continue;
        if (o.kind === 0) {
          const om = o.ref.motion, ox = om[7], oz = om[8], dot = ox * tx + oz * tz, cr = tx * oz - tz * ox;
          // 마주 오는 차는 옆으로 비켜 있으면 무시하고, 차체가 겹칠 만큼 붙어 오면 선다(서로 뚫고 지나가지 않는다).
          if (dot < -0.5 && lat > (ag.wid + o.ref.wid) * 0.5 - 0.4) continue;
          // 교차,합류하는 차: 교차로에 먼저 들어간 차가 우선(들어간 순서는 하나로 정해져 서로 기다리는 고리가 생기지 않는다).
          // 둘 다 밖이면 만나는 점에 먼저 닿는 차, 같으면 번호 작은 차. 우선이면 무시, 아니면 그 점 앞에서 선다.
          if (dot < 0.92 && Mabs(cr) > 0.3) {
            const a = (dx * oz - dz * ox) / cr, b = (dx * tz - dz * tx) / cr, bt = ag.bt ?? 1e9, obt = o.ref.bt ?? 1e9;
            if (b < -o.ref.len * 0.5 - ag.wid || a > look + 4 || a < -ag.len) continue;
            const ta = a / Mmax(m[1], 1), tb = b / Mmax(om[1], 1);
            if (b > -ag.wid && (bt !== obt ? bt < obt : ta < tb - 0.3 || (Mabs(ta - tb) <= 0.3 && ag.slot < o.ref.slot))) continue;
            along = Mmax(0.31, a);
          } else if (along > look + o.r) continue;
          else if (lat > lim) {
            // 차도가 좁아져 두 차로가 합쳐지면 현재 옆 차로인 앞차도 미리 따라간다.
            // 왕십리에서 앞차 옆까지 가속한 뒤 차로 수가 줄며 멈춘 배달차 위로 미끄러졌다.
            if (dot < .92 || o.ref.edge !== ag.edge || ag.lane === o.ref.lane || ag.swT > 0 ||
                Mabs(laneOffset(ag.edge, ag.lane, ag.wid, om[0]) - o.ref.lo) > lim) continue;
          }
        } else if (lat > lim || along > look + o.r || o.kind === 3 && (-Msin(st.car.yaw) * tx - Mcos(st.car.yaw) * tz < -0.5 && lat > (ag.wid + PCB.wid) * 0.5 - 0.4 || aheadOfPlayer(x, z, tx, tz) || ag.blockT > 5 && lat > ag.wid * 0.5 + 1.3)) continue;
        // (마주 오는 플레이어 차가 옆 차로로 비켜 있으면 막힌 것으로 보지 않는다: 서서 기다리다 그쪽으로 비켜 가며 들이받았다.)
        // (플레이어 차 때문에 5초 넘게 섰는데 그 차가 내 앞길 정면이 아니라 옆으로 비켜 있으면 붙어서 지나간다. 서로 기다리는 고리를 푼다.)
        // [BLDG-B] tighter standing gap in a congestion zone at rush hour (regional.js JAM_GAP)
        const gap = along - ag.len * 0.5 - (o.kind === 0 ? o.ref.len * 0.5 : o.kind === 3 ? pL : o.r) - 1.6 + (jamK ? jamK * RX.JAM_GAP : 0);
        const lim2 = gap <= 0 ? 0 : Mmin(sp, gap * (o.kind === 0 ? 1.15 : 0.9));
        if (lim2 < sp) {
          sp = lim2; who = o.kind; ag._wr = o.ref;
          whoV = o.kind === 0 ? (o.ref.motion[2] > 0 ? 0 : 9) : o.kind === 1 ? (o.ref.kdT > 0 ? 0 : 9) : o.kind === 3 ? Mabs(st?.car?.speed || 0) : 0;
          if (o.kind === 3) ag._whoH = -Msin(st.car.yaw) * tx - Mcos(st.car.yaw) * tz < -0.5; // 플레이어 차와 마주 봄
        }
      }
    }
    ag._who = who; ag._whoV = whoV;
    return sp;
  }

  // 정지선: 교차로 끝 노드에서 (가장 넓은 팔 반폭 + 횡단보도 7m) 앞. 시작점부터 이미 교차로 안인 간선(큰 교차로 내부)은 서지 않는다.
  const stopRem = e => e.sr ??= nodes[e.v][3].reduce((r, id) => Mmax(r, edges[id].w * 0.5), e.w * 0.5) + 7;
  // [BLDG-B] kept per edge (ibL, ibR: the light and its radius it was worked out for; per frame for every car near a signal before)
  const inBox = e => { const L = lights[e.el]; if (!L) return true; if (e.ibL !== L || e.ibR !== L[7]) { e.ibL = L; e.ibR = L[7]; e.ib = Mhypot(e.pts[0] - L[0], e.pts[1] - L[1]) < Mmax(10, L[7] * 0.6); } return e.ib; };
  // d: 정지선까지 남은 거리(앞 범퍼). 빨강,노랑이면 서되, 6m/s² 넘게 밟아야 하면(딜레마 구간) 그대로 지나간다.
  // 정지 신호: 황색은 6m/s² 안에 설 수 있을 때만 서고(딜레마 구간은 지나감), 적색은 12m/s² 급제동까지 써서 선다.
  // 좌회전 화살표가 있는 교차로는 직진 신호에 좌회전 차가, 좌회전 화살표에 직진 차가 기다린다(비보호 좌회전 없음). turn -1은 회전 모름.
  const redCap = (sp, d, L, ea, v, turn = -1) => {
    if (!(d > -1 && d < 60)) return sp;
    const s = signalPhaseState(L, simTime, ea, _sigOut).veh, arrow = turn >= 0 && turn !== 2 && (L[6] ?? 1) & 1;
    return (s >= 0.45 || arrow && (turn === 1 ? s === 0 : s === 0.25)) && d > v * v / (s > 0.9 ? 24 : 12) - 1 ? Mmin(sp, d < 0.5 ? 0 : Msqrt(5 * d)) : sp;
  };
  // 꼬리 물기 금지: 정지선 너머 교차로 출구 쪽에 서 있는 차가 차 한 대 길이 안에 있으면 초록이어도 정지선에서 기다린다.
  const boxFull = (ag, from, to) => {
    const m = ag.motion, tx = m[7], tz = m[8];
    for (let d = from; d <= to; d += OB) {
      const arr = obGrid.get(obKey(Mfloor((m[4] + tx * d) / OB), Mfloor((m[6] + tz * d) / OB)));
      if (arr) for (const o of arr) if (o.kind === 0 && o.ref !== ag && o.ref.motion[1] < 2 && o.ref.motion[7] * tx + o.ref.motion[8] * tz > 0.7) {
        const dx = o.x - m[4], dz = o.z - m[6], al = dx * tx + dz * tz;
        if (al > from && al < to && Mabs(dx * tz - dz * tx) < 2) return true;
      }
    }
    return false;
  };
  // 보행자 NPC: 신호 교차로,횡단보도 근처에서 건너는 방향의 보행등이 초록일 때만 건넌다.
  // [BLDG-B] the light of a crossing: the nearest one whose reach ((L[7] || 12) + 18 m) covers the crossing middle. It took the first
  // in the list (sorted by distance from the player), which near dense junctions could be the next junction's light
  const pedLight = (x, z) => {
    let best = null, bd = Infinity;
    for (let k = 0; k < _nearLights.length; k++) { const L = _nearLights[k][1], d = (L[0] - x) ** 2 + (L[1] - z) ** 2; if (d < ((L[7] || 12) + 18) ** 2 && d < bd) { bd = d; best = L; } }
    return best;
  };
  // [BLDG-B] ahead (s, default 0): the state that many seconds on; steady: only a steady walk light counts, not a flashing one
  // (phaseFlash). The citizens start a crossing only on pedGo(.., 0, 1) and pedGo(.., .5, 1): flashing stretches last
  // 2.5 s or more, so the walk light is then on for all of the next .5 s (public/npc/npc.js, tests/ped-walk-steady.mjs)
  const pedGo = (x, z, dx, dz, ahead = 0, steady = 0) => {
    const L = pedLight(x, z);
    return !L || signalPhaseState(L, simTime + ahead, Mabs(dx * L[2] + dz * L[3]) >= 0.65 * Mhypot(dx, dz) ? 0 : 1, _sigOut).ped > 0.9 && !(steady && phaseFlash);
  };
  // 빈 택시: 앞 오른쪽 인도에서 손 흔드는 시민을 보면 깜빡이 켜고 연석에 붙여 서고, 그 사람이 걸어와 타면 떠난다.
  function hail(ag, e, sp, dt) {
    const m = ag.motion, h = ag.hl, x = m[4], z = m[6], tx = m[7], tz = m[8];
    if (!h) {
      if ((ag.hc = (ag.hc || 0) - dt) > 0 || e.ys || m[1] < 3 || e.L - m[0] < 45) return sp;
      ag.hc = 2;
      // 택배,배달 트럭과 오토바이: 가끔 길가에 비상등 켜고 20~40초 세워 둔다(뒤차는 옆으로 비켜 간다).
      if (ag.kind !== 'taxi') { if (e.L - m[0] > 75 && hashSeed(ag.slot * 13, Mfloor(simTime / 2)) < 0.06) ag.hl = { a: null, s: m[0] + 25, t: 0 }; return sp; }
      const c0 = laneRight(e, m[0] + 26) + 2, gx = Mfloor((x + tx * 26 - tz * c0) / OB), gz = Mfloor((z + tz * 26 + tx * c0) / OB);
      for (let i = 0; i < 9; i++) for (const o of obGrid.get(obKey(gx + i % 3 - 1, gz + ((i / 3) | 0) - 1)) || []) {
        const a = o.ref, dx = o.x - x, dz = o.z - z, al = dx * tx + dz * tz, lat = dz * tx - dx * tz, cr = laneRight(e, m[0] + al);
        if (o.kind === 4 && a?.isCrowd && !a.ab && !a.st && al > 16 && al < 36 && m[0] + al < e.L - 25 && lat > cr && lat < cr + 5 && hashSeed(ag.slot, Mfloor(simTime)) < 0.4) {
          ag.hl = { a, s: m[0] + al, t: 0 }; a.wv = 3; return sp;
        }
      }
      return sp;
    }
    const a = h.a, d = h.s - m[0];
    if (!a) {
      if (d > 0.5) return ag.sig = 2, Mmin(sp, Mmax(1.2, Msqrt(3 * d)));
      if (m[1] > 0.3) return 0;
      m[2] = 20 + hashSeed(ag.slot, e.id) * 20; ag.sig = 3; ag.hl = null; ag.hc = 90; return 0;
    }
    if (a.ab || d < -4 || (h.t += m[1] < 0.3 ? dt : 0) > 12) { dropHail(ag); ag.hc = 30; return sp; }
    ag.sig = 2;
    if (d > 0.5) return Mmin(sp, Mmax(1.2, Msqrt(3 * d)));
    if (!a.st) a.st = { x: x - tz * (ag.wid * 0.5 + 0.7), z: z + tx * (ag.wid * 0.5 + 0.7), y: a.y, yaw: 0, s: 1, tx: 1 }, a.wt = 10;
    if (Mhypot(a.x - a.st.x, a.z - a.st.z) < 0.5) { a.ab = 1; a.wt = 0; a.st = 0; h.t = 11; }
    return 0;
  }
  // 옆 차로가 비었을 때만 차로를 바꾼다(옆이나 바로 앞뒤에 같은 방향 차가 있으면 깜빡이만 켜고 기다린다).
  // 좌회전은 1차로, 우회전은 끝 차로에서. 직진할 길이 없는 T자 교차로는 왼쪽 절반이 좌회전, 오른쪽 절반이 우회전 차로.
  function laneFits(e, t, lane, n) {
    if (!t || n < 2) return true;
    let st = 0, ot = 0;
    for (const id of nodes[e.v]?.[3] || []) { const c = edges[id], k = c.v !== e.u && turnOf(e, c); if (k === 0) st = 1; else if (k && k !== t) ot = 1; }
    // 꺾이는 길밖에 없으면(도로가 굽은 곳) 모든 차로가 그쪽으로 간다.
    if (!st && !ot) return true;
    return t === 1 ? lane < (st ? 0.5 : n / 2) : lane > (st ? n - 1.5 : n / 2 - 1);
  }
  const PCB = { len: 4.8, wid: 2 };
  // 비켜 갈 쪽(왼쪽 1~6 m, 앞 45 m)에 마주 오는 차(플레이어 차 포함)가 없나
  function oncomingFree(ag) {
    const m = ag.motion, x = m[4], z = m[6], tx = m[7], tz = m[8];
    for (let d = 0; d <= 40; d += OB) for (const o of obGrid.get(obKey(Mfloor((x + tx * d) / OB), Mfloor((z + tz * d) / OB))) || []) {
      if (o.kind === 3 ? -Msin(st.car.yaw) * tx - Mcos(st.car.yaw) * tz > -0.5 : o.kind !== 0 || o.ref === ag || o.ref.motion[7] * tx + o.ref.motion[8] * tz > -0.5) continue;
      const dx = o.x - x, dz = o.z - z, a = dx * tx + dz * tz, l = dz * tx - dx * tz;
      if (a > 0 && a < 45 && l < -1 && l > -6) return false;
    }
    return true;
  }
  function laneFree(ag, e, lane) {
    const m = ag.motion, x = m[4], z = m[6], tx = m[7], tz = m[8], t = laneOffset(e, lane, ag.wid, m[0]) - ag.lo;
    for (let i = 0; i < 9; i++) for (const o of obGrid.get(obKey(Mfloor(x / OB) + i % 3 - 1, Mfloor(z / OB) + ((i / 3) | 0) - 1)) || []) {
      // 플레이어 차(kind 3)도 본다: 자동 주행으로 나란히 달리는 플레이어 차로 밀고 들어오지 않게
      const q = o.kind === 3 ? PCB : o.kind ? null : o.ref;
      if (!q || q === ag || !o.kind && q.motion[7] * tx + q.motion[8] * tz < 0.7) continue;
      const dx = o.x - x, dz = o.z - z;
      if (Mabs(dx * tx + dz * tz) < (ag.len + q.len) * 0.5 + 2.5 && Mabs(dz * tx - dx * tz - t) < (ag.wid + q.wid) * 0.5 + 0.2) return false;
    }
    return true;
  }
  function advanceAgentSpeed(ag, e, dt) {
    const m = ag.motion;
    let sp = ag.pursuit ? 23 : ag.sr ? 17 : ag.maxSpeed;
    // [BLDG-B] coaches keep their 22 m/s for expressways (c 0); on city roads (terminal loops) 14 m/s
    if (ag.hw && e.c) sp = Mmin(sp, 14);
    if (e.ring) sp = Mmin(sp, ringSpeed(e));
    // [BLDG-B] rush hour congestion near the big regional junctions (jamL by hour, e.jw by place; traffic-ext/regional.js jamSpeed)
    jamK = e.jw && jamL && !ag.pursuit && !ag.sr ? e.jw * jamL : 0;
    if (jamK) sp = RX.jamSpeed(sp, jamK);
    if (e.kr && e.c <= 2 && tolls?.active && !ag.pursuit && !ag.sr && !ag.emg) sp = tolls.limit(sp, m);
    // [BLDG-B] rain and snow: 20/100 slower (traffic-ext/regional.js wetSpeed, Road Traffic Act rule 19)
    if (wetK < 1 && !ag.pursuit && !ag.sr && !ag.emg && !ag.police) sp *= wetK;
    if (!ag.pursuit && !ag.sr && !ag.emg && !ag.police && schoolZone(e)) sp = Mmin(sp, SZ_V);
    const sS = ag.isBus ? e.stopS : ag.hw && !ag.ic ? e.ts : 0;
    if (sS > 0 && m[3] <= 0) {
      const s = sS - m[0];
      if (s >= 0 && s < 18) { if (s < 1.8) { m[2] = e.kr && RX ? (ag.hw && TB ? TB.dwell(ag, e, simTime) : RX.busDwell(ag, e)) : 3; m[3] = e.kr ? m[2] + 4 : 28; m[1] = sp = 0; if (ag === ridingAgent) onToast?.(fmt(T.stop, { stop: e.sn, no: shNo(ag) })); } else sp = Mmin(sp, Mmax(2.5, s * 0.6)); }
    }
    // 교차로 회전: 다음 간선을 미리 골라 꺾이는 각도만큼 진입 전에 줄인다(직진 18, 직각 5m/s).
    const rem = e.L - m[0], hl = ag.len * 0.5, v = m[1];
    // 다음 길은 150m 앞에서 미리 골라(회전 차로로 옮길 거리 확보) 깜빡이와 차로 변경을 일찍 시작한다.
    if (!ag.pursuit && ag.nf !== e && rem < 150) { ag.nf = e; ag.nx = ag.n2e === e && ag.n2 ? ag.n2 : chooseNextEdge(ag, e); ag.n2 = ag.nx?.L < 30 ? chooseNextEdge(ag, ag.nx) : null; ag.n2e = ag.nx; ag.turn = turnOf(e, ag.nx); }
    // 정지선 12m 앞까지 회전 차로(좌회전 1차로, 우회전 끝 차로)에 못 들어갔으면 지금 차로에서 갈 수 있는 길로 바꾼다.
    if (ag.turn && rem < 12 && ag.rc !== e && ag.nf === e && ag.nx?.v !== e.u && !ag.pursuit && !ag.sr) {
      ag.rc = e;
      const n = laneCount(e);
      if (!laneFits(e, ag.turn, ag.lane, n)) { const alt = chooseNextEdge(ag, e, c => laneFits(e, turnOf(e, c), ag.lane, n)); if (alt) ag.nx = alt, ag.n2 = alt.L < 30 ? chooseNextEdge(ag, alt) : null, ag.n2e = alt, ag.turn = turnOf(e, alt); }
    }
    if (rem < 60 && !ag.pursuit) {
      if (!e.ring && ag.nx?.ring) {
        const vc = circulating.has(e.v) ? 0 : ringSpeed(ag.nx);
        sp = Mmin(sp, Msqrt(vc * vc + 5 * Mmax(0, rem - hl - 1)));
      }
      if (ag.nx) { const vc = 5 + 13 * Mmax(0, e.dx1 * ag.nx.dx0 + e.dz1 * ag.nx.dz0) ** 3; sp = Mmin(sp, Msqrt(vc * vc + 5 * Mmax(0, rem - 3))); }
      // 다음 길 입구에 다른 차 꽁무니가 걸려 있으면(합류 지점) 들어가지 않고 이 길 끝에서 기다린다(차가 겹쳐 쌓이지 않음).
      if (ag.nx && entS.get(entryKey(ag.nx, ag.nx.ys && ag.nx.ow ? pickLane(ag, ag.nx, 1) : 0)) < hl + 1) sp = Mmin(sp, Msqrt(3 * Mmax(0, rem - hl - 0.5)));
    }
    // 교차로를 빠져나가면(신호 중심에서 멀어지면) 진입 순번을 지운다.
    // 회전할 쪽 차로로 미리 옮긴다: 깜빡이를 1.2초 켠 뒤 한 차로씩. 회전 35m 앞부터 회전 쪽 깜빡이.
    ag.sig = 0;
    if (!ag.pursuit) {
      // 사이렌 켠 긴급차가 뒤에서 오면 맨 오른쪽 차로로 비키고, 이미 거기면 천천히 간다.
      const n = laneCount(e), y = !ag.sr && sirs.length > 0 && sirs.some(o => { const q = o.motion, dx = m[4] - q[4], dz = m[6] - q[6], al = dx * q[7] + dz * q[8]; return o !== ag && al > 2 && al < 50 && Mabs(dx * q[8] - dz * q[7]) < 7 && m[7] * q[7] + m[8] * q[8] > 0.6; }), o = ag._who === 0 && ag._wr, om = o && o.motion;
      // 앞차가 한참 느리거나(버스, 쓰레기차) 길가에 서 있으면 2초 뒤 옆 차로로 앞지른다.
      ag.otT = o && !ag.turn && n > 1 && rem > 50 && o.lane === ag.lane && (om[2] > 0 || om[1] > 1 && om[1] < ag.maxSpeed * 0.55) ? ag.otT + dt : Mmax(0, ag.otT - dt * 0.5);
      if (ag.otT > 2 && ag.otE !== e) ag.otE = e, ag.otL = ag.lane > 0 ? ag.lane - 1 : ag.lane + 1, ag.otT = 0;
      if (ag.otE === e && (ag.turn || ag.lane === ag.otL || rem < 30)) ag.otE = null;
      let want = y ? n - 1 : ag.turn === 2 ? n - 1 : ag.turn === 1 ? 0 : ag.isBus || ag.kind === 'truck' || ag.fz ? n - 1 : ag.otE === e ? ag.otL : ag.lane;
      if (e.rw) want = RW.want(ag, e, m[0], want);
      if (y && ag.lane === n - 1 && n > 1) sp = Mmin(sp, 5);
      if (want !== ag.lane && rem > 12 && ag.lane % 1 === 0) { ag.sig = want > ag.lane ? 2 : 1; if ((ag.sigT += dt) > 1.2 && laneFree(ag, e, ag.lane + (want > ag.lane ? 1 : -1))) ag.lane += want > ag.lane ? 1 : -1, ag.sigT = 0; }
      else { ag.sigT = 0; if (rem < 35 && ag.turn) ag.sig = ag.turn; }
    }
    if (m[0] < 8 && ag.pt) ag.sig = ag.pt;
    if (ag.bx >= 0) { const L = lights[ag.bx]; if (!L || Mhypot(m[4] - L[0], m[6] - L[1]) > Mmax(26, L[7] + 10)) ag.bx = -1, ag.bt = 1e9; }
    if (!ag.pursuit) {
      // 이 간선 끝의 신호, 또는 짧은 간선이라 정지선이 다음 간선(30m 안 짧은 간선 뒤면 그다음 간선)에 걸린 신호
      for (let pass = 0; pass < 3; pass++) { const x = pass ? (rem < 60 ? pass > 1 ? ag.nx && ag.n2 : ag.nx : null) : e, base = pass ? e.L + (pass > 1 && x ? ag.nx.L : 0) : 0; if (x && x.el >= 0 && !inBox(x)) {
        const d = base + x.L - stopRem(x) - m[0] - hl, sp0 = sp;
        if (!base && d < 0 && ag.bx !== x.el) { ag.bx = x.el; ag.bt = simTime + ag.slot * 1e-4; }
        // 적신호 우회전: 정지선에서 완전히 선 뒤 1.5초, 우회전할 길의 횡단보도가 보행 신호가 아니면 간다.
        const nd = nodes[e.v], n = ag.nx, rt = !base && ag.turn === 2 && n && d < 3 && (v > 0.3 ? (ag.rtW = 0) : (ag.rtW += dt) > 1.5) && !pedGo(nd[0], nd[1], -n.dz0, n.dx0);
        if (!rt) { const c = redCap(sp, d, lights[x.el], x.ea, v, base || ag.nx?.v === e.u ? -1 : ag.turn); sp = ag.sr && c < sp ? Mmin(sp, 7) : c; }
        if (sp === sp0 && !ag.sr && d > -1 && d < 25 && boxFull(ag, d + hl + 2, d + hl + stopRem(x) * 2 + ag.len + 4)) sp = Mmin(sp, d < 0.5 ? 0 : Msqrt(5 * d));
      } }
      if (e.ms && !ag.sr) for (let k = 0; k < e.ms.length; k++) { const q = e.ms[k]; sp = redCap(sp, q[0] - 6.2 - m[0] - hl + 2.5, lights[q[1]], q[2], v); } // 구조 분해 없이(차마다 프레임마다 할당하지 않게)
    }
    // [BLDG-A] regional meal-time delivery bikes ('meal', V31) stop at the kerb like the Seoul delivery scooters
    if ((ag.kind === 'taxi' || ag.kind === 'truck' || ag.kind === 'delivery' || ag.kind === 'meal') && ag !== ridingAgent) sp = hail(ag, e, sp, dt);
    if (e.rw) sp = RW.speed(ag, e, m[0], sp, dt);
    if (ag.sch) sp = SR.speed(ag, e, m[0], sp, simTime);
    if (ag.ns && NS) sp = NS.speed(ag, e, m[0], sp, dt, simTime);
    if (ag !== ridingAgent) sp = aheadLimit(ag, sp);
    // 서 있던 차는 출발할 수 있게 돼도 0.5~1.1초 뒤에 움직인다(신호가 바뀌면 앞차부터 차례로 출발).
    if (m[1] < 0.3 && sp > 1 && !ag.sr && !ag.pursuit && (ag.rw = (ag.rw || 0) + dt) < 0.5 + (ag.slot % 4) * 0.2 + (jamK && ag._who === 0 ? jamK * RX.JAM_START : 0)) sp = 0; else if (m[1] >= 0.3) ag.rw = 0;
    // 멈춰 있는 장애물(사고 차, 쓰러진 사람, 서 있는 플레이어 차)은 안쪽(중앙선 쪽)으로 비켜 지나간다.
    ag.stuckT = sp < 0.5 && ag._who >= 0 && ag._whoV < 0.8 ? (ag.stuckT || 0) + dt : 0;
    // 플레이어 차(3)는 신호 대기 줄에 선 것일 수 있어 8초(자동 주행 중이면 비키지 않음, 마주 보고 섰으면 3초), 비켜 갈 반대쪽에 마주 오는 차가 있으면 기다린다.
    if (ag.stuckT > (ag._who === 2 ? 3 : ag._who === 3 ? (APM?.on && !ag._whoH ? 1e9 : ag._whoH ? 3 : 8) : 1.4) && ag.swT <= 0 && !ag.pursuit && oncomingFree(ag)) {
      ag.swT = 4.5;
      ag.stuckT = 0;
    }
    if (ag.swT > 0) {
      ag.swT -= dt;
      const out = Mabs(ag.lo - laneOffset(e, ag.lane, ag.wid, m[0])) > 1.6;
      sp = Mmin(Mmax(sp, ag._who >= 0 && ag._whoV < 0.8 ? (out ? 4 : 0.35) : sp), 7);
    }
    // 차끼리는 절대 겹치지 않는다. 오래 막힌 차(교착)는 플레이어에게서 멀면 다른 곳에 다시 나타난다.
    // 서로 막는 고리(막은 차도 차에 막혀 있음)는 번호 큰 차를 치우고, 그냥 오래 막힌 차는 멀리 있을 때만 치운다.
    ag.blockRecycle = 0;
    if (sp < 0.3 && ag._who === 0) {
      const w = ag._wr, d2 = (m[4] - pursueX) ** 2 + (m[6] - pursueZ) ** 2;
      // [BLDG-A] a loop through a car held by the junction box or entry gate (its blockT stays 0) is cleared after 90 s (over 1.5 of the longest signal cycle, CYCLE_DIAG 55 s)
      // even near the player: Seomyeon 02:00 had a car 53 m away waiting 383 s behind a bus that waited for the box that car was in
      if ((ag.blockT += dt) > 8 && (w?.blockT > 8 && (ag.slot > w.slot || w.blockT > ag.blockT + 4) || ag.blockT > 14 && d2 > 6400 || ag.blockT > 90 && w && w.motion[1] < 0.3)) ag.blockRecycle = ag.blockT > 45 ? 2 : 1;
    }
    else if (sp < 0.3 && ag._who >= 1) {
      ag.blockT += dt;
      // 사람이나 플레이어 때문에 서 있으면 경적
      if (ag.blockT > (ag._who === 1 ? 3.5 : 1.2) && ag.honkCd <= 0 && !ag.isBus) {
        ag.honkCd = 5 + (ag.slot % 4); honk(Mhypot(m[4] - pursueX, m[6] - pursueZ));
      }
    } else ag.blockT = 0;
    ag.brk = sp < m[1] - 0.4 || m[1] < 0.3;
    m[1] += (sp - m[1]) * Mmin(1, dt * (sp < m[1] ? 12 : 5.5));
    if (m[1] < 0.05 && sp === 0) m[1] = 0;
    m[0] += m[1] * dt;
  }

  function updateAgentPose(ag, near = false, dt = 0) {
    const m = ag.motion, e = ag.edge;
    // 멈춘 차: 지난 프레임에 자리,차로,방향,높이가 다 맞춰졌고 바뀐 입력이 없으면 그대로 둔다(신호 대기 줄의 차가 많다)
    if (dt && !m[1] && ag._pz === m[0] && ag._pE === e && ag._pL === ag.lane && ag._pH === ag.hl && ag._pN === ag.nx && ag._pC === e.crA && ag._pK === streamer?.committedCount && !ag.cv && !(ag.swT > 0) && !ag.bp && !ag.br) return;
    ag._pz = NaN;
    sampleEdgeAt(e, m, _sampleOut);
    if (near && !e.cr) curbOf(e);
    // 버스는 정류장 40m 앞부터 연석 쪽으로 붙어 선다.
    const sK = ag.isBus ? e.stopS : ag.hw && !ag.ic ? e.ts : 0, l0 = sK > 0 && m[0] > sK - 40 && m[0] < sK + 8 || ag.kb > simTime || ag.hl && ag.hl.s - m[0] < 40 ? Mmin(laneRight(e, m[0] - ag.len * 0.5), laneRight(e, m[0]), laneRight(e, m[0] + ag.len * 0.5)) - ag.wid * 0.5 - 0.3 : laneOffset(e, ag.lane, ag.wid, m[0]), lt = ag.swT > 0 ? Mmin(l0, Mmax(laneMin(e, ag.wid, m[0]), l0 - 2.8)) : l0;
    const lo0 = ag.lo;
    ag.lo = Number.isFinite(ag.lo) && dt && (!e.ys || e.ow) ? Mmax(lt - 1.2, Mmin(lt + 1.2, ag.lo)) : lt;
    if (dt) { const r = dt * (ag.swT > 0 ? 1.2 : Mmin(1.8, 0.3 + m[1] * 0.35)); ag.lo += Mmax(-r, Mmin(r, lt - ag.lo)); }
    { const lm = laneMin(e, ag.wid, m[0]), hm = laneRight(e, m[0]) - ag.wid * 0.5 - 0.3; if (lm <= hm) ag.lo = Mmax(lm, Mmin(hm, ag.lo)); }
    let tx = _sampleOut[2], tz = _sampleOut[3];
    const cx = _sampleOut[0], cz = _sampleOut[1];
    let lo = ag.lo;
    let x = cx - tz * lo, z = cz + tx * lo;
    // 교차로 회전: 진입 차로 R m 앞에서 나갈 차로 R m 뒤까지 2차 베지어 곡선으로 돈다(모서리에서 꺾이지 않음).
    const n = ag.nx;
    if (!ag.cv && dt && n && ag.nf === e && !e.ys && !n.ys) {
      const R = Mmin(9, e.L * 0.45, n.L * 0.45), dot = e.dx1 * n.dx0 + e.dz1 * n.dz0;
      if (R > 2 && dot < 0.97 && dot > -0.5 && e.L - m[0] < R) {
        laneP(ag, e, e.L - R, ag.lane); const ax = _lp[6], az = _lp[7];
        laneP(ag, n, R, pickLane(ag, n, 1)); const qx = _lp[6], qz = _lp[7], det = e.dx1 * n.dz0 - e.dz1 * n.dx0;
        const u = Mabs(det) > 0.05 ? ((qx - ax) * n.dz0 - (qz - az) * n.dx0) / det : -1, ok = u > 0 && u < 3 * R;
        ag.cv = [ax, az, ok ? ax + e.dx1 * u : (ax + qx) / 2, ok ? az + e.dz1 * u : (az + qz) / 2, qx, qz, R, 0];
      }
    }
    const cv = ag.cv;
    if (cv) {
      const t = cv[7] ? (cv[6] + m[0]) / (2 * cv[6]) : (m[0] - e.L + cv[6]) / (2 * cv[6]);
      if (t < 0 || t >= 1 || cv[7] && m[0] > cv[6]) ag.cv = null;
      else {
        const k = 1 - t, gx = k * (cv[2] - cv[0]) + t * (cv[4] - cv[2]), gz = k * (cv[3] - cv[1]) + t * (cv[5] - cv[3]), gl = Mhypot(gx, gz) || 1;
        x = k * k * cv[0] + 2 * t * k * cv[2] + t * t * cv[4]; z = k * k * cv[1] + 2 * t * k * cv[3] + t * t * cv[5];
        tx = gx / gl; tz = gz / gl; ag.lo = lt;
      }
    }
    m[4] = x; m[6] = z;
    // 꺾이는 점에서 차체 방향이 한 번에 돌지 않게 속도에 비례해 따라 돈다(유턴,재배치는 즉시).
    m[7] = tx; m[8] = tz;
    // 차로를 옮길 때는 옆으로 미끄러지지 않고 옮기는 쪽으로 차체를 튼다.
    const lv = dt && !cv && lo0 === lo0 ? Mmax(-2, Mmin(2, (ag.lo - lo0) / dt)) : 0, yw = Matan2(tx, tz) - Matan2(lv, Mmax(3, m[1])), dy = Matan2(Msin(yw - m[9]), Mcos(yw - m[9]));
    m[9] = dt && Mabs(dy) < 2 ? m[9] + dy * Mmin(1, dt * (2.5 + m[1] * 0.5)) : yw;
    let rise;
    if (e.ys) {
      // 고가 정점 높이(ys)는 선 데이터라 실제 상판과 1m 넘게 어긋나는 구간이 있다. 가까운 차는 상판 높이에 맞춘다.
      let y = _sampleOut[4];
      if (near && streamer?.deckHeightAt) { const dk = streamer.deckHeightAt(x, z, y, 2.8, tx, tz, 0); if (dk > -1e8 && Mabs(dk - y) < 2) y = dk; }
      m[5] = y; rise = _sampleOut[5] * 1.8;
    }
    else {
      const ax = x + tx * 1.8, az = z + tz * 1.8;
      if (sampleTerrainPair && !e.bridge && !((coll || streamer) && near)) {
        terrainPair[0] = x; terrainPair[1] = z; terrainPair[2] = ax; terrainPair[3] = az; sampleTerrainPair(terrainPair);
        const l = roadLift(e); terrainPair[0] += l; terrainPair[1] += l;
      } else {
        const ref = ag._u ? Infinity : (m[5] || Infinity);
        if (ag._u && (!streamer?.isChunkLoaded || streamer.isChunkLoaded(Mfloor(x / 500), Mfloor(z / 500)))) ag._u = false;
        // 250m 밖 차는 1m 움직일 때마다 노면을 다시 잰다(그 사이 높이 차는 수 cm, 화면에서 1화소 아래)
        if (dt && ag._fd && ag._hE === e && ag._hK === streamer?.committedCount && (x - ag._hx) ** 2 + (z - ag._hz) ** 2 < 1) { terrainPair[0] = ag._h0; terrainPair[1] = ag._h1; }
        else {
          terrainPair[0] = surfY(e, x, z, ref, tx, tz, cx, cz);
          terrainPair[1] = surfY(e, ax, az, terrainPair[0], tx, tz, cx + tx * 1.8, cz + tz * 1.8);
          ag._hE = e; ag._hK = streamer?.committedCount; ag._hx = x; ag._hz = z; ag._h0 = terrainPair[0]; ag._h1 = terrainPair[1];
        }
      }
      // 겹친 상판 사이에서 높이가 프레임마다 튀지 않게, 움직인 거리에 비례한 만큼만 따라간다.
      let y = terrainPair[0];
      if (dt && Number.isFinite(m[5])) { const mx = 0.25 + m[1] * dt * 0.4; y = m[5] + Mmax(-mx, Mmin(mx, y - m[5])); }
      m[5] = y; rise = terrainPair[1] - m[5];
    }
    rise = Mmax(-0.6, Mmin(0.6, rise));
    if (m[11] !== rise) { m[11] = rise; m[10] = -Matan2(rise, 1.8); }
    // 차체 기울기(가까운 차만): 제동하면 앞이 숙고 출발하면 뒤가 앉으며, 굽은 길에서는 바깥쪽으로 기운다.
    if (dt) {
      let w = m[9] - ag.py; w -= Mround(w / 6.2832) * 6.2832;
      const nr = near && !ag._fd, ax = nr && ag.pv === ag.pv ? (m[1] - ag.pv) / dt : 0, k = Mmin(1, dt * 6);
      w = nr && w === w ? m[1] * w / dt : 0; ag.pv = m[1]; ag.py = m[9];
      ag.sa += (Mmax(-0.5, Mmin(0.5, w * (ag.im.wB || 2.7) / Mmax(4, m[1] * m[1]))) - ag.sa) * k;
      ag.bp += (Mmax(-0.03, Mmin(0.03, -ax * 0.005)) - ag.bp) * k; ag.br += (Mmax(-0.035, Mmin(0.035, w * 0.008)) - ag.br) * k;
      if (Mabs(ag.bp) < 1e-4) ag.bp = 0; if (Mabs(ag.br) < 1e-4) ag.br = 0;
    }
    writeInstanceMatrix(ag);
    if (dt && !m[1] && !ag.cv && Mabs(lt - ag.lo) < 1e-4 && Mabs(dy) < 1e-4 && (e.ys || m[5] === terrainPair[0])) { ag._pz = m[0]; ag._pE = e; ag._pL = ag.lane; ag._pH = ag.hl; ag._pN = ag.nx; ag._pC = e.crA; ag._pK = streamer?.committedCount; }
  }

  // 플레이어 차와 AI 차의 충돌: 서로 겹치면 플레이어 차를 밀어내고 속도를 잃게 한다. AI 차는 잠시 서서 경적을 울린다.
  let ramCd = 0, chaseD = Infinity;
  function collidePlayerCar(ag, car) {
    const m = ag.motion, c = car.pos, tx = m[7], tz = m[8];
    if (Mabs(c.y - m[5]) > 2.5) return;
    const dx = c.x - m[4], dz = c.z - m[6], along = dx * tx + dz * tz, side = dx * tz - dz * tx, rp = 1.05;
    const pa = ag.len * 0.5 + rp + 0.9 - Mabs(along), ps = ag.wid * 0.5 + rp - Mabs(side);
    if (pa <= 0 || ps <= 0) return;
    let nx, nz, pen;
    if (pa < ps) { const sg = along >= 0 ? 1 : -1; nx = tx * sg; nz = tz * sg; pen = pa; }
    else { const sg = side >= 0 ? 1 : -1; nx = tz * sg; nz = -tx * sg; pen = ps; }
    c.x += nx * pen; c.z += nz * pen;
    const fx = -Msin(car.yaw), fz = -Mcos(car.yaw), vn = (fx * nx + fz * nz) * car.speed, imp = Mabs(car.speed - m[1] * (fx * tx + fz * tz));
    if (vn < 0) car.speed *= imp > 7 ? -0.25 : 0.55;
    car.onHit?.(imp, -nx, -nz);
    if (imp > 3) {
      m[2] = Mmax(m[2], 1.6 + Mmin(3, imp * 0.15)); m[1] = 0;
      if (along < 0 && pa < ps) m[0] = Mmin(ag.edge.L, m[0] + Mmin(1.5, imp * 0.08)); // 뒤에서 받히면 앞으로 밀림
      if (ramCd <= 0) {
        ramCd = 1.2; honk(4);
        if (ag.police) wanted.add(imp > 8 ? 2 : 1, lifeText('rCop'));
      }
    }
  }

  // 골목 주차(public/data/parking, scripts/bake-alley-parking.mjs), 서울 밖 갓길 주차(parking-kr, bake-regional-parking.mjs)와 공사장 차량(public/data/site-veh, scripts/bake-site-vehicles.mjs, 같은 형식), 택시 승강장,밤 배달 오토바이(rest-veh, bake-rest-vehicles.mjs): 30m 움직일 때마다 2km 타일에서 차종별로 가까운 자리 PK_N대를 세운다.
  // 카메라 뒤쪽 자리는 4배 멀게 쳐서 바뀌는 차는 주로 뒤에서 빠지고 앞 먼 곳에서 생긴다(눈앞에서 사라지지 않게).
  // [BLDG-B] tiles start with 'ALPK' (u32 LE 0x4b504c41, first byte 65); the old check wanted first byte 80 and dropped every tile
  function refreshParked(px, pz) {
    // 타일 목록(data/parked-tiles.json)에 있는 타일만 받는다(없는 타일 404 방지).
    if (pkL === undefined) { pkL = null; fetch(assetUrl('data/parked-tiles.json')).then(r => r.json()).then(j => { pkL = {}; for (const d in j) pkL[d] = new Set(j[d].split(',')); pkX = NaN; }).catch(() => {}); }
    // 밤이 되거나 끝나면 다시 고른다(배달 오토바이 무리는 밤에만)
    // [BLDG-A] V48 hour band (regional only): hagwon evening (Monday to Saturday 17:00 to 22:00, estimated) and school buses parked when no
    //   school run is on (traffic-ext/school-runs.js schoolTime 0), plus the drawn yard count; the hour is the game's (__game.hour, else rush hour)
    const g = globalThis.__game, hr = g?.hour ?? rushH, wd = Number.isInteger(g?.weekday) ? g.weekday : srM?.weekday ? srM.weekday() : new Date(Date.now() + 324e5).getUTCDay();
    if (krN && !pkHGP) pkHGP = fetch(assetUrl('data/hagwon-hubs.bin')).then(r => (r.ok ? r.arrayBuffer() : null)).then(b => {
      if (!b || b.byteLength < 8) return; const v = new DataView(b); if (v.getUint32(0, true) !== 0x57474148) return; const G = new Map();
      for (let i = 0, n = v.getUint32(4, true); i < n; i++) { const o = 8 + i * 9, x = v.getInt32(o, true), z = v.getInt32(o + 4, true), k = Mfloor(x / 1000) + ',' + Mfloor(z / 1000); (G.get(k) || G.set(k, []).get(k)).push([x, z]); }
      pkHG = G; pkX = NaN;
    }).catch(() => {});
    const nowT = performance.now(); if (krN && nowT - pkYT > 2000) { pkYT = nowT; pkYM = scene?.getObjectByName('school-yards') || null; }
    const eve = krN && wd >= 1 && wd <= 6 && hr >= 17 && hr < 22, sOff = krN && !(srM?.schoolTime(hr, wd) > 0), kB = (eve ? 1 : 0) + (sOff ? 2 : 0) + (pkYM?.count | 0) * 4;
    if (!pkL || Mhypot(px - pkX, pz - pkZ) < 30 && pkN === (pkN = uNight.value > 0.5) && pkAV === (pkAV = scene?.userData?.aptStallsV | 0) && pkKB === (pkKB = kB) && pkRL === (pkRL = krN && RST ? scene?.userData?.restLots?.size | 0 : -1)) return;
    pkKB = kB;
    pkX = px; pkZ = pz;
    const best = PK_K.map(() => []);
    // [BLDG-B] regional roadside spots (parking-kr) keep 10 m from junctions of the live regional graph (no parking within 5 m of an
    // intersection, plus half a car): cars turning onto the road swing wide over the shoulder there and drove through parked cars
    // (Daegu Banwoldang). Junction = a regional node with 3 or more outgoing edges; re-run after every regional rebuild (pkX = NaN).
    const JN = [];
    if (krN) {
      const seen = new Set();
      eachNear(edgeBuckets, Mfloor(px / 250), Mfloor(pz / 250), id => {
        const e = edges[id];
        if (id < E0 || e.dead) return;
        for (const n of [e.u, e.v]) if (!seen.has(n)) { seen.add(n); const N = nodes[n]; if (N?.[3].length >= 3) JN.push(N[0], N[1]); }
      }, 1);
    }
    const nearJn = (x, z) => { for (let i = 0; i < JN.length; i += 2) if ((JN[i] - x) ** 2 + (JN[i + 1] - z) ** 2 < 100) return true; return false; };
    // 타일 한 변: 골목 주차 2km, 나머지 6km(파일 수 줄임), 좌표 단위는 한 변/40000(0.05m, 0.15m)
    // [BLDG-A] share-veh (V34): car-share stalls in regional KTX station lots; the kind byte's top bit (0x80) marks a share car (generic livery)
    for (const D of ['parking', 'parking-kr', 'site-veh', 'rest-veh', 'tour-veh', 'share-veh', 'site-big', 'depot-veh']) for (let T = D == 'parking' ? 2000 : 6000, q = T / 4e4, X = Mfloor((px - 200) / T); X <= Mfloor((px + 200) / T); X++) for (let Z = Mfloor((pz - 200) / T); Z <= Mfloor((pz + 200) / T); Z++) {
      const k = D + X + ',' + Z, t = pkT.get(k);
      if (t === undefined && pkL[D]?.has(X + '_' + Z)) { pkT.set(k, null); fetch(assetUrl(`data/${D}/p_${X}_${Z}.bin`)).then(r => (r.ok ? r.arrayBuffer() : null)).then(b => { pkT.set(k, b && b.byteLength >= 8 && new DataView(b).getUint32(0, true) === 0x4b504c41 && new DataView(b)); pkX = NaN; }).catch(() => {}); }
      if (!t) continue;
      for (let i = 0, n = t.getUint32(4, true); i < n; i++) {
        const o = 8 + i * 6, x = X * T + t.getUint16(o, true) * q, z = Z * T + t.getUint16(o + 2, true) * q, d = (x - px) ** 2 + (z - pz) ** 2, kb = t.getUint8(o + 5) & 127;
        // [BLDG-A] V48 in the evening 30 % of roadside car spots within 150 m of a hagwon hub hold a yellow hagwon van (kind 15) instead
        const kj = eve && D === 'parking-kr' && kb < 6 && hagwonNear(x, z) && hashSeed(Mround(x * 4) + 11, Mround(z * 4)) < 0.3 ? 15 : kb;
        if (d < 28900 && !(D === 'parking-kr' && nearJn(x, z)) && (kb === 11 ? !pkN : kb === 10 || kb === 14 ? pkN : true)) best[kj]?.push([unseen(x, z, px, pz) ? d * 4 : d, x, z, t.getUint8(o + 4) * Math.PI / 128, undefined, t.getUint8(o + 5) >> 7, undefined, D === 'parking-kr']);
      }
    }
    // [BLDG-A] regional apartment complex stalls (public/props/apt-grounds.js scene.userData.aptStalls, procedural estimate): a stable
    // per-stall hash keeps 85 % filled at night and 35 % by day (estimated: residents home at night), kinds by a second hash (sedan 30 %,
    // large sedan, SUV, mid SUV, small car 15 % each, van 10 %), placed head-in at the stall's asphalt top. Same slots as roadside spots,
    // plus PK_A more per car kind while stalls are handed over (desktop 12, low spec 0): a big complex has 150+ stalls within 60 m.
    const AS = krN ? scene?.userData?.aptStalls : null; pkAN = pkAP = 0;
    if (AS) for (const arr of AS.values()) for (const s of arr) {
      const d = (s.x - px) ** 2 + (s.z - pz) ** 2; if (d >= 28900 || hashSeed(Mround(s.x * 4), Mround(s.z * 4)) >= (pkN ? 0.85 : 0.35)) continue;
      const u = hashSeed(Mround(s.z * 4) + 7, Mround(s.x * 4) + 3), j = u < 0.3 ? 0 : u < 0.45 ? 1 : u < 0.6 ? 2 : u < 0.75 ? 3 : u < 0.9 ? 4 : 5;
      best[j].push([unseen(s.x, s.z, px, pz) ? d * 4 : d, s.x, s.z, s.yaw, s.y]); pkAN++;
    }
    // [BLDG-A] V62 regional roadside spots now stand beyond the pavement (bake-regional-parking.mjs), some in an apartment yard: a spot
    //   within 2.4 m of any stall drawn there (filled or not) is left out, so it never overlaps the stall's car
    if (AS) {
      const G = new Map(), ck = (x, z) => Mfloor(x / 4) + ',' + Mfloor(z / 4);
      for (const arr of AS.values()) for (const s of arr) if ((s.x - px) ** 2 + (s.z - pz) ** 2 < 32400) { const k = ck(s.x, s.z); (G.get(k) || G.set(k, []).get(k)).push(s); }
      const onStall = (x, z) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const s of G.get((Mfloor(x / 4) + a) + ',' + (Mfloor(z / 4) + b)) || []) if ((s.x - x) ** 2 + (s.z - z) ** 2 < 5.76) return true; return false; };
      if (G.size) for (let j = 0; j < best.length; j++) best[j] = best[j].filter(c => !(c[7] && onStall(c[1], c[2])));
    }
    // [BLDG-A] V48 two yellow school buses (city bus mesh, kind 14 slots, flag 2 = school livery) on each regional school yard within 170 m
    //   when no school run is on: end to end in the 3 m strip between the yard plate's long edge and the track (public/props/school-yards.js:
    //   outer lane line 3 m in), side and heading by a hash of the yard; height = the plate top (box centre + half height). Estimated.
    if (sOff && pkYM?.isInstancedMesh) {
      const M = pkYM.instanceMatrix.array, C = pkYM.instanceColor?.array;
      for (let i = 0; i < pkYM.count; i++) {
        const o = i * 16, sx = Mhypot(M[o], M[o + 1], M[o + 2]), sz = Mhypot(M[o + 8], M[o + 9], M[o + 10]);
        if (sx < 49 || sx > 81 || sz < 27 || sz > 41 || C && !(C[i * 3] > C[i * 3 + 2] * 2)) continue;
        const cx = M[o + 12], cz = M[o + 14]; if ((cx - px) ** 2 + (cz - pz) ** 2 > 40000) continue;
        const ux = M[o] / sx, uz = M[o + 2] / sx, top = M[o + 13] + Mhypot(M[o + 4], M[o + 5], M[o + 6]) / 2, hs = hashSeed(Mround(cx), Mround(cz)), sd = hs < 0.5 ? 1 : -1, q = sd * (sz / 2 - 1.5);
        for (const p of [-6.9, 6.9]) {
          const x = cx + ux * p - uz * q, z = cz + uz * p + ux * q, d = (x - px) ** 2 + (z - pz) ** 2;
          if (d < 28900) best[14].push([unseen(x, z, px, pz) ? d * 4 : d, x, z, Matan2(ux, uz) + (hs * 4 % 1 < 0.5 ? 0 : Math.PI), top, 2]);
        }
      }
    }
    // [BLDG-B] rest area traffic: the actors of the rest area lots within 220 m (traffic-ext/rest-stops.js) take parked slots first
    if (krN && RST) for (const a of RST.want(scene?.userData?.restLots, px, pz, simTime, hr === hr ? hr : 12)) best[a.j]?.push([-1, a.x, a.z, a.yaw, undefined, 0, a]);
    // [BLDG-A] V56 station and market lot actors (traffic-ext/lot-gates.js) within 260 m take parked slots first too
    // [BLDG-A] V58 plus the drawn fuel forecourts (traffic-ext/fuel-stations.js api.drawn, both station sets): cars pulling in to the pumps
    if (krN && LG) { const g = globalThis.__game; LG.setFuel([...(g?.fuelStations?.drawn?.() || []), ...(g?.fuelStationsOsm?.drawn?.() || [])]); }
    if (krN && LG) for (const a of LG.want(px, pz, simTime, hr === hr ? hr : 12)) best[a.j]?.push([-1, a.x, a.z, a.yaw, undefined, 0, a]);
    parked.length = 0;
    best.forEach((a, j) => {
      const im = pkIM[j]; if (!im) return;
      a.sort((p, q) => p[0] - q[0]);
      const lim = PK_N + (j <= 5 || j === 9 ? PK_A : 0), use = AS?.size && j <= 5 || krN && j === 9 ? lim : PK_N;
      for (let i = 0; i < lim; i++) {
        const c = i < use ? a[i] : null;
        // [BLDG-A] share car (V34): generic livery [white, stripe, pattern 6] (traffic-meta shareLivery) by stall position; a slot that held one
        // gets its own colour back (only those: other code paints some slots, e.g. regional taxi colours by city)
        const sh = c?.[5] === 1 && TM.shareLivery, ci = (im.pk0 + i) * 3, C = im.instanceColor.array, was = im.pkS?.[i];
        if (sh) { packLiv(im, im.pk0 + i, [...TM.shareLivery[(Mround(c[1]) + Mround(c[2])) & 1], 6]); im.instanceColor.needsUpdate = true; (im.pkS ||= new Uint8Array(lim))[i] = 1; }
        else if (was) { im.pkS[i] = 0; C[ci] = im.pkC[ci]; C[ci + 1] = im.pkC[ci + 1]; C[ci + 2] = im.pkC[ci + 2]; im.instanceColor.needsUpdate = true; }
        if (!c) { setM(im, im.pk0 + i, 0, -9999, 0, 0, 0, _zeroScale); continue; }
        // [BLDG-B] a rest area actor: bound to this slot, posed every frame by restPose
        if (c[6]) { const a = c[6]; a.im = im; a.i = im.pk0 + i; parked.push(a.pk ||= { motion: new Float64Array(14), len: j === 11 ? 12.4 : j === 7 ? 8.4 : j === 6 ? 5.1 : j === 4 ? 3.6 : 4.7, wid: j === 11 ? 2.5 : j === 7 ? 2.4 : 1.85, edge: PKE, model: im.name }); restPose(a); continue; }
        // [BLDG-A] V46 depot buses in the city's livery (a third reversed, like the running buses); the generic set before the regional plan
        // [BLDG-B] parked buses are empty: livery pattern + 16 keeps the windows dark at night; school buses + 32 blank the LED sign
        //   (scripts/patches/parked-bus-dark.mjs)
        if (j === 14) { const L = c[5] === 2 ? SCHOOL_LIV : krBL || LIV.generic[i % LIV.generic.length], F = c[5] === 2 ? 48 : 16; packLiv(im, im.pk0 + i, i % 3 || c[5] === 2 ? [L[0], L[1], L[2] + F] : [L[1], L[0], L[2] + F]); im.instanceColor.needsUpdate = true; }
        const [, x, z, yaw, ay] = c, r = ay === undefined ? coll?.roadAt?.(x, z, heightAt(x, z) + 1.5) : 0, y = ay ?? (r > -1e8 ? r : heightAt(x, z)), m = new Float64Array(14);
        m[4] = x; m[5] = y; m[6] = z; m[7] = Msin(yaw); m[8] = Mcos(yaw); m[9] = yaw;
        setM(im, im.pk0 + i, x, y, z, 0, yaw); if (ay !== undefined && j <= 5) pkAP++;
        parked.push({ motion: m, len: j === 11 || j === 14 ? 12.4 : j === 12 || j === 13 ? 9.8 : j === 7 ? 8.4 : j === 8 ? 4.6 : j === 6 ? 5.1 : j === 4 ? 3.6 : j > 9 ? 2 : 4.7, wid: j === 11 || j === 12 || j === 14 ? 2.5 : j === 13 ? 5.2 : j > 9 ? 0.8 : j > 6 && j < 9 ? 2.4 : 1.85, edge: PKE, model: im.name });
      }
      im.instanceMatrix.needsUpdate = true;
    });
    if (krN && RX?.createTaxiRanks) (taxiRk ||= RX.createTaxiRanks()).set(best[9].slice(0, PK_N + PK_A), rkCtx);
    else if (taxiRk) taxiRk.set([]);
  }

  // [BLDG-A] V52 tpFresh: 2 after initSpawn (start, teleport), counted down by each update; while above 0 the update takes off agents
  //   that initSpawn placed before their off state was known (a teleport into a regional night put every car on the road, 2.5 times
  //   the night density, the off ones near the player lingering for a minute)
  // [BLDG-A] V53 vanEve: evening home-delivery weight near Busan and Daegu homes (traffic-ext/freight.js homeAt), 0 elsewhere
  let respawnBudget = 0, rushH = NaN, cyc = null, tpFresh = 0, vanEve = 0, vanWas = 0;
  const entryKey = (e, lane) => e.id * 8 + (e.ys && e.ow ? lane : 0);
  const sirs = [], entS = new Map(), circulating = new Set();
  function update(dt, playerPos, playerCarPos, npc) {
    curbBudget = 40;
    uNight.value = todN();
    if (playerPos) setFarLod(st?.mode === 'fly' && playerPos.y - heightAt(playerPos.x, playerPos.z) > 60, playerPos.x, playerPos.z);
    if (!edges.length || !playerPos || (st?.mode === 'fly' && st.flyVel?.lengthSq?.() > 784)) return playerPos && syncHi(playerPos.x, playerPos.z);
    simTime += dt; ramCd -= dt; if (npc) npc.pedGo = pedGo; if (tpFresh) tpFresh--;
    const px = playerPos.x, py = playerPos.y, pz = playerPos.z;
    pursueX = px; pursueZ = pz;
    refreshViaducts(px, pz);
    const cc = lightTag();
    if ((lightRefreshT += dt) >= 0.25 || uNight.value !== lastLightNight) {
      if (lightRefreshT >= 0.25) lightRefreshT = 0;
      if (!(Mhypot(px - lastLightPx, pz - lastLightPz) <= 100) || cc !== lastLightCommit) {
        refreshRegional(px, pz); lastLightPx = px; lastLightPz = pz; refreshNearbyLights(px, pz); refreshViaducts(px, pz, 1);
      }
      if (krN && (scene?.userData?.xsV | 0) !== krV) regionalBuses();
      updateLightColors();
    }
    obGrid.forEach(a => { a.length = 0; }); obN = 0;
    if (obGrid.size > 4000) obGrid.clear();
    const lvl = wanted.level, drive = st?.mode === 'drive' && playerCarPos && !st.car?.raceLock, car = drive ? st.car : null;
    refreshParked(px, pz);
    if (car) for (const q of parked) if ((q.motion[4] - px) ** 2 + (q.motion[6] - pz) ** 2 < 64) collidePlayerCar(q, car);
    sirs.length = 0; entS.clear(); circulating.clear();
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i];
      if (!ag.active || !ag.edge) continue;
      if (ag.sr || ag.pursuit) sirs.push(ag);
      // 진입 차량은 약 2초 안에 합류점에 닿을 회전 차량에 양보한다.
      if (ag.edge.ring && ag.edge.L - ag.motion[0] < ag.len * .5 + 2 * ag.motion[1] + 1) circulating.add(ag.edge.v);
      const key = entryKey(ag.edge, ag.lane), rs = ag.motion[0] - ag.len * 0.5; if (!(entS.get(key) <= rs)) entS.set(key, rs);
      if (ag !== ridingAgent) addOb(ag.motion[4], ag.motion[5], ag.motion[6], 0, 0, ag);
    }
    if (npc) for (const list of [npc.active, npc.crowd]) if (list) for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a || a.ab || !(Mabs(a.x - px) < 450 && Mabs(a.z - pz) < 450)) continue;
      addOb(a.x, a.y ?? py, a.z, 0.45, coll?.sidewalkAt?.(a.x, a.z) > -1e8 ? 4 : 1, a);
    }
    // [BLDG-B] regional taxi ranks (traffic-ext/regional.js createTaxiRanks), after the citizens are in the grid
    if (taxiRk && krN) { rkPX = px; rkPZ = pz; taxiRk.frame(dt, simTime, rkCtx); }
    // [BLDG-B] regional rest area traffic (traffic-ext/rest-stops.js): cars and coaches in and out of the lots, trucks overnight
    if (krN && !tollLoad) tollLoad = Promise.all([
      import(/* @vite-ignore */ rxUrl.replace('regional.js', 'toll-plazas.js')),
      fetch(assetUrl('data/korea-highway.json')).then(r => r.ok ? r.json() : null)
    ]).then(([m, data]) => {
      if (data?.tolls?.length && data.cities?.length) tolls = m.createTollPlazas({ THREE, scene, heightAt, coll, lowSpec }, data);
    }).catch(() => {});
    tolls?.update(krN, px, pz, simTime);
    if (krN && !rstP) rstP = import(/* @vite-ignore */ rxUrl.replace('regional.js', 'rest-stops.js')).then(m => { RST = m.createRestStops(); pkX = NaN; }, () => {});
    if (RST && krN) { const g = globalThis.__game?.hour; rsPX = px; rsPZ = pz; RST.frame(dt, simTime, g ?? (rushH === rushH ? rushH : 12), rsCtx); }
    // [BLDG-A] V56 station and market lot traffic (traffic-ext/lot-gates.js): cars in and out of the lot gates; the movers on the kerb
    //   lane go into the obstacle grid (kind 1, three points along the body) so the traffic behind slows and waits
    if (krN && !lgP) lgP = Promise.all([import(/* @vite-ignore */ rxUrl.replace('regional.js', 'lot-gates.js')), fetch(assetUrl('data/lot-gates.json')).then(r => (r.ok ? r.json() : null))]).then(([m, d]) => { if (d?.lots?.length) { LG = m.createLotGates(d, { THREE, scene: root, heightAt }); pkX = NaN; } }, () => {});
    if (LG && krN) {
      const g = globalThis.__game?.hour; lgPX = px; lgPZ = pz; LG.frame(dt, simTime, g ?? (rushH === rushH ? rushH : 12), lgCtx);
      for (const a of LG.onRoad()) { const y = a.pk?.motion[5] ?? py, fx = Msin(a.yaw), fz = Mcos(a.yaw); for (const t of [-1.6, 0, 1.6]) addOb(a.x + fx * t, y, a.z + fz * t, 1, 1, a); }
    }
    if (!ridingAgent) {
      if (car) addOb(playerCarPos.x, playerCarPos.y, playerCarPos.z, 2.2, 3, null);
      else if (st?.mode !== 'fly') addOb(px, py, pz, 0.5, 2, null);
    }
    if (car && !apP) apLoad();
    if (APM?.on) { if (car) APM.update(dt); else APM.set(false); } else APM?.idle();
    respawnBudget = 6;
    chaseD = Infinity;
    // 시간대별 교통량: 밤에는 승용차 58%, 낮에는 84%, 출퇴근(아침,노을)에는 전부. 끄는 차는 멀리 있을 때만 사라진다.
    let dn = TM.todDens?.[globalThis.__game?.env?.tod] ?? 1;
    // [BLDG-B] Seoul on Saturdays, Sundays and public holidays: the same weekend road curve as the regional cities (RX.RUSH_SHARE_WE,
    //   estimated) over the weekday one at this hour scales the time of day density (quiet weekend mornings, fuller afternoons)
    if (!krN && RX?.weekdayNow) { const wd = RX.weekdayNow(); if (wd === 0 || wd === 6) { const H = globalThis.__game?.hour ?? RX.TOD_HOUR?.[globalThis.__game?.env?.tod] ?? 12.5; dn *= RX.rushDensity(H, wd) / Mmax(0.05, RX.rushDensity(H)); } }
    // [BLDG-B] regional cities: density by in-game hour (traffic-ext/regional.js rushDensity): __game.hour (debug override), else the
    // citizens' life clock, else the hour of the lighting preset
    if (krN && RX?.rushDensity) { const g = globalThis.__game; rushH = g?.hour ?? npc?.simH ?? RX.TOD_HOUR[g?.env?.tod] ?? 12.5; const wd = RX.weekdayNow?.(); dn = RX.rushDensity(rushH, wd);
      if (tolls) dn = tolls.adjustDensity(dn, rushH, wd);
    }
    // [BLDG-B] Seollal and Chuseok holidays: emptier city roads (traffic-ext/regional.js lunarRoads, estimated)
    if (RX?.lunarRoads) dn *= RX.lunarRoads(krN > 0);
    wetK = RX?.wetSpeed ? RX.wetSpeed(globalThis.__game?.weather?.mode) : 1;
    // [BLDG-A] V36 regional night buses: 23:00 to 05:00 only the night lines (krNR) and RX.NIGHT_BUS_N buses run
    nbOn = krN > 0 && !!krNR?.size && !!RX?.nightBus?.(rushH);
    // line numbers follow the service: buses already on a night line when it starts or ends, or when the night lines are planned again
    // the bus the player rides keeps its label (the boarding toast and the ride card name it)
    if (nbOn !== nbWas) { nbWas = nbOn; for (const a of agents) if (a.isBus && a.active && a.edge && a !== ridingAgent) busLine(a, a.edge); }
    // [BLDG-B] the shown headway follows the day service share (RX.busHeadway): the running buses' lines are refreshed when the hour changes
    if (krN && rushH === rushH && Mfloor(rushH) !== bhWas) { bhWas = Mfloor(rushH); for (const a of agents) if (a.isBus && a.active && a.edge?.kr && a !== ridingAgent) busLine(a, a.edge); }
    // [BLDG-B] Friday and Saturday nights in the regional downtowns: every taxi runs (traffic-ext/nightlife.js via regional.js nightTaxi)
    const dnT = krN && RX?.nightTaxi ? Mmax(dn, RX.nightTaxi(px, pz, rushH, manifest.origin)) : dn;
    // [BLDG-A] V52 regional night mix (traffic-ext/regional.js nightShare): taxis and trucks run in larger shares, private cars in a smaller one.
    //   dnW = share / dn divides the agent's hash in the off test below (hash / w > dn is hash > share; a taxi on a Friday or
    //   Saturday nightlife night compares with dnT, so the two taxi boosts multiply)
    const dnW = k => (krN && RX?.nightShare && dn > 0 ? RX.nightShare(k, dn) / dn : 1) * (krN && FX?.vanW ? FX.vanW(k, rushH) : 1);
    // [BLDG-A] V53 evening parcel rounds: box vans and 1 t trucks run in vanW times their share near Busan and Daegu homes (dnW)
    vanEve = krN && FX?.homeAt ? FX.homeAt(rushH) : 0;
    // [BLDG-A] V65 when the evening rounds start (or the home data arrives after a teleport, which placed every car before FX loaded),
    //   the box vans and 1 t trucks out of view are placed again, so most of them start on a residential street near homes (spawnAgent)
    if (vanEve > 0 && !(vanWas > 0)) for (let i = 0; i < agents.length; i++) { const a = agents[i]; if ((a.kind === 'kcar_box' || a.kind === 'truck') && !a.fz && a !== ridingAgent && (!a.active || unseen(a.motion[4], a.motion[6], px, pz))) spawnAgent(a, px, pz, i + 1 + Mfloor(simTime)); }
    vanWas = vanEve;
    // [BLDG-B] congestion level of the hour for the junction zones (advanceAgentSpeed)
    jamL = krN && RX?.jamLevel ? RX.jamLevel(rushH, RX.weekdayNow?.()) : 0;
    jamP = jamL > 0.3 && RX.jamZone(px, pz, manifest.origin) > 0;
    // [BLDG-B] riverside cyclists in regional cities (traffic-ext/cyclists.js, loaded on first use)
    if (krN && RX?.cyclists) (cyc ||= RX.cyclists({ THREE, scene, heightAt, unseen, lowSpec, graph, origin: manifest.origin })).update(dt, px, pz, rushH, simTime);
    // [BLDG-A] regional freight zones (traffic-ext/freight.js: container trucks Busan ports to the Gyeongbu, mixers and dumps near sites)
    if (krN && !fxP) fxP = import(/* @vite-ignore */ rxUrl.replace('regional.js', 'freight.js')).then(m => { FX = m.createFreight({ assetUrl, origin: manifest.origin, region: (la, lo) => streamer?.korea?.detectRegion?.(la, lo) }); }, () => {});
    FX?.update(px, pz);
    if (krN && FX && !rwP) rwP = import(/* @vite-ignore */ rxUrl.replace('regional.js', 'roadworks.js')).then(m => { RW = m.createRoadworks({ THREE, scene }); }, () => {});
    if (RW) { rwX = px; rwZ = pz; RW.update(dt, px, pz, rushH, FX.sites, rwCtx); }
    if (krN && !srP) srP = import(/* @vite-ignore */ rxUrl.replace('regional.js', 'school-runs.js')).then(m => { SR = m.createSchoolRuns(); srM = m; }, () => {});
    if (SR && krN) { srX = px; srZ = pz; SR.update(dt, simTime, px, pz, rushH, srCtx); }
    if (krN && !nsP) nsP = import(/* @vite-ignore */ rxUrl.replace('regional.js', 'night-services.js')).then(m => { NS = m.createNightServices({ THREE, scene }); }, () => {});
    if (NS && krN) { nsX = px; nsZ = pz; NS.update(dt, simTime, px, pz, rushH, nsCtx); }
    // [BLDG-B] intercity express coach routes on the expressways (traffic-ext/intercity.js); due starts once a frame
    if (krN && !icP) icP = import(/* @vite-ignore */ rxUrl.replace('regional.js', 'intercity.js')).then(m => { IC = m.createIntercity({ origin: manifest.origin }); if (krN) regionalBuses(); }, () => {});
    icDue = krN && IC ? IC.due(simTime, rushH === rushH ? rushH : globalThis.__game?.hour ?? 12) : null;
    if (krN && !tbP) tbP = import(/* @vite-ignore */ rxUrl.replace('regional.js', 'terminals.js')).then(m => { TB = m.createTerminals(); if (krN) regionalBuses(); }, () => {});
    if (TB) { if (krN) TB.update(simTime, rushH, px, pz, scene); else if (scene?.userData?.tb?.length) scene.userData.tb = []; }
    // [BLDG-A] regional emergency runs (traffic-ext/emergency.js): a fire station or emergency hospital near the player sends one of the
    // ambulance or fire engine agents out with lights now and then
    if (krN && !emP) emP = import(/* @vite-ignore */ rxUrl.replace('regional.js', 'emergency.js')).then(m => { EM = m.createEmergency({ assetUrl }); }, () => {});
    const emR = krN ? EM?.due(simTime, px, pz) : null;
    if (emR) EM.done(emR, launchEmg(emR, px, pz));
    for (let i = 0; i < agents.length; i++) {
      const ag = agents[i], m = ag.motion, d2 = (m[4] - px) ** 2 + (m[6] - pz) ** 2;
      const edge = ag.active ? ag.edge : null;
      ag.honkCd -= dt;
      const wasPursuit = ag.pursuit;
      ag.pursuit = ag.police && lvl > 0 && (lvl >= 2 || (ag.slot & 1) === 0);
      const far = ag.isBus || ag.hw ? 490000 : ag.pursuit || ag.run ? 810000 : 302500;
      ag.off = ag.c0 || ag.fz && !FX?.on(ag.fz, px, pz, rushH, ag.slot) || ag.fz === 'school' && !SR?.on() || ag.kind === 'garbage' && krN > 0 && !NS?.on('garbage') || ag.fz === 'sweep' && !NS?.on('sweep') || ag.hw && !ag.ic && krN > 0 && TB && !TB.on() || ag.ic && !(krN > 0 && IC?.any()) || ag.isBus && krN > 0 && !krR.length || ag.isBus && nbOn && ag.bi >= RX.NIGHT_BUS_N || ag.isBus && krN > 0 && !nbOn && rushH === rushH && RX?.busesOut && ag.bi >= RX.busesOut(busN, rushH, RX.weekdayNow?.()) || !ag.isBus && !ag.ic && !ag.police && !ag.emg && !(krN > 0 && (ag.kind === 'garbage' || ag.fz === 'sweep')) && Mmin(0.9999, ((ag.slot * 0.618 + ag.kind.length * 0.37) % 1) / dnW(ag.kind)) % 1 > (ag.kind === 'taxi' ? dnT : dn);
      // [BLDG-B] intercity coaches: not thinned by the traffic level (!ag.ic above: the timetable sets them; gpu-a shots-1213-j 1 by Daejeon,
      // slot 5 was off by the level hash all day). One that turns back (heading against its heading when it came in: a U-turn where the
      // loaded graph ends; by Daejeon one coach went to and fro on an 845 m edge for 7 min and held its slot) is retired out of view
      if (ag.ic && ag.active && !ag.respawn && m[1] > 3) {
        if (ag.icN !== ag.spawnN) { ag.icN = ag.spawnN; ag.icHx = m[7]; ag.icHz = m[8]; } else if (m[7] * ag.icHx + m[8] * ag.icHz < -0.5) ag.respawn = 1;
      }
      if (ag.off && !ag.active) continue;
      // [BLDG-A] V36: a night bus still on a day line moves onto a night line when out of sight (respawn: night-line spawn edge, route pick)
      // an off bus near the player goes too (off agents otherwise leave only beyond 200 m)
      if (nbOn && ag.isBus && ag.active && ag.edge?.kr && (ag.off || !krNR.has(ag.krt)) && !ag.respawn) ag.respawn = 1;
      // [BLDG-B] rush hour queues: with the player near a congestion zone, a car 250 m away off the zone's core approaches is sent back
      // (when out of view) about once a JAM_RECYCLE s at full level, and starts in a queue (pickSpawnEdge, regional.js)
      if (jamP && ag.active && !ag.respawn && !ag.isBus && !ag.hw && !ag.police && !ag.emg && !ag.fz && !ag.edge?.jc && d2 > 62500 && simTime > (ag.jrT || 0)) {
        ag.jrT = simTime + RX.JAM_RECYCLE * 0.5; if (hashSeed(ag.slot, Mfloor(simTime)) < jamL * 0.5) ag.respawn = ag.jrF = 1;
      }
      // 3은 운전 가능한 차로 즉시 교체된 원본 인스턴스다.
      const retire = ag.respawn || ag.blockRecycle;
      if (!ag.active || !ag.edge || tpFresh && ag.off || ag.respawn === 3 || d2 > 810000 ||
          (d2 > far || retire > 1 || (ag.off && d2 > 40000 || retire) && unseen(m[4], m[6], px, pz) ||
           ag.pursuit && !wasPursuit && d2 > 360000) && !inShot(ag)) {
        if (ag !== ridingAgent) {
          // [BLDG-B] an agent whose spawn found no edge (e.g. a regional express coach far from any expressway) waits 1 s before the next
          // try: it retried every frame, each try a spawn edge search, and used up the frame's respawn budget (perf guard 1212)
          if (!ag.active && ag.spT > simTime) continue;
          if (respawnBudget-- > 0) { spawnAgent(ag, px, pz, i + 1 + Mfloor(simTime), ag.pursuit ? PURSUIT_R : undefined); if (!ag.active) ag.spT = simTime + 1; }
          else if (ag.active) { dropHail(ag); ag.active = false; ag.edge = null; writeInstanceMatrix(ag); }
          continue;
        }
      }
      if (!ag.active || !ag.edge) continue;
      if (ag.police) {
        const d = Msqrt(d2);
        if (ag.pursuit) chaseD = Mmin(chaseD, d);
      }
      m[3] = Mmax(0, m[3] - dt);
      if (m[2] > 0) { m[2] = Mmax(0, m[2] - dt); m[1] = 0; if (!m[2]) ag.sig = 0; writeInstanceMatrix(ag); }
      else {
        const e = edge;
        advanceAgentSpeed(ag, e, dt);
        if (m[0] >= e.L) {
          const next = ag.nf === e && ag.nx ? ag.nx : chooseNextEdge(ag, e);
          ag.nf = null;
          if (!next) { if (canRetire(ag, px, pz)) spawnAgent(ag, px, pz, i + Mfloor(simTime * 7)); else m[0] = e.L, m[1] = 0, ag.respawn = 1; continue; }
          // [BLDG-A] a rural motorbike about to leave the village roads (no c4 road goes on) is placed again on one when out of view
          if (ag.fz === 'rural' && next.c < 4 && canRetire(ag, px, pz)) { spawnAgent(ag, px, pz, i + Mfloor(simTime * 7)); continue; }
          // [BLDG-A] a meal-time delivery bike leaving the restaurant streets (next road not within 400 m of a food hub) starts again near one when out of view
          // [BLDG-A] V53 by evening a road near a home cell is a delivery road too (traffic-ext/freight.js mealRoad)
          if (ag.fz === 'meal' && !(FX?.mealRoad ? FX.mealRoad(next.mx, next.mz) : FX?.nearHub(next.mx, next.mz, 400)) && canRetire(ag, px, pz)) { spawnAgent(ag, px, pz, i + Mfloor(simTime * 7)); continue; }
          // [BLDG-A] V42 a downtown tow truck or enforcement car about to leave the downtown streets (a c0/c1 road, or 400 m from a restaurant hub) starts again downtown when out of view
          if (ag.fz === 'down' && (next.c < 2 || !FX?.nearHub(next.mx, next.mz, 400)) && canRetire(ag, px, pz)) { spawnAgent(ag, px, pz, i + Mfloor(simTime * 7)); continue; }
          // [BLDG-A] V51 a container truck about to leave the regional c 0..2 roads of the port corridors starts again in them when out of view
          if (ag.fz === 'port' && (!next.kr || next.c > 2 || !FX?.inPort(next.mx, next.mz, 1000)) && canRetire(ag, px, pz)) { spawnAgent(ag, px, pz, i + Mfloor(simTime * 7)); continue; }
          if (ag.turn && !ag.pursuit && !ag.sr && next.v !== e.u && laneCount(e) > 1) tlS[0]++, tlS[1] += !laneFits(e, ag.turn, ag.lane, laneCount(e));
          m[0] = Mmax(0, m[0] - e.L); ag.edge = next; const pl = ag.lane; ag.lane = pickLane(ag, next, 1); if (next.rw) RW.spawn(ag, next, m[0], pl); ag.pt = ag.turn; ag.turn = 0; if (ag.cv) ag.cv[7] = 1;
        }
        ag._fd = d2 > 62500; updateAgentPose(ag, d2 < 810000, dt);
      }
      if (ag.isBus) displays.update(ag.bi, shNo(ag), shName(ag));
      const sv = (ag.sig && simTime * 1.5 % 1 < 0.5 ? ag.sig : 0) + (ag.brk || m[2] > 0 && ag.sig !== 3 ? 4 : 0) + (ag.sr || ag.pursuit ? (simTime * 3 % 1 < 0.5 ? 8 : 16) : 0);
      // 소수부 = 바퀴 위상(간 거리 / 바퀴 둘레)
      if (m[1] > 0) ag.wp = ((ag.wp || 0) + m[1] * dt / (6.283 * (ag.im.hi?.[1].wR || ag.im.wR))) % 1;
      // 소수부: 바퀴 회전(64단계) + 앞바퀴 조향(32단계, 0.5rad까지).
      const sw = sv + (Mfloor((ag.wp || 0) * 64) + (Mround(ag.sa * 30) + 16) / 32) / 64;
      if (ag.im.sigA[ag.slot] !== sw) ag.im.sigA[ag.slot] = sw, ag.im.sigU = 1;
      if (car && d2 < 64 && ag !== ridingAgent) collidePlayerCar(ag, car);
      if (ag === ridingAgent && st) { st.pos.set(m[4], m[5] + 1.1, m[6]); st.yaw = m[9]; st.vy = 0; st.onGround = true; }
    }
    for (const im of meshList) if (im.sigU) im.sigU = 0, im.geometry.attributes.aSig.needsUpdate = true;
    // [BLDG-B] regional buses at a stop: kerb-side doorways (traffic-ext/regional.js busDoors)
    RX?.busDoors(THREE, scene, krN ? agents : null);
    // 수배: 추격 순찰차가 가까우면 냉각이 멈추고, 플레이어가 거의 멈춘 채 붙잡히면 체포
    wanted.tick(dt, chaseD < 120);
    breakables.update(dt, px, pz);
    const still = drive ? Mabs(st.car.speed) < 1.6 : st?.mode === 'walk';
    if (lvl && wanted.busting(dt, chaseD < 9 && still) > 3) {
      if (car) car.speed = 0;
      wanted.clear(lifeText('busted'));
    }
    for (const im of meshList) im.instanceMatrix.needsUpdate = true;
    syncHi(px, pz);
    if (uNight.value > .05 && !beamsP) beamsP = import(/* @vite-ignore */ rxUrl.replace('regional.js', 'headlamps.js')).then(m => { if (!disposed) beams = m.headlamps(THREE, root, lowSpec, uNight); }, () => {});
    beams?.update(agents, px, pz);
    const wq = wheelQ.pop(); if (wq) { wq.hi[1] = wq.hiIM.material = wheelMat(glbVehMat, wq.hi[0], wq.name); warmHidden(wq.hiIM); }
  }

  // 자동 주행(Z): 경로,차로 계획,속도 계획(IDM),조향은 번들 밖 public/traffic-ext/autopilot.js. 여기서는 그래프와 신호,장애물 격자만 빌려 준다.
  // chooseNextEdge용 가짜 차(AG)는 목적지 없이 도로를 따라 돌 때 다음 길을 고른다.
  const AG = { motion: new Float64Array(14), slot: 999, len: 4.6, wid: 1.9 };
  let APM = null, apP = null;
  let apEid = -1e6;
  const apHP = { x: 0, y: 0, z: 0 }, apPO = { kind: 0, pk: 1, x: 0, y: 0, z: 0, ref: null };
  const apX = {
    THREE, fleetRoot: () => globalThis.__game?.fleet?.root,
    mkEdge: (c, w, pts) => mkEdge(--apEid, -1, -1, c, w, Float32Array.from(pts)), ways: (x, z, r) => streamer?.roadWaysAround ? streamer.roadWaysAround(x, z, r) : [],
    hit: (x, z, y, r) => (apHP.x = x, apHP.z = z, !!coll?.push?.(apHP, r, y)), road: (x, z) => !coll?.kindAt || coll.kindAt(x, z) === 1,
    st, get edges() { return edges; }, get nodes() { return nodes; }, get lights() { return lights; },
    spec: id => FleetSpecs[id], tb: () => graph.tb, toast: (k, o) => onToast?.(lifeText(k, o)),
    edgesNear: (x, z, f, r) => eachNear(edgeBuckets, Mfloor(x / 250), Mfloor(z / 250), f, r),
    next: e => (AG.motion[5] = st?.car?.pos?.y || 0, chooseNextEdge(AG, e)), turnOf, laneCount, sample: sampleEdgeAt, inBox, stopRem,
    laneOff: (e, l, w, s) => (e.cr || e.ys || curbOf(e), laneOffset(e, l, w, s)),
    sig: (L, ea) => signalPhaseState(L, simTime, ea, _sigOut).veh,
    obs: (x, z, r, f) => {
      for (let i = Mfloor((x - r) / OB); i <= Mfloor((x + r) / OB); i++) for (let j = Mfloor((z - r) / OB); j <= Mfloor((z + r) / OB); j++) for (const o of obGrid.get(obKey(i, j)) || []) f(o);
      // 골목,갓길 주차 차량(장애물 격자에 없다)도 멈춘 차로 본다
      for (const q of parked) { const m = q.motion; if ((m[4] - x) ** 2 + (m[6] - z) ** 2 < r * r) { apPO.x = m[4]; apPO.z = m[6]; apPO.y = m[5]; apPO.ref = q; f(apPO); } }
    },
  };
  const apLoad = () => apP ??= import(/* @vite-ignore */ rxUrl.replace('regional.js', 'autopilot.js')).then(m => { APM = m.createAutopilot(apX); }, () => {});
  function autopilot(on, gx, gz) {
    if (APM) return APM.set(on, gx, gz);
    if (on === false) return false;
    apLoad().then(() => APM?.set(true, gx, gz));
    return true;
  }

  if (st?.pos) initSpawn(st.pos.x, st.pos.z);

  // [BLDG-A] V41 shot helper (gpu-a): the nearest active ambulance or fire engine (or police car) to the player runs with its light bar on
  // (or off). Idle emergency vehicles drive with the bar dark (spawn lights 30 %, regional runs every 3 to 5 min from a base 120 to 850 m
  // away), so a night shot of a random ambulance mostly finds it dark. Off turns off the nearest lit one. Returns { kind, d } or null.
  function siren(kind = 'ambulance', on = true) {
    let best = null, bd = Infinity;
    for (const ag of agents) if (ag.kind === kind && ag.active && ag !== ridingAgent && st && (on || ag.sr)) { const d = Mhypot(ag.motion[4] - st.pos.x, ag.motion[6] - st.pos.z); if (d < bd) { bd = d; best = ag; } }
    if (!best) return null;
    best.sr = !!on;
    return { kind, d: Mround(bd) };
  }
  return {
    siren,
    root, graph, agents, parked, wanted, update, pedLight, pedGo, get restStops() { return RST; }, get lotGates() { return LG; }, autopilot, get autopiloting() { return !!APM?.on; }, get apm() { return APM; }, breakables, setBreakableLayers: l => breakables.setLayers(l), nearestBus, toggleBusRide, readySignals, readySignalGlb, readyBusStops, readyRoadNames, readyIntersections,
    onTeleport(pos) { ridingAgent = null; lastLightPx = NaN; refreshRegional(pos.x, pos.z); initSpawn(pos.x, pos.z); },
    // 간선 끝 신호의 차량 신호값(SIGNAL_VEH), 신호 없으면 -1, 화살표가 있으면 음수 아닌 값에 +2
    tlS,
    vehOf(e) { const L = lights[e?.el]; return L ? signalPhaseState(L, simTime, e.ea, _sigOut).veh + ((L[6] ?? 1) & 1) * 2 : -1; },
    setSimTime(t) { simTime = Number(t) || 0; uNight.value = todN(); updateLightColors(); return simTime; },
    getSignalState() {
      const heads = [];
      for (let i = 0; i < activeHeadCount; i++) {
        const L = headL[i], ax = headA[i], p4 = i * 4, ph = signalPhaseState(L, simTime, ax, { veh: 1, ped: 0 }), rs = rnHead[i] ? [rnHead[i].ko, rnHead[i].en] : roadSigns[headSign[i]];
        heads.push({ x: headPose[p4], y: headPose[p4 + 1], z: headPose[p4 + 2], yaw: headPose[p4 + 3], ax, veh: ph.veh, ped: ph.ped, flags: L[6], offset: L[4], cx: L[0], cz: L[1], roadIdx: headSign[i], roadKo: rs?.[0] || '', roadEn: rs?.[1] || '', roadNums: rnHead[i]?.nums || null, plate: !headHide[i] });
      }
      return { simTime, totalSignals: lights.length, realSignalsLoaded, activeHeads: activeHeadCount, glbSignalReady, heads };
    },
    // seq, i, e, s, loop: the regional route order (planRegionalBuses), the bus's place in it, its edge and distance along it, where the route
    // goes on after its last edge (journey/bus-ride-core.js lists the next stops from these; null seq off regional routes)
    get riding() { const a = ridingAgent, r = a?.edge?.kr ? a.kro || krR[a.krt] : null; return a ? { lineNo: a.lineNo, lineName: a.lineName, showNo: shNo(a), showName: shName(a), seq: r?.seq || null, i: a.kri, e: a.edge, s: a.motion[0], loop: r?.loop | 0 } : null; },
    get roadworks() { return RW; }, get schoolRuns() { return SR; }, get nightServices() { return NS; }, get terminals() { return TB; }, get regional() { return krN > 0; },
    // [BLDG-A] regional freight zones (traffic-ext/freight.js), null until loaded: tests read zone state (meal hubs, rural)
    get freightZones() { return FX; },
    stats() {
      let activeBuses = 0, activeCars = 0, onViaduct = 0;
      for (const a of agents) if (a.active) { a.isBus ? activeBuses++ : activeCars++; if (a.edge?.ys) onViaduct++; }
      return {
        nodes: nodes.length, edges: edges.length, viaductEdges: vEdges.length, onViaduct,
        hanBridgeEdges: edges.filter(e => e.bridge).length, hanMaskedEdges: graph.maskedHanEdges,
        lights: lights.length, realSignalsLoaded, activeHeads: activeHeadCount, activeLights: activeHeadCount >> 1, busStops: busStops.length, realBusStops, regionalBus: krB && { routes: krR.length, numbered: krR.filter(r => r.est === 1).length, stops: krB.stops, edges: krB.edges, ms: +krB.ms.toFixed(1) }, cyclists: cyc?.stats || null, rush: krN && RX?.rushDensity ? { hour: rushH, density: RX.rushDensity(rushH) } : null, taxiRanks: taxiRk && { ranks: taxiRk.ranks.length, ...taxiRk.stats }, regionalCoach: krCo && { terminals: krCo.terminals, routes: krCo.routes, viaX: krCo.viaX, names: krCo.names }, restStops: RST && { ...RST.stats, lots: RST.lots.size, bound: [...RST.lots.values()].reduce((t, L) => t + L.A.filter(a => a.im).length, 0), shown: [...RST.lots.values()].reduce((t, L) => t + L.A.filter(a => a.im && a.show).length, 0) }, lotGates: LG && { ...LG.stats, bound: [...LG.lots.values()].reduce((t, L) => t + L.A.filter(a => a.im).length, 0), shown: [...LG.lots.values()].reduce((t, L) => t + L.A.filter(a => a.im && a.show).length, 0) }, intercity: IC && { ...IC.stats, here: IC.dirs.filter(d => d.entry).map(d => d.f + '-' + d.t), coaches: agents.filter(a => a.ic && a.active).length },
        aptParking: { candidates: pkAN, placed: pkAP },
        activeBuses, activeCars, riding: !!ridingAgent, emergency: EM?.stats || null, roadworks: RW?.stats || null, schoolRuns: SR?.stats || null, schoolZones: { cells: szG.size, edges: szN }, nightServices: NS?.stats || null, terminals: TB?.stats || null, coachPlan: krCo && { terminals: krCo.terminals, routes: krCo.routes, viaX: krCo.viaX, names: krCo.names, miss: (krCo.miss || []).slice(0, 8) }, perf: { ...perfN },
      };
    },
    dispose() {
      disposed = true; beams?.dispose(); ridingAgent = null; scene.remove(root); scene.onBeforeRender = sceneBR; siren(); breakables.dispose(); cyc?.dispose(); RW?.dispose(); LG?.dispose?.(); SR?.dispose(); NS?.dispose(); TB?.dispose(scene);
      const ms = [...meshList, poleMesh, lampMesh, signMesh];
      for (const o of [...ms, ...new Set([...ms.map(m => m.geometry), ...meshList.flatMap(m => [m.lo?.[0], m.hi?.[0], m.hi?.[1], m.hiIM, m.rIM, m.rIM?.geometry, m.rIM?.material]).filter(Boolean)]), poleR, busG, trafficMat, signalPoleMat, lampMat, glbLensMat, signMat, signTex]) o.dispose();
      displays.tex.dispose();
      glbVehMat?.dispose();
    },
  };
}
