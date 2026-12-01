import { clearHistory, getHistory, getSettings, normaliseHost, saveSettings } from './settings';
import type { AnswerMode, Corner, ProviderId, Settings, Theme } from './types';
import { applyUiTheme } from './ui/theme';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const KEY_HELP: Record<ProviderId, string> = {
  gemini: 'Get a free key at aistudio.google.com/apikey. Stored only on this device.',
  anthropic: 'Create a key at console.anthropic.com (billed separately from Claude Pro). Stored only on this device.',
  openai: 'Create a key at platform.openai.com. Stored only on this device.',
  compatible: 'Usually not needed for local servers. Stored only on this device.',
};

let settings: Settings;
let savedTimer: ReturnType<typeof setTimeout> | undefined;

function flashSaved() {
  const el = $('saved');
  el.classList.add('on');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => el.classList.remove('on'), 1200);
}

async function save(patch: Partial<Settings>) {
  settings = await saveSettings(patch);
  flashSaved();
}

function fillConnection() {
  const p = settings.provider;
  $<HTMLSelectElement>('provider').value = p;
  $<HTMLInputElement>('apiKey').value = settings.apiKeys[p];
  $<HTMLInputElement>('model').value = settings.models[p];
  $<HTMLInputElement>('baseUrl').value = settings.compatibleBaseUrl;
  $('baseUrlRow').hidden = p !== 'compatible';
  $('keyHelp').textContent = KEY_HELP[p];
  $('modelList').replaceChildren();
  setTestOut('Sends one tiny test question.', '');
}

function setTestOut(text: string, cls: '' | 'ok' | 'err') {
  const el = $('testOut');
  el.textContent = text;
  el.className = 'sub ' + cls;
}

function fillMode() {
  for (const b of $('mode').querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.v === settings.mode));
  }
}

function renderSites() {
  const ul = $('sites');
  ul.replaceChildren();
  for (const site of settings.approvedSites) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = site;
    const x = document.createElement('button');
    x.className = 'x';
    x.textContent = 'Remove';
    x.onclick = () => save({ approvedSites: settings.approvedSites.filter((s) => s !== site) }).then(renderSites);
    li.append(span, x);
    ul.append(li);
  }
  if (!settings.approvedSites.length) {
    const li = document.createElement('li');
    li.className = 'muted small';
    li.textContent = settings.allSites ? 'All websites are allowed.' : 'No websites yet. Add one, or use the toolbar icon on the site.';
    ul.append(li);
  }
}

async function renderHistory() {
  const ul = $('history');
  ul.replaceChildren();
  if (!settings.historyEnabled) return;
  const items = await getHistory();
  for (const h of items.slice(0, 20)) {
    const li = document.createElement('li');
    const a = document.createElement('span');
    a.textContent = h.main;
    const q = document.createElement('span');
    q.className = 'q';
    q.textContent = `${new Date(h.at).toLocaleString()} · ${h.input}`;
    li.append(a, q);
    ul.append(li);
  }
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'muted small';
    li.textContent = 'No history yet.';
    ul.append(li);
  }
}

async function renderShortcuts() {
  const names: Record<string, string> = {
    'region-capture': 'Select screen region',
    'analyze-selection': 'Answer highlighted text',
    'analyze-visible': 'Answer question on screen',
    'toggle-explanation': 'Expand / collapse explanation',
    _execute_action: 'Open NANO menu',
  };
  const ul = $('shortcuts');
  ul.replaceChildren();
  const cmds = await chrome.commands.getAll();
  for (const c of cmds) {
    if (!c.name || !names[c.name]) continue;
    if (c.name === '_execute_action' && !c.shortcut) continue;
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = names[c.name];
    const key = document.createElement(c.shortcut ? 'kbd' : 'span');
    key.textContent = c.shortcut || 'Not set';
    if (!c.shortcut) key.className = 'err small';
    li.append(label, key);
    ul.append(li);
  }
  const esc = document.createElement('li');
  esc.innerHTML = '<span>Cancel / dismiss</span><kbd>Esc</kbd>';
  ul.append(esc);
}

/** Local servers need a host permission; ask for it from the click that saves the URL. */
async function ensureOriginPermission(url: string): Promise<boolean> {
  try {
    const origin = new URL(url).origin + '/*';
    if (await chrome.permissions.contains({ origins: [origin] })) return true;
    return await chrome.permissions.request({ origins: [origin] });
  } catch {
    return false;
  }
}

