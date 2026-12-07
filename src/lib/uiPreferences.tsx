import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

export type FontPresetId = 'ibm_plex' | 'cairo' | 'tajawal' | 'amiri';

export interface FontPresetOption {
  id: FontPresetId;
  labelAr: string;
  subtitleAr: string;
  sampleAr: string;
  cssFamily: string;
}

export const THEME_STORAGE_KEY = 'yla_theme_mode';
export const FONT_STORAGE_KEY = 'yla_font_preset';

export const FONT_PRESET_OPTIONS: FontPresetOption[] = [
  {
    id: 'ibm_plex',
    labelAr: 'IBM العربي (الافتراضي)',
    subtitleAr: 'متوازن ومقروء للشاشات والجداول القانونية',
    sampleAr: 'بسم الله الرحمن الرحيم — صحيفة دعوى',
    cssFamily: "'IBM Plex Sans Arabic', 'Cairo', system-ui, sans-serif",
  },
  {
    id: 'cairo',
    labelAr: 'خط القاهرة (Cairo)',
    subtitleAr: 'حديث وواضح للعناوين ولوحات المتابعة',
    sampleAr: 'بسم الله الرحمن الرحيم — صحيفة دعوى',
    cssFamily: "'Cairo', 'IBM Plex Sans Arabic', system-ui, sans-serif",
  },
  {
    id: 'tajawal',
    labelAr: 'خط تجول (Tajawal)',
    subtitleAr: 'ناعم وهندسي مريح للقراءة الطويلة',
    sampleAr: 'بسم الله الرحمن الرحيم — صحيفة دعوى',
    cssFamily: "'Tajawal', 'IBM Plex Sans Arabic', system-ui, sans-serif",
  },
  {
    id: 'amiri',
    labelAr: 'الخط الأميري القضائي (Amiri)',
    subtitleAr: 'طابع نسخي رسمي ملائم للعرائض والأحكام',
    sampleAr: 'بسم الله الرحمن الرحيم — صحيفة دعوى',
    cssFamily: "'Amiri', 'Cairo', serif",
  },
];

export function isValidFontPreset(value: unknown): value is FontPresetId {
  return value === 'ibm_plex' || value === 'cairo' || value === 'tajawal' || value === 'amiri';
}

export function resolveInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function resolveInitialFontPreset(): FontPresetId {
  try {
    const saved = localStorage.getItem(FONT_STORAGE_KEY);
    if (isValidFontPreset(saved)) {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'ibm_plex';
}

interface UiPreferencesContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  fontPreset: FontPresetId;
  setFontPreset: (preset: FontPresetId) => void;
}

const UiPreferencesContext = createContext<UiPreferencesContextValue>({
  theme: 'light',
  isDark: false,
  setTheme: () => {},
  toggleTheme: () => {},
  fontPreset: 'ibm_plex',
  setFontPreset: () => {},
});

export const UiPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(resolveInitialTheme);
  const [fontPreset, setFontPresetState] = useState<FontPresetId>(resolveInitialFontPreset);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.font = fontPreset;
    try {
      localStorage.setItem(FONT_STORAGE_KEY, fontPreset);
    } catch {
      // ignore
    }
  }, [fontPreset]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setFontPreset = useCallback((preset: FontPresetId) => {
    setFontPresetState(preset);
  }, []);

  const value = useMemo(
    () => ({
      theme,
      isDark: theme === 'dark',
      setTheme,
      toggleTheme,
      fontPreset,
      setFontPreset,
    }),
    [fontPreset, setFontPreset, setTheme, theme, toggleTheme]
  );

  return (
    <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>
  );
};

export function useUiPreferences(): UiPreferencesContextValue {
  return useContext(UiPreferencesContext);
}
