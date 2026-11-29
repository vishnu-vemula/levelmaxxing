export type Theme = 'system' | 'light' | 'dark';
const key = 'levelmaxing-theme';
export function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(key);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* CSS follows system */ }
  return 'system';
}
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(key, theme); } catch { /* optional preference */ }
}
