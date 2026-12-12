// 지방 계절 날씨 연출 (DOM 없음, node 테스트 가능)
// 도시와 달(KST 달력, 경제 시스템과 같은 실제 날짜)과 하루 때(env.tod)가 맞으면 기존 날씨 시스템(src/weather.js setWeather)의 모드를 잠깐 빌림.
// 실제 관측이 아닌 계절 느낌(추정)이라 화면에도 '계절 연출'로 적음. 맑음일 때만 덮고, 떠나거나 때가 바뀌면 되돌림.
// 사용자가(휴대폰 날씨, 날씨 키) 또는 뉴스 사건이 날씨를 바꿨으면 그쪽이 이김: 되돌리지 않고, 같은 도시,같은 연출은 다시 덮지 않음.
// [이름, 도시 id 정규식, 달 목록, 하루 때(null = 아무 때), 날씨 모드, 아이콘, 설명]
export const SEASON_RULES = [
  ['sea-fog', /^(부산|인천)$/, [4, 5, 6, 7], ['morning'], 'haze', '🌫️', '바다 안개 낀 아침'],
  ['summer-haze', /^대구$/, [6, 7, 8], ['noon'], 'haze', '🥵', '한여름 더위 아지랑이'],
  ['gangwon-snow', /^강원 /, [12, 1, 2], null, 'snow', '❄️', '겨울 눈'],
];

export const kstMonth = (now = Date.now()) => new Date(now + 9 * 36e5).getUTCMonth() + 1;

export function pickRule(cityId, month, tod) {
  if (!cityId) return null;
  for (const [id, re, months, tods, mode, icon, label] of SEASON_RULES)
    if (re.test(cityId) && months.includes(month) && (!tods || tods.includes(tod))) return { id, mode, icon, label };
  return null;
}

// W: 날씨 시스템({ mode, setWeather(mode, silent) }). step 은 이번에 일어난 일 { applied, restored } 를 돌려줌
export function createSeasonFx() {
  let on = null, onKey = null, prev = null, skip = null;
  function step(cityId, month, tod, W) {
    const ev = { applied: null, restored: false };
    if (!W?.setWeather) return ev;
    const r = pickRule(cityId, month, tod), key = r ? cityId + ':' + r.id : null;
    if (on && W.mode !== on.mode) { skip = onKey; on = onKey = null; } // 다른 쪽이 바꿈: 손 떼고 이 연출은 건너뜀
    // 옆 도시가 같은 모드(강원 눈 → 강원 눈)면 날씨는 그대로 두고 연출만 넘김(맑음으로 깜빡이지 않게)
    if (on && key !== onKey && r && r.id === on.id) { on = r; onKey = key; ev.applied = r; return ev; }
    if (on && key !== onKey) { W.setWeather(prev || 'clear', true); on = onKey = null; ev.restored = true; }
    if (skip && key !== skip) skip = null;
    if (r && !on && key !== skip && W.mode === 'clear') { prev = W.mode; W.setWeather(r.mode, true, false, r.id === 'sea-fog'); on = r; onKey = key; ev.applied = r; }
    return ev;
  }
  // 모듈을 내릴 때 등: 아직 빌린 상태면 되돌림
  function release(W) { if (on && W?.mode === on.mode) W.setWeather(prev || 'clear', true); on = onKey = null; }
  return { step, release, get active() { return on; } };
}
