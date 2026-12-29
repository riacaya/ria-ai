const fs = require('fs');
const path = require('path');

let browser = null;
let context = null;
let page = null;

async function getPlaywright() {
  try {
    return require('playwright');
  } catch (e) {
    try { return require('playwright-core'); } catch (e2) {
      const err = new Error('Playwright belum terpasang. Install: npm install -D playwright lalu npx playwright install chromium');
      err.statusCode = 400;
      err.detail = { hint: 'npm install -D playwright && npx playwright install chromium' };
      throw err;
    }
  }
}

async function ensurePage() {
  if (page && !page.isClosed()) return page;
  if (context) {
    const pages = context.pages();
    page = pages[0] || await context.newPage();
    return page;
  }
  const err = new Error('Browser belum diluncurkan. Panggil browser_launch dulu.');
  err.statusCode = 400;
  throw err;
}

async function browserAction(payload, { workspaceDir }) {
  const action = String(payload.action || '').trim();
  const timeoutMs = Math.min(Math.max(Number(payload.timeoutMs) || 30000, 1000), 120000);

  if (action === 'status') {
    return {
      ok: true,
      launched: !!browser,
      hasContext: !!context,
      hasPage: !!(page && !page.isClosed()),
      url: page && !page.isClosed() ? page.url() : null,
      title: page && !page.isClosed() ? await page.title().catch(() => null) : null,
    };
  }

  if (action === 'launch') {
    const pw = await getPlaywright();
    const channel = payload.channel || undefined; // 'chrome', 'msedge'
    const headless = payload.headless === false ? false : true;
    const executablePath = payload.executablePath || undefined;
    const launchOpts = { headless };
    if (channel) launchOpts.channel = channel;
    if (executablePath) launchOpts.executablePath = executablePath;
    if (Array.isArray(payload.args)) launchOpts.args = payload.args.map(String);
    if (browser) { try { await browser.close(); } catch {} browser = null; context = null; page = null; }
    const chromium = pw.chromium;
    try {
      browser = await chromium.launch(launchOpts);
    } catch (e) {
      const msg = String(e && e.message || e);
      if (/Executable doesn't exist|playwright install/i.test(msg)) {
        const err = new Error('Playwright browser belum terinstall. Jalankan: npx playwright install chromium');
        err.statusCode = 400;
        err.detail = { hint: 'npx playwright install chromium', original: msg.slice(0, 500) };
        throw err;
      }
      throw e;
    }
    const defaultViewport = headless ? { width: 1280, height: 800 } : null;
    const viewport = Object.prototype.hasOwnProperty.call(payload, 'viewport') ? payload.viewport : defaultViewport;
    context = await browser.newContext({ viewport });
    page = await context.newPage();
    if (payload.url) await page.goto(String(payload.url), { waitUntil: payload.waitUntil || 'domcontentloaded', timeout: timeoutMs });
    return { ok: true, launched: true, headless, url: page.url(), title: await page.title().catch(() => '') };
  }

  if (action === 'connect_cdp') {
    const pw = await getPlaywright();
    const endpoint = String(payload.endpoint || payload.url || '').trim();
    if (!endpoint) { const err = new Error('endpoint CDP wajib diisi (contoh: http://127.0.0.1:9222)'); err.statusCode = 400; throw err; }
    if (browser) { try { await browser.close(); } catch {} browser = null; context = null; page = null; }
    browser = await pw.chromium.connectOverCDP(endpoint);
    context = browser.contexts()[0] || await browser.newContext();
    page = context.pages()[0] || await context.newPage();
    return { ok: true, connected: true, url: page.url(), title: await page.title().catch(() => ''), pages: context.pages().length };
  }

  if (action === 'close') {
    try { if (browser) await browser.close(); } catch {}
    browser = null; context = null; page = null;
    return { ok: true, closed: true };
  }

  const p = await ensurePage();

  if (action === 'goto') {
    const url = String(payload.url || '').trim();
    if (!url) { const err = new Error('url wajib diisi.'); err.statusCode = 400; throw err; }
    await p.goto(url, { waitUntil: payload.waitUntil || 'domcontentloaded', timeout: timeoutMs });
    return { ok: true, url: p.url(), title: await p.title().catch(() => '') };
  }
  if (action === 'click') {
    const hasXY = payload.x !== undefined && payload.y !== undefined && payload.x !== null && payload.y !== null && payload.x !== '' && payload.y !== '';
    if (hasXY) {
      const x = Number(payload.x); const y = Number(payload.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw badReq('x/y harus angka');
      await p.mouse.click(x, y, { button: payload.button || 'left', clickCount: Number(payload.clickCount || 1) });
      return { ok: true, action: 'click', x, y, url: p.url() };
    }
    const selector = String(payload.selector || payload.text || '').trim();
    if (!selector) throw badReq('selector/text atau x/y wajib untuk click');
    await p.click(selector, { timeout: timeoutMs, button: payload.button || 'left', clickCount: Number(payload.clickCount || 1) });
    return { ok: true, action: 'click', selector, url: p.url() };
  }

  if (action === 'fill') {
    const selector = String(payload.selector || '').trim();
    if (!selector) { const err = new Error('selector wajib diisi.'); err.statusCode = 400; throw err; }
    await p.fill(selector, String(payload.text ?? ''), { timeout: timeoutMs });
    return { ok: true, action: 'fill', selector };
  }
  if (action === 'type') {
    const selector = String(payload.selector || '').trim();
    const text = String(payload.text ?? '');
    if (selector) await p.type(selector, text, { timeout: timeoutMs, delay: Number(payload.delay || 0) });
    else await p.keyboard.type(text, { delay: Number(payload.delay || 0) });
    return { ok: true, action: 'type', selector: selector || null, chars: text.length };
  }
  if (action === 'press') {
    const key = String(payload.key || '').trim();
    if (!key) { const err = new Error('key wajib diisi.'); err.statusCode = 400; throw err; }
    if (payload.selector) await p.press(String(payload.selector), key, { timeout: timeoutMs });
    else await p.keyboard.press(key);
    return { ok: true, action: 'press', key };
  }
  if (action === 'wait_for') {
    const selector = String(payload.selector || '').trim();
    if (!selector) { const err = new Error('selector wajib diisi.'); err.statusCode = 400; throw err; }
    await p.waitForSelector(selector, { timeout: timeoutMs, state: payload.state || 'visible' });
    return { ok: true, action: 'wait_for', selector };
  }
  if (action === 'screenshot') {
    const out = String(payload.outputPath || path.join(workspaceDir, `browser_${Date.now()}.png`));
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    await p.screenshot({ path: path.resolve(out), fullPage: payload.fullPage === true });
    return { ok: true, path: path.resolve(out), url: p.url() };
  }
  if (action === 'content') {
    const max = Math.min(Number(payload.maxChars || 20000), 200000);
    const html = await p.content();
    return { ok: true, url: p.url(), title: await p.title().catch(()=>''), html: html.slice(0, max), truncated: html.length > max };
  }
  if (action === 'text') {
    const max = Math.min(Number(payload.maxChars || 20000), 200000);
    const text = await p.innerText('body').catch(async () => await p.textContent('body') || '');
    return { ok: true, url: p.url(), title: await p.title().catch(()=>''), text: String(text).slice(0, max), truncated: String(text).length > max };
  }
  if (action === 'eval') {
    const expr = String(payload.expression || payload.script || '').trim();
    if (!expr) { const err = new Error('expression wajib diisi.'); err.statusCode = 400; throw err; }
    const value = await p.evaluate((e) => { return (0, eval)(e); }, expr);
    return { ok: true, value };
  }
  if (action === 'scroll') {
    const dy = Number(payload.dy ?? payload.amount ?? 500);
    const dx = Number(payload.dx ?? 0);
    await p.mouse.wheel(Number.isFinite(dx) ? dx : 0, Number.isFinite(dy) ? dy : 500);
    return { ok: true, dx: Number.isFinite(dx)?dx:0, dy: Number.isFinite(dy)?dy:500 };
  }

  return { ok: false, error: 'Action tidak dikenal: ' + action, supported: ['status','launch','connect_cdp','goto','click','fill','type','press','wait_for','screenshot','content','text','eval','scroll','close'] };
}

module.exports = { browserAction };
