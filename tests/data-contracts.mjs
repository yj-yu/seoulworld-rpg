import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { loadWorkerData } from '../src/worker-init-data.js';
import { createArchPool } from '../src/arch-instancing.js';
import { CHUNK_MAGIC, CHUNK_VERSION } from '../src/chunk-format.js';
import { setSeoulDistricts, setSeoulDistrictBoundaries } from '../src/districts.js';
import { setHanRiverData } from '../src/hanriver.js';
import { setNpcTemplates } from '../public/npc/core.js';
import { HAN_BRIDGE_PROFILES } from '../src/han-geo.js';
import { createRooftopProps } from '../src/props/rooftop-props.js';
import { ChunkCollider } from '../src/streamer.js';
import { WORKER_TABLES } from '../src/worker-tables.js';
import { Scene } from '../src/three-ns.js';
globalThis.postMessage = (...a) => globalThis.self?.postMessage(...a); // [6c7b890f] 워커가 전역 postMessage 직접 호출

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root));
const json = name => JSON.parse(read('public/data/' + name));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.length > 0;
const rows = (value, check) => Array.isArray(value) && value.length > 0 && value.every(check);
const tuple = (value, length) => Array.isArray(value) && value.length === length && value.every(Number.isFinite);
const record = (value, check) => object(value) && rows(Object.values(value), check);
const location = value => object(value) && Number.isFinite(value.lat) && Number.isFinite(value.lon);
const labeled = value => location(value) && text(value.name) && text(value.gu);
const hash = value => createHash('sha256').update(value).digest('hex');
const color = value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);

function files(dir, extensions) {
  return readdirSync(new URL(dir + '/', root), { withFileTypes: true }).flatMap(entry => {
    const path = dir + '/' + entry.name;
    return entry.isDirectory() ? files(path, extensions) : extensions.test(entry.name) ? [path] : [];
  });
}

