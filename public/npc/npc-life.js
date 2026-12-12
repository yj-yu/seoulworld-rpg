// 시민으로 살아보기 보조 (번들 밖 모듈, 살아보기를 시작할 때 src/npc/index.js가 불러옴)
//   자동 생활: 켜면 빙의한 시민이 스스로 할 일을 고르고(public/npc/will.js: 하루 계획, 욕구, 성격, 지갑, 영업시간)
//     길을 찾아 걷는다(public/nav/nav.js: 건물을 돌아 보도로). 도착하면 그 일을 한다: 가게에서 사 먹고, 사람과 이야기하고,
//     공원을 걷고, 일터와 집에서는 그 둘레에 머문다. 일을 마치면 다시 고른다 (가만히 서 있지 않는다).
//     먼 곳(ap.walkR m 넘게)은 가까운 지하철역 출구까지 걸어가 타고, 도착역 출구에서 다시 걷는다. 역이 멀면 버스를 탄 것으로 친다.
//     이동 시간만큼 시계를 앞당긴다. 사용자가 직접 방향키를 누르거나 폰 조이스틱을 잡으면 꺼진다.
//   생각 말풍선: 지금 활동, 다음 일정, 날씨, 가족, 친구 관계로 시민의 속마음을 30초마다 3초 동안 보여 준다.
// 문구와 수치: public/data/npc/life.json
import { SECONDS_PER_HOUR } from './daily-life.js';
const { atan2, hypot, PI, round, max, min, sin, cos, random } = Math;
const D = globalThis.document, MV = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space'];
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
// 영어 화면: 틀 글을 먼저 사전으로 바꾼 뒤 채운다 (채운 글은 사전 키와 맞지 않는다. 앞의 💭가 자리 값에 섞이던 문제)
const L = s => globalThis.__i18n?.tr?.(s) ?? s;
const meal = (k, h) => k === 'lunch_local' && h < 10 ? 'breakfast_local' : k === 'lunch_local' && h >= 16 ? 'dinner_local' : k; // 식사 칸 이름은 시각으로 (아침 10시 전, 저녁 16시 뒤)
const clk = h => { const m = round(h * 60) % 1440; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };

// 지나가는 사람은 지금 말이 닿는 거리에서만 고른다. 신호 대기, 기존 대화, 다른 층은 제외한다.
export function canTalk(a, p, partner, coll) {
  const close = !!a?.npc && !a.ab && !a.xg && !a.kdT && !a.hl && !a.st && !(a.grT > 0 || a.specT > 0)
    && (partner ? a.w === partner : !(a.talkT > 0))
    && hypot(a.x - p.x, a.z - p.z) <= 2.6 && Math.abs((a.y ?? p.y) - p.y) < 1.5;
  if (!close || !coll?.push) return close;
  // 대화 후보를 고를 때만 눈높이 사이를 약 30cm마다 검사한다. 좌표는 충돌 처리에서 바뀌므로 복사한다.
  const steps = Math.ceil(hypot(a.x - p.x, a.z - p.z) / .3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps, y = p.y + ((a.y ?? p.y) - p.y) * t + 1.35;
    if (coll.push({ x: p.x + (a.x - p.x) * t, y, z: p.z + (a.z - p.z) * t }, .16, y)) return false;
  }
  return true;
}

// npc.js의 대화 타이머와 시선 대상을 함께 설정한다. 다른 만남이 시작됐다면 건드리지 않는다.
export function beginTalk(a, p, seconds, line) {
  if (!canTalk(a, p)) return null;
  const npc = a.npc;
  a.w = p; a.talkT = seconds + .25; a.say = line;
  return {
    present: actors => a.npc === npc && actors.includes(a) && canTalk(a, p, p),
    release() {
      if (a.w !== p) return;
      a.w = null; a.talkT = 0;
      if (a.say === line) a.say = '';
    },
  };
}

