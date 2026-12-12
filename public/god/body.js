// 신과 몸: 플레이어(신)의 것과 깃든 몸(시민 또는 나의 캐릭터)의 것을 나누는 저장소 (Vite 번들 밖 모듈)
//   신에게 남는 것: 권능, 레벨과 경험치, 성향 검사(Big Five), 인연(도와준 시민), 탐험 기록, 플레이 기록, 화면 설정.
//   몸에 붙는 것: 욕구, 기분, 생활 능력, 인생 목표, 일기, 지갑(돈), 연락처와 메시지, 집, 시민들이 기억하는 관계(호감, 대화), 말벗 기록.
//   몸 id: 'me' = 나의 캐릭터(시민에게 깃들지 않았을 때), 그 밖에는 시민 uuid.
//   다른 모듈과의 약속 (window 이벤트):
//     'koop:body-save' : 몸이 바뀌기 직전. 메모리에 든 몸 상태를 localStorage 에 바로 써야 한다.
//     'koop:body' {id, prev, n, fresh, away} : 저장소를 새 몸 것으로 바꾼 뒤. 몸 상태를 localStorage 에서 다시 읽는다.
//   설계와 불변식: docs/GOD-BODY.md
export const STORE = 'seoulworld-rpg.body.v1';
// 몸에 붙는 저장 키: '*' 는 값 전체, 배열은 그 객체의 필드만 (나머지 필드는 신 것)
export const SCOPE = {
  'seoulworld-rpg.life.v1': '*',
  'seoulworld-rpg.phone.v1': ['ct', 'msgs', 'unread', 'home', 'num', 'fam'],
  'seoulworld.quests.v1': ['won'],
  'seoulsim.nim.key.mem': '*',
  'seoulsim.nim.key.seen': '*',
  'seoulworld-rpg.psy.v1': '*',
  // 시민이 기억하는 '내가 한 일'(태워다 줌, 말벗, 차로 침)과 동네 소문은 그 일을 한 몸의 것이다 (신이 다른 몸으로 가면 모른다)
  'seoulsim.nim.key.deed': '*',
  'seoulsim.nim.key.rep': '*',
};
export const BUDGET = 600000; // 몸 저장 전체 글자 수 상한 (localStorage는 출처마다 약 500만 자. 넘으면 오래된 시민 몸부터 잊는다)
export const KEEP = 12; // 'me' 말고 기억해 두는 시민 몸 수 (오래된 몸은 다음에 깃들 때 새로 시작)
export const AWAY_H = 6; // 이만큼(실제 시간) 떠나 있던 시민 몸은 그동안 스스로 살았으므로 욕구를 다시 맞춘다

const js = s => { try { return s == null ? undefined : JSON.parse(s); } catch { return undefined; } };
const h32 = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** 저장소(Storage 모양)에서 한 키의 몸 몫을 꺼낸다 */
function take(ls, key, sc) {
  const v = js(ls.getItem(key));
  if (sc === '*') return v;
  const o = {}; if (v && typeof v === 'object') for (const f of sc) if (v[f] !== undefined) o[f] = v[f];
  return o;
}
/** 한 키의 몸 몫을 저장소에 넣는다 (필드 범위면 신 몫 필드는 그대로 둔다) */
function put(ls, key, sc, d) {
  if (sc === '*') { if (d === undefined) ls.removeItem(key); else ls.setItem(key, JSON.stringify(d)); return; }
  const v = js(ls.getItem(key)); const o = v && typeof v === 'object' ? v : {};
  for (const f of sc) { if (d && d[f] !== undefined) o[f] = d[f]; else delete o[f]; }
  ls.setItem(key, JSON.stringify(o));
}

export const load = ls => { const s = js(ls.getItem(STORE)); return s && typeof s === 'object' && s.by ? s : { v: 1, cur: 'me', by: {} }; };
export const cur = ls => load(ls).cur || 'me';

/**
 * 몸 바꾸기 (순수 로직, node 에서 시험): 지금 저장소의 몸 몫을 cur 몸 칸에 넣고, to 몸 칸(없으면 seed)을 저장소에 푼다.
 * 돌려주는 값: { prev, fresh: 처음 깃든 몸인지, away: 떠나 있던 시간(시간 단위) }
 */
