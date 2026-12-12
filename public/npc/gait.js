import { stepWalkPhase } from './core.js';

// Distance travelled after steering, before any route reset. The thresholds
// and blend times are estimates. Both crowd clips share the same support leg.
export function stepGait(a, distance, dt, moving, idleMode = 0) {
  const v = moving && dt > 0 ? distance / dt : 0;
  const old = a.gaitMode;
  const run = v > (old === 2 ? 2.25 : 2.65) || (old === 2 && !distance && a._pace > 2.25);
  const mode = moving ? (run ? 2 : 1) : idleMode;
  if (old !== mode && old != null) {
    a.fadeMode = old;
    a.fadePhase = old > 0 ? a.p : a.idlePhase;
    a.fadeTime = 0;
  }
  a.gaitMode = mode;
  a.gaitSpeed = v;
  if (moving) {
    a.p = stepWalkPhase(a.p, run ? distance * .6 : distance, a.arch, a.hs * (a.wf || 1));
    if (a.fadeMode > 0) a.fadePhase = a.p;
  } else {
    a.idlePhase = ((a.idlePhase ?? a.p ?? 0) + dt * (mode === -3 ? 1.5 : .45)) % 1;
  }
  if (a.fadeMode != null) {
    a.fadeTime += dt;
    const t = Math.min(1, a.fadeTime / (mode === -2 || a.fadeMode === -2 ? .38 : .16));
    a.fadeWeight = 1 - t * t * (3 - 2 * t);
    if (t >= 1) a.fadeMode = null;
  }
  return moving ? a.p : a.idlePhase;
}

// Row indices in the existing bone texture. No extra mesh or draw per pose.
export function writeFade(a, attr, k, arch) {
  const m = a.fadeMode;
  if (m == null) { attr.setZ(k, 0); return; }
  const n = m > 0 ? 16 : 4, base = arch * 48 + (m === 2 ? 32 : m === 1 ? 0 : 16 - m * 4);
  const f = (a.fadePhase || 0) * n, i = Math.floor(f);
  // Keep Float32 rounding from advancing the last frame into the next clip.
  attr.setXYZ(k, base + i % n + Math.min(.9999, f - i), base + (i + 1) % n, a.fadeWeight);
}

// Mix the same two poses for normals and positions. Only transitioning
// instances fetch the extra rows, after the merged-mesh archetype check.
export function blendPoses(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('attribute vec3 aAnim;', 'attribute vec3 aAnim; attribute vec3 aFade;')
    .replace('objectNormal=normalize(vec3(dot(_r0.xyz', `
if(aFade.z>0.){
  int row=int(aFade.x), nextRow=int(aFade.y);
  float f=fract(aFade.x);
  vec4 r0,r1,r2;
  bM(_b0,row,nextRow,f,r0,r1,r2);
  if(_w0<.999 && _b1!=_b0){
    vec4 s0,s1,s2;
    bM(_b1,row,nextRow,f,s0,s1,s2);
    r0=mix(s0,r0,_w0); r1=mix(s1,r1,_w0); r2=mix(s2,r2,_w0);
  }
  _r0=mix(_r0,r0,aFade.z); _r1=mix(_r1,r1,aFade.z); _r2=mix(_r2,r2,aFade.z);
}
objectNormal=normalize(vec3(dot(_r0.xyz`);
}

// Estimated pauses, in real seconds. One cue per rest, then a quiet gap.
// Only choose when a pause begins, so a changing queue or clock cannot
// restart a gesture every frame. Never extend a wait to finish a pose.
export function idleCue(a, dt, busy, wet, hour) {
  if (busy || a.xg || a.sit || !(a.wt > 0)) {
    a.restIn = 0;
    return 'none';
  }
  if (a.restIn > 0) {
    a.restIn -= dt;
    return a.restIn > a.cueEnd ? a.gesture : 'none';
  }
  const first = !a.restSeed;
  const n = a.restSeed = (Math.imul(a.restSeed || a.hs0, 1664525) + 1013904223) >>> 0;
  const r = n >>> 16;
  if (first && a.wt > 99) {
    a.restIn = .4 + r % 47 * .1;
    return 'none';
  }
  a.restIn = 9 + r % 11;
  if (a.wt < 2.5) return 'none';
  let k;
  if (wet) k = r % 2 ? 'sleeve' : 'look';
  else if (a.activity === 'exercise_run' || a.activity === 'hike') k = r % 2 ? 'breathe' : 'stretch';
  else if (a.npc?.age < 13) k = r % 2 ? 'bounce' : 'look';
  else if (a.wt >= 5.3 && (a.ph || (a._rd === 10 || a._rd === 6) && r % 3 === 0)) k = 'phone';
  else if (a.activity === 'commute_transit' || a._rd) k = 'watch';
  else if (a.activity === 'park_leisure' && hour >= 11 && hour < 16) k = 'shade';
  else k = ['neck', 'look', 'hips', 'scratch', 'sleeve'][r % 5];
  if (k === a.lastCue) k = k === 'look' ? 'breathe' : 'look';
  a.lastCue = k;
  a.cueEnd = a.restIn - (k === 'phone' ? 5.2 : 4);
  return k;
}
