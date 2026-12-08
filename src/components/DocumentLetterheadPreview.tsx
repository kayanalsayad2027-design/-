import React from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import type { FirmLetterheadConfig } from '../lib/letterhead.ts';

interface DocumentLetterheadPreviewProps {
  letterhead: FirmLetterheadConfig;
  docType: string;
  title: string;
  content: string;
  citations?: string[];
  statusBadge?: {
    text: string;
    tone: 'approved' | 'draft';
  };
  showLetterhead?: boolean;
  compact?: boolean;
  className?: string;
}

export const DocumentLetterheadPreview: React.FC<DocumentLetterheadPreviewProps> = ({
  letterhead,
  docType,
  title,
  content,
  citations = [],
  statusBadge,
  showLetterhead = true,
  compact = false,
  className = '',
}) => {
  const formattedDate = new Date().toLocaleDateString('ar-YE');

  return (
    <div
      dir="rtl"
      className={`bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm text-slate-900 dark:text-slate-100 flex flex-col justify-between ${
        compact ? 'p-4 sm:p-5 space-y-4' : 'p-6 sm:p-8 space-y-6'
      } ${className}`}
    >
      {/* Official Letterhead Header */}
      <div className="space-y-4">
        {showLetterhead && (
          <header className="pb-4 border-b-2 border-amber-700 dark:border-amber-600">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              {letterhead.logoBase64 ? (
                <div className="shrink-0">
                  <img
                    src={letterhead.logoBase64}
                    alt="شعار المكتب"
                    className={`${compact ? 'h-12 max-w-[100px]' : 'h-16 max-w-[130px]'} object-contain rounded`}
                  />
                </div>
              ) : (
                <div className="hidden sm:block w-[80px] shrink-0" aria-hidden="true" />
              )}

              <div className="flex-1 text-center space-y-1">
                <p className={`${compact ? 'text-base' : 'text-lg sm:text-xl'} font-extrabold text-amber-800 dark:text-amber-400`}>
                  {letterhead.firmName}
                </p>
                {letterhead.subtitle && (
                  <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400">
                    {letterhead.subtitle}
                  </p>
                )}
              </div>

              <div className="hidden sm:block w-[80px] shrink-0 text-left text-[10px] text-slate-400 font-mono-num">
                {formattedDate}
              </div>
            </div>
          </header>
        )}

        {/* Document Status Banner */}
        {statusBadge && (
          <div
            className={`flex items-center justify-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg border ${
              statusBadge.tone === 'approved'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            }`}
          >
            {statusBadge.tone === 'approved' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Clock className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{statusBadge.text}</span>
          </div>
        )}

        {/* Document Main Heading */}
        <div className="text-center pt-1">
          <h3 className={`${compact ? 'text-sm' : 'text-base sm:text-lg'} font-bold text-slate-900 dark:text-slate-100`}>
            {docType} — {title}
          </h3>
        </div>

        {/* Document Body */}
        <div
          className={`font-sans whitespace-pre-wrap text-justify text-slate-800 dark:text-slate-200 ${
            compact ? 'text-xs leading-relaxed' : 'text-xs sm:text-sm leading-loose'
          }`}
        >
          {content || 'لا يوجد نص في المستند حالياً.'}
        </div>

        {/* Legal Citations */}
        {citations.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
              الأسانيد والمراجع القانونية:
            </p>
            <ul className="list-disc pr-5 space-y-1 text-xs text-slate-700 dark:text-slate-300">
              {citations.map((c, idx) => (
                <li key={idx}>{c}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Official Letterhead Footer */}
      {showLetterhead && (
        <footer className="pt-5 mt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3 text-[11px] sm:text-xs text-slate-700 dark:text-slate-300">
            <div className="font-mono-num">التاريخ: {formattedDate}</div>
            {letterhead.stampText && (
              <div className="px-4 py-2 border border-dashed border-amber-700 dark:border-amber-500 rounded-lg text-center font-bold text-amber-800 dark:text-amber-400">
                {letterhead.stampText}
              </div>
            )}
          </div>
          {letterhead.footerNote && (
            <div className="pt-2 border-t border-dashed border-slate-200 dark:border-slate-800 text-center text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400">
              {letterhead.footerNote}
            </div>
          )}
        </footer>
      )}
    </div>
  );
};
