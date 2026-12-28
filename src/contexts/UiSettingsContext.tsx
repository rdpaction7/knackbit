import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'motion/react';

export type UiTheme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'skillswap_ui_theme';
const LOW_ANIM_STORAGE_KEY = 'skillswap_low_animations';
const LEGACY_KEYS_TO_REMOVE = [
  'skillswap_last_glass_theme',
  'skillswap_reduce_transparency',
  'knackbit_ui_theme',
  'knackbit_last_glass_theme',
  'knackbit_reduce_transparency',
];

interface UiSettingsContextValue {
  theme: UiTheme;
  isDark: boolean;
  lowAnimations: boolean;
  setTheme: (theme: UiTheme) => void;
  toggleTheme: () => void;
  setLowAnimations: (enabled: boolean) => void;
  toggleLowAnimations: () => void;
}

const UiSettingsContext = createContext<UiSettingsContextValue | null>(null);

function readInitialTheme(): UiTheme {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'glass-dark') {
      return 'dark';
    }
    if (saved === 'light' || saved === 'classic' || saved === 'glass-light') {
      return 'light';
    }
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

function readInitialLowAnimations(): boolean {
  try {
    return window.localStorage.getItem(LOW_ANIM_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function UiSettingsProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<UiTheme>(readInitialTheme);
  const [lowAnimations, setLowAnimationsState] = useState<boolean>(readInitialLowAnimations);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', theme === 'dark' ? '#071311' : '#004D40');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
      for (const key of LEGACY_KEYS_TO_REMOVE) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.lowMotion = lowAnimations ? 'true' : 'false';
    try {
      window.localStorage.setItem(LOW_ANIM_STORAGE_KEY, String(lowAnimations));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [lowAnimations]);

  const setTheme = useCallback((next: UiTheme) => setThemeState(next), []);
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark')),
    []
  );
  const setLowAnimations = useCallback((enabled: boolean) => setLowAnimationsState(enabled), []);
  const toggleLowAnimations = useCallback(() => setLowAnimationsState((prev) => !prev), []);

  const value = useMemo<UiSettingsContextValue>(
    () => ({
      theme,
      isDark: theme === 'dark',
      lowAnimations,
      setTheme,
      toggleTheme,
      setLowAnimations,
      toggleLowAnimations,
    }),
    [theme, lowAnimations, setTheme, toggleTheme, setLowAnimations, toggleLowAnimations]
  );

  return (
    <UiSettingsContext.Provider value={value}>
      <MotionConfig reducedMotion={lowAnimations ? 'always' : 'user'}>
        {children}
      </MotionConfig>
    </UiSettingsContext.Provider>
  );
}

export function useUiSettings() {
  const ctx = useContext(UiSettingsContext);
  if (!ctx) {
    throw new Error('useUiSettings must be used inside UiSettingsProvider');
  }
  return ctx;
}
