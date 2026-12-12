// 서울 시민 생활 시뮬레이션. 오프라인 도구(scripts, research/seoulsim)와 게임(public/npc/npc-sim.js)이 함께 쓴다. Vite 번들에는 들어가지 않는다.
// 용도: scripts/bake-citizen-curves.mjs가 20만 명의 하루를 돌려 '시간대별 야외 인구 곡선'을 굽는다.
// 런타임은 굽힌 곡선 × 청크 수용력만 쓴다(시민 개체 상태 없음, 성능 비용 ≈ 0).
//
// 규모 전략: 시민 1명 = 10바이트(SoA 타입 배열). 위치, 활동은 매 프레임 갱신하지 않고 (seed, 일과 템플릿, 시각)에서
// 닫힌 형식으로 계산한다. 질의는 '질의 영역과 집, 직장 구역이 겹치는 시민'만 평가하므로 비용이 도시 인구가 아니라
// 주변 규모에 비례한다(20만 명 기준 수천 명 평가).
//
// 입력 capacity.bin(CIT-1 추정 수용력)과 아래 역할 비율, 일과 시각은 **추정치**다. 실측 생활인구가 아니며
// HUD에는 '추정'으로 표기한다. 역할 비율은 서울 연령 구성 규모를 참고한 근사, 일과 시각은 일반적인 출퇴근 패턴의 가정.

export const ROLE = { WORKER: 0, STUDENT: 1, CHILD: 2, RETIREE: 3, HOMEMAKER: 4, SHOPKEEPER: 5, NIGHT: 6 };
export const ROLE_MIX = [0.47, 0.10, 0.08, 0.17, 0.08, 0.07, 0.03]; // 추정 근사 (합 1)
// 화면 아키타입 묶음(src/npc 'kr-*' 9종의 arGrp 순서): 0 사무, 1 청년, 2 현장 근로, 3 아동, 4 노년
export const GROUPS = ['office', 'youth', 'worker', 'child', 'senior'];
// 역할 → 묶음 확률(시각 표현용 가정): 직장인 사무 75%/현장 25%, 가사 성인 60%/노년 40%, 자영업 현장 50%/사무 50%
export const ROLE_GROUP = [[0.75, 0, 0.25, 0, 0], [0, 1, 0, 0, 0], [0, 0, 0, 1, 0], [0, 0, 0, 0, 1], [0.6, 0, 0, 0, 0.4], [0.5, 0, 0.5, 0, 0], [0, 0, 1, 0, 0]];
export function groupOf(P, i) { const p = ROLE_GROUP[P.role[i]], u = (P.seeds[i] >>> 8) / 16777216; let acc = 0; for (let g = 0; g < 5; g++) if ((acc += p[g]) > u) return g; return 4; }
export const ACT = { HOME: 0, WORK: 1, TRANSIT: 2, OUT: 3, SCHOOL: 4 };
export const NO_CHUNK = 0xffff;
const ZONE = 4;           // 구역 = 4×4 청크(2km)
const SEG = 5, MAX_SEG = 14;

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash2 = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35); h ^= h >>> 15; return Math.imul(h, 0x27d4eb2f) >>> 0; };

export function decodeCapacity(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x50414353) throw new Error('capacity.bin: bad magic');
  const n = dv.getUint32(8, true);
  const c = { n, estimated: !!(dv.getUint16(6, true) & 1), tx: new Int16Array(n), tz: new Int16Array(n), res: new Float32Array(n), jobs: new Float32Array(n), stu: new Float32Array(n), retail: new Float32Array(n), leisure: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const o = 24 + i * 20;
    c.tx[i] = dv.getInt16(o, true); c.tz[i] = dv.getInt16(o + 2, true);
    c.res[i] = dv.getUint32(o + 4, true); c.jobs[i] = dv.getUint32(o + 8, true); c.stu[i] = dv.getUint32(o + 12, true);
    c.retail[i] = dv.getUint16(o + 16, true); c.leisure[i] = dv.getUint16(o + 18, true);
  }
  return c;
}

