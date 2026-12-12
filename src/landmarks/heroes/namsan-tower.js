// [SENTINEL-08] 히어로 랜드마크 근접 지연 로드 빌더, namsan-tower (src/landmarks/index.js에서 무변경 이전)

export function buildNamsanTower(A) {
  // 남산 팔각광장 다단 기단 (-8m 급경사 스커트) + 전망 테라스
  A.frustum('stone', 0, -8, 0, 30, 30, 27, 27, 11, 8, 0, 0xc4beb2, 0, 0, true, false);
  A.frustum('glass', 0, 3, 0, 22, 22, 20.5, 20.5, 11.5, 8, 0, 0x88a4c0, 3.0, 3.8);
  A.box('stone', 0, 14.5, 0, 37, 1.8, 37, 0, 0xd8d2c6);
  A.box('glow', 0, 14.2, 0, 37.4, 0.45, 37.4, 0, 0xffe0a3);
  // 팔각정 (광장 서남측, 화강석 기단 + 8주홍 기둥 + 곡선 팔각 기와지붕)
  A.frustum('stone', -24, 1.5, 18, 9.4, 9.4, 9.0, 9.0, 1.8, 8, 0, 0xd4cec2);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    A.frustum('heritage', -24 + Math.cos(a) * 7.2, 3.3, 18 + Math.sin(a) * 7.2, 0.42, 0.42, 0.38, 0.38, 4.4, 6, 0, 0x9b2c20, 0, 0, false, false);
  }
  A.koreanRoof(-24, 7.6, 18, 19, 19, 4.8, 0, 0x363b42, 0x265844, 0x525a64);

  // 전체 높이 236.7m. 각 층 높이, 반경, 송신 설비 배열과 조명 색은 외관 추정.
  const white = 0xeae9e5, steel = 0x98a6b2, red = 0xbc3236, ice = 0x58bcff;
  const ring = (mat, y, h, r, top, color, cap = false, n = 32) =>
    A.frustum(mat, 0, y, 0, r, r, top, top, h, n, 0, color, r * Math.sin(Math.PI / n), h, cap, cap);
  const band = (y, h, r, color = white, n) => ring('metal', y, h, r, r, color, true, n);
  const light = (y, h, r, color = ice, n) => ring('glow', y, h, r, r, color, false, n);
  const at = (a, y, r) => [Math.cos(a) * r, y, Math.sin(a) * r];
  const bar = (p, q, size, color) => A.beam('metal', ...p, ...q, size, color);

  // 테라스(상단 15.4m)에 닿는 샤프트와 하부 보강 리브
  ring('stone', 15, 119, 6.8, 5.3, white);
  band(15.4, 2.4, 7.5);
  ring('metal', 134, 6, 5.3, 15.5, 0xc6d0d9);
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    bar(at(a, 134, 5.4), at(a, 140, 15.6), 0.3, steel);
    if (i % 2 === 0) {
      bar(at(a, 16, 6.8), at(a, 134, 5.3), 0.29, white);
      A.beam('glow', ...at(a, 18, 7.05), ...at(a, 134, 5.56), 0.16, ice);
    }
  }

  // 전망층은 유리 한 면당 두 창. 캔틸레버 하단과 돌출 처마에 간접광.
  band(140, 2, 16);
  light(140.3, 0.44, 16.1);
  for (const [y, r, top, color] of [
    [142, 15.6, 16, 0x7897ab], [147, 16, 16.4, 0x7193ab],
    [152, 16.4, 17, 0x5985a0], [157, 17, 16.4, 0x5985a0],
    [164, 13.2, 13.8, 0x85a1b8]
  ]) {
    ring('glass', y, 4, r, top, color);
    band(y + 4, 1, top + 0.4);
    light(y + 4.05, 0.26, top + 0.46, y < 152 ? ice : 0xffce87);
    for (let i = 0; i < 32; i++) {
      const a = (i + 0.5) * Math.PI / 16;
      bar(at(a, y, r), at(a, y + 4, top), 0.115, white);
    }
  }
  ring('stone', 162, 2, 16.6, 13.5, white);
  ring('metal', 169, 2, 13.8, 9, steel);
  band(171, 1, 9);

  // 사각 철탑과 가로보. 중간 작업대마다 송신 패널을 외곽에 부착.
  for (let i = 0; i < 12; i++) {
    const y = 172 + i * 4, r = 4.2 - i * 0.25;
    const color = i % 4 < 2 ? white : red;
    for (let j = 0; j < 4; j++) {
      const a = (j + 0.5) * Math.PI / 2, b = a + Math.PI / 2;
      const p = at(a, y, r), q = at(b, y, r);
      const u = at(a, y + 4, r - 0.25), v = at(b, y + 4, r - 0.25);
      bar(p, u, 0.24, color);
      bar(u, v, 0.14, color);
      bar(p, v, 0.12, color);
      bar(q, u, 0.12, color);
    }
    if (i % 4 === 1) {
      band(y, 0.7, r + 1.65, steel, 12);
      light(y + 0.2, 0.35, r + 1.72, ice, 12);
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI / 4;
        A.box('metal', ...at(a, y + 0.7, r + 0.94), 0.48, 3.3, 1.05, -a, white);
      }
    }
  }
  ring('glow', 172, 48, 0.65, 0.3, ice, false, 8);
  for (let i = 0; i < 4; i++) {
    band(220 + 4 * i, 4, 1.3 - 0.29 * i, i % 2 ? red : white, 8);
  }
  ring('glow', 236, 0.7, 0.54, 0.32, 0xff3027, true, 8);
}
