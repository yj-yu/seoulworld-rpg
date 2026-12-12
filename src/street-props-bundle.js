// 거리 소품 지연 청크 진입점, 공용부(street-props.js)와 소품 모듈을 지연 청크 하나로 묶음
//   (청크를 따로 두면 청크마다 래퍼,import 비용이 붙음: 셋 따로 gzip 6.05KB → 하나 5.2KB)
// 새 소품은 아래 목록에 [__game 이름, 생성 함수] 한 줄 추가. main.js는 createAllStreetProps 하나만 부르고 반환 배열을 순서대로 update
//   순서 = update 순서 = 공용 프레임 예산 우선순위(전봇대 → 간판 → 실외기 → 옥상 → 첨탑 → 화분 → 입간판 → 동 번호, 이전 main.js와 같음)
import { createStreetPoles } from './street-poles.js'; //
import { createProjectingSigns } from './projecting-signs.js'; //
import { createWallUnits } from './wall-units.js'; //
import { createRooftopProps } from './rooftop-props.js'; // 옥상 화분,대야,평상
import { BoxGeometry, CylinderGeometry, PlaneGeometry, CircleGeometry, SphereGeometry, InstancedMesh, MeshLambertMaterial, Matrix4, Quaternion, Vector3, Color, DoubleSide, FrontSide, DynamicDrawUsage, CanvasTexture, BufferAttribute } from './three-ns.js';
import { createStreetProps, pip, hash, run, ring, edge, mergeParts, warm, isBldg, groundIndex } from './street-props.js';
import { facesFromShop } from './projecting-signs.js';
import { placeBoardsSteps } from './sidewalk-boards.js';
import { rnd, insideWithMargin, lin } from './rooftop-props.js';
// 번들 밖 소품 층(public/props/*.js, totalJS 밖): make(L).create(o). 처음 만들 때 URL로 한 번 받고, 받기 전,실패(노드 검사: document.baseURI 없음) 땐 빈 층.
//   L = 공용부(노드 검사 묶음 src/roof-life.js와 같은 목록). busy는 받는 동안 참(촬영 대기)
const L = { THREE: { BoxGeometry, CylinderGeometry, PlaneGeometry, CircleGeometry, SphereGeometry, InstancedMesh, MeshLambertMaterial, Matrix4, Quaternion, Vector3, Color, DoubleSide, FrontSide, DynamicDrawUsage, CanvasTexture, BufferAttribute }, createStreetProps, pip, hash, run, ring, edge, mergeParts, warm, isBldg, groundIndex, facesFromShop, placeBoardsSteps, rnd, insideWithMargin, lin };
const ext = (o, f) => {
  const u = globalThis.document?.baseURI;
  let b, dead, ld = !!u;
  ld && import(/* @vite-ignore */ new URL('props/' + f, u).href).then(m => { dead || (b = m.make(L).create(o)); }).finally(() => { ld = false; }).catch(() => {});
  return { get items() { return b?.items || []; }, get busy() { return ld || b?.busy; }, update(t, p) { b?.update(t, p); }, dispose() { dead = 1; b?.dispose(); } };
};
// 옥상 층 = 화분 층 + 옥상 살림 층(public/props/roof-life.js)
// 층 둘 묶기: update,busy,dispose는 둘 다, items,mesh는 앞 층(목록 길이,__game 이름 그대로), 뒤 층은 .life
const both = (a, b) => ({ mesh: a.mesh, life: b, get items() { return a.items; }, get busy() { return a.busy || b.busy; }, update(t, p) { a.update(t, p); b.update(t, p); }, dispose(e) { a.dispose(e); b.dispose(); } });
// 옥상 층 = rooftop-props + (옥상 살림 + 지방 강판 박공지붕 public/props/metal-roofs.js): .life = 옥상 살림, .life.life = 강판 지붕,
//   .life.life.life = 지방 한옥 마을 곡선 기와 지붕(public/props/hanok-roofs.js), .life.life.life.life = 지방 워커 기와 우진각 먹색 용마루 덮개(public/props/giwa-ridges.js)
//   .life.life.life.life.life = 지방 도심 상가 옥상 광고판,세로 탑 간판 밤 네온(public/props/rooftop-signs.js; 용마루 덮개는 그대로 .life.life.life.life 항목)
const roofs = o => both(createRooftopProps(o), both(ext(o, 'roof-life.js'), both(ext(o, 'metal-roofs.js'), both(ext(o, 'hanok-roofs.js'), both(ext(o, 'giwa-ridges.js'), ext(o, 'rooftop-signs.js'))))));
// 실외기 층 = 실외기,2층 방범창 + 다세대 위층 창 살림(public/props/villa-windows.js: 창호 난간,방범창,화분대,얕은 발코니)
// 실외기 층 .life.life = 지방 도심 3 ~ 5층 상가 옥상 빨랫줄,창고,사각 물탱크,위성 안테나 묶음(public/props/roof-clutter.js, roof-life 결과를 피함; 다세대 창 살림은 그대로 .life 항목)
const walls = o => both(createWallUnits(o), both(ext(o, 'villa-windows.js'), ext(o, 'roof-clutter.js')));
// 입간판 층 = 입간판 + 상가 1층 앞(public/props/shop-fronts.js: 셔터,유리문,진열대,탁자,배달 오토바이)
// 입간판 층 = sidewalk-boards + (상가 1층 앞 public/props/shop-fronts.js + 지방 읍내 저층 가게 앞 public/props/town-fronts.js): .life = 상가 1층 앞, .life.life = 읍내 가게
//   .life.life.life = 지방 주택가 골목 편의점,24시간 가게 앞(public/props/corner-stores.js: 유리 전면, 간판 함, 밤에도 켜진 실내 빛,간판 면; 읍내 가게는 그대로 .life.life 항목)
//   .life × 4 = 지방 번화가 좁은 상가 골목,보행 거리 밤 가로등과 빛 웅덩이(public/props/downtown-lamps.js, 추정; 편의점은 그대로 .life.life.life 항목)
const fronts = o => both(createSidewalkBoards(o), both(ext(o, 'shop-fronts.js'), both(ext(o, 'town-fronts.js'), both(ext(o, 'corner-stores.js'), ext(o, 'downtown-lamps.js')))));
// 교회 첨탑 층 = civic-props + 지방 교회 밤 네온 십자가,이름 교회 옥상 십자가 탑(public/props/church-lights.js): .life,
//   지방 학교 운동장,학교 동 외벽,창 띠,시계(public/props/school-yards.js): .life.life,
//   지방 관공서,병원 앞 게양대,표지판,주차장 칸(public/props/civic-sites.js): .life.life.life
//   지방 전통시장 골목 반투명 아케이드(public/props/market-arcades.js): .life.life.life.life
//   지방 큰 전통시장 입구 간판 문(public/props/market-gates.js, 자료 market-gates-data.js): .life × 8(캠퍼스는 .life × 7 그대로)
//   지방 도심 보행 거리 무늬 바닥,화분대,의자,현수기 가로등,볼라드(public/props/ped-streets.js, 자료 ped-streets-data.js): .life × 9(시장 문은 그대로 .life × 8)
//   지방 옛 도심 작은 공원 정자,운동 기구,의자,나무(public/props/small-parks.js, 자료 small-parks-data.js, 나무는 streamer.addTrees): .life × 10(보행 거리는 그대로 .life × 9)
//   지방 전통 한옥 마을(경주 교촌,황남, 안동 하회) 자갈 골목,기와 갓 돌담,맞배 대문(public/props/hanok-lanes.js, 추정): .life × 11(작은 공원은 그대로 .life × 10)
//   지방 전통시장 골목 천 차양 줄,좌판과 자갈치,대인시장 입구 문(public/props/market-streets.js, 자료 market-streets-data.js, 추정): .life × 12(한옥 마을은 그대로 .life × 11)
//   지방 KTX역 앞마당 빈 땅의 자전거 거치대 줄, 의자, 길 가장자리 볼라드(public/props/ktx-forecourts.js, 문 자료 props-ext/ktx-stations.json, 추정): .life × 13
//   지방 산업 지역 탱크 덮개,톱날 지붕,굴뚝(public/props/industry.js): .life.life.life.life.life (시장 아케이드는 그대로 .life.life.life.life 항목)
//   지방 항만 안벽 크레인,컨테이너 단,야드 크레인(public/props/ports.js): .life.life.life.life.life.life (산업은 그대로 .life.life.life.life.life 항목)
//   지방 국립대 캠퍼스 정문,운동장,강의동 처마,현관(public/props/regional-campuses.js): .life × 7 (항만은 그대로 .life × 6 항목)
// 동 번호 층 = apt-numbers + 지방 판상 아파트 계단실 띠,옥상 물탱크실(public/props/apt-blocks.js): .life
import { createCivicProps } from './civic-props.js'; // 교회 첨탑,현관 캐노피,국기 게양대
import { createAlleyPots } from './alley-pots.js'; //
import { createSidewalkBoards } from './sidewalk-boards.js'; //
import { createAptNumbers } from './apt-numbers.js'; //

