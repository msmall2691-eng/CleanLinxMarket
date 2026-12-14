import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ThemeId =
  | 'coastal-snow'
  | 'kennebunk-harbor'
  | 'cape-spruce'
  | 'obsidian-focus'
  | 'midnight-cove';

export type AccentOverrideId =
  | 'theme'
  | 'indigo'
  | 'cerulean'
  | 'seaglass'
  | 'emerald'
  | 'coral';

export type TypographyId =
  | 'clean-spatial'
  | 'swiss-future'
  | 'precision-tech';

export interface TypographyPreset {
  id: TypographyId;
  name: string;
  pairing: string;
  sampleFontFamily: string;
}

export const TYPOGRAPHY_PRESETS: TypographyPreset[] = [
  {
    id: 'clean-spatial',
    name: 'Spatial Clean',
    pairing: 'Urbanist · Jakarta',
    sampleFontFamily: '"Urbanist", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'swiss-future',
    name: 'Swiss Minimal',
    pairing: 'Jakarta · DM Sans',
    sampleFontFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: 'precision-tech',
    name: 'Precision Mono',
    pairing: 'IBM Plex · DM Sans',
    sampleFontFamily: '"IBM Plex Sans", ui-sans-serif, system-ui, sans-serif',
  },
];

export interface ThemePreset {
  id: ThemeId;
  name: string;
  vibe: string;
  mode: 'light' | 'dark';
  swatches: [string, string, string]; // [canvas, primary/surface, accent]
  defaultAccentHex: string;
  chartPalette: string[];
  chartPaid: string;
  chartPending: string;
  chartGrid: string;
  chartAxis: string;
  chartTick: string;
  chartCursor: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'coastal-snow',
    name: 'Nordic Frost',
    vibe: 'Ice glass · Cobalt',
    mode: 'light',
    swatches: ['#F1F5FB', '#0B1220', '#0066FF'],
    defaultAccentHex: '#0066FF',
    chartPalette: ['#0B1220', '#0066FF', '#0D9488', '#EA580C', '#94A3B8'],
    chartPaid: '#0B1220',
    chartPending: '#0066FF',
    chartGrid: '#E8EFF8',
    chartAxis: '#D5E1F0',
    chartTick: '#64748B',
    chartCursor: '#F5F8FD',
  },
  {
    id: 'kennebunk-harbor',
    name: 'Harbor Glass',
    vibe: 'Glacier mist · Sky',
    mode: 'light',
    swatches: ['#EEF5F9', '#0A2736', '#0284C7'],
    defaultAccentHex: '#0284C7',
    chartPalette: ['#0A2736', '#0284C7', '#0D9488', '#EA580C', '#94A3B8'],
    chartPaid: '#0A2736',
    chartPending: '#0284C7',
    chartGrid: '#E6EFF4',
    chartAxis: '#CFE0EA',
    chartTick: '#5B7787',
    chartCursor: '#F3F9FC',
  },
  {
    id: 'cape-spruce',
    name: 'Sea-Glass',
    vibe: 'Mineral mint · Teal',
    mode: 'light',
    swatches: ['#EFF5F3', '#0F2E25', '#0D9488'],
    defaultAccentHex: '#0D9488',
    chartPalette: ['#0F2E25', '#0D9488', '#0284C7', '#EA580C', '#9CA3AF'],
    chartPaid: '#0F2E25',
    chartPending: '#0D9488',
    chartGrid: '#E7EFEA',
    chartAxis: '#D0DFDA',
    chartTick: '#567369',
    chartCursor: '#F4F9F7',
  },
  {
    id: 'obsidian-focus',
    name: 'Obsidian Glass',
    vibe: 'Carbon smoked · Ice',
    mode: 'dark',
    swatches: ['#050912', '#0F172A', '#38BDF8'],
    defaultAccentHex: '#38BDF8',
    chartPalette: ['#38BDF8', '#2DD4BF', '#818CF8', '#FB923C', '#64748B'],
    chartPaid: '#38BDF8',
    chartPending: '#FB923C',
    chartGrid: '#162036',
    chartAxis: '#24334F',
    chartTick: '#94A3B8',
    chartCursor: '#111A2E',
  },
  {
    id: 'midnight-cove',
    name: 'Deep Astral',
    vibe: 'Midnight glass · Indigo',
    mode: 'dark',
    swatches: ['#070B19', '#111830', '#818CF8'],
    defaultAccentHex: '#818CF8',
    chartPalette: ['#818CF8', '#38BDF8', '#2DD4BF', '#FB923C', '#64748B'],
    chartPaid: '#818CF8',
    chartPending: '#2DD4BF',
    chartGrid: '#182140',
    chartAxis: '#26345E',
    chartTick: '#8EA1C0',
    chartCursor: '#121A35',
  },
];

export interface AccentOption {
  id: AccentOverrideId;
  label: string;
  swatchLight: string;
  swatchDark: string;
  light: {
    accent: string;
    hover: string;
    soft: string;
    line: string;
    ring: string;
    glow: string;
  };
  dark: {
    accent: string;
    hover: string;
    soft: string;
    line: string;
    ring: string;
    glow: string;
  };
}

