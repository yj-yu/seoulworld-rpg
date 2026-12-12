// 깃든 하루 (docs/STORY.md): 시민에게 새로 깃드는 순간, 그 사람의 마음 상태(public/npc/psyche.js 모형 추정)와
// 일과(routines.json)로 짧은 장면 하나와 선택지를 보여 준다. 고른 것은 그 사람의 하루에 남는다:
//   나의 생활 활동(koop:act), 외로운 시민의 오늘 외로움 풀기(psyche comfort, 상황판 집계에도 반영), 지갑, 그리고 흔적 한 줄.
//   흔적은 다음에 같은 사람에게 깃들면 보이고, 일과가 바뀌면 그날 뒤에 이어지는 한 줄(f)과 두 번째 장면이 나온다.
// 번들 밖 모듈. 새로 깃들 때 불러온다(시작 카드, 시민으로 살아보기). 카드는 오른쪽에 작게 뜨고 게임을 멈추지 않으며, 계속 물어보기를 끄면(s.q=0) 더 뜨지 않는다. 깃든 동안만 15초에 한 번 npc.life를 읽는다.
// 글: public/data/god/vignettes.json (놀이용 글, 실제 사람이나 통계가 아님)
import { isRestDay } from '../lib/kr-holidays.js';
const D = document, U = p => new URL(p, D.baseURI).href;
const REST = () => isRestDay();
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const day = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
// 받침에 맞춘 조사: {f}를, {c}가, {f}와, {w}로 처럼 쓰면 이름 끝 글자에 맞게 바꾼다. 영어 화면이면 틀 글을 먼저 사전으로 바꾼다
const JO = { '를': ['를', '을'], '을': ['를', '을'], '가': ['가', '이'], '이': ['가', '이'], '와': ['와', '과'], '과': ['와', '과'], '는': ['는', '은'], '은': ['는', '은'], '로': ['로', '으로'] };
// 영어 화면에서 탈것({tr}: 지하철, 버스)은 문장 가운데면 소문자로 (A packed bus)
const fill = (s, v) => String(window.__i18n?.tr?.(s) ?? s).replace(/\{(\w+)\}(를|을|가|이|와|과|는|은|로)?/g, (_, k, j, at) => {
  let x = String(v[k] ?? ''); if (window.__i18n?.on && x) { x = window.__i18n.tr(x); if (k === 'tr' && at > 0) x = x.toLowerCase(); } if (!j) return x;
  const q = x.charCodeAt(x.length - 1) - 0xAC00, bat = q >= 0 && q < 11172 ? q % 28 : 0;
  return x + JO[j][bat && !(j === '로' && bat === 8) ? 1 : 0];
});
const CSS = `#god-vg{position:fixed;right:14px;top:46%;transform:translate(10px,-50%);z-index:45;width:min(292px,42vw);padding:11px 12px 9px;border-radius:14px;
background:linear-gradient(165deg,#221a35e8,#0e131ceb);color:#e5e7eb;box-shadow:0 10px 30px #0008;border:1px solid #c4b5fd2b;font:500 12px/1.5 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;opacity:0;transition:opacity .25s,transform .25s;overflow:hidden}
#god-vg.on{opacity:1;transform:translate(0,-50%)}#god-vg .k{font-size:10.5px;font-weight:800;letter-spacing:.05em;color:#c4b5fd}#god-vg .m{font-size:10.5px;color:#94a3b8;margin-top:1px}
#god-vg .bk{margin:6px 0 0;padding:5px 8px;border-radius:8px;background:#ffffff0d;color:#fde68a;font-size:11px}#god-vg .t{margin:6px 0 0;color:#f1f5f9;font-size:12.5px}
#god-vg .r{margin:6px 0 0;color:#e9d5ff}#god-vg .w{font-size:11px;color:#fbbf24;margin-top:3px}
#god-vg .c{display:grid;gap:4px;margin-top:8px}#god-vg button{all:unset;cursor:pointer;padding:5px 8px;border-radius:8px;background:#ffffff12;color:#f8fafc;font-weight:700;font-size:12px;display:flex;gap:7px;align-items:center}
#god-vg button:hover{background:#ffffff24}#god-vg button kbd{font:800 10px system-ui;color:#0b0f16;background:#e9d5ff;border-radius:4px;padding:0 5px}#god-vg button.s{background:none;color:#94a3b8;font-weight:600;font-size:11px;padding:2px 8px}
#god-vg .f{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:5px;font-size:10.5px;color:#64748b}#god-vg .f label{display:flex;gap:4px;align-items:center;cursor:pointer;color:#94a3b8}#god-vg .f input{margin:0;accent-color:#a78bfa}
#god-vg .tb{position:absolute;left:0;bottom:0;height:2px;width:100%;background:#a78bfa;transform-origin:left;animation:god-vg-t var(--d,14s) linear forwards}@keyframes god-vg-t{to{transform:scaleX(0)}}
body.mb-touch #god-vg .h{display:none}body.photo-mode #god-vg{display:none}
/* 폰: 아래쪽 이동 스틱, 버튼 묶음, 기분 표시줄과 캐릭터를 덮지 않게 위치판 바로 아래, 오른쪽 버튼 줄 왼쪽에 작게 */
body.mb-touch #god-vg{left:auto;right:calc(64px + var(--mb-r,0px));width:min(250px,62vw);bottom:auto;top:calc(150px + var(--mb-t,0px));transform:translateX(8px);padding:9px 10px 8px;max-height:calc(100vh - 460px);max-height:calc(100dvh - 460px);min-height:0;overflow:auto;font-size:11.5px}
body.mb-touch #god-vg.on{transform:none}body.mb-touch #god-vg .t{font-size:12px}
body.mb-land #god-vg{top:calc(10px + var(--mb-t,0px));right:calc(274px + var(--mb-r,0px));max-height:calc(100vh - 185px);max-height:calc(100dvh - 185px)}
/* 8차: 폰 세로는 시계 아래부터(위치판, 시계와 겹치던 것), 가로는 오른쪽 버튼 줄 왼쪽까지. 소원을 펼친 동안은 잠시 숨긴다 */
body.mb-touch:has(#god-wish:not(.min)) #god-vg{visibility:hidden}`;

