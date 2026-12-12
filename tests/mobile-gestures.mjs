// Mobile input without WebGL. Replay the events delivered to the real touch controls.
import assert from 'node:assert/strict';

class Element extends EventTarget {
  style = { setProperty(k, v) { this[k] = v; } };
  classList = { toggle() {}, add() {}, remove() {}, contains() { return false; } };
  append() {}
  prepend() {}
  remove() {}
  attrs = new Map();
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  removeAttribute(k) { this.attrs.delete(k); }
}
const page = new EventTarget();
Object.assign(globalThis, {
  document: Object.assign(new EventTarget(), {
    body: new Element(), querySelectorAll: () => [], createElement: () => new Element(), getElementById: () => null,
  }),
  location: { search: '?touch=1' }, innerWidth: 390, innerHeight: 844,
  addEventListener: page.addEventListener.bind(page),
  removeEventListener: page.removeEventListener.bind(page),
});
const { createMobileTouch } = await import('../public/mobile/mobile.js');
const st = { mode: 'walk', pos: { x: 0, z: 0 }, camDist: 20, camYaw: 0, camPitch: 0 };
const keys = new Set(), ui = createMobileTouch({ st, keys });
const { lookZone: look, buttons } = ui.elements;
const event = (id, x = 0, y = 0) => ({ pointerId: id, clientX: x, clientY: y, stopPropagation() {}, preventDefault() {} });
const release = (target, id, type = 'pointerup') => target.dispatchEvent(Object.assign(new Event(type), event(id)));
const down = (id, x) => look.onpointerdown(event(id, x));
const move = (id, x) => look.onpointermove(event(id, x));
const approx = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-8, value + ' != ' + expected);

for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  ui.clearVirtualInputs();
  st.camYaw = 0; st.camDist = 20;
  down(1, 110); down(2, 160);
  move(1, 90); move(2, 190);
  approx(st.camDist, 10);
  approx(st.camYaw, 0);
  release(look, 2, type);
  move(1, 100);
  approx(st.camYaw, -.046); // one finger left, continue looking from its last position
  release(look, 2, 'lostpointercapture');
  move(1, 110);
  approx(st.camYaw, -.092);
  release(look, 1);
}

// A third contact must not leave an obsolete zoom baseline.
down(1, 100); down(2, 150); down(3, 240);
move(1, 80); release(look, 2);
const distance = st.camDist;
move(3, 240);
approx(st.camDist, distance);
page.dispatchEvent(Object.assign(new Event('touchcancel'), { touches: [] }));
const yaw = st.camYaw;
down(4, 120); move(4, 130);
approx(st.camYaw, yaw - .046);
release(look, 4);

