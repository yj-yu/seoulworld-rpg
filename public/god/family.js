// 깃든 몸의 함께 사는 가족을 '진짜 시민'으로 (번들 밖, node에서도 불러 쓸 수 있는 순수 모듈).
//   가구원 개인 자료가 없어서 가구 유형(familyOf)과 이 몸의 나이에서 추정한다. 모두 추정이며 이 몸에 깃든 동안만 있다.
//   - 이름: 성은 한국 관습대로(아이는 아버지 성, 배우자와 어머니는 다른 성), 이름은 시민 자료에서 같은 성별, 비슷한 나이 사람의 이름을
//     빌린다. 시민 자료에 없는 아이 나이는 출생신고 상위 이름 묶음(대법원 전자가족관계등록시스템 이름 통계, 2010년대)에서.
//   - 하루: 어른은 같은 성별, 비슷한 나이, 같은 일 여부의 실제 시민 일과(routines.json)를 빌리고 집은 이 몸의 집으로 바꾼다.
//     아이는 학교급별 등하교, 학원 시간표(추정)로 만든다. 거리 시민 체계(npc.js)가 이 일과대로 회사, 학교, 동네에 세운다.
//   - 집에 있는 시간(famHomeAt)과 출근, 등교 길(famout.js)과 집 안(home.js)이 모두 이 일과 한 가지를 읽는다.
import { familyOf, famPerson, spouseOf } from './body.js';

const h32 = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const KID = { 남자: ['민준', '서준', '도윤', '예준', '시우', '하준', '주원', '지호', '지후', '준우', '건우', '현우', '유준', '우진', '선우'],
  여자: ['서연', '서윤', '지우', '서현', '민서', '하은', '하윤', '윤서', '지유', '지민', '채원', '수아', '지아', '지윤', '은서'] };
const NOJOB = /은퇴|무직|주부|학생|해당없음|없음|구직/;
const real = L => L.filter(c => !String(c.uuid).includes(':fam:')); /* 가족 시민 자신은 이름, 일과 재료에서 뺀다 (몇 번 불러도 같은 답) */
const isHome = b => b?.[3] === 'home';
export const planAt = (c, h) => c?.plan?.find(r => h >= r[0] && h < r[1]);

/** 이름 (추정). pool = 실제 시민 목록 */
export function famName(n, k, i, pool = [], fam = familyOf(n)) {
  pool = real(pool);
  const P = famPerson(n, k, i), r = h32((n.uuid || '') + 'nm' + k + i), me = String(n.displayName || '김');
  const s0 = me[0], male = !/여/.test(n.sex || ''), sur = pool.map(c => String(c.displayName || '')[0]).filter(Boolean);
  const other = salt => { for (let j = 0; j < 9; j++) { const s = sur[h32(n.uuid + salt + j) % (sur.length || 1)]; if (s && s !== s0) return s; } return s0 === '이' ? '김' : '이'; };
  const s = { sp: other('sp'), ch: male ? s0 : fam.some(f => f.k === 'sp') ? other('sp') : s0, gc: male ? s0 : other('gc'), fa: s0, sb: s0, mo: other('mo'), gm: other('gm'), rl: other('rl') }[k] ?? s0;
  let given;
  if (P.age < 20) { const L = KID[P.sex] || KID.여자; given = L[r % L.length]; }
  else {
    const near = pool.filter(c => c.sex === P.sex && String(c.displayName || '').length === 3).map(c => [Math.abs((+c.age || 40) - P.age), c]).sort((a, b) => a[0] - b[0]).slice(0, 8);
    given = near.length ? String(near[r % near.length][1].displayName).slice(1) : (P.sex === '남자' ? '영수' : '영희');
  }
  return s + given;
}

// 아이 일과 (추정): 학교급별 수업이 끝나는 때와 학원. 쉬는 날은 동네와 집
function kidPlan(age) {
  const [go, end, ac] = age <= 12 ? [8.3, 14, 17] : age <= 15 ? [8.1, 15.7, 20] : [7.7, 17.5, 22];
  /* 점심은 학교 급식 (12시 ~ 12시 50분) */
  return [[go - 0.4, go, 'commute_transit', 'work', 1.1, 0, 'campus_commute'], [12, 12.85, 'lunch_local', 'work', 1, 1, 'campus_lunch'], [go, end, 'work_focus', 'work', 1, 1, 'study_session'],
    [end, end + 0.5, 'commute_transit', 'leisure', 1.1, 0, 'campus_commute'], [end + 0.5, ac, 'work_focus', 'leisure', 1, 1, 'study_session'], [0, 24, 'home_rest', 'home', 1, 1, 'home_rest']];
}
const kidRest = () => [[10.5, 12, 'park_leisure', 'leisure', 1.05, 0, 'park_leisure'], [15, 17.5, 'social_chat', 'leisure', 1.05, 0, 'evening_hangout'], [0, 24, 'home_rest', 'home', 1, 1, 'home_rest']];

