// 한 메시 안에서 도장, 유리, 등화, 무광 부품을 구별한다. 기존 환경 맵과 조명을 쓰므로 별도 반사 패스는 없다.
import { BufferAttribute } from '../three-ns.js';

const cars = /^(?:traffic-)?(?:sedan(?:_[cl]|_mid)?|suv(?:_c|_mid|_ev)?|kcar_box|pickup_ev|roadster(?:_open)?|cab_2s|hatch|taxi|ev)$/;
// 플레이어 차량의 기존 후미등 표면만 제동 때 밝힌다. 교통 차량은 aSig를 쓴다.
export const fleetBrake = { value: 0 }, fleetNight = { value: 0 };
const fleetMaterials = new WeakMap();
export function finishCar(m, g, id, part) {
  const car = cars.test(id);
  if ((!car && part?.n !== 'body') || !g.attributes.color || (part && !/^(body|door-\d|windscreen)$/.test(part.n))) return m;
  const { position: p, color: c } = g.attributes, kind = new Uint8Array(p.count);
  const glass = part?.n === 'windscreen', dz = part?.p?.[2] || 0, dy = part?.p?.[1] || 0;
  // 차량 앞은 +Z. 교통 모델의 바퀴 표시(음수 B)와 차별 색을 섞기 전의 원색을 쓴다.
  const end = id === 'scooter_125' ? .6 : 1.4;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + dy, z = p.getZ(i) + dz, r = c.getX(i), v = c.getY(i), b = c.getZ(i);
    if (b < 0 || y < .19) continue;
    // 셔틀은 앞뒤 하단 평판에 직접 램프 하우징을 그린다.
    if (id === 'shuttle' && Math.abs(Math.abs(z) - 4.88) < .001 && y < 1.46) kind[i] = z > 0 ? 5 : 6;
    else if (glass || y > .76 && (r < .014 && v > .013 && b > v * 1.21 && b < .02 ||
      r > .018 && r < .105 && v > 1.55 * r && b > 1.19 * v && b < 1.6 * v)) kind[i] = 2;
    else if (z > end && y < 1.1 && v > .58 && (b > .73 && b > r * (car ? 1.22 : 1.18) || id === 'firetruck' && b > .94 && r < .91 || id === 'roadster' && z > 2.27 && b > r * 1.1)) kind[i] = 3;
    else if (z < -end && y > .52 && y < 1.3 && r > .25 && v < .065 && b > v * .58) kind[i] = 4;
    else if (car && Math.max(r, v, b) > (part ? .09 : .68)) kind[i] = 1;
  }
  g.setAttribute('aCoat', new BufferAttribute(kind, 1));
  // 플레이어 모델은 원래 재질을 버스 등과 공유한다. 교통 모델은 차종별 바퀴 유니폼을 가진 복제본이다.
  if (part) {
    if (fleetMaterials.has(m)) return fleetMaterials.get(m);
    const clone = m.clone();
    fleetMaterials.set(m, clone);
    m = clone;
    m.defines.FLEET_LED = 1;
  }
  const prev = m.onBeforeCompile;
  m.defines.CAR_FINISH = 1;
  m.onBeforeCompile = shader => {
    prev(shader);
    shader.uniforms.fleetNight = fleetNight;
    shader.uniforms.fleetBrake = part ? fleetBrake : { value: 0 };
    // #include를 기준으로 선언을 넣는다. 빌드에서 독립 문자열 양끝의 줄바꿈은 사라진다.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCoat; flat varying float vCoat; varying vec2 vLamp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoat=aCoat;vLamp=position.xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float fleetBrake,fleetNight; flat varying float vCoat; varying vec2 vLamp;')
      .replace('#include <lights_physical_fragment>', finish);
  };
  return m;
}

// 운전 차량은 원래 렌즈 윤곽을 따라 발광한다. 원거리에서는 LED 사이 틈을 평균내 떨림을 막는다.
const finish = `
if(vCoat>.5){
  bool glass=vCoat==2.;
  roughnessFactor=glass?.105:vCoat==1.?.255:.18;
  metalnessFactor=glass?.08:vCoat==1.?.29:.04;
  if(glass){
    float rim=1.-abs(dot(normal,normalize(vViewPosition)));
    diffuseColor.rgb=diffuseColor.rgb*.64+vec3(.012,.028,.045)+vec3(.07,.12,.16)*rim*rim;
  }
#ifdef FLEET_LED
  else if(vCoat>2.5){
    bool front=vCoat==3.||vCoat==5.;
    float x=abs(vLamp.x),y=vLamp.y;
    float cell=x*17.+y*4.;
    float led=mix(.46+.54*smoothstep(.04,.16,abs(fract(cell)-.5)),.89,smoothstep(.17,.65,fwidth(cell)));
    if(vCoat>4.5){
      vec2 q=abs(vec2(x-.93,y-.86))/vec2(.224,.136);
      float edge=max(q.x,q.y);
      if(edge<1.)diffuseColor.rgb=vec3(.016);
      led*=float(edge<.84&&(q.y>.54||x>1.07||front&&q.y<.27&&abs(fract(x*12.)-.5)<.31));
    }
    totalEmissiveRadiance+=led*(front?vec3(.78,.91,1.)*(.44+2.8*fleetNight):
      vec3(.10,.001,.003)+vec3(.28,.002,.005)*fleetNight+vec3(1.28,.003,.021)*fleetBrake);
  }
#endif
}else{
  roughnessFactor=.57;
  metalnessFactor=.03;
}
#include <lights_physical_fragment>`;