export function swap(ls, to, seed, now = Date.now(), settle = null) {
  const s = load(ls), prev = s.cur || 'me';
  if (prev === to) return { prev, fresh: false, away: 0, same: true };
  const out = {}; for (const k in SCOPE) out[k] = take(ls, k, SCOPE[k]);
  s.by[prev] = { ...(s.by[prev] || {}), t: now, d: out };
  const slot = s.by[to], fresh = !slot?.d, away = slot?.t ? (now - slot.t) / 36e5 : 0;
  const d = fresh ? (to === 'me' ? {} : seed?.() || {}) : slot.d;
  const st = !fresh && away > 0 && settle ? settle(d, away) : null; // 떠나 있던 동안 그 몸이 스스로 산 몫 (지갑)
  for (const k in SCOPE) put(ls, k, SCOPE[k], d[k]);
  s.by[to] = { ...(slot || {}), t: now, d: null }; // 지금 깃든 몸의 진짜 값은 저장소 키들에 있다 (두 곳에 두지 않는다)
  if (fresh) s.by[to].at = now;
  s.cur = to;
  // 오래된 시민 몸 정리 ('me' 와 지금 몸은 남긴다)
  const old = Object.keys(s.by).filter(k => k !== 'me' && k !== to).sort((a, b) => (s.by[b].t || 0) - (s.by[a].t || 0)).slice(KEEP);
  for (const k of old) delete s.by[k];
  let txt = JSON.stringify(s);
  while (txt.length > BUDGET) { /* 크기 상한: 가장 오래된 시민 몸부터 ('me'와 지금 몸은 남긴다) */
    const o2 = Object.keys(s.by).filter(k => k !== 'me' && k !== to).sort((a, b) => (s.by[a].t || 0) - (s.by[b].t || 0))[0];
    if (!o2) break; delete s.by[o2]; txt = JSON.stringify(s);
  }
  ls.setItem(STORE, txt);
  return { prev, fresh, away, settle: st };
}

// ===== 처음 깃드는 시민 몸의 시작값 (그 사람의 실제 관계, 집, 지갑, 직업 능력) =====
// 2024 임금근로 일자리 월평균 소득(만원, 국가데이터처 2026-02 발표): 19세 이하 95, 20대 271, 30대 397, 40대 469, 50대 445, 60대 293, 70대 이상 165
export const PAY = [[20, 95], [30, 271], [40, 397], [50, 469], [60, 445], [70, 293], [999, 165]];
const NOJOB = /은퇴|무직|주부|학생|해당없음|없음/;
// 직업에서 오는 생활 능력 (life.json skills: cook sing game fit charm know). 경험치 80 = 3레벨, 320 = 5레벨
const SKJ = [[/조리|요리|음식|제과|제빵|바리스타/, 'cook', 320], [/운동|체육|건설|배달|운전|택배|경비|청소|농|어업/, 'fit', 180], [/교사|교수|연구|강사|의사|약사|변호|회계|공학|개발|기술자/, 'know', 320],
  [/판매|영업|상담|서비스|미용|접객|안내/, 'charm', 180], [/가수|음악|연주|배우|방송/, 'sing', 320]];
