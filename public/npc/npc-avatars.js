// 가까운 시민은 플레이어와 같은 아바타를 쓴다. 한 번에 한 몸만 만들고, 도착 전에는 인스턴스가 계속 보인다.
// 데스크톱 6명, 저사양 1명. 대화 상대를 우선하고 경계에서 1.5 m 이내의 거리 차이로 교대하지 않는다.
import { citizenAvatar } from './citizen-avatar.js';

export function createNearAvatars({ scene, low, THREE, slots }) {
  const cache = new Map(), hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  let building = false, off = false, t = 0, retry = 0;
  const ok = a => a.npc?.uuid && !a.ab && !a.sit && !(a.kdT > 0) && !(a.ph && a.wt > 0)
    && !(a.st && !(a.wt > 0)) && Number.isFinite(a._gy);
  function release(e) {
    if (e.a) { e.a._av = 0; e.a = null; }
    if (e.d) e.d.obj.visible = false;
  }
  function drop(uid) {
    const e = cache.get(uid);
    if (!e) return;
    release(e);
    e.d?.obj.removeFromParent();
    e.d?.dispose();
    cache.delete(uid);
  }
  async function build(a) {
    building = true;
    const uid = a.npc.uuid, e = { d: null, at: t, a: null, profile: a.avatar };
    cache.set(uid, e);
    try {
      const g = globalThis.__game, mgr = g?.avatar?.makeDouble ? g.avatar : await g?.ensureAvatar?.();
      if (off || cache.get(uid) !== e) return;
      if (!mgr?.makeDouble) throw new Error('no avatar');
      const d = await mgr.makeDouble(a.avatar ?? citizenAvatar(a.npc, a.arch, a.hs0, a.hM), { real: 1 });
      if (off || cache.get(uid) !== e) { d.dispose(); return; }
      // dressInst가 이미 키, 체형 너비와 발바닥 높이를 맞췄다. 등방 배율로 다시 덮지 않는다.
      e.d = d;
      e.foot = d.obj.position.y;
      d.obj.visible = false;
      d.obj.name = 'npc-avatar';
      scene.add(d.obj);
    } catch {
      if (cache.get(uid) === e) drop(uid);
      retry = t + 2;
    } finally { building = false; }
  }

  function step(dt, all, px, pz, selected, lowNow = low) {
    if (off) return;
    t += dt;
    const limit = lowNow ? 1 : 6, range = lowNow ? 10 : 20, want = [];
    for (const a of all) {
      if (!ok(a)) continue;
      const d = Math.hypot(a.x - px, a.z - pz);
      if (d < range + (a._av ? 6 : 0)) want.push([a.npc.uuid === selected ? -10 : d - (a._av ? 1.5 : 0), a]);
    }
    want.sort((p, q) => p[0] - q[0]);
    const keep = new Map();
    for (const [, a] of want) {
      if (!keep.has(a.npc.uuid)) keep.set(a.npc.uuid, a);
      if (keep.size === limit) break;
    }
    for (const [uid, e] of cache) if (!keep.has(uid)) release(e);
    for (const [uid, a] of keep) {
      const e = cache.get(uid);
      // 날씨나 시간대 갱신으로 시민 객체만 교체된 경우, 같은 외모를 다시 조립하지 않는다.
      if (e && e.profile !== a.avatar) {
        if (JSON.stringify(e.profile) !== JSON.stringify(a.avatar)) { drop(uid); continue; }
        e.profile = a.avatar;
      }
      if (!e) { if (!building && t >= retry) void build(a); continue; }
      if (!e.d) continue;
      if (e.a !== a) { release(e); e.a = a; }
      e.at = t;
      const o = e.d.obj;
      o.position.set(a.x, a._gy + e.foot, a.z);
      o.rotation.set(0, a.yaw, 0);
      o.userData.hM = a.hM;
      e.d.step(dt, a.gaitSpeed || 0, a.wv > 0 ? 'wave' : undefined, a);
      // 이번 프레임에 실제로 그리는 대상만 접는다. 교대 시 한 프레임 겹치거나 사라지지 않는다.
      slots.get(a.arch).m.setMatrixAt(a._idx, hidden);
      o.visible = true;
      a._av = 1;
    }
    if (cache.size > limit + 6) {
      let old;
      for (const [uid, e] of cache) if (!e.a && e.d && (!old || e.at < cache.get(old).at)) old = uid;
      if (old) drop(old);
    }
  }
  function hideAll() { for (const e of cache.values()) release(e); }
  function dispose() { off = true; for (const uid of cache.keys()) drop(uid); }
  return { step, hideAll, dispose, get count() { let n = 0; for (const e of cache.values()) n += !!e.a; return n; }, get built() { return cache.size; } };
}
