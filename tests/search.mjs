// Unit tests for Spotlight '/' UX polish: Quick-Jump Showcase Chips, 1-Click Naver Map Copy Link & Modal Interactions
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  load(url, ctx, next) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    return next(url, ctx);
  },
});

const {
  inSeoul,
  parseExternalMapInput,
  matchKorean,
  buildNaverMapUrl,
  buildKakaoMapUrl,
  QUICK_JUMPS,
  formatShareLocation,
  createSearchManager,
} = await import('../src/search/index.js');

// 1) Curated Quick-Jump Showcase Chips contract
{
  const expected = [
    ['광화문', 37.572, 126.977],
    ['강남 테헤란로', 37.499, 127.031],
    ['상암 DMC', 37.581, 126.890],
    ['노들섬', 37.518, 126.958],
    ['타워팰리스', 37.487, 127.053],
    ['창덕궁', 37.578, 126.990],
    ['북악스카이웨이', 37.597, 126.971],
    ['반포한강', 37.512, 126.998],
  ];
  assert.equal(QUICK_JUMPS.length, 8, 'Must have 8 curated showcase quick-jump chips');
  expected.forEach(([name, lat, lon], idx) => {
    const [qn, qa, qo] = QUICK_JUMPS[idx];
    assert.equal(qn, name);
    assert.ok(Math.abs(qa - lat) < 1e-6 && Math.abs(qo - lon) < 1e-6, `${name} coord mismatch: ${qa},${qo}`);
    assert.equal(inSeoul(qa, qo), true, `${name} must be inside Seoul bounds`);
  });
  console.log('[PASS] QUICK_JUMPS 8 curated showcase locations & exact Seoul coordinates');
}

// 2) formatShareLocation round-trip
{
  const shared = formatShareLocation('광화문 광장', 37.572, 126.977);
  assert.ok(shared.includes('광화문 광장'));
  assert.ok(shared.includes('37.5720,126.9770'));
  const urlMatch = shared.match(/https:\/\/map\.naver\.com\/p\/\?c=[^\s]+/);
  assert.ok(urlMatch, 'Must include Naver Map URL');
  const parsed = parseExternalMapInput(urlMatch[0]);
  assert.equal(parsed.ok, true);
  assert.ok(Math.abs(parsed.lat - 37.572) < 0.0005 && Math.abs(parsed.lon - 126.977) < 0.0005);
  console.log('[PASS] formatShareLocation generates valid Naver Map URL + WGS84 coords');
}