// Run is a walking-only toggle. Full stick travel alone must still allow walking.
const boost = buttons.boost;
const pressed = () => boost.getAttribute('aria-pressed');
const allUp = (type = 'touchend') => page.dispatchEvent(Object.assign(new Event(type), { touches: [] }));
const tapRun = () => {
  boost.onpointerdown(event(35)); release(boost, 35); release(boost, 35, 'lostpointercapture');
  boost.onclick({ detail: 1 });
};
assert.equal(pressed(), 'false');
ui.setLeftStick(0, -1);
assert.ok(keys.has('KeyW') && !keys.has('ShiftLeft') && !ui.moveVector.boost);
tapRun();
assert.ok(keys.has('ShiftLeft') && ui.moveVector.boost);
ui.setLeftStick(0, 0); allUp(); ui.update(.016);
assert.equal(pressed(), 'true');
assert.deepEqual([...keys], ['ShiftLeft']);
ui.setLeftStick(0, -1);
tapRun();
assert.ok(keys.has('KeyW') && !keys.has('ShiftLeft') && !ui.moveVector.boost);
ui.setLeftStick(0, 0); allUp();
boost.onpointerdown(event(36)); release(boost, 36, 'pointercancel');
assert.equal(pressed(), 'false');
boost.onclick({ detail: 0 });
assert.equal(pressed(), 'true');
page.dispatchEvent(new Event('blur'));
assert.equal(pressed(), 'false');
for (const reset of [ui.clearVirtualInputs, () => allUp('touchcancel'), () => {
  document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); document.hidden = false;
}, () => { ui.setEnabled(false, true); ui.setEnabled(true, true); }]) {
  tapRun(); allUp();
  assert.equal(pressed(), 'true');
  reset();
  assert.equal(pressed(), 'false');
  assert.ok(!keys.has('ShiftLeft'));
}
tapRun();
st.mode = 'fly'; ui.refreshContextLabels();
assert.equal(pressed(), null);
assert.ok(!keys.has('ShiftLeft'));
// Release only the contact that ended, even if the browser sends lost capture twice.
buttons.boost.onpointerdown(event(5)); buttons.boost.onpointerdown(event(6));
release(buttons.boost, 5); release(buttons.boost, 5, 'lostpointercapture');
assert.ok(keys.has('ShiftLeft'));
release(buttons.boost, 6, 'pointercancel');
assert.ok(!keys.has('ShiftLeft'));
buttons.jump.onpointerdown(event(7)); page.dispatchEvent(new Event('blur'));
buttons.jump.onpointerdown(event(8)); release(buttons.jump, 7);
assert.ok(keys.has('Space'));
// A turn across the angle discontinuity and independent pedal contacts.
st.mode = 'drive'; st.car = { speed: 8 };
ui.refreshContextLabels();
assert.equal(pressed(), null);
boost.onpointerdown(event(37));
assert.ok(keys.has('ShiftLeft'));
release(boost, 37);
assert.ok(!keys.has('ShiftLeft'));
const { wheel, gas, brake, mode } = ui.elements.drive;
wheel.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 120 });
wheel.onpointerdown(event(9, 0, 60));
gas.onpointerdown(event(10));
wheel.onpointermove(event(9, 60, 0));
const sweep = (90 - 2) / (110 - 2);
approx(st.touchDrive.steer, sweep * (.6 + .4 * sweep));
assert.equal(st.touchDrive.gas, true);
wheel.onpointermove(event(9, 120, 60));
approx(st.touchDrive.steer, 1);
release(wheel, 9, 'lostpointercapture');
approx(st.touchDrive.steer, 0);
assert.equal(st.touchDrive.gas, true);
approx(st.touchDrive.throttle, .4);
ui.update(.05, .09);
approx(st.touchDrive.throttle, .7);
ui.update(.05, .09);
approx(st.touchDrive.throttle, 1);
gas.onpointermove(event(10, 0, 3));
approx(st.touchDrive.throttle, 1);
gas.onpointermove(event(10, 0, 21.5));
approx(st.touchDrive.throttle, .5);
gas.onpointermove(event(10, 0, 0));
ui.update(.05, .18);
approx(st.touchDrive.throttle, 1);
release(gas, 10);
approx(st.touchDrive.throttle, 0);
brake.onpointerdown(event(11));
approx(st.touchDrive.brakePressure, .7);
ui.update(.04);
approx(st.touchDrive.brakePressure, .85);
ui.update(.04);
approx(st.touchDrive.brakePressure, 1);
st.car.speed = 0;
brake.onpointerdown(event(19));
release(brake, 11);
brake.onpointermove(event(19, 0, 20));
brake.onpointermove(event(19, 0, 41.5));
approx(st.touchDrive.brakePressure, .5);
assert.ok(st.touchDrive.brake && !st.touchDrive.reverse);
release(brake, 19);
brake.onpointerdown(event(12));
assert.ok(st.touchDrive.reverse);
const tap = { ...event(13), pointerType: 'touch', timeStamp: 1200 };
mode.onpointerdown(tap);
mode.onpointerup(tap);
mode.onclick({ ...tap, detail: 1, timeStamp: 1300 }); // synthetic click should not toggle twice
assert.equal(st.touchDrive, null);
assert.ok(gas.hidden && wheel.hidden);
mode.onclick(event(14));
assert.deepEqual(st.touchDrive, { steer: 0, gas: false, brake: false, reverse: false, throttle: 0, brakePressure: 0 });
gas.onpointerdown(event(15));
page.dispatchEvent(new Event('blur'));
assert.equal(st.touchDrive.gas, false);
// A small tremor is filtered. Crossing the hub must not produce a full turn.
wheel.onpointerdown(event(20, 60, 0));
wheel.onpointermove(event(20, 61, 0));
approx(st.touchDrive.steer, 0);
wheel.onpointermove(event(20, 60, 120));
approx(st.touchDrive.steer, 0);
release(wheel, 20);
wheel.onpointerdown(event(21, 60, 60));
wheel.onpointermove(event(21, 0, 60));
approx(st.touchDrive.steer, -1);
release(wheel, 21);
release(wheel, 21, 'lostpointercapture');
ui.update(.04); ui.update(.04);
const halfway = st.touchDrive.steer;
assert.ok(halfway < -.1 && halfway > -.25);
wheel.onpointerdown(event(22, 60, 0));
ui.update(.08);
approx(st.touchDrive.steer, halfway); // re-grab without a jump
release(wheel, 22);
ui.update(.04, .16);
approx(st.touchDrive.steer, 0);
wheel.onpointerdown(event(23, 60, 60));
wheel.onpointermove(event(23, 120, 60));
release(wheel, 23, 'pointercancel');
approx(st.touchDrive.steer, 0);
wheel.onpointerdown(event(24, 60, 60));
wheel.onpointermove(event(24, 120, 60));
release(wheel, 24);
st.car.ai = {};
ui.update(.016);
approx(st.touchDrive.steer, 0);
wheel.onpointerdown(event(25, 60, 60));
wheel.onpointermove(event(25, 0, 60));
ui.update(.016);
approx(st.touchDrive.steer, -1); // active steering still requests manual takeover
ui.setEnabled(false, true);
document.pointerLockElement = {};
document.exitPointerLock = () => { document.pointerLockElement = null; };
ui.setEnabled(true, true);
assert.equal(document.pointerLockElement, null);
st.mode = 'walk'; ui.refreshContextLabels();
tapRun(); st.mode = 'drive'; ui.update(.016);
assert.equal(pressed(), null);
assert.ok(!keys.has('ShiftLeft'));
ui.dispose();
assert.equal(st.touchDrive, null);
assert.equal(keys.size, 0);
console.log('[PASS] mobile pinch, drag, multi-touch hold, wheel, pedals, mode switch and cancellation');
