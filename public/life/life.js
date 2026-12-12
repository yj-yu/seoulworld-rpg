// 나의 생활: 플레이어의 욕구, 기분, 인생 목표, 능력, 행복 포인트 특성, 집 꾸미기, 집들이, 일기 (Vite 번들 밖 모듈)
//   욕구 다섯 가지(배고픔, 에너지, 재미, 친구, 청결)는 시민에게 깃든 동안 게임 시각으로, 아니면 실제 시간으로 천천히 줄고, 가게 이용(E), 시민 대화, 집 가구 사용으로 찬다.
//   기분 = 욕구 평균과 가장 낮은 욕구, 그리고 최근 있었던 일(기분 효과)의 합. 기분이 좋을수록 행복 포인트와 능력 경험치가 잘 쌓인다.
//   집: 폰 🏠 집 앱에서 계약한 집(phone 저장소 home)을 아이소메트릭 방으로 꾸민다. 가구를 사서 놓고 돌리고 옮기고, 집에 있을 때 눌러 쓴다.
//   다른 모듈과의 약속: window 'koop:act' 이벤트 { fx, icon, k, u } (city-interact effect, npc-ui 대화가 보낸다)
//   창(집 꾸미기, 목표, 능력, 일기)은 처음 열 때 life-ui.js 로 받는다. 시작 때는 욕구 시계와 기분 알약만 돈다.
//   API: window.__game.life = { open(tab), close, toggle, state, act(fx, detail), mood() }
// 문구, 수치, 가구 목록: public/data/life.json (놀이용 설계값)
const D = document, U = p => new URL(p, D.baseURI).href, $ = id => D.getElementById(id);
const { max, min, round, floor, hypot, sqrt, random } = Math;
const cl = (v, a = 0, b = 100) => max(a, min(b, v));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const KEY = 'seoulworld-rpg.life.v1', PKEY = 'seoulworld-rpg.phone.v1', UKEY = 'seoulworld.ui.v1';
const ldJ = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
const kstDay = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const kstClock = () => { const h = window.__game?.clockH?.(), m = Math.floor(h * 60) % 1440; return h >= 0 ? String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') : new Date(Date.now() + 9 * 36e5).toISOString().slice(11, 16); }; // 일기 시각 = 게임 시계
const PILL_CSS = "#life-pill { position: fixed; left: 12px; bottom: 132px; z-index: 31; display: flex; align-items: flex-end; gap: 3px; padding: 5px 9px 6px 6px; border: 0; border-radius: 99px; background: #111827cc; box-shadow: 0 4px 14px #0004; cursor: pointer; backdrop-filter: blur(6px); } #life-pill:hover { background: #1f2937ee; } #life-pill .lp-m { font-size: 20px; line-height: 22px; margin-right: 3px; } #life-pill i { width: 5px; height: 20px; border-radius: 3px; background: linear-gradient(to top, var(--c) var(--v), #ffffff26 var(--v)); } body.photo-mode #life-pill { display: none; } body.mb-touch #life-pill { left: 8px; bottom: auto; top: calc(env(safe-area-inset-top, 0px) + 104px); padding: 4px 7px 5px 5px; }";
export const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16), c = s => cl(round(((n >> s) & 255) * f), 0, 255); return `rgb(${c(16)},${c(8)},${c(0)})`; };

