import { hypot } from '../lib/hyp.js';
import { hoursFor, isOpenAt, LUNCH, lunchOf } from '../lib/shop-hours.js';
// E 키 도시 상호작용 (편의점,카페,식당,ATM,약국, 벤치,공중전화,음수대,운동기구,한강 라면, 지하철 개찰구, 버스 대기 승차, 따릉이, 택시, 보행자 버튼)
// Vite 번들 밖 모듈: 처음 걸을 때 한 번 받습니다. three.js를 쓰지 않고 장면의 기존 메시(InstancedMesh 행렬, 간판 signInfo)와 교통 데이터만 읽습니다.
// 표,문구,가격은 data/city-interact.json (가격은 대표 예시값, 실제 가게 가격 아님). 다른 모듈은 register({ near(x, z) }) 로 후보를 더할 수 있습니다.
export async function createCityInteract(g) {
  const D = document, J = await fetch(new URL('data/city-interact.json', D.baseURI)).then(r => r.json()), T = J.t;
  const fmt = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? ''), won = n => n.toLocaleString() + '원';
  const el = (tag, cls, txt, par) => { const e = D.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; par?.appendChild(e); return e; };
  D.head.appendChild(Object.assign(D.createElement('link'), { rel: 'stylesheet', href: new URL('interact/city-interact.css', D.baseURI).href }));

  const prompt = el('button', 'ci-prompt', null, D.body), panel = el('div', 'ci-panel', null, D.body);
  prompt.onclick = () => use();
  panel.onclick = e => { if (e.target === panel) close(); };
  const shopRe = J.shop.map(([k, re, icon, verb]) => [k, re && new RegExp(re, 'i'), icon, verb]);
  const providers = [], st = g.st;
  let held = null, ramen = null, basket = [], liftBack = null, cur = null, scanT = 0, open = false, waitBus = null, crossL = null, boostT = 0, seatAt = null;

  // 돈: 퀘스트 지갑(J 패널의 won) 하나만 씁니다. addWon이 있으면 그걸로 결제합니다.
  const balance = q => q.stats?.().won ?? 0;
  const pay = async (n, okMsg) => {
    const q = await g.quests();
    // 지갑(addWon, 휴대폰 결제와 공용)이 아직 없으면 무료로 둡니다
    if (q.addWon && (balance(q) < n || q.addWon(-n) === false)) { g.toast(fmt(T.poor, { n: n.toLocaleString() })); return false; }
    sfx(n === J.fare.subway || n === J.fare.bus || n === J.fare.busNight || n === J.fare.early.subway || n === J.fare.early.bus ? 'tap' : 'pay');
    if (okMsg) g.toast(okMsg);
    return true;
  };

  // 장면 소품(InstancedMesh, rooftop-props) 중 상호작용 가능한 슬롯
  // 이름으로 장면을 매번 뒤지지 않게 찾은 메시를 기억한다(장면에서 빠지면 다시, 못 찾으면 30번에 한 번 다시)
  const objC = new Map();
  const objNamed = n => {
    let c = objC.get(n);
    if (!c || (c.m ? !c.m.parent : ++c.miss > 30)) objC.set(n, c = { m: g.scene.getObjectByName(n), miss: 0 });
    return c.m;
  };
  const slotNear = (x, z, out) => {
    for (const [name, kind, r, ox, oz, label, icon] of J.slots) {
      const m = objNamed(name);
      if (!m?.visible || !m.count) continue;
      const a = m.instanceMatrix.array;
      for (let i = 0; i < m.count; i++) {
        const o = i * 16, px = a[o + 12], pz = a[o + 14], d = hypot(px - x, pz - z);
        if (d > r + 1.5) continue;
        // 로컬 (ox, oz)를 월드로: 행렬 첫 열 = 로컬 x축, 셋째 열 = 로컬 z축 (회전만, 스케일 1 가정)
        const wx = px + a[o] * ox + a[o + 8] * oz, wz = pz + a[o + 2] * ox + a[o + 10] * oz;
        out.push({ kind, x: wx, z: wz, y: a[o + 13], yaw: Math.atan2(a[o + 8], a[o + 10]), d: hypot(wx - x, wz - z), r, label, icon });
      }
    }
  };
  // 실제 상호 간판(signs.js userData.signInfo = [[x, z, yBottom, name, cat], ...])
  const shopNear = (x, z, out, drive) => {
    for (const grp of g.streamer.root?.children || []) for (const o of grp.children) {
      const info = o.userData.signInfo;
      if (!info) continue;
      for (const s of info) {
        const d = hypot(s[0] - x, s[1] - z);
        if (d > (drive ? 14 : 5) || s[2] > g.st.pos.y + 7) continue;
        const [kind, re, icon, verb] = shopRe.find(([, re]) => !re || re.test(s[3]));
        if (drive && !J.drive.includes(kind)) continue;
        const k = re || s[4] === 0 ? kind : 'info';
        out.push({ kind: 'shop', sk: k, x: s[0], z: s[1], d, r: drive ? 14 : 5, name: s[3], cat: s[4], icon: k === 'info' ? '🏬' : icon, label: s[3] + ' ' + (k === 'info' ? T.info : verb) });
      }
    }
  };
  // 정류장,신호는 서울 전체(수천 개)라 64m 칸 격자로 둘레 3x3 칸만 본다. 목록 길이가 바뀌면(전국 교통이 신호를 더함) 다시 만든다.
  const gridC = {};
  const near64 = (A, k, x, z, xz) => {
    if (!A?.length) return [];
    let c = gridC[k];
    if (!c || c.A !== A || c.n !== A.length) {
      c = gridC[k] = { A, n: A.length, m: new Map() };
      for (const a of A) { const [ax, az] = xz(a), key = Math.floor(ax / 64) * 65536 + Math.floor(az / 64), l = c.m.get(key); l ? l.push(a) : c.m.set(key, [a]); }
    }
    const out = [], gx = Math.floor(x / 64), gz = Math.floor(z / 64);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = c.m.get((gx + a) * 65536 + gz + b); if (l) out.push(...l); }
    return out;
  };
  const transitNear = (x, z, out) => {
    const sw = g.subway()?.getNearestStation?.(x, z, 14);
    if (sw) out.push({ kind: 'subway', x, z, d: sw.dist, r: 14, s: sw.station, icon: '🚇', label: fmt(T.tmAt || T.subway, { s: sw.station.name }) }); // 동사가 앞: 좁은 폰에서 말줄임은 역 이름 쪽
    const tr = g.traffic(), G = tr?.graph;
    for (const b of near64(G?.busStops, 'bs', x, z, b => [b.x, b.z])) {
      const d = hypot(b.x - x, b.z - z);
      if (d < 9) out.push({ kind: 'bus', x: b.x, z: b.z, d, r: 9, s: b, icon: '🚏', label: fmt(T.busStop, { s: b.name }) });
    }
    for (const L of near64(G?.lights, 'lt', x, z, L => [L[0], L[1]])) {
      const d = hypot(L[0] - x, L[1] - z), R = (L[7] || 12) * 0.5 + 7;
      if (d < R && d > R - 9) out.push({ kind: 'cross', x, z, d: 6 + (R - d) * 0.1, r: R, L, icon: '🚦', label: T.cross, low: 1 });
    }
  };
  // 높은 건물 벽 옆: 엘리베이터로 옥상 (5층 이상, 층고 3m로 셈)
  const liftNear = (x, z, out) => {
    const gy = st.pos.y;
    // 엘리베이터로 올라온 옥상이면 내려가기
    if (liftBack && gy > g.heightAt(x, z) + 8) {
      if (hypot(liftBack.x - x, liftBack.z - z) < 70) out.push({ kind: 'down', x, z, d: 4, r: 5, icon: '🛗', label: T.liftDown, low: 1 });
      return;
    }
    if (gy > g.heightAt(x, z) + 1) return;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, px = x + Math.sin(a) * 1.6, pz = z + Math.cos(a) * 1.6, top = g.coll.roofAt(px, pz, Infinity);
      if (top > gy + 15 && top < gy + 400) {
        const n = Math.round((top - gy) / 3), ix = x + Math.sin(a) * 4, iz = z + Math.cos(a) * 4, inner = Math.abs(g.coll.roofAt(ix, iz, Infinity) - top) < 0.5;
        out.push({ kind: 'lift', x: inner ? ix : px, z: inner ? iz : pz, top, from: [x, z], n, d: 3, r: 4, icon: '🛗', label: fmt(T.lift, { n }), low: 1 });
        return;
      }
    }
  };
  providers.push({ near: slotNear }, { near: shopNear }, { near: transitNear }, { near: liftNear });

  let lastPh = null, qRef = null;
  function scan() {
    const p = st.pos, out = [];
    if (st.home?.active) { if (!open) st.home.near(out); } // 우리 집 3D 실내(public/home): 가구 후보만
    else if (inside) {
      if (!open && !seatAt) inside.near(out);
      // 실내 자리에 앉으면 그 자리에서 주문(식당 밥, 카페 음료), PC 게임, 미용실 머리하기
      const rk = inside.room.kind, c = inside.c;
      if (!open && seatAt && rk === 'conv' && ramen) out.push({ kind: 'slurp', d: 0, r: 1, icon: ramen, label: T.slurp });
      if (!open && seatAt && rk === 'book') out.push({ kind: 'read', d: 0, r: 1, icon: '📖', label: T.seatRead });
      if (!open && seatAt && !seatAt.lean && /^(rest|cafe|pc|hair)$/.test(rk)) out.push({ kind: 'shop', sk: c.sk, name: c.name, cat: c.cat, x: c.x, z: c.z, inRoom: 1, d: 0, r: 1, icon: c.icon, label: T[rk === 'pc' ? 'seatPc' : rk === 'hair' ? 'seatHair' : 'seatOrder'] });
    }
    else if (st.mode === 'drive' && !open && st.car) shopNear(st.car.pos.x, st.car.pos.z, out, 1);
    if (!inside && !st.home?.active && st.mode === 'walk' && !g.traffic()?.riding && !open && !seatAt) {
      for (const pr of providers) try { pr.near(p.x, p.z, out); } catch {}
      // 아무것도 없을 때만 길가 택시. 가장 싼 요금도 못 내거나 역 안내가 떠 있으면(같은 E 키) 띄우지 않는다
      qRef ??= (g.quests().then(q => { qRef = q; }).catch(() => {}), 0);
      const broke = !qRef || (qRef.addWon && balance(qRef) < J.fare.taxiBase), metro = D.getElementById('seoul-metro-prompt')?.style.display === 'block';
      if (!out.length && !broke && !metro && g.streamer.nearestRoad(p.x, p.z, 9)) out.push({ kind: 'taxi', x: p.x, z: p.z, d: 8, r: 9, icon: '🚕', label: T.taxi, low: 2 });
    }
    out.sort((a, b) => (a.low || 0) - (b.low || 0) || a.d - b.d);
    cur = out.find(c => c.d <= c.r) || null;
    // 붙는 안내: 보던 대상(같은 종류, 같은 문구)이 아직 닿는 거리면 더 가까운 같은 급 대상이 잠깐 끼어도 바꾸지 않는다.
    //   가게 표지 목록이 한 번 비어 택시 안내로 바뀌던 깜빡임도, 1.5m 안에 서 있으면 1.5초 동안은 보던 가게를 지킨다.
    const now = performance.now(), keep = held && out.find(c => c.kind === held.c.kind && c.label === held.c.label && c.d <= c.r * 1.25);
    if (keep && (keep.low || 0) <= (cur?.low || 0)) cur = keep;
    else if (held && !keep && !inside && (cur?.low || !cur) && held.c.kind === 'shop' && now - held.t < 1500 && hypot(p.x - held.x, p.z - held.z) < 1.5) cur = held.c;
    if (cur && (!held || held.c !== cur || keep)) held = { c: cur, t: cur === held?.c ? held.t : now, x: p.x, z: p.z }; else if (!cur) held = null;
    if (keep) held.t = now;
    // 걷는 NPC가 바로 옆이면 낮은 우선순위(택시,보행자 버튼)는 NPC 대화에 양보
    const n = g.npc()?.nearest;
    if (cur?.low && n && hypot(n.x - p.x, n.z - p.z) < 3) cur = null;
    const ph = cur ? '<kbd>E</kbd>' + cur.icon + ' ' + esc(cur.label) : '';
    if (ph !== lastPh) { lastPh = ph; prompt.style.display = cur ? 'block' : 'none'; if (cur) prompt.innerHTML = ph; }
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');

  // 공용 패널: 제목, 부제, 버튼 목록, 링크
  let openAt = null; // 창을 연 자리: 순간이동이나 탈것으로 멀리(40 m) 가면 창을 닫는다 (택시 목록이 다른 동네까지 따라오던 것)
  async function show(title, sub, rows, link) {
    open = true; openAt = [st.pos.x, st.pos.z]; panel.innerHTML = '';
    const card = el('div', 'ci-card', null, panel), hd = el('div', 'ci-hd', null, card);
    el('b', null, title, hd);
    const bal = el('span', 'ci-bal', '', hd);
    g.quests().then(q => { bal.textContent = fmt(T.bal, { n: balance(q).toLocaleString() }); });
    if (sub) for (const t of [].concat(sub)) el('p', 'ci-sub', t, card); // 여러 줄은 배열로: 줄마다 따로 번역된다
    const list = el('div', 'ci-list', null, card);
    for (const [txt, price, fn] of rows) {
      const b = el('button', 'ci-row', null, list);
      el('span', null, txt, b); if (price != null) el('em', null, typeof price === 'number' ? won(price) : price, b);
      b.onclick = async () => { if ((await fn()) !== false) close(); else show(title, sub, rows, link); };
    }
    const ft = el('div', 'ci-ft', null, card);
    if (link) el('button', 'ci-info', T.naver, ft).onclick = () => placeInfo(link, title);
    el('button', 'ci-x', T.close, ft).onclick = close;
    D.exitPointerLock?.();
  }
  function close() { open = false; panel.innerHTML = ''; panel.style.display = ''; closeInfo(); }
  // 게임 시각: 디버그 __game.hour, 시민 시계(npc simH, 생활 모드), 없으면 하늘 단계(todH). 교통과 시민이 쓰는 순서와 같다
  const hourNow = () => { const h = +globalThis.__game?.hour; return h >= 0 ? h % 24 : g.npc?.()?.simH ?? J.todH[g.env.tod] ?? 12; };
  // 요일마다 다른 업종(은행, 의원, 약국 등)은 lib/shop-hours.js가 openDay에서 고른다
  const isOpen = (k, c) => isOpenAt(k, hourNow(), J, Date.now(), c ? c.name + '@' + Math.round(c.x) + ',' + Math.round(c.z) : '');
  const buy = (k, icon) => (J.menu[k] || []).map(([name, n, fx]) => [name, n, () => pay(n, fmt(T.paid, { i: icon, name, n: n.toLocaleString() })).then(ok => {
    if (ok && fx) setTimeout(() => effect(fx, icon), 1500);
    return ok;
  })]);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  // 자리에서 주문: 장부(tab)에 적고, 홀 직원이 와서 받아 가고 조리 뒤 가져온다(직원이 없는 가게는 잠시 뒤). 음식이 오면 먹기 효과(생활 욕구)
  function orderSeat(n, pr, c) {
    const r = inside; if (!r || !seatAt) return;
    r.tab.push([n, pr]); sfx('tap'); g.toast(fmt(T.ordered, { s: n }));
    const o = r.room.group.position, sx = seatAt.x - o.x, sz = seatAt.z - o.z, done = () => { if (inside === r) effect('eat', c.icon); };
    if (!r.people?.orderFor?.(sx, sz, done)) setTimeout(done, 9000);
  }
  // 구매 뒤 효과: 머리 위로 떠오르는 그림, 걸음 빨라짐, 아바타 꾸미기, 차 수리, 노래, 사진 플래시, 영화(암전)
  function effect(fx, icon) {
    const say = T[fx];
    dispatchEvent(new CustomEvent('koop:act', { detail: { fx, icon, k: (inside?.c || cur)?.sk } })); // 나의 생활(public/life) 욕구, 기분
    if ((fx === 'eat' || fx === 'boost') && inside && seatAt) { const o = inside.room.group.position; inside.room.serve?.(seatAt.x - o.x, seatAt.z - o.z, seatAt.yaw - (J.seatYaw ?? 0)); }
    if (fx === 'game' && inside && seatAt) pop('🎮');
    if (fx === 'eat' || fx === 'heal' || fx === 'wash' || fx === 'gift') { pop(fx === 'eat' ? icon : fx === 'heal' ? '💚' : fx === 'wash' ? '✨' : '💐'); g.toast(say); return; }
    if (fx === 'boost' || fx === 'fit') { boostT = 120; st.walkMul = 1.3; pop('⚡'); g.toast(fx === 'fit' ? say : T.boost); return; }
    if (fx === 'wardrobe') { g.toast(say); g.avatar()?.toggleWardrobe?.(true); return; }
    if (fx === 'repair' || fx === 'fuel') {
      const c = st.car;
      if (fx === 'repair') { c.hp = 100; c.wrecked = false; }
      g.toast(say); pop(fx === 'fuel' ? '⛽' : '🔧'); return;
    }
    if (fx === 'song' && inside?.room.kind === 'kara') return singGame();
    if (fx === 'song') { song(); g.toast(fmt(say, { s: 70 + Math.floor(Math.random() * 31) })); return; }
    if (fx === 'game') { if (inside?.room.kind === 'pc') return aimGame(); g.toast(pick(say)); return; }
    if (fx === 'flash') { flashSnd(); flash.classList.add('on'); setTimeout(() => flash.classList.remove('on'), 120); g.toast(say); return; }
    if (fx === 'fade') { fade.classList.add('on'); setTimeout(() => { fade.classList.remove('on'); g.toast(say); }, 2200); return; }
    g.toast(say || '');
  }
  // 노래방 미니게임: 자작곡 멜로디 음표가 오른쪽에서 흘러오면 선에 닿을 때 Space,클릭,터치. 맞힌 음은 그 음높이로 소리 나고 끝에 점수
  const tone = (f, len, vol = 0.12, type = 'triangle', at = 0) => { try { ac ||= globalThis.__koopAC ||= new AudioContext(); const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + at; o.type = type; o.frequency.value = f; v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + 0.02); v.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(v).connect(ac.destination); o.start(t); o.stop(t + len + 0.02); } catch {} };
  function singGame() {
    const S = pick(J.songs), BEAT = S.beat, notes = []; let tt = 2;
    S.notes.forEach(([m, b], i) => { notes.push({ t: tt, m, f: 440 * 2 ** ((m - 69) / 12), s: S.lyr.split(' ')[i] || '', hit: 0 }); tt += b * BEAT; });
    const END = tt + 1.2, wrap = el('div', 'ci-game ci-kara', null, D.body), cv = el('canvas', null, null, wrap), hud = el('div', 'ci-game-hud', '', wrap);
    const x = cv.getContext('2d'); let W = 0, H = 0, t0 = performance.now(), done = false, raf = 0, beatN = -1, pts = 0, judge = '', jt = 0;
    W = cv.width = wrap.clientWidth; H = cv.height = wrap.clientHeight;
    const lo = Math.min(...S.notes.map(n => n[0])), hi = Math.max(...S.notes.map(n => n[0])), Y = m => H * 0.68 - (m - lo) / Math.max(1, hi - lo) * H * 0.45, HX = W * 0.22, PX = W * 0.28;
    const press = () => { if (done) return; const now = (performance.now() - t0) / 1000; let best = null;
      for (const n of notes) if (!n.hit && Math.abs(n.t - now) < 0.32 && (!best || Math.abs(n.t - now) < Math.abs(best.t - now))) best = n;
      if (!best) { judge = T.karaMiss; jt = now; return; } const e = Math.abs(best.t - now); best.hit = e < 0.13 ? 2 : 1; pts += best.hit; judge = best.hit > 1 ? T.karaPerfect : T.karaGood; jt = now; tone(best.f, BEAT * 0.9, 0.16, 'sine'); tone(best.f * 2, BEAT * 0.5, 0.03, 'triangle'); };
    const key = e => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); press(); } else if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); } };
    D.addEventListener('keydown', key, true); cv.onpointerdown = press;
    function end() { if (done) return; done = true; cancelAnimationFrame(raf); D.removeEventListener('keydown', key, true);
      const sc = Math.max(40, Math.min(100, Math.round(40 + 60 * pts / (notes.length * 2)))); hud.textContent = fmt(T.karaEnd, { n: sc, t: S.title });
      if (sc >= 90) song(); else sfx('pay'); setTimeout(() => { wrap.remove(); g.toast(fmt(T.song, { s: sc })); }, 3000); }
    const loop = () => {
      const now = (performance.now() - t0) / 1000; if (now >= END) return end();
      const b = Math.floor(now / BEAT); if (b !== beatN && now > 0.5) { beatN = b; tone(b % 4 ? 110 : 82.4, 0.12, b % 4 ? 0.05 : 0.09, 'sine'); } // 반주 박자
      const gr = x.createLinearGradient(0, 0, W, H); gr.addColorStop(0, '#1e1b4b'); gr.addColorStop(1, '#831843'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
      x.fillStyle = 'rgba(253,224,71,.9)'; x.fillRect(HX - 2, H * 0.15, 4, H * 0.6);
      x.font = `bold ${Math.round(H * 0.045)}px Pretendard Variable, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      for (let i = 0; i < notes.length; i++) { const n = notes[i], nx = HX + (n.t - now) * PX, w = Math.max(18, ((notes[i + 1]?.t ?? n.t + BEAT) - n.t) * PX - 6); if (nx + w < 0 || nx > W) continue;
        x.fillStyle = n.hit === 2 ? '#fde047' : n.hit ? '#a7f3d0' : n.t < now - 0.32 ? 'rgba(255,255,255,.25)' : '#f0abfc'; x.fillRect(nx, Y(n.m) - 9, w, 18); x.fillStyle = '#fff'; x.fillText(n.s, nx + 14, Y(n.m) - 26); }
      x.font = `bold ${Math.round(H * 0.06)}px Pretendard Variable, sans-serif`; let lx = W * 0.5 - notes.length * H * 0.03;
      notes.forEach((n, i) => { x.fillStyle = n.t <= now ? '#38bdf8' : '#fff'; x.fillText(n.s, lx + i * H * 0.06 + H * 0.03, H * 0.88); });
      if (now - jt < 0.5) { x.fillStyle = '#fde047'; x.font = `bold ${Math.round(H * 0.07)}px Pretendard Variable, sans-serif`; x.fillText(judge, HX, H * 0.12 + 20); }
      hud.textContent = fmt(T.karaHud, { t: S.title });
      raf = requestAnimationFrame(loop);
    };
    sfx('chime'); raf = requestAnimationFrame(loop);
  }
  // PC방 미니게임: 20초 동안 나타났다 줄어드는 과녁 맞히기(마우스,터치), 최고 기록은 이 기기에 저장
  function aimGame() {
    const wrap = el('div', 'ci-game', null, D.body), cv = el('canvas', null, null, wrap), hud = el('div', 'ci-game-hud', '', wrap);
    const x = cv.getContext('2d'), KEY = 'seoulworld-rpg.ci.aim', best = +localStorage.getItem(KEY) || 0, DUR = 20;
    let W = 0, H = 0, tg = [], hit = 0, miss = 0, t0 = performance.now(), last = t0, spawn = 0, done = false, raf = 0;
    const fit = () => { W = cv.width = wrap.clientWidth; H = cv.height = wrap.clientHeight; }; fit();
    const end = () => { if (done) return; done = true; cancelAnimationFrame(raf); if (hit > best) localStorage.setItem(KEY, hit);
      const tier = T.aimTier[Math.min(T.aimTier.length - 1, Math.floor(hit / 7))];
      hud.textContent = fmt(T.aimEnd, { n: hit, m: miss, r: tier, b: Math.max(best, hit) }); sfx(hit >= 21 ? 'chime' : 'pay');
      setTimeout(() => { wrap.remove(); D.removeEventListener('keydown', esc, true); g.toast(fmt(T.aimToast, { n: hit, r: tier })); }, 2600); };
    const esc = e => { if (e.code === 'Escape') { e.stopPropagation(); e.preventDefault(); end(); } };
    D.addEventListener('keydown', esc, true);
    cv.onpointerdown = e => { if (done) return; const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
      const i = tg.findIndex(q => hypot(q.x - px, q.y - py) < q.r); if (i >= 0) { tg.splice(i, 1); hit++; sfx('tap'); } else miss++; };
    const loop = now => {
      const dt = (now - last) / 1000, el2 = (now - t0) / 1000; last = now;
      if (el2 >= DUR) return end();
      if ((spawn -= dt) <= 0) { spawn = Math.max(0.35, 0.9 - el2 * 0.03); const R = Math.min(W, H) * 0.07; tg.push({ x: R + Math.random() * (W - 2 * R), y: R + 40 + Math.random() * (H - 2 * R - 40), r: R, life: 1.6 }); }
      tg = tg.filter(q => (q.life -= dt) > 0); for (const q of tg) q.r = Math.min(W, H) * 0.07 * Math.min(1, q.life / 1.2);
      const gr = x.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#0b1020'); gr.addColorStop(1, '#1a0b2e'); x.fillStyle = gr; x.fillRect(0, 0, W, H);
      x.strokeStyle = 'rgba(80,200,255,.08)'; for (let i = 0; i < W; i += 40) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
      for (const q of tg) for (const [k, c] of [[1, '#ff4d6d'], [0.66, '#fff'], [0.33, '#ff4d6d']]) { x.fillStyle = c; x.beginPath(); x.arc(q.x, q.y, q.r * k, 0, 7); x.fill(); }
      hud.textContent = fmt(T.aimHud, { n: hit, s: Math.ceil(DUR - el2), b: best });
      raf = requestAnimationFrame(loop);
    };
    sfx('chime'); raf = requestAnimationFrame(loop);
  }
  const flashSnd = () => { try { ac ||= globalThis.__koopAC ||= new AudioContext(); const n = ac.createBufferSource(), b = ac.createBuffer(1, 4800, 48000), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) * 0.3; n.buffer = b; n.connect(ac.destination); n.start(); } catch {} };
  const pop = icon => { const e = el('div', 'ci-pop', icon, D.body); setTimeout(() => e.remove(), 1600); };
  // 효과음(WebAudio, 소리 파일 0): [주파수, 시작초, 길이초, 파형] 목록
  let ac = null;
  const SFX = {
    tap: [[1960, 0, 0.09, 'square']], pay: [[2093, 0, 0.1], [2637, 0.1, 0.22]], chime: [[1319, 0, 0.45], [1047, 0.42, 0.7]],
    lift: [[1175, 0, 0.9]], door: [[660, 0, 0.12, 'sine'], [880, 0.08, 0.14, 'sine']],
    song: [392, 440, 494, 523, 587, 523, 494, 440, 392, 523].map((f, i) => [f, i * 0.28, 0.26]),
  };
  function sfx(k) {
    try {
      ac ||= globalThis.__koopAC ||= new AudioContext(); if (ac.state === 'suspended') ac.resume();
      for (const [f, t0, len, type = 'triangle'] of SFX[k] || []) {
        const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + t0;
        o.type = type; o.frequency.value = f; v.gain.setValueAtTime(0.0001, t); v.gain.exponentialRampToValueAtTime(type === 'square' ? 0.05 : 0.12, t + 0.02); v.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(v).connect(ac.destination); o.start(t); o.stop(t + len + 0.02);
      }
    } catch {}
  }
  const song = () => sfx('song');
  const atm = () => ['🏧 ' + T.atm, null, async () => { g.toast(fmt(T.atmMsg, { n: balance(await g.quests()).toLocaleString() })); }];
  // 가게 정보: 네이버 모바일 플레이스(m.place.naver.com)는 iframe 안에 열려서 게임 안 작은 창으로 보여 줍니다. 좌표를 같이 넘겨 가까운 지점이 먼저 나옵니다.
  //   x,y(경도,위도) + 거리순(sortingOrder=distance)이면 같은 이름 체인도 이 지점이 맨 위에 옵니다.
  //   간판 자료 이름이 사업자 등록명이거나 잘린 경우 네이버에 없을 수 있어, 창 위에 '근처 같은 업종' 검색을 함께 둡니다.
  const cleanName = n => n.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '').replace(/([가-힣])[A-Za-z0-9]$/, '$1').trim();
  const naver = (name, x, z, kind) => { const [lat, lon] = g.toLL(x, z); return { q: cleanName(name), kw: J.near[kind] || J.near.info, lat, lon }; };
  const placeUrl = (L, q) => `https://m.place.naver.com/place/list?query=${encodeURIComponent(q)}&x=${L.lon.toFixed(5)}&y=${L.lat.toFixed(5)}&level=top&sortingOrder=distance`;
  const infoWin = el('div', 'ci-win', null, D.body);
  function placeInfo(L, title) {
    infoWin.innerHTML = ''; infoWin.classList.add('on'); panel.classList.add('ci-left');
    const hd = el('div', 'ci-win-hd', null, infoWin);
    el('b', null, title, hd);
    const a = el('a', null, T.newWin, hd); a.target = '_blank'; a.rel = 'noopener';
    el('button', 'ci-x2', '✕', hd).onclick = closeInfo;
    const tabs = el('div', 'ci-win-tabs', null, infoWin), f = D.createElement('iframe');
    const go = (q, b) => { f.src = a.href = placeUrl(L, q); for (const x of tabs.children) x.classList.toggle('on', x === b); };
    const b1 = el('button', null, T.thisShop, tabs), b2 = el('button', null, fmt(T.nearKind, { k: L.kw }), tabs);
    b1.onclick = () => go(L.q, b1); b2.onclick = () => go(L.kw, b2);
    el('span', null, T.notFound, tabs);
    infoWin.appendChild(f); go(L.q, b1);
    D.exitPointerLock?.();
  }
  function closeInfo() { panel.classList.remove('ci-left'); infoWin.classList.remove('on'); infoWin.innerHTML = ''; }

  // 종류별 동작
  const act = {
    shop(c) {
      const k = c.sk, link = naver(c.name, c.x, c.z, k);
      if (!c.inRoom && J.rooms[k] && isOpen(k, c)) return enter(c);
      if (k === 'info') { placeInfo(link, '🏬 ' + c.name); return show('🏬 ' + c.name, J.cat[c.cat] || '', [], link); }
      if (!isOpen(k, c)) { const s = hoursFor(k, J, Date.now(), c.name + '@' + Math.round(c.x) + ',' + Math.round(c.z)), lb = lunchOf(k, Date.now(), c.name + '@' + Math.round(c.x) + ',' + Math.round(c.z)), hn = hourNow(); if (s && lb && hn >= lb[0] && hn < lb[1] && hn >= s[0] && hn < s[1]) return show(c.icon + ' ' + c.name, fmt(LUNCH[k] ? T.closedLunch : T.closedBreak, { a: lb[0], b: lb[1] }), [], link); return show(c.icon + ' ' + c.name, s === null ? fmt(T.closedDay, { a: J.open[k][0], b: J.open[k][1] % 24 }) : fmt(T.closed, { a: s[0], b: s[1] % 24 }), [], link); }
      // 식당은 가게마다 메뉴가 달라서 지어낸 메뉴 대신 '밥 먹기' 하나만 (실제 메뉴는 가게 정보 창)
      const meal0 = J.meal[k], E = window.__game?.econ, ec = E?.shopLine?.(c); // 경제 시뮬레이션: 외식 물가 지수와 가게 추정치
      // 식당 안: 자리에 앉아 메뉴판에서 고르면 홀 직원이 주문을 받고 음식을 가져온다. 돈은 다 먹고 계산대에서 (한국 식당 대부분이 후불)
      const tab = inside?.tab, board = J.board?.[k];
      if (c.inRoom && meal0 && board && seatAt && inside) return show(c.icon + ' ' + c.name, [T.boardSub, ...(tab.length ? [fmt(T.tabNow, { n: tab.length, w: won(tab.reduce((a, b) => a + b[1], 0)) })] : [])],
        board.map(([n, pr]) => [n, pr, () => { orderSeat(n, pr, c); return true; }]), link);
      if (c.inRoom && tab?.length) { const w = tab.reduce((a, b) => a + b[1], 0); return show(c.icon + ' ' + c.name, tab.map(t => t[0] + ' ' + won(t[1])), [[fmt(T.tabPay, { n: tab.length }), w, () => pay(w, fmt(T.tabPaid, { w: won(w) })).then(ok => { if (ok) { tab.length = 0; inside.people?.thank?.(); } return ok; })]], link); }
      const meal = meal0 && [meal0[0], Math.round(meal0[1] * (E?.px?.('FOOD') || 1) / 100) * 100];
      if (meal) return show(c.icon + ' ' + c.name, T.mealSub + (ec ? ', ' + ec : ''), [[meal[0], meal[1], () => pay(meal[1], fmt(T.paid, { i: c.icon, name: c.name, n: meal[1].toLocaleString() })).then(ok => { if (ok) setTimeout(() => effect('eat', c.icon), 1500); return ok; })]], link);
      const rows = k === 'bank' ? [atm()] : buy(J.menu[k] ? k : 'conv', c.icon);
      if (c.inRoom && basket.length) { const w = basket.reduce((a, b) => a + b[1], 0), n = basket.length; rows.unshift([fmt(T.basketPay, { n }), w, () => pay(w, fmt(T.basketPaid, { n, w: w.toLocaleString() })).then(ok => { if (ok) { basket = []; setTimeout(() => effect('eat', c.icon), 1500); } return ok; })]); }
      if (k === 'conv') rows.push(atm(), ['💳 ' + T.charge, null, async () => { g.toast(fmt(T.chargeMsg, { n: balance(await g.quests()).toLocaleString() })); }]);
      return show(c.icon + ' ' + c.name, (J.cat[c.cat] || '') + (ec ? ', ' + ec : ''), rows, link);
    },
    conv: c => show(c.icon + ' ' + fmt(T.conv, { s: g.guAt(c.x, c.z) || '' }), '', [...buy('conv', c.icon), atm()]),
    ramen: c => show(c.icon + ' ' + c.label, '', buy('ramen', c.icon)),
    down() {
      const b = liftBack; liftBack = null; fade.classList.add('on');
      setTimeout(() => { st.pos.set(b.x, g.heightAt(b.x, b.z), b.z); st.vy = 0; fade.classList.remove('on'); sfx('lift'); g.toast(T.liftDownGo); }, 1000);
    },
    street: c => show(c.icon + ' ' + c.label, '', buy('street', c.icon)),
    bell: () => g.toast(pick(T.bell)),
    // 실내 소품: ATM, 번호표, 러닝머신, 역기
    spot(c) {
      if (c.sk === 'atm') return show('🏧 ATM', '', [atm()]);
      if (c.sk === 'shelf') { // 진열대: 고른 물건은 장바구니로, 계산은 계산대에서
        const [title, items] = J.shelf[inside.room.kind][c.si];
        return show(title, T.basketSub, items.map(([name, n]) => [name, n, () => { basket.push([name, n]); sfx('tap'); g.toast(fmt(T.basketAdd, { s: name, n: basket.length })); return false; }]));
      }
      if (c.sk === 'ticket') { sfx('tap'); return g.toast(fmt(T.ticketMsg, { n: 100 + Math.floor(Math.random() * 300), w: 1 + Math.floor(Math.random() * 6) })); }
      if (c.sk === 'water') { // 편의점 온수기,전자레인지: 사서 물 붓고(전자레인지 돌리고) 잠깐 기다렸다 먹기
        return show(c.icon + ' ' + T.sp_water, T.waterSub, J.waterMenu.map(([name, n, wait, icon, sn]) => [name, n, () => pay(n, '').then(ok => {
          if (ok) { sfx('tap'); g.toast(fmt(T.waterWait, { s: sn })); setTimeout(() => { sfx('chime'); g.toast(fmt(T.waterReady, { s: sn })); ramen = icon; }, wait * 1000); }
          return ok;
        })]));
      }
      if (c.sk === 'fit') { sfx('door'); return effect('wardrobe'); }
      if (c.sk === 'booth' || c.sk === 'wash') { // 사진 부스(3, 2, 1 찰칵), 코인 세탁기(돌아가는 동안 화면 암전)
        const n = J.spotFare[c.sk];
        return show(c.icon + ' ' + T['sp_' + c.sk], T[c.sk + 'Sub'], [[T[c.sk + 'Go'], n, () => pay(n, '').then(ok => {
          if (ok && c.sk === 'booth') [3, 2, 1].forEach((k, i) => setTimeout(() => { sfx('tap'); g.toast(String(k)); }, 600 + i * 800)), setTimeout(() => { effect('flash'); pop('🖼️'); }, 3000);
          if (ok && c.sk === 'wash') effect('fade');
          return ok;
        })]]);
      }
      if (c.sk === 'run' || c.sk === 'lift') { pop(c.icon); return effect('fit', c.icon); }
    },
    lift(c) {
      fade.classList.add('on');
      liftBack = { x: c.from[0], z: c.from[1] };
      setTimeout(() => { st.pos.set(c.x, c.top + 0.05, c.z); st.vy = 0; st.onGround = true; fade.classList.remove('on'); sfx('lift'); g.toast(fmt(T.liftGo, { n: c.n })); }, 1000);
    },
    subway(c) {
      const s = c.s.name, h = hourNow(), [h0, h1] = J.subwayH, hm = v => String(v % 24 | 0).padStart(2, '0') + ':' + String(Math.round(v % 1 * 60)).padStart(2, '0');
      // 서울 도시철도는 대략 05:30 첫차, 00:00~01:00 막차(노선,역마다 다름). 그 사이에는 개찰구가 닫혀 탈 수 없다
      if (h >= h1 - 24 && h < h0) return show('🚇 ' + fmt(T.subway, { s }), fmt(T.subwayOff, { a: hm(h0), b: hm(h1) }), [atm()]);
      // 조조할인: 오전 6시 30분 전 승차는 기본운임 20 % 할인 (지하철 1,550원 -> 1,240원, 2025-06-28). 첫 승차 여부는 따지지 않는 단순화
      const ez = h < J.earlyH, sf = ez ? J.fare.early.subway : J.fare.subway;
      return show('🚇 ' + fmt(T.subway, { s }), ez ? T.early : '', [
        ['💳 ' + T.tm, sf, () => pay(sf, fmt(T.gate, { n: sf.toLocaleString(), s })).then(ok => { if (ok) setTimeout(() => g.subway()?.toggleModal?.(true), 300); return ok; })],
        ['🛗 ' + T.esc, null, () => { g.subway()?.interactAtEntrance?.(st.pos); }],
        ...buy('vend', '🥤').map(r => ['🥤 ' + T.vend + ': ' + r[0], r[1], r[2]]),
        atm(),
      ]);
    },
    bus(c) {
      const tr = g.traffic(), rows = [], seen = new Set();
      for (const ag of tr?.agents || []) if (ag.active && ag.isBus && !seen.has(ag.lineNo)) {
        const d = hypot(ag.motion[4] - c.x, ag.motion[6] - c.z);
        if (d < 900) { seen.add(ag.lineNo); rows.push([d, fmt(globalThis.__i18n?.tr?.(T.busEta) ?? T.busEta, { no: ag.showNo ?? ag.lineNo, name: ag.showName ?? ag.lineName, m: Math.max(1, Math.round(d / 4.5 / 60)), d: Math.round(d) })]); } // 틀을 먼저 번역하고 채운다. 정류장 정차 포함 평균 약 16 km/h (단순화)
      }
      rows.sort((a, b) => a[0] - b[0]);
      // 서울 시내버스는 대략 04:00 첫차, 00:30~01:00 막차. 그 사이에는 심야버스(N, 교통카드 2,500원)만 다닌다.
      // 단순화: 교통 시뮬은 노선을 바꾸지 않으므로 이 시간에는 도착 목록 대신 안내를 보이고 심야 요금을 받는다
      const h = hourNow(), [n0, n1] = J.busNightH, nt = h >= n0 && h < n1, ez = !nt && h >= n1 && h < J.earlyH, fare = nt ? J.fare.busNight : ez ? J.fare.early.bus : J.fare.bus;
      const sub = nt ? T.busNight : [ez && T.early, ...(rows.length ? rows.slice(0, 4).map(r => r[1]) : [T.busNone])].filter(Boolean); // 줄마다 따로
      return show('🚏 ' + fmt(T.busStop, { s: c.s.name }), sub, [['🚌 ' + fmt(T.busWait, { n: fare.toLocaleString() }), null, () => { waitBus = { x: st.pos.x, z: st.pos.z, f: fare }; g.toast(T.busWaiting); }]]);
    },
    taxi() {
      // 서울 중형택시 심야 할증(2022-12 시행): 22~23시, 02~04시 20 %, 23~02시 40 %. 100원 단위
      const p = st.pos, h = hourNow() % 24, nk = J.fare.night.find(([a, b]) => a <= h && h < b)?.[2] || 1;
      // 행선지: 깃든 사람의 집, 일터, 지금 소원 장소, 최근 찾은 곳(검색), 그다음 이름난 곳. 1 km 안(서 있는 곳 포함)은 걸어가면 되므로 뺀다
      const me = g.npc?.()?.life?.n, an = me?.anchors || {}, ll = a => a && Number.isFinite(+a.lat) ? g.toXZ(+a.lat, +a.lon) : null, P = (T.taxiPl || []).map(t => globalThis.__i18n?.tr?.(t) ?? t), L0 = []; // 머리말은 먼저 번역 (장소 이름과 한 줄이라 화면 번역기가 놓친다)
      const add = (nm, xz) => xz && L0.push([nm, xz[0], xz[1]]);
      add(P[0], ll(an.home)); add(P[1], ll(an.work)); // 집, 일터 주소는 길어서 화면 번역기가 순서를 뒤섞으므로 이름만
      const w = globalThis.__game?.wishAt; if (w && Number.isFinite(w.x)) add(P[2] + (w.label ? ': ' + w.label : ''), [w.x, w.z]);
      try { const r = JSON.parse(localStorage.getItem('seoulworld_recent_tp_v1'))?.[0]; if (r && Number.isFinite(+r[3])) add(P[3] + ': ' + r[0], [+r[3], +r[4]]); } catch {}
      for (const [name, lat, lon] of J.taxi) add(name, g.toXZ(lat, lon));
      return show(T.taxiT, nk > 1 ? fmt(T.taxiNight, { p: Math.round(nk * 100 - 100) }) : '', L0.map(([name, x, z]) => {
        const m = hypot(x - p.x, z - p.z) * 1.3; if (m < 1e3) return null;
        const n = Math.round((J.fare.taxiBase + Math.max(0, Math.ceil((m - J.fare.taxiBaseM) / J.fare.taxiStepM)) * J.fare.taxiStep) * nk / 100) * 100;
        // 걸리는 시간: 잡는 데 4분 + 도로 거리 / 시내 평균 약 22 km/h (서울시 택시 통행속도 근사, 단순화). 시민 시계를 그만큼 앞당긴다
        const t = Math.round(4 + m / 1e3 / 22 * 60);
        return ['🚕 ' + name, n, () => pay(n).then(ok => { if (ok) ride(x, z, fmt(T.taxiGo, { d: name, km: (m / 1e3).toFixed(1), t, n: n.toLocaleString() }), t); return ok; })];
      }).filter(Boolean));
    },
    bike(c) {
      const ph = g.phone?.();
      if (ph) return ph.then(p => p.go('bike'));
      g.toast(T.bikeNo);
    },
    cross(c) { crossL = c.L; g.toast(T.crossWait); },
    phone: c => show('☎️ ' + c.label, '', J.phone.map(([name, k]) => [name, null, () => {
      const msg = k === 'time' ? fmt(T.time, { h: hourNow() % 24, m: String(new Date().getMinutes()).padStart(2, '0') }) : k === 'wx' ? fmt(T.wx, { w: T.wxN[g.weather()?.mode] || T.wxN.clear }) : T[k];
      g.toast(msg);
    }])),
    seat: c => sit(c, T.seat), lean: c => sit(c, T.lean, 1), exit,
    read: () => { pop('📖'); effect('read'); },
    slurp: () => { const i = ramen; ramen = null; effect('eat', i); },
    game: () => g.toast(fmt(T.game, { r: T.gameR[Math.floor(Math.random() * 3)] })),
  };
  for (const k of ['drink', 'post', 'locker', 'gym', 'shade', 'guard']) act[k] ??= () => g.toast(T[k]);

  // 택시: 화면을 어둡게 했다가 목적지 길가로 이동
  const fade = el('div', 'ci-fade', null, D.body), flash = el('div', 'ci-fade ci-flash', null, D.body);
  function ride(x, z, msg, min = 0) {
    fade.classList.add('on');
    setTimeout(async () => { const r = g.streamer.nearestRoad(x, z, 60); await g.teleport(r ? r.x + 3 : x, r ? r.z + 3 : z); if (min) g.npc?.()?.advClock?.(min); fade.classList.remove('on'); g.toast(msg); }, 900);
  }

  // 앉기: walking.js가 st.seat()가 true인 동안 이동,중력을 건너뜁니다. 움직이거나 점프하면 일어납니다.
  const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
  // walking.js가 매 프레임 st.seat(dt)를 부르고, true면 기본 걷기를 건너뜁니다(앉음, 실내 걷기)
  const control = dt => {
    if (inside) { const R = inside.room, o = R.group.position; R.update?.(performance.now() / 1000, st.pos.x - o.x, st.pos.z - o.z); inside.tick(dt); }
    if (seatAt) {
      if (MOVE.some(k => g.keys.has(k)) || st.mode !== 'walk') seatAt = null;
      else { g.velVec?.set(0, 0, 0); st.pos.set(seatAt.x, seatAt.y, seatAt.z); st.yaw = seatAt.yaw; st.vy = 0; st.onGround = true; return true; }
    }
    if (inside) return inside.step(dt || 1 / 60);
    st.seat = null; return false;
  };
  function sit(c, msg, lean) {
    seatAt = { x: c.x, z: c.z, y: c.y, yaw: c.yaw + (J.seatYaw ?? 0), lean };
    st.seat = control;
    g.toast(msg);
  }

  // 실내 공용 화면(바깥 전용 버튼, 키 숨기기와 나가기 줄): public/interact/indoor-ui.js
  let indP = null;
  const indoor = () => (indP ||= import(new URL('interact/indoor-ui.js', D.baseURI).href).then(m => m.indoorUi({ D, cls: 'ci-inside', id: 'ci-ui', active: () => !!inside, isBusy: () => open, toast: m2 => g.toast(m2), noOut: T.noOut })));
  // 가게 안: 실내 방을 문 앞에 만들고 카메라를 실내 레이어만 보게 합니다
  let inside = null, roomMod = null, peopleMod = null;
  // 들어가는 0.5초 동안 한 번 더 누르면 가게가 두 번 만들어져, 나간 뒤에도 카메라가 실내 층만 보고(검은 화면) 그리기가 실내에 묶이던 문제가 있었다.
  // 그래서 들어가는 중에는 다시 들어가지 않고, 바깥 카메라 층과 원래 그리기 함수는 실내가 아닐 때 한 번만 기억한다.
  let entering = false, baseMask = null, baseRender = null;
  async function enter(c) {
    if (inside || entering) return; entering = true;
    try { await enter0(c); } finally { entering = false; }
  }
  async function enter0(c) {
    fade.classList.add('on');
    // 손님과 직원은 거리 시민 모델이 준비됐으면 실제 시민으로(shop-people.js), 아니면 예전 간단한 인형으로
    const N = g.npc?.(), real = !!(N?.meshes?.length && N.pool), lowDev = /[?&]lowspec=1/.test(location.search) || !!globalThis.matchMedia?.('(pointer: coarse)').matches;
    const [mod, spm] = await Promise.all([roomMod ||= import(new URL('interact/interiors.js', D.baseURI).href), real ? (peopleMod ||= import(new URL('interact/shop-people.js', D.baseURI).href)).catch(() => null) : null, new Promise(r => setTimeout(r, 450))]);
    const THREE = g.THREE, kind = J.rooms[c.sk], room = mod.buildInterior(THREE, kind, c.name, J.menu[kind], c.sk, { low: lowDev, real: real && !!spm, board: (J.board?.[c.sk] || J.board?.food || []).map(r => [r[0], r[1]]) });
    const p = st.pos, ent = { x: p.x, y: p.y, z: p.z }, ox = p.x - room.door[0], oz = p.z - room.door[1];
    let y = -Infinity; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) y = Math.max(y, g.heightAt(ox + a * room.W / 2, oz + b * room.D / 2));
    // 실내는 따로 만든 장면에 자기 조명으로 그린다. 바깥 장면의 해, 밤 조명, 환경맵에 기대면 폰(iOS)에서 바닥과 천장이 까맣게 나온 적이 있다
    const rs = new THREE.Scene(), hemi = new THREE.HemisphereLight('#fffaf2', '#cfc6ba', 1.25), sun = new THREE.DirectionalLight('#ffffff', 1.1);
    sun.position.set(2, 6, 4); hemi.layers.set(mod.LAYER); sun.layers.set(mod.LAYER); rs.add(hemi, sun);
    room.group.position.set(ox, y, oz); rs.add(room.group); room.group.updateMatrixWorld(true);
    sun.position.add(room.group.position); sun.target.position.copy(room.group.position); rs.add(sun.target);
    const cam = g.camera, GR = window.__game?.renderer; if (baseMask == null) baseMask = cam.layers.mask; if (!baseRender && GR && !GR.render.__ci) baseRender = GR.render;
    const mask = baseMask, person = g.getPerson(), R0 = GR?.render?.__ci ? baseRender : GR?.render;
    person.traverse(o => o.layers.enable(mod.LAYER));
    cam.layers.set(mod.LAYER);
    const people = real && spm ? spm.shopPeople({ G: window.__game || g, N, room, O: room.group.position, name: c.name, kind, sk: c.sk, J, hourNow, T, fmt, THREE, LAYER: mod.LAYER, low: lowDev }) : null;
    const nm = people ? N.meshes : []; for (const m of nm) m.layers.enable(mod.LAYER);
    let warming = !!GR?.compile;
    if (GR && R0) GR.render = Object.assign(function (sc, camera) { // 바깥 장면을 그리라 하면 실내 장면(사람 포함)을 대신 그린다
      if (sc !== g.scene) return R0.call(GR, sc, camera);
      if (warming) return; // 셰이더 준비 중(화면은 가려져 있다): 그리면 그 자리에서 컴파일하느라 멈춘다
      const p = g.getPerson(), par = p?.parent; if (p) rs.add(p);
      for (const m of nm) rs.add(m); // 손님, 직원(거리 시민과 같은 인스턴스 메시)을 실내 그리기에 잠깐 옮긴다
      R0.call(GR, rs, camera); if (p && par) par.add(p);
      for (const m of nm) g.scene.add(m);
    }, { __ci: 1 });
    const camDist = st.camDist, hw = room.W / 2 - 0.35, hd = room.D / 2 - 0.35;
    let lx = room.door[0], lz = room.door[1] - 0.8;
    const hit = (x, z) => Math.abs(x) > hw || Math.abs(z) > hd || room.solid.some(([a, b, c2, d2]) => x > a - 0.3 && x < c2 + 0.3 && z > b - 0.3 && z < d2 + 0.3);
    inside = {
      c, room, people, tab: [],
      tick(dt) { if (people) { const o = room.group.position, sx = seatAt ? seatAt.x - o.x : lx, sz = seatAt ? seatAt.z - o.z : lz; people.update(Math.min(dt || 1 / 60, 0.25), sx, sz); people.label(g.camera, sx, sz); } },
      near(out) {
        const L = (x, z) => hypot(lx - x, lz - z);
        people?.near(lx, lz, out);
        const owe = inside.tab.reduce((a, b) => a + b[1], 0);
        if (L(...room.door) < 1.4) out.push({ kind: 'exit', d: L(...room.door), r: 1.4, icon: '🚪', label: owe ? fmt(T.exitPay, { w: won(owe) }) : T.exit });
        if (room.counter.length && L(...room.counter) < 1.8) out.push({ kind: 'shop', sk: c.sk, name: c.name, cat: c.cat, x: c.x, z: c.z, inRoom: 1, d: L(...room.counter), r: 1.8, icon: kind === 'kara' ? '🎤' : c.icon, label: T[kind === 'kara' ? 'singHere' : kind === 'pc' ? 'pcHere' : 'order'] });
        for (const [sx, sz, k2, icon, si] of room.spots || []) if (L(sx, sz) < 1.2) out.push({ kind: 'spot', sk: k2, si, d: L(sx, sz), r: 1.2, icon, label: T['sp_' + k2] });
        for (const [sx, sz, yaw] of room.seats) if (L(sx, sz) < 1.1 && !people?.taken(sx, sz)) out.push({ kind: 'seat', x: ox + sx, z: oz + sz, y: y + 0.05, yaw, d: L(sx, sz), r: 1.1, icon: '🪑', label: T.sitIn });
      },
      step(dt) {
        if (hypot(st.pos.x - ox - lx, st.pos.z - oz - lz) > 1.5 || st.mode !== 'walk') { exit(); return false; }
        const k = g.keys, f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0), sd = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
        const sp = k.has('ShiftLeft') ? 3.6 : 2.2;
        g.velVec.set(0, 0, 0);
        if (f || sd) {
          const a = st.camYaw + Math.PI - Math.atan2(sd, f), vx = Math.sin(a) * sp, vz = Math.cos(a) * sp;
          if (!hit(lx + vx * dt, lz)) lx += vx * dt;
          if (!hit(lx, lz + vz * dt)) lz += vz * dt;
          g.velVec.set(vx, 0, vz); const d = a - st.yaw; st.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 12);
        }
        st.pos.set(ox + lx, y, oz + lz); st.vy = 0; st.onGround = true;
        const pr = g.getPerson(); pr.position.copy(st.pos); pr.rotation.set(0, st.yaw, 0);
        // 카메라가 벽,천장 밖으로 나가지 않게 거리 줄이기
        const cp = Math.cos(st.camPitch), dx = Math.sin(st.camYaw) * cp, dz = Math.cos(st.camYaw) * cp, dy = Math.sin(st.camPitch);
        let m = 3; const W2 = room.W / 2 - 0.15, D2 = room.D / 2 - 0.15;
        if (dx) m = Math.min(m, ((dx > 0 ? W2 : -W2) - lx) / dx); if (dz) m = Math.min(m, ((dz > 0 ? D2 : -D2) - lz) / dz); if (dy > 0) m = Math.min(m, (room.H - 1.8) / dy);
        st.camDist = Math.max(0.6, m);
        return true;
      },
      out() {
        people?.dispose(); for (const m of nm) m.layers.disable(mod.LAYER);
        if (GR && R0) GR.render = R0; baseMask = baseRender = null; rs.remove(room.group); room.dispose(); cam.layers.mask = mask; st.camDist = camDist;
        st.pos.set(ent.x, ent.y, ent.z);
      },
    };
    // 셰이더 미리 컴파일: 실내 재질과 실내 조명 조합의 시민 재질을 화면이 가려진 동안 백그라운드로 컴파일해 두고(KHR_parallel_shader_compile), 준비되면 연다
    if (GR?.compile) try {
      for (const m of nm) rs.add(m); const pp = g.getPerson(), par = pp?.parent; if (pp) rs.add(pp);
      const ms = [...(GR.compile(rs, cam) || [])], props = GR.properties, t0 = performance.now();
      for (const m of nm) g.scene.add(m); if (pp && par) par.add(pp);
      while (performance.now() - t0 < 1500 && !ms.every(m => { const pr = props.get(m)?.currentProgram; return !pr || !pr.isReady || pr.isReady(); })) await new Promise(r => setTimeout(r, 16));
    } catch {}
    warming = false;
    st.seat = control; D.body.classList.add('ci-inside');
    (await indoor()).draw(c.icon + ' ' + c.name, [['x', T.inOut, () => exit()], ['', T.inPhone, () => { for (const t of ['keydown', 'keyup']) D.body.dispatchEvent(new KeyboardEvent(t, { code: 'KeyI', key: 'i', bubbles: true })); }]]);
    setTimeout(() => { fade.classList.remove('on'); sfx(kind === 'conv' ? 'chime' : 'door');
      if (kind === 'pc') g.toast(T.pcIn); g.toast(fmt(T.welcome, { s: c.name })); }, 120);
  }
  function exit() {
    if (!inside) return; const r = inside; inside = null; seatAt = null; r.out(); D.body.classList.remove('ci-inside');
    // 계산 안 하고 나가면 문 앞에서 계산한 것으로 (먹튀는 두지 않는다). 돈이 모자라면 다음에 달라는 말
    const owe = r.tab.reduce((a, b) => a + b[1], 0); if (owe) pay(owe, fmt(T.tabPaid, { w: won(owe) })).then(ok => { if (!ok) g.toast(T.tabShort); });
    if (basket.length) { basket = []; setTimeout(() => g.toast(T.basketDrop), 900); }
    ramen = null;
    fade.classList.add('on'); setTimeout(() => fade.classList.remove('on'), 350); sfx('door');
  }
  // 앉은 자세: 아바타 골격(Quaternius UpperLeg/LowerLeg) 또는 기본 인형 다리를 굽힙니다. avatar.update 뒤에 불려야 합니다.
  const bones = new WeakMap();
  function pose() {
    const p = g.getPerson();
    if (!p) return;
    p.position.set(seatAt.x, seatAt.y - (seatAt.lean ? 0.1 : J.seatDrop ?? 0.42), seatAt.z); p.rotation.set(0, seatAt.yaw, 0);
    if (seatAt.lean) return;
    // 모듈러 아바타는 자기 뼈 덧입히기로 앉는다(발 IK 보정 포함)
    const av = g.avatar?.(); if (av?.ready && p.getObjectByName('seoul-quaternius-avatar')?.visible) return void av.sit?.();
    let b = bones.get(p);
    if (!b) bones.set(p, b = ['UpperLeg.L', 'UpperLeg.R', 'LowerLeg.L', 'LowerLeg.R'].map(n => p.getObjectByName(n)));
    if (b[0]) { b[0].rotation.x = b[1].rotation.x = J.sitHip ?? -1.45; b[2].rotation.x = b[3].rotation.x = J.sitKnee ?? 1.5; }
    const u = p.userData; if (u.ll) { u.ll.rotation.x = u.rl.rotation.x = -1.5; }
  }

  function use() {
    if (open) { close(); return true; }
    if (seatAt && !cur) { seatAt = null; return true; }
    if (!cur) return !!inside || !!st.home?.active;
    const c = cur; cur = null; prompt.style.display = 'none'; lastPh = null;
    (c.run || act[c.kind])?.(c);
    return true;
  }

  // 공용 Esc 메뉴(src/ui/menu.js): 패널이 열려 있으면 바쁨, 조작 도움말 한 줄
  const ui = window.__game?.ui;
  ui?.addBusy?.(() => open || infoWin.classList.contains('on')); ui?.addHelp?.(T.helpT, T.help);
  return {
    register: p => providers.push(p),
    get open() { return open || infoWin.classList.contains('on'); }, get current() { return cur; },
    use, close, run: c => act[c.kind]?.(c), exitRoom: () => exit(), get inside() { return !!inside; }, people: () => inside?.people?.info(), peopleNear: (x, z) => { const o = []; inside?.people?.near(x, z, o); return o; },
    critic: async () => (await indoor()).critic(['.ci-prompt', '#ci-prompt', '#life-pill']), // run: 다른 모듈,테스트가 상호작용 하나를 바로 실행
    update(dt) {
      if (inside && st.mode !== 'walk') exit();
      // 안전장치: 실내가 아닌데 그리기가 실내에 묶여 있거나 카메라가 실내 층만 보면 바깥으로 되돌린다
      if (!inside && !entering) { const GR = window.__game?.renderer; if (GR?.render?.__ci && baseRender) GR.render = baseRender; if (baseMask != null) { g.camera.layers.mask = baseMask; baseMask = baseRender = null; } }
      if ((scanT -= dt) <= 0) { scanT = 0.15; scan(); if (open && !inside && openAt && hypot(st.pos.x - openAt[0], st.pos.z - openAt[1]) > 40) close(); }
      if (seatAt) pose();
      if (boostT > 0 && (boostT -= dt) <= 0) st.walkMul = 1;
      if (waitBus) {
        const tr = g.traffic();
        if (hypot(st.pos.x - waitBus.x, st.pos.z - waitBus.z) > 3 || st.mode !== 'walk') waitBus = null;
        else if (tr?.nearestBus?.(st.pos, 16)) { const f = waitBus.f || J.fare.bus; waitBus = null; pay(f).then(ok => { if (ok && tr.toggleBusRide()) g.toast(fmt(T.busBoard, { n: f.toLocaleString() })); }); }
      }
      if (crossL) {
        const p = st.pos, L = crossL;
        if (hypot(L[0] - p.x, L[1] - p.z) > (L[7] || 12) + 20) crossL = null;
        else if (g.npc()?.pedGo?.(p.x, p.z, L[0] - p.x, L[1] - p.z)) { crossL = null; g.toast(T.crossGo); }
      }
    },
  };
}