export function skillsOf(n) {
  const sk = {}, o = n.occupation || '', age = +n.age || 35;
  for (const [re, k, xp] of SKJ) if (re.test(o)) sk[k] = Math.max(sk[k] || 0, xp);
  if (/대학|대학원|석사|박사/.test(n.education_level || '')) sk.know = Math.max(sk.know || 0, 80);
  if (age < 35) sk.game = Math.max(sk.game || 0, 80);
  if (age >= 50) sk.cook = Math.max(sk.cook || 0, 80); // 오래 살림한 사람 (추정)
  return sk;
}
/** 월 소득(만원, 추정): 일하는 사람은 연령대 평균 임금, 소득 없는 사람은 용돈, 연금 수준 (walletOf 와 같은 기준) */
export function payOf(n) {
  const age = +n.age || 35;
  return n.sim?.wageMan || (NOJOB.test(n.occupation || '') ? (age < 25 ? 40 : age >= 65 ? 120 : 60) : PAY.find(p => age < p[0])[1]);
}
// ===== 지갑: 월급날과 고정 지출 (단순화, 추정) =====
// 2024 가계동향: 가구 월평균 소비지출 289만원, 평균소비성향 약 69% (2024 4분기 69.0%). 실수령은 세전의 0.85로 본다.
export const PAYDAY = 25, APC = 0.69, HOUSING = 0.13, TAKE = 0.85; // 월급날(흔한 날, 추정), 소비성향, 생활비 중 주거비 몫(매달 1일 자동이체, 추정)
const kd = t => { const d = new Date(t + 9 * 36e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() }; };
// 가구 소비지출(만원/월): 2023 전체 가구 279.2, 1인 가구 163 (통계청 '2024 통계로 보는 1인 가구'), 평균 가구원 2.3명으로
//   가구원 수 탄력성 0.65를 맞추고 2024 전체 가구 289만원으로 올린다. hhSpend(1) 약 169만원, hhSpend(4) 약 415만원
export const hhSpend = fz => 289 * (Math.max(1, fz) / 2.3) ** 0.65 * 1e4;
// 맞벌이: 유배우 가구 중 맞벌이 비율(국가데이터처 지역별고용조사, 가구주 연령): 2024 하반기 30대 61.5, 40대 59.2, 50대 58.0, 전체 48.0%,
//   2025 하반기 전체 48.6%. 29세 이하와 60세 이상은 발표 기사에 없어 전체 평균에 맞춘 추정(50, 33%)
export const DUAL = [[30, 0.50], [40, 0.615], [50, 0.592], [60, 0.58], [999, 0.33]];
const earns = n => !NOJOB.test(n.occupation || '') || !!n.sim?.wageMan;
/** 배우자 (추정): 일하는지(시민마다 고정된 운으로 DUAL 확률), 일하면 같은 연령대 평균 임금의 0.8 (가구 안 둘째 소득, 단순화) */
export function spouseOf(n, fam = familyOf(n)) {
  if (!fam.some(f => f.k === 'sp')) return null;
  const age = +n.age || 35, p = DUAL.find(d => age < d[0])[1], me = earns(n);
  /* 내가 일하지 않으면 배우자는 거의 일한다(외벌이 가구의 벌이), 내가 일하면 맞벌이 확률 */
  const work = me ? (h32('dual' + (n.uuid || n.name || age)) % 1000) / 1000 < p : true;
  return { work, net: work ? PAY.find(q => age < q[0])[1] * 1e4 * TAKE * (me ? 0.8 : 1) : 0 };
}
/** 이 몸이 생활비를 대는 몫 (추정): 혼자면 다, 부모와 사는 젊은 사람은 조금,
 *  배우자가 있으면 두 사람 벌이의 비율로 (외벌이면 버는 사람이 거의 다, 벌지 않는 쪽은 용돈만큼) */
export function shareOf(n, fam = familyOf(n), net) {
  const ks = fam.map(f => f.k), age = +n.age || 35;
  if (!ks.length) return 1;
  if ((ks.includes('mo') || ks.includes('fa')) && age < 40) return 0.25;
  if (ks.includes('sp')) { const s = spouseOf(n, fam), m = net ?? payOf(n) * 1e4 * (earns(n) ? TAKE : 1); return Math.min(0.95, Math.max(0.1, m / (m + (s?.net || 0)))); }
  return 0.85;
}
/** 한 달 돈의 흐름(원, 추정): 실수령, 이 몸이 쓰는 생활비, 저축. 배우자 벌이(sp)도 함께 */
export function monthOf(n) {
  const job = earns(n), net = payOf(n) * 1e4 * (job ? TAKE : 1);
  const fam = familyOf(n), sp = spouseOf(n, fam), C = Math.min(net * (job ? APC : 0.95), hhSpend(fam.length + 1) * shareOf(n, fam, net));
  return { net, C, save: net - C, sp };
}
/** 지갑 시작값(원, 추정): 월급날에서 며칠 지났는지에 따라 이번 달 생활비가 얼마나 남았는지 */
export function walletOf(n, now = Date.now()) {
  const { C } = monthOf(n), t = kd(now), since = (t.d - PAYDAY + 31) % 31, r = (h32('w' + n.uuid) % 1000) / 1000;
  return Math.max(1e4, Math.round(C * (0.2 + 0.8 * (1 - since / 31)) * (0.85 + 0.3 * r) / 1e3) * 1e3);
}
/**
 * 떠나 있던 h 시간 동안의 통장 (단순화): 날짜가 바뀔 때마다 생활비 하루치(주거비 뺀 몫)가 나가고,
 * 1일에 주거비, 25일에 실수령 월급이 들어오고 그중 저축 몫은 바로 빠진다. 바닥나면 더 쓰지 않는다(카드 결제는 다루지 않음).
 */
