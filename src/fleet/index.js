// 본체는 번들 밖 public/app-ext/fleet.js (비행기,헬기,낙하산 fleet-aircraft.js, 파손 fleet-damage.js, 바퀴 fleet-wheels.js) (번들 줄이기 2026-12-13): 게임은 src/lazy-entry.js 가 URL로 불러 make(의존성)을 부른다.
// 이 파일은 node 테스트,스크립트가 예전처럼 여기서 같은 이름을 가져가도록 같은 make 를 불러 내보낸다(게임 번들에는 안 들어감)
import * as THREE from '../three-ns.js';
import { FleetSpecs, FLEET_ORDER, setFleetSpecs } from './specs.js';
import { steerRoad } from './handling.js';
import { fleetBrake, fleetNight } from './exterior.js';
import * as FleetModels from './models.js';
import { disposeObject3D } from '../zero-hitch.js';
import { getSh, axes, fmt, makeGeo } from '../streamer.js';
import { lifeText } from '../traffic/street-life.js';
import make from '../../public/app-ext/fleet.js';
export { FleetSpecs, FLEET_ORDER, setFleetSpecs };
export { loadFleetPack, loadFleetFull } from './models.js';
export const { createFleetManager } = make({ THREE, FleetSpecs, FLEET_ORDER, setFleetSpecs, steerRoad, fleetBrake, fleetNight, FleetModels, getFleetMeta: FleetModels.getFleetMeta, disposeObject3D, getSh, axes, fmt, makeGeo, lifeText });
