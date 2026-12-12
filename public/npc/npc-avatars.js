// 가까운 거리 시민을 플레이어와 같은 아바타 시스템으로 그리고 움직인다 (하나의 캐릭터 시스템).
// 시민의 외형은 look.js archAvatar가 만든 아바타 프로필 하나가 진실이고, 먼 시민의 인스턴스 메시도 같은 파츠와 같은 색 규칙이다.
// 가까운 몇 명만 완전한 아바타(makeDouble: 같은 파츠, 얼굴 텍스처, 눈 깜빡임, 걷기와 달리기 클립을 실제 속도에 맞춰 재생)로 바꾸고,
// 그 사람의 인스턴스는 크기 0으로 접는다. 경로, 속도, 사회 행동은 npc.js가 그대로 정하고 여기서는 자리와 동작만 따른다.
// 예산: 아바타 하나에 draw call 약 9개 (4명에 112 -> 148로 잼). 데스크톱 6명(+54), 저사양 1명(+9, 모바일 120 예산 안). 짓기는 한 번에 한 명씩(끊김 방지).
import { archAvatar } from '../avatar/look.js';

export function createNearAvatars({ scene, low, THREE }) {
  const BX = THREE.Box3;
  const K = low ? 1 : 6, IN = low ? 10 : 20, OUT = IN + 6, KEEP = K + 6;
  const cache = new Map();   // uuid -> { d (makeDouble 결과), at, a, sx, sz, v }
  let building = false, mgrP = null, off = false, t = 0;
  const mgr = () => mgrP ||= (async () => { const g = globalThis.__game; const m = g?.avatar?.makeDouble ? g.avatar : await g?.ensureAvatar?.(); if (!m?.makeDouble) throw new Error('no avatar'); return m; })();
  const ok = a => a.npc?.uuid && !a.ab && !a.sit && !(a.kdT > 0) && !(a.st && !(a.wt > 0)) && a._gy != null;
  function release(e) { if (e.a) { e.a._av = 0; e.a = null; } if (e.d) e.d.obj.visible = false; }
  function drop(uid) { const e = cache.get(uid); if (!e) return; release(e); e.d?.obj.removeFromParent(); e.d?.dispose(); cache.delete(uid); }
  async function build(a) {
    building = true; const uid = a.npc.uuid, e = { d: null, at: t, a: null, v: 0 }; cache.set(uid, e);
    try {
      const m = await mgr(), d = await m.makeDouble(archAvatar(a.npc, a.arch), { real: 1 });
      if (!cache.has(uid) || off) { d.dispose(); return; }
      d.obj.visible = false; d.obj.name = 'npc-avatar'; scene.add(d.obj); e.d = d;
      // 키 맞춤: 서 있는 자세로 머리카락 꼭대기까지 한 번 재고, 시민의 키(a.hM, 인스턴스 모델 꼭대기와 같은 기준)에 맞춘다
      d.obj.position.set(0, 0, 0); d.obj.scale.setScalar(1); d.step(0, 0); d.obj.updateMatrixWorld(true);
      const bb = new BX().setFromObject(d.obj, true); e.h = bb.max.y > .8 && bb.max.y < 3 ? bb.max.y : (d.profile.body === 'f' ? 1.61 : 1.74);
    } catch { cache.delete(uid); mgrP = null; }
    finally { building = false; }
  }
  // all: npc.js 활성 시민 목록 (이번 프레임 자리 a.x, a._gy, a.z, a.yaw가 채워진 뒤)
  function step(dt, all, px, pz) {
    if (off) return; t += dt;
    const want = [];
    for (const a of all) { if (!ok(a)) continue; const d = Math.hypot(a.x - px, a.z - pz); if (d < (a._av ? OUT : IN)) want.push([d, a]); }
    want.sort((p, q) => p[0] - q[0]); want.length = Math.min(want.length, K);
    const keep = new Set(want.map(w => w[1].npc.uuid));
    for (const [uid, e] of cache) if (!keep.has(uid)) release(e);
    for (const [, a] of want) {
      const uid = a.npc.uuid, e = cache.get(uid);
      if (!e) { if (!building) build(a); continue; }
      if (!e.d) continue;
      e.at = t; const o = e.d.obj;
      if (e.a !== a) { if (e.a) e.a._av = 0; e.a = a; e.sx = a.x; e.sz = a.z; e.v = 0; }
      // 실제 이동 속도(m/s)로 클립 고르기와 재생 속도를 정한다: 발이 땅에서 미끄러지지 않는다
      const mv = Math.hypot(a.x - e.sx, a.z - e.sz) / Math.max(dt, 1e-3); e.sx = a.x; e.sz = a.z;
      e.v += ((mv < 12 ? mv : 0) - e.v) * Math.min(1, dt * 6);
      o.position.set(a.x, a._gy, a.z); o.rotation.set(0, a.yaw, 0); o.userData.hM = a.hM; o.scale.setScalar((a.hM || e.h) / e.h);
      e.d.step(dt, e.v < .15 ? 0 : e.v, a.wv > 0 ? 'wave' : undefined);
      o.visible = true; a._av = 1;
    }
    // 오래 안 쓴 아바타는 버린다 (한 번에 하나)
    if (cache.size > KEEP) { let old = null; for (const [uid, e] of cache) if (!e.a && e.d && (!old || e.at < cache.get(old).at)) old = uid; if (old) drop(old); }
  }
  function hideAll() { for (const e of cache.values()) release(e); }
  function dispose() { off = true; for (const uid of [...cache.keys()]) drop(uid); }
  return { step, hideAll, dispose, get count() { let n = 0; for (const e of cache.values()) n += !!e.a; return n; }, get built() { return cache.size; } };
}
