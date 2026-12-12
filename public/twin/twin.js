// KO-OP digital twin panel (out of bundle lazy module, nothing loads at game start)
// Tabs: 지금 실제 (live weather, air quality, sun for the player's spot, one tap to match the game sky),
// 이 건물 (provenance of the building and road in view, GeoJSON export of the 500 m chunk),
// 검증 (every model number the repo compares with an official statistic, with intervals and error),
// 출처 (dataset registry with license, version and age).
// Opened by Shift+T, the menu home tile [data-sim="twin"] or the phone app; index.html loads this file on first use.
// Auto sync is opt in (localStorage seoulworld-rpg.twin.v1 {auto:1}); then index.html loads the module 20 s after start.
// API: __game.twin = { open(tab), close(), live(lat?, lon?), sun(date?, lat?, lon?), syncSky(), autoSync(on), here(), exportChunk(tx?, tz?), validation(), sources(), core }
import * as core from './twin-core.js';

const D = document, G0 = () => window.__game;
const U = p => new URL(p, D.baseURI).href;
const EN = () => D.documentElement.lang === 'en';
const t = (ko, en) => (EN() ? en : ko);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtN = (v, d = 0) => (Number.isFinite(v) ? v.toLocaleString(EN() ? 'en-US' : 'ko-KR', { maximumFractionDigits: d, minimumFractionDigits: d }) : '-');
const KEY = 'seoulworld-rpg.twin.v1';
const loadPref = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
const savePref = p => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} };
const TOD_ORDER = ['noon', 'sunset', 'night', 'morning'];
const TOD_L = { noon: ['낮', 'Day'], sunset: ['노을', 'Sunset'], night: ['밤', 'Night'], morning: ['아침', 'Morning'] };
const WX_L = { clear: ['맑음', 'Clear'], haze: ['박무, 미세먼지', 'Haze, fine dust'], rain: ['비', 'Rain'], snow: ['눈', 'Snow'], wind: ['바람', 'Wind'] };
const TYPE_L = { 'held-out': ['맞추지 않은 자료로 검증', 'held out'], emergent: ['맞추지 않음 (창발)', 'emergent, not fitted'], calibrated: ['보정값 (맞춘 값)', 'calibrated'], fitted: ['입력, 적합', 'fitted input'] };

let srcP = null, valP = null;
const getJ = u => fetch(U(u)).then(r => { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); });
const sources = () => (srcP ||= getJ('data/twin/sources.json'));
const validation = () => (valP ||= getJ('data/twin/validation.json'));

