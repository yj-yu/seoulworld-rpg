// [BLDG-B] Road studs at night (streamer-shaders.json road[1] color_fragment; gpu-a shots-1213-s Ulsan 5): the lane and centre line
//   studs were drawn as discs of radius .16 m plus the pixel footprint (sFw, up to .24 m), so far studs grew to .4 m ovals, and glowed
//   at 2.9 (x 1.45 at night): big bright white and yellow ovals floating on the road. A real stud is about 10 cm across and lights
//   up only in headlights. Now: radius .06 m plus the footprint for smoothing, with the brightness scaled by the stud's share of
//   that smoothed disc ((r / (r + sFw))^2), so a far stud fades as it falls under a pixel instead of growing, and the glow is about
//   55 % of before. The day look (the dark stud body, max(cS, wS) * .4) follows the same coverage.
// Use: node scripts/patches/road-studs.mjs (idempotent; fails without writing if the target text changed)
import fs from 'node:fs';
const P = 'public/data/streamer-shaders.json', raw = fs.readFileSync(P, 'utf8'), J = JSON.parse(raw);
if (raw !== JSON.stringify(J)) throw new Error('streamer-shaders.json is not in JSON.stringify form');
const A1 = 'float cS=(1.-S(.04,.16+sFw,length(vec2(dCStud,alA))))*yF,wS=(1.-S(.04,.15+sFw,length(vec2(min(dLnStud,dEd),alW))))*dashF;';
const B1 = 'float sR=.06,sK=sR*sR/((sR+sFw)*(sR+sFw)),cS=(1.-S(.03,sR+sFw,length(vec2(dCStud,alA))))*yF*sK,wS=(1.-S(.03,sR+sFw,length(vec2(min(dLnStud,dEd),alW))))*dashF*sK;';
const A2 = 'rdStud=vec3(2.9,1.35,.14)*cS+vec3(1.85,2.25,2.9)*wS;';
const B2 = 'rdStud=vec3(1.6,.75,.08)*cS+vec3(1.,1.25,1.6)*wS;';
const R = J.road?.[1];
if (!Array.isArray(R) || R[0] !== 'color_fragment') throw new Error('road[1] is not the color_fragment pair');
if (R[1].includes(B1) && R[1].includes(B2)) { console.log('road-studs: already applied'); process.exit(0); }
for (const a of [A1, A2]) if (R[1].split(a).length !== 2) throw new Error('road-studs: target not found once: ' + a.slice(0, 40));
R[1] = R[1].replace(A1, B1).replace(A2, B2);
fs.writeFileSync(P, JSON.stringify(J));
console.log('road-studs: stud radius .06 m with coverage fade, glow about 55 %');
