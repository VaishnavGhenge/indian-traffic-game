import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  await vite.listen();
  const { Drive2DSim } = await vite.ssrLoadModule('/src/topdown/Drive2DSim.ts');
  const { TD_DIVIDER_X, TD_SERVICE_OUTER } = await vite.ssrLoadModule('/src/topdown/TopDownTypes.ts');

  // 1. Verify balanced & consistent highway traffic + density-scaled service road traffic
  const serviceTotals = {};
  for (const difficulty of ['light', 'moderate', 'heavy']) {
    const sim = new Drive2DSim();
    sim.course = 'coast';
    sim.reset(difficulty, true);
    const highwayForward = sim.agents.filter(a => a.direction === 1 && a.lateral > TD_DIVIDER_X);
    // Split 4200m into 500m buckets (from 100m to 4100m -> 8 buckets)
    const buckets = Array(8).fill(0);
    for (const a of highwayForward) {
      const idx = Math.floor((a.s - 100) / 500);
      if (idx >= 0 && idx < buckets.length) buckets[idx]++;
    }
    const minB = Math.min(...buckets);
    const maxB = Math.max(...buckets);
    assert.ok(minB >= 3, `${difficulty} highway had sparse bucket: ${JSON.stringify(buckets)}`);
    assert.ok(maxB <= minB * 2.4 + 2, `${difficulty} highway uneven across route: ${JSON.stringify(buckets)}`);

    const serviceAgents = sim.agents.filter(a => a.lateral < TD_DIVIDER_X && a.lateral > TD_SERVICE_OUTER);
    const serviceForward = serviceAgents.filter(a => a.direction === 1);
    const postBridgeSvc = serviceForward.filter(a => a.s > 800);
    assert.ok(postBridgeSvc.length >= Math.floor(serviceForward.length * 0.65),
      `${difficulty} service traffic clustered too early: ${postBridgeSvc.length}/${serviceForward.length}`);
    serviceTotals[difficulty] = serviceAgents.length;
    console.log(difficulty, 'highway buckets:', buckets.join(','), 'service vehicles:', serviceAgents.length);
  }
  assert.ok(serviceTotals.light < serviceTotals.moderate && serviceTotals.moderate < serviceTotals.heavy,
    `service road traffic should scale with density: ${JSON.stringify(serviceTotals)}`);

  // 2. Verify F1 miniature race map in browser (desktop + mobile)
  browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(vite.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await page.selectOption('#course', 'city');
  await page.selectOption('#event-mode', 'race');
  await page.click('#start-btn');
  await page.waitForSelector('#race-minimap:not(.hidden)');
  await page.waitForTimeout(300);

  const deskInfo = await page.evaluate(() => {
    const map = document.getElementById('race-minimap');
    const dots = [...map.querySelectorAll('.minimap-racer')].map(g => ({
      label: g.querySelector('text')?.textContent,
      transform: g.getAttribute('transform'),
    }));
    const gaps = [...map.querySelectorAll('.minimap-gap-row')].map(r => r.textContent);
    const rect = map.getBoundingClientRect();
    return {
      dots,
      gaps,
      inBounds: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
    };
  });
  assert.equal(deskInfo.dots.length, 4, 'Expected YOU + 3 rivals on minimap');
  assert.ok(deskInfo.dots.some(d => d.label === 'YOU'), 'Expected YOU marker on minimap');
  assert.equal(deskInfo.gaps.length, 4, 'Expected 4 gap rows on desktop minimap');
  assert.ok(deskInfo.inBounds, 'Desktop minimap out of bounds');

  // An outlier must expand the map only as long as they are racing.
  const zoom = await page.evaluate(async () => {
    const { RaceMinimap } = await import('/src/topdown/RaceMinimap.ts');
    const root = document.createElement('div');
    const map = new RaceMinimap(root);
    const active = [
      { id:'one', isSelf:true, s:1200, label:'YOU', color:'gold' },
      { id:'two', s:1210, label:'TWO', color:'cyan' },
    ];
    const span = status => {
      map.update([...active, {id:'out', s:5, status, label:'OUT', color:'red'}]);
      return [map.end-map.start,root.querySelectorAll('.minimap-racer').length,root.querySelector('.minimap-head').textContent];
    };
    return [span('racing'),span('crashed'),span('dnf'),span('finished')];
  });
  assert(zoom[0][0] > 1200);
  assert.deepEqual(zoom.slice(1), [[160,2,'P2 / 2'],[160,2,'P2 / 2'],[160,2,'P2 / 3']]);

  // Verify minimap stays visible and clear of touch controls on compact mobile
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  mobile.on('pageerror', e => errors.push(e.message));
  await mobile.goto(vite.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' });
  await mobile.selectOption('#event-mode', 'race');
  await mobile.tap('#start-btn');
  await mobile.waitForSelector('#race-minimap:not(.hidden)');
  await mobile.waitForTimeout(250);
  const mobCheck = await mobile.evaluate(() => {
    const m = document.getElementById('race-minimap').getBoundingClientRect();
    const t = document.getElementById('touch-controls').getBoundingClientRect();
    return {
      dots: document.querySelectorAll('#race-minimap .minimap-racer').length,
      inBounds: m.left >= 0 && m.right <= innerWidth && m.top >= 0 && m.bottom <= innerHeight,
      clearOfTouch: m.bottom <= t.top + 4,
    };
  });
  assert.equal(mobCheck.dots, 4);
  assert.ok(mobCheck.inBounds && mobCheck.clearOfTouch, JSON.stringify(mobCheck));
  assert.deepEqual(errors, []);
  console.log('Traffic balance, service road density scaling, and F1 minimap passed');
} finally {
  await browser?.close();
  await vite.close();
}
