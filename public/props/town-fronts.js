// 지방 읍내 큰길 저층 가게 앞(김제,화순,홍성 같은 읍 중심가): 알루미늄 틀 가게 전면(낮 유리 / 밤 셔터), 기울어진 천 차양, 옛날식 간판. 절차적 추정(실측 아님: 업종,상호,간판 위치 데이터 없음)
// 번들 밖 모듈(public/props, totalJS 밖): src/street-props-bundle.js가 처음 쓸 때 URL로 받아 make(L).create(o)
// 대상(지방 청크 = manifest에 없는 청크, Near 충돌체): 용도 k=2,3, 높이(옥상 − 벽 앞 지반) 2.8~8.5m 건물의 4m 이상 변 중
//   바깥 1.5/3/4.5/6m 중 한 점이 큰길(지방 도로 등급 1 간선 ~ 4 이면도로, 다리 제외) 위이고, 워커 1층 상가 띠 면이 없는 변(띠 있는 면은 shop-fronts,projecting-signs 몫)
//   변 해시 75%만(나머지는 그냥 집). 바깥 0.5m가 다른 건물 안이면 생략
// 칸 = 변 길이 / round(길이 / 4.5)(shop-fronts 칸과 같은 식), 칸마다 가게 하나:
//   전면: 알루미늄 틀(칸 폭 −0.3, 지반 ~ 2.5m, 벽 앞 0.05m) + 낮 유리(밤에 여는 15%는 늘 유리) / 밤 셔터(85%)
//   차양: 칸 폭 −0.4m, 깊이 1.1m(바깥 끝이 차도 안이면 0.6m, 그래도 안이면 없음), 벽 쪽 2.75m에서 20° 아래로, 앞 드림 0.25m. 5색 중 하나
//   1층 건물(높이 < 4.5m): 칸마다 가로 간판(차양 위 2.8m ~ min(옥상 − 0.15, 3.6)m, 벽 앞 0.12m), 글자 판(가로 칸)
//   2층 건물: 칸마다 층 사이 가로 간판(2.8 ~ 3.5m), 변 한쪽 끝(해시) 0.8m 안쪽에 벽에서 직각으로 튀어나온 세로 간판 하나(0.6 × 2.2m, 두께 0.14m, 벽에서 0.15m 띄움, 위아래 철물), 양면 세로 글자 판.
//     돌출 간판이 차도,이웃 건물에 걸리면 같은 자리 벽에 붙인 세로 간판(3.7 ~ 5.7m)
//     간판 바깥 끝,차양 바깥 끝이 차도(등급 ≤ 5) 가장자리 0.3m 안으로 들어가거나 다른 건물 안이면 그 부품 생략
// 글자: 업종 일반 낱말 16개(약국, 철물 등, 상호,상표 아님), 런타임 캔버스 아틀라스 1장(가로 칸 16 + 세로 칸 16), 글자 판은 per-instance morph로 32개 사각형 중 하나만 펼침(apt-numbers 방식)
// 메시 2개(DC +2): 0 단위 상자(틀,유리,셔터,차양,간판,철물, instanceColor), 1 글자 판(아틀라스, alphaTest, instanceColor = 글자색). 서울 청크는 빈 배치
// 낮,밤 = 상가 재질 발광 > 0.8(shop-fronts와 같은 판정), 바뀌면 같은 배치로 다시 그림
// 올린 뒤에는 캔버스 픽셀을 놓는다(다시 그리지 않는 고정 아틀라스, iOS에서는 캔버스가 GPU 메모리를 따로 잡는다)
const relCv = t => (t && (t.onUpdate = () => { t.onUpdate = null; if (t.image) t.image.width = t.image.height = 1; }), t);
export const WORDS = ['약국', '철물', '식당', '다방', '이용원', '미용실', '상회', '정육점', '양품점', '문구', '사진관', '방앗간', '농약사', '종묘사', '수선', '전파사'];
// 도심 상가 거리 1층(서면, 동성로, 은행동, 충장로 같은 지방 도심): 워커 상가 띠가 빠져 1층이 맨 벽인 높은 상업 건물 변
//   대상: 용도 k = 3, 필로티(b.pil),경사 지붕,유리 벽 아님, 높이(옥상 − 벽 앞 지반) 8.5 ~ 80 m, 바깥 1.5/3/4.5/6 m에 등급 1~4 길(읍내 규칙과 같음),
//   그 면에 워커 상가 띠 없음, 변 가운데 40 m 안 워커 상가 띠 면 3개 이상(상가 거리), 변 해시 < 0.9(나머지 10 %는 로비,주차 입구 같은 맨 벽)
//   public/props/corner-stores.js도 이 판정으로 같은 변을 건너뜀(한 변에 가게 둘 안 겹침)
//   bf = [[x, z, 법선 x, 법선 z, 길이]](워커 상가 띠 면), H(x, z) 지반, hash = street-props hash
// PLAZA: 길 없는 도심 변이 볼 마당 깊이(m)
export const PLAZA = 12, DT_N2 = 8, DT_K2MAX = 20, DT_P = 0.9, DT_R = 40, DT_N = 3, DT_HMIN = 8.5, DT_HMAX = 80, LANE = [1.5, 3, 4.5, 6, 7.5, 9];
export function isDowntownEdge(b, hh, mx, mz, bf, hash) {
  if (b.k !== 3 || b.pil || b.ridge || b.gw || !(hh > DT_HMIN && hh <= DT_HMAX)) return false;
  if (hash(mx * 1.37 + 3, mz * 1.91 - 5) >= DT_P) return false;
  let n = 0;
  for (const f of bf) if ((f[0] - mx) ** 2 + (f[1] - mz) ** 2 < DT_R * DT_R && ++n >= DT_N) return true;
  return false;
}
// [gpu-a shots-1213-t 대구 4] 넓힌 도심 변(mode 'dtx','full'만; isDowntownEdge는 그대로): 붉은 벽돌 중층(범어동 35.8575,128.6235) 같은 용도 k 2(주거,근린 섞임)
//   8.5 ~ DT_K2MAX m도 가게 띠 면이 40 m 안 DT_N2개 이상(상가 밀집)이면 도심 변. corner-stores도 이것으로 건너뜀
// [gpu-a shots-1213-v 송도 5] 신도시 고층 사무동(송도 37.3900,126.6380): 워커 상가 띠가 둘레에 하나도 없어 1층이 위층과 같은 유리였음.
//   상업(k 3) 탑 높이 DT_TH ~ DT_THMAX m, 바닥 상자 DT_TA m² 이상이면 띠 면 수와 상관없이 도심 변(저층부 가게, 추정)
//   [gpu-a shots-1213-w 부산 센텀 4] 높고 가는 동(k 1)도 바닥 상자 DT_TA1 m² 이상(아파트 한 동보다 훨씬 큰 주상복합 저층부, 35.1705,129.1325)이면 같음
export const DT_TH = 25, DT_THMAX = 250, DT_TA = 1500, KA = 150, KH = 9, KR = 12, DT_TA1 = 8000, SIGN_GLOW = 1.4, SIGN_LED = [1, 0.9, 0.72];
export function isDowntownEdgeX(b, hh, mx, mz, bf, hash) {
  if (isDowntownEdge(b, hh, mx, mz, bf, hash)) return true;
  const fa = (b.x1 - b.x0) * (b.z1 - b.z0);
  if ((b.k === 3 && fa >= DT_TA || b.k === 1 && fa >= DT_TA1) && !b.pil && !b.ridge && !b.gw && hh >= DT_TH && hh <= DT_THMAX && hash(mx * 1.37 + 3, mz * 1.91 - 5) < DT_P) return true;
  if (b.k !== 2 || b.pil || b.ridge || b.gw || !(hh > DT_HMIN && hh <= DT_K2MAX)) return false;
  if (hash(mx * 1.37 + 3, mz * 1.91 - 5) >= DT_P) return false;
  let n = 0;
  for (const f of bf) if ((f[0] - mx) ** 2 + (f[1] - mz) ** 2 < DT_R * DT_R && ++n >= DT_N2) return true;
  return false;
}
// 도심 가게 간판 낱말(WORDS 번호): 약국, 식당, 미용실, 문구, 사진관, 수선(읍내 옛 업종 방앗간,농약사 등은 뺌)
const DT_WORDS = [0, 2, 5, 9, 10, 14];
import { make as makeShopFronts } from './shop-fronts.js';
import { clockHour, closesAt, closingTimes, shopKey, isOpen } from './shop-hours.js';
export function make(L) {
  const { THREE, createStreetProps, pip, hash, isBldg, mergeParts, warm, run } = L;
  // shop-fronts 칸 배치(셔터 함,유리문 자리)를 같은 식으로 다시 셈: L에 facesFromShop,placeBoardsSteps,groundIndex가 있을 때만(번들 L, 노드 검사 L은 넘길 때만)
  let sf0;
  const SF = () => sf0 ?? (sf0 = L.facesFromShop && L.placeBoardsSteps && L.groundIndex ? makeShopFronts(L) : null);
  // 띠 칸 아래 전면 색: 굽도리,타일 벽(베이지, 벽돌, 슬레이트, 흰 타일, 초록 타일, 나무)
  const TILE = [[0.75, 0.68, 0.55], [0.55, 0.3, 0.22], [0.35, 0.38, 0.42], [0.85, 0.85, 0.82], [0.3, 0.45, 0.35], [0.45, 0.3, 0.18]].map(c => c.map(v => v ** 2.2));
  const SGLASS = [0.16, 0.2, 0.23].map(v => v ** 2.2), FRAME = [[0.22, 0.23, 0.24], [0.62, 0.63, 0.62], [0.3, 0.2, 0.12]].map(c => c.map(v => v ** 2.2));
  const { max: Mmax, min: Mmin, round: Mround, hypot: Mhypot, atan2: Matan2, sin: Msin, cos: Mcos, floor: Mfloor, PI } = Math;
  const lin = c => c.map(v => v ** 2.2);
  const ALU = lin([0.55, 0.57, 0.58]), GLASS = lin([0.2, 0.26, 0.3]), SHUT = lin([0.6, 0.61, 0.6]), IRON = lin([0.15, 0.15, 0.16]);
  const AWN = [[0.2, 0.45, 0.3], [0.2, 0.32, 0.6], [0.7, 0.2, 0.18], [0.85, 0.5, 0.15], [0.86, 0.82, 0.7]].map(lin);
  // 간판 [바탕, 글자]: 흰 바탕 빨간 글자, 파랑 바탕 흰 글자, 빨강 바탕 흰 글자, 노랑 바탕 검정 글자, 초록 바탕 흰 글자
  const BOARD = [[[0.92, 0.92, 0.88], [0.75, 0.1, 0.08]], [[0.12, 0.28, 0.6], [0.95, 0.95, 0.95]], [[0.68, 0.12, 0.1], [0.96, 0.96, 0.94]], [[0.95, 0.8, 0.2], [0.08, 0.08, 0.08]], [[0.15, 0.42, 0.25], [0.95, 0.95, 0.95]]].map(p => p.map(lin));
  const NW = WORDS.length;
  const isKr = (o, { tx, tz }) => !!o.manifest?.chunks && !o.manifest.chunks[tx + ',' + tz];
  // 상가 띠 면(워커 shop 메시, 정점 4개 = 한 면): 가운데,법선
  const bandFaces = shop => {
    if (!shop) return [];
    const P = shop.attributes.position.array, N = shop.attributes.normal.array, out = [];
    for (let v = 0; v + 3 < P.length / 3; v += 4) out.push([(P[v * 3] + P[v * 3 + 3]) / 2, (P[v * 3 + 2] + P[v * 3 + 5]) / 2, N[v * 3], N[v * 3 + 2], Mhypot(P[v * 3 + 3] - P[v * 3], P[v * 3 + 5] - P[v * 3 + 2])]);
    return out;
  };
  // 반환 [{ t: 0 상자 / 1 글자, ph: 0 늘 / 1 밤 / 2 낮, x, y(가운데), z, yaw, p(앞으로 숙임), s, col, g(글자 칸) }]
  // 기록 placeSteps.last = { dtEdges, dtCells, dtVacant }(도심 변,칸,빈 가게 수)
  // mode: 'town'(기본, 읍내 규칙만: 예전과 같음) / 'dt'(도심 상가 거리 1층만) / 'all'(읍내 + 도심, 예전 런타임 층 그대로)
  //   / 'dtx'(넓힌 도심: dt + 골목 변 lane + 밀집 k 2 중층, gpu-a shots-1213-t) / 'strip'(띠 칸 아래 전면만) / 'full'(읍내 + dtx + strip)
  //   / 'kiosk'(넓은 판 가운데 외딴 작은 건물 1층만, gpu-a shots-1213-w) / 'fullk'(런타임 층: full + kiosk)
  function* placeSteps({ tx, tz, coll: own, bAt, rd, H, shop, mode = 'town', cover, ter }) {
    const out = [], bf = bandFaces(shop);
    let dtEdges = 0, dtCells = 0, dtVacant = 0;
    const clearPlaza = (b, mx, mz, nx, nz) => {
      for (let d = 0.5; d <= PLAZA + 1e-9; d += 0.5) { const x = mx + nx * d, z = mz + nz * d; if (inO(b, x, z) || rd(x, z, 0.5, 9, 0, 1)) return false; }
      return !cover || cover(mx + nx * PLAZA, mz + nz * PLAZA) === 0;
    };
    // lane: 마당이 막힌 도심 변은 길(등급 1 ~ 9) 1.5 ~ 9 m 앞이면 그 길까지 비었을 때 가게(gpu-a shots-1213-t 광주 3,대구 4: 뒷골목,건물 사이 길, 넓은 보도 뒤 큰길)
    const clearFront = (b, mx, mz, nx, nz, lane) => {
      const dr = lane ? LANE.find(d => rd(mx + nx * d, mz + nz * d, 0, 9, 1, 1)) : [1.5, 3, 4.5, 6].find(d => rd(mx + nx * d, mz + nz * d, 0, 4, 1, 1));
      if (dr === undefined) return false;
      for (let d = 0.5; d <= dr + 1e-9; d += 0.5) if (inO(b, mx + nx * d, mz + nz * d)) return false;
      return true;
    };
    const inO = (b, x, z) => bAt(x, z).some(o => o !== b && isBldg(o) && pip(x, z, o.pts));
    const KC = new Map(), kiosk = b => { if (!KC.has(b)) KC.set(b, (b.x1 - b.x0) * (b.z1 - b.z0) <= KA && !b.pil && !b.gw && [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]].every(([a, c]) => !inO(b, a < 0 ? b.x0 - KR : a > 0 ? b.x1 + KR : (b.x0 + b.x1) / 2, c < 0 ? b.z0 - KR : c > 0 ? b.z1 + KR : (b.z0 + b.z1) / 2))); return KC.get(b); };
    const clearKiosk = (b, mx, mz, nx, nz) => {
      for (let d = 0.5; d <= 6 + 1e-9; d += 0.5) { const x = mx + nx * d, z = mz + nz * d; if (inO(b, x, z) || rd(x, z, 0.5, 9, 0, 1)) return false; }
      const c = cover ? cover(mx + nx * 6, mz + nz * 6) : 0; return c === 0 || c === 6;
    };
    const onCarr = (x, z) => rd(x, z, -0.3, 5, 0, 1);
    let k = 0;
    const XM = mode === 'dtx' || mode === 'full' || mode === 'fullk';
    for (const b of own) {
      if (++k % 32 === 0) yield;
      // k 1(높고 가는 동)은 넓힌 모드에서 바닥 상자 DT_TA1 m² 이상(주상복합 저층부, isDowntownEdgeX)만
      if (!isBldg(b) || (b.k !== 2 && b.k !== 3 && !(XM && b.k === 1 && (b.x1 - b.x0) * (b.z1 - b.z0) >= DT_TA1)) || !(b.pts?.length >= 6) || b.ridge || b.gw) continue;
      const P = b.pts, n = P.length >> 1;
      let s2 = 0;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; s2 += P[i * 2] * P[j * 2 + 1] - P[j * 2] * P[i * 2 + 1]; }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = P[i * 2], az = P[i * 2 + 1], dx = P[j * 2] - ax, dz = P[j * 2 + 1] - az, L0 = Mhypot(dx, dz);
        if (L0 < 4) continue;
        const ux = dx / L0, uz = dz / L0, sg = s2 < 0 ? -1 : 1, nx = uz * sg, nz = -ux * sg, mx = ax + dx / 2, mz = az + dz / 2;
        if (pip(mx + nx * 0.5, mz + nz * 0.5, P) || inO(b, mx + nx * 0.5, mz + nz * 0.5)) continue;
        // 길 앞(읍내,도심 규칙) 또는 도심만: 넓은 마당 앞(plaza, 아래 dt 판정에서 clearPlaza)
        const onRoad = [1.5, 3, 4.5, 6].some(d => rd(mx + nx * d, mz + nz * d, 0, 4, 1, 1));
        if (mode === 'strip' || !onRoad && mode === 'town') continue;
        if (bf.some(([x, z, fx, fz, l]) => Mhypot(x - mx, z - mz) < L0 / 2 + l / 2 + 0.5 && fx * nx + fz * nz > 0.9 && Math.abs((x - mx) * nx + (z - mz) * nz) < 0.6)) continue;
        const g = Mmin(H(mx + nx * 0.6, mz + nz * 0.6), H(ax + nx * 0.6, az + nz * 0.6), H(P[j * 2] + nx * 0.6, P[j * 2 + 1] + nz * 0.6)), hh = b.top - g;
        // dt = 도심 상가 거리 높은 건물 1층(isDowntownEdge). 아니면 읍내 규칙 그대로(해시 < 0.75, 높이 2.8 ~ 8.5 m)
        // 도심 변은 앞이 트여야 함: 벽 앞 0.5 m부터 처음 길 점(1.5/3/4.5/6 m)까지 0.5 m마다 다른 건물 밖(맞붙은 건물 사이 틈을 거리로 보지 않게)
        // [gpu-a shots-1213-s 울산 2, 창원 3] 울산 삼산동,창원 상남동 같은 계획 도심은 큰 가구(블록) 안 길 자료가 없어 상가,사무동 1층이 길이 아니라
        //   블록 안 넓은 포장 마당을 봄: 도심 변은 길 대신 앞 0.5 ~ PLAZA m가 다른 건물,길 밖이고 PLAZA m 끝이 포장 지면(cover 0, ctx.cover 없으면 늘)이어도 됨
        // dtx,full: 넓힌 판정(isDowntownEdgeX) + 마당이 막히면 lane(길 등급 1 ~ 9가 LANE 앞)
        const X = mode === 'dtx' || mode === 'full' || mode === 'fullk';
        let dt = (X ? isDowntownEdgeX : isDowntownEdge)(b, hh, mx, mz, bf, hash) && (onRoad ? clearFront(b, mx, mz, nx, nz) : clearPlaza(b, mx, mz, nx, nz) || X && LANE.some(d => rd(mx + nx * d, mz + nz * d, 0, 9, 1, 1)) && clearFront(b, mx, mz, nx, nz, 1));
        // [gpu-a shots-1213-w 부산 센텀 1] 넓은 판 가운데 외딴 작은 건물(35.1685,129.1345 큰 유리동 앞 2층 상자 하나): 판매점,카페 1층(mode 'kiosk','fullk')
        //   바닥 상자 KA m² 이하, 높이 2.8 ~ KH m, 상자 둘레 KR m 8점이 다른 건물 밖(외딴), 변 앞 0.5 ~ 6 m가 다른 건물,길 밖이고 6 m 끝이 포장(덮개 0) 또는 돌 광장(6)
        if (mode === 'kiosk') dt = false;
        if (!dt && (mode === 'kiosk' || mode === 'fullk') && hh >= 2.8 && hh <= KH && kiosk(b) && clearKiosk(b, mx, mz, nx, nz)) dt = true;
        if (!dt && !onRoad) continue;
        if (dt ? mode === 'town' : mode === 'dt' || mode === 'dtx' || mode === 'kiosk' || hash(mx * 1.37 + 3, mz * 1.91 - 5) >= 0.75 || hh < 2.8 || hh > 8.5) continue;
        if (dt) dtEdges++;
        const yaw = Matan2(nx, nz), sb = Mmax(1, Mround(L0 / 4.5)), w = L0 / sb;
        // 로컬 (a: 변 방향, d: 벽 앞, y) → 항목. 상자 로컬 x = (nz, −nx)(정면에서 본 오른쪽), z = 바깥. 글자 판도 같은 축이라 x 배율은 늘 양수(거울 없음)
        const put = (t, ph, a, d, y, s, col, o = {}) => out.push({ t, ph, x: ax + ux * a + nx * d, y, z: az + uz * a + nz * d, yaw, s, col, ...o });
        const h = q => hash(mx * (0.61 + q * 0.17) + q, mz * (0.43 + q * 0.11) - q);
        for (let c = 0; c < sb; c++) {
          const t = (c + 0.5) * w, hc = q => hash((ax + ux * t) * (0.71 + q * 0.13) + q, (az + uz * t) * (0.53 + q * 0.07) - q);
          // 도심: 맞벽 건물이 많아 칸 끝이 이웃 건물에 들어가면 그 칸 전체 생략(틀,유리,셔터,간판 바닥 네 모서리, 벽 뒤 0.01, 벽 선 0(이웃 건물 변과 겹친 선), 앞 0.13 m)
          if (dt && [-1, 1].some(e => [-0.01, 0, 0.13].some(d => inO(b, ax + ux * (t + e * (w - 0.3) / 2) + nx * d, az + uz * (t + e * (w - 0.3) / 2) + nz * d)))) continue;
          // 도심(dt): 밤에 여는 가게 45 %, 빈 가게 10 %(낮,밤 셔터, 유리,차양 없음), 차양 30 %, 낱말 = DT_WORDS
          const vac = dt && hc(5) < 0.1, open = !vac && hc(1) < (dt ? 0.45 : 0.15), word = dt ? DT_WORDS[Mround(hc(2) * (DT_WORDS.length - 1))] : Mround(hc(2) * (NW - 1)), bc = BOARD[Mround(hc(3) * 4)];
          put(0, 0, t, 0.025, g + 1.25, [w - 0.3, 2.5, 0.05], ALU);
          if (!vac) put(0, open ? 0 : 2, t, 0.055, g + 1.2, [w - 0.5, 2.2, 0.04], GLASS);
          if (!open) put(0, vac ? 0 : 1, t, 0.065, g + 1.25, [w - 0.32, 2.5, 0.06], SHUT);
          if (dt) dtCells++, vac && dtVacant++;
          // 차양: 깊이 1.1 → 0.6 → 없음
          const ac = AWN[Mround(hc(4) * 4)], th = 0.35;
          for (const dp of dt && (vac || hc(6) >= 0.3) ? [] : [1.1, 0.6]) {
            const fy = g + 2.75 - dp * Msin(th), ends = [-1, 1].map(e => [ax + ux * (t + e * (w - 0.4) / 2) + nx * (dp + 0.05), az + uz * (t + e * (w - 0.4) / 2) + nz * (dp + 0.05)]);
            if (ends.some(([x, z]) => onCarr(x, z) || inO(b, x, z)) || fy - 0.25 < g + 2.1) continue;
            put(0, 0, t, dp / 2 * Mcos(th) + 0.02, g + 2.75 - dp / 2 * Msin(th), [w - 0.4, 0.05, dp], ac, { p: th });
            put(0, 0, t, dp * Mcos(th) + 0.02, fy - 0.125, [w - 0.4, 0.25, 0.03], ac);
            break;
          }
          // 가로 간판 + 글자(가로 칸 word, 판 비율 4:1): 1층 건물은 처마 밑까지, 2층 건물은 층 사이 띠(3.5m까지)
          // 도심: 1층 위 띠 간판 2.8 ~ 3.7 m
          const y0 = g + 2.8, y1 = Mmin(b.top - 0.15, g + (dt ? 3.7 : hh < 4.5 ? 3.6 : 3.5));
          if (y1 - y0 >= 0.5) {
            put(0, 0, t, 0.06, (y0 + y1) / 2, [w - 0.3, y1 - y0, 0.12], bc[0]);
            const th2 = (y1 - y0) * 0.7, tw = Mmin(w - 0.6, th2 * 4);
            put(1, 0, t, 0.125, (y0 + y1) / 2, [tw, th2, 1], bc[1], { g: word });
          }
        }
        // 2층 건물: 세로 간판 하나(변 한쪽 끝 0.8m 안), 판 가운데 = 벽 앞 0.45m
        if (hh >= 4.5 && !dt) {
          const a = h(1) < 0.5 ? 0.8 : L0 - 0.8, word = Mround(h(2) * (NW - 1)), bc = BOARD[Mround(h(3) * 4)];
          const yb = g + 2.95, ytop = Mmin(b.top - 0.4, yb + 2.2), bh = ytop - yb;
          const pts = [0.15, 0.45, 0.78].map(d => [ax + ux * a + nx * d, az + uz * a + nz * d]);
          // 돌출이 차도,이웃 건물에 걸리면 벽에 붙인 세로 간판(가로 간판 위 3.7m ~ min(옥상 − 0.3, 5.7)m, 폭 0.6m, 벽 앞 0.06m)
          const fb = Mmin(b.top - 0.3, g + 5.7) - (g + 3.7);
          if (bh >= 1.4 && pts.some(([x, z]) => onCarr(x, z) || inO(b, x, z))) {
            if (fb >= 1.2) { const a2 = Mmin(Mmax(a, 0.5), L0 - 0.5); put(0, 0, a2, 0.06, g + 3.7 + fb / 2, [0.6, fb, 0.1], bc[0]); put(1, 0, a2, 0.115, g + 3.7 + fb / 2, [0.42, fb * 0.85, 1], bc[1], { g: NW + word }); }
          } else if (bh >= 1.4) {
            const vy = yaw + PI / 2; // 판 로컬 x = 바깥(n), z = 변 방향
            const pv = (t, d, y, s, col, o = {}) => out.push({ t, ph: 0, x: ax + ux * a + nx * d, y, z: az + uz * a + nz * d, yaw: vy, s, col, ...o });
            pv(0, 0.45, yb + bh / 2, [0.6, bh, 0.14], bc[0]);
            for (const fy of [yb + 0.15, ytop - 0.15]) put(0, 0, a, 0.08, fy, [0.04, 0.04, 0.16], IRON);
            // 글자 판 양면: 판 면 법선 = ±변 방향(판 두께 0.14 / 2 + 5mm 앞)
            for (const e of [1, -1]) {
              const fyaw = Matan2(ux * e, uz * e);
              out.push({ t: 1, ph: 0, x: ax + ux * (a + e * 0.075) + nx * 0.45, y: yb + bh / 2, z: az + uz * (a + e * 0.075) + nz * 0.45, yaw: fyaw, s: [0.42, bh * 0.85, 1], col: bc[1], g: NW + word });
            }
          }
        }
      }
    }
    // [gpu-a shots-1213-t 광주 5] 띠 칸 아래 전면(mode 'strip','full'): 지방 워커 상가 띠는 칸마다 같은 회색 셔터,유리 무늬라 블록마다 똑같았음.
    //   shop-fronts 칸(셔터 함 = 칸 가운데 벽 위, 폭 w − 0.4, 밑 = 띠 윗끝 − 1.8; 유리문 = 칸 한쪽)을 그대로 다시 세고, 빈 가게(낮 셔터) 칸은 뺌.
    //   칸 해시 40 %: 통유리 앞(굽도리 0.45 m 타일색 + 유리 + 알루미늄,흰,갈색 틀 세로살 1.3 m 간격), 25 %: 타일 벽 + 창 하나(1.2 × 1.0 m), 35 %: 그대로(워커 무늬).
    //   문 자리(문 가운데 ±0.6 m)는 비움. 벽 앞 0.02 ~ 0.08 m(셔터 함 0 ~ 0.26 m 아래, 밤 셔터 0.1 m 뒤). 밤에 셔터 내리는 칸의 유리는 낮만(ph 2)
    let stripCells = 0;
    const stripV = [0, 0];
    if ((mode === 'full' || mode === 'fullk' || mode === 'strip') && shop && SF()) {
      const sfi = yield* SF().placeSteps({ shop, rd, bAt, H, ter: ter || (() => true), rm: [], tx, tz, kr: true });
      const doors = sfi.filter(it => it.t === 0 && it.s[2] < 0), shut = sfi.filter(it => it.t === 1 && it.ph !== 2);
      let k = 0;
      for (const hs of sfi) {
        if (hs.t !== 0 || hs.s[2] < 0) continue;
        if (++k % 32 === 0) yield;
        const yaw = hs.yaw, ux = Mcos(yaw), uz = -Msin(yaw), nx = Msin(yaw), nz = Mcos(yaw), w = hs.s[0] + 0.4, top = hs.y;
        const sh = shut.find(q => Mhypot(q.x - hs.x, q.z - hs.z) < 1e-3 && Math.abs(q.yaw - yaw) < 1e-6);
        if (sh && sh.ph === 0) continue;
        const hc = i => hash(hs.x * (0.37 + i * 0.11) + i * 3, hs.z * (0.59 + i * 0.05) - i), r = hc(0);
        if (r >= 0.65) continue;
        const g = Mmin(...[-w / 2 + 0.3, 0, w / 2 - 0.3].map(a => H(hs.x + ux * a + nx * 0.2, hs.z + uz * a + nz * 0.2)));
        if (top - g < 1.8) continue;
        const dr = doors.find(q => Mhypot(q.x - hs.x, q.z - hs.z) < w / 2 && Math.abs(q.yaw - yaw) < 1e-6), ad = dr ? (dr.x - hs.x) * ux + (dr.z - hs.z) * uz : null;
        // 문 자리 뺀 구간들
        const segs = ad === null ? [[-w / 2 + 0.2, w / 2 - 0.2]] : [[-w / 2 + 0.2, ad - 0.6], [ad + 0.6, w / 2 - 0.2]];
        // 낮 유리 부품(ph 2)은 hk = 이 칸 셔터의 벽 방향 좌표(public/props/shop-hours.js 가게 열쇠: 셔터와 같은 시각에 열고 닫음)
        const put = (ph, a, d, y, sz, col) => out.push({ t: 0, ph, x: hs.x + ux * a + nx * d, y, z: hs.z + uz * a + nz * d, yaw, s: sz, col, st: 1, ...(ph === 2 ? { hk: hs.x * ux + hs.z * uz } : {}) });
        const tile = TILE[Mround(hc(1) * 5)], fr = FRAME[Mround(hc(2) * 2)], gph = sh ? 2 : 0;
        stripCells++;
        if (r < 0.4) {
          stripV[0]++;
          const gh = top - 0.05 - (g + 0.45);
          for (const [a0, a1] of segs) {
            const l = a1 - a0;
            if (l < 0.6) continue;
            const am = (a0 + a1) / 2;
            put(0, am, 0.05, g + 0.225, [l, 0.45, 0.06], tile);
            put(gph, am, 0.04, g + 0.45 + gh / 2, [l, gh, 0.02], SGLASS);
            const m = Mmax(1, Mround(l / 1.3));
            for (let i = 0; i <= m; i++) put(gph, a0 + l * i / m, 0.06, g + 0.45 + gh / 2, [0.05, gh, 0.05], fr);
          }
        } else {
          stripV[1]++;
          let big = null;
          for (const [a0, a1] of segs) { const l = a1 - a0; if (l < 0.6) continue; put(0, (a0 + a1) / 2, 0.04, (g + top - 0.05) / 2, [l, top - 0.05 - g, 0.04], tile); if (!big || l > big[1] - big[0]) big = [a0, a1]; }
          if (big && big[1] - big[0] >= 1.6 && top - g >= 2.2) { const am = (big[0] + big[1]) / 2; put(0, am, 0.065, g + 1.5, [1.3, 1.1, 0.02], fr); put(0, am, 0.075, g + 1.5, [1.2, 1.0, 0.02], SGLASS); }
        }
      }
    }
    placeSteps.last = { dtEdges, dtCells, dtVacant, stripCells, stripV };
    return out;
  }

  const buildGeometry = () => mergeParts([[new THREE.BoxGeometry(1, 1, 1), [1, 1, 1]]]);
  // 글자 판 32장(가로 칸 0~15: 아틀라스 위 1/3, 세로 칸 16~31: 아래 2/3), 크기 1 × 1, 원점에 접고 morph k가 k번 판만 펼침(상대값)
  const AW = 1536, AH = 288;
  function buildTextGeometry() {
    const G = [];
    for (let k = 0; k < NW * 2; k++) G.push([new THREE.PlaneGeometry(1, 1), [1, 1, 1]]);
    const m = mergeParts(G);
    // mergeParts가 uv를 지우므로 판마다 아틀라스 칸 uv를 붙임(판마다 정점 4개: 왼위, 오른위, 왼아래, 오른아래)
    const U = new Float32Array(m.attributes.position.count * 2);
    for (let k = 0; k < NW * 2; k++) for (let i = 0; i < 4; i++) {
      const v = k < NW, x = i & 1, y = i < 2 ? 1 : 0;
      const u0 = v ? (k % 8) * 192 / AW : (k - NW) * 48 / AW, cw = v ? 192 / AW : 48 / AW, v0 = v ? 1 - (Math.floor(k / 8) + 1) * 48 / AH : 0, ch = v ? 48 / AH : 192 / AH;
      U[(k * 4 + i) * 2] = u0 + x * cw; U[(k * 4 + i) * 2 + 1] = v0 + y * ch;
    }
    m.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    const p = m.attributes.position;
    m.morphAttributes.position = [...Array(NW * 2)].map((_, k) => { const a = p.clone(); for (let i = 0; i < a.count; i++) if ((i >> 2) !== k) a.setXYZ(i, 0, 0, 0); return a; });
    p.array.fill(0); m.morphTargetsRelative = true;
    return m;
  }
  function atlas() {
    const cv = document.createElement('canvas'), c = cv.getContext('2d');
    cv.width = AW; cv.height = AH;
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const F = '"Noto Sans KR","Noto Sans CJK KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
    WORDS.forEach((wd, k) => {
      c.font = `bold 38px ${F}`; c.fillText(wd, (k % 8) * 192 + 96, Math.floor(k / 8) * 48 + 25, 180);
      c.font = `bold 40px ${F}`; [...wd].forEach((ch, i, A) => c.fillText(ch, k * 48 + 24, 96 + 96 + (i - (A.length - 1) / 2) * Mmin(46, 180 / A.length), 44));
    });
    return relCv(new THREE.CanvasTexture(cv));
  }

  const MAX = [8000, 1200];
  const create = o => {
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), QP = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), RX = new THREE.Vector3(1, 0, 0), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
    const mo = { morphTargetInfluences: Array(NW * 2).fill(0) };
    // [gpu-a shots-1213-y 충장로 2, 동성로 2] 밤 간판 글자 발광: 같은 Lambert 재질의 emissive(글자 아틀라스 = emissiveMap, 흰 글자만 빛남, 새 재질,셔이더 문자열 없음)
    //   세기 = SIGN_GLOW × 밤 정도(상가 재질 발광 0.3 ~ 1.15를 0 ~ 1로: environment shopGlow 낮 0.04, 노을 0.52, 밤 1.15)
    const tex = atlas();
    const txt = new THREE.InstancedMesh(buildTextGeometry(), new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(...SIGN_LED), emissiveIntensity: 0, alphaTest: 0.5 }), MAX[1]);
    txt.setColorAt(0, C.set(1, 1, 1)); txt.setMorphAt(0, mo); txt.morphTexture.needsUpdate = true; txt.count = 0;
    txt.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.scene.add(txt); warm(txt);
    let all, night = -1, last = [];
    const isNight = () => +(o.streamer.mats?.shop?.emissiveIntensity > 0.8);
    const glow = () => Mmin(1, Mmax(0, ((o.streamer.mats?.shop?.emissiveIntensity || 0) - 0.3) / 0.85));
    // 게임 시계가 있으면 낮 유리(ph 2)는 연 시각, 셔터(ph 1)는 닫힌 시각에(public/props/shop-hours.js: 이 층 칸은 60 m 안 가게 칸 수로 도심,읍내 시각,
    //   띠 칸 부품 st는 shop-fronts와 같은 도심 시각), 없으면 예전처럼 낮,밤. 시계 15분 단위가 바뀌면 다시 그림
    // 도심 판정 흔적: 가게 칸 틀(t 0, 높이 2.5 m 알루미늄 틀,셔터,유리; 밤에 여는 칸 포함)과 띠 칸 부품(st)
    const DENSE_PICK = it => it.t === 0 && (it.st || Math.abs(it.s[1] - 2.5) < 1e-9);
    let hb = -1;
    const hbNow = () => { const h = clockHour(); return h === null ? -1 : Mfloor(h * 4); };
    const draw = placed => {
      const n = [0, 0];
      night = isNight(); last = placed; hb = hbNow();
      const h = clockHour(), CL = h === null ? null : closingTimes(placed, it => !it.st && (it.ph === 1 || it.ph === 2), DENSE_PICK);
      for (const it of placed) {
        if (it.ph) {
          if (h === null) { if (it.ph !== 2 - night) continue; }
          else { const op = isOpen(h, it.st ? closesAt(shopKey(it), true) : CL.get(it)); if (it.ph === 1 ? op : !op) continue; }
        }
        if (n[it.t] >= MAX[it.t]) continue;
        const m = all[it.t], i = n[it.t]++;
        Q.setFromAxisAngle(UP, it.yaw); if (it.p) Q.multiply(QP.setFromAxisAngle(RX, it.p));
        m.setMatrixAt(i, M4.compose(V.set(it.x, it.y, it.z), Q, S.set(...it.s)));
        m.setColorAt(i, C.setRGB(...it.col));
        if (it.t) { mo.morphTargetInfluences.fill(0)[it.g] = 1; m.setMorphAt(i, mo); }
      }
      all.forEach((m, t) => { m.count = n[t]; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; if (m.morphTexture) m.morphTexture.needsUpdate = true; if (n[t]) m.computeBoundingSphere(); if (t) m.visible = n[t] > 0 || !m.frustumCulled; });
    };
    const api = createStreetProps({
      ...o, geometry: buildGeometry(), maxCount: MAX[0], radius: [220, 140], move: 40, target: 'coll', withShop: true, col: true,
      compute: function* (ctx) { return isKr(o, ctx) ? yield* placeSteps({ ...ctx, mode: 'fullk', cover: o.coverAt }) : []; }, write: () => {}, onRebuild: draw,
      onDispose: () => { o.scene.remove(txt); txt.dispose(); txt.geometry.dispose(); txt.material.map.dispose(); txt.material.dispose(); },
    });
    const up = api.update;
    api.update = (dt, p) => { up(dt, p); txt.material.emissiveIntensity = SIGN_GLOW * glow(); if (night >= 0 && (isNight() !== night || hbNow() !== hb)) draw(last); };
    api.meshes = all = [api.mesh, txt];
    // 메시 이름(gpu-a 촬영,__game 장면 검색용): town-fronts = 간판,차양 상자, town-fronts-text = 간판 글자
    api.mesh.name = 'town-fronts'; txt.name = 'town-fronts-text';
    return api;
  };
  return { placeSteps, place: o => run(placeSteps(o)), placeDowntown: o => run(placeSteps({ ...o, mode: 'dt' })), placeDowntownX: o => run(placeSteps({ ...o, mode: 'dtx' })), buildGeometry, buildTextGeometry, create };
}