export async function createLife({ G = window.__game, toast = t => G?.toast?.(t) } = {}) {
  if (G.life) return G.life;
  const J = await fetch(new URL('data/life.json', D.baseURI)).then(r => r.json()), T = J.t, st = G.st;
  const NEED = J.needs.map(n => n[0]);
  const DEF = () => ({ n: Object.fromEntries(NEED.map(k => [k, 80])), ml: {}, sk: {}, asp: null, ast: 0, hp: 0, perk: [], cnt: { eatK: [], talkU: [] },
    room: { w: 0, f: 0, it: [['bed', 0, 5, 0], ['lamp', 0, 4, 0], ['plant', 7, 0, 0]] }, log: [], day: kstDay(), owned: { w: [0], f: [0] } });
  const sv = Object.assign(DEF(), ldJ(KEY, {}));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(sv)); } catch {} };
  // 몸이 바뀌면(시민에게 깃들기, 돌아오기: public/god/body.js) 이 생활은 그 몸의 것으로 통째로 바뀐다. 신의 레벨과 권능은 따로 남는다.
  addEventListener('koop:body-save', save);
  addEventListener('koop:body', () => { for (const k of Object.keys(sv)) delete sv[k]; Object.assign(sv, DEF(), ldJ(KEY, {})); save(); pill(); refresh(); });
  const has = p => sv.perk.includes(p);
  const Q = () => G.ensureQuests?.().catch(() => null);
  const addWon = async w => { const q = await Q(); return q?.addWon ? q.addWon(w) : true; };
  const wonNow = async () => (await Q())?.state?.won ?? 0;
  const home = () => ldJ(PKEY, {})?.home || null;
  const contacts = () => ldJ(PKEY, {})?.ct || [];
  const homeD = () => { const h = home(); return h && st?.pos ? hypot(h.x - st.pos.x, h.z - st.pos.z) : Infinity; };
  const atHome = () => homeD() <= J.homeR;
  let weather = null; G.ensureWeather?.().then(w => { weather = w; }, () => {});

  // 일기: 오늘 있었던 일 (KST 날짜가 바뀌면 새로 시작)
  const log = t => { if (sv.day !== kstDay()) { sv.day = kstDay(); sv.log = []; } sv.log.push([kstClock(), t]); if (sv.log.length > 40) sv.log.shift(); };

  // 기분 효과
  const addMl = id => { const m = J.moodlets[id]; if (!m) return; const dur = m[3] * (id === 'rested' && has('nap') ? 2 : 1); sv.ml[id] = Date.now() + dur * 1e3; };
  const mls = () => { const now = Date.now(); return Object.entries(sv.ml).filter(([k, t]) => { if (t <= now || !J.moodlets[k]) { delete sv.ml[k]; return false; } return true; }); };
  const moodScore = () => {
    const v = NEED.map(k => sv.n[k]), avg = v.reduce((a, b) => a + b, 0) / v.length;
    return round(cl(0.6 * avg + 0.4 * min(...v) + mls().reduce((a, [k]) => a + J.moodlets[k][2], 0) + (has('sunny') ? 10 : 0), -50, 120));
  };
  const moodOf = s => J.moods.find(m => s >= m[0]);

  // 능력: 레벨 = floor(sqrt(xp / 20)) + 1, 최대 10
  const lvl = k => min(10, floor(sqrt((sv.sk[k] || 0) / 20)) + 1);
  const skillSum = () => J.skills.reduce((a, [k]) => a + lvl(k), 0);
  const gainSk = (k, xp) => {
    if (!k || !xp) return; const before = lvl(k), mul = (has('learner') ? 1.5 : 1) * (0.5 + cl(moodScore(), 0, 100) / 100);
    sv.sk[k] = (sv.sk[k] || 0) + xp * mul; const after = lvl(k);
    if (after > before) { const s = J.skills.find(x => x[0] === k); toast(fill(T.skillUp, { i: s[1], n: s[2], l: after })); log(fill(T.skillUp, { i: s[1], n: s[2], l: after })); addMl('levelup'); }
  };
  const addNeeds = o => { for (const k in o) { let d = o[k]; if (k === 'soc' && d > 0 && has('party')) d *= 1.5; sv.n[k] = cl(sv.n[k] + d); } };

  // 인생 목표 진행 값
  let guN = 0;
  const metric = id => id === 'eatK' ? sv.cnt.eatK.length : id === 'talkU' ? sv.cnt.talkU.length : id === 'decor' ? (sv.dec || 0) : id === 'gu' ? guN : id === 'skillSum' ? skillSum() : 0;
  const refreshGu = () => Q()?.then(q => { const s = q?.stats?.(); guN = (s?.visitedDistricts || 0) + (ldJ(UKEY, {})?.rg?.length || 0); }, () => {});
  const checkGoal = async () => {
    const a = J.asp.find(x => x[0] === sv.asp); if (!a || sv.ast >= a[5].length) return;
    if (metric(a[4]) < a[5][sv.ast]) return;
    sv.ast++; const w = J.aspWon * sv.ast, h = J.aspHp * sv.ast; sv.hp += h; await addWon(w);
    const t = fill(T.goalDone, { n: a[2], k: sv.ast, w: w.toLocaleString(), h }); toast(t); log(t); addMl('goal');
    if (sv.ast >= a[5].length) { const t2 = fill(T.goalAll, { n: a[2] }); setTimeout(() => toast(t2), 2500); log(t2); }
    save(); refresh();
  };

  // 활동 하나: 가게 효과, 대화, 집 가구가 모두 여기로 온다
  function act(fx, d = {}) {
    // 빙의(시민으로 살아보기): 그 시민의 마음 상태(public/npc/psyche.js)로 욕구를 다시 맞춘다
    // 처음 깃든 몸이거나 오래 떠나 있던 몸일 때만 보낸다 (돌아온 몸은 떠날 때 그대로)
    if (fx === 'possess') { if (d.need) for (const k of NEED) if (d.need[k] != null) sv.n[k] = cl(d.need[k]); if (d.t) log(d.t); save(); pill(); refresh(); return; }
    const a = J.acts[fx]; if (!a) return;
    const [need, ml, sk, xp] = a;
    addNeeds(need); if (ml) addMl(ml); gainSk(sk, xp);
    if (fx === 'eat' && d.k && !sv.cnt.eatK.includes(d.k)) sv.cnt.eatK.push(d.k);
    // 이 몸이 원래 알던 사람(친구, 동료, 이웃: 연락처의 r)은 '처음 이야기'가 아니다
    if (fx === 'talk' && d.u) { if (!sv.cnt.talkU.includes(d.u)) { sv.cnt.talkU.push(d.u); if (!String(d.u).includes(':fam:') && !contacts().some(c => c.u === d.u && c.r)) { addMl('newfriend'); if (d.n) log(`🤝 ${d.n} 님과 처음 이야기했어요`); } } }
    else if (ml && J.moodlets[ml]) log(`${J.moodlets[ml][0]} ${J.moodlets[ml][1]}`);
    save(); pill(); checkGoal(); refresh();
  }
  addEventListener('koop:act', e => act(e.detail?.fx, e.detail || {}));

  // 실제 시간 흐름: 1초마다 욕구 감소와 주변 상황
  const lastWarn = {}, P0 = { x: 0, z: 0 }; let lastSh = NaN, hpT = 0, lastMood = null, moodT = 0, gT = 0, saveT = 0;
  const RATE = { hun: has => has('belly') ? 0.7 : 1, ene: has => has('iron') ? 0.6 : 1, hyg: has => has('clean') ? 0.6 : 1 };
  setInterval(() => {
    if (D.hidden || !st?.pos) return;
    const p = st.pos, mv = hypot(p.x - P0.x, p.z - P0.z); P0.x = p.x; P0.z = p.z;
    const moving = st.mode === 'walk' && mv > 0.5 && mv < 40, here = atHome();
    // 깃든 동안은 그 시민의 일과 시계(게임 시각)로 줄고 찬다: 배고픔 100 -> 0 약 6시간, 에너지 깨어 있는 약 16시간 (life.json needs 6번째 값, 단순화).
    //   잠(sleep) 칸에 집에 닿아 있으면 에너지가 약 7시간에 다 차고, 집에서 쉬기(home_rest)는 에너지가 줄지 않고 조금 찬다. 신(깃들지 않음)은 예전처럼 실제 초.
    const N = G.npc, sh = N?.simH, lk = N?.life?.k || '', inSlot = N?.life?.done?.has?.(lk), slp = inSlot && (N.life.atBed || /sleep/.test(lk)), rest = inSlot && /home_rest/.test(lk);
    let gh = 0; if (Number.isFinite(sh)) { if (Number.isFinite(lastSh)) gh = (sh - lastSh + 24) % 24; lastSh = sh; if (gh > 12) gh = 0; } else lastSh = NaN;
    for (const [k, , , sec, , hr] of J.needs) {
      const f = (RATE[k]?.(has) ?? 1) * (moving && (k === 'ene' || k === 'hyg') ? 1.3 : 1);
      if (!Number.isFinite(sh) || !hr) { sv.n[k] = cl(sv.n[k] - 100 / sec * f); continue; }
      sv.n[k] = cl(sv.n[k] + (k === 'ene' && slp ? 100 / 7 : k === 'ene' && rest ? 4 : -100 / hr * f * (slp ? (k === 'hun' ? .4 : k === 'ene' ? 0 : .3) : 1)) * gh);
    }
    if (st.mode === 'fly') { sv.n.fun = cl(sv.n.fun + 0.15); if (!sv.ml.sky) addMl('sky'); }
    else if (st.mode === 'drive') { sv.n.fun = cl(sv.n.fun + 0.05); if (!sv.ml.drive) addMl('drive'); }
    if (typeof st.seat === 'function') sv.n.ene = cl(sv.n.ene + 0.3);
    if (here) { sv.n.ene = cl(sv.n.ene + 0.05); if ((sv.dec || 0) >= 40) addMl('cozy'); }
    if (weather?.mode === 'rain' && st.mode === 'walk' && !here && !G.interact?.open) addMl('rain');
    for (const [k, i, , , tip] of J.needs) if (sv.n[k] < 20 && !(lastWarn[k] > performance.now() - 18e4)) { lastWarn[k] = performance.now(); toast(fill(T.lowWarn, { i, t: tip })); }
    const s = moodScore(), m = moodOf(s);
    if ((hpT += 1) >= 60) { hpT = 0; sv.hp += s >= 80 ? 3 : s >= 60 ? 2 : s >= 40 ? 1 : 0; }
    // 기분 알림은 기분이 나빠질 때만 (지쳤어요 이하, 나머지는 알약에만)
    if (lastMood && m[0] < lastMood[0] && m[0] < 40 && performance.now() - moodT > 6e4) { moodT = performance.now(); toast(`${m[1]} ${fill(T.moodUp, { m: m[2] })}`); }
    lastMood = m;
    if ((gT -= 1) <= 0) { gT = 20; refreshGu(); checkGoal(); }
    if ((saveT -= 1) <= 0) { saveT = 10; save(); }
    pill(); if (ui?.isOpen && ui.tab === 'me' && hpT % 5 === 0) ui.render();
  }, 1000);

  // 화면 왼쪽의 작은 기분 알약: 누르면 창이 열린다 (스타일은 여기 작게, 창 스타일 life.css 는 처음 열 때)
  D.head.appendChild(Object.assign(D.createElement('style'), { textContent: PILL_CSS }));
  const pillEl = D.createElement('button'); pillEl.type = 'button'; pillEl.id = 'life-pill'; pillEl.title = `${T.pill} (Shift+J)`;
  pillEl.onclick = () => toggle(); D.body.appendChild(pillEl);
  let pillH = '';
  function pill() {
    const m = moodOf(moodScore());
    const h = `<span class=lp-m>${m[1]}</span>` + J.needs.map(([k, i]) => `<i title="${i}" style="--v:${sv.n[k].toFixed(0)}%;--c:${sv.n[k] < 20 ? '#ef4444' : sv.n[k] < 45 ? '#f59e0b' : '#22c55e'}"></i>`).join('');
    if (h !== pillH) pillEl.innerHTML = pillH = h; // 바뀔 때만 DOM을 건드린다
  }
  pill();

  // 창: 처음 열 때 life-ui.js 를 받는다
  let ui = null, uiP = null;
  const ctx = { G, J, T, st, sv, save, toast, has, addWon, home, contacts, homeD, atHome, log, addMl, mls, moodScore, moodOf, lvl, gainSk, addNeeds, metric, checkGoal, refreshGu, pill };
  const loadUi = () => (uiP ||= import(U('life/life-ui.js')).then(m => m.mountUi(ctx)).then(u => (ui = u), e => { uiP = null; throw e; }));
  const refresh = () => { if (ui?.isOpen) ui.render(); };
  const show = t => loadUi().then(u => u.show(t), () => {});
  const close = () => ui?.close();
  const toggle = t => (ui?.isOpen && (!t || t === ui.tab) ? close() : show(t));

  // 입력: Shift+J, Esc, 방에서 R 회전
  addEventListener('keydown', e => {
    if (D.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement.tagName)) return;
    if (e.code === 'KeyJ' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) toggle(); }
    else if (ui?.isOpen) ui.key(e);
  }, true);
  G.ensureUi?.().then(u => { u.addBusy?.(() => !!ui?.isOpen); u.addHelp?.(T.helpT, T.help); }, () => {});
  // 폰 앱
  const app = { id: 'life', e: '🙂', l: '생활', c: '#db2777', render: ui => {
    const s = moodScore(), m = moodOf(s), a = J.asp.find(x => x[0] === sv.asp), op = t => () => { ui.close?.(); show(t); };
    return ui.card(`${m[1]} ${m[2]}`, ui.m(J.needs.map(([k, i, l]) => `${i} ${l} ${sv.n[k].toFixed(0)}`).join(', ')))
      + (a ? ui.card(`${a[1]} ${a[2]}`, ui.m(fill(T.stage, { k: min(sv.ast + 1, a[5].length), c: metric(a[4]), g: a[5][min(sv.ast, a[5].length - 1)] }))) : '')
      + ui.btn('🙂 나의 생활 열기', op('me'), 'g') + ui.btn('🏡 우리 집 꾸미기', op('home'), 'k') + ui.btn('🌟 인생 목표', op('goal'), 'k') + ui.note(`💖 ${round(sv.hp)}. 컴퓨터에서는 Shift+J 로도 엽니다.`);
  } };
  (G.phoneApps ||= []).push(app);
  if (D.querySelector('.ph-hb')) G.phone?.().then(p => p.addApp?.(app), () => {});

  // 집 가구 한 번 쓰기 (public/home 3D 실내): [동사, 욕구 변화, 기분 효과, 능력, 경험치]
  function apply(u, t) { const [verb, need, ml, sk, xp] = u; addNeeds(need); if (ml) addMl(ml); gainSk(sk, xp); log(t || verb); save(); pill(); checkGoal(); refresh(); }
  // 우리 집 3D 실내: 계약한 집 건물 가까이(30m)에서 E로 들어간다. 모듈은 처음 들어갈 때 받는다
  let homeP = null;
  G.enterHome = async () => {
    const h = home(); if (!h) { toast(T.homeNone); return false; }
    if (hypot(h.x - st.pos.x, h.z - st.pos.z) > 30) { await G.teleport?.(h.x, h.z); await new Promise(r => setTimeout(r, 1500)); }
    return (homeP ||= import(U('home/home.js')).then(m => m.createHome(G)).catch(e => { homeP = null; throw e; })).then(m => m.enter());
  };
  G.ensureInteract?.().then(ci => ci?.register?.({ near(x, z, out) {
    const h = home(); if (!h || G.home?.active || st.mode !== 'walk') return;
    const d = hypot(h.x - x, h.z - z); if (d < 30) out.push({ kind: 'home', d, r: 30, low: 1, icon: '🏠', label: T.homeIn, run: () => G.enterHome() });
  } }), () => {});
  return (G.life = { open: show, close, toggle, act, apply, enterHome: () => G.enterHome(), state: sv, mood: () => ({ score: moodScore(), label: moodOf(moodScore())[2] }), get isOpen() { return !!ui?.isOpen; } });
}
