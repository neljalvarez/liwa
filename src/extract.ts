/*
 * Functions injected with chrome.scripting.executeScript({ func }).
 * They are serialised, so they must be fully self-contained (no imports, no outer variables).
 */

/** Return the user's highlighted text in this frame, including selections inside inputs/textareas. */
export function readSelectionInPage(): string {
  const active = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
  if (
    active &&
    (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && /^(text|search)$/i.test(active.type))) &&
    typeof active.selectionStart === 'number' &&
    active.selectionEnd !== active.selectionStart
  ) {
    return active.value.slice(active.selectionStart ?? 0, active.selectionEnd ?? 0);
  }
  return window.getSelection()?.toString() ?? '';
}

/**
 * Return text that is currently visible in the viewport, in reading order.
 * Used by Alt+Q. Capped so unrelated page content is not sent.
 */
export function readVisibleTextInPage(maxChars: number): string {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'IFRAME', 'NAV', 'FOOTER']);
  const blocks: string[] = [];
  let current = '';
  let lastBlock: Element | null = null;
  let total = 0;

  const blockOf = (el: Element): Element => {
    let e: Element | null = el;
    while (e && e !== document.body) {
      const d = getComputedStyle(e).display;
      if (d !== 'inline' && d !== 'inline-block' && d !== 'contents') return e;
      e = e.parentElement;
    }
    return document.body;
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || !node.textContent || !node.textContent.trim()) return NodeFilter.FILTER_REJECT;
      for (let e: Element | null = parent; e; e = e.parentElement) {
        if (skip.has(e.tagName.toUpperCase()) || e.getAttribute('aria-hidden') === 'true') return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const range = document.createRange();
  for (let n = walker.nextNode(); n && total < maxChars; n = walker.nextNode()) {
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
    const style = getComputedStyle(n.parentElement!);
    if (style.visibility === 'hidden' || Number(style.opacity) === 0) continue;

    const block = blockOf(n.parentElement!);
    const text = n.textContent!.replace(/\s+/g, ' ').trim();
    if (block !== lastBlock && current) {
      blocks.push(current.trim());
      current = '';
    }
    lastBlock = block;
    current += (current ? ' ' : '') + text;
    total += text.length + 1;
  }
  if (current) blocks.push(current.trim());
  return blocks.join('\n').slice(0, maxChars);
}
