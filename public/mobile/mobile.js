// 모바일 터치 조이스틱, 회전 핸들, 페달, 상황별 버튼 및 저사양 WebGL 자동 폴백
// 공통 CSS는 src/mobile-touch.css, 지상 차량 전용 CSS는 이 모듈 옆 drive.css에 있다.

import { driveControls } from './drive.js';

const MOBILE_GPU_RE = /adreno|mali|powervr|xclipse|maleoon|apple gpu|videocore|tegra/i;
const DEAD = 0.16, D = document, { min: Mn, max: Mx, hypot: Mh } = Math;
const mk = (tag, props, ...kids) => { const e = Object.assign(D.createElement(tag), props); if (kids.length) e.append(...kids); return e; };
const cap = (el, id) => { try { el.setPointerCapture?.(id); } catch {} };

export function detectMobileGpuInfo(renderer) {
  let gpuRenderer = '';
  try {
    const gl = renderer?.getContext?.();
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      gpuRenderer = String((dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '');
    }
  } catch {}
  const lowMem = typeof navigator !== 'undefined' && Number.isFinite(navigator.deviceMemory) && navigator.deviceMemory <= 4;
  return { gpuRenderer, isMobileGpu: MOBILE_GPU_RE.test(gpuRenderer), lowMem };
}

