// S-Map 환경 컨트롤러: 시간대, 건물 투명화, 화질, F3 Zero-GC 성능 계측
import * as THREE from './three-ns.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { presetSun, nightMoon } from './sun-pos.js';

let TOD_PRESETS = [], SKY_FRAG = '';
export const setTodPresets = l => (TOD_PRESETS = Array.isArray(l) ? l : []);
export const setSkyFrag = s => { if (s) SKY_FRAG = s; };

const QO = ['high', 'med', 'low', 'ultra'], QL = { high: '고화질', med: '중화질', low: '저화질', ultra: '최고화질' };
const G = {
  noon: [0, 2.46, 0xb8d9ff, 0, .64, .28, 0xc0d4e8, 0, 0, .08],
  sunset: [0xff9b52, 2.65, 0x8d9ec8, 0x6c6066, .9, .44, 0xc69d8e, .5, .004, .22],
  night: [0, .72, 0, 0, .76, .58],
};

// 2초마다 한 번. 프레임별 통계 정렬이나 추가 렌더 없이 부하가 계속될 때만 화질 단계를 낮춘다.
export function adaptiveDpr(renderer) {
  let slow = 0, fast = 0, base = 0;
  return {
    set(ratio, automatic) {
      slow = fast = 0;
      const cap = automatic && base ? renderer.getPixelRatio() : Infinity;
      base = ratio > cap ? ratio : 0;
      if (ratio < cap) renderer.setPixelRatio(ratio);
    },
    sample(fps) {
      slow = fps > 0 && fps < 26 ? slow + 1 : 0;
      fast = fps >= 42 ? fast + 1 : 0;
      if (base && fast >= 5) { renderer.setPixelRatio(base); base = 0; }
      if (slow < 2) return false;
      slow = 0;
      const r = renderer.getPixelRatio();
      if (base || r <= .85) return true;
      base = r;
      renderer.setPixelRatio(Math.max(.85, r * .85));
      return false;
    },
  };
}

// 하늘만 고정한다. 시민의 일과와 실제 날씨는 계속 진행하고, 해제하면 가장 최근 자동 요청을 반영한다.
export function skyLock(presets, current, apply, offline) {
  let resume = -1;
  return {
    get pinnedTod() { return resume < 0 ? '' : presets[current()].id; },
    pinTod(id) {
      const i = presets.findIndex(p => p.id === id);
      if (i >= 0 && offline()) {
        if (resume < 0) resume = current();
        if (current() !== i) apply(i);
      } else if (resume >= 0) {
        const prev = resume; resume = -1;
        if (current() !== prev) apply(prev);
      }
    },
    applyTod(i, automatic = false) {
      if (resume < 0) return apply(i);
      if (automatic && presets[i]) resume = i;
      return presets[current()];
    },
  };
}