export async function create({ g, ui, coll, toast, find, active }) {
  const J = await fetch('data/npc/life.json').then(r => r.json()), A = J.ap, st = g.st, keys = g.keys;
  const box = D.createElement('div');
  box.id = 'npc-life';
  box.innerHTML = '<button type="button"></button><div class="th"></div>';
  box.style.cssText = 'position:fixed;left:50%;bottom:164px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;z-index:30;pointer-events:none;font:700 12px system-ui,sans-serif';
  const btn = box.firstChild, th = box.lastChild;
  // 자동 생활 버튼은 왼쪽 아래 구석, 기분 표시(#life-pill) 위에 작게 둔다 (가운데 말풍선과 따로). z 7: 큰 지도(#bigmap z 8) 위로 비치지 않게
  btn.id = 'npc-life-btn';
  btn.style.cssText = 'position:fixed;left:12px;bottom:176px;z-index:7;pointer-events:auto;padding:4px 10px;border-radius:99px;border:0;cursor:pointer;color:#fff;background:#6d28d9b3;font:700 11px system-ui,sans-serif;box-shadow:0 3px 10px #0004';
  th.style.cssText = 'max-width:min(420px,86vw);padding:8px 14px;border-radius:18px;color:#1f2937;background:#fffffff0;box-shadow:0 4px 14px #0003;opacity:0;transition:opacity .4s';
  D.body.append(box, btn);
  const bs = D.createElement('style'); bs.textContent = 'body.mb-touch #npc-life-btn{left:8px!important;bottom:calc(env(safe-area-inset-bottom,0px) + 244px)!important}body.mb-touch.mb-land #npc-life-btn{bottom:calc(env(safe-area-inset-bottom,0px) + 194px)!important}body.photo-mode #npc-life-btn{display:none}body:has(#toast[style*="opacity: 1"]) #npc-life,body.mb-touch:has(#hud.xp) #npc-life,body.mb-touch:has(:is(#god-vg,#god-q,#god-wake,#god-me-peek,#city-quiz,#koop-me)) #npc-life{visibility:hidden}'; D.head.append(bs);
  let on = false, last = null, hT = 0, tT = 0, tk = '', pick = 0;
  const U = p => new URL(p, D.baseURI).href;
  const NAV = await import(U('nav/nav.js')), W = NAV.walker(g, { pace: true });
  let waitS = 0, WL = null, wlP = null, task = null, decT = 0, wallet = null, stn = null;
  const go = v => {
    on = v; btn.textContent = A.btn[+on];
    if (!on) { W.stop(); task?.chat?.release(); st.lifeChat = false; task = null; decT = 0; if (WL) WL.cur = null; }
  };
  // 의지(will.js)는 처음 켤 때 한 번 준비한다: 가게 분류, 성격
  const ensureWill = n => wlP ||= Promise.all([
    import(U('npc/will.js')),
    fetch(U('data/city-interact.json')).then(r => r.json()).catch(() => null),
    import(U('npc/psyche.js')).then(m => m.load(D.baseURI)).then(P => P.state(n)?.p?.b5).catch(() => null),
    Promise.resolve(g.ensureQuests?.()).then(q => { wallet = q; }, () => {}),
  ]).then(([m, cj, b5]) => m.createWill({ g, n, active: () => active().filter(a => canTalk(a, st.pos, null, coll)), secondsPerHour: SECONDS_PER_HOUR, b5: b5 || void 0, ci: cj && { menu: cj.menu || {}, meal: cj.meal || {}, open: cj.open || {}, openDay: cj.openDay || null, re: cj.shop.map(([k, re, icon]) => [k, re && new RegExp(re, 'i'), icon]) } })).then(w => (WL = w));
  btn.onclick = () => {
    if (!on) g.mobile?.clearVirtualInputs?.();
    go(!on && !MV.some(k => keys.has(k)));
    toast?.(on ? fill(A.on, { 0: last?.n.displayName || '' }) : A.off);
  };
  // 사용자가 직접 움직이면 자동 생활을 끈다 (가상 W와 구분: isTrusted 키 입력만)
  const kd = e => { if (on && e.isTrusted && MV.includes(e.code)) { go(false); toast?.(A.off); } };
  // 폰: 조이스틱은 키 입력을 만들지 않으므로 왼쪽 조이스틱을 잡는 순간 끈다
  const pd = e => { if (on && e.target?.closest?.('#mb-stickzone,#mb-stick,#mb-btn-boost,#mb-btn-jump')) { go(false); toast?.(A.off); } };
  const blur = () => { if (on) go(false); };
  addEventListener('blur', blur);
  addEventListener('keydown', kd, true); addEventListener('pointerdown', pd, true);
  go(false);

  const think = c => {
    const { n, b, an, h, d, done, rain } = c, nx = n.plan.find(r => r[0] >= b[1]) || n.plan[0], rel = n.rel?.find(r => r[1] !== 'n');
    const v = { h: n.anchors.home.label, p: an.label, o: n.occupation, g: n.districtShort, t: clk(h), a: ui.ak[meal(nx[2], nx[0])] || nx[2], nt: clk(nx[0]), r: max(1, round(b[1] - h)), f: rel && find(rel[0])?.displayName || '이웃' };
    const C = J.c, pool = [];
    if (task?.say) return task.say;
    if (!done && d > 300 && h - b[0] > (b[1] - b[0]) * .4) pool.push(C.late, C.late);
    if (rain) pool.push(...C.rain);
    if (h >= 22 || h < 5) pool.push(...C.night);
    const fm = C.fam.find(([k]) => (n.family_type || '').includes(k)); if (fm) pool.push(fm[1]);
    pool.push(...(J.th[c.sleeping ? 'sleep' : meal(b[2], b[0])] || J.th[b[2]] || J.th.home_rest));
    return fill(pool[pick++ % pool.length], v);
  };

  // 8차: 생각 말풍선은 버튼, 조이스틱, 알약, 카드를 덮지 않는 자리에만 띄운다. 폰은 왼쪽 아래 알약 줄 바로 위, PC는 가운데 아래.
  //   빈자리가 없으면 띄우지 않고, 마지막 생각은 늘 장소 카드(#hud) 안 줄(#hud-th)에 남긴다 (폰은 카드를 눌러 펼치면 보인다)
  //   폰에서 옆 카드(깃든 하루 장면, 성격 문항, 권능 카드, 소개 카드)나 알림이 떠 있는 동안은 CSS로 바로 숨긴다 (위 bs)
  const tch = () => D.body.classList.contains('mb-touch');
  const paints = (e, cs) => { const m = cs.backgroundColor.match(/[\d.]+/g); return (m && (m.length > 3 ? +m[3] : 1) > .05) || cs.backgroundImage !== 'none' || parseFloat(cs.borderTopWidth) > 0 || /^(IMG|svg|VIDEO)$/.test(e.tagName); };
  const obst = () => { // 화면에 떠 있는 상자들 (스스로 칠하지 않는 틀은 칠해진 자식들)
    const out = [], vw = innerWidth, vh = innerHeight;
    const walk = (e, d, fx) => {
      if (e === box || /^(CANVAS|SCRIPT|STYLE|LINK)$/.test(e.tagName) || d > 9) return;
      const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < .05) return;
      const f = fx || cs.position === 'fixed' || cs.position === 'absolute';
      if (f) { const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) { if (!fx) return; } else if (paints(e, cs) && !(r.width >= vw * .9 && r.height >= vh * .9)) { out.push(r); return; } }
      for (const c of e.children) walk(c, d + 1, f);
    };
    for (const c of D.body.children) walk(c, 0, false);
    return out;
  };
  const free = () => { const a = th.getBoundingClientRect(); if (a.top < 4 || a.left < 0 || a.right > innerWidth || a.bottom > innerHeight) return false; return !obst().some(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2); };
  const place = () => {
    const bs = box.style;
    if (tch()) {
      const tops = ['god-wish', 'npc-life-btn', 'life-pill', 'mb-stick'].map(i => D.getElementById(i)).filter(e => e?.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })).map(e => e.getBoundingClientRect().top).filter(t => t > 0);
      // 소원 알약은 늦게 뜨거나 비었다가 자라므로, 없어도 그 자리(자동 생활 단추 위 30 px 띄운 한 줄)를 비워 둔다
      const bt = btn.getBoundingClientRect().top; if (bt > 0) tops.push(bt - 42);
      const top = tops.length ? Math.min(...tops) : innerHeight - 200;
      Object.assign(bs, { left: '8px', transform: 'none', alignItems: 'flex-start', bottom: Math.round(innerHeight - top + 8) + 'px' });
      th.style.maxWidth = Math.round(Math.min(260, innerWidth * .62)) + 'px';
    } else { Object.assign(bs, { left: '50%', transform: 'translateX(-50%)', alignItems: 'center', bottom: '164px' }); th.style.maxWidth = 'min(420px,86vw)'; }
    return free();
  };
  const hudTh = t => { const hud = D.getElementById('hud'); let e = D.getElementById('hud-th'); if (!e && hud) { e = D.createElement('div'); e.id = 'hud-th'; e.className = 'sub'; hud.append(e); } if (e) e.textContent = t; };
  let chkT = 0;
  const show = t => { th.textContent = t; hudTh(t); th.style.opacity = place() ? 1 : 0; chkT = .2; };
  box.say = t => say(t); // 검사용 (scripts/ui-overlap-check.mjs)
  const say = t => { show('💭 ' + t); hT = 4; tT = 30; };
  const W2 = J.will, O0 = () => g.manifest?.origin, xz = a => { const O = O0(); return a && O ? { x: (+a.lon - O.lon) * O.kx, z: -(+a.lat - O.lat) * O.kz } : null; };
  // 길을 못 찾은 목적지는 잠시 제외한다. 실패한 횟수만으로 건너편으로 순간 이동하지 않는다.
  function abandon(me) {
    if (task !== me) return;
    me.chat?.release(); st.lifeChat = false; WL.failed(me.q); task = null; decT = 1;
  }
  const fire = (fx, d = {}) => fx && dispatchEvent(new CustomEvent('koop:act', { detail: { fx, ...d } }));
  // 걷기 산책 점: 지금 자리에서 r1..r2 m, 앞쪽으로 치우치게 (같은 곳을 맴돌지 않게)
  const strollPt = (cx, cz, r1, r2) => { const a = (task?.ya ?? random() * PI * 2) + (random() - .5) * 2.2, r = r1 + random() * (r2 - r1); if (task) task.ya = a; return { x: cx + sin(a) * r, z: cz + cos(a) * r }; };
  // 지하철: 가까운 역 출구 (subway-stations.json exits)
  const exits = async () => stn ||= fetch(U('data/subway-stations.json')).then(r => r.json()).then(j => j.stations.flatMap(s => (s.exits?.length ? s.exits : [[s.lat, s.lon]]).map(e => ({ ...xz({ lat: e[0], lon: e[1] }), s: s.name })))).catch(() => []);
  const nearExit = (L, x, z, R) => { let b = null, bd = R; for (const e of L) { const d = hypot(e.x - x, e.z - z); if (d < bd) { bd = d; b = e; } } return b; };

  // 하나의 할 일 시작: 길 찾아 걷기 -> 도착하면 doIt
  async function start(q, c) {
    const p = st.pos, me = task = { q, ph: 'go', t: 0, say: null };
    const label = q.do?.shop?.name || q.do?.talk?.npc?.displayName || c.an.label;
    me.say = fill(L(W2.why[q.why] || W2.why.plan), { s: label, a: L(ui.ak[meal(c.b[2], c.b[0])] || c.b[2]), p: c.an.label, v: round(g.life?.state?.n?.[q.k] ?? 0) });
    say(me.say);
    if (q.do?.talk) return doIt(me, c);
    if (!q.t) return strollStart(me, q.do?.far ? 60 : 30, q.do?.far ? 160 : 80);
    const d = hypot(q.t.x - p.x, q.t.z - p.z);
    // 1.2 km 안은 걷는다(서울 시민 도보 통행 대부분이 이 안). 운동, 산책, 반려견 산책 칸은 걷는 것이 그 일이라 타지 않는다
    const late = /commute|work/.test(c.b[2]) && d > 400 && d / 1.4 > (c.b[1] - c.h) * SECONDS_PER_HOUR;
    if ((d > A.walkR || late) && !/exercise_run|park_leisure|dog_walk/.test(c.b[2])) return ride(me, q, c, d);
    walkTo(me, q.t.x, q.t.z, q.t.r, () => doIt(me, c));
  }
  function walkTo(me, x, z, r, then) {
    me.ph = 'go';
    W.go(x, z, { r }).then(res => {
      if (task !== me) return;
      if (res === 'arrived' || res === 'failed' && hypot(x - st.pos.x, z - st.pos.z) <= r) return then();
      if (res === 'failed') abandon(me);
      else { task = null; WL.cur = null; }
    });
  }
  async function ride(me, q, c, d) {
    me.ph = 'ride';
    const EX = await exits(), p = st.pos, a = nearExit(EX, p.x, p.z, 700), b = nearExit(EX, q.t.x, q.t.z, 900);
    if (task !== me) return;
    const arrive = (x, z, sub) => {
      const mins = round(A.wait + d / 1000 * (sub ? A.subM : A.busM) * 60 / 25);
      c.adv(mins); toast?.(fill(sub ? A.sub : A.bus, { 0: q.do?.shop?.name || c.an.label, 1: mins }));
      void Promise.resolve(g.teleport?.(x, z)).then(() => { if (task === me) setTimeout(() => task === me && walkTo(me, q.t.x, q.t.z, q.t.r, () => doIt(me, c)), 600); });
    };
    if (d >= 1500 && a && b && a.s !== b.s) { // 역까지 걸어가서 탄다
      me.say = fill(L(W2.toStn), { s: a.s }); say(me.say);
      walkTo(me, a.x, a.z, 6, () => arrive(b.x, b.z, 1));
    } else { const r = g.streamer?.nearestRoad?.(q.t.x, q.t.z, 60); arrive(r?.x ?? q.t.x, r?.z ?? q.t.z, 0); }
  }
  function strollStart(me, r1, r2) {
    me.ph = 'stroll'; me.left = 35 + random() * 30; me.cx = st.pos.x; me.cz = st.pos.z;
    const next = () => { if (task !== me) return; const t = strollPt(st.pos.x, st.pos.z, r1, r2); W.go(t.x, t.z, { r: 3 }).then(res => { if (task !== me) return; if (me.left <= 0) return done(me); me.ph = 'pause'; me.t = 1 + random() * 3; me.next = next; if (res === 'failed') me.ya = undefined; }); };
    next();
  }
  // 도착: 그 일을 한다 (가게: 값 치르고 먹기, 이야기, 산책, 머무르기, 집에서 씻고 쉬기)
  function doIt(me, c) {
    const D0 = me.q.do || {}, sh = D0.shop;
    me.ph = 'do';
    if (sh) {
      const [item, price, fx] = sh.item, h = last.h;
      // 횡단보도에서 기다린 사이 영업이 끝나거나 잔액이 달라질 수 있다.
      if (!WL.open(sh, h) || (price > 0 && !wallet?.addWon?.(-price))) return abandon(me);
      me.t = 18 + random() * 10;
      WL.seen(sh.key, h, sh.k);
      me.say = fill(L(W2.at.shop), { i: /^[가-힣A-Za-z0-9]/.test(item) ? sh.icon : '', s: sh.name, m: item, w: price.toLocaleString() }).trim(); say(me.say);
      me.fin = () => { fire(fx, { icon: sh.icon, k: sh.k }); if (D0.fin || me.q.plan) c.fin?.(); };
      return;
    }
    if (D0.talk) {
      const a = D0.talk;
      me.t = 20 + random() * 10;
      me.chat = beginTalk(a, st.pos, me.t, L(W2.hi[(a.npc.uuid.charCodeAt(1) + ~~c.h) % W2.hi.length]));
      if (!me.chat) return abandon(me);
      st.lifeChat = true; WL.talked(a.npc.uuid);
      me.say = fill(L(W2.at.talk), { s: a.npc.displayName }); say(me.say);
      st.camYaw = atan2(a.x - st.pos.x, a.z - st.pos.z) - PI;
      me.fin = () => { if (a?.npc) { fire('talk', { u: a.npc.uuid, n: a.npc.displayName, icon: '💬' }); } if (me.q.plan) c.fin?.(); };
      return;
    }
    if (D0.home && D0.fx) { me.t = 15; me.say = L(W2.at[D0.fx] || W2.at.heal); say(me.say); me.fin = () => fire(D0.fx, { icon: D0.fx === 'wash' ? '🫧' : '🛋️' }); return; }
    if (D0.stroll) { if (D0.fx) me.fin = () => { fire(D0.fx, { icon: '🏃' }); if (me.q.plan) c.fin?.(); }; return strollStart(me, 25, 70); }
    // 잠들거나 일하는 동안은 집이나 일터 주변을 무작위로 맴돌지 않는다.
    if (c.sleeping || c.b[2] === 'work_focus') {
      me.ph = 'stay'; me.left = max(1, (c.b[1] - c.h) * SECONDS_PER_HOUR);
      me.t = Infinity; me.say = null;
      return;
    }
    // 외출 중 잠시 머무를 때만 가까운 곳을 둘러본다.
    me.ph = 'stay'; me.left = 25 + random() * 20; me.say = fill(L(W2.at.stay), { p: c.an.label, a: L(ui.ak[meal(c.b[2], c.b[0])] || c.b[2]) }); say(me.say);
    me.cx = me.q.t?.x ?? st.pos.x; me.cz = me.q.t?.z ?? st.pos.z; me.t = 3 + random() * 4;
    me.next = () => { if (task !== me) return; const t = strollPt(me.cx, me.cz, 4, A.wanR || 25); me.ph = 'stay-go'; W.go(t.x, t.z, { r: 2.5 }).then(() => { if (task === me) { me.ph = 'stay'; me.t = 4 + random() * 7; } }); };
  }
  function done(me) { if (task !== me) return; me.chat?.release(); st.lifeChat = false; me.fin?.(); WL.cur = null; task = null; decT = 0; }

  return {
    owns: act => on && /lunch_local|cafe_break|errand_shop|social_chat|exercise_run/.test(act),
    step(dt, c) {
      if (task && last?.sleeping !== c.sleeping && task.ph !== 'do') {
        W.stop(); task = null; WL.cur = null; decT = 0;
      }
      last = c;
      const { n, b } = c, k = b[0] + b[2];
      // 생각 말풍선: 30초마다, 또는 일과가 바뀌면 바로. 3초 뒤 사라진다 (자동 생활 중에는 지금 하는 일의 이유)
      if ((tT -= dt) <= 0 || tk !== k) {
        if (tk !== k) { pick = (n.uuid.charCodeAt(0) + ~~b[0]) % 7; if (tk && task && task.ph !== 'do') { W.stop(); task = null; WL.cur = null; decT = 0; } } // 일과가 바뀌면 지난 일과의 일은 내리고 바로 다시 고른다 (새 이유를 말풍선에)
        tk = k; tT = 30; show('💭 ' + think(c)); hT = 3;
      }
      if (hT > 0 && (hT -= dt) <= 0) th.style.opacity = 0;
      else if (hT > 0 && +th.style.opacity && (chkT -= dt) <= 0) { chkT = .2; if (!free()) th.style.opacity = 0; } // 떠 있는 동안 창이나 카드가 열리면 바로 숨긴다
      if (task?.chat && (st.mode !== 'walk' || !task.chat.present(active()))) {
        abandon(task); th.style.opacity = 0; hT = 0;
      }
      if (!on || st.mode !== 'walk' || st.seat || g.traffic?.riding) { if (W.on) { W.stop(); task = null; WL.cur = null; decT = 0; } return; }
      if (!WL) { void ensureWill(n); return; }
      W.step(dt);
      W.run(WL.pace(dt, c, task, W.job, active()));
      { const ws = W.waiting ? 1 : W.yielding ? 2 : 0; if (ws !== waitS) { waitS = ws; if (ws === 1) say(L(W2.sig)); else if (ws === 2 && W2.car) say(L(W2.car)); } } // 보행 신호, 다가오는 차 기다리기
      const me = task;
      if (me) {
        if (me.ph === 'do' && (me.t -= dt) <= 0) return done(me);
        if (me.ph === 'pause' && (me.t -= dt) <= 0) { me.ph = 'stroll'; me.next?.(); }
        if (me.ph === 'stroll' || me.ph === 'pause') me.left -= dt;
        if (me.ph === 'stay' && (me.t -= dt) <= 0) me.next?.();
        if (me.ph === 'stay' || me.ph === 'stay-go') { if ((me.left -= dt) <= 0) { W.stop(); return done(me); } }
      }
      // 걷는 중에는 8초 간격으로 다시 평가한다. 신호를 기다리는 도중에는 길을 끊지 않는다.
      // 모든 후보가 마감에 걸리거나 막힌 경우에는 잠시 기다린 뒤 다시 살핀다.
      if ((!task || task.ph === 'go' || task.ph === 'stroll' || task.ph === 'stay') && (decT -= dt) <= 0 && !W.waiting && !W.yielding) {
        const q = WL.choose(c, { need: g.life?.state?.n, won: wallet?.state?.won ?? 0, home: xz(n.anchors?.home), p: st.pos });
        decT = q ? 8 : 3;
        if (!q) { W.stop(); task = null; WL.cur = null; return; }
        if (task && WL.same(q, task.q)) {
          if (q.plan) task.q.plan = 1;
          return;
        }
        WL.cur = q; W.stop(); void start(q, c);
      }
    },
    end() { go(false); removeEventListener('blur', blur); removeEventListener('keydown', kd, true); removeEventListener('pointerdown', pd, true); box.remove(); btn.remove(); bs.remove(); D.getElementById('hud-th')?.remove(); },
  };
}
