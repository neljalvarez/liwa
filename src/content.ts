/*
 * NANO content script. Injected on demand (activeTab) only after the user presses a shortcut.
 * Owns: region selection overlay and the corner result text. Everything lives in a closed
 * shadow root so page CSS can't touch it and it can't break the page.
 */
import { getSettings, mergeSettings } from './settings';
import type { RenderedResult, Settings, ToBackground, ToContent } from './types';

const TEARDOWN_EVENT = 'nano-teardown';
// If an older copy is still attached (e.g. after the extension was reloaded), remove it first.
document.dispatchEvent(new CustomEvent(TEARDOWN_EVENT));

const CSS = `
:host { all: initial; }
.result {
  position: fixed;
  max-width: min(380px, 60vw);
  pointer-events: none;
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: 0.01em;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: none;
  display: none;
}
.result.show { display: block; }
.result.left { text-align: left; }
.result.right { text-align: right; }
.detail { display: none; margin-top: 4px; font-weight: 400; opacity: 0.9; max-height: 40vh; overflow: hidden; }
.result.expanded .detail { display: block; }
.muted { opacity: 0.6; font-weight: 500; }
.overlay {
  position: fixed; inset: 0; cursor: crosshair; background: transparent; pointer-events: auto;
}
.box {
  position: fixed; pointer-events: none; display: none;
  border: 1px solid rgba(20, 20, 20, 0.85);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.85);
}
`;

interface Palette {
  color: string;
  shadow: string;
  error: string;
}
const DARK_TEXT: Palette = {
  color: '#1d1d1f',
  shadow: '0 0 2px #fff, 0 0 3px #fff, 0 0 6px rgba(255,255,255,0.95), 0 0 10px rgba(255,255,255,0.8)',
  error: '#a1261c',
};
const LIGHT_TEXT: Palette = {
  color: '#f5f5f7',
  shadow: '0 0 2px #000, 0 0 3px #000, 0 0 6px rgba(0,0,0,0.95), 0 0 10px rgba(0,0,0,0.75)',
  error: '#ff9e94',
};

let settings: Settings = mergeSettings(undefined);
const ready = getSettings().then((s) => (settings = s));

const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
  if (area === 'local' && changes.settings) settings = mergeSettings(changes.settings.newValue as Partial<Settings> | undefined);
};
chrome.storage.onChanged.addListener(onStorage);

// ---------- DOM ----------

const host = document.createElement('nano-ui');
host.style.cssText =
  'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; pointer-events: none;';
const root = host.attachShadow({ mode: 'closed' });
const style = document.createElement('style');
style.textContent = CSS;
const resultEl = document.createElement('div');
resultEl.className = 'result';
resultEl.setAttribute('role', 'status');
resultEl.setAttribute('aria-live', 'polite');
const mainEl = document.createElement('div');
const detailEl = document.createElement('div');
detailEl.className = 'detail';
resultEl.append(mainEl, detailEl);
root.append(style, resultEl);

function mount() {
  if (!host.isConnected) document.documentElement.appendChild(host);
}

// ---------- colours ----------

function parseRgb(value: string): [number, number, number, number] | null {
  const m = value.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) return null;
  return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
}

