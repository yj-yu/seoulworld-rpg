import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isWindowLit, WINDOW_LIGHT_RATES, windowBuildingSeed, windowUvOffset } from '../src/night-windows.js';

const shaders = JSON.parse(readFileSync(new URL('../public/data/streamer-shaders.json', import.meta.url), 'utf8'));
const worldStatic = JSON.parse(readFileSync(new URL('../public/data/world-static.json', import.meta.url), 'utf8'));
const getHook = (sec, name) => {
  const pair = shaders[sec]?.find(([k]) => k === name);
  assert.ok(pair, `missing ${sec}:${name}`);
  return pair[1];
};

// 1. Shader contract & hook preservation
for (const sec of ['px', 'wall', 'shop']) {
  const common = getHook(sec, 'common');
  const uNightPos = common.indexOf('uniform float uNight');
  const r11Pos = common.indexOf('float r11Lit(');
  assert.ok(uNightPos >= 0 && r11Pos > uNightPos, `${sec}:common must declare r11Lit after uniform float uNight`);
  assert.ok(common.includes('vec3 r11Col('), `${sec}:common must declare r11Col`);
}
const pxCol = getHook('px', 'color_fragment');
const pxEmis = getHook('px', 'emissivemap_fragment');
const wallCol = getHook('wall', 'color_fragment');
const wallEmis = getHook('wall', 'emissivemap_fragment');
const shopCol = getHook('shop', 'color_fragment');
const shopLights = getHook('shop', 'lights_fragment_maps');
const shopEmis = getHook('shop', 'emissivemap_fragment');

// t45Uv runtime rewrite targets in src/streamer.js
assert.ok(pxEmis.includes('t45Cell(vMapUv)'), 'px:emissivemap_fragment must keep t45Cell(vMapUv)');
assert.ok(pxEmis.includes('vMapUv.y>=512.'), 'px:emissivemap_fragment must keep vMapUv.y>=512. for BLDG-A60 rewrite');
assert.ok(pxEmis.includes('floor(vPxW.y/2.9)'), 'px:emissivemap_fragment must derive per-floor row for untagged apartment balconies');
assert.ok(wallCol.includes('t45Cell(vMapUv)'), 'wall:color_fragment must keep t45Cell(vMapUv)');
assert.ok(shopCol.includes('t45Cell(vMapUv)'), 'shop:color_fragment must keep t45Cell(vMapUv)');

// BLDG-A59 wall interior ceiling/sill/blind depth
assert.ok(wallEmis.includes('(.72+.5*wFu.y)') && wallEmis.includes('S(.18,.32,wFu.y)'), 'wall must preserve BLDG-A59 ceiling/sill gradient');
assert.ok(wallEmis.includes('step(1.-.55*fract(w2*7.1),wFu.y)'), 'wall must preserve BLDG-A59 randomized blinds');
assert.ok(wallEmis.includes('emissive.r*nSc*wLt'), 'wall must use scalar wallGlow * true linear multi-temp palette');

// BLDG-A61 shop glass reflection suppression & s1 texture preservation
assert.ok(shopLights.includes('radiance*=1.-.8*S(.5,1.,uNight)*shG;'), 'shop must preserve BLDG-A61 night glass reflection fix');
assert.ok(shopEmis.includes('sLum=dot(totalEmissiveRadiance,vec3(.3,.59,.11))'), 'shop must preserve s1 emissive texture mask');

// neutral low-iron steel-gray curtain-wall color_fragment preservation
assert.ok(pxCol.includes('glT=vec3(.105,.132,.162);skT=vec3(.40,.45,.51);'), 'px must preserve R12 neutral curtain-wall gs==0 tone');
assert.ok(pxCol.includes('glT=vec3(.084,.112,.148);skT=vec3(.36,.42,.50);'), 'px must preserve R12 neutral curtain-wall gs==4 tone');

// weather PBR & granite outcrop terrain preservation
assert.ok(wallCol.includes('uWet') && wallCol.includes('uSnow'), 'wall must preserve R15 uWet/uSnow');
assert.ok(shaders.terrain[1].includes('gAlt=S(65.,118.,vTrW.y)'), 'terrain must preserve R21 granite outcrop shader');

// 2. Exact GLSL mirror simulation of occupancy, clustering, color temperatures & sunset curve
const S = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const step = (e, x) => (x < e ? 0 : 1);
const fract = x => x - Math.floor(x);

