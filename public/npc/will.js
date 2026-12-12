// 시민의 의지 (번들 밖 모듈, npc-life.js가 자동 생활에서 쓴다)
//   무엇을 할지: 효용 기반 욕구 AI(needs-based utility AI, Mark 2009)에 하루 계획(routines.json, Generative Agents식 계획)과
//   성격 5요인(psyche.js b5 z점수)을 얹는다. 몇 초마다 할 일 후보에 점수를 매겨 가장 높은 것을 고르고,
//   지금 하는 일에는 덤(관성)을 줘서 이리저리 바꾸지 않는다.
//   후보: 계획(출근, 점심, 산책, 장보기...), 욕구 다섯 가지(배고픔, 에너지, 재미, 친구, 청결), 둘러보기(새 길), 머무르기.
//   성격: 성실성(C)은 계획 무게, 외향성(E)은 사람 만나기, 개방성(O)은 둘러보기와 재미, 신경성(N)은 집과 쉬기 쪽.
//   돈: 월급날(25일)까지 남은 날로 지갑을 나눈 하루 몫과 견줘 값을 본다. 성실할수록 아낀다. 지갑이 얇으면 싼 곳(편의점)으로.
//   시간: 문 닫은 가게는 고르지 않는다(city-interact.json open). 다음 의무(출근, 일)까지 남은 시간 안에 오가며 마칠 수 없는 곳은 거의 안 고른다.
//   하루 다양성: 오늘 이미 간 종류(밥집, 카페...)는 다시 덜 고르고(개방성이 클수록 더), 사람마다 종류 취향이 다르다
//   (해시 + 성격: 외향은 노래방, PC방, 개방은 책방, 영화관, 사진관, 신경성은 늘 가던 편의점).
//   수치는 놀이 규칙이며 실측이 아니다 (추정). 문구: public/data/npc/life.json will
import { isOpenAt } from '../lib/shop-hours.js';
const { hypot, min, max, abs } = Math;
const h32 = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const jit = (id, k) => (h32(id + k) % 1000) / 1000;
const NEEDS = ['hun', 'ene', 'fun', 'soc', 'hyg'];
// 욕구별로 채울 수 있는 가게 종류(간판 분류 city-interact.json shop)와 활동 효과(life.json acts)
const FOR = {
  hun: { kinds: ['food', 'snack', 'noodle', 'burger', 'bakery', 'meat', 'chicken', 'conv'], fx: 'eat' },
  ene: { kinds: ['cafe'], fx: 'boost' },
  fun: { kinds: ['kara', 'pc', 'cinema', 'book', 'photo'], fx: null },
  hyg: { kinds: ['bath'], fx: 'wash' },
};
// 계획 활동이 도착 뒤 무엇을 하는지
const PLAN_DO = {
  lunch_local: { need: 'hun' }, cafe_break: { need: 'ene' }, errand_shop: { kinds: ['conv', 'bakery', 'flower', 'book'], fx: 'eat' },
  exercise_run: { stroll: 1, fx: 'fit' }, hike: { stroll: 1, fx: 'fit' }, park_leisure: { stroll: 1 }, dog_walk: { stroll: 1 },
  social_chat: { talk: 1 }, work_focus: { stay: 1 }, home_rest: { stay: 1, home: 1 }, commute_transit: { stay: 1 },
};
const OBLIG = /work|commute/;
const pointKey = (x, z) => (x | 0) + ',' + (z | 0);
// 같은 목적지를 두 이유(일과와 욕구)로 골라도 걷던 길을 다시 시작하지 않는다.
export function goalKey(q) {
  if (q.do?.shop) return 'shop:' + q.do.shop.key;
  if (q.do?.talk?.npc) return 'talk:' + q.do.talk.npc.uuid;
  return q.t ? 'place:' + pointKey(q.t.x, q.t.z) + ':' + (q.do?.fx || (q.do?.stroll ? 'stroll' : 'stay')) : q.k;
}