// 가중치 배열 → 누적 분포 표본
function cdf(w) { const o = new Float64Array(w.length); let s = 0; for (let i = 0; i < w.length; i++) o[i] = s += w[i]; return o; }
// 구간 [lo, hi)는 누적합이 0부터 다시 시작한다(OD 행, 구역 CSR 모두) → 기준값 0
function pick(c, u, lo = 0, hi = c.length) {
  const end = hi, x = u * c[end - 1];
  while (lo < hi) { const m = (lo + hi) >> 1; if (c[m] <= x) lo = m + 1; else hi = m; }
  return Math.min(lo, end - 1);
}

/**
 * 도시 전역 인구 생성. personas: [{ role, lat?, lon? , district }] 압축 목록(선택), districts: [{ name, x, z }] 월드 좌표 중심(선택)
 * 반환 객체의 타입 배열만 상태로 보관한다(시민당 10바이트).
 */
export function createPopulation(cap, { count = 200000, seed = 2026, personas = [], districts = [], roleMix = ROLE_MIX } = {}) {
  const C = cap.n, key = (x, z) => x + ',' + z, idx = new Map();
  for (let i = 0; i < C; i++) idx.set(key(cap.tx[i], cap.tz[i]), i);
  // 구역(4×4 청크)
  const zOf = new Uint16Array(C), zMap = new Map(), zx = [], zz = [], zw = [], zgx = [], zgz = [];
  for (let i = 0; i < C; i++) {
    const k = key(Math.floor(cap.tx[i] / ZONE), Math.floor(cap.tz[i] / ZONE));
    let z = zMap.get(k); if (z === undefined) { z = zx.length; zMap.set(k, z); zx.push(0); zz.push(0); zw.push(0); zgx.push(Math.floor(cap.tx[i] / ZONE)); zgz.push(Math.floor(cap.tz[i] / ZONE)); }
    zOf[i] = z; const w = cap.res[i] + cap.jobs[i] + 1;
    zx[z] += (cap.tx[i] + 0.5) * w; zz[z] += (cap.tz[i] + 0.5) * w; zw[z] += w;
  }
  const Z = zx.length;
  for (let z = 0; z < Z; z++) { zx[z] /= zw[z]; zz[z] /= zw[z]; }
  // 구역별 청크 CSR (청크 → 구역 내 누적 가중 표본)
  const zStart = new Uint32Array(Z + 1), zChunks = new Uint16Array(C);
  for (let i = 0; i < C; i++) zStart[zOf[i] + 1]++;
  for (let z = 0; z < Z; z++) zStart[z + 1] += zStart[z];
  const fill = zStart.slice(0, Z);
  for (let i = 0; i < C; i++) zChunks[fill[zOf[i]]++] = i;
  const zCdf = arr => { const o = new Float64Array(C); for (let z = 0; z < Z; z++) { let s = 0; for (let k = zStart[z]; k < zStart[z + 1]; k++) o[k] = s += arr[zChunks[k]]; } return o; };
  const zJobs = zCdf(cap.jobs), zStu = zCdf(cap.stu), zRetail = zCdf(cap.retail), zLeis = zCdf(cap.leisure);
  const zTot = (cd) => { const o = new Float64Array(Z); for (let z = 0; z < Z; z++) o[z] = zStart[z + 1] > zStart[z] ? cd[zStart[z + 1] - 1] : 0; return o; };
  // 중력 모형 OD 누적표: P(목적 구역 | 출발 구역) ∝ 수용력 × exp(-거리/감쇠), 감쇠(청크 단위 500m): 직장 16(8km), 학교 5(2.5km), 아동 2(1km)
  const od = (tot, decay) => {
    const o = new Float64Array(Z * Z);
    for (let a = 0; a < Z; a++) { let s = 0; for (let b = 0; b < Z; b++) { const d = Math.hypot(zx[a] - zx[b], zz[a] - zz[b]); o[a * Z + b] = s += tot[b] * Math.exp(-d / decay); } }
    return o;
  };
  const jobsTot = zTot(zJobs), stuTot = zTot(zStu);
  const odJob = od(jobsTot, 16), odSchool = od(stuTot, 5), odKid = od(stuTot, 2);
  // 페르소나: 청크 → 가장 가까운 자치구 중심의 페르소나 목록(역할별)
  const personaPool = new Map(); // `${district}|${role}` → [index]
  personas.forEach((p, i) => { const k = p.district + '|' + p.role; (personaPool.get(k) || personaPool.set(k, []).get(k)).push(i); });
  const distOfChunk = new Int16Array(C).fill(-1);
  if (districts.length) for (let i = 0; i < C; i++) {
    const x = (cap.tx[i] + 0.5) * 500, z = (cap.tz[i] + 0.5) * 500; let best = -1, bd = Infinity;
    districts.forEach((d, j) => { const dd = (d.x - x) ** 2 + (d.z - z) ** 2; if (dd < bd) { bd = dd; best = j; } });
    distOfChunk[i] = best;
  }

  const N = count, home = new Uint16Array(N), work = new Uint16Array(N), role = new Uint8Array(N), persona = new Uint8Array(N).fill(255), seeds = new Uint32Array(N);
  const resCdf = cdf(cap.res), roleCdf = cdf(roleMix);
  const sampleIn = (zc, z, u) => (zStart[z + 1] > zStart[z] && zc[zStart[z + 1] - 1] > 0 ? zChunks[pick(zc, u, zStart[z], zStart[z + 1])] : NO_CHUNK);
  for (let i = 0; i < N; i++) {
    const r = mulberry32(hash2(seed, i));
    const h = pick(resCdf, r()), ro = pick(roleCdf, r()), hz = zOf[h];
    home[i] = h; role[i] = ro; seeds[i] = (r() * 4294967296) >>> 0;
    let w = NO_CHUNK;
    if (ro === ROLE.WORKER || ro === ROLE.NIGHT) w = sampleIn(zJobs, pick(odJob, r(), hz * Z, hz * Z + Z) - hz * Z, r());
    else if (ro === ROLE.STUDENT) w = sampleIn(zStu, pick(odSchool, r(), hz * Z, hz * Z + Z) - hz * Z, r());
    else if (ro === ROLE.CHILD) w = sampleIn(zStu, pick(odKid, r(), hz * Z, hz * Z + Z) - hz * Z, r());
    else if (ro === ROLE.SHOPKEEPER) w = sampleIn(zRetail, hz, r());
    work[i] = w;
    const d = distOfChunk[h];
    if (d >= 0) { const pool = personaPool.get(districts[d].name + '|' + ro); if (pool?.length) persona[i] = pool[Math.floor(r() * pool.length)]; }
  }
  // 구역 CSR 색인(집 구역, 직장 구역), 지역 질의 후보 축소용
  const byZone = (arr) => {
    const st = new Uint32Array(Z + 1), ids = new Uint32Array(N); let n = 0;
    for (let i = 0; i < N; i++) if (arr[i] !== NO_CHUNK) st[zOf[arr[i]] + 1]++;
    for (let z = 0; z < Z; z++) st[z + 1] += st[z];
    const f = st.slice(0, Z);
    for (let i = 0; i < N; i++) if (arr[i] !== NO_CHUNK) { ids[f[zOf[arr[i]]]++] = i; n++; }
    return { st, ids: ids.subarray(0, n) };
  };
  const realPerAgent = (cap.res.reduce((s, v) => s + v, 0) || N) / N;
  return {
    cap, N, Z, idx, zOf, zx, zz, zMap, zgx, zgz, _stamp: new Uint32Array(N), _q: 0, zStart, zChunks, zRetail, zLeis, home, work, role, persona, seeds,
    byHome: byZone(home), byWork: byZone(work), realPerAgent, seed,
    bytesPerAgent: (home.BYTES_PER_ELEMENT + work.BYTES_PER_ELEMENT + role.BYTES_PER_ELEMENT + persona.BYTES_PER_ELEMENT + seeds.BYTES_PER_ELEMENT),
  };
}

