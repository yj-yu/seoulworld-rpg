// 실황 날씨가 플레이어가 있는 곳을 따라가는지 (src/weather.js): 전에는 어디에 있든 서울 시청 한 점의 실황이었다.
//  1. 처음 받은 뒤 부산으로 옮기면(25 km 넘게) 부산 격자(0.1도)로 다시 받는다, 가까이서 15분 안에는 다시 받지 않는다;
//  2. 부산이 비면 비, 맑으면 맑음 (서울 날씨가 아님), 기온과 바람도 그곳 값;
//  3. 다른 모듈이나 플레이어가 날씨를 바꿔 두었으면 실황이 덮지 않는다;
//  4. WMO 코드 -> 모드, 문구에 서울 이름이 남지 않음.
// Run: node tests/weather-live-local.mjs
import assert from 'node:assert/strict';
import * as THREE from '../src/three-ns.js';
import { createWeatherSystem, liveMode, dustBad, WEATHER_LABELS } from '../src/weather.js';

globalThis.document ??= { createElement: () => ({ width: 64, height: 64, getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }) };
const O = { lat: 37.5665, lon: 126.978, kx: 88200, kz: 111000 };
const at = (la, lo) => new THREE.Vector3((lo - O.lon) * O.kx, 0, (O.lat - la) * O.kz);
const calls = [], NOW = { v: { rain: 0, snowfall: 0, weather_code: 0, temperature_2m: 3, wind_speed_10m: 2, wind_direction_10m: 0 } };
const AIR = { v: { pm2_5: 12, pm10: 30 } };
globalThis.fetch = async url => { if (/air-quality/.test(url)) return { ok: true, json: async () => ({ current: AIR.v }) }; calls.push(String(url)); return { ok: true, json: async () => ({ current: NOW.v }) }; };
const flush = () => new Promise(r => setTimeout(r, 0));

const scene = new THREE.Scene();
const W = createWeatherSystem({ scene, origin: O, autoFetch: true });
await flush();
assert.equal(calls.length, 1); assert.match(calls[0], /latitude=37\.6&longitude=127/);
// 부산 서면, 비
NOW.v = { rain: 1.2, snowfall: 0, weather_code: 61, temperature_2m: 9.4, wind_speed_10m: 4, wind_direction_10m: 200 };
const busan = at(35.1577, 129.0596);
W.update(0.016, busan, 'noon'); await flush();
assert.equal(calls.length, 2); assert.match(calls[1], /latitude=35\.2&longitude=129\.1/);
assert.equal(W.mode, 'rain'); assert.equal(W.liveData.tempC, 9.4); assert.ok(W.liveData.live);
// 같은 곳, 바로 뒤: 다시 받지 않음
for (let i = 0; i < 30; i++) W.update(0.016, busan, 'noon');
await flush(); assert.equal(calls.length, 2);
// 2 km 옮겨도 그대로
W.update(0.016, at(35.17, 129.07), 'noon'); await flush(); assert.equal(calls.length, 2);
console.log('ok 1, 2: 부산으로 옮기면 부산 실황, 가까이서는 다시 받지 않음');

// 플레이어가 눈으로 바꿔 둠 -> 제주로 가서 맑음을 받아도 눈 그대로, 기온은 제주 값
W.setWeather('snow', true);
NOW.v = { rain: 0, snowfall: 0, weather_code: 1, temperature_2m: 12, wind_speed_10m: 3, wind_direction_10m: 90 };
W.update(0.016, at(33.4996, 126.5312), 'noon'); await flush();
assert.equal(calls.length, 3); assert.match(calls[2], /latitude=33\.5&longitude=126\.5/);
assert.equal(W.mode, 'snow'); assert.equal(W.liveData.tempC, 12);
// 플레이어가 실황 모드로 돌려놓으면 다시 따라간다
W.setWeather('rain', true); W.liveTick(at(33.4996, 126.5312), true); await flush(); assert.equal(W.mode, 'clear');
console.log('ok 3: 바꿔 둔 날씨는 덮지 않음');