// Fetch entry points, including imports of shared URL constants. The only archived reader
// is world.js: its monolithic source is generated into data/, outside public/.
// 빌드 단계 소비자: 이 데이터는 런타임이 받지 않고 빌드 스크립트가 읽어 chunks/bake.json 행으로 구움(따릉이 대여소,공원,한강공원)
const buildConsumers = {
  'ddareungi-parks.json': ['scripts/bake-bike-parks.mjs'],
  'hanriver-parks.json': ['scripts/bake-bike-parks.mjs'],
  'seoul-parks.json': ['scripts/bake-bike-parks.mjs', 'scripts/import-nemotron-personas.mjs'],
  // 번들 밖 런타임 모듈(E 키 도시 상호작용, JS 가드 밖 지연 로드)
  'city-interact.json': ['public/interact/city-interact.js'],
  // 디지털 트윈 패널(번들 밖, public/twin): 출처 목록은 손으로, 검증표는 scripts/build-twin-validation.mjs 가 굽는다
  'twin/sources.json': ['public/twin/twin.js'],
  'twin/validation.json': ['public/twin/twin.js', 'scripts/build-twin-validation.mjs'],
  'seoul-emergency.json': ['public/carjack/carjack.js'],
  'turn-bans.json': ['public/carjack/street-traffic.js'],
  'road-lanes.json': ['public/carjack/street-traffic.js', 'public/props-ext/lane-paint.js', 'scripts/match-osm-lanes.mjs'],
  'stop-signs.json': ['public/props-ext/stop-signs.js'],
  'height-bars.json': ['public/props-ext/height-bars.js'],
  'lift-gates.json': ['public/props-ext/lift-gates.js'],
  'parking-entrances.json': ['public/props-ext/parking-entrances.js'],
  'route-shields.json': ['public/props-ext/route-shields.js'],
  'exit-signs.json': ['public/props-ext/exit-signs.js'],
  'speed-limits.json': ['public/carjack/street-traffic.js'],
  'bus-lane-roads.json': ['public/traffic-ext/autopilot.js'],
  // 첫 시작 랜덤 시민 빙의 스폰 표 (index.html 부팅 스크립트가 받음, scripts/build-spawn-pool.mjs)
  'npc/spawn-pool.json': ['index.html'],
  // 시작 화면 '누구에게 깃들까' 카드 (public/npc/who-pick.js, scripts/build-who-pick.mjs)
  'npc/who-pick.json': ['public/npc/who-pick.js'],
  'junction-gantries.json': ['public/structs/tunnels.js'],
  'npc/places.json': ['public/npc/npc-places.js'],
  'npc/life.json': ['public/npc/npc-life.js'],
  'npc/stories.json': ['public/npc/npc-ui.js'],
  // 시정 대시보드(번들 밖, research/seoulsim/governance.mjs 가 굽는다)
  'gov/seoul-gov.json': ['public/gov/gov.js'],
  'gov/korea-gov.json': ['public/gov/gov.js', 'public/npc/npc-sim.js'],
  // 사회문제 실험실(번들 밖, research/seoulsim/social.mjs 가 굽는다)
  'social/seoul-social.json': ['public/social/social.js'],
  'social/korea-social.json': ['public/social/social.js'],
  'social/seoul-social-cells.json': ['public/social/social-boot.js'],
  'npc/social.json': ['public/npc/npc-sim.js'],
  'npc/psyche.json': ['public/npc/psyche.js', 'public/whatif/whatif.js'],
  // 깃든 하루 장면과 선택 (번들 밖 public/god/vignette.js, docs/STORY.md)
  'god/vignettes.json': ['public/god/vignette.js'],
  // 깃든 사람의 오늘 소원 (번들 밖 public/god/wish.js)
  'god/wishes.json': ['public/god/wish.js'],
  // 폰 피드: 시뮬레이션 세계의 창 (번들 밖 public/phone/feed.js)
  'phone-feed.json': ['public/phone/feed.js'],
  'npc/korea-capacity.json': ['public/npc/npc-sim.js'],
  // 서울 밖 대도시 맥박: news.js가 korea.json pulses 목록으로 'data/news/pulse-' + id 를 읽는다
  'news/pulse-busan.json': ['scripts/bake-korea-pulses.mjs'],
  'news/pulse-daegu.json': ['scripts/bake-korea-pulses.mjs'],
  'news/pulse-incheon.json': ['scripts/bake-korea-pulses.mjs'],
  'news/pulse-gwangju.json': ['scripts/bake-korea-pulses.mjs'],
  'news/pulse-daejeon.json': ['scripts/bake-korea-pulses.mjs'],
  'news/pulse-ulsan.json': ['scripts/bake-korea-pulses.mjs'],
  'news/pulse-suwon.json': ['scripts/bake-korea-pulses.mjs'],
  'news/pulse-changwon.json': ['scripts/bake-korea-pulses.mjs'],
  'economy/base.json': ['public/economy/economy.js', 'public/npc/npc-sim.js'],
  'economy/national.json': ['public/economy/economy.js', 'public/npc/npc-sim.js'],
  // 서울시 교차로 원자료 -> intersections.json(신호등 교차로명판)
  'seoul-intersections-raw.json': ['scripts/build-intersections.mjs'],
};
for (const [file, paths] of Object.entries(buildConsumers)) for (const path of paths) assert.ok(read(path).toString().includes(`${file}'`), `${path} must read data/${file}`);
const consumers = {
  'arch-shaders.json': ['src/arch-instancing.js'],
  'avatar-meta.json': ['public/avatar/avatar.js'],
  'building-archetypes.json': ['src/arch-instancing.js'],
  'building-colors.json': ['src/worker-init-data.js'],
  'cheonggyecheon.json': ['src/seoul-boot.js'],
  'citizens/curves.json': ['public/npc/npc.js'],
  'tunnel-roads.json': ['src/lazy-entry.js'],
  'community.json': ['src/worker-init-data.js'],
  'fleet-meta.json': ['src/fleet/models.js'],
  'apt-dong-numbers.json': ['public/props-ext/sign-extras.js'],
  'guide-sign-dests.json': ['src/props/guide-signs.js'],
  'han-river.json': ['public/props-ext/sign-extras.js', 'src/seoul-boot.js'],
  'hangang-water.json': ['public/hanriver/han-water.js'],
  'hangang-pools.json': ['public/hanriver/han-water.js'],
  'korea-atlas.json': ['src/korea-stream.js'],
  'landmark-tree-clear.json': ['src/worker-init-data.js'],
  'landmarks-meta.json': ['src/landmarks/index.js'],
  'npc/seoul-citizens.json': ['public/npc/npc.js'],
  'npc/routines.json': ['public/npc/npc.js'],
  'npc/templates.json': ['public/npc/npc.js'],
  'phone.json': ['public/phone/phone.js'],
  'demography.json': ['public/population/population.js'],
  'life.json': ['public/life/life.js'],
  'life-ui.json': ['public/life/life-ui.js'],
  'korea-demography.json': ['public/population/population.js'],
  'news/events.json': ['public/news/news.js'],
  'news/pulse.json': ['public/news/news.js'],
  'news/korea.json': ['public/news/news.js'],
  'quests-catalog.json': ['public/quests/quests.js'],
  'racing-circuits.json': ['public/racing/racing.js'],
  'racing-meta.json': ['public/racing/racing.js'],
  'road-names/index.json': ['src/traffic/index.js'],
  'intersections.json': ['src/traffic/index.js'],
  'sign-brands.json': ['src/streamer.js'],
  'roof-records.json': ['src/walking.js'],
  'rooftop-props-meta.json': ['src/props/rooftop-props.js'],
  'seoul-community-props.json': ['src/props/rooftop-props.js'],
  'seoul-district-boundaries.json': ['src/seoul-boot.js'],
  'seoul-dongs.json': ['src/seoul-boot.js'],
  'seoul-markets.json': ['public/news/news.js', 'src/props/rooftop-props.js'],
  'school-zones.json': ['src/streamer.js', 'src/traffic/index.js'],
  'seoul-park-boundaries.json': ['src/props/park-props.js'],
  'seoul-streams.json': ['src/props/rooftop-props.js'],
  'streamer-shaders.json': ['src/seoul-boot.js'],
  'subway-meta.json': ['src/subway.js'],
  'subway-stations.json': ['src/main.js'], // rooftop-props 역 소품은 빌드 단계(scripts/bake-street-props.mjs)로
  'tower-names.json': ['public/props-ext/sign-extras.js'],
  'power-lines.json': ['public/props-ext/power-lines.js'],
  'port-freight.json': ['public/traffic-ext/freight.js'],
  'korea-highway.json': ['src/traffic/index.js'],
  'lot-gates.json': ['src/traffic/index.js'],
  'bus-boards.json': ['public/props-ext/bus-boards.js'],
  // 서울 실제 버스 노선,배차,정류소 승하차와 지하철 시간표,역 승하차 (scripts/build-seoul-transit-real.mjs, 길거리 버스 번호는 public/carjack/street-traffic.js 도 읽음)
  'seoul-bus-real.json': ['public/phone/phone.js'],
  'seoul-subway-real.json': ['public/phone/phone.js'],
  'railways.json': ['public/props-ext/railways.js'],
  'korea-bus-stops.json': ['public/props-ext/korea-stops.js'],
  'traffic-meta.json': ['src/traffic/index.js'],
  'parked-tiles.json': ['src/traffic/index.js'],
  'worker-tables.json': ['src/worker-init-data.js'],
  'world-static.json': ['src/seoul-boot.js'],
  'world.json': ['src/world.js'],
  'deck-ends.json': ['public/structs/road-structs.js'],
  'pier-veto.json': ['public/structs/road-structs.js'],
};
const sources = [...files('src', /\.(?:js|mjs)$/), 'public/phone/phone.js', 'public/npc/npc.js', 'public/avatar/avatar.js', 'public/news/news.js', 'public/population/population.js', 'public/life/life.js', 'public/life/life-ui.js', 'public/props-ext/sign-extras.js', 'public/props-ext/power-lines.js', 'public/traffic-ext/freight.js', 'public/props-ext/bus-boards.js', 'public/props-ext/railways.js', 'public/props-ext/korea-stops.js', 'public/quests/quests.js', 'public/racing/racing.js', 'public/hanriver/han-water.js', 'public/structs/road-structs.js'].map(path => [
  path, read(path).toString().replace(/^\s*\/\/.*$/gm, ''),
]);
const urls = new Map();
for (const [, source] of sources) {
  for (const [, name, file] of source.matchAll(/\bconst\s+(\w+)\s*=\s*['"]data\/([^'"]+\.json)['"]/g)) urls.set(name, file);
}
const observed = new Map();
for (const [path, source] of sources) {
  const calls = /\b(?:fetch|getJ|assetUrl|fetchWorkerJson)\s*\(\s*(?:(?:new\s+URL|assetUrl)\(\s*)?(?:['"`](?:\.\.\/)?data\/([^'"`]+\.json)['"`]|(\w+)\b)/g;
  for (const [, direct, symbol] of source.matchAll(calls)) {
    const file = direct || urls.get(symbol);
    if (!file) continue;
    if (!observed.has(file)) observed.set(file, new Set());
    observed.get(file).add(path);
  }
}
assert.deepEqual(Object.fromEntries([...observed].map(([key, paths]) => [key, [...paths].sort()])), consumers);
const publicJson = files('public/data', /\.json$/).map(path => path.slice('public/data/'.length));
assert.deepEqual(publicJson.sort(), [...Object.keys(consumers).filter(name => name !== 'world.json'), ...Object.keys(buildConsumers), 'arch-map/index.json', 'npc/manifest.json'].sort());

const world = json('world-static.json');
assert.ok(object(world));
assert.ok(rows(world.districts, d => location(d) && text(d.name) && text(d.code) && text(d.en) && tuple(d.bbox, 4)));
const districtNames = world.districts.map(d => d.name).sort();
assert.ok(rows(world.heroLandmarks, h => labeled(h) && text(h.id) && Number.isFinite(h.h) &&
  (h.exclusionRadius === undefined || Number.isFinite(h.exclusionRadius))));
assert.ok(rows(world.photoSpots, p => labeled(p) && text(p.id) && text(p.tip)));
assert.ok(rows(world.todPresets, p => text(p.id) && text(p.label) && ['phi', 'theta', 'exposure', 'nightFactor'].every(key => Number.isFinite(p[key]))));
assert.ok(rows(world.hanBridgeNames, text));
assert.ok(record(world.landmarkDemY, Number.isFinite));

const dongs = json('seoul-dongs.json');
assert.ok(rows(dongs, d => labeled(d) && districtNames.includes(d.gu)));
const boundaries = json('seoul-district-boundaries.json');
assert.ok(record(boundaries, polygons => rows(polygons, polygon => rows(polygon, text))));
assert.deepEqual(Object.keys(boundaries).sort(), districtNames);
setSeoulDistricts(world.districts);
setSeoulDistrictBoundaries(boundaries);
const roofs = json('roof-records.json');
assert.ok(record(roofs, roof => tuple(roof, 3) && roof[0] > 0));
assert.deepEqual(Object.keys(roofs).sort(), districtNames);

const han = json('han-river.json');
assert.ok(rows(han.spine, point => tuple(point, 3)));
assert.ok(rows(han.bridges, bridge => bridge.length === 7 && text(bridge[0]) && tuple(bridge.slice(1, 6), 5) && text(bridge[6])));
assert.deepEqual(han.bridges.map(bridge => bridge[0]), world.hanBridgeNames);
assert.ok(rows(han.packed, p => [15, 22].includes(p.length) && tuple(p, p.length)));
assert.equal(han.packed.length, han.bridges.length);
setHanRiverData(han);
assert.equal(HAN_BRIDGE_PROFILES.length, han.bridges.length);
const treeClear = json('landmark-tree-clear.json');
assert.ok(rows(treeClear.circles, c => Array.isArray(c) && tuple(c.slice(0, 3), 3) && c[2] > 0));
const buildingColors = json('building-colors.json');
assert.equal(buildingColors.version, 1);
assert.ok(record(buildingColors.styles, text) && record(buildingColors.details, text));
assert.ok(rows(buildingColors.buildings, b => location(b) && text(b.n) && Number.isFinite(b.r) && color(b.wall) &&
  (b.roof === undefined || color(b.roof)) && (b.accent === undefined || color(b.accent)) &&
  Object.hasOwn(buildingColors.styles, b.style) &&
  (b.detail === undefined || (Array.isArray(b.detail) && b.detail.every(key => Object.hasOwn(buildingColors.details, key))))));
const community = json('community.json');
assert.equal(community.version, 1);
assert.ok(rows(community.places, p => location(p) && text(p.id) && text(p.n) && text(p.reg) && text(p.by)));
assert.ok(rows(community.buildings, b => location(b) && text(b.id) && text(b.n) && Number.isFinite(b.r) && color(b.wall) && Object.hasOwn(buildingColors.styles, b.style)));
assert.ok(rows(community.signs, s => Array.isArray(s) && s.length === 5 && text(s[0]) && Number.isFinite(s[1]) && Number.isFinite(s[2]) && Number.isInteger(s[3]) && text(s[4])));
assert.ok(rows(json('ddareungi-parks.json'), p => tuple(p, 2)));
const parkBoundaries = json('seoul-park-boundaries.json');
assert.match(parkBoundaries.license, /ODbL/);
assert.ok(rows(parkBoundaries.parks, park => rows(park.rings, ring => ring.length >= 3 && rows(ring, point => tuple(point, 2)))));
assert.ok(rows(json('seoul-parks.json'), p => tuple(p.c, 2) && [p.p, p.b].every(points => Array.isArray(points) && points.every(point => tuple(point, 3)))));
assert.ok(rows(json('hanriver-parks.json'), p => text(p.id) && text(p.name) && tuple(p.c, 2) && [p.r, p.g, p.k].every(points => Array.isArray(points) && points.every(point => tuple(point, 3)))));
const seoulStreams = json('seoul-streams.json');
assert.ok(rows(seoulStreams, s => text(s.id) && text(s.name) && tuple(s.c, 2) && [s.s, s.l].every(points => Array.isArray(points) && points.length > 0 && points.every(point => tuple(point, 3)))));
const seoulMarkets = json('seoul-markets.json');
assert.ok(rows(seoulMarkets, m => text(m.id) && text(m.name) && tuple(m.c, 2) && [m.a, m.m, m.s].every(points => Array.isArray(points) && points.length > 0 && points.every(point => tuple(point, 3)))));
const seoulCommunity = json('seoul-community-props.json');
const communityKeys = ['f', 'w', 'p', 'd', 'b', 't', 'g', 's', 'a', 'r', 'h', 'u', 'l', 'o', 'e', 'n', 'k', 'C', 'v', 'q', 'x', 'i', 'm', 'j', 'y', 'z', 'B', 'D', 'F', 'S', 'K', 'H', 'R', 'P', 'G', 'W', 'U', 'L', 'T', 'M', 'O', 'E', 'A', 'Z', 'V', 'X', 'I', 'Q', 'N', 'Y', 'J', 'S5', 'E6', 'F6', 'S6', 'W6', 'D6', 'B6', 'T6', 'P6', 'L7', 'H7', 'C7', 'G7', 'M7', 'N7', 'P7', 'D7', 'W8', 'T8', 'C8', 'G8', 'S8', 'M8', 'L8', 'R8', 'M9', 'H9', 'T9', 'G9', 'B9', 'C0', 'Q0', 'B0', 'V0', 'D0', 'T0', 'P1', 'N1', 'H1', 'R1', 'B2', 'S2', 'M2', 'C2', 'K3', 'B3', 'W3', 'R3', 'S3', 'W4', 'G4', 'T4', 'C4', 'B4', 'P4'];
assert.ok(rows(seoulCommunity, s => text(s.id) && text(s.name) && tuple(s.c, 2) &&
  communityKeys.every(k => Array.isArray(s[k]) && s[k].every(point => tuple(point, 3) || tuple(point, 4))) &&
  communityKeys.some(k => s[k].length > 0)));

const subway = json('subway-stations.json');
assert.ok(object(subway) && record(subway.lines, line => text(line.id) && text(line.name) && /^#[\da-f]{6}$/i.test(line.color)));
assert.ok(record(subway.routes, route => rows(route, text)));
assert.ok(rows(subway.stations, s => labeled(s) && text(s.id) && Number.isFinite(s.depth) &&
  rows(s.lines, line => Object.hasOwn(subway.lines, line))));

const subwayMeta = json('subway-meta.json');
assert.equal(subwayMeta.version, 1);
assert.ok(['modalHtml', 'searchPh', 'allLines', 'cutBtn', 'rideBtn', 'bannerSub', 'bannerLive', 'toastOn', 'toastOff', 'toastRide', 'prompt'].every(k => text(subwayMeta[k])));
assert.ok(['canopy', 'totem', 'platform', 'train'].every(k => rows(subwayMeta.geo?.[k], b => Array.isArray(b) && (b.length === 7 || b.length === 10) && b.every(Number.isFinite))));

const questsCatalog = json('quests-catalog.json');
assert.equal(questsCatalog.version, 1);
assert.ok(record(questsCatalog.zoneGu, text) && rows(questsCatalog.dirs, text) && questsCatalog.dirs.length === 8);
assert.ok(text(questsCatalog.modalHtml) && text(questsCatalog.hudHtml) && record(questsCatalog.titles, text) && record(questsCatalog.btn, text) && record(questsCatalog.hud, text) && record(questsCatalog.toast, text));

const avatarMeta = json('avatar-meta.json');
assert.equal(avatarMeta.version, 1);
assert.ok(object(avatarMeta.ui) && text(avatarMeta.ui.panelHtml) && rows(avatarMeta.ui.faceRows, r => Array.isArray(r) && r.length === 2 && r.every(text)));
assert.ok(record(avatarMeta.brows, b => Array.isArray(b) && b.length === 7 && text(b[0]) && b.slice(1).every(Number.isFinite)));
assert.ok(record(avatarMeta.mouths, list => rows(list, p => Array.isArray(p) && p.length === 9 && text(p[0]) && p.slice(1).every(Number.isFinite))));
assert.ok(record(avatarMeta.eyes, list => rows(list, p => Array.isArray(p) && p.length === 9 && text(p[0]) && p.slice(1).every(Number.isFinite))));
assert.ok(rows(avatarMeta.freckles, f => tuple(f, 2)));

const racing = json('racing-circuits.json');
const gate = value => object(value) && ['x', 'z', 'yaw', 'w'].every(key => Number.isFinite(value[key]));
assert.equal(racing.version, 1);
assert.ok(rows(racing.circuits, c => ['id', 'nameKo', 'nameEn', 'descKo', 'descEn', 'vehicle', 'difficulty'].every(key => text(c[key])) &&
  ['recTod', 'lengthM', 'parSec'].every(key => Number.isFinite(c[key])) && gate(c.grid) &&
  rows(c.checkpoints, gate) && c.checkpoints.length >= 2));
assert.ok(record(racing.fx, f => rows(f.t, t => tuple(t, 7)) && rows(f.g, g => tuple(g, 7)) &&
  tuple(f.b, 4) && Number.isFinite(f.z) && rows(f.n, n => tuple(n, 3))));

const racingMeta = json('racing-meta.json');
assert.equal(racingMeta.version, 1);
assert.ok(['pbKey', 'modalHtml', 'hudHtml', 'elIds', 'itemTpl', 'finTpl', 'newPb', 'toastEnd', 'propFrag'].every(k => text(racingMeta[k])));
assert.ok(rows(racingMeta.tods, text) && rows(racingMeta.podCols, Number.isFinite) &&
  rows(racingMeta.fanfare, Number.isFinite) && rows(racingMeta.trimQ, q => rows(q, p => tuple(p, 3))) && rows(racingMeta.chevZ, Number.isFinite));

const fleetMeta = json('fleet-meta.json');
assert.equal(fleetMeta.version, 1);
assert.ok(object(fleetMeta.markings) && rows(fleetMeta.markings.shield, p => Array.isArray(p) && (p.length === 2 || p.length === 6) && p.every(Number.isFinite)) && rows(fleetMeta.markings.texts, t => Array.isArray(t) && t.length >= 5 && text(t[0]) && text(t[1]) && text(t[2])));
assert.ok(object(fleetMeta.cessna) && rows(fleetMeta.cessna.rings, r => tuple(r, 4)) && rows(fleetMeta.cessna.body, b => Array.isArray(b) && b.length >= 7));
assert.ok(object(fleetMeta.heli) && rows(fleetMeta.heli.body, b => Array.isArray(b) && b.length >= 7) && rows(fleetMeta.heli.main, b => Array.isArray(b) && b.length >= 7));
assert.ok(rows(fleetMeta.para, Number.isFinite));

const landmarksMeta = json('landmarks-meta.json');
assert.equal(landmarksMeta.version, 1);
assert.ok(rows(landmarksMeta.meta, m => object(m) && text(m.id)));
assert.ok(object(landmarksMeta.ashlar) && ['vCommon', 'vProj', 'fCommon', 'fColor', 'fRough', 'fNorm', 'glowFrag', 'gateTimberFrag'].every(k => text(landmarksMeta.ashlar[k])));
assert.ok(record(landmarksMeta.matCfg, c => Array.isArray(c) && c.length >= 4) && object(landmarksMeta.specs) &&
  record(landmarksMeta.farShapes, list => rows(list, s => Array.isArray(s) && text(s[0]))) &&
  record(landmarksMeta.fpRects, list => rows(list, r => Array.isArray(r) && r.length === 5 && tuple(r.slice(0, 4), 4) && (r[4] === null || Number.isFinite(r[4])))) &&
  record(landmarksMeta.radMap, r => tuple(r, 2)));

const rooftopMeta = json('rooftop-props-meta.json');
assert.equal(rooftopMeta.version, 1);
assert.ok(rows(rooftopMeta.files, text) && rows(rooftopMeta.fac, f => tuple(f, 5)) &&
  rows(rooftopMeta.swY, Number.isFinite) && rows(rooftopMeta.gr, g => tuple(g, 2)) &&
  rows(rooftopMeta.shade, s => tuple(s, 2)) && record(rooftopMeta.obstacles, list => rows(list, o => tuple(o, 5))) &&
  rows(rooftopMeta.kit, k => Array.isArray(k) && k.length === 14) && record(rooftopMeta.offs, a => rows(a, Number.isFinite)) &&
  rows(rooftopMeta.ck, text) && rows(rooftopMeta.cr, Number.isFinite) && text(rooftopMeta.frag));

const streamerShaders = json('streamer-shaders.json');
const shaderPair = p => Array.isArray(p) && p.length === 2 && text(p[0]) && text(p[1]);
assert.equal(streamerShaders.version, 1);
assert.ok(['px', 'wall', 'shop', 'road'].every(k => rows(streamerShaders[k], shaderPair)) &&
  rows(streamerShaders.plaza, text) && streamerShaders.plaza.length === 4);

const citizens = json('npc/seoul-citizens.json'), templates = json('npc/templates.json');
assert.equal(citizens.schemaVersion, 'seoulsim.npc.v1');
assert.ok(rows(citizens.citizens, c => text(c.uuid) && text(c.displayName) && districtNames.includes(c.districtShort)));
assert.equal(citizens.count, citizens.citizens.length);
assert.equal(templates.schemaVersion, 'seoulsim.templates.v1');
assert.ok(object(templates.reg) && object(templates.re) && object(templates.ui?.dc) &&
  rows(templates.ui.ir, entry => text(entry.id) && text(entry.label)) && rows(templates.ui.st, text) &&
  rows(templates.ui.gl, pair => Array.isArray(pair) && pair.length === 2 && pair.every(text)) &&
  rows(templates.soc?.tp, text));
setNpcTemplates(templates); // Includes the regex compilation used by browser and Node consumers.
const npcManifest = json('npc/manifest.json'); // generated provenance / offline inventory
const citizenFile = npcManifest.files.citizens;
assert.equal(citizenFile.path, 'public/data/npc/seoul-citizens.json');
const citizenRaw = read(citizenFile.path);
// [FIX-WIN] 예전 Windows 작업트리는 Git CRLF 변환 바이트를 가질 수 있다, 매니페스트 해시와 다르면 LF로 되돌려 비교
const citizenBytes = hash(citizenRaw) === citizenFile.sha256 ? citizenRaw : Buffer.from(citizenRaw.toString('utf8').replaceAll('\r\n', '\n'));
assert.equal(citizenFile.bytes, citizenBytes.length);
assert.equal(citizenFile.sha256, hash(citizenBytes));
assert.equal(citizenFile.citizenCount, citizens.count);

const catalog = json('building-archetypes.json');
assert.ok(rows(catalog.archetypes, a => Number.isInteger(a.id) && a.id > 0 && Number.isFinite(a.style.floorHeightM) &&
  rows(a.style.facadePaletteSrgb, color => /^#[\da-f]{6}$/i.test(color))));
const ids = new Set(catalog.archetypes.map(a => a.id));
assert.equal(ids.size, catalog.archetypes.length);
const residualCounts = new Map(catalog.archetypes.filter(a => a.activatedAdditional > 0).map(a => [a.id, 0]));

const koreaAtlas = json('korea-atlas.json');
assert.equal(koreaAtlas.version, 1);
assert.ok(object(koreaAtlas.bounds) && koreaAtlas.bounds.latMin < 33.5 && koreaAtlas.bounds.latMax > 38.5);
assert.ok(rows(koreaAtlas.regions, r => Array.isArray(r) && r.length === 5 && text(r[0]) && text(r[1]) && tuple(r.slice(2), 3)));
assert.ok(rows(koreaAtlas.places, p => Array.isArray(p) && p.length === 5 && text(p[0]) && text(p[1]) && text(p[2]) && tuple(p.slice(3), 2)));
assert.ok(rows(koreaAtlas.roads, r => Array.isArray(r) && r.length >= 6 && r.every(Number.isFinite)));

const archive = json('arch-map/index.json'); // offline consumer: scripts/style-hlod.mjs
const assignments = read('public/data/arch-map/assignments.bin');
assert.equal(archive.version, 1);
assert.equal(archive.chunkVersion, CHUNK_VERSION);
assert.equal(archive.total, assignments.length);
assert.equal(archive.sha256, hash(assignments));
const binaries = files('public/data/arch-inst', /\.bin$/);
const binaryNames = binaries.map(path => path.split('/').at(-1));
assert.deepEqual(binaryNames.sort(), Object.keys(archive.chunks).map(name => name.slice(2)).sort());
let sample, recordCount = 0, byteCount = 0, assignmentOffset = 0;
for (const [name, ref] of Object.entries(archive.chunks).sort(([, a], [, b]) => a.offset - b.offset || a.count - b.count)) {
  const [tx, tz] = name.slice(2, -4).split('_').map(Number);
  const chunk = read('public/chunks/' + name);
  const instance = read('public/data/arch-inst/' + name.slice(2));
  assert.equal(ref.offset, assignmentOffset, name);
  assignmentOffset += ref.count;
  assert.equal(chunk.readUInt32LE(0), CHUNK_MAGIC, name);
  assert.equal(chunk.readUInt16LE(4), CHUNK_VERSION, name);
  assert.equal(instance.toString('ascii', 0, 4), 'ARCH', name);
  assert.equal(instance.readUInt16LE(4), 2, name);
  assert.equal(instance.readUInt16LE(6), 48, name);
  assert.equal(instance.readInt16LE(8), tx, name);
  assert.equal(instance.readInt16LE(10), tz, name);
  const n = instance.readUInt16LE(12), count = instance.readUInt16LE(14);
  assert.equal(instance.length, 48 + 28 * n, name);
  assert.equal(count, chunk.readUInt16LE(10), name);
  assert.equal(count, ref.count, name);
  assert.equal(instance.toString('hex', 16, 48), ref.chunkSha256, name);
  assert.equal(ref.chunkSha256, hash(chunk), name);
  let previous = -1;
  for (let offset = 48; offset < instance.length; offset += 28) {
    const id = instance.readUInt16LE(offset + 24), building = instance.readUInt16LE(offset + 26);
    assert.ok(building > previous && building < count && ids.has(id), name);
    // appends residual IDs to arch-inst without rewriting the original clustering archive.
    if (residualCounts.has(id)) residualCounts.set(id, residualCounts.get(id) + 1);
    else assert.equal(assignments[ref.offset + building], id, name);
    previous = building;
  }
  recordCount += n;
  byteCount += instance.length;
  if (!sample && n >= 2) sample = { tx, tz, instance, chunk };
}
assert.equal(assignmentOffset, assignments.length);
for (const [id, count] of residualCounts) {
  assert.equal(count, catalog.archetypes.find(a => a.id === id).activatedAdditional, 'residual archetype ' + id);
}
assert.deepEqual(catalog.instanceData, {
  version: 2, path: 'data/arch-inst/{tx}_{tz}.bin', files: binaries.length,
  records: recordCount, headerBytes: 48, recordBytes: 28, bytes: byteCount,
});

// Feed real deployed data through the runtime paths which can otherwise silently fall back.
const originalFetch = globalThis.fetch;
let props;
try {
  async function loadWorkerFixtures(fixtures) {
    const fetchBefore = globalThis.fetch;
    globalThis.fetch = async path => {
      assert.ok(Object.hasOwn(fixtures, path), path);
      return Response.json(fixtures[path]);
    };
    try {
      return await loadWorkerData(path => path);
    } finally {
      globalThis.fetch = fetchBefore;
    }
  }
  const workerTables = json('worker-tables.json');
  const eqDeep = (a, b) => (typeof a === 'number' && typeof b === 'number') ? Math.abs(a - b) < 1e-12
    : Array.isArray(a) ? (Array.isArray(b) && a.length === b.length && a.every((v, i) => eqDeep(v, b[i])))
    : (a && b && typeof a === 'object' && typeof b === 'object') ? (Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Object.hasOwn(b, k) && eqDeep(a[k], b[k])))
    : a === b;
  assert.ok(eqDeep(workerTables, WORKER_TABLES), 'worker-tables.json matches WORKER_TABLES within 1e-12, 다르면 node scripts/gen-worker-tables.mjs 로 다시 생성(--check로 확인)');
  const trafficMeta = json('traffic-meta.json');
  assert.ok(object(trafficMeta) && rows(trafficMeta.shelterPal, c => tuple(c, 3)) && rows(trafficMeta.shelterSpecs, s => tuple(s, 8)));
  assert.ok(rows(trafficMeta.shelterVert, text) && rows(trafficMeta.shelterFrag, text) && text(trafficMeta.busPoolFrag));
  assert.ok(rows(trafficMeta.polePal, c => tuple(c, 3)) && text(trafficMeta.poleEmissive) && text(trafficMeta.poolVert) && text(trafficMeta.lightPoolFrag));
  assert.ok(rows(trafficMeta.carPalette, Number.isFinite) && rows(trafficMeta.trafficPoleSpecs, s => tuple(s, 7)) && rows(trafficMeta.agentSpec, a => Array.isArray(a) && a.length === 8 && Number.isFinite(a[3]) && Number.isFinite(a[7])));
  assert.ok(rows(trafficMeta.lensVert, text) && rows(trafficMeta.lensFrag, text) && record(trafficMeta.toast, text));

  const packed = await loadWorkerFixtures({
    'data/building-colors.json': buildingColors,
    'data/landmark-tree-clear.json': treeClear,
    'data/worker-tables.json': workerTables,
    'data/community.json': community,
  });
  assert.ok(packed.bldgColors.length >= buildingColors.buildings.length);
  assert.ok(typeof packed.commSigns?.get === 'function' && packed.commSigns.size >= 5);
  assert.equal(packed.treeClear.length, treeClear.circles.length);
  assert.ok(eqDeep(packed.tables, WORKER_TABLES), 'packed.tables matches WORKER_TABLES within 1e-12');
  assert.ok(packed.bldgColors.every(row => tuple(row, 14)));
  assert.ok(packed.treeClear.every(row => tuple(row, 3)));
  const fallback = await loadWorkerFixtures({
    'data/building-colors.json': { buildings: {} },
    'data/landmark-tree-clear.json': { circles: {} },
    'data/worker-tables.json': {},
    'data/community.json': {},
  });
  assert.equal(fallback.bldgColors.length, 0);
  assert.equal(fallback.treeClear.length, 0);
  assert.equal(fallback.tables, null);
  let ready;
  globalThis.self = { postMessage: message => { ready = message; } };
  globalThis.postMessage = (...a) => globalThis.self.postMessage(...a); // 6c7b890f: 워커가 전역 postMessage를 씀, 목은 self로 보냄
  await import('../src/chunk-worker.js');
  self.onmessage({ data: { type: 'init', grid: {}, ...packed } });
  assert.deepEqual(ready, { type: 'ready' });

  const archShaders = json('arch-shaders.json');
  assert.ok(object(archShaders) && ['common', 'norm', 'begin', 'fog'].every(k => text(archShaders[k])));
  const { tx, tz, instance, chunk } = sample;
  let response = instance;
  globalThis.fetch = async url => {
    if (url === 'data/building-archetypes.json') return Response.json(catalog);
    if (url === 'data/arch-shaders.json') return Response.json(archShaders);
    if (url.startsWith('models/arch/')) {
      try { return new Response(read('public/' + url)); }
      catch (error) { if (error.code === 'ENOENT') return new Response(null, { status: 404 }); throw error; }
    }
    assert.equal(url, 'data/arch-inst/' + tx + '_' + tz + '.bin');
    return new Response(response);
  };
  const pool = createArchPool({ mats: {}, assetUrl: path => path });
  const raw = Uint8Array.from(chunk).buffer;
  const valid = await pool.prep({ tx, tz }, raw);
  assert.equal(valid.inst.length, instance.readUInt16LE(12) * 14); // + 원본 지붕색, 기단 낙차
  assert.notDeepEqual([...valid.inst.subarray(9, 12)], [Math.fround(.7), Math.fround(.7), Math.fround(.68)]);
  for (const [offset, value] of [[4, 1], [6, 46], [14, instance.readUInt16LE(14) + 1], [74, 65535], [102, instance.readUInt16LE(74)]]) {
    response = Buffer.from(instance);
    response.writeUInt16LE(value, offset);
    assert.equal(await pool.prep({ tx, tz }, raw), null, 'invalid ARCH field at byte ' + offset);
  }

  const station = subway.stations.find(s => s.name === '가산디지털단지');
  assert.ok(station);
  const scene = new Scene();
  globalThis.fetch = async url => {
    if (url === 'data/rooftop-props-meta.json') return Response.json(rooftopMeta);
    if (url === 'data/subway-stations.json') return Response.json(subway);
    if (url === 'data/seoul-streams.json') return Response.json(seoulStreams);
    if (url === 'data/seoul-markets.json') return Response.json(seoulMarkets);
    if (url === 'data/seoul-community-props.json') return Response.json(seoulCommunity);
    // 대여소는 빌드 단계 배치, 런타임은 chunks/bake.json 행([slot 13, x, y, z, yaw])을 넣기만 함
    // 행은 1km 타일로: 행 있는 타일 키 목록(chunks/bake-tiles.json) → bake_0_0.json
    if (url.endsWith('chunks/bake-tiles.json')) return Response.json(['0_0']);
    if (url.endsWith('chunks/bake_0_0.json')) return Response.json([[13, 3, 0, 4, 0]]);
    if (url.endsWith('/ddareungi-station.glb')) return new Response(read('public/models/ddareungi-station.glb'));
    return new Response(null, { status: 404 });
  };
  props = createRooftopProps({
    scene, manifest: { origin: { lat: station.lat, lon: station.lon, kx: 88000, kz: 111000 } },
    heightAt: () => 0, coll: new ChunkCollider(),
    streamer: { committedCount: 1, roadSegsAround: () => [{ ax: -100, az: 0, bx: 100, bz: 0, c: 1, w: 8 }] },
  });
  await props.readyPromise;
  props.update(1, { x: 0, z: 0 }, 'noon');
  await new Promise(r => setTimeout(r, 20)); props.update(1, { x: 0, z: 0 }, 'noon'); // bake 타일 도착 뒤 다시 rebuild
  assert.ok(scene.getObjectByName('ddareungi-station')?.count > 0, 'bake.json bike rows must seed bike placement');
  const bikeAt = scene.getObjectByName('ddareungi-station').instanceMatrix.array;
  assert.deepEqual([bikeAt[12], bikeAt[14]], [3, 4], 'bike station sits at its bake row');
} finally {
  props?.dispose();
  delete globalThis.self;
  globalThis.fetch = originalFetch;
}
console.log('[PASS] ' + publicJson.length + ' JSON contracts and ' + binaries.length + ' ARCH instance headers');
