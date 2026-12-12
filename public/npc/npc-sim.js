// 거리의 시민을 생활 시뮬레이션 속 사람으로 (번들 밖 모듈, src/npc/index.js가 불러온다).
// public/npc/citizen-sim.js의 도시 인구 모형(집, 직장이나 학교, 하루 일과)을 브라우저에서 6만 명 규모로 만들고,
// 지금 이 청크 밖에 나와 있는 사람만 골라 군중 자리에 세운다. 한 모형 시민은 실제 약 150명을 대표하므로
// 같은 일과(집, 직장, 출발 시각)를 가진 여러 사람으로 펼친다(대표 시민 확장). 이름, 나이, 가구는 시드에서 결정적이다.
// 그래서 같은 시각 같은 거리에 다시 오면 같은 사람이 같은 이유로 걷고 있다. 나이, 성별, 이름 분포는 추정치다.
import { createPopulation, decodeCapacity, copySchedule, stateAt, queryLocal, warmLocal, groupOf, ACT, ROLE, NO_CHUNK, ROLE_GROUP, setTerm } from './citizen-sim.js';
import { planOutings } from './daily-life.js';
import { isSchoolBreak, dayOfYearMs, kstDate } from '../lib/kr-holidays.js';
// 시민 일과에 학교 방학 달력 (day = 올해 day-of-year, 아래 prep): 방학인 날 학생과 아이는 등교하지 않는다
setTerm((day, uni) => isSchoolBreak(dayOfYearMs(day), uni));
// [NSIM] 전국 서버 피드(docs/research/NATION-SIM-GPU.md 8절 1, 2단계). ?nationsim=<wss 주소 또는 1> 또는 localStorage 'nationsim'일 때만 켠다.
// 켜져 있고 피드(window.__game.nationsim)가 사람을 주면 6만 명 모형을 만들지 않고 서버 이동 구간을 군중 자리에 세운다(시각은 세계 시계).
// 피드가 비면 기존 모형으로 돌아간다. 꺼져 있으면 아래 [NSIM] 줄은 하나도 실행되지 않는다.
const nsFlag = () => { try { const v = new URLSearchParams(location.search).get('nationsim') ?? localStorage.getItem('nationsim'); return !!v && v !== '0'; } catch { return false; } };
const NS_ACT = { home: ACT.HOME, work: ACT.WORK, school: ACT.SCHOOL, shop: ACT.OUT, leisure: ACT.OUT, transit: ACT.TRANSIT };

// 성씨 비율: 2015 인구주택총조사 성씨 통계의 상위 성씨 근사(%), 나머지는 기타 성씨로 고르게
const SUR = [['김', 21.5], ['이', 14.7], ['박', 8.4], ['최', 4.7], ['정', 4.3], ['강', 2.4], ['조', 2.1], ['윤', 2.1], ['장', 2.0], ['임', 1.7], ['한', 1.5], ['오', 1.5], ['서', 1.5], ['신', 1.4], ['권', 1.4], ['황', 1.4], ['안', 1.3], ['송', 1.3], ['전', 1.1], ['홍', 1.1], ['유', 1.1], ['고', 0.9], ['문', 0.9], ['양', 0.9], ['손', 0.9], ['배', 0.8], ['백', 0.8], ['허', 0.6], ['남', 0.5], ['노', 0.5], ['심', 0.5], ['하', 0.5], ['곽', 0.4], ['성', 0.4], ['차', 0.4], ['주', 0.4], ['우', 0.4], ['구', 0.4], ['민', 0.3], ['류', 0.3], ['나', 0.3], ['진', 0.3], ['지', 0.3], ['엄', 0.3], ['채', 0.3], ['원', 0.3], ['천', 0.3], ['방', 0.2], ['공', 0.2], ['현', 0.2]];
const G1 = { m: '민서지현도준영성동재우승태진상정건시예하주', f: '지서민수은하유예채소다혜나윤가현미영아수' };
const G2 = { m: '준호민우현진훈석수빈혁성원재완규영환기철', f: '연윤아은진희영서빈린원경정숙미지현주나수' };
const JOB = ['회사원', '학생', '어린이', '은퇴', '가사', '자영업', '야간 근무'];
const AGE = [[24, 62], [13, 24], [6, 12], [65, 88], [30, 72], [32, 68], [25, 58]];
const HH = [[1, 40.5], [2, 26.5], [3, 18.5], [4, 11.8], [5, 2.7]]; // 2025 센서스 서울 가구원수 비율(%)
const FT = ['1인 가구', '부부 가구', '3인 가구', '4인 가구', '5인 이상 가구'];
// 일과 활동 → 게임 활동 키(templates.json ib, ui.ak)
const today = () => {
  const { y, m, d } = kstDate();
  return (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5;
};
const ACTK = ['home_rest', 'work_focus', 'commute_transit', 'errand_shop', 'work_focus'];

const mix = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35); h ^= h >>> 15; return Math.imul(h, 0x27d4eb2f) >>> 0; };
const wpick = (arr, u) => { let t = 0; for (const x of arr) t += x[1]; let r = u * t; for (const x of arr) if ((r -= x[1]) < 0) return x[0]; return arr[arr.length - 1][0]; };
const fmtH = h => { const m = Math.round(h * 60) % 1440; return `${(m / 60) | 0}시${m % 60 ? ' ' + (m % 60) + '분' : ''}`; };