export function createMobileTouch({ renderer, sun, env, st, keys, vehicles, subway, map, quests, avatar, onToggleCar, onActionG, onToast } = {}) {
  const qs = new URLSearchParams(location.search), cq = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : { matches: false };
  const qT = qs.get('touch'), forceLow = qs.get('lowspec') === '1';
  let gpuCache = null, enabled = qT === '1' ? true : qT === '0' ? false : !!cq.matches;
  let lowSpecActive = false, lowSpecReason = '', disposed = false, lookDrag = null, pinchDist = 0;
  let running = false, runTap = null, lastMode;
  let boostHeld = false, jumpHeld = false, descendHeld = false, fpsT = 0, fpsN = 0, lowStreaks = 0, grace = 2, lastSig = '';
  const getGpu = () => (gpuCache ||= detectMobileGpuInfo(renderer));
  const L = { x: 0, y: 0, id: null }, pinch = new Map(), vKeys = new Set(), held = new Map();

  const setKey = (code, on) => {
    if (!keys) return;
    if (on) { vKeys.add(code); keys.add(code); } else if (vKeys.has(code)) { vKeys.delete(code); keys.delete(code); }
  };
  const resetFloat = () => { LEl.style.left = LEl.style.top = LEl.style.bottom = ''; LEl.classList.remove('mb-float'); };
  const clearVirtualInputs = () => {
    drive.clear();
    runTap = null;
    if (running) setRun(false);
    L.x = L.y = pinchDist = 0; L.id = lookDrag = null; pinch.clear();
    boostHeld = jumpHeld = descendHeld = false;
    for (const [btn, fingers] of held) { fingers.clear(); btn.classList.remove('held'); }
    for (const c of vKeys) keys?.delete(c);
    vKeys.clear();
    LKnob.style.transform = '';
    resetFloat();
  };

  function applyLowSpecSafeguard(reason = 'mobile-touch', quiet = false) {
    if (disposed) return false;
    lowSpecActive = true; lowSpecReason = reason;
    env?.setQuality?.('low');
    if (renderer) { renderer.setPixelRatio(Mn((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 1)); renderer.shadowMap.enabled = false; }
    if (sun) sun.castShadow = false;
    avatar?.setShadowCast?.(false);
    if (!quiet) onToast?.('📱 모바일 최적화 적용 (DPR ≤ 1.0, 그림자 OFF, 저화질)');
    return true;
  }

  const LKnob = mk('i');
  const stickZone = mk('div', { id: 'mb-stickzone' }), lookZone = mk('div', { id: 'mb-look-zone' });
  const LEl = mk('div', { id: 'mb-stick' }, LKnob);
  const actionsEl = mk('div', { id: 'mb-actions' }), ctxEl = mk('div', { id: 'mb-ctx' });
  const lab = (b, t) => { const i = t.indexOf(' '); b.innerHTML = `<b>${t.slice(0, i)}</b><small>${t.slice(i + 1)}</small>`; b.setAttribute('aria-label', t.slice(i + 1)); };
  const mkAct = (id, t, hidden = false) => { const b = mk('button', { type: 'button', id, className: 'mb-act-btn', hidden }); lab(b, t); actionsEl.append(b); return b; };
  const [btnCar, btnFly, btnSubway, btnBoost, btnJump, btnVehCycle, btnDescend] = [
    ['mb-btn-car', '🚗 차'], ['mb-btn-fly', '🦾 변신'], ['mb-btn-subway', '🚇 지하철', true],
    ['mb-btn-boost', '⚡ 달리기'], ['mb-btn-jump', '⬆️ 점프'],
    ['mb-btn-veh-cycle', '🔄 차종', true], ['mb-btn-descend', '⬇️ 하강', true],
  ].map(a => mkAct(...a));

  // 상황별 보조 버튼(지하철, 차종, 하강, 다른 기능의 .mb-ext)은 오른쪽 세로 줄 하나에 모은다
  ctxEl.append(btnSubway, btnVehCycle, btnDescend);
  const isAirVeh = () => {
    if (st?.mode !== 'drive') return false;
    if (vehicles?.activeSpec?.isAir != null) return !!vehicles.activeSpec.isAir;
    if (vehicles?.isAircraft) return typeof vehicles.isAircraft === 'function' ? !!vehicles.isAircraft(vehicles.currentId) : !!vehicles.isAircraft;
    const k = vehicles?.currentSpec?.kind;
    return k === 'heli' || k === 'plane';
  };
  const buzz = (ms = 10) => { try { navigator.vibrate?.(ms); } catch {} };

  // 자동 비행, 자동 운전(Z). 지도, 퀘스트, 아바타는 메뉴(☰)와 미니맵이 맡는다
  const btnAuto = mkAct('mb-btn-auto', '🎯 자동');
  btnAuto.onclick = e => { e.stopPropagation(); for (const t of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(t, { code: 'KeyZ', key: 'z' })); };
  ctxEl.prepend(btnAuto);
  const rootEl = mk('div', { id: 'mb-root' }, stickZone, lookZone, LEl, actionsEl, ctxEl);
  let adoptT = 0;
  D.body.append(rootEl);
  // 다른 기능이 body에 .mb-ext를 붙이는 즉시 옮긴다. 1초 주기만 쓰면 그 사이 제자리(미니맵 옆)에 떠서 겹쳐 보였다 (가로 폰 부팅 4.5초, 1인칭 👁)
  const adoptMo = typeof MutationObserver !== 'undefined' ? new MutationObserver(ms => { for (const m of ms) for (const b of m.addedNodes) if (b.classList?.contains('mb-ext')) ctxEl.append(b); }) : null;
  adoptMo?.observe(D.body, { childList: true });

  const onTap = (b, fn) => { b.onclick = e => { e.stopPropagation(); buzz(); fn(); }; };
  onTap(btnCar, () => { onToggleCar?.(); refreshContextLabels(); });
  onTap(btnVehCycle, () => {
    if (vehicles?.cycleKind) vehicles.cycleKind();
    else if (vehicles?.order?.length && vehicles?.selectVehicle) {
      const o = vehicles.order; vehicles.selectVehicle(o[(o.indexOf(vehicles.currentId) + 1 + o.length) % o.length], false);
    }
    const sp = vehicles?.activeSpec || vehicles?.currentSpec;
    const nd = Number.isFinite(sp?.camDist) ? sp.camDist : Number.isFinite(sp?.length) ? Mx(6.5, Mn(18, sp.length * 1.45)) : null;
    if (st?.mode === 'drive' && Number.isFinite(nd)) st.camDist = nd;
    refreshContextLabels();
  });
  onTap(btnFly, () => { onActionG?.(); refreshContextLabels(); });
  onTap(btnSubway, () => subway?.toggleModal?.());

  const bindHold = (btn, set, code) => {
    const fingers = new Set();
    held.set(btn, fingers);
    const end = e => {
      e.stopPropagation();
      if (!fingers.delete(e.pointerId) || fingers.size) return;
      set(false); btn.classList.remove('held'); if (code) setKey(code, false);
    };
    btn.onpointerdown = e => {
      if (!enabled || btn.hidden) return;
      e.stopPropagation(); e.preventDefault(); cap(btn, e.pointerId);
      fingers.add(e.pointerId);
      if (fingers.size === 1) {
        set(true, e); btn.classList.add('held');
        if (code) { buzz(); setKey(code, true); }
      }
    };
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(ev, end);
    return fingers;
  };
  // Walking uses a persistent toggle. Flight and vehicle boost are momentary.
  const setRun = on => {
    running = on;
    btnBoost.setAttribute('aria-pressed', String(on));
    setKey('ShiftLeft', on);
  };
  bindHold(btnBoost, v => { boostHeld = v; }, 'ShiftLeft');
  const pressBoost = btnBoost.onpointerdown;
  btnBoost.onpointerdown = e => {
    if (st?.mode !== 'walk') return pressBoost(e);
    if (!enabled || runTap) return;
    e.stopPropagation(); cap(btnBoost, e.pointerId);
    runTap = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const toggleRun = () => {
    if (!enabled || st?.mode !== 'walk') return;
    buzz(); setRun(!running);
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) btnBoost.addEventListener(type, e => {
    if (runTap?.id !== e.pointerId) return;
    if (type === 'pointerup' && Mh(e.clientX - runTap.x, e.clientY - runTap.y) < 20) toggleRun();
    runTap = null;
  });
  // Keyboard and assistive technology activate the button without a pointer.
  btnBoost.onclick = e => { if (!e.detail) toggleRun(); };
  bindHold(btnJump, v => { jumpHeld = v; }, 'Space');
  bindHold(btnDescend, v => { descendHeld = v; }, 'ControlLeft');

  const drive = driveControls(st, rootEl, actionsEl, mk, bindHold, cap, buzz, clearVirtualInputs, () => { lastSig = ''; refreshContextLabels(); });
  const style = mk('link', { rel: 'stylesheet', href: new URL('./drive.css', import.meta.url).href });
  D.head?.append(style);

  const syncKeys = () => {
    const { x, y } = L, m = Mh(x, y), on = m > DEAD;
    setKey('KeyW', on && y < -.28); setKey('KeyS', on && y > .28); setKey('KeyA', on && x < -.28); setKey('KeyD', on && x > .28);
    setKey('ShiftLeft', boostHeld || running);
  };
  const mkStick = (S, el, knob, maxPx, minH, onSet, onRel) => {
    const set = (nx, ny) => {
      let x = Number(nx) || 0, y = Number(ny) || 0, l = Mh(x, y);
      if (l > 1) { x /= l; y /= l; }
      S.x = x; S.y = y;
      knob.style.transform = `translate(${(x * maxPx).toFixed(1)}px, ${(y * maxPx).toFixed(1)}px)`;
      onSet(l);
    };
    const upd = e => { const r = el.getBoundingClientRect(), hw = Mx(minH, r.width / 2), hh = Mx(minH, r.height / 2); set((e.clientX - r.left - hw) / hw, (e.clientY - r.top - hh) / hh); };
    el.onpointerdown = e => { if (!enabled || S.id !== null) return; e.stopPropagation(); S.id = e.pointerId; cap(el, e.pointerId); upd(e); };
    el.onpointermove = e => { if (e.pointerId === S.id) upd(e); };
    const rel = e => { if (e.pointerId !== S.id) return; S.id = null; set(0, 0); onRel?.(); };
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, rel);
    return [set, upd];
  };
  const [setLeftStick, updL] = mkStick(L, LEl, LKnob, 36, 24, syncKeys, () => { if (LEl.classList.contains('mb-float')) resetFloat(); });
  stickZone.onpointerdown = e => {
    if (!enabled || L.id !== null) return;
    const w = LEl.offsetWidth || 118;
    LEl.style.left = Mx(8, e.clientX - w / 2) + 'px'; LEl.style.top = Mx(8, e.clientY - w / 2) + 'px'; LEl.style.bottom = 'auto';
    LEl.classList.add('mb-float'); L.id = e.pointerId; cap(LEl, e.pointerId); updL(e);
  };

  const applyLookDelta = (dx, dy) => { if (!st) return; const k = st.sens || 1; st.camYaw -= dx * .0046 * k; st.camPitch = Mn(1.45, Mx(-.6, st.camPitch + dy * .0038 * k * (st.invY ? -1 : 1))); st.lastMouse = performance.now(); };
  // 손가락 수가 바뀌면 현재 위치에서 새로 시작한다. 확대 뒤 한 손가락만 남아도 즉시 시점을 돌릴 수 있다.
  const resetLook = () => {
    lookDrag = null; pinchDist = 0;
    if (pinch.size === 1) lookDrag = pinch.values().next().value;
    if (pinch.size === 2) {
      const [a, b] = pinch.values();
      pinchDist = Mh(a.x - b.x, a.y - b.y);
    }
  };
  lookZone.onpointerdown = e => {
    if (!enabled) return;
    pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    resetLook();
    cap(lookZone, e.pointerId);
  };
  lookZone.onpointermove = e => {
    const finger = pinch.get(e.pointerId);
    if (!enabled || !finger) return;
    if (lookDrag === finger) applyLookDelta(e.clientX - finger.x, e.clientY - finger.y);
    finger.x = e.clientX; finger.y = e.clientY;
    if (pinch.size === 2 && st) {
      const [a, b] = pinch.values(), d = Mh(a.x - b.x, a.y - b.y);
      if (pinchDist > 4 && d > 4) st.camDist = Mn(st.mode === 'walk' ? 40 : 120, Mx(2.5, st.camDist * (pinchDist / d)));
      pinchDist = d;
    }
  };
  const endLook = e => { if (pinch.delete(e.pointerId)) resetLook(); };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) lookZone.addEventListener(ev, endLook);

  const topBtn = D.getElementById('touch-btn');
  const syncClasses = () => {
    const b = D.body, land = enabled && innerWidth > innerHeight && innerHeight <= 560;
    b.classList.toggle('mb-touch', enabled); b.classList.toggle('mb-land', land); b.classList.toggle('mb-port', enabled && !land && innerHeight >= innerWidth);
    rootEl.classList.toggle('active', enabled);
    if (topBtn) { topBtn.textContent = enabled ? '📱 터치 ON' : '📱 터치'; topBtn.style.background = enabled ? 'rgba(37,99,235,.85)' : ''; }
  };

  function refreshContextLabels() {
    if (!enabled || !st) return;
    const m = st.mode, air = isAirVeh(), near = m === 'walk' && subway?.getNearestStation?.(st.pos.x, st.pos.z), cut = !!(near && near.dist < 45);
    const sig = `${m}|${+air}|${+cut}|${vehicles?.activeKind || vehicles?.currentSpec?.kind || vehicles?.currentId || ''}`;
    if (sig === lastSig) return;
    lastSig = sig;
    if (lastMode !== m) {
      if (running || runTap || boostHeld) clearVirtualInputs();
      lastMode = m;
      if (m === 'walk') btnBoost.setAttribute('aria-pressed', 'false');
      else btnBoost.removeAttribute('aria-pressed');
    }
    const dr = m === 'drive', fl = m === 'fly', wheel = drive.show(dr && !air);
    lab(btnCar, dr ? '🚶 내리기' : '🚗 차'); btnCar.classList.toggle('accent-car', dr);
    btnVehCycle.hidden = !dr; btnSubway.hidden = !cut;
    lab(btnBoost, dr ? '🔥 부스트' : fl ? '🔥 가속' : '⚡ 달리기');
    lab(btnJump, dr ? (air ? '⬆️ 상승' : wheel ? '🅿️ 핸드브레이크' : '🛑 브레이크') : fl ? '⬆️ 상승' : '⬆️ 점프');
    btnDescend.hidden = dr ? !air : !fl;
    lab(btnFly, fl ? '🚶 착지' : '🦾 변신');
    btnFly.classList.toggle('accent-fly', fl);
  }

  function setEnabled(next, quiet = false) {
    enabled = !!next;
    if (enabled && D.pointerLockElement) D.exitPointerLock?.();
    if (!enabled) { clearVirtualInputs(); drive.show(false); }
    syncClasses(); lastSig = ''; refreshContextLabels();
    if (enabled && !lowSpecActive) {
      const g = getGpu();
      if (g.isMobileGpu || g.lowMem || cq.matches || qT === '1' || forceLow) applyLowSpecSafeguard(g.isMobileGpu ? 'mobile-gpu' : 'touch-device', quiet);
    }
    if (!quiet) onToast?.(enabled ? '📱 터치 조작 활성화' : '⌨️ 데스크톱 조작 모드');
    return enabled;
  }
  const toggle = () => setEnabled(!enabled, false);
  const evaluateFpsSample = fps => {
    if (!Number.isFinite(fps) || fps <= 0 || lowSpecActive) return lowSpecActive;
    if (fps < 28) { if (++lowStreaks >= 2) applyLowSpecSafeguard('low-fps', false); } else lowStreaks = 0;
    return lowSpecActive;
  };
  function update(dt, frameTime = dt) {
    if (disposed) return;
    if ((adoptT -= dt) <= 0) { adoptT = 1; for (const b of D.querySelectorAll('body > .mb-ext')) ctxEl.append(b); }
    if (enabled && st) {
      if ((drive.held || runTap || running || vKeys.size) && (D.body.classList.contains('ui-modal') || D.body.classList.contains('photo-mode'))) clearVirtualInputs();
      syncKeys(); refreshContextLabels(); drive.update(frameTime);
      if (lowSpecActive && renderer?.getPixelRatio() > 1) renderer.setPixelRatio(Mn(window.devicePixelRatio || 1, 1));
    }
    if (!lowSpecActive && enabled && dt > 0 && dt < .25) {
      if (grace > 0) grace -= dt;
      else if ((fpsT += dt, fpsN++, fpsT >= 1)) { const f = fpsN / fpsT; fpsT = fpsN = 0; evaluateFpsSample(f); }
    }
  }

  const onVis = () => D.hidden && clearVirtualInputs(), onCq = () => qT == null && setEnabled(cq.matches, true), onTop = () => { toggle(); topBtn?.blur(); };
  // 안전장치: 손가락이 하나도 안 남았는데 조이스틱이나 버튼이 눌린 채면 놓는다 (pointerup을 놓친 기기에서 혼자 걷던 문제)
  const onTE = e => {
    if (e.touches.length) return;
    // A toggled run key outlives normal touchend, including after the stick is released.
    if (e.type === 'touchcancel' || vKeys.size > Number(running) || L.id !== null || drive.held || pinch.size || runTap || boostHeld || jumpHeld || descendHeld) clearVirtualInputs();
  };
  addEventListener('touchend', onTE, true); addEventListener('touchcancel', onTE, true);
  addEventListener('resize', syncClasses); addEventListener('blur', clearVirtualInputs); D.addEventListener('visibilitychange', onVis);
  cq.addEventListener?.('change', onCq); topBtn?.addEventListener('click', onTop);
  if (forceLow) applyLowSpecSafeguard('query-lowspec', true);
  if (enabled) setEnabled(true, true); else syncClasses();

  return {
    update, setEnabled, toggle, setLeftStick, dragLook: applyLookDelta, clearVirtualInputs, applyLowSpecSafeguard, evaluateFpsSample, refreshContextLabels,
    dispose() {
      if (disposed) return; disposed = true; adoptMo?.disconnect(); clearVirtualInputs(); drive.show(false); style.remove();
      removeEventListener('touchend', onTE, true); removeEventListener('touchcancel', onTE, true);
      removeEventListener('resize', syncClasses); removeEventListener('blur', clearVirtualInputs); D.removeEventListener('visibilitychange', onVis);
      cq.removeEventListener?.('change', onCq); topBtn?.removeEventListener('click', onTop);
      D.body.classList.remove('mb-touch', 'mb-land', 'mb-port'); rootEl.remove();
    },
    get enabled() { return enabled; }, get lowSpecActive() { return lowSpecActive; }, get lowSpecReason() { return lowSpecReason; }, get gpuInfo() { return getGpu(); },
    get moveVector() { const m = Mh(L.x, L.y); return !enabled || m <= DEAD ? { fwd: 0, side: 0, mag: 0, x: 0, y: 0, boost: boostHeld || running } : { fwd: -L.y, side: L.x, mag: Mn(1, m), x: L.x, y: L.y, boost: boostHeld || running }; },
    get elements() { return { root: rootEl, drive, leftStick: LEl, lookZone, actions: actionsEl, buttons: { car: btnCar, fly: btnFly, subway: btnSubway, boost: btnBoost, jump: btnJump, vehCycle: btnVehCycle, descend: btnDescend } }; },
  };
}
