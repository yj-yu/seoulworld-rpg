// 번들 밖으로 옮긴 큰 기능(public/app-ext: 구역 로더 zones, 날씨 weather, 차량,항공 플릿 fleet + fleet-aircraft,fleet-damage,fleet-wheels; 번들 줄이기 2026-12-13).
// 게임은 src/lazy-entry.js 가 URL로 불러 make(APP_DEPS[n]()) 을 부르고, src/weather.js, src/zones.js, src/fleet/index.js 는 node 용으로 같은 make 를 불러 같은 이름을 내보냄.
// 확인: (1) src 파일이 옮기기 전과 같은 이름을 내보냄, (2) 공개 모듈이 __lib 에서 꺼내는 이름을 lazy-entry APP_DEPS 가 모두 넘기고, 같은 이름은 src 파일과 같은 곳에서 가져옴,
// (3) 게임 쪽(src)에서 옮긴 파일을 정적으로 가져오는 곳이 없음(번들에 다시 들어가지 않게), (4) 공개 모듈은 서로만 가져옴(번들 경로 없음)
// Run: node tests/app-ext-modules.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rd = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const MODS = { zones: 'src/zones.js', weather: 'src/weather.js', fleet: 'src/fleet/index.js' };
// 옮기기 전 내보내던 이름(origin/main 0b9a7e924 기준)
const BEFORE = {
  zones: ['createZoneManager'],
  weather: ['DUST_BAD', 'WEATHER_LABELS', 'WEATHER_MODES', 'createWeatherSystem', 'dustBad', 'liveMode', 'normalTempC'],
  fleet: ['FLEET_ORDER', 'FleetSpecs', 'createFleetManager', 'loadFleetFull', 'loadFleetPack', 'setFleetSpecs'],
};

// 1. 같은 이름(실제로 불러 봄: 공개 모듈의 make 가 node 에서도 돌아감)
globalThis.document ??= { createElement: () => ({ getContext: () => null, style: {} }), body: { appendChild() {} }, head: { appendChild() {} } };
for (const [n, p] of Object.entries(MODS)) {
  const m = await import('../' + p);
  assert.deepEqual(Object.keys(m).sort(), BEFORE[n], n + ' exports');
  for (const k of BEFORE[n]) assert.ok(m[k] !== undefined, `${n}.${k} defined`);
}
const W = await import('../src/weather.js');
assert.deepEqual(W.WEATHER_MODES, ['clear', 'haze', 'rain', 'snow', 'wind']); assert.equal(W.dustBad({ pm25: 40 }), true);

// 2. 의존성: 공개 모듈이 꺼내는 이름 = lazy-entry APP_DEPS 의 이름(fleet 은 aircraft,damage 몫까지)
const le = rd('src/lazy-entry.js');
const appDeps = n => { const m = le.match(new RegExp(`^  ${n}: \\(\\) => \\(\\{ ([^}]+) \\}\\),?$`, 'm')); assert.ok(m, 'APP_DEPS.' + n); return new Set(m[1].split(',').map(s => s.trim().split(':')[0].trim())); };
const libNames = f => { const m = rd(f).match(/^const \{ ([^}]+) \} = __lib;$/m); return m ? m[1].split(',').map(s => s.trim().split(':')[0].trim()) : []; };
const need = { zones: libNames('public/app-ext/zones.js'), weather: libNames('public/app-ext/weather.js'),
  fleet: [...libNames('public/app-ext/fleet.js'), ...libNames('public/app-ext/fleet-aircraft.js'), ...libNames('public/app-ext/fleet-damage.js')] };
for (const n of Object.keys(MODS)) {
  const have = appDeps(n);
  for (const k of need[n]) assert.ok(have.has(k), `lazy-entry APP_DEPS.${n} gives ${k}`);
  // src 파일도 같은 이름을 넘김
  const shim = rd(MODS[n]).match(/make\(\{ ([^}]+) \}\)/)[1].split(',').map(s => s.trim().split(':')[0].trim());
  for (const k of need[n]) assert.ok(shim.includes(k), `${MODS[n]} gives ${k}`);
}
// 같은 이름은 같은 곳에서: lazy-entry 의 heightAt 은 streamer.js 것(createLazy 안의 heightAt 이 아님)
assert.ok(le.includes('heightAt as sHeightAt') && le.includes('heightAt: sHeightAt, sampleTri, assetUrl, bounds, nightUniform'));
assert.ok(/import \{[^}]*\bassetUrl\b[^}]*\} from '\.\/streamer\.js'/.test(le) && rd('src/zones.js').includes("import { heightAt, sampleTri, assetUrl, bounds, nightUniform } from './streamer.js';"));
// APP_DEPS 는 모듈 범위(createLazy 밖)
assert.ok(le.indexOf('const APP_DEPS') < le.indexOf('export function createLazy'));

// 3. 게임 쪽에서 옮긴 파일을 가져오지 않음
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]);
const moved = new Set([...Object.values(MODS), 'src/fleet/aircraft.js', 'src/fleet/damage.js', 'src/fleet/wheels.js']);
for (const f of walk('src').filter(f => f.endsWith('.js'))) {
  if (Object.values(MODS).includes(f)) continue;
  for (const [, spec] of fs.readFileSync(f, 'utf8').matchAll(/(?:from|import\()\s*'(\.{1,2}\/[^']+)'/g)) {
    const to = new URL(spec, new URL('file:///' + f)).pathname.slice(1);
    assert.ok(!moved.has(to), `${f} imports ${to}`);
  }
}
for (const f of ['src/fleet/aircraft.js', 'src/fleet/damage.js', 'src/fleet/wheels.js']) assert.ok(!fs.existsSync(f), f + ' moved');

// 4. 공개 모듈은 서로만 가져옴
for (const f of walk('public/app-ext')) {
  const imps = [...rd(f).matchAll(/^import .* from '([^']+)';$/gm)].map(m => m[1]);
  assert.ok(imps.every(p => /^\.\/fleet-(wheels|aircraft|damage)\.js$/.test(p)), f + ' imports ' + imps);
  assert.ok(!/[\u00b7\u2013\u2014]/.test(rd(f)));
}

console.log('[PASS] app-ext modules: zones, weather and fleet (with aircraft, damage, wheels) live out of the bundle in public/app-ext; src files keep the same exports through the same make, lazy-entry APP_DEPS gives every name the modules take (streamer heightAt, not the createLazy one), nothing in src imports the moved files, public modules import only each other');
process.exit(0);
