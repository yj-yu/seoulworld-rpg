// 인게임 스마트폰 (I 키): 왼쪽에서 꺼내는 폰과 도시 앱. 지연 로드 청크라 부팅 JS에 들어가지 않는다.
// 정류장, 대여소, 역 위치는 실제 데이터(Overture Maps, 서울 지하철 좌표). 지하철 도착은 실제 시간표, 버스 노선과 배차는 서울 BIS 실제 자료
// (public/data/seoul-*-real.json, 없으면 OSM 노선 번호와 배차 간격 예상치). 버스 도착 시간과 자전거 수는 예상치다.
// Vite 번들 밖 모듈(public/llm, public/interact와 같은 방식): 처음 폰을 꺼낼 때 한 번 받는다. 자전거에 쓰는 three.js 클래스 7개만 main.js가 넘겨 준다(트리셰이킹 유지).
// 화면 문구와 요금표는 public/data/phone.json.
const D = document, mkEl = (t, p, par) => { const e = D.createElement(t); if (p) Object.assign(e, p); par?.appendChild(e); return e; };
const ldJ = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } }, svJ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const fmt = (s, v) => String(s || '').replace(/\{(\w+)\}/g, (_, k) => v[k] ?? ''), U = p => new URL(p, D.baseURI).href;
const { hypot: H, round: R, floor: F, max: X, min: N, sin, cos, atan2, ceil, sqrt, PI } = Math;
const KEY = 'seoulworld-rpg.phone.v1', $ = id => D.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const mix = h => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ h >>> 16) >>> 0; }, mh = s => mix(hash(s));
const nextArr = (seed, h) => h - (Date.now() / 1e3 + hash(seed) % h) % h;
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', cho = s => s.replace(/[가-힣]/g, c => CHO[F((c.charCodeAt(0) - 44032) / 588)]);
const norm = s => s.toLowerCase().replace(/\s+/g, ''), match = (t, q) => !q || norm(t).includes(q) || cho(norm(t)).includes(q);
// 폰 시계는 게임 시계(__game.clockH: 깃든 시민의 일과 시계, 미니맵 시계)와 같다. 없을 때만 실제 한국 시각. 날짜(달력, 공휴일)는 실제 날짜
const kst = () => { const h = window.__game?.clockH?.(); if (!(h >= 0)) return new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }); const m = Math.floor(h * 60) % 1440; return String(m / 60 | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

// src/transit-points.js parseTransitPoints 복제 (STPT v1, Overture Maps 정류장, 대여소 점). 번들 밖이라 직접 읽는다.
// STPT v2 (빌드가 dist에서 바꿈, scripts/pack-chunks-v2.mjs): x, z, 이름 번호를 앞 점과의 차이(int16 감김, zigzag)로, 아래 바이트 줄과 위 바이트 줄로 나눠 둔다. v1 배치로 되돌린다
const stpt1 = (ab, o0 = 0, len = ab.byteLength) => {
  const s = new Uint8Array(ab, o0, len), t = s.slice(), n = new DataView(t.buffer).getUint32(8, true), oN = 16 + n * 5 + (n & 1);
  t[4] = 1; t[5] = 0;
  for (const o of [16, 16 + n * 2, oN]) for (let i = 0, p = 0; i < n; i++) { const z = s[o + i] | s[o + n + i] << 8; p = (p + (z & 1 ? -(z + 1) / 2 : z / 2)) & 65535; t[o + i * 2] = p & 255; t[o + i * 2 + 1] = p >> 8; }
  return t.buffer;
};
const parseSTPT = ab => {
  if (ab.byteLength > 16 && new Uint8Array(ab)[4] === 2) ab = stpt1(ab);
  const dv = new DataView(ab); if (ab.byteLength < 16 || dv.getUint32(0, true) !== 0x54505453 || dv.getUint16(4, true) !== 1) return null;
  const step = dv.getUint16(6, true) / 1000, count = dv.getUint32(8, true), nb = dv.getUint32(12, true);
  const oZ = 16 + count * 2, oK = oZ + count * 2, oN = oK + count + (count & 1), oS = oN + count * 2;
  if (!count || ab.byteLength < oS + nb) return null;
  const names = new TextDecoder().decode(new Uint8Array(ab, oS, nb)).split('\n'), pts = [];
  for (let i = 0; i < count; i++) pts.push({ k: dv.getUint8(oK + i), x: dv.getInt16(16 + i * 2, true) * step, z: dv.getInt16(oZ + i * 2, true) * step, name: names[dv.getUint16(oN + i * 2, true)] || '' });
  return pts;
};

export async function createPhone({ G, THREE, assetUrl = U, toast, safeTeleport, toggleCar, ws = {} }) {
  D.head.appendChild(mkEl('link', { rel: 'stylesheet', href: U('phone/phone.css') }));
  const J = await fetch(new URL('data/phone.json', D.baseURI)).then(r => r.json()), T = J.t, FA = J.fare, f = (k, v) => fmt(T[k], v);
  const won = n => n.toLocaleString() + T.won, dist = m => (m < 1e3 ? R(m) + 'm' : (m / 1e3).toFixed(1) + 'km');
  const mmss = s => (s < 60 ? `<em>${s < 45 ? T.soon : F(s) + T.sec}</em>` : `<em>${F(s / 60)}${T.min}</em> ${F(s % 60)}${T.sec}`);
  const st = G.st, P = st.pos, O = G.manifest.origin, toXZ = (la, lo) => [(lo - O.lon) * O.kx, -(la - O.lat) * O.kz];
  const sv = ldJ(KEY, {}), save = () => svJ(KEY, sv);
  sv.msgs ||= []; sv.shots ||= [];
  // 연락처, 메시지, 집, 전화번호는 지금 깃든 몸의 것이다 (public/god/body.js). 사진, 소리, 배경 같은 설정은 신(플레이어)의 것으로 남는다
  addEventListener('koop:body-save', save);
  addEventListener('koop:body', () => { const o = ldJ(KEY, {}); for (const k of ['ct', 'msgs', 'unread', 'home', 'num', 'fam']) { if (o[k] === undefined) delete sv[k]; else sv[k] = o[k]; } sv.ct ||= []; sv.msgs ||= []; save(); try { refresh(); } catch {} });
  const dd = p => H(p.x - P.x, p.z - P.z), dir = p => J.dir[(R(atan2(p.x - P.x, P.z - P.z) / (PI / 4)) + 12) % 8];
  const near = (arr, n, r = Infinity) => arr.map(p => [dd(p), p]).filter(a => a[0] < r).sort((a, b) => a[0] - b[0]).slice(0, n);
  const msg = (from, t, u) => { sv.msgs.unshift({ from, t, u, at: Date.now() }); sv.msgs.length = N(sv.msgs.length, 30); sv.unread = (sv.unread || 0) + 1; save(); };

  // 업적: 폰에서 한 일을 세고(sv.cnt), 목표에 닿으면 보상을 지갑에 넣는다. 목록과 보상은 phone.json ach.
  sv.cnt ||= {}; sv.ach ||= [];
  const achVal = k => k === 'chat' ? sv.ct.filter(c => !c.r).length : k === 'home' ? +!!(sv.home && !sv.home.own) : /* 업적은 신의 것: 깃든 몸이 원래 가진 지인과 집은 세지 않는다 */ k === 'gu' ? data.q?.stats?.().visitedDistricts || 0 : sv.cnt[k] || 0;
  const cnt = (k, n = 1, mx) => { sv.cnt[k] = mx ? X(sv.cnt[k] || 0, n) : (sv.cnt[k] || 0) + n; save(); achCheck(); };
  function achCheck() {
    for (const [id, e, n, , k, g, w] of J.ach) if (!sv.ach.includes(id) && achVal(k) >= g) {
      sv.ach.push(id); save(); toast(f('achT', { e, n }));
      if (w && data.q) { data.q.addWon(w); msg('🏆 ' + T.ach, f('achMsg', { n, p: won(w) })); }
    }
  }
  // 길안내 음성: 브라우저 음성 합성(ko-KR). 설정은 지도 앱에서 켜고 끈다.
  sv.voice ??= 1;
  const speak = t => { try { if (!sv.voice || !window.speechSynthesis) return; const u = new SpeechSynthesisUtterance(t); u.lang = 'ko-KR'; u.rate = 1.05; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch {} };
  const relDir = a => Math.abs(a) > 2.4 ? T.vBack : a > .5 ? T.vRight : a < -.5 ? T.vLeft : T.vFwd;

  // 데이터: 장소 색인, 지하철(노선 순서 포함), 정류장/대여소 점. 필요할 때 한 번만 받는다.
  const data = {}, need = (k, fn) => { if (!(k in data)) { data[k] = undefined; fn().then(v => { data[k] = v; refresh(); }, () => { data[k] = null; }); } return data[k]; };
  let places = null;
  const allPlaces = () => places ||= [
    ...(G.manifest.places || []).map(p => { const [e, k] = J.kind[p.kind] || J.kind.place; return { name: p.name, x: p.x, z: p.z, e, k }; }),
    ...(ws.heroLandmarks || []).map(l => { const [x, z] = toXZ(l.lat, l.lon); return { name: l.name, x, z, e: '⭐', k: T.landmark + (l.gu || '') }; }),
    ...(G.manifest.namedBuildings || []).map(b => ({ name: b[3], x: b[0], z: b[1], e: '🏢', k: T.bldg.trim(), h: R(b[2]) })), // 목록에는 높이를 쓰지 않는다 (거리와 헷갈림), 부동산 시세에만
  ];
  const find = (q, n = 30) => {
    q = norm(q);
    if (!q) return near(allPlaces(), n, 3e3);
    const out = []; for (const p of allPlaces()) if (match(p.name, q)) out.push([dd(p), p]);
    return out.sort((a, b) => a[0] - b[0]).slice(0, n);
  };
  const subway = () => need('sub', async () => {
    const [s, j] = await Promise.all([G.ensureSubway(), fetch(U('data/subway-stations.json')).then(r => r.json())]);
    return { list: s.stations.map(t => ({ s: t, name: t.name, x: t.exitX ?? t.x, z: t.exitZ ?? t.z })), lines: j.lines || {}, routes: j.routes || {}, links: j.links || {}, raw: (j.stations || []).map(t => { const [x, z] = toXZ(t.lat, t.lon); return { ...t, x, z }; }), rideTo: t => s.rideTo(t) };
  });
  const tp = () => need('tp', async () => {
    const t = parseSTPT(await fetch(assetUrl('data/seoul-transit-points.bin')).then(r => r.arrayBuffer())); if (!t) return null;
    const bus = [], bike = [];
    for (const p of t) if (p.k < 2) (p.k ? bike : bus).push(p);
    return { bus, bike };
  });
  // 서울 실제 대중교통(journey/seoul-transit-core.js, scripts/build-seoul-transit-real.mjs): 버스 노선, 배차, 첫차, 막차, 정류소 승하차와 지하철 시간표,
  // 역 승하차. 파일이 없으면 null 이라 아래 앱은 OSM 노선 번호(버스)나 배차 간격 예상치(지하철)로 돌아간다. TC 는 코어 모듈(시각, 시간표 함수)
  let TC = null;
  const core = async () => (TC ||= await import(U('journey/seoul-transit-core.js')));
  const rBus = () => need('rbus', async () => (await core()).loadBusReal(assetUrl('data/seoul-bus-real.json')));
  const rSub = () => need('rsub', async () => (await core()).loadSubwayReal(assetUrl('data/seoul-subway-real.json')));
  // 실제 버스 자료가 없을 때: 정류장 쉘터 글자와 같은 OSM 정류장(public/busb 4 km 타일, route_ref 실제 노선 번호). 플레이어 둘레 3x3 타일
  const osmStops = () => {
    const gx = F(P.x / 4000), gz = F(P.z / 4000), k = 'osmb' + gx + ',' + gz;
    return need(k, async () => {
      const ix = (await fetch(U('data/bus-boards.json')).then(r => r.json())).s || [], ks = [];
      for (let i = 0; i < ix.length; i += 2) if (Math.abs(ix[i] - gx) <= 1 && Math.abs(ix[i + 1] - gz) <= 1) ks.push(ix[i] + '_' + ix[i + 1]);
      const out = [];
      for (const o of await Promise.all(ks.map(t => fetch(U(`busb/b_${t}.json`)).then(r => r.json(), () => ({})))))
        for (const c in o) for (const [x, z, name, ref, rs] of o[c]) out.push({ x, z, name, ref, rs: rs ? rs.split(';') : [] });
      return out;
    });
  };
  // OSM 노선 번호의 차체 색 무리(서울 시내버스 번호 체계): 3자리 간선, 9xxx와 M 광역, 4자리와 마을버스 지선, 2자리 순환
  const osmColor = no => /^\d{3}$/.test(no) ? 'blue' : /^(9\d{3}|M\d+)$/.test(no) ? 'red' : /^\d{2}[A-Z]?$/.test(no) ? 'yellow' : 'green';
  const inSvc = (r, now) => { const t = now < 180 ? now + 1440 : now; return !(r.first >= 0) || !(r.last >= 0) || (t >= r.first && t <= r.last); };
  const ymTxt = ym => (ym ? f('ymFmt', { y: String(ym).slice(0, 4), m: +String(ym).slice(4, 6) }) : T.noYm);
  const crowdTxt = (v, q, key) => (v >= 0 && q ? f(key, { n: R(v).toLocaleString(), c: T.crowd[TC.crowdLevel(v, q)] }) : '');
  const quests = () => need('q', () => G.ensureQuests());
  const pay = (w, what) => {
    const q = data.q; if (!q) { toast(T.noWallet); quests(); return false; }
    if (!q.addWon(-w)) { toast(f('poor', { w: what, f: won(w), b: won(q.state.won) })); return false; }
    return true;
  };

  // 가게(공공데이터 상가정보, 청크별 s_*.json: [x, z, 각도, 업종, 이름]). 업종 0 음식, 4 생활서비스(공인중개사 포함).
  const shopC = new Map(), shops = () => {
    const tx = F(P.x / 500), tz = F(P.z / 500), k = 'sh' + tx + ',' + tz;
    return need(k, async () => {
      const out = [];
      await Promise.all([-1, 0, 1].flatMap(a => [-1, 0, 1].map(async b => {
        const key = `${tx + a},${tz + b}`, f = G.manifest.chunks?.[key]?.sFile; if (!f) return;
        if (!shopC.has(key)) shopC.set(key, fetch(assetUrl('chunks/' + f)).then(r => (r.ok ? r.json() : []), () => []));
        for (const r of await shopC.get(key)) if (r[4] && r[4] !== '업소명없음') out.push({ x: r[0], z: r[1], c: r[3], name: r[4] });
      })));
      return out;
    });
  };
  const menuOf = n => J.menu.find(m => !m[0] || new RegExp(m[0], 'i').test(n));

  // 음악: Web Audio로 코드 진행, 베이스, 멜로디, 드럼을 실시간 합성한다 (음원 파일 없음).
  let ac = null, out = null, mus = null, vol = sv.vol ?? .5;
  const hz = m => 440 * 2 ** ((m - 69) / 12);
  const tone = (f, t, d, type, v) => {
    const o = ac.createOscillator(), e = ac.createGain(); o.type = type; o.frequency.value = f;
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(v, t + .02); e.gain.exponentialRampToValueAtTime(.0008, t + d);
    o.connect(e).connect(out); o.start(t); o.stop(t + d + .05);
  };
  let nz = null;
  const hit = (t, d, v, hp) => {
    nz ||= (() => { const b = ac.createBuffer(1, ac.sampleRate * .3, ac.sampleRate), c = b.getChannelData(0); for (let i = 0; i < c.length; i++) c[i] = Math.random() * 2 - 1; return b; })();
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), e = ac.createGain(); s.buffer = nz; f.type = 'highpass'; f.frequency.value = hp;
    e.gain.setValueAtTime(v, t); e.gain.exponentialRampToValueAtTime(.0008, t + d); s.connect(f).connect(e).connect(out); s.start(t); s.stop(t + d);
  };
  const kick = t => { const o = ac.createOscillator(), e = ac.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + .16); e.gain.setValueAtTime(.5, t); e.gain.exponentialRampToValueAtTime(.001, t + .22); o.connect(e).connect(out); o.start(t); o.stop(t + .25); };
  // 곡 사이(SONG_S 초마다 한 곡이 끝난 셈): 지역 상식이 켜졌으면(기본 켜짐) 9초 소리를 줄이고 koop:song-break. 광역시면 여정 라디오 칸에 그 도시 사실 한 가지(journey/trivia-core.js)
  const SONG_S = 150;
  const songBreak = name => {
    const o = out; o.gain.setTargetAtTime(vol * .15, ac.currentTime, .4);
    setTimeout(() => { if (out === o && mus) o.gain.setTargetAtTime(vol * .5, ac.currentTime, .6); }, 9000);
    globalThis.dispatchEvent?.(new CustomEvent('koop:song-break', { detail: { song: name } }));
  };
  const playMusic = i => {
    stopMusic(); ac ||= globalThis.__koopAC ||= new AudioContext(); ac.resume();
    out = ac.createGain(); out.gain.value = vol * .5; out.connect(ac.destination);
    const [name, bpm, wave, prog, scale, sw] = J.music[i], e8 = 30 / bpm; let t = ac.currentTime + .08, n = 0, seed = 7, t0 = ac.currentTime;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    mus = { i, name, id: setInterval(() => {
      if (ac.currentTime - t0 >= SONG_S) { t0 = ac.currentTime; if (sv.triv !== 0) songBreak(name); }
      while (t < ac.currentTime + .35) {
        const ch = prog[F(n / 16) % prog.length], b = n % 16, sv8 = b % 2 ? e8 * (sw - .5) * .6 : 0, tt = t + sv8;
        if (!b) for (const m of ch) tone(hz(m), tt, e8 * 15, wave === 'sawtooth' ? 'triangle' : wave, .045);
        if (b % 4 === 0) tone(hz(ch[0] - 24), tt, e8 * 3.4, 'sine', .22);
        if (b % 2 === 0 && rnd() < .55) { const r = ch[0] + 12, deg = scale[F(rnd() * scale.length)]; tone(hz(r + deg), tt, e8 * (1 + F(rnd() * 3)), wave, .05); }
        if (b % 8 === 0) kick(tt); if (b % 8 === 4) hit(tt, .18, .16, 1200); hit(tt, .05, b % 2 ? .035 : .06, 6000);
        t += e8; n++;
      }
    }, 90) };
    toast('🎵 ' + name); refresh();
  };
  const stopMusic = () => { if (!mus) return; clearInterval(mus.id); out?.gain.setTargetAtTime(0, ac.currentTime, .08); mus = null; refresh(); };

  // 배달: 주문 후 거리만큼 기다리면 도착
  let pick = null, order = null;
  // 길안내: 화면 위쪽 나침반 칩, 카메라 기준 방향 화살표.
  let nav = null;
  const navEl = mkEl('div', { id: 'ph-nav', innerHTML: '<i>⬆</i><span></span><small></small>' }, D.body);
  const setNav = p => { nav = p && (p.live ? p : { name: p.name, x: p.x, z: p.z, meet: p.meet }); navEl.style.display = nav ? 'flex' : 'none'; if (nav) { nav.th = J.vTh.findIndex(t => t < dd(nav)); toast(f('navGo', { n: nav.name })); speak(f('vStart', { n: nav.name, d: dist(dd(nav)).replace('km', T.vKm).replace('m', T.vM) })); } };

  // 따릉이: 걷기 속도를 자전거 속도로 바꾸고(walking.js st.bike) 발 아래에 자전거를 붙인다(st.onWalk).
  let bikeM = null; const wheels = [];
  const mkBike = () => {
    const g = new THREE.Group(), M = c => new THREE.MeshStandardMaterial({ color: c, roughness: .55 }), gr = M(0x2fa84f), bk = M(0x1f2937), wh = M(0xf1f5f9);
    const V = (a, b, c) => new THREE.Vector3(a, b, c), seg = (a, b, m = gr, r = .026) => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 6), m);
      c.position.copy(a).add(b).multiplyScalar(.5); c.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); g.add(c);
    };
    for (const z of [-.52, .52]) {
      const p = new THREE.Group(), t = new THREE.Mesh(new THREE.TorusGeometry(.31, .035, 6, 20), bk);
      t.rotation.y = PI / 2; p.add(t, new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, .09, 8).rotateZ(PI / 2), wh)); p.position.set(0, .34, z); g.add(p); wheels.push(p);
    }
    seg(V(0, .34, -.52), V(0, .3, 0)); seg(V(0, .3, 0), V(0, .84, -.14)); seg(V(0, .34, -.52), V(0, .8, -.12));
    seg(V(0, .3, 0), V(0, .76, .4)); seg(V(0, .34, .52), V(0, .98, .38), bk, .022); seg(V(-.26, .98, .36), V(.26, .98, .36), bk, .018);
    const box = (w, h, d, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(0, y, z); g.add(b); };
    box(.17, .06, .27, .87, -.15, bk); box(.34, .2, .26, .86, .64, wh);
    g.traverse(o => { o.castShadow = true; }); G.scene.add(g); return g;
  };
  const onWalk = (person, mv) => {
    bikeM.position.copy(person.position); bikeM.rotation.y = st.yaw; bikeM.visible = true;
    for (const w of wheels) w.rotation.x = st.walkPhase / .53;
    const u = person.userData, s = sin(st.walkPhase * .5) * (mv ? .42 : 0);
    person.position.y += .12; u.la.rotation.x = u.ra.rotation.x = -1.05; u.ll.rotation.x = -.95 + s; u.rl.rotation.x = -.95 - s;
  };
  const bikeOn = on => { st.bike = on; st.onWalk = on ? onWalk : null; if (on) (bikeM ||= mkBike()).visible = true; else if (bikeM) bikeM.visible = false; };
  if (sv.bike) bikeOn(true);

  // 택시: 호출, 배차 5초 뒤 탑승, 목적지까지 이동.
  let trip = null;
  const taxiFare = p => R((FA.taxi + X(0, ceil((dd(p) * 1.3 - 1600) / 131)) * 100) * (G.env.tod === 'night' ? 1.2 : 1) / 100) * 100;
  const callTaxi = p => {
    if (trip) return toast(T.taxiBusy);
    if (dd(p) < 300) return void (close(), setNav(p)); // 300m 안은 택시 대신 걸어서 길안내: 폰을 닫아 길이 보이게, 답은 화면 알림으로
    const fare = taxiFare(p); if (!pay(fare, T.taxi)) return;
    const plate = f('plate', { a: 10 + hash(p.name) % 80, b: 1000 + hash(p.name + 'n') % 9000 });
    trip = { p, fare, plate, t: performance.now() + 5e3 }; close(); toast(f('taxiOk', { p: plate })); // 폰을 닫고 배차 답은 화면 알림으로, 5초 뒤 출발
  };
  const fl = mkEl('div', { id: 'ph-fl' }, D.body);
  const ride = async () => {
    const { p, fare, plate } = trip;
    fl.style.background = '#000'; fl.style.opacity = 1; close();
    await new Promise(r => setTimeout(r, 450)); await safeTeleport(p.x, p.z, p.name);
    fl.style.opacity = 0; trip = null; if (nav && H(nav.x - p.x, nav.z - p.z) < 60) setNav(null);
    msg('🚕 ' + T.taxi, f('taxiDone', { p: plate, n: p.name, f: won(fare) })); cnt('taxi');
  };

  // 카메라: 지금 화면을 찍어 폰 앨범(최대 12장)에 저장한다.
  const fulls = new Map();
  const snap = () => {
    const r = G.renderer, c = r.domElement; r.render(G.scene, G.camera);
    const fc = mkEl('canvas', { width: c.width, height: c.height }), x = fc.getContext('2d'), fx = J.camF[sv.fx || 0];
    x.filter = fx[2]; x.drawImage(c, 0, 0); x.filter = 'none';
    if (fx[3]) { const g = x.createRadialGradient(c.width / 2, c.height / 2, N(c.width, c.height) * .35, c.width / 2, c.height / 2, H(c.width, c.height) * .55); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${fx[3]})`); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); }
    if (sv.stamp) { const z = R(c.height / 22); x.font = `700 ${z}px ui-monospace, monospace`; x.textAlign = 'right'; x.fillStyle = '#ffb347'; x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 4; x.fillText(new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }), c.width - z, c.height - z); }
    const full = fc.toDataURL('image/jpeg', .9), s = N(c.width, c.height), t = mkEl('canvas', { width: 240, height: 240 });
    t.getContext('2d').drawImage(fc, (c.width - s) / 2, (c.height - s) / 2, s, s, 0, 0, 240, 240);
    const id = Date.now();
    sv.shots.unshift({ id, where: $('where')?.textContent || '', img: t.toDataURL('image/jpeg', .72) }); sv.shots.length = N(sv.shots.length, 12); fulls.set(id, full); save();
    fl.style.background = '#fff'; fl.style.opacity = .85; setTimeout(() => (fl.style.opacity = 0), 90);
    if (data.q?.activeMission?.kind === 'photo') data.q.capturePhoto();
    toast(T.snapT); cnt('shot'); refresh();
  };

  // 화면 틀
  const root = mkEl('div', { id: 'ph', innerHTML: '<div class=ph-b><div class=ph-s><div class=ph-st><span></span><span>5G 🔋</span></div><div class=ph-nt role=status></div><div class=ph-v></div><div class=ph-hb></div></div></div>' }, D.body);
  const scr = root.querySelector('.ph-s'), view = root.querySelector('.ph-v'), tm = root.querySelector('.ph-st span');
  let open = false, cur = null, acts = [], q = '';
  const A = fn => (acts.push(fn), acts.length - 1);
  const btn = (l, fn, c = '', dis) => `<button class="btn ${c}" data-k=${A(fn)}${dis ? ' disabled' : ''}>${l}</button>`;
  const row = (e, t, s, r, fn) => `<button class=row data-k=${A(fn)}><span class=e>${e}</span><span class=t><b>${esc(t)}</b>${s ? `<small>${s}</small>` : ''}</span><span class=r>${r || ''}</span></button>`;
  const card = (h, b) => `<div class=card><h4>${h}</h4>${b}</div>`, m = s => `<span class=m>${s}</span>`, note = s => `<div class=note>${s}</div>`;
  const arr = (a, b) => `<div class=arr><span>${a}</span><span>${b}</span></div>`, h4 = s => `<h4 style="margin:12px 2px 6px">${s}</h4>`;
  const wait = card('', m(T.loading)), stnNav = n => ({ ...n, name: n.name + T.stnSfx });
  const lnB = (id, L) => `<span class=ln style="background:${L[id]?.color || '#64748b'}">${esc(String(id).replace('신분당', '신'))}</span>`;
  // 영어 화면: 장소 이름은 사전이나 로마자로 (번역기는 이름처럼 보이지 않는 이름을 한국어로 둠, 4차 비평: 택시 목적지 19곳 중 7곳 한국어)
  const nm = t => (window.__i18n?.on && /[가-힣]/.test(t) ? window.__i18n.en(t) : t);
  const once = l => { const s = new Set(); return l.filter(([, p]) => !s.has(nm(p.name)) && s.add(nm(p.name))); }; // 이름이 같은 곳은 가까운 하나만 (5차 비평)
  const placeRows = (fn, extra, pick = l => l) => pick(once(find(q))).map(([d, p]) => row(p.e, nm(p.name), `${esc(p.k)}<span>, </span>${dir(p)}${T.dirSfx}`, dist(d) + (extra ? '<br>' + extra(p) : ''), () => fn(p))).join('') || note(T.none);
  const search = ph => `<input id=ph-q placeholder="${ph}" value="${esc(q)}" autocomplete=off><div id=ph-l></div>`;
  const shut = fn => () => { close(); fn(); };

  // 메시지 앱: 시민과 주고받는 대화(npc 모듈의 대본 대화, 또는 사용자가 켠 브라우저 LLM)와 프로필 옆 창.
  // 시민은 Nemotron-Personas-Korea 합성 페르소나라 실존 인물이 아니다.
  const npcR = () => need('npc', () => G.ensureNpc().then(n => n.readyPromise.then(() => n)));
  const face = n => n.age < 14 ? '🧒' : n.age >= 62 ? (n.sex === '여자' ? '👵' : '👴') : n.sex === '여자' ? '👩' : '👨';
  const ago = t => { const s = (Date.now() - t) / 1e3; return s < 60 ? T.now : s < 3600 ? F(s / 60) + T.minAgo : s < 86400 ? F(s / 3600) + T.hrAgo : F(s / 86400) + T.dayAgo; };
  let chatU = null, typing = 0;
  sv.ct ||= [];
  const lastOf = u => sv.ct.find(c => c.u === u)?.l;
  const remember = (u, l) => { const n = G.npc?.who(u); if (!n) return; const r = sv.ct.find(c => c.u === u)?.r; sv.ct = [{ u, n: n.displayName, l: String(l).slice(0, 40), at: Date.now(), ...(r ? { r } : {}) }, ...sv.ct.filter(c => c.u !== u)].slice(0, 20); /* 관계(r)는 대화해도 남는다 */ save(); achCheck(); };
  const drawChat = () => {
    const box = view.querySelector('#ph-chat'); if (!box) return;
    const ms = G.npc?.chatLog?.(chatU) || [];
    box.innerHTML = ms.map(x => `<div class="cb${x.r ? ' me' : ''}${x.o ? ' old' : ''}">${esc(x.t)}</div>`).join('') + (typing ? '<div class="cb dots"><i></i><i></i><i></i></div>' : '');
    box.scrollTop = box.scrollHeight;
  };
  const say = async t => {
    t = String(t || '').trim(); const u = chatU, npc = G.npc; if (!t || typing || !u || !npc) return;
    typing = 1; const inp = view.querySelector('#ph-say'); if (inp) inp.value = '';
    const p = npc.chat(u, t); drawChat(); await p.catch(() => {}); typing = 0;
    const ms = npc.chatLog(u); remember(u, ms.at(-1)?.t || t); if (chatU === u) drawChat();
  };
  const openChat = async u => {
    chatU = u; typing = 1; if (cur !== 'msg') go('msg'); else render();
    const npc = await G.ensureNpc(); await npc.readyPromise; await npc.chat(u).catch(() => {}); typing = 0;
    remember(u, npc.chatLog(u).at(-1)?.t || ''); if (chatU === u) drawChat();
  };
  // 브라우저 AI(선택): 켜면 시민 서랍과 같은 설정을 쓰고, 모델을 받는 동안은 미리 써둔 대사로 답한다.
  let lmOn = false; G.ensureNpc?.().then(n => n.lm?.()).then(v => { lmOn = !!v; }, () => {});
  const lmT = async () => { const n = G.npc; if (!n?.lm) return; lmOn = !!(await n.lm(!lmOn)); lmOn && toast(T.aiHint); render(); };
  const chatView = () => {
    const n = G.npc?.who(chatU); if (!n) return wait;
    setTimeout(drawChat);
    return `<button class=chd data-k=${A(() => profile(chatU))}><i>${face(n)}</i><span><b>${esc(n.displayName)}</b><small>${esc(n.occupation || '')}, ${esc(n.districtShort || '')}</small></span><em>${T.pfOpen}</em></button>`
      + `<button class="lmb${lmOn ? ' on' : ''}" data-k=${A(lmT)}>${lmOn ? T.aiOn : T.aiOff}</button>`
      + '<div id=ph-chat></div><div class=chips>' + J.qr.map(x => `<button data-k=${A(() => say(x))}>${esc(x)}</button>`).join('') + '</div>'
      + `<div class=cin><input id=ph-say placeholder="${T.sayPh}" autocomplete=off maxlength=120><button data-k=${A(() => say(view.querySelector('#ph-say')?.value))}>${T.send}</button></div>`;
  };

  // 프로필 옆 창 (E 키 가게 정보 창과 같은 자리, 같은 모양)
  const pf = mkEl('div', { id: 'ph-pf' }, D.body); let pfU = null, pacts = [];
  const PA = fn => (pacts.push(fn), pacts.length - 1), pb = (l, fn, c = '') => `<button class="pb ${c}" data-p=${PA(fn)}>${l}</button>`;
  const pfClose = () => { pfU = null; pf.classList.remove('on'); };
  function profile(u) {
    const npc = G.npc, n = npc?.who(u); if (!n) return;
    pfU = u; pacts = [];
    const a = npc.aff(u), ag = npc.active.find(x => x.npc.uuid === u), an = n.anchors || {}, li = (k, v) => v ? `<div class=li><span>${k}</span><b>${esc(v)}</b></div>` : '';
    const ll = an.leisure, meet = ag ? () => setNav({ live: 1, name: n.displayName, get x() { return ag.x; }, get z() { return ag.z; } })
      : ll && (() => { const [x, z] = toXZ(ll.lat, ll.lon); setNav({ name: ll.label, x, z }); });
    const rel = (n.rel || []).map(([v, k]) => { const o = npc.who(v); return o ? `<button data-p=${PA(() => profile(v))}>${esc(J.rk[k] || '')} ${esc(o.displayName)}</button>` : ''; }).join('');
    pf.innerHTML = `<div class=hd><b>${T.pfT}</b><button data-p=${PA(pfClose)}>✕</button></div><div class=bd>`
      + `<div class=top><i>${face(n)}</i><div><b>${esc(n.displayName)}</b><small>${f('pfSub', { a: n.age, s: esc(n.sex), d: esc(n.districtShort) })}</small><small>${esc(n.occupation || '')}</small></div></div>`
      + `<div class=aff><span>${T.relL[a >= .5 ? 2 : a > .08 ? 1 : 0]}</span><div><i style="width:${X(4, R(a * 100))}%"></i></div></div>`
      + '<div class=btns>' + pb(T.pfChat, () => { openChat(u); }, 'b') + (meet ? pb(ag ? T.pfMeet : T.pfLeisure, () => { meet(); refresh(); }) : '') + pb(T.pfMore, () => { pfClose(); close(); G.openNpc(u); }) + '</div>'
      + li(T.pfHome, an.home?.label) + li(T.pfWork, an.work?.label) + li(T.pfLeis, ll?.label) + li(T.pfMar, n.marital_status) + li(T.pfFam, n.family_type) + li(T.pfHouse, n.housing_type) + li(T.pfEdu, n.education_level)
      + (rel ? `<h5>${T.pfRel}</h5><div class=rl>${rel}</div>` : '')
      + [['pfAbout', n.persona], ['pfHob', n.hobbies_and_interests], ['pfJob', n.professional_persona], ['pfFood', n.culinary_persona]].map(([k, v]) => v ? `<h5>${T[k]}</h5><p>${esc(v)}</p>` : '').join('')
      + `<div class=nt>${T.pfNote}</div></div>`;
    pf.classList.add('on'); pf.querySelector('.bd').scrollTop = 0;
  }
  pf.onclick = e => { const b = e.target.closest('[data-p]'); if (b) pacts[+b.dataset.p]?.(); };


  // 지하철 노선도: 실제 역 좌표(subway-stations.json)에 인접역 연결(links, Wikidata)을 그린다. 연결이 없는 노선은 routes 순서로 잇는다.
  let mv = null, mSel = null;
  const rideSub = (S, t) => {
    const [[d0, n0] = []] = near(S.list, 1), s2 = S.list.find(x => x.s.id === t.id) || S.list.find(x => x.name === t.name); if (!s2 || !n0) return;
    if (d0 >= 80) { toast(f('subFar', { n: n0.name })); return setNav(stnNav(n0)); }
    if (s2 === n0) return toast(T.subHere);
    const km = H(s2.x - n0.x, s2.z - n0.z) * 1.2 / 1e3, fare = FA.sub + X(0, ceil((N(km, 50) - 10) / 5)) * 100 + X(0, ceil((km - 50) / 8)) * 100;
    if (pay(fare, T.subway)) { close(); S.rideTo(s2.s); msg(T.card, f('subPay', { a: n0.name, b: s2.name, f: won(fare) })); }
  };
  // 영어 화면: 역 이름 하나만 있는 글자(낙성대, 이수)는 이름으로 알아보지 못해 한국어로 남으므로 '역'을 붙여 로마자로 바꾼 뒤 떼어 낸다
  const stnL = n => { const i = window.__i18n; if (!i?.on || !/[가-힣]$/.test(n)) return n; const r = i.tr(/역$/.test(n) ? n : n + '역'); return /[가-힣]/.test(r) ? n : r.replace(/\s*(Stn\.?|Station)$/i, ''); };
  const drawMap = () => {
    const svg = view.querySelector('#ph-sm'), S = data.sub; if (!svg || !S) return;
    const w = svg.clientWidth || 270, h = svg.clientHeight || 330, k = mv.s, by = new Map(S.raw.map(t => [t.id, t])), nm = new Map(S.raw.map(t => [t.name, t]));
    const x0 = mv.x - w * k / 2, z0 = mv.z - h * k / 2, inV = t => t.x > x0 - 50 * k && t.x < x0 + w * k + 50 * k && t.z > z0 - 20 * k && t.z < z0 + h * k + 20 * k, p = t => `${R(t.x)} ${R(t.z)}`;
    svg.setAttribute('viewBox', `${x0} ${z0} ${w * k} ${h * k}`);
    let o = '';
    for (const [l, L] of Object.entries(S.lines)) {
      const ed = S.links[l]; let d = '';
      if (ed?.length) for (const [a, b] of ed) { const A1 = by.get(a), B1 = by.get(b); if (A1 && B1) d += `M${p(A1)}L${p(B1)}`; }
      else { const pts = (S.routes[l] || []).map(n => nm.get(n)).filter(Boolean); if (pts.length > 1) d = 'M' + pts.map(p).join('L'); }
      if (d) o += `<path d="${d}" stroke="${L.color}" stroke-width="${3.2 * k}" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity=".92"/>`;
    }
    for (const t of S.raw) if (inV(t)) {
      const tr = t.lines?.length > 1, sel = t.id === mSel;
      o += `<circle cx="${R(t.x)}" cy="${R(t.z)}" r="${(sel ? 6 : tr ? 3.6 : 2.6) * k}" fill="${sel ? '#facc15' : '#fff'}" stroke="#111827" stroke-width="${(tr ? 1.4 : 1) * k}"/>`;
      if (k < 14 || sel || (tr && k < 40)) o += `<text x="${R(t.x + 5 * k)}" y="${R(t.z + 3 * k)}" font-size="${(sel ? 11 : 9) * k}" fill="#e2e8f0" stroke="#0f1420" stroke-width="${2.4 * k}" paint-order="stroke" font-weight="700">${esc(stnL(t.name))}</text>`;
    }
    if (nav) o += `<circle cx="${R(nav.x)}" cy="${R(nav.z)}" r="${5 * k}" fill="#2563eb" stroke="#fff" stroke-width="${1.5 * k}"/>`;
    o += `<circle cx="${R(P.x)}" cy="${R(P.z)}" r="${12 * k}" fill="#ef4444" opacity=".2"/><circle cx="${R(P.x)}" cy="${R(P.z)}" r="${4.5 * k}" fill="#ef4444" stroke="#fff" stroke-width="${1.6 * k}"/>`;
    svg.innerHTML = o;
    if (svg.dataset.on) return; svg.dataset.on = 1;
    let dn = null;
    svg.onpointerdown = e => { dn = { x: e.clientX, y: e.clientY, mx: mv.x, mz: mv.z, mv: 0 }; svg.setPointerCapture(e.pointerId); };
    svg.onpointermove = e => { if (!dn) return; const dx = e.clientX - dn.x, dy = e.clientY - dn.y; if (H(dx, dy) > 4) dn.mv = 1; mv.x = dn.mx - dx * mv.s; mv.z = dn.mz - dy * mv.s; const W = svg.clientWidth, Hh = svg.clientHeight; svg.setAttribute('viewBox', `${mv.x - W * mv.s / 2} ${mv.z - Hh * mv.s / 2} ${W * mv.s} ${Hh * mv.s}`); };
    svg.onpointerup = e => {
      const d0 = dn; dn = null; if (!d0) return; if (d0.mv) return drawMap();
      const r = svg.getBoundingClientRect(), wx = mv.x + (e.clientX - r.left - r.width / 2) * mv.s, wz = mv.z + (e.clientY - r.top - r.height / 2) * mv.s;
      let best = null, bd = 14 * mv.s; for (const t of data.sub.raw) { const q = H(t.x - wx, t.z - wz); if (q < bd) { bd = q; best = t; } }
      mSel = best?.id || null; refresh();
    };
    svg.onwheel = e => { e.preventDefault(); e.stopPropagation(); zoom(e.deltaY > 0 ? 1.25 : .8); };
  };
  const zoom = f0 => { mv.s = X(2, N(160, mv.s * f0)); drawMap(); };

  // 날씨 예보: Open-Meteo(CC BY 4.0) 시간별, 주간 예보와 대기질. 지금 내 위치 좌표로 받는다. 못 받으면 예보 칸을 숨긴다.
  const llNow = () => [O.lat - P.z / O.kz, O.lon + P.x / O.kx].map(v => v.toFixed(3));
  const fc = () => need('fc', async () => {
    const [la, lo] = llNow(), q = `latitude=${la}&longitude=${lo}&timezone=Asia%2FSeoul`;
    const [a, b] = await Promise.all([
      fetch(`https://api.open-meteo.com/v1/forecast?${q}&hourly=temperature_2m,weather_code,precipitation_probability,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&forecast_days=7&forecast_hours=24`).then(r => r.ok ? r.json() : null),
      fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}&current=pm10,pm2_5`).then(r => r.ok ? r.json() : null).catch(() => null),
    ]);
    return a?.hourly ? { ...a, air: b?.current } : null;
  });
  const wIc = (c, day = 1) => { const r = J.wc.filter(x => x[0] <= c).at(-1) || J.wc[0]; return day || c > 2 ? r[1] : '🌙'; };
  const pmG = (v, cut) => { const i = cut.findIndex(c => v <= c), g = i < 0 ? 3 : i; return `<b style="color:${J.pmC[g]}">${J.pmL[g]}</b> ${R(v)}㎍/㎥`; };

  const fcView = () => {
    const F0 = fc(); if (F0 === undefined) return card(T.fcT, m(T.loading)); if (!F0) return note(T.fcNo);
    const hr = F0.hourly, dl = F0.daily, a = F0.air, wd = T.wd;
    const hs = hr.time.map((t, i) => `<div><small>${i ? +t.slice(11, 13) + T.hr : T.now}</small><span>${wIc(hr.weather_code[i], hr.is_day[i])}</span><b>${R(hr.temperature_2m[i])}°</b><small class=pp>${hr.precipitation_probability[i] ? hr.precipitation_probability[i] + '%' : ''}</small></div>`).join('');
    const lo = Math.min(...dl.temperature_2m_min), hi = Math.max(...dl.temperature_2m_max);
    const ds = dl.time.map((t, i) => { const a1 = (dl.temperature_2m_min[i] - lo) / (hi - lo || 1) * 100, b1 = (dl.temperature_2m_max[i] - lo) / (hi - lo || 1) * 100;
      return `<div class=dr><span class=dn>${i ? wd[new Date(t + 'T12:00:00+09:00').getUTCDay()] : T.today}</span><span>${wIc(dl.weather_code[i])}</span><small class=pp>${dl.precipitation_probability_max[i] ? dl.precipitation_probability_max[i] + '%' : ''}</small><small>${R(dl.temperature_2m_min[i])}°</small><div class=tb><i style="left:${a1}%;width:${X(4, b1 - a1)}%"></i></div><b>${R(dl.temperature_2m_max[i])}°</b></div>`; }).join('');
    return card(T.fcH, `<div class=hrs>${hs}</div>`) + card(T.fcD, ds)
      + (a ? card(T.air, arr(T.pm10, pmG(a.pm10, [30, 80, 150])) + arr(T.pm25, pmG(a.pm2_5, [15, 35, 75]))) : '')
      + card(T.sun, arr('🌅 ' + T.sunrise, dl.sunrise[0].slice(11)) + arr('🌇 ' + T.sunset, dl.sunset[0].slice(11))) + note(T.fcSrc);
  };

  let psyche, loadingPsy, failedPsy;
  const APPS = {
    // 휴대폰을 열면 바로 보인다. 플레이 기록 타이머와 게임 시작 순서에 의존하지 않는다.
    psy: [() => {
      if (psyche) return psyche.phoneRender(ui);
      if (failedPsy) return btn('↻ ' + J.apps.find(a => a[0] === 'psy')[2], () => { failedPsy = false; refresh(); });
      loadingPsy ||= import(U('god/me.js')).then(m => { psyche = m; }, () => { failedPsy = true; })
        .finally(() => { loadingPsy = null; if (cur === 'psy') refresh(); });
      return note(T.loading);
    }],
    map: [() => (nav ? card('🧭 ' + esc(nav.name), m(f('navLeft', { d: dist(dd(nav)), r: dir(nav) })) + btn(T.navEnd, () => { setNav(null); refresh(); }, 'k')) : '')
      + search(T.mapPh) + btn(T.bigMap, shut(() => G.map.toggleBig(st)), 'k') + btn(sv.voice ? T.voiceOn : T.voiceOff, () => { sv.voice = +!sv.voice; save(); speak(T.voiceTest); refresh(); }, 'k'),
    () => placeRows(p => { close(); setNav(p); })],
    sub: [() => {
      const S = subway(), [[d, n] = []] = S ? near(S.list, 1) : []; if (!n) return wait;
      const RS = rSub(); if (RS === undefined) return wait;
      const now = TC ? TC.seoulMin() + new Date().getUTCSeconds() / 60 : 0, day = TC?.seoulDayTag();
      // 실제 시간표: 오늘 요일 종류(토요일과 휴일이 같은 노선은 토요일 줄 하나) 방향마다 다음 열차
      const ttRows = l => {
        const tt = RS?.get(l, n.name)?.tt; if (!tt?.length) return '';
        const ofDay = d0 => tt.filter(t => t.day === d0), use = ofDay(day).length ? ofDay(day) : day === 3 && ofDay(2).length ? ofDay(2) : ofDay(1);
        return use.map(t => { const nx = TC.nextDeparture(t.times, now);
          return arr(lnB(l, S.lines) + ' ' + esc((t.dest || (t.dir === 1 ? T.up : T.down)) + T.way), nx ? mmss(nx.wait * 60) + ' ' + m(f('trainAt', { t: TC.hhmm(nx.at) })) : `<em>${T.lastGone}</em>`); }).join('');
      };
      const rows = n.s.lines.map(l => {
        const real = ttRows(l); if (real) return real;
        const r = S.routes[l] || [], i = r.indexOf(n.name), ring = r[0] === r.at(-1);
        const ds = i < 0 ? [T.up, T.down] : (ring ? [r[i + 1] || r[1], r[i - 1] || r.at(-2)] : [i > 0 && r[0], i < r.length - 1 && r.at(-1)]).filter(Boolean).map((x, k) => x + T.way + (ring ? (k ? T.outer : T.inner) : ''));
        return ds.map((x, k) => arr(lnB(l, S.lines) + ' ' + esc(x), mmss(nextArr(n.name + l + k, J.lineHw[l] || 300)))).join('');
      }).join('');
      const cw = RS ? crowdTxt(RS.hourAt(n.s.lines, n.name, F(now / 60) % 24), RS.q, 'stnCrowd') : '';
      return card(`🚇 ${esc(n.name)}${T.stnSfx} ${m(dist(d))}`, rows + (cw ? m(cw) : '') + (d < 80 ? note(f('inStn', { f: won(FA.sub) })) : btn(T.navTo, () => setNav(stnNav(n)))))
        + search(T.stnPh) + note(RS ? f('subNoteReal', { ym: ymTxt(RS.ym) }) : T.subNote);
    }, () => {
      const S = data.sub; if (!S) return '';
      const qq = norm(q), [[d0, n0]] = near(S.list, 1);
      return S.list.filter(s => match(s.name, qq)).map(s => [dd(s), s]).sort((a, b) => a[0] - b[0]).map(([d, s]) => {
        const km = H(s.x - n0.x, s.z - n0.z) * 1.2 / 1e3, fare = FA.sub + X(0, ceil((N(km, 50) - 10) / 5)) * 100 + X(0, ceil((km - 50) / 8)) * 100;
        return row(s.s.lines.map(l => lnB(l, S.lines)).join(''), s.name + T.stnSfx, s.s.gu, d0 < 80 ? won(fare) : dist(d), () => {
          if (d0 >= 80) { toast(f('subFar', { n: n0.name })); return setNav(stnNav(n0)); }
          if (s === n0) return toast(T.subHere);
          if (pay(fare, T.subway)) { close(); S.rideTo(s.s); msg(T.card, f('subPay', { a: n0.name, b: s.name, f: won(fare) })); }
        });
      }).join('');
    }],
    bus: [() => {
      const RB = rBus(); if (RB === undefined) return wait;
      const OB = RB ? null : osmStops(); if (OB === undefined) return wait; if (!RB && !OB) return card('🚌', m(T.noData));
      const lv = G.traffic.nearestBus?.(P, 700), now = TC ? TC.seoulMin() : 0, h = F(now / 60), seen = new Set();
      const live = lv ? card(f('liveBus', { n: esc(lv.showNo ?? lv.lineNo) }), m(`${esc(lv.showName ?? lv.lineName)}, ${dist(lv.dist)}`) + btn(T.busRide, shut(() => G.traffic.toggleBusRide()), '', lv.dist > 16) + (lv.dist > 16 ? note(T.busNear) : '')) : '';
      const badge = (no, c) => `<span class=ln style="background:${J.busC[c] || '#64748b'}">${esc(no)}</span>`;
      const numSort = (a, b) => (parseInt(a.replace(/\D/g, '')) || 1e9) - (parseInt(b.replace(/\D/g, '')) || 1e9) || a.localeCompare(b);
      const stopCard = (d, s, body) => card(`🚏 ${esc(s.name)}${s.ars ? ' ' + m(esc(s.ars)) : ''} ${m(`${dist(d)}, ${dir(s)}${T.dirSfx}`)}`, body + btn(T.navTo, () => setNav(s), 'k'));
      let body;
      if (RB) {
        // 서울 BIS 실제 정류소와 그곳을 지나는 실제 노선(최대 8개), 배차 간격, 운행 시간. 도착은 배차 간격으로 계산한 예상
        const stops = RB.near(P.x, P.z, 900).filter(([, s]) => s.routes.length && !seen.has(s.name + s.ars) && seen.add(s.name + s.ars)).slice(0, 4);
        body = stops.map(([d, s]) => {
          const rs = s.routes.slice().sort((a, b) => numSort(a.no, b.no)).slice(0, 8);
          const rows = rs.map(r => arr(`${badge(r.no, r.color)} ${esc(r.kind)} ${m(esc(r.ed || r.st))}`, !inSvc(r, now) ? `<em>${T.busOff}</em>` : r.term ? mmss(nextArr(s.name + r.no, r.term * 60)) + ' ' + m(f('every', { n: r.term })) : m(T.noTerm))).join('');
          const cw = s.on + s.off ? crowdTxt(RB.stopHour(s, h), RB.q, 'stopCrowd') : '';
          return stopCard(d, s, rows + (s.routes.length > rs.length ? m(f('moreLines', { n: s.routes.length - rs.length })) : '') + (cw ? m(cw) : ''));
        }).join('');
      } else if (OB) {
        // OSM 정류장 route_ref(실제 노선 번호). 배차 자료가 없으므로 도착 시간은 보이지 않는다
        const stops = near(OB, 40, 900).filter(([, s]) => !seen.has(s.name) && seen.add(s.name)).slice(0, 4);
        body = stops.map(([d, s]) => stopCard(d, s, s.rs.length ? `<div class=arr><span>${s.rs.slice().sort(numSort).slice(0, 12).map(no => badge(no, osmColor(no))).join(' ')}</span></div>` : m(T.noLines))).join('');
      }
      return live + (body || card(T.noStop, '')) + note(RB ? f('busNoteReal', { f: won(FA.bus), ym: ymTxt(RB.ym) }) : f('busNoteOsm', { f: won(FA.bus) }));
    }],
    bike: [() => {
      const D2 = tp(); if (D2 === undefined) return wait; if (!D2) return card(T.bike, m(T.noData));
      const ns = near(D2.bike, 5, 2e3), [d0, s0] = ns[0] || [Infinity], at = d0 < 30;
      let top;
      if (sv.bike) {
        const mn = (Date.now() - sv.bike) / 6e4, over = X(0, ceil((mn - 60) / 5)) * 200;
        top = card(T.bikeUse, arr(T.useTime, `<em>${F(mn)}${T.min}</em>`) + (over ? arr(T.over, won(over)) : '')
          + btn(at ? f('giveBack', { n: esc(s0.name) }) : T.giveFar, () => {
            if (over && !pay(over, T.over)) return;
            sv.bike = 0; save(); bikeOn(false); cnt('bike'); msg(T.bike, f('bikeBack', { n: s0.name, m: F(mn), o: over ? ', ' + T.over + ' ' + won(over) : '' })); toast(T.bikeBackT); refresh();
          }, 'g', !at));
      } else top = card(f('bikePass', { f: won(FA.bike) }), at ? m(f('atDock', { n: esc(s0.name) })) + btn(T.rent, () => {
        if (st.mode !== 'walk') return toast(T.walkOnly);
        if (!pay(FA.bike, T.bike)) return;
        sv.bike = Date.now(); save(); bikeOn(true); toast(T.bikeGo); refresh();
      }, 'g') : m(T.rentFar));
      return top + ns.map(([d, s]) => row('🚲', s.name, f('bikes', { r: dir(s), n: 3 + hash(s.name + new Date().getHours()) % 12 }), dist(d), () => setNav(s))).join('') + note(T.bikeNote);
    }],
    taxi: [() => {
      if (trip) {
        const s = (trip.t - performance.now()) / 1e3;
        return card('🚕 ' + trip.plate, m(f('taxiTrip', { n: esc(trip.p.name), f: won(trip.fare) })) + arr(T.eta, `<em>${s > 0 ? F(s) + T.sec : T.riding}</em>`));
      }
      return (nav ? card(T.toNav, m(f('est', { n: esc(nav.name), f: won(taxiFare(nav)) })) + btn(T.callTaxi, () => callTaxi(nav), 'y')) : '')
        + search(T.taxiPh) + btn(T.myCar, shut(() => toggleCar(true)), 'k') + btn(T.garage, shut(() => G.fleet.toggleGarage(true)), 'k') + note(f('taxiNote', { f: won(FA.taxi) }));
    }, () => (trip ? '' : placeRows(callTaxi, p => dd(p) < 300 ? f('walkMin', { n: X(1, R(dd(p) / 75)) }) : won(taxiFare(p)), l => { let w = 0; return l.filter(([d]) => d >= 300 || w++ < 2); }))], // 걸어갈 곳은 2줄까지, 첫 택시 요금이 바로 보이게
    food: [() => {
      if (order) { const s = (order.t - performance.now()) / 1e3; return card(f('ordering', { s: esc(order.s) }), m(`${esc(order.m)}, ${won(order.p)}`) + arr(T.foodEta, `<em>${s > 0 ? (s >= 60 ? F(s / 60) + T.min + ' ' : '') + F(s % 60) + T.sec : T.soon}</em>`)); }
      const S = shops(); if (S === undefined) return wait;
      if (pick) {
        const [, e, kind, items] = menuOf(pick.name), d = dd(pick), tip = 3000;
        return btn(T.back, () => { pick = null; refresh(); }, 'k') + card(`${e} ${esc(pick.name)} ${m(`${kind}, ${dist(d)}`)}`, items.map(([nm, pr]) => btn(f('order', { m: esc(nm), p: won(pr) }), () => {
          if (order) return toast(T.busyOrder); if (!pay(pr + tip, T.food)) return;
          order = { s: pick.name, m: nm, p: pr + tip, t: performance.now() + N(180, 35 + d / 9) * 1e3 }; pick = null; refresh();
        }, 'k')).join('')) + note(f('foodNote', { f: won(tip) }));
      }
      const fs = near(S.filter(x => x.c === 0), 12, 1500);
      return (fs.map(([d, x]) => { const [, e, kind] = menuOf(x.name); return row(e, x.name, `${kind}, ${dir(x)}${T.dirSfx}`, dist(d), () => { pick = x; refresh(); }); }).join('') || card(T.noShop, '')) + note(f('foodNote', { f: won(3000) }));
    }],
    home: [() => {
      const h = sv.home, S = shops(), hd = h ? dd(h) : 0;
      const top = h ? card(`${T.myHome} ${m(`${esc(h.name)}, ${dist(hd)}`)}`, btn(T.goHome, async () => { close(); fl.style.background = '#000'; fl.style.opacity = 1; await new Promise(r => setTimeout(r, 400)); await safeTeleport(h.x, h.z, h.name); fl.style.opacity = 0; }, 'g')
        + btn(hd < 40 ? T.rest : T.restFar, () => { const ps = ws.todPresets || [], i = (ps.findIndex(t => t.id === G.env.tod) + 1) % ps.length; G.env.applyTod(i); toast(f('rested', { t: ps.find(t => t.id === G.env.tod)?.label || '' })); refresh(); }, 'k', hd >= 40)
        + btn(T.goIn, () => { close(); G.enterHome?.(); }, 'g') + btn(T.homeNav, () => setNav(h), 'k')) : card(T.myHome, m(T.noHome));
      if (S === undefined) return top + wait;
      const ag = near(S.filter(x => x.c === 4 && /공인중개|부동산/.test(x.name)), 1, 1500)[0]?.[1];
      const ls = near(allPlaces().filter(p => p.e === '🏢'), 6, 1200);
      return top + card(ag ? f('agent', { n: esc(ag.name) }) : T.agentNone, ls.map(([d, p]) => {
        const hgt = p.h || 20, pr = 30000 + R(hgt / 10) * 2000;
        return row('🏢', p.name, f('listing', { h: hgt, p: won(pr) }), dist(d), () => {
          if (h?.name === p.name) return; if (!pay(pr, T.estate)) return;
          sv.home = { name: p.name, x: p.x, z: p.z }; save(); msg(T.estate, f('homeMsg', { n: p.name, p: won(pr) })); toast(f('contract', { n: p.name })); refresh();
        });
      }).join('')) + note(T.homeNote);
    }],
    music: [() => (mus ? `<div class="card mus"><div class=eq><i></i><i></i><i></i><i></i><i></i></div><b>${esc(mus.name)}</b>${btn(T.stop, stopMusic, 'k')}</div>` : '')
      + h4(T.stations) + J.music.map((x, i) => row(mus?.i === i ? '🔊' : '🎵', x[0], x[1] + ' BPM', '', () => playMusic(i))).join('')
      + `<button class="row sw${sv.triv !== 0 ? ' on' : ''}" role=switch aria-checked=${sv.triv !== 0} data-k=${A(() => { sv.triv = sv.triv === 0 ? 1 : 0; save(); refresh(); })}><span class=t><b>${esc(T.triv)}</b><small>${esc(T.trivNote)}</small></span><i></i></button>`
      + `${h4(T.vol)}<input type=range min=0 max=1 step=.05 value=${vol} id=ph-vol style="padding:0;height:24px">` + note(T.musicNote)],
    job: [() => {
      const Q = quests(); if (!Q) return wait;
      const a = Q.activeMission, dn = Q.state.jobsDone || {};
      return (a ? card(f('doing', { n: esc(a.title || '') }), m(`${esc(a.targetName || '')}, ${dist(dd(a))}`) + btn(T.navTo, () => setNav({ name: a.targetName, x: a.x, z: a.z }))) : '')
        + T.jobs.map(([k, t, d, b, c]) => card(t, m(d + f('done', { n: dn[k] || 0 })) + btn(b, shut(() => Q.startJob(k)), c))).join('');
    }],
    cam: [() => {
      quests(); const a = data.q?.activeMission;
      return (a?.kind === 'photo' ? card(T.photoM, m(`${esc(a.targetName)}, ${dist(dd(a))}`)) : '')
        + '<div class=chips>' + J.camF.map((x, i) => `<button class="${(sv.fx || 0) === i ? 'on' : ''}" data-k=${A(() => { sv.fx = i; save(); refresh(); })}>${esc(x[0])} ${esc(x[1])}</button>`).join('') + `<button class="${sv.stamp ? 'on' : ''}" data-k=${A(() => { sv.stamp = !sv.stamp; save(); refresh(); })}>${T.stamp}</button></div>`
        + btn(T.snap, snap) + btn(T.hud, () => { const e = $('hud').style; e.display = e.display === 'none' ? '' : 'none'; }, 'k')
        + h4(f('album', { n: sv.shots.length })) + '<div class=shots>'
        + sv.shots.map(s => `<img src="${s.img}" title="${esc(s.where)}" data-k=${A(() => mkEl('a', { href: fulls.get(s.id) || s.img, download: `koreaworld-${s.id}.jpg` }).click())}>`).join('') + '</div>' + note(T.albumNote);
    }],
    msg: [() => {
      const npc = npcR(); if (chatU) return npc ? chatView() : wait;
      const act = (G.npc?.active || []).filter(a => a.npc).slice(0, 8), seen = new Set(act.map(a => a.npc.uuid)), ct = sv.ct.filter(c => !seen.has(c.u));
      return h4(T.near) + (act.map(({ npc: n, x, z }) => row(face(n), n.displayName, esc(lastOf(n.uuid) || n.occupation || n.districtShort || ''), dist(H(x - P.x, z - P.z)), () => openChat(n.uuid))).join('') || m(npc === undefined ? T.loading : T.noNpc))
        + (ct.length ? h4(T.contacts) + ct.map(c => row('💬', c.n, esc(c.l), ago(c.at), () => openChat(c.u))).join('') : '')
        + (npc ? btn(T.npcList, shut(() => G.openNpc()), 'k') : '') + h4(T.inbox)
        + (sv.msgs.map(x => `<div class=bub${x.u ? ` data-k=${A(() => openChat(x.u))}` : ''}><b>${esc(x.from)}</b><br>${esc(x.t)}${note(new Date(x.at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</div>`).join('') || note(T.noMsg));
    }],
    wx: [() => {
      const w = need('wx', () => G.ensureWeather()); if (!w) return wait;
      const L0 = w.liveData || {}, F1 = fc(), L = !L0.updatedAt && F1 ? { ...L0, tempC: F1.hourly.temperature_2m[0], updatedAt: 1 } : L0, E = G.env, chip = (on, l, fn) => `<button class="${on ? 'on' : ''}" data-k=${A(() => { fn(); setTimeout(refresh, 60); })}>${esc(l)}</button>`;
      return `<div class=card style="text-align:center"><div style="font-size:42px;font-weight:800">${L.tempC != null ? R(L.tempC) + '°' : '-'}</div><b>${esc(w.label || '')}</b>${m('<br>' + f('wind', { s: L.windSpeedMs?.toFixed?.(1) ?? '-', d: J.dir[R(((L.windDirDeg || 0) % 360) / 45) % 8] }))}${note(L.updatedAt ? T.live : T.dflt)}${L.pm25 != null ? note(`PM2.5 ${R(L.pm25)}, PM10 ${R(L.pm10 ?? 0)} ㎍/㎥`) : ''}</div>`
        + fcView()
        + h4(T.wxSet) + '<div class=chips>' + (w.modes || []).map(x => chip(x === w.mode, (w.labels || {})[x] || x, () => w.setWeather(x))).join('') + '</div>'
        + h4(T.todSet) + '<div class=chips>' + (ws.todPresets || []).map((t, i) => chip(t.id === E.tod, t.label, () => E.pinnedTod ? E.pinTod(t.id) : E.applyTod(i))).join('') + '</div>';
    }],
    pay: [() => {
      const Q = quests(); if (!Q) return wait;
      const s = Q.stats();
      return `<div class=card>${m(T.bal)}<div style="font-size:30px;font-weight:800;letter-spacing:-.03em">${won(Q.state.won)}</div>${m(f('lv', { l: 1 + F(sqrt(s.xp / 80)), x: s.xp.toLocaleString() }))}</div>`
        + card(T.rec, arr(T.gu, s.visitedDistricts + ' / 25') + arr(T.photos, s.photosTaken) + arr(T.jobN, Object.values(s.jobsDone).reduce((a, b) => a + b, 0) + T.times))
        + btn(T.questOpen, shut(() => G.quests.toggle(true)), 'k') + note(f('fares', { s: won(FA.sub), b: won(FA.bus), k: won(FA.bike), t: won(FA.taxi) }));
    }],
    smap: [() => {
      const S = subway(); if (!S) return wait;
      mv ||= { x: P.x, z: P.z, s: 12 }; setTimeout(drawMap);
      const t = mSel && S.raw.find(x => x.id === mSel);
      return `<div class=smw><svg id=ph-sm></svg><div class=smz><button data-k=${A(() => zoom(.6))}>+</button><button data-k=${A(() => zoom(1 / .6))}>−</button><button data-k=${A(() => { mv.x = P.x; mv.z = P.z; drawMap(); })}>◎</button></div></div>`
        + (t ? card(`${t.lines.map(l => lnB(l, S.lines)).join('')} ${esc(t.name)}${T.stnSfx} ${m(esc(t.gu || '') + ', ' + dist(dd(t)))}`, '<div class=two>' + btn(T.navTo, () => { setNav(stnNav(t)); refresh(); }, 'k') + btn(T.smRide, () => rideSub(S, t)) + '</div>') : note(T.smNote))
        + '<div class=chips>' + Object.entries(S.lines).map(([l, L]) => `<span class=ln style="background:${L.color}">${esc(L.name || l)}</span>`).join('') + '</div>';
    }],
    set: [() => {
      const tg = (on, l, fn) => `<button class="row sw${on ? ' on' : ''}" role=switch aria-checked=${on} data-k=${A(() => { fn(); save(); refresh(); })}><span class=t><b>${esc(l)}</b></span><i></i></button>`;
      return h4(T.wall) + '<div class=wall>' + J.wall.map((w, i) => `<button class="${(sv.wall || 0) === i ? 'on' : ''}" style="background:${w}" data-k=${A(() => { sv.wall = i; save(); refresh(); })}></button>`).join('') + '</div>'
        + card(T.setSound, tg(!sv.dnd, T.dnd, () => { sv.dnd = !sv.dnd; }) + tg(!!sv.voice, T.voiceSet, () => { sv.voice = +!sv.voice; }) + `${m(T.vol)}<input type=range min=0 max=1 step=.05 value=${vol} id=ph-vol style="padding:0;height:24px;margin:4px 0 0">`)
        + card(T.about, arr(T.myNum, sv.num ||= '010-' + (1e3 + mh('n' + Date.now()) % 9e3) + '-' + (1e3 + mh('m' + Date.now()) % 9e3)) + arr(T.myPh, sv.shots.length) + arr(T.contacts, sv.ct.length) + arr(T.achN, `${sv.ach.length} / ${J.ach.length}`))
        + note(T.setNote);
    }],
    ach: [() => {
      quests(); const dn = J.ach.filter(a => sv.ach.includes(a[0])).length;
      return `<div class=card><h4>${T.achT2}</h4>${m(f('achSum', { a: dn, b: J.ach.length }))}<div class=bar><i style="width:${R(dn / J.ach.length * 100)}%"></i></div></div>`
        + J.ach.map(([id, e, n, d, k, g, w]) => { const ok = sv.ach.includes(id), v = N(achVal(k), g); return `<div class="ach${ok ? ' ok' : ''}"><i>${ok ? e : '🔒'}</i><span><b>${esc(n)}</b><small>${esc(d)}</small><div class=bar><i style="width:${R(v / g * 100)}%"></i></div></span><em>${ok ? '✓' : `${v}/${g}`}${w ? `<br><small>${won(w)}</small>` : ''}</em></div>`; }).join('');
    }],
    // 피드: 시뮬레이션 세계를 들여다보는 창(public/phone/feed.js, 처음 열 때 받음)
    feed: [() => FD ? FD.render(ui, { profile, face }) : (fdLoad(), card(T.loading, ''))],
    // 도시 시뮬레이션 앱(시정, 경제, 인구, 사회실험, 만약에, 트윈)은 홈 화면에 흩지 않고 이 폴더 하나에 모은다
    sims: [() => `<div class="ph-g fold">${J.apps.filter(a => SIMS.includes(a[0])).map(icon).join('')}</div>` + note(T.simsNote)],
  };
  let FD = null, fdP = null;
  const fdLoad = () => fdP ||= import(new URL('phone/feed.js', D.baseURI).href).then(m => m.create(G)).then(x => { FD = x; refresh(); }, e => { fdP = null; console.warn('[feed]', e); });
  const SIMS = ['gov', 'econ', 'pop', 'social', 'whatif', 'twin'];

  // 다른 번들 밖 모듈이 앱을 붙인다: { id, e, l, c, render(ui) -> html, live?, badge?() } (G.phoneApps에 넣거나 addApp)
  const ext = {}, ui = { A, btn, row, card, m, note, h4, esc, dist, dd, dir, setNav: p => { setNav(p); refresh(); }, refresh: () => refresh(), go: id => go(id), close: () => close(), toast };
  const addApp = d => { if (!d?.id || ext[d.id] || APPS[d.id]) return; ext[d.id] = d; APPS[d.id] = [() => d.render(ui)]; if (!J.apps.some(a => a[0] === d.id)) J.apps.push([d.id, d.e, d.l, d.c]); if (open && !cur) render(); };
  for (const d of G.phoneApps || []) addApp(d);
  const camFx = () => { G.renderer.domElement.style.filter = open && cur === 'cam' && !call ? J.camF[sv.fx || 0][2].replace('none', '') : ''; };
  const icon = ([id, e, l, c]) => `<button class=ph-a data-k=${A(() => go(id))}><i style="--c:${c}">${e}${id === 'msg' && sv.unread ? `<b class=bd>${sv.unread}</b>` : id === 'music' && mus ? '<b class=bd>♪</b>' : id === 'food' && order ? '<b class=bd>🛵</b>' : ext[id]?.badge?.() ? `<b class=bd>${ext[id].badge()}</b>` : ''}</i><span>${l}</span></button>`;
  function render() {
    view.classList.remove('in'); // 'in'이 남아 있으면 다시 그릴 때마다 등장 애니메이션(투명에서 시작)이 반복돼 깜빡인다. 앱을 열 때만 go()가 다시 붙인다
    acts = []; scr.classList.toggle('app', !!cur || !!call); camFx(); scr.style.background = cur || call ? '' : J.wall[sv.wall || 0];
    if (call) { view.innerHTML = callView(); return; }
    if (!cur) {
      (G.phoneApps || []).forEach(addApp);
      const w = G.weather?.liveData, Q = data.q, sm = s => `<small>${s}</small>`;
      view.innerHTML = `<div class=ph-w><div class=big>${kst()}</div>${sm(esc($('where')?.textContent || '') + (w?.tempC != null ? `, ${R(w.tempC)}° ${esc(G.weather.label || '')}${w.live ? '' : ` (<span>${esc(T.wxNorm)}</span>)`}` : ''))}${Q ? sm('💳 ' + won(Q.state.won)) : ''}${nav ? sm(`🧭 ${esc(nav.name)} ${dist(dd(nav))}`) : ''}${mus ? sm(f('nowPlay', { n: esc(mus.name) })) : ''}</div><div class=ph-g>`
        + J.apps.filter(a => !J.dock.includes(a[0]) && !SIMS.includes(a[0]) && (a[0] !== 'sims' || J.apps.some(b => SIMS.includes(b[0])))).map(icon).join('') + '</div><div class=ph-dk>' + J.dock.map(id => icon(J.apps.find(a => a[0] === id))).join('') + '</div>';
      return;
    }
    const [fn, list] = APPS[cur];
    const cv = cur === 'msg' && chatU;
    view.innerHTML = `<div class=ph-h><button data-k=${A(cv ? () => { chatU = null; render(); } : () => go(null))}>${cv ? T.msgBack : T.home}</button><b>${J.apps.find(a => a[0] === cur)[2]}</b></div><div class="ph-c${cv ? ' cv' : ''}">${fn()}</div>`;
    const si = view.querySelector('#ph-say'); if (si) si.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); say(si.value); } };
    const inp = view.querySelector('#ph-q'), L = view.querySelector('#ph-l');
    if (L) { const up = () => { L.innerHTML = list(); }; up(); inp.oninput = () => { q = inp.value; up(); }; }
    const vr = view.querySelector('#ph-vol'); if (vr) vr.oninput = () => { vol = sv.vol = +vr.value; save(); if (out) out.gain.value = vol * .5; };
    if (cur === 'msg' && sv.unread) { sv.unread = 0; save(); }
  }
  function refresh() {
    if (!open || (view.contains(D.activeElement) && D.activeElement.tagName === 'INPUT')) return;
    const y = view.querySelector('.ph-c')?.scrollTop || 0; render(); const c = view.querySelector('.ph-c'); if (c) c.scrollTop = y;
  }
  const go = id => { if (!open) toggle(true); if (id !== cur) chatU = null; cur = id; q = ''; render(); view.classList.remove('in'); void view.offsetWidth; view.classList.add('in'); clearTimeout(go.t); go.t = setTimeout(() => view.classList.remove('in'), 260); };
  view.onclick = e => { const b = e.target.closest('[data-k]'); if (b && !b.disabled) acts[+b.dataset.k]?.(); };
  // 아래 홈 막대: 앱 안이면 홈으로, 홈이면 폰을 내린다. 폰 밖 세상을 짧게 누르면(끌어 시점 돌리기 말고) 내린다
  const hb = root.querySelector('.ph-hb'); hb.setAttribute('role', 'button'); hb.setAttribute('aria-label', T.hbar);
  hb.onclick = () => cur ? go(null) : close();
  let tap = null;
  addEventListener('pointerdown', e => { tap = open && (e.target.id === 'c' || e.target.id === 'mb-look-zone') ? [e.clientX, e.clientY, e.timeStamp] : null; }, true);
  addEventListener('pointerup', e => { if (tap && open && e.timeStamp - tap[2] < 400 && Math.hypot(e.clientX - tap[0], e.clientY - tap[1]) < 12) close(); tap = null; }, true);

  function toggle(on = !open) {
    open = on; root.classList.toggle('on', open); D.body.classList.toggle('ui-modal', open);
    if (open) {
      D.exitPointerLock?.(); if (G.interact?.open) G.interact.close(); // 택시, 가게 창이 열린 채 폰이 위에 겹쳐 떠서 창이 둘이 되던 것
      // 통신사 가입 선물은 플레이어(신)에게 한 번만: 표시는 신 저장소(__god.s.gift)에. 몸마다 폰 저장소가 바뀌어 몸을 옮길 때마다 받던 것 (7차 비평)
      const gd = window.__god, got = () => sv.gift || gd?.s?.gift;
      if (!got()) G.ensureQuests().then(Q => { if (!got() && Q.addWon(FA.gift)) { sv.gift = 1; if (gd?.s) { gd.s.gift = 1; gd.sv?.(); } msg(T.telco, T.giftMsg); } data.q = Q; refresh(); });
      else quests();
      render();
    } else { if (view.contains(D.activeElement)) D.activeElement.blur(); camFx(); }
    return open;
  }
  function close() { if (call?.s === 'ring') return hang(1); toggle(false); pfClose(); }

  // 시민 전화와 문자: 대화한 적 있는(친밀도 있는) 시민이 가끔 먼저 연락한다. 전화는 만날 장소를 정하고, 가면 대화가 이어진다.
  let call = null, ringI = 0, rg = null;
  const ring = on => {
    clearInterval(ringI); root.classList.toggle('ring', !!on); if (!on) return;
    try {
      ac ||= globalThis.__koopAC ||= new AudioContext(); ac.resume(); rg ||= ac.createGain(); rg.gain.value = .1 * (vol + .3); rg.connect(ac.destination);
      const beep = () => { const t = ac.currentTime; for (const [fq, dt] of [[988, 0], [1319, .12], [988, .5], [1319, .62]]) { const o = ac.createOscillator(), e = ac.createGain(); o.frequency.value = fq; e.gain.setValueAtTime(0, t + dt); e.gain.linearRampToValueAtTime(1, t + dt + .01); e.gain.exponentialRampToValueAtTime(.001, t + dt + .11); o.connect(e).connect(rg); o.start(t + dt); o.stop(t + dt + .13); } };
      beep(); ringI = setInterval(beep, 2000);
    } catch {}
  };
  const spot = n => { const an = n.anchors || {}, c = (an.leisure?.lat || an.work?.lat ? [an.leisure, an.work] : [an.home]).filter(a => a?.lat).map(a => { const [x, z] = toXZ(a.lat, a.lon); return { name: a.label, x, z }; }); return c.sort((a, b) => dd(a) - dd(b))[0]; };
  function startCall(u) {
    const n = G.npc?.who(u); if (!n || call) return false;
    const sp = spot(n), k = F(Math.random() * J.calls.length);
    call = { u, n, s: 'ring', sp, t: fmt(J.calls[k], { p: sp?.name || n.districtShort, d: n.districtShort }), at: Date.now() };
    if (!open) toggle(true); else render(); ring(1); return true;
  }
  function hang(miss) {
    if (!call) return; const c = call; ring(0); call = null;
    if (miss) msg('📞 ' + c.n.displayName, T.missed, c.u);
    render();
  }
  const callView = () => {
    const c = call, n = c.n, sec = F((Date.now() - c.at) / 1e3);
    return `<div class=call><i>${face(n)}</i><b>${esc(n.displayName)}</b><small>${c.s === 'ring' ? T.calling : `${T.onCall} ${F(sec / 60)}:${String(sec % 60).padStart(2, '0')}`}</small>`
      + (c.s === 'ring' ? `<div class=cbt><button class=no data-k=${A(() => hang(1))}>📵<span>${T.decline}</span></button><button class=yes data-k=${A(() => { c.s = 'on'; c.at = Date.now(); ring(0); cnt('call'); render(); speak(c.t); })}>📞<span>${T.accept}</span></button></div>`
        : `<div class=cq>“${esc(c.t)}”</div>` + (c.sp ? btn(f('meetGo', { p: esc(c.sp.name), d: dist(dd(c.sp)) }), () => { setNav({ ...c.sp, meet: c.u }); msg('📞 ' + n.displayName, f('promise', { p: c.sp.name }), c.u); hang(); }, 'g') : '') + btn(T.later, () => hang(), 'k'))
      + '</div>';
  };
  const contact = () => {
    const npc = G.npc; if (sv.dnd || !npc?.who || call || trip || !sv.ct.length) return;
    const cs = sv.ct.filter(c => npc.aff(c.u) > .02 && npc.who(c.u)); if (!cs.length) return;
    const c = cs[F(Math.random() * cs.length)], n = npc.who(c.u);
    if (Math.random() < .45) startCall(c.u);
    else { const L = (c.r && J.relT?.[c.r]) || J.texts, t = fmt(L[F(Math.random() * L.length)], { p: spot(n)?.name || n.districtShort, d: n.districtShort }); /* 원래 알던 사이(친구, 동료, 이웃)는 그 사이다운 문자 */ msg('💬 ' + n.displayName, t, c.u); remember(c.u, t); toast(f('newText', { n: n.displayName })); refresh(); }
  };
  sv.nextC = X(sv.nextC || 0, Date.now() + 9e4); save();
  // 함께 사는 가족의 문자 (body.js familyOf: 가구 유형에서 추정한 호칭). 그 시각(게임 시계)에 어울리는 말만, 12 ~ 25분에 한 번
  const famText = () => {
    const fm = sv.fam; if (sv.dnd || call || !fm?.length) return;
    const npc = typeof G.npc === 'function' ? G.npc() : G.npc, me = npc?.life?.n, h = npc?.simH ?? (+G.hour >= 0 ? +G.hour : (Date.now() / 36e5 + 9) % 24);
    const ok = fm.flatMap(m => (J.famT?.[m.k] || []).filter(([a, b]) => h >= a && h < b).map(x => [m, x[2]])); if (!ok.length) return;
    const [m, t0] = ok[F(Math.random() * ok.length)], old = +me?.age >= 60, fem = /여/.test(me?.sex || '');
    const tr = x => window.__i18n?.tr?.(x) ?? x; // 영어 모드: 틀을 먼저 옮기고 채운다
    const t = fmt(tr(t0), { me: tr(m.k === 'gc' ? (fem ? '할머니' : '할아버지') : old ? (fem ? '어머니' : '아버지') : (fem ? '엄마' : '아빠')) });
    const fc = me && npc?.citizens?.find(c => c.fam?.of === me.uuid && c.fam.k === m.k), nm = fc ? `${tr(m.l)} ${tr(fc.displayName)}` : tr(m.l); /* 가족 시민(family.js)의 이름 */
    msg(f('famFrom', { n: nm }), t); toast(f('newText', { n: nm })); refresh();
  };
  sv.nextF = X(sv.nextF || 0, Date.now() + 15e4);
  G.ensureUi?.().then(u => { u.addBusy?.(() => open || !!pfU); u.addHelp?.('📱 스마트폰', T.help); }, () => {});
  addEventListener('keydown', e => {
    if (e.code === 'Escape' && pfU) { pfClose(); return; }
    if (!open) return;
    if (e.code === 'Escape') close();
    else if (e.code === 'Backspace' && D.activeElement?.tagName !== 'INPUT' && cur) { go(null); e.preventDefault(); }
  });

  // 0.1초마다 길안내 화살표, 1초마다 시계와 실시간 앱(도착 시간) 갱신.
  let tk = 0;
  setInterval(() => {
    if (nav) {
      const dx = nav.x - P.x, dz = nav.z - P.z, d = H(dx, dz), y = st.camYaw;
      if (d < 25) { const mt = nav.meet; toast(f('arrived', { n: nav.name })); speak(f('vArr', { n: nav.name })); setNav(null); if (mt) { cnt('meet'); toast(T.met); openChat(mt); } refresh(); }
      else {
        navEl.firstChild.style.transform = `rotate(${atan2(dx * cos(y) - dz * sin(y), -dx * sin(y) - dz * cos(y))}rad)`;
        navEl.children[1].textContent = nav.name; navEl.children[2].textContent = dist(d);
        const th = J.vTh[nav.th]; if (th && d < th) { nav.th++; speak(f('vDist', { d: th >= 1e3 ? th / 1e3 + T.vKm : th + T.vM, r: relDir(atan2(dx * cos(y) - dz * sin(y), -dx * sin(y) - dz * cos(y))) })); }
      }
    }
    if (bikeM && st.mode !== 'walk') bikeM.visible = false;
    if (trip && !trip.go && performance.now() > trip.t) { trip.go = 1; ride(); }
    if (open && (G.map?.bigOpen || D.querySelector('#ui-menu.open, #sw-srch.open'))) close(); // 메뉴, 큰 지도, 검색이 열리면 폰은 닫는다 (창 둘이 겹치지 않게)
    if (order && performance.now() > order.t) { toast(f('foodDone', { s: order.s, m: order.m })); msg(T.food, f('foodMsg', { s: order.s, m: order.m, p: won(order.p) })); cnt('food'); order = null; refresh(); }
    if (++tk % 10) return;
    tm.textContent = kst();
    if (open && (/sub|bus|bike|taxi|food/.test(cur) || ext[cur]?.live)) refresh();
    if (call) { if (call.s === 'ring' && Date.now() - call.at > 2e4) hang(1); else if (open) render(); }
    if (Date.now() > sv.nextC) { sv.nextC = Date.now() + (24e4 + Math.random() * 24e4); save(); contact(); }
    if (Date.now() > sv.nextF) { sv.nextF = Date.now() + (72e4 + Math.random() * 78e4); save(); famText(); }
    if (tk % 100 === 0) achCheck();
  }, 100);
  tm.textContent = kst();

  return { toggle, close, go, setNav, addApp, call: startCall, contact, get open() { return open; }, get nav() { return nav; } };
}
