import React, { useMemo, useState } from 'react';
import {
  GitCompare,
  Upload,
  Sparkles,
  FileText,
  Columns,
  AlignJustify,
  ArrowLeftRight,
  Loader2,
  Send,
  AlertCircle,
} from 'lucide-react';
import { auth } from '../lib/firebase.ts';
import { readFileAsBase64 } from '../lib/caseAttachments.ts';
import { extractCaseDocumentInBrowser } from '../lib/clientDocumentTools.ts';
import { analyzeDiffLocally } from '../lib/clientLegalEngine.ts';
import { resolveFirmLetterhead } from '../lib/letterhead.ts';
import { buildDiffReportWordData, buildSmartDiff } from '../lib/smartDiff.ts';
import {
  postApiJson,
  SparkStaticBackendUnavailableError,
} from '../services/sparkPlatformClient.ts';
import type { AgentTrainingEntry, Firm, LegalDraft } from '../types/legal.ts';
import { WordDocumentPreviewEditorModal } from './WordDocumentPreviewEditorModal.tsx';

interface DocumentDiffViewProps {
  firm: Firm;
  drafts: LegalDraft[];
  agentTrainings?: AgentTrainingEntry[];
  onSendToDraftEditor?: (payload: { title: string; content: string; docType?: string }) => void;
}

