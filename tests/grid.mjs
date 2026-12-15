import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import WebSocket from 'ws';
import { createServer } from 'vite';

process.env.VITE_RACE_ORIGIN = '';
const vite = await createServer({server:{host:'127.0.0.1', port:0, hmr:false, watch:null}});
const clients = [];
let browser;
try {
  await vite.listen();
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const { drawGrid, gridPosition } = await vite.ssrLoadModule('/src/topdown/RaceGrid.ts');
  assert.deepEqual(drawGrid(4, () => 0), [1,2,3,0]);
  const join = code => fetch(origin + '/__lan', {
    method:'POST', headers:{Origin:origin, 'Content-Type':'application/json'},
    body:JSON.stringify({action:code?'join':'create', code, ride:'swift', overhead:true}),
  });
  async function until(predicate) {
    for (let i=0; i<200; i++) {
      if (predicate()) return;
      await delay(20);
    }
    throw Error('No room update for ' + predicate);
  }
  let code;
  for (let i=0; i<7; i++) {
    const response = await join(code);
    const data = await response.json();
    assert.equal(response.status, 200, data.error);
    code = data.room.code;
    const ws = new WebSocket(origin.replace('http','ws') + '/__lan_ws', {origin});
    const client = {ws, send: msg => ws.send(JSON.stringify(msg))};
    clients.push(client);
    ws.on('message', raw => {
      const msg = JSON.parse(raw);
      if (msg.t === 'room') client.room = msg.room;
      if (msg.t === 'err') throw Error(msg.error);
    });
    ws.on('open', () => client.send({t:'auth',token:data.token}));
    await until(() => client.room);
    if (i) client.send({t:'cfg', ready:true, handling:'hard', difficulty:'heavy'});
  }
  browser = await chromium.launch({channel:'chrome'});
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  page.setDefaultTimeout(6500);
  await page.goto(origin + '/?room=' + code);
  await page.click('#lan-join button');
  await page.waitForSelector('.roster-seat.p8');
  assert.equal(await page.locator('.roster-slot:not(.empty)').count(),8);
  await page.click('#lan-ready');
  assert.equal((await join(code)).status,409);
  const host = clients[0];
  await until(() => host.room.racers.length === 8 && host.room.racers.every(r=>r.ready));
  assert.equal(host.room.handling,'easy');
  assert.equal(host.room.difficulty,'moderate');
  host.send({t:'start'});
  await until(() => clients.every(c=>c.room.round === 1));
  const slots = room => room.racers.map(r=>r.gridSlot);
  const grid = slots(host.room);
  for (const r of host.room.racers) {
    assert.equal(r.pose.s, gridPosition(r.gridSlot).s);
    assert.equal(r.pose.lateral, gridPosition(r.gridSlot).lateral);
  }
  assert.deepEqual([...grid].sort(),[0,1,2,3,4,5,6,7]);
  for (const c of clients) assert.deepEqual(slots(c.room),grid);
  for (const a of grid.map(gridPosition)) for (const b of grid.map(gridPosition)) {
    if (a.s === b.s && a.lateral === b.lateral) continue;
    assert(Math.abs(a.s-b.s)>=6 || Math.abs(a.lateral-b.lateral)>3);
  }
  await page.waitForSelector('.minimap-racer:nth-child(8)');
  assert.equal(await page.locator('.minimap-gap-row').count(),8);
  assert.equal(await page.innerText('.minimap-head'), 'P' + (grid[7]+1) + ' / 8');
  const labels = await page.locator('.minimap-racer text').evaluateAll(nodes =>
    nodes.map(n=>n.getBoundingClientRect().y).sort((a,b)=>a-b));
  assert(labels.every((y,i)=>!i || y-labels[i-1]>10));
  console.log('Eight clients share grid', grid.join(','), 'and a ninth is refused.');
} finally {
  await browser?.close();
  for (const c of clients) c.ws.close();
  await vite.close();
}
