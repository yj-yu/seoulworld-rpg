// 본체는 번들 밖 public/app-ext/zones.js (번들 줄이기 2026-12-13): 게임은 src/lazy-entry.js 가 URL로 불러 make(의존성)을 부른다.
// 이 파일은 node 테스트,스크립트가 예전처럼 여기서 같은 이름을 가져가도록 같은 make 를 불러 내보낸다(게임 번들에는 안 들어감)
import * as THREE from './three-ns.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt, sampleTri, assetUrl, bounds, nightUniform } from './streamer.js';
import { disposeObject3D, warmObj, dropCpu } from './zero-hitch.js';
import { loadGlbGeometries } from './glb-lite.js';
import earcut from './earcut.js';
import make from '../public/app-ext/zones.js';
export const { createZoneManager } = make({ THREE, mergeGeometries, heightAt, sampleTri, assetUrl, bounds, nightUniform, disposeObject3D, warmObj, dropCpu, loadGlbGeometries, earcut });
