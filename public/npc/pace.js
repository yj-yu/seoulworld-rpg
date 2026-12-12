import { SECONDS_PER_HOUR } from './daily-life.js';

// 목적지 확인은 기존 일과 갱신(초당 한 번)에만 한다. 45m는 실내 입장 반경.
// 추정치: 남은 출퇴근 시간이 짧고 걸어서 제때 도착하기 어려운 경우에만 뛰기 시작한다.
export function schedulePace(a, row, hour, distance) {
  a._jog = row?.[2] === 'exercise_run';
  const left = row?.[1] - hour, remaining = distance - 45;
  const commute = row?.[2] === 'commute_transit' && left > 0 && remaining > 0 && distance < 700;
  const late = commute && left < .3 && remaining > left * SECONDS_PER_HOUR * a.spd;
  a._rush = !!(late && (a._rush ? remaining > 6 : remaining > 14 && left * 60 < 8 + (a.hs0 % 7)));
  a._brisk = !!late;
}

// 속도는 m/s, 시간은 초. 회피, 코너, 횡단보도에서는 걷고 앞이 트인 뒤에 다시 가속한다.
// 보행 회피기가 직전 프레임에 계산한 감속률을 재사용한다. 현재 프레임의 회피와 제동은 별도 적용.
export function streetPace(a, dt, slippery, nearPlayer, fx, fz) {
  const walk = a.spd, age = +a.npc?.age;
  const jog = a._jog ?? (a.activity === 'exercise_run');
  if (!jog && !a._rush && !a._brisk && !(a._pace > walk)) {
    a._clear = 0;
    return a._pace = walk;
  }
  const alone = !a._escort && !a.cmp && !a._cp && !a._rd && age >= 16 && age < 60;
  // 꼭짓점을 넘기는 한 프레임에는 회피기의 heading이 0이어서 직전 진행 방향을 따로 기억한다.
  const turn = a._paceX != null && a._paceX * fx + a._paceZ * fz < .76;
  a._paceX = fx; a._paceZ = fz;
  const slow = !alone || slippery || a._crossWalk || a.xg || nearPlayer || a._walk?.scale < .94 || turn;
  let target = walk;
  if (slow) a._clear = 0;
  else if (jog || a._rush) {
    a._clear = (a._clear || 0) + dt;
    if (a._clear >= .85) target = (jog ? 2.78 : 2.93) + (a.hs0 % 11) * .035;
  } else {
    a._clear = 0;
    if (a._brisk) target = Math.min(2.05, walk * 1.24);
  }
  const v = a._pace ?? walk;
  return a._pace = Math.max(v - 3.6 * dt, Math.min(v + 1.55 * dt, target));
}
