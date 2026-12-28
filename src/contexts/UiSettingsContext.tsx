import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'motion/react';

export type UiTheme = 'classic';

const LOW_ANIM_STORAGE_KEY = 'skillswap_low_animations';
const LEGACY_THEME_STORAGE_KEYS = [
  'skillswap_ui_theme',
  'skillswap_last_glass_theme',
  'skillswap_reduce_transparency',
  'knackbit_ui_theme',
  'knackbit_last_glass_theme',
  'knackbit_reduce_transparency',
];

interface UiSettingsContextValue {
  theme: UiTheme;
  isClassicUi: true;
  isLiquidGlass: false;
  isDarkGlass: false;
  reduceTransparency: false;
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

function readInitialLowAnimations(): boolean {
  try {
    return window.localStorage.getItem(LOW_ANIM_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function UiSettingsProvider({ children }: { children: React.ReactNode }) {
  const [lowAnimations, setLowAnimationsState] = useState<boolean>(readInitialLowAnimations);

  useEffect(() => {
    document.documentElement.dataset.theme = 'classic';
    document.documentElement.dataset.reduceTransparency = 'false';
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', '#004D40');
    }
    try {
      for (const key of LEGACY_THEME_STORAGE_KEYS) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.lowMotion = lowAnimations ? 'true' : 'false';
    try {
      window.localStorage.setItem(LOW_ANIM_STORAGE_KEY, String(lowAnimations));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [lowAnimations]);

  const noop = useCallback(() => {}, []);
  const setLowAnimations = useCallback((enabled: boolean) => setLowAnimationsState(enabled), []);
  const toggleLowAnimations = useCallback(() => setLowAnimationsState((prev) => !prev), []);

  const value = useMemo<UiSettingsContextValue>(
    () => ({
      theme: 'classic',
      isClassicUi: true,
      isLiquidGlass: false,
      isDarkGlass: false,
      reduceTransparency: false,
      lowAnimations,
      setTheme: noop,
      toggleClassicUi: noop,
      toggleTheme: noop,
      setReduceTransparency: noop,
      toggleReduceTransparency: noop,
      setLowAnimations,
      toggleLowAnimations,
    }),
    [lowAnimations, noop, setLowAnimations, toggleLowAnimations]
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