export function settleWallet(n, won, h, now = Date.now()) {
  const { net, C, save } = monthOf(n), w0 = Number.isFinite(won) ? won : walletOf(n, now);
  let w = w0, inc = 0, sav = 0, out = 0, pay = 0;
  const start = now - Math.min(h, 92 * 24) * 36e5;
  for (let t = Math.ceil((start + 9 * 36e5) / 864e5) * 864e5 - 9 * 36e5; t <= now; t += 864e5) { // KST 자정마다
    const d = kd(t).d;
    if (d === PAYDAY) { w += net - save; inc += net; sav += save; pay++; }
    let o = C * (1 - HOUSING) / 30 + (d === 1 ? C * HOUSING : 0); o = Math.min(o, Math.max(0, w)); w -= o; out += o;
  }
  const R = x => Math.round(x / 100) * 100;
  return { w: R(w), inc: R(inc), save: R(sav), out: R(out), pay, days: h / 24 };
}
// 함께 사는 가족 (가구 유형 문자열에서, 이름 없이 폰에 저장된 호칭으로). 데이터에 가구원 개인은 없으므로 추정이다
const FAM = [[/배우자/, 'sp'], [/자녀/, 'ch'], [/손자녀/, 'gc'], [/어머니|편부모|부모/, 'mo'], [/아버지|부모/, 'fa'], [/형제자매/, 'sb'], [/친인척/, 'rl']];
export function familyOf(n) {
  const ft = String(n.family_type || '').replace('(한부모)', '').replace('편부모', '어머니'), age = +n.age || 35, f = /여/.test(n.sex), out = [];
  if (/혼자/.test(ft)) return out;
  for (const [re, k] of FAM) if (re.test(ft) && !(k === 'ch' && /손자녀/.test(ft) && !/[^손]자녀/.test(ft))) out.push(k);
  if (/부모와 동거/.test(ft) && !out.includes('mo')) out.push('mo', 'fa');
  if (/기타2세대/.test(ft)) out.push(age >= 45 ? 'ch' : 'mo');
  if (/기타3세대/.test(ft)) out.push(...(age >= 60 ? ['ch', 'gc'] : age >= 35 ? ['mo', 'ch'] : ['mo', 'gm']));
  // 폰에 저장된 호칭: 배우자는 내 성별 따라, 부모는 엄마, 아빠 (나이 들면 어머니, 아버지)
  const L = { sp: f ? '남편' : '아내', ch: age >= 55 ? '아들' : '첫째', gc: '손주', mo: age >= 40 ? '어머니' : '엄마', fa: age >= 40 ? '아버지' : '아빠', sb: '동생', rl: age >= 60 ? '조카' : '이모', gm: '할머니' };
  return [...new Set(out)].map(k => ({ k, l: L[k] }));
}
const REL_AFF = { f: 0.55, c: 0.35, n: 0.25 }; // 시민이 이 몸을 대하는 처음 호감 (관계 강도 곱)
const REL_L = { f: '친구', c: '직장 동료', n: '이웃' };
/**
 * 시민 n 의 몸 시작값. ctx: { find(uuid) -> 시민, toXZ(lat, lon) -> [x, z] }
 * 관계(routines.json rel: [uuid, 'f'|'c'|'n', 강도])는 연락처, 시민 쪽 호감, 낯익음으로 들어간다.
 */
