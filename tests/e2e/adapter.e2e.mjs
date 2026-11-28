// End-to-end adapter test: loads the built extension in Chromium against the mock LIVE Manager page.
// shop.tiktok.com is intercepted and served from tests/fixtures, so no real TikTok traffic happens.
// Run: npm run build && npm run test:e2e
import { chromium } from 'playwright';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '../..');
const dist = resolve(root, 'dist');
const fixture = readFileSync(resolve(root, 'tests/fixtures/mock-live-manager.html'), 'utf8');
const executablePath = process.env.CHROMIUM_PATH || undefined; // e.g. /opt/pw-browsers/chromium

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'lc-')), {
  headless: true,
  executablePath,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--headless=new'],
});
const seen = { api: [] };
await ctx.route('https://shop.tiktok.com/**', (route) => {
  const url = route.request().url();
  if (url.includes('/api/')) {
    seen.api.push(url);
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"code":0}' });
  }
  return route.fulfill({ status: 200, contentType: 'text/html', body: fixture });
});

let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = new URL(sw.url()).host;

const page = await ctx.newPage();
await page.goto('https://shop.tiktok.com/streamer/live/product/dashboard');
const panel = await ctx.newPage();
await panel.goto(`chrome-extension://${extId}/sidepanel.html`);

const step = async (name, fn) => {
  try {
    await fn();
    console.log('  ✓', name);
  } catch (e) {
    console.log('  ✗', name, '\n   ', e.message);
    process.exitCode = 1;
  }
};
const text = () => panel.locator('body').innerText();
const waitFor = async (pred, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await pred()) return;
    await panel.waitForTimeout(200);
  }
  { const t = await text(); throw new Error('timed out; ' + ((t.match(/Chat stored[^\n]*/) || [''])[0]) + '\n' + t.slice(0, 300)); }
};

