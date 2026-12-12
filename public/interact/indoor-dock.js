// 집과 가게의 실내 조작판. 위치는 남은 화면의 비율로 기억해 회전 뒤에도 같은 모서리에 둔다.
export function indoorDock(bar) {
  const doc = bar.ownerDocument, win = doc.defaultView;
  if (!doc.getElementById('indoor-dock-css')) {
    const style = doc.createElement('style');
    style.id = 'indoor-dock-css';
    style.textContent = `
.in-ui{touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab;box-sizing:border-box;gap:4px}
.in-ui.dragging,.in-ui.dragging button{cursor:grabbing}
.in-ui button{min-height:36px}
.in-ui button[data-tool]{padding:0;width:36px;height:36px;display:grid;place-items:center}
.in-ui button svg{width:19px;height:19px;pointer-events:none}
.in-ui .grip{height:24px;width:10px;flex:none;background:radial-gradient(circle,#ffffff9c 1px,transparent 1.5px) 0 0/5px 6px}
body.hm-in #hm-ui.compact,body.ci-inside #ci-ui.compact{display:grid;grid-template-columns:auto auto 38px;padding:5px}
.in-ui.compact b{display:none}
.in-ui.compact button[data-u]{padding:7px 8px;min-height:38px;white-space:normal;overflow-wrap:anywhere}
.in-ui.compact button[data-tool]{width:38px;height:38px}
.in-ui.compact .grip{grid-area:1/1/2/-1;width:30px;height:6px;justify-self:center}
.in-ui.compact [data-tool=fold]{grid-area:2/3}
.in-ui.compact [data-tool=reset]{grid-area:3/3}
#ci-ui.compact button[data-u]{grid-column:1/3}
body.hm-in #hm-ui.mini,body.ci-inside #ci-ui.mini{display:flex;padding:3px;border-radius:50%}
.in-ui.mini>:not([data-tool=fold]){display:none}
.in-ui.mini button[data-tool=fold]{border-radius:50%;width:40px;height:40px}`;
    doc.head.appendChild(style);
  }
  const icon = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  let pos, drag, blocked = false;
  const fold = doc.createElement('button'), reset = doc.createElement('button');
  fold.dataset.tool = 'fold';
  reset.dataset.tool = 'reset';
  reset.title = '원래 위치';
  reset.setAttribute('aria-label', reset.title);
  reset.innerHTML = icon('M3 4v6h6 M3 10a9 9 0 1 1 2 8');
  function toggle(mini) {
    bar.classList.toggle('mini', mini);
    fold.title = mini ? '펼치기' : '접기';
    fold.setAttribute('aria-label', fold.title);
    fold.setAttribute('aria-expanded', String(!mini));
    fold.innerHTML = icon(mini ? 'M3 11l9-8 9 8 M5 10v11h14V10 M10 21v-7h4v7' : 'M5 12h14');
    fit();
  }
  function bounds() {
    const s = win.getComputedStyle(bar), pad = side => 8 + (parseFloat(s.getPropertyValue('--mb-' + side)) || 0);
    const left = pad('l'), top = pad('t'), w = bar.offsetWidth, h = bar.offsetHeight;
    return { left, top, w, h, dx: Math.max(0, win.innerWidth - pad('r') - left - w), dy: Math.max(0, win.innerHeight - pad('b') - top - h) };
  }
  function move(x, y, b) {
    x = Math.max(b.left, Math.min(b.left + b.dx, x));
    y = Math.max(b.top, Math.min(b.top + b.dy, y));
    Object.assign(bar.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    return [x, y];
  }
  function fit() {
    if (!bar.offsetWidth) return;
    const mobile = doc.body.classList.contains('mb-touch');
    bar.classList.toggle('compact', mobile || win.innerWidth < 580);
    const b = bounds();
    let x = b.left + (pos?.[0] ?? +mobile) * b.dx, y = b.top + (pos?.[1] ?? 1) * b.dy;
    // 작은 화면에서 이동 스틱으로 조작판을 끌어도 스틱을 가리지 않는다.
    const stick = doc.getElementById('mb-stick')?.getBoundingClientRect();
    if (mobile && stick?.width && x < stick.right + 4 && x + b.w > stick.left && y < stick.bottom && y + b.h > stick.top - 4) {
      if (stick.right + 4 <= b.left + b.dx) x = stick.right + 4;
      else y = stick.top - b.h - 4;
    }
    // 앉기, 씻기 등 진행 중인 행동은 오른쪽 아래에 둔다. 조작판이 그 자리에 있으면 바로 위로 옮긴다.
    const activity = bar.id === 'hm-ui' && doc.getElementById('hm-action');
    const [left, top] = move(x, y, b);
    if (activity) {
      const bottom = b.top + b.dy + b.h;
      const near = left + b.w > activity.getBoundingClientRect().left - 8 && top + b.h > bottom - 72;
      activity.style.bottom = win.innerHeight - (near ? top - 8 : bottom) + 'px';
    }
  }
  bar.addEventListener('pointerdown', e => {
    e.stopPropagation();
    if (e.button || drag) { blocked = true; return; }
    blocked = false;
    const r = bar.getBoundingClientRect();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: r.left, top: r.top, b: bounds() };
    e.target.setPointerCapture(e.pointerId);
  });
  bar.addEventListener('pointermove', e => {
    e.stopPropagation();
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!blocked && dx * dx + dy * dy < 36) return;
    blocked = true;
    bar.classList.add('dragging');
    const b = drag.b, [x, y] = move(drag.left + dx, drag.top + dy, b);
    pos = [(x - b.left) / (b.dx || 1), (y - b.top) / (b.dy || 1)];
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) bar.addEventListener(ev, e => {
    e.stopPropagation();
    if (drag?.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) >= 6) blocked = true;
    drag = null;
    bar.classList.remove('dragging');
    fit();
    if (!blocked && ev === 'pointerup' && e.pointerType === 'touch') e.target.closest('button')?.click();
  });
  bar.addEventListener('click', e => {
    if (blocked && e.detail) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.target.dataset.tool) e.stopPropagation();
    if (e.target === fold) toggle(!bar.classList.contains('mini'));
    if (e.target === reset) { pos = null; fit(); }
  }, true);
  // 터치는 pointerup에서 한 번만 실행한다. 브라우저가 접힌 조작판 아래로 지연 클릭을 보내지 않도록 한다.
  bar.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
  for (const ev of ['mousedown', 'mousemove', 'touchmove', 'touchend']) bar.addEventListener(ev, e => e.stopPropagation());
  const resize = () => { if (!drag) fit(); };
  win.addEventListener('resize', resize);
  new ResizeObserver(resize).observe(bar);
  return () => {
    const grip = doc.createElement('span');
    grip.className = 'grip';
    grip.title = '끌어서 이동';
    bar.prepend(grip);
    bar.append(fold, reset);
    toggle(bar.classList.contains('mini'));
  };
}
