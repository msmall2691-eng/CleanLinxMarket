import { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, RotateCcw, Sun, Type } from 'lucide-react';
import {
  ACCENT_OPTIONS,
  THEME_PRESETS,
  TYPOGRAPHY_PRESETS,
  useTheme,
  type ThemePreset,
} from '../context/ThemeContext';

interface ThemeCustomizerProps {
  compact?: boolean;
}

export function ThemeCustomizer({ compact = false }: ThemeCustomizerProps) {
  const {
    themeId,
    activeTheme,
    isDark,
    accentId,
    activeAccentHex,
    typographyId,
    setThemeId,
    setAccentId,
    setTypographyId,
    toggleLightDark,
    resetTheme,
  } = useTheme();

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const coastalThemes = THEME_PRESETS.filter((t) => t.mode === 'light');
  const darkThemes = THEME_PRESETS.filter((t) => t.mode === 'dark');
  const isCustomized =
    themeId !== 'coastal-snow' ||
    accentId !== 'theme' ||
    typographyId !== 'clean-spatial';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Theme and color palette: ${activeTheme.name}`}
        title={`Theme: ${activeTheme.name}`}
        className={`inline-flex items-center gap-2 h-9 px-2.5 sm:px-3 rounded-full glass-panel transition-all whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.98] ${
          open
            ? 'border-accent text-ink shadow-[0_0_0_2px_var(--linx-accent-ring)]'
            : 'text-ink-secondary hover:text-ink hover:border-accent-line'
        }`}
      >
        <span
          className="relative flex items-center shrink-0"
          aria-hidden="true"
        >
          <span
            className="w-3.5 h-3.5 rounded-full border border-black/15 dark:border-white/25"
            style={{ backgroundColor: activeTheme.swatches[0] }}
          />
          <span
            className="-ml-1.5 w-3.5 h-3.5 rounded-full border border-surface-solid"
            style={{ backgroundColor: activeAccentHex }}
          />
        </span>

        {!compact && (
          <span className="hidden xl:inline text-xs font-semibold text-ink">
            Theme
          </span>
        )}

        {isDark ? (
          <Moon className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
        ) : (
          <Sun className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Theme, typography, and color palette customizer"
          className="absolute right-0 mt-2.5 w-[316px] sm:w-[344px] max-h-[82vh] overflow-y-auto glass-modal rounded-3xl p-4 z-50 space-y-4"
        >
          {/* Popover Header + Instant Light/Dark Switch */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Palette className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
              <span className="font-display text-sm font-bold text-ink truncate">
                Appearance
              </span>
            </div>

            <div
              role="group"
              aria-label="Light or dark mode"
              className="inline-flex items-center gap-0.5 p-0.5 bg-surface-muted rounded-full shrink-0"
            >
              <button
                type="button"
                onClick={() => {
                  if (isDark) toggleLightDark();
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  !isDark
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Sun className="w-3 h-3" aria-hidden="true" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isDark) toggleLightDark();
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  isDark
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Moon className="w-3 h-3" aria-hidden="true" />
                <span>Dark</span>
              </button>
            </div>
          </div>

          {/* Group 1: Light Themes */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-ink-muted px-1">
              Light Themes
            </p>
            <div className="space-y-1.5">
              {coastalThemes.map((preset) => (
                <ThemePresetRow
                  key={preset.id}
                  preset={preset}
                  selected={themeId === preset.id}
                  onSelect={() => setThemeId(preset.id)}
                />
              ))}
            </div>
          </div>

          {/* Group 2: Dark Modes */}
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-ink-muted px-1">
              Dark Modes
            </p>
            <div className="space-y-1.5">
              {darkThemes.map((preset) => (
                <ThemePresetRow
                  key={preset.id}
                  preset={preset}
                  selected={themeId === preset.id}
                  onSelect={() => setThemeId(preset.id)}
                />
              ))}
            </div>
          </div>

          {/* Group 2.5: Futuristic Typography */}
          <div className="pt-3 border-t border-line-soft space-y-2">
            <div className="flex items-center gap-1.5 px-1">
              <Type className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
              <p className="text-[11px] font-semibold text-ink-muted">
                Typography Style
              </p>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {TYPOGRAPHY_PRESETS.map((preset) => {
                const selected = typographyId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setTypographyId(preset.id)}
                    aria-pressed={selected}
                    className={`px-2.5 py-2 rounded-2xl border text-left transition-all cursor-pointer ${
                      selected
                        ? 'bg-accent-soft border-accent-line text-accent'
                        : 'bg-surface-subtle border-line-soft hover:border-line text-ink'
                    }`}
                  >
                    <p
                      className="text-sm font-semibold leading-none tracking-tight"
                      style={{ fontFamily: preset.sampleFontFamily }}
                    >
                      Aa
                    </p>
                    <p className="text-[11px] font-semibold mt-1.5 truncate">
                      {preset.name.split(' ')[0]}
                    </p>
                    <p className="text-[10px] text-ink-muted truncate">
                      {preset.pairing.split(' · ')[0]}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Group 3: Accent Highlight Fine-Tuning */}
          <div className="pt-3 border-t border-line-soft space-y-2.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[11px] font-semibold text-ink-muted">
                Accent highlight
              </span>
              {isCustomized && (
                <button
                  type="button"
                  onClick={resetTheme}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-muted hover:text-ink transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-1.5 px-1">
              <button
                type="button"
                onClick={() => setAccentId('theme')}
                title={`Match ${activeTheme.name}`}
                aria-label="Use theme default accent"
                className={`h-7 px-2.5 rounded-full text-[11px] font-semibold border transition-all whitespace-nowrap cursor-pointer ${
                  accentId === 'theme'
                    ? 'bg-accent-soft border-accent text-accent'
                    : 'bg-surface-subtle border-line text-ink-muted hover:text-ink'
                }`}
              >
                Auto
              </button>

              <div className="flex items-center gap-1.5">
                {ACCENT_OPTIONS.map((opt) => {
                  const hex = isDark ? opt.swatchDark : opt.swatchLight;
                  const active = accentId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAccentId(opt.id)}
                      title={opt.label}
                      aria-label={`Set accent color to ${opt.label}`}
                      aria-pressed={active}
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer active:scale-95 ${
                        active
                          ? 'ring-2 ring-offset-2 ring-offset-surface ring-ink scale-105'
                          : 'hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                    >
                      {active && (
                        <Check
                          className="w-3.5 h-3.5 text-white drop-shadow-xs"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ThemePresetRow({
  preset,
  selected,
  onSelect,
}: {
  preset: ThemePreset;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`w-full px-3 py-2.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer ${
        selected
          ? 'bg-accent-soft border-accent-line'
          : 'bg-surface-subtle border-line-soft hover:border-line'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        {/* Mini 3-swatch preview card */}
        <span
          className="w-10 h-7 rounded-lg border border-black/10 dark:border-white/15 p-1 flex items-end justify-between shrink-0"
          style={{ backgroundColor: preset.swatches[0] }}
          aria-hidden="true"
        >
          <span
            className="w-3.5 h-3.5 rounded-sm"
            style={{ backgroundColor: preset.swatches[1] }}
          />
          <span
            className="w-3 h-3 rounded-full"
            style={{ backgroundColor: preset.swatches[2] }}
          />
        </span>

        <div className="min-w-0">
          <p
            className={`text-xs font-semibold truncate ${
              selected ? 'text-accent' : 'text-ink'
            }`}
          >
            {preset.name}
          </p>
          <p className="text-[11px] text-ink-muted truncate">{preset.vibe}</p>
        </div>
      </div>

      {selected && (
        <span className="w-5 h-5 rounded-full bg-accent text-white flex items-center justify-center shrink-0">
          <Check className="w-3 h-3" aria-hidden="true" />
        </span>
      )}
    </button>
  );
}
