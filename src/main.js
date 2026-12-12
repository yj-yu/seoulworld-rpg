// 서울 오픈월드 RPG, 500m 바이너리 청크, 2-Tier 타일형 DEM, Web Worker, 3-Tier LOD, S-Map 환경, 플릿
import * as THREE from './three-ns.js';
import { Sky } from 'three/addons/objects/Sky.js';
import {
  assetUrl, initTerrainOverview, heightAt, sampleTerrainPair, coverAt, buildTerrainOverview,
  createChunkStreamer, bounds, KOREA_WORLD_BOUNDS, fmt, mkEl, svJ, axes, pickY,
} from './streamer.js';
import { SEOUL_DONGS, SEOUL_HERO_LANDMARKS, detectSeoulDistrictStrict } from './districts.js';
import { createEnvironment } from './environment.js';
import { makeMap } from './map.js';
import { makeSuit, setThrust, capsuleGeo } from './suit.js';
import { buildHanRiverSystem, HAN_BRIDGES } from './hanriver.js';
import { createUnivOnline } from './univ-online.js';
import { createZeroHitch } from './zero-hitch.js';
import { getJ, loadSeoulBootData } from './seoul-boot.js';
import { createWalking } from './walking.js';
import { createAutoFly, FLY_MAX, capAt } from './autofly.js';
import { createFlightFx } from './flight-fx.js';
import { createSuitUp } from './suit-up.js';
import { Mn, Mx, Ma, Mr, Mh, Ms, Mc, Mat, PI } from './player-math.js';
import { claimed } from './key-claims.js';
import './ui/ui.css';

const D = document, $ = id => D.getElementById(id), V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const bar = $('bar').firstElementChild, setP = v => { bar.style.width = Mn(100, Mr(v * 100)) + '%'; };
const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// 대기 산란 근사: 해 쪽을 바라보는 먼 안개는 햇빛 색으로 밝아진다 (조명 재질만, 추가 uniform 없음)
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('fogColor, fogFactor', 'fgC, fogFactor').replace('#ifdef USE_FOG', `#ifdef USE_FOG
vec3 fgC = fogColor;
#if (defined(STANDARD) || defined(LAMBERT) || defined(PHONG) || defined(TOON)) && NUM_DIR_LIGHTS > 0
{ vec3 fgS = directionalLights[0].color; float fgA = max(dot(normalize(-vViewPosition), directionalLights[0].direction), 0.);
fgC = mix(fogColor, min(fogColor * (.5 + .8 * mix(vec3(1.), fgS / max(max(fgS.r, fgS.g), max(fgS.b, 1e-4)), .4)) * 1.22, vec3(1.)), pow(fgA, 6.) * .7); }
#endif`);
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Mn(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .56;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const CAMERA_NEAR = .3, scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, CAMERA_NEAR, 24e3);
const zeroHitch = createZeroHitch({ renderer, scene, camera });
// 폰에서 입력칸 확대(핀치, 자동 줌) 중에 resize 가 오면 innerWidth 가 확대된 화면 크기라 캔버스가 왼쪽 위 일부로 줄어든 채 남았다. 배율을 곱해 레이아웃 크기로 맞추고 1초마다 어긋남을 다시 본다.
const fitView = () => { const k = visualViewport?.scale || 1, w = Math.round(innerWidth * k), h = Math.round(innerHeight * k), c = renderer.domElement; if (c.clientWidth === w && c.clientHeight === h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
addEventListener('resize', fitView); visualViewport?.addEventListener('resize', fitView); setInterval(fitView, 1e3);

const sky = new Sky(); sky.scale.setScalar(5e4); scene.add(sky);
const su = sky.material.uniforms, sunDir = V3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(50), THREE.MathUtils.degToRad(195));
su.turbidity.value = 3.8; su.rayleigh.value = 1.35; su.mieCoefficient.value = .004; su.mieDirectionalG.value = .8; su.sunPosition.value.copy(sunDir);
scene.fog = new THREE.Fog(0xb7c7d6, 950, 11500);
const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5a5444, 1.3), sun = new THREE.DirectionalLight(0xfff3de, 3.2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
// 폰은 mobile.js가 곧 그림자를 끈다. 처음부터 꺼 두어 그림자 켠 셰이더 수십 개를 만들었다 버리는 시작 멈춤을 없앤다.
if (/[?&](touch|lowspec)=1/.test(location.search) || !/[?&]touch=0/.test(location.search) && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) renderer.shadowMap.enabled = sun.castShadow = false;
Object.assign(sun.shadow.camera, { left: -140, right: 140, top: 140, bottom: -140, near: 10, far: 900 });
sun.shadow.bias = -.00025; sun.shadow.normalBias = .14; scene.add(hemi, sun, sun.target);

const bootT0 = performance.now();
const step = async (m, v) => { $('lmsg').textContent = m; setP(v); await nextFrame(); };
const R = {}, boot = {};
let manifest, streamer, coll, map, zones, env, hanRiver, UI, spawn;

try {
  setP(.12); await nextFrame();
  [manifest] = await loadSeoulBootData(boot);
  UI = boot.ui;
  await step(UI.st[6], .35);
  const [overviewBuf, hlodBuf] = await Promise.all([
    getJ(assetUrl(manifest.terrain.overview), 'arrayBuffer'),
    manifest.hlod?.file ? fetch(assetUrl(manifest.hlod.file)).then(r => r.arrayBuffer()) : Promise.resolve(null),
  ]);
  initTerrainOverview(manifest.grid, overviewBuf);
  await step(UI.st[0], .5);
  const terrainOverview = buildTerrainOverview(scene);
  hanRiver = buildHanRiverSystem(scene, manifest.origin);
  await step(UI.st[1], .6);
  streamer = createChunkStreamer(scene, manifest, overviewBuf, hlodBuf, zeroHitch);
  coll = streamer.collider;
  for (const z of manifest.zones || []) {
    coll.addExtra((z.b || []).map(a => {
      const n = (a.length - 2) / 2, pts = new Float32Array(n * 2);
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, cx = 0, cz = 0;
      for (let i = 0; i < n; i++) {
        const x = a[2 + i * 2], z2 = a[3 + i * 2]; pts[i * 2] = x; pts[i * 2 + 1] = z2;
        x0 = Mn(x0, x); x1 = Mx(x1, x); z0 = Mn(z0, z2); z1 = Mx(z1, z2); cx += x; cz += z2;
      }
      return { pts, x0, z0, x1, z1, top: heightAt(cx / n, cz / n) + a[0] + 1, name: a[1] };
    }));
  }
  // 첫 시작 기본값: 랜덤 시민 빙의 (index.html이 public/data/npc/spawn-pool.json에서 고른 역 출구 앞 보도). 없으면 서울대입구역
  const bs = window.__bootSpawn = await window.__bootSpawnP?.catch(() => null), bO = manifest.origin, bY = bs && bs.hd * PI / 180;
  spawn = bs ? { x: (bs.lon - bO.lon) * bO.kx - Ms(bY) * 3.2 - 18, z: (bO.lat - bs.lat) * bO.kz - Mc(bY) * 3.2 - 6 } : manifest.places.find(p => p.name === UI.st[7]) || { x: 0, z: 0 };
  await step(UI.st[2], .72);
  await streamer.ensureInitial(spawn.x + 18, spawn.z + 6, f => setP(.72 + f * .16));
  await step(UI.st[3], .9);
  map = makeMap(manifest, streamer, UI.map);
  env = createEnvironment({
    renderer, scene, camera, sky, sun, sunDir, hemi, streamer, overviewMaterial: terrainOverview?.mat,
    landmarks: { setTod: p => R.landmarks?.setTod?.(p), setCutaway: on => R.landmarks?.setCutaway?.(on) }, onToast: toast, here: () => toLL(P.x, P.z),
  });
} catch (e) { $('lmsg').textContent = (boot.ui?.st[8] || '') + e.message; console.error(e); throw e; }

const O = manifest.origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz], toLL = (x, z) => [O.lat - z / O.kz, O.lon + x / O.kx];
const B = bounds(), WB = KOREA_WORLD_BOUNDS, inCore = (x, z) => x >= B.x0 + 1500 && x <= B.x1 - 1500 && z >= B.z0 + 1500 && z <= B.z1 - 1500;
const clampW = p => { p.x = Mn(WB.x1 - 50, Mx(WB.x0 + 50, p.x)); p.z = Mn(WB.z1 - 50, Mx(WB.z0 + 50, p.z)); };
const surfaceAt = (x, z, c = Infinity, s = 2.8) => {
  const g = heightAt(x, z);
  return Mx(g, R.landmarks?.platformAt(x, z, c, s) ?? g, pickY(pickY(coll?.surfaceAt?.(x, z, c, s) ?? g, streamer?.deckHeightAt?.(x, z, c, s), c), hanRiver?.deckHeightAt?.(x, z, c, s), c));
};
const tch = () => D.body.classList.contains('mb-touch'), T = UI.t, LSK = UI.lsK, HP = UI.hudP, upCam = () => camera.updateProjectionMatrix();

