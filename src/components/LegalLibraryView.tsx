import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  BookMarked,
  CalendarClock,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Loader2,
  Plus,
  Save,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { YEMENI_LEGISLATION_LIBRARY } from '../data/yemeniLaws.ts';
import { auth } from '../lib/firebase.ts';
import { runClientHybridLegalSearch } from '../lib/clientHybridSearch.ts';
import {
  resolveLegislationLastUpdatedDate,
  searchLegalLibrary,
} from '../lib/searchEngine.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import {
  FONT_SIZE_CLASSES,
  LINE_SPACING_CLASSES,
  READING_CONTRAST_THEMES,
  ReadingControlsToolbar,
  type ReadingContrastTheme,
  type ReadingFontSize,
  type ReadingLineSpacing,
} from '../lib/readingThemes.tsx';
import {
  buildBookmarkId,
  useLegalBookmarks,
} from '../lib/legalBookmarks.ts';
import { addCustomLaw, logAgentExecution } from '../services/firmService.ts';
import {
  ROLE_PERMISSIONS,
  type FirmMember,
  type HybridSearchResponse,
  type LegislationType,
  type LegalSearchResult,
  type SearchMatchSource,
  type YemeniLegislation,
} from '../types/legal.ts';

interface LegalLibraryViewProps {
  firmId: string;
  currentMember: FirmMember;
  customLaws: YemeniLegislation[];
  onRefreshCustomLaws: () => Promise<void>;
  onInsertCitationToEditor: (citationText: string) => void;
  initialCitation?: LegalSearchResult | null;
  onClearInitialCitation?: () => void;
}

const TYPE_LABELS: Record<LegislationType, string> = {
  constitution: 'الدستور',
  law: 'قانون',
  regulation: 'لائحة',
  decree: 'قرار جمهوري',
  judicial_principle: 'مبدأ قضائي',
  amendment: 'تعديل تشريعي',
};

const MATCH_SOURCE_LABELS: Record<SearchMatchSource, string> = {
  hybrid: 'تطابق هجين (دلالي RAG + حرفي)',
  semantic: 'تطابق دلالي (RAG)',
  literal: 'تطابق حرفي في النص',
  article: 'تطابق برقم المادة',
};

