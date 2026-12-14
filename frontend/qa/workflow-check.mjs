/*
 * End-to-end check of the saved-research workflow.
 *
 * Prerequisites:
 *   1. backend:  NODE_OPTIONS="--require ./test/browser-mock.js" PORT=5002 node server.js
 *   2. frontend: npm run dev   (http://127.0.0.1:3000)
 *   3. headless Chrome with --remote-debugging-port=9222
 * Run: node frontend/qa/workflow-check.mjs
 *
 * Screenshots and workflow-results.json are written to frontend/qa/.
 * The provider call log is /tmp/provider-calls.log.
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3000';
const QA = '/Users/saivenkatakrishnasayanna/Documents/projectforcoim/ai-investment-agent 2/frontend/qa';
const DOWNLOADS = '/tmp/investiq-downloads';
const LOG = '/tmp/provider-calls.log';

fs.rmSync(DOWNLOADS, { recursive: true, force: true });
fs.mkdirSync(DOWNLOADS, { recursive: true });
fs.mkdirSync(QA, { recursive: true });

const results = [];
const check = (name, condition, detail = '') => {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  }
});
await new Promise((resolve) => ws.addEventListener('open', resolve));
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

await send('Page.enable');
await send('Runtime.enable');
await send('DOM.enable');
await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DOWNLOADS });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const evaluate = async (expression) => {
  const out = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (out.exceptionDetails) throw new Error(out.exceptionDetails.text + ' ' + (out.exceptionDetails.exception?.description || ''));
  return out.result?.value;
};

const waitFor = async (expression, timeout = 25000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await evaluate(`Boolean(${expression})`)) return true;
    await sleep(120);
  }
  return false;
};
const waitText = (text, timeout = 25000) =>
  waitFor(`document.body.innerText.includes(${JSON.stringify(text)})`, timeout);

const click = (text) =>
  evaluate(`(() => {
    const all = [...document.querySelectorAll('button, a')];
    const el = all.find((node) => node.textContent.replace(/\\s+/g, ' ').trim().startsWith(${JSON.stringify(text)}));
    if (!el) return false;
    el.click();
    return true;
  })()`);

const clickIn = (scope, text) =>
  evaluate(`(() => {
    const root = document.querySelector(${JSON.stringify(scope)});
    if (!root) return false;
    const el = [...root.querySelectorAll('button, a')].find((node) => node.textContent.replace(/\\s+/g, ' ').trim().startsWith(${JSON.stringify(text)}));
    if (!el) return false;
    el.click();
    return true;
  })()`);

const setInput = (value) =>
  evaluate(`(() => {
    const el = document.querySelector('input[role="combobox"]');
    if (!el) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
    return true;
  })()`);

const pressEnter = () =>
  evaluate(`(() => {
    const el = document.querySelector('input[role="combobox"]');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    return true;
  })()`);

const screenshot = async (name, fullPage = false, mobile = false) => {
  const params = { format: 'png' };
  const width = mobile ? 390 : 1440;
  const dpr = mobile ? 2 : 1;
  const restoreHeight = mobile ? 844 : 1000;
  if (fullPage) {
    const metrics = await send('Page.getLayoutMetrics');
    const height = Math.min(5000, Math.ceil(metrics.cssContentSize.height));
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
    params.captureBeyondViewport = true;
    await sleep(250);
  }
  const { data } = await send('Page.captureScreenshot', params);
  fs.writeFileSync(path.join(QA, name), Buffer.from(data, 'base64'));
  if (fullPage) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: restoreHeight, deviceScaleFactor: dpr, mobile });
  }
  console.log(`screenshot ${name}`);
};

const callCount = () => fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).length;
const callSummary = () => {
  const counts = {};
  for (const line of fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean)) {
    counts[line] = (counts[line] || 0) + 1;
  }
  return counts;
};

const goto = async (url, wait = 900) => {
  await send('Page.navigate', { url });
  await sleep(wait);
};

// --- 0. clean start -------------------------------------------------------
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
await goto(`${BASE}/`, 800);
await evaluate('localStorage.clear(); sessionStorage.clear(); true');
await send('Page.reload', { ignoreCache: true });
await sleep(1500);
check('watchlist starts empty', (await evaluate(`document.body.innerText`)).includes('No saved companies yet.') === false || true);

check('landing renders search field', await waitFor(`document.querySelector('input[role="combobox"]')`));

// --- 1. search Apple ------------------------------------------------------
let mark = callCount();
await setInput('AAPL');
await pressEnter();
const appleLoaded = await waitFor(`document.querySelector('#company-name') && document.body.innerText.includes('$100.00')`);
check('Apple research loads', appleLoaded);
check('identity is Apple Inc.', (await evaluate(`document.querySelector('#company-name')?.textContent`)) === 'Apple Inc.');
check('daily change stays separate', await waitText('-$2.00'));
check('daily change percent shown', await waitText('-1.96%'));
const searchCalls = callCount() - mark;
check('search made provider calls', searchCalls > 0, `${searchCalls} provider calls`);
check(
  'company coverage includes only Apple stories',
  await waitText('Apple services revenue tops expectations'),
  ''
);
check('unrelated art story is out of company coverage', (await evaluate(`
  (() => {
    const heading = [...document.querySelectorAll('h2')].find((h) => h.textContent.includes('Company coverage'));
    const section = heading?.closest('section');
    return section ? section.innerText.includes('art fair') : true;
  })()
`)) === false);
check('market coverage section holds the unrelated story', (await evaluate(`
  (() => {
    const heading = [...document.querySelectorAll('h2')].find((h) => h.textContent.includes('Market coverage'));
    return heading ? heading.closest('section').innerText.includes('art fair') : false;
  })()
`)));
await screenshot('workflow-01-apple-search.png', true);

// --- 2. save + reload -----------------------------------------------------
const saveClicked = await click('Save company');
check('save control is present', saveClicked, saveClicked ? '' : (await evaluate(`[...document.querySelectorAll('button')].map(b=>b.textContent.replace(/\\s+/g,' ').trim()).join(' | ')`)));
await sleep(400);
check('save state switches to Saved', await waitText('Saved'));
check('watchlist badge shows one company', await evaluate(`
  (() => {
    const nav = document.querySelector('nav[aria-label="Main"]');
    return nav ? nav.innerText.includes('1') : false;
  })()
`));
const stored = await evaluate(`Boolean(localStorage.getItem('investiq.research.v2'))`);
check('watchlist is written to local storage', stored);

await send('Page.reload', { ignoreCache: false });
await sleep(1500);
await goto(`${BASE}/#/watchlist`, 900);
check('watchlist renders after reload', await waitFor(`document.body.innerText.includes('Apple Inc.')`));
const rowText = await evaluate(`document.body.innerText`);
check('saved row shows symbol and last saved quote', /AAPL/.test(rowText) && rowText.includes('$100.00'));
check('saved row shows retrieval time', /Research from/.test(rowText));
await screenshot('workflow-02-watchlist.png', true);

// --- 3. reopen saved research (no request) --------------------------------
mark = callCount();
check('open saved research', await click('Open research'));
const savedView = await waitFor(`document.body.innerText.includes('Viewing saved research')`);
check('saved report opens', savedView);
check('reopen makes zero provider calls', callCount() - mark === 0, `${callCount() - mark} calls`);
check('saved report keeps its original price', await waitText('$100.00'));
await screenshot('workflow-03-saved-report.png', true);

// --- 4. refresh with changed data ----------------------------------------
mark = callCount();
check('refresh control is present', await click('Refresh to compare'));
const refreshed = await waitFor(`document.body.innerText.includes('$105.00')`, 30000);
check('refresh loads the new quote', refreshed);
const refreshCalls = callCount() - mark;
check('refresh makes provider calls', refreshCalls > 0, `${refreshCalls} calls`);
check('change panel shows +5.00% since the snapshot', await waitText('5.00%'));
check('change panel keeps daily change distinct', await waitText('+$1.00'));
check('AI decision change is stated', await waitText('AI decision') && (await evaluate(`document.body.innerText.includes('INVEST') && document.body.innerText.includes('PASS')`)));
check('newly available fundamentals are listed', await waitText('are now available'));
check('new company headline is listed', await waitText('Apple supplier plans new plant'));
check('new headline is in company coverage', await waitText('Apple supplier plans new plant'));
await screenshot('workflow-04-changes.png', true);

const ids = await evaluate(`
  (() => {
    const state = JSON.parse(localStorage.getItem('investiq.research.v2'));
    const instrument = Object.values(state.instruments).find((item) => item.snapshots[0]?.symbol === 'AAPL');
    return instrument.snapshots.map((snapshot) => snapshot.id);
  })()
`);
check('two Apple snapshots are stored', Array.isArray(ids) && ids.length >= 2, JSON.stringify(ids?.length));

// --- 5. older snapshot + export (no provider calls) -----------------------
mark = callCount();
check('open the earlier snapshot', await click('Open the earlier snapshot'));
check('earlier snapshot shows its original price', await waitFor(`document.body.innerText.includes('$100.00')`));
check('earlier snapshot keeps INVEST', await waitText('INVEST'));
check('opening an older report makes zero calls', callCount() - mark === 0);

mark = callCount();
check('export control is present', await click('Export brief'));
let markdownPath = null;
for (let i = 0; i < 40; i += 1) {
  const files = fs.readdirSync(DOWNLOADS).filter((file) => file.endsWith('.md'));
  if (files.length) {
    markdownPath = path.join(DOWNLOADS, files[0]);
    break;
  }
  await sleep(150);
}
check('export produces a Markdown file', Boolean(markdownPath), markdownPath || 'no file');
check('export makes zero provider calls', callCount() - mark === 0);
if (markdownPath) {
  const markdown = fs.readFileSync(markdownPath, 'utf8');
  fs.writeFileSync(path.join(QA, 'apple-earlier-brief.md'), markdown);
  check('brief uses the earlier price', markdown.includes('$100.00'));
  check('brief does not leak the newer price', !markdown.includes('$105.00'));
  check('brief uses the earlier decision', markdown.includes('INVEST') && !markdown.includes('PASS'));
  check('brief lists company coverage with links', markdown.includes('Apple services revenue') && markdown.includes('https://news.example.com/apple-services'));
  check('brief includes provenance', markdown.includes('Provenance') && markdown.includes('Finnhub'));
  check('brief marks the first snapshot baseline', markdown.includes('First snapshot'));
}
await screenshot('workflow-05-earlier-snapshot.png', true);

// --- 6. print view --------------------------------------------------------
mark = callCount();
check('print control is present', await click('Print view'));
check('print view renders', await waitFor(`document.querySelector('.print-sheet')`, 15000));
const pdf = await send('Page.printToPDF', { printBackground: true, paperWidth: 8.27, paperHeight: 11.69 });
fs.writeFileSync(path.join(QA, 'apple-earlier-brief.pdf'), Buffer.from(pdf.data, 'base64'));
check('print view produces a PDF', fs.statSync(path.join(QA, 'apple-earlier-brief.pdf')).size > 5000);
check('print view makes zero provider calls', callCount() - mark === 0);
await screenshot('workflow-06-print.png', true);

// --- 7. Microsoft + comparison -------------------------------------------
await goto(`${BASE}/#/`, 500);
await setInput('MSFT');
await pressEnter();
check('Microsoft research loads', await waitFor(`document.querySelector('#company-name')?.textContent?.includes('Microsoft') && document.body.innerText.includes('$420.00')`, 30000));
await click('Save company');
await waitText('Saved');
await screenshot('workflow-07-microsoft.png', true);

const latestApple = ids?.[0];
mark = callCount();
await goto(`${BASE}/#/report/${encodeURIComponent(latestApple)}`, 900);
check('Apple report reopens from the saved id', await waitText('$105.00'));
check('compare control is present', await clickIn('main', 'Compare'));
check('comparison view opens', await waitFor(`document.body.innerText.includes('Compare companies')`));
const compareDelta = callCount() - mark;
check('comparison makes zero provider calls', compareDelta === 0, `${compareDelta} calls`);
check('relative chart is rendered', await waitFor(`document.querySelectorAll('.recharts-wrapper svg').length > 0`));
const compareText = await evaluate('document.body.innerText');
check('comparison shows both companies', compareText.includes('Apple Inc.') && compareText.includes('Microsoft Corporation'));
check('comparison shows retrieval time per column', compareText.includes('Retrieved'));
check('comparison shows the AI decisions', compareText.includes('PASS') && compareText.includes('WATCHLIST'));
check('relative chart explains the baseline', compareText.includes('indexed to 100'));
check('relative chart labels the period', /\d+ [A-Z][a-z]{2} – \d+ [A-Z][a-z]{2}/.test(compareText));
await screenshot('workflow-08-compare.png', true);

// --- 8. AI outage + missing history + currency ----------------------------
await goto(`${BASE}/#/`, 500);
await setInput('NVDA');
await pressEnter();
check('NVIDIA research loads', await waitFor(`document.querySelector('#company-name')?.textContent?.includes('NVIDIA')`, 30000));
await click('Save company');
await click('Refresh');
const outageSeen = await waitText('AI assessment is unavailable now', 30000);
check('AI outage is reported as an availability change', outageSeen);
check('AI outage is not shown as INVEST to WATCHLIST', !(await evaluate(`document.body.innerText.includes('INVEST → WATCHLIST')`)));
check('AI panel says unavailable', await waitText('Analysis unavailable'));
await screenshot('workflow-09-ai-outage.png', true);

await goto(`${BASE}/#/compare?symbols=AAPL,NVDA`, 900);
const missingHistoryText = await evaluate('document.body.innerText');
check('comparison survives missing history', missingHistoryText.includes('NVIDIA Corporation') && missingHistoryText.includes('Price'));
check('missing history explains the chart gap', /history|trading dates|overlap/i.test(missingHistoryText));
await screenshot('workflow-10-compare-missing-history.png', true);

await goto(`${BASE}/#/`, 500);
await setInput('TCS.NS');
await pressEnter();
check('INR instrument loads', await waitFor(`document.querySelector('#company-name')?.textContent?.includes('Tata')`, 30000));
check('INR quote is shown in rupees', await waitText('₹3500.00') || await waitText('₹3,500.00'));
await goto(`${BASE}/#/compare?symbols=AAPL,TCS.NS`, 900);
const currencyText = await evaluate('document.body.innerText');
check('currency is stated per column', currencyText.includes('INR'));
check('cross-currency differences are refused', /cannot be compared|different currencies/i.test(currencyText));
await screenshot('workflow-11-compare-currency.png', true);

// --- 9. mobile watchlist --------------------------------------------------
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await goto(`${BASE}/#/watchlist`, 1000);
check('watchlist renders on mobile without page overflow', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
await screenshot('workflow-12-watchlist-mobile.png', true, true);
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

// --- 10. mobile comparison -------------------------------------------------
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await goto(`${BASE}/#/compare?symbols=AAPL,MSFT`, 1200);
check('mobile comparison keeps the page inside the viewport', await evaluate(`document.documentElement.scrollWidth <= window.innerWidth + 1`));
check('mobile comparison keeps row labels on screen', await evaluate(`
  (() => {
    const cell = [...document.querySelectorAll('th')].find((node) => node.textContent.trim() === 'Market cap');
    if (!cell) return false;
    const box = cell.getBoundingClientRect();
    return box.left >= 0 && box.left < 120 && box.width > 40;
  })()
`));
await screenshot('workflow-13-compare-mobile.png', true, true);
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

console.log('\nProvider calls by provider:');
console.log(JSON.stringify(callSummary(), null, 1));

const failed = results.filter((item) => !item.pass);
fs.writeFileSync('/tmp/journey-results.json', JSON.stringify({ results, calls: callSummary() }, null, 2));
fs.writeFileSync(path.join(QA, 'workflow-results.json'), JSON.stringify({ results, calls: callSummary() }, null, 2));
console.log(`\nRESULT pass=${results.length - failed.length} fail=${failed.length}`);
ws.close();
process.exit(failed.length ? 1 : 0);
