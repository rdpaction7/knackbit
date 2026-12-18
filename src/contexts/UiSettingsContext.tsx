import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'motion/react';

export type UiTheme = 'classic' | 'glass-light' | 'glass-dark';

const THEME_STORAGE_KEY = 'skillswap_ui_theme';
const LAST_GLASS_STORAGE_KEY = 'skillswap_last_glass_theme';
const LOW_ANIM_STORAGE_KEY = 'skillswap_low_animations';
const REDUCE_TRANSPARENCY_STORAGE_KEY = 'skillswap_reduce_transparency';
const LEGACY_THEME_STORAGE_KEY = 'knackbit_ui_theme';
const LEGACY_LAST_GLASS_STORAGE_KEY = 'knackbit_last_glass_theme';
const LEGACY_REDUCE_TRANSPARENCY_STORAGE_KEY = 'knackbit_reduce_transparency';

interface UiSettingsContextValue {
  theme: UiTheme;
  isClassicUi: boolean;
  isLiquidGlass: boolean;
  isDarkGlass: boolean;
  /** @deprecated Kept for compatibility; mirrors isDarkGlass */
  isCyberpunk: boolean;
  reduceTransparency: boolean;
  lowAnimations: boolean;
  setTheme: (theme: UiTheme) => void;
  toggleClassicUi: () => void;
  toggleTheme: () => void;
  setReduceTransparency: (enabled: boolean) => void;
  toggleReduceTransparency: () => void;
  setLowAnimations: (enabled: boolean) => void;
  toggleLowAnimations: () => void;
}

const UiSettingsContext = createContext<UiSettingsContextValue | null>(null);

function normalizeStoredTheme(raw: string | null): UiTheme {
  if (raw === 'glass-dark') {
    return 'glass-dark';
  }
  if (raw === 'glass-light') {
    return 'glass-light';
  }
  return 'classic';
}

function readInitialTheme(): UiTheme {
  try {
    return normalizeStoredTheme(
      window.localStorage.getItem(THEME_STORAGE_KEY) ||
        window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY)
    );
  } catch {
    return 'classic';
  }
}

function readLastGlassTheme(): 'glass-light' | 'glass-dark' {
  try {
    const raw =
      window.localStorage.getItem(LAST_GLASS_STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_LAST_GLASS_STORAGE_KEY);
    return raw === 'glass-dark' ? 'glass-dark' : 'glass-light';
  } catch {
    return 'glass-light';
  }
}

function readInitialLowAnimations(): boolean {
  try {
    return window.localStorage.getItem(LOW_ANIM_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readInitialReduceTransparency(): boolean {
  try {
    const val =
      window.localStorage.getItem(REDUCE_TRANSPARENCY_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_REDUCE_TRANSPARENCY_STORAGE_KEY);
    return val === 'true';
  } catch {
    return false;
  }
}

export function UiSettingsProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<UiTheme>(readInitialTheme);
  const [lastGlassTheme, setLastGlassTheme] = useState<'glass-light' | 'glass-dark'>(
    readLastGlassTheme
  );
  const [lowAnimations, setLowAnimationsState] = useState<boolean>(readInitialLowAnimations);
  const [reduceTransparency, setReduceTransparencyState] = useState<boolean>(
    readInitialReduceTransparency
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute(
        'content',
        theme === 'glass-dark' ? '#0A0B0F' : theme === 'glass-light' ? '#EAF0F8' : '#FAF7F2'
      );
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
      if (theme === 'glass-light' || theme === 'glass-dark') {
        window.localStorage.setItem(LAST_GLASS_STORAGE_KEY, theme);
        setLastGlassTheme(theme);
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

  useEffect(() => {
    document.documentElement.dataset.reduceTransparency = reduceTransparency ? 'true' : 'false';
    try {
      window.localStorage.setItem(REDUCE_TRANSPARENCY_STORAGE_KEY, String(reduceTransparency));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [reduceTransparency]);

  const setTheme = useCallback((next: UiTheme) => setThemeState(next), []);
  const toggleClassicUi = useCallback(
    () => setThemeState((prev) => (prev === 'classic' ? lastGlassTheme : 'classic')),
    [lastGlassTheme]
  );
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'glass-dark' ? 'glass-light' : 'glass-dark')),
    []
  );
  const setLowAnimations = useCallback((enabled: boolean) => setLowAnimationsState(enabled), []);
  const toggleLowAnimations = useCallback(() => setLowAnimationsState((prev) => !prev), []);
  const setReduceTransparency = useCallback(
    (enabled: boolean) => setReduceTransparencyState(enabled),
    []
  );
  const toggleReduceTransparency = useCallback(
    () => setReduceTransparencyState((prev) => !prev),
    []
  );

  const value = useMemo<UiSettingsContextValue>(
    () => ({
      theme,
      isClassicUi: theme === 'classic',
      isLiquidGlass: theme !== 'classic',
      isDarkGlass: theme === 'glass-dark',
      isCyberpunk: theme === 'glass-dark',
      reduceTransparency,
      lowAnimations,
      setTheme,
      toggleClassicUi,
      toggleTheme,
      setReduceTransparency,
      toggleReduceTransparency,
      setLowAnimations,
      toggleLowAnimations,
    }),
    [
      theme,
      reduceTransparency,
      lowAnimations,
      setTheme,
      toggleClassicUi,
      toggleTheme,
      setReduceTransparency,
      toggleReduceTransparency,
      setLowAnimations,
      toggleLowAnimations,
    ]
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
