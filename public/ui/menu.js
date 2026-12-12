// 공용 게임 메뉴(Esc), 설정, 도움말, 내 장소, 첫 방문 가이드. 마크업은 index.html(#ui-menu, #ui-coach), 스타일은 ui.css.
// 다른 기능 연결: __game.ui.addHelp(제목, [[설명, 키]]), __game.ui.addBusy(() => 내 창 열림 여부)
const LS = 'seoulworld.ui.v1', LP = 'seoulworld.lastpos.v1', D = document, $ = id => D.getElementById(id);
const ld = k => { try { return JSON.parse(localStorage.getItem(k)); } catch {} };
const sv = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const DEF = { q: '', bat: 0, sens: 1, inv: 0, zoom: 100, mini: 1, mup: 0, dock: 1, tips: 1, guide: 0, snd: 0, places: [] };
const MAXP = 12, MV = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export function createUi({ st, keys, env, map, toast, safeTeleport, nearestRoad, toLL, toXZ, anyOpen, P, snap, getPerson }) {
  const s = { ...DEF, ...ld(LS) }, busy = [anyOpen], extra = [], root = $('ui-menu'), coach = $('ui-coach');
  const save = () => sv(LS, s), where = () => $('where')?.textContent.trim() || '';
  const here = () => { const [a, o] = toLL(P.x, P.z); return { lat: +a.toFixed(5), lon: +o.toFixed(5) }; };
  const press = (code, shiftKey) => { for (const t of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(t, { code, shiftKey, key: code === 'Slash' ? '/' : code, bubbles: true })); };
  const isBusy = () => busy.some(f => { try { return f(); } catch {} });
  let tab = 'quick', isOpen = false, sndP = null;

  function apply() {
    st.sens = s.sens; st.invY = !!s.inv; st.fpsCap = s.bat ? 30 : 0;
    D.body.classList.toggle('ui-z', s.zoom !== 100); D.body.style.setProperty('--uiz', s.zoom / 100);
    st.miniUp = s.mup;
    for (const k of ['mini', 'keys']) { const e = $(k); if (e) e.style.display = s[k === 'keys' ? 'dock' : k] ? '' : 'none'; }
    // 도시 거리 소리(journey/city-sounds.js, 합성음): 켤 때만 불러옴, 기본 꺼짐
    if (s.snd || sndP) (sndP ||= import('../journey/city-sounds.js').then(m => m.createCitySounds({ P, st, toXZ }))).then(c => c.set(!!s.snd)).catch(() => {});
  }
  // 맥/PC 앱은 따로 고르지 않았으면 최고화질로 시작하고, 끊기면 아래 자동 규칙이 한 단계씩 낮춘다
  if (s.q) env.setQuality(s.q); else if (window.__koopApp === 'desktop') env.setQuality('ultra');
  // 자동에서만 해상도를 먼저 낮춘다. 10초 이상 여유가 있으면 원래 해상도로 복귀.
  let slowSaid = 0;
  setInterval(() => {
    if (!env.sampleFps?.(s.q || D.hidden || st.fpsCap ? 0 : window.__fps)) return;
    const cur = env.quality;
    if (cur === 'low') return;
    env.setQuality(cur === 'ultra' ? 'high' : cur === 'high' ? 'med' : 'low', true); if (!slowSaid++) toast('⚙️ 화면이 끊겨 화질을 한 단계 낮췄습니다 (메뉴, 설정)'); // 알림은 한 번만
  }, 2e3);
  apply();

  // 접속을 시작하면 바로 자동으로 돌아간다. 잠금은 이번 세션에만 적용한다.
  const sky = $('ui-sky');
  function showSky() {
    const solo = G()?.online?.status().state === 'offline';
    sky.hidden = !solo;
    if (!solo && env.pinnedTod) env.pinTod('');
    if (solo) for (const b of sky.querySelectorAll('button')) {
      const chosen = b.dataset.sky === env.pinnedTod;
      b.classList.toggle('on', chosen); b.setAttribute('aria-pressed', chosen);
    }
  }
  new MutationObserver(showSky).observe($('net-btn'), { childList: true });

  function render(t = tab) {
    tab = t;
    for (const b of root.querySelectorAll('.ui-tabs button')) b.classList.toggle('on', b.dataset.t === t);
    for (const b of root.querySelectorAll('.ui-body')) b.hidden = b.dataset.p !== t;
    const p = here();
    $('ui-where').textContent = where() || '알 수 없는 곳'; $('ui-ll').textContent = `${p.lat}, ${p.lon}`;
    $('ui-pn').textContent = s.places.length;
    $('ui-pl').innerHTML = s.places.map((q, i) => `<div class="ui-li"><div><b>${esc(q.n)}</b><small>${q.lat.toFixed(4)}, ${q.lon.toFixed(4)}</small></div><button type="button" class="ui-b pri" data-go="${i}">이동</button><button type="button" class="ui-b" data-rn="${i}">이름</button><button type="button" class="ui-b" data-del="${i}">삭제</button></div>`).join('');
    root.querySelector('.ui-empty').hidden = !!s.places.length;
    for (const g of root.querySelectorAll('.ui-seg')) for (const b of g.children) b.classList.toggle('on', b.dataset.v === String(s[g.dataset.s]));
    $('ui-favs').innerHTML = s.places.slice(0, 6).map((q, i) => `<button type="button" class="ui-b" data-go="${i}">⭐ ${esc(q.n)}</button>`).join('');
    for (const b of root.querySelectorAll('[data-g]')) { b.classList.toggle('on', !!s[b.dataset.g]); b.setAttribute('aria-pressed', !!s[b.dataset.g]); }
    const r = root.querySelector('[data-r]'); r.value = s.sens; r.nextElementSibling.textContent = s.sens.toFixed(1);
    if (t === 'set') showSky();
    if (t === 'quick') hub();
    if (t === 'help') $('ui-help').innerHTML = [...Object.values(window.__keyHelp || {}).map(([a, , rows]) => [a, rows]), ...extra]
      .map(([a, rows]) => `<section><h4>${esc(a)}</h4>${rows.map(([l, k]) => `<div><span>${esc(l)}</span><kbd>${esc(k)}</kbd></div>`).join('')}</section>`).join('');
  }

  // 홈: 내 기록 카드, 오늘의 목적지(날마다 바뀜, 도착하면 보상), 무작위 여행(무작위 명소), 세계 시뮬레이션 창 바로 열기
  const G = () => window.__game, day = (o = 0) => new Date(Date.now() + 324e5 - o * 864e5).toISOString().slice(0, 10);
  const TITLE = ['서울 새내기', '동네 탐험가', '골목 여행자', '도시 탐험가', '서울 가이드', '서울 마스터', '전국 유랑자'];
  // 전국: 오늘의 목적지는 예전 바로 가기 26곳(서울 16, 전국 10, 잘 그려지는 곳만), 무작위 여행은 여기에 전국 지도 명소와 공원(korea-atlas l, p)까지
  const spots = () => window.__jumpSpots || [];
  const doorSpots = () => [...spots(), ...(G()?.streamer?.korea?.places || []).filter(p => p.kind === 'l' || p.kind === 'p').map(p => [p.name.split(',')[0], p.x, p.z])];
  // 전국 시군구 도감: 서울 25구(퀘스트 도감)와 서울 밖 시군구(korea-atlas regions)를 위치판 이름으로 센다
  const regs = () => G()?.streamer?.korea?.regions || [], RTOT = () => 25 + (regs().length || 134);
  s.rg ||= {};
  setInterval(() => {
    const w = where(); if (!w || w.startsWith('서울') || D.hidden) return;
    const r = regs().find(r => w.startsWith(r.sido + ' ' + r.sigungu)); if (!r) return;
    const k = r.sido + ' ' + r.sigungu; if (s.rg[k]) return;
    s.rg[k] = day(); save(); G()?.ensureQuests?.().then(q => { q.addWon(2e3); toast(`🗺️ 새 지역 발견: ${k} (${(q.stats().visitedDistricts || 0) + Object.keys(s.rg).length}/${RTOT()}), 2,000원`); }).catch(() => {});
  }, 3e3);
  const goal = () => { const l = spots(), d = day(); let h = 0; for (const c of d) h = h * 31 + c.charCodeAt(0) | 0; return l.length ? l[Math.abs(h) % l.length] : null; };
  const km = (x, z) => { const m = Math.hypot(x - P.x, z - P.z); return m < 1e3 ? Math.round(m) + 'm' : (m / 1e3).toFixed(1) + 'km'; };
  if (s.pt?.d !== day()) s.pt = { d: day(), m: 0 };
  setInterval(() => { if (!D.hidden) { if (s.pt.d !== day()) s.pt = { d: day(), m: 0 }; s.pt.m++; save(); } }, 6e4);
  function hub() {
    G()?.streamer?.enableKorea?.();
    const g = goal(), done = s.dd === day();
    $('ui-today').innerHTML = g ? `<div><small>오늘의 목적지${s.ds > 1 ? ` <em>🔥 ${s.ds}일 연속</em>` : ''}</small><b>${done ? '✅ ' : '🎯 '}${esc(g[0])}</b><small>${done ? '오늘 도착 완료, 내일 새 목적지가 나와요' : `여기서 ${km(g[1], g[2])}, 도착하면 10,000원`}</small></div>`
      + `<div class="ui-acts">${done ? '' : '<button type="button" class="ui-b pri" data-a="mark">🧭 지도에 표시</button>'}<button type="button" class="ui-b" data-a="door">🎲 무작위 여행</button></div>` : '';
    const me = (q = {}) => {
      const xp = q.xp || 0, lv = Math.floor(Math.sqrt(xp / 150)) + 1, a = 150 * (lv - 1) ** 2, b = 150 * lv * lv;
      $('ui-me').innerHTML = `<div class="ui-av">${['🙂', '🎒', '🧭', '🦸', '🚀'][Math.min(4, lv >> 1)]}</div><div class="ui-mi"><b>Lv.${lv} <span>${TITLE[Math.min(6, lv - 1)]}</span></b><i><u style="width:${Math.round((xp - a) / (b - a) * 100)}%"></u></i><small>XP ${xp.toLocaleString()} / ${b.toLocaleString()}</small></div>`
        + `<div class="ui-st"><span><b>${(q.won || 0).toLocaleString()}원</b>지갑</span><span><b>${(q.visitedDistricts || 0) + Object.keys(s.rg).length}/${RTOT()}</b>지역 도감</span><span><b>${s.places.length}</b>내 장소</span><span><b>${s.pt.m}분</b>오늘</span></div>`;
    };
    me(); G()?.ensureQuests?.().then(q => isOpen && me(q.stats())).catch(() => {});
  }
  setInterval(() => {
    const g = goal(); if (!g || s.dd === day() || Math.hypot(g[1] - P.x, g[2] - P.z) > 80) return;
    s.ds = s.dd === day(1) ? (s.ds || 1) + 1 : 1; s.dd = day(); save();
    G()?.ensureQuests?.().then(q => q.addWon(1e4)).catch(() => {});
    if (map.dest?.label === g[0]) map.clearDest(); toast(`🎉 오늘의 목적지 ${g[0]} 도착! 10,000원${s.ds > 1 ? `, ${s.ds}일 연속` : ''}`);
  }, 2e3);
  const appOpen = id => G()?.phone?.().then(p => { if (!p.open) p.toggle(); p.go(id); });
  const SIM = {
    gov: () => G()?.governance?.open(), social: () => G()?.social?.open(), pop: () => G()?.population?.open(),
    econ: () => G()?.economy?.().then(() => appOpen('econ')), news: () => appOpen('news'),
  };

  function savePlace() {
    if (s.places.length >= MAXP) return toast(`내 장소는 ${MAXP}곳까지 저장됩니다`);
    const p = here(); s.places.unshift({ n: where() || `${p.lat}, ${p.lon}`, ...p }); save(); toast('⭐ 내 장소에 저장했습니다'); render('places');
  }
  const ACT = {
    save: savePlace,
    link() {
      const p = here(), u = `${location.origin}${location.pathname}?lat=${p.lat}&lon=${p.lon}&label=${encodeURIComponent(where())}`;
      const fb = () => { history.replaceState(null, '', u); toast('🔗 주소창에 위치 링크를 넣었습니다. 복사해 공유하세요'); };
      navigator.clipboard ? navigator.clipboard.writeText(u).then(() => toast('🔗 위치 링크를 복사했습니다. 열면 같은 곳에서 시작합니다'), fb) : fb();
    },
    unstuck() { const r = nearestRoad(P.x, P.z, 400); close(); r ? safeTeleport(r.x, r.z, '가까운 길') : toast('가까운 길을 찾지 못했습니다. 지도(M)에서 이동해 보세요'); },
    guide() { close(); startGuide(); },
    mark() { const g = goal(); if (!g) return; map.dest = { x: g[1], z: g[2], label: g[0] }; close(); toast(`🧭 오늘의 목적지 ${g[0]}, 지도에 표시했어요. Z를 누르면 자동으로 갑니다`); },
    door() { const l = doorSpots().filter(([, x, z]) => Math.hypot(x - P.x, z - P.z) > 300), r = l[Math.random() * l.length | 0]; if (!r) return; close(); toast('🎲 무작위 여행을 떠납니다...'); safeTeleport(r[1], r[2], r[0]); },
    photo() { close(); photo(1); },
    reset() { env.pinTod(''); Object.assign(s, { ...DEF, places: s.places, guide: 1 }); save(); env.setQuality(D.body.classList.contains('mb-touch') ? 'low' : 'high'); apply(); render(); },
  };

  root.addEventListener('click', e => {
    if (e.target === root) return close();
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset, g = b.parentElement.dataset.s;
    if (b.classList.contains('ui-x')) return close();
    if (d.t) return render(d.t);
    if (d.sky != null) { env.pinTod(d.sky); return showSky(); }
    if (d.k) { close(); return press(d.k, !!d.sh); }
    if (d.c) { close(); return $(d.c)?.click(); }
    if (d.a) return ACT[d.a]();
    if (d.sim) { close(); return SIM[d.sim]?.(); }
    if (d.go) { const q = s.places[+d.go], [x, z] = toXZ(q.lat, q.lon); close(); return safeTeleport(x, z, q.n, q.lat, q.lon); }
    if (d.del) { s.places.splice(+d.del, 1); save(); return render(); }
    if (d.g) { s[d.g] = s[d.g] ? 0 : 1; save(); apply(); return render(); }
    if (g) { s[g] = g === 'zoom' ? +d.v : d.v; save(); if (g === 'q' && d.v) env.setQuality(d.v); apply(); return render(); }
    if (d.rn) {
      const q = s.places[+d.rn], inp = D.createElement('input'); inp.className = 'ui-in'; inp.value = q.n; inp.maxLength = 30;
      b.parentElement.firstElementChild.replaceWith(inp); inp.focus(); inp.select();
      const done = ok => { if (ok && inp.value.trim()) { q.n = inp.value.trim(); save(); } inp.onblur = null; render(); };
      inp.onkeydown = ev => { if (ev.key === 'Enter') done(1); };
      inp.onblur = () => done(1);
    }
  });
  root.addEventListener('input', e => { if (e.target.dataset.r) { s.sens = +e.target.value; save(); apply(); render(); } });

  function open(t) {
    if (isOpen && (!t || t === tab)) return close();
    isOpen = true; keys.clear(); D.exitPointerLock?.(); root.classList.add('open'); coach.classList.add('dim'); render(t || tab);
  }
  function close() { isOpen = false; root.classList.remove('open'); coach.classList.remove('dim'); }

  // F1은 도움말. Esc는 마우스가 풀려 있고 다른 창이 없을 때 메뉴를 연다. 메뉴가 열린 동안 게임 키는 막는다.
  addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement?.tagName);
    if (typing && !root.contains(D.activeElement)) return;
    if (e.code === 'F1') { e.preventDefault(); e.stopImmediatePropagation(); return open('help'); }
    if (e.code === 'F2' || pm() && e.code === 'Escape' && !D.pointerLockElement) { e.preventDefault(); e.stopImmediatePropagation(); if (isOpen) close(); return photo(!pm()); }
    if (pm() && e.code === 'Enter') { e.preventDefault(); return shoot(); }
    if (e.code === 'Escape') {
      if (isOpen) { e.stopImmediatePropagation(); return close(); }
      if (!e.repeat && !D.pointerLockElement && !isBusy()) { e.stopImmediatePropagation(); open(); }
    } else if (isOpen && !e.code.startsWith('F')) e.stopImmediatePropagation();
  }, true);

  // 사진 모드: UI를 모두 숨기고 화면을 PNG로 저장 (F2 켜고 끄기, Enter 찍기). 폰은 공유 시트로 사진첩에 저장
  const pb = $('ui-photo'), pm = () => D.body.classList.contains('photo-mode');
  function photo(on) {
    D.body.classList.toggle('photo-mode', on);
    const me = getPerson?.(); if (me && !on) me.visible = st.mode !== 'drive';
    if (on) toast('📸 사진 모드: 구도를 잡고 찍기, F2나 Esc로 나가기');
  }
  function shoot() {
    const c = snap(), d = new Date(), p2 = n => String(n).padStart(2, '0');
    const name = `KO-OP_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`;
    pb.classList.remove('flash'); void pb.offsetWidth; pb.classList.add('flash');
    dispatchEvent(new CustomEvent('koop:act', { detail: { fx: 'flash', icon: '📸' } })); // 사진 소원(fx flash)은 어디서든 사진 한 장으로 이룬다
    c.toBlob(b => {
      if (!b) return toast('사진을 만들지 못했습니다');
      const f = new File([b], name, { type: 'image/png' });
      if (D.body.classList.contains('mb-touch') && navigator.canShare?.({ files: [f] })) return navigator.share({ files: [f] }).catch(() => {});
      const a = D.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4e3);
      toast('📸 ' + name + ' 저장');
    }, 'image/png');
  }
  // 공유 카드: 지금 화면을 바로 복사해 두고(다음 프레임이면 지워진다) 번들 밖 share 모듈을 읽어 후기와 함께 연다
  function share() {
    const c = snap(), cp = D.createElement('canvas'); cp.width = c.width; cp.height = c.height; cp.getContext('2d').drawImage(c, 0, 0);
    import(/* @vite-ignore */ new URL('share/share.js', D.baseURI).href).then(m => m.openShare({ shot: cp, where: where(), toast })).catch(() => toast('공유 창을 열지 못했습니다'));
  }
  pb.addEventListener('click', e => {
    const a = e.target.closest('button')?.dataset.p; if (!a) return;
    if (a === 'shot') shoot(); else if (a === 'share') share(); else if (a === 'x') photo(0); else { const me = getPerson?.(); if (me) me.visible = !me.visible; }
  });

  // 메뉴 막대 아래 추천 단축키: 지금 상황(걷기, 운전, 비행, 역 근처)에 맞는 키 3개. 누르면 실행, ✕로 끄고 설정에서 다시 켬
  const tipEl = $('ui-tips'), TIPS = {
    walk: [['G', '슈트 변신 후 비행', 'KeyG'], ['F', '차 타기', 'KeyF'], ['/', '장소 검색', 'Slash']],
    st: [['클릭', '역 안내로 승강장 보기'], ['U', '지하철 노선도', 'KeyU'], ['G', '슈트 변신 후 비행', 'KeyG']],
    drive: [['Z', '자동 주행', 'KeyZ'], ['Shift', '부스트'], ['F', '내리기', 'KeyF']],
    fly: [['Z', '자동 비행', 'KeyZ'], ['Shift', '최고 1000km/h'], ['G', '착지', 'KeyG']],
  };
  let tipK = '';
  setInterval(() => {
    const k = !s.tips || !s.guide || isOpen || pm() || coach.classList.contains('open') || D.body.classList.contains('mb-touch') || map.bigOpen || anyOpen() ? ''
      : st.mode === 'walk' && $('seoul-metro-prompt')?.style.display === 'block' ? 'st' : TIPS[st.mode] ? st.mode : 'walk';
    if (k === tipK) return; tipK = k; tipEl.hidden = !k; if (!k) return;
    tipEl.innerHTML = '<span>추천</span>' + TIPS[k].map(([kb, t, c]) => `<button type="button"${c ? ` data-k="${c}"` : ' disabled'}><kbd>${kb}</kbd>${t}</button>`).join('') + '<button type="button" class="x" aria-label="추천 단축키 끄기">✕</button>';
  }, 400);
  tipEl.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; b.blur();
    if (b.classList.contains('x')) { s.tips = 0; tipK = ''; tipEl.hidden = true; save(); render(); return toast('추천 단축키를 껐습니다. 메뉴, 설정에서 다시 켤 수 있어요'); }
    if (b.dataset.k) press(b.dataset.k);
  });

  // 미니맵 옆 작은 시계: 시민으로 살기 중이면 그 사람의 일과 시계, 아니면 지금 시간대(T)의 대표 시각부터 90초에 1시간씩 흐르다 시간대 끝에서 멈춘다. 누르면 시간대를 바꾼다
  const clk = $('ui-clock'), TH = { morning: [8.3, 10], noon: [12.5, 17], sunset: [18.4, 19.5], night: [20.2, 30.5] }, TI = { morning: '🌅', noon: '☀️', sunset: '🌇', night: '🌙' };
  let cT = '', cH = 0, cL = 0;
  // 하나의 게임 시계: 폰 상태 표시줄, 작은 소원, 생활 일기, 평년 기온, 택시가 모두 이 시각을 쓴다 (실제 날짜는 달력과 공휴일에만)
  //   순서: 디버그 __game.hour, 깃든 시민의 일과 시계(npc.simH), 이 미니맵 시계(하늘 시간대에서 흐르는 시각)
  const clockH = () => { const g = G(), o = +g?.hour, sm = g?.npc?.simH; return o >= 0 ? o % 24 : Number.isFinite(sm) ? sm % 24 : (cT ? cH : (TH[env.tod] || TH.noon)[0]) % 24; };
  setInterval(() => {
    const t = env.tod, b = TH[t] || TH.noon, sim = G()?.npc?.simH, now = performance.now(); if (G() && !G().clockH) G().clockH = clockH;
    cH = t !== cT ? b[0] : Math.min(b[1] - .02, cH + (now - cL) / 9e4); cT = t; cL = now;
    const h = (sim ?? cH) % 24, tx = `<i>${env.pinnedTod ? '🔒' : TI[t] || '🕐'} </i>${String(~~h).padStart(2, '0')}:${String(~~(h % 1 * 60)).padStart(2, '0')}`;
    if (clk.dataset.t !== tx) clk.innerHTML = clk.dataset.t = tx; clk.hidden = false; // 그림은 <i> (세로 폰은 좁아 숫자만)
  }, 1e3);
  clk.onclick = () => { clk.blur(); env.cycleTod(); };

  // 창(메뉴, 지도, 폰, 검색 등)이 열려 있으면 body.ui-modal: 떠 있는 안내, 뉴스 띠, 기분 알약을 숨긴다 (ui.css)
  setInterval(() => { const m = !!(isOpen || map.bigOpen || isBusy() || D.querySelector('#ph.on')); D.body.classList.toggle('ui-modal', m); if (m) window.__meModal = performance.now(); }, 300); // 창이 열린 마지막 시각: 성격 질문 카드는 닫고 20초 쉰다 (god/me.js)

  // 시작 화면의 이어하기용 지난 위치
  setInterval(() => { if (!D.hidden) sv(LP, { ...here(), n: where() }); }, 15e3);

  // 첫 방문 가이드: 해당 행동을 하면 다음 단계, 25초가 지나도 넘어간다. 걷기는 이동 키나 스틱을 1초 누르면 된다
  let tm = 0;
  function startGuide() {
    clearInterval(tm);
    const p0 = [P.x, P.z, st.camYaw + st.camPitch], steps = [...$('uc-steps').children], dots = coach.querySelectorAll('.uc-dots i');
    const DONE = [
      () => (held += MV.some(k => keys.has(k)) ? dt : 0) >= 1 || Math.hypot(P.x - p0[0], P.z - p0[1]) > 8, () => Math.abs(st.camYaw + st.camPitch - p0[2]) > .8,
      () => map.bigOpen || anyOpen(), () => isOpen, () => st.mode !== 'walk', // 탈것은 맨 뒤로: 깃든 시민의 하루(걷기, 둘러보기, 찾아가기)부터 (7차 비평)
    ];
    let i = 0, t0 = performance.now(), held = 0, dt = 0, last = t0;
    const show = () => { steps.forEach((e, k) => { e.hidden = k !== i; dots[k].className = k < i ? 'ok' : k === i ? 'on' : ''; }); $('uc-n').textContent = `${i + 1}/${steps.length}`; };
    const end = () => { clearInterval(tm); coach.classList.remove('open'); s.guide = 1; save(); };
    coach.querySelector('button').onclick = end;
    coach.classList.add('open'); show();
    tm = setInterval(() => {
      // 실제 흐른 시간으로 센다: 25초는 단계 시작 시각부터 (화면이 느려 타이머가 띄엄띄엄 돌아도 늦어지지 않게)
      const n = performance.now(); dt = Math.min(1, (n - last) / 1e3); last = n;
      if (!DONE[i]() && n - t0 < 25e3) return;
      coach.classList.add('pass'); setTimeout(() => coach.classList.remove('pass'), 450);
      if (++i >= steps.length) { toast('준비 끝! 즐거운 여행 되세요'); return end(); }
      t0 = n; show();
    }, 250);
  }
  // 시작 화면이 닫힌 뒤에만 (다른 모듈이 메뉴를 시작 전에 미리 불러도 가이드가 제목 화면 위에 뜨지 않게)
  if (!s.guide) { const w = setInterval(() => { const l = $('loading'); if (l && getComputedStyle(l).display !== 'none') return; clearInterval(w); setTimeout(startGuide, 1500); }, 500); }

  return {
    open, close, startGuide, settings: s, photo,
    get isOpen() { return isOpen; },
    addHelp(title, rows) { extra.push([title, rows]); if (isOpen && tab === 'help') render(); },
    addBusy: fn => busy.push(fn),
  };
}
