import type { RegionRect } from './types';

export interface CropBox {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  outW: number;
  outH: number;
}

/** Longest edge sent to the model. Big enough for small print, small enough to upload fast. */
export const MAX_EDGE = 1600;
export const MIN_SELECTION_PX = 8;

/**
 * Map a selection in CSS pixels (viewport coordinates) to pixels in the captured bitmap.
 * Using bitmap/viewport ratios handles devicePixelRatio and browser zoom together,
 * because captureVisibleTab returns the viewport at device resolution.
 */
export function computeCrop(
  rect: RegionRect,
  viewportWidth: number,
  viewportHeight: number,
  bitmapWidth: number,
  bitmapHeight: number,
): CropBox | null {
  if (viewportWidth <= 0 || viewportHeight <= 0) return null;
  const scaleX = bitmapWidth / viewportWidth;
  const scaleY = bitmapHeight / viewportHeight;

  const x0 = Math.max(0, Math.floor(rect.x * scaleX));
  const y0 = Math.max(0, Math.floor(rect.y * scaleY));
  const x1 = Math.min(bitmapWidth, Math.ceil((rect.x + rect.width) * scaleX));
  const y1 = Math.min(bitmapHeight, Math.ceil((rect.y + rect.height) * scaleY));
  const sw = x1 - x0;
  const sh = y1 - y0;
  if (sw < MIN_SELECTION_PX || sh < MIN_SELECTION_PX) return null;

  const shrink = Math.min(1, MAX_EDGE / Math.max(sw, sh));
  return {
    sx: x0,
    sy: y0,
    sw,
    sh,
    outW: Math.max(1, Math.round(sw * shrink)),
    outH: Math.max(1, Math.round(sh * shrink)),
  };
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Capture the visible tab and return only the selected region.
 * The full screenshot exists only in memory for the duration of this call.
 */
export async function captureRegion(
  windowId: number,
  rect: RegionRect,
  viewportWidth: number,
  viewportHeight: number,
): Promise<{ mime: string; base64: string }> {
  let dataUrl: string;
  try {
    dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  } catch (err) {
    // Chrome allows ~2 captures per second; wait once and retry instead of failing.
    if (!/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND/.test(String(err))) throw err;
    await new Promise((r) => setTimeout(r, 600));
    dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  }
  const full = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(full);
  try {
    const box = computeCrop(rect, viewportWidth, viewportHeight, bitmap.width, bitmap.height);
    if (!box) throw new Error('Selection too small');
    const canvas = new OffscreenCanvas(box.outW, box.outH);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, box.sx, box.sy, box.sw, box.sh, 0, 0, box.outW, box.outH);
    // PNG keeps small text crisp; switch to JPEG only for very large regions to keep uploads small.
    const large = box.outW * box.outH > 1_200_000;
    const mime = large ? 'image/jpeg' : 'image/png';
    const out = await canvas.convertToBlob(large ? { type: mime, quality: 0.9 } : { type: mime });
    return { mime, base64: await blobToBase64(out) };
  } finally {
    bitmap.close();
  }
}
