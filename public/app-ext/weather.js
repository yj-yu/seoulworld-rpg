// 번들 밖 모듈(public/app-ext, src/lazy-entry.js 가 URL로 불러 make(의존성)을 부름; node 테스트,스크립트는 src 의 같은 이름 파일이 같은 make 를 불러 같은 이름으로 내보냄)
// 실시간 기상(플레이어가 있는 곳, 전국), 미세먼지, 강우/강설 & 한강,산악 바람길(서울) 시각화 시스템
// 실황: Open-Meteo 현재값과 미세먼지(PM2.5, PM10, 나쁨 이상이면 haze)를 플레이어 위치(0.1도 격자, 약 10 km)에서 받는다. 15분마다, 또는 25 km 넘게 옮기면 다시 받는다.
//   전에는 서울 시청 한 점만 받아서 부산, 제주에 있어도 서울 날씨였다. 다른 모듈(계절 장면, 특보, 쌍둥이, 플레이어)이
//   날씨를 바꿔 두었으면 실황은 그 위에 덮지 않고 값(기온, 바람)만 고친다.
export default function make(__lib) {
const { THREE, SEOUL_ORIGIN } = __lib;

const WEATHER_MODES = ['clear', 'haze', 'rain', 'snow', 'wind'];
const WEATHER_LABELS = {
  clear: '☀️ 맑음',
  haze: '🌫️ 박무,미세먼지 (시정 감쇠)',
  rain: '🌧️ 비 (젖은 노면)',
  snow: '❄️ 눈 (강설)',
  wind: '🌬️ 강한 바람 (바람길)',
};

const M_FLOWS = [[37.445, 126.964, .048, 4.6], [37.6585, 126.978, .062, 5.2], [37.5512, 126.9882, .026, 3.4]];
const N = 850, _sw = { x: 0, y: 0, z: 0 }, _cw = { x: 0, y: 0, z: 0 };
const wrap = (v, s) => v > s ? v - s * 2 : v < -s ? v + s * 2 : v;
const rnd = s => (Math.random() - .5) * s;

function makeSnowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  gr.addColorStop(0, '#fff'); gr.addColorStop(.45, '#ebf6ffd1'); gr.addColorStop(1, '#fff0');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Open-Meteo 현재값 -> 날씨 모드 (WMO 날씨 코드)
// 미세먼지 '나쁨' 이상 (환경부 예보 등급: 초미세먼지 PM2.5 36 이상, 미세먼지 PM10 81 이상, ㎍/㎥)이면 맑은 날도 뿌옇게(haze)
const DUST_BAD = { pm25: 36, pm10: 81 };
const dustBad = a => (a?.pm25 ?? -1) >= DUST_BAD.pm25 || (a?.pm10 ?? -1) >= DUST_BAD.pm10;
const fogCode = c => c === 45 || c === 48;
function liveMode(cur, c = cur?.weather_code ?? 0, wind = cur?.wind_speed_10m ?? 0, air = null) {
  return (cur?.snowfall || 0) > 0 || (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow'
    : (cur?.rain || 0) > 0 || (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95 ? 'rain'
    : fogCode(c) || dustBad(air) ? 'haze' : wind >= 8.5 ? 'wind' : 'clear';
}

// 실황을 못 받을 때(오프라인, 막힌 망) 쓰는 기온: 기상청 서울(108) 기후평년값 1991~2020 월평균기온을 달 가운데 날끼리 이어
// 오늘 날짜의 평년 평균을 만들고, 하루 중 기온 변화는 연평균 일교차(최고 17.4, 최저 8.9)의 반 4.2도를 15시 최고로 둔 코사인으로 더한다.
// 계절별 일교차 차이와 그날 날씨는 넣지 않은 단순화이며 실측이 아닌 평년 추정이다.
const SEOUL_NORMAL_C = [-1.9, .7, 6.1, 12.6, 18.2, 22.4, 25.3, 26.1, 21.6, 14.8, 7.2, .4];
// h: 하루 중 시각. 게임 시계(__game.clockH, 깃든 시민의 일과 시계나 하늘 시간대)를 주면 그것으로, 없으면 실제 한국 시각. 날짜는 실제 날짜
function normalTempC(now = Date.now(), h = null) {
  const k = new Date(now + 9 * 36e5), m = k.getUTCMonth(), d = (k.getUTCDate() - 1) / new Date(Date.UTC(k.getUTCFullYear(), m + 1, 0)).getUTCDate() - .5;
  const a = SEOUL_NORMAL_C[m], b = SEOUL_NORMAL_C[(m + (d < 0 ? 11 : 1)) % 12], mean = a + (b - a) * Math.abs(d);
  if (!(h >= 0)) h = k.getUTCHours() + k.getUTCMinutes() / 60;
  return Math.round((mean + 4.2 * Math.cos((h - 15) / 24 * 2 * Math.PI)) * 10) / 10;
}

function createWeatherSystem({ scene, origin = SEOUL_ORIGIN, streamer = null, onToast = null, autoFetch = false }) {
  let nT = 0, curOrigin = origin || SEOUL_ORIGIN, modeIdx = 0, mode = WEATHER_MODES[0], elapsed = 0, wet = 0, snow = 0;
  const liveData = { source: 'kma-normal', tempC: normalTempC(), windSpeedMs: 3.6, windDirDeg: 285, weatherCode: 0, updatedAt: 0 };
  const root = new THREE.Group(); root.name = 'seoul-weather-system'; scene.add(root);

  const lPos = new Float32Array(N * 6), lCol = new Float32Array(N * 6), pts = new Float32Array(N * 4);
  const sPos = new Float32Array(N * 3), sSeed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const o = i * 4, k = i * 3;
    pts[o] = rnd(220); pts[o + 1] = Math.random() * 90; pts[o + 2] = rnd(220); pts[o + 3] = Math.random();
    sPos[k] = rnd(180); sPos[k + 1] = Math.random() * 75; sPos[k + 2] = rnd(180); sSeed[i] = Math.random() * 6.2832;
  }
  const mkAttr = arr => new THREE.BufferAttribute(arr, 3).setUsage(THREE.DynamicDrawUsage);
  const lPA = mkAttr(lPos), lCA = mkAttr(lCol), sPA = mkAttr(sPos);
  const lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute('position', lPA); lineGeo.setAttribute('color', lCA);
  const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .72, depthWrite: false });
  const lineMesh = new THREE.LineSegments(lineGeo, lineMat);
  const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', sPA);
  const snowTex = makeSnowTex();
  const snowMat = new THREE.PointsMaterial({ map: snowTex, color: 0xf8fafc, size: .72, sizeAttenuation: true, transparent: true, opacity: .88, depthWrite: false });
  const snowMesh = new THREE.Points(snowGeo, snowMat);
  [lineMesh, snowMesh].forEach(m => { m.frustumCulled = m.visible = false; m.renderOrder = 4; root.add(m); });

  const sync = (k, tW = +(mode === 'rain'), tS = +(mode === 'snow')) => {
    const mv = (v, t) => Math.abs(v - t) < 1e-3 ? t : v + (t - v) * k;
    wet = mv(wet, tW); snow = mv(snow, tS);
    streamer?.setWeatherPbr?.(wet, snow);
    if (streamer?.mats?.road) streamer.mats.road.metalness = .02 + wet * .18;
  };

  function getWindVector(x, y, z, out = _sw) {
    const lon = curOrigin.lon + x / curOrigin.kx, lat = curOrigin.lat - z / curOrigin.kz;
    const rad = liveData.windDirDeg * .0174533, spd = liveData.windSpeedMs * (1 + Math.min(2, Math.max(0, y - 20) * .0045));
    let wx = -Math.sin(rad) * spd, wy = 0, wz = Math.cos(rad) * spd;
    const ph = (lon - 126.95) * 13.5, dR = (lat - (37.532 + .022 * Math.sin(ph))) / .024;
    if (Math.abs(dR) < 2.5) {
      const e = Math.exp(-dR * dR), wR = e * 5.6;
      wx += wR * .96; wz -= wR * .18 * Math.cos(ph); wy += .25 * e;
    }
    for (const m of M_FLOWS) {
      const dLa = lat - m[0], dLo = lon - m[1], r2 = (dLa * dLa + dLo * dLo) / (m[2] * m[2]);
      if (r2 > 1e-4 && r2 < 4) {
        const k = m[3] * Math.exp(-r2 * .65), s = k / (Math.sqrt(r2) * m[2]);
        wx += dLo * s; wz -= dLa * s; wy -= k * .12;
      }
    }
    out.x = wx; out.y = wy; out.z = wz; return out;
  }

  // haze는 마스크와 대기질 UI가 공유한다. 짙은 안개 여부만 렌더링에 별도로 전달한다.
  const fogRanges = { haze: [420, 4600], rain: [360, 3400], snow: [300, 2900] };
  let foggy = false, lastDustFar;
  function setWeather(nextMode, silent = false, instant = false, denseFog = false) {
    const idx = WEATHER_MODES.indexOf(nextMode);
    if (idx < 0) return mode;
    modeIdx = idx; mode = WEATHER_MODES[idx]; foggy = denseFog;
    lineMesh.visible = mode === 'rain' || mode === 'wind';
    snowMesh.visible = mode === 'snow';
    if (instant) sync(1);
    if (!silent) onToast?.(WEATHER_LABELS[mode]);
    return mode;
  }

  // 실황을 받은 자리와 시각, 실황이 마지막으로 정한 모드 (지금 모드가 이것과 다르면 누군가 바꾼 것이라 덮지 않는다)
  let liveAt = null, liveT = 0, liveBusy = false, autoMode = null;
  const LIVE_EVERY = 15 * 60e3, LIVE_MOVE = 25000;
  const llOf = p => [curOrigin.lat - (p?.z || 0) / curOrigin.kz, curOrigin.lon + (p?.x || 0) / curOrigin.kx];
  async function syncLiveWeather(fetchFn = globalThis.fetch, at = null) {
    if (typeof fetchFn !== 'function') fetchFn = globalThis.fetch;
    const [la0, lo0] = at || [37.5665, 126.978], la = Math.round(la0 * 10) / 10, lo = Math.round(lo0 * 10) / 10;
    const fb = () => { liveData.source = 'seoul-offline-fallback'; if (!liveData.live) liveData.tempC = normalTempC(); };
    if (globalThis.navigator?.onLine === false) { fb(); return liveData; }
    const ctrl = globalThis.AbortController ? new AbortController() : null;
    const tmr = ctrl ? setTimeout(() => ctrl.abort(), 3200) : null;
    try {
      // 미세먼지도 같은 자리에서 (실패해도 날씨는 그대로)
      const aq = fetchFn(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${la}&longitude=${lo}&current=pm10,pm2_5`, ctrl ? { signal: ctrl.signal } : undefined).then(r => (r?.ok ? r.json() : null)).catch(() => null);
      const res = await fetchFn(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m,rain,snowfall,weather_code,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`, ctrl ? { signal: ctrl.signal } : undefined);
      if (!res?.ok) throw 0;
      const cur = (await res.json())?.current;
      if (!cur || typeof cur !== 'object') throw 0;
      liveData.source = 'open-meteo'; liveData.live = true; liveData.lat = la; liveData.lon = lo;
      const n = (v, d) => typeof v === 'number' ? v : d;
      liveData.tempC = n(cur.temperature_2m, liveData.tempC);
      liveData.windSpeedMs = Math.max(.8, n(cur.wind_speed_10m, liveData.windSpeedMs));
      liveData.windDirDeg = n(cur.wind_direction_10m, liveData.windDirDeg);
      liveData.weatherCode = n(cur.weather_code, liveData.weatherCode);
      liveData.updatedAt = Date.now();
      const c = liveData.weatherCode;
      const air = (await aq)?.current, num = v => (typeof v === 'number' ? v : null);
      liveData.pm25 = num(air?.pm2_5); liveData.pm10 = num(air?.pm10);
      const want = liveMode(cur, c, liveData.windSpeedMs, liveData);
      if (autoMode === null || mode === autoMode) {
        // 미세먼지 때문에 뿌옇게 바뀌는 순간 한 번만 알린다 (안개 코드 45, 48이면 그냥 안개)
        if (want === 'haze' && mode !== 'haze' && !fogCode(c)) onToast?.('🌫️ 실제 미세먼지가 나빠서 하늘이 뿌옇게 보여요');
        setWeather(want, true, false, fogCode(c)); autoMode = want;
      }
    } catch { fb(); }
    finally { if (tmr) clearTimeout(tmr); }
    return liveData;
  }

  const liveOn = autoFetch && globalThis.navigator && !navigator.webdriver;
  function liveTick(focusPos, force = false) {
    if (liveBusy) return null;
    const p = llOf(focusPos), far = liveAt && Math.hypot((p[0] - liveAt[0]) * 111000, (p[1] - liveAt[1]) * 89000) > LIVE_MOVE;
    if (!force && liveAt && !far && Date.now() - liveT < LIVE_EVERY) return null;
    liveBusy = true; liveAt = p; liveT = Date.now();
    return syncLiveWeather(globalThis.fetch, p).finally(() => { liveBusy = false; });
  }
  if (liveOn) liveTick(null, true);

  function update(dt, focusPos, todId = 'noon') {
    elapsed += dt;
    if (!liveData.live && (nT -= dt) < 0) { nT = 10; const gh = globalThis.__game?.clockH?.(); if (gh >= 0) liveData.tempC = normalTempC(Date.now(), gh); } // 평년 추정 기온도 게임 시각을 따른다
    if (liveOn && focusPos) liveTick(focusPos);
    sync(Math.min(1, dt * 1.4));
    const cx = focusPos ? focusPos.x : 0, cy = focusPos ? focusPos.y : 20, cz = focusPos ? focusPos.z : 0;
    const fog = scene.fog;
    if (fog) {
      // main.upFog가 매 프레임 설정하는 시간대와 고도별 시정에서 먼지로는 3%만 감쇠.
      // 안개색을 매 프레임 회색으로 섞으면 맑아진 뒤에도 하늘색이 돌아오지 않는다.
      if (mode === 'haze' && !foggy) {
        // 카메라 갱신 없이 날씨만 갱신하는 경우에도 감쇠는 한 번만.
        if (fog.far !== lastDustFar) lastDustFar = fog.far = fog.far - (fog.far - fog.near) * .03;
      } else if (fogRanges[mode]) {
        const [near, far] = fogRanges[mode];
        fog.near = Math.min(fog.near, near); fog.far = Math.min(fog.far, far);
      }
    }
    if (mode === 'rain' || mode === 'wind') {
      const rain = mode === 'rain', span = rain ? 85 : 190;
      lineMat.opacity = rain ? (todId === 'night' ? .38 : .62) : .85;
      if (rain) getWindVector(cx, cy + 20, cz, _cw);
      for (let i = 0; i < N; i++) {
        const p = i * 4, v = i * 6;
        let ox = pts[p], oy = pts[p + 1], oz = pts[p + 2], x0, y0, z0, dx, dy, dz;
        if (rain) {
          const vx = _cw.x * 1.4, vy = -30, vz = _cw.z * 1.4;
          ox += vx * dt; oy += vy * dt; oz += vz * dt;
          if (oy < -8) { oy += 72; ox = rnd(span * 2); oz = rnd(span * 2); }
          ox = wrap(ox, span); oz = wrap(oz, span);
          x0 = cx + ox; y0 = cy + oy; z0 = cz + oz; dx = vx * .055; dy = vy * .055; dz = vz * .055;
          lCol[v] = .68; lCol[v + 1] = .8; lCol[v + 2] = .96; lCol[v + 3] = .42; lCol[v + 4] = .56; lCol[v + 5] = .78;
        } else {
          getWindVector(cx + ox, Math.max(4, cy + oy - 12), cz + oz, _cw);
          const spd = Math.hypot(_cw.x, _cw.z) || 1, ts = 1.65 + Math.min(2.2, spd * .22), w = Math.min(1, spd / 9.5);
          ox = wrap(ox + _cw.x * 2.8 * dt, span); oz = wrap(oz + _cw.z * 2.8 * dt, span);
          oy += (_cw.y + Math.sin(elapsed * 1.6 + pts[p + 3] * 6.28) * .35) * dt;
          if (oy > 105) oy = 6; else if (oy < 4) oy = 100;
          x0 = cx + ox; y0 = Math.max(3, cy + oy - 12); z0 = cz + oz; dx = _cw.x * ts; dy = _cw.y * ts; dz = _cw.z * ts;
          lCol[v] = .2 + (1 - w) * .25; lCol[v + 1] = .85 + w * .15; lCol[v + 2] = .98; lCol[v + 3] = .08; lCol[v + 4] = .45 + w * .3; lCol[v + 5] = .75;
        }
        lPos[v] = x0; lPos[v + 1] = y0; lPos[v + 2] = z0; lPos[v + 3] = x0 - dx; lPos[v + 4] = y0 - dy; lPos[v + 5] = z0 - dz;
        pts[p] = ox; pts[p + 1] = oy; pts[p + 2] = oz;
      }
      lPA.needsUpdate = lCA.needsUpdate = true;
    } else if (mode === 'snow') {
      snowMat.opacity = todId === 'night' ? .52 : .88;
      getWindVector(cx, cy + 15, cz, _cw);
      for (let i = 0; i < N; i++) {
        const o = i * 3, s = sSeed[i];
        let sx = sPos[o] - cx, sy = sPos[o + 1] - cy, sz = sPos[o + 2] - cz;
        if (Math.abs(sx) > 160 || Math.abs(sz) > 160 || Math.abs(sy) > 120) {
          sx = rnd(160); sy = Math.random() * 65; sz = rnd(160);
        }
        sx = wrap(sx + (_cw.x * .45 + Math.sin(elapsed * 1.8 + s) * 1.1) * dt, 80);
        sy -= (3.4 + (s % 1.2)) * dt; if (sy < -6) sy += 68;
        sz = wrap(sz + (_cw.z * .45 + Math.cos(elapsed * 1.5 + s) * 1.1) * dt, 80);
        sPos[o] = cx + sx; sPos[o + 1] = cy + sy; sPos[o + 2] = cz + sz;
      }
      sPA.needsUpdate = true;
    }
  }

  return {
    root, modes: WEATHER_MODES, labels: WEATHER_LABELS,
    get mode() { return mode; }, get label() { return WEATHER_LABELS[mode]; }, get liveData() { return liveData; },
    get wet() { return wet; }, get snow() { return snow; },
    setOrigin(o) { curOrigin = o || SEOUL_ORIGIN; }, setWeather,
    cycleWeather(silent = false) { return setWeather(WEATHER_MODES[(modeIdx + 1) % WEATHER_MODES.length], silent); },
    getWindVector, syncLiveWeather, liveTick, update,
    dispose() { sync(1, 0, 0); scene.remove(root); [lineGeo, lineMat, snowGeo, snowTex, snowMat].forEach(d => d.dispose()); },
  };
}
return { WEATHER_MODES, WEATHER_LABELS, DUST_BAD, dustBad, liveMode, normalTempC, createWeatherSystem };
}
