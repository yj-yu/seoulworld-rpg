// RPG 핵심 루프: 25개 구 탐험 도감, 택시/배달/버스 직업 퀘스트, 사진 미션, S-Map 타임머신
// 원래 src/quests/index.js
// Vite 번들 밖 모듈(public/phone, public/interact와 같은 방식): 처음 쓸 때 한 번 받는다. 번들 함수와 three.js는 lazy-entry가 globalThis.__koopLib로 넘겨 준다.
const { THREE, mergeGeometries, Dist, fmt, colGeo, mkEl, ldJ, svJ, getSh } = globalThis.__koopLib;
document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL('quests.css', import.meta.url).href }));

let Q, qP, SKEY, PPKEY, GID, PHOTO = [], QSTAT = { gates: [], gateBoxes: [], jobs: [] };
export const loadQuestMeta = () => (qP ||= fetch('data/quests-catalog.json').then(r => { if (!r.ok) throw Error(r.status); return r.json(); }).then(d => ((Q = d, [SKEY, PPKEY, GID] = d.keys), d)));
export const setPhotoSpots = (list, qs) => (PHOTO = Array.isArray(list) ? list : [], qs && (QSTAT = qs), PHOTO);

const { hypot: Mh, floor: Mf, round: Mr, random: Mrnd, abs: Ma, atan2: Mat, sin: Ms, sqrt: Msq, max: Mx, min: Mn, PI } = Math, D = document, _c = new THREE.Color(), nK = o => Object.keys(o).length;
const paint = (raw, r, g, b) => colGeo(raw, r, g, b, 1);
const mergeM = (parts, mat) => { const g = mergeGeometries(parts); parts.forEach(p => p.dispose()); return { m: Object.assign(new THREE.Mesh(g, mat), { visible: false }), g, mat }; };

