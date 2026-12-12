// Touch wheel on ground vehicles. Use angular travel from first contact, so either thumb
// can grab any point on the rim without changing direction on contact.
const PREF = 'seoulworld-rpg:drive-control';
const LOCK = 110 * Math.PI / 180;

export function driveControls(st, root, actions, mk, bindHold, cap, reset, refresh) {
  const mode = mk('button', { type: 'button', id: 'mb-drive-mode', hidden: true });
  mode.setAttribute('aria-label', '운전 조작 전환');
  const rim = mk('i', {}, mk('b'), mk('b'), mk('b'));
  const wheel = mk('div', { id: 'mb-wheel', hidden: true }, rim);
  wheel.setAttribute('aria-label', '핸들');
  const pedal = (id, text) => mk('button', { id, type: 'button', className: 'mb-pedal', textContent: text, hidden: true });
  const gas = pedal('mb-gas', '가속'), brake = pedal('mb-brake', '제동/후진');
  root.append(wheel, mode); actions.append(brake, gas);
  const input = { steer: 0, gas: false, brake: false, reverse: false };
  let useWheel = true, ground = false, id = null, cx, cy, angle, travel = 0;
  try { useWheel = localStorage.getItem(PREF) !== 'stick'; } catch {}
  const release = () => {
    id = null; angle = null; travel = input.steer = 0;
    rim.style.transform = ''; wheel.classList.remove('held');
  };
  const clear = () => { release(); input.gas = input.brake = input.reverse = false; };
  const rotate = e => {
    if (id !== e.pointerId) return;
    const x = e.clientX - cx, y = e.clientY - cy;
    if (x * x + y * y < 144) { angle = null; return; }
    const a = Math.atan2(y, x);
    if (angle != null) {
      const delta = a - angle;
      travel = Math.max(-LOCK, Math.min(LOCK, travel + Math.atan2(Math.sin(delta), Math.cos(delta))));
      input.steer = travel / LOCK;
      rim.style.transform = 'rotate(' + travel + 'rad)';
    }
    angle = a;
  };
  wheel.onpointerdown = e => {
    if (wheel.hidden || id !== null) return;
    e.preventDefault(); e.stopPropagation();
    const r = wheel.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    id = e.pointerId; cap(wheel, id); wheel.classList.add('held'); rotate(e);
  };
  wheel.onpointermove = rotate;
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) wheel.addEventListener(ev, e => {
    if (id === e.pointerId) release();
  });
  bindHold(gas, on => { input.gas = on; });
  // Latch the direction on contact. Braking from speed must never turn into reverse.
  bindHold(brake, on => {
    input.brake = on;
    input.reverse = on && !input.gas && (st.car?.speed || 0) <= .3;
  });
  function show(on) {
    if (on !== ground) reset();
    ground = on;
    const active = on && useWheel;
    mode.hidden = !on; mode.textContent = useWheel ? '스틱' : '핸들';
    wheel.hidden = gas.hidden = brake.hidden = !active;
    root.classList.toggle('mb-wheel-mode', active);
    root.classList.toggle('mb-driving', on);
    if (st) st.touchDrive = active ? input : null;
    return active;
  }
  mode.onclick = e => {
    e.stopPropagation(); reset(); useWheel = !useWheel;
    try { localStorage.setItem(PREF, useWheel ? 'wheel' : 'stick'); } catch {}
    refresh();
  };
  return { show, clear, wheel, gas, brake, mode, get held() { return id !== null || input.gas || input.brake; } };
}
