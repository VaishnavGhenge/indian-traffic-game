import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

process.env.VITE_RACE_ORIGIN = '';
const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({ channel: 'chrome' });
  const host = await browser.newPage();
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  for (const page of [host, guest]) {
    page.setDefaultTimeout(7000);
    await page.goto(vite.resolvedUrls.local[0]);
  }
  await guest.click('#open-settings');
  await guest.click('[data-handling=medium]');
  await guest.click('[data-difficulty=light]');
  await host.click('#tab-lan');
  await host.click('#lan-host');
  await host.waitForSelector('#lan-room');
  await host.click('#open-settings');
  await host.click('[data-handling=hard]');
  await host.waitForSelector('[data-handling=hard][aria-pressed=true]');
  await guest.goto(vite.resolvedUrls.local[0] + new URL(await host.innerText('#lan-address')).search);
  assert(await guest.isHidden('#handling-buttons'));
  await guest.click('#lan-join button');
  await guest.waitForSelector('#lan-room');
  await guest.click('#open-settings');
  await guest.waitForSelector('#handling-summary');
  assert.equal(await guest.innerText('#handling-summary'), 'Hard · Set by host');
  await host.click('#drive-settings form button');
  await host.click('#lan-leave');
  await guest.waitForSelector('[data-handling=hard]:enabled');
  await guest.click('[data-handling=easy]');
  await guest.waitForSelector('[data-handling=easy][aria-pressed=true]');
  await guest.click('#drive-settings form button');
  await guest.click('#lan-leave');
  await guest.click('#tab-solo');
  await guest.click('#open-settings');
  await guest.waitForSelector('[data-handling=medium][aria-pressed=true]:enabled');
  await guest.waitForSelector('[data-difficulty=light][aria-pressed=true]:enabled');
  await guest.click('#drive-settings form button');
  await guest.click('#tab-lan');
  await guest.click('#other-races');
  await guest.click('#quick-match');
  await guest.click('#lan-room #open-settings');
  await guest.waitForSelector('#handling-summary');
  assert.equal(await guest.innerText('#handling-summary'), 'Easy · Public race');
  assert(await guest.isHidden('#difficulty-buttons'));
  console.log('Mobile guest, host transfer, solo preferences and public difficulty lock passed');
} finally {
  await browser?.close();
  await vite.close();
}