export const DocumentDiffView: React.FC<DocumentDiffViewProps> = ({
  firm,
  drafts,
  agentTrainings = [],
  onSendToDraftEditor,
}) => {
  const [comparisonMode, setComparisonMode] = useState<'contract' | 'judgment'>('contract');
  const [viewMode, setViewMode] = useState<'side_by_side' | 'unified'>('side_by_side');
  const [onlyChanges, setOnlyChanges] = useState(false);

  const [leftTitle, setLeftTitle] = useState('النسخة الأصلية / المسودة الأولى');
  const [rightTitle, setRightTitle] = useState('النسخة المعدلة / المقترحة');
  const [leftText, setLeftText] = useState('');
  const [rightText, setRightText] = useState('');

  const [uploadingSide, setUploadingSide] = useState<'left' | 'right' | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showWordModal, setShowWordModal] = useState(false);

  const letterhead = useMemo(() => resolveFirmLetterhead(firm), [firm]);

  const diff = useMemo(() => buildSmartDiff(leftText, rightText), [leftText, rightText]);

  const displayedSideRows = useMemo(
    () => (onlyChanges ? diff.sideBySideRows.filter((r) => r.kind !== 'same') : diff.sideBySideRows),
    [diff.sideBySideRows, onlyChanges]
  );

  const displayedUnifiedLines = useMemo(
    () => (onlyChanges ? diff.unifiedLines.filter((l) => l.type !== 'same') : diff.unifiedLines),
    [diff.unifiedLines, onlyChanges]
  );

  const handleLoadDraft = (side: 'left' | 'right', draftId: string) => {
    const found = drafts.find((d) => d.id === draftId);
    if (!found) return;
    if (side === 'left') {
      setLeftTitle(found.title);
      setLeftText(found.content);
    } else {
      setRightTitle(found.title);
      setRightText(found.content);
    }
  };

  const handleUploadFile = async (side: 'left' | 'right', file: File) => {
    setError(null);
    setUploadingSide(side);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => undefined);
      const prepared = await readFileAsBase64(file);

      let text = '';
      try {
        const json = await postApiJson<{ extractedText?: string }>(
          '/api/cases/extract-document',
          {
            fileBase64: prepared.base64,
            fileMimeType: prepared.mimeType,
            fileName: file.name,
            autoClassify: false,
          },
          token,
          'تعذر استخراج النص من الملف.'
        );
        text = json.extractedText || '';
      } catch (apiErr) {
        if (apiErr instanceof SparkStaticBackendUnavailableError) {
          const localRes = await extractCaseDocumentInBrowser({
            fileBase64: prepared.base64,
            fileMimeType: prepared.mimeType,
            fileName: file.name,
            autoClassify: false,
          });
          text = localRes.extractedText;
        } else {
          throw apiErr;
        }
      }

      if (side === 'left') {
        setLeftTitle(file.name);
        setLeftText(text);
      } else {
        setRightTitle(file.name);
        setRightText(text);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء قراءة الملف.');
    } finally {
      setUploadingSide(null);
    }
  };

  const handleSwapSides = () => {
    setLeftTitle(rightTitle);
    setRightTitle(leftTitle);
    setLeftText(rightText);
    setRightText(leftText);
  };

  const handleRunAiAnalysis = async () => {
    if (!leftText.trim() || !rightText.trim()) {
      setError('يرجى إدخال أو تحميل النصين للمقارنة قبل طلب التحليل الذكي.');
      return;
    }

    setError(null);
    setAiBusy(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('يرجى تسجيل الدخول لتشغيل التحليل.');

      const changedSnippet = diff.sideBySideRows
        .filter((r) => r.kind !== 'same')
        .slice(0, 60)
        .map(
          (r) =>
            `[${r.kind === 'added' ? 'إضافة' : r.kind === 'removed' ? 'حذف' : 'تعديل'}] أ: "${r.leftText}" || ب: "${r.rightText}"`
        )
        .join('\n');

      const prompt =
        comparisonMode === 'contract'
          ? `قم بتحليل التعديلات الجوهرية بين نسختي العقد التاليتين وفق القانون المدني والتجاري اليمني، وحدد المخاطر التعاقدية التي أُضيفت أو أُزيلت والتوصيات اللازمة لحماية الموكل:\n\nالنسخة الأولى (${leftTitle}):\n${leftText.slice(0, 4500)}\n\nالنسخة الثانية (${rightTitle}):\n${rightText.slice(0, 4500)}\n\nملخص الفروقات النصية:\n${changedSnippet}`
          : `قارن بين الحكم/المذكرة الأولى والحكم/المذكرة الثانية وفق قانون المرافعات اليمني، واستخرج نقاط التناقض أو العيوب التسبيبية أو الدفوع المستحدثة أو أوجه الطعن المحتملة:\n\nالوثيقة الأولى (${leftTitle}):\n${leftText.slice(0, 4500)}\n\nالوثيقة الثانية (${rightTitle}):\n${rightText.slice(0, 4500)}\n\nملخص الفروقات:\n${changedSnippet}`;

      const targetAgent = comparisonMode === 'contract' ? 'contract_review' : 'legal_review';

      const activeTrainings = agentTrainings
        .filter((t) => t.isActive && (t.targetAgentId === 'all' || t.targetAgentId === targetAgent))
        .slice(0, 5)
        .map((t) => `${t.title}: ${t.promptInstruction || t.extractedKnowledge}`)
        .join('\n');

      try {
        const json = await postApiJson<{
          summary?: string;
          structuredOutput?: Record<string, unknown>;
        }>(
          '/api/agents/execute',
          {
            agentId: targetAgent,
            prompt,
            firmTrainingContext: activeTrainings || undefined,
          },
          token,
          'تعذر إتمام التحليل الذكي.'
        );

        const details = json.structuredOutput?.detailedResult || json.structuredOutput?.analysis || '';
        const combined = [json.summary || '', typeof details === 'string' ? details : '']
          .filter(Boolean)
          .join('\n\n');
        setAiAnalysis(combined || 'اكتمل التحليل بنجاح.');
      } catch (apiErr) {
        if (apiErr instanceof SparkStaticBackendUnavailableError) {
          setAiAnalysis(
            analyzeDiffLocally({
              comparisonMode,
              leftTitle,
              rightTitle,
              leftText,
              rightText,
            })
          );
        } else {
          throw apiErr;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل الفروقات بالذكاء الاصطناعي.');
    } finally {
      setAiBusy(false);
    }
  };

  const wordReport = useMemo(
    () =>
      buildDiffReportWordData({
        comparisonMode,
        leftTitle,
        rightTitle,
        analysis: diff,
        aiAssessment: aiAnalysis,
      }),
    [comparisonMode, leftTitle, rightTitle, diff, aiAnalysis]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-700 dark:text-amber-300">
            <GitCompare className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              المقارنة الذكية بين العقود والأحكام (Redlining)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              مقارنة مسودات العقود أو الأحكام والمذكرات سطراً بسطر، مع تحليل المخاطر وأوجه الطعن بالذكاء الاصطناعي.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs">
            <button
              type="button"
              onClick={() => setComparisonMode('contract')}
              className={`px-3 py-1.5 rounded-lg font-bold transition ${
                comparisonMode === 'contract'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              مقارنة عقود
            </button>
            <button
              type="button"
              onClick={() => setComparisonMode('judgment')}
              className={`px-3 py-1.5 rounded-lg font-bold transition ${
                comparisonMode === 'judgment'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              مقارنة أحكام / مذكرات
            </button>
          </div>

          <button
            type="button"
            onClick={handleSwapSides}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            تبديل النسختين
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-900/20 text-xs font-semibold text-rose-800 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Input Panes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[
          {
            side: 'left' as const,
            badge: 'الوثيقة الأساسية (أ)',
            title: leftTitle,
            setTitle: setLeftTitle,
            text: leftText,
            setText: setLeftText,
          },
          {
            side: 'right' as const,
            badge: 'الوثيقة المقارنة (ب)',
            title: rightTitle,
            setTitle: setRightTitle,
            text: rightText,
            setText: setRightText,
          },
        ].map((pane) => (
          <div
            key={pane.side}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                {pane.badge}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {drafts.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => handleLoadDraft(pane.side, e.target.value)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-200 max-w-[180px]"
                  >
                    <option value="">تحميل من المسودات...</option>
                    {drafts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                  </select>
                )}

                <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer hover:bg-slate-100">
                  {uploadingSide === pane.side ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>استيراد PDF/Word</span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadFile(pane.side, f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            <input
              type="text"
              value={pane.title}
              onChange={(e) => pane.setTitle(e.target.value)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100"
              placeholder="عنوان النسخة..."
            />

            <textarea
              rows={8}
              value={pane.text}
              onChange={(e) => pane.setText(e.target.value)}
              placeholder="الصق النص القانوني هنا أو قم باستيراده من مسودة أو ملف..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-xs leading-relaxed text-slate-900 dark:text-slate-100 font-sans"
            />
          </div>
        ))}
      </div>

      {/* Metrics & Action Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono-num tabular-nums">
            <span className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold">
              التطابق: {diff.stats.similarityPercent}%
            </span>
            <span className="px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 font-bold">
              + إضافات: {diff.stats.addedLines}
            </span>
            <span className="px-3 py-1 rounded-lg bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 font-bold">
              - محذوفات: {diff.stats.removedLines}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
              <input
                type="checkbox"
                checked={onlyChanges}
                onChange={(e) => setOnlyChanges(e.target.checked)}
                className="accent-amber-600"
              />
              <span>إظهار الاختلافات فقط</span>
            </label>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs">
              <button
                type="button"
                onClick={() => setViewMode('side_by_side')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold ${
                  viewMode === 'side_by_side'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                <Columns className="w-3.5 h-3.5" />
                جنباً إلى جنب
              </button>
              <button
                type="button"
                onClick={() => setViewMode('unified')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold ${
                  viewMode === 'unified'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                <AlignJustify className="w-3.5 h-3.5" />
                موحد
              </button>
            </div>

            <button
              type="button"
              onClick={handleRunAiAnalysis}
              disabled={aiBusy || (!leftText.trim() && !rightText.trim())}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700 disabled:opacity-40"
            >
              {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              تحليل المخاطر بالذكاء الاصطناعي
            </button>

            <button
              type="button"
              onClick={() => setShowWordModal(true)}
              disabled={!leftText.trim() && !rightText.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 disabled:opacity-40"
            >
              <FileText className="w-3.5 h-3.5 text-sky-600" />
              تصدير تقرير Word
            </button>

            {onSendToDraftEditor && rightText.trim() && (
              <button
                type="button"
                onClick={() =>
                  onSendToDraftEditor({
                    title: `${rightTitle} (نسخة محررة)`,
                    content: rightText,
                    docType: comparisonMode === 'contract' ? 'عقد واتفاقية' : 'مذكرة استئناف',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold hover:bg-slate-800"
              >
                <Send className="w-3.5 h-3.5" />
                إرسال النسخة المعدلة للمحرر
              </button>
            )}
          </div>
        </div>

        {/* AI Output Box */}
        {aiAnalysis && (
          <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs space-y-2">
            <div className="flex items-center gap-1.5 font-extrabold text-amber-900 dark:text-amber-300">
              <Sparkles className="w-4 h-4" />
              <span>التقييم القانوني الذكي للفروقات</span>
            </div>
            <div className="whitespace-pre-wrap leading-relaxed text-slate-800 dark:text-slate-200">
              {aiAnalysis}
            </div>
          </div>
        )}

        {/* Diff Viewer */}
        {!leftText.trim() && !rightText.trim() ? (
          <div className="text-center py-10 text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            أدخل نصاً أو استورد ملفين في المربعين أعلاه لعرض التعديلات سطراً بسطر فوراً.
          </div>
        ) : viewMode === 'side_by_side' ? (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                  <th className="py-2 px-2 w-10 text-center font-mono-num">#</th>
                  <th className="py-2 px-3 w-[45%]">{leftTitle}</th>
                  <th className="py-2 px-2 w-10 text-center font-mono-num">#</th>
                  <th className="py-2 px-3 w-[45%]">{rightTitle}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {displayedSideRows.map((row, idx) => {
                  const leftBg =
                    row.kind === 'removed' || row.kind === 'modified'
                      ? 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-950 dark:text-rose-200'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300';
                  const rightBg =
                    row.kind === 'added' || row.kind === 'modified'
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-950 dark:text-emerald-200'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300';
                  return (
                    <tr key={idx}>
                      <td className="py-1.5 px-2 text-center font-mono-num text-[11px] text-slate-400 border-l border-slate-100 dark:border-slate-800">
                        {row.leftLineNumber ?? ''}
                      </td>
                      <td className={`py-1.5 px-3 whitespace-pre-wrap leading-relaxed ${leftBg}`}>
                        {row.leftText}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono-num text-[11px] text-slate-400 border-x border-slate-100 dark:border-slate-800">
                        {row.rightLineNumber ?? ''}
                      </td>
                      <td className={`py-1.5 px-3 whitespace-pre-wrap leading-relaxed ${rightBg}`}>
                        {row.rightText}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {displayedUnifiedLines.map((line, idx) => (
              <div
                key={idx}
                className={`px-3 py-1.5 flex items-start gap-2.5 leading-relaxed ${
                  line.type === 'added'
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                    : line.type === 'removed'
                      ? 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200 line-through'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                }`}
              >
                <span className="font-mono-num font-bold w-4 shrink-0 select-none">
                  {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : '·'}
                </span>
                <span className="whitespace-pre-wrap">{line.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <WordDocumentPreviewEditorModal
        isOpen={showWordModal}
        onClose={() => setShowWordModal(false)}
        initialTitle={wordReport.title}
        initialDocType="تقرير مقارنة قانونية"
        initialContent={wordReport.content}
        initialStatus="approved"
        statusLabel="تقرير مقارنة منقح"
        initialHideDraftBanner={true}
        summaryRows={wordReport.summaryRows}
        tableColumns={wordReport.tableColumns}
        tableRows={wordReport.tableRows}
        letterhead={letterhead}
        fileNamePrefix="diff_report"
      />
    </div>
  );
};
