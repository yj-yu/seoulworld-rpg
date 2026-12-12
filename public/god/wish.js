// 오늘의 소원 (docs/STORY.md): 깃든 사람의 마음 상태(psyche.js 모형 추정)에 맞는 소원 하나를 정하고,
// 플레이어가 세상에서 직접 해 주면 이루어진다. 친구에게 가기, 쉬는 곳에 머무르기, 가게나 시민 대화(E 키), 알바로 벌기.
// 이루면: 외로운 사람은 오늘 외로움이 풀리고(psyche comfort, 상황판 집계에도 반영), 흔적 한 줄, 경험치, 신의 기록(소원을 들어준 사람 수).
// 번들 밖 모듈. vignette.js가 새로 깃들 때만 부른다. 소원이 있는 동안만 1초에 한 번 거리를 본다(그리기 코드 없음).
// 글: public/data/god/wishes.json (놀이용 글)
import { isRestDay } from '../lib/kr-holidays.js';
const noWork = n => !n?.occupation || /무직/.test(n.occupation) || n.age >= 65 || n.age < 20; // small-wish.js noWork 와 같은 규칙
const D = document, U = p => new URL(p, D.baseURI).href;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const day = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const G = () => window.__game;
// 영어 화면: 틀 글을 먼저 사전(public/i18n/en.json)으로 바꾼 뒤 이름을 채운다 (채운 글은 사전 키와 맞지 않으므로)
const L = s => window.__i18n?.tr?.(s) ?? s;
const god = () => window.__god || { s: {}, sv() {} };
const CSS = `#god-wish{position:fixed;left:12px;bottom:206px;z-index:11;max-width:min(330px,70vw);padding:6px 12px 6px 10px;border-radius:14px;background:#1c1530e6;border:1px solid #fbbf2455;
color:#f1f5f9;font:600 12px/1.4 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;box-shadow:0 4px 14px #0005;pointer-events:none;transition:opacity .3s,border-color .3s}
#god-wish small{display:block;color:#fbbf24;font-size:10.5px;font-weight:800;letter-spacing:.04em}#god-wish em{font-style:normal;color:#c4b5fd;font-weight:700;margin-left:4px}
#god-wish .au{pointer-events:auto;cursor:pointer;display:block;margin-top:4px;padding:3px 9px;border:0;border-radius:99px;background:#7c3aed;color:#fff;font:700 11px system-ui,sans-serif}#god-wish .au.on{background:#475569}
#god-wish.ok{border-color:#4ade80aa}#god-wish.ok small{color:#4ade80}body.photo-mode #god-wish{display:none}
body.mb-touch #god-wish{left:8px;bottom:calc(env(safe-area-inset-bottom,0px) + 274px);max-width:58vw;font-size:11.5px}
body.mb-touch.mb-land #god-wish{bottom:calc(env(safe-area-inset-bottom,0px) + 224px)}
#god-wish{padding-right:30px}#god-wish .hd{pointer-events:auto;cursor:pointer;position:absolute;top:3px;right:3px;width:24px;height:24px;border:0;border-radius:8px;background:#ffffff14;color:#e9d5ff;font:800 14px/24px system-ui,sans-serif;padding:0}
#god-wish .hd:hover{background:#ffffff2a}#god-wish .wm:empty,#god-wish .ws:empty{display:none}#god-wish .wm:not(:empty)+.ws{margin-top:5px;padding-top:4px;border-top:1px solid #ffffff1f}
#god-wish .sw{display:flex;gap:5px;align-items:baseline;line-height:1.35}#god-wish .sw b{font-weight:400;width:1.2em;text-align:center}#god-wish .sw em{margin-left:auto;padding-left:6px;white-space:nowrap}#god-wish .sw.ok{color:#86efac}
#god-wish .chip{display:none}#god-wish.min{padding:4px 10px;cursor:pointer;pointer-events:auto}#god-wish.min>:not(.chip){display:none}#god-wish.min .chip{display:block;font-weight:700;color:#fde68a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#god-wish.min{max-width:min(260px,46vw);border-radius:99px}
body.mb-touch #god-wish .hd{width:28px;height:28px;line-height:28px}
/* 8차: 낮은 가로 화면에서 펼친 소원은 왼쪽 줄에 자리가 없어 화면 위로 잘렸다. 위치판 아래 가운데에 펼친다 */
body.mb-touch.mb-land #god-wish:not(.min){left:50%;bottom:auto;top:calc(56px + var(--mb-t,0px));transform:translateX(-50%);max-width:min(300px,38vw);max-height:calc(100vh - 70px);max-height:calc(100dvh - 70px);overflow:auto}`;

