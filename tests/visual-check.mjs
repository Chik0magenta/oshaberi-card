#!/usr/bin/env node
/*
 * おしゃべりカード — visual check (no dependencies; Node 22+ and a local Chrome/Edge)
 *
 *   1) serve the folder:   python -m http.server 8765
 *   2) run:                node tests/visual-check.mjs [http://127.0.0.1:8765/] [outDir]
 *      BROWSER=/path/to/chrome node tests/visual-check.mjs   (to pick a browser)
 *      FORMAT=jpeg node tests/visual-check.mjs               (smaller files)
 *
 * Renders every screen/state at 5 viewport sizes, saves PNGs, and reports
 * console errors, horizontal overflow and text overflow inside the card.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const URL_BASE = process.argv[2] || 'http://127.0.0.1:8765/';
const OUT = process.argv[3] || join(process.cwd(), 'tests', 'screenshots');
const VIEWPORTS = [
  { name: '375x667', width: 375, height: 667, mobile: true },
  { name: '390x844', width: 390, height: 844, mobile: true },
  { name: '430x932', width: 430, height: 932, mobile: true },
  { name: '768x1024', width: 768, height: 1024, mobile: true },
  { name: '1440x900', width: 1440, height: 900, mobile: false }
];
const CANDIDATES = [
  process.env.BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean);
const browserPath = CANDIDATES.find((p) => existsSync(p));
if (!browserPath) { console.error('No Chrome/Edge found. Set BROWSER=...'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9333;
const profile = mkdtempSync(join(tmpdir(), 'oshaberi-cdp-'));
const proc = spawn(browserPath, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'
], { stdio: 'ignore' });

async function getTarget() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('browser did not start');
}

const ws = new WebSocket(await getTarget());
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map();
const problems = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    problems.push('exception: ' + msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description || ''));
  } else if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'warning')) {
    problems.push('console.' + msg.params.type + ': ' + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error' && !/fonts\.(googleapis|gstatic)/.test(msg.params.entry.url || '')) {
    problems.push('log: ' + msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const FORMAT = process.env.FORMAT === 'jpeg' ? 'jpeg' : 'png';
const shot = async (name, full = false) => {
  const file = FORMAT === 'jpeg' ? name.replace(/\.png$/, '.jpg') : name;
  const params = FORMAT === 'jpeg' ? { format: 'jpeg', quality: 80 } : { format: 'png' };
  if (full) {
    const { cssContentSize } = await send('Page.getLayoutMetrics');
    params.captureBeyondViewport = true;
    params.clip = { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 };
  }
  const { data } = await send('Page.captureScreenshot', params);
  writeFileSync(join(OUT, file), Buffer.from(data, 'base64'));
};
const load = async (stateJson) => {
  await send('Page.navigate', { url: URL_BASE });
  await sleep(500);
  await evaluate(`localStorage.clear(); ${stateJson ? `localStorage.setItem('oshaberi-card:v1', ${JSON.stringify(stateJson)});` : ''} return 1;`);
  await send('Page.reload', { ignoreCache: true });
  await sleep(1300);
};
const seed = (deck, extra = {}) => JSON.stringify({
  version: 1,
  settings: { categories: ['daily', 'food', 'entame', 'whatif', 'culture'], specials: true, textSize: extra.textSize || 'md' },
  session: { deck, drawn: 1, cursor: 0, finished: false, startedAt: Date.now() },
  screen: 'game'
});
const metrics = () => evaluate(`
  const card = [...document.querySelectorAll('#card-slot .card')].pop();
  const body = card && card.querySelector('.card-body');
  return {
    hScroll: document.documentElement.scrollWidth - innerWidth,
    cardBodyOverflow: body ? body.scrollHeight - body.clientHeight : null,
    cardWidth: card ? Math.round(card.getBoundingClientRect().width) : null
  };`);

mkdirSync(OUT, { recursive: true });
await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
const report = [];

for (const vp of VIEWPORTS) {
  await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 2, mobile: vp.mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: vp.mobile });
  const row = { viewport: vp.name };

  await load(null);
  await shot(`${vp.name}-1-start.png`);
  await shot(`${vp.name}-1-start-full.png`, true);
  row.start = await evaluate(`return { hScroll: document.documentElement.scrollWidth - innerWidth };`);

  await evaluate(`document.querySelector('#btn-start').click(); return 1;`);
  await sleep(1600);
  await shot(`${vp.name}-2-game.png`);
  row.game = await metrics();

  await load(seed(['entame-07', 'sp-reverse-2', 'sp-choice-1', 'food-01']));
  await evaluate(`document.querySelector('[data-hint=reading]').click(); document.querySelector('[data-hint=ko]').click(); return 1;`);
  await sleep(900);
  await shot(`${vp.name}-3-hints-longest.png`);
  row.hints = await metrics();

  await evaluate(`document.querySelector('[data-hint=more]').click(); return 1;`);
  await sleep(900);
  await shot(`${vp.name}-4-more.png`);

  await evaluate(`document.querySelector('#btn-draw').click(); return 1;`);
  await sleep(1500);
  await evaluate(`document.querySelector('[data-hint=reading]').click(); document.querySelector('[data-hint=ko]').click(); return 1;`);
  await sleep(900);
  await shot(`${vp.name}-5-special-hints.png`);
  row.special = await metrics();

  await evaluate(`document.querySelector('#btn-draw').click(); return 1;`);
  await sleep(1500);
  await shot(`${vp.name}-6-special-choice.png`);

  await evaluate(`document.querySelector('#btn-menu').click(); return 1;`);
  await sleep(600);
  await shot(`${vp.name}-7-menu.png`);
  await evaluate(`document.querySelector('[data-action=finish]').click(); return 1;`);
  await sleep(1400);
  await shot(`${vp.name}-8-end.png`);
  row.end = await evaluate(`return { hScroll: document.documentElement.scrollWidth - innerWidth };`);

  await evaluate(`document.querySelector('#btn-change').click(); return 1;`);
  await sleep(400);
  await evaluate(`document.querySelector('.btn-rules').click(); return 1;`);
  await sleep(700);
  await shot(`${vp.name}-9-rules.png`);

  // large text setting, longest card with both hints
  await load(seed(['sp-reverse-2', 'entame-07'], { textSize: 'lg' }));
  await evaluate(`document.querySelector('[data-hint=reading]').click(); document.querySelector('[data-hint=ko]').click(); return 1;`);
  await sleep(900);
  await shot(`${vp.name}-10-large-text.png`);
  row.largeText = await metrics();

  report.push(row);
  console.log(JSON.stringify(row));
}

/* ── extra conditions (390×844) ─────────────────────────── */
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
const extras = {};
const drawThree = `
  document.querySelector('#btn-start').click();
  await new Promise(r => setTimeout(r, 400));
  for (let i = 0; i < 3; i++) { document.querySelector('#btn-draw').click(); await new Promise(r => setTimeout(r, 60)); }
  await new Promise(r => setTimeout(r, 500));
  return {
    drawn: window.__oshaberi.state().session.drawn,
    cardsInSlot: document.querySelectorAll('#card-slot .card').length,
    runningAnimations: document.getAnimations().filter(a => a.playState === 'running').length
  };`;

