// 플레이 기록 (성격 추정의 행동 증거, public/god/b5.js FEATS). 이 브라우저 localStorage에만 남고 어디에도 보내지 않는다.
// 10초에 한 번 위치 칸(500m)과 놀이 시간만 보고, 나머지는 이벤트로 센다:
//   koop:act talk, jeong -> social / gift -> help   koop:log aggro(수배), jack(차 빼앗기) -> aggro / help(구급, 소방 임무) / done(퀘스트, 보상)
// 번들 밖 모듈. index.html 권능 스크립트가 게임 시작 8초 뒤 한 번 불러온다. 프레임 코드 없음.
const KEY = 'seoulworld-rpg.playlog.v1', D = document;
let L = null, tm = 0, dirty = 0, cells = new Set();
const load = () => { try { L = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {} L ||= {}; L.h ||= 0; L.c ||= []; L.n ||= {}; L.tg ||= 0; return L; };
const sv = () => { if (!dirty) return; dirty = 0; try { localStorage.setItem(KEY, JSON.stringify(L)); } catch {} };
const inc = k => { (L || load()).n[k] = (L.n[k] || 0) + 1; dirty = 1; sv(); };

export function start() {
  if (tm) return; load(); cells = new Set(L.c);
  tm = setInterval(() => {
    const g = window.__game, p = g?.st?.pos; if (!p || D.hidden) return;
    L.h += 10 / 3600; dirty = 1;
    if ((g.online?.peers?.() || []).length) L.tg += 10 / 3600;
    const c = Math.floor(p.x / 500) + ',' + Math.floor(p.z / 500);
    if (!cells.has(c) && cells.size < 4000) { cells.add(c); L.c.push(c); }
    if ((L.h * 360 | 0) % 6 === 0) sv(); // 1분에 한 번 저장
    // 성격 문항: 4분(폰은 8분)에 하나까지, 다른 카드가 없고 3분 이상 논 뒤에만 (public/god/me.js askItem이 나머지 조건을 본다)
    if (L.h > 0.05 && Date.now() - (window.__god?.s?.b?.qt || 0) > (D.body.classList.contains('mb-touch') ? 48e4 : 24e4) && !D.getElementById('god-vg') && !D.getElementById('god-q')) import(new URL('god/me.js', D.baseURI).href).then(m => m.askItem()).catch(() => {});
  }, 10000);
  addEventListener('koop:act', e => { const f = e.detail?.fx; if (f === 'talk' || f === 'jeong') inc('social'); else if (f === 'gift') inc('help'); });
  addEventListener('koop:log', e => { const k = e.detail?.k; if (k === 'aggro' || k === 'jack') inc('aggro'); else if (k === 'help' || k === 'done') inc(k); });
  addEventListener('pagehide', sv);
}

/** b5.js featZ가 읽는 요약 */
export function summary() {
  load();
  const pw = Object.keys(window.__god?.s?.a || {}).length;
  return { hours: L.h, explore: L.c.length, powers: pw, social: L.n.social || 0, together: L.h > 0 ? L.tg / L.h : 0, help: L.n.help || 0, aggro: L.n.aggro || 0, done: L.n.done || 0 };
}
export function reset() { L = { h: 0, c: [], n: {}, tg: 0 }; cells = new Set(); dirty = 1; sv(); }