let J = null, PY = null, run = null;
const NEEDV = new Set(['lonely', 'st_work', 'st_money', 'st_family', 'st_health', 'st_study', 'busy', 'low']);
const god = () => window.__god || { s: {}, sv() {} };
const trace = () => (god().s.t ||= {});

export const asking = () => god().s.q !== 0;
export function setAsking(on) { const g = god(); g.s.q = on ? 1 : 0; g.sv(); if (!on) D.getElementById('god-vg')?.remove(); }
// 고른 선택은 성격 추정의 상황판단 문항으로 남는다 (public/god/b5.js, 장면 번호와 고른 번호만): s.b.sjt = [[장면 id, 고른 번호], ...]
function record(sid, i) {
  const g = god(), b = g.s.b ||= {}, a = b.sjt ||= []; a.push([sid, i]); if (a.length > 400) a.shift(); g.sv();
  // 3, 10, 25, 50번째 선택에서 성향 리포트 알림을 오른쪽에 작게 (public/god/me.js)
  if ([3, 10, 25, 50].includes(a.length)) setTimeout(() => import(U('god/me.js')).then(m => m.peek()).catch(() => {}), 6500);
}

// 화면 오른쪽에 작게 뜨는 카드. 게임을 멈추지 않고(마우스 잠금, 멈춤 안 함) 시간이 지나면 저절로 닫힌다.
function card(html, choices, onPick, sid) {
  D.getElementById('god-vg')?.remove();
  if (!D.getElementById('god-vg-css')) { const s = D.createElement('style'); s.id = 'god-vg-css'; s.textContent = CSS; D.head.appendChild(s); }
  const ms = choices ? 14000 : 6000;
  const el = D.createElement('div'); el.id = 'god-vg'; el.setAttribute('role', choices ? 'dialog' : 'status'); el.style.setProperty('--d', ms + 'ms');
  el.innerHTML = html + (choices ? `<div class="c">${choices.map((c, i) => `<button type="button" data-i="${i}"><kbd>${i + 1}</kbd><span translate="no">${esc(c)}</span></button>`).join('')}<button type="button" class="s" data-i="-1">${esc(J.ui.skip)}</button></div>`
    + `<div class="f"><label><input type="checkbox" checked> <span>${esc(J.ui.ask)}</span></label><span class="h">${esc(J.ui.hint)}</span></div>` : '') + '<i class="tb"></i>';
  D.body.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
  let open = true;
  const close = () => { if (!open) return; open = false; clearTimeout(auto); removeEventListener('keydown', kd, true); el.classList.remove('on'); setTimeout(() => el.remove(), 300); };
  const kd = e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement?.tagName || '')) return;
    if (e.code === 'Digit0') { e.preventDefault(); e.stopImmediatePropagation(); close(); setAsking(false); return; }
    const i = /^Digit[1-3]$/.test(e.code) ? +e.code[5] - 1 : null;
    if (i == null || i >= choices.length) return; e.preventDefault(); e.stopImmediatePropagation(); pick(i);
  };
  const pick = i => { close(); if (i >= 0 && sid) record(sid, i); onPick?.(i); };
  if (choices) {
    addEventListener('keydown', kd, true);
    el.querySelector('.c').onclick = e => { const b = e.target.closest('[data-i]'); b && pick(+b.dataset.i); };
    el.querySelector('.f input').onchange = e => { if (!e.target.checked) { close(); setAsking(false); } };
  } else el.style.pointerEvents = 'none';
  const auto = setTimeout(close, ms); // 고르지 않고 지나가면 아무것도 바꾸지 않는다
  return close;
}
const G = () => window.__game;

