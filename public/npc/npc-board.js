// 시민 상황판 (번들 밖, public/npc/npc-sim.js가 메뉴의 '시민 상황판' 타일에서 불러온다).
// 생활 시뮬레이션 시민을 표본으로 뽑아 지금 상태(어디서 무엇을, 다음 일정, 욕구, 기분, 생각, 아는 사람)를 보여 주고,
// 서울 전체가 지금 집, 일터, 이동, 외출에 몇 퍼센트씩 있는지와 하루 흐름, 거리에서 본 만남 통계를 함께 보여 준다.
// 찾아가기: 그 사람이 있는 곳으로 순간 이동(밖에 있으면 군중 속에 그 사람을 세우고 바로 옆으로), 이 사람으로 살기: 빙의.
// 욕구, 기분, 생각은 일과에서 계산한 추정치다(실측 아님).
import { dailyNeeds } from './daily-life.js';
import { isRestDay } from '../lib/kr-holidays.js';
import { ACT, ROLE, NO_CHUNK, visibleChunk } from './citizen-sim.js';

const D = document, esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const fmtH = h => {
  const m = Math.round(h * 60) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
};

export function create(S) {
  const J = () => S.so.J?.board, G = () => window.__game;
  // 서울 밖 지역에 가면 npc-sim이 그 지역 합성 인구로 바꾼다(S.P). 바뀌면 표본과 곡선을 새로 만든다
  let P = S.P, N = P.role.length;
  const sync = () => { if (S.P !== P) { P = S.P; N = P.role.length; curveKey = cityKey = ''; sample = []; } };
  const wk = () => isRestDay(); // 토, 일, 공휴일 (KST)
  const hr = () => S.o.hr?.() ?? 12.5;
  let open = false, seed = 1, sample = [], timer = 0, curve = null, curveKey = '', city = null, cityKey = '', watch = 0;
  // 마음 모형(psyche.js): 상황판을 처음 열 때 받는다. 표본 시민의 오늘 기분과 상황, 지역 마음 지표(공표 수치와 나란히)
  let PY = null, mind = null, mindKey = '';
  const pyLoad = () => PY || import('./psyche.js').then(m => m.load(D.baseURI)).then(p => { PY = p; open && render(); }, () => {});

  const el = D.createElement('div');
  el.id = 'sim-board';
  el.style.cssText = 'position:fixed;inset:4vh 3vw;z-index:60;display:none;overflow:auto;padding:16px 18px;border-radius:16px;background:#0f172af2;color:#e2e8f0;font:13px system-ui,sans-serif;box-shadow:0 10px 40px #0008';
  D.body.appendChild(el);
  const css = D.createElement('style');
  css.textContent = `#sim-board h3{margin:14px 0 6px;font-size:14px;color:#a5b4fc}#sim-board .sb-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
#sim-board .sb-c{background:#1e293b;border-radius:12px;padding:10px 12px}#sim-board .sb-c b{font-size:14px}#sim-board small{color:#94a3b8}
#sim-board .sb-bar{height:6px;border-radius:3px;background:#334155;overflow:hidden;margin:2px 0 4px}#sim-board .sb-bar i{display:block;height:100%}
#sim-board button{all:unset;cursor:pointer;padding:4px 10px;border-radius:99px;background:#334155;margin:6px 6px 0 0;font-size:12px}#sim-board button:hover{background:#475569}
#sim-board button:disabled{opacity:.35;cursor:default}#sim-board .sb-x{position:sticky;top:0;float:right;background:#475569}
#sim-board .sb-n{display:grid;grid-template-columns:52px 1fr 34px;gap:2px 6px;align-items:center;font-size:12px}`;
  D.head.appendChild(css);
  G()?.ui?.addBusy?.(() => open);

  const rnd = () => { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5 | 0; return (seed >>> 0) / 4294967296; };
  const actIdx = a => a === ACT.HOME ? 0 : a === ACT.WORK || a === ACT.SCHOOL ? 1 : a === ACT.TRANSIT ? 2 : 3;
  const whereChunk = (i, st) => st[0] === ACT.HOME ? P.home[i] : st[0] === ACT.TRANSIT ? (st[3] < 0.5 ? st[1] : st[2]) : st[1];

  // 서울 전체 지금: 모형 시민 4000명 표본(30분마다 다시)
  function cityNow(h, we) {
    const k = Math.floor(h * 2) + (we ? 'w' : '');
    if (k === cityKey) return city; cityKey = k;
    const c = [0, 0, 0, 0], step = Math.max(1, Math.floor(N / 4000));
    for (let i = 0; i < N; i += step) c[actIdx(S.stateAt(i, h, we)[0])]++;
    const t = c.reduce((a, b) => a + b, 0) || 1; return city = c.map(x => x / t);
  }
  // 하루 흐름: 30분 간격 48칸의 (외출 + 이동) 비율
  function dayCurve(we) {
    const k = S.day + (we ? 'w' : ''); if (k === curveKey) return curve; curveKey = k;
    const step = Math.max(1, Math.floor(N / 1500)), out = new Float32Array(48);
    for (let s = 0; s < 48; s++) { let n = 0, o = 0; for (let i = 0; i < N; i += step) { const a = S.stateAt(i, s / 2 + 0.25, we)[0]; n++; if (a === ACT.TRANSIT || a === ACT.OUT) o++; } out[s] = o / n; }
    return curve = out;
  }
  function thought(n, st, h) {
    const md = S.minds?.get(n.uuid)?.thought; if (md) return md; // 마음 층 서버가 준 생각(기억, 성찰에서)
    const T = J().th, a = st[0], kid = n.age < 20, ps = !kid && PY?.state(n), pt = ps && J().psy?.[ps.r.friend ? 'friend' : ps.t.sit];
    if (pt && /^(lonely|relief|st_|busy|low|good)/.test(ps.t.sit) && (Math.floor(h * 2) + n.uuid.length) % 3) return pt[n.displayName.charCodeAt(1) % pt.length]; // 마음 상태가 두드러지면 그 생각
    const k = a === ACT.HOME ? (h >= 23 || h < 6 ? 'sleep' : 'home') : a === ACT.TRANSIT ? 'move' : a === ACT.OUT ? 'out' : kid ? 'school' : 'work';
    const arr = T[k]; return arr[(n.uuid.length + Math.floor(h * 2) + n.displayName.charCodeAt(1)) % arr.length];
  }

  function pickSample() {
    sync();
    const h = hr(), we = wk(), seen = new Set(), list = [];
    // 주변 거리에 보이는 시민 먼저(관계, 만남 기록이 보인다), 나머지는 서울 전체에서 무작위
    for (const a of S.so.all || []) { const s = a.npc?.sim; if (!s || seen.has(s.agent) || list.length >= 4) continue; seen.add(s.agent); list.push({ i: s.agent, k: s.replica, npc: a.npc, near: 1 }); }
    while (list.length < 10) {
      const i = Math.floor(rnd() * N); if (seen.has(i)) continue; seen.add(i);
      const st = S.stateAt(i, h, we), k = Math.floor(rnd() * 64);
      list.push({ i, k, npc: S.person(i, k, h, we, S.pool, st[0] === ACT.TRANSIT).npc });
    }
    sample = list;
  }

  // 지역 마음 지표: 거리 시민 + 모형 시민 300명 표본(30분마다 다시). 비교 값은 psyche.json 검증 표의 공표 수치
  function mindNow(h, we) {
    const k = Math.floor(h * 2) + (we ? 'w' : '') + (P.tag || ''); if (!PY || (k === mindKey && mind)) return mind; mindKey = k;
    const L = (S.so.all || []).map(a => a.npc).filter(Boolean), r0 = seed; seed = 777;
    for (let j = 0; j < 300; j++) { const i = Math.floor(rnd() * N), st = S.stateAt(i, h, we); L.push(S.person(i, j & 63, h, we, S.pool, st[0] === ACT.TRANSIT).npc); }
    seed = r0; return mind = PY.agg(L);
  }
  function render() {
    const B = J(); if (!B) { el.innerHTML = '…'; return; }
    if (!PY) pyLoad();
    sync(); if (!sample.length) pickSample();
    const h = hr(), we = wk(), c = cityNow(h, we), cv = dayCurve(we), so = S.so;
    const bar = (v, col) => `<div class="sb-bar"><i style="width:${(v * 100).toFixed(0)}%;background:${col}"></i></div>`;
    const COL = ['#60a5fa', '#f59e0b', '#a78bfa', '#34d399'];
    let html = `<button class="sb-x" data-x>✕</button><div style="font-size:18px;font-weight:700">${esc(B.title)}</div><small>${esc((P.region ? B.subR || B.sub : B.sub).replace('{0}', N.toLocaleString()).replace('{1}', Math.round(P.region ? P.realPerAgent : 9.4e6 / N)).replace('{4}', P.region?.label || '').replace('{2}', fmtH(h)).replace('{3}', B.wd[we ? 1 : 0]))}</small>`;
    html += `<h3>${esc(P.region ? B.cityR || B.city : B.city)}</h3><div class="sb-n">${B.acts.map((t, j) => `<span>${esc(t)}</span>${bar(c[j], COL[j])}<span>${Math.round(c[j] * 100)}%</span>`).join('')}</div>`;
    const W = 480, Hh = 60, mx = Math.max(...cv, 0.01), pts = Array.from(cv, (v, s) => `${(s / 47 * W).toFixed(1)},${(Hh - v / mx * (Hh - 6)).toFixed(1)}`).join(' ');
    html += `<h3>${esc(B.day)}</h3><svg viewBox="0 0 ${W} ${Hh + 14}" style="width:min(520px,100%);display:block"><polyline points="${pts}" fill="none" stroke="#34d399" stroke-width="2"/><line x1="${h / 24 * W}" x2="${h / 24 * W}" y1="0" y2="${Hh}" stroke="#f472b6"/>${[0, 6, 12, 18, 24].map(t => `<text x="${Math.min(W - 14, t / 24 * W)}" y="${Hh + 12}" fill="#94a3b8" font-size="10">${t}시</text>`).join('')}</svg>`;
    const tot = Object.values(so.n).reduce((a, b) => a + b, 0), tl = so.J.tie;
    html += `<h3>${esc(B.soc)}</h3>` + (tot ? `<div>${Object.entries(so.n).map(([k, v]) => `${esc(tl[k])} ${v}회`).join(', ')}</div><small>${so.log.slice(-4).reverse().map(r => `${fmtH(+r[1])} ${esc(r[3])}, ${esc(r[5])} (${esc(tl[r[6]])})`).join('<br>')}</small><br><button data-csv>${esc(B.csv)}</button>` : `<small>${esc(B.socNone)}</small>`);
    const md = mindNow(h, we), MB = B.mind;
    if (md && MB) {
      const row = (t, v, ref, u) => `<span>${esc(t)}</span>${bar(u === '/10' ? v / 10 : v / 100, '#f472b6')}<span>${v}${u}</span><small style="grid-column:2/4;margin-top:-4px">${ref === '-' ? esc(MB.refTp || '') : `${esc(MB.ref)} ${ref}${u}`}</small>`;
      html += `<h3>${esc(MB.title)}</h3><div class="sb-n" style="grid-template-columns:92px 1fr 44px">${row(MB.ls, md.ls, PY.P.ref.ls, '/10')}${row(MB.lonely, md.lonely, PY.P.ref.lonely, '%')}${row(MB.iso, md.iso, PY.P.ref.iso, '%')}${row(MB.stress, md.stress, PY.P.ref.stress, '%')}${row(MB.busy, md.busy, '-', '%')}</div>
<small>${esc(MB.sub.replace('{0}', md.n).replace('{1}', md.mood.map((c, q) => PY.P.emoji[q] + ' ' + c).join(', ')).replace('{2}', md.eased))}</small>`;
    }
    html += `<h3>${esc(B.people)}</h3><div class="sb-g">`;
    sample.forEach((p, j) => {
      const n = p.npc, st = S.stateAt(p.i, h, we), ch = whereChunk(p.i, st), dg = ch !== NO_CHUNK && S.dongOf(ch);
      const v = dailyNeeds(n, h), nd = [v.ene, v.hun, v.soc, v.fun], ps = n.age >= 19 && PY?.state(n), mood = nd.reduce((a, b) => a + b, 0) / 4, nx = (n.plan || []).find(r => r[0] > h && r[2] !== 'home_rest') || (n.plan || []).find(r => r[0] > h);
      const ties = (n.ties || []).slice(0, 3).map(([nm, k]) => `${esc(nm)}(${esc(tl[k])})`), met = Object.entries(n.met || {}).slice(0, 3).map(([nm, v]) => `${esc(nm)} ${v}회`);
      html += `<div class="sb-c"><b>${esc(n.displayName)}</b> <small>${n.age}세 ${esc(n.occupation)}${p.near ? ' 📍근처' : ''}</small> <span style="float:right;font-size:18px" title="${ps ? esc(B.mind?.tip || '') : ''}">${ps ? ps.t.emoji : ['😩', '😐', '🙂', '😄'][Math.min(3, Math.floor(mood * 4))]}</span><br>
${ps && B.mind ? `<small style="color:#f9a8d4">${esc(B.mind.sit[ps.r.friend ? 'friend' : ps.t.sit] || '')}, ${esc(B.mind.ls)} ${ps.p.ls}</small><br>` : ''}
<small>${esc(n.sim?.home || '')} 집, ${esc(n.family_type || '')}</small><br>${esc(B.now)}: <b style="font-size:13px;color:${COL[actIdx(st[0])]}">${esc(B.acts[actIdx(st[0])])}</b> ${dg ? esc(dg.gu + ' ' + dg.name) : ''}${nx ? `<br><small>${esc(B.next)}: ${fmtH(nx[0])} ${esc(B.ak[nx[2]] || '')}</small>` : ''}
<div class="sb-n" style="margin-top:6px">${B.needs.map((t, q) => `<span>${esc(t)}</span>${bar(nd[q], COL[q])}<span>${Math.round(nd[q] * 100)}</span>`).join('')}</div>
<div style="margin:4px 0;color:#cbd5e1">💭 ${esc(thought(n, st, h))}</div>${ties.length || met.length ? `<small>${ties.length ? '근처의 아는 사람: ' + ties.join(', ') : ''}${met.length ? '<br>오늘 만남: ' + met.join(', ') : ''}</small><br>` : ''}
<button data-go="${j}">${esc(B.go)}</button><button data-live="${j}" ${n.age < 20 ? 'disabled' : ''}>${esc(B.live)}</button></div>`;
    });
    html += `</div><button data-more>${esc(B.more)}</button><p><small>${esc(B.est)}</small></p>`;
    el.innerHTML = html;
  }

  function go(p) {
    const B = J(), g = G(), h = hr(), we = wk(), st = S.stateAt(p.i, h, we), ch = whereChunk(p.i, st);
    if (ch === NO_CHUNK || !g) return;
    const x = (S.cap.tx[ch] + 0.5) * 500, z = (S.cap.tz[ch] + 0.5) * 500, dg = S.dongOf(ch), place = dg ? `${dg.gu} ${dg.name}` : '';
    const outside = st[0] === ACT.OUT || (st[0] === ACT.TRANSIT && visibleChunk(P, st, h) >= 0);
    toggle(false);
    if (outside) S.pin = { i: p.i, k: p.k, c: ch, act: st[0], out: 0 };
    const say = t => S.o.ts?.(t);
    void (g.safeTeleport || g.teleport)?.(x, z, place);
    if (!outside) { say(`${p.npc.displayName} 씨는 지금 ${place} ${st[0] === ACT.HOME ? '집' : p.npc.age < 20 ? '학교' : '일터'} 안에 있어요.`); return; }
    // 군중이 다시 만들어지면 그 사람을 찾아 바로 옆으로
    const id = 'sim:' + (p.i * 64 + p.k), t0 = performance.now();
    clearInterval(watch);
    watch = setInterval(() => {
      const a = (S.so.all || []).find(q => q.npc?.uuid === id);
      if (a) { clearInterval(watch); void g.teleport?.(a.x + 1.6, a.z + 1.6); say(B.went.replace('{0}', p.npc.displayName).replace('{1}', place)); }
      else if (performance.now() - t0 > 15000) { clearInterval(watch); S.pin = null; }
    }, 500);
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('x' in d) return toggle(false);
    if ('more' in d) { seed = (seed + 0x9e3779b9) | 0; pickSample(); return render(); }
    if ('csv' in d) {
      const rows = [['utc', 'game_hour', 'a_id', 'a_name', 'b_id', 'b_name', 'tie', 'gu', 'x', 'z'], ...S.so.log];
      const u = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' }));
      Object.assign(D.createElement('a'), { href: u, download: 'seoulsim-encounters.csv' }).click(); setTimeout(() => URL.revokeObjectURL(u), 5e3); return;
    }
    if (d.go) return go(sample[+d.go]);
    if (d.live) { const p = sample[+d.live]; toggle(false); S.o.ux?.()?.liveAs(p.npc); }
  });
  const onKey = e => { if (open && e.code === 'Escape') { e.stopPropagation(); toggle(false); } };
  addEventListener('keydown', onKey, true);

  function toggle(v = !open) {
    open = v; el.style.display = v ? '' : 'none'; clearInterval(timer);
    if (v) { D.exitPointerLock?.(); seed = (Date.now() | 0) || 1; pickSample(); render(); timer = setInterval(render, 2000); }
  }
  return { toggle, get open() { return open; }, render };
}