function makePerson() {
  const g = new THREE.Group(), ms = UI.pSpec.map(([color, roughness]) => new THREE.MeshStandardMaterial({ color, roughness })), ud = {};
  for (const [cap, a, b, c, d, mi, y, hf] of UI.pGeo.b) {
    const geo = cap ? capsuleGeo(a, b, c, d) : hf ? new THREE.SphereGeometry(a, b, c, 0, PI * 2, 0, PI / 2) : new THREE.SphereGeometry(a, b, c);
    const o = Object.assign(new THREE.Mesh(geo, ms[mi]), { castShadow: true }); o.position.y = y; g.add(o);
  }
  for (const [mi, l, r, x, y, k] of UI.pGeo.l) {
    const p = new THREE.Group(), o = Object.assign(new THREE.Mesh(capsuleGeo(r, l, 3, 8), ms[mi]), { castShadow: true });
    o.position.y = -l / 2 - r; p.add(o); p.position.set(x, y, 0); g.add(p); ud[k] = p;
  }
  g.userData = ud; return g;
}

const { labels, atlasTextures: labelAtlasTextures } = zeroHitch.createPlaceLabels(manifest.places, heightAt);
const skins = { suit: makeSuit(), casual: makePerson() }; skins.suit.name = skins.casual.name = 'player';
let person = skins.casual, avatar = null, photo = null; scene.add(person);
const getPerson = () => person;
function setSkinMode(mode, silent = false) {
  const wc = mode === 'casual' || mode === 'avatar', next = wc ? skins.casual : skins.suit;
  if (next !== person) { next.position.copy(person.position); next.quaternion.copy(person.quaternion); next.visible = person.visible; scene.remove(person); scene.add(person = next); }
  if (wc) avatar?.ensureReady();
  if (!silent) toast(T[+(person !== skins.suit)]);
  return person === skins.suit ? 'suit' : 'avatar';
}
// 스카이 슈트는 탈것처럼: 평소엔 사람(아바타), 비행(G, K)을 시작하면 변신하고 비행을 끝내면 사람으로 돌아온다.
function suitUp(on) {
  const next = on ? skins.suit : skins.casual;
  if (next !== person) { next.position.copy(person.position); next.quaternion.copy(person.quaternion); next.visible = person.visible; scene.remove(person); scene.add(person = next); }
  if (!on) try { if (!isCL || localStorage.getItem(LSK[7])) avatar?.ensureReady(); } catch {}
}
const swapSkin = () => triggerActionG();

const st = {
  mode: 'walk', pos: V3(spawn.x + 18, 0, spawn.z + 6), vy: 0, yaw: PI, onGround: true,
  camYaw: PI * .95, camPitch: .28, camDist: 7, lastMouse: 0,
  car: { id: 'sedan_c', pos: V3(spawn.x + 10, 0, spawn.z + 14), yaw: PI / 2, speed: 0, steer: 0, pitch: 0, roll: 0, vy: 0 },
  walkPhase: 0, flyVel: V3(),
};
const P = st.pos, C = st.car;
P.y = heightAt(P.x, P.z); C.pos.y = heightAt(C.pos.x, C.pos.z);

const keys = new Set(); let streetProps = [], univOnline, npcP = null;
const qP = new URLSearchParams(location.search), isLow = () => qP.get('lowspec') === '1' || !!R.mobile?.lowSpecActive;
const noop = () => {}, noF = () => false, noN = () => null, once = fn => { let p; return () => (p ||= fn()); };
const mkP = ([k, def, af, nf, ff, nn, ef, s0, ep], ens) => {
  const S = s => new Set(s ? s.split(',') : []), A = S(af), N = S(nf), F = S(ff), U = S(nn), E = S(ef), t = { ...def };
  if (s0) t.stats = () => ({ ...s0 }); if (ep) t[ep] = () => Promise.resolve([]);
  if (k === 'fleet') t.root = { position: V3(), rotation: { y: 0 } };
  if (k === 'zones') Object.defineProperty(t, 'ready', { get: () => ens().then(z => z.ready) });
  return new Proxy(t, {
    get: (o, p) => {
      const r = R[k];
      if (r) { const v = r[p]; return typeof v === 'function' ? v.bind(r) : v; }
      return p in o ? o[p] : A.has(p) ? (...a) => ens().then(m => m[p](...a)) : p === 'ensureReady' ? ens : N.has(p) ? noop : F.has(p) ? noF : U.has(p) ? noN : E.has(p) ? (...a) => (ens().then(m => m[p](...a)), p === 'cycleWeather' ? 'clear' : false) : undefined;
    },
  });
};

const clock = { elapsedTime: 0, _t: performance.now(), getDelta() { const n = performance.now(), d = (n - this._t) * 1e-3; this._t = n; this.elapsedTime += d; return d; } };
const autoFly = createAutoFly(coll, heightAt), flightFx = createFlightFx(THREE, scene);
let skimY = null, skimT = 0;
const tmp = V3(), velVec = V3(), _fD = V3(), _fR = V3(), _fW = V3(), _camFwd = V3(0, 0, -1), _shotP = V3(), shelV = V3();
const getLazy = once(() => import('./lazy-entry.js').then(m => m.createLazy([
  scene, camera, renderer, sun, manifest, st, keys, coll, map, env, streamer, zeroHitch, labels, clock, skins, R,
  boot.worldStatic, O, T, HAN_BRIDGES, detectSeoulDistrictStrict, heightAt, sampleTerrainPair, coverAt, surfaceAt,
  clampW, isLow, toast, getPerson, setSkinMode, setMode, toggleCar, triggerActionG, teleport, safeTeleport,
  mergeSubwayStations, getRoofProgress, updateCamera, updateHud, fleet, traffic, avatar, weather, subway,
  quests, zones, landmarks, () => univOnline, ensureFleet, a => { streetProps = a; }, () => streetProps,
  assetUrl, () => getJ('data/subway-stations.json'), toXZ, WB, velVec, _shotP, p => { photo = p; },
])));
const ensKeys = UI.ensK.split(','), ensFns = ensKeys.map(k => once(() => getLazy().then(L => L[k]())));
const [ensureFleet, ensureAvatar, ensureTraffic, ensureWeather, ensureSubway, ensureQuests, ensureMobile, ensureRooftops, ensureRacing, ensureZones, ensureSearch, ensureCommunity] = ensFns;
const ensureLandmarks = once(() => Promise.all([import('./landmarks/index.js'), streamer.ensurePbrTextures()]).then(([{ createLandmarkManager }]) => {
  R.landmarks = createLandmarkManager({ scene, origin: O, heightAt, hasTerrainAt: streamer.hasTerrainAt, coll, zeroHitch, pbrSource: streamer, onToast: toast, nearScale: () => isLow() ? .6 : 1 });
  env?.syncLandmarks?.(); return R.landmarks.ensureNear(P);
}).then(() => (R.landmarks.update(P, camera, clock.elapsedTime), R.landmarks)));
const ensureNpc = () => (R.npc ? Promise.resolve(R.npc) : (npcP ||= getLazy().then(L => L.npc())));
const openNpc = id => ensureNpc().then(n => n.openDrawer(id)), disposeNpc = () => { R.npc?.dispose(); R.npc = npcP = null; };
const openSearch = q => ensureSearch().then(s => s.openModal(q)), searchTeleport = q => ensureSearch().then(s => s.teleportByInput(q));
const openCommunity = tab => ensureCommunity().then(c => c.openModal(tab));
const anyOpen = () => !!(R.community?.open || R.search?.open || subway.modalOpen || map.bigOpen || quests?.open || R.npc?.open || R.racing?.modalOpen || fleet.garageOpen || avatar.wardrobeOpen);
const ensureUi = once(() => import(/* @vite-ignore */ new URL('ui/menu.js', D.baseURI).href).then(m => (R.ui = m.createUi({ st, keys, env, map, toast, safeTeleport, nearestRoad: (x, z, r) => streamer.nearestRoad(x, z, r), toLL, toXZ, anyOpen, openSearch, P, snap: () => (renderer.render(scene, camera), renderer.domElement), getPerson: () => person }))));
// E 키 도시 상호작용: 번들 밖 모듈(public/interact), 시작 버튼 뒤 한 번 받음
const ensureInteract = once(() => import(/* @vite-ignore */ new URL('interact/city-interact.js', D.baseURI).href).then(m => m.createCityInteract({
  st, keys, scene, streamer, env, getPerson, coll, heightAt, avatar: () => avatar, THREE, camera, velVec, toLL, toast, teleport, toXZ, quests: ensureQuests, subway: () => R.subway, traffic: () => R.traffic, npc: () => R.npc, weather: () => R.weather,
  guAt: (x, z) => detectSeoulDistrictStrict(...toLL(x, z))?.name, phone: () => window.__game.phone?.(),
})).then(i => (R.interact = i)));
// 차량 충돌, 탈취, 1인칭(C), 라디오(R): 번들 밖 모듈(public/carjack)
const ensureCj = once(() => import(/* @vite-ignore */ new URL('carjack/carjack.js', D.baseURI).href).then(m => (R.cj = m.createCarjack({ THREE, st, keys, camera, velVec, toast, getPerson, setMode, surfaceAt, coll }))));
// 서울 경제 시뮬레이션(산업, 임금, 가계, 실제 상점 매출, 물가): 번들 밖 모듈(public/economy)
const ensureEcon = once(() => import(/* @vite-ignore */ new URL('economy/economy.js', D.baseURI).href).then(m => m.createEconomy({ G: window.__game, toast, toLL, gu: (x, z) => detectSeoulDistrictStrict(...toLL(x, z)), region: (x, z) => streamer?.korea?.detectRegion?.(...toLL(x, z))?.sido })));

