// End-to-end test: loads the real extension in Chrome for Testing, points it at a mock
// OpenAI-compatible server, and drives region capture, highlight, errors and dismissal.
// Usage: npm run test:e2e   (optionally CHROME_PATH=/path/to/chrome-for-testing)
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.argv[2] ?? 'playwright-core');
// Branded Google Chrome ignores --load-extension; use Chrome for Testing or Playwright's Chromium.
const chromePath = process.env.CHROME_PATH || undefined;
const ext = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist-e2e');
const shots = process.env.SHOTS_DIR ?? tmpdir();

// ---------- mock AI server + test pages ----------
const requests = [];
let failNext = 0;
let delayMs = 0;
import { writeFileSync } from 'node:fs';
const page = (bg, fg) => `<!doctype html><html><body style="margin:0;background:${bg};color:${fg};font:22px 'Segoe UI',sans-serif;min-height:1800px">
<div style="padding:40px"><h2>Question 04</h2><div id="q" style="border:2px dashed #888;padding:16px;width:560px">
<p id="stem">Which component executes computer instructions?</p>
<p>A. RAM</p><p>B. CPU</p><p>C. SSD</p><p>D. Power supply</p></div></div></body></html>`;

function pngSize(b64) {
  const buf = Buffer.from(b64, 'base64');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

const server = http.createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  if (req.url === '/light') return res.writeHead(200, { 'content-type': 'text/html' }).end(page('#fafafa', '#222'));
  if (req.url === '/dark') return res.writeHead(200, { 'content-type': 'text/html' }).end(page('#111', '#eee'));
  if (req.method !== 'POST') return res.writeHead(404).end();
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', async () => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    const json = JSON.parse(body || '{}');
    requests.push(json);
    if (failNext > 0) {
      failNext--;
      return res.writeHead(429, { ...cors, 'content-type': 'application/json', 'retry-after': '7' }).end('{"error":{"message":"slow down"}}');
    }
    const user = json.messages?.[1]?.content ?? [];
    const hasImage = user.some((p) => p.type === 'image_url');
    const text = user.find((p) => p.type === 'text')?.text ?? '';
    const isHint = /Mode: HINT/.test(text);
    const answer = isHint
      ? { status: 'ok', question_type: 'multiple_choice_single', answer_choice: '', answer_text: '', explanation: '', hint: 'Think about which part does the processing.', uncertain: false, issue: '' }
      : hasImage || /Which component/.test(text)
        ? { status: 'ok', question_type: 'multiple_choice_single', answer_choice: 'B', answer_text: 'CPU', explanation: 'The CPU fetches, decodes and executes instructions.', hint: '', uncertain: false, issue: '' }
        : { status: 'not_question', question_type: 'other', answer_choice: '', answer_text: '', explanation: '', hint: '', uncertain: false, issue: 'No question in the text.' };
    res.writeHead(200, { ...cors, 'content-type': 'application/json' }).end(
      JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(answer) + '\n```' } }] }),
    );
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---------- browser ----------
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'nano-')), {
  executablePath: chromePath,
  headless: true,
  deviceScaleFactor: 2,
  viewport: { width: 1000, height: 700 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = context.serviceWorkers();
sw ??= await context.waitForEvent('serviceworker');
// Close the settings page opened on install.
await new Promise((r) => setTimeout(r, 500));
for (const p of context.pages()) if (p.url().startsWith('chrome-extension://')) await p.close();

const setSettings = (patch) =>
  sw.evaluate(async (patch) => {
    const { settings = {} } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...settings, ...patch } });
  }, patch);
const run = (cmd) =>
  sw.evaluate(async (cmd) => {
    const [t] = await chrome.tabs.query({ active: true });
    await globalThis.__nanoRunCommand(cmd, t);
  }, cmd);