export function createEnvironment({ renderer, scene, camera, sky, sun, sunDir, hemi, streamer, overviewMaterial, landmarks = null, onToast, here = null }) {
  let qTok = 0, todIndex = 0, cutaway = false, qualityIdx = 0, envRT = null, disposed = false;
  const skyglow = { value: 0 }, hAmt = { value: .08 }, ovc = { value: 0 };
  Object.assign(sky.material.uniforms, { uCitySkyglow: skyglow, uHa: hAmt, uOvc: ovc });
  if (SKY_FRAG) sky.material.fragmentShader = 'uniform float uCitySkyglow,uHa,uOvc;\n' + sky.material.fragmentShader.replace('#include <tonemapping_fragment>', SKY_FRAG);
  sky.material.needsUpdate = true;
  const defMieG = sky.material.uniforms.mieDirectionalG.value;

  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(), envSky = new Sky();
  envSky.scale.setScalar(10);
  if (SKY_FRAG) { Object.assign(envSky.material.uniforms, { uCitySkyglow: { value: 0 }, uHa: { value: 0 }, uOvc: ovc }); envSky.material.fragmentShader = 'uniform float uCitySkyglow,uHa,uOvc;\n' + envSky.material.fragmentShader.replace('#include <tonemapping_fragment>', SKY_FRAG); }
  const envGroundMat = new THREE.MeshBasicMaterial({ color: 0x4e4c48, side: THREE.DoubleSide });
  const envGround = new THREE.Mesh(new THREE.PlaneGeometry(18, 18).rotateX(-Math.PI / 2), envGroundMat);
  envGround.position.y = -2;
  const envNightOp = { value: 0 };
  const envNightMat = new THREE.ShaderMaterial({
    uniforms: { uOp: envNightOp },
    vertexShader: 'varying vec3 vD;void main(){vD=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform float uOp;varying vec3 vD;void main(){vec3 d=normalize(vD);float h=exp(-5.5*abs(d.y)),az=atan(d.z,d.x),w=pow(.5+.5*sin(az*5.+1.1)*cos(az*3.-.7),4.),c=pow(.5+.5*cos(az*7.-.4)*sin(az*2.+.9),5.);vec3 s=mix(vec3(.07,.12,.25),vec3(.24,.20,.26),h)+vec3(1.15,.68,.32)*w*h*.95+vec3(.38,.62,1.)*c*h*.55+vec3(.95,.78,.58)*pow(max(0.,1.-abs(d.y-.28)*4.5),3.)*(.35+.65*w)*.45;gl_FragColor=vec4(s,uOp);}',
    transparent: true, side: THREE.DoubleSide, depthWrite: false,
  });
  const envNightDome = new THREE.Mesh(new THREE.SphereGeometry(4.2, 16, 12), envNightMat);
  envNightDome.visible = false;
  envScene.add(envSky, envGround, envNightDome);

  const d2r = THREE.MathUtils.degToRad;
  function applyTod(idx) {
    if (disposed) return TOD_PRESETS[todIndex];
    todIndex = ((idx % TOD_PRESETS.length) + TOD_PRESETS.length) % TOD_PRESETS.length;
    const p0 = TOD_PRESETS[todIndex], g = G[p0.id] || [], su = sky.material.uniforms, esu = envSky.material.uniforms;
    // 오늘 날짜와 플레이어 위치의 실제 해 방향 (src/sun-pos.js). 위치를 모르면 프리셋 값
    let ll = null; try { ll = here?.(); } catch { /* 아직 위치 없음 */ }
    // 밤에는 오늘 20:12의 달(src/sun-pos.js nightMoon): 떠 있으면 달빛이 그 방향에서, 밝기는 달의 밝은 비율 따라(그믐 0.4, 보름 1)
    const rs = ll && presetSun(p0.id, ll[0], ll[1], Date.now(), 90 - p0.phi), mn = ll && p0.id === 'night' ? nightMoon(ll[0], ll[1]) : null;
    const p = rs ? { ...p0, phi: rs.phi, theta: rs.theta } : mn ? { ...p0, lightPhi: mn.lightPhi ?? p0.lightPhi, lightTheta: mn.theta ?? p0.theta, moonK: mn.k } : p0;
    sunAt = { lat: ll?.[0], day: Math.floor((Date.now() + 9 * 36e5) / 864e5), real: !!(rs || mn), alt: rs?.alt, az: rs?.az, moon: mn };
    sunDir.setFromSphericalCoords(1, d2r(p.phi), d2r(p.theta));
    su.sunPosition.value.copy(sunDir);
    if (p.lightPhi !== undefined) sunDir.setFromSphericalCoords(1, d2r(p.lightPhi), d2r(p.lightTheta ?? p.theta));
    esu.sunPosition.value.copy(su.sunPosition.value);
    if (su.cloudCoverage) esu.cloudCoverage.value = su.cloudCoverage.value = ({ noon: .32, sunset: .42, night: .25, morning: .3 })[p.id] ?? .4;
    for (const [k, v] of [['turbidity', p.turbidity], ['rayleigh', p.rayleigh], ['mieCoefficient', g[8] || p.mie], ['mieDirectionalG', p.mieG ?? defMieG]]) esu[k].value = su[k].value = v;
    skyglow.value = +(p.nightFactor === 1);
    hAmt.value = g[9] || 0;
    envGroundMat.color.setHex(p.envGround);
    envNightDome.visible = p.nightFactor > .5;
    envNightOp.value = envNightDome.visible ? .88 * p.nightFactor : 0;

    envRT?.dispose();
    envRT = pmrem.fromScene(envScene, 0, .1, 100, { size: 128 });
    scene.environment = envRT.texture;
    scene.environmentIntensity = g[5] || p.envInt;
    renderer.toneMappingExposure = g[7] || p.exposure;
    scene.fog.color.setHex(g[6] || p.fogColor);
    scene.fog.near = p.fogNear; scene.fog.far = p.fogFar;
    hemi.color.setHex(g[2] || p.hemiSky);
    hemi.groundColor.setHex(g[3] || p.hemiGround);
    hemi.intensity = g[4] || p.hemiInt;
    sun.color.setHex(g[0] || p.sunColor);
    sun.intensity = g[1] || p.sunInt;
    if (p.moonK) sun.intensity *= p.moonK;
    // 낮 그림자 대비: 하늘광,환경광이 햇빛의 절반 가까이라 건물 그림자가 거의 안 보였다(그늘/양지 선형 휘도 약 0.65).
    // 해가 높을 때(고도 15~40도 이상)만 주변광을 줄이고 햇빛,노출을 올려 맑은 날 서울처럼 그늘이 또렷하게(약 0.35).
    // 아침,노을은 해가 낮아 길 전체가 그늘이라 그대로 둔다(줄이면 거리가 검게 가라앉음).
    const dk = (1 - (p.nightFactor || 0)) * Math.min(1, Math.max(0, (90 - (p.lightPhi ?? p.phi) - 15) / 25));
    // 반대로 낮은 해의 아침엔 길이 통째로 그늘이라 하늘 채움광을 1.6배로(그늘진 아스팔트가 검갈색으로 가라앉지 않게). 노을,밤 제외.
    const nf = p.nightFactor || 0, lk = nf < .3 ? 1 + .6 * (1 - dk) : nf < .6 ? 1.35 : 1; // 노을(nightFactor .3~.6): 그늘진 거리가 검갈색으로 가라앉아 1.35배
    hemi.intensity *= (1 - .45 * dk) * lk; scene.environmentIntensity *= (1 - .45 * dk) * lk;
    sun.intensity *= 1 + .1 * dk; renderer.toneMappingExposure *= 1 + .15 * dk;

    const gf = p.groundFill ?? 0;
    streamer?.setGroundFill?.(gf);
    overviewMaterial?.emissive.setHex(gf);
    const m = streamer?.mats;
    if (m) {
      const vf = p.vegetationFill ?? 0;
      for (const k of ['tree0', 'tree1', 'trunk']) m[k].emissive.setHex(vf);
      m.wall.emissiveIntensity = p.wallGlow; m.glass.emissiveIntensity = p.glassGlow; m.shop.emissiveIntensity = p.shopGlow;
      streamer.setSignGlow?.(p.shopGlow * 1.15);
    }
    curP = p; streamer?.setTod?.(p); landmarks?.setTod?.(p);
    const su2 = sky.material.uniforms;
    B = { sun: sun.intensity, hemi: hemi.intensity, env: scene.environmentIntensity, exp: renderer.toneMappingExposure, fog: scene.fog.color.clone(),
      cc: su2.cloudCoverage?.value ?? 0, cd: su2.cloudDensity?.value ?? 0, tb: su2.turbidity.value, rl: su2.rayleigh.value };
    envO = 0; if (ocv > 0) setOvercast(ocv, true);
    return p0;
  }
  // 날이 바뀌거나 위도가 0.3도(약 33 km) 넘게 바뀌면 해 방향을 다시 잡는다 (30초마다 확인)
  let sunAt = null, sunT = 0, curP = null;
  function sunCheck() {
    let ll = null; try { ll = here?.(); } catch { return; }
    if (!ll || !sunAt || !Number.isFinite(ll[0])) return;
    if (Math.floor((Date.now() + 9 * 36e5) / 864e5) !== sunAt.day || !Number.isFinite(sunAt.lat) || Math.abs(ll[0] - sunAt.lat) > .3) applyTod(todIndex);
  }

  // 비,눈 오는 날 흐린 하늘: 구름 덮개,탁도를 올리고 햇빛을 줄이고 하늘 채움광을 늘려 그림자를 지우고, 안개를 같은 밝기의 회색으로.
  // 반사(환경맵)도 회색 하늘로 다시 굽는다(젖은 도로가 맑은 하늘을 비추지 않게). 값은 applyTod가 잡은 기준(B)에서만 계산해 누적되지 않는다.
  let B = null, ocv = 0, envO = 0;
  const _fg = new THREE.Color();
  function setOvercast(o, force = false) {
    o = Math.min(1, Math.max(0, +o || 0));
    if (!B || disposed || (!force && Math.abs(o - ocv) < 2e-3 && (o !== 0 || ocv === 0))) return;
    ocv = o; ovc.value = o;
    const su = sky.material.uniforms, esu = envSky.material.uniforms, mx = (a, b) => a + (b - a) * o;
    for (const u of [su, esu]) {
      if (u.cloudCoverage) u.cloudCoverage.value = mx(B.cc, .93);
      if (u.cloudDensity) u.cloudDensity.value = mx(B.cd, .9);
      u.turbidity.value = mx(B.tb, 12); u.rayleigh.value = mx(B.rl, .6);
    }
    sun.intensity = B.sun * (1 - .8 * o); hemi.intensity = B.hemi * (1 + .5 * o);
    scene.environmentIntensity = B.env * (1 + .6 * o); renderer.toneMappingExposure = B.exp * (1 - .12 * o);
    const l = B.fog.r * .3 + B.fog.g * .59 + B.fog.b * .11;
    scene.fog.color.copy(B.fog).lerp(_fg.setRGB(l, l * 1.01, l * 1.03), .75 * o);
    if (Math.abs(o - envO) > .2 || ((o === 0 || o === 1) && o !== envO)) {
      envO = o; envRT?.dispose(); envRT = pmrem.fromScene(envScene, 0, .1, 100, { size: 128 }); scene.environment = envRT.texture;
    }
  }

  function cycleTod() { const p = applyTod(todIndex + 1); onToast?.(p.label); return p; }

  function toggleCutaway(force) {
    cutaway = force != null ? !!force : !cutaway;
    const m = streamer?.mats;
    if (m) for (const [mat, op] of [[m.wall, .34], [m.glass, .34], [m.shop, .34], [streamer.hlod?.mat, .25]]) {
      if (!mat) continue;
      if (mat.transparent !== cutaway) { mat.transparent = cutaway; mat.needsUpdate = true; }
      mat.opacity = cutaway ? op : 1; mat.depthWrite = !cutaway;
    }
    landmarks?.setCutaway?.(cutaway);
    onToast?.(cutaway ? '🔍 S-Map 투명화 ON (도로,구조 투시)' : '🏢 S-Map 투명화 OFF');
    return cutaway;
  }

  const dpr = adaptiveDpr(renderer);
  function setQuality(level, automatic = false) {
    const idx = QO.indexOf(level); qualityIdx = idx >= 0 ? idx : 0;
    const q = QO[qualityIdx], sm = q === 'ultra' ? 4096 : q === 'high' ? 2048 : 1024;
    dpr.set(Math.min(window.devicePixelRatio || 1, [1.5, 1.15, .85, 2][qualityIdx]), automatic);
    // 그림자를 켜고 끄면 모든 재질의 셰이더가 바뀐다. 바뀐 셰이더를 먼저 비동기로 컴파일한 뒤 적용해 한 프레임에 수십 개를 컴파일하는 멈춤을 막는다.
    const sh = q !== 'low', tok = ++qTok, sw = v => { renderer.shadowMap.enabled = sun.castShadow = v; }, go = () => {
      if (tok !== qTok) return; sw(sh);
      if (sun.shadow.mapSize.width !== sm) { sun.shadow.mapSize.set(sm, sm); sun.shadow.map?.dispose(); sun.shadow.map = null; }
      streamer?.setQuality(q);
    };
    if (camera && sh !== renderer.shadowMap.enabled) { let p; sw(sh); try { p = renderer.compileAsync(scene, camera); } catch (e) {} sw(!sh); Promise.resolve(p).catch(() => {}).then(go); } else go();
    return q;
  }
  const cycleQuality = () => { const q = setQuality(QO[(qualityIdx + 1) % (window.__koopApp === 'desktop' ? 4 : 3)]); onToast?.(`⚙️ 화질: ${QL[q]}`); return q; };

  const BUF = 120, fts = new Float32Array(BUF), srt = new Float32Array(BUF), hudEl = document.getElementById('perf');
  let ftIdx = 0, ftCount = 0, perfVis = false, lastHud = 0;
  const P = { fps: 0, frameMs: 0, avgMs: 0, p95: 0, p99: 0, p99ms: 0, calls: 0, tris: 0, triangles: 0, geometries: 0, textures: 0, heapMB: 0, quality: 'high', tod: 'noon', cutaway: false, chunks: null };

  const togglePerf = () => ((perfVis = !perfVis), hudEl && (hudEl.style.display = perfVis ? 'block' : 'none'), perfVis);

  function computePct() {
    const n = ftCount; if (!n) return;
    let sum = 0; for (let i = 0; i < n; i++) sum += (srt[i] = fts[i]);
    srt.subarray(0, n).sort();
    const r = v => +v.toFixed(1), avg = sum / n, a = r(avg), p95 = r(srt[Math.min(n - 1, n * .95 | 0)]), p99 = r(srt[Math.min(n - 1, n * .99 | 0)]);
    Object.assign(P, { fps: avg > 0 ? Math.round(1e3 / avg) : 0, frameMs: a, avgMs: a, p95, p99, p99ms: p99 });
  }

  function refreshPerf() {
    const info = renderer.info.render, mem = renderer.info.memory;
    Object.assign(P, {
      calls: info.calls, tris: info.triangles, triangles: info.triangles, geometries: mem.geometries, textures: mem.textures,
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : 0,
      quality: QO[qualityIdx], tod: TOD_PRESETS[todIndex].id, cutaway, chunks: streamer ? streamer.stats() : null,
    });
    if (ftCount > 0) computePct();
    return P;
  }

  function recordFrame(dt) {
    fts[ftIdx] = dt * 1e3; ftIdx = (ftIdx + 1) % BUF; if (ftCount < BUF) ftCount++;
    if ((sunT += dt) > (sunAt && sunAt.lat == null ? 2 : 30)) { sunT = 0; sunCheck(); } // 시작 때 위치가 아직 없으면 2초마다
    const now = performance.now(); if (now - lastHud < 350) return;
    lastHud = now;
    if (perfVis && hudEl) {
      refreshPerf();
      const cs = P.chunks, zh = cs?.zeroHitch;
      hudEl.innerHTML = `<b>⚡ PERF (F3)</b>, ${QL[P.quality]}, ${P.tod}<br>FPS: <b>${P.fps}</b> (p95 ${P.p95}, p99 ${P.p99} ms)<br>Draw Calls: <b>${P.calls}</b> / 220 (목표 ≤120), Tris: ${(P.triangles / 1e3).toFixed(0)}k<br>`
        + (cs ? `Chunks: N:${cs.near} M:${cs.mid} / ${cs.totalChunks} (Q:${cs.queued}, C:${cs.commitQueueLen ?? 0}${zh ? ` ${zh.lastCommitMs}ms` : ''})<br>DEM: ${cs.terrainLoaded ?? 0}/${cs.terrainTotal ?? 0}, Streamed: ${(cs.bytesFetched / 1024).toFixed(0)} KB, HLOD: ${cs.hlodBlocks}<br>` : '')
        + `VRAM: geo=${P.geometries} tex=${P.textures}` + (P.heapMB ? `, Heap: ${P.heapMB} MB` : '');
    }
  }

  function dispose() {
    if (disposed) return; disposed = true;
    if (envRT) { if (scene.environment === envRT.texture) scene.environment = null; envRT.dispose(); envRT = null; }
    pmrem.dispose();
    envScene.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  }

  applyTod(0);
  const lock = skyLock(TOD_PRESETS, () => todIndex, applyTod, () => globalThis.__game?.online?.status().state === 'offline');
  return {
    applyTod: lock.applyTod, pinTod: lock.pinTod, get pinnedTod() { return lock.pinnedTod; },
    cycleTod, setOvercast, toggleCutaway, setQuality, cycleQuality, togglePerf, recordFrame, dispose,
    sampleFps: dpr.sample, get quality() { return QO[qualityIdx]; },
    syncLandmarks: () => { landmarks?.setTod?.(curP || TOD_PRESETS[todIndex]); landmarks?.setCutaway?.(cutaway); },
    get tod() { return TOD_PRESETS[todIndex].id; },
    get sun() { return sunAt; },
    get fogNear() { return TOD_PRESETS[todIndex].fogNear; },
    get fogFar() { return TOD_PRESETS[todIndex].fogFar; },
    get perf() { return refreshPerf(); },
    get cutaway() { return cutaway; },
  };
}
