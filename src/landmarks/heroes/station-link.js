// 서울역 남쪽 선상역사(rail/s_-1_0.json의 h)와 본관 사이의 추정 유리 연결통로.
// 지면 기준은 구역사 Y 31.2m. 기둥 없이 선로 위로 걸쳐 열차 공간을 비워 둔다.
export function buildLink(A) {
  const x = -61, z = 217, silver = 0xc9d5dd;
  A.box('metal', x, 9.1, z, 15, 1, 28, 0, 0x607084);
  A.box('glass', x, 10.1, z, 14, 4.3, 28, 0, 0x96bdcc, 3.5, 4.3);
  A.box('metal', x, 14.4, z, 15.5, .6, 28, 0, silver);
  for (const side of [-1, 1]) {
    const u = x + side * 7.1;
    A.box('glow', u, 14.1, z, .22, .15, 27, 0, 0xffdcaa);
    for (let i = -4; i < 4; i++) {
      const v = z + 3.5 * i;
      A.beam('metal', u, 10, v, u, 14.4, v, .22, silver);
      A.beam('metal', u, i % 2 ? 14.4 : 10, v, u, i % 2 ? 10 : 14.4, v + 3.5, .17, silver);
    }
  }
}
