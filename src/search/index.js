import './search.css';
import { getSh, fmt, ldJ, svJ } from '../streamer.js';

const R = 6378137, P = Math.PI, D = P / 180, RD = R * D, _UI = getSh().ui, _SR = _UI.srch, CHO = _UI.map.cho;
const _RE = _SR.re.map(s => new RegExp(s, 'i'));
export const SEOUL_BOUNDS = { latMin: 37.41, latMax: 37.71, lonMin: 126.75, lonMax: 127.2 };
export const KOREA_BOUNDS = { latMin: 33.02, latMax: 38.68, lonMin: 124.48, lonMax: 131.97 };
const inB = (b, a, o) => a >= b.latMin && a <= b.latMax && o >= b.lonMin && o <= b.lonMax;
export const inSeoul = (a, o) => inB(SEOUL_BOUNDS, a, o);
export const inKorea = (a, o) => inB(KOREA_BOUNDS, a, o);
export const mercToWgs = (x, y) => ({ lon: x / 111319.4908, lat: (2 * Math.atan(Math.exp(y / R)) - P / 2) * 57.2957795 });
export const wgsToMerc = (a, o) => ({ mx: o * RD, my: Math.log(Math.tan(P / 4 + a * D / 2)) * R });
export const buildNaverMapUrl = (a, o, z = 16) => { const m = wgsToMerc(a, o); return `${_SR.url[0]}${m.mx.toFixed(2)},${m.my.toFixed(2)},${z}${_SR.url[1]}`; };
export const buildKakaoMapUrl = (a, o, n = 'SeoulWorld') => `${_SR.url[2]}${encodeURIComponent(n)},${a.toFixed(6)},${o.toFixed(6)}`;
export const toChoseong = s => s.replace(/[가-힣]/g, c => CHO[(c.charCodeAt(0) - 44032) / 588 | 0]);
export const matchKorean = (t, q) => !(q = (q || '').toLowerCase().replace(/\s+/g, '')) || (t = (t || '').toLowerCase().replace(/\s+/g, '')).includes(q) || toChoseong(t).includes(q);

export function parseExternalMapInput(raw) {
  const t = (raw || '').trim(); if (!t) return null;
  let a, o, lb, m; const M = r => (m = t.match(r));
  const src = _SR.src[M(/naver/i) ? 0 : M(/kakao/i) ? 1 : M(/google/i) ? 2 : 3];
  if (M(_RE[0])) [, lb, a, o] = m;
  else if (M(_RE[1])) o = 127 + (m[1] - 5e5) / 220594, a = 38 + (m[2] - 125e4) / 277475;
  else if (M(_RE[2])) [, a, o] = m;
  else if (M(_RE[3]) && (a = m[1], M(_RE[4]))) o = m[1];
  else return null;
  a = +a; o = +o; lb ||= M(_RE[5])?.[1];
  if (a > 1e3) ({ lat: a, lon: o } = mercToWgs(a, o));
  else if (a > 120 && o < 42) [a, o] = [o, a];
  try { lb &&= decodeURIComponent(lb.replace(/\+/g, ' ')); } catch {}
  const ok = inKorea(a, o);
  return a + o ? { ok, outOfBounds: !ok, inSeoul: inSeoul(a, o), lat: a, lon: o, label: lb || src, source: src } : null;
}

const mkJ = (s, la, lo, d) => s.split('|').map((n, k) => [n, la[k] / d, lo[k] / d]);
export const QUICK_JUMPS = mkJ(..._SR.qJ);
export const KOREA_QUICK_JUMPS = mkJ(..._SR.kJ);
export const formatShareLocation = (n, a, o) => `${n || 'SeoulWorld'} (${a.toFixed(4)},${o.toFixed(4)}) ${buildNaverMapUrl(a, o)}`;