// 자동생활만 쓰는 보행 페이스. 체력은 장기 욕구(ene)와 짧은 달리기 뒤 회복하는 여력으로 나눈다.
// 남은 시간은 게임 시각을 실제 초로 바꿔 경로 길이와 비교한다. 안전과 탈진은 최소 유지 시간보다 우선한다.
export function createPace(g, secondsPerHour) {
  let running = false, held = 0, effort = 0;
  const change = next => { if (running !== next) { running = next; held = 0; } return running; };
  function crowded(actors, c, fx, fz) {
    const p = g.st.pos;
    for (const a of actors) {
      if (a.ab || a.npc === c.n || Math.abs((a.y ?? p.y) - p.y) > 2) continue;
      const dx = a.x - p.x, dz = a.z - p.z, ahead = dx * fx + dz * fz;
      if (ahead >= 0 && ahead < 5 && Math.abs(dx * fz - dz * fx) < 1.35) return true;
    }
    return false;
  }
  return (dt, c, task, route, actors) => {
    const st = g.st, energy = g.life?.state?.n?.ene ?? 65, weather = g.weather?.mode;
    const wet = c.rain || weather === 'rain', harsh = wet || weather === 'wind' || weather === 'haze';
    held += dt;
    effort = max(0, effort + dt * (running ? (harsh ? 1.45 : 1) : -.65));
    const act = c.b[2], exercise = act === 'exercise_run' && !!task?.q.plan;
    const rush = task?.ph === 'go' && task.q.plan && OBLIG.test(act);
    if (!(exercise || rush) || c.sleeping || !route?.canRun || route.remaining < 5 ||
        st.bike || st.onGround === false || weather === 'snow' || exercise && wet || energy < 25 ||
        effort >= 6 + energy * .18) return change(false);
    // 1초 앞의 보행 통로를 살핀다. 뒤쪽 사람이나 다른 층의 사람 때문에 속도를 바꾸지 않는다.
    const fx = -Math.sin(st.camYaw), fz = -Math.cos(st.camYaw);
    const crowd = g.npc?.crowd;
    if (crowded(actors, c, fx, fz) || crowd && crowded(crowd, c, fx, fz)) return change(false);
    const walk = route.remaining / (1.4 * (st.walkMul || 1));
    const slack = (c.b[1] - c.h) * secondsPerHour - walk;
    const limit = harsh ? -8 : 4;
    if (running) return change(held < 3 || (energy >= (harsh ? 40 : 30) && (exercise || slack < limit + 14)));
    return change(held >= 1.5 && route.remaining >= 17 && effort < 3 + energy * .09 &&
      energy >= (harsh ? 55 : 40) && (exercise || slack < limit));
  };
}

