// UI 겹침 검사: 빌드된 dist/를 실제 브라우저로 켜서 화면 위 HUD와 UI 상자가 서로 겹치는지 본다.
// 세 화면(PC 1280x720, 가로 폰 844x390, 세로 폰 390x844)을 새 창에서 따로 켜고,
// 시작 뒤 8, 22, 40, 60초와 강제 상태(알림 띄우기, 권능 카드, 폰 열고 닫기, 차 타고 내리기)에서 살핀다.
// 그 사이에도 1초마다 페이지 안에서 겹침을 모아, 잠깐 떴다 사라지는 겹침도 잡는다.
// 상자: position fixed/absolute 이고 보이는 요소(캔버스, 화면 90% 이상 덮는 투명 층, 투명도 0, 숨김은 뺀다).
//   스스로 칠하는 것이 없는 투명 틀은 안에서 실제로 칠해지는 자식들의 합집합을 상자로 쓴다.
// 실패: 두 상자가 가로세로 모두 4px 넘게 겹치거나, 상자가 화면 밖으로 4px 넘게 잘리면 종료 코드 1.
// 열린 창 안: 메뉴 탭 4개, 폰 홈, 큰 지도에서 창 안의 누르는 것(버튼, 링크, 입력)과 글 조각끼리 겹치면 실패 (스크롤로 가려진 부분은 잘라서 본다).
// 창 둘이 한꺼번에 열려도 실패 (큰 지도 위에서 E를 눌러 본다).
// 경고(실패 아님): HUD 한 줄 글이 말줄임이나 넘침으로 잘리면 (scrollWidth > clientWidth) 글과 함께 적는다.
// 함께 출력: 화면별 HUD 덮개 비율(칠해진 상자 합집합 / 화면 넓이).
// 사용: npm run build 후 npm run ui:overlap
//   node scripts/ui-overlap-check.mjs [--url http://127.0.0.1:4173/] [--vp desk,land,port] [--times 8,22,40,60] [--parallel] [--shots 폴더]
// Node Playwright가 필요하다 (전역 설치도 찾는다). 세 화면을 차례로 돌려 약 8분 걸린다 (--parallel은 빠르지만 4코어 이하에서는 느려지고 메모리가 모자랄 수 있다).
// 폰 화면은 실제 폰처럼 ?touch=1&lowspec=1로 켠다.
// 8차: 깃든 상태(시민 빙의) 화면 둘을 더 본다. Safari처럼 주소창과 아래 막대가 화면을 줄인 세로 390x664(sport), 낮은 가로 844x340(sland).
//   navigator.webdriver를 숨겨 실제 사용자처럼 무작위 시민으로 시작하고(카드에서 '이 사람으로 살기'), 안 되면 게임 API로 깃든다.
//   깃든 뒤, 걸은 뒤, 생각 말풍선을 띄운 때, 알림과 함께, 소원 알약을 누른 때, 장소 카드를 누른 때를 잰다 (예전 아래 띠가 이 상태에서만 떴다).
//   PC 깃든 상태(pdesk 1280x720)는 기본 목록에 없고 --vp pdesk로 따로 돌린다. 기본 다섯 화면은 4코어에서 약 10분.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const flag = k => process.argv.includes('--' + k);
const VPS = { desk: [1280, 720, false], land: [844, 390, true], port: [390, 844, true], sport: [390, 664, true, 1], sland: [844, 340, true, 1], pdesk: [1280, 720, false, 1] };
const vps = arg('vp', 'desk,land,port,sport,sland').split(',').filter(v => VPS[v]);
const times = arg('times', '8,22,40,60').split(',').map(Number).filter(n => n > 0).sort((a, b) => a - b);
const shots = arg('shots', '');
const t00 = Date.now();

