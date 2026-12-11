import React from 'react';
import { Contrast, Type, AlignJustify } from 'lucide-react';

export type ReadingContrastTheme = 'standard' | 'sepia' | 'mint' | 'high_contrast' | 'night';
export type ReadingFontSize = 'sm' | 'base' | 'lg' | 'xl';
export type ReadingLineSpacing = 'normal' | 'relaxed' | 'loose';

export interface ReadingThemeConfig {
  id: ReadingContrastTheme;
  nameAr: string;
  badgeLabel: string;
  description: string;
  swatchDot: string;
  containerClass: string;
  previewBg: string;
}

export const READING_CONTRAST_THEMES: Record<ReadingContrastTheme, ReadingThemeConfig> = {
  standard: {
    id: 'standard',
    nameAr: 'قياسي',
    badgeLabel: 'النمط الافتراضي',
    description: 'النمط المتوافق مع الوضعين النهاري والليلي للمنصة',
    swatchDot: 'bg-slate-400 dark:bg-slate-500',
    containerClass:
      'bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800',
    previewBg: 'bg-white dark:bg-slate-900',
  },
  sepia: {
    id: 'sepia',
    nameAr: 'ورق دافئ',
    badgeLabel: 'سيبيا مريح',
    description: 'خلفية ورقية هادئة تقلل التوهج وإجهاد العين أثناء القراءة الممتدة',
    swatchDot: 'bg-[#C8A97E]',
    containerClass:
      'bg-[#FAF6EC] text-[#3B2B1B] border-[#E8DDCA] shadow-xs selection:bg-[#E2CEB0]',
    previewBg: 'bg-[#FAF6EC]',
  },
  mint: {
    id: 'mint',
    nameAr: 'أخضر نعناعي',
    badgeLabel: 'راحة العين',
    description: 'درجة خضرة مهدئة موصى بها من أطباء العيون لتقليل إجهاد الشبكية',
    swatchDot: 'bg-[#67A37C]',
    containerClass:
      'bg-[#F0F7F2] text-[#163820] border-[#CFE4D4] shadow-xs selection:bg-[#C2E0C9]',
    previewBg: 'bg-[#F0F7F2]',
  },
  high_contrast: {
    id: 'high_contrast',
    nameAr: 'تباين فائق',
    badgeLabel: 'أقصى وضوح',
    description: 'تباين عالٍ جداً بالأسود والأبيض النقي للمطالعة الدقيقة',
    swatchDot: 'bg-black dark:bg-white',
    containerClass:
      'bg-white dark:bg-black text-black dark:text-white border-2 border-black dark:border-white font-medium selection:bg-yellow-200 selection:text-black',
    previewBg: 'bg-white dark:bg-black',
  },
  night: {
    id: 'night',
    nameAr: 'خافت ليلي',
    badgeLabel: 'للقراءة المعتمة',
    description: 'خلفية مسائية معتمة بدرجة رمادي ناعمة تمنع إجهاد العين في الظلام',
    swatchDot: 'bg-[#1E293B]',
    containerClass:
      'bg-[#13171F] text-[#E2E8F0] border-[#2B3547] shadow-xs selection:bg-[#334155]',
    previewBg: 'bg-[#13171F]',
  },
};

export const FONT_SIZE_CLASSES: Record<ReadingFontSize, string> = {
  sm: 'text-xs',
  base: 'text-sm',
  lg: 'text-base',
  xl: 'text-lg',
};

export const LINE_SPACING_CLASSES: Record<ReadingLineSpacing, string> = {
  normal: 'leading-normal',
  relaxed: 'leading-relaxed',
  loose: 'leading-loose',
};

interface ReadingControlsToolbarProps {
  fontSize: ReadingFontSize;
  setFontSize: (sz: ReadingFontSize) => void;
  lineSpacing: ReadingLineSpacing;
  setLineSpacing: (sp: ReadingLineSpacing) => void;
  contrastTheme: ReadingContrastTheme;
  setContrastTheme: (theme: ReadingContrastTheme) => void;
  className?: string;
}

export const ReadingControlsToolbar: React.FC<ReadingControlsToolbarProps> = ({
  fontSize,
  setFontSize,
  lineSpacing,
  setLineSpacing,
  contrastTheme,
  setContrastTheme,
  className = '',
}) => {
  return (
    <div
      className={`p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2 text-xs transition-colors ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Contrast / Eye-comfort Themes */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1 text-slate-600 dark:text-slate-400 font-medium">
            <Contrast className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
            <span>التباين وراحة العين:</span>
          </div>
          <div className="flex flex-wrap items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5">
            {(Object.keys(READING_CONTRAST_THEMES) as ReadingContrastTheme[]).map((thm) => {
              const cfg = READING_CONTRAST_THEMES[thm];
              const isSelected = contrastTheme === thm;
              return (
                <button
                  key={thm}
                  type="button"
                  onClick={() => setContrastTheme(thm)}
                  title={cfg.description}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-amber-800 text-white shadow-xs font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full border border-black/20 dark:border-white/20 shrink-0 ${cfg.swatchDot}`}
                  />
                  <span>{cfg.nameAr}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Font Size & Line Spacing */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Font Size */}
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1 text-slate-600 dark:text-slate-400 font-medium">
              <Type className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
              <span>الخط:</span>
            </div>
            <div className="flex items-center gap-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5">
              {(['sm', 'base', 'lg', 'xl'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setFontSize(sz)}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                    fontSize === sz
                      ? 'bg-amber-800 text-white shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {sz === 'sm' ? 'صغير' : sz === 'base' ? 'متوسط' : sz === 'lg' ? 'كبير' : 'ضخم'}
                </button>
              ))}
            </div>
          </div>

          {/* Line Spacing */}
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1 text-slate-600 dark:text-slate-400 font-medium">
              <AlignJustify className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
              <span>المسافات:</span>
            </div>
            <div className="flex items-center gap-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5">
              {(['normal', 'relaxed', 'loose'] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => setLineSpacing(sp)}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                    lineSpacing === sp
                      ? 'bg-amber-800 text-white shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {sp === 'normal' ? 'عادي' : sp === 'relaxed' ? 'مريح' : 'واسع'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
