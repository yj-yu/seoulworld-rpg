import { FLEET_ORDER, setFleetSpecs } from './fleet/specs.js';
import * as FleetModels from './fleet/models.js';
import { loadFleetPack, loadFleetFull } from './fleet/models.js';
import { steerRoad } from './fleet/handling.js';
import { fleetBrake, fleetNight } from './fleet/exterior.js';
import { createRooftopProps } from './props/rooftop-props.js';
import { createAllStreetProps } from './street-props-bundle.js';
import { createSubwaySystem, loadSubwayMeta } from './subway.js';
import './npc/npc.css';
import { DataTexture, RGBAFormat, FloatType, NearestFilter, MeshDepthMaterial } from 'three';
import { wanted, lifeText } from './traffic/street-life.js';
import { FleetSpecs } from './fleet/specs.js';
import './mobile-touch.css';
import './avatar/avatar.css';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createSearchManager, parseExternalMapInput } from './search/index.js';
import { createTrafficManager, loadTrafficPack } from './traffic/index.js';
import { createStreetlights } from './props/streetlights.js';
import { createBusStops } from './props/bus-stops.js';
import { createMountainDecks } from './props/mountain-decks.js';
import * as THREE from './three-ns.js';
import './community.css';
import { fmt, segProj, getSh, mkEl, ldJ, svJ, makeGeo, colGeo, assetUrl, n3, lruG, heightAt as sHeightAt, sampleTri, bounds, nightUniform, axes } from './streamer.js';
import { disposeObject3D, warmObj, dropCpu } from './zero-hitch.js';
import earcut from './earcut.js';
import { loadGlbGeometries } from './glb-lite.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as Dist from './districts.js';

// 레이싱, 퀘스트는 번들 밖 모듈(public/racing, public/quests). 쓰는 번들 함수는 여기서 한 번 넘겨 준다.
const extMod = n => (globalThis.__koopLib ||= { THREE, GLTFLoader, lruG, fmt, segProj, getSh, mkEl, ldJ, svJ, makeGeo, colGeo, loadGlbGeometries, mergeGeometries, Dist, pem: parseExternalMapInput, SEOUL_DONGS: Dist.SEOUL_DONGS, assetUrl, n3, wanted, lifeText, FleetSpecs, T3: { DataTexture, RGBAFormat, FloatType, NearestFilter, MeshDepthMaterial } }, import(/* @vite-ignore */ new URL(`${n}/${n}.js`, document.baseURI).href));
export { createKoreaStreamer } from './korea-stream.js';
// 번들 밖으로 옮긴 큰 기능(public/app-ext: 구역 로더, 날씨, 차량,항공 플릿; 번들 줄이기 2026-12-13): URL로 한 번 불러 의존성을 넘긴다.
// 의존성은 예전 src 모듈이 가져오던 것과 같은 것(모듈 범위 이름: streamer.js 의 heightAt,assetUrl 등). node 테스트는 src 의 같은 이름 파일이 같은 make 를 부른다
const APP_DEPS = {
  zones: () => ({ THREE, mergeGeometries, heightAt: sHeightAt, sampleTri, assetUrl, bounds, nightUniform, disposeObject3D, warmObj, dropCpu, loadGlbGeometries, earcut }),
  weather: () => ({ THREE, SEOUL_ORIGIN: Dist.SEOUL_ORIGIN }),
  fleet: () => ({ THREE, FleetSpecs, FLEET_ORDER, setFleetSpecs, steerRoad, fleetBrake, fleetNight, FleetModels, getFleetMeta: FleetModels.getFleetMeta, disposeObject3D, getSh, axes, fmt, makeGeo, lifeText }),
}, appExtP = {};
const appExt = n => (appExtP[n] ||= import(/* @vite-ignore */ new URL(`app-ext/${n}.js`, document.baseURI).href).then(m => m.default(APP_DEPS[n]())));