// 3) Lightweight DOM harness for createSearchManager (quick-jump teleport, copy link + fallback, empty-input toggle, keyboard nav)
{
  const byId = new Map();
  const makeEl = (tag, id = '') => {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: '',
      dataset: {},
      textContent: '',
      value: '',
      hidden: false,
      href: '',
      style: { cssText: '' },
      children: [],
      parentNode: null,
      _html: '',
      get innerHTML() { return this._html; },
      set innerHTML(v) { this._html = v; },
      focus() {},
      select() {},
      closest(sel) {
        if (sel === 'button') return this.tagName === 'BUTTON' ? this : null;
        return null;
      },
    };
    if (id) byId.set(id, el);
    return el;
  };

  const rt = makeEl('div', 'sw-srch');
  rt.dataset = { k: 'sw_test_recent', oob: '범위 밖', nom: 'https://example.invalid/?q=', f: '' };
  const inp = makeEl('input', 'sw-inp');
  const t0 = makeEl('button', 'sw-t0'); t0.dataset.t = 'a';
  const ls = makeEl('div', 'sw-list');
  const ce = makeEl('div', 'sw-cur');
  const nv = makeEl('a', 'sw-nv');
  const kk = makeEl('a', 'sw-kk');
  const wh = makeEl('div', 'where'); wh.textContent = '종로구 광화문';

  let execCopied = false;
  const origDoc = globalThis.document;
  const origNav = globalThis.navigator;
  const origLS = globalThis.localStorage;
  const origFetch = globalThis.fetch;

  const store = {};
  globalThis.localStorage = new Proxy(store, {
    get: (t, k) => t[k],
    set: (t, k, v) => ((t[k] = String(v)), true),
  });
  globalThis.fetch = async () => ({ json: async () => [] });
  globalThis.document = {
    body: makeEl('body'),
    getElementById: id => byId.get(id) || null,
    exitPointerLock: () => {},
    execCommand: cmd => { if (cmd === 'copy') execCopied = true; return true; },
  };

  let copiedText = '';
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: async txt => { copiedText = txt; } } },
  });

  try {
    const manifest = { origin: { lat: 37.5665, lon: 126.9780, kx: 88255, kz: 110950 }, zones: [] };
    const st = { pos: { x: 0, z: 0 } };
    const teleports = [];
    const toasts = [];
    const mgr = createSearchManager({
      manifest,
      st,
      teleport: async (x, z, label, lat, lon) => { teleports.push({ x, z, label, lat, lon }); st.pos.x = x; st.pos.z = z; },
      onToast: msg => toasts.push(msg),
      bridges: [],
      map: {
        pool: [
          { n: '서울역', s: '', c: 'l', x: -584, z: 1178 },
          { n: '왕십리역', s: '', c: 's', x: 5268, z: 555 },
          { n: '강남역', s: '2호선', c: 's', x: 4377, z: 7611 },
          { n: '광화문', s: '종로구', c: 'l', x: -97, z: -654 },
        ],
        ext: (a, o, n) => [buildNaverMapUrl(a, o), buildKakaoMapUrl(a, o, n)],
        mk: matchKorean,
      },
    });

    // Open modal with empty input -> quick-jump <nav> inside #sw-list & copy button inside #sw-cur
    mgr.openModal();
    assert.equal(mgr.open, true);
    assert.ok(ls.innerHTML.startsWith('<button data-g=1>내 위치로 가기</button><nav>'), 'GPS button, then quick-jump <nav> rendered when input is empty');
    assert.equal((ls.innerHTML.match(/data-q=\d+/g) || []).length, 8, '8 quick-jump buttons rendered');
    assert.ok(ce.innerHTML.includes('<button data-q=c>📋 링크 복사</button>'), 'Copy button (text in HTML so English mode reaches it) rendered inside #sw-cur');

    // Type query -> quick-jump hidden, choseong matches 강남역
    inp.value = 'ㄱㄴㅇ';
    inp.oninput();
    assert.equal(ls.innerHTML.includes('<nav>'), false, 'Quick-jump chips hidden when query is non-empty');
    assert.ok(ls.innerHTML.includes('강남역'), 'Korean choseong search still matches 강남역');

    // Clear query -> quick-jump visible again
    inp.value = '';
    inp.oninput();
    assert.ok(ls.innerHTML.includes('</button><nav>'));

    // Click Copy Location button (data-q="c") -> copies Naver URL + toast, keeps modal open
    const cpBtn = makeEl('button');
    cpBtn.dataset.q = 'c';
    rt.onclick({ target: cpBtn });
    await new Promise(r => setTimeout(r, 0));
    assert.equal(mgr.open, true, 'Copy link button should not close modal');
    assert.ok(copiedText.includes('https://map.naver.com/p/?c='), 'Clipboard received Naver Map URL');
    assert.ok(copiedText.includes('37.5665,126.9780'), 'Clipboard received WGS84 coordinates');
    assert.equal(toasts.at(-1), '📍 현재 위치 네이버 지도 링크 복사됨');

    // Clipboard rejection fallback -> selects via #sw-inp + execCommand('copy'), restores inp.value, and still toasts
    inp.value = '보존값';
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText: async () => { throw new Error('denied'); } } },
    });
    rt.onclick({ target: cpBtn });
    await new Promise(r => setTimeout(r, 0));
    assert.equal(execCopied, true, 'Fallback execCommand copy executed on clipboard failure');
    assert.equal(inp.value, '보존값', 'inp.value restored after fallback copy');
    assert.equal(toasts.at(-1), '📍 현재 위치 네이버 지도 링크 복사됨');
    inp.value = '';

    // Click Quick-Jump chip #2 ('상암 DMC') -> closes modal and teleports to exact coordinates
    const chipBtn = makeEl('button');
    chipBtn.dataset.q = '2';
    rt.onclick({ target: chipBtn });
    await new Promise(r => setTimeout(r, 0));
    assert.equal(mgr.open, false, 'Quick-jump click must close modal');
    assert.equal(teleports.length, 1);
    assert.equal(teleports[0].label, '상암 DMC');
    assert.ok(Math.abs(teleports[0].lat - 37.581) < 1e-4 && Math.abs(teleports[0].lon - 126.890) < 1e-4);

    // Keyboard ArrowDown + Enter still works cleanly
    mgr.openModal();
    inp.value = '광화문';
    inp.oninput();
    let prevented = false;
    inp.onkeydown({ key: 'ArrowDown', preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
    inp.onkeydown({ key: 'Enter', preventDefault: () => {} });
    await new Promise(r => setTimeout(r, 0));
    assert.equal(mgr.open, false);
    assert.equal(teleports.length, 2);

    console.log('[PASS] Spotlight modal Quick-Jump teleport, Copy Naver Link (+fallback), and keyboard nav');

    // 📍 내 위치로 가기 (8차): 기기 GPS 한 번, 한국 안이면 검색 결과처럼 순간이동, 최근 목록에 남기지 않음. 밖, 거부, 시간 초과는 알림
    let gOpt = null;
    const geo = f => Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation: { getCurrentPosition: (ok, er, o) => { gOpt = o; f(ok, er); } } } });
    const gBtn = makeEl('button'); gBtn.dataset.g = '1';
    const tick = () => new Promise(r => setTimeout(r, 0));
    mgr.openModal(); const s0 = JSON.stringify(store), n0 = teleports.length;
    geo(ok => ok({ coords: { latitude: 37.4979, longitude: 127.0276 } }));
    rt.onclick({ target: gBtn }); await tick(); await tick();
    assert.equal(teleports.length, n0 + 1, 'GPS inside Korea teleports');
    assert.ok(Math.abs(teleports.at(-1).lat - 37.4979) < 1e-4 && Math.abs(teleports.at(-1).lon - 127.0276) < 1e-4);
    assert.equal(mgr.open, false, 'GPS teleport closes the search window');
    assert.equal(JSON.stringify(store), s0, 'GPS position is not saved to the recent list');
    assert.ok(gOpt && gOpt.enableHighAccuracy === false && gOpt.timeout === 1e4, 'low accuracy, 10 s timeout');
    for (const [f, msg] of [[ok => ok({ coords: { latitude: 35.6812, longitude: 139.7671 } }), '내 위치가 대한민국 밖이라 갈 수 없어요'], [(ok, er) => er({ code: 1 }), '위치 권한이 꺼져 있어요. 브라우저 설정에서 허용하면 내 위치로 갈 수 있어요'], [(ok, er) => er({ code: 3 }), '내 위치를 찾는 데 시간이 너무 걸렸어요. 다시 해 보세요'], [(ok, er) => er({ code: 2 }), '내 위치를 찾지 못했어요. 잠시 뒤 다시 해 보세요']]) {
      mgr.openModal(); geo(f); rt.onclick({ target: gBtn }); await tick();
      assert.equal(teleports.length, n0 + 1, 'no teleport on GPS failure'); assert.equal(toasts.at(-1), msg); assert.equal(mgr.open, true, 'window stays open on failure');
    }
    for (const [name, x, z, facing] of [['서울역', -496, 1213, 1], ['왕십리역', 5244, 580, -1]]) {
      await mgr.teleportByInput(name);
      assert.deepEqual([st.pos.x, st.pos.z], [x, z]);
      assert.equal(Math.sign(Math.sin(st.camYaw)), facing);
    }
    st.mode = 'fly';
    await mgr.teleportByInput('서울역');
    assert.deepEqual([st.pos.x, st.pos.z], [-584, 1178]);
    console.log('[PASS] Go to my location: inside Korea teleports without saving, outside/denied/timeout/unavailable toast');
  } finally {
    globalThis.document = origDoc;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    globalThis.localStorage = origLS;
    globalThis.fetch = origFetch;
  }
}

console.log('\nALL search UX polish unit tests PASSED!');