// ── 일과(닫힌 형식) ───────────────────────────────────────────────
// seg 버퍼: [t0, t1, act, chunkA, chunkB] × MAX_SEG, 시각은 시간(h). 반환값 = 구간 수.
const gauss = (r, m, s) => m + s * ((r() + r() + r() - 1.5) * 1.4142);
function chunkDistKm(P, a, b) { const c = P.cap; return Math.hypot(c.tx[a] - c.tx[b], c.tz[a] - c.tz[b]) * 0.5; }
function nearbyRetail(P, anchor, r) {
  const z = P.zOf[anchor], s = P.zStart[z], e = P.zStart[z + 1];
  if (e <= s || P.zRetail[e - 1] <= 0 || r() < 0.35) return anchor;
  return P.zChunks[pick(P.zRetail, r(), s, e)];
}
function nearbyLeisure(P, anchor, r) {
  const z = P.zOf[anchor], s = P.zStart[z], e = P.zStart[z + 1];
  if (e <= s || P.zLeis[e - 1] <= 0 || r() < 0.5) return anchor;
  return P.zChunks[pick(P.zLeis, r(), s, e)];
}

// 주말 일과 매개변수: research/seoulsim/fit-weekend.mjs가 2025 서울 생활인구 주말 곡선(짝수 번째 구 13곳)에 맞춘 값.
// 맞추지 않은 홀수 번째 구 12곳에서 곡선 모양 중앙 r 0.92 (맞추기 전 규칙 0.54). 6만 명, 150회 무작위 탐색, 시드 2026.
// work 직장인 주말 근무 비율, shopWork 자영업 주말 영업, acad 학생 주말 학원, o1 낮 외출(시작 평균, 표준편차, 최소, 추가 시간, 먼 곳 비율),
// o2 저녁 외출, farDecay 먼 나들이 목적지 중력 감쇠(구역 중심 거리, 청크 단위 500m)
export const WEEKEND = { work: 0.249, shopWork: 0.661, acad: 0.292, o1: [0.768, 12.158, 2.664, 1.896, 3.566, 0.497], o2: [0.364, 18.743, 0.896, 1.854, 1.648, 0.295], farDecay: 16.72 };
// 먼 나들이 목적지: 구역 상업, 여가 수용력 × exp(-거리/감쇠) 중력 표본 (zStart 배열마다 한 번 계산해 둔다)
const farMemo = new WeakMap();
function farDest(P, anchor, r) {
  let F = farMemo.get(P.zStart);
  if (!F || F.decay !== WEEKEND.farDecay) {
    const Z = P.zStart.length - 1, cx = new Float64Array(Z), cz = new Float64Array(Z), wt = new Float64Array(Z), at = new Float64Array(P.cap.n);
    for (let z = 0; z < Z; z++) {
      const s = P.zStart[z], e = P.zStart[z + 1]; let n = 0;
      for (let k = s; k < e; k++) { const c = P.zChunks[k]; cx[z] += P.cap.tx[c]; cz[z] += P.cap.tz[c]; n++; at[k] = (k > s ? at[k - 1] : 0) + P.cap.retail[c] + P.cap.leisure[c]; }
      if (n) { cx[z] /= n; cz[z] /= n; } wt[z] = e > s ? at[e - 1] : 0;
    }
    const od = new Float64Array(Z * Z);
    for (let a = 0; a < Z; a++) { let t = 0; for (let b = 0; b < Z; b++) od[a * Z + b] = t += wt[b] * Math.exp(-Math.hypot(cx[a] - cx[b], cz[a] - cz[b]) / WEEKEND.farDecay); }
    F = { Z, od, at, decay: WEEKEND.farDecay }; farMemo.set(P.zStart, F);
  }
  const a = P.zOf[anchor], b = pick(F.od, r(), a * F.Z, a * F.Z + F.Z) - a * F.Z, s = P.zStart[b], e = P.zStart[b + 1];
  return e > s && F.at[e - 1] > 0 ? P.zChunks[pick(F.at, r(), s, e)] : anchor;
}