let J = null, cur = null;
const WALK_MAX = 700; // 이보다 멀면 차(자동 주행)로 간다. 가까운 청크(약 900 m)만 길 정보가 있다

// 걷는 길 찾기: 가까운 청크 도로(streamer.roadWaysAround, 등급 c 0 고속, 1~3 간선, 4 생활, 5 진입, 6 보도, 7 오솔길)를
// 3 m 격자로 이은 무향 그래프에서 A*. 고가(ys)는 뺀다. 찻길은 너비 반 + 1.3 m 만큼 진행 방향 오른쪽(보도)으로 비켜 걷는다.
// 반환: [x0, z0, x1, z1, ...] 또는 null. 한 번 찾는 데 수 ms (길 수천 개), 20초나 길을 벗어났을 때만 다시 찾는다.
export function walkRoute(g, x0, z0, x1, z1) {
  const S = g.streamer; if (!S?.roadWaysAround) return null;
  const R = Math.hypot(x1 - x0, z1 - z0) / 2 + 220, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const key = new Map(), X = [], Z = [], adj = [];
  // 4 m 안의 꼭짓점은 같은 점으로 본다 (길이 만나는 곳의 좌표가 청크나 길마다 조금씩 달라 이어지지 않던 것)
  const node = (x, z) => {
    const gx = Math.round(x / 4), gz = Math.round(z / 4);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of key.get((gx + a) * 100003 + gz + b) || []) if (Math.hypot(X[i] - x, Z[i] - z) < 4) return i;
    const i = X.length, k = gx * 100003 + gz; X.push(x); Z.push(z); adj.push([]); (key.get(k) || key.set(k, []).get(k)).push(i); return i;
  };
  for (const s of S.roadWaysAround(cx, cz, R)) {
    if (s.ys || !s.pts || s.pts.length < 2) continue;
    const m = s.c === 0 ? 3 : s.c <= 2 ? 1.15 : s.c >= 6 ? .9 : 1, off = s.c <= 5 && s.w >= 6 ? s.w / 2 + 1.3 : 0;
    let a = node(s.pts[0][0], s.pts[0][1]);
    for (let i = 1; i < s.pts.length; i++) {
      const b = node(s.pts[i][0], s.pts[i][1]); if (a === b) continue;
      const L = Math.hypot(X[b] - X[a], Z[b] - Z[a]) * m; adj[a].push(b, L, off); adj[b].push(a, L, off); a = b;
    }
  }
  if (X.length < 2) return null;
  let s0 = -1, s1 = -1, d0 = 60, d1 = 80;
  for (let i = 0; i < X.length; i++) { const a = Math.hypot(X[i] - x0, Z[i] - z0), b = Math.hypot(X[i] - x1, Z[i] - z1); if (a < d0) { d0 = a; s0 = i; } if (b < d1) { d1 = b; s1 = i; } }
  if (s0 < 0 || s1 < 0) return null;
  const n = X.length, cost = new Float64Array(n).fill(Infinity), via = new Int32Array(n).fill(-1), vo = new Float32Array(n), H = [];
  const push = (f, id) => { let i = H.push([f, id]) - 1; while (i) { const p = (i - 1) >> 1; if (H[p][0] <= f) break; [H[i], H[p]] = [H[p], H[i]]; i = p; } };
  const pop = () => { const t = H[0], l = H.pop(); if (H.length) { H[0] = l; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < H.length && H[a][0] < H[m][0]) m = a; if (b < H.length && H[b][0] < H[m][0]) m = b; if (m === i) break; [H[i], H[m]] = [H[m], H[i]]; i = m; } } return t; };
  cost[s0] = 0; push(0, s0);
  for (let it = 0; H.length && it < 40000; it++) {
    const [f, u] = pop(); if (u === s1) break; if (f > cost[u] + Math.hypot(X[u] - x1, Z[u] - z1) + 1e-6) continue;
    const A2 = adj[u];
    for (let q = 0; q < A2.length; q += 3) { const v = A2[q], c = cost[u] + A2[q + 1]; if (c < cost[v]) { cost[v] = c; via[v] = u; vo[v] = A2[q + 2]; push(c + Math.hypot(X[v] - x1, Z[v] - z1), v); } }
  }
  if (via[s1] < 0 && s1 !== s0) return null;
  const ids = []; for (let k = s1; k >= 0; k = via[k]) ids.push(k); ids.reverse();
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    const a = ids[Math.max(0, i - 1)], b = ids[Math.min(ids.length - 1, i + 1)], o = Math.max(vo[ids[i]], i + 1 < ids.length ? vo[ids[i + 1]] : 0);
    let dx = X[b] - X[a], dz = Z[b] - Z[a]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    out.push(X[ids[i]] - dz * o, Z[ids[i]] + dx * o); // 진행 방향 오른쪽 = (-dz, dx), 우측 보행
  }
  out.push(x1, z1);
  return out;
}

