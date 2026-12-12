// 거리 인스턴스, 근접 아바타, 깃든 몸이 공유하는 외모. 키는 core.js의 나이별 추정값이다.
import { archAvatar, archLook, packLin, WIDTH } from '../avatar/look.js';
import { hashString, pickCitizenArchetype, realHs } from './core.js';

export function citizenAvatar(n, arch = pickCitizenArchetype(n), seed = hashString(n?.uuid), heightM, look = archLook(n, arch, seed)) {
  const height = heightM ?? realHs(n, seed, 1.68) * 1.68;
  return archAvatar(n, arch, { heightM: height }, look, seed);
}

// 군중은 같은 프로필에서 셰이더의 세 채널을 뽑는다. 안경 여부는 아래옷 색의 부호로 담는다.
export function lookFor(n, arch, seed, heightM) {
  const look = archLook(n, arch, seed), avatar = citizenAvatar(n, arch, seed, heightM, look);
  const { colors, bw, acc } = avatar;
  return { avatar, look, wf: WIDTH[bw + 2] || 1, c: parseInt(colors.top.slice(1), 16),
    lk: [packLin(colors.skin), packLin(colors.hair), packLin(colors.bottom) * (acc.glasses ? -1 : 1)] };
}
