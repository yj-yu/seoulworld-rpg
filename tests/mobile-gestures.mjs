// Mobile input without WebGL. Replay the events delivered to the real touch controls.
import assert from 'node:assert/strict';

class Element extends EventTarget {
  style = {};
  classList = { toggle() {}, add() {}, remove() {}, contains() { return false; } };
  append() {}
  prepend() {}
  remove() {}
  setAttribute() {}
}
const page = new EventTarget();
Object.assign(globalThis, {
  document: Object.assign(new EventTarget(), {
    body: new Element(), createElement: () => new Element(), getElementById: () => null,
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
const { wheel, gas, brake, mode } = ui.elements.drive;
wheel.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 120 });
wheel.onpointerdown(event(9, 0, 60));
gas.onpointerdown(event(10));
wheel.onpointermove(event(9, 60, 0));
approx(st.touchDrive.steer, 90 / 110);
assert.equal(st.touchDrive.gas, true);
wheel.onpointermove(event(9, 120, 60));
approx(st.touchDrive.steer, 1);
release(wheel, 9, 'lostpointercapture');
approx(st.touchDrive.steer, 0);
assert.equal(st.touchDrive.gas, true);
release(gas, 10);
brake.onpointerdown(event(11));
st.car.speed = 0;
assert.ok(st.touchDrive.brake && !st.touchDrive.reverse);
release(brake, 11);
brake.onpointerdown(event(12));
assert.ok(st.touchDrive.reverse);
mode.onclick(event(13));
assert.equal(st.touchDrive, null);
assert.ok(gas.hidden && wheel.hidden);
mode.onclick(event(14));
assert.deepEqual(st.touchDrive, { steer: 0, gas: false, brake: false, reverse: false });
gas.onpointerdown(event(15));
page.dispatchEvent(new Event('blur'));
assert.equal(st.touchDrive.gas, false);
ui.dispose();
assert.equal(st.touchDrive, null);
assert.equal(keys.size, 0);
console.log('[PASS] mobile pinch, drag, multi-touch hold, wheel, pedals, mode switch and cancellation');