// 학교 방학 달력 (게임만 건다, 연구 시뮬레이션은 걸지 않아 결과가 그대로): term(day, uni) -> 그날 방학이면 true.
// 학생(STUDENT)은 대학생과 고등학생이 섞여 있어 사람마다 반은 대학 달력(추정: 재학생 수가 비슷함, 대학 약 290만, 중고 약 260만).
let TERM = null;
export const setTerm = fn => { TERM = typeof fn === 'function' ? fn : null; };
export function daySchedule(P, i, day, weekend, seg) {
  const r = mulberry32(hash2(P.seeds[i], day)), h = P.home[i], w = P.work[i], ro = P.role[i];
  // 방학인 날의 학생, 아이는 집 중심 일과 (학생 일부는 방학 특강 학원)
  const vac = !!(TERM && !weekend && (ro === ROLE.CHILD || ro === ROLE.STUDENT) && TERM(day, ro === ROLE.STUDENT && (P.seeds[i] & 1) === 1));
  let n = 0, t = 0, at = h;
  const push = (t1, act, a, b = a) => { t1 = Math.min(24, t1); if (n < MAX_SEG && t1 > t) { const o = n * SEG; seg[o] = t; seg[o + 1] = t1; seg[o + 2] = act; seg[o + 3] = a; seg[o + 4] = b; n++; t = t1; } };
  const go = (dest, actAfter, until) => {
    if (dest === NO_CHUNK) dest = h;
    if (dest !== at) push(t + 0.12 + chunkDistKm(P, at, dest) / 22, ACT.TRANSIT, at, dest);
    at = dest; push(until, actAfter, dest);
  };
  const outing = (start, dur, dest) => { push(Math.max(t, start), at === h ? ACT.HOME : ACT.WORK, at); go(dest, ACT.OUT, start + dur); };
  const commuter = (ro === ROLE.WORKER || ro === ROLE.STUDENT || ro === ROLE.CHILD || ro === ROLE.SHOPKEEPER) && !weekend && !vac && w !== NO_CHUNK;
  if (ro === ROLE.NIGHT && !weekend && w !== NO_CHUNK) {
    // 야간 근무: 전날 밤 출근분은 앞 구간(0~퇴근)으로, 당일 밤 출근은 뒤 구간으로
    const off = gauss(r, 6.6, 0.4), on = gauss(r, 21.4, 0.5);
    at = w; push(off, ACT.WORK, w); go(h, ACT.HOME, off);
    // 퇴근 직후부터 다음 출근까지 한 번에 채우면 오후 외출이 밤으로 밀린다.
    // 외출 뒤 집으로 돌아와야 다음 출근의 출발점도 집이 된다.
    if (r() < 0.4) {
      outing(15 + r() * 2, 0.6 + r(), nearbyRetail(P, h, r));
      go(h, ACT.HOME, t);
    }
    push(on - 0.12 - chunkDistKm(P, h, w) / 22, ACT.HOME, h); go(w, ACT.WORK, 24);
    return n;
  }
  if (commuter) {
    const kid = ro === ROLE.CHILD, stu = ro === ROLE.STUDENT, shop = ro === ROLE.SHOPKEEPER;
    const leave = shop ? gauss(r, 9.4, 0.5) : kid ? gauss(r, 8.25, 0.2) : stu ? gauss(r, 7.6, 0.4) : gauss(r, 7.9, 0.6);
    const end = shop ? gauss(r, 21.3, 0.6) : kid ? gauss(r, 14.3, 0.5) : stu ? gauss(r, 16.6, 1.2) : gauss(r, 18.7, 0.8);
    push(leave, ACT.HOME, h);
    go(w, kid || stu ? ACT.SCHOOL : ACT.WORK, Math.max(leave + 1, 11.8 + r() * 0.4));
    if (!kid && !shop && r() < (stu ? 0.5 : 0.72)) { const l = nearbyRetail(P, w, r), s0 = t; go(l, ACT.OUT, s0 + 0.35 + r() * 0.5); go(w, kid || stu ? ACT.SCHOOL : ACT.WORK, Math.max(t + 0.5, end)); }
    else push(Math.max(t + 0.5, end), kid || stu ? ACT.SCHOOL : ACT.WORK, w);
    if (stu && r() < 0.5) go(nearbyRetail(P, h, r), ACT.SCHOOL, Math.min(22.5, t + 2 + r() * 2)); // 방과 후 학원(실내)
    else if (!kid && r() < (shop ? 0.1 : 0.35)) go(nearbyRetail(P, r() < 0.6 ? w : h, r), ACT.OUT, t + 0.8 + r() * 1.7);
    if (kid && r() < 0.5) { go(h, ACT.HOME, t + 1); go(nearbyLeisure(P, h, r), ACT.OUT, t + 1.2 + r() * 0.8); }
    go(h, ACT.HOME, 24);
    return n;
  }
  if (weekend && ro !== ROLE.NIGHT) {
    const Wk = WEEKEND;
    // 주말 근무: 서비스업 직장인 일부, 자영업 대부분
    if (w !== NO_CHUNK && ((ro === ROLE.WORKER && r() < Wk.work) || (ro === ROLE.SHOPKEEPER && r() < Wk.shopWork))) {
      const leave = gauss(r, 9.6, 0.9), end = gauss(r, 18.6, 1.1);
      push(leave, ACT.HOME, h); go(w, ACT.WORK, Math.max(leave + 3, end));
      if (r() < 0.3) go(farDest(P, w, r), ACT.OUT, t + 0.8 + r() * 1.5);
      go(h, ACT.HOME, 24); return n;
    }
    if (ro === ROLE.RETIREE && r() < 0.5) { outing(gauss(r, 6.8, 0.6), 0.7 + r() * 0.8, nearbyLeisure(P, h, r)); go(h, ACT.HOME, t + 0.1); }
    if (ro === ROLE.STUDENT && r() < Wk.acad) { push(gauss(r, 10, 0.8), ACT.HOME, h); go(nearbyRetail(P, h, r), ACT.SCHOOL, t + 2.5 + r() * 3); go(h, ACT.HOME, t + 0.3); }
    for (const [p, mu, sd, d0, dx, far] of [Wk.o1, Wk.o2]) {
      if (r() >= p) continue;
      const st = Math.max(t + 0.2, gauss(r, mu, sd)); if (st > 22.5) continue;
      const dest = r() < far ? farDest(P, h, r) : r() < 0.5 ? nearbyLeisure(P, h, r) : nearbyRetail(P, h, r);
      outing(st, d0 + r() * dx, dest); go(h, ACT.HOME, t + 0.1);
    }
    push(24, ACT.HOME, h);
    return n;
  }
  // 방학 특강, 학원 (학생 반, 오전부터 몇 시간, 추정)
  if (vac && ro === ROLE.STUDENT && r() < 0.5) { push(gauss(r, 9.8, 0.8), ACT.HOME, h); go(nearbyRetail(P, h, r), ACT.SCHOOL, t + 2.5 + r() * 3); go(h, ACT.HOME, t + 0.3); }
  // 집 중심 일과(은퇴, 가사, 주말 전원, 방학인 학생)
  if (ro === ROLE.RETIREE && r() < 0.6) { outing(gauss(r, 6.6, 0.5), 0.7 + r() * 0.8, nearbyLeisure(P, h, r)); go(h, ACT.HOME, t + 0.1); } // 아침 산책
  if (r() < (weekend ? 0.55 : ro === ROLE.HOMEMAKER ? 0.75 : 0.5)) { outing(gauss(r, weekend ? 13 : 10.6, 1), 0.8 + r() * (weekend ? 3 : 1.2), weekend && w !== NO_CHUNK && r() < 0.3 ? nearbyRetail(P, w, r) : nearbyRetail(P, h, r)); go(h, ACT.HOME, t + 0.1); }
  if (ro === ROLE.HOMEMAKER && !weekend && r() < 0.4) { outing(14.3, 0.6, nearbyLeisure(P, h, r)); go(h, ACT.HOME, t + 0.1); }
  // 저녁 나들이: 평일 17시대, 주말은 늦은 저녁(번화가 밤 활동)까지
  if (r() < (weekend ? 0.45 : ro === ROLE.RETIREE ? 0.3 : 0.45)) { outing(gauss(r, weekend ? 18.8 : 17.3, weekend ? 1.2 : 0.6), 0.6 + r() * (weekend ? 2.4 : 1.2), nearbyRetail(P, h, r)); go(h, ACT.HOME, t + 0.1); }
  push(24, ACT.HOME, h);
  return n;
}