export const LegalLibraryView: React.FC<LegalLibraryViewProps> = ({
  firmId,
  currentMember,
  customLaws,
  onRefreshCustomLaws,
  onInsertCitationToEditor,
  initialCitation,
  onClearInitialCitation,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const { bookmarks, isBookmarked, toggleBookmark, updateBookmarkNote } = useLegalBookmarks(firmId);

  const [queryText, setQueryText] = useState('');
  const [articleNumber, setArticleNumber] = useState('');
  const [lawName, setLawName] = useState('');
  const [mode, setMode] = useState<'hybrid' | 'literal' | 'semantic' | 'article'>('hybrid');
  const [typeFilter, setTypeFilter] = useState<LegislationType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'verified' | 'needs_review'>('all');
  const [showBookmarksOnly, setShowBookmarksOnly] = useState(false);

  const [selectedCitation, setSelectedCitation] = useState<LegalSearchResult | null>(null);
  const [selectedLawId, setSelectedLawId] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState<ReadingFontSize>('base');
  const [lineSpacing, setLineSpacing] = useState<ReadingLineSpacing>('relaxed');
  const [contrastTheme, setContrastTheme] = useState<ReadingContrastTheme>('standard');

  // Bookmark personal note inline edit & feedback
  const [editingNoteForCitation, setEditingNoteForCitation] = useState<string | null>(null);
  const [noteDraftText, setNoteDraftText] = useState('');
  const [copiedCitationKey, setCopiedCitationKey] = useState<string | null>(null);
  const [bookmarkToast, setBookmarkToast] = useState<{ message: string; type: 'added' | 'removed' } | null>(null);

  const fontSizeClass = FONT_SIZE_CLASSES[fontSize];
  const lineSpacingClass = LINE_SPACING_CLASSES[lineSpacing];
  const contrastThemeConfig = READING_CONTRAST_THEMES[contrastTheme];

  const [hybridResponse, setHybridResponse] = useState<HybridSearchResponse | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [ragLoading, setRagLoading] = useState(false);
  const [ragError, setRagError] = useState('');
  const activeRequestIdRef = useRef(0);

  // Jump to article when opened from Dashboard bookmark
  useEffect(() => {
    if (initialCitation) {
      setSelectedCitation(initialCitation);
      setSelectedLawId(initialCitation.lawId);
      setShowBookmarksOnly(false);
    }
  }, [initialCitation]);

  // Custom Law Add Form
  const [showAddLaw, setShowAddLaw] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newLawNumber, setNewLawNumber] = useState('');
  const [newYear, setNewYear] = useState(2024);
  const [newType, setNewType] = useState<LegislationType>('law');
  const [newSource, setNewSource] = useState('الجريدة الرسمية للجمهورية اليمنية');
  const [newPubDate, setNewPubDate] = useState('');
  const [newVerStatus, setNewVerStatus] = useState<'verified' | 'needs_review'>('verified');
  const [newArticlesText, setNewArticlesText] = useState('');

  const [attachedFileName, setAttachedFileName] = useState('');
  const [attachedFileMime, setAttachedFileMime] = useState('');
  const [attachedFileBase64, setAttachedFileBase64] = useState('');
  const [attachedFileSize, setAttachedFileSize] = useState(0);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAttachedFileName(file.name);
    setAttachedFileMime(file.type);
    setAttachedFileSize(file.size);
    if (!newTitle.trim()) {
      setNewTitle(file.name.replace(/\.[^/.]+$/, ''));
    }
    const reader = new FileReader();
    reader.onload = () => {
      const b64 = typeof reader.result === 'string' ? reader.result : '';
      setAttachedFileBase64(b64);
      if (!newArticlesText.trim()) {
        setNewArticlesText(
          `مادة (1): تم إرفاق المستند الرسمي (${file.name}) بتاريخ ${new Date().toLocaleDateString(
            'ar-YE'
          )}. يرجى مراجعة نصوص المواد المرفقة أو اعتماد النص المستخرج.`
        );
      }
    };
    reader.readAsDataURL(file);
  };

  const allLegislation = useMemo(
    () => [...YEMENI_LEGISLATION_LIBRARY, ...customLaws],
    [customLaws]
  );

  const localResults = useMemo(() => {
    return searchLegalLibrary({
      query: queryText,
      articleNumber,
      lawName,
      legislationType: typeFilter,
      verificationStatus: statusFilter,
      mode,
      customLaws,
      limit: 30,
    });
  }, [queryText, articleNumber, lawName, typeFilter, statusFilter, mode, customLaws]);

  const executeHybridSearch = async (options?: {
    overrideMode?: 'hybrid' | 'literal' | 'semantic' | 'article';
    includeRagSummary?: boolean;
  }) => {
    const targetMode = options?.overrideMode ?? mode;
    const includeRagSummary = Boolean(options?.includeRagSummary);
    const trimmedQuery = queryText.trim();

    if (includeRagSummary && !trimmedQuery) {
      setRagError('أدخل سؤالاً أو موضوعاً قانونياً لتشغيل البحث الدلالي والتحليل عبر RAG.');
      return;
    }

    if (!trimmedQuery && !includeRagSummary) {
      setHybridResponse(null);
      setRagError('');
      return;
    }

    const requestId = ++activeRequestIdRef.current;
    setRagError('');
    if (includeRagSummary) {
      setRagLoading(true);
    } else {
      setSearchLoading(true);
    }

    try {
      const token = await auth.currentUser?.getIdToken().catch(() => undefined);
      const searchPayload = {
        query: trimmedQuery,
        articleNumber: articleNumber.trim(),
        lawName: lawName.trim(),
        legislationType: typeFilter,
        verificationStatus: statusFilter,
        mode: targetMode,
        customLaws,
        limit: 30,
        includeRagSummary,
      };

      let data: HybridSearchResponse;
      try {
        data = await postApiJson<HybridSearchResponse>(
          '/api/library/hybrid-search',
          searchPayload,
          token,
          'تعذر تنفيذ البحث الهجين عبر محرك RAG.'
        );
      } catch (apiErr) {
        if (apiErr instanceof SparkStaticBackendUnavailableError) {
          data = runClientHybridLegalSearch(searchPayload);
        } else {
          throw apiErr;
        }
      }

      if (requestId !== activeRequestIdRef.current) return;
      setHybridResponse(data);
      if (data.results.length > 0 && !selectedCitation) {
        setSelectedCitation(data.results[0]);
      }

      if (includeRagSummary && data.ragAnswer) {
        await logAgentExecution(firmId, {
          agentName: 'research',
          promptSummary: trimmedQuery.slice(0, 200),
          outputSummary: data.ragAnswer.summary.slice(0, 400),
          status: 'completed',
          actorUid: currentMember.uid,
        });
      }
    } catch (err) {
      if (requestId !== activeRequestIdRef.current) return;
      setRagError(err instanceof Error ? err.message : 'تعذر تشغيل محرك البحث الهجين.');
    } finally {
      if (requestId === activeRequestIdRef.current) {
        setSearchLoading(false);
        setRagLoading(false);
      }
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'literal' || mode === 'article') {
      setHybridResponse(null);
      setRagError('');
      return;
    }
    await executeHybridSearch({ overrideMode: mode, includeRagSummary: false });
  };

  const handleModeChange = (nextMode: 'hybrid' | 'literal' | 'semantic' | 'article') => {
    setMode(nextMode);
    setRagError('');
    if (nextMode === 'literal' || nextMode === 'article' || !queryText.trim()) {
      setHybridResponse(null);
      return;
    }
    void executeHybridSearch({ overrideMode: nextMode, includeRagSummary: false });
  };

  const results = useMemo(() => {
    if (showBookmarksOnly) {
      let filtered = bookmarks.map((b): LegalSearchResult => ({
        lawId: b.lawId,
        lawTitle: b.lawTitle,
        lawNumber: b.lawNumber,
        year: b.year,
        legislationType: b.legislationType,
        source: b.source,
        publishedDate: b.source,
        verificationStatus: b.verificationStatus,
        versionDate: b.lastUpdatedDate,
        lastUpdatedDate: b.lastUpdatedDate,
        articleNumber: b.articleNumber,
        chapter: b.chapter,
        text: b.text,
        score: 100,
        matchSource: 'literal',
      }));
      if (queryText.trim()) {
        const q = queryText.trim().toLowerCase();
        filtered = filtered.filter(
          (b) =>
            b.text.toLowerCase().includes(q) ||
            b.lawTitle.toLowerCase().includes(q) ||
            b.articleNumber.includes(q)
        );
      }
      if (articleNumber.trim()) {
        filtered = filtered.filter((b) => b.articleNumber.includes(articleNumber.trim()));
      }
      if (lawName.trim()) {
        const ln = lawName.trim().toLowerCase();
        filtered = filtered.filter((b) => b.lawTitle.toLowerCase().includes(ln));
      }
      if (typeFilter !== 'all') {
        filtered = filtered.filter((b) => b.legislationType === typeFilter);
      }
      if (statusFilter !== 'all') {
        filtered = filtered.filter((b) => b.verificationStatus === statusFilter);
      }
      return filtered;
    }
    if (
      hybridResponse &&
      (mode === 'hybrid' || mode === 'semantic') &&
      queryText.trim().length > 0
    ) {
      return hybridResponse.results;
    }
    return localResults;
  }, [
    showBookmarksOnly,
    bookmarks,
    hybridResponse,
    localResults,
    mode,
    queryText,
    articleNumber,
    lawName,
    typeFilter,
    statusFilter,
  ]);

  const handleSaveCustomLaw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newArticlesText.trim()) return;
    try {
      await addCustomLaw(firmId, {
        title: newTitle.trim(),
        lawNumber: newLawNumber.trim(),
        year: Number(newYear),
        legislationType: newType,
        source: newSource.trim(),
        publishedDate: newPubDate.trim(),
        verificationStatus: newVerStatus,
        articlesText: newArticlesText.trim(),
        createdByUid: currentMember.uid,
        ...(attachedFileName
          ? {
              fileName: attachedFileName,
              fileMimeType: attachedFileMime,
              fileBase64: attachedFileBase64,
              fileSize: attachedFileSize,
            }
          : {}),
      });
      setShowAddLaw(false);
      setNewTitle('');
      setNewArticlesText('');
      setAttachedFileName('');
      setAttachedFileBase64('');
      setAttachedFileMime('');
      setAttachedFileSize(0);
      await onRefreshCustomLaws();
    } catch (err) {
      setRagError(err instanceof Error ? err.message : 'تعذر حفظ التشريع المخصص.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            المكتبة القانونية اليمنية ومحرك البحث الهجين (RAG + الحرفي)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {allLegislation.length} تشريعاً موثقاً · يجمع بين البحث الدلالي عبر RAG والبحث الحرفي
            برقم المادة واسم القانون مع تاريخ آخر تحديث لكل نص
          </p>
        </div>
        {perms.canRunAiAgents && (
          <button
            type="button"
            onClick={() => setShowAddLaw(!showAddLaw)}
            className="px-4 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة تشريع أو مبدأ قضائي موثق</span>
          </button>
        )}
      </div>

      {showAddLaw && (
        <form
          onSubmit={handleSaveCustomLaw}
          className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-6 space-y-4"
        >
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            إضافة نص تشريعي أو مبدأ قضائي للمكتب
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="اسم القانون / المبدأ *"
              className="px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              value={newLawNumber}
              onChange={(e) => setNewLawNumber(e.target.value)}
              placeholder="رقم القانون / الحكم"
              className="px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="number"
              required
              min={1960}
              max={2100}
              value={newYear}
              onChange={(e) => setNewYear(Number(e.target.value))}
              className="px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as LegislationType)}
              className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {Object.entries(TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={newSource}
              onChange={(e) => setNewSource(e.target.value)}
              placeholder="مصدر النشر الرسمي *"
              className="px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <select
              value={newVerStatus}
              onChange={(e) => setNewVerStatus(e.target.value as 'verified' | 'needs_review')}
              className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="verified">موثق ومطابق</option>
              <option value="needs_review">يتطلب مراجعة النفاذ</option>
            </select>
          </div>
          <input
            type="text"
            value={newPubDate}
            onChange={(e) => setNewPubDate(e.target.value)}
            placeholder="تاريخ النشر / آخر تحديث للنص (YYYY-MM-DD)"
            className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
          />

          {/* File Attachment Upload */}
          <div className="space-y-1.5 p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              إرفاق ملف قانوني (Word .docx، PDF، ملفات مضغوطة .zip/.rar، صور، أو مستند ممسوح ضوئياً)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="px-3.5 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-2">
                <Plus className="w-4 h-4" />
                <span>اختيار ملف (Word, PDF, ZIP, صور, مستند ممسوح)</span>
                <input
                  type="file"
                  accept=".docx,.pdf,.zip,.rar,.png,.jpg,.jpeg,.webp,.heic,.txt"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </label>
              {attachedFileName && (
                <div className="flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900/60">
                  <span>تم إرفاق: {attachedFileName}</span>
                  <span className="font-mono-num text-[10px]">
                    ({Math.round(attachedFileSize / 1024)} KB)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAttachedFileName('');
                      setAttachedFileBase64('');
                      setAttachedFileMime('');
                      setAttachedFileSize(0);
                    }}
                    className="text-red-700 hover:underline mr-2"
                  >
                    حذف المرفق
                  </button>
                </div>
              )}
            </div>
          </div>

          <textarea
            rows={4}
            required
            value={newArticlesText}
            onChange={(e) => setNewArticlesText(e.target.value)}
            placeholder="أدخل نصوص المواد بصيغة: مادة (1): نص المادة..."
            className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddLaw(false)}
              className="px-4 py-2 text-xs text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600"
            >
              حفظ في مكتبة المكتب
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters Console */}
      <form
        onSubmit={handleSearchSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => {
                const val = e.target.value;
                setQueryText(val);
                if (!val.trim()) {
                  setHybridResponse(null);
                }
              }}
              placeholder="ابحث دلالياً أو حرفياً (مثال: ميعاد الطعن، مسؤولية تقصيرية، فصل تعسفي)..."
              className="w-full pr-9 pl-3 py-2.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="text"
              value={articleNumber}
              onChange={(e) => setArticleNumber(e.target.value)}
              placeholder="رقم المادة"
              className="w-full px-3 py-2.5 text-xs font-mono-num bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="text"
              value={lawName}
              onChange={(e) => setLawName(e.target.value)}
              placeholder="اسم / رقم القانون"
              className="w-full px-3 py-2.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="md:col-span-3 flex items-center gap-2">
            <button
              type="submit"
              disabled={searchLoading || ragLoading}
              className="flex-1 py-2.5 px-3 text-xs font-medium bg-slate-900 dark:bg-slate-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-slate-600 disabled:opacity-60 flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              {searchLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>{searchLoading ? 'جارٍ البحث...' : 'بحث'}</span>
            </button>
            {perms.canRunAiAgents && (
              <button
                type="button"
                disabled={ragLoading || searchLoading}
                onClick={() =>
                  executeHybridSearch({
                    overrideMode: mode === 'literal' || mode === 'article' ? 'hybrid' : mode,
                    includeRagSummary: true,
                  })
                }
                className="flex-1 py-2.5 px-3 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 dark:hover:bg-amber-500 disabled:opacity-60 flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {ragLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>{ragLoading ? 'جارٍ التحليل...' : 'تحليل RAG'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {[
              { id: 'hybrid', label: 'بحث هجين (RAG + حرفي)' },
              { id: 'literal', label: 'نص حرفي' },
              { id: 'semantic', label: 'دلالي (RAG)' },
              { id: 'article', label: 'برقم المادة' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setShowBookmarksOnly(false);
                  handleModeChange(m.id as typeof mode);
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  !showBookmarksOnly && mode === m.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setShowBookmarksOnly(!showBookmarksOnly);
              if (!showBookmarksOnly) {
                setHybridResponse(null);
              }
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all whitespace-nowrap flex items-center gap-1.5 ${
              showBookmarksOnly
                ? 'bg-amber-800 text-white border-amber-900 dark:bg-amber-700 dark:border-amber-600 shadow-sm'
                : 'bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-400 border-amber-200 dark:border-amber-900/60 hover:bg-amber-50 dark:hover:bg-amber-950/40'
            }`}
          >
            <BookMarked className="w-3.5 h-3.5 shrink-0" />
            <span>الإشارات المرجعية المفضلة</span>
            <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded-full bg-black/10 dark:bg-white/15">
              {bookmarks.length}
            </span>
          </button>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
            className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="all">كل أنواع التشريعات</option>
            {Object.entries(TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="all">جميع حالات التحقق</option>
            <option value="verified">نصوص موثقة</option>
            <option value="needs_review">تحتاج مطابقة الجريدة الرسمية</option>
          </select>
        </div>

        {(searchLoading || hybridResponse?.searchMeta) && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            {searchLoading ? (
              <span>
                جارٍ تشغيل محرك البحث الهجين عبر متجهات RAG الدلالية والتطابق الحرفي...
              </span>
            ) : hybridResponse ? (
              <span>
                {hybridResponse.searchMeta.semanticUsed
                  ? `نتائج البحث الهجين: دمج التطابق الدلالي (RAG: ${hybridResponse.searchMeta.embeddingModel}) مع التطابق الحرفي`
                  : 'نتائج التصفية الحرفية والمباشرة'}{' '}
                ·{' '}
                <span className="font-mono-num">{hybridResponse.results.length}</span> نتيجة من{' '}
                <span className="font-mono-num">
                  {hybridResponse.searchMeta.totalIndexedArticles}
                </span>{' '}
                مادة · <span className="font-mono-num">{hybridResponse.searchMeta.latencyMs}</span>ms
              </span>
            ) : null}
          </div>
        )}
      </form>

      {ragError && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
          {ragError}
        </div>
      )}

      {/* RAG Grounded AI Answer */}
      {hybridResponse?.ragAnswer && (
        <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/70 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              نتيجة البحث والتحليل المرجعي عبر RAG (مقيدة بالنصوص المسترجعة)
            </h2>
            <span className="text-xs text-amber-800 dark:text-amber-400">مسودة استرشادية للمحامي</span>
          </div>
          <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
            {hybridResponse.ragAnswer.detailedResult || hybridResponse.ragAnswer.summary}
          </p>
          {hybridResponse.ragAnswer.warnings.length > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg space-y-1">
              {hybridResponse.ragAnswer.warnings.map((w, idx) => (
                <p
                  key={idx}
                  className="text-xs text-amber-900 dark:text-amber-300 flex items-center gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{w}</span>
                </p>
              ))}
            </div>
          )}
          {hybridResponse.results.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                المراجع المسترجعة القابلة للفتح والتحقق:
              </p>
              <div className="flex flex-wrap gap-2">
                {hybridResponse.results.slice(0, 8).map((cit) => (
                  <button
                    key={`${cit.lawId}-${cit.articleNumber}`}
                    type="button"
                    onClick={() => setSelectedCitation(cit)}
                    className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>
                      {cit.lawTitle} — المادة (<span className="font-mono-num">{cit.articleNumber}</span>) · آخر تحديث:{' '}
                      <span className="font-mono-num">{cit.lastUpdatedDate}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Browse by Legislation Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">
            تصفح القوانين والتشريعات الموثقة ({allLegislation.length})
          </h2>
          {selectedLawId && (
            <button
              type="button"
              onClick={() => {
                setSelectedLawId(null);
                setLawName('');
              }}
              className="text-xs text-slate-600 dark:text-slate-400 hover:underline"
            >
              عرض جميع التشريعات
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {allLegislation.map((law) => {
            const active = selectedLawId === law.id;
            const lastUpdated = resolveLegislationLastUpdatedDate(law);
            return (
              <button
                key={law.id}
                type="button"
                onClick={() => {
                  if (active) {
                    setSelectedLawId(null);
                    setLawName('');
                  } else {
                    setSelectedLawId(law.id);
                    setLawName(law.title);
                    setHybridResponse(null);
                    if (law.articles[0]) {
                      setSelectedCitation({
                        lawId: law.id,
                        lawTitle: law.title,
                        lawNumber: law.lawNumber,
                        year: law.year,
                        legislationType: law.legislationType,
                        source: law.source,
                        publishedDate: law.publishedDate,
                        effectiveDate: law.effectiveDate,
                        verificationStatus: law.verificationStatus,
                        versionDate: law.versionDate,
                        lastUpdatedDate: lastUpdated,
                        amendmentsNote: law.amendmentsNote,
                        articleNumber: law.articles[0].articleNumber,
                        chapter: law.articles[0].chapter,
                        text: law.articles[0].text,
                        score: 100,
                      });
                    }
                  }
                }}
                className={`px-3 py-2 text-right rounded-lg border transition-colors ${
                  active
                    ? 'bg-slate-900 dark:bg-amber-700 text-white border-slate-900 dark:border-amber-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <div className="text-xs font-medium whitespace-nowrap">
                  {law.title} (<span className="font-mono-num">{law.articles.length}</span> مادة)
                </div>
                <div
                  className={`text-[10px] mt-0.5 flex items-center gap-1 ${
                    active ? 'text-slate-200 dark:text-amber-100' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <CalendarClock className="w-3 h-3 shrink-0" />
                  <span>آخر تحديث:</span>
                  <span className="font-mono-num">{lastUpdated}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Search Results + Source Viewer Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          {results.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                لم تتوفر مادة قانونية مطابقة في المكتبة الموثقة الحالية
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                لا يخترع النظام مواد قانونية غير موجودة. يمكنك تعديل كلمات البحث أو إضافة النص الرسمي
                الموثق إلى مكتبة المكتب.
              </p>
            </div>
          ) : (
            results.map((r) => (
              <div
                key={`${r.lawId}-${r.articleNumber}`}
                className={`bg-white dark:bg-slate-900 border rounded-xl p-4 space-y-2 cursor-pointer transition-colors ${
                  selectedCitation?.lawId === r.lawId &&
                  selectedCitation?.articleNumber === r.articleNumber
                    ? 'border-slate-900 dark:border-amber-500'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
                onClick={() => setSelectedCitation(r)}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {TYPE_LABELS[r.legislationType]} · رقم ({r.lawNumber}) لسنة{' '}
                    <span className="font-mono-num">{r.year}</span> · آخر تحديث:{' '}
                    <span className="font-mono-num text-slate-700 dark:text-slate-300">
                      {r.lastUpdatedDate}
                    </span>
                  </span>
                  <span
                    className={
                      r.verificationStatus === 'verified'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-800 dark:text-amber-400'
                    }
                  >
                    {r.verificationStatus === 'verified'
                      ? 'نص موثق'
                      : 'يتطلب مطابقة الجريدة الرسمية'}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex-1">
                    {r.lawTitle} — المادة (<span className="font-mono-num">{r.articleNumber}</span>)
                  </h3>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const added = toggleBookmark({
                        lawId: r.lawId,
                        lawTitle: r.lawTitle,
                        lawNumber: r.lawNumber,
                        year: r.year,
                        legislationType: r.legislationType,
                        articleNumber: r.articleNumber,
                        chapter: r.chapter,
                        text: r.text,
                        source: r.source,
                        lastUpdatedDate: r.lastUpdatedDate,
                        verificationStatus: r.verificationStatus,
                      });
                      setBookmarkToast({
                        message: added
                          ? `تم حفظ المادة (${r.articleNumber}) من ${r.lawTitle} في الإشارات المرجعية`
                          : `تمت إزالة المادة (${r.articleNumber}) من الإشارات المرجعية`,
                        type: added ? 'added' : 'removed',
                      });
                      setTimeout(() => setBookmarkToast(null), 3000);
                    }}
                    className={`p-1.5 rounded-lg border transition-all shrink-0 ${
                      isBookmarked(r.lawId, r.articleNumber)
                        ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 shadow-xs'
                        : 'bg-transparent border-slate-200 dark:border-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                    title={
                      isBookmarked(r.lawId, r.articleNumber)
                        ? 'إزالة من الإشارات المرجعية'
                        : 'حفظ كإشارة مرجعية للوصول السريع من لوحة التحكم'
                    }
                  >
                    {isBookmarked(r.lawId, r.articleNumber) ? (
                      <BookmarkCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 fill-amber-500/20" />
                    ) : (
                      <Bookmark className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {(() => {
                  const bId = buildBookmarkId(r.lawId, r.articleNumber);
                  const savedBm = bookmarks.find((b) => b.id === bId);
                  if (savedBm?.note) {
                    return (
                      <div className="text-[11px] text-amber-900 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded px-2.5 py-1 flex items-center gap-1.5">
                        <span className="font-semibold shrink-0">ملحوظة خاصة:</span>
                        <span className="truncate">{savedBm.note}</span>
                      </div>
                    );
                  }
                  return null;
                })()}
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-3">
                  {r.text}
                </p>
                {(queryText.trim() || articleNumber.trim() || r.semanticScore !== undefined) &&
                  r.matchSource && (
                    <div className="pt-1 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                      <span>{MATCH_SOURCE_LABELS[r.matchSource]}</span>
                      {typeof r.semanticScore === 'number' && (
                        <span>
                          · التشابه الدلالي:{' '}
                          <span className="font-mono-num text-amber-800 dark:text-amber-400">
                            {r.semanticScore}%
                          </span>
                        </span>
                      )}
                    </div>
                  )}
              </div>
            ))
          )}
        </div>

        {/* Full Article Verification Viewer */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 h-fit sticky top-6">
          {selectedCitation ? (
            <div className="space-y-4">
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {TYPE_LABELS[selectedCitation.legislationType]} · قانون رقم{' '}
                  {selectedCitation.lawNumber} لسنة{' '}
                  <span className="font-mono-num">{selectedCitation.year}</span>
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {selectedCitation.lawTitle} — المادة (
                  <span className="font-mono-num">{selectedCitation.articleNumber}</span>)
                </h3>
                {selectedCitation.chapter && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {selectedCitation.chapter}
                  </p>
                )}
              </div>

              {/* Bookmark & Quick Action Toolbar */}
              {(() => {
                const bId = buildBookmarkId(selectedCitation.lawId, selectedCitation.articleNumber);
                const currentBm = bookmarks.find((b) => b.id === bId);
                const isSaved = Boolean(currentBm);
                const isEditingThisNote = editingNoteForCitation === bId;

                return (
                  <div className="p-3 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                    {bookmarkToast && (
                      <div
                        className={`p-2 rounded-lg text-xs flex items-center justify-between gap-2 border transition-all ${
                          bookmarkToast.type === 'added'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {bookmarkToast.type === 'added' ? (
                            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <Bookmark className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                          <span>{bookmarkToast.message}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setBookmarkToast(null)}
                          className="text-slate-400 hover:text-slate-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const added = toggleBookmark({
                            lawId: selectedCitation.lawId,
                            lawTitle: selectedCitation.lawTitle,
                            lawNumber: selectedCitation.lawNumber,
                            year: selectedCitation.year,
                            legislationType: selectedCitation.legislationType,
                            articleNumber: selectedCitation.articleNumber,
                            chapter: selectedCitation.chapter,
                            text: selectedCitation.text,
                            source: selectedCitation.source,
                            lastUpdatedDate: selectedCitation.lastUpdatedDate,
                            verificationStatus: selectedCitation.verificationStatus,
                          });
                          setBookmarkToast({
                            message: added
                              ? `تم حفظ المادة (${selectedCitation.articleNumber}) كإشارة مرجعية للوحة التحكم`
                              : `تمت إزالة المادة (${selectedCitation.articleNumber}) من الإشارات المرجعية`,
                            type: added ? 'added' : 'removed',
                          });
                          setTimeout(() => setBookmarkToast(null), 3000);
                        }}
                        className={`flex-1 py-2 px-3 text-xs font-semibold rounded-lg border transition-all flex items-center justify-center gap-2 ${
                          isSaved
                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-200/70'
                            : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {isSaved ? (
                          <>
                            <BookmarkCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                            <span>محفوظة في الإشارات المرجعية</span>
                          </>
                        ) : (
                          <>
                            <BookmarkPlus className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                            <span>حفظ كإشارة مرجعية</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const fullText = `المادة (${selectedCitation.articleNumber}) من ${selectedCitation.lawTitle} رقم (${selectedCitation.lawNumber}) لسنة ${selectedCitation.year}م (آخر تحديث: ${selectedCitation.lastUpdatedDate}): "${selectedCitation.text}" [المصدر: ${selectedCitation.source}]`;
                          navigator.clipboard.writeText(fullText);
                          setCopiedCitationKey(bId);
                          setTimeout(() => setCopiedCitationKey(null), 2500);
                        }}
                        className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 shrink-0"
                        title="نسخ النص القانوني مع السند"
                      >
                        {copiedCitationKey === bId ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>تم النسخ</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>نسخ النص</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Personal Note Section if Bookmarked */}
                    {isSaved && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                        <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                          <span className="font-semibold text-[11px]">ملحوظتك الخاصة في لوحة التحكم:</span>
                          {!isEditingThisNote && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteForCitation(bId);
                                setNoteDraftText(currentBm?.note || '');
                              }}
                              className="text-[11px] text-amber-800 dark:text-amber-400 hover:underline flex items-center gap-1"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>{currentBm?.note ? 'تعديل الملحوظة' : 'إضافة ملحوظة'}</span>
                            </button>
                          )}
                        </div>

                        {isEditingThisNote ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={noteDraftText}
                              onChange={(e) => setNoteDraftText(e.target.value)}
                              placeholder="أدخل وسماً أو تذكيراً (مثال: ميعاد استئناف، أركان المسؤولية)..."
                              className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-hidden"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                updateBookmarkNote(bId, noteDraftText);
                                setEditingNoteForCitation(null);
                              }}
                              className="px-2.5 py-1.5 bg-slate-900 dark:bg-amber-700 text-white text-xs rounded-lg hover:bg-slate-800 flex items-center gap-1"
                            >
                              <Save className="w-3 h-3" />
                              <span>حفظ</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingNoteForCitation(null)}
                              className="px-2 py-1.5 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs rounded-lg hover:bg-slate-100"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-700 dark:text-slate-300 italic">
                            {currentBm?.note ? `"${currentBm.note}"` : 'لا توجد ملحوظة مسجلة بعد لهذه المادة.'}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Reading Visual Controls Toolbar */}
              <ReadingControlsToolbar
                fontSize={fontSize}
                setFontSize={setFontSize}
                lineSpacing={lineSpacing}
                setLineSpacing={setLineSpacing}
                contrastTheme={contrastTheme}
                setContrastTheme={setContrastTheme}
              />

              <div
                className={`p-4.5 rounded-xl border transition-colors ${fontSizeClass} ${lineSpacingClass} ${contrastThemeConfig.containerClass}`}
              >
                {contrastTheme !== 'standard' && (
                  <div className="mb-2.5 pb-2 border-b border-black/10 dark:border-white/10 flex items-center justify-between text-[11px] font-medium opacity-80 select-none">
                    <span>وضع القراءة: {contrastThemeConfig.nameAr}</span>
                    <span>{contrastThemeConfig.badgeLabel}</span>
                  </div>
                )}
                {selectedCitation.text}
              </div>

              <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                <p>
                  <strong>تاريخ آخر تحديث للنص:</strong>{' '}
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                    {selectedCitation.lastUpdatedDate}
                  </span>
                </p>
                <p>
                  <strong>مصدر النشر:</strong> {selectedCitation.source}
                </p>
                <p>
                  <strong>تاريخ النشر / النسخة:</strong>{' '}
                  <span className="font-mono-num">{selectedCitation.versionDate}</span>
                </p>
                {selectedCitation.effectiveDate && (
                  <p>
                    <strong>تاريخ النفاذ:</strong>{' '}
                    <span className="font-mono-num">{selectedCitation.effectiveDate}</span>
                  </p>
                )}
                <p>
                  <strong>حالة التحقق:</strong>{' '}
                  {selectedCitation.verificationStatus === 'verified'
                    ? 'نص موثق في المرجع الأساسي'
                    : 'يتطلب مطابقة أحدث عدد في الجريدة الرسمية'}
                </p>
                {selectedCitation.amendmentsNote && (
                  <p className="text-amber-900 dark:text-amber-300 pt-1">
                    <strong>التعديلات والملحوظات:</strong> {selectedCitation.amendmentsNote}
                  </p>
                )}
              </div>

              {(() => {
                const matchedLaw = allLegislation.find((l) => l.id === selectedCitation.lawId);
                if (matchedLaw?.fileName && matchedLaw?.fileBase64) {
                  return (
                    <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 rounded-lg flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-bold text-emerald-900 dark:text-emerald-300">
                          مستند مرفق: {matchedLaw.fileName}
                        </p>
                        <p className="text-slate-500 dark:text-slate-400 text-[11px]">
                          مرفق أصلي (Word / PDF / ZIP / صورة / مسح ضوئي)
                        </p>
                      </div>
                      <a
                        href={matchedLaw.fileBase64}
                        download={matchedLaw.fileName}
                        className="px-3 py-1.5 bg-emerald-800 dark:bg-emerald-700 text-white rounded-lg hover:bg-emerald-900 flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>تحميل / عرض الملف</span>
                      </a>
                    </div>
                  );
                }
                return null;
              })()}

              <button
                type="button"
                onClick={() =>
                  onInsertCitationToEditor(
                    `المادة (${selectedCitation.articleNumber}) من ${selectedCitation.lawTitle} رقم (${selectedCitation.lawNumber}) لسنة ${selectedCitation.year}م (آخر تحديث: ${selectedCitation.lastUpdatedDate}): "${selectedCitation.text}" [المصدر: ${selectedCitation.source}]`
                  )
                }
                className="w-full py-2.5 px-4 text-xs font-medium bg-slate-900 dark:bg-amber-700 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-amber-600 flex items-center justify-center gap-2"
              >
                <BookOpen className="w-4 h-4" />
                <span>إدراج هذا السند في محرر العرائض</span>
              </button>
            </div>
          ) : (
            <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400">
              اختر أي مادة قانونية لعرض نصها الأصلي الكامل، مصدر النشر، التعديلات، وتاريخ آخر تحديث.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