const ALL = [['streetPoles', o => both(createStreetPoles(o), both(ext(o, 'rural-stops.js'), both(ext(o, 'promenades.js'), both(ext(o, 'rest-areas.js'), both(ext(o, 'bridge-details.js'), both(ext(o, 'regional-trees.js'), ext(o, 'river-parks.js')))))))], ['projSigns', createProjectingSigns], ['wallUnits', walls], ['rooftopProps', roofs],
  ['civicProps', o => both(createCivicProps(o), both(ext(o, 'church-lights.js'), both(ext(o, 'school-yards.js'), both(ext(o, 'civic-sites.js'), both(ext(o, 'market-arcades.js'), both(ext(o, 'industry.js'), both(ext(o, 'ports.js'), both(ext(o, 'regional-campuses.js'), both(ext(o, 'market-gates.js'), both(ext(o, 'ped-streets.js'), both(ext(o, 'small-parks.js'), both(ext(o, 'hanok-lanes.js'), both(ext(o, 'market-streets.js'), ext(o, 'ktx-forecourts.js'))))))))))))))], ['alleyPots', createAlleyPots], ['boards', fronts], ['aptNumbers', o => both(createAptNumbers(o), both(ext(o, 'apt-blocks.js'), both(ext(o, 'apt-grounds.js'), both(ext(o, 'apt-night.js'), both(ext(o, 'apt-lots.js'), ext(o, 'block-yards.js'))))))]];