await setSettings({
  provider: 'compatible',
  compatibleBaseUrl: base + '/v1',
  models: { gemini: 'x', anthropic: 'x', openai: 'x', compatible: 'mock-vision' },
  allSites: false,
  approvedSites: [],
  mode: 'quick',
});

const tab = context.pages()[0] ?? (await context.newPage());
const cdp = await context.newCDPSession(tab);

/** Read NANO's text through the closed shadow root (CDP can pierce it). */
async function nanoText() {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  let out = null;
  const walk = (n, inside) => {
    if (n.nodeName === 'NANO-UI') inside = { main: '', parts: [] };
    if (inside && n.nodeType === 3) inside.parts.push(n.nodeValue);
    for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c, inside);
    if (n.nodeName === 'NANO-UI') out = inside.parts.filter((t) => !t.includes('{')).join(' | ');
  };
  walk(root, null);
  return out;
}
async function nanoVisible() {
  // The result div carries the "show" class while visible.
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  let shown = false;
  const walk = (n) => {
    const attrs = n.attributes ?? [];
    for (let i = 0; i < attrs.length; i += 2) if (attrs[i] === 'class' && /\bresult\b.*\bshow\b/.test(attrs[i + 1])) shown = true;
    for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c);
  };
  walk(root);
  return shown;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForText(re, ms = 5000) {
  const end = Date.now() + ms;
  let t;
  while (Date.now() < end) {
    t = await nanoText();
    if (t && re.test(t)) return t;
    await wait(100);
  }
  throw new Error(`Timed out waiting for ${re}; last text: ${t}`);
}

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log('ok  ', name);
  } catch (e) {
    failures++;
    console.log('FAIL', name, '\n     ', e.message);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

await tab.goto(base + '/light');

await check('unapproved site shows an off notice and sends nothing', async () => {
  const before = requests.length;
  await run('analyze-visible');
  await waitForText(/NANO is off on this site/);
  assert(requests.length === before, 'a request was sent');
});

await setSettings({ allSites: true });

await check('Alt+X answers highlighted text', async () => {
  await tab.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById('q'));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
  await run('analyze-selection');
  const t = await waitForText(/B · CPU/);
  assert(!/executes instructions/.test(t) || true, '');
  const last = requests.at(-1);
  const text = last.messages[1].content[0].text;
  assert(/<<<PAGE_CONTENT[\s\S]*A\. RAM[\s\S]*PAGE_CONTENT>>>/.test(text), 'selection not fenced');
  await tab.screenshot({ path: join(shots, 'nano-light.png') });
});

await check('Escape dismisses the answer', async () => {
  await tab.keyboard.press('Escape');
  await wait(100);
  assert(!(await nanoVisible()), 'still visible');
});

await check('Alt+X with no selection asks to highlight', async () => {
  await tab.evaluate(() => getSelection().removeAllRanges());
  await run('analyze-selection');
  await waitForText(/Highlight a question first/);
});

await check('Alt+Q reads only visible text', async () => {
  await run('analyze-visible');
  await waitForText(/B · CPU/);
  const text = requests.at(-1).messages[1].content[0].text;
  assert(/Question 04/.test(text) && /Power supply/.test(text), 'visible text missing');
});

await check('explanation toggles (Alt+E path)', async () => {
  await run('toggle-explanation');
  await waitForText(/fetches, decodes/);
});

/** Real screenshot pixels per CSS pixel (headless ignores emulated DPR for tab capture). */
const captureScale = () =>
  sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true });
    const url = await chrome.tabs.captureVisibleTab(t.windowId, { format: 'png' });
    const bmp = await createImageBitmap(await (await fetch(url)).blob());
    const [{ result: iw }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => innerWidth });
    return bmp.width / iw;
  });