export function createQuestManager({ scene, manifest, st, fleet, traffic, zones, env, heightAt, assetUrl, teleport, onToast, renderNow, renderer, getRoofProgress }) {
  const QI = getSh().ui.q, { toast: QT, btn: QB, hud: QH, titles: QTI, fallback: QF, codex: QC } = Q, P = st.pos;
  const O = manifest.origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
  const gr = manifest.grid, x1 = gr.x0 + (gr.nx - 1) * gr.cell, z1 = gr.z0 + (gr.nz - 1) * gr.cell;
  const dists = Dist.SEOUL_DISTRICTS.map(d => { const lm = Dist.SEOUL_HERO_LANDMARKS.find(l => l.gu === d.name), [tx, tz] = toXZ(lm ? lm.lat : d.lat, lm ? lm.lon : d.lon); return { ...d, tx, tz, lm: lm?.name || '' }; });
  const photos = PHOTO.map(p => { const [x, z] = toXZ(p.lat, p.lon); return { ...p, x, z }; });
  const gates = [...(QSTAT.gates || []), ...Dist.TIME_MACHINE_RECONSTRUCTIONS].map(g => { const l = Dist.SEOUL_HERO_LANDMARKS.find(x => x.id === (g.landmarkId ?? g.id)), { lat, lon } = l ?? g, [x, z] = toXZ(lat, lon); return { ...g, lat, lon, x, z, hasHeroModel: !!l }; });

  const obj = (v, fb = {}) => v && typeof v === 'object' ? v : fb, sv = obj(ldJ(SKEY));
  const state = { xp: +sv.xp || 0, won: +sv.won || 0, visited: obj(sv.visited), jobsDone: obj(sv.jobsDone, { taxi: 0, delivery: 0, bus: 0 }), photos: obj(sv.photos), gates: obj(sv.gates) };
  const thumbs = new Map(), save = () => svJ(SKEY, state);
  // 레벨과 경험치, 탐험 기록은 신의 것이고 돈(won)은 지금 깃든 몸의 지갑이다 (public/god/body.js)
  addEventListener('koop:body-save', save);
  addEventListener('koop:body', () => { state.won = +obj(ldJ(SKEY)).won || 0; save(); try { upHud(true); } catch {} });

  function reward(xp, won = 0) {
    state.xp += xp; state.won += won; save(); dispatchEvent(new CustomEvent('koop:log', { detail: { k: 'done' } })); // 플레이 기록(public/god/playlog.js)
    if (window.Passport?.xp) try { window.Passport.xp(GID, state.xp); } catch {}
    else { const pp = obj(ldJ(PPKEY)); (pp.xp ||= {})[GID] = Mx(pp.xp[GID] || 0, state.xp); svJ(PPKEY, pp); }
  }

  const root = Object.assign(new THREE.Group(), { name: QI[11] }), [b0, b1] = Q.beacon;
  const bcn = mergeM([paint(new THREE.CylinderGeometry(b0[0], b0[1], b0[2], b0[3], 1, true).translate(0, b0[4], 0), b0[5], b0[6], b0[7]), paint(new THREE.TorusGeometry(b1[0], b1[1], b1[2], b1[3]).rotateX(PI / 2).translate(0, b1[4], 0), b1[5], b1[6], b1[7])], new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .72, depthWrite: false, side: THREE.DoubleSide }));
  bcn.m.renderOrder = 4;
  const gateM = mergeM((QSTAT.gateBoxes || []).map(([w, h, d, x, y, z, hex]) => (_c.setHex(hex), paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), _c.r, _c.g, _c.b))), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85, metalness: .05, transparent: true, opacity: .92 }));
  gateM.m.name = QI[12]; root.add(bcn.m, gateM.m); scene.add(root);

  const hudEl = mkEl('div', { id: QI[0], className: 'glass', innerHTML: Q.hudHtml }, D.body);
  const modalEl = mkEl('div', { id: QI[1], innerHTML: Q.modalHtml }, D.body);
  const [hTitle, hDist] = hudEl.querySelector(QI[2]).children, hBody = hudEl.querySelector(QI[3]), hActs = hudEl.querySelector(QI[4]);
  const statsEl = modalEl.querySelector(QI[5]), bodyEl = modalEl.querySelector(QI[6]), tabBtns = [...modalEl.querySelectorAll(QI[7])];
  // 화면 읽기: J 창은 이름 있는 대화 상자(제목 h2), 열면 지금 탭에 초점, Tab 은 창 안에서 돌고, 닫으면 앞 초점으로(journey 접근성)
  { const h2 = modalEl.querySelector?.('h2'); if (h2) { h2.id ||= 'quest-title'; modalEl.setAttribute?.('aria-labelledby', h2.id); } modalEl.setAttribute?.('role', 'dialog'); modalEl.setAttribute?.('aria-modal', 'true'); }
  let qReturn = null, qcN = 0;
  modalEl.addEventListener?.('keydown', e => {
    if (e.key !== 'Tab' || !open) return;
    const f = [...(modalEl.querySelectorAll?.('button,[href],textarea,input') || [])].filter(x => x.offsetParent !== null); if (!f.length) return;
    const i = f.indexOf(D.activeElement), n = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i < 0 || i === f.length - 1 ? 0 : i + 1);
    e.preventDefault?.(); f[n].focus?.();
  });
  // 전국 도시 도장 탭(public/journey): 지방 도시 도착,발견 도장 목록. 처음 열 때 journey 모듈을 받음(서울 밖에서 이미 받았으면 같은 것)
  const CTAB = 'cities', cityTab = tabBtns[0] && mkEl('button', { type: 'button', textContent: '🧭 전국 도시 도장' }, tabBtns[0].parentNode);
  if (cityTab) { cityTab.dataset.qtab = CTAB; tabBtns.push(cityTab); }
  // 여정 안내 탭(public/journey/guide-core.js): 지역 놀이마다 짧은 설명과 키, 숫자는 각 놀이 데이터에서(모듈이 옛 판이면 탭 내용 없음)
  const GTAB = 'guide', guideTab = cityTab && mkEl('button', { type: 'button', textContent: '📖 여정 안내' }, cityTab.parentNode);
  if (guideTab) { guideTab.dataset.qtab = GTAB; tabBtns.push(guideTab); }
  // 수집 지도 탭(public/journey/progress-map-core.js): 시도마다 모은 것을 칠한 도식 지도, 시도를 누르면 그곳 목록(모듈이 옛 판이면 탭 내용 없음)
  const MTAB = 'map', mapTab = guideTab && mkEl('button', { type: 'button', textContent: '🗺️ 수집 지도' }, guideTab.parentNode);
  if (mapTab) { mapTab.dataset.qtab = MTAB; tabBtns.push(mapTab); }
  let mapSel = -1, mapFocus = -1;
  let cityP = null, cityTok = 0;
  const cityStat = mkEl('div', { className: 'qstats' }, statsEl.parentNode); // 도시 도장 수(journey 모듈을 받은 뒤에만, 25구 통계 줄과 따로라 그 줄 번역 그대로)
  const cityMod = () => (cityP ||= Promise.resolve(window.__game?.loadCities?.()).then(c => c || import(new URL('../journey/city-discovery.js', import.meta.url).href).then(m => m.createCityDiscovery({ toast: onToast, toXZ, teleport, G: window.__game, reward: (xp, won) => (reward(xp, won), upHud(true)) }))));

  let open = false, tab = QI[22], actM = null, tmOn = false, elap = 0, chkT = 0, hudT = 0, hSig = '', hActM = '';
  const upMark = () => {
    if (!actM) { bcn.m.visible = gateM.m.visible = false; return; }
    const gy = heightAt(actM.x, actM.z); bcn.m.visible = true; bcn.m.position.set(actM.x, gy, actM.z);
    gateM.m.visible = actM.kind === QI[13] && !actM.hasHeroModel; if (gateM.m.visible) gateM.m.position.set(actM.x, gy, actM.z);
  };
  const doneM = (xp, won, msg, hud) => { reward(xp, won); onToast?.(msg); actM = null; upMark(); if (hud) { upHud(true); if (open) renderModal(); } };

  function upHud(force = false) {
    if (!actM) { hudEl.style.display = 'none'; hSig = ''; return; }
    const m = actM, dx = m.x - P.x, dz = m.z - P.z, d = Mr(Mh(dx, dz));
    const sig = `${m.kind}|${m.phase}|${d >> 2}|${m.stopsHit || 0}|${Mr(m.busDist || 0)}`;
    if (!force && sig === hSig) return; hSig = sig;
    const dir = Q.dirs[Mr(((Mat(dx, -dz) * 180 / PI) + 360) % 360 / 45) % 8], dist = d < 1e3 ? `${d}m` : `${(d / 1e3).toFixed(1)}km`;
    const ab = (a, l) => fmt(Q.actBtn, { a, l }), pk = m.phase === QI[18], fa = m.fare?.toLocaleString();
    let btns = ab('go', QB.go);
    const desc = {
      [QI[15]]: () => fmt(pk ? QH.taxiPickup : QH.taxiDrop, { from: m.fromName, to: m.toName, dir, dist, fare: fa }),
      [QI[14]]: () => fmt(pk ? QH.delPickup : QH.delDrop, { shop: m.shopName, to: m.toName, dir, dist, fare: fa }),
      [QI[16]]: () => fmt(QH.busDesc, { r: traffic?.riding ? fmt(QH.busRide, { line: traffic.riding.showNo ?? traffic.riding.lineNo }) : fleet?.currentId === QI[25] ? QH.busShuttle : QH.busHint, hit: m.stopsHit, t: m.targetName, dir, dist }),
      [QI[17]]: () => (btns += ab('snap', QB.snap), fmt(QH.photo, { t: m.targetName, dir, dist })),
      [QI[13]]: () => (btns += ab('tm', tmOn ? QB.tmOn : QB.tmOff), fmt(QH.tm, { t: m.targetName, dir, dist })),
    }[m.kind]?.() || '';
    btns += ab('cancel', QB.cancel); hudEl.style.display = 'block'; hTitle.textContent = m.title; hDist.textContent = dist; hBody.innerHTML = desc;
    if (hActM !== btns) hActs.innerHTML = hActM = btns;
  }

  hudEl.onclick = e => {
    const a = e.target?.dataset?.qact; if (!a || !actM) return;
    if (a === 'go') { teleport(actM.x + 12, actM.z + 12); onToast?.(fmt(QT.go, { t: actM.targetName })); }
    else if (a === 'snap') capturePhoto(); else if (a === 'tm') toggleTimeMachineEra();
    else if (a === 'cancel') { actM = null; upMark(); upHud(true); onToast?.(QT.cancel); }
    e.target.blur?.();
  };

  // 6차: 새 자치구 발견 보상은 그 구의 구 카드 한 장에 (public/gov/gov.js district), 카드가 못 뜨면 알림 줄로
  function visitDistrictAt(x, z) {
    const zc = zones?.activeAt?.(x, z);
    let f = zc?.gu ? dists.find(d => d.code === Q.zoneGu[zc.id] || d.en.toLowerCase().startsWith(zc.gu)) : null;
    if (!f) { const det = Dist.detectSeoulDistrict(O.lat - z / O.kz, O.lon + x / O.kx); if (det) f = dists.find(d => d.code === det.code) || null; }
    if (f && !state.visited[f.code]) { state.visited[f.code] = Date.now(); reward(150, 0); /* 탐험 보상은 신의 경험치만: 깃든 시민의 지갑에 돈이 생기지 않게 (7차 비평) */ if (!window.__game?.governance?.district?.(f.name, `🗺️ 새 구 발견 (+150 XP, ${nK(state.visited)}/25)`, fmt(QT.district, { n: f.name, c: nK(state.visited) }))) onToast?.(fmt(QT.district, { n: f.name, c: nK(state.visited) })); if (open && tab === QI[20]) renderModal(); }
    return f;
  }

  const pool = (manifest.places || []).filter(p => p.x >= gr.x0 + 80 && p.x <= x1 - 80 && p.z >= gr.z0 + 80 && p.z <= z1 - 80);
  const pkA = a => a[Mf(Mrnd() * Mx(1, a.length))];
  const pickPair = (mn = 480, mx = 2400) => {
    if (pool.length < 2) return [{ name: QF.p1, x: P.x + 120, z: P.z + 80 }, { name: QF.p2, x: P.x - 520, z: P.z - 340 }];
    const i0 = Mf(Mrnd() * pool.length), a = pool[i0]; let b = pool[(i0 + 1) % pool.length], bd = Infinity;
    for (const p of pool) if (p !== a) { const d = Mh(p.x - a.x, p.z - a.z); if (d >= mn && d <= mx && Ma(d - 950) < bd) { bd = Ma(d - 950); b = p; } }
    return [a, b];
  };
  const activate = (m, msg) => { actM = m; upMark(); upHud(true); if (open) toggle(false); if (msg) onToast?.(msg); return actM; };

  async function startJob(kind) {
    if (kind === QI[15]) {
      const [a, b] = pickPair(500, 2200);
      return activate({ kind, phase: QI[18], title: QTI.taxi, fromName: a.name, toName: b.name, targetName: a.name, x: a.x, z: a.z, toX: b.x, toZ: b.z, fare: 4800 + Mr(Mh(b.x - a.x, b.z - a.z) * 1.4) }, fmt(QT.taxiStart, { from: a.name, to: b.name }));
    }
    if (kind === QI[14]) {
      const tx = Mf(P.x / 500), tz = Mf(P.z / 500); let shop = null;
      for (let dx = -1; dx <= 1 && !shop; dx++) for (let dz = -1; dz <= 1 && !shop; dz++) {
        const meta = manifest.chunks?.[`${tx + dx},${tz + dz}`]; if (!meta?.sFile) continue;
        try { const rows = await fetch(assetUrl('chunks/' + meta.sFile)).then(r => (r.ok ? r.json() : null)); if (rows?.length) { const s = pkA(rows); shop = { name: s[4] || QF.shop, x: s[0], z: s[1] }; } } catch {}
      }
      if (!shop) { const p = pkA(pool); shop = p ? { name: p.name + Q.shopSfx, x: p.x, z: p.z } : { name: QF.shopArea, x: P.x + 80, z: P.z + 60 }; }
      const nm = (manifest.namedBuildings || []).filter(b => { const d = Mh(b[0] - shop.x, b[1] - shop.z); return d >= 380 && d <= 1600; }), db = pkA(nm);
      const dst = db ? { name: db[3], x: db[0], z: db[1] } : pkA(pool) || { name: QF.p1, x: shop.x + 420, z: shop.z + 240 };
      return activate({ kind, phase: QI[18], title: QTI.delivery, shopName: shop.name, toName: dst.name, targetName: shop.name, x: shop.x, z: shop.z, toX: dst.x, toZ: dst.z, fare: 4200 + Mr(Mh(dst.x - shop.x, dst.z - shop.z) * 1.1), startedAt: performance.now() }, fmt(QT.delStart, { shop: shop.name, to: dst.name }));
    }
    if (kind === QI[16]) {
      const stops = traffic?.graph?.busStops || []; let sA = stops[0], sB = stops[Mn(1, stops.length - 1)];
      if (stops.length >= 2) {
        let bd = Infinity; for (const s of stops) { const d = Mh(s.x - P.x, s.z - P.z); if (d < bd) { bd = d; sA = s; } }
        sB = stops.find(s => s !== sA && Mh(s.x - sA.x, s.z - sA.z) > 260) || sA;
      } else { const [a, b] = pickPair(400, 1400); sA = { name: a.name + Q.stopSfx, x: a.x, z: a.z }; sB = { name: b.name + Q.stopSfx, x: b.x, z: b.z }; }
      return activate({ kind, phase: 'stop1', title: QTI.bus, stopsHit: 0, busDist: 0, lastX: P.x, lastZ: P.z, targetName: sA.name, x: sA.x, z: sA.z, nextStop: sB }, QT.busStart);
    }
    return actM;
  }

  const startPhoto = id => { const s = photos.find(p => p.id === id) || photos[0]; return activate({ kind: QI[17], phase: 'snap', id: s.id, title: QTI.photo, targetName: s.name, x: s.x, z: s.z }, fmt(QT.photoStart, { n: s.name })); };
  function capturePhoto() {
    if (actM?.kind !== QI[17]) return false;
    const d = Mh(P.x - actM.x, P.z - actM.z); if (d > 140) { onToast?.(fmt(QT.photoFar, { d: Mr(d) })); return false; }
    try { renderNow?.(); const th = renderer?.domElement?.toDataURL('image/jpeg', .58); if (th) thumbs.set(actM.id, th); } catch {}
    const f = !state.photos[actM.id], xp = f ? 250 : 60; state.photos[actM.id] = { name: actM.targetName, takenAt: Date.now() };
    doneM(xp, f ? 2e3 : 500, fmt(QT.photoOk, { t: actM.targetName, xp }), 1); return true;
  }
  function toggleTimeMachineEra(force) {
    tmOn = force != null ? !!force : !tmOn; D.body.classList.toggle(QI[10], tmOn); env?.applyTod?.(tmOn ? 1 : 0);
    onToast?.(tmOn ? QT.tmOn : QT.tmOff); upHud(true); if (open) renderModal(); return tmOn;
  }
  const startTimeMachine = id => { const g = gates.find(x => x.id === id) || gates[0]; if (!tmOn) toggleTimeMachineEra(true); return activate({ kind: QI[13], phase: 'inspect', id: g.id, landmarkId: g.landmarkId, title: QTI.timemachine, targetName: g.name, x: g.x, z: g.z, hasHeroModel: g.hasHeroModel }, fmt(QT.tmStart, { n: g.name })); };

  function update(dt) {
    elap += dt;
    if (bcn.m.visible) { const gy = heightAt(bcn.m.position.x, bcn.m.position.z); bcn.m.rotation.y += dt * 1.8; bcn.m.position.y = gy + .15 + Ms(elap * 3) * .35; if (gateM.m.visible) gateM.m.position.y = gy; }
    if ((chkT += dt) >= .45) { chkT = 0; visitDistrictAt(P.x, P.z); }
    if (!actM || (hudT += dt) < .22) return; hudT = 0;
    const m = actM, d = Mh(m.x - P.x, m.z - P.z);
    if (m.kind === QI[15] || m.kind === QI[14]) {
      const isT = m.kind === QI[15];
      if (m.phase === QI[18] && d <= (isT ? 26 : 24)) { m.phase = QI[19]; m.targetName = m.toName; m.x = m.toX; m.z = m.toZ; upMark(); onToast?.(fmt(isT ? QT.taxiPick : QT.delPick, { to: m.toName })); }
      else if (m.phase === QI[19] && d <= 26) {
        const xp = isT ? 200 + (st.mode === QI[26] ? 80 : 0) : 180 + (performance.now() - m.startedAt < 9e4 ? 60 : 0);
        state.jobsDone[m.kind] = (state.jobsDone[m.kind] || 0) + 1;
        doneM(xp, m.fare, fmt(isT ? QT.taxiDone : QT.delDone, { fare: m.fare.toLocaleString(), xp }));
      }
    } else if (m.kind === QI[16]) {
      if (traffic?.riding || (st.mode === QI[26] && fleet?.currentId === QI[25])) m.busDist += Mh(P.x - m.lastX, P.z - m.lastZ);
      m.lastX = P.x; m.lastZ = P.z;
      if (d <= 45 && ++m.stopsHit === 1 && m.nextStop) { m.x = m.nextStop.x; m.z = m.nextStop.z; m.targetName = m.nextStop.name; upMark(); onToast?.(fmt(QT.busStop1, { t: m.targetName })); }
      if (m.stopsHit >= 2 || m.busDist >= 160) { state.jobsDone.bus = (state.jobsDone.bus || 0) + 1; doneM(220, 3e3, QT.busDone); }
    } else if (m.kind === QI[13] && d <= 45) {
      const f = !state.gates[m.id], xp = f ? 300 : 50; state.gates[m.id] = Date.now();
      doneM(xp, f ? 2500 : 300, fmt(QT.tmDone, { t: m.targetName, xp, c: nK(state.gates) }));
    }
    upHud();
  }

  function addCard(done, t, s, btns, e = '') {
    const c = mkEl('div', { className: QI[23] + (done ? ' done' : ''), innerHTML: fmt(Q.cardTpl, { t, s, e, b: btns.map(([l], i) => `<button type=button data-i=${i}>${l}</button>`).join('') }) }, bodyEl);
    c.querySelectorAll('button').forEach((el, i) => { el.onclick = btns[i][1]; });
    // 같은 이름 단추(지도에 표시 등)가 여러 카드에 있으므로 단추마다 카드 제목을 설명으로 이어 줌
    const tb = c.querySelector?.('b'); if (tb) { tb.id = `qcard-t${++qcN}`; c.querySelectorAll('button').forEach(el => el.setAttribute?.('aria-describedby', tb.id)); }
  }
  function renderModal() {
    const { roofs, titles, hopBest, tankN } = getRoofProgress();
    statsEl.textContent = fmt(Q.statsTpl, { lv: 1 + Mf(Msq(state.xp / 80)), xp: state.xp.toLocaleString(), won: state.won.toLocaleString(), v: nK(state.visited), r: nK(roofs), h: hopBest > 1 ? fmt(Q.comboTpl, { h: hopBest }) : '', t: tankN ? fmt(Q.tankTpl, { t: tankN }) : '', p: nK(state.photos), pn: photos.length, g: nK(state.gates) });
    const cs = window.__game?.cities?.summary(); cityStat.textContent = cs?.cities ? `🧭 도착 도장 ${cs.cities}/${cs.total}, 완성 ${cs.complete}` : '';
    tabBtns.forEach(b => b.classList.toggle(QI[27], b.dataset.qtab === tab)); bodyEl.replaceChildren();
    if (tab === QI[22]) for (const [id, t, desc, btn] of QSTAT.jobs || []) addCard(0, fmt(Q.jobDone, { t, n: state.jobsDone[id] || 0 }), desc, [[btn, () => startJob(id)]]);
    else if (tab === QI[20]) for (const d of dists) {
      const g = !!state.visited[d.code], tag = d.status === 'enriched' ? QC.enriched : d.lm ? QC.spec + d.lm : QC.ready;
      addCard(g, `${g ? '✅' : '⬜'} ${d.name} (${d.en})`, tag + (roofs[d.name] ? fmt(QC.roofDone, { h: roofs[d.name] }) : QC.roofNone) + (titles[d.name] ? ' 👑' : ''), [[QB.go, async () => { toggle(false); await teleport(d.tx, d.tz); visitDistrictAt(d.tx, d.tz); onToast?.(fmt(Q.warpToast, { n: d.name, l: d.lm ? ', ' + d.lm : '' })); }]]);
    } else if (tab === QI[21]) for (const p of photos) {
      const g = !!state.photos[p.id], th = thumbs.get(p.id);
      addCard(g, `${g ? '📸' : '⬜'} ${p.name}`, `${p.gu}, ${p.tip}`, [[QB.go, async () => { startPhoto(p.id); await teleport(p.x + 18, p.z + 18); }], [QB.mis, () => startPhoto(p.id)]], th ? `<img class="${QI[24]}" src="${th}" alt="${p.name}" />` : '');
    } else if (tab === CTAB) {
      const tok = ++cityTok;
      cityMod().then(cd => {
        if (tok !== cityTok || tab !== CTAB || !open) return;
        const sm = cd.summary();
        // 전국 여행 요약(도장 수, 도시 사이 이동 거리 추정)과 공유 문구 복사: 모듈이 옛 판이면 없음
        // 여행 업적: 놀이마다 배지와 막대, 가장 가까운 다음 추천(지도 표시, 가기)
        // 오늘의 도시: 지금 도시(서울이면 가장 가까운 도시)의 날씨,장날,축제,야시장,맛
        if (cd.todayCard) { const v = cd.todayCard(P.x, P.z); if (v) addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        if (cd.achieveCard) { const v = cd.achieveCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        // 여행 돌아보기: 도장 50개면 열리는 한 장 요약
        if (cd.reviewCard) { const v = cd.reviewCard(); addCard(v.got, v.title, v.desc, []); }
        if (cd.summaryCard) { const j = cd.summaryCard(); addCard(j.got, j.title, j.desc, [['📋 공유 문구 복사', () => cd.copyShare()]]); }
        // 기념품 상자(도시 첫 도장 때 그 고장 기념품)
        if (cd.souvenirCard) { const v = cd.souvenirCard(); addCard(v.got, v.title, v.desc, []); }
        // 친구 엽서: 게임 주마다 다른 광역시 친구가 권한 명소, 버튼은 그 명소로 순간이동
        if (cd.mailCard) { const v = cd.mailCard(); addCard(v.got, v.title, v.desc, v.go ? [['✉️ 엽서 명소로', () => { toggle(false); v.go(); }]] : []); }
        // 광역시 기념품 선반: 광역시마다 도장 5개면 선반에 하나
        if (cd.shelfCard) { const v = cd.shelfCard(); addCard(v.got, v.title, v.desc, []); }
        // 동네 영웅: 광역시마다 지어낸 동네 사람의 부탁 세 가지
        // 야시장 밤참 길: 주말 밤 노점 4곳
        // 날씨 도장: 광역시에서 눈,비 속을 1분
        if (cd.wxCard) { const v = cd.wxCard(); addCard(v.got, v.title, v.desc, []); }
        if (cd.bitesCard) { const v = cd.bitesCard(); addCard(v.got, v.title, v.desc, v.go ? [['🏮 야시장으로', () => { toggle(false); v.go(); }]] : []); }
        // 야시장 간식 도장: 19시 뒤 열린 야시장 안을 걷다 가끔 찾는 간식 노점
        if (cd.findsCard) { const v = cd.findsCard(); addCard(v.got, v.title, v.desc, v.go ? [['🍢 야시장으로', () => { toggle(false); v.go(); }]] : []); }
        // 물수제비: 물가에서 Shift+K 두 번, 자리마다 최고 기록
        if (cd.skipCard) { const v = cd.skipCard(); addCard(v.got, v.title, v.desc, []); }
        // 고양이 도감: 지방 도시 골목의 길고양이와 친해진 털 무늬
        if (cd.catsCard) { const v = cd.catsCard(); addCard(v.got, v.title, v.desc, []); }
        // 시장 심부름: 광역시 전통시장 가게 주인의 작은 배달
        if (cd.errandCard) { const v = cd.errandCard(); addCard(v.got, v.title, v.desc, []); }
        // 제기차기: 지방 도시 명소,공원에서 한 판, 도시마다 최고 기록
        if (cd.jegiCard) { const v = cd.jegiCard(); addCard(v.got, v.title, v.desc, []); }
        // 광장 비둘기: 낮에 가만히 서 있으면 곁으로 오는 비둘기, 도시마다
        if (cd.pigeonCard) { const v = cd.pigeonCard(); addCard(v.got, v.title, v.desc, []); }
        // 연날리기: 낮에 바닷가,강변,언덕 위 공원에서 60초 버티기, 도시마다
        if (cd.kiteCard) { const v = cd.kiteCard(); addCard(v.got, v.title, v.desc, []); }
        // 물고기 도감: 지방 도시 물가 낚시, 처음 잡은 고기마다
        if (cd.fishCard) { const v = cd.fishCard(); addCard(v.got, v.title, v.desc, []); }
        // 거리 공연: 저녁 버스커의 한 곡을 끝까지, 도시마다
        if (cd.buskCard) { const v = cd.buskCard(); addCard(v.got, v.title, v.desc, []); }
        // 소풍 보물찾기: 그날의 소풍 자리에서 돌 밑 쪽지 5장, 도시마다
        if (cd.picnicCard) { const v = cd.picnicCard(); addCard(v.got, v.title, v.desc, []); }
        // 눈사람: 지방 도시에 눈 올 때 굴려 만들기, 도시마다
        if (cd.snowCard) { const v = cd.snowCard(); addCard(v.got, v.title, v.desc, []); }
        // 밤바다 작은 불꽃 쇼: 밤 15분마다 90초, 자리마다 끝까지 보기
        if (cd.fireCard) { const v = cd.fireCard(); addCard(v.got, v.title, v.desc, []); }
        // 돌탑 쌓기: 지방 도시 숲,공원,바위 땅, 도시마다 가장 높은 탑
        if (cd.stoneCard) { const v = cd.stoneCard(); addCard(v.got, v.title, v.desc, []); }
        // 물웅덩이 첨벙: 비 오는 지방 도시, 도시마다 첨벙 10번
        if (cd.puddleCard) { const v = cd.puddleCard(); addCard(v.got, v.title, v.desc, []); }
        if (cd.heroCard) { const v = cd.heroCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.go ? [['🦸 다음 부탁 자리로', () => { toggle(false); v.go(); }]] : []); }
        addCard(sm.cities > 0, `🧭 도착 도장 ${sm.cities}/${sm.total}, 완성 ${sm.complete}`, '서울 밖 도시에 들어서면 이름 배너와 첫 도착 도장, 도시 안 명소,역 근처(200~350m)에 가면 발견 도장. / 검색으로 해운대, 경주 첨성대 등', []);
        // 광역시 맛 지도(시장,먹거리 골목) 카드: 도시 카드보다 먼저, 모듈이 옛 판이면 없음
        // 오일장: 오늘 장 서는 곳과 가장 가까운 장으로
        // 지역 축제 달력: 지금 기간인 곳과 '지금 축제로'
        // 지역 교통 패스: 광역시 버스 승차 도장
        // 도시 퀴즈 기록(꺼 두었으면 다시 켜기)
        // 정상 전망: 높은 곳에서 직접 둘러보기 도장
        // 시티 투어 버스: 도시를 골라 출발하면 미니맵 고리와 다음 정류장 목적지
        if (cd.tourCard) { const v = cd.tourCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        // 역 수집가: 지방 도시철도 역 출입구에 걸어서 들러 노선 배지
        // 해돋이, 해넘이 도장: 바닷가에서 시간대를 맞추고 해 쪽을 바라보기
        // 숨은 명소 핀: 광역시마다 지나치기 쉬운 것
        // 주간 지역 도전: 실제 한 주마다 과제 3개
        // 여정 저장 코드: 다른 브라우저로 옮기기(복사, 붙여 넣기)
        // 여정 알림 정도: 모두, 조용히(도장만), 끔
        if (cd.toastCard) { const v = cd.toastCard(); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        if (cd.saveCard) { const v = cd.saveCard(); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        if (cd.weekCard) { const v = cd.weekCard(); addCard(v.got, v.title, v.desc, v.btns); }
        // 엽서 앨범: 지방 사진 명소 구도와 저장한 엽서
        if (cd.albumCard) { const v = cd.albumCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        // 맛보기 기록: 맛 지도 장소에서 Shift+T 로 맛본 그 고장 요리
        if (cd.tasteCard) { const v = cd.tasteCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        if (cd.legendCard) { const v = cd.legendCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        if (cd.sunCard) { const v = cd.sunCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        if (cd.metroCard) { const v = cd.metroCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        if (cd.viewCard) { const v = cd.viewCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.go ? [['🏔️ 다음 전망 지점으로', () => { toggle(false); v.go(); }]] : []); }
        if (cd.quizCard) { const v = cd.quizCard(); addCard(v.got, v.title, v.desc, v.btns); }
        if (cd.passCard) { const v = cd.passCard(); addCard(v.got, v.title, v.desc, []); }
        if (cd.festCard) { const f = cd.festCard(P.x, P.z); addCard(f.got, f.title, f.desc, f.go ? [['🎉 지금 축제로', () => { toggle(false); f.go(); }]] : []); }
        if (cd.marketCard) { const m = cd.marketCard(P.x, P.z); addCard(m.got, m.title, m.desc + (m.haggle || ''), m.go ? [['🧺 가장 가까운 장으로', () => { toggle(false); m.go(); }]] : []); }
        // 광역시 기차 순례: 하루 안에 기차로 광역시 5곳, 오늘 진행과 다음 기차
        if (cd.hopperCard) { const v = cd.hopperCard(P.x, P.z); addCard(v.got, v.title, v.desc, v.btns.map(([b, f]) => [b, () => { toggle(false); f(); }])); }
        // 철도 여행자(KTX,SRT 역 도장): 노선마다, '다음 역으로'는 그 노선의 가장 가까운 미도장 역으로
        for (const c of cd.railCards?.(P.x, P.z) || []) addCard(c.got, c.title, c.desc, c.go ? [['🚄 다음 역으로', () => { toggle(false); c.go(); }]] : []);
        for (const c of cd.photoCards?.(P.x, P.z) || []) addCard(c.got, c.title, c.desc, c.go ? [['📸 다음 명소로', () => { toggle(false); c.go(); }]] : []);
        for (const c of cd.foodCards?.(P.x, P.z) || []) addCard(c.got, c.title, c.desc, c.here ? [['🧭 다음 발견 표시', () => { toggle(false); cd.mark(P.x, P.z); }]] : [[QB.go, () => { toggle(false); c.go(); }]], `<small>${c.blurb}</small>`);
        for (const c of cd.cards(P.x, P.z)) addCard(c.got, c.title, c.desc, c.here ? [['🧭 다음 발견 표시', () => { toggle(false); cd.mark(P.x, P.z); }]] : [[QB.go, () => { toggle(false); c.go(); }]]);
      }).catch(() => {});
    } else if (tab === GTAB) {
      const tok = ++cityTok;
      cityMod().then(cd => {
        if (tok !== cityTok || tab !== GTAB || !open) return;
        for (const g of cd.guide?.() || []) addCard(0, g.title, g.desc, []);
      }).catch(() => {});
    } else if (tab === MTAB) {
      const tok = ++cityTok;
      cityMod().then(cd => {
        if (tok !== cityTok || tab !== MTAB || !open || !cd.mapView) return;
        // 같은 시도를 다시 고르면 닫힘. 다시 그린 뒤 고른 단추에 초점(키보드로 이어 고르기)
        const v = cd.mapView(mapSel), bs = v.provs.filter(p => p.n);
        const pick = k => { mapSel = mapSel === k ? -1 : k; mapFocus = bs.findIndex(p => p.k === k); renderModal(); };
        addCard(v.got, v.title, v.desc, bs.map(p => [p.label, () => pick(p.k)]));
        bodyEl.querySelectorAll?.('.jmap [data-prov]').forEach(el => { el.onclick = () => pick(+el.dataset.prov); });
        if (v.detail) addCard(v.detail.got, v.detail.title, v.detail.desc, []);
        if (mapFocus >= 0) { bodyEl.querySelector?.(`button[data-i="${mapFocus}"]`)?.focus?.(); mapFocus = -1; }
      }).catch(() => {});
    } else if (tab === QI[13]) {
      addCard(tmOn, Q.era.title, Q.era.desc, [[tmOn ? QB.eraOn : QB.eraOff, () => toggleTimeMachineEra()]]);
      for (const g of gates) addCard(!!state.gates[g.id], `${state.gates[g.id] ? '🏯' : '⬜'} ${g.name}`, `${g.gu}, ${g.desc}`, [[QB.warp, async () => { startTimeMachine(g.id); await teleport(g.x + 18, g.z + 24); }]]);
    }
  }
  const toggle = force => {
    const was = open; open = force != null ? !!force : !open; modalEl.style.display = open ? 'flex' : 'none';
    if (open) { D.pointerLockElement && D.exitPointerLock(); renderModal(); if (!was) { qReturn = D.activeElement; (tabBtns.find(b => b.dataset.qtab === tab) || tabBtns[0])?.focus?.(); } }
    else if (was) { try { qReturn?.focus?.(); if (D.activeElement && D.activeElement !== D.body && modalEl.contains?.(D.activeElement)) D.activeElement.blur?.(); } catch {} qReturn = null; }
    return open;
  };

  tabBtns.forEach(b => { b.onclick = () => { tab = b.dataset.qtab; renderModal(); }; });
  modalEl.querySelector(QI[8]).onclick = () => toggle(false); modalEl.onclick = e => { if (e.target === modalEl) toggle(false); };
  const qb = D.getElementById(QI[9]); if (qb) qb.onclick = () => { toggle(); qb.blur(); };
  visitDistrictAt(st.pos.x, st.pos.z);

  return {
    get open() { return open; }, get activeMission() { return actM; }, get timeMachineOn() { return tmOn; },
    // 번들 밖 다른 모듈(public/journey 지방 도시 도장)이 주는 XP,원
    addXp: (xp, won = 0) => xp > 0 && won >= 0 && (reward(xp, won), upHud(true), open && renderModal(), true),
    state, toggle, startJob, addWon: w => state.won + w >= 0 && (state.won += w, save(), upHud(true), true), startPhoto, capturePhoto, startTimeMachine, toggleTimeMachineEra, visitDistrictAt, update,
    onTeleport: pos => { visitDistrictAt(pos.x, pos.z); upMark(); upHud(true); },
    stats: () => ({ xp: state.xp, won: state.won, visitedDistricts: nK(state.visited), photosTaken: nK(state.photos), gatesVisited: nK(state.gates), jobsDone: { ...state.jobsDone }, activeKind: actM?.kind || null, timeMachineOn: tmOn }),
    dispose: () => { D.body.classList.remove(QI[10]); scene.remove(root); [bcn.g, bcn.mat, gateM.g, gateM.mat].forEach(o => o.dispose()); hudEl.remove(); modalEl.remove(); },
  };
}