// streetPoles.life = 지방 마을 버스정류장 작은 쉘터,표지 기둥(public/props/rural-stops.js, scene.userData.xs의 v = 1 정류장). items는 가로등 기둥 층 그대로(가로등 getPoles)
// streetPoles.life.life = 지방 강변,해변 산책로 난간,의자,가로등(public/props/promenades.js, 자료 promenades.json + traffic-ext/bike-paths.json)
// streetPoles.life.life.life = 지방 고속도로 휴게소 주차장,차양,세운 차(public/props/rest-areas.js, 자료 rest-areas.json; 산책로는 그대로 .life.life 항목)
// streetPoles.life.life.life.life = 지방 강 다리 상판 강철 손스침,가로등(public/props/bridge-details.js, 자료 없음: roadSegs bridge && ys; 휴게소는 그대로 .life.life.life 항목)
// streetPoles.life.life.life.life.life = 지방 간선 가로수 수종 지역별 추정(public/props/regional-trees.js: streamer 가로수 배치 함수를 감싸 지방 나무 수종,높이만 바꿈, 메시 없음; 다리 세부는 그대로 .life.life.life.life 항목)
// streetPoles.life.life.life.life.life.life = 지방 강변 공원 길 바닥,의자,가로등,운동 기구 마당(public/props/river-parks.js, 자료 river-parks.json + traffic-ext/bike-paths.json; 가로수 층은 그대로 .life × 5)
// aptNumbers.life = 지방 판상 아파트 계단실,물탱크실(apt-blocks.js), .life.life = 단지 주차 칸,놀이터,경비실(public/props/apt-grounds.js)
//   .life.life.life = 단지 밤 불빛(계단실 창 줄, 문주 등, 경비실 유리, 주차 가로등과 빛 웅덩이: public/props/apt-night.js; 단지 마당은 그대로 .life.life 항목)
//   .life.life.life.life = 둔산,상무 단지 동 사이 빈 마당의 두 줄 주차장과 놀이터 더(public/props/apt-lots.js, 추정; 밤 불빛은 그대로 .life.life.life 항목)
//   .life × 5 = 지방 도심 큰 블록 안 맨 포장 마당의 칸 선,나무,의자,가로등과 외딴 관리실 차단기,울타리(public/props/block-yards.js, 추정; 둔산,상무 마당은 그대로 .life × 4 항목)
// o = { scene, manifest, heightAt, streamer, coll, isLowSpec } (모듈마다 필요한 것만 씀), game = window.__game(이름별 속성으로 붙임)
export const createAllStreetProps = (o, game) => ALL.map(([k, f]) => game[k] = f(o));
