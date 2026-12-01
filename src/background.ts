import { captureRegion } from './capture';
import { readSelectionInPage, readVisibleTextInPage } from './extract';
import { ParseError, parseAnswer, renderAnswer } from './parser';
import { buildUserText, SYSTEM_PROMPT } from './prompt';
import { PROVIDERS, ProviderError } from './providers';
import { addHistory, getSettings, isRestrictedUrl, isSiteApproved } from './settings';
import type { AnalysisInput, RenderedResult, Settings, ToBackground, ToContent } from './types';

const MAX_TEXT_CHARS = 8000;
const VISIBLE_TEXT_CHARS = 6000;

type Inflight = { controller: AbortController; key: string };
const inflight = new Map<number, Inflight>();
let keepAliveTimer: ReturnType<typeof setInterval> | undefined;

// ---------- helpers ----------

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + ':' + s.length;
}

async function send(tabId: number, msg: ToContent): Promise<boolean> {
  try {
    await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
    return true;
  } catch {
    return false;
  }
}

/** Inject the content script on demand (activeTab), once per page. */
async function ensureContent(tabId: number): Promise<boolean> {
  if (await send(tabId, { type: 'nano:ping' })) return true;
  try {
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ['content.js'] });
    return true;
  } catch (err) {
    console.warn('[NANO] cannot inject', err);
    return false;
  }
}

async function flashBadge(tabId: number, title: string): Promise<void> {
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#6b6b6b' });
    await chrome.action.setBadgeText({ tabId, text: '!' });
    await chrome.action.setTitle({ tabId, title: `NANO · ${title}` });
    setTimeout(() => {
      chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
      chrome.action.setTitle({ tabId, title: 'NANO' }).catch(() => {});
    }, 4000);
  } catch {
    /* tab closed */
  }
}

function message(main: string, detail = '', tone: RenderedResult['tone'] = 'error'): RenderedResult {
  return { main, detail, tone, expanded: false };
}

function startKeepAlive() {
  // Pending fetches don't count as activity for an MV3 service worker; a cheap API call does.
  keepAliveTimer ??= setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20_000);
}

function stopKeepAliveIfIdle() {
  if (inflight.size === 0 && keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = undefined;
  }
}

function errorToResult(err: unknown, settings: Settings): RenderedResult {
  if (err instanceof ProviderError) {
    const hint =
      err.kind === 'auth' || err.kind === 'config' || err.kind === 'not_found'
        ? 'Open NANO settings from the toolbar icon.'
        : '';
    return message(err.message, hint);
  }
  if (err instanceof ParseError) {
    return message("Couldn't understand the model's reply", `Try again or switch model (${settings.models[settings.provider]}).`);
  }
  console.error('[NANO]', err);
  return message('Something went wrong', err instanceof Error ? err.message : String(err));
}

// ---------- core request ----------

async function analyze(tabId: number, input: AnalysisInput, settings: Settings): Promise<void> {
  const mode = settings.mode;
  const key = hash(mode + settings.provider + (input.kind === 'text' ? input.text : input.base64));
  const existing = inflight.get(tabId);
  if (existing?.key === key) return; // identical request already running
  existing?.controller.abort('superseded');

  const controller = new AbortController();
  inflight.set(tabId, { controller, key });
  startKeepAlive();
  const timer = setTimeout(() => controller.abort('timeout'), settings.timeoutSeconds * 1000);

  await send(tabId, { type: 'nano:status', text: 'Analyzing…' });
  const adapter = PROVIDERS[settings.provider];
  const call = {
    model: settings.models[settings.provider],
    apiKey: settings.apiKeys[settings.provider],
    baseUrl: settings.compatibleBaseUrl,
    system: SYSTEM_PROMPT,
    userText: buildUserText(input, mode),
    image: input.kind === 'image' ? { mime: input.mime, base64: input.base64 } : undefined,
    signal: controller.signal,
  };

  let result: RenderedResult;
  const started = performance.now();
  try {
    let raw: unknown;
    for (let attempt = 0; ; attempt++) {
      try {
        raw = await adapter.generate(call);
        break;
      } catch (err) {
        const retryable = err instanceof ProviderError && (err.kind === 'server' || err.kind === 'network');
        if (!retryable || attempt >= 1 || controller.signal.aborted) throw err;
        await new Promise((r) => setTimeout(r, 800));
      }
    }
    const providerMs = performance.now() - started;
    const t1 = performance.now();
    result = renderAnswer(parseAnswer(raw, mode), mode);
    console.debug(`[NANO] provider ${providerMs.toFixed(0)} ms · local parse ${(performance.now() - t1).toFixed(1)} ms`);
  } catch (err) {
    result = errorToResult(err, settings);
  } finally {
    clearTimeout(timer);
    if (inflight.get(tabId)?.controller === controller) inflight.delete(tabId);
    stopKeepAliveIfIdle();
  }

  const reason = controller.signal.reason;
  if (reason === 'superseded' || reason === 'cancelled') return;
  await send(tabId, { type: 'nano:result', result });

  if (settings.historyEnabled && result.tone === 'answer') {
    await addHistory({
      at: Date.now(),
      mode,
      input: input.kind === 'text' ? input.text.slice(0, 200) : '[screen region]',
      main: result.main,
      detail: result.detail.slice(0, 500),
    });
  }
}

// ---------- commands ----------