// 소원 대상 자리: 친구, 동료, 이웃은 그 사람이 있을 만한 곳, 나머지는 깃든 사람 자신의 장소
function spot(w, n, npc) {
  if (w.k !== 'meet' && w.k !== 'stay') return {};
  const rel = k => { const r = (n.rel || []).find(x => x[1] === k); return r && npc.who?.(r[0]); };
  const a = n.anchors || {};
  const at = w.to === 'f' ? (o => o && (o.anchors?.leisure || o.anchors?.home))(rel('f'))
    : w.to === 'c' ? (o => o && (o.anchors?.work || o.anchors?.home))(rel('c'))
    : w.to === 'nb' ? rel('n')?.anchors?.home
    : w.to === 'l' ? a.leisure || a.home : w.to === 'w' ? a.work : a.home;
  const O = G()?.manifest?.origin; if (!at || !O || !Number.isFinite(+at.lat)) return null;
  const x = (+at.lon - O.lon) * O.kx, z = -(+at.lat - O.lat) * O.kz;
  return { x, z, label: at.label || '' };
}

/** 깃든 순간 vignette.js가 부른다. 반환: 소원 한 줄(카드 머리에 넣을 글) 또는 null */
export async function start({ n, sit, v, npc, fill, onDone, hr }) {
  stop();
  J ||= await fetch(U('data/god/wishes.json')).then(r => r.json());
  const s = god().s; s.w ||= {};
  // 소원 상자: 큰 소원(오늘의 소원, 하나)과 작은 소원(지금 몸 상태에서 생기는 것, small-wish.js). 둘 다 선택이고, 접어 둘 수 있다(s.wh, 다음에도 접힌 채)
  if (!D.getElementById('god-wish-css')) { const st = D.createElement('style'); st.id = 'god-wish-css'; st.textContent = CSS; D.head.appendChild(st); }
  const el = D.createElement('div'); el.id = 'god-wish'; el.setAttribute('role', 'status');
  el.innerHTML = `<button type="button" class="hd" aria-label="${esc(L(J.ui.hide))}" title="${esc(L(J.ui.hide))}">▾</button><div class="wm"></div><div class="ws"></div><span class="chip"></span>`;
  D.body.appendChild(el);
  const wm = el.querySelector('.wm'), chip = el.querySelector('.chip');
  const box = { el, wm };
  let SM = null, big = 0;
  const upChip = () => { const c = big + (SM?.count() || 0); chip.textContent = `⭐ ${L(J.ui.chip)}${c ? ' ' + c : ''}${box.t && big ? ': ' + box.t : ''}`; if (!c && !wm.innerHTML && !el.querySelector('.ws').innerHTML) el.style.display = 'none'; else el.style.display = ''; };
  const setMin = m => { el.classList.toggle('min', !!m); s.wh = m ? 1 : 0; god().sv(); upChip(); };
  // 기본은 한 줄 칩으로 접혀 있다(화면을 가리지 않게). 데스크톱에서 펼쳐 둔 사람만 다음에도 펼친 채, 폰은 늘 접힌 채 시작
  if (s.wh !== 0 || D.body.classList.contains('mb-touch')) el.classList.add('min');
  el.addEventListener('click', e => { if (e.target.closest('.hd')) { e.stopPropagation(); setMin(1); } else if (el.classList.contains('min')) { e.stopPropagation(); setMin(0); } }, true);
  SM = await import(U('god/small-wish.js')).then(m => m.mount(el.querySelector('.ws'), J, n, () => upChip())).catch(() => null);
  box.SM = SM; box.upChip = upChip;
  if (s.w[n.uuid] === day()) return smallOnly(box, npc, n); // 오늘 이 사람의 큰 소원은 이미 들어줌: 작은 소원만
  // w: 1 = 일하는 사람의 소원(퇴근 뒤 한잔, 정시 퇴근). 무직, 65세 이상, 20세 미만에게는 내지 않는다
  // h: [시작, 끝) 시각이 붙은 소원은 그 사람 시계(hr)가 그 사이일 때만 (점심 약속은 점심때, 퇴근 뒤 한잔은 저녁에)
  const rest = isRestDay(), nw = noWork(n), atH = c => !(c.w && nw) && (c.wd == null || c.wd === +!rest) && (hr == null || !c.h || (c.h[0] <= c.h[1] ? hr >= c.h[0] && hr < c.h[1] : hr >= c.h[0] || hr < c.h[1]));
  const pool = (J.w[sit] || J.w[sit === 'relief' ? 'fine' : 'ok'] || []).filter(atH);
  const h = (n.uuid.charCodeAt(2) || 0) + +day().slice(8);
  let w = null, at = null;
  for (let i = 0; i < pool.length && !w; i++) { const c = pool[(h + i) % pool.length], p = spot(c, n, npc); if (p) { w = c; at = p; } }
  if (!w) return smallOnly(box, npc, n);
  const text = fill(L(w.t), v); big = 1; box.t = text;
  const me = { n, w, at, el, t: 0, won0: null, done: false };
  cur = me;
  if (G()) G().wishAt = Number.isFinite(at?.x) ? at : null; // 택시 행선지 (interact/city-interact.js taxi)
  G()?.ensureQuests?.().then(q => { me.won0 = q.state.won; }, () => {});
  const dirOf = (x, z, p) => L(J.ui.dirs[Math.round(((Math.atan2(x - p.x, p.z - z) * 57.3 + 360) % 360) / 45) & 7]);
  let sub0 = '';
  const show = sub => { sub0 = sub; if (me.done) return; wm.innerHTML = `<small><span>${esc(fill(L(J.ui.k), v))}</span></small><span translate="no">${esc(text)}</span>${sub ? `<em>${sub}</em>` : ''}<button type="button" class="au${me.au ? ' on' : ''}">${esc(L(me.au ? J.ui.autoOff : J.ui.auto))}</button>${me.au?.m ? `<em>${esc(me.au.m)}</em>` : me.note ? `<em>${esc(me.note)}</em>` : ''}`; };
  const note = t => { me.note = L(t); clearTimeout(me.nt); me.nt = setTimeout(() => { me.note = ''; show(sub0); }, 4000); show(sub0); };
  const anyPh = w.k === 'act' && w.fx?.length === 1 && w.fx[0] === 'flash'; // 사진 소원: 정해진 곳 없이 어디서든 (사진 모드로 한 장)
  show(anyPh ? esc(L(J.ui.anyPhoto)) : '');
  // 알아서 하기: 누르면 소원 장소(친구, 쉬는 곳, 맞는 가게, 가까운 시민, 일터)로 걸어가고(멀면 버스, 지하철로 친다) 도착하면 그 일을 시작한다.
  // 가게는 메뉴를 열고, 시민은 말을 건다. 사람이 방향키나 조이스틱을 쓰면 바로 멈춘다.
  const MV = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape'];
  const xz = a => { const O = G()?.manifest?.origin; return a && O && Number.isFinite(+a.lat) ? { x: (+a.lon - O.lon) * O.kx, z: -(+a.lat - O.lat) * O.kz } : null; };
  const pickT = () => {
    const p = G().st.pos, a = n.anchors || {};
    if (w.k === 'meet' || w.k === 'stay') return { x: at.x, z: at.z, r: w.k === 'meet' ? 20 : 8 };
    if (w.k === 'earn') { const q = xz(a.work || a.home); return q && { ...q, r: 15, job: 1 }; }
    if (w.fx.includes('talk')) { // 가까운 시민 (지금 깃든 사람 말고)
      let best = null, bd = 400; for (const ag of npc.active || []) { if (!ag?.npc || ag.npc.uuid === n.uuid) continue; const d = Math.hypot(ag.x - p.x, ag.z - p.z); if (d < bd) { bd = d; best = ag; } }
      return best && { ag: best, get x() { return best.x; }, get z() { return best.z; }, r: 2.5 };
    }
    // 이 소원에 맞는 가게: 실제 간판(signs.js signInfo) 이름을 가게 종류로 나누고, 그 종류 메뉴에 맞는 활동이 있는지 본다 (city-interact.json)
    const CI = me.ci; if (!CI) return null;
    const ok = new Set(Object.entries(CI.menu).filter(([, m]) => m.some(r => w.fx.includes(r[2]))).map(([k]) => k));
    let best = null, bd = 1500;
    for (const grp of G().streamer.root?.children || []) for (const o of grp.children) for (const sg of o.userData.signInfo || []) {
      const d = Math.hypot(sg[0] - p.x, sg[1] - p.z); if (d >= bd || sg[2] - (G().heightAt?.(sg[0], sg[1]) ?? p.y) > 7) continue; // 위층 간판(바닥에서 7m 넘게)은 걸어 들어갈 수 없다
      const hit = CI.re.find(([, re]) => !re || re.test(sg[3])), k = hit && (hit[1] || sg[4] === 0 ? hit[0] : 'info');
      if (ok.has(k) || (sg[4] === 0 && w.fx.includes("eat"))) /* 간판 분류 0 = 음식점 */ { bd = d; best = { x: sg[0], z: sg[1], r: 4.5, shop: sg[3], c: { kind: 'shop', sk: k, x: sg[0], z: sg[1], d: 0, r: 5, name: sg[3], cat: sg[4], icon: hit?.[2] || '🏬', label: sg[3] + ' ' + (hit?.[3] || '') } }; }
    }
    if (best || me.again) return best;
    // 근처 간판이 아직 없으면(거리 글씨는 가까운 청크만 만든다) 그 사람의 단골 장소로 먼저 가서 다시 찾는다
    const q = xz(a.leisure || a.home); return q && { ...q, r: 25, again: 1 };
  };
  const kd = e => { if (me.au && e.isTrusted && MV.includes(e.code)) auStop(J.ui.autoStop); };
  const pd = e => { if (me.au && e.target?.closest?.('#mb-stickzone,#mb-stick')) auStop(J.ui.autoStop); };
  const auStop = msg => {
    const A = me.au; if (!A) return; me.au = null; cancelAnimationFrame(A.raf); A.W?.stop(); if (A.w) G()?.keys?.delete('KeyW'); if (A.ph === 'car' && A.tr?.autopiloting) A.tr.autopilot(false);
    removeEventListener('keydown', kd, true); removeEventListener('pointerdown', pd, true);
    msg ? note(msg) : show(sub0);
  };
  const auStart = async () => {
    const g = G(); if (!g?.st) return;
    if (g.st.mode === 'drive' || g.st.mode === 'fly') g.setMode?.('walk'); // 차나 하늘에서 누르면 내려서 걷는다
    if (anyPh) return note(J.ui.anyPhoto);
    if (g.st.mode !== 'walk') return note(J.ui.autoWait);
    if (w.k === 'act' && !w.fx.includes('talk') && !me.ci) {
      const cj = await fetch(U('data/city-interact.json')).then(r => r.json()).catch(() => null);
      if (cj) me.ci = { menu: cj.menu || {}, re: cj.shop.map(([k, re, icon, verb]) => [k, re && new RegExp(re, 'i'), icon, verb]) };
    }
    // 간판 글씨는 청크가 들어온 뒤 조금 늦게 생기므로 몇 초 다시 찾아본다
    let T = pickT();
    for (let i = 0; i < (me.again ? 8 : 3) && (!T || T.again) && !me.done; i++) { await new Promise(r => setTimeout(r, 1000)); T = pickT() || T; }
    if (!T) return note(J.ui.autoNone);
    const NV = await import(U('nav/nav.js')).catch(() => null); // 1m 칸 길 찾기: 건물을 돌아 보도로, 횡단보도와 교차로로 건넌다 (public/nav/nav.js)
    const A = me.au = { T, t0: performance.now(), lt: performance.now(), lp: null, st: 0, sk: 0, w: 0, k: 0, rt: null, rT: 0, ph: 'walk', m: T.shop || '', W: NV?.walker(g), gx: null, wr: '' };
    addEventListener('keydown', kd, true); addEventListener('pointerdown', pd, true); show(sub0);
    const P = g.st.pos;
    const arrive = async () => {
      A.W?.stop(); if (A.w) { g.keys.delete('KeyW'); A.w = 0; }
      if (T.ag) { await npc.openDrawer?.(T.ag.npc.uuid); await npc.chat?.(T.ag.npc.uuid); return auStop(); }
      if (T.shop) { const ci = await g.ensureInteract?.(); for (let i = 0; i < 8 && ci?.current?.kind !== 'shop'; i++) await new Promise(r => setTimeout(r, 200)); ci?.current?.kind === 'shop' ? ci.use?.() : ci?.run?.(T.c); return auStop(); } // 문 앞에서 그 가게 메뉴를 연다 (E 키와 같은 창)
      if (T.again) { me.au = null; me.again = 1; cancelAnimationFrame(A.raf); removeEventListener('keydown', kd, true); removeEventListener('pointerdown', pd, true); return auStart(); }
            if (T.job) { (await g.phone?.())?.go?.('job'); return auStop(); }
      if (w.k === 'stay') { A.m = L(J.ui.autoStay); show(sub0); return; } // 머무르는 동안은 그대로 둔다 (1초 점검이 시간을 센다)
    };
    // 걸을 길: 가까운 청크의 실제 길(보도, 골목, 찻길 가장자리)을 이은 그래프에서 A*로 찾는다. 찻길은 오른쪽 보도 쪽으로 비켜 걷는다.
    const plan = () => {
      const Gl = A.ph === 'toCar' ? A.sub : T, R = A.rt = walkRoute(g, P.x, P.z, Gl.x, Gl.z); A.k = 0; A.rT = 0; if (!R) return;
      // 지금 자리에서 가장 가까운 꼭짓점 다음부터 걷는다 (다시 찾을 때 뒤로 돌아가지 않게)
      let bd = Infinity; for (let i = 0; i < R.length; i += 2) { const q = Math.hypot(R[i] - P.x, R[i + 1] - P.z); if (q < bd) { bd = q; A.k = i; } }
      if (A.k + 2 < R.length) { const ax = R[A.k + 2] - R[A.k], az = R[A.k + 3] - R[A.k + 1]; if ((P.x - R[A.k]) * ax + (P.z - R[A.k + 1]) * az > 0) A.k += 2; }
    };
    const step = () => {
      if (me.au !== A) return;
      A.raf = requestAnimationFrame(step);
      const now = performance.now(), dt = Math.min(.25, (now - A.lt) / 1e3); A.lt = now;
      if (me.done) return auStop();
      if (A.ph === 'car') { // 차로 이동: 도로 그래프 자동 주행(src/traffic). 다 오면 내려서 걷는다
        if (g.st.mode !== 'drive') { A.ph = 'walk'; A.rt = null; A.gx = null; return; }
        if (!A.tr?.autopiloting && (A.ct += dt) > 1.2) { g.setMode?.('walk'); A.ph = 'walk'; A.rt = null; A.gx = null; A.m = ''; show(sub0); }
        return;
      }
      if (A.ph === 'wait') return;
      if (g.st.mode !== 'walk') return auStop();
      if (A.arr) return;
      const d = Math.hypot(T.x - P.x, T.z - P.z);
      if (d <= T.r) { A.arr = 1; return void arrive(); }
      if (d > WALK_MAX && !A.far) { A.far = 1; void ride(d); return; }
      const Gl = A.ph === 'toCar' ? A.sub : T;
      if (A.ph === 'toCar' && Math.hypot(Gl.x - P.x, Gl.z - P.z) < 6) { void startCar(); return; }
      if (A.W) { // 1m 칸 길 찾기로 걷는다. 움직이는 목표(사람)는 4m 넘게 움직이면 다시 찾는다. 정말 길이 없을 때만 옮긴다
        A.W.step(dt);
        if (A.wr !== 'go' || A.gx === null || Math.hypot(Gl.x - A.gx, Gl.z - A.gz) > 4) {
          A.gx = Gl.x; A.gz = Gl.z; A.wr = 'go'; const toCar = A.ph === 'toCar';
          A.W.go(Gl.x, Gl.z, { r: toCar ? 5 : T.r }).then(res => {
            if (me.au !== A || res === 'stopped') return; A.wr = res;
            if (toCar) { if (res === 'failed') void startCar(); return; }
            if (res === 'arrived' || Math.hypot(T.x - P.x, T.z - P.z) < 12) { A.arr = 1; return void arrive(); }
            const q = T.ag ? { x: T.x + 1.5, z: T.z + 1.5 } : (g.streamer.nearestRoad?.(T.x, T.z, 25) || T); A.gx = null; void g.teleport(q.x, q.z);
          });
        }
        return;
      }
      if (!A.rt) plan(); // 다시 찾기는 길에서 벗어났을 때만 (주기적으로 바꾸면 갈림길에서 오락가락한다)
      const R = A.rt;
      let tx = Gl.x, tz = Gl.z;
      if (R) {
        while (A.k < R.length - 2 && Math.hypot(R[A.k] - P.x, R[A.k + 1] - P.z) < 2.6) A.k += 2;
        // 길에서 25 m 넘게 벗어나면(밀리거나 막혀서) 다시 찾는다
        if (Math.hypot(R[A.k] - P.x, R[A.k + 1] - P.z) > 40) { plan(); return; }
        if (A.k < R.length - 2) { tx = R[A.k]; tz = R[A.k + 1]; }
      }
      g.st.camYaw = Math.atan2(tx - P.x, tz - P.z) - Math.PI; if (!A.w) { g.keys.add('KeyW'); A.w = 1; }
      A.fr = (A.fr || 0) + 1;
      if ((A.st += dt) > 1.6 && A.fr >= 45) { A.fr = 0; // 시간과 프레임 둘 다 채워야 막힘 판정 (느린 기기에서 잘못 막힘으로 보지 않게)
        const moved = A.lp ? Math.hypot(P.x - A.lp[0], P.z - A.lp[1]) : 9;
        if (moved < .8 && d < 9) { A.arr = 1; return void arrive(); } // 벽이나 사람에 막혀도 가까우면 도착
        if (moved < .8) { // 막힘: 다음 꼭짓점으로 넘기고, 세 번 막히면 그 꼭짓점으로 살짝 건너뛴다
          if (R && A.k < R.length - 2) A.k += 2;
          if (++A.sk >= 3) { A.sk = 0; const q = R && A.k < R.length ? { x: R[A.k], z: R[A.k + 1] } : (g.streamer.nearestRoad?.(T.x, T.z, 25) || T); void g.teleport(q.x, q.z); }
        } else A.sk = 0;
        A.lp = [P.x, P.z]; A.st = 0;
      }
    };
    // 먼 곳(걸을 길 정보가 없는 거리): 차도(자동 주행 도로 그래프)까지 걸어가 내 차를 불러 타고 자동 주행한다. 도착하면 내려서 마저 걷는다.
    // 차를 쓸 수 없으면(도로 그래프 없음 등) 대중교통을 탄 것으로 치고 옮긴다.
    const ride = async d => {
      A.W?.stop(); if (A.w) { g.keys.delete('KeyW'); A.w = 0; }
      A.ph = 'wait'; A.dd = d;
      const tr = A.tr = await g.ensureTraffic?.().catch(() => null);
      if (me.au !== A) return;
      const E = tr?.graph?.edges; let q = null, bd = 300;
      if (E && g.toggleCar) for (const e of E) { if (e.dead || e.ys || !e.pts || e.c > 4) continue; const Pp = e.pts; for (let i = 0; i + 3 < Pp.length; i += 2) { const dd = Math.hypot(Pp[i] - P.x, Pp[i + 1] - P.z); if (dd < bd) { bd = dd; q = { x: Pp[i], z: Pp[i + 1], yaw: Math.atan2(-(Pp[i + 2] - Pp[i]), -(Pp[i + 3] - Pp[i + 1])) }; } } }
      if (!q) return hop();
      A.sub = q; A.rt = null; A.m = L(J.ui.autoToCar); show(sub0); A.ph = 'toCar';
    };
    const startCar = async () => {
      A.ph = 'wait'; A.W?.stop(); if (A.w) { g.keys.delete('KeyW'); A.w = 0; }
      g.toggleCar(true); for (let i = 0; i < 30 && g.st.mode !== 'drive'; i++) await new Promise(r => setTimeout(r, 200)); // 차 모델을 처음 받을 때는 조금 걸린다
      if (me.au !== A) return;
      const c = g.st.car, q = A.sub;
      if (g.st.mode === 'drive' && c) { c.pos.x = q.x; c.pos.z = q.z; c.yaw = q.yaw; c.speed = 0; } // 차는 찻길 위, 가는 방향으로 선다
      if (g.st.mode === 'drive' && A.tr?.autopilot(true, T.x, T.z)) { A.ct = 0; A.ph = 'car'; A.m = L(J.ui.autoCar); show(sub0); return; }
      if (g.st.mode === 'drive') g.setMode?.('walk');
      return hop();
    };
    const hop = async () => {
      const d = A.dd, r = g.streamer.nearestRoad?.(T.x, T.z, 60), q = r || { x: T.x, z: T.z };
      A.m = L((d < 1500 ? J.ui.autoBus : J.ui.autoSub).replace('{m}', Math.round(d / 1000 * (d < 1500 ? 4 : 2.5) + 5))); show(sub0); // 이동 시간은 거리로 어림 (추정)
      await g.teleport(q.x, q.z); A.lp = null; A.st = 0; A.rt = null; A.gx = null; A.ph = 'walk';
    };
    A.raf = requestAnimationFrame(step);
  };
  wm.onclick = e => { if (!e.target.closest('.au')) return; me.au ? auStop() : void auStart(); };
  const finish = async () => {
    if (me.done) return; auStop(); me.done = true; if (G()?.wishAt === at) G().wishAt = null;
    s.w[n.uuid] = day(); s.wn = (s.wn || 0) + 1; (s.wd ||= {})[day()] = (s.wd[day()] || 0) + 1;
    for (const k of Object.keys(s.wd)) if (k !== day()) delete s.wd[k];
    const k = Object.keys(s.w); if (k.length > 300) delete s.w[k[0]];
    // 인연: 같은 사람의 소원을 다른 날 들어줄수록 깊어진다 (s.b[uuid] = [횟수, 마지막 날]). 피드에 그 뒤 이야기가 이어지고 보너스가 커진다
    const B = s.b ||= {}, bn = (B[n.uuid]?.[0] || 0) + 1; delete B[n.uuid]; B[n.uuid] = [bn, day()]; // 맨 뒤로 옮겨 오래된 것부터 지운다
    const kb = Object.keys(B); if (kb.length > 200) delete B[kb[0]];
    const xp = J.xp + (J.bondXp || 0) * (Math.min(bn, 3) - 1);
    if (w.comfort || bn >= 2) await import(U('npc/psyche.js')).then(m => m.load(D.baseURI)).then(P => P.comfort(n)).catch(() => {});
    const e = fill(w.e, v), t = s.t ||= {}; t[n.uuid] = [day(), e];
    if (w.p) { const fp = s.fp ||= {}; fp[n.uuid] = [day(), fill(w.p, v)]; const k2 = Object.keys(fp); if (k2.length > 100) delete fp[k2[0]]; } // 피드에 그 사람이 쓰는 글(public/phone/feed.js)
    god().sv();
    // 하루 목표(J.goal명): 채운 날 연속 일수(s.ws = { d: 마지막 달성일, n })에 따라 보너스
    let gl = '';
    if (s.wd[day()] === J.goal) {
      const y = new Date(Date.now() + 9 * 36e5 - 864e5).toISOString().slice(0, 10), ws = s.ws ||= { d: '', n: 0 };
      ws.n = ws.d === y ? ws.n + 1 : 1; ws.d = day(); god().sv();
      const gx = J.goalXp * Math.min(ws.n, 5);
      G()?.ensureQuests?.().then(q => q.addXp?.(gx, J.goalWon), () => {});
      gl = fill(L(J.ui.goal), { s: ws.n, x: gx, w: J.goalWon.toLocaleString() });
    }
    G()?.ensureQuests?.().then(q => q.addXp?.(xp, 0), () => {});
    big = 0; upChip(); el.classList.add('ok'); wm.innerHTML = `<small>${esc(fill(L(J.ui.done), v))}</small><span translate="no">${esc(fill(L(w.r), v))}</span><em>${esc(fill(L(J.ui.xp), { x: xp }))}</em>${bn > 1 ? `<small>🤝 ${esc(fill(L(bn === 3 ? J.ui.bondUp : J.ui.bondLv), { n: v.n, b: Math.min(bn, 3) }))}</small>` : ''}<small>${esc(fill(L(J.ui.today), { c: s.wd[day()], g: J.goal }))}</small>${gl ? `<small>🎉 ${esc(gl)}</small>` : ''}`;
    onDone?.(e);
    setTimeout(() => { if (cur !== me) return; wm.innerHTML = ''; el.classList.remove('ok'); upChip(); }, 12000); // 큰 소원이 끝나도 작은 소원은 남는다
  };
  // 가게와 시민 대화가 보내는 활동. 깃든 사람 자신의 장면 선택(u가 그 사람)은 세지 않는다
  const onAct = e => { const d = e.detail || {}; if (!me.done && w.k === 'act' && w.fx.includes(d.fx) && d.u !== n.uuid) finish(); };
  addEventListener('koop:act', onAct);
  const tm = setInterval(() => {
    const life = npc.life; if (!life || life.n !== n) return stop();
    if (D.hidden) return;
    const p = G()?.st?.pos; if (!p) return;
    SM?.tick(p);
    if (me.done) return;
    if (w.k === 'earn') {
      G()?.ensureQuests?.().then(Q => { if (me.won0 == null) me.won0 = Q.state.won; const left = w.v - (Q.state.won - me.won0); left <= 0 ? finish() : show(esc(fill(L(J.ui.earn), { m: left.toLocaleString() }))); }, () => {});
      return;
    }
    if (w.k === 'act') return;
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    if (w.k === 'meet') return d <= 35 ? finish() : show(`${Math.round(d)}m ${dirOf(at.x, at.z, p)}`);
    if (d <= 40) { me.t++; if (me.t >= w.s) return finish(); show(esc(fill(L(J.ui.stay), { s: w.s - me.t }))); }
    else show(`${Math.round(d)}m ${dirOf(at.x, at.z, p)}`);
  }, 1000);
  me.stop = () => { auStop(); clearInterval(tm); removeEventListener('koop:act', onAct); SM?.stop(); el.remove(); };
  upChip();
  return text;
}

// 큰 소원 없이 작은 소원만 있을 때: 1초 점검과 정리만 둔다
function smallOnly({ el, SM, upChip }, npc, n) {
  if (!SM) { el.remove(); return null; }
  const tm = setInterval(() => { if (npc.life?.n !== n) return stop(); if (!D.hidden) SM.tick(G()?.st?.pos); }, 1000);
  cur = { stop() { clearInterval(tm); SM.stop(); el.remove(); } };
  upChip();
  return null;
}

export function stop() { if (G()) G().wishAt = null; if (cur) { const c = cur; cur = null; c.stop?.(); } }
