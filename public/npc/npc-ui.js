// 시민 서랍(대화, 소문, 관계도), 브라우저 AI 선택, 시민으로 살아보기. 메인 번들 밖 모듈이라 JS 예산에 들지 않는다.
// src/npc/index.js가 템플릿을 읽은 뒤 불러오며, 필요한 함수와 상태(S, 게터와 세터)를 X로 넘긴다.
import { dailyNeeds, sleepPeriod, syncDay, SECONDS_PER_HOUR } from './daily-life.js';
import { dialectHtml, DIALECT_CSS } from './dialect.js';
import { regionText } from './regional-citizen.js';
import { citizenAvatar } from './citizen-avatar.js';
const meal = (k, h) => k === 'lunch_local' && h < 10 ? 'breakfast_local' : k === 'lunch_local' && h >= 16 ? 'dinner_local' : k; // 식사 칸 이름은 시각으로 (아침 10시 전, 저녁 16시 뒤)
const { round, max, atan2 } = Math, D = document;
export function create(X) {
  const {
    S, T, ui, social, hvr, esc, cls, d2, f, H, el, fmtTpl, fmtClk, fmtA, HONORIFIC_REGISTERS, NemotronBridge, selectHonorificRegister,
    hashString, addMem, mkO, isKid, npkTrait, spkTp, planAt, cl, rd, ldJ, svJ, mkEl, NID, NK, NT, KEY, getKey, getMem, saveMem, chatMap,
    pAff, actIds, findAg, findNpc, noOcc, occOf, todOf, effW, effH, destFor, swFor, setNav, track, closeDrawer, setOpen, bump,
    stepSocialNow, refreshActive, poolFor, toLL, toX, toZ, drawerEl, tickerEl, promptEl, bub, st, env, onToast, show, dia,
  } = X;
  // 지방 말씨 줄 모양(npc/dialect.js)
  if (D?.head?.appendChild && !D.getElementById?.('npc-dia-css')) { const s = D.createElement('style'); s.id = 'npc-dia-css'; s.textContent = DIALECT_CSS; D.head.appendChild(s); }
  let cfg = { ...ui.dc }, relIdx = 0;
  const statTxt = () => { const t = hvr[0] + social._s[1], v = hvr[1] + social._s[2]; return f(15, [t, rd(100 - (t ? v / t * 100 : 0), 1)]); };
  const encV = e => [esc(e.aName), esc(e.bName), e.expectedRegister, HONORIFIC_REGISTERS[e.expectedRegister]?.nameKo || '', fmtA(e.affinity), e.diffused ? ui.f[2] : '', esc(e.reply)];
  const ctxFor = n => {
    const h = effH(), w = effW(), ag = findAg(n.uuid), sw = ag || swFor(n, h, w), tg = sw.target;
    return mkO(14, [todOf(), h, w, ag?.activity || sw.activity || T?.sp.ra[sw.regime] || NID[2], tg.label, n.anchors.shelter.label || tg.label, sw.spawnTag, sw.weight, ...(ag ? toLL(ag.x, ag.z) : [rd(tg.lat, 4), rd(tg.lon, 4)])]);
  };
  const interFor = n => {
    const p = ui.ir[relIdx] || ui.ir[0], b = pAff.get(n.uuid) || 0;
    const me = life?.n, nb = me && me.districtShort === n.districtShort ? .25 : 0;
    return { ...p, age: me ? me.age : p.age ?? n.age, familiarity: cl((p.familiarity ?? .15) + b + nb, 0, 1), relation: b >= .5 && p.relation === NT[6] ? NT[7] : p.relation };
  };

  const exportJsonl = () => {
    const rows = [...social.feed, { type: T.soc.ev[3], ...social.diffusionReach(social.activeTopic, actIds()), edges: [...social.edges.values()] }];
    const u = URL.createObjectURL(new Blob(rows.map(r => JSON.stringify(r) + '\n')));
    mkEl('a', { href: u, download: ui.f[18] }).click(); setTimeout(() => URL.revokeObjectURL(u), 999); onToast?.(f(3, [rows.length]));
  };

  function render(q = '', ctxIn) {
    if (!ui || !S.open) return;
    const RD = ui.rd, at = social.activeTopic;
    if (S.sel) {
      const n = S.sel, c = ctxIn || ctxFor(n), ir = interFor(n), r = selectHonorificRegister(n, ir, ir), pf = pAff.get(n.uuid) || 0, rb = el(NK[2]), sb = el(NK[3]), kd = isKid(n);
      const om = occOf(n), hb = npkTrait(n).join(', '), ll = n.anchors.leisure?.label || c.placeLabel;
      const D2 = { ...n, ...c, ...r, om, hb, ll, rb: kd ? T.ch.tag : RD.rel[pf >= .5 ? 2 : pf > .08 ? 1 : 0], hl: n.anchors.home.label, rn: c.weather === NK[26] ? '☔ ' : '', ak: ui.ak[c.activity] || c.activity, rl: n.rel?.map(([u, k]) => ui.rn[k] + ' ' + findNpc(u)?.displayName).join(', ') || '-', hv: hvr[1] ? `⚠ ${rd(hvr[1] / hvr[0] * 100, 1)}%` : ui.f[20], tr: ui.tr[cfg.tier], st: statTxt() };
      // 하루 일과: 생활 시뮬레이션 시민은 집, 직장 이야기(persona)와 일정표를, 이름 있는 시민은 구운 일정표(plan)를 보여준다
      // 생활 시뮬 시민: 근처에 보이는 아는 사람(가족, 동료, 학교 친구, 이웃)과 오늘 만난 횟수 (npc-sim.js tick)
      D2.ties = [...new Set([...(n.ties || []).map(([m, k]) => m + '(' + (ui.tie?.[k] || k) + ')'), ...Object.entries(n.met || {}).map(([m, v]) => m + ' ' + v + '회 만남')])].slice(0, 4).join(', ') || '-';
      D2.routine = (n.plan || []).filter(p => p[2] !== 'home_rest').slice(0, 6).map(p => fmtClk(p[0]) + ' ' + (ui.ak[meal(p[2], p[0])] || p[2])).join(', ') || '-';
      D2.bio = n.sim ? n.persona : fmtTpl(ui.bio[kd ? 0 : noOcc(n) ? 2 : 1], D2);
      for (const [k, t] of ui.tx) el(k).textContent = fmtTpl(t, D2);
      el(NK[15]).className = NID[7] + (hvr[1] ? 'warn' : 'ok');
      rb.style.display = kd ? 'none' : '';
      const onR = S.ride?.n === n && !S.ride.m, onS = S.ride?.n === n && S.ride.m === 1;
      cls(rb, 'on', onR); rb.textContent = fmtTpl(onR ? RD.btnOn : RD.btn, [(onR ? ride : findAg(n.uuid)?.rd || destFor(n)).l]);
      cls(sb, 'on', onS); sb.textContent = fmtTpl(onS ? RD.sOn : RD.sBtn, [ll]);
      const lb = el('live'); if (lb) { lb.style.display = kd ? 'none' : ''; cls(lb, 'on', life?.n === n); lb.textContent = fmtTpl(LV[+(life?.n === n)], [n.displayName]); }
      H(NK[21], ui.kv.map(([k, t]) => f(6, [k, esc(fmtTpl(t, D2))])).join(''));
      H(NK[20], getMem(n).retrieve(mkO(31, [q || at || c.placeLabel, Date.now(), c.lat, c.lon, 3])).map(x => f(7, [0, esc(x.memory.text)])).join(''));
      const ec = el(NK[19]); ec.innerHTML = (chatMap.get(n.uuid) || []).map(m => f(10, [(m.r ? ' user' : '') + (m.o ? ' old' : ''), (m.d || '') + esc(m.t), m.g ? f(11, [esc(m.g)]) : ''])).join(''); ec.scrollTop = ec.scrollHeight;
    }
    const r = social.diffusionReach(at, actIds()), sp = el(NK[6]), svg = el(NK[18]), pos = new Map(), C = ui.zc;
    H(NK[16], f(23, [S.modeLbl, fmtClk(effH()), S.active.length + S.crowd.length, social.edges.size, r.reached, r.total || S.active.length, S.curGu || S.active[0]?.npc.districtShort || T.pr.d.dist]));
    H(NK[17], social.feed.length ? social.feed.slice(0, 6).map(e => f(8, encV(e))).join('') : ui.f[9]);
    cls(el(NK[5]), 'on', S.rainShock); sp.textContent = fmtTpl(NT[1], [S.speedMult]); cls(sp, 'on', S.speedMult > 1);
    if (!svg) return;
    let out = ui.f[26];
    for (const a of S.active) pos.set(a.npc.uuid, [rd(90 + cl((a.x - S.lastPX) * .72, -76, 76), 1), rd(48 + cl((a.z - S.lastPZ) * .36, -36, 36), 1), a]);
    for (const e of social.edges.values()) { const p = pos.get(e.a), q2 = pos.get(e.b); if (p && q2) out += f(27, [p[0], p[1], q2[0], q2[1], e.sharedTopics?.length ? C.tp : C.e, rd(.7 + cl((e.affinity + 1) * .9, 0, 1.8), 1)]); }
    for (const [u, [px, py, a]] of pos) {
      const s = S.sel?.uuid === u, c = a.talkT > 0 ? C.t : a.specT > 0 ? C.r : at && social.hasTopic(u, at) ? C.tp : (C[a.zone] || C[NT[4]]);
      out += f(28, [px, py, s ? 4.4 : 3.2, c, s ? C.s : C.d, s ? 1.4 : .8, esc(a.npc.displayName), esc(u)]);
    }
    svg.innerHTML = out;
  }

  const injectTopic = (raw, quiet) => {
    const n = S.sel || S.nearest?.npc || S.active[0]?.npc, txt = (raw || T?.soc.tp[0] || '').trim(), c = n && txt && ctxFor(n);
    const ev = c && social.injectTopic(n, txt, mkO(32, [getMem(n), c.lat, c.lon, c.placeLabel]));
    if (!ev) return null;
    !quiet && onToast?.(f(4, [n.displayName, spkTp(ev.topic)])); stepSocialNow(8, 10); render(ev.topic); return ev;
  };

  const actF = [closeDrawer, exportJsonl, () => S.sel && setNav(S.sel), () => S.sel && setNav(S.sel, 1), () => injectTopic(el(NK[22])?.value),
    () => { S.rainShock = !S.rainShock; st?.pos && refreshActive(st.pos.x, st.pos.z, todOf(), effW()); onToast?.(f(5, [S.rainShock ? 'ON' : 'OFF'])); render(); },
    () => { S.speedMult = S.speedMult < 10 ? 10 : S.speedMult < 60 ? 60 : 1; S.simClockH = S.speedMult > 1 ? effH() : null; render(); }];
  drawerEl.onclick = ({ target: t }) => {
    const nd = t.closest?.(NID[9]); if (nd) return void selectCitizen(findNpc(nd.dataset.u));
    const idx = NK.indexOf(t.id?.slice(3));
    if (t === drawerEl) closeDrawer(); else if (t.id === 'ni-live') liveAs(S.sel); else if (idx >= 0 && idx < 7) actF[idx](); else if (t.tagName === 'BUTTON' && t.closest(NID[8])) void sendUtterance(t.textContent);
  };
  drawerEl.onchange = ({ target: { id, value: v } }) => {
    const k = id.slice(3), tv = v.trim();
    if (k === NK[7]) selectCitizen(findNpc(v));
    else if (k === NK[8]) { relIdx = +v; render(); }
    else if (k === NID[6]) try { tv ? (sessionStorage[KEY] = tv) : sessionStorage.removeItem(KEY); } catch {}
    else { cfg[k.slice(2)] = tv || cfg[k.slice(2)]; if (k === NK[9]) { if (v > NID[3]) el(NID[5]).value = cfg.endpoint = ui.dc[NK[v === NID[4] ? 10 : 11]]; el('c-model').value = cfg.model = ui.dc[v === LM ? 'wm' : 'model']; lmPick(v === LM); render(); } else if (k === 'c-model' && cfg.tier === LM) lmPick(1); }
  };
  drawerEl.onsubmit = e => { e.preventDefault(); const i = el(NK[23]), v = i?.value.trim(); if (v) { i.value = ''; void sendUtterance(v); } };

  // 시민으로 살아보기: 고른 시민의 모습, 나이, 동네로 바꾸고 그 사람의 하루 계획(routines.json)을 따라 산다.
  // 게임 시계는 실제 90초에 1시간씩 흐르고, 계획 블록의 장소에 닿으면 보상을 받는다. 다른 시민은 그 나이에 맞춰 말을 건다.
  let life = null, LV;
  const lifeKey = KEY + '.life', G = () => window.__game, todIdx = h => (h < 6.5 || h >= 19.5 ? 2 : h < 10 ? 3 : h < 17 ? 0 : 1);
  let lx = null, lxP = null;
  const WT = '💳 자리 비운 사이 {n} 씨의 통장: 월급 +{i}, 저축 -{s}, 생활비 -{o} (추정)', WT0 = '💳 자리 비운 사이 {n} 씨가 생활비로 {o}를 썼어요 (추정)';
  // 신과 몸 (public/god/body.js): 깃들면 욕구, 지갑, 연락처, 집, 관계가 그 시민의 것으로 바뀌고, 돌아오면 나의 캐릭터('me') 것으로 돌아온다
  const BP = import(/* @vite-ignore */ new URL('god/body.js', D.baseURI).href).catch(() => null);
  const bodyTo = (id, n) => BP.then(B => B?.switchTo(id, n, { find: findNpc, toXZ: (la, lo) => [toX(lo), toZ(la)] }) || { fresh: false, away: 0 });
  function liveAs(n, quiet, hr) {
    const L = ui.lv, g = G();
    // 조용한 호출(시작 빙의, 이어하기)이 이미 깃든 같은 시민을 다시 부르면 아무것도 안 한다. 예전엔 토글로 풀려서 시작하자마자 '하루를 마치고 돌아왔어요'가 떴다
    if (life && quiet && n && life.n.uuid === n.uuid) return;
    if (life) { const was = life; life = null; S.simClockH = null; try { localStorage.removeItem(lifeKey); } catch {} cls(tickerEl, 'show', 0); hudMe(1);
      lx?.end(); lx = null; // 돌아올 때 스카이 슈트는 비행 중일 때만 (슈트는 탈것처럼 비행에만 입는다. 예전 저장값 suit 때문에 시작부터 슈트를 입던 버그)
      g?.avatar?.apply(ldJ(L.ak) || { face: 1, mouth: 1 }, false); g?.setSkinMode?.(g?.st?.mode === 'fly' ? 'suit' : 'avatar', true);
      if (was.n === n || !n) { void bodyTo('me'); onToast?.(fmtTpl(L.end, [was.n.displayName])); render(); return; } }
    if (!n) { void bodyTo('me'); return; }
    if (isKid(n) || !n.plan || String(n.uuid).includes(':fam:')) return; /* 깃든 몸의 가족(family.js)은 그 몸에 딸린 추정 인물이라 깃들 수 없다 */
    g?.setSkinMode?.('avatar', true);
    // 길에서 보던 그 시민의 몸: 거리 NPC와 같은 부품, 같은 피부, 머리색, 옷 색, 안경 (public/avatar/look.js)
    g?.avatar?.apply(findAg(n.uuid)?.avatar ?? S.crowd?.find(a => a.npc?.uuid === n.uuid)?.avatar ?? citizenAvatar(n), false);
    life = { n, done: new Set(), k: '' }; lx || lxP || (lxP = import(/* @vite-ignore */ new URL('npc/npc-life.js', D.baseURI).href).then(m => m.create({ g, ui, coll: X.coll, toast: onToast, find: findNpc, active: () => S.active })).then(x => { lxP = null; life ? (lx = x) : x.end(); }, () => { lxP = null; })); /* 한 번만 불러온다 (두 번 부르면 자동 생활 버튼이 남아 '나'에게도 보였다) */ S.simClockH = hr ?? (quiet ? S.simClockH ?? effH() : n.plan.find(r => r[2] !== 'home_rest')?.[0] ?? effH());
    try { localStorage[lifeKey] = n.uuid; } catch {}
    import(/* @vite-ignore */ new URL('home/famout.js', D.baseURI).href).then(m => m.start(g)).catch(() => {}); /* 가족의 출근, 등교 길 (집 근처에서만 계산) */
    // 빙의: 그 시민의 마음 상태가 나의 생활 욕구의 시작값이 된다 (외로우면 친구, 스트레스면 에너지와 재미가 낮게)
    //   처음 깃든 몸이나 오래(AWAY_H) 떠나 있던 몸만 맞춘다. 금방 돌아온 몸은 떠날 때 그대로 (조용한 이어하기도 같은 규칙)
    bodyTo(n.uuid, n).then(r => { const seed = r.fresh || r.away > 6, x = r.settle;
      // 떠나 있던 사이 이 사람이 스스로 산 몫: 월급이 들어오고 생활비가 나갔다 (body.js settleWallet, 단순화)
      if (x && !quiet && (x.inc || x.out)) { const w = v => v.toLocaleString() + (window.__i18n?.on ? ' won' : '원'), W = x.pay ? WT : WT0; setTimeout(() => onToast?.((window.__i18n?.tr?.(W) ?? W).replace('{n}', n.displayName).replace('{i}', w(x.inc)).replace('{s}', w(x.save)).replace('{o}', w(x.out))), 4200); } if (quiet && !seed) return; return syP().then(() => { if (life?.n !== n) return; const s = PY?.state(n), p = s?.p, U = SJ?.ui || {};
      const v = seed && n.sim && dailyNeeds(n, S.simClockH ?? effH());
      const need = seed && p ? { soc: p.lonely && !s.r.friend ? 25 : p.iso ? 45 : 70, ene: p.stress ? 40 : p.timePoor ? 50 : 75, fun: p.ls <= 5 ? 35 : p.ls >= 8 ? 80 : 60, hun: 70, hyg: 80 } : void 0;
      // 초기 몸에만 오늘의 식사와 수면, 만남을 반영한다. 저장된 몸으로 돌아오면 그대로 이어 간다.
      if (need && v) {
        need.hun = round(v.hun * 100);
        for (const k of ['ene', 'soc', 'fun']) need[k] = round(need[k] * .35 + v[k] * 65);
      }
      const tx = p ? fmtTpl(U.live, [n.displayName, SJ.sitT?.[s.r.friend ? 'relief' : s.t.sit] || '', p.ls]) : '';
      dispatchEvent(new CustomEvent('koop:act', { detail: { fx: 'possess', need, t: tx, quiet: !!quiet } })); quiet || !tx || setTimeout(() => onToast?.(tx), 2600); }); });
    const hm = n.anchors.home; if (!quiet) { void g?.teleport?.(toX(hm.lon), toZ(hm.lat)); onToast?.(fmtTpl(L.go, [n.displayName, hm.label])); closeDrawer(); }
    render();
  }
  // 한 줄 "다음": 갈 만한 소원 장소(2 km 안) > 지금 일과(위 줄에 이미 있음) > 일과를 마쳤으면 가장 낮은 욕구. 거리와 방향, 멀면 탈것 (7차 비평)
  function nextLine(g, px, pz, slotDone, dir) {
    const L = ui.lv, w = g?.wishAt, sp = s => `<span>${esc(s)}</span>`;
    if (L.nx && w && Number.isFinite(w.x)) { const d = round(d2(w.x, w.z, px, pz)); if (d <= 2000) return `<br>${sp(L.nx)}: ${sp(L.nxW)} <span translate="no">${esc(w.label || '')}</span> ${d}m ${dir(w.x, w.z)}${d > 1200 ? ', ' + sp(L.nxFar) : ''}`; }
    const N = g?.life?.state?.n; if (!L.nx || !slotDone || !N) return '';
    const lo = Object.keys(L.nxN || {}).filter(k => N[k] < 50).sort((a, b) => N[a] - N[b])[0];
    return lo ? `<br>${sp(L.nx)}: ${sp(L.nxN[lo])}` : '';
  }
  function lifeStep(dt, px, pz) {
    cls(tickerEl, 'show', 0);
    const L = ui.lv, n = life.n, h = S.simClockH = ((S.simClockH ?? effH()) + dt / SECONDS_PER_HOUR) % 24, b = planAt(n, h), ti = todIdx(h), g = G();
    const today = syncDay(life, h);
    life.sleeping = b && sleepPeriod(n, b, h);
    if (env && (env.pinnedTod || env.tod !== L.t[ti])) env.applyTod(ti, true);
    if (!b) return;
    const an = n.anchors[b[3]] || n.anchors.home, tx = toX(an.lon), tz = toZ(an.lat), d = round(d2(tx, tz, px, pz)), k = b[0] + b[2];
    life.atBed = life.sleeping && d <= 45;
    if (k !== life.k) { life.k = k; if (!life.done.has(k)) onToast?.(fmtTpl(L.now, [fmtClk(h), ui.ak[meal(b[2], b[0])] || b[2], an.label])); }
    const dir = (x, z) => ui.rd.dirs[round(((atan2(x - px, pz - z) * 57.3 + 360) % 360) / 45) & 7], ak = ui.ak[meal(b[2], b[0])] || b[2];
    const pay = (xp, won, m, mt, la, lo) => {
      // 경험치는 신에게, 돈은 지금 몸의 지갑으로 (quests 모듈을 거쳐야 메모리 값과 저장값이 어긋나지 않는다)
      g?.ensureQuests?.().then(q => q?.addXp?.(xp, won), () => {});
      if (m) { addMem(getMem(m), mt, Date.now(), .85, la, lo, ['p']); saveMem(m); }
    };
    const fin = () => { if (life?.done !== today || today.has(k)) return; life.done.add(k); pay(40, 2e3, n, fmtTpl(L.mem, [an.label, ak]), an.lat, an.lon); onToast?.(fmtTpl(L.done, [ak, an.label])); };
    lx?.step(dt, { n, b, an, tx, tz, d, h, sleeping: life.sleeping, done: life.done.has(k), fin, rain: effW() === NK[26], adv: m => { S.simClockH = (S.simClockH + m / 60) % 24; } });
    if (d <= 45 && !life.done.has(k) && !lx?.owns?.(b[2])) fin(); // 자동 생활이 맡은 일(점심, 커피, 장보기, 수다)은 그 일을 마쳐야 끝난다
    // 작은 사건: 출근,업무 블록 절반이 지나도 멀면 직장 전화, 자유 시간엔 가까운 이웃의 심부름 부탁, 비 오면 옆 사람에게 우산.
    if (/comm|work/.test(b[2]) && !life.done.has(k) && life.lw !== k && h - b[0] > (b[1] - b[0]) * .5 && d > 300) { life.lw = k; onToast?.(fmtTpl(L.late, [an.label])); }
    const q = life.q, nb = S.active.find(a => a.npc !== n && !isKid(a.npc) && d2(a.x, a.z, px, pz) < 12), nr = nb && d2(nb.x, nb.z, px, pz);
    if (!q && (life.qT = (life.qT || 0) + dt) > 100 && !/comm|work|home/.test(b[2]) && nr && nr < 12) {
      const op = S.citizens.flatMap(c => L.qa.map(k => c.anchors[k]).filter(t => t && (t.d = d2(toX(t.lon), toZ(t.lat), px, pz)) > 120 && t.d < 900)), to = op[hashString(nb.npc.uuid) % op.length], qx = to && toX(to.lon), qz = to && toZ(to.lat);
      if (to) { life.q = { m: nb.npc, l: to.label, x: qx, z: qz }; onToast?.(fmtTpl(L.ask, [nb.npc.displayName, to.label])); }
      life.qT = 0;
    }
    if (q && d2(q.x, q.z, px, pz) <= 30) { life.q = null; pAff.set(q.m.uuid, cl((pAff.get(q.m.uuid) || 0) + .2, 0, 1)); pay(60, 3e3, q.m, fmtTpl(L.qmem, [q.l])); onToast?.(fmtTpl(L.qdone, [q.m.displayName])); }
    if (effW() === NK[26] && nr && nr < 2.6 && !(life.um ||= new Set()).has(nb.npc.uuid)) {
      const m = nb.npc; life.um.add(m.uuid); pAff.set(m.uuid, cl((pAff.get(m.uuid) || 0) + .15, 0, 1)); pay(15, 0, m, L.umem); onToast?.(fmtTpl(L.um, [m.displayName]));
    }
    // 8차: 화면 아래 띠(#npc-ticker)는 폰에서 조이스틱과 버튼을 덮어 없앴다. 같은 내용은 장소 카드(#hud) 안 한 줄로 옮긴다
    //   (장소 카드를 눌러 펼칠 때만). 0.5초마다, 글이 바뀔 때만 고친다
    if ((life.hT = (life.hT || 0) - dt) > 0) return; life.hT = .5;
    const me = hudMe(); if (!me) return;
    const ht = fmtTpl(L.tk, [esc(n.displayName), n.age, esc(occOf(n)), fmtClk(h), esc(ak), esc(an.label), life.done.has(k) ? L.ok : d + 'm ' + dir(tx, tz)])
      + (life.q ? '<br>' + fmtTpl(L.qtk, [esc(life.q.m.displayName), esc(life.q.l), round(d2(life.q.x, life.q.z, px, pz)) + 'm ' + dir(life.q.x, life.q.z)]) : nextLine(g, px, pz, life.done.has(k), dir));
    if (me.dataset.h !== ht) { me.dataset.h = ht; me.innerHTML = ht; }
    me.hidden = false; hudB();
  }
  // 장소 카드 안 '지금 이 사람' 줄 (#hud-me). 띠를 지울 때 함께 지운다
  function hudMe(off) {
    const hud = D.getElementById('hud'); let me = D.getElementById('hud-me');
    if (off) { me?.remove(); return null; }
    if (!me && hud) { me = D.createElement('div'); me.id = 'hud-me'; me.className = 'sub'; me.hidden = true; hud.append(me); if (!hud.dataset.hb) { hud.dataset.hb = 1; hud.addEventListener('click', () => requestAnimationFrame(hudB)); globalThis.ResizeObserver && new ResizeObserver(hudB).observe(hud); } }
    return me;
  }
  // 펼친 장소 카드 바로 아래 자리 (알림이 카드에 가리지 않게). 글이 한 줄 늘어도 겹치지 않게 한 줄(16 px) 더 띄운다
  function hudB() { const hud = D.getElementById('hud'); if (hud?.classList.contains('xp')) D.body.style.setProperty('--hudb', round(hud.getBoundingClientRect().bottom + 24) + 'px'); }

  // 브라우저 내장 AI (tier3, 선택 기능): 고른 사람만 public/llm/npc-llm.js와 모델을 받는다. 준비 전에는 미리 써둔 대사로 대답한다.
  const LM = 'tier3', lmKey = KEY + '.llm', lmMod = () => import(/* @vite-ignore */ new URL('llm/npc-llm.js', D.baseURI).href);
  const lmGet = () => lmMod().then(m => m.get(cfg.model, t => H('tier', t)), () => 0);
  const lmPick = on => { try { on ? (localStorage[lmKey] = cfg.model) : localStorage.removeItem(lmKey); } catch {} on && lmGet(); };

  // 대본 대화 다양화: 플레이어 말의 의도(인사, 밥, 날씨, 약속 등)를 골라 templates.json ci 문장으로 답하고,
  // 같은 시민에게 최근 한 말은 되풀이하지 않는다. 브라우저 AI를 켠 경우에는 그 답을 그대로 쓴다.
  const CI = T.ci; CI && (CI.rx ||= CI.order.map(k => [k, RegExp(CI.re[k], 'i')])); // templates.json ci, 템플릿과 함께 받는다
  const said = new Map(), JS = { '이에요': '예요', '이야': '야', '이라': '라', '이네': '네', '이었': '였', '이 ': '가 ' };
  const fillC = (s, v) => s.replace(/\{(\w+)\}(이에요|이야|이라|이네|이었|이 )?/g, (_, k, j) => {
    const x = String(v[k] ?? ''), q = x.charCodeAt(x.length - 1) - 0xAC00;
    return x + (j ? (q >= 0 && q < 11172 && q % 28 === 0 ? JS[j] : j) : '');
  });
  function vary(n, c, text, lv, rep) {
    const rc = said.get(n.uuid) || [], pick = a => { const fr = a.filter(x => !rc.includes(x)); return (fr.length ? fr : a)[Math.random() * (fr.length || a.length) | 0]; };
    if (CI) {
      const h = effH(), P = CI[lv === 'L0' ? 'c' : 'p'], u = String(text).trim(), it = u !== ui.gr && CI.rx.find(([, r]) => r.test(u))?.[0];
      const nx = n.plan?.find(r => r[0] > h && r[2] !== 'home_rest'), an = n.anchors || {};
      const v = { o: occOf(n), d: n.districtShort || n.district, p: c.placeLabel, h: an.home?.label, l: an.leisure?.label || c.placeLabel, k: an.work?.label || c.placeLabel,
        t: CI.tod[h < 5 ? 0 : h < 11 ? 1 : h < 14 ? 2 : h < 18 ? 3 : h < 21 ? 4 : 5], a: ui.ak[c.activity] || c.activity, wx: CI.wxk[c.weather] || T.wk[c.weather] || c.weather,
        x: nx ? fmtClk(nx[0]) + ' ' + (CI.xk[nx[2]] || ui.ak[nx[2]]) : CI.xk.home_rest, q: u.replace(/["'<>]/g, '').slice(0, 14) };
      // 대화 중간에 다시 인사하는 기본 문장(t0 3번 묶음)은 맞장구 문장으로 바꾼다.
      const hiAgain = u !== ui.gr && rc.length && T.t0[lv]?.[3]?.some(t => rep.startsWith(t.split('{')[0]));
      if (it || hiAgain || rc.includes(rep)) rep = fillC(pick(P[it] || P.any), v);
    }
    rc.push(rep); rc.length > 8 && rc.shift(); said.set(n.uuid, rc);
    return rep;
  }

  // 시민 자기 이야기(public/npc/npc-story.js): 하루, 일, 동네, 가족, 요즘 일을 물으면 그 시민의 시뮬레이션 상태로 답한다.
  // 정치, 선거, 정책 질문은 브라우저 AI에도 넘기지 않고 일상 이야기로 돌린다. AI 답에 정치 이야기가 섞이면 자기 이야기로 바꾼다.
  // 처음 말을 걸 때만 불러온다 (게임 시작과 매 프레임 비용 0)
  // 마음 모형(public/npc/psyche.js, docs/research/PSYCHE.md)도 함께 받는다: 기분, 외로움, 스트레스가 대화와 말벗 보상, 빙의 시작 상태에 들어간다
  let SY = null, syQ = null, PY = null, SJ = null;
  const syP = () => syQ ||= Promise.all([import(/* @vite-ignore */ new URL('npc/npc-story.js', D.baseURI).href), fetch(new URL('data/npc/stories.json', D.baseURI)).then(r => r.json()),
    import(/* @vite-ignore */ new URL('npc/psyche.js', D.baseURI).href).then(m => m.load(D.baseURI, { rain: () => effW() === NK[26] })).catch(() => null)])
    .then(([m, j, py]) => (PY = py, SJ = j, SY = m.create(j, { now: effH, findAg, hobby: n => npkTrait(n)[0], ak: k => ui.ak[k] || k, tie: k => ui.tie?.[k] || k, psy: py ? n => py.state(n) : void 0 })), () => null);
  // 말벗: 외롭거나 고립된 시민과 진짜로 이야기를 나누면(인사 말고) 하루 한 번 그 시민의 외로움이 풀리고, 3일째에는 단골 이웃이 된다
  function comfort(n, lv) {
    const k = PY && !isKid(n) ? PY.comfort(n) : 0; if (!k) return '';
    const s = PY.state(n), U = SJ.ui || {};
    onToast?.(fmtTpl(k === 2 ? U.friend : s.p.lonely ? U.comfort : U.visit, [n.displayName, s.r.visits]));
    dispatchEvent(new CustomEvent('koop:act', { detail: { fx: 'jeong', u: n.uuid, n: n.displayName } })); // 나의 생활: 정을 나눴어요
    return s.p.lonely && k === 1 ? SY.say(n, 'thanks', lv) : '';
  }

  async function sendUtterance(text, met) {
    if (!S.sel || S.disposed) return;
    const n = S.sel, c = ctxFor(n), ir = interFor(n), ms = getMem(n), msgs = chatMap.get(n.uuid) || [];
    msgs.push({ r: 1, t: text }); chatMap.set(n.uuid, msgs); render(text, c);
    const sy = SY || await syP(), si = sy && text !== ui.gr ? sy.intent(text) : null, sc = { ...c, todHour: effH() };
    const w2 = T.soc.we.slice(2).includes(c.activity), evObj = w2 || social.activeTopic ? { name: social.activeTopic || c.placeLabel, type: w2 ? c.activity : NT[5] } : null;
    const lf = cfg.tier === LM && si !== 'pol' && await lmGet(), tr = si === 'pol' ? 'tier0' : cfg.tier === LM && !lf ? NID[3] : cfg.tier;
    const res = await new NemotronBridge({ ...cfg, tier: tr, fetchFn: lf || void 0, apiKey: getKey() }).generateDialogue(mkO(30, [n, ir, { ...c, setting: ir.setting, event: evObj, met, ak: ui.ak[c.activity] || c.activity, plan: n.plan?.filter(r => r[2] !== 'home_rest').map(r => `${fmtClk(r[0])} ${ui.ak[r[2]]}(${n.anchors[r[3]]?.label})`).join(', '), who: life && fmtTpl(ui.lv.who, [life.n.displayName, life.n.age, occOf(life.n), life.n.districtShort]), lt: met && ldJ(KEY + '.mem', {})[n.uuid]?.c?.findLast(m => m.r && m.t !== ui.gr)?.t?.slice(0, 18), lf: sy?.factText(n, sc) }, ms.retrieve(mkO(31, [text, Date.now(), c.lat, c.lon, 4])), text]));
    if (S.disposed) return;
    const { honorific: h, compliance: cp } = res;
    if (res.tierUsed === 'tier0' && !res.injectionDetected) res.reply = si ? sy.tell(n, sc, si, h.level) : vary(n, c, text, h.level, res.reply);
    else if (sy?.pol(res.reply)) res.reply = sy.tell(n, sc, 'day', h.level);
    if (text !== ui.gr && sy) { const th = comfort(n, h.level); if (th) res.reply += ' ' + th; }
    // 지방 시민이면 대답 속 '서울' 을 그 도시로(regional-citizen.js), 기억에도 그대로
    res.reply = regionText(n, res.reply);
    hvr[0]++; hvr[1] += !cp.compliant; pAff.set(n.uuid, cl((pAff.get(n.uuid) || 0) + .04, 0, 1));
    addMem(ms, f(17, [text, res.reply.split(/(?<=[.!?])/)[0]]), Date.now(), .86, c.lat, c.lon, [c.placeLabel, h.level, 'p']);
    // 첫 인사에 경상,전라,충청 도시면 그 고장 말씨 한 줄과 영어 풀이(시민마다 같은 줄, dialect.js)
    const dl = text === ui.gr && dia?.();
    msgs.push({ t: res.reply, g: f(16, [h.level, h.nameKo]), d: dl ? dialectHtml(dl, hashString(n.uuid)) : '' }); render(text, c); saveMem(n);
    dispatchEvent(new CustomEvent('koop:act', { detail: { fx: 'talk', u: n.uuid, n: n.displayName } })); // 나의 생활(public/life)
  }

  function selectCitizen(n) { if (!n) return; S.sel = n; track(n); el(NK[7]).value = n.uuid; const cm = chatMap.get(n.uuid); cm?.some(m => !m.o) ? render() : (cm || chatMap.set(n.uuid, []), void sendUtterance(ui.gr, !!cm?.length)); }
  function openDrawer(uuid) {
    if (S.disposed || !S.citizens.length) return false;
    D.exitPointerLock?.();
    const loc = poolFor(st?.pos.x || 0, st?.pos.z || 0, S.curGu)[1];
    const t = (uuid && findNpc(uuid)) || S.nearest?.npc || S.active[0]?.npc || loc[0] || S.citizens[0], m = new Map();
    for (const c of [t, ...S.active.map(a => a.npc), ...loc, ...S.citizens]) if (m.size < 24 && !m.has(c.uuid)) m.set(c.uuid, c);
    H(NK[7], [...m.values()].map(c => f(12, [c.uuid, esc(c.displayName), c.districtShort, findAg(c.uuid) ? ui.rd.near : ''])).join(''));
    setOpen(true); bump(0); show(promptEl, 0); show(bub, 0); selectCitizen(t); return true;
  }
  const topics = T.soc.tp;
  drawerEl.innerHTML = fmtTpl(ui.dh, [ui.ir.map((x, i) => f(13, [i, x.label])).join(''), ui.st.map(s => f(14, [s])).join(''), esc(topics[0] || ''), topics.map(t => f(13, [esc(t), ''])).join(''), cfg.model, cfg.endpoint]);
  el(NID[6]).value = getKey();
  try { const m = localStorage[lmKey]; if (m) { el(NK[9]).value = cfg.tier = LM; el('c-model').value = cfg.model = m; } } catch {}
  // 이어하기: 저장된 시민에게 다시 깃든다. 그 시민을 못 찾거나 깃든 사람이 없으면 몸도 'me' 로 맞춘다 (몸 저장과 살아보기 저장이 어긋나지 않게)
  /* 깃들었던 몸이 있으면 그 가족 시민(famout.js)을 처음부터 세계에 둔다 */
  try { if (Object.keys(JSON.parse(localStorage['seoulworld-rpg.body.v1'] || '{}').by || {}).some(k => k !== 'me')) setTimeout(() => import(/* @vite-ignore */ new URL('home/famout.js', D.baseURI).href).then(m => m.start(G())).catch(() => {}), 3000); } catch {}
  LV = ui.lv.b; setTimeout(() => { try { const u = localStorage[lifeKey], c = u && S.citizens.find(c => c.uuid === u); if (c) liveAs(c, 1); else if (!life) { localStorage.removeItem(lifeKey); void bodyTo('me'); } } catch {} }, 1500);
  const lm = on => {
    if (on === void 0) return cfg.tier === LM;
    el(NK[9]).value = cfg.tier = on ? LM : 'tier0'; el('c-model').value = cfg.model = ui.dc[on ? 'wm' : 'model']; lmPick(on); render(); return on;
  };
  return { render, openDrawer, liveAs, lifeStep, sendUtterance, injectTopic, lm, get life() { return life; } };
}