/** 시민 i의 시각 hour(0~24) 상태. out = [act, chunkA, chunkB, frac] */
// 하루 일과 기억: 같은 날 같은 사람의 일과는 한 번만 계산한다(stateAt 전용, 인구마다 최근 16384명).
// 게임에서 군중 갱신, 일과표(48칸), 상황판이 같은 사람을 여러 시각으로 되물어도 일과 계산은 한 번이다.
const schedMemo = new WeakMap(), SCHED_MAX = 16384, schedTmp = new Float32Array(SEG * MAX_SEG);
function schedOf(P, i, day, weekend) {
  const dk = day * 2 + (weekend ? 1 : 0); let M = schedMemo.get(P);
  if (!M || M.dk !== dk) schedMemo.set(P, M = { dk, m: new Map() });
  let s = M.m.get(i);
  if (!s) { s = schedTmp.slice(0, daySchedule(P, i, day, weekend, schedTmp) * SEG); if (M.m.size >= SCHED_MAX) M.m.delete(M.m.keys().next().value); M.m.set(i, s); }
  return s;
}
// 캐시 원본은 노출하지 않고, 짧은 이동까지 포함한 실제 구간을 게임 일과표에 전달한다.
export function copySchedule(P, i, day, weekend, seg) {
  const s = schedOf(P, i, day, weekend);
  seg.set(s);
  return s.length;
}
export function stateAt(P, i, day, weekend, hour, seg, out) {
  const s = schedOf(P, i, day, weekend), n = s.length / SEG; seg.set(s);
  for (let k = 0; k < n; k++) {
    const o = k * SEG;
    if (hour < seg[o + 1]) { out[0] = seg[o + 2]; out[1] = seg[o + 3]; out[2] = seg[o + 4]; out[3] = (hour - seg[o]) / Math.max(1e-6, seg[o + 1] - seg[o]); return out; }
  }
  out[0] = ACT.HOME; out[1] = out[2] = P.home[i]; out[3] = 0; return out;
}