// 이 사람의 하루를 채울 낱말: 이름, 나이, 직업, 동네, 집, 일터, 쉬는 곳, 친구, 동료, 이웃, 다음 일정
function vars(n, npc, h) {
  const rel = k => { const r = (n.rel || []).find(x => x[1] === k); return r && npc.who?.(r[0])?.displayName; };
  const a = n.anchors || {}, nx = n.plan?.find(r => r[0] > h && r[2] !== 'home_rest');
  const c = rel('c'), nb = rel('n');
  return {
    n: n.displayName, a: n.age, o: n.occupation, g: n.districtShort || '', h: a.home?.label || '집', w: a.work?.label || a.home?.label || '일터', l: a.leisure?.label || '동네 공원',
    f: rel('f') || '오랜 친구', c: c ? c + ' 씨' : '옆자리 동료', nb: nb ? nb + ' 씨' : '옆집 이웃',
    nx: nx ? `${Math.floor(nx[0])}:${String(Math.round(nx[0] % 1 * 60)).padStart(2, '0')} ${J.ak[nx[2] === 'lunch_local' && nx[0] >= 16 ? 'dinner_local' : nx[2] === 'lunch_local' && nx[0] < 10 ? 'breakfast_local' : nx[2]] || J.ak[nx[2]] || ''}` : J.ak.home_rest,
    tr: J.tr[(n.uuid.charCodeAt(0) || 0) % J.tr.length],
  };
}
// 장면에 h: [시작, 끝] 시각이 있으면 그 사람 시계가 그 사이일 때만 고른다 (끝이 작으면 자정을 넘긴다). 맞는 장면이 없으면 시각 없는 장면만, 그것도 없으면 고르지 않는다
// wd: 1이면 일하는 날(평일)만, 0이면 쉬는 날(주말, 공휴일, public/lib/kr-holidays.js)만. 출근길 장면이 일요일에 뜨지 않게
// mo: [시작 달, 끝 달] (끝이 작으면 해를 넘김, 12월~1월 송년회 같은 철 장면)
const MON = () => new Date(Date.now() + 9 * 36e5).getUTCMonth() + 1, inMo = m => { const x = MON(); return m[0] <= m[1] ? x >= m[0] && x <= m[1] : x >= m[0] || x <= m[1]; };
const atHour = (s, hr) => (s.mo == null || inMo(s.mo)) && (s.wd == null || s.wd === +!REST()) && (!s.h || (s.h[0] <= s.h[1] ? hr >= s.h[0] && hr < s.h[1] : hr >= s.h[0] || hr < s.h[1]));
const pickOne = (a, n, salt, hr) => { const c = hr == null ? a : a?.filter(s => atHour(s, hr)); return c?.length ? c[((n.uuid.charCodeAt(1) || 0) + salt) % c.length] : null; };

// 선택 하나의 결과: 생활 활동, 외로움 풀기, 지갑, 흔적
async function apply(n, ch, v) {
  const fx = ch.fx || {};
  if (fx.act) dispatchEvent(new CustomEvent('koop:act', { detail: { fx: fx.act, u: n.uuid, n: n.displayName } }));
  if (fx.comfort && PY) PY.comfort(n);
  let paid = 0;
  if (fx.won) paid = await G()?.ensureQuests?.().then(q => q.addWon(fx.won) ? fx.won : 0, () => 0) || 0;
  if (ch.e) { const t = trace(); t[n.uuid] = [day(), fill(ch.e, v)]; const k = Object.keys(t); if (k.length > 300) delete t[k[0]]; god().sv(); }
  return paid;
}
function result(kick, ch, v, paid) {
  card(`<div class="k">${esc(kick)}</div><p class="r" translate="no">${esc(fill(ch.r, v))}</p>${paid ? `<div class="w">${esc(fill(J.ui.won, { m: paid.toLocaleString() }))}</div>` : ''}`);
}