export function seedOf(n, ctx = {}, now = Date.now()) {
  const rel = (n.rel || []).map(([u, k, v]) => [u, k, +v || 0.5, ctx.find?.(u)]).filter(r => r[3]);
  const ct = rel.map(([u, k, , o], i) => ({ u, n: o.displayName, l: REL_L[k] || '', at: now - (i + 1) * 864e5, r: k }));
  const mem = {}, seen = {};
  for (const [u, k, v] of rel) { mem[u] = { m: [], a: Math.round((REL_AFF[k] || 0.2) * (0.6 + 0.4 * v) * 100) / 100, c: [], t: now - 864e5 }; seen[u] = [3, now - 864e5]; }
  const hm = n.anchors?.home, xz = hm && ctx.toXZ?.(hm.lat, hm.lon);
  const h = h32('num' + n.uuid);
  return {
    'seoulworld-rpg.life.v1': { sk: skillsOf(n), log: [], est: 1 },
    'seoulworld-rpg.phone.v1': { ct, fam: familyOf(n), msgs: [], unread: 0, home: xz ? { name: hm.label, x: xz[0], z: xz[1], own: 1 } : undefined, num: `010-${1000 + h % 9000}-${1000 + (h >>> 14) % 9000}` },
    'seoulworld.quests.v1': { won: walletOf(n, now) },
    'seoulsim.nim.key.mem': mem,
    'seoulsim.nim.key.seen': seen,
    'seoulworld-rpg.psy.v1': {},
  };
}

// ===== 브라우저 =====
/** 몸을 바꾼다. 같은 몸이면 아무것도 하지 않는다. n: 시민(또는 'me' 일 때 없음) */
export function switchTo(id, n = null, ctx = {}) {
  const ls = globalThis.localStorage; if (!ls) return { fresh: false, away: 0, same: true };
  if (cur(ls) === id) return { prev: id, fresh: false, away: 0, same: true };
  dispatchEvent(new CustomEvent('koop:body-save'));
  const r = swap(ls, id, () => n && seedOf(n, ctx), Date.now(), n && id !== 'me' ? (d, h) => {
    if (h < 1) return null; const q = d['seoulworld.quests.v1'] ||= {}, x = settleWallet(n, q.won, h); q.won = x.w; return x;
  } : null);
  dispatchEvent(new CustomEvent('koop:body', { detail: { id, prev: r.prev, n, fresh: r.fresh, away: r.away } }));
  return r;
}
/** 지금 몸 id ('me' 또는 시민 uuid) */
export const current = () => { try { return cur(globalThis.localStorage); } catch { return 'me'; } };
/** 기억된 몸 목록 (메뉴, 시험용) */
export const bodies = () => { try { const s = load(globalThis.localStorage); return Object.entries(s.by).map(([id, b]) => ({ id, t: b.t, at: b.at, cur: id === s.cur })); } catch { return []; } };

// ===== 함께 사는 가족 한 사람 (집 안과 집 밖이 같은 답을 쓰도록 여기 한 곳에) =====
/** 가족 한 사람의 나이, 성별 (가구원 데이터가 없어 이 몸의 나이와 호칭에서 추정) */
export function famPerson(n, k, i) {
  const age = +n.age || 40, fem = /여/.test(n.sex || ''), r = h32((n.uuid || '') + k + i);
  const ag = { sp: age + (r % 5) - 2, mo: age + 27 + r % 6, fa: age + 29 + r % 6, ch: age < 50 ? Math.max(5, Math.min(17, age - 31 - r % 5)) : age - 27 - r % 5, gc: 7 + r % 8, sb: Math.max(15, age - 3 - r % 6), rl: age - 25, gm: age + 50 }[k] || age;
  const sx = k === 'sp' ? !fem : k === 'mo' || k === 'gm' || k === 'rl' ? true : k === 'fa' ? false : !!(r & 1);
  return { age: ag, sex: sx ? '여자' : '남자', kid: ag < 13 };
}