function t45Sample(seed, bay, row) {
  let h = (Math.imul((seed + 1) | 0, 73856093) ^ Math.imul(bay | 0, 19349663) ^ Math.imul(row | 0, 83492791)) >>> 0;
  h = Math.imul((h ^ (h >>> 16)) >>> 0, 0x7feb352d) >>> 0;
  return (((h ^ (h >>> 15)) >>> 0) & 65535) / 65536;
}

const todMap = Object.fromEntries(worldStatic.todPresets.map(p => [p.id, p]));

function r11Lit(sd, bay, row, kind, todId) {
  const uN = todMap[todId].nightFactor;
  const ur = WINDOW_LIGHT_RATES[todId];
  if (uN < 0.16) return 0;
  const dsk = S(0.20, 0.92, uN), d2 = dsk * dsk, bH = t45Sample(sd, 0, -17);
  if (kind === 2) return step(t45Sample(sd, bay, row), ur[3] * mix(0.26, 1, d2));
  if (kind === 1) {
    const base = mix(ur[2], 0.24, S(0.7, 1, uN)) * (0.78 + 0.44 * bH) * mix(0.22, 1, d2);
    const fh = t45Sample(sd, -11, row), flM = fh < 0.26 ? 0.14 : fh < 0.66 ? 0.91 : 1.78;
    const p = clamp(base * flM, 0, 0.92);
    const sh = t45Sample(sd, Math.floor(bay / 3), row + 73), wh = t45Sample(sd, bay, row);
    return sh < p ? step(wh, 0.86) : step(wh, p * 0.22);
  }
  const base = (ur[0] + ur[1] * bH) * mix(0.28, 1, d2);
  const fh = t45Sample(sd, -7, row), p = clamp(base * (0.70 + 0.60 * fh), 0, 0.88);
  const uh = t45Sample(sd, bay >> 1, row + 41), wh = t45Sample(sd, bay, row);
  return uh < p ? step(wh, 0.82) : step(wh, p * 0.20);
}

function r11Col(sd, bay, row, kind, todId) {
  const uN = todMap[todId].nightFactor;
  const dw = S(0.40, 0.88, uN);
  const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
  if (kind === 1) {
    const ft = t45Sample(sd, -19, row), st = t45Sample(sd, Math.floor(bay / 3), row + 157);
    const ct = st < 0.68 ? ft : fract(ft + st * 0.73);
    const c = ct < 0.52 ? [0.90, 0.95, 1.0] : ct < 0.82 ? [1.0, 0.89, 0.70] : [1.0, 0.74, 0.44];
    return mix3([1.0, 0.86, 0.64], c, dw);
  }
  const th = t45Sample(sd, bay >> 1, row + 131), wt = t45Sample(sd, bay, row + 211), ct = wt < 0.72 ? th : fract(th + wt);
  const c = ct < 0.34 ? [0.92, 0.95, 1.0] : ct < 0.64 ? [1.0, 0.82, 0.56] : ct < 0.93 ? [1.0, 0.64, 0.30] : [0.68 * 0.62, 0.80 * 0.62, 1.0 * 0.62];
  return mix3([1.0, 0.80, 0.52], c, dw);
}

function measure(kind, todId) {
  const bRates = [], flSpreads = [];
  let sameAdj = 0, adjPairs = 0, totalLit = 0, totalCells = 0;
  for (let b = 0; b < 50; b++) {
    const sd = b * 37 + 13;
    let bLit = 0, bTot = 0;
    const fRates = [];
    for (let fl = 0; fl < 18; fl++) {
      let fLit = 0, prev = -1;
      for (let bay = 0; bay < 12; bay++) {
        const v = r11Lit(sd, bay, fl, kind, todId);
        bLit += v; fLit += v; bTot++; totalLit += v; totalCells++;
        if (prev >= 0) { adjPairs++; if (prev === v) sameAdj++; }
        prev = v;
      }
      fRates.push(fLit / 12);
    }
    bRates.push(bLit / bTot);
    flSpreads.push(Math.max(...fRates) - Math.min(...fRates));
  }
  const mean = arr => arr.reduce((a, c) => a + c, 0) / arr.length;
  return {
    mean: totalLit / totalCells,
    bMin: Math.min(...bRates),
    bMax: Math.max(...bRates),
    avgFloorSpread: mean(flSpreads),
    adjAgreement: sameAdj / adjPairs,
  };
}

