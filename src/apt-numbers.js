// 아파트 측벽 동 번호 'NNN동', 절차적 추정(실제 동 번호 아님: 건물 위치 해시로 101~120)
// 대상: collider 건물 중 용도 k=1(아파트, [B17]), 옥상 − 지반 30m 이상(지방 청크 kr = manifest에 없는 청크는 12m 이상: 1990년대 5~9층 판상 단지, 30m 미만은 항목 반경 r 300m), 가장 긴 변 축 길이 ≥ 폭 × 2(판상형),폭 8~25m
// 위치: 측벽(긴 축과 거의 직각인 10m 이상 변, 판상형에선 사실상 양끝 측벽) 옥상 4.8m 아래 중앙, 벽에서 0.08m 앞. 앞 3m가 그 높이보다 높은 다른 건물 안이면 생략
// 글자: 런타임 캔버스 아틀라스 1장(0~9,동). 인스턴스 = 글자 1개, 글자는 per-instance morph로 11개 사각형 중 하나만 펼침, 커스텀 셰이더 없음
//   (공용 morph 옵션은 대상 1개(0번)라 글자 11개 one-hot은 여기 write에서)
// 통합본 공용부 위로: 공용 isBldg,edge,ring,ctx.H, 다른 모듈처럼 옵션 그대로 넘기고 props 반환
import * as THREE from './three-ns.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createStreetProps, pip, hash, isBldg, edge, ring, run, Mmax, Mmin, Mabs, Matan2 } from './street-props.js';

const G = 11;
// 인자 이름 = 공용 compute ctx 이름(coll,blds,H*ter) → compute에 함수 그대로
export const placeNumbers = o => run(placeNumbersSteps(o)); // 동기판(도구용), 공용부 compute는 생성기만 받음
export function* placeNumbersSteps({ coll: own, bAt, H: heightAt, kr }) {
  const out = [];
  for (const b of own) {
    const bh = b.top - heightAt(b.x0, b.z0);
    if (b.k !== 1 || !isBldg(b) || bh < (kr ? 12 : 30)) continue; // 충돌체 용도 k=1(아파트)만, 상업,학교,공공,종교 제외
    const P = b.pts, [, , s, n] = ring(P), E = [];
    let L = 0, u;
    for (let i = 0; i < n; i++) { const e = edge(P, i, n); E.push(e); if (e[4] > L) { L = e[4]; u = e; } }
    const ux = u[2] / L, uz = u[3] / L, pa = E.map(e => e[0] * ux + e[1] * uz), pw = E.map(e => e[1] * ux - e[0] * uz), lo = Mmin(...pa), hi = Mmax(...pa), W = Mmax(...pw) - Mmin(...pw);
    if (hi - lo < 2 * W || W < 8 || W > 25) continue;
    const num = 101 + (hash(b.x0, b.z0) * 20 | 0), y = b.top - 4.8;
    // [gpu-a shots-1213-s 창원 5] 30 m 미만(지방 5~9층 판상)은 글자 높이 = 동 높이 × 0.085(1.1 ~ 2.6 m), 칸 간격도 같은 배율. 30 m 이상(서울)은 그대로 2.6 m
    const sc = bh < 30 ? Mmax(1.1, Mmin(2.6, bh * 0.085)) / 2.6 : 1;
    for (const [x0, z0, dx, dz, l] of E) {
      const mx = x0 + dx / 2, mz = z0 + dz / 2, sg = s < 0 ? -1 : 1, nx = dz / l * sg, nz = -dx / l * sg;
      if (l < 10 || Mabs(dx * ux + dz * uz) > 0.35 * l || bAt(mx + nx * 3, mz + nz * 3).some(o => o !== b && o.top > y && pip(mx + nx * 3, mz + nz * 3, o.pts))) continue;
      [...String(num), 10].forEach((g, k, D) => { const o = (k - D.length / 2 + 0.5) * 1.7 * sc; out.push({ x: mx + nx * 0.08 + nz * o, y, z: mz + nz * 0.08 - nx * o, yaw: Matan2(nx, nz), g: +g, ...bh < 30 && { r: 300, sc } }); });
    }
  }
  return out;
}

export function createAptNumbers(o) {
  const cv = document.createElement('canvas'), c = cv.getContext('2d');
  cv.width = 64 * G; cv.height = 96;
  c.fillStyle = '#fff'; c.font = 'bold 84px sans-serif';
  for (let k = 0; k < G; k++) c.fillText(k < 10 ? k : '동', 64 * k + 8, 82, 48); // 칸(64px) 안 8~56px로 폭 제한('동'도 칸을 넘지 않게)
  // 11개 글자 사각형(uv = 아틀라스 k칸) 병합 → 위치는 원점으로 접고 morph k가 k번 사각형만 펼침
  const geo = mergeGeometries([...Array(G)].map((_, k) => { const g = new THREE.PlaneGeometry(1.7, 2.6), u = g.attributes.uv; for (let i = 0; i < 4; i++) u.setX(i, (k + u.getX(i)) / G); return g; }));
  const p = geo.attributes.position;
  geo.morphAttributes.position = [...Array(G)].map((_, k) => new THREE.BufferAttribute(p.array.map((v, i) => (i / 12 | 0) === k ? v : 0), 3));
  p.array.fill(0); geo.morphTargetsRelative = true;
  const m = new THREE.Matrix4(), ms = new THREE.Matrix4(), mo = { morphTargetInfluences: Array(G).fill(0) };
  return createStreetProps({
    ...o, geometry: geo, material: new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(cv), /* 흰 글자라 색공간 무관 */ alphaTest: 0.5, color: 0x33415c }),
    maxCount: 800, radius: [700, 350], move: 120, target: 'coll', morph: 1, mo, // 공용부가 count=maxCount일 때 mo(11개)로 morph 텍스처 미리 할당(기본 write 대신 아래 write)
    compute: ctx => placeNumbersSteps({ ...ctx, kr: !!o.manifest?.chunks && !o.manifest.chunks[ctx.tx + ',' + ctx.tz] }),
    write: (q, i, mesh) => { m.makeRotationY(q.yaw); if (q.sc) m.multiply(ms.makeScale(q.sc, q.sc, 1)); mesh.setMatrixAt(i, m.setPosition(q.x, q.y, q.z)); mo.morphTargetInfluences.fill(0)[q.g] = 1; mesh.setMorphAt(i, mo); },
  });
}