export function createSearchManager({ manifest, st, teleport, onToast, bridges, map, streamer }) {
  const { lat, lon, kx, kz } = manifest.origin, pos = st.pos, doc = document, SR = _SR;
  const xz = (a, o) => [(o - lon) * kx, -(a - lat) * kz], ll = (x, z) => [lat - z / kz, lon + x / kx];
  const fx = (...v) => v.map(x => x.toFixed(4)) + '', fj = u => fetch(u).then(r => r.json()).catch(() => 0);
  const [rt, inp, ls, ce, nv, kk, t0] = SR.ids.split(',').map(s => doc.getElementById('sw-' + s)), wh = doc.getElementById('where'), ds = rt.dataset;
  let jp = null, ldI = 0, db = [], seen = new Set(), ex = 0, op = false, tab = 'a', tb = t0, ai = 0, vw = [], nt = 0, rid = 0, nom = [], ct = '';
  const dist = i => Math.hypot(i[3] - pos.x, i[4] - pos.z) / 1e3, esc = s => (s || '').replace(/</g, '&lt;');
  const pushDb = row => { if (!seen.has(row[0])) { seen.add(row[0]); db.push(row); } }, add = (n, s, c, a, o) => pushDb([n, s, c, ...xz(a, o)]);
  const stg = v => (v ? svJ(ds.k, v) : ldJ(ds.k, []));
  const syncPool = () => { map.syncCommunity?.(); for (const p of map.pool) pushDb([p.n, p.s, p.c, p.x, p.z]); };

  const init = () => {
    if (ex++) return; syncPool();
    map.onExtend = () => { syncPool(); op && draw(); };
    streamer?.enableKorea?.().then(kr => { map.extendKorea?.(kr); syncPool(); op && draw(); });
    manifest.zones.map(z => add(z.name, '', 'u', z.origin[1], z.origin[0]));
    (globalThis.__jumpSpots || []).map(([n, x, z]) => pushDb([n, '', 'p', x, z]));
    bridges.map(b => add(b[0], '', 'p', (b[1] + b[3]) / 2, (b[2] + b[4]) / 2));
    // 지방 여행 발견(도시 도장, 맛 지도, 사진 명소, KTX 역): 번들 밖 public/journey/search-index.js
    //   (without a base URI, as in the node test document, new URL throws: catch it so init goes on)
    try { jp = import(/* @vite-ignore */ new URL('journey/search-index.js', doc.baseURI).href).then(m => { m.journeyRows(xz).map(pushDb); op && draw(); }).catch(() => {}); } catch { jp = Promise.resolve(); }
    ds.f.split(',').filter(Boolean).map(u => fj(`data/${u}.json`).then(d => d && (
      (d.stations || d.circuits || d).map(x => x.c ? add(x.name, '', 'p', ...x.c) : x.grid ? pushDb([x.nameKo, '', 'l', x.grid.x, x.grid.z]) : add((x.name + '역').replace('역역', '역'), x.lines.join(', '), 's', x.lat, x.lon)),
      op && draw()
    )));
  };

  const go = async (i, src, ns) => {
    set(0); const [a, o] = ll(i[3], i[4]);
    ns || stg([[...i.slice(0, 5), '최근'], ...stg().filter(r => r[0] !== i[0])].slice(0, 6));
    // 역 중심 대신 광장에서 정면을 보게 한다. 원래 검색 좌표와 최근 기록, 외부 지도 링크는 보존한다.
    let [, , , x, z] = i;
    if ((!src || src === 'offline') && i[2] !== 'e' && i[2] !== 'o' && st.mode !== 'fly') {
      const view = i[0] === '서울역' && Math.hypot(x + 584, z - 1178) < 2 ? [-502, 1289, 1.68]
        : /^왕십리역?$/.test(i[0]) && Math.hypot(x - 5300, z - 560) < 80 ? [5242, 560, -1.69] : null;
      if (view) {
        [x, z, st.camYaw] = view;
        st.camPitch = -.04; st.yaw = st.camYaw - Math.PI;
      }
    }
    await teleport(x, z, i[0], a, o);
    return { ok: true, lat: a, lon: o, label: i[0], source: src };
  };
  // 영어로 찾기 ("Gyeongbokgung"): 이름을 en.json 번역이나 로마자로 바꿔 한 번만 기억해 두고 비교한다. 번역기(public/i18n/i18n.js)가 없으면 한 번 불러온다
  const ltn = q => /[a-z]/i.test(q) && q.toLowerCase().replace(/[^a-z0-9]/g, ''), I = () => window.__i18n || void (ldI ||= doc.head.appendChild(Object.assign(doc.createElement('script'), { src: new URL('i18n/i18n.js', doc.baseURI).href, onload: () => op && draw() })));
  const enOf = i => (i.en ??= ltn(I()?.en?.(i[0]) || '') || '');
  const find = (q, c = tab) => {
    init(); const w = i => (i[0] === q ? 0 : i[0].startsWith(q) ? 1e6 + (i[2] === 's') * 5e5 : 2e6) + dist(i), ql = ltn(q), en = ql && I()?.en; // 정확히 같은 이름 먼저, 앞글자가 같으면 역보다 명소 먼저
    return db.filter(i => (c === 'a' || i[2] === c) && (map.mk(i[0] + i[1], q) || en && enOf(i).includes(ql))).sort((x, y) => w(x) - w(y)).slice(0, 14);
  };
  const draw = (q = inp.value.trim()) => {
    const e = parseExternalMapInput(q);
    vw = e ? (e.ok ? [[e.label, fx(e.lat, e.lon), 'e', ...xz(e.lat, e.lon), e.source]] : [])
      : [...(!q && tab === 'a' ? stg() : []), ...find(q, tab), ...(q[1] ? nom : [])];
    if (ai >= vw.length) ai = 0;
    const nav = (a, k, h, cls = '') => `<nav${cls}><b>${h}</b>${a.map((j, i) => `<button data-${k}=${i}>${j[0]}</button>`).join('')}</nav>`; // 머리글은 글자로 (CSS content는 영어로 바뀌지 않음)
    ls.innerHTML = (q ? '' : '<button data-g=1>내 위치로 가기</button>' + nav(QUICK_JUMPS, 'q', '✨ 서울 명소') + nav(KOREA_QUICK_JUMPS, 'k', '🌏 수도권,전국', ' class=kr'))
      + (e && !e.ok ? `<div><b>${ds.oob}</b></div>`
        : vw.map((i, k) => fmt(SR.row, { a: k === ai ? ' class=a' : '', c: i[2], i: k, n: esc(i[0]), s: esc(i[1]), t: i[5] || '', d: dist(i).toFixed(1) })).join('') || (q ? '<p>검색 결과가 없어요. 네이버,카카오,구글 지도 URL이나 좌표를 붙여넣어 보세요</p>' : ''));
    return e;
  };
  const upd = () => {
    ai = 0; nom = []; clearTimeout(nt);
    const q = inp.value.trim(), id = ++rid;
    !draw(q) && q[1] && (q[0] < 'ㄱ' || q[0] > 'ㅎ') && (nt = setTimeout(() => fj(ds.nom + encodeURIComponent(q)).then(d => d && id === rid && (
      nom = d.filter(x => inKorea(+x.lat, +x.lon)).map(x => [...x.display_name.split(',').slice(0, 2), 'o', ...xz(+x.lat, +x.lon), 'OSM']),
      op && draw()
    )), 320));
  };
  const set = (on, q) => {
    op = !!on; rt.className = op ? 'open' : ''; if (!op) return;
    init(); doc.exitPointerLock();
    const [a, o] = ll(pos.x, pos.z), w = wh.textContent;
    ce.innerHTML = `${ct = `${w} (${fx(a, o)})`}<button data-q=c>📋 링크 복사</button>`;
    [nv.href, kk.href] = map.ext(a, o, w); q && (inp.value = q); upd(); inp.focus();
  };
  const teleportByInput = async txt => {
    if (streamer?.enableKorea && !streamer.korea) { map.extendKorea?.(await streamer.enableKorea()); syncPool(); }
    init(); await jp;
    const e = parseExternalMapInput(txt), i = e ? e.ok && [e.label, e.source, 'a', ...xz(e.lat, e.lon)] : find(txt, 'a')[0];
    return i ? go(i, e?.source || 'offline') : (e && onToast(ds.oob), e || { ok: false });
  };
  // 📍 내 위치로 가기: 기기 GPS 한 번 (정밀도 낮게, 10초). 좌표는 이 기기 안에서 순간이동에만 쓰고 보내거나 기록하거나 최근 목록에 남기지 않는다
  const gps = () => {
    const G = navigator.geolocation, T = onToast, M = ['내 위치를 찾는 중이에요', '내 위치가 대한민국 밖이라 갈 수 없어요', '위치 권한이 꺼져 있어요. 브라우저 설정에서 허용하면 내 위치로 갈 수 있어요', '내 위치를 찾지 못했어요. 잠시 뒤 다시 해 보세요', '내 위치를 찾는 데 시간이 너무 걸렸어요. 다시 해 보세요', '내 위치로 가기'];
    // 폰에서는 창이 열린 동안 알림이 뒤로 밀리므로 단추 글자로도 바로 알린다 (4초 뒤 되돌림)
    const say = (k, er) => { const b = ls.querySelector?.('[data-g]'); if (b) { b.textContent = M[k]; b.className = er ? 'er' : ''; if (er) setTimeout(() => b.isConnected && (b.textContent = M[5], b.className = ''), 4e3); } if (er) T(M[k], true); };
    if (!G) return say(3, 1);
    say(0);
    G.getCurrentPosition(async p => {
      const a = p.coords.latitude, o = p.coords.longitude;
      if (!inKorea(a, o)) return say(1, 1);
      if (streamer?.enableKorea && !streamer.korea) { map.extendKorea?.(await streamer.enableKorea()); syncPool(); }
      go(['내 위치', '', 'e', ...xz(a, o)], 'gps', 1);
    }, e => say(e?.code === 1 ? 2 : e?.code === 3 ? 4 : 3, 1), { enableHighAccuracy: false, timeout: 1e4, maximumAge: 6e4 });
  };
  rt.onclick = e => {
    const b = e.target.closest('button'), d = b?.dataset, q = d?.k ? KOREA_QUICK_JUMPS[d.k] : d?.q && QUICK_JUMPS[d.q];
    if (d?.t) tab = d.t, ai = 0, tb.className = '', (tb = b).className = 'on', draw(), inp.focus();
    else if (d?.i) go(vw[d.i]);
    else if (d?.g) gps();
    else if (q) go([q[0], '', 'l', ...xz(q[1], q[2])]);
    else if (d?.q) {
      const t = `${ct} ${nv.href}`, v = inp.value, fb = () => { inp.value = t; inp.select(); doc.execCommand('copy'); inp.value = v; };
      navigator.clipboard?.writeText(t).catch(fb) || fb();
      onToast(SR.copy);
    } else if (e.target === rt || b) set(0);
  };
  inp.oninput = upd;
  inp.onkeydown = e => {
    const k = e.key, n = vw.length, d = (k === 'ArrowDown') - (k === 'ArrowUp');
    if (d || k === 'Enter') e.preventDefault(), d ? n && (ai = (ai + d + n) % n, draw()) : vw[ai] ? go(vw[ai]) : teleportByInput(inp.value);
  };
  return { get open() { return op; }, openModal: q => set(1, q), close: () => set(0), teleportByInput };
}
