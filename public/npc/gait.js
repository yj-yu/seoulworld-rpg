import { stepWalkPhase } from './core.js';

// Distance travelled after steering, before any route reset. The thresholds
// and blend times are estimates. Both crowd clips share the same support leg.
export function stepGait(a, distance, dt, moving, idleMode = 0) {
  const v = moving && dt > 0 ? distance / dt : 0;
  const old = a.gaitMode;
  const run = a.activity === 'exercise_run' || v > (old === 2 ? 2.25 : 2.65);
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
