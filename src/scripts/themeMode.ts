export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'habibdev_theme';
export const THEME_CHANGE_EVENT = 'theme-mode-change';

export interface ThemeModeChangeDetail {
  theme: ThemeMode;
}

let activeTheme: ThemeMode | null = null;

function isValidThemeMode(value: string | null | undefined): value is ThemeMode {
  return value === 'light' || value === 'dark';
}

function readStoredThemeMode(): ThemeMode | null {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidThemeMode(stored) ? stored : null;
  } catch {
    return null;
  }
}

function writeStoredThemeMode(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage restrictions (e.g., private browsing)
  }
}

function syncMetaThemeColor(theme: ThemeMode): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#070a1c' : '#2b2da8');
  }
}

export function resolveInitialTheme(): ThemeMode {
  const stored = readStoredThemeMode();
  return stored ?? 'light';
}

export function getThemeMode(): ThemeMode {
  if (activeTheme !== null) {
    return activeTheme;
  }

  const domTheme = document.documentElement.dataset.theme;
  if (isValidThemeMode(domTheme)) {
    activeTheme = domTheme;
    return activeTheme;
  }

  activeTheme = resolveInitialTheme();
  return activeTheme;
}

export function syncThemeAttribute(): ThemeMode {
  const theme = getThemeMode();
  if (document.documentElement.dataset.theme !== theme) {
    document.documentElement.dataset.theme = theme;
  }
  syncMetaThemeColor(theme);
  return theme;
}

export function syncThemeToggleButtons(): void {
  const theme = getThemeMode();
  const isDark = theme === 'dark';
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]');
  for (const btn of buttons) {
    btn.dataset.theme = theme;
    btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    btn.setAttribute(
      'aria-label',
      isDark ? 'Switch to Light Ice-Silver Theme' : 'Switch to Dark Midnight Persona Theme'
    );
    btn.setAttribute('title', isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme');
  }
}

export function setThemeMode(theme: ThemeMode, persist = true): ThemeMode {
  const domTheme = document.documentElement.dataset.theme;
  const previous = activeTheme ?? (isValidThemeMode(domTheme) ? domTheme : null);
  activeTheme = theme;
  document.documentElement.dataset.theme = theme;
  syncMetaThemeColor(theme);

  if (persist) {
    writeStoredThemeMode(theme);
  }

  syncThemeToggleButtons();

  if (previous !== theme) {
    window.dispatchEvent(
      new CustomEvent<ThemeModeChangeDetail>(THEME_CHANGE_EVENT, {
        detail: { theme },
      })
    );
  }

  return theme;
}

export function toggleThemeMode(): ThemeMode {
  const next: ThemeMode = getThemeMode() === 'dark' ? 'light' : 'dark';
  return setThemeMode(next, true);
}
