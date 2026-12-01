import type { Theme } from '../types';

/** Apply the extension UI theme (settings page and popup). */
export function applyUiTheme(theme: Theme) {
  const dark =
    theme === 'dark' || ((theme === 'system' || theme === 'auto') && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