export function createTwin(G = G0()) {
  if (!D.querySelector('link[data-twin]')) { const css = D.createElement('link'); css.rel = 'stylesheet'; css.href = U('twin/twin.css'); css.dataset.twin = '1'; D.head.appendChild(css); }
  const S = { tab: 'now', live: null, liveAt: 0, liveErr: '', here: null, hereErr: '', msg: '', busy: false };
  let open = false, autoT = 0, hl = null;

  const win = D.createElement('div'); win.id = 'tw-win'; win.className = 'tw-win'; win.setAttribute('translate', 'no');
  D.body.appendChild(win);

  const origin = () => G?.manifest?.origin || { lat: 37.5665, lon: 126.978, kx: 88237.38, kz: 110950 };
  const pos = () => G?.st?.pos ? { x: G.st.pos.x, z: G.st.pos.z } : { x: 0, z: 0 };
  const llAt = (x, z) => { const O = origin(); return [O.lat - z / O.kz, O.lon + x / O.kx]; };
  const here = () => { const p = pos(); return llAt(p.x, p.z); };

  // ---- live data ----
  async function live(lat, lon) {
    if (lat == null) [lat, lon] = here();
    const sun = sunNow(new Date(), lat, lon);
    const ctl = typeof AbortController === 'function' ? new AbortController() : null, to = ctl && setTimeout(() => ctl.abort(), 8000);
    const get = u => fetch(u, ctl ? { signal: ctl.signal } : undefined).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
    try {
      const [w, a] = await Promise.allSettled([get(core.meteoUrl(lat, lon)), get(core.airUrl(lat, lon))]);
      const out = { lat, lon, sun, at: Date.now(), weather: w.status === 'fulfilled' ? core.parseMeteo(w.value) : null, air: a.status === 'fulfilled' ? core.parseAir(a.value) : null };
      out.mode = core.weatherModeFor(out.weather, out.air);
      return out;
    } finally { clearTimeout(to); }
  }
  function sunNow(date = new Date(), lat, lon) {
    if (lat == null) [lat, lon] = here();
    const p = core.sunPosition(date, lat, lon), tm = core.sunTimes(date, lat, lon);
    return { alt: p.alt, az: p.az, rise: tm.rise, set: tm.set, noon: tm.noon, scene: core.sceneForSun(p) };
  }
  async function refreshLive(force) {
    if (!force && S.live && Date.now() - S.liveAt < 5 * 60e3) return S.live;
    S.liveErr = ''; S.busy = true; if (open) render();
    try { S.live = await live(); S.liveAt = Date.now(); if (!S.live.weather && !S.live.air) S.liveErr = t('실시간 자료를 받지 못했습니다 (오프라인이거나 차단됨). 해 위치는 계산값입니다.', 'Could not reach the live feeds (offline or blocked). Sun position is computed locally.'); }
    catch (e) { S.liveErr = String(e.message || e); }
    S.busy = false; if (open) render();
    return S.live;
  }
  // Match the game sky and weather to the real conditions at the player's spot.
  async function syncSky(quiet) {
    const L = await refreshLive(true), env = G?.env, wx = G?.weather;
    const scene = L?.sun?.scene || sunNow().scene, want = TOD_ORDER.indexOf(scene);
    if (env?.pinnedTod && want >= 0) env.applyTod(want, true);
    else if (env?.applyTod && env.tod !== scene && want >= 0) { env.applyTod(want); if (env.tod !== scene) for (let i = 0; i < 4 && env.tod !== scene; i++) env.applyTod(i); env.syncLandmarks?.(); }
    if (wx?.setWeather && L?.weather) wx.setWeather(L.mode, true, false, L.weather.code === 45 || L.weather.code === 48);
    S.msg = env?.pinnedTod ? t('시간대 고정 중입니다. 설정에서 자동으로 바꿀 수 있습니다.', 'Time of day is locked. Select Auto in Settings to resume.') : t(`게임을 실제에 맞췄습니다: ${TOD_L[scene][0]}, ${L?.weather ? WX_L[L.mode][0] : '날씨 자료 없음'}`, `Matched the game to reality: ${TOD_L[scene][1]}, ${L?.weather ? WX_L[L.mode][1] : 'no weather data'}`);
    if (open) render(); else if (!quiet) G?.ui?.toast?.(S.msg);
    return { scene, mode: L?.weather ? L.mode : null, live: L };
  }
  function autoSync(on) {
    const p = loadPref(); p.auto = on ? 1 : 0; savePref(p);
    clearInterval(autoT); autoT = 0;
    if (on) { syncSky(true); autoT = setInterval(() => syncSky(true), 15 * 60e3); }
    if (open) render();
    return !!on;
  }

  // ---- provenance ----
  let chunkBase = null;
  function chunkUrl(file) {
    if (chunkBase == null) {
      const e = performance.getEntriesByType?.('resource')?.find(r => /\/chunks\/c_-?\d+_-?\d+\.bin/.test(r.name));
      chunkBase = e ? e.name.replace(/c_-?\d+_-?\d+\.bin.*$/, '') : U('chunks/');
    }
    return chunkBase + file;
  }
  const chunkCache = new Map();
  function loadChunk(tx, tz) {
    const k = tx + ',' + tz, meta = G?.manifest?.chunks?.[k];
    if (!meta) return Promise.resolve(null);
    if (!chunkCache.has(k)) { chunkCache.set(k, fetch(chunkUrl(meta.file)).then(r => { if (!r.ok) throw new Error('chunk ' + r.status); return r.arrayBuffer(); }).then(core.decodeChunk)); if (chunkCache.size > 6) chunkCache.delete(chunkCache.keys().next().value); }
    return chunkCache.get(k);
  }
  async function pickHere() {
    const p = pos(), [tx, tz] = core.chunkOf(p.x, p.z), cam = G?.camera;
    let dx = 0, dz = 0;
    if (cam?.matrixWorld) { const e = cam.matrixWorld.elements; dx = -e[8]; dz = -e[10]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    const near = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const cx = (tx + a) * 500, cz = (tz + b) * 500;
      if (p.x < cx - 80 || p.x > cx + 580 || p.z < cz - 80 || p.z > cz + 580) continue;
      near.push(loadChunk(tx + a, tz + b).catch(() => null));
    }
    const chs = (await Promise.all(near)).filter(Boolean);
    if (!chs.length) return { seoul: false, lat: here()[0], lon: here()[1], tx, tz };
    const list = [], owner = [];
    for (const c of chs) c.buildings.forEach((b, i) => { list.push(b); owner.push([c, i]); });
    const bi = core.pickBuilding(list, p.x, p.z, dx, dz, 60);
    let road = null, rd = 60;
    for (const c of chs) c.roads.forEach((r, i) => { const d = core.lineDist(r.pts, p.x, p.z); if (d < rd) { rd = d; road = { c, i, r, d }; } });
    const out = { seoul: true, tx, tz, lat: here()[0], lon: here()[1] };
    if (bi >= 0) { const [c, i] = owner[bi], b = list[bi]; out.building = { id: `c_${c.tx}_${c.tz}#b${i}`, b, chunk: c, area: core.ringArea(b.pts), dist: core.ringDist(b.pts, p.x, p.z), prov: core.buildingProvenance(b, G?.manifest) }; }
    if (road) out.road = { id: `c_${road.c.tx}_${road.c.tz}#r${road.i}`, r: road.r, dist: road.d, prov: core.roadProvenance() };
    return out;
  }
  function highlight(b) {
    const THREE = G?.THREE, scene = G?.scene;
    if (hl) { scene?.remove(hl); hl.geometry.dispose(); hl.material.dispose(); hl = null; }
    if (!b || !THREE || !scene) return;
    const p = b.pts, n = p.length / 2, arr = new Float32Array(n * 6);
    let gy = 0; try { gy = G.heightAt?.(p[0], p[1]) ?? 0; } catch {}
    for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) { const o = (i * 2 + k) * 3; arr[o] = p[i * 2]; arr[o + 1] = gy + (k ? b.h + 0.4 : 0.3); arr[o + 2] = p[i * 2 + 1]; }
    const idx = []; for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i * 2, j * 2, i * 2 + 1, j * 2 + 1, i * 2, i * 2 + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3)); g.setIndex(idx);
    hl = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x22d3ee, depthTest: false, transparent: true, opacity: 0.95 }));
    hl.renderOrder = 9; hl.frustumCulled = false; hl.name = 'twin-highlight'; scene.add(hl);
  }
  async function refreshHere() {
    S.hereErr = ''; S.busy = true; if (open) render();
    try { S.here = await pickHere(); highlight(S.here.building?.b); }
    catch (e) { S.hereErr = String(e.message || e); }
    S.busy = false; if (open) render();
    return S.here;
  }
  async function exportChunk(tx, tz) {
    if (tx == null) [tx, tz] = core.chunkOf(pos().x, pos().z);
    const ch = await loadChunk(tx, tz);
    if (!ch) return null;
    const src = await sources().catch(() => ({}));
    return core.chunkGeoJSON(ch, origin(), G?.manifest, src.version || '');
  }
  function download(name, obj) {
    const b = new Blob([JSON.stringify(obj)], { type: 'application/geo+json' }), a = D.createElement('a');
    a.href = URL.createObjectURL(b); a.download = name; D.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ---- rendering ----
  const tabs = [['now', '🌤️', '지금 실제', 'Live now'], ['here', '🏢', '이 건물', 'This building'], ['val', '📏', '검증', 'Validation'], ['src', '📚', '출처', 'Sources']];
  function shell(body) {
    win.innerHTML = `<div class=tw-hd><b>🛰️ ${t('디지털 트윈', 'Digital twin')}</b><small>${t('실제 한국과 맞대어 보기', 'Checked against the real Korea')}</small><button data-x title="${t('닫기', 'Close')}">✕</button></div>
      <div class=tw-tabs>${tabs.map(([id, e, ko, en]) => `<button data-tab="${id}" class="${S.tab === id ? 'on' : ''}">${e} ${t(ko, en)}</button>`).join('')}</div>
      <div class=tw-body>${body}</div>`;
  }
  const card = (h, inner, cls = '') => `<div class="tw-card ${cls}">${h ? `<h4>${h}</h4>` : ''}${inner}</div>`;
  const kv = rows => `<dl class=tw-kv>${rows.filter(Boolean).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  const chip = (txt, col) => `<span class=tw-chip style="--c:${col}">${txt}</span>`;
  const note = s => `<p class=tw-note>${s}</p>`;

  function viewNow() {
    const L = S.live, sun = L?.sun || sunNow(), pref = loadPref(), [lat, lon] = L ? [L.lat, L.lon] : here();
    const age = L ? Math.round((Date.now() - L.at) / 60e3) : null;
    let h = card(t('위치와 시각', 'Place and time'), kv([
      [t('좌표', 'Coordinates'), `${lat.toFixed(4)}, ${lon.toFixed(4)}`],
      [t('지금 (한국 시각)', 'Now (KST)'), core.kst(new Date())],
    ]));
    h += card(`☀️ ${t('해', 'Sun')}`, kv([
      [t('해 뜨는 시각', 'Sunrise'), core.kst(sun.rise)], [t('해 지는 시각', 'Sunset'), core.kst(sun.set)],
      [t('해 높이, 방위', 'Altitude, azimuth'), `${sun.alt.toFixed(1)}°, ${sun.az.toFixed(0)}°`],
      [t('가장 가까운 게임 장면', 'Closest game scene'), t(TOD_L[sun.scene][0], TOD_L[sun.scene][1])],
    ]) + note(t('브라우저에서 계산한 값입니다 (1분 안팎 오차). 게임 하늘은 네 장면 중 가장 가까운 것으로 맞춥니다.', 'Computed in the browser (about 1 minute accuracy). The game sky snaps to the closest of its four scenes.')));
    if (S.busy && !L) h += card('', `<p>${t('실시간 자료를 받는 중...', 'Fetching live data...')}</p>`);
    if (L?.weather) {
      const w = L.weather, wl = core.wmoLabel(w.code);
      h += card(`🌡️ ${t('날씨', 'Weather')}`, kv([
        [t('하늘', 'Sky'), t(wl[0], wl[1])], [t('기온 (체감)', 'Temperature (feels)'), `${fmtN(w.temp, 1)} °C (${fmtN(w.feels, 1)} °C)`],
        [t('습도, 구름', 'Humidity, cloud'), `${fmtN(w.rh)}%, ${fmtN(w.cloud)}%`], [t('바람', 'Wind'), `${fmtN(w.wind, 1)} m/s, ${fmtN(w.windDir)}°`],
        [t('강수', 'Precipitation'), `${fmtN(w.rain, 1)} mm`], [t('자료 시각', 'Data time'), esc(w.time.replace('T', ' '))],
      ]) + note(t('Open-Meteo 예보 모형의 현재값 (CC BY 4.0). 격자 평균이며 기상청 관측소 값이 아닙니다.', 'Open-Meteo forecast model, current hour (CC BY 4.0). Grid cell values, not KMA station observations.')));
    }
    if (L?.air) {
      const a = L.air, g10 = core.pmGrade(a.pm10, 'pm10'), g25 = core.pmGrade(a.pm25, 'pm25'), G_ = core.GRADES;
      const gc = g => g >= 0 ? chip(t(G_[g][0], G_[g][1]), G_[g][2]) : '';
      h += card(`🌫️ ${t('대기질', 'Air quality')}`, kv([
        ['PM10', `${fmtN(a.pm10)} ㎍/㎥ ${gc(g10)}`], ['PM2.5', `${fmtN(a.pm25)} ㎍/㎥ ${gc(g25)}`],
        [t('오존, 이산화질소', 'Ozone, NO2'), `${fmtN(a.o3)}, ${fmtN(a.no2)} ㎍/㎥`],
      ]) + note(t('Copernicus CAMS 모형값 (Open-Meteo, CC BY 4.0, 약 10 km 격자). 등급은 환경부 기준. 에어코리아 측정소 값과 다를 수 있습니다.', 'Copernicus CAMS model via Open-Meteo (CC BY 4.0, about 10 km grid). Grades follow the Korean Ministry of Environment. May differ from AirKorea station readings.')));
    }
    if (L && !L.weather && !L.air && !S.liveErr) S.liveErr = t('실시간 자료를 받지 못했습니다.', 'Live feeds did not answer.');
    if (S.liveErr) h += card('', `<p class=tw-warn>${esc(S.liveErr)}</p>`);
    h += `<div class=tw-acts><button class=tw-go data-a=sync>${t('🎯 게임 하늘과 날씨를 지금 실제처럼', '🎯 Match game sky and weather to now')}</button>
      <button class=tw-b data-a=live>${t('↻ 새로 받기', '↻ Refresh')}</button>
      <label class=tw-tg><input type=checkbox data-a=auto ${pref.auto ? 'checked' : ''}> ${t('15분마다 자동으로 맞추기', 'Keep in sync every 15 minutes')}</label></div>`;
    if (S.msg) h += `<p class=tw-ok>${esc(S.msg)}</p>`;
    if (age != null) h += note(t(`받은 지 ${age}분. 패널을 열 때만 받습니다 (자동 맞추기를 켜면 15분마다).`, `Fetched ${age} min ago. Only fetched while the panel is open, or every 15 minutes with auto sync on.`));
    return h;
  }

  function viewHere() {
    const H = S.here;
    let h = `<div class=tw-acts><button class=tw-go data-a=pick>${t('🔎 바라보는 건물 다시 고르기', '🔎 Pick the building in view')}</button><button class=tw-b data-a=geo>${t('⬇️ 이 구역 GeoJSON', '⬇️ This block as GeoJSON')}</button></div>`;
    if (S.busy && !H) return h + card('', `<p>${t('구역 자료를 읽는 중...', 'Reading block data...')}</p>`);
    if (S.hereErr) h += card('', `<p class=tw-warn>${esc(S.hereErr)}</p>`);
    if (!H) return h;
    if (!H.seoul) return h + card(t('서울 밖', 'Outside Seoul'), `<p>${t('서울 밖 건물은 16 km 전국 타일에서 그립니다. 바닥 모양: V-World GIS건물정보 (AL_D162, AL_D164, 공공누리 제1유형)와 Overture Maps 빈틈 보강 (ODbL). 건물별 출처 조회는 아직 서울 청크만 됩니다.', 'Buildings outside Seoul come from 16 km national tiles. Footprints: V-World GIS buildings (AL_D162, AL_D164, KOGL Type 1) with Overture Maps gap fill (ODbL). Per building lookup works for Seoul chunks only so far.')}</p>`);
    if (H.building) {
      const B = H.building, b = B.b, M = G?.manifest?.heightMeta || {};
      h += card(`🏢 ${t('건물', 'Building')} <code>${esc(B.id)}</code>`, kv([
        [t('용도', 'Use'), t(core.KIND[b.k] || '-', core.KIND_EN[b.k] || '-') + (b.k === 3 ? ` ${chip(t('기본값일 수 있음', 'may be default'), '#64748b')}` : '')],
        [t('높이', 'Height'), `${fmtN(b.h, 1)} m ` + (b.hEst ? chip(t('추정', 'estimated'), '#f59e0b') : chip(t('조사값', 'surveyed'), '#22c55e'))],
        [t('바닥 면적', 'Footprint'), `${fmtN(B.area)} ㎡`],
        [t('바닥 모양 출처', 'Footprint source'), t('V-World GIS 건물통합정보 (대부분) 또는 Overture Maps 빈틈 보강', 'V-World GIS buildings (most) or Overture Maps gap fill')],
        [t('높이 출처', 'Height source'), b.hEst ? t('추정: 같은 용도, 비슷한 크기의 주변 조사 건물 중앙값', 'Estimate: median of surveyed neighbours of the same kind and size') : t('V-World 높이, 층수 또는 도로명주소 전자지도 층수 x 3.5 m 또는 Overture', 'V-World height or floors, or road name map floors x 3.5 m, or Overture')],
        [t('라이선스', 'License'), 'KOGL Type 1, ODbL-1.0'],
        [t('높이 자료 갱신', 'Heights updated'), esc((M.updatedAt || '').slice(0, 10))],
      ]) + note(t('청크에는 건물별 원천 ID가 없어 바닥 모양 출처는 두 자료 중 하나라는 것까지만 알 수 있습니다.', 'Chunks keep no per building source id, so the footprint is known to come from one of the two datasets, not which.')));
    } else h += card('', `<p>${t('60 m 안에 바라보는 건물이 없습니다.', 'No building in view within 60 m.')}</p>`);
    if (H.road) {
      const R = H.road, r = R.r;
      h += card(`🛣️ ${t('가까운 도로', 'Nearest road')} <code>${esc(R.id)}</code>`, kv([
        [t('등급', 'Class'), t(core.ROAD[r.c] || '-', core.ROAD_EN[r.c] || '-')], [t('폭', 'Width'), `${fmtN(r.w, 1)} m ${chip(t('등급 기본값', 'class default'), '#64748b')}`],
        [t('거리', 'Distance'), `${fmtN(R.dist)} m`],
        [t('특성', 'Flags'), [r.flags & 1 && t('다리', 'bridge'), r.flags & 2 && t('일방통행', 'one way'), r.flags & 4 && t('버스전용차로 (OA-22396)', 'bus lane (OA-22396)')].filter(Boolean).join(', ') || '-'],
        [t('출처', 'Source'), 'Overture Maps transportation 2026-11-18.0 (OpenStreetMap), ODbL-1.0'],
      ]));
    }
    h += note(t('연구용: __game.twin.exportChunk() 로 이 500 m 구역을 출처 표시가 붙은 GeoJSON으로 받을 수 있습니다. ID 형식 c_{tx}_{tz}#b{번호}.', 'For research: __game.twin.exportChunk() returns this 500 m block as GeoJSON with provenance on every feature. ID format c_{tx}_{tz}#b{index}.'));
    return h;
  }

  let V = null, SRC = null;
  function viewVal() {
    if (!V) { validation().then(v => { V = v; if (open && S.tab === 'val') render(); }, e => { S.hereErr = String(e); }); return card('', `<p>${t('불러오는 중...', 'Loading...')}</p>`); }
    let h = note(t('이 저장소의 모형이 공식 통계와 맞대어 본 모든 숫자입니다. 보정값은 맞춘 값이라 잘 맞는 것이 당연하고, 맞추지 않은 행이 진짜 검증입니다.', 'Every model number this repository compares with an official statistic. Calibrated rows match by construction; the held out and emergent rows are the real test.'));
    const C = V.coverage;
    h += card(`🧱 ${t('3D 세계 자료 범위 (서울)', '3D world data coverage (Seoul)')}`, kv([
      [t('건물', 'Buildings'), fmtN(C.buildings)], [t('조사된 높이 비율', 'Share with surveyed height'), `${fmtN(C.heightSurveyedShare * 100, 1)}%`],
      [t('추정 높이', 'Estimated heights'), fmtN(C.heightEstimated)], [t('도로 구간', 'Road runs'), fmtN(C.roads)],
      [t('원자료 건물 (V-World, Overture 보강)', 'Source buildings (V-World, Overture fill)'), `${fmtN(C.sourceBuildings?.vworld)}, ${fmtN(C.sourceBuildings?.overtureGapFill)}`],
      [t('겹침으로 뺀 건물', 'Dropped for overlaps'), fmtN(Object.values(C.sourceBuildings?.droppedConflicts || {}).reduce((a, b) => a + b, 0))],
    ]));
    for (const g of V.groups) {
      const rows = g.rows.map(r => {
        const e = core.rowError(r), isR = r.metric === 'r', dp = Math.abs(r.target) >= 1000 ? 0 : Math.abs(r.target) >= 10 ? 1 : isR ? 3 : Math.abs(r.target) < 1 ? 3 : 2;
        const sim = fmtN(r.sim, dp) + (r.lo != null ? `<small> [${fmtN(r.lo, dp)}, ${fmtN(r.hi, dp)}]</small>` : '');
        const tgt = isR ? t('1에 가까울수록', 'closer to 1') : fmtN(r.target, dp);
        const err = isR ? 'r ' + fmtN(r.sim, 3) : (e.err * 100).toFixed(1) + '%', bar = Math.min(100, (isR ? e.err * 400 : e.err * 400));
        const ty = TYPE_L[r.type] || [r.type, r.type];
        return `<tr class="tw-r-${e.cls}"><td>${esc(t(r.name, r.en))}<br><small class=tw-ty data-t="${esc(r.type)}">${esc(t(ty[0], ty[1]))}</small></td><td>${sim}</td><td>${tgt}</td><td><i class=tw-bar style="--w:${bar.toFixed(0)}%"></i>${err}</td></tr>`;
      }).join('');
      h += card(esc(t(g.title, g.en)), `<table class=tw-t><thead><tr><th>${t('지표', 'Metric')}</th><th>${t('모형', 'Model')}</th><th>${t('공식', 'Official')}</th><th>${t('오차', 'Error')}</th></tr></thead><tbody>${rows}</tbody></table>` + note(esc(t(g.noteKo || g.note, g.note)) + ` <code>${esc(g.doc)}</code>`));
    }
    h += card(`⚠️ ${t('아직 검증하지 못한 것', 'Not validated yet')}`, `<ul class=tw-ul>${V.limits.map(l => `<li>${esc(t(l[0], l[1]))}</li>`).join('')}</ul>`);
    h += `<div class=tw-acts><button class=tw-b data-a=valjson>⬇️ validation.json</button></div>`;
    return h;
  }

  function viewSrc() {
    if (!SRC) { sources().then(v => { SRC = v; if (open && S.tab === 'src') render(); }, () => {}); return card('', `<p>${t('불러오는 중...', 'Loading...')}</p>`); }
    const KL = { live: ['실시간', 'live', '#22d3ee'], static: ['정적', 'static', '#64748b'], validation: ['검증용', 'validation', '#a78bfa'], model: ['모형', 'model', '#f59e0b'] };
    const now = Date.now();
    const ageOf = v => { const m = String(v || '').match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/); if (!m) return null; const d = Date.UTC(+m[1], (+m[2] || 12) - 1, +m[3] || 28); return Math.max(0, Math.round((now - d) / 864e5)); };
    let h = note(esc(t('게임 속 모든 객체가 기대는 자료 목록입니다. 버전은 이 저장소에 기록된 배포일 또는 내려받은 날이며, 기록이 없으면 비워 둡니다.', SRC.note)));
    for (const s of SRC.sources) {
      const k = KL[s.kind] || KL.static, a = s.version === 'live' ? null : ageOf(s.version);
      h += `<div class=tw-src><div>${chip(t(k[0], k[1]), k[2])} <b>${esc(t(s.name, s.en))}</b></div>
        <small>${esc(s.publisher)}, ${esc(s.license)}, ${t('버전', 'version')} ${s.version ? esc(s.version) : `<em>${t('기록 없음', 'not recorded')}</em>`}${a != null ? `, ${t(`약 ${a}일 전`, `about ${a} days old`)}` : ''}</small>
        <small class=tw-feeds>${esc(s.feeds)}${s.url ? ` <a href="${esc(s.url)}" target=_blank rel=noopener>↗</a>` : ''}</small></div>`;
    }
    return h;
  }

  function render() {
    if (!open) return;
    const sc = win.querySelector('.tw-body')?.scrollTop || 0;
    shell(S.tab === 'now' ? viewNow() : S.tab === 'here' ? viewHere() : S.tab === 'val' ? viewVal() : viewSrc());
    const b = win.querySelector('.tw-body'); if (b) b.scrollTop = sc;
  }
  function show(tab) {
    if (tab && tabs.some(x => x[0] === tab)) S.tab = tab;
    open = true; win.classList.add('on'); D.exitPointerLock?.(); render();
    if (S.tab === 'now') refreshLive(); else if (S.tab === 'here') refreshHere();
  }
  function hide() { open = false; win.classList.remove('on'); highlight(null); }

  win.addEventListener('click', e => {
    const el = e.target.closest('button, input'); if (!el) return;
    if (el.dataset.x !== undefined) return hide();
    if (el.dataset.tab) { S.tab = el.dataset.tab; render(); if (S.tab === 'now') refreshLive(); if (S.tab === 'here') refreshHere(); else highlight(null); return; }
    const a = el.dataset.a;
    if (a === 'sync') syncSky();
    else if (a === 'live') refreshLive(true);
    else if (a === 'auto') autoSync(el.checked);
    else if (a === 'pick') refreshHere();
    else if (a === 'geo') exportChunk().then(g => { if (g) download(`koop-${g.metadata.chunk}.geojson`, g); else { S.hereErr = t('서울 청크 밖이라 내려받을 구역이 없습니다.', 'No Seoul chunk here to export.'); render(); } });
    else if (a === 'valjson') validation().then(v => download('koop-twin-validation.json', v));
  });
  // Re-render in the other language when the player switches it.
  new MutationObserver(() => open && render()).observe(D.documentElement, { attributes: true, attributeFilter: ['lang'] });
  addEventListener('keydown', e => {
    if (D.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(D.activeElement.tagName) && D.activeElement.type !== 'checkbox') return;
    if (e.code === 'KeyT' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) open ? hide() : show(); }
    else if (open && e.code === 'Escape') { e.stopImmediatePropagation(); hide(); }
  }, true);
  D.addEventListener('click', e => { if (e.target.closest?.('[data-sim="twin"]')) setTimeout(() => show(), 0); }, true);
  G?.ensureUi?.().then(u => { u.addBusy?.(() => open); u.addHelp?.('🛰️ 디지털 트윈', [['실제 날씨, 대기질, 해 위치와 맞추기, 건물 출처, 공식 통계 검증', 'Shift+T']]); }, () => {});

  const api = {
    open: show, close: hide, get isOpen() { return open; },
    live, sun: sunNow, syncSky, autoSync, here: refreshHere, exportChunk, validation, sources, core,
  };
  if (G) G.twin = api;
  if (loadPref().auto) autoSync(true);
  return api;
}

if (typeof window !== 'undefined' && !window.__koopTwinStarted) { window.__koopTwinStarted = 1; try { createTwin(window.__game); } catch (e) { console.warn('[twin] 디지털 트윈을 불러오지 못했습니다', e); } }