/** 가족 시민들. pool = 실제 시민(일과 plan, planW, planR이 붙은 것), o.school = {lat, lon} 가까운 학교(없으면 null) */
export function famCitizens(n, pool = [], o = {}) {
  pool = real(pool);
  const fam = familyOf(n).slice(0, 3), sp = spouseOf(n, fam), out = [];
  fam.forEach((m, i) => {
    const P = famPerson(n, m.k, i), uuid = `${n.uuid}:fam:${m.k}${i}`, name = famName(n, m.k, i, pool, fam);
    const home = { ...n.anchors.home }, base = { uuid, displayName: name, sex: P.sex, age: P.age, family_type: n.family_type, districtShort: n.districtShort, district: n.district,
      housing_type: n.housing_type, fam: { of: n.uuid, k: m.k, l: m.l }, rel: [[n.uuid, 'f', 0.9]] };
    if (P.age < 20) {
      const sc = o.school ? { ...o.school, label: o.school.label || '학교' } : { ...n.anchors.shelter };
      const ac = { ...(n.anchors.shelter || home), label: (n.anchors.shelter?.label || '') + ' 학원가' };
      out.push({ ...base, occupation: '학생', education_level: P.age <= 12 ? '초등학교' : P.age <= 15 ? '중학교' : '고등학교', anchors: { home, work: sc, leisure: ac, shelter: { ...(n.anchors.shelter || home) } }, plan: kidPlan(P.age), planW: kidPlan(P.age), planR: kidRest() });
      return;
    }
    // 어른: 같은 성별, 비슷한 나이, 같은 일 여부의 실제 시민 일과를 빌린다
    const works = m.k === 'sp' ? !!sp?.work : !((m.k === 'mo' || m.k === 'fa' || m.k === 'gm') && (+n.age || 40) >= 40) && P.age < 65;
    const cand = pool.filter(c => c.plan && c.uuid !== n.uuid && c.sex === P.sex && NOJOB.test(c.occupation || '') !== works)
      .map(c => [Math.abs((+c.age || 40) - P.age), c]).sort((a, b) => a[0] - b[0]).slice(0, 6);
    const t = cand.length ? cand[h32(uuid) % cand.length][1] : null;
    /* 일하지 않는 사람의 'work' 일과(장보기, 점심)는 동네(가까운 역 둘레)에서. 빌린 시민의 회사로 가지 않는다 */
    const an = t ? { home, work: works ? { ...t.anchors.work } : { ...(n.anchors.shelter || home) }, leisure: { ...(n.anchors.leisure || t.anchors.leisure) }, shelter: { ...(n.anchors.shelter || t.anchors.shelter) } } : { ...n.anchors, home };
    out.push({ ...base, occupation: works ? (t?.occupation || '회사원') : P.age >= 60 ? '은퇴' : '주부', education_level: t?.education_level, anchors: an,
      plan: t?.plan || n.plan, planW: t?.planW || t?.plan || n.plan, planR: t?.planR || t?.plan || n.plan, tpl: t?.uuid });
  });
  for (const c of out) for (const d of out) if (c !== d) c.rel.push([d.uuid, 'f', 0.85]); /* 가족끼리도 아는 사이: 같은 바깥 일과면 같이 걷는다 (npc.js 동행, templates cw 'f') */
  for (const c of out) c.plan = o.rest ? c.planR || c.planW : c.planW || c.plan; /* 쉬는 날은 휴일 일과 (npc.js restSync와 같은 규칙) */
  return out;
}
/** 지금 시각에 집에 있는지 (일과 한 가지에서) */
export const famHomeAt = (c, h) => isHome(planAt(c, h) || [0, 24, '', 'home']);
/** 집에 있는 시간대 [[a, b]...] (1분 단위로 일과를 훑어서) */
export function homeWins(c) {
  const W = []; let a = null;
  for (let m = 0; m <= 1440; m++) { const h = m / 60, on = m < 1440 && famHomeAt(c, h); if (on && a == null) a = h; if (!on && a != null) { W.push([a, h]); a = null; } }
  return W.length === 1 && W[0][0] === 0 && W[0][1] >= 24 ? [] : W;
}
/**
 * 가족 시민의 욕구 (추정, 0 ~ 100): 일과에서 읽는다. 일어난 뒤 시간과 일한 시간만큼 피곤해지고(ene),
 * 마지막 끼니(일어나서 아침, 점심 일과, 함께 먹은 저녁 ate)에서 시간이 갈수록 배고파진다(hun). 자는 시간에는 회복 중으로 본다.
 */
export function famNeeds(c, h, ate = null) {
  const P = c.plan || [], wake = P.filter(r => r[3] !== 'home' && r[0] >= 4 && r[0] < 12).reduce((a, r) => Math.min(a, r[0]), 7.5) - 0.5;
  if (h < wake) return { ene: 75, hun: 70 };
  const work = P.reduce((a, r) => a + (/work_focus/.test(r[2]) && r[0] < h ? (Math.min(h, r[1]) - r[0]) * (r[6] === 'study_session' ? 0.7 : 1) : 0), 0);
  const ene = Math.max(10, Math.min(100, 100 - 6 * work - 2.5 * (h - wake)));
  let last = wake; for (const r of P) if (/lunch/.test(r[2]) && r[0] <= h) last = Math.max(last, Math.min(h, r[0] + 0.5));
  /* 저녁: 같이 먹었으면 그때, 아니면 집에 온 뒤(18시 반 이후) 한 시간 기다리다 알아서 먹는다 */
  const back = P.filter(r => r[3] !== 'home' && r[1] >= 17 && r[1] <= h).reduce((a, r) => Math.max(a, r[1]), 0), own = Math.max(18.5, back) + 1;
  if (h >= own && (ate == null || ate < own - 1)) last = Math.max(last, own);
  if (ate != null && ate <= h) last = Math.max(last, ate);
  return { ene: Math.round(ene), hun: Math.round(Math.max(5, Math.min(100, 100 - 12 * (h - last)))) };
}
