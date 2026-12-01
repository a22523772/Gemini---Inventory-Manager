import { useState, useEffect, useCallback } from 'react';

export type AppTheme = 'dark' | 'light';

const THEME_STORAGE_KEY = 'app_theme';

export function getStoredTheme(): AppTheme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'dark';
}

export function applyThemeToDom(theme: AppTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.style.colorScheme = theme;
}

export function initTheme(): AppTheme {
  const theme = getStoredTheme();
  applyThemeToDom(theme);
  return theme;
}

const listeners = new Set<(theme: AppTheme) => void>();

export function setAppTheme(theme: AppTheme) {
  applyThemeToDom(theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage write errors
  }
  listeners.forEach(fn => fn(theme));
}

export function useTheme() {
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());

  useEffect(() => {
    applyThemeToDom(theme);
    const handler = (next: AppTheme) => setTheme(next);
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  }, [theme]);

  const toggleTheme = useCallback(() => {
    const next: AppTheme = theme === 'dark' ? 'light' : 'dark';
    setAppTheme(next);
  }, [theme]);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme: setAppTheme,
    toggleTheme
  };
}
