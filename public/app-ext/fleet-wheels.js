// 번들 밖 모듈(public/app-ext, public/app-ext/fleet.js 가 부름)
// FMB는 wheel()의 첫 사각형 정점을 안쪽(.96r)부터 바깥쪽(r)까지 순서대로 담는다.
// 이 두 점은 축 높이 y=r에서 +Z를 향한다. 안쪽 폭 끝과 바깥 숄더 사이의 23mm 오프셋은
// scripts/lib/fleet-bake/models.js의 rx, mid와 같다. 림과 스포크까지 같은 원통 안에 연속으로 놓인다.
export function wheelRig(model) {
  const axle = model.userData.wheelContact, mesh = model.getObjectByName('body');
  if (!axle || !mesh) return;
  const base = mesh.geometry.attributes, p = base.position, wheels = [];
  // 소방차의 뒤 두 축, 스쿠터 한 바퀴의 좌우 절반은 원통이 겹쳐 다음 구간 직전에서 끊는다.
  let end = p.count;
  for (let i = end - 4; i >= 0; i--) {
    const r = p.getY(i);
    if (r < .2 || r > .55 || r !== p.getY(i + 3)) continue;
    const z = p.getZ(i + 3) - r, a = p.getX(i), b = p.getX(i + 3);
    if (Math.abs(p.getZ(i) - z - .96 * r) > .001 || Math.abs(b - a) < .05) continue;
    const x = (a + b + Math.sign(b - a) * .023) / 2;
    if (Math.abs(Math.abs(x) - axle.track / 2) > .05) continue;
    let j = i;
    while (j < end && Math.abs(p.getX(j) - x) <= Math.abs(a - x) + .036 && Math.hypot(p.getY(j) - r, p.getZ(j) - z) <= r + .001) j++;
    wheels.push({ i: i * 3, end: j * 3, r, x: axle.track ? x : 0, z });
    end = i;
  }
  if (!wheels.length) return;
  // 캐시의 원형은 그대로 두고 운전 중인 차의 메시 하나만 바꾼다. 그림자에도 같은 변형이 적용된다.
  mesh.geometry = mesh.geometry.clone();
  mesh.userData.sharedGeo = false;
  const dst = mesh.geometry.attributes;
  let angle = 0, last = 0;
  return (travel, steer) => {
    if (!travel && last === steer) return;
    last = steer;
    angle = (angle + travel / wheels[0].r) % (2 * Math.PI);
    const c = Math.cos(angle), s = Math.sin(angle);
    for (const key of ['position', 'normal']) {
      const src = base[key].array, attr = dst[key], out = attr.array;
      for (const wheel of wheels) {
        const turn = wheel.z > 0 ? steer : 0, u = Math.cos(turn), v = Math.sin(turn);
        const pos = key === 'position', x = pos ? wheel.x : 0, y = pos ? wheel.r : 0, z = pos ? wheel.z : 0;
        for (let i = wheel.i; i < wheel.end; i += 3) {
          const a = src[i] - x, b = src[i + 1] - y, d = src[i + 2] - z, f = b * s + d * c;
          out[i] = x + a * u + f * v;
          out[i + 1] = y + b * c - d * s;
          out[i + 2] = z + f * u - a * v;
        }
      }
      attr.clearUpdateRanges();
      attr.addUpdateRange(end * 3, wheels[0].end - end * 3);
      attr.needsUpdate = true;
    }
  };
}
