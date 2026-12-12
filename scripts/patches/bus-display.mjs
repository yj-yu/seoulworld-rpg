// Moving city buses show the same route label as the boarding prompt.
// Local +z is the front. A passenger standing at the curb looks in from -x.
// Keep coach and depot sign behavior, lighting flags and indicator logic intact.
import fs from 'node:fs';
const file = 'public/data/traffic-meta.json';
const meta = JSON.parse(fs.readFileSync(file, 'utf8')), v = meta.veh;
const anchor = 'if(k>.5&&k<5.5){';
if (!v[2].includes('uBusText')) {
  if (v[3].split(anchor).length !== 2) throw Error('Vehicle lighting changed');
  v[2] += '\nuniform sampler2D uBusText;uniform vec2 uBusRows;\n' +
    'float busInk(vec2 uv,float slot){return textureLod(uBusText,vec2(uv.x,1.-(uBusRows.x+slot+1.-uv.y)*28./float(textureSize(uBusText,0).y)),0.).a;}';
  v[3] = v[3].replace(anchor, `float slot=floor(vP.w+.5);
bool route=slot<uBusRows.y;
if(route&&k==5.){
  bool side=abs(p.x)>1.2;
  vec2 uv=.5+(side?vec2((p.z-2.675)/1.55,(p.y-2.615)/.17):vec2(sign(p.z)*p.x/1.72,(p.y-2.66)/.26));
  if(all(lessThan(abs(uv-.5),vec2(.5)))){
    vec2 pixel=fract(uv*vec2(96.,14.))-.5;
    float dots=mix(1.,1.-smoothstep(.32,.49,length(pixel)),.48);
    totalEmissiveRadiance+=(uv.x<.375?vec3(.46,1.,.18):vec3(1.,.50,.06))*busInk(uv,slot)*dots*(2.8+1.1*n);
  }
}else ${anchor}`);
  // Paint a daylight route number on both flanks between the wheel wells.
  v[3] += `
if(route&&k<.5&&abs(p.x)>1.2&&abs(p.z-1.5)<.56&&abs(p.y-1.14)<.25){
  vec2 uv=vec2(.1875-sign(p.x)*(p.z-1.5)*.335,.5+(p.y-1.14)*2.);
  diffuseColor.rgb=mix(vec3(.92),vec3(.015,.025,.04),busInk(uv,slot));
}`;
}
if (!v[3].includes('bool vent=')) {
  // Keep roof equipment pale, with two louvred vents on the air-conditioning unit.
  v[3] += `
#ifdef TGLB
if(uBusRows.y>0.&&p.y>3.015&&abs(p.x)<.9&&p.z<2.5){
  bool vent=p.y>3.2&&abs(abs(p.x)-.39)<.28&&abs(p.z-.6)<.94;
  diffuseColor.rgb=vent?vec3(.05+.13*step(.62,fract(p.z*14.))):vec3(.58,.60,.61);
}
#endif`;
}
// Avoid triangles crossing two flat glass classes at the base of the curved windshield.
v[1] = v[1].replace('b&&p.y>1.4&&c.b>.1', 'b&&p.y>1.&&c.b>.1');
if (!v[3].includes('float skyBand=')) v[3] = v[3].replace('if(w&&mod(vB.a', `
#ifdef TGLB
if(route){
  float skyBand=smoothstep(1.05,2.48,p.y);
  float fresnel=1.-abs(dot(normal,normalize(vViewPosition)));
  diffuseColor.rgb=vec3(.008,.023,.037)+vec3(.042,.073,.096)*(skyBand+.6*fresnel*fresnel)*(1.-.8*n);
  roughnessFactor=.16;
}
#endif
if(w&&mod(vB.a`);
fs.writeFileSync(file, JSON.stringify(meta));