export async function createWill({ g, n, ci, b5 = [0, 0, 0, 0, 0], active = () => [], secondsPerHour = 3600 }) {
  const [O, C, E, , N] = b5, uuid = n.uuid, seen = new Map(); // 오늘 들른 가게 (x,z 키 -> 게임 시각)
  let cur = null, lastH = -1;
  const kc = new Map(); // 오늘 간 가게 종류 횟수
  const aff = k => (jit(uuid, 'k' + k) - .5) * .5 + (k === 'kara' || k === 'pc' ? .2 * E : 0) + (k === 'book' || k === 'cinema' || k === 'photo' ? .2 * O : 0) + (k === 'conv' ? .1 * N : 0);
  // 월급날(25일)까지 남은 날 (한국 시각). 하루 몫 = 지갑 / 남은 날
  const daysToPay = () => { const d = new Date(Date.now() + 9 * 3600e3).getUTCDate(); return d < 25 ? 25 - d : 25 + 30 - d; };
  // 일과 예측만 돌릴 때는 실제 시간, npc-life는 게임 시계(한 시간에 90초)를 전달한다.
  // 보도 우회(추정 15%)와 실제 걷기 배율을 반영하고 입구 반경은 걷는 거리에서 뺀다.
  const walkH = (d, r = 4.5) => max(0, d - r) * 1.15 / (g.st?.bike ? 6.5 : 1.4 * (g.st?.walkMul || 1)) / secondsPerHour;
  const blocked = new Map();
  const unavailable = key => (blocked.get(key) || 0) > performance.now();
  const failed = q => {
    blocked.set(goalKey(q), performance.now() + 30000);
    if (blocked.size > 64) blocked.delete(blocked.keys().next().value);
    cur = null;
  };
  const STAYH = { food: .6, noodle: .5, meat: .9, chicken: .8, burger: .4, snack: .35, bakery: .25, conv: .15, cafe: .5, kara: 1.2, pc: 1.2, cinema: 2, book: .6, photo: .4, bath: 1, flower: .2 };
  // 간판으로 가게 찾기 (wish.js와 같은 규칙: 1층 간판만, 간판 이름으로 종류를 나눈다)
  // 간판 글씨는 가까운 청크에만 만들어지므로, 청크의 가게 목록(streamer.shopsAt: 간판과 같은 실제 가게 자료)도 미리 받아 둔다.
  //   목록에는 층 높이가 없어 위층 가게도 들어 있다: 그 건물 입구까지 가는 것으로 친다 (단순화)
  const raw = new Map(), CS = 500;
  const prefetch = p => { for (let tx = Math.floor((p.x - 650) / CS); tx <= Math.floor((p.x + 650) / CS); tx++) for (let tz = Math.floor((p.z - 650) / CS); tz <= Math.floor((p.z + 650) / CS); tz++) { const k = tx + ',' + tz; if (raw.has(k)) continue; raw.set(k, null); Promise.resolve(g.streamer?.shopsAt?.(tx, tz)).then(a => raw.set(k, a || []), () => raw.delete(k)); } if (raw.size > 64) for (const k of [...raw.keys()].slice(0, raw.size - 64)) raw.delete(k); };
  function shops(p, kinds, h, R = 650) {
    if (!ci) return [];
    const out = [], ok = new Set(kinds), had = new Set();
    const add = (x, z, name, cat) => {
      const d = hypot(x - p.x, z - p.z); if (d > R) return;
      const key = name + (x >> 3) + ',' + (z >> 3); if (had.has(key)) return; had.add(key);
      const hit = ci.re.find(([, re]) => !re || re.test(name)), k = hit && (hit[1] || cat === 0 ? hit[0] : 'info');
      if (!ok.has(k)) return;
      if (!isOpenAt(k, h, ci, Date.now(), name + '@' + Math.round(x) + ',' + Math.round(z))) return;
      // 도착하거나 식사하는 도중에 영업이 끝나거나 쉬는 시간이 시작되는 곳은 피한다.
      const id = name + '@' + Math.round(x) + ',' + Math.round(z), now = Date.now();
      const arrival = h + walkH(d), finish = arrival + (STAYH[k] ?? .4);
      const open = time => isOpenAt(k, time % 24, ci, now + Math.floor(time / 24) * 864e5, id);
      if (!open(arrival) || !open(finish - 1e-6)) return;
      out.push({ x, z, d, k, name, icon: hit?.[2] || '🏬' });
    };
    for (const grp of g.streamer?.root?.children || []) for (const o of grp.children) for (const sg of o.userData.signInfo || []) {
      if (sg[2] - (g.heightAt?.(sg[0], sg[1]) ?? p.y) > 7) { had.add(sg[3] + (sg[0] >> 3) + ',' + (sg[1] >> 3)); continue; } // 위층 간판은 빼고, 목록 쪽에서도 다시 넣지 않는다
      add(sg[0], sg[1], sg[3], sg[4]);
    }
    prefetch(p);
    for (const a of raw.values()) if (a) for (const r of a) if (typeof r?.[4] === 'string') add(r[0], r[1], r[4], r[3]);
    return out;
  }
  const priceOf = (k, fx) => { const m = ci?.menu[k]; if (m) { const r = m.filter(r => !fx || r[2] === fx).sort((a, b) => a[1] - b[1]); const r0 = r[min(r.length - 1, 1)] || m[0]; return r0 && [r0[0], r0[1], r0[2]]; } const ml = ci?.meal?.[k]; return ml ? [ml[0], ml[1], 'eat'] : null; };
  // 가게 하나 고르기: 거리(걷는 수고), 값(지갑), 처음 가 보는 곳(개방성), 사람마다 다른 단골 취향(해시)
  function pickShop(p, kinds, fx, h, won, tb = Infinity, meal = false) {
    let best = null, bs = -Infinity;
    const day = won != null ? won / daysToPay() : null;
    for (const s of shops(p, kinds, h)) {
      const pr = priceOf(s.k, fx); if (!pr) continue;
      if (pr[1] > 0 && (!Number.isFinite(won) || pr[1] > won)) continue;
      const key = pointKey(s.x, s.z), last = seen.get(key);
      if (unavailable('shop:' + key) || last != null && h - last < .5) continue;
      const need = walkH(s.d) + (STAYH[s.k] ?? .4) + walkH(s.d, 18);
      if (need > tb) continue; // 다음 의무 전에 다녀올 수 없다
      const sc = (cur?.do?.shop?.key === key ? .5 : 0) - s.d / 140 - (day != null ? pr[1] / max(4000, day * .5) * (.35 + .12 * C) : 0) + (last == null ? .25 * (1 + O * .5) : -.8) + jit(uuid, s.name) * .6
        - (kc.get(s.k) || 0) * .3 * (1 + .4 * O) + aff(s.k) - (need > tb * .7 ? .3 : 0)
        - (meal && (s.k === 'conv' || s.k === 'snack') && day != null && day > 9000 ? .35 : 0); // 끼니(점심 계획)는 돈이 있으면 밥집에서
      if (sc > bs) { bs = sc; best = { ...s, key, item: pr }; }
    }
    return best;
  }
  const talked = new Map(); // 방금 이야기한 사람은 10분 동안 다시 고르지 않는다
  function citizen(p) {
    let best = null, bd = 70; const now = performance.now();
    for (const a of active() || []) { if (!a?.npc || a.npc.uuid === uuid || a.ab || unavailable('talk:' + a.npc.uuid) || +a.npc.age < 14 || now - (talked.get(a.npc.uuid) ?? -1e9) < 6e5) continue; const d = hypot(a.x - p.x, a.z - p.z); if (d < bd) { bd = d; best = a; } }
    return best;
  }

  /**
   * 할 일 고르기. c: npc-ui lifeStep 문맥 { b(계획 행), an(앵커), tx, tz, d, h, done }, s: { need{}, won, home:{x,z}|null, p:{x,z} }
   * 돌려줌: { k(종류), u(점수), why(이유 문구 키), t:{x,z,r}, do(도착 뒤 할 일) } 또는 null
   */
  function choose(c, s) {
    const { b, h } = c, p = s.p, act = b[2], obA = OBLIG.test(act), ob = obA && !c.done, late = max(0, min(1, (h - b[0]) / max(.25, b[1] - b[0]))), cand = [];
    if (h < lastH - 12) { seen.clear(); kc.clear(); } lastH = h; // 새 날
    if (c.sleeping) {
      const sleep = { k: 'stay', u: 1, why: 'stay', t: { x: c.tx, z: c.tz, r: 25 }, do: { stay: 1 }, plan: 1 };
      return unavailable(goalKey(sleep)) ? null : sleep;
    }
    // 다음 의무(출근, 일)까지 남은 시간: 그 안에 다녀올 수 있는 곳만 (지금 의무 중이면 의무가 끝날 때까지는 따지지 않는다)
    let tb = Infinity;
    if (!obA) for (const r of c.n?.plan || []) { const dh = (r[0] - h + 24) % 24; if (OBLIG.test(r[2]) && dh > 0 && dh < tb) tb = dh; }
    // 일과를 마친 뒤 같은 끼니를 다시 사지 않는다. 다음 의무 전에는 대화, 산책 시간도 남겨야 한다.
    const free = min(tb, b[1] - h);
    // 1) 계획: 성실할수록 지키고, 시간이 지날수록 급하다. 의무(일, 출근)는 더 무겁다
    const pd = PLAN_DO[act] || { stay: 1 };
    if (!c.done) {
      const u = (ob ? .78 : .5) * (1 + .15 * C) + .25 * late;
      // 점심, 커피, 장보기는 앵커 자체가 아니라 그 근처에서 문 연 가게를 골라 간다
      //   (지금 있는 곳 둘레에서 찾는다: 점심 먹으러 멀리 있는 일터 동네까지 지하철을 타지 않는다)
      const F = pd.need ? FOR[pd.need] : pd.kinds ? { kinds: pd.kinds, fx: pd.fx } : null;
      const sh = F && pickShop(p, F.kinds, F.fx, h, s.won, free, act === 'lunch_local');
      const peer = pd.talk && citizen(p);
      if (peer) cand.push({ k: 'plan', u, why: 'plan', t: { ag: peer, get x() { return peer.x; }, get z() { return peer.z; }, r: 2.2 }, do: { talk: peer }, plan: 1 });
      else if (sh) cand.push({ k: 'plan', u, why: 'plan', t: { x: sh.x, z: sh.z, r: 4.5 }, do: { shop: sh, fin: 1 }, plan: 1 });
      else if (!pd.talk && !F) cand.push({ k: 'plan', u, why: ob ? 'oblig' : 'plan', t: { x: c.tx, z: c.tz, r: 18 }, do: pd, plan: 1 });
    }
    // 2) 욕구: 모자랄수록 급해진다 (제곱). 의무 시간에는 아주 급할 때만
    for (const k of NEEDS) {
      const v = s.need?.[k]; if (v == null) continue;
      if (c.done && pd.need === k && v >= 15) continue;
      const x = (100 - v) / 100, w = k === 'hun' ? 1 : k === 'ene' ? .8 : k === 'soc' ? .6 * (1 + .3 * E - .1 * N) : k === 'fun' ? .55 * (1 + .25 * O) : .5;
      let u = w * x * x * 1.6 + (k === 'hun' && !c.done && act === 'lunch_local' ? .3 : 0);
      if (obA && v > 15) u *= .4; // 일하는 시간에는 아주 급할 때만 자리를 뜬다
      if (u < .12) continue;
      if (k === 'soc') { const a = citizen(p); if (a) cand.push({ k, u, why: k, t: { ag: a, get x() { return a.x; }, get z() { return a.z; }, r: 2.2 }, do: { talk: a } }); continue; }
      if (k === 'hyg' || (k === 'ene' && N > .3)) { const hm = s.home; if (hm && hypot(hm.x - p.x, hm.z - p.z) < 400) { cand.push({ k, u: u * (k === 'ene' ? 1 : 1.05), why: k + 'H', t: { x: hm.x, z: hm.z, r: 12 }, do: { fx: k === 'hyg' ? 'wash' : 'heal', home: 1 } }); continue; } }
      const F = FOR[k]; if (!F) continue;
      const sh = pickShop(p, F.kinds, F.fx, h, s.won, free, k === 'hun' && (h >= 11 && h < 14 || h >= 17.5 && h < 20.5)); if (sh) cand.push({ k, u: u - sh.d / 2000, why: k, t: { x: sh.x, z: sh.z, r: 4.5 }, do: { shop: sh } });
      else if (k === 'fun') cand.push({ k, u: u * .7, why: 'funW', t: null, do: { stroll: 1 } });
    }
    // 3) 둘러보기: 마음이 열린 사람일수록, 심심할수록. 4) 머무르기: 계획한 곳에 와 있으면 그 일을 한다
    if (!obA && tb >= .5) cand.push({ k: 'explore', u: .16 + .08 * O + .12 * (1 - (s.need?.fun ?? 70) / 100) + jit(uuid, 'x' + (h | 0)) * .06, why: 'explore', t: null, do: { stroll: 1, far: 1 } });
    if (c.done) cand.push({ k: 'stay', u: (obA ? .75 : .34) + .1 * C - .05 * O, why: 'stay', t: { x: c.tx, z: c.tz, r: 25 }, do: { stay: 1 } });
    // 같은 종류가 아니라 같은 목적지에만 관성을 준다. 이미 도착이 불가능하면 다른 후보를 고른다.
    let best = null;
    for (const q of cand) {
      const key = goalKey(q);
      if (unavailable(key)) continue;
      if (q.do.talk || q.do.home && q.do.fx) {
        const d = hypot(q.t.x - p.x, q.t.z - p.z);
        if (walkH(d, q.t.r) + (q.do.talk ? .28 : .17) + walkH(d, 18) > free) continue;
      }
      if (q.do.stroll && tb < .5) continue;
      if (cur && key === goalKey(cur)) q.u += .15;
      // 식사 계획과 배고픔 해소가 같은 방문이면 한 번의 결제로 둘 다 끝난다.
      if (!c.done && ((q.do.shop && q.k === pd.need) || (pd.talk && q.do.talk))) q.plan = 1;
      if (!best || q.u > best.u) best = q;
    }
    return best;
  }
  return {
    choose, failed, pace: createPace(g, secondsPerHour),
    open: (shop, h) => isOpenAt(shop.k, h, ci, Date.now(), shop.name + '@' + Math.round(shop.x) + ',' + Math.round(shop.z)),
    same: (a, b) => goalKey(a) === goalKey(b),
    set cur(q) { cur = q; }, get cur() { return cur; },
    seen: (key, h, k) => { seen.set(key, h); if (k) kc.set(k, (kc.get(k) || 0) + 1); },
    talked: u => u && talked.set(u, performance.now()),
    priceOf,
  };
}
