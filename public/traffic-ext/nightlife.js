// [BLDG-B] Regional night life: Friday and Saturday nights in the regional downtowns (shared by public/npc/regional-crowd.js for the
// walking crowd and public/traffic-ext/regional.js for taxis; out of the bundle).
// Downtown points and radii are ESTIMATED (the middle of each nightlife district from public maps, not a measured footfall), and so are
// the levels: on those nights the walking crowd is lifted to NIGHT_PED of the plain-street 18:00 peak (1.4: a downtown's own weekday
// evening peak, regional-crowd.js DOWN_WD at 18:00, held through the night out; it was 0.8, below the downtown's 19:00 crowd, so the
// night emptied the streets: gpu-a shots-1213-y, Chungjang-ro and Dongseong-ro on a Friday at 21:00) and every taxi of the
// fleet runs, until 01:00, fading out by 01:30. The day is the real weekday (KST); __game.weekday (0 Sunday .. 6 Saturday) overrides
// it for checks, as __game.hour does the hour.
import { lifeWeekday } from '../lib/kr-holidays.js';
export const NIGHT_SPOTS = [
  // [name, lat, lon, full radius m]
  ['Seomyeon', 35.1565, 129.0590, 450],
  ['Dongseong-ro', 35.8690, 128.5960, 450],
  ['Chungjang-ro', 35.1480, 126.9170, 400],
  ['Eunhaeng-dong', 36.3285, 127.4280, 400],
];
// fades to nothing NIGHT_FADE m beyond the full radius
export const NIGHT_FADE = 350, NIGHT_PED = 1.4, NIGHT_TAXI = 1, NIGHT_RANK = 0.6;
export const kstDay = (t = Date.now()) => new Date(t + 9 * 36e5).getUTCDay();
// 공휴일은 주말처럼 (다음 날도 쉬면 토요일, 아니면 일요일), 쉬는 날 앞 평일은 금요일처럼 본다 (lib/kr-holidays.js lifeWeekday)
export const weekday = () => { const w = globalThis.__game?.weekday; return Number.isInteger(w) ? w : lifeWeekday(); };
// 0..1 by hour on day wd: Friday and Saturday from 19:30 (full at 20:30) to midnight, and the small hours after them (Saturday and
// Sunday) full to 01:00, nothing after 01:30
export function nightTime(h, wd) {
  if (!Number.isFinite(h)) return 0;
  h = ((h % 24) + 24) % 24;
  if ((wd === 5 || wd === 6) && h >= 19.5) return Math.min(1, h - 19.5);
  if ((wd === 6 || wd === 0) && h < 1.5) return h < 1 ? 1 : 1 - (h - 1) / 0.5;
  return 0;
}
// toXZ(lat, lon) -> [x, z]; at(x, z, h, wd) -> { w: 0..1 (time x place), name } of the nearest downtown in reach
export function createNightlife(toXZ) {
  const S = NIGHT_SPOTS.map(([name, la, lo, r]) => { const [x, z] = toXZ(la, lo); return { name, x, z, r }; });
  function at(x, z, h, wd = weekday()) {
    const t = nightTime(h, wd);
    if (!t) return { w: 0, name: null };
    let w = 0, name = null;
    for (const s of S) { const d = Math.hypot(s.x - x, s.z - z), p = d <= s.r ? 1 : Math.max(0, 1 - (d - s.r) / NIGHT_FADE); if (p > w) { w = p; name = s.name; } }
    return { w: w * t, name: w ? name : null };
  }
  return { at, spots: S };
}