assert.equal(liveMode({ weather_code: 73 }), 'snow');
assert.equal(liveMode({ weather_code: 81 }), 'rain');
assert.equal(liveMode({ weather_code: 45 }), 'haze');
assert.equal(liveMode({ weather_code: 0, wind_speed_10m: 10 }), 'wind');
assert.equal(liveMode({ weather_code: 2 }), 'clear');
for (const k in WEATHER_LABELS) assert.ok(!/서울/.test(WEATHER_LABELS[k]), k);
// 미세먼지 나쁨 이상이면 맑은 날도 haze, 값은 liveData에
assert.equal(W.liveData.pm25, 12);
AIR.v = { pm2_5: 48, pm10: 70 }; W.liveTick(at(35.87, 128.6), true); await flush(); await flush();
assert.equal(W.mode, 'haze'); assert.equal(W.liveData.pm25, 48);
assert.ok(dustBad({ pm25: 36 }) && dustBad({ pm10: 81 }) && !dustBad({ pm25: 35, pm10: 80 }) && !dustBad(null));
assert.equal(liveMode({ weather_code: 61, rain: 1 }, 61, 0, { pm25: 90 }), 'rain', 'rain wins over dust');
console.log('ok 5: 미세먼지 나쁨 -> haze');
// 놀이용 날씨(지역 특보, 계절 연출)는 실황이 있으면 하늘을 덮지 않는다
const { readFileSync } = await import('node:fs');
assert.match(readFileSync(new URL('../public/news/news.js', import.meta.url), 'utf8'), /if \(W\.liveData\?\.live\) \{ if \(wxApplied\)/);
assert.match(readFileSync(new URL('../public/journey/city-discovery.js', import.meta.url), 'utf8'), /if \(G\?\.weather\?\.liveData\?\.live\) \{ if \(season\.active\) season\.release/);
// main.upFog resets these distances every frame. THREE.Fog mixes with smoothstep in view depth.
const { todPresets } = JSON.parse(readFileSync(new URL('../public/data/world-static.json', import.meta.url)));
const noon = todPresets.find(p => p.id === 'noon');
const frame = (p = noon, altitude = 0) => {
  scene.fog = new THREE.Fog(p.fogColor, p.fogNear + altitude * 2.5, p.fogFar + altitude * 6);
  W.update(1 / 60, null, p.id);
  return scene.fog;
};
const contrast = (fog, depth) => 1 - THREE.MathUtils.smoothstep(depth, fog.near, fog.far);
for (const p of todPresets) for (const altitude of [0, 800]) {
  const dust = frame(p, altitude);
  const clear = new THREE.Fog(p.fogColor, p.fogNear + altitude * 2.5, p.fogFar + altitude * 6);
  assert.equal(dust.color.getHex(), p.fogColor);
  assert.ok(dust.far < clear.far && dust.far >= clear.far * .96);
  for (const depth of [300, 2000, 4000, 6000, 8000]) {
    assert.ok(contrast(dust, depth) >= contrast(clear, depth) - .03, p.id + ' ridge at ' + depth);
  }
}
const dusty = frame();
const farBefore = dusty.far;
for (let i = 0; i < 120; i++) W.update(1 / 60);
assert.equal(dusty.far, farBefore);
assert.equal(dusty.color.getHex(), noon.fogColor);
assert.ok(contrast(dusty, 6000) > .3, '6 km ridge remains visible in midday dust');
for (const [code, mode, far] of [[45, 'haze', 4600], [48, 'haze', 4600], [61, 'rain', 3400], [73, 'snow', 2900]]) {
  NOW.v.weather_code = code;
  await W.liveTick(at(35.87, 128.6), true);
  assert.equal(W.mode, mode);
  assert.equal(frame().far, far);
  assert.equal(contrast(frame(), 6000), 0);
  assert.equal(W.liveData.pm25, 48);
}
NOW.v.weather_code = 0;
AIR.v = { pm2_5: 12, pm10: 151 };
await W.liveTick(at(35.87, 128.6), true);
assert.equal(W.liveData.pm10, 151);
assert.equal(frame().far, dusty.far);
const { createSeasonFx } = await import('../public/journey/season-core.js');
const season = createSeasonFx();
W.setWeather('clear', true);
season.step('부산', 7, 'morning', W);
assert.equal(frame().far, 4600);
season.step('대구', 7, 'noon', W);
assert.equal(frame().far, dusty.far);
season.release(W);
assert.equal(frame().far, noon.fogFar);
console.log('ok 6: dust preserves ridge contrast, rain, snow and sea fog retain distinct ranges');
W.dispose();
console.log('ok 4: 코드 -> 모드, 문구');