// 이동 구간에서 '지상에 보이는' 청크: 1.5km 이하 도보, 버스는 경로 전체, 그 이상은 출발, 도착 근처 6분씩만(나머지 지하철)
export function visibleChunk(P, st, hour) {
  const [act, a, b, f] = st;
  if (act === ACT.OUT) return a;
  if (act !== ACT.TRANSIT) return -1;
  const dkm = chunkDistKm(P, a, b);
  if (dkm > 1.5) { const dur = 0.12 + dkm / 22, edge = 0.1 / dur; return f < edge ? a : f > 1 - edge ? b : -1; }
  if (a === b) return a;
  const c = P.cap, x = Math.round(c.tx[a] + (c.tx[b] - c.tx[a]) * f), z = Math.round(c.tz[a] + (c.tz[b] - c.tz[a]) * f);
  const k = P.idx.get(x + ',' + z); return k === undefined ? -1 : k;
}

/**
 * 지역 질의: 청크 목록(chunks: 청크 인덱스 배열) 주변에서 지금 '밖에 보이는' 시민.
 * 반환 { outdoor: Map(chunk → 수), byAct, sample: [{ i, chunk, act, role, persona, frac }], evaluated }
 */
// 청크들의 구역과 그 이웃 구역(경로, 나들이가 구역 경계를 넘음)
function zonesOf(P, chunks) {
  const zones = new Set();
  for (const c of chunks) { const z = P.zOf[c]; zones.add(z); }
  for (const z of [...zones]) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const n = P.zMap.get((P.zgx[z] + dx) + ',' + (P.zgz[z] + dy)); if (n !== undefined) zones.add(n); }
  return zones;
}
// queryLocal이 볼 사람들의 하루 일과를 미리 계산해 둔다(생성기, 128명마다 yield). 결과는 schedOf 기억과 같아 질의 결과는 그대로고,
// 구역을 처음 지날 때 수천 명 일과를 한 프레임에 계산하던 것(첫 질의 약 44 ms)을 여러 프레임에 나눈다
export function* warmLocal(P, chunks, day, weekend) {
  let n = 0;
  for (const z of zonesOf(P, chunks)) for (const { st: s, ids } of [P.byHome, P.byWork]) for (let k = s[z]; k < s[z + 1]; k++) { if (n >= 12000) return; schedOf(P, ids[k], day, weekend); if (!(++n & 127)) yield; } // 기억 한도(16384) 안에서만
}
export function queryLocal(P, chunks, day, weekend, hour, { sampleMax = 256 } = {}) {
  const want = new Set(chunks), zones = zonesOf(P, chunks);
  const seg = new Float32Array(SEG * MAX_SEG), st = [0, 0, 0, 0], stamp = P._stamp, q = P._q = (P._q + 1) >>> 0 || 1;
  const outdoor = new Map(), byAct = [0, 0, 0, 0, 0], sample = [];
  let evaluated = 0;
  const visit = i => {
    if (stamp[i] === q) return; stamp[i] = q; evaluated++;
    stateAt(P, i, day, weekend, hour, seg, st);
    const c = visibleChunk(P, st, hour);
    if (c < 0 || !want.has(c)) return;
    outdoor.set(c, (outdoor.get(c) || 0) + 1); byAct[st[0]]++;
    if (sample.length < sampleMax) sample.push({ i, chunk: c, act: st[0], role: P.role[i], persona: P.persona[i], frac: st[3] });
  };
  for (const z of zones) {
    for (const { st: s, ids } of [P.byHome, P.byWork]) for (let k = s[z]; k < s[z + 1]; k++) visit(ids[k]);
  }
  return { outdoor, byAct, sample, evaluated };
}

/** 도시 전역 활동 비율(무작위 표본) → 추정 실제 인원 */
export function cityStats(P, day, weekend, hour, samples = 4096) {
  const seg = new Float32Array(SEG * MAX_SEG), st = [0, 0, 0, 0], by = [0, 0, 0, 0, 0], r = mulberry32(hash2(P.seed ^ 0x51ed, day * 97 + Math.floor(hour * 4)));
  for (let s = 0; s < samples; s++) by[stateAt(P, Math.floor(r() * P.N), day, weekend, hour, seg, st)[0]]++;
  const scale = (P.N * P.realPerAgent) / samples;
  return { agents: P.N, people: Math.round(P.N * P.realPerAgent), byAct: by.map(v => Math.round(v * scale)), estimated: true };
}