const { min: Mn, max: Mx, abs: Ma, round: Mr, hypot: Mh, sin: Ms, cos: Mc, tan: Mtan, atan: Matan, PI } = Math;

export function createLazy(A) {
  const [
    scene, camera, renderer, sun, manifest, st, keys, coll, map, env, streamer, zeroHitch, labels, clock, skins, R,
    worldStatic, O, T, bridges, detectSeoulDistrictStrict, heightAt, sampleTerrainPair, coverAt, surfaceAt,
    clampW, isLow, toast, getPerson, setSkinMode, setMode, toggleCar, triggerActionG, teleport, safeTeleport,
    mergeSubwayStations, getRoofProgress, updateCamera, updateHud, fleet, traffic, avatar, weather, subway,
    quests, zones, landmarks, getOnline, ensureFleet, setStreetProps, getStreetProps,
    assetUrl, getSubway, toXZ, WB, velVec, _shotP, setPhoto,
  ] = A;
  const base = { scene, manifest, heightAt, coverAt, streamer, coll, isLowSpec: isLow };

  const shotBlocked = (x, z, eye) => { const y = heightAt(x, z) + eye, w = coll.push(_shotP.set(x, y, z), .3, y); return coll.roofAt(x, z, Infinity) > y || !!(w && !w.b?._landmark); };
  const shotClear = (x, z, eye, h, p = 0, fov = 65) => {
    const y = heightAt(x, z) + eye, hf = Matan(Mtan(fov * PI / 360) * camera.aspect), tp = Mtan(p);
    for (let k = -2; k <= 2; k++) {
      const a = h + k * hf * .5, fx = Ms(a), fz = -Mc(a);
      for (let d = 3; d <= 15; d += 3) { const px = x + fx * d, pz = z + fz * d, ry = y + d * tp; if (ry < heightAt(px, pz)) break; if (coll.roofAt(px, pz, Infinity) > ry) return false; }
    }
    return true;
  };

  return {
    fleet: async () => {
      setFleetSpecs(worldStatic.fleetSpecs); const [{ createFleetManager }] = await Promise.all([appExt('fleet'), loadFleetPack(assetUrl('models/fleet-pack.fmb'))]);
      const f = R.fleet = createFleetManager({ scene, st, coll, heightAt, surfaceAt, clampWorld: clampW, onToast: toast, onModeChange: a => { if (a === 'summon') toggleCar(true); else if (a === 'wreck') setMode('walk'); } });
      f.root.position.copy(st.car.pos); f.root.rotation.y = st.car.yaw;
      if (!isLow()) setTimeout(() => loadFleetFull().catch(() => {}), 45e3); // 데스크톱은 첫 화면이 다 받힌 뒤 다른 차들을 미리 받아 둔다(폰은 필요할 때)
      return f;
    },
    avatar: async () => {
      const { createAvatarManager, setAvatarUi, loadAvatarMeta } = await extMod('avatar');
      await loadAvatarMeta(); setAvatarUi(worldStatic.avatarUi);
      return (R.avatar = createAvatarManager({ st, camera, coll, skins, getPerson, setSkinMode, setMode, assetUrl, onToast: toast }));
    },
    traffic: async () => {
      setFleetSpecs(worldStatic.fleetSpecs);
      // 터널,지하차도 차로(scripts/add-tunnel-map-roads.mjs)를 mapRoads 뒤에 붙여 AI 차량이 터널로 지나간다
      const [, tr] = await Promise.all([loadTrafficPack(assetUrl('models/traffic-pack.fmb')), fetch(assetUrl('data/tunnel-roads.json')).then(r => r.json()).catch(() => [])]);
      R.traffic = createTrafficManager({ ...base, manifest: tr.length ? { ...manifest, mapRoads: manifest.mapRoads.concat(tr) } : manifest, sampleTerrainPair, st, onToast: toast, busLines: worldStatic.busLines, onRideChange: r => { getPerson().visible = !r && st.mode !== 'drive'; } });
      R.streetlights = createStreetlights({ ...base, zones, getPoles: () => window.__game.streetPoles?.items });
      setStreetProps(createAllStreetProps(base, window.__game));
      R.traffic.setBreakableLayers([window.__game.alleyPots, window.__game.boards]);
      R.busStops = createBusStops({ ...base, graph: R.traffic.graph, streetlights: R.streetlights });
      // 터널,지하차도 통과와 이름판, 진입로 땅 파기: 번들 밖 모듈(public/structs)
      import(/* @vite-ignore */ new URL('structs/tunnels.js', document.baseURI).href).then(m => (R.tunnels = m.createTunnels({ assetUrl, st, streamer, surfaceAt, traffic: R.traffic, teleport, velVec, toast, THREE, scene }))).catch(() => {});
      // 한강 선착장 부잔교와 한강버스,유람선 운항: 번들 밖 모듈(public/hanriver)
      import(/* @vite-ignore */ new URL('hanriver/han-water.js', document.baseURI).href).then(m => (R.hw = m.createHanWater({ THREE, scene, assetUrl }))).catch(() => {});
      return R.traffic;
    },
    weather: async () => { const { createWeatherSystem } = await appExt('weather'); return (R.weather = createWeatherSystem({ scene, origin: O, streamer, onToast: toast, autoFetch: true })); },
    subway: async () => {
      const [, stationsRaw] = await Promise.all([loadSubwayMeta(), getSubway()]);
      R.subway = createSubwaySystem({ scene, origin: O, heightAt, sampleTerrainPair, mapRoads: manifest.mapRoads, streamer, onTeleport: (x, z) => teleport(x, z), onToast: toast, stationsRaw });
      mergeSubwayStations(R.subway.stations); return R.subway;
    },
    quests: async () => {
      const { loadQuestMeta, setPhotoSpots, createQuestManager } = await extMod('quests');
      await loadQuestMeta(); setPhotoSpots(worldStatic.photoSpots, worldStatic.questStatic);
      return (R.quests = createQuestManager({ scene, manifest, st, fleet, traffic, zones, online: getOnline(), env, heightAt, assetUrl, teleport, onToast: toast, getRoofProgress, renderNow: () => renderer.render(scene, camera), renderer }));
    },
    mobile: async () => (R.mobile = (await extMod('mobile')).createMobileTouch({
      renderer, sun, env, st, keys, vehicles: fleet, subway, map,
      quests: { togglePanel: () => quests.toggle(), toggle: () => quests.toggle() },
      avatar: { toggleModal: () => avatar.toggleWardrobe(true), openModal: () => avatar.toggleWardrobe(true), setShadowCast: v => avatar.setShadowCast(v) },
      onToggleCar: () => toggleCar(), onActionG: triggerActionG, onToast: toast,
    })),
    rooftops: async () => {
      R.rooftops = createRooftopProps(base); R.mountainDecks = createMountainDecks(base);
      await Promise.all([R.rooftops.readyPromise, R.mountainDecks.readyPromise]);
      R.rooftops.update(1, st.pos, env.tod); R.mountainDecks.update(1, st.pos, env.tod); return R.rooftops;
    },
    racing: async () => { const { loadRacingMeta, createRacingManager } = await extMod('racing'); await loadRacingMeta(); return (R.racing = createRacingManager({ scene, st, env, streamer, heightAt, surfaceAt, ensureFleet, setMode, teleport, assetUrl, onToast: toast })); },
    zones: async () => {
      const { createZoneManager } = await appExt('zones');
      R.zones = createZoneManager(scene, manifest.zones, (c, n, t) => { const b = document.body.classList; b.toggle('zl', n < t); clearTimeout(R.zlT); R.zlT = setTimeout(() => b.remove('zl'), 2e4); } /* 캠퍼스 불러오기는 알림 대신 위치판의 작은 돌림표 (6차) */, { origin: O, coll, isCutaway: () => !!env?.cutaway, addTrees: streamer.addTrees });
      await R.zones.ready; R.zones.update(st.pos); return R.zones;
    },
    npc: async () => {
      R.npc = (await extMod('npc')).createNpcManager(scene, camera, detectSeoulDistrictStrict, manifest, heightAt, coverAt, streamer, coll, st, env, weather, isLow, toast);
      await R.npc.readyPromise; return R.npc;
    },
    search: () => (R.search = createSearchManager({ manifest, st, teleport: safeTeleport, onToast: toast, bridges, map, streamer })),
    community: async () => (R.community = (await extMod('community')).createCommunityManager({ manifest, st, streamer, map, teleport: safeTeleport, onToast: toast })),
    async shot(lat, lon, heading = 0, eye = 2.2, pitch = 0, fov = 75, snap = 20) {
      let [x, z] = toXZ(lat, lon);
      if (st.mode === 'drive') setMode('walk');
      fleet.stowParachute(true);
      x = Mn(WB.x1 - 5, Mx(WB.x0 + 5, x)); z = Mn(WB.z1 - 5, Mx(WB.z0 + 5, z));
      if (Mh(x - st.pos.x, z - st.pos.z) > 1800) streamer.preempt(x, z);
      st.pos.set(x, heightAt(x, z), z); st.vy = 0; st.flyVel.set(0, 0, 0); velVec.set(0, 0, 0); getPerson().position.copy(st.pos);
      await streamer.ensureInitial(x, z);
      if (snap) { const r = streamer.nearestRoad(x, z, snap); if (r) { x = r.x; z = r.z; } }
      await teleport(x, z);
      const ph = { x, z, h: heading * PI / 180, eye, p: pitch * PI / 180 }, syncS = () => { updateCamera(1 / 60); landmarks.update(st.pos, camera, clock.elapsedTime); zeroHitch.updateLabels(labels, camera, true); };
      setPhoto(ph);
      if (Ma(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
      getPerson().visible = false; updateCamera(1 / 60); await R.landmarks?.ensureNear?.(st.pos);
      syncS(); updateHud(1); map.drawMini(st, camera, true);
      let movedOut = 0;
      if (shotBlocked(x, z, eye) || (snap && !shotClear(x, z, eye, ph.h, ph.p, fov))) {
        let free = null;
        for (let r = 2; r <= 60 && !free; r += 2) for (let i = 0, n = Mx(8, Mr(r * 1.6)); i < n; i++) {
          const a = i / n * PI * 2, px = x + Mc(a) * r, pz = z + Ms(a) * r;
          if (!shotBlocked(px, pz, eye) && shotClear(px, pz, eye, ph.h, ph.p, fov)) { free = { x: px, z: pz }; break; }
        }
        if (free) { movedOut = Mr(Mh(free.x - x, free.z - z)); x = ph.x = free.x; z = ph.z = free.z; await teleport(x, z); syncS(); }
      }
      let settled = 0;
      for (const t0 = performance.now(); settled < 2 && performance.now() - t0 < 8e3;) {
        streamer.update(st.pos, null, true, camera); streamer.flushCommits(0);
        const sp = getStreetProps();
        for (let i = 30; i--; await 0) for (const p of sp) p.update(.05, st.pos);
        R.rooftops?.update(.05, st.pos, env.tod); R.mountainDecks?.update(.05, st.pos, env.tod);
        const s = streamer.stats(), zs = s.zeroHitch;
        settled = s.inFlight + s.queued + s.commitQueueLen + zs.signQueue + zs.pendingDisposals + zs.signFetching + (R.rooftops?.busy || 0) + sp.some(p => p.busy) ? 0 : settled + 1;
        if (settled < 2) await new Promise(r => setTimeout(r, 50));
      }
      return { x: Mr(x), z: Mr(z), ground: +heightAt(x, z).toFixed(1), insideBuilding: shotBlocked(x, z, eye), movedOut, settled: settled > 1 };
    },
  };
}
