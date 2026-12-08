// Test harness: serves the app from the repo root and swaps Supabase for tests/mock.js.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { createMock } = require('./mock.js');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8765;
const UMD = require.resolve('@supabase/supabase-js/dist/umd/supabase.js');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

let server;
function serve() {
  if (server) return Promise.resolve();
  server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(PORT, '127.0.0.1', r));
}

async function setup({ viewport = { width: 1366, height: 860 }, mock, device } = {}) {
  await serve();
  mock = mock || createMock({ users: [{ email: 'owner@hotel.test', password: 'pass1234', name: 'จิรวัฒน์' }, { email: 'maid@hotel.test', password: 'pass1234', name: 'สมศรี' }] });
  const browser = await chromium.launch();
  const ctx = await browser.newContext(device || { viewport, deviceScaleFactor: 1, locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await ctx.route('**/cdn.jsdelivr.net/**', (r) => r.fulfill({ contentType: 'application/javascript', path: UMD }));
  await ctx.route('https://*.supabase.co/**', mock.route);
  await page.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
  const close = async () => { await browser.close(); server.close(); server = null; };
  return { browser: { close }, ctx, page, errors, mock };
}

async function login(page, email = 'owner@hotel.test', pw = 'pass1234') {
  await page.goto(`http://127.0.0.1:${PORT}/index.html`);
  await page.waitForSelector('#login-form:visible');
  await page.fill('#login-email', email);
  await page.fill('#login-password', pw);
  await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.waitForSelector('.page:not(:has(.loading))');
}

async function go(page, route) {
  await page.evaluate((r) => { window.__oldPage = document.querySelector('#content .page'); location.hash = '#/' + r; }, route);
  await page.waitForFunction(() => { const p = document.querySelector('#content .page'); return p && p !== window.__oldPage && !p.querySelector('.loading'); });
  await page.waitForTimeout(150);
}

module.exports = { setup, login, go, PORT };
