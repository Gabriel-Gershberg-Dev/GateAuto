export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'gateauto.theme';
const dark = matchMedia('(prefers-color-scheme: dark)');

export function themeChoice(): ThemeChoice {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function applyTheme() {
  const c = themeChoice();
  const theme = c === 'system' ? (dark.matches ? 'dark' : 'light') : c;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#050808' : '#EEF3F1');
}

export function setTheme(c: ThemeChoice) {
  if (c === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, c);
  applyTheme();
}

dark.addEventListener('change', applyTheme);
