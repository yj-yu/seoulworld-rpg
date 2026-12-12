// npm run build && npm run ui:drive
// Real Chromium touch events, including simultaneous touches and OS cancellation.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { preview } from 'vite';
import path from 'node:path';
async function loadPw() {
  try { return await import('playwright'); } catch {}
  const req = createRequire(import.meta.url);
  for (const r of [process.env.NODE_PATH, path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules'), '/usr/lib/node_modules', '/usr/local/lib/node_modules'].filter(Boolean)) { try { return req(path.join(r, 'playwright')); } catch {} }
  console.error('[FAIL] drive check: Node Playwright를 찾지 못함'); process.exit(1);
}
const { chromium } = await loadPw();

const server = await preview({ build: { outDir: process.env.DRIVE_DIST || 'dist' }, preview: { host: '127.0.0.1', port: 0, open: false } });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const p = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const failures = [];
  p.on("console", m => { if (m.type() === "error") console.log(m.text().slice(0, 160)); });
  p.on('pageerror', e => failures.push(e.message));
  await p.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  // Isolate touch input from software GPU speed. Keep physics, layout and cameras live.
  await p.addInitScript(() => {
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = fn => raf(t => {
      const g = window.__game;
      if (g && !g.renderer.inputCheck) {
        const render = g.renderer.render.bind(g.renderer);
        g.renderer.render = (scene, camera) => { if (scene !== g.scene) render(scene, camera); };
        g.renderer.inputCheck = true;
      }
      fn(t);
    });
  });
  await p.goto(server.resolvedUrls.local[0] + '?touch=1&lowspec=1&lang=ko&npc=0', { waitUntil: 'domcontentloaded' });
  const wait = f => p.waitForFunction(f, null, { timeout: 90000 });
  await p.waitForFunction(() => window.__game && document.getElementById('start')?.style.display === 'block', null, { timeout: 120000 });
  await p.locator('#start').click();
  console.log('started');
  await wait(() => !!window.__game.cj);
  const cd = await p.context().newCDPSession(p);
  const touch = (type, ...touchPoints) => cd.send('Input.dispatchTouchEvent', { type, touchPoints });
  const at = async (sel, id, x = .5, y = .5) => {
    const el = p.locator(sel);
    await el.waitFor({ state: 'visible' });
    const b = await el.boundingBox();
    assert.ok(b && b.width >= 32 && b.height >= 32, sel + ' target size ' + JSON.stringify(b));
    const pt = { x: b.x + b.width * x, y: b.y + b.height * y, id };
    const hit = await el.evaluate((e, pt) => e.contains(document.elementFromPoint(pt.x, pt.y)), pt);
    assert.ok(hit, sel + ' is covered ' + JSON.stringify(pt));
    return pt;
  };
  const tap = async sel => {
    const pt = await at(sel, 1);
    await p.touchscreen.tap(pt.x, pt.y);
    console.log('tapped', sel, pt);
  };
  await tap('#mb-btn-car');
  await wait(() => window.__game.st.mode === 'drive');
  for (const [width, height] of [[390, 844], [480, 300], [844, 390]]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(800);
    for (const id of ['wheel', 'gas', 'brake', 'drive-mode', 'btn-view']) await at('#mb-' + id, 1);
    console.log('[PASS] touch targets', width, height);
  }
  await tap('#mb-btn-view');
  await wait(() => window.__game.cj?.fp);
  const start = await at('#mb-wheel', 1, .5, .16), gas = await at('#mb-gas', 2);
  await touch('touchStart', start);
  await touch('touchStart', start, gas);
  await touch('touchMove', await at('#mb-wheel', 1, .84, .5), gas);
  await wait(() => {
    const { touchDrive: inputs, car } = window.__game.st;
    return inputs.steer > .4 && inputs.gas && car.steer < 0 && car.speed > .35;
  });
  await touch('touchCancel');
  await wait(() => {
    const inputs = window.__game.st.touchDrive;
    return !inputs.gas && !inputs.brake && !inputs.steer;
  });
  const brake = await at('#mb-brake', 1);
  await p.evaluate(() => { window.__game.st.car.speed = 4; });
  await touch('touchStart', brake);
  await wait(() => {
    const { car, touchDrive } = window.__game.st;
    return touchDrive.brake && !touchDrive.reverse && Math.abs(car.speed) < .3;
  });
  await p.waitForTimeout(500);
  assert.ok(await p.evaluate(() => window.__game.st.car.speed > -.3), 'holding the brake must not reverse');
  await touch('touchEnd');
  await touch('touchStart', brake);
  await wait(() => window.__game.st.touchDrive.reverse && window.__game.st.car.speed < -.3);
  await touch('touchEnd');
  await tap('#mb-drive-mode');
  await p.locator('#mb-wheel').waitFor({ state: 'hidden' });
  await tap('#mb-drive-mode');
  await at('#mb-wheel', 1);
  await tap('#mb-btn-view');
  await wait(() => !window.__game.cj.fp);
  await tap('#mb-btn-car');
  await wait(() => window.__game.st.mode === 'walk');
  await p.locator('#mb-wheel').waitFor({ state: 'hidden' });
  assert.deepEqual(failures, []);
  console.log('[PASS] combined wheel and throttle, cancel, driving mode toggle, exit');
} finally {
  await browser.close();
  await server.close();
}
