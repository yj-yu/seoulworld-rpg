// 거리 버스킹 (DOM 없음, three 없음, WebAudio 없음, node 테스트 가능): 지방 도시 명소,공원,번화가(jegi-core jegiSites) 가운데
// 저녁(KST EVE_H) 비,눈이 아닐 때 날짜마다 다른 SHARE 몫의 자리에 버스커가 나옴(자리 이름+날짜 해시). 노래는 자리+날짜로 정해지는
// 지어낸 곡(5음 음계 멜로디 + I-V-vi-IV 베이스, 녹음 파일 없음, 실제 노래 아님): 제목은 TITLES 가운데 하나.
// LISTEN_R 안에 머물며 한 곡(SONG_BEATS 박)을 끝까지 들으면(LEAVE_R 밖으로 나가면 처음부터) 도시마다 처음 한 번 도장
// saved.busk = { cities: { 도시: { t: 처음 끝까지 들은 시각, title } }, heard: 끝까지 들은 수, claps: 박수 수 }
export const EVE_H = [18, 22], SHARE = 60, SHOW_R = 60, LISTEN_R = 15, LEAVE_R = 25, SONG_BEATS = 64, BUSK_XP = 10;
export const TITLES = ['골목길 편지', '바닷바람 노래', '막차를 기다리며', '불빛 아래서', '여름밤 산책', '첫눈 오는 날', '오래된 사진', '우리 동네 하늘'];
// C 장조 5음(도 레 미 솔 라), MIDI. 화음 뿌리(베이스): C G Am F
const PENTA = [0, 2, 4, 7, 9], ROOTS = [48, 43, 45, 41], CHORD = [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]];

export function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const rng = seed => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// 오늘 저녁 이 자리에 버스커가 있나
export const buskerOn = (site, dayKey) => hash(`${site?.name}|${dayKey}`) % 100 < SHARE;
export const evening = h => h >= EVE_H[0] && h < EVE_H[1];

// 곡: { title, bpm, key(반음 옮김), notes: [[박, MIDI, 길이(박), 세기, 'm'|'b']] } 멜로디는 8분음표 바탕, 화음 음 위주, 마디 끝은 길게
export function songFor(seed) {
  const r = rng(hash('song|' + seed)), bpm = 84 + Math.floor(r() * 5) * 6, key = [0, 2, -3, 5, -1][Math.floor(r() * 5)];
  const title = TITLES[Math.floor(r() * TITLES.length)], notes = [];
  // 4마디 동기(motif) 둘(A, B)을 A A B A 로: 귀에 남게
  const motif = () => {
    const out = []; let deg = 2 + Math.floor(r() * 3);
    for (let bar = 0; bar < 4; bar++) for (let e = 0; e < 8; e++) {
      if (e === 7 || (e % 2 && r() < .35)) continue;
      const strong = e % 4 === 0, ch = CHORD[bar];
      deg = Math.max(0, Math.min(9, deg + (r() < .5 ? -1 : 1) * (r() < .7 ? 1 : 2)));
      let m = 60 + Math.floor(deg / 5) * 12 + PENTA[deg % 5];
      if (strong) { const pc = ch.map(c => c % 12), near = pc.map(c => 60 + c + (60 + c < m - 6 ? 12 : 0)).sort((a, b) => Math.abs(a - m) - Math.abs(b - m))[0]; m = near; }
      out.push([bar * 4 + e / 2, m, e === 6 ? 1 : .5, strong ? .9 : .65]);
    }
    return out;
  };
  const A = motif(), B = motif();
  [A, A, B, A].forEach((mo, i) => { for (const [t, m, d, v] of mo) notes.push([i * 16 + t, m + key, d, v, 'm']); });
  for (let bar = 0; bar < SONG_BEATS / 4; bar++) { const root = ROOTS[bar % 4] + key; notes.push([bar * 4, root, 1.5, .8, 'b'], [bar * 4 + 2, root + 7, 1, .6, 'b']); }
  notes.sort((a, b) => a[0] - b[0]);
  return { title, bpm, key, notes, beats: SONG_BEATS, secs: SONG_BEATS * 60 / bpm };
}
// 박 [b0, b1) 사이 음들(재생 예약용)
export const notesBetween = (song, b0, b1) => song.notes.filter(n => n[0] >= b0 && n[0] < b1);
export const midiHz = m => 440 * 2 ** ((m - 69) / 12);

export function createBusking(saved) {
  if (!saved.busk || typeof saved.busk !== 'object' || Array.isArray(saved.busk)) saved.busk = {};
  const S = saved.busk;
  if (!S.cities || typeof S.cities !== 'object' || Array.isArray(S.cities)) S.cities = {};
  for (const k of ['heard', 'claps']) if (!Number.isInteger(S[k]) || S[k] < 0) S[k] = 0;
  let cur = null;
  // 폴마다: o = { site, city, song, d(버스커까지 m), now }. 돌려줌 null 또는 { type: start|leave|heard }
  function step(o) {
    if (!o?.site || !o.song) { const was = cur; cur = null; return was ? { type: 'leave', was } : null; }
    if (cur && cur.site !== o.site.name) cur = null;
    if (!cur) {
      if (o.d > LISTEN_R) return null;
      cur = { site: o.site.name, city: o.city, t0: o.now, done: false, title: o.song.title, secs: o.song.secs };
      return { type: 'start', cur };
    }
    if (o.d > LEAVE_R) { const was = cur; cur = null; return { type: 'leave', was }; }
    if (!cur.done && o.now - cur.t0 >= cur.secs * 1000) {
      cur.done = true; S.heard++;
      const first = !S.cities[cur.city];
      if (first) S.cities[cur.city] = { t: o.now, title: cur.title };
      return { type: 'heard', cur, first, n: Object.keys(S.cities).length };
    }
    return null;
  }
  const clap = () => { S.claps++; return S.claps; };
  const cities = () => Object.keys(S.cities);
  return { step, clap, cities, get cur() { return cur; }, saved: S };
}

// 버스커 상자들(버스커 좌표계: +z 가 듣는 쪽): [가로, 높이, 두께, x, y, z, 색 키]
export const BUSK_PARTS = [
  [.32, .8, .2, 0, .4, 0, 'pants'], [.42, .6, .24, 0, 1.1, 0, 'coat'], [.22, .24, .22, 0, 1.55, 0, 'skin'], [.24, .08, .24, 0, 1.69, 0, 'hair'],
  [.4, .46, .1, .02, 1.05, .2, 'guitar'], [.07, .07, .55, .3, 1.22, .2, 'neck'],
  [.03, 1.45, .03, 0, .72, .55, 'stand'], [.06, .1, .06, 0, 1.48, .5, 'stand'],
  [.36, .1, .9, .55, .05, .8, 'case'], [.3, .02, .8, .55, .11, .8, 'lining'],
];
export const BUSK_COL = { pants: 0x2b2f3a, coat: 0x3f6f8f, skin: 0xe0b48f, hair: 0x2a1d17, guitar: 0xb8743a, neck: 0x4a3222, stand: 0x222222, case: 0x1d1d22, lining: 0x7a2236 };