/** 새로 깃든 순간. n: 시민 객체. h: 그 사람 시계(시) */
export async function start(n, h) {
  if (!n || !n.plan || n.age < 19 || !asking()) return;
  J ||= await fetch(U('data/god/vignettes.json')).then(r => r.json());
  PY ||= await import(U('npc/psyche.js')).then(m => m.load(D.baseURI)).catch(() => null);
  const npc = await G()?.ensureNpc?.(); if (!npc || npc.life?.n !== n) return;
  run?.stop();
  const k0 = npc.life?.k || '', hr = h ?? (parseFloat(k0) || 12), v = vars(n, npc, hr);
  const st = PY ? PY.state(n) : null, sit = st ? (st.r.relief && st.p.lonely ? 'relief' : st.t.sit) : 'ok';
  const prev = trace()[n.uuid], today = prev?.[0] === day();
  const me = { n, k: k0, t0: Date.now(), beats: 0, f: null, e: null, stop: null };
  run = me;
  // 오늘의 소원(wish.js): 마음 상태에 맞는 소원 하나. 플레이어가 세상에서 직접 해 주면 이루어지고, 떠난 뒤 한 줄에도 남는다
  const ws = await import(U('god/wish.js')).then(W => W.start({ n, sit, v, npc, fill, hr, onDone: e => { me.e = e; } })).catch(() => null);
  if (run !== me) return;
  const head = `<div class="k">${esc(J.ui.k0)}</div><div class="m"><span>${esc(J.ui.mind)}</span>: <span translate="no">${esc(fill(J.mind[sit] || J.mind.ok, v))}</span>${st ? `, <span>삶의 만족</span> ${st.p.ls}/10` : ''}</div>`
    + (NEEDV.has(sit) && PY?.why ? ((y) => y.length ? `<div class="m"><span>${esc(J.ui.why)}</span>: <span translate="no">${esc(y.map(x => window.__i18n?.tr?.(x) ?? x).join(', '))}</span></div>` : '')(PY.why(n)) : '')
    + (prev ? `<div class="bk" translate="no">${esc(fill(J.ui.back, { ...v, e: prev[1] }))}</div>` : '')
    + (ws ? `<div class="w"><span>${esc(J.ui.wish)}</span>: <span translate="no">${esc(ws)}</span></div>` : '');
  // 오늘 이미 이 사람의 아침 장면을 골랐으면 다시 묻지 않는다
  const ok = J.open[sit] ? sit : sit === 'relief' ? 'fine' : 'ok', sc = !today && pickOne(J.open[ok], n, 0, hr);
  if (sc) card(head + `<p class="t" translate="no">${esc(fill(sc.t, v))}</p>`, sc.c.map(c => fill(c.l, v)), async i => {
    const ch = sc.c[i]; if (!ch) return;
    me.f = ch.f; me.e = fill(ch.e, v); result(J.ui.k0, ch, v, await apply(n, ch, v));
  }, sc && `open.${ok}.${J.open[ok].indexOf(sc)}`);
  else if (prev || ws) card(head);
  // 깃든 동안: 15초에 한 번 일과가 바뀌었는지만 본다. 떠나면 에필로그 한 줄.
  const tm = setInterval(() => {
    const L = npc.life;
    if (!L || L.n !== n) { me.stop(); if (!L || !L.n) card(`<div class="k">${esc(J.ui.k2)}</div><p class="r" translate="no">${esc(fill(J.ui.left, { ...v, e: me.e || J.ui.none }))}</p>${me.f ? `<div class="bk" translate="no">${esc(fill(me.f, v))}</div>` : ''}`); return; } // 다음 장면 전에 떠나도 고른 일의 뒷이야기(f)는 보여 준다
    if (!me.k) { me.k = L.k; return; }
    if (D.hidden || !asking() || D.getElementById('god-vg') || me.beats >= 2 || L.k === me.k || Date.now() - me.t0 < (me.beats ? 18e4 : 9e4)) return;
    me.k = L.k;
    const hh = parseFloat(L.k) || 12, ak = String(L.k).replace(/^[\d.]+/, ''), key = /exercise|hike|dog/.test(ak) ? 'outdoor' : ak === 'home_rest' && hh < 19 ? '' : ak === 'lunch_local' && (hh < 10 || hh >= 16) ? '' : ak; // 점심 장면은 점심때만
    const b = key && pickOne(J.beat[key], n, me.beats + 1, hh); if (!b) return;
    me.beats++; me.t0 = Date.now();
    const v2 = vars(n, npc, hh), when = `${Math.floor(hh)}:${String(Math.round(hh % 1 * 60)).padStart(2, '0')}`, kick = fill(J.ui.k1, { t: when, n: n.displayName });
    const fol = me.f ? `<div class="bk" translate="no">${esc(fill(me.f, v2))}</div>` : ''; me.f = null;
    card(`<div class="k" translate="no">${esc(kick)}</div>${fol}<p class="t" translate="no">${esc(fill(b.t, v2))}</p>`, b.c.map(c => fill(c.l, v2)), async i => {
      const ch = b.c[i]; if (!ch) return;
      me.e = fill(ch.e, v2); result(kick, ch, v2, await apply(n, ch, v2));
    }, `beat.${key}.${J.beat[key].indexOf(b)}`);
  }, 15e3);
  me.stop = () => { clearInterval(tm); if (run === me) run = null; };
}
