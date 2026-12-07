import React, { useMemo, useState } from 'react';
import { BookOpen, Search, Plus, Sparkles, ExternalLink, AlertTriangle } from 'lucide-react';
import { YEMENI_LEGISLATION_LIBRARY } from '../data/yemeniLaws.ts';
import { auth } from '../lib/firebase.ts';
import { searchLegalLibrary } from '../lib/searchEngine.ts';
import { addCustomLaw, logAgentExecution } from '../services/firmService.ts';
import {
  ROLE_PERMISSIONS,
  type AgentExecutionResponse,
  type FirmMember,
  type LegislationType,
  type LegalSearchResult,
  type YemeniLegislation,
} from '../types/legal.ts';

interface LegalLibraryViewProps {
  firmId: string;
  currentMember: FirmMember;
  customLaws: YemeniLegislation[];
  onRefreshCustomLaws: () => Promise<void>;
  onInsertCitationToEditor: (citationText: string) => void;
}

const TYPE_LABELS: Record<LegislationType, string> = {
  constitution: 'الدستور',
  law: 'قانون',
  regulation: 'لائحة',
  decree: 'قرار جمهوري',
  judicial_principle: 'مبدأ قضائي',
  amendment: 'تعديل تشريعي',
};

export const LegalLibraryView: React.FC<LegalLibraryViewProps> = ({
  firmId,
  currentMember,
  customLaws,
  onRefreshCustomLaws,
  onInsertCitationToEditor,
}) => {
  const perms = ROLE_PERMISSIONS[currentMember.role];
  const [queryText, setQueryText] = useState('');
  const [articleNumber, setArticleNumber] = useState('');
  const [lawName, setLawName] = useState('');
  const [mode, setMode] = useState<'hybrid' | 'literal' | 'semantic' | 'article'>('hybrid');
  const [typeFilter, setTypeFilter] = useState<LegislationType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'verified' | 'needs_review'>('all');

  const [selectedCitation, setSelectedCitation] = useState<LegalSearchResult | null>(null);
  const [selectedLawId, setSelectedLawId] = useState<string | null>(null);
  const [ragResponse, setRagResponse] = useState<AgentExecutionResponse | null>(null);
  const [ragLoading, setRagLoading] = useState(false);
  const [ragError, setRagError] = useState('');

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

  const results = useMemo(() => {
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

  const handleRunRagQuery = async () => {
    if (!queryText.trim()) {
      setRagError('أدخل سؤالاً أو موضوعاً قانونياً لتشغيل التحليل المرجعي عبر RAG.');
      return;
    }
    setRagLoading(true);
    setRagError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/agents/execute', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          agentId: 'research',
          prompt: queryText.trim(),
          customLaws,
        }),
      });
      const data = (await resp.json()) as AgentExecutionResponse & { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'تعذر تنفيذ البحث الدلالي عبر RAG.');
      }
      setRagResponse(data);
      await logAgentExecution(firmId, {
        agentName: 'research',
        promptSummary: queryText.trim().slice(0, 200),
        outputSummary: data.summary.slice(0, 400),
        status: 'completed',
        actorUid: currentMember.uid,
      });
    } catch (err) {
      setRagError(err instanceof Error ? err.message : 'تعذر تشغيل تحليل RAG.');
    } finally {
      setRagLoading(false);
    }
  };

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
            المكتبة القانونية اليمنية ومحرك البحث الهجين (RAG)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {allLegislation.length} تشريعاً موثقاً · يظهر مصدر النشر وتاريخ النسخة وحالة التحقق لكل مادة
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
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">إضافة نص تشريعي أو مبدأ قضائي للمكتب</h2>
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
            placeholder="تاريخ النشر / النفاذ (YYYY-MM-DD)"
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
                  <span className="font-mono-num text-[10px]">({Math.round(attachedFileSize / 1024)} KB)</span>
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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="ابحث بالنص الحرفي أو موضوع النزاع (مثل: ميعاد الاستئناف، فصل تعسفي، بطلان التحكيم)..."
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
          <div className="md:col-span-2">
            {perms.canRunAiAgents && (
              <button
                type="button"
                disabled={ragLoading}
                onClick={handleRunRagQuery}
                className="w-full py-2.5 px-3 text-xs font-medium bg-amber-800 dark:bg-amber-600 text-white rounded-lg hover:bg-amber-900 dark:hover:bg-amber-500 disabled:opacity-60 flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{ragLoading ? 'جارٍ التحليل...' : 'تحليل RAG'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {[
              { id: 'hybrid', label: 'بحث هجين' },
              { id: 'literal', label: 'نص حرفي' },
              { id: 'semantic', label: 'دلالي' },
              { id: 'article', label: 'برقم المادة' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id as typeof mode)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  mode === m.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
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
      </div>

      {ragError && (
        <div className="p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 rounded-lg">
          {ragError}
        </div>
      )}

      {/* RAG Grounded AI Answer */}
      {ragResponse && (
        <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/70 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              نتيجة البحث والتحليل المرجعي عبر RAG (مقيدة بالنصوص المسترجعة)
            </h2>
            <span className="text-xs text-amber-800 dark:text-amber-400">مسودة استرشادية للمحامي</span>
          </div>
          <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
            {String(ragResponse.structuredOutput.detailedResult || ragResponse.summary)}
          </p>
          {ragResponse.warnings.length > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg space-y-1">
              {ragResponse.warnings.map((w, idx) => (
                <p key={idx} className="text-xs text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{w}</span>
                </p>
              ))}
            </div>
          )}
          {ragResponse.citations.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                المراجع المسترجعة القابلة للفتح والتحقق:
              </p>
              <div className="flex flex-wrap gap-2">
                {ragResponse.citations.map((cit) => (
                  <button
                    key={`${cit.lawId}-${cit.articleNumber}`}
                    type="button"
                    onClick={() => setSelectedCitation(cit)}
                    className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>
                      {cit.lawTitle} — المادة ({cit.articleNumber})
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
          <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">تصفح القوانين والتشريعات الموثقة ({allLegislation.length})</h2>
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
                    setMode('hybrid');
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
                        amendmentsNote: law.amendmentsNote,
                        articleNumber: law.articles[0].articleNumber,
                        chapter: law.articles[0].chapter,
                        text: law.articles[0].text,
                        score: 100,
                      });
                    }
                  }
                }}
                className={`px-3 py-1.5 text-xs rounded-lg border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 dark:bg-amber-700 text-white border-slate-900 dark:border-amber-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                {law.title} ({law.articles.length} مادة)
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
                    <span className="font-mono-num">{r.year}</span>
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
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {r.lawTitle} — المادة (<span className="font-mono-num">{r.articleNumber}</span>)
                </h3>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-3">{r.text}</p>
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
                  {selectedCitation.lawNumber} لسنة {selectedCitation.year}
                </p>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {selectedCitation.lawTitle} — المادة ({selectedCitation.articleNumber})
                </h3>
                {selectedCitation.chapter && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">{selectedCitation.chapter}</p>
                )}
              </div>

              <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-slate-100 leading-loose">
                {selectedCitation.text}
              </div>

              <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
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
                    `المادة (${selectedCitation.articleNumber}) من ${selectedCitation.lawTitle} رقم (${selectedCitation.lawNumber}) لسنة ${selectedCitation.year}م: "${selectedCitation.text}" [المصدر: ${selectedCitation.source}]`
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
              اختر أي مادة قانونية لعرض نصها الأصلي الكامل، مصدر النشر، التعديلات، وتاريخ التحقق.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