async function loadPw() {
  try { return await import('playwright'); } catch {}
  const req = createRequire(import.meta.url);
  const roots = [process.env.NODE_PATH, path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules'), '/usr/lib/node_modules', '/usr/local/lib/node_modules'].filter(Boolean);
  for (const r of roots) { try { return req(path.join(r, 'playwright')); } catch {} }
  console.error('[FAIL] ui overlap: Node Playwright를 찾지 못함 (npm i -g playwright)'); process.exit(1);
}

let server, url = arg('url', '');
if (!url) {
  const DIST = path.resolve('dist');
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error('[FAIL] ui overlap: dist/index.html 없음, 먼저 npm run build'); process.exit(1); }
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' };
  server = http.createServer((req, res) => {
    const u = decodeURIComponent((req.url || '/').split('?')[0]);
    const f = path.join(DIST, u === '/' ? 'index.html' : u);
    if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/`;
}

// 페이지 안에서 돈다: 상자 모으기, 겹침, 화면 밖, 덮개 비율
const PAGE = () => {
  const W = window, D = document;
  const paints = (e, cs) => {
    const bg = cs.backgroundColor.match(/[\d.]+/g), a = bg ? (bg.length > 3 ? +bg[3] : 1) : 0;
    return a > .05 || cs.backgroundImage !== 'none' || (cs.backdropFilter && cs.backdropFilter !== 'none') || (parseFloat(cs.borderTopWidth) > 0 && !/rgba\(.*, 0\)/.test(cs.borderTopColor)) || /^(IMG|SVG|CANVAS|VIDEO|svg)$/.test(e.tagName);
  };
  const vis = e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : ''));
  // 투명 틀 안에서 실제로 칠해지는 부분(배경, 테두리, 글자, 그림)의 합집합
  const paintRect = (root) => {
    let L = 1e9, T = 1e9, R = -1e9, B = -1e9;
    const add = r => { if (r.width < 1 || r.height < 1) return; L = Math.min(L, r.left); T = Math.min(T, r.top); R = Math.max(R, r.right); B = Math.max(B, r.bottom); };
    const walk = (e, depth) => {
      if (depth > 12 || !vis(e)) return;
      const cs = getComputedStyle(e);
      if (cs.display === 'none') return;
      if (paints(e, cs)) { add(e.getBoundingClientRect()); return; }
      for (const n of e.childNodes) {
        if (n.nodeType === 3 && n.textContent.trim()) { const rg = D.createRange(); rg.selectNodeContents(n); for (const r of rg.getClientRects()) add(r); }
        else if (n.nodeType === 1) walk(n, depth + 1);
      }
    };
    walk(root, 0);
    return R > L ? { left: L, top: T, right: R, bottom: B } : null;
  };
  const boxes = () => {
    const out = [], vw = innerWidth, vh = innerHeight;
    const walk = (e) => {
      const cs = getComputedStyle(e);
      if (cs.display === 'none') return;
      const tag = e.tagName;
      if (tag === 'CANVAS' || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK') return;
      const pos = cs.position === 'fixed' || cs.position === 'absolute' || cs.position === 'sticky';
      if (pos) {
        const r = e.getBoundingClientRect();
        const full = r.width >= vw * .9 && r.height >= vh * .9;
        if (!full) {
          if (!vis(e) || parseFloat(cs.opacity) < .05) return;
          if (r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh || r.width < 4 || r.height < 4) return;
          const pr = paints(e, cs) ? r : paintRect(e);
          if (!pr || pr.right - pr.left < 4 || pr.bottom - pr.top < 4) return;
          out.push({ k: name(e), el: e, r: [Math.round(pr.left), Math.round(pr.top), Math.round(pr.right), Math.round(pr.bottom)], txt: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40) });
          return;
        }
        // 화면을 다 덮는 층: 스스로 칠하면 창(모달)으로 보고 하나의 상자, 투명하면 안으로 들어간다
        if (paints(e, cs) && vis(e) && parseFloat(cs.opacity) >= .05 && cs.pointerEvents !== 'none') { out.push({ k: name(e), r: [0, 0, vw, vh], txt: 'FULL', full: 1 }); return; }
      }
      for (const c of e.children) walk(c);
    };
    for (const c of D.body.children) walk(c);
    return out;
  };
  const overlaps = (bs) => {
    const o = [];
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i].r, b = bs[j].r;
      if (bs[i].full || bs[j].full) continue; // 전체 화면 창은 아래 HUD를 덮어도 된다 (검사는 따로: 창 위로 비치는 HUD)
      const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
      if (w > 4 && h > 4) o.push({ a: bs[i].k, b: bs[j].k, w, h, ar: a, br: b, at: bs[i].txt, bt: bs[j].txt });
    }
    return o;
  };
  const offscreen = (bs) => bs.filter(b => !b.full && (b.r[0] < -4 || b.r[1] < -4 || b.r[2] > innerWidth + 4 || b.r[3] > innerHeight + 4)).map(b => ({ k: b.k, r: b.r, txt: b.txt }));
  const cover = (bs) => {
    const g = 4, w = Math.ceil(innerWidth / g), h = Math.ceil(innerHeight / g), m = new Uint8Array(w * h);
    for (const b of bs) { if (b.full) continue; for (let y = Math.max(0, b.r[1] / g | 0); y < Math.min(h, Math.ceil(b.r[3] / g)); y++) for (let x = Math.max(0, b.r[0] / g | 0); x < Math.min(w, Math.ceil(b.r[2] / g)); x++) m[y * w + x] = 1; }
    let s = 0; for (const v of m) s += v; return +(s / (w * h) * 100).toFixed(1);
  };
  // 창 안 겹침: 누르는 것과 글 조각(자식 요소 없는 글)의 보이는 사각형(스크롤 틀로 자름)끼리. 조상, 자손 관계는 뺀다
  const WINS = ['#ui-menu.open .ui-card', '#ph.on .ph-s', '#bigmap', '.ci-panel .ci-card', '#ui-coach.open'];
  const clipR = (e, root) => {
    const r = e.getBoundingClientRect(); let L = r.left, T = r.top, R = r.right, B = r.bottom;
    for (let a = e.parentElement; a && a !== D.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflow !== 'visible' || cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const q = a.getBoundingClientRect(); L = Math.max(L, q.left); T = Math.max(T, q.top); R = Math.min(R, q.right); B = Math.min(B, q.bottom); }
      if (a === root) break;
    }
    L = Math.max(L, 0); T = Math.max(T, 0); R = Math.min(R, innerWidth); B = Math.min(B, innerHeight);
    return R - L > 2 && B - T > 2 ? [L, T, R, B] : null;
  };
  const wins = () => WINS.map(q => D.querySelector(q)).filter(e => e && vis(e) && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 20);
  const inner = () => {
    const o = [];
    for (const root of wins()) {
      const items = [];
      for (const e of root.querySelectorAll('*')) {
        if (!vis(e)) continue;
        const act = e.matches('button, a[href], input, select, textarea, [role=button], [data-k]');
        const txt = !e.children.length && e.textContent.trim();
        if (!act && !txt) continue;
        const r = clipR(e, root); if (r) items.push({ e, r, act, k: name(e), t: (e.innerText || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 30) });
      }
      for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
        const a = items[i], b = items[j];
        if (!a.act && !b.act) continue;
        if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
        const w = Math.min(a.r[2], b.r[2]) - Math.max(a.r[0], b.r[0]), h = Math.min(a.r[3], b.r[3]) - Math.max(a.r[1], b.r[1]);
        if (w > 4 && h > 4) o.push({ a: name(root) + ' ' + a.k, b: b.k, w: Math.round(w), h: Math.round(h), ar: a.r.map(Math.round), br: b.r.map(Math.round), at: a.t, bt: b.t });
      }
    }
    const ws = wins().filter(e => !e.matches('#ui-coach.open'));
    if (ws.length > 1) o.push({ a: name(ws[0]), b: name(ws[1]), w: 0, h: 0, ar: [], br: [], at: 'window', bt: 'window (two windows open at once)' });
    return o;
  };
  // 잘린 HUD 글: 창이 아닌 상자 안에서 한 줄 글(nowrap)이 넘치면
  const clipped = bs => {
    const o = [];
    for (const b of bs) {
      if (b.full) continue;
      const root = b.el; if (!root) continue;
      for (const e of [root, ...root.querySelectorAll('*')]) {
        if (!vis(e) || !e.textContent.trim()) continue;
        const cs = getComputedStyle(e);
        if (cs.whiteSpace !== 'nowrap' || cs.overflowX === 'visible') continue;
        if (e.scrollWidth > e.clientWidth + 1) o.push({ k: name(e), txt: e.textContent.replace(/\s+/g, ' ').trim().slice(0, 50), sw: e.scrollWidth, cw: e.clientWidth });
      }
    }
    return o;
  };
  W.__uo = { boxes, overlaps, offscreen, cover, inner, clipped, seen: new Map(), off: new Map(), cut: new Map(), t0: performance.now(), tag: 'boot' };
  W.__uo.scan = () => {
    const bs = boxes(), t = Math.round((performance.now() - W.__uo.t0) / 100) / 10;
    for (const o of overlaps(bs)) { const k = [o.a, o.b].sort().join(' x '); if (!W.__uo.seen.has(k)) W.__uo.seen.set(k, { ...o, t, tag: W.__uo.tag }); }
    for (const o of offscreen(bs)) if (!W.__uo.off.has(o.k)) W.__uo.off.set(o.k, { ...o, t, tag: W.__uo.tag });
    for (const o of inner()) { const k = 'in ' + [o.a, o.b].sort().join(' x '); if (!W.__uo.seen.has(k)) W.__uo.seen.set(k, { ...o, t, tag: W.__uo.tag }); }
    for (const o of clipped(bs)) { const k = o.k + ' ' + o.txt; if (!W.__uo.cut.has(k)) W.__uo.cut.set(k, { ...o, t, tag: W.__uo.tag }); }
    return bs.map(({ el, ...b }) => b);
  };
  W.__uo.iv = setInterval(W.__uo.scan, 1000);
};

// 깃든 상태 검사 (8차): 짧게, 깃든 화면만
async function runPoss(pw, vp) {
  const [w, h, touch] = VPS[vp];
  const log = (...a) => console.log(`[${vp}]`, ...a);
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 2 : 1 });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }));
  const p = await ctx.newPage();
  p.setDefaultTimeout(120000);
  await p.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ status: 200, body: '', contentType: 'text/css' }));
  const res = { vp, samples: [] };
  try {
    await p.goto(url + (touch ? '?touch=1&lowspec=1' : ''), { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.__game && document.getElementById('start')?.style.display === 'block', null, { timeout: 120000 });
    await p.evaluate(() => document.getElementById('start').click());
    await p.evaluate(PAGE);
    const setTag = tg => p.evaluate(x => { window.__uo.tag = x; }, tg);
    const sample = async tag => {
      const bs = await p.evaluate(tg => { window.__uo.tag = tg; return window.__uo.scan(); }, tag);
      const cov = await p.evaluate(bs => window.__uo.cover(bs), bs);
      res.samples.push({ tag, n: bs.length, cov });
      if (shots) await p.screenshot({ path: path.join(shots, `${vp}_${tag}.png`) }).catch(() => {});
    };
    // 소개 카드에서 '이 사람으로 살기', 카드가 안 뜨면 게임 API로 깃든다
    await setTag('poss-card');
    const card = await p.waitForFunction(() => document.querySelector('#koop-me button.y'), null, { timeout: 90000 }).then(() => true, () => false);
    if (card) { await p.waitForTimeout(1200); await sample('poss-card'); await p.evaluate(() => document.querySelector('#koop-me button.y')?.click()); }
    else await p.evaluate(() => { void window.__game.ensureNpc?.().then(n => n.readyPromise.then(() => n.liveAs(n.citizens.find(c => c.plan && c.age >= 20), 1))); }); // 기다리지 않는다 (evaluate에는 시간 제한이 없어 멈출 수 있다)
    res.how = card ? 'card' : 'api';
    const ok = await p.waitForFunction(() => window.__game?.npc?.life?.n || document.getElementById('npc-life-btn'), null, { timeout: 30000 }).then(() => true, () => false);
    if (!ok) throw new Error('possession did not start');
    await p.waitForTimeout(6000); await sample('poss');
    await setTag('poss-walk'); await p.keyboard.down('KeyW'); await p.waitForTimeout(3000); await p.keyboard.up('KeyW'); await sample('poss-walk');
    // 생각 말풍선을 붙잡아 둔다 (긴 글로)
    await setTag('poss-think');
    // 말풍선이 스스로 자리를 고르면(box.say, 8차) 그 길로 띄우고, 없으면(예전 판) 글과 투명도를 직접 붙잡는다
    await p.evaluate(() => { const T = '부모님께 전화 한 통 드려야겠다.', box = document.getElementById('npc-life'); const f = () => { if (box?.say) box.say(T); else { const t = box?.querySelector('.th'); if (t) { t.textContent = '💭 ' + T; t.style.opacity = 1; } } }; f(); window.__uoTh = setInterval(f, box?.say ? 2000 : 100); });
    await p.waitForTimeout(1500); res.think = await p.evaluate(() => { const t = document.querySelector('#npc-life .th'), r = t?.getBoundingClientRect(); return t ? `${getComputedStyle(t).opacity === '0' || getComputedStyle(document.getElementById('npc-life')).visibility === 'hidden' ? 'hidden' : 'shown'} [${[r.left, r.top, r.right, r.bottom].map(Math.round)}]` : 'none'; });
    await sample('poss-think');
    await setTag('poss-think+toast'); await p.evaluate(() => { const t = document.getElementById('toast'); if (t) { t.textContent = 'UI overlap check toast message while possessed'; t.style.opacity = 1; } });
    await p.waitForTimeout(700); await sample('poss-think+toast');
    await p.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.opacity = 0; }); await p.waitForTimeout(500);
    // 소원 알약 누르기 (펼침)
    await setTag('poss-wish'); res.wish = await p.evaluate(() => { const e = document.getElementById('god-wish'); e?.click(); return !!e; });
    await p.waitForTimeout(1000); await sample('poss-wish');
    await p.evaluate(() => document.querySelector('#god-wish .hd')?.click()); await p.waitForTimeout(600); // 접기 단추
    // 장소 카드 누르기 (자세히)
    await setTag('poss-hud'); await p.evaluate(() => document.getElementById('hud')?.click()); await p.waitForTimeout(800); await sample('poss-hud');
    await setTag('poss-hud+toast'); await p.evaluate(() => { const t = document.getElementById('toast'); if (t) { t.textContent = 'UI overlap check toast message with the place card open'; t.style.opacity = 1; } });
    await p.waitForTimeout(700); await sample('poss-hud+toast');
    await p.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.opacity = 0; });
    res.hudTxt = await p.evaluate(() => document.getElementById('hud')?.innerText.replace(/\s+/g, ' ').slice(0, 300));
    await p.evaluate(() => clearInterval(window.__uoTh));
    const r = await p.evaluate(() => ({ ov: [...window.__uo.seen.values()], off: [...window.__uo.off.values()], cut: [...window.__uo.cut.values()] }));
    res.overlaps = r.ov; res.off = r.off; res.cut = r.cut;
  } catch (e) { res.error = String(e.message || e).slice(0, 300); }
  await b.close();
  res.sec = Math.round((Date.now() - t00) / 1000);
  log(`done in ${res.sec} s`);
  return res;
}

async function runVp(pw, vp) {
  if (VPS[vp][3]) return runPoss(pw, vp);
  const [w, h, touch] = VPS[vp];
  const log = (...a) => console.log(`[${vp}]`, ...a);
  const b = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 2 : 1 });
  const p = await ctx.newPage();
  p.setDefaultTimeout(120000);
  await p.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ status: 200, body: '', contentType: 'text/css' }));
  const res = { vp, samples: [] };
  try {
    await p.goto(url + (touch ? '?touch=1&lowspec=1' : ''), { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.__game && document.getElementById('start')?.style.display === 'block', null, { timeout: 120000 });
    await p.evaluate(() => document.getElementById('start').click());
    await p.evaluate(PAGE);
    const t0 = Date.now();
    const at = async s => { const d = s * 1000 - (Date.now() - t0); if (d > 0) await p.waitForTimeout(d); };
    const sample = async tag => {
      const bs = await p.evaluate(tg => { window.__uo.tag = tg; return window.__uo.scan(); }, tag);
      const cov = await p.evaluate(bs => window.__uo.cover(bs), bs);
      res.samples.push({ tag, n: bs.length, cov });
      if (shots) await p.screenshot({ path: path.join(shots, `${vp}_${tag}.png`) }).catch(() => {});
    };
    const setTag = tg => p.evaluate(x => { window.__uo.tag = x; }, tg);
    for (const s of times) {
      // 40초 전후로 3초 걷기 (앞으로 W)
      if (s >= 40 && !res.walked) { await at(s - 4); await setTag('walk'); await p.keyboard.down('KeyW'); await p.waitForTimeout(3000); await p.keyboard.up('KeyW'); res.walked = 1; }
      await at(s); await setTag(s + 's'); await sample(s + 's');
    }
    // 강제 상태: 알림 (__game에 toast가 없어 #toast를 main.js처럼 직접 띄운다)
    await setTag('toast'); await p.evaluate(() => { const t = document.getElementById('toast'); if (t) { t.textContent = 'UI overlap check toast message'; t.style.opacity = 1; } });
    await p.waitForTimeout(500); await sample('toast');
    await p.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.opacity = 0; }); await p.waitForTimeout(800);
    // 권능 카드: 느린 화면에서도 검사하는 동안 떠 있게 붙잡아 둔다
    await setTag('power');
    await p.evaluate(() => import(new URL('god/god.js', document.baseURI).href).then(m => { m.wake('fix', 1); window.__uoHold = setInterval(() => document.getElementById('god-wake')?.classList.add('on'), 100); }).catch(() => {}));
    await p.waitForTimeout(900); await sample('power');
    await p.evaluate(() => { clearInterval(window.__uoHold); document.getElementById('god-wake')?.remove(); }); await p.waitForTimeout(800);
    // 폰 열기, 닫기
    await setTag('phone');
    await p.evaluate(() => document.getElementById(document.body.classList.contains('mb-touch') ? 'mb-phone' : 'phone-btn')?.click());
    /* 폰 모듈은 처음 누를 때 불러온다: 소프트웨어 렌더러에서는 몇 초 걸려서, 열릴 때까지 기다린 뒤 잰다 */
    /* 5차: 폰이 열린 것을 확인한 뒤 재고, 📱 단추로 닫아 닫힌 것을 확인한 뒤 잰다 (늦게 열린 폰을 '닫힌 뒤'로 재던 것) */
    const phOn = () => p.evaluate(() => !!document.getElementById('ph')?.classList.contains('on'));
    const phOpened = await p.waitForFunction(() => document.getElementById('ph')?.classList.contains('on'), null, { timeout: 15000 }).then(() => true, () => false);
    await p.waitForTimeout(1000); await sample(phOpened ? 'phone' : 'phone-not-opened');
    for (let i = 0; i < 3 && await phOn(); i++) {
      await p.evaluate(() => document.getElementById(document.body.classList.contains('mb-touch') ? 'mb-phone' : 'phone-btn')?.click());
      await p.waitForFunction(() => !document.getElementById('ph')?.classList.contains('on'), null, { timeout: 4000 }).catch(() => {});
    }
    const phStuck = await phOn(); if (phStuck) res.phoneStuck = 1;
    await p.waitForTimeout(1200); await setTag('phone-closed'); await sample(phStuck ? 'phone-still-open' : 'phone-closed');
    // 메뉴 탭 4개 (창 안 겹침), 큰 지도, 지도 위에서 E (창 둘 금지)
    await p.evaluate(() => document.getElementById(document.body.classList.contains('mb-touch') ? 'mb-menu' : 'menu-btn')?.click());
    await p.waitForTimeout(800);
    for (const t of ['quick', 'places', 'set', 'help']) {
      await setTag('menu-' + t); await p.evaluate(x => document.querySelector(`#ui-menu .ui-tabs [data-t="${x}"]`)?.click(), t);
      await p.waitForTimeout(700); await sample('menu-' + t);
    }
    await p.evaluate(() => document.querySelector('#ui-menu .ui-x')?.click()); await p.waitForTimeout(600);
    await setTag('map');
    if (touch) await p.evaluate(() => document.getElementById('mini')?.click()); else { await p.evaluate(() => document.getElementById('c')?.focus()); await p.keyboard.press('KeyM'); }
    await p.waitForTimeout(1500); await sample('map');
    if (!touch) { await setTag('map+E'); await p.keyboard.press('KeyE'); await p.waitForTimeout(800); await sample('map+E'); }
    if (await p.evaluate(() => document.getElementById('bigmap')?.style.display === 'flex')) { if (touch) await p.evaluate(() => document.getElementById('mini')?.click()); else await p.keyboard.press('KeyM'); }
    await p.waitForTimeout(800);
    // 차 타고 내리기
    await setTag('car');
    if (touch) await p.evaluate(() => document.getElementById('mb-btn-car')?.click()); else { await p.evaluate(() => document.getElementById('c')?.focus()); await p.keyboard.press('KeyF'); }
    await p.waitForTimeout(3000); await sample('car');
    // 5차: 운전 중 위치 한 줄(#spd-w)과 알림이 함께 뜬 때
    await setTag('car+toast'); await p.evaluate(() => { const t = document.getElementById('toast'); if (t) { t.textContent = 'UI overlap check toast message while driving'; t.style.opacity = 1; } });
    await p.waitForTimeout(500); await sample('car+toast');
    await p.evaluate(() => { const t = document.getElementById('toast'); if (t) t.style.opacity = 0; });
    if (touch) await p.evaluate(() => document.getElementById('mb-btn-car')?.click()); else await p.keyboard.press('KeyF');
    await p.waitForTimeout(2000); await setTag('car-out'); await sample('car-out');
    // 5차: 비행 (변신 장면은 건너뛴다)
    await setTag('fly');
    if (touch) await p.evaluate(() => document.getElementById('mb-btn-fly')?.click()); else await p.keyboard.press('KeyG');
    await p.waitForTimeout(600); if (touch) await p.evaluate(() => dispatchEvent(new PointerEvent('pointerdown'))); else await p.keyboard.press('KeyX');
    await p.waitForFunction(() => window.__game?.st?.mode === 'fly', null, { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(2500); await sample('fly');
    const r = await p.evaluate(() => ({ ov: [...window.__uo.seen.values()], off: [...window.__uo.off.values()], cut: [...window.__uo.cut.values()] }));
    res.overlaps = r.ov; res.off = r.off; res.cut = r.cut;
  } catch (e) { res.error = String(e.message || e).slice(0, 300); }
  await b.close();
  res.sec = Math.round((Date.now() - t00) / 1000);
  log(`done in ${res.sec} s`);
  return res;
}

const pw = await loadPw();
const results = [];
if (!flag('parallel')) { for (const v of vps) results.push(await runVp(pw, v)); }
else results.push(...await Promise.all(vps.map(v => runVp(pw, v))));
server?.close();

let fail = 0;
console.log('\n== UI overlap check ==');
for (const r of results) {
  const [w, h] = VPS[r.vp];
  if (r.error) { fail++; console.log(`[${r.vp} ${w}x${h}] ERROR ${r.error}`); continue; }
  const cov = r.samples.map(s => `${s.tag}:${s.cov}%`).join(' ');
  const covMax = Math.max(...r.samples.filter(s => !/phone(-not-opened|-still-open)?$/.test(s.tag)).map(s => s.cov));
  if (r.phoneStuck) console.log(`[${r.vp}] warn: the phone did not close with its button, the phone-closed sample was skipped`);
  if (r.how) console.log(`[${r.vp}] possessed via ${r.how}, wish pill ${r.wish ? 'yes' : 'no'}, thought bubble ${r.think}, place card: ${r.hudTxt || ''}`);
  console.log(`[${r.vp} ${w}x${h}] overlaps ${r.overlaps.length}, off-screen ${r.off.length}, cut text ${(r.cut || []).length} (warn), HUD coverage max ${covMax}% (${cov})`);
  for (const o of r.overlaps) console.log(`  OVERLAP @${o.t}s (${o.tag}) ${o.a} [${o.ar}] "${o.at}" x ${o.b} [${o.br}] "${o.bt}" by ${o.w}x${o.h}px`);
  for (const o of r.off) console.log(`  OFFSCREEN @${o.t}s (${o.tag}) ${o.k} [${o.r}] "${o.txt}"`);
  for (const o of r.cut || []) console.log(`  warn CUT @${o.t}s (${o.tag}) ${o.k} "${o.txt}" ${o.sw}px in ${o.cw}px`);
  fail += r.overlaps.length + r.off.length;
}
console.log(`total ${Math.round((Date.now() - t00) / 1000)} s`);
if (flag('json')) console.log(JSON.stringify(results));
if (fail) { console.log(`[FAIL] ui overlap: ${fail}건`); process.exit(1); }
console.log('[PASS] ui overlap: 0건');