// A. 0% daytime glow leak (noon & morning)
for (const tod of ['noon', 'morning']) {
  for (const kind of [0, 1, 2]) {
    const m = measure(kind, tod);
    assert.equal(m.mean, 0, `${tod} kind=${kind} must have 0% window glow leak`);
  }
}

// B. Restrained sunset activation curve
const sunRes = measure(0, 'sunset'), sunOff = measure(1, 'sunset'), sunShop = measure(2, 'sunset');
assert.ok(sunRes.mean >= 0.15 && sunRes.mean <= 0.30, `sunset res occupancy ${sunRes.mean} must be in 15-30%`);
assert.ok(sunOff.mean >= 0.15 && sunOff.mean <= 0.30, `sunset office occupancy ${sunOff.mean} must be in 15-30%`);
assert.ok(sunShop.mean >= 0.22 && sunShop.mean <= 0.42, `sunset shop occupancy ${sunShop.mean} must be restrained`);

// Sunset vs Night emissive intensity curve ratios
const nSun = todMap.sunset.nightFactor, nNight = todMap.night.nightFactor;
const pxGain = u => { const p = S(0.16, 0.95, u); return p * mix(0.34, 1, p); };
const wallGain = (u, g) => g * mix(0.38, 1, S(0.42, 0.92, u)) * step(0.16, u);
const shopGain = (u, g) => { const s = S(0.16, 0.94, u); return g * s * mix(0.42, 1.32, s * s); };
assert.equal(pxGain(0), 0, 'px noon intensity must be 0');
assert.equal(wallGain(0, todMap.noon.wallGlow), 0, 'wall noon intensity must be 0');
assert.equal(shopGain(0, todMap.noon.shopGlow), 0, 'shop noon intensity must be 0');
assert.ok(pxGain(nSun) / pxGain(nNight) < 0.30, 'px sunset brightness must be <30% of night');
assert.ok(wallGain(nSun, todMap.sunset.wallGlow) / wallGain(nNight, todMap.night.wallGlow) < 0.25, 'wall sunset brightness must be <25% of night');
assert.ok(shopGain(nSun, todMap.sunset.shopGlow) / shopGain(nNight, todMap.night.shopGlow) < 0.25, 'shop sunset brightness must be <25% of night');

// C. Rich Seoul nightscape occupancy, floor/suite clustering & zero 100%-uniform walls
const nRes = measure(0, 'night'), nOff = measure(1, 'night'), nShop = measure(2, 'night');
assert.ok(nRes.mean >= 0.20 && nRes.mean <= 0.38, `night res mean ${nRes.mean} must be in 20-38% (2026-12-10 user: too many lit windows)`);
assert.ok(nRes.bMax < 0.80 && nRes.bMax - nRes.bMin > 0.20, 'night res buildings must vary and never be 100% uniform');
assert.ok(nRes.avgFloorSpread > 0.40, 'night res must have per-floor occupancy diversity');

assert.ok(nOff.mean >= 0.15 && nOff.mean <= 0.32, `night office mean ${nOff.mean} must be in 15-32%`);
assert.ok(nOff.bMax < 0.82 && nOff.bMax - nOff.bMin > 0.20, 'night offices must vary and never be 100% uniform');
assert.ok(nOff.avgFloorSpread > 0.60, 'night offices must exhibit floor-band overtime clustering');
const iidAgreement = nOff.mean * nOff.mean + (1 - nOff.mean) * (1 - nOff.mean);
assert.ok(nOff.adjAgreement > iidAgreement + 0.08, `office adjacent-bay agreement ${nOff.adjAgreement} must exceed i.i.d. ${iidAgreement} (suite clustering)`);
assert.ok(nShop.mean >= 0.78 && nShop.mean <= 0.92, `night shop mean ${nShop.mean} must be vibrant`);

// D. Korean multi-temperature color diversity & zero blue oversaturation
let resWarm = 0, resNeutral = 0, resLed = 0, resTv = 0;
for (let i = 0; i < 600; i++) {
  const [r, g, b] = r11Col(17, i % 15, Math.floor(i / 15), 0, 'night');
  if (r < 0.55) resTv++;
  else if (b > 0.90) resLed++;
  else if (b > 0.45) resNeutral++;
  else resWarm++;
}
assert.ok(resLed / 600 > 0.25 && resWarm / 600 > 0.20 && resNeutral / 600 > 0.20, 'residential must blend 4800K LED, 3500K neutral, and 2700K warm');
assert.ok(resTv / 600 > 0.02 && resTv / 600 < 0.12, 'residential TV cool accent must stay rare (2-12%)');

