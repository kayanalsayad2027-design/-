import React, { useMemo, useState } from 'react';
import { Scale, Search, BookOpen, Copy, Check } from 'lucide-react';
import type { JudicialPrecedent, FirmMember } from '../types/legal.ts';

import { SUPREME_COURT_PRECEDENTS } from '../data/judicialPrecedents.ts';

interface JudicialPrecedentsViewProps {
  currentMember: FirmMember;
  onInsertCitationToEditor?: (citation: string) => void;
}

export const JudicialPrecedentsView: React.FC<JudicialPrecedentsViewProps> = ({
  currentMember,
  onInsertCitationToEditor,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [circuitFilter, setCircuitFilter] = useState<string>('all');
  const [selectedPrecedent, setSelectedPrecedent] = useState<JudicialPrecedent | null>(SUPREME_COURT_PRECEDENTS[0]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const formatPrecedentCitation = (p: JudicialPrecedent) =>
    `مبدأ قضائي صادر عن المحكمة العليا (${p.circuit}) في الطعن رقم (${p.decisionNumber}) لسنة ${p.year}م: "${p.principleSummary}" [السند النظامي: ${p.legalBasis}]`;

  const handleCopyPrecedent = async (p: JudicialPrecedent) => {
    try {
      await navigator.clipboard.writeText(formatPrecedentCitation(p));
      setCopiedId(p.id);
      setTimeout(() => setCopiedId((prev) => (prev === p.id ? null : prev)), 2500);
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
  };

  const filtered = useMemo(() => {
    return SUPREME_COURT_PRECEDENTS.filter((p) => {
      if (circuitFilter !== 'all' && p.circuit !== circuitFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          p.principleTitle.toLowerCase().includes(q) ||
          p.principleSummary.toLowerCase().includes(q) ||
          p.decisionNumber.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [searchQuery, circuitFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Scale className="w-5 h-5 text-amber-800 dark:text-amber-400" />
            <span>بنك السوابق القضائية ومبادئ المحكمة العليا اليمنية</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            قرارات ومبادئ محكمة النقض والمحكمة العليا مصنفة حسب الدوائر القانونية لتأسيس الدفوع والاستئناف
          </p>
        </div>
      </div>

      {/* Search Bar & Filters */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px] relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث في المبادئ، رقم الطعن، أو الوسوم..."
            className="w-full pr-9 pl-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-hidden"
          />
        </div>
        <select
          value={circuitFilter}
          onChange={(e) => setCircuitFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        >
          <option value="all">جميع الدوائر القضائية</option>
          <option value="الدائرة المدنية والشخصية">الدائرة المدنية والشخصية</option>
          <option value="الدائرة التجارية">الدائرة التجارية</option>
          <option value="الدائرة الجزائية">الدائرة الجزائية</option>
          <option value="الدائرة الإدارية والعمالية">الدائرة الإدارية والعمالية</option>
        </select>
      </div>

      {/* Precedents Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          {filtered.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
              لا توجد مبادئ قضائية مطابقة لكلمات البحث.
            </div>
          ) : (
            filtered.map((p) => {
              const active = selectedPrecedent?.id === p.id;
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedPrecedent(p)}
                  className={`bg-white dark:bg-slate-900 border rounded-xl p-4 space-y-2 cursor-pointer transition-colors ${
                    active
                      ? 'border-slate-900 dark:border-amber-500 shadow-sm'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-semibold text-amber-800 dark:text-amber-400">{p.circuit}</span>
                    <span className="font-mono-num">
                      {p.decisionNumber} لسنة <span className="font-semibold">{p.year}</span>م
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {p.principleTitle}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                    {p.principleSummary}
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {p.tags.map((tag, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Selected Precedent Detail Viewer */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 h-fit sticky top-6 space-y-4">
          {selectedPrecedent ? (
            <div className="space-y-4">
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-1">
                <span className="text-xs font-semibold text-amber-800 dark:text-amber-400">
                  {selectedPrecedent.circuit}
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {selectedPrecedent.principleTitle}
                </h3>
                <p className="text-xs font-mono-num text-slate-500">
                  قرار المحكمة العليا · {selectedPrecedent.decisionNumber} لسنة {selectedPrecedent.year}م
                </p>
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100">خلاصة المبدأ القضائي:</p>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {selectedPrecedent.principleSummary}
                </p>
              </div>

              <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                <p>
                  <strong>التأهيل والسند النظامي:</strong> {selectedPrecedent.legalBasis}
                </p>
                <p>
                  <strong>تاريخ النشر بالبنك:</strong> <span className="font-mono-num">{selectedPrecedent.publishedDate}</span>
                </p>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleCopyPrecedent(selectedPrecedent)}
                  className="w-full py-2 px-4 text-xs font-medium border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-2"
                >
                  {copiedId === selectedPrecedent.id ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span>تم نسخ نص المبدأ القضائي</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>نسخ نص المبدأ القضائي</span>
                    </>
                  )}
                </button>

                {onInsertCitationToEditor && (
                  <button
                    type="button"
                    onClick={() => onInsertCitationToEditor(formatPrecedentCitation(selectedPrecedent))}
                    className="w-full py-2.5 px-4 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 flex items-center justify-center gap-2"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>إدراج المبدأ القضائي في محرر العرائض</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="py-16 text-center text-xs text-slate-500">
              اختر مبدأ قضائياً من القائمة لعرض تفاصيله الكاملة.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