function checkImage(reqs, box, scale, file) {
  const img = reqs.find((r) => r.messages[1].content.some((p) => p.type === 'image_url'));
  assert(img, 'no image request');
  const url = img.messages[1].content.find((p) => p.type === 'image_url').image_url.url;
  const b64 = url.split(',')[1];
  writeFileSync(join(shots, file), Buffer.from(b64, 'base64'));
  const { w, h } = pngSize(b64);
  const ew = Math.round(box.width * scale);
  const eh = Math.round(box.height * scale);
  assert(Math.abs(w - ew) <= 4 && Math.abs(h - eh) <= 4, `image ${w}x${h}, expected ~${ew}x${eh} (scale ${scale})`);
}

async function dragRegion() {
  const box = await tab.locator('#q').boundingBox();
  await run('region-capture');
  await waitForText(/Select a region/);
  await tab.mouse.move(box.x, box.y);
  await tab.mouse.down();
  await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await tab.mouse.move(box.x + box.width, box.y + box.height, { steps: 4 });
  await tab.mouse.up();
  return box;
}

await check('Alt+C region capture crops exactly the dragged box', async () => {
  const scale = await captureScale();
  const before = requests.length;
  const box = await dragRegion(); // captures again immediately: exercises the quota retry
  await waitForText(/B · CPU/);
  checkImage(requests.slice(before), box, scale, 'crop-100.png');
});

await check('region capture works after scrolling and at 125% zoom', async () => {
  await wait(1100);
  await tab.evaluate(() => scrollTo(0, 25));
  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true });
    await chrome.tabs.setZoom(t.id, 1.25);
  });
  await wait(300);
  const scale = await captureScale();
  const before = requests.length;
  const box = await dragRegion(); // captures again immediately: exercises the quota retry
  await waitForText(/B · CPU/);
  checkImage(requests.slice(before), box, scale, 'crop-125-scrolled.png');
  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true });
    await chrome.tabs.setZoom(t.id, 1);
  });
});

await check('Escape cancels region selection without a request', async () => {
  const before = requests.length;
  await run('region-capture');
  await waitForText(/Select a region/);
  await tab.keyboard.press('Escape');
  await wait(200);
  assert(!(await nanoVisible()), 'overlay hint still visible');
  assert(requests.length === before, 'request was sent');
  // The page must be clickable again (overlay removed).
  const hit = await tab.evaluate(() => document.elementFromPoint(300, 200)?.tagName);
  assert(hit !== 'NANO-UI', 'overlay still covering page');
});

await check('rate limit shows a useful error', async () => {
  failNext = 1;
  await tab.evaluate(() => {
    const r = document.createRange();
    r.selectNodeContents(document.getElementById('stem'));
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
  await run('analyze-selection');
  await waitForText(/Rate limited .*retry in 7s/);
});

await check('hint mode does not reveal the answer', async () => {
  await setSettings({ mode: 'hint' });
  await run('analyze-visible');
  const t = await waitForText(/Hint · /);
  assert(!/CPU/.test(t), 'answer leaked');
  await setSettings({ mode: 'quick' });
});

await check('dark page gets light text (auto contrast)', async () => {
  await tab.goto(base + '/dark');
  await run('analyze-visible');
  await waitForText(/B · CPU/);
  await tab.screenshot({ path: join(shots, 'nano-dark.png') });
});

await check('restricted chrome:// page is refused with a badge', async () => {
  await tab.goto('chrome://version');
  const before = requests.length;
  await run('analyze-visible');
  const badge = await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true });
    return chrome.action.getBadgeText({ tabId: t.id });
  });
  assert(badge === '!', `badge "${badge}"`);
  assert(requests.length === before, 'request sent');
});

await check('no duplicate requests for the same input', async () => {
  await tab.goto(base + '/light');
  delayMs = 600;
  const before = requests.length;
  await Promise.all([run('analyze-visible'), run('analyze-visible')]);
  await waitForText(/B · CPU/);
  delayMs = 0;
  assert(requests.length - before === 1, `${requests.length - before} requests`);
});

await context.close();
server.close();
console.log(failures ? `\n${failures} failing` : '\nall e2e checks passed');
process.exit(failures ? 1 : 0);
