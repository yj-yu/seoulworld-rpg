export const SECONDS_PER_HOUR = 90;

// 미리 만든 일과는 수면 이유가 따로 있다. 도시 모형은 야간 근무자의 낮잠 시간도 고려한다.
export function sleepPeriod(n, row, h) {
  if (row[2] !== 'home_rest') return false;
  if (row[6] === 'sleep') return true;
  return n.plan?.[0]?.[2] === 'work_focus' ? h >= 7 && h < 15 : h >= 23 || h < 7;
}

// 일과 완료는 하루 동안 유효하다. 자정을 넘긴 뒤 끝난 작업은 새 날의 같은 일정을 완료시키지 않는다.
export function syncDay(life, h) {
  if (life.prevH - h > 12) {
    life.done = new Set();
    life.k = life.lw = '';
    life.um?.clear();
  }
  life.prevH = h;
  return life.done;
}

// 시민 일과에서 추정한 욕구. 시간당 변화량과 끼니 시각은 모형 가정이다.
// 매 프레임 인구 전체를 저장하지 않고, 화면에 나타난 사람의 그날 일과만 따라간다.
const clamp = x => Math.max(0, Math.min(1, x));
const overlap = (a, b, lo, hi) => Math.max(0, Math.min(b, hi) - Math.max(a, lo));

function start(night) {
  return night ? { ene: .71, hun: .49, soc: .6, fun: .52 } : { ene: .36, hun: .39, soc: .61, fun: .6 };
}

function advance(v, night, a, b, act) {
  const home = act === 'home_rest', work = act === 'work_focus', run = act === 'exercise_run';
  const sleep = !home ? 0 : night ? overlap(a, b, 7, 15) : overlap(a, b, 0, 7) + overlap(a, b, 23, 24);
  const awake = b - a - sleep;
  // 집과 일터에서 먹는 끼니도 반영한다. 실제 외출 식사와 겹치면 1에서 포화된다.
  let meal = act === 'lunch_local' ? awake : 0;
  if (home || work) {
    for (const h of night ? [1, 6.5, 15, 20] : [7, 12.5, 18.5]) meal += overlap(a, b, h, h + .5);
  }
  v.ene = clamp(v.ene + sleep * .105 + awake * (run ? -.17 : act === 'cafe_break' ? .12 : home ? -.018 : -.058));
  v.hun = clamp(v.hun + meal * 1.8 - awake * (run ? .2 : .135) - sleep * .035);
  v.soc = clamp(v.soc + awake * (act === 'social_chat' ? .64 : work ? .011 : -.036));
  v.fun = clamp(v.fun + awake * (work ? -.055 : act === 'commute_transit' ? -.03 : home ? .012 : .2));
  return v;
}

// 활동을 정할 때와 상황판, 빙의 시작 때 같은 시계와 욕구를 쓴다.
export function dailyNeeds(n, h) {
  const night = n.plan?.[0]?.[2] === 'work_focus', v = start(night);
  for (const [a, b, act] of n.plan || []) {
    if (a >= h) break;
    advance(v, night, a, Math.min(b, h), act);
  }
  const met = Object.values(n.met || {}).reduce((sum, x) => sum + x, 0);
  v.soc = clamp(v.soc + .06 * (n.ties?.length || 0) + .12 * met);
  return v;
}

// 출근, 등교, 이동은 그대로 두고 외출 때만 고른다. 같은 시민은 같은 날 같은 선택을 한다.
export function planOutings(rows, seed, day, age) {
  const night = rows[0]?.[2] === 'work_focus', v = start(night);
  const social = (seed & 255) / 255, athletic = ((seed >>> 8) & 255) / 255;
  let last;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], [a, b] = r;
    if (r[2] === 'errand_shop') {
      const lunch = a >= 11 && a < 14, dinner = a >= 17 && a < 21;
      const choice = ((Math.imul(seed ^ day, 0x9e3779b1) + Math.imul(i, 0x85ebca6b)) >>> 0) / 4294967296;
      let act = 'errand_shop';
      if (((lunch || dinner) && v.hun < .55) || v.hun < .12) act = 'lunch_local';
      else if (v.ene < .36 && age >= 19) act = 'cafe_break';
      else if (v.soc < .36 + social * .32 && choice < social) act = 'social_chat';
      else if (v.ene > .68 && athletic > .6 && a < 10 && b - a > .3) act = 'exercise_run';
      else if (v.fun < .4 || choice < .28 || last === act) act = 'park_leisure';
      r[2] = r[6] = last = act;
      r[4] = act === 'exercise_run' ? 1.9 : act === 'park_leisure' ? .88 : 1;
    }
    advance(v, night, a, b, r[2]);
  }
  return rows;
}
