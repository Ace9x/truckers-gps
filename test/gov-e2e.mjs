// Gov Contracts end to end.  BASE=https://ace9x.github.io/truckers-gps/ OUT=/path node test/gov-e2e.mjs
import { chromium, webkit, devices } from 'playwright'; import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:8765/';
const OUT = process.env.OUT || '/tmp/gov-e2e'; fs.mkdirSync(OUT, { recursive: true });
const EXTERNAL = /relay\.|nos\.lol|damus|nostr|wss:\/\/|tile|openfreemap|overpass|photon|valhalla|nominatim|geojs|tomtom|ERR_INTERNET_DISCONNECTED|esm\.sh|cityofnewyork|weather\.gov|supabase\.co|Access-Control-Allow-Origin/i;
let fails = 0; const ok = (c, m, x) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + m + (x && !c ? ' ' + JSON.stringify(x).slice(0, 400) : '')); };
let wk = null; try { wk = await webkit.launch(); } catch (e) { console.log('webkit unavailable: ' + e.message.split('\n')[0]); }
const ch = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const IPH = { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } };
const runs = [wk ? ['iphone', wk, IPH] : ['iphone-size-chromium', ch, IPH], ['pixel7', ch, { ...devices['Pixel 7'], viewport: { width: 412, height: 915 } }]];
for (const [name, br, dev] of runs) {
  const ctx = await br.newContext({ ...dev, permissions: ['geolocation'], geolocation: { latitude: 40.7506, longitude: -73.9935 } });
  await ctx.addInitScript(() => { localStorage.setItem('tn_locWhySeen', '1'); });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => { if (!EXTERNAL.test(e.message)) errs.push('pageerror: ' + e.message); });
  p.on('console', m => { if (m.type() !== 'error') return; const t = m.text() + ' ' + (m.location()?.url || ''); if (!EXTERNAL.test(t)) errs.push(t.slice(0, 300)); });
  await p.goto(BASE, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(3500);
  for (const s of ['#lfGo', '#langFirst [data-l="en"]', '#tSkip']) { const el = await p.$(s); if (el) { await el.click().catch(() => {}); await p.waitForTimeout(800); } }
  await p.evaluate(() => { document.querySelectorAll('.panel').forEach(x => x.classList.add('hidden')); document.querySelector('[data-panel=mePanel]')?.click(); }); await p.waitForTimeout(800);
  ok(await p.$('#openGov'), `[${name}] Me has a Gov Contracts button`);
  ok(await p.evaluate(() => !document.querySelector('#dock #openGov, #navBar #openGov')), `[${name}] Gov Contracts is not on the driving dock`);
  await p.evaluate(() => document.querySelector('#openGov').click());
  await p.waitForFunction(() => /awarded|Could not reach|No contracts/.test(document.querySelector('#govPanel')?.innerText || ''), null, { timeout: 25000 }).catch(() => {});
  await p.waitForTimeout(1200);
  const txt = await p.textContent('#govPanel');
  ok(/Live bids turn on once the free SAM\.gov key is connected/.test(txt), `[${name}] shows the connect-the-key state`);
  ok(/sam\.gov\/search\//.test(await p.getAttribute('#govLive a.govBtn', 'href')), `[${name}] Open bids links to SAM.gov search`);
  ok((await p.$$('#govFit li')).length === 8, `[${name}] fit ranking lists 8 kinds of work`);
  ok((await p.$$('#govWin li')).length > 0, `[${name}] who's winning shows real awards from USAspending`);
  ok((await p.$$('#govChecks input[type=checkbox]')).length === 6, `[${name}] checklist has 6 items`);
  ok(!/\$\d+\s*\/\s*mo|subscribe|upgrade to pro/i.test(txt), `[${name}] nothing charges the driver`);
  const clip = await p.evaluate(() => [...document.querySelectorAll('#govPanel *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right > innerWidth + 1; }).map(e => e.tagName + '.' + e.className).slice(0, 5));
  ok(!clip.length, `[${name}] nothing runs off the right edge`, clip);
  await p.screenshot({ path: `${OUT}/${name}-01-me.png` }).catch(() => {});
  const panel = await p.$('#govPanel');
  await p.screenshot({ path: `${OUT}/${name}-02-gov-top.png` });
  await p.evaluate(() => document.querySelector('#govFit').scrollIntoView()); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/${name}-03-gov-fit.png` });
  await p.evaluate(() => document.querySelector('#govWin').scrollIntoView()); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/${name}-04-gov-winners.png` });
  await p.evaluate(() => document.querySelector('#govChecks').scrollIntoView()); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/${name}-05-gov-checklist.png` });
  // filters: state + set-aside update the SAM link and remember the choice
  await p.selectOption('#govState', 'TX'); await p.selectOption('#govSet', 'vet'); await p.waitForTimeout(2500);
  const href = decodeURIComponent(await p.getAttribute('#govLive a.govBtn', 'href'));
  ok(href.includes('[placeOfPerformance][state][0][key]=TX') && href.includes('[setAside][0][key]=SDVOSBC'), `[${name}] filters flow into the SAM.gov link`);
  await p.evaluate(() => document.querySelector('#govLive').scrollIntoView()); await p.screenshot({ path: `${OUT}/${name}-06-gov-tx-vet.png` });
  await p.locator('#govChecks input').first().check(); await p.reload(); await p.waitForTimeout(3500);
  await p.evaluate(() => { document.querySelectorAll('.panel').forEach(x => x.classList.add('hidden')); document.querySelector('#openGov')?.click(); }); await p.waitForTimeout(800);
  ok(await p.inputValue('#govState') === 'TX' && await p.locator('#govChecks input').first().isChecked(), `[${name}] filters and checklist persist after reload`);
  ok(!errs.length, `[${name}] no console errors from the app`, errs);
  await ctx.close();
}
await ch.close(); await wk?.close();
console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
