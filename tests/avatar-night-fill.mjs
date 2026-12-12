// 밤 아바타 채움빛(public/avatar/avatar.js NIGHT_FILL, avatarNight): 가까운 시민(npc-avatars.js 가 플레이어와 같은 아바타 makeDouble 로 그림)과
// 플레이어는 MeshToonMaterial 이라 환경광을 안 받아 밤에 새까만 실루엣이었다(gpu-a 1213-w 5번, 센텀시티 19시). 밤이면 재질 색 x NIGHT_FILL 을
// emissive 로(무늬가 있으면 emissiveMap = 같은 무늬), 노을 .35, 낮 0. 새 재질,셰이더 문자열 없음, 값만 바뀌어 다시 컴파일 없음.
// 실제 아바타 매니저와 GLB 로(DOM, 파일, GPU 만 흉내), 그리고 three 의 툰 셰이더 식으로 밤 밝기를 대충 견줌
// Run: node tests/avatar-night-fill.mjs
import * as THREE from 'three';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { citizenAvatar } from '../public/npc/citizen-avatar.js';
import { setNpcTemplates } from '../public/npc/core.js';
import { ARCH } from '../public/avatar/look.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeGeo, getSh, lruG } from '../src/streamer.js';

const data = path => JSON.parse(fs.readFileSync(new URL('../public/data/' + path, import.meta.url)));
setNpcTemplates(data('npc/templates.json'));
const ui = data('world-static.json').avatarUi;
const element = () => ({ style: {}, classList: { toggle() {} }, querySelector: element, remove() {}, appendChild() {}, addEventListener() {} });
globalThis.document = { getElementById: element, body: element(), head: element(), createElement: element };
const read = p => fs.readFileSync(new URL('../public/' + p, import.meta.url));
globalThis.fetch = async p => new Response(read(p));
class FileLoader extends GLTFLoader {
  async loadAsync(p) { const b = read(p); return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ''); }
}
globalThis.__koopLib = { THREE, GLTFLoader: FileLoader, lruG, getSh, makeGeo, ldJ: () => null, mkEl: element };
const AV = await import('../public/avatar/avatar.js');
const { NIGHT_FILL, avatarNight, todNightK, avatarNightMats } = AV;
await AV.loadAvatarMeta();
AV.setAvatarUi(ui);

// 1. 세기: npc.js 거리 시민 uN 과 같은 값(밤 1, 노을 .35, 낮,아침 0)
assert.deepEqual(['night', 'sunset', 'noon', 'morning', undefined].map(todNightK), [1, .35, 0, 0, 0]);
// 거리 시민 셰이더 밤 자체광보다 커야 함(툰은 환경광 몫이 없음)
const crowd = data('npc/templates.json').ui.gl.find(p => p[1].includes('totalEmissiveRadiance') && p[1].includes('*uN'));
const cf = crowd[1].match(/vec3\(([^)]+)\)\*uN/)[1].split(',').map(Number);
NIGHT_FILL.forEach((v, i) => assert.ok(v > cf[i] && v < .5, 'night fill above the crowd glow, below a lamp'));

