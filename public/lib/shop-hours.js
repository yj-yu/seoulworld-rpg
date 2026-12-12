// 가게 영업시간의 요일 차이 (전국 공통, 추정): city-interact.json open은 평일 시간, openDay.sat는 토요일, openDay.rest는 일요일과
// 공휴일(lib/kr-holidays.js)에 바뀌는 업종만. null이면 그날 쉰다. 은행은 토, 일, 공휴일 휴무, 의원은 토요일 오전만, 약국은
// 일요일과 공휴일 대부분 휴무, 다만 공공심야, 휴일지킴이 약국처럼 날마다 돌아가며 문을 여는 당번 약국이 있다(DUTY). 시각은 게임 시각, 날짜는 실제 KST 날짜.
// openDay.lunar: 설날, 추석 당일에만 더 바뀌는 업종 (동네 식당, 미용실, 옷가게 등은 쉬고 치킨, 빵집, 카페는 짧게; 편의점, PC방은 그대로, 추정).
import { holidayOf, kstDate } from './kr-holidays.js';

// 'wd' 평일, 'sat' 토요일, 'rest' 일요일과 공휴일(토요일인 공휴일 포함). __game.weekday(0 일 .. 6 토)가 있으면 그 요일로 본다 (점검용)
export function dayType(t = Date.now()) {
  const g = globalThis.__game?.weekday, w = Number.isInteger(g) ? g : kstDate(t).wd;
  if (w === 0 || (!Number.isInteger(g) && holidayOf(t))) return 'rest';
  return w === 6 ? 'sat' : 'wd';
}
// 설날, 추석 당일(전날, 다음 날은 아님): 동네 식당, 가게 대부분이 문을 닫는 날. openDay.lunar가 rest 위에 더 닫는다 (추정)
export const lunarDay = (t = Date.now()) => !Number.isInteger(globalThis.__game?.weekday) && /(^|, )(설날|추석)(,|$)/.test(holidayOf(t)?.name || '');

// 당번 약국 (휴일지킴이 약국): 일요일과 공휴일에 약국 열 곳 가운데 한두 곳꼴로 돌아가며 연다. 가게 열쇠(id: 이름과 자리)와 날짜로
// 고른다 (몫 DUTY.share, 시간 DUTY.h; 실제 당번표가 아닌 추정)
export const DUTY = { share: 0.15, h: [9, 21] };
const fnv = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };
export const dutyPharm = (id, t = Date.now()) => !!id && fnv(id + ':' + kstDate(t).key) < DUTY.share;

// 그날의 영업 [시작, 끝] (끝이 24를 넘으면 다음 날 새벽까지), 정해진 시간이 없으면 undefined, 쉬는 날이면 null. id(가게 열쇠)를 주면
// 쉬는 날의 당번 약국은 DUTY.h에 연다
export function hoursFor(k, J, t = Date.now(), id = '') {
  if (k === 'pharm' && id && dayType(t) === 'rest' && dutyPharm(id, t)) return DUTY.h;
  const m = lunarDay(t) && J?.openDay?.lunar;
  if (m && Object.prototype.hasOwnProperty.call(m, k)) return m[k];
  const o = J?.openDay?.[dayType(t)];
  if (o && Object.prototype.hasOwnProperty.call(o, k)) return o[k];
  return J?.open?.[k];
}
// 점심시간: 동네 의원은 평일 13~14시에 진료를 쉰다 (흔한 안내, 추정; 토요일 오전 진료에는 없음)
export const LUNCH = { hosp: [13, 14] };
// 식당 브레이크 타임: 밥집, 고깃집, 면집 셋 중 한 곳꼴은 15~17시에 문을 닫고 저녁 장사를 준비한다 (가게 열쇠로 고름, 추정)
export const BREAK = { kinds: ['food', 'meat', 'noodle'], h: [15, 17], share: 0.3 };
// 그 가게의 그날 쉬는 시간 [시작, 끝] 또는 null
export function lunchOf(k, t = Date.now(), id = '') {
  if (LUNCH[k]) return dayType(t) === 'wd' ? LUNCH[k] : null;
  return id && BREAK.kinds.includes(k) && fnv(id + ':brk') < BREAK.share ? BREAK.h : null;
}
// 게임 시각 h(0 ~ 24)에 열려 있나
export function isOpenAt(k, h, J, t = Date.now(), id = '') {
  const s = hoursFor(k, J, t, id);
  if (s === undefined) return true;
  if (s === null) return false;
  const lb = lunchOf(k, t, id);
  if (lb && h >= lb[0] && h < lb[1]) return false;
  return (h >= s[0] && h < s[1]) || h + 24 < s[1];
}
