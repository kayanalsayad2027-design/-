import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  Briefcase,
  Users,
  FilePenLine,
  FileBadge,
  Wallet,
  Calendar,
  BookOpen,
  Scale,
  CornerDownLeft,
} from 'lucide-react';
import {
  GLOBAL_SEARCH_CATEGORY_LABELS,
  runGlobalSearch,
  type GlobalSearchCategory,
  type GlobalSearchItem,
} from '../lib/globalSearch.ts';
import type {
  CaseHearing,
  ClientRecord,
  FeeAgreement,
  LegalAppointment,
  LegalCase,
  LegalDraft,
  PowerOfAttorney,
  YemeniLegislation,
} from '../types/legal.ts';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  cases: LegalCase[];
  clients: ClientRecord[];
  drafts: LegalDraft[];
  poas: PowerOfAttorney[];
  feeAgreements: FeeAgreement[];
  appointments: LegalAppointment[];
  hearings: CaseHearing[];
  customLaws: YemeniLegislation[];
  onSelectResult: (item: GlobalSearchItem) => void;
}

const CATEGORY_ICON: Record<Exclude<GlobalSearchCategory, 'all'>, React.ReactNode> = {
  case: <Briefcase className="w-4 h-4 text-amber-600" />,
  client: <Users className="w-4 h-4 text-sky-600" />,
  draft: <FilePenLine className="w-4 h-4 text-emerald-600" />,
  poa: <FileBadge className="w-4 h-4 text-amber-700" />,
  fee: <Wallet className="w-4 h-4 text-emerald-700" />,
  schedule: <Calendar className="w-4 h-4 text-blue-600" />,
  law: <BookOpen className="w-4 h-4 text-slate-600 dark:text-slate-300" />,
  precedent: <Scale className="w-4 h-4 text-amber-600" />,
};

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  cases,
  clients,
  drafts,
  poas,
  feeAgreements,
  appointments,
  hearings,
  customLaws,
  onSelectResult,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<GlobalSearchCategory>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setCategory('all');
    }
  }, [isOpen]);

  const results = useMemo(
    () =>
      runGlobalSearch({
        query,
        category,
        cases,
        clients,
        drafts,
        poas,
        feeAgreements,
        appointments,
        hearings,
        customLaws,
        limit: 24,
      }),
    [query, category, cases, clients, drafts, poas, feeAgreements, appointments, hearings, customLaws]
  );

  useEffect(() => {
    if (activeIndex >= results.length) {
      setActiveIndex(0);
    }
  }, [results.length, activeIndex]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) setActiveIndex((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) setActiveIndex((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      onSelectResult(results[activeIndex]);
      onClose();
    }
  };

  return (
    <div
      dir="rtl"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-start justify-center p-4 pt-14 md:pt-20"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden"
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-5 h-5 text-amber-600 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث في القضايا، الموكلين، الوكالات، الأتعاب، المسودات، والقوانين..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 outline-none placeholder-slate-400"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Filter Strip */}
        <div className="flex items-center gap-1.5 px-4 py-2 border-b border-slate-100 dark:border-slate-800 overflow-x-auto bg-slate-50/60 dark:bg-slate-950/40">
          {(Object.keys(GLOBAL_SEARCH_CATEGORY_LABELS) as GlobalSearchCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition ${
                category === cat
                  ? 'bg-slate-900 dark:bg-amber-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {GLOBAL_SEARCH_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        {/* Results */}
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {results.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد نتائج مطابقة لـ "{query}". جرّب البحث برقم القضية أو اسم الموكل أو رقم المادة.
            </div>
          ) : (
            results.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelectResult(item);
                    onClose();
                  }}
                  className={`w-full text-right px-4 py-3 flex items-center justify-between gap-3 transition ${
                    selected
                      ? 'bg-amber-50/90 dark:bg-amber-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                      {CATEGORY_ICON[item.category]}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {item.badge && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                        {item.badge}
                      </span>
                    )}
                    {selected && <CornerDownLeft className="w-3.5 h-3.5 text-amber-600" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-[11px] text-slate-500">
          <span>↑↓ للتنقل · Enter للفتح · Esc للإغلاق</span>
          <span className="font-mono-num">Ctrl + K</span>
        </div>
      </div>
    </div>
  );
};