function luminance([r, g, b]: [number, number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Background luminance of the page behind a point, ignoring NANO itself. */
function backgroundLuminanceAt(x: number, y: number): number {
  const stack = document.elementsFromPoint(x, y).filter((el) => el !== host);
  for (const el of stack) {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const rgb = parseRgb(getComputedStyle(e).backgroundColor);
      if (rgb && rgb[3] > 0.5) return luminance(rgb);
    }
  }
  const rgb = parseRgb(getComputedStyle(document.documentElement).backgroundColor);
  return rgb && rgb[3] > 0.5 ? luminance(rgb) : 1; // browsers default to a white canvas
}

function pickPalette(x: number, y: number): Palette {
  switch (settings.theme) {
    case 'light':
      return DARK_TEXT;
    case 'dark':
      return LIGHT_TEXT;
    case 'system':
      return matchMedia('(prefers-color-scheme: dark)').matches ? LIGHT_TEXT : DARK_TEXT;
    default:
      return backgroundLuminanceAt(x, y) > 0.4 ? DARK_TEXT : LIGHT_TEXT;
  }
}

// ---------- result text ----------

const MARGIN = 14;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let current: RenderedResult | null = null;

function placeResult() {
  const pos = settings.position;
  const top = pos.startsWith('top');
  const left = pos.endsWith('left');
  resultEl.style.top = top ? `${MARGIN}px` : '';
  resultEl.style.bottom = top ? '' : `${MARGIN}px`;
  resultEl.style.left = left ? `${MARGIN}px` : '';
  resultEl.style.right = left ? '' : `${MARGIN + 4}px`;
  resultEl.classList.toggle('left', left);
  resultEl.classList.toggle('right', !left);
  resultEl.style.fontSize = `${Math.min(20, Math.max(10, settings.textSize))}px`;

  const sx = left ? MARGIN + 30 : window.innerWidth - MARGIN - 30;
  const sy = top ? MARGIN + 8 : window.innerHeight - MARGIN - 8;
  return { sx, sy };
}

function render(text: string, detail: string, tone: RenderedResult['tone'] | 'status', expanded: boolean) {
  mount();
  const { sx, sy } = placeResult();
  const palette = pickPalette(sx, sy);
  resultEl.style.color = tone === 'error' ? palette.error : palette.color;
  resultEl.style.textShadow = palette.shadow;
  mainEl.textContent = text;
  mainEl.className = tone === 'status' || tone === 'muted' ? 'muted' : '';
  detailEl.textContent = detail;
  resultEl.classList.toggle('expanded', expanded && detail !== '');
  resultEl.classList.add('show');
}

function scheduleHide() {
  clearTimeout(hideTimer);
  if (!current || current.expanded) return;
  const seconds = current.tone === 'muted' ? Math.max(4, settings.displaySeconds) : settings.displaySeconds;
  if (seconds > 0) hideTimer = setTimeout(hide, seconds * 1000);
}

function showStatus(text: string) {
  clearTimeout(hideTimer);
  current = null;
  render(text, '', 'status', false);
}

function showResult(result: RenderedResult) {
  current = { ...result };
  render(result.main, result.detail, result.tone, result.expanded);
  scheduleHide();
}

function toggleExpand() {
  if (!current || !current.detail) return;
  current.expanded = !current.expanded;
  resultEl.classList.toggle('expanded', current.expanded);
  scheduleHide();
}

function hide() {
  clearTimeout(hideTimer);
  current = null;
  resultEl.classList.remove('show', 'expanded');
}

function isVisible() {
  return resultEl.classList.contains('show');
}

// ---------- region selection ----------

let overlay: HTMLDivElement | null = null;
let box: HTMLDivElement | null = null;

function startRegion() {
  if (overlay) return;
  mount();
  hide();
  overlay = document.createElement('div');
  overlay.className = 'overlay';
  box = document.createElement('div');
  box.className = 'box';
  root.append(overlay, box);
  render('Select a region · Esc to cancel', '', 'status', false);

  let start: { x: number; y: number } | null = null;
  let rect = { x: 0, y: 0, width: 0, height: 0 };

  overlay.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) {
      endRegion();
      return;
    }
    e.preventDefault();
    overlay!.setPointerCapture(e.pointerId);
    start = { x: e.clientX, y: e.clientY };
    rect = { x: start.x, y: start.y, width: 0, height: 0 };
  });

  overlay.addEventListener('pointermove', (e) => {
    if (!start || !box) return;
    e.preventDefault();
    const x = Math.max(0, Math.min(e.clientX, window.innerWidth));
    const y = Math.max(0, Math.min(e.clientY, window.innerHeight));
    rect = {
      x: Math.min(start.x, x),
      y: Math.min(start.y, y),
      width: Math.abs(x - start.x),
      height: Math.abs(y - start.y),
    };
    box.style.display = 'block';
    box.style.left = `${rect.x}px`;
    box.style.top = `${rect.y}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
  });

  overlay.addEventListener('pointerup', (e) => {
    if (!start) return;
    e.preventDefault();
    const selected = { ...rect };
    endRegion();
    if (selected.width < 4 || selected.height < 4) return;
    // Let the border and hint disappear from the screen before the screenshot is taken.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        setTimeout(() => {
          const msg: ToBackground = {
            type: 'nano:region-selected',
            rect: selected,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
          };
          chrome.runtime.sendMessage(msg).catch(() => showResult(errorReload()));
        }, 30),
      ),
    );
  });

  overlay.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    endRegion();
  });
}

function endRegion() {
  overlay?.remove();
  box?.remove();
  overlay = null;
  box = null;
  hide();
}

function errorReload(): RenderedResult {
  return { main: 'NANO was updated · reload this page', detail: '', tone: 'error', expanded: false };
}

// ---------- keyboard ----------

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    if (overlay) {
      e.preventDefault();
      e.stopPropagation();
      endRegion();
      return;
    }
    if (isVisible()) {
      hide();
      chrome.runtime.sendMessage({ type: 'nano:cancel' } satisfies ToBackground).catch(() => {});
    }
    return;
  }
  // Alt+E also toggles while an answer is showing (Chrome reserves Alt+E for its menu on Windows/Linux,
  // so the registered command is Alt+Shift+E; this covers pages where the plain key reaches us).
  if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyE' && current?.detail && isVisible()) {
    e.preventDefault();
    toggleExpand();
  }
}
window.addEventListener('keydown', onKeyDown, true);

// ---------- messaging ----------

const onMessage = (msg: ToContent, _sender: chrome.runtime.MessageSender, sendResponse: (r: unknown) => void) => {
  void ready.then(() => {
    switch (msg?.type) {
      case 'nano:start-region':
        startRegion();
        break;
      case 'nano:status':
        showStatus(msg.text);
        break;
      case 'nano:result':
        showResult(msg.result);
        break;
      case 'nano:toggle-expand':
        toggleExpand();
        break;
      case 'nano:hide':
        hide();
        break;
    }
    sendResponse(true);
  });
  return true;
};
chrome.runtime.onMessage.addListener(onMessage);

document.addEventListener(
  TEARDOWN_EVENT,
  () => {
    try {
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.onChanged.removeListener(onStorage);
    } catch {
      /* extension context already gone */
    }
    window.removeEventListener('keydown', onKeyDown, true);
    host.remove();
  },
  { once: true },
);