async function readSelection(tabId: number): Promise<string> {
  let results: chrome.scripting.InjectionResult<string>[] = [];
  try {
    results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: readSelectionInPage });
  } catch {
    results = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: readSelectionInPage });
  }
  return results
    .map((r) => (typeof r.result === 'string' ? r.result : ''))
    .reduce((best, t) => (t.trim().length > best.length ? t.trim() : best), '');
}

async function runCommand(command: string, tab?: chrome.tabs.Tab): Promise<void> {
  if (!tab?.id) [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tabId = tab?.id;
  if (!tab || tabId === undefined) return;

  if (command === 'toggle-explanation') {
    await send(tabId, { type: 'nano:toggle-expand' });
    return;
  }
  if (isRestrictedUrl(tab.url)) {
    await flashBadge(tabId, "Chrome doesn't allow extensions on this page");
    return;
  }
  if (!(await ensureContent(tabId))) {
    await flashBadge(tabId, "can't run on this page");
    return;
  }

  const settings = await getSettings();
  if (!isSiteApproved(settings, tab.url)) {
    await send(tabId, {
      type: 'nano:result',
      result: message('NANO is off on this site', 'Click the NANO toolbar icon to allow it.', 'muted'),
    });
    return;
  }

  try {
    if (command === 'region-capture') {
      await send(tabId, { type: 'nano:start-region' });
    } else if (command === 'analyze-selection') {
      const text = (await readSelection(tabId)).slice(0, MAX_TEXT_CHARS);
      if (text.length < 2) {
        await send(tabId, { type: 'nano:result', result: message('Highlight a question first', '', 'muted') });
        return;
      }
      await analyze(tabId, { kind: 'text', text, source: 'selection' }, settings);
    } else if (command === 'analyze-visible') {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        func: readVisibleTextInPage,
        args: [VISIBLE_TEXT_CHARS],
      });
      const text = typeof res?.result === 'string' ? res.result : '';
      if (text.trim().length < 2) {
        await send(tabId, { type: 'nano:result', result: message('No readable text on screen · try Alt+C', '', 'muted') });
        return;
      }
      await analyze(tabId, { kind: 'text', text, source: 'visible' }, settings);
    }
  } catch (err) {
    await send(tabId, { type: 'nano:result', result: errorToResult(err, settings) });
  }
}

async function handleRegion(msg: Extract<ToBackground, { type: 'nano:region-selected' }>, tab: chrome.tabs.Tab) {
  if (tab.id === undefined) return;
  const settings = await getSettings();
  try {
    const image = await captureRegion(tab.windowId, msg.rect, msg.viewportWidth, msg.viewportHeight);
    await analyze(tab.id, { kind: 'image', ...image }, settings);
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    const result = /too small/i.test(text)
      ? message('Selection too small', 'Drag a bigger box around the question.', 'muted')
      : message("Couldn't capture the screen", text.slice(0, 120));
    await send(tab.id, { type: 'nano:result', result });
  }
}

async function testConnection(): Promise<{ ok: boolean; message: string }> {
  const settings = await getSettings();
  const adapter = PROVIDERS[settings.provider];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), settings.timeoutSeconds * 1000);
  const started = performance.now();
  try {
    const raw = await adapter.generate({
      model: settings.models[settings.provider],
      apiKey: settings.apiKeys[settings.provider],
      baseUrl: settings.compatibleBaseUrl,
      system: SYSTEM_PROMPT,
      userText: buildUserText({ kind: 'text', source: 'selection', text: 'What is 2 + 2?\nA. 3\nB. 4\nC. 5\nD. 22' }, 'quick'),
      signal: controller.signal,
    });
    const ms = Math.round(performance.now() - started);
    const p = parseAnswer(raw, 'quick');
    const good = p.status === 'ok' && /\bB\b/i.test(p.answerChoice);
    return {
      ok: good,
      message: good
        ? `Connected · ${adapter.label} answered in ${ms} ms (network + model time)`
        : `Connected, but the test answer looked wrong ("${p.answerChoice || p.answerText}"). Try another model.`,
    };
  } catch (err) {
    if (err instanceof ProviderError) return { ok: false, message: err.message };
    if (err instanceof ParseError) return { ok: false, message: 'Connected, but the model did not return valid JSON. Try another model.' };
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- listeners ----------

chrome.commands.onCommand.addListener((command, tab) => {
  void runCommand(command, tab);
});

chrome.runtime.onMessage.addListener((msg: ToBackground, sender, sendResponse) => {
  switch (msg?.type) {
    case 'nano:region-selected':
      if (sender.tab) void handleRegion(msg, sender.tab);
      sendResponse(true);
      return false;
    case 'nano:cancel': {
      const id = sender.tab?.id;
      if (id !== undefined) inflight.get(id)?.controller.abort('cancelled');
      sendResponse(true);
      return false;
    }
    case 'nano:popup-start-region':
      chrome.tabs
        .get(msg.tabId)
        .then((tab) => runCommand('region-capture', tab))
        .catch(() => {});
      sendResponse(true);
      return false;
    case 'nano:test-connection':
      testConnection().then(sendResponse);
      return true;
    case 'nano:list-models':
      getSettings()
        .then((s) => PROVIDERS[msg.provider].listModels(s.apiKeys[msg.provider], s.compatibleBaseUrl))
        .then((models) => sendResponse({ ok: true, models }))
        .catch((err) => sendResponse({ ok: false, message: err instanceof Error ? err.message : String(err) }));
      return true;
    default:
      return false;
  }
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') chrome.runtime.openOptionsPage().catch(() => {});
});

// Exposed for automated end-to-end tests only.
(globalThis as any).__nanoRunCommand = runCommand;