function bind() {
  $<HTMLSelectElement>('provider').onchange = async (e) => {
    await save({ provider: (e.target as HTMLSelectElement).value as ProviderId });
    fillConnection();
  };
  $<HTMLInputElement>('apiKey').onchange = (e) =>
    save({ apiKeys: { ...settings.apiKeys, [settings.provider]: (e.target as HTMLInputElement).value.trim() } });
  $<HTMLInputElement>('model').onchange = (e) =>
    save({ models: { ...settings.models, [settings.provider]: (e.target as HTMLInputElement).value.trim() } });
  $<HTMLInputElement>('baseUrl').onchange = async (e) => {
    const url = (e.target as HTMLInputElement).value.trim().replace(/\/+$/, '');
    await save({ compatibleBaseUrl: url });
  };
  $('showKey').onclick = () => {
    const input = $<HTMLInputElement>('apiKey');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('showKey').textContent = show ? 'Hide' : 'Show';
  };

  $('loadModels').onclick = async () => {
    const btn = $<HTMLButtonElement>('loadModels');
    btn.disabled = true;
    if (settings.provider === 'compatible' && !(await ensureOriginPermission(settings.compatibleBaseUrl))) {
      setTestOut('Permission to reach the local server was not granted.', 'err');
      btn.disabled = false;
      return;
    }
    const res = await chrome.runtime.sendMessage({ type: 'nano:list-models', provider: settings.provider });
    btn.disabled = false;
    if (!res?.ok) return setTestOut(res?.message ?? 'Could not load models.', 'err');
    const list = $('modelList');
    list.replaceChildren(...res.models.map((m: string) => Object.assign(document.createElement('option'), { value: m })));
    setTestOut(`${res.models.length} models found · click the model box to choose.`, 'ok');
  };

  $('test').onclick = async () => {
    const btn = $<HTMLButtonElement>('test');
    btn.disabled = true;
    setTestOut('Testing…', '');
    if (settings.provider === 'compatible' && !(await ensureOriginPermission(settings.compatibleBaseUrl))) {
      setTestOut('Permission to reach the local server was not granted.', 'err');
      btn.disabled = false;
      return;
    }
    const res = await chrome.runtime.sendMessage({ type: 'nano:test-connection' });
    btn.disabled = false;
    setTestOut(res?.message ?? 'No response from NANO.', res?.ok ? 'ok' : 'err');
  };

  $('mode').onclick = (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset.v as AnswerMode | undefined;
    if (v) save({ mode: v }).then(fillMode);
  };
  const size = $<HTMLInputElement>('textSize');
  size.oninput = () => ($('textSizeOut').textContent = `${size.value} px`);
  size.onchange = () => save({ textSize: Number(size.value) });
  $<HTMLSelectElement>('position').onchange = (e) => save({ position: (e.target as HTMLSelectElement).value as Corner });
  $<HTMLSelectElement>('theme').onchange = async (e) => {
    await save({ theme: (e.target as HTMLSelectElement).value as Theme });
    applyUiTheme(settings.theme);
  };
  $<HTMLSelectElement>('displaySeconds').onchange = (e) =>
    save({ displaySeconds: Number((e.target as HTMLSelectElement).value) });
  $<HTMLSelectElement>('timeoutSeconds').onchange = (e) =>
    save({ timeoutSeconds: Number((e.target as HTMLSelectElement).value) });

  $<HTMLInputElement>('allSites').onchange = (e) =>
    save({ allSites: (e.target as HTMLInputElement).checked }).then(renderSites);
  const addSite = async () => {
    const input = $<HTMLInputElement>('newSite');
    const host = normaliseHost(input.value);
    if (!host) return;
    if (!settings.approvedSites.includes(host)) await save({ approvedSites: [...settings.approvedSites, host].sort() });
    input.value = '';
    renderSites();
  };
  $('addSite').onclick = addSite;
  $<HTMLInputElement>('newSite').onkeydown = (e) => {
    if (e.key === 'Enter') addSite();
  };

  $('openShortcuts').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });

  $<HTMLInputElement>('historyEnabled').onchange = (e) =>
    save({ historyEnabled: (e.target as HTMLInputElement).checked }).then(renderHistory);
  $('clearHistory').onclick = async () => {
    await clearHistory();
    renderHistory();
  };
}

async function init() {
  settings = await getSettings();
  applyUiTheme(settings.theme);
  fillConnection();
  fillMode();
  $<HTMLInputElement>('textSize').value = String(settings.textSize);
  $('textSizeOut').textContent = `${settings.textSize} px`;
  $<HTMLSelectElement>('position').value = settings.position;
  $<HTMLSelectElement>('theme').value = settings.theme;
  $<HTMLSelectElement>('displaySeconds').value = String(settings.displaySeconds);
  $<HTMLSelectElement>('timeoutSeconds').value = String(settings.timeoutSeconds);
  $<HTMLInputElement>('allSites').checked = settings.allSites;
  $<HTMLInputElement>('historyEnabled').checked = settings.historyEnabled;
  renderSites();
  renderHistory();
  renderShortcuts();
  bind();
}

init();