// 지방 도시 도착 배너,발견 목록,도장: 번들 밖 모듈(public/journey), 서울 밖에 처음 나갔을 때 한 번 받음
const ensureCity = once(() => import(/* @vite-ignore */ new URL('journey/city-discovery.js', D.baseURI).href).then(m => (R.city = m.createCityDiscovery({ toast, toXZ, teleport: safeTeleport, G: window.__game, reward: (xp, won) => ensureQuests().then(q => q.addXp?.(xp, won)) }))).catch(() => {}));

// 도시 뉴스,이벤트(축제, 명절, 정체, 사고, 특보): 번들 밖 모듈(public/news), G.news를 스스로 단다
const ensureNews = once(() => import(/* @vite-ignore */ new URL('news/news.js', D.baseURI).href).then(m => m.createNews({ G: window.__game, toast, toXZ, THREE })));
// 수영(한강, 호수, 바다): 번들 밖 모듈(public/swim), walking.js의 st.swim 고리를 단다
const ensureSwim = once(() => import(/* @vite-ignore */ new URL('swim/swim.js', D.baseURI).href).then(m => m.createSwim({ G: window.__game, toast, THREE })));

const pEns = [ensureLandmarks, ...[0, 1, 2, 3, 4, 5, 6, 9].map(i => ensFns[i])];
const [landmarks, fleet, _av, traffic, weather, subway, quests, mobile, _zn] = UI.prx.map((s, i) => mkP(s, pEns[i]));
avatar = _av; zones = _zn;
const walking = createWalking(
  [coll, st, fleet, env, keys, velVec],
  [heightAt, surfaceAt, clampW, getPerson, toLL, toast, () => { vistaT = 6; }],
  UI,
);
const { updateWalk, getRoofProgress } = walking;
const ensureAll = () => Promise.all([...[9, 0, 1, 2, 7, 3, 4, 5, 6].map(i => ensFns[i]()), ensureLandmarks()]);

const togglePhone = once(() => import(/* @vite-ignore */ new URL('phone/phone.js', D.baseURI).href).then(m => m.createPhone({ G: window.__game, assetUrl, THREE: { Group: THREE.Group, Mesh: THREE.Mesh, MeshStandardMaterial: THREE.MeshStandardMaterial, Vector3: THREE.Vector3, CylinderGeometry: THREE.CylinderGeometry, TorusGeometry: THREE.TorusGeometry, BoxGeometry: THREE.BoxGeometry }, toast, safeTeleport, toggleCar, ws: boot.worldStatic }))), phoneT = () => { $('ph') || D.body.classList.add('ph-wait'); return togglePhone().then(p => p.toggle(), () => {}).finally(() => D.body.classList.remove('ph-wait')); }; // 6차 비평: 누르자마자 폰 틀(모듈 오기 전)
setTimeout(() => import(/* @vite-ignore */ new URL('phone/phone.js', D.baseURI).href).catch(() => {}), 2e4); // 미리 받아 두기
// 폰 위치판을 누르면 4초 동안 펼쳐 가까운 역, 모드, 해발을 보인다 (한 줄 카드의 세부 정보)
$('hud').onclick = () => { const h = $('hud'); if (!tch()) return; h.classList.add('xp'); clearTimeout(h.xt); h.xt = setTimeout(() => h.classList.remove('xp'), $('hud-me') ? 9e3 : 4e3); };
map.onSearch = q => { if (map.bigOpen) map.toggleBig(st); openSearch(q); };
$('menu-btn').onclick = $('mb-menu').onclick = e => { ensureUi().then(u => u.open()); e.currentTarget.blur(); };
$('mb-search').onclick = () => openSearch(); $('mb-phone').onclick = () => $('phone-btn')?.click(); $('mini').onclick = () => D.body.classList.contains('mb-touch') && map.toggleBig(st);
[openSearch, () => fleet.toggleGarage(), () => ensureRacing().then(r => r.toggleModal()), () => quests.toggle(), openNpc, () => openCommunity(), phoneT].forEach((fn, i) => { const b = $(UI.mBtn[i]); if (b) b.onclick = () => { fn(); b.blur(); }; });