export function create(capBuf, o = {}) {
  const cap = decodeCapacity(capBuf), dongs = o.dongs || [];
  // [NSIM] 플래그가 켜져 있으면 모형(P)은 피드가 빌 때 처음 만든다. 꺼져 있으면 지금처럼 바로 만든다
  const nsOn = o.nationsim ?? nsFlag(), mkP = () => createPopulation(cap, { count: o.count || 60000, seed: 2026 }), feed = () => (nsOn && (o.feed?.() ?? globalThis.__game?.nationsim)) || null;
  // P: 지금 쓰는 인구. 서울에서는 PS(서울 모형), 서울 밖에서는 그 지역 합성 인구(region())
  // 브라우저에서는 인구를 워커(pop-worker.js)가 만든다: 메인 스레드는 받기만 한다(서울 6만 명 약 50 ms, 지역 약 60 ms가 화면 밖으로).
  // 워커가 없는 곳(node 시험)에서는 전처럼 바로 만든다
  const W = !o.sync && typeof Worker !== 'undefined' ? (() => { try { return new Worker(new URL('./pop-worker.js', import.meta.url), { type: 'module' }); } catch { return null; } })() : null;
  let PS = nsOn || W ? null : mkP(), PSn = null, P = PS, nsList = null, nsH = 12, nsWe = false, wSeoul = false, wReg = null;
  const seoul = () => PS || (W ? (askSeoul(), null) : (PS = mkP()));
  function useS() { if (PSn) { PS = PSn; PSn = null; wK = ''; bump(); } }
  function askSeoul() { if (!wSeoul) { wSeoul = true; W.postMessage({ t: 'seoul', buf: capBuf.slice(0), count: o.count || 60000 }); } }
  if (W) {
    W.onmessage = ({ data: m }) => {
      if (m.t === 'seoul' && m.P) { PSn = m.P; setTimeout(useS, 4e3); } // 주변 일과를 미리 계산한 뒤(warm) 쓴다, 늦어도 4초 뒤
      if (m.t === 'ps') psGot(m.i, m.rows);
      if (m.t === 'region') { if (m.nat) KR = { nat: m.nat }; if (wReg === m.k) wReg = null; if (m.P) { regC = { k: m.k, P: m.P }; bump(); } else regC = { k: m.k, P: null }; }
    };
    W.onerror = e => console.warn('pop-worker', e.message);
    if (!nsOn) askSeoul();
  }
  const chunkLL = c => o.toLL((P.cap.tx[c] + 0.5) * 500, (P.cap.tz[c] + 0.5) * 500, 5);
  const dongMemo = new Map(), dongOf = (c, ll) => {
    const M = typeof c === 'string' || !P ? dongMemo : (P._dm ||= new Map()); if (M.has(c)) return M.get(c);
    const [la, lo] = ll || chunkLL(c); let best = null, bd = 1e9;
    for (const d of typeof c !== 'string' && P?.region ? P.region.places : dongs) { const q = (d.lat - la) ** 2 + ((d.lon - lo) * 0.79) ** 2; if (q < bd) { bd = q; best = d; } }
    M.set(c, best); return best;
  };
  // ===== 서울 밖 도시의 합성 시민 (public/npc/region-pop.js) =====
  // 플레이어 주변 14 km 창의 실제 건물 수용력(public/korea/cp_*.bin)으로 서울과 같은 인구 모형을 만든다. 모두 추정치다.
  const RW = 28, RS = 8, kcap = new Map(), kcapI = new Map();
  let KR = null, krLoad = null, regC = null, RM = null, annP = null, loaded = false;
  const bump = () => { loaded = true; api.gen++; }; // 지역 자료가 늦게 오면 군중을 한 번 새로 세우게 한다
  const getJ = u => fetch(new URL(u, import.meta.url)).then(r => r.json());
  // ===== 전국 페르소나 (scripts/bake-korea-personas.mjs, Nemotron-Personas-Korea CC BY 4.0) =====
  // 시군구마다 미리 구운 작은 조각(public/korea/ps/<번호>.json)을 그 동네 시민이 처음 필요할 때 워커가 한 번 받는다.
  // 받은 뒤에 새로 서는 시민부터 그 지역 페르소나의 이름, 말투, 사연을 쓴다(이미 선 사람은 그대로, 다시 세우지 않음).
  // 정적 자료만 쓰고 매 프레임 일은 없다. 조각은 최근 PS_MAX(32)개만 들고 있는다 (서울 25개 구가 한 거리에 섞여 다니므로 그보다 크게). 색인이 없으면(굽기 전) 기능은 꺼져 있다.
  const PS_MAX = 32, psRows = new Map(), psAsk = new Set();
  let psIdx = o.kp !== undefined ? o.kp : undefined;
  const psIndex = () => {
    // 지금은 NPC 진화와 전국 확장을 미뤄 두었으므로 기본 꺼짐: ?personas=1일 때만 색인을 받는다 (부하 0)
    if (psIdx !== undefined) return psIdx; psIdx = null;
    let on = false; try { on = new URLSearchParams(location.search).get('personas') === '1'; } catch {}
    if (on && typeof fetch === 'function' && !o.sync) getJ('../data/npc/korea-personas.json').then(j => { psIdx = j?.d ? j : null; }, () => {});
    return null;
  };
  function psGot(i, rows) { psAsk.delete(i); if (!rows) return; psRows.delete(i); psRows.set(i, rows); if (psRows.size > PS_MAX) psRows.delete(psRows.keys().next().value); }
  function psShard(i) {
    const r = psRows.get(i); if (r) return r;
    if (o.kpShard) { psGot(i, o.kpShard(i)); return psRows.get(i) || null; }
    if (!psAsk.has(i)) { psAsk.add(i); if (W) W.postMessage({ t: 'ps', i }); else getJ(`../korea/ps/${i}.json`).then(x => psGot(i, x), () => psGot(i, null)); }
    return null;
  }
  // 그 동네(key '부산-해운대구', '서울-종로구') 페르소나 가운데 같은 성별, 가까운 나이(6살 안) 한 사람 (id로 결정적)
  function personaFor(key, sx, age, id) {
    const I = psIndex(), e = I?.d?.[key]; if (!e) return null;
    const rows = psShard(e[0]); if (!rows?.length) return null;
    let lo = 0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rows[m][2] < age - 6) lo = m + 1; else hi = m; }
    const c = []; for (let j = lo; j < rows.length && rows[j][2] <= age + 6; j++) if (rows[j][1] === sx) c.push(rows[j]);
    if (!c.length) return null;
    const r = c[(id >>> 3) % c.length];
    return { name: r[0], v: { sex: sx ? '여자' : '남자', marital_status: r[3], education_level: r[4], housing_type: r[6], persona: r[8], professional_persona: r[9], family_persona: r[10], hobbies_and_interests: r[11], cultural_background: r[12], career_goals_and_ambitions: r[13], npk: r[14], npkOcc: r[7] } };
  }
  function loadKR() {
    if (o.korea && !KR) { RM ||= o.regionMod; if (RM) KR = RM.buildKR(...o.korea); return; } // 시험용: [korea-gov, national, korea-demography, korea-capacity]
    if (krLoad || typeof fetch === 'undefined') return;
    krLoad = Promise.all([import('./region-pop.js'), getJ('../data/gov/korea-gov.json'), getJ('../data/economy/national.json'), getJ('../data/korea-demography.json'), getJ('../data/npc/korea-capacity.json').catch(() => null)])
      .then(([m, g, n, d, x]) => { RM = m; KR = m.buildKR(g, n, d, x); bump(); }, () => {});
  }
  // cp 타일: 받아서 풀어 둔다(최근 12장). 시험에서는 o.kcap(key)가 Map을 바로 준다
  function tileGet(k) {
    if (o.kcap) return o.kcap(k);
    if (kcap.has(k)) return kcap.get(k);
    if (!kcapI.has(k)) kcapI.set(k, fetch(new URL(`../korea/cp_${k}.bin`, import.meta.url)).then(r => (r.ok ? new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer() : null))
      .then(ab => { kcap.set(k, ab ? RM.decodeKCap(ab) : new Map()); if (kcap.size > 12) kcap.delete(kcap.keys().next().value); }, () => kcap.set(k, new Map())).finally(() => { kcapI.delete(k); if (!kcapI.size) bump(); }));
    return undefined;
  }
  // 게임 좌표 -> 위경도는 선형이다(src/main.js toLL): 원점과 축척을 toLL에서 되짚어 워커에 넘긴다
  const origin = () => { const [a0, b0] = o.toLL(0, 0, 9), [a1, b1] = o.toLL(1e6, 1e6, 9); return { lat: a0, lon: b0, kx: 1e6 / (b1 - b0), kz: 1e6 / (a0 - a1) }; };
  function region(tx, tz) {
    if (W) {
      const cx = Math.round(tx / RS) * RS, cz = Math.round(tz / RS) * RS, k = cx + ',' + cz;
      if (regC?.k === k) return regC.P ? regC : null;
      if (wReg !== k && o.toLL) { wReg = k; W.postMessage({ t: 'region', k, cx, cz, RW, O: origin() }); }
      return null;
    }
    if (!KR) loadKR();
    if (!KR || !RM || !o.toLL) return null;
    const cx = Math.round(tx / RS) * RS, cz = Math.round(tz / RS) * RS, k = cx + ',' + cz;
    if (regC?.k === k) return regC;
    // 창의 타일이 아직 오는 중이면 기다린다(그동안 군중은 기존 방식)
    let wait = false; for (const t of RM.tilesFor(KR, cx, cz, RW)) if (tileGet(t) === undefined) wait = true;
    if (wait) return null;
    const RP = RM.regionPopulation(KR, cx, cz, { RW, toLL: (x, z) => o.toLL(x, z, 5), skip: (x, z) => seoul().idx.has(x + ',' + z), tile: tileGet });
    if (!RP) return null;
    regC = { k, P: RP };
    return regC;
  }
  let key = '', byChunk = new Map(), day = 0, lastPool = null, pin = null;
  const seg = new Float32Array(70);

  // 주변 청크 목록(tx, tz)의 지금 밖에 보이는 사람을 한 번에 평가한다(이동 220m 또는 30분마다)
  function prep(tiles, hour, weekend) {
    day = today();
    const F = feed(); if (F && nsPrep(F, tiles)) return; nsList = null; // [NSIM]
    if (!seoul()) return; // 서울 인구가 워커에서 오는 중
    const P0 = P; let ch = tiles.map(([x, z]) => PS.idx.get(x + ',' + z)).filter(c => c !== undefined); P = PS;
    if (!ch.length && tiles.length) { const m = tiles[tiles.length >> 1], R = region(m[0], m[1]); if (R) { P = R.P; ch = tiles.map(([x, z]) => P.idx.get(x + ',' + z)).filter(c => c !== undefined && P.cap.res[c] + P.cap.jobs[c] > 0); } }
    const k = day + '|' + (P.tag || '') + ch.join(',') + '|' + Math.floor(hour * 2) + (weekend ? 'w' : '');
    // 인구가 바뀌면(서울과 지역 사이, 지역 타일이 늦게 도착) gen을 올린다: src/npc/index.js가 군중 키에 넣어 주변 행인을 새 인구로 바꾼다
    if (P !== annP) { annP = P; if (P0 && !loaded) api.gen++; loaded = false; }
    if (k === key) return; key = k; byChunk = new Map();
    const q = queryLocal(P, ch, day, weekend, hour, { sampleMax: 4096 });
    for (const s of q.sample) (byChunk.get(s.chunk) || byChunk.set(s.chunk, []).get(s.chunk)).push(s);
    for (const l of byChunk.values()) l.sort((a, b) => a.i - b.i);
  }

  // 플레이어 주변 3x3 청크(서울 인구)의 일과를 프레임마다 2 ms씩 미리 계산한다. prep이 그 구역을 처음 질의할 때 한 프레임에 몰리지 않게
  let wJ = null, wK = '';
  // 워커에서 막 온 서울 인구(PSn)는 여기서 다 미리 계산한 뒤에 쓰기 시작한다(useS)
  function warm(tx, tz, weekend) {
    const Q = PSn || PS;
    if (nsList || !Q) return;
    const dd = today(), k = tx + ',' + tz + ',' + dd + (weekend ? 'w' : '') + (PSn ? 'n' : '');
    if (k !== wK) {
      wK = k; const ch = [];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const c = Q.idx.get((tx + dx) + ',' + (tz + dz)); if (c !== undefined) ch.push(c); }
      wJ = ch.length ? warmLocal(Q, ch, dd, weekend) : null;
    }
    if (wJ) { const t0 = performance.now(); while (!wJ.next().done) if (performance.now() - t0 > 2) return; wJ = null; }
    useS();
  }

  // [NSIM] 서버 피드의 지금 위치를 청크(500 m) 목록으로 묶는다. 시각은 피드의 세계 시계(UTC, 게임 1시간 = 90초).
  // 피드가 첫 타일을 받는 중이면 모형을 만들지 않고 기다린다(군중은 기존 휴리스틱). 피드가 비면 false(기존 모형으로)
  // 지하 블록이 있으면(--paths --travel table) 지하철 안(g.under)인 사람은 군중에 세우지 않는다.
  function nsPrep(F, tiles) {
    const c = F.clock(), want = new Set(); nsH = c.hour; nsWe = c.weekend;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of tiles) { want.add(x + ',' + z); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const m = new Map();
    if (want.size) for (const g of F.segmentsNear((x0 + x1 + 1) * 250, (z0 + z1 + 1) * 250, Math.hypot(x1 - x0 + 1, z1 - z0 + 1) * 250)) {
      const k = Math.floor(g.x / 500) + ',' + Math.floor(g.z / 500); if (want.has(k) && !g.under) (m.get(k) || m.set(k, []).get(k)).push(g);
    }
    if (!m.size && (P || !F.busy?.())) return false;
    for (const l of m.values()) l.sort((a, b) => a.id - b.id);
    nsList = m; key = ''; return true;
  }
  // [NSIM] 서버 시민 g(id, 아키타입 = 역할 x 8 + 변형)의 k번째 대표 사람. 이름, 나이, 가구는 기존 person()과 같은 규칙으로 id에서 결정적.
  // 타일에 신원 블록이 있으면(서버가 아는 집, 일터 위치와 나이대) 집 동, 일터 동, 나이를 그것으로 정한다: 어느 클라이언트에서나 같은 사람이다.
  // 없으면(옛 정적 타일) 집 동은 지금 위치의 동으로 어림한다.
  // 경로 블록이 있으면(서버 --paths) 위치 g.x, g.z는 도로 위 경유점을 따른 자리이고(청크 배정도 그 자리로), 이동 중인 사람의 sim에
  // at(지금 자리)과 route(경유점 [x, z, 구간 비율, ...], 끝은 목적지)를 붙인다. 없으면 예전과 같다.
  // 서울 밖 위치는 가장 가까운 서울 동 대신 전국 시군구(public/data/gov/korea-gov.json 중심점, 플래그가 켜진 뒤 처음 필요할 때 한 번 받는다)로 부른다.
  // 받기 전에는 예전처럼 서울 동으로 어림한다(시험에서는 o.units). 시군구 장소는 { sido, gu: 시군구, name: '' }
  let nsU = o.units || null, nsUL = false; const nsMemo = new Map();
  const nsPlace = (key, ll) => {
    if (nsMemo.has(key)) return nsMemo.get(key);
    const U = nsU || KR?.units; let d = null;
    if (!U && !nsUL && typeof fetch !== 'undefined') { nsUL = true; getJ('../data/gov/korea-gov.json').then(g => { nsU = g.units; nsMemo.clear(); api.gen++; }, () => {}); }
    if (U) { let bd = 1e9; for (const u of U) { const q = (u.lat - ll[0]) ** 2 + ((u.lon - ll[1]) * 0.79) ** 2; if (q < bd) { bd = q; d = u; } } }
    const p = !d || d.short === '서울' ? dongOf(key, ll) : { sido: d.short, gu: d.name, name: '', lat: d.lat, lon: d.lon };
    if (U) nsMemo.set(key, p); return p;
  };
  const nsChunk = (x, z) => { const tx = Math.floor(x / 500), tz = Math.floor(z / 500), ll = o.toLL((tx + 0.5) * 500, (tz + 0.5) * 500, 5); return [nsPlace('n' + tx + ',' + tz, ll), ll]; };
  const pl = d => (d ? [d.sido, d.gu, d.name].filter(Boolean).join(' ') : ''), nm = d => d.name || d.gu;
  // 서버 답(talk.py)의 시군구: 서울이면 같은 구의 동을 그대로 쓰고, 아니면 서버의 이름으로
  const nsReg = (r, d) => (!r ? d : r.sido === '서울' && d?.gu === r.sigungu ? d : { sido: r.sido, gu: r.sigungu, name: '' });
  const WDN = '월화수목금토일', NOWS = { home: '집에 있는 중', work: '일하는 중', school: '학교에 있는 중', shop: '장을 보는 중', leisure: '나들이 중' }, NOWT = { home: '집으로', work: '일터로', school: '학교로', shop: '가게로', leisure: '나들이' };
  function nsPerson(g, k, hour, pool, ans) {
    const ro = Math.min(g.archetype >> 3, 5), a = NS_ACT[g.activity] ?? ACT.OUT, ak = ACTK[a], id = g.id * 64 + k, known = g.hx !== undefined, b = known && !k ? Math.min(g.age, 13) : -1, I = ident(id, ro, pool, b), { r, sx, sex, name, hsz, v } = I, age = I.age;
    let [hd, [la, lo]] = known ? nsChunk(g.hx, g.hz) : nsChunk(g.x, g.z), [wd, [wla, wlo]] = known ? nsChunk(g.wx, g.wz) : [null, [la, lo]];
    if (ans) { hd = nsReg(ans.region, hd); if (known) wd = nsReg(ans.work_region, wd); }
    const hl = pl(hd), wl = pl(wd), away = wd && wl !== hl, job = JOB[ro], h0 = Math.floor(hour), kid = ro === ROLE.CHILD || ro === ROLE.STUDENT;
    const row = (t0, t1, x) => [t0, t1, ACTK[x], x === ACT.HOME ? 'home' : x === ACT.OUT ? 'leisure' : x === ACT.TRANSIT ? 'shelter' : 'work', x === ACT.TRANSIT ? 1.3 : 1, x === ACT.HOME || x === ACT.WORK || x === ACT.SCHOOL ? 1 : 0, ACTK[x]];
    let plan = [row(h0, h0 + 1, a)], talk = '';
    plan[0][5] = 0;
    if (ans?.plan?.length) { // 서버의 오늘 일정(구간 시각, 초)을 게임 계획 행으로. 같은 활동이 이어지면 합친다
      plan = [];
      for (const s of ans.plan) {
        const t0 = Math.max(0, s.t0 / 3600), t1 = Math.min(24, s.t1 / 3600), x = NS_ACT[s.act] ?? ACT.OUT, last = plan[plan.length - 1];
        if (t1 <= t0) continue; if (last && last[2] === ACTK[x]) last[1] = t1; else plan.push(row(t0, t1, x));
      }
      const P = ans.plan, prim = P.filter(s => s.act === 'work' || s.act === 'school'), go = P.find(s => s.act === 'transit' && s.t0 > 0), outs = P.filter(s => s.act === 'shop' || s.act === 'leisure').slice(0, 2), c = ans.context || {}, n = ans.now || {};
      const ev = c.event === 'holiday' ? '공휴일' : c.event ? c.event_name || '축제 날' : '', wx = { rain: '비', snow: '눈', heat: '폭염' }[c.weather];
      talk = ` 오늘은 ${WDN[c.weekday % 7] || ''}요일${ev ? ', ' + ev : ''}${wx ? ', ' + wx : ''}입니다.`
        + (prim.length ? ` ${go ? fmtH(go.t0 / 3600) + '에 집을 나서 ' : ''}${away ? nm(wd) + (kid ? ' 학교' : '') + '에서' : kid ? '학교에서' : '일터에서'} ${fmtH(prim[0].t0 / 3600)}부터 ${fmtH(prim[prim.length - 1].t1 / 3600)}까지 ${kid ? '지냅니다' : '일합니다'}.` : P.length < 2 ? ' 하루 종일 집에서 지냅니다.' : '')
        + (outs.length ? ` ${outs.map(s => `${fmtH(s.t0 / 3600)}부터 ${fmtH(s.t1 / 3600)}까지 ${s.act !== 'shop' ? '여가' : prim.length && s.t0 > 39600 && s.t0 < 50400 ? '점심' : '장보기'}`).join(', ')} 일정이 있습니다.` : '')
        + (NOWS[n.act] || NOWT[n.dest] ? ` 지금은 ${n.act === 'transit' ? NOWT[n.dest] + ' 가는 중' : NOWS[n.act]}입니다.` : '');
    }
    const npc = Object.assign({}, v, {
      uuid: 'nsim:' + g.id + ':' + k, displayName: name, age, sex, occupation: job, districtShort: hd?.gu || v.districtShort, family_type: FT[Math.min(4, hsz - 1)],
      persona: (known
        ? `${kid ? `${name} ${job}${ro === ROLE.CHILD ? '는' : '은'} ${hl || '이 동네'}에 사는 ${age}살입니다.` : `${name} 씨는 ${hl || '이 동네'}에 사는 ${age}세 ${job}입니다.`}${away && !talk ? ` ${nm(wd)}${kid ? ' 학교에 다닙니다.' : '에서 일합니다.'}` : ''}`
        : `${kid ? `${name} ${job}${ro === ROLE.CHILD ? '는' : '은'} ${age}살입니다.` : `${name} 씨는 ${age}세 ${job}입니다.`}${talk ? '' : ` 지금 ${hl || '이 동네'} 근처에 나와 있습니다.`}`) + talk,
      plan, rel: [], sim: { agent: g.id, replica: k, role: ro, home: hl, work: known ? wl : '', nsim: true, estimated: true, ...(ans ? { server: ans } : {}), ...(g.path ? { at: [g.x, g.z], route: g.path } : {}) },
      anchors: { ...(v.anchors || {}), home: { lat: la, lon: lo, label: `${hl} ${known ? '집' : '동네'}` }, work: { lat: wla, lon: wlo, label: away ? `${nm(wd)} ${kid ? '학교' : '일터'}` : `${hl} 동네` } },
    });
    const u = ((r >>> 8) % 1e4) / 1e4; let grp = 4; for (let j = 0, acc = 0; j < 5; j++) if ((acc += ROLE_GROUP[ro][j]) > u) { grp = j; break; }
    return { npc, grp, ar: arOf(age, sx === 1, grp), act: a === ACT.TRANSIT ? 'commute_transit' : hour > 11.3 && hour < 13.7 && (ro === ROLE.WORKER || ro === ROLE.SHOPKEEPER) ? 'lunch_local' : 'errand_shop' };
  }

  // 일과를 게임 계획 행으로: [시작, 끝, 활동, 앵커, 속도, 실내, 이유] (routines.json과 같은 형식)
  function planOf(i, weekend, seed = P.seeds[i], age = 30, anchors) {
    const rows = [], size = copySchedule(P, i, day, weekend, seg);
    // 30분 간격 표본에서는 짧은 이동과 점심이 빠졌다. 위치와 일과표의 경계를 일치시킨다.
    for (let t = 0; t < size; t += 5) {
      const a = seg[t + 2], ak = ACTK[a], dest = seg[t + 4], last = rows.at(-1);
      let key = a === ACT.HOME ? 'home' : a === ACT.WORK || a === ACT.SCHOOL ? 'work' : 'leisure';
      if (a === ACT.OUT || a === ACT.TRANSIT || a === ACT.SCHOOL && dest !== P.work[i]) {
        key = dest === P.home[i] ? 'home' : dest === P.work[i] ? 'work' : 'visit' + dest;
        if (anchors && !anchors[key]) {
          const [lat, lon] = chunkLL(dest), d = dongOf(dest);
          anchors[key] = { lat, lon, label: d?.name || d?.gu || anchors.home.label };
        }
      }
      if (last && last[2] === ak && last[3] === key) { last[1] = seg[t + 1]; continue; }
      rows.push([seg[t], seg[t + 1], ak, key, a === ACT.TRANSIT ? 1.3 : 1, +(a !== ACT.TRANSIT && a !== ACT.OUT), ak]);
    }
    return planOutings(rows, seed, day, age);
  }

  // 업종과 월급: 경제 모듈의 구별 업종 고용(public/data/economy/base.json, 2023 사업체조사 기반)에서 일터 구의 업종을 뽑는다.
  // 자영업은 가게 업종(구별 점포 수)에서, 월급은 업종 평균 × 구 보정(추정). 아직 못 읽었으면 역할 이름만 쓴다.
  let EB = null; o.econ !== false && typeof fetch !== 'undefined' && fetch(new URL('../data/economy/base.json', import.meta.url)).then(r => r.json()).then(b => { EB = b; }, () => {});
  const TAIL = { [ROLE.WORKER]: ' 직장인', [ROLE.SHOPKEEPER]: ' 가게 사장', [ROLE.NIGHT]: ' 야간 근무자' };
  function industry(ro, wd, r) {
    const B = P.region ? KR?.nat : o.econBase || EB; if (!B || !wd || !TAIL[ro]) return null;
    const g = B.guNames.indexOf(P.region ? wd.prov : wd.gu); if (g < 0) return null;
    const S = B.sectors.length, w = B.sectors.map((_, s) => (ro === ROLE.SHOPKEEPER ? (B.shopSector[s] ? B.O0[g * S + s] : 0) : B.E0[g * S + s]));
    let t = 0; for (const x of w) t += x; if (!(t > 0)) return null;
    let u = ((r >>> 7) % 10007) / 10007 * t, s = 0; while (s < S - 1 && (u -= w[s]) >= 0) s++;
    return { short: B.short[s], job: B.short[s] + TAIL[ro], wage: Math.round(B.w0[s] / 12 * (B.guWage[g] || 1) / 1e5) * 10 };
  }

  /**
   * 군중 자리 s에 설 사람. voice: 같은 동네의 실제 페르소나(대화 말투, 취향만 빌린다). pool: 구 페르소나 목록.
   * 반환: { npc, grp, act } 또는 null(모형 시민이 없으면 기존 군중 그대로)
   */
  function who(tx, tz, s, hour, weekend, pool) {
    if (nsList) { if (pool) lastPool = pool; const l = nsList.get(tx + ',' + tz); return l?.length ? nsPerson(l[s % l.length], Math.floor(s / l.length), nsH, pool) : null; } // [NSIM]
    if (!P) return null;
    const c = P.idx.get(tx + ',' + tz), list = c !== undefined && byChunk.get(c);
    if (pool) lastPool = pool;
    // 상황판에서 찾아가기를 누른 시민은 그 청크의 첫 군중 자리에 세운다
    if (pin && pin.c === c && !pin.out) { pin.out = 1; return person(pin.i, pin.k, hour, weekend, pool, pin.act === ACT.TRANSIT); }
    if (!list || !list.length) return null;
    const a = list[s % list.length];
    return person(a.i, Math.floor(s / list.length), hour, weekend, pool, a.act === ACT.TRANSIT);
  }

  // 모형 시민 i의 k번째 대표 사람(이름, 나이, 가구, 일과는 id에서 결정적)
  function person(i, k, hour, weekend, pool, moving) {
    const id = i * 64 + k, ro = P.role[i], I0 = ident(id, ro, pool), { age, sx, sex, hsz } = I0, home = P.home[i], work = P.work[i];
    const hd = dongOf(home), pk = age >= 19 && hd && personaFor(P.region ? `${hd.gu}-${hd.name}` : `서울-${hd.gu}`, sx, age, I0.r), name = pk ? pk.name : I0.name, v = pk ? { ...I0.v, ...pk.v } : I0.v, wd = work !== NO_CHUNK && dongOf(work), [hla, hlo] = chunkLL(home), [wla, wlo] = work !== NO_CHUNK ? chunkLL(work) : [hla, hlo];
    const ind = industry(ro, wd, mix(id, 2026)), job = ind ? ind.job : JOB[ro], hl = `${hd?.gu || ''} ${hd?.name || ''}`.trim();
    const anchors = { ...(v.anchors || {}), home: { lat: hla, lon: hlo, label: `${hl} 집` }, work: { lat: wla, lon: wlo, label: wd ? `${wd.name} ${ro === ROLE.STUDENT || ro === ROLE.CHILD ? '학교' : '일터'}` : `${hl} 동네` } };
    const plan = planOf(i, weekend, I0.r, age, anchors);
    const kid = ro === ROLE.CHILD || ro === ROLE.STUDENT, wks = plan.filter(p => p[2] === 'work_focus' && p[0] < (kid ? 17 : 20)), w0 = wks[0]?.[0], w1 = wks[wks.length - 1]?.[1], out = plan.find(p => p[0] > 4 && p[2] === 'commute_transit' && p[1] <= (w0 ?? 24));
    const story = kid
      ? `${name} ${job}${ro === ROLE.CHILD ? '는' : '은'} ${hl}에 사는 ${age}살입니다.${wks.length ? ` ${fmtH(w0)}부터 ${fmtH(w1)}까지 ${wd?.name || '동네'} 학교에 다닙니다.` : ''}`
      : `${name} 씨는 ${hl}에 사는 ${age}세 ${job}입니다.${wks.length ? ` ${out ? fmtH(out[0]) + '에 집을 나서 ' : ''}${wd?.name || '근처'}에서 ${fmtH(w0)}부터 ${fmtH(w1)}까지 일합니다.` : ' 낮에는 주로 동네에서 지냅니다.'}${ind ? ` ${ind.short} 업종 ${wd?.gu || ''} 평균 월급은 약 ${ind.wage}만원입니다(추정).` : ''}`;
    const npc = Object.assign({}, v, {
      uuid: 'sim:' + (P.tag ? P.tag + ':' : '') + id, displayName: name, age, sex, occupation: job, districtShort: hd?.gu || v.districtShort, family_type: FT[Math.min(4, hsz - 1)],
      persona: story, plan, rel: [], sim: { agent: i, replica: k, role: ro, pop: P.tag || '', home: hl, work: wd ? `${wd.gu} ${wd.name}` : '', industry: ind?.short || '', wageMan: ind?.wage || 0, estimated: true },
      anchors,
    });
    // 화면 아키타입(templates.json ar)은 나이와 성별로: 아동, 청년, 사무(남성 현장직은 kr-worker), 노년
    const grp = groupOf(P, i), ar = arOf(age, sx === 1, grp);
    return { npc, grp, ar, act: moving ? 'commute_transit' : plan.find(r => hour >= r[0] && hour < r[1])?.[2] || 'errand_shop' };
  }
  // id와 역할에서 이름, 나이, 성별, 가구 크기, 말투를 빌릴 페르소나 v (결정적)
  // band >= 0: 서버 나이대(0 = 0-9세, 1 = 10-14세, ..., 13 = 70세 이상) 안에서 고른다 [NSIM]
  function ident(id, ro, pool, band = -1) {
    const r = mix(id, 2026), [a0, a1] = band < 0 ? AGE[ro] : band ? [band * 5 + 5, band < 13 ? band * 5 + 9 : 88] : [0, 9], age = a0 + (r % (a1 - a0 + 1)), sx = (r >>> 9) & 1, sex = sx ? '여자' : '남자';
    const g1 = G1[sx ? 'f' : 'm'], g2 = G2[sx ? 'f' : 'm'], name = wpick(SUR, ((r >>> 11) % 1e4) / 1e4) + g1[(r >>> 3) % g1.length] + g2[(r >>> 17) % g2.length];
    const hsz = age < 20 ? 3 + ((r >>> 5) & 1) : wpick(HH, ((r >>> 13) % 1e3) / 1e3);
    const same = (pool || []).filter(p => p.sex === sex), v = (same.length ? same : pool || [])[(r >>> 4) % Math.max(1, (same.length ? same : pool || []).length)] || {};
    return { r, age, sx, sex, name, hsz, v };
  }
  const arOf = (age, f, grp) => age < 14 ? (f ? 'kr-child-girl' : 'kr-child-boy') : age < 30 ? (f ? 'kr-youth-f' : 'kr-youth-m') : age >= 65 ? (f ? 'kr-senior-f' : 'kr-senior-m') : !f && grp === 2 ? 'kr-worker' : f ? 'kr-office-f' : 'kr-office-m';
  // ===== 거리의 사회생활: 아는 사람끼리 마주치면 멈춰 인사하고 잠깐 이야기한다 =====
  // 관계는 인구 구조에서 정한다: 같은 모형 시민의 짝 대표(같은 집, 같은 일과)는 가족, 같은 일터 청크는 동료,
  // 같은 학교 청크는 학교 친구, 같은 집 청크는 4쌍 중 1쌍만 아는 이웃. 만남은 so.log에 남는다(상황판 CSV).
  const so = { t: 0, acc: 0, n: { fam: 0, cow: 0, sch: 0, nb: 0 }, log: [], cd: new Map(), say: [], live: 0, J: null };
  fetch(new URL('../data/npc/social.json', import.meta.url)).then(r => r.json()).then(j => { so.J = j; }, () => {});
  const kidR = ro => ro === ROLE.STUDENT || ro === ROLE.CHILD;
  function tie(p, q) {
    const a = p.agent, b = q.agent;
    if (p.nsim || q.nsim) return p.nsim && q.nsim && a === b && p.replica >> 1 === q.replica >> 1 ? 'fam' : 0; // [NSIM] 서버 시민은 집, 일터를 모른다: 가족만
    if ((p.pop || '') !== (q.pop || '') || (p.pop || '') !== (P?.tag || '')) return 0; // 서울 시민과 다른 지역 시민은 서로 모른다
    if (a === b && p.replica >> 1 === q.replica >> 1) return 'fam';
    // 같은 일터(학교) 청크 안에서도 같은 팀(반)만: 모형 시민 번호 해시로 6팀(4반)에 나눈다
    if (P.work[a] !== NO_CHUNK && P.work[a] === P.work[b] && kidR(p.role) === kidR(q.role)) { const m = kidR(p.role) ? 4 : 6; if (mix(a, 11) % m === mix(b, 11) % m) return kidR(p.role) ? 'sch' : 'cow'; }
    if (P.home[a] === P.home[b] && !(mix(Math.min(a * 64 + p.replica, b * 64 + q.replica), Math.max(a * 64 + p.replica, b * 64 + q.replica)) & 3)) return 'nb';
    return 0;
  }
  const free = (a, t) => !a._cp && !a.st && !(a.wt > 0) && !a.kdT && !(a.wv > 0) && !a.hl && !(a.talkT > 0) && !a.ab && a.activity !== 'exercise_run' && !((a._mt || -1e9) > t - 60);
  const pickL = (arr, h) => arr[h % arr.length];
  function meet(a, b, k, J) {
    const ux = b.x - a.x, uz = b.z - a.z, d = Math.hypot(ux, uz) || 1, bx = a.x + ux / d * 0.95, bz = a.z + uz / d * 0.95;
    if (o.ok && (!o.ok(bx, bz) || !o.ok((a.x + b.x) / 2, (a.z + b.z) / 2))) return false;
    const h = mix(a.hs0 | 0, b.hs0 | 0), T = 6.5 + (h & 3), gp = J.gap || 1.9, L = J.lines[k], fill = (x, p) => x.replace('{n}', p.npc.displayName.slice(1)).replace('{g}', a.npc.districtShort || '동네');
    a.st = { x: a.x, z: a.z, y: a.y, yaw: Math.atan2(ux, uz), s: 1 }; a.wt = T; a.ph = 0; a.wv = 1.4;
    b.st = { x: bx, z: bz, y: a.y, yaw: Math.atan2(-ux, -uz), s: 1 }; b.wt = T + 1; b.ph = 0;
    a._mt = b._mt = so.t;
    // 넷이 번갈아: 인사, 대답, 이야기, 대답 (말풍선은 J.bubble 초만)
    [[a, L.a], [b, L.b], [a, L.c], [b, L.d]].forEach(([p, arr], j) => so.say.push({ a: p, s: fill(pickL(arr, h >>> (j * 3)), p === a ? b : a), t0: so.t + 0.3 + j * gp }));
    so.n[k]++; so.log.push([new Date().toISOString(), (o.hr?.() ?? 12).toFixed(2), a.npc.uuid, a.npc.displayName, b.npc.uuid, b.npc.displayName, k, a.npc.districtShort || '', Math.round(a.x), Math.round(a.z)]);
    if (so.log.length > 5000) so.log.shift();
    for (const [p, q] of [[a, b], [b, a]]) { const m = p.npc.met || (p.npc.met = {}); m[q.npc.displayName] = (m[q.npc.displayName] || 0) + 1; }
    return true;
  }
  const bubs = [], V = o.cam?.position.clone();
  function bubble(i) {
    if (bubs[i]) return bubs[i];
    const e = document.createElement('div');
    e.style.cssText = 'position:fixed;left:0;top:0;z-index:25;pointer-events:none;max-width:200px;padding:4px 10px;border-radius:14px;background:#fffffff2;color:#1f2937;font:600 12px system-ui,sans-serif;box-shadow:0 2px 8px #0003;white-space:nowrap;display:none';
    document.body.appendChild(e); return bubs[i] = e;
  }
  function tick(all, dt) {
    so.t += dt; so.all = all; mindPoll(dt); const J = so.J; if (!J) return;
    // 말풍선: J.bubble 초 동안만 머리 위에 띄운다
    so.say = so.say.filter(q => so.t < q.t0 + (J.bubble || 1.9));
    let bi = 0;
    for (const q of so.say) {
      if (so.t < q.t0 || !V) continue;
      const a = q.a; V.set(a.x, (a.y || 0) + (a.hM || 1.6) + 0.55, a.z);
      if (V.distanceTo(o.cam.position) > 40) continue;
      V.project(o.cam); if (Math.abs(V.z) > 1 || Math.abs(V.x) > 0.95 || Math.abs(V.y) > 0.95) continue;
      const e = bubble(bi++); e.textContent = q.s; e.style.display = '';
      e.style.transform = `translate(${((V.x + 1) / 2 * innerWidth) | 0}px,${((1 - V.y) / 2 * innerHeight) | 0}px) translate(-50%,-100%)`;
    }
    for (let i = bi; i < bubs.length; i++) bubs[i].style.display = 'none';
    if ((so.acc += dt) < 0.5) return; so.acc = 0;
    const L = [];
    for (const a of all) if (a.isCrowd && a.npc?.sim && !a.ab) { L.push(a); a.npc.ties = []; }
    // 함께 걷기: 새로 나타난 시민이 가족(또는 같은 팀, 같은 반)과 같이 나왔으면, 플레이어 눈에 띄지 않는 거리(J.hideR m 밖)에서
    // 한 사람을 다른 사람 옆으로 옮겨 같은 길을 나란히 걷게 한다. 나란히 걷는 짝은 가끔 짧게 이야기한다.
    const cp = o.cam?.position, far = a => !cp || (a.x - cp.x) ** 2 + (a.z - cp.z) ** 2 > (J.hideR || 35) ** 2;
    for (const a of L) {
      if (a._sj) continue; a._sj = 1;
      if (a._cp || !far(a)) continue;
      for (const b of L) {
        if (b === a || b._cp || !far(b)) continue;
        const k = tie(a.npc.sim, b.npc.sim); if (!k || k === 'nb' || (mix(a.hs0 | 0, b.hs0 | 0) % 100) / 100 >= (J.walk?.[k] ?? 0)) continue;
        const sd = (b.hs0 & 1 ? 1 : -1) * 0.75;
        Object.assign(b, { pts: a.pts, ch: a.ch, vi: a.vi, d: a.d, ln: a.ln, sw: a.sw, zone: a.zone, x: a.x + Math.cos(a.yaw || 0) * sd, z: a.z - Math.sin(a.yaw || 0) * sd, y: null, _tv: -1, spd: a.spd, activity: a.activity, wt: 0 });
        a._cp = b; b._cp = a; a._wt = so.t + 4 + (a.hs0 % 9); so.n[k]++;
        so.log.push([new Date().toISOString(), (o.hr?.() ?? 12).toFixed(2), a.npc.uuid, a.npc.displayName, b.npc.uuid, b.npc.displayName, k + '_walk', a.npc.districtShort || '', Math.round(a.x), Math.round(a.z)]);
        break;
      }
    }
    for (const a of L) {
      const b = a._cp; if (!b || b._cp !== a || !(a._wt < so.t) || b.ab) continue;
      a._wt = so.t + (J.walkTalk || 20) + (a.hs0 % 7);
      if (cp && (a.x - cp.x) ** 2 + (a.z - cp.z) ** 2 > 1600) continue;
      const k = tie(a.npc.sim, b.npc.sim) || 'nb', Lk = J.lines[k], h = mix(a.hs0 | 0, Math.floor(so.t));
      so.say.push({ a, s: pickL(Lk.c, h), t0: so.t }, { a: b, s: pickL(Lk.d, h >>> 5), t0: so.t + (J.gap || 1.9) });
    }
    so.live = 0; for (const a of L) if (a.st && a._mt > so.t - 12) so.live++;
    let room = (J.maxMeet || 4) - (so.live >> 1);
    const R2 = (J.meetR || 11) ** 2;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j], k = tie(a.npc.sim, b.npc.sim); if (!k) continue;
      a.npc.ties.push([b.npc.displayName, k]); b.npc.ties.push([a.npc.displayName, k]);
      if (room <= 0 || (a.x - b.x) ** 2 + (a.z - b.z) ** 2 > R2 || !free(a, so.t) || !free(b, so.t)) continue;
      const key = a.npc.uuid + b.npc.uuid; if (so.cd.get(key) > so.t) continue;
      if (so.cd.size > 4000) for (const [k2, t2] of so.cd) if (t2 < so.t) so.cd.delete(k2);
      so.cd.set(key, so.t + (J.cool || 150));
      // 약속을 잡은 외출은 아는 사람에게 말을 걸기 쉽고 이동 중에는 덜 멈춘다.
      const available = a.activity === 'social_chat' || b.activity === 'social_chat';
      const busy = a.activity === 'commute_transit' || b.activity === 'commute_transit';
      const chance = (J.p[k] ?? .5) * (busy ? .4 : available ? 1.5 : 1);
      if ((mix(a.hs0 | 0, Math.floor(so.t)) % 1000) / 1000 < chance && meet(a, b, k, J)) room--;
    }
  }
  // 시민 상황판(public/npc/npc-board.js): 메뉴의 '시민 상황판' 타일이 숨은 #sim-btn을 누른다
  let board = null;
  const btn = typeof document === 'undefined' ? {} : document.getElementById('sim-btn') || document.body.appendChild(Object.assign(document.createElement('button'), { id: 'sim-btn', hidden: true, type: 'button' }));
  btn.onclick = () => api.P && import('./npc-board.js').then(m => (board ||= m.create(api)).toggle());
  // 콘솔 연구용: __seoulsim.so.log (만남 기록), __seoulsim.so.n (관계별 횟수)
  // ===== 마음 층 서버 (선택, research/seoulsim/society/mind-service.mjs) =====
  // ?minds=<http 주소> 또는 localStorage 'minds'일 때만 켠다. 10초마다 화면의 모형 시민(id, 이름, 나이, 직업, 활동, 장소)을 보내면
  // 서버가 기억과 성찰을 가진 마음으로 올리고(LLM 또는 규칙) 생각을 돌려준다. 상황판은 그 생각을 먼저 보여 준다.
  const mindsUrl = (() => { try { return new URLSearchParams(location.search).get('minds') || localStorage.getItem('minds') || ''; } catch { return ''; } })().replace(/\/+$/, '');
  const minds = new Map(); let mindT = 0, mindBusy = false;
  const ACTM = { home_rest: 'home', work_focus: 'work', commute_transit: 'transit' };
  function mindPoll(dt) {
    if (!mindsUrl || mindBusy || (mindT += dt) < 10) return; mindT = 0;
    const ppl = (so.all || []).filter(a => a.npc?.sim).slice(0, 120); if (!ppl.length) return;
    const ids = ppl.map(a => a.npc.uuid), profiles = Object.fromEntries(ppl.map(a => [a.npc.uuid, { name: a.npc.displayName, age: a.npc.age, job: a.npc.occupation, activity: a.npc.age < 20 && a.activity === 'work_focus' ? 'school' : ACTM[a.activity] || 'out', place: a.npc.sim.home }]));
    mindBusy = true;
    const c = feed()?.clock?.(); // [NSIM] 서버 피드가 있으면 세계 시계의 게임 시간(서버 다리와 같은 시각)
    fetch(mindsUrl + '/tick', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: c ? c.day * 24 + c.hour : (o.hr?.() ?? 12) + day * 24, ids, profiles }) })
      .then(r => r.json()).then(j => { for (const [k, v] of Object.entries(j)) minds.set(k, v); if (minds.size > 2000) minds.delete(minds.keys().next().value); }, () => {}).finally(() => { mindBusy = false; });
  }
  // [NSIM] ?nationsim과 ?minds가 둘 다 켜졌을 때만(5단계, research/nationsim/minds_bridge.py): 말 거는 서버 시민(복제 0, id nsim:<id>:0)의 마음.
  // 서버가 마음 서버와 이어져 있으면 답(ans.mind)의 생각, 기억 수, 바뀐 일정을 쓰고, 아니면 마음 서버에 같은 id와 서버 사실로 직접 묻는다.
  // 생각은 persona 끝에 붙고 상황판(minds)에도 들어간다. 답이 없으면 사람은 그대로다
  const NS_MIND = { home: 'home', work: 'work', school: 'school', transit: 'transit' };
  function nsMind(q, ans, act, F) {
    const n = q.npc, c = F.clock?.(), t = c ? c.day * 24 + c.hour : (o.hr?.() ?? 12) + day * 24;
    const got = ans?.mind ? Promise.resolve(ans.mind) : fetch(mindsUrl + '/tick', { method: 'POST', headers: { 'content-type': 'application/json' }, signal: globalThis.AbortSignal?.timeout?.(3000),
      body: JSON.stringify({ t, ids: [n.uuid], profiles: { [n.uuid]: { name: n.displayName, age: n.age, job: n.occupation, activity: NS_MIND[act] || 'out', place: n.sim.home, nsim: n.sim.agent } } }) })
      .then(r => r.json()).then(j => j[n.uuid] || null);
    return got.then(m => { if (!m?.thought) return; n.sim.mind = m; n.persona += ` 지금 속으로 '${m.thought}' 하고 생각합니다.`; minds.set(n.uuid, m); }, () => {}).then(() => q);
  }
  const api = { gen: 0, minds, prep, warm, who, person, tick, region, get P() { return P ||= seoul(); }, get cap() { return (P || seoul())?.cap; }, get seoul() { return seoul(); }, so, dongOf, planOf, chunkLL, stateAt: (i, h, we) => stateAt(P ||= seoul(), i, day, we, h, seg, [0, 0, 0, 0]), get day() { return day; }, get pool() { return lastPool; }, set pin(v) { pin = v; }, get pin() { return pin; }, o, estimated: true,
    get nsim() { return nsList ? { on: true, hour: nsH, weekend: nsWe, chunks: nsList.size, pop: !!P } : null; }, // [NSIM] 콘솔용
    // [NSIM] 클릭, 대화용: 서버 시민 id의 k번째 대표 사람(피드의 최신 구간에서, 부를 때만 계산). 피드가 없거나 모르는 id면 null
    nsAgent(id, k = 0) { const g = feed()?.agent?.(id); return g ? nsPerson(g, k, feed().clock?.().hour ?? nsH, lastPool) : null; },
    // [NSIM] 대화용: 서버에 그 시민을 물어(feed.ask, 부를 때만 한 번) 시군구 이름, 오늘 일정, 날의 상황으로 더 자세한 사람을 만든다.
    // 답이 없으면(정적 타일, 끊김, 시간 초과) nsAgent와 같은 사람. 피드가 없으면 null. 반환은 Promise. ?minds도 켜져 있으면 마음(sim.mind, nsMind)을 붙인다
    nsTalk(id, k = 0) {
      const F = feed(); if (!F) return Promise.resolve(null);
      return Promise.resolve(F.ask ? F.ask(id) : null).catch(() => null).then(a => {
        const g = F.agent?.(id) || (a && { id: a.id, archetype: a.archetype.id, activity: a.now.act, x: a.now.x, z: a.now.z, hx: a.home[0], hz: a.home[1], wx: a.work[0], wz: a.work[1], age: a.age_band.band });
        const q = g ? nsPerson(g, k, F.clock?.().hour ?? nsH, lastPool, a || null) : null;
        return q && mindsUrl && !k ? nsMind(q, a, a?.now?.act ?? g.activity, F) : q;
      });
    } };
  if (typeof window !== 'undefined') window.__seoulsim = api;
  return api;
}