export const ACCENT_OPTIONS: AccentOption[] = [
  {
    id: 'indigo',
    label: 'Cobalt Pulse',
    swatchLight: '#0066FF',
    swatchDark: '#818CF8',
    light: {
      accent: '#0066FF',
      hover: '#0052CC',
      soft: 'rgba(0, 102, 255, 0.09)',
      line: 'rgba(0, 102, 255, 0.28)',
      ring: 'rgba(0, 102, 255, 0.18)',
      glow: 'rgba(0, 102, 255, 0.28)',
    },
    dark: {
      accent: '#818CF8',
      hover: '#A5B4FC',
      soft: 'rgba(129, 140, 248, 0.15)',
      line: 'rgba(129, 140, 248, 0.36)',
      ring: 'rgba(129, 140, 248, 0.26)',
      glow: 'rgba(129, 140, 248, 0.28)',
    },
  },
  {
    id: 'cerulean',
    label: 'Atlantic Sky',
    swatchLight: '#0284C7',
    swatchDark: '#38BDF8',
    light: {
      accent: '#0284C7',
      hover: '#0369A1',
      soft: '#E0F2FE',
      line: '#BAE6FD',
      ring: 'rgba(2, 132, 199, 0.18)',
      glow: 'rgba(14, 165, 233, 0.28)',
    },
    dark: {
      accent: '#38BDF8',
      hover: '#7DD3FC',
      soft: 'rgba(56, 189, 248, 0.14)',
      line: 'rgba(56, 189, 248, 0.32)',
      ring: 'rgba(56, 189, 248, 0.25)',
      glow: 'rgba(56, 189, 248, 0.24)',
    },
  },
  {
    id: 'seaglass',
    label: 'Sea Glass',
    swatchLight: '#0D9488',
    swatchDark: '#2DD4BF',
    light: {
      accent: '#0D9488',
      hover: '#0F766E',
      soft: '#CCFBF1',
      line: '#99F6E4',
      ring: 'rgba(13, 148, 136, 0.18)',
      glow: 'rgba(20, 184, 166, 0.28)',
    },
    dark: {
      accent: '#2DD4BF',
      hover: '#5EEAD4',
      soft: 'rgba(45, 212, 191, 0.14)',
      line: 'rgba(45, 212, 191, 0.32)',
      ring: 'rgba(45, 212, 191, 0.24)',
      glow: 'rgba(45, 212, 191, 0.24)',
    },
  },
  {
    id: 'emerald',
    label: 'Coastal Pine',
    swatchLight: '#059669',
    swatchDark: '#34D399',
    light: {
      accent: '#059669',
      hover: '#047857',
      soft: '#ECFDF5',
      line: '#A7F3D0',
      ring: 'rgba(5, 150, 105, 0.18)',
      glow: 'rgba(16, 185, 129, 0.26)',
    },
    dark: {
      accent: '#34D399',
      hover: '#6EE7B7',
      soft: 'rgba(52, 211, 153, 0.14)',
      line: 'rgba(52, 211, 153, 0.32)',
      ring: 'rgba(52, 211, 153, 0.24)',
      glow: 'rgba(52, 211, 153, 0.22)',
    },
  },
  {
    id: 'coral',
    label: 'Warm Coral',
    swatchLight: '#EA580C',
    swatchDark: '#FB923C',
    light: {
      accent: '#EA580C',
      hover: '#C2410C',
      soft: '#FFF7ED',
      line: '#FED7AA',
      ring: 'rgba(234, 88, 12, 0.18)',
      glow: 'rgba(249, 115, 22, 0.26)',
    },
    dark: {
      accent: '#FB923C',
      hover: '#FDBA74',
      soft: 'rgba(251, 146, 60, 0.14)',
      line: 'rgba(251, 146, 60, 0.32)',
      ring: 'rgba(251, 146, 60, 0.24)',
      glow: 'rgba(251, 146, 60, 0.22)',
    },
  },
];

const STORAGE_KEY = 'linx_theme_state_v1';

interface StoredThemeState {
  themeId: ThemeId;
  accentId: AccentOverrideId;
  typographyId: TypographyId;
  lastLightTheme: ThemeId;
  lastDarkTheme: ThemeId;
}

const DEFAULT_STATE: StoredThemeState = {
  themeId: 'coastal-snow',
  accentId: 'theme',
  typographyId: 'clean-spatial',
  lastLightTheme: 'coastal-snow',
  lastDarkTheme: 'obsidian-focus',
};

function isValidThemeId(val: unknown): val is ThemeId {
  return THEME_PRESETS.some((t) => t.id === val);
}

function isValidAccentId(val: unknown): val is AccentOverrideId {
  return val === 'theme' || ACCENT_OPTIONS.some((a) => a.id === val);
}

function isValidTypographyId(val: unknown): val is TypographyId {
  return TYPOGRAPHY_PRESETS.some((t) => t.id === val);
}