// 2. 실제 아바타: 낮, 밤, 다시 낮
const skins = { casual: new THREE.Group() }, mgr = AV.createAvatarManager({ st: {}, skins });
assert.ok(await mgr.ensureReady());
globalThis.__game = { env: { tod: 'noon' } };
const doubles = [];
for (const arch of Object.keys(ARCH).slice(0, 4)) {
  const n = { uuid: 'night-' + arch, age: arch.includes('child') ? 9 : 40, sex: arch.startsWith('f') ? '여자' : '남자' };
  doubles.push(await mgr.makeDouble(citizenAvatar(n, arch), { real: 1 }));
}
const mats = d => { const out = new Set(); d.obj.traverse(o => { if (o.isMesh) [].concat(o.material).forEach(m => m && out.add(m)); }); return [...out]; };
const toon = doubles.flatMap(mats).filter(m => m.isMeshToonMaterial && !m.vertexColors && m.visible !== false);
assert.ok(toon.length >= 8, 'toon materials ' + toon.length);
assert.ok(toon.every(m => avatarNightMats().has(m)), 'every coloured toon material registered (toonOf, paintFor, face clones)');
const dark = m => m.emissive.r + m.emissive.g + m.emissive.b;
doubles[0].step(.02, 0); assert.ok(toon.every(m => dark(m) === 0), 'no glow by day');
// 밤: 첫 걸음에서 켜짐, 색을 따름
globalThis.__game.env.tod = 'night'; doubles[0].step(.02, 0);
for (const m of toon) for (const [c, i] of [['r', 0], ['g', 1], ['b', 2]]) assert.ok(Math.abs(m.emissive[c] - m.color[c] * NIGHT_FILL[i]) < 1e-6, m.name);
// 무늬 있는 재질은 emissiveMap 이 같은 무늬
for (const m of toon) if (m.map) assert.equal(m.emissiveMap, m.map);
// 정점색 재질은 그대로
for (const m of doubles.flatMap(mats)) if (m.vertexColors) assert.ok(!avatarNightMats().has(m));
// 프로그램이 바뀌지 않게: 무늬,emissiveMap 은 낮에도 이미 붙어 있음(밤엔 값만)
const ver = toon.map(m => m.version);
globalThis.__game.env.tod = 'sunset'; mgr.update(.02, { mode: 'walk' }, null, null);
assert.deepEqual(toon.map(m => m.version), ver, 'no recompile when the hour changes');
for (const m of toon) assert.ok(Math.abs(m.emissive.r - m.color.r * NIGHT_FILL[0] * .35) < 1e-6);
// 밤에 새로 만든 몸도 바로 밤빛(옷 색을 바꾼 새 복제 재질 포함)
globalThis.__game.env.tod = 'night'; avatarNight(1);
const late = await mgr.makeDouble(citizenAvatar({ uuid: 'night-late', age: 30, sex: '여자' }, Object.keys(ARCH)[5]), { real: 1 });
const lt = mats(late).filter(m => m.isMeshToonMaterial && !m.vertexColors);
assert.ok(lt.length && lt.every(m => dark(m) > 0 || m.color.r + m.color.g + m.color.b === 0), 'new bodies glow at night');
// 버린 재질은 목록에서 빠짐
const n0 = avatarNightMats().size, m0 = [...avatarNightMats()][0]; m0.dispose(); assert.equal(avatarNightMats().size, n0 - 1);
globalThis.__game.env.tod = 'noon'; late.step(.02, 0); assert.ok(lt.every(m => dark(m) === 0), 'off again by day');

// 3. 밤 밝기 어림(three r187 툰 식, 노출 전 선형): 달을 등진 쪽(툰 그늘 84/255), 밤 프리셋 반구광 + 달빛, 옷 반사율 .25
const night = data('world-static.json').todPresets.find(p => p.id === 'night'), lin = h => new THREE.Color(h);
const hemi = lin(night.hemiSky).lerp(lin(night.hemiGround), .5).multiplyScalar(night.hemiInt), moon = lin(night.sunColor).multiplyScalar(night.sunInt);
const a = .25, before = a / Math.PI * (hemi.g + moon.g * 84 / 255), after = before + a * NIGHT_FILL[1];
const ground = lin(night.groundFill).g;
assert.ok(before < ground * .6, `before: cloth ${before.toFixed(3)} well under the unlit ground fill ${ground.toFixed(3)} (silhouette)`);
assert.ok(after > ground, `after: cloth ${after.toFixed(3)} above the ground fill ${ground.toFixed(3)}`);
for (const d of doubles) d.dispose(); late.dispose();

console.log(`[PASS] avatar night fill: toon avatar materials (player and near citizens) get colour x [${NIGHT_FILL}] as emissive at night (.35 at sunset, 0 by day), textured ones with the same map as emissiveMap, vertex-coloured ones left out; no recompile on hour change, new bodies glow at night, disposed materials leave the list; a dark side cloth goes from ${before.toFixed(3)} to ${after.toFixed(3)} against a ground fill of ${ground.toFixed(3)}`);
process.exit(0);