// 1) prefers-reduced-motion
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await load(null);
extras.reducedMotion = await evaluate(drawThree);
await send('Emulation.setEmulatedMedia', { features: [] });

// 2) no web fonts (first visit offline): block Google Fonts
await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*'] });
await send('Network.setCacheDisabled', { cacheDisabled: true });
await load(seed(['culture-01', 'food-01']));
await evaluate(`document.querySelector('[data-hint=reading]').click(); document.querySelector('[data-hint=ko]').click(); return 1;`);
await sleep(900);
await shot('fallback-fonts-390x844.png');
extras.fallbackFonts = await evaluate(`
  return { webFontsLoaded: [...document.fonts].filter(f => f.status === 'loaded').length,
           cardBodyOverflow: (() => { const b = [...document.querySelectorAll('#card-slot .card .card-body')].pop(); return b.scrollHeight - b.clientHeight; })() };`);
await send('Network.setBlockedURLs', { urls: [] });

// 3) opened straight from disk (file://, no server, no service worker)
const fileUrl = 'file:///' + join(process.cwd(), 'index.html').replace(/\\/g, '/');
await send('Page.navigate', { url: fileUrl });
await sleep(1200);
extras.fileProtocol = await evaluate(`localStorage.clear(); return 1;`).then(() => evaluate(drawThree)).catch((e) => ({ error: e.message }));
await shot('file-protocol-390x844.png');

console.log('\nExtras: ' + JSON.stringify(extras));
console.log(problems.length ? '\nProblems:\n' + problems.join('\n') : '\nNo console errors or exceptions.');
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ report, extras, problems }, null, 2));
ws.close();
proc.kill();
await sleep(300);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* locked on Windows sometimes */ }
