// 작은 옆 카드(깃든 하루 장면, 성격 문항, 리포트 알림, 도시 퀴즈, 오늘의 소원)를 손가락이나 마우스로 끌어 옮기고 그 자리를 기억한다.
// 폰에서는 카드를 훨씬 작게 줄이고, 긴 장면 글은 세 줄만 보이다가 누르면 펼친다.
// 카드 코드는 건드리지 않는다: body에 붙는 카드를 MutationObserver로 보고 처음 나타날 때 한 번 손잡이를 단다.
// 번들 밖 모듈. index.html 권능 스크립트가 시작 뒤 한 번 불러온다. 프레임 코드 없음.
const D = document, KEY = 'seoulworld-rpg.dock.v1';
// 카드 id -> 위치 묶음 (같은 묶음은 같은 자리를 쓴다)
const CARDS = { 'god-vg': 'q', 'god-q': 'q', 'god-me-peek': 'q', 'city-quiz': 'q', 'god-wish': 'w' };
let S = {}; try { S = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {}
const sv = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
const cl = (v, a, b) => Math.max(a, Math.min(b, v));

const CSS = `.sd-on{touch-action:none;cursor:grab}.sd-on.sd-drag{cursor:grabbing;transition:none!important;box-shadow:0 0 0 2px #a78bfa,0 12px 30px #000a!important}
.sd-on .sd-grip{position:absolute;top:3px;left:50%;width:26px;height:3px;margin-left:-13px;border-radius:2px;background:#ffffff38;pointer-events:none}
body.mb-touch #god-vg,body.mb-touch #god-q,body.mb-touch #god-me-peek,body.mb-touch #city-quiz{width:min(206px,54vw)!important;padding:8px 9px 7px!important;font-size:11px!important;line-height:1.4!important;border-radius:11px!important;max-height:none!important}
body.mb-touch #god-vg{max-height:calc(100vh - 460px)!important;max-height:calc(100dvh - 460px)!important;overflow:auto!important}body.mb-land #god-vg{max-height:calc(100vh - 185px)!important;max-height:calc(100dvh - 185px)!important}
body.mb-touch #god-vg .k,body.mb-touch #god-q small,body.mb-touch #city-quiz .qz-k{font-size:9.5px!important}
body.mb-touch #god-vg .m,body.mb-touch #god-vg .bk,body.mb-touch #god-vg .w{font-size:9.5px!important;margin-top:2px!important;padding:3px 6px!important}
body.mb-touch #god-vg .w{display:none!important}body.mb-touch #god-vg .m{padding:0!important;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
body.mb-touch #god-vg .t,body.mb-touch #god-vg .r,body.mb-touch #god-q p,body.mb-touch #city-quiz .qz-q{font-size:11px!important;margin:4px 0 0!important;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
body.mb-touch #god-vg.sd-open .t,body.mb-touch #god-vg.sd-open .r,body.mb-touch #city-quiz.sd-open .qz-q{-webkit-line-clamp:unset;display:block}
body.mb-touch #god-vg .c{gap:3px!important;margin-top:5px!important}body.mb-touch #god-vg button{padding:4px 7px!important;font-size:10.5px!important;gap:5px!important;border-radius:7px!important}
body.mb-touch #god-vg button kbd,body.mb-touch #god-vg .f .h,body.mb-touch #god-q .f span{display:none!important}
body.mb-touch #god-vg .f{margin-top:3px!important;font-size:9.5px!important}body.mb-touch #god-q .c{margin-top:6px}body.mb-touch #god-q .c button{min-height:40px;display:flex;align-items:center;justify-content:center;padding:0!important;font-size:13px!important}body.mb-touch #god-q .lk{font-size:9.5px!important;margin-top:2px!important;color:#94a3b8!important}body.mb-land #god-q{width:min(280px,40vw)!important}body.mb-port #god-q{width:min(266px,calc(100vw - 124px))!important}body.mb-touch #god-q .f u{padding:6px 8px;margin:-4px -6px -4px 0}
body.mb-touch #god-q .f{justify-content:flex-end!important;margin-top:2px!important;font-size:9.5px!important}body.mb-touch #god-me-peek p{display:none}
body.mb-touch #city-quiz .qz-o{gap:3px!important}body.mb-touch #city-quiz .qz-o button{padding:4px 7px!important;font-size:10.5px!important}
body.mb-touch #god-wish{font-size:10.5px!important;padding:4px 9px!important;max-width:48vw!important}
/* 8차: 낮은 가로 화면의 소원 알약은 오른쪽 장면 카드 자리(오른쪽에서 274 px부터) 앞에서 줄임표로 끊는다 */
body.mb-land #god-wish.min{max-width:min(300px,36vw)!important}`;

function place(el, g) {
  const p = S[g]; if (!p) return;
  const r = el.getBoundingClientRect(), x = cl(p[0] * innerWidth, 4, innerWidth - r.width - 4), y = cl(p[1] * innerHeight, 4, innerHeight - Math.min(r.height, innerHeight * .6) - 4);
  for (const [k, v] of [['left', x + 'px'], ['top', y + 'px'], ['right', 'auto'], ['bottom', 'auto'], ['transform', 'none'], ['translate', 'none'], ['scale', 'none']]) el.style.setProperty(k, v, 'important');
}

function hook(el) {
  const g = CARDS[el.id]; if (!g || el.dataset.sd) return;
  el.dataset.sd = 1; el.classList.add('sd-on');
  if (!el.querySelector('.sd-grip')) { const gr = D.createElement('i'); gr.className = 'sd-grip'; el.appendChild(gr); }
  place(el, g); requestAnimationFrame(() => place(el, g));
  // 폰: 줄인 장면 글을 누르면 펼친다
  el.addEventListener('click', e => { if (e.target.closest('.t,.r,.qz-q')) el.classList.toggle('sd-open'); });
}
const SEL = Object.keys(CARDS).map(k => '#' + k).join(',');
// 끌기: window 캡처 단계에서 받는다 (다른 터치 처리가 전파를 멈춰도 카드 끌기는 동작하도록).
// 손가락은 touch 이벤트(좌표가 확실함), 마우스와 펜은 pointer 이벤트로 받는다.
let drag = null;
function down(target, x, y, id) {
  const el = target?.closest?.(SEL); if (!el || !el.dataset.sd || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
  const r = el.getBoundingClientRect(); drag = { el, g: CARDS[el.id], id, sx: x, sy: y, ox: r.left, oy: r.top, moved: false };
}
function move(e, x, y, id) {
  const d = drag; if (!d || id !== d.id) return;
  const dx = x - d.sx, dy = y - d.sy;
  if (!d.moved && Math.hypot(dx, dy) < 7) return;
  if (!d.moved) { d.moved = true; d.el.classList.add('sd-drag'); }
  if (e.cancelable) e.preventDefault(); e.stopImmediatePropagation(); // 화면 둘러보기(터치 시점)로 넘어가지 않게
  const r = d.el.getBoundingClientRect(), nx = cl(d.ox + dx, 4, innerWidth - r.width - 4), ny = cl(d.oy + dy, 4, innerHeight - 40);
  for (const [k, v] of [['left', nx + 'px'], ['top', ny + 'px'], ['right', 'auto'], ['bottom', 'auto'], ['transform', 'none'], ['translate', 'none'], ['scale', 'none']]) d.el.style.setProperty(k, v, 'important');
}
function up(e, id) {
  const d = drag; if (!d || id !== d.id) return; drag = null;
  if (!d.moved) return;
  d.el.classList.remove('sd-drag'); e.stopImmediatePropagation();
  const r = d.el.getBoundingClientRect(); S[d.g] = [r.left / innerWidth, r.top / innerHeight]; sv();
  // 끌기가 끝난 뒤 따라오는 누르기(click)는 버튼을 누른 것으로 치지 않는다
  const kill = c => { c.stopImmediatePropagation(); c.preventDefault(); }; addEventListener('click', kill, { capture: true, once: true }); setTimeout(() => removeEventListener('click', kill, true), 120);
}
function bindDrag() {
  const o = { capture: true, passive: false }, T = e => e.changedTouches[0];
  addEventListener('touchstart', e => { if (!drag) { const t = T(e); down(e.target, t.clientX, t.clientY, 't' + t.identifier); } }, o);
  addEventListener('touchmove', e => { for (const t of e.changedTouches) move(e, t.clientX, t.clientY, 't' + t.identifier); }, o);
  const te = e => { for (const t of e.changedTouches) up(e, 't' + t.identifier); };
  addEventListener('touchend', te, o); addEventListener('touchcancel', te, o);
  addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' && e.button === 0) down(e.target, e.clientX, e.clientY, 'p' + e.pointerId); }, true);
  addEventListener('pointermove', e => { if (e.pointerType !== 'touch') move(e, e.clientX, e.clientY, 'p' + e.pointerId); }, o);
  const pe = e => { if (e.pointerType !== 'touch') up(e, 'p' + e.pointerId); };
  addEventListener('pointerup', pe, true); addEventListener('pointercancel', pe, true);
}

export function start() {
  if (D.getElementById('sd-css')) return;
  const s = D.createElement('style'); s.id = 'sd-css'; s.textContent = CSS; D.head.appendChild(s);
  bindDrag();
  for (const id in CARDS) { const el = D.getElementById(id); if (el) hook(el); }
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && CARDS[n.id]) hook(n); }).observe(D.body, { childList: true });
  addEventListener('resize', () => { for (const id in CARDS) { const el = D.getElementById(id); if (el?.dataset.sd) place(el, CARDS[id]); } });
}
/** 옮긴 자리를 처음 자리로 되돌린다 */
export function reset() { S = {}; sv(); }
