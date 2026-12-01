import { getSettings, isRestrictedUrl, isSiteApproved, normaliseHost, saveSettings } from './settings';
import type { AnswerMode, Settings } from './types';
import { applyUiTheme } from './ui/theme';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const PROVIDER_NAMES = { gemini: 'Gemini', anthropic: 'Anthropic', openai: 'OpenAI', compatible: 'Local model' };

let settings: Settings;

function notice(text: string) {
  const el = $('notice');
  el.textContent = text;
  el.hidden = !text;
}

function fill(host: string, url: string | undefined) {
  $<HTMLInputElement>('all').checked = settings.allSites;
  const site = $<HTMLInputElement>('site');
  site.checked = isSiteApproved(settings, url);
  site.disabled = settings.allSites || !host;
  for (const b of $('mode').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === settings.mode));
  $('provider').textContent = `${PROVIDER_NAMES[settings.provider]} · ${settings.models[settings.provider] || 'no model'}`;

  if (settings.provider !== 'compatible' && !settings.apiKeys[settings.provider]) {
    notice('Add an API key in Settings to start.');
  } else if (isRestrictedUrl(url)) {
    notice("Chrome doesn't let extensions run on this page.");
  } else {
    notice('');
  }
}

async function init() {
  settings = await getSettings();
  applyUiTheme(settings.theme);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url;
  const host = url && !isRestrictedUrl(url) ? normaliseHost(url) : '';
  $('host').textContent = host || '';
  fill(host, url);

  const cmds = await chrome.commands.getAll();
  const key = (name: string) => cmds.find((c) => c.name === name)?.shortcut || 'not set';
  $('keys').innerHTML = '';
  for (const [label, name] of [
    ['Region', 'region-capture'],
    ['Highlighted', 'analyze-selection'],
    ['On screen', 'analyze-visible'],
    ['Explain', 'toggle-explanation'],
  ]) {
    const k = document.createElement('kbd');
    k.textContent = key(name);
    $('keys').append(`${label} `, k, '  ');
  }

  $<HTMLInputElement>('site').onchange = async (e) => {
    if (!host) return;
    const on = (e.target as HTMLInputElement).checked;
    const sites = new Set(settings.approvedSites);
    if (on) sites.add(host);
    else sites.delete(host);
    settings = await saveSettings({ approvedSites: [...sites].sort() });
    fill(host, url);
  };
  $<HTMLInputElement>('all').onchange = async (e) => {
    settings = await saveSettings({ allSites: (e.target as HTMLInputElement).checked });
    fill(host, url);
  };
  $('mode').onclick = async (e) => {
    const v = (e.target as HTMLElement).closest('button')?.dataset.v as AnswerMode | undefined;
    if (!v) return;
    settings = await saveSettings({ mode: v });
    fill(host, url);
  };
  $('region').onclick = async () => {
    if (tab?.id === undefined) return;
    await chrome.runtime.sendMessage({ type: 'nano:popup-start-region', tabId: tab.id });
    window.close();
  };
  $('settings').onclick = (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
    window.close();
  };
}

init();
