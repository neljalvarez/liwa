import type { HistoryEntry, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  provider: 'gemini',
  models: {
    gemini: 'gemini-flash-latest',
    anthropic: 'claude-haiku-5-5',
    openai: 'gpt-5-mini',
    compatible: '',
  },
  apiKeys: { gemini: '', anthropic: '', openai: '', compatible: '' },
  compatibleBaseUrl: 'http://localhost:11434/v1',
  mode: 'quick',
  textSize: 13,
  position: 'bottom-right',
  theme: 'auto',
  displaySeconds: 0,
  timeoutSeconds: 45,
  historyEnabled: false,
  allSites: false,
  approvedSites: [],
};

const SETTINGS_KEY = 'settings';
const HISTORY_KEY = 'history';
const HISTORY_LIMIT = 50;

/** Merge stored values over defaults so new settings fields always exist. */
export function mergeSettings(stored: Partial<Settings> | undefined): Settings {
  const s = stored ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    models: { ...DEFAULT_SETTINGS.models, ...(s.models ?? {}) },
    apiKeys: { ...DEFAULT_SETTINGS.apiKeys, ...(s.apiKeys ?? {}) },
    approvedSites: Array.isArray(s.approvedSites) ? s.approvedSites : [],
  };
}

export async function getSettings(): Promise<Settings> {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  return mergeSettings(data[SETTINGS_KEY] as Partial<Settings> | undefined);
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = mergeSettings({ ...(await getSettings()), ...patch });
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

/** Normalise "https://www.Example.com/path" or "example.com" to "example.com". */
export function normaliseHost(input: string): string {
  let v = input.trim().toLowerCase();
  if (!v) return '';
  try {
    if (!/^[a-z]+:\/\//.test(v)) v = 'https://' + v;
    return new URL(v).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isSiteApproved(settings: Settings, url: string | undefined): boolean {
  if (!url) return false;
  if (settings.allSites) return true;
  const host = normaliseHost(url);
  if (!host) return false;
  return settings.approvedSites.some((site) => host === site || host.endsWith('.' + site));
}

/** Pages where Chrome does not allow extensions to run scripts. */
export function isRestrictedUrl(url: string | undefined): boolean {
  if (!url) return true;
  if (/^(chrome|edge|brave|opera|vivaldi|about|chrome-extension|chrome-search|devtools|view-source|data|javascript):/i.test(url)) {
    return true;
  }
  return /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i.test(url);
}

export async function getHistory(): Promise<HistoryEntry[]> {
  const data = await chrome.storage.local.get(HISTORY_KEY);
  return (data[HISTORY_KEY] as HistoryEntry[] | undefined) ?? [];
}

export async function addHistory(entry: HistoryEntry): Promise<void> {
  const list = await getHistory();
  list.unshift(entry);
  await chrome.storage.local.set({ [HISTORY_KEY]: list.slice(0, HISTORY_LIMIT) });
}

export async function clearHistory(): Promise<void> {
  await chrome.storage.local.remove(HISTORY_KEY);
}