console.log('adapter e2e (mock LIVE Manager)');
const diag = async (on) => {
  const shown = (await text()).includes('Hide diagnostics');
  if (shown !== on) await panel.getByRole('button', { name: on ? 'Diagnostics' : 'Hide diagnostics' }).click();
};
await step('reads full history from the fiber, not just visible rows', async () => {
  await diag(true);
  await waitFor(async () => (await text()).includes('Chat stored: 10'));
});
await step('side panel is sell-first: no chat replay, presets hidden, buyers called out', async () => {
  const t = await text();
  const log = await panel.locator('.log').innerText();
  assert.ok(!log.includes('Las mejores ofertas'), 'preset shown as a real comment');
  assert.ok(/Repeated/i.test(t), 'presets should be grouped as repeated');
  assert.ok(/suggestions/i.test(t) && /chat mood/i.test(t) && /call out buyers/i.test(t), 'sell sections missing');
  assert.ok(t.includes('cart #9, Té Detox Limón 30 sobres +1'), 'cart call-out missing: ' + t.slice(0, 900));
});
await step('reads stats and suggestion by label', async () => {
  await waitFor(async () => (await text()).includes('$1,235'));
  const t = await text();
  assert.ok(t.includes('412'), 'viewers');
  assert.ok(t.includes('Pin product #1, Gomitas de Colágeno Fresa'), 'suggestion');
});
await step('picks up new messages live', async () => {
  await page.evaluate(() => window.mock.addMessage('u555', 'Nueva', 'tienen sabor mango?', ['常客']));
  await waitFor(async () => (await text()).includes('tienen sabor mango?'));
});
await step('re-attaches after a layout change with no lost or duplicated messages', async () => {
  await page.evaluate(() => window.mock.relayout());
  await page.evaluate(() => window.mock.addMessage('u556', 'Otra', 'despues del cambio', []));
  await waitFor(async () => (await text()).includes('Chat stored: 12'));
});
await step('re-attaches after a full page reload', async () => {
  // The mock re-seeds its history with new ids on reload, so only check that new messages keep arriving.
  const count = async () => Number(((await text()).match(/Chat stored: (\d+)/) || [])[1] ?? 0);
  await page.reload();
  await waitFor(async () => (await count()) > 12);
  const before = await count();
  await page.evaluate(() => window.mock.addMessage('u557', 'Tras', 'tras recargar', []));
  await waitFor(async () => (await count()) === before + 1);
});
await step('reads purchases and cart events with product numbers', async () => {
  await waitFor(async () => (await text()).includes('purchases-reader') && (await text()).includes('cart-views-reader'));
  const t = await text();
  assert.ok(/purchases-reader\s*\n?\s*2 events/.test(t), t.slice(0, 900));
  assert.ok(/cart-views-reader\s*\n?\s*2 events/.test(t), t.slice(0, 900));
});
await step('reads products (pinned, flash sale, from app state)', async () => {
  await waitFor(async () => (await text()).includes('Gomitas'));
  const t = await text();
  assert.ok(/Pinned · #\d+/i.test(t), 'pinned missing: ' + t.slice(0, 400));
  assert.ok(/Products: [3-9]/.test(t), 'products from app state missing: ' + t.slice(0, 900));
});
await step('comment log groups giveaway entries apart from real comments', async () => {
  await page.evaluate(() => {
    for (const [u, n] of [['g1', 'Lupe'], ['g2', 'Rosa'], ['g3', 'Kari'], ['g4', 'Bety']]) window.mock.addMessage(u, n, 'Quiero ganar!! 🎁', []);
    window.mock.addMessage('r1', 'Sofi', 'me llegó ayer y me encantó', ['购物车中的商品']);
  });
  await waitFor(async () => /Quiero ganar!! 🎁\s*×4/.test(await text()));
  const t = await text();
  assert.ok(t.includes('me llegó ayer y me encantó'), 'real comment missing');
  assert.ok(!/Lupe\s/.test(t), 'giveaway entry shown as a real comment');
});
await step('requests from chat are grouped per product and type, with Ask to show as an extra signal', async () => {
  await page.evaluate(() => {
    window.mock.addMessage('k1', 'Kary', 'cuanto cuesta el 9?', []);
    window.mock.addMessage('k2', 'Lala', 'quiero las gomitas de fresa', []);
    window.mock.addMessage('k3', 'Yoli', 'cuando llega mi pedido?', []);
    window.mock.addRequest('q1', 'Tapa', 9, 'Té Detox Limón 30 sobres');
  });
  await waitFor(async () => /#9[\s\S]{0,200}tapped Ask to show/.test(await text()));
  const t = await text();
  assert.ok(/Shipping[\s\S]{0,80}cuando llega mi pedido/.test(t), 'shipping request missing: ' + t.slice(0, 900));
});
await step('chat mood drives suggestions', async () => {
  await page.evaluate(() => {
    window.mock.addMessage('f1', 'Ana', 'no me deja comprar', ['购物车中的商品']);
    window.mock.addMessage('f2', 'Bea', 'el cupon no sirve 😡', []);
    window.mock.addMessage('f3', 'Cris', 'no puedo pagar, error', []);
  });
  await waitFor(async () => /apply the coupon/.test(await text()));
  assert.ok(/Frustrated \d+%/.test(await text()), 'mood legend missing');
});
await step('pop-out asks Operator or Host', async () => {
  await panel.getByRole('button', { name: /Open dashboard/ }).click();
  const t = await text();
  assert.ok(t.includes('Operator') && t.includes('Host'), 'choices missing');
  if (process.env.SHOT_DIR) {
    await diag(false);
    await panel.setViewportSize({ width: 400, height: 1000 });
    await panel.screenshot({ path: process.env.SHOT_DIR + '/sidepanel-popout.png' });
    await panel.getByRole('button', { name: /Open dashboard/ }).click();
    await panel.screenshot({ path: process.env.SHOT_DIR + '/sidepanel.png' });
    await panel.getByRole('button', { name: /Open dashboard/ }).click();
    await diag(true);
  }
  await panel.getByRole('button', { name: /Open dashboard/ }).click();
});
await step('captures room context passively and reports health', async () => {
  await waitFor(async () => (await text()).includes('room_id, app_id and ec_streamer_key captured'));
  const t = await text();
  assert.ok(t.includes('chat-reader') && t.includes('messages in history'), t.slice(0, 600));
});
await step('never calls actionHandler and sends no requests of its own', async () => {
  const calls = await page.evaluate(() => window.mock.actionHandlerCalls.length);
  assert.equal(calls, 0);
  const own = seen.api.filter((u) => !u.includes('/live/room_info'));
  assert.deepEqual(own, []);
});

await step('dashboard producer view shows say-next, demand, buyers and purchases', async () => {
  // Say next items only stay up 15s after their latest comment, so ask fresh ones.
  await page.evaluate(() => {
    window.mock.addMessage('u901', 'Fresa', 'cuando vuelve el de fresa?', ['直播客户']);
    window.mock.addMessage('u902', 'Carta', 'ya lo tengo en el carrito', ['购物车中的商品']);
  });
  const dash = await ctx.newPage();
  await dash.setViewportSize({ width: 1920, height: 1080 });
  await dash.goto(`chrome-extension://${extId}/dashboard.html?view=producer`);
  const dt = () => dash.locator('body').innerText();
  const t0 = Date.now();
  while (Date.now() - t0 < 8000 && !(await dt()).includes('Say next')) await dash.waitForTimeout(200);
  await dash.waitForTimeout(1500);
  const t = await dt();
  if (process.env.SHOT_DIR) await dash.screenshot({ path: process.env.SHOT_DIR + '/producer.png' });
  assert.ok(/requests from chat/i.test(t) && t.includes('cuando vuelve el de fresa'), 'request missing');
  assert.ok(/viewers have #1, Gomitas de Colágeno Fresa in their cart/.test(t), 'cart nudge missing');
  assert.ok(/chat mood/i.test(t), 'mood missing');
  assert.ok(t.includes('#9') && t.includes('Té Detox'), 'demand missing');
  assert.ok(t.includes('Mari'), 'buyer callout missing');
  assert.ok(/Ana\s*got #1, Gomitas de Colágeno Fresa/.test(t), 'read on air missing');
  // Summary module: on demand (the automatic one comes every 5 min)
  await dash.getByRole('button', { name: 'Summarize now' }).click();
  const s0 = Date.now();
  while (Date.now() - s0 < 5000 && !/Most asked:/.test(await dt())) await dash.waitForTimeout(200);
  const st = await dt();
  assert.ok(/Summary · every 5 min/i.test(st) && /Most asked:/.test(st) && /Chat is \w+/.test(st), 'summary missing: ' + st.slice(0, 600));
  if (process.env.SHOT_DIR) await dash.screenshot({ path: process.env.SHOT_DIR + '/producer.png' });
  // Done clears the question everywhere
  await dash.getByRole('button', { name: 'Done' }).first().click();
  await dash.waitForTimeout(800);
  await dash.keyboard.press('h');
  await dash.waitForTimeout(800);
  if (process.env.SHOT_DIR) await dash.screenshot({ path: process.env.SHOT_DIR + '/host.png' });
  const h = await dt();
  assert.ok(h.includes('Pinned') && h.includes('Gomitas'), 'host pinned missing');
  assert.ok(!h.includes('Done'), 'host view should have no Done buttons');
});

await ctx.close();
console.log(process.exitCode ? 'FAILED' : 'all passed');
