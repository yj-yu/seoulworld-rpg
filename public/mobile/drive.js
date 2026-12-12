// Touch wheel on ground vehicles. Use angular travel from first contact, so either thumb
// can grab any point on the rim without changing direction on contact.
const PREF = 'seoulworld-rpg:drive-control';
const LOCK = 110 * Math.PI / 180, DEAD = 2 * Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function driveControls(st, root, actions, mk, bindHold, cap, buzz, reset, refresh) {
  const mode = mk('button', { type: 'button', id: 'mb-drive-mode', hidden: true });
  mode.setAttribute('aria-label', '운전 조작 전환');
  const rim = mk('i', {}, mk('b'), mk('b'), mk('b'));
  const wheel = mk('div', { id: 'mb-wheel', hidden: true }, rim);
  wheel.setAttribute('aria-label', '핸들');
  const pedal = (id, text) => mk('button', { id, type: 'button', className: 'mb-pedal', textContent: text, hidden: true });
  const gas = pedal('mb-gas', '가속'), brake = pedal('mb-brake', '제동/후진');
  root.append(wheel, mode); actions.append(brake, gas);
  const input = { steer: 0, gas: false, brake: false, reverse: false, throttle: 0, brakePressure: 0 };
  let useWheel = true, ground = false, id = null, cx, cy, angle, travel = 0;
  try { useWheel = localStorage.getItem(PREF) !== 'stick'; } catch {}
  let returnFrom = 0, remaining = 0, locked = false, hubX = null, radius;
  // Small corrections near straight ahead have finer resolution. The rim stays
  // directly under the thumb even through the dead zone.
  function turn(radians) {
    travel = clamp(radians, -LOCK, LOCK);
    const x = Math.max(0, Math.abs(travel) - DEAD) / (LOCK - DEAD);
    input.steer = x ? Math.sign(travel) * x * (.60 + .40 * x) : 0;
    rim.style.transform = travel ? 'rotate(' + travel + 'rad)' : '';
    if (x < .85) locked = false;
    if (!locked && x === 1) { locked = true; buzz(12); }
  }
  function release(smooth) {
    id = angle = hubX = null;
    wheel.classList.remove('held');
    returnFrom = travel;
    remaining = smooth && input.steer ? 1 : 0;
    if (!remaining) turn(0);
  }
  const rotate = e => {
    if (id !== e.pointerId) return;
    if (hubX !== null) {
      // A grab on the hub converts a horizontal swipe to steering.
      turn(travel + (e.clientX - hubX) / radius * LOCK); hubX = e.clientX;
      return;
    }
    const x = e.clientX - cx, y = e.clientY - cy;
    if (x * x + y * y < 144) { angle = null; return; }
    const a = Math.atan2(y, x);
    if (angle != null) {
      const delta = a - angle;
      const arc = Math.atan2(Math.sin(delta), Math.cos(delta));
      // A sparse event stream may skip the hub entirely on a diameter crossing.
      if (Math.abs(arc) < Math.PI * .8) turn(travel + arc);
    }
    angle = a;
  };
  wheel.onpointerdown = e => {
    if (wheel.hidden || id !== null) return;
    e.preventDefault(); e.stopPropagation();
    const r = wheel.getBoundingClientRect();
    radius = r.width / 2; cx = r.left + radius; cy = r.top + r.height / 2;
    remaining = 0;
    if (Math.hypot(e.clientX - cx, e.clientY - cy) < radius * .32) hubX = e.clientX;
    id = e.pointerId; cap(wheel, id); wheel.classList.add('held'); rotate(e);
  };
  wheel.onpointermove = rotate;
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) wheel.addEventListener(ev, e => {
    if (id === e.pointerId) release(ev === 'pointerup');
  });

  // A tap starts immediately, a sustained press reaches full power, and a
  // downward slide feathers the pedal. Never require pressure-sensitive hardware.
  function bindPedal(btn, held, level, start, rise) {
    let owner, y, anchor, target;
    function apply(v) {
      if (input[level] === v) return;
      input[level] = v;
      btn.style.setProperty('--power', Math.round(v * 100) + '%');
    }
    function set(on, e) {
      input[held] = on;
      if (btn === brake) {
        // Only the initial contact can select reverse, including with two fingers.
        input.reverse = on && !input.gas && (st.car?.speed || 0) <= .3;
        btn.classList.toggle('reverse', input.reverse);
      }
      if (!on) { apply(0); return; }
      buzz(btn === gas ? 6 : input.reverse ? 20 : 12);
      owner = e.pointerId; y = e.clientY; anchor = target = 1; apply(start);
    }
    const fingers = bindHold(btn, set);
    btn.onpointermove = e => {
      if (!fingers.has(e.pointerId)) return;
      if (!fingers.has(owner)) { owner = e.pointerId; y = e.clientY; anchor = target; }
      if (owner !== e.pointerId) return;
      const dy = e.clientY - y;
      target = clamp(anchor - Math.sign(dy) * Math.max(0, Math.abs(dy) - 4) / 35, .08, 1);
      if (target < input[level]) apply(target);
    };
    return {
      reset: () => set(false),
      update(dt) {
        if (input[held] && input[level] < target) apply(Math.min(target, input[level] + dt * (1 - start) / rise));
      },
    };
  }
  const accel = bindPedal(gas, 'gas', 'throttle', .4, .18);
  const stop = bindPedal(brake, 'brake', 'brakePressure', .7, .08);
  function clear() { release(false); accel.reset(); stop.reset(); }
  function update(dt) {
    if (!(dt > 0)) return;
    if (remaining > 0) {
      // A released wheel should never cancel newly engaged auto-drive.
      remaining = st.car?.ai ? 0 : Math.max(0, remaining - dt / .16);
      turn(returnFrom * remaining * remaining);
    }
    accel.update(dt); stop.update(dt);
  }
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
  function swap() {
    reset(); useWheel = !useWheel;
    try { localStorage.setItem(PREF, useWheel ? 'wheel' : 'stick'); } catch {}
    refresh();
  }
  // After a cancelled multi-touch gesture some browsers omit the synthetic click.
  // Act on touch release, while preserving keyboard activation and mouse clicks.
  let tap = null, lastTap = -Infinity;
  mode.onpointerdown = e => {
    if (e.pointerType === 'touch') tap = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  mode.onpointercancel = () => { tap = null; };
  mode.onpointerup = e => {
    if (tap?.id !== e.pointerId) return;
    e.stopPropagation();
    lastTap = e.timeStamp;
    if (Math.hypot(tap.x - e.clientX, tap.y - e.clientY) < 16) swap();
    tap = null;
  };
  mode.onclick = e => {
    e.stopPropagation();
    if (!e.detail || e.timeStamp - lastTap > 500) swap();
  };
  return { show, clear, update, wheel, gas, brake, mode, get held() { return id !== null || input.gas || input.brake; } };
}
