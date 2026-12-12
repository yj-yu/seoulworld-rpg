// 한 메시 안에서 도장, 유리, 등화, 무광 부품을 구별한다. 기존 환경 맵과 조명을 쓰므로 별도 반사 패스는 없다.
import { BufferAttribute } from '../three-ns.js';

const cars = /^(?:traffic-)?(?:sedan(?:_[cl]|_mid)?|suv(?:_c|_mid|_ev)?|kcar_box|pickup_ev|roadster(?:_open)?|cab_2s|hatch|taxi|ev)$/;
// 플레이어 차량의 기존 후미등 표면만 제동 때 밝힌다. 교통 차량은 aSig를 쓴다.
export const fleetBrake = { value: 0 };
const fleetMaterials = new WeakMap();
export function finishCar(m, g, id, part) {
  if (!cars.test(id) || !g.attributes.color || (part && !/^(body|door-\d|windscreen)$/.test(part.n))) return m;
  const { position: p, color: c } = g.attributes, kind = new Uint8Array(p.count);
  const glass = part?.n === 'windscreen', dz = part?.p?.[2] || 0, dy = part?.p?.[1] || 0;
  // 차량 앞은 +Z. 교통 모델의 바퀴 표시(음수 B)와 차별 색을 섞기 전의 원색을 쓴다.
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + dy, z = p.getZ(i) + dz, r = c.getX(i), v = c.getY(i), b = c.getZ(i);
    if (b < 0 || y < .19) continue;
    if (glass || y > .76 && (r < .014 && v > .013 && b > v * 1.21 && b < .02 ||
      r > .018 && r < .105 && v > 1.55 * r && b > 1.19 * v && b < 1.6 * v)) kind[i] = 2;
    else if (z > 1.4 && y < 1.1 && v > .58 && (b > .73 && b > r * 1.22 || id === 'roadster' && z > 2.27 && b > r * 1.1)) kind[i] = 3;
    else if (z < -1.4 && r > .25 && v < .065 && b > v * .58) kind[i] = 4;
    else if (Math.max(r, v, b) > (part ? .09 : .68)) kind[i] = 1;
  }
  g.setAttribute('aCoat', new BufferAttribute(kind, 1));
  // 플레이어 모델은 원래 재질을 버스 등과 공유한다. 교통 모델은 차종별 바퀴 유니폼을 가진 복제본이다.
  if (part) {
    if (fleetMaterials.has(m)) return fleetMaterials.get(m);
    const clone = m.clone();
    fleetMaterials.set(m, clone);
    m = clone;
  }
  const prev = m.onBeforeCompile;
  m.defines.CAR_FINISH = 1;
  m.onBeforeCompile = shader => {
    prev(shader);
    shader.uniforms.fleetBrake = part ? fleetBrake : { value: 0 };
    // #include를 기준으로 선언을 넣는다. 빌드에서 독립 문자열 양끝의 줄바꿈은 사라진다.
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCoat; flat varying float vCoat; varying float vLampX;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCoat=aCoat;vLampX=position.x;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float fleetBrake; flat varying float vCoat; varying float vLampX;')
      .replace('#include <lights_physical_fragment>', finish);
  };
  return m;
}

// 등화는 주간에도 렌즈 안의 광원이 읽히게 한다. 기존 신호가 켜진 부분은 발광색을 덧씌우지 않는다.
const finish = `
if(vCoat>.5){
  bool glass=vCoat==2.;
  roughnessFactor=glass?.105:vCoat==1.?.255:.18;
  metalnessFactor=glass?.08:vCoat==1.?.29:.04;
  if(glass){
    float rim=1.-abs(dot(normal,normalize(vViewPosition)));
    diffuseColor.rgb=diffuseColor.rgb*.64+vec3(.012,.028,.045)+vec3(.07,.12,.16)*rim*rim;
  }else if(vCoat>2.5 && totalEmissiveRadiance.r<.15){
    float led=.38+.62*step(.09,fract(abs(vLampX)*24.));
    totalEmissiveRadiance+=led*(vCoat==3.?vec3(.5,.65,.82):vec3(.38,.006,.008)+fleetBrake*vec3(1.4,.04,.025));
  }
}else{
  roughnessFactor=.57;
  metalnessFactor=.03;
}
#include <lights_physical_fragment>`;
