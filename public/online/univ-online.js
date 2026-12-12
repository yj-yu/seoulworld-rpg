// 함께하기(멀티플레이) 본체. Vite 번들 밖 모듈이라 온라인 버튼을 처음 누를 때 한 번 받습니다(400KB JS 가드에 안 셈).
// 움직임은 gwanak-rpg net.js(MIT, 같은 저자) 방식을 옮겼습니다: 받은 자리 사이 속도를 추정해 다음 소식까지 앞을 내다보고(데드 레코닝, 최대 0.22초),
// 화면 위치는 지수 감쇠로 그 자리를 따라갑니다. 멈추면 마지막 자리로 부드럽게 돌아가고, 순간이동(150m 넘게)은 바로 옮깁니다.
// 서버는 univ-rpg-template server/room.js(univ-world, 방 접두사 seoulworld-rpg-)를 그대로 씁니다. 그 서버는 x,z를 ±6000m, y를 -200~1000m로
// 자르기 때문에, 서울/전국 좌표는 10km 칸 번호와 800m 높이 칸을 꾸미기 토큰(look: c{cx+100}x{cz+100}y{yb})으로 함께 보내고 받는 쪽이 다시 더합니다.
// 걷기, 운전(차종), 비행 수트 상태도 look 토큰(m{w|d|a|f}{차종})으로 나눕니다. 채팅은 같은 서버의 전체 채팅(?chat=1)을 학교 id와 방으로 걸러 씁니다.
export function createOnline(g) {
  const { THREE, scene, st, toast, PP, WORLD_ID, SERVER, COLORS, OKEY, cleanRoom, btn, makePerson, makeSuit, camera, keys, teleport, vehicleModel, isAircraft, getPerson, setMode: setGameMode, map, nearestRoad } = g;
  // 채널: 서버 방은 16명까지라 가득 차면 다음 채널로 저절로 넘어간다(방 이름은 기존 seoulworld-rpg-seoul 유지)
  const CHANNELS = ['seoul', 'seoul2', 'seoul3', 'seoul4', 'seoul5', 'seoul6', 'seoul7', 'seoul8', 'seoul9'];
  const chName = r => { const i = CHANNELS.indexOf(r); return i >= 0 ? `채널 ${i + 1}` : '친구 채널'; };
  const D = document, CELL = 10000, KEEP = 5800, YB = 800, PI = Math.PI;
  const el = (tag, cls, txt, par) => { const e = D.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; par?.appendChild(e); return e; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), r2 = v => Math.round(v * 100) / 100;
  const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const MODE_TXT = { w: '걷는 중', d: '운전 중', a: '비행기', f: '수트 비행', p: '같이 타는 중' }, MODE_ICO = { w: '🚶', d: '🚗', a: '✈️', f: '🦾', p: '🧑‍🤝‍🧑' };
  // 감정표현: 서버 social emote(0~15번, 0.7초에 한 번). 숫자 1~8 키
  const EMOTES = [['👋', '손 흔들기'], ['👍', '좋아요'], ['😂', '웃음'], ['❤️', '하트'], ['🎉', '축하'], ['😮', '놀람'], ['🙏', '고마워요'], ['💃', '춤']];
  const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(OKEY) || '{}') || {}; } catch {}
  const remember = o => { saved = { ...saved, ...o }; try { localStorage.setItem(OKEY, JSON.stringify(saved)); } catch {} };

  D.head.appendChild(Object.assign(D.createElement('style'), { textContent: `
#mp-panel{position:fixed;top:54px;right:12px;z-index:60;width:min(330px,calc(100vw - 24px));max-height:calc(100vh - 140px);overflow:auto;background:rgba(15,23,42,.92);color:#e2e8f0;border:1px solid rgba(148,163,184,.3);border-radius:14px;padding:12px 14px;font:13px/1.45 Pretendard Variable,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35);backdrop-filter:blur(8px)}
#mp-panel[hidden]{display:none}#mp-panel h3{margin:0 0 6px;font-size:15px;display:flex;justify-content:space-between;align-items:center}
#mp-panel .x{background:none;border:0;color:#94a3b8;font-size:18px;cursor:pointer}#mp-panel .row{display:flex;gap:6px;margin:6px 0;align-items:center}
#mp-panel input{flex:1;min-width:0;background:#0b1220;border:1px solid #334155;color:#e2e8f0;border-radius:8px;padding:5px 8px;font:inherit}
#mp-panel button.b{background:#1e293b;border:1px solid #334155;color:#e2e8f0;border-radius:8px;padding:5px 9px;cursor:pointer;font:inherit;white-space:nowrap}
#mp-panel button.b:hover{background:#334155}#mp-panel button.go{background:#2563eb;border-color:#2563eb}#mp-panel button.out{color:#fca5a5}
#mp-panel .who{margin:8px 0;padding:0;list-style:none}#mp-panel .who li{display:flex;gap:8px;align-items:center;padding:5px 0;border-top:1px solid rgba(148,163,184,.15)}
#mp-panel .dot{width:10px;height:10px;border-radius:50%;flex:none}#mp-panel .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#mp-panel .sub{color:#94a3b8;font-size:12px}
#mp-chat{position:fixed;left:12px;bottom:150px;z-index:55;width:min(360px,calc(100vw - 24px));font:13px/1.4 Pretendard Variable,system-ui,sans-serif;pointer-events:none}
#mp-chat .log div{background:rgba(15,23,42,.62);color:#f1f5f9;border-radius:8px;padding:3px 8px;margin-top:3px;width:fit-content;max-width:100%;word-break:break-all;transition:opacity .6s}
#mp-chat .log div.old{opacity:0}#mp-chat.open .log div.old{opacity:1}#mp-chat .log b{margin-right:6px}#mp-chat .log .sys{color:#fde68a}
#mp-chat form{display:none;margin-top:6px;pointer-events:auto}#mp-chat.open form{display:flex;gap:6px}
#mp-chat input{flex:1;background:rgba(2,6,23,.9);border:1px solid #475569;color:#fff;border-radius:8px;padding:6px 9px;font:inherit}
#mp-chat button{background:#2563eb;border:0;color:#fff;border-radius:8px;padding:6px 10px;font:inherit}
#mp-panel .emo{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0}#mp-panel .emo button{font-size:18px;padding:3px 7px}
#mp-race{position:fixed;top:56px;left:50%;transform:translateX(-50%);z-index:58;background:rgba(124,45,18,.9);color:#fff;border-radius:12px;padding:6px 14px;font:700 14px/1.4 Pretendard Variable,system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3);pointer-events:none}#mp-race[hidden]{display:none}
@media (max-width:700px){#mp-chat{bottom:200px}}` }));

  // ───────── 패널, 채팅 UI ─────────
  const panel = el('div', null, null, D.body); panel.id = 'mp-panel'; panel.hidden = true;
  const h3 = el('h3', null, null, panel), title = el('span', null, '🌐 함께하기', h3), xBtn = el('button', 'x', '✕', h3);
  const info = el('div', 'sub', '', panel);
  const nameRow = el('div', 'row', null, panel); el('span', 'sub', '내 이름', nameRow);
  const nameIn = el('input', null, null, nameRow); nameIn.maxLength = 12; nameIn.placeholder = '서울여행자';
  const nameOk = el('button', 'b', '바꾸기', nameRow);
  const who = el('ul', 'who', null, panel);
  const actRow = el('div', 'row', null, panel);
  const chatB = el('button', 'b', '💬 채팅 (Enter)', actRow), outB = el('button', 'b out', '나가기', actRow);
  const emoRow = el('div', 'emo', null, panel);
  EMOTES.forEach(([ico, t], i) => { const b = el('button', 'b', ico, emoRow); b.title = `${t} (${i + 1})`; b.onclick = () => emote(i); });
  const funRow = el('div', 'row', null, panel), raceB = el('button', 'b go', '🏁 같이 달리기', funRow), rideOff = el('button', 'b', '🚪 내리기', funRow);
  raceB.title = '지도에서 정한 목적지(없으면 앞쪽 900m 도로)까지 2분 경주. 같은 방 모두에게 결승점이 보입니다.'; rideOff.hidden = true;
  raceB.onclick = () => startRace(); rideOff.onclick = () => stopRide(true);
  const raceBar = el('div', null, null, D.body); raceBar.id = 'mp-race'; raceBar.hidden = true;
  el('div', 'sub', '숫자 1~8 감정표현, Enter 채팅. 친구가 운전 중이면 같이 타기로 옆자리에 탑니다. 함께하기 버튼을 다시 누르면 혼자 하기로 돌아갑니다.', panel);
  const chatBox = el('div', null, null, D.body); chatBox.id = 'mp-chat'; chatBox.hidden = true;
  const log = el('div', 'log', null, chatBox), form = el('form', null, null, chatBox), chatIn = el('input', null, null, form), sendB = el('button', null, '보내기', form);
  chatIn.maxLength = 200; chatIn.placeholder = '메시지 (Enter 보내기, Esc 닫기)'; sendB.type = 'submit';
  const logLine = (name, text, color, sys) => {
    const d = el('div', null, null, log);
    if (sys) { d.className = 'sys'; d.textContent = text; } else { const b = el('b', null, name, d); b.style.color = color || '#93c5fd'; d.append(text); }
    while (log.children.length > 8) log.firstChild.remove();
    setTimeout(() => d.classList.add('old'), 9000);
  };
  const openChat = () => { if (state !== 'online') return; chatBox.classList.add('open'); for (const k of [...(keys || [])]) keys.delete(k); chatIn.focus(); };
  const closeChat = () => { chatBox.classList.remove('open'); chatIn.blur(); };
  form.onsubmit = e => { e.preventDefault(); const t = chatIn.value.trim(); if (t) say(t); chatIn.value = ''; closeChat(); };
  chatIn.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape') closeChat(); };
  addEventListener('keydown', e => {
    if (e.repeat || state !== 'online' || chatBox.classList.contains('open')) return;
    if (D.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement.tagName)) return;
    const dg = /^Digit([1-8])$/.exec(e.code);
    if (dg && !e.ctrlKey && !e.metaKey && !e.altKey) { emote(+dg[1] - 1); return; }
    if (e.key === 'Enter') { e.preventDefault(); openChat(); }
  });
  xBtn.onclick = () => { panel.hidden = true; };
  chatB.onclick = () => { panel.hidden = true; openChat(); };
  outB.onclick = () => { leave(); remember({ on: false }); panel.hidden = true; toast?.('🔌 혼자 하기로 돌아왔어요'); };
  nameOk.onclick = () => { const n = nameIn.value.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12); if (!n) return; PP().set?.({ name: n }); if (n !== myName) join(roomKey, n); };
  nameIn.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') nameOk.click(); };

  // ───────── 연결 상태 ─────────
  let socket = null, chat = null, state = 'offline', myId = null, token = null, roomKey = CHANNELS[0], myName = '', retry = 0, retryT = null, chatRetryT = null, panelT = 0;
  const peers = new Map(), group = new THREE.Group(); group.name = 'mp-peers'; scene.add(group);
  let peopleBtn = null;
  const updateBtn = () => {
    if (!btn) return;
    const on = state === 'online', conn = state === 'connecting';
    btn.textContent = on ? `🟢 함께하기 ${peers.size + 1}명` : conn ? '🟡 연결 중' : '🌐 함께하기';
    btn.style.background = on ? 'rgba(22,163,74,.85)' : conn ? 'rgba(202,138,4,.85)' : '';
    btn.title = on || conn ? '함께하기 끄기' : '함께하기 켜기: 누르면 바로 채널에 들어갑니다';
    if (peopleBtn) peopleBtn.hidden = !on;
  };
  const send = o => { if (socket?.readyState === 1) { try { socket.send(JSON.stringify(o)); return true; } catch {} } return false; };

  // ───────── 아바타 ─────────
  const labelTex = (text, bg) => {
    const c = D.createElement('canvas'), x = c.getContext('2d'), f = 'bold 28px Pretendard Variable,sans-serif';
    x.font = f; c.width = Math.ceil(x.measureText(text).width) + 24; c.height = 42; x.font = f;
    x.fillStyle = bg; x.beginPath(); x.roundRect ? x.roundRect(0, 0, c.width, 42, 10) : x.rect(0, 0, c.width, 42); x.fill();
    x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(text, 12, 22);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return [t, c.width];
  };
  const sprite = (text, bg, s = .0011) => {
    const [t, w] = labelTex(text, bg), sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, fog: false, alphaTest: .5 }));   // 지명 라벨(zero-hitch)과 같은 설정: depthTest를 끄면 이 렌더 경로에서 안 보인다
    sp.scale.set(w * s, 42 * s, 1); sp.renderOrder = 5; return sp;
  };
  const dropSprite = sp => { if (!sp) return; sp.removeFromParent(); sp.material.map.dispose(); sp.material.dispose(); };
  const dispose = o => o?.traverse(m => { m.geometry?.dispose?.(); for (const mt of [].concat(m.material || [])) { mt.map?.dispose(); mt.dispose(); } });
  function makePeer(o) {
    const color = COLORS[hash(o.id) % COLORS.length], root = new THREE.Group();
    const person = makePerson(); person.traverse(m => { if (m.isMesh) m.castShadow = false; });
    const shirt = person.children.find(m => m.isMesh && m.material?.color && Math.abs(m.position.y - 1.15) < .2)?.material;
    shirt?.color.set(color);
    root.add(person); group.add(root);
    const e = { id: o.id, color, root, person, legs: person.userData, suit: null, car: null, carId: '', carLoading: '', label: null, labelKey: '', bub: null, bubT: 0,
      av: null, avTok: '', has: false, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, vx: 0, vy: 0, vz: 0, pAt: 0, yaw: 0, tyaw: 0, mode: 'w', cellKey: '', phase: 0, name: '', dist: 0 };
    peers.set(o.id, e); return e;
  }
  function dropPeer(e) { e.avTok = ''; e.av?.dispose(); e.av = null; group.remove(e.root); dropSprite(e.label); dropSprite(e.bub); dispose(e.person); dispose(e.suit); peers.delete(e.id); }   // 차 모형은 차고 캐시와 지오메트리를 같이 써서 버리지 않는다
  function setLabel(e) {
    const key = e.name + '|' + e.mode;
    if (key === e.labelKey) return;
    e.labelKey = key; dropSprite(e.label);
    e.label = sprite(`${MODE_ICO[e.mode] || ''} ${e.name}`.trim(), 'rgba(15,23,42,.82)'); e.root.add(e.label);
  }
  function bubble(e, text) {
    dropSprite(e.bub); e.bub = sprite(text.length > 26 ? text.slice(0, 25) + '…' : text, 'rgba(37,99,235,.92)', .001); e.root.add(e.bub); e.bubT = 6;
  }
  function setMode(e, mode, carId) {
    e.mode = mode;
    const inCar = mode === 'd' || mode === 'a';
    e.person.visible = mode === 'w';
    if (mode === 'f') { if (!e.suit) { e.suit = makeSuit(); e.suit.traverse(m => { if (m.isMesh) m.castShadow = false; }); e.root.add(e.suit); } e.suit.visible = true; } else if (e.suit) e.suit.visible = false;
    if (inCar && carId && carId !== e.carId && carId !== e.carLoading) {
      e.carLoading = carId;
      Promise.resolve(vehicleModel?.(carId)).then(m => {
        if (!m || e.carLoading !== carId || !peers.has(e.id)) return;
        if (e.car) e.root.remove(e.car);
        const w = new THREE.Group(); m.rotation.y = PI; w.add(m); m.traverse(o => { if (o.isMesh) o.castShadow = false; });
        e.car = w; e.carId = carId; e.root.add(w); w.visible = e.mode === 'd' || e.mode === 'a'; e.person.visible = e.mode === 'w';
      }).catch(() => {});
    }
    if (e.car) e.car.visible = inCar;
    if (inCar && !e.car) e.person.visible = true;   // 차 모형을 받기 전에는 사람으로라도 보인다
  }

  // ───────── 받기: 서버 state(10Hz) → 자리 풀기, 속도 추정 ─────────
  const LOOK_C = /^c(\d{1,3})x(\d{1,3})y(\d{1,2})$/, LOOK_M = /^m([wdafp])([a-z0-9]{0,14})$/, LOOK_V = /^v[0-9a-z]{15}$/;
  // 다른 플레이어의 꾸민 외형(v 토큰, public/avatar/avatar.js tok)을 내 아바타와 같은 시스템으로 짓는다. 가까운 8명까지, 한 번에 하나씩
  const avMgr = () => { const G = globalThis.__game; return G?.avatar?.makeDouble ? Promise.resolve(G.avatar) : Promise.resolve(G?.ensureAvatar?.()); };
  let avBusy = false;
  async function buildAv(e) {
    if (avBusy || !e.avTok || e.avOk === e.avTok || [...peers.values()].filter(x => x.av).length >= 8 && !e.av) return;
    avBusy = true; const t = e.avTok;
    try {
      const m = await avMgr(), p = m?.untok?.(t), d = p && await m.makeDouble(p);
      if (!d) { e.avOk = t; return; }
      if (!peers.has(e.id) || e.avTok !== t) { d.dispose(); return; }
      e.av?.dispose(); e.av?.obj.removeFromParent(); e.av = d; e.avOk = t; e.root.add(d.obj);
      e.person.traverse(o => { if (o.isMesh) o.visible = false; });   // 캡슐은 자리 잡기와 몸짓 기준으로만 남긴다
    } catch { e.avOk = t; } finally { avBusy = false; }
  }
  function onState(list) {
    const now = performance.now(), alive = new Set();
    for (const o of list || []) {
      if (!o || o.id === myId || !Number.isFinite(o.x)) continue;
      alive.add(o.id);
      const e = peers.get(o.id) || makePeer(o);
      let cx = 0, cz = 0, yb = 0, mode = 'w', car = '';
      let vt = ''; for (const t of o.look || []) { let m; if ((m = LOOK_C.exec(t))) { cx = +m[1] - 100; cz = +m[2] - 100; yb = +m[3]; } else if ((m = LOOK_M.exec(t))) { mode = m[1]; car = m[2]; } else if (LOOK_V.test(t)) vt = t; }
      if (vt !== e.avTok) e.avTok = vt;
      if (vt && e.avOk !== vt) buildAv(e);
      const nm = String(o.name || '서울여행자').slice(0, 14);
      if (nm !== e.name) e.name = nm;
      if (mode === 'p' && e.mode !== 'p' && e.has && st.mode === 'drive' && Math.hypot(e.x - st.pos.x, e.z - st.pos.z) < 20) toast?.(`🧑‍🤝‍🧑 ${nm}님이 같이 탔어요`);
      if (mode !== e.mode || (car && car !== e.carId)) setMode(e, mode, car);
      setLabel(e);
      const ck = cx + ',' + cz + ',' + yb, cellMoved = e.has && ck !== e.cellKey; e.cellKey = ck;
      if (cellMoved) continue;   // 칸 번호(look)가 먼저 오고 새 자리(pose)는 다음 틱에 온다: 이번 것은 옛 자리라 건너뜀
      const x = o.x + cx * CELL, z = o.z + cz * CELL, y = o.y + yb * YB;
      e.tyaw = o.yaw || 0;
      if (!e.has) { e.has = true; e.x = e.tx = x; e.y = e.ty = y; e.z = e.tz = z; e.yaw = e.tyaw; e.pAt = now; continue; }
      if (x === e.tx && y === e.ty && z === e.tz) continue;
      const jump = Math.hypot(x - e.tx, z - e.tz), dtp = (now - e.pAt) / 1000;
      if (jump > 150) { e.x = e.tx = x; e.y = e.ty = y; e.z = e.tz = z; e.vx = e.vy = e.vz = 0; e.pAt = now; continue; }
      if (dtp > .04 && dtp < 1.2) {
        const k = dtp < .3 ? .6 : 1;   // 쉬었다 다시 움직이면 새 속도를 그대로
        e.vx += (clamp((x - e.tx) / dtp, -90, 90) - e.vx) * k; e.vz += (clamp((z - e.tz) / dtp, -90, 90) - e.vz) * k; e.vy += (clamp((y - e.ty) / dtp, -60, 60) - e.vy) * k;
      } else if (dtp >= 1.2) { e.vx = e.vy = e.vz = 0; }
      e.tx = x; e.ty = y; e.tz = z; e.pAt = now;
    }
    for (const e of [...peers.values()]) if (!alive.has(e.id)) { if (state === 'online' && e.name) logLine('', `👋 ${e.name}님이 나갔어요`, '', true); dropPeer(e); }
    for (const e of peers.values()) if (!e.greeted) { e.greeted = true; if (e.name && !e.quiet) logLine('', `🙌 ${e.name}님이 함께하고 있어요`, '', true); }
    updateBtn();
  }

  // ───────── 보내기: 10Hz, 바뀔 때만. 큰 좌표는 칸 번호(look) + 칸 안 좌표(pose) ─────────
  let cx = 0, cz = 0, yb = 0, lookSent = '', lookAt = -1e9, poseT = 0, lastPose = '', prevX = NaN, prevZ = NaN, mySpeed = 0;
  function myLook() {
    const p = st.pos;
    if (Math.abs(p.x - cx * CELL) > KEEP) cx = Math.round(p.x / CELL);
    if (Math.abs(p.z - cz * CELL) > KEEP) cz = Math.round(p.z / CELL);
    const ry = p.y - yb * YB; if (ry > 950 || ry < -150) yb = clamp(Math.floor((p.y + 100) / YB), 0, 40);
    const m = ride ? 'p' : st.mode === 'drive' ? (isAircraft?.() ? 'a' : 'd') : st.mode === 'fly' ? 'f' : 'w';
    const av = globalThis.__game?.avatar, vt = av?.status === 'ready' && av.tok?.() || '';   // 세 번째 토큰: 내 꾸민 외형
    return ['c' + (cx + 100) + 'x' + (cz + 100) + 'y' + yb, 'm' + m + (m === 'd' || m === 'a' ? String(st.car?.id || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) : ''), ...(vt ? [vt] : [])];
  }
  function publish(dt, force) {
    if (state !== 'online') return;
    const look = myLook(), lk = look.join(','), now = performance.now();
    if (lk !== lookSent) {
      if (now - lookAt < 520) return;   // 서버는 look을 0.5초에 한 번만 받는다: 칸이 바뀐 자리는 look이 간 뒤에 보낸다
      if (send({ t: 'look', look })) { lookSent = lk; lookAt = now; }
    }
    const p = st.pos;
    if (dt > 0 && Number.isFinite(prevX)) mySpeed += (Math.hypot(p.x - prevX, p.z - prevZ) / dt - mySpeed) * .5;
    prevX = p.x; prevZ = p.z;
    const msg = { t: 'pose', x: r2(p.x - cx * CELL), y: r2(clamp(p.y - yb * YB, -199, 999)), z: r2(p.z - cz * CELL), yaw: r2(Math.atan2(Math.sin(st.yaw), Math.cos(st.yaw))), speed: Math.round(clamp(mySpeed, 0, 99) * 10) / 10 };
    const s = JSON.stringify(msg);
    if (force || s !== lastPose) { if (send(msg)) lastPose = s; }
  }

  // ───────── 채팅(전체 채팅 서버를 학교 id + 방으로 거름) ─────────
  const seenChat = new Set();   // 다시 붙으면 서버가 지난 대화(history)를 또 보내므로 id로 한 번만
  function connectChat() {
    clearTimeout(chatRetryT);
    if (chat) { chat.onclose = null; try { chat.close(); } catch {} chat = null; }
    if (state === 'offline') return;
    const pp = PP().get(), u = new URL(SERVER, location.href);
    u.searchParams.set('chat', '1'); u.searchParams.set('school', WORLD_ID); u.searchParams.set('room', roomKey); u.searchParams.set('name', myName);
    if (/^#[0-9a-f]{6}$/i.test(pp.color || '')) u.searchParams.set('color', pp.color);
    if (/^[a-z0-9]{6,24}$/.test(pp.id || '')) u.searchParams.set('pid', pp.id);
    let c; try { c = chat = new WebSocket(u); } catch { return; }
    c.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      const mine = x => x && x.school === WORLD_ID && String(x.room || '') === roomKey && (!x.id || (!seenChat.has(x.id) && !!seenChat.add(x.id)));
      if (m.t === 'history') { for (const x of (m.list || []).filter(mine).slice(-4)) logLine(x.name, x.text, x.color); }
      else if (m.t === 'chat' && mine(m)) {
        logLine(m.name, m.text, m.color);
        for (const e of peers.values()) if (e.name === m.name) bubble(e, m.text);
      } else if (m.t === 'slow') logLine('', '⏳ 조금 천천히 보내 주세요', '', true);
      else if (m.t === 'muted') logLine('', '🔇 신고가 쌓여 잠시 채팅을 쉬어요', '', true);
    };
    c.onclose = () => { if (chat === c) { chat = null; if (state !== 'offline') chatRetryT = setTimeout(connectChat, 4000); } };
  }
  function say(text) {
    if (chat?.readyState !== 1) { logLine('', '💬 채팅 서버에 다시 붙는 중이에요', '', true); connectChat(); return; }
    chat.send(JSON.stringify({ t: 'say', text: text.slice(0, 200) }));
  }

  // ───────── 입장, 퇴장 ─────────
  function leave(keepPeers) {
    clearTimeout(retryT); clearTimeout(chatRetryT);
    if (socket) { socket.onclose = socket.onopen = socket.onmessage = socket.onerror = null; if (socket.readyState < 2) socket.close(); }
    if (chat) { chat.onclose = null; try { chat.close(); } catch {} }
    socket = chat = myId = null; lastPose = lookSent = ''; state = 'offline'; stopRide(); endRace();
    if (!keepPeers) for (const e of [...peers.values()]) dropPeer(e);
    updateBtn(); renderPanel();
  }
  function join(room = roomKey, name) {
    const pp = PP().get();
    name = String(name || pp.name || saved.name || '').trim().slice(0, 12);
    if (!name) { name = '서울여행자' + (hash(pp.id) % 9000 + 1000); }
    if (name !== pp.name) PP().set?.({ name });
    const sameRoom = cleanRoom(room) === roomKey && token;
    leave(retry > 0); roomKey = cleanRoom(room); myName = name; remember({ on: true, room: roomKey, name });
    const u = new URL(SERVER, location.href); u.searchParams.set('room', WORLD_ID + '-' + roomKey); u.searchParams.set('name', name);
    if (sameRoom) u.searchParams.set('resume', token);
    state = 'connecting'; updateBtn(); renderPanel();
    let s; try { s = socket = new WebSocket(u); } catch { state = 'offline'; updateBtn(); toast?.('⚠️ 함께하기 서버에 연결할 수 없어요'); return; }
    s.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'welcome') {
        const first = retry === 0;
        myId = m.id; token = m.token; retry = 0; state = 'online';
        for (const o of m.players || []) { const e = peers.get(o.id); if (!e && o.id !== myId) (makePeer(o)).quiet = !first; }
        onState(m.players); publish(0, true); connectChat(); send({ t: 'visible', value: !D.hidden });
        if (first) { toast?.(`🌐 함께하기 연결! 방 ${roomKey}, ${peers.size + 1}명`); logLine('', `🌐 방 ${roomKey}에 들어왔어요. Enter로 채팅`, '', true); }
        updateBtn(); renderPanel();
      } else if (m.t === 'state' && state === 'online') onState(m.players);
      else if (m.t === 'social') onSocial(m);
    };
    s.onclose = ev => {
      if (socket !== s) return;
      const was = state === 'online'; socket = null;
      if (ev.code === 4004) {
        const next = CHANNELS[CHANNELS.indexOf(roomKey) + 1] || (CHANNELS.includes(roomKey) ? null : CHANNELS[0]);
        if (next) { join(next, myName); return; }
        state = 'offline'; updateBtn(); toast?.('😥 모든 채널이 가득 찼어요. 잠시 뒤에 다시 눌러 주세요'); return;
      }
      if (retry >= 6) { leave(); toast?.('🔌 함께하기 연결이 끊겼어요. 버튼을 다시 눌러 주세요'); return; }
      state = 'connecting'; updateBtn();
      if (was) logLine('', '🔄 연결이 끊겨 다시 붙는 중', '', true);
      retryT = setTimeout(() => join(roomKey, myName), Math.min(8000, 800 * 2 ** retry++));
    };
  }
  D.addEventListener('visibilitychange', () => send({ t: 'visible', value: !D.hidden }));
  addEventListener('pagehide', () => { if (state !== 'offline') { const on = saved.on; leave(); remember({ on }); } });

  const inviteUrl = () => { const u = new URL(location.href); u.search = ''; u.searchParams.set('room', roomKey); u.searchParams.set('autojoin', '1'); return u.toString(); };
  function renderPanel() {
    if (panel.hidden) return;
    const on = state === 'online';
    title.textContent = on ? `🌐 함께하기, ${chName(roomKey)}` : state === 'connecting' ? '🌐 연결 중' : '🌐 함께하기 (꺼짐)';
    info.textContent = on ? `지금 ${peers.size + 1}명이 같은 서울에 있어요.` : state === 'connecting' ? '서버에 붙는 중이에요.' : '버튼을 누르면 바로 다시 들어갑니다.';
    if (D.activeElement !== nameIn) nameIn.value = myName || PP().get().name || '';
    outB.textContent = on || state === 'connecting' ? '나가기' : '접속하기';
    outB.onclick = on || state === 'connecting' ? () => { leave(); remember({ on: false }); panel.hidden = true; toast?.('🔌 혼자 하기로 돌아왔어요'); } : () => join(CHANNELS[0], nameIn.value);
    who.textContent = '';
    const me = el('li', null, null, who); el('span', 'dot', null, me).style.background = PP().get().color || '#3b82f6';
    el('span', 'nm', `${myName || '나'} (나)`, me); el('span', 'sub', MODE_TXT[myLook()[1][1]] || '', me);
    const list = [...peers.values()].sort((a, b) => a.dist - b.dist);
    for (const e of list) {
      const li = el('li', null, null, who); el('span', 'dot', null, li).style.background = e.color;
      el('span', 'nm', e.name, li);
      el('span', 'sub', `${MODE_ICO[e.mode] || ''} ${e.dist < 1000 ? Math.round(e.dist) + 'm' : (e.dist / 1000).toFixed(1) + 'km'}`, li);
      if (e.mode === 'd' && ride?.id !== e.id) { const rb = el('button', 'b go', '같이 타기', li); rb.onclick = () => rideWith(e); }
      const go = el('button', 'b', '만나러 가기', li);
      go.onclick = () => { stopRide(); const a = st.yaw + PI; teleport?.(e.x + Math.sin(a) * 3, e.z + Math.cos(a) * 3); toast?.(`🚀 ${e.name}님 곁으로 이동!`); };
    }
    if (on && !list.length) el('li', 'sub', '아직 아무도 없어요. 초대 링크를 보내 보세요.', who);
    rideOff.hidden = !ride; raceB.disabled = !on || !list.length;
  }

  // ───────── 매 프레임: 앞을 내다본 자리로 부드럽게 따라가기 ─────────
  const camP = new THREE.Vector3();
  function update(dt) {
    if (state === 'online' && (poseT += dt) >= .1) { publish(poseT); poseT = 0; }
    if (myBub) { myBub.position.set(st.pos.x, st.pos.y + (st.mode === 'drive' ? 2.9 : 2.5), st.pos.z); if ((myBubT -= dt) <= 0) { dropSprite(myBub); myBub = null; } }
    if (race) raceTick();
    if (!peers.size) return;
    const now = performance.now(), k = 1 - Math.exp(-dt * 12), ky = 1 - Math.exp(-dt * 8), kr = 1 - Math.exp(-dt * 10);
    camera?.getWorldPosition?.(camP);
    for (const e of peers.values()) {
      if (!e.has) { e.root.visible = false; continue; }
      const age = (now - e.pAt) / 1000, lead = age < .22 ? age : Math.max(0, .22 - (age - .22) * .9);   // 소식이 끊기면 내다본 만큼 되돌아온다(멈춤)
      const gx = e.tx + e.vx * lead, gz = e.tz + e.vz * lead, gy = e.ty + e.vy * lead;
      if (Math.abs(gx - e.x) + Math.abs(gz - e.z) > 80) { e.x = gx; e.z = gz; e.y = gy; }
      const ox = e.x, oz = e.z;
      e.x += (gx - e.x) * k; e.z += (gz - e.z) * k; e.y += (gy - e.y) * ky;
      let dy = e.tyaw - e.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); e.yaw += dy * kr;
      e.dist = Math.hypot(e.x - st.pos.x, e.z - st.pos.z);
      const far = Math.hypot(e.x - camP.x, e.z - camP.z) > 700;
      e.root.visible = !far;
      if (far) continue;
      e.root.position.set(e.x, e.y, e.z);
      const sp = dt > 0 ? Math.hypot(e.x - ox, e.z - oz) / dt : 0;
      if (e.mode === 'w') {
        e.person.rotation.set(0, e.yaw, 0);
        e.phase += dt * clamp(sp, 0, 12) * 2.1;
        const amp = clamp(sp / 4, 0, 1) * .65, s = Math.sin(e.phase) * amp, L = e.legs;
        if (L.ll) L.ll.rotation.x = s; if (L.rl) L.rl.rotation.x = -s; if (L.la) L.la.rotation.x = -s * .8; if (L.ra) L.ra.rotation.x = s * .8;
        e.person.position.y = Math.abs(Math.sin(e.phase)) * .05 * amp;
      } else if (e.mode === 'f' && e.suit) {
        e.suit.rotation.set(0, 0, 0); e.suit.rotateY(e.yaw); e.suit.rotateX(Math.min(1.3, sp / 30));
      }
      if (e.car) e.car.rotation.set(0, e.yaw - PI, 0);
      if (e.mode !== 'w' && e.person.visible) e.person.rotation.set(0, e.yaw, 0);
      const top = e.mode === 'd' || e.mode === 'a' ? 2.6 : e.mode === 'p' ? 3.1 : 2.25;
      if (e.anim && (e.anim.t -= dt) > 0) {   // 감정표현 몸짓: 0 손 흔들기, 7 춤, 나머지 깡충
        const L = e.legs, k = e.anim.k, w = Math.sin(e.anim.t * 14);
        if (k === 0 && L.ra) { L.ra.rotation.x = 0; L.ra.rotation.z = 2.6 + w * .35; }
        else if (k === 7) { e.person.rotation.y = e.yaw + e.anim.t * 6; e.person.position.y = Math.abs(w) * .25; if (L.la) L.la.rotation.z = -2.4; if (L.ra) L.ra.rotation.z = 2.4; }
        else e.person.position.y = Math.max(0, Math.sin(e.anim.t * 9)) * .3;
      } else if (e.anim) { e.anim = null; if (e.legs.ra) e.legs.ra.rotation.z = 0; if (e.legs.la) e.legs.la.rotation.z = 0; }
      if (e.av) {   // 아바타: 캡슐의 자리, 방향, 몸짓 높이를 따르고 걷기와 달리기 클립은 실제 속도로
        const o = e.av.obj; o.visible = e.person.visible;
        if (o.visible) { o.position.set(0, e.person.position.y, 0); o.rotation.set(0, e.person.rotation.y, 0); e.av.step(dt, e.mode === 'w' && sp > .15 ? Math.min(sp, 9) : 0, e.anim?.k === 0 && e.anim.t > 0 ? 'wave' : undefined); }
      } else if (e.avTok && e.avOk !== e.avTok && e.dist < 120) buildAv(e);
      if (e.label) e.label.position.y = top;
      if (e.bub) { e.bub.position.y = top + .42; if ((e.bubT -= dt) <= 0) { dropSprite(e.bub); e.bub = null; } }
    }
    if (!panel.hidden && (panelT += dt) > 1) { panelT = 0; renderPanel(); }
  }

  // ───────── 감정표현 ─────────
  let myBub = null, myBubT = 0, emoAt = 0;
  function emote(i) {
    if (state !== 'online' || !EMOTES[i]) return;
    const now = performance.now(); if (now - emoAt < 750) return; emoAt = now;
    send({ t: 'social', kind: 'emote', e: i });
    dropSprite(myBub); myBub = sprite(EMOTES[i][0] + ' ' + EMOTES[i][1], 'rgba(37,99,235,.92)', .001); group.add(myBub); myBubT = 2.6;
  }
  function onSocial(m) {
    if (m.kind === 'emote') { const e = peers.get(m.id), em = EMOTES[m.e]; if (!e || !em) return; bubble(e, em[0] + ' ' + em[1]); e.bubT = 2.6; e.anim = { k: m.e, t: 2.4 }; }
    else if (m.kind === 'dash') onDash(m);
    else if (m.kind === 'dashRank') {
      const sec = Math.round((m.ms || 0) / 100) / 10, medal = ['🥇', '🥈', '🥉'][m.n - 1] || '🏁';
      logLine('', `${medal} ${m.name}님 ${m.n}등 도착 (${sec}초)`, '', true);
      if (m.id === myId) toast?.(`${medal} ${m.n}등으로 결승점 도착! ${sec}초`);
    }
  }

  // ───────── 같이 타기: 친구 차 옆자리. 걷기 모드의 st.seat 고리로 내 자리를 그 차에 붙인다(움직이면 내림) ─────────
  let ride = null;
  async function rideWith(e) {
    if (!e || e.mode !== 'd') return;
    if (st.mode !== 'walk') setGameMode?.('walk');
    if (Math.hypot(e.x - st.pos.x, e.z - st.pos.z) > 40) await teleport?.(e.x + 2, e.z + 2);
    ride = { id: e.id }; st.seat = rideCtl;
    const me = getPerson?.(); if (me) me.visible = false;
    toast?.(`🚗 ${e.name}님 차에 같이 탔어요. 움직이면 내립니다`); publish(0, true); renderPanel();
  }
  function rideCtl() {
    const e = ride && peers.get(ride.id);
    if (!e || e.mode !== 'd' || st.mode !== 'walk' || MOVE.some(k => keys?.has(k))) { stopRide(true); return false; }
    st.pos.set(e.x, e.y + .3, e.z); st.yaw = e.yaw; st.vy = 0; st.onGround = true; return true;
  }
  function stopRide(say) {
    if (!ride) return;
    const e = peers.get(ride.id); ride = null;
    if (st.seat === rideCtl) st.seat = null;
    const me = getPerson?.(); if (me) me.visible = st.mode !== 'drive';
    if (e) st.pos.set(e.x + Math.cos(e.yaw) * 2.2, e.y, e.z - Math.sin(e.yaw) * 2.2);   // 차 옆으로 내림
    if (say) toast?.('🚪 차에서 내렸어요');
    renderPanel();
  }

  // ───────── 같이 달리기: 서버 깃발 경주(social dash, 2분, 도착은 서버가 자리로 확인) ─────────
  let race = null, beam = null;
  function cellOf(id) {
    if (id === myId || !peers.get(id)) return [cx, cz];
    const [a, b] = peers.get(id).cellKey.split(',').map(Number); return [a || 0, b || 0];
  }
  function startRace() {
    if (state !== 'online' || !peers.size) return toast?.('🏁 같은 방에 친구가 있어야 경주를 열 수 있어요');
    let t = map?.dest, label = t?.label || '';
    if (!t) {
      const fx = -Math.sin(st.camYaw ?? st.yaw), fz = -Math.cos(st.camYaw ?? st.yaw);
      const x = st.pos.x + fx * 900, z = st.pos.z + fz * 900, r = nearestRoad?.(x, z, 250);
      t = r ? { x: r.x, z: r.z } : { x, z };
    }
    myLook();
    const wx = t.x - cx * CELL, wz = t.z - cz * CELL;
    if (Math.abs(wx) > 5990 || Math.abs(wz) > 5990) return toast?.('🏁 결승점이 너무 멀어요. 5km 안에서 정해 주세요');
    publish(0, true);
    send({ t: 'social', kind: 'dash', x: wx, z: wz, label: (label || '결승점').slice(0, 30) });
    panel.hidden = true;
  }
  function onDash(m) {
    const [ax, az] = m.id ? cellOf(m.id) : [cx, cz];
    endRace();
    race = { x: m.x + ax * CELL, z: m.z + az * CELL, label: m.label || '결승점', until: performance.now() + (m.left || 120000), done: false };
    const gm = new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: .38, depthWrite: false, fog: false });
    beam = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 600, 16, 1, true), gm); beam.renderOrder = 4;
    beam.position.set(race.x, (g.heightAt?.(race.x, race.z) ?? st.pos.y) + 300, race.z); scene.add(beam);
    if (map && !map.dest) { map.dest = { x: race.x, z: race.z, label: race.label }; race.setDest = true; }
    raceBar.hidden = false;
    const who = m.name || '누군가';
    logLine('', `🏁 ${who}님이 경주를 열었어요: ${race.label}까지 먼저 가기 (2분)`, '', true);
    toast?.(`🏁 ${who}님의 경주 시작! 하늘의 노란 기둥까지 먼저 가세요`);
  }
  function raceTick() {
    const now = performance.now(), left = race.until - now;
    if (left <= 0) { logLine('', '🏁 경주가 끝났어요', '', true); endRace(); return; }
    const d = Math.hypot(race.x - st.pos.x, race.z - st.pos.z), s = Math.ceil(left / 1000), mm = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    raceBar.textContent = race.done ? `🏁 도착! 남은 시간 ${mm}` : `🏁 ${race.label}까지 ${d < 1000 ? Math.round(d) + 'm' : (d / 1000).toFixed(2) + 'km'}, 남은 시간 ${mm}`;
    if (beam) beam.material.opacity = .28 + .12 * Math.sin(now / 250);
    if (!race.done && d < 7) { race.done = true; publish(0, true); send({ t: 'social', kind: 'dashDone' }); }
  }
  function endRace() {
    if (beam) { scene.remove(beam); beam.geometry.dispose(); beam.material.dispose(); beam = null; }
    if (race?.setDest && map?.dest && map.dest.x === race.x) map.dest = null;
    race = null; raceBar.hidden = true;
  }

  // 함께하기 버튼은 켜고 끄기만 한다: 꺼져 있으면 채널 1(가득 차면 다음 채널)에 바로 들어가고, 켜져 있으면 나간다.
  // 접속자, 감정표현, 같이 타기, 같이 달리기는 옆의 👥 버튼(켜져 있을 때만 보임)으로 연다.
  function button() {
    if (state === 'offline') { join(CHANNELS[0]); return; }
    leave(); remember({ on: false }); panel.hidden = true; toast?.('🔌 함께하기를 껐어요. 혼자 하기');
  }
  if (btn) { peopleBtn = el('button', null, '👥'); peopleBtn.id = 'mp-people'; peopleBtn.title = '함께하기 접속자, 감정표현, 같이 타기, 같이 달리기'; peopleBtn.hidden = true; btn.after(peopleBtn); peopleBtn.onclick = () => { peopleBtn.blur(); panel.hidden = !panel.hidden; renderPanel(); }; }
  updateBtn();
  return {
    join, leave, button, inviteUrl, say, openChat, emote, rideWith: id => rideWith(peers.get(id)), stopRide, startRace,
    update,
    peers: () => [...peers.values()].map(e => ({ id: e.id, name: e.name, mode: e.mode, car: !!e.car, carId: e.carId, shown: e.root.visible, x: e.x, y: e.y, z: e.z, tx: e.tx, tz: e.tz, vx: e.vx, vz: e.vz, av: !!e.av, avTok: e.avTok })),
    status: () => ({ state, room: roomKey, count: state === 'online' ? peers.size + 1 : 0, endpoint: SERVER, id: myId, name: myName }),
    _onState: onState, _encode: () => ({ look: myLook(), cx, cz, yb }),
  };
}