const isCL = qP.get('touch') === '1' || qP.get('lowspec') === '1' || (qP.get('touch') !== '0' && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
// 터치 모듈이 늦게 와도 첫 화면부터 폰 배치(PC 메뉴 막대, 키 안내 숨김)로 (mobile.js가 다시 맞춘다)
if (isCL) D.body.classList.add('mb-touch', innerWidth > innerHeight && innerHeight <= 560 ? 'mb-land' : 'mb-port');
if (qP.get('npc') === '1') void ensureNpc(); else if (!isCL && qP.get('npc') !== '0') setTimeout(() => void ensureNpc(), 1500);
// [NSIM] 전국 NPC 서버 피드(docs/research/NATION-SIM-GPU.md), 기본 꺼짐: ?nationsim=<wss 주소 또는 1> 또는 localStorage 'nationsim'일 때만 번들 밖 public/nationsim/ 모듈을 받음(꺼져 있으면 요청, 연산 0)
{ let ns = qP.get('nationsim'); try { ns ??= localStorage.getItem('nationsim'); } catch {} if (ns && ns !== '0') import(/* @vite-ignore */ new URL('nationsim/nationsim-feed.js', document.baseURI).href).then(m => { R.nationsim = m.start({ wsUrl: /^wss?:/.test(ns) ? ns : '', staticBase: new URL('nationsim/tiles', document.baseURI).href, pack: 1, getPlayerXZ: () => [P.x, P.z] }); }).catch(() => {}); }
if (isCL) void ensureMobile();

// G는 어디서나 비행. 역 승강장 보기는 역 안내(클릭, 터치)나 E 메뉴에서
// 걷다가 G(K, 모바일 변신 버튼): 2초 변신 시네마틱 뒤 이륙. 연출 중 다시 누르거나 아무 키, 클릭이면 건너뛴다.
const suitCine = createSuitUp();
function startSuitCine() {
  fleet.stowParachute(true); st.modeAt = performance.now();
  suitCine.start(skins.suit, person, scene, person.position, st.yaw, () => { setMode('fly'); st.flyVel.y = 24; });
  toast(tch() ? '🦾 변신! (화면을 누르면 건너뛰기)' : '🦾 변신! (아무 키나 누르면 건너뛰기)');
}
const triggerActionG = () => { if (suitCine.on) return suitCine.skip(); if (st.mode === 'walk' && !traffic.riding) return startSuitCine(); setMode(st.mode === 'fly' ? 'walk' : 'fly'); };
const closeModals = all => {
  R.community?.open && R.community.close(); R.search?.open && R.search.close(); subway.modalOpen && subway.toggleModal(false);
  map.bigOpen && map.toggleBig(st); quests?.open && quests.toggle(false); R.npc?.open && R.npc.closeDrawer(); R.interact?.open && R.interact.close();
  if (all) { R.racing?.handleKey('Escape'); fleet.garageOpen && fleet.toggleGarage(false); avatar.wardrobeOpen && avatar.toggleWardrobe(false); }
  else if (R.racing?.modalOpen) R.racing.toggleModal(false);
};
const kH = [
  () => (R.npc?.open ? R.npc.closeDrawer() : R.interact?.use() || ensureNpc().then(n => n.interactNearest())),
  () => toggleCar(), () => traffic.toggleBusRide(), () => fleet.toggleGarage(),
  () => ensureRacing().then(r => r.toggleModal()), () => subway.toggleModal(), () => quests.toggle(),
  e => !e?.shiftKey && !C.raceMode && weather.cycleWeather(), () => fleet.toggleSiren(), triggerActionG, () => map.toggleBig(st),
  e => (e.shiftKey ? avatar.toggleWardrobe() : swapSkin()), () => env.cycleTod(), () => env.toggleCutaway(),
  () => env.cycleQuality(), e => { e.preventDefault(); env.togglePerf(); },
  () => { const e = $(HP[6]).style; e.display = e.display === 'none' ? '' : 'none'; }, () => closeModals(1),
  () => { if (st.mode !== 'walk') return; if (fleet.paraOpen) fleet.stowParachute(); else ensureFleet().then(f => { if (!f.deployParachute(person)) toast(T[2]); }); },
  () => (R.community?.open ? R.community.close() : openCommunity()), phoneT,
];
const keyActions = Object.fromEntries(UI.kMap.map((k, i) => [k, kH[i]]));

addEventListener('keydown', e => {
  if (e.repeat) return;
  // 여정 모듈이 지금 맡은 키(물가의 Shift+K 등)는 본 게임 키로 쓰지 않음(src/key-claims.js)
  if (claimed(e)) return;
  if (suitCine.on && !/^(Shift|Control|Alt|Meta)/.test(e.code)) { suitCine.skip(); return; }
  if (D.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement.tagName)) { if (e.code === 'Escape') { D.activeElement.blur(); closeModals(0); } return; }
  if ((e.key === '/' || e.code === 'Slash') && !(e.ctrlKey || e.metaKey || e.altKey)) { e.preventDefault(); openSearch(); return; }
  if (/^Key[EFG]$/.test(e.code) && D.body.classList.contains('ui-modal') && !R.npc?.open) return void ($('ph')?.classList.contains('on') && toast('📱 폰을 닫으면 (Esc) 차와 행동 키를 쓸 수 있어요')); // 창이 열려 있으면 세상 행동 키(E, F, G)는 무시, 폰이면 폰 알림 줄에 한 줄 안내
  keys.add(e.code);
  if (e.code === 'KeyR' && R.racing?.handleKey(e.code)) return;
  if (e.code === 'Space' && st.mode === 'walk' && !st.onGround && walking.coyoteT <= 0 && !fleet.paraOpen && st.vy < -2) fleet.deployParachute(person);
  if (e.code === 'KeyZ' && st.mode !== 'drive') toggleAutoFly(e.shiftKey); else keyActions[e.code]?.(e);
  // Z: 자동 주행(지도에서 목적지 선택, 이미 고른 목적지가 있으면 바로 출발), Shift+Z: 목적지 없이 도로 따라, 다시 Z: 해제
  if (e.code === 'KeyZ' && st.mode === 'drive' && !fleet.isAircraft) ensureTraffic().then(t => t.autopiloting || e.shiftKey || !map.pickDest ? t.autopilot() : map.dest ? t.autopilot(true, map.dest.x, map.dest.z) : map.pickDest('자동 주행 목적지').then(d => d && t.autopilot(true, d.x, d.z)));
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('pointerdown', () => suitCine.on && suitCine.skip(), true); // 화면 어디를 눌러도 변신 장면 건너뛰기 (터치)
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());

const canvas = renderer.domElement; let drag = null;
canvas.addEventListener('click', () => { if (suitCine.on) return suitCine.skip(); if (!tch() && !D.pointerLockElement && !R.community?.open && !R.search?.open && !avatar.wardrobeOpen && !subway.modalOpen && !quests?.open && !R.racing?.modalOpen && !R.npc?.open) canvas.requestPointerLock?.()?.catch?.(() => {}); });
canvas.addEventListener('mousedown', e => { drag = [e.clientX, e.clientY]; }); addEventListener('mouseup', () => { drag = null; });
addEventListener('mousemove', e => {
  const [dx, dy] = D.pointerLockElement === canvas ? [e.movementX, e.movementY] : drag ? [e.clientX - drag[0], e.clientY - drag[1]] : [0, 0];
  if (drag && D.pointerLockElement !== canvas) drag = [e.clientX, e.clientY];
  if (!dx && !dy) return;
  const k = .0025 * (st.sens || 1); st.camYaw -= dx * k; st.camPitch = Mn(1.45, Mx(-.6, st.camPitch + dy * k * (st.invY ? -1 : 1))); st.lastMouse = performance.now();
});
D.addEventListener('pointerlockchange', () => { $(HP[7]).style.display = D.pointerLockElement ? 'block' : 'none'; });
canvas.addEventListener('wheel', e => { st.camDist = Mn(st.mode === 'walk' ? 40 : 120, Mx(2.5, st.camDist * (e.deltaY > 0 ? 1.12 : .89))); }, { passive: true });

// 알림은 줄을 서서 하나씩 (같은 말은 한 번, 4개까지, 15초 지난 것은 버림). 기다리는 알림이 있으면 1.5초, 없으면 2.2초.
// 누른 일의 답(단추를 누르고 0.8초 안의 알림)과 📍 도착 알림은 앞줄로 가고, 보이던 알림은 1.2초 보인 뒤에 넘긴다.
// 보상과 긴 안내는 길이만큼 읽을 시간 (2.2초 이상, 14자에 1초, 5차 비평: 67자가 1.5초).
// 폰이나 메뉴가 열려 있으면 그 안의 알림 줄에, 터치에서 지도 같은 다른 창이나 권능 카드가 떠 있으면 닫힐 때까지 기다린다.
// 권능 카드에 가린 알림은 보상과 답만 다시 줄 맨 앞에 (지난 상태 안내 "변신! 건너뛰기"는 버림, 5차 비평)
const toastQ = []; let toastT = 0, toastCur = '', toastPri = 0, toastHud = 0, toastEl, toastIn = 0, toastAt = 0, toastEnd = 0;
const STALE = /건너뛰기/, REWARD = /XP|\d원|🎉|🏆|🗺️|🎁|💰/;
addEventListener('pointerdown', e => { if (e.target.closest?.('button, a, input, select, label, [role=button], [data-a], [data-k]') && !e.target.closest('#mb-stickzone, #mb-look-zone, #mb-stick')) toastIn = performance.now(); }, true); // 스틱과 화면 끌기는 누른 일이 아님
addEventListener('keydown', e => { if (!e.repeat && !/^(Key[WASDQ]|Arrow|Shift|Space|Control|Alt)/.test(e.code)) toastIn = performance.now(); }, true);
function toast(msg, pri) {
  if (!msg || msg === toastCur || toastQ.some(q => q[0] === msg)) return;
  pri = msg.startsWith('📍') ? 2 : +(pri === true || performance.now() - toastIn < 800); // 2: 도착한 곳, 1: 누른 일의 답, 0: 보통
  toastQ.splice(pri > 1 ? 0 : pri ? toastQ.filter(q => q[2]).length : toastQ.length, 0, [msg, performance.now(), pri]);
  if (toastQ.length > 4) { const i = toastQ.findIndex(q => !q[2]); toastQ.splice(i < 0 ? 4 : i, 1); }
  if (!toastT) toastNext(1);
  else if (toastCur && pri > toastPri) { clearTimeout(toastT); const w = (toastPri || REWARD.test(toastCur) || toastCur.startsWith('📍') ? 1200 : 500) - (performance.now() - toastAt); toastEnd = toastAt + Mx(w, 0) - 400; toastT = w > 0 ? setTimeout(toastNext, w, 1) : (toastNext(1), toastT); }
}
function toastNext(cut) {
  const b = D.body.classList, ph = D.querySelector('#ph.on .ph-nt, #ui-menu.open .ui-nt');
  if (toastCur && toastHud && !cut && $('god-wake') && (toastPri || REWARD.test(toastCur)) && !STALE.test(toastCur)) toastQ.unshift([toastCur, performance.now(), toastPri]);
  if (toastEl) toastEl.style.opacity = 0;
  toastT = 0; toastCur = '';
  for (let i = toastQ.length; i--;) if (performance.now() - toastQ[i][1] > 15e3 || !suitCine.on && STALE.test(toastQ[i][0])) toastQ.splice(i, 1);
  if (!toastQ.length) return;
  if (!ph && (b.contains('ui-modal') && b.contains('mb-touch') || $('god-wake'))) return void (toastT = setTimeout(toastNext, 500));
  toastEl = ph || $(HP[8]); if (!toastEl) return;
  const q = toastQ.shift(); toastEl.textContent = toastCur = q[0]; toastPri = q[2]; toastHud = !ph; toastEl.style.opacity = 1; toastAt = performance.now();
  const rd = REWARD.test(q[0]) || q[0].length > 40 ? Mn(6500, Mx(2200, q[0].length / 14 * 1e3)) : 0; // 보상과 긴 안내: 읽을 시간
  const ms = Mx(rd, toastQ.length ? 1500 : 2200); toastEnd = toastAt + ms; toastT = setTimeout(toastNext, ms);
}

const kHint = D.querySelector('#keys .k-hint'), kHint0 = kHint?.innerHTML;
function setMode(m) {
  if (m === st.mode) return;
  st.modeAt = performance.now(); // 성격 질문 카드(public/god/me.js)가 모드를 바꾼 뒤 20초 쉬고, 떠 있던 카드는 닫는다
  if (autoFly.on) stopAF();
  if (m !== 'walk') { fleet.stowParachute(true); traffic.toggleBusRide(true); }
  let bailed = false;
  if (st.mode === 'drive') {
    const g = surfaceAt(C.pos.x, C.pos.z, C.pos.y); C.drift = 0;
    if (fleet.isAircraft && C.pos.y > g + 6) { P.set(C.pos.x - Mc(C.yaw) * 2.5, C.pos.y - 1.5, C.pos.z + Ms(C.yaw) * 2.5); st.onGround = false; st.vy = -2; bailed = m === 'walk'; }
    else { P.set(C.pos.x - Mc(C.yaw) * 2.2, 0, C.pos.z + Ms(C.yaw) * 2.2); coll.push(P, .4, (P.y = surfaceAt(P.x, P.z, C.pos.y)) + .5); }
    C.speed = 0;
    if (m !== 'drive' && Ma(camera.fov - 65) > 1e-3) { camera.fov = 65; upCam(); }
  }
  if (STALE.test(toastCur)) { clearTimeout(toastT); toastNext(1); } // 변신이 끝나면 '건너뛰기' 안내는 바로 내린다
  if (m === 'fly') { suitUp(true); flightFx.burst(P); st.flyVel.set(0, 0, 0); P.y += 3; st.camDist = Mx(st.camDist, 12); const ft = tch() ? UI.tc[1] : T[3]; toast('🦾 슈트 변신! ' + (window.__i18n?.tr(ft) ?? ft).replace(/^\S+ /, '')); } // 영어 화면: 키가 이모지까지 맞아야 하므로 떼기 전에 번역
  else if (st.mode === 'fly') { suitUp(false); flightFx.burst(P); }
  if (m === 'walk') { st.camDist = 7; if (st.onGround) st.vy = 0; if (bailed) fleet.deployParachute(person, true); else if (st.mode === 'fly') toast('🚶 변신 해제, 다시 걷기'); }
  if (m === 'drive') {
    const sp = fleet.currentSpec; st.camDist = fleet.isAircraft ? 18 : sp.kind === 'bus' ? 16 : 11;
    const k = sp.kind === 'plane' ? 5 : sp.kind === 'heli' ? 6 : 7; toast(fmt(tch() ? UI.tc[k === 7 ? 0 : k - 3] : T[k], { n: sp.name, i: sp.icon }));
  }
  st.mode = m;
  const [ml, mc] = UI.m[m === 'walk' ? 0 : m === 'fly' ? 3 : fleet.isAircraft ? 2 : 1], me = $(HP[9]);
  me.textContent = ml; me.style.background = mc; if (kHint) kHint.innerHTML = m === 'fly' ? '<b>Z</b>자동 비행 <b>Space/C</b>상승,하강 <b>Shift</b>가속, 높이 날면 마하 3' : kHint0; $(HP[10]).style.display = m === 'walk' ? 'none' : 'block'; person.visible = m !== 'drive';
}

function toggleCar(force = false) {
  if (!force && R.cj?.f()) return;
  if (!R.fleet) { ensureFleet().then(() => toggleCar(force)); return; }
  if (st.mode === 'drive' && !force) return setMode('walk');
  if (force || C.pos.distanceTo(P) > 9) {
    const r = streamer.nearestRoad(P.x, P.z, 60);
    if (r) { C.pos.set(r.x, 0, r.z); C.yaw = Mat(-r.dx, -r.dz); } else { C.pos.set(P.x + Ms(st.yaw) * 3, 0, P.z + Mc(st.yaw) * 3); C.yaw = st.yaw; }
    coll.push(C.pos, 1.6, (C.pos.y = surfaceAt(C.pos.x, C.pos.z, P.y + 2)) + .6);
    if (!force) toast(`${fleet.currentSpec.icon} ${fleet.currentSpec.name} 호출!`);
  }
  C.speed = 0; setMode('drive');
}

const syncP = () => { person.position.copy(P); updateCamera(1 / 60); };
async function teleport(x, z) {
  st.tpFrom = [P.x, P.z, performance.now()]; // 출발점: public/journey 철도 여행 카드
  if (st.mode === 'drive') setMode('walk');
  fleet.stowParachute(true);
  if (Mh(x - P.x, z - P.z) > 1800) streamer.preempt(x, z);
  const snapY = () => { const y = surfaceAt(P.x, P.z); coll.push(P, .4, y + .5); P.y = surfaceAt(P.x, P.z) + (st.mode === 'fly' ? 40 : 0); };
  P.set(x, 0, z); snapY(); st.vy = 0; velVec.set(0, 0, 0); syncP();
  streamer.update(P, null, true, camera); zones.update(P); traffic.onTeleport(P); quests?.onTeleport?.(P); subway.refreshHeights?.(P);
  snapY(); syncP(); updateHud(1);
  await ensureZones();
  if (zones?.ensureAt && zones?.activeAt?.(x, z)) { await zones.ensureAt(x, z); P.y = surfaceAt(P.x, P.z) + (st.mode === 'fly' ? 40 : 0); syncP(); }
  await ensureLandmarks(); await R.landmarks?.ensureNear?.(P);
  landmarks.update(P, camera, clock.elapsedTime); updateHud(1); map.drawMini(st, camera, true);
}
async function safeTeleport(x, z, label) {
  tmp.set(x, 0, z); clampW(tmp);
  const tx = tmp.x, tz = tmp.z;
  if (!inCore(tx, tz)) await streamer.ensureInitial(tx, tz);
  await teleport(tx, tz);
  if (st.mode !== 'fly') {
    const g = surfaceAt(P.x, P.z), roof = coll.roofAt(P.x, P.z, Infinity);
    if (roof > g + .5) { const r = streamer.nearestRoad(P.x, P.z, 55); if (r) P.set(r.x, surfaceAt(r.x, r.z), r.z); else P.y = roof; }
    else P.y = g;
    if (coverAt(P.x, P.z) === 3 && P.y < 4.2) P.y = 4.2;
    syncP();
  }
  toast(HP[3] + (label || $(HP[12])?.textContent || T[27])); // 📍로 시작해 줄 맨 앞에 선다. 좌표 숫자는 알림에 쓰지 않는다
}
map.onPick = (x, z) => { safeTeleport(x, z); };

// 예전 오른쪽 위 '서울 전역 바로 가기' 목록은 화면에서 뺐다(기획 결정). 같은 곳은 검색(/)과 지도에서 찾는다
window.__jumpSpots = [
  ...(boot.worldStatic.jumpSpots || []).map(([label, name, lon, lat]) => { const p = name ? manifest.places.find(q => q.name === name) : null; return name && !p ? null : [label, ...(p ? [p.x, p.z] : toXZ(lat, lon))]; }).filter(Boolean),
  ...UI.krJ.map(([label, lat, lon]) => [label, ...toXZ(lat, lon)]),
];

// 자동 비행(Z): 공용 목적지 선택(큰 지도)으로 고른 곳까지 이륙, 순항, 착륙. 다시 Z나 수동 조작으로 해제.
const flyBadge = t => { $(HP[9]).textContent = t; }, stopAF = () => { tour = []; autoFly.stop(); map.clearDest(); flyBadge(UI.m[3][0]); };
// Shift+Z: 명소 투어. 가까운 명소부터 서로 700m 이상 떨어진 6곳을 이어서 내리지 않고 지나가며 둘러본다.
let tour = [], tourN = 0;
function toggleAutoFly(tr) {
  if (autoFly.on) { stopAF(); toast('🛑 자동 비행 해제'); return; }
  if (tr) {
    let pool = SEOUL_HERO_LANDMARKS.map(l => { const [x, z] = toXZ(l.lat, l.lon); return { x, z, label: l.name, pass: 1 }; }), cx = P.x, cz = P.z;
    tour = [];
    while (tour.length < 6 && pool.length) { pool.sort((a, b) => Mh(a.x - cx, a.z - cz) - Mh(b.x - cx, b.z - cz)); const n = pool.shift(); if (Mh(n.x - cx, n.z - cz) < 6e3) { tour.push(n); cx = n.x; cz = n.z; pool = pool.filter(q => Mh(q.x - cx, q.z - cz) > 700); } else break; }
    if (!tour.length) return toast('근처 6km 안에 명소가 없어요');
    tourN = tour.length; if (st.mode !== 'fly') setMode('fly'); nextTour(); return;
  }
  map.pickDest('자동 비행 목적지').then(d => {
    if (!d) return;
    if (st.mode !== 'fly') setMode('fly');
    autoFly.start(d); toast('🚀 자동 비행 시작' + (d.label ? ': ' + d.label : ''));
  });
}
function nextTour() { const d = tour.shift(); map.dest = d; autoFly.start(d); toast(`🗺 명소 투어 ${tourN - tour.length}/${tourN}: ${d.label}`); }
let flyBoost = 0, machN = 0;
function updateFly(dt) {
  const [fwd, side, , upd] = axes(keys), cp = Mc(st.camPitch), manual = fwd || side || upd;
  // Shift: 140에서 1000km/h까지 3초, 높이(300m 위) 오르면 고도 한도(capAt)까지 더 가속해 1200m에서 마하 3
  const agl = P.y - heightAt(P.x, P.z);
  flyBoost = keys.has(UI.ax[8]) || keys.has(UI.ax[9]) ? Mn(capAt(agl), (flyBoost || 140) + dt * (flyBoost < FLY_MAX ? 46 : 160)) : 0;
  const sp = flyBoost || 40, mn = st.flyVel.length() / 340 | 0;
  if (mn > machN && mn > 1) toast(`🚀 마하 ${mn}! 고도 ${Mr(agl)}m`); machN = mn;
  if (autoFly.on && manual) { stopAF(); toast('🕹 수동 비행'); }
  if (autoFly.on) {
    if (autoFly.step(dt, P, _fW)) { if (autoFly.dest.pass) { if (tour.length) nextTour(); else { stopAF(); toast('🏁 명소 투어 끝! 그대로 떠 있어요'); } return; } const l = autoFly.dest.label; stopAF(); setMode('walk'); toast('🛬 도착' + (l ? ': ' + l : '')); return; }
    const d = autoFly.dest; flyBadge('자동 ' + (Mh(d.x - P.x, d.z - P.z) / 1e3).toFixed(1) + 'km');
  } else {
    _fD.set(-Ms(st.camYaw) * cp, -Ms(st.camPitch), -Mc(st.camYaw) * cp); _fR.set(Mc(st.camYaw), 0, -Ms(st.camYaw));
    _fW.set(0, upd, 0).addScaledVector(_fD, fwd).addScaledVector(_fR, side);
    if (_fW.lengthSq() > 0) _fW.normalize().multiplyScalar(sp);
  }
  st.flyVel.lerp(_fW, Mn(1, dt * 3));
  const pY = P.y; P.addScaledVector(st.flyVel, dt); velVec.copy(st.flyVel);
  // 바닥: 땅, 다리, 한강 수면(3.55m), 옥상. 내려가는 키(C)로 천천히 닿으면 그 자리에 착지(옥상 포함).
  const wet = coverAt(P.x, P.z) === 3, g0 = surfaceAt(P.x, P.z, pY, 1.2), rf = P.y < 700 ? coll.roofAt(P.x, P.z, pY, .4) : -1e9;
  const g = Mx(g0, wet ? 3.55 : g0, rf), hv0 = Mh(st.flyVel.x, st.flyVel.z);
  if (P.y < g + 1) {
    P.y = g + 1; if (st.flyVel.y < 0) st.flyVel.y = 0;
    if (upd < 0 && hv0 < 14 && !autoFly.on && !wet) { const h = g - heightAt(P.x, P.z); setMode('walk'); if (h > 3) toast('🏙 옥상 착지! 높이 ' + Mr(h) + 'm'); return; }
  }
  skimY = wet && P.y - g < 7 && hv0 > 12 ? g : null;
  if (skimY != null && (skimT -= dt) < 0) { skimT = 25; toast('🌊 수면 스치기! 물보라를 일으키며 날아요'); }
  const cl = coll.roadCeilAt(P.x, P.z, pY - 1, P.y + .8); if (P.y + .8 > cl) { P.y = Mx(g + 1, cl - .8); if (st.flyVel.y > 0) st.flyVel.y = 0; }
  if (P.y < 200) coll.push(P, .6, P.y);
  P.y = Mn(P.y, 2500); clampW(P);
  const hv = Mh(st.flyVel.x, st.flyVel.z); if (hv > 1) st.yaw = Mat(st.flyVel.x, st.flyVel.z);
  person.position.copy(P); person.rotation.set(0, st.yaw, 0); person.rotateX(Mn(1.3, hv / 30));
  const u = person.userData, k = Mn(1, st.flyVel.length() / 60);
  if (u.suit) { u.la.rotation.set(.25 + k * .2, 0, -.18); u.ra.rotation.set(.25 + k * .2, 0, .18); u.ll.rotation.x = .05; u.rl.rotation.x = .15; }
  else { u.la.rotation.set(0, 0, -1.3); u.ra.rotation.set(0, 0, 1.3); u.ll.rotation.x = u.rl.rotation.x = .1; }
  setThrust(person, .3 + k * .7, performance.now() / 1e3); $(HP[15]).textContent = Mr(st.flyVel.length() * 3.6);
}

const shot = (...a) => getLazy().then(L => L.shot(...a));
function endShot() { photo = null; if (Ma(camera.fov - 65) > 1e-3) { camera.fov = 65; upCam(); } person.visible = st.mode !== 'drive'; zeroHitch.updateLabels(labels, camera, false, 8); }

// 그림자 상자: 카메라가 보는 앞쪽으로 당기고(뒤쪽 그림자는 안 보임), 높이 오를수록 넓혀 상공에서도 건물 그림자가 땅에 떨어지게.
// 크기는 40m 단위로만 바뀌고 위치는 텍셀 단위로 맞춰 떨림을 막는다.
let shS = 0;
const upSun = (x, y, z) => {
  const g = heightAt(x, z), alt = Mx(0, y - g), S = Mn(760, 140 + Mr(alt * 1.4 / 40) * 40), c = sun.shadow.camera;
  if (S !== shS) { shS = S; c.left = c.bottom = -S; c.right = c.top = S; c.far = 900 + 2 * S; c.updateProjectionMatrix(); sun.shadow.normalBias = .14 * Mx(1, S / 280); }
  const fl = Mh(_camFwd.x, _camFwd.z) || 1, off = S * .5, tx = 2 * S / sun.shadow.mapSize.width, sn = v => Mr(v / tx) * tx;
  const sx = sn(x + _camFwd.x / fl * off), sy = sn(alt > 25 ? g : y), sz = sn(z + _camFwd.z / fl * off), sd = 600 + S;
  sun.target.position.set(sx, sy, sz); sun.position.set(sx + sunDir.x * sd, sy + sunDir.y * sd, sz + sunDir.z * sd);
};
const upFog = h => {
  const near = streamer?.archNear(camera, CAMERA_NEAR) ?? CAMERA_NEAR;
  if (camera.near !== near) { camera.near = near; upCam(); }
  const alt = Mx(0, h); scene.fog.near = (env?.fogNear ?? 260) + alt * 2.5; scene.fog.far = (env?.fogFar ?? 5800) + alt * 6;
  const tf = Mx(24e3, alt * 10); if (Ma(camera.far - tf) > 25) { camera.far = tf; upCam(); }
};
let vistaT = 0, camSY = NaN;
function updateCamera(dt) {
  if (photo) {
    const y = heightAt(photo.x, photo.z) + photo.eye, fx = Ms(photo.h) * Mc(photo.p), fy = Ms(photo.p), fz = -Mc(photo.h) * Mc(photo.p);
    camera.position.set(photo.x, y, photo.z); _camFwd.set(fx, 0, fz); camera.lookAt(photo.x + fx, y + fy, photo.z + fz);
    sky.position.set(photo.x, 0, photo.z); upSun(photo.x, y, photo.z); upFog(photo.eye); return;
  }
  const drv = st.mode === 'drive' && !fleet.isAircraft;
  if (st.mode === 'drive' && performance.now() - st.lastMouse > 1200) {
    const d = C.yaw - (drv ? (C.drift || 0) * .42 : 0) - st.camYaw;
    st.camYaw += Mat(Ms(d), Mc(d)) * Mn(1, dt * (drv ? 3.2 : 2.5));
    st.camPitch += (.22 + (drv ? THREE.MathUtils.clamp(-(C.pitch || 0) * .45, -.08, .1) : 0) - st.camPitch) * Mn(1, dt * 2.2);
  }
  const spr = st.mode === 'walk' && axes(keys)[2] && velVec.lengthSq() > 9;
  const tf = drv ? 65 + THREE.MathUtils.clamp((Ma(C.speed) * 3.6 - 55) / 125, 0, 1) * 14 + (C.boosting ? 5 : 0) : spr ? 69.5 : st.mode === 'fly' && !photo ? 65 + Mn(1, Mx(0, (st.flyVel.length() - 40) / (FLY_MAX - 40))) * 17 : 65; // 비행 속도감: 1000km/h에서 시야각 82도
  if (Ma(camera.fov - tf) > .02) { camera.fov += (tf - camera.fov) * Mn(1, dt * (drv ? 4.5 : 7)); upCam(); }
  else if (camera.fov !== tf) { camera.fov = tf; upCam(); }
  if (vistaT > 0) { vistaT = UI.mvK.some(k => keys.has(k)) ? 0 : vistaT - dt; st.camYaw += dt * PI / 3; }
  const tgt = tmp.copy(P), rawY = P.y + (st.mode === 'drive' ? 1.8 : 1.6);
  tgt.y = camSY = drv && Number.isFinite(camSY) && Ma(rawY - camSY) < 12 ? camSY + (rawY - camSY) * Mn(1, dt * 11) : rawY;
  const d = st.camDist, cp = Mc(st.camPitch);
  camera.position.set(tgt.x + Ms(st.camYaw) * cp * d, tgt.y + Ms(st.camPitch) * d, tgt.z + Mc(st.camYaw) * cp * d);
  camera.position.y = Mx(camera.position.y, surfaceAt(camera.position.x, camera.position.z, P.y, 1.5) + .8, st.camFloor ?? -1e9);
  camera.lookAt(tgt); _camFwd.set(tgt.x - camera.position.x, 0, tgt.z - camera.position.z);
  sky.position.set(camera.position.x, 0, camera.position.z); upSun(P.x, P.y, P.z); upFog(camera.position.y - heightAt(camera.position.x, camera.position.z));
}

let hudT = 0;
const dongGu = new Map((SEOUL_DONGS || []).map(d => [d.name, d.gu]));
const dong = [
  ...(SEOUL_DONGS || []).map(d => { const [x, z] = toXZ(d.lat, d.lon); return { name: d.name, gu: d.gu, x, z }; }),
  ...(manifest.places || []).filter(p => p.kind === 'place' && /동$/.test(p.name) && !dongGu.has(p.name)).map(p => ({ ...p, gu: '' })),
];
const stations = (manifest.places || []).filter(p => p.kind === 'station'), stSeen = new Set(stations.map(s => s.name));
const mergeSubwayStations = list => { for (const s of list || []) if (!stSeen.has(s.name)) { stSeen.add(s.name); stations.push({ name: s.name, kind: 'station', x: s.x, z: s.z }); } };
const namedB = manifest.namedBuildings || [];

// 폰 운전, 비행 중 위치판 대신 속도 아래 한 줄 (#spd-w): 바뀔 때만 쓴다 (번역기가 글을 다시 보지 않게)
let spdWs = '';
const spdW = (dn, gu) => { if (dn + '|' + gu === spdWs) return; spdWs = dn + '|' + gu; const e = $('spd-w'); if (e) { e.firstChild.textContent = dn; e.lastChild.textContent = gu; } };
function updateHud(dt) {
  if ((hudT += dt) < .25) return; hudT = 0;
  const { x, z } = P, [lat, lon] = toLL(x, z), gu = detectSeoulDistrictStrict(lat, lon)?.name || null;
  let ns = null, nd = Infinity;
  for (const p of stations) { const d = Mh(p.x - x, p.z - z); if (d < nd) { nd = d; ns = p; } }
  if (gu) {
    let best = null, bd = Infinity, bG = null, bdG = Infinity;
    for (const p of dong) { const d = Mh(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } if (p.gu === gu && d < bdG) { bdG = d; bG = p; } }
    const dn = (bG && bdG < 3500 ? bG : bd < 3e3 ? best : null)?.name || '';
    const pl = (dn ? dn + ', ' : '') + gu; $(HP[12]).textContent = tch() ? pl : pl + ', ' + HP[0].trim(); // 한 가지 순서 '동, 구' (PC는 ', 서울'까지, 6차 비평)
    spdW(dn, gu);
  } else {
    const krR = streamer.korea?.detectRegion(lat, lon);
    $(HP[12]).textContent = krR ? krR.label : HP[1]; spdW('', $(HP[12]).textContent);
    if (krR) R.city ? R.city.tick(x, z) : ensureCity();
    if (krR?.nearPlace && krR.nearDistM < nd) { ns = { name: krR.nearPlace.name.split(',')[0].trim().replace(/역$/, ''), regional: krR.nearPlace.kind !== 's' }; nd = krR.nearDistM; }
    const ch = R.city?.hint(); if (ch && ch.d < nd) { ns = { name: ch.name, regional: 1 }; nd = ch.d; } // 지방 도시 미발견 지점(public/journey)
  }
  const nearName = namedB.find(b => Ma(b[0] - x) < 28 && Ma(b[1] - z) < 28)?.[3] || '', i18 = window.__i18n, bn = nearName && (i18?.on ? i18.en(nearName) : nearName); // 건물 이름: 택시 목록과 같은 규칙 (읽기 어려운 이름은 한국어 그대로)
  let shel = '';
  if (st.mode === 'walk' && st.onGround && P.y < heightAt(x, z) + .5 && coll.push(shelV.copy(P), 1.2, P.y + .5)?.b?.pil) {
    const wm = weather.mode; shel = wm === 'rain' ? T[22] : wm === 'snow' ? T[23] : env.tod === 'night' ? '' : T[24];
  }
  const nL = ns ? `${ns.regional ? HP[3] + ns.name : HP[4] + ns.name + '역'} ${nd < 1e3 ? Mr(nd) + 'm' : (nd / 1e3).toFixed(1) + 'km'}` : '';
  const nr = $(HP[13]), nk = shel + bn + nL; if (nr.k !== nk) { nr.k = nk; nr.replaceChildren(shel, bn ? HP[5] + bn + ', ' : '', nL); } // 조각마다 따로 번역
  $(HP[14]).textContent = `${HP[2]}${Mr(P.y)}m`;
  zeroHitch.updateLabels(labels, camera, !!photo, vistaT > 0 ? 10 : 8);
}

{
  const r = streamer.nearestRoad(spawn.x, spawn.z, 80);
  if (r) { C.pos.set(r.x + r.dx * 12, 0, r.z + r.dz * 12); C.yaw = Mat(-r.dx, -r.dz); }
  coll.push(C.pos, 1.7); C.pos.y = heightAt(C.pos.x, C.pos.z); fleet.root.position.copy(C.pos); fleet.root.rotation.y = C.yaw;
  coll.push(P, .4); P.y = heightAt(P.x, P.z); person.position.copy(P); person.rotation.set(0, st.yaw, 0);
  updateCamera(1 / 60); zeroHitch.updateLabels(labels, camera, false, 8);
}

await step(UI.st[4], .96);
await streamer.ensurePbrTextures();
const cA = zones.sharedAssets?.(), M = streamer.mats;
zeroHitch.prewarmShaders([M.wall, M.glass, M.shop, M.road, M.tree0, M.tree1, M.trunk, streamer.hlod?.mat, cA?.bldgMat],
  [...labelAtlasTextures, ...streamer.getPbrTextures(), M.wall.map, M.wall.emissiveMap, M.glass.map, M.glass.emissiveMap, M.shop.map, M.shop.emissiveMap, cA?.bldgMat?.map, cA?.bldgMat?.emissiveMap],
  [M.wall, M.glass, M.shop, streamer.hlod?.mat, cA?.bldgMat]);
streamer.update(P, null, true, camera); zones.update(P); updateHud(1);

setP(1);
$(HP[18]).textContent = fmt(UI.st[5], { b: manifest.stats.buildings.toLocaleString(), c: manifest.stats.chunkCount, k: Mr((manifest.stats?.initialBootBytes || manifest.stats?.initial3x3Bytes || 0) / 1024), m: Mr(performance.now() - bootT0) });
const stBtn = $(HP[17]); stBtn.style.display = 'block';
stBtn.onclick = () => {
  $(HP[16]).style.display = 'none'; if (!tch()) canvas.requestPointerLock?.()?.catch?.(() => {});
  // 폰에서 저장된 아바타가 없으면 바로 받지 않고 8초 뒤에 기본 코디를 입힌다 (예전엔 끝까지 안 받아 깃들지 않은 '나'가 파란 기본 몸으로 남았다)
  try { if (!isCL || localStorage.getItem(LSK[7])) avatar.ensureReady(); else setTimeout(() => avatar.ensureReady(), 8e3); } catch {}
  // 시작 직후 모듈 생성이 한 프레임에 몰려 멈추지 않게 180 ms 간격으로 차례로 시작한다
  [...[9, 0, 2, 4, 7].map(i => ensFns[i]), ensureLandmarks, ensureUi, ensureInteract, ensureCj, ensureNews, ensureSwim].forEach((f, i) => setTimeout(() => void f(), i * 180)); setTimeout(ensureEcon, 4e3);
  // 인구 시뮬레이션 대시보드와 폰 앱(번들 밖 public/population), 생활 사건은 뉴스가 구독
  if (isCL && qP.get('npc') !== '0' && !R.npc) setTimeout(() => void ensureNpc(), 5e3);
  setTimeout(() => import(/* @vite-ignore */ new URL('population/population.js', D.baseURI).href).then(m => m.createPopulation({ toast })).catch(() => {}), 6e3);
  setTimeout(() => import(/* @vite-ignore */ new URL('life/life.js', D.baseURI).href).then(m => m.createLife({ toast })).catch(() => {}), 9e3); // 나의 생활 (부팅이 끝난 뒤)
  const pk = window.__spawnPick;
  if (pk && Number.isFinite(pk.lat) && Number.isFinite(pk.lon)) {
    const O = manifest.origin;
    void teleport((pk.lon - O.lon) * O.kx, (O.lat - pk.lat) * O.kz).then(() => toast(HP[3] + (pk.label || $(HP[12])?.textContent || T[27])));
  } else if (window.__bootSpawn) void import(/* @vite-ignore */ new URL('npc/npc-spawn.js', D.baseURI).href).then(m => m.run(window.__game, window.__bootSpawn, toast)).catch(() => {});
  else { let o = 0; try { o = localStorage.getItem('seoulworld-rpg:hi25'); localStorage.setItem('seoulworld-rpg:hi25', 1); } catch {} if (!o) toast(tch() ? UI.tc[4] : T[8]); } // 환영 알림은 처음 한 번만
};

let fpsT = 0, frames = 0; univOnline = createUnivOnline({ scene, st, onToast: toast, deps: { makePerson, makeSuit, camera, keys, teleport: safeTeleport, vehicleModel: id => ensureFleet().then(f => f.model(id)), isAircraft: () => fleet.isAircraft, heightAt, getPerson, setMode, map, nearestRoad: (x, z, r) => streamer.nearestRoad(x, z, r) } });

function stepWorld(dt, fdt, live) {
  if (suitCine.on) { suitCine.update(dt, st); dt *= .3; } // 변신 중 세상은 슬로모션
  mobile.update(dt, fdt);
  if (st.mode === 'walk' && !traffic.riding && !suitCine.on) updateWalk(dt); else if (st.mode === 'fly') updateFly(dt);
  fleet.update(dt, keys, velVec); R.racing?.update(dt, env.tod); traffic.update(dt, P, C.pos, R.npc); avatar.update(dt, st, fleet, velVec);
  if (live && st.mode === 'drive') $(HP[15]).textContent = Ma(Mr(C.speed * 3.6));
  if (flightFx.update(dt, st.mode === 'fly', P, st.flyVel, skimY, FLY_MAX, env.tod === 'night')) toast('💥 소닉붐! 베이퍼 콘 (마하 0.82)');
  updateCamera(dt); flightFx.shakeCam(camera); streamer.update(P, velVec, false, camera); zones.update(P); landmarks.update(P, camera, clock.elapsedTime);
  if (live) hanRiver?.update(clock.elapsedTime, su.sunPosition.value, env.tod, isLow());
  for (const s of [R.streetlights, R.busStops, R.rooftops, R.mountainDecks, R.tunnels, R.hw, subway, weather, R.interact, R.cj]) s?.update(dt, P, env.tod);
  env.setOvercast(Mx(weather.wet || 0, (weather.snow || 0) * .95)); // 비,눈: 흐린 하늘,부드러운 빛
  for (const p of streetProps) p.update(dt, P);
  if (live) univOnline.update(dt); quests?.update(dt); R.npc?.update(dt, P, env.tod, weather.mode);
}

let lastF = 0;
(function loop(now) {
  requestAnimationFrame(loop);
  if (st.fpsCap && now - lastF < 1e3 / st.fpsCap - 3) return; lastF = now; // 배터리 절약: 프레임 제한
  const raw = clock.getDelta(), dt = Mn(raw, .05), fdt = Mn(raw, 1);
  if (toastCur && now - toastEnd > 400) { clearTimeout(toastT); toastNext(); } // 6차 비평: 타이머가 늦게 와도 알림이 오래 남지 않게 (프레임에서 시각 확인)
  if (window.__loopHook) return window.__loopHook(dt); // 우주(public/space) 같은 번들 밖 장면이 프레임을 넘겨받는다
  stepWorld(dt, fdt, 1); updateHud(dt); map.drawMini(st, camera); renderer.render(scene, camera); env.recordFrame(fdt);
  frames++; if ((fpsT += fdt) > 1) { window.__fps = frames / fpsT; frames = fpsT = 0; }
})();

const tick = (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) stepWorld(dt, dt, 0); zeroHitch.updateLabels(labels, camera, !!photo, 8); };
const G = {
  get snu() { return zones.get('snu'); }, get perf() { return env.perf; },
  streamer, env, hanRiver, map, toast, place: () => spdWs.split('|'), ensureLandmarks, ensureNpc, openNpc, disposeNpc, openSearch, searchTeleport, openCommunity, ensureAll,
  startRace: (id, opts) => ensureRacing().then(r => r.startRace(id, opts)), stopRace: s => R.racing?.stopRace(s) || false,
  get ui() { return R.ui; }, ensureUi,
  setSkinMode, makePerson, toggleCar, phone: togglePhone, economy: ensureEcon, zeroHitch, THREE, online: univOnline, manifest, st, teleport, shot, endShot, setMode, heightAt, surfaceAt, coverAt, bounds, renderer, scene, camera, keys, tick, velVec,
};
ensKeys.forEach((k, i) => { G['ensure' + k[0].toUpperCase() + k.slice(1)] = ensFns[i]; }); G.ensureInteract = ensureInteract;
Object.defineProperty(G, 'interact', { get: () => R.interact });
const pFbs = [landmarks, fleet, avatar, traffic, weather, subway, quests, mobile, zones];
UI.prx.forEach(([k], i) => Object.defineProperty(G, k, { get: () => R[k] || pFbs[i] }));
UI.gK.forEach(k => Object.defineProperty(G, k, { get: () => R[k] }));
window.__game = G;
G.loadCities = ensureCity; // 퀘스트 창 '전국 도시' 탭이 같은 것(safeTeleport)을 씀
