// node scripts/indoor-dock-check.mjs (Playwright Chromium). Exercise real pointer capture and tap synthesis.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = http.createServer((req, res) => {
  const url = req.url;
  if (url === '/') return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/touch.css"><body><div id="mb-root"><div id="mb-stick"></div><div id="mb-look-zone"></div></div><button class="mb-ext" id="mb-btn-view">view</button>');
  if (url === '/touch.css') {
    res.setHeader('Content-Type', 'text/css');
    return res.end(fs.readFileSync('src/mobile-touch.css'));
  }
  if (url === '/indoor-ui.js' || url === '/indoor-dock.js') {
    res.setHeader('Content-Type', 'text/javascript');
    return res.end(fs.readFileSync('public/interact' + url));
  }
  res.writeHead(404).end();
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({ viewport: mobile ? {width:390,height:844} : {width:1280,height:720}, isMobile:mobile, hasTouch:mobile });
    await page.goto('http://127.0.0.1:' + server.address().port);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints:x == null ? [] : [{x,y,id:1}]});
    for (const home of [true,false]) {
      const id = home ? 'hm-ui' : 'ci-ui';
      await page.evaluate(async ({mobile,home,id}) => {
        const {indoorUi} = await import('./indoor-ui.js');
        const cls = home ? 'hm-in' : 'ci-inside';
        document.body.className = cls + (mobile ? ' mb-touch' : '');
        document.getElementById('mb-root').classList.toggle('active',mobile);
        window.calls = []; window.leaks = 0;
        window.addEventListener('pointerdown', () => window.leaks++);
        const ui = window.ui = indoorUi({id,cls,active:()=>document.body.classList.contains(cls)});
        if (home) document.body.insertAdjacentHTML('beforeend','<div id="hm-action" style="position:fixed;right:12px;width:132px;height:56px"></div>');
        else document.getElementById('hm-action')?.remove();
        const actions = home ? ['🚪 밖으로 나가기','💡 불','👔 옷','📱 폰'] : ['🚪 Go outside','📱 Phone'];
        ui.draw('우리 집 11층', actions.map((t,i)=>[i?'':'x',t,()=>window.calls.push(i)]));
      }, {mobile,home,id});
      const bar = page.locator('#'+id), fold = bar.locator('[data-tool=fold]'), outside = bar.locator('[data-u="0"]');
      const click = item => mobile ? item.tap() : item.click();
      const drag = async (item,x,y) => {
        const b = await item.boundingBox(), a = b.x+b.width/2, c = b.y+b.height/2;
        if (mobile) { await touch('touchStart',a,c); await touch('touchMove',x,y); await touch('touchEnd'); }
        else { await page.mouse.move(a,c); await page.mouse.down(); await page.mouse.move(x,y,{steps:5}); await page.mouse.up(); }
      };
      const initial = await bar.boundingBox();
      await drag(outside, 10, 10);
      assert.deepEqual(await page.evaluate(()=>window.calls),[]);
      assert.ok((await bar.boundingBox()).y < initial.y);
      await click(fold);
      assert.equal(await bar.locator('button:visible').count(),1);
      await drag(fold, 270, 220);
      assert.equal(await fold.getAttribute('aria-expanded'),'false');
      await click(fold);
      assert.equal(await fold.getAttribute('aria-expanded'),'true');
      await click(bar.locator('[data-tool=reset]'));
      assert.deepEqual(await bar.boundingBox(),initial);
      for (const [width,height] of [[390,682],[844,390],[320,568],[480,300],[390,844]]) {
        await page.setViewportSize({width,height});
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        const b = await bar.boundingBox();
        assert.ok(b.x>=0 && b.y>=0 && b.x+b.width<=width && b.y+b.height<=height, JSON.stringify(b));
        assert.deepEqual(await page.evaluate(()=>window.ui.critic(['#mb-stick','#hm-action'])),[]);
        assert.ok(await bar.evaluate(el=>[...el.querySelectorAll('button')].every(t=>{
          const r=t.getBoundingClientRect();
          return t.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        })));
      }
      for(const btn of await bar.locator('[data-u]').all()) await click(btn);
      assert.deepEqual(await page.evaluate(()=>window.calls),home?[0,1,2,3]:[0,1]);
      assert.equal(await page.evaluate(()=>window.leaks),0);
      console.log('[PASS]',mobile?'touch':'mouse',id,'drag, fold, restore, rotate and actions');
    }
    await page.close();
  }
} finally { await browser.close(); server.close(); }