let offCool = 0, offWarm = 0;
for (let i = 0; i < 600; i++) {
  const [r, g, b] = r11Col(29, i % 15, Math.floor(i / 15), 1, 'night');
  assert.ok(b - r <= 0.12, `office color [${r},${g},${b}] must never oversaturate blue (R12)`);
  if (b > 0.92) offCool++;
  if (b < 0.75) offWarm++;
}
assert.ok(offCool / 600 > 0.35 && offWarm / 600 > 0.30, 'offices must mix 5000K fluorescent and 3000K-4000K warm/neutral suites');

// E. Legacy JS API remains intact
assert.equal(isWindowLit('residential', 'noon', windowBuildingSeed(100, 200), 3, 5), false);
assert.equal(windowUvOffset(0, 0), 528);

console.log('[PASS] R11 night window diversity, clustering, multi-temp palette & sunset curve', {
  sunset: { res: +(sunRes.mean * 100).toFixed(1), off: +(sunOff.mean * 100).toFixed(1), shop: +(sunShop.mean * 100).toFixed(1) },
  night: { res: +(nRes.mean * 100).toFixed(1), off: +(nOff.mean * 100).toFixed(1), shop: +(nShop.mean * 100).toFixed(1) },
  officeClusterLift: +((nOff.adjAgreement - iidAgreement) * 100).toFixed(1),
  sunsetToNightGain: {
    px: +(pxGain(nSun) / pxGain(nNight)).toFixed(2),
    wall: +(wallGain(nSun, todMap.sunset.wallGlow) / wallGain(nNight, todMap.night.wallGlow)).toFixed(2),
    shop: +(shopGain(nSun, todMap.sunset.shopGlow) / shopGain(nNight, todMap.night.shopGlow)).toFixed(2),
  },
});

// Adjacent windows of one flat usually share a light source. Separate flats remain independent.
// Compare the previous independent mix and the grouped palette over the same cells.
const family = t => t < .34 ? 0 : t < .64 ? 1 : t < .93 ? 2 : 3;
let same = 0, oldSame = 0, next = 0;
const pairs = 32 * 24 * 8;
for (let sd = 0; sd < 32; sd++) for (let row = 0; row < 24; row++) for (let b = 0; b < 16; b += 2) {
  const old = i => family(fract(t45Sample(sd, i >> 1, row + 131) * .65 + t45Sample(sd, i, row + 211) * .75));
  const color = i => r11Col(sd, i, row, 0, 'night')[2];
  same += color(b) === color(b + 1);
  oldSame += old(b) === old(b + 1);
  next += color(b + 1) === color(b + 2);
}
assert.ok(same > oldSame + .25 * pairs && same < .8 * pairs && next < .4 * pairs);
for (const sec of ['px', 'wall', 'shop']) {
  const fn = getHook(sec, 'common');
  assert.ok(fn.includes('ct=wt<.72?th:fract(th+wt)') && fn.includes('base*(.70+.60*fh)'));
  assert.ok(fn.includes('flM=fh<.26?.14:fh<.66?.91:1.78'));
}
assert.ok(shopCol.includes('shTemp=h8;') && shopEmis.includes('sCt=shTemp'));
const far = shaders.hlod[2];
assert.ok(far.startsWith('if(uNight>.16)') && far.includes('floor(hP.y)'));
assert.ok(!/texture|uTime|cameraPosition/.test(far));
assert.ok(far.includes('mix(.3808*hRate,step(hR,hRate+.28*(hFl-.5))*hG,hA)'));
let duty = 0;
for (let b = 0; b < 100; b++) for (let floor = 0; floor < 40; floor++) {
  const block = (b + .5) / 100, band = fract((floor + 17) * (block + .31));
  duty += clamp(.12 + .26 * block + .28 * (band - .5), 0, 1);
}
assert.ok(Math.abs(duty / 4000 - .25) < .005);
console.log('[PASS] same flat color agreement', oldSame / pairs, 'to', same / pairs, 'neighbor', next / pairs, 'distant lit share', duty / 4000);
