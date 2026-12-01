// The load overlay's seconds counter (ui/BootProgress.js loadStartTime) on a
// browser whose time origin is stale: some keep an old one across a reload,
// so performance.now() is already ~2000 s when the page starts, and counting
// the start-up from 0 showed "2000 s" on reloading a window open for half an
// hour. Simulated by shifting performance.now() 2000 s ahead before the page
// runs:
//   - the navigation entry on the same clock (fetchStart shifted too): the
//     counter counts from the page's own fetch
//   - the navigation entry stale as well (fetchStart near 0): the counter
//     counts from the first script instead (it looks over ten minutes old)
// and on a healthy clock, a later load (setLoadStep after start-up) still
// shows its seconds from 2 s on.
'use strict';
const H = require('../harness');

const URL = process.env.CRYSVIZ_URL || 'http://localhost:8000/index.html';
const SHIFT_MS = 2000 * 1000;

async function bootWithClock(shiftNavigation) {
  const { browser, page, errors } = await H.launchApp({ navigate: false });
  await page.addInitScript(({ shift, shiftNavigation }) => {
    const realNow = performance.now.bind(performance);
    performance.now = () => realNow() + shift;
    const realGet = performance.getEntriesByType.bind(performance);
    performance.getEntriesByType = (type) => {
      const list = realGet(type);
      if (type !== 'navigation' || !shiftNavigation) return list;
      return list.map((e) => ({ ...e.toJSON(), fetchStart: e.fetchStart + shift, startTime: e.startTime + shift }));
    };
    // Every text the counter shows during the start-up.
    window.__shown = [];
    const sample = () => {
      const t = document.getElementById('bootProgressElapsed')?.textContent;
      if (t && window.__shown[window.__shown.length - 1] !== t) window.__shown.push(t);
    };
    const timer = setInterval(sample, 100);
    setTimeout(() => clearInterval(timer), 20000);
  }, { shift: SHIFT_MS, shiftNavigation });
  await page.goto(URL, { waitUntil: 'load', timeout: 90000 });
  await page.waitForTimeout(6000);
  const shown = await page.evaluate(() => window.__shown);
  return { browser, page, errors, shown };
}

const maxSeconds = (shown) => Math.max(0, ...shown.map((t) => parseInt(t, 10)).filter(Number.isFinite));

(async () => {
  // Stale time origin, navigation entry on the same clock.
  let run = await bootWithClock(true);
  H.check('stale time origin: the start-up counter counts from the page\'s own fetch, not from 2000 s',
    maxSeconds(run.shown) < 30, JSON.stringify(run.shown));
  const start = await run.page.evaluate(async () => {
    const { loadStartTime } = await import('./ui/BootProgress.js');
    const nav = performance.getEntriesByType('navigation')[0];
    return { start: loadStartTime(), fetchStart: nav.fetchStart, now: performance.now() };
  });
  H.check('loadStartTime() is the navigation\'s fetchStart when that is recent',
    start.start === start.fetchStart && start.fetchStart > 1000 * 1000, JSON.stringify(start));
  H.check('no page errors (stale clock)', run.errors.length === 0, run.errors[0] || '');
  await run.browser.close();

  // Stale time origin and a stale navigation entry: count from the first script.
  run = await bootWithClock(false);
  H.check('stale navigation entry too: the counter counts from the first script, not from 2000 s',
    maxSeconds(run.shown) < 30, JSON.stringify(run.shown));
  const fallback = await run.page.evaluate(async () => {
    const { loadStartTime } = await import('./ui/BootProgress.js');
    const now = performance.now();
    return { start: loadStartTime(), now };
  });
  H.check('loadStartTime() falls back to now when the navigation looks over ten minutes old',
    Math.abs(fallback.start - fallback.now) < 1000, JSON.stringify(fallback));
  await run.browser.close();

  // Healthy clock: a later load counts its own seconds.
  const { browser, page, errors } = await H.launchApp();
  await page.evaluate(async () => {
    const { setLoadStep } = await import('./ui/BootProgress.js');
    setLoadStep('Testing the counter…', { fraction: 0.1 });
  });
  await page.waitForTimeout(2700);
  const later = await page.evaluate(async () => {
    const text = document.getElementById('bootProgressElapsed')?.textContent ?? '';
    const { finishLoadProgress } = await import('./ui/BootProgress.js');
    finishLoadProgress();
    return text;
  });
  H.check('a later load shows its own seconds (2 s after 2.7 s), not the page\'s age', later === '2 s', JSON.stringify(later));
  H.check('no page errors', errors.length === 0, errors[0] || '');
  await H.finish(browser);
})().catch(H.crash);