function loadStoredTheme(): StoredThemeState {
  if (typeof window === 'undefined') return DEFAULT_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<StoredThemeState>;
    return {
      themeId: isValidThemeId(parsed.themeId) ? parsed.themeId : DEFAULT_STATE.themeId,
      accentId: isValidAccentId(parsed.accentId) ? parsed.accentId : DEFAULT_STATE.accentId,
      typographyId: isValidTypographyId(parsed.typographyId)
        ? parsed.typographyId
        : DEFAULT_STATE.typographyId,
      lastLightTheme: isValidThemeId(parsed.lastLightTheme)
        ? parsed.lastLightTheme
        : DEFAULT_STATE.lastLightTheme,
      lastDarkTheme: isValidThemeId(parsed.lastDarkTheme)
        ? parsed.lastDarkTheme
        : DEFAULT_STATE.lastDarkTheme,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

interface ThemeContextValue {
  themeId: ThemeId;
  activeTheme: ThemePreset;
  isDark: boolean;
  accentId: AccentOverrideId;
  activeAccentHex: string;
  typographyId: TypographyId;
  activeTypography: TypographyPreset;
  setThemeId: (id: ThemeId) => void;
  setAccentId: (id: AccentOverrideId) => void;
  setTypographyId: (id: TypographyId) => void;
  toggleLightDark: () => void;
  resetTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const ACCENT_VAR_NAMES = [
  '--linx-accent',
  '--linx-accent-hover',
  '--linx-accent-soft',
  '--linx-accent-line',
  '--linx-accent-ring',
  '--linx-focal-glow',
] as const;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StoredThemeState>(() => loadStoredTheme());

  const activeTheme = useMemo(
    () => THEME_PRESETS.find((t) => t.id === state.themeId) || THEME_PRESETS[0],
    [state.themeId]
  );
  const isDark = activeTheme.mode === 'dark';

  const activeAccentOption = useMemo(
    () => ACCENT_OPTIONS.find((a) => a.id === state.accentId) || null,
    [state.accentId]
  );

  const activeAccentHex = useMemo(() => {
    if (!activeAccentOption) return activeTheme.defaultAccentHex;
    return isDark ? activeAccentOption.dark.accent : activeAccentOption.light.accent;
  }, [activeAccentOption, activeTheme.defaultAccentHex, isDark]);

  const activeTypography = useMemo(
    () =>
      TYPOGRAPHY_PRESETS.find((t) => t.id === state.typographyId) || TYPOGRAPHY_PRESETS[0],
    [state.typographyId]
  );

  // Apply data-theme, data-typography, .dark class, color-scheme, and optional accent overrides to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', state.themeId);
    root.setAttribute('data-typography', state.typographyId);
    root.classList.toggle('dark', isDark);
    root.style.colorScheme = isDark ? 'dark' : 'light';

    if (activeAccentOption) {
      const tokens = isDark ? activeAccentOption.dark : activeAccentOption.light;
      root.style.setProperty('--linx-accent', tokens.accent);
      root.style.setProperty('--linx-accent-hover', tokens.hover);
      root.style.setProperty('--linx-accent-soft', tokens.soft);
      root.style.setProperty('--linx-accent-line', tokens.line);
      root.style.setProperty('--linx-accent-ring', tokens.ring);
      root.style.setProperty('--linx-focal-glow', tokens.glow);
    } else {
      for (const prop of ACCENT_VAR_NAMES) {
        root.style.removeProperty(prop);
      }
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state, isDark, activeAccentOption]);

  const setThemeId = useCallback((nextId: ThemeId) => {
    const preset = THEME_PRESETS.find((t) => t.id === nextId);
    if (!preset) return;
    setState((prev) => ({
      ...prev,
      themeId: nextId,
      lastLightTheme: preset.mode === 'light' ? nextId : prev.lastLightTheme,
      lastDarkTheme: preset.mode === 'dark' ? nextId : prev.lastDarkTheme,
    }));
  }, []);

  const setAccentId = useCallback((nextAccent: AccentOverrideId) => {
    setState((prev) => ({ ...prev, accentId: nextAccent }));
  }, []);

  const setTypographyId = useCallback((nextTypo: TypographyId) => {
    setState((prev) => ({ ...prev, typographyId: nextTypo }));
  }, []);

  const toggleLightDark = useCallback(() => {
    setState((prev) => {
      const current = THEME_PRESETS.find((t) => t.id === prev.themeId);
      const nextIsDark = current?.mode !== 'dark';
      const targetId = nextIsDark ? prev.lastDarkTheme : prev.lastLightTheme;
      return {
        ...prev,
        themeId: targetId,
      };
    });
  }, []);

  const resetTheme = useCallback(() => {
    setState(DEFAULT_STATE);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeId: state.themeId,
      activeTheme,
      isDark,
      accentId: state.accentId,
      activeAccentHex,
      typographyId: state.typographyId,
      activeTypography,
      setThemeId,
      setAccentId,
      setTypographyId,
      toggleLightDark,
      resetTheme,
    }),
    [
      state.themeId,
      state.accentId,
      state.typographyId,
      activeTheme,
      activeTypography,
      isDark,
      activeAccentHex,
      setThemeId,
      setAccentId,
      setTypographyId,
      toggleLightDark,
      resetTheme,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
