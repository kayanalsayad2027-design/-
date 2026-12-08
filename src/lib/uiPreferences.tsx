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
export const WORKSPACE_PREFS_STORAGE_KEY = 'yla_workspace_prefs';

export interface WorkspacePreferences {
  hearingReminderHours: 24 | 48 | 72 | 168;
  appealAlertsEnabled: boolean;
  includeBasmalahByDefault: boolean;
  includeLetterheadOnPrint: boolean;
  autoSaveOfflineDrafts: boolean;
  compactTables: boolean;
  defaultCity: string;
}

export const DEFAULT_WORKSPACE_PREFS: WorkspacePreferences = {
  hearingReminderHours: 48,
  appealAlertsEnabled: true,
  includeBasmalahByDefault: true,
  includeLetterheadOnPrint: true,
  autoSaveOfflineDrafts: true,
  compactTables: false,
  defaultCity: '',
};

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

export function resolveInitialWorkspacePrefs(): WorkspacePreferences {
  try {
    const raw = localStorage.getItem(WORKSPACE_PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
      return {
        hearingReminderHours:
          parsed.hearingReminderHours === 24 ||
          parsed.hearingReminderHours === 48 ||
          parsed.hearingReminderHours === 72 ||
          parsed.hearingReminderHours === 168
            ? parsed.hearingReminderHours
            : 48,
        appealAlertsEnabled:
          typeof parsed.appealAlertsEnabled === 'boolean' ? parsed.appealAlertsEnabled : true,
        includeBasmalahByDefault:
          typeof parsed.includeBasmalahByDefault === 'boolean'
            ? parsed.includeBasmalahByDefault
            : true,
        includeLetterheadOnPrint:
          typeof parsed.includeLetterheadOnPrint === 'boolean'
            ? parsed.includeLetterheadOnPrint
            : true,
        autoSaveOfflineDrafts:
          typeof parsed.autoSaveOfflineDrafts === 'boolean' ? parsed.autoSaveOfflineDrafts : true,
        compactTables: typeof parsed.compactTables === 'boolean' ? parsed.compactTables : false,
        defaultCity: typeof parsed.defaultCity === 'string' ? parsed.defaultCity : '',
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_WORKSPACE_PREFS };
}

interface UiPreferencesContextValue {
  theme: ThemeMode;
  isDark: boolean;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  fontPreset: FontPresetId;
  setFontPreset: (preset: FontPresetId) => void;
  workspacePrefs: WorkspacePreferences;
  updateWorkspacePrefs: (updates: Partial<WorkspacePreferences>) => void;
  resetAllPreferences: () => void;
}

const UiPreferencesContext = createContext<UiPreferencesContextValue>({
  theme: 'light',
  isDark: false,
  setTheme: () => {},
  toggleTheme: () => {},
  fontPreset: 'ibm_plex',
  setFontPreset: () => {},
  workspacePrefs: DEFAULT_WORKSPACE_PREFS,
  updateWorkspacePrefs: () => {},
  resetAllPreferences: () => {},
});

export const UiPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeMode>(resolveInitialTheme);
  const [fontPreset, setFontPresetState] = useState<FontPresetId>(resolveInitialFontPreset);
  const [workspacePrefs, setWorkspacePrefs] = useState<WorkspacePreferences>(
    resolveInitialWorkspacePrefs
  );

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

  useEffect(() => {
    try {
      localStorage.setItem(WORKSPACE_PREFS_STORAGE_KEY, JSON.stringify(workspacePrefs));
    } catch {
      // ignore
    }
  }, [workspacePrefs]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setFontPreset = useCallback((preset: FontPresetId) => {
    setFontPresetState(preset);
  }, []);

  const updateWorkspacePrefs = useCallback((updates: Partial<WorkspacePreferences>) => {
    setWorkspacePrefs((prev) => ({ ...prev, ...updates }));
  }, []);

  const resetAllPreferences = useCallback(() => {
    setThemeState('light');
    setFontPresetState('ibm_plex');
    setWorkspacePrefs({ ...DEFAULT_WORKSPACE_PREFS });
  }, []);

  const value = useMemo(
    () => ({
      theme,
      isDark: theme === 'dark',
      setTheme,
      toggleTheme,
      fontPreset,
      setFontPreset,
      workspacePrefs,
      updateWorkspacePrefs,
      resetAllPreferences,
    }),
    [
      fontPreset,
      resetAllPreferences,
      setFontPreset,
      setTheme,
      theme,
      toggleTheme,
      updateWorkspacePrefs,
      workspacePrefs,
    ]
  );

  return (
    <UiPreferencesContext.Provider value={value}>{children}</UiPreferencesContext.Provider>
  );
};

export function useUiPreferences(): UiPreferencesContextValue {
  return useContext(UiPreferencesContext);
}
