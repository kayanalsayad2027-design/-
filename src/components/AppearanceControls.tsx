import React, { useEffect, useRef, useState } from 'react';
import { Check, Moon, Sun, Type as TypeIcon } from 'lucide-react';
import { FONT_PRESET_OPTIONS, useUiPreferences } from '../lib/uiPreferences.tsx';

interface AppearanceControlsProps {
  compact?: boolean;
}

export const AppearanceControls: React.FC<AppearanceControlsProps> = ({ compact = false }) => {
  const { isDark, toggleTheme, fontPreset, setFontPreset } = useUiPreferences();
  const [openFontMenu, setOpenFontMenu] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openFontMenu) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenFontMenu(false);
      }
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenFontMenu(false);
    };
    document.addEventListener('mousedown', onOutsideClick);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onOutsideClick);
      document.removeEventListener('keydown', onEscape);
    };
  }, [openFontMenu]);

  const currentFont = FONT_PRESET_OPTIONS.find((f) => f.id === fontPreset) || FONT_PRESET_OPTIONS[0];

  return (
    <div ref={containerRef} className="relative flex items-center gap-2">
      {/* Font Selector Button + Popover */}
      <button
        type="button"
        onClick={() => setOpenFontMenu((v) => !v)}
        aria-expanded={openFontMenu}
        aria-label="اختيار الخط العربي"
        className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
      >
        <TypeIcon className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400 shrink-0" />
        {!compact && <span className="hidden sm:inline">{currentFont.labelAr.split('(')[0].trim()}</span>}
        {compact && <span>الخط</span>}
      </button>

      {/* Dark / Light Mode Toggle */}
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الليلي'}
        className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
      >
        {isDark ? (
          <>
            <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            {!compact && <span className="hidden sm:inline">نهاري</span>}
          </>
        ) : (
          <>
            <Moon className="w-3.5 h-3.5 text-slate-700 shrink-0" />
            {!compact && <span className="hidden sm:inline">ليلي</span>}
          </>
        )}
      </button>

      {/* Font Selection Popover */}
      {openFontMenu && (
        <div
          dir="rtl"
          className="absolute left-0 top-full mt-2 w-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-2.5 z-50 space-y-1.5"
        >
          <div className="px-2 py-1 border-b border-slate-100 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              اختيار خط المنصة والمحررات
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              يُطبق فوراً على كامل الواجهة والوثائق
            </p>
          </div>
          {FONT_PRESET_OPTIONS.map((opt) => {
            const active = opt.id === fontPreset;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setFontPreset(opt.id);
                  setOpenFontMenu(false);
                }}
                style={{ fontFamily: opt.cssFamily }}
                className={`w-full text-right px-3 py-2 rounded-lg transition-colors flex items-start justify-between gap-2 ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-amber-700 dark:text-white'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100'
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-bold">{opt.labelAr}</p>
                  <p
                    className={`text-[11px] ${
                      active ? 'text-slate-200' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {opt.subtitleAr}
                  </p>
                  <p
                    className={`text-xs pt-0.5 ${
                      active ? 'text-amber-200' : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.sampleAr}
                  </p>
                </div>
                {active && <Check className="w-4 h-4 shrink-0 mt-0.5" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
